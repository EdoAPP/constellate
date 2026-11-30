// @ts-check
// The postcard: the sky as it stands, printed as an antique chart with a cartouche, legends, a graduated border and a
// compass rose. Drawn offscreen at its own size, independent of the viewport.
import { hash32, rng } from '../core/random.js';
import { layoutLabels, mix, paintFrame, paintLabel } from './chart.js';
import { formatDay } from './hud.js';
import { FAMILY_NAMES, FAMILY_RGB, css, familyOf } from './palette.js';

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../core/sky-map.js').SkyMap} SkyMap */
/** @typedef {import('./layout.js').SkyLayout} SkyLayout */
/** @typedef {import('./model.js').SkyModel} SkyModel */
/** @typedef {import('./scene.js').Scene} Scene */
/** @typedef {import('./chart.js').Theme} Theme */
/** @typedef {import('./chart.js').View} View */

const number = new Intl.NumberFormat('en-US');
const FAMILY_LABELS = ['code', 'components', 'prose', 'config', 'styles', 'queries', 'scripts', 'images', 'other'];

/**
 * @param {{ history: RepoHistory, sky: SkyMap, layout: SkyLayout, model: SkyModel, scene: Scene, theme: Theme, width?: number, height?: number }} options
 * @returns {Promise<Blob>}
 */
export async function renderPostcard({ history, sky, model, scene, theme, width = 3000, height = 2000 }) {
  const W = Math.max(600, Math.round(width));
  const H = Math.max(400, Math.round(height));
  if (document.fonts) {
    await Promise.all(
      [`italic 400 64px ${theme.fontDisplay}`, `600 64px ${theme.fontDisplay}`, `500 64px ${theme.fontDisplay}`, `400 64px ${theme.fontMono}`].map((font) =>
        document.fonts.load(font).catch(() => []),
      ),
    );
  }
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const u = Math.min(W / 3000, H / 2000);
  const margin = 64 * u;
  const band = 16 * u;
  const inner = margin + band;

  paintGround(ctx, W, H, theme, history.repo.name);

  // The chart sits on the left, the legends in a column on the right.
  const column = 900 * u;
  const R = Math.min((H / 2 - inner - 36 * u) / 1.13, (W - column - 2 * inner - 120 * u) / 2.3);
  /** @type {View} */
  const view = { width: W, height: H, cx: inner + 40 * u + 1.13 * R, cy: H / 2, R, scale: R / 360 };
  const halo = ctx.createRadialGradient(view.cx, view.cy, R * 0.3, view.cx, view.cy, R * 1.45);
  halo.addColorStop(0, css(theme.sky1, 0.7));
  halo.addColorStop(1, css(theme.sky1, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, W, H);
  paintFrame(ctx, view, sky, theme, { line: Math.max(1, 1.1 * u) });
  for (const label of layoutLabels(ctx, sky, view, theme)) {
    ctx.globalAlpha = scene.shownIn[label.id] > 0 ? 0.85 : 0.35;
    paintLabel(ctx, label, view, theme, css(theme.parchment));
  }
  ctx.globalAlpha = 1;
  scene.paintStill(ctx, view);

  paintBorder(ctx, W, H, margin, band, theme, u);
  paintRose(ctx, inner + 190 * u, H - inner - 190 * u, 120 * u, theme);

  // The column.
  const x0 = W - inner - column + 40 * u;
  const x1 = W - inner - 60 * u;
  const lit = sky.constellations.filter((c) => scene.shownIn[c.id] > 0).length;
  const people = model.people;
  const rowsOf = (/** @type {number} */ count, /** @type {number} */ max) => Math.ceil(Math.min(count, max) / 2);
  const gap = 90 * u;
  const total = 400 * u + gap + 56 * u + Math.max(0, rowsOf(lit, 10) - 1) * 44 * u + gap + 60 * u + Math.max(0, rowsOf(people, 8) - 1) * 48 * u + (people > 8 ? 44 * u : 0) + gap * 0.7;
  let y = inner + Math.max(70 * u, (H - 2 * inner - 70 * u - total) / 2);
  y = paintCartouche(ctx, history, model, theme, x0, x1, y, u);
  y += gap;
  y = paintConstellations(ctx, sky, scene, theme, x0, x1, y, u);
  y += gap;
  y = paintAuthors(ctx, history, model, scene, theme, x0, x1, y, u);
  y += gap * 0.7;
  paintFamilies(ctx, history, model, theme, x0, x1, y, u);

  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `italic 400 ${26 * u}px ${theme.fontDisplay}`;
  ctx.fillStyle = css(theme.parchment, 0.55);
  ctx.fillText(`Charted by Constellate · ${formatDay(Date.now() / 1000)}`, x1, H - inner - 34 * u);

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The postcard could not be encoded.'))), 'image/png'));
}

/**
 * Ink, a little paper grain and faint dust.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} W
 * @param {number} H
 * @param {Theme} theme
 * @param {string} seedText
 */
function paintGround(ctx, W, H, theme, seedText) {
  const ground = ctx.createLinearGradient(0, 0, W, H);
  ground.addColorStop(0, css(theme.sky0));
  ground.addColorStop(0.6, css(mix(theme.sky0, theme.sky1, 0.55)));
  ground.addColorStop(1, css(mix(theme.sky1, theme.sky2, 0.25)));
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, W, H);
  const random = rng(hash32(`${seedText}:postcard`));
  const grains = Math.round((W * H) / 900);
  for (let i = 0; i < grains; i++) {
    ctx.fillStyle = css(theme.parchment, 0.012 + random() * 0.02);
    ctx.fillRect(random() * W, random() * H, 1 + random() * 1.5, 1 + random() * 1.5);
  }
  const dust = Math.round((W * H) / 5000);
  for (let i = 0; i < dust; i++) {
    const m = Math.pow(random(), 4);
    ctx.fillStyle = css(mix(theme.frost, theme.parchment, random()), 0.12 + 0.5 * m);
    ctx.beginPath();
    ctx.arc(random() * W, random() * H, 0.6 + m * 2.2, 0, 2 * Math.PI);
    ctx.fill();
  }
  const vignette = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.4, W / 2, H / 2, Math.hypot(W, H) * 0.6);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.5)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);
}

