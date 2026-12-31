// One settings key in chrome.storage.sync holds the popup's provider and prompts.
import { getProvider, PROVIDERS } from './providers.js';

export const SETTINGS_KEY = 'settings';
export const DEFAULT_SORT_PROMPT = `Group videos by topic. Put Unclassified first, then groups in this order: Guitar & Music tuition, News, Science, History, Entertainment, Biblical & Mystical & Esoteric topics. Add as many useful categories as needed and place each roughly within that group order. Sort videos within every category by duration, shortest to longest.`;

// The editable part of the learning-order prompt. The reply format and the list
// of videos are fixed in classify.js.
export const DEFAULT_LEARNING_PROMPT = `- A course is one teacher's series. Recognise it from the channel, series names in the titles, and lesson or day numbering.
- Put each course's IDs in the order a student should take them: introduction and setup first, then lesson or day numbers, then prerequisites before advanced material. Practice routines and tests go after the lessons they cover.
- Group together the courses that teach the same subject at a similar level.
- Put different subjects in separate groups, in the order they should be studied. Videos that belong to no course go in a one-course group at the end.`;

export const DEFAULT_SETTINGS = Object.freeze({
  provider: 'anthropic',
  apiKey: '',
  baseUrl: '',
  model: '',
  sortPrompt: DEFAULT_SORT_PROMPT,
  learningPrompt: DEFAULT_LEARNING_PROMPT,
});

export function normalizeSettings(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const provider = getProvider(source.provider) || getProvider(DEFAULT_SETTINGS.provider) || PROVIDERS[0];
  const baseUrl = String(source.baseUrl ?? '').trim().replace(/\/+$/, '');
  const model = String(source.model ?? '').trim();
  return {
    provider: provider.id,
    apiKey: String(source.apiKey ?? '').trim(),
    baseUrl: baseUrl || provider.baseUrl,
    model: model || provider.defaultModel,
    sortPrompt: String(source.sortPrompt ?? '').trim() || DEFAULT_SORT_PROMPT,
    learningPrompt: String(source.learningPrompt ?? '').trim() || DEFAULT_LEARNING_PROMPT,
  };
}

export async function loadSettings(storage = chrome.storage.sync) {
  const data = await storage.get([SETTINGS_KEY, 'apiKey']);
  if (data[SETTINGS_KEY]) return normalizeSettings(data[SETTINGS_KEY]);

  // Versions before the provider picker stored only a top-level Anthropic key.
  if (typeof data.apiKey === 'string' && data.apiKey) {
    const migrated = normalizeSettings({ provider: 'anthropic', apiKey: data.apiKey });
    await storage.set({ [SETTINGS_KEY]: migrated });
    await storage.remove('apiKey');
    return migrated;
  }

  return normalizeSettings({});
}

export async function saveSettings(partial, storage = chrome.storage.sync) {
  const current = await loadSettings(storage);
  const merged = { ...current, ...partial };
  if (partial.provider && partial.provider !== current.provider) {
    if (!('baseUrl' in partial)) merged.baseUrl = '';
    if (!('model' in partial)) merged.model = '';
  }
  const next = normalizeSettings(merged);
  await storage.set({ [SETTINGS_KEY]: next });
  return next;
}
