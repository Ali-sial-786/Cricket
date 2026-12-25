// How a fielder has a ball on the ground and throws it, posed: src/game/pickup.js has when his hand is on it, where, and how he
// runs on; here is the body that does it, from the strides before it until he stands again (FielderActor.pose, actors.js):
//   - his strides on the way in are timed, so that a foot comes down beside the ball just before his hand is there: the right
//     one, or the left one if that is much nearer to doing it;
//   - he goes down over it, pelvis, back and shoulder, as far as his arm needs; his fingers close on the ball as it gets there;
//   - up again with it to his chest over the next steps, the other hand to it, turning side-on to where it is to go;
//   - his right foot down behind him, turned out; the left one out toward the stumps; and over that one he throws.
// A foot that is down stays where it came down; where and when each one does is worked out ahead (the landings, plan and aim).
import * as THREE from 'three';
import { sstep, clamp, mix, nm, angDiff } from './anim.js';
import { applyClip, clipInfo, clipsReady } from './clips.js';
import { strideOf, RUN_FROM, GOING, STAND, PUT } from './gait.js';
import { THROW } from '../game/throwing.js';
import { PICK } from '../game/pickup.js';

const TAU = Math.PI * 2, HEEL = 0.075, LEAD = THROW.windup, NEAR = PICK.near;
export const BEFORE = 1.2;            // s before his hand is on it that his strides begin to be timed for it
const ON = -0.06, FRONT = 0.15;       // s: a foot down beside the ball before his hand is on it; the front foot down before the ball leaves his hand
const DOWN = -0.52;                   // s: he starts to get down
const TOE_OFF = 0.52;                 // m his hip is past a foot as it leaves the turf, running
const OUT = [0.14, 0.62];             // s after the ball has gone that he straightens up out of the throw
const FOLLOW = 1.3;                   // how fast the follow-through is played
// How he is: the hip joints' height (m of the 1.8 m figure); his pelvis turned (rad, + to his left; from the way he goes), tilted forward, over
// to his right; the same three for his spine and for his chest, on top of it; his neck and head forward.
const LOW_R = [0.56, 0.30, 0.62, 0.10, 0.50, 0.10, 0.16, 0.34, 0.14, 0.12, -0.42, -0.30];      // his right foot forward, that hand on the ball
const LOW_L = [0.56, -0.22, 0.62, 0.06, 0.50, 0.26, 0.14, 0.34, 0.28, 0.12, -0.42, -0.30];     // his left foot forward
const LOW_2 = [0.52, 0.0, 0.60, 0.0, 0.48, 0.04, 0.03, 0.34, 0.04, 0.03, -0.42, -0.30];        // both hands, square to it
const TALL = [0.855, 0.0, 0.16, 0.0, 0.14, 0.0, 0.0, 0.10, 0.0, 0.0, -0.10, -0.05];
const NK = 12;
// Where the ball is as his hand closes on it (m of the 1.8 m figure): ahead of his hip joints, and to his right; and of the foot beside it.
const AT_R = { fwd: 0.42, right: 0.21, foot: [0.27, 0.15] }, AT_L = { fwd: 0.42, right: 0.10, foot: [0.24, 0.25] }, AT_2 = { fwd: 0.45, right: 0.0, foot: null };
const CHEST = { fwd: 0.31, up: -0.12, right: 0.05 };                      // ... and in both hands, from the chest joint
const BACK = 0.29, AHEAD = 0.42, SIDE_ON = 1.15;                          // m, rad: the feet of the throw, from where he stands; his pelvis turned away from the throw

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _w = new THREE.Vector3(), _f = new THREE.Vector3(), _k = new THREE.Vector3(), _j = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), UPV = new THREE.Vector3(0, 1, 0), XA = new THREE.Vector3(1, 0, 0), ZA = new THREE.Vector3(0, 0, 1);
const K = new Float64Array(NK), _p = { x: 0.5, y: 0.5, z: 0.5, yaw: 0.5, pitch: 0.5 }, _r = { x: 0.5, z: 0.5, v: 0.5 };
const { sin, cos, abs, min, max, sqrt } = Math;

// A foot: down on its print (the end of its heel, the way it points), or on its way (from t0 to t1) from where it left, as it was going then, to (tx, tz, tw).
const foot = () => ({ down: false, hx: 0.5, hz: 0.5, w: 0.5, since: 0.5, t0: 0.5, t1: 0.5, lift: 0.5, sx: 0.5, sy: 0.5, sz: 0.5, sw: 0.5, sp: 0.5, vx: 0.5, vy: 0.5, vz: 0.5, tx: 0.5, tz: 0.5, tw: 0.5, on: false, ex: 1e-9, ez: 1e-9, ew: 1e-9 });
export const pickState = () => ({ on: false, t: 0.5, pick: 0.5, lead: 1, lr: 0.5, sq: 0.5, from: 0.36, still: false, put: false, planned: false, x: 0.5, y: 0.5, z: 0.5, way: 0.5, ox: 0.5, oz: 0.5, tr: 0.5, slow: 5.5, to: 0.5, turn: 0.5, side: 0.5, far: 20.5,
  T: new Float64Array(8), m: 0, k: 0, w: 1e-9, wa: 1e-9, grip: 1e-9, got: false, rx: 0.5, rz: 0.5, has: false, feet: [foot(), foot()], snap: null, was: null, look: new THREE.Vector3(), eyes: false });

