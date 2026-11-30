// @ts-check
// The living part of the sky: stars that are born, flare, glide and die, asterisms, author homes, comets and sparks.
// The model says what is true at the player's index; the scene shows it, a beat later, as each comet lands.
import { hash32, unit } from '../core/random.js';
import { MAX_EDGES, asterism } from './asterism.js';
import { arrange, diskView } from './arrangement.js';
import { mix, realmTint } from './chart.js';
import { Flights, LIMITS, WAVE_SECONDS } from './flights.js';
import { RADII, wrapAngle } from './layout.js';
import { KIND } from './model.js';
import { FAMILY_COUNT, FAMILY_RGB, SHADES, authorHue, css, familyOf, hueRgb, shadeRgb } from './palette.js';
import { Atlas, KIND as SPRITE, fxAtlas, starAtlas } from './sprites.js';

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../core/sky-map.js').SkyMap} SkyMap */
/** @typedef {import('./layout.js').SkyLayout} SkyLayout */
/** @typedef {import('./model.js').SkyModel} SkyModel */
/** @typedef {import('./chart.js').View} View */
/** @typedef {import('./chart.js').Theme} Theme */
/** @typedef {import('./arrangement.js').Arrangement} Arrangement */

const BIRTH = 1.1;
const DEATH = 1.5;
const GLIDE = 1.4;
const FLARE = 1.6;
const HEAT_TAU = 2.2;
const DIR_HEAT_TAU = 2.8;
const EDGE_FADE = 1.2;
const HOME_TAU = 2.4;
const TWINKLE = 0.17;
const NEVER = -1e9;
/** The brightest this many stars are drawn every frame, twinkling; fainter quiet ones come from a cached layer. */
const LIVE_COUNT = 1200;
/** A star this hot, or flared this recently (seconds), is drawn live rather than from the cache. */
const ACTIVE_HEAT = 0.2;
const FLARE_ACTIVE = 0.9;
/** Per-frame caps on the extra sprites, so a storm of commits costs a bounded amount. */
const FLARE_BUDGET = 600;
const FLARE_GLOW_MIN = 0.08;
const RING_BUDGET = 300;
/** While the sky changes, the cached layer is redrawn at most this often (seconds). */
const CACHE_EVERY = 0.25;
const TAIL = 18;
/** [half-width in px at scale 1, alpha] of the comet tail's soft and bright layers */
const COMET_TAIL = [[7, 0.18], [2.2, 0.8]];
const HUES = 36;
/**
 * Every crossing (an author's commit in a different realm from their previous one, as sound defines it) tints its
 * comet with the realm it left. The full ceremony, a high shimmering arc between the disks, comes at most once per
 * CROSS_SPACING seconds, the same gap as sound's crossing chime, so arc and chime tend to land together.
 */
const CROSS_SPACING = 5;
/** Seconds for an author's home to move to another realm. */
const HOME_MOVE = 1.8;

const ROW_EMBER = FAMILY_COUNT * SHADES;
const ROW_ASH = ROW_EMBER + 1;
const FX_EMBER = FAMILY_COUNT;
const FX_GOLD = FAMILY_COUNT + 1;

