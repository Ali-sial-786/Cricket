// Fields and the captain (src/game/fields.js), and the men walking to them (src/game/fielding.js setField).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLACES, FIELDS, YOUR_FIELDS, MAX_OUT, MAX_OUT_POWERPLAY, RING_R, isOut, powerplayOvers, inPowerplay, fieldAt, assign, scoringAreas, Captain } from '../src/game/fields.js';
import { Fielding } from '../src/game/fielding.js';
import { Innings } from '../src/game/scoring.js';
import { CONFIG } from '../src/config.js';
import { groundDistance } from '../src/physics/pitch.js';
import { makeRng } from '../src/physics/math.js';

const WAYS = [];
for (const key of Object.keys(FIELDS)) for (const spinner of [false, true]) for (const powerplay of [false, true]) for (const you of [false, true]) WAYS.push({ key, spinner, powerplay, you });
const tag = (w) => `${w.key}${w.spinner ? ' spin' : ''}${w.powerplay ? ' powerplay' : ''}${w.you ? ' you bowl' : ''}`;

test('every field, every way: nine men in nine different places inside the rope, nobody on top of another', () => {
  for (const w of WAYS) {
    const men = fieldAt(w.key, w);
    assert.equal(men.length, 9, tag(w));
    assert.equal(new Set(men.map((m) => m.name)).size, 9, `${tag(w)}: ${men.map((m) => m.name)}`);
    for (const m of men) {
      assert.ok(groundDistance(m.x, m.z) < CONFIG.field.boundaryRadius - 1.5, `${tag(w)}: ${m.name} at the rope`);
      for (const o of men) if (o !== m) assert.ok(Math.hypot(o.x - m.x, o.z - m.z) > 1.7, `${tag(w)}: ${m.name} and ${o.name} on top of each other`);
    }
  }
});

test('the circle: never more than five men out, in the powerplay never more than two', () => {
  for (const w of WAYS) {
    const men = fieldAt(w.key, w), out = men.filter((m) => m.out).length;
    assert.ok(out <= (w.powerplay ? MAX_OUT_POWERPLAY : MAX_OUT), `${tag(w)}: ${out} out`);
    for (const m of men) assert.equal(m.out, isOut(m.x, m.z), `${tag(w)}: ${m.name}`);
  }
  assert.equal(MAX_OUT, 5); assert.equal(MAX_OUT_POWERPLAY, 2);
  // thirty yards from either middle stump, straight lines between
  assert.ok(!isOut(RING_R - 0.1, 0) && isOut(RING_R + 0.1, 0) && isOut(RING_R + 0.1, -10) && !isOut(0, -20.12 - RING_R + 0.1) && isOut(0, -20.12 - RING_R - 0.1) && isOut(0, RING_R + 0.1));
});

test('the standard field is the one the game has always had (a computer bowler; you and a quick: a man back at deep midwicket)', () => {
  const at = Object.fromEntries(fieldAt('standard').map((m) => [m.name, [m.x, m.z]])), k = CONFIG.keeper.standBack;
  assert.deepEqual(at, { slip: [1.5, k + 1.1], point: [22, -1.5], cover: [19, -15], 'mid-off': [9, -29], 'mid-on': [-9, -29], midwicket: [-23, -13], 'square leg': [-25, -1], 'fine leg': [-30, 38], 'third man': [30, 38] });
  const you = fieldAt('standard', { you: true }).map((m) => m.name);
  assert.ok(you.includes('deep midwicket') && !you.includes('square leg'));
  assert.ok(fieldAt('standard', { you: true, spinner: true }).some((m) => m.name === 'square leg'));
});

test('to a spinner the slips stand up with the keeper', () => {
  for (const key of ['standard', 'attack', 'spin']) {
    const a = fieldAt(key).find((m) => m.name === 'slip'), b = fieldAt(key, { spinner: true }).find((m) => m.name === 'slip');
    assert.ok(a.z > 5 && b.z < 3 && b.x > 0.6 && a.cordon && b.cordon && b.close, key);
  }
});

