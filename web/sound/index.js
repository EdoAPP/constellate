// @ts-check
// STUB — the sound piece replaces this file (and adds its own modules under web/sound/).

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../core/player.js').Player} Player */

/**
 * @typedef {object} SoundHandle
 * @property {() => Promise<void>} enable  creates/resumes the AudioContext; call from a user gesture; idempotent
 * @property {() => boolean} isEnabled
 * @property {(muted: boolean) => void} setMuted
 * @property {() => boolean} isMuted
 * @property {() => void} destroy
 */

/**
 * Sonifies the history as `player` plays it. Silent until enable() succeeds.
 * @param {{ history: RepoHistory, player: Player }} options
 * @returns {SoundHandle}
 */
export function mountSound({ history, player }) {
  void history;
  void player;
  let enabled = false;
  let muted = false;
  return {
    enable: async () => {
      enabled = true;
    },
    isEnabled: () => enabled,
    setMuted: (value) => {
      muted = value;
    },
    isMuted: () => muted,
    destroy: () => {},
  };
}