export class Scene {
  /**
   * @param {{ history: RepoHistory, sky: SkyMap, layout: SkyLayout, model: SkyModel, theme: Theme, churnRef: number, ashSeconds: number }} options
   */
  constructor({ history, sky, layout, model, theme, churnRef, ashSeconds }) {
    this.history = history;
    this.sky = sky;
    this.layout = layout;
    this.model = model;
    this.theme = theme;
    this.churnRef = Math.max(20, churnRef);
    /** how long, in history seconds, a deleted star leaves ash */
    this.ashSeconds = ashSeconds;
    const n = history.files.length;
    this.n = n;
    this.now = 0;
    this.realms = Math.max(1, sky.realms.length);
    /** Realm.id of each star */
    this.realmOf = Int32Array.from(sky.constellationOfFile, (c) => sky.constellations[c]?.realm ?? 0);
    /** star positions in world units: the realm's disk centre plus the layout's position within the disk */
    this.wx = new Float32Array(n);
    this.wy = new Float32Array(n);
    this.wx.set(layout.x);
    this.wy.set(layout.y);

    this.row = new Uint8Array(n);
    this.phase = new Float32Array(n);
    this.freq = new Float32Array(n);
    /** each star's own brightness, so stars of equal churn still differ, as on a real sky */
    this.intrinsic = new Float32Array(n);
    for (const f of history.files) {
      const h = hash32(f.path);
      this.row[f.id] = familyOf(f.ext) * SHADES + (h % SHADES);
      this.phase[f.id] = unit(f.path) * Math.PI * 2;
      this.freq[f.id] = 0.7 + ((h >>> 8) % 1000) / 560;
      this.intrinsic[f.id] = 0.5 + 0.5 * Math.sqrt(((h >>> 18) % 1000) / 999);
    }

    this.sx = new Float32Array(n);
    this.sy = new Float32Array(n);
    this.baseR = new Float32Array(n);
    this.weight = new Float64Array(n);
    this.mag = new Float32Array(n);
    this.shown = new Uint8Array(n);
    this.birthT = new Float64Array(n);
    this.deathT = new Float64Array(n);
    this.glideT = new Float64Array(n);
    this.glideFrom = new Int32Array(n);
    this.flareT = new Float64Array(n);
    this.flareAmp = new Float32Array(n);
    this.heat = new Float32Array(n);
    this.pendingGlide = new Int32Array(n);
    this.pendingAmp = new Float32Array(n);
    this.drawX = new Float32Array(n);
    this.drawY = new Float32Array(n);
    this.flareNow = new Float32Array(n);
    this.glows = new Int32Array(n);
    this.rings = new Int32Array(n);
    this.fading = new Int32Array(n);

    const nc = sky.constellations.length;
    this.shownIn = new Int32Array(nc);
    this.labelFlash = new Float32Array(nc);

    const dirs = layout.dirs.length;
    this.dirDirty = new Uint8Array(dirs);
    this.dirtyList = new Int32Array(dirs);
    this.dirtyCount = 0;
    this.edges = new Int32Array(dirs * MAX_EDGES * 2);
    this.edgeBorn = new Float64Array(dirs * MAX_EDGES);
    this.edgeCount = new Int32Array(dirs);
    this.edgeScratch = new Int32Array(MAX_EDGES * 2);
    this.dirHeat = new Float32Array(dirs);
    this.dirX = new Float32Array(dirs);
    this.dirY = new Float32Array(dirs);
    this.dirSpread = new Float32Array(dirs);
    this.dirFamily = new Uint8Array(dirs);
    this.dirRealm = new Int32Array(dirs);
    for (let d = 0; d < dirs; d++) {
      const start = layout.dirStart[d];
      const end = layout.dirStart[d + 1];
      this.dirRealm[d] = this.realmOf[layout.dirFiles[start]];
      let mx = 0;
      let my = 0;
      const families = new Int32Array(FAMILY_COUNT);
      for (let k = start; k < end; k++) {
        const f = layout.dirFiles[k];
        mx += layout.x[f];
        my += layout.y[f];
        families[(this.row[f] / SHADES) | 0]++;
      }
      mx /= end - start;
      my /= end - start;
      let spread = 0;
      for (let k = start; k < end; k++) spread += (layout.x[layout.dirFiles[k]] - mx) ** 2 + (layout.y[layout.dirFiles[k]] - my) ** 2;
      this.dirX[d] = mx;
      this.dirY[d] = my;
      this.dirSpread[d] = Math.sqrt(spread / (end - start));
      this.dirFamily[d] = families.indexOf(Math.max(...families));
    }
    this.magBins = new Int32Array(128);
    this.bornScratch = new Float64Array(MAX_EDGES);

    const authors = history.authors.length;
    this.homeAngle = new Float32Array(authors);
    this.homeRadius = new Float32Array(authors);
    this.homeOffset = new Float32Array(authors);
    this.homeFlash = new Float32Array(authors);
    /** the realm whose disk an author's home sits beside, as drawn */
    this.homeRealm = new Int32Array(authors);
    this.homeMoveT = new Float64Array(authors).fill(NEVER);
    this.homeFromX = new Float32Array(authors);
    this.homeFromY = new Float32Array(authors);
    /** where each author's last comet went, world units, and in which realm */
    this.landX = new Float32Array(authors);
    this.landY = new Float32Array(authors);
    this.landRealm = new Int32Array(authors).fill(-1);
    this.lastCross = NEVER;
    this.bridgeFlash = 0;
    this.authorRow = new Uint8Array(authors);
    for (const a of history.authors) {
      this.homeRadius[a.id] = RADII.homes + (unit(`${a.name}:r`) - 0.5) * 0.045;
      this.homeOffset[a.id] = unit(`${a.name}:a`) - 0.5;
      this.authorRow[a.id] = Math.round(authorHue(a.name) / (360 / HUES)) % HUES;
    }

    let widest = 0;
    for (let i = 0; i < model.commitCount; i++) widest = Math.max(widest, model.commitStart[i + 1] - model.commitStart[i]);
    this.touched = new Int32Array(Math.max(1, widest));

    this.flights = new Flights(nc, this.realms);
    this.point = new Float32Array(2);
    this.hooks = { impact: (/** @type {number} */ f) => this.impact(f) };

    /** @type {import('./palette.js').Rgb[]} */
    const starColors = [];
    for (let family = 0; family < FAMILY_COUNT; family++) for (let s = 0; s < SHADES; s++) starColors.push(shadeRgb(family, s));
    starColors.push(theme.ember, mix(theme.ember, [120, 110, 120], 0.55));
    this.stars = starAtlas(starColors);
    this.fx = fxAtlas([...FAMILY_RGB, theme.ember, theme.gold]);
    this.authorSprites = new Atlas(
      Array.from({ length: HUES }, (_, i) => hueRgb(i * (360 / HUES))),
      [SPRITE.glow, SPRITE.star, SPRITE.spike],
      [16, 32, 64],
    );
    this.waveCss = Array.from({ length: HUES }, (_, i) => css(hueRgb(i * (360 / HUES))));
    this.tailCss = Array.from({ length: HUES }, (_, i) => css(mix(hueRgb(i * (360 / HUES)), [255, 255, 255], 0.35)));
    this.tailEndCss = Array.from({ length: HUES }, (_, i) => css(hueRgb(i * (360 / HUES)), 0));
    this.tail = new Float32Array(2 * (TAIL + 1));
    this.realmCss = Array.from({ length: this.realms }, (_, r) => css(realmTint(theme, r), 0.55));
    this.asterismCss = css(theme.parchment, 0.22);
    this.asterismDim = css(theme.parchment, 0.08);
    this.asterismLit = css(mix(theme.parchment, theme.gold, 0.5), 0.55);

    this.cache = document.createElement('canvas');
    this.cacheCtx = /** @type {CanvasRenderingContext2D} */ (this.cache.getContext('2d'));
    this.cacheX = 0;
    this.cacheY = 0;
    this.cacheW = 1;
    this.cacheH = 1;
    this.inCache = new Uint8Array(n);
    this.cacheDirty = true;
    this.cacheBuilt = -Infinity;
    this.cacheHighlight = -2;

    /** @type {View} */
    this.view = { width: 1, height: 1, cx: 0, cy: 0, R: 1, scale: 1 };
    /** @type {View[]} one per realm */
    this.views = [this.view];
    /** @type {Arrangement} */
    this.arrangement = arrange(1, 1, 1);
    this.dpr = 1;
    this.grid = { cols: 1, rows: 1, size: 24, start: new Int32Array(2), items: new Int32Array(n) };
  }

  /**
   * Brightness 0..1 of star f: the log of its churn, shaped so most stars are faint and a few blaze.
   * @param {number} f
   * @param {number} churn
   */
  magnitude(f, churn) {
    const b = Math.min(1, Math.log1p(churn) / Math.log1p(this.churnRef));
    return this.intrinsic[f] * (0.1 + 0.9 * Math.pow(b, 1.6));
  }

