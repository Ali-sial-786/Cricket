// How a fielder goes full length for a ball, posed. src/game/diving.js has where his hips go, when his hand is to be there and when he is up again; here is
// the body that does it (FielderActor.pose, actors.js):
//   - off one foot, which stays on its print until that leg has pushed him off;
//   - stretched out as the ball gets there, the lower hand exactly on it (both of them, if it is near enough), his legs behind him;
//   - down on that side, the other hand to the turf, and sliding; a ball he has caught he holds up for all to see;
//   - over his hands and a knee up again, the ball to his chest and into his right hand, and round to where it is to go.
import * as THREE from 'three';
import { sstep, clamp, mix, nm, angDiff, keys } from './anim.js';
import { FREE, STAND } from './gait.js';
import { foot, print, stood, spot as _p } from './footfall.js';
import { DIVE, handsAt } from '../game/diving.js';

const { sin, cos, abs, min, max, sqrt, PI } = Math, LEFT = ['L', 'R'], LIE = 0.012;
// Getting up (0: lying, 1: on his feet): his back's pitch, his spine; his legs, the one that comes under him first and the other; how far his toes are pointed.
const UP = {
  pitch: [[0, 1.54], [0.3, 1.3], [0.6, 0.78], [1, 0.1]], spine: [[0, -0.2], [0.3, -0.05], [0.6, 0.32], [1, 0.06]],
  hip1: [[0, -0.13], [0.32, -1.3], [0.62, -1.7], [1, -0.08]], knee1: [[0, 0.2], [0.32, 1.8], [0.62, 1.9], [1, 0.12]],
  hip2: [[0, -0.09], [0.32, -0.3], [0.62, -1.3], [1, 0.0]], knee2: [[0, 0.22], [0.32, 0.95], [0.62, 1.7], [1, 0.1]],
  ankle: [[0, 0.95], [0.35, 0.3], [0.62, -0.35], [1, 0]],
};
const BODY = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR', 'hipL', 'hipR'];
let BODY_AT = null;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _w = new THREE.Vector3(), _s = new THREE.Vector3(), _t = new THREE.Vector3();
const _at = new THREE.Vector3(), _f = new THREE.Vector3(), _m = new THREE.Vector3(), _o = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _r = new THREE.Quaternion(), UPV = new THREE.Vector3(0, 1, 0), XA = new THREE.Vector3(1, 0, 0);

// yd: the way he goes; ph: which way he faced, from that, as he went; turn: ... and faces now (never jumping round); near, far: his lower hand, the other one;
// two: both go for it; push: the foot he goes off, on its print F until `free`; snap: how he was; grip: how far his fingers are round it; had: where the ball
// was when his hand was there.
export const diveState = () => ({ act: null, t: 0.5, yd: 0.5, ph: 0.5, turn: 0.5, near: 'L', far: 'R', two: false, push: 0, F: foot(), free: 1e-9, snap: null, was: false, grip: 1e-9, swap: 1e-9, k: 0.5, on: 0.5, g: 0.5, w: 0.5, landed: 0.5, sc: 0.5, dt: 0.5, at: new THREE.Vector3(), dir: new THREE.Vector3() });

