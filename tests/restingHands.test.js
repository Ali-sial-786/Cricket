// Hands at rest lie on him, not in him: on his hips, behind his back, on his thighs, in front of his belt. The model's own
// skin (every vertex of both hands) against the model's own clothes, in the poses the game puts them in.
// (Found with the picture: the umpire's clasped hands came through the seat of his trousers, and in front of him they were
// inside his belt altogether -- the hip joint the poses hang on is near a man's back, not in the middle of him.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three is not installed';
let M = null;
async function load() {
  if (M) return M;
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  globalThis.fetch = async (url) => {
    const buf = fs.readFileSync(new URL(url));
    return { ok: true, status: 200, json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  };
  const root = new URL('../', import.meta.url).href;
  const H = await import('../src/render/humanoid.js'), clips = await import('../src/render/clips.js');
  const rig = await H.loadAthlete(root + 'assets/models/');
  await clips.loadClips(root + 'assets/anim/');
  const actors = await import('../src/render/actors.js'), umpires = await import('../src/render/umpires.js'), G = await import('../src/render/gestures.js');
  // the model's vertices: each hand's skin (beyond the wrist), and the shirt and trousers
  const scene = new THREE.Scene(), one = new actors.FielderActor(scene, { team: 'away', seed: 1 });
  const g = one.h.root.getObjectByProperty('isSkinnedMesh', true).geometry, K = g.attributes.kit, I = g.attributes.skinIndex, W = g.attributes.skinWeight, names = Object.entries(rig.index);
  const of = (v) => { let b = 0; for (let k = 1; k < 4; k++) if (W.getComponent(v, k) > W.getComponent(v, b)) b = k; return names.find(([, i]) => i === I.getComponent(v, b))[0]; };
  const hands = { L: [], R: [] }, cloth = [];
  for (let v = 0; v < K.count; v++) {
    const slot = Math.round(K.getX(v)), b = of(v);
    if (b === 'handL' || b === 'handR') hands[b.slice(4)].push(v);
    else if ((slot === 1 || slot === 4 || slot === 7) && !/elbow|hand|shoulder/.test(b)) cloth.push(v);
  }
  return (M = { rig, g, hands, cloth, actors, umpires, G, scene });
}
// Where those vertices are in the pose on h (world), six numbers each: place and way out.
function place(h, list) {
  const { g, rig } = M, P = g.attributes.position, N = g.attributes.normal, I = g.attributes.skinIndex, W = g.attributes.skinWeight;
  const by = []; for (const [n, i] of Object.entries(rig.index)) by[i] = new THREE.Matrix4().multiplyMatrices(h.bones[n].matrixWorld, rig.inverses[i]);
  const out = new Float64Array(list.length * 6), p = new THREE.Vector3(), q = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  list.forEach((v, k) => {
    p.set(0, 0, 0); q.set(0, 0, 0);
    for (let j = 0; j < 4; j++) {
      const w = W.getComponent(v, j); if (w <= 0) continue;
      const m = by[I.getComponent(v, j)];
      p.addScaledVector(a.fromBufferAttribute(P, v).applyMatrix4(m), w); q.addScaledVector(b.fromBufferAttribute(N, v).transformDirection(m), w);
    }
    q.normalize(); out.set([p.x, p.y, p.z, q.x, q.y, q.z], k * 6);
  });
  return out;
}
// How deep the deepest of a hand's vertices is under the cloth nearest to it (m; below 0: clear of it by so much).
function depth(h, side) {
  h.update(); h.root.updateMatrixWorld(true);
  const A = place(h, M.hands[side]), C = place(h, M.cloth);
  let worst = -1;
  for (let i = 0; i < A.length; i += 6) {
    let best = 1e9, at = 0;
    for (let j = 0; j < C.length; j += 6) { const x = A[i] - C[j], y = A[i + 1] - C[j + 1], z = A[i + 2] - C[j + 2], d = x * x + y * y + z * z; if (d < best) { best = d; at = j; } }
    if (best > 0.01) continue;                       // (10 cm away from any cloth: clear)
    worst = Math.max(worst, -((A[i] - C[at]) * C[at + 3] + (A[i + 1] - C[at + 1]) * C[at + 4] + (A[i + 2] - C[at + 2]) * C[at + 5]));
  }
  return worst;
}

test("a fielder's hands on his hips, behind his back, on his thighs: on the cloth, not in it", { skip }, async () => {
  const { actors, G, scene } = await load(), fwd = new THREE.Vector3(0, 0, 1), S = G.gestureStore();
  for (const seed of [3, 107]) {
    const A = new actors.FielderActor(scene, { team: 'away', seed }), h = A.h;
    for (const kind of ['hips', 'behind', 'wipe', 'knees']) {
      h.reset(); A.place(0, 0, 0); A.idle(5); A.apply(); G.poseArms(h, fwd, kind, 1, 0.17, S);
      for (const side of ['L', 'R']) { const d = depth(h, side); assert.ok(d < 0.012, `${kind}, ${side}, man ${seed}: ${(d * 100).toFixed(1)} cm in his clothes`); }
    }
  }
});

test("an umpire's hands, whatever he does with them, on the way there too (his pockets excepted)", { skip }, async () => {
  const { umpires, scene } = await load(), U = new umpires.UmpireView(scene).main, h = U.h;
  let looked = 0;
  for (let slot = 1; slot < 60 && looked < 4; slot++) {
    const mode = umpires.handsIn(U.seed, slot);
    if (mode === 'pockets' || (mode === null && looked)) continue;
    looked++;
    for (let u = 0; u <= 1; u += 1 / 26) {
      const now = (slot + u) * umpires.UMP_SLOT - U.idleOff;
      if (u > 0.16 && u < 0.84 && Math.abs(u - 0.5) > 0.03) continue;             // (held in between)
      h.reset(); U.place(0, 0, 0); U.idle(now); U.apply(); U.clasp(true, true, now);
      const most = u > 0.14 && u < 0.86 ? 0.012 : 0.02;                          // (on the way: a finger may brush the cloth)
      for (const side of ['L', 'R']) { const d = depth(h, side); assert.ok(d < most, `${mode || 'behind'}, ${side}, ${(u * umpires.UMP_SLOT).toFixed(2)} s: ${(d * 100).toFixed(1)} cm in his clothes`); }
    }
  }
  assert.ok(looked >= 3, 'behind his back, in front, counting');
});
