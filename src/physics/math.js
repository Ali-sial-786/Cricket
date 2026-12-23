// Minimal vector / quaternion math for the physics layer.
// Pure JS: no three.js imports, so physics runs (and is unit tested) in node.
// Conventions match three.js: Y up, right-handed, quaternions {x,y,z,w}.

export class Vec3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone() { return new Vec3(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  addVectors(a, b) { this.x = a.x + b.x; this.y = a.y + b.y; this.z = a.z + b.z; return this; }
  subVectors(a, b) { this.x = a.x - b.x; this.y = a.y - b.y; this.z = a.z - b.z; return this; }
  scale(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  addScaled(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
  length() { return Math.sqrt(this.lengthSq()); }
  normalize() {
    const l = this.length();
    if (l > 1e-12) { this.x /= l; this.y /= l; this.z /= l; }
    return this;
  }
  distanceTo(v) {
    const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  // this = a x b (safe when this aliases a or b)
  crossVectors(a, b) {
    const ax = a.x, ay = a.y, az = a.z, bx = b.x, by = b.y, bz = b.z;
    this.x = ay * bz - az * by;
    this.y = az * bx - ax * bz;
    this.z = ax * by - ay * bx;
    return this;
  }
  cross(v) { return this.crossVectors(this, v); }
  lerp(v, t) {
    this.x += (v.x - this.x) * t; this.y += (v.y - this.y) * t; this.z += (v.z - this.z) * t;
    return this;
  }
  lerpVectors(a, b, t) {
    this.x = a.x + (b.x - a.x) * t; this.y = a.y + (b.y - a.y) * t; this.z = a.z + (b.z - a.z) * t;
    return this;
  }
  // Rotate by unit quaternion q.
  applyQuat(q) {
    const x = this.x, y = this.y, z = this.z;
    const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
    // t = 2 * cross(q.xyz, v)
    const tx = 2 * (qy * z - qz * y);
    const ty = 2 * (qz * x - qx * z);
    const tz = 2 * (qx * y - qy * x);
    this.x = x + qw * tx + qy * tz - qz * ty;
    this.y = y + qw * ty + qz * tx - qx * tz;
    this.z = z + qw * tz + qx * ty - qy * tx;
    return this;
  }
  // Rotate by the inverse (conjugate) of unit quaternion q.
  applyQuatInv(q) {
    _qi.set(-q.x, -q.y, -q.z, q.w);
    return this.applyQuat(_qi);
  }
  toArray() { return [this.x, this.y, this.z]; }
}

export class Quat {
  constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
  set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; return this; }
  copy(q) { this.x = q.x; this.y = q.y; this.z = q.z; this.w = q.w; return this; }
  clone() { return new Quat(this.x, this.y, this.z, this.w); }
  identity() { return this.set(0, 0, 0, 1); }
  dot(q) { return this.x * q.x + this.y * q.y + this.z * q.z + this.w * q.w; }
  normalize() {
    let l = Math.sqrt(this.dot(this));
    if (l < 1e-12) return this.identity();
    l = 1 / l;
    this.x *= l; this.y *= l; this.z *= l; this.w *= l;
    return this;
  }
  conjugate() { this.x = -this.x; this.y = -this.y; this.z = -this.z; return this; }
  // this = a * b
  multiplyQuats(a, b) {
    const ax = a.x, ay = a.y, az = a.z, aw = a.w;
    const bx = b.x, by = b.y, bz = b.z, bw = b.w;
    this.x = ax * bw + aw * bx + ay * bz - az * by;
    this.y = ay * bw + aw * by + az * bx - ax * bz;
    this.z = az * bw + aw * bz + ax * by - ay * bx;
    this.w = aw * bw - ax * bx - ay * by - az * bz;
    return this;
  }
  multiply(q) { return this.multiplyQuats(this, q); }
  premultiply(q) { return this.multiplyQuats(q, this); }
  setFromAxisAngle(axis, angle) {
    const h = angle / 2, s = Math.sin(h);
    this.x = axis.x * s; this.y = axis.y * s; this.z = axis.z * s; this.w = Math.cos(h);
    return this;
  }
  // Build from an orthonormal basis (columns of the rotation matrix).
  setFromBasis(xa, ya, za) {
    const m11 = xa.x, m12 = ya.x, m13 = za.x;
    const m21 = xa.y, m22 = ya.y, m23 = za.y;
    const m31 = xa.z, m32 = ya.z, m33 = za.z;
    const trace = m11 + m22 + m33;
    if (trace > 0) {
      const s = 0.5 / Math.sqrt(trace + 1.0);
      this.w = 0.25 / s;
      this.x = (m32 - m23) * s;
      this.y = (m13 - m31) * s;
      this.z = (m21 - m12) * s;
    } else if (m11 > m22 && m11 > m33) {
      const s = 2.0 * Math.sqrt(1.0 + m11 - m22 - m33);
      this.w = (m32 - m23) / s;
      this.x = 0.25 * s;
      this.y = (m12 + m21) / s;
      this.z = (m13 + m31) / s;
    } else if (m22 > m33) {
      const s = 2.0 * Math.sqrt(1.0 + m22 - m11 - m33);
      this.w = (m13 - m31) / s;
      this.x = (m12 + m21) / s;
      this.y = 0.25 * s;
      this.z = (m23 + m32) / s;
    } else {
      const s = 2.0 * Math.sqrt(1.0 + m33 - m11 - m22);
      this.w = (m21 - m12) / s;
      this.x = (m13 + m31) / s;
      this.y = (m23 + m32) / s;
      this.z = 0.25 * s;
    }
    return this.normalize();
  }
  // (the shorter way round; way 1 or -1: by b or by -b, whichever is shorter - to go on the way it was begun)
  slerpQuats(a, b, t, way = 0) {
    let bx = b.x, by = b.y, bz = b.z, bw = b.w;
    let cos = a.x * bx + a.y * by + a.z * bz + a.w * bw;
    if (way && cos * way > -0.98 ? way < 0 : cos < 0) { cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw; }
    let k0, k1;
    if (cos > 0.9995) {
      k0 = 1 - t; k1 = t; // nlerp for tiny angles
    } else {
      const theta = Math.acos(cos);
      const sin = Math.sin(theta);
      k0 = Math.sin((1 - t) * theta) / sin;
      k1 = Math.sin(t * theta) / sin;
    }
    this.x = a.x * k0 + bx * k1;
    this.y = a.y * k0 + by * k1;
    this.z = a.z * k0 + bz * k1;
    this.w = a.w * k0 + bw * k1;
    return this.normalize();
  }
  slerp(q, t) { return this.slerpQuats(this.clone(), q, t); }
  angleTo(q) {
    const d = Math.min(1, Math.abs(this.dot(q)));
    return 2 * Math.acos(d);
  }
}

const _qi = new Quat();

// A rigid pose: position + orientation.
export class Pose {
  constructor(p = new Vec3(), q = new Quat()) { this.p = p; this.q = q; }
  copy(o) { this.p.copy(o.p); this.q.copy(o.q); return this; }
  clone() { return new Pose(this.p.clone(), this.q.clone()); }
  lerpPoses(a, b, t) {
    this.p.lerpVectors(a.p, b.p, t);
    this.q.slerpQuats(a.q, b.q, t);
    return this;
  }
  // local -> world
  toWorld(out, local) { return out.copy(local).applyQuat(this.q).add(this.p); }
  // world -> local
  toLocal(out, world) { return out.copy(world).sub(this.p).applyQuatInv(this.q); }
  dirToWorld(out, local) { return out.copy(local).applyQuat(this.q); }
  dirToLocal(out, world) { return out.copy(world).applyQuatInv(this.q); }
}

// Angular velocity (world, rad/s) that rotates qa into qb over dt.
export function angularVelocityFromQuats(out, qa, qb, dt) {
  // dq = qb * qa^-1
  const dq = _dq.multiplyQuats(qb, _qa.copy(qa).conjugate());
  if (dq.w < 0) { dq.x = -dq.x; dq.y = -dq.y; dq.z = -dq.z; dq.w = -dq.w; }
  const s = Math.sqrt(dq.x * dq.x + dq.y * dq.y + dq.z * dq.z);
  if (s < 1e-9 || dt <= 0) return out.set(0, 0, 0);
  const angle = 2 * Math.atan2(s, dq.w);
  const k = angle / (s * dt);
  return out.set(dq.x * k, dq.y * k, dq.z * k);
}
const _dq = new Quat();
const _qa = new Quat();

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
// A smooth curve through rows [x, a, b, ...] (x rising), its values at x into out[from..]: comes to rest at a turning
// point and at both ends, never overshoots.
export function curve(rows, t, out, from = 1) {
  const n = rows.length, last = rows[n - 1], m = last.length;
  if (t <= rows[0][0]) { for (let c = from; c < m; c++) out[c] = rows[0][c]; return out; }
  if (t >= last[0]) { for (let c = from; c < m; c++) out[c] = last[c]; return out; }
  let i = 0; while (t > rows[i + 1][0]) i++;
  const A = rows[i], B = rows[i + 1], P = rows[i - 1], N = rows[i + 2], h = B[0] - A[0], u = (t - A[0]) / h, u2 = u * u, u3 = u2 * u;
  for (let c = from; c < m; c++) {
    const s = (B[c] - A[c]) / h, sp = P ? (A[c] - P[c]) / (A[0] - P[0]) : 0, sn = N ? (N[c] - B[c]) / (N[0] - B[0]) : 0;
    const m0 = P && sp * s > 0 ? 2 * sp * s / (sp + s) : 0, m1 = N && sn * s > 0 ? 2 * sn * s / (sn + s) : 0;
    out[c] = (2 * u3 - 3 * u2 + 1) * A[c] + (u3 - 2 * u2 + u) * h * m0 + (3 * u2 - 2 * u3) * B[c] + (u3 - u2) * h * m1;
  }
  return out;
}

// Math.hypot(x, y) and Math.hypot(x, y, z), bit for bit (V8's own algorithm:
// scale by the largest, Kahan-sum the squares), but inlined: the builtin is
// never inlined by the optimiser and allocates its argument array and a boxed
// result on every call, which in the per-frame loops was megabytes of garbage.
// (Every return is arithmetic on the arguments or a literal: a `return NaN`
// reads a global and boxes the result on every call, even on the fast path.)
export function hypot2(x, y) {
  x = x < 0 ? -x : x; y = y < 0 ? -y : y;
  if (x === Infinity || y === Infinity) return Infinity;
  if (x !== x || y !== y) return x + y;
  const m = x > y ? x : y;
  if (m === 0) return 0;
  const a = x / m, b = y / m;
  return Math.sqrt(a * a + b * b) * m;
}
export function hypot3(x, y, z) {
  x = x < 0 ? -x : x; y = y < 0 ? -y : y; z = z < 0 ? -z : z;
  if (x === Infinity || y === Infinity || z === Infinity) return Infinity;
  if (x !== x || y !== y || z !== z) return x + y + z;
  let m = x > y ? x : y; if (z > m) m = z;
  if (m === 0) return 0;
  const a = x / m, b = y / m, c = z / m;
  const s1 = a * a, b2 = b * b, s2 = s1 + b2, comp = (s2 - s1) - b2;
  return Math.sqrt(s2 + (c * c - comp)) * m;
}
// hypot2(dx, dy) > r, >= r, < r: the same answers, but settled from the
// squares when they are clear of the line by far more than any rounding in
// either (1e-9 relative; both are good to a few 1e-16), and only on the line
// itself (or for a NaN) from the exact hypot. Distance tests in the per-frame
// loops are nearly always far from their threshold: this is a multiply-add.
// (For any r a game would use: one down near 1e-150, where the squares go
// subnormal, would need the exact path always.)
const SQ_HI = 1 + 1e-9, SQ_LO = 1 - 1e-9;
export function distGT(dx, dy, r) { const q = dx * dx + dy * dy, r2 = r * r; return q > r2 * SQ_HI || (!(q < r2 * SQ_LO) && hypot2(dx, dy) > r); }
export function distGE(dx, dy, r) { const q = dx * dx + dy * dy, r2 = r * r; return q > r2 * SQ_HI || (!(q < r2 * SQ_LO) && hypot2(dx, dy) >= r); }
export function distLT(dx, dy, r) { const q = dx * dx + dy * dy, r2 = r * r; return q < r2 * SQ_LO || (!(q > r2 * SQ_HI) && hypot2(dx, dy) < r); }
export const DEG = Math.PI / 180;
export const kmhToMs = (k) => k / 3.6;
export const msToKmh = (m) => m * 3.6;

// Deterministic PRNG (mulberry32) so tests and replays are reproducible.
export function makeRng(seed = 1) {
  let a = seed >>> 0;
  const rng = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Standard normal via Box-Muller.
  rng.gauss = () => {
    let u = 0, v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  rng.range = (lo, hi) => lo + (hi - lo) * rng();
  return rng;
}