// t: the pose's time; s: the fielder as the game has him; fdt: this frame's. False: he is not at it (or what his feet are to do: Actor.feet). The root is placed too.
export function poseDiving(a, dt, t, s, fdt) {
  const A = s.action, h = a.h;
  if (!A || !(A.lead > 0) || t < A.t0 - 1e-3 || t >= A.t0 + A.lead + A.fall + A.till + A.rise) { const D = a._dv; if (D && D.act) { D.act = null; if (D.grip > 0 && !a.keeper) h.setGrip(A && A.held ? 1 : 0); } return false; }
  const D = a._dv || (a._dv = diveState());
  if (D.act !== A || t < D.t - 0.02) begin(a, D, A);
  D.t = t; a.offNow(fdt, false, 0, 0); a.apply(a.off ? a.off.x : 0, a.off ? a.off.z : 0);
  a.poseKey = a._key = 'dive';
  const sc = h.root.scale.y, side = A.side, u = t - A.t0, T = A.lead, k = clamp(u / T, 0, 1), on = u - T, g = clamp((on - A.fall - A.till) / A.rise, 0, 1), landed = sstep(0, A.fall + 0.08, on);
  D.turn += angDiff(D.yd + D.turn, a.heading);
  // ---- his trunk: from how he stood to full length along the way he goes, on that side of him; lying, more on his front; up again
  const el = Math.atan2(A.target.y - A.hips, handsAt(A.target.y)), pitch = clamp(PI / 2 - 0.85 * el, 0.6, 1.62), roll = -side * clamp(abs(D.ph), 0.5, 1.25), lies = -side * 0.42;
  let th, ph, yaw = D.yd;
  if (g > 0) { th = keys(UP.pitch, g); ph = lies * (1 - sstep(0, 0.28, g)); yaw += D.turn * sstep(0.35, 0.97, g); }
  else { th = mix(pitch * sstep(0, 1, k), UP.pitch[0][1], landed); ph = mix(D.ph + (roll - D.ph) * sstep(0.1, 1, k), lies, sstep(0, A.fall + 0.22, on)); }
  h.reset();
  const hips = h.bones.hips, r = h.root;
  _q.setFromAxisAngle(UPV, yaw).multiply(_q2.setFromAxisAngle(XA, th)).multiply(_q2.setFromAxisAngle(UPV, ph));
  hips.quaternion.setFromAxisAngle(UPV, -r.rotation.y).multiply(_q);
  // (the middle of his pelvis where the game has his hips)
  const fl = max(DIVE.flat, DIVE.hips + A.vy * u - 4.905 * u * u);
  hips.position.set(0, fl - hips.parent.position.y, 0);
  const flat = sstep(0.35, 1, k) * (1 - g), bend = g > 0 ? keys(UP.spine, g) : mix(0.12 * (1 - k) - 0.12 * k, UP.spine[0][1], landed);
  h.rot('spine', bend, 0, side * 0.12 * flat); h.rot('chest', -0.1 * flat, 0, side * 0.08 * flat);
  h.rot('neck', -0.5 * flat, 0, 0); h.rot('head', -0.4 * flat, 0, 0);
  // ---- his legs: the one he goes off straightens and trails; the other knee comes up, and goes back to it; lying together; one after the other under him
  const n1 = D.far, n2 = D.near;
  if (g > 0) { leg(h, n1, keys(UP.hip1, g), keys(UP.knee1, g), 0.09, keys(UP.ankle, g)); leg(h, n2, keys(UP.hip2, g), keys(UP.knee2, g), 0.09, keys(UP.ankle, g)); }
  else {
    const P = LEFT[D.push], O = LEFT[1 - D.push], up = sin(PI * min(1, k * 1.15)), at = (n) => (n === n1 ? 0 : 1);
    const hp = at(P) ? UP.hip2[0][1] : UP.hip1[0][1], kp = at(P) ? UP.knee2[0][1] : UP.knee1[0][1], ho = at(O) ? UP.hip2[0][1] : UP.hip1[0][1], ko = at(O) ? UP.knee2[0][1] : UP.knee1[0][1];
    leg(h, P, mix(0.05 * k, hp, landed), mix(0.12 + 0.12 * k, kp, landed), 0.07 + 0.05 * k * (1 - landed), 0.95 * k);
    leg(h, O, mix(-0.75 * up - 0.16 * k, ho, landed), mix(1.0 * up + 0.42 * k, ko, landed), 0.09 + 0.06 * k * (1 - landed), 0.6 * k + 0.35 * landed);
  }
  // (out of how he was)
  const w = sstep(0, 0.6, k);
  if (w < 1 && D.was) h.blendFrom(D.snap, w);
  h.update();
  // ---- how high: thrown up or down as he goes; down, his trunk is on the turf; getting up, what is lowest of him
  if (!BODY_AT) BODY_AT = BODY.map((b) => h.boneList.indexOf(h.bones[b]));
  if (on > 0 || k > 0.6) {
    const low = h.lowest(BODY_AT) - LIE, down = sstep(A.fall - 0.02, A.fall + 0.1, on);
    let by = low < 0 ? low : low * down;
    if (g > 0) by = mix(by, h.lowest(), sstep(0, 0.16, g));
    if (abs(by) > 1e-4) { hips.position.y -= by / sc; h.update(); }
  }
  // ---- the foot he goes off: on its print until his leg is out
  if (D.free < 1) {
    const F = D.F, n = D.push;
    stood(h, F, n, sc, 0, D.yd, D.yd);
    const hip = h.worldPos(n ? 'hipR' : 'hipL', _a), L = 0.97 * sc * (h.bones.kneeL.position.length() + h.bones.ankleL.position.length()), d = sqrt((_p.x - hip.x) ** 2 + (_p.y - hip.y) ** 2 + (_p.z - hip.z) ** 2);
    if (D.free > 0 || d > L || k > 0.62) D.free = min(1, D.free + dt / 0.1);
    const f = 1 - sstep(0, 1, D.free), S = LEFT[n];
    if (f > 0.001) {
      h.worldPos(nm('ankle', S), _b); _a.set(_p.x, _p.y, _p.z).lerp(_b, 1 - f);
      h.bones[nm('ankle', S)].getWorldQuaternion(_q2);
      h.nudgeLeg(S, _a, _n.set(sin(_p.yaw), 0.1, cos(_p.yaw)), 0.6 * f);
      _q.setFromAxisAngle(UPV, _p.yaw).multiply(_r.setFromAxisAngle(XA, _p.pitch)); _q2.slerp(_q, f); h.setWorldQuat(nm('ankle', S), _q2);
      h.update();
    }
  }
  if (g < 0.5) { h.clearFoot('L'); h.clearFoot('R'); h.update(); }
  D.k = k; D.on = on; D.g = g; D.w = w; D.landed = landed; D.sc = sc; D.dt = dt;
  arms(a, D, A);
  return g > 0.62 ? STAND : FREE;
}

