// @ts-check
// The sky: a planisphere of the repository, drawn on a canvas and kept in step with the player.
import { chartSky } from '../core/sky-map.js';
import { arrange, diskView } from './arrangement.js';
import { layoutLabels, paintArmillary, paintBackdrop, paintDust, paintFrame, paintLabel, paintRibbon, readTheme, realmTint, sectorAt } from './chart.js';
import { Hud } from './hud.js';
import { RADII, layoutSky } from './layout.js';
import { SkyModel } from './model.js';
import { css } from './palette.js';
import { renderPostcard } from './postcard.js';
import { Scene } from './scene.js';

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../core/player.js').Player} Player */
/** @typedef {import('../core/player.js').FrameDetail} FrameDetail */
/** @typedef {import('../core/player.js').CommitDetail} CommitDetail */
/** @typedef {import('../core/player.js').SeekDetail} SeekDetail */
/** @typedef {import('./chart.js').View} View */
/** @typedef {import('./chart.js').Label} Label */

/**
 * @typedef {object} SkyHandle
 * @property {(options?: PostcardOptions) => Promise<Blob>} postcard  renders the sky as it stands now into a print-style PNG
 * @property {() => void} destroy
 */

/**
 * @typedef {object} PostcardOptions
 * @property {number} [width]   pixels, default 3000
 * @property {number} [height]  pixels, default 2000
 */

const DAY = 86400;
/** Ash lingers for about this many seconds of playback at the base speed. */
const ASH_PLAYBACK_SECONDS = 30;

/**
 * Draws the sky on `canvas` and the overlay text in `hud`, following `player`.
 * On mount, draw the state at player.index; afterwards follow its events.
 * @param {{ canvas: HTMLCanvasElement, hud: HTMLElement, history: RepoHistory, player: Player }} options
 * @returns {SkyHandle}
 */
