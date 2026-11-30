// @ts-check
// STUB — the timeline piece replaces this file (and adds its own modules under web/timeline/).

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../core/player.js').Player} Player */
/** @typedef {import('../sky/index.js').SkyHandle} SkyHandle */
/** @typedef {import('../sound/index.js').SoundHandle} SoundHandle */

/**
 * Renders the title card into `intro` and the playback controls into `root`, and owns keyboard shortcuts.
 * @param {{ root: HTMLElement, intro: HTMLElement, history: RepoHistory, player: Player, sky: SkyHandle, sound: SoundHandle }} options
 * @returns {{ destroy: () => void }}
 */
export function mountTimeline({ root, intro, history, player, sky, sound }) {
  void history;
  void sky;
  intro.hidden = true;
  const button = document.createElement('button');
  button.textContent = 'Play';
  button.addEventListener('click', async () => {
    await sound.enable();
    player.toggle();
  });
  player.addEventListener('play', () => (button.textContent = 'Pause'));
  player.addEventListener('pause', () => (button.textContent = 'Play'));
  root.append(button);
  return { destroy: () => button.remove() };
}