/**
 * A double rule with a graduated band between, like the border of an old map, and stars in the corners.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} W
 * @param {number} H
 * @param {number} margin
 * @param {number} band
 * @param {Theme} theme
 * @param {number} u
 */
function paintBorder(ctx, W, H, margin, band, theme, u) {
  const gold = css(theme.gold, 0.75);
  ctx.strokeStyle = gold;
  ctx.lineWidth = 3 * u;
  ctx.strokeRect(margin, margin, W - 2 * margin, H - 2 * margin);
  ctx.lineWidth = 1.2 * u;
  ctx.strokeRect(margin + band, margin + band, W - 2 * (margin + band), H - 2 * (margin + band));
  ctx.strokeStyle = css(theme.parchment, 0.25);
  ctx.strokeRect(margin + band + 8 * u, margin + band + 8 * u, W - 2 * (margin + band + 8 * u), H - 2 * (margin + band + 8 * u));

  // Alternate segments of the band are filled, a scale running round the sheet.
  ctx.fillStyle = css(theme.parchment, 0.09);
  const step = 60 * u;
  const run = (/** @type {number} */ from, /** @type {number} */ to, /** @type {(a: number, b: number) => void} */ fill) => {
    let k = 0;
    for (let a = from; a < to; a += step, k++) if (k % 2 === 0) fill(a, Math.min(to, a + step));
  };
  const lo = margin + band;
  run(lo, W - lo, (a, b) => {
    ctx.fillRect(a, margin, b - a, band);
    ctx.fillRect(a, H - margin - band, b - a, band);
  });
  run(lo, H - lo, (a, b) => {
    ctx.fillRect(margin, a, band, b - a);
    ctx.fillRect(W - margin - band, a, band, b - a);
  });
  for (const [cx, cy] of [
    [margin + band / 2, margin + band / 2],
    [W - margin - band / 2, margin + band / 2],
    [margin + band / 2, H - margin - band / 2],
    [W - margin - band / 2, H - margin - band / 2],
  ]) {
    ctx.fillStyle = css(theme.sky0);
    ctx.fillRect(cx - band / 2, cy - band / 2, band, band);
    star(ctx, cx, cy, band * 0.42, band * 0.12, 4, css(theme.gold));
  }
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx
 * @param {number} cy
 * @param {number} outer
 * @param {number} inner
 * @param {number} points
 * @param {string} fill
 */
function star(ctx, cx, cy, outer, inner, points, fill) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

/**
 * A sixteen-point compass rose; each point is split light and dark, as engraved.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx
 * @param {number} cy
 * @param {number} r
 * @param {Theme} theme
 */
function paintRose(ctx, cx, cy, r, theme) {
  const light = css(theme.parchment, 0.85);
  const dark = css(mix(theme.parchment, theme.sky1, 0.7), 0.9);
  const goldLine = css(theme.gold, 0.7);
  ctx.save();
  ctx.lineWidth = Math.max(1, r / 110);
  ctx.strokeStyle = goldLine;
  for (const k of [1.06, 0.98, 0.42]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * k, 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.beginPath();
  for (let i = 0; i < 64; i++) {
    const a = (i * Math.PI) / 32;
    const t = i % 4 === 0 ? 0.9 : 0.94;
    ctx.moveTo(cx + Math.cos(a) * r * t, cy + Math.sin(a) * r * t);
    ctx.lineTo(cx + Math.cos(a) * r * 0.98, cy + Math.sin(a) * r * 0.98);
  }
  ctx.stroke();
  const point = (/** @type {number} */ a, /** @type {number} */ length, /** @type {number} */ width) => {
    const tipX = cx + Math.cos(a) * length;
    const tipY = cy + Math.sin(a) * length;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a + side * Math.PI / 2) * width, cy + Math.sin(a + side * Math.PI / 2) * width);
      ctx.lineTo(tipX, tipY);
      ctx.closePath();
      ctx.fillStyle = side < 0 ? light : dark;
      ctx.fill();
      ctx.strokeStyle = goldLine;
      ctx.stroke();
    }
  };
  for (let i = 0; i < 16; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 8;
    if (i % 4 === 2) point(a, r * 0.62, r * 0.07);
    else if (i % 2 === 1) point(a, r * 0.42, r * 0.05);
  }
  for (let i = 0; i < 4; i++) point(-Math.PI / 2 + (i * Math.PI) / 2, r * 0.9, r * 0.11);
  star(ctx, cx, cy, r * 0.06, r * 0.025, 8, css(theme.gold));
  ctx.fillStyle = css(theme.parchment, 0.9);
  ctx.font = `600 ${r * 0.22}px ${theme.fontDisplay}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const letters = [['N', 0, -1], ['E', 1, 0], ['S', 0, 1], ['W', -1, 0]];
  for (const [letter, dx, dy] of letters) ctx.fillText(String(letter), cx + Number(dx) * r * 1.22, cy + Number(dy) * r * 1.22);
  ctx.restore();
}

/**
 * Title, dates and totals in a framed panel.
 * @param {CanvasRenderingContext2D} ctx
 * @param {RepoHistory} history
 * @param {SkyModel} model
 * @param {Theme} theme
 * @param {number} x0
 * @param {number} x1
 * @param {number} y
 * @param {number} u
 * @returns {number} the bottom
 */
function paintCartouche(ctx, history, model, theme, x0, x1, y, u) {
  const top = y;
  const mid = (x0 + x1) / 2;
  const height = 400 * u;
  ctx.fillStyle = css(theme.sky0, 0.55);
  ctx.fillRect(x0, top, x1 - x0, height);
  ctx.strokeStyle = css(theme.gold, 0.7);
  ctx.lineWidth = 2 * u;
  ctx.strokeRect(x0, top, x1 - x0, height);
  ctx.lineWidth = 1 * u;
  ctx.strokeStyle = css(theme.parchment, 0.3);
  ctx.strokeRect(x0 + 12 * u, top + 12 * u, x1 - x0 - 24 * u, height - 24 * u);
  for (const [cx, cy] of [[x0, top], [x1, top], [x0, top + height], [x1, top + height]]) star(ctx, cx, cy, 16 * u, 5 * u, 4, css(theme.gold));

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = css(theme.gold, 0.85);
  ctx.font = `600 ${22 * u}px ${theme.fontDisplay}`;
  spaced(ctx, 'A CHART OF', mid, top + 74 * u, 0.32);
  ctx.fillStyle = css(theme.parchment);
  const name = history.repo.name;
  let size = 128 * u;
  ctx.font = `italic 400 ${size}px ${theme.fontDisplay}`;
  const room = x1 - x0 - 80 * u;
  while (ctx.measureText(`The ${name} sky`).width > room && size > 40 * u) {
    size -= 4 * u;
    ctx.font = `italic 400 ${size}px ${theme.fontDisplay}`;
  }
  ctx.fillText(`The ${name} sky`, mid, top + 74 * u + size * 1.05);

  const commits = history.commits;
  const index = model.index;
  ctx.font = `italic 400 ${36 * u}px ${theme.fontDisplay}`;
  ctx.fillStyle = css(theme.parchment, 0.75);
  const range = index === 0 ? 'before the first commit' : index === 1 ? formatDay(commits[0].at) : `${formatDay(commits[0].at)} — ${formatDay(commits[index - 1].at)}`;
  ctx.fillText(range, mid, top + 280 * u);

  ctx.font = `400 ${24 * u}px ${theme.fontMono}`;
  ctx.fillStyle = css(theme.parchment, 0.85);
  const totals = `${number.format(index)} ${index === 1 ? 'commit' : 'commits'} · ${number.format(model.people)} ${model.people === 1 ? 'person' : 'people'} · ${number.format(model.aliveCount)} ${model.aliveCount === 1 ? 'star' : 'stars'}`;
  ctx.fillText(totals, mid, top + 340 * u);
  return top + height;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} cx
 * @param {number} y
 * @param {number} tracking  em
 */
function spaced(ctx, text, cx, y, tracking) {
  const size = parseFloat(/(\d+(\.\d+)?)px/.exec(ctx.font)?.[1] ?? '16');
  const chars = [...text];
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + tracking * size * (chars.length - 1);
  const align = ctx.textAlign;
  ctx.textAlign = 'left';
  let x = cx - total / 2;
  chars.forEach((ch, i) => {
    ctx.fillText(ch, x, y);
    x += widths[i] + tracking * size;
  });
  ctx.textAlign = align;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} title
 * @param {number} x0
 * @param {number} x1
 * @param {number} y
 * @param {number} u
 * @param {Theme} theme
 */
function heading(ctx, title, x0, x1, y, u, theme) {
  ctx.fillStyle = css(theme.gold, 0.85);
  ctx.font = `600 ${22 * u}px ${theme.fontDisplay}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  spaced(ctx, title, (x0 + x1) / 2, y, 0.32);
  ctx.strokeStyle = css(theme.gold, 0.35);
  ctx.lineWidth = 1 * u;
  const w = ctx.measureText(title).width * 1.4 + 60 * u;
  ctx.beginPath();
  ctx.moveTo(x0, y - 8 * u);
  ctx.lineTo((x0 + x1) / 2 - w / 2 - 20 * u, y - 8 * u);
  ctx.moveTo((x0 + x1) / 2 + w / 2 + 20 * u, y - 8 * u);
  ctx.lineTo(x1, y - 8 * u);
  ctx.stroke();
}

