// The generated head's shape (headMesh.js; REVIEW13 #5: "long thin neck columns, flat chins, barely
// modelled mouths", a light seam down the neck): no crease down the midline, an adult jaw (11-13
// cm across its angles, its lower border clear of the neck), a chin that stands forward of the throat,
// lips that stand off the face with their corners tucked in. Pure geometry (the field).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headLandmarks, headField } from '../src/render/headMesh.js';

const H = headLandmarks({ E: 1.646, C: 1.525, ex: 0.0315, zE: 0.1313, re: 0.0118 });
const f = headField(H, true);
// the surface along a ray from inside: (x, y, z) start, direction d; the distance to it
function surf(p, d, max = 0.3) {
  let lo = 0, hi = max;
  if (f(p[0], p[1], p[2]) >= 0) return 0;
  for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (f(p[0] + d[0] * m, p[1] + d[1] * m, p[2] + d[2] * m) < 0) lo = m; else hi = m; }
  return lo;
}

test('no crease down the middle of the chin, throat and neck', () => {
  const e = 0.0015;
  for (let y = 1.44; y < H.mouth - 0.008; y += 0.004) {      // (above, the nose's own ridge is round, not a crease)
    // the front surface on the midline at this height
    const zs = 0.03 + surf([0, y, 0.03], [0, 0, 1]);
    const z = zs - 0.0005;       // just inside it
    const d0 = f(0, y, z), d1 = f(e, y, z);
    // a crease is a kink in x: the field's second difference across x = 0 as big as its slope; smooth, it is O(e^2)
    const second = Math.abs(2 * (d1 - d0));
    assert.ok(second < 0.0001, `crease at y=${y.toFixed(3)}: ${second.toExponential(2)}`);
  }
});

test('an adult jaw: 11-13 cm across its angles (skin), its lower border standing off the throat', () => {
  const gy = H.C + 0.036, gz = H.zE - 0.086;
  const half = surf([0, gy, gz], [1, 0, 0]);
  assert.ok(half > 0.055 && half < 0.066, `across the angles ${(2 * half * 100).toFixed(1)} cm (skin over the jaw and its muscle)`);
  // the chin's front is well forward of the throat's front just under it
  const chinZ = surf([0, H.C + 0.01, 0.05], [0, 0, 1]) + 0.05;
  const throatZ = surf([0, H.C - 0.035, 0.0], [0, 0, 1]);
  assert.ok(chinZ - throatZ > 0.04, `chin ${chinZ.toFixed(3)} throat ${throatZ.toFixed(3)}`);
});

test('lips stand off the face: the lips forward of the skin beside the mouth (filled out beside the nose since REVIEW15), the corners tucked in', () => {
  const mid = surf([0, H.mouth + 0.004, 0.05], [0, 0, 1]);
  const side = surf([0.03, H.mouth + 0.004, 0.05], [0, 0, 1]);
  const corner = surf([0.0205, H.mouth, 0.05], [0, 0, 1]);
  const lipEdge = surf([0.013, H.mouth + 0.004, 0.05], [0, 0, 1]);
  assert.ok(mid - side > 0.007, `lips ${((mid - side) * 1000).toFixed(1)} mm proud`);
  assert.ok(lipEdge - corner > 0.0015, `corner tucked ${((lipEdge - corner) * 1000).toFixed(1)} mm`);
});

test('the neck ends inside the chest, under the collar: no tube of skin running down inside the trunk', () => {
  // (open below, the head's downward rays ran ~0.7 m down it; posed, that skin came out at the small of the back)
  assert.ok(f(0, H.E - 0.25, H.zE - 0.1) < 0, 'neck at the collar');
  for (const y of [H.E - 0.36, 1.2, 1.0]) assert.ok(f(0, y, H.zE - 0.1) > 0, `no neck at y ${y.toFixed(2)}`);
});

test('the head mesh has no folded triangles, and rows close enough over the brow and eyes to hold their shape', async () => {
  // (REVIEW15 / round 19: a single row of triangles spanned 12 mm from the brow ridge down into the socket,
  // and its bump glittered at 0.8 m; the lid's fold overhung the lid and the ray mesh folded under it)
  const THREE = await import('three');
  const { buildHead } = await import('../src/render/headMesh.js');
  const g = buildHead(H, 0, { head: 1, neck: 2, chest: 3 }, 1.56);
  const P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color, I = g.index.array;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Vector3(), t = new THREE.Vector3();
  let flipped = 0;
  for (let k = 0; k < I.length; k += 3) {
    if (C.getY(I[k]) > 0.5) continue;           // (the ears have their own normals)
    a.fromBufferAttribute(P, I[k]); b.fromBufferAttribute(P, I[k + 1]); c.fromBufferAttribute(P, I[k + 2]);
    // (nor the parting between the lips: a groove 2 mm high, where a row that lands in it folds; it is drawn dark)
    if (Math.abs(a.y - H.mouth) < 0.004 && Math.abs(a.x) < 0.022 && a.z > H.zF - 0.012) continue;
    const n = b.sub(a).cross(c.sub(a));
    m.set(0, 0, 0); for (let j = 0; j < 3; j++) m.add(t.fromBufferAttribute(N, I[k + j]));
    if (n.dot(m) < 0) flipped++;
  }
  assert.equal(flipped, 0, `${flipped} folded triangles`);
  // over the eye's middle, from the brow down to the lower lid: no two neighbouring vertices of a column more than 9 mm apart (the brow's underside is the steepest; it was 23 mm)
  let worst = 0;
  for (let v = 1; v < P.count; v++) {
    if (C.getY(v) > 0.5) continue;
    const x = P.getX(v), y = P.getY(v) - H.E;
    if (Math.abs(Math.abs(x) - H.ex) > 0.006 || y < -0.012 || y > 0.03 || P.getZ(v) < H.zE + 0.006) continue;   // (in front of the eyeball's middle: not inside the lids' opening)
    // the vertex in the next row of the same column is `n` on (rays: 1 + row * n + column)
    for (const n of [72]) { const u = v + n; if (u < P.count && C.getY(u) < 0.5 && P.getY(u) - H.E > -0.014 && P.getZ(u) > H.zE + 0.006) { a.fromBufferAttribute(P, v); b.fromBufferAttribute(P, u); worst = Math.max(worst, a.distanceTo(b)); } }
  }
  assert.ok(worst < 0.009, `rows ${(worst * 1000).toFixed(1)} mm apart over the eye`);
});
