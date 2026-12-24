// Procedural animation library for Humanoid rigs.
//
// Conventions (figure local frame, facing +Z, left = +X):
//   hip/shoulder rotX < 0  -> limb swings forward
//   knee rotX > 0          -> knee flexes (shin back)
//   elbow rotX < 0         -> elbow flexes (forearm forward)
//   spine/chest rotX > 0   -> lean forward;  rotY > 0 -> turn to the left
import * as THREE from 'three';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;
// The turn from a to b (rad), the short way round.
export const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
// Names by side without making a string a frame: nm('knee', 'L') === 'kneeL' (made once, then looked up).
const NM = {};
export const nm = (p, s) => (NM[p] || (NM[p] = { L: p + 'L', R: p + 'R' }))[s];
// (Math.hypot makes garbage in V8; these are the same lengths for the sizes here)
export const hyp = (x, y) => Math.sqrt(x * x + y * y), hyp3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
export const SIDES = ['L', 'R'], SIDES_RL = ['R', 'L'], SIDE_SG = [['L', 1], ['R', -1]];
// A vector's three numbers from a list and into one. Our own lists come here, not to three's fromArray / toArray: those read the
// matrices' columns too, and one list there that holds its numbers as objects makes all the matrices do so (copyState.js).
export const fromList = (v, a, i = 0) => v.set(a[i], a[i + 1], a[i + 2]);
export const toList = (v, a, i = 0) => { a[i] = v.x; a[i + 1] = v.y; a[i + 2] = v.z; return a; };
// Piecewise-linear-in-time keyframes with smooth easing: keys = [[t, value], ...]
export function keys(k, t) {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (t <= k[i][0]) {
      const u = (t - k[i - 1][0]) / (k[i][0] - k[i - 1][0]);
      const e = u * u * (3 - 2 * u);
      return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * e;
    }
  }
  return k[k.length - 1][1];
}

// Stride length (one full cycle = two steps) for a given speed (m/s).
export const strideFor = (speed) => 1.25 + 0.3 * speed;

// ------------------------------------------------------------- base poses
export function poseIdle(h, t, amt = 1) {
  const br = Math.sin(t * 1.7) * 0.02 * amt;
  // Slow weight shifts from foot to foot and a little turn of the hips.
  const ws = Math.sin(t * 0.43) * amt, tw = Math.sin(t * 0.27 + 1.3) * amt;
  h.rot('hips', 0, 0.05 * tw, 0.03 * ws);
  h.rot('spine', 0.03 + br, -0.03 * tw, -0.02 * ws);
  h.rot('chest', br * 0.5, 0, 0);
  h.rot('shoulderL', 0.04, 0, 0.07);
  h.rot('shoulderR', 0.04, 0, -0.07);
  h.rot('elbowL', -0.18, 0, 0);
  h.rot('elbowR', -0.18, 0, 0);
  h.rot('hipL', 0, 0, 0.03);
  h.rot('hipR', 0, 0, -0.03);
  h.rot('kneeL', 0.05 + 0.07 * Math.max(0, ws), 0, 0);
  h.rot('kneeR', 0.05 + 0.07 * Math.max(0, -ws), 0, 0);
  h.rot('ankleL', -0.05, 0, 0);
  h.rot('ankleR', -0.05, 0, 0);
}

