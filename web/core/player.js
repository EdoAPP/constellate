// @ts-check
// The playback clock. One Player per page; the sky, sound and timeline all follow it.
// Frozen: change it only through the coordinator.

/** @typedef {import('./history.js').RepoHistory} RepoHistory */
/** @typedef {import('./history.js').Commit} Commit */

/**
 * Events, each a CustomEvent dispatched on the player:
 *   "frame"  {@link FrameDetail}   every animation frame, playing or paused, after that frame's commits
 *   "commit" {@link CommitDetail}  each commit crossed during forward play, oldest first (bursts of many per frame are normal)
 *   "seek"   {@link SeekDetail}    after seek() / seekToIndex(); rebuild state from scratch, play no sound
 *   "play" | "pause" | "end"       no detail; "end" fires once when the last commit has played (followed by "pause")
 *   "speed"  {@link SpeedDetail}
 *
 * @typedef {{ time: number, dt: number, playing: boolean }} FrameDetail  dt in real seconds (capped at 0.1)
 * @typedef {{ commit: Commit, index: number }} CommitDetail            index into history.commits
 * @typedef {{ time: number, index: number }} SeekDetail               index = how many commits are now in the past
 * @typedef {{ daysPerSecond: number }} SpeedDetail
 */

/**
 * @typedef {object} PlayerOptions
 * @property {number} [daysPerSecond]  defaults to baseDaysPerSecond
 * @property {number} [quietSkip]      real seconds; a gap longer than this before the next commit is skipped so that
 *   commit arrives this many seconds later. 0 plays every quiet stretch in full. Default 0.6.
 * @property {(callback: (now: number) => void) => number} [requestFrame]  injectable for tests
 * @property {(handle: number) => void} [cancelFrame]
 */

const DAY = 86400;
export const MIN_DAYS_PER_SECOND = 0.05;
export const MAX_DAYS_PER_SECOND = 365;

export class Player extends EventTarget {
  /**
   * @param {RepoHistory} history
   * @param {PlayerOptions} [options]
   */
  constructor(history, options = {}) {
    super();
    this.history = history;
    const commits = history.commits;
    /** Time of the first commit (unix seconds). Before play, time sits one second earlier. */
    this.start = commits.length ? commits[0].at : 0;
    /** Time of the last commit. */
    this.end = commits.length ? commits[commits.length - 1].at : 0;
    /** The speed that plays the whole history in about 2.5 minutes, before quiet stretches are skipped. */
    this.baseDaysPerSecond = clamp(Math.max(1, (this.end - this.start) / DAY) / 150, 0.5, 60);
    this.quietSkip = options.quietSkip ?? 0.6;
    this._daysPerSecond = clamp(options.daysPerSecond ?? this.baseDaysPerSecond, MIN_DAYS_PER_SECOND, MAX_DAYS_PER_SECOND);
    this._time = this.start - 1;
    this._index = 0;
    this._playing = false;
    this._generation = 0;
    /** @type {number | null} */
    this._lastNow = null;
    this._requestFrame = options.requestFrame ?? ((cb) => requestAnimationFrame(cb));
    this._cancelFrame = options.cancelFrame ?? ((handle) => cancelAnimationFrame(handle));
    this._tick = this._tick.bind(this);
    this._handle = this._requestFrame(this._tick);
  }

  /** Current playback time, unix seconds. */
  get time() {
    return this._time;
  }

  /** How many commits are in the past: history.commits[0 .. index) have happened. */
  get index() {
    return this._index;
  }

  get playing() {
    return this._playing;
  }

  get daysPerSecond() {
    return this._daysPerSecond;
  }

  /** 0 before the first commit, 1 at the last. */
  get progress() {
    const span = this.end - this.start;
    return span > 0 ? clamp((this._time - this.start) / span, 0, 1) : this._index > 0 ? 1 : 0;
  }

  play() {
    if (this._playing || this.history.commits.length === 0) return;
    if (this._index >= this.history.commits.length) this.seek(this.start - 1);
    this._playing = true;
    this.dispatchEvent(new CustomEvent('play'));
  }

  pause() {
    if (!this._playing) return;
    this._playing = false;
    this.dispatchEvent(new CustomEvent('pause'));
  }

  toggle() {
    if (this._playing) this.pause();
    else this.play();
  }

  /** @param {number} time unix seconds; clamped to [start - 1, end] */
  seek(time) {
    const commits = this.history.commits;
    const t = clamp(time, this.start - 1, this.end);
    let lo = 0;
    let hi = commits.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (commits[mid].at <= t) lo = mid + 1;
      else hi = mid;
    }
    this._jump(t, lo);
  }

  /** @param {number} index how many commits should be in the past, clamped to [0, commits.length] */
  seekToIndex(index) {
    const commits = this.history.commits;
    const i = clamp(Math.round(index), 0, commits.length);
    this._jump(i === 0 ? this.start - 1 : commits[i - 1].at, i);
  }

  /** @param {number} daysPerSecond */
  setSpeed(daysPerSecond) {
    this._daysPerSecond = clamp(daysPerSecond, MIN_DAYS_PER_SECOND, MAX_DAYS_PER_SECOND);
    this.dispatchEvent(new CustomEvent('speed', { detail: { daysPerSecond: this._daysPerSecond } }));
  }

  destroy() {
    this._cancelFrame(this._handle);
    this._playing = false;
  }

  /**
   * @param {number} time
   * @param {number} index
   */
  _jump(time, index) {
    this._generation += 1;
    this._time = time;
    this._index = index;
    this.dispatchEvent(new CustomEvent('seek', { detail: { time, index } }));
  }

  /** @param {number} now */
  _tick(now) {
    const dt = this._lastNow === null ? 0 : Math.min(0.1, Math.max(0, (now - this._lastNow) / 1000));
    this._lastNow = now;
    if (this._playing) this._advance(dt);
    this.dispatchEvent(new CustomEvent('frame', { detail: { time: this._time, dt, playing: this._playing } }));
    this._handle = this._requestFrame(this._tick);
  }

  /** @param {number} dt */
  _advance(dt) {
    const commits = this.history.commits;
    const rate = this._daysPerSecond * DAY;
    const generation = this._generation;
    if (this.quietSkip > 0 && this._index < commits.length) {
      const lead = commits[this._index].at - this._time;
      if (lead > this.quietSkip * rate) this._time = commits[this._index].at - this.quietSkip * rate;
    }
    const target = Math.min(this._time + dt * rate, this.end);
    while (this._index < commits.length && commits[this._index].at <= target) {
      const index = this._index;
      const commit = commits[index];
      this._index = index + 1;
      this._time = commit.at;
      this.dispatchEvent(new CustomEvent('commit', { detail: { commit, index } }));
      if (generation !== this._generation || !this._playing) return;
    }
    this._time = target;
    if (this._index >= commits.length) {
      this.dispatchEvent(new CustomEvent('end'));
      this.pause();
    }
  }
}

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
