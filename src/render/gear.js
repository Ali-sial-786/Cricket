// Cricket gear for the athlete figure: helmet (shell, peak, steel grille, ear
// guards, chin strap, neck guard), cap (six-panel crown, curved peak), wide-brim hat,
// wraparound sunglasses,
// batting pads (vertical canes, knee roll, thigh flap, straps), batting gloves
// (a closed fist of segmented finger rolls, thumb and palm round the handle,
// with a cuff that bends with the wrist) and keeping gloves.
//
// Every piece is authored in its bone's canonical local frame (rest pose =
// identity) and then placed in bind space by gearPart(), which also writes
// the kit slot, a cheap baked occlusion term and the skin (one bone, or a
// blend between two bones along the piece). Everything ends up merged into
// the figure's single SkinnedMesh.
//
// Frames: head — origin at the head bone, +Y up, +Z forward.
//         knee — origin at the knee, the shin along -Y, +Z forward.
//         hand — the wrist at the origin, the knuckles along -Y. A held bat
//         handle passes through (0, -PALM, 0) and runs DIAGONALLY across the
//         palm, the way a real batting (or golf) grip holds it: from the heel
//         of the hand up to the base of the index finger, i.e. along
//         (0, -cos beta, sin beta) for its battingGripAngle, thumb/index end toward
//         the blade. sx = +1 (left hand) / -1 (right) points to the back of
//         the hand.
import * as THREE from 'three';

export const KIT = { shirt: 1, trim: 2, headgear: 3, trousers: 4, skin: 5, hair: 6, panel: 7, shell: 34, trimGloss: 35, padShirt: 36 };
// Materials for fixed colours (humanoid.js kitMaterial): steel / hard gloss, padding and leather, lenses.
const STEEL_M = { m: 30 }, PAD_M = { m: 31 }, LENS_M = { m: 32 };
const PALM = 0.075, HANDLE_R = 0.017;
// The handle's angle across the palm (90 deg would be a hammer grip, straight across).
export const GRIP_BETA = 62 * Math.PI / 180;
export function battingGripAngle(side, playerGrip) {
  if (!playerGrip) return GRIP_BETA;
  return (side === 'L' ? 45 : 55) * Math.PI / 180;
}
const WHITE = 0xece9e2, PAD_WHITE = 0xe9e5dc, LEATHER = 0xd8d1c0, STEEL = 0xaeb6bf, STRAP = 0x24272c, TAN = 0xc9b48e;

