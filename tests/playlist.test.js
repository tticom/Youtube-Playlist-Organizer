// tests/playlist.test.js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadGlobal } from './helpers/load-global.js';

// Load the real WLInnerTube for its findAll — the single shared tree-walk that
// WLPlaylist depends on heavily. It touches `document`/`crypto` only inside methods
// we never call here (getConfig, currentAuth, etc.), so it's safe to load without
// stubbing those globals. call/pageAll are stubbed per-test as before.
const realInnerTube = loadGlobal('content/innertube.js', 'WLInnerTube', {});

function load(innerTube = {}) {
  const stub = {
    findAll: realInnerTube.findAll.bind(realInnerTube),
    ...innerTube,
  };
  return loadGlobal('content/playlist.js', 'WLPlaylist', { WLInnerTube: stub });
}

function renderer(overrides = {}) {
  return {
    videoId: 'abc123',
    setVideoId: 'SET1',
    lengthSeconds: '520',
    title: { runs: [{ text: 'Some Video' }] },
    shortBylineText: { runs: [{ text: 'Some Channel' }] },
    thumbnailOverlays: [
      { thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched: 32 } },
    ],
    ...overrides,
  };
}

describe('WLPlaylist.browseIdFor', () => {
  it('maps WL to VLWL', () => {
    assert.equal(load().browseIdFor('WL'), 'VLWL');
  });
  it('prefixes other playlists with VL', () => {
    assert.equal(load().browseIdFor('PLabc'), 'VLPLabc');
  });
});

describe('WLPlaylist copying', () => {
  it('accepts a YouTube playlist URL or ID and rejects other hosts', () => {
    const playlist = load();
    assert.equal(playlist.playlistIdFromInput('https://www.youtube.com/playlist?list=PL1234567890'), 'PL1234567890');
    assert.equal(playlist.playlistIdFromInput('PL1234567890'), 'PL1234567890');
    assert.throws(() => playlist.playlistIdFromInput('https://other.example/playlist?list=PL1234567890'), /YouTube playlist URL/);
  });

  it('requires a private destination signal before copying', async () => {
    const privateList = load({ call: async () => ({ header: { playlistHeaderRenderer: { privacy: 'PRIVATE', title: { simpleText: 'My lessons' } } } }) });
    assert.equal((await privateList.privateTarget('PL1234567890')).title, 'My lessons');
    const publicList = load({ call: async () => ({ header: { playlistHeaderRenderer: { privacy: 'PUBLIC' } } }) });
    await assert.rejects(publicList.privateTarget('PL1234567890'), /private playlist/);
  });

  it('skips unavailable and already present videos', () => {
    const source = [
      { id: 'a' }, { id: 'b' }, { id: 'a' }, { id: '', unavailable: true },
    ];
    const result = load().copyCandidates(source, [{ id: 'b' }]);
    assert.deepEqual([...result.copy.map(video => video.id)], ['a']);
    assert.equal(result.unavailable, 1);
    assert.equal(result.alreadyPresent, 2);
  });

  it('adds in bounded batches in source order', async () => {
    const calls = [];
    const playlist = load({ call: async (endpoint, body) => {
      calls.push({ endpoint, body });
      return { status: 'STATUS_SUCCEEDED' };
    } });
    const videos = ['a', 'b', 'c'].map(id => ({ id }));
    assert.equal(await playlist.addEntries('PLtarget123', videos, { batchSize: 2 }), 3);
    assert.deepEqual(calls.map(call => call.body.actions.map(action => action.addedVideoId)), [['a', 'b'], ['c']]);
  });

  it('stops if YouTube does not confirm an add batch', async () => {
    let calls = 0;
    const playlist = load({ call: async () => { calls++; return { status: 'STATUS_FAILED' }; } });
    await assert.rejects(playlist.addEntries('PLtarget123', [{ id: 'a' }, { id: 'b' }]), /did not confirm/);
    assert.equal(calls, 1);
  });

  it('waits for copied videos to appear in the destination', async () => {
    const playlist = load();
    let reads = 0;
    playlist.readForCopy = async () => ++reads === 1 ? [] : [{ id: 'a' }];
    assert.deepEqual([...await playlist.verifyAdded('PLtarget123', [{ id: 'a' }], { timeoutMs: 100, intervalMs: 1 })], []);
    assert.equal(reads, 2);
  });
});

