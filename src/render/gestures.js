// Body language: what the fielding side does when something happens (a
// wicket, a boundary, a play-and-miss, an appeal), what a man does with his
// hands while he waits for the next ball, and a head that follows the ball
// at a neck's pace.
//
//   noteCrowd(kind, t)        every crowd reaction (Game.crowdReact) passes through here
//   moodAt(t)                 { mood, age, n } while the fielding side is reacting, else null
//   reactionFor(mood, seed, n) which way this man reacts to it (pure)
//   idleGesture(seed, slot)   what he does with his hands between balls (pure)
//   poseArms(h, fwd, kind, w, t, S)  the hands where the gesture puts them (IK), by weight w
//   restAt / restTurn         a hand resting on him: on his hip, behind his back, in front of his belt, on his thigh
//   lookSteady(h, target, amt, dt, S) Humanoid.lookAt, turning no faster than a neck does
//   noteBlow / flinch         a batter has been hit by the ball: his head at that moment; where it hurts (lastBlow)
//
// Gestures are drawn over whatever the body is already doing (idle, walk):
// the legs are untouched, so nothing slides; the arms are solved onto points
// on the body (hips, head, chest) and slerped in from the pose underneath, so
// they come and go over a few tenths, never in one frame.
import * as THREE from 'three';
import { sstep, nm, SIDES } from './anim.js';

// Crowd reaction kinds -> what the fielding side does. (Both kinds of wicket:
// the men on the field are always the fielding side, whoever you are.)
const EVENT_MOOD = {
  wicketAgainst: 'celebrate', wicketFor: 'celebrate',
  four: 'dejected', six: 'dejected', boundaryAgainst: 'dejected', dropped: 'dejected',
  beaten: 'ooh', miss: 'ooh', close: 'ooh',
  appeal: 'appeal', blow: 'blow',
};
const RANK = { ooh: 1, blow: 2, dejected: 2, appeal: 3, celebrate: 4 };
export const MOOD_DUR = { celebrate: 3.4, dejected: 2.8, ooh: 1.7, appeal: 1.6, blow: 3 };
export const moodFor = (kind) => EVENT_MOOD[kind] || null;

const M = { mood: null, t0: -1e9, n: 0 };
// The last crowd event of any kind (the striker's routines read it: a play-and-miss, a boundary).
export const lastCrowd = { kind: null, t: -1e9 };
// A stronger mood replaces a weaker one; a weaker one does not cut a stronger one short
// (a run-out's "close" a moment after the wicket's celebration).
export function noteCrowd(kind, t) {
  if (Number.isFinite(t)) { lastCrowd.kind = kind; lastCrowd.t = t; if (kind === 'batWin') J.t0 = t; }
  const m = moodFor(kind);
  if (!m || !Number.isFinite(t)) return;
  const live = M.mood && t >= M.t0 && t - M.t0 < MOOD_DUR[M.mood];
  if (live && RANK[m] < RANK[M.mood]) return;
  if (live && m === M.mood && t - M.t0 < 0.5) return;
  M.mood = m; M.t0 = t; M.n++;
}
const _now = { mood: null, age: 0, n: 0 };
export function moodAt(t) {
  if (!M.mood || t < M.t0 || t - M.t0 >= MOOD_DUR[M.mood]) return null;
  _now.mood = M.mood; _now.age = t - M.t0; _now.n = M.n;
  return _now;
}
export function clearMood() { M.mood = null; M.t0 = -1e9; J.t0 = -1e9; }
// The batting side has won (ceremony.js, noteCrowd('batWin')): the batters' bats go up.
const J = { t0: -1e9 };
export const JOY_DUR = 4.5;
export function joyAt(t) { const u = t - J.t0; return u > 0 && u < JOY_DUR ? envelope(u, JOY_DUR, 0.35, 0.6) : 0; }

