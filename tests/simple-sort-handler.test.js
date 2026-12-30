// tests/simple-sort-handler.test.js
// Exercises the SORT_BY_DURATION handler in background/service-worker.js through a
// mocked `chrome` global, since the handler functions are not exported (the file is
// bundled for Firefox by raw concatenation). `chrome` is a free identifier inside
// the handler closures, resolved against globalThis at call time, so swapping
// globalThis.chrome between calls to the same listener works without re-importing.
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';

/** Build a minimal chrome mock backed by a plain object for storage.local/sync. */
function createChromeMock({ local = {}, sync = {} } = {}) {
  const localStore = { ...local };
  const syncStore = { ...sync };
  let messageListener;

  const chrome = {
    action: { setIcon: () => Promise.resolve() },
    runtime: {
      onMessage: {
        addListener: (fn) => { messageListener = fn; },
      },
    },
    storage: {
      sync: {
        get: (key) => Promise.resolve(
          typeof key === 'string' ? { [key]: syncStore[key] } : { ...syncStore }
        ),
      },
      local: {
        get: (key) => Promise.resolve(
          typeof key === 'string' ? { [key]: localStore[key] } : { ...localStore }
        ),
        set: (obj) => {
          Object.assign(localStore, obj);
          return Promise.resolve();
        },
      },
    },
  };

  return { chrome, localStore, getListener: () => messageListener };
}

function video(overrides = {}) {
  return {
    id: 'v', setVideoId: 'S', title: 'T', channel: 'C',
    duration: 600, percentWatched: 0, category: null,
    description: null, unavailable: false,
    ...overrides,
  };
}

// Import the module once with a bootstrap chrome mock in place (top-level code in
// service-worker.js registers the message listener immediately on load).
let getListener;
before(async () => {
  const bootstrap = createChromeMock();
  globalThis.chrome = bootstrap.chrome;
  await import('../background/service-worker.js');
  getListener = bootstrap.getListener;
});

function sendMessage(chrome, message) {
  globalThis.chrome = chrome;
  const listener = getListener();
  return new Promise((resolve) => {
    const keepAlive = listener(message, {}, resolve);
    assert.equal(keepAlive, true, 'listener must return true to keep the async channel open');
  });
}

describe('SORT_BY_DURATION `by`', () => {
  const videos = [
    video({ id: 'b', duration: 9, title: 'Beta', channel: 'Zed' }),
    video({ id: 'a', duration: 1, title: 'Alpha', channel: 'Yak' }),
    video({ id: 'c', duration: 5, title: 'Gamma', channel: 'Yak' }),
  ];
  const ids = (response) => response.sortOrder.map(v => v.id);

  it('sorts by duration when the message carries no `by`', async () => {
    const { chrome, localStore } = createChromeMock();
    const response = await sendMessage(chrome, { type: 'SORT_BY_DURATION', videos });
    assert.equal(response.success, true);
    assert.deepEqual(ids(response), ['a', 'c', 'b']);
    assert.deepEqual(localStore, {});
  });

  it('sorts by title and by channel-then-title on request', async () => {
    const { chrome } = createChromeMock();
    assert.deepEqual(ids(await sendMessage(chrome, { type: 'SORT_BY_DURATION', videos, by: 'title' })), ['a', 'b', 'c']);
    assert.deepEqual(ids(await sendMessage(chrome, { type: 'SORT_BY_DURATION', videos, by: 'channel' })), ['a', 'c', 'b']);
  });

  it('answers an unknown `by` with an error instead of dropping the message', async () => {
    const { chrome } = createChromeMock();
    const response = await sendMessage(chrome, { type: 'SORT_BY_DURATION', videos, by: 'views' });
    assert.equal(response.success, false);
    assert.match(response.error, /Unknown sort/);
  });
});
