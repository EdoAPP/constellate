// @ts-check
// The title card, the bottom bar and the keyboard. The only piece that drives the player, enables sound or saves postcards.
import { DAY } from './density.js';
import { el, prefersReducedMotion } from './dom.js';
import { formatCounter, formatLongDate, formatMultiplier, postcardFilename } from './format.js';
import { createPlayIcon, icons } from './icons.js';
import { mountIntro } from './intro.js';
import { bindKeyboard } from './keys.js';
import { mountNotes } from './notes.js';
import { isCombined } from './realms.js';
import { mountScrubber } from './scrubber.js';
import { mountShortcuts } from './shortcuts.js';
import { cycleSpeed, nearestSpeed, speedFor, stepSpeed } from './speed.js';

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../core/player.js').Player} Player */
/** @typedef {import('../sky/index.js').SkyHandle} SkyHandle */
/** @typedef {import('../sound/index.js').SoundHandle} SoundHandle */

const IDLE_MS = 3000;

/**
 * Renders the title card into `intro` and the playback controls into `root`, and owns keyboard shortcuts.
 * @param {{ root: HTMLElement, intro: HTMLElement, history: RepoHistory, player: Player, sky: SkyHandle, sound: SoundHandle }} options
 * @returns {{ destroy: () => void }}
 */
