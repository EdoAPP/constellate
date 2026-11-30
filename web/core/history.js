// @ts-check
// The data contract between the extractor (Node) and the page (browser).
// Frozen: change it only through the coordinator.

/**
 * @typedef {object} RepoHistory
 * @property {1} version
 * @property {RepoMeta} repo        the sky itself: on a combined sky, its display name (e.g. "fms & fms-frontend")
 *                                   with the first repository's head and branch
 * @property {RepoMeta[]} [repos]    combined sky only (two or more repositories charted together): one entry per
 *                                   repository, in chart order (left to right); FileNode.repo and Commit.repo index into it
 * @property {Author[]} authors   authors[i].id === i
 * @property {FileNode[]} files   files[i].id === i; one node per distinct path ever seen
 * @property {Commit[]} commits   ascending by `at`; ties keep git's order (oldest first)
 */

/**
 * @typedef {object} RepoMeta
 * @property {string} name         basename of the repo root, e.g. "fms"; within `repos`, unique and free of "/"
 * @property {string} head         full sha of HEAD at extraction
 * @property {string} branch       current branch, or "HEAD" when detached
 * @property {number} generatedAt  unix seconds
 */

/**
 * @typedef {object} Author
 * @property {number} id
 * @property {string} name     display name, .mailmap-resolved (git %aN); never an email address
 * @property {number} commits  commits by this author in `commits`
 * @property {number} lines    sum of add + del over those commits
 */

/**
 * @typedef {object} FileNode
 * @property {number} id
 * @property {string} path  repo-relative, forward slashes, no leading "./"; on a combined sky prefixed with
 *                          "<repos[repo].name>/", so `top` is the repository's name
 * @property {string} top   first path segment, or "." for files at the repo root
 * @property {string} dir   parent directory, or "." at the root
 * @property {string} ext   lowercased extension without the dot, "" when none ("Dockerfile" → "", ".env" → "")
 * @property {number} [repo]  combined sky only: index into `repos`
 */

/**
 * @typedef {object} Commit
 * @property {string} sha        first 10 hex chars (unique within its repository)
 * @property {number} at         committer time, unix seconds
 * @property {number} author     Author.id
 * @property {string} subject    first line of the message, at most 120 chars
 * @property {number | null} pr  from "(#123)" or "Merge pull request #123" in the subject, else null
 * @property {Change[]} changes  empty only when git reports no file changes (e.g. --allow-empty); a commit whose
 *   changes were all excluded is dropped rather than kept empty; every change's files belong to the commit's repository
 * @property {number} [repo]     combined sky only: index into `repos`
 */

/**
 * @typedef {object} Change
 * @property {number} file  FileNode.id of the path after the change
 * @property {ChangeKind} kind
 * @property {number} add   lines added; 0 for binary files
 * @property {number} del   lines deleted; 0 for binary files
 * @property {number} [from]  only when kind is "R": FileNode.id of the old path
 */

/** @typedef {'A' | 'M' | 'D' | 'R'} ChangeKind */

export const HISTORY_VERSION = 1;
export const SUBJECT_MAX = 120;

/**
 * Derives the FileNode fields from a path. The extractor must build FileNodes with this.
 * @param {string} path
 * @returns {{ top: string, dir: string, ext: string }}
 */
export function describePath(path) {
  const slash = path.indexOf('/');
  const lastSlash = path.lastIndexOf('/');
  const base = path.slice(lastSlash + 1);
  const dot = base.lastIndexOf('.');
  return {
    top: slash === -1 ? '.' : path.slice(0, slash),
    dir: lastSlash === -1 ? '.' : path.slice(0, lastSlash),
    ext: dot > 0 ? base.slice(dot + 1).toLowerCase() : '',
  };
}

const KINDS = new Set(['A', 'M', 'D', 'R']);
const MAX_PROBLEMS = 25;

/**
 * Checks a parsed history against the contract.
 * @param {unknown} value
 * @returns {string[]} problems, empty when valid (capped at 25)
 */
