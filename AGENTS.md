# AGENTS.md

Constellate turns a git repository's history into an animated, sonified star chart. It has no runtime dependencies. The browser code is plain ES modules served as they are, with no bundler.

## Commands

- `pnpm install` installs the dev-only tools: TypeScript and the Node types.
- `pnpm dev [history.json]` serves the page with a history file, by default `web/fixtures/demo.json` (900 commits). It prints its URL; when port 4417 is taken it uses the next free port, and you can set `PORT=…` to choose one.
- `web/fixtures/pair.json` is a combined two-repo sky (1,500 commits) for multi-repo work; `pnpm fixture:pair` regenerates it.
- `pnpm fixture:large` writes `.cache/large.json` (14,000 commits and about 11,700 files) for performance work. Serve it with `pnpm dev .cache/large.json`.
- `pnpm check` runs the typecheck (`tsc`, which checks the JSDoc in every `.js` file) and then the tests (`node --test "test/**/*.test.js"`). Run it before every commit.

## Conventions

- Every `.js` file starts with `// @ts-check`, and its types are written as JSDoc. Don't add `.ts` files or a build step.
- Don't add runtime dependencies. Dev dependencies need a reason.
- Put tests in `test/<area>/*.test.js` and use `node:test`. Test pure logic; keep DOM, canvas and audio code thin, around modules you can test.
- Write few comments: one only where the code can't say it.
- Never put author email addresses in the history, the page or the logs.
- The page makes no network requests except to Google Fonts.

## Ownership

| Path | Owner |
| --- | --- |
| `web/core/`, `web/main.js`, `web/index.html`, `web/styles.css`, `src/serve.js`, `scripts/`, `package.json` | coordinator (the contract) |
| `src/extract/`, `bin/constellate.js`, `test/extract/` | extractor |
| `web/sky/`, `test/sky/` | sky |
| `web/sound/`, `test/sound/` | sound |
| `web/timeline/`, `test/timeline/` | timeline |

Change only the files you own. If the contract in `web/core/` or a mount signature has to change, ask the coordinator.
