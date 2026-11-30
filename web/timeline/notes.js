// @ts-check
// The strip just above the bar: toasts that fade, and the line that appears at the end.
import { el, prefersReducedMotion, wait } from './dom.js';

/** @param {HTMLElement} root */
export function mountNotes(root) {
  const strip = el('div', 'tl-notes');
  strip.setAttribute('aria-live', 'polite');
  const hint = el('p', 'tl-hint');
  hint.textContent = 'Press P to keep this sky as a postcard.';
  strip.append(hint);
  root.prepend(strip);

  return {
    /** @param {string} text @param {number} [ms] */
    async toast(text, ms = 2200) {
      const node = el('p', 'tl-toast');
      node.textContent = text;
      strip.append(node);
      void node.offsetWidth;
      node.classList.add('is-visible');
      await wait(ms);
      node.classList.remove('is-visible');
      await wait(prefersReducedMotion() ? 0 : 400);
      node.remove();
    },
    /** @param {boolean} visible */
    setHint(visible) {
      hint.classList.toggle('is-visible', visible);
    },
    destroy: () => strip.remove(),
  };
}
