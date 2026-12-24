// How a batter running between the wickets is posed. render/runMotion.js (M) has where he is, how fast he
// goes, which way he faces and where the toe of his bat is; here is the body that does it, over the
// running clips:
//   - he leans into getting going and back against pulling up, his feet flat on the turf;
//   - near the line he gets down and forward and runs the bat in along the turf at the end of his arm;
//   - a turn is two planted feet: the left one down short of where he stops, the right one side on beyond
//     it, low between the two and stretched to the line; then off again from the right foot, up out of it
//     as he goes. The strides before it are timed so that the left foot comes down there.
// BatterActor.updateRunning (actors.js) calls it.
import * as THREE from 'three';
import { clipsReady, strideAt, settle } from './clips.js';
import { strideFor, keys, sstep, clamp, nm, SIDES, hyp } from './anim.js';
import { lookSteady, poseArms } from './gestures.js';
import { BatGeometry } from '../physics/bat.js';
import { CONFIG } from '../config.js';

const TAU = Math.PI * 2;
// His feet through a turn, by its clock (M.c, s from when he stands still): m along the way he ran in from where he
// stops (a), m to his front as he is side on (b); when each sets out for its spot, is down on it, leaves it, and is back
// in his stride; which way it points (share of the half turn). up: the same when he straightens up out of it instead.
const PLANT = {
  L: { a: -0.6, b: 0.02, from: -0.54, on: -0.38, off: 0.4, to: 0.6, up: [0.1, 0.45], yaw: [[-0.4, 0.2], [-0.12, 0.3], [0.1, 0.62], [0.28, 0.88], [0.42, 1]] },
  R: { a: 0.42, b: -0.05, from: -0.36, on: -0.15, off: 0.22, to: 0.48, up: [0.5, 0.9], yaw: [[-0.15, 0.42], [0.22, 0.62]] },
};
const PHASE = [[-0.38, 0], [-0.15, 1.9], [0.22, 1.9], [0.5, Math.PI]];      // his stride meanwhile (0: left foot down, half a turn on: the right one)
const SINK = [[-0.56, 0], [-0.38, 0.07], [-0.15, 0.24], [0, 0.3], [0.14, 0.27], [0.32, 0.14], [0.5, 0.03], [0.62, 0]];   // m his hips are down
const LEAN = 0.028, LEAN_FORE = 0.3, LEAN_BACK = 0.16;    // rad of lean for each m/s^2 he gains; at most, into it and back against it
const LOW = { turn: 0.3, thru: 0.16 }, REACH = { turn: 0.74, thru: 0.62 }, TIP = { turn: 0.26, thru: 0.4 };      // m down, rad over, as the bat is run in
const PUSH_OVER = 0.4;                                    // rad: his trunk ahead of him as he pushes off
const OUT = 0.24;                                         // m the bat is out to his right
const B = CONFIG.bat, PALM = 0.075, TOE = PALM + B.handleLength + B.bladeLength - B.gripFromHandleTop;      // m from his wrist to the bat's toe
const G = new BatGeometry(B);
const HEEL = 0.07;                                         // m the heel is behind the ankle
const TREAD = 0.1;                                        // m: turning where he stands, a foot this far from where it belongs is picked up and put there

const _s = new THREE.Vector3(), _w = new THREE.Vector3(), _f = new THREE.Vector3(), _t = new THREE.Vector3(), _fw = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _ax = new THREE.Vector3(1, 0, 0);
const _armL = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.3, 0, 0.85)), _elbL = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.15, 0, 0));
const foot = () => ({ p: new THREE.Vector3(), q: new THREE.Quaternion(), at: new THREE.Vector3(), was: new THREE.Vector3(), w: 0, yaw: 0, step: false });
// (what is kept from frame to frame: his lean, how far into a turn he is, how low, how far over; his feet; where the bat went down)
const runState = () => ({ set: false, out: 0, lean: 0, T: 0, low: 0, over: 0, L: foot(), R: foot(), toeX: 0, down: false, lock: null });
// Each of them goes there no faster than this a second, whatever happens to the run meanwhile (called as he straightens up, sent back).
const RATE = { T: 7, low: 1.6, over: 7, plant: 16, lift: 8 };
const toward = (x, to, most) => x + clamp(to - x, -most, most);
const _g = { M: null, S: null, way: 1, w: 0 };           // (ground: this frame's)