// t: the pose's time; s: the fielder as the game has him; fdt: this frame's. False: not his (or what his feet are to do: Actor.feet). The root is placed too.
export function posePick(a, dt, t, s, fdt) {
  const act = s.action, P = a._pk || (a._pk = pickState());
  const up = act && act.type === 'pickup' ? act : null, th = act && act.type === 'throw' ? act : null, ta = th ? t - th.t0 : -1;
  const coming = !act && s.meet >= 0 && s.meet < BEFORE;
  if (!clipsReady() || !(up || coming || (th && ta < LEAD + OUT[1]))) return drop(a, P);
  if (P.on && (t < P.t - 1e-4 || t > P.t + 0.3)) P.on = false;
  a.offNow(fdt, false, 0, 0);
  if (!P.on) begin(a, P, t, s, up, th);
  P.t = t;
  // where and when his hand is on it (a little nearer to what is known now, each frame), and which way he goes
  if (up || coming) {
    const pick = up ? up.t0 + up.lag : t + s.meet, x = up ? up.at.x : s.mx, y = up ? up.at.y : s.my, z = up ? up.at.z : s.mz, m = 5 * dt;
    if (P.w < 0.02 && pick - t > 0.3) { P.pick = pick; P.x = x; P.y = y; P.z = z; }
    else { P.pick += clamp(pick - P.pick, -2 * dt, 2 * dt); P.x += clamp(x - P.x, -m, m); P.y += clamp(y - P.y, -m, m); P.z += clamp(z - P.z, -m, m); }
    if (up) { P.way += clamp(angDiff(P.way, Math.atan2(up.run.x, up.run.z)), -6 * dt, 6 * dt); P.slow = up.slow; P.tr = up.t0 + up.dur + LEAD - P.pick; if (up.to) aim(a, P, up.to); } else if (a.speed > 0.7) P.way = a.heading;
  } else { if (P.has) P.tr = th.t0 + LEAD - P.pick; if (th.to) aim(a, P, th.to); }
  // (he has it, and is off with it: running it in, or to the stumps himself)
  if (up && t > up.t0 + up.dur + 0.05 && a.speed > 1.8 && a.G.go) return drop(a, P);
  const u = t - P.pick;
  if ((up || coming) && !P.planned && (P.w < 0.02 || (P.still && u < -0.1 && a.speed > 0.9))) stride(a, P, t);
  P.lr += clamp(P.lead - P.lr, -6 * dt, 6 * dt); P.sq += clamp((P.still ? 1 : 0) - P.sq, -6 * dt, 6 * dt);
  if (P.has || up) P.eyes = u > 0.1; else P.eyes = !!th;
  P.has = true;
  a.poseKey = 'feet';
  if (th && ta > LEAD + OUT[0]) return stands(a, P, dt, t, ta);
  return u < ON && !th ? goingIn(a, P, dt, t, u) : withIt(a, P, dt, t, u, ta);
}

function drop(a, P) {
  if (P.on) { P.on = false; a.G.len = 1.0001; a._key = '(dropped)'; }
  if (P.grip > 0) { P.grip = 0; a.h.setGrip(0); }
  return false;
}

// Where it is to go, from where he is: which way, how far; how he turns to it, and how far side-on he gets.
function aim(a, P, to) {
  const dx = to.x - a.pos.x, dz = to.z - a.pos.z;
  P.far = sqrt(dx * dx + dz * dz); P.to = Math.atan2(dx, dz);
  P.look.set(to.x, 1.1, to.z);
  let by = angDiff(P.way, P.to);
  if (by < -2.3 || (by < 0 && P.turn > 1)) by += TAU;                       // (nearly all the way round to his right: by his left)
  P.side = by < 0 ? mix(0.5, SIDE_ON, sstep(-1.7, -0.2, by)) : SIDE_ON; P.turn = by;
}

