// The player's catches (game/catching.js) and Catching practice's balls (game/catchPractice.js):
//   - a skier / outfield catch is chosen as one: taken coming down through your chest height, the view
//     at its peak (or skyWatch before the take), you stood clear of the striker and inside the rope
//   - a flat edge stays the close catch it always was (0.75 s of slow motion before it gets to you)
//   - the take: one hand, two hands (a little more forgiving), a fumble off the wrist and the grab after it
//   - practice: seeded and deterministic, and every ball comes to the player's spot on the full
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BallState } from '../src/physics/ball.js';
import { predict } from '../src/physics/trajectory.js';
import { groundDistance } from '../src/physics/pitch.js';
import { CONFIG } from '../src/config.js';
import { chooseCatch, CatchRun, segDist, planFrom, closeScale, skyReal } from '../src/game/catching.js';
import { practiceSet, LEVELS, SET_BALLS, aimBall, CatchPractice, drillKinds, CONTACT } from '../src/game/catchPractice.js';
import { AIBatter } from '../src/game/aiBatter.js';

const C = CONFIG.catching, R = CONFIG.field.boundaryRadius;
const BAT = { x: -0.4, z: -1.0 };
function flight(vel, from = { x: 0.05, y: 0.8, z: -1.9 }, maxTime = 8, sampleEvery = 1 / 60) {
  const b = new BallState();
  b.pos.set(from.x, from.y, from.z); b.vel.set(vel.x, vel.y, vel.z);
  b.batted = true; b.bouncesSinceBat = 0;
  return predict(b, { maxTime, h: 1 / 240, sampleEvery }).samples;
}
const at = (samples, t) => samples.find((s) => s.t >= t - 1e-9);

test('a high skier to the deep is an outfield catch, watched coming down', () => {
  const S = flight({ x: 9, y: 21, z: -17 });
  let land = S.findIndex((s) => s.bouncesSinceBat > 0), peak = 0;
  for (let i = 0; i < land; i++) if (S[i].y > S[peak].y) peak = i;
  const c = chooseCatch(S, { planT: S[land - 1].t - 0.3, bat: BAT, eyeY: 1.62 });
  assert.ok(c, 'a chance');
  assert.equal(c.kind, 'sky');
  assert.ok(c.tArrive > 2.5, `in the air ${c.tArrive.toFixed(2)} s`);
  // coming down, about chest high for a 1.62 m eye
  const s = at(S, c.tArrive);
  assert.ok(s.vy < 0, 'coming down');
  assert.ok(Math.abs(c.y - 1.25) < 0.2, `taken at ${c.y.toFixed(2)} m`);
  // the view: at its peak, or skyWatch before the take if that is sooner; never before skyAfterHit
  assert.ok(c.tStart <= S[peak].t + 1e-9 || Math.abs(c.tArrive - c.tStart - C.skyWatch) < 1e-6);
  assert.ok(c.tStart >= C.skyAfterHit - 1e-9);
  assert.ok(c.tArrive - c.tStart >= Math.min(C.skyWatch, c.tArrive - C.skyAfterHit) - 1e-6, 'a good long look at it');
  // where you stand: standOff on along its way, inside the rope, clear of the striker
  assert.ok(Math.abs(Math.hypot(c.stand.x - c.x, c.stand.z - c.z) - C.standOff) < 1e-6);
  assert.ok(groundDistance(c.stand.x, c.stand.z) <= R - C.ropeIn);
  // you face the ball as the view cuts to you (it is in front of you)
  const b0 = at(S, c.tStart), fx = b0.x - c.stand.x, fz = b0.z - c.stand.z, fl = Math.hypot(fx, fz);
  assert.ok((fx * c.face.x + fz * c.face.z) / fl > 0.99);
});

