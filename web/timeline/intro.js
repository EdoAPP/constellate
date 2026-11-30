// @ts-check
// The title card: the first thing you see, and the one user gesture that lets sound start.
import { el, prefersReducedMotion, svg, wait } from './dom.js';
import { formatRange, formatStats } from './format.js';

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */

export const FADE_MS = 600;
const ENABLE_TIMEOUT_MS = 2000;

const ORNAMENT = `<svg class="intro-ornament" viewBox="0 0 160 14" width="160" height="14" aria-hidden="true" focusable="false">
  <path d="M0 7h66M94 7h66" fill="none" stroke="currentColor" stroke-width="1" opacity=".55"/>
  <path d="M80 1.5l1.6 4.2 4.4.3-3.4 2.9 1.1 4.3L80 10.9l-3.7 2.3 1.1-4.3L74 6l4.4-.3z" fill="currentColor"/>
</svg>`;

/**
 * @param {object} options
 * @param {HTMLElement} options.intro
 * @param {HTMLElement} options.shell  the controls, kept inert while the card is up
 * @param {RepoHistory} options.history
 * @param {() => Promise<void>} options.enableSound
 * @param {() => void} options.play
 * @param {() => void} [options.onBegun]
 */
export function mountIntro({ intro, shell, history, enableSound, play, onBegun }) {
  const { commits, repo } = history;
  const hasRange = commits.length > 0;

  intro.textContent = '';
  intro.hidden = false;
  intro.classList.remove('is-leaving');
  intro.setAttribute('role', 'dialog');
  intro.setAttribute('aria-modal', 'true');
  intro.setAttribute('aria-labelledby', 'intro-title');

  const card = el('div', 'intro-card');
  const eyebrow = el('p', 'intro-eyebrow');
  eyebrow.textContent = 'A sky chart of';
  const title = el('h1', 'intro-title', { id: 'intro-title' });
  title.textContent = repo.name;
  const nameSize = Math.min(20, 90 / (Math.max(5, repo.name.length) * 0.46));
  title.style.setProperty('--title-size', `clamp(44px, ${nameSize.toFixed(2)}vw, 176px)`);
  const range = el('p', 'intro-range');
  range.textContent = hasRange ? formatRange(commits[0].at, commits[commits.length - 1].at) : 'An empty sky';
  const ornament = svg(ORNAMENT);
  const stats = el('p', 'intro-stats');
  stats.textContent = formatStats(history);

  const begin = el('button', 'intro-begin', { type: 'button' });
  begin.textContent = 'Begin';
  const note = el('p', 'intro-note');
  note.textContent = 'with sound';
  const silent = el('button', 'intro-silent', { type: 'button' });
  silent.textContent = 'begin in silence';
  card.append(eyebrow, title, range, ornament, stats, begin, note, silent);
  intro.append(card);

  shell.inert = true;
  let open = true;
  let started = false;

  /** @param {boolean} withSound */
  async function start(withSound) {
    if (started) return;
    started = true;
    begin.disabled = true;
    silent.disabled = true;
    if (withSound) {
      try {
        await Promise.race([enableSound(), wait(ENABLE_TIMEOUT_MS)]);
      } catch {
        // Sound is optional; the sky plays on without it.
      }
    }
    intro.classList.add('is-leaving');
    await wait(prefersReducedMotion() ? 0 : FADE_MS);
    intro.hidden = true;
    open = false;
    shell.inert = false;
    play();
    onBegun?.();
  }

  begin.addEventListener('click', () => void start(true));
  silent.addEventListener('click', () => void start(false));
  begin.focus({ preventScroll: true });

  return {
    isOpen: () => open,
    begin: () => start(true),
    beginSilent: () => start(false),
    destroy() {
      shell.inert = false;
      intro.textContent = '';
      intro.hidden = true;
      open = false;
    },
  };
}