// ------------------------------------------------------------------ mesh builder
// Vertices carry a reference point; every triangle is wound so that its
// normal points away from its vertices' references (a centre line, an axis,
// a point behind a surface), so shapes never come out inside-out.
class Builder {
  constructor() { this.p = []; this.r = []; this.i = []; }
  v(p, ref) { this.p.push(p[0], p[1], p[2]); this.r.push(ref[0], ref[1], ref[2]); return this.p.length / 3 - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, d, a, d, c); }        // a b on one row, c d on the next
  grid(rows, closed = false) {                              // rows: arrays of vertex ids
    for (let j = 0; j + 1 < rows.length; j++) {
      const A = rows[j], B = rows[j + 1], n = closed ? A.length : A.length - 1;
      for (let k = 0; k < n; k++) this.quad(A[k], A[(k + 1) % A.length], B[k], B[(k + 1) % B.length]);
    }
  }
  geo() {
    const P = this.p, R = this.r, I = this.i;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const ox = (P[a] + P[b] + P[c] - R[a] - R[b] - R[c]), oy = (P[a + 1] + P[b + 1] + P[c + 1] - R[a + 1] - R[b + 1] - R[c + 1]), oz = (P[a + 2] + P[b + 2] + P[c + 2] - R[a + 2] - R[b + 2] - R[c + 2]);
      if (nx * ox + ny * oy + nz * oz < 0) { const x = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = x; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    return g;
  }
}
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// A tube along a polyline with per-point radii, optionally capped with
// rounded ends. ratio squashes the section (along the first frame axis).
function tube(pts, radii, radial = 7, { caps = true, ratio = 1, up = null } = {}) {
  const B = new Builder(), n = pts.length, R = (k) => (Array.isArray(radii) ? radii[k] : radii);
  const T = pts.map((_, k) => norm(sub(pts[Math.min(n - 1, k + 1)], pts[Math.max(0, k - 1)])));
  let N = norm(cross(T[0], up || (Math.abs(T[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])));
  if (up) N = norm(sub(up, mul(T[0], dot(up, T[0]))));
  const rings = [];
  const ring = (c, t, nn, r) => {
    const b = cross(t, nn), ids = [];
    for (let k = 0; k < radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      ids.push(B.v(add(c, add(mul(nn, Math.cos(a) * r * ratio), mul(b, Math.sin(a) * r))), c));
    }
    return ids;
  };
  const frames = [];
  for (let k = 0; k < n; k++) {
    if (k > 0) { N = norm(sub(N, mul(T[k], dot(N, T[k])))); }
    frames.push(N.slice());
  }
  if (caps) {
    const r0 = R(0);
    const pole = B.v(sub(pts[0], mul(T[0], r0 * 0.92)), pts[0]);
    const c1 = ring(sub(pts[0], mul(T[0], r0 * 0.62)), T[0], frames[0], r0 * 0.78);
    for (let k = 0; k < radial; k++) B.tri(pole, c1[k], c1[(k + 1) % radial]);
    rings.push(c1);
  }
  for (let k = 0; k < n; k++) rings.push(ring(pts[k], T[k], frames[k], R(k)));
  if (caps) {
    const r1 = R(n - 1), e = pts[n - 1], t = T[n - 1];
    const c2 = ring(add(e, mul(t, r1 * 0.62)), t, frames[n - 1], r1 * 0.78);
    rings.push(c2);
    const pole = B.v(add(e, mul(t, r1 * 0.92)), e);
    for (let k = 0; k < radial; k++) B.tri(pole, c2[k], c2[(k + 1) % radial]);
  }
  B.grid(rings, true);
  return B.geo();
}
// Points on a circle arc in the XY plane around (cx, cy) at depth z:
// angle b = 0 at +sx (the back of the hand), increasing toward -Y.
const arc = (sx, cx, cy, z, R, b0, b1, n) => Array.from({ length: n + 1 }, (_, k) => { const b = mix(b0, b1, k / n); return [cx + sx * Math.cos(b) * R, cy - Math.sin(b) * R, z]; });
// A rounded box / pillow: superellipsoid with half-sizes s and roundness e (1 = ellipsoid).
function pillow(s, e = 0.5, ws = 12, hs = 8) {
  const g = new THREE.SphereGeometry(1, ws, hs);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const f = (x) => Math.sign(x) * Math.pow(Math.abs(x), e);
    p.setXYZ(i, f(p.getX(i)) * s[0], f(p.getY(i)) * s[1], f(p.getZ(i)) * s[2]);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}
// A shell over an ellipsoid (centre c, radii A) from the crown down to an
// edge height that varies round the head; optional inner surface + rim.
// rmod(phi, theta) scales the outer radius (seams, ridges).
function shell(c, A, edgeY, nu, nv, thick, rmod = null) {
  const B = new Builder();
  const pt = (phi, v, scale, out = true) => {
    const ye = edgeY(phi), ct = clamp((ye - c[1]) / A[1], -0.98, 0.98), te = Math.acos(ct);
    const th = v * te, m = (rmod && out ? rmod(phi, th) : 1) * scale;
    return [c[0] + A[0] * Math.sin(th) * Math.sin(phi) * m, c[1] + A[1] * Math.cos(th) * m, c[2] + A[2] * Math.sin(th) * Math.cos(phi) * m];
  };
  const outer = [], inner = [];
  for (let j = 0; j <= nv; j++) {
    const ro = [];
    for (let i = 0; i < nu; i++) ro.push(B.v(pt((i / nu) * Math.PI * 2, j / nv, 1), c));
    outer.push(ro);
  }
  B.grid(outer, true);
  if (thick > 0) {
    const si = 1 - thick / Math.min(A[0], A[2]), niv = Math.max(2, nv >> 1), niu = Math.max(8, nu >> 1);
    for (let j = 0; j <= niv; j++) {
      const ri = [];
      for (let i = 0; i < niu; i++) { const q = pt((i / niu) * Math.PI * 2, j / niv, si, false); ri.push(B.v(q, add(c, mul(sub(q, c), 2)))); }
      inner.push(ri);
    }
    B.grid(inner, true);
    // rim: outer edge -> inner edge (its own vertices so the edge stays crisp)
    const a = [], b = [];
    for (let i = 0; i < nu; i++) { const phi = (i / nu) * Math.PI * 2; const po = pt(phi, 1, 1), pi = pt(phi, 1, si, false); a.push(B.v(po, add(c, [0, A[1] * 2, 0]))); b.push(B.v(pi, add(c, [0, A[1] * 2, 0]))); }
    B.grid([a, b], true);
  }
  return B.geo();
}
// A thin curved slab (peaks, brims): mid-surface f(u, v) (u across, v out),
// its up-normal side, thickness h.
function slab(f, nu, nv, h, upRef) {
  const B = new Builder(), top = [], bot = [];
  for (let j = 0; j <= nv; j++) {
    const rt = [], rb = [];
    for (let i = 0; i <= nu; i++) {
      const p = f(i / nu, j / nv);
      rt.push(B.v(p, sub(p, mul(upRef, 1))));
      const q = sub(p, mul(upRef, h));
      rb.push(B.v(q, add(q, upRef)));
    }
    top.push(rt); bot.push(rb);
  }
  B.grid(top); B.grid(bot);
  // the outer lip (v = 1), facing away from the base row
  const la = [], lb = [];
  for (let i = 0; i <= nu; i++) {
    const r = B.p.slice(top[0][i] * 3, top[0][i] * 3 + 3);
    la.push(B.v(B.p.slice(top[nv][i] * 3, top[nv][i] * 3 + 3), r));
    lb.push(B.v(B.p.slice(bot[nv][i] * 3, bot[nv][i] * 3 + 3), r));
  }
  B.grid([la, lb]);
  return B.geo();
}

// ------------------------------------------------------------------ gear
// part(list, geom, bone, colour|slot, pos, rot, scale, { blend, ao })
export function buildGear(RIG, part, o, lod = 0) {
  const P = [];
  const q = lod ? 0.5 : 1, S = (n, m = 4) => Math.max(m, Math.round(n * q));
  const sk = RIG.skull || { c: [0, 1.675, 0.058], r: [0.095, 0.112, 0.122] };
  const hc = [sk.c[0] - RIG.J.head.x, sk.c[1] - RIG.J.head.y, sk.c[2] - RIG.J.head.z];   // skull centre, head-bone space
  const R = sk.r;
  if (o.headgear === 'helmet') helmet(P, part, hc, R, S, lod);
  else if (o.headgear === 'cap' || o.headgear === 'bare') cap(P, part, hc, R, S, lod);
  else if (o.headgear === 'hat') hat(P, part, hc, R, S, lod);
  if (o.shades && RIG.face && !lod) shades(P, part, RIG, hc, S, lod);     // (far: painted on, kitMaterial)
  if (o.gloves) for (const s of ['L', 'R']) (o.keeper ? keeperGlove : battingGlove)(P, part, s, S, lod, o.playerGrip);
  if (o.pads) for (const s of ['L', 'R']) pad(P, part, s, !!o.keeper, S, lod);
  if (!lod) { collarLid(P, part, RIG); waistLid(P, part, RIG); }
  return P;
}

// A lid across the shirt's collar opening, inside the neck (never seen from outside). Your own body
// through your eyes has no head: looking down, and down and back at a ball going through to the
// keeper, you see a closed collar, not into the shirt (kitMaterial FP_BODY draws it as shirt).
function collarLid(P, part, RIG) {
  const B = new Builder(), C = RIG.J.chest, y = 1.484 - C.y, zc = 0.022 - C.z, n = 14, ring = [];
  const c = B.v([0, y, zc], [0, y - 1, zc]);
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; ring.push(B.v([Math.sin(a) * 0.096, y, zc + Math.cos(a) * 0.07], [0, y - 1, zc])); }
  for (let i = 0; i < n; i++) B.tri(c, ring[i], ring[(i + 1) % n]);
  part(P, B.geo(), 'chest', KIT.shirt, [0, 0, 0], null, null, { ao: 0.55 });
}

