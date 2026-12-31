# Architecture

What the extension is built on, what was measured rather than assumed, and which decisions are settled. Read this before changing anything under `content/` or `lib/`.

## The finding that made it possible

**InnerTube** is YouTube's own internal API, the one the page itself calls. It is reachable from an MV3 content script. Everything below was **measured against the live service on 2026-07-25**, not assumed. Do not "correct" these.

| Fact | Detail |
|---|---|
| Auth | `SAPISID` cookie IS readable from a content script. Header is `SAPISIDHASH <unix_seconds>_<sha1("<unix_seconds> <SAPISID> <origin>")>`. **No extra permissions needed** |
| Unauthenticated | 404 on private playlists — the auth header is mandatory |
| Reorder | `browse/edit_playlist` accepts **every move in one call**: 205ms regardless of playlist size. Sequential was 8 calls / 4355ms |
| **Unanchored moves are a silent no-op** | An action with no `movedSetVideoIdPredecessor`/`movedSetVideoIdSuccessor` returns `STATUS_SUCCEEDED` and changes nothing. This cost a full debugging cycle |
| Read-after-write | Reads are cached. A read 99ms after a successful write returns the OLD order. Convergence ~1.2s. This is why `applyOrder` polls |
| `setVideoId` | The playlist-entry id, required for reorder. **Exists only in API responses, never in the DOM.** This is why the DOM path was deleted |
| Watch state | `percentDurationWatched`, an integer 0–100 |
| Descriptions / category | Absent from `browse`; present in `player`. Both arrive in the same response |
| Continuations | Prefer the token under `continuationItemRenderer`. Taking the last `continuationCommand` in the tree makes paging stall |
| **History deletion** | **Not feasible.** See below |

### Why the extension can't clear YouTube's red bar

It needs a `feedbackToken` from the watch-history feed. Both routes failed:
- **Paging:** history returns tiny day-sliced chunks — measured `[4, 0, 5, 3, 0, 1, 0, 3, 0, 6, 5, 3, 4, 3, 3]` across 15 pages for 40 entries. Target videos sit hundreds deep.
- **Search:** `query` on `browseId: FEhistory` returned 0 hits across three variants. Not a supported shape.

History is enabled on the account, so a sparse feed isn't the explanation. **Don't retry this** — it was investigated thoroughly and abandoned deliberately.

## Module map

```
content/     (globals, NOT ES modules, load-ordered by manifest)
  announce.js    —           — one YT_PAGE message so the background can colour this tab's icon
  selectors.js   SELECTORS   — the ONLY YouTube selectors in the project
  viewsort.js    WLViewSort  — switches the playlist's sort chip to Manual before a reorder
  innertube.js   WLInnerTube — config scrape, SAPISIDHASH, call(), paging
  playlist.js    WLPlaylist  — read() → Video[], applyOrder(playlistId, setVideoIds)
  enrich.js      WLEnrich    — player calls, concurrency 6, best-effort
  storage.js     WLStorage   — group map, serialized writes
  modal.js       WLModal     — Organize trigger (chip row, floating fallback) + dialog, all UI
  headings.js    WLHeadings  — heading injection into the real playlist
  panel.js       WLPanel     — orchestration, SPA lifecycle
lib/         (ES modules; imported by the background and the popup)
  providers.js   — PROVIDERS table, MODEL_GUIDANCE, pickRecommended()
  settings.js    — DEFAULT_SETTINGS, normalizeSettings(), load/save over storage.sync
  sort.js        — buildPromptSortOrder() for the Sort prompt, buildSimpleSortOrder() for the local sorts
  classify.js    — buildPrompt(), parseClusters(), categorizeVideos(), listModels()
background/
  service-worker.js — message handlers: ANALYZE, LEARNING_ORDER, SORT_BY_DURATION, REFRESH_PLAYLIST, LIST_MODELS, GET_PROMPTS, YT_PAGE, YT_LEAVE
popup/
  popup.html popup.js popup.css — settings form (module script) and the Firefox host-permission banner
```

### Message flow

