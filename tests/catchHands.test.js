// Your catching hands (render/catchHands.js, REVIEW12 #1): the ball held in one hand is where the catch
// puts it (catching.js CatchRun.hold(), 6 cm out along the controller), wrapped by the closed fingers
// without going through them; cupped in two, it lies against the palm.
// The figure tests need three.js (npm install); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';

let M = null;
async function load() {
  if (M) return M;
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  globalThis.fetch = async (url) => {
    const buf = fs.readFileSync(new URL(url));
    return { ok: true, status: 200, json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  };
  const humanoid = await import('../src/render/humanoid.js');
  await humanoid.loadAthlete(new URL('../', import.meta.url).href + 'assets/models/');
  const hands = await import('../src/render/catchHands.js');
  const { CatchRun } = await import('../src/game/catching.js');
  return (M = { hands, CatchRun, ch: new hands.CatchHands(new THREE.Scene()) });
}

test('the one-handed hold point is the catch\'s own (CatchRun.hold)', { skip }, async () => {
  const { hands, CatchRun } = await load();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, -0.7, 0.2));
  const grip = { connected: true, gripPose: { p: new THREE.Vector3(1, 1.3, -2), q } };
  const run = Object.create(CatchRun.prototype);
  Object.assign(run, { g: { input: { xr: true, right: grip, left: { connected: false, gripPose: { p: new THREE.Vector3(9, 9, 9), q: new THREE.Quaternion() } } } }, held: 'right', two: false, holdPos: new THREE.Vector3() });
  const h = run.hold();
  const want = new THREE.Vector3(hands.HOLD.x, hands.HOLD.y, hands.HOLD.z).applyQuaternion(q).add(grip.gripPose.p);
  assert.ok(h.distanceTo(want) < 1e-9, `hold ${h.toArray()} vs ${want.toArray()}`);
});

test('the hand closed round the ball: placed so it is at the hold point, touching the fingers and palm, through none of them', { skip }, async () => {
  const { hands, ch } = await load();
  const mesh = ch.hands[1].mesh, P = mesh.geometry.attributes.position, v = new THREE.Vector3();
  // (the ball's centre in the hand's frame lands on HOLD in grip space)
  const at = ch.b1.clone().applyQuaternion(mesh.quaternion).add(mesh.position);
  assert.ok(at.distanceTo(new THREE.Vector3(hands.HOLD.x, hands.HOLD.y, hands.HOLD.z)) < 1e-9);
  for (const [c, b] of [[hands.CURL.one, ch.b1], [hands.CURL.two, ch.b2]]) {
    let min = Infinity, touch = 0;
    for (let i = 0; i < P.count; i++) {
      hands.curlPoint(P.getX(i), P.getY(i), P.getZ(i), c, v);
      const d = v.distanceTo(b);
      min = Math.min(min, d);
      if (d < 0.036 + 0.01) touch++;
    }
    assert.ok(min >= 0.036, `curl ${c}: the ball goes ${(0.036 - min) * 1000} mm into the hand`);
    assert.ok(touch >= 30, `curl ${c}: only ${touch} points of the hand within 1 cm of the ball`);
  }
});

test('the fingers close on the take in the hand that has it, the other stays open; hidden after', { skip }, async () => {
  const { ch } = await load();
  const mk = (x) => ({ connected: true, gripPose: { p: new THREE.Vector3(x, 1.2, -0.4), q: new THREE.Quaternion() } });
  const input = { xr: true, left: mk(-0.1), right: mk(0.1) };
  const run = { held: null, two: false, holdPos: new THREE.Vector3() };
  for (let i = 0; i < 30; i++) ch.update(1 / 72, input, null, null, null);
  const open = ch.hands[1].curl.value;
  run.held = 'right';
  for (let i = 0; i < 30; i++) ch.update(1 / 72, input, run, null, null);
  assert.ok(ch.hands[1].curl.value > 0.95 && open < 0.5 && open > 0.25, `right: open ${open} -> ${ch.hands[1].curl.value}`);
  assert.ok(ch.hands[0].curl.value < 0.5, 'the other hand stays open');
  assert.ok(ch.hands[1].grip.position.distanceTo(input.right.gripPose.p) < 1e-9, 'one-handed: the hand is where the controller is');
  ch.hide();
  assert.equal(ch.hands[1].grip.visible, false);
});

