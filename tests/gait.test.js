// How everybody walks and runs (src/render/gait.js, Actor.onFeet / feet): the foot that is down stays where it came down, flat on
// the turf or rolling over its toe; the other clears the turf; steps as long and as many as people take at that pace; no joint
// that jumps when he sets off, pulls up, turns, goes sideways or backwards. And the bowler's run-up: he leaps off his left foot
// whatever he did before, his feet planted, his legs clear of the stumps. Needs three.js (npm install); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';
const V = () => new THREE.Vector3(), TAU = Math.PI * 2;

let M = null;
async function load() {
  if (M) return M;
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  globalThis.fetch = async (url) => { const buf = fs.readFileSync(new URL(url)); return { ok: true, status: 200, json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) }; };
  const root = new URL('../', import.meta.url).href, humanoid = await import('../src/render/humanoid.js'), clips = await import('../src/render/clips.js');
  await humanoid.loadAthlete(root + 'assets/models/'); await clips.loadClips(root + 'assets/anim/');
  return (M = { actors: await import('../src/render/actors.js'), gait: await import('../src/render/gait.js') });
}
// The two ends of a sole (world): under the toe, under the heel.
const _q = THREE && new THREE.Quaternion(), _a = THREE && V();
function sole(h, side) {
  const s = h.root.scale.y, at = (z) => V().set(0, -h.ankleHeight, z).applyQuaternion(_q).multiplyScalar(s).add(_a);
  h.worldPos('ankle' + side, _a); h.bones['ankle' + side].getWorldQuaternion(_q);
  return [at(h.toeLength), at(-M.gait.HEEL)];
}
// Watches a figure from frame to frame: how far a foot on the ground goes over it in one (whichever end of it stays the better), how deep a sole
// is in the turf, how far over it the end that stands on it is, how fast a joint turns, for how long each foot is down, how often one comes down.
function watch(h, dt) {
  const W = { slide: 0, low: 9, high: 0, joint: 0, name: '', down: 0, both: 0, none: 0, falls: 0, n: 0 }; let was = null, wasQ = null;
  W.frame = (planted, t = 0, going = true) => {
    h.update(); const now = [];
    ['L', 'R'].forEach((side, n) => {
      const [toe, heel] = sole(h, side), flat = Math.max(toe.y, heel.y) < 0.006, on = planted(n) || flat;
      W.low = Math.min(W.low, toe.y, heel.y); now.push({ toe, heel, on, p: planted(n) });
      if (was && was[n].on && on) { const s = Math.min(Math.hypot(toe.x - was[n].toe.x, toe.z - was[n].toe.z), Math.hypot(heel.x - was[n].heel.x, heel.z - was[n].heel.z)); if (s > W.slide) { W.slide = s; W.slideAt = t; } }
      if (planted(n) && going) W.high = Math.max(W.high, Math.min(toe.y, heel.y));       // (standing on straight legs he may be a centimetre over it: nobody sees that)
      if (was && planted(n) && !was[n].p) W.falls++;
    });
    const k = now.filter((f) => f.p).length; W.n++; if (k === 2) W.both++; if (!k) W.none++;
    const q = h.boneList.map((b) => b.quaternion.clone());
    if (wasQ) q.forEach((x, i) => { const r = 2 * Math.acos(Math.min(1, Math.abs(x.dot(wasQ[i])))) / dt; if (r > W.joint) { W.joint = r; W.jointAt = t; W.name = h.boneList[i].name; } });
    was = now; wasQ = q;
  };
  return W;
}
// A figure going the way f(t) says: [speed, turning rate, the way he goes from the way he faces], dur s.
async function go(f, dur, { hz = 72, phase = 0.7, from = 0, Figure = 'FielderActor' } = {}) {
  const { actors } = await load(), a = new actors[Figure](new THREE.Scene(), { team: 'away', seed: 5 }), h = a.h, dt = 1 / hz, W = watch(h, dt);
  a.phase = phase; a.place(0, 0, 0); a.speed = f(0)[0]; a.cut();
  for (let i = 0; i * dt < dur; i++) {
    const t = i * dt, [v, om, dir] = f(t); a.speed = v; a.heading += om * dt;
    const d = a.heading + dir; a.pos.x += Math.sin(d) * v * dt; a.pos.z += Math.cos(d) * v * dt;
    a.gait(dt); h.reset(); a.onFeet(10 + t); a.poseKey = 'feet'; a.smooth(dt); a.feet(dt, M.gait.GOING);
    const G = a.G; if (t >= from) W.frame((n) => { const F = G.feet[n]; return G.on > 0 && G.go ? F.on && F.e >= 1 : F.held; }, t, G.on >= 1 && G.go);
  }
  return W;
}
const ramp = (...at) => (t) => { let i = 0; while (i < at.length - 2 && t > at[i + 1][0]) i++; const [t0, v0] = at[i], [t1, v1] = at[i + 1]; return [v0 + (v1 - v0) * Math.max(0, Math.min(1, (t - t0) / (t1 - t0))), 0, 0]; };
const s = (W, what) => `${what}: a planted foot goes ${(W.slide * 100).toFixed(1)} cm in a frame (${W.slideAt?.toFixed(2)} s), a sole ${(-W.low * 100).toFixed(1)} cm in the turf or ${(W.high * 100).toFixed(1)} over it, ${W.name} turns at ${W.joint.toFixed(0)} rad/s (${W.jointAt?.toFixed(2)} s)`;

