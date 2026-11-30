// @ts-check
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { extractHistories, extractHistory } from '../../src/extract/index.js';
import { LOG_FORMAT, parseLog } from '../../src/extract/log.js';
import { validateHistory } from '../../web/core/history.js';

process.env.GIT_CONFIG_GLOBAL = devNull;
process.env.GIT_CONFIG_NOSYSTEM = '1';
const gitEnv = { ...process.env };
const cli = fileURLToPath(new URL('../../bin/constellate.js', import.meta.url));
const oldPath = 'legacy/old\tpath" 東京.TXT';
const newPath = 'sky/new\npath é.TXT';
const contents = 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n';
const longSubject = 'Look up (#11) ' + 'x'.repeat(115) + ' (#42)';

/** @param {import('node:test').TestContext} t */
async function makeRepo(t) {
  const dir = await mkdtemp(join(tmpdir(), 'constellate-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const git = (/** @type {string[]} */ args, /** @type {NodeJS.ProcessEnv} */ env = {}) => execFileSync(
    'git', [
      '-C', dir, '-c', `user.name=${env.TEST_NAME ?? 'Alias One'}`,
      '-c', `user.email=${env.TEST_EMAIL ?? 'one@example.test'}`, '-c', 'commit.gpgsign=false', ...args,
    ],
    { env: { ...gitEnv, ...env }, encoding: 'utf8' },
  );
  const put = async (/** @type {string} */ path, /** @type {string | Buffer} */ data) => {
    const absolute = join(dir, path);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, data);
  };
  const commit = (
    /** @type {string} */ subject, /** @type {number} */ day, /** @type {NodeJS.ProcessEnv} */ identity = {},
  ) => {
    const date = `2025-01-0${day}T12:00:00Z`;
    git(['add', '-A']);
    git(['commit', '-q', '--allow-empty', '-m', subject], {
      GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, ...identity,
    });
    return git(['rev-parse', 'HEAD']).trim();
  };
  git(['init', '-q', '-b', 'main']);
  return { dir, git, put, commit };
}

/** @param {import('node:test').TestContext} t */
async function makeHistory(t) {
  const repo = await makeRepo(t);
  const { dir, git, put, commit } = repo;
  await put('.mailmap', 'Nova <nova@example.test> Alias One <one@example.test>\n'
    + 'Nova <nova@example.test> Alias Two <two@example.test>\n');
  await put('icon.bin', Buffer.from([0, 1, 2]));
  await put(oldPath, contents);
  await put('relay.txt', 'ready\n');
  const first = commit('First stars', 1);

  await mkdir(join(dir, 'sky'));
  git(['mv', '--', oldPath, newPath]);
  await put(newPath, contents.replace('eight', 'eight new'));
  await rm(join(dir, 'relay.txt'));
  const rename = commit('Move a star (#7)', 3, { TEST_NAME: 'Alias Two', TEST_EMAIL: 'two@example.test' });

  await put(newPath, contents.replace('eight', 'eight new') + 'nine\n');
  await put('relay.txt', 'back\n');
  const readd = commit(longSubject, 3, { TEST_NAME: 'orbiter@example.test', TEST_EMAIL: 'orbiter@example.test' });
  const empty = commit('Contact one@example.test', 2);

  git(['switch', '-q', '-c', 'side']);
  const side = commit('Merge pull request #88 from side', 4);
  git(['switch', '-q', 'main']);
  git(['merge', '-q', '--no-ff', '-m', 'Actual merge (#99)', 'side'], {
    GIT_AUTHOR_DATE: '2025-01-05T12:00:00Z', GIT_COMMITTER_DATE: '2025-01-05T12:00:00Z',
  });
  return { ...repo, first, rename, readd, empty, side, head: git(['rev-parse', 'HEAD']).trim() };
}

/** @param {number} day */
const seconds = (day) => Date.UTC(2025, 0, day, 12) / 1000;

