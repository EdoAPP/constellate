// @ts-check
// Comets, the sparks they burst into, and the shockwaves of big commits. Everything is pooled in typed arrays so a
// burst of hundreds of commits in one frame allocates nothing; when the pool is full, commits ride along on a comet
// already in flight. Positions are chart coordinates (unit disk, y up).

export const MAX_COMETS = 40;
export const SPARKS_PER_COMET = 16;
/** A commit touching this many files sends a shockwave across its sectors instead of sparks. */
export const BIG_COMMIT = 30;
export const WAVE_SECONDS = 1.15;
const MAX_SPARKS = 2048;
const MAX_WAVES = 12;
/** A commit by the same author within this many seconds of a launch joins that comet. */
const MERGE_WINDOW = 0.3;

/**
 * @typedef {object} FlightHooks
 * @property {(file: number) => void} impact          a spark (or wave) reached this star
 * @property {(comet: number) => void} [arrive]       a comet reached its target, before it bursts
 */

export class Flights {
  /**
   * @param {number} constellations
   * @param {number} [realms]
   */
  constructor(constellations, realms = 1) {
    this.constellations = constellations;
    /** each realm's pole, world units: where a big commit's comet strikes */
    this.poleX = new Float32Array(Math.max(1, realms));
    this.poleY = new Float32Array(Math.max(1, realms));

    this.cometLive = new Uint8Array(MAX_COMETS);
    this.cometAuthor = new Int32Array(MAX_COMETS);
    this.cometStart = new Float64Array(MAX_COMETS);
    this.cometDuration = new Float32Array(MAX_COMETS);
    this.cometX0 = new Float32Array(MAX_COMETS);
    this.cometY0 = new Float32Array(MAX_COMETS);
    this.cometSumX = new Float64Array(MAX_COMETS);
    this.cometSumY = new Float64Array(MAX_COMETS);
    this.cometBend = new Float32Array(MAX_COMETS);
    this.cometBig = new Uint8Array(MAX_COMETS);
    this.cometRealm = new Int32Array(MAX_COMETS);
    /** 1 for a comet crossing from one realm to another: it arcs high and shimmers */
    this.cometCross = new Uint8Array(MAX_COMETS);
    /** the realm a crossing comet came from */
    this.cometFrom = new Int32Array(MAX_COMETS);
    /** @type {number[][]} FileNode ids each comet will strike */
    this.cometTargets = Array.from({ length: MAX_COMETS }, () => /** @type {number[]} */ ([]));
    /** cometSectors[comet * constellations + c] is 1 when a big commit on the comet touched constellation c */
    this.cometSectors = new Uint8Array(MAX_COMETS * constellations);

    this.sparkLive = new Uint8Array(MAX_SPARKS);
    this.sparkVisible = new Uint8Array(MAX_SPARKS);
    this.sparkFile = new Int32Array(MAX_SPARKS);
    this.sparkAuthor = new Int32Array(MAX_SPARKS);
    this.sparkX0 = new Float32Array(MAX_SPARKS);
    this.sparkY0 = new Float32Array(MAX_SPARKS);
    this.sparkStart = new Float64Array(MAX_SPARKS);
    this.sparkDuration = new Float32Array(MAX_SPARKS);
    this.freeSparks = new Int32Array(MAX_SPARKS);
    this.freeSparkCount = 0;

    this.waveLive = new Uint8Array(MAX_WAVES);
    this.waveStart = new Float64Array(MAX_WAVES);
    this.waveAuthor = new Int32Array(MAX_WAVES);
    this.waveRealm = new Int32Array(MAX_WAVES);
    this.waveSectors = new Uint8Array(MAX_WAVES * constellations);
    this.clear();
  }

  clear() {
    this.cometLive.fill(0);
    for (const targets of this.cometTargets) targets.length = 0;
    this.cometSectors.fill(0);
    this.sparkLive.fill(0);
    for (let i = 0; i < MAX_SPARKS; i++) this.freeSparks[i] = MAX_SPARKS - 1 - i;
    this.freeSparkCount = MAX_SPARKS;
    this.waveLive.fill(0);
  }

  /**
   * @param {ArrayLike<number>} x  each realm's pole, world units
   * @param {ArrayLike<number>} y
   */
  setPoles(x, y) {
    this.poleX.set(x);
    this.poleY.set(y);
  }

