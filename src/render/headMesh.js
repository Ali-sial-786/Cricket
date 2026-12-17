// A new adult head for the athlete, generated at load: the source's head (a round cartoon one:
// a wide flat face, big eyes far apart, a low round cranium, a neck as wide as the jaw, ears that
// are barely there) is cut away above the collar and this one takes its place.
//
// The head is the zero set of a field built from a handful of smooth shapes (a cranium longer
// than wide with flatter temples, the midface and muzzle, the mandible from chin to angle and up
// the ramus, a brow ridge, the nose from nasion to tip with its wings, cheekbones, lips, the chin,
// the neck with the sternomastoids), with eye sockets and lids round the eyeballs. It is meshed by
// casting rays from a point inside it: rings round a vertical axis, crowded where the face is and
// at the front; normals are the field's gradient, so the surface is smooth with no seams. Each
// ear is its own small mesh (concha, antihelix, a helix rim that rolls forward, a lobe). Adult
// proportions: the eyes at mid-height, 63 mm apart, the face in thirds (brow, nose base, chin),
// the mouth under a third of the way from the nose to the chin (a 22 mm upper lip), a head 19 cm long and 15.5 cm wide.
// Skinned to the head and neck bones (and the chest where it goes into the collar); kit slot 5
// (skin): the hair is the skin's (humanoid.js, the per-player hairline in the skin branch).
import * as THREE from 'three';

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
// signed distances (iq): an ellipsoid (approximate), a round cone / capsule, smooth min / max
function ell(px, py, pz, c, r) {
  const x = (px - c[0]) / r[0], y = (py - c[1]) / r[1], z = (pz - c[2]) / r[2];
  const k0 = Math.sqrt(x * x + y * y + z * z), k1 = Math.sqrt((x / r[0]) ** 2 + (y / r[1]) ** 2 + (z / r[2]) ** 2);
  return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(r[0], r[1], r[2]);
}
function cone(px, py, pz, a, b, ra, rb) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], qx = px - a[0], qy = py - a[1], qz = pz - a[2];
  const h = Math.min(1, Math.max(0, (qx * bx + qy * by + qz * bz) / (bx * bx + by * by + bz * bz)));
  const ux = qx - bx * h, uy = qy - by * h, uz = qz - bz * h;
  return Math.sqrt(ux * ux + uy * uy + uz * uz) - mix(ra, rb, h);
}
const CURVE_K = 5;
const NECK_DOWN = 0.3;        // m below the eye line: the neck's (unseen) bottom, inside the chest below the collar's V
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);
// a pair of shapes mirrored across the midline, joined smoothly there (s(x) with |x| would leave a crease
// down the middle where the two meet: the seam that ran down the neck and the chin, REVIEW13 #5)
const pair = (s, x, k) => smin(s(x), s(-x), k);

// L: landmarks (bind metres): E eye line, C chin, ex eye half-spacing, zE eyeball centre z, re eyeball radius.
export function headLandmarks(L) {
  const { E, C, zE, re } = L;
  const brow = E + 0.024, nose = (brow + C) / 2, mouth = nose - (nose - C) * 0.315;
  const zF = zE + re;                                // the front of the eyes
  const zfore = zF + 0.006, zback = zfore - 0.19;
  return { ...L, brow, nose, mouth, zF, top: E + 0.123, cran: { c: [0, E + 0.02, (zfore + zback) / 2], r: [0.0765, 0.103, (zfore - zback) / 2] } };
}

