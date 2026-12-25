// You, running in and bowling, from the feet up (src/render/ownDelivery.js, viewModes.js PlayerBowlerActor): his strides measured so
// that he goes off his left foot, the back foot down behind the crease, the front one out by the line, the right leg through once the
// ball has gone; a foot that is down stays down where it is; his head on yours; no joint that jumps, whatever the headset's rate and
// whenever you let the ball go. And on a monitor, where nobody has his arms: they come over as the ball goes, not after it.
// Driven by the real run-up (tests/bowlingTracks.js runTrack). Needs three.js (npm install); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runTrack } from './bowlingTracks.js';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';

// (each figure starts its run at a random stride: the same ones every time here)
let seed = +(process.env.SEED || 1);
Math.random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };

let M = null;
async function load() {
  if (M) return M;
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  globalThis.fetch = async (url) => {
    const buf = fs.readFileSync(new URL(url));
    return { ok: true, status: 200, json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  };
  const root = new URL('../', import.meta.url).href, H = await import('../src/render/humanoid.js'), clips = await import('../src/render/clips.js');
  await H.loadAthlete(root + 'assets/models/'); await clips.loadClips(root + 'assets/anim/');
  return (M = { V: await import('../src/render/viewModes.js'), gait: await import('../src/render/gait.js'), CONFIG: (await import('../src/config.js')).CONFIG, pitch: await import('../src/physics/pitch.js') });
}
const NEVER = 9, V3 = () => new THREE.Vector3(), KINDS = ['fast', 'medium', 'offspin', 'legspin'];
// The two ends of a sole (world): under the toe, under the heel.
function sole(h, side, HEEL) {
  const s = h.root.scale.y, a = h.worldPos('ankle' + side, V3()), q = h.bones['ankle' + side].getWorldQuaternion(new THREE.Quaternion());
  return [h.toeLength, -HEEL].map((z) => V3().set(0, -h.ankleHeight, z).applyQuaternion(q).multiplyScalar(s).add(a));
}
// One ball, watched: how fast a joint turns, how far a foot that is down goes over the turf in a frame, how deep a sole is in the turf, how far his head is off yours, each landing.
async function bowled(o, set = () => {}) {
  const { V, gait } = await load(), B = new V.PlayerBowlerActor(new THREE.Scene()), h = B.h, sc = h.root.scale.y, hz = o.hz || 72, T = runTrack({ ...o, eye: 1.66 * sc });
  const W = { joint: 0, name: '', slide: 0, low: 9, head: 0, falls: [], arms: [], last: null }; let was = null; B.visible = true;
  for (const e of T) {
    if (e.u > (o.until || 99)) break;
    B.run = e.run; B.hold(e.held); set(B, e); B.update(e.dt, e.t, e.head, B.mouse || (o.xr === false ? null : e.right), o.xr === false ? null : e.left, null, o.xr !== false, 0); h.update();
    const D = B.D, feet = ['L', 'R'].map((side, n) => ({ ends: sole(h, side, gait.HEEL), down: D.on ? D.feet[n].down : B.down === 0 ? B.stand[n].k >= 1 : B.G.feet[n].on && B.G.feet[n].e >= 1 }));
    const q = h.boneList.map((b) => b.quaternion.clone()), begun = e.u > T[0].u + 0.4;
    if (was && begun) {
      q.forEach((x, i) => { const r = 2 * Math.acos(Math.min(1, Math.abs(x.dot(was.q[i])))) * hz, n = h.boneList[i].name; if (r > W.joint && !/shoulder|elbow|hand/.test(n)) Object.assign(W, { joint: r, name: n, at: e.u }); });
      feet.forEach((F, n) => {
        const O = was.feet[n], y = Math.min(...F.ends.map((p) => p.y)); W.low = Math.min(W.low, y);
        // (rolling over the toe, or down off the heel: the end that is on the turf is the one that stays)
        if (F.down && O.down) { const s = Math.min(...F.ends.map((p, i) => Math.hypot(p.x - O.ends[i].x, p.z - O.ends[i].z))); if (s > W.slide) Object.assign(W, { slide: s, slides: e.u }); }
        if (D.on && F.down && !O.down) W.falls.push({ foot: 'LR'[n], u: e.u, z: feet[n].ends.map((p) => p.z), x: h.worldPos('ankle' + 'LR'[n], V3()).x });
      });
    }
    if (begun) W.head = Math.max(W.head, h.worldPos('head', V3()).distanceTo(B._neck));
    W.each = o.each && o.each(e, h, B); was = { q, feet };
  }
  W.B = B; W.end = was;
  return W;
}

// (what must hold however he bowls: no joint of his trunk and legs jumps, a foot that is down stays, no sole in the turf, his head by yours)
function sound(W, say) {
  assert.ok(W.joint < 55, `${say}: ${W.name} turns at ${W.joint.toFixed(0)} rad/s at ${W.at.toFixed(2)}`);
  assert.ok(W.slide < 0.022, `${say}: a foot that is down goes ${(W.slide * 100).toFixed(1)} cm in a frame at ${W.slides.toFixed(2)}`);
  assert.ok(W.low > -0.006, `${say}: a sole ${(-W.low * 100).toFixed(1)} cm in the turf`);
  assert.ok(W.head < 0.135, `${say}: his head ${(W.head * 100).toFixed(0)} cm off yours`);
}

test('off the left foot, the back one down behind the crease, the front one by the line, the right leg through', { skip }, async () => {
  const { pitch } = await load(), line = pitch.bowlingPoppingZ, stumps = line - 1.22;
  for (const kind of KINDS) for (const [rel, hz] of [[-0.12, 72], [0.05, 72], [0.05, 90], [0.3, 120]]) {
    const W = await bowled({ kind, rel, hz }), falls = W.falls.map((f) => `${f.foot} ${f.u.toFixed(2)} (${f.z[1].toFixed(2)})`).join(', '), say = `${kind}, let go ${rel} s from the stop, ${hz} Hz`;
    const [back, front] = W.falls.slice(-2);
    assert.equal(W.falls.map((f) => f.foot).slice(-2).join(''), 'RL', `${say}: his feet land ${falls}`);
    assert.ok(front.u - back.u > 0.14 && front.u - back.u < 0.28 && front.u < 0 && front.u > -0.2, `${say}: the back foot down at ${back.u.toFixed(2)} s, the front one at ${front.u.toFixed(2)}`);
    assert.ok(back.z[0] < line && Math.abs(back.z[1] - stumps) < 0.4, `${say}: the back foot lands ${(back.z[1] - stumps).toFixed(2)} m from the stumps' line`);
    // (no no-ball: its heel behind the line, and not miles behind it)
    assert.ok(front.z[1] < line - 0.05 && front.z[0] > line - 0.6, `${say}: the front foot's toe lands ${(line - front.z[0]).toFixed(2)} m behind the line`);
    assert.ok(front.z[1] - back.z[1] > 0.45, `${say}: a last stride of ${(front.z[1] - back.z[1]).toFixed(2)} m`);
    sound(W, say);
    // (it is over: he stands, both feet down, his right one not left behind)
    const feet = W.end.feet, J = W.B._neck;
    assert.ok(!W.B.D.on && feet.every((F) => F.down && Math.abs(F.ends[1].z - J.z) < 0.45), `${say}: he stands on both feet, under him`);
  }
});

test('the ball still in his hand at the crease: he pulls up and stands', { skip }, async () => {
  for (const kind of KINDS) for (const hz of [72, 120]) {
    const W = await bowled({ kind, rel: NEVER, hz, until: 3 }), say = `${kind}, never let go, ${hz} Hz`;
    sound(W, say);
    assert.ok(!W.B.D.on && W.end.feet.every((F) => F.down), `${say}: he stands on both feet`);
  }
});

// (The match the game plays to itself while it loads has long frames: his back and his front foot were due in one and the same, and
// nothing divided by nothing is nowhere -- where he then stayed: a replay of a ball you had bowled was shown from nowhere as well.)
test('frames that take a quarter of a second: he is always somewhere', { skip }, async () => {
  const { V } = await load();
  let n = 0;
  for (const kind of KINDS) for (const long of [0.12, 0.25, 0.4]) for (let from = -0.7; from < 0.05; from += 0.05) {
    const B = new V.PlayerBowlerActor(new THREE.Scene()), T = runTrack({ kind, rel: 0.05, hz: 72, eye: 1.66 * B.h.root.scale.y }); let dt = 0; B.visible = true;
    for (const e of T) {
      dt += e.dt;
      if (e.u < from - 0.6 || (e.u > from && e.u < from + long)) { if (e.u < from) dt = 0; continue; }
      B.run = e.run; B.hold(e.held); B.update(dt, e.t, e.head, e.right, e.left, null, true, 0); dt = 0;
      if (e.u > 0.8) break;
    }
    B.h.update(); n++;
    for (const b of B.h.boneList) { const p = b.getWorldPosition(V3()); assert.ok(Number.isFinite(p.x + p.y + p.z), `${kind}, no frame for ${long} s from ${from.toFixed(2)} s before the stop: his ${b.name} is nowhere`); }
    assert.ok(B.h.worldPos('head', V3()).distanceTo(B._neck) < 0.2, `${kind}, ${long} s from ${from.toFixed(2)}: his head by yours`);
  }
  assert.ok(n > 150);
});

test('on a monitor the arms are his: over as the ball goes, run in or from a stand, and the mouse has the ball\'s arm the short way round', { skip }, async () => {
  const { V, CONFIG } = await load(), X = new THREE.Vector3(1, 0, 0), swing = CONFIG.bowling.armSwing;
  // (a mouse, the button down, drawn up and swung over: src/xr/input.js bowlPose)
  const mouse = (at) => ({ p: { x: 0.6, y: 1.55, z: -19.4 }, q: new THREE.Quaternion().setFromAxisAngle(X, Math.min(2.4, Math.max(-2, at * 18))) });
  for (const kind of KINDS) for (const hz of [72, 120]) for (const [how, up] of [['auto', true], ['auto', false], ['mouse', true], ['mouse', false]]) {
    const say = `${kind}, ${how}${up ? '' : ', the run-up off'}, ${hz} Hz`; let p = null, fast = [0, 0], behind = 0, top = null;
    await bowled({ kind, rel: 0.02, hz, xr: false, each: (e, h) => {
      if (!up && e.at < -1.4) return;
      const s = h.worldPos('shoulderR', V3()), w = h.worldPos('handR', V3()).sub(s), v = p ? w.angleTo(p) * hz : 0, a = Math.atan2(w.z, w.y) * 180 / Math.PI;
      if (v > fast[0]) fast = [v, e.at]; p = w;
      if (e.at > -0.45 && e.at < -0.05 && a < -60 && a > -150) behind += e.dt;
      if (top === null && e.at >= 0) top = a;
    } }, (B, e) => {
      // (with no run-up he stands at the crease)
      if (!up) { e.run.enabled = false; e.run.state = 'crease'; e.run.dist = e.run.speed = 0; e.head.p.z = -19.6; }
      B.kind = kind; B.mouse = mouse(e.at); B.has = !e.held ? null : how === 'auto' ? (up || e.at >= -swing - 1e-6 ? V.SELF : null) : up || e.at > -0.3 ? V.MOUSE : null;
    });
    assert.ok(fast[0] < 40, `${say}: his bowling arm goes at ${fast[0].toFixed(0)} rad/s at ${fast[1].toFixed(2)}`);
    assert.ok(Math.abs(top) < 35, `${say}: as the ball goes his arm is ${top.toFixed(0)} deg from straight up`);
    assert.ok(behind > 0.06, `${say}: it comes over from behind him, ${behind.toFixed(2)} s there before the ball goes`);
  }
});
