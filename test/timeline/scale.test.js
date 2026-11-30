// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeTooltip, timeToX, xToTime } from '../../web/timeline/scale.js';

const START = 1_700_000_000;
const END = START + 400 * 86400;

test('the ends of the track map to the ends of the history', () => {
  assert.equal(timeToX(START, START, END, 10, 610), 10);
  assert.equal(timeToX(END, START, END, 10, 610), 610);
  assert.equal(xToTime(10, START, END, 10, 610), START);
  assert.equal(xToTime(610, START, END, 10, 610), END);
});

test('pixel and time round-trip', () => {
  for (const x of [10, 11, 123.5, 300, 609, 610]) {
    const back = timeToX(xToTime(x, START, END, 10, 610), START, END, 10, 610);
    assert.ok(Math.abs(back - x) < 1e-6, `${x} -> ${back}`);
  }
  for (const t of [START, START + 1, START + 86400 * 123, END - 5, END]) {
    const back = xToTime(timeToX(t, START, END, 10, 610), START, END, 10, 610);
    assert.ok(Math.abs(back - t) < 1e-3, `${t} -> ${back}`);
  }
});

test('positions outside the track clamp', () => {
  assert.equal(timeToX(START - 1, START, END, 10, 610), 10);
  assert.equal(timeToX(END + 1e6, START, END, 10, 610), 610);
  assert.equal(xToTime(-50, START, END, 10, 610), START);
  assert.equal(xToTime(5000, START, END, 10, 610), END);
});

test('a history with no span does not divide by zero', () => {
  assert.equal(timeToX(START, START, START, 10, 610), 10);
  assert.equal(xToTime(300, START, START, 10, 610), START);
  assert.equal(xToTime(300, START, END, 10, 10), START);
});

test('the tooltip centres on the pointer and stays on screen', () => {
  assert.equal(placeTooltip(300, 100, 100, 1200), 250);
  assert.equal(placeTooltip(-80, 100, 100, 1200), 8 - 100);
  assert.equal(placeTooltip(1100, 100, 100, 1200), 1200 - 8 - 100 - 100);
  assert.equal(placeTooltip(5, 400, 0, 300), 8);
});