describe('WLPlaylist.normalize', () => {
  it('extracts every field', () => {
    const video = load().normalize(renderer());
    assert.equal(video.id, 'abc123');
    assert.equal(video.setVideoId, 'SET1');
    assert.equal(video.title, 'Some Video');
    assert.equal(video.channel, 'Some Channel');
    assert.equal(video.duration, 520);
    assert.equal(video.percentWatched, 32);
    assert.equal(video.unavailable, false);
  });

  it('defaults percentWatched to 0 when there is no resume overlay', () => {
    const video = load().normalize(renderer({ thumbnailOverlays: [] }));
    assert.equal(video.percentWatched, 0);
  });

  it('initialises enrichment fields to null', () => {
    const video = load().normalize(renderer());
    assert.equal(video.category, null);
    assert.equal(video.description, null);
  });

  it('marks entries with no title as unavailable', () => {
    const video = load().normalize(renderer({ title: undefined }));
    assert.equal(video.unavailable, true);
    assert.equal(video.title, '[Unavailable]');
  });

  it('marks isPlayable:false as unavailable even when the title is present', () => {
    const video = load().normalize(
      renderer({ isPlayable: false, title: { runs: [{ text: 'Deleted video' }] } })
    );
    assert.equal(video.unavailable, true);
    assert.equal(video.title, 'Deleted video');
  });

  it('falls back to the falsy-title check when isPlayable is absent', () => {
    const input = renderer({ title: undefined });
    assert.equal('isPlayable' in input, false);
    const video = load().normalize(input);
    assert.equal(video.unavailable, true);
  });

  it('treats isPlayable:true with a normal title as available', () => {
    const video = load().normalize(renderer({ isPlayable: true }));
    assert.equal(video.unavailable, false);
  });

  it('treats an absent isPlayable with a normal title as available', () => {
    const input = renderer();
    assert.equal('isPlayable' in input, false);
    assert.equal(load().normalize(input).unavailable, false);
  });

  it('returns null when there is no setVideoId, since reorder is impossible', () => {
    assert.equal(load().normalize(renderer({ setVideoId: undefined })), null);
  });

  it('extracts simpleText titles when runs is absent', () => {
    const video = load().normalize(renderer({ title: { simpleText: 'Plain Title' } }));
    assert.equal(video.unavailable, false);
    assert.equal(video.title, 'Plain Title');
  });

  it('defaults a missing channel to Unknown', () => {
    const video = load().normalize(renderer({ shortBylineText: undefined }));
    assert.equal(video.channel, 'Unknown');
  });
});

describe('WLPlaylist.read', () => {
  it('flattens every page into one list', async () => {
    const playlist = load({
      pageAll: async () => [
        { contents: [{ playlistVideoRenderer: renderer({ videoId: 'a', setVideoId: 'S1' }) }] },
        { contents: [{ playlistVideoRenderer: renderer({ videoId: 'b', setVideoId: 'S2' }) }] },
      ],
    });
    const videos = await playlist.read('WL');
    assert.deepEqual([...videos.map(v => v.id)], ['a', 'b']);
  });

  it('deduplicates entries repeated across pages', async () => {
    const dupe = { playlistVideoRenderer: renderer({ videoId: 'a', setVideoId: 'S1' }) };
    const playlist = load({ pageAll: async () => [{ contents: [dupe] }, { contents: [dupe] }] });
    const videos = await playlist.read('WL');
    assert.equal(videos.length, 1);
  });

  it('skips renderers with no setVideoId', async () => {
    const playlist = load({
      pageAll: async () => [{
        contents: [
          { playlistVideoRenderer: renderer({ videoId: 'a', setVideoId: 'S1' }) },
          { playlistVideoRenderer: renderer({ videoId: 'b', setVideoId: undefined }) },
        ],
      }],
    });
    const videos = await playlist.read('WL');
    assert.deepEqual([...videos.map(v => v.id)], ['a']);
  });
});

