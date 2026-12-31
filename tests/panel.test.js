// tests/panel.test.js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadGlobal } from './helpers/load-global.js';

// content/panel.js runs side-effecting code at load time: it sets up a
// MutationObserver, a yt-navigate-finish listener, and calls syncTrigger() once.
// syncTrigger() reads location.pathname/href and, on a playlist page, calls
// WLModal.mountTrigger — so the sandbox must stub `document`, `location`,
// `MutationObserver`, `window`, and `WLModal` even for tests that only want to
// drive WLPanel's methods directly.

const locationStub = {
  href: 'https://www.youtube.com/playlist?list=WL',
  pathname: '/not-playlist', // keeps load-time syncTrigger() from mounting the trigger
  search: '?list=WL',
};

const documentStub = {
  body: {},
  readyState: 'loading',
  querySelector: () => null,
  createElement: () => ({}),
  addEventListener: () => {},
};

class MutationObserverStub {
  observe() {}
  disconnect() {}
}

function loadPanel(sandbox = {}) {
  return loadGlobal('content/panel.js', 'WLPanel', {
    document: documentStub,
    location: locationStub,
    MutationObserver: MutationObserverStub,
    window: { addEventListener: () => {} },
    setInterval: () => 0,
    clearInterval: () => {},
    WLModal: {
      mountTrigger() {},
      removeTrigger() {},
      syncHeadingsToggle() {},
      verifyTrigger() { return { present: false }; },
      close() {},
      open() {},
      showBusy() {},
      showError() {},
      setStatus() {},
    },
    WLViewSort: { ensureManual: async () => 'manual', current: () => 'Manual' },
    WLInnerTube: { resetConfig() {} },
    WLPlaylist: {},
    WLEnrich: {},
    WLStorage: {
      getGroupMap: async () => ({}),
      setGroupMap: async () => {},
    },
    WLHeadings: {
      boundariesFrom: () => [],
      hashIds: () => '',
      watch() {},
      stop() {},
      clear() {},
    },
    chrome: { runtime: { sendMessage: async () => ({ success: true, sortOrder: [] }) } },
    ...sandbox,
  });
}

/**
 * Loads WLPanel wired with stubs for chrome.runtime.sendMessage,
 * WLPlaylist.read/applyOrder, WLEnrich.enrich and a spyable WLModal: everything
 * runSort() and applySort() touch.
 *
 * `reload` stubs `location.reload` (needed by applySort's post-sort reload).
 * `runTimers`, when set, makes the sandboxed `setTimeout` invoke its callback
 * synchronously instead of scheduling a real 1.2s wait.
 * `sortOrder`/`playlistId`, when set, seed WLPanel state so applySort() can be
 * called directly without going through runSort() first.
 * `setGroupMap`, when set, replaces the default no-op WLStorage.setGroupMap,
 * used by the post-sort persistence tests to observe ordering and timing.
 */
function loadPanelWithStubs({ sendMessage, enrich, videos, applyOrder, reload, runTimers, sortOrder, playlistId, setGroupMap, ensureManual }) {
  const modalCalls = { showBusy: [], showError: [], headingsToggle: [], handlers: null };
  const sandbox = {
    chrome: { runtime: { sendMessage } },
    WLViewSort: { ensureManual: ensureManual || (async () => 'manual'), current: () => 'Manual' },
    WLPlaylist: { read: async () => videos ?? sortOrder, applyOrder: applyOrder || (async () => ({ applied: true, waitedMs: 0 })) },
    WLEnrich: { enrich },
    WLStorage: {
      setGroupMap: setGroupMap || (async () => {}),
      getGroupMap: async () => ({}),
    },
    WLHeadings: {
      boundariesFrom: (order) => order,
      hashIds: () => 'hash',
      watch() {},
      stop() {},
      clear() {},
    },
    WLModal: {
      mountTrigger() {},
      removeTrigger() {},
      syncHeadingsToggle(state) { modalCalls.headingsToggle.push(state); },
      verifyTrigger() { return { present: false }; },
      close() {},
      open(handlers) { modalCalls.handlers = handlers; },
      showBusy(text) { modalCalls.showBusy.push(text); },
      showError(msg) { modalCalls.showError.push(msg); },
      setStatus() {},
    },
  };
  // The post-sort refresh waits 1.2s; never leave a real timer behind.
  sandbox.setTimeout = runTimers ? (fn) => { fn(); return 0; } : () => 0;
  if (reload) sandbox.location = { ...locationStub, reload };
  const WLPanel = loadPanel(sandbox);
  if (sortOrder) WLPanel.currentSortOrder = sortOrder;
  if (playlistId) WLPanel.currentPlaylistId = playlistId;
  return { WLPanel, modalCalls, WLModal: sandbox.WLModal };
}

describe('runSort mode selection', () => {
  it('sends LEARNING_ORDER for the AI learning mode', async () => {
    const sent = [];
    const { WLPanel } = loadPanelWithStubs({
      sendMessage: async (msg) => { sent.push(msg); return { success: true, sortOrder: [] }; },
      videos: [{ id: 'a', setVideoId: 'A' }],
    });
    await WLPanel.runSort('learning');
    assert.equal(sent[0].type, 'LEARNING_ORDER');
  });

  it('fetches upload dates before sending an upload-age sort', async () => {
    const sent = [];
    let enriched = false;
    const { WLPanel } = loadPanelWithStubs({
      sendMessage: async (msg) => { sent.push(msg); return { success: true, sortOrder: [] }; },
      enrich: async (videos) => { enriched = true; videos[0].uploadDate = '2024-01-01'; },
      videos: [{ id: 'a', setVideoId: 'A' }],
    });
    await WLPanel.runSort('upload-newest');
    assert.equal(enriched, true);
    assert.equal(sent[0].by, 'upload-newest');
    assert.equal(sent[0].videos[0].uploadDate, '2024-01-01');
  });

  it('reports when YouTube returns no upload dates', async () => {
    const sent = [];
    const { WLPanel, modalCalls } = loadPanelWithStubs({
      sendMessage: async (msg) => { sent.push(msg); return { success: true, sortOrder: [] }; },
      enrich: async () => {},
      videos: [{ id: 'a', setVideoId: 'A' }],
    });
    await WLPanel.runSort('upload-oldest');
    assert.equal(sent.length, 0);
    assert.match(modalCalls.showError[0], /did not provide upload dates/);
  });
  it('sends SORT_BY_DURATION and never enriches in duration mode', async () => {
    const sent = [];
    let enriched = false;
    const { WLPanel } = loadPanelWithStubs({
      sendMessage: async (msg) => { sent.push(msg); return { success: true, sortOrder: [] }; },
      enrich: async () => { enriched = true; },
      videos: [{ id: 'a', setVideoId: 'A', duration: 60, percentWatched: 0 }],
    });

    await WLPanel.runSort('duration');

    assert.equal(sent.length, 1);
    assert.equal(sent[0].type, 'SORT_BY_DURATION');
    assert.equal(enriched, false, 'duration mode must not pay for enrichment');
  });

  it('sends SORT_BY_DURATION with by: duration and the unchanged busy text in duration mode', async () => {
    const sent = [];
    const { WLPanel, modalCalls } = loadPanelWithStubs({
      sendMessage: async (msg) => { sent.push(msg); return { success: true, sortOrder: [] }; },
      enrich: async () => {},
      videos: [{ id: 'a', setVideoId: 'A', duration: 60, percentWatched: 0 }],
    });

    await WLPanel.runSort('duration');

    assert.equal(sent[0].by, 'duration');
    assert.ok(modalCalls.showBusy.includes('Sorting by duration...'));
  });

  for (const mode of ['title', 'channel']) {
    it(`sends SORT_BY_DURATION with by: ${mode} and never enriches in ${mode} mode`, async () => {
      const sent = [];
      let enriched = false;
      const { WLPanel, modalCalls } = loadPanelWithStubs({
        sendMessage: async (msg) => { sent.push(msg); return { success: true, sortOrder: [] }; },
        enrich: async () => { enriched = true; },
        videos: [{ id: 'a', setVideoId: 'A', duration: 60, percentWatched: 0 }],
      });

      await WLPanel.runSort(mode);

      assert.equal(sent.length, 1);
      assert.equal(sent[0].type, 'SORT_BY_DURATION');
      assert.equal(sent[0].by, mode);
      assert.equal(enriched, false);
      assert.ok(modalCalls.showBusy.includes(`Sorting by ${mode}...`));
    });
  }

  it('enriches and sends ANALYZE with the videos in ai mode', async () => {
    const sent = [];
    let enriched = false;
    const { WLPanel } = loadPanelWithStubs({
      sendMessage: async (msg) => { sent.push(msg); return { success: true, sortOrder: [] }; },
      enrich: async () => { enriched = true; },
      videos: [{ id: 'a', setVideoId: 'A', duration: 60, percentWatched: 0 }],
    });

    await WLPanel.runSort('ai');

    assert.equal(enriched, true);
    assert.equal(sent[0].type, 'ANALYZE');
    assert.equal(sent[0].videos.length, 1);
  });
});

