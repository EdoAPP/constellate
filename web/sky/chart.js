// @ts-check
// The still parts of the chart: ink, dust, graticule, the graduated rim and the constellation names.
// Shared by the live sky and the postcard; everything takes a View so it draws at any size.
import { hash32, rng } from '../core/random.js';
import { RADII } from './layout.js';
import { css, parseColor } from './palette.js';

/** @typedef {import('./palette.js').Rgb} Rgb */
/** @typedef {import('../core/sky-map.js').SkyMap} SkyMap */
/** @typedef {import('../core/sky-map.js').Constellation} Constellation */

/**
 * @typedef {object} View
 * @property {number} width   CSS px
 * @property {number} height
 * @property {number} cx      chart centre
 * @property {number} cy
 * @property {number} R       chart radius
 * @property {number} scale   R / 360: multiply type sizes and strokes by this
 */

/**
 * @typedef {object} Theme
 * @property {Rgb} sky0
 * @property {Rgb} sky1
 * @property {Rgb} sky2
 * @property {Rgb} parchment
 * @property {Rgb} gold
 * @property {Rgb} ember
 * @property {Rgb} frost
 * @property {Rgb[]} realms  one tint per repository on a combined sky (--realm-0 … --realm-3)
 * @property {string} graticule
 * @property {string} fontDisplay
 * @property {string} fontMono
 */

/**
 * @param {number} width
 * @param {number} height
 * @returns {View}
 */
/** @type {Rgb[]} */
const REALM_TINTS = [
  [168, 197, 255],
  [232, 185, 138],
  [159, 212, 181],
  [201, 176, 255],
];

/**
 * The tint of realm `realm`; tints repeat after four.
 * @param {Theme} theme
 * @param {number} realm
 */
export function realmTint(theme, realm) {
  return theme.realms[realm % theme.realms.length];
}

/** @returns {Theme} */
export function readTheme() {
  const style = getComputedStyle(document.documentElement);
  const token = (/** @type {string} */ name, /** @type {string} */ fallback) => style.getPropertyValue(name).trim() || fallback;
  return {
    sky0: parseColor(token('--sky-0', '#04060d'), [4, 6, 13]),
    sky1: parseColor(token('--sky-1', '#0a1024'), [10, 16, 36]),
    sky2: parseColor(token('--sky-2', '#16204a'), [22, 32, 74]),
    parchment: parseColor(token('--parchment', '#f2e8d5'), [242, 232, 213]),
    gold: parseColor(token('--gold', '#e9c46a'), [233, 196, 106]),
    ember: parseColor(token('--ember', '#e76f51'), [231, 111, 81]),
    frost: parseColor(token('--frost', '#a8c5ff'), [168, 197, 255]),
    realms: REALM_TINTS.map((fallback, i) => parseColor(token(`--realm-${i}`, ''), fallback)),
    graticule: token('--graticule', 'rgba(190, 205, 255, 0.07)'),
    fontDisplay: token('--font-display', 'Georgia, serif'),
    fontMono: token('--font-mono', 'monospace'),
  };
}

/**
 * @param {Rgb} a
 * @param {Rgb} b
 * @param {number} t
 * @returns {Rgb}
 */
export function mix(a, b, t) {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
}

/**
 * Chart coordinates (unit disk, y up) to CSS px.
 * @param {View} view
 * @param {number} angle
 * @param {number} r  in chart radii
 * @returns {[number, number]}
 */
export function polar(view, angle, r) {
  return [view.cx + Math.cos(angle) * r * view.R, view.cy - Math.sin(angle) * r * view.R];
}

/**
 * Deep ink, a horizon glow along the bottom, a faint halo behind each disk and a vignette.
 * @param {CanvasRenderingContext2D} ctx
 * @param {View} view
 * @param {Theme} theme
 * @param {View[]} [disks]  every disk when there are several; by default, the one in `view`
 */
