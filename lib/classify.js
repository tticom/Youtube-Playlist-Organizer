// lib/classify.js
import { DEFAULT_LEARNING_PROMPT, DEFAULT_SORT_PROMPT } from './settings.js';
import { getProvider } from './providers.js';

const CLASSIFY_BATCH_SIZE = 150;
const REQUEST_TIMEOUT_MS = 90000;
// OpenAI reasoning / GPT-5 series reject non-default temperature values with 400.
const FIXED_TEMP_MODEL = /^(?:[^/]+\/)?(?:o[1-9](?:$|[-.])|gpt-5(?:$|[-.]))/i;

export function buildPrompt(videos, options = {}) {
  const sortPrompt = String(options.sortPrompt ?? '').trim() || DEFAULT_SORT_PROMPT;
  const list = videos.filter(v => !v.unavailable).map(v => JSON.stringify({
    id: v.id, title: v.title, channel: v.channel, durationSeconds: v.duration,
    ...(v.category ? { ytCategory: v.category } : {}),
  })).join('\n');
  return `Organize these YouTube videos. Follow this sort prompt:\n${sortPrompt}\n\nAssign every ID exactly once. Return only JSON: {"clusters":[{"name":"Category","videoIds":["id1"]}]}. Put clusters and their videoIds in the requested order. Use "Unclassified" for videos that do not fit a category.\nVideos:\n${list}`;
}

export function parseClusters(text) {
  let json = text.trim();

  const fenced = json.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  if (fenced) json = fenced[1].trim();

  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    const start = json.indexOf('{');
    const end = json.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        parsed = JSON.parse(json.slice(start, end + 1));
      } catch {
        throw new Error(`Failed to parse cluster JSON: ${json.slice(0, 100)}`);
      }
    } else {
      throw new Error(`Failed to parse cluster JSON: ${json.slice(0, 100)}`);
    }
  }

  if (!parsed.clusters || !Array.isArray(parsed.clusters)) {
    throw new Error('Missing "clusters" array in response');
  }

  parsed.clusters.forEach((cluster, index) => {
    if (typeof cluster?.name !== 'string' || cluster.name.length === 0) {
      throw new Error(`Invalid cluster at index ${index}: "name" must be a non-empty string, got ${JSON.stringify(cluster?.name)}`);
    }
    if (!Array.isArray(cluster.videoIds)) {
      throw new Error(`Invalid cluster at index ${index} ("${cluster.name}"): "videoIds" must be an array, got ${typeof cluster.videoIds}`);
    }
  });

  return parsed;
}

function resolveProvider(settings, { requireModel = true } = {}) {
  const provider = getProvider(settings?.provider);
  if (!provider) throw new Error(`Unknown provider: ${settings?.provider}`);
  const baseUrl = String(settings.baseUrl || provider.baseUrl).replace(/\/+$/, '');
  if (!baseUrl) throw new Error(`${provider.label}: no base URL configured.`);
  const apiKey = String(settings.apiKey || '').trim();
  if (provider.needsKey && !apiKey) {
    throw new Error(`${provider.label}: no API key configured.`);
  }
  const model = settings.model || provider.defaultModel;
  if (requireModel && !model) throw new Error(`${provider.label}: no model configured.`);
  return { provider, baseUrl, apiKey, model };
}

function headersFor(provider, apiKey) {
  const headers = { 'Content-Type': 'application/json' };
  if (provider.kind === 'anthropic') {
    headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
    // Anthropic refuses browser-originated requests unless the caller opts in.
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
  } else if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  return headers;
}

async function requestJson(provider, url, init, fetchImpl) {
  const opts = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' && !init.signal
    ? { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
    : init;
  let response;
  try {
    response = await fetchImpl(url, opts);
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Error(`${provider.label} request timed out.`);
    }
    throw err;
  }
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`${provider.label} API error (${response.status}): ${body.slice(0, 300)}`);
  }
  return response.json();
}

