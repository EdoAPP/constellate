// @ts-check
// Generates a plausible, deterministic history for a fictional repo, so every piece can build without the extractor.
//   node scripts/make-fixture.js --commits 900 --seed 7 --out web/fixtures/demo.json
//   node scripts/make-fixture.js --commits 9000 --seed 11 --out .cache/large.json   (perf testing)
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { describePath, validateHistory } from '../web/core/history.js';
import { rng } from '../web/core/random.js';

/** @typedef {import('../web/core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../web/core/history.js').Commit} Commit */
/** @typedef {import('../web/core/history.js').Change} Change */

const { values } = parseArgs({
  options: {
    commits: { type: 'string', default: '900' },
    seed: { type: 'string', default: '7' },
    name: { type: 'string', default: 'aurora' },
    out: { type: 'string', default: 'web/fixtures/demo.json' },
  },
});

const TOTAL = Number(values.commits);
const random = rng(Number(values.seed));
const DAY = 86400;
const START = Date.UTC(2024, 0, 8, 9) / 1000;
const SPAN_DAYS = 640;

/** @template T @param {T[]} list */
const pick = (list) => list[Math.floor(random() * list.length)];
/** @param {number} min @param {number} max */
const between = (min, max) => Math.floor(min + random() * (max - min + 1));
/** @param {number} p */
const chance = (p) => random() < p;

const AUTHORS = [
  { name: 'Wren Calloway', joins: 0, leaves: 1, weight: 5, focus: ['apps/api', 'libs/core'] },
  { name: 'Ilse Marten', joins: 0, leaves: 0.72, weight: 4, focus: ['apps/web', 'libs/ui'] },
  { name: 'Teodor Vance', joins: 0.08, leaves: 1, weight: 3, focus: ['apps/worker', 'libs/core'] },
  { name: 'Nia Okafor', joins: 0.22, leaves: 1, weight: 4, focus: ['apps/web', 'docs'] },
  { name: 'Rafe Lindqvist', joins: 0.38, leaves: 1, weight: 2, focus: ['infra', '.github', 'scripts'] },
  { name: 'Mireille Sato', joins: 0.52, leaves: 1, weight: 3, focus: ['apps/api', 'apps/worker'] },
  { name: 'Juniper Hale', joins: 0.74, leaves: 1, weight: 2, focus: ['libs/ui', 'apps/web'] },
];

/** @type {Record<string, { from: number, subdirs: string[], exts: string[] }>} */
const MODULES = {
  'apps/api': { from: 0, subdirs: ['src/routes', 'src/services', 'src/models', 'src/middleware', 'test'], exts: ['ts'] },
  'libs/core': { from: 0, subdirs: ['src/ledger', 'src/money', 'src/time', 'test'], exts: ['ts'] },
  docs: { from: 0, subdirs: ['', 'guides', 'adr'], exts: ['md'] },
  '.github': { from: 0.04, subdirs: ['workflows'], exts: ['yml'] },
  'apps/web': { from: 0.1, subdirs: ['src/components', 'src/pages', 'src/hooks', 'src/styles', 'public'], exts: ['tsx', 'tsx', 'ts', 'css', 'svg'] },
  scripts: { from: 0.2, subdirs: [''], exts: ['sh', 'js'] },
  'libs/ui': { from: 0.3, subdirs: ['src/buttons', 'src/forms', 'src/tables', 'stories'], exts: ['tsx', 'css', 'mdx'] },
  'apps/worker': { from: 0.45, subdirs: ['src/jobs', 'src/queues', 'test'], exts: ['ts'] },
  infra: { from: 0.5, subdirs: ['terraform', 'helm/templates'], exts: ['tf', 'yaml'] },
};

