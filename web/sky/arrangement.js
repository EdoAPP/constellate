// @ts-check
// Where each realm's disk sits on the screen. A lone realm keeps the original framing; several realms share one
// "world" frame, in units of a disk's radius with y up, laid out as a row, a column or a grid: whichever gives the
// largest disks. Stars, comets and homes live in world units, so a comet can fly from one disk to another.

/** How far a disk's furniture reaches, in disk radii: rim, hour numerals and author homes. */
export const DISK_EXTENT = 1.1;
/** Room between neighbouring disks, in disk radii, for the ornament and the comets that cross. */
export const DISK_GAP = 0.32;
/** The chart keeps clear of this strip at the bottom of the viewport, where the timeline bar sits. */
export const BOTTOM_RESERVE = 110;

/**
 * @typedef {object} Arrangement
 * @property {number} cx  screen position of the world origin, CSS px
 * @property {number} cy
 * @property {number} R   CSS px per world unit: every disk's radius
 * @property {{ x: number, y: number }[]} centers  each realm's disk centre, world units
 * @property {{ x: number, y: number }[]} joints   midpoints between neighbouring disks, for ornaments
 */

/**
 * @param {number} count  realms
 * @param {number} width  CSS px
 * @param {number} height
 * @param {{ top?: number, bottom?: number, margin?: number }} [options]  top: px the overlay keeps at the top
 * @returns {Arrangement}
 */
export function arrange(count, width, height, options = {}) {
  const bottom = options.bottom ?? BOTTOM_RESERVE;
  if (count <= 1) {
    const avail = Math.max(160, height - bottom);
    return { cx: width / 2, cy: avail / 2, R: Math.max(60, 0.44 * Math.min(width, avail)), centers: [{ x: 0, y: 0 }], joints: [] };
  }
  const top = options.top ?? 0;
  const margin = options.margin ?? 12;
  const availW = Math.max(120, width - 2 * margin);
  const availH = Math.max(120, height - bottom - top - margin);
  const cell = 2 * DISK_EXTENT;
  let best = { rows: 1, cols: count, w: 1, h: 1, R: -1 };
  for (let rows = 1; rows <= count; rows++) {
    const cols = Math.ceil(count / rows);
    if ((rows - 1) * cols >= count) continue;
    const w = cols * cell + (cols - 1) * DISK_GAP;
    const h = rows * cell + (rows - 1) * DISK_GAP;
    const R = Math.min(availW / w, availH / h);
    if (R > best.R + 1e-9) best = { rows, cols, w, h, R };
  }
  const { cols, w, h } = best;
  /** @type {{ x: number, y: number }[]} */
  const centers = [];
  /** @type {{ x: number, y: number }[]} */
  const joints = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, count - row * cols);
    const col = i - row * cols;
    const indent = (cols - inRow) * (DISK_EXTENT + DISK_GAP / 2);
    const x = -w / 2 + DISK_EXTENT + indent + col * (cell + DISK_GAP);
    const y = h / 2 - DISK_EXTENT - row * (cell + DISK_GAP);
    if (col > 0) joints.push({ x: x - DISK_EXTENT - DISK_GAP / 2, y });
    centers.push({ x, y });
  }
  if (best.rows > 1 && cols === 1) {
    for (let i = 1; i < count; i++) joints.push({ x: 0, y: (centers[i - 1].y + centers[i].y) / 2 });
  }
  return { cx: width / 2, cy: top + (height - bottom - top) / 2, R: Math.max(40, best.R), centers, joints };
}

/**
 * The view of one realm's disk.
 * @param {Arrangement} arrangement
 * @param {number} realm
 * @param {number} width
 * @param {number} height
 * @returns {import('./chart.js').View}
 */
export function diskView(arrangement, realm, width, height) {
  const { cx, cy, R, centers } = arrangement;
  const c = centers[realm] ?? centers[0];
  return { width, height, cx: cx + c.x * R, cy: cy - c.y * R, R, scale: R / 360 };
}
