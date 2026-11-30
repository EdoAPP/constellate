// @ts-check
// Where every star sits, in chart coordinates: the chart is the unit disk, y points up (north), angles follow sky-map.js.
// Each constellation's sector is divided among its subdirectories like a treemap in polar coordinates, with gutters, so
// directories read as clusters. Inside a directory, stars sit on a jittered hexagonal lattice, filled from the middle
// outwards in the order files first appeared, so a cluster grows from its core as the history plays.
import { hash32, rng } from '../core/random.js';

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../core/sky-map.js').SkyMap} SkyMap */

/** Radii on the chart, as fractions of its radius. */
export const RADII = Object.freeze({
  /** root files sit inside this */
  pole: 0.085,
  poleRing: 0.115,
  /** sector stars lie between inner and outer */
  inner: 0.155,
  outer: 0.8,
  /** the band between field and ticks holds the constellation names */
  field: 0.815,
  ticks: 0.948,
  rim: 1,
  homes: 1.075,
});

/** Spacing never exceeds this, so a sparse directory still reads as a cluster rather than a scattering. */
export const MAX_SPACING = 0.04;
const FILL = 0.8;
const GUTTER = 0.024;
const GUTTER_DECAY = 0.62;
const JITTER = 0.5;
/** Even a single file next to a huge sibling gets this share of their region, rather than a sliver. */
const MIN_SHARE = 0.04;
const MIN_SPACING = 2e-4;
const MAX_STEPS = 600;
const SHAPE = 2.2;
/** How far, in chart radii, the flow can push a star. */
const WARP = 0.022;
const HEX = Math.sqrt(3) / 2;

/**
 * @typedef {object} SkyLayout
 * @property {Float32Array} x       chart coordinates, in chart radii; y up
 * @property {Float32Array} y
 * @property {Float32Array} cell    spacing to the neighbouring stars of the same directory, in chart radii
 * @property {Int32Array} order     FileNode.id → rank of its first appearance in the history
 * @property {string[]} dirs        every distinct FileNode.dir
 * @property {Int32Array} dirOf     FileNode.id → index into dirs
 * @property {Int32Array} dirStart  dirFiles[dirStart[d] .. dirStart[d + 1]) are the FileNode ids in dirs[d]
 * @property {Int32Array} dirFiles
 */

/**
 * @typedef {object} Region  an annular sector, or the polar disk when `disk`
 * @property {number} mid   centre angle
 * @property {number} half  half the angular width
 * @property {number} r0
 * @property {number} r1
 * @property {boolean} disk
 */

/**
 * @typedef {object} DirNode
 * @property {number[]} files  ids whose dir is exactly this node
 * @property {Map<string, DirNode>} children
 * @property {number} weight   files in the whole subtree
 */

/**
 * @param {RepoHistory} history
 * @param {SkyMap} sky
 * @returns {SkyLayout}
 */
