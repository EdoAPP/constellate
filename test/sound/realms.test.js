// @ts-check
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { combineHistories } from '../../web/core/combine.js';
import { describePath } from '../../web/core/history.js';
import { hash32, rng } from '../../web/core/random.js';
import { chartSky } from '../../web/core/sky-map.js';
import { SCALE, TONIC_HZ, TINE_TIMBRES, analyze, crossingChime, crossings, noteOf, pitch, realmVoice, scaleDegrees } from '../../web/sound/music.js';
import { RATE_CAP, Scheduler, VOICE_CAP } from '../../web/sound/scheduler.js';

/** @typedef {import('../../web/core/history.js').RepoHistory} RepoHistory */
/** @typedef {import('../../web/sound/scheduler.js').Slot} Slot */

/**
 * @param {string} name
 * @param {string[]} paths
 * @param {{ at: number, author: string, files: number[], lines?: number }[]} commits
 * @returns {RepoHistory}
 */
function repo(name, paths, commits) {
  const names = [...new Set(commits.map((c) => c.author))];
  return {
    version: 1,
    repo: { name, head: 'h', branch: 'main', generatedAt: 0 },
    authors: names.map((n, id) => ({ id, name: n, commits: 0, lines: 0 })),
    files: paths.map((path, id) => ({ id, path, ...describePath(path) })),
    commits: commits.map((c, i) => ({
      sha: `${name}${i}`.padStart(10, '0').slice(-10),
      at: c.at,
      author: names.indexOf(c.author),
      subject: 's',
      pr: null,
      changes: c.files.map((file) => ({ file, kind: /** @type {'M'} */ ('M'), add: c.lines ?? 5, del: 1 })),
    })),
  };
}

const BACK = ['README.md', ...['api', 'core', 'db', 'jobs', 'auth', 'mail'].flatMap((d) => [0, 1, 2].map((i) => `${d}/f${i}.ts`))];
const FRONT = ['package.json', ...['pages', 'ui', 'hooks', 'store'].flatMap((d) => [0, 1, 2].map((i) => `${d}/f${i}.tsx`))];

function pair() {
  const back = repo('back', BACK, [
    { at: 100, author: 'Ada', files: [1] },
    { at: 300, author: 'Ada', files: [4, 5], lines: 400 },
    { at: 500, author: 'Bo', files: [7] },
    { at: 700, author: 'Ada', files: [10], lines: 2 },
  ]);
  const front = repo('front', FRONT, [
    { at: 200, author: 'Ada', files: [1] },
    { at: 400, author: 'Cy', files: [4, 5, 6], lines: 900 },
    { at: 600, author: 'Bo', files: [7], lines: 1 },
    { at: 800, author: 'Ada', files: [10] },
  ]);
  return combineHistories([back, front]);
}

test('a single-repo sky sounds exactly as it did before realms', () => {
  const history = JSON.parse(readFileSync(new URL('../../web/fixtures/demo.json', import.meta.url), 'utf8'));
  const f = analyze(history, chartSky(history));
  const parts = [];
  for (let i = 0; i < f.count; i++) {
    const n = noteOf(f, i);
    parts.push([n.group, n.degree, n.register, n.pan, n.weight, n.chord, n.duration, n.tones.map((t) => [t.freq, t.timbre.partials, t.timbre.fmRatio, t.timbre.fmIndex, t.gain, t.attack, t.duration, t.cutoff, t.delay, t.glide])]);
  }
  assert.equal(hash32(JSON.stringify(parts)), 981301107, 'every note matches the pre-realm mapping');
  assert.equal(f.realms, 1);
  assert.ok(f.crossFrom.every((x) => x === -1));
});

test('each realm centres its constellations on its own degree, in scale and stable', () => {
  const history = pair();
  const sky = chartSky(history);
  const degrees = scaleDegrees(sky);
  for (const c of sky.constellations) {
    const centre = realmVoice(c.realm).centre;
    assert.ok(degrees[c.id] >= centre && degrees[c.id] < centre + SCALE.length, `${c.key} → ${degrees[c.id]}`);
    if (c.span === 0) assert.equal(degrees[c.id], centre, 'a realm pole sits on its centre');
  }
  assert.equal(realmVoice(0).centre, 0, 'the left realm keeps D');
  const b = pitch(realmVoice(1).centre, 1);
  assert.equal(Math.round(12 * Math.log2(b / TONIC_HZ)) % 12, 9, 'the right realm centres on B, the relative minor');
  const again = scaleDegrees(chartSky(pair()));
  assert.deepEqual([...again], [...degrees]);
  const f = analyze(history, sky);
  for (let i = 0; i < f.count; i++) {
    for (const tone of noteOf(f, i).tones) {
      const semis = 12 * Math.log2(tone.freq / TONIC_HZ);
      assert.ok(SCALE.includes(((Math.round(semis) % 12) + 12) % 12), `commit ${i} at ${tone.freq} Hz is out of the scale`);
    }
  }
});