const strideOf = (a, v) => (clipsReady() ? strideAt(a.h, v) : strideFor(v));
// The turn of x nearest to `near` (rad).
const wrap = (x, near = 0) => x - TAU * Math.round((x - near) / TAU);
// His stride: as far as he goes; before a turn, a little quicker or slower, for the left foot to land where it is wanted
// (by the way round it was put right last frame); through it, by the turn's clock (what it was still out by goes in a few tenths).
function stride(a, dt, M, S) {
  const up = M.turning && M.up > 0;
  if (up || M.turning && M.c >= PLANT.L.on) {
    const ph = up ? Math.PI * (1 + M.up) : keys(PHASE, M.c);        // (up out of it: the left foot steps in first)
    if (!S.set) { S.set = true; S.out = wrap(a.phase - ph); }
    S.out = toward(S.out, 0, 11 * dt);
    a.phase = (ph + S.out + TAU) % TAU;
    return;
  }
  S.set = false;
  let rate = TAU * a.speed / strideOf(a, a.speed);
  const s = (M.turning ? -M.c : M.kind === 'turn' || M.kind === 'may' ? M.ts : 9) + PLANT.L.on;
  if (s > 0.01 && s < 1.4) {
    let ph = 0;
    for (let i = 0; i < 6; i++) { const v = M.speedIn(s * (i + 0.5) / 6); ph += TAU * v / strideOf(a, v) * s / 6; }
    S.out = wrap(a.phase + ph, S.out);
    if (ph > 0.05) rate *= clamp(1 - S.out / ph, 0.75, 1.3);
  } else S.out = 0;
  a.phase = (a.phase + rate * dt) % TAU;
}

// One frame, posed. look: what he watches (the ball); joy: his side has just won (0..1).
export function poseRun(a, dt, t, M, look, joy) {
  const h = a.h, sc = h.root.scale.y, S = a._run || (a._run = runState()), c = M.c, turn = M.turning, rise = turn ? M.up : 0;
  a.restArms();
  a.mode = 'run';
  stride(a, dt, M, S);
  h.reset();
  const go = turn || a.speed > (M.acc * M.dir > 1 ? 0 : 0.2);           // (setting off, he is running from the first)
  if (go) a.locomote(t); else a.idle(t);
  a.poseKey = go ? 'move' : 'stand';
  // how far into a turn he is, and how much the bat is on the turf
  const T = S.T = toward(S.T, !turn ? 0 : rise > 0 ? 1 - sstep(0.05, 0.9, rise) : sstep(-0.52, -0.2, c) * (1 - sstep(0.2, 0.55, c)), RATE.T * dt), way = turn ? M.u : M.dir, w = M.bat;
  const bend = w * (1 - T) * (M.kind === 'in' ? 1 - 0.75 * M.up : 1 - 0.55 * sstep(0, 0.7, -M.short));      // (running it in; up again behind it once it is in, and walking in all but upright over it)
  // the whole of him leant into his start, or back against his stop, over feet flat on the turf
  const lean = clamp(LEAN * M.acc * Math.cos(a.heading), -LEAN_BACK, LEAN_FORE) * (1 - T);
  S.lean += (lean - S.lean) * (1 - Math.exp(-dt / 0.07));
  if (Math.abs(S.lean) > 0.004) { h.addRot('hips', S.lean, 0, 0); h.addRot('ankleL', -S.lean, 0, 0); h.addRot('ankleR', -S.lean, 0, 0); if (clipsReady()) settle(h); }
  const side = T * (1 - Math.abs(Math.cos(a.heading)));                                       // (side on to it: bent forward too)
  if (side > 0) { h.addRot('spine', 0.24 * side, 0, 0); h.addRot('chest', 0.12 * side, 0, 0); }
  a.apply();
  const low = S.low = toward(S.low, turn ? (rise > 0 ? LOW.turn * (1 - sstep(0, 0.85, rise)) : keys(SINK, c)) : LOW.thru * bend, RATE.low * dt);
  let set = low > 0.002;
  for (const sd of SIDES) {
    const P = PLANT[sd], F = S[sd], on = !turn ? 0 : rise > 0 ? 1 - sstep(P.up[0], P.up[1], rise) : sstep(P.from, P.on, c) * (1 - sstep(P.off, P.to, c));
    if (on > 0 && F.w === 0) F.step = -1;           // (setting out for its spot: from the turf, or already on its way through the air? legs())
    F.w = toward(F.w, on, (on > F.w ? RATE.plant : RATE.lift) * dt);
    if (turn && rise === 0) {
      // (to where he will stop; down, it stays where it is)
      if (c < P.on || F.w < 0.98 && c < P.off) F.at.set(a.pos.x + way * P.b, h.ankleHeight * sc, M.stop + a.pos.z - M.z + way * P.a);
      F.yaw = (way > 0 ? 0 : Math.PI) + Math.PI * keys(P.yaw, c);
    }
    if (F.w > 0) set = true;
  }
  // (his pelvis over with him: down in the turn, and as he stretches running through)
  const tip = way * (TIP.turn * T * (turn && M.dir !== M.u ? 1 - sstep(0, 0.25, c) : 1) + TIP.thru * bend);
  if (set || Math.abs(tip) > 0.003) legs(a, M, S, low, tip);
  // his trunk over toward the line as he reaches for it, and ahead of him as he drives off; that shoulder going with the arm
  const to = M.toe > a.pos.z ? 1 : -1, far = 0.35 + 0.65 * sstep(0.55, 1.25, to * (M.toe - a.pos.z));       // (as far as the bat is out ahead of him)
  S.over = toward(S.over, to * (turn ? REACH.turn : REACH.thru) * w * far - way * (turn && M.dir !== M.u ? PUSH_OVER * sstep(0.02, 0.22, c) * (1 - sstep(0.35, 0.6, c)) : 0), RATE.over * dt);
  if (bend > 0) { h.addRot('spine', 0, 0.2 * bend, 0); h.addRot('chest', 0, 0.2 * bend, 0); }
  if (Math.abs(S.over) > 0.002) over(a, S.over);
  if (T > 0) { h.bones.shoulderL.quaternion.slerp(_armL, 0.85 * T); h.bones.elbowL.quaternion.slerp(_elbL, 0.85 * T); }       // (the other arm out behind him, for his balance)
  lookSteady(h, look, 0.8, dt, a._gs);
  a.smooth(dt);
  tread(a, dt, M, S, turn);
  if (joy > 0.001) poseArms(h, a.forward(_fw), 'arms', joy * (1 - w), t, a._gs);
  a.armBlend(dt);
  const on = M.trail > 0.001;
  if (!on) S.down = false;
  _g.M = M; _g.S = S; _g.way = way; _g.w = w;
  a.carryOn(dt, on ? ground : null);
}

