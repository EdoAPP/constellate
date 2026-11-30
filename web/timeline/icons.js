// @ts-check
// Inline SVG icons. All draw in currentColor on a 24px grid.
import { prefersReducedMotion, svg } from './dom.js';

const STROKE = 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
const open = (/** @type {string} */ extra = '') => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" ${extra}>`;

export const icons = {
  speakerOn: () =>
    svg(`${open(STROKE)}<path d="M4.5 9.5v5h3.2l4.3 3.5v-12L7.7 9.5z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6"/><path d="M18 6.8a7.4 7.4 0 0 1 0 10.4"/></svg>`),
  speakerOff: () =>
    svg(`${open(STROKE)}<path d="M4.5 9.5v5h3.2l4.3 3.5v-12L7.7 9.5z"/><path d="M16 9.5l4.5 5"/><path d="M20.5 9.5l-4.5 5"/></svg>`),
  postcard: () =>
    svg(`${open(STROKE)}<rect x="3.5" y="5.5" width="17" height="13" rx="1.5"/><path d="M12 8.6l.9 2.4 2.5.2-1.9 1.6.6 2.4L12 13.9l-2.1 1.3.6-2.4-1.9-1.6 2.5-.2z" stroke-width="1.2"/></svg>`),
  replay: () =>
    svg(`${open(STROKE)}<path d="M5.2 12a6.8 6.8 0 1 0 2.1-4.9"/><path d="M5 4.6v3.6h3.6"/></svg>`),
  help: () => svg(`${open(STROKE)}<path d="M9.4 9.3a2.7 2.7 0 1 1 3.8 2.5c-.8.4-1.2 1-1.2 1.8"/><path d="M12 17.2v.1" stroke-width="2"/></svg>`),
  close: () => svg(`${open(STROKE)}<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>`),
};

/** Two quads that make a play triangle, or the two bars of a pause. */
const SHAPES = {
  play: [
    [[7, 5], [13, 8.5], [13, 15.5], [7, 19]],
    [[13, 8.5], [19, 12], [19, 12], [13, 15.5]],
  ],
  pause: [
    [[6.5, 5], [10.5, 5], [10.5, 19], [6.5, 19]],
    [[13.5, 5], [17.5, 5], [17.5, 19], [13.5, 19]],
  ],
};

/** @param {number[][]} quad */
const toPoints = (quad) => quad.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');

/** A play/pause glyph whose points glide from one shape to the other. */
export function createPlayIcon() {
  const node = svg(
    `${open('fill="currentColor" stroke="currentColor" stroke-width="0.8" stroke-linejoin="round"')}<polygon/><polygon/></svg>`,
  );
  const polygons = /** @type {SVGPolygonElement[]} */ (Array.from(node.querySelectorAll('polygon')));
  /** @type {'play' | 'pause'} */
  let current = 'play';
  let frame = 0;

  /** @param {'play' | 'pause'} shape @param {number} [t] */
  const draw = (shape, t = 1, from = current) => {
    polygons.forEach((polygon, i) => {
      const a = SHAPES[from][i];
      const b = SHAPES[shape][i];
      polygon.setAttribute('points', toPoints(b.map(([x, y], k) => [a[k][0] + (x - a[k][0]) * t, a[k][1] + (y - a[k][1]) * t])));
    });
  };
  draw('play');

  return {
    node,
    /** @param {'play' | 'pause'} shape */
    set(shape) {
      if (shape === current) return;
      cancelAnimationFrame(frame);
      const from = current;
      current = shape;
      if (prefersReducedMotion()) return draw(shape);
      const began = performance.now();
      const step = (/** @type {number} */ now) => {
        const t = Math.min(1, (now - began) / 220);
        draw(shape, 1 - Math.pow(1 - t, 3), from);
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    },
    destroy: () => cancelAnimationFrame(frame),
  };
}
