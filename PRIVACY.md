# Privacy

YouTube Playlist Organizer has no developer-operated server, accounts, analytics or telemetry. It processes playlist information in your browser and stores the settings and working state described below.

## What it stores

- **Settings**, including the API key you enter, in the browser's extension sync storage (`chrome.storage.sync` / `browser.storage.sync`). Sync storage may be replicated by your browser to other profiles signed into the same browser account; that is the browser's behaviour, not the extension's.
- **Working state** — the group headings for the current playlist, in the browser's extension local storage. Versions before 0.7.9 also stored the last analysis result and "treat as unwatched" choices there; 0.7.9 no longer reads or writes them.

Removing the extension removes all of it.

## What it sends, and to whom

- **To the AI provider you configured** (Anthropic, OpenAI, Google, OpenRouter, a local Ollama, or a custom OpenAI-compatible server): video titles and channel names when you click an AI sort, plus durations, YouTube category labels and your Sort prompt for **Analyze and sort (AI)**, and your learning order prompt for **Sort by learning order (AI)**. Requests use your own API key. The provider's own privacy policy governs what it does with the request.
- **To YouTube**: playlist reads and edit requests, made from the page using your existing signed-in session. This includes local sorts, duplicate removal and copying videos to a private playlist you choose. The extension reads the YouTube session cookie transiently to authenticate these requests; it does not save the cookie or send it to another service.

Nothing is sent to the extension's author. The only external recipients are YouTube and the AI provider the user chooses.

Information received from YouTube is used only to organize the playlist as requested by the user. The extension's use of information received from Google APIs follows the Chrome Web Store User Data Policy, including its Limited Use requirements.

## Permissions

- `storage` — the settings and working state above.
- The `https://www.youtube.com/*` host permission — to run on playlist pages and talk to YouTube's API from there. Firefox asks you to grant the host permission explicitly; the Firefox build also declares `activeTab` so clicking the toolbar button grants access to the open YouTube tab until you do.

## Contact

Questions about this policy or the extension's data handling: open an issue at <https://github.com/tticom/Youtube-Playlist-Organizer/issues>.
