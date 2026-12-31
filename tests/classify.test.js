// tests/classify.test.js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, parseClusters, categorizeVideos, orderForLearning, listModels } from '../lib/classify.js';

describe('orderForLearning', () => {
  const settings = { provider: 'openai', apiKey: 'test-key', model: 'test-model' };
  const videos = [
    video({ id: 'same', setVideoId: 'later', title: 'Guitar lesson 2' }),
    video({ id: 'same', setVideoId: 'first', title: 'Guitar lesson 1' }),
    video({ id: 'ghost', setVideoId: 'ghost', unavailable: true }),
  ];
  const response = (ids) => async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: JSON.stringify({ subjects: [{ courses: [ids] }] }) } }] }),
  });

  it('orders playlist entries, even repeats of one video, and keeps unavailable ones at the end', async () => {
    const order = await orderForLearning(settings, videos, response([2, 1]));
    assert.deepEqual(order.map(v => v.setVideoId), ['first', 'later', 'ghost']);
    assert.deepEqual(videos.map(v => v.setVideoId), ['later', 'first', 'ghost']);
  });

  it('rejects an incomplete model answer', async () => {
    await assert.rejects(orderForLearning(settings, videos, response([2, 2])), /omitted too many.*listed 1 of 2/);
    await assert.rejects(orderForLearning(settings, videos, response([1, 3])), /omitted too many/);
  });

  it('asks with short numbers, not the long entry ids', async () => {
    let prompt;
    await orderForLearning(settings, videos, async (url, init) => {
      prompt = JSON.parse(init.body).messages[0].content;
      return response(['1', '2'])();
    });
    assert.match(prompt, /"id":1,"title":"Guitar lesson 2"/);
    assert.doesNotMatch(prompt, /later|first"/);
  });

  const answer = (subjects) => async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: JSON.stringify({ subjects }) } }] }),
  });
  const lessons = ['a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'x'].map(id => video({ id, setVideoId: id }));

  it('alternates courses on one subject lesson by lesson, then carries on with the longer one', async () => {
    const order = await orderForLearning(settings, lessons,
      answer([{ courses: [[1, 2, 3, 4], [5, 6]] }, { courses: [[7]] }]));
    assert.deepEqual(order.map(v => v.id), ['a1', 'b1', 'a2', 'b2', 'a3', 'a4', 'x']);
  });

  it('rejects an answer that leaves a course out', async () => {
    await assert.rejects(orderForLearning(settings, lessons, answer([{ courses: [[1, 2, 3, 4]] }])),
      /listed 4 of 7/);
  });

  it('places a few skipped videos beside their channel and reports how many', async () => {
    const many = Array.from({ length: 82 }, (_, i) => video({
      id: String(i + 1), setVideoId: String(i + 1), channel: i < 41 ? 'One' : 'Two',
    }));
    const listed = many.map((_, i) => i + 1).filter(id => id !== 1 && id !== 50);
    let repaired;
    const order = await orderForLearning(settings, many,
      answer([{ courses: [[...listed, 2]] }]), { onRepair: (count) => { repaired = count; } });
    assert.equal(repaired, 2);
    assert.deepEqual(order.map(v => v.id), many.map(v => v.id));
  });

  it('puts the edited prompt in front of the fixed reply format', async () => {
    let prompt;
    await orderForLearning({ ...settings, learningPrompt: 'Theory before technique.' }, videos, async (url, init) => {
      prompt = JSON.parse(init.body).messages[0].content;
      return response([1, 2])();
    });
    assert.match(prompt, /Theory before technique\./);
    assert.match(prompt, /Return ONLY JSON/);
    assert.doesNotMatch(prompt, /teacher's series/);
  });

  it('leaves out a channel YouTube did not supply', async () => {
    let prompt;
    await orderForLearning(settings, [video({ setVideoId: 's', channel: 'Unknown' })], async (url, init) => {
      prompt = JSON.parse(init.body).messages[0].content;
      return answer([{ courses: [[1]] }])();
    });
    assert.doesNotMatch(prompt, /Unknown/);
  });

  it('rejects a playlist beyond the supported size before calling the model', async () => {
    const many = Array.from({ length: 151 }, (_, i) => video({ id: String(i), setVideoId: String(i) }));
    await assert.rejects(orderForLearning(settings, many, () => { throw new Error('called'); }), /up to 150/);
  });
});

