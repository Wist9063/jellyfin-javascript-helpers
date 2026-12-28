# PlayerDiag

Extra rows for Jellyfin's **Playback Info** panel (player settings > Playback Info). Each script adds one row, and they line up as Ping, Buffer, Network when installed together.

See the [main README](../README.md) for how to install them. Buffer and Network **need `JF_Base.js`**. Ping works without it.

| Script | Example | What it shows |
|---|---|---|
| `PingStat.js` | `Ping 23 ms (avg 25 ms)` | Round trip to the server, only measured while the panel is open |
| `BufferStat.js` | `Buffer 24 s ahead (1 stall)` | How much video is loaded ahead, and how often playback had to stop and wait |
| `NetStat.js` | `Network 18.4 Mbps (2.9x the stream)` | How fast video downloads compared to what the stream needs |

Green is good, yellow is getting tight, red means trouble.

## Settings

Put these in the `ping`, `buffer` or `network` section of [`window.nfxSettings`](../README.md#change-settings).

| Script | Setting | Default | Meaning |
|---|---|---|---|
| Ping | `PING_EVERY_MS` | 2000 | Time between pings (at least 250) |
| Ping | `TIMEOUT_MS` | 5000 | Slower than this shows "no response" |
| Ping | `SAMPLES` | 10 | Pings in the average |
| Ping | `GOOD_MS` / `OK_MS` | 50 / 150 | Green up to / yellow up to |
| Ping | `AFTER_ROW` | `null` | Put the row under a specific row instead, e.g. `'player'` or `/^player:?$/i` |
| Buffer | `GOOD_S` / `OK_S` | 10 / 4 | Green from / yellow from, in seconds |
| Network | `SAMPLES` | 8 | Video chunks in the average |
| Network | `MIN_BYTES` | 200000 | Ignore smaller downloads |
| Network | `GOOD_RATIO` / `OK_RATIO` | 2 / 1.2 | Green from / yellow from, times the stream's bitrate |
| Buffer, Network | `UPDATE_MS` | 1000 | How often the row refreshes |
| All | `AT_TOP` | `true` | Right under the section title, or at the end of the section |

## Good to know

- Network can't always measure direct play, and says so when it can't.
- The rows find their section by its English title. In other languages they go to the bottom of the panel. Network may then not show the comparison with the stream while transcoding.
