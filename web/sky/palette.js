// @ts-check
// Star colours on a temperature scale, chosen by file extension, and a colour for each author.
import { hash32 } from '../core/random.js';

/** @typedef {[number, number, number]} Rgb */

export const FAMILY = Object.freeze({ code: 0, component: 1, prose: 2, config: 3, style: 4, query: 5, script: 6, image: 7, other: 8 });
export const FAMILY_COUNT = 9;
export const FAMILY_NAMES = ['code', 'component', 'prose', 'config', 'style', 'query', 'script', 'image', 'other'];

/** @type {Rgb[]} indexed by family */
export const FAMILY_RGB = [
  [200, 216, 255], // code: blue-white (ts, js)
  [190, 238, 255], // component: cyan-white (tsx, jsx)
  [246, 226, 188], // prose: warm parchment (md, mdx)
  [242, 204, 120], // config: gold (json, yaml, toml)
  [246, 182, 196], // style: rose (css, scss)
  [198, 178, 255], // query: violet (sql)
  [188, 234, 194], // script: pale green (sh, py)
  [206, 212, 224], // image: silver
  [236, 230, 218], // other: neutral
];

/** @type {Record<string, number>} */
const EXTENSIONS = {};
const add = (/** @type {number} */ family, /** @type {string} */ list) => {
  for (const ext of list.split(' ')) EXTENSIONS[ext] = family;
};
add(FAMILY.code, 'ts js mjs cjs mts cts');
add(FAMILY.component, 'tsx jsx');
add(FAMILY.prose, 'md mdx markdown');
add(FAMILY.config, 'json jsonc json5 yaml yml toml');
add(FAMILY.style, 'css scss sass less');
add(FAMILY.query, 'sql');
add(FAMILY.script, 'sh bash zsh fish py');
add(FAMILY.image, 'svg png jpg jpeg gif webp avif ico bmp tif tiff');

/**
 * @param {string} ext lowercased, without the dot
 * @returns {number} a FAMILY value
 */
export function familyOf(ext) {
  return Object.hasOwn(EXTENSIONS, ext) ? EXTENSIONS[ext] : FAMILY.other;
}

/** Slight cool, neutral and warm shades of each family, so a field of one family still looks natural. */
export const SHADES = 3;

/**
 * @param {number} family
 * @param {number} shade 0 (cool) … SHADES − 1 (warm)
 * @returns {Rgb}
 */
export function shadeRgb(family, shade) {
  const [r, g, b] = FAMILY_RGB[family];
  const t = (shade - (SHADES - 1) / 2) * 0.14;
  /** @type {Rgb} */
  const toward = t < 0 ? [170, 196, 255] : [255, 206, 160];
  const k = Math.abs(t);
  return [Math.round(r + (toward[0] - r) * k), Math.round(g + (toward[1] - g) * k), Math.round(b + (toward[2] - b) * k)];
}

/**
 * A stable hue in degrees for an author name.
 * @param {string} name
 */
export function authorHue(name) {
  return hash32(name) % 360;
}

/**
 * @param {string} name
 * @returns {Rgb}
 */
export function authorRgb(name) {
  return hueRgb(authorHue(name));
}

/**
 * The author colour for a hue in degrees.
 * @param {number} hue
 * @returns {Rgb}
 */
export function hueRgb(hue) {
  // Blues read darker than yellows at the same HSL lightness; lift them a little.
  const lift = Math.max(0, Math.cos(((hue - 230) * Math.PI) / 180)) * 0.08;
  return hslToRgb(hue / 360, 0.68, 0.68 + lift);
}

/**
 * @param {Rgb} rgb
 * @param {number} [alpha]
 */
export function css(rgb, alpha = 1) {
  return alpha >= 1 ? `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})` : `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

/**
 * Parses "#rrggbb" or "rgb(a)(…)" into an Rgb, for reading CSS tokens.
 * @param {string} value
 * @param {Rgb} fallback
 * @returns {Rgb}
 */
export function parseColor(value, fallback) {
  const text = value.trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(text);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const fn = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(text);
  if (fn) return [Number(fn[1]), Number(fn[2]), Number(fn[3])];
  return fallback;
}

/**
 * @param {number} h 0..1
 * @param {number} s 0..1
 * @param {number} l 0..1
 * @returns {Rgb}
 */
function hslToRgb(h, s, l) {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (/** @type {number} */ t) => {
    let u = t;
    if (u < 0) u += 1;
    if (u > 1) u -= 1;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return [Math.round(channel(h + 1 / 3) * 255), Math.round(channel(h) * 255), Math.round(channel(h - 1 / 3) * 255)];
}
