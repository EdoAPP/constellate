// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commitsPerRealm, formatRealmStats, isCombined, isCustomName, realmNames, realmTint, titleSize } from '../../web/timeline/realms.js';
import { formatWeek, postcardFilename } from '../../web/timeline/format.js';

const meta = (/** @type {string} */ name) => ({ name, head: 'f'.repeat(40), branch: 'main', generatedAt: 0 });
const single = /** @type {any} */ ({ repo: meta('aurora'), commits: [{ at: 1 }, { at: 2 }] });
const pair = /** @type {any} */ ({
  repo: meta('fms & fms-frontend'),
  repos: [meta('fms'), meta('fms-frontend')],
  commits: [{ at: 1, repo: 0 }, { at: 2, repo: 1 }, { at: 3, repo: 0 }, { at: 4 }],
});

test('combined skies are told apart from single ones', () => {
  assert.equal(isCombined(single), false);
  assert.equal(isCombined(pair), true);
  assert.equal(isCombined({ ...single, repos: [meta('one')] }), false);
  assert.deepEqual(realmNames(single), []);
  assert.deepEqual(realmNames(pair), ['fms', 'fms-frontend']);
});

test('a name of the sky\'s own is spotted', () => {
  assert.equal(isCustomName(single), false);
  assert.equal(isCustomName(pair), false);
  assert.equal(isCustomName({ ...pair, repo: meta('Everything') }), true);
});

test('commits are counted per repository', () => {
  assert.deepEqual(commitsPerRealm(pair), [3, 1]);
  assert.deepEqual(commitsPerRealm(single), []);
});

test('the per-repository stats line', () => {
  assert.equal(formatRealmStats(['fms', 'fms-frontend'], [5119, 3225]), 'fms 5,119 · fms-frontend 3,225 commits');
});

test('tints cycle through the four tokens', () => {
  assert.equal(realmTint(0), 'var(--realm-0)');
  assert.equal(realmTint(3), 'var(--realm-3)');
  assert.equal(realmTint(4), 'var(--realm-0)');
});

test('the title shrinks for long names but never below its floor', () => {
  const vw = (/** @type {string} */ size) => Number(/clamp\(44px, ([\d.]+)vw/.exec(size)?.[1]);
  assert.equal(vw(titleSize(3)), vw(titleSize(5)));
  assert.ok(vw(titleSize(18)) < vw(titleSize(5)));
  assert.ok(vw(titleSize(18)) * 0.46 * 18 <= 90.5, 'two long names still fit across the viewport');
  assert.match(titleSize(200), /^clamp\(44px, /);
});

test('week tooltip with a per-repository breakdown', () => {
  const week = Date.UTC(2025, 2, 3) / 1000;
  const parts = [{ name: 'fms', count: 30 }, { name: 'fms-frontend', count: 11 }];
  assert.equal(formatWeek(week, 41, parts), 'Week of 3 Mar 2025 · 41 commits (fms 30 · fms-frontend 11)');
  assert.equal(formatWeek(week, 5, [{ name: 'fms', count: 5 }, { name: 'fms-frontend', count: 0 }]), 'Week of 3 Mar 2025 · 5 commits (fms 5)');
  assert.equal(formatWeek(week, 0, [{ name: 'fms', count: 0 }]), 'Week of 3 Mar 2025 · 0 commits');
  assert.equal(formatWeek(week, 41), 'Week of 3 Mar 2025 · 41 commits');
});

test('postcards are named after a clean slug of the sky', () => {
  const day = Date.UTC(2026, 10, 30, 12) / 1000;
  assert.equal(postcardFilename('fms & fms-frontend', day), 'fms-fms-frontend-sky-2026-11-30.png');
  assert.equal(postcardFilename('fms', day), 'fms-sky-2026-11-30.png');
  assert.equal(postcardFilename('  a  &  b  ', day), 'a-b-sky-2026-11-30.png');
});
