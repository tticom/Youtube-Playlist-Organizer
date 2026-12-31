// background/service-worker.js
import { categorizeVideos, listModels, orderForLearning } from '../lib/classify.js';
import { buildPromptSortOrder, buildSimpleSortOrder } from '../lib/sort.js';
import { loadSettings, normalizeSettings } from '../lib/settings.js';
import { getProvider } from '../lib/providers.js';

// The toolbar icon is per-tab: it turns coral on tabs whose content script has
// announced itself (YT_PAGE) and stays navy elsewhere, so no `tabs`
// permission is needed to watch navigation.
const ICON_ACTIVE = { 16: '/icons/active/icon16.png', 48: '/icons/active/icon48.png', 128: '/icons/active/icon128.png' };
const ICON_DEFAULT = { 16: '/icons/icon16.png', 48: '/icons/icon48.png', 128: '/icons/icon128.png' };

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'ANALYZE') {
    handleAnalyze(message.videos, message.prompt).then(sendResponse);
    return true;
  }

  if (message.type === 'LEARNING_ORDER') {
    handleLearningOrder(message.videos, message.prompt).then(sendResponse);
    return true;
  }

  // Only the prompts: the page's content script has no use for the API key.
  if (message.type === 'GET_PROMPTS') {
    loadSettings().then(
      ({ sortPrompt, learningPrompt }) => sendResponse({ success: true, sortPrompt, learningPrompt }),
      err => sendResponse({ success: false, error: err.message }),
    );
    return true;
  }

  // Name predates the title and channel sorts; `by` selects among the three.
  if (message.type === 'SORT_BY_DURATION') {
    try {
      sendResponse({ success: true, sortOrder: buildSimpleSortOrder(message.videos, message.by ?? 'duration') });
    } catch (err) {
      sendResponse({ success: false, error: err.message });
    }
    return true;
  }

  if (message.type === 'REFRESH_PLAYLIST') {
    const tabId = sender?.tab?.id;
    if (tabId === undefined) {
      sendResponse({ success: false });
      return false;
    }
    // A normal page reload can reuse YouTube's cached playlist HTML. This is
    // the browser's cache-bypassing reload for the tab that sent the request.
    sendResponse({ success: true });
    chrome.tabs.reload(tabId, { bypassCache: true }).catch((err) => {
      console.warn('Could not refresh the playlist tab', err);
    });
    return false;
  }

  if (message.type === 'YT_PAGE' || message.type === 'YT_LEAVE') {
    const tabId = sender?.tab?.id;
    const path = message.type === 'YT_PAGE' ? ICON_ACTIVE : ICON_DEFAULT;
    if (tabId !== undefined) chrome.action.setIcon({ tabId, path }).catch(() => {});
    return false;
  }

  if (message.type === 'LIST_MODELS') {
    handleListModels(message.settings).then(sendResponse);
    return true;
  }
});

/** `prompt` is the text reviewed for this run; blank means the saved one. */
async function handleAnalyze(videos, prompt) {
  try {
    const settings = await loadSettings();
    const provider = getProvider(settings.provider);
    if (provider.needsKey && !settings.apiKey) {
      return { success: false, error: "No API key configured. Open the extension's settings." };
    }

    const classifiable = videos.filter(v => !v.unavailable);
    const clusters = await categorizeVideos(
      { ...settings, sortPrompt: prompt?.trim() || settings.sortPrompt }, classifiable);
    return { success: true, sortOrder: buildPromptSortOrder(videos, clusters) };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

async function handleLearningOrder(videos, prompt) {
  try {
    const settings = await loadSettings();
    let repaired = 0;
    const sortOrder = await orderForLearning(
      { ...settings, learningPrompt: prompt?.trim() || settings.learningPrompt },
      videos, fetch, { onRepair: (count) => { repaired = count; } });
    return { success: true, sortOrder, repaired };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/** Uses the settings the popup sends, not the saved ones, so a key can be tried before saving. */
async function handleListModels(rawSettings) {
  try {
    const models = await listModels(normalizeSettings(rawSettings));
    return { success: true, models };
  } catch (err) {
    return { success: false, error: err.message };
  }
}