describe('a sort mode applies its result with no second click', () => {
  const videos = [
    { id: 'a', setVideoId: 'A', duration: 90, percentWatched: 0 },
    { id: 'b', setVideoId: 'B', duration: 30, percentWatched: 0 },
  ];
  const sorted = [videos[1], videos[0]];
  const enrich = async (list) => { for (const video of list) video.uploadDate = '2024-01-01'; };

  for (const mode of ['ai', 'learning', 'duration', 'title', 'channel', 'upload-newest', 'upload-oldest']) {
    it(`${mode}: writes the returned order`, async () => {
      const applied = [];
      const { WLPanel, modalCalls } = loadPanelWithStubs({
        sendMessage: async () => ({ success: true, sortOrder: sorted }),
        enrich,
        videos,
        applyOrder: async (playlistId, ordered) => { applied.push([playlistId, [...ordered]]); return { applied: true, waitedMs: 0 }; },
      });

      await WLPanel.runSort(mode);

      assert.deepEqual(applied, [['WL', ['B', 'A']]]);
      assert.deepEqual(modalCalls.showError, []);
      assert.match(modalCalls.showBusy.at(-1), /Sort complete/);
    });
  }

  it('cancelling while the model is still working writes nothing', async () => {
    let writes = 0;
    const context = loadPanelWithStubs({
      sendMessage: async () => { context.modalCalls.handlers.onCancel(); return { success: true, sortOrder: sorted }; },
      enrich,
      videos,
      applyOrder: async () => { writes++; return { applied: true, waitedMs: 0 }; },
    });
    context.WLPanel.openModal();

    await context.WLPanel.runSort('ai');

    assert.equal(writes, 0);
  });

  it('writes nothing when the sort itself fails', async () => {
    let writes = 0;
    const { WLPanel, modalCalls } = loadPanelWithStubs({
      sendMessage: async () => ({ success: false, error: 'no key' }),
      enrich,
      videos,
      applyOrder: async () => { writes++; return { applied: true, waitedMs: 0 }; },
    });

    await WLPanel.runSort('ai');

    assert.equal(writes, 0);
    assert.deepEqual(modalCalls.showError, ['no key']);
  });
});

describe('page observer', () => {
  function loadObserved() {
    const calls = { mounts: 0, timers: [] };
    let fire;
    const location = {
      href: 'https://www.youtube.com/playlist?list=PL1', pathname: '/playlist', search: '?list=PL1',
    };
    const WLPanel = loadPanel({
      location,
      setTimeout: (fn) => { calls.timers.push(fn); return calls.timers.length; },
      MutationObserver: class { constructor(callback) { fire = callback; } observe() {} disconnect() {} },
      WLModal: {
        mountTrigger() { calls.mounts++; return false; }, removeTrigger() {}, syncHeadingsToggle() {},
        verifyTrigger() { return { present: true }; }, close() {},
      },
    });
    calls.mounts = 0;
    return { WLPanel, calls, location, fire: () => fire([]) };
  }

  it('answers a burst of mutations with one delayed pass, so it cannot starve the page', () => {
    const { calls, fire } = loadObserved();
    for (let i = 0; i < 100; i++) fire();
    assert.equal(calls.mounts, 0, 'nothing runs synchronously inside the observer');
    assert.equal(calls.timers.length, 1);

    calls.timers[0]();
    assert.equal(calls.mounts, 1);
    fire();
    assert.equal(calls.timers.length, 2, 'the next burst gets its own pass');
  });

  it('retires the current run at once when the URL changes', () => {
    const { WLPanel, calls, location, fire } = loadObserved();
    const before = WLPanel._runId;
    location.href = 'https://www.youtube.com/playlist?list=PL2';
    fire();
    assert.equal(WLPanel._runId, before + 1);
    assert.equal(calls.timers.length, 0);
  });
});

describe('copy to private playlist', () => {
  function loadCopy({ source, candidates }) {
    const shown = { errors: [], results: [], writes: [] };
    const panel = loadPanel({
      WLPlaylist: {
        playlistIdFromInput: () => 'PLtarget123',
        privateTarget: async () => ({ title: 'My course' }),
        readForCopy: async (id) => (id === 'WL' ? source : []),
        copyCandidates: () => ({ copy: candidates, unavailable: 0, alreadyPresent: 0 }),
        addEntries: async (id, videos) => { shown.writes.push([id, videos.length]); return videos.length; },
        verifyAdded: async () => [],
      },
      WLModal: {
        removeTrigger() {}, close() {}, showBusy() {}, setStatus() {},
        showCopyResult(result) { shown.results.push(result); },
        showError(message) { shown.errors.push(message); },
      },
    });
    return { panel, shown };
  }
  const lessons = [{ id: 'a', setVideoId: null, title: 'Lesson 1' }];

  it('copies straight away and reports what was added', async () => {
    const { panel, shown } = loadCopy({ source: lessons, candidates: lessons });
    await panel.copyPlaylist('https://www.youtube.com/playlist?list=PLtarget123');
    assert.deepEqual(shown.writes, [['PLtarget123', 1]]);
    assert.equal(shown.results[0].added, 1);
    assert.equal(shown.results[0].targetTitle, 'My course');
  });

  it('writes nothing when every video is already there', async () => {
    const { panel, shown } = loadCopy({ source: lessons, candidates: [] });
    await panel.copyPlaylist('PLtarget123');
    assert.equal(shown.writes.length, 0);
    assert.equal(shown.results[0].added, 0);
  });

  it('reports an unreadable source instead of copying nothing', async () => {
    const { panel, shown } = loadCopy({ source: [], candidates: [] });
    await panel.copyPlaylist('PLtarget123');
    assert.equal(shown.writes.length, 0);
    assert.match(shown.errors[0], /Could not read any videos/);
  });
});

