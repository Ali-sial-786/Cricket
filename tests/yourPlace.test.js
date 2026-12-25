// Your place in your own room (game/yourPlace.js): what asks for it, what does not, and which way it goes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { YourPlace, PLACE } from '../src/game/yourPlace.js';
import { headYaw, heading, forwardOf, wrapAngle, computeRig, rigToWorld } from '../src/game/calibration.js';
import { Vec3, Quat, makeRng } from '../src/physics/math.js';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';

const DEG = Math.PI / 180, HZ = 72, Y = new Vec3(0, 1, 0), X = new Vec3(1, 0, 0), Z = new Vec3(0, 0, 1);
const look = (yaw, pitch = 0, roll = 0) => new Quat().setFromAxisAngle(Y, yaw).multiply(new Quat().setFromAxisAngle(X, pitch)).multiply(new Quat().setFromAxisAngle(Z, roll));
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) < tol, `${what}: ${a} for ${b}`);
const turned = (a, b, tol, what) => assert.ok(Math.abs(wrapAngle(a - b)) < tol, `${what}: ${a / DEG} for ${b / DEG} degrees`);

// The room, and a space in it that the headset's poses are told in: { x, z, a }, its origin in the room and the way its -Z faces.
class Room {
  constructor() { this.o = { x: 0, z: 0, a: 0 }; this.t = 5; this.P = new YourPlace(); this.h = { x: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }; this.said = []; }
  tell() {
    const { o, h } = this, dx = h.x - o.x, dz = h.z - o.z, c = Math.cos(o.a), s = Math.sin(o.a);
    return { p: new Vec3(dx * c - dz * s, 1.6, dx * s + dz * c), q: look(h.yaw - o.a, h.pitch, h.roll) };
  }
  frame(dt = 1 / HZ) { this.t += dt; this.H = this.tell(); const w = this.P.watch(this.t, this.H); if (w) this.said.push(w); return w; }
  stand(secs) { for (let i = 0; i < secs * HZ; i++) this.frame(); return this; }
  // (the Meta button: the space's origin where you are, facing the way you look)
  reset() { this.o = { x: this.h.x, z: this.h.z, a: this.h.yaw }; }
}

test('a head faces where its nose goes, and looking at your feet or the sky does not swing it about', () => {
  for (const yaw of [-3, -1.2, 0, 0.4, 2.9]) for (const pitch of [0, 0.5, -0.5, 1, -1, 1.4, -1.4]) turned(headYaw(look(yaw, pitch)), yaw, 1e-6, `yaw at a pitch of ${pitch}`);
  // Over the top and under the feet, with a little roll: never more than the roll makes of it from one moment to the next.
  for (const roll of [-0.3, 0.2, 0.5]) {
    let last = null;
    for (let p = -1.56; p <= 1.56; p += 0.01) { const a = headYaw(look(0.7, p, roll)); if (last !== null) assert.ok(Math.abs(wrapAngle(a - last)) < 0.06, `jumped ${wrapAngle(a - last) / DEG} degrees at a pitch of ${p}`); last = a; }
  }
  const f = heading(look(0.7, -1.2)); near(f.x, -Math.sin(0.7), 1e-6, 'x'); near(f.z, -Math.cos(0.7), 1e-6, 'z'); near(f.y, 0, 1e-9, 'level');
});

test('nothing you do with your own head and feet is taken for a reset', () => {
  const rng = makeRng(41);
  for (let run = 0; run < 12; run++) {
    const R = new Room(), h = R.h; let v = { x: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }, to = { ...h }, next = 0;
    for (let t = 0; t < 40; t += 1 / HZ) {
      if (t > next) { next = t + 0.25 + rng() * 1.2; to = { x: (rng() - 0.5) * 2.4, z: (rng() - 0.5) * 2.4, yaw: h.yaw + (rng() - 0.5) * 5, pitch: (rng() - 0.6) * 2.2, roll: (rng() - 0.5) * 0.8 }; }
      // (as hard as a neck and legs go: up to 25 m/s² and 6000 degrees/s² -- a batter's snatched look and lunge)
      for (const [k, w, most] of [['x', 9, 25], ['z', 9, 25], ['yaw', 16, 6000 * DEG], ['pitch', 14, 60], ['roll', 10, 40]]) {
        const a = Math.max(-most, Math.min(most, w * w * (to[k] - h[k]) - 1.6 * w * v[k])); v[k] += a / HZ; h[k] += v[k] / HZ;
      }
      h.pitch = Math.max(-1.5, Math.min(1.5, h.pitch));
      // (and now and then a frame or five is dropped)
      if (rng() < 0.01) { const n = 1 + Math.floor(rng() * 5); for (let i = 0; i < n; i++) { for (const k of ['x', 'z', 'yaw']) h[k] += v[k] / HZ; t += 1 / HZ; R.t += 1 / HZ; } }
      R.frame();
    }
    assert.deepEqual(R.said, [], `run ${run}`);
  }
});