// The field: < 0 inside. eyes: carve the sockets and lids (only where there are eyeballs: the near model).
export function headField(H, eyes = true) {
  const { E, C, ex, zE, re, brow, nose, mouth, zF, cran } = H;
  const czN = zE - 0.1;                              // the neck's axis
  return (x0, y, z0) => {
    // (the face below the eyes curved back toward its sides: the soft unions of its shapes left a broad,
    // flat front from cheek to cheek, a box with rounded edges; a real one turns away from the nose on a
    // curve. The surface pulled back by K (x - 12 mm)^2: 2.5 mm at 4 cm out, 6 mm at 5.5 cm; nothing
    // at the eyes, the throat or the back of the jaw)
    const ax0 = Math.abs(x0), lx = Math.max(0, ax0 - 0.012);
    const z = z0 + CURVE_K * lx * lx * sstep(E - 0.012, E - 0.032, y) * sstep(C - 0.025, C + 0.004, y) * sstep(zE - 0.1, zE - 0.05, z0);
    const x = x0, ax = ax0;
    // cranium: temples flatter toward the front
    const tw = 1 - 0.1 * sstep(cran.c[2], cran.c[2] + cran.r[2], z) * sstep(E + 0.07, E + 0.0, y);
    let d = ell(ax / tw, y, z, cran.c, cran.r);
    // midface, muzzle, the soft tissue under the jaw
    d = smin(d, ell(ax, y, z, [0, E - 0.03, zE - 0.054], [0.052, 0.05, 0.066]), 0.028);   // (the cheeks turning back toward the ears)
    d = smin(d, ell(ax, y, z, [0, mouth + 0.003, zE - 0.042], [0.042, 0.034, 0.045]), 0.03);   // (broad and flat: no snout, no creases at its sides)
    // full cheeks: a smooth convex surface from the cheekbone down to the jaw
    d = smin(d, ell(ax, y, z, [0.034, mouth + 0.014, zE - 0.033], [0.022, 0.027, 0.03]), 0.03);   // (no sag under the jaw line)
    d = smin(d, ell(ax, y, z, [0, C + 0.014, zE - 0.048], [0.042, 0.012, 0.044]), 0.016);
    // the mandible: chin to angle, angle up the ramus (an adult's jaw: 10 cm across the angles, its
    // lower border a clear line from the chin back and up to them, the two halves meeting smoothly at the chin)
    const go = [0.0445, C + 0.036, zE - 0.086];
    // (blended in softly: a tighter join read as a step in the jaw's outline inside 1 m, REVIEW12 #12)
    d = smin(d, pair((sx) => cone(sx, y, z, [0.014, C + 0.011, zF - 0.02], go, 0.0115, 0.0125), x, 0.012), 0.024);
    d = smin(d, pair((sx) => cone(sx, y, z, go, [0.048, E - 0.028, zE - 0.096], 0.0125, 0.011), x, 0.01), 0.02);
    d = smin(d, ell(ax, y, z, [0, C + 0.014, zF - 0.02], [0.027, 0.017, 0.013]), 0.022);   // the chin
    d = smin(d, ell(ax, y, z, [0, C + 0.009, zF - 0.0135], [0.0155, 0.0115, 0.0085]), 0.012);   // (its point: the mental protuberance, rounded, forward of the jaw)
    // neck (to below the collar), the sternomastoids
    // (about 15% narrower than the head at mid-neck, sloping out into the shoulders under the collar)
    // (narrower only above the collar: as wide as the collar's opening at it, sloping out below it)
    const nf = 0.007 * sstep(E - 0.14, E - 0.165, y) + 0.013 * sstep(E - 0.17, E - 0.225, y), nrx = 0.046 + nf, nrz = 0.049 + nf * (z > czN ? 0.35 : 1);   // (R20: in front only a little: the throat stood out through the shirt's open V)
    const nx = ax / nrx, nz = (z - czN) / nrz;
    let n = Math.sqrt(nx * nx + nz * nz) * nrx - nrx;
    n = smax(n, y - (E - 0.01), 0.03);
    // (and closed below, inside the chest under the collar: open, the rays cast straight down ran on inside
    // it to the waist, and a long tube of neck skin, carried by the chest, poked out through the back of
    // the shirt and trousers when the spine bent -- the oval of skin at the small of every fielder's back)
    n = smax(n, (E - NECK_DOWN) - y, 0.03);
    d = smin(d, n, 0.016);       // (a tight join: the jaw's lower border stands off the neck, not melted into it)
    d = smin(d, pair((sx) => cone(sx, y, z, [0.042, E - 0.045, zE - 0.126], [0.014, 1.45, zE - 0.062], 0.007, 0.008) + 0.003, x, 0.012), 0.035);   // (the sternomastoids: soft relief, not cords; R20: lower still, they read as cords at 0.8 m)
    if (z < zE - 0.045 || y > brow + 0.03 || y < C - 0.01) return d;   // (the features below are all on the face)
    // brow ridge, cheekbones
    d = smin(d, ell(ax, y, z, [0, brow - 0.002, zF - 0.005], [0.052, 0.0105, 0.012]), 0.018);   // (its front ~8 mm before the eyes: they sit in under it)
    d = smin(d, ell(ax, y, z, [0.047, E - 0.024, zE - 0.017], [0.022, 0.014, 0.017]), 0.026);
    // (soft tissue filling the valleys between the shapes: beside the nose's wings down toward the mouth,
    // and under the cheekbone; a valley's far side in the sun's shade read as a dark patch or dent, REVIEW15)
    d = smin(d, ell(ax, y, z, [0.025, (nose + mouth) / 2 + 0.007, zF - 0.0135], [0.012, 0.011, 0.0085]), 0.01);
    d = smin(d, ell(ax, y, z, [0.043, (E - 0.024 + mouth + 0.014) / 2, zE - 0.026], [0.016, 0.019, 0.015]), 0.014);
    // nose: nasion to tip, the base, the wings
    const nm = [0, (E + nose) / 2 + 0.004, zF + 0.0035];
    d = smin(d, cone(ax, y, z, [0, E + 0.006, zF - 0.0005], nm, 0.0066, 0.0057), 0.011);            // (nasion to a narrow bridge)
    d = smin(d, cone(ax, y, z, nm, [0, nose + 0.01, zF + 0.0115], 0.0057, 0.0092), 0.01);         // (the bridge to the tip)
    d = smin(d, ell(ax, y, z, [0, nose + 0.0068, zF + 0.0105], [0.0074, 0.0066, 0.0066]), 0.006);  // (a rounded tip)
    d = smin(d, ell(ax, y, z, [0, nose + 0.0045, zF + 0.0065], [0.0088, 0.0064, 0.0085]), 0.01);
    d = smin(d, ell(ax, y, z, [0.0115, nose + 0.0045, zF + 0.001], [0.0078, 0.0072, 0.008]), 0.011);
    // lips, the line between them: the upper with a bow at its middle and a fuller edge; the philtrum's
    // two ridges from the nose to the bow (no carved corners: they read as dents, REVIEW14 #9)
    // (joined to the face softly at their ends: a tight join stood the lips' corners out as the sides of a box)
    d = smin(d, ell(ax, y, z, [0, mouth + 0.0055, zF - 0.0075], [0.0195, 0.0056, 0.0078]), 0.013);
    d = smin(d, ell(ax, y, z, [0.0045, mouth + 0.0066, zF - 0.0062], [0.0062, 0.0032, 0.0052]), 0.004);
    d = smin(d, ell(ax, y, z, [0, mouth - 0.006, zF - 0.0085], [0.0175, 0.0064, 0.0078]), 0.013);
    d = smin(d, pair((sx) => cone(sx, y, z, [0.0052, mouth + 0.011, zF - 0.0055], [0.0042, nose - 0.006, zF - 0.002], 0.0022, 0.0018), x, 0.004), 0.005);
    d = smax(d, -ell(ax, y, z, [0, mouth - 0.0002, zF - 0.002], [0.0182, 0.0011, 0.0085]), 0.0025);   // (no wider than the lips: past them it cut a slit down the cheek)
    if (eyes) {
      // sockets carved in front of each eyeball, lids over it with an almond opening
      d = smax(d, -ell(ax, y, z, [ex, E + 0.0025, zE + 0.01], [0.017, 0.0105, 0.009]), 0.008);
      d = smax(d, -ell(ax, y, z, [ex - 0.002, E + 0.012, zE + 0.0165], [0.016, 0.0055, 0.0045]), 0.008);   // (under the brow: brow, socket, cheekbone one soft S)
      const dx = ax - ex, dy = y - E;
      const ox = dx / 0.0152, oy = (dy - 0.08 * dx) / (dy > 0 ? 0.0055 : 0.006), open = Math.sqrt(ox * ox + oy * oy) - 1;   // < 0 in the almond
      let lid = Math.sqrt(dx * dx + dy * dy + (z - zE) * (z - zE)) - (re + 0.0017);
      if (open < 0 && z > zE - 0.002) lid = Math.max(lid, -open * 0.005);                         // (the opening)
      d = smin(d, lid, 0.003);
      d = smin(d, ell(ax, y, z, [ex, E + 0.0092, zE + 0.0068], [0.0125, 0.0024, 0.0045]), 0.004);   // (the upper lid's fold: a soft roll, never over the lid (an overhang folds the ray mesh))
    }
    return d;
  };
}