// Walk ↔ run blended by speed. phase in radians.
export function poseLocomotion(h, phase, speed, lean = 0) {
  if (speed < 0.05) return;
  const run = sstep(2.2, 4.6, speed);
  const go = Math.min(1, speed / 1.0);
  const s = Math.sin(phase), c = Math.cos(phase);
  const A = (0.36 + 0.52 * run) * go;
  const kB = (0.06 + 0.22 * run) * go;
  const kS = (0.5 + 1.25 * run) * go;
  const thL = -A * s, thR = A * s;
  const kL = kB + kS * Math.pow(Math.max(0, c), 1.4);
  const kR = kB + kS * Math.pow(Math.max(0, -c), 1.4);
  h.rot('hipL', thL, 0, 0.03);
  h.rot('hipR', thR, 0, -0.03);
  h.rot('kneeL', kL, 0, 0);
  h.rot('kneeR', kR, 0, 0);
  h.rot('ankleL', -(thL + kL) * 0.7 + 0.15 * run * Math.max(0, -s), 0, 0);
  h.rot('ankleR', -(thR + kR) * 0.7 + 0.15 * run * Math.max(0, s), 0, 0);
  const bob = (0.025 + 0.03 * run) * go * (0.5 - 0.5 * Math.cos(2 * phase));
  h.bones.hips.position.y = h.hipsRest.y - 0.035 * run * go - (0.03 * go - bob);
  h.rot('hips', 0, -0.13 * s * go, 0);
  h.rot('spine', 0.05 + 0.17 * run * go + lean, 0.06 * s * go, 0);
  h.rot('chest', 0.02 * run, 0.16 * s * go, 0);
  const B = (0.32 + 0.55 * run) * go;
  h.rot('shoulderL', B * s, 0, 0.08 + 0.05 * run);
  h.rot('shoulderR', -B * s, 0, -0.08 - 0.05 * run);
  h.rot('elbowL', -(0.25 + 1.2 * run) - 0.2 * run * Math.max(0, -s), 0, 0);
  h.rot('elbowR', -(0.25 + 1.2 * run) - 0.2 * run * Math.max(0, s), 0, 0);
  h.rot('neck', -0.05 * run, -0.1 * s * go, 0);
  h.rot('head', -0.08 * run, 0, 0);
}

// Feet planted at world targets via leg IK; feet kept flat along `yaw`.
const _ft = new THREE.Vector3(), _pole = new THREE.Vector3(), _fq = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
// heel (m): up on the balls of the feet by this much (a deep crouch: the
// shins lean so far forward that flat feet would put the pads into the turf).
export function plantFeet(h, footL, footR, kneeForward, heel = 0) {
  h.update();
  for (let n = 0; n < 2; n++) {
    const side = n ? 'R' : 'L', target = n ? footR : footL;
    if (!target) continue;
    h.worldPos(nm('knee', side), _pole).add(kneeForward);
    _ft.copy(target);
    _ft.y += (h.ankleHeight + heel) * h.root.scale.y;      // ankle height above the sole
    h.ikLeg(side, _ft, _pole);
  }
  // Flat feet facing the root's forward (plus a small toe-out); heels up:
  // pitched about the toe of the sole (h.toeLength ahead of the ankle).
  h.root.getWorldQuaternion(_fq);
  if (heel > 0) _fq.multiply(_hq.setFromAxisAngle(_xAxis, Math.asin(Math.min(0.9, heel / (h.toeLength || 0.2)))));
  h.setWorldQuat('ankleL', _fq);
  h.setWorldQuat('ankleR', _fq);
}
const _hq = new THREE.Quaternion(), _xAxis = new THREE.Vector3(1, 0, 0);
// How far up on the toes a figure crouching this low goes (hips drop in model units).
export function heelFor(h) {
  const drop = h.hipsRest.y - h.bones.hips.position.y;
  return clamp((drop - 0.16) * 0.6, 0, 0.11);
}

// Athletic "ready" crouch (fielders as the ball is bowled). k: 0..1
export function poseReady(h, k, keeper = false) {
  const d = keeper ? 0.42 : 0.17;
  h.bones.hips.position.y = h.hipsRest.y - d * k;
  h.rot('spine', (keeper ? 0.55 : 0.4) * k, 0, 0);
  h.rot('chest', 0.12 * k, 0, 0);
  h.rot('neck', -0.25 * k, 0, 0);
  h.rot('head', -0.2 * k, 0, 0);
  h.rot('shoulderL', -(keeper ? 1.0 : 0.65) * k, 0, 0.12 + 0.1 * k);
  h.rot('shoulderR', -(keeper ? 1.0 : 0.65) * k, 0, -0.12 - 0.1 * k);
  h.rot('elbowL', -0.55 * k - 0.15, 0, 0);
  h.rot('elbowR', -0.55 * k - 0.15, 0, 0);
}