test('a flat edge stays a close catch: deep slow motion for the last 0.75 s', () => {
  const S = flight({ x: 4, y: 1.2, z: 22 }, { x: 0.05, y: 0.8, z: -1.5 });
  const c = chooseCatch(S, { planT: 0.35, bat: BAT, eyeY: 1.62 });
  assert.ok(c, 'a chance');
  assert.equal(c.kind, 'close');
  assert.ok(Math.abs(c.tStart - Math.max(0, c.tArrive - C.leadTime)) < 1e-9);
  assert.ok((c.tArrive - c.tStart) / c.scale >= C.minReal - 1e-9, 'time enough, real');
  assert.ok(c.scale <= C.slowMo && c.scale >= C.slowMin);
  assert.ok(Math.hypot(c.stand.x - BAT.x, c.stand.z - BAT.z) >= C.minGap);
});

// ---------------------------------------------------------------- fair chances
const KEEPER_UP = { x: 0, z: 0.75 };
// an edge off a spinner, on to the keeper standing up (the ball at ~14 m/s, from the bat at z -1.3)
const upEdge = (vy = 1.6, vx = 0.6, y0 = 0.7) => flight({ x: vx, y: vy, z: 14 }, { x: 0.1, y: y0, z: -1.3 }, 2);

test('the keeper standing up: the catch is at his gloves, slowed deeper (not 2.5 m behind him at his ankles)', () => {
  const S = upEdge();
  const c = chooseCatch(S, { planT: 0.12, bat: BAT, eyeY: 1.62, from: KEEPER_UP, react: CONFIG.field.keeperReaction, up: true });
  assert.ok(c, 'still a chance for you');
  assert.equal(c.kind, 'close');
  assert.ok(Math.hypot(c.stand.x - KEEPER_UP.x, c.stand.z - KEEPER_UP.z) < 1.2, `you stand ${Math.hypot(c.stand.x - KEEPER_UP.x, c.stand.z - KEEPER_UP.z).toFixed(2)} m from his spot`);
  assert.ok(c.y >= C.takeLow, `taken at ${c.y.toFixed(2)} m`);
  assert.ok(c.scale < C.slowMo && c.scale >= C.slowMin, `time scale ${c.scale}`);
  assert.ok(c.tArrive / c.scale >= C.minReal - 1e-9, 'time enough, real');
  // (the rule for the time scale: C.slowMo, deeper for one that is on you sooner, none under slowMin)
  assert.equal(closeScale(0.6), C.slowMo);
  assert.ok(Math.abs(closeScale(0.2) - 0.2 / C.minReal) < 1e-12);
  assert.equal(closeScale(C.slowMin * C.minReal - 0.01), null);
});

test('no chance for you that is not a fair one: too soon, too low, or where the fielder could not be', () => {
  const ok = { planT: 0.12, bat: BAT, eyeY: 1.62, from: KEEPER_UP, react: CONFIG.field.keeperReaction, up: true };
  // past him at his ankles: too low for anyone standing
  assert.equal(chooseCatch(upEdge(-0.4, 0.3, 0.4), ok), null);
  // squirting wide of him (2 m to his side as it passes, and going away): he could not have got there
  assert.equal(chooseCatch(upEdge(1.6, 14), ok), null);
  // the same flight, the fielder already over there: yours
  const near = chooseCatch(upEdge(1.6, 14), { ...ok, from: { x: 2.4, z: 0.9 } });
  assert.ok(near && near.kind === 'close');
});

test('a skier: you are put where that fielder could have got to by the take (a top edge over the keeper is his own)', () => {
  // a top edge, up over the keeper's head and coming down ~19 m behind him: the keeper's plan
  const S = flight({ x: -2.5, y: 15, z: 7.5 });
  const land = S.findIndex((s) => s.bouncesSinceBat > 0);
  assert.ok(Math.hypot(S[land].x, S[land].z - 5) > 15);
  const opts = { planT: 0.25, bat: BAT, eyeY: 1.62, react: CONFIG.field.keeperReaction };
  const far = chooseCatch(S, { ...opts, from: { x: 0, z: 5 } });
  if (far) assert.ok(Math.hypot(far.stand.x, far.stand.z - 5) - CONFIG.field.reach <= (far.tArrive - CONFIG.field.keeperReaction) * CONFIG.field.fielderSpeed + 1e-6, 'one he could get under');
  // from 40 m away nobody gets under it: not yours
  assert.equal(chooseCatch(S, { ...opts, from: { x: 30, z: -30 } }), null);
  // and every skier is watched long enough, real
  const c = chooseCatch(S, { ...opts, from: { x: -6, z: 12 } });
  assert.ok(c && c.kind === 'sky' && skyReal(c.tArrive, c.tStart) >= C.minReal);
});

