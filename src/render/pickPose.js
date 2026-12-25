// How a fielder picks a ball up on the run, posed: src/game/pickup.js has when his hand is on it, where, and how he runs on;
// here is the body that does it, from the strides before until his arm goes back to throw (FielderActor.pose, actors.js):
//   - the strides before it are timed so that his right foot (or the left, if that is nearer) comes down beside the ball;
//   - he goes down over that foot, pelvis, back and the shoulder of that arm, as far as his hand needs, his eyes on the ball;
//   - his hand is on the ball as it gets there, fingers down, and takes it on up to his chest, the other one coming to it;
//   - he is up again over the next step or two. Chasing it, that foot stays where it is and he goes round on it.
// Every foot that is down stays where it came down.
import * as THREE from 'three';
import { keys, sstep, clamp, nm, SIDES, angDiff } from './anim.js';
import { strideOf } from './gait.js';

const TAU = Math.PI * 2;
export const BEFORE = 0.6;            // s before his hand is on it that he starts to get down
const ON = -0.09;                     // that foot comes down (s from the hand on it)
// By s from the hand on the ball: how far down he is (1: with his hand on the turf); the same as he goes round with it.
const DOWN = [[-0.58, 0], [-0.38, 0.2], [-0.18, 0.7], [-0.04, 1], [0.04, 1], [0.17, 0.76], [0.32, 0.42], [0.52, 0.17], [0.8, 0.07]];
const ROUND = [[-0.58, 0], [-0.38, 0.14], [-0.18, 0.6], [-0.03, 1], [0.07, 1], [0.22, 0.8], [0.42, 0.46], [0.62, 0.2], [0.85, 0.07]];
const HIPS = 0.36, PELVIS = 0.62, SPINE = 0.62, CHEST = 0.42, TWIST = 0.42;      // m, rad: all the way down
const STEP = 0.36;                    // s from one foot down to the next as he comes up
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _w = new THREE.Vector3(), _t = new THREE.Vector3(), _f = new THREE.Vector3(), _k = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _r = { x: 0, z: 0 };

const foot = () => ({ p: new THREE.Vector3(), q: new THREE.Quaternion(), at: new THREE.Vector3(), yaw: 0.5, w: 0.5, was: new THREE.Vector3(), step: false });
export const pickState = () => ({ on: false, lead: 'R', L: foot(), R: foot(), x: 0.5, y: 0.5, z: 0.5, u: 0.5, gx: 0.5, gz: 0.5, placed: false, lock: null });

// t: the pose's time; s: the fielder as the game has him. True: posed (the root applied too).
export function posePick(a, dt, t, s) {
  const act = s.action && s.action.type === 'pickup' ? s.action : null, P = a._pk || (a._pk = pickState());
  if (!act && !(s.meet >= 0 && s.meet < BEFORE)) { P.on = false; return false; }
  const h = a.h, sc = h.root.scale.y, u = act ? t - act.t0 - act.lag : -s.meet, round = act ? act.how === 'turn' : s.chasing, still = act && act.how === 'stand';
  if (!P.on) begin(a, P, u);
  if (act) { P.x = act.at.x; P.y = act.at.y; P.z = act.at.z; } else { P.x = s.mx; P.y = s.my; P.z = s.mz; }
  strides(a, P, dt, u, round);
  a.onFeet(t);
  a.poseKey = 'move';
  const down = keys(round ? ROUND : DOWN, u) * (1 - 0.75 * clamp((P.y - 0.2) / 0.8, 0, 1));       // (one at his knee or his waist: he goes down only so far)
  // where the foot by the ball goes: beside it, turned out as he pulls up over it
  const F = P[P.lead], O = P[P.lead === 'R' ? 'L' : 'R'], run = act ? Math.atan2(act.run.x, act.run.z) : a.heading, sx = Math.sin(run), cz = Math.cos(run);
  const off = round ? 0.6 : 0.12;
  if (u < ON || !P.placed) {
    const side = P.lead === 'R' ? -1 : 1, lat = clamp((P.x - a.pos.x) * cz - (P.z - a.pos.z) * sx + (P.lead === 'R' ? 0.13 : 0.2), -0.24, 0.24), along = (P.x - a.pos.x) * sx + (P.z - a.pos.z) * cz + (round ? 0.38 : -0.1);
    F.at.set(a.pos.x + sx * along + cz * lat, h.ankleHeight * sc, a.pos.z + cz * along - sx * lat);
    F.yaw = run + (round ? side * 0.9 : side * 0.35);
    if (u >= ON) P.placed = true;
  }
  const w = still ? 0 : sstep(-0.3, ON, u) * (1 - sstep(off, off + 0.16, u));
  if (w > 0 && F.w === 0) F.step = true;
  F.w = w; O.w = 0;
  legs(a, P, down);
  // over it: his back, and that shoulder down toward it
  const x = clamp(((P.x - a.pos.x) * Math.cos(a.heading) - (P.z - a.pos.z) * Math.sin(a.heading)), -0.5, 0.5) * sstep(-0.3, -0.05, u) * (1 - sstep(0.05, 0.3, u));
  h.addRot('spine', SPINE * down, TWIST * 0.4 * down, -0.5 * x); h.addRot('chest', CHEST * down, TWIST * 0.6 * down, -0.3 * x);
  h.addRot('neck', -0.62 * down, -0.2 * down, 0); h.addRot('head', -0.4 * down, 0, 0);
  h.update();
  hands(a, P, u, act, down, sx, cz);
  return true;
}

