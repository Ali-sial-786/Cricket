// Running to a catch yourself (game/catchMove.js):
//   - what there is of a hit: from the fielder's own place, or as much nearer as makes it a fair chance; time as slow as it always was while
//     you are a long way from it and a little quicker the nearer you are, never slower
//   - you: 7 m/s and no more, up to it and stopped in a moment, the last steps found for you, inside the rope, round the stumps and the men
//   - full length: only when you cannot have it on your feet, to where it comes down, no faster than anybody dives, down and up once
//   - in a match the man who is you goes full length with you (fielding.js: your own space is not in his way)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { makeRng } from '../src/physics/math.js';
import { BallState } from '../src/physics/ball.js';
import { predict } from '../src/physics/trajectory.js';
import { groundDistance } from '../src/physics/pitch.js';
import { Fielding } from '../src/game/fielding.js';
import { chooseCatch, planFrom } from '../src/game/catching.js';
import { planRun, slowFor, comesDown, at, Legs } from '../src/game/catchMove.js';
import { runTo, WAYS } from './catchRunner.js';

const C = CONFIG.catching, U = C.run, DEG = Math.PI / 180, hyp = Math.hypot, LEVELS = ['easy', 'medium', 'hard'], H = 1 / 72;
const f = (x, n = 2) => (x == null ? '-' : x.toFixed(n));

// Hits into the fields as they are set: the ones that are a chance of yours, the run to each planned. -> [{ s, man }]
function hits(seed, n, level) {
  const rng = makeRng(seed), out = [];
  for (let tries = 0; out.length < n && tries < n * 60; tries++) {
    const L = new Fielding({ rng, catchSkill: 0.7, throwSkill: 1, spinner: rng() < 0.4, bowlerFields: false });
    L.setField(['standard', 'standard', 'attacking', 'defensive'][Math.floor(rng() * 4)], {});
    L.walkIn();
    const b = new BallState(), az = (rng() * 2 - 1) * 170 * DEG, el = (rng() < 0.5 ? 18 + rng() * 30 : 45 + rng() * 38) * DEG, v = 14 + rng() * 22;
    b.pos.set(0.05, 0.8, -1.6); b.vel.set(Math.sin(az) * Math.cos(el) * v, Math.sin(el) * v, -Math.cos(az) * Math.cos(el) * v); b.batted = true; b.bouncesSinceBat = 0;
    const pred = predict(b, { maxTime: 8, h: 1 / 240, sampleEvery: 1 / 60 });
    L.onHit(b, 0, pred);
    if (!L.plan || !L.plan.airborne) continue;
    const spec = chooseCatch(pred.samples, { ...planFrom(L), bat: { x: -0.4, z: -1 }, eyeY: 1.62, skyUp: null });
    if (!spec) continue;
    const man = L.fielders[L.plan.fi];
    spec.path = pred.samples;
    out.push({ s: planRun(spec, man.pos, { level }), man: { x: man.pos.x, z: man.pos.z } });
  }
  return out;
}
const ALL = Object.fromEntries(LEVELS.map((l) => [l, hits(11, 110, l)]));

test('in a match: you start from his own place, or as much nearer as it takes, and anybody gets there', () => {
  for (const level of LEVELS) {
    const all = ALL[level], rng = makeRng(5), run = all.filter((h) => h.s.gap > 0);
    assert.ok(all.length === 110 && run.length > 60, `${level}: ${run.length} of ${all.length} to run to`);
    for (const { s, man } of all) {
      const own = hyp(man.x - s.stand.x, man.z - s.stand.z), start = hyp(s.start.x - s.stand.x, s.start.z - s.stand.z);
      assert.ok(Math.abs(start - s.gap) < 1e-6 && s.gap <= Math.min(own, U.most) + 1e-6, `${level}: ${f(s.gap)} m, he stood ${f(own)} m off`);
      // (on the way he would have come)
      if (s.gap > 0) assert.ok(((man.x - s.stand.x) * (s.start.x - s.stand.x) + (man.z - s.stand.z) * (s.start.z - s.stand.z)) / own / start > 1 - 1e-6);
      assert.ok(s.tStart >= 0 && s.tStart < s.tArrive);
    }
    // The skiers are a run, not a step: half of them five metres and more.
    const far = run.filter((h) => h.s.kind === 'sky').map((h) => h.s.gap).sort((a, b) => a - b);
    assert.ok(far[far.length >> 1] > 2.5 && far.at(-1) > 9, `${level}: runs of ${f(far[far.length >> 1], 1)} m, the longest ${f(far.at(-1), 1)}`);
    let late = 0;
    for (const { s } of run) { const r = runTo(s, level, rng); if (r.off > U.under + 0.3) late++; assert.ok(r.most <= U.speed + 1e-6, `${f(r.most)} m/s on foot`); assert.ok(r.real >= 1.2, `${f(r.real)} s of it`); }
    assert.equal(late, 0, `${level}: ${late} of ${run.length} not to be had`);
  }
});