// A lid across the trunk at the belt (WAIST_LID), inside the trousers' top: never seen from outside. Your
// own body through your eyes ends at your belt (kitMaterial FP_BODY: the trunk above dissolves away),
// and looking down you see the top of a solid body there, not down inside your trousers. Its outline is
// the trousers' own section at that height (a little inside it), so it never shows through them.
export const WAIST_LID = 0.995;
function waistLid(P, part, RIG) {
  const tr = RIG.lods && RIG.lods[0].find((p) => p.name === 'Trousers');
  if (!tr) return;
  const T = tr.geo.attributes.position, y = WAIST_LID, n = 24, cz = 0.05, pts = [];
  for (let i = 0; i < T.count; i++) if (Math.abs(T.getY(i) - y) <= 0.012) pts.push([Math.atan2(T.getX(i), T.getZ(i) - cz), Math.hypot(T.getX(i), T.getZ(i) - cz)]);
  // (each direction: the nearest of the trousers' points within 0.3 rad of it, so it is inside them however sparse their rows)
  const r = Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2; let m = Infinity;
    for (const [b, d] of pts) if (Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.3) m = Math.min(m, d);
    return m;
  });
  if (r.some((x) => !Number.isFinite(x))) return;
  const H = RIG.J.hips, B = new Builder(), yl = y - H.y, c = B.v([0, yl, cz - H.z], [0, yl - 1, cz - H.z]), ring = [];
  for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, rr = r[k] - 0.004; ring.push(B.v([Math.sin(a) * rr, yl, cz - H.z + Math.cos(a) * rr], [0, yl - 1, cz - H.z])); }
  for (let k = 0; k < n; k++) B.tri(c, ring[k], ring[(k + 1) % n]);
  // (flat, but shaded as a dome: its normals lean out toward the rim, so from above it reads as the
  // rounded top of a body, not a cut)
  const g = B.geo(), N = g.attributes.normal, Q = g.attributes.position;
  for (let i = 0; i < Q.count; i++) {
    const dx = Q.getX(i), dz = Q.getZ(i) - (cz - H.z), l = Math.hypot(dx, dz), t = i === 0 ? 0 : 0.9;
    N.setXYZ(i, l ? (dx / l) * t : 0, 1, l ? (dz / l) * t : 0);
  }
  g.normalizeNormals();
  part(P, g, 'hips', KIT.trousers, [0, 0, 0], null, null, { ao: (x, y, z) => (Math.hypot(x, z - (cz - H.z)) < 0.01 ? 0.85 : 0.62) });
}

function helmet(P, part, c, R, S, lod) {
  const A = [R[0] + 0.027, R[1] + 0.028, R[2] + 0.027], cc = [c[0], c[1] - 0.004, c[2] - 0.006];
  // edge: just above the brow at the front, over the ears at the sides, down to the nape
  const edgeY = (phi) => { const f = (1 - Math.cos(phi)) / 2; return c[1] + 0.012 - 0.115 * Math.pow(f, 0.85); };
  // two raised ridges front-to-back, like a vented shell
  const rmod = lod ? null : (phi, th) => 1 + 0.012 * (Math.exp(-Math.pow((Math.sin(phi) - 0.33) / 0.05, 2)) + Math.exp(-Math.pow((Math.sin(phi) + 0.33) / 0.05, 2))) * sstep(0.15, 0.6, th);
  part(P, shell(cc, A, edgeY, S(36, 12), S(12, 4), lod ? 0 : 0.011, rmod), 'head', KIT.shell, [0, 0, 0], null, null, { ao: (x, y, z) => 0.8 + 0.2 * sstep(c[1] - 0.09, c[1] + 0.02, y) });
  // peak: from the front edge, out and a little down, drooping at the corners
  const y0 = edgeY(0);
  const peak = (u, v) => {
    const phi = (u * 2 - 1) * 0.47 * Math.PI, ct = clamp((edgeY(phi) - cc[1]) / A[1], -0.98, 0.98), st = Math.sqrt(1 - ct * ct);
    const base = [cc[0] + A[0] * st * Math.sin(phi), cc[1] + A[1] * ct - 0.002, cc[2] + A[2] * st * Math.cos(phi)];
    const L = 0.058 * Math.pow(Math.cos(phi * 0.98), 0.7) + 0.008;
    return [base[0] + Math.sin(phi) * L * v, base[1] - (0.012 * v + 0.01 * Math.pow(u * 2 - 1, 2) * v), base[2] + Math.cos(phi) * L * v];
  };
  part(P, slab(peak, S(16, 8), S(3, 2), 0.005, [0, 1, 0]), 'head', KIT.shell, [0, 0, 0], null, null, { ao: 0.92 });
  // ear guards
  for (const sx of [-1, 1]) {
    part(P, pillow([0.017, 0.05, 0.044], 0.62, S(12, 6), S(8, 4)), 'head', KIT.shell, [c[0] + sx * (R[0] + 0.021), c[1] - 0.058, c[2] + 0.012], [0.12, 0, 0], null, { ao: 0.9 });
    if (!lod) part(P, pillow([0.004, 0.012, 0.012], 0.8, 6, 4), 'head', STEEL, [c[0] + sx * (R[0] + 0.038), c[1] - 0.05, c[2] + 0.014], null, null, STEEL_M);
  }
  // steel grille: bars on a cylinder in front of the face, ends into the ear guards
  const Rg = R[2] + 0.04, zc = c[2] - 0.004;
  const bar = (dy, rIn = 0) => {
    const pts = [];
    const pm = 0.86;
    pts.push([c[0] - (R[0] + 0.014), c[1] + dy, c[2] + 0.045]);
    for (let k = 0; k <= 12; k++) { const phi = mix(-pm, pm, k / 12); pts.push([c[0] + Math.sin(phi) * (Rg - rIn) * 0.86, c[1] + dy, zc + Math.cos(phi) * (Rg - rIn)]); }
    pts.push([c[0] + (R[0] + 0.014), c[1] + dy, c[2] + 0.045]);
    return pts;
  };
  const bars = lod ? [-0.045, -0.12] : [-0.044, -0.077, -0.11, -0.143];
  bars.forEach((dy, i) => part(P, tube(bar(dy, i === bars.length - 1 ? 0.012 : 0), 0.0035, lod ? 4 : 6, { caps: false }), 'head', STEEL, [0, 0, 0], null, null, STEEL_M));
  if (!lod) {
    for (const phi of [-0.4, 0, 0.4]) {
      const pts = [];
      for (let k = 0; k <= 5; k++) { const dy = mix(-0.044, -0.143, k / 5), rin = k === 5 ? 0.012 : 0; pts.push([c[0] + Math.sin(phi) * (Rg - rin) * 0.86, c[1] + dy, zc + Math.cos(phi) * (Rg - rin)]); }
      part(P, tube(pts, 0.0032, 5, { caps: false }), 'head', STEEL, [0, 0, 0], null, null, STEEL_M);
    }
    // the grille's mounting under the peak
    part(P, tube(bar(-0.012), 0.0035, 5, { caps: false }), 'head', STEEL, [0, 0, 0], null, null, STEEL_M);
    // chin strap
    for (const sx of [-1, 1]) part(P, tube([[c[0] + sx * (R[0] + 0.004), c[1] - 0.09, c[2] + 0.0], [c[0] + sx * 0.06, c[1] - 0.15, c[2] + 0.06], [c[0], c[1] - 0.167, c[2] + 0.085]], 0.004, 4, { caps: false, ratio: 0.4 }), 'head', STRAP, [0, 0, 0], null, null, PAD_M);
    // neck guard: a padded, shell-coloured flap hung behind the nape below the shell's edge
    { const NG = new Builder(), o = [], n = [], top = edgeY(Math.PI) + 0.006, nu = 10;
      for (const [y, k] of [[top, 0.98], [top - 0.026, 0.86], [top - 0.048, 0.78]]) {
        const ro = [], ri = [];
        for (let i = 0; i <= nu; i++) {
          const phi = Math.PI + mix(-0.62, 0.62, i / nu), r = k * (A[0] + 0.004) * (1 - 0.06 * Math.pow((i / nu) * 2 - 1, 2));
          const p = [c[0] + Math.sin(phi) * r, y, cc[2] + Math.cos(phi) * r * (A[2] / A[0])];
          ro.push(NG.v(p, [c[0], y, cc[2]])); ri.push(NG.v([c[0] + (p[0] - c[0]) * 0.92, y, cc[2] + (p[2] - cc[2]) * 0.92], [c[0] + (p[0] - c[0]) * 3, y, cc[2] + (p[2] - cc[2]) * 3]));
        }
        o.push(ro); n.push(ri);
      }
      NG.grid(o); NG.grid(n);
      const ra = o[2].map((id) => NG.v(NG.p.slice(id * 3, id * 3 + 3), [c[0], top + 1, cc[2]])), rb = n[2].map((id) => NG.v(NG.p.slice(id * 3, id * 3 + 3), [c[0], top + 1, cc[2]]));
      NG.grid([ra, rb]);
      part(P, NG.geo(), 'head', KIT.shell, [0, 0, 0], null, null, { ao: (x, y) => 0.7 + 0.3 * sstep(top - 0.05, top, y) }); }
    // badge on the front of the shell
    part(P, pillow([0.026, 0.026, 0.004], 0.6, 10, 6), 'head', KIT.shell, [cc[0], cc[1] + A[1] * Math.cos(1.08), cc[2] + A[2] * Math.sin(1.08) + 0.0015], [-(Math.PI / 2 - 1.08), 0, 0]);
  }
}

