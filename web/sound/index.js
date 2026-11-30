// @ts-check
// Sonifies the history as the player plays it: a bell per commit over a breathing drone. Silent until enable().
import { Engine, follow } from './engine.js';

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
  /** @type {AudioContext | null} */
  let ctx = null;
  /** @type {Engine | null} */
  let engine = null;
  let muted = false;
  let destroyed = false;
  const clock = () => ctx?.currentTime ?? 0;
  const detach = follow(player, () => engine, clock);

  function start() {
    const AudioContextClass = globalThis.AudioContext ?? /** @type {any} */ (globalThis).webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      ctx = /** @type {AudioContext} */ (new AudioContextClass());
      const resumed = ctx.state === 'suspended' ? ctx.resume() : null;
      engine = new Engine(ctx, history);
      engine.setMuted(muted, ctx.currentTime);
      if (player.playing) engine.play(ctx.currentTime);
      void resumed?.catch(() => {});
    } catch (error) {
      console.warn('Constellate: sound is unavailable.', error);
      engine = null;
      void ctx?.close().catch(() => {});
      ctx = null;
    }
  }

  return {
    async enable() {
      if (destroyed) return;
      if (!ctx) start();
      if (ctx && ctx.state === 'suspended') {
        const context = ctx;
        await Promise.race([context.resume().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1500))]);
      }
    },
    isEnabled: () => engine !== null && ctx !== null && ctx.state !== 'closed',
    setMuted(value) {
      muted = value;
      if (engine && ctx) engine.setMuted(value, ctx.currentTime);
    },
    isMuted: () => muted,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      detach();
      engine?.destroy();
      engine = null;
      void ctx?.close().catch(() => {});
      ctx = null;
    },
  };
}
