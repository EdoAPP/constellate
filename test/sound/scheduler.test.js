// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng } from '../../web/core/random.js';
import { Activity, PULSE, RATE_CAP, Scheduler, VOICE_CAP, pick } from '../../web/sound/scheduler.js';

/** @typedef {import('../../web/sound/scheduler.js').Slot} Slot */

/**
 * Drives a scheduler at 60 fps through `seconds`, offering `perFrame(frame)` commits each frame, and records every
 * dispatched slot with the steals that cut it short.
 * @param {Scheduler} scheduler
 * @param {number} seconds
 * @param {(frame: number) => number} perFrame
 */
function run(scheduler, seconds, perFrame) {
  const random = rng(7);
  /** @type {Slot[]} */
  const played = [];
  let index = 0;
  let offered = 0;
  let dropped = 0;
  for (let frame = 0; frame < seconds * 60; frame++) {
    const now = frame / 60;
    for (let k = perFrame(frame); k > 0; k--) {
      const chord = random() < 0.1;
      scheduler.offer({ index: index++, weight: random(), group: Math.floor(random() * 12), voices: chord ? 4 : 1, duration: chord ? 8 : 3 + 2 * random() });
      offered++;
    }
    const result = scheduler.step(now);
    dropped += result.dropped;
    played.push(...scheduler.due(now, 0.1));
  }
  return { played, offered, dropped };
}

/** @param {Slot[]} slots @param {number} t */
const voicesAt = (slots, t) => slots.reduce((n, s) => n + (s.at <= t && t < s.until ? s.voices : 0), 0);

test('a storm of commits never exceeds the voice or note-on caps', () => {
  const scheduler = new Scheduler({ random: rng(1) });
  const { played, offered, dropped } = run(scheduler, 30, (frame) => (frame % 3 === 0 ? 40 : 8));
  assert.ok(offered > 10000);
  assert.ok(played.length > 100, `played ${played.length}`);
  assert.ok(dropped > 0);
  let maxVoices = 0;
  for (let t = 0; t < 32; t += 0.005) maxVoices = Math.max(maxVoices, voicesAt(played, t));
  assert.ok(maxVoices <= VOICE_CAP, `voices peaked at ${maxVoices}`);
  assert.ok(maxVoices >= VOICE_CAP - 4, 'the voice pool is actually used');
  const onsets = played.map((s) => s.at).sort((a, b) => a - b);
  for (let i = 0; i < onsets.length; i++) {
    let j = i;
    while (j < onsets.length && onsets[j] < onsets[i] + 1) j++;
    assert.ok(j - i <= RATE_CAP, `${j - i} note-ons within a second of ${onsets[i]}`);
  }
  for (let i = 1; i < onsets.length; i++) assert.ok(onsets[i] > onsets[i - 1], 'no two notes start together');
});

test('a burst is spread over about 150 ms and starts on the pulse', () => {
  const scheduler = new Scheduler({ random: rng(2) });
  for (let i = 0; i < 30; i++) scheduler.offer({ index: i, weight: i / 30, group: i % 6, voices: 1, duration: 3 });
  assert.equal(scheduler.step(0).scheduled.length, 0, 'waits for the pulse step');
  const now = 2 * PULSE - 0.06;
  const { scheduled, dropped } = scheduler.step(now);
  assert.equal(scheduled.length, 4);
  assert.equal(dropped, 26);
  assert.ok(Math.abs(scheduled[0].at - 2 * PULSE) < 0.01, 'the first note lands on the pulse');
  const width = scheduled[3].at - scheduled[0].at;
  assert.ok(width > 0.1 && width < 0.2, `spread over ${width}s`);
  for (let k = 1; k < 4; k++) assert.ok(scheduled[k].at > scheduled[k - 1].at);
  assert.deepEqual(
    scheduled.map((s) => s.index),
    [...scheduled.map((s) => s.index)].sort((a, b) => a - b),
    'the chosen commits keep their order',
  );
});

test('a burst keeps the biggest and most distinct commits', () => {
  const candidates = [
    { index: 0, weight: 0.9, group: 1, voices: 1, duration: 3 },
    { index: 1, weight: 0.85, group: 1, voices: 1, duration: 3 },
    { index: 2, weight: 0.6, group: 2, voices: 1, duration: 3 },
    { index: 3, weight: 0.1, group: 1, voices: 1, duration: 3 },
  ];
  assert.deepEqual(pick(candidates, 2, new Set()).map((c) => c.index), [0, 2]);
  assert.deepEqual(pick(candidates, 3, new Set()).map((c) => c.index), [0, 2, 1]);
});

test('seek clears pending notes and waiting commits', () => {
  const scheduler = new Scheduler({ random: rng(3) });
  for (let i = 0; i < 10; i++) scheduler.offer({ index: i, weight: 0.5, group: i, voices: 1, duration: 3 });
  const { scheduled } = scheduler.step(1, { force: true });
  assert.ok(scheduled.length > 0);
  const first = scheduled[0].at;
  const early = scheduler.due(first, 0);
  assert.equal(early.length, 1, 'the first note is already out');
  scheduler.offer({ index: 11, weight: 1, group: 0, voices: 1, duration: 3 });
  scheduler.clear(first + 0.01, 0.3);
  assert.equal(scheduler.pending, 0);
  assert.equal(scheduler.waiting, 0);
  assert.deepEqual(scheduler.due(10, 0.1), []);
  assert.equal(scheduler.step(10, { force: true }).scheduled.length, 0);
  assert.ok(early[0].until <= first + 0.31 + 1e-9, 'a voice already playing is expected to fade');
  assert.equal(scheduler.voicesAt(2), 0);
});

test('a single commit at a calm moment plays on the next pulse with little delay', () => {
  const scheduler = new Scheduler({ random: rng(4) });
  scheduler.offer({ index: 0, weight: 0.2, group: 0, voices: 1, duration: 3 });
  let slot = null;
  for (let frame = 0; frame < 30 && !slot; frame++) {
    scheduler.step(5 + frame / 60);
    slot = scheduler.due(5 + frame / 60, 0.1)[0] ?? null;
  }
  assert.ok(slot);
  assert.ok(slot.at - 5 < PULSE + 0.04, `delay ${slot.at - 5}`);
});

test('reserved slots steal the oldest voices when the pool is full', () => {
  const scheduler = new Scheduler({ voiceCap: 4, random: rng(5) });
  for (let i = 0; i < 4; i++) {
    scheduler.offer({ index: i, weight: 0.5, group: i, voices: 1, duration: 10 });
    scheduler.step(i, { force: true });
    scheduler.due(i, 0.1);
  }
  assert.equal(scheduler.voicesAt(3.5), 4);
  const { slot, steals } = scheduler.reserve(4, 3, 10);
  assert.ok(slot);
  assert.deepEqual(steals.map((s) => s.index), [0, 1, 2]);
  assert.equal(scheduler.voicesAt(4.5), 4);
});

test('activity is an exponential moving average of events per second', () => {
  const activity = new Activity(2);
  for (let t = 0; t < 20; t += 0.1) activity.add(1, t);
  assert.ok(Math.abs(activity.rate(20) - 10) < 0.6, `steady 10/s reads ${activity.rate(20)}`);
  assert.ok(activity.rate(30) < 1);
  activity.reset();
  assert.equal(activity.rate(30), 0);
});