test('planFrom: the planned fielder, where he is, his reaction, the keeper up', () => {
  const V = (x, z) => ({ x, z });
  const L = { plan: { fi: 0, t: 0.3 }, keeperUp: true, fielders: [{ keeper: true, name: 'keeper', pos: V(0, 0.75) }, { name: 'slip', pos: V(0.9, 1.8) }, { name: 'cover', pos: V(20, -15) }] };
  assert.deepEqual(planFrom(L), { planT: 0.3, from: { x: 0, z: 0.75 }, react: CONFIG.field.keeperReaction, up: true });
  L.plan.fi = 2;
  assert.deepEqual(planFrom(L), { planT: 0.3, from: { x: 20, z: -15 }, react: CONFIG.field.fielderReaction, up: false });
  L.plan = null;
  assert.equal(planFrom(L).from, null);
});

test('a steepler beside the striker: you stand on the far side of the ball from him', () => {
  const S = flight({ x: 0.9, y: 26, z: 0.4 });
  const c = chooseCatch(S, { planT: 0, bat: BAT, eyeY: 1.62 });
  assert.ok(c, 'a chance');
  assert.equal(c.kind, 'sky');
  const dBall = Math.hypot(c.x - BAT.x, c.z - BAT.z), dYou = Math.hypot(c.stand.x - BAT.x, c.stand.z - BAT.z);
  assert.ok(dYou > dBall, 'further from the striker than the ball is');
  assert.ok(dYou >= C.skyGap);
});

test('on the rope: stood inside it, side-on, a rope catch', () => {
  // (aimed to come down just short of the rope, straight down the ground)
  const S = flight({ x: 0, y: 20, z: -24.5 });
  const land = S.findIndex((s) => s.bouncesSinceBat > 0);
  const g = groundDistance(S[land].x, S[land].z);
  assert.ok(g > R - 6 && g < R + 2, `comes down ${g.toFixed(1)} m out`);
  const c = chooseCatch(S, { planT: S[land - 1].t - 0.5, bat: BAT, eyeY: 1.62 });
  assert.ok(c, 'a chance');
  assert.equal(c.kind, 'sky');
  assert.ok(c.rope, 'a rope catch');
  assert.ok(groundDistance(c.stand.x, c.stand.z) <= R - C.ropeIn + 1e-6, 'your feet inside the rope');
  assert.ok(c.y <= 1.62 + C.reachUp + 1e-6, 'within your reach');
  // side-on: turned ropeTurn from the line to the ball
  const b0 = at(S, c.tStart), fx = b0.x - c.stand.x, fz = b0.z - c.stand.z, fl = Math.hypot(fx, fz);
  const cos = (fx * c.face.x + fz * c.face.z) / fl;
  assert.ok(Math.abs(cos - Math.cos(C.ropeTurn)) < 0.02, `turned ${(Math.acos(cos) * 57.3).toFixed(0)}°`);
});

test('on the rope: overhead with your feet just inside, between two samples; past reach is no chance', () => {
  const steep = (ang) => {
    const P = { x: Math.sin(ang) * 64.2, y: 1.4, z: -10.06 + Math.cos(ang) * 64.2 }, a = aimBall({ x: 0.05, y: 0.8, z: -1.9 }, P, 3.6);
    return flight(a.vel);
  };
  const c = chooseCatch(steep(1.5), { planT: 3.45, bat: BAT, eyeY: 1.62 });
  assert.ok(c && c.kind === 'sky' && c.rope, 'a rope catch');
  assert.ok(groundDistance(c.stand.x, c.stand.z) <= R - C.ropeIn + 1e-6 && groundDistance(c.stand.x, c.stand.z) > R - C.ropeIn - 0.1, 'just inside');
  assert.ok(c.y <= 1.62 + C.reachUp && c.y > 1.9, `overhead at ${c.y.toFixed(2)} m`);
  // (this one would need you 2.2 m up with your feet inside: over you, no chance -- not a close catch instead)
  assert.equal(chooseCatch(steep(0.3), { planT: 3.45, bat: BAT, eyeY: 1.62 }), null);
});