export function paintBackdrop(ctx, view, theme, disks = [view]) {
  const { width: w, height: h } = view;
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, css(theme.sky0));
  sky.addColorStop(0.5, css(mix(theme.sky0, theme.sky1, 0.35)));
  sky.addColorStop(0.86, css(mix(theme.sky0, theme.sky1, 0.85)));
  sky.addColorStop(1, css(mix(theme.sky1, theme.sky2, 0.35)));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(w / 2, h * 1.04);
  ctx.scale(1, 0.32);
  const horizon = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(w, h) * 0.75);
  horizon.addColorStop(0, css(theme.sky2, 0.75));
  horizon.addColorStop(0.45, css(theme.sky2, 0.22));
  horizon.addColorStop(1, css(theme.sky2, 0));
  ctx.fillStyle = horizon;
  ctx.fillRect(-w, -h * 4, w * 2, h * 8);
  ctx.restore();

  for (const { cx, cy, R } of disks) {
    const halo = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.5);
    halo.addColorStop(0, css(theme.sky1, 0.55 / Math.sqrt(disks.length)));
    halo.addColorStop(0.7, css(theme.sky1, 0.18 / Math.sqrt(disks.length)));
    halo.addColorStop(1, css(theme.sky1, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);
  }

  const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.62);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Background stars that carry no data: many faint, a few brighter, and a soft milky band on the far layer.
 * @param {CanvasRenderingContext2D} ctx
 * @param {View} view
 * @param {string} seedText
 * @param {0 | 1} layer  0 far (dense, faint, with the band), 1 near (sparse, a little brighter)
 * @param {Theme} theme
 */