// Mesh the field by rays from O: rings (theta from the top) of n points (phi round the vertical, 0 = front).
// Below the last row, `neck` more rings: from each column's last point down to neck.yBot, each point hit by a
// level ray out from the neck's axis (neck.z) in the column's own direction: the throat and the nape, which
// no ray from inside the head reaches past the jaw's corner.
function rays(f, Of, rows, n, thMax, dens, neck = null) {
  const P = [];
  // rows crowded round the face (theta about 80..130 deg), columns crowded at the front
  const N = 400, cdf = [0];
  for (let i = 1; i <= N; i++) { const th = (i / N) * thMax; cdf.push(cdf[i - 1] + dens(th)); }
  const thAt = (u) => { const t = u * cdf[N]; let i = 1; while (i < N && cdf[i] < t) i++; return mix((i - 1) / N, i / N, (t - cdf[i - 1]) / (cdf[i] - cdf[i - 1])) * thMax; };
  // (bracketed round the last ray's distance first: neighbours are close, so few steps are needed)
  // (O: the rays' origin, a function of theta: it moves down for the rows below the nose, so the lower
  // lip's underside, the hollow under it and the chin are all in view of it, the shape star-shaped from it)
  let tp = 0.1, O = Of(0);
  const at = (dx, dy, dz, t) => f(O[0] + dx * t, O[1] + dy * t, O[2] + dz * t);
  // (the OUTERMOST crossing along each ray: marched in from outside, then bisected. Where a ray crosses the
  // surface more than once (the lips and the line between them, the hollow under the lower lip), the first
  // crossing out from O differed column to column -- dark bars, teeth -- the outermost is what is seen)
  const hit = (dx, dy, dz) => {
    let hi = Math.max(0.2, tp * 1.6), v = at(dx, dy, dz, hi);
    while (v < 0 && hi < 1) { hi *= 1.5; v = at(dx, dy, dz, hi); }
    let lo = hi;
    for (let i = 0; i < 80 && v >= 0; i++) { hi = lo; lo = Math.max(0, lo - Math.max(0.0006, 0.6 * v)); v = at(dx, dy, dz, lo); if (lo === 0) break; }
    for (let k = 16; k > 0; k--) { const m = (lo + hi) / 2; if (at(dx, dy, dz, m) < 0) lo = m; else hi = m; }
    const t = tp = (lo + hi) / 2; P.push(O[0] + dx * t, O[1] + dy * t, O[2] + dz * t);
  };
  hit(0, 1, 0);
  for (let r = 1; r <= rows; r++) {
    const th = thAt(r / rows);
    O = Of(th);
    for (let j = 0; j < n; j++) {
      const t = 2 * j / n - 1, ph = Math.PI * (0.34 * t + 0.66 * t * t * t);   // (columns crowd to the face, thin round the back)
      hit(Math.sin(th) * Math.sin(ph), Math.cos(th), Math.sin(th) * Math.cos(ph));
    }
  }
  if (neck) {
    const last = P.length / 3 - n;
    const live = (j) => P[(last + j) * 3 + 1] >= neck.yBot + 0.04;
    const ang = (j) => Math.atan2(P[(last + j) * 3], P[(last + j) * 3 + 2] - neck.z);
    // (each run of live columns spread evenly in angle between the dead columns either side of it: the
    // front columns all end bunched at the throat's middle, and rings dropped straight under them were
    // a fan of slivers -- cords, streaks down the throat. Each ring turns from the column's own angle
    // to its even share)
    const even = new Float64Array(n);
    for (let j = 0; j < n; j++) even[j] = ang(j);
    for (let j = 0; j < n; j++) {
      if (!live(j) || live((j + n - 1) % n)) continue;
      let e = j; while (live((e + 1) % n) && (e + 1) % n !== j) e++;
      const a0 = ang((j + n - 1) % n); let a1 = ang((e + 1) % n); if (a1 <= a0) a1 += 2 * Math.PI;
      const cnt = e - j + 2;
      for (let q = j; q <= e; q++) even[q % n] = a0 + (a1 - a0) * (q - j + 1) / cnt;
    }
    for (let k = 1; k <= neck.K; k++) {
      const s = (k / neck.K) ** 2;
      for (let j = 0; j < n; j++) {
        const y0 = P[(last + j) * 3 + 1];
        // (round the back the last row is already down inside the collar: its point repeated, no rings)
        if (!live(j)) { P.push(P[(last + j) * 3], y0, P[(last + j) * 3 + 2]); continue; }
        // (out from the axis, from toward the column's last point to its even share of the throat)
        let a0 = ang(j), a = even[j]; while (a - a0 > Math.PI) a -= 2 * Math.PI; while (a0 - a > Math.PI) a += 2 * Math.PI;
        a = a0 + (a - a0) * s;
        O = [0, y0 - (y0 - neck.yBot) * Math.pow(k / neck.K, 1.4), neck.z]; tp = 0.05;
        hit(Math.sin(a), 0, Math.cos(a));
      }
    }
    rows += neck.K;
  }
  const I = [];
  for (let j = 0; j < n; j++) I.push(0, 1 + j, 1 + (j + 1) % n);
  for (let r = 1; r < rows; r++) {
    const a = 1 + (r - 1) * n, b = 1 + r * n;
    for (let j = 0; j < n; j++) { const j1 = (j + 1) % n; I.push(a + j, b + j, a + j1, a + j1, b + j, b + j1); }
  }
  return { P, I };
}

