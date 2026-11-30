// @ts-check
// Where each directory sits on the sky. Shared by the renderer (placement) and sound (stereo pan).
// Frozen: change it only through the coordinator.

/** @typedef {import('./history.js').RepoHistory} RepoHistory */

/**
 * One disk on the chart: the whole sky for a single repository, one hemisphere per repository on a combined sky.
 * @typedef {object} Realm
 * @property {number} id     index in SkyMap.realms; on a combined sky, also the index into history.repos
 * @property {string} name   repository name
 * @property {number} files  FileNodes in this realm, over the whole history
 * @property {number} x      horizontal centre of the realm's disk, -1 (leftmost) … 1 (rightmost), 0 when alone;
 *   realms sit left to right in id order, evenly spaced
 */

/**
 * @typedef {object} Constellation
 * @property {number} id     index in SkyMap.constellations
 * @property {number} realm  Realm.id
 * @property {string} key    directory prefix ("apps/core-ledger"), or "." for files at the repo root; on a combined sky
 *   prefixed with the repository name ("fms/apps/core-ledger"), and the repository's root files are keyed by its bare name ("fms")
 * @property {string} label  last segment of the directory part of key, for display ("core-ledger"); "" for a pole
 * @property {number} files  FileNodes that belong to it, over the whole history
 * @property {number} angle  centre of its sector in radians within its realm's disk, math convention (0 = east, π/2 = north, y up)
 * @property {number} span   sector width in radians; 0 for a pole (a realm's root files), which sits at that disk's centre
 * @property {number} pan    stereo position -1 (left) … 1 (right); see panOf
 */

/**
 * @typedef {object} SkyMap
 * @property {Realm[]} realms                  one per repository, in chart order
 * @property {Constellation[]} constellations  realm by realm; within a realm, its pole first when present, then by key in
 *   code-point order; a realm's sectors run clockwise from north in that order and cover its full circle
 * @property {Int32Array} constellationOfFile  FileNode.id → Constellation.id
 */

/** A group holding more than this share of its realm's files is split into its subdirectories. */
export const SPLIT_SHARE = 0.3;
/** Constellation keys are at most this many directory segments deep, not counting a combined sky's repository prefix. */
export const MAX_DEPTH = 2;
export const MIN_SPAN = (2 * Math.PI) / 180;

/**
 * @param {RepoHistory} history
 * @returns {SkyMap}
 */
export function chartSky(history) {
  const combined = history.repos !== undefined;
  const metas = history.repos ?? [history.repo];
  const count = metas.length;
  /** @type {Realm[]} */
  const realms = metas.map((meta, id) => ({ id, name: meta.name, files: 0, x: count === 1 ? 0 : -1 + (2 * id) / (count - 1) }));
  /** @type {Constellation[]} */
  const constellations = [];
  const constellationOfFile = new Int32Array(history.files.length);

  for (const realm of realms) {
    const ids = history.files.filter((f) => (combined ? f.repo === realm.id : true)).map((f) => f.id);
    realm.files = ids.length;
    const segments = ids.map((id) => {
      const dir = history.files[id].dir;
      const parts = dir === '.' ? [] : dir.split('/');
      return combined ? parts.slice(1) : parts;
    });
    const groups = groupRealm(segments);
    const keys = [...groups.keys()].sort((a, b) => (a === '.' ? -1 : b === '.' ? 1 : a < b ? -1 : a > b ? 1 : 0));
    const ringKeys = keys.filter((k) => k !== '.');
    const totalWeight = ringKeys.reduce((sum, k) => sum + Math.sqrt(/** @type {number[]} */ (groups.get(k)).length), 0);
    const free = Math.max(0, 2 * Math.PI - ringKeys.length * MIN_SPAN);
    const minSpan = ringKeys.length * MIN_SPAN > 2 * Math.PI ? (2 * Math.PI) / ringKeys.length : MIN_SPAN;

    let cursor = Math.PI / 2;
    for (const key of keys) {
      const members = /** @type {number[]} */ (groups.get(key));
      const id = constellations.length;
      let angle = 0;
      let span = 0;
      if (key !== '.') {
        span = minSpan + (totalWeight > 0 ? (free * Math.sqrt(members.length)) / totalWeight : 0);
        angle = normalizeAngle(cursor - span / 2);
        cursor -= span;
      }
      const fullKey = combined ? (key === '.' ? realm.name : `${realm.name}/${key}`) : key;
      const ring = span === 0 ? 0 : Math.cos(angle);
      constellations.push({
        id,
        realm: realm.id,
        key: fullKey,
        label: key === '.' ? '' : key.slice(key.lastIndexOf('/') + 1),
        files: members.length,
        angle,
        span,
        pan: count === 1 ? ring : clamp(0.6 * realm.x + 0.4 * ring, -1, 1),
      });
      for (const member of members) constellationOfFile[ids[member]] = id;
    }
  }
  return { realms, constellations, constellationOfFile };
}

/**
 * Stereo position for a constellation, -1 (left) … 1 (right): its side of the sky, then of its realm's disk.
 * @param {Constellation} c
 */
export function panOf(c) {
  return c.pan;
}

/**
 * Groups one realm's files (given as directory segments relative to the realm root) into constellations.
 * @param {string[][]} segments
 * @returns {Map<string, number[]>} key ("." for root files) → indexes into `segments`
 */
function groupRealm(segments) {
  const total = segments.length;
  const depthOf = new Int32Array(total).fill(1);
  const keyOf = (/** @type {number} */ i) => (segments[i].length === 0 ? '.' : segments[i].slice(0, depthOf[i]).join('/'));
  const all = segments.map((_, i) => i);
  let groups = groupBy(all, keyOf);
  const unsplittable = new Set(['.']);
  for (;;) {
    let target = '';
    let targetSize = 0;
    for (const [key, members] of groups) {
      if (unsplittable.has(key) || key.split('/').length >= MAX_DEPTH) continue;
      if (members.length > total * SPLIT_SHARE && members.length > targetSize) {
        target = key;
        targetSize = members.length;
      }
    }
    if (!target) break;
    const members = /** @type {number[]} */ (groups.get(target));
    const deeper = members.filter((i) => segments[i].length > depthOf[i]);
    const children = new Set(deeper.map((i) => segments[i][depthOf[i]]));
    if (children.size < 2) {
      unsplittable.add(target);
      continue;
    }
    for (const i of deeper) depthOf[i] += 1;
    groups = groupBy(all, keyOf);
  }
  return groups;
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

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