export function paintDust(ctx, view, seedText, layer, theme) {
  const { width: w, height: h } = view;
  const random = rng(hash32(`${seedText}:dust:${layer}`));
  if (layer === 0) {
    // The band: soft clouds along a gentle diagonal wave.
    const tilt = -0.35 + random() * 0.2;
    const phase = random() * Math.PI * 2;
    for (let i = 0; i < 70; i++) {
      const t = random();
      const x = -0.1 * w + t * 1.2 * w;
      const y = h * (0.5 + tilt * (t - 0.5)) + Math.sin(t * 5 + phase) * h * 0.06 + (random() - 0.5) * h * 0.12;
      const r = (0.04 + random() * 0.1) * Math.max(w, h);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const tint = mix(theme.frost, theme.parchment, random());
      g.addColorStop(0, css(tint, 0.016 + random() * 0.014));
      g.addColorStop(1, css(tint, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  }
  const count = Math.round((w * h) / (layer === 0 ? 1100 : 4200));
  for (let i = 0; i < count; i++) {
    const x = random() * w;
    const y = random() * h;
    const m = Math.pow(random(), layer === 0 ? 4 : 3);
    const r = (layer === 0 ? 0.3 : 0.45) + m * (layer === 0 ? 0.7 : 1.1);
    const alpha = (layer === 0 ? 0.1 : 0.16) + m * 0.5;
    const tint = mix(theme.frost, theme.parchment, random());
    ctx.fillStyle = css(mix(tint, [255, 255, 255], 0.4), alpha);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
    if (m > 0.45) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 6);
      g.addColorStop(0, css(tint, alpha * 0.25));
      g.addColorStop(1, css(tint, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - r * 6, y - r * 6, r * 12, r * 12);
    }
  }
}

const ROMAN = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];

/**
 * The chart plate: a darker disk that dims the dust behind it, the graticule, sector boundaries and the graduated rim.
 * @param {CanvasRenderingContext2D} ctx
 * @param {View} view
 * @param {SkyMap} sky
 * @param {Theme} theme
 * @param {{ ink?: boolean, line?: number, realm?: number }} [options]  ink: draw the plate itself; line: base stroke
 *   width in CSS px; realm: draw only that realm's sector boundaries, and leave the top of the rim for its ribbon
 */
export function paintFrame(ctx, view, sky, theme, options = {}) {
  const { cx, cy, R, scale } = view;
  const line = options.line ?? Math.max(0.6, 0.75 * scale);
  const circle = (/** @type {number} */ r) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r * R, 0, 2 * Math.PI);
    ctx.stroke();
  };

  if (options.ink !== false) {
    const plate = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    plate.addColorStop(0, css(mix(theme.sky0, theme.sky1, 0.5), 0.55));
    plate.addColorStop(0.8, css(theme.sky0, 0.62));
    plate.addColorStop(1, css(theme.sky0, 0.78));
    ctx.fillStyle = plate;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, 2 * Math.PI);
    ctx.fill();
  }

  ctx.lineWidth = line;
  ctx.strokeStyle = theme.graticule;
  for (const r of [0.3, 0.45, 0.6]) circle(r);
  ctx.setLineDash([2 * scale, 5 * scale]);
  circle(RADII.inner - 0.012);
  ctx.setLineDash([]);
  circle(RADII.poleRing);

  // Sector boundaries.
  ctx.beginPath();
  for (const c of sky.constellations) {
    if (c.span === 0 || c.span >= 2 * Math.PI - 1e-9 || (options.realm !== undefined && c.realm !== options.realm)) continue;
    const a = c.angle + c.span / 2;
    const [x0, y0] = polar(view, a, RADII.poleRing);
    const [x1, y1] = polar(view, a, RADII.field);
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  }
  ctx.stroke();

  // The rim: a double rule around a graduated band, a degree scale, and hours in Roman numerals outside.
  const strong = css(theme.parchment, 0.2);
  const faint = css(theme.parchment, 0.11);
  ctx.strokeStyle = strong;
  circle(RADII.field);
  circle(RADII.ticks);
  ctx.lineWidth = line * 1.4;
  circle(RADII.rim);
  ctx.lineWidth = line;
  circle(RADII.rim + 0.014);

  const band0 = RADII.rim - 0.016;
  ctx.fillStyle = css(theme.parchment, 0.075);
  ctx.beginPath();
  for (let deg = 0; deg < 360; deg += 10) {
    const a0 = (deg * Math.PI) / 180;
    const a1 = ((deg + 5) * Math.PI) / 180;
    ctx.moveTo(...polar(view, a0, band0));
    ctx.arc(cx, cy, band0 * R, -a0, -a1, true);
    ctx.arc(cx, cy, RADII.rim * R, -a1, -a0, false);
    ctx.closePath();
  }
  ctx.fill();
  ctx.strokeStyle = faint;
  circle(band0);

  ctx.beginPath();
  for (let deg = 0; deg < 360; deg++) {
    const a = (deg * Math.PI) / 180;
    const length = deg % 15 === 0 ? 0.03 : deg % 5 === 0 ? 0.02 : 0.009;
    const [x0, y0] = polar(view, a, band0);
    const [x1, y1] = polar(view, a, band0 - length);
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  }
  ctx.strokeStyle = faint;
  ctx.stroke();

  ctx.fillStyle = css(theme.parchment, 0.3);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `500 ${Math.max(7, 8.5 * scale)}px ${theme.fontDisplay}`;
  for (let hour = options.realm === undefined ? 0 : 1; hour < 12; hour++) {
    // Clockwise from north, like the sectors.
    const a = Math.PI / 2 - (hour * Math.PI) / 6;
    const [x, y] = polar(view, a, RADII.rim + 0.042);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 2 - a + (Math.sin(a) < -0.01 ? Math.PI : 0));
    ctx.fillText(ROMAN[hour], 0, 0);
    ctx.restore();
  }

  // The pole: a small cross-hair.
  ctx.strokeStyle = css(theme.parchment, 0.16);
  ctx.beginPath();
  const arm = RADII.poleRing * R * 0.35;
  ctx.moveTo(cx - arm, cy);
  ctx.lineTo(cx + arm, cy);
  ctx.moveTo(cx, cy - arm);
  ctx.lineTo(cx, cy + arm);
  ctx.stroke();
}

/**
 * @typedef {object} Label
 * @property {number} id        Constellation.id
 * @property {string} text      as drawn; ends in "…" when cut short
 * @property {boolean} whole    the whole name fits
 * @property {'arc' | 'radial'} mode
 * @property {number} size      font px
 * @property {number} tracking  px added after each letter
 * @property {number[]} advances
 * @property {number} width
 * @property {number} angle
 * @property {number} radius    arc: baseline radius; radial: where the text starts (chart radii)
 * @property {{ x: number, y: number, w: number, h: number }} box  bounds in CSS px
 */

const ARC_RADIUS = 0.877;
/** Names too long for their own arc alternate between these two lanes, so each can borrow its neighbours' arc. */
const LANES = [0.902, 0.852];
const RADIAL_START = 0.826;
const RADIAL_END = 0.942;
const PAD = (0.6 * Math.PI) / 180;

