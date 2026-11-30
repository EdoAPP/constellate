// @ts-check
// pnpm dev [history.json] — serves the page with a history file (default: the demo fixture).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { serve } from '../src/serve.js';

const file = process.argv[2] ?? fileURLToPath(new URL('../web/fixtures/demo.json', import.meta.url));
const port = Number(process.env.PORT ?? 4417);
const { url } = await serve({ historyJson: await readFile(file, 'utf8'), port });
console.log(`✦ constellate dev — ${file}\n  ${url}`);
