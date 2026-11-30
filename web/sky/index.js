// @ts-check
// STUB — the sky piece replaces this file (and adds its own modules under web/sky/).

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../core/player.js').Player} Player */

/**
 * @typedef {object} SkyHandle
 * @property {(options?: PostcardOptions) => Promise<Blob>} postcard  renders the sky as it stands now into a print-style PNG
 * @property {() => void} destroy
 */

/**
 * @typedef {object} PostcardOptions
 * @property {number} [width]   pixels, default 3000
 * @property {number} [height]  pixels, default 2000
 */

/**
 * Draws the sky on `canvas` and the overlay text in `hud`, following `player`.
 * On mount, draw the state at player.index; afterwards follow its events.
 * @param {{ canvas: HTMLCanvasElement, hud: HTMLElement, history: RepoHistory, player: Player }} options
 * @returns {SkyHandle}
 */
export function mountSky({ canvas, hud, history, player }) {
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const draw = () => {
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    ctx.fillStyle = '#05070f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#f2e8d5';
    ctx.font = '16px Georgia';
    ctx.fillText(`${history.repo.name} — ${player.index} of ${history.commits.length} commits`, 24, 40);
  };
  player.addEventListener('frame', draw);
  hud.textContent = '';
  return {
    postcard: () => new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('empty canvas'))), 'image/png')),
    destroy: () => player.removeEventListener('frame', draw),
  };
}