// An ear (side s = +1 left / -1 right): rings from the concha out to the rim, the back joining the head.
function ear(H, s, lod, f) {
  const { E, brow, nose, zE } = H;
  const cy = (brow + nose) / 2 - 0.002, cz = zE - 0.103, a = 0.031, b = 0.0175;
  // the root: where the side of the head is at the ear's centre
  let lo = 0, hi = 0.12;
  for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (f(s * m, cy, cz) < 0) lo = m; else hi = m; }
  const rx = lo;
  const N = new THREE.Vector3(s, 0, -0.22).normalize();                 // out of the head, angled a little back
  const U = new THREE.Vector3(0, 1, 0.12).normalize(), V = new THREE.Vector3().crossVectors(N, U).multiplyScalar(s).normalize();   // up, back
  if (V.z > 0) V.negate();
  const A = new THREE.Vector3(s * (rx - 0.004), cy, cz);
  const na = lod ? 8 : 16, radial = lod ? [0.5, 1] : [0.25, 0.5, 0.72, 0.86, 0.95, 1];
  const pos = [], idx = [];
  const pt = (sr, al, h, shrink = 1) => {
    // outline: wider at the top, a lobe at the bottom
    const top = sstep(-0.2, 0.8, Math.cos(al)), lobe = sstep(0.4, 1, -Math.cos(al));
    const ra = a * (1 + 0.04 * top), rb = b * (1 + 0.12 * top - 0.25 * lobe);
    const p = A.clone().addScaledVector(U, Math.cos(al) * ra * sr * shrink - 0.004).addScaledVector(V, Math.sin(al) * rb * sr * shrink + 0.003);
    return p.addScaledVector(N, h).toArray();
  };
  // front: concha deep at the centre, the antihelix ridge, the helix rim rolled forward
  // (and near: the tragus, a small flap over the concha's front, a little below its middle)
  const TR = 4.36;
  const hF = (sr, al = 0) => 0.0015 + 0.0085 * sstep(0.3, 0.72, sr) - 0.0028 * Math.exp(-(((sr - 0.86) / 0.06) ** 2)) + 0.0042 * sstep(0.9, 1, sr)
    + (lod ? 0 : 0.0052 * Math.exp(-(((sr - 0.5) / 0.16) ** 2)) * Math.exp(-((Math.atan2(Math.sin(al - TR), Math.cos(al - TR)) / 0.42) ** 2)));
  // (and each point's occlusion: the concha's bowl dark, the groove inside the rim, the rim itself open; the
  // back toward the head in its shade)
  const ao = [];
  const aoF = (sr) => 0.5 + 0.5 * sstep(0.3, 0.78, sr) - 0.16 * Math.exp(-(((sr - 0.86) / 0.05) ** 2));
  pos.push(pt(0, 0, hF(0))); ao.push(aoF(0));
  for (const sr of radial) for (let k = 0; k < na; k++) { const al = (k / na) * Math.PI * 2; pos.push(pt(sr, al, hF(sr, al), sr > 0.97 ? 0.985 : 1)); ao.push(aoF(sr)); }
  for (let k = 0; k < na; k++) idx.push(0, 1 + k, 1 + (k + 1) % na);
  for (let r = 1; r < radial.length; r++) { const p0 = 1 + (r - 1) * na, p1 = 1 + r * na; for (let k = 0; k < na; k++) { const k1 = (k + 1) % na; idx.push(p0 + k, p1 + k, p0 + k1, p0 + k1, p1 + k, p1 + k1); } }
  // back: from the rim (just behind it) into the head
  const rim = 1 + (radial.length - 1) * na, back = pos.length;
  for (let k = 0; k < na; k++) { pos.push(pt(0.98, (k / na) * Math.PI * 2, 0.0005)); ao.push(0.8); }
  const back2 = pos.length;
  for (let k = 0; k < na; k++) { pos.push(pt(0.6, (k / na) * Math.PI * 2, -0.006)); ao.push(0.55); }
  for (let k = 0; k < na; k++) { const k1 = (k + 1) % na; idx.push(rim + k, rim + k1, back + k, rim + k1, back + k1, back + k); idx.push(back + k, back + k1, back2 + k, back + k1, back2 + k1, back2 + k); }
  // wind every triangle outward from the ear's middle plane... front faces along +N, back along -N
  const P = pos.flat(), out = [];
  const c = A.clone().addScaledVector(N, 0.0035);
  for (let t = 0; t < idx.length; t += 3) {
    const [i0, i1, i2] = [idx[t], idx[t + 1], idx[t + 2]];
    const p0 = new THREE.Vector3().fromArray(P, i0 * 3), p1 = new THREE.Vector3().fromArray(P, i1 * 3), p2 = new THREE.Vector3().fromArray(P, i2 * 3);
    const nrm = new THREE.Vector3().crossVectors(p1.clone().sub(p0), p2.clone().sub(p0));
    const m = p0.clone().add(p1).add(p2).multiplyScalar(1 / 3);
    const isBack = i0 >= back || i1 >= back || i2 >= back;
    const want = isBack ? m.clone().sub(A).dot(N) < 0.001 ? -1 : 1 : 1;
    const side = nrm.dot(N) * want;
    if (isBack ? nrm.dot(m.clone().sub(c)) < 0 : side < 0) out.push(i0, i2, i1); else out.push(i0, i1, i2);
  }
  return { P, I: out, ao, c: [A.x, A.y, A.z] };
}