/**
 * The larger constellations and how many stars each holds now.
 * @param {CanvasRenderingContext2D} ctx
 * @param {SkyMap} sky
 * @param {Scene} scene
 * @param {Theme} theme
 * @param {number} x0
 * @param {number} x1
 * @param {number} y
 * @param {number} u
 */
function paintConstellations(ctx, sky, scene, theme, x0, x1, y, u) {
  heading(ctx, 'CONSTELLATIONS', x0, x1, y, u, theme);
  const ranked = sky.constellations.filter((c) => scene.shownIn[c.id] > 0).sort((a, b) => scene.shownIn[b.id] - scene.shownIn[a.id] || (a.key < b.key ? -1 : 1));
  const rows = ranked.slice(0, 10);
  const half = Math.ceil(rows.length / 2);
  const gap = 40 * u;
  const colWidth = (x1 - x0 - gap) / 2;
  let bottom = y;
  rows.forEach((c, i) => {
    const col = i < half ? 0 : 1;
    const left = x0 + col * (colWidth + gap);
    const right = left + colWidth;
    const rowY = y + 56 * u + (i % half) * 44 * u;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.font = `500 ${27 * u}px ${theme.fontDisplay}`;
    ctx.fillStyle = css(theme.parchment, 0.92);
    const name = c.key === '.' ? 'the pole' : c.key;
    const countText = number.format(scene.shownIn[c.id]);
    ctx.font = `400 ${20 * u}px ${theme.fontMono}`;
    const countWidth = ctx.measureText(countText).width;
    ctx.font = `500 ${27 * u}px ${theme.fontDisplay}`;
    let shown = name;
    while (ctx.measureText(shown).width > colWidth - countWidth - 40 * u && shown.length > 4) shown = `…${shown.slice(2)}`;
    ctx.fillText(shown, left, rowY);
    const textEnd = left + ctx.measureText(shown).width;
    ctx.fillStyle = css(theme.parchment, 0.25);
    for (let x = textEnd + 10 * u; x < right - countWidth - 10 * u; x += 9 * u) ctx.fillRect(x, rowY - 4 * u, 2 * u, 2 * u);
    ctx.textAlign = 'right';
    ctx.font = `400 ${20 * u}px ${theme.fontMono}`;
    ctx.fillStyle = css(theme.parchment, 0.7);
    ctx.fillText(countText, right, rowY);
    bottom = Math.max(bottom, rowY);
  });
  return bottom;
}

