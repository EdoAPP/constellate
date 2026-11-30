// @ts-check
// STUB — the extractor piece replaces this file (and adds its own modules under src/extract/).

/** @typedef {import('../../web/core/history.js').RepoHistory} RepoHistory */

/**
 * @typedef {object} ExtractOptions
 * @property {string} [since]        passed to `git log --since`
 * @property {number} [maxCommits]   keep only the newest N commits
 * @property {string[]} [exclude]    path prefixes to drop entirely, e.g. ["vendor/", "pnpm-lock.yaml"]
 * @property {(progress: { commits: number }) => void} [onProgress]
 */

/**
 * Reads a repository's history into the contract shape. Never includes email addresses.
 * @param {string} repoDir any directory inside a git work tree
 * @param {ExtractOptions} [options]
 * @returns {Promise<RepoHistory>}
 */
export async function extractHistory(repoDir, options = {}) {
  void repoDir;
  void options;
  throw new Error('extractHistory is not built yet');
}