/**
 * Fits each constellation's name along its arc of the rim band. Names that do not fit their own arc take one of two
 * staggered lanes and may spread over neighbours with short names; failing that, they run radially.
 * @param {CanvasRenderingContext2D} ctx  for measuring only
 * @param {SkyMap} sky
 * @param {View} view
 * @param {Theme} theme
 * @param {number} [realm]  only this realm's constellations; all by default
 * @returns {Label[]}
 */
export function layoutLabels(ctx, sky, view, theme, realm = -1) {
  const k = Math.min(1.6, Math.max(0.8, view.scale));
  const minSize = 7.5 * k;
  const ring = sky.constellations.filter((c) => c.span > 0 && c.label && (realm < 0 || c.realm === realm));
  const preferred = ring.map((c) => Math.min(13.5 * k, Math.max(minSize, (7.6 + 1.75 * Math.log10(1 + c.files)) * k)));
  const names = ring.map((c) => c.label.toUpperCase());
  /** @type {(Label | null)[]} */
  const wide = ring.map((c, i) => {
    const room = Math.max(0, c.span - 2 * PAD) * ARC_RADIUS * view.R;
    for (let size = preferred[i]; size >= minSize - 1e-9; size -= 0.5) {
      const fit = fitText(ctx, names[i], size, theme, room);
      if (fit.whole) return makeLabel(c, fit, 'arc', size, ARC_RADIUS);
    }
    return null;
  });

  const lane = ring.map(() => 0);
  let run = 0;
  for (let i = 0; i < ring.length; i++) {
    if (wide[i]) run = 0;
    else lane[i] = run++ % 2;
  }

  /** @type {Label[]} */
  const labels = [];
  for (let i = 0; i < ring.length; i++) {
    const c = ring[i];
    let best = wide[i];
    if (!best) {
      // Room on each side: up to the edge of a sector with a name of its own, or halfway to the next name in this lane.
      const roomOn = (/** @type {1 | -1} */ step) => {
        for (let j = (i + step + ring.length) % ring.length, hops = 0; hops < ring.length - 1; j = (j + step + ring.length) % ring.length, hops++) {
          const gap = Math.abs(angleBetween(c.angle, ring[j].angle));
          if (wide[j]) return gap - ring[j].span / 2 - PAD;
          if (lane[j] === lane[i]) return gap / 2 - PAD;
        }
        return Math.PI;
      };
      const half = Math.max(c.span / 2 - PAD, Math.min(roomOn(1), roomOn(-1)));
      const radius = LANES[lane[i]];
      const size = Math.max(6.5 * k, Math.min(preferred[i], 8.5 * k));
      const arc = makeLabel(c, fitText(ctx, names[i], size, theme, 2 * half * radius * view.R), 'arc', size, radius);
      /** @type {Label | null} */
      let radial = null;
      const across = c.span * RADIAL_START * view.R;
      const radialSize = Math.min(size, across * 0.8);
      if (radialSize >= 6.5 * k) radial = makeLabel(c, fitText(ctx, names[i], radialSize, theme, (RADIAL_END - RADIAL_START) * view.R), 'radial', radialSize, RADIAL_START);
      const shown = (/** @type {Label | null} */ l) => (l ? (l.whole ? 1000 : l.text.length - 1) : -1);
      best = shown(radial) > shown(arc) ? radial : arc;
    }
    if (!best || (!best.whole && best.text.length < 4)) continue;
    best.box = labelBox(best, view);
    labels.push(best);
  }
  return labels;
}

/**
 * @param {Constellation} c
 * @param {{ text: string, whole: boolean, tracking: number, advances: number[], width: number }} fit
 * @param {'arc' | 'radial'} mode
 * @param {number} size
 * @param {number} radius
 * @returns {Label}
 */
function makeLabel(c, fit, mode, size, radius) {
  return { id: c.id, text: fit.text, whole: fit.whole, mode, size, tracking: fit.tracking, advances: fit.advances, width: fit.width, angle: c.angle, radius, box: { x: 0, y: 0, w: 0, h: 0 } };
}

/**
 * @param {number} a
 * @param {number} b
 */
function angleBetween(a, b) {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} name
 * @param {number} size
 * @param {Theme} theme
 * @param {number} room  px
 */
