# Contributing

## Run the tests and build

```sh
npm install
npm test        # node --test tests/*.test.js — the glob is required
./build.sh      # dist/chrome/, dist/firefox/, and the .xpi if web-ext is installed
```

There is no test framework and no test dependency; tests use `node:test` and `node:assert` only. Keep it that way. `build.sh` runs `node --check` on the Firefox background bundle, so a build that prints `Build complete` has at least parsed.

CI runs both commands on every pull request.

## Two things that break at runtime, not in tests

- **`content/` files are globals, not modules.** One `const WLThing = {...}` each, load-ordered by the `content_scripts` list in both manifests. An `import` or `export` in one of them breaks the extension in the browser while every test still passes.
- **`lib/` files are ES modules** shared by the background and the popup. The Firefox background is built by concatenating them and stripping module syntax with `sed`, which only understands `export function`, `export async function`, `export const` and `import` lines. Use only those forms, and add any new `lib/` file to the `LIB` array in `build.sh` in dependency order — a file missing from that list still builds and only fails with a `ReferenceError` in Firefox at message time.

[ARCHITECTURE.md](ARCHITECTURE.md) has the rest of the constraints and the measured InnerTube behaviour.

## Manual test checklist

Do this in **both** Firefox and Chrome before opening a pull request that touches `content/`, `background/`, `popup/`, `styles/` or the manifests. Load `dist/firefox/` as a temporary add-on and `dist/chrome/` unpacked. Check the light and dark themes for anything visual (YouTube's theme for the page, the OS theme for the popup).

1. **Popup.** Open it. In Firefox the **Grant access to YouTube** banner appears the first time; grant it and reload YouTube. In Chrome the banner must not appear. Set a provider and key, click **Load models**, and confirm the list fills. Change the **Sort prompt**, save, then close and reopen the popup: the prompt and provider fields read back what you saved. Click **Reset to example** and check that the supplied prompt returns.
2. **Icon and chip.** Open a playlist with more than one page (over 100 videos). The toolbar icon has a coral background on that tab and navy on others; navigating that same tab to a non-YouTube site restores navy. (Tabs that were already open when the extension was installed or reloaded stay navy until reloaded.) The **Organize** button appears at the end of the "Manual / All / Videos / Shorts" chip row, floating at the bottom right only if YouTube changed that row. Pick two different sorts from YouTube's own sort chip: each applies on the click that chose it, not the next one.
3. **Two accounts.** If a second Google account is signed into the same profile, switch to it and open its Watch Later: **Remove duplicates** (without confirming) or a local sort must act on that account's videos, not the first account's.
4. **Simple sorts.** On a playlist you do not mind reordering, **Sort by duration**, **Sort by title** and **Sort by channel** each apply at once: no preview, and the page reloads in that order with no group headings.
5. **Manual sort switch.** Set the playlist's sort chip to **Date added (newest)**, then apply any sort: the chip flips to **Manual** on its own before the moves are sent, and the new order appears. Switch YouTube's display language to a non-English one, set a non-Manual sort, and apply again: the chip flips to that language's Manual (the menu's first entry) and the order appears.
6. **Analyze and sort (AI).** With the example Sort prompt, the playlist is reordered without a further click: Unclassified first, then the requested topic order, shortest to longest within each category. Change the prompt and run again to check that the new rules take effect.
7. **Cancel.** Start an AI sort and press **Cancel** while it is categorizing: nothing moves. Once the moves are sent, **Cancel** is disabled.
8. **Headings.** After an AI sort and the reload, the headings sit above the right videos, and a **Hide headings** chip sits after Organize. The page stays responsive: scroll to the bottom and back. Drag a video to a new position: YouTube's own drag-to-reorder must still work.
9. **Headings toggle.** Click **Hide headings**: they disappear and the chip reads **Show headings**. Reload: still hidden, chip still says Show. Click it: they come back. In the inspector, each heading is the first child of its `ytd-playlist-video-renderer`; with a screen reader, the heading is announced before the video. Open Organize: **Clear headings** is offered; click it: headings and chip go, and a reload does not bring them back. Sort again, then pick **Date added (newest)** in YouTube's own sort chip: the headings and the chip disappear at once, and switching back to Manual does not bring them back.
10. **No Undo control.** Open Organize after a sort: the dialog does not offer **Undo last sort**.
11. **No key.** Switch the provider to one whose key you have not entered and run **Analyze and sort (AI)**: the error says to open the settings, and nothing is sent.

## Conventions

- **Commits:** [Conventional Commits](https://www.conventionalcommits.org/) — `feat(popup): …`, `fix(headings): …`, `docs: …`. No AI attribution trailers in commits, pull requests or code.
- **Branches:** feature branches off `main`; pull requests target `main`.
- **Comments** explain why, not what. If a comment restates the line below it, delete it.
- **Tests** for content-script globals go through `tests/helpers/load-global.js`. Objects created inside that sandbox fail `assert.deepEqual` against outer literals — spread them at the assertion (`[...result]`, `{ ...obj }`).
- **Version** lives only in `package.json`; the source manifests deliberately read `0.0.0` and the build injects the real number.

## Forks

Change the gecko id in `manifest.firefox.json` (`browser_specific_settings.gecko.id`) before signing or publishing a fork. Firefox treats the id as the add-on's identity, and Mozilla will not sign a second add-on under an id that is already registered to someone else.