  /**
   * Sends a commit's comet: a new one, or a ride on one already flying to the same realm. A crossing never rides.
   * @param {number} now
   * @param {number} author
   * @param {number} realm  the commit's realm
   * @param {number} homeX  where the comet sets out, world units
   * @param {number} homeY
   * @param {ArrayLike<number>} files   FileNode ids touched
   * @param {number} count             how many of `files` to use
   * @param {ArrayLike<number>} x      star positions, world units
   * @param {ArrayLike<number>} y
   * @param {Int32Array} constellationOf
   * @param {number} [from]  for a crossing, the realm the author comes from; −1 otherwise
   * @param {boolean} [special]  a crossing with the full ceremony: its own comet, arcing high over the gap
   * @returns {number} the comet used, or −1 when every comet is busy elsewhere (then nothing was launched)
   */
  launch(now, author, realm, homeX, homeY, files, count, x, y, constellationOf, from = -1, special = false) {
    let comet = -1;
    let youngest = -1;
    let free = -1;
    for (let j = 0; j < MAX_COMETS; j++) {
      if (!this.cometLive[j]) {
        if (free < 0) free = j;
        continue;
      }
      if (this.cometRealm[j] !== realm || this.cometCross[j]) continue;
      if (youngest < 0 || this.cometStart[j] > this.cometStart[youngest]) youngest = j;
      if (!special && this.cometAuthor[j] === author && now - this.cometStart[j] < MERGE_WINDOW && (comet < 0 || this.cometStart[j] > this.cometStart[comet])) comet = j;
    }
    if (special) comet = -1;
    if (comet < 0 && free >= 0) {
      comet = free;
      this.cometLive[comet] = 1;
      this.cometAuthor[comet] = author;
      this.cometStart[comet] = now;
      this.cometX0[comet] = homeX;
      this.cometY0[comet] = homeY;
      this.cometSumX[comet] = 0;
      this.cometSumY[comet] = 0;
      this.cometBend[comet] = (Math.random() - 0.5) * 0.7;
      this.cometBig[comet] = 0;
      this.cometRealm[comet] = realm;
      this.cometCross[comet] = special ? 1 : 0;
      this.cometFrom[comet] = from;
      this.cometTargets[comet].length = 0;
      this.cometSectors.fill(0, comet * this.constellations, (comet + 1) * this.constellations);
      this.cometDuration[comet] = 1.15;
    }
    if (comet < 0) comet = youngest;
    if (comet < 0) return -1;
    const targets = this.cometTargets[comet];
    for (let i = 0; i < count; i++) {
      const f = files[i];
      targets.push(f);
      this.cometSumX[comet] += x[f];
      this.cometSumY[comet] += y[f];
    }
    if (count >= BIG_COMMIT) {
      this.cometBig[comet] = 1;
      const row = comet * this.constellations;
      for (let i = 0; i < count; i++) this.cometSectors[row + constellationOf[files[i]]] = 1;
    }
    if (this.cometStart[comet] === now) {
      const [tx, ty] = this.target(comet);
      const distance = Math.hypot(tx - homeX, ty - homeY);
      if (this.cometCross[comet]) {
        // Over the gap, not through it: bend towards the sky above both disks.
        this.cometBend[comet] = 0.62 * (Math.sign(tx - homeX) || 1);
        this.cometDuration[comet] = 1.7 + 0.18 * distance;
      } else {
        this.cometDuration[comet] = 0.95 + 0.3 * distance;
      }
    }
    return comet;
  }

  /**
   * Strikes stars without a comet, for the rare commit that finds every comet busy in other realms.
   * @param {number} now
   * @param {number} author
   * @param {ArrayLike<number>} files
   * @param {number} count
   * @param {ArrayLike<number>} x
   * @param {ArrayLike<number>} y
   * @param {FlightHooks} hooks
   */
  scatter(now, author, files, count, x, y, hooks) {
    for (let i = 0; i < count; i++) this.spark(now, author, files[i], x[files[i]], y[files[i]], 0.1 + Math.random() * 0.3, false, hooks);
  }

  /**
   * Where comet j is heading: the centroid of its stars, or the pole for a big commit.
   * @param {number} j
   * @returns {[number, number]}
   */
  target(j) {
    const n = this.cometTargets[j].length;
    if (this.cometBig[j] || n === 0) return [this.poleX[this.cometRealm[j]], this.poleY[this.cometRealm[j]]];
    return [this.cometSumX[j] / n, this.cometSumY[j] / n];
  }

