// The figures' cloth has no cracks: nothing behind a man shows through his shirt or the seat of his trousers.
// (Thin bright boxes stood round every number: its panels did not breathe with the shirt, and one side of their
// edges had corners the other had not. Looked at in the browser on a magenta ground: 1993 pixels before, none after.)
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
  const root = new URL('../', import.meta.url).href;
  const H = await import('../src/render/humanoid.js'), S = await import('../src/render/stitch.js');
  M = { rig: await H.loadAthlete(root + 'assets/models/'), ...S };
  return M;
}
const places = (g) => {
  const P = g.attributes.position, at = new Map();
  for (let v = 0; v < P.count; v++) { const k = [P.getX(v), P.getY(v), P.getZ(v)].map((x) => Math.round(x * 1e5)).join(); if (!at.has(k)) at.set(k, []); at.get(k).push(v); }
  return [...at.values()].filter((v) => v.length > 1);
};
// a flat plate cut along x = 0: one long edge on the left, `n` short ones on the right
function plate(n) {
  const pos = [-1, 0, 0, 0, 0, 0, 0, 1, 0], idx = [0, 1, 2];
  const at = pos.length / 3; for (let i = 0; i <= n; i++) pos.push(0, i / n, 0); pos.push(1, 0.5, 0);
  for (let i = 0; i < n; i++) idx.push(at + n + 1, at + i + 1, at + i);
  const g = new THREE.BufferGeometry(), c = pos.length / 3;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(c * 3).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos).map((x, i) => (i % 3 === 1 ? x : 0)), 3));
  g.setAttribute('kit', new THREE.BufferAttribute(new Float32Array(c * 2).map((_, i) => (i % 2 ? 1 : i / 2 < 3 ? 1 : 7)), 2));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(c * 4).map((_, i) => (i % 4 ? 0 : i / 4)), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(c * 4).map((_, i) => (i % 4 ? 0 : 1)), 4));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
  return g;
}

test('a long edge is cut where the other side has corners, and nothing moves', { skip }, async () => {
  const { stitch, looseCorners } = await load();
  const g = plate(4), old = g.attributes.position.array.slice();
  assert.equal(looseCorners(g).length, 1);
  assert.equal(stitch(g), 3, 'three corners on it: four triangles instead of one');
  assert.equal(looseCorners(g).length, 0);
  assert.deepEqual([...g.attributes.position.array.slice(0, old.length)], [...old]);
  for (const [a, b] of places(g).filter((v) => v.length === 2 && Math.abs(g.attributes.position.getY(v[0]) % 1) > 1e-6)) {
    assert.equal(g.attributes.skinIndex.getX(a), g.attributes.skinIndex.getX(b), 'the same bone as the corner it meets');
    assert.notEqual(g.attributes.kit.getX(a), g.attributes.kit.getX(b), 'each side its own colour');
    assert.ok(Math.abs(g.attributes.color.getY(b) - g.attributes.position.getY(b)) < 1e-6, 'the paint is what the edge has there');
  }
  // every triangle still faces the way it did
  const P = g.attributes.position, I = g.index.array;
  for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => [P.getX(I[t + k]), P.getY(I[t + k])]); assert.ok((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0); }
});

test('no detail level of the shirt has a corner on a longer edge', { skip }, async () => {
  const { rig, looseCorners } = await load();
  rig.lods.forEach((L, l) => { for (const p of L) assert.equal(looseCorners(p.geo).length, 0, `${p.name}, detail ${l}`); });
});

test('vertices at one place move together: same bones and weights, same normal on the shirt', { skip }, async () => {
  const { rig } = await load();
  rig.lods.forEach((L, l) => { for (const p of L) {
    const g = p.geo, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, N = g.attributes.normal;
    const w = (v) => { const o = {}; for (let k = 0; k < 4; k++) if (SW.getComponent(v, k) > 0) o[SI.getComponent(v, k)] = (o[SI.getComponent(v, k)] || 0) + SW.getComponent(v, k); return o; };
    for (const vs of places(g)) { const a = w(vs[0]); for (const v of vs.slice(1)) {
      const b = w(v); for (const i of new Set([...Object.keys(a), ...Object.keys(b)])) assert.ok(Math.abs((a[i] || 0) - (b[i] || 0)) < 1e-4, `${p.name}, detail ${l}`);
      if (p.name === 'Performance_Polo') assert.ok(N.getX(v) * N.getX(vs[0]) + N.getY(v) * N.getY(vs[0]) + N.getZ(v) * N.getZ(vs[0]) > 0.999, `the shirt's normals, detail ${l}`);
    } }
  } });
});

test('the seat of the trousers: the two halves never part sideways', { skip }, async () => {
  const { rig } = await load();
  rig.lods.forEach((L, l) => {
    const g = L.find((p) => p.name === 'Trousers').geo, P = g.attributes.position, N = g.attributes.normal;
    let n = 0;
    for (let v = 0; v < P.count; v++) if (P.getX(v) === 0 && P.getY(v) > 0.84 && Math.hypot(N.getY(v), N.getZ(v)) > 0.05) { n++; assert.ok(Math.abs(N.getX(v)) < 1e-6, `detail ${l}`); }
    assert.ok(n > 10);
  });
});

test('the number\'s panels (kit slots 10 to 23) breathe with the shirt', () => {
  const src = fs.readFileSync(new URL('../src/render/humanoid.js', import.meta.url), 'utf8');
  const m = src.match(/push \+= 0\.0022 \* br[^;]*step\(k, ([\d.]+)\);/);
  assert.ok(m && +m[1] > 23 && +m[1] < 24, 'the breathing takes in the slots up to 23');
});
