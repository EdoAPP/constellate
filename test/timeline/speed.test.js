// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NORMAL_SPEED, SPEEDS, cycleSpeed, nearestSpeed, speedFor, stepSpeed } from '../../web/timeline/speed.js';
import { MAX_DAYS_PER_SECOND, MIN_DAYS_PER_SECOND } from '../../web/core/player.js';

test('the steps are 0.25× to 8× and 1× is the default', () => {
  assert.deepEqual(SPEEDS, [0.25, 0.5, 1, 2, 4, 8]);
  assert.equal(SPEEDS[NORMAL_SPEED], 1);
});

test('stepping clamps at both ends', () => {
  assert.equal(stepSpeed(0, -1), 0);
  assert.equal(stepSpeed(SPEEDS.length - 1, 1), SPEEDS.length - 1);
  assert.equal(stepSpeed(2, 1), 3);
  assert.equal(stepSpeed(2, -1), 1);
  assert.equal(stepSpeed(2, 99), SPEEDS.length - 1);
});

test('cycling wraps from the fastest to the slowest', () => {
  assert.equal(cycleSpeed(0), 1);
  assert.equal(cycleSpeed(SPEEDS.length - 1), 0);
});

test('the nearest step is chosen by ratio', () => {
  assert.equal(nearestSpeed(1), 2);
  assert.equal(nearestSpeed(0.25), 0);
  assert.equal(nearestSpeed(0.01), 0);
  assert.equal(nearestSpeed(1000), SPEEDS.length - 1);
  assert.equal(nearestSpeed(0), NORMAL_SPEED);
  assert.equal(nearestSpeed(6.08), SPEEDS.length - 1);
});

test('speeds stay inside what the player accepts', () => {
  assert.equal(speedFor(2, 2), 2);
  assert.equal(speedFor(2, 0), 0.5);
  assert.equal(speedFor(60, SPEEDS.length - 1), MAX_DAYS_PER_SECOND);
  assert.equal(speedFor(0.001, 0), MIN_DAYS_PER_SECOND);
});