  /**
   * Position of comet j at flight fraction e (0 at home, 1 at its target), on a gentle quadratic curve.
   * @param {number} j
   * @param {number} e
   * @param {Float32Array} out  receives [x, y]
   */
  cometAt(j, e, out) {
    const x0 = this.cometX0[j];
    const y0 = this.cometY0[j];
    const [x2, y2] = this.target(j);
    const bend = this.cometBend[j];
    const x1 = (x0 + x2) / 2 - (y2 - y0) * bend;
    const y1 = (y0 + y2) / 2 + (x2 - x0) * bend;
    const u = 1 - e;
    out[0] = u * u * x0 + 2 * u * e * x1 + e * e * x2;
    out[1] = u * u * y0 + 2 * u * e * y1 + e * e * y2;
  }

  /**
   * Advances everything to `now`: comets that arrive burst into sparks (or a shockwave); sparks that land strike.
   * @param {number} now
   * @param {ArrayLike<number>} x  star positions
   * @param {ArrayLike<number>} y
   * @param {FlightHooks} hooks
   */
  update(now, x, y, hooks) {
    for (let j = 0; j < MAX_COMETS; j++) {
      if (!this.cometLive[j] || now - this.cometStart[j] < this.cometDuration[j]) continue;
      hooks.arrive?.(j);
      const targets = this.cometTargets[j];
      const author = this.cometAuthor[j];
      if (this.cometBig[j]) {
        this.startWave(now, author, j);
        for (const f of targets) {
          const realm = this.cometRealm[j];
          const r = Math.hypot(x[f] - this.poleX[realm], y[f] - this.poleY[realm]);
          this.spark(now, author, f, 0, 0, Math.min(1, r) * WAVE_SECONDS * 0.92, false, hooks);
        }
      } else {
        const [cx, cy] = this.target(j);
        for (let i = 0; i < targets.length; i++) {
          const f = targets[i];
          if (i < SPARKS_PER_COMET) {
            const d = Math.hypot(x[f] - cx, y[f] - cy);
            this.spark(now, author, f, cx, cy, 0.22 + 0.9 * d + Math.random() * 0.08, true, hooks);
          } else {
            this.spark(now, author, f, cx, cy, 0.15 + Math.random() * 0.45, false, hooks);
          }
        }
      }
      this.cometLive[j] = 0;
      targets.length = 0;
    }
    for (let s = 0; s < MAX_SPARKS; s++) {
      if (!this.sparkLive[s] || now - this.sparkStart[s] < this.sparkDuration[s]) continue;
      this.sparkLive[s] = 0;
      this.freeSparks[this.freeSparkCount++] = s;
      hooks.impact(this.sparkFile[s]);
    }
    for (let w = 0; w < MAX_WAVES; w++) if (this.waveLive[w] && now - this.waveStart[w] > WAVE_SECONDS) this.waveLive[w] = 0;
  }

  /**
   * @param {number} now
   * @param {number} author
   * @param {number} file
   * @param {number} x0
   * @param {number} y0
   * @param {number} duration
   * @param {boolean} visible
   * @param {FlightHooks} hooks
   */
  spark(now, author, file, x0, y0, duration, visible, hooks) {
    if (this.freeSparkCount === 0) {
      hooks.impact(file);
      return;
    }
    const s = this.freeSparks[--this.freeSparkCount];
    this.sparkLive[s] = 1;
    this.sparkVisible[s] = visible ? 1 : 0;
    this.sparkFile[s] = file;
    this.sparkAuthor[s] = author;
    this.sparkX0[s] = x0;
    this.sparkY0[s] = y0;
    this.sparkStart[s] = now;
    this.sparkDuration[s] = duration;
  }

  /**
   * @param {number} now
   * @param {number} author
   * @param {number} comet  copies its sectors
   */
  startWave(now, author, comet) {
    let w = 0;
    for (let i = 0; i < MAX_WAVES; i++) {
      if (!this.waveLive[i]) {
        w = i;
        break;
      }
      if (this.waveStart[i] < this.waveStart[w]) w = i;
    }
    this.waveLive[w] = 1;
    this.waveStart[w] = now;
    this.waveAuthor[w] = author;
    this.waveRealm[w] = this.cometRealm[comet];
    const n = this.constellations;
    this.waveSectors.set(this.cometSectors.subarray(comet * n, (comet + 1) * n), w * n);
  }
}

export const LIMITS = Object.freeze({ comets: MAX_COMETS, sparks: MAX_SPARKS, waves: MAX_WAVES });