// Ambient occlusion at a surface point from a distance field (n: the outward normal): how far the field
// falls short of the distance walked out along the normal and along four directions tilted round it
// (up, down, to each side), the near steps weighted most. 1 open .. ~0.35 in a deep fold.
const AO_H = [0.0025, 0.005, 0.009, 0.015, 0.024], AO_W = [0.5, 0.4, 0.3, 0.22, 0.15];
export const AO_K = 0.9;
export function fieldAO(f, x, y, z, nx, ny, nz) {
  // the tilted directions: n turned 40 degrees toward +-u and +-v (u: the world's up made square to n)
  let ux = -ny * nx, uy = 1 - ny * ny, uz = -ny * nz; const ul = Math.hypot(ux, uy, uz);
  if (ul < 1e-3) { ux = 1; uy = 0; uz = 0; } else { ux /= ul; uy /= ul; uz /= ul; }
  const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
  const c = 0.766, sn = 0.643, dirs = [[nx, ny, nz]];
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) dirs.push([c * nx + sn * (a * ux + b * vx), c * ny + sn * (a * uy + b * vy), c * nz + sn * (a * uz + b * vz)]);
  // (the field is a distance only near its surface and only roughly: its own rate along n here is the scale)
  const g = Math.max(0.3, (f(x + nx * 0.001, y + ny * 0.001, z + nz * 0.001) - f(x - nx * 0.001, y - ny * 0.001, z - nz * 0.001)) / 0.002);
  let occ = 0;
  for (let d = 0; d < dirs.length; d++) {
    const [dx, dy, dz] = dirs[d], wd = d ? 0.15 : 0.4;
    for (let i = 0; i < AO_H.length; i++) {
      const h = AO_H[i], q = f(x + dx * h, y + dy * h, z + dz * h) / g, e = h * (d ? 0.766 : 1);
      occ += wd * AO_W[i] * Math.max(0, (e - q) / e);
    }
  }
  return Math.max(0.35, 1 - AO_K * occ);
}

