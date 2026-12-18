// The polo's collar, rebuilt (REVIEW16 A2: the source's collar was a decimated ring, lumpy in plan and
// in height, that read as a wavy tube with spikes at its points). Bind space, at load, once per LOD.
//
// A stand rises from the shirt's neckline and leans in toward the neck; at its top it folds over, and
// the fall comes down and out over it to a smooth outer edge lying on the yoke, a few millimetres
// clear of the shirt (ray-cast down onto the polo for each column), its ends at the front the
// collar's points, longer and lower. One closed cross-section swept round the neck in even steps of
// angle, its ends capped: the edge is a smooth ellipse, straight between its columns, at every LOD.
// Skin weights and colour come from the nearest polo vertex, so the collar moves with the yoke it lies
// on. Kit slot 2 (trim) with a baked occlusion: the stand's inside and the fall's underside dark.
import * as THREE from 'three';

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

export const COLLAR = {
  zc: 0.028,                  // the ellipses' centre (bind z); x = 0
  neck: [0.089, 0.062],       // the shirt's neckline (semi-axes x, z): the stand's foot
  fold: [0.07, 0.071, 0.03],  // the fold at the stand's top (semi x, semi z, centre z): ~1 cm clear of the neck
  edge: [0.104, 0.079],       // the fall's outer edge
  open: 0.04,                  // half the opening at the front (rad): the placket between the points
  yNeck: 1.488, yFold: 1.516,
};

// Highest point of the polo under (x, z) (or -1 off it); hit (if given) gets its triangle and weights.
function polyHeight(P, I, x, z, hit = null) {
  let best = -1;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ax = P.getX(a), az = P.getZ(a), bx = P.getX(b), bz = P.getZ(b), cx = P.getX(c), cz = P.getZ(c);
    if (Math.max(ax, bx, cx) < x || Math.min(ax, bx, cx) > x || Math.max(az, bz, cz) < z || Math.min(az, bz, cz) > z) continue;
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-12) continue;
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
    const y = l1 * P.getY(a) + l2 * P.getY(b) + l3 * P.getY(c);
    if (y > best && y < 1.6) { best = y; if (hit) { hit.v = [a, b, c]; hit.w = [l1, l2, l3]; } }
  }
  return best;
}

// The collar's points for one LOD: { pos, ao, cols, loop } (cols columns of loop points each, in order
// round the neck from the left point to the right, the back in the middle).
export function collarPoints(polo, lod, C = COLLAR) {
  const P = polo.attributes.position, I = polo.index.array;
  const cols = lod ? 17 : 49, a0 = C.open, a1 = 2 * Math.PI - C.open;
  const pos = [], ao = [];
  // the cross-section, (out, up) offsets from the fold, the fall's length t = 0..1 to the edge, for LOD 0;
  // LOD 1 keeps its corners
  const loop = lod ? ['foot', 'crest', 'edge', 'under', 'back'] : ['foot', 'standIn', 'crest', 'crestOut', 'fall', 'edge', 'under', 'back'];
  let yPrev = null;
  for (let j = 0; j < cols; j++) {
    const a = mix(a0, a1, j / (cols - 1)), s = Math.sin(a), c = Math.cos(a);
    // how near the front end this column is: the points longer and lower there
    const end = ss(0.85, 0.0, Math.min(a - a0, a1 - a));
    const front = ss(1.6, 0.3, Math.min(a, 2 * Math.PI - a));     // (the front half drops toward the chest)
    const N = [s * C.neck[0], C.zc + c * C.neck[1]];
    const F = [s * C.fold[0], C.fold[2] + c * C.fold[1]];
    const eo = 1 + 0.06 * end;
    const O = [s * C.edge[0] * eo, C.zc + c * C.edge[1] * eo + 0.012 * end * c];
    const yN = C.yNeck - 0.006 * front - 0.006 * end;
    const yF = C.yFold - 0.006 * front - 0.004 * end;
    let yS = polyHeight(P, I, O[0], O[1]);
    if (yS < 0) yS = yPrev != null ? yPrev : yN - 0.01;
    yPrev = yS;
    const yO = Math.max(yS + 0.006, Math.max(yF - 0.036, Math.min(yF - 0.012, yS + 0.0075)) - 0.006 * end);   // (the points no longer than a real one's)
    // the outward direction in plan at the fold, for the crest's rounding
    const ol = Math.hypot(O[0] - F[0], O[1] - F[1]) || 1, ux = (O[0] - F[0]) / ol, uz = (O[1] - F[1]) / ol;
    const at = (h, y, k) => { pos.push(h[0], y, h[1]); ao.push(k); };
    const lerp2 = (A, B, t) => [mix(A[0], B[0], t), mix(A[1], B[1], t)];
    const off = (A, d) => [A[0] + ux * d, A[1] + uz * d];
    for (const q of loop) {
      if (q === 'foot') at(off(N, -0.003), yN - 0.006, 0.45);
      else if (q === 'standIn') at(off(F, -0.0025), yF - 0.006, 0.62);
      else if (q === 'crest') at(off(F, -0.0005), yF + 0.0012, 0.95);
      else if (q === 'crestOut') at(off(F, 0.0045), yF + 0.0004, 1.0);
      else if (q === 'fall') { const t = 0.55; at(off(lerp2(F, O, t), 0.0015), mix(yF, yO, t) + 0.0025, 1.0); }
      else if (q === 'edge') at(off(O, 0.0015), yO + 0.0012, 0.95);
      else if (q === 'under') at(off(O, -0.0015), yO - 0.0018, 0.7);
      else if (q === 'back') { const t = 0.55; at(lerp2(O, N, t), mix(yO, yN, t) - 0.0025, 0.5); }
    }
  }
  return { pos, ao, cols, loop: loop.length };
}