export function layoutSky(history, sky) {
  const files = history.files;
  const n = files.length;
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const cell = new Float32Array(n);
  const order = firstAppearance(history);

  /** @type {Map<string, number>} */
  const dirIndex = new Map();
  /** @type {string[]} */
  const dirs = [];
  const dirOf = new Int32Array(n);
  for (const f of files) {
    let d = dirIndex.get(f.dir);
    if (d === undefined) {
      d = dirs.length;
      dirIndex.set(f.dir, d);
      dirs.push(f.dir);
    }
    dirOf[f.id] = d;
  }
  const dirStart = new Int32Array(dirs.length + 1);
  for (let i = 0; i < n; i++) dirStart[dirOf[i] + 1]++;
  for (let d = 0; d < dirs.length; d++) dirStart[d + 1] += dirStart[d];
  const dirFiles = new Int32Array(n);
  const fill = dirStart.slice(0, dirs.length);
  for (let i = 0; i < n; i++) dirFiles[fill[dirOf[i]]++] = i;

  /** @type {number[][]} */
  const members = sky.constellations.map(() => []);
  for (let i = 0; i < n; i++) members[sky.constellationOfFile[i]].push(i);

  /**
   * @param {number[]} ids
   * @param {Region} region
   * @param {string} seedText
   */
  const placeLeaf = (ids, region, seedText) => {
    ids.sort((a, b) => order[a] - order[b]);
    const spots = latticeSpots(ids.length, region, hash32(seedText));
    const s = spots.spacing;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const jitter = rng(hash32(files[id].path));
      const jx = (jitter() - 0.5) * JITTER * s;
      const jy = (jitter() - 0.5) * JITTER * s;
      // Keep the jitter inside the region; halve it near an edge.
      let k = 1;
      while (k > 0.1 && shapeRadius(region, spots.x[i] + jx * k, spots.y[i] + jy * k, 0) < 0) k /= 2;
      if (k <= 0.1) k = 0;
      x[id] = spots.x[i] + jx * k;
      y[id] = spots.y[i] + jy * k;
      cell[id] = s;
    }
  };

  for (const c of sky.constellations) {
    const ids = members[c.id];
    if (ids.length === 0) continue;
    if (c.span === 0) {
      placeLeaf(ids, { mid: 0, half: Math.PI, r0: 0, r1: RADII.pole, disk: true }, c.key);
      continue;
    }
    const inset = Math.min(c.span * 0.08, 0.6 * (Math.PI / 180));
    const root = buildTree(c.key, ids, files);
    const sector = { mid: c.angle, half: c.span / 2 - inset, r0: RADII.inner, r1: RADII.outer, disk: false };
    partition(root, sector, 0, c.key, placeLeaf);
    warp(ids, sector, hash32(c.key), x, y);
  }

  return { x, y, cell, order, dirs, dirOf, dirStart, dirFiles };
}

/**
 * Bends a sector's stars along a smooth, seeded flow, so the straight cuts between directories become winding dark
 * lanes instead of a grid. The bend fades out towards the sector's edges, so no star leaves it.
 * @param {number[]} ids
 * @param {Region} sector
 * @param {number} seed
 * @param {Float32Array} x
 * @param {Float32Array} y
 */
function warp(ids, sector, seed, x, y) {
  const random = rng(seed);
  const p = Array.from({ length: 4 }, () => random() * Math.PI * 2);
  const f = Array.from({ length: 4 }, () => 8 + random() * 7);
  for (const id of ids) {
    const px = x[id];
    const py = y[id];
    const r = Math.hypot(px, py);
    const room = Math.min((sector.half - Math.abs(wrapAngle(Math.atan2(py, px) - sector.mid))) * r, r - sector.r0, sector.r1 - r);
    const taper = Math.max(0, Math.min(1, room / (2.5 * WARP)));
    if (taper === 0) continue;
    const k = (WARP * taper) / 1.6;
    x[id] = px + k * (Math.sin(f[0] * py + p[0]) + 0.6 * Math.sin(f[1] * (px + 0.6 * py) + p[1]));
    y[id] = py + k * (Math.sin(f[2] * px + p[2]) + 0.6 * Math.sin(f[3] * (py - 0.5 * px) + p[3]));
  }
}

/**
 * Rank of each file's first appearance in the history (a rename's old path counts just before its new one).
 * Files the history never mentions come last, in id order.
 * @param {RepoHistory} history
 */
export function firstAppearance(history) {
  const order = new Int32Array(history.files.length).fill(-1);
  let next = 0;
  for (const commit of history.commits) {
    for (const change of commit.changes) {
      if (change.kind === 'R' && change.from !== undefined && order[change.from] < 0) order[change.from] = next++;
      if (order[change.file] < 0) order[change.file] = next++;
    }
  }
  for (let i = 0; i < order.length; i++) if (order[i] < 0) order[i] = next++;
  return order;
}

/**
 * @param {string} key
 * @param {number[]} ids
 * @param {import('../core/history.js').FileNode[]} files
 */
function buildTree(key, ids, files) {
  /** @returns {DirNode} */
  const node = () => ({ files: [], children: new Map(), weight: 0 });
  const root = node();
  for (const id of ids) {
    const dir = files[id].dir;
    let at = root;
    if (dir !== key && key !== '.') {
      for (const segment of dir.slice(key.length + 1).split('/')) {
        let child = at.children.get(segment);
        if (!child) {
          child = node();
          at.children.set(segment, child);
        }
        at = child;
      }
    }
    at.files.push(id);
  }
  const weigh = (/** @type {DirNode} */ d) => {
    d.weight = d.files.length;
    for (const child of d.children.values()) d.weight += weigh(child);
    return d.weight;
  };
  weigh(root);
  return root;
}