// Overarm throw. k = time since start / duration; release at k ≈ 0.62.
export function poseThrow(h, k) {
  h.rot('hipL', keys([[0, 0], [0.4, -0.55], [0.7, -0.45], [1, -0.2]], k), 0, 0.08);
  h.rot('kneeL', keys([[0, 0.1], [0.4, 0.35], [0.7, 0.15], [1, 0.1]], k), 0, 0);
  h.rot('hipR', keys([[0, 0], [0.4, 0.25], [0.7, 0.45], [1, 0.2]], k), 0, -0.08);
  h.rot('kneeR', keys([[0, 0.1], [0.4, 0.3], [0.7, 0.7], [1, 0.3]], k), 0, 0);
  h.rot('hips', 0, keys([[0, 0], [0.4, -0.6], [0.7, 0.35], [1, 0.2]], k), 0);
  h.rot('spine', keys([[0, 0.1], [0.4, -0.05], [0.7, 0.45], [1, 0.3]], k), 0, 0);
  h.rot('chest', 0, keys([[0, 0], [0.4, -0.55], [0.7, 0.45], [1, 0.3]], k), 0);
  h.rot('shoulderR', keys([[0, 0.3], [0.42, 2.45], [0.62, 3.95], [0.8, 4.6], [1, 4.3]], k), 0, keys([[0, -0.2], [0.42, -0.55], [0.8, -0.2], [1, -0.1]], k));
  h.rot('elbowR', keys([[0, -0.6], [0.42, -1.5], [0.62, -0.25], [1, -0.4]], k), 0, 0);
  h.rot('shoulderL', keys([[0, 0], [0.42, -1.45], [0.7, -0.3], [1, 0.1]], k), 0, keys([[0, 0.1], [0.42, 0.25], [1, 0.2]], k));
  // The pointing arm pulls in as the throwing shoulder comes through.
  h.rot('elbowL', -0.3 - 0.85 * sstep(0.39, 0.66, k) * (1 - sstep(0.72, 1, k)), 0, 0);
}

// Diving stop / catch. side = +1 to the figure's left (+X), -1 to the right.
export function poseDive(h, k, side) {
  const roll = side * 1.55 * keys([[0, 0], [0.32, 1], [0.62, 1], [1, 0]], k);
  h.bones.hips.position.y = h.hipsRest.y * keys([[0, 1], [0.15, 0.95], [0.38, 0.28], [0.65, 0.28], [1, 1]], k);
  h.rot('hips', 0, 0, -roll);
  h.rot('spine', 0.1, 0, -side * 0.15);
  const reach = keys([[0, 0], [0.25, 1], [0.7, 1], [1, 0]], k);
  h.rot('shoulderL', -0.3 * reach, 0, side > 0 ? 2.7 * reach : 0.8 * reach);
  h.rot('shoulderR', -0.3 * reach, 0, side < 0 ? -2.7 * reach : -0.8 * reach);
  // Flex the supporting elbow on landing, then push the chest up.
  const cushion = sstep(0.28, 0.43, k) * (1 - sstep(0.61, 0.88, k));
  h.rot('elbowL', -0.15 - (side > 0 ? 0.82 : 0.32) * cushion, 0, 0);
  h.rot('elbowR', -0.15 - (side < 0 ? 0.82 : 0.32) * cushion, 0, 0);
  // The lower leg (on the side he lands on) comes forward, beside the trunk
  // rather than under it, so he lies on the turf instead of propped up on it.
  h.rot('hipL', (side > 0 ? -0.75 : -0.1) * reach, 0, side > 0 ? 0.1 : 0.35 * reach);
  h.rot('hipR', (side < 0 ? -0.75 : -0.1) * reach, 0, side < 0 ? -0.1 : -0.35 * reach);
  const tuck = 0.3 * sstep(0.12, 0.35, k) * (1 - sstep(0.58, 0.9, k));
  h.rot('kneeL', 0.5 * reach + (side < 0 ? tuck : 0), 0, 0);
  h.rot('kneeR', 0.5 * reach + (side > 0 ? tuck : 0), 0, 0);
}