test('one that bounces first is no chance', () => {
  const S = flight({ x: 2, y: -2, z: -20 });
  assert.equal(chooseCatch(S, { planT: 0.5, bat: BAT }), null);
});

// ---------------------------------------------------------------- the take
function fakeGame() {
  const mk = () => ({ connected: true, gripPose: { p: new THREE.Vector3(), q: new THREE.Quaternion() }, pulses: [], pulse(k, ms) { this.pulses.push([k, ms]); } });
  const ball = { active: true, pos: new THREE.Vector3(), vel: new THREE.Vector3(), spin: new THREE.Vector3(), bouncesSinceBat: 0 };
  return {
    ball, input: { xr: true, left: mk(), right: mk() }, settings: { difficulty: 'medium', ballFinder: true },
    world: { removeBall() { ball.active = false; } }, timeScaleTarget: 1, ui: { prompt() {} },
    catchMarker: { position: new THREE.Vector3(), scale: new THREE.Vector3(1, 1, 1), material: { opacity: 1 }, visible: false },
    sample: () => true, sfx: { catchThud() {} }, beginViewOverride() {}, playerHands: () => [],
  };
}
const SPEC = { kind: 'close', x: 0, y: 1.25, z: 0, tArrive: 1, tStart: 0.25, dir: { x: 0, z: 1 }, stand: { x: 0, z: 0.42 }, face: { x: 0, z: -1 }, rope: false };
// The ball comes along z through (0, 1.25, 0) at 20 m/s; the hands at (dx, 1.25, 0.05).
function play(hands, { regrab = null } = {}) {
  const g = fakeGame(), run = new CatchRun(g, SPEC, 0, { view: false });
  g.input.left.connected = hands.length > 1;
  g.input.right.gripPose.p.set(hands[0], 1.25, 0.05);
  if (hands.length > 1) g.input.left.gripPose.p.set(hands[1], 1.25, 0.05);
  const b = g.ball;
  b.pos.set(0, 1.25, -15); b.vel.set(0, 0, 20);
  let r = null;
  for (let t = 0.25; t < 2.4 && !r; t += 1 / 72) {
    b.pos.addScaledVector(b.vel, 1 / 72);
    if (run.fumbleT != null) b.vel.y -= 9.81 / 72;
    if (run.fumbleT != null && regrab) g.input.right.gripPose.p.copy(b.pos).add(regrab);
    r = run.update(t, b);
  }
  return { r, run, g };
}

test('the take: one hand within its radius, two hands a little further', () => {
  const r1 = C.handRadius * C.oneHand, r2 = C.handRadius * C.twoHand;
  assert.ok(r2 > r1);
  assert.equal(play([r1 - 0.02]).r, 'caught');
  const two = play([r2 - 0.02, -(r2 - 0.02) * 0.2]);           // (both hands near it, together)
  assert.equal(two.r, 'caught'); assert.ok(two.run.two, 'two-handed');
  // the ball between them while they are together; in the hand that had it once they part (never in mid-air)
  const L = two.g.input.left.gripPose.p, Rg = two.g.input.right.gripPose.p, held = two.run.held === 'left' ? L : Rg;
  assert.ok(two.run.hold().distanceTo(L.clone().lerp(Rg, 0.5)) < 1e-9);
  (two.run.held === 'left' ? Rg : L).x += 0.6;
  assert.ok(two.run.hold().distanceTo(held) < 0.08, 'in the hand');
  // the buzz on the take, scaled by the ball's pace (20 m/s here)
  const one = play([0.1]);
  assert.equal(one.run.held, 'right');
  const p = one.g.input.right.pulses.at(-1);
  assert.ok(p[0] > 0.6 && p[0] <= 1 && p[1] > 50, JSON.stringify(p));
});