function video(overrides = {}) {
  return {
    id: 'v1', title: 'A Title', channel: 'A Channel',
    duration: 600, category: 'Science & Technology',
    description: 'A description.', unavailable: false,
    ...overrides,
  };
}

describe('buildPrompt', () => {
  it('uses a Sort prompt with durations and no legacy category limit', () => {
    const prompt = buildPrompt([video({ duration: 120 })], { sortPrompt: 'Longest first.' });
    assert.ok(prompt.includes('Longest first.'));
    assert.ok(prompt.includes('"durationSeconds":120'));
    assert.ok(!prompt.includes('at most 2 new categories'));
  });
  it('includes id, title, channel and category for each video', () => {
    const prompt = buildPrompt([video({ id: 'abc', title: 'Sushi', channel: 'Atlas Obscura' })]);
    assert.ok(prompt.includes('abc'));
    assert.ok(prompt.includes('Sushi'));
    assert.ok(prompt.includes('Atlas Obscura'));
  });

  it('omits the category field when enrichment failed', () => {
    const prompt = buildPrompt([video({ category: null })]);
    assert.ok(!prompt.includes('ytCategory: "null"'));
  });

  it('escapes double quotes in titles', () => {
    const prompt = buildPrompt([video({ title: 'He said "hello"' })]);
    assert.ok(prompt.includes('\\"hello\\"'));
  });

  it('excludes unavailable videos, which have nothing to classify', () => {
    const prompt = buildPrompt([video({ id: 'ok' }), video({ id: 'ghost', unavailable: true })]);
    assert.ok(prompt.includes('ok'));
    assert.ok(!prompt.includes('ghost'));
  });

});

describe('parseClusters', () => {
  it('parses bare JSON', () => {
    const result = parseClusters('{"clusters":[{"name":"Music","videoIds":["a"]}]}');
    assert.equal(result.clusters[0].name, 'Music');
  });

  it('parses JSON inside a fenced code block', () => {
    const result = parseClusters('```json\n{"clusters":[{"name":"Music","videoIds":["a"]}]}\n```');
    assert.equal(result.clusters[0].name, 'Music');
  });

  it('parses a fenced block with no language tag', () => {
    const result = parseClusters('```\n{"clusters":[]}\n```');
    assert.deepEqual(result.clusters, []);
  });

  it('throws a useful error on malformed JSON', () => {
    assert.throws(() => parseClusters('not json at all'), /Failed to parse cluster JSON/);
  });

  it('throws when the clusters array is missing', () => {
    assert.throws(() => parseClusters('{"groups":[]}'), /Missing "clusters" array/);
  });

  it('throws when a cluster videoIds is a string instead of an array', () => {
    assert.throws(
      () => parseClusters('{"clusters":[{"name":"Music","videoIds":"abc123"}]}'),
      /Invalid cluster at index 0.*"videoIds" must be an array, got string/
    );
  });

  it('throws when a cluster videoIds is absent', () => {
    assert.throws(
      () => parseClusters('{"clusters":[{"name":"Music"}]}'),
      /Invalid cluster at index 0.*"videoIds" must be an array, got undefined/
    );
  });

  it('throws when a cluster name is missing', () => {
    assert.throws(
      () => parseClusters('{"clusters":[{"videoIds":["a"]}]}'),
      /Invalid cluster at index 0.*"name" must be a non-empty string/
    );
  });

  it('throws when a cluster name is empty', () => {
    assert.throws(
      () => parseClusters('{"clusters":[{"name":"","videoIds":["a"]}]}'),
      /Invalid cluster at index 0.*"name" must be a non-empty string/
    );
  });
});

function fakeFetch(reply, { ok = true, status = 200 } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
    return {
      ok,
      status,
      json: async () => reply,
      text: async () => (typeof reply === 'string' ? reply : JSON.stringify(reply)),
    };
  };
  return { fetchImpl, calls };
}

const CLUSTER_TEXT = '{"clusters":[{"name":"Music","videoIds":["v1"]}]}';

