// What the charts of a game are drawn from (src/game/matchCharts.js): it adds up to the score, whatever was bowled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { noteBall, noteShot, progress, lots, ticks, partOf, PARTS, areas, pitched, LENGTHS, lengthOf, cameOf, timing, adviceOf, STEP, HALF, FULL } from '../src/game/matchCharts.js';
import { Innings, shotAngle, wagonShots } from '../src/game/scoring.js';
import { packInnings, unpackInnings } from '../src/game/matchSave.js';
import { lengthName } from '../src/physics/pitch.js';
import { FIX } from '../src/game/timing.js';
import { shotWhere } from '../src/game/batting.js';
import { makeRng } from '../src/physics/math.js';

const KINDS = [{ runs: 1, dir: 0.4 }, { runs: 4, boundary: 4, dir: -1.2 }, {}, {}, { runs: 2, dir: 2 }, { runs: 6, boundary: 6, dir: 0.01 }, { wide: true }, { noBall: true, runs: 1, dir: -2 }, { runs: 1, byes: true }, { wicket: 'bowled' }, { wide: true, runs: 1, wicket: 'run out' }];
const played = (seed, balls = 36, over = {}) => { const inn = new Innings({ balls, wickets: 10, ...over }), rng = makeRng(seed); while (!inn.complete) inn.record({ ...KINDS[Math.floor(rng() * KINDS.length)] }); return inn; };

test('the score as it went, by the ball and by the over: both end where the innings did', () => {
  for (let seed = 1; seed < 60; seed++) {
    const inn = played(seed, seed % 3 ? 36 : 6, seed % 4 ? {} : { target: 25 }), P = progress(inn.log), L = P[P.length - 1];
    assert.equal(L.r, inn.runs, `seed ${seed}: the runs`); assert.equal(L.w, inn.wickets); assert.equal(P.reduce((n, p) => n + p.out, 0), inn.wickets);
    assert.ok(L.b === inn.legal || (L.b === inn.legal + 1 && (inn.log.at(-1).wide || inn.log.at(-1).noBall)), 'a point a ball bowled');
    P.forEach((p, i) => { assert.equal(p.b, i); if (i) assert.ok(p.r >= P[i - 1].r && p.w >= P[i - 1].w); });
    for (const per of [6, 1]) {
      const O = lots(inn.log, per);
      assert.equal(O.reduce((n, o) => n + o.runs, 0), inn.runs); assert.equal(O.reduce((n, o) => n + o.out, 0), inn.wickets); assert.equal(O.reduce((n, o) => n + o.syms.length, 0), inn.log.length);
      if (per === 6) inn.log.forEach((o) => assert.ok(O[o.over].syms.length > 0));
      // the two charts stand over one another: an over's runs are what the line goes up by across it
      O.forEach((o, i) => { const a = P[Math.min(P.length - 1, i * per)], b = P[Math.min(P.length - 1, (i + 1) * per)]; assert.equal(b.r - a.r, o.runs, `seed ${seed}, lot ${i} of ${per}`); });
    }
  }
  assert.deepEqual(progress([]), [{ b: 0, r: 0, w: 0, out: 0 }]); assert.deepEqual(lots([]), []);
});

test('the scale of an axis: round steps, not too many, and the top above the highest', () => {
  for (let m = 0; m < 400; m++) { const { step, top } = ticks(m, 4); assert.ok(top >= m && top > 0 && top / step <= 4 && top % step === 0, `${m}: ${step}, ${top}`); assert.match(String(step), /^[125]0*$/); }
  assert.deepEqual(ticks(17), { step: 5, top: 20 }); assert.deepEqual(ticks(124), { step: 50, top: 150 });
});

test('the ground in eight, by the names the shot card gives them', () => {
  const at = (deg) => PARTS[partOf(deg * Math.PI / 180)];
  assert.equal(at(0), 'straight'); assert.equal(at(45), 'cover'); assert.equal(at(90), 'point'); assert.equal(at(135), 'third man'); assert.equal(at(180), 'behind'); assert.equal(at(-180), 'behind');
  assert.equal(at(-135), 'fine leg'); assert.equal(at(-90), 'square leg'); assert.equal(at(-45), 'midwicket');
  // (shotNumbers: "to cover", "to midwicket": the middle of each part is that part there too)
  for (const p of ['cover', 'point', 'square leg', 'midwicket']) { const a = [null, 45, 90, null, null, null, -90, -45][PARTS.indexOf(p)] * Math.PI / 180; assert.ok(shotWhere({ x: Math.sin(a) * 20, y: 0, z: -Math.cos(a) * 20 }).includes(p.replace('straight', '')), p); }
  assert.equal(partOf(shotAngle({ x: -10, z: -10 })), 7, 'to the leg side in front: midwicket');
});

test('where the runs came: all of them that were hit, and the part most came from', () => {
  const inn = played(5, 60), S = wagonShots(inn.log), A = areas(S);
  assert.equal(A.total, S.reduce((n, s) => n + s.runs, 0)); assert.equal(A.parts.reduce((n, p) => n + p.shots, 0), S.length);
  assert.ok(A.parts.every((p) => p.runs <= A.parts[A.best].runs));
  assert.equal(areas([]).best, -1);
});

