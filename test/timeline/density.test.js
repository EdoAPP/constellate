// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, WEEK, buildDensity, densityHeights, sampleHeight, smooth, weekIndexAt, weekStartOf, yearTicks } from '../../web/timeline/density.js';

const utc = (/** @type {number} */ y, /** @type {number} */ m, /** @type {number} */ d, h = 0) => Date.UTC(y, m - 1, d, h) / 1000;
const at = (/** @type {number} */ t) => ({ at: t });

test('weeks start on Monday, UTC', () => {
  assert.equal(weekStartOf(utc(2025, 3, 3)), utc(2025, 3, 3));
  assert.equal(weekStartOf(utc(2025, 3, 9, 23)), utc(2025, 3, 3));
  assert.equal(weekStartOf(utc(2025, 3, 10)), utc(2025, 3, 10));
  assert.equal(weekStartOf(utc(2025, 3, 12, 8)), utc(2025, 3, 10));
  assert.equal(weekStartOf(0), utc(1969, 12, 29));
});

test('bucket counts sum to the commit count', () => {
  const commits = [];
  for (let i = 0; i < 500; i++) commits.push(at(utc(2024, 6, 1) + Math.floor(i * 1.7 * DAY * (i % 5 === 0 ? 3 : 1)) + (i % 7) * 3600));
  commits.sort((a, b) => a.at - b.at);
  const density = buildDensity(commits);
  assert.equal(density.counts.reduce((sum, n) => sum + n, 0), 500);
  assert.equal(density.max, Math.max(...density.counts));
});

test('the first and last commits land in the first and last buckets', () => {
  const commits = [at(utc(2025, 3, 5)), at(utc(2025, 3, 6)), at(utc(2025, 3, 20)), at(utc(2025, 3, 23, 23))];
  const density = buildDensity(commits);
  assert.equal(density.first, utc(2025, 3, 3));
  assert.deepEqual(Array.from(density.counts), [2, 0, 2]);
});

test('a commit exactly on Monday midnight opens a new bucket', () => {
  const density = buildDensity([at(utc(2025, 3, 9, 23)), at(utc(2025, 3, 10))]);
  assert.deepEqual(Array.from(density.counts), [1, 1]);
});

test('empty and single-commit histories', () => {
  assert.equal(buildDensity([]).counts.length, 0);
  assert.equal(weekIndexAt(buildDensity([]), 123), 0);
  const one = buildDensity([at(utc(2025, 3, 5))]);
  assert.deepEqual(Array.from(one.counts), [1]);
  assert.ok(densityHeights(one)[0] > 0.9);
});

test('weekIndexAt clamps to the ends', () => {
  const density = buildDensity([at(utc(2025, 3, 5)), at(utc(2025, 3, 25))]);
  assert.equal(weekIndexAt(density, utc(2025, 3, 5)), 0);
  assert.equal(weekIndexAt(density, utc(2025, 3, 25)), 3);
  assert.equal(weekIndexAt(density, 0), 0);
  assert.equal(weekIndexAt(density, utc(2030, 1, 1)), 3);
  assert.equal(density.counts.length, 4);
  assert.equal(density.first + 3 * WEEK, utc(2025, 3, 24));
});

test('heights stay within 0..1 and survive an outlier week', () => {
  const commits = [];
  for (let week = 0; week < 40; week++) for (let i = 0; i < 5; i++) commits.push(at(utc(2024, 1, 1) + week * WEEK + i * 3600));
  for (let i = 0; i < 2000; i++) commits.push(at(utc(2024, 2, 5) + i));
  commits.sort((a, b) => a.at - b.at);
  const heights = densityHeights(buildDensity(commits));
  for (const h of heights) assert.ok(h >= 0 && h <= 1);
  assert.ok(heights[0] > 0.5, 'an ordinary week is still visible next to the spike');
});

test('smoothing preserves length and flat series; sampling interpolates', () => {
  const flat = Float32Array.from([0.5, 0.5, 0.5, 0.5]);
  assert.deepEqual(Array.from(smooth(flat, 2)), [0.5, 0.5, 0.5, 0.5]);
  const density = buildDensity([at(utc(2025, 3, 5)), at(utc(2025, 3, 20))]);
  const heights = Float32Array.from([0, 1, 0]);
  assert.equal(sampleHeight(density, heights, density.first - WEEK), 0);
  assert.equal(sampleHeight(density, heights, density.first + 1.5 * WEEK), 1);
  const between = sampleHeight(density, heights, density.first + WEEK);
  assert.ok(between > 0 && between < 1);
  assert.equal(sampleHeight(density, new Float32Array(0), 0), 0);
});

test('year ticks fall on 1 January inside the range', () => {
  const ticks = yearTicks(utc(2024, 6, 3), utc(2026, 11, 20));
  assert.deepEqual(ticks.map((t) => t.year), [2025, 2026]);
  assert.equal(ticks[0].time, utc(2025, 1, 1));
  assert.deepEqual(yearTicks(utc(2025, 1, 1), utc(2025, 12, 31)), []);
  assert.deepEqual(yearTicks(utc(2024, 12, 31), utc(2025, 1, 1)).map((t) => t.year), [2025]);
});

import { bandHeights } from '../../web/timeline/density.js';

test('per-realm buckets split each week and sum to its total', () => {
  const commits = [];
  for (let i = 0; i < 300; i++) commits.push({ at: utc(2024, 6, 3) + i * 31 * 3600, repo: i % 3 === 0 ? 1 : 0 });
  commits.push({ at: utc(2024, 6, 3) + 400 * 3600, repo: 2 });
  commits.sort((a, b) => a.at - b.at);
  const density = buildDensity(commits, 3);
  assert.equal(density.realms.length, 3);
  for (const realm of density.realms) assert.equal(realm.length, density.counts.length);
  for (let week = 0; week < density.counts.length; week++) {
    assert.equal(density.realms.reduce((sum, realm) => sum + realm[week], 0), density.counts[week]);
  }
  assert.equal(density.counts.reduce((sum, n) => sum + n, 0), commits.length);
  assert.equal(density.realms.reduce((sum, realm) => sum + realm.reduce((a, n) => a + n, 0), 0), commits.length);
  assert.equal(density.realms[2].reduce((a, n) => a + n, 0), 1);
});

test('the realm edges land in the first and last weeks', () => {
  const density = buildDensity([{ at: utc(2025, 3, 5), repo: 1 }, { at: utc(2025, 3, 23, 23), repo: 0 }], 2);
  assert.deepEqual(Array.from(density.realms[0]), [0, 0, 1]);
  assert.deepEqual(Array.from(density.realms[1]), [1, 0, 0]);
});

test('single-repository skies carry no realm split', () => {
  assert.deepEqual(buildDensity([at(utc(2025, 3, 5))]).realms, []);
  assert.deepEqual(buildDensity([at(utc(2025, 3, 5))], 1).realms, []);
  assert.equal(buildDensity([], 2).realms.length, 2);
});

test('stacked band heights add up to the smoothed whole', () => {
  const commits = [];
  for (let week = 0; week < 20; week++) for (let i = 0; i <= week % 5; i++) commits.push({ at: utc(2024, 1, 1) + week * WEEK + i * 3600, repo: i % 2 });
  commits.sort((a, b) => a.at - b.at);
  const density = buildDensity(commits, 2);
  const whole = smooth(densityHeights(density), 2);
  const bands = bandHeights(density, 2);
  assert.equal(bands.length, 2);
  for (let i = 0; i < whole.length; i++) assert.ok(Math.abs(bands[0][i] + bands[1][i] - whole[i]) < 1e-5);
});