describe('duplicate removal', () => {
  const before = [
    { id: 'v1', setVideoId: 'A', title: 'One' },
    { id: 'v2', setVideoId: 'B', title: 'Two' },
    { id: 'v1', setVideoId: 'C', title: 'One' },
  ];

  it('previews later copies, verifies the live order, then requests a fresh list', async () => {
    let reads = 0;
    const removed = [];
    const cleared = [];
    const shown = [];
    const messages = [];
    let reloaded = false;
    const panel = loadPanel({
      WLPlaylist: {
        read: async () => ++reads < 3 ? before : before.slice(0, 2),
        duplicateEntries: () => [{ ...before[2], keptSetVideoId: 'A' }],
        removeEntries: async (playlistId, ids) => { removed.push([playlistId, ...ids]); },
      },
      WLModal: {
        mountTrigger() {}, removeTrigger() {}, syncHeadingsToggle() {}, verifyTrigger() { return { present: false }; },
        close() {}, open() {}, showBusy() {}, showError() {}, setStatus() {},
        showDuplicates(items) { shown.push([...items]); },
      },
      WLStorage: {
        setGroupMap: async (map) => { cleared.push(['group', { ...map }]); },
        setUndo: async (state) => { cleared.push(['undo', { ...state }]); },
      },
      location: { ...locationStub, reload: () => { reloaded = true; } },
      chrome: { runtime: { sendMessage: async (message) => { messages.push(message); return { success: true }; } } },
      setTimeout: (fn) => { fn(); return 0; },
    });

    await panel.findDuplicates();
    assert.equal(shown.length, 1);
    assert.equal(removed.length, 0);
    await panel.removeDuplicates();
    assert.deepEqual(removed, [['WL', 'C']]);
    assert.equal(reads, 3);
    assert.deepEqual(cleared, [['group', {}]]);
    assert.deepEqual(messages.map(message => message.type), ['REFRESH_PLAYLIST']);
    assert.equal(reloaded, false);
  });

  it('does not remove anything if the playlist changed after preview', async () => {
    let reads = 0;
    let writes = 0;
    const errors = [];
    const panel = loadPanel({
      WLPlaylist: {
        read: async () => ++reads === 1 ? before : [before[1], before[0], before[2]],
        duplicateEntries: () => [{ ...before[2], keptSetVideoId: 'A' }],
        removeEntries: async () => { writes++; },
      },
      WLModal: {
        mountTrigger() {}, removeTrigger() {}, syncHeadingsToggle() {}, verifyTrigger() { return { present: false }; },
        close() {}, open() {}, showBusy() {}, showError(message) { errors.push(message); },
        setStatus() {}, showDuplicates() {},
      },
    });
    await panel.findDuplicates();
    await panel.removeDuplicates();
    assert.equal(writes, 0);
    assert.match(errors[0], /playlist changed since the duplicate preview/i);
  });
});

describe('runSort — stale run supersession (run token)', () => {
  // Both scenarios below drive the SAME WLPanel instance through two overlapping
  // runSort() calls, the way a real Cancel-then-switch-modes or navigate-mid-sort
  // sequence would. Run A is parked on a controllable deferred promise so run B can
  // start, finish, and render before A is allowed to resume — proving A's late
  // arrival is a no-op rather than a race that sometimes passes.

  it('a superseded run writes nothing: only the newer run\'s order is applied', async () => {
    let resolveA;
    let signalReachedA;
    const deferredA = new Promise((resolve) => { resolveA = resolve; });
    const reachedA = new Promise((resolve) => { signalReachedA = resolve; });

    const applied = [];
    const { WLPanel } = loadPanelWithStubs({
      applyOrder: async (_id, ordered) => { applied.push([...ordered]); return { applied: true, waitedMs: 0 }; },
      sendMessage: async (msg) => {
        if (msg.type === 'ANALYZE') {
          // Run A (ai mode) blocks here until the test lets it through.
          signalReachedA();
          await deferredA;
          return { success: true, sortOrder: [{ id: 'x', setVideoId: 'X', cluster: 'Topic', duration: 60 }] };
        }
        // Run B (duration mode) resolves immediately.
        return { success: true, sortOrder: [{ id: 'x', setVideoId: 'X', duration: 30 }] };
      },
      enrich: async () => {},
      videos: [{ id: 'x', setVideoId: 'X', duration: 60, percentWatched: 0 }],
    });

    const runA = WLPanel.runSort('ai'); // starts; will park inside the ANALYZE sendMessage call
    await reachedA; // wait until A is actually parked, not just "started"
    await WLPanel.runSort('duration'); // supersedes A (bumps _runId) and completes fully

    assert.deepEqual(applied, [['X']], 'run B applied its order');

    resolveA(); // let A resume — its runId no longer matches WLPanel._runId
    await runA;

    assert.deepEqual(applied, [['X']], 'the stale run must not write once it resolves');
  });

  it('a superseded run does not call WLModal.showError when it fails after being superseded', async () => {
    let rejectA;
    let signalReachedA;
    const deferredA = new Promise((_resolve, reject) => { rejectA = reject; });
    const reachedA = new Promise((resolve) => { signalReachedA = resolve; });

    const { WLPanel, modalCalls } = loadPanelWithStubs({
      sendMessage: async (msg) => {
        if (msg.type === 'ANALYZE') {
          signalReachedA();
          await deferredA; // will reject once the test triggers it
        }
        return { success: true, sortOrder: [{ id: 'x', setVideoId: 'X', duration: 30 }] };
      },
      enrich: async () => {},
      videos: [{ id: 'x', setVideoId: 'X', duration: 60, percentWatched: 0 }],
    });

    const runA = WLPanel.runSort('ai'); // starts; will park inside the ANALYZE sendMessage call
    await reachedA; // wait until A is actually parked, not just "started"
    await WLPanel.runSort('duration'); // supersedes A (bumps _runId) and completes fully

    rejectA(new Error('boom')); // A's sendMessage now throws, caught by runSort's catch block
    await runA;

    assert.equal(
      modalCalls.showError.length,
      0,
      'a superseded run must not paint an error over a newer run'
    );
  });
});