// Wraparound sunglasses: a lens band on an elliptic cylinder clear of the brow
// and nose bridge, a thin frame along its top, arms back over the ears.
function shades(P, part, RIG, c, S, lod) {
  const F = RIG.face, J = RIG.J.head;
  // (fitted to this head: the lens sits ~2 cm in front of the eyes, clear of the brow and the nose, and wraps to the temples)
  const R = RIG.skull ? RIG.skull.r : [0.086, 0.1, 0.11];
  const ey = F.eye[1] - J.y + 0.001, zc = c[2], rz = F.front - J.z - zc + 0.015, rx = R[0] + 0.01, tm = 0.95;
  // (and curved top to bottom: the lens bulges out at the eyes' height)
  const at = (t, y, d = 0) => { const b = d + 0.004 * Math.max(0, 1 - Math.pow((y - ey) / 0.017, 2)); return [(rx + b) * Math.sin(t), y, zc + (rz + b) * Math.cos(t)]; };
  // (a taller sport lens, cut up over the nose)
  // (a slim sport lens, cut up over the nose and narrowing to the temples)
  // (two lobes, one over each eye, cut up over the nose and narrowing to the temples)
  const top = (t) => ey + 0.0135 - 0.005 * Math.pow(Math.abs(t) / tm, 2) - 0.0015 * Math.exp(-Math.pow(t / 0.12, 2));
  const bot = (t) => ey - 0.0175 + 0.012 * Math.pow(Math.abs(t) / tm, 3) + 0.013 * Math.exp(-Math.pow(t / 0.15, 2)) - 0.002 * Math.exp(-Math.pow((Math.abs(t) - 0.38) / 0.16, 2));
  const nu = S(24, 10), nv = lod ? 1 : 3, B = new Builder(), out = [], inn = [];
  for (let j = 0; j <= nv; j++) {
    const ro = [], ri = [];
    for (let i = 0; i <= nu; i++) {
      const t = mix(-tm, tm, i / nu), y = mix(bot(t), top(t), j / nv);
      ro.push(B.v(at(t, y), [0, y, zc])); ri.push(B.v(at(t, y, -0.0025), at(t, y, 0.05)));
    }
    out.push(ro); inn.push(ri);
  }
  B.grid(out); B.grid(inn);
  const ra = [], rb = [];                         // rim: the outline, outer to inner
  const loop = [...out[0].map((_, i) => [0, i]), ...out.map((_, j) => [j, nu]).slice(1), ...out[0].map((_, i) => [nv, nu - i]).slice(1), ...out.map((_, j) => [nv - j, 0]).slice(1)];
  for (const [j, i] of loop) { const q = B.p.slice(out[j][i] * 3, out[j][i] * 3 + 3), r = B.p.slice(inn[j][i] * 3, inn[j][i] * 3 + 3); ra.push(B.v(q, [0, ey, zc])); rb.push(B.v(r, [0, ey, zc])); }
  B.grid([ra, rb], true);
  part(P, B.geo(), 'head', 0x1a2129, [0, 0, 0], null, null, LENS_M);
  // frame along the top and the arms
  const fr = [];
  for (let i = 0; i <= 12; i++) { const t = mix(-tm - 0.04, tm + 0.04, i / 12); fr.push(at(t, top(t) + 0.0012, 0.001)); }
  part(P, tube(fr, 0.0028, lod ? 3 : 6, { caps: true }), 'head', 0x15171b, [0, 0, 0], null, null, STEEL_M);
  for (const sx of [-1, 1]) {
    const e = at(sx * (tm + 0.04), top(tm) - 0.003, 0.001);
    part(P, tube([e, [sx * (rx + 0.002), e[1] + 0.002, e[2] - 0.04], [sx * rx, e[1] - 0.004, e[2] - 0.085]], 0.0022, lod ? 3 : 4, { caps: true }), 'head', 0x15171b, [0, 0, 0], null, null, STEEL_M);
  }
}