test('time: as slow as it was while it is a long way off, a little quicker the nearer you are, never slower', () => {
  const sky = { kind: 'sky', gap: 12, tight: null, tArrive: 5 }, flat = { kind: 'close', gap: 2, tight: null, takeAt: null, tArrive: 2 };
  const was = { sky: C.skyScale, deep: C.deepScale, flat: Math.min(C.leadTime / C.minReal, C.slowMo) };
  for (const level of LEVELS) {
    const S = (left, go) => slowFor(sky, left, go, level), F = (left, go) => slowFor(flat, left, go, level);
    // a long way off: what it has always been
    assert.ok(Math.abs(S(2, 12) - was.sky) < 1e-9 && Math.abs(S(0.3, 12) - was.deep) < 1e-9 && Math.abs(F(0.5, 6) - was.flat) < 1e-9, level);
    // the nearer, the quicker: step by step, and at no point slower than that
    for (const [g, left, slow, m] of [[S, 2, was.sky, 12], [S, 0.3, was.deep, 5], [F, 0.5, was.flat, 5]]) {
      let v = slow;
      for (let go = m; go >= 0; go -= 0.25) { const x = g(left, go); assert.ok(x >= v - 1e-9, `${level}: ${f(x, 3)} at ${go} m, ${f(v, 3)} further off`); v = x; }
      assert.ok(v > slow * 1.1 && v <= 1, `${level}: ${f(slow)} -> ${f(v)} once you are there`);
      assert.ok(left > 1 || v < 0.6, 'still slow as it comes to your hands');
    }
  }
  // quicker for the good than for the beginners
  assert.ok(slowFor(flat, 0.3, 0, 'easy') < slowFor(flat, 0.3, 0, 'medium') && slowFor(flat, 0.3, 0, 'medium') < slowFor(flat, 0.3, 0, 'hard'));
  // (a chance with a time scale of its own keeps to it)
  assert.equal(slowFor({ ...flat, fixed: true, scale: 0.4 }, 0.3, 5), 0.4);
});

// You, from standing at (0, -30) facing the bat (yaw pi: +z), with the stick held: -> { x, z, v: [m/s each frame] }
function walk(stick, secs, { to = null, bend = 0, yaw = Math.PI, from = { x: 0, z: -30 }, W = WAYS, dt = H } = {}) {
  const M = new Legs(), p = { ...from }, v = [], G = { x: 0, z: 0 };
  M.begin();
  for (let t = 0; t < secs; t += H) { M.step(dt, H, typeof stick === 'function' ? stick(t, p) : stick, yaw, p, to && M.spot(to, yaw, G), bend, W); p.x += M.dx; p.z += M.dz; v.push(M.speed); }
  return { ...p, v, M };
}

test('your legs: the way you push the stick, from the way you look; seven metres a second; up to it and stopped in a moment', () => {
  const on = walk({ x: 0, y: -1 }, 1), right = walk({ x: 1, y: 0 }, 1), back = walk({ x: 0, y: 1 }, 1);
  assert.ok(on.z > -30 + 5.5 && Math.abs(on.x) < 1e-6, 'pushed forward: the way you look');
  assert.ok(right.x < -5.5 && Math.abs(right.z + 30) < 1e-6, 'pushed right: your right (facing the bat that is -x)');
  assert.ok(back.z < -35.5, 'pulled back: backwards');
  for (const r of [on, right, back]) assert.ok(Math.max(...r.v) <= U.speed + 1e-6 && r.v.at(-1) > U.speed - 0.01, `${f(Math.max(...r.v))} m/s`);
  // your own clock, not the ball's: in slow motion you are up to speed as soon
  const slow = walk({ x: 0, y: -1 }, 1, { dt: H * 0.3 });
  assert.ok(on.v[Math.round(U.ease / H) + 1] > U.speed - 0.05 && slow.v[Math.round(U.ease / H) + 1] > U.speed - 0.05, 'up to speed in U.ease s');
  // half way: half as fast at most; under the dead zone: not at all; let go: stopped within U.ease
  assert.ok(walk({ x: 0, y: -0.5 }, 1).v.at(-1) < U.speed * 0.5 && walk({ x: 0, y: -0.1 }, 1).v.at(-1) === 0);
  const stop = walk((t) => ({ x: 0, y: t < 0.6 ? -1 : 0 }), 1.2);
  assert.ok(stop.v[Math.round((0.6 + U.ease) / H) + 1] < 0.05, 'stopped');
});