describe('WLPlaylist.buildMoveActions', () => {
  it('anchors the first item with MOVE_VIDEO_BEFORE', () => {
    const [first] = load().buildMoveActions(['A', 'B', 'C'], ['B', 'A', 'C']);
    assert.equal(first.action, 'ACTION_MOVE_VIDEO_BEFORE');
    assert.equal(first.setVideoId, 'A');
    assert.equal(first.movedSetVideoIdSuccessor, 'B');
  });

  it('chains every later item after its predecessor', () => {
    const actions = load().buildMoveActions(['A', 'B', 'C'], ['A', 'C', 'B']);
    assert.equal(actions.length, 1);
    assert.equal(actions[0].action, 'ACTION_MOVE_VIDEO_AFTER');
    assert.equal(actions[0].setVideoId, 'B');
    assert.equal(actions[0].movedSetVideoIdPredecessor, 'A');
  });

  it('does not move entries already in place', () => {
    assert.deepEqual([...load().buildMoveActions(['A', 'B', 'C'], ['A', 'B', 'C'])], []);
  });

  it('returns no actions for lists too short to reorder', () => {
    assert.deepEqual([...load().buildMoveActions(['A'])], []);
    assert.deepEqual([...load().buildMoveActions([])], []);
  });

  it('never omits the anchor, which YouTube treats as a silent no-op', () => {
    for (const action of load().buildMoveActions(['A', 'B', 'C'], ['C', 'B', 'A'])) {
      const anchored = action.movedSetVideoIdPredecessor || action.movedSetVideoIdSuccessor;
      assert.ok(anchored, `action for ${action.setVideoId} has no anchor`);
    }
  });
});

describe('WLPlaylist duplicate removal', () => {
  it('keeps the first occurrence of each video ID and ignores unidentified entries', () => {
    const videos = [
      { id: 'v1', setVideoId: 'A', title: 'One' },
      { id: 'v2', setVideoId: 'B', title: 'Two' },
      { id: 'v1', setVideoId: 'C', title: 'One' },
      { id: 'v1', setVideoId: 'D', title: 'One' },
      { id: '', setVideoId: 'E', title: '[Unavailable]' },
      { id: '', setVideoId: 'F', title: '[Unavailable]' },
    ];
    const duplicates = load().duplicateEntries(videos);
    assert.deepEqual([...duplicates.map(v => v.setVideoId)], ['C', 'D']);
    assert.deepEqual([...duplicates.map(v => v.keptSetVideoId)], ['A', 'A']);
  });

  it('sends only the later occurrence IDs as remove actions', async () => {
    const calls = [];
    const playlist = load({ call: async (endpoint, body) => {
      calls.push({ endpoint, body });
      return { status: 'STATUS_SUCCEEDED' };
    } });
    await playlist.removeEntries('WL', ['C', 'D']);
    assert.equal(calls.length, 1);
    assert.deepEqual([...calls[0].body.actions.map(a => ({ ...a }))], [
      { action: 'ACTION_REMOVE_VIDEO', setVideoId: 'C' },
      { action: 'ACTION_REMOVE_VIDEO', setVideoId: 'D' },
    ]);
  });

  it('does not send an empty removal and rejects a failed edit status', async () => {
    let calls = 0;
    const playlist = load({ call: async () => { calls++; return { status: 'STATUS_FAILED' }; } });
    await playlist.removeEntries('WL', []);
    assert.equal(calls, 0);
    await assert.rejects(() => playlist.removeEntries('WL', ['C']), /Playlist removal failed/);
  });
});

