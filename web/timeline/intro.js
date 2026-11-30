// @ts-check
// The title card: the first thing you see, and the one user gesture that lets sound start.
import { el, prefersReducedMotion, svg, wait } from './dom.js';
import { formatInt, formatRange, formatStats } from './format.js';
import { commitsPerRealm, isCombined, isCustomName, realmNames, realmTint, titleSize } from './realms.js';

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */

export const FADE_MS = 600;
const ENABLE_TIMEOUT_MS = 2000;

const ORNAMENT = `<svg class="intro-ornament" viewBox="0 0 160 14" width="160" height="14" aria-hidden="true" focusable="false">
  <path d="M0 7h66M94 7h66" fill="none" stroke="currentColor" stroke-width="1" opacity=".55"/>
  <path d="M80 1.5l1.6 4.2 4.4.3-3.4 2.9 1.1 4.3L80 10.9l-3.7 2.3 1.1-4.3L74 6l4.4-.3z" fill="currentColor"/>
</svg>`;

/** A repository's name in its tint. @param {string} name @param {number} realm */
function tinted(name, realm) {
  const span = el('span', 'intro-tinted');
  span.style.setProperty('--tint', realmTint(realm));
  span.textContent = name;
  return span;
}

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
  const names = realmNames(history);
  const combined = isCombined(history);
  const title = el('h1', 'intro-title', { id: 'intro-title' });
  /** @type {HTMLElement | null} */
  let subtitle = null;
  if (combined && !isCustomName(history)) {
    title.classList.add('is-pair');
    names.forEach((name, i) => {
      if (i > 0) {
        const ampersand = el('span', 'intro-amp');
        ampersand.textContent = '&';
        title.append(' ', ampersand, ' ');
      }
      const label = el('span', 'intro-realm');
      label.style.setProperty('--tint', realmTint(i));
      label.textContent = name;
      title.append(label);
    });
    title.style.setProperty('--title-size', titleSize(names.join(' & ').length));
  } else {
    title.textContent = repo.name;
    title.style.setProperty('--title-size', titleSize(repo.name.length));
    if (combined) {
      subtitle = el('p', 'intro-realms');
      names.forEach((name, i) => {
        if (i > 0) subtitle?.append(' · ');
        subtitle?.append(tinted(name, i));
      });
    }
  }
  const range = el('p', 'intro-range');
  range.textContent = hasRange ? formatRange(commits[0].at, commits[commits.length - 1].at) : 'An empty sky';
  const ornament = svg(ORNAMENT);
  const stats = el('p', 'intro-stats');
  stats.textContent = formatStats(history);
  /** @type {HTMLElement | null} */
  let perRealm = null;
  if (combined) {
    const counts = commitsPerRealm(history);
    perRealm = el('p', 'intro-stats intro-stats-realms');
    names.forEach((name, i) => {
      if (i > 0) perRealm?.append(' · ');
      perRealm?.append(tinted(name, i), ` ${formatInt(counts[i])}`);
    });
    perRealm.append(' commits');
  }

  const begin = el('button', 'intro-begin', { type: 'button' });
  begin.textContent = 'Begin';
  const note = el('p', 'intro-note');
  note.textContent = 'with sound';
  const silent = el('button', 'intro-silent', { type: 'button' });
  silent.textContent = 'begin in silence';
  card.append(eyebrow, title, ...(subtitle ? [subtitle] : []), range, ornament, stats, ...(perRealm ? [perRealm] : []), begin, note, silent);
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