const WORDS = ['invoice', 'ledger', 'account', 'balance', 'report', 'user', 'session', 'journal', 'payment', 'vendor', 'budget', 'forecast', 'period', 'close', 'export', 'import', 'search', 'filter', 'chart', 'table', 'modal', 'toast', 'cache', 'queue', 'retry', 'token', 'auth', 'audit', 'schedule', 'currency', 'rate', 'tax', 'entry', 'summary', 'dashboard', 'settings', 'profile', 'team', 'notify', 'webhook'];
const VERBS = { feat: ['add', 'introduce', 'support', 'build'], fix: ['fix', 'handle', 'guard', 'correct'], refactor: ['extract', 'simplify', 'rename', 'split'], chore: ['bump', 'tidy', 'update'], docs: ['document', 'explain', 'describe'], test: ['cover', 'test'], perf: ['speed up', 'cache', 'batch'] };
const TAILS = ['for multi-currency entities', 'when the period is closed', 'on the summary page', 'in nightly jobs', 'behind a flag', 'for large accounts', 'without blocking the UI', '', '', ''];
const ROOT_FILES = ['README.md', 'package.json', 'pnpm-lock.yaml', 'tsconfig.json', '.gitignore', 'LICENSE'];

// Spread commits over days: weekdays busy, weekends quiet, a crunch before each launch, a winter lull.
const dayWeights = Array.from({ length: SPAN_DAYS }, (_, day) => {
  const date = new Date((START + day * DAY) * 1000);
  const weekday = date.getUTCDay();
  let w = weekday === 0 ? 0.08 : weekday === 6 ? 0.12 : 1;
  if ((day > 150 && day < 175) || (day > 420 && day < 450)) w *= 2.6;
  const month = date.getUTCMonth();
  const dom = date.getUTCDate();
  if ((month === 11 && dom > 20) || (month === 0 && dom < 3)) w *= 0.15;
  return w * (0.6 + 0.8 * (day / SPAN_DAYS));
});
const cumulative = dayWeights.map(((sum) => (w) => (sum += w))(0));
const totalWeight = cumulative[cumulative.length - 1];
const times = Array.from({ length: TOTAL }, () => {
  const target = random() * totalWeight;
  const day = cumulative.findIndex((c) => c >= target);
  const hour = 9 + Math.min(10, Math.max(0, (random() + random() + random()) * 3.4));
  return Math.round(START + day * DAY + (hour - 9) * 3600);
}).sort((a, b) => a - b);

/** @type {Map<string, number>} */
const fileIds = new Map();
/** @type {import('../web/core/history.js').FileNode[]} */
const files = [];
/** @type {Map<string, Set<string>>} module → alive paths */
const alive = new Map(Object.keys(MODULES).map((m) => [m, new Set()]));
/** @type {Map<string, number>} path → current line count */
const lines = new Map();
/** @type {Commit[]} */
const commits = [];
let nextPr = 1;

/** @param {string} p */
function fileId(p) {
  let id = fileIds.get(p);
  if (id === undefined) {
    id = files.length;
    fileIds.set(p, id);
    files.push({ id, path: p, ...describePath(p) });
  }
  return id;
}

/** @param {string} module */
function newPath(module) {
  const spec = MODULES[module];
  for (;;) {
    const dir = pick(spec.subdirs);
    const ext = pick(spec.exts);
    const stem = chance(0.5) ? `${pick(WORDS)}-${pick(WORDS)}` : pick(WORDS);
    const name = ext === 'tsx' ? stem.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase()) : stem;
    const p = [module, dir, `${name}.${ext}`].filter(Boolean).join('/');
    if (!lines.has(p)) return p;
  }
}

/** @param {string} module */
function moduleOf(module) {
  return module.slice(module.lastIndexOf('/') + 1).replace(/^\./, '');
}