test('near enough the way to it you go there, and pull up with it coming down in front of your face', () => {
  for (const [level, off] of [...[-20, -10, 0, 10, 20].map((x) => ['medium', x]), ...[-30, -15, 0, 15, 30].map((x) => ['easy', x])]) {
    // (facing down the ground, away from the bat; it comes down 8 m ahead and 2 m to the right)
    const to = { x: 2, z: -38 }, yaw = 0, way = Math.atan2(2, 8) + off * DEG;
    const r = walk({ x: Math.sin(way), y: -Math.cos(way) }, 2.5, { to, bend: U.bend[level], yaw });
    assert.ok(hyp(r.x - to.x, r.z - to.z - C.standOff) < 0.25, `${off}° off: ${f(hyp(r.x - to.x, r.z - to.z - C.standOff))} m from where it is in front of you`);
    assert.ok(r.v.at(-1) < 0.4, `and stands there (${f(r.v.at(-1))} m/s)`);
  }
  // held on for as long as you like you stay there, though you turn round to look up at it as it comes over; pushed another way, or let go
  // and pushed again, you are off
  for (const push of [[1, 0], [-1, 0], [0, 1], [0, 0]]) {
    const to = { x: 0, z: -38 }, M = new Legs(), p = { x: 0, z: -30 }, stick = { x: 0, y: -1 }, G = { x: 0, z: 0 };
    const go = (secs, yaw) => { for (let t = 0; t < secs; t += H) { M.step(H, H, stick, yaw(t), p, M.spot(to, yaw(t), G), U.bend.medium, WAYS); p.x += M.dx; p.z += M.dz; } return hyp(p.x - to.x, p.z - to.z); };
    M.begin();
    assert.ok(go(2, () => 0) < C.standOff + 0.1 && go(2, (t) => t * 1.5) < C.standOff + 0.25 && go(1, () => 3) < C.standOff + 0.1, 'there you stay');
    [stick.x, stick.y] = push;
    if (push[0] || push[1]) assert.ok(go(1, () => 3) > 4, `off again, pushed (${push})`);
    else { go(0.1, () => 3); stick.y = -1; assert.ok(go(1, () => 3) > 4, 'off again, pushed anew'); }
  }
  // pushed somewhere else altogether you go there: it is your run
  const r = walk({ x: -1, y: 0 }, 1, { to: { x: 6, z: -36 }, bend: U.bend.medium, yaw: 0 });
  assert.ok(r.x < -5 && Math.abs(r.z + 30) < 0.6, `(${f(r.x)}, ${f(r.z)})`);
});

test('inside the rope, round the stumps and the men; before it is hit a few steps and no more', () => {
  const R = WAYS.R;
  const out = walk({ x: 0, y: -1 }, 6, { yaw: 0, from: { x: 5, z: -50 } });
  assert.ok(groundDistance(out.x, out.z) <= R + 0.02, `${f(groundDistance(out.x, out.z))} m out, the rope lets you go to ${f(R)}`);
  const by = [];
  walk((t, p) => { by.push(hyp(p.x, p.z + 20.12)); return { x: 0, y: -1 }; }, 5, { from: { x: 0.2, z: -34 } });
  assert.ok(Math.min(...by) > U.clear - 0.25, `${f(Math.min(...by))} m from the stumps`);
  const pen = walk({ x: 0, y: -1 }, 3, { W: { ...WAYS, pen: { x: 0, z: -30, r: 1.6 } } });
  assert.ok(Math.abs(pen.z + 30) <= 1.65, `${f(pen.z + 30)} m from where you were put`);
});

