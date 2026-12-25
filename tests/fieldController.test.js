import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vec3, makeRng } from '../src/physics/math.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { predict } from '../src/physics/trajectory.js';
import { Runs } from '../src/game/running.js';
import { CONFIG } from '../src/config.js';
import { FieldController } from '../src/game/fieldController.js';
import { Legs } from '../src/game/catchMove.js';
import { WAYS } from './catchRunner.js';

// The least of a game a FieldController's hit and ball-dead paths read.
function stubGame() {
  const actor = () => ({ pos: new Vec3(-0.4, 0, -1.1), heading: 0, speed: 0, visible: true });
  return {
    settings: { difficulty: 'medium' }, rng: makeRng(7), runs: new Runs(), crew: { ballDead() {}, pending: null },
    figures: { bowler: { actor: actor() } }, input: { headPose: { p: new Vec3(-0.1, 1.5, -1.2) }, xr: false },
    batterView: { runnerOnly: true, actor: actor() }, nonStrikerView: { visible: true, actor: { pos: new Vec3(-2.4, 0, -19) } },
    aiBatter: { aggression: 0.4 }, simTime: 0,
  };
}

test('a bat contact after the ball is dead (it came back off the broken stumps onto your bat) starts no runs and no chase', () => {
  const g = stubGame();
  const fc = new FieldController(g, { playerBatting: true });
  fc.logic.walkIn();                       // a delivery under way
  fc.huddleOn = false;                     // (the huddle round the bowler needs his whole figure: not this stub's business)
  fc.ballDead({ wicket: 'bowled' });       // bowled: dead
  const world = new PhysicsWorld();
  world.launch({ pos: new Vec3(-0.2, 0.4, -0.6), vel: new Vec3(3, 2, -8) });
  world.ball.batted = true; world.ball.bouncesSinceBat = 0;
  fc.onHit(world.ball, 1.0, predict(world.ball, { maxTime: 6 }));
  assert.equal(g.runs.active, false, 'no runs begun on a dead ball');
  assert.equal(fc.logic.dead, true, 'the ball stays dead');
  assert.ok(!fc.logic.fielders.some((f) => f.state === 'chase'), 'nobody chases it');
});

test('a live hit still begins the run and the chase', () => {
  const g = stubGame();
  const fc = new FieldController(g, { playerBatting: true });
  fc.logic.walkIn();
  const world = new PhysicsWorld();
  world.launch({ pos: new Vec3(-0.2, 0.8, -1.6), vel: new Vec3(8, 1, -20) });
  world.ball.batted = true; world.ball.bouncesSinceBat = 0;
  fc.onHit(world.ball, 1.0, predict(world.ball, { maxTime: 6 }));
  assert.equal(g.runs.active, true);
  assert.ok(fc.logic.fielders.some((f) => f.state === 'chase'));
});

test('the AI striker plays his shot before he runs: off once he has finished it, sooner off a block or a push, at once for byes', () => {
  const F = CONFIG.field;
  assert.ok(F.setOffSoft >= 0.2 && F.setOff > F.setOffSoft && F.setOff < 0.6, 'time to finish it, not so long that the run is gone');
  for (const [shot, opts, wait] of [[{ type: 'drive' }, undefined, F.setOff], [{ type: 'pull' }, undefined, F.setOff], [{ type: 'defend' }, undefined, F.setOffSoft], [{ type: 'backdef' }, undefined, F.setOffSoft],
    [{ type: 'defend', push: true }, undefined, F.setOffSoft], [null, { byes: true }, 0]]) {
    const g = stubGame();
    g.batterView.runnerOnly = false; g.aiBatter.plan = shot && { shot };
    const fc = new FieldController(g, { playerBatting: false });
    fc.logic.walkIn();
    const world = new PhysicsWorld();
    world.launch({ pos: new Vec3(-0.2, 0.8, -1.6), vel: new Vec3(6, 1, -9) });
    world.ball.batted = true; world.ball.bouncesSinceBat = 0;
    fc.onHit(world.ball, 1.0, predict(world.ball, { maxTime: 6 }), opts);
    assert.ok(Math.abs(fc.goAt - (1 + wait)) < 1e-9, `${shot ? shot.type : 'byes'}: off ${(fc.goAt - 1).toFixed(2)} s after`);
  }
});