// His trunk over by x (rad, toward +z), his head coming back up some of the way.
function over(a, x) {
  const h = a.h;
  a.leanTrunk(_q.setFromAxisAngle(_ax, x));
  h.bones.neck.getWorldQuaternion(_q2); h.setWorldQuat('neck', _q2.premultiply(_q.setFromAxisAngle(_ax, -0.5 * x)));
}

// His hips down (low, m) and over (tip, rad toward +z) with his feet where the stride, or the turn, has them.
function legs(a, M, S, low, tip) {
  const h = a.h, sc = h.root.scale.y, hips = h.bones.hips, floor = h.ankleHeight * sc;
  h.update();
  for (const sd of SIDES) { const F = S[sd]; h.worldPos(nm('ankle', sd), F.p); h.bones[nm('ankle', sd)].getWorldQuaternion(F.q); }
  hips.position.y -= low / sc;
  if (Math.abs(tip) > 0.003) { hips.getWorldQuaternion(_q2); h.setWorldQuat('hips', _q2.premultiply(_q.setFromAxisAngle(_ax, tip))); }
  h.update();
  for (const sd of SIDES) {
    const F = S[sd], w = F.w, an = nm('ankle', sd);
    if (F.step === -1) { F.step = F.p.y < floor + 0.03; if (F.step) F.was.copy(F.p); }       // (it was down: from there, in a step)
    // (in the air, it goes down with him, as far as there is room under it: the leg keeps the shape the stride gave it)
    _t.copy(F.p); _q.copy(F.q);
    const room = _t.y - under(h, _q) * sc;
    if (room > 0.02) _t.y -= Math.min(room - 0.02, low * sstep(0.02, 0.2, room));
    if (w > 0) {
      if (F.step && w < 1) _t.lerpVectors(F.was, _t, w); else F.step = false;
      _t.lerp(F.at, w); _t.y += 0.06 * Math.sin(Math.PI * w);
      _q.slerp(_q2.setFromAxisAngle(_up, F.yaw), w);
    }
    h.nudgeLeg(sd, _t, _f.set(Math.sin(F.yaw), 0.1, Math.cos(F.yaw)), w);       // (planted: his knee over the foot)
    h.setWorldQuat(an, _q);
  }
  h.update();
}