test('full length: not for one you have on your feet; there as it comes down; no faster than a dive; down once, and up again', () => {
  const rng = makeRng(9);
  let dives = 0, had = 0;
  for (const level of LEVELS) for (const { s } of ALL[level]) {
    if (!(s.gap > 4) || s.kind !== 'sky') continue;
    // (the same run, but he is slow to see it)
    const quick = runTo(s, level, rng, { dives: true, look: 0.3 }), late = runTo(s, level, rng, { dives: true, look: 1.45 });
    assert.equal(quick.dived, null, 'one he gets under is not one to dive for');
    if (late.dived == null) continue;
    dives++;
    if (late.left < 0.85) had++;
    assert.ok(late.most <= 10.8, `${f(late.most)} m/s`);
    assert.ok(late.over > 0.05 && late.over < 1.1, `your eyes ${f(late.over)} m above it`);
  }
  assert.ok(dives > 12 && had >= dives * 0.7, `${had} of ${dives} within an arm's length`);
  // the dive itself, from a run
  const M = new Legs(), p = { x: 0, z: -40 }, Q = { x: 0, y: U.dive.low, z: -44.2 }, stick = { x: 0, y: -1 }, drop = [], v = [];
  M.begin();
  for (let t = 0; t < 0.5; t += H) { M.step(H, H, stick, 0, p, null, 0, WAYS); p.x += M.dx; p.z += M.dz; }
  Q.z = p.z - 3.9;
  assert.ok(!M.wants({ ...Q, z: p.z - 1.5 }, 0.5, p), 'in reach on his feet');
  assert.ok(!M.wants({ ...Q, z: p.z - 9 }, 0.5, p), 'nor for one he would not get near');
  assert.ok(M.wants(Q, 0.45, p) && M.dive(Q, 0.45, p, 1.62) && M.dived);
  assert.ok(!M.dive(Q, 0.4, p, 1.62) && !M.wants(Q, 0.4, p), 'he is in the air already');
  let there = null, up = null;
  for (let t = 0; t < 3; t += H) {
    M.step(H, H, stick, 0, p, null, 0, WAYS); p.x += M.dx; p.z += M.dz; drop.push(M.drop); v.push(M.speed);
    if (there == null && t >= 0.45) there = hyp(p.x - Q.x, p.z - Q.z);
    if (up == null && t > 0.3 && !M.air.on) up = t;
  }
  assert.ok(there < 0.85, `${f(there)} m from it`);
  assert.ok(Math.max(...v) < 10.8 && Math.max(...drop) > 0.9, `down ${f(Math.max(...drop))} m`);
  for (let i = 1; i < drop.length; i++) assert.ok(Math.abs(drop[i] - drop[i - 1]) < 0.09, `your eyes ${f(Math.abs(drop[i] - drop[i - 1]) * 72, 1)} m/s up or down`);
  assert.ok(up > 0.9 && up < 2.6 && drop.at(-1) === 0, `on his feet after ${f(up)} s`);
});

test('where a high one comes down to an outstretched hand, and where it is on the way', () => {
  const { s } = ALL.medium.find((h) => h.s.kind === 'sky' && h.s.gap > 3), o = { t: 0, x: 0, y: 0, z: 0 };
  const q = comesDown(s.path, s.tStart, U.dive.low, o);
  assert.ok(q && Math.abs(q.y - U.dive.low) < 1e-6 && q.t > s.tArrive, 'lower than the take is later than it');
  assert.ok(at(s.path, s.tArrive, o) && hyp(o.x - s.x, o.y - s.y, o.z - s.z) < 0.4);
  assert.equal(comesDown(s.path, s.path.at(-1).t + 1, U.dive.low, o), null);
});

test('in a match he has the room to go full length with you: the space kept clear of you is his own', () => {
  const L = new Fielding({ rng: makeRng(3), bowlerFields: false });
  L.setField('standard', {});
  const man = L.fielders.find((x) => !x.keeper && !x.bowler && !x.close), clear = (you) => { man.you = you; return L.roomAhead(man, 0.6, 0.8); };
  L.keepOut = { x: man.pos.x + 0.08, z: man.pos.z + 0.02, r: 1.8, path: 2.5 };
  assert.ok(clear(true) > 3, `${f(clear(true))} m`);
  assert.equal(clear(false), 0, 'anybody else keeps clear of you');
});
