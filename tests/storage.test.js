// tests/storage.test.js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadGlobal } from './helpers/load-global.js';

function load(initial = {}) {
  const store = { ...initial };
  const chrome = {
    storage: {
      local: {
        async get(key) { return key in store ? { [key]: store[key] } : {}; },
        async set(values) { Object.assign(store, values); },
      },
    },
  };
  return { api: loadGlobal('content/storage.js', 'WLStorage', { chrome }), store };
}

describe('WLStorage group map', () => {
  it('round-trips a group map', async () => {
    const { api } = load();
    await api.setGroupMap({ v1: 'Music' });
    assert.deepEqual({ ...(await api.getGroupMap()) }, { v1: 'Music' });
  });

  it('returns an empty object when nothing is stored', async () => {
    const { api } = load();
    assert.deepEqual({ ...(await api.getGroupMap()) }, {});
  });
});

describe('WLStorage after extension reload', () => {
  it('reports a missing storage namespace as an invalidated context', async () => {
    const api = loadGlobal('content/storage.js', 'WLStorage', { chrome: {} });
    await assert.rejects(api.getGroupMap(), /Extension context invalidated/);
  });
});