describe('applySort — post-sort reload', () => {
  it('requests a cache-bypassing refresh after a confirmed sort', async () => {
    let reloaded = false;
    const messages = [];
    const { WLPanel } = loadPanelWithStubs({
      applyOrder: async () => ({ applied: true, waitedMs: 1200 }),
      sendMessage: async (message) => { messages.push(message); return { success: true }; },
      reload: () => { reloaded = true; },
      runTimers: true,
      sortOrder: [{ id: 'a', setVideoId: 'A' }],
      playlistId: 'WL',
    });

    await WLPanel.applySort();
    assert.deepEqual(messages.map(message => message.type), ['REFRESH_PLAYLIST']);
    assert.equal(reloaded, false);
  });

  it('does NOT reload when the order never converged', async () => {
    let reloaded = false;
    const { WLPanel, modalCalls } = loadPanelWithStubs({
      applyOrder: async () => ({ applied: false, waitedMs: 10000 }),
      reload: () => { reloaded = true; },
      runTimers: true,
      sortOrder: [{ id: 'a', setVideoId: 'A' }],
      playlistId: 'WL',
    });

    await WLPanel.applySort();
    assert.equal(reloaded, false, 'a failed sort must leave the error on screen');
    assert.equal(modalCalls.showError.length, 1);
  });

  it('does NOT reload when applyOrder throws', async () => {
    let reloaded = false;
    const { WLPanel, modalCalls } = loadPanelWithStubs({
      applyOrder: async () => { throw new Error('network blew up'); },
      reload: () => { reloaded = true; },
      runTimers: true,
      sortOrder: [{ id: 'a', setVideoId: 'A' }],
      playlistId: 'WL',
    });

    await WLPanel.applySort();
    assert.equal(reloaded, false, 'a thrown apply error must leave the error on screen');
    assert.deepEqual(modalCalls.showError, ['network blew up']);
  });

  it('a superseded apply does not reload and does not announce success', async () => {
    let resolveApply;
    let signalReachedApply;
    const deferredApply = new Promise((resolve) => { resolveApply = resolve; });
    const reachedApply = new Promise((resolve) => { signalReachedApply = resolve; });

    let reloaded = false;
    const { WLPanel, modalCalls } = loadPanelWithStubs({
      applyOrder: async () => {
        signalReachedApply();
        await deferredApply;
        return { applied: true, waitedMs: 1200 };
      },
      reload: () => { reloaded = true; },
      runTimers: true,
      sortOrder: [{ id: 'a', setVideoId: 'A' }],
      playlistId: 'WL',
    });

    const apply = WLPanel.applySort(); // parks inside applyOrder
    await reachedApply;

    // Simulate navigating away mid-apply, exactly what resetForNavigation() does
    // to the run token.
    WLPanel._runId++;

    resolveApply(); // let the stale apply resolve now that a newer session owns the token
    await apply;

    assert.equal(reloaded, false, 'a superseded apply must not reload the page out from under a newer session');
    assert.ok(
      !modalCalls.showBusy.some(text => text.startsWith('Sort complete')),
      'a superseded apply must not announce success into a newer session'
    );
  });

  it('does not reload when the run token changes before the reload timer fires', async () => {
    // The ownership check that gates scheduling the timer is not enough: if
    // the user clicks into a video within the 1.2s window (bumping _runId the
    // same way resetForNavigation() does), the timer must not fire a reload
    // for the page the user already left.
    let reloaded = false;
    let scheduledFn;

    const WLPanel = loadPanel({
      WLPlaylist: {
        read: async () => [{ id: 'a', setVideoId: 'A', duration: 60 }],
        applyOrder: async () => ({ applied: true, waitedMs: 1200 }),
      },
      WLHeadings: {
        boundariesFrom: () => [],
        hashIds: () => 'hash',
        watch() {}, stop() {}, clear() {},
      },
      WLStorage: { setGroupMap: async () => {}, getGroupMap: async () => ({}) },
      location: { ...locationStub, reload: () => { reloaded = true; } },
      setTimeout: (fn) => { scheduledFn = fn; return 1; },
    });
    WLPanel.currentSortOrder = [{ id: 'a', setVideoId: 'A' }];
    WLPanel.currentPlaylistId = 'WL';

    await WLPanel.applySort();
    assert.ok(scheduledFn, 'setup: applySort must schedule a reload timer');

    WLPanel._runId++; // simulate navigating within the 1.2s window
    scheduledFn(); // the timer fires now that a newer session owns the token

    assert.equal(reloaded, false, 'the reload callback must re-check ownership when it fires, not just when scheduled');
  });
});

