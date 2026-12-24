// Coming down the pitch (trigger / Shift) and moving across the crease (stick / arrow keys): the game carries you, and your
// figure goes there on his feet -- front foot, the back one up past it, the front one on into the stroke -- kneels for a sweep
// only once he is there, and after a hit stays where he met the ball through the follow-through before he walks back. On a
// monitor the mouse's bat, the first-person camera and the sweep's height go with you. The parts that need three.js are
// skipped without it (npm install).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Footwork, FEET } from '../src/render/footwork.js';
import { CONFIG } from '../src/config.js';
import { Vec3, Quat, Pose } from '../src/physics/math.js';

let THREE = null, Game = null, BattingSession = null, releasePath = null;
try {
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  THREE = await import('three');
  ({ Game } = await import('../src/game/game.js'));
  ({ BattingSession, releasePath } = await import('../src/game/batting.js'));
} catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';
const DT = 1 / 72, B = CONFIG.bat;

// The feet alone, the game taking your head along at `speed` to `to(t)` (m down the pitch, +): per frame the feet and the head.
function carried(to, T, speed = B.advanceSpeed, extra = {}) {
  const fw = new Footwork(), out = [];
  let gone = 0;
  for (let i = 0; i * DT < T; i++) {
    const t = i * DT, was = gone, want = to(t);
    gone += Math.max(-speed * DT, Math.min(speed * DT, want - gone));
    const v = Math.abs(gone - was) / DT, hz = -1.05 - gone;
    const o = fw.update(DT, { hx: -0.25, hz, crouch: 0.05, quiet: 0, engage: 0, pat: null, kneel: 0, maxStride: 1, stumpsZ: 0, carried: v > 0.8 ? 1 : 0, left: want - gone, vx: 0, vz: gone === want ? 0 : (was - gone) / DT, ...extra });
    out.push({ t, hz, L: { ...o.L }, R: { ...o.R }, steps: o.steps, v });
  }
  return out;
}
const mid = (o) => (o.L.z + o.R.z) / 2;
function planted(out, what) {
  for (let i = 1; i < out.length; i++) for (const sd of ['L', 'R']) {
    const a = out[i - 1][sd], b = out[i][sd];
    if (!a.moving && !b.moving) assert.ok(Math.hypot(b.x - a.x, b.z - a.z) < 1e-9, `${what}: a planted foot slides at ${out[i].t.toFixed(2)} s`);
    assert.ok(Math.hypot(b.x - a.x, b.z - a.z) < 0.22, `${what}: a foot goes ${(Math.hypot(b.x - a.x, b.z - a.z) * 100).toFixed(0)} cm in a frame at ${out[i].t.toFixed(2)} s`);
  }
}

test('down the pitch at a run: the front foot, the back one up past it, the front one on, there as your head is', () => {
  const out = carried((t) => (t > 0.3 ? B.advanceDistance : 0), 1.6);
  planted(out, 'down the pitch');
  const first = { L: out.findIndex((o) => o.L.moving), R: out.findIndex((o) => o.R.moving) };
  assert.ok(first.L >= 0 && first.L < first.R, 'the front foot goes first');
  const past = out.filter((o) => o.R.z < o.L.z);
  assert.ok(past.length > 3 && past.length < 28, `the back foot goes up past the front one (${past.length} frames)`);
  for (const o of out) assert.ok(Math.abs(mid(o) - o.hz) < 0.35, `his feet are under him: ${(mid(o) - o.hz).toFixed(2)} m off at ${o.t.toFixed(2)} s`);
  // (behind it, not through it)
  for (const o of out) assert.ok(Math.hypot(o.L.x - o.R.x, o.L.z - o.R.z) > 0.1, `his feet are ${(Math.hypot(o.L.x - o.R.x, o.L.z - o.R.z) * 100).toFixed(0)} cm apart at ${o.t.toFixed(2)} s`);
  const b = out[out.length - 1], there = out.findIndex((o) => o.t > 0.35 && o.v < 0.1);
  assert.equal(b.steps, 3, 'three steps, and none after them');
  assert.ok(Math.abs(b.L.z - (b.hz - FEET.front)) < 0.02 && Math.abs(b.R.z - (b.hz + FEET.back)) < 0.02, 'in his stance there');
  assert.ok(out.slice(there + 8).every((o) => !o.L.moving && !o.R.moving), 'planted within a tenth of a second of getting there');
});

