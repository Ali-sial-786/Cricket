// Your own body through your eyes (REVIEW13 #3): the trunk ends at your belt (the shader dissolves it
// above FP_WAIST), closed there by a lid inside the trousers' top, so looking down you see the top of
// a solid body under you, your forearms, gloves, bat and pads, never a chest and shoulder under your
// chin nor the inside of a shell. The lid is part of the full-detail mesh only (no far-figure cost).
// The figure tests need three.js (npm install); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';

function shimBrowser() {
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  globalThis.fetch = async (url) => {
    const buf = fs.readFileSync(new URL(url));
    return { ok: true, status: 200, json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  };
}
let M = null;
async function load() {
  if (M) return M;
  shimBrowser();
  const root = new URL('../', import.meta.url).href;
  const humanoid = await import('../src/render/humanoid.js');
  const gear = await import('../src/render/gear.js');
  await humanoid.loadAthlete(root + 'assets/models/');
  return (M = { humanoid, gear, rig: humanoid.athleteRig() });
}
// the lid's vertices in a merged figure geometry: trousers' slot, on the hips bone alone, at the lid's height
function lidVerts(geo, rig, y) {
  const P = geo.attributes.position, K = geo.attributes.kit, SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight, out = [];
  for (let i = 0; i < P.count; i++) {
    if (Math.abs(P.getY(i) - y) > 1e-4 || Math.abs(K.getX(i) - 4) > 0.1) continue;
    if (SI.getX(i) !== rig.index.hips || Math.abs(SW.getX(i) - 1) > 1e-6) continue;
    out.push([P.getX(i), P.getZ(i)]);
  }
  return out;
}

test('the waist lid closes the trousers at the belt, inside their own section, on the full-detail mesh only', { skip }, async () => {
  const { humanoid, gear, rig } = await load();
  const h = new humanoid.Humanoid({ team: 'home', headgear: 'helmet', pads: true, gloves: true, playerGrip: true });
  const near = h.mesh.geometry, lid = lidVerts(near, rig, gear.WAIST_LID);
  assert.equal(lid.length, 25, 'a fan: the centre and 24 round it');
  // inside the trousers at that height in every direction (never shows through them from outside)
  const T = rig.lods[0].find((p) => p.name === 'Trousers').geo.attributes.position, cz = 0.05;
  for (const [x, z] of lid) {
    const a = Math.atan2(x, z - cz), r = Math.hypot(x, z - cz);
    let out = 0;
    for (let i = 0; i < T.count; i++) {
      if (Math.abs(T.getY(i) - gear.WAIST_LID) > 0.012) continue;
      const b = Math.atan2(T.getX(i), T.getZ(i) - cz);
      if (Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.35) out = Math.max(out, Math.hypot(T.getX(i), T.getZ(i) - cz));
    }
    assert.ok(r < out, `lid point ${r.toFixed(3)} m out, trousers ${out.toFixed(3)} m`);
  }
  // under the band where the trunk dissolves, above the hip joints
  assert.ok(gear.WAIST_LID < humanoid.FP_WAIST[0] && humanoid.FP_WAIST[0] < humanoid.FP_WAIST[1]);
  assert.ok(gear.WAIST_LID > rig.J.hips.y, 'above the hip joint: the thighs swing under it');
  // the far mesh has none
  h.setLod(1);
  assert.equal(lidVerts(h.mesh.geometry, rig, gear.WAIST_LID).length, 0);
});

test('your upper arms are cut close to your eyes only: whole beyond FP_NEAR', { skip }, async () => {
  const { humanoid } = await load();
  const [a, b] = humanoid.FP_NEAR;
  assert.ok(a >= 0.3 && b <= 0.55 && a < b, `${a}..${b}`);
});