test('medium (and a match) reach: 0.17 m off one hand is put down (easy still holds it); two hands together take it further out', () => {
  const r1 = C.handRadius * C.oneHand, r2 = C.handRadius * C.twoHand;
  assert.ok(r1 < 0.17 && r1 > 0.15, `one hand ${r1.toFixed(3)} m`);
  for (const d of [0.17, 0.2]) {
    const off = play([d]);
    assert.notEqual(off.r, 'caught', `${d} m off`);
    assert.ok(off.run.fumbleT != null, 'off the fingers: popped up, not missed clean');
  }
  assert.equal(play([0.15]).r, 'caught');
  // both hands together 0.22-0.23 m off (one hand there would put it down): caught, two-handed
  assert.ok(r2 > 0.23 && r2 > r1 + 0.08);
  const two = play([0.22, 0.23]);
  assert.equal(two.r, 'caught'); assert.ok(two.run.two);
  assert.notEqual(play([0.22]).r, 'caught');
  // the practice levels scale it: easy > medium > hard; easy's one hand holds the 0.17 m one, still short of two hands
  const one = (lv) => r1 * LEVELS[lv].radius;
  assert.ok(one('easy') > 0.17 && one('easy') > one('medium') && one('medium') > one('hard'));
  assert.ok(one('easy') < r2 && one('hard') > 0.13);
});

test('off the wrist: a fumble pops it up; grab it again, or it is down', () => {
  const r1 = C.handRadius * C.oneHand, d = r1 + C.fumbleZone * 0.5;
  const miss = play([d]);
  assert.ok(miss.run.fumbleT != null, 'fumbled');
  assert.equal(miss.r, 'dropped');
  // (while you go for it again: most of the way back to real time, not the deep slow motion)
  const g = fakeGame(), run = new CatchRun(g, SPEC, 0, { view: false });
  run.update(0.3, Object.assign(g.ball, { pos: new THREE.Vector3(0, 1.25, 0), vel: new THREE.Vector3(0, 0, 20) }));
  run.fumble(g.ball, 0.9, 'right', new THREE.Vector3(d, 1.25, 0.05));
  assert.equal(g.timeScaleTarget, C.juggleScale);
  assert.ok(C.juggleScale >= 0.5 && C.juggleScale > C.deepScale);
  const juggled = play([d], { regrab: new THREE.Vector3(0.05, 0, 0) });
  assert.ok(juggled.run.fumbleT != null);
  assert.equal(juggled.r, 'caught');
  assert.ok(juggled.run.great, 'a juggled catch is a great one');
  // well clear of the hand: no fumble, just missed
  const clear = play([r1 + C.fumbleZone + 0.1]);
  assert.equal(clear.run.fumbleT, null);
  assert.equal(clear.r, 'dropped');
});

test('into your body with your hands down: off your chest, then down (not a catch)', () => {
  // you stand at the stand point (0.42 m behind the catch point), hands hanging at your sides
  const g = fakeGame(), run = new CatchRun(g, SPEC, 0, { view: false }), b = g.ball;
  g.input.headPose = { p: new THREE.Vector3(0, 1.62, 0.42) };
  g.input.right.gripPose.p.set(0.3, 0.85, 0.42); g.input.left.gripPose.p.set(-0.3, 0.85, 0.42);
  b.pos.set(0, 1.25, -15); b.vel.set(0, 0, 20);
  let r = null, z = null, lastT = 0;
  for (let t = 0.25; t < 2.4 && !r; t += 1 / 72) {
    b.pos.addScaledVector(b.vel, 1 / 72);
    if (run.fumbleT != null) { if (z == null) z = b.pos.z; b.vel.y -= 9.81 / 72; }
    r = run.update(t, b); lastT = t;
  }
  assert.ok(run.fumbleT != null && run.offBody, 'off the chest');
  // (and over as soon as it falls below your hands, not after the whole juggle window)
  assert.ok(lastT - run.fumbleT < C.juggle - 0.1, `down after ${(lastT - run.fumbleT).toFixed(2)} s`);
  assert.equal(g.timeScaleTarget, 1, 'out of slow motion');
  assert.ok(z < 0.42 && z > 0.42 - C.bodyR - 0.3, `at z ${z}`);
  assert.equal(r, 'dropped');
  assert.ok(b.vel.z < 0, 'it comes back off you');
});

