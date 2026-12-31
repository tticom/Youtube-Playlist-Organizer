# YouTube Playlist Organizer

A browser extension that sorts a YouTube playlist — most usefully **Watch Later** — into topic groups or learning order using an AI model of your choice, or by duration, title, channel or upload age. Works in Firefox and Chrome.

## What it does

- Adds an **Organize** button at the end of the playlist's filter-chip row (floating at the bottom right if that row is missing)
- **Analyze and sort (AI)** — the model groups and orders videos using your Sort prompt. Needs an API key (or a local Ollama), takes a few seconds
- **Sort by duration** — shortest first. Local, instant, no API key
- **Sort by title** — A to Z. Local, instant, no API key
- **Sort by channel** — channel name A to Z, then title. Local, instant, no API key
- **Sort by upload age** — newest or oldest upload first. Fetches each video's date from YouTube; no API key
- **Sort by learning order (AI)** — combines courses on the same subject into one path, first lessons first. Supports up to 150 available videos; uses your configured AI model
- **Remove duplicates** — lists later copies of the same video, then removes them when you confirm, keeping the first occurrence in playlist order. No API key
- **Copy to my private playlist** — from a public playlist, enter the URL of a private playlist you own and the videos are copied straight into it. Unavailable and already-present videos are skipped. Uses your signed-in YouTube session, without YouTube Data API quota.
- Choosing a sort applies it to the playlist straight away: there is no preview step and no undo
- Before moving anything, the extension switches the playlist to **Manual** sort if it is on another sort (a reorder only shows through the Manual view). It then sends the moves in one batched request and, after an AI topic sort, draws group headings into the playlist
- A **Hide headings / Show headings** chip after Organize toggles the headings; they are dropped on their own once the playlist's videos change or you pick another sort in YouTube's own sort menu
- **Clear headings** in the Organize dialog removes the headings for good

Group headings show the time left to watch. Videos less than 10% watched count as unwatched: YouTube marks a video partially watched after roughly two seconds, so this threshold avoids treating a brief start as meaningful progress.

## Quick start

1. Install the extension and open its toolbar popup. Choose an AI provider and model, enter its API key if required, then edit the **Sort prompt** and click **Save**. The non-AI sorts need no provider setup.
2. Open a YouTube playlist and click **Organize**. In Firefox, grant YouTube access in the popup and reload the playlist if Organize is missing.
3. Choose **Analyze and sort (AI)** to use your prompt, or choose another sort mode. The AI sorts first show the prompt, which you can edit for that run; press **Sort** to start. The playlist is reordered as soon as the sort is worked out. **Cancel** stops it only until the moves are sent.
4. Use **Hide headings / Show headings** beside Organize to control the browser-only group labels after an AI sort.

## Sort by learning order

Use this for a playlist of lessons, such as a tutorial series, or several courses on one subject that you want to work through together.

Choosing it shows the **Learning order prompt**, which you can edit for that run; set the default in the toolbar popup. The reply format is fixed by the extension. When you press **Sort**, the extension sends your AI provider the title of each available video, the channel where YouTube supplies it, and a number for its place in the playlist. The model is asked which videos belong to each course, what order each course's lessons come in, and which courses cover the same subject. The extension then combines courses on a subject lesson by lesson: the first lesson of each, then the second of each, and so on. When a shorter course runs out, the longer one carries on. The new order is applied to the playlist straight away.

Courses are matched by lesson position, not by topic, so lesson 5 of one course may not cover the same ground as lesson 5 of another. The model works from the names alone: it does not watch the videos or read their descriptions, and it does not use your Sort prompt. Look through the result before you start.

- It needs the same provider setup as Analyze and sort (AI).
- It handles up to 150 available videos.
- Videos the model repeats are counted once. If it skips up to 10% of them, each goes beside the nearest video from the same channel (or at the end) and you are told how many. If it skips more, nothing is moved and you see an error.
- **Remove duplicates**, a box on the prompt step (also for Analyze and sort), leaves later copies out of the sort and deletes them from the playlist once the sort is worked out. It is off by default.
- It adds no group headings, and removes any left by an earlier sort.

![A private practice playlist of guitar lessons, with the Organize chip in the filter row](docs/screenshots/sort-by-learning-order.png)

## Screenshots


![A playlist after applying: group headings drawn into the list, Organize and Hide headings chips in the filter row](docs/screenshots/headings.png)

## Install from a release

