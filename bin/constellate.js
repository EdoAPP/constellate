#!/usr/bin/env node
// @ts-check
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { extractHistories } from '../src/extract/index.js';
import { serve } from '../src/serve.js';
import { combineHistories } from '../web/core/combine.js';
import { validateHistory } from '../web/core/history.js';

const HELP = `Usage: constellate [repo...] [options]

Chart a Git repository's history. The default repo is the current directory.
Pass several repos to chart them side by side as one sky, one hemisphere each.

  --name <name>       Name the sky (default: the repo names joined with " & ")
  --alias <a=b>       Chart author name a as the same person as b, shown as b (repeatable)
  --out <file>        Write history JSON and exit
  --since <date>      Include commits since a Git date or time
  --max-commits <n>   Keep only the newest n commits of each repo
  --exclude <prefix>  Skip paths with this repo-relative prefix (repeatable)
  --port <n>          Set the starting port (default 4417)
  --no-open           Serve without opening the browser
  --help              Show this help
`;

/** @param {string | undefined} value @param {string} flag @param {number} [max] */
function readNumber(value, flag, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number > max) {
    throw new Error(`${flag} expects a whole number from 0 to ${max}.`);
  }
  return number;
}

/** @param {string} value @returns {[string, string]} */
function readAlias(value) {
  const at = value.indexOf('=');
  const from = value.slice(0, at).trim();
  const to = value.slice(at + 1).trim();
  if (at === -1 || !from || !to) throw new Error('--alias expects "name=display name".');
  return [from, to];
}

/** @param {string} url */
function openBrowser(url) {
  const windows = process.platform === 'win32';
  const command = windows ? 'cmd.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = windows ? ['/c', 'start', '', url] : [url];
  const child = spawn(command, args, { detached: true, stdio: 'ignore' });
  const failed = () => console.error('Could not open the browser automatically. Open the URL above to see the chart.');
  child.once('error', failed);
  child.once('exit', (code) => { if (code) failed(); });
  child.unref();
}

/** @param {import('../web/core/history.js').RepoHistory} history */
function printChart(history) {
  const { repo, commits, authors, files } = history;
  const count = new Intl.NumberFormat('en-US');
  const describe = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many = one + 's') =>
    `${count.format(n)} ${n === 1 ? one : many}`;
  const month = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const first = commits[0];
  const last = commits.at(-1);
  const dates = first && last
    ? `${month.format(first.at * 1000)} → ${month.format(last.at * 1000)}`
    : 'no commits in range';
  const stars = '     .  *\n  *--+\n      \\ *';
  console.error(process.stderr.isTTY && process.env.NO_COLOR === undefined ? `\x1b[33m${stars}\x1b[0m` : stars);
  console.error(`Charting ${repo.name} — ${describe(commits.length, 'commit')} · ${describe(authors.length, 'person', 'people')} · ${describe(files.length, 'star')} · ${dates}`);
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      name: { type: 'string' },
      out: { type: 'string' },
      since: { type: 'string' },
      'max-commits': { type: 'string' },
      exclude: { type: 'string', multiple: true },
      port: { type: 'string' },
      'no-open': { type: 'boolean' },
      alias: { type: 'string', multiple: true },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.error(HELP.trimEnd());
    return;
  }
  const maxCommits = readNumber(values['max-commits'], '--max-commits');
  const port = readNumber(values.port, '--port', 65535);
  const dirs = positionals.length ? positionals : ['.'];
  const histories = await extractHistories(dirs, {
    since: values.since, maxCommits, exclude: values.exclude, aliases: (values.alias ?? []).map(readAlias),
  });
  const history = combineHistories(histories, { name: values.name });
  const problems = validateHistory(history);
  if (problems.length) throw new Error(`The chart contains invalid history. ${problems[0]}`);
  const historyJson = JSON.stringify(history);
  printChart(history);

  if (values.out !== undefined) {
    await mkdir(dirname(values.out), { recursive: true });
    await writeFile(values.out, historyJson);
    console.error(`  Saved ${values.out}`);
    return;
  }
  const server = await serve({ historyJson, port });
  process.once('SIGINT', () => { void server.close(); });
  console.error(`  ${server.url}`);
  if (!values['no-open']) openBrowser(server.url);
}

try {
  await main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`constellate: ${message.replace(/[\r\n]+/g, ' ')}`);
  process.exitCode = 1;
}
