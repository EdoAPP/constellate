// @ts-check
// node scripts/combine.js a.json b.json [...] [--name <sky name>] --out <file>
// Combines single-repository histories into one combined sky, e.g. to build fixtures.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { combineHistories } from '../web/core/combine.js';
import { validateHistory } from '../web/core/history.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { name: { type: 'string' }, out: { type: 'string' } },
});
if (positionals.length < 2 || !values.out) throw new Error('usage: combine.js a.json b.json [...] [--name <name>] --out <file>');
const histories = await Promise.all(positionals.map(async (file) => JSON.parse(await readFile(file, 'utf8'))));
const sky = combineHistories(histories, { name: values.name });
const problems = validateHistory(sky);
if (problems.length) throw new Error(`combined history is invalid:\n${problems.join('\n')}`);
await mkdir(path.dirname(values.out), { recursive: true });
await writeFile(values.out, `${JSON.stringify(sky)}\n`);
console.log(`wrote ${values.out}: ${sky.repos?.length ?? 1} repos, ${sky.commits.length} commits, ${sky.files.length} files, ${sky.authors.length} authors`);
