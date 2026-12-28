# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Custom UI scripts for the Jellyfin web client (`NotiBell.js` and `MovieBar.js` target Jellyfin 12). Each `.js` file is pasted as its own script into n00bcodr's JavaScript Injector plugin (Dashboard > Plugins > JavaScript Injector) and runs directly in the browser.

There is no linter, and the scripts need no build: npm is only used for the tests (jsdom) and for `npm run build` (esbuild), which joins and minifies every script into the untracked `dist/jellyfin-helpers.min.js`. `npm test` builds it first and tests it. The release workflow commits it under a `<version>-min` tag, because jsDelivr only serves files in git. Local checks:

```sh
npm install && npm test                                       # behaviour tests in test/
node --check PlayerHelpers/Pause_Screen.js                    # syntax check one file
LC_ALL=C grep -nP '[^\x00-\x7F]' -r --include=*.js --exclude-dir=node_modules --exclude-dir=dist .  # must print nothing (see below)
```

jsdom has no layout: every element has zero size and images never load. `test/load.js` runs scripts in a fake page with a clock the test moves by hand. `test/all_scripts.test.js` finds every script by folder and checks the rules below (ASCII, loads alone or waits for the base, any load order), so new scripts are covered automatically.

Real verification happens in a running Jellyfin client, from the browser console:

- `nfx.debug(true)`: turn on logging for every script (persists in `localStorage.nfxDebug`; reload to catch startup messages)
- `nfx.check()`: table of what each installed script currently sees

## Hard constraints

- **Pure ASCII source.** Non-ASCII characters can be garbled on injection. Use escapes such as `\u2022` in strings.
- **Every file is a plain IIFE with no imports**, pasted separately and loaded in any order. `PingStat.js`, `MovieBar.js` and `NotiBell.js` must work when they are the only script installed. The three `PlayerHelpers/` scripts, `BufferStat.js` and `NetStat.js` require `JF_Base.js`: they start through `waitForBase()`, which retries until a base with `version >= 5` exists and logs an error after 10 seconds. Raise that number, in the base and in every script, when the base's API changes in a way they depend on. Helpers the five share live in the base. The standalone scripts keep their own copies (`PingStat.js` of the row code, `NotiBell.js` of `el()`), so a fix there needs applying twice.

## Architecture

**Shared registry, `window.nfx`.** Every script registers `nfx.scripts.<name> = { check() {...} }`, which `nfx.check()` aggregates. The base always installs `nfx.debug`/`nfx.check`; the three standalone scripts create the registry and define both only if they are absent. A `window.__nfx<Name>Loaded` flag (`nfx.base` for the base) prevents double loading.

**Settings, `nfx.settings(name, log, defaults)`.** Merges the script's section of `window.nfxSettings` (set by a separate pasted injector entry) over its `DEFAULTS`, and warns about unknown names and wrong types. The section name is the script's name in `nfx.scripts`. The base always installs it; the three standalone scripts carry identical copies, installed only if absent, so a fix needs applying four times. Settings are read once at startup with no waiting: the injector runs pasted entries synchronously from one file and adds Script URL entries as dynamic script tags, which run later, so a pasted settings entry is always set before linked scripts. Pasted scripts need it above them, and it must not require authentication.

**Required base, `JF_Base.js`.** It wraps `ApiClient.reportPlaybackStart/Progress/Stopped` to learn the current item, position, tracks and play method, and exposes them as `nfx.base`: `state()`, `on(fn)`, `itemPromise(id)` (null on failure), `position()`, `lookup()` (asks the server when no report was seen), `session()`, `apiGet()`, `logger()`. It also holds the shared helpers: `el()`, `stripTags()`, `overlayHost()`, `applyThemeFont()`, `themeColor()`, `thumbUrl()`, `mainVideo()`, `isMainVideo()`, `pickVisible()`, `press()` and `statsRow()`. It is the only file that wraps the reports. Wrappers swallow their own errors and always call the original, so Jellyfin's reporting never breaks. `lookup()` and `session()` only use sessions whose `DeviceId` matches this browser. `PingStat.js` and `UIHelper/` do not use the base.

**`PlayerDiag/` rows** (Ping, Buffer, Network) add a row to Jellyfin's Playback Info panel. Buffer and Network do it through `base.statsRow()`; Ping has its own copy of that code so it works alone. Jellyfin redraws that panel about once a second, so a MutationObserver re-inserts the row, and moves to the new panel when the player restarts. Order is coordinated only through class names: Buffer follows `.nfx-ping-row`, Network follows `.nfx-buffer-row` then `.nfx-ping-row`. `isAddedRow()` matches `nfx-<letters>-row`, so new rows must follow that naming. `canMove()` stops rows from endlessly swapping places.

**Cross-script coupling.** The pause screen checks `#nfx-eps.show` (the episode panel) and open Jellyfin dialogs before appearing. Overlay z-indexes are layered: up next 99990, episodes 99995, bell 99996, pause 99999.

## Working with Jellyfin's DOM

- Jellyfin can leave stale, hidden copies of the player, controls, popup and stats panel in the page (e.g. after PGS subtitles restart the player). Do not take the first `querySelector` match for these; pick the visible one, with `base.mainVideo()` or `base.pickVisible()`, or as `activeOsd()` and `findDialog()` do.
- It is a single-page app that re-renders freely, and `ApiClient` may not exist at load or may be replaced. Scripts therefore use polling intervals that re-check and re-inject idempotently.
- Player overlays must be attached inside the fullscreen element when there is one (`overlayHost()`).
- Click Jellyfin's player buttons with `base.press()`, not `.click()`: in Firefox Jellyfin drops a click when the pointer went down on another element. Start and pause through its buttons, not `video.play()`, or a SyncPlay group isn't told. Faded player controls have the class `hide`, but their buttons still work.
- Prefer delegating to Jellyfin over reimplementing it: the up next card masks the native popup and clicks its real buttons; the billboard's buttons carry Jellyfin's `data-*` attributes so native handlers run, with `fallbackClick()` as backup.
- Remote play commands need the exact names `ItemIds` / `PlayCommand` / `StartPositionTicks` (without `ItemIds` the player starts arbitrary library items), and must only target a session whose `DeviceId` matches this browser.
- Library metadata goes in with `textContent` or attributes, not raw `innerHTML`, which is kept for script-built markup such as icons (`MovieBar.js` has `attr()` for escaping).

## Conventions

User-tunable options and most UI strings (`TEXT`, `LABEL`) sit in the `DEFAULTS` object in the `// ---- Settings ----` block at the top of each file, along with the `LOG` prefix. Each script destructures them from `nfx.settings()`, so a new option goes in both places. An option whose default is `null` accepts any type. Browser timers run at once when the wait is over 2^31 ms, so cap a wait that comes from a setting. A one-line header names the script and points to its folder's `README.md`, which holds the description and settings: update it when behaviour or settings change. Outside the top line and the settings block, scripts carry almost no comments: put non-obvious reasons in this file. CSS classes and ids are prefixed `nfx-`, and colors/fonts are taken from the active theme where possible.