test('the close catch\'s ring on the turf: in line with the catch point from your eye, in sight', () => {
  const g = fakeGame(), run = new CatchRun(g, SPEC, 0, { view: false });
  g.input.headPose = { p: new THREE.Vector3(0, 1.62, 0.42) };
  run.update(0.3, Object.assign(g.ball, { pos: new THREE.Vector3(0, 1.25, -5), vel: new THREE.Vector3(0, 0, 20) }));
  const m = g.catchMarker.position, e = g.input.headPose.p;
  assert.ok(g.catchMarker.visible && Math.abs(m.y - 0.012) < 1e-9);
  // the catch point lies on the line from your eye to the ring
  const k = (e.y - SPEC.y) / (e.y - m.y);
  assert.ok(Math.hypot(e.x + (m.x - e.x) * k - SPEC.x, e.z + (m.z - e.z) * k - SPEC.z) < 0.02);
  // and the ring is in front of you, well inside a 96 degree view looking at the catch point
  const down = Math.atan2(e.y - m.y, Math.hypot(m.x - e.x, m.z - e.z)) * 180 / Math.PI, look = Math.atan2(e.y - SPEC.y, Math.abs(e.z - SPEC.z)) * 180 / Math.PI;
  assert.ok(down - look < 40, `ring ${down.toFixed(0)} deg down, catch point ${look.toFixed(0)}`);
});

test('segDist: the ball\'s path this frame, not only where it ended up', () => {
  assert.ok(Math.abs(segDist(0, 0, -1, 0, 0, 1, 0.1, 0, 0) - 0.1) < 1e-9);
  assert.ok(Math.abs(segDist(0, 0, -1, 0, 0, -0.5, 0, 0, 0) - 0.5) < 1e-9);
});

// ---------------------------------------------------------------- practice
test('practice: seeded and deterministic', () => {
  const a = practiceSet(1234, 'mixed', 'medium'), b = practiceSet(1234, 'mixed', 'medium'), c = practiceSet(99, 'mixed', 'medium');
  assert.equal(a.length, SET_BALLS);
  assert.deepEqual(a.map((x) => [x.kind, x.stand, x.vel]), b.map((x) => [x.kind, x.stand, x.vel]));
  assert.notDeepEqual(a.map((x) => x.vel), c.map((x) => x.vel));
  assert.ok(new Set(a.map((x) => x.kind)).size >= 3, 'mixed is mixed');
});

test('practice: every ball reaches the player on the full, in reach, inside the rope', () => {
  for (const level of Object.keys(LEVELS)) {
    for (const drill of ['ring', 'deep', 'steepler', 'rope', 'mixed']) {
      for (const seed of [3, 17, 2024]) {
        for (const p of practiceSet(seed, drill, level, SET_BALLS, 1.62)) {
          const s = p.spec, tag = `${level} ${drill} ${seed} ${p.kind}`;
          const S = flight(p.vel, { x: 0.05, y: 0.62, z: -1.95 }, s.tArrive + 0.05, 1 / 240);
          const q = at(S, s.tArrive);
          assert.ok(S.filter((x) => x.t <= s.tArrive).every((x) => x.bouncesSinceBat === 0), `${tag}: on the full`);
          assert.ok(Math.hypot(q.x - s.x, q.y - s.y, q.z - s.z) < 0.1, `${tag}: through the catch point`);
          assert.ok(S.filter((x) => x.t <= s.tArrive).every((x) => groundDistance(x.x, x.z) < R), `${tag}: never over the rope`);
          // in reach of where you stand: standOff in front of you (a wide one: that far to the side as well;
          // over the shoulder: shoulderOff ahead, shoulderSide across), knee to overhead
          const off = p.over ? Math.hypot(C.shoulderOff, C.shoulderSide) : Math.hypot(C.standOff, p.wide || 0);
          assert.ok(Math.abs(Math.hypot(s.stand.x - s.x, s.stand.z - s.z) - off) < 1e-6, tag);
          if (p.wide) assert.ok(Math.abs(p.wide) >= 0.45 && Math.abs(p.wide) <= 0.65 && p.kind === 'ring', tag);
          assert.ok(s.y >= 0.6 && s.y <= 1.62 + C.reachUp, `${tag}: at ${s.y.toFixed(2)} m`);
          assert.ok(groundDistance(s.stand.x, s.stand.z) <= R - C.ropeIn + 1e-6, `${tag}: inside the rope`);
          assert.ok(s.tStart >= 0 && s.tStart < s.tArrive, tag);
          if (p.kind !== 'ring') assert.equal(s.kind, 'sky', tag);
          if (p.kind === 'rope') assert.ok(s.rope, tag);
        }
      }
    }
  }
});