test('extracts the exact history from a nested directory', async (t) => {
  const { dir, first, rename, readd, empty, side, head } = await makeHistory(t);
  const start = Math.floor(Date.now() / 1000);
  const history = await extractHistory(join(dir, 'sky'));
  const { generatedAt } = history.repo;
  assert.ok(generatedAt >= start && generatedAt <= Math.floor(Date.now() / 1000));
  assert.deepEqual(validateHistory(history), []);
  assert.deepEqual(history, {
    version: 1,
    repo: { name: basename(dir), head, branch: 'main', generatedAt },
    authors: [{ id: 0, name: 'Nova', commits: 4, lines: 14 }, { id: 1, name: 'orbiter', commits: 1, lines: 2 }],
    files: [
      { id: 0, path: '.mailmap', top: '.', dir: '.', ext: '' },
      { id: 1, path: 'icon.bin', top: '.', dir: '.', ext: 'bin' },
      { id: 2, path: oldPath, top: 'legacy', dir: 'legacy', ext: 'txt' },
      { id: 3, path: 'relay.txt', top: '.', dir: '.', ext: 'txt' },
      { id: 4, path: newPath, top: 'sky', dir: 'sky', ext: 'txt' },
    ],
    commits: [
      { sha: first.slice(0, 10), at: seconds(1), author: 0, subject: 'First stars', pr: null, changes: [
        { file: 0, kind: 'A', add: 2, del: 0 },
        { file: 1, kind: 'A', add: 0, del: 0 },
        { file: 2, kind: 'A', add: 8, del: 0 },
        { file: 3, kind: 'A', add: 1, del: 0 },
      ] },
      { sha: empty.slice(0, 10), at: seconds(2), author: 0, subject: 'Contact [email]', pr: null, changes: [] },
      { sha: rename.slice(0, 10), at: seconds(3), author: 0, subject: 'Move a star (#7)', pr: 7, changes: [
        { file: 3, kind: 'D', add: 0, del: 1 },
        { file: 4, kind: 'R', from: 2, add: 1, del: 1 },
      ] },
      { sha: readd.slice(0, 10), at: seconds(3), author: 1, subject: longSubject.slice(0, 119) + '…', pr: 42, changes: [
        { file: 3, kind: 'A', add: 1, del: 0 },
        { file: 4, kind: 'M', add: 1, del: 0 },
      ] },
      { sha: side.slice(0, 10), at: seconds(4), author: 0, subject: 'Merge pull request #88 from side', pr: 88, changes: [] },
    ],
  });
});

test('applies the date and commit limits and excludes either side of a rename', async (t) => {
  const { dir, git, readd, side } = await makeHistory(t);
  const dated = await extractHistory(dir, { since: '2025-01-04T00:00:00Z' });
  assert.deepEqual(dated.commits.map(({ sha }) => sha), [side.slice(0, 10)]);

  git(['switch', '-q', '--detach']);
  const limited = await extractHistory(dir, { maxCommits: 2 });
  assert.equal(limited.repo.branch, 'HEAD');
  assert.deepEqual(limited.commits.map(({ sha }) => sha), [readd.slice(0, 10), side.slice(0, 10)]);
  assert.deepEqual(limited.authors.map(({ name }) => name), ['orbiter', 'Nova']);
  assert.deepEqual(limited.files.map(({ path }) => path), ['relay.txt', newPath]);

  for (const renameSide of ['legacy/', 'sky/']) {
    const filtered = await extractHistory(dir, { maxCommits: 3, exclude: ['relay.txt', renameSide] });
    const expected = renameSide === 'legacy/' ? [readd, side] : [side];
    assert.deepEqual(filtered.commits.map(({ sha }) => sha), expected.map((sha) => sha.slice(0, 10)));
    assert.deepEqual(filtered.files.map(({ path }) => path), renameSide === 'legacy/' ? [newPath] : []);
    assert.deepEqual(validateHistory(filtered), []);
  }
});