function begin(a, P, t, s, up, th) {
  const G = a.G, sc = a.h.root.scale.y, v = a.speed;
  P.on = true; P.planned = P.got = false; P.w = P.wa = 1e-9; P.from = 0.36; for (let n = 0; n < 2; n++) { const F = P.feet[n]; F.on = false; F.ex = F.ez = F.ew = 0; }
  P.grip = 0; P.has = !th; P.still = true; P.turn = 0.5; P.slow = 5.5; P.tr = 1.1;
  P.way = v > 0.5 ? Math.atan2(G.vx || sin(a.heading), G.vz || cos(a.heading)) : a.heading; P.to = a.heading; P.side = SIDE_ON; P.far = 20;
  if (th) { P.pick = t - 1; P.x = a.pos.x; P.y = 1; P.z = a.pos.z; return; }
  P.pick = up ? up.t0 + up.lag : t + s.meet; P.x = up ? up.at.x : s.mx; P.y = up ? up.at.y : s.my; P.z = up ? up.at.z : s.mz;
  stride(a, P, t); P.lr = P.lead; P.sq = P.still ? 1 : 0;
}
// Whether he goes to it or has it come to him, standing; and the foot that is nearer to coming down as he gets there (0: the left one is down, half a turn on: the right one).
function stride(a, P, t) {
  P.still = !a.G.go || a.speed < 0.5;
  const left = P.pick + ON - t, go = toGo(a, P, left);
  P.lead = P.still || off(a, Math.PI, go) <= off(a, 0, go) + 0.14 ? 1 : 0; P.from = min(0.36, left);
}
// How far his strides, as long as they are, are from bringing that foot down as he gets there.
const off = (a, to, go) => abs(Math.log((go + 0.3) / (needs(a, to, go) + 0.3)));
// How much further round (rad) his strides would be then, `left` s from now: over the ground he has yet to cover, at the pace that covers it.
function toGo(a, P, left) {
  const r = a.h.root.position, sc = a.h.root.scale.y, D = max(0.3 * a.speed * left, (P.x - r.x) * sin(P.way) + (P.z - r.z) * cos(P.way) - NEAR + a.speed * ON), v = D / max(0.02, left) / sc;
  return TAU * D / (strideOf(v, v > RUN_FROM ? 1 : 0) * sc * a.G.k);
}
// How far (rad) his stride is from that point of it, nearest to `go`.
function needs(a, to, go) {
  let n = to - a.phase; n -= TAU * Math.floor(n / TAU);
  while (n + TAU - go < go - n) n += TAU;
  return n;
}

// ---- the way in: his own strides, timed, a foot down beside the ball at the end of them; and down to it
function goingIn(a, P, dt, t, u) {
  const h = a.h, G = a.G, sc = h.root.scale.y, r = h.root.position, left = ON - u, W = P.still ? AT_2 : P.lead ? AT_R : AT_L, fx = sin(P.way), fz = cos(P.way);
  a.onFeet(t);
  if (!P.still) {
    const go = toGo(a, P, left);
    // (that one comes down too soon, or not in time, as he is still getting up speed: the other one)
    if (left > 0.1 && off(a, P.lead ? 0 : Math.PI, go) < off(a, P.lead ? Math.PI : 0, go) - 0.3) { P.lead ^= 1; P.from = min(0.36, left); }
    const n = needs(a, P.lead ? Math.PI : 0, go);
    G.len = clamp((go + 0.02) / (n + 0.02), 0.55, 1.3);
  }
  P.w += clamp(sstep(DOWN, ON, u) - P.w, -4 * dt, 6 * dt); P.wa += clamp(sstep(-0.34, ON, u) - P.wa, -6 * dt, 8 * dt);
  // (his hips are to be here from where he is, as his hand is on it)
  const vx = fx * a.speed, vz = fz * a.speed, m = 3 * dt, first = P.w <= 1e-6;
  let ox = P.x - fx * W.fwd * sc + fz * W.right * sc - (r.x - vx * u), oz = P.z - fz * W.fwd * sc - fx * W.right * sc - (r.z - vz * u);
  const o = sqrt(ox * ox + oz * oz); if (o > 0.55) { ox *= 0.55 / o; oz *= 0.55 / o; }
  P.ox = first ? ox : P.ox + clamp(ox - P.ox, -m, m); P.oz = first ? oz : P.oz + clamp(oz - P.oz, -m, m);
  P.snap = h.snapshot(P.snap || undefined);
  const S = P.snap; for (let i = 0; i < NK; i++) K[i] = low(P, i);
  trunk(h, r.x + P.ox, r.z + P.oz, P.way + K[1]);
  h.blendFrom(S, P.w);
  if (!AT_LEGS) AT_LEGS = LEGS.map((b) => h.boneList.indexOf(h.bones[b]));
  for (let i = 0; i < 6; i++) h.bones[LEGS[i]].quaternion.copy(S.q[AT_LEGS[i]]);
  h.update();
  // his feet where his stride has them, the last one going to its place by the ball
  for (let n = 0; n < 2; n++) {
    const F = G.feet[n], L = P.feet[n]; if (!P.still) {
      const keep = F.on && L.on;
      // (one that is down stays where it came down, and goes to its place by the ball from when it leaves the turf)
      if (n === P.lead) {
        if (keep) P.from = min(P.from, max(0.05, left));
        const A = n ? AT_R : AT_L, w = sstep(P.from, 0.02, left), x = P.x - fx * A.foot[0] * sc + fz * A.foot[1] * sc, z = P.z - fz * A.foot[0] * sc - fx * A.foot[1] * sc, yaw = P.way + (n ? -0.22 : 0.22);
        if (!keep) { L.ex = (x - F.px) * w; L.ez = (z - F.pz) * w; L.ew = angDiff(F.to, yaw) * w; F.py += (h.ankleHeight * sc - F.py) * w * w; }
        if (F.on) { L.tw = F.yaw + L.ew; L.tx = F.x + L.ex + sin(L.tw) * HEEL * sc; L.tz = F.z + L.ez + cos(L.tw) * HEEL * sc; } else { L.tx = x; L.tz = z; L.tw = yaw; }
      } else if (!F.on) { const k = Math.exp(-14 * dt); L.ex *= k; L.ez *= k; L.ew *= k; }
      L.on = F.on; F.px += L.ex; F.pz += L.ez; F.to += L.ew;
      // (his hips are lower: his foot comes through lower under them)
      if (!F.on) { const y = h.worldPos(n ? 'hipR' : 'hipL', _a).y - 0.38 * sc; if (F.py > y) F.py += (y - F.py) * sstep(0, 0.12, P.w); }
    }
    _f.set(sin(P.way), 0.1, cos(P.way));
    if (P.still) _b.set(F.qx, F.qy, F.qz); else _b.set(F.px, F.py, F.pz);
    h.nudgeLeg(n ? 'R' : 'L', _b, _f, 0.7 * P.w);
  }
  h.update();
  arms(a, P, u, dt, P.wa, 0, 0);
  P.put = !P.still;
  return GOING;
}
const LEGS = ['hipL', 'kneeL', 'ankleL', 'hipR', 'kneeR', 'ankleR'];
let AT_LEGS = null;                // (where those are in a figure's list of bones: the same for every one)
// How he is with his hand on it: the less far down the higher it is.
function low(P, i) {
  let l = LOW_L[i] + (LOW_R[i] - LOW_L[i]) * P.lr; l += (LOW_2[i] - l) * P.sq;
  return l + (TALL[i] - l) * 0.8 * clamp((P.y - 0.15) / 0.85, 0, 1);
}

