// @ts-check
// Decides which commits sound and when. Pure: the caller passes the clock (`now`, in seconds) and gets back times.

/**
 * @typedef {object} Candidate
 * @property {number} index     commit index
 * @property {number} weight    0..1 priority (bigger commits first)
 * @property {number} group     constellation id; distinct groups are preferred within a burst
 * @property {number} voices    voices the note needs (a chord needs several)
 * @property {number} duration  seconds the note rings
 * @property {number} [lane]    realm on a combined sky; busy lanes may not starve quiet ones
 */

/**
 * @typedef {object} Slot
 * @property {number} id
 * @property {number} index     commit index, or -1 for a reserved slot
 * @property {number} at        start time on the caller's clock
 * @property {number} voices
 * @property {number} until     end time; moved earlier when the slot is stolen
 */

/**
 * @typedef {object} StepResult
 * @property {Slot[]} scheduled  new slots, in time order; they come out of due() when their time is near
 * @property {Slot[]} steals     already-dispatched slots that must stop at their (new) `until`
 * @property {number} dropped    candidates that will not sound
 */

/**
 * @typedef {object} SchedulerOptions
 * @property {number} [voiceCap]   simultaneous voices
 * @property {number} [rateCap]    note-ons in any one-second window
 * @property {number} [sustained]  note-ons per second the cap refills at; the rest of rateCap is burst headroom
 * @property {number} [maxBurst]   notes taken from one pulse's worth of commits
 * @property {number} [spread]     seconds a burst is spread over
 * @property {number} [pulse]      seconds per pulse step; 0 to start bursts as soon as possible
 * @property {number} [lead]       minimum seconds between now and a note's start
 * @property {number} [horizon]    a burst is released this long (plus lead) before its pulse step
 * @property {() => number} [random]  for humanization jitter
 */

export const VOICE_CAP = 24;
export const RATE_CAP = 12;
/** Sixteenth notes at 84 bpm. */
export const PULSE = 60 / 84 / 4;
const MIN_GAP = 0.012;
const MAX_INBOX = 512;

export class Scheduler {
  /** @param {SchedulerOptions} [options] */
  constructor(options = {}) {
    this.voiceCap = options.voiceCap ?? VOICE_CAP;
    this.rateCap = options.rateCap ?? RATE_CAP;
    this.sustained = Math.min(options.sustained ?? 6, this.rateCap);
    this.maxBurst = options.maxBurst ?? 4;
    this.spread = options.spread ?? 0.15;
    this.pulse = options.pulse ?? PULSE;
    this.lead = options.lead ?? 0.03;
    this.horizon = options.horizon ?? 0.05;
    this.random = options.random ?? Math.random;
    /** @type {Candidate[]} */
    this._inbox = [];
    /** @type {Slot[]} */
    this._pending = [];
    /** @type {Slot[]} */
    this._sounding = [];
    /** @type {Set<Slot>} */
    this._dispatched = new Set();
    /** @type {{ group: number, lane: number, at: number }[]} */
    this._recent = [];
    /** @type {number[]} */
    this._onsets = [];
    this._capacity = this.rateCap - this.sustained;
    this._tokens = this._capacity;
    this._tokenTime = -Infinity;
    this._lastAt = -Infinity;
    this._nextId = 1;
  }

  /** Commits that arrived; they are considered at the next step(). @param {Candidate} candidate */
  offer(candidate) {
    if (this._inbox.length < MAX_INBOX) this._inbox.push(candidate);
  }

  /** Candidates waiting for their pulse step. */
  get waiting() {
    return this._inbox.length;
  }

  /** Slots scheduled but not yet handed out by due(). */
  get pending() {
    return this._pending.length;
  }