1. `WLPanel.reviewSort('ai')` fetches the saved prompt (`GET_PROMPTS`) and shows it for editing. `runSort('ai')` then reads the playlist through InnerTube, enriches it via `player` calls, and sends `ANALYZE` to the background.
2. The background loads settings, refuses if the provider needs a key and none is set, builds a prompt from the user's Sort prompt, titles, channels, durations and YouTube category hints, then calls the provider: Anthropic's Messages API for `kind: 'anthropic'`, `POST {baseUrl}/chat/completions` for `kind: 'openai'` (OpenAI, Gemini's compatibility endpoint, OpenRouter, Ollama, custom).
3. `buildPromptSortOrder` follows the model's group and video-ID order, placing Unclassified first and unavailable videos last. Nothing about the run is kept in storage.
4. The content script applies the returned order at once. It switches the playlist's sort chip to **Manual** through the DOM (`WLViewSort`) — with any other view sort selected the write succeeds but every read keeps the view's order, so the poll below never converges — then re-reads the playlist, refuses if its entries changed, sends only the needed moves in one `browse/edit_playlist` call, polls until the read converges, stores the group map, and reloads. `WLHeadings` re-injects headings from the stored map on every page load until the playlist's video set changes or the sort chip stops reading the label recorded with the map (the user picked another view sort, which reorders the list under the headings; `checkViewSort` drops them live too); the **Hide/Show headings** chip after Organize sets a `hidden` flag on the map.

### Hard constraints

Violating these breaks the extension at runtime, not at test time:

1. **`content/` files are NOT ES modules.** One global each (`const WLThing = {...}`), load-ordered by the manifest. Adding `import`/`export` breaks them in the browser while tests still pass.
2. **`lib/` files ARE ES modules.** Firefox's background is built by **concatenating** them and `sed`-ing out module syntax. `build.sh` strips `export function`, `export async function`, `export const`, and `import`. **Any other export form silently produces a broken Firefox background script.** This already happened once, with an `export const`. A new `lib/` file must also be added to the `LIB` list in `build.sh`, in dependency order; `node --check` on the bundle catches syntax but not a missing file.
3. **No DOM fallback.** InnerTube failures surface as errors. Deliberate: one path to maintain.
4. **Only our own UI avoids YouTube selectors.** The trigger and dialog are elements we create. Heading injection must attach to YouTube's list, and the Manual-sort switch must click YouTube's sort chip — both dependencies are confined to `content/selectors.js`. No InnerTube endpoint for the view-sort preference has been identified; if one is, `WLViewSort` is the only thing to replace.
5. **Nothing may become a child of `DIV#contents` except playlist items.** YouTube's `handleDragMove_` indexes a rect cache by child position, so one foreign sibling breaks drag-to-reorder for the whole list. Headings therefore mount *inside* their anchor item (see "Headings and drag-to-reorder" below).
6. **The extension's chips go AFTER YouTube's in the chip row, never before.** The chip bar resolves a click by the chip's child index too: with Organize as the first child, every sort choice applied one click late (the previous pick took effect on the next click or on reload; measured 2026-09-11). Appending keeps YouTube's indices intact.

## Decisions already made

| Decision | Why |
|---|---|
| No DOM fallback | `setVideoId` is API-only, so reorder needs the API anyway |
| Enrich via `player` | Category and description come in the same response; "category only" costs the same for less |
| `percentWatched < 10` = unwatched | YouTube marks a video partially watched after ~2 seconds; a brief start does not count toward time-left calculations |
| Sorts apply without a preview | A second click added nothing; a playlist can be sorted again, and **Copy to my private playlist** keeps an original |
| The page observer is throttled | `syncTrigger` can change the DOM, so running it inside the observer can loop without yielding and freeze the tab |
| One Sort prompt | The user can describe categories and ordering together. The model may add categories |
| One settings key in `storage.sync` | The popup and background share `lib/settings.js`; a legacy top-level `apiKey` is migrated on first read |
| Non-streaming provider calls | The whole response is parsed as JSON at the end, so streaming bought nothing but code |
| No `tabs` permission | The per-tab icon is set when the content script sends `YT_PAGE`; watching every navigation was the only thing `tabs` did |
| Version in `package.json` only | Injected into both manifests at build. Source manifests read `0.0.0` deliberately |

### Headings and drag-to-reorder

Injected headings once broke YouTube's drag-to-reorder. The headings were `<h2>` **siblings** of `ytd-playlist-video-renderer` inside `DIV#contents`. YouTube's `handleDragMove_` caches one rect per child of that container and indexes it by child position, so a foreign sibling made an index resolve to `undefined` (`can't access property "top", q is undefined`) on every mousemove. Polymer also wiped the foreign siblings during its own re-render mid-drag.

Each heading is now the **first child of the item that starts its group**, so assistive tech reads the heading before the video it introduces. `ytd-playlist-video-renderer` has **no shadow root** (probed 2026-07-27; light children are `DIV#index-container`, `DIV#content`, `DIV#menu`; `position: static`), so a light-DOM child renders normally. The anchor item gets a `wl-group-anchor` class supplying `position: relative` and `margin-top`, and the heading is absolutely positioned into that gap with `top: 0; transform: translateY(-100%)`. Being out of flow, it cannot disturb the item's internal flex row. Two tests guard this (`assertChildListIsPureItems` in the inject suite, and the stray-sibling case in drift repair).

### Unavailable videos

`content/playlist.js` treats an entry as unavailable when `renderer.isPlayable === false` **or** the title is falsy. Both signals are kept on purpose — `isPlayable` is YouTube's explicit marker but is omitted from many normal entries, so the check must be strict `=== false` and cannot stand alone; the falsy-title check remains the fallback. Unavailable entries are never sent to the model and always sort last.

## Testing notes

- `npm test` → `node --test tests/*.test.js`. **The glob is required** — bare `node --test tests/` fails. No test framework, zero test dependencies, deliberately.
- **Content-script globals** are evaluated in a `node:vm` sandbox by `tests/helpers/load-global.js`. That helper is shared by every test; keep it small.
- **vm-realm gotcha:** arrays and objects created inside the sandbox carry the sandbox's constructors, so `assert.deepEqual` rejects them against outer-realm literals. **Normalise at the assertion** by spreading: `assert.deepEqual([...result], [...])` or `{ ...obj }`. This will bite you; it is not the implementation's fault.
- **Background handlers** are not exported (the file is concatenated for Firefox). `tests/simple-sort-handler.test.js` and `tests/analyze-handler.test.js` capture the `onMessage` listener through a mocked `chrome` global and stub `globalThis.fetch`.

## Known rough edges

- `pageAll` caps at 50 pages (~5,000-video ceiling) and rejects a truncated read to prevent a partial reorder.
- On multi-page playlists, `applyOrder` polling stops continuation reads early if page 1 disagrees, though a converging poll still reads every page.
- A storage write queued behind a failing one inherits that rejection rather than retrying.

## Guidance from past defects

Patterns that produced real bugs here, worth checking for in any change:

- **A guard present in one method and absent in its neighbour.** The run token existed in `runSort` but not in `applySort`; a reload `setTimeout` checked before scheduling but not inside the callback; `toGroups` handled three cluster states while `boundariesFrom` handled two, producing `data-wl-heading="undefined"` and duplicated headings. When adding a guard, look for every sibling that needs the same one.
- **Green tests over untested files.** `content/panel.js` had no tests and hosted two serious defects, one of which rendered `NaN:NaN left` to the user by reading a field a migration had deleted. Coverage-looking code is not covered code; the orchestration layer needs tests as much as the pure functions.
- **`Array.prototype.every` on an empty array is `true`.** The heading observer's loop guard used it on `addedNodes`, so removal-only batches were classified as the extension's own mutations and skipped.
- **Fixtures that don't exercise the failure they name.** A `nextToken` test passed against both the correct implementation and the exact bug it existed to catch, because traversal order made the decoy unreachable. Verify a new regression test fails against the old code.
- **Whole-file review after several changes to one file** found what per-change review structurally could not.
