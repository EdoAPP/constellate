// @ts-check
// Pure text formatting for the timeline. Dates are UTC so a commit lands on the same day for everyone.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT_MONTHS = MONTHS.map((name) => name.slice(0, 3));
const integers = new Intl.NumberFormat('en-US');

/** @param {number} n */
export function formatInt(n) {
  return integers.format(Math.round(n));
}

/**
 * @param {number} n
 * @param {string} noun
 * @param {string} [plural]
 */
export function formatCount(n, noun, plural = `${noun}s`) {
  return `${formatInt(n)} ${n === 1 ? noun : plural}`;
}

/** @param {number} unix */
function parts(unix) {
  const date = new Date(unix * 1000);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth(), day: date.getUTCDate() };
}

/** "14 March 2025" @param {number} unix */
export function formatLongDate(unix) {
  const { year, month, day } = parts(unix);
  return `${day} ${MONTHS[month]} ${year}`;
}

/** "3 Mar 2025" @param {number} unix */
export function formatShortDate(unix) {
  const { year, month, day } = parts(unix);
  return `${day} ${SHORT_MONTHS[month]} ${year}`;
}

/** "June 2024" @param {number} unix */
export function formatMonthYear(unix) {
  const { year, month } = parts(unix);
  return `${MONTHS[month]} ${year}`;
}

/** "2025-03-14" @param {number} unix */
export function formatIsoDate(unix) {
  const { year, month, day } = parts(unix);
  return `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** "June 2024 – November 2026", or a single month when both ends fall in it. @param {number} start @param {number} end */
export function formatRange(start, end) {
  const from = formatMonthYear(start);
  const to = formatMonthYear(end);
  return from === to ? from : `${from} – ${to}`;
}

/** "5,222 commits · 33 people · 8,450 files" @param {import('../core/history.js').RepoHistory} history */
export function formatStats(history) {
  return [
    formatCount(history.commits.length, 'commit'),
    formatCount(history.authors.length, 'person', 'people'),
    formatCount(history.files.length, 'file'),
  ].join(' · ');
}

/** "commit 1,204 of 5,222" @param {number} index @param {number} total */
export function formatCounter(index, total) {
  return `commit ${formatInt(index)} of ${formatInt(total)}`;
}

/**
 * The tooltip's two halves: "Week of 3 Mar 2025 · 41 commits", and on a combined sky "(fms 30 · fms-frontend 11)",
 * leaving out repositories with none. The second is "" when there is nothing to split.
 * @param {number} weekStart
 * @param {number} commits
 * @param {{ name: string, count: number }[]} [breakdown]
 */
export function formatWeekParts(weekStart, commits, breakdown) {
  const parts = (breakdown ?? []).filter((part) => part.count > 0).map((part) => `${part.name} ${formatInt(part.count)}`);
  return { main: `Week of ${formatShortDate(weekStart)} · ${formatCount(commits, 'commit')}`, split: parts.length ? `(${parts.join(' · ')})` : '' };
}

/** "Week of 3 Mar 2025 · 41 commits (fms 30 · fms-frontend 11)" @param {number} weekStart @param {number} commits @param {{ name: string, count: number }[]} [breakdown] */
export function formatWeek(weekStart, commits, breakdown) {
  const { main, split } = formatWeekParts(weekStart, commits, breakdown);
  return split ? `${main} ${split}` : main;
}

/** "0.25×", "1×", "8×" @param {number} multiplier */
export function formatMultiplier(multiplier) {
  const rounded = multiplier >= 10 ? Math.round(multiplier) : Math.round(multiplier * 100) / 100;
  return `${rounded}×`;
}

/** @param {string} repoName @param {number} unix */
export function postcardFilename(repoName, unix) {
  const slug = repoName.trim().replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '') || 'repo';
  return `${slug}-sky-${formatIsoDate(unix)}.png`;
}
