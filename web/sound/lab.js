// @ts-check
// Dev-only: renders a scripted playback through the real engine on an OfflineAudioContext and measures it.
// Open /sound/lab.html on the dev server; `window.lab.render({...})` is handy from the console.
import { Player } from '../core/player.js';
import { Engine, follow } from './engine.js';

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */

/**
 * @typedef {object} RenderOptions
 * @property {number} [seconds]     rendered length
 * @property {number} [speed]       multiple of the player's base speed
 * @property {number} [from]        start at this share of the history, 0..1
 * @property {number} [pauseAt]     pause playback at this many seconds (the pad should fade, tails ring out)
 * @property {number} [seekAt]      seek forward at this many seconds (pending notes should drop)
 * @property {number} [muteAt]      mute at this many seconds
 * @property {number} [sampleRate]
 */

/**
 * @param {RepoHistory} history
 * @param {RenderOptions} [options]
 */
export async function render(history, options = {}) {
  const { seconds = 20, speed = 1, from = 0, sampleRate = 44100 } = options;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const engine = new Engine(ctx, history);
  /** @type {((now: number) => void) | null} */
  let frame = null;
  const player = new Player(history, { requestFrame: (cb) => ((frame = cb), 1), cancelFrame: () => (frame = null) });
  let t = 0;
  const detach = follow(player, () => engine, () => t);
  /** @type {string[]} */
  const events = [];
  for (const type of ['play', 'pause', 'seek', 'end']) player.addEventListener(type, () => events.push(`${type}@${t.toFixed(2)}`));
  player.setSpeed(player.baseDaysPerSecond * speed);
  if (from > 0) player.seekToIndex(Math.floor(from * history.commits.length));
  player.play();

  let commits = 0;
  player.addEventListener('commit', () => commits++);
  let maxScheduledVoices = 0;
  /** @type {number[]} */
  const onsets = [];
  const due = engine.scheduler.due.bind(engine.scheduler);
  engine.scheduler.due = (now, lookahead) => {
    const slots = due(now, lookahead);
    for (const s of slots) if (s.index >= 0) onsets.push(s.at);
    return slots;
  };
  const started = performance.now();
  for (let n = 0; t < seconds - 0.2; n++) {
    t = n / 60;
    if (options.pauseAt !== undefined && Math.abs(t - options.pauseAt) < 1 / 120) player.pause();
    if (options.seekAt !== undefined && Math.abs(t - options.seekAt) < 1 / 120) player.seekToIndex(player.index + 200);
    if (options.muteAt !== undefined && Math.abs(t - options.muteAt) < 1 / 120) engine.setMuted(true, t);
    /** @type {any} */ (frame)?.(t * 1000);
    maxScheduledVoices = Math.max(maxScheduledVoices, engine.scheduler.voicesAt(t));
  }
  detach();
  player.destroy();
  const scheduleMs = performance.now() - started;
  const buffer = await ctx.startRendering();
  const renderMs = performance.now() - started - scheduleMs;
  onsets.sort((a, b) => a - b);
  let maxOnsetsPerSecond = 0;
  for (let i = 0, j = 0; i < onsets.length; i++) {
    while (j < onsets.length && onsets[j] < onsets[i] + 1) j++;
    maxOnsetsPerSecond = Math.max(maxOnsetsPerSecond, j - i);
  }
  return {
    seconds,
    speed,
    commits,
    notes: engine.stats.notes,
    dropped: engine.stats.dropped,
    steals: engine.stats.steals,
    notesByRealm: engine.stats.notesByRealm,
    crossings: engine.stats.crossings,
    chimes: engine.stats.chimes,
    chimesPerMinute: Math.round((engine.stats.chimes / seconds) * 600) / 10,
    maxVoices: engine.stats.maxVoices,
    maxScheduledVoices,
    maxOnsetsPerSecond,
    events,
    ...measure(buffer),
    scheduleMs: Math.round(scheduleMs),
    renderMs: Math.round(renderMs),
    buffer,
  };
}

/** @param {AudioBuffer} buffer */
export function measure(buffer) {
  const rate = buffer.sampleRate;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  let peak = 0;
  let sum = 0;
  const sides = channels.map(() => 0);
  let nan = 0;
  /** @type {number[]} */
  const perSecond = [];
  /** @type {number[]} */
  const peakPerSecond = [];
  for (let start = 0; start < buffer.length; start += rate) {
    let s = 0;
    let p = 0;
    const end = Math.min(buffer.length, start + rate);
    for (const data of channels) {
      for (let i = start; i < end; i++) {
        const v = data[i];
        if (!Number.isFinite(v)) {
          nan++;
          continue;
        }
        const a = Math.abs(v);
        if (a > p) p = a;
        s += v * v;
      }
    }
    channels.forEach((data, c) => {
      for (let i = start; i < end; i++) if (Number.isFinite(data[i])) sides[c] += data[i] * data[i];
    });
    sum += s;
    peak = Math.max(peak, p);
    perSecond.push(db(Math.sqrt(s / ((end - start) * channels.length))));
    peakPerSecond.push(db(p));
  }
  return {
    peakDb: db(peak),
    rmsDb: db(Math.sqrt(sum / (buffer.length * channels.length))),
    leftRmsDb: db(Math.sqrt(sides[0] / buffer.length)),
    rightRmsDb: db(Math.sqrt((sides[1] ?? sides[0]) / buffer.length)),
    balanceDb: Math.round((db(Math.sqrt((sides[1] ?? sides[0]) / buffer.length)) - db(Math.sqrt(sides[0] / buffer.length))) * 10) / 10,
    nan,
    rmsPerSecondDb: perSecond.map((v) => Math.round(v * 10) / 10),
    peakPerSecondDb: peakPerSecond.map((v) => Math.round(v * 10) / 10),
    silentSeconds: perSecond.filter((v) => v < -70).length,
  };
}

/** @param {number} x */
const db = (x) => (x > 0 ? Math.round(20 * Math.log10(x) * 10) / 10 : -Infinity);

/** @param {AudioBuffer} buffer */
export function listen(buffer) {
  const ctx = new AudioContext();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start();
  source.addEventListener('ended', () => void ctx.close());
  return () => source.stop();
}
