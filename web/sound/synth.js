// @ts-check
// The Web Audio graph: bell voices, the pad, reverb and the master bus. Works on an AudioContext or an
// OfflineAudioContext, so the offline lab renders exactly what the page plays.
import { rng } from '../core/random.js';
import { TONIC_HZ, pitch } from './music.js';

/** @typedef {import('./music.js').Tone} Tone */

/** Master level before the bus compressor; tuned with the offline lab so dense passages peak near −12 dBFS. */
export const MASTER_LEVEL = 0.24;
const VOICE_LEVEL = 0.16;
const WET = 0.36;

/**
 * @typedef {object} Bus
 * @property {GainNode} voices   bells go here
 * @property {GainNode} pad      the drone goes here
 * @property {GainNode} master   mute and fades
 * @property {AudioNode[]} nodes everything to disconnect on teardown
 */

/**
 * @param {BaseAudioContext} ctx
 * @returns {Bus}
 */
export function createBus(ctx) {
  const voices = ctx.createGain();
  const pad = ctx.createGain();
  const dry = ctx.createGain();
  dry.gain.value = 1 - WET;
  const send = ctx.createGain();
  const reverb = ctx.createConvolver();
  reverb.buffer = impulse(ctx, 3.6);
  const wet = ctx.createGain();
  wet.gain.value = WET * 1.6;
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -22;
  glue.knee.value = 12;
  glue.ratio.value = 3;
  glue.attack.value = 0.02;
  glue.release.value = 0.4;
  const master = ctx.createGain();
  master.gain.value = MASTER_LEVEL;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -9;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.15;
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 5200;
  tone.Q.value = 0.5;

  voices.connect(dry);
  voices.connect(send);
  pad.connect(dry);
  pad.connect(send);
  send.connect(reverb);
  reverb.connect(wet);
  dry.connect(glue);
  wet.connect(glue);
  glue.connect(tone);
  tone.connect(master);
  master.connect(limiter);
  limiter.connect(ctx.destination);
  return { voices, pad, master, nodes: [voices, pad, dry, send, reverb, wet, glue, tone, master, limiter] };
}

/**
 * Decaying stereo noise, darker as it fades, with a short pre-delay. Seeded, so every run sounds the same.
 * @param {BaseAudioContext} ctx
 * @param {number} seconds
 */
export function impulse(ctx, seconds) {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const buffer = ctx.createBuffer(2, length, rate);
  const predelay = Math.floor(rate * 0.025);
  const decay = Math.log(1000) / seconds;
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    const random = rng(0x5eed + ch);
    let low = 0;
    for (let i = predelay; i < length; i++) {
      const t = (i - predelay) / rate;
      const smooth = 0.55 - 0.45 * (t / seconds);
      low += smooth * (random() * 2 - 1 - low);
      data[i] = low * Math.exp(-decay * t);
    }
  }
  return buffer;
}

/**
 * @typedef {object} Voice
 * @property {number} start
 * @property {number} end
 * @property {(t: number, fade?: number) => void} stop  fades out ending at t (or later if t is already past)
 */

/**
 * One bell: a few inharmonic sine partials, each decaying faster the higher it is, with a touch of FM shimmer on
 * the attack, through a soft lowpass and a stereo panner.
 * @param {BaseAudioContext} ctx
 * @param {AudioNode} destination
 * @param {Tone} tone
 * @param {number} at
 * @param {number} pan
 * @param {number} level
 * @returns {Voice}
 */
