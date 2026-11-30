# ✦ Constellate

Your git history, charted as a night sky, with music.

Point it at a repository and watch the whole history replay in about two and a half minutes. Each file is a star. Each directory is a constellation on an old-fashioned star chart. Each commit is a comet flying from its author to the stars it touched, and the stars ring as it lands. At the end, press **P** to save a print of the sky as a postcard.

```sh
pnpm install
pnpm dev                                  # the demo sky, from a made-up repo
node bin/constellate.js ~/code/some-repo  # your own sky
```

## How it works

- `bin/constellate.js` reads `git log` into one JSON history (no emails), serves `web/` and opens your browser.
- `web/core/` holds the contract that every other part depends on:
  - `history.js`: the shape of the history data.
  - `sky-map.js`: which directory sits where on the sky.
  - `player.js`: the playback clock.
- `web/sky/` draws the sky, `web/sound/` makes the music and `web/timeline/` holds the controls.

Nothing leaves your machine. The page loads nothing from the network except Google Fonts.
