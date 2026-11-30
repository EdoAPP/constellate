// @ts-check
import { spawn } from 'node:child_process';
import { basename } from 'node:path';
import { describePath, HISTORY_VERSION, SUBJECT_MAX } from '../../web/core/history.js';
import { LOG_FORMAT, parseLog } from './log.js';
import { resolvePeople } from './people.js';

/** @typedef {import('../../web/core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../../web/core/history.js').ChangeKind} ChangeKind */
/** @typedef {import('./log.js').LogCommit} LogCommit */

/** @type {Partial<Record<string, ChangeKind>>} */
const CHANGE_KINDS = { A: 'A', M: 'M', D: 'D', R: 'R', C: 'A', T: 'M' };

/**
 * @typedef {object} ExtractOptions
 * @property {string} [since]        passed to `git log --since`
 * @property {number} [maxCommits]   keep only the newest N commits
 * @property {string[]} [exclude]    path prefixes to drop entirely, e.g. ["vendor/", "pnpm-lock.yaml"]
 * @property {(progress: { commits: number }) => void} [onProgress]
 * @property {[string, string][]} [aliases]  [name, display name] pairs naming the same person, across all repos
 */

/**
 * Reads a repository's history into the contract shape. Never includes email addresses.
 * @param {string} repoDir any directory inside a git work tree
 * @param {ExtractOptions} [options]
 * @returns {Promise<RepoHistory>}
 */
export async function extractHistory(repoDir, options = {}) {
  const [history] = await extractHistories([repoDir], options);
  return history;
}

/**
 * Reads histories that share a display name for each person.
 * @param {string[]} repoDirs directories in chart order
 * @param {ExtractOptions} [options]
 * @returns {Promise<RepoHistory[]>}
 */
export async function extractHistories(repoDirs, options = {}) {
  const { maxCommits } = options;
  if (maxCommits !== undefined && (!Number.isSafeInteger(maxCommits) || maxCommits < 0)) {
    throw new Error('The commit limit must be a non-negative integer.');
  }
  const repos = await Promise.all(repoDirs.map((dir) => readRepo(dir, options)));
  const commits = repos.flatMap((r) => r.commits).sort((a, b) => a.at - b.at);
  const names = resolvePeople(commits, options.aliases);
  return repos.map(({ repo, commits }) => buildHistory(repo, commits, names));
}

/** @param {string} repoDir @param {ExtractOptions} options */
async function readRepo(repoDir, options) {
  const { since, maxCommits, exclude = [], onProgress } = options;
  const root = await gitLine(repoDir, ['rev-parse', '--show-toplevel'], 'Choose a directory inside a Git work tree.');
  const head = await gitLine(root, ['rev-parse', '--verify', 'HEAD^{commit}'], 'This Git repository has no commits yet.');
  const branch = await gitLine(root, ['rev-parse', '--abbrev-ref', 'HEAD'], 'Could not read the current Git branch.');
  const args = [
    'log', '--no-merges', '--reverse', '--root', '-z', '-M', '--raw', '--numstat',
    '--no-relative', '--no-follow', '--no-color', '--no-decorate', '--no-notes', '--no-show-signature',
    '--no-ext-diff', '--no-textconv', '--encoding=UTF-8', `--format=${LOG_FORMAT}`,
    ...(since === undefined ? [] : [`--since=${since}`]), head, '--',
  ];
  const log = await runGit(root, args, 'Could not read the Git history.', async (stdout) => {
    /** @type {LogCommit[]} */
    const commits = [];
    for await (const commit of parseLog(stdout)) {
      commits.push(commit);
      if (commits.length % 250 === 0) onProgress?.({ commits: commits.length });
    }
    return commits;
  });
  log.sort((a, b) => a.at - b.at);

  const excluded = (/** @type {string} */ path) => exclude.some((prefix) => path.startsWith(prefix));
  const first = maxCommits === undefined ? 0 : Math.max(0, log.length - maxCommits);
  /** @type {LogCommit[]} */
  const commits = [];
  for (let i = first; i < log.length; i++) {
    const entry = log[i];
    const changes = entry.changes.filter(({ status, path, from }) =>
      status !== 'U' && !excluded(path) && !(status === 'R' && from !== undefined && excluded(from)));
    if (entry.changes.length && !changes.length) continue;
    const name = entry.name.split('@', 1)[0].trim() || 'Unknown author';
    commits.push({ ...entry, name, changes });
  }
  return { repo: { name: basename(root), head, branch, generatedAt: Math.floor(Date.now() / 1000) }, commits };
}

