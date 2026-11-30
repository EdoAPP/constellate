// @ts-check
// Pure musical mapping: history → per-commit features → notes. No Web Audio here.
import { panOf } from '../core/sky-map.js';

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../core/sky-map.js').SkyMap} SkyMap */

/** D major pentatonic: D E F♯ A B, as semitones above the tonic. */
export const SCALE = [0, 2, 4, 7, 9];
/** D3, the tonic of the lowest bell register. */
export const TONIC_HZ = 146.832;
/** Registers, low to high: big commits sound in 0 (D3–B3), small ones in 2 (D5–B5). */
export const REGISTERS = 3;
export const CHORD_FILES = 20;

/**
 * @typedef {object} Timbre
 * @property {[number, number][]} partials  [frequency ratio, amplitude]; slightly inharmonic for a glassy ring
 * @property {number} fmRatio
 * @property {number} fmIndex
 */

/** One small set of bell colours; each author gets one, keyed by id. */
/** @type {Timbre[]} */
export const AUTHOR_TIMBRES = [
  { partials: [[1, 1], [2.004, 0.3], [3.011, 0.09]], fmRatio: 1, fmIndex: 0.35 }, // glass harmonica
  { partials: [[1, 1], [3.984, 0.2], [2.001, 0.1]], fmRatio: 4, fmIndex: 0.15 }, // celesta
  { partials: [[1, 1], [2.756, 0.22], [5.404, 0.05]], fmRatio: 1.414, fmIndex: 0.25 }, // small bell
  { partials: [[1, 1], [2.0, 0.18], [4.012, 0.07]], fmRatio: 0.5, fmIndex: 0.4 }, // soft vibraphone
  { partials: [[1, 1], [1.502, 0.12], [3.006, 0.1]], fmRatio: 2, fmIndex: 0.2 }, // music box
];

/** A second family for the second realm of a combined sky: rounder tines and mallets. */
/** @type {Timbre[]} */
export const TINE_TIMBRES = [
  { partials: [[1, 1], [2.0, 0.05]], fmRatio: 1, fmIndex: 0.75 }, // electric-piano tine
  { partials: [[1, 1], [3.93, 0.1]], fmRatio: 1, fmIndex: 0.25 }, // soft mallet
  { partials: [[1, 1], [5.92, 0.04], [2.0, 0.08]], fmRatio: 3, fmIndex: 0.15 }, // kalimba
  { partials: [[1, 1], [2.0, 0.14], [3.0, 0.05]], fmRatio: 2, fmIndex: 0.3 }, // wooden flute
];

/**
 * How each realm of a combined sky speaks. All share D major pentatonic; each centres its constellations on a
 * different degree (realm 1 on B, the relative minor, just below D) and has its own family of timbres.
 * A single-repo sky is realm 0, which is the original mapping.
 * @typedef {object} RealmVoice
 * @property {number} centre      scale degree of the realm's pole
 * @property {Timbre[]} timbres   one per author, keyed by id
 * @property {number} length      multiplier on note durations
 * @property {number} level       multiplier on note gain
 */
/** @type {RealmVoice[]} */
export const REALM_VOICES = [
  { centre: 0, timbres: AUTHOR_TIMBRES, length: 1, level: 1 },
  { centre: -1, timbres: TINE_TIMBRES, length: 0.8, level: 1.25 },
  { centre: 2, timbres: AUTHOR_TIMBRES, length: 0.9, level: 1 },
  { centre: -2, timbres: TINE_TIMBRES, length: 0.9, level: 1.25 },
];

/** @param {number} realm */
export const realmVoice = (realm) => REALM_VOICES[realm % REALM_VOICES.length];

/** @type {Timbre} */
export const GONG_TIMBRE = { partials: [[1, 1], [1.987, 0.32], [2.921, 0.18], [4.07, 0.07]], fmRatio: 0.71, fmIndex: 0.3 };