// The ball has hit a batter (game/struck.js): on the thigh, in the ribs, on the arm or the helmet, at t.
export const lastBlow = { part: null, t: -1e9 };
export function noteBlow(part, t) { lastBlow.part = part; lastBlow.t = t; }
// His head at that moment: snapped back by a helmet blow, down over one lower: gone in half a second.
export function flinch(h, t) {
  const u = t - lastBlow.t;
  if (!(u >= 0 && u < 0.6)) return;
  const k = sstep(0, 0.05, u) * (1 - sstep(0.14, 0.6, u)), B = lastBlow.part;
  if (B === 'helmet') { h.addRot('neck', -0.3 * k, 0.22 * k, 0.1 * k); h.addRot('head', -0.16 * k, 0.1 * k, 0); }
  else { h.addRot('neck', 0.3 * k, 0, 0); h.addRot('head', 0.14 * k, 0, 0); }
}
// Where his free hand goes for it afterwards, and how far he bends to it (rad: forward, to that side).
export const SORE = { thigh: ['soreThigh', 0.2, 0.05], body: ['soreRibs', 0.3, 0.12], arm: ['soreArm', 0.14, 0], helmet: ['soreHead', 0.12, 0.05] };

// The ball while it is live (FieldView sets it every frame; the bowler watches it after letting it go).
export const live = { ball: null };

// A repeatable 0..1 per (figure, slot).
export function hash01(a, b) { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); }

const VARIANTS = {
  celebrate: ['arms', 'clap', 'fist', 'arms', 'clap'],
  dejected: ['head', 'hips', 'knees', 'hips', 'head'],
  ooh: ['head', 'head', 'hips'],
  appeal: ['appeal'],
  blow: ['hips', 'head', 'hips', null],
};
// How this man reacts to the n-th event: a variant, how late he reacts (s), and
// a little more or less of it (each man is his own: the field never moves as one).
// far: m from the batter's stumps. Only the men round the bat appeal or groan
// at a play-and-miss; a man in the deep claps a wicket, or throws his arms up, from where he is.
export function reactionFor(mood, seed, n = 0, far = 0) {
  const V = VARIANTS[mood];
  if (!V) return null;
  if (((mood === 'appeal' || mood === 'blow') && far > 24) || (mood === 'ooh' && far > 32)) return { kind: null, delay: 0, amt: 0 };
  const r = hash01(seed, n * 7.3 + 1), r2 = hash01(seed + 3.1, n * 5.7 + 2);
  const kind = mood === 'celebrate' && far > 50 ? (r < 0.6 ? 'clap' : 'arms') : V[Math.floor(r * V.length) % V.length];
  return { kind, delay: 0.05 + 0.4 * r2 + Math.min(0.3, far * 0.004), amt: 0.8 + 0.2 * hash01(seed, n + 9) };
}
// Between balls: mostly just standing (the idle clip), now and then hands on
// the hips, a clap of encouragement, hands behind the back, wiping the hands.
export const IDLE_SLOT = 7;
export function idleGesture(seed, slot, keeper = false) {
  const r = hash01(seed, slot);
  if (keeper) return r < 0.3 ? 'clap' : r < 0.5 ? 'wipe' : null;
  return r < 0.42 ? null : r < 0.62 ? 'hips' : r < 0.74 ? 'clap' : r < 0.87 ? 'behind' : 'wipe';
}
// Weight of a gesture over its life: in over `a` s, held, out over `b` s before `dur`.
export function envelope(age, dur, a = 0.3, b = 0.45) {
  if (age <= 0 || age >= dur) return 0;
  return sstep(0, a, age) * (1 - sstep(dur - b, dur, age));
}

// ------------------------------------------------------------- arm poses
const ARMS = ['shoulderL', 'elbowL', 'handL', 'shoulderR', 'elbowR', 'handR'];
const _l = new THREE.Vector3(), _u = new THREE.Vector3(0, 1, 0), _t = new THREE.Vector3(), _p = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion();
export function gestureStore() { return { q: ARMS.map(() => new THREE.Quaternion()), n: null, h: null, nOk: false }; }