export function playTone(ctx, destination, tone, at, pan, level) {
  const start = at + tone.delay;
  const end = start + tone.duration;
  const out = ctx.createGain();
  const peak = Math.max(0.0001, tone.gain * level * VOICE_LEVEL);
  out.gain.setValueAtTime(0, start);
  out.gain.linearRampToValueAtTime(peak, start + tone.attack);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = tone.cutoff;
  filter.Q.value = 0.4;
  const panner = ctx.createStereoPanner();
  const clampPan = (/** @type {number} */ p) => Math.max(-1, Math.min(1, p * 0.8));
  const glideTime = tone.glideTime ?? 0.16;
  if (tone.sweep) {
    panner.pan.setValueAtTime(clampPan(tone.sweep[0]), start);
    panner.pan.linearRampToValueAtTime(clampPan(tone.sweep[1]), start + Math.max(glideTime, tone.attack) + 0.2);
  } else {
    panner.pan.value = clampPan(pan);
  }
  filter.connect(out);
  out.connect(panner);
  panner.connect(destination);

  /** @type {OscillatorNode[]} */
  const oscillators = [];
  const nyquistSafe = Math.min(ctx.sampleRate / 2, 9000);
  tone.timbre.partials.forEach(([ratio, amp], k) => {
    const freq = tone.freq * ratio;
    if (freq >= nyquistSafe) return;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(freq * tone.glide, start);
    if (tone.glide !== 1) osc.frequency.exponentialRampToValueAtTime(freq, start + glideTime);
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, start);
    g.gain.setTargetAtTime(0, start + tone.attack, tone.duration / (7 * (1 + 0.9 * k)));
    osc.connect(g);
    g.connect(filter);
    oscillators.push(osc);
  });
  if (tone.timbre.fmIndex > 0 && oscillators.length) {
    const mod = ctx.createOscillator();
    const modFreq = tone.freq * tone.timbre.fmRatio;
    mod.frequency.setValueAtTime(modFreq * tone.glide, start);
    if (tone.glide !== 1) mod.frequency.exponentialRampToValueAtTime(modFreq, start + glideTime);
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(tone.timbre.fmIndex * modFreq, start);
    depth.gain.setTargetAtTime(0, start, 0.35);
    mod.connect(depth);
    depth.connect(oscillators[0].frequency);
    oscillators.push(mod);
  }
  for (const osc of oscillators) {
    osc.start(start);
    osc.stop(end);
  }
  oscillators[0]?.addEventListener('ended', () => panner.disconnect());

  /** @type {Voice} */
  const voice = {
    start,
    end,
    stop(t, fade = 0.04) {
      const now = ctx.currentTime;
      if (Math.max(now, t) <= start) {
        out.gain.cancelScheduledValues(now);
        out.gain.setValueAtTime(0, now);
        stopAll(start);
        voice.end = start;
        return;
      }
      const from = Math.max(now, t - fade, start);
      const until = Math.max(from + 0.01, t);
      if (until >= voice.end) return;
      const held = from >= start + tone.attack ? peak : (peak * (from - start)) / tone.attack;
      out.gain.cancelScheduledValues(from);
      out.gain.setValueAtTime(held, from);
      out.gain.linearRampToValueAtTime(0, until);
      stopAll(until + 0.01);
      voice.end = until;
    },
  };
  /** @param {number} t */
  const stopAll = (t) => {
    for (const osc of oscillators) {
      try {
        osc.stop(t);
      } catch {
        // already stopped
      }
    }
  };
  return voice;
}

/**
 * The drone: detuned tonic and fifth plus one colour tone that drifts to the busiest constellation's degree,
 * through a lowpass that a slow LFO keeps moving. `gate` handles play/pause fades; `setEnergy` breathes with activity.
 * @param {BaseAudioContext} ctx
 * @param {AudioNode} destination
 */
/** @typedef {[number, OscillatorType, number, number]} PadLayer  freq, type, detune cents, gain */

/** The single-repo drone, and realm 0's on a combined sky: D2 twice, A2 and D3. */
/** @type {PadLayer[]} */
export const TONIC_PAD = [
  [TONIC_HZ / 2, 'sawtooth', -6, 0.55],
  [TONIC_HZ / 2, 'triangle', 5, 0.7],
  [(TONIC_HZ * 3) / 4, 'sawtooth', 4, 0.35],
  [TONIC_HZ, 'triangle', -3, 0.4],
];