async function requestText(resolved, content, fetchImpl) {
  const { provider, baseUrl, apiKey, model } = resolved;
  const headers = headersFor(provider, apiKey);

  let text;
  if (provider.kind === 'anthropic') {
    const data = await requestJson(provider, `${baseUrl}/v1/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model, max_tokens: 4096, messages: [{ role: 'user', content }] }),
    }, fetchImpl);
    if (data?.stop_reason === 'max_tokens') {
      throw new Error(`${provider.label} response was truncated (hit max_tokens limit).`);
    }
    text = data?.content?.find?.(b => b?.type === 'text')?.text ?? data?.content?.[0]?.text;
  } else {
    const postOpenAI = (withTemp) => {
      const payload = { model, messages: [{ role: 'user', content }] };
      if (withTemp) payload.temperature = 0;
      return requestJson(provider, `${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      }, fetchImpl);
    };

    const sendTemp = !FIXED_TEMP_MODEL.test(model);
    let data;
    try {
      data = await postOpenAI(sendTemp);
    } catch (err) {
      if (sendTemp && /\(400\):[\s\S]*temperature/i.test(err.message)) {
        data = await postOpenAI(false);
      } else {
        throw err;
      }
    }
    if (data?.choices?.[0]?.finish_reason === 'length') {
      throw new Error(`${provider.label} response was truncated (hit length limit).`);
    }
    text = data?.choices?.[0]?.message?.content;
  }

  if (typeof text !== 'string') {
    throw new Error(`${provider.label} returned no text content.`);
  }
  return text;
}

async function requestClusters(resolved, promptOptions, batch, fetchImpl) {
  return parseClusters(await requestText(resolved, buildPrompt(batch, promptOptions), fetchImpl));
}

/** One path through parallel courses: every first lesson, then every second, and so on. */
function interleave(courses) {
  const longest = Math.max(0, ...courses.map(course => course.length));
  const path = [];
  for (let lesson = 0; lesson < longest; lesson++) {
    for (const course of courses) {
      if (lesson < course.length) path.push(course[lesson]);
    }
  }
  return path;
}

/** Above this share of skipped videos the answer is rejected instead of repaired. */
const MAX_REPAIRED_SHARE = 0.1;

/**
 * Put each video the model skipped beside its nearest neighbour from the same
 * channel: after the closest earlier one, else before the closest later one.
 * With neither, it goes in a last course of its own.
 */
function placeMissing(subjects, available, missing) {
  const channelOf = id => {
    const channel = available[id - 1].channel;
    return channel && channel !== 'Unknown' ? channel : null;
  };
  const leftovers = [];
  for (const id of missing) {
    const channel = channelOf(id);
    const courses = subjects.flat();
    let placed = false;
    for (const [step, offset] of [[-1, 1], [1, 0]]) {
      for (let other = id + step; channel && !placed && other >= 1 && other <= available.length; other += step) {
        if (channelOf(other) !== channel) continue;
        const course = courses.find(c => c.includes(other));
        if (!course) continue;
        course.splice(course.indexOf(other) + offset, 0, id);
        placed = true;
      }
    }
    if (!placed) leftovers.push(id);
  }
  if (leftovers.length) subjects.push([leftovers]);
}

/**
 * The model only says which videos form each course and in what order; the
 * interleaving happens here, so it does not depend on the model getting every
 * position of a long list right.
 */