describe('applySort — group map persistence', () => {
  it('does not send moves when the playlist changed while it was being sorted', async () => {
    let writes = 0;
    const { WLPanel, modalCalls } = loadPanelWithStubs({
      videos: [{ id: 'b', setVideoId: 'B' }],
      sortOrder: [{ id: 'a', setVideoId: 'A' }],
      playlistId: 'WL',
      applyOrder: async () => { writes++; return { applied: true, waitedMs: 0 }; },
    });

    await WLPanel.applySort();
    assert.equal(writes, 0);
    assert.match(modalCalls.showError[0], /playlist changed while it was being sorted/i);
  });

  it('persists the group map before scheduling the reload, and awaits the write', async () => {
    const events = [];
    let persistedMap;

    const { WLPanel } = loadPanelWithStubs({
      applyOrder: async () => ({ applied: true, waitedMs: 1200 }),
      reload: () => { events.push('reload'); },
      runTimers: true,
      sortOrder: [{ id: 'a', setVideoId: 'A', cluster: 'Music' }],
      playlistId: 'WL',
      setGroupMap: async (map) => {
        persistedMap = map;
        events.push('setGroupMap-called');
        // A real (unstubbed) delay: setTimeout here is the test file's own
        // Node global, not the sandbox's overridden one, so this genuinely
        // yields. If applySort scheduled the reload without awaiting this
        // promise, 'reload' would land before 'setGroupMap-resolved'.
        await new Promise((resolve) => setTimeout(resolve, 10));
        events.push('setGroupMap-resolved');
      },
    });

    await WLPanel.applySort();

    assert.deepEqual(events, ['setGroupMap-called', 'setGroupMap-resolved', 'reload']);
    assert.equal(persistedMap.playlistId, 'WL');
  });

  it('clears the stored group map in duration mode, where boundariesFrom returns an empty array', async () => {
    // Regression: this used to SKIP the write when boundaries were empty, which
    // is not neutral — a previous AI sort's grouping survived it, and
    // restoreHeadings() re-injected those headings after the reload, scattered
    // through the new duration order. Its staleness check does not catch that,
    // because hashIds is order-independent: re-sorting the same set of videos
    // leaves the hash identical. The write must therefore clear the map.
    //
    // buildDurationSortOrder videos carry no `cluster` key at all, so the real
    // WLHeadings.boundariesFrom(...) returns []. Uses loadPanel() directly (not
    // loadPanelWithStubs, whose default WLHeadings.boundariesFrom stub just
    // echoes the order back) so the empty-boundaries case is actually exercised.
    const stored = [];
    const headingCalls = [];

    const WLPanel = loadPanel({
      WLPlaylist: {
        read: async () => [{ id: 'a', setVideoId: 'A', duration: 60 }],
        applyOrder: async () => ({ applied: true, waitedMs: 1200 }),
      },
      WLHeadings: {
        boundariesFrom: () => [],
        hashIds: () => 'hash',
        watch() {},
        stop() { headingCalls.push('stop'); },
        clear() { headingCalls.push('clear'); },
      },
      WLStorage: {
        setGroupMap: async (map) => { stored.push(map); },
        getGroupMap: async () => ({}),
      },
      location: { ...locationStub, reload: () => {} },
      setTimeout: (fn) => { fn(); return 0; },
    });
    WLPanel.currentSortOrder = [{ id: 'a', setVideoId: 'A', duration: 60 }];
    WLPanel.currentPlaylistId = 'WL';

    // Loading the module runs onPageChange('load-time'), and locationStub is
    // not a playlist URL, so syncTrigger's not-a-playlist-page branch already
    // called stop()/clear() once. Drop those so the assertion below is about
    // applySort and nothing else.
    headingCalls.length = 0;

    await WLPanel.applySort();

    assert.equal(stored.length, 1, 'a duration-mode apply must write, not skip');
    assert.deepEqual({ ...stored[0] }, {}, 'the write must clear the stored grouping');
    // The reload normally destroys these anyway; they matter when it is
    // cancelled or fails, which would otherwise leave stale headings on screen.
    assert.deepEqual([...headingCalls], ['stop', 'clear'], 'live headings must be torn down too');
  });

  it('persists nothing when the apply did not converge', async () => {
    let setGroupMapCalled = false;

    const { WLPanel } = loadPanelWithStubs({
      applyOrder: async () => ({ applied: false, waitedMs: 10000 }),
      reload: () => {},
      runTimers: true,
      sortOrder: [{ id: 'a', setVideoId: 'A', cluster: 'Music' }],
      playlistId: 'WL',
      setGroupMap: async () => { setGroupMapCalled = true; },
    });

    await WLPanel.applySort();

    assert.equal(setGroupMapCalled, false, 'a failed apply must not persist a group map');
  });

  it('a superseded apply does not announce success or reload when navigation happens during the persistence write', async () => {
    // Regression test: the ownership check right after applyOrder() resolves
    // does NOT cover the later `await WLStorage.setGroupMap(...)` — that is a
    // second await, and resetForNavigation()'s synchronous _runId bump can land
    // inside it just as easily as inside applyOrder(). Without a re-check after
    // the persistence await, a navigate-away here would still announce "Sort
    // complete" and reload the page out from under the session the user left.
    let resolveSetGroupMap;
    let signalReachedSetGroupMap;
    const deferred = new Promise((resolve) => { resolveSetGroupMap = resolve; });
    const reached = new Promise((resolve) => { signalReachedSetGroupMap = resolve; });

    let reloaded = false;
    const { WLPanel, modalCalls } = loadPanelWithStubs({
      applyOrder: async () => ({ applied: true, waitedMs: 1200 }),
      reload: () => { reloaded = true; },
      runTimers: true,
      sortOrder: [{ id: 'a', setVideoId: 'A', cluster: 'Music' }],
      playlistId: 'WL',
      setGroupMap: async () => {
        signalReachedSetGroupMap();
        await deferred;
      },
    });

    const apply = WLPanel.applySort(); // parks inside setGroupMap
    await reached;

    // Simulate navigating away mid-persist, exactly what resetForNavigation()
    // does to the run token.
    WLPanel._runId++;

    resolveSetGroupMap(); // let the stale apply's persistence write resolve
    await apply;

    assert.equal(reloaded, false, 'a superseded apply must not reload after navigating away mid-persist');
    assert.ok(
      !modalCalls.showBusy.some(text => text.startsWith('Sort complete')),
      'a superseded apply must not announce success after navigating away mid-persist'
    );
  });

  it('still reloads when persisting the group map fails', async () => {
    // A storage failure must not turn into a stuck modal: applySort() is
    // invoked fire-and-forget from the modal's onApply, so an uncaught
    // rejection here would be an unhandled rejection with no visible error and
    // no reload. The sort itself already succeeded — headings are a
    // convenience on top of it.
    const originalWarn = console.warn;
    console.warn = () => {}; // expected warning; silence it for this assertion
    let reloaded = false;
    try {
      const { WLPanel, modalCalls } = loadPanelWithStubs({
        applyOrder: async () => ({ applied: true, waitedMs: 1200 }),
        reload: () => { reloaded = true; },
        runTimers: true,
        sortOrder: [{ id: 'a', setVideoId: 'A', cluster: 'Music' }],
        playlistId: 'WL',
        setGroupMap: async () => { throw new Error('storage quota exceeded'); },
      });

      await assert.doesNotReject(() => WLPanel.applySort());

      assert.equal(reloaded, true, 'a persistence failure must not block the reload');
      assert.ok(
        modalCalls.showBusy.some(text => text.startsWith('Sort complete')),
        'success should still be announced even when headings fail to persist'
      );
    } finally {
      console.warn = originalWarn;
    }
  });
});

describe('restoreHeadings', () => {
  it('performs at most one playlist read even when called repeatedly', async () => {
    let readCalls = 0;
    let watchCalls = 0;

    const WLPanel = loadPanel({
      WLStorage: {
        getGroupMap: async () => ({
          playlistId: 'WL',
          boundaries: [{ videoId: 'a', name: 'Music', count: 1 }],
          videoIdsHash: 'match',
        }),
        setGroupMap: async () => {},
      },
      WLPlaylist: { read: async () => { readCalls++; return [{ id: 'a' }]; } },
      WLHeadings: {
        boundariesFrom: () => [],
        hashIds: () => 'match',
        watch: () => { watchCalls++; },
        stop() {},
        clear() {},
      },
    });

    await WLPanel.restoreHeadings();
    await WLPanel.restoreHeadings();
    await WLPanel.restoreHeadings();

    assert.equal(readCalls, 1, 'restoreHeadings must guard against repeated calls for the same playlist');
    assert.equal(watchCalls, 1, 'headings should only be (re)watched once per playlist');
  });

  it('clears the stored map and injects nothing when the video-set hash differs', async () => {
    let persistedMap;
    let watchCalled = false;

    const WLPanel = loadPanel({
      WLStorage: {
        getGroupMap: async () => ({
          playlistId: 'WL',
          boundaries: [{ videoId: 'a', name: 'Music', count: 1 }],
          videoIdsHash: 'stale-hash',
        }),
        setGroupMap: async (map) => { persistedMap = map; },
      },
      WLPlaylist: { read: async () => [{ id: 'b' }] },
      WLHeadings: {
        boundariesFrom: () => [],
        hashIds: () => 'fresh-hash',
        watch: () => { watchCalled = true; },
        stop() {},
        clear() {},
      },
    });

    await WLPanel.restoreHeadings();

    // persistedMap is a vm-sandbox-realm object; spread into a main-realm
    // plain object before deepEqual, or the comparison fails on prototype
    // identity even when every field matches (see tests/headings.test.js).
    assert.deepEqual({ ...persistedMap }, {}, 'a hash mismatch must clear the stored group map');
    assert.equal(watchCalled, false, 'stale groupings must not be injected');
  });

  it('does not throw when the stored group map cannot be read', async () => {
    // restoreHeadings() is called unawaited from syncTrigger(), so a rejected
    // await here would be an unhandled rejection rather than a visible error.
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      const WLPanel = loadPanel({
        WLStorage: {
          getGroupMap: async () => { throw new Error('storage broken'); },
          setGroupMap: async () => {},
        },
        WLPlaylist: { read: async () => { throw new Error('must not be called'); } },
        WLHeadings: {
          boundariesFrom: () => [],
          hashIds: () => 'x',
          watch: () => { throw new Error('must not be called'); },
          stop() {},
          clear() {},
        },
      });

      await assert.doesNotReject(() => WLPanel.restoreHeadings());
    } finally {
      console.warn = originalWarn;
    }
  });

  it('reloads the page when heading restoration finds an invalidated extension context', async () => {
    let reloads = 0;
    const WLPanel = loadPanel({
      location: { ...locationStub, reload() { reloads++; } },
      WLStorage: {
        getGroupMap: async () => { throw new Error('Extension context invalidated.'); },
      },
    });
    await WLPanel.restoreHeadings();
    assert.equal(reloads, 1);
  });

  it('does not throw when clearing a stale group map fails', async () => {
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      const WLPanel = loadPanel({
        WLStorage: {
          getGroupMap: async () => ({
            playlistId: 'WL',
            boundaries: [{ videoId: 'a', name: 'Music', count: 1 }],
            videoIdsHash: 'stale-hash',
          }),
          setGroupMap: async () => { throw new Error('storage broken'); },
        },
        WLPlaylist: { read: async () => [{ id: 'b' }] },
        WLHeadings: {
          boundariesFrom: () => [],
          hashIds: () => 'fresh-hash',
          watch: () => { throw new Error('must not be called'); },
          stop() {},
          clear() {},
        },
      });

      await assert.doesNotReject(() => WLPanel.restoreHeadings());
    } finally {
      console.warn = originalWarn;
    }
  });

  it('does not call WLHeadings.watch when the run token changes while WLPlaylist.read is pending', async () => {
    // restoreHeadings() is fire-and-forget from syncTrigger() and awaits a
    // multi-page network call (WLPlaylist.read) before re-arming the
    // observer. resetForNavigation() bumps _runId but has no way to cancel
    // this in-flight call, so restoreHeadings must re-check ownership itself
    // right before watch() — otherwise a late continuation re-arms the
    // observer with a stale (or, after navigating off the playlist entirely,
    // permanently dangling) boundaries set.
    let watchCalled = false;
    let resolveRead;
    let signalReachedRead;
    const deferredRead = new Promise((resolve) => { resolveRead = resolve; });
    const reachedRead = new Promise((resolve) => { signalReachedRead = resolve; });

    const WLPanel = loadPanel({
      WLStorage: {
        getGroupMap: async () => ({
          playlistId: 'WL',
          boundaries: [{ videoId: 'a', name: 'Music', count: 1 }],
          videoIdsHash: 'match',
        }),
        setGroupMap: async () => {},
      },
      WLPlaylist: {
        read: async () => {
          signalReachedRead();
          return deferredRead;
        },
      },
      WLHeadings: {
        boundariesFrom: () => [],
        hashIds: () => 'match',
        watch: () => { watchCalled = true; },
        stop() {},
        clear() {},
      },
    });

    const restore = WLPanel.restoreHeadings(); // parks inside WLPlaylist.read
    await reachedRead;

    // Simulate resetForNavigation() firing mid-flight.
    WLPanel._runId++;

    resolveRead([{ id: 'a' }]);
    await restore;

    assert.equal(watchCalled, false, 'a stale restoreHeadings must not re-arm the observer after navigation');
  });
});

