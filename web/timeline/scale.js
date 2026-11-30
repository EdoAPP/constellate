// @ts-check
// Pixel <-> time mapping for the scrubber track, plus tooltip placement.

/**
 * @param {number} time unix seconds
 * @param {number} start unix seconds at the left edge
 * @param {number} end unix seconds at the right edge
 * @param {number} left px
 * @param {number} right px
 */
export function timeToX(time, start, end, left, right) {
  const span = end - start;
  if (!(span > 0)) return left;
  return left + clamp((time - start) / span, 0, 1) * (right - left);
}

/**
 * @param {number} x px
 * @param {number} start
 * @param {number} end
 * @param {number} left
 * @param {number} right
 */
export function xToTime(x, start, end, left, right) {
  const width = right - left;
  if (!(width > 0)) return start;
  return start + clamp((x - left) / width, 0, 1) * (end - start);
}

/**
 * Left edge (px, in the host's own coordinates) for a tooltip centred on `x` that stays inside the viewport.
 * @param {number} x pointer x inside the host
 * @param {number} tipWidth
 * @param {number} hostLeft host's left edge in the viewport
 * @param {number} viewportWidth
 * @param {number} [margin]
 */
export function placeTooltip(x, tipWidth, hostLeft, viewportWidth, margin = 8) {
  const min = margin - hostLeft;
  const max = viewportWidth - margin - tipWidth - hostLeft;
  return max < min ? min : clamp(x - tipWidth / 2, min, max);
}

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
