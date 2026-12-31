# Changelog

All notable changes to this project are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/). The version lives in `package.json` and is injected into both manifests at build time.

## [Unreleased]

## [0.7.10] - 2026-12-31

### Changed
- The example Sort prompt now orders videos within a category shortest to longest. A prompt you have already saved is not changed.

### Added
- The AI sorts show their prompt before running, so you can edit it for that run.
- A **Learning order prompt** setting with a default.
- A **Remove duplicates** box on that step, which deletes later copies as part of the sort.

### Fixed
- **Sort by learning order** no longer fails when the model skips a few videos (10% or fewer). They are placed by channel, or at the end.

## [0.7.9] - 2026-12-30

### Added
- A single Sort prompt for AI grouping and ordering, with an example that places Unclassified first and videos longest first within each category.
- New ordered-video toolbar and store icon artwork.

### Changed
- **Copy to my private playlist** copies as soon as you press **Copy videos**, with no preview step.
- Analyze and sort is labelled as an AI action, and the separate category and sort-default controls are removed from settings.
- Choosing a sort now applies it straight away. The preview and its **Apply Sort** button are gone.
- Removed Undo last sort from the Organize dialog.
- Removed the preview's "treat as unwatched" eye control.

### Fixed
- **Sort by learning order** now alternates courses on the same subject lesson by lesson. It used to keep each course in one block.
- **Sort by learning order** asks the model to order short numbers instead of long playlist entry ids, which it could miscopy, and says how many videos were listed when it rejects an answer.
- **Copy to my private playlist** read nothing from course playlists and other lists that YouTube sends in its newer format.
- The page observer now runs its work once per burst of changes instead of inside every change, so it can no longer loop without yielding and freeze the tab.
- A group heading for a video with no id no longer fights another heading for the same row, and two groups with the same name no longer share one heading, which moved it back and forth forever.

## [0.7.8] - 2026-12-22

### Fixed
- Apply learning-order and other sorts to owned playlists using only the move actions required by the current order, avoiding redundant playlist edits that YouTube can reject.

## [0.7.7] - 2026-12-22

### Added
- Copy videos from a viewed playlist into an existing private playlist owned by the signed-in account, with a preview and checks for changed playlists, unavailable videos and existing entries.

## [0.7.6] - 2026-12-22

### Added
- Sort a playlist by upload age, newest or oldest first, using YouTube's video dates. The same choices are available within AI topic groups.
- Sort course videos into a likely learning sequence using the configured AI model, for playlists with up to 150 available videos.

## [0.7.5] - 2026-12-16

### Fixed
- Refresh the playlist with a cache-bypassing tab reload after a confirmed sort or duplicate removal, so the updated list appears without pressing Ctrl+F5.

## [0.7.4] - 2026-12-12

### Added
- **Remove duplicates** in Organize previews repeated video titles, keeps the first occurrence of each video ID, verifies the playlist has not changed, then removes later occurrences in one request. It clears stale headings and sort undo state.

### Fixed
- Reload an already-open YouTube tab when an extension update removes its content script's storage API, instead of recording repeated group-map and undo errors.

## [0.7.3] - 2026-12-11

