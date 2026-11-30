// @ts-check
// The sonification engine: player events in, scheduled bell voices and a breathing pad out. The page drives it with
// AudioContext time; the offline lab drives it with simulated time on an OfflineAudioContext.
import { chartSky } from '../core/sky-map.js';
import { analyze, crossingChime, finalChord, noteOf, realmVoice } from './music.js';
import { Activity, PULSE, Scheduler } from './scheduler.js';
import { MASTER_LEVEL, createBus, createPad, padAround, playTone } from './synth.js';

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../core/player.js').Player} Player */
/** @typedef {import('./synth.js').Voice} Voice */
/** @typedef {import('./scheduler.js').Slot} Slot */
/** @typedef {import('./music.js').Tone} Tone */

const LOOKAHEAD = 0.1;
const GONG_GAP = 2.5;
/** Seconds between crossing chimes; busy full-stack days chime now and then, not on every commit. */
export const CHIME_GAP = 5;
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
    const f = this.features;
    this.pads = Array.from({ length: f.realms }, (_, r) =>
      f.realms === 1
        ? createPad(ctx, this.bus.pad)
        : createPad(ctx, this.bus.pad, { layers: padAround(realmVoice(r).centre), pan: 0.6 * f.realmX[r], level: 0.75 }),
    );
    this.scheduler = new Scheduler({ random: options.random });
    this.activity = Array.from({ length: f.realms }, () => new Activity(4));
    /** @type {Map<number, Voice[]>} */
    this.voices = new Map();
    this.muted = false;
    this.ending = false;
    this.stats = { notes: 0, dropped: 0, steals: 0, maxVoices: 0, crossings: 0, chimes: 0, notesByRealm: new Array(f.realms).fill(0) };
    /** @type {Map<number, Tone>} */
    this._chimes = new Map();
    /** @type {{ from: number, to: number, at: number } | null} */
    this._crossing = null;
    this._chimeAt = -Infinity;
    this._tally = new Float32Array(this.features.degreeOf.length);
    this._energyAt = -Infinity;
    this._colourAt = -Infinity;
    this._gongAt = -Infinity;
    for (const pad of this.pads) pad.start(ctx.currentTime);
  }

  /**
   * @param {number} index
   * @param {number} now
   */
  commit(index, now) {
    const f = this.features;
    const realm = f.realm[index];
    this.activity[realm].add(1, now);
    this._tally[f.constellation[index]] += 0.5 + f.weight[index];
    if (f.crossFrom[index] >= 0) {
      this._crossing = { from: f.crossFrom[index], to: realm, at: now };
      this.stats.crossings++;
    }
    const note = noteOf(f, index);
    this.scheduler.offer({ index, weight: note.weight, group: note.group, voices: note.tones.length, duration: note.duration, lane: realm });
  }

  /** Runs every animation frame. @param {number} now */
  tick(now) {
    this._apply(this.scheduler.step(now));
    this._chime(now);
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
    for (const pad of this.pads) pad.fade(1, now, 3);
  }

  /** @param {number} now */
  pause(now) {
    if (!this.ending) for (const pad of this.pads) pad.fade(0, now, 1);
  }

  /** Silently forget everything in flight. @param {number} now */
  seek(now) {
    this.ending = false;
    this.scheduler.clear(now, 0.3);
    for (const voices of this.voices.values()) for (const v of voices) v.stop(now + 0.3, 0.3);
    for (const activity of this.activity) activity.reset();
    this._tally.fill(0);
    this._chimes.clear();
    this._crossing = null;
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
    this.pads.forEach((pad, r) => {
      pad.setColour(realmVoice(r).centre, at);
      pad.fade(0, at + 1, 10);
    });
  }

  /** @param {boolean} muted @param {number} now */
  setMuted(muted, now) {
    this.muted = muted;
    const gain = this.bus.master.gain;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL, now, 0.08);
  }

  destroy() {
    for (const pad of this.pads) pad.stop(this.ctx.currentTime);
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
    const chime = this._chimes.get(slot.id);
    if (chime) {
      this._chimes.delete(slot.id);
      this.voices.set(slot.id, [playTone(this.ctx, this.bus.voices, chime, slot.at, 0, density)]);
      this.stats.chimes++;
      return;
    }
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
    this.stats.notesByRealm[note.realm]++;
  }

  /** A full-stack crossing chimes on the next pulse, at most once per CHIME_GAP, when the note-on rate allows. @param {number} now */
  _chime(now) {
    const crossing = this._crossing;
    if (!crossing || this.ending) return;
    if (now - crossing.at > 1) {
      this._crossing = null;
      return;
    }
    if (now - this._chimeAt < CHIME_GAP) return;
    this._crossing = null;
    const f = this.features;
    const tone = crossingChime(crossing.from, crossing.to, f.realmX[crossing.from] ?? 0, f.realmX[crossing.to] ?? 0);
    const at = Math.ceil((now + this.scheduler.lead) / PULSE) * PULSE;
    const { slot, steals } = this.scheduler.reserve(at, 1, tone.delay + tone.duration, { counted: true });
    this._apply({ scheduled: [], steals, dropped: 0 });
    if (!slot) return;
    this._chimeAt = now;
    this._chimes.set(slot.id, tone);
  }

  /** @param {number} now */
  _breathe(now) {
    if (now - this._energyAt >= 0.25) {
      this._energyAt = now;
      const rates = this.activity.map((a) => a.rate(now));
      const total = rates.reduce((sum, r) => sum + r, 0);
      const busiest = Math.max(...rates);
      const energy = 1 - Math.exp(-total / 6);
      // On a combined sky each pad swells with its realm's share of what is happening now.
      this.pads.forEach((pad, r) => pad.setEnergy(busiest > 0 ? (energy * rates[r]) / busiest : 0, now));
    }
    if (!this.ending && now - this._colourAt >= 6) {
      this._colourAt = now;
      const f = this.features;
      const best = new Int32Array(f.realms).fill(-1);
      const most = new Float32Array(f.realms).fill(0.5);
      for (let g = 0; g < this._tally.length; g++) {
        const r = f.realmOf[g];
        if (this._tally[g] > most[r]) {
          most[r] = this._tally[g];
          best[r] = g;
        }
        this._tally[g] *= 0.3;
      }
      best.forEach((g, r) => g >= 0 && this.pads[r].setColour(f.degreeOf[g], now));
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
