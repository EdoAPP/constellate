// @ts-check
// Weekly commit density behind the scrubber's aurora, and the calendar maths around it. Weeks run Monday to Sunday, UTC.

export const DAY = 86400;
export const WEEK = 7 * DAY;

/**
 * @typedef {object} Density
 * @property {number} first  the Monday (unix seconds) that opens bucket 0
 * @property {Int32Array} counts  commits per week, all repositories together
 * @property {number} max
 * @property {Int32Array[]} realms  on a combined sky, commits per week for each repository (they sum to `counts`); otherwise empty
 */

/** Monday 00:00 UTC of the week containing `unix`. @param {number} unix */
export function weekStartOf(unix) {
  const day = Math.floor(unix / DAY);
  const sinceMonday = (((day + 3) % 7) + 7) % 7;
  return (day - sinceMonday) * DAY;
}

/**
 * Commits per week from the first commit's week to the last commit's week. The counts always sum to commits.length.
 * @param {{ at: number, repo?: number }[]} commits ascending by `at`
 * @param {number} [realmCount]  repositories on a combined sky; below 2 means a single-repository sky
 * @returns {Density}
 */
export function buildDensity(commits, realmCount = 0) {
  const split = realmCount >= 2;
  if (commits.length === 0) return { first: 0, counts: new Int32Array(0), max: 0, realms: split ? Array.from({ length: realmCount }, () => new Int32Array(0)) : [] };
  const first = weekStartOf(commits[0].at);
  const weeks = Math.round((weekStartOf(commits[commits.length - 1].at) - first) / WEEK) + 1;
  const counts = new Int32Array(weeks);
  const realms = split ? Array.from({ length: realmCount }, () => new Int32Array(weeks)) : [];
  let max = 0;
  for (const commit of commits) {
    const bucket = Math.round((weekStartOf(commit.at) - first) / WEEK);
    if (++counts[bucket] > max) max = counts[bucket];
    if (split) realms[Math.min(realmCount - 1, Math.max(0, commit.repo ?? 0))][bucket]++;
  }
  return { first, counts, max, realms };
}

/** Which bucket a moment falls in, clamped to the ends. @param {Density} density @param {number} unix */
export function weekIndexAt(density, unix) {
  const last = density.counts.length - 1;
  return Math.max(0, Math.min(last, Math.floor((unix - density.first) / WEEK)));
}

/**
 * Bucket heights in 0..1 for drawing. A square root keeps quiet weeks visible, and a cap near the 95th percentile stops
 * one huge week (an import, a rename) from flattening everything else.
 * @param {Density} density
 */
export function densityHeights(density) {
  const { counts } = density;
  if (counts.length === 0 || density.max === 0) return new Float32Array(counts.length);
  const sorted = Array.from(counts).sort((a, b) => a - b);
  const cap = Math.max(1, sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] * 1.15);
  return Float32Array.from(counts, (count) => Math.sqrt(Math.min(1, count / cap)));
}

/**
 * Each repository's share of the aurora's height: thicknesses that stack to `densityHeights`, then blurred.
 * Blurring is linear, so the stack still follows the smoothed outline of the whole.
 * @param {Density} density
 * @param {number} radius
 */
export function bandHeights(density, radius) {
  const total = densityHeights(density);
  return density.realms.map((counts) => smooth(Float32Array.from(total, (h, i) => (density.counts[i] ? (h * counts[i]) / density.counts[i] : 0)), radius));
}

/** A box blur, so the aurora reads as a soft glow rather than a bar chart. @param {Float32Array} heights @param {number} radius */
export function smooth(heights, radius) {
  const out = new Float32Array(heights.length);
  for (let i = 0; i < heights.length; i++) {
    let sum = 0;
    let weight = 0;
    for (let k = -radius; k <= radius; k++) {
      const j = i + k;
      if (j < 0 || j >= heights.length) continue;
      const w = radius + 1 - Math.abs(k);
      sum += heights[j] * w;
      weight += w;
    }
    out[i] = sum / weight;
  }
  return out;
}

/**
 * The height at an arbitrary moment: cosine interpolation between week centres.
 * @param {Density} density
 * @param {Float32Array} heights
 * @param {number} unix
 */
export function sampleHeight(density, heights, unix) {
  const n = heights.length;
  if (n === 0) return 0;
  const position = (unix - density.first) / WEEK - 0.5;
  if (position <= 0) return heights[0];
  if (position >= n - 1) return heights[n - 1];
  const i = Math.floor(position);
  const t = (1 - Math.cos((position - i) * Math.PI)) / 2;
  return heights[i] + (heights[i + 1] - heights[i]) * t;
}

/** Each 1 January strictly after `start` and not after `end`. @param {number} start @param {number} end */
export function yearTicks(start, end) {
  const ticks = [];
  for (let year = new Date(start * 1000).getUTCFullYear() + 1; ; year++) {
    const time = Date.UTC(year, 0, 1) / 1000;
    if (time > end) break;
    ticks.push({ year, time });
  }
  return ticks;
}