// ---- from there on: with it, up, side-on, and the throw
function withIt(a, P, dt, t, u, ta) {
  const h = a.h, G = a.G, sc = h.root.scale.y, r = h.root;
  a.apply(a.off ? a.off.x : 0, a.off ? a.off.z : 0);
  if (!P.planned) plan(a, P, t, u);
  times(P, ta >= 0);
  const T = P.T, side = P.m > 0 ? T[P.m - 1] : 0.3, rise = clamp(0.36 * P.tr, 0.24, 0.42);
  const e = sstep(0.03, rise, u), k = sstep(0.05, side + 0.06, u), off = 1 - sstep(0.06, 0.6 * P.tr, u);
  // (his legs first, then his back)
  const eh = sstep(-0.03, 0.27, u);
  for (let i = 0; i < NK; i++) { const l = low(P, i); K[i] = l + (TALL[i] - l) * (i === 0 ? eh : e); }
  const lift = K[0] - low(P, 0);
  const yaw = P.way + K[1] + (P.turn - P.side) * k, load = sstep(side - 0.12, side + 0.1, u), dx = sin(P.to), dz = cos(P.to);
  K[0] -= 0.03 * load;                                                     // (his weight on his right leg, his knees giving)
  trunk(h, r.position.x + P.ox * off - dx * 0.07 * sc * load, r.position.z + P.oz * off - dz * 0.07 * sc * load, yaw);
  P.wa = min(1, P.wa + 8 * dt);
  arms(a, P, u, dt, P.wa, e, lift * sc);
  if (ta >= 0) throwing(a, P, ta);
  steps(a, P, t, u, ta);
  a.phase = P.lead ? Math.PI : 0;
  P.put = true;
  return PUT;
}

// The throw itself, over how he stands: the captured one, its arm back from his chest, his pelvis further side-on than its; from there his own legs.
function throwing(a, P, ta) {
  const h = a.h, C = clipInfo('throw'), rel = C.events.release, w = sstep(-0.02, 0.2, ta), easy = 1 - sstep(8, 34, P.far);
  const tc = ta < LEAD ? 0.06 + ta * (rel - 0.06) / LEAD : rel + (ta - LEAD) * FOLLOW;
  if (w < 1) P.was = h.snapshot(P.was || undefined);
  h.reset(); applyClip(h, 'throw', min(tc, rel + 0.13 - 0.07 * easy));
  // (its own way ahead is the way to the stumps, whichever way his figure faces yet)
  const hips = h.bones.hips, turn = angDiff(a.heading, P.to), extra = -(P.side - 0.45) * (1 - sstep(0.22, 0.45, ta)), c = cos(turn), s = sin(turn), x = hips.position.x, z = hips.position.z;
  hips.position.x = x * c + z * s; hips.position.z = z * c - x * s;
  hips.quaternion.premultiply(_q.setFromAxisAngle(UPV, turn + extra));
  h.addRot('spine', -0.22 * easy * sstep(0.3, LEAD, ta), -0.3 * extra, 0);
  if (w < 1) h.blendFrom(P.was, w);
}

