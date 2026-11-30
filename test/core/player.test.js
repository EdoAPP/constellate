// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Player } from '../../web/core/player.js';

/** @typedef {import('../../web/core/history.js').RepoHistory} RepoHistory */

const DAY = 86400;

/** @param {number[]} days commit times, in days from t0 */
function historyAt(days) {
  /** @type {RepoHistory} */
  const history = {
    version: 1,
    repo: { name: 't', head: 'h', branch: 'main', generatedAt: 0 },
    authors: [{ id: 0, name: 'A', commits: days.length, lines: 0 }],
    files: [],
    commits: days.map((d, i) => ({ sha: String(i).padStart(10, '0'), at: 1_000_000 + d * DAY, author: 0, subject: `c${i}`, pr: null, changes: [] })),
  };
  return history;
}

/**
 * A player driven by hand: frame(ms) runs one animation frame at that timestamp.
 * @param {RepoHistory} history
 * @param {import('../../web/core/player.js').PlayerOptions} [options]
 */
function manual(history, options = {}) {
  /** @type {((now: number) => void) | null} */
  let pending = null;
  const player = new Player(history, { requestFrame: (cb) => ((pending = cb), 1), cancelFrame: () => (pending = null), ...options });
  const events = /** @type {string[]} */ ([]);
  for (const type of ['commit', 'seek', 'play', 'pause', 'end']) {
    player.addEventListener(type, (e) => events.push(type === 'commit' ? `commit:${/** @type {CustomEvent} */ (e).detail.index}` : type));
  }
  return { player, events, frame: (/** @type {number} */ now) => pending?.(now) };
}

test('plays commits in order as time passes, then ends', () => {
  const { player, events, frame } = manual(historyAt([0, 1, 2]), { daysPerSecond: 1, quietSkip: 0 });
  player.play();
  frame(0);
  frame(100);
  assert.deepEqual(events, ['play', 'commit:0']);
  for (let t = 200; t <= 2200; t += 100) frame(t);
  assert.deepEqual(events, ['play', 'commit:0', 'commit:1', 'commit:2', 'end', 'pause']);
  assert.equal(player.index, 3);
  assert.equal(player.progress, 1);
});

test('skips quiet stretches so the next commit arrives within quietSkip seconds', () => {
  const { player, events, frame } = manual(historyAt([0, 365]), { daysPerSecond: 1, quietSkip: 0.5 });
  player.play();
  frame(0);
  frame(100);
  assert.deepEqual(events, ['play', 'commit:0']);
  for (let t = 200; t <= 700; t += 100) frame(t);
  assert.deepEqual(events.slice(2), ['commit:1', 'end', 'pause']);
});

test('seek lands between commits and reports how many are in the past', () => {
  const { player, frame } = manual(historyAt([0, 1, 1, 5]));
  /** @type {any[]} */
  const seeks = [];
  player.addEventListener('seek', (e) => seeks.push(/** @type {CustomEvent} */ (e).detail));
  player.seek(player.start + 1.5 * DAY);
  player.seekToIndex(1);
  player.seek(-Infinity);
  frame(0);
  assert.deepEqual(seeks.map((s) => s.index), [3, 1, 0]);
  assert.equal(seeks[2].time, player.start - 1);
});

test('a listener that seeks mid-burst stops the rest of the burst', () => {
  const { player, events, frame } = manual(historyAt([0, 0.001, 0.002, 0.003]), { daysPerSecond: 1, quietSkip: 0 });
  player.addEventListener('commit', (e) => {
    if (/** @type {CustomEvent} */ (e).detail.index === 1) player.seekToIndex(0);
  });
  player.play();
  frame(0);
  frame(100);
  assert.deepEqual(events, ['play', 'commit:0', 'commit:1', 'seek']);
  assert.equal(player.index, 0);
});

test('play after the end starts over', () => {
  const { player, events, frame } = manual(historyAt([0]), { quietSkip: 0 });
  player.play();
  frame(0);
  frame(100);
  player.play();
  assert.deepEqual(events, ['play', 'commit:0', 'end', 'pause', 'seek', 'play']);
  assert.equal(player.index, 0);
});