// Where a hand rests on him, by the bone that carries the place ('hip': that side's thigh): the left wrist (m, on the
// model as it was built: x to his left, y up, z ahead), the way its fingers point, the way its palm faces; the right hand
// mirrored. So the hand lies on his cloth however he stands, not in it (the joint the hips hang on is near his back: his
// seat is 3 cm behind it, his belt 23 cm in front). behind, front: two hands held together, one in the other, the left
// a hand's thickness further forward (the kit shader cups them: CUP); hips: round the hip bone, the fingers forward; wipe, knees:
// down the front of the thigh; sore...: where the ball has hit him.
const REST = {
  behind: ['hips', 0.075, 1.007, -0.154, -0.8, -0.6, 0, 0, 0, -1],
  front: ['hips', 0.075, 0.987, 0.246, -0.8, -0.6, 0.12, 0, 0, -1],
  hips: ['hips', 0.222, 1.035, -0.02, -0.18, -0.38, 0.905, -0.945, 0, -0.324],
  wipe: ['hip', 0.14, 0.86, 0.195, 0, -0.99, 0.08, 0, 0, -1],
  knees: ['hip', 0.155, 0.68, 0.165, 0, -0.99, 0.08, 0, 0, -1],
  soreThigh: ['hip', 0.232, 0.88, 0.105, -0.12, -0.97, 0.2, -0.74, 0, -0.67],
  soreRibs: ['chest', 0.235, 1.2, 0.1, -0.7, 0.12, 0.7, -0.71, 0, -0.7],
  soreHead: ['head', 0.195, 1.6, 0.075, -0.2, 0.96, 0.18, -0.96, -0.2, -0.18],
};
const _rm = new THREE.Matrix4(), _ca = new THREE.Vector3(), _cn = new THREE.Vector3(), _cq = new THREE.Quaternion();
const carried = (h, side, R) => h.carried(R[0] === 'hip' ? nm('hip', side) : R[0], _rm);
// restAt: that wrist's place (world, into out), `up` m higher on him.
export function restAt(h, side, what, up, out) {
  const R = REST[what], sg = side === 'L' ? 1 : -1, pair = what === 'behind' || what === 'front';
  return out.set(sg * R[1], R[2] + up, R[3] + (pair ? sg * 0.02 : 0)).applyMatrix4(carried(h, side, R));
}
// (A model's fingers droop some 6 cm toward the palm at rest: a flat hand's line is laid so much off the cloth.)
// restTurn, once the arm is there: the hand turned to lie so, by weight w (0: as the forearm left it); on its way round
// his side (round 0..1) the fingers hang and the palm faces him.
export function restTurn(h, side, what, w = 1, round = 0) {
  if (w <= 0.001) return;
  const R = REST[what], sg = side === 'L' ? 1 : -1, m = carried(h, side, R), n = nm('hand', side), k = 1 - round;
  _ca.set(sg * R[4] * k, R[5] * k - round, R[6] * k).transformDirection(m);
  _cn.set(sg * (R[7] * k - round), R[8] * k, R[9] * k).transformDirection(m);
  _cn.addScaledVector(_ca, -_cn.dot(_ca)).normalize();
  h.handTurn(side, _ca, _cn, _cq);
  if (w < 1) { h.update(); _cq.slerp(h.bones[n].getWorldQuaternion(_q), 1 - w); }
  h.setWorldQuat(n, _cq);
}