function cap(P, part, c, R, S, lod) {
  const A = [R[0] + 0.014, R[1] + 0.012, R[2] + 0.017], cc = [c[0], c[1] - 0.002, c[2] + 0.002];
  const edgeY = (phi) => { const f = (1 - Math.cos(phi)) / 2; return c[1] + 0.03 - 0.065 * f; };
  // six panels: shallow seams
  const rmod = lod ? null : (phi, th) => { let m = 1; for (let k = 0; k < 6; k++) { const d = Math.atan2(Math.sin(phi - k * Math.PI / 3), Math.cos(phi - k * Math.PI / 3)); m -= 0.01 * Math.exp(-Math.pow(d / 0.035, 2)) * sstep(0.08, 0.3, th); } return m; };
  part(P, shell(cc, A, edgeY, S(36, 12), S(8, 4), lod ? 0 : 0.004, rmod), 'head', KIT.headgear, [0, 0, 0], null, null, { ao: (x, y, z) => 0.85 + 0.15 * sstep(c[1], c[1] + 0.06, y) });
  part(P, pillow([0.008, 0.005, 0.008], 0.8, 8, 4), 'head', KIT.headgear, [cc[0], cc[1] + A[1] + 0.002, cc[2]]);
  // curved peak
  const peak = (u, v) => {
    const s = u * 2 - 1, phi = s * 0.5 * Math.PI * 0.86, ct = clamp((edgeY(phi) - cc[1]) / A[1], -0.98, 0.98), st = Math.sqrt(1 - ct * ct);
    const base = [cc[0] + A[0] * st * Math.sin(phi), cc[1] + A[1] * ct - 0.001, cc[2] + A[2] * st * Math.cos(phi)];
    const L = 0.075 * Math.pow(Math.cos(phi * 0.92), 0.55);
    return [base[0] + Math.sin(phi) * L * v * 0.92, base[1] - L * v * 0.22 - 0.011 * s * s * v, base[2] + Math.cos(phi) * L * v];
  };
  part(P, slab(peak, S(16, 8), S(4, 2), 0.004, [0, 1, 0]), 'head', KIT.headgear, [0, 0, 0], null, null, { ao: 0.95 });
  if (!lod) part(P, pillow([0.02, 0.02, 0.003], 0.6, 10, 6), 'head', KIT.headgear, [cc[0], cc[1] + A[1] * Math.cos(1.02), cc[2] + A[2] * Math.sin(1.02) + 0.0012], [-(Math.PI / 2 - 1.02), 0, 0]);
}

function hat(P, part, c, R, S, lod) {
  const base = c[1] + 0.028, rx = R[0] + 0.024, rz = R[2] + 0.022;
  const prof = [[1, 0], [0.99, 0.04], [0.97, 0.07], [0.92, 0.093], [0.75, 0.108], [0.45, 0.116], [0, 0.118]];
  const nu = S(32, 12);
  const B = new Builder(), rows = [];
  for (const [s, y] of prof) { const r = []; for (let i = 0; i < nu; i++) { const a = (i / nu) * Math.PI * 2; r.push(B.v([c[0] + Math.sin(a) * rx * s, base + y, c[2] + Math.cos(a) * rz * s], [c[0], base, c[2]])); } rows.push(r); }
  B.grid(rows, true);
  part(P, B.geo(), 'head', KIT.headgear, [0, 0, 0], null, null, { ao: (x, y, z) => 0.85 + 0.15 * sstep(base, base + 0.05, y) });
  // band
  const Bb = new Builder(), br = [];
  for (const [s, y] of [[1.012, 0.004], [1.01, 0.026]]) { const r = []; for (let i = 0; i < nu; i++) { const a = (i / nu) * Math.PI * 2; r.push(Bb.v([c[0] + Math.sin(a) * rx * s, base + y, c[2] + Math.cos(a) * rz * s], [c[0], base, c[2]])); } br.push(r); }
  Bb.grid(br, true);
  part(P, Bb.geo(), 'head', KIT.trim);
  // brim: out and down, a slight wave
  const W = 0.072;
  const brim = (u, v) => { const a = u * Math.PI * 2, e = v * W; return [c[0] + Math.sin(a) * (rx + e), base + 0.002 - 0.028 * Math.pow(v, 1.6), c[2] + Math.cos(a) * (rz + e)]; };
  const Bm = new Builder(), top = [], bot = [], nv = S(4, 2);
  for (let j = 0; j <= nv; j++) {
    const t = [], b = [];
    for (let i = 0; i < nu; i++) { const p = brim(i / nu, j / nv); t.push(Bm.v(p, [p[0], p[1] - 1, p[2]])); const pb = [p[0], p[1] - 0.004, p[2]]; b.push(Bm.v(pb, [p[0], p[1] + 1, p[2]])); }
    top.push(t); bot.push(b);
  }
  Bm.grid(top, true); Bm.grid(bot, true);
  const la = top[nv].map((id) => Bm.v(Bm.p.slice(id * 3, id * 3 + 3), [c[0], base, c[2]])), lb = bot[nv].map((id) => Bm.v(Bm.p.slice(id * 3, id * 3 + 3), [c[0], base, c[2]]));
  Bm.grid([la, lb], true);
  part(P, Bm.geo(), 'head', KIT.headgear, [0, 0, 0], null, null, { ao: (x, y, z) => (y < base - 0.003 ? 0.8 : 0.95) });
}