### Fixed
- **OpenAI default model (`gpt-5-mini`) & reasoning models**: omitted `temperature: 0` for GPT-5 and `o*`-series models (which reject custom temperature values with HTTP 400), with an automatic retry without `temperature` if any OpenAI-compatible endpoint rejects it.
- **YouTube SPA cached-page interference**: `WLModal`, `WLViewSort`, and `WLHeadings` now ignore elements inside inactive `[hidden]` `<ytd-browse>` views, and `resetForNavigation()` removes old triggers when navigating between playlists so the **Organize** button and **Manual** sort switch keep working across SPA navigations.
- **Trusted Types compatibility**: replaced all `.innerHTML` assignments in `content/modal.js` with `document.createElement` / `document.createElementNS` DOM construction, and updated the AI mode caption to reflect any configured provider.
- **Gemini model listing**: stripped the `models/` prefix returned by Gemini's OpenAI-compatible `/models` endpoint so `pickRecommended()` matches `gemini-2.5-flash` and avoids recommending non-chat (embedding/TTS) models.
- **Large playlists & response parsing**: chunked AI classification into batches of 150 videos (carrying forward discovered categories within `maxNewCategories`), surfaced token-truncation errors, parsed JSON wrapped in prose without code fences, raised `WLInnerTube.pageAll` to 50 pages (~5,000 videos) and reject truncated reads, supported `simpleText` titles, guarded missing YouTube API config and undefined `sendMessage` replies, aborted `applyOrder` polling immediately on non-succeeded `edit_playlist` statuses, and short-circuited multi-page polling when page 1 disagrees.
- **Sticky preview heading layering**: added `z-index: 1` to `.wl-group-heading` so eye toggle buttons do not paint above sticky headers while scrolling.
- **Safe apply**: verify the live playlist still contains the previewed videos before sending moves; stop if the read fails or the playlist changed.
- **Windows builds**: keep shell scripts at LF line endings so Git Bash can run them on Windows checkouts.

## [0.7.2] - 2026-09-14

### Changed
- The Chrome build no longer requests `activeTab`; Chrome grants the YouTube host permission at install, so the permission did nothing there. The Chrome Web Store review flagged it as requested but unused. The Firefox build keeps it as the toolbar-click fallback for its opt-in host permission. `PRIVACY.md` now describes this per browser.

## [0.7.1] - 2026-09-13

First version submitted to the Chrome Web Store and to addons.mozilla.org as a listed add-on. No code changes from 0.7.0; AMO requires a new version number because 0.7.0 was already signed on the unlisted channel.

