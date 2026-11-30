// @ts-check
// Small helpers shared by the sky tests.
import { readFileSync } from 'node:fs';
import { describePath } from '../../web/core/history.js';

/** @typedef {import('../../web/core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../../web/core/history.js').Change} Change */

/** @returns {RepoHistory} */
export function demoHistory() {
  return JSON.parse(readFileSync(new URL('../../web/fixtures/demo.json', import.meta.url), 'utf8'));
}

/** Two repositories charted together (aurora + aurora-web). @returns {RepoHistory} */
export function pairHistory() {
  return JSON.parse(readFileSync(new URL('../../web/fixtures/pair.json', import.meta.url), 'utf8'));
}

/**
 * Builds a history from paths and a list of commits, each a list of [kind, path, add, del, from?].
 * @param {string[]} paths
 * @param {Array<Array<[Change['kind'], string, number, number, string?]>>} commits
 * @param {number} [authors]
 * @returns {RepoHistory}
 */
export function historyOf(paths, commits = [], authors = 2) {
  const ids = new Map(paths.map((p, i) => [p, i]));
  const id = (/** @type {string} */ p) => /** @type {number} */ (ids.get(p));
  return {
    version: 1,
    repo: { name: 'test', head: 'h', branch: 'main', generatedAt: 0 },
    authors: Array.from({ length: authors }, (_, i) => ({ id: i, name: `Author ${i}`, commits: 0, lines: 0 })),
    files: paths.map((path, i) => ({ id: i, path, ...describePath(path) })),
    commits: commits.map((changes, i) => ({
      sha: i.toString(16).padStart(10, '0'),
      at: 1_700_000_000 + i * 3600,
      author: i % authors,
      subject: `commit ${i}`,
      pr: null,
      changes: changes.map(([kind, path, add, del, from]) => (kind === 'R' ? { file: id(path), kind, add, del, from: id(/** @type {string} */ (from)) } : { file: id(path), kind, add, del })),
    })),
  };
}