  /**
   * Releases the waiting commits as one burst when their pulse step is near.
   * @param {number} now
   * @param {{ force?: boolean }} [options]  force: release now rather than waiting for the pulse
   * @returns {StepResult}
   */
  step(now, options = {}) {
    /** @type {StepResult} */
    const result = { scheduled: [], steals: [], dropped: 0 };
    if (this._inbox.length === 0) return result;
    let start = Math.max(now + this.lead, this._lastAt + MIN_GAP);
    if (this.pulse > 0) {
      start = Math.ceil(start / this.pulse - 1e-9) * this.pulse;
      if (!options.force && start - now > this.lead + this.horizon) return result;
    }

    const inbox = this._inbox;
    this._inbox = [];
    this._prune(now);
    const recentGroups = new Set(this._recent.filter((r) => r.at > now - 1).map((r) => r.group));
    const budget = Math.min(this.maxBurst, Math.floor(this._tokensBy(start + this.spread)));
    const chosen = pick(inbox, Math.max(0, budget), recentGroups, this._recent.map((r) => r.lane));
    chosen.sort((a, b) => a.index - b.index);
    result.dropped = inbox.length - chosen.length;

    let previous = start - MIN_GAP;
    for (let k = 0; k < chosen.length; k++) {
      const c = chosen[k];
      const shape = chosen.length > 1 ? k / (chosen.length - 1) : 0;
      const jitter = k === 0 ? this.random() * 0.006 : (this.random() - 0.5) * 0.03;
      const at = Math.max(previous + MIN_GAP, start + this.spread * shape + jitter);
      const slot = this._place(c.index, at, c.voices, c.duration, result.steals);
      if (!slot) {
        result.dropped++;
        continue;
      }
      previous = at;
      result.scheduled.push(slot);
      this._recent.push({ group: c.group, lane: c.lane ?? 0, at });
    }
    return result;
  }

  /**
   * Books voices outside the commit flow (e.g. the closing chord), stealing the oldest when needed.
   * @param {number} at
   * @param {number} voices
   * @param {number} duration
   * @param {{ counted?: boolean }} [options]  counted: uses up the note-on rate, and is refused when none is left
   * @returns {{ slot: Slot | null, steals: Slot[] }}
   */
  reserve(at, voices, duration, options = {}) {
    /** @type {Slot[]} */
    const steals = [];
    const time = Math.max(at, this._lastAt + MIN_GAP);
    const slot = this._place(-1, time, voices, duration, steals, options.counted ?? false);
    return { slot, steals };
  }

  /**
   * Hands out the scheduled slots that start before now + lookahead, in time order.
   * @param {number} now
   * @param {number} lookahead
   */
  due(now, lookahead) {
    let n = 0;
    while (n < this._pending.length && this._pending[n].at <= now + lookahead) n++;
    const out = this._pending.splice(0, n);
    for (const slot of out) this._dispatched.add(slot);
    return out;
  }

  /**
   * Drops everything not yet played. Voices already playing are counted as ending by `now + fade`; the caller
   * fades them out.
   * @param {number} now
   * @param {number} [fade]
   */
  clear(now, fade = 0.3) {
    this._inbox = [];
    const dropped = new Set(this._pending);
    this._pending = [];
    this._sounding = this._sounding.filter((s) => !dropped.has(s));
    for (const s of this._sounding) s.until = Math.min(s.until, now + fade);
    this._recent = [];
    this._lastAt = Math.min(this._lastAt, now);
  }

  /** Voices sounding (or booked) at time t. @param {number} t */
  voicesAt(t) {
    let n = 0;
    for (const s of this._sounding) if (s.at <= t && t < s.until) n += s.voices;
    return n;
  }

  /** Note-ons per second over the two seconds before `now`, for loudness normalisation. @param {number} now */
  recentRate(now) {
    let n = 0;
    for (const t of this._onsets) if (t > now - 2 && t <= now) n++;
    return n / 2;
  }

  /** @param {number} now */
  _prune(now) {
    this._recent = this._recent.filter((r) => r.at > now - 2);
    while (this._onsets.length && this._onsets[0] <= now - 2) this._onsets.shift();
  }

  /** @param {number} at */
  _tokensBy(at) {
    if (at <= this._tokenTime) return this._tokens;
    return Math.min(this._capacity, this._tokens + this.sustained * (at - this._tokenTime));
  }