// Batting pad round the shin (knee frame). The front is a stack of vertical
// canes, the knee roll bulges over the knee, the thigh flap above it follows
// the thigh, side wings wrap round the leg; straps go round the back.
function pad(P, part, s, keeper, S, lod) {
  const knee = 'knee' + s, hip = 'hip' + s, sx = s === 'L' ? 1 : -1;
  const W = keeper ? 1.5 : 2.35;                        // wrap half-angle (rad): the wings curl round the calf (and leave it and the straps showing behind)
  const yt = (a) => mix(keeper ? 0.1 : 0.215, keeper ? 0.04 : 0.07, sstep(0.55, 1.45, Math.abs(a)));
  const yb = (a) => mix(keeper ? -0.425 : -0.445, -0.385, sstep(0.25, 1.6, Math.abs(a)));
  // (the inside hugs the fitted trousers, trousers.js: about 7 cm round the shin, 1 cm of lining)
  const rin = (a, y) => { const k = 1 + (keeper ? 0 : 0.14 * sstep(0.06, 0.2, y)), w = sstep(0.6, 1.7, Math.abs(a)), tuck = 1 - (keeper ? 0.3 : 0.46) * sstep(1.25, W, Math.abs(a)); return [mix(0.084, 0.072, w) * k * tuck, mix(0.09, 0.076, w) * k * tuck]; };   // (the wings tuck in round the calf, and close behind it)
  const cz = 0.008;
  const canes = (a, y) => {
    const front = 1 - sstep(1.0, 1.25, Math.abs(a));
    const kneeZone = Math.exp(-Math.pow((y - 0.03) / 0.07, 2));
    // rounded bolsters with narrow stitched grooves between them
    const f = a / (keeper ? 0.55 : 0.4) + 0.5, q = f - Math.floor(f) - 0.5;
    const rib = (keeper ? 0.006 : 0.008) * Math.pow(Math.max(0, Math.cos(Math.PI * q)), 0.45);
    return rib * front * (1 - kneeZone);
  };
  const thick = (a, y) => {
    const front = 1 - sstep(0.95, 1.9, Math.abs(a));
    let t = mix(0.012, 0.006, sstep(1.3, W, Math.abs(a))) + (keeper ? 0.02 : 0.028) * front + canes(a, y);   // (thin wing edges, not boards)
    // knee roll: two stacked rolls (one for a keeper's), and a raised edge down the outer wing
    const ca2 = Math.pow(Math.cos(clamp(a, -1.5, 1.5)), 2);
    const kr = keeper ? Math.exp(-Math.pow((y - 0.035) / 0.035, 2)) : Math.max(Math.exp(-Math.pow((y - 0.012) / 0.026, 2)), 0.9 * Math.exp(-Math.pow((y - 0.07) / 0.024, 2)));
    t += (keeper ? 0.016 : 0.024) * kr * ca2;
    t += 0.006 * Math.exp(-Math.pow((Math.abs(a) - 1.2) / 0.1, 2)) * sstep(0.1, -0.05, y);    // a side bolster where the front turns into the wing
    t -= 0.006 * Math.exp(-Math.pow((y + 0.03) / 0.012, 2)) * front;     // groove under it
    t -= 0.005 * Math.exp(-Math.pow((y - 0.105) / 0.012, 2)) * front * (keeper ? 0 : 1);
    return t;
  };
  const outer = (a, y) => {
    const [rx, rz] = rin(a, y), t = thick(a, y), inst = 0.022 * sstep(-0.37, -0.445, y) * Math.pow(Math.cos(clamp(a, -1.5, 1.5)), 2);
    return [Math.sin(a) * (rx + t), y, cz + Math.cos(a) * (rz + t) + inst];
  };
  const inner = (a, y) => { const [rx, rz] = rin(a, y), inst = 0.022 * sstep(-0.37, -0.445, y) * Math.pow(Math.cos(clamp(a, -1.5, 1.5)), 2); return [Math.sin(a) * rx, y, cz + Math.cos(a) * rz + inst]; };
  const nu = lod ? 10 : 34, nv = lod ? 10 : 24, B = new Builder();
  const at = (i, j, n, m) => { const a = mix(-W, W, i / n); return [a, mix(yb(a), yt(a), j / m)]; };
  const rowsO = [];
  for (let j = 0; j <= nv; j++) { const r = []; for (let i = 0; i <= nu; i++) { const [a, y] = at(i, j, nu, nv); r.push(B.v(outer(a, y), [0, y, cz])); } rowsO.push(r); }
  B.grid(rowsO);
  const ni = 10, nj = 8, rowsI = [];
  if (!lod) for (let j = 0; j <= nj; j++) { const r = []; for (let i = 0; i <= ni; i++) { const [a, y] = at(i, j, ni, nj); const p = inner(a, y); r.push(B.v(p, [Math.sin(a) * 0.5, y, cz + Math.cos(a) * 0.5])); } rowsI.push(r); }
  if (!lod) B.grid(rowsI);
  // rim all round: outer border -> inner surface at the same (a, y)
  const border = [];
  for (let i = 0; i <= nu; i++) border.push(at(i, 0, nu, nv));
  for (let j = 1; j <= nv; j++) border.push(at(nu, j, nu, nv));
  for (let i = nu - 1; i >= 0; i--) border.push(at(i, nv, nu, nv));
  for (let j = nv - 1; j >= 1; j--) border.push(at(0, j, nu, nv));
  const ra = [], rb = [];
  for (const [a, y] of border) { const po = outer(a, y), pi = inner(a, y), mid = [0, -0.18, cz]; ra.push(B.v(po, mid)); rb.push(B.v(pi, mid)); }
  B.grid([ra, rb], true);
  const geo = B.geo();
  const ao = (x, y, z) => {
    const a = Math.atan2(x, z - cz);
    const groove = 1 - canes(a, y) / (keeper ? 0.006 : 0.008);
    const r = Math.hypot(x, z - cz), rr = rin(a, y);
    const innerSide = r < Math.max(rr[0], rr[1]) + 0.004 ? 0.3 : 1;
    return innerSide * (1 - 0.22 * groove * (1 - sstep(1.0, 1.25, Math.abs(a))) * (1 - Math.exp(-Math.pow((y - 0.03) / 0.07, 2))))
      * (1 - 0.25 * Math.exp(-Math.pow((y + 0.03) / 0.015, 2)));
  };
  part(P, geo, knee, PAD_WHITE, [0, 0, 0], null, null, { blend: keeper ? null : { to: hip, y0: 0.07, y1: 0.15 }, ao, m: 31 });
  if (lod) return;
  // straps round the back of the leg, buckled on the outside
  const straps = keeper ? [-0.1, -0.31] : [0.15, -0.11, -0.32];
  for (const y of straps) {
    const bl = y > 0.1 ? { to: hip, y0: 0.07, y1: 0.15 } : null;
    const a0 = W * 0.84, pts = [];
    for (let k = 0; k <= 16; k++) {
      const a = mix(a0, 2 * Math.PI - a0, k / 16), back = Math.sin((k / 16) * Math.PI);
      const [rx, rz] = rin(a, y), t = thick(Math.atan2(Math.sin(a), Math.cos(a)), y);
      // from inside the wing, round the back of the trousers
      // (round the back of the fitted trousers, trousers.js: thigh ~9 cm, shin ~7 cm)
      const rb = y > 0.1 ? 0.096 : 0.077, r = mix(rx + 0.004, rb, sstep(0, 0.3, back)), rzz = mix(rz + 0.004, rb, sstep(0, 0.3, back));
      pts.push([Math.sin(a) * r, y, cz + Math.cos(a) * rzz]);
    }
    part(P, tube(pts, 0.012, 4, { caps: false, ratio: 0.3, up: [0, 0, 1] }), knee, STRAP, [0, 0, 0], null, null, { blend: bl, ao: 0.85, m: 31 });
    const ab = sx * W * 0.7, [rx, rz] = rin(ab, y), t = thick(ab, y);
    part(P, pillow([0.011, 0.013, 0.0035], 0.4, 6, 4), knee, 0xc8ccd2, [Math.sin(ab) * (rx + t + 0.002), y, cz + Math.cos(ab) * (rz + t + 0.002)], [0, ab, 0], null, { blend: bl, m: 30 });
  }
  // a team-coloured patch on the outside wing
  part(P, pillow([0.004, 0.035, 0.022], 0.5, 6, 4), knee, KIT.trim, [Math.sin(sx * 1.45) * 0.118, -0.12, cz + Math.cos(sx * 1.45) * 0.122], [0, sx * 1.45, 0]);
}