test('the powerplay: a third of the overs or so, by the balls bowled; none in a single over', () => {
  assert.deepEqual([1, 2, 5, 10, 20].map(powerplayOvers), [0, 1, 2, 3, 6]);
  const inn = new Innings({ balls: 30, wickets: 5, batting: 'player' });
  assert.ok(inPowerplay(inn));
  for (let i = 0; i < 11; i++) inn.record({ runs: 1 });
  assert.ok(inPowerplay(inn), 'the twelfth ball is still in it');
  inn.record({ runs: 1 });
  assert.ok(!inPowerplay(inn));
  assert.ok(!inPowerplay(null) && !inPowerplay(new Innings({ balls: 6, wickets: 5, batting: 'ai' })));
});

test('who goes where: nobody crosses half the ground when somebody nearer could go', () => {
  for (const a of Object.keys(FIELDS)) for (const b of Object.keys(FIELDS)) {
    const from = fieldAt(a), to = fieldAt(b), at = assign(from, to);
    assert.equal(new Set(at).size, 9, `${a} to ${b}`);
    const sum = (idx) => from.reduce((t, f, i) => t + (f.x - to[idx[i]].x) ** 2 + (f.z - to[idx[i]].z) ** 2, 0);
    // (no two of them would do better by changing places)
    for (let i = 0; i < 9; i++) for (let j = i + 1; j < 9; j++) { const c = at.slice(); c[i] = at[j]; c[j] = at[i]; assert.ok(sum(c) >= sum(at) - 1e-6, `${a} to ${b}: ${from[i].name}, ${from[j].name}`); }
    if (a === b) assert.equal(sum(at), 0);
    const longest = Math.max(...from.map((f, i) => Math.hypot(f.x - to[at[i]].x, f.z - to[at[i]].z)));
    assert.ok(longest < 75, `${a} to ${b}: a walk of ${longest.toFixed(0)} m`);
  }
});

test('the men walk to a new field between balls and stand there; before the first ball they are simply there', () => {
  const F = new Fielding({ rng: makeRng(3), bowlerFields: true });
  F.setField('attack', { powerplay: true });
  const names = (o) => o.fielders.filter((f) => !f.keeper && !f.bowler).map((f) => f.name).sort();
  assert.deepEqual(names(F), fieldAt('attack', { powerplay: true }).map((m) => m.name).sort());
  assert.ok(F.settled() && F.fielders.every((f) => f.pos.distanceTo(f.home) < 1e-9), 'stood there');
  F.walkIn(); F.onRelease(); F.newBall(); F.dead = true;
  const was = F.fielders.map((f) => ({ x: f.pos.x, z: f.pos.z }));
  assert.ok(F.setField('spread', { powerplay: false }));
  assert.deepEqual(names(F), fieldAt('spread').map((m) => m.name).sort());
  F.fielders.forEach((f, i) => assert.ok(Math.hypot(f.pos.x - was[i].x, f.pos.z - was[i].z) < 1e-9, `${f.name} did not jump`));
  let t = 0, dt = 1 / 72, far = 0;
  for (; t < 30 && !F.settled(); t += dt) { const p = F.fielders.map((f) => ({ x: f.pos.x, z: f.pos.z })); F.update(dt, t); F.fielders.forEach((f, i) => { far = Math.max(far, Math.hypot(f.pos.x - p[i].x, f.pos.z - p[i].z) / dt); }); }
  assert.ok(F.settled(), 'all there');
  assert.ok(t < 14, `it took them ${t.toFixed(1)} s`);
  assert.ok(far < CONFIG.field.fielderSpeed + 0.5, `on their feet (${far.toFixed(1)} m/s)`);
  assert.equal(F.setField('spread', { powerplay: false }), false, 'the same again: nobody moves');
});

const after = (plan, o = {}) => { const inn = new Innings({ balls: 30, wickets: 5, target: 60, batting: 'player', ...o }); for (const b of plan) inn.record(b); return inn; };
const ones = (n) => Array.from({ length: n }, () => ({ runs: 1 }));
const QUICK = { spinner: false }, SPIN = { spinner: true };