test('at a steady pace, from a stroll to a sprint: the foot that is down stays put, steps as people take them, both feet down at a walk, neither at a run', { skip }, async () => {
  for (const v of [0.6, 1, 1.4, 1.9, 2.5, 3.2, 4.6, 6.5, 8]) {
    const W = await go(() => [v, 0, 0], 4, { from: 1 }), rate = W.falls / 3, text = s(W, `${v} m/s`);
    assert.ok(W.slide < 0.001 && W.low > -0.002 && W.high < 0.002 && W.joint < 30, text);
    assert.ok(v < 2.1 ? W.both > 0 && W.none === 0 : W.none > 0 && W.both === 0, `${v} m/s: both feet down ${W.both} frames of ${W.n}, neither ${W.none}`);
    // (people: about 1.4 to 2.2 steps a second strolling to striding out, 2.3 to 3.8 jogging to sprinting)
    const [lo, hi] = v < 0.8 ? [1, 1.7] : v < 2.1 ? [1.4, 2.4] : v < 4 ? [2.2, 3.1] : [2.7, 3.9];
    assert.ok(rate >= lo && rate <= hi, `${v} m/s: ${rate.toFixed(2)} steps a second`);
  }
});

test('the sole that the strides are worked out with is the boot he has on: as deep under his ankle as the model\'s, toe up or toe down', { skip }, async () => {
  const { gait } = await load(), H = await import('../src/render/humanoid.js'), h = new H.Humanoid({ team: 'away', seed: 5 }), I = H.athleteRig().index, only = [I.ankleL, I.toeL].filter((x) => x != null), at = V();
  for (const deg of [-30, -22, -14, -8, -4, 0, 5]) {
    const p = deg * Math.PI / 180, sin = Math.sin(p); h.reset(); h.root.position.y = 1; h.bones.ankleL.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), p); h.update();
    const real = (h.worldPos('ankleL', at).y - h.lowest(only)) / h.root.scale.y, said = Math.cos(p) * h.ankleHeight + (sin > 0 ? sin * h.toeLength : -sin * gait.HEEL);
    assert.ok(Math.abs(real - said) < 0.002, `toe ${deg < 0 ? 'up' : 'down'} ${Math.abs(deg)} deg: the boot is ${(real * 100).toFixed(1)} cm under his ankle, the strides have it ${(said * 100).toFixed(1)}`);
  }
});

