// @ts-check
// Charts several repositories as one sky. Frozen: change it only through the coordinator.
import { describePath } from './history.js';

/** @typedef {import('./history.js').RepoHistory} RepoHistory */
/** @typedef {import('./history.js').Author} Author */
/** @typedef {import('./history.js').FileNode} FileNode */
/** @typedef {import('./history.js').Commit} Commit */

/**
 * Combines single-repository histories into one combined sky.
 * - Repository names become unique ("app", "app-2") and lose any "/".
 * - Paths gain a "<repo name>/" prefix; file ids follow repository order.
 * - Authors whose names match ignoring case and surrounding spaces become one person, shown under the spelling with
 *   a capital letter if any has one, then the one with the most commits, then the first seen.
 * - Commits interleave by time; ties keep repository order, then each repository's own order.
 * Given one history, returns it unchanged apart from `options.name`.
 * @param {RepoHistory[]} histories  one per repository, in chart order (left to right)
 * @param {{ name?: string }} [options]  the sky's display name; defaults to the repository names joined with " & "
 * @returns {RepoHistory}
 */
export function combineHistories(histories, options = {}) {
  if (histories.length === 0) throw new Error('combineHistories needs at least one history');
  if (histories.some((h) => h.repos !== undefined)) throw new Error('combineHistories takes single-repository histories');
  if (histories.length === 1) {
    const [only] = histories;
    return options.name ? { ...only, repo: { ...only.repo, name: options.name } } : only;
  }

  const names = uniqueNames(histories.map((h) => h.repo.name.replaceAll('/', '-') || 'repo'));
  const repos = histories.map((h, r) => ({ ...h.repo, name: names[r] }));

  /** @type {FileNode[]} */
  const files = [];
  /** @type {number[]} */
  const offsets = [];
  for (const [r, h] of histories.entries()) {
    offsets.push(files.length);
    for (const f of h.files) {
      const path = `${names[r]}/${f.path}`;
      files.push({ id: files.length, path, ...describePath(path), repo: r });
    }
  }

  const merged = histories.flatMap((h, r) => h.commits.map((commit) => ({ commit, r }))).sort((a, b) => a.commit.at - b.commit.at);
  /** @type {Map<string, Author>} */
  const byName = new Map();
  /** @type {Map<Author, Map<string, number>>} */
  const spellings = new Map();
  /** @type {Author[]} */
  const authors = [];
  /** @type {Commit[]} */
  const commits = merged.map(({ commit, r }) => {
    const name = histories[r].authors[commit.author].name.trim();
    const key = name.toLowerCase();
    let author = byName.get(key);
    if (!author) {
      author = { id: authors.length, name, commits: 0, lines: 0 };
      byName.set(key, author);
      authors.push(author);
      spellings.set(author, new Map());
    }
    const seen = /** @type {Map<string, number>} */ (spellings.get(author));
    seen.set(name, (seen.get(name) ?? 0) + 1);
    const changes = commit.changes.map((ch) => {
      const moved = { ...ch, file: ch.file + offsets[r] };
      if (ch.from !== undefined) moved.from = ch.from + offsets[r];
      return moved;
    });
    author.commits += 1;
    author.lines += changes.reduce((sum, ch) => sum + ch.add + ch.del, 0);
    return { ...commit, author: author.id, changes, repo: r };
  });

  for (const [author, seen] of spellings) author.name = preferredSpelling(seen);

  return {
    version: 1,
    repo: {
      name: options.name || names.join(' & '),
      head: repos[0].head,
      branch: repos[0].branch,
      generatedAt: Math.max(...repos.map((r) => r.generatedAt)),
    },
    repos,
    authors,
    files,
    commits,
  };
}

/**
 * @param {Map<string, number>} seen  spelling → commits, in first-seen order
 */
export function preferredSpelling(seen) {
  let best = '';
  let bestScore = -1;
  for (const [spelling, commits] of seen) {
    const score = (/\p{Lu}/u.test(spelling) ? 1e9 : 0) + commits;
    if (score > bestScore) {
      best = spelling;
      bestScore = score;
    }
  }
  return best;
}

/** @param {string[]} names */
function uniqueNames(names) {
  const seen = new Set();
  return names.map((name) => {
    let unique = name;
    for (let n = 2; seen.has(unique); n++) unique = `${name}-${n}`;
    seen.add(unique);
    return unique;
  });
}