// Batting glove: a closed fist round the handle line (along Z at y = -PALM).
function battingGlove(P, part, s, S, lod, playerGrip) {
  const hand = 'hand' + s, sx = s === 'L' ? 1 : -1, G = PALM;
  const fingers = [[0.0332, 0.0119, 0.0296], [0.0112, 0.0124, 0.0302], [-0.0108, 0.0117, 0.0298], [-0.0318, 0.0103, 0.0282]];   // z, roll radius, wrap radius
  // (and, close up, the stitched grooves between a finger's rolls in shadow: the rolls read as padded segments)
  const aoF = (fz, rf, g1 = 9, g2 = 9) => (x, y, z) => {
    const d = Math.hypot(x, y + G), side = Math.min(1, Math.abs(z - fz) / rf), b = Math.atan2(-(y + G), sx * x);
    const groove = Math.max(Math.exp(-Math.pow((b - g1) / 0.09, 2)), Math.exp(-Math.pow((b - g2) / 0.09, 2)));
    return clamp(0.62 + 0.38 * sstep(HANDLE_R + 0.004, 0.042, d), 0, 1) * (1 - 0.3 * side * side) * (1 - 0.38 * groove);
  };
  // The fist is built round a straight-across handle (along Z at y = -G) and
  // then turned about the palm so it wraps the diagonal one.
  const tilt = Math.PI / 2 - battingGripAngle(s, playerGrip);
  const fist = (geo) => geo.translate(0, G, 0).rotateX(tilt).translate(0, -G, 0);
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  const unturn = (f) => (typeof f !== 'function' ? f : (x, y, z) => { const yy = y + G; return f(x, yy * ct + z * st - G, -yy * st + z * ct); });
  const fpart = (geo, color, opts) => part(P, fist(geo), hand, color, [0, 0, 0], null, null, opts && { ...opts, ao: unturn(opts.ao) });
  if (lod && !playerGrip) {
    // distant: a padded fist
    fpart(pillow([0.034, 0.03, 0.046], 0.55, 8, 6).translate(0, -0.07, 0.001), WHITE, { ao: 0.92, m: 31 });
  } else {
    for (const [fz, rf, R] of fingers) {
      // The top hand closes securely. The bottom hand cradles the handle
      // with a softer ring finger and little finger; leave the thumb web open.
      const end = playerGrip ? (s === 'L' ? 3.10 : mix(2.38, 2.98, sstep(-0.032, 0.033, fz))) : 3.85;
      // One padded finger, its three rolls as bulges with a stitched groove at each joint (one
      // continuous surface: no gaps or end caps between them). Your own gloves, right in front of
      // your eyes, get rounder sections.
      const g1 = playerGrip ? 1.1 : 1.24, g2 = playerGrip ? 2.15 : 2.48, n = lod ? 6 : playerGrip ? 22 : 14;
      const pts = arc(sx, 0, -G, fz, R, -0.3, end, n);
      const radii = pts.map((_, k) => {
        const b = mix(-0.3, end, k / n), groove = Math.max(Math.exp(-Math.pow((b - g1) / 0.07, 2)), Math.exp(-Math.pow((b - g2) / 0.07, 2)));
        return rf * (b > g2 ? 0.93 : 1) * (1 - (lod ? 0.16 : 0.24) * groove);
      });
      fpart(tube(pts, radii, lod ? 4 : playerGrip ? 10 : 7, { caps: true, up: [0, 0, 1] }), WHITE, { ao: lod ? aoF(fz, rf) : aoF(fz, rf, g1, g2), m: 31 });
    }
    // padded back of the hand, palm, team stripe
    if (lod) part(P, pillow([0.015, 0.043, 0.046], 0.45, 10, 6), hand, KIT.padShirt, [sx * 0.022, -0.037, 0.001], [0, 0, sx * 0.08], null, { m: 31, ao: (x, y, z) => 0.85 + 0.15 * sstep(-0.07, -0.02, y) });
    else {
      // (near: the back of the hand in three padded bars, the one over the knuckles in the team's trim,
      // with a crease between them: a batting glove's segmented back, not one smooth cushion)
      for (const [yc, hy, col] of [[-0.0655, 0.0125, KIT.trim], [-0.038, 0.0128, KIT.padShirt], [-0.0105, 0.0128, KIT.padShirt]]) {
        part(P, pillow([0.015, hy, 0.046], 0.4, 12, 8), hand, col, [sx * (0.022 + 0.004 * sstep(-0.03, -0.06, yc)), yc, 0.001], [0, 0, sx * 0.08], null, { m: 31, ao: (x, y, z) => 0.78 + 0.22 * sstep(hy, hy * 0.45, Math.abs(y - yc)) });
      }
    }
    fpart(pillow([0.013, 0.036, 0.043], 0.5, 8, 6).translate(-sx * 0.017, -0.035, 0.0), LEATHER, { ao: 0.82, m: 31 });
    // thumb: from the palm's index side round the palm side of the handle
    fpart(tube([[-sx * 0.014, -0.018, 0.038], [-sx * 0.028, -0.045, 0.05], [-sx * 0.031, -0.07, 0.056]], [0.0145, 0.014, 0.0132], 7), WHITE, { ao: 0.92, m: 31 });
    const thumbBend = playerGrip ? [-sx * 0.028, -0.081, 0.064] : [-sx * 0.026, -0.086, 0.058];
    const thumbTip = playerGrip ? [-sx * 0.022, -0.086, 0.071] : [-sx * 0.016, -0.097, 0.058];
    fpart(tube([[-sx * 0.031, -0.074, 0.0565], thumbBend, thumbTip], [0.0124, 0.012, 0.0112], 7), WHITE, PAD_M);
  }
  // cuff: over the wrist and up the forearm, bending with the wrist
  const cuffN = S(16, 8), Bc = new Builder(), rows = [];
  const ys = [-0.014, 0.012, 0.04, 0.072];
  for (const y of ys) {
    const t = (y - ys[0]) / (ys[3] - ys[0]), rx = mix(0.034, 0.037, t), rz = mix(0.044, 0.046, t), r = [], ri = [];
    for (let i = 0; i < cuffN; i++) { const a = (i / cuffN) * Math.PI * 2; r.push(Bc.v([Math.cos(a) * rx, y, Math.sin(a) * rz], [0, y, 0])); }
    rows.push(r);
  }
  Bc.grid(rows, true);
  { const y = ys[3], r1 = [], r2 = [];
    for (let i = 0; i < cuffN; i++) { const a = (i / cuffN) * Math.PI * 2; r1.push(Bc.v([Math.cos(a) * 0.037, y, Math.sin(a) * 0.046], [0, y - 1, 0])); r2.push(Bc.v([Math.cos(a) * 0.031, y - 0.002, Math.sin(a) * 0.04], [0, y - 1, 0])); }
    Bc.grid([r1, r2], true);
    const r3 = []; for (let i = 0; i < cuffN; i++) { const a = (i / cuffN) * Math.PI * 2; r3.push(Bc.v([Math.cos(a) * 0.031, y - 0.02, Math.sin(a) * 0.04], [Math.cos(a), y, Math.sin(a)])); }
    const r2b = r2.map((id) => Bc.v(Bc.p.slice(id * 3, id * 3 + 3), [Bc.p[id * 3] * 2, y, Bc.p[id * 3 + 2] * 2]));
    Bc.grid([r2b, r3], true);
  }
  const blend = { to: 'elbow' + s, y0: -0.004, y1: 0.05 };
  part(P, Bc.geo(), hand, WHITE, [0, 0, 0], null, null, { m: 31, blend, ao: (x, y, z) => 0.8 + 0.2 * sstep(-0.012, 0.01, y) });
  // velcro strap (team colour) with its tab on the back
  const Bs = new Builder(), sr = [];
  for (const y of [0.018, 0.034]) { const r = []; for (let i = 0; i < cuffN; i++) { const a = (i / cuffN) * Math.PI * 2; r.push(Bs.v([Math.cos(a) * 0.0388, y, Math.sin(a) * 0.0478], [0, y, 0])); } sr.push(r); }
  Bs.grid(sr, true);
  part(P, Bs.geo(), hand, KIT.trim, [0, 0, 0], null, null, { blend });
  if (!lod) part(P, pillow([0.0025, 0.0085, 0.012], 0.5, 8, 6), hand, KIT.trim, [sx * 0.039, 0.026, -0.016], null, null, { blend });
}