export function mountTimeline({ root, intro, history, player, sky, sound }) {
  const total = history.commits.length;
  /** @type {(() => void)[]} */
  const cleanups = [];
  /**
   * @param {EventTarget} target
   * @param {string} type
   * @param {EventListenerOrEventListenerObject} handler
   * @param {AddEventListenerOptions} [options]
   */
  const listen = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    cleanups.push(() => target.removeEventListener(type, handler, options));
  };

  root.textContent = '';
  const bar = el('div', 'tl-bar');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Playback controls');
  bar.classList.toggle('is-combined', isCombined(history));

  const left = el('div', 'tl-left');
  const playButton = el('button', 'tl-play', { type: 'button' });
  const playIcon = createPlayIcon();
  const replayIcon = icons.replay();
  replayIcon.classList.add('tl-replay-icon');
  playIcon.node.classList.add('tl-play-icon');
  const playLabel = el('span', 'tl-play-label');
  playLabel.textContent = 'Replay';
  playButton.append(playIcon.node, replayIcon, playLabel);
  const when = el('div', 'tl-when');
  const dateText = el('div', 'tl-date');
  const counterText = el('div', 'tl-count');
  when.append(dateText, counterText);
  left.append(playButton, when);

  const scrubHost = el('div', 'tl-scrub');

  const right = el('div', 'tl-right');
  const speedButton = el('button', 'tl-speed', { type: 'button' });
  const muteButton = el('button', 'tl-icon tl-mute', { type: 'button' });
  const postcardButton = el('button', 'tl-icon tl-postcard', { type: 'button', 'aria-label': 'Save a postcard', title: 'Save a postcard (P)' });
  postcardButton.append(icons.postcard());
  const helpButton = el('button', 'tl-icon tl-help', { type: 'button', 'aria-label': 'Keyboard shortcuts', title: 'Keyboard shortcuts (?)' });
  helpButton.append(icons.help());
  right.append(speedButton, muteButton, postcardButton, helpButton);

  bar.append(left, scrubHost, right);
  root.append(bar);
  const notes = mountNotes(root);
  const sheet = mountShortcuts(root);

  const scrubber = mountScrubber({ host: scrubHost, history, player, onScrub: () => renderPlay() });

  // ——— play / pause / replay
  const atEnd = () => total > 0 && player.index >= total;
  const isPlaying = () => player.playing || scrubber.isScrubbing();

  function renderPlay() {
    const playing = isPlaying();
    const ended = atEnd() && !playing;
    playIcon.set(playing ? 'pause' : 'play');
    bar.classList.toggle('is-ended', ended);
    bar.classList.toggle('is-playing', playing);
    const label = ended ? 'Replay' : playing ? 'Pause' : 'Play';
    playButton.setAttribute('aria-label', label);
    playButton.title = `${label} (Space)`;
    notes.setHint(ended);
  }

  // ——— date and counter, written only when they change
  let shownDay = NaN;
  let shownIndex = -1;
  function renderWhen() {
    const day = Math.floor(Math.max(player.time, player.start) / DAY);
    if (day !== shownDay) {
      shownDay = day;
      dateText.textContent = formatLongDate(Math.max(player.time, player.start));
    }
    if (player.index !== shownIndex) {
      shownIndex = player.index;
      counterText.textContent = formatCounter(player.index, total);
    }
  }

  // ——— speed
  const speedIndex = () => nearestSpeed(player.daysPerSecond / player.baseDaysPerSecond);
  function renderSpeed() {
    const multiplier = player.daysPerSecond / player.baseDaysPerSecond;
    const text = formatMultiplier(multiplier);
    if (speedButton.textContent !== text) {
      speedButton.textContent = text;
      if (!prefersReducedMotion()) {
        speedButton.classList.remove('bump');
        void speedButton.offsetWidth;
        speedButton.classList.add('bump');
      }
    }
    speedButton.setAttribute('aria-label', `Playback speed ${text}. Press to change.`);
    speedButton.title = 'Playback speed (↑ ↓)';
  }
  /** @param {number} index */
  const setSpeedIndex = (index) => player.setSpeed(speedFor(player.baseDaysPerSecond, index));

  // ——— sound
  function renderMute() {
    const enabled = sound.isEnabled();
    const muted = sound.isMuted();
    muteButton.replaceChildren(enabled && !muted ? icons.speakerOn() : icons.speakerOff());
    muteButton.classList.toggle('is-inactive', !enabled);
    muteButton.setAttribute('aria-pressed', String(enabled && muted));
    muteButton.setAttribute('aria-label', !enabled ? 'Sound is off. Turn sound on.' : muted ? 'Unmute' : 'Mute');
    muteButton.title = !enabled ? 'Sound is off. Click to turn it on (M)' : muted ? 'Unmute (M)' : 'Mute (M)';
  }
  async function toggleMute() {
    if (!sound.isEnabled()) {
      try {
        await sound.enable();
      } catch {
        void notes.toast('Sound is unavailable here');
      }
      if (sound.isEnabled()) sound.setMuted(false);
    } else {
      sound.setMuted(!sound.isMuted());
    }
    renderMute();
    if (sound.isEnabled()) void notes.toast(sound.isMuted() ? 'Sound off' : 'Sound on', 1400);
  }

  // ——— postcard
  let saving = false;
  async function savePostcard() {
    if (saving) return;
    saving = true;
    postcardButton.setAttribute('aria-busy', 'true');
    const date = Math.max(player.time, player.start);
    try {
      shutter();
      const blob = await sky.postcard();
      const filename = postcardFilename(history.repo.name, date);
      const downloads = await hostDownloads();
      if (downloads) {
        try {
          await downloads.save({ filename, data: blob });
          void notes.toast('Postcard saved');
        } catch (error) {
          if (/** @type {{ code?: string }} */ (error)?.code !== 'declined') void notes.toast('Could not save the postcard');
        }
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = el('a', '', { href: url, download: filename });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      void notes.toast('Postcard saved');
    } catch {
      void notes.toast('Could not save the postcard');
    } finally {
      saving = false;
      postcardButton.removeAttribute('aria-busy');
    }
  }
  // Inside a claude.ai artifact the sandbox blocks <a download>; the host's downloads capability saves instead.
  /** @returns {Promise<{ save: (request: { filename: string, data: Blob }) => Promise<unknown> } | null>} */
  async function hostDownloads() {
    const host = /** @type {any} */ (window).claude;
    if (typeof host?.use !== 'function') return null;
    try {
      return await host.use('downloads');
    } catch {
      return null;
    }
  }
  function shutter() {
    if (prefersReducedMotion()) return;
    const flash = el('div', 'tl-flash');
    root.append(flash);
    flash.addEventListener('animationend', () => flash.remove(), { once: true });
    setTimeout(() => flash.remove(), 800);
  }

  function toggleFullscreen() {
    try {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      else void document.documentElement.requestFullscreen().catch(() => {});
    } catch {
      // Fullscreen is a nicety.
    }
  }

  // ——— actions shared by the buttons and the keyboard
  const actions = {
    toggle: () => player.toggle(),
    prev: () => player.seekToIndex(player.index - 1),
    next: () => player.seekToIndex(player.index + 1),
    back30: () => player.seek(player.time - 30 * DAY),
    forward30: () => player.seek(player.time + 30 * DAY),
    start: () => player.seekToIndex(0),
    end: () => player.seek(player.end),
    faster: () => setSpeedIndex(stepSpeed(speedIndex(), 1)),
    slower: () => setSpeedIndex(stepSpeed(speedIndex(), -1)),
    mute: () => void toggleMute(),
    postcard: () => void savePostcard(),
    fullscreen: toggleFullscreen,
    help: () => sheet.toggle(),
  };

  /** @param {HTMLElement} button @param {() => void} action */
  const press = (button, action) =>
    listen(button, 'click', (event) => {
      action();
      if (/** @type {MouseEvent} */ (event).detail > 0) button.blur();
    });
  press(playButton, actions.toggle);
  press(speedButton, () => setSpeedIndex(cycleSpeed(speedIndex())));
  press(muteButton, actions.mute);
  press(postcardButton, actions.postcard);
  press(helpButton, actions.help);

  // ——— the title card
  const introCard = mountIntro({
    intro,
    shell: root,
    history,
    enableSound: () => sound.enable(),
    play: () => player.play(),
    onBegun: renderMute,
  });

  // ——— keyboard
  cleanups.push(
    bindKeyboard({
      mode: () => (introCard.isOpen() ? 'intro' : sheet.isOpen() ? 'sheet' : 'main'),
      handlers: { ...actions, begin: () => void introCard.begin(), beginSilent: () => void introCard.beginSilent() },
    }),
  );

  // ——— fade the bar while the sky plays
  let lastActivity = performance.now();
  let hovering = false;
  let idle = false;
  const wake = () => {
    lastActivity = performance.now();
    if (idle) {
      idle = false;
      bar.classList.remove('is-idle');
    }
  };
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'focusin', 'wheel']) listen(document, type, wake, { passive: true });
  listen(bar, 'pointerenter', () => (hovering = true));
  listen(bar, 'pointerleave', () => (hovering = false));

  function onFrame() {
    renderWhen();
    const shouldIdle = player.playing && !hovering && !scrubber.isScrubbing() && !sheet.isOpen() && performance.now() - lastActivity > IDLE_MS;
    if (shouldIdle !== idle) {
      idle = shouldIdle;
      bar.classList.toggle('is-idle', idle);
    }
  }
  listen(player, 'frame', onFrame);
  for (const type of ['play', 'pause', 'end', 'seek']) listen(player, type, () => renderPlay());
  listen(player, 'speed', renderSpeed);
  listen(player, 'play', wake);

  renderPlay();
  renderWhen();
  renderSpeed();
  renderMute();

  return {
    destroy() {
      for (const undo of cleanups.splice(0)) undo();
      scrubber.destroy();
      playIcon.destroy();
      introCard.destroy();
      notes.destroy();
      sheet.destroy();
      root.textContent = '';
    },
  };
}