function fitText(ctx, name, size, theme, room) {
  ctx.font = labelFont(size, theme);
  const tracking = size * 0.18;
  const measure = (/** @type {string} */ text) => {
    const advances = [...text].map((ch) => ctx.measureText(ch).width + tracking);
    const width = advances.reduce((sum, a) => sum + a, 0) - tracking;
    return { advances, width };
  };
  let text = name;
  let m = measure(text);
  if (m.width <= room) return { text, whole: true, tracking, ...m };
  const chars = [...name];
  for (let keep = chars.length - 1; keep >= 1; keep--) {
    text = `${chars.slice(0, keep).join('').replace(/[-_.\s]+$/, '')}…`;
    m = measure(text);
    if (m.width <= room) return { text, whole: false, tracking, ...m };
  }
  return { text: '', whole: false, tracking, advances: [], width: 0 };
}

/**
 * @param {number} size
 * @param {Theme} theme
 */
function labelFont(size, theme) {
  return `600 ${size}px ${theme.fontDisplay}`;
}

/**
 * Where each letter of a label goes: centre, rotation.
 * @param {Label} label
 * @param {View} view
 * @param {(x: number, y: number, rotation: number, index: number) => void} each
 */
function eachGlyph(label, view, each) {
  if (label.mode === 'arc') {
    const r = label.radius * view.R;
    const top = Math.sin(label.angle) >= 0;
    let offset = 0;
    for (let i = 0; i < label.advances.length; i++) {
      const advance = label.advances[i];
      const along = offset + (advance - label.tracking) / 2;
      const theta = top ? label.angle + label.width / (2 * r) - along / r : label.angle - label.width / (2 * r) + along / r;
      const [x, y] = polar(view, theta, label.radius);
      each(x, y, top ? Math.PI / 2 - theta : -Math.PI / 2 - theta, i);
      offset += advance;
    }
    return;
  }
  const right = Math.cos(label.angle) >= 0;
  const start = right ? RADIAL_START : RADIAL_END;
  const [x0, y0] = polar(view, label.angle, start);
  const rotation = right ? -label.angle : Math.PI - label.angle;
  const ux = Math.cos(rotation);
  const uy = Math.sin(rotation);
  let offset = 0;
  for (let i = 0; i < label.advances.length; i++) {
    const along = offset + (label.advances[i] - label.tracking) / 2;
    each(x0 + ux * along, y0 + uy * along, rotation, i);
    offset += label.advances[i];
  }
}

/**
 * @param {Label} label
 * @param {View} view
 */
function labelBox(label, view) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  eachGlyph(label, view, (x, y) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  });
  const pad = label.size * 1.2;
  return { x: Math.floor(x0 - pad), y: Math.floor(y0 - pad), w: Math.ceil(x1 - x0 + 2 * pad), h: Math.ceil(y1 - y0 + 2 * pad) };
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {Label} label
 * @param {View} view
 * @param {Theme} theme
 * @param {string} fill
 */
export function paintLabel(ctx, label, view, theme, fill) {
  ctx.font = labelFont(label.size, theme);
  ctx.fillStyle = fill;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = [...label.text];
  eachGlyph(label, view, (x, y, rotation, i) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();
  });
}

/**
 * Which constellation's label band (or sector) a point is over, or −1.
 * @param {View} view
 * @param {SkyMap} sky
 * @param {number} x
 * @param {number} y
 * @param {number} r0  inner radius of the band, chart radii
 * @param {number} r1
 * @param {number} [realm]  only this realm's sectors
 */
export function sectorAt(view, sky, x, y, r0, r1, realm = -1) {
  const dx = (x - view.cx) / view.R;
  const dy = (view.cy - y) / view.R;
  const r = Math.hypot(dx, dy);
  if (r < r0 || r > r1) return -1;
  const a = Math.atan2(dy, dx);
  for (const c of sky.constellations) {
    if (c.span === 0 || (realm >= 0 && c.realm !== realm)) continue;
    let d = (a - c.angle) % (2 * Math.PI);
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    if (Math.abs(d) <= c.span / 2) return c.id;
  }
  return -1;
}

/**
 * A ribbon draped over the top of a disk's rim, naming its realm: "HEMISPHÆRIUM · FMS".
 * @param {CanvasRenderingContext2D} ctx
 * @param {View} view
 * @param {string} name
 * @param {Rgb} tint
 * @param {Theme} theme
 */
