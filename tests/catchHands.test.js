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
  assert.ok(ch.hands[1].curl.value > 0.95 && open < 0.2, `right: open ${open} -> ${ch.hands[1].curl.value}`);
  assert.ok(ch.hands[0].curl.value < 0.5, 'the other hand stays open');
  assert.ok(ch.hands[1].grip.position.distanceTo(input.right.gripPose.p) < 1e-9, 'one-handed: the hand is where the controller is');
  ch.hide();
  assert.equal(ch.hands[1].grip.visible, false);
});
