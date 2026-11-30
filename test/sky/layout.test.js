// @ts-check
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { chartSky } from '../../web/core/sky-map.js';
import { RADII, firstAppearance, layoutSky, wrapAngle } from '../../web/sky/layout.js';
import { demoHistory, historyOf, pairHistory } from './fixtures.js';

/** A lopsided repo: one huge, deeply nested app, a few mid-sized libraries and many tiny dot-directories. */
function lopsided() {
  /** @type {string[]} */
  const paths = ['README.md', 'package.json', 'pnpm-lock.yaml'];
  for (let i = 0; i < 2400; i++) paths.push(`apps/ledger/src/m${i % 40}/sub${i % 3}/f${i}.ts`);
  for (let i = 0; i < 600; i++) paths.push(`apps/ledger/database/migrations/${i}.ts`);
  for (let i = 0; i < 120; i++) paths.push(`apps/api/src/r${i % 7}/f${i}.ts`);
  for (let i = 0; i < 400; i++) paths.push(`libs/shared/src/f${i}.ts`);
  for (const dot of ['.agents', '.claude', '.cursor', '.gemini', '.vscode']) paths.push(`${dot}/settings.json`);
  paths.push('.github/workflows/ci.yml', '.github/workflows/release.yml');
  return historyOf(paths, [paths.map((p) => /** @type {['A', string, number, number]} */ (['A', p, 10, 0]))]);
}

for (const [name, make] of /** @type {const} */ ([['demo', demoHistory], ['lopsided', lopsided], ['pair', pairHistory]])) {
  test(`${name}: layout is deterministic and every star sits inside its sector, within the ring`, () => {
    const history = make();
    const sky = chartSky(history);
    const a = layoutSky(history, sky);
    const b = layoutSky(history, chartSky(history));
    assert.deepEqual(a.x, b.x);
    assert.deepEqual(a.y, b.y);
    for (let id = 0; id < history.files.length; id++) {
      const x = a.x[id];
      const y = a.y[id];
      assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(a.cell[id]) && a.cell[id] > 0, `star ${id} is a number`);
      const c = sky.constellations[sky.constellationOfFile[id]];
      const r = Math.hypot(x, y);
      if (history.repos) assert.equal(c.realm, history.files[id].repo, `${history.files[id].path} lies in its own realm`);
      if (c.span === 0) {
        assert.ok(r <= RADII.pole, `${history.files[id].path} sits at the pole`);
        continue;
      }
      assert.ok(r >= RADII.inner && r <= RADII.outer, `${history.files[id].path} lies within the ring (r = ${r})`);
      const off = Math.abs(wrapAngle(Math.atan2(y, x) - c.angle));
      assert.ok(off <= c.span / 2, `${history.files[id].path} lies inside ${c.key}`);
    }
  });

  test(`${name}: stars of a directory keep apart`, () => {
    const history = make();
    const layout = layoutSky(history, chartSky(history));
    for (let d = 0; d < layout.dirs.length; d++) {
      const start = layout.dirStart[d];
      const end = layout.dirStart[d + 1];
      for (let i = start; i < end; i++) {
        const p = layout.dirFiles[i];
        let nearest = Infinity;
        for (let j = start; j < end; j++) {
          const q = layout.dirFiles[j];
          if (p !== q) nearest = Math.min(nearest, Math.hypot(layout.x[p] - layout.x[q], layout.y[p] - layout.y[q]));
        }
        assert.ok(nearest > 0.15 * layout.cell[p], `${history.files[p].path} has room (${nearest} vs cell ${layout.cell[p]})`);
      }
    }
  });
}

test('directories are indexed once each, and a cluster fills from its middle in order of appearance', () => {
  const paths = Array.from({ length: 30 }, (_, i) => `src/f${i}.ts`);
  const history = historyOf(paths, [...paths].reverse().map((p) => [['A', p, 1, 0]]));
  const layout = layoutSky(history, chartSky(history));
  assert.deepEqual(layout.dirs, ['src']);
  assert.deepEqual([...layout.dirFiles].sort((a, b) => a - b), paths.map((_, i) => i));
  const order = firstAppearance(history);
  assert.equal(order[29], 0);
  assert.equal(order[0], 29);
  const cx = layout.x.reduce((s, v) => s + v, 0) / paths.length;
  const cy = layout.y.reduce((s, v) => s + v, 0) / paths.length;
  const distance = (/** @type {number} */ id) => Math.hypot(layout.x[id] - cx, layout.y[id] - cy);
  assert.ok(distance(29) < distance(0), 'the first file sits nearer the middle than the last');
});

test('a single-repository layout is exactly what it was before combined skies', () => {
  const history = demoHistory();
  const layout = layoutSky(history, chartSky(history));
  const hash = createHash('sha256').update(new Uint8Array(layout.x.buffer)).update(new Uint8Array(layout.y.buffer)).update(new Uint8Array(layout.cell.buffer)).digest('hex');
  assert.equal(hash.slice(0, 16), 'e5c407df89c52de8');
});