test('the Meta button: seen once, whenever its word comes, and your place is here, the way you faced', () => {
  for (const [x, z, yaw] of [[0.6, -0.4, 1.1], [-0.05, 0.02, -2.4], [0.3, 0.1, 0.05], [1.2, 0.9, 3.1], [0.02, 0.01, 0.4]]) {
    for (const lag of [-3, 0, 1, 2, 5, 12, 30, 80]) {           // (frames from the word to the first pose in the new space; negative: the word after it)
      const R = new Room(); R.stand(0.5); Object.assign(R.h, { x, z, yaw }); R.P.forget(); R.stand(1); assert.deepEqual(R.said, []);
      const out = [];
      const f = () => { const w = R.frame(); if (w) out.push([w, R.P.way(R.t), R.o.a]); };
      if (lag >= 0) { R.P.word(R.t); for (let i = 0; i < lag; i++) f(); R.reset(); } else { R.reset(); for (let i = 0; i < -lag; i++) f(); R.P.word(R.t); }
      for (let i = 0; i < 2 * HZ; i++) f();
      const last = out[out.length - 1];
      assert.ok(out.length && out.every((o) => o[0] === 'here'), `lag ${lag}: ${JSON.stringify(out)}`);
      assert.ok(out.length <= (lag > PLACE.word.wait * HZ ? 2 : 1), `lag ${lag}: put ${out.length} times`);
      // The last of them stands: in the new space, along it (which is the way you faced as the button was held).
      assert.equal(last[2], R.o.a, 'told in the new space'); turned(last[1], 0, 0.5 * DEG, `the way, lag ${lag}`);
    }
  }
});

test('the Meta button and no word of it: where the poses land says so', () => {
  const R = new Room(); Object.assign(R.h, { x: 0.8, z: -0.3, yaw: 2 }); R.stand(1); R.reset(); R.stand(1);
  assert.deepEqual(R.said, ['here']); turned(R.P.way(R.t), 0, 1e-6, 'the way');
  // Its word, a moment later, is the same reset: nothing more happens.
  R.P.word(R.t - 0.9); R.stand(1); assert.deepEqual(R.said, ['here']);
});

test('the word alone puts your place right too, a moment later (where you stood is where the space was already)', () => {
  const R = new Room(); R.stand(1); R.P.word(R.t); R.h.yaw = 0.05;
  let n = 0; while (!R.said.length && n < 200) { R.frame(); n++; }
  near(n / HZ, PLACE.word.wait, 0.05, 'after'); assert.deepEqual(R.said, ['here']);
  R.stand(3); assert.deepEqual(R.said, ['here']);
});

test('looking well away from the new space as it comes, your place goes the way you look now', () => {
  const R = new Room(); R.stand(1); R.P.word(R.t); R.stand(0.1); R.reset(); R.h.yaw += 0.9;       // (the poses come once you have turned on)
  R.stand(0.5);
  assert.deepEqual(R.said, ['here']); turned(R.P.way(R.t), 0.9, 1 * DEG, 'the way');
});

