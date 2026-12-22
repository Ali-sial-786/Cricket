// Your own body through your eyes (REVIEW13 #3, round 16): no trunk (the FP_BODY shader cuts everything
// carried by the trunk's bones) and arms from just above the elbows (FP_ELBOW), so looking down you see
// your thighs, pads, boots, forearms, gloves and bat. The cut is clean, decided per vertex by the bones
// that carry it: these tests check that what is kept and what is cut are as intended in the mesh itself.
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
  return (M = { humanoid, rig: humanoid.athleteRig() });
}
// The shader's own test, per vertex: kept through your eyes? (legs, hands, arms from FP_ELBOW; not the trunk)
function keptFP(rig, geo, i, elbow) {
  const SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight, P = geo.attributes.position, I = rig.index;
  const lo = Math.min(I.hipL, I.hipR), hi = Math.max(I.ankleL, I.ankleR);
  let leg = 0, hand = 0, arm = 0;
  for (let k = 0; k < 4; k++) {
    const b = SI.getComponent(i, k), w = SW.getComponent(i, k);
    if (b >= lo && b <= hi) leg += w;
    if (b === I.handL || b === I.handR) hand += w;
    if (b === I.shoulderL || b === I.shoulderR || b === I.elbowL || b === I.elbowR) arm += w;
  }
  if (1 - Math.min(1, arm + hand + leg) > 0.5) return false;
  if (arm > 0.5 && leg + hand < 0.5) {
    const l = P.getX(i) > 0, J = rig.J, S = l ? J.shoulderL : J.shoulderR, H = l ? J.handL : J.handR;
    const a = H.clone().sub(S), t = new THREE.Vector3(P.getX(i), P.getY(i), P.getZ(i)).sub(S).dot(a) / a.lengthSq();
    if (t <= elbow) return false;
  }
  return true;
}

test('through your eyes: no trunk, the legs whole from the thighs, the arms from just above the elbow', { skip }, async () => {
  const { humanoid, rig } = await load();
  const h = new humanoid.Humanoid({ team: 'home', headgear: 'helmet', pads: true, gloves: true, playerGrip: true });
  const g = h.mesh.geometry, P = g.attributes.position, K = g.attributes.kit;
  let shirtKept = 0, padsKept = 0, pads = 0, bootsKept = 0, boots = 0, glovesKept = 0, gloves = 0, lowLeg = 0, lowLegKept = 0;
  for (let i = 0; i < P.count; i++) {
    const k = K.getX(i), keep = keptFP(rig, g, i, humanoid.FP_ELBOW), y = P.getY(i);
    if ((k === 1 || k === 7) && keep && y > 1.1) shirtKept++;
    if (k === 31 && y < 0.75) { pads++; if (keep) padsKept++; }
    if (k === 33) { boots++; if (keep) bootsKept++; }
    if (y < 0.8 && y > 0.15) { lowLeg++; if (keep) lowLegKept++; }
    if (k === 31 && y > 0.95 && Math.abs(P.getX(i)) > 0.4) { gloves++; if (keep) glovesKept++; }
  }
  assert.equal(shirtKept, 0, 'nothing of the shirt above the belt');
  assert.ok(pads > 100 && padsKept === pads, `pads ${padsKept}/${pads}`);
  assert.ok(boots > 50 && bootsKept === boots, `boots ${bootsKept}/${boots}`);
  assert.ok(lowLegKept === lowLeg, `legs below the thighs ${lowLegKept}/${lowLeg}`);
  assert.ok(gloves > 100 && glovesKept === gloves, `gloves ${glovesKept}/${gloves}`);
});