describe('WLPlaylist.applyOrder', () => {
  function withCalls(handlers) {
    const calls = [];
    const playlist = load({
      call: async (endpoint, body) => {
        calls.push({ endpoint, body });
        return handlers(endpoint, body, calls.length);
      },
      pageAll: async () => [handlers('browse', {}, calls.length)],
    });
    return { playlist, calls };
  }

  it('makes no edit call for a list too short to reorder', async () => {
    const { playlist, calls } = withCalls((endpoint) =>
      endpoint === 'browse/edit_playlist'
        ? { status: 'STATUS_SUCCEEDED' }
        : { contents: [{ playlistVideoRenderer: renderer({ videoId: 'a', setVideoId: 'A' }) }] }
    );
    await playlist.applyOrder('PLx', ['A']);
    const edits = calls.filter(c => c.endpoint === 'browse/edit_playlist');
    assert.equal(edits.length, 0);
  });

  it('batches all actions into one edit_playlist request', async () => {
    const { playlist, calls } = withCalls((endpoint) =>
      endpoint === 'browse/edit_playlist'
        ? { status: 'STATUS_SUCCEEDED' }
        : {
            contents: [
              { playlistVideoRenderer: renderer({ videoId: 'a', setVideoId: 'A' }) },
              { playlistVideoRenderer: renderer({ videoId: 'b', setVideoId: 'B' }) },
            ],
          }
    );
    await playlist.applyOrder('PLx', ['A', 'B'], { currentOrder: ['B', 'A'] });
    const edits = calls.filter(c => c.endpoint === 'browse/edit_playlist');
    assert.equal(edits.length, 1);
    assert.equal(edits[0].body.actions.length, 1);
    assert.equal(edits[0].body.playlistId, 'PLx');
  });

  it('reports applied:true once the order matches', async () => {
    const { playlist } = withCalls((endpoint) =>
      endpoint === 'browse/edit_playlist'
        ? { status: 'STATUS_SUCCEEDED' }
        : {
            contents: [
              { playlistVideoRenderer: renderer({ videoId: 'b', setVideoId: 'B' }) },
              { playlistVideoRenderer: renderer({ videoId: 'a', setVideoId: 'A' }) },
            ],
          }
    );
    const result = await playlist.applyOrder('PLx', ['B', 'A'], { currentOrder: ['A', 'B'] });
    assert.equal(result.applied, true);
  });

  it('reports applied:false when the order never converges', async () => {
    const { playlist } = withCalls((endpoint) =>
      endpoint === 'browse/edit_playlist'
        ? { status: 'STATUS_SUCCEEDED' }
        : {
            contents: [
              { playlistVideoRenderer: renderer({ videoId: 'a', setVideoId: 'A' }) },
              { playlistVideoRenderer: renderer({ videoId: 'b', setVideoId: 'B' }) },
            ],
          }
    );
    const result = await playlist.applyOrder('PLx', ['B', 'A'], { currentOrder: ['A', 'B'], timeoutMs: 50, intervalMs: 10 });
    assert.equal(result.applied, false);
  });

  it('retries on stale reads until the order converges', async () => {
    let browseCount = 0;
    const { playlist } = withCalls((endpoint) => {
      if (endpoint === 'browse/edit_playlist') {
        return { status: 'STATUS_SUCCEEDED' };
      }
      // endpoint === 'browse' (used by pageAll/read)
      browseCount++;
      if (browseCount === 1) {
        // Stale read - old order still visible due to server-side caching
        return {
          contents: [
            { playlistVideoRenderer: renderer({ videoId: 'a', setVideoId: 'A' }) },
            { playlistVideoRenderer: renderer({ videoId: 'b', setVideoId: 'B' }) },
          ],
        };
      }
      // Converged - new order now visible
      return {
        contents: [
          { playlistVideoRenderer: renderer({ videoId: 'b', setVideoId: 'B' }) },
          { playlistVideoRenderer: renderer({ videoId: 'a', setVideoId: 'A' }) },
        ],
      };
    });
    const result = await playlist.applyOrder('PLx', ['B', 'A'], { currentOrder: ['A', 'B'], timeoutMs: 500, intervalMs: 10 });
    assert.equal(result.applied, true);
    assert.ok(result.waitedMs > 0, 'should have polled and waited for convergence');
  });

  it('throws immediately when browse/edit_playlist reports a non-succeeded status', async () => {
    let browseReads = 0;
    const { playlist } = withCalls((endpoint) => {
      if (endpoint === 'browse/edit_playlist') return { status: 'STATUS_FAILED' };
      browseReads++;
      return { contents: [] };
    });
    await assert.rejects(
      () => playlist.applyOrder('PLx', ['B', 'A'], { currentOrder: ['A', 'B'], timeoutMs: 500, intervalMs: 10 }),
      /Playlist edit failed \(STATUS_FAILED\)/,
    );
    assert.equal(browseReads, 0);
  });
});
