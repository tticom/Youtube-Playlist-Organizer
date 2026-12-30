// tests/sort.test.js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildPromptSortOrder, buildSimpleSortOrder, effectiveProgress, WATCHED_THRESHOLD } from '../lib/sort.js';

describe('buildPromptSortOrder', () => {
  it('keeps model group and video order, with unclassified first and unavailable last', () => {
    const videos = [
      { id: 'a', duration: 30, percentWatched: 0 },
      { id: 'b', duration: 90, percentWatched: 0 },
      { id: 'c', duration: 60, percentWatched: 0 },
      { id: 'x', unavailable: true },
    ];
    const clusters = { clusters: [
      { name: 'Science', videoIds: ['a', 'b'] },
      { name: 'Unclassified', videoIds: ['c'] },
    ] };
    const result = buildPromptSortOrder(videos, clusters);
    assert.deepEqual(result.map(v => [v.id, v.cluster]), [
      ['c', 'Unclassified'], ['a', 'Science'], ['b', 'Science'], ['x', 'Unavailable'],
    ]);
  });

  it('retains repeated playlist entries for the same video ID', () => {
    const videos = [
      { id: 'a', setVideoId: 'one', percentWatched: 0 },
      { id: 'a', setVideoId: 'two', percentWatched: 0 },
    ];
    const order = buildPromptSortOrder(videos, { clusters: [{ name: 'Music', videoIds: ['a'] }] });
    assert.deepEqual(order.map(v => v.setVideoId), ['one', 'two']);
  });
});

function video(overrides = {}) {
  return {
    id: 'v', setVideoId: 'S', title: 'T', channel: 'C',
    duration: 600, percentWatched: 0, category: null,
    description: null, unavailable: false,
    ...overrides,
  };
}

describe('effectiveProgress', () => {
  it('treats progress below the threshold as unwatched', () => {
    assert.equal(effectiveProgress(video({ percentWatched: 9 })), 0);
  });

  it('treats exactly the threshold as watched', () => {
    assert.equal(effectiveProgress(video({ percentWatched: WATCHED_THRESHOLD })), WATCHED_THRESHOLD);
  });

});

describe('buildSimpleSortOrder', () => {
  const ids = (order) => order.map(v => v.id);

  it('duration is shortest first and the default', () => {
    const videos = [video({ id: 'b', duration: 9 }), video({ id: 'a', duration: 1 }), video({ id: 'c', duration: 5 })];
    assert.deepEqual(ids(buildSimpleSortOrder(videos, 'duration')), ['a', 'c', 'b']);
    assert.deepEqual(ids(buildSimpleSortOrder(videos)), ['a', 'c', 'b'], 'duration is the default');
  });

  it('title is A to Z, ignoring case and accents', () => {
    const videos = [video({ id: 'z', title: 'zebra' }), video({ id: 'e', title: 'Éclair' }), video({ id: 'a', title: 'apple' })];
    assert.deepEqual(ids(buildSimpleSortOrder(videos, 'title')), ['a', 'e', 'z']);
  });

  it('channel is channel A to Z, then title within a channel', () => {
    const videos = [
      video({ id: 'b2', channel: 'Beta', title: 'Two' }),
      video({ id: 'a1', channel: 'alpha', title: 'One' }),
      video({ id: 'b1', channel: 'beta', title: 'One' }),
    ];
    assert.deepEqual(ids(buildSimpleSortOrder(videos, 'channel')), ['a1', 'b1', 'b2']);
  });

  it('sorts by upload date in either direction and keeps missing dates last', () => {
    const videos = [
      video({ id: 'missing', uploadDate: null }),
      video({ id: 'old', uploadDate: '2020-01-01' }),
      video({ id: 'new', uploadDate: '2024-02-03' }),
    ];
    assert.deepEqual(ids(buildSimpleSortOrder(videos, 'upload-newest')), ['new', 'old', 'missing']);
    assert.deepEqual(ids(buildSimpleSortOrder(videos, 'upload-oldest')), ['old', 'new', 'missing']);
  });

  it('is stable: equal keys keep playlist order', () => {
    const videos = [video({ id: 'x', duration: 5, title: 'Same', channel: 'C' }), video({ id: 'y', duration: 5, title: 'Same', channel: 'C' })];
    for (const by of ['duration', 'title', 'channel']) {
      assert.deepEqual(ids(buildSimpleSortOrder(videos, by)), ['x', 'y'], by);
    }
  });

  it('sorts a missing title or channel as empty text instead of throwing', () => {
    const videos = [video({ id: 'a', title: 'A', channel: 'C' }), video({ id: 'n', title: undefined, channel: undefined })];
    assert.deepEqual(ids(buildSimpleSortOrder(videos, 'title')), ['n', 'a']);
    assert.deepEqual(ids(buildSimpleSortOrder(videos, 'channel')), ['n', 'a']);
  });

  it('does not mutate the input and adds no cluster or inProgress key', () => {
    const videos = [video({ id: 'b', title: 'B' }), video({ id: 'a', title: 'A' })];
    const order = buildSimpleSortOrder(videos, 'title');
    assert.deepEqual(ids(videos), ['b', 'a']);
    assert.equal('cluster' in order[0], false);
    assert.equal('inProgress' in order[0], false);
  });

  it('rejects an unknown sort', () => {
    assert.throws(() => buildSimpleSortOrder([video()], 'views'), /Unknown sort/);
  });
});
