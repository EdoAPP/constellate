// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCount,
  formatCounter,
  formatInt,
  formatIsoDate,
  formatLongDate,
  formatMultiplier,
  formatRange,
  formatShortDate,
  formatStats,
  formatWeek,
  postcardFilename,
} from '../../web/timeline/format.js';

const utc = (/** @type {number} */ y, /** @type {number} */ m, /** @type {number} */ d, h = 12) => Date.UTC(y, m - 1, d, h) / 1000;

test('numbers get thousands separators', () => {
  assert.equal(formatInt(5222), '5,222');
  assert.equal(formatInt(0), '0');
  assert.equal(formatCounter(1204, 5222), 'commit 1,204 of 5,222');
});

test('counts pluralise', () => {
  assert.equal(formatCount(1, 'commit'), '1 commit');
  assert.equal(formatCount(2, 'commit'), '2 commits');
  assert.equal(formatCount(33, 'person', 'people'), '33 people');
  assert.equal(formatCount(1, 'person', 'people'), '1 person');
});

test('dates read in UTC', () => {
  assert.equal(formatLongDate(utc(2025, 3, 14)), '14 March 2025');
  assert.equal(formatShortDate(utc(2025, 3, 3)), '3 Mar 2025');
  assert.equal(formatIsoDate(utc(2025, 3, 4)), '2025-03-04');
  assert.equal(formatLongDate(Date.UTC(2024, 11, 31, 23, 59, 59) / 1000), '31 December 2024');
  assert.equal(formatLongDate(Date.UTC(2025, 0, 1, 0, 0, 0) / 1000), '1 January 2025');
});

test('the range collapses when both ends share a month', () => {
  assert.equal(formatRange(utc(2024, 6, 3), utc(2026, 11, 20)), 'June 2024 – November 2026');
  assert.equal(formatRange(utc(2024, 6, 3), utc(2024, 6, 20)), 'June 2024');
});

test('the stats line', () => {
  const history = /** @type {any} */ ({ commits: new Array(5222), authors: new Array(33), files: new Array(8450) });
  assert.equal(formatStats(history), '5,222 commits · 33 people · 8,450 files');
});

test('week tooltip', () => {
  assert.equal(formatWeek(utc(2025, 3, 3, 0), 41), 'Week of 3 Mar 2025 · 41 commits');
  assert.equal(formatWeek(utc(2025, 3, 3, 0), 1), 'Week of 3 Mar 2025 · 1 commit');
});

test('multipliers', () => {
  assert.equal(formatMultiplier(0.25), '0.25×');
  assert.equal(formatMultiplier(1), '1×');
  assert.equal(formatMultiplier(8), '8×');
  assert.equal(formatMultiplier(6.0833), '6.08×');
});

test('postcard file names use the playback date and stay filesystem-safe', () => {
  assert.equal(postcardFilename('fms', utc(2025, 3, 14)), 'fms-sky-2025-03-14.png');
  assert.equal(postcardFilename('my repo/x', utc(2025, 3, 14)), 'my-repo-x-sky-2025-03-14.png');
  assert.equal(postcardFilename('///', utc(2025, 3, 14)), 'repo-sky-2025-03-14.png');
});