/**
 * Per-commit features, precomputed once into typed arrays.
 * @typedef {object} Features
 * @property {number} count
 * @property {Int32Array} constellation  dominant constellation: the one with the most changes
 * @property {Int32Array} files          changes in the commit
 * @property {Float64Array} size         log size score combining lines and files
 * @property {Uint8Array} register       0 (low, big) … REGISTERS - 1 (high, small)
 * @property {Float32Array} weight       0..1, rank of size within the repo; used for priority and loudness
 * @property {Float32Array} brightness   0 (all deletions) … 1 (all additions)
 * @property {Float32Array} renames      share of changes that are renames
 * @property {Int32Array} author
 * @property {Int32Array} realm          the commit's realm (repository); 0 on a single-repo sky
 * @property {Int8Array} crossFrom       the realm the author's previous commit was in, when it differs; else -1
 * @property {number} realms             how many realms the sky has
 * @property {Float32Array} realmX       Realm.id → horizontal centre, -1..1
 * @property {Int8Array} degreeOf        Constellation.id → scale degree, centre … centre + 4 of its realm
 * @property {Int32Array} realmOf        Constellation.id → Realm.id
 * @property {Float32Array} panOf        Constellation.id → -1..1
 */

/**
 * The commit's size as one number: grows with both lines and files.
 * @param {number} files
 * @param {number} lines
 */
export function sizeScore(files, lines) {
  return Math.log2(1 + lines) + 1.5 * Math.log2(1 + files);
}

/**
 * Stable scale degree per constellation. A realm's pole sits on its centre (the tonic on a single-repo sky); ring
 * constellations step up the scale in sky order, so a sweep across neighbouring sectors sounds like a run.
 * @param {SkyMap} sky
 * @returns {Int8Array}
 */
export function scaleDegrees(sky) {
  const degrees = new Int8Array(sky.constellations.length);
  const ring = new Int32Array(Math.max(1, sky.realms?.length ?? 1));
  for (const c of sky.constellations) {
    const realm = c.realm ?? 0;
    degrees[c.id] = realmVoice(realm).centre + (c.span === 0 ? 0 : ring[realm]++ % SCALE.length);
  }
  return degrees;
}

/**
 * For each commit, the realm of the same author's previous commit when it was a different realm (a full-stack
 * crossing), else -1. Always -1 on a single-repo sky.
 * @param {RepoHistory} history
 * @returns {Int8Array}
 */
export function crossings(history) {
  const out = new Int8Array(history.commits.length).fill(-1);
  if (!history.repos) return out;
  /** @type {Map<number, number>} */
  const last = new Map();
  history.commits.forEach((c, i) => {
    const realm = c.repo ?? 0;
    const previous = last.get(c.author);
    if (previous !== undefined && previous !== realm) out[i] = previous;
    last.set(c.author, realm);
  });
  return out;
}

/**
 * Frequency of a scale degree (may exceed the scale length or be negative) in a register.
 * @param {number} degree
 * @param {number} register  0 = D3 octave
 */
export function pitch(degree, register) {
  const octave = Math.floor(degree / SCALE.length);
  const step = degree - octave * SCALE.length;
  return TONIC_HZ * 2 ** (register + octave + SCALE[step] / 12);
}

/**
 * Register boundaries from the repo's own size distribution, so every repo uses all three registers:
 * the biggest fifth sound low, the smallest two fifths high.
 * @param {Float64Array} sizes
 * @returns {[number, number]}
 */