// The head's geometry for a LOD: attributes as the model's parts (position, normal, colour, kit, skin).
// bones: { head, neck, chest } indices; neckY: the neck joint's height.
export function buildHead(H, lod, bones, neckY) {
  const f = headField(H, !lod);
  // (a single origin above the mouth saw the hollow under the lower lip only past the lip's edge: rays
  // flicked between the lip and the chin column by column, a row of dark teeth under the lip)
  const O = (th) => { const k = lod ? 0 : sstep(1.95, 2.45, th); return [0, H.E - 0.01 - 0.072 * k, H.zE - 0.07 + 0.012 * k]; };
  const rows = lod ? 13 : 48, n = lod ? 22 : 72;
  // (rows crowd to the brow and eyes (theta ~1.1..1.5: the brow ridge, the lid's fold and the socket under it
  // all inside 3 cm, at 2-3 mm a row: a row every 12 mm there drew one long sliver from the brow down into
  // the socket, and its bump glittered), the face (~1.85) and the mouth (~2.2), thin over the crown)
  const dens = lod ? (th) => 0.7 + 1.2 * Math.exp(-(((th - 1.85) / 0.45) ** 2)) + 2.0 * Math.exp(-(((th - 1.45) / 0.12) ** 2)) + 1.3 * Math.exp(-(((th - 2.2) / 0.15) ** 2))
    : (th) => 0.55 + 1.0 * Math.exp(-(((th - 1.85) / 0.45) ** 2)) + 2.95 * Math.exp(-(((th - 1.3) / 0.2) ** 2)) + 1.3 * Math.exp(-(((th - 2.2) / 0.15) ** 2))
      + 1.0 * Math.exp(-(((th - 2.45) / 0.1) ** 2)) + 0.5 * Math.exp(-(((th - 2.75) / 0.15) ** 2));   // (and the lower lip, chin and under the jaw, the throat: REVIEW, a jaw melted into the neck)
  const G = rays(f, O, rows, n, lod ? 3.0 : 2.93, dens, lod ? null : { K: 6, yBot: H.E - 0.29, z: H.zE - 0.1 });   // (down to the throat below the collar's V: skin fills the opening)
  const parts = [{ P: G.P, I: G.I, ear: 0 }];
  const earC = [];
  for (const s of [1, -1]) { const e = ear(H, s, lod, f); parts.push({ P: e.P, I: e.I, ear: 1, ao: e.ao }); earC.push(e.c); }
  const pos = [], nrm = [], col = [], kit = [], si = [], sw = [], idx = [];
  const e = 1e-4;
  for (const p of parts) {
    const base = pos.length / 3, nv = p.P.length / 3;
    for (let v = 0; v < nv; v++) {
      const x = p.P[v * 3], y = p.P[v * 3 + 1], z = p.P[v * 3 + 2];
      pos.push(x, y, z);
      if (!p.ear) {
        const gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e), l = Math.hypot(gx, gy, gz) || 1;
        nrm.push(gx / l, gy / l, gz / l);
      } else nrm.push(0, 0, 0);
      col.push(1, p.ear, 1);                                       // (colour.g: an ear, no hair on it)
      // baked occlusion, from the field itself (the head's own shape: the sockets, the nostrils and under
      // the nose, the line between the lips and the corners of the mouth, under the lower lip, under the jaw
      // and the chin, the neck below it); the ear's hollow
      // (the cranium's top and back are convex, open all round: not sampled)
      let ao = p.ear ? p.ao[v]
        : (y > H.E + 0.05 || (y > H.E - 0.01 && z < H.zE - 0.09)) ? 1 : fieldAO(f, x, y, z, nrm[nrm.length - 3], nrm[nrm.length - 2], nrm[nrm.length - 1]);
      // (the head round the ear's root in its shade, most behind and under it)
      if (!p.ear) for (const c of earC) if (Math.sign(x) === Math.sign(c[0])) {
        const d2 = ((y - c[1] + 0.004) / 0.036) ** 2 + ((z - c[2] + 0.006) / 0.026) ** 2;
        ao *= 1 - 0.3 * Math.exp(-d2 * 2) * sstep(0.03, 0.055, Math.abs(x));
      }
      kit.push(5, Math.max(0.45, ao));
      // skin: the head down to the neck joint's band, the neck, the chest where it goes into the collar
      const th = sstep(neckY - 0.02, neckY + 0.05, y), cw = sstep(1.475, 1.445, y);
      const W = [[bones.head, th * (1 - cw)], [bones.neck, (1 - th) * (1 - cw)], [bones.chest, cw], [bones.head, 0]].sort((q, r) => r[1] - q[1]);
      for (let k = 0; k < 4; k++) { si.push(W[k][0]); sw.push(W[k][1]); }
    }
    for (const i of p.I) idx.push(base + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('kit', new THREE.Float32BufferAttribute(kit, 2));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(si), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  // the ears' normals from their own triangles (the head's are the field's gradient)
  { const N = g.attributes.normal, P = g.attributes.position, I = g.index.array, acc = new Float32Array(P.count * 3);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let t = 0; t < I.length; t += 3) {
      if (col[I[t] * 3 + 1] < 0.5) continue;
      a.fromBufferAttribute(P, I[t]); b.fromBufferAttribute(P, I[t + 1]); c.fromBufferAttribute(P, I[t + 2]);
      const nn = c.sub(b).cross(a.sub(b));
      for (let j = 0; j < 3; j++) { acc[I[t + j] * 3] += nn.x; acc[I[t + j] * 3 + 1] += nn.y; acc[I[t + j] * 3 + 2] += nn.z; }
    }
    for (let v = 0; v < P.count; v++) if (col[v * 3 + 1] > 0.5) { const l = Math.hypot(acc[v * 3], acc[v * 3 + 1], acc[v * 3 + 2]) || 1; N.setXYZ(v, acc[v * 3] / l, acc[v * 3 + 1] / l, acc[v * 3 + 2] / l); }
  }
  return g;
}