test('parses captured Git records split across chunks, including copy and type changes', async (t) => {
  const { git, put, commit, dir } = await makeRepo(t);
  await put('original.txt', contents);
  commit('Original', 1);
  await put('copy\tfile.txt', contents);
  commit('commit', 2);
  await rm(join(dir, 'original.txt'));
  await symlink('copy\tfile.txt', join(dir, 'original.txt'));
  commit('Replace with symlink', 3);
  const stdout = git(['log', '--reverse', '-z', '-M', '-C', '--find-copies-harder', '--raw', '--numstat', `--format=${LOG_FORMAT}`]);
  async function* chunks() {
    for (let index = 0; index < stdout.length; index += 7) yield stdout.slice(index, index + 7);
  }
  const commits = [];
  for await (const entry of parseLog(chunks())) commits.push(entry);
  assert.equal(commits.length, 3);
  assert.equal(commits[1].subject, 'commit');
  assert.deepEqual(commits[1].changes, [
    { status: 'C', path: 'copy\tfile.txt', from: 'original.txt', add: 0, del: 0 },
  ]);
  assert.deepEqual(commits[2].changes, [
    { status: 'T', path: 'original.txt', add: 1, del: 8 },
  ]);
  const history = await extractHistory(dir);
  assert.deepEqual(history.commits[2].changes, [{ kind: 'M', file: 0, add: 1, del: 8 }]);
});