/**
 * Minimal document stub for loading content/modal.js directly — same shape as
 * documentStub above (body/createElement/querySelector), just stateful enough
 * to let #wl-trigger's presence flip after mountTrigger appends it.
 */
function makeTriggerDocument() {
  let mounted = null;
  return {
    body: { appendChild: (el) => { mounted = el; } },
    createElement: () => ({ setAttribute() {}, addEventListener() {} }),
    querySelector: (selector) => (selector === '#wl-trigger' ? mounted : null),
  };
}

describe('mountTrigger return value', () => {
  it('reports true when it creates the trigger and false when one exists', () => {
    const created = [];
    const doc = makeTriggerDocument();
    const modal = loadGlobal('content/modal.js', 'WLModal', {
      document: doc,
      getComputedStyle: () => ({ position: 'fixed', zIndex: '1', display: 'block', visibility: 'visible' }),
    });

    assert.equal(modal.mountTrigger({ onOpen: () => created.push(1) }), true);
    assert.equal(modal.mountTrigger({ onOpen: () => created.push(1) }), false, 'second call must not create a duplicate');
  });
});

describe('headings toggle', () => {
  const storedMap = () => ({
    playlistId: 'WL',
    boundaries: [{ videoId: 'a', name: 'Music', count: 1 }],
    videoIdsHash: 'match',
  });

  function loadWithMap(map, extra = {}) {
    const calls = { watch: 0, clear: 0, saved: [], toggle: [] };
    const WLPanel = loadPanel({
      WLStorage: {
        getGroupMap: async () => map,
        setGroupMap: async (next) => { calls.saved.push({ ...next }); },
      },
      WLPlaylist: { read: async () => [{ id: 'a' }] },
      WLHeadings: {
        boundariesFrom: () => [],
        hashIds: () => 'match',
        watch: () => { calls.watch++; },
        stop() {},
        clear: () => { calls.clear++; },
      },
      WLModal: {
        mountTrigger() {},
        removeTrigger() {},
        syncHeadingsToggle(state) { calls.toggle.push(state); },
        verifyTrigger() { return { present: false }; },
        close() {},
        open() {},
        showBusy() {},
          showError() {},
        setStatus() {},
      },
      ...extra,
    });
    return { WLPanel, calls };
  }

  it('restoreHeadings shows the chip as "shown" after injecting', async () => {
    const { WLPanel, calls } = loadWithMap(storedMap());
    await WLPanel.restoreHeadings();
    assert.equal(calls.watch, 1);
    assert.deepEqual(calls.toggle, ['shown']);
    assert.equal(WLPanel._headingsState, 'shown');
  });

  it('restoreHeadings honours a hidden map: no injection, chip reads "hidden"', async () => {
    const { WLPanel, calls } = loadWithMap({ ...storedMap(), hidden: true });
    await WLPanel.restoreHeadings();
    assert.equal(calls.watch, 0, 'hidden headings stay out of the page');
    assert.deepEqual(calls.toggle, ['hidden']);
  });

  it('restoreHeadings offers no chip when the stored map is for another playlist', async () => {
    const { WLPanel, calls } = loadWithMap({ ...storedMap(), playlistId: 'PLother' });
    await WLPanel.restoreHeadings();
    assert.deepEqual(calls.toggle, []);
    assert.equal(WLPanel._headingsState, null);
  });

  it('toggleHeadings hides shown headings and persists hidden: true', async () => {
    const { WLPanel, calls } = loadWithMap(storedMap());
    await WLPanel.restoreHeadings();
    const clearsBefore = calls.clear; // load-time syncTrigger() clears once
    await WLPanel.toggleHeadings();
    assert.equal(calls.clear, clearsBefore + 1);
    assert.equal(WLPanel._headingsState, 'hidden');
    assert.equal(calls.saved.at(-1).hidden, true);
    assert.deepEqual(calls.saved.at(-1).boundaries.map(b => b.name), ['Music'], 'the map survives');
  });

  it('toggleHeadings re-injects hidden headings and persists hidden: false', async () => {
    const { WLPanel, calls } = loadWithMap({ ...storedMap(), hidden: true });
    await WLPanel.restoreHeadings();
    await WLPanel.toggleHeadings();
    assert.equal(calls.watch, 1);
    assert.equal(WLPanel._headingsState, 'shown');
    assert.equal(calls.saved.at(-1).hidden, false);
  });

  it('toggleHeadings drops the chip when the stored map has gone', async () => {
    let map = storedMap();
    const { WLPanel, calls } = loadWithMap(map, {
      WLStorage: { getGroupMap: async () => map, setGroupMap: async () => {} },
    });
    await WLPanel.restoreHeadings();
    map = {};
    await WLPanel.toggleHeadings();
    assert.equal(WLPanel._headingsState, null);
    assert.equal(calls.toggle.at(-1), null);
  });

  it('toggleHeadings survives a storage failure without throwing', async () => {
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      const { WLPanel } = loadWithMap(storedMap(), {
        WLStorage: {
          getGroupMap: async () => storedMap(),
          setGroupMap: async () => { throw new Error('storage broken'); },
        },
      });
      await WLPanel.restoreHeadings();
      await assert.doesNotReject(() => WLPanel.toggleHeadings());
      assert.equal(WLPanel._headingsState, 'hidden', 'the page state changed even though the save failed');
    } finally {
      console.warn = originalWarn;
    }
  });

});