/**
 * @typedef {{ weight: number, name: string, leaf: number[] | null, node: DirNode | null }} Item
 */

/**
 * @param {DirNode} node
 * @param {Region} region
 * @param {number} depth
 * @param {string} path  directory of this node, used to seed its leaves
 * @param {(ids: number[], region: Region, seedText: string) => void} placeLeaf
 */
function partition(node, region, depth, path, placeLeaf) {
  /** @type {Item[]} */
  const items = [];
  if (node.files.length) items.push({ weight: node.files.length, name: '', leaf: node.files, node: null });
  const names = [...node.children.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const name of names) {
    const child = /** @type {DirNode} */ (node.children.get(name));
    items.push({ weight: child.weight, name, leaf: null, node: child });
  }
  split(items, 0, items.length, region, depth, path, placeLeaf);
}

/**
 * Binary split of items[lo .. hi) across `region`, cutting along its longer side. The first items go
 * counter-clockwise (so names run clockwise, like the sectors) and inward.
 * @param {Item[]} items
 * @param {number} lo
 * @param {number} hi
 * @param {Region} region
 * @param {number} depth
 * @param {string} path
 * @param {(ids: number[], region: Region, seedText: string) => void} placeLeaf
 */
function split(items, lo, hi, region, depth, path, placeLeaf) {
  if (hi - lo === 1) {
    const item = items[lo];
    const where = item.name ? `${path}/${item.name}` : path;
    if (item.leaf) placeLeaf(item.leaf, region, where);
    else partition(/** @type {DirNode} */ (item.node), region, depth + 1, where, placeLeaf);
    return;
  }
  let total = 0;
  for (let i = lo; i < hi; i++) total += items[i].weight;
  let cut = lo + 1;
  let sum = items[lo].weight;
  let bestSum = sum;
  let best = Math.abs(sum - total / 2);
  for (let i = lo + 1; i < hi - 1; i++) {
    sum += items[i].weight;
    const miss = Math.abs(sum - total / 2);
    if (miss < best) {
      best = miss;
      cut = i + 1;
      bestSum = sum;
    }
  }
  const share = Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, bestSum / total));
  const gutter = GUTTER * Math.pow(GUTTER_DECAY, depth);
  const rMid = (region.r0 + region.r1) / 2;
  const width = 2 * region.half * rMid;
  const height = region.r1 - region.r0;
  /** @type {Region} */
  let first;
  /** @type {Region} */
  let second;
  if (width >= height) {
    const gap = Math.min(gutter / rMid, 2 * region.half * 0.12);
    const usable = 2 * region.half - gap;
    const a1 = usable * share;
    const a2 = usable - a1;
    const top = region.mid + region.half;
    first = { ...region, mid: top - a1 / 2, half: a1 / 2 };
    second = { ...region, mid: top - a1 - gap - a2 / 2, half: a2 / 2 };
  } else {
    const gap = Math.min(gutter, height * 0.12);
    const rCut = Math.sqrt(region.r0 * region.r0 + share * (region.r1 * region.r1 - region.r0 * region.r0));
    first = { ...region, r1: rCut - gap * share };
    second = { ...region, r0: rCut + gap * (1 - share) };
  }
  split(items, lo, cut, first, depth, path, placeLeaf);
  split(items, cut, hi, second, depth, path, placeLeaf);
}

/**
 * Picks `count` well-spaced spots in `region`: a hexagonal lattice clipped to the region (with a margin),
 * taken from the middle outwards with a slightly ragged front.
 * @param {number} count
 * @param {Region} region
 * @param {number} seed
 * @returns {{ x: Float64Array, y: Float64Array, spacing: number }}
 */
