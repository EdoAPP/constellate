// @ts-check
// The state of the sky after the first `index` commits, kept in typed arrays. The history is flattened once, so
// rebuilding from scratch after a seek is a tight loop: about a millisecond for 50k changes.

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../core/sky-map.js').SkyMap} SkyMap */

export const KIND = Object.freeze({ A: 0, M: 1, D: 2, R: 3 });

export class SkyModel {
  /**
   * @param {RepoHistory} history
   * @param {SkyMap} sky
   */
  constructor(history, sky) {
    const commits = history.commits;
    let total = 0;
    for (const commit of commits) total += commit.changes.length;

    this.commitCount = commits.length;
    this.commitStart = new Int32Array(commits.length + 1);
    this.commitAt = new Float64Array(commits.length);
    this.commitAuthor = new Int32Array(commits.length);
    this.changeFile = new Int32Array(total);
    this.changeFrom = new Int32Array(total).fill(-1);
    this.changeKind = new Uint8Array(total);
    this.changeAdd = new Int32Array(total);
    this.changeDel = new Int32Array(total);
    let k = 0;
    for (const [i, commit] of commits.entries()) {
      this.commitStart[i] = k;
      this.commitAt[i] = commit.at;
      this.commitAuthor[i] = commit.author;
      for (const change of commit.changes) {
        this.changeFile[k] = change.file;
        this.changeKind[k] = KIND[change.kind];
        this.changeAdd[k] = change.add;
        this.changeDel[k] = change.del;
        if (change.kind === 'R' && change.from !== undefined) this.changeFrom[k] = change.from;
        k++;
      }
    }
    this.commitStart[commits.length] = k;

    const files = history.files.length;
    const authors = history.authors.length;
    const constellations = sky.constellations.length;
    this.constellationCount = constellations;
    this.constellationOfFile = sky.constellationOfFile;

    /** 1 while the file exists */
    this.alive = new Uint8Array(files);
    this.added = new Float64Array(files);
    this.deleted = new Float64Array(files);
    this.touches = new Int32Array(files);
    /** unix seconds of the first birth, −1 before */
    this.bornAt = new Float64Array(files);
    /** unix seconds of the last deletion (not a rename away), −1 if never */
    this.diedAt = new Float64Array(files);
    this.lastAt = new Float64Array(files);
    this.lastAuthor = new Int32Array(files);
    /** the old FileNode of the last rename onto this one, −1 if none */
    this.movedFrom = new Int32Array(files);

    this.constellationAlive = new Int32Array(constellations);
    this.authorCommits = new Int32Array(authors);
    this.authorLines = new Float64Array(authors);
    this.authorFirst = new Int32Array(authors);
    /** authorTouches[author * constellations + constellation] */
    this.authorTouches = new Int32Array(authors * constellations);
    /** the constellation each author has touched most so far, −1 before their first change */
    this.authorFavorite = new Int32Array(authors);

    /** commits[0 .. index) have been applied */
    this.index = 0;
    this.aliveCount = 0;
    this.litCount = 0;
    this.people = 0;
    this.reset();
  }

  reset() {
    this.alive.fill(0);
    this.added.fill(0);
    this.deleted.fill(0);
    this.touches.fill(0);
    this.bornAt.fill(-1);
    this.diedAt.fill(-1);
    this.lastAt.fill(-1);
    this.lastAuthor.fill(-1);
    this.movedFrom.fill(-1);
    this.constellationAlive.fill(0);
    this.authorCommits.fill(0);
    this.authorLines.fill(0);
    this.authorFirst.fill(-1);
    this.authorTouches.fill(0);
    this.authorFavorite.fill(-1);
    this.index = 0;
    this.aliveCount = 0;
    this.litCount = 0;
    this.people = 0;
  }

  /** @param {number} index how many commits should be applied */
  rebuild(index) {
    const target = Math.max(0, Math.min(this.commitCount, index));
    if (target < this.index) this.reset();
    while (this.index < target) this.step();
  }

  /** Applies commits[index] and advances index. */
  step() {
    const i = this.index;
    if (i >= this.commitCount) return;
    const at = this.commitAt[i];
    const author = this.commitAuthor[i];
    const row = author * this.constellationCount;
    if (this.authorCommits[author] === 0) {
      this.people++;
      this.authorFirst[author] = i;
    }
    this.authorCommits[author]++;
    for (let k = this.commitStart[i], end = this.commitStart[i + 1]; k < end; k++) {
      const file = this.changeFile[k];
      const kind = this.changeKind[k];
      const add = this.changeAdd[k];
      const del = this.changeDel[k];
      this.authorLines[author] += add + del;
      if (kind === KIND.R) {
        const from = this.changeFrom[k];
        if (from >= 0 && from !== file) {
          this.added[file] += this.added[from];
          this.deleted[file] += this.deleted[from];
          this.touches[file] += this.touches[from];
          this.movedFrom[file] = from;
          this.setAlive(from, 0, at);
        }
        this.setAlive(file, 1, at);
      } else if (kind === KIND.D) {
        this.setAlive(file, 0, at);
        if (this.bornAt[file] >= 0) this.diedAt[file] = at;
      } else {
        this.setAlive(file, 1, at);
      }
      this.added[file] += add;
      this.deleted[file] += del;
      this.touches[file]++;
      this.lastAt[file] = at;
      this.lastAuthor[file] = author;
      const c = this.constellationOfFile[file];
      const count = ++this.authorTouches[row + c];
      const favorite = this.authorFavorite[author];
      if (favorite < 0 || (favorite !== c && count > this.authorTouches[row + favorite])) this.authorFavorite[author] = c;
    }
    this.index = i + 1;
  }

  /**
   * @param {number} file
   * @param {0 | 1} value
   * @param {number} at
   */
  setAlive(file, value, at) {
    if (this.alive[file] === value) return;
    this.alive[file] = value;
    const c = this.constellationOfFile[file];
    if (value) {
      if (this.bornAt[file] < 0) this.bornAt[file] = at;
      this.aliveCount++;
      if (this.constellationAlive[c]++ === 0) this.litCount++;
    } else {
      this.aliveCount--;
      if (--this.constellationAlive[c] === 0) this.litCount--;
    }
  }

  /** @param {number} file */
  churn(file) {
    return this.added[file] + this.deleted[file];
  }
}