// He has thrown it, and stands up out of it: his feet stay until he steps back into his stance with them.
function stands(a, P, dt, t, ta) {
  const h = a.h, G = a.G, w = sstep(OUT[0], OUT[1], ta - LEAD);
  a.onFeet(t);
  P.snap = h.snapshot(P.snap || undefined);
  throwing(a, P, ta);
  h.blendFrom(P.snap, 1 - w);
  h.update();
  P.grip = max(0, P.grip - dt / 0.08); h.setGrip(P.grip);
  P.put = true;
  if (ta - LEAD < 0.2 && !G.go) { steps(a, P, t, t - P.pick, ta); return PUT; }
  if (w >= 1) P.on = false;
  return G.go ? GOING : STAND;
}

// ---- the figure
// His trunk as K has it, his hip joints' middle over (x, z), his pelvis turned to yaw (world); the arms and legs hanging.
function trunk(h, x, z, yaw) {
  h.reset();
  _q.setFromAxisAngle(UPV, yaw).multiply(_q2.setFromAxisAngle(XA, K[2])).multiply(_q2.setFromAxisAngle(ZA, K[3]));
  const hips = h.bones.hips, hip = h.bones.hipL.position, r = h.root, sc = r.scale.y, c = cos(r.rotation.y), s = sin(r.rotation.y);
  _a.set(0, hip.y, hip.z).applyQuaternion(_q);
  const dx = (x - r.position.x) / sc - _a.x, dz = (z - r.position.z) / sc - _a.z;
  hips.position.set(dx * c - dz * s, K[0] - _a.y - hips.parent.position.y, dx * s + dz * c);
  hips.quaternion.setFromAxisAngle(UPV, -r.rotation.y).multiply(_q);
  h.rot('spine', K[4], K[5], K[6]); h.rot('chest', K[7], K[8], K[9]);
  h.rot('neck', K[10], 0, 0); h.rot('head', K[11], 0, 0);
}

// The ball from his right wrist, in that hand's own frame (m of the 1.8 m figure): in an open hand, and in his fingers.
let IN_OPEN = null, IN_GRIP = null;
function inHand(h, g, out) {
  if (!IN_GRIP) {
    const sc = h.root.scale.x; _a.set(0, 0, 1); _n.set(0, 1, 0); h.handTurn('R', _a, _n, _q); _q.invert();
    IN_GRIP = h.ballPoint(_a, _n, new THREE.Vector3()).divideScalar(sc).applyQuaternion(_q); IN_OPEN = h.handPoint(_a, _n, 0.06, 0, 0, new THREE.Vector3()).divideScalar(sc).applyQuaternion(_q);
  }
  return out.copy(IN_OPEN).lerp(IN_GRIP, g);
}

