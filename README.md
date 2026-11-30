# ✦ Constellate

Your git history, charted as a night sky, with music.

Point it at a repository and watch the whole history replay in about two and a half minutes. Each file is a star. Each directory is a constellation on an old-fashioned star chart. Each commit is a comet flying from its author to the stars it touched, and the stars ring as it lands. At the end, press **P** to save a print of the sky as a postcard.

```sh
pnpm install
pnpm dev                                  # the demo sky, from a made-up repo
node bin/constellate.js ~/code/some-repo  # your own sky
```

Chart several repos side by side as one sky, one hemisphere each, with comets crossing between them when someone works in both:

```sh
node bin/constellate.js ~/code/api ~/code/web --name "Our sky"
```

Options: `--out sky.json` writes the history and exits. `--since 2025-01-01`, `--max-commits 2000` and `--exclude vendor/` (which you can repeat) narrow the history. `--alias "Jo=Jo Smith"` (which you can repeat) treats two author names as one person, for people who committed from different emails; authors sharing an email are already folded. `--port` and `--no-open` control the server.

## Keys

| Key | Action |
| --- | --- |
| Space | Play / pause |
| ← → | Step one commit (hold Shift to jump 30 days) |
| ↑ ↓ or + − | Speed up or slow down |
| Home / End | Jump to the start or the end |
| M | Mute or unmute |
| P | Save a postcard (a 3000×2000 PNG) |
| F | Full screen |
| ? | Show all shortcuts |

## How it works

- `bin/constellate.js` reads `git log` into one JSON history (no emails), serves `web/` and opens your browser.
- `web/core/` holds the contract that every other part depends on:
  - `history.js`: the shape of the history data.
  - `combine.js`: how several repos become one sky.
  - `sky-map.js`: which directory sits where on the sky.
  - `player.js`: the playback clock.
- `web/sky/` draws the sky, `web/sound/` makes the music (all synthesized; open `/sound/lab.html` to render it offline) and `web/timeline/` holds the controls.

Nothing leaves your machine. The page loads nothing from the network except Google Fonts.
