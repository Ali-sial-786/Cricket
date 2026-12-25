// Catching practice as a game (game/catchGame.js, and catchPractice.js with your legs in it):
//   - points: what a catch is worth (the run, one hand, full length, the rope), times the streak; the golden ball; three lives, and one back
//   - the runs: further from a set's first ball to its last, never more than you can do; they settle to how quick you are; some to dive for
//   - the stars of a set, and what is kept in this browser
//   - the session: you start where the ball asks it of you, a few steps' room until it is hit; what it says; the card
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { makeRng } from '../src/physics/math.js';
import { groundDistance } from '../src/physics/pitch.js';
import { Legs } from '../src/game/catchMove.js';
import { CatchRun } from '../src/game/catching.js';
import { CatchPractice, DRILLS, LEVELS, SET_BALLS, KIND_NAME, seeded, drillKinds, practiceBall, toRun } from '../src/game/catchPractice.js';
import { CatchScore, WORTH, LIVES, GOLDEN, BACK, STARS, RUN, worth, timesFor, perfect, starsFor, nextStar, lagFor, lagAfter, wantsDive, harder, bests, keepBest } from '../src/game/catchGame.js';
import { runTo } from './catchRunner.js';

const C = CONFIG.catching, U = C.run, W = WORTH, ok = (o = {}) => ({ ok: true, kind: 'deep', ran: 0, ...o }), miss = { ok: false, kind: 'deep', ran: 4 };
const f = (x, n = 1) => (x == null ? '-' : x.toFixed(n));

test('what a catch is worth: more for a long run, one hand, full length, the rope, over the shoulder', () => {
  assert.deepEqual(worth({ ran: 1.4 }), [W.catch, []]);
  assert.equal(worth({ ran: 8 })[0], W.catch + 6 * W.metre);
  assert.equal(worth({ ran: 60 })[0], W.catch + W.most, 'no more than so much for a run');
  const [n, said] = worth({ ran: 8.2, one: true, dive: true, rope: true, over: true });
  assert.equal(n, W.catch + 6 + W.hand + W.dive + W.rope + W.over);
  assert.deepEqual(said, ['8 m run', 'full length', 'one hand', 'on the rope', 'over the shoulder']);
});

test('the streak: x2 from the third in a row, x3 from the sixth, x4 from the tenth; dropped, it starts again; a set\'s last ball is golden', () => {
  const S = new CatchScore({ n: 12 }), got = [];
  for (let i = 0; i < 12; i++) { assert.equal(S.golden, i === 11); const r = S.ball(ok()); got.push(r.times); assert.equal(r.points, W.catch * r.times * (i === 11 ? 2 : 1)); assert.equal(r.up, [1, 4, 8].includes(i), `ball ${i + 1}`); }
  assert.deepEqual(got, [1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4]);
  assert.ok(S.over && S.caught === 12 && S.bestRun === 12);
  assert.deepEqual([1, 2, 3, 5, 6, 9, 10, 40].map(timesFor), [1, 1, 2, 2, 3, 3, 4, 4]);
  const D = new CatchScore({ n: 10 });
  for (const b of [ok(), ok(), ok(), miss, ok()]) D.ball(b);
  assert.deepEqual(D.log.map((l) => l.points), [10, 10, 20, 0, 10]);
  assert.ok(D.streak === 1 && D.bestRun === 3 && !D.over);
});

test('three lives: over with the third one put down; every fifth ball golden; ten in a row and one comes back, never more than three', () => {
  const S = new CatchScore({ lives: LIVES }), gold = [];
  S.ball(miss);
  assert.ok(S.left === 2 && !S.over);
  for (let i = 0; i < 25; i++) { if (S.golden) gold.push(S.balls + 1); const r = S.ball(ok()); assert.equal(r.gained, i === BACK - 1, `ball ${i + 2}`); }
  assert.equal(S.left, LIVES);
  assert.deepEqual(gold, [5, 10, 15, 20, 25].filter((x) => x % GOLDEN === 0));
  for (let i = 0; i < LIVES; i++) { assert.ok(!S.over); S.ball(miss); }
  assert.ok(S.over && S.left === 0);
});

