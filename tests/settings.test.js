// tests/settings.test.js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS, SETTINGS_KEY, normalizeSettings, loadSettings, saveSettings,
} from '../lib/settings.js';

/** Fake chrome.storage.sync: promise-based get/set/remove over a plain object. */
function fakeSync(initial = {}) {
  const store = { ...initial };
  return {
    store,
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) if (k in store) out[k] = store[k];
      return out;
    },
    async set(values) { Object.assign(store, values); },
    async remove(key) { delete store[key]; },
  };
}

describe('DEFAULT_SETTINGS', () => {
  it('starts on Anthropic with the example Sort prompt and no key', () => {
    assert.equal(DEFAULT_SETTINGS.provider, 'anthropic');
    assert.equal(DEFAULT_SETTINGS.apiKey, '');
    assert.match(DEFAULT_SETTINGS.sortPrompt, /Unclassified first/);
    assert.match(DEFAULT_SETTINGS.sortPrompt, /shortest to longest/);
  });
});

describe('normalizeSettings', () => {
  it('fills every default from an empty object, resolving URL and model from the provider', () => {
    const s = normalizeSettings({});
    assert.equal(s.provider, 'anthropic');
    assert.equal(s.baseUrl, 'https://api.anthropic.com');
    assert.equal(s.model, 'claude-haiku-4-5-20251001');
  });

  it('tolerates garbage input', () => {
    assert.equal(normalizeSettings(null).provider, 'anthropic');
    assert.equal(normalizeSettings('nope').provider, 'anthropic');
    assert.equal(normalizeSettings({ provider: 'bogus' }).provider, 'anthropic');
  });

  it('keeps a user-supplied base URL and model, trimming a trailing slash', () => {
    const s = normalizeSettings({ provider: 'ollama', baseUrl: 'http://box:11434/v1/', model: ' qwen ' });
    assert.equal(s.baseUrl, 'http://box:11434/v1');
    assert.equal(s.model, 'qwen');
  });

  it('leaves the custom provider with an empty URL and model when none given', () => {
    const s = normalizeSettings({ provider: 'custom' });
    assert.equal(s.baseUrl, '');
    assert.equal(s.model, '');
  });

  it('trims the key', () => {
    const s = normalizeSettings({ apiKey: ' k ' });
    assert.equal(s.apiKey, 'k');
  });

  it('keeps a custom Sort prompt', () => {
    assert.equal(normalizeSettings({ sortPrompt: '  Group by lesson  ' }).sortPrompt, 'Group by lesson');
  });
});

describe('loadSettings', () => {
  it('returns defaults when nothing is stored', async () => {
    const sync = fakeSync();
    const s = await loadSettings(sync);
    assert.equal(s.provider, 'anthropic');
    assert.equal(s.apiKey, '');
    assert.deepEqual(sync.store, {}, 'a plain load does not write');
  });

  it('normalizes what is stored', async () => {
    const sync = fakeSync({ [SETTINGS_KEY]: { provider: 'openai', apiKey: 'k' } });
    const s = await loadSettings(sync);
    assert.equal(s.provider, 'openai');
    assert.equal(s.model, 'gpt-5-mini');
  });

  it('migrates a legacy top-level apiKey into settings and removes it', async () => {
    const sync = fakeSync({ apiKey: 'sk-ant-old' });
    const s = await loadSettings(sync);
    assert.equal(s.provider, 'anthropic');
    assert.equal(s.apiKey, 'sk-ant-old');
    assert.equal(sync.store.apiKey, undefined, 'legacy key removed');
    assert.equal(sync.store[SETTINGS_KEY].apiKey, 'sk-ant-old');
  });

  it('prefers stored settings over a lingering legacy key', async () => {
    const sync = fakeSync({ apiKey: 'old', [SETTINGS_KEY]: { provider: 'openai', apiKey: 'new' } });
    const s = await loadSettings(sync);
    assert.equal(s.apiKey, 'new');
    assert.equal(sync.store.apiKey, 'old', 'untouched: migration only runs when settings are absent');
  });
});

describe('saveSettings', () => {
  it('drops fields left over from earlier versions', () => {
    const s = normalizeSettings({ taxonomy: ['A'], maxNewCategories: 3, extraInstructions: 'x', sort: {} });
    assert.deepEqual(Object.keys(s).sort(), ['apiKey', 'baseUrl', 'learningPrompt', 'model', 'provider', 'sortPrompt']);
  });

  it('merges a partial over the stored settings and normalizes', async () => {
    const sync = fakeSync({ [SETTINGS_KEY]: { provider: 'openai', apiKey: 'k', model: 'gpt-5-nano' } });
    const saved = await saveSettings({ sortPrompt: 'Group by lesson' }, sync);
    assert.equal(saved.model, 'gpt-5-nano');
    assert.equal(sync.store[SETTINGS_KEY].sortPrompt, 'Group by lesson');
  });

  it('does not carry the old provider URL and model across a provider switch', async () => {
    const sync = fakeSync({ [SETTINGS_KEY]: { provider: 'ollama', baseUrl: 'http://box:11434/v1', model: 'llama3.2' } });
    const saved = await saveSettings({ provider: 'openai', apiKey: 'k' }, sync);
    assert.equal(saved.baseUrl, 'https://api.openai.com/v1');
    assert.equal(saved.model, 'gpt-5-mini');
  });

  it('keeps an explicitly supplied model across a provider switch', async () => {
    const sync = fakeSync();
    const saved = await saveSettings({ provider: 'openrouter', apiKey: 'k', model: 'openai/gpt-5-nano' }, sync);
    assert.equal(saved.model, 'openai/gpt-5-nano');
  });
});
