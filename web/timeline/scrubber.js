// @ts-check
// The scrubber: an aurora of commits per week with the playhead on it. Click or drag to seek.
import { DAY, WEEK, bandHeights, buildDensity, densityHeights, sampleHeight, smooth, weekIndexAt, yearTicks } from './density.js';
import { el } from './dom.js';
import { formatCounter, formatLongDate, formatWeekParts } from './format.js';
import { realmNames } from './realms.js';
import { clamp, placeTooltip, timeToX, xToTime } from './scale.js';

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../core/player.js').Player} Player */

const PAD = 10;
const TOP = 6;
const LEGEND_ROW = 14;
const LIT_BAND_ALPHA = [0.55, 0.32, 0.46, 0.26];
const YEAR_LABEL_GAP = 52;

/** @param {string} value @param {number} alpha @param {string} fallback */
function withAlpha(value, alpha, fallback) {
  const text = value.trim() || fallback;
  const hex = /^#([0-9a-f]{6})$/i.exec(text);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  const rgba = /^rgba?\(([^)]+)\)/.exec(text);
  if (rgba) {
    const [r, g, b] = rgba[1].split(',').map((part) => parseFloat(part));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return text;
}

/**
 * @param {object} options
 * @param {HTMLElement} options.host  becomes the slider
 * @param {RepoHistory} options.history
 * @param {Player} options.player
 * @param {(scrubbing: boolean) => void} [options.onScrub]
 */
export function mountScrubber({ host, history, player, onScrub }) {
  const { start, end } = player;
  const total = history.commits.length;
  const names = realmNames(history);
  const density = buildDensity(history.commits, names.length);
  const stacked = names.length > 0;
  const broad = smooth(densityHeights(density), 3);
  const fine = smooth(densityHeights(density), 1);
  const bands = stacked ? bandHeights(density, 2) : [];
  const ticks = yearTicks(start, end);
  const totalDays = Math.max(1, Math.floor((end - start) / DAY));
  const phone = typeof matchMedia === 'function' ? matchMedia('(max-width: 640px)') : null;

  const style = getComputedStyle(document.documentElement);
  const token = (/** @type {string} */ name) => style.getPropertyValue(name);
  const parchment = token('--parchment');
  const gold = token('--gold');
  const ink = (/** @type {number} */ alpha) => withAlpha(parchment, alpha, '#f2e8d5');
  const glow = (/** @type {number} */ alpha) => withAlpha(gold, alpha, '#e9c46a');
  const tintOf = (/** @type {number} */ realm) => token(`--realm-${realm % 4}`).trim() || '#a8c5ff';
  const tint = (/** @type {number} */ realm, /** @type {number} */ alpha) => withAlpha(tintOf(realm), alpha, '#a8c5ff');

  host.setAttribute('role', 'slider');
  host.setAttribute('tabindex', '0');
  host.setAttribute('aria-label', 'Timeline');
  host.setAttribute('aria-orientation', 'horizontal');
  host.setAttribute('aria-valuemin', '0');
  host.setAttribute('aria-valuemax', String(totalDays));

  const canvas = el('canvas', 'tl-scrub-canvas', { 'aria-hidden': 'true' });
  const tip = el('div', 'tl-tip', { 'aria-hidden': 'true' });
  host.append(canvas, tip);
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const base = document.createElement('canvas');
  const lit = document.createElement('canvas');

  let width = 0;
  let height = 0;
  let dpr = 1;
  let baseline = 0;
  let top = TOP;
  let labels = true;
  let dirty = true;
  let lastX = NaN;
  let hoverX = /** @type {number | null} */ (null);
  let dragging = false;
  let resume = false;
  let pendingX = /** @type {number | null} */ (null);
  let seekFrame = 0;
  let lastIndex = -1;
  let lastDay = NaN;

  const left = () => PAD;
  const right = () => width - PAD;
  const timeAt = (/** @type {number} */ x) => xToTime(x, start, end, left(), right());
  const xAt = (/** @type {number} */ time) => timeToX(time, start, end, left(), right());

  /** @param {HTMLCanvasElement} target */
  const prepare = (target) => {
    target.width = Math.max(1, Math.round(width * dpr));
    target.height = Math.max(1, Math.round(height * dpr));
    const context = /** @type {CanvasRenderingContext2D} */ (target.getContext('2d'));
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    return context;
  };

  /**
   * @param {CanvasRenderingContext2D} c
   * @param {Float32Array} heights
   * @param {(alpha: number) => string} color
   * @param {number} top  alpha at the crest
   * @param {number} bottom
   * @param {number} edge  alpha of the rim line, 0 for none
   */
  const aurora = (c, heights, color, top, bottom, edge) => {
    const rise = baseline - top;
    const gradient = c.createLinearGradient(0, top, 0, baseline);
    gradient.addColorStop(0, color(top));
    gradient.addColorStop(1, color(bottom));
    c.beginPath();
    for (let x = left(); x <= right(); x += 2) {
      const y = baseline - sampleHeight(density, heights, timeAt(x)) * rise;
      if (x === left()) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.lineTo(right(), baseline - sampleHeight(density, heights, end) * rise);
    if (edge > 0) {
      c.strokeStyle = color(edge);
      c.lineWidth = 1;
      c.lineJoin = 'round';
      c.stroke();
    }
    c.lineTo(right(), baseline);
    c.lineTo(left(), baseline);
    c.closePath();
    c.fillStyle = gradient;
    c.fill();
  };

  /**
   * Stacked bands, the first repository at the bottom, each in its own colour.
   * @param {CanvasRenderingContext2D} c
   * @param {(realm: number) => string} fill
   * @param {(alpha: number) => string} rim  colour of the outline over the whole stack
   * @param {number} rimAlpha
   */
  const stack = (c, fill, rim, rimAlpha) => {
    const rise = baseline - top;
    /** @type {number[]} */
    const xs = [];
    for (let x = left(); x < right(); x += 2) xs.push(x);
    xs.push(right());
    const cumulative = bands.map(() => new Float32Array(xs.length));
    xs.forEach((x, i) => {
      let sum = 0;
      bands.forEach((band, r) => {
        sum += sampleHeight(density, band, x === right() ? end : timeAt(x));
        cumulative[r][i] = sum;
      });
    });
    bands.forEach((_, r) => {
      c.beginPath();
      xs.forEach((x, i) => (i ? c.lineTo(x, baseline - cumulative[r][i] * rise) : c.moveTo(x, baseline - cumulative[r][i] * rise)));
      for (let i = xs.length - 1; i >= 0; i--) c.lineTo(xs[i], baseline - (r ? cumulative[r - 1][i] : 0) * rise);
      c.closePath();
      c.fillStyle = fill(r);
      c.fill();
    });
    c.lineJoin = 'round';
    c.lineWidth = 1;
    const last = cumulative[cumulative.length - 1];
    c.strokeStyle = rim(rimAlpha);
    c.beginPath();
    xs.forEach((x, i) => (i ? c.lineTo(x, baseline - last[i] * rise) : c.moveTo(x, baseline - last[i] * rise)));
    c.stroke();
  };

  /** A little legend at the strip's start: a dot and a name per repository. @param {CanvasRenderingContext2D} c */
  const legend = (c) => {
    c.font = '500 9.5px "IBM Plex Mono", ui-monospace, monospace';
    c.textBaseline = 'alphabetic';
    let x = left();
    names.forEach((name, r) => {
      c.fillStyle = tint(r, 0.95);
      c.beginPath();
      c.arc(x + 2.5, 6.5, 2.5, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = ink(0.62);
      c.fillText(name, x + 9, 9.5);
      x += 9 + c.measureText(name).width + 14;
    });
  };

  const renderLayers = () => {
    const still = prepare(base);
    still.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
    still.textBaseline = 'alphabetic';

    if (ticks.length || labels) {
      const pxPerYear = ticks.length > 1 ? Math.abs(xAt(ticks[1].time) - xAt(ticks[0].time)) : (right() - left()) / Math.max(1, (end - start) / (365 * DAY));
      const every = Math.max(1, Math.ceil(YEAR_LABEL_GAP / Math.max(1, pxPerYear)));
      still.lineWidth = 1;
      ticks.forEach(({ year, time }, i) => {
        const x = Math.round(xAt(time)) + 0.5;
        still.strokeStyle = ink(0.14);
        still.beginPath();
        still.moveTo(x, top + 4);
        still.lineTo(x, baseline + 4);
        still.stroke();
        if (labels && (i % every === 0)) {
          still.fillStyle = ink(0.5);
          still.fillText(String(year), x + 4, height - 3);
        }
      });
      if (labels) {
        still.fillStyle = ink(0.5);
        still.fillText(String(new Date(start * 1000).getUTCFullYear()), left(), height - 3);
      }
    }

    if (stacked) {
      stack(still, (r) => tint(r, 0.52), ink, 0.5);
      if (labels) legend(still);
    } else {
      aurora(still, broad, ink, 0.2, 0.02, 0);
      aurora(still, fine, ink, 0.34, 0.05, 0.5);
    }
    still.strokeStyle = ink(0.16);
    still.lineWidth = 1;
    still.beginPath();
    still.moveTo(left(), baseline + 0.5);
    still.lineTo(right(), baseline + 0.5);
    still.stroke();

    const warm = prepare(lit);
    if (stacked) stack(warm, (r) => glow(LIT_BAND_ALPHA[r % LIT_BAND_ALPHA.length]), glow, 0.95);
    else {
      aurora(warm, broad, glow, 0.3, 0.03, 0);
      aurora(warm, fine, glow, 0.52, 0.08, 0.95);
    }
  };

  const layout = () => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (w < 8 || h < 8) return;
    dpr = Math.min(3, window.devicePixelRatio || 1);
    width = w;
    height = h;
    labels = !(phone?.matches ?? false);
    baseline = height - (labels ? 16 : 8);
    top = stacked && labels ? TOP + LEGEND_ROW : TOP;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    renderLayers();
    dirty = true;
    draw();
  };

  const draw = () => {
    if (!width) return;
    dirty = false;
    const x = xAt(player.time);
    lastX = x;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(base, 0, 0, width, height);

    if (x > left()) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, x, height);
      ctx.clip();
      ctx.drawImage(lit, 0, 0, width, height);
      ctx.restore();
      ctx.strokeStyle = glow(0.9);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(left(), baseline + 0.5);
      ctx.lineTo(x, baseline + 0.5);
      ctx.stroke();
    }

    if (hoverX !== null) {
      const hx = Math.round(hoverX) + 0.5;
      ctx.strokeStyle = ink(0.28);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, top);
      ctx.lineTo(hx, baseline);
      ctx.stroke();
    }

    ctx.save();
    ctx.shadowColor = glow(0.8);
    ctx.shadowBlur = 8;
    ctx.strokeStyle = glow(1);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, baseline + 4);
    ctx.stroke();
    ctx.fillStyle = glow(1);
    ctx.beginPath();
    ctx.arc(x, top, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  /** @param {PointerEvent} event */
  const pointerX = (event) => event.clientX - host.getBoundingClientRect().left;

  const showTip = (/** @type {number} */ x) => {
    const time = timeAt(x);
    const week = weekIndexAt(density, time);
    tip.textContent = '';
    if (density.counts.length) {
      const breakdown = stacked ? names.map((name, r) => ({ name, count: density.realms[r][week] })) : undefined;
      const { main, split } = formatWeekParts(density.first + week * WEEK, density.counts[week], breakdown);
      tip.append(main);
      if (split) tip.append(' ', el('span', 'tl-tip-split'));
      if (split && tip.lastElementChild) tip.lastElementChild.textContent = split;
    }
    tip.classList.add('is-visible');
    tip.style.left = `${placeTooltip(x, tip.offsetWidth, host.getBoundingClientRect().left, window.innerWidth)}px`;
  };

  const seekTo = (/** @type {number} */ x) => {
    player.seek(x <= left() ? start - 1 : timeAt(x));
  };

  const flushSeek = () => {
    seekFrame = 0;
    if (pendingX === null) return;
    const x = pendingX;
    pendingX = null;
    seekTo(x);
  };

  const finishDrag = () => {
    if (!dragging) return;
    cancelAnimationFrame(seekFrame);
    flushSeek();
    dragging = false;
    const again = resume && player.index < total;
    resume = false;
    if (again) player.play();
    onScrub?.(false);
  };

  host.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    dragging = true;
    resume = player.playing;
    host.setPointerCapture(event.pointerId);
    if (resume) player.pause();
    onScrub?.(true);
    const x = pointerX(event);
    hoverX = x;
    seekTo(x);
    showTip(x);
    dirty = true;
  });
  host.addEventListener('pointermove', (event) => {
    const x = pointerX(event);
    hoverX = x;
    showTip(x);
    dirty = true;
    if (dragging) {
      pendingX = x;
      if (!seekFrame) seekFrame = requestAnimationFrame(flushSeek);
    }
  });
  host.addEventListener('pointerup', finishDrag);
  host.addEventListener('pointercancel', finishDrag);
  host.addEventListener('lostpointercapture', finishDrag);
  host.addEventListener('pointerleave', () => {
    if (dragging) return;
    hoverX = null;
    tip.classList.remove('is-visible');
    dirty = true;
  });

  host.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = event.shiftKey ? 30 * DAY : WEEK;
    let target = null;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') target = player.time - step;
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') target = player.time + step;
    else if (event.key === 'PageDown') target = player.time - 30 * DAY;
    else if (event.key === 'PageUp') target = player.time + 30 * DAY;
    if (target === null) return;
    event.preventDefault();
    event.stopPropagation();
    player.seek(target);
  });

  const describe = () => {
    const time = clamp(player.time, start, end);
    host.setAttribute('aria-valuenow', String(Math.min(totalDays, Math.floor((time - start) / DAY))));
    host.setAttribute('aria-valuetext', `${formatLongDate(time)}, ${formatCounter(player.index, total)}`);
  };

  const onFrame = () => {
    const day = Math.floor(clamp(player.time, start, end) / DAY);
    if (player.index !== lastIndex || day !== lastDay) {
      lastIndex = player.index;
      lastDay = day;
      describe();
    }
    if (dirty || xAt(player.time) !== lastX) draw();
  };
  player.addEventListener('frame', onFrame);

  const observer = new ResizeObserver(layout);
  observer.observe(host);
  const onPhone = () => layout();
  phone?.addEventListener('change', onPhone);
  document.fonts?.ready.then(layout).catch(() => {});
  layout();
  describe();

  return {
    isScrubbing: () => dragging,
    destroy() {
      cancelAnimationFrame(seekFrame);
      player.removeEventListener('frame', onFrame);
      phone?.removeEventListener('change', onPhone);
      observer.disconnect();
      canvas.remove();
      tip.remove();
    },
  };
}
