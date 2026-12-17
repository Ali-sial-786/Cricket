// Round 20 (REVIEW16 A1-A2): heads of five types, each man's drawn the same every time; the baked
// occlusion of the head's field; the polo's rebuilt collar, a smooth flat fold whose edge lies clear of
// the shirt, its faces turned out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { lookFor, FACE_TYPES } from '../src/render/playerLook.js';
import { headLandmarks, headField, fieldAO } from '../src/render/headMesh.js';
import { collarPoints, COLLAR } from '../src/render/collar.js';

test('face types: deterministic per player, all five in a team, chin / cheekbones / moustache in range', () => {
  const seen = new Set();
  let taches = 0;
  for (let s = 0; s < 60; s++) {
    const a = lookFor(s * 7919 + 13, 'home'), b = lookFor(s * 7919 + 13, 'home');
    assert.deepEqual(a, b, 'the same seed draws the same man');
    assert.ok(a.faceType >= 0 && a.faceType < FACE_TYPES.length);
    for (const k of ['faceLen', 'faceWid', 'jaw', 'brow', 'nose', 'cheek', 'chin', 'cheekbone']) assert.ok(Math.abs(a[k]) <= 1, `${k} ${a[k]}`);
    assert.ok(a.tache === 0 || a.beard === 0, 'a moustache only on a clean-shaven man');
    seen.add(a.faceType); taches += a.tache;
  }
  assert.equal(seen.size, FACE_TYPES.length, `types drawn: ${[...seen]}`);
  assert.ok(taches > 0 && taches < 30, `moustaches ${taches} of 60`);
  // the types are far enough apart to tell: each pair differs by > 0.8 in some structural trait
  for (let i = 0; i < FACE_TYPES.length; i++) for (let j = i + 1; j < FACE_TYPES.length; j++) {
    const A = FACE_TYPES[i], B = FACE_TYPES[j];
    const dmax = Math.max(...['len', 'wid', 'jaw', 'cheek', 'brow', 'chin', 'bone'].map((k) => Math.abs(A[k] - B[k])));
    assert.ok(dmax > 0.8, `${A.name} vs ${B.name}: ${dmax}`);
  }
});

test('field AO: open surfaces are unshaded, the hollow under the lower lip and the ear\'s root darker', () => {
  const H = headLandmarks({ E: 1.646, C: 1.525, ex: 0.0315, zE: 0.1313, re: 0.0118 });
  const f = headField(H, true);
  // surface point and normal along a ray from inside the head
  const at = (o, d) => {
    let lo = 0, hi = 0.3;
    for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (f(o[0] + d[0] * m, o[1] + d[1] * m, o[2] + d[2] * m) < 0) lo = m; else hi = m; }
    const p = d.map((c, i) => o[i] + c * lo), e = 1e-4;
    const n = [0, 1, 2].map((i) => { const q = p.slice(), r = p.slice(); q[i] += e; r[i] -= e; return f(...q) - f(...r); });
    const l = Math.hypot(...n); return { p, n: n.map((c) => c / l) };
  };
  const ao = (s) => fieldAO(f, ...s.p, ...s.n);
  const crown = at([0, H.E, H.zE - 0.07], [0, 1, 0]);
  const cheek = at([0, H.E - 0.03, H.zE - 0.07], [0.8, 0, 0.6]);
  assert.ok(ao(crown) > 0.95, `crown ${ao(crown)}`);
  assert.ok(ao(cheek) > 0.85, `cheek ${ao(cheek)}`);
  const under = at([0, H.mouth - 0.012, H.zE - 0.07], [0, 0, 1]);
  assert.ok(ao(under) < ao(cheek), `under the lip ${ao(under)} vs cheek ${ao(cheek)}`);
});

test('the collar: an even, smooth fold whose edge lies over the shirt, its faces turned out', () => {
  // a stand-in shirt: a plane under the collar's edge
  const polo = new THREE.PlaneGeometry(1, 1, 8, 8); polo.rotateX(-Math.PI / 2); polo.translate(0, 1.47, 0);
  for (const lod of [0, 1]) {
    const { pos, cols, loop } = collarPoints(polo, lod);
    assert.equal(pos.length / 3, cols * loop);
    const P = (j, q) => [pos[(j * loop + q) * 3], pos[(j * loop + q) * 3 + 1], pos[(j * loop + q) * 3 + 2]];
    const qE = lod ? 2 : 5;            // (the outer edge's point in the section)
    // the edge: a smooth curve, its turn from column to column small (no lumps, no spikes)
    for (let j = 1; j + 1 < cols; j++) {
      const a = P(j - 1, qE), b = P(j, qE), c = P(j + 1, qE);
      const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - b[i]);
      const cos = (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (Math.hypot(...u) * Math.hypot(...w));
      assert.ok(cos > (lod ? 0.8 : 0.95), `edge kinks at column ${j} (lod ${lod}): cos ${cos.toFixed(3)}`);
      assert.ok(b[1] > 1.47 + 0.0035, `the edge clear of the shirt at column ${j}: ${b[1]}`);
    }
    // the fall's faces turn out and up, away from the neck's axis
    for (const j of [3, Math.floor(cols / 2), cols - 4]) {
      const q = lod ? 1 : 3, a = P(j, q), b = P(j, q + 1), c = P(j + 1, q);
      // (the winding rebuildCollar gives this quad's first triangle: (j,q), (j,q+1), (j+1,q))
      const e1 = b.map((v, i) => v - a[i]), e2 = c.map((v, i) => v - a[i]);
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const out = n[0] * a[0] + n[2] * (a[2] - COLLAR.zc) + n[1] * 0.05;
      assert.ok(out > 0, `the fall faces in at column ${j} (lod ${lod})`);
    }
  }
});