test('the stars: against every ball of it caught standing up in two hands; how much more for the next', () => {
  const balls = Array.from({ length: 10 }, () => ({ spec: { gap: 8 } })), P = perfect(balls);
  // ten in a row at 16: x1 x1 x2 x2 x2 x3 x3 x3 x3 x4, the last one golden
  assert.equal(P, 16 * (1 + 1 + 2 * 3 + 3 * 4 + 4 * 2));
  for (const [n, at] of STARS.set.entries()) {
    const S = { lives: 0, points: Math.ceil(at * P) }, below = { lives: 0, points: Math.ceil(at * P) - 1 };
    assert.equal(starsFor(S, balls), n + 1);
    assert.equal(starsFor(below, balls), n);
    assert.equal(nextStar(below, balls), 1, 'one point short');
  }
  assert.equal(nextStar({ lives: 0, points: P }, balls), 0);
  assert.equal(starsFor({ lives: 3, caught: STARS.lives[1] }, []), 2);
  assert.equal(nextStar({ lives: 3, caught: STARS.lives[1] }, []), STARS.lives[2] - STARS.lives[1]);
});

// A set (or Three lives) as somebody plays it: look: s (real) before he is off. -> { balls, got, meant (for a dive), made, other (dives nobody meant), lag }
function play(drill, level, seed, look, n = SET_BALLS) {
  const rng = makeRng(seed * 31), where = seeded(seed + 77), br = seeded(seed), endless = n > SET_BALLS, kinds = drillKinds(drill, n, br), out = { balls: [], got: 0, meant: 0, made: 0, other: 0, lag: lagFor(level) };
  kinds.forEach((kind, i) => {
    const u = endless ? harder(i) : i / (n - 1), b = toRun(practiceBall(br, kind, level, 1.62, C, null, wantsDive(kind, u, level, br)), where, level, u, out.lag, i ? { ok: out.balls[i - 1].got } : null), s = b.spec;
    const r = s.gap > 0 ? runTo(s, level, rng, { look: Math.max(0.2, look + (rng() - 0.5) * 0.3), dives: true }) : { off: C.standOff, there: 0, dived: null };
    b.got = r.dived != null ? r.left < 0.85 : r.off < 1.05;       // (an arm's length)
    if (i && !out.balls[i - 1].got) assert.ok(!s.dive, 'put one down, and the next is not one to dive for');
    out.balls.push(b); if (b.got) out.got++;
    if (s.dive) { out.meant++; if (r.dived != null && b.got) out.made++; } else if (r.dived != null) out.other++;
    if (r.dived == null) out.lag = lagAfter(out.lag, s, r.there, r.off, level);
  });
  return out;
}