// Put the head in: eyes and mouth moved and sized for it, the source's head, hair cap and brows
// dropped, the new head added to every LOD; returns the landmarks (meta.skull set for the headgear).
export function replaceHead(lods, J, meta) {
  const B = meta.bones, bones = { head: B.indexOf('head'), neck: B.indexOf('neck'), chest: B.indexOf('chest') };
  const E = meta.eyeY, C = meta.chinY, re = 0.0118, ex = 0.0315;
  // the eyeballs: each side's present centre and size, to the new place and an adult size
  const eyes = lods[0].filter((p) => p.name === 'Details_Sclera' || p.name === 'Details_Iris' || p.name === 'Details_Pupil');
  const sc = eyes.find((p) => p.name === 'Details_Sclera');
  const box = (p, side) => { const P = p.geo.attributes.position, b = [9, 9, 9, -9, -9, -9]; for (let v = 0; v < P.count; v++) { if (Math.sign(P.getX(v)) !== side) continue; for (let c = 0; c < 3; c++) { const q = c ? c > 1 ? P.getZ(v) : P.getY(v) : P.getX(v); b[c] = Math.min(b[c], q); b[c + 3] = Math.max(b[c + 3], q); } } return b; };
  const zFront = box(sc, 1)[5], zE = zFront - re;
  const H = headLandmarks({ E, C, ex, zE, re });
  for (const side of [1, -1]) {
    const b = box(sc, side), r0 = (b[3] - b[0]) / 2, c0 = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, b[5] - r0], k = re / r0;
    const ib = box(eyes.find((p) => p.name === 'Details_Iris'), side), ic = [(ib[0] + ib[3]) / 2, (ib[1] + ib[4]) / 2];
    const ik = 0.0058 / ((ib[4] - ib[1]) / 2 * k);                   // (and the iris to an adult's 11.6 mm)
    for (const p of eyes) {
      const P = p.geo.attributes.position;
      for (let v = 0; v < P.count; v++) {
        if (Math.sign(P.getX(v)) !== side) continue;
        let x = P.getX(v), y = P.getY(v), z = P.getZ(v);
        if (p.name !== 'Details_Sclera') { x = ic[0] + (x - ic[0]) * ik; y = ic[1] + (y - ic[1]) * ik; }
        P.setXYZ(v, side * ex + (x - c0[0]) * k, E + (y - c0[1]) * k, zE - 0.001 + (z - c0[2]) * k);   // (a millimetre in behind the lids)
      }
    }
  }
  // the mouth's inside, behind the new lips
  for (const L of lods) for (const p of L) {
    if (p.name !== 'Details_Mouth') continue;
    const P = p.geo.attributes.position; let y0 = 0, z1 = -9, x1 = 0;
    for (let v = 0; v < P.count; v++) { y0 += P.getY(v); z1 = Math.max(z1, P.getZ(v)); x1 = Math.max(x1, Math.abs(P.getX(v))); }
    y0 /= P.count;
    // (small and well back: the lips are closed, it only darkens the line between them)
    for (let v = 0; v < P.count; v++) P.setXYZ(v, P.getX(v) * 0.013 / x1, H.mouth + (P.getY(v) - y0) * 0.4, H.zF - 0.019 + (P.getZ(v) - z1) * 0.5);
  }
  // drop the source's head: every triangle of the body above the collar on the head / neck bones
  for (const L of lods) for (const p of L) {
    if (p.name === 'HairCap' || p.name === 'Details_Hair') { p.optional = true; continue; }
    if (p.name !== 'Athlete_Body') continue;
    const g = p.geo, P = g.attributes.position, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, I = g.index.array, keep = [];
    const up = (v) => { if (P.getY(v) < 1.458) return false; let w = 0; for (let k = 0; k < 4; k++) { const b = SI.getComponent(v, k); if (b === bones.head || b === bones.neck) w += SW.getComponent(v, k); } return w > 0.3; };
    // (and the body's own neck skin over the collar, round the throat: it lay a few millimetres outside the
    // new neck in places and showed through it in strips down the throat -- R20)
    const KK = g.attributes.kit, sk = (v) => KK.getX(v) === 5 && P.getY(v) > 1.38 && Math.abs(P.getX(v)) < 0.075 && P.getZ(v) > -0.02;
    for (let t = 0; t < I.length; t += 3) if (!(up(I[t]) && up(I[t + 1]) && up(I[t + 2])) && !(sk(I[t]) && sk(I[t + 1]) && sk(I[t + 2]))) keep.push(I[t], I[t + 1], I[t + 2]);
    g.setIndex(keep);
  }
  lods.forEach((L, lod) => L.push({ name: 'Head', optional: false, geo: buildHead(H, lod, bones, J.neck.y) }));
  // the skull the headgear fits round: the cranium, with the hair on it
  meta.skull = { c: H.cran.c.slice(), r: [H.cran.r[0] + 0.004, H.cran.r[1] + 0.003, H.cran.r[2] + 0.004] };
  meta.headTop = H.top;
  return H;
}