function begin(a, P, u) {
  P.on = true; P.placed = false; P.L.w = P.R.w = 0; P.L.step = P.R.step = false;
  // the foot that will be nearer to coming down as he gets there
  const st = stride(a), ahead = TAU * a.speed * Math.max(0, ON - u) / st, off = (to) => Math.abs(angDiff(a.phase + ahead, to));
  P.lead = off(Math.PI) <= off(0) + 0.9 ? 'R' : 'L';      // (0: the left foot down, half a turn on: the right one)
}
const stride = (a) => { const sc = a.h.root.scale.y; return strideOf(a.speed / sc) * sc; };

// His stride timed: that foot down at ON; after it the next one a step later, quicker than he would run at that pace.
function strides(a, P, dt, u, round) {
  if (a.speed < 0.3) return;
  const to = P.lead === 'R' ? Math.PI : 0;
  if (u < ON) {
    const left = Math.max(dt, ON - u), e = angDiff(a.phase + TAU * a.speed * left / stride(a), to);
    a.phase += clamp(e * dt / left, -5 * dt, 5 * dt);
  } else if (!round) a.phase += Math.max(0, Math.PI / STEP - TAU * a.speed / stride(a)) * dt * (1 - sstep(STEP * 1.6, STEP * 2.2, u - ON));
  a.phase = (a.phase + TAU) % TAU;
}

// His hips down and his pelvis over, his feet where the stride has them, or where they came down.
function legs(a, P, down) {
  const h = a.h, sc = h.root.scale.y, hips = h.bones.hips, floor = h.ankleHeight * sc;
  h.update();
  for (const sd of SIDES) { const F = P[sd]; h.worldPos(nm('ankle', sd), F.p); h.bones[nm('ankle', sd)].getWorldQuaternion(F.q); }
  hips.position.y -= HIPS * down;
  _q.setFromAxisAngle(_a.set(Math.cos(a.heading), 0, -Math.sin(a.heading)), PELVIS * down);
  hips.getWorldQuaternion(_q2); h.setWorldQuat('hips', _q2.premultiply(_q));
  h.update();
  for (const sd of SIDES) {
    const F = P[sd], an = nm('ankle', sd), w = F.w;
    if (F.step && w > 0 && F.was.y === -1) F.was.copy(F.p);
    _t.copy(F.p); _q.copy(F.q);
    const room = _t.y - floor;
    if (room > 0.03) _t.y -= Math.min(room - 0.03, HIPS * sc * down * 0.8 * sstep(0.03, 0.25, room));      // (a foot in the air goes down with him)
    if (w > 0) { _t.lerp(F.at, w); _q.slerp(_q2.setFromAxisAngle(_up, F.yaw), w); }
    h.nudgeLeg(sd, _t, _f.set(Math.sin(a.heading), 0.15, Math.cos(a.heading)), 0.6 * Math.max(down, w));
    h.setWorldQuat(an, _q);
  }
  h.update();
}

// The hand on the ball, fingers down, its palm to where the ball comes from; then both of them with it at his chest.
function hands(a, P, u, act, down, sx, cz) {
  const h = a.h, on = sstep(-0.26, -0.05, u) * (1 - sstep(0.03, 0.17, u)), up = sstep(0.06, 0.26, u) * (act ? 1 : 0);
  if (up > 0.001) {
    h.worldPos('chest', _c); a.forward(_f); _c.addScaledVector(_f, 0.33); _c.y -= 0.02;
    for (const sd of SIDES) {
      const k = sd === 'L' ? 1 : -1;
      h.worldPos(nm('hand', sd), _w);
      _b.set(_c.x + k * 0.05 * _f.z, _c.y, _c.z - k * 0.05 * _f.x);
      h.nudgeArm(sd, _w.lerp(_b, up * (sd === 'L' ? 0.95 : 1)), _k.set(k * _f.z - 0.3 * _f.x, -0.9, -k * _f.x - 0.3 * _f.z), up);
    }
    h.update();
  }
  if (on > 0.001) {
    _a.set(0.3 * sx, -0.954, 0.3 * cz); _n.set(0.954 * sx, 0.3, 0.954 * cz);
    h.ballPoint(_a, _n, _b);
    _b.set(P.x - _b.x, P.y - _b.y, P.z - _b.z);
    h.worldPos('handR', _w);
    h.nudgeArm('R', _w.lerp(_b, on), _k.set(-sx - 0.6 * cz, 0.2, -cz + 0.6 * sx), 0.5 * on);
    h.handTurn('R', _a, _n, _q);
    h.bones.handR.getWorldQuaternion(_q2);
    a.setHand('R', _q2.slerp(_q, on));
    h.update();
  }
}
