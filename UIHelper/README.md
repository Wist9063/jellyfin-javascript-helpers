# UIHelper

Additions to Jellyfin's own pages, made for Jellyfin 12. See the [main README](../README.md) for how to install them. Neither needs `JF_Base.js`.

To change a setting, put it in the script's section of [`window.nfxSettings`](../README.md#change-settings).

## MovieBar.js

Settings section: `billboard`

A full-width billboard at the top of Home. It rotates through unwatched movies and shows from your library, with **Play** and **More Info** buttons. Play resumes where you left off, or goes to a show's next episode.

It appears right away by showing titles picked on your last visit, then checks them with the server.

| Setting | Default | Meaning |
|---|---|---|
| `TYPES` | `Movie`, `Series` | What can be featured |
| `SLIDES` | 6 | Titles to rotate through (1 = no rotation) |
| `SECONDS` | 10 | Time on each title (0 = no rotation) |
| `UNWATCHED_ONLY` | `true` | Skip what you've finished |
| `MIN_RATING` | 0 | Only titles rated at least this (0 = any) |
| `PREFER_LOGOS` | `true` | Pick titles with a logo image first |
| `RESHUFFLE_MIN` | 30 | Minutes to keep the same titles |

- Changes to what gets picked, such as `TYPES` or `MIN_RATING`, can take until the second visit to show, because Home starts with the titles saved last time.
- Turn off the Media Bar plugin if you have it, or you'll get two bars.
- With Data Saver on, it shows one title and loads nothing ahead.
- The next titles, with their descriptions and progress, are saved in the browser for each user and stay there after signing out.
- A title blocked since your last visit can appear briefly, until the server answers.

## NotiBell.js

Settings section: `bell`

A bell in the header that counts what's been added since you last looked. The list shows the newest movies and shows, with episodes grouped per show. Closing it marks everything listed as seen.

| Setting | Default | Meaning |
|---|---|---|
| `TYPES` | `Movie`, `Episode` | Add `MusicAlbum` or `Audio` to include music |
| `FETCH_LIMIT` | 200 | Newest items to look at. Adding more than this at once hides older items |
| `SHOW_LIMIT` | 15 | Rows in the list. New items always show, even past this |
| `REFRESH_MIN` | 10 | Minutes between checks (0 = only when opened or reloaded). Hidden tabs wait until you come back |
| `FIRST_RUN_DAYS` | 2 | On first use, count this many days back as new |