// A chance of yours at slip, off your bowling, on a monitor or in the headset: the view cuts to where you stand.
function atSlip(xr) {
  const g = stubGame(), said = [], mesh = () => ({ visible: false, position: new Vec3(), scale: { setScalar() {} }, rotation: { set() {} }, material: { opacity: 0 } });
  Object.assign(g, { ui: { prompt: (s) => said.push(s) }, say() {}, sample: () => true, cheer() {}, crowdReact() {}, clock: 0, timeScaleTarget: 1, catchMarker: mesh(), ropeMarker: mesh(), catchSky: null, desktopView: 0, standEye: 1.62, viewOverride: null });
  const home = new Vec3(0.4, 1.6, -19.7), head = g.input.headPose.p; head.copy(home); g.input.xr = xr; g.input.headRef = { p: new Vec3(0, 1.6, 0) };
  const hand = () => ({ connected: true, gripPose: { p: Object.assign(new Vec3(0, 0.3, 20), { distanceTo(o) { return Math.hypot(this.x - o.x, this.y - o.y, this.z - o.z); } }), q: { x: 0, y: 0, z: 0, w: 1 } }, pulse() {} });
  g.input.left = hand(); g.input.right = hand(); g.playerHands = () => [{ x: 0, y: 0.3, z: 20 }];
  g.cuts = 0; g.beginViewOverride = (x, z) => { g.cuts++; g.viewOverride = { x, z }; head.x = x; head.z = z; };
  g.endViewOverride = () => { g.viewOverride = null; head.copy(home); };
  const fc = new FieldController(g, { bowlerFields: false, playerBatting: false }); fc.logic.walkIn(); fc.playerSpot = () => ({ x: head.x, z: head.z });
  const world = g.world = new PhysicsWorld();
  const off = (p, v, t) => { world.launch({ pos: p, vel: v }); const b = world.ball; b.batted = true; b.bouncesSinceBat = 0; g.clock = t; fc.onHit(b, t, predict(b, { maxTime: 6 })); return b; };
  return { g, fc, said, off, world, home };
}

test('a catch that comes off the batter while you are at it: yours still if it comes to where you stand, else back you go', () => {
  for (const xr of [true, false]) {
    const A = atSlip(xr), { g, fc } = A;
    A.off(new Vec3(0.15, 0.9, -1.2), new Vec3(1.6, 1.4, 21), 1.0);
    const first = fc.catch; assert.ok(first && !first.ret && first.spec.stand.z > 1, 'an edge to slip: yours');
    fc.updateCatch(1.0 + first.spec.tStart + 0.001); assert.ok(g.viewOverride && fc.catch.state === 'live', 'and there you are');
    // it touches his pad and goes away to leg: gone, and you are back at your own end
    A.off(new Vec3(0.0, 0.5, -0.9), new Vec3(-9, 0.5, 6), 1.02);
    assert.equal(g.viewOverride, null, 'back where you were'); assert.equal(first.f.playerControlled, false); assert.ok(!fc.catch || fc.catch.f !== first.f); assert.equal(g.timeScaleTarget, 1); assert.equal(g.catchMarker.visible, false);
    assert.ok(A.said.some((s) => /no catch/.test(s)));

    // ...or it comes on to you, a little to one side: still a catch, where you stand, and the view goes back after it
    const B = atSlip(xr); B.off(new Vec3(0.15, 0.9, -1.2), new Vec3(1.6, 1.4, 21), 1.0);
    const was = B.fc.catch; B.fc.updateCatch(1.0 + was.spec.tStart + 0.001); const at = { ...B.g.viewOverride };
    B.off(new Vec3(0.2, 1.0, -0.8), new Vec3(1.5, 1.8, 19), 1.02);
    const c = B.fc.catch; assert.ok(c && c !== was && !c.ret && c.f === was.f && c.f.playerControlled, 'the same man'); assert.deepEqual({ ...B.g.viewOverride }, at, 'no second cut');
    B.fc.updateCatch(1.021); assert.equal(c.state, 'live'); assert.deepEqual({ ...B.g.viewOverride }, at); assert.equal(B.g.cuts, 1, 'put there once');
    B.world.ball.active = false; B.fc.updateCatch(1.5); assert.equal(c.state, 'done'); assert.ok(B.fc.restoreViewAt > 0, 'and the view goes back');
    B.g.clock = B.fc.restoreViewAt + 0.01; B.fc.endCatchView(); assert.equal(B.g.viewOverride, null);
  }
});

