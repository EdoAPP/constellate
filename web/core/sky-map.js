// @ts-check
// Where each directory sits on the sky. Shared by the renderer (placement) and sound (stereo pan).
// Frozen: change it only through the coordinator.

/** @typedef {import('./history.js').RepoHistory} RepoHistory */

/**
 * @typedef {object} Constellation
 * @property {number} id     index in SkyMap.constellations
 * @property {string} key    directory prefix ("apps/core-ledger"), or "." for files at the repo root
 * @property {string} label  last segment of key for display ("core-ledger"); "" for "."
 * @property {number} files  FileNodes that belong to it, over the whole history
 * @property {number} angle  centre of its sector in radians, math convention (0 = east, π/2 = north, y up)
 * @property {number} span   sector width in radians; 0 for ".", which sits at the pole (the centre)
 */

/**
 * @typedef {object} SkyMap
 * @property {Constellation[]} constellations  "." first when present, then by key in code-point order;
 *   sectors run clockwise from north in that order and cover the full circle
 * @property {Int32Array} constellationOfFile  FileNode.id → Constellation.id
 */

/** A group holding more than this share of all files is split into its subdirectories. */
export const SPLIT_SHARE = 0.3;
/** Constellation keys are at most this many directory segments deep. */
export const MAX_DEPTH = 2;
export const MIN_SPAN = (2 * Math.PI) / 180;

/**
 * @param {RepoHistory} history
 * @returns {SkyMap}
 */
export function chartSky(history) {
  const files = history.files;
  const segments = files.map((f) => (f.dir === '.' ? [] : f.dir.split('/')));
  const depthOf = new Int32Array(files.length).fill(1);
  const keyOf = (/** @type {number} */ id) => (segments[id].length === 0 ? '.' : segments[id].slice(0, depthOf[id]).join('/'));

  /** @type {Map<string, number[]>} */
  let groups = groupBy(files.map((f) => f.id), keyOf);
  const unsplittable = new Set(['.']);
  for (;;) {
    let target = '';
    let targetSize = 0;
    for (const [key, ids] of groups) {
      if (unsplittable.has(key) || key.split('/').length >= MAX_DEPTH) continue;
      if (ids.length > files.length * SPLIT_SHARE && ids.length > targetSize) {
        target = key;
        targetSize = ids.length;
      }
    }
    if (!target) break;
    const ids = /** @type {number[]} */ (groups.get(target));
    const deeper = ids.filter((id) => segments[id].length > depthOf[id]);
    const children = new Set(deeper.map((id) => segments[id][depthOf[id]]));
    if (children.size < 2) {
      unsplittable.add(target);
      continue;
    }
    for (const id of deeper) depthOf[id] += 1;
    groups = groupBy(files.map((f) => f.id), keyOf);
  }

  const keys = [...groups.keys()].sort((a, b) => (a === '.' ? -1 : b === '.' ? 1 : a < b ? -1 : a > b ? 1 : 0));
  const ringKeys = keys.filter((k) => k !== '.');
  const weights = ringKeys.map((k) => Math.sqrt(/** @type {number[]} */ (groups.get(k)).length));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  const free = Math.max(0, 2 * Math.PI - ringKeys.length * MIN_SPAN);
  const minSpan = ringKeys.length * MIN_SPAN > 2 * Math.PI ? (2 * Math.PI) / ringKeys.length : MIN_SPAN;

  /** @type {Constellation[]} */
  const constellations = [];
  const constellationOfFile = new Int32Array(files.length);
  let cursor = Math.PI / 2;
  for (const key of keys) {
    const ids = /** @type {number[]} */ (groups.get(key));
    const id = constellations.length;
    let angle = 0;
    let span = 0;
    if (key !== '.') {
      span = minSpan + (totalWeight > 0 ? (free * Math.sqrt(ids.length)) / totalWeight : 0);
      angle = normalizeAngle(cursor - span / 2);
      cursor -= span;
    }
    constellations.push({ id, key, label: key === '.' ? '' : key.slice(key.lastIndexOf('/') + 1), files: ids.length, angle, span });
    for (const fileId of ids) constellationOfFile[fileId] = id;
  }
  return { constellations, constellationOfFile };
}

/**
 * Stereo position for a constellation, -1 (left) … 1 (right).
 * @param {Constellation} c
 */
export function panOf(c) {
  return c.span === 0 ? 0 : Math.cos(c.angle);
}

/**
 * @template T
 * @param {T[]} items
 * @param {(item: T) => string} keyFn
 */
function groupBy(items, keyFn) {
  /** @type {Map<string, T[]>} */
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return map;
}

/** @param {number} a */
function normalizeAngle(a) {
  const twoPi = 2 * Math.PI;
  let r = a % twoPi;
  if (r <= -Math.PI) r += twoPi;
  if (r > Math.PI) r -= twoPi;
  return r;
}
