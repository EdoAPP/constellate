// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describePath } from '../../web/core/history.js';
import { chartSky } from '../../web/core/sky-map.js';
import {
  AUTHOR_TIMBRES,
  CHORD_FILES,
  SCALE,
  TONIC_HZ,
  analyze,
  noteOf,
  pitch,
  registerOf,
  registerThresholds,
  scaleDegrees,
  sizeScore,
} from '../../web/sound/music.js';

/** @typedef {import('../../web/core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../../web/core/history.js').Change} Change */

/**
 * @param {string[]} paths
 * @param {{ author?: number, changes: Change[] }[]} commits
 * @returns {RepoHistory}
 */
function historyOf(paths, commits) {
  return {
    version: 1,
    repo: { name: 't', head: 'h', branch: 'main', generatedAt: 0 },
    authors: Array.from({ length: 8 }, (_, id) => ({ id, name: `A${id}`, commits: 0, lines: 0 })),
    files: paths.map((path, id) => ({ id, path, ...describePath(path) })),
    commits: commits.map((c, i) => ({ sha: String(i).padStart(10, '0'), at: 1000 + i, author: c.author ?? 0, subject: 's', pr: null, changes: c.changes })),
  };
}

const PATHS = [
  'README.md',
  ...Array.from({ length: 30 }, (_, i) => `apps/api/f${i}.ts`),
  ...Array.from({ length: 30 }, (_, i) => `apps/web/f${i}.ts`),
  ...Array.from({ length: 10 }, (_, i) => `docs/f${i}.md`),
  ...Array.from({ length: 10 }, (_, i) => `libs/f${i}.ts`),
  ...Array.from({ length: 10 }, (_, i) => `infra/f${i}.tf`),
  ...Array.from({ length: 10 }, (_, i) => `scripts/f${i}.sh`),
  ...Array.from({ length: 10 }, (_, i) => `tools/f${i}.js`),
];

/** @param {number} file @param {number} [add] @param {number} [del] @returns {Change} */
const m = (file, add = 5, del = 1) => ({ file, kind: 'M', add, del });

test('every constellation gets a stable scale degree; the pole is the tonic', () => {
  const sky = chartSky(historyOf(PATHS, []));
  const a = scaleDegrees(sky);
  const b = scaleDegrees(chartSky(historyOf([...PATHS].reverse(), [])));
  assert.equal(sky.constellations[0].key, '.');
  assert.equal(a[0], 0);
  for (const d of a) assert.ok(Number.isInteger(d) && d >= 0 && d < SCALE.length);
  const byKey = (/** @type {Int8Array} */ degrees, /** @type {typeof sky} */ s) => Object.fromEntries(s.constellations.map((c) => [c.key, degrees[c.id]]));
  assert.deepEqual(byKey(a, sky), byKey(b, chartSky(historyOf([...PATHS].reverse(), []))), 'file order does not change the mapping');
  const ring = sky.constellations.filter((c) => c.span > 0).map((c) => a[c.id]);
  assert.deepEqual(ring.slice(0, 6), [0, 1, 2, 3, 4, 0], 'neighbouring sectors step up the scale');
});

test('pitches stay in D major pentatonic', () => {
  for (let degree = -5; degree < 15; degree++) {
    for (let register = 0; register < 3; register++) {
      const semis = 12 * Math.log2(pitch(degree, register) / TONIC_HZ);
      assert.ok(Math.abs(semis - Math.round(semis)) < 1e-9);
      assert.ok(SCALE.includes(((Math.round(semis) % 12) + 12) % 12), `degree ${degree} → ${semis}`);
    }
  }
  assert.ok(Math.abs(pitch(0, 0) - 146.832) < 1e-6);
  assert.ok(Math.abs(pitch(5, 0) - pitch(0, 1)) < 1e-9, 'five degrees up is an octave');
});

test('bigger commits sound lower', () => {
  assert.ok(sizeScore(1, 3) < sizeScore(1, 300));
  assert.ok(sizeScore(1, 50) < sizeScore(10, 50));
  const sizes = Float64Array.from({ length: 100 }, (_, i) => i);
  const thresholds = registerThresholds(sizes);
  let previous = 2;
  for (let size = 0; size < 100; size++) {
    const r = registerOf(size, thresholds);
    assert.ok(r <= previous, 'register never rises with size');
    previous = r;
  }
  assert.equal(registerOf(0, thresholds), 2);
  assert.equal(registerOf(50, thresholds), 1);
  assert.equal(registerOf(99, thresholds), 0);

  const history = historyOf(PATHS, [
    { changes: [m(1, 1, 0)] },
    { changes: [m(1, 2, 1)] },
    { changes: [m(1, 40, 10), m(2, 30)] },
    { changes: [m(1, 400, 100), m(2, 300), m(3, 100), m(4, 100)] },
    { changes: [m(1, 2, 0)] },
  ]);
  const f = analyze(history, chartSky(history));
  const small = noteOf(f, 0);
  const big = noteOf(f, 3);
  assert.equal(small.register, 2);
  assert.equal(big.register, 0);
  assert.ok(small.tones[0].freq > big.tones[0].freq);
  assert.ok(small.duration < big.duration, 'big notes ring longer');
});

test('a commit plays its dominant constellation, panned where it sits', () => {
  const history = historyOf(PATHS, [{ changes: [m(0), m(1), m(31), m(32), m(33)] }]);
  const sky = chartSky(history);
  const f = analyze(history, sky);
  const note = noteOf(f, 0);
  assert.equal(sky.constellations[note.group].key, 'apps/web');
  assert.equal(note.degree, f.degreeOf[note.group]);
  assert.equal(note.pan, f.panOf[note.group]);
});

test('wide commits play a chord with a gong; renames glide; deletions are darker', () => {
  const wide = Array.from({ length: CHORD_FILES }, (_, i) => m(1 + i));
  const history = historyOf(PATHS, [
    { changes: wide },
    { changes: [{ file: 2, kind: 'R', from: 1, add: 0, del: 0 }] },
    { changes: [m(3, 100, 0)] },
    { changes: [m(3, 0, 100)] },
  ]);
  const f = analyze(history, chartSky(history));
  const chord = noteOf(f, 0);
  assert.equal(chord.chord, true);
  assert.equal(chord.tones.length, 4);
  assert.ok(chord.tones[3].freq < chord.tones[0].freq, 'the gong sits underneath');
  assert.notEqual(noteOf(f, 1).tones[0].glide, 1);
  assert.equal(noteOf(f, 2).tones[0].glide, 1);
  assert.ok(noteOf(f, 2).tones[0].cutoff > noteOf(f, 3).tones[0].cutoff);
  for (const note of [0, 1, 2, 3].map((i) => noteOf(f, i))) {
    for (const tone of note.tones) assert.ok(tone.cutoff <= 4000, 'nothing bright above 4 kHz');
  }
});

test('each author has a stable timbre from a small set', () => {
  const history = historyOf(PATHS, Array.from({ length: 8 }, (_, author) => ({ author, changes: [m(1)] })));
  const f = analyze(history, chartSky(history));
  const fm = (/** @type {number} */ i) => noteOf(f, i).tones[0].timbre.partials.map(([r]) => r).join();
  assert.equal(fm(0), fm(AUTHOR_TIMBRES.length));
  assert.notEqual(fm(0), fm(1));
});
