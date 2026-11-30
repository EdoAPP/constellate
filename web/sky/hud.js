// @ts-check
// The overlay text: title and live counts, the commit ticker (top left), the author legend (top right) and tooltips.
// Updates are throttled: at high speed hundreds of commits pass each second, and the DOM only needs a few frames' worth.
import { authorRgb, css } from './palette.js';

/** @typedef {import('../core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('./model.js').SkyModel} SkyModel */

const TICKER_ROWS = 4;
const TICKER_EVERY = 0.16;
const LEGEND_EVERY = 0.25;
const COUNTS_EVERY = 0.1;
const LEGEND_SIZE = 8;
const SUBJECT_MAX = 64;
const TICKER_FADE = [1, 0.62, 0.38, 0.2];

const number = new Intl.NumberFormat('en-US');
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * @param {string} tag
 * @param {string} [className]
 * @param {string} [text]
 */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Positions a legend row by its rank: CSS lays ranks out in one column, or two on a combined sky.
 * @param {HTMLElement} row
 * @param {number} rank
 */
function place(row, rank) {
  row.style.setProperty('--rank', String(rank));
  row.style.setProperty('--col', String(Math.floor(rank / 4)));
  row.style.setProperty('--row', String(rank % 4));
}

/** @param {number} at unix seconds */
export function formatDay(at) {
  return day.format(new Date(at * 1000));
}

/**
 * @param {string} subject
 * @param {number | null} pr
 */
