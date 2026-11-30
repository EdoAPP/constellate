// @ts-check
// Pre-rendered star, glow, ring and spike sprites, packed into atlases so the sky is drawn with drawImage alone.

/** @typedef {import('./palette.js').Rgb} Rgb */

export const KIND = Object.freeze({ star: 0, glow: 1, ring: 2, spike: 3 });

const STAR_SIZES = [8, 16, 32, 64];
const FX_SIZES = [16, 32, 64, 128];
const PAD = 2;

/**
 * One atlas: a row per colour, a column per kind and size.
 */
export class Atlas {
  /**
   * @param {Rgb[]} colors
   * @param {number[]} kinds  values of KIND
   * @param {number[]} sizes  device pixels, ascending
   */
  constructor(colors, kinds, sizes) {
    this.sizes = sizes;
    this.kinds = kinds;
    const cellsWidth = sizes.reduce((sum, s) => sum + s + PAD, 0);
    const rowHeight = sizes[sizes.length - 1] + PAD;
    this.canvas = document.createElement('canvas');
    this.canvas.width = cellsWidth * kinds.length;
    this.canvas.height = rowHeight * colors.length;
    /** sx of [kindSlot * sizes.length + bucket] */
    this.sx = new Float32Array(kinds.length * sizes.length);
    /** sy of each colour row */
    this.sy = new Float32Array(colors.length);
    const ctx = /** @type {CanvasRenderingContext2D} */ (this.canvas.getContext('2d'));
    let x = 0;
    for (let k = 0; k < kinds.length; k++) {
      for (let b = 0; b < sizes.length; b++) {
        this.sx[k * sizes.length + b] = x;
        x += sizes[b] + PAD;
      }
    }
    for (let row = 0; row < colors.length; row++) {
      this.sy[row] = row * rowHeight;
      for (let k = 0; k < kinds.length; k++) {
        for (let b = 0; b < sizes.length; b++) {
          const size = sizes[b];
          paint(ctx, kinds[k], colors[row], this.sx[k * sizes.length + b] + size / 2, this.sy[row] + size / 2, size);
        }
      }
    }
  }

  /**
   * The smallest bucket at least `devicePixels` wide (or the largest).
   * @param {number} devicePixels
   */
  bucket(devicePixels) {
    const sizes = this.sizes;
    for (let b = 0; b < sizes.length - 1; b++) if (sizes[b] >= devicePixels) return b;
    return sizes.length - 1;
  }

  /**
   * Draws sprite `kindSlot` (index into the kinds given at construction) of colour `row`, centred, `size` CSS px wide.
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} kindSlot
   * @param {number} row
   * @param {number} x
   * @param {number} y
   * @param {number} size
   * @param {number} dpr
   */
  draw(ctx, kindSlot, row, x, y, size, dpr) {
    const b = this.bucket(size * dpr);
    const s = this.sizes[b];
    ctx.drawImage(this.canvas, this.sx[kindSlot * this.sizes.length + b], this.sy[row], s, s, x - size / 2, y - size / 2, size, size);
  }
}

/** @param {Rgb[]} colors */
export function starAtlas(colors) {
  return new Atlas(colors, [KIND.star], STAR_SIZES);
}

/** @param {Rgb[]} colors */
export function fxAtlas(colors) {
  return new Atlas(colors, [KIND.glow, KIND.ring, KIND.spike], FX_SIZES);
}

/**
 * @param {Rgb} rgb
 * @param {number} toWhite 0..1
 * @param {number} alpha
 */
function tone(rgb, toWhite, alpha) {
  const mix = (/** @type {number} */ c) => Math.round(c + (255 - c) * toWhite);
  return `rgba(${mix(rgb[0])}, ${mix(rgb[1])}, ${mix(rgb[2])}, ${alpha})`;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} kind
 * @param {Rgb} rgb
 * @param {number} cx
 * @param {number} cy
 * @param {number} size
 */
export function paint(ctx, kind, rgb, cx, cy, size) {
  const r = size / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - r, cy - r, size, size);
  ctx.clip();
  if (kind === KIND.star) {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, tone(rgb, 0.85, 1));
    g.addColorStop(0.09, tone(rgb, 0.55, 0.95));
    g.addColorStop(0.2, tone(rgb, 0.1, 0.5));
    g.addColorStop(0.36, tone(rgb, 0, 0.14));
    g.addColorStop(0.62, tone(rgb, 0, 0.035));
    g.addColorStop(1, tone(rgb, 0, 0));
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, size, size);
  } else if (kind === KIND.glow) {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, tone(rgb, 0.3, 0.6));
    g.addColorStop(0.16, tone(rgb, 0.1, 0.3));
    g.addColorStop(0.42, tone(rgb, 0, 0.08));
    g.addColorStop(1, tone(rgb, 0, 0));
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, size, size);
  } else if (kind === KIND.ring) {
    const line = Math.max(1, size / 40);
    ctx.strokeStyle = tone(rgb, 0.2, 0.18);
    ctx.lineWidth = line * 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r - line * 2.5, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.strokeStyle = tone(rgb, 0.35, 0.9);
    ctx.lineWidth = line;
    ctx.stroke();
  } else {
    const thin = Math.max(0.75, size / 90);
    for (const vertical of [false, true]) {
      const g = vertical ? ctx.createLinearGradient(cx, cy - r, cx, cy + r) : ctx.createLinearGradient(cx - r, cy, cx + r, cy);
      g.addColorStop(0, tone(rgb, 0.5, 0));
      g.addColorStop(0.5, tone(rgb, 0.7, 0.85));
      g.addColorStop(1, tone(rgb, 0.5, 0));
      ctx.fillStyle = g;
      if (vertical) ctx.fillRect(cx - thin / 2, cy - r, thin, size);
      else ctx.fillRect(cx - r, cy - thin / 2, size, thin);
    }
  }
  ctx.restore();
}
