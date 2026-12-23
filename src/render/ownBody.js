// Your own body through your own eyes: what of it is drawn, and when it has to step aside from the ball and your bat.
// (Also: what of any gloved man can be seen at all.) Looking down at your bat, it had the headset's graphics chip work out
// nearly three pictures' worth of pixels, most of them only to be thrown away; now a tenth of one (DECISIONS P21).
import * as THREE from 'three';
import { SIDES, hyp3 } from './anim.js';

// Through your own eyes (kitMaterial FP_BODY) your arms are drawn from FP_ELBOW along them (0 shoulder .. 1
// wrist: the elbow is at 0.54), a few centimetres above the elbow, on your bare skin under the sleeve's hem
// (... closing over FP_CAP of the arm's length: 4 cm, a round close as wide as the arm, on the upper arm above the
// elbow's bend); your thighs from FP_THIGH[0] of the way down from the hip to the knee, closing over FP_THIGH[1] (7 cm)
export const FP_ELBOW = 0.37, FP_CAP = 0.07, FP_THIGH = [0.3, 0.12];
// (the arm's close is a low dome FP_DOME high, in the arm's length: the close's vertices are set on it,
// whatever the arm mesh's ring spacing; drawn to its own point they made a long cone, a 'pointed' sleeve)
export const FP_DOME = 0.032, FP_DOME_FORE = 0.12;

// The triangles of a figure that can be seen, as an index: a gloved man's bare hands are inside his gloves; of your own
// body there are only your arms from above the elbows and your legs from the tops of the thighs. The shader used to work
// all the rest out and throw every pixel of it away. The rules are the shader's own (color_vertex and project_vertex:
// the sums of a vertex's weights, vFpGone), thresholds on values that are linear over a triangle: one all of whose corners
// are past them was never drawn; one that straddles them is drawn whole, or cut there by a monitor's program (FP_DESK).
// (Near, the hands go with every triangle they have a corner of: the forearms end in the mouths of the gloves' cuffs, not
// in rags inside the fists.) Your own body's nearest parts come first, so that the chip can leave out what they hide:
// gloves and arms, then thighs, then what is below them.
//   gloves: he wears them; own: your own body (desk: as a monitor draws it, whole arms); hide: the bone of a bare hand
//   that is not drawn (-1 none).
export function seenIndex(geo, RIG, { gloves = false, lod = 0, own = false, desk = false, hide = -1 } = {}) {
  const A = geo.attributes, P = A.position, K = A.kit, C = A.color, SI = A.skinIndex, SW = A.skinWeight, B = RIG.index, J = RIG.J, n = P.count, gone = new Uint8Array(n), rank = new Uint8Array(n);
  const armOf = (s) => { const o = J['shoulder' + s], d = J['hand' + s].clone().sub(o); return { o, d, l2: d.lengthSq() }; }, aL = armOf('L'), aR = armOf('R');
  const thigh = J.kneeL.clone().sub(J.hipL), t2 = thigh.lengthSq();
  const legLo = Math.min(B.hipL, B.hipR), legHi = Math.max(B.ankleL, B.ankleR);
  for (let v = 0; v < n; v++) {
    const k = K.getX(v), skin = k > 4.5 && k < 5.5, x = P.getX(v), y = P.getY(v), z = P.getZ(v);
    let bare = 0, arm = 0, hand = 0, leg = 0, hip = 0;
    for (let j = 0; j < 4; j++) {
      const b = SI.getComponent(v, j), w = SW.getComponent(v, j);
      if (b === B.handL || b === B.handR) { hand += w; if (skin && gloves) bare += 2 * w; }
      if (skin && b === hide) bare += 2 * w;
      if (b === B.shoulderL || b === B.shoulderR || b === B.elbowL || b === B.elbowR) arm += w;
      if (b >= legLo && b <= legHi) leg += w;
      if (b === B.hipL || b === B.hipR) hip += w;
    }
    let g = bare > 1.5 ? 1 : 0;
    if (own) {
      let u = 1, close = false, isThigh = false;
      if (!desk && arm > 0.5 && hand + leg < 0.5) {
        const a = x > 0 ? aL : aR, t = ((x - a.o.x) * a.d.x + (y - a.o.y) * a.d.y + (z - a.o.z) * a.d.z) / a.l2;
        u = (t - FP_ELBOW) / FP_CAP; close = true;
      } else if (k > 3.5 && k < 4.5 && hip > 0.3) {
        const m = C.getX(v) > 0.5 ? 1 : -1, t = ((x * m - J.hipL.x) * thigh.x + (y - J.hipL.y) * thigh.y + (z - J.hipL.z) * thigh.z) / t2;
        u = (t - FP_THIGH[0]) / FP_THIGH[1]; isThigh = close = true; leg = Math.max(leg, 1);
      }
      if (u <= 0 || (!isThigh && arm + hand + leg < 0.5) || (close && arm > 0.5 && k > 0.5 && k < 2.5)) g |= 2;     // (past a close, the trunk, or the sleeve: the close is on the bare arm below it)
      rank[v] = arm + hand > 0.5 ? 0 : y > J.kneeL.y ? 1 : 2;
    }
    gone[v] = g;
  }
  const I = geo.index.array, out = new I.constructor(I.length);
  let e = 0;
  for (let r = 0; r < (own ? 3 : 1); r++) for (let t = 0; t < I.length; t += 3) {
    const a = gone[I[t]], b = gone[I[t + 1]], c = gone[I[t + 2]];
    if (rank[I[t]] !== r || a & b & c || (lod === 0 && (a | b | c) & 1)) continue;
    out[e++] = I[t]; out[e++] = I[t + 1]; out[e++] = I[t + 2];
  }
  return new THREE.BufferAttribute(out.slice(0, e), 1);
}

