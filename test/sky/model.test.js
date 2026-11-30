// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chartSky } from '../../web/core/sky-map.js';
import { SkyModel } from '../../web/sky/model.js';
import { demoHistory, historyOf, pairHistory } from './fixtures.js';

/** @typedef {import('../../web/core/history.js').RepoHistory} RepoHistory */

/** @param {SkyModel} m */
function snapshot(m) {
  return {
    index: m.index,
    aliveCount: m.aliveCount,
    litCount: m.litCount,
    people: m.people,
    alive: [...m.alive],
    added: [...m.added],
    deleted: [...m.deleted],
    touches: [...m.touches],
    bornAt: [...m.bornAt],
    diedAt: [...m.diedAt],
    lastAt: [...m.lastAt],
    lastAuthor: [...m.lastAuthor],
    movedFrom: [...m.movedFrom],
    constellationAlive: [...m.constellationAlive],
    authorCommits: [...m.authorCommits],
    authorLines: [...m.authorLines],
    authorFirst: [...m.authorFirst],
    authorTouches: [...m.authorTouches],
    authorFavorite: [...m.authorFavorite],
    crossings: m.crossings,
    realmAlive: [...m.realmAlive],
    authorRealmTouches: [...m.authorRealmTouches],
    authorHomeRealm: [...m.authorHomeRealm],
    authorRealmFavorite: [...m.authorRealmFavorite],
  };
}

/**
 * A plain re-statement of the rules, straight from the history objects.
 * @param {RepoHistory} history
 * @param {number} n
 */
function reference(history, n) {
  const sky = chartSky(history);
  const alive = new Set();
  const bornAt = new Map();
  const diedAt = new Map();
  const added = new Map();
  const deleted = new Map();
  const add = (/** @type {Map<number, number>} */ map, /** @type {number} */ k, /** @type {number} */ v) => map.set(k, (map.get(k) ?? 0) + v);
  const born = (/** @type {number} */ f, /** @type {number} */ at) => {
    alive.add(f);
    if (!bornAt.has(f)) bornAt.set(f, at);
  };
  for (const commit of history.commits.slice(0, n)) {
    for (const ch of commit.changes) {
      if (ch.kind === 'R' && ch.from !== undefined && ch.from !== ch.file) {
        add(added, ch.file, added.get(ch.from) ?? 0);
        add(deleted, ch.file, deleted.get(ch.from) ?? 0);
        alive.delete(ch.from);
        born(ch.file, commit.at);
      } else if (ch.kind === 'D') {
        alive.delete(ch.file);
        if (bornAt.has(ch.file)) diedAt.set(ch.file, commit.at);
      } else {
        born(ch.file, commit.at);
      }
      add(added, ch.file, ch.add);
      add(deleted, ch.file, ch.del);
    }
  }
  const lit = new Set([...alive].map((f) => sky.constellationOfFile[f]));
  return { alive, bornAt, diedAt, added, deleted, lit: lit.size, people: new Set(history.commits.slice(0, n).map((c) => c.author)).size };
}

for (const [name, make] of /** @type {const} */ ([['demo', demoHistory], ['pair', pairHistory]])) {
  test(`${name}: rebuilding at index n equals replaying commits 0..n one at a time`, () => {
    const history = make();
    const sky = chartSky(history);
    const replay = new SkyModel(history, sky);
    const rebuilt = new SkyModel(history, sky);
    const last = history.commits.length;
    const checkpoints = new Set([0, 1, 17, 250, 451, 700, Math.floor(last / 2) + 3, last]);
    for (let n = 0; n <= last; n++) {
      if (checkpoints.has(n)) {
        rebuilt.rebuild(last);
        rebuilt.rebuild(n);
        assert.deepEqual(snapshot(rebuilt), snapshot(replay), `state at ${n}`);
      }
      replay.step();
    }
  });
}

test('a combined sky counts stars per realm and the commits that cross between realms, as sound counts them', () => {
  const history = pairHistory();
  const sky = chartSky(history);
  const model = new SkyModel(history, sky);
  for (const n of [0, 200, 900, history.commits.length]) {
    model.rebuild(n);
    const expected = reference(history, n);
    const perRealm = sky.realms.map((r) => [...expected.alive].filter((f) => history.files[f].repo === r.id).length);
    assert.deepEqual([...model.realmAlive], perRealm, `stars per realm at ${n}`);
    /** @type {Map<number, number>} */
    const last = new Map();
    let crossings = 0;
    for (const [i, c] of history.commits.slice(0, n).entries()) {
      const before = last.get(c.author);
      const crossed = before !== undefined && before !== c.repo;
      if (crossed) crossings++;
      assert.equal(model.commitFrom[i], crossed ? before : -1, `commit ${i} came from`);
      last.set(c.author, /** @type {number} */ (c.repo));
    }
    assert.equal(model.crossings, crossings, `crossings at ${n}`);
  }
  assert.ok(model.crossings > 0);
  for (let a = 0; a < history.authors.length; a++) {
    if (model.authorCommits[a] === 0) continue;
    const home = model.authorHomeRealm[a];
    const favourite = model.authorRealmFavorite[a * sky.realms.length + home];
    assert.equal(sky.constellations[favourite].realm, home, 'an author\'s favourite constellation lies in their home realm');
  }
});

test('the replayed state matches the rules of the contract', () => {
  const history = demoHistory();
  const model = new SkyModel(history, chartSky(history));
  for (const n of [0, 5, 300, history.commits.length]) {
    model.rebuild(n);
    const expected = reference(history, n);
    const alive = history.files.filter((f) => model.alive[f.id]).map((f) => f.id);
    assert.deepEqual(alive, [...expected.alive].sort((a, b) => a - b), `alive at ${n}`);
    assert.equal(model.aliveCount, expected.alive.size);
    assert.equal(model.litCount, expected.lit);
    assert.equal(model.people, expected.people);
    for (const f of history.files) {
      assert.equal(model.bornAt[f.id], expected.bornAt.get(f.id) ?? -1);
      assert.equal(model.diedAt[f.id], expected.diedAt.get(f.id) ?? -1);
      assert.equal(model.churn(f.id), (expected.added.get(f.id) ?? 0) + (expected.deleted.get(f.id) ?? 0));
    }
  }
});

test('births, modifications, renames and deletions', () => {
  const history = historyOf(
    ['a/x.ts', 'a/y.ts', 'b/z.ts'],
    [
      [['A', 'a/x.ts', 10, 0], ['A', 'a/y.ts', 5, 0]],
      [['M', 'a/x.ts', 3, 2]],
      [['R', 'b/z.ts', 1, 1, 'a/x.ts']],
      [['D', 'a/y.ts', 0, 5]],
    ],
  );
  const model = new SkyModel(history, chartSky(history));
  model.rebuild(4);
  assert.deepEqual([...model.alive], [0, 0, 1]);
  assert.equal(model.churn(2), 17, 'a rename carries the churn of its old path');
  assert.equal(model.movedFrom[2], 0);
  assert.equal(model.diedAt[1], history.commits[3].at);
  assert.equal(model.diedAt[0], -1, 'a rename is not a death');
  assert.equal(model.aliveCount, 1);
  assert.equal(model.litCount, 1);
  assert.equal(model.people, 2);
  assert.deepEqual([...model.authorCommits], [2, 2]);
  assert.equal(model.lastAuthor[2], 0);
});