export function mountSky({ canvas, hud, history, player }) {
  const sky = chartSky(history);
  const layout = layoutSky(history, sky);
  const model = new SkyModel(history, sky);
  model.rebuild(model.commitCount);
  const churnRef = percentile(history.files.map((f) => model.churn(f.id)).filter((c) => c > 0), 0.985);
  model.rebuild(player.index);
  const theme = readTheme();
  const scene = new Scene({ history, sky, layout, model, theme, churnRef, ashSeconds: ASH_PLAYBACK_SECONDS * player.baseDaysPerSecond * DAY });
  scene.sync();
  const overlay = new Hud(hud, history, model);
  overlay.sync(player.index);

  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha: false }));
  const combined = sky.realms.length > 1;
  /** @type {View[]} one per realm */
  let views = [diskView(arrange(1, 1, 1), 0, 1, 1)];
  let view = views[0];
  let dpr = 1;
  const backdrop = document.createElement('canvas');
  const dust = document.createElement('canvas');
  const frame = document.createElement('canvas');
  let frameX = 0;
  let frameY = 0;
  let frameW = 0;
  let frameH = 0;
  /** @type {{ label: Label, view: View, plain: HTMLCanvasElement, gold: HTMLCanvasElement | null }[]} */
  let labels = [];
  let stale = true;

  const parallax = { x: 0, y: 0, tx: 0, ty: 0 };
  const pointer = { x: 0, y: 0, inside: false, moved: false };
  let hover = -1;
  let highlight = -1;

  const relayout = () => {
    stale = false;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const arrangement = arrange(sky.realms.length, width, height, { top: combined ? overlay.reserveTop() : 0 });
    views = sky.realms.map((_, r) => diskView(arrangement, r, width, height));
    view = views[0];
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    sizeLayer(backdrop, width, height, dpr);
    const b = /** @type {CanvasRenderingContext2D} */ (backdrop.getContext('2d'));
    b.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintBackdrop(b, view, theme, views);
    b.globalCompositeOperation = 'lighter';
    paintDust(b, view, history.repo.name, 0, theme);

    sizeLayer(dust, width, height, dpr);
    const d = /** @type {CanvasRenderingContext2D} */ (dust.getContext('2d'));
    d.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintDust(d, view, history.repo.name, 1, theme);

    if (combined) {
      frameX = 0;
      frameY = 0;
      frameW = width;
      frameH = height;
    } else {
      frameW = frameH = Math.ceil(view.R * 2.3);
      frameX = Math.floor(view.cx - frameW / 2);
      frameY = Math.floor(view.cy - frameH / 2);
    }
    sizeLayer(frame, frameW, frameH, dpr);
    const f = /** @type {CanvasRenderingContext2D} */ (frame.getContext('2d'));
    f.setTransform(dpr, 0, 0, dpr, -frameX * dpr, -frameY * dpr);
    labels = [];
    for (const realm of sky.realms) {
      const disk = views[realm.id];
      paintFrame(f, disk, sky, theme, combined ? { realm: realm.id } : {});
      if (combined) paintRibbon(f, disk, realm.name, realmTint(theme, realm.id), theme);
      for (const label of layoutLabels(f, sky, disk, theme, combined ? realm.id : -1)) labels.push({ label, view: disk, plain: labelCanvas(label, disk, css(theme.parchment)), gold: null });
    }
    for (const joint of arrangement.joints) paintArmillary(f, arrangement.cx + joint.x * arrangement.R, arrangement.cy - joint.y * arrangement.R, arrangement.R * 0.1, theme);
    scene.resize(arrangement, width, height, dpr);
  };

  /**
   * @param {Label} label
   * @param {View} disk
   * @param {string} fill
   */
  const labelCanvas = (label, disk, fill) => {
    const c = document.createElement('canvas');
    sizeLayer(c, label.box.w, label.box.h, dpr);
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    g.setTransform(dpr, 0, 0, dpr, -label.box.x * dpr, -label.box.y * dpr);
    paintLabel(g, label, disk, theme, fill);
    return c;
  };

  const updateHover = () => {
    pointer.moved = false;
    let star = -1;
    let sector = -1;
    if (pointer.inside) {
      star = scene.starAt(pointer.x, pointer.y, Math.max(7, 9 * view.scale));
      for (let r = 0; star < 0 && sector < 0 && r < views.length; r++) sector = sectorAt(views[r], sky, pointer.x, pointer.y, RADII.field, RADII.ticks, combined ? r : -1);
    }
    hover = star;
    highlight = sector;
    if (star >= 0) overlay.showStar(star, pointer.x, pointer.y);
    else if (sector >= 0) overlay.showConstellation(sky.constellations[sector], scene.shownIn[sector], pointer.x, pointer.y);
    else overlay.hideTip();
  };

  const draw = () => {
    const { width, height } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.drawImage(backdrop, 0, 0, width, height);
    parallax.x += (parallax.tx - parallax.x) * 0.06;
    parallax.y += (parallax.ty - parallax.y) * 0.06;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(dust, parallax.x, parallax.y, width, height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(frame, frameX, frameY, frameW, frameH);
    for (const entry of labels) {
      const c = entry.label.id;
      const lit = scene.shownIn[c] > 0;
      const box = entry.label.box;
      if (c === highlight) {
        entry.gold ??= labelCanvas(entry.label, entry.view, css(theme.gold));
        ctx.globalAlpha = 1;
        ctx.drawImage(entry.gold, box.x, box.y, box.w, box.h);
        continue;
      }
      ctx.globalAlpha = Math.min(1, (lit ? 0.62 : 0.24) + 0.38 * scene.labelFlash[c]) * (highlight >= 0 ? 0.6 : 1);
      ctx.drawImage(entry.plain, box.x, box.y, box.w, box.h);
    }
    ctx.globalAlpha = 1;
    scene.draw(ctx, { time: player.time, highlight, hover });
  };

  /** @param {Event} event */
  const onFrame = (event) => {
    const { dt } = /** @type {CustomEvent<FrameDetail>} */ (event).detail;
    if (stale) relayout();
    scene.tick(dt);
    overlay.frame(scene.now);
    if (pointer.moved || (pointer.inside && hover >= 0)) updateHover();
    draw();
  };

  /** @param {Event} event */
  const onCommit = (event) => {
    const { index } = /** @type {CustomEvent<CommitDetail>} */ (event).detail;
    if (model.index !== index) {
      model.rebuild(index);
      scene.sync();
    }
    model.step();
    scene.commit(index);
    overlay.commit(index);
  };

  /** @param {Event} event */
  const onSeek = (event) => {
    const { index } = /** @type {CustomEvent<SeekDetail>} */ (event).detail;
    model.rebuild(index);
    scene.sync();
    overlay.sync(index);
  };

  /** @param {PointerEvent} event */
  const onPointerMove = (event) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = event.clientX - rect.left;
    pointer.y = event.clientY - rect.top;
    pointer.inside = true;
    pointer.moved = true;
    parallax.tx = -((pointer.x - view.width / 2) / view.width) * 10;
    parallax.ty = -((pointer.y - view.height / 2) / view.height) * 7;
  };
  const onPointerLeave = () => {
    pointer.inside = false;
    pointer.moved = true;
  };
  const markStale = () => {
    stale = true;
  };
  let dprQuery = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
  const onDprChange = () => {
    stale = true;
    dprQuery.removeEventListener('change', onDprChange);
    dprQuery = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    dprQuery.addEventListener('change', onDprChange);
  };

  player.addEventListener('frame', onFrame);
  player.addEventListener('commit', onCommit);
  player.addEventListener('seek', onSeek);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerleave', onPointerLeave);
  const resizeObserver = new ResizeObserver(markStale);
  resizeObserver.observe(canvas);
  dprQuery.addEventListener('change', onDprChange);
  document.fonts?.addEventListener('loadingdone', markStale);
  document.fonts?.ready.then(markStale);
  relayout();
  draw();

  /** @type {SkyHandle} */
  const handle = {
    postcard: (options = {}) => renderPostcard({ history, sky, layout, model, scene, theme, ...options }),
    destroy: () => {
      player.removeEventListener('frame', onFrame);
      player.removeEventListener('commit', onCommit);
      player.removeEventListener('seek', onSeek);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      resizeObserver.disconnect();
      dprQuery.removeEventListener('change', onDprChange);
      document.fonts?.removeEventListener('loadingdone', markStale);
      overlay.destroy();
    },
  };
  return handle;
}

/**
 * @param {HTMLCanvasElement} layer
 * @param {number} width  CSS px
 * @param {number} height
 * @param {number} dpr
 */
function sizeLayer(layer, width, height, dpr) {
  layer.width = Math.max(1, Math.round(width * dpr));
  layer.height = Math.max(1, Math.round(height * dpr));
}

/**
 * @param {number[]} values
 * @param {number} p 0..1
 */
function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}