test('tracking lost and found somewhere else: the jump is taken out, to the last millimetre', () => {
  const rng = makeRng(7);
  for (let k = 0; k < 40; k++) {
    const R = new Room(), h = R.h; Object.assign(h, { x: rng() - 0.5, z: rng() - 0.5, yaw: rng() * 6 - 3 });
    const vx = rng() - 0.5, vz = rng() - 0.5, va = rng() * 2 - 1;       // (you are on the move meanwhile)
    const on = (n) => { let w = null; for (let i = 0; i < n; i++) { h.x += vx / HZ; h.z += vz / HZ; h.yaw += va / HZ; w = R.frame() || w; } return w; };
    on(30);
    const rig = { x: rng() * 40 - 20, z: rng() * 40 - 20, yaw: rng() * 6 - 3 }, spot = new Vec3(rng(), 0, rng()), way = forwardOf(rng() * 6 - 3);
    const world = (r, p) => rigToWorld(new Vec3(), r, p), toRoom = (o, p) => new Vec3(o.x + p.x * Math.cos(o.a) + p.z * Math.sin(o.a), 0, o.z - p.x * Math.sin(o.a) + p.z * Math.cos(o.a));
    const o0 = { ...R.o }, w0 = world(rig, spot), s0 = toRoom(o0, spot), e0 = toRoom(o0, spot.clone().add(way));
    R.o = { x: rng() * 4 - 2, z: rng() * 4 - 2, a: rng() * 6 - 3 };
    assert.equal(on(1), 'moved', `jump ${k}`); assert.ok(R.P.jumped);
    const p = R.P.carry(spot.clone()), f = R.P.turn({ x: way.x, z: way.z }), r1 = R.P.rig(rig);
    // The same place in the room, the same way in it, and the same spot of the ground over it.
    const s1 = toRoom(R.o, p), e1 = toRoom(R.o, new Vec3(p.x + f.x, 0, p.z + f.z)), w1 = world(r1, p);
    for (const [a, b, what] of [[s1, s0, 'place'], [e1, e0, 'way'], [w1, w0, 'ground']]) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-6, `${what} ${k}: ${Math.hypot(a.x - b.x, a.z - b.z)}`);
    on(60); assert.deepEqual(R.said, ['moved'], 'and only once');
  }
});

test('a small slip of tracking, and a gap in which you walked, move nothing', () => {
  const R = new Room(); R.stand(1); R.o = { x: 0.06, z: -0.05, a: 0.08 }; R.stand(1); assert.deepEqual(R.said, []);
  R.o = { x: 0.15, z: 0, a: 0 }; R.stand(1); assert.deepEqual(R.said, []);
  R.t += 4; Object.assign(R.h, { x: 1.4, z: 0.7, yaw: -2 }); R.stand(1); assert.deepEqual(R.said, []);
  // … but one that ends at the middle of a new space, looking along it, is the headset put on anew.
  R.t += 4; Object.assign(R.h, { x: -0.9, z: 0.2, yaw: 1 }); R.reset(); R.stand(1); assert.deepEqual(R.said, ['here']);
});

test('the grip: held for as long as it takes, once; and nothing by a grip closed on the bat or in the middle of a ball', () => {
  const R = new Room(); R.stand(1);
  const hold = (secs, may) => { let n = 0, at = 0; for (let t = 0; t < secs; t += 1 / HZ) { R.frame(); if (R.P.grip(true, may(t), 1 / HZ)) { n++; at = t; } } R.P.grip(false, true, 1 / HZ); return [n, at]; };
  const [n, at] = hold(4, () => true); assert.equal(n, 1); near(at, PLACE.hold.secs, 0.05, 'after');
  assert.equal(hold(PLACE.hold.secs - 0.1, () => true)[0], 0, 'let go in time');
  assert.equal(hold(4, () => false)[0], 0, 'not now'); assert.equal(hold(4, (t) => t > 0.5)[0], 0, 'begun when it could not be'); assert.equal(hold(4, (t) => t < 0.5)[0], 0, 'a ball began meanwhile');
  assert.equal(hold(4, () => true)[0], 1, 'and again');
  // The arrow is not there for a grip closed for a moment.
  R.P.grip(true, true, PLACE.hold.show * 0.9); assert.equal(R.P.held, 0); R.P.grip(true, true, PLACE.hold.secs * 0.5); assert.ok(R.P.held > 0.3 && R.P.held < 0.7); R.P.grip(false, true, 0.01); assert.equal(R.P.held, 0);
});