test('setting off, pulling up, turning, going sideways and backwards: no foot slides, no joint is thrown', { skip }, async () => {
  const to = (v, k = 5) => (t) => Math.max(0, Math.min(v, (t - 0.4) * k)), side = (v, dir, k) => { const u = to(v, k); return (t) => [u(t), 0, dir]; };
  const ways = {
    'off at a sprint': ramp([0, 0], [0.4, 0], [1.27, 6.5], [9, 6.5]), 'off at a jog': ramp([0, 0], [0.4, 0], [1.2, 4], [9, 4]), 'off at a walk': ramp([0, 0], [0.4, 0], [0.87, 1.4], [9, 1.4]),
    'pulling up from a sprint': ramp([0, 6.5], [0.8, 6.5], [1.67, 0], [9, 0]), 'from a jog': ramp([0, 4], [0.8, 4], [1.6, 0], [9, 0]), 'from a walk': ramp([0, 1.4], [0.8, 1.4], [1.5, 0], [9, 0]),
    'down to a walk': ramp([0, 6.5], [0.8, 6.5], [1.82, 1.4], [9, 1.4]), 'a walk into a run': ramp([0, 1.4], [0.8, 1.4], [1.7, 5], [9, 5]),
    'round a bend': (t) => [5, t > 0.6 && t < 1.8 ? 1.57 : 0, 0], 'round sharply': (t) => [3, t > 0.6 && t < 1.6 ? 3.14 : 0, 0], 'turning at a walk': (t) => [1.3, t > 0.8 && t < 2 ? 2.1 : 0, 0],
    'sideways': side(1.2, 1.57, 4), 'sideways, the other way': side(2.2, -1.57), 'sideways, fast': side(4, 1.4, 6), 'half sideways': side(2.5, 0.7), 'backwards': side(1.2, Math.PI), 'backwards, fast': side(3, Math.PI),
    'to and fro': (t) => [Math.abs(Math.max(-2, Math.min(2, (1.5 - t) * 5))), 0, t < 1.5 ? 0 : Math.PI], 'turning round as he goes': (t) => [2, t > 1 && t < 1.75 ? 4 : 0, t < 1 ? 0 : t < 1.75 ? -(t - 1) * 4 : -3],
    'round on the spot': (t) => [0, t > 0.6 && t < 1.3 ? 4 : 0, 0], 'round on the spot, slowly': (t) => [0, t > 0.6 && t < 2.6 ? 1 : 0, 0],
  };
  for (const [what, f] of Object.entries(ways)) for (const phase of [0.7, 3.9]) {
    const W = await go(f, 3, { phase }), text = s(W, what);
    // (going one way, then another without turning, he is a stride behind himself for a moment)
    const odd = what.startsWith('turning round'); assert.ok(W.slide < (odd ? 0.018 : 0.012) && W.low > (odd ? -0.01 : -0.002) && W.high < 0.012 && W.joint < (odd ? 40 : 35), text);
  }
});

test('the same strides at 60, 72, 90 and 120 frames a second', { skip }, async () => {
  const f = ramp([0, 0], [0.3, 0], [1.2, 5], [2.4, 5], [3, 1.4], [9, 1.4]), at = [];
  for (const hz of [60, 72, 90, 120]) { const W = await go(f, 4, { hz }); at.push(W.falls); assert.ok(W.slide < 0.01 && W.joint < 36, s(W, `${hz} Hz`)); }
  assert.ok(Math.max(...at) - Math.min(...at) <= 1, `steps in the same four seconds: ${at.join(', ')}`);
});

test('the bowler: he leaps off his left foot (a left-armer his right) whatever he did before, his feet planted all the way in, his legs clear of the stumps', { skip }, async () => {
  const { actors } = await load(), dt = 1 / 72;
  for (const kind of ['long', 'medium', 'short', 'leg']) for (const left of [false, true]) {
    const a = new actors.BowlerActor(new THREE.Scene(), { team: 'away', seed: 9, bowler: true }), h = a.h, x = left ? 0.75 : -0.75, rel = V().set(x, 2.05, -18.85), who = `${kind}, ${left ? 'left' : 'right'} arm`; let t = 10;
    a.setMark(rel, kind, left); a.placeAtMark();
    for (let n = 0; n < 4; n++) {
      a.setMark(rel, kind, left);
      for (let i = 0; i < 72 * 30 && !a.atMark(); i++) { t += dt; a.update(dt, t); }
      for (let i = 0; i < 5 + n * 23; i++) { t += dt; a.update(dt, t); }
      a.startRunup(t, rel, kind, left);
      const r = a.run, W = watch(h, dt); let off = null, near = 9, near2 = '';
      while (t < r.tr + 1.2) {
        t += dt; a.update(dt, t); const u = t - r.tr, G = a.G;
        if (u < a.style.leap) W.frame((k) => { const F = G.feet[left ? 1 - k : k]; return G.on > 0 && G.go ? F.on && F.e >= 1 : F.held; }, u);
        else if (off === null) { off = a.phase / TAU - r.down; off -= Math.round(off); }
        h.update(); for (const b of ['ankleL', 'ankleR', 'kneeL', 'kneeR']) { const p = h.worldPos(b, _a); if (Math.abs(p.z + 20.12) < 0.2 && Math.abs(p.x) < near) { near = Math.abs(p.x); near2 = `${b} ${u.toFixed(2)} s from the release`; } }
      }
      assert.ok(Math.abs(off) < 0.04, `${who}, ball ${n}: ${off.toFixed(2)} of a stride off his foot as he leaps`);
      assert.ok(W.slide < 0.012 && W.joint < 38, s(W, `${who}, ball ${n}, his run-up`));
      assert.ok(near > 0.2, `${who}: ${(near * 100).toFixed(0)} cm from the middle of the stumps (${near2})`);
    }
  }
});