export function validateHistory(value) {
  /** @type {string[]} */
  const problems = [];
  const report = (/** @type {string} */ message) => {
    problems.push(message);
    return problems.length >= MAX_PROBLEMS;
  };
  const h = /** @type {any} */ (value);
  if (!h || typeof h !== 'object') return ['history is not an object'];
  if (h.version !== HISTORY_VERSION) report(`version must be ${HISTORY_VERSION}, got ${h.version}`);
  if (!h.repo || typeof h.repo.name !== 'string' || typeof h.repo.head !== 'string') report('repo.name and repo.head must be strings');
  for (const key of ['authors', 'files', 'commits']) {
    if (!Array.isArray(h[key])) report(`${key} must be an array`);
  }
  const repos = h.repos;
  if (repos !== undefined) {
    if (!Array.isArray(repos) || repos.length < 2) {
      report('repos, when present, must list at least two repositories');
    } else {
      const names = new Set();
      for (const [i, r] of repos.entries()) {
        if (!r || typeof r.name !== 'string' || r.name === '' || r.name.includes('/') || names.has(r.name)) {
          report(`repos[${i}].name must be a unique, non-empty name without "/"`);
        }
        names.add(r?.name);
      }
    }
  }
  if (problems.length) return problems;
  const combined = repos !== undefined;

  for (const [i, a] of h.authors.entries()) {
    if (a.id !== i && report(`authors[${i}].id must equal its index`)) return problems;
    if ((typeof a.name !== 'string' || a.name === '' || a.name.includes('@')) && report(`authors[${i}].name must be a non-empty name, not an email`)) return problems;
  }

  const seenPaths = new Set();
  for (const [i, f] of h.files.entries()) {
    if (f.id !== i && report(`files[${i}].id must equal its index`)) return problems;
    if (typeof f.path !== 'string' || f.path === '' || f.path.startsWith('./') || f.path.startsWith('/')) {
      if (report(`files[${i}].path must be repo-relative`)) return problems;
      continue;
    }
    if (seenPaths.has(f.path) && report(`files[${i}].path "${f.path}" is duplicated`)) return problems;
    if (combined ? !repos[f.repo] || !f.path.startsWith(`${repos[f.repo].name}/`) : f.repo !== undefined) {
      if (report(`files[${i}].repo must be set and match its path prefix exactly when repos is present`)) return problems;
    }
    seenPaths.add(f.path);
    const d = describePath(f.path);
    if ((f.top !== d.top || f.dir !== d.dir || f.ext !== d.ext) && report(`files[${i}] top/dir/ext must match describePath("${f.path}")`)) return problems;
  }

  let previousAt = -Infinity;
  for (const [i, c] of h.commits.entries()) {
    if (typeof c.at !== 'number' || c.at < previousAt) {
      if (report(`commits[${i}].at must be a number, ascending`)) return problems;
    } else {
      previousAt = c.at;
    }
    if ((typeof c.sha !== 'string' || !/^[0-9a-f]{10}$/.test(c.sha)) && report(`commits[${i}].sha must be 10 hex chars`)) return problems;
    if (!Number.isInteger(c.author) || !h.authors[c.author]) {
      if (report(`commits[${i}].author out of range`)) return problems;
    }
    if ((typeof c.subject !== 'string' || c.subject.length > SUBJECT_MAX) && report(`commits[${i}].subject must be a string of at most ${SUBJECT_MAX} chars`)) return problems;
    if (c.pr !== null && !Number.isInteger(c.pr) && report(`commits[${i}].pr must be an integer or null`)) return problems;
    if ((combined ? !Number.isInteger(c.repo) || !repos[c.repo] : c.repo !== undefined) && report(`commits[${i}].repo must be set exactly when repos is present`)) return problems;
    if (!Array.isArray(c.changes)) {
      if (report(`commits[${i}].changes must be an array`)) return problems;
      continue;
    }
    for (const [j, ch] of c.changes.entries()) {
      const where = `commits[${i}].changes[${j}]`;
      if (!h.files[ch.file] && report(`${where}.file out of range`)) return problems;
      if (!KINDS.has(ch.kind) && report(`${where}.kind must be A, M, D or R`)) return problems;
      if ((!Number.isInteger(ch.add) || ch.add < 0 || !Number.isInteger(ch.del) || ch.del < 0) && report(`${where} add/del must be non-negative integers`)) return problems;
      if (ch.kind === 'R' ? !h.files[ch.from] : ch.from !== undefined) {
        if (report(`${where}.from must be set (and in range) exactly when kind is R`)) return problems;
      }
      if (combined && [ch.file, ch.from].some((id) => id !== undefined && h.files[id] && h.files[id].repo !== c.repo)) {
        if (report(`${where} touches a file from another repository`)) return problems;
      }
    }
  }
  return problems;
}