Store listings are planned. Until then, each [GitHub Release](https://github.com/tticom/Youtube-Playlist-Organizer/releases) carries two files:

- `youtube-playlist-organizer-chrome-<version>.zip` — unzip it, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the folder.
- `youtube-playlist-organizer-firefox-<version>-unsigned.xpi` — **not signed by Mozilla**, so release Firefox only loads it as a temporary add-on (`about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…**), which is removed on restart. For a permanent install, sign it yourself (below) or wait for the store listing.

## Install from source

Or build it yourself:

```sh
npm install
./build.sh
```

That produces `dist/chrome/`, `dist/firefox/`, and (if `web-ext` is installed) an unsigned `dist/youtube-playlist-organizer.xpi`.

### Chrome

1. Open `chrome://extensions` and turn on **Developer mode**
2. **Load unpacked** and pick `dist/chrome/`

Chrome grants host permissions at install, so there is nothing else to allow.

### Firefox — temporary add-on (quickest)

1. Open `about:debugging#/runtime/this-firefox`
2. **Load Temporary Add-on…** and pick any file inside `dist/firefox/`

This is wiped every time Firefox restarts.

### Firefox — permanent install (signed, unlisted)

Release Firefox only installs add-ons Mozilla has signed. Signing on the **unlisted** channel gets a signed `.xpi` without publishing it. Get API credentials at <https://addons.mozilla.org/developers/addon/api/key/> and pass them as environment variables:

```sh
AMO_JWT_ISSUER=... AMO_JWT_SECRET=... ./sign.sh
```

The script builds first, then uploads `dist/firefox/` for signing; the signed `.xpi` lands in `dist/`. Install it via `about:addons` → gear icon → **Install Add-on From File…**. If both variables are unset and the 1Password CLI is installed, the script instead reads the maintainer's own 1Password item (the names are at the top of `sign.sh`); set the variables to skip that.

Two rules that matter:

- **Bump `version` in `package.json` before re-signing.** AMO rejects a version it has already seen.
- **If you fork this, change the gecko id** in `manifest.firefox.json` before signing. Firefox treats the id as the add-on's identity.

Self-distributed add-ons do not auto-update — a new version means signing and installing again.

### Firefox: grant access to YouTube

Firefox MV3 treats declared `host_permissions` as opt-in, so the content script does not inject until you allow the site — the Organize button simply never appears otherwise. Either:

- Open the extension's popup and click **Grant access to YouTube**, or
- Extensions menu (puzzle piece) → this add-on → **Always Allow on www.youtube.com**

Then reload any YouTube tabs that were already open. The grant does not apply retroactively to them.

## Setup

Only the AI sorts need any of this; the duration, title, channel and upload-age sorts work out of the box. Click the toolbar icon to open the popup:

1. **Provider** — pick where the requests go (see the table below).
2. **API key** — paste a key for that provider. The **Get a key** link opens the right page. Ollama needs no key.
3. **Base URL** — only shown for Ollama and the custom option; leave the default unless your server lives elsewhere.
4. **Model** — click **Load models** to fetch the provider's list. If listing fails, type a model id instead.
5. **Sort prompt** — write your grouping and ordering rules here. The supplied example puts **Unclassified** first, then Guitar & Music tuition, News, Science, History, Entertainment, and Biblical & Mystical & Esoteric topics. It asks for videos within each category to run shortest to longest and lets the model create additional categories. Edit the text to change any of these rules; **Reset to example** restores it. The model interprets the prompt and its result is applied directly; if it misses your instructions, edit the prompt and sort again.
6. **Learning order prompt** — how **Sort by learning order (AI)** decides what a course is and what order lessons go in. **Reset to default** restores the supplied text.
7. **Save**.

## Providers

| Provider | Where to get a key | Notes |
|---|---|---|
| Anthropic | <https://console.anthropic.com/settings/keys> | Default. Uses a Haiku-class model. The request carries `anthropic-dangerous-direct-browser-access`, which Anthropic requires for browser-originated calls — fine for your own key on your own machine |
| OpenAI | <https://platform.openai.com/api-keys> | A "mini" or "nano" model is plenty |
| Google Gemini | <https://aistudio.google.com/apikey> | Uses Google's OpenAI-compatible endpoint; pick a "flash" model |
| OpenRouter | <https://openrouter.ai/settings/keys> | One key for many vendors; model ids look like `anthropic/claude-haiku-4.5` |
| Ollama (local) | none — <https://ollama.com/download> | Runs on your machine. The browser is only allowed to call it if `OLLAMA_ORIGINS` includes `chrome-extension://*` and `moz-extension://*` (e.g. `OLLAMA_ORIGINS="chrome-extension://*,moz-extension://*" ollama serve`) |
| OpenAI-compatible (custom URL) | depends on the server | Anything that speaks the OpenAI chat-completions API: LM Studio, vLLM, LiteLLM, a proxy. Enter its base URL (usually ending in `/v1`) |

Your key is stored in the browser's extension sync storage and is only ever sent to the provider you picked. Note that sync storage replicates it to other browser profiles signed into the same browser account.

## Limitations

- **It uses YouTube's unofficial InnerTube API**, the one the page itself calls. Google does not endorse this, and YouTube can change it and break the extension at any time.
- **Reordering writes to the real playlist, immediately and with no undo.** To keep the original order, use **Copy to my private playlist** and sort the copy.
- **Removing duplicates deletes playlist entries.** It requires a separate Remove click, or ticking **Remove duplicates** before an AI sort, which shows no list first. Entries without a video ID are skipped because duplicates cannot be identified reliably.
- **Group headings exist only in your browser.** The extension draws them; YouTube stores nothing but the new order, so other devices see the order without the headings.
- **Playlists over ~5,000 videos exceed the 50-page read limit.** The extension shows an error and will not sort a partial playlist.
- **The Manual sort switch relies on YouTube's menu order.** Before moving anything, the extension opens the playlist's sort menu and picks its first entry, which YouTube lists as Manual in every language. If YouTube ever reorders that menu, pick Manual yourself before sorting.
- **Titles and channel names are sent to the AI provider you configure**, on your key, at your cost.
- **Several Google accounts in one browser profile:** the extension reads the account index from the page (`SESSION_INDEX`) and addresses that account. Brand/channel accounts go through `DELEGATED_SESSION_ID`. If a playlist ever shows another account's videos, open an issue with the account setup.
- **Self-distributed Firefox builds do not auto-update.**

## Privacy

The extension has no developer-operated server or telemetry. Settings (including your API key) stay in the browser's extension storage; video titles go to the provider you chose when you run Analyze and sort (AI); YouTube calls use your existing session. Details in [PRIVACY.md](PRIVACY.md).

## Development

```sh
npm test        # node --test tests/*.test.js
./build.sh      # writes dist/ and the .xpi
```

No test framework and no test dependencies — plain `node:test` and `node:assert`, deliberately. See [CONTRIBUTING.md](CONTRIBUTING.md) for the manual test checklist and conventions.

### Layout

```
content/     globals, NOT ES modules, load-ordered by the manifest
  announce.js    (no global)  tells the background this tab is YouTube
  selectors.js   SELECTORS   the only YouTube selectors in the project
  viewsort.js    WLViewSort  switches the playlist's own sort chip to Manual
  innertube.js   WLInnerTube config scrape, SAPISIDHASH, call(), paging
  playlist.js    WLPlaylist  read() -> Video[], applyOrder()
  enrich.js      WLEnrich    player calls, concurrency 6, best-effort
  storage.js     WLStorage   group map, serialized writes
  modal.js       WLModal     Organize trigger (chip row or floating) and dialog, all UI
  headings.js    WLHeadings  group heading injection
  panel.js       WLPanel     orchestration, SPA lifecycle
lib/         ES modules, shared by the background and the popup
  providers.js   PROVIDERS table, model recommendation
  settings.js    defaults, normalization, storage, legacy-key migration
  sort.js        ordering
  classify.js    prompt, response parsing, provider requests
background/
  service-worker.js
popup/
  popup.html  popup.js (module)  popup.css
```

### Constraints worth knowing before editing

These break the extension at runtime while the tests still pass:

1. **`content/` files are not ES modules.** One global each, load-ordered by the manifest. Adding `import`/`export` breaks them in the browser.
2. **`lib/` files are ES modules.** The Firefox background script is built by concatenating them and stripping module syntax with `sed`. `build.sh` handles `export function`, `export async function`, `export const`, and `import` — any other export form silently produces a broken background script. A new `lib/` file must be added to the `LIB` list in `build.sh`, in dependency order.
3. **Nothing may become a child of the playlist's `DIV#contents` except playlist items.** YouTube's drag-to-reorder indexes a rect cache by child position, so a single foreign sibling breaks dragging for the whole list. Group headings mount *inside* their anchor item for exactly this reason.
4. **No DOM fallback.** The reorder API needs `setVideoId`, which only ever appears in API responses and never in the DOM, so there is nothing to fall back to. InnerTube failures surface as errors.

[ARCHITECTURE.md](ARCHITECTURE.md) carries the full context: measured InnerTube behaviour, decisions and their reasoning, and the failure modes that cost real time.

## How it works

The extension talks to **InnerTube**, YouTube's own internal API, from a content script. The `SAPISID` cookie is readable there, so requests are authenticated with a `SAPISIDHASH` header and no extra permissions are required.

Reordering plans only the moves needed to reach the new order and sends them in one `browse/edit_playlist` call. Reads are cached server-side and lag a successful write by around a second, so `applyOrder` polls until the new order appears.

Analyze and sort (AI) sends your Sort prompt with video titles, channel names, durations and YouTube's own category hints to the configured provider (Anthropic's Messages API or an OpenAI-compatible chat endpoint). The model returns ordered categories and video IDs. The extension puts Unclassified first and unavailable videos last, and preserves the model's order for the other groups and videos. Playlists over 150 available videos are analyzed in batches, so category order may vary between batches.

## Licence

[MIT](LICENSE).