// How far below its ankle a foot turned like this (q) reaches: the toe, or the heel (m, before the figure's scale).
function under(h, q) {
  const down = h.ankleHeight * _y.set(0, 1, 0).applyQuaternion(q).y, tip = _z.set(0, 0, 1).applyQuaternion(q).y;
  return down + Math.max(-tip * h.toeLength, tip * HEEL);
}

// Slow, or turning where he stands: a foot that is down stays where it came down, and he steps round.
function tread(a, dt, M, S, turn) {
  const K = S.lock || (S.lock = a.newLock()), slow = !turn && a.speed < 1.6;
  if (!slow && !K.any) return;
  const spin = slow && M.speed < 0.35 && !M.diving;
  const hold = (sd) => { const k = K[sd], o = K[sd === 'L' ? 'R' : 'L']; return slow && (!spin || (k.st < 0 && !(k.on && o.st < 0 && hyp(k.ox, k.oz) > TREAD && hyp(k.ox, k.oz) >= hyp(o.ox, o.oz)))); };
  const L = hold('L'), R = hold('R');
  a.lockFeet(dt, L, R, K);
}

// The bat along the turf: its toe where the run has it, out on his right, his arm as straight as that needs.
function ground(a) {
  const { M, S, way, w } = _g, h = a.h, bat = a.bat, arm = a.armLen * h.root.scale.x / a.armScale0 * 0.985;
  if (!S.down) { S.down = true; S.toeX = a.pos.x - way * OUT; }
  h.update();
  h.worldPos('shoulderR', _s);
  // (a little too far for him: further over)
  const far = hyp(S.toeX - _s.x, M.toe - _s.z) - Math.sqrt(Math.max(0.01, (TOE + arm) ** 2 - _s.y * _s.y)) + 0.02;
  if (far > 0) { over(a, (M.toe > _s.z ? 1 : -1) * w * Math.min(0.35, far / 0.45)); h.update(); h.worldPos('shoulderR', _s); }
  h.worldPos('handR', _w);
  a.forward(_fw);
  let ty = 0.03;
  for (let i = 0; i < 2; i++) {
    let dx = S.toeX - _s.x, dz = M.toe - _s.z, hd = Math.max(1e-4, hyp(dx, dz)); const v = _s.y - ty;
    dx /= hd; dz /= hd;
    hd = Math.min(hd, Math.sqrt(Math.max(0.01, (TOE + arm) ** 2 - v * v)) - 1e-3);         // (no further than he can reach)
    const d = Math.sqrt(hd * hd + v * v);
    // the angle it is held up at: his arm out straight; closer in, his arm bent, his hand not behind him
    let up = Math.atan2(v, hd) - Math.acos(clamp((TOE * TOE + d * d - arm * arm) / (2 * TOE * d), -1, 1));
    up = clamp(Math.max(up, Math.acos(clamp((hd + 0.05) / TOE, -1, 1)), 0.3), 0, 1.35);
    _t.set(_s.x + dx * hd, ty, _s.z + dz * hd);
    _f.set(dx * Math.cos(up), -Math.sin(up), dz * Math.cos(up));                              // from the hand down to the toe
    _y.copy(_f).negate(); _z.copy(_fw).addScaledVector(_y, -_fw.dot(_y));
    if (_z.lengthSq() < 1e-4) _z.set(0, 1, 0).addScaledVector(_y, -_y.y);
    _z.normalize(); _x.crossVectors(_y, _z);
    ty = Math.abs(_x.y) * G.bladeHalf.x + Math.abs(_z.y) * G.bladeHalf.z * 0.6 + 0.004;       // (its lower corner on the turf)
  }
  _q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
  if (a.batBack) _q.multiply(_q2.set(0, 1, 0, 0));
  _t.addScaledVector(_y, TOE);                                                            // his wrist
  bat.quaternion.slerp(_q, M.trail);
  _w.lerp(_t, w);
  h.nudgeArm('R', _w, _f.set(-_fw.x - 0.35 * _fw.z, 0.12, -_fw.z + 0.35 * _fw.x), w);      // (his elbow behind his arm and a little out)
  h.update();
  h.worldPos('handR', _w);
  bat.position.copy(_w).addScaledVector(_y.set(0, 1, 0).applyQuaternion(bat.quaternion), -PALM);
}
