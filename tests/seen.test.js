// What the headset's graphics chip is given to draw of the players (DECISIONS P21, P22): only triangles that can be seen, the
// right way out, in programs that throw no pixel away, and your own body in the program that steps aside for the ball and your
// blade only while something is in the way. Needs three.js (npm install); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { shotTrack } from './battingTracks.js';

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
  const root = new URL('../', import.meta.url).href, H = await import('../src/render/humanoid.js'), O = await import('../src/render/ownBody.js');
  const clips = await import('../src/render/clips.js'), shots = await import('../src/render/shots.js');
  await H.loadAthlete(root + 'assets/models/'); await clips.loadClips(root + 'assets/anim/'); await shots.loadShots(root + 'assets/anim/');
  return (M = { H, O, rig: H.athleteRig() });
}
const ME = { team: 'home', headgear: 'helmet', pads: true, gloves: true, playerGrip: true };
const KINDS = { batter: { team: 'away', headgear: 'helmet', pads: true, gloves: true }, keeper: { team: 'away', headgear: 'cap', keeper: true, pads: true, gloves: true }, fielder: { team: 'away', headgear: 'cap' }, umpire: { team: 'umpire', headgear: 'hat' } };
// A corner's weight on each part of the body, and whether it is bare skin.
function partsOf(rig, geo, i) {
  const SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight, B = rig.index, w = { hand: 0, arm: 0, leg: 0, skin: geo.attributes.kit.getX(i) === 5 };
  for (let k = 0; k < 4; k++) { const n = rig.bones[SI.getComponent(i, k)], v = SW.getComponent(i, k); if (/^hand/.test(n)) w.hand += v; if (/^(shoulder|elbow)/.test(n)) w.arm += v; if (/^(hip|knee|ankle)[LR]$/.test(n)) w.leg += v; }
  void B; return w;
}

test('only what can be seen is drawn: no hands inside gloves, and of yourself your arms and legs alone', { skip }, async () => {
  const { H, rig } = await load();
  for (const kind of ['batter', 'keeper']) for (const lod of [0, 1]) {
    const h = new H.Humanoid(KINDS[kind]); h.setLod(lod);
    const g = h.mesh.geometry, I = g.index.array; let bare = 0;
    for (let t = 0; t < I.length; t += 3) if ([0, 1, 2].every((j) => { const p = partsOf(rig, g, I[t + j]); return p.skin && p.hand > 0.76; })) bare++;
    assert.equal(bare, 0, `${kind}, detail level ${lod}: ${bare} triangles of a bare hand inside a glove`);
  }
  const h = new H.Humanoid(ME), all = h.mesh.geometry, whole = all.index.count / 3;
  h.setGhost(true);
  const g = h.mesh.geometry, I = g.index.array, drawn = I.length / 3;
  for (const k in all.attributes) assert.equal(g.attributes[k], all.attributes[k], `${k}: the same buffer, not a copy`);
  let trunk = 0; const corners = new Set(I);
  for (let t = 0; t < I.length; t += 3) if ([0, 1, 2].every((j) => { const p = partsOf(rig, g, I[t + j]); return p.hand + p.arm + p.leg < 0.5; })) trunk++;
  assert.equal(trunk, 0, 'nothing of your trunk or head');
  assert.ok(drawn < 0.6 * whole && drawn > 0.3 * whole, `${drawn} of ${whole} triangles`);
  // (and all the rest is there: every corner of your gloves, pads and boots that any triangle of the whole figure has)
  const K = g.attributes.kit, P = g.attributes.position, had = new Set(all.index.array); let lost = 0, n = 0;
  for (const i of had) { const p = partsOf(rig, g, i); if ((K.getX(i) === 31 || K.getX(i) === 33 || (K.getX(i) === 0 && P.getY(i) < 0.9)) && p.hand + p.leg > 0.5) { n++; if (!corners.has(i)) lost++; } }
  assert.ok(n > 3000 && lost === 0, `${lost} of ${n} corners of your gloves, pads and boots lost`);
  h.setGhost(false); assert.equal(h.mesh.geometry, all, 'whole again');
});

