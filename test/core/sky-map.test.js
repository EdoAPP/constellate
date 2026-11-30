// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describePath } from '../../web/core/history.js';
import { chartSky, panOf } from '../../web/core/sky-map.js';

/** @param {string[]} paths */
function historyOf(paths) {
  return {
    version: /** @type {1} */ (1),
    repo: { name: 't', head: 'h', branch: 'main', generatedAt: 0 },
    authors: [],
    files: paths.map((path, id) => ({ id, path, ...describePath(path) })),
    commits: [],
  };
}

test('splits a dominant top-level directory into its subdirectories, two levels at most', () => {
  const paths = [
    'README.md',
    ...Array.from({ length: 40 }, (_, i) => `apps/api/src/deep/f${i}.ts`),
    ...Array.from({ length: 30 }, (_, i) => `apps/web/f${i}.ts`),
    'apps/shared.ts',
    ...Array.from({ length: 10 }, (_, i) => `docs/f${i}.md`),
  ];
  const { constellations, constellationOfFile } = chartSky(historyOf(paths));
  assert.deepEqual(constellations.map((c) => c.key), ['.', 'apps', 'apps/api', 'apps/web', 'docs']);
  assert.equal(constellations[constellationOfFile[1]].key, 'apps/api');
  assert.equal(constellations[constellationOfFile[71]].key, 'apps');
  assert.equal(constellations[0].span, 0);
  assert.equal(panOf(constellations[0]), 0);
  assert.ok(constellations.every((c) => c.realm === 0));
});

test('sectors cover the circle clockwise from north, larger groups wider', () => {
  const paths = [...Array.from({ length: 90 }, (_, i) => `a/f${i}`), ...Array.from({ length: 10 }, (_, i) => `b/f${i}`)];
  const { constellations, realms } = chartSky(historyOf(paths));
  assert.deepEqual(realms, [{ id: 0, name: 't', files: 100, x: 0 }]);
  const [a, b] = constellations;
  assert.equal(panOf(a), Math.cos(a.angle));
  assert.ok(Math.abs(a.span + b.span - 2 * Math.PI) < 1e-9);
  assert.ok(a.span > b.span);
  assert.ok(Math.cos(a.angle) > 0, 'the first sector starts at north and runs clockwise, into the east');
});