// REVIEW13 #12: the forearm ran on from the wrist at a fixed turn, and at a take its faded end could lie
// over the ball (tinting it). It now goes from the wrist toward a guessed elbow (aimForearm): down and back
// toward your shoulder, never across your line of sight to the ball in your hand.
test('the forearm goes from the wrist toward your elbow, out of your line of sight to the ball', { skip }, async () => {
  const { hands, ch } = await load();
  const eye = new THREE.Vector3(0, 1.6, 0);
  const headPose = { p: eye.clone(), q: new THREE.Quaternion() };
  const poses = [
    { name: 'chest, ahead', p: [0.18, 1.2, -0.42], e: [0, 0, 0] },
    { name: 'low, at the knees', p: [0.2, 0.6, -0.35], e: [-0.9, 0, 0] },
    { name: 'high, over the head', p: [0.12, 2.05, -0.25], e: [1.2, 0, 0] },
    { name: 'wide, at the side', p: [0.55, 1.4, -0.2], e: [0.2, -1.0, 0] },
  ];
  const run = { held: 'right', two: false, holdPos: new THREE.Vector3() };
  for (const P of poses) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...P.e));
    const input = { xr: true, headPose, left: { connected: false, gripPose: { p: new THREE.Vector3(), q: new THREE.Quaternion() } }, right: { connected: true, gripPose: { p: new THREE.Vector3(...P.p), q } } };
    for (let i = 0; i < 5; i++) ch.update(1 / 72, input, run, null, null);
    const h = ch.hands[1], m = h.mesh, Pa = m.geometry.attributes.position, A = h.arm.value, v = new THREE.Vector3();
    m.updateMatrixWorld(true);
    const wrist = m.localToWorld(new THREE.Vector3()), ball = new THREE.Vector3(hands.HOLD.x, hands.HOLD.y, hands.HOLD.z).applyQuaternion(q).add(input.right.gripPose.p);
    const seg = ball.clone().sub(eye), sl = seg.length(); seg.normalize();
    let end = null, nearest = Infinity;
    for (let i = 0; i < Pa.count; i++) {
      if (Pa.getX(i) > -0.1) continue;
      v.set(Pa.getX(i), Pa.getY(i), Pa.getZ(i)).applyMatrix3(A);
      m.localToWorld(v);
      const t = v.clone().sub(eye).dot(seg);
      if (t > 0 && t < sl) nearest = Math.min(nearest, v.clone().sub(eye).sub(seg.clone().multiplyScalar(t)).length());
      if (Pa.getX(i) < -0.18 && !end) end = v.clone();
    }
    assert.ok(nearest > 0.045, `${P.name}: the forearm comes within ${(nearest * 100).toFixed(1)} cm of your line of sight to the ball`);
    // toward the shoulder (right, below and behind your eyes) more than the wrist is
    const sh = new THREE.Vector3(0.19, 1.36, 0.06);
    assert.ok(end.distanceTo(sh) < wrist.distanceTo(sh), `${P.name}: the forearm's end is no nearer your shoulder than the wrist`);
  }
});

test('the sweatbands take your team\'s trim (setSkin), off-white without one', { skip }, async () => {
  const { ch } = await load();
  const skin = new THREE.Color(0.6, 0.4, 0.3), trim = new THREE.Color(0.95, 0.75, 0.15);
  ch.setSkin(skin, trim);
  assert.ok(ch.band.value.equals(trim) && ch.material.every((m) => m.color.equals(skin)));
  ch.setSkin(skin);
  assert.ok(ch.band.value.r > 0.85 && ch.band.value.g > 0.85 && ch.band.value.b > 0.8);
});

test('at the ready the palms turn toward the ball as it comes, and back square once it is held (REVIEW14 #10)', { skip }, async () => {
  const { ch } = await load();
  const mk = (x) => ({ connected: true, gripPose: { p: new THREE.Vector3(x, 1.3, -0.4), q: new THREE.Quaternion() } });
  const input = { xr: true, headPose: { p: new THREE.Vector3(0, 1.6, 0), q: new THREE.Quaternion() }, left: mk(-0.12), right: mk(0.12) };
  const ball = { pos: new THREE.Vector3(0, 6, -0.6), active: true };
  const run = { held: null, two: false, holdPos: new THREE.Vector3(), g: { world: { ball } } };
  const palm = (h) => { h.grip.updateMatrixWorld(true); return new THREE.Vector3(0, 1, 0).applyQuaternion(h.mesh.getWorldQuaternion(new THREE.Quaternion())); };
  ch.update(1 / 72, input, null, null, null);
  for (let i = 0; i < 60; i++) ch.update(1 / 72, input, null, null, null);
  const flat = ch.hands.map(palm);
  for (let i = 0; i < 60; i++) ch.update(1 / 72, input, run, null, null);
  const ready = ch.hands.map(palm);
  for (let i = 0; i < 2; i++) {
    const to = ball.pos.clone().sub(ch.hands[i].grip.position).normalize();
    assert.ok(ready[i].dot(to) > flat[i].dot(to) + 0.3, `hand ${i}: toward the ball ${flat[i].dot(to).toFixed(2)} -> ${ready[i].dot(to).toFixed(2)}`);
  }
  run.held = 'right'; run.two = true;
  for (let i = 0; i < 60; i++) ch.update(1 / 72, input, run, null, null);
  assert.ok(Math.abs(ch.hands[0].tw) < 0.02 && Math.abs(ch.hands[1].tw) < 0.02, 'square again once held');
});