// What is drawn of your own limbs, bone by bone, for inTheWay(): the outermost of the corners each bone carries any of
// (p, in the bone's own frame) and the ends of the line through their middle (a, b).
const WAYS = [];
for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) === 2) WAYS.push(x, y, z);
export function outlineOf(geo, RIG) {
  const P = geo.attributes.position, SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight, v = new THREE.Vector3(), out = [];
  const used = new Uint8Array(P.count); for (const i of geo.index.array) used[i] = 1;
  for (const s of SIDES) for (const name of ['shoulder', 'elbow', 'hand', 'hip', 'knee', 'ankle']) {
    const bone = RIG.index[name + s], inv = RIG.inverses[bone], n = WAYS.length / 3, far = new Float64Array(n).fill(-Infinity), at = new Int32Array(n).fill(-1), mid = new THREE.Vector3();
    let m = 0;
    for (let i = 0; i < P.count; i++) {
      if (!used[i]) continue;
      let w = 0; for (let k = 0; k < 4; k++) if (SI.getComponent(i, k) === bone) w += SW.getComponent(i, k);
      if (w < 0.1) continue;
      v.fromBufferAttribute(P, i).applyMatrix4(inv); mid.add(v); m++;
      for (let k = 0; k < n; k++) { const d = v.x * WAYS[k * 3] + v.y * WAYS[k * 3 + 1] + v.z * WAYS[k * 3 + 2]; if (d > far[k]) { far[k] = d; at[k] = i; } }
    }
    if (!m) continue;
    mid.multiplyScalar(1 / m);
    const p = []; for (const i of new Set(at)) { v.fromBufferAttribute(P, i).applyMatrix4(inv); p.push(v.x, v.y, v.z); }
    // (a limb runs down its bone's own y axis)
    let y0 = Infinity, y1 = -Infinity; for (let k = 1; k < p.length; k += 3) { y0 = Math.min(y0, p[k]); y1 = Math.max(y1, p[k]); }
    out.push({ bone, arm: name === 'shoulder' || name === 'elbow' || name === 'hand', p: Float64Array.from(p), a: new THREE.Vector3(mid.x, y0, mid.z), b: new THREE.Vector3(mid.x, y1, mid.z) });
  }
  return out;
}