test('turned back, or let go half way: he steps back, back foot first, and is in his stance again; a short way is two steps', () => {
  const back = carried((t) => (t > 0.2 && t < 1 ? B.advanceDistance : 0), 2.2);
  planted(back, 'back');
  const from = back.findIndex((o) => o.t >= 1), L = back.findIndex((o, i) => i > from && o.L.moving), R = back.findIndex((o, i) => i > from && o.R.moving);
  assert.ok(R > 0 && R < L, 'the back foot goes first');
  const half = carried((t) => (t > 0.2 && t < 0.42 ? B.advanceDistance : 0), 1.6);
  planted(half, 'half way');
  for (const [what, out] of [['back', back], ['half way', half]]) {
    const b = out[out.length - 1];
    assert.ok(out.every((o) => Math.abs(mid(o) - o.hz) < 0.4), `${what}: his feet stay under him`);
    assert.ok(b.R.z - b.L.z > FEET.minApart && b.L.z < b.hz + 0.06 && b.R.z > b.hz, `${what}: the stance (${(b.L.z - b.hz).toFixed(2)}, ${(b.R.z - b.hz).toFixed(2)})`);
  }
  const short = carried((t) => (t > 0.2 ? 0.5 : 0), 1.2);
  planted(short, 'a short way');
  assert.equal(short[short.length - 1].steps, 2);
  // (saved and loaded on the way it goes on the same: the replay's re-solve starts from saved states)
  const a = new Footwork(), c = new Footwork();
  const go = (fw, k) => { const o = fw.update(DT, { hx: -0.25, hz: -1.05 - 0.05 * k, crouch: 0, quiet: 0, engage: 0, kneel: 0, maxStride: 1, stumpsZ: 0, carried: 1, left: 1.6 - 0.05 * k, vx: 0, vz: -3.6 }); return [o.L.x, o.L.y, o.L.z, o.R.x, o.R.y, o.R.z]; };
  for (let k = 1; k < 12; k++) go(a, k);
  c.load(JSON.parse(JSON.stringify(a.save())));
  for (let k = 12; k < 32; k++) assert.deepEqual(go(a, k), go(c, k));
});

// ---- the session: the game carries you
function session(over = {}) {
  const g = {
    simTime: 10, realDt: DT, rigOffset: { x: 0, z: 0 }, settings: {}, say() {}, playerBat: {}, playerBatProvider: {}, runs: {}, ui: { prompt() {} }, world: { ball: { padded: false, active: true, batted: false, pos: { x: 0, y: 1, z: -10 } } },
    setRigOffset(x, z) { g.rigOffset.x = x; g.rigOffset.z = z; },
    input: { xr: false, desktop: { side: 0, ballY: 0.6 }, left: { stick: { x: 0, y: 0 }, buttons: { a: {} }, connected: false }, right: { buttons: { trigger: { pressed: false }, squeeze: { pressed: false }, a: {} }, connected: true, angVel: new Vec3() } },
  };
  const s = Object.assign(Object.create(BattingSession.prototype), { game: g, state: 'live', crease: { x: 0, z: 0 }, advance: 0, hit: null, byes: null, lbw: { active: false }, field: null, ...over });
  s.step = (n = 1) => { for (let i = 0; i < n; i++) { g.simTime += DT; s.handleInput(g.input); } };
  return { g, s };
}

test('after a hit down the pitch you stay where you met it through the follow-through, then walk back; after a miss, back at once', { skip }, () => {
  const { g, s } = session(), trigger = g.input.right.buttons.trigger;
  trigger.pressed = true; s.step(10);
  assert.ok(Math.abs(s.advance - 10 * DT * B.advanceSpeed) < 1e-9 && g.rigOffset.z === -s.advance, 'taken down the pitch');
  s.step(40);
  assert.equal(s.advance, B.advanceDistance);
  s.hit = { t: g.simTime };                      // (hit: the trigger no longer holds you there)
  s.step(Math.floor((B.advanceStay - 0.02) / DT));
  assert.equal(s.advance, B.advanceDistance, `he stays there ${B.advanceStay} s`);
  s.step(4); const from = s.advance; s.step(36);
  assert.ok(Math.abs(from - s.advance - 36 * DT * B.advanceReturn) < 1e-6, 'and walks back');
  s.step(100); assert.equal(s.advance, 0);
  const m = session(); m.g.input.right.buttons.trigger.pressed = true; m.s.step(60);
  m.g.input.right.buttons.trigger.pressed = false; m.s.step(18);
  assert.ok(Math.abs(B.advanceDistance - m.s.advance - 18 * DT * B.advanceSpeed) < 1e-6, 'let go before it is hit: back as fast as he came');
});

test('on a monitor the sweep is aimed at the height the ball has where you meet it, down the pitch too', { skip }, async () => {
  const { machineDelivery } = await import('../src/physics/bowlingMachine.js'), { makeRng } = await import('../src/physics/math.js'), { crossingAtZ } = await import('../src/physics/trajectory.js');
  const P = releasePath(machineDelivery({ paceKmh: 78, length: 4.2, line: 0, spinType: 'leg', spinAmount: 0.6 }, makeRng(5)));
  const { g, s } = session({ incoming: P.pred, sweepFrom: 0 });
  g.input.desktop.ballY = P.sweepY;
  s.step(20);
  assert.equal(g.input.desktop.ballY, P.sweepY, 'in the crease: where it was');
  g.input.right.buttons.trigger.pressed = true; s.step(60);
  const at = crossingAtZ(P.pred, -2.2 - B.advanceDistance).y;
  assert.ok(Math.abs(at - P.sweepY) > 0.05, 'this one is at another height there');
  assert.ok(Math.abs(g.input.desktop.ballY - at) < 0.04, `aimed at ${g.input.desktop.ballY.toFixed(2)} m, the ball ${at.toFixed(2)}`);
});