test('caught and bowled, and it touches his pad on the way back to you: gone, with its mark and its slow motion', () => {
  const A = atSlip(true), { g, fc } = A;
  A.off(new Vec3(0.1, 0.9, -1.2), new Vec3(0.3, 5.1, -21), 1.0);
  const c = fc.catch; assert.ok(c && c.ret && !c.run.view, 'straight back at you: yours, where you stand');
  fc.updateCatch(1.0 + c.spec.tStart + 0.001); assert.equal(c.state, 'live'); assert.ok(g.catchMarker.visible && g.timeScaleTarget < 1 && !g.viewOverride);
  A.off(new Vec3(0.1, 0.9, -3), new Vec3(-9, 0.4, 3), 1.2);
  assert.ok(!fc.catch); assert.equal(g.catchMarker.visible, false); assert.equal(g.timeScaleTarget, 1); assert.equal(c.f.playerControlled, false);
});

test('whatever became of a catch, you are back at your own end for the next ball', () => {
  const { g, fc, off, home } = atSlip(true);
  off(new Vec3(0.15, 0.9, -1.2), new Vec3(1.6, 1.4, 21), 1.0); fc.updateCatch(1.0 + fc.catch.spec.tStart + 0.001); assert.ok(g.viewOverride);
  fc.catch = null; fc.restoreViewAt = 0;                      // (lost on the way)
  fc.runs.reset(); g.crew.reset = () => {}; g.crew.asThemselves = () => {};
  fc.reset(); assert.equal(g.viewOverride, null); assert.equal(g.input.headPose.p.z, home.z);
  g.viewOverride = { scene: true }; fc.reset(); assert.ok(g.viewOverride, 'a scene’s view is the scene’s own business');
});

// ... or up in the air to a man of yours in the outfield, and off you go to it on your own legs (catchMove.js). hands: up to it, or by your hips;
// goes: you run (or stand there); late: s (real) before you do; dives: full length when you are told to.
function inTheDeep(v, { hands = true, goes = true, late = 0.5, dives = false, runCatch = true } = {}) {
  const A = atSlip(true), { g, fc, world } = A, L = fc.logic, head = g.input.headPose.p, H = 1 / 72, stick = { x: 0, y: 0 }, far = [], log = { apart: 0, before: null, dived: false };
  g.settings.runCatch = runCatch; g.legs = new Legs(); g.hint = () => {}; g.realDt = H; g.takeToLegs = () => { g.viewOverride.legs = true; g.legs.begin(); };
  for (const k of ['playerCaught', 'playerDropped', 'playerMissed']) { const was = L[k]; L[k] = function (...a) { log.end = k; return was.apply(this, a); }; }
  A.off(new Vec3(-0.2, 1, -1.2), v, 0);
  const c = fc.catch, b = world.ball;
  if (!c || c.ret) return null;
  const from = { x: c.f.pos.x, z: c.f.pos.z };
  for (let t = 0, real = 0; t < 9 && c.state !== 'done';) {
    const live = c.state === 'live', dt = (live ? g.timeScaleTarget : 1) * H, s = c.spec;
    if (live) {
      real += H;
      const yaw = Math.atan2(-(b.pos.x - head.x), -(b.pos.z - head.z)), G = c.run.way(t, yaw, { x: 0, z: 0 }), gx = G.x - head.x, gz = G.z - head.z, a = Math.atan2(-gx, -gz) - yaw, on = goes && real > late && Math.hypot(gx, gz) > 0.15;
      stick.x = on ? -Math.sin(a) : 0; stick.y = on ? -Math.cos(a) : 0;
      if (dives && c.run.diveNow) c.run.dive(t);
      if (s.legs) { g.legs.step(dt, H, stick, yaw, head, G, 0.6, WAYS); head.x += g.legs.dx; head.z += g.legs.dz; head.y = 1.6 - g.legs.drop; }
      const d = b.pos.distanceTo(head), k = hands && d < 1.6 ? Math.min(1, 0.95 / d) : 0;
      for (const [i, side] of ['left', 'right'].entries()) { const p = g.input[side].gripPose.p, o = i ? 0.09 : -0.09; if (k) p.set(head.x + (b.pos.x - head.x) * k + o, head.y + (b.pos.y - head.y) * k, head.z + (b.pos.z - head.z) * k); else p.set(head.x + o * 4, head.y - 0.95, head.z); }
      if (c.dive) { log.dived = true; log.dive = c.dive; }
    }
    t += dt; world.advanceTo(t); g.clock = t; g.simTime = t;
    fc.updateCatch(t); fc.asYou(dt, t);
    if (live && c.state === 'live' && !c.dive) { log.apart = Math.max(log.apart, Math.hypot(c.f.pos.x - head.x, c.f.pos.z - head.z)); assert.ok(c.f.you && fc.youAre === c.fi, 'he is you'); }
  }
  return { ...A, L, c, from, log, said: A.said.join(' | '), head };
}
const HIGH = [];
for (let a = -150; a < 180; a += 30) for (const [out, up] of [[17, 17], [21, 16]]) HIGH.push(new Vec3(Math.sin(a * Math.PI / 180) * out, up, -Math.cos(a * Math.PI / 180) * out));

