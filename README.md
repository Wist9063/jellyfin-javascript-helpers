# jellyfin-javascript-helpers
A repo for all my JavaScript UI elements for Jellyfin, using n00bcodr's JavaScript injector.

| Folder | What's in it |
|---|---|
| [PlayerHelpers](PlayerHelpers/README.md) | Pause screen, episode panel and next episode card for the video player |
| [PlayerDiag](PlayerDiag/README.md) | Ping, buffer and network rows for the Playback Info panel |
| [UIHelper](UIHelper/README.md) | Billboard for the Home page and a "recently added" bell |
| `JF_Base.js` | Shared base, **required** by everything in PlayerHelpers and by the Buffer and Network rows |

## Install

1. Install n00bcodr's JavaScript Injector plugin in Jellyfin.
2. Go to **Dashboard > Plugins > JavaScript Injector**.
3. Add `JF_Base.js` as its own entry, unless you only want Ping, the billboard or the bell.
4. Add each script you want the same way: one entry per script, with the whole file pasted in.
5. Reload Jellyfin in the browser.

The order doesn't matter. When updating, replace `JF_Base.js` together with the scripts that need it. To change how one behaves, see [Change settings](#change-settings).

Injected scripts run with the access of whoever is signed in, admins included. Only paste code you have reviewed.

### By link

Instead of pasting, you can load everything from one minified file:

1. In the plugin, tick **Allow external script URLs**.
2. Copy the link from the [latest release](https://github.com/Wist9063/jellyfin-javascript-helpers/releases/latest).
3. Add one entry, put the link in **Script URL**, leave the code box empty and **Load as module** off.

To leave a script out, use the separate links from the release instead, one entry per script, with `JF_Base.js` if they need it. To update, replace the link with the one from the newer release.

## Change settings

Add one more entry in the JavaScript Injector with only what you want to change. It works with links and pasted scripts, applies to everyone using the server's web client, and survives updates:

```js
window.nfxSettings = {
  pause: { DELAY_MS: 10000, SHOW: { ratings: false } },
  billboard: { SLIDES: 10 }
};
```

Save it and reload Jellyfin. Leave **Requires authentication** off for this entry, or it can load too late. If you pasted the scripts, put it above them in the list; with links the position doesn't matter.

| Section | Script | Settings |
|---|---|---|
| `pause`, `episodes`, `upnext` | Pause screen, episode panel, next episode card | [PlayerHelpers](PlayerHelpers/README.md) |
| `ping`, `buffer`, `network` | Playback Info rows | [PlayerDiag](PlayerDiag/README.md) |
| `billboard`, `bell` | Home billboard, recently added bell | [UIHelper](UIHelper/README.md) |

- Anything you leave out keeps its default, also inside groups like `SHOW` and `TEXT`. Lists like `TYPES` are replaced whole.
- Every option in the `DEFAULTS` block at the top of a script can be changed, including its texts.
- A misspelled setting or a wrong kind of value is ignored, with a warning in the browser console. With `JF_Base.js` installed, `nfx.check()` also warns about misspelled sections.

If you paste a script, you can edit its `DEFAULTS` block instead, but you'll have to redo that when you update it.

### Example

A fuller entry to copy. Delete what you don't need:

```js
window.nfxSettings = {
  pause: {
    DELAY_MS: 10000,                // wait 10 seconds instead of 5
    PROGRESS_COLOR: '#e50914',      // instead of your theme's color
    SHOW: { ratings: false }        // hide ratings, keep the rest
  },
  episodes: {
    POPOVER: false,                 // full-height drawer
    PANEL_WIDTH: '500px'
  },
  upnext: {
    CARD_WIDTH: '420px',
    TEXT: { upNext: 'Coming up' }   // change one text
  },
  billboard: {
    TYPES: ['Movie'],               // movies only
    SLIDES: 10,
    MIN_RATING: 6.5
  },
  bell: {
    TYPES: ['Movie', 'Episode', 'MusicAlbum'],
    REFRESH_MIN: 30
  },
  ping: { GOOD_MS: 30, OK_MS: 100 },
  buffer: { GOOD_S: 20 },
  network: { LABEL: 'Speed' }
};
```

## JF_Base.js

Listens to Jellyfin's playback reports once and shares what's playing with the scripts that need it: the item, position, tracks and how it's being played. It also finds this browser's own session, so play commands never reach another device. The helpers those scripts have in common live here too.

`PingStat.js`, `MovieBar.js` and `NotiBell.js` work without it.

## Troubleshooting

If a script does nothing, look for `needs the current JF_Base.js` in the browser console. It means the base is missing or out of date.

In the browser console:

- `nfx.check()` shows what every installed script currently sees
- `nfx.debug(true)` turns logging on (reload to catch startup messages)
- `nfx.debug(false)` turns it off

## Tests

```sh
npm install
npm test
```

npm is only used for the tests and for `npm run build`, which makes the minified file in `dist/` (`npm test` runs it too). They run in a simulated page, so check visual changes in a real Jellyfin client too.