/**
 * A pad centred on another scale degree: the same shape as TONIC_PAD a few steps away (B2, F♯3, B3 for realm 1).
 * @param {number} centre  scale degree
 * @returns {PadLayer[]}
 */
export function padAround(centre) {
  if (centre === 0) return TONIC_PAD;
  const root = pitch(centre, -1) < 90 ? pitch(centre, 0) : pitch(centre, -1);
  return [
    [root, 'sawtooth', -6, 0.55],
    [root, 'triangle', 5, 0.7],
    [root * 1.5, 'sawtooth', 4, 0.35],
    [root * 2, 'triangle', -3, 0.4],
  ];
}

/**
 * @param {BaseAudioContext} ctx
 * @param {AudioNode} destination
 * @param {{ layers?: PadLayer[], pan?: number, level?: number, colourBase?: number }} [options]
 *   pan: 0 adds no panner; level scales the whole pad; colourBase is the register of the colour tone
 */
export function createPad(ctx, destination, options = {}) {
  const { layers = TONIC_PAD, pan = 0, level: scale = 1, colourBase = 0 } = options;
  const gate = ctx.createGain();
  gate.gain.value = 0;
  const level = ctx.createGain();
  level.gain.value = 0.05 * scale;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 320;
  filter.Q.value = 0.7;
  filter.connect(level);
  level.connect(gate);
  if (pan !== 0) {
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    gate.connect(panner);
    panner.connect(destination);
  } else {
    gate.connect(destination);
  }

  /** @type {OscillatorNode[]} */
  const oscillators = [];
  for (const [freq, type, detune, gain] of layers) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    osc.detune.value = detune;
    const g = ctx.createGain();
    g.gain.value = gain;
    osc.connect(g);
    g.connect(filter);
    oscillators.push(osc);
  }
  const colour = ctx.createOscillator();
  colour.type = 'triangle';
  colour.frequency.value = pitch(2, colourBase);
  const colourGain = ctx.createGain();
  colourGain.gain.value = 0.22;
  colour.connect(colourGain);
  colourGain.connect(filter);
  oscillators.push(colour);

  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.045;
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 110;
  lfo.connect(lfoDepth);
  lfoDepth.connect(filter.frequency);
  const sway = ctx.createOscillator();
  sway.frequency.value = 0.029;
  const swayDepth = ctx.createGain();
  swayDepth.gain.value = 4;
  sway.connect(swayDepth);
  for (const osc of oscillators) swayDepth.connect(osc.detune);
  oscillators.push(lfo, sway);

  let started = false;
  const now = () => ctx.currentTime;
  return {
    /** @param {number} t */
    start(t) {
      if (started) return;
      started = true;
      for (const osc of oscillators) osc.start(t);
    },
    /**
     * @param {number} target  0..1
     * @param {number} t
     * @param {number} seconds  time to (mostly) get there
     */
    fade(target, t, seconds) {
      gate.gain.cancelScheduledValues(Math.max(t, now()));
      gate.gain.setTargetAtTime(target, Math.max(t, now()), Math.max(0.01, seconds / 4));
    },
    /**
     * @param {number} energy  0..1
     * @param {number} t
     */
    setEnergy(energy, t) {
      level.gain.setTargetAtTime(scale * (0.045 + 0.085 * energy), t, 1.2);
      filter.frequency.setTargetAtTime(260 + 1000 * energy, t, 1.5);
    },
    /**
     * @param {number} degree
     * @param {number} t
     */
    setColour(degree, t) {
      colour.frequency.setTargetAtTime(pitch(degree, colourBase), t, 2.5);
    },
    /** @param {number} t */
    stop(t) {
      for (const osc of oscillators) {
        try {
          osc.stop(t);
        } catch {
          // not started
        }
      }
    },
  };
}

/** @typedef {ReturnType<typeof createPad>} Pad */