/**
 * @param {RepoHistory['repo']} repo
 * @param {LogCommit[]} commits
 * @param {Map<string, string>} names
 * @returns {RepoHistory}
 */
function buildHistory(repo, commits, names) {
  /** @type {RepoHistory} */
  const history = {
    version: HISTORY_VERSION,
    repo,
    authors: [],
    files: [],
    commits: [],
  };
  /** @type {Map<string, RepoHistory['authors'][number]>} */
  const authors = new Map();
  /** @type {Map<string, number>} */
  const paths = new Map();
  const fileId = (/** @type {string} */ path) => {
    const existing = paths.get(path);
    if (existing !== undefined) return existing;
    const id = history.files.length;
    paths.set(path, id);
    history.files.push({ id, path, ...describePath(path) });
    return id;
  };

  for (const entry of commits) {
    /** @type {RepoHistory['commits'][number]['changes']} */
    const changes = [];
    let lines = 0;
    for (const { status, path, from, add, del } of entry.changes) {
      const kind = CHANGE_KINDS[status];
      if (!kind) continue;
      const oldFile = kind === 'R' && from !== undefined ? fileId(from) : undefined;
      changes.push({ file: fileId(path), kind, add, del, ...(oldFile === undefined ? {} : { from: oldFile }) });
      lines += add + del;
    }
    const name = names.get(entry.name) ?? entry.name;
    let author = authors.get(name);
    if (!author) {
      author = { id: history.authors.length, name, commits: 0, lines: 0 };
      authors.set(name, author);
      history.authors.push(author);
    }
    author.commits++;
    author.lines += lines;

    const prNumber = Array.from(entry.subject.matchAll(/\(#(\d+)\)/g)).at(-1)?.[1]
      ?? /Merge pull request #(\d+)/.exec(entry.subject)?.[1];
    const pr = Number(prNumber);
    const subject = entry.subject.replace(/[\p{L}\p{M}\p{N}.!#$%&'*+/=?^`_{|}~-]+@[\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)*/gu, '[email]');
    let title = subject;
    if (subject.length > SUBJECT_MAX) {
      title = subject.slice(0, SUBJECT_MAX - 1).replace(/[\uD800-\uDBFF]$/u, '') + '…';
    }
    history.commits.push({
      sha: entry.sha.slice(0, 10), at: entry.at, author: author.id,
      subject: title, pr: Number.isSafeInteger(pr) ? pr : null, changes,
    });
  }
  return history;
}

/**
 * @param {string} dir
 * @param {string[]} args
 * @param {string} failure
 */
function gitLine(dir, args, failure) {
  return runGit(dir, args, failure, async (stdout) => {
    let output = '';
    for await (const chunk of stdout) output += chunk;
    return output.replace(/\n$/, '');
  });
}

/**
 * @template T
 * @param {string} dir
 * @param {string[]} args
 * @param {string} failure
 * @param {(stdout: AsyncIterable<string>) => Promise<T>} read
 * @returns {Promise<T>}
 */
async function runGit(dir, args, failure, read) {
  const git = spawn('git', ['-C', dir, '-c', 'core.quotePath=false', ...args], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const done = new Promise((resolve, reject) => {
    git.once('error', (/** @type {NodeJS.ErrnoException} */ error) => reject(new Error(error.code === 'ENOENT'
      ? 'Git is not installed or is missing from PATH.'
      : failure)));
    git.once('close', (code) => code === 0 ? resolve(undefined) : reject(new Error(failure)));
  });

  try {
    const [output] = await Promise.all([read(git.stdout.setEncoding('utf8')), done]);
    return output;
  } finally {
    if (git.exitCode === null && git.signalCode === null) git.kill();
  }
}