function leg(h, S, hip, knee, out, ankle) { h.rot(nm('hip', S), hip, 0, S === 'L' ? out : -out); h.rot(nm('knee', S), knee, 0, 0); h.rot(nm('ankle', S), ankle, 0, 0); }

function begin(a, D, A) {
  const h = a.h, G = a.G, sc = h.root.scale.y, was = (a._sameShown ? a._raw : a._shown) || a._raw;
  D.act = A; D.yd = Math.atan2(A.dir.x, A.dir.z); D.ph = D.turn = angDiff(D.yd, a.heading); D.near = A.side > 0 ? 'L' : 'R'; D.far = A.side > 0 ? 'R' : 'L';
  D.two = A.stretch < 1.5; D.grip = 0; D.swap = 0; D.free = 0;
  D.was = !!was; if (was) { D.snap ||= { q: [], hipsP: new THREE.Vector3() }; for (let i = 0; i < h.boneList.length; i++) (D.snap.q[i] ||= new THREE.Quaternion()).copy(was.q[i]); D.snap.hipsP.copy(was.hipsP); }
  // (running, the foot that is down; standing, the one on that side: a step's push the way he goes)
  const L = G.feet[0], R = G.feet[1];
  D.push = a.speed > 1.2 && L.on !== R.on ? (L.on ? 0 : 1) : a.speed > 1.2 ? (L.qy < R.qy ? 0 : 1) : A.side > 0 ? 0 : 1;
  const F = G.feet[D.push]; print(D.F, F.qx, F.qz, F.qw, sc, 0);
  if (F.qy > (h.ankleHeight + 0.12) * sc || abs(F.qx - a.pos.x) + abs(F.qz - a.pos.z) > 1.4) D.free = 1;
}