/**
 * The people with the most commits so far, each as a small comet in their colour.
 * @param {CanvasRenderingContext2D} ctx
 * @param {RepoHistory} history
 * @param {SkyModel} model
 * @param {Scene} scene
 * @param {Theme} theme
 * @param {number} x0
 * @param {number} x1
 * @param {number} y
 * @param {number} u
 */
function paintAuthors(ctx, history, model, scene, theme, x0, x1, y, u) {
  heading(ctx, 'ASTRONOMERS', x0, x1, y, u, theme);
  const ranked = history.authors.filter((a) => model.authorCommits[a.id] > 0).sort((a, b) => model.authorCommits[b.id] - model.authorCommits[a.id] || model.authorFirst[a.id] - model.authorFirst[b.id]);
  const rows = ranked.slice(0, 8);
  const half = Math.ceil(rows.length / 2);
  const gap = 40 * u;
  const colWidth = (x1 - x0 - gap) / 2;
  let bottom = y;
  rows.forEach((a, i) => {
    const col = i < half ? 0 : 1;
    const left = x0 + col * (colWidth + gap);
    const rowY = y + 60 * u + (i % half) * 48 * u;
    scene.paintComet(ctx, a.id, left + 70 * u, rowY - 9 * u, 64 * u);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.font = `400 ${28 * u}px ${theme.fontDisplay}`;
    ctx.fillStyle = css(theme.parchment, 0.92);
    let name = a.name;
    ctx.font = `400 ${20 * u}px ${theme.fontMono}`;
    const count = number.format(model.authorCommits[a.id]);
    const countWidth = ctx.measureText(count).width;
    ctx.font = `400 ${28 * u}px ${theme.fontDisplay}`;
    while (ctx.measureText(name).width > colWidth - 110 * u - countWidth && name.length > 3) name = `${name.slice(0, -2)}…`;
    ctx.fillText(name, left + 96 * u, rowY);
    ctx.textAlign = 'right';
    ctx.font = `400 ${20 * u}px ${theme.fontMono}`;
    ctx.fillStyle = css(theme.parchment, 0.65);
    ctx.fillText(count, left + colWidth, rowY);
    bottom = Math.max(bottom, rowY);
  });
  if (ranked.length > rows.length) {
    ctx.textAlign = 'center';
    ctx.font = `italic 400 ${24 * u}px ${theme.fontDisplay}`;
    ctx.fillStyle = css(theme.parchment, 0.5);
    bottom += 44 * u;
    ctx.fillText(`and ${number.format(ranked.length - rows.length)} more`, (x0 + x1) / 2, bottom);
  }
  return bottom;
}