test('one in the air in the outfield, off your bowling: you are that man, where he is, and run to it; caught, put down, or it falls safe', () => {
  let runs = 0;
  for (const v of HIGH) {
    const A = inTheDeep(v.clone());
    if (!A) continue;
    const { c, log, from, L, g } = A, s = c.spec, hyp = Math.hypot;
    // (from where he was, or as much nearer to it as it takes to be a fair one: he is up with you before you are there)
    assert.ok(s.legs && hyp(s.start.x - s.stand.x, s.start.z - s.stand.z) <= hyp(from.x - s.stand.x, from.z - s.stand.z) + 1e-6, 'from his own place, or nearer');
    if (s.gap < 3) continue;
    runs++;
    assert.match(A.said, /SKIER! {2}(Run|It is over your head)/);
    assert.ok(c.success && log.end === 'playerCaught' && /CAUGHT!|WHAT A CATCH!/.test(A.said) && L.outcome, `${v.x} ${v.z}: ${A.said}`);
    assert.ok(hyp(c.f.pos.x - A.head.x, c.f.pos.z - A.head.z) < 0.05, 'he has it where you have');
    assert.ok(log.apart < 6 && c.run.ran > s.gap * 0.8, `${log.apart.toFixed(1)} m from you, ran ${c.run.ran.toFixed(1)} of ${s.gap.toFixed(1)}`);
    if (runs > 1) continue;
    // your hands down: it is put down, and they run
    const D = inTheDeep(v.clone(), { hands: false });
    assert.ok(!D.c.success && D.log.end === 'playerDropped' && /Dropped…|Put down…/.test(D.said), D.said);
    assert.ok(!D.L.dead && !D.c.f.playerControlled && D.g.runs.active, 'and it is live');
    // you never went: it falls safe, and he goes after it
    const S = inTheDeep(v.clone(), { goes: false });
    assert.ok(!S.c.success && S.log.end === 'playerMissed' && /It falls safe/.test(S.said) && !S.L.dead && !S.c.f.playerControlled, S.said);
    // late off the mark, and full length for it: he goes down with you, and there is room for it (you are not in his way)
    let went = 0;
    for (let late = 1.2; late < 3.4; late += 0.2) { const F = inTheDeep(v.clone(), { late, dives: true }); if (F.log.dived) { went++; const D = F.log.dive; assert.ok(D.dive && D.lunge > 1 && D.held === F.c.success, JSON.stringify(D)); } }
    assert.ok(went, 'never went full length');
    // (Settings: stood where it comes down, as it was)
    const O = inTheDeep(v.clone(), { runCatch: false });
    assert.ok(!O.c.spec.legs && O.c.success && hyp(O.head.x - O.c.spec.stand.x, O.head.z - O.c.spec.stand.z) < 1e-9, O.said);
    void g;
  }
  assert.ok(runs >= 2, `${runs} to run to`);
});
