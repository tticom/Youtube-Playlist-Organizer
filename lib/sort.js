// lib/sort.js
export const UNAVAILABLE_GROUP = 'Unavailable';

/** Watch percentages below this count as unwatched. Exactly this value counts as watched. */
export const WATCHED_THRESHOLD = 10;

export function effectiveProgress(video) {
  if (video.percentWatched < WATCHED_THRESHOLD) return 0;
  return video.percentWatched;
}

function compareStrings(a, b) {
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, { sensitivity: 'base' });
}

function compareTitles(a, b) {
  return compareStrings(a.title, b.title);
}

function uploadTime(video) {
  const value = video.uploadDate;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value) ? time : null;
}

function compareUpload(a, b, direction) {
  const left = uploadTime(a);
  const right = uploadTime(b);
  if (left === null) return right === null ? 0 : 1;
  if (right === null) return -1;
  return direction * (left - right);
}

const SIMPLE_SORTS = {
  duration: (a, b) => a.duration - b.duration,
  title: compareTitles,
  channel: (a, b) => compareStrings(a.channel, b.channel) || compareTitles(a, b),
  'upload-newest': (a, b) => compareUpload(a, b, -1),
  'upload-oldest': (a, b) => compareUpload(a, b, 1),
};

/**
 * The non-AI sorts: one comparator over the whole playlist, no groups. The
 * output deliberately carries no `cluster` key, which WLHeadings.boundariesFrom
 * reads as "no headings".
 * @param {'duration'|'title'|'channel'|'upload-newest'|'upload-oldest'} by
 */
export function buildSimpleSortOrder(videos, by = 'duration') {
  const comparator = SIMPLE_SORTS[by];
  if (!comparator) throw new Error(`Unknown sort: ${by}`);
  return [...videos].sort(comparator);
}

/** Follow the model's group and video order from the user's Sort prompt. */
export function buildPromptSortOrder(videos, clusterResult) {
  const available = videos.filter(v => !v.unavailable);
  const known = new Set(available.map(v => v.id));
  const assigned = new Set();
  const groups = new Map();
  const unclassified = [];
  for (const cluster of clusterResult.clusters || []) {
    const name = String(cluster.name || '').trim() || 'Unclassified';
    const target = /^unclassified$|^other$/i.test(name) ? unclassified :
      (groups.get(name.toLowerCase()) || (groups.set(name.toLowerCase(), { name, ids: [] }), groups.get(name.toLowerCase())).ids);
    for (const id of cluster.videoIds) {
      if (known.has(id) && !assigned.has(id)) { target.push(id); assigned.add(id); }
    }
  }
  const byId = new Map();
  for (const video of available) {
    if (!byId.has(video.id)) byId.set(video.id, []);
    byId.get(video.id).push(video);
    if (!assigned.has(video.id) && !unclassified.includes(video.id)) unclassified.push(video.id);
  }
  const ordered = [];
  const sequence = [...groups.values()].map(g => [g.name, g.ids]);
  if (unclassified.length) sequence.unshift(['Unclassified', unclassified]);
  for (const [name, ids] of sequence) {
    const list = ids.flatMap(id => byId.get(id));
    ordered.push(...list.map(v => ({ ...v, cluster: name, inProgress: effectiveProgress(v) > 0 })));
  }
  return [...ordered, ...videos.filter(v => v.unavailable).map(v => ({ ...v, cluster: UNAVAILABLE_GROUP }))];
}
