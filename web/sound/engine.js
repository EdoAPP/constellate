// @ts-check
// The sonification engine: player events in, scheduled bell voices and a breathing pad out. The page drives it with
// AudioContext time; the offline lab drives it with simulated time on an OfflineAudioContext.
import { chartSky } from '../core/sky-map.js';
import { analyze, finalChord, noteOf } from './music.js';
import { Activity, PULSE, Scheduler } from './scheduler.js';
import { MASTER_LEVEL, createBus, createPad, playTone } from './synth.js';

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../core/player.js').Player} Player */
/** @typedef {import('./synth.js').Voice} Voice */
/** @typedef {import('./scheduler.js').Slot} Slot */

const LOOKAHEAD = 0.1;
const GONG_GAP = 2.5;
const END_TONES = finalChord();

export class Engine {
  /**
   * @param {BaseAudioContext} ctx
   * @param {RepoHistory} history
   * @param {{ random?: () => number }} [options]
   */
  constructor(ctx, history, options = {}) {
    this.ctx = ctx;
    this.features = analyze(history, chartSky(history));
    this.bus = createBus(ctx);
    this.pad = createPad(ctx, this.bus.pad);
    this.scheduler = new Scheduler({ random: options.random });
    this.activity = new Activity(4);
    /** @type {Map<number, Voice[]>} */
    this.voices = new Map();
    this.muted = false;
    this.ending = false;
    this.stats = { notes: 0, dropped: 0, steals: 0, maxVoices: 0 };
    this._tally = new Float32Array(this.features.degreeOf.length);
    this._energyAt = -Infinity;
    this._colourAt = -Infinity;
    this._gongAt = -Infinity;
    this.pad.start(ctx.currentTime);
  }

  /**
   * @param {number} index
   * @param {number} now
   */
  commit(index, now) {
    const f = this.features;
    this.activity.add(1, now);
    this._tally[f.constellation[index]] += 0.5 + f.weight[index];
    const note = noteOf(f, index);
    this.scheduler.offer({ index, weight: note.weight, group: note.group, voices: note.tones.length, duration: note.duration });
  }

  /** Runs every animation frame. @param {number} now */
  tick(now) {
    this._apply(this.scheduler.step(now));
    for (const slot of this.scheduler.due(now, LOOKAHEAD)) this._sound(slot);
    this._breathe(now);
    let sounding = 0;
    for (const [id, voices] of this.voices) {
      let alive = 0;
      for (const v of voices) if (v.end > now) alive++;
      if (alive === 0) this.voices.delete(id);
      for (const v of voices) if (v.start <= now && now < v.end) sounding++;
    }
    this.stats.maxVoices = Math.max(this.stats.maxVoices, sounding);
  }

  /** @param {number} now */
  play(now) {
    this.ending = false;
    this.pad.fade(1, now, 3);
  }

  /** @param {number} now */
  pause(now) {
    if (!this.ending) this.pad.fade(0, now, 1);
  }

  /** Silently forget everything in flight. @param {number} now */
  seek(now) {
    this.ending = false;
    this.scheduler.clear(now, 0.3);
    for (const voices of this.voices.values()) for (const v of voices) v.stop(now + 0.3, 0.3);
    this.activity.reset();
    this._tally.fill(0);
    this._energyAt = -Infinity;
  }

  /** The last commit has played: one resolving chord on the tonic, then a long fade. @param {number} now */
  end(now) {
    this.ending = true;
    this._apply(this.scheduler.step(now, { force: true }));
    const beat = PULSE * 2;
    const at = Math.ceil((now + 0.5) / beat) * beat;
    const duration = Math.max(...END_TONES.map((t) => t.delay + t.duration));
    const { steals } = this.scheduler.reserve(at, END_TONES.length, duration);
    this._apply({ scheduled: [], steals, dropped: 0 });
    this.pad.setColour(0, at);
    this.pad.fade(0, at + 1, 10);
  }

  /** @param {boolean} muted @param {number} now */
  setMuted(muted, now) {
    this.muted = muted;
    const gain = this.bus.master.gain;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL, now, 0.08);
  }

  destroy() {
    this.pad.stop(this.ctx.currentTime);
    for (const node of this.bus.nodes) node.disconnect();
  }

  /** @param {import('./scheduler.js').StepResult} result */
  _apply(result) {
    this.stats.dropped += result.dropped;
    for (const slot of result.steals) {
      for (const v of this.voices.get(slot.id) ?? []) v.stop(slot.until);
      this.voices.delete(slot.id);
      this.stats.steals++;
    }
  }

  /** @param {Slot} slot */
  _sound(slot) {
    if (this.muted && slot.index >= 0) return;
    const density = 1 / Math.sqrt(1 + this.scheduler.recentRate(slot.at) / 3);
    if (slot.index < 0) {
      this.voices.set(slot.id, END_TONES.map((tone) => playTone(this.ctx, this.bus.voices, tone, slot.at, 0, 1)));
      return;
    }
    const note = noteOf(this.features, slot.index);
    let tones = note.tones;
    if (note.chord) {
      if (slot.at - this._gongAt < GONG_GAP) tones = tones.slice(0, -1);
      else this._gongAt = slot.at;
    }
    this.voices.set(slot.id, tones.map((tone) => playTone(this.ctx, this.bus.voices, tone, slot.at, note.pan, density)));
    this.stats.notes++;
  }

  /** @param {number} now */
  _breathe(now) {
    if (now - this._energyAt >= 0.25) {
      this._energyAt = now;
      this.pad.setEnergy(1 - Math.exp(-this.activity.rate(now) / 6), now);
    }
    if (!this.ending && now - this._colourAt >= 6) {
      this._colourAt = now;
      let best = -1;
      let most = 0.5;
      for (let g = 0; g < this._tally.length; g++) {
        if (this._tally[g] > most) {
          most = this._tally[g];
          best = g;
        }
        this._tally[g] *= 0.3;
      }
      if (best >= 0) this.pad.setColour(this.features.degreeOf[best], now);
    }
  }
}

/**
 * Wires a player's events to an engine. The engine may appear later (after enable) and the clock is injectable.
 * @param {Player} player
 * @param {() => Engine | null} engine
 * @param {() => number} clock
 * @returns {() => void} detach
 */
export function follow(player, engine, clock) {
  /** @type {[string, (event: Event) => void][]} */
  const handlers = [
    ['commit', (e) => engine()?.commit(/** @type {CustomEvent} */ (e).detail.index, clock())],
    ['frame', () => engine()?.tick(clock())],
    ['play', () => engine()?.play(clock())],
    ['pause', () => engine()?.pause(clock())],
    ['seek', () => engine()?.seek(clock())],
    ['end', () => engine()?.end(clock())],
  ];
  for (const [type, handler] of handlers) player.addEventListener(type, handler);
  return () => {
    for (const [type, handler] of handlers) player.removeEventListener(type, handler);
  };
}
