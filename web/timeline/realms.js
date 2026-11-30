// @ts-check
// Combined skies: which repositories a history charts, and the words the title card uses for them.
import { formatInt } from './format.js';

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */

const TINTS = 4;

/** The CSS colour of a repository's tint (--realm-0..3, repeating beyond four). @param {number} realm */
export const realmTint = (realm) => `var(--realm-${((realm % TINTS) + TINTS) % TINTS})`;

/** @param {RepoHistory} history */
export const isCombined = (history) => (history.repos?.length ?? 0) >= 2;

/** Repository names in chart order; empty on a single-repository sky. @param {RepoHistory} history */
export const realmNames = (history) => (isCombined(history) ? /** @type {NonNullable<RepoHistory['repos']>} */ (history.repos).map((repo) => repo.name) : []);

/** True when the sky was given a name of its own instead of "a & b". @param {RepoHistory} history */
export function isCustomName(history) {
  return isCombined(history) && history.repo.name !== realmNames(history).join(' & ');
}

/** Commits per repository. @param {RepoHistory} history */
export function commitsPerRealm(history) {
  const counts = new Array(realmNames(history).length).fill(0);
  if (counts.length === 0) return counts;
  for (const commit of history.commits) counts[Math.min(counts.length - 1, Math.max(0, commit.repo ?? 0))]++;
  return counts;
}

/** "fms 5,119 · fms-frontend 3,225 commits" @param {string[]} names @param {number[]} counts */
export function formatRealmStats(names, counts) {
  return `${names.map((name, i) => `${name} ${formatInt(counts[i])}`).join(' · ')} commits`;
}

/**
 * The title's font size: as large as fits `characters` across about 90% of the viewport.
 * @param {number} characters
 */
export function titleSize(characters) {
  const vw = Math.min(20, 90 / (Math.max(5, characters) * 0.46));
  return `clamp(44px, ${vw.toFixed(2)}vw, 176px)`;
}