test('every ball a run you can make, from somewhere you can stand: further from the first to the last, some to go full length for', () => {
  const least = { easy: 0.95, medium: 0.93, hard: 0.8 }, R = CONFIG.field.boundaryRadius - C.ropeIn;
  for (const level of Object.keys(LEVELS)) {
    let n = 0, got = 0, meant = 0, made = 0, other = 0;
    const first = [], last = [], mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    for (const drill of ['mixed', 'deep', 'steepler', 'rope', 'ring']) for (const seed of [1, 2, 3]) {
      const P = play(drill, level, seed, U.look[level]);
      n += P.balls.length; got += P.got; meant += P.meant; made += P.made; other += P.other;
      for (const [i, b] of P.balls.entries()) {
        const s = b.spec;
        assert.ok(groundDistance(s.start.x, s.start.z) <= R, 'inside the rope');
        assert.ok(Math.hypot(s.start.x, s.start.z + 1.2) >= RUN.clear - 1e-6 && Math.hypot(s.start.x, s.start.z + 20.12) >= RUN.clear - 1e-6 || s.gap === 0, 'clear of the striker and the stumps');
        assert.ok(s.legs && s.gap <= RUN.leap && Math.abs(Math.hypot(s.start.x - s.stand.x, s.start.z - s.stand.z) - s.gap) < 1e-6);
        if (drill !== 'ring' && !s.dive) { if (i < 3) first.push(s.gap); if (i > 6) last.push(s.gap); }
      }
    }
    assert.ok(got >= n * least[level], `${level}: ${got} of ${n} caught`);
    assert.ok(mean(last) > mean(first) * 1.25, `${level}: ${f(mean(first))} m in the first three, ${f(mean(last))} in the last`);
    assert.ok(meant >= 2 && made >= meant * 0.4, `${level}: ${made} of the ${meant} meant for a dive`);
    assert.ok(other <= n * 0.02, `${level}: ${other} dives nobody meant`);
  }
});

test('the balls are as far off as they need to be for you: slow off the mark, they come nearer', () => {
  for (const level of ['easy', 'medium']) {
    const quick = play('deep', level, 4, 0.35), slow = play('deep', level, 4, 1.4), far = (P) => P.balls.slice(5).filter((b) => !b.spec.dive).reduce((a, b) => a + b.spec.gap, 0);
    assert.ok(quick.lag < 0.75 && slow.lag > 1.2, `${f(quick.lag, 2)} and ${f(slow.lag, 2)} s`);
    assert.ok(slow.got >= 9, `${slow.got} of 10 for the slow one all the same`);
    assert.ok(far(quick) >= far(slow), `${f(far(quick))} m against ${f(far(slow))}`);
  }
  // (one ball does not decide it; and a flat one says nothing about it)
  const s = { kind: 'sky', gap: 10, tight: null, tStart: 0.4, tArrive: 3.6 };
  assert.ok(lagAfter(0.8, s, null, 8, 'medium') <= 0.8 + 0.6 + 1e-9);
  assert.equal(lagAfter(0.8, { ...s, kind: 'close' }, 1, 0.3, 'medium'), 0.8);
});

test('three lives: further and further, and in the end too far', () => {
  assert.equal(harder(0), 0);
  for (let i = 1; i < 90; i++) assert.ok(harder(i) >= harder(i - 1) && harder(i) <= 2);
  assert.ok(harder(12) > 0.6 && harder(25) < 1.05 && harder(75) === 2);
  const P = play('mixed', 'medium', 5, U.look.medium, 30);
  assert.ok(P.got >= 26, `${P.got} of 30`);
});

// ---------------------------------------------------------------- what is kept
test('the best of each drill and level is kept in this browser; a new one is told', () => {
  const kept = {}; globalThis.localStorage = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = String(v); } };
  try {
    assert.equal(keepBest('deep:easy', { points: 200, caught: 8 }, 2), false, 'the first: nothing to beat');
    assert.equal(keepBest('deep:easy', { points: 150, caught: 9 }, 1), false);
    assert.deepEqual(bests()['deep:easy'], { points: 200, stars: 2, caught: 9 });
    assert.equal(keepBest('deep:easy', { points: 260, caught: 9 }, 3), true);
    assert.equal(bests()['deep:hard'], undefined);
    kept['crease.catchScore'] = 'not json';
    assert.deepEqual(bests(), {});
  } finally { delete globalThis.localStorage; }
  assert.equal(keepBest('deep:easy', { points: 1, caught: 1 }, 0), false, 'nowhere to keep it: no matter');
});