test('CLI writes validated JSON and sends status to stderr', async (t) => {
  const { dir, put, commit } = await makeRepo(t);
  await put('hello.txt', 'hello\n');
  const head = commit('Hello', 1);
  const out = join(dir, '.cache', 'chart.json');
  const result = spawnSync(process.execPath, [cli, dir, '--out', out, '--max-commits', '1'], {
    env: gitEnv, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Charting .*1 commit · 1 person · 1 star/);
  const history = JSON.parse(await readFile(out, 'utf8'));
  assert.equal(history.repo.head, head);
  assert.deepEqual(validateHistory(history), []);
});

test('CLI charts several repositories as one named sky', async (t) => {
  const first = await makeRepo(t);
  const second = await makeRepo(t);
  await first.put('api.txt', 'api\n');
  first.commit('API', 1);
  await second.put('web.txt', 'web\n');
  second.commit('Web', 2, { TEST_NAME: 'alias one' });
  const out = join(first.dir, '.cache', 'pair.json');
  const result = spawnSync(process.execPath, [cli, first.dir, second.dir, '--name', 'Pair', '--out', out], {
    env: gitEnv, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /Charting Pair — 2 commits · 1 person · 2 stars/);
  const history = JSON.parse(await readFile(out, 'utf8'));
  assert.deepEqual(validateHistory(history), []);
  assert.deepEqual(history.commits.map((/** @type {{ repo: number }} */ c) => c.repo), [0, 1]);
  assert.equal(history.repos.length, 2);
});

test('groups resolved emails and prefers capitalization, commit count and first appearance', async (t) => {
  const { dir, put, commit } = await makeRepo(t);
  await put('.mailmap', '<shared@example.test> <alias@example.test>\n');
  const identities = [
    ['quiet@example.test', 'alias@example.test'],
    ['Beacon', 'shared@example.test'],
    ['Star', 'SHARED@example.test'],
    ['Comet', 'shared@example.test'],
    ['quiet@example.test', 'alias@example.test'],
    ['Comet', 'shared@example.test'],
    ['Star', 'shared@example.test'],
    ['quiet@example.test', 'alias@example.test'],
    ['Else', 'else@example.test'],
  ];
  for (const [index, [name, email]] of identities.entries()) {
    commit('Chart a star', index + 1, { TEST_NAME: name, TEST_EMAIL: email });
  }
  const history = await extractHistory(dir);
  assert.equal(JSON.stringify(history).includes('@'), false);
  assert.deepEqual(history.authors, [
    { id: 0, name: 'Star', commits: 8, lines: 1 },
    { id: 1, name: 'Else', commits: 1, lines: 0 },
  ]);
  assert.deepEqual(validateHistory(history), []);
});

test('CLI gives a transitive identity the same display name across repositories', async (t) => {
  const left = await makeRepo(t);
  const right = await makeRepo(t);
  left.commit('Start left', 1, { TEST_NAME: 'Pine', TEST_EMAIL: 'orbit@example.test' });
  right.commit('Start right', 2, { TEST_NAME: 'mica', TEST_EMAIL: 'ORBIT@example.test' });
  right.commit('Add another alias', 3, { TEST_NAME: 'Tern', TEST_EMAIL: 'linked@example.test' });
  right.commit('Connect an alias', 3, { TEST_NAME: 'mica', TEST_EMAIL: 'linked@example.test' });
  left.commit('Use preferred spelling', 4, { TEST_NAME: 'Mica', TEST_EMAIL: 'personal@example.test' });
  left.commit('Use preferred spelling again', 5, { TEST_NAME: 'Mica', TEST_EMAIL: 'personal@example.test' });
  left.commit('Someone else', 6, { TEST_NAME: 'Fern', TEST_EMAIL: 'fern@example.test' });

  const dirs = [left.dir, right.dir];
  const histories = await extractHistories(dirs);
  assert.deepEqual(histories.map(({ authors }) => authors.map(({ name }) => name)), [['Mica', 'Fern'], ['Mica']]);

  const out = join(left.dir, '.cache', 'pair.json');
  const result = spawnSync(process.execPath, [cli, ...dirs, '--out', out], { env: gitEnv, encoding: 'utf8' });
  assert.equal(result.stdout.includes('@') || result.stderr.includes('@'), false);
  assert.equal(result.status, 0, result.stderr);
  const json = await readFile(out, 'utf8');
  assert.equal(json.includes('@'), false);
  const history = JSON.parse(json);
  assert.deepEqual(history.authors, [
    { id: 0, name: 'Mica', commits: 6, lines: 0 },
    { id: 1, name: 'Fern', commits: 1, lines: 0 },
  ]);
  assert.deepEqual(validateHistory(history), []);
});

test('CLI --alias joins names with different emails under the given display name', async (t) => {
  const repo = await makeRepo(t);
  repo.commit('Short name', 1, { TEST_NAME: 'Chet', TEST_EMAIL: 'work@example.test' });
  repo.commit('Full name', 2, { TEST_NAME: 'Chet Singh', TEST_EMAIL: 'home@example.test' });
  repo.commit('Short again', 3, { TEST_NAME: 'Chet', TEST_EMAIL: 'work@example.test' });
  repo.commit('Someone else', 4, { TEST_NAME: 'Fern', TEST_EMAIL: 'fern@example.test' });
  const out = join(repo.dir, '.cache', 'alias.json');
  const result = spawnSync(process.execPath, [cli, repo.dir, '--alias', ' chet = Chet Singh ', '--out', out], { env: gitEnv, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const history = JSON.parse(await readFile(out, 'utf8'));
  assert.deepEqual(history.authors.map((/** @type {{ name: string, commits: number }} */ a) => [a.name, a.commits]), [['Chet Singh', 3], ['Fern', 1]]);
  const bad = spawnSync(process.execPath, [cli, repo.dir, '--alias', 'Chet', '--out', out], { env: gitEnv, encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /--alias expects/);
});

test('CLI reports an empty repository, a non-repository and a missing Git executable', async (t) => {
  const { dir } = await makeRepo(t);
  const other = await mkdtemp(join(tmpdir(), 'constellate-not-a-repo-'));
  t.after(() => rm(other, { recursive: true, force: true }));
  /** @type {[string, string | undefined, RegExp][]} */
  const cases = [
    [dir, gitEnv.PATH, /no commits yet/],
    [other, gitEnv.PATH, /inside a Git work tree/],
    [dir, other, /Git is not installed/],
  ];
  for (const [repo, path, message] of cases) {
    const result = spawnSync(process.execPath, [cli, repo], { env: { ...gitEnv, PATH: path }, encoding: 'utf8' });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, message);
    assert.equal(result.stderr.trimEnd().split('\n').length, 1);
  }
});