export function registerThresholds(sizes) {
  if (sizes.length === 0) return [Infinity, Infinity];
  const sorted = Float64Array.from(sizes).sort();
  const at = (/** @type {number} */ q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return [at(0.8), at(0.4)];
}

/**
 * @param {number} size
 * @param {[number, number]} thresholds  from registerThresholds
 * @returns {number} 0 (low) … 2 (high)
 */
export function registerOf(size, thresholds) {
  if (size >= thresholds[0]) return 0;
  if (size >= thresholds[1]) return 1;
  return 2;
}

/**
 * @param {RepoHistory} history
 * @param {SkyMap} sky
 * @returns {Features}
 */
export function analyze(history, sky) {
  const commits = history.commits;
  const count = commits.length;
  const groups = sky.constellations.length;
  const constellation = new Int32Array(count);
  const files = new Int32Array(count);
  const size = new Float64Array(count);
  const brightness = new Float32Array(count);
  const renames = new Float32Array(count);
  const author = new Int32Array(count);
  const tally = new Int32Array(Math.max(1, groups));
  /** @type {number[]} */
  const touched = [];

  for (let i = 0; i < count; i++) {
    const commit = commits[i];
    let lines = 0;
    let adds = 0;
    let dels = 0;
    let renamed = 0;
    let best = 0;
    let bestCount = 0;
    for (const change of commit.changes) {
      lines += change.add + change.del;
      adds += change.add + (change.kind === 'A' ? 1 : 0);
      dels += change.del + (change.kind === 'D' ? 1 : 0);
      if (change.kind === 'R') renamed++;
      const g = sky.constellationOfFile[change.file] ?? 0;
      if (tally[g] === 0) touched.push(g);
      const n = ++tally[g];
      if (n > bestCount || (n === bestCount && g < best)) {
        best = g;
        bestCount = n;
      }
    }
    for (const g of touched) tally[g] = 0;
    touched.length = 0;
    const n = commit.changes.length;
    constellation[i] = best;
    files[i] = n;
    size[i] = sizeScore(n, lines);
    brightness[i] = adds + dels > 0 ? adds / (adds + dels) : 0.5;
    renames[i] = n > 0 ? renamed / n : 0;
    author[i] = commit.author;
  }

  const realms = Math.max(1, sky.realms?.length ?? 1);
  const realm = Int32Array.from(commits, (c) => c.repo ?? 0);
  const register = new Uint8Array(count);
  const weight = new Float32Array(count);
  for (let r = 0; r < realms; r++) {
    const members = [];
    for (let i = 0; i < count; i++) if (realm[i] === r) members.push(i);
    const thresholds = registerThresholds(Float64Array.from(members, (i) => size[i]));
    for (const i of members) register[i] = registerOf(size[i], thresholds);
    const order = members.slice().sort((a, b) => size[a] - size[b]);
    for (let k = 0; k < order.length; k++) weight[order[k]] = order.length > 1 ? k / (order.length - 1) : 1;
  }

  return {
    count,
    constellation,
    files,
    size,
    register,
    weight,
    brightness,
    renames,
    author,
    realm,
    crossFrom: crossings(history),
    realms,
    realmX: Float32Array.from(sky.realms ?? [{ x: 0 }], (r) => r.x),
    degreeOf: scaleDegrees(sky),
    realmOf: Int32Array.from(sky.constellations, (c) => c.realm ?? 0),
    panOf: Float32Array.from(sky.constellations, (c) => panOf(c)),
  };
}

/**
 * @typedef {object} Tone
 * @property {number} freq
 * @property {Timbre} timbre
 * @property {number} gain      relative, before the bus
 * @property {number} attack    seconds
 * @property {number} duration  seconds until silent
 * @property {number} cutoff    lowpass, Hz
 * @property {number} delay     seconds after the note's start
 * @property {number} glide     start at freq × glide and slide to freq; 1 for none
 * @property {number} [glideTime]      seconds the glide takes; default 0.16
 * @property {[number, number]} [sweep]  pan from → to over the attack and glide, instead of the note's pan
 */

/**
 * @typedef {object} Note
 * @property {number} index     commit index
 * @property {number} realm
 * @property {number} group     constellation id
 * @property {number} degree
 * @property {number} register
 * @property {number} pan
 * @property {number} weight
 * @property {boolean} chord
 * @property {number} duration  longest tone, seconds
 * @property {Tone[]} tones
 */

const DURATION_BY_REGISTER = [5.5, 4.2, 3.2];

/**
 * The note a commit plays.
 * @param {Features} f
 * @param {number} i  commit index
 * @returns {Note}
 */
export function noteOf(f, i) {
  const group = f.constellation[i];
  const realm = f.realm[i];
  const voice = realmVoice(realm);
  const degree = f.degreeOf[group] ?? voice.centre;
  const chord = f.files[i] >= CHORD_FILES;
  const register = chord ? 0 : f.register[i];
  const weight = f.weight[i];
  const bright = f.brightness[i];
  const family = voice.timbres;
  const timbre = family[((f.author[i] % family.length) + family.length) % family.length];
  const cutoff = Math.min(3800, (900 + 2600 * bright) * (register === 2 ? 1.1 : 1));
  const glide = f.renames[i] > 0.5 ? pitch(degree + 1, register) / pitch(degree, register) : 1;
  const attack = [0.03, 0.018, 0.01][register];
  const duration = DURATION_BY_REGISTER[register] * voice.length;
  const loud = (0.55 + 0.45 * weight) * voice.level;
  const brighten = (/** @type {Timbre} */ t) => ({
    ...t,
    partials: t.partials.map(([r, a], k) => /** @type {[number, number]} */ ([r, k === 0 ? a : a * (0.45 + 1.1 * bright)])),
    fmIndex: t.fmIndex * (0.5 + bright),
  });

  /** @type {Tone[]} */
  const tones = [];
  if (chord) {
    [0, 2, 4].forEach((step, k) =>
      tones.push({ freq: pitch(degree + step, 0), timbre: brighten(timbre), gain: loud * 0.62, attack: 0.04, duration: 6.5 * voice.length, cutoff, delay: k * 0.035, glide }),
    );
    tones.push({ freq: pitch(voice.centre, -1), timbre: GONG_TIMBRE, gain: 0.5, attack: 0.09, duration: 8, cutoff: 520, delay: 0, glide: 1 });
  } else {
    tones.push({ freq: pitch(degree, register), timbre: brighten(timbre), gain: loud, attack, duration, cutoff, delay: 0, glide });
  }
  return {
    index: i,
    realm,
    group,
    degree,
    register,
    pan: f.panOf[group] ?? 0,
    weight,
    chord,
    duration: Math.max(...tones.map((t) => t.delay + t.duration)),
    tones,
  };
}

/**
 * The chime for a full-stack crossing: a soft glass tone rising a fourth onto the destination realm's centre while
 * it travels across the stereo field from one realm's side to the other's.
 * @param {number} from  realm
 * @param {number} to    realm
 * @param {number} fromX  pan of the realm it leaves
 * @param {number} toX    pan of the realm it reaches
 * @returns {Tone}
 */
export function crossingChime(from, to, fromX, toX) {
  void from;
  const centre = realmVoice(to).centre;
  return {
    freq: pitch(centre, 1),
    timbre: { partials: [[1, 1], [2.004, 0.18], [3.011, 0.04]], fmRatio: 1, fmIndex: 0.1 },
    gain: 0.34,
    attack: 0.12,
    duration: 3,
    cutoff: 2200,
    delay: 0,
    glide: pitch(centre - 2, 1) / pitch(centre, 1),
    glideTime: 0.55,
    sweep: [fromX, toX],
  };
}

/**
 * The closing chord: the tonic triad spread over three octaves, with a gong underneath.
 * @returns {Tone[]}
 */
export function finalChord() {
  const glass = AUTHOR_TIMBRES[0];
  return [
    { freq: TONIC_HZ / 2, timbre: GONG_TIMBRE, gain: 0.6, attack: 0.15, duration: 11, cutoff: 520, delay: 0, glide: 1 },
    ...[0, 3, 5, 7, 10].map((degree, k) => ({
      freq: pitch(degree, 0),
      timbre: glass,
      gain: 0.5 - k * 0.04,
      attack: 0.05,
      duration: 10 - k * 0.6,
      cutoff: 2600,
      delay: 0.06 * k,
      glide: 1,
    })),
  ];
}
