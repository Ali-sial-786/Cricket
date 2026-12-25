import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vec3, makeRng } from '../src/physics/math.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { predict } from '../src/physics/trajectory.js';
import { Runs } from '../src/game/running.js';
import { CONFIG } from '../src/config.js';
import { FieldController } from '../src/game/fieldController.js';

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
  g.beginViewOverride = (x, z) => { g.viewOverride = { x, z }; head.x = x; head.z = z; };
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
    B.fc.updateCatch(1.021); assert.equal(c.state, 'live'); assert.deepEqual({ ...B.g.viewOverride }, at);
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