// Bend down to pick the ball up. k: 0..1 (bottom at 0.5).
export function posePickup(h, k) {
  const b = sstep(0, 0.46, k) * (1 - sstep(0.54, 1, k));
  h.bones.hips.position.y = h.hipsRest.y - 0.3 * b;
  h.rot('spine', 0.75 * b, 0, 0);
  h.rot('chest', 0.35 * b, 0, 0);
  h.rot('neck', -0.3 * b, 0, 0);
  h.rot('hipL', -0.9 * b, 0, 0.12);
  h.rot('kneeL', 1.3 * b, 0, 0);
  h.rot('ankleL', -0.4 * b, 0, 0);
  h.rot('hipR', -0.3 * b, 0, -0.12);
  h.rot('kneeR', 1.1 * b, 0, 0);
  h.rot('ankleR', -0.6 * b, 0, 0);
  h.rot('shoulderL', -0.4 * b, 0, 0.2);
  h.rot('shoulderR', -1.1 * b, 0, -0.1);
  h.rot('elbowR', -0.1, 0, 0);
}

export function poseCelebrate(h, t, k = 1) {
  const j = Math.max(0, Math.sin(t * 8.5));
  h.bones.hips.position.y = h.hipsRest.y + 0.12 * j * k - 0.05 * k;
  h.rot('kneeL', 0.35 * (1 - j) * k, 0, 0);
  h.rot('kneeR', 0.35 * (1 - j) * k, 0, 0);
  h.rot('hipL', -0.15 * (1 - j) * k, 0, 0.05);
  h.rot('hipR', -0.15 * (1 - j) * k, 0, -0.05);
  h.rot('shoulderL', -2.75 * k, 0, (0.45 + 0.15 * Math.sin(t * 11)) * k);
  h.rot('shoulderR', -2.75 * k, 0, -(0.45 + 0.15 * Math.sin(t * 11 + 1)) * k);
  h.rot('elbowL', -0.3 * k, 0, 0);
  h.rot('elbowR', -0.3 * k, 0, 0);
  h.rot('spine', -0.1 * k, 0, 0);
  h.rot('head', -0.25 * k, 0, 0);
}

// Hands-up appeal / signal pose blending in.
export function poseHandsTogether(h, k) {
  h.rot('shoulderL', -1.2 * k, 0, -0.25 * k);
  h.rot('shoulderR', -1.2 * k, 0, 0.25 * k);
  h.rot('elbowL', -0.9 * k, 0, 0);
  h.rot('elbowR', -0.9 * k, 0, 0);
}

// From quaternion a toward b, w of the way, going on round the side it set out on: S remembers it (sameSide() as the
// blend begins). A plain slerp takes the shorter way anew each time: between two poses that both move it changes
// sides once they pass half a turn apart, and what it turns whips round in a frame.
export const sameSide = (S = {}) => { S.x = S.y = S.z = 0; S.w = 1; return S; };
export function slerpOn(out, a, b, w, S) {
  // (b seen from a; its sign says which way round)
  const x = a.w * b.x - a.x * b.w - a.y * b.z + a.z * b.y, y = a.w * b.y - a.y * b.w - a.z * b.x + a.x * b.z;
  const z = a.w * b.z - a.z * b.w - a.x * b.y + a.y * b.x, c0 = a.w * b.w + a.x * b.x + a.y * b.y + a.z * b.z;
  const g = x * S.x + y * S.y + z * S.z + c0 * S.w < 0 ? -1 : 1, c = S.w = c0 * g;
  S.x = x * g; S.y = y * g; S.z = z * g;
  let u = 1 - w, v = w;
  if (c < 0.9995 && c > -0.9995) { const th = Math.acos(c), s = Math.sin(th); u = Math.sin(u * th) / s; v = Math.sin(v * th) / s; }
  v *= g;
  return out.set(a.x * u + b.x * v, a.y * u + b.y * v, a.z * u + b.z * v, a.w * u + b.w * v).normalize();
}