// His hands: the right one on the ball, fingers down, its palm to where it comes from; then with it up to his chest, the left one
// over it. w: how much of that (over what his arms were doing); e: how far up he has it.
function arms(a, P, u, dt, w, e, up) {
  if (w <= 0.001) return;
  const h = a.h, r = h.root.position, sc = h.root.scale.y, fx = sin(P.way), fz = cos(P.way);
  P.grip = clamp(P.grip + (u > -0.03 ? dt / 0.09 : -dt / 0.09), 0, a.keeper ? 0 : 1); h.setGrip(P.grip);
  // (the way his chest faces)
  h.update();
  h.bones.chest.getWorldQuaternion(_q3); _f.set(0, 0, 1).applyQuaternion(_q3); _f.y = 0; if (_f.lengthSq() < 0.05) _f.set(fx, 0, fz); _f.normalize();
  const cx = _f.x, cz = _f.z;
  h.worldPos('chest', _c);
  // where the ball is to be in his hand: on the turf, going along with him; at his chest; from one to the other out in front of him
  if (u >= 0 && !P.got) { P.got = true; P.rx = r.x - fx * a.speed * u; P.rz = r.z - fz * a.speed * u; }
  const gx = u < 0 ? fx * a.speed * u : r.x - P.rx, gz = u < 0 ? fz * a.speed * u : r.z - P.rz;
  const lift = u < 0 ? 0.1 * sstep(-0.04, -0.3, u) : up;
  _b.set(P.x + gx, P.y + (a.keeper ? 0.02 : 0) + lift, P.z + gz);
  _n.set(_c.x + cx * CHEST.fwd * sc - cz * CHEST.right * sc, _c.y + CHEST.up * sc, _c.z + cz * CHEST.fwd * sc + cx * CHEST.right * sc);
  const ey = e, eh = sstep(0, 1, e), out = 0.1 * sc * sin(Math.PI * e);
  _j.set(mix(_b.x, _n.x, eh) + cx * out, mix(_b.y, _n.y, ey), mix(_b.z, _n.z, eh) + cz * out);
  // the hand's turn: fingers down and the palm forward; then the fingers up in front of him and across, the palm to his left and in
  h.handTurn('R', _a.set(0.25 * fx, -0.968, 0.25 * fz), _w.set(0.968 * fx, 0.25, 0.968 * fz), _q);
  _a.set(0.62 * cx + 0.5 * cz, 0.6, 0.62 * cz - 0.5 * cx).normalize(); _w.set(0.62 * cz - 0.45 * cx, 0.5, -0.62 * cx - 0.45 * cz); _w.addScaledVector(_a, -_w.dot(_a)).normalize();
  h.handTurn('R', _a, _w, _q2);
  _q.slerp(_q2, e);
  h.bones.handR.getWorldQuaternion(_q2); _q2.slerp(_q, w);
  inHand(h, P.grip, _w).multiplyScalar(sc).applyQuaternion(_q);
  _n.copy(_j).sub(_w);                                                     // (his wrist, then)
  // (further than his arm goes: his body after it)
  const need = w * (1 - e);
  h.worldPos('shoulderR', _w);
  const L = 0.965 * sc * (h.bones.elbowR.position.length() + h.bones.handR.position.length()), d = _w.distanceTo(_n);
  if (d > L && need > 0.01) {
    const by = min(d - L, 0.3) * need / d, R = h.root, c = cos(R.rotation.y), s = sin(R.rotation.y), X = (_n.x - _w.x) * by / sc, Y = (_n.y - _w.y) * by / sc, Z = (_n.z - _w.z) * by / sc, p = h.bones.hips.position;
    p.x += X * c - Z * s; p.y += Y; p.z += X * s + Z * c;
    h.update();
  }
  h.worldPos('handR', _w);
  _k.set(-cz * mix(0.5, 0.75, e) - 0.55 * cx * (1 - e), mix(0.35, -0.75, e), cx * mix(0.5, 0.75, e) - 0.55 * cz * (1 - e));
  h.nudgeArm('R', _w.lerp(_n, w), _k, w);
  a.setHand('R', _q2);
  // the left one: hanging out in front of him, down to it as well if he is square to it; then over it at his chest
  const el = sstep(0.12, 0.85, e);
  _a.set(0.62 * cx - 0.5 * cz, 0.6, 0.62 * cz + 0.5 * cx).normalize(); _w.set(-0.62 * cz - 0.45 * cx, 0.35, 0.62 * cx - 0.45 * cz); _w.addScaledVector(_a, -_w.dot(_a)).normalize();
  h.handTurn('L', _a, _w, _q);
  h.handPoint(_a, _w, 0.085, 0.052, 0, _k); _n.copy(_j).sub(_k);
  const by = P.still ? 0.09 : 0.3, hi = P.still ? 0.1 : 0.34;
  _a.set(0.3 * fx - 0.12 * fz, -0.94, 0.3 * fz + 0.12 * fx).normalize(); _w.set(0.8 * fx - 0.5 * fz, 0.3, 0.8 * fz + 0.5 * fx); _w.addScaledVector(_a, -_w.dot(_a)).normalize();
  h.handTurn('L', _a, _w, _q2);
  _k.set(_b.x + fz * by * sc, _b.y + hi * sc, _b.z - fx * by * sc).lerp(_n, el);
  _q2.slerp(_q, el);
  h.bones.handL.getWorldQuaternion(_q); _q.slerp(_q2, w);
  h.worldPos('handL', _w);
  _n.set(cz * 0.8 - 0.3 * cx, mix(-0.1, -0.7, el), -cx * 0.8 - 0.3 * cz);
  h.nudgeArm('L', _w.lerp(_k, w), _n, w);
  a.setHand('L', _q);
  h.update();
}

