// @ts-check
// Wiring only. Owned by the coordinator; pieces change their own modules, not this file.
import { validateHistory } from './core/history.js';
import { Player } from './core/player.js';
import { mountSky } from './sky/index.js';
import { mountSound } from './sound/index.js';
import { mountTimeline } from './timeline/index.js';

/** @typedef {import('./core/history.js').RepoHistory} RepoHistory */

const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));

/** @returns {Promise<RepoHistory>} */
async function loadHistory() {
  const source = new URLSearchParams(location.search).get('history') ?? 'history.json';
  const response = await fetch(source);
  if (!response.ok) throw new Error(`Could not load ${source} (${response.status})`);
  const history = await response.json();
  const problems = validateHistory(history);
  if (problems.length) throw new Error(`${source} does not match the history contract:\n${problems.join('\n')}`);
  return history;
}

try {
  const history = await loadHistory();
  document.title = `${history.repo.name} · Constellate`;
  const player = new Player(history);
  const sky = mountSky({ canvas: /** @type {HTMLCanvasElement} */ (byId('sky')), hud: byId('hud'), history, player });
  const sound = mountSound({ history, player });
  mountTimeline({ root: byId('timeline'), intro: byId('intro'), history, player, sky, sound });
  Object.assign(window, { constellate: { history, player, sky, sound } });
} catch (error) {
  const box = document.createElement('div');
  box.className = 'load-error';
  const title = document.createElement('div');
  title.textContent = 'The sky is overcast.';
  const detail = document.createElement('pre');
  detail.textContent = error instanceof Error ? error.message : String(error);
  box.append(title, detail);
  document.body.append(box);
  throw error;
}