  /**
   * @param {number} index
   * @param {number} at
   * @param {number} voices
   * @param {number} duration
   * @param {Slot[]} steals
   * @param {boolean} [counted]  false: does not use up the note-on rate
   * @returns {Slot | null}
   */
  _place(index, at, voices, duration, steals, counted = true) {
    const tokens = this._tokensBy(at);
    if ((counted && tokens < 1) || voices > this.voiceCap) return null;
    this._sounding = this._sounding.filter((s) => s.until > at || (this._dispatched.delete(s), false));
    let active = this._sounding.reduce((sum, s) => sum + s.voices, 0);
    while (active + voices > this.voiceCap) {
      let oldest = 0;
      for (let k = 1; k < this._sounding.length; k++) if (this._sounding[k].at < this._sounding[oldest].at) oldest = k;
      const [victim] = this._sounding.splice(oldest, 1);
      active -= victim.voices;
      victim.until = at;
      if (this._dispatched.delete(victim)) steals.push(victim);
      else this._pending = this._pending.filter((s) => s !== victim);
    }
    if (counted) {
      this._tokens = tokens - 1;
      this._tokenTime = Math.max(this._tokenTime, at);
      this._onsets.push(at);
    }
    this._lastAt = at;
    /** @type {Slot} */
    const slot = { id: this._nextId++, index, at, voices, until: at + duration };
    this._sounding.push(slot);
    this._pending.push(slot);
    this._pending.sort((a, b) => a.at - b.at);
    return slot;
  }
}

/**
 * The biggest and most distinct candidates: each pick prefers a constellation not yet heard in this burst or the
 * last second. With several lanes (realms), each pick also favours the lane furthest below its fair share of recent
 * notes, where a lane's fair share grows with the square root of how many commits it brought; so the busier realm
 * still leads, but the quieter one keeps its voice. With one lane the lane terms are equal for everyone.
 * @param {Candidate[]} candidates
 * @param {number} n
 * @param {Set<number>} recentGroups
 * @param {number[]} [recentLanes]  lanes of the notes chosen over the last two seconds
 */
export function pick(candidates, n, recentGroups, recentLanes = []) {
  const left = candidates.slice();
  /** @type {Candidate[]} */
  const chosen = [];
  const groups = new Set();
  /** @type {Map<number, number>} */
  const arrivals = new Map();
  for (const c of candidates) arrivals.set(c.lane ?? 0, (arrivals.get(c.lane ?? 0) ?? 0) + 1);
  const several = arrivals.size > 1;
  /** @type {Map<number, number>} */
  const fair = new Map();
  /** @type {Map<number, number>} */
  const heard = new Map();
  if (several) {
    let total = 0;
    for (const count of arrivals.values()) total += Math.sqrt(count);
    for (const [lane, count] of arrivals) fair.set(lane, Math.sqrt(count) / total);
    for (const lane of recentLanes) heard.set(lane, (heard.get(lane) ?? 0) + 1);
  }
  let heardTotal = recentLanes.length;
  const lanes = new Set();
  while (chosen.length < n && left.length) {
    let best = 0;
    let bestScore = -Infinity;
    for (let k = 0; k < left.length; k++) {
      const c = left[k];
      let score = c.weight + (groups.has(c.group) ? 0 : 0.35) + (recentGroups.has(c.group) ? 0 : 0.15);
      if (several) {
        const lane = c.lane ?? 0;
        const share = heardTotal > 0 ? (heard.get(lane) ?? 0) / heardTotal : 0;
        score += 1.5 * ((fair.get(lane) ?? 0) - share) + (lanes.has(lane) ? 0 : 0.3);
      }
      if (score > bestScore) {
        best = k;
        bestScore = score;
      }
    }
    const [c] = left.splice(best, 1);
    chosen.push(c);
    groups.add(c.group);
    lanes.add(c.lane ?? 0);
    heard.set(c.lane ?? 0, (heard.get(c.lane ?? 0) ?? 0) + 1);
    heardTotal++;
  }
  return chosen;
}

/** An exponential moving average of events per second. */
export class Activity {
  /** @param {number} [tau] seconds */
  constructor(tau = 4) {
    this.tau = tau;
    this._rate = 0;
    this._at = 0;
  }

  /**
   * @param {number} count
   * @param {number} now
   */
  add(count, now) {
    this._rate = this.rate(now) + count / this.tau;
    this._at = now;
  }

  /** @param {number} now */
  rate(now) {
    return this._rate * Math.exp(-Math.max(0, now - this._at) / this.tau);
  }

  reset() {
    this._rate = 0;
  }
}