export function tickerSubject(subject, pr) {
  const bare = pr === null ? subject : subject.replace(new RegExp(`\\s*\\(#${pr}\\)\\s*$`), '').replace(/^Merge pull request #\d+ from \S+\s*/, '') || subject;
  return bare.length > SUBJECT_MAX ? `${bare.slice(0, SUBJECT_MAX - 1).trimEnd()}…` : bare;
}

export class Hud {
  /**
   * @param {HTMLElement} root
   * @param {RepoHistory} history
   * @param {SkyModel} model
   */
  constructor(root, history, model) {
    this.root = root;
    this.history = history;
    this.model = model;
    this.colors = history.authors.map((a) => css(authorRgb(a.name)));

    /** several repositories charted together */
    this.combined = (history.repos?.length ?? 0) > 1;
    this.box = el('div', this.combined ? 'sky-hud is-combined' : 'sky-hud');
    const title = el('header', 'sky-title');
    const heading = el('h1', 'sky-heading');
    heading.append(el('span', 'sky-the', 'The '), el('span', 'sky-name', history.repo.name), el('span', 'sky-word', ' sky'));
    this.counts = el('p', 'sky-counts');
    this.stars = el('span', 'sky-count');
    this.lit = el('span', 'sky-count');
    this.people = el('span', 'sky-count');
    this.starsUnit = el('span', 'sky-unit');
    this.litUnit = el('span', 'sky-unit');
    this.peopleUnit = el('span', 'sky-unit');
    this.counts.append(this.stars, this.starsUnit, el('span', 'sky-dot', ' · '), this.lit, this.litUnit, el('span', 'sky-dot', ' · '), this.people, this.peopleUnit);
    title.append(heading, this.counts);
    /** @type {{ count: HTMLElement }[]} */
    this.realmCounts = [];
    this.crossingCount = el('span', 'sky-count');
    if (this.combined) {
      const realms = el('p', 'sky-realms');
      for (const [r, repo] of (history.repos ?? []).entries()) {
        const item = el('span', 'sky-realm');
        item.style.setProperty('--tint', `var(--realm-${r % 4})`);
        const count = el('span', 'sky-count');
        item.append(el('span', 'sky-realm-name', repo.name), count);
        realms.append(item);
        this.realmCounts.push({ count });
      }
      const crossings = el('span', 'sky-realm sky-crossings');
      crossings.title = 'commits whose author last worked in the other repository';
      crossings.append(el('span', 'sky-cross-mark', '⇄'), this.crossingCount, el('span', 'sky-unit', ' crossings'));
      realms.append(crossings);
      title.append(realms);
    }
    this.ticker = el('ol', 'sky-ticker');
    this.ticker.setAttribute('aria-label', 'Latest commits');
    title.append(this.ticker);

    this.legend = el('aside', 'sky-legend');
    this.legend.setAttribute('aria-label', 'Authors so far');
    this.legendList = el('ol', 'sky-legend-list');
    this.more = el('p', 'sky-more');
    this.legend.append(el('h2', 'sky-legend-title', 'Astronomers'), this.legendList, this.more);
    /** @type {Map<number, { row: HTMLElement, count: HTMLElement, rank: number }>} */
    this.legendRows = new Map();

    this.tip = el('div', 'sky-tip');
    this.tip.hidden = true;
    this.box.append(title, this.legend, this.tip);
    root.replaceChildren(this.box);

    /** @type {HTMLElement[]} newest first */
    this.tickerItems = [];
    this.pendingTick = -1;
    this.lastTick = -Infinity;
    this.lastLegend = -Infinity;
    this.lastCounts = -Infinity;
    this.legendStale = true;
    this.countsStale = true;
    this.now = 0;
  }

  /**
   * Shows the state at the model's index at once: after mount and every seek.
   * @param {number} index
   */
  sync(index) {
    for (const item of this.tickerItems) item.remove();
    this.tickerItems = [];
    for (let i = Math.max(0, index - TICKER_ROWS); i < index; i++) this.pushTick(i, false);
    this.pendingTick = -1;
    this.legendStale = true;
    this.countsStale = true;
    this.renderLegend(false);
    this.renderCounts();
  }

  /** @param {number} index */
  commit(index) {
    this.pendingTick = index;
    this.legendStale = true;
    this.countsStale = true;
  }

  /** @param {number} now real seconds */
  frame(now) {
    this.now = now;
    if (this.pendingTick >= 0 && now - this.lastTick >= TICKER_EVERY) {
      this.pushTick(this.pendingTick, true);
      this.pendingTick = -1;
      this.lastTick = now;
    }
    if (this.legendStale && now - this.lastLegend >= LEGEND_EVERY) {
      this.renderLegend(true);
      this.lastLegend = now;
    }
    if (this.countsStale && now - this.lastCounts >= COUNTS_EVERY) {
      this.renderCounts();
      this.lastCounts = now;
    }
  }

  renderCounts() {
    const m = this.model;
    this.stars.textContent = number.format(m.aliveCount);
    this.starsUnit.textContent = m.aliveCount === 1 ? ' star' : ' stars';
    this.lit.textContent = number.format(m.litCount);
    this.litUnit.textContent = m.litCount === 1 ? ' constellation lit' : ' constellations lit';
    this.people.textContent = number.format(m.people);
    this.peopleUnit.textContent = m.people === 1 ? ' person so far' : ' people so far';
    for (const [r, { count }] of this.realmCounts.entries()) count.textContent = number.format(m.realmAlive[r] ?? 0);
    this.crossingCount.textContent = number.format(m.crossings);
    this.countsStale = false;
  }

  /**
   * @param {number} index
   * @param {boolean} animate
   */
  pushTick(index, animate) {
    const commit = this.history.commits[index];
    const author = this.history.authors[commit.author];
    const item = el('li', 'sky-tick');
    const who = el('span', 'sky-tick-who', author.name);
    who.style.color = this.colors[commit.author];
    if (this.combined) {
      const realm = commit.repo ?? 0;
      const tag = el('span', 'sky-tick-repo', this.history.repos?.[realm]?.name ?? '');
      tag.style.setProperty('--tint', `var(--realm-${realm % 4})`);
      if (this.model.commitCrossing[index]) {
        tag.classList.add('is-crossing');
        tag.title = 'crossed over from the other repository';
      }
      item.append(tag);
    }
    item.append(who, el('span', 'sky-tick-subject', tickerSubject(commit.subject, commit.pr)));
    if (commit.pr !== null) item.append(el('span', 'sky-tick-pr', `#${commit.pr}`));
    item.title = commit.subject;
    if (animate) {
      item.style.transform = `translateY(${TICKER_ROWS * 100}%)`;
      item.style.opacity = '0';
    }
    this.ticker.append(item);
    this.tickerItems.unshift(item);
    const leaving = this.tickerItems.splice(TICKER_ROWS);
    if (animate) void item.offsetWidth;
    this.tickerItems.forEach((row, slot) => {
      row.style.transform = `translateY(${(TICKER_ROWS - 1 - slot) * 100}%)`;
      row.style.opacity = String(TICKER_FADE[slot]);
    });
    for (const row of leaving) {
      row.style.transform = 'translateY(-100%)';
      row.style.opacity = '0';
      setTimeout(() => row.remove(), animate ? 500 : 0);
    }
  }

  /** @param {boolean} animate */
  renderLegend(animate) {
    const m = this.model;
    const ranked = [];
    for (let a = 0; a < m.authorCommits.length; a++) if (m.authorCommits[a] > 0) ranked.push(a);
    ranked.sort((a, b) => m.authorCommits[b] - m.authorCommits[a] || m.authorFirst[a] - m.authorFirst[b]);
    const visible = new Set(ranked.slice(0, LEGEND_SIZE));
    for (const [a, entry] of this.legendRows) {
      if (!visible.has(a)) {
        entry.row.classList.add('is-gone');
        entry.row.setAttribute('aria-hidden', 'true');
        entry.rank = -1;
      }
    }
    ranked.slice(0, LEGEND_SIZE).forEach((a, rank) => {
      let entry = this.legendRows.get(a);
      if (!entry) {
        const row = el('li', 'sky-person');
        const dot = el('span', 'sky-person-dot');
        dot.style.setProperty('--c', this.colors[a]);
        const count = el('span', 'sky-person-count');
        row.append(dot, el('span', 'sky-person-name', this.history.authors[a].name), count);
        place(row, rank);
        if (animate) row.classList.add('is-new');
        this.legendList.append(row);
        entry = { row, count, rank };
        this.legendRows.set(a, entry);
        if (animate) requestAnimationFrame(() => row.classList.remove('is-new'));
      }
      entry.row.classList.remove('is-gone');
      entry.row.removeAttribute('aria-hidden');
      entry.rank = rank;
      place(entry.row, rank);
      entry.count.textContent = number.format(m.authorCommits[a]);
    });
    if (!animate) {
      for (const [a, entry] of this.legendRows) {
        if (entry.rank < 0) {
          entry.row.remove();
          this.legendRows.delete(a);
        }
      }
    }
    this.legendList.style.setProperty('--rows', String(Math.min(LEGEND_SIZE, ranked.length)));
    const rest = ranked.length - LEGEND_SIZE;
    this.more.textContent = rest > 0 ? `and ${number.format(rest)} more` : '';
    this.legend.classList.toggle('is-empty', ranked.length === 0);
    this.legendStale = false;
  }

  /**
   * @param {number} file
   * @param {number} x  CSS px, viewport
   * @param {number} y
   */
  showStar(file, x, y) {
    const m = this.model;
    const node = this.history.files[file];
    const path = el('div', 'sky-tip-path');
    const slash = node.path.lastIndexOf('/');
    if (slash >= 0) path.append(el('span', 'sky-tip-dir', node.path.slice(0, slash + 1)));
    path.append(el('span', 'sky-tip-base', node.path.slice(slash + 1)));
    const facts = el('div', 'sky-tip-facts');
    if (m.bornAt[file] >= 0) facts.append(el('span', '', `born ${formatDay(m.bornAt[file])}`));
    const churn = m.churn(file);
    facts.append(el('span', '', `${number.format(churn)} ${churn === 1 ? 'line' : 'lines'} churned`));
    facts.append(el('span', '', `${number.format(m.touches[file])} ${m.touches[file] === 1 ? 'touch' : 'touches'}`));
    const parts = [path, facts];
    const last = m.lastAuthor[file];
    if (last >= 0) {
      const who = el('div', 'sky-tip-who', 'last by ');
      const name = el('span', 'sky-tip-name', this.history.authors[last].name);
      name.style.color = this.colors[last];
      who.append(name);
      if (m.lastAt[file] >= 0) who.append(el('span', 'sky-tip-when', ` · ${formatDay(m.lastAt[file])}`));
      parts.push(who);
    }
    this.placeTip(parts, x, y);
  }

  /**
   * @param {import('../core/sky-map.js').Constellation} c
   * @param {number} shownNow
   * @param {number} x
   * @param {number} y
   */
  showConstellation(c, shownNow, x, y) {
    const name = el('div', 'sky-tip-title', c.key);
    const facts = el('div', 'sky-tip-facts');
    facts.append(el('span', '', `${number.format(shownNow)} ${shownNow === 1 ? 'star' : 'stars'} now`), el('span', '', `${number.format(c.files)} ever`));
    this.placeTip([name, facts], x, y);
  }

  /**
   * @param {HTMLElement[]} parts
   * @param {number} x
   * @param {number} y
   */
  placeTip(parts, x, y) {
    this.tip.replaceChildren(...parts);
    this.tip.hidden = false;
    const width = this.tip.offsetWidth;
    const height = this.tip.offsetHeight;
    const left = x + 16 + width > innerWidth - 8 ? x - 16 - width : x + 16;
    const top = Math.max(8, Math.min(innerHeight - height - 8, y - height / 2));
    this.tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  hideTip() {
    this.tip.hidden = true;
  }

  /** How far down from the top of the viewport the overlay's title, ticker and legend reach, in CSS px. */
  reserveTop() {
    let bottom = 0;
    for (const node of [this.box.querySelector('.sky-title'), this.ticker, this.legend]) {
      if (!(node instanceof HTMLElement) || node.offsetParent === null) continue;
      bottom = Math.max(bottom, node.getBoundingClientRect().bottom);
    }
    return Math.ceil(bottom + 10);
  }

  destroy() {
    this.box.remove();
  }
}
