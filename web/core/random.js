// @ts-check
// Deterministic hashing and randomness, so the same repo always draws the same sky.

/**
 * FNV-1a, 32-bit.
 * @param {string} text
 * @returns {number} unsigned 32-bit integer
 */
export function hash32(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Mulberry32: a seeded generator of floats in [0, 1).
 * @param {number} seed
 * @returns {() => number}
 */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A stable float in [0, 1) for a string, e.g. a jitter for a file path.
 * @param {string} text
 */
export function unit(text) {
  return hash32(text) / 4294967296;
}