// ---------------------------------------------------------------- the session
function game({ xr = true, runCatch = true } = {}) {
  const mk = () => ({ connected: true, seen: true, gripPose: { p: new THREE.Vector3(9, 1, 9), q: new THREE.Quaternion() }, pulse() {} }), said = [], did = [], v3 = () => new THREE.Vector3();
  const ball = { active: false, pos: v3(), vel: v3(), spin: v3(), bouncesSinceBat: 0 };
  const g = {
    said, did, settings: { difficulty: 'medium', runCatch, ballFinder: true }, rng: () => 0.5, legs: new Legs(), simTime: 0, realDt: 1 / 72, viewOverride: null, card: null, boards: [],
    input: { xr, left: mk(), right: mk(), headPose: { p: new THREE.Vector3(0, 1.62, 0), q: new THREE.Quaternion() } },
    world: { time: 0, ball, launch({ pos, vel }) { ball.active = true; ball.pos.set(pos.x, pos.y, pos.z); ball.vel.set(vel.x, vel.y, vel.z); }, removeBall() { ball.active = false; } },
    aiBatter: { reset() {}, setDifficulty() {}, buildSwing() {} }, ballView: { setVisible() {}, setGold(on) { g.gold = on; } },
    batterView: { show() {} }, nonStrikerView: { show() {} }, umpires: { show() {} },
    ui: { prompt: (t) => { said.push(t); }, setBoard: (b) => { g.boards.push(b); }, showHud() {} }, hint: (k) => { did.push(`hint ${k.length}`); },
    catchMarker: { position: v3(), scale: new THREE.Vector3(1, 1, 1), material: { opacity: 1 }, visible: false }, sfx: { catchThud() {}, sting() {} }, sample: () => true,
    setEnd() {}, setTeams() {}, crowdReact(k) { did.push(k); }, cheer() { did.push('cheer'); }, playerHands: () => [], onPhysicsEvent() {},
    beginViewOverride(x, z, dx, dz) { g.viewOverride = { x, z, dirX: dx, dirZ: dz }; g.input.headPose.p.set(x, 1.62, z); }, endViewOverride() { g.viewOverride = null; },
    takeToLegs(r) { g.legs.begin(); g.viewOverride.legs = true; g.viewOverride.pen = r ? { x: g.viewOverride.x, z: g.viewOverride.z, r } : null; },
    showResult(c) { g.card = c; }, actions: { catching() {} },
  };
  return g;
}

test('the session: you start a run away from it, looking at the bat, with a few steps\' room until it is hit; then you are off', () => {
  const g = game(), P = new CatchPractice(g, { drill: 'deep', seed: 12 });
  P.enter(); P.timer = 0; P.update(1 / 72, 0);
  const s = P.ball.spec, V = g.viewOverride;
  assert.equal(P.state, 'wait');
  assert.ok(P.legs && s.legs && s.gap > 2, `${f(s.gap)} m to go`);
  assert.ok(Math.hypot(V.x - s.start.x, V.z - s.start.z) < 1e-9 && V.legs && V.pen && V.pen.r < 2, 'where the run starts, and not off before it is hit');
  assert.ok((V.dirX * -V.x + V.dirZ * -V.z) / Math.hypot(V.dirX, V.dirZ) / Math.hypot(V.x, V.z) > 0.98, 'looking at the bat');
  assert.match(g.said.at(-1), /Ball 1 of 10 · (HIGH SKIER|OVER THE SHOULDER)/);
  P.update(1 / 72, P.hitT);
  assert.ok(P.state === 'flight' && V.pen === null && g.world.ball.active);
  // (switched off in Settings: stood where it comes down, as it was)
  const still = game({ runCatch: false }), Q = new CatchPractice(still, { drill: 'deep', seed: 12 });
  Q.enter(); Q.timer = 0; Q.update(1 / 72, 0);
  assert.ok(!Q.legs && !Q.ball.spec.legs && Math.hypot(still.viewOverride.x - Q.ball.stand.x, still.viewOverride.z - Q.ball.stand.z) < 1e-9);
  assert.ok(Q.balls.every((b) => !b.full), 'and nothing to dive for');
});