// Arms (and a little of the trunk and head) into gesture `kind` over the pose
// on the figure, by weight w. fwd: the figure's forward (world, unit). t: s (for
// anything that moves: a clap, a fist pump).
export function poseArms(h, fwd, kind, w, t, S) {
  if (!kind || w <= 0.001) return;
  w = Math.min(1, w);
  const B = h.bones, sc = h.root.scale.y;
  for (let i = 0; i < 6; i++) S.q[i].copy(B[ARMS[i]].quaternion);
  _l.set(fwd.z, 0, -fwd.x);                                    // the figure's left
  // the trunk first (the hands are placed on it)
  if (kind === 'knees') { h.addRot('spine', 0.55 * w, 0, 0); h.addRot('chest', 0.15 * w, 0, 0); h.addRot('neck', -0.25 * w, 0, 0); }
  else if (kind === 'head') { h.addRot('spine', -0.06 * w, 0, 0); h.addRot('neck', -0.12 * w, 0, 0); }
  else if (kind === 'arms' || kind === 'appeal') { h.addRot('spine', (kind === 'appeal' ? 0.12 : -0.12) * w, 0, 0); h.addRot('neck', -0.15 * w, 0, 0); }
  h.update();
  for (const side of SIDES) {
    const sg = side === 'L' ? 1 : -1;
    const sh = h.worldPos(nm('shoulder', side), _b);
    if (kind === 'hips') {
      restAt(h, side, kind, 0, _t);
      _p.copy(sh).addScaledVector(_l, sg * 0.7).addScaledVector(fwd, -0.35).addScaledVector(_u, -0.2);
    } else if (kind === 'behind') {
      restAt(h, side, kind, 0, _t);
      _p.copy(sh).addScaledVector(_l, sg * 0.5).addScaledVector(fwd, -0.2);
    } else if (kind === 'head') {
      h.worldPos('head', _t).addScaledVector(_u, 0.13 * sc).addScaledVector(_l, sg * 0.06 * sc).addScaledVector(fwd, 0.01);
      _p.copy(sh).addScaledVector(_l, sg * 0.6).addScaledVector(_u, 0.35).addScaledVector(fwd, 0.1);
    } else if (kind === 'clap') {
      const gap = 0.025 + 0.11 * Math.abs(Math.sin(t * Math.PI * 2.4));
      h.worldPos('chest', _t).addScaledVector(fwd, 0.34 * sc).addScaledVector(_u, -0.05 * sc).addScaledVector(_l, sg * gap);
      _p.copy(sh).addScaledVector(_l, sg * 0.45).addScaledVector(_u, -0.6);
    } else if (kind === 'wipe') {
      const rub = 0.05 * Math.sin(t * 9 + (side === 'L' ? 0 : 2));
      restAt(h, side, kind, rub, _t);
      _p.copy(sh).addScaledVector(_l, sg * 0.5).addScaledVector(fwd, -0.2).addScaledVector(_u, -0.3);
    } else if (kind === 'soreThigh' || kind === 'soreRibs' || kind === 'soreHead' || kind === 'soreArm') {
      // (a batter hit by the ball: his free hand -- the left, the right has the bat -- on the place, or, that arm itself hit, shaken out)
      if (side === 'R') continue;
      const rub = 0.035 * Math.sin(t * 10);
      if (kind === 'soreArm') {
        h.worldPos('chest', _t).addScaledVector(fwd, 0.33 * sc).addScaledVector(_l, 0.13 * sc).addScaledVector(_u, (-0.16 + 0.03 * Math.sin(t * 24)) * sc);
        _p.copy(sh).addScaledVector(_l, 0.45).addScaledVector(_u, -0.6);
      } else {
        restAt(h, side, kind, kind === 'soreHead' ? 0.3 * rub : rub, _t);
        _p.copy(sh).addScaledVector(_l, 0.55).addScaledVector(fwd, kind === 'soreHead' ? 0.25 : -0.2).addScaledVector(_u, -0.35);
      }
    } else if (kind === 'sorry') {
      // (the bowler who has hit him: a hand up, the palm to him)
      if (side === 'L') continue;
      _t.copy(sh).addScaledVector(_u, 0.36 * sc).addScaledVector(fwd, 0.24 * sc).addScaledVector(_l, -0.1 * sc);
      _p.copy(sh).addScaledVector(_l, -0.6).addScaledVector(_u, -0.45);
    } else if (kind === 'knees') {
      restAt(h, side, kind, 0, _t);
      _p.copy(sh).addScaledVector(_l, sg * 0.5).addScaledVector(_u, -0.2);
    } else if (kind === 'arms') {
      const pump = 0.06 * Math.sin(t * 10 + (side === 'L' ? 0 : 1.3));
      _t.copy(sh).addScaledVector(_u, (0.6 + pump) * sc).addScaledVector(_l, sg * 0.22 * sc).addScaledVector(fwd, 0.06);
      _p.copy(sh).addScaledVector(_l, sg * 0.7).addScaledVector(fwd, -0.2);
    } else if (kind === 'appeal') {
      // (out toward the umpire, the right hand higher: "How's that?")
      const hi = side === 'R' ? 1 : 0;
      _t.copy(sh).addScaledVector(_u, (0.3 + 0.28 * hi) * sc).addScaledVector(fwd, (0.42 - 0.12 * hi) * sc).addScaledVector(_l, sg * 0.1 * sc);
      _p.copy(sh).addScaledVector(_l, sg * 0.7).addScaledVector(_u, -0.3);
    } else if (kind === 'shine') {
      // (the ball rubbed on the front of his right thigh; the left arm swings as it was)
      if (side === 'L') continue;
      const rub = 0.06 * Math.sin(t * 11);
      h.worldPos('hipR', _t).addScaledVector(fwd, 0.13 * sc).addScaledVector(_u, (-0.1 + rub) * sc).addScaledVector(_l, -0.05);
      _p.copy(sh).addScaledVector(_l, -0.5).addScaledVector(fwd, -0.3).addScaledVector(_u, -0.3);
    } else if (kind === 'highfive') {
      // (in the ring round the wicket-taker: the right hand up and into the middle, slapping now and then; the left at the chest)
      const slap = sstep(0, 0.28, (t * 1.1) % 1) * (1 - sstep(0.4, 0.7, (t * 1.1) % 1));
      if (side === 'R') {
        _t.copy(sh).addScaledVector(_u, (0.36 + 0.12 * slap) * sc).addScaledVector(fwd, (0.36 + 0.16 * slap) * sc).addScaledVector(_l, 0.04);
        _p.copy(sh).addScaledVector(_l, -0.6).addScaledVector(_u, -0.3);
      } else {
        h.worldPos('chest', _t).addScaledVector(fwd, 0.3 * sc).addScaledVector(_l, 0.08 * sc).addScaledVector(_u, -0.02);
        _p.copy(sh).addScaledVector(_l, 0.5).addScaledVector(_u, -0.6);
      }
    } else if (kind === 'fist' || kind === 'fistL') {
      if ((kind === 'fist') !== (side === 'R')) continue;       // one fist pumps (fist: the right), the other arm is left as it is
      const pump = sstep(0, 0.24, (t * 1.5) % 1) * (1 - sstep(0.4, 0.7, (t * 1.5) % 1));
      _t.copy(sh).addScaledVector(_u, (0.1 + 0.38 * pump) * sc).addScaledVector(fwd, 0.28 * sc).addScaledVector(_l, sg * 0.08);
      _p.copy(sh).addScaledVector(_l, sg * 0.5).addScaledVector(_u, -0.5).addScaledVector(fwd, 0.1);
    } else return;
    h.ikArm(side, _t, _p);
    if (REST[kind]) restTurn(h, side, kind);
    else if (kind === 'sorry') { h.handTurn(side, _u, fwd, _cq); h.setWorldQuat(nm('hand', side), _cq); }
  }
  if (w < 1) for (let i = 0; i < 6; i++) { _q.copy(B[ARMS[i]].quaternion); B[ARMS[i]].quaternion.copy(S.q[i]).slerp(_q, w); }
}

// The head toward a world point (Humanoid.lookAt), its turn limited to `rate`
// rad/s from what was shown last frame: a ball appearing (or a figure that
// was looking elsewhere) is turned to, not snapped to. target null: whatever
// the pose has, still at that pace.
export function lookSteady(h, target, amt, dt, S, rate = 7) {
  if (target) h.lookAt(target, amt);
  const n = h.bones.neck.quaternion, hd = h.bones.head.quaternion;
  if (S.nOk && dt > 0 && dt < 0.1) {
    const m = rate * dt;
    let a = S.n.angleTo(n); if (a > m) n.copy(S.n.slerp(n, m / a));
    a = S.h.angleTo(hd); if (a > m) hd.copy(S.h.slerp(hd, m / a));
  }
  (S.n ||= new THREE.Quaternion()).copy(n); (S.h ||= new THREE.Quaternion()).copy(hd); S.nOk = true;
}