test('on a monitor the bat is told when no ball can be met any more: past you, however far down the pitch you are, hit, or not bowled yet', { skip }, () => {
  const { g, s } = session(), D = g.input.desktop, gone = (z) => { g.world.ball.pos.z = z; s.step(); return D.gone; };
  assert.ok(!gone(-10) && !gone(-1.3) && gone(-0.9), 'at the crease');
  g.input.right.buttons.trigger.pressed = true; s.step(60);
  assert.ok(!gone(-3.5) && gone(-1.3), 'a stride and a half down the pitch');
  s.hit = { t: g.simTime }; assert.ok(gone(-3.5), 'hit'); s.hit = null; assert.ok(!gone(-3.5));
  s.state = 'idle'; assert.ok(gone(-10), 'none on its way');
});

// ---- the monitor: the bat and the camera
test('on a monitor the bat goes with you across the crease and down the pitch; a controller\'s is in the rig already', { skip }, () => {
  const mk = (xr) => Object.setPrototypeOf({
    input: { xr, right: { connected: true, tracked: true, gripPose: new Pose(new Vec3(0.1, 1.0, -1.2), new Quat(0, 0, 0, 1)) } }, end: 'batting', rigOffset: { x: 0.3, z: -1.6 },
    batMesh: new THREE.Object3D(), calibration: new Quat(0, 0, 0, 1), settings: {}, rigDrop: 0, rig: { position: { y: 0 } },
  }, Game.prototype);
  const pc = mk(false), xr = mk(true);
  pc.poseBatMesh(); xr.poseBatMesh();
  assert.ok(Math.abs(pc.batMesh.position.x - 0.4) < 1e-9 && Math.abs(pc.batMesh.position.z + 2.8) < 1e-9, `the mouse's bat at ${pc.batMesh.position.toArray().map((v) => v.toFixed(2))}`);
  assert.ok(Math.abs(xr.batMesh.position.x - 0.1) < 1e-9 && Math.abs(xr.batMesh.position.z + 1.2) < 1e-9);
});

test('the monitor\'s first-person camera: goes with you, and down for a sweep once your figure is off his feet', { skip }, () => {
  let sweep = 0;
  const g = Object.setPrototypeOf({
    input: { xr: false, desktop: { batHand: new Vec3(), bowlShoulder: new Vec3() } }, camera: new THREE.PerspectiveCamera(), rig: new THREE.Group(), desktopView: 1, end: 'batting', rigOffset: { x: 0, z: 0 }, state: 'play', ui: { menuOpen: false, setHudPose() {}, deskPlace() {} },
    settings: { sweepDrop: true, guardX: -0.05 }, session: { isBowling: false, sweepDrop: () => sweep }, playerBody: { st: { walk: 0 } },
  }, Game.prototype);
  const look = () => new THREE.Vector3(0, 0, -1).applyQuaternion(g.camera.quaternion), step = (n) => { for (let i = 0; i < n; i++) g.deskEyes(DT); };
  g.placeDesktopCamera();
  const at = g.camera.position.clone(), way = look();
  assert.ok(at.distanceTo(new THREE.Vector3(-0.42, 1.62, -0.85)) < 1e-9 && way.angleTo(new THREE.Vector3(0.67, -0.27, -18.15).normalize()) < 1e-6, 'where it always was');
  g.setRigOffset(0.3, -1.6);
  assert.ok(g.camera.position.distanceTo(at.clone().add(new THREE.Vector3(0.3, 0, -1.6))) < 1e-9 && look().angleTo(way) < 1e-6, 'goes with you, looking the same way');
  sweep = 1; g.playerBody.st.walk = 1; step(30);
  assert.equal(g.camera.position.y, 1.62, 'still up while he is on his way');
  g.playerBody.st.walk = 0; const ys = []; for (let i = 0; i < 30; i++) { step(1); ys.push(g.camera.position.y); }
  assert.ok(ys[17] < 1.25 && ys[17] > 1.1 && look().y < way.y - 0.08, `down to ${ys[17].toFixed(2)} m, looking down`);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] <= ys[i - 1] + 1e-9 && ys[i - 1] - ys[i] < 0.06, 'smoothly');
  sweep = 0; step(40);
  assert.ok(Math.abs(g.camera.position.y - 1.62) < 1e-9 && look().angleTo(way) < 1e-6, 'and up again');
  g.settings.sweepDrop = false; sweep = 1; step(30);
  assert.equal(g.camera.position.y, 1.62, 'Settings -> Sweep view drop off: it stays');
});