/**
 * A key to the star colours present on this sky.
 * @param {CanvasRenderingContext2D} ctx
 * @param {RepoHistory} history
 * @param {SkyModel} model
 * @param {Theme} theme
 * @param {number} x0
 * @param {number} x1
 * @param {number} y
 * @param {number} u
 */
function paintFamilies(ctx, history, model, theme, x0, x1, y, u) {
  const present = new Set();
  for (const f of history.files) if (model.alive[f.id]) present.add(familyOf(f.ext));
  const families = FAMILY_NAMES.map((_, i) => i).filter((i) => present.has(i));
  if (families.length < 2) return y;
  ctx.font = `italic 400 ${22 * u}px ${theme.fontDisplay}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const items = families.map((i) => ({ i, width: 26 * u + ctx.measureText(FAMILY_LABELS[i]).width }));
  const gap = 28 * u;
  const total = items.reduce((sum, it) => sum + it.width, 0) + gap * (items.length - 1);
  let x = (x0 + x1) / 2 - Math.min(total, x1 - x0) / 2;
  for (const { i, width } of items) {
    if (x + width > x1 + 1) break;
    const g = ctx.createRadialGradient(x + 7 * u, y, 0, x + 7 * u, y, 12 * u);
    g.addColorStop(0, css(mix(FAMILY_RGB[i], [255, 255, 255], 0.5)));
    g.addColorStop(0.35, css(FAMILY_RGB[i], 0.8));
    g.addColorStop(1, css(FAMILY_RGB[i], 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - 5 * u, y - 12 * u, 24 * u, 24 * u);
    ctx.fillStyle = css(theme.parchment, 0.7);
    ctx.fillText(FAMILY_LABELS[i], x + 22 * u, y);
    x += width + gap;
  }
  return y;
}