describe('categorizeVideos', () => {
  it('posts to the Anthropic Messages API and reads content[0].text', async () => {
    const { fetchImpl, calls } = fakeFetch({ content: [{ type: 'text', text: CLUSTER_TEXT }] });
    const settings = { provider: 'anthropic', apiKey: 'sk-ant-test', baseUrl: '', model: '' };

    const result = await categorizeVideos(settings, [video()], fetchImpl);

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.headers['x-api-key'], 'sk-ant-test');
    assert.equal(calls[0].init.headers['anthropic-version'], '2023-06-01');
    assert.equal(calls[0].init.headers['anthropic-dangerous-direct-browser-access'], 'true');
    assert.equal(calls[0].body.model, 'claude-haiku-4-5-20251001');
    assert.equal(calls[0].body.stream, undefined, 'streaming was dropped');
    assert.equal(calls[0].body.messages[0].role, 'user');
    assert.ok(calls[0].body.messages[0].content.includes('A Title'));
    assert.equal(result.clusters[0].name, 'Music');
  });

  it('omits temperature for GPT-5/reasoning models on OpenAI chat/completions', async () => {
    const { fetchImpl, calls } = fakeFetch({ choices: [{ message: { role: 'assistant', content: CLUSTER_TEXT } }] });
    const settings = { provider: 'openai', apiKey: 'sk-test', baseUrl: '', model: 'gpt-5-nano' };

    const result = await categorizeVideos(settings, [video()], fetchImpl);

    assert.equal(calls[0].url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-test');
    assert.equal(calls[0].init.headers['x-api-key'], undefined);
    assert.equal(calls[0].body.model, 'gpt-5-nano');
    assert.equal('temperature' in calls[0].body, false);
    assert.equal(result.clusters[0].videoIds[0], 'v1');
  });

  it('sends temperature 0 for standard chat models and retries without it if rejected', async () => {
    let attempt = 0;
    const bodies = [];
    const fetchImpl = async (_url, init) => {
      attempt++;
      bodies.push(JSON.parse(init.body));
      if (attempt === 1) {
        return {
          ok: false,
          status: 400,
          text: async () => '{"error":{"message":"Unsupported value: temperature does not support 0"}}',
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: CLUSTER_TEXT } }] }),
      };
    };

    const result = await categorizeVideos({ provider: 'openai', apiKey: 'sk-test', model: 'gpt-4o-mini' }, [video()], fetchImpl);

    assert.equal(bodies.length, 2);
    assert.equal(bodies[0].temperature, 0);
    assert.equal('temperature' in bodies[1], false);
    assert.equal(result.clusters[0].name, 'Music');
  });

  it('parses JSON wrapped in prose without code fences', () => {
    const result = parseClusters('Here is the grouping:\n{"clusters":[{"name":"Music","videoIds":["a"]}]}\nDone.');
    assert.equal(result.clusters[0].name, 'Music');
  });

  it('chunks large playlists and merges categories that share a name', async () => {
    const many = Array.from({ length: 155 }, (_, i) => video({ id: `v${i}`, title: `Video ${i}` }));
    let callIdx = 0;
    const prompts = [];
    const fetchImpl = async (_url, init) => {
      const body = JSON.parse(init.body);
      prompts.push(body.messages[0].content);
      const slice = callIdx === 0 ? many.slice(0, 150) : many.slice(150);
      const name = callIdx === 0 ? 'Gaming' : 'gaming';
      callIdx++;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          content: [{ type: 'text', text: JSON.stringify({ clusters: [{ name, videoIds: slice.map(v => v.id) }] }) }],
        }),
      };
    };

    const result = await categorizeVideos({ provider: 'anthropic', apiKey: 'k' }, many, fetchImpl);

    assert.equal(prompts.length, 2);
    assert.equal(result.clusters.length, 1);
    assert.equal(result.clusters[0].videoIds.length, 155);
  });

  it('surfaces a clear error when output is truncated by token limit', async () => {
    const { fetchImpl } = fakeFetch({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"clusters":[' }] });
    await assert.rejects(
      categorizeVideos({ provider: 'anthropic', apiKey: 'k' }, [video()], fetchImpl),
      /truncated/i,
    );
  });

  it('omits the Authorization header for a keyless provider and honours a custom base URL', async () => {
    const { fetchImpl, calls } = fakeFetch({ choices: [{ message: { content: CLUSTER_TEXT } }] });
    const settings = { provider: 'ollama', apiKey: '', baseUrl: 'http://box.local:11434/v1/', model: '' };

    await categorizeVideos(settings, [video()], fetchImpl);

    assert.equal(calls[0].url, 'http://box.local:11434/v1/chat/completions');
    assert.equal(calls[0].init.headers.Authorization, undefined);
    assert.equal(calls[0].body.model, 'llama3.2');
  });

  it('rejects before fetching when a key-requiring provider has no key', async () => {
    const { fetchImpl, calls } = fakeFetch({});
    await assert.rejects(
      categorizeVideos({ provider: 'anthropic', apiKey: '' }, [video()], fetchImpl),
      /Anthropic: no API key configured/,
    );
    assert.equal(calls.length, 0);
  });

  it('rejects an unknown provider', async () => {
    await assert.rejects(categorizeVideos({ provider: 'bogus', apiKey: 'k' }, [video()]), /Unknown provider/);
  });

  it('rejects a custom provider with no base URL', async () => {
    await assert.rejects(
      categorizeVideos({ provider: 'custom', apiKey: 'k', model: 'm' }, [video()]),
      /no base URL/,
    );
  });

  it('reports non-OK responses with the provider label, status and truncated body', async () => {
    const longBody = 'x'.repeat(500);
    const { fetchImpl } = fakeFetch(longBody, { ok: false, status: 429 });
    await assert.rejects(
      categorizeVideos({ provider: 'openrouter', apiKey: 'k' }, [video()], fetchImpl),
      (err) => {
        assert.ok(err.message.startsWith('OpenRouter API error (429): '));
        assert.equal(err.message.length, 'OpenRouter API error (429): '.length + 300);
        return true;
      },
    );
  });

  it('rejects when the response has no text content', async () => {
    const { fetchImpl } = fakeFetch({ choices: [] });
    await assert.rejects(
      categorizeVideos({ provider: 'openai', apiKey: 'k' }, [video()], fetchImpl),
      /returned no text content/,
    );
  });
});

describe('listModels', () => {
  it('GETs /v1/models for Anthropic with the same headers and returns sorted ids', async () => {
    const { fetchImpl, calls } = fakeFetch({ data: [{ id: 'claude-sonnet-4-5' }, { id: 'claude-haiku-4-5-20251001' }] });

    const models = await listModels({ provider: 'anthropic', apiKey: 'sk-ant-test' }, fetchImpl);

    assert.equal(calls[0].url, 'https://api.anthropic.com/v1/models');
    assert.equal(calls[0].init.method, 'GET');
    assert.equal(calls[0].init.headers['x-api-key'], 'sk-ant-test');
    assert.equal(calls[0].init.headers['anthropic-dangerous-direct-browser-access'], 'true');
    assert.deepEqual(models, ['claude-haiku-4-5-20251001', 'claude-sonnet-4-5']);
  });

  it('GETs /models for OpenAI-compatible providers and de-duplicates ids', async () => {
    const { fetchImpl, calls } = fakeFetch({ object: 'list', data: [{ id: 'llama3.2' }, { id: 'gemma' }, { id: 'llama3.2' }, { object: 'noise' }] });

    const models = await listModels({ provider: 'ollama', baseUrl: 'http://localhost:11434/v1' }, fetchImpl);

    assert.equal(calls[0].url, 'http://localhost:11434/v1/models');
    assert.equal(calls[0].init.headers.Authorization, undefined);
    assert.deepEqual(models, ['gemma', 'llama3.2']);
  });

  it('does not require a model to be chosen yet', async () => {
    const { fetchImpl } = fakeFetch({ data: [{ id: 'm' }] });
    assert.deepEqual(await listModels({ provider: 'custom', apiKey: 'k', baseUrl: 'https://x.test/v1' }, fetchImpl), ['m']);
  });

  it('strips models/ prefixes from Gemini listModels responses', async () => {
    const { fetchImpl } = fakeFetch({
      data: [{ id: 'models/gemini-2.5-pro' }, { id: 'models/gemini-2.5-flash' }],
    });
    const models = await listModels({ provider: 'gemini', apiKey: 'g-key' }, fetchImpl);
    assert.deepEqual(models, ['gemini-2.5-flash', 'gemini-2.5-pro']);
  });

  it('surfaces non-OK responses with the provider label', async () => {
    const { fetchImpl } = fakeFetch('{"error":"bad key"}', { ok: false, status: 401 });
    await assert.rejects(
      listModels({ provider: 'openai', apiKey: 'k' }, fetchImpl),
      /OpenAI API error \(401\): \{"error":"bad key"\}/,
    );
  });
});