### Added
- Chrome Web Store listing assets under `docs/store/`: three 1280x800 screenshots and a 440x280 promo tile. ([#10](https://github.com/dancormier/Youtube-Playlist-Organizer/pull/10))

### Changed
- Contact address in `PRIVACY.md` and `package.json` is now dancormierinc@gmail.com. ([#9](https://github.com/dancormier/Youtube-Playlist-Organizer/pull/9))

## [0.7.0] - 2026-09-11

First public release. Everything below landed between the last private build (0.6.0) and this version.

### Added
- **Provider choice** for Analyze & sort: Anthropic, OpenAI, Google Gemini, OpenRouter, a local Ollama, or any OpenAI-compatible URL. **Load models** fills the model list live from the provider and marks a recommended small model. ([#3](https://github.com/dancormier/youtube-playlist-organizer/pull/3))
- **Editable categories**, a cap on model-invented categories, and free-text extra instructions, all in the popup. ([#3](https://github.com/dancormier/youtube-playlist-organizer/pull/3))
- **Sort options**: order within a group (shortest, longest, playlist order, title), where started videos go (own group on top, or inside their category), and group order (your category order, largest or smallest first, alphabetical). Set defaults in the popup; change them above the preview without a second model call. ([#4](https://github.com/dancormier/youtube-playlist-organizer/pull/4))
- **Sort by title** and **Sort by channel**, next to Sort by duration. No API key needed. ([#5](https://github.com/dancormier/youtube-playlist-organizer/pull/5))
- Group headings, in the playlist and the preview, show the video count and the time left to watch ("12 videos · 3h 12m"). ([#4](https://github.com/dancormier/youtube-playlist-organizer/pull/4))
- An eye control on started videos in the preview to sort one as unwatched. ([#5](https://github.com/dancormier/youtube-playlist-organizer/pull/5))
- A **Hide headings / Show headings** chip after Organize that toggles the injected headings and remembers the choice. **Clear headings** in the dialog removes them for good. Picking another sort in YouTube's own sort menu drops the headings for good.
- **Undo last sort** in the Organize dialog: restores the order from before the most recent apply, refused once the playlist's videos have changed.
- Applying a sort first switches the playlist to **Manual** sort when another view sort is selected, since a reorder only shows through the Manual view.
- `CHANGELOG.md`, issue and pull request templates, a tag-triggered release workflow that attaches the Chrome zip and an unsigned Firefox xpi to a GitHub Release.

### Changed
- The **Organize** button moved from a floating pill into the playlist's filter-chip row, after YouTube's chips. ([#3](https://github.com/dancormier/youtube-playlist-organizer/pull/3))
- The preview modal was restyled in YouTube's own menu vocabulary, light and dark, with menu-row sort options and section-title headings. ([#5](https://github.com/dancormier/youtube-playlist-organizer/pull/5))
- The settings popup was restyled to match the modal.
- The `tabs` permission was dropped; the toolbar icon is coloured per tab from a message the content script sends. ([#3](https://github.com/dancormier/youtube-playlist-organizer/pull/3))
- README, PRIVACY, ARCHITECTURE and CONTRIBUTING rewritten for outside users and contributors; MIT licence; CI runs the tests and the build on every pull request. ([#2](https://github.com/dancormier/youtube-playlist-organizer/pull/2), [#3](https://github.com/dancormier/youtube-playlist-organizer/pull/3))

### Fixed
- Injected group headings are now the first child of their playlist item, so assistive technology reads the heading before the video.
- With several Google accounts in one browser profile, the extension read and would have reordered the first account's Watch Later instead of the active account's. ([#3](https://github.com/dancormier/youtube-playlist-organizer/pull/3))
- A user category named "Other" doubled every video in the sort order. ([#3](https://github.com/dancormier/youtube-playlist-organizer/pull/3))
- The toolbar icon never returned to gray on Chrome after leaving YouTube. ([#3](https://github.com/dancormier/youtube-playlist-organizer/pull/3))
- Two quick sort-option changes could revert each other; replies arriving out of order could paint a stale preview. ([#4](https://github.com/dancormier/youtube-playlist-organizer/pull/4))
- In a non-AI sort the unwatch control re-sorted from the cached AI analysis and replaced the preview with the AI grouping. The control is now AI-only. ([#5](https://github.com/dancormier/youtube-playlist-organizer/pull/5))
- A started video marked unwatched showed "0:00 / total"; it now shows the total only.

## [0.6.0] and earlier

Private development builds: InnerTube-based read and batched reorder, Anthropic-only classification, duration sort, heading injection that keeps YouTube's drag-to-reorder working, unlisted Firefox signing.

[Unreleased]: https://github.com/tticom/Youtube-Playlist-Organizer/compare/v0.7.10...HEAD
[0.7.10]: https://github.com/tticom/Youtube-Playlist-Organizer/releases/tag/v0.7.10
[0.7.9]: https://github.com/dancormier/youtube-playlist-organizer/releases/tag/v0.7.9
[0.7.8]: https://github.com/dancormier/youtube-playlist-organizer/releases/tag/v0.7.8
[0.7.7]: https://github.com/dancormier/youtube-playlist-organizer/releases/tag/v0.7.7
[0.7.6]: https://github.com/dancormier/youtube-playlist-organizer/releases/tag/v0.7.6
[0.7.5]: https://github.com/dancormier/youtube-playlist-organizer/releases/tag/v0.7.5
[0.7.4]: https://github.com/dancormier/youtube-playlist-organizer/releases/tag/v0.7.4
[0.7.3]: https://github.com/dancormier/youtube-playlist-organizer/releases/tag/v0.7.3
[0.7.2]: https://github.com/dancormier/youtube-playlist-organizer/releases/tag/v0.7.2
[0.7.1]: https://github.com/dancormier/youtube-playlist-organizer/releases/tag/v0.7.1
[0.7.0]: https://github.com/dancormier/youtube-playlist-organizer/releases/tag/v0.7.0