test('the session: what each ball says and does, to the card at the end; three lives go on until the third is down', () => {
  const g = game(), P = new CatchPractice(g, { drill: 'mixed', seed: 5 });
  P.enter();
  const one = (caught, o = {}) => {
    P.timer = 0; P.update(1 / 72, 10); P.update(1 / 72, P.hitT);
    P.run.ran = o.ran ?? P.ball.spec.gap; P.run.two = !o.one; P.run.dived = o.dive ? 1 : null; P.run.there = caught ? P.run.tStart + 1 : null; P.run.nearest = o.near ?? 0.2; if (caught) P.run.held = 'right';
    P.run.state = 'done'; P.run.result = caught ? 'caught' : 'dropped';
    const gold = g.gold; P.result(caught, 12); const said = g.said.at(-1); P.timer = 0; P.update(1 / 72, 13); return { said, gold };
  };
  assert.match(one(true, { ran: 7 }).said, /CAUGHT!\s+\+\d+/);
  assert.equal(P.score.points, W.catch + (P.log[0].points - W.catch));
  one(true); assert.match(one(true).said, /3 in a row: x2 from here|\+\d+/);
  assert.match(one(false, { near: 0.3 }).said, /Dropped… {2}Your 3 in a row is over/);
  assert.match(one(false, { near: 3 }).said, /It falls safe…/);
  while (P.log.length < SET_BALLS - 1) assert.equal(one(true).gold, false);
  const last = one(true, { dive: true });
  assert.ok(last.gold && P.done && P.score.log.at(-1).golden, 'the last one is golden');
  assert.equal(g.gold, false, 'and an ordinary ball again');
  const c = g.card.catching;
  assert.ok(c.points === P.score.points && c.n === SET_BALLS && c.caught === 8 && c.dives === 1 && c.log.length === SET_BALLS && c.stars >= 1 && c.stars <= 3);
  assert.match(g.card.title, /^\d+ points/);
  assert.ok(c.kinds.reduce((a, k) => a + k.n, 0) === SET_BALLS && c.kinds.every((k) => KIND_NAME[k.kind] === k.name));
  // three lives
  const h = game(), L = new CatchPractice(h, { drill: 'lives', seed: 5 });
  assert.equal(DRILLS.lives.lives, LIVES);
  L.enter();
  let n = 0;
  for (; !L.done && n < 40; n++) { L.timer = 0; L.update(1 / 72, 10); L.update(1 / 72, L.hitT); L.run.state = 'done'; L.run.nearest = 0.2; L.result(n < 12, 12); L.timer = 0; L.update(1 / 72, 13); }
  assert.ok(L.done && n === 12 + LIVES, `${n} balls`);
  assert.equal(h.card.catching.lives, LIVES);
});

test('a mouse is all the hands there are: on a monitor no catch is a one-handed one', () => {
  for (const xr of [true, false]) {
    const g = game({ xr }), spec = { kind: 'close', x: 0, y: 1.25, z: 0, tArrive: 1, tStart: 0.25, dir: { x: 0, z: 1 }, stand: { x: 0, z: 0.42 }, face: { x: 0, z: -1 }, rope: false }, run = new CatchRun(g, spec, 0, { view: false }), b = g.world.ball;
    b.active = true; b.pos.set(0, 1.25, -15); b.vel.set(0, 0, 20);
    if (xr) { g.input.right.gripPose.p.set(0.05, 1.25, 0.05); g.input.left.connected = false; }
    g.playerHands = () => [{ x: 0.05, y: 1.25, z: 0.05 }].map((p) => new THREE.Vector3(p.x, p.y, p.z));
    let r = null;
    for (let t = 0.25; t < 2 && !r; t += 1 / 72) { b.pos.addScaledVector(b.vel, 1 / 72); r = run.update(t, b); }
    assert.equal(r, 'caught', xr ? 'headset' : 'monitor');
    assert.equal(run.two, !xr);
  }
});
