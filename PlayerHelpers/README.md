# PlayerHelpers

Netflix-style additions to the video player. See the [main README](../README.md) for how to install them. All three **need `JF_Base.js`**.

To change a setting, put it in the script's section of [`window.nfxSettings`](../README.md#change-settings).

## Pause_Screen.js

Settings section: `pause`

Shows the title, description, ratings, time left and tracks after the video has been paused and idle for 5 seconds. Moving the mouse, pressing a key, touching or scrolling hides it. A mouse click resumes. It stays away while a menu or the episode panel is open.

| Setting | Default | Meaning |
|---|---|---|
| `DELAY_MS` | 5000 | Idle time before it appears |
| `MOVE_THRESHOLD_PX` | 10 | Ignore smaller mouse movements |
| `MAX_GENRES` | 3 | Genres listed |
| `PROGRESS_COLOR` | `null` | `null` matches your theme, or use e.g. `'#e50914'` |
| `SHOW` | all on | Turn the tagline, ratings, genres, progress or tracks on or off |

## Episode_Panel.js

Settings section: `episodes`

Adds an **Episodes** button to the player controls, for shows only. It opens a list with a season picker, thumbnails, runtimes, descriptions and progress. Choosing an episode plays it from where you left off. You can also mark episodes watched or unwatched.

| Setting | Default | Meaning |
|---|---|---|
| `POPOVER` | `true` | `true` pops out of the button, `false` is a full-height drawer |
| `PANEL_WIDTH` / `THUMB_WIDTH` | `420px` / `120px` | Sizes |
| `ACCENT` | `null` | `null` matches your theme |
| `SHOW` | all on | Turn seasons, runtime, description or progress on or off |
| `BUTTON_ANCHORS` | subtitles first | The button goes before the first of these controls that exists |
| `RETRY_MS` | 3000 | Wait before asking the server again after a failed load |

## Upnext_Card.js

Settings section: `upnext`

Restyles Jellyfin's own "up next" popup as a card in the bottom-right corner, with a thumbnail, a description and a button that fills as the countdown runs. Jellyfin still handles the timing and autoplay. The card moves up when the player controls or a skip button are in the way.

| Setting | Default | Meaning |
|---|---|---|
| `POS_RIGHT` / `POS_BOTTOM` | `3vw` / `4vh` | Distance from the corner (px, vw or vh) |
| `CARD_WIDTH` | `360px` | Card width |
| `GAP_PX` | 12 | Space above whatever it moves up for |
| `RETRY_MS` | 10000 | Wait before looking up the next episode again after a failure |
| `LIFT_OVER` | controls, skip buttons | What it moves up for |