// ---- his feet
// The landings: when (s from his hand on the ball) each comes down after the one beside it, left and right in turn, the last one the left foot out toward the stumps.
function times(P, going) {
  const T = P.T, m = P.m, gap = P.tr - FRONT - ON, last = clamp(0.33 * gap, 0.2, 0.36);
  if (m > 0 && P.k < m) { const from = P.k > 0 ? T[P.k - 1] : ON, each = (P.tr - FRONT - last - from) / max(1, m - P.k); for (let i = P.k; i < m; i++) if (T[i] === 0 || !going) T[i] = from + max(0.12, each) * (i - P.k + 1); }
  T[m] = P.tr - FRONT;
}
function plan(a, P, t, u) {
  const G = a.G, gap = P.tr - FRONT - ON, sc = a.h.root.scale.y;
  P.planned = true; P.T.fill(0); P.T[0] = ON; P.k = 1;
  if (P.still) { P.m = 2; P.lead = 0; } else P.m = P.lead ? (gap > 1.5 ? 5 : 3) : gap > 0.75 ? 4 : 2;
  for (let n = 0; n < 2; n++) {
    const F = P.feet[n], g = G.feet[n];
    if (P.still) print(F, g.qx, g.qz, g.qw, sc, u); else if (n === P.lead) print(F, F.tx, F.tz, F.tw, sc, u); else leave(F, g, u, u);
  }
}
const print = (F, x, z, w, sc, u) => { F.down = true; F.w = w; F.hx = x - sin(w) * HEEL * sc; F.hz = z - cos(w) * HEEL * sc; F.since = u; };
function leave(F, g, u, t1) { F.down = false; F.t0 = u; F.t1 = t1; F.sx = g.qx; F.sy = g.qy; F.sz = g.qz; F.sw = g.qw; F.sp = g.qp; F.vx = g.vx; F.vy = g.vy; F.vz = g.vz; }
// Which foot landing i is.
const which = (P, i) => (P.lead + i) & 1;

// Where he will be at u1 (s from his hand on the ball), as he eases up.
function then(a, P, u, u1, out) {
  const v = a.speed, T = max(0, min(u1 - u, v / P.slow)), s = v * T - 0.5 * P.slow * T * T, r = a.h.root.position;
  out.x = r.x + sin(P.way) * s; out.z = r.z + cos(P.way) * s; out.v = v - P.slow * T;
  return out;
}
// Where landing i is to be (into F's t..).
function place(a, P, u, i, F) {
  const sc = a.h.root.scale.y, n = which(P, i), sg = n ? -1 : 1;
  if (i >= P.m - 1) {
    then(a, P, u, P.tr, _r); const f = (i === P.m ? AHEAD : -BACK) * sc, l = sg * (i === P.m ? 0.03 : 0.05) * sc, dx = sin(P.to), dz = cos(P.to);
    F.tx = _r.x + dx * f + dz * l; F.tz = _r.z + dz * f - dx * l; F.tw = P.to + (i === P.m ? -0.12 : -(P.side + 0.1));
  } else {
    then(a, P, u, P.T[i], _r); const f = 0.34 * min(1, _r.v / 4) * sc, l = sg * 0.08 * sc, dx = sin(P.way), dz = cos(P.way);
    F.tx = _r.x + dx * f + dz * l; F.tz = _r.z + dz * f - dx * l; F.tw = P.way + clamp(P.turn, -1.2, 1.2) * 0.35;
  }
}