// ---- his hands
// From a hand's wrist to the ball in it, that hand turned so (fingers along f, palm to n).
function inIt(a, S, f, n, out) {
  const h = a.h;
  if (a.keeper) return h.handPoint(f, n, 0.1, 0.035, 0, out);
  h.ballPoint(f, n, out);
  if (S === 'L') { _t.crossVectors(f, n); out.addScaledVector(_t, -2 * out.dot(_t)); }
  return out;
}
// That hand put there by w (of how it is): the ball it is to have at `at`, or (at the turf) its palm on it.
function put(a, S, at, f, n, w, pole, turf = false) {
  const h = a.h;
  if (w <= 0.001) return;
  n.addScaledVector(f, -n.dot(f)); if (n.lengthSq() < 1e-4) n.set(0, 1, 0).addScaledVector(f, -f.y); n.normalize();
  h.handTurn(S, f, n, _q);
  if (turf) h.handPoint(f, n, 0.075, 0.02, 0, _s); else inIt(a, S, f, n, _s);
  _s.negate().add(at);
  h.bones[nm('hand', S)].getWorldQuaternion(_q2); _q2.slerp(_q, w);
  h.worldPos(nm('hand', S), _w);
  h.nudgeArm(S, _w.lerp(_s, w), pole, 0.8 * w);
  a.setHand(S, _q2);
  h.update();
}
function arms(a, D, A) {
  const h = a.h, { k, on, g, w, landed, sc } = D, dx = A.dir.x, dz = A.dir.z, side = A.side, lx = dz * side, lz = -dx * side;       // (l: out to the side he goes down on)
  const held = A.held && on >= 0, caught = held && !A.stop, ground = A.target.y < 0.3, first = D.near === 'L' ? -1 : 1;
  D.grip = clamp(D.grip + (on > -0.02 && (held || on < 0.02) ? D.dt / 0.07 : -D.dt / 0.12), 0, 1);
  // ---- the lower hand, on the ball: where that is, or was to be, as he gets there; along with him; at his chest
  h.worldPos('chest', _c);
  const y = on > 0 ? mix(A.target.y, (ground ? 0.05 : 0.17) * sc, sstep(0, A.fall + 0.05, on)) : A.target.y;
  _at.set(A.target.x + (on > 0 ? a.pos.x - A.x1 : 0), y, A.target.z + (on > 0 ? a.pos.z - A.z1 : 0));
  const show = caught ? sstep(A.fall + 0.14, A.fall + 0.42, on) * (1 - sstep(0.05, 0.4, g)) : 0;
  if (show > 0) _at.lerp(_b.set(_c.x + dx * 0.5 * sc + lx * 0.12 * sc, 0.62 * sc, _c.z + dz * 0.5 * sc + lz * 0.12 * sc), show);
  // (its fingers along the way he reaches, the palm to where the ball comes from; lying, the back of it on the turf)
  _f.copy(_at).sub(h.worldPos(nm('shoulder', D.near), _b)).normalize(); if (ground) _f.set(mix(_f.x, dx, 0.6), -0.12, mix(_f.z, dz, 0.6));
  _f.y += 0.35 * show; _f.normalize();
  _m.set(A.from.x, A.from.y, A.from.z).lerp(_b.set(-lx, 0.8, -lz), on > 0 ? 0.7 * landed : 0);
  const chest = held ? sstep(0.12, 0.55, g) : 0;
  if (chest > 0) {
    // (to his chest: the fingers up in front of him)
    chestAxes(h);
    _at.lerp(_b.copy(_c).addScaledVector(_z, 0.31 * sc).addScaledVector(_y, -0.1 * sc), chest); _at.y = max(_at.y, 0.045 * sc);
    _f.lerp(_b.copy(_y).multiplyScalar(0.62).addScaledVector(_z, 0.45).addScaledVector(_x, 0.5 * first).normalize(), chest).normalize();
    _m.lerp(_b.copy(_z).multiplyScalar(-0.35).addScaledVector(_y, 0.45).addScaledVector(_x, 0.6 * first), chest);
  }
  D.at.copy(_at); D.dir.copy(_f);
  // (his elbow under it in the air; down, out to the side: not into the turf)
  put(a, D.near, _at, _f, _m, w * (held ? 1 : 1 - sstep(0.02, 0.3, g)), _o.set(lx, mix(mix(-0.4, 0.35, ground ? 1 : landed), -0.9, chest), lz));
  if (!a.keeper) h.setGrip(first * D.grip);
  // ---- the other one: with it to a ball that near; else out for balance, and down on the turf beside him; pushing him up from there; to the ball at his chest
  const with2 = D.two ? 1 - sstep(-0.02, 0.1, on) : 0, off = 1 - sstep(0.32, 0.6, g);
  if (with2 > 0) put(a, D.far, _at.copy(D.at).addScaledVector(_b.set(-lx, 0.2, -lz), 0.06 * sc), _f.copy(D.dir), _m.set(A.from.x, A.from.y, A.from.z), w * with2, _o.set(-lx, 0.3, -lz));
  const turf = sstep(-0.12, A.fall + 0.04, on) * off * (1 - with2);
  if (turf > 0) palmDown(a, D.far, -1, turf * w, dx, dz, lx, lz, sc);
  if (!held && g > 0) palmDown(a, D.near, 1, sstep(0.02, 0.24, g) * off, dx, dz, lx, lz, sc);
  const both = held ? sstep(0.45, 0.75, g) : 0;
  if (both > 0) {
    chestAxes(h);
    _f.copy(_y).multiplyScalar(0.6).addScaledVector(_z, 0.45).addScaledVector(_x, -0.5 * first).normalize(); _m.copy(_z).multiplyScalar(-0.45).addScaledVector(_y, 0.35).addScaledVector(_x, -0.6 * first);
    put(a, D.far, _at.copy(D.at).addScaledVector(_x, 0.03 * sc * first), _f, _m, both, _o.copy(_x).multiplyScalar(0.6 * first).setY(-0.8));
  }
  // (and over into his right hand, to throw it)
  D.swap = held && D.near === 'L' ? sstep(0.62, 0.86, g) : 0;
  if (!a.keeper && D.swap > 0) h.setGrip(D.swap < 0.5 ? -1 + 2 * D.swap : 2 * D.swap - 1);
}
// His chest's own axes, in the world: to his left, up, out in front of him.
function chestAxes(h) { h.bones.chest.getWorldQuaternion(_r); _x.set(1, 0, 0).applyQuaternion(_r); _y.set(0, 1, 0).applyQuaternion(_r); _z.set(0, 0, 1).applyQuaternion(_r); }
// A palm on the turf beside his shoulder (s: 1 on the side he went down on, -1 the other), by w.
function palmDown(a, S, s, w, dx, dz, lx, lz, sc) {
  if (w > 0) put(a, S, _at.set(a.pos.x + (dx * 0.42 + lx * 0.27 * s) * sc, 0.02 * sc, a.pos.z + (dz * 0.42 + lz * 0.27 * s) * sc), _f.set(dx, 0, dz), _m.set(0, -1, 0), w, _o.set(lx * 0.7 * s, 0.5, lz * 0.7 * s), true);
}
// Where the ball is in his hand meanwhile (world). False: he has none, or is not down for one.
export function divedBall(a, out) {
  const D = a._dv, A = D && D.act; if (!A || !A.held || D.t < A.t0 + A.lead) return false;
  const h = a.h;
  if (a.keeper) { a.handPos(out, D.near); return true; }
  h.gripBall(out, D.near);
  if (D.swap > 0) out.lerp(h.gripBall(_t, 'R'), D.swap);
  return true;
}
