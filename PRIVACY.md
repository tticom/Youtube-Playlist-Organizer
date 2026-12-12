# Privacy

YouTube Playlist Organizer has no developer-operated server, accounts, analytics or telemetry. It processes playlist information in your browser and stores the settings and working state described below.

## What it stores

- **Settings**, including the API key you enter, in the browser's extension sync storage (`chrome.storage.sync` / `browser.storage.sync`). Sync storage may be replicated by your browser to other profiles signed into the same browser account; that is the browser's behaviour, not the extension's.
- **Working state** — per-video "treat as unwatched" overrides, the last analysis result, and the group headings for the current playlist — in the browser's extension local storage.

Removing the extension removes all of it.

## What it sends, and to whom

- **To the AI provider you configured** (Anthropic, OpenAI, Google, OpenRouter, a local Ollama, or a custom OpenAI-compatible server): the titles, channel names and YouTube category labels of the videos in the playlist you are sorting, together with your category list and extra instructions, authenticated with your own API key. This happens only when you click **Analyze & sort**. The provider's own privacy policy governs what it does with the request.
- **To YouTube**: playlist reads and edit requests, made from the page using your existing signed-in session. This includes local sorts and duplicate removal. The extension reads the YouTube session cookie transiently to authenticate these requests; it does not save the cookie or send it to another service.

Nothing is sent to the extension's author. The only external recipients are YouTube and the AI provider the user chooses.

Information received from YouTube is used only to organize the playlist as requested by the user. The extension's use of information received from Google APIs follows the Chrome Web Store User Data Policy, including its Limited Use requirements.

## Permissions

- `storage` — the settings and working state above.
- The `https://www.youtube.com/*` host permission — to run on playlist pages and talk to YouTube's API from there. Firefox asks you to grant the host permission explicitly; the Firefox build also declares `activeTab` so clicking the toolbar button grants access to the open YouTube tab until you do.

## Contact

Questions about this policy or the extension's data handling: open an issue at <https://github.com/tticom/Youtube-Playlist-Organizer/issues>.