test('your arms end on the bare upper arm, between the sleeve and the elbow; the thighs above the pads', { skip }, async () => {
  const { humanoid, rig } = await load();
  const J = rig.J, a = J.handL.clone().sub(J.shoulderL), e = J.elbowL.clone().sub(J.shoulderL).dot(a) / a.lengthSq();
  const end = humanoid.FP_ELBOW + humanoid.FP_CAP;
  // (the sleeve's hem: the furthest shirt vertex down the arm)
  const h = new humanoid.Humanoid({ team: 'home', headgear: 'helmet', pads: true, gloves: true, playerGrip: true });
  const g = h.mesh.geometry, P = g.attributes.position, K = g.attributes.kit, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
  const onArm = (i) => { let w = 0; for (let k = 0; k < 4; k++) { const b = SI.getComponent(i, k); if (b === rig.index.shoulderL || b === rig.index.elbowL) w += SW.getComponent(i, k); } return w > 0.5; };
  let hem = 0;
  for (let i = 0; i < P.count; i++) if (K.getX(i) === 1 && P.getX(i) > 0.15 && onArm(i)) hem = Math.max(hem, new THREE.Vector3(P.getX(i), P.getY(i), P.getZ(i)).sub(J.shoulderL).dot(a) / a.lengthSq());
  assert.ok(hem < humanoid.FP_ELBOW && end < e, `sleeve to ${hem.toFixed(3)}, the close ${humanoid.FP_ELBOW}..${end.toFixed(2)}, the elbow at ${e.toFixed(3)}`);
  assert.ok(humanoid.FP_CAP * a.length() > 0.03, 'the close is long enough to be round, not a point');
  // the thigh's close ends above the knee, so the pad's top has a leg in it
  const [t0, tc] = humanoid.FP_THIGH;
  assert.ok(t0 + tc < 0.8 && tc * J.hipL.distanceTo(J.kneeL) > 0.05, `thigh close ${t0}..${t0 + tc}`);
});

test('your arm\'s close is drawn round the upper arm\'s own centre line, not off it', { skip }, async () => {
  // (the bind pose's arm is bent at the elbow: a close round the shoulder-hand line had its point outside the arm,
  // a cone leaning off the end of the sleeve -- "the sleeve end is pointed")
  const { humanoid, rig } = await load();
  const J = rig.J, a = J.handL.clone().sub(J.shoulderL), bend = humanoid.armBend(J, 'L');
  const h = new humanoid.Humanoid({ team: 'home', headgear: 'helmet', pads: true, gloves: true, playerGrip: true });
  const g = h.mesh.geometry, P = g.attributes.position, K = g.attributes.kit, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
  const T = humanoid.FP_ELBOW + humanoid.FP_CAP - humanoid.FP_DOME / 2, c = new THREE.Vector3(); let n = 0;
  for (let i = 0; i < P.count; i++) {
    if (K.getX(i) !== 5 || P.getX(i) < 0.15) continue;
    let w = 0; for (let k = 0; k < 4; k++) { const b = SI.getComponent(i, k); if (b === rig.index.shoulderL || b === rig.index.elbowL) w += SW.getComponent(i, k); }
    const v = new THREE.Vector3(P.getX(i), P.getY(i), P.getZ(i)), t = v.clone().sub(J.shoulderL).dot(a) / a.lengthSq();
    if (w > 0.5 && Math.abs(t - T) < 0.02) { c.add(v); n++; }
  }
  c.divideScalar(n);
  const onLine = J.shoulderL.clone().add(a.clone().add(bend).multiplyScalar(T)), old = J.shoulderL.clone().add(a.clone().multiplyScalar(T));
  assert.ok(n > 10 && c.distanceTo(onLine) < 0.025, `the arm's centre ${(c.distanceTo(onLine) * 100).toFixed(1)} cm off the close's axis (${n} vertices)`);
  assert.ok(c.distanceTo(old) > 0.05, 'the shoulder-hand line is off the arm (why the bend is needed)');
  assert.ok(humanoid.FP_DOME * a.length() < 0.6 * 0.045, 'the close is a low dome, not a cone');
});

test('two looks through your eyes: the headset\'s, and a monitor\'s with whole arms; off again it is everyone\'s material', { skip }, async () => {
  const { humanoid } = await load();
  const h = new humanoid.Humanoid({ team: 'home', headgear: 'helmet', pads: true, gloves: true, playerGrip: true }), everyones = h.mesh.material;
  const has = () => ['FP_BODY', 'FP_DESK'].map((d) => !!(h.mesh.material.defines || {})[d]);
  h.setGhost(true);
  assert.notEqual(h.mesh.material, everyones); assert.deepEqual(has(), [true, false], 'headset');
  h.setGhost(true, true);
  assert.deepEqual(has(), [true, true], 'monitor');
  h.setGhost(true);
  assert.deepEqual(has(), [true, false], 'and back');
  h.setGhost(true, true); h.setGhost(false, true);
  assert.equal(h.mesh.material, everyones); assert.deepEqual(has(), [false, false], 'off');
});