for (const [i, at] of times.entries()) {
  const progress = (at - START) / (SPAN_DAYS * DAY);
  const crew = AUTHORS.map((a, id) => ({ ...a, id })).filter((a) => a.joins <= progress && progress <= a.leaves);
  const author = weightedPick(crew, (a) => a.weight);
  const active = Object.keys(MODULES).filter((m) => MODULES[m].from <= progress);
  const focus = author.focus.filter((m) => active.includes(m));
  const module = focus.length && chance(0.75) ? pick(focus) : pick(active);
  /** @type {Map<string, Change>} */
  const changes = new Map();
  /** @type {keyof typeof VERBS} */
  let type = pick(['feat', 'feat', 'fix', 'fix', 'refactor', 'chore', 'test', 'perf']);

  const touch = (/** @type {string} */ p, /** @type {Change['kind']} */ kind, /** @type {number} */ add, /** @type {number} */ del, /** @type {string} */ from = '') => {
    if (changes.has(p) || (from && changes.has(from))) return false;
    /** @type {Change} */
    const change = { file: fileId(p), kind, add, del };
    if (kind === 'R') change.from = fileId(from);
    changes.set(p, change);
    return true;
  };

  if (i === 0) {
    type = 'chore';
    for (const p of ROOT_FILES) {
      touch(p, 'A', between(10, 120), 0);
      lines.set(p, 60);
    }
  } else if (chance(0.015) && i > 20) {
    type = 'refactor';
    const pool = [...alive.values()].flatMap((set) => [...set]);
    for (let n = between(30, 80); n > 0 && pool.length; n--) {
      const p = pool.splice(Math.floor(random() * pool.length), 1)[0];
      touch(p, 'M', between(2, 40), between(2, 40));
    }
  } else {
    const createRate = 0.5 - 0.35 * progress;
    const set = /** @type {Set<string>} */ (alive.get(module));
    const count = Math.min(12, 1 + Math.floor(-Math.log(1 - random()) * 2.2));
    for (let n = 0; n < count; n++) {
      if (set.size < 3 || chance(createRate)) {
        const p = newPath(module);
        const size = between(20, 300);
        if (touch(p, 'A', size, 0)) {
          lines.set(p, size);
          set.add(p);
        }
      } else {
        const p = pick([...set]);
        const add = between(1, 80);
        const del = Math.min(/** @type {number} */ (lines.get(p)), between(0, 60));
        if (touch(p, 'M', add, del)) lines.set(p, /** @type {number} */ (lines.get(p)) + add - del);
      }
    }
    if (set.size > 8 && chance(0.03)) {
      const p = pick([...set]);
      if (touch(p, 'D', 0, /** @type {number} */ (lines.get(p)))) {
        set.delete(p);
        lines.delete(p);
      }
    }
    if (set.size > 8 && chance(0.02)) {
      const from = pick([...set]);
      const to = newPath(module);
      if (touch(to, 'R', between(0, 6), between(0, 6), from)) {
        set.delete(from);
        set.add(to);
        lines.set(to, /** @type {number} */ (lines.get(from)));
        lines.delete(from);
        type = 'refactor';
      }
    }
    if (chance(0.08)) {
      type = 'chore';
      touch('package.json', 'M', between(1, 4), between(1, 4));
      touch('pnpm-lock.yaml', 'M', between(40, 900), between(30, 800));
    }
  }

  const verb = pick(VERBS[type]);
  const subject = i === 0 ? 'chore: initial commit' : `${type}(${moduleOf(module)}): ${verb} ${pick(WORDS)} ${pick(WORDS)} ${pick(TAILS)}`.trim();
  const pr = i > 0 && chance(0.88) ? nextPr++ : null;
  commits.push({
    sha: Array.from({ length: 10 }, () => Math.floor(random() * 16).toString(16)).join(''),
    at,
    author: author.id,
    subject: (pr ? `${subject} (#${pr})` : subject).slice(0, 120),
    pr,
    changes: [...changes.values()],
  });
}

/** @type {RepoHistory} */
const history = {
  version: 1,
  repo: { name: values.name, head: 'f'.repeat(40), branch: 'main', generatedAt: times[times.length - 1] + DAY },
  authors: AUTHORS.map((a, id) => {
    const own = commits.filter((c) => c.author === id);
    return { id, name: a.name, commits: own.length, lines: own.reduce((sum, c) => sum + c.changes.reduce((s, ch) => s + ch.add + ch.del, 0), 0) };
  }),
  files,
  commits,
};

const problems = validateHistory(history);
if (problems.length) throw new Error(`fixture is invalid:\n${problems.join('\n')}`);
await mkdir(path.dirname(values.out), { recursive: true });
await writeFile(values.out, `${JSON.stringify(history)}\n`);
console.log(`wrote ${values.out}: ${commits.length} commits, ${files.length} files, ${history.authors.length} authors`);

/**
 * @template T
 * @param {T[]} items
 * @param {(item: T) => number} weightOf
 */
function weightedPick(items, weightOf) {
  const total = items.reduce((sum, item) => sum + weightOf(item), 0);
  let r = random() * total;
  for (const item of items) {
    r -= weightOf(item);
    if (r < 0) return item;
  }
  return items[items.length - 1];
}