export async function orderForLearning(settings, videos, fetchImpl = fetch, { onRepair } = {}) {
  const resolved = resolveProvider(settings);
  const available = videos.filter(v => !v.unavailable);
  if (available.length > 150) {
    throw new Error('Learning order supports up to 150 available videos in one playlist.');
  }
  if (available.length === 0) return [...videos];
  // Short numbers stand in for the playlist entry ids: a model that has to copy
  // dozens of long random strings tends to get one wrong.
  const lines = available.map((v, index) => `- ${JSON.stringify({
    id: index + 1, title: v.title,
    ...(v.channel && v.channel !== 'Unknown' ? { channel: v.channel } : {}),
  })}`);
  const guidance = String(settings.learningPrompt ?? '').trim() || DEFAULT_LEARNING_PROMPT;
  const prompt = `These YouTube videos are lessons, possibly from several courses mixed or listed one after another. Sort them into courses.
${guidance}
Courses in the same subject group are alternated lesson by lesson after you answer, so list them as separate courses and do not merge them. To keep courses back to back, put each in its own subject group.
Return ONLY JSON in this format: {"subjects":[{"courses":[[1,2,3],[4,5]]},{"courses":[[6]]}]}. Include every ID from 1 to ${available.length} exactly once. Base your answer only on the supplied metadata.
Videos:
${lines.join('\n')}`;
  const text = await requestText(resolved, prompt, fetchImpl);
  let parsed;
  try {
    const fenced = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
    parsed = JSON.parse(fenced ? fenced[1] : text);
  } catch {
    throw new Error('Could not parse the learning order returned by the AI model.');
  }
  const list = (value) => (Array.isArray(value) ? value : []);
  // Repeated and out-of-range numbers are dropped; a few skipped ones are
  // placed here rather than throwing away an otherwise usable order.
  const listed = new Set();
  const subjects = list(parsed?.subjects).map(subject =>
    list(subject?.courses).map(course => list(course).map(Number).filter(id => {
      if (!Number.isInteger(id) || id < 1 || id > available.length || listed.has(id)) return false;
      listed.add(id);
      return true;
    })));
  const missing = available.map((_, index) => index + 1).filter(id => !listed.has(id));
  if (missing.length > available.length * MAX_REPAIRED_SHARE) {
    throw new Error(`The AI model omitted too many videos from its learning order (it listed ${listed.size} of ${available.length}). Nothing was moved; try again or choose another model.`);
  }
  if (missing.length) {
    placeMissing(subjects, available, missing);
    onRepair?.(missing.length);
  }
  const ids = subjects.flatMap(interleave);
  const rank = new Map(ids.map((id, index) => [available[id - 1].setVideoId, index]));
  return [...videos].sort((a, b) =>
    (rank.get(a.setVideoId) ?? Infinity) - (rank.get(b.setVideoId) ?? Infinity));
}

export async function categorizeVideos(settings, videos, fetchImpl = fetch) {
  const resolved = resolveProvider(settings);
  const classifiable = videos.filter(v => !v.unavailable);
  if (classifiable.length === 0) return { clusters: [] };
  if (classifiable.length <= CLASSIFY_BATCH_SIZE) {
    return requestClusters(resolved, settings, classifiable, fetchImpl);
  }

  const merged = new Map();
  for (let i = 0; i < classifiable.length; i += CLASSIFY_BATCH_SIZE) {
    const result = await requestClusters(resolved, settings, classifiable.slice(i, i + CLASSIFY_BATCH_SIZE), fetchImpl);
    for (const cluster of result.clusters) {
      const name = cluster.name.trim();
      const key = name.toLowerCase();
      if (!merged.has(key)) merged.set(key, { name, videoIds: [] });
      merged.get(key).videoIds.push(...cluster.videoIds);
    }
  }
  return { clusters: [...merged.values()] };
}

export async function listModels(settings, fetchImpl = fetch) {
  const { provider, baseUrl, apiKey } = resolveProvider(settings, { requireModel: false });
  const path = provider.kind === 'anthropic' ? '/v1/models' : '/models';
  const data = await requestJson(provider, `${baseUrl}${path}`, {
    method: 'GET',
    headers: headersFor(provider, apiKey),
  }, fetchImpl);
  const ids = (data?.data || [])
    .map(entry => entry?.id)
    .filter(id => typeof id === 'string' && id.length > 0)
    .map(id => (provider.id === 'gemini' ? id.replace(/^models\//, '') : id));
  return [...new Set(ids)].sort();
}
