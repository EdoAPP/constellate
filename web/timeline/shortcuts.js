// @ts-check
// The "?" sheet.
import { el } from './dom.js';
import { icons } from './icons.js';
import { SHORTCUTS } from './keys.js';

/** @param {HTMLElement} root */
export function mountShortcuts(root) {
  const sheet = el('div', 'tl-sheet');
  sheet.hidden = true;
  const panel = el('div', 'tl-sheet-panel', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Keyboard shortcuts', tabindex: '-1' });
  const heading = el('h2', 'tl-sheet-title');
  heading.textContent = 'Keys of the chart';
  const close = el('button', 'tl-icon tl-sheet-close', { type: 'button', 'aria-label': 'Close shortcuts' });
  close.append(icons.close());
  const list = el('dl', 'tl-sheet-list');
  for (const { keys, label } of SHORTCUTS) {
    const row = el('div', 'tl-sheet-row');
    const term = el('dt');
    keys.forEach((key, i) => {
      if (i > 0) term.append(' ');
      const cap = el('kbd');
      cap.textContent = key;
      term.append(cap);
    });
    const description = el('dd');
    description.textContent = label;
    row.append(term, description);
    list.append(row);
  }
  panel.append(heading, close, list);
  sheet.append(panel);
  root.append(sheet);

  /** @type {Element | null} */
  let returnTo = null;
  const api = {
    isOpen: () => !sheet.hidden,
    open() {
      if (!sheet.hidden) return;
      returnTo = document.activeElement;
      sheet.hidden = false;
      void sheet.offsetWidth;
      sheet.classList.add('is-open');
      panel.focus({ preventScroll: true });
    },
    close() {
      if (sheet.hidden) return;
      sheet.classList.remove('is-open');
      sheet.hidden = true;
      if (returnTo instanceof HTMLElement) returnTo.focus({ preventScroll: true });
      returnTo = null;
    },
    toggle() {
      if (api.isOpen()) api.close();
      else api.open();
    },
    destroy: () => sheet.remove(),
  };
  close.addEventListener('click', api.close);
  sheet.addEventListener('pointerdown', (event) => {
    if (event.target === sheet) api.close();
  });
  return api;
}
