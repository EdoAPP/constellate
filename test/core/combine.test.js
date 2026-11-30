// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combineHistories } from '../../web/core/combine.js';
import { describePath, validateHistory } from '../../web/core/history.js';
import { chartSky, panOf } from '../../web/core/sky-map.js';

/** @typedef {import('../../web/core/history.js').RepoHistory} RepoHistory */

/**
 * @param {string} name
 * @param {string[]} authors
 * @param {string[]} paths
 * @param {[number, number, number[]][]} commits  [at, author, file ids touched]
 * @returns {RepoHistory}
 */
function single(name, authors, paths, commits) {
  return {
    version: 1,
    repo: { name, head: `${name}-head`, branch: 'main', generatedAt: 100 },
    authors: authors.map((n, id) => ({ id, name: n, commits: 0, lines: 0 })),
    files: paths.map((path, id) => ({ id, path, ...describePath(path) })),
    commits: commits.map(([at, author, touched], i) => ({
      sha: `${name.length}${i}`.padEnd(10, 'a'),
      at,
      author,
      subject: `${name} ${i}`,
      pr: null,
      changes: touched.map((file) => ({ file, kind: /** @type {const} */ ('M'), add: 1, del: 1 })),
    })),
  };
}

const api = single('api', ['Ada', 'Bo'], ['README.md', 'src/a.ts', 'src/b.ts'], [[10, 0, [0]], [30, 1, [1, 2]]]);
const web = single('web', ['bo ', 'Cy'], ['index.html', 'src/App.tsx'], [[20, 0, [1]], [30, 1, [0]]]);

test('interleaves commits by time, prefixes paths and folds authors by name', () => {
  const sky = combineHistories([api, web]);
  assert.deepEqual(validateHistory(sky), []);
  assert.equal(sky.repo.name, 'api & web');
  assert.deepEqual(sky.repos?.map((r) => r.name), ['api', 'web']);
  assert.deepEqual(sky.files.map((f) => [f.path, f.top, f.repo]), [
    ['api/README.md', 'api', 0], ['api/src/a.ts', 'api', 0], ['api/src/b.ts', 'api', 0],
    ['web/index.html', 'web', 1], ['web/src/App.tsx', 'web', 1],
  ]);
  assert.deepEqual(sky.commits.map((c) => [c.subject, c.repo, c.changes.map((ch) => ch.file)]), [
    ['api 0', 0, [0]], ['web 0', 1, [4]], ['api 1', 0, [1, 2]], ['web 1', 1, [3]],
  ]);
  assert.deepEqual(sky.authors.map((a) => [a.name, a.commits, a.lines]), [['Ada', 1, 2], ['Bo', 2, 6], ['Cy', 1, 2]]);
});

test('shows a folded author under a capitalised spelling, then the busiest one', () => {
  const lower = single('lower', ['csaba kiss', 'edo'], ['a.ts'], [[1, 0, [0]], [2, 0, [0]], [3, 1, [0]], [4, 1, [0]]]);
  const upper = single('upper', ['Csaba Kiss', 'EDO', 'Edo'], ['b.ts'], [[5, 0, [0]], [6, 1, [0]], [7, 2, [0]], [8, 2, [0]]]);
  assert.deepEqual(combineHistories([lower, upper]).authors.map((a) => [a.name, a.commits]), [['Csaba Kiss', 3], ['Edo', 5]]);
});

test('keeps one history as it is and makes clashing names unique', () => {
  assert.equal(combineHistories([api]), api);
  assert.equal(combineHistories([api], { name: 'Backend' }).repo.name, 'Backend');
  const twins = combineHistories([api, api], { name: 'Twins' });
  assert.deepEqual(twins.repos?.map((r) => r.name), ['api', 'api-2']);
  assert.equal(twins.repo.name, 'Twins');
  assert.deepEqual(validateHistory(twins), []);
});

test('validateHistory catches a change that crosses repositories', () => {
  const sky = combineHistories([api, web]);
  sky.commits[0].changes[0].file = 4;
  assert.match(validateHistory(sky).join('\n'), /another repository/);
});

test('charts one realm per repository, left to right, with sides of the sky in the pan', () => {
  const map = chartSky(combineHistories([api, web]));
  assert.deepEqual(map.realms.map((r) => [r.name, r.files, r.x]), [['api', 3, -1], ['web', 2, 1]]);
  assert.deepEqual(map.constellations.map((c) => [c.key, c.realm, c.label]), [
    ['api', 0, ''], ['api/src', 0, 'src'], ['web', 1, ''], ['web/src', 1, 'src'],
  ]);
  assert.equal(map.constellations[map.constellationOfFile[4]].key, 'web/src');
  for (const c of map.constellations) assert.ok(c.realm === 0 ? panOf(c) < 0 : panOf(c) > 0, c.key);
  assert.equal(panOf(map.constellations[0]), -0.6);
});