describe('removed Undo control', () => {
  it('opens without an Undo handler', async () => {
    const WLPanel = loadPanel({
      WLModal: {
        mountTrigger() {}, removeTrigger() {}, syncHeadingsToggle() {}, verifyTrigger() { return { present: false }; },
        close() {}, open(handlers) { assert.equal(handlers.onUndo, undefined); },
      },
    });
    WLPanel.openModal();
  });
});

describe('view sort change drops the headings', () => {
  const storedMap = (extra = {}) => ({
    playlistId: 'WL',
    boundaries: [{ videoId: 'a', name: 'Music', count: 1 }],
    videoIdsHash: 'match',
    viewSortLabel: 'Manual',
    ...extra,
  });

  function loadWith(map, chipLabel) {
    const calls = { watch: 0, clear: 0, saved: [], toggle: [] };
    const chip = { label: chipLabel };
    const WLPanel = loadPanel({
      WLStorage: { getGroupMap: async () => map, setGroupMap: async (next) => { calls.saved.push({ ...next }); } },
      WLPlaylist: { read: async () => [{ id: 'a' }] },
      WLViewSort: { ensureManual: async () => 'manual', current: () => chip.label },
      WLHeadings: { boundariesFrom: () => [], hashIds: () => 'match', watch: () => { calls.watch++; }, stop() {}, clear: () => { calls.clear++; } },
      WLModal: {
        mountTrigger() {}, removeTrigger() {}, syncHeadingsToggle(state) { calls.toggle.push(state); }, verifyTrigger() { return { present: false }; },
        close() {}, open() {}, showBusy() {}, showError() {}, setStatus() {},
      },
    });
    return { WLPanel, calls, chip };
  }

  it('restoreHeadings injects when the chip still reads the recorded Manual label', async () => {
    const { WLPanel, calls } = loadWith(storedMap(), 'Manual');
    await WLPanel.restoreHeadings();
    assert.equal(calls.watch, 1);
    assert.equal(WLPanel._headingsState, 'shown');
  });

  it('restoreHeadings drops the map instead of injecting when the view sort changed', async () => {
    const { WLPanel, calls } = loadWith(storedMap(), 'Date added (newest)');
    await WLPanel.restoreHeadings();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(calls.watch, 0, 'headings would sit on the wrong videos');
    assert.deepEqual(calls.saved.at(-1), {});
    assert.equal(WLPanel._headingsState, null);
  });

  it('works in any language: only the recorded label matters', async () => {
    const { WLPanel, calls } = loadWith(storedMap({ viewSortLabel: 'Manuell' }), 'Manuell');
    await WLPanel.restoreHeadings();
    assert.equal(calls.watch, 1);
  });

  it('a map stored without a label restores as before', async () => {
    const { WLPanel, calls } = loadWith(storedMap({ viewSortLabel: undefined }), 'Date added (newest)');
    await WLPanel.restoreHeadings();
    assert.equal(calls.watch, 1);
  });

  it('checkViewSort drops shown headings live when the chip label changes', async () => {
    const { WLPanel, calls, chip } = loadWith(storedMap(), 'Manual');
    await WLPanel.restoreHeadings();
    const clears = calls.clear;
    WLPanel.checkViewSort();
    assert.equal(WLPanel._headingsState, 'shown', 'no change yet');
    chip.label = 'Most popular';
    WLPanel.checkViewSort();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(calls.clear, clears + 1);
    assert.equal(WLPanel._headingsState, null);
    assert.equal(calls.toggle.at(-1), null, 'the chip goes too');
    assert.deepEqual(calls.saved.at(-1), {});
  });

  it('checkViewSort also drops hidden headings, so the Show chip does not linger', async () => {
    const { WLPanel, calls, chip } = loadWith(storedMap({ hidden: true }), 'Manual');
    await WLPanel.restoreHeadings();
    assert.equal(WLPanel._headingsState, 'hidden');
    chip.label = 'Most popular';
    WLPanel.checkViewSort();
    assert.equal(WLPanel._headingsState, null);
    assert.equal(calls.toggle.at(-1), null);
  });

  it('checkViewSort ignores a page without the chip', async () => {
    const { WLPanel, chip } = loadWith(storedMap(), 'Manual');
    await WLPanel.restoreHeadings();
    chip.label = null;
    WLPanel.checkViewSort();
    assert.equal(WLPanel._headingsState, 'shown');
  });

  it('applySort records the chip label with the group map', async () => {
    let saved;
    const { WLPanel } = loadPanelWithStubs({
      sendMessage: async () => ({ success: true }),
      videos: [{ id: 'a', setVideoId: 'A' }],
      applyOrder: async () => ({ applied: true, waitedMs: 1 }),
      setGroupMap: async (map) => { saved = { ...map }; },
      reload: () => {},
      runTimers: true,
      sortOrder: [{ id: 'a', setVideoId: 'A', cluster: 'Music' }],
      playlistId: 'WL',
    });
    await WLPanel.applySort();
    assert.equal(saved.viewSortLabel, 'Manual');
  });
});

describe('applySort — Manual view sort', () => {
  const order = [{ id: 'a', setVideoId: 'A' }, { id: 'b', setVideoId: 'B' }];

  it('switches the playlist to Manual before sending the reorder', async () => {
    const events = [];
    const { WLPanel } = loadPanelWithStubs({
      sendMessage: async () => ({ success: true }),
      ensureManual: async () => { events.push('ensureManual'); return 'switched'; },
      applyOrder: async () => { events.push('applyOrder'); return { applied: true, waitedMs: 10 }; },
      reload: () => {},
      runTimers: true,
      sortOrder: order,
      playlistId: 'WL',
    });
    await WLPanel.applySort();
    assert.deepEqual(events, ['ensureManual', 'applyOrder']);
  });

  it('still applies when the switch fails, and names Manual sort if the order never appears', async () => {
    let applied = false;
    const { WLPanel, modalCalls } = loadPanelWithStubs({
      sendMessage: async () => ({ success: true }),
      ensureManual: async () => 'failed',
      applyOrder: async () => { applied = true; return { applied: false, waitedMs: 10000 }; },
      sortOrder: order,
      playlistId: 'WL',
    });
    await WLPanel.applySort();
    assert.equal(applied, true, 'a failed switch must not block the apply');
    assert.match(modalCalls.showError[0], /Manual/);
  });

  it('keeps the plain message when the playlist was already Manual', async () => {
    const { WLPanel, modalCalls } = loadPanelWithStubs({
      sendMessage: async () => ({ success: true }),
      ensureManual: async () => 'manual',
      applyOrder: async () => ({ applied: false, waitedMs: 10000 }),
      sortOrder: order,
      playlistId: 'WL',
    });
    await WLPanel.applySort();
    assert.doesNotMatch(modalCalls.showError[0], /Manual/);
  });

  it('names Manual sort when the page had no sort chip to switch', async () => {
    const { WLPanel, modalCalls } = loadPanelWithStubs({
      sendMessage: async () => ({ success: true }),
      ensureManual: async () => 'no-chip',
      applyOrder: async () => ({ applied: false, waitedMs: 10000 }),
      sortOrder: order,
      playlistId: 'WL',
    });
    await WLPanel.applySort();
    assert.match(modalCalls.showError[0], /Manual/);
  });

  it('treats a thrown check like a failed one', async () => {
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      let applied = false;
      const { WLPanel } = loadPanelWithStubs({
        sendMessage: async () => ({ success: true }),
        ensureManual: async () => { throw new Error('no DOM'); },
        applyOrder: async () => { applied = true; return { applied: true, waitedMs: 1 }; },
        reload: () => {},
        runTimers: true,
        sortOrder: order,
        playlistId: 'WL',
      });
      await WLPanel.applySort();
      assert.equal(applied, true);
    } finally {
      console.warn = originalWarn;
    }
  });

  it('abandons the apply when the session changes during the check', async () => {
    let applied = false;
    const { WLPanel } = loadPanelWithStubs({
      sendMessage: async () => ({ success: true }),
      ensureManual: async () => { WLPanel._runId++; return 'switched'; },
      applyOrder: async () => { applied = true; return { applied: true, waitedMs: 1 }; },
      sortOrder: order,
      playlistId: 'WL',
    });
    await WLPanel.applySort();
    assert.equal(applied, false, 'a superseded session must not write to the playlist');
  });
});