export function paintRibbon(ctx, view, name, tint, theme) {
  const { cx, cy, R, scale } = view;
  const k = Math.max(0.8, scale);
  const size = 10.5 * k;
  const text = `HEMISPHÆRIUM · ${name.toUpperCase()}`;
  ctx.save();
  ctx.font = labelFont(size, theme);
  const tracking = size * 0.22;
  const advances = [...text].map((ch) => ctx.measureText(ch).width + tracking);
  const width = advances.reduce((sum, a) => sum + a, 0) - tracking;
  const radius = (RADII.ticks + RADII.rim) / 2 + 0.004;
  const half = Math.min(Math.PI * 0.42, (width / 2 + 18 * k) / (radius * R));
  const r0 = radius * R - 9 * k;
  const r1 = radius * R + 9 * k;
  const top = Math.PI / 2;
  const a0 = -(top + half);
  const a1 = -(top - half);
  // The band, with swallow-tailed ends that dip below the rim.
  ctx.beginPath();
  ctx.arc(cx, cy, r1, a0, a1);
  const tipOut = 0.08 * half + (10 * k) / R;
  const [ex, ey] = [cx + Math.cos(a1 + tipOut) * (r0 - 4 * k), cy + Math.sin(a1 + tipOut) * (r0 - 4 * k)];
  ctx.lineTo(cx + Math.cos(a1 + tipOut) * (r1 + 3 * k), cy + Math.sin(a1 + tipOut) * (r1 + 3 * k));
  ctx.lineTo(cx + Math.cos(a1 + tipOut * 0.45) * ((r0 + r1) / 2), cy + Math.sin(a1 + tipOut * 0.45) * ((r0 + r1) / 2));
  ctx.lineTo(ex, ey);
  ctx.arc(cx, cy, r0, a1, a0, true);
  ctx.lineTo(cx + Math.cos(a0 - tipOut) * (r0 - 4 * k), cy + Math.sin(a0 - tipOut) * (r0 - 4 * k));
  ctx.lineTo(cx + Math.cos(a0 - tipOut * 0.45) * ((r0 + r1) / 2), cy + Math.sin(a0 - tipOut * 0.45) * ((r0 + r1) / 2));
  ctx.lineTo(cx + Math.cos(a0 - tipOut) * (r1 + 3 * k), cy + Math.sin(a0 - tipOut) * (r1 + 3 * k));
  ctx.closePath();
  ctx.fillStyle = css(mix(theme.sky0, theme.sky1, 0.6), 0.96);
  ctx.fill();
  ctx.lineWidth = Math.max(0.8, 0.9 * scale);
  ctx.strokeStyle = css(tint, 0.55);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r1 - 2.5 * k, a0, a1);
  ctx.moveTo(cx + Math.cos(a1) * (r0 + 2.5 * k), cy + Math.sin(a1) * (r0 + 2.5 * k));
  ctx.arc(cx, cy, r0 + 2.5 * k, a1, a0, true);
  ctx.strokeStyle = css(tint, 0.22);
  ctx.stroke();
  /** @type {Label} */
  const label = { id: -1, text, whole: true, mode: 'arc', size, tracking, advances, width, angle: top, radius: radius - (size * 0.06) / R, box: { x: 0, y: 0, w: 0, h: 0 } };
  paintLabel(ctx, label, view, theme, css(tint, 0.92));
  ctx.restore();
}

/**
 * A small armillary sphere, set between two disks.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {Theme} theme
 */
export function paintArmillary(ctx, x, y, r, theme) {
  ctx.save();
  ctx.lineWidth = Math.max(0.8, r / 42);
  const gold = css(theme.gold, 0.5);
  const faint = css(theme.parchment, 0.22);
  ctx.strokeStyle = gold;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.strokeStyle = faint;
  for (const [rx, ry, tilt] of [[r, r * 0.32, -0.42], [r, r * 0.32, 0.42], [r * 0.32, r, 0], [r, r * 0.12, 0]]) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, tilt, 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.strokeStyle = gold;
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.34, -0.42, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - r * 0.3, y + r * 1.35);
  ctx.lineTo(x + r * 0.3, y - r * 1.35);
  ctx.stroke();
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 0.35);
  g.addColorStop(0, css(theme.gold, 0.9));
  g.addColorStop(0.25, css(theme.gold, 0.35));
  g.addColorStop(1, css(theme.gold, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r * 0.35, y - r * 0.35, r * 0.7, r * 0.7);
  ctx.restore();
}