  /**
   * @param {Arrangement} arrangement  where the disks sit
   * @param {number} width  CSS px
   * @param {number} height
   * @param {number} dpr
   */
  resize(arrangement, width, height, dpr) {
    this.arrangement = arrangement;
    this.views = Array.from({ length: this.realms }, (_, r) => diskView(arrangement, r, width, height));
    const view = this.views[0];
    this.view = view;
    this.dpr = dpr;
    const { x, y, cell } = this.layout;
    const { centers, cx, cy, R } = arrangement;
    for (let i = 0; i < this.n; i++) {
      const c = centers[this.realmOf[i]] ?? centers[0];
      this.wx[i] = c.x + x[i];
      this.wy[i] = c.y + y[i];
    }
    this.flights.setPoles(Array.from({ length: this.realms }, (_, r) => (centers[r] ?? centers[0]).x), Array.from({ length: this.realms }, (_, r) => (centers[r] ?? centers[0]).y));
    const k = Math.min(1.6, Math.max(0.7, view.scale));
    for (let i = 0; i < this.n; i++) {
      this.sx[i] = cx + this.wx[i] * R;
      this.sy[i] = cy - this.wy[i] * R;
      this.baseR[i] = Math.min(1.6 * k, Math.max(0.45 * k, cell[i] * R * 0.24));
    }
    const side = Math.ceil(R * 2 * (RADII.field + 0.03));
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const v of this.views) {
      const left = Math.floor(v.cx - side / 2);
      const top = Math.floor(v.cy - side / 2);
      x0 = Math.min(x0, left);
      y0 = Math.min(y0, top);
      x1 = Math.max(x1, left + side);
      y1 = Math.max(y1, top + side);
    }
    this.cacheX = x0;
    this.cacheY = y0;
    this.cacheW = x1 - x0;
    this.cacheH = y1 - y0;
    this.cache.width = Math.max(1, Math.round(this.cacheW * dpr));
    this.cache.height = Math.max(1, Math.round(this.cacheH * dpr));
    this.invalidate();