test('the count: three, two, one, and then it waits for you to look somewhere', () => {
  const R = new Room(); R.stand(1); R.P.begin(); assert.ok(R.P.counting); assert.equal(R.P.number, 3);
  const seen = []; let n = 0;
  const run = (turning, most) => { for (let i = 0; i < most * HZ; i++) { if (turning) R.h.yaw += 0.02; R.frame(); n++; if (R.P.tick(1 / HZ)) return true; if (R.P.counting && seen[seen.length - 1] !== R.P.number) seen.push(R.P.number); } return false; };
  assert.equal(run(true, PLACE.count[0] * PLACE.count[1] + 0.4), false, 'still turning'); assert.deepEqual(seen, [3, 2, 1]);
  const at = R.h.yaw; assert.equal(run(false, 1), true); assert.ok(!R.P.counting); turned(R.P.looked(PLACE.mean), at, 2 * DEG, 'the way you ended up looking');
  // (a head that is never still is waited for only so long; a count that is called off puts nothing)
  n = 0; R.P.begin(); assert.equal(run(true, 9), true); near(n / HZ, PLACE.count[0] * PLACE.count[1] + PLACE.still.most, 0.1, 'at the latest');
  R.P.begin(); R.P.stop(); assert.equal(R.P.tick(9), false);
});

test('the middle of where you looked is right behind you too, and the crease goes under you, the bowler ahead', () => {
  const R = new Room(); R.h.yaw = Math.PI; for (let i = 0; i < 40; i++) { R.h.yaw = Math.PI + (i % 2 ? 0.01 : -0.01); R.frame(); }
  turned(R.P.looked(PLACE.mean), Math.PI, 0.3 * DEG, 'the middle');
  const H = R.H, r = computeRig(H.p, forwardOf(R.P.looked(PLACE.mean)), -0.35, -1.05, -1), at = rigToWorld(new Vec3(), r, H.p), f = forwardOf(R.P.looked(PLACE.mean)), ahead = rigToWorld(new Vec3(), r, new Vec3(H.p.x + f.x, 0, H.p.z + f.z));
  near(at.x, -0.35, 1e-9, 'x'); near(at.z, -1.05, 1e-9, 'z'); near(ahead.x, at.x, 1e-9, 'straight'); near(ahead.z, at.z - 1, 1e-9, 'down the pitch');
});

test('a frame without a pose of your head leaves you where you were in your room, wherever the ground has gone meanwhile', { skip }, async () => {
  globalThis.addEventListener ??= () => {};                                    // (the keys and the mouse: none here)
  const { InputManager } = await import('../src/xr/input.js'), rig = new THREE.Object3D(), cam = new THREE.PerspectiveCamera();
  cam.position.set(50, 9, 50); cam.updateMatrixWorld(true);                    // (three's own camera: a frame old, and in a frame without a pose no guide at all)
  const q = look(0.6, -0.2), vp = (sure) => ({ emulatedPosition: !sure, transform: { position: { x: 0.4, y: 1.7, z: -0.3 }, orientation: { x: q.x, y: q.y, z: q.z, w: q.w } } });
  const I = new InputManager({ xr: { isPresenting: true, getCamera: () => cam, getReferenceSpace: () => ({}), getController: () => new THREE.Object3D(), getControllerGrip: () => new THREE.Object3D(), addEventListener() {} } }, rig, cam, { addEventListener() {} });
  rig.position.set(3, 0, -7); rig.rotation.y = 1.1;
  I.update(1, { getViewerPose: () => vp(true) }); assert.ok(I.headSeen && I.headSure);
  const p = I.headPose.p.clone(), at = { x: I.headRef.p.x, z: I.headRef.p.z };
  I.update(1.01, { getViewerPose: () => null }); assert.ok(!I.headSeen && !I.headSure);
  assert.ok(I.headPose.p.distanceTo(p) < 1e-6, `thrown ${I.headPose.p.distanceTo(p).toFixed(2)} m`); assert.ok(Math.hypot(I.headRef.p.x - at.x, I.headRef.p.z - at.z) < 1e-9);
  rig.position.z += 2; I.update(1.02, null); near(I.headPose.p.z, p.z + 2, 1e-6, 'with the rig');
  // (a pose the headset has made up while it could not see: shown, but nothing is concluded from it)
  I.update(1.03, { getViewerPose: () => vp(false) }); assert.ok(I.headSeen && !I.headSure);
});