test('where a ball pitched is noted from its bounce; a full toss from where it was at the crease', () => {
  const b = {}; noteBall(b, { x: 0.1234, z: -6.4321 }, [], 131.6); assert.deepEqual(b, { at: [0.12, 6.43], kmh: 132 });
  const path = [{ x: 0.4, y: 2, z: -18 }, { x: 0.2, y: 1, z: -4 }, { x: 0.1, y: 0.8, z: -1.1 }, { x: 0, y: 0.7, z: 0.4 }];
  const f = {}; noteBall(f, null, path, 0); assert.deepEqual(f, { at: [0.1, FULL] }, 'at the crease');
  const h = {}; noteBall(h, null, path.slice(0, 2), 0); assert.deepEqual(h.at, [0.2, FULL], 'hit before it got there');
  const s = {}; noteBall(s, { x: 0.03, z: 0.8 }, path, 90); assert.deepEqual(s.at, [0.1, FULL], 'it came down behind the stumps');
  const n = {}; noteBall(n, null, null, 0); assert.deepEqual(n, {});
});

test('lengths are the ones the display names, and the balls and their runs add up', () => {
  const said = { 'full toss': 'Full toss', yorker: 'Yorker', full: 'Full', good: 'Good length', 'short of a length': 'Short of a length', short: 'Short' };
  for (let m = -1; m < 14; m += 0.05) assert.equal(LENGTHS[lengthOf(m)].name, said[lengthName(m)], m.toFixed(2));
  const inn = played(8, 60), rng = makeRng(4);
  inn.log.forEach((o, i) => { if (i % 9 !== 8) noteBall(o, rng() < 0.1 ? null : { x: rng() - 0.5, z: -13 * rng() }, [{ x: 0, z: -1 }], 80 + 60 * rng()); });
  const P = pitched(inn.log), had = inn.log.filter((o) => o.at);
  assert.equal(P.balls.length, had.length); assert.equal(P.by.reduce((n, l) => n + l.balls, 0), had.length); assert.equal(P.by.reduce((n, l) => n + l.runs, 0), had.reduce((n, o) => n + o.total, 0));
  assert.equal(P.by.reduce((n, l) => n + l.outs, 0), had.filter((o) => o.wicket && o.wicket !== 'run out').length, 'a run-out is not the length’s');
  assert.equal(P.fastest, Math.max(...had.map((o) => o.kmh)));
  assert.deepEqual([{ wicket: 'lbw' }, { runs: 6, boundary: 6 }, { runs: 4, boundary: 4 }, { runs: 2 }, {}, { wide: true }, { noBall: true, runs: 1 }].map(cameOf), ['wicket', 'six', 'four', 'runs', 'dot', 'extra', 'runs']);
});

test('how they were timed: every one counted once, and one thing to work on', () => {
  const log = [], add = (n, read) => { for (let i = 0; i < n; i++) { const b = {}; noteShot(b, { hit: false, across: 0, along: 0, late: 0, spot: 'middle', ...read }); log.push(b); } };
  add(6, { hit: true, when: 'late', late: 0.052 }); add(3, { hit: true, when: 'time', late: -0.004 }); add(2, { when: 'early', late: -0.4 }); add(1, { when: 'late', late: 0.03 });
  add(4, { hit: true, when: 'push' }); add(2, { when: 'line' }); add(1, { hit: true, when: 'time', late: 0.011, spot: 'edge', across: -0.93, along: 0.02 }); noteShot({}, null); log.push({});
  const T = timing(log), at = (s) => T.cols[HALF + Math.round(s / STEP)];
  assert.equal(T.n, 13); assert.equal(T.on, 4); assert.equal(T.late, 7); assert.equal(T.early, 2); assert.equal(T.pushes, 4); assert.equal(T.met, 14); assert.equal(T.middled, 13); assert.equal(T.dots.length, 14);
  assert.equal(T.cols.reduce((n, c) => n + c.hit + c.missed, 0), T.n); assert.equal(at(0.06).hit, 6); assert.equal(T.cols[0].missed, 2, 'far too early: in the last column'); assert.equal(at(0).hit, 3);
  assert.equal(T.fault, 'late'); assert.ok(adviceOf(T).startsWith('Late on 7 of 13: ') && adviceOf(T).toLowerCase().endsWith(FIX.late.toLowerCase()));
  assert.equal(adviceOf(timing([])), ''); assert.ok(log.every((b) => b.late === undefined || Math.abs(b.late) > 0 || Object.is(b.late, 0)), 'no -0 in what is kept');
  const E = timing(Array.from({ length: 8 }, (_, i) => { const b = {}; noteShot(b, { hit: true, when: 'push', late: 0, spot: i < 4 ? 'edge' : 'middle', across: i < 4 ? 0.9 : 0, along: 0 }); return b; }));
  assert.equal(E.fault, 'outside', 'the inside edge: the bat was outside the line'); assert.match(adviceOf(E), /inside edge: play it closer to your pad/);
  const good = timing(Array.from({ length: 8 }, () => ({ when: 'time', late: 0.004, spot: 'middle', bat: [0, 0] }))); assert.match(adviceOf(good), /^That is batting/);
});

test('kept with the game: the charts are the same after it is written down and read back', () => {
  const inn = played(11, 60), rng = makeRng(6);
  for (const o of inn.log) { noteBall(o, rng() < 0.2 ? null : { x: rng() - 0.5, z: -13 * rng() }, [{ x: 0, z: -1 }], 80 + 60 * rng()); if (rng() < 0.7) noteShot(o, { hit: rng() < 0.7, when: ['early', 'time', 'late', 'push', 'line'][Math.floor(rng() * 5)], late: 0.2 * (rng() - 0.5), spot: ['middle', 'edge', 'high', 'low'][Math.floor(rng() * 4)], across: 2 * (rng() - 0.5), along: 0.4 * (rng() - 0.5) }); }
  const back = unpackInnings(JSON.parse(JSON.stringify(packInnings(inn))));
  for (const f of [progress, lots, pitched, timing]) assert.deepEqual(f(back.log), f(inn.log), f.name);
  const A = areas(wagonShots(back.log)), B = areas(wagonShots(inn.log)); assert.deepEqual(A, B);
});