// Keeping glove: a big open padded mitt, webbed thumb, long cuff.
function keeperGlove(P, part, s, S, lod) {
  const hand = 'hand' + s, sx = s === 'L' ? 1 : -1;
  part(P, pillow([0.027, 0.088, 0.056], 0.62, S(14, 8), S(12, 6)), hand, WHITE, [0, -0.108, 0.004], null, null, { m: 31, ao: (x, y, z) => 0.85 + 0.15 * sstep(-0.2, -0.1, y) });
  part(P, pillow([0.011, 0.072, 0.05], 0.55, S(10, 6), S(10, 5)), hand, TAN, [-sx * 0.02, -0.11, 0.004], null, null, { ao: 0.88, m: 31 });
  for (const fz of [-0.036, -0.012, 0.012, 0.036]) {
    if (lod) continue;
    part(P, tube([[sx * 0.021, -0.062, fz], [sx * 0.021, -0.1, fz], [sx * 0.019, -0.128, fz]], 0.013, 7), hand, WHITE, [0, 0, 0], null, null, { m: 31, ao: (x, y, z) => 1 - 0.3 * Math.pow(Math.min(1, Math.abs(z - fz) / 0.013), 2) });
    part(P, tube([[sx * 0.017, -0.14, fz], [sx * 0.01, -0.172, fz], [sx * 0.0, -0.19, fz]], 0.0122, 7), hand, WHITE, [0, 0, 0], null, null, { m: 31, ao: (x, y, z) => 1 - 0.3 * Math.pow(Math.min(1, Math.abs(z - fz) / 0.013), 2) });
  }
  if (!lod) part(P, pillow([0.005, 0.04, 0.042], 0.5, 8, 6), hand, KIT.trim, [sx * 0.03, -0.05, 0.003]);
  const thumb = [[-sx * 0.008, -0.03, 0.052], [-sx * 0.016, -0.07, 0.074], [-sx * 0.02, -0.105, 0.088]];
  part(P, tube(thumb, [0.0175, 0.0165, 0.015], lod ? 5 : 8), hand, WHITE, [0, 0, 0], null, null, { m: 31, ao: 0.92 });
  if (!lod) {
    // webbing between thumb and forefinger (both faces)
    const Bw = new Builder(), w1 = [], w2 = [];
    for (let k = 0; k <= 4; k++) { const t = k / 4; const a = [mix(-sx * 0.012, -sx * 0.018, t), mix(-0.05, -0.1, t), mix(0.06, 0.08, t)], b = [mix(0, 0, t), mix(-0.06, -0.15, t), 0.05]; w1.push(Bw.v(a, [a[0] + sx, a[1], a[2]])); w2.push(Bw.v(b, [b[0] + sx, b[1], b[2]])); }
    Bw.grid([w1, w2]);
    const v1 = [], v2 = [];
    for (let k = 0; k <= 4; k++) { const t = k / 4; const a = [mix(-sx * 0.012, -sx * 0.018, t), mix(-0.05, -0.1, t), mix(0.06, 0.08, t)], b = [0, mix(-0.06, -0.15, t), 0.05]; v1.push(Bw.v(a, [a[0] - sx, a[1], a[2]])); v2.push(Bw.v(b, [b[0] - sx, b[1], b[2]])); }
    Bw.grid([v1, v2]);
    part(P, Bw.geo(), hand, TAN, [0, 0, 0], null, null, PAD_M);
  }
  // long cuff with a team band
  const cuffN = S(18, 8), Bc = new Builder(), rows = [];
  for (const [y, rx, rz] of [[-0.03, 0.04, 0.052], [0.02, 0.043, 0.054], [0.078, 0.046, 0.056]]) { const r = []; for (let i = 0; i < cuffN; i++) { const a = (i / cuffN) * Math.PI * 2; r.push(Bc.v([Math.cos(a) * rx, y, Math.sin(a) * rz], [0, y, 0])); } rows.push(r); }
  Bc.grid(rows, true);
  const blend = { to: 'elbow' + s, y0: -0.01, y1: 0.05 };
  part(P, Bc.geo(), hand, WHITE, [0, 0, 0], null, null, { m: 31, blend, ao: 0.9 });
  const Bs = new Builder(), sr = [];
  for (const y of [0.04, 0.066]) { const r = []; for (let i = 0; i < cuffN; i++) { const a = (i / cuffN) * Math.PI * 2; r.push(Bs.v([Math.cos(a) * 0.0475, y, Math.sin(a) * 0.0575], [0, y, 0])); } sr.push(r); }
  Bs.grid(sr, true);
  part(P, Bs.geo(), hand, KIT.trim, [0, 0, 0], null, null, { blend });
}