test('registers and loudness ranks are per realm; the right realm uses its own timbre family', () => {
  const history = pair();
  const f = analyze(history, chartSky(history));
  const byRealm = [0, 1].map((r) => [...f.realm.keys()].filter((i) => f.realm[i] === r));
  for (const members of byRealm) {
    const biggest = members.reduce((a, b) => (f.size[b] > f.size[a] ? b : a));
    const smallest = members.reduce((a, b) => (f.size[b] < f.size[a] ? b : a));
    assert.equal(f.register[biggest], 0);
    assert.equal(f.register[smallest], 2);
    assert.equal(f.weight[biggest], 1);
  }
  const right = noteOf(f, byRealm[1][0]);
  assert.equal(right.realm, 1);
  assert.ok(TINE_TIMBRES.some((t) => t.fmRatio === right.tones[0].timbre.fmRatio && t.partials.length === right.tones[0].timbre.partials.length));
  assert.ok(noteOf(f, byRealm[0][0]).pan < 0 && right.pan > 0, 'left realm left, right realm right');
});

test('a crossing is an author’s commit in a different realm from their previous one', () => {
  const history = pair();
  const marks = crossings(history);
  const described = [...marks].map((from, i) => (from >= 0 ? `${history.authors[history.commits[i].author].name}:${from}→${history.commits[i].repo}` : ''));
  assert.deepEqual(described.filter(Boolean), ['Ada:0→1', 'Ada:1→0', 'Bo:0→1', 'Ada:0→1']);
  const chime = crossingChime(0, 1, -1, 1);
  assert.ok(chime.glide < 1, 'the chime rises');
  assert.deepEqual(chime.sweep, [-1, 1]);
  const single = JSON.parse(readFileSync(new URL('../../web/fixtures/demo.json', import.meta.url), 'utf8'));
  assert.ok(crossings(single).every((x) => x === -1));
});

/**
 * Two realms at 60 fps: `rates[lane]` commits per frame on average.
 * @param {number[]} rates
 * @param {number} seconds
 */
function storm(rates, seconds) {
  const scheduler = new Scheduler({ random: rng(9) });
  const random = rng(4);
  /** @type {Slot[]} */
  const played = [];
  /** @type {Map<number, number>} */
  const laneOf = new Map();
  let index = 0;
  for (let frame = 0; frame < seconds * 60; frame++) {
    const now = frame / 60;
    rates.forEach((rate, lane) => {
      for (let k = Math.floor(rate + random()); k > 0; k--) {
        const chord = random() < 0.12;
        laneOf.set(index, lane);
        scheduler.offer({ index: index++, weight: random(), group: lane * 20 + Math.floor(random() * 12), voices: chord ? 4 : 1, duration: chord ? 8 : 3 + 2 * random(), lane });
      }
    });
    scheduler.step(now);
    played.push(...scheduler.due(now, 0.1));
    if (frame % 300 === 0) scheduler.reserve(Math.ceil(now / 0.18) * 0.18, 1, 3, { counted: true });
  }
  played.push(...scheduler.due(1e9, 0));
  return played.map((slot) => ({ slot, lane: laneOf.get(slot.index) ?? -1 }));
}

test('a two-realm storm keeps the voice and note-on caps', () => {
  const played = storm([30, 12], 30);
  let maxVoices = 0;
  for (let t = 0; t < 32; t += 0.005) maxVoices = Math.max(maxVoices, played.reduce((n, { slot: s }) => n + (s.at <= t && t < s.until ? s.voices : 0), 0));
  assert.ok(maxVoices <= VOICE_CAP, `voices peaked at ${maxVoices}`);
  const onsets = played.map(({ slot }) => slot.at).sort((a, b) => a - b);
  for (let i = 0, j = 0; i < onsets.length; i++) {
    while (j < onsets.length && onsets[j] < onsets[i] + 1) j++;
    assert.ok(j - i <= RATE_CAP, `${j - i} note-ons within a second of ${onsets[i]}`);
  }
});

test('the quieter realm keeps its voice in a mixed storm, and the busier one still leads', () => {
  const played = storm([20, 1.5], 30).filter((s) => s.lane >= 0);
  const quiet = played.filter((s) => s.lane === 1);
  const share = quiet.length / played.length;
  assert.ok(share > 0.2 && share < 0.5, `quiet realm share ${share.toFixed(2)} (it brought 7% of the commits)`);
  for (let t = 1; t < 29; t += 2) {
    assert.ok(quiet.some(({ slot }) => slot.at >= t && slot.at < t + 2), `the quiet realm is silent between ${t} and ${t + 2} s`);
  }
});
