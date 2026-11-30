// @ts-check
// Speed steps, as multiples of the player's base pace.
import { MAX_DAYS_PER_SECOND, MIN_DAYS_PER_SECOND } from '../core/player.js';

export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];
export const NORMAL_SPEED = 2;

/** Step up or down, stopping at the ends. @param {number} index @param {number} delta */
export function stepSpeed(index, delta) {
  return Math.min(SPEEDS.length - 1, Math.max(0, index + delta));
}

/** The next step, wrapping from the fastest back to the slowest. @param {number} index */
export function cycleSpeed(index) {
  return (index + 1) % SPEEDS.length;
}

/** The step closest to a multiplier, by ratio. @param {number} multiplier */
export function nearestSpeed(multiplier) {
  if (!(multiplier > 0)) return NORMAL_SPEED;
  let best = 0;
  for (let i = 1; i < SPEEDS.length; i++) {
    if (Math.abs(Math.log(multiplier / SPEEDS[i])) < Math.abs(Math.log(multiplier / SPEEDS[best]))) best = i;
  }
  return best;
}

/** Days per second for a step, within what the player allows. @param {number} base @param {number} index */
export function speedFor(base, index) {
  return Math.min(MAX_DAYS_PER_SECOND, Math.max(MIN_DAYS_PER_SECOND, base * SPEEDS[index]));
}