test('the boots are the right way out, and the gloves\' cuffs are closed', { skip }, async () => {
  const { H, rig } = await load(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const [kind, o] of Object.entries(KINDS)) for (const lod of [0, 1]) {
    const h = new H.Humanoid(o); h.setLod(lod);
    // (each boot: the volume its upper and sole enclose, about its own middle)
    const g = h.mesh.geometry, P = g.attributes.position, K = g.attributes.kit, I = g.index.array;
    for (const s of [1, -1]) for (const slot of [33, 0]) {
      const T = []; for (let t = 0; t < I.length; t += 3) if (K.getX(I[t]) === slot && P.getX(I[t]) * s > 0 && P.getY(I[t]) < (slot ? 0.2 : 0.06)) T.push(t);
      const m = new THREE.Vector3(); let vol = 0; for (const t of T) for (let j = 0; j < 3; j++) m.addScaledVector(a.fromBufferAttribute(P, I[t + j]), 1 / (3 * T.length));
      for (const t of T) { a.fromBufferAttribute(P, I[t]).sub(m); b.fromBufferAttribute(P, I[t + 1]).sub(m); c.fromBufferAttribute(P, I[t + 2]).sub(m); vol += a.dot(b.cross(c)) / 6; }
      assert.ok(T.length > 5 && vol > 1e-5, `${kind}, detail level ${lod}: a boot's ${slot ? 'upper' : 'sole'} is inside out (${(vol * 1e6).toFixed(0)} cm3, ${T.length} triangles)`);
    }
  }
  // (a cuff is closed at the hand's end: under a cocked wrist you looked in there, and out through its far side)
  const ray = new THREE.Raycaster(), one = new THREE.BufferGeometry();
  for (const kind of ['batter', 'keeper']) {
    const h = new H.Humanoid(KINDS[kind]), g = h.mesh.geometry, P = g.attributes.position, I = g.index.array;
    for (const s of ['L', 'R']) {
      // (the piece of the mesh that goes round the forearm 6 cm up from the wrist)
      const inv = rig.inverses[rig.index['hand' + s]], to = inv.clone().invert(), L = Array.from({ length: P.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(inv)), at = new Map(), up = L.map((v, i) => { const k = [v.x, v.y, v.z].map((x) => Math.round(x * 1e4)).join(); if (!at.has(k)) at.set(k, i); return at.get(k); });
      const top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }; for (let t = 0; t < I.length; t += 3) { up[top(I[t + 1])] = top(I[t]); up[top(I[t + 2])] = top(I[t]); }
      const cuff = new Set(); for (const i of new Set(I)) { const v = L[i]; if (g.attributes.kit.getX(i) === 31 && Math.abs(v.y - 0.06) < 0.02 && Math.hypot(v.x, v.z) < 0.08) cuff.add(top(i)); }
      one.setAttribute('position', P); one.setIndex(Array.from(I).filter((_, k) => cuff.has(top(I[k - k % 3]))));
      const m = new THREE.Mesh(one, new THREE.MeshBasicMaterial({ side: THREE.FrontSide })); let open = 0, n = 0;
      for (let x = -0.02; x <= 0.021; x += 0.01) for (let z = -0.03; z <= 0.031; z += 0.01) { const from = new THREE.Vector3(x, -0.2, z).applyMatrix4(to), d = new THREE.Vector3(x, 0.01, z).applyMatrix4(to).sub(from); ray.far = d.length(); ray.set(from, d.normalize()); n++; if (!ray.intersectObject(m).length) open++; }
      assert.ok(one.index.count > 300 && open === 0, `${kind}'s ${s} cuff: ${open} of ${n} looks go in at the hand's end`);
    }
  }
});