// How far a limb (its points P under its bone's matrix e) keeps beyond the plane through c square to n.
function beyond(P, e, c, n) {
  const x = e[0] * n.x + e[1] * n.y + e[2] * n.z, y = e[4] * n.x + e[5] * n.y + e[6] * n.z, z = e[8] * n.x + e[9] * n.y + e[10] * n.z;
  let m = Infinity;
  for (let i = 0; i < P.length; i += 3) { const d = P[i] * x + P[i + 1] * y + P[i + 2] * z; if (d < m) m = d; }
  return m + (e[12] - c.x) * n.x + (e[13] - c.y) * n.y + (e[14] - c.z) * n.z;
}
// The nearest points of the segments p-q and a-b to each other (either may be a point), into c (on p-q) and d (on a-b).
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export function nearest(p, q, a, b, c, d) {
  const ux = q.x - p.x, uy = q.y - p.y, uz = q.z - p.z, vx = b.x - a.x, vy = b.y - a.y, vz = b.z - a.z, wx = p.x - a.x, wy = p.y - a.y, wz = p.z - a.z;
  const uu = ux * ux + uy * uy + uz * uz, vv = vx * vx + vy * vy + vz * vz, uv = ux * vx + uy * vy + uz * vz, uw = ux * wx + uy * wy + uz * wz, vw = vx * wx + vy * wy + vz * wz;
  let s = 0, t = 0;
  if (uu < 1e-12) t = vv < 1e-12 ? 0 : clamp01(vw / vv);
  else if (vv < 1e-12) s = clamp01(-uw / uu);
  else {
    const D = uu * vv - uv * uv;
    s = D > 1e-12 ? clamp01((uv * vw - vv * uw) / D) : 0;
    t = (uv * s + vw) / vv;
    if (t < 0) { t = 0; s = clamp01(-uw / uu); } else if (t > 1) { t = 1; s = clamp01((uv - uw) / uu); }
  }
  c.set(p.x + ux * s, p.y + uy * s, p.z + uz * s); d.set(a.x + vx * t, a.y + vy * t, a.z + vz * t);
  return hyp3(c.x - d.x, c.y - d.y, c.z - d.z);
}

// Could the shader's cut (FP_CUT) touch anything you see of yourself: an arm or glove at your eyes, a limb between them
// and the ball, a leg between them and your blade? Each limb is asked whether a plane keeps it clear of where the cut is,
// with SPARE all round (half the distance between your eyes, and a little more): where it is no, the program with the cut
// and the one without draw the same picture.
//   limbs: outlineOf(); bones: the figure's, posed; eye: between your eyes; ball: a Vector4, w 0 for none; b0, b1: the
//   blade's shoulder (a Vector4, w its half width, 0 for none) and toe. All in the world.
const SPARE = 0.05, REACH = 2.5;       // (REACH: no part of you is further from your eyes)
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _e = new THREE.Vector3(), _a0 = new THREE.Vector3(), _a1 = new THREE.Vector3(), _N = new THREE.Vector3(), _s0 = new THREE.Vector3(), _s1 = new THREE.Vector3();
export function inTheWay(limbs, bones, eye, ball, b0, b1) {
  let rad = 0, far = 0, half = 0;
  if (ball.w > 0.5) {
    _e.set(ball.x - eye.x, ball.y - eye.y, ball.z - eye.z);
    const l = _e.length(), r = Math.min(l, REACH);
    rad = 1.5 * (0.075 / l + 0.012) * r; _e.multiplyScalar(r / l).add(eye);
  }
  if (b0.w > 0) {
    _a0.set(b0.x - eye.x, b0.y - eye.y, b0.z - eye.z); _a1.subVectors(b1, eye);
    far = Math.min(_a0.length(), _a1.length()); half = 2.2 * (b0.w / Math.max(far, 0.2) + 0.01) * far;
    _N.crossVectors(_a0, _a1); if (_N.lengthSq() < 1e-12) return true;
    _N.normalize(); _s0.crossVectors(_a0, _N).normalize(); _s1.crossVectors(_N, _a1).normalize();
  }
  for (let i = 0; i < limbs.length; i++) {
    const L = limbs[i], P = L.p, W = bones[L.bone].matrixWorld, e = W.elements;
    _a.copy(L.a).applyMatrix4(W); _b.copy(L.b).applyMatrix4(W);
    nearest(eye, eye, _a, _b, _c, _d); _n.subVectors(_d, eye).normalize();
    if (L.arm) { if (beyond(P, e, eye, _n) < 0.2 + SPARE) return true; }
    else if (far > 0 && beyond(P, e, eye, _n) < far + SPARE) {
      _n.copy(_N); if (_n.dot(_d) < _n.dot(eye)) _n.negate();
      if (beyond(P, e, eye, _n) < half + SPARE && beyond(P, e, eye, _s0) < SPARE && beyond(P, e, eye, _s1) < SPARE) return true;
    }
    if (rad > 0) { nearest(eye, _e, _a, _b, _c, _d); _n.subVectors(_d, _c).normalize(); if (beyond(P, e, _c, _n) < rad + SPARE) return true; }
  }
  return false;
}