// Replace the collar in a Details_Shirt geometry (slot 2 above 1.36 m, but its trim down the placket's V
// below the points: it edges the shirt's opening) with the built one. Returns a new geometry; attributes as the model's parts.
export function rebuildCollar(shirt, polo, lod) {
  const P = shirt.attributes.position, K = shirt.attributes.kit, I = shirt.index.array;
  const isCollar = (v) => K.getX(v) === 2 && P.getY(v) > 1.36;
  const placket = (v) => Math.abs(P.getX(v)) < 0.03 && P.getZ(v) > 0.05 && P.getY(v) < 1.478;
  const keepT = [];
  for (let t = 0; t < I.length; t += 3) {
    const v = [I[t], I[t + 1], I[t + 2]];
    if (v.every(isCollar) && !v.every(placket)) continue;
    keepT.push(...v);
  }
  // (the old collar's vertices dropped, the rest renumbered: nothing else reads stray points)
  const map = new Int32Array(P.count).fill(-1), used = [];
  for (const v of keepT) if (map[v] < 0) { map[v] = used.length; used.push(v); }
  const { pos, ao, cols, loop } = collarPoints(polo, lod);
  const n0 = used.length, nN = pos.length / 3, n = n0 + nN;
  const out = new THREE.BufferGeometry();
  const copy = (name, size, Arr) => { const src = shirt.attributes[name].array, a = new Arr(n * size); used.forEach((v, i) => { for (let k = 0; k < size; k++) a[i * size + k] = src[v * size + k]; }); return a; };
  const p = copy('position', 3, Float32Array), nr = copy('normal', 3, Float32Array), col = copy('color', 3, Float32Array);
  const kit = copy('kit', 2, Float32Array), si = copy('skinIndex', 4, Uint16Array), sw = copy('skinWeight', 4, Float32Array);
  // skin and colour from the nearest polo vertex near the neckline
  const PP = polo.attributes.position, PSI = polo.attributes.skinIndex, PSW = polo.attributes.skinWeight, PC = polo.attributes.color;
  const near = [];
  for (let v = 0; v < PP.count; v++) if (PP.getY(v) > 1.4) near.push(v);
  for (let i = 0; i < nN; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], o = n0 + i;
    p[o * 3] = x; p[o * 3 + 1] = y; p[o * 3 + 2] = z;
    let best = Infinity, b = 0;
    for (const v of near) { const d = (PP.getX(v) - x) ** 2 + (PP.getY(v) - y) ** 2 + (PP.getZ(v) - z) ** 2; if (d < best) { best = d; b = v; } }
    // (the fall's points over the shirt take the weights of the shirt right under them, blended across its
    // triangle: from the nearest vertex at the neckline, the shoulder moved the shirt up through the fall
    // in a pose -- holes torn in the collar, REVIEW17 A4; the stand, over the opening, keeps the nearest)
    const hit = {}, under = polyHeight(PP, polo.index.array, x, z, hit);
    const acc = new Map();
    if (under > 0 && y - under < 0.03) {
      hit.v.forEach((v, j) => { for (let k = 0; k < 4; k++) { const bn = PSI.getComponent(v, k), w = PSW.getComponent(v, k) * hit.w[j]; if (w > 0) acc.set(bn, (acc.get(bn) || 0) + w); } });
    } else for (let k = 0; k < 4; k++) { const w = PSW.getComponent(b, k); if (w > 0) acc.set(PSI.getComponent(b, k), (acc.get(PSI.getComponent(b, k)) || 0) + w); }
    const top = [...acc].sort((q, r) => r[1] - q[1]).slice(0, 4), tw = top.reduce((t, q) => t + q[1], 0) || 1;
    for (let k = 0; k < 4; k++) { si[o * 4 + k] = top[k] ? top[k][0] : 0; sw[o * 4 + k] = top[k] ? top[k][1] / tw : 0; }
    for (let k = 0; k < 3; k++) col[o * 3 + k] = PC.getComponent(b, k);
    kit[o * 2] = 2; kit[o * 2 + 1] = ao[i];
    nr[o * 3 + 1] = 1;     // (recomputed from the triangles: refinePart welds the shirt's normals)
  }
  // the sweep: each column's loop to the next's (closed loop), and both ends capped by a fan
  const idx = keepT.map((v) => map[v]), V = (j, q) => n0 + j * loop + (q % loop);
  for (let j = 0; j + 1 < cols; j++) for (let q = 0; q < loop; q++) idx.push(V(j, q), V(j, q + 1), V(j + 1, q), V(j, q + 1), V(j + 1, q + 1), V(j + 1, q));
  for (let q = 1; q + 1 < loop; q++) { idx.push(V(0, 0), V(0, q), V(0, q + 1)); idx.push(V(cols - 1, 0), V(cols - 1, q + 1), V(cols - 1, q)); }
  out.setAttribute('position', new THREE.BufferAttribute(p, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nr, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('kit', new THREE.BufferAttribute(kit, 2));
  out.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  out.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  out.setIndex(idx);
  return out;
}