test('practice: the batter\'s swing for each ball is built (the figure you watch hit it)', () => {
  const ai = new AIBatter(), cp = new CatchPractice({ aiBatter: ai, rng: () => 0.5 }, { drill: 'mixed', seed: 7 });
  for (const p of practiceSet(7, 'mixed', 'medium')) {
    cp.ball = p;
    cp.planSwing(2.0);
    assert.ok(ai.plan && ai.plan.shot, p.kind);
    assert.ok(Number.isFinite(ai.plan.omega) && ai.plan.omega > 0 && Math.abs(ai.plan.Tc - 2.0) < 1e-9, `${p.kind}: a swing through contact`);
  }
});

test('practice: Mixed deals every kind in turn, shuffled, never the same twice running', () => {
  for (const seed of [1, 2, 3, 1234, 99]) {
    const set = practiceSet(seed, 'mixed', 'medium').map((p) => p.kind);
    const n = {}; for (const k of set) n[k] = (n[k] || 0) + 1;
    assert.deepEqual(Object.values(n).sort(), [2, 2, 3, 3], `${seed}: ${set}`);
    for (let i = 1; i < set.length; i++) assert.notEqual(set[i], set[i - 1], `${seed}: ${set}`);
  }
  assert.deepEqual(drillKinds('rope', 3, Math.random), ['rope', 'rope', 'rope']);
});

test('over the shoulder: a skier a ring fielder runs back for is taken facing the way it goes, up in front of the face', () => {
  // (hit up over mid-off's head: he stood 8 m short of where it comes down, 2 m off its line)
  const S = flight({ x: 5, y: 22, z: -16 });
  let land = S.findIndex((s) => s.bouncesSinceBat > 0);
  const q = S.find((s) => s.vy < 0 && s.y < 1.62), hv = Math.hypot(q.vx, q.vz);
  const from = { x: q.x - q.vx / hv * 8 + q.vz / hv * 2, z: q.z - q.vz / hv * 8 - q.vx / hv * 2 };
  const c = chooseCatch(S, { planT: S[land - 1].t - 0.6, bat: BAT, eyeY: 1.62, from, react: CONFIG.field.fielderReaction });
  assert.ok(c && c.kind === 'sky' && c.over, `over the shoulder: ${JSON.stringify(c && { kind: c.kind, over: c.over })}`);
  // the take: up in front of the face (eye height), shoulderOff ahead of the eyes, a little to the side it comes over
  assert.ok(Math.abs(c.y - (1.62 + C.shoulderUp)) < 0.3, `taken at ${c.y.toFixed(2)} m`);
  const ax = c.x - c.stand.x, az = c.z - c.stand.z, ahead = ax * c.face.x + az * c.face.z, across = ax * -c.face.z + az * c.face.x;
  assert.ok(Math.abs(ahead - C.shoulderOff) < 1e-6 && Math.abs(Math.abs(across) - C.shoulderSide) < 1e-6, `${ahead.toFixed(2)} ahead, ${across.toFixed(2)} across`);
  assert.equal(Math.sign(across), c.over, 'the take on the side of the shoulder it comes over');
  // facing the way it goes (away from the bat), turned shoulderTurn toward the side he came from
  const dot = c.face.x * c.dir.x + c.face.z * c.dir.z;
  assert.ok(Math.abs(Math.acos(Math.min(1, dot)) - C.shoulderTurn) < 1e-6);
  // at the cut it is behind your shoulders, up in the sky: you turn your head to find it (the ball finder's
  // arrow) -- just behind, under 100 deg of head turn (REVIEW17 C2), not over your back
  const b0 = at(S, c.tStart), bx = b0.x - c.stand.x, bz = b0.z - c.stand.z, cb = (bx * c.face.x + bz * c.face.z) / Math.hypot(bx, bz);
  assert.ok(cb < 0 && cb > -0.35, `behind you as the view cuts (${(Math.acos(cb) * 180 / Math.PI).toFixed(0)} deg)`);
  // a fair one still: watched long enough, inside the rope, where he could have got to
  assert.ok(skyReal(c.tArrive, c.tStart) >= C.minReal);
  assert.ok(groundDistance(c.stand.x, c.stand.z) <= R - C.ropeIn);
  // the same ball to a man stood under it already (no run back): the usual skier, facing it
  const d = chooseCatch(S, { planT: S[land - 1].t - 0.6, bat: BAT, eyeY: 1.62, from: { x: c.x, z: c.z }, react: CONFIG.field.fielderReaction });
  assert.ok(d && d.kind === 'sky' && !d.over);
});