    const size = 24;
    const cols = Math.max(1, Math.ceil(width / size));
    const rows = Math.max(1, Math.ceil(height / size));
    const start = new Int32Array(cols * rows + 1);
    const cellOf = (/** @type {number} */ i) => {
      const c = Math.min(cols - 1, Math.max(0, Math.floor(this.sx[i] / size)));
      const r = Math.min(rows - 1, Math.max(0, Math.floor(this.sy[i] / size)));
      return r * cols + c;
    };
    for (let i = 0; i < this.n; i++) start[cellOf(i) + 1]++;
    for (let c = 0; c < cols * rows; c++) start[c + 1] += start[c];
    const fill = start.slice(0, cols * rows);
    const items = this.grid.items;
    for (let i = 0; i < this.n; i++) items[fill[cellOf(i)]++] = i;
    this.grid = { cols, rows, size, start, items };
  }

  /** Rebuilds the layer of quiet stars on the next frame. */
  invalidate() {
    this.cacheDirty = true;
    this.cacheBuilt = -Infinity;
  }

  /** Shows the model's state as it stands, with no animation: after mount and every seek. */
  sync() {
    this.invalidate();
    const m = this.model;
    this.flights.clear();
    this.shownIn.fill(0);
    for (let i = 0; i < this.n; i++) {
      this.shown[i] = m.alive[i];
      if (m.alive[i]) this.shownIn[m.constellationOfFile[i]]++;
      this.weight[i] = m.churn(i);
      this.mag[i] = this.magnitude(i, this.weight[i]);
    }
    this.birthT.fill(NEVER);
    this.deathT.fill(NEVER);
    this.glideT.fill(NEVER);
    this.flareT.fill(NEVER);
    this.heat.fill(0);
    this.dirHeat.fill(0);
    this.pendingGlide.fill(-1);
    this.pendingAmp.fill(0);
    this.labelFlash.fill(0);
    this.homeFlash.fill(0);
    this.bridgeFlash = 0;
    this.lastCross = NEVER;
    this.landRealm.fill(-1);
    this.homeMoveT.fill(NEVER);
    for (let a = 0; a < this.homeAngle.length; a++) {
      this.homeRealm[a] = this.targetRealm(a);
      this.homeAngle[a] = this.homeTarget(a);
    }
    this.dirtyCount = 0;
    this.dirDirty.fill(0);
    this.edgeCount.fill(0);
    for (let d = 0; d < this.layout.dirs.length; d++) this.figure(d, NEVER);
  }

  /**
   * Launches the comet for commits[index], which the model has just applied.
   * @param {number} index
   */
  commit(index) {
    const m = this.model;
    const start = m.commitStart[index];
    const end = m.commitStart[index + 1];
    let count = 0;
    for (let k = start; k < end; k++) {
      const f = m.changeFile[k];
      if (m.changeKind[k] === KIND.R) this.pendingGlide[f] = m.changeFrom[k];
      const amp = 0.5 + Math.min(0.9, Math.log10(1 + m.changeAdd[k] + m.changeDel[k]) * 0.3);
      if (amp > this.pendingAmp[f]) this.pendingAmp[f] = amp;
      this.touched[count++] = f;
    }
    const author = m.commitAuthor[index];
    const realm = m.commitRealm[index];
    if (m.authorCommits[author] === 1) {
      this.homeRealm[author] = this.targetRealm(author);
      this.homeAngle[author] = this.homeTarget(author);
    }
    const point = this.point;
    this.homeAt(author, point);
    const from = m.commitFrom[index];
    const special = from >= 0 && this.crossingAllowed(author, realm);
    if (special) {
      point[0] = this.landX[author];
      point[1] = this.landY[author];
    }
    const comet = this.flights.launch(this.now, author, realm, point[0], point[1], this.touched, count, this.wx, this.wy, m.constellationOfFile, from, special);
    if (comet < 0) this.flights.scatter(this.now, author, this.touched, count, this.wx, this.wy, this.hooks);
    if (special && comet >= 0) {
      this.lastCross = this.now;
      this.bridgeFlash = 1;
    } else {
      this.homeFlash[author] = 1;
      if (from >= 0) this.bridgeFlash = Math.min(1, this.bridgeFlash + 0.14);
    }
    let lx = 0;
    let ly = 0;
    for (let i = 0; i < count; i++) {
      lx += this.wx[this.touched[i]];
      ly += this.wy[this.touched[i]];
    }
    const pole = this.arrangement.centers[realm] ?? this.arrangement.centers[0];
    this.landX[author] = count ? lx / count : pole.x;
    this.landY[author] = count ? ly / count : pole.y;
    this.landRealm[author] = realm;
  }

  /**
   * Whether this commit's switch of realm gets the full crossing: a high, shimmering arc between the disks. Rationed,
   * so the moments stay special at high speed.
   * @param {number} author
   * @param {number} realm
   */
  crossingAllowed(author, realm) {
    const from = this.landRealm[author];
    return this.realms > 1 && from >= 0 && from !== realm && this.now - this.lastCross >= CROSS_SPACING;
  }

  /**
   * The realm whose disk an author's home belongs beside: the one they have touched most.
   * @param {number} author
   */
  targetRealm(author) {
    return this.realms > 1 ? Math.max(0, this.model.authorHomeRealm[author]) : 0;
  }

  /**
   * Where an author's home is now, in world units.
   * @param {number} author
   * @param {Float32Array} out  receives [x, y]
   */
  homeAt(author, out) {
    const c = this.arrangement.centers[this.homeRealm[author]] ?? this.arrangement.centers[0];
    const angle = this.homeAngle[author];
    const r = this.homeRadius[author];
    let x = c.x + Math.cos(angle) * r;
    let y = c.y + Math.sin(angle) * r;
    const t = (this.now - this.homeMoveT[author]) / HOME_MOVE;
    if (t < 1) {
      const e = easeInOut(t);
      x = this.homeFromX[author] + (x - this.homeFromX[author]) * e;
      y = this.homeFromY[author] + (y - this.homeFromY[author]) * e + Math.sin(Math.PI * e) * 0.35;
    }
    out[0] = x;
    out[1] = y;
  }

  /** @param {number} author */
  homeTarget(author) {
    const c = this.realms > 1 ? this.model.authorRealmFavorite[author * this.realms + this.homeRealm[author]] : this.model.authorFavorite[author];
    const sector = c >= 0 ? this.sky.constellations[c] : null;
    if (!sector || sector.span === 0) return (this.homeOffset[author] + 0.5) * Math.PI * 2;
    return sector.angle + this.homeOffset[author] * sector.span * 0.8;
  }

  /** @param {number} dt real seconds */
  tick(dt) {
    this.now += dt;
    this.flights.update(this.now, this.wx, this.wy, this.hooks);
    const ease = 1 - Math.exp(-dt / HOME_TAU);
    const fade = Math.exp(-dt / 0.7);
    for (let a = 0; a < this.homeAngle.length; a++) {
      if (this.model.authorCommits[a] === 0) continue;
      const realm = this.targetRealm(a);
      if (realm !== this.homeRealm[a]) {
        this.homeAt(a, this.point);
        this.homeFromX[a] = this.point[0];
        this.homeFromY[a] = this.point[1];
        this.homeMoveT[a] = this.now;
        this.homeRealm[a] = realm;
        this.homeAngle[a] = this.homeTarget(a);
      }
      this.homeAngle[a] += wrapAngle(this.homeTarget(a) - this.homeAngle[a]) * ease;
      this.homeFlash[a] *= fade;
    }
    this.bridgeFlash *= Math.exp(-dt / 1.1);
    for (let c = 0; c < this.labelFlash.length; c++) this.labelFlash[c] *= fade;
    const decay = Math.exp(-dt / HEAT_TAU);
    const heat = this.heat;
    for (let i = 0; i < this.n; i++) if (heat[i] > 0) heat[i] = heat[i] < 0.004 ? 0 : heat[i] * decay;
    const dirDecay = Math.exp(-dt / DIR_HEAT_TAU);
    for (let d = 0; d < this.dirHeat.length; d++) if (this.dirHeat[d] > 0) this.dirHeat[d] = this.dirHeat[d] < 0.01 ? 0 : this.dirHeat[d] * dirDecay;
    for (let k = 0; k < this.dirtyCount; k++) {
      const d = this.dirtyList[k];
      this.dirDirty[d] = 0;
      this.figure(d, this.now);
    }
    this.dirtyCount = 0;
  }

  /**
   * A spark has reached star f: show what the model says about it now.
   * @param {number} f
   */
  impact(f) {
    const m = this.model;
    const now = this.now;
    const from = this.pendingGlide[f];
    this.pendingGlide[f] = -1;
    if (m.alive[f]) {
      if (!this.shown[f]) {
        if (from >= 0 && this.shown[from] && !m.alive[from]) {
          this.glideT[f] = now;
          this.glideFrom[f] = from;
          this.hide(from);
        }
        this.birthT[f] = now;
        this.show(f);
      } else if (from >= 0 && this.shown[from] && !m.alive[from]) {
        this.hide(from);
      }
    } else if (this.shown[f]) {
      this.deathT[f] = now;
      this.hide(f);
    }
    this.flareT[f] = now;
    this.flareAmp[f] = Math.max(0.5, this.pendingAmp[f]);
    this.pendingAmp[f] = 0;
    this.heat[f] = Math.min(3, this.heat[f] + 0.75);
    const d = this.layout.dirOf[f];
    this.dirHeat[d] = Math.min(5, this.dirHeat[d] + 0.35);
    this.cacheDirty = true;
    this.weight[f] = m.churn(f);
    this.mag[f] = this.magnitude(f, this.weight[f]);
    this.dirty(d);
    this.labelFlash[m.constellationOfFile[f]] = 1;
  }

  /** @param {number} f */
  show(f) {
    this.cacheDirty = true;
    this.shown[f] = 1;
    this.shownIn[this.model.constellationOfFile[f]]++;
    this.dirty(this.layout.dirOf[f]);
  }

  /** @param {number} f */
  hide(f) {
    this.cacheDirty = true;
    this.shown[f] = 0;
    this.shownIn[this.model.constellationOfFile[f]]--;
    this.dirty(this.layout.dirOf[f]);
  }

  /** @param {number} d */
  dirty(d) {
    if (this.dirDirty[d]) return;
    this.dirDirty[d] = 1;
    this.dirtyList[this.dirtyCount++] = d;
  }

  /**
   * Recomputes directory d's asterism; edges it already had keep their age, new ones are born at `born`.
   * @param {number} d
   * @param {number} born
   */
  figure(d, born) {
    const { dirFiles, dirStart, x, y } = this.layout;
    const out = this.edgeScratch;
    const count = asterism(dirFiles, dirStart[d], dirStart[d + 1], this.shown, this.weight, x, y, out);
    const base = d * MAX_EDGES;
    const old = this.edgeCount[d];
    for (let e = 0; e < count; e++) {
      let age = born;
      for (let o = 0; o < old; o++) {
        if (this.edges[2 * (base + o)] === out[2 * e] && this.edges[2 * (base + o) + 1] === out[2 * e + 1]) {
          age = this.edgeBorn[base + o];
          break;
        }
      }
      this.bornScratch[e] = age;
    }
    for (let e = 0; e < count; e++) {
      this.edges[2 * (base + e)] = out[2 * e];
      this.edges[2 * (base + e) + 1] = out[2 * e + 1];
      this.edgeBorn[base + e] = this.bornScratch[e];
    }
    this.edgeCount[d] = count;
  }

  /**
   * Nearest shown star within reach of (x, y) in CSS px, or −1.
   * @param {number} px
   * @param {number} py
   * @param {number} reach
   */
  starAt(px, py, reach) {
    const { cols, rows, size, start, items } = this.grid;
    const c0 = Math.floor(px / size);
    const r0 = Math.floor(py / size);
    const span = Math.ceil(reach / size);
    let best = -1;
    let bestD = reach * reach;
    for (let r = Math.max(0, r0 - span); r <= Math.min(rows - 1, r0 + span); r++) {
      for (let c = Math.max(0, c0 - span); c <= Math.min(cols - 1, c0 + span); c++) {
        const cell = r * cols + c;
        for (let k = start[cell]; k < start[cell + 1]; k++) {
          const i = items[k];
          if (!this.shown[i]) continue;
          const dx = this.sx[i] - px;
          const dy = this.sy[i] - py;
          const d = dx * dx + dy * dy - this.mag[i] * 9;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
    }
    return best;
  }

  /**
   * Draws the living sky over whatever is already on ctx.
   * @param {CanvasRenderingContext2D} ctx
   * @param {{ time: number, highlight: number, hover: number }} state  history time; highlighted constellation; hovered star
   */
  draw(ctx, { time, highlight, hover }) {
    this.drawAsterisms(ctx, highlight);
    this.drawStars(ctx, time, highlight);
    this.drawEffects(ctx);
    this.drawFlights(ctx);
    if (hover >= 0 && this.shown[hover]) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.85;
      this.fx.draw(ctx, 1, FX_GOLD, this.drawX[hover], this.drawY[hover], Math.max(16, this.baseR[hover] * (0.7 + 2.2 * this.mag[hover]) * 7), this.dpr);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} highlight
   */
  drawAsterisms(ctx, highlight) {
    const { edges, edgeBorn, edgeCount, sx, sy, now } = this;
    const cof = this.model.constellationOfFile;
    const dirs = this.layout.dirs.length;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.lineWidth = Math.max(0.6, 0.8 * this.view.scale);
    ctx.lineCap = 'round';
    let fading = 0;
    for (let pass = 0; pass < (highlight >= 0 ? 2 : 1); pass++) {
      ctx.beginPath();
      for (let d = 0; d < dirs; d++) {
        const count = edgeCount[d];
        if (count === 0) continue;
        const base = d * MAX_EDGES;
        const lit = cof[edges[2 * base]] === highlight;
        if (highlight >= 0 && lit !== (pass === 1)) continue;
        for (let e = 0; e < count; e++) {
          if (now - edgeBorn[base + e] < EDGE_FADE) {
            if (pass === 0) this.fading[fading++] = base + e;
            continue;
          }
          const a = edges[2 * (base + e)];
          const b = edges[2 * (base + e) + 1];
          ctx.moveTo(sx[a], sy[a]);
          ctx.lineTo(sx[b], sy[b]);
        }
      }
      ctx.strokeStyle = highlight < 0 ? this.asterismCss : pass === 0 ? this.asterismDim : this.asterismLit;
      ctx.stroke();
    }
    ctx.strokeStyle = this.asterismCss;
    for (let k = 0; k < fading; k++) {
      const e = this.fading[k];
      const t = (now - edgeBorn[e]) / EDGE_FADE;
      const a = edges[2 * e];
      const b = edges[2 * e + 1];
      ctx.globalAlpha = t * t;
      ctx.beginPath();
      ctx.moveTo(sx[a], sy[a]);
      ctx.lineTo(sx[a] + (sx[b] - sx[a]) * Math.min(1, t * 1.6), sy[a] + (sy[b] - sy[a]) * Math.min(1, t * 1.6));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Whether star i is changing (so it cannot come from the cached layer).
   * @param {number} i
   */
  active(i) {
    const now = this.now;
    return now - this.glideT[i] < GLIDE || now - this.birthT[i] < BIRTH || this.heat[i] > ACTIVE_HEAT || now - this.flareT[i] < FLARE_ACTIVE;
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} time
   * @param {number} highlight
   */
  drawStars(ctx, time, highlight) {
    const { n, now, sx, sy, baseR, mag, phase, freq, shown, row, heat, birthT, deathT, glideT, flareT, flareAmp, drawX, drawY, dpr } = this;
    const m = this.model;
    const cof = m.constellationOfFile;
    const atlas = this.stars;
    const image = atlas.canvas;
    const sizes = atlas.sizes;
    const colX = atlas.sx;
    const rowY = atlas.sy;
    const R = this.view.R;
    const scale = this.view.scale;
    let glows = 0;
    let rings = 0;
    let fading = 0;
    if (highlight !== this.cacheHighlight || (this.cacheDirty && now - this.cacheBuilt > CACHE_EVERY)) this.buildCache(highlight);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 1;
    ctx.drawImage(this.cache, this.cacheX, this.cacheY, this.cacheW, this.cacheH);

    // Busy directories glow as a whole.
    const fx = this.fx;
    const { dirHeat, dirX, dirY, dirSpread, dirFamily } = this;
    for (let d = 0; d < dirHeat.length; d++) {
      const h = dirHeat[d];
      if (h < 0.2) continue;
      ctx.globalAlpha = Math.min(0.3, 0.07 * (h - 0.2));
      const v = this.views[this.dirRealm[d]];
      fx.draw(ctx, 0, dirFamily[d], v.cx + dirX[d] * R, v.cy - dirY[d] * R, (dirSpread[d] * R * 3 + 16 * scale) * (1 + 0.12 * Math.min(h, 4)), dpr);
    }

    const inCache = this.inCache;
    for (let i = 0; i < n; i++) {
      if (!shown[i]) {
        if (now - deathT[i] < DEATH || (m.diedAt[i] >= 0 && !m.alive[i] && time - m.diedAt[i] < this.ashSeconds)) this.fading[fading++] = i;
        continue;
      }
      const gt = now - glideT[i];
      if (inCache[i] && !this.active(i)) {
        drawX[i] = sx[i];
        drawY[i] = sy[i];
        continue;
      }
      let x = sx[i];
      let y = sy[i];
      if (gt < GLIDE) {
        const from = this.glideFrom[i];
        const e = easeInOut(gt / GLIDE);
        const x0 = this.layout.x[from];
        const y0 = this.layout.y[from];
        const x1 = this.layout.x[i];
        const y1 = this.layout.y[i];
        const r0 = Math.hypot(x0, y0);
        const r1 = Math.hypot(x1, y1);
        const a0 = Math.atan2(y0, x0);
        const a = a0 + wrapAngle(Math.atan2(y1, x1) - a0) * e;
        const r = r0 + (r1 - r0) * e + Math.sin(Math.PI * e) * 0.035;
        const v = this.views[this.realmOf[i]];
        x = v.cx + Math.cos(a) * r * R;
        y = v.cy - Math.sin(a) * r * R;
      }
      drawX[i] = x;
      drawY[i] = y;
      const b = mag[i];
      let radius = baseR[i] * (0.7 + 2.2 * b);
      let alpha = (0.2 + 0.8 * b) * (1 + TWINKLE * Math.sin(now * freq[i] + phase[i]));
      const bt = now - birthT[i];
      if (bt < BIRTH) {
        radius *= 0.3 + 0.7 * easeOutBack(Math.min(1, bt / (BIRTH * 0.6)));
        if (rings < RING_BUDGET) this.rings[rings++] = i;
      }
      const h = heat[i];
      const ft = now - flareT[i];
      const fl = ft < FLARE ? flareAmp[i] * Math.exp(-ft * 3.2) : 0;
      const warm = h < 1.5 ? h : 1.5;
      alpha += 0.3 * warm + fl;
      radius *= 1 + 0.15 * warm + 0.5 * fl;
      if (fl > FLARE_GLOW_MIN && glows < FLARE_BUDGET) {
        this.flareNow[i] = fl;
        this.glows[glows++] = i;
      }
      if (highlight >= 0) alpha *= cof[i] === highlight ? 1.5 : 0.4;
      const size = radius * 8;
      const device = size * dpr;
      const k = device <= sizes[0] ? 0 : device <= sizes[1] ? 1 : device <= sizes[2] ? 2 : 3;
      const s = sizes[k];
      ctx.globalAlpha = alpha > 1 ? 1 : alpha;
      ctx.drawImage(image, colX[k], rowY[row[i]], s, s, x - size / 2, y - size / 2, size, size);
    }

    // Flares and diffraction spikes.
    for (let k = 0; k < glows; k++) {
      const i = this.glows[k];
      const fl = this.flareNow[i];
      const family = (row[i] / SHADES) | 0;
      const r = baseR[i] * (0.7 + 2.2 * mag[i]);
      const dim = highlight >= 0 && cof[i] !== highlight ? 0.4 : 1;
      ctx.globalAlpha = Math.min(1, 0.65 * fl) * dim;
      fx.draw(ctx, 0, family, drawX[i], drawY[i], r * 12 + 30 * fl * scale, dpr);
      if (fl > 0.45) {
        ctx.globalAlpha = Math.min(1, (fl - 0.45) * 0.9) * dim;
        fx.draw(ctx, 2, family, drawX[i], drawY[i], (14 + 40 * (fl - 0.45)) * scale + r * 6, dpr);
      }
    }
    // Birth rings.
    for (let k = 0; k < rings; k++) {
      const i = this.rings[k];
      const t = (now - birthT[i]) / BIRTH;
      ctx.globalAlpha = (1 - t) * (1 - t) * 0.75;
      fx.draw(ctx, 1, FX_GOLD, drawX[i], drawY[i], (5 + 34 * easeOut(t)) * scale, dpr);
    }
    // Dying stars turn to ember and shrink; then a faint ash mark lingers.
    for (let k = 0; k < fading; k++) {
      const i = this.fading[k];
      const t = (now - deathT[i]) / DEATH;
      const r0 = baseR[i] * (0.7 + 2.2 * mag[i]);
      if (t < 1) {
        ctx.globalAlpha = 0.25 + 0.75 * (1 - t);
        const size = r0 * 8 * (1 - 0.6 * t);
        atlas.draw(ctx, 0, ROW_EMBER, sx[i], sy[i], size, dpr);
        ctx.globalAlpha = (1 - t) * 0.5;
        fx.draw(ctx, 0, FX_EMBER, sx[i], sy[i], size * 2.5, dpr);
      } else {
        const age = (time - m.diedAt[i]) / this.ashSeconds;
        ctx.globalAlpha = 0.55 * (1 - age);
        atlas.draw(ctx, 0, ROW_ASH, sx[i], sy[i], r0 * 3.4, dpr);
      }
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Draws the quiet stars below the brightest LIVE_COUNT into a layer once, so each frame only draws the bright ones,
   * which twinkle, and whatever is being born, flaring or gliding.
   * @param {number} highlight
   */
  buildCache(highlight) {
    const { n, sx, sy, baseR, mag, shown, row, dpr, cacheCtx: ctx } = this;
    const cof = this.model.constellationOfFile;
    this.cacheDirty = false;
    this.cacheBuilt = this.now;
    this.cacheHighlight = highlight;

    const bins = this.magBins;
    bins.fill(0);
    for (let i = 0; i < n; i++) if (shown[i]) bins[Math.min(bins.length - 1, (mag[i] * bins.length) | 0)]++;
    let above = 0;
    let live = bins.length;
    while (live > 0 && above + bins[live - 1] <= LIVE_COUNT) above += bins[--live];
    const liveMag = live / bins.length;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.cache.width, this.cache.height);
    ctx.setTransform(dpr, 0, 0, dpr, -this.cacheX * dpr, -this.cacheY * dpr);
    ctx.globalCompositeOperation = 'lighter';
    const atlas = this.stars;
    const sizes = atlas.sizes;
    for (let i = 0; i < n; i++) {
      const quiet = shown[i] && mag[i] < liveMag && !this.active(i);
      this.inCache[i] = quiet ? 1 : 0;
      if (!quiet) continue;
      const b = mag[i];
      const size = baseR[i] * (0.7 + 2.2 * b) * 8;
      const device = size * dpr;
      const k = device <= sizes[0] ? 0 : device <= sizes[1] ? 1 : device <= sizes[2] ? 2 : 3;
      const alpha = (0.2 + 0.8 * b) * (highlight < 0 ? 1 : cof[i] === highlight ? 1.5 : 0.4);
      ctx.globalAlpha = alpha > 1 ? 1 : alpha;
      ctx.drawImage(atlas.canvas, atlas.sx[k], atlas.sy[row[i]], sizes[k], sizes[k], sx[i] - size / 2, sy[i] - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * The sky as it stands, held still: asterisms, stars and author homes, for any arrangement of the disks (the
   * postcard).
   * @param {CanvasRenderingContext2D} ctx  drawing in device pixels
   * @param {Arrangement} frame
   */
  paintStill(ctx, frame) {
    const { cell } = this.layout;
    const { edges, edgeCount, shown, mag, row } = this;
    const { R } = frame;
    const scale = R / 360;
    const k = Math.min(2.6, Math.max(0.7, scale));
    const x = new Float64Array(this.n);
    const y = new Float64Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const c = frame.centers[this.realmOf[i]] ?? frame.centers[0];
      x[i] = frame.cx + (c.x === 0 ? this.layout.x[i] : c.x + this.layout.x[i]) * R;
      y[i] = frame.cy - (c.y === 0 ? this.layout.y[i] : c.y + this.layout.y[i]) * R;
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.strokeStyle = css(this.theme.parchment, 0.26);
    ctx.lineWidth = Math.max(0.8, 0.75 * scale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let d = 0; d < edgeCount.length; d++) {
      for (let e = 0; e < edgeCount[d]; e++) {
        const a = edges[2 * (d * MAX_EDGES + e)];
        const b = edges[2 * (d * MAX_EDGES + e) + 1];
        ctx.moveTo(x[a], y[a]);
        ctx.lineTo(x[b], y[b]);
      }
    }
    ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.n; i++) {
      if (!shown[i]) continue;
      const base = Math.min(1.6 * k, Math.max(0.45 * k, cell[i] * R * 0.24));
      const radius = base * (0.7 + 2.2 * mag[i]);
      ctx.globalAlpha = Math.min(1, 0.24 + 0.8 * mag[i]);
      this.stars.draw(ctx, 0, row[i], x[i], y[i], radius * 8, 1);
    }
    for (let a = 0; a < this.homeAngle.length; a++) {
      if (this.model.authorCommits[a] === 0) continue;
      const c = frame.centers[this.homeRealm[a]] ?? frame.centers[0];
      const hx = frame.cx + (c.x + Math.cos(this.homeAngle[a]) * this.homeRadius[a]) * R;
      const hy = frame.cy - (c.y + Math.sin(this.homeAngle[a]) * this.homeRadius[a]) * R;
      ctx.globalAlpha = 0.45;
      this.authorSprites.draw(ctx, 0, this.authorRow[a], hx, hy, 18 * scale, 1);
      ctx.globalAlpha = 0.6;
      this.authorSprites.draw(ctx, 2, this.authorRow[a], hx, hy, 16 * scale, 1);
      ctx.globalAlpha = 1;
      this.authorSprites.draw(ctx, 1, this.authorRow[a], hx, hy, 10 * scale, 1);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /**
   * A small comet in an author's colour, for legends: head at (x, y), tail trailing to the left.
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} author
   * @param {number} x
   * @param {number} y
   * @param {number} length
   */
  paintComet(ctx, author, x, y, length) {
    const row = this.authorRow[author];
    ctx.globalCompositeOperation = 'lighter';
    const gradient = ctx.createLinearGradient(x, y, x - length, y);
    gradient.addColorStop(0, this.tailCss[row]);
    gradient.addColorStop(1, this.tailEndCss[row]);
    ctx.fillStyle = gradient;
    const w = length * 0.07;
    ctx.beginPath();
    ctx.moveTo(x, y - w);
    ctx.quadraticCurveTo(x - length * 0.5, y - w * 0.6, x - length, y);
    ctx.quadraticCurveTo(x - length * 0.5, y + w * 0.6, x, y + w);
    ctx.closePath();
    ctx.globalAlpha = 0.85;
    ctx.fill();
    ctx.globalAlpha = 1;
    this.authorSprites.draw(ctx, 0, row, x, y, length * 0.55, 1);
    this.authorSprites.draw(ctx, 1, row, x, y, length * 0.28, 1);
    ctx.globalCompositeOperation = 'source-over';
  }

  /** @param {CanvasRenderingContext2D} ctx */
  drawEffects(ctx) {
    const { flights, now } = this;
    const n = this.sky.constellations.length;
    ctx.globalCompositeOperation = 'lighter';
    for (let w = 0; w < LIMITS.waves; w++) {
      if (!flights.waveLive[w]) continue;
      const t = (now - flights.waveStart[w]) / WAVE_SECONDS;
      const view = this.views[flights.waveRealm[w]] ?? this.view;
      const r = Math.max(RADII.poleRing, Math.min(RADII.field, t / 0.92)) * view.R;
      ctx.beginPath();
      for (let c = 0; c < n; c++) {
        if (!flights.waveSectors[w * n + c]) continue;
        const sector = this.sky.constellations[c];
        if (sector.span === 0) continue;
        const a0 = -(sector.angle + sector.span / 2);
        ctx.moveTo(view.cx + Math.cos(a0) * r, view.cy + Math.sin(a0) * r);
        ctx.arc(view.cx, view.cy, r, a0, a0 + sector.span);
      }
      ctx.strokeStyle = this.waveCss[this.authorRow[flights.waveAuthor[w]]];
      const fade = Math.pow(Math.max(0, 1 - t), 1.3);
      ctx.globalAlpha = 0.16 * fade;
      ctx.lineWidth = 7 * view.scale;
      ctx.stroke();
      ctx.globalAlpha = 0.75 * fade;
      ctx.lineWidth = Math.max(0.8, 1.3 * view.scale);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** @param {CanvasRenderingContext2D} ctx */
  drawFlights(ctx) {
    const { view, flights, now, dpr, point } = this;
    const { cx, cy, R } = this.arrangement;
    const sprites = this.authorSprites;
    const scale = view.scale;
    const toX = (/** @type {number} */ x) => cx + x * R;
    const toY = (/** @type {number} */ y) => cy - y * R;
    ctx.globalCompositeOperation = 'lighter';

    // The joints between disks glow as authors cross.
    if (this.bridgeFlash > 0.01) {
      for (const joint of this.arrangement.joints) {
        ctx.globalAlpha = Math.min(1, this.bridgeFlash) * 0.8;
        this.fx.draw(ctx, 0, FX_GOLD, toX(joint.x), toY(joint.y), (40 + 60 * this.bridgeFlash) * scale, dpr);
      }
    }

    // Each author's home, just outside the rim of the disk they work in most.
    for (let a = 0; a < this.homeAngle.length; a++) {
      if (this.model.authorCommits[a] === 0) continue;
      this.homeAt(a, point);
      const x = toX(point[0]);
      const y = toY(point[1]);
      const flash = this.homeFlash[a];
      ctx.globalAlpha = 0.4 + 0.6 * flash;
      sprites.draw(ctx, 0, this.authorRow[a], x, y, (18 + 26 * flash) * scale, dpr);
      ctx.globalAlpha = 0.5 + 0.5 * flash;
      sprites.draw(ctx, 2, this.authorRow[a], x, y, (16 + 10 * flash) * scale, dpr);
      ctx.globalAlpha = 1;
      sprites.draw(ctx, 1, this.authorRow[a], x, y, 10 * scale, dpr);
    }

    const tail = this.tail;
    for (let j = 0; j < LIMITS.comets; j++) {
      if (!flights.cometLive[j]) continue;
      const u = Math.min(1, (now - flights.cometStart[j]) / flights.cometDuration[j]);
      const row = this.authorRow[flights.cometAuthor[j]];
      const crossing = flights.cometCross[j] === 1;
      const from = flights.cometFrom[j];
      const step = crossing ? 0.03 : 0.022;
      // The tail samples where the head was a moment ago, so it stretches at speed and gathers as the comet slows.
      for (let k = 0; k <= TAIL; k++) {
        const uk = Math.max(0, u - k * step);
        flights.cometAt(j, uk * uk * (3 - 2 * uk), point);
        tail[2 * k] = toX(point[0]);
        tail[2 * k + 1] = toY(point[1]);
      }
      const x = tail[0];
      const y = tail[1];
      const hx = tail[2 * TAIL];
      const hy = tail[2 * TAIL + 1];
      if (crossing) this.drawCrossingPath(ctx, j, u, from);
      if (Math.hypot(x - hx, y - hy) > 1) {
        for (const [width, alpha] of COMET_TAIL) {
          ctx.beginPath();
          for (let side = 0; side < 2; side++) {
            for (let n = 0; n <= TAIL; n++) {
              const k = side === 0 ? n : TAIL - n;
              const a = Math.max(0, k - 1);
              const b = Math.min(TAIL, k + 1);
              let nx = tail[2 * a + 1] - tail[2 * b + 1];
              let ny = tail[2 * b] - tail[2 * a];
              const length = Math.hypot(nx, ny) || 1;
              const w = width * (crossing ? 1.35 : 1) * scale * Math.pow(1 - k / TAIL, 1.3) * (side === 0 ? 1 : -1);
              nx = (nx / length) * w;
              ny = (ny / length) * w;
              if (n === 0 && side === 0) ctx.moveTo(tail[2 * k] + nx, tail[2 * k + 1] + ny);
              else ctx.lineTo(tail[2 * k] + nx, tail[2 * k + 1] + ny);
            }
          }
          ctx.closePath();
          const gradient = ctx.createLinearGradient(x, y, hx, hy);
          gradient.addColorStop(0, this.tailCss[row]);
          if (from >= 0) gradient.addColorStop(0.55, this.realmCss[from]);
          gradient.addColorStop(1, this.tailEndCss[row]);
          ctx.fillStyle = gradient;
          ctx.globalAlpha = alpha;
          ctx.fill();
        }
        if (crossing) {
          // Glints scattered down the tail, different every frame: the shimmer.
          for (let g = 0; g < 12; g++) {
            const k = 1 + Math.floor(Math.random() * (TAIL - 1));
            const gx = tail[2 * k] + (Math.random() - 0.5) * 8 * scale;
            const gy = tail[2 * k + 1] + (Math.random() - 0.5) * 8 * scale;
            ctx.globalAlpha = 0.25 + Math.random() * 0.7;
            if (g % 3 === 0) this.fx.draw(ctx, 2, FX_GOLD, gx, gy, (10 + Math.random() * 14) * scale, dpr);
            else sprites.draw(ctx, 2, row, gx, gy, (6 + Math.random() * 10) * scale, dpr);
          }
        }
      }
      ctx.globalAlpha = 0.95;
      sprites.draw(ctx, 0, row, x, y, (crossing ? 60 : 44) * scale, dpr);
      ctx.globalAlpha = 1;
      sprites.draw(ctx, 1, row, x, y, (crossing ? 26 : 22) * scale, dpr);
    }

    const starX = this.wx;
    const starY = this.wy;
    for (let s = 0; s < LIMITS.sparks; s++) {
      if (!flights.sparkLive[s] || !flights.sparkVisible[s]) continue;
      const t = Math.min(1, (now - flights.sparkStart[s]) / flights.sparkDuration[s]);
      const f = flights.sparkFile[s];
      const x0 = flights.sparkX0[s];
      const y0 = flights.sparkY0[s];
      const row = this.authorRow[flights.sparkAuthor[s]];
      for (let k = 2; k >= 0; k--) {
        const e = easeOut(Math.max(0, t - k * 0.07));
        ctx.globalAlpha = k === 0 ? 1 : 0.5 - k * 0.12;
        sprites.draw(ctx, k === 0 ? 1 : 0, row, toX(x0 + (starX[f] - x0) * e), toY(y0 + (starY[f] - y0) * e), (k === 0 ? 9 : 8 - 2 * k) * scale, dpr);
      }
    }
    ctx.globalAlpha = 1;
  }

  /**
   * The path a crossing comet has travelled, a fine thread from the realm it left, fading behind it.
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} j
   * @param {number} u  flight fraction
   * @param {number} from  realm it left
   */
  drawCrossingPath(ctx, j, u, from) {
    const { flights, point } = this;
    const { cx, cy, R } = this.arrangement;
    const e = u * u * (3 - 2 * u);
    const steps = 28;
    flights.cometAt(j, 0, point);
    const x0 = cx + point[0] * R;
    const y0 = cy - point[1] * R;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    for (let k = 1; k <= steps; k++) {
      flights.cometAt(j, (e * k) / steps, point);
      ctx.lineTo(cx + point[0] * R, cy - point[1] * R);
    }
    const gradient = ctx.createLinearGradient(x0, y0, cx + point[0] * R, cy - point[1] * R);
    gradient.addColorStop(0, this.realmCss[from] ?? this.asterismCss);
    gradient.addColorStop(1, this.tailCss[this.authorRow[flights.cometAuthor[j]]]);
    ctx.strokeStyle = gradient;
    ctx.lineWidth = Math.max(0.8, 1.1 * this.view.scale);
    ctx.setLineDash([2 * this.view.scale, 5 * this.view.scale]);
    ctx.globalAlpha = 0.5 * (1 - 0.6 * u);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** @param {number} t */
function easeOut(t) {
  return 1 - (1 - t) * (1 - t);
}

/** @param {number} t */
function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

/** @param {number} t */
function easeOutBack(t) {
  const c = 1.7;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}