describe('background reply and SPA navigation guards', () => {
  it('shows a clear error when sendMessage resolves to undefined', async () => {
    const { WLPanel, modalCalls } = loadPanelWithStubs({
      sendMessage: async () => undefined,
      enrich: async () => {},
      videos: [{ id: 'a', setVideoId: 'A', duration: 60, percentWatched: 0 }],
    });
    await WLPanel.runSort('duration');
    assert.equal(modalCalls.showError.length, 1);
    assert.match(modalCalls.showError[0], /background script/i);
  });

  it('removes triggers when navigating between two playlists in the SPA', () => {
    let removed = 0;
    const listeners = {};
    const loc = { href: 'https://www.youtube.com/playlist?list=PLA', pathname: '/playlist', search: '?list=PLA' };
    loadPanel({
      location: loc,
      window: { addEventListener: (ev, fn) => { listeners[ev] = fn; } },
      WLModal: {
        mountTrigger() {},
        removeTrigger() { removed++; },
        syncHeadingsToggle() {},
        verifyTrigger() { return { present: false }; },
        close() {}, open() {}, showBusy() {}, showError() {}, setStatus() {},
      },
    });
    const before = removed;
    loc.href = 'https://www.youtube.com/playlist?list=PLB';
    loc.search = '?list=PLB';
    listeners['yt-navigate-finish']();
    assert.equal(removed, before + 1);
  });
});

describe('AI sort review step and duplicate removal', () => {
  const list = [
    { id: 'v1', setVideoId: 'A' }, { id: 'v2', setVideoId: 'B' }, { id: 'v1', setVideoId: 'C' },
  ];

  function setup({ reply, applyOrder } = {}) {
    const log = [];
    const errors = [];
    const reviews = [];
    let live = list;
    const WLPanel = loadPanel({
      setTimeout: () => 0,
      WLModal: {
        mountTrigger() {}, removeTrigger() {}, syncHeadingsToggle() {}, verifyTrigger() { return { present: false }; },
        close() {}, open() {}, showBusy() {}, setStatus() {}, setRetry(fn) { this.retry = fn; },
        showError(message) { errors.push(message); this.retry?.(); },
        showPromptReview(view) { reviews.push(view); },
      },
      WLPlaylist: {
        read: async () => live,
        duplicateEntries: () => [list[2]],
        removeEntries: async (_, ids) => { log.push(['remove', ...ids]); live = live.filter(v => !ids.includes(v.setVideoId)); },
        applyOrder: applyOrder || (async (_, ordered) => { log.push(['order', ...ordered]); return { applied: true, waitedMs: 0 }; }),
      },
      chrome: { runtime: { sendMessage: async (message) => {
        if (message.type === 'GET_PROMPTS') return { success: true, sortPrompt: 'S', learningPrompt: 'L' };
        log.push(['ask', message.prompt, ...message.videos.map(v => v.setVideoId)]);
        return reply || { success: true, sortOrder: [list[1], list[0]] };
      } } },
    });
    return { WLPanel, log, errors, reviews };
  }

  it('shows the saved prompt for the chosen mode before asking the model', async () => {
    const { WLPanel, log, reviews } = setup();
    await WLPanel.reviewSort('learning');
    await WLPanel.reviewSort('ai');
    assert.deepEqual(reviews.map(r => r.prompt), ['L', 'S']);
    assert.equal(log.length, 0);
  });

  it('asks without the duplicates, then removes them before reordering', async () => {
    const { WLPanel, log, errors } = setup();
    await WLPanel.runSort('learning', { prompt: 'mine', removeDuplicates: true });
    assert.deepEqual(errors, []);
    assert.deepEqual(log, [['ask', 'mine', 'A', 'B'], ['remove', 'C'], ['order', 'B', 'A']]);
  });

  it('removes nothing when the model fails, and retries with the same draft', async () => {
    const { WLPanel, log, reviews } = setup({ reply: { success: false, error: 'no' } });
    await WLPanel.runSort('learning', { prompt: 'mine', removeDuplicates: true });
    assert.equal(log.length, 1);
    assert.equal(reviews[0].prompt, 'mine');
    assert.equal(reviews[0].removeDuplicates, true);
  });

  it('says the duplicates are gone when the reorder then fails', async () => {
    const { WLPanel, errors } = setup({ applyOrder: async () => { throw new Error('boom'); } });
    await WLPanel.runSort('learning', { prompt: 'mine', removeDuplicates: true });
    assert.match(errors[0], /1 duplicate was removed, but the sort failed\. boom/);
  });
});

describe('unconfirmed duplicate removal', () => {
  it('reorders nothing and says so', async () => {
    const errors = [];
    let removed = false;
    let ordered = 0;
    const list = [{ id: 'v1', setVideoId: 'A' }, { id: 'v2', setVideoId: 'B' }, { id: 'v1', setVideoId: 'C' }];
    let reads = 0;
    const WLPanel = loadPanel({
      setTimeout: () => 0,
      WLModal: {
        mountTrigger() {}, removeTrigger() {}, syncHeadingsToggle() {}, verifyTrigger() { return { present: false }; },
        close() {}, open() {}, showBusy() {}, setStatus() {}, setRetry() {},
        showError(message) { errors.push(message); },
      },
      WLPlaylist: {
        read: async () => { reads++; if (removed) throw new Error('offline'); return list; },
        duplicateEntries: () => [list[2]],
        removeEntries: async () => { removed = true; },
        applyOrder: async () => { ordered++; return { applied: true, waitedMs: 0 }; },
      },
      chrome: { runtime: { sendMessage: async () => ({ success: true, sortOrder: [list[1], list[0]] }) } },
    });
    await WLPanel.runSort('learning', { prompt: 'p', removeDuplicates: true });
    assert.equal(reads, 3);
    assert.equal(ordered, 0);
    assert.match(errors[0], /offline\. Nothing was reordered/);
  });
});