function steps(a, P, t, u, ta) {
  const h = a.h, G = a.G, sc = h.root.scale.y, T = P.T, thrown = ta >= 0;
  h.update();
  // down with the one that is due; off with the other one once that is down, or once he is well past it, running (into the last one: once he throws)
  for (let n = 0; n < 2; n++) { const F = P.feet[n]; if (!F.down && which(P, P.k) === n && u >= T[P.k] - 1e-6 && (P.k < P.m || thrown)) { place(a, P, u, P.k, F); print(F, F.tx, F.tz, F.tw, sc, u); P.k++; } }
  for (let n = 0; n < 2; n++) {
    const F = P.feet[n], i = P.k + (which(P, P.k) === n ? 0 : 1); if (!F.down) continue;
    if ((i < P.m || (i === P.m && thrown)) && ((i === P.k && u >= T[i - 1] + 0.02) || past(h, F, n, P.way) > TOE_OFF * sc || far(h, F, n, sc) > 0)) leave(F, G.feet[n], u, T[i]);
  }
  // (his hips no higher than a leg reaches down to a foot in front of him, down or about to be)
  let sink = 0;
  for (let n = 0; n < 2; n++) {
    const F = P.feet[n], w = F.down ? 1 : sstep(0.45, 0.97, (u - F.t0) / max(0.05, F.t1 - F.t0)); if (w <= 0) continue;
    if (!F.down) then(a, P, u, F.t1, _r);
    const hip = h.worldPos(n ? 'hipR' : 'hipL', _a), x = (F.down ? F.hx + sin(F.w) * HEEL * sc : F.tx - _r.x + h.root.position.x) - hip.x, z = (F.down ? F.hz + cos(F.w) * HEEL * sc : F.tz - _r.z + h.root.position.z) - hip.z, L = 0.975 * sc * (h.bones.kneeL.position.length() + h.bones.ankleL.position.length());
    if (x * sin(F.down && thrown ? P.to : P.way) + z * cos(F.down && thrown ? P.to : P.way) > 0) sink = max(sink, w * (hip.y - h.ankleHeight * sc - sqrt(max(0.1, L * L - x * x - z * z))));
  }
  if (sink > 0) { h.bones.hips.position.y -= min(0.3, sink) / sc; h.update(); }
  for (let n = 0; n < 2; n++) {
    const F = P.feet[n], g = G.feet[n];
    if (F.down) {
      // (his back foot turns on its toe as he throws)
      const piv = n === 1 && thrown ? sstep(0.3, 0.52, ta) : 0;
      stood(h, F, n, sc, piv, P.to, thrown ? P.to : P.way); g.on = true; g.yaw = _p.yaw; g.x = _p.x - sin(_p.yaw) * HEEL * sc; g.z = _p.z - cos(_p.yaw) * HEEL * sc;
    } else { const i = min(P.m, P.k + (which(P, P.k) === n ? 0 : 1)); F.t1 = max(T[i], F.t0 + 0.06); place(a, P, u, i, F); air(h, F, u, sc); g.on = false; }
    g.px = _p.x; g.py = _p.y; g.pz = _p.z; g.to = _p.yaw; g.pt = _p.pitch;
    const w = _p.yaw + 0.4 * angDiff(_p.yaw, a.heading);
    h.nudgeLeg(n ? 'R' : 'L', _b.set(g.px, g.py, g.pz), _f.set(sin(w), 0.1, cos(w)), 1);
  }
  h.update();
}
// How far (m) he is past that foot, going that way: his hip joint past its ankle.
function past(h, F, n, way) { const hip = h.worldPos(n ? 'hipR' : 'hipL', _a), sc = h.root.scale.y; return (hip.x - F.hx - sin(F.w) * HEEL * sc) * sin(way) + (hip.z - F.hz - cos(F.w) * HEEL * sc) * cos(way); }
// How far (m) that foot, flat on its print, is out of its leg's reach.
function far(h, F, n, sc) {
  const hip = h.worldPos(n ? 'hipR' : 'hipL', _a), x = F.hx + sin(F.w) * HEEL * sc - hip.x, z = F.hz + cos(F.w) * HEEL * sc - hip.z, y = h.ankleHeight * sc - hip.y;
  return sqrt(x * x + y * y + z * z) - 1.02 * sc * (h.bones.kneeL.position.length() + h.bones.ankleL.position.length());
}
// A foot on its print: flat, or up over its toe as he goes on over it, and as far as its leg needs. -> _p
function stood(h, F, n, sc, piv, to, way) {
  const A = h.ankleHeight, toe = h.toeLength, yaw = F.w + angDiff(F.w, to - 0.15) * piv, hip = h.worldPos(n ? 'hipR' : 'hipL', _a), L = 0.985 * sc * (h.bones.kneeL.position.length() + h.bones.ankleL.position.length());
  const tx = F.hx + sin(F.w) * (HEEL + toe) * sc, tz = F.hz + cos(F.w) * (HEEL + toe) * sc;
  let p = max(0.8 * piv, 0.95 * sstep(0.1, 0.62, past(h, F, n, way) / sc));
  for (let i = 0; i < 5; i++) {
    const c = cos(p), s = sin(p), b = (c * toe - s * A) * sc; _p.x = tx - sin(yaw) * b; _p.z = tz - cos(yaw) * b; _p.y = (c * A + s * toe) * sc;
    const over = sqrt((_p.x - hip.x) ** 2 + (_p.y - hip.y) ** 2 + (_p.z - hip.z) ** 2) - L;
    if (over <= 0 || p >= 1.15) break;
    p = min(1.15, p + over / (0.13 * sc));
  }
  _p.yaw = yaw; _p.pitch = p;
}
// A foot on its way, from where it left and as it was going then. -> _p
function air(h, F, u, sc) {
  const D = max(0.05, F.t1 - F.t0), q = clamp((u - F.t0) / D, 0, 1), q2 = q * q, q3 = q2 * q, h0 = 2 * q3 - 3 * q2 + 1, h1 = (q3 - 2 * q2 + q) * D, h2 = 1 - h0;
  const dx = F.tx - F.sx, dz = F.tz - F.sz, d = sqrt(dx * dx + dz * dz), v = sqrt(F.vx * F.vx + F.vz * F.vz), c = min(1, 2.4 * d / max(1e-3, v * D)), b = sin(Math.PI * q);
  _p.x = h0 * F.sx + h1 * F.vx * c + h2 * F.tx; _p.z = h0 * F.sz + h1 * F.vz * c + h2 * F.tz; _p.yaw = F.sw + angDiff(F.sw, F.tw) * h2;
  _p.pitch = h0 * F.sp + min(1.1, 1.2 * d) * 4 * q * (1 - q) * (1 - q) * 1.2 - 0.12 * sstep(0.6, 0.95, q) * (1 - sstep(0.95, 1, q));
  const s = sin(_p.pitch), under = (cos(_p.pitch) * h.ankleHeight + (s > 0 ? s * h.toeLength : -s * HEEL)) * sc;
  _p.y = max(under + 0.015 * sc * min(1, 4 * b), h0 * F.sy + h1 * F.vy * 0.5 + h2 * h.ankleHeight * sc + min(0.2, 0.12 * d) * sc * b);
}