test('the captain by level: easy never moves the field; medium attacks with the new ball and spreads it at the end', () => {
  const E = new Captain('easy');
  for (const n of [0, 6, 12, 18, 24, 29]) assert.equal(E.decide(after(ones(n)), QUICK), 'standard');
  const M = new Captain('medium');
  assert.equal(M.decide(after([]), QUICK), 'attack');
  assert.equal(M.decide(after(ones(3)), QUICK), 'attack', 'not to and fro in an over');
  assert.equal(M.decide(after(ones(6)), QUICK), 'standard');
  assert.equal(M.decide(after(ones(12), { target: 38 }), QUICK), 'sweepers');
  assert.equal(M.decide(after(ones(18), { target: 38 }), SPIN), 'spin');
  assert.equal(M.decide(after(ones(24), { target: 38 }), QUICK), 'spread');
  assert.ok(/last over/.test(M.why));
  assert.equal(new Captain('medium').decide(after(ones(12), { target: 90 }), QUICK), 'spread', 'they have to hit out');
  assert.equal(new Captain('medium').decide(after(ones(18), { target: 22 }), QUICK), 'standard', 'four wanted: saving the single');
});

test('the captain at a new batter: catching men back in, unless the runs are what matters', () => {
  const M = new Captain('medium'); M.decide(after(ones(12), { target: 36 }), QUICK);
  assert.equal(M.decide(after([...ones(13), { wicket: 'bowled' }], { target: 36 }), QUICK), 'attack');
  const L = new Captain('medium'); L.decide(after(ones(24), { target: 38 }), QUICK);
  assert.equal(L.decide(after([...ones(25), { wicket: 'bowled' }], { target: 38 }), QUICK), 'spread');
});

test('the captain at hard goes by where you score, and moves the field after two fours in an over', () => {
  const at = (a, n) => Array.from({ length: n }, () => ({ a, runs: 4 })), D = Math.PI / 180;
  assert.deepEqual(scoringAreas([{ a: 0, runs: 4 }, { a: 60 * D, runs: 4 }, { a: -90 * D, runs: 2 }]), { off: 0.4, leg: 0.2, straight: 0.4, n: 3 });
  const inn = after(ones(12), { target: 38 });
  assert.equal(new Captain('hard').decide(inn, QUICK, at(70 * D, 6)), 'offside');
  assert.equal(new Captain('hard').decide(inn, QUICK, at(-70 * D, 6)), 'legside');
  assert.equal(new Captain('hard').decide(inn, QUICK, at(5 * D, 6)), 'straight');
  assert.equal(new Captain('hard').decide(inn, QUICK, at(70 * D, 3)), 'sweepers', 'too little to go by');
  assert.equal(new Captain('medium').decide(inn, QUICK, at(70 * D, 6)), 'sweepers', 'medium does not look');
  const H = new Captain('hard'); H.decide(inn, QUICK, []);
  inn.record({ runs: 4, boundary: 4 }); assert.equal(H.decide(inn, QUICK, at(-60 * D, 5)), 'sweepers');
  inn.record({ runs: 4, boundary: 4 }); assert.equal(H.decide(inn, QUICK, at(-60 * D, 6)), 'legside');
  inn.record({ runs: 4, boundary: 4 }); assert.equal(H.decide(inn, QUICK, at(60 * D, 12)), 'legside', 'once an over');
});

test('every place and every field has what the game asks of it', () => {
  for (const [k, F] of Object.entries(FIELDS)) { assert.ok(F.label && F.label.length <= 10, k); for (const n of F.men) assert.ok(PLACES[n], `${k}: ${n}`); }
  for (const k of YOUR_FIELDS) assert.ok(FIELDS[k] && FIELDS[k].tip && FIELDS[k].tip.length <= 26, k);
  assert.equal(YOUR_FIELDS[0], 'standard');
});