// What a program's text comes to with these defines (only the #if lines the kit's own text has are followed).
function resolved(src, defs) {
  const out = [], st = [], on = () => st.every((x) => x.on);
  const test1 = (e) => { let m; if ((m = /^#ifdef\s+(\w+)/.exec(e))) return defs.has(m[1]); if ((m = /^#ifndef\s+(\w+)/.exec(e))) return !defs.has(m[1]); return new Function('defined', 'return ' + e.replace(/^#(el)?if/, ''))((n) => defs.has(n)); };
  for (const l of src.replace(/defined\s*\(\s*(\w+)\s*\)/g, "defined('$1')").split('\n')) {
    const t = l.trim();
    if (/^#if(n?def)?\b/.test(t)) st.push({ on: test1(t.replace(/\/\/.*/, '')) }); else if (/^#else/.test(t)) st[st.length - 1].on = !st[st.length - 1].on; else if (/^#endif/.test(t)) st.pop();
    else if (on()) { const m = /^#define\s+(\w+)/.exec(t); if (m) defs.add(m[1]); out.push(l.replace(/\/\/.*/, '')); }
  }
  assert.equal(st.length, 0); return out.join('\n');
}
test('no player\'s program throws pixels away but the one that steps aside for the ball', { skip }, async () => {
  const { H } = await load(), h = new H.Humanoid(ME), text = (m) => {
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
    m.onBeforeCompile(sh); return resolved(sh.fragmentShader, new Set(Object.keys(m.defines || {})));
  };
  assert.ok(!/\bdiscard\b/.test(text(h.mesh.material)), 'everyone\'s');
  assert.equal(h.mesh.material.side, THREE.FrontSide);
  h.setGhost(true); h.cut = false; h.useMaterial();
  assert.ok(!/\bdiscard\b/.test(text(h.mesh.material)), 'your own body with nothing in the way');
  h.cut = true; h.useMaterial();
  assert.ok(/\bdiscard\b/.test(text(h.mesh.material)), 'the cutting one cuts');
  assert.equal(h.mesh.material.side, THREE.FrontSide, 'outsides only');
});

// The shader's cut (humanoid.js, FP_CUT) at a point of your body for one eye.
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const _d = { v: null };
function cutAt(p, limbs, E, ball, b0, b1) {
  const V = _d.v || (_d.v = Array.from({ length: 6 }, () => new THREE.Vector3())), d = V[0].subVectors(p, E), dl = d.length(); d.multiplyScalar(1 / dl);
  let cut = (1 - sm(0.12, 0.2, dl)) * limbs;
  if (ball) { const b = V[1].subVectors(ball, E), bl = b.length(), c = d.dot(b) / bl, ang = Math.sqrt(Math.max(0, 1 - c * c)) / Math.max(c, 1e-3), rad = 0.075 / bl + 0.012; if (dl <= bl && c >= 0) cut = Math.max(cut, 1 - sm(rad, rad * 1.5, ang)); }
  if (b0) {
    const a0 = V[2].subVectors(b0, E), a1 = V[3].subVectors(b1, E), n = V[4].crossVectors(a0, a1), l = n.length(); n.multiplyScalar(1 / l);
    const far = Math.min(a0.length(), a1.length()), w = 0.06 / Math.max(far, 0.2) + 0.01;
    if (dl <= far && V[5].crossVectors(a0, d).dot(n) >= 0 && V[5].crossVectors(d, a1).dot(n) >= 0) cut = Math.max(cut, (1 - sm(w * 0.8, w * 2.2, Math.abs(d.dot(n)))) * (1 - limbs));
  }
  return cut;
}
test('your body steps aside whenever something of it is in the way, and is drawn the cheap way whenever nothing is', { skip }, async () => {
  const { H } = await load();
  const { PlayerBodyView } = await import('../src/render/playerBody.js');
  const body = new PlayerBodyView(new THREE.Scene()), A = body.actor, h = A.h, P = new THREE.Vector3(), bp = new THREE.Vector3(), bq = new THREE.Quaternion(), hp = new THREE.Vector3(), hq = new THREE.Quaternion(), E = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1), D = new THREE.Vector3(0, 0, -1), f = new THREE.Vector3();
  h.root.scale.setScalar(h.baseScale * 1.62 / (A.headRestY * h.baseScale + 0.11));
  let seed = 5; const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * seed / 2147483647; };
  body.inside = true;                 // (seen through its own eyes: the arms keep clear of them)
  let missed = 0, cuts = 0, looks = 0, quiet = 0, cheap = 0; const M4 = new THREE.Matrix4(), v4 = new THREE.Vector4();
  for (const name of ['cover_drive', 'pull', 'sweep', 'forward_defence', 'cut', 'waggle']) {
    const trk = shotTrack(name); body.reset(); h.setGhost(false);
    trk.forEach((e, i) => {
      bp.copy(e.bp); bq.copy(e.bq); body.update(e.dt, e.t, bp, bq, null, e.head, e.extra, e.off, e.turn || 0, null);
      hp.copy(e.head.p); hq.copy(e.head.q); f.set(0, 0, -1).applyQuaternion(hq).setY(0).normalize(); D.lerp(f, Math.min(1, e.dt * 4)).normalize();
      if (i % 24) return;
      h.setGhost(true); h.fpShift(f.copy(D).multiplyScalar(-0.12)); h.update();
      const g = h.mesh.geometry, pos = g.attributes.position, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, K = g.attributes.kit, sk = h.mesh.skeleton, B = h.boneList.map((b, k) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, sk.boneInverses[k])), pts = [], seen = new Set();
      for (let k = 0; k < g.index.count; k += 5) {
        const c = g.index.array[k]; if (seen.has(c)) continue; seen.add(c); const w = partsOf(H.athleteRig(), g, c); void K;
        M4.elements.fill(0); for (let q = 0; q < 4; q++) { const s = SW.getComponent(c, q); if (s) for (let r = 0; r < 16; r++) M4.elements[r] += s * B[SI.getComponent(c, q)].elements[r]; }
        v4.fromBufferAttribute(pos, c).setW(1).applyMatrix4(M4); pts.push([new THREE.Vector3(v4.x, v4.y, v4.z), Math.min(1, w.arm + w.hand)]);
      }
      const G = [new THREE.Vector3(0, -0.24, 0).applyQuaternion(bq).add(bp), new THREE.Vector3(0, -0.78, 0).applyQuaternion(bq).add(bp)];
      // (the ball at the bowler's end, about to pitch, at the bat, and past you anywhere in front; the blade where it is, or anywhere near)
      const balls = [[null, null], [P.clone().set(0.3, 2.1, -18), null], [P.clone().set(rnd(-0.4, 0.6), rnd(0.03, 1.4), rnd(-7, -2)), G], [G[1].clone().add(P.set(rnd(-0.1, 0.1), rnd(-0.1, 0.4), -0.05)), G], [P.clone().set(rnd(-12, 12), rnd(0.03, 6), rnd(-14, 0)), G]];
      for (const [ball, blade] of balls) {
        h.seeThrough(ball, blade && blade[0], blade && blade[1], 0.06, hp); let worst = 0, near = 9;
        for (const s of [-0.034, 0.034]) { E.set(s, 0, 0).applyQuaternion(hq).add(hp); for (const [p, a] of pts) { worst = Math.max(worst, cutAt(p, a, E, ball, blade && blade[0], blade && blade[1])); if (a > 0.1) near = Math.min(near, p.distanceTo(E)); } }
        looks++; if (worst > 0.02) { cuts++; if (!h.cut) missed++; }
        if (!blade && near > 0.23) { quiet++; if (!h.cut) cheap++; }      // (an arm nearer than that, in a finish held up by your face, may fade)
      }
      h.setGhost(false);
    });
  }
  void Z;
  assert.equal(missed, 0, `${missed} of ${cuts} looks with something of you in the way were drawn whole`);
  assert.ok(cuts > 5, `only ${cuts} of ${looks} looks have anything in the way: nothing tried`);
  assert.ok(quiet > 0.75 * looks * 2 / 5 && cheap > 0.95 * quiet, `with no ball in play the cheap program is used in ${cheap} of ${quiet} looks (of ${looks * 2 / 5}) with nothing of you by your eyes`);
});