export function latticeSpots(count, region, seed) {
  const random = rng(seed);
  const theta = random() * (Math.PI / 3);
  const area = region.disk ? Math.PI * region.r1 * region.r1 : region.half * (region.r1 * region.r1 - region.r0 * region.r0);
  let spacing = Math.min(MAX_SPACING, Math.sqrt((area * FILL) / (Math.max(1, count) * HEX)));
  const cx = region.disk ? 0 : Math.cos(region.mid) * Math.sqrt((region.r0 * region.r0 + region.r1 * region.r1) / 2);
  const cy = region.disk ? 0 : Math.sin(region.mid) * Math.sqrt((region.r0 * region.r0 + region.r1 * region.r1) / 2);
  const reach = extent(region, cx, cy);

  /** @type {number[]} */
  let px = [];
  /** @type {number[]} */
  let py = [];
  /** @type {number[]} */
  let rank = [];
  for (let attempt = 0; attempt < 40; attempt++) {
    px = [];
    py = [];
    rank = [];
    const e1x = Math.cos(theta) * spacing;
    const e1y = Math.sin(theta) * spacing;
    const e2x = Math.cos(theta + Math.PI / 3) * spacing;
    const e2y = Math.sin(theta + Math.PI / 3) * spacing;
    const steps = Math.min(MAX_STEPS, Math.ceil(reach / (spacing * HEX)) + 1);
    const margin = spacing * 0.3;
    for (let j = -steps; j <= steps; j++) {
      for (let i = -steps; i <= steps; i++) {
        const qx = cx + i * e1x + j * e2x;
        const qy = cy + i * e1y + j * e2y;
        const rho = shapeRadius(region, qx, qy, margin);
        if (rho < 0) continue;
        px.push(qx);
        py.push(qy);
        rank.push(rho + (random() - 0.5) * 0.12);
      }
    }
    if (px.length >= count || spacing <= MIN_SPACING) break;
    spacing = Math.max(MIN_SPACING, spacing * Math.max(0.5, Math.min(0.97, Math.sqrt(px.length / count) * 0.97)));
  }

  const indices = rank.map((_, i) => i).sort((a, b) => rank[a] - rank[b] || a - b);
  const outX = new Float64Array(count);
  const outY = new Float64Array(count);
  const taken = Math.min(count, indices.length);
  for (let k = 0; k < taken; k++) {
    outX[k] = px[indices[k]];
    outY[k] = py[indices[k]];
  }
  // A region too thin for its files (only in degenerate charts): line the rest up along its middle.
  for (let k = taken; k < count; k++) {
    const t = (k - taken + 0.5) / (count - taken) - 0.5;
    const r = region.disk ? region.r1 * 0.5 * Math.abs(t) : (region.r0 + region.r1) / 2;
    const a = region.disk ? t * 4 * Math.PI : region.mid + t * region.half;
    outX[k] = Math.cos(a) * r;
    outY[k] = Math.sin(a) * r;
  }
  return { x: outX, y: outY, spacing };
}

/**
 * Normalised distance from the region's middle (0 at the centre, about 1 at its edge, a rounded-rectangle norm),
 * or −1 when the point lies outside the region shrunk by `margin`.
 * @param {Region} region
 * @param {number} px
 * @param {number} py
 * @param {number} margin
 */
function shapeRadius(region, px, py, margin) {
  const r = Math.hypot(px, py);
  if (region.disk) return r <= region.r1 - margin ? r / region.r1 : -1;
  if (r < region.r0 + margin || r > region.r1 - margin) return -1;
  const d = wrapAngle(Math.atan2(py, px) - region.mid);
  if (Math.abs(d) > region.half - margin / r) return -1;
  const u = d / region.half;
  const v = (2 * (r * r - region.r0 * region.r0)) / (region.r1 * region.r1 - region.r0 * region.r0) - 1;
  return Math.pow(Math.pow(Math.abs(u), SHAPE) + Math.pow(Math.abs(v), SHAPE), 1 / SHAPE);
}

/**
 * Largest distance from (cx, cy) to any point of the region.
 * @param {Region} region
 * @param {number} cx
 * @param {number} cy
 */
function extent(region, cx, cy) {
  if (region.disk) return region.r1;
  let reach = 0;
  for (let k = 0; k <= 16; k++) {
    const a = region.mid - region.half + (2 * region.half * k) / 16;
    for (const r of [region.r0, region.r1]) reach = Math.max(reach, Math.hypot(Math.cos(a) * r - cx, Math.sin(a) * r - cy));
  }
  return reach;
}

/** @param {number} a */
export function wrapAngle(a) {
  const twoPi = 2 * Math.PI;
  let r = a % twoPi;
  if (r <= -Math.PI) r += twoPi;
  if (r > Math.PI) r -= twoPi;
  return r;
}