test('practice: High skiers include ones over the shoulder, Ring catches ones wide of you', () => {
  let over = 0, wide = 0, n = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    for (const p of practiceSet(seed, 'deep', 'medium')) { n++; if (p.over) { over++; assert.ok(p.spec.over === 1 || p.spec.over === -1); assert.equal(p.spec.kind, 'sky'); } }
    for (const p of practiceSet(seed, 'ring', 'medium')) if (p.wide) wide++;
  }
  assert.ok(over >= 0.25 * n && over <= 0.55 * n, `${over} of ${n} over the shoulder`);
  assert.ok(wide >= 0.15 * n && wide <= 0.45 * n, `${wide} of ${n} wide`);
});

test('a low one (round 20): when no take at a crouch or above is fair, the fielder\'s take down by his boots is yours (low), never under C.lowTake', () => {
  // (driven flat and dipping: it is under 0.5 m before the man at mid-on could be there -- his own take is a dive forward)
  const S = flight({ x: 0, y: 1.6, z: -21 });
  const land = S.find((s) => s.bouncesSinceBat > 0);
  const c = chooseCatch(S, { planT: 0.6, bat: BAT, eyeY: 1.62, from: { x: 0, z: land.z + 0.5 }, react: CONFIG.field.fielderReaction });
  assert.ok(c && c.kind === 'close' && c.low, JSON.stringify(c));
  assert.ok(c.y >= C.lowTake && c.y < C.takeLow, `taken at ${c.y.toFixed(2)} m`);
  // (one at a crouch is not called low)
  const hi = chooseCatch(flight({ x: 0, y: 4, z: -21 }), { planT: 0.6, bat: BAT, eyeY: 1.62, from: { x: 0, z: -14 }, react: CONFIG.field.fielderReaction });
  assert.ok(hi && !hi.low, JSON.stringify(hi));
  // (a ball that never comes off the turf by C.lowTake is still no chance)
  const C0 = { ...C, lowTake: C.takeLow };
  assert.equal(chooseCatch(S, { planT: 0.6, bat: BAT, eyeY: 1.62, from: { x: 0, z: land.z + 0.5 }, react: CONFIG.field.fielderReaction, C: C0 }), null);
});

test('over the shoulder (REVIEW16 C2, REVIEW17 C2): from the cut to the take the ball never asks for more than 100 degrees of head turn from the way you are put to face', () => {
  let worst = 0, n = 0;
  for (let seed = 1; seed <= 12; seed++) for (const lv of ['easy', 'medium', 'hard']) for (const b of practiceSet(seed, 'deep', lv)) {
    if (!b.over) continue;
    n++;
    const S = flight(b.vel, CONTACT), sp = b.spec, fa = Math.atan2(sp.face.x, sp.face.z);
    for (const s of S) {
      if (s.t < sp.tStart || s.t > sp.tArrive) continue;
      const dx = s.x - sp.stand.x, dz = s.z - sp.stand.z;
      if (Math.atan2(s.y - 1.62, Math.hypot(dx, dz)) > 65 * Math.PI / 180) continue;     // (looking up, not round)
      let d = Math.atan2(dx, dz) - fa; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      worst = Math.max(worst, Math.abs(d) * 180 / Math.PI);
    }
  }
  assert.ok(n > 30 && worst <= 100, `${n} balls, the most head turn ${worst.toFixed(0)} deg`);
});
