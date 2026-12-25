// Animated cricketers built on Humanoid + the procedural animation library.
//   FielderActor  — walk-in, ready crouch, run (stride synced to speed),
//                   pick-up + throw, catch (incl. dives), celebrate, keeper takes
//   BowlerActor   — accelerating run-up, bound, side-on delivery stride, IK'd
//                   bowling arm that passes exactly through the release point,
//                   follow-through, walk back
//   BatterActor   — stance, trigger movement, front/back-foot footwork, torso
//                   rotation with the bat, hands IK'd to the bat handle, head
//                   tracking the ball, running between the wickets with the bat
import * as THREE from 'three';
import { Humanoid, ANIM_LOD, poseEvery } from './humanoid.js';
import { buildBatMesh } from './objects.js';
import { battingGripAngle } from './gear.js';
import { ArmGrip, PULL, HEAD_ROOM } from './arms.js';
import { poseIdle, plantFeet, heelFor, poseReady, poseThrow, poseDive, posePickup, poseCelebrate, flow, keys, sstep, clamp, mix, nm, SIDES, SIDES_RL, SIDE_SG, hyp, sameSide, slerpOn, angDiff, fromList, toList } from './anim.js';
import { clipsReady, applyClip, clipInfo, settle, MASK_ALL, MASK_LEGS } from './clips.js';
import { shotFor, poseShot } from './shots.js';
import { StrokeSolver, poseStroke, strokeGaze, offTurf, GUARD_WAYS } from './strokes.js';
import { Pose } from '../physics/math.js';
import { steadyKnees, legsNow, legsBlend, kneeWay, footYaw, liftPole, PAD_KNEE } from './legs.js';
import { CONFIG } from '../config.js';
import { FAST_CLEAR } from '../game/playerSpace.js';
import { BatGeometry } from '../physics/bat.js';
import { PITCH } from '../physics/pitch.js';
import { steerAmong } from '../game/fielding.js';
import { posePick } from './pickPose.js';
import { poseDiving } from './divePose.js';
import { heelUp, under as underAnkle } from './footfall.js';
import { HEEL, poseGait, moveGait, gaitState, copyGait, mirrorGait, strideOf, strideDown, offPhase, ahead, FREE, STAND, HOLD, GOING, LEAVING, PUT } from './gait.js';
import { poseRun } from './runPose.js';
import { moodAt, reactionFor, idleGesture, envelope, poseArms, lookSteady, gestureStore, live, hash01, MOOD_DUR, IDLE_SLOT, SORE } from './gestures.js';

const TAU = Math.PI * 2;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _reach = new THREE.Vector3();
const _fwd = new THREE.Vector3(), _left = new THREE.Vector3();
const _lkA = new THREE.Vector3(), _lkB = new THREE.Vector3(), _lkP = new THREE.Vector3(), _lkT = new THREE.Vector3(), _lkQ = new THREE.Quaternion();
// Standing (Actor.feet): m, rad a foot is out before he steps with it; no further out than this.
// The way a foot points and its sole's pitch (toe down +), off its matrix; good past pointing straight down, too.
const solePoints = (e) => Math.atan2(-e[2], e[0]), solePitch = (e, yaw) => Math.atan2(-e[9], e[8] * Math.sin(yaw) + e[10] * Math.cos(yaw));
const STEP_AT = 0.09, TURN_AT = 0.5, FEET_MOST = 0.35, FEET_TURN = 1.15, BALL = 0.15;
const _xAxis = new THREE.Vector3(1, 0, 0);
const _cm = new THREE.Matrix4(), _cp = new THREE.Vector3(), _cq = new THREE.Quaternion();
const TRUNK_SHARE2 = [['spine', 0.55], ['chest', 0.45]];   // (a turn of the trunk shared out)
// The fielders' states in which a far man may be posed less often (FielderActor.calm).
const CALM_STATES = { set: 1, walkin: 1, return: 1, backup: 1, stumps: 1, backstop: 1 };

function copySnap(src, out = { q: [], hipsY: 0, hipsP: new THREE.Vector3() }) {
  for (let i = 0; i < src.q.length; i++) (out.q[i] ||= new THREE.Quaternion()).copy(src.q[i]);
  out.hipsP.copy(src.hipsP);
  return out;
}


export class Actor {
  constructor(scene, opts) {
    this.h = new Humanoid(opts);
    scene.add(this.h.root);
    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.speed = 0;
    this.phase = Math.random() * TAU;
    this.G = gaitState();            // (his going: gait.js)
    this._n = 0; this._fn = 0;                 // (poses shown, and the last of them that had his feet: gait)
    this.idleOff = Math.random() * 40;         // each figure's idle runs on its own clock
    this.foldArms = 0;                         // chance of standing with the arms folded (idle clip variant)
    this._live = 0;                            // 0..1: the ball is in play (FielderActor.move): nobody stands with his arms folded
    this.poseKey = '';                         // which kind of pose: a change cross-fades (see smooth())
    this.seed = (opts && opts.seed) || Math.floor(this.idleOff * 1000);
    this._gs = gestureStore();                 // (gestures.js: arms under a gesture, the head's last turn)
    this.bowls = false;                        // (the man who bowls: BowlerActor)
    // (what the frame code sets later, declared now: one shape per kind of figure)
    this._from = null; this._raw = null; this._shown = null; this._sameShown = false; this._key = undefined; this._bt = 0; this._fd = 0; this.slowNext = 0; this._sides = [];
    this._react = null; this._moodW = 0; this._mood = null; this._idleK = 0; this._idleN = -1; this.folded = 0;
    this.far = false; this.off = null; this._dlv = 0; this.ready = 0; this.kCrouch = null; this._hw = 0; this._hkind = null; this.task = undefined;
    // (pose LOD: the keyposes either side of this frame and their times, what he carries on his root at each;
    // the version of the last pose he was given, and its time)
    this._lod = { on: false, was: false, k0: null, k1: null, t0: 0, t1: 0, x0: [], x1: [] }; this._poseLv = -1; this._poseT = null; this._hd = 0; this._keying = false;
    this.visible = true;
  }
  set visible(v) { if (v && !this._vis) this.cut(); this._vis = v; if (this.h) this.h.visible = v; }
  get visible() { return this._vis; }
  // The figure was not being posed (hidden, or driven by something else): the
  // next pose stands on its own. Without this smooth() would cross-fade from
  // whatever he was doing when last seen (a dive, a throw) into the new pose.
  cut() { this._from = null; this._raw = null; this._shown = null; this._sameShown = false; this._key = undefined; if (this._gs) this._gs.nOk = false; this._fn = this._n; this.G.cut = true; }
  // Something else posed the figure up to now (a batting stance, another
  // figure it takes over from): the next smooth() cross-fades from this pose.
  handover() { this._raw = this.h.snapshot(this._raw || undefined); this._shown = this.h.snapshot(this._shown || undefined); this._sameShown = false; this._key = '(handover)'; this._from = null; this._fn = -1; }
  // Take over from another figure of the same man (the AI bowler's own figure
  // and the fielder's figure that fields for him): same place, facing, size,
  // stride and pose, so that the swap cannot be seen; the next pose
  // cross-fades from it.
  takeOver(o, speed = o.speed) {
    this.pos.copy(o.pos); this.heading = o.heading; this.speed = speed; this.phase = o.phase; this.idleOff = o.idleOff; copyGait(this.G, o.G);
    if (o.inMirror) { mirrorGait(this.G); this.phase = (this.phase + Math.PI) % TAU; }
    this.h.root.scale.copy(o.h.root.scale);
    this.h.boneList.forEach((b, i) => b.quaternion.copy(o.h.boneList[i].quaternion));
    this.h.bones.hips.position.copy(o.h.bones.hips.position);
    this.h.root.position.copy(o.h.root.position); this.h.root.quaternion.copy(o.h.root.quaternion);
    this.handover();
    this._fn = o._fn === o._n ? this._n : -1;
  }
  // The root has moved from (px, pz) to this.pos (heading unchanged) while a
  // cross-fade from the last pose is pending (a handover): re-express that
  // pose's hips about the new root so the body is where it was, not shifted with it.
  rebase(px, pz) {
    const dx = this.pos.x - px, dz = this.pos.z - pz;
    if (Math.abs(dx) + Math.abs(dz) < 1e-6) return;
    const sc = this.h.root.scale.x || 1, c = Math.cos(this.heading), s = Math.sin(this.heading);
    // world (-dx, -dz) into the root's frame (rotation about +Y by heading)
    const lx = (-dx * c + dz * s) / sc, lz = (-dx * s - dz * c) / sc;
    for (const S of [this._raw, this._shown, this._from]) if (S && S.hipsP) { S.hipsP.x += lx; S.hipsP.z += lz; }
  }
  // A pose S (a snapshot) taken with the root somewhere else, turned another way (from: { x, z, heading }): the same pose in the world from where it is now.
  rebaseTo(S, from) {
    const r = this.h.root, sc = r.scale.x || 1, dh = angDiff(r.rotation.y, from.heading), c = Math.cos(dh), s = Math.sin(dh), x = S.hipsP.x, z = S.hipsP.z;
    const dx = from.x - r.position.x, dz = from.z - r.position.z, C = Math.cos(r.rotation.y), N = Math.sin(r.rotation.y);
    S.hipsP.x = x * c + z * s + (dx * C - dz * N) / sc; S.hipsP.z = z * c - x * s + (dx * N + dz * C) / sc;
    const i = this.h.boneList.indexOf(this.h.bones.hips);
    S.q[i].premultiply(_q2.setFromAxisAngle(_up, dh));
  }
  place(x, z, heading = this.heading) { this.pos.set(x, 0, z); this.heading = heading; this.apply(); }
  turnToward(target, dt, rate = 8) {
    const d = angDiff(this.heading, target);
    this.heading += clamp(d, -rate * dt, rate * dt);
  }
  // Stride phase from distance travelled: the stride is the one the gait covers a cycle, so planted feet stay put.
  gait(dt) {
    const sc = this.h.root.scale.y, v = this.speed / sc;
    if (this._fn !== this._n) { this.footing(); this._fn = this._n; }           // (some other pose had him last)
    this.phase = moveGait(this.G, dt, v, this.heading, this.pos.x, this.pos.z, this.phase, sc);
    if (this.G.jump && this._key !== undefined) this._key = '(turned)';         // (his stride does: cross-faded)
  }
  // Standing about: the idle clip on this figure's own clock, now and then
  // with the arms folded (procedural sway without the clips).
  idle(t) {
    const h = this.h;
    if (!clipsReady()) { poseIdle(h, t + this.idleOff, 1); return; }
    const T = t + this.idleOff, slot = Math.floor(T / 9), u = T / 9 - slot;
    const fold = (n) => this.foldArms > 0 && ((Math.sin(n * 91.7 + this.idleOff * 13.1) * 43758.5) % 1 + 1) % 1 < this.foldArms;
    const a = fold(slot), b = fold(slot + 1), w = (a ? (b ? 1 : 1 - sstep(0.88, 1, u)) : b ? sstep(0.88, 1, u) : 0) * (1 - sstep(0, 1, this._live));     // (... but never with the ball in play)
    applyClip(h, w > 0.999 ? 'idle_fold_arms' : 'idle', T);
    if (w > 0.001 && w <= 0.999) applyClip(h, 'idle_fold_arms', T, w);
    this.folded = w;                                                                    // (no other gesture over folded arms)
  }
  // Body language over the pose (gestures.js): how he reacts to what has just
  // happened (a wicket, a boundary, a play-and-miss, an appeal), or, standing
  // about with nothing happening, what he does with his hands. idleOK: he may
  // gesture between balls. Returns the reaction's mood (or null) so the head
  // can do its part (dejected: down; celebrating: not on the ball).
  bodyLanguage(t, dt, idleOK, moving) {
    const h = this.h, md = moodAt(t);
    this.folded = this.folded || 0;
    // (what he was doing with his hands gives way to a reaction, or to his going somewhere, and comes back after it, over a few tenths)
    if (this._idleN !== this._n) this._idleK = 0;
    this._idleN = this._n + 1;
    this._idleK = clamp(this._idleK + (md || !idleOK ? -1 : 1) * dt / 0.4, 0, 1);
    if (this._idleK > 0.001) {
      const T = t + this.idleOff * 1.7, slot = Math.floor(T / IDLE_SLOT), kind = idleGesture(this.seed, slot, this.keeper);
      const w = kind ? envelope(T - slot * IDLE_SLOT, IDLE_SLOT, 0.7, 0.7) * (1 - this.folded) * (1 - sstep(0, 0.4, this.ready || 0)) * this._idleK : 0;
      if (w > 0.001) poseArms(h, this.forward(_fwd), kind, w, T, this._gs);
    }
    this._moodW = 0; this._mood = null;
    if (!md) return null;
    let r = this._react;
    if (!r || r.n !== md.n) r = this._react = Object.assign(reactionFor(md.mood, this.seed, md.n, hyp(this.pos.x, this.pos.z - PITCH.battingStumpsZ)), { n: md.n }, md.mood === 'blow' && this.bowls ? { kind: 'sorry', delay: 0.7, amt: 1 } : null);     // (the man who bowled it: a hand up)
    const w = envelope(md.age - r.delay, MOOD_DUR[md.mood] - r.delay, 0.38, 0.5) * r.amt;
    let kind = r.kind;
    if (moving && kind === 'knees') kind = 'head';            // (nobody walks bent double)
    if (w > 0.001 && kind) {
      if (kind === 'arms' && clipsReady()) applyClip(h, 'cheer', t + this.idleOff, w, MASK_ALL & ~MASK_LEGS);
      else poseArms(h, this.forward(_fwd), kind, w, t + this.idleOff, this._gs);
    }
    this._moodW = kind ? w : 0; this._mood = md.mood;
    return md.mood;
  }
  // Eyes on the ball while it is live (at a neck's pace); a dejected man's head goes down.
  watch(ball, dt, mood, amt = 0.9) {
    const celebrating = mood === 'celebrate' && this._moodW > 0.2;
    lookSteady(this.h, ball && !celebrating ? ball : null, amt, dt, this._gs);
    if (mood === 'dejected' || mood === 'ooh') this.h.addRot('neck', (mood === 'dejected' ? 0.38 : 0.12) * this._moodW, 0, 0);
  }
  // ---- on his feet ----
  // How he stands, when he does.
  stance(t) { this.idle(t); }
  // Standing, walking or running (gait.js), and from one into the other: setting off he pushes off one foot and steps out
  // with the other, pulling up he brings the one in the air down beside it. Placed too (apply). lean: extra forward lean of
  // the trunk. feet(dt, GOING) after whatever else is laid over it puts the feet where they belong.
  onFeet(t, lean = 0) {
    const h = this.h, G = this.G, w = sstep(0, 1, G.on), arms = sstep(0, 1, G.arms), O = this.off, r = h.root;
    this.apply(O ? O.x : 0, O ? O.z : 0);
    if (w < 1 || arms < 1) {
      this.stance(t);
      if (w > 0) {
        this._gt = h.snapshot(this._gt);
        if (w < 1 && !(G.go && G.feet[0].held && G.feet[1].held)) this.stanceFeet();        // (pulling up: where his stance will have them)
      }
    }
    if (w > 0) {
      poseGait(h, G, this.phase, r.position.x, r.position.z, this.heading, r.scale.y);
      if (arms < 1) for (let i = 0; i < h.boneList.length; i++) if (inArms(h, i)) { const q = h.boneList[i].quaternion; _cq.copy(q); q.slerpQuaternions(this._gt.q[i], _cq, arms); }
      if (lean) { h.addRot('spine', lean, 0, 0); h.addRot('neck', -0.55 * lean, 0, 0); }
      if (w < 1) h.blendFrom(this._gt, w);
    }
  }
  // Something else had him up to now (a batting stance, a delivery): his feet are where that left them, and he goes from there.
  footing() {
    const h = this.h, G = this.G, sc = h.root.scale.y;
    h.update();
    for (let n = 0; n < 2; n++) {
      const F = G.feet[n], an = n ? 'ankleR' : 'ankleL', a = h.worldPos(an, _lkA), e = h.bones[an].matrixWorld.elements;
      F.on = F.set = F.jump = false; F.st = -1; F.e = 1; F.ox = F.oz = F.ow = F.vx = F.vy = F.vz = F.vw = F.vp = 0;
      F.hx = F.qx = a.x; F.qy = a.y; F.hz = F.qz = a.z; F.hw = F.qw = solePoints(e); F.qp = solePitch(e, F.qw); F.held = a.y < (h.ankleHeight + 0.05) * sc;
    }
    G.lean = G.bank = G.way = G.vx = G.vz = 0; G.dir = 1; G.v = this.speed / sc; G.head = this.heading; G.x = this.pos.x; G.z = this.pos.z; G.set = G.begin = true; G.cut = G.jump = false; G.mode = STAND;
  }
  // Where the pose has his feet (world), noted as his stance's.
  stanceFeet() {
    const h = this.h, G = this.G;
    h.update();
    for (let n = 0; n < 2; n++) { const F = G.feet[n], an = n ? 'ankleR' : 'ankleL', a = h.worldPos(an, _lkA), e = h.bones[an].matrixWorld.elements; F.tx = a.x + G.vx * G.ahead; F.ty = a.y; F.tz = a.z + G.vz * G.ahead; F.tw = solePoints(e); }
  }
  // The feet put where they belong, on the pose as it is shown (after smooth). mode:
  //   GOING: his stride has them (onFeet);
  //   STAND: each stays where it stands while he turns and sways over it; too far from where his stance has it, he steps there with it, one
  //          foot at a time; standing still, the last few cm too, so that he comes to rest as his stance is;
  //   HOLD:  held where they came down, up to a leg's reach (the authored throw, whose planted feet slide);
  //   FREE:  as the pose has them (a dive, a leap);
  //   LEAVING: the one down in his stride stays there, the other as the pose has it (off into a bowler's bound);
  //   PUT:   where the pose has said they are to be (their p..: steps worked out ahead, pickPose.js; on: down).
  // A foot the pose lifts off the turf is let go, and comes down where the pose brings it. Whatever moves the place for a foot from one
  // frame to the next (he turns to go backwards; into a dive, out of a throw, in his stride), it goes over there from where it is (shown).
  // put: into his stride's place even where the pose is his stride's own (it is laid over with something else).
  feet(dt, mode, put = false) {
    const h = this.h, G = this.G, sc = h.root.scale.y, floor = h.ankleHeight * sc, A = G.feet, was = G.mode, stride = mode === GOING && G.on > 0, going = stride && G.go, pull = stride && !going;       // (pulling up he is standing, as far as his feet go)
    if (mode === GOING && !going) mode = STAND;
    const jump = G.jump || was !== mode;
    G.mode = mode; G.jump = false; this._fn = this._n;
    if (G.cut) for (let n = 0; n < 2; n++) { const F = A[n]; F.held = F.jump = false; F.st = -1; F.ox = F.oz = F.ow = 0; }
    if (going) {
      const w = sstep(0, 1, G.on); if (w < 1 || this._from !== null) put = true;
      for (let n = 0; n < 2; n++) {
        const F = A[n]; let x = F.px, y = F.py, z = F.pz, q = F.to, p = F.pt;
        if (w < 1) {
          // (down: from flat on its print, as his weight comes onto or off it; in the air: out of, or down into, his stance)
          p *= w;
          if (F.on) { x = mix(F.x + Math.sin(F.yaw) * HEEL * sc, x, w); y = mix(floor, y, w); z = mix(F.z + Math.cos(F.yaw) * HEEL * sc, z, w); q = F.yaw; }
          else { const H = F.held, q0 = H ? F.hw : F.tw; x = mix(H ? F.hx : F.tx, x, w); y = mix(H ? floor : F.ty, y, w); z = mix(H ? F.hz : F.tz, z, w); q = q0 + angDiff(q0, q) * w; if (H) y = Math.max(y, floor + Math.min(0.045 * sc, 0.7 * hyp(x - F.hx, z - F.hz)) * Math.min(1, 3 - 3 * w)); }
        } else { F.held = false; F.st = -1; F.ox = F.oz = F.ow = 0; }
        if (this.shown(F, dt, jump, x, y, z, q, p)) put = true;
      }
      G.cut = false;
      if (put) for (let n = 0; n < 2; n++) this.foot(n, A[n]);
      return;
    }
    if (mode === PUT) {
      for (let n = 0; n < 2; n++) { const F = A[n]; F.held = false; F.st = -1; F.ox = F.oz = F.ow = 0; this.shown(F, dt, jump, F.px, F.py, F.pz, F.to, F.pt); this.foot(n, F); }
      G.cut = false;
      return;
    }
    // (stopped, or into another pose, in his stride: the foot that was down stays there)
    if ((was === GOING || was === PUT) && mode !== LEAVING) for (let n = 0; n < 2; n++) { const F = A[n]; if (F.on && F.e >= 1 && !F.held) { F.held = true; F.hw = F.yaw; F.hx = F.x + Math.sin(F.yaw) * HEEL * sc; F.hz = F.z + Math.cos(F.yaw) * HEEL * sc; F.st = -1; } F.on = false; }
    h.update();
    for (let n = 0; n < 2; n++) {
      const F = A[n], o = A[1 - n], an = n ? 'ankleR' : 'ankleL', a = h.worldPos(an, _lkA), e = h.bones[an].matrixWorld.elements, yaw = solePoints(e), pitch = solePitch(e, yaw), up = a.y - floor;
      // (pulling up, his pose is on its way from his stride to his stance, his feet are to go where that will have them)
      const X = pull ? F.tx - G.vx * G.ahead : a.x, Z = pull ? F.tz - G.vz * G.ahead : a.z, Y = pull ? F.tw : yaw;
      let lift = 0, sole = pitch, y = a.y;
      if (mode === LEAVING) {
        F.st = -1; F.ox = F.oz = F.ow = 0;
        if (was !== mode) F.held = F.on; else if (F.held && !F.on) { F.held = false; F.jump = true; }
        if (F.held) { this.shown(F, dt, jump, F.px, F.py, F.pz, F.to, F.pt); this.foot(n, F); continue; }
      } else if (mode === FREE) { F.held = false; F.st = -1; F.ox = F.oz = F.ow = 0; }
      else if (F.held && up > 0.045 * sc && !pull) { F.held = false; F.jump = true; F.ox = F.oz = F.ow = 0; }                      // lifted: let go
      else if (F.held) {
        F.ox = F.hx - X; F.oz = F.hz - Z; F.ow = angDiff(Y, F.hw);
        const d = hyp(F.ox, F.oz), rest = G.still > 0.5 && (d > 0.004 || Math.abs(F.ow) > 0.02);
        if (mode === STAND && (pull ? o.held : o.st < 0) && (d > STEP_AT * sc || Math.abs(F.ow) > TURN_AT || rest) && !(o.held && hyp(o.ox, o.oz) + 0.17 * Math.abs(o.ow) > d + 0.17 * Math.abs(F.ow) + 0.01)) {      // (the one further out first)
          const far = Math.min(1, Math.max(d / 0.16, Math.abs(F.ow) / 0.6));
          F.held = false; F.st = 0; F.sx = F.ox; F.sz = F.oz; F.sw = F.ow; F.sy = 0; F.sp = pull ? F.qp : F.qp - pitch; F.dur = (0.2 + 0.08 * far) * (1 - 0.4 * sstep(1.5, 5, Math.abs(G.turn))); F.up = 0.014 + 0.045 * far;
        } else {
          if (d > FEET_MOST) { const k = FEET_MOST / d; F.ox *= k; F.oz *= k; F.hx = X + F.ox; F.hz = Z + F.oz; }     // (no further than a leg will go: beyond that it drags)
          if (Math.abs(F.ow) > FEET_TURN) {                                                  // (nor further round: then he pivots on the ball of it)
            const w = Y + Math.sign(F.ow) * FEET_TURN, b = BALL * sc; F.hx += b * (Math.sin(F.hw) - Math.sin(w)); F.hz += b * (Math.cos(F.hw) - Math.cos(w)); F.hw = w;
            F.ox = F.hx - X; F.oz = F.hz - Z; F.ow = angDiff(Y, w);
          }
          if (d < 0.004 && Math.abs(F.ow) < 0.02) { F.hx = X; F.hz = Z; F.hw = Y; F.ox = F.oz = F.ow = 0; }          // (where it is)
        }
      } else if (F.st < 0 && pull) {                                                    // in the air as he pulls up: down beside the other
        F.sx = F.qx - X; F.sz = F.qz - Z; F.sw = angDiff(Y, F.qw); F.sy = Math.max(0, F.qy - sc * underAnkle(h, F.qp)); F.sp = F.qp;
        const far = Math.min(1, Math.max(hyp(F.sx, F.sz) / 0.4, Math.abs(F.sw) / 0.8)); F.st = 0; F.dur = 0.16 + 0.12 * far; F.up = 0.03 * far;
      } else if (F.st < 0 && up < 0.03 * sc) { F.held = true; F.hx = a.x; F.hz = a.z; F.hw = yaw; }        // down where the pose has it
      if (F.st >= 0) {
        F.st += dt;
        const q = Math.min(1, F.st / F.dur), k = 1 - q * q * (3 - 2 * q);
        F.ox = F.sx * k; F.oz = F.sz * k; F.ow = F.sw * k; lift = F.up * sc * Math.sin(Math.PI * q) + F.sy * k; sole = F.sp * k + (pull ? 0 : pitch);
        if (q >= 1) { F.st = -1; F.held = true; F.hx = X; F.hz = Z; F.hw = Y; F.ox = F.oz = F.ow = 0; }
      }
      // (the pose may have it in the turf or a little over it, or pulling up toes up: the one he stands on is down, and flat)
      if (mode !== STAND) y += lift;
      else {
        // (down flat, as far as his ankle lets it: behind him, he may be low over it already)
        if (F.held) { const d = pull ? 1 : hyp(F.ox, F.oz); if (pull) sole = F.qp * Math.max(0, 1 - 11 * dt); if (d > 0.04) sole = mix(sole, heelUp(h, n, X + F.ox, Z + F.oz, Y + F.ow, sole), sstep(0.04, 0.12, d)); }
        const on = sc * underAnkle(h, sole);
        y = pull ? on + lift : F.held ? Math.max(on, G.cut ? on : Math.min(y, F.qy - 0.35 * dt)) : Math.max(y + lift, on);
      }
      if (!this.shown(F, dt, jump, X + F.ox, y, Z + F.oz, Y + F.ow, sole) && !pull && Math.abs(F.ox) + Math.abs(F.oz) < 0.002 && Math.abs(F.ow) < 0.01 && Math.abs(y - a.y) < 0.002 && Math.abs(sole - pitch) < 0.01) continue;
      h.bones[an].getWorldQuaternion(_lkQ).premultiply(_cq.setFromAxisAngle(_up, F.qw - yaw)).multiply(_cq.setFromAxisAngle(_xAxis, F.qp - pitch));
      h.nudgeLeg(n ? 'R' : 'L', _lkT.set(F.qx, F.qy, F.qz));
      h.setWorldQuat(an, _lkQ);
    }
    G.cut = false;
  }
  // A foot's place this frame (its ankle, the way it points, its sole's pitch: toe down +), noted in its q... Where that has jumped, it goes over
  // there from where it would have been by now, in a tenth or two of a second, lifted clear of the turf. -> whether it is on its way there.
  shown(F, dt, jump, x, y, z, q, p) {
    const h = this.h, sc = h.root.scale.y;
    if (this.G.cut) { F.qx = x; F.qy = y; F.qz = z; F.qw = q; F.qp = p; F.e = 1; F.vx = F.vy = F.vz = F.vw = F.vp = 0; return false; }
    if (jump || F.jump) {
      F.jump = false;
      F.ex = F.qx + F.vx * dt - x; F.ey = F.qy + F.vy * dt - y; F.ez = F.qz + F.vz * dt - z; F.ew = angDiff(q, F.qw + F.vw * dt); F.ep = F.qp + F.vp * dt - p;
      F.e = Math.abs(F.ex) + Math.abs(F.ez) + Math.abs(F.ey) > 0.004 || Math.abs(F.ew) + Math.abs(F.ep) > 0.03 ? 0 : 1;
    }
    const over = F.e < 1;
    if (over) {
      const far = hyp(F.ex, F.ez), low = Math.min(y, y + F.ey);
      F.e = Math.min(1, F.e + dt / (0.13 + 0.09 * Math.min(1, Math.max(far / 0.4, Math.abs(F.ew) / 1.2))));
      const k = 1 - sstep(0, 1, F.e), clear = y - sc * underAnkle(h, p);
      x += F.ex * k; z += F.ez * k; q += F.ew * k; p += F.ep * k;
      const need = sc * underAnkle(h, p) + Math.min(0, clear);          // (its toe no lower than where he is going has it)
      y = Math.max(y + F.ey * k, need) + Math.min(0.07 * sc, 0.4 * far) * (1 - sstep(0.12, 0.25, low)) * Math.sin(Math.PI * F.e);
    }
    if (dt > 0) { const r = 1 / dt; F.vx = (x - F.qx) * r; F.vy = (y - F.qy) * r; F.vz = (z - F.qz) * r; F.vw = angDiff(F.qw, q) * r; F.vp = (p - F.qp) * r; }
    F.qx = x; F.qy = y; F.qz = z; F.qw = q; F.qp = p;
    return over;
  }
  // That foot where it is to be shown (its q..: the ankle, the way it points, its sole's pitch, toe down +).
  foot(n, F) {
    const h = this.h, G = this.G;
    _lkQ.setFromAxisAngle(_up, F.qw).multiply(_cq.setFromAxisAngle(_xAxis, F.qp));
    h.nudgeLeg(n ? 'R' : 'L', _lkT.set(F.qx - G.vx * G.ahead, F.qy, F.qz - G.vz * G.ahead));        // (posed a moment ahead, he stands where he is now)
    h.setWorldQuat(n ? 'ankleR' : 'ankleL', _lkQ);
  }
  apply(offX = 0, offZ = 0) {
    this.h.root.position.set(this.pos.x + offX, 0, this.pos.z + offZ);
    this.h.root.rotation.set(0, this.heading, 0);
  }
  // Local stance foot positions in world space (x = sideways, z = forward).
  footWorld(out, lx, lz) {
    const s = Math.sin(this.heading), c = Math.cos(this.heading);
    return out.set(this.h.root.position.x + lx * c + lz * s, 0, this.h.root.position.z - lx * s + lz * c);
  }
  forward(out) { return out.set(Math.sin(this.heading), 0, Math.cos(this.heading)); }
  // No snapping between poses: if any joint jumped further this frame than a
  // body can move, blend over 0.18 s from where it was. Call after posing.
  // allow = false only records the pose (e.g. while a hand must hit an exact point).
  // A change of `poseKey` (e.g. clip -> procedural, run -> throw) always cross-fades.
  // jdt: the frame time the jump is judged on (a pose LOD keypose comes dt after the last, a few frames).
  smooth(dt, dur = 0.18, allow = true, jdt = dt, placed = false) {
    const h = this.h;
    const raw = this._raw;
    this._n++;
    const switched = this._key !== undefined && this.poseKey !== this._key;
    this._key = this.poseKey;
    if (!allow) this._from = null;
    else if (raw && dt > 0) {
      // (the largest turn of any joint: the least |cos| of the half angle, one acos for the lot)
      let c = 1;
      for (let i = 0, L = h.boneList; i < L.length; i++) { const d = Math.abs(L[i].quaternion.dot(raw.q[i])); if (d < c) c = d; }
      const jump = 2 * Math.acos(c);
      if (jump > Math.max(0.7, 25 * jdt) || (switched && jump > 0.02)) { this._from = copySnap((this._sameShown ? raw : this._shown) || raw, this._from || undefined); for (let i = 0; i < this._sides.length; i++) sameSide(this._sides[i]); this._bt = 0; this._fd = this.slowNext || dur; this.slowNext = 0; }
    }
    this._raw = h.snapshot(this._raw || undefined);
    if (this._from) {
      this._bt += dt;
      const w = sstep(0, 1, this._bt / (this._fd || dur));       // (slowNext: a change of pose that takes its time, e.g. standing up out of a stance)
      // (A cross-fade between two grounded poses can put a foot under the
      // turf half-way, e.g. legs straightening before the hips rise: re-land it.
      // placed: his feet are put where they go after this, so they do not count.)
      if (w >= 1) this._from = null; else { h.blendFrom(this._from, w, this._sides); h.update(); settle(h, placed ? h.offFeet : null); h.update(); }
    }
    // (what is shown: the raw pose unless a cross-fade is under way, then kept apart)
    if (this._from) { this._shown = h.snapshot(this._shown || undefined); this._sameShown = false; } else this._sameShown = true;
  }

  // ---- pose LOD (humanoid.js ANIM_LOD) ----
  // Keyposes: made every div-th frame for the time they are shown at (a frame or two
  // ahead), the frames between shown as the pose between the last two (lodShow).
  // lodNext(div, k, t, dt) -> the time to make a pose for this frame, or null: none (show
  // the in-between one). div: poseEvery(); k: this figure's place in the stagger. A plain
  // pose (now) whenever div is 1, or something else has posed him since (a replay, a
  // ceremony, a handover), or he has just been shown / cut.
  lodNext(div, k, t, dt) {
    const h = this.h, L = this._lod;
    L.was = L.on;
    if (div <= 1 || this._raw === null || h._dm !== 0 || h._lv !== this._poseLv) { L.on = false; return t; }
    if (!L.on) return t + (k % div) * dt;             // (into the LOD: the first keypose staggered)
    if (t < L.t1 + 0.5 * dt) return null;             // (up to the last keypose's time: shown between)
    return t + (div - 1) * dt;
  }
  // Before a keypose is made: the pose on show now is where the frames up to it start from
  // (entering the LOD; afterwards that is the last keypose).
  lodBefore(t, dt) {
    const L = this._lod;
    if (L.on) { const k = L.k0; L.k0 = L.k1; L.k1 = k; L.t0 = L.t1; this.extrasOnRoot(L.x0, L.x1); }
    else { L.k0 = this.h.snapshot(L.k0 || undefined); L.t0 = t - dt; this.extrasOnRoot(null, L.x0); }
  }
  // A keypose was made for time tk: kept, and this frame shown between.
  lodKey(tk, t) {
    const L = this._lod;
    L.k1 = this.h.snapshot(L.k1 || undefined); L.t1 = tk; L.on = true;
    this.extrasOnRoot(null, L.x1);
    this.lodShow(t);
  }
  // This frame's pose: between the last two keyposes, by time; the root placed already,
  // on the level (the ground guard lifts it for this pose).
  lodShow(t) {
    const h = this.h, L = this._lod, B = h.boneList, f = L.t1 > L.t0 ? clamp((t - L.t0) / (L.t1 - L.t0), 0, 1) : 1;
    for (let i = 0; i < B.length; i++) B[i].quaternion.slerpQuaternions(L.k0.q[i], L.k1.q[i], f);
    h.bones.hips.position.lerpVectors(L.k0.hipsP, L.k1.hipsP, f);
    h.syncShadow();
    const X = h.extras;
    if (X) for (let i = 0; i < X.length; i++) {
      const a = L.x0[i], b = L.x1[i];
      if (!a || !b) continue;
      _cp.lerpVectors(a.p, b.p, f); _cq.slerpQuaternions(a.q, b.q, f);
      X[i].position.copy(_cp).applyMatrix4(h.root.matrixWorld); X[i].quaternion.copy(h.root.quaternion).multiply(_cq);
    }
    this._poseLv = h._lv;
  }
  // Where each thing he carries (his bat) is on his root (into `out`; `from` given: just copied from it).
  extrasOnRoot(from, out) {
    const X = this.h.extras;
    if (!X) return;
    const r = this.h.root;
    for (let i = 0; i < X.length; i++) {
      const o = out[i] || (out[i] = { p: new THREE.Vector3(), q: new THREE.Quaternion() });
      if (from) { if (from[i]) { o.p.copy(from[i].p); o.q.copy(from[i].q); } continue; }
      r.updateMatrixWorld();
      o.p.copy(X[i].position).applyMatrix4(_cm.copy(r.matrixWorld).invert());
      o.q.copy(r.quaternion).invert().multiply(X[i].quaternion);
    }
  }
  // After any pose this figure was given: what lodNext compares.
  posed(t) { this._poseLv = this.h._lv; this._poseT = t; }

  handPos(out, side = 'R') {
    this.h.update();
    this.h.worldPos(nm('hand', side), out);
    return out.add(_d.set(0, -0.06 * this.h.root.scale.y, 0).applyQuaternion(this.h.bones[nm('hand', side)].getWorldQuaternion(_q)));
  }

  // ---- arms whose hands are put somewhere: on a bat, round your ball
  // A value that may change at most `rate` per second from what it was last
  // frame (S[side]; S[nm('b', side)] keeps last frame's while gripBat runs more
  // than once in a frame). The frame and its length come from _gframe / _gdt
  // when the caller sets them, else each call is a 72 Hz frame.
  limitStep(S, side, v, rate) {
    const fr = this._gframe ?? null, dt = this._gdt ?? 1 / 72, bk = nm('b', side);
    if (fr == null || S.f !== fr) { S.bL = S.L; S.bR = S.R; S.f = fr; }
    const base = fr == null ? S[side] : S[bk];
    if (base != null) { const m = rate * Math.min(dt, 0.05); v = base + clamp(v - base, -m, m); }
    S[side] = v;
    return v;
  }

  // The elbow's pole, kept continuous: when the hand passes through the line
  // from the shoulder to the pole (hands low in front: the stance, every
  // downswing) the bend plane is undefined and the elbow would flip to the
  // other side in one frame. The bend direction (the pole across the
  // shoulder-hand line) turns at most ~0.3 rad a frame.
  steadyPole(side, sh, at, pole) {
    const D = _v1.subVectors(at, sh); if (D.lengthSq() < 1e-8) return; D.normalize();
    const n = _v2.subVectors(pole, sh), len = n.length();
    n.addScaledVector(D, -n.dot(D));
    // With a frame time, turn at most POLE_RATE a second however often it runs in a frame.
    // Otherwise turn at most 0.3 rad from the last call's bend direction.
    const last = this.lastBend(side), S = this._eb, fr = this._gframe ?? null;
    const prev = _v3, step = fr != null ? POLE_RATE * Math.min(this._gdt ?? 1 / 72, 0.05) : 0.3;
    let have = !!last; if (have) prev.copy(last);
    if (have) { prev.addScaledVector(D, -prev.dot(D)); have = prev.lengthSq() > 1e-6; if (have) prev.normalize(); }
    if (n.lengthSq() < 1e-6 * len * len) { if (!have) return; n.copy(prev); } else n.normalize();
    if (have) {
      const a = Math.acos(clamp(prev.dot(n), -1, 1));
      if (a > step) {
        // turn prev toward n by `step` rad about D (n and prev are both across D)
        _x.crossVectors(prev, n); if (_x.lengthSq() < 1e-8) _x.copy(D); else _x.normalize();
        n.copy(prev).applyAxisAngle(_x, step);
      }
    }
    S[side].copy(n); S[nm('ok', side)] = true;
    pole.copy(sh).addScaledVector(D, 0.3).addScaledVector(n, Math.max(0.3, len));
  }

  // The elbow's bend direction last frame (without a frame time: at the last call), or null.
  lastBend(side) {
    const S = this._eb || (this._eb = { L: new THREE.Vector3(), R: new THREE.Vector3(), okL: false, okR: false }), fr = this._gframe ?? null;
    if (fr != null && S.pf !== fr) { (S.pbL ||= new THREE.Vector3()).copy(S.L); (S.pbR ||= new THREE.Vector3()).copy(S.R); S.pokL = S.okL; S.pokR = S.okR; S.pf = fr; }
    return fr != null ? (S[nm('pok', side)] ? S[nm('pb', side)] : null) : S[nm('ok', side)] ? S[side] : null;
  }

  // The arms back to their own length (after stretchTo).
  restArms() { this.h.setArms(1, 1); }
  // Still out of reach after the IK: lengthen the upper arm and forearm (same
  // share each), to `most` times their length.
  stretchTo(side, target, pole, most) {
    const h = this.h;
    h.update();
    if (h.worldPos(nm('hand', side), _el).distanceTo(target) < 0.002) return;
    const sh = h.worldPos(nm('shoulder', side), _a), d = sh.distanceTo(target);
    const L = h.worldPos(nm('elbow', side), _b).distanceTo(sh) + _b.distanceTo(_el);
    if (d <= L * 0.999) return;                          // (in reach: nothing to stretch)
    const k = Math.min(most, d / L * 1.0005);
    h.setArms(side === 'L' ? k : h.arms[0], side === 'R' ? k : h.arms[1]);
    h.ikArm(side, target, pole);
  }
  // The hand turned to q (world), and half of its turn about the forearm's length shared with the forearm, the way a
  // forearm twists.
  setHand(side, q) {
    const h = this.h, fore = h.bones[nm('elbow', side)], hand = nm('hand', side);
    h.setWorldQuat(hand, q);
    fore.getWorldQuaternion(_ql);
    _v1.set(1, 0, 0).applyQuaternion(_ql);                                 // forearm's X
    _v2.set(0, 1, 0).applyQuaternion(_ql);                                 // forearm's axis
    _x.set(1, 0, 0).applyQuaternion(q); _x.addScaledVector(_v2, -_x.dot(_v2));
    if (_x.lengthSq() < 1e-6) return;
    _x.normalize();
    let tw = Math.atan2(_y.crossVectors(_v1, _x).dot(_v2), _v1.dot(_x));
    // (continuous from the last frame: across +-180 deg half of it would flip the forearm over)
    const tws = this._tw || (this._tw = { L: 0, R: 0, bL: null, bR: null, f: null }), prev = tws[side];
    if (tw - prev > Math.PI) tw -= TAU; else if (tw - prev < -Math.PI) tw += TAU;
    if (Math.abs(tw) > 1.4 * Math.PI) tw -= Math.sign(tw) * TAU;
    // (and never in one frame: wound past that the forearm turns back over a few frames, the hand stays where it is)
    tw = this.limitStep(tws, side, tw, TWIST_RATE);
    fore.quaternion.multiply(_qt.setFromAxisAngle(_up, tw * 0.5));
    fore.updateMatrixWorld(true);
    h.setWorldQuat(hand, q);
  }
}

// ---------------------------------------------------------------- fielders
export class FielderActor extends Actor {
  constructor(scene, opts) {
    super(scene, opts);
    this.keeper = !!opts.keeper;
    this.ready = 0;
    this.foldArms = this.keeper ? 0 : 0.25;
    this._cam = null;                  // (set by pose(), declared now: one shape for every fielder)
    this._rdv = 0;                     // (set by move())
    this._kl = null;                   // (the keeper's read of an edge coming to him: keeper gather pose)
  }
  // s = logic state {x, z, face, speed, state, action, crouch, armsUp}; ctx = {t, ball, delivering}
  update(dt, s, ctx) {
    this.move(dt, s, ctx);
    this.pose(dt, s, ctx, dt);
  }
  // The pose for ctx.t (pose LOD: perhaps a frame or two ahead), dt since the last pose was
  // made (the pose's own rates); fdt: this frame's (what is walked off a lunge).
  pose(dt, s, ctx, fdt) {
    const h = this.h, t = ctx.t;
    this._cam = ctx.cam || null;
    // A dive carries the body off its spot (offX / offZ). When the dive is over
    // the body is not put back: what is left of the offset is walked off.
    let offX = 0, offZ = 0, lunging = false, gest = false, idleOK = false, feet = STAND, up = 0, pk = false, dove = false;
    this._s = s; this._ctx = ctx;
    h.reset();
    const act = s.action;
    const ta = act ? t - act.t0 : 0;
    const clips = clipsReady();
    this.poseKey = act ? act.type : s.state;
    // (the keeper going across for a delivery, or for an edge: Fielding.keeperTrack, states)
    const gloves = this.keeper && ((s.state === 'gather' && !!s.leap && !s.leap.done) || (s.state === 'chase' && s.under >= 0 && !act));
    if (!(gloves || (this.keeper && act && (act.type === 'keep' || act.type === 'kmiss' || act.type === 'catch')))) this.kCrouch = null;
    // The keeper going for a ball that is high or wide: timed so that he is
    // at full stretch as it reaches him (whether or not he gets there).
    const lp = this.keeper && s.leap && s.leap.how !== 'take' ? s.leap : null;
    const lu = lp ? t - lp.t : 9;                       // s relative to the ball arriving
    if (lp && lp.how === 'leap' && lu > -0.36 && lu < 0.52 && !(act && (act.type === 'break' || act.type === 'throw'))) {
      const air = Math.max(0, 1 - (lu / 0.3) * (lu / 0.3));
      const bend = sstep(-0.36, -0.28, lu) * (1 - sstep(-0.28, -0.14, lu)) + sstep(0.26, 0.33, lu) * (1 - sstep(0.33, 0.52, lu));
      poseIdle(h, t, 1);
      h.bones.hips.position.y = h.hipsRest.y - 0.24 * bend;
      h.rot('spine', 0.3 * bend - 0.22 * air, 0, 0);
      h.rot('chest', -0.12 * air, 0, 0);
      h.rot('hipL', -0.5 * bend + 0.12 * air, 0, 0.04); h.rot('hipR', -0.5 * bend + 0.2 * air, 0, -0.04);
      h.rot('kneeL', 0.95 * bend + 0.35 * air, 0, 0); h.rot('kneeR', 0.95 * bend + 0.55 * air, 0, 0);
      h.rot('ankleL', -0.45 * bend + 0.7 * air, 0, 0); h.rot('ankleR', -0.45 * bend + 0.7 * air, 0, 0);
      h.rot('neck', -0.35 * air, 0, 0); h.rot('head', -0.3 * air, 0, 0);
      this.apply();
      h.root.position.y = clamp(lp.y - 2.0, 0.1, 0.65) * air;
      if (air < 0.3) { h.update(); h.bones.hips.position.y += settle(h) * (1 - air / 0.3); }    // take-off / landing: on his feet, not through the turf
      feet = FREE;
      if (lu > -0.26 && lu < (lp.missed ? 0.3 : 0.16)) this.reachBoth(_e.set(lp.x, lp.y + (lp.missed ? -0.12 : 0), this.pos.z - 0.1), 1);
      else if (!lp.missed && lu >= 0.16) this.handsToChest();
    } else if (lp && lp.how === 'dive' && lu > -0.3 && lu < 0.8 && !(act && (act.type === 'break' || act.type === 'throw'))) {
      const k = clamp((lu + 0.3) / 1.0, 0, 1);
      const sideLocal = lp.side * Math.cos(this.heading) >= 0 ? 1 : -1;      // which way that is for the figure
      poseDive(h, k, sideLocal);
      const lunge = Math.max(0.3, lp.reach || 0.8) * sstep(0, 0.3, k);
      offX = lp.side * lunge; lunging = true; feet = FREE;
      this.apply(offX, 0);
      h.update(); settle(h);                       // down on the turf, not through it
      this.lieDown(k);
      if (k < 0.5) this.reachBoth(_e.set(lp.x, Math.max(0.12, lp.y), this.pos.z - 0.1), 0.6);
      else if (!lp.missed) this.handsToChest();
    } else if (act && act.lead > 0 && (pk = poseDiving(this, dt, t, s, fdt)) !== false) {
      feet = pk; pk = false; dove = true;            // (full length for a ball: divePose.js)
    } else if ((!act || act.type === 'pickup' || act.type === 'throw' || act.type === 'misfield') && (pk = posePick(this, dt, t, s, fdt)) !== false) {
      feet = pk;            // (down to a ball on the ground, up with it and the throw, on the run: pickPose.js)
    } else if (act && act.type === 'pickup' && ta < act.dur + 0.05) {
      poseIdle(h, t, 1);
      posePickup(h, ta / act.dur);
      this.apply();
      this.plant(0.16, true);
      // The palm over the ball (the wrist a hand's length above it), not the wrist in it.
      if (act.ball && ta < act.dur * 0.6) { h.update(); h.ikArm('R', _f.copy(act.ball).setY(Math.max(act.ball.y, 0.036) + 0.07 * h.root.scale.y), h.worldPos('shoulderR', _a).add(_b.set(0, -0.2, 0)).add(this.forward(_c).multiplyScalar(-0.3))); }
    } else if (act && act.type === 'throw' && ta < (clips ? THROW_LEAD + this.throwTail() : 0.9) && (ta < THROW_LEAD + 0.15 || this.speed < 0.4)) {
      if (clips) {
        // The authored throw, time-warped so its release frame lands on the
        // logic's release (THROW_LEAD s after the action starts); the
        // follow-through then runs a little quicker than authored.
        const rel = clipInfo('throw').events.release;
        applyClip(h, 'throw', ta < THROW_LEAD ? ta * rel / THROW_LEAD : rel + (ta - THROW_LEAD) * THROW_FOLLOW);
      } else {
        poseIdle(h, t, 1);
        poseThrow(h, ta / 0.75);
      }
      this.apply();
      feet = HOLD;
    } else if ((s.state === 'celebrate' && !(act && act.type === 'catch' && !act.dive && ta <= 0.45)) || (act && act.type === 'catch' && act.success && ta > 0.45)) {
      const k = sstep(0.3, 0.7, act ? ta : 1);
      if (clips) {
        // Both arms up and pumping, over whatever the legs are doing (so the
        // feet don't shuffle into the clip's stance). Hands on the ball first.
        this.poseKey = 'celebrate';
        feet = this.going(t, fdt);
        applyClip(h, 'cheer', t + this.idleOff, k, MASK_ALL & ~MASK_LEGS);
        if (act && act.type === 'catch' && act.target && ta < 0.3 && !this.far) this.reachBoth(act.target, 1);
      } else {
        feet = this.going(t, fdt);
        poseCelebrate(h, t, k);
      }
    } else if (clips && act && act.type === 'catch' && !act.success && !act.dive && ta > 0.7 && ta < 3.2 && this.speed < 0.3) {
      // Put it down: head goes down.
      feet = this.going(t, fdt);
      applyClip(h, 'sad', ta - 0.7, sstep(0.7, 1.1, ta) * (1 - sstep(2.7, 3.2, ta)), MASK_ALL & ~MASK_LEGS);
    } else if (act && act.type === 'catch' && ta < 0.6) {
      if (this.keeper) {
        // (the keeper's catch: up out of his crouch from as low as he was, as for a ball he gathers)
        poseIdle(h, t, 1);
        poseReady(h, (this.kCrouch ?? 0.4) * (1 - sstep(0.15, 0.6, ta)), true);
        this.apply();
        this.plant(0.24, true);
      } else feet = this.going(t, fdt);
      if (act.target && act.success && !act.dive) {
        // (taken: the hands round it where it met them, then in toward the chest with it)
        h.update();
        this.palmsAt(this.bent(this.inFront(_e2v.copy(act.target), PALM_AHEAD), sstep(0, 0.1, ta)));
        h.worldPos('chest', _e).addScaledVector(this.forward(_fwd), 0.3).add(_d.set(0, -0.08, 0));
        this.reachBoth(_e.lerpVectors(_e2v, _e, (0.36 * sstep(0, 0.105, ta) + 0.64 * sstep(0.05, 0.36, ta))), 1);
      } else if (act.target && !act.dive) { const w = 1 - sstep(0.12, 0.5, ta); if (w > 0.001) this.reachBlend(this.palmsAt(this.inFront(_e2v.copy(act.target), PALM_AHEAD)), w); }      // (put down: his hands go down after it)
      else if (act.target) this.reachBoth(act.target, 1);
      else if (ta > 0.15) this.handsToChest();
    } else if (act && act.type === 'break') {
      // Stumping: lunge in and sweep the gloves (ball in the right) into the bails.
      const at = act.at, k = sstep(at - 0.3, at - 0.06, t), back = sstep(at + 0.25, at + 0.8, t);
      poseReady(h, 0.65 * (1 - back * 0.7), true);
      const sx = act.stumps.x - this.pos.x, sz = act.stumps.z - this.pos.z, sd = Math.max(1e-3, hyp(sx, sz));
      const lunge = Math.max(0, sd - 0.62) * k * (1 - back);          // hips (and the front pad) stop short of the stumps, the gloves do the rest
      offX = sx / sd * lunge; offZ = sz / sd * lunge; lunging = true;
      this.apply(offX, offZ);
      this.plant(0.26, true);
      const reach = k * (1 - back);
      if (reach > 0.02) { _e.copy(act.stumps); _e.y += BAILS_SWEEP; this.reachBoth(_e, 1); }
      else this.handsToChest();
    } else if (act && act.type === 'take') {
      // Taking a throw over the stumps (keeper or the bowler's-end fielder),
      // then the bails off if it's a run-out chance.
      poseReady(h, this.keeper ? 0.35 : 0.2, this.keeper);
      this.apply();
      this.plant(0.22, true);
      const b = act.breakAt;
      const sweep = b != null ? sstep(b - 0.14, b, t) * (1 - sstep(b + 0.2, b + 0.6, t)) : 0;
      if (sweep > 0.02) { _e.copy(act.stumps); _e.y += BAILS_SWEEP; this.reachBoth(_e, 1); }
      else if (ta < 0.4 && act.target) this.reachBoth(act.target, 1);
      else this.handsToChest();
    } else if (act && act.type === 'keep' && (act.hold || ta < 1.2)) {
      // Gathered: up out of the crouch (from as low as he was), ball held in the gloves at the chest.
      poseReady(h, this.keeper ? (this.kCrouch ?? 0.6) * (1 - sstep(0.3, 1.0, ta)) : 0, true);
      this.apply();
      this.plant(0.24, true);
      // (the gloves give with it, back in toward his chest, rather than jumping there)
      if (act.target && ta < 0.45) {
        const give = sstep(0.04, 0.42, ta);
        h.update();
        h.worldPos('chest', _e).addScaledVector(this.forward(_fwd), 0.3).add(_d.set(0, -0.08, 0));
        this.reachBoth(_e.lerpVectors(act.target, _e, give), 1 - 0.4 * give);
      } else this.handsToChest();
      gest = ta > 0.6;                                   // (ball in the gloves: he can appeal / celebrate with it)
    } else if (this.keeper && act && act.type === 'kmiss' && ta < 1.9 && this.speed < 0.7) {
      // It has beaten him: up out of the crouch, turning from the waist to watch it go, then hands on hips.
      poseIdle(h, t, 1);
      poseReady(h, (this.kCrouch ?? 0.6) * (1 - sstep(0.05, 0.6, ta)), true);
      if (ctx.ball) {
        const want = Math.atan2(ctx.ball.x - this.pos.x, ctx.ball.z - this.pos.z), d = clamp(angDiff(this.heading, want), -1.3, 1.3) * sstep(0.05, 0.4, ta);
        h.addRot('spine', 0, d * 0.4, 0); h.addRot('chest', 0, d * 0.5, 0);
      }
      this.apply();
      this.plant(0.24, true);
      const rw = act.target ? 1 - sstep(0.12, 0.45, ta) : 0;            // (the gloves after it, then giving up on it)
      if (rw > 0.001) {
        const Q = this._gs.q, B = h.bones;
        ARMS6.forEach((n, i) => Q[i].copy(B[n].quaternion));
        this.reachBoth(act.target, 1);
        if (rw < 1) ARMS6.forEach((n, i) => { _q.copy(B[n].quaternion); B[n].quaternion.copy(Q[i]).slerp(_q, rw); });
      } else { this.forward(_fwd); poseArms(h, _fwd, 'hips', sstep(0.6, 1.0, ta) * (1 - sstep(1.5, 1.9, ta)), t, this._gs); }
    } else if (gloves) {
      // Moving across with the line of the ball: low, on his toes, gloves
      // ready; as it arrives he comes up to its height (a ball at the chest is
      // not taken from a squat). (An edge he goes for as a catch: the same, to where it will reach him.)
      let L = s.leap;
      if (!L && s.under >= 0) { L = this._kl || (this._kl = { t: 0, x: 0, y: 0, how: 'take' }); L.t = t + s.under; L.x = s.ux; L.y = ctx.ball ? mix(s.uy, ctx.ball.y, sstep(0.3, 0.08, s.under)) : s.uy; }      // (to the ball itself as it gets to him)
      const lu = L ? t - L.t : -9;
      const y = L ? L.y : 0.3;
      const want = mix(KEEP_LOW, clamp(KEEP_LOW - (y - 0.35) * 0.62, 0.12, KEEP_LOW), sstep(-0.5, -0.12, lu));
      if (this.kCrouch == null) this.kCrouch = this.ready > 0.05 ? clamp(this.ready, 0.12, 1) : want;     // (from his set stance)
      this.kCrouch += clamp(want - this.kCrouch, -2.5 * dt, 2.5 * dt);
      poseIdle(h, t, 1);
      poseReady(h, this.kCrouch, true);
      // (his weight goes across over the foot on the side it is coming, as he rises with it)
      if (L) {
        const lx = clamp((L.x - this.pos.x) * Math.cos(this.heading), -0.5, 0.5);
        h.bones.hips.position.x += lx * 0.14 * sstep(-0.6, -0.2, lu) / h.root.scale.x;
        h.addRot('spine', 0, 0, -lx * 0.25 * sstep(-0.6, -0.2, lu));
      }
      this.apply();
      this.plant(0.26 + 0.05 * Math.sin(this.phase), true);
      // (the gloves low and together, then across to its line and up with it as it rises off the pitch -- at
      // the ball's own height, never ahead of it -- to where it will reach him)
      this.glovesFront(clamp(this.kCrouch / 0.5, 0, 1));
      const gw = L ? sstep(-0.5, -0.2, lu) : 0;
      if (gw > 0.001) {
        const ly = clamp(L.y, 0.15, 2.0), y = ctx.ball && lu < 0 ? clamp(ctx.ball.y, 0.15, Math.max(0.15, ly)) : ly;
        this.reachBlend(_e.set(L.x, mix(y, ly, sstep(-0.12, -0.02, lu)), this.pos.z - 0.25), gw);
      }
    } else {
      // On his feet: standing at his mark (his stance: down into a low, wide set as the bowler runs in, under a catch), walking, running.
      this.poseKey = 'feet';
      const still = this.G.on < 0.5;
      feet = this.going(t, fdt, this.keeper && !still ? 0.05 : 0);
      // (a ceremony's walk -- out to the toss, past you at the result: a stroll, not a fielder's
      // business-like walk: tall, head up, the arms swinging freely)
      if (!still && (s.ceremony || this.ceremonyWalk) && this.speed < 2.6) {
        const sw = 0.12 * Math.cos(this.phase) * sstep(0.3, 1.0, this.speed);
        h.addRot('shoulderL', sw, 0, 0); h.addRot('shoulderR', -sw, 0, 0);
        h.addRot('spine', -0.05, 0, 0); h.addRot('neck', -0.04, 0, 0);
      }
      if (this.keeper) { if (still) this.glovesFront(sstep(0.1, 0.8, this.ready)); }
      else if (!act && s.under >= 0) {
        // (under a catch he has judged: the hands come up together to where it will come down; taking it on the move, later)
        const w = still ? sstep(UNDER_SHOW, UNDER_HANDS, s.under) : s.under < UNDER_LATE ? sstep(UNDER_LATE, 0.25, s.under) : 0;
        this._uw = clamp(w, (this._uw || 0) - 6 * dt, (this._uw || 0) + 6 * dt);
        if (still && ctx.ball) up = this.skyward(s, ctx.ball);
        if (this._uw > 0.001) this.handsUnder(s, this._uw, ctx.ball);
      } else this._uw = 0;
      gest = !act && !s.ceremony; idleOK = still && !act && !s.await && !s.ceremony && !(s.under >= 0);
      if (this.keeper) this.folded = 0;
    }
    // Where the body is off its spot (a dive's or a stumping's lunge): it
    // gets there at a lunge's pace, never in one frame (the keeper's read of
    // the ball can change from a take to a dive, or its reach when the ball
    // arrives), and once the lunge is over what is left is walked off.
    if (feet !== GOING && pk === false && !dove) this.walkOff(fdt, lunging, offX, offZ);
    // Reacting to what has happened, or idling between balls; eyes on the ball while it is live.
    const mood = gest ? this.bodyLanguage(t, dt, idleOK && !s.huddle, this.speed > 0.25) : null;
    // The wicket huddle (Fielding.celebrateWicket): high fives in the ring, arms up in the middle, a clap from the deep.
    this._hw = clamp((this._hw || 0) + (s.huddle && gest && this.speed < 0.8 ? 1 : -1) * dt / 0.35, 0, 1);
    if (s.huddle) this._hkind = s.huddle === 4 ? (this.seed % 2 ? 'head' : 'hips') : s.huddle === 2 ? 'clap' : s.huddle === 3 || this.seed % 3 === 0 ? 'arms' : 'highfive';
    if (this._hw > 0.001 && this._hkind) poseArms(h, this.forward(_fwd), this._hkind, this._hw, t + this.idleOff, this._gs);
    this.watch(pk !== false && this._pk.eyes ? this._pk.look : ctx.ball, dt, mood);
    if (up > 0.001) h.addRot('head', -0.3 * up, 0, 0);          // (under a skier: the head back, past what a glance gives, to keep it in sight)
    this.smooth(dt, 0.18, true, fdt, feet === PUT || (feet === GOING && this.G.go && this.G.on > 0));  // (far ones too: a change of pose snapping in one frame shows even at 50 m)
    this.feet(dt, feet, pk !== false && this._pk.put);             // (on the pose shown: a cross-fade would slide them)
    if (!this._keying) h.syncShadow();             // (a pose LOD keypose: guarded and shadowed as the pose shown, lodShow)
    this.posed(t);
  }
  // On his feet (Actor.onFeet), what is left of a dive or a lunge walked off as he goes (fdt: this frame's time). -> GOING, for his feet
  going(t, fdt, lean = 0) { this.offNow(fdt, false, 0, 0); this.onFeet(t, lean); return GOING; }
  // How he stands. At his mark; as the bowler runs in, down into a low, wide set; under a catch he has judged.
  stance(t) {
    const h = this.h, s = this._s, ball = this._ctx && this._ctx.ball;
    if (!clipsReady() || this.keeper) {
      poseIdle(h, t + this.idleOff, 1);
      if (this.ready > 0.01) poseReady(h, this.ready, this.keeper);
      this.plant(this.keeper ? 0.24 : 0.15, true);
      return;
    }
    this.idle(t);
    if (this.ready > 0.01) {
      // (and to his own depth: some crouch lower than others)
      const k = sstep(0, 1, this.ready) * (0.8 + 0.25 * hash01(this.seed, 7.7));
      applyClip(h, 'set', t + this.idleOff, k, MASK_LEGS);
      for (let i = 0; i < READY_TOP.length; i++) { const r = READY_TOP[i]; _e2.set(r[1], 0, r[2]); _q.setFromEuler(_e2); h.bones[r[0]].quaternion.slerp(_q, k); }
      // (the split step: the feet go out into the set -- and back in after it -- in a little hop off the
      // turf, as fast as the legs blend, not slid across it)
      if (this.ready < 0.999 && this._rdv) h.bones.hips.position.y += Math.min(0.06, 0.012 * 6 * this.ready * (1 - this.ready) * Math.abs(this._rdv)) / h.root.scale.y;
    }
    // (weight even, knees soft, the upper back arched a little so his eyes stay on it up in the sky)
    const u = s && s.under >= 0 && !s.action ? sstep(UNDER_SHOW, UNDER_HANDS, s.under) : 0;
    if (u > 0) {
      applyClip(h, 'set', t + this.idleOff, 0.28 * u, MASK_LEGS);
      if (ball) { const k = this.skyward(s, ball); h.addRot('spine', -0.06 * k, 0, 0); h.addRot('chest', -0.2 * k, 0, 0); }
    }
  }
  // How far up he has to look for it, under a skier (0..1).
  skyward(s, ball) { return clamp((Math.atan2(ball.y - 1.6, hyp(ball.x - this.pos.x, ball.z - this.pos.z)) - 0.55) / 0.6, 0, 1) * sstep(0, 0.4, s.under); }
  // Every frame, posed or not: where he is, his turn and stride, how far down into his set he is.
  move(dt, s, ctx) {
    this.pos.set(s.x, 0, s.z);
    this.speed = s.speed;
    this.turnToward(s.face, dt, 12);                 // (the logic turns him at a body's pace: Fielding f.yaw)
    this.gait(dt);
    // (set as the ball is bowled; over the stumps waiting for a throw, part way: gloves up, knees a little bent)
    // (each man gets down in his own time, a little before or after the next: the field never drops as one)
    this._dlv = ctx.delivering ? (this._dlv || 0) + dt : 0;
    this._live = clamp(this._live + (ctx.ball && ctx.live ? dt / 0.3 : -dt / 1.2), 0, 1);
    const lag = this.keeper ? 0 : 0.35 * hash01(this.seed, 3.3);
    const wantReady = (s.state === 'set' || s.state === 'walkin' || s.state === 'ready') && ctx.delivering && this._dlv >= lag ? 1 : s.await && this.speed < 1.2 ? (this.keeper ? 0.32 : 0.45) : 0;
    const r0 = this.ready;
    this.ready += clamp(wantReady - this.ready, -dt * 3, dt * 4);
    this._rdv = dt > 0 ? (this.ready - r0) / dt : 0;        // (how fast he is going down into it / coming up: the split step's hop)
  }
  // The pose LOD's frame (FieldView): moved every frame; a keypose made for time tk (null:
  // none this frame, the one between shown), its stride as it will be then.
  lodFrame(dt, s, ctx, tk, lctx) {
    this.move(dt, s, ctx);
    this._hd = this.heading;
    const t = ctx.t;
    if (tk === null) { this.apply(); this.walkOff(dt, false, 0, 0); this.lodShow(t); return; }
    this.lodBefore(t, dt);
    // (his stride and how far down into his set he is, as they will be then)
    const ph = this.phase, rd = this.ready, dl = this._dlv, ahead = tk - t;
    if (ahead > 0) { this.move(ahead, s, ctx); this.G.ahead = ahead; }
    this.pos.set(s.x, 0, s.z); this.heading = this._hd;
    lctx.t = tk; lctx.ball = ctx.ball; lctx.delivering = ctx.delivering; lctx.cam = ctx.cam; lctx.others = ctx.others;
    this._keying = true;
    this.pose(Math.max(1e-4, tk - (this._poseT ?? t - dt)), s, lctx, dt);
    this._keying = false;
    this.phase = ph; this.ready = rd; this._dlv = dl; this.G.ahead = 0;
    this.lodKey(tk, t);
  }
  // Where the body is off its spot (dt: this frame's), and the figure put there (it stands (offX, offZ) off it as posed).
  walkOff(dt, lunging, offX, offZ) {
    const O = this.offNow(dt, lunging, offX, offZ), r = this.h.root.position;
    r.x += O.x - offX; r.z += O.z - offZ;
  }
  offNow(dt, lunging, offX, offZ) {
    const O = this.off || (this.off = { x: 0, z: 0 });
    const tx = lunging ? offX : 0, tz = lunging ? offZ : 0;
    const ex = tx - O.x, ez = tz - O.z, d = Math.sqrt(ex * ex + ez * ez), st = (lunging ? LUNGE_RATE : 1.6) * dt;
    if (d <= st) { O.x = tx; O.z = tz; } else { O.x += ex / d * st; O.z += ez / d * st; }
    // (a dive or a lunge -- fast -- never carries the body within FAST_CLEAR of your eye: playerSpace.js; a
    // man already that near dives where he stands; not the keeper, who stands behind you and must reach the ball)
    const e = this.keeper ? null : this._cam;
    if (e && (O.x !== 0 || O.z !== 0)) {
      const bx = this.pos.x - e.x, bz = this.pos.z - e.z, b2 = bx * bx + bz * bz, R2 = FAST_CLEAR * FAST_CLEAR;
      if (b2 < R2) { O.x = O.z = 0; }
      else {
        const a = O.x * O.x + O.z * O.z, bo = 2 * (bx * O.x + bz * O.z), c = b2 - R2, disc = bo * bo - 4 * a * c;
        if (bo < 0 && disc > 0) { const k = (-bo - Math.sqrt(disc)) / (2 * a); if (k < 1) { O.x *= k; O.z *= k; } }
      }
    }
    return O;
  }
  // Calm enough for the pose LOD: nothing to do with the ball, no reaction, standing or on his way at a jog.
  calm(s, ctx) {
    return !s.action && !s.leap && !(s.meet >= 0) && !s.await && !s.huddle && !s.armsUp && !s.ceremony && CALM_STATES[s.state] === 1 && s.speed < ANIM_LOD.calmSpeed
      && !(this.keeper && (ctx.ball || ctx.delivering)) && this._moodW < 0.01 && this._hw < 0.001;
  }
  // Full length in a dive (k as poseDive): the trunk down on the turf, not
  // propped up on the lower leg; the legs bend to stay out of the ground.
  lieDown(k) {
    const h = this.h, w = sstep(0.3, 0.42, k) * (1 - sstep(0.62, 0.78, k));
    if (w < 0.01) return;
    h.update();
    // The body lies with whatever of the trunk is lowest -- the chest, or
    // (rolled on his side) a shoulder -- on the turf: not held over it, and
    // not through it (the ground guard would then lift the whole body off).
    const body = h._lieIdx || (h._lieIdx = LIE_BONES.map((n) => h.boneList.indexOf(h.bones[n])));
    const low = h.lowest(body);
    if (Math.abs(low - LIE_Y) > 1e-3) h.bones.hips.position.y -= (low - LIE_Y) / h.root.scale.y * (low < LIE_Y ? 1 : w);
    h.update(); h.clearFoot('L'); h.clearFoot('R');
    h.update(); h.clearHand('L'); h.clearHand('R');
  }

  // Seconds of the authored throw after the release (at the follow-through rate).
  throwTail() { const c = clipInfo('throw'); return (c.dur - c.events.release) / THROW_FOLLOW; }
  // (Also far away: without the IK a crouch would put the feet through the turf.)
  plant(halfWidth, flat) {
    const h = this.h, drop = h.hipsRest.y - h.bones.hips.position.y;
    const deep = this.keeper ? clamp((drop - 0.06) / 0.3, 0, 1) : 0;
    if (deep > 0.001) { this.keeperSquat(halfWidth, deep); return; }
    this.footWorld(_a, halfWidth, 0.03);
    this.footWorld(_b, -halfWidth, -0.01);
    plantFeet(this.h, _a, _b, this.forward(_c).multiplyScalar(0.6), heelFor(this.h));
    void flat;
  }
  // The wicketkeeper's crouch: down on his haunches, feet a little wider than
  // the shoulders with the toes turned out, knees out over the toes (not
  // forward onto the turf), up on the balls of the feet, hips back over the
  // heels. deep: 0 (standing) .. 1 (full crouch).
  keeperSquat(halfWidth, deep) {
    const h = this.h, sc = h.root.scale.y;
    h.bones.hips.position.z -= 0.09 * deep;
    h.update();
    this.forward(_fwd); _left.set(_fwd.z, 0, -_fwd.x);
    const hw = halfWidth + 0.08 * deep, toe = 0.55 * deep, heel = Math.max(heelFor(h), 0.075 * deep);
    const pitch = Math.asin(Math.min(0.9, heel / (h.toeLength || 0.2)));
    h.root.getWorldQuaternion(_q2);
    for (const [side, sg] of SIDE_SG) {
      this.footWorld(_a, sg * hw, side === 'L' ? 0.02 : -0.02);
      _a.y += (h.ankleHeight + heel) * sc;
      h.worldPos(nm('knee', side), _c).addScaledVector(_fwd, 0.45).addScaledVector(_left, sg * 0.6 * deep);
      h.ikLeg(side, _a, _c);
    }
    for (const [side, sg] of SIDE_SG) {
      _q.copy(_q2).multiply(_kq.setFromAxisAngle(_up, sg * toe)).multiply(_kq2.setFromAxisAngle(_xAx, pitch));
      h.setWorldQuat(nm('ankle', side), _q);
    }
  }
  // The keeper's gloves together in front of him, low between his knees (w: how much).
  glovesFront(w) {
    if (w <= 0.001) return;
    const h = this.h, Q = this._gs.q, B = h.bones;
    ARMS6.forEach((n, i) => Q[i].copy(B[n].quaternion));
    h.update();
    this.forward(_fwd);
    const hy = h.worldPos('hips', _c).y;
    _e.copy(h.root.position).addScaledVector(_fwd, 0.42).setY(Math.max(0.3, hy - 0.05));
    this.reachBoth(_e, 1);
    if (w < 1) ARMS6.forEach((n, i) => { _q.copy(B[n].quaternion); B[n].quaternion.copy(Q[i]).slerp(_q, w); });
  }
  reachBoth(target, amt) {
    const h = this.h;
    target = _reach.copy(target);
    target.y = Math.max(target.y, WRIST_MIN * h.root.scale.y);    // (a ball at the turf: the hand on it, not in it)
    // Gloves never inside a set of stumps (gathering beside them): out to this side of them.
    for (const sz of STUMP_ZS) {
      if (Math.abs(target.x) < 0.2 && Math.abs(target.z - sz) < 0.12 && target.y < PITCH.stumpHeight + 0.05) target.z = sz + (this.pos.z >= sz ? 0.12 : -0.12);
    }
    h.update();
    this.forward(_fwd);
    _left.set(_fwd.z, 0, -_fwd.x);                    // figure's left (+X local)
    const pole = h.worldPos('chest', _c).addScaledVector(_fwd, -0.4).add(_d.set(0, -0.6, 0));
    _a.copy(target).addScaledVector(_left, 0.045 * amt);
    h.ikArm('L', _a, _b.copy(pole).addScaledVector(_left, 0.6));
    _a.copy(target).addScaledVector(_left, -0.045 * amt);
    h.ikArm('R', _a, _b.copy(pole).addScaledVector(_left, -0.6));
  }
  // Both hands up to where a catch he is under will come down (s.ux, s.uy, s.uz), by w; not for one
  // coming down behind him (he takes that over his shoulder: the catch's own reach does it).
  // (where the ball will come down can be right over his feet -- he stood where it lands: the hands go out
  // in front of the face / chest on its line, where a catcher's are, not into his own body; one coming down
  // well behind him is left to the turn or the over-the-shoulder take)
  handsUnder(s, w, ball = null) {
    this.forward(_fwd);
    if ((s.ux - this.pos.x) * _fwd.x + (s.uz - this.pos.z) * _fwd.z < -0.5) {
      // coming down behind him: standing, he is turning to it (his hands wait); on the run, he takes it over his
      // shoulder -- both hands out in front, a basket at chest height, his head turned back to the ball
      if (this.speed < 1.5) return;
      _e.set(this.pos.x + _fwd.x * 0.45, 1.25 * this.h.root.scale.y, this.pos.z + _fwd.z * 0.45);
    } else this.inFront(_e.set(s.ux, s.uy, s.uz), 0.32);
    // (over its last moments the hands go to meet the ball itself -- where it really is, a little off the
    // predicted line -- and close round it, into the chest if that is where it is coming)
    const k = ball && s.under < 0.2 ? sstep(0.2, 0.04, s.under) : 0;
    if (k > 0) { this.palmsAt(this.bent(this.inFront(_e2v.set(ball.x, Math.max(0.9, Math.min(ball.y, s.uy + 0.25)), ball.z), PALM_AHEAD), 1 - sstep(0.1, 0.0, s.under))); _e.lerp(_e2v, k); }
    this.reachBlend(_e, w);
  }
  // p brought in to no more than CATCH_BEND from the chest (the elbows bent, the hands in front of the chest
  // or face, waiting for it): they go out to meet the ball as it arrives and give with it, back in to the
  // chest -- not held out at the end of straight arms (REVIEW16 C1).
  // (by k: 0 -- reached right out to it, at the moment the ball meets the hands; then they give, in toward the chest)
  bent(p, k = 1) {
    if (k <= 0) return p;
    const h = this.h;
    h.update();
    h.worldPos('chest', _d);
    const dx = p.x - _d.x, dy = p.y - _d.y, dz = p.z - _d.z, l = Math.sqrt(dx * dx + dy * dy + dz * dz), m = CATCH_BEND * h.root.scale.y;
    if (l > m) { const f = 1 - k + k * m / l; p.x = _d.x + dx * f; p.y = _d.y + dy * f; p.z = _d.z + dz * f; }
    return p;
  }
  // The wrists for the palms to be at p (the ball): a hand's length back from it toward the chest.
  palmsAt(p) {
    const h = this.h;
    h.update();
    h.worldPos('chest', _d);
    const dx = p.x - _d.x, dy = p.y - _d.y, dz = p.z - _d.z, l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, k = PALM_IN * h.root.scale.y / l;
    p.x -= dx * k; p.y -= dy * k; p.z -= dz * k;
    return p;
  }
  // A point for both hands near p: at least `ahead` m in front of him (and within 0.4 m to either side).
  inFront(p, ahead) {
    this.forward(_fwd);
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z, f = dx * _fwd.x + dz * _fwd.z, l = clamp(dx * _fwd.z - dz * _fwd.x, -0.4, 0.4);
    const fa = Math.max(ahead, f);
    p.x = this.pos.x + _fwd.x * fa + _fwd.z * l; p.z = this.pos.z + _fwd.z * fa - _fwd.x * l;
    return p;
  }
  // Both hands to target, by w of the way from where the pose has them.
  reachBlend(target, w) {
    const B = this.h.bones, Q = this._gs.q;
    for (let i = 0; i < ARMS6.length; i++) Q[i].copy(B[ARMS6[i]].quaternion);
    this.reachBoth(target, 1);
    if (w < 1) for (let i = 0; i < ARMS6.length; i++) { const b = B[ARMS6[i]].quaternion; _q.copy(b); b.copy(Q[i]).slerp(_q, w); }
  }
  handsToChest() {
    const h = this.h;
    h.update();
    // (Own vector: reachBoth() reuses the shared temporaries for the elbow pole.)
    const target = h.worldPos('chest', _hold).addScaledVector(this.forward(_fwd), 0.3).add(_d.set(0, -0.08, 0));
    this.reachBoth(target, 0.6);
  }
}

// The gloves sweep the bails off from above: wrists this far over the top of
// the stumps, so the ball in the glove (a hand's length below the wrist) clips the bails, not the stumps.
const BAILS_SWEEP = 0.15;
const ARMS6 = ['shoulderL', 'elbowL', 'handL', 'shoulderR', 'elbowR', 'handR'];
const _kq = new THREE.Quaternion(), _kq2 = new THREE.Quaternion(), _xAx = new THREE.Vector3(1, 0, 0);
// Lying in a dive: these rest on the turf (hands and boots are kept on top of it separately).
const LIE_BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR'];
const LIE_Y = 0.015;
const GRIP_TURN = 0.2;               // rad a frame: the fastest the fist turns about the handle
const KEEP_LOW = 0.75;               // the keeper's crouch as the ball comes (poseReady depth)
const LUNGE_RATE = 7;                // m/s: the fastest a diving / lunging body comes off its spot
const WRIST_MIN = 0.1;               // wrist above the turf when a hand reaches down (the glove is under it)
const THROW_LEAD = 0.47;            // the logic starts the throw this long before the ball leaves the hand
const THROW_FOLLOW = 1.3;           // follow-through playback rate
const UNDER_SHOW = 1.6, UNDER_HANDS = 0.45;   // s before a judged catch comes down: he starts to get set / his hands are up
const PALM_AHEAD = 0.14;            // m: the ball taken no nearer his chest than this (one coming onto it is cradled there)
const CATCH_BEND = 0.5;             // m: the farthest from his chest a caught ball is taken (actors bent)
const PALM_IN = 0.08;               // m: wrist to the middle of the palm, for the ball to land in the palms (palmsAt)
const UNDER_LATE = 0.5;             // s: arriving on the move, his hands come up from this late (up by 0.25 s)
// Over the clip's low, wide legs: leaning in, eyes up, hands out in front
// ready to move either way (local x / z rotations, slerped in).
const READY_TOP = [['spine', 0.36, 0], ['chest', 0.12, 0], ['neck', -0.22, 0], ['head', -0.18, 0],
  ['shoulderL', -0.62, 0.2], ['shoulderR', -0.62, -0.2], ['elbowL', -0.75, 0], ['elbowR', -0.75, 0], ['handL', 0, 0], ['handR', 0, 0]];
const _e2 = new THREE.Euler();

// ---------------------------------------------------------------- bowler
// Delivery actions keyed on u = time relative to release (s). Two styles:
//   pace — leaping bound, side-on back-foot landing, long stride onto a braced
//          front leg, front arm pulled down, the trunk flexing laterally (so the
//          bowling shoulder rides high) then forward through the ball, and a
//          long, decelerating run-off away from the pitch.
//   spin — a little hop, more open, a short stride onto the front foot, a tall,
//          slower arm, then a pivot over the front foot with the back leg coming
//          round, the arm finishing across the body and a couple of steps.
// feet: planted steps [side, land u, lift u, x, z (m, ahead of the root where it
// lands), toe yaw]; the legs are IK'd to them so nothing slides.
const BOWL = {
  pace: {
    hipsY: [[-0.38, -0.035], [-0.31, -0.085], [-0.14, -0.08], [0, -0.01], [0.16, -0.06], [0.32, -0.12], [0.55, -0.07], [0.9, -0.04]],
    hipsYaw: [[-0.66, 0], [-0.45, -0.95], [-0.24, -1.05], [-0.03, -0.27], [0, -0.25], [0.3, 0.35], [0.9, 0.05]],
    spine: [[-0.62, 0.1], [-0.38, -0.16], [-0.14, -0.04], [0, 0.22], [0.22, 0.8], [0.55, 0.45], [0.9, 0.14]],
    roll: [[-0.62, 0], [-0.3, 0.05], [-0.1, -0.12], [0, -0.3], [0.2, -0.1], [0.5, 0]],
    chest: [[-0.62, 0], [-0.45, -0.45], [-0.2, -0.4], [-0.1, -0.5], [0, 0.35], [0.3, 0.45], [0.9, 0.05]],
    // (off his left leg, the right knee up and leading; the left comes through past it, up and out to the front foot's landing.
    // After the ball the back leg folds up behind him, heel high, and drives through to land in front)
    hipL: [[-0.66, 0.45], [-0.52, -0.75], [-0.4, -1.35], [-0.2, -0.6], [0, -0.35], [0.18, 0.36], [0.34, 0.3]],
    kneeL: [[-0.66, 0.35], [-0.53, 1.45], [-0.4, 1.1], [-0.2, 0.06], [0.06, 0.1], [0.14, 0.45], [0.24, 0.95], [0.34, 1.2]],
    hipR: [[-0.66, -0.55], [-0.54, -0.62], [-0.38, 0.05], [-0.2, 0.5], [-0.05, 0.6], [0.2, -0.88], [0.27, -0.8], [0.33, -0.45]],
    kneeR: [[-0.66, 1.0], [-0.54, 0.95], [-0.38, 0.35], [-0.2, 0.6], [0.08, 1.7], [0.17, 1.45], [0.27, 0.5], [0.33, 0.3]],
    // (the front arm pulled down through the release and on past the hip, out from the body: the bowling
    // arm finishes across the front of him on its own -- folded in front of the waist, the two hands met there
    // through the whole follow-through and run-off, as if clasped)
    shL: [[-0.62, -0.3], [-0.45, -2.6], [-0.2, -2.95], [0, -0.75], [0.15, 0.3], [0.32, 0.6], [0.6, 0.35], [0.9, 0.1]],
    shLz: [[-0.62, 0.1], [-0.2, 0.18], [0.05, 0.22], [0.3, 0.32], [0.6, 0.2], [0.9, 0.1]],
    elL: [[-0.62, -0.5], [-0.45, -0.2], [-0.15, -0.3], [0.05, -1.5], [0.25, -0.85], [0.5, -0.7], [0.9, -0.6]],
    shR: [[-0.62, -0.4], [-0.5, -0.7], [-0.38, 0.0], [-0.3, 0.6], [-0.2, 0.9], [0.08, 5.0], [0.16, 5.55], [0.3, 5.75], [0.9, 6.25]],
    shRz: [[-0.62, -0.1], [0.08, -0.05], [0.25, 0.75], [0.5, 0.55], [0.9, 0.05]],
    elR: [[-0.62, -1.4], [-0.5, -1.8], [-0.38, -0.9], [-0.3, -0.15], [0.3, -0.15], [0.9, -0.4]],
    // Straight-arm circle round the shoulder (psi from vertical, + toward the batter).
    // (v0, v1: the arm's speed at the start of the circle and at the release, as multiples of its mean through
    // it -- a whip, fastest as the ball leaves the hand; wd: how hard it slows after)
    arm: { u0: -0.34, u1: 0.16, psi0: -2.75, v0: 0.6, v1: 3, wd: 78, psiR: 0.22 },
    // (the step after release lands under where the hips will be half-way through it, so his weight
    // goes over it and on, not past a foot left behind; he runs on through the follow-through,
    // carrying his speed off the pitch, and eases up over the run-off)
    feet: [['R', -0.38, -0.2, -0.04, 0.02, -1.4, 0.16], ['L', -0.14, 0.16, -0.1, 0.42, -0.15], ['R', 0.33, 0.6, 0.0, 0.24, 0.15, 0.1]],
    // leap: his left foot leaves the turf; ft: all of him in the run-off; gaitAt: his legs are (the step after the ball is down)
    leap: -0.66, ft: 0.9, gaitAt: 0.34, post: 0.32, decel: 0.85,
  },
  spin: {
    hipsY: [[-0.36, -0.03], [-0.29, -0.065], [-0.16, -0.06], [0, 0.0], [0.18, -0.05], [0.4, -0.08], [0.75, -0.03]],
    hipsYaw: [[-0.62, 0], [-0.45, -0.75], [-0.2, -0.85], [0, -0.15], [0.25, 0.5], [0.5, 0.75], [0.75, 0.4]],
    spine: [[-0.62, 0.08], [-0.36, -0.05], [-0.15, 0.0], [0, 0.14], [0.22, 0.5], [0.5, 0.35], [0.75, 0.1]],
    roll: [[-0.62, 0], [-0.3, 0.04], [-0.1, -0.1], [0, -0.22], [0.25, -0.05], [0.5, 0]],
    chest: [[-0.62, 0], [-0.45, -0.35], [-0.2, -0.3], [0, 0.25], [0.3, 0.45], [0.75, 0.15]],
    hipL: [[-0.57, 0.35], [-0.46, -0.4], [-0.36, -0.85], [-0.2, -0.45], [0, -0.3], [0.27, 0.3], [0.4, 0.25]],
    kneeL: [[-0.57, 0.3], [-0.47, 1.35], [-0.36, 0.6], [-0.2, 0.12], [0.14, 0.14], [0.28, 0.45], [0.4, 0.9]],
    hipR: [[-0.57, -0.4], [-0.47, -0.45], [-0.36, 0.05], [-0.2, 0.35], [-0.03, 0.45], [0.22, -0.62], [0.3, -0.62], [0.36, -0.4]],
    kneeR: [[-0.57, 0.8], [-0.47, 0.75], [-0.36, 0.3], [-0.2, 0.45], [0.1, 1.5], [0.2, 1.35], [0.31, 0.5], [0.36, 0.3]],
    shL: [[-0.62, -0.55], [-0.45, -2.3], [-0.2, -2.65], [0, -1.0], [0.2, 0.2], [0.4, 0.4], [0.75, 0.1]],
    shLz: [[-0.62, -0.15], [-0.45, 0.1], [-0.2, 0.15], [0.05, 0.2], [0.3, 0.3], [0.75, 0.1]],
    elL: [[-0.62, -1.6], [-0.45, -0.4], [-0.15, -0.3], [0.05, -1.4], [0.3, -0.9], [0.75, -0.5]],
    shR: [[-0.62, -0.55], [-0.48, -0.9], [-0.38, -0.2], [-0.3, 0.5], [-0.2, 0.8], [0.08, 4.35], [0.18, 4.8], [0.35, 5.5], [0.75, 6.2]],
    shRz: [[-0.62, 0.15], [-0.48, 0.0], [0.08, -0.05], [0.35, 0.65], [0.75, 0.1]],
    elR: [[-0.62, -1.7], [-0.48, -1.9], [-0.38, -1.0], [-0.3, -0.2], [0.3, -0.35], [0.75, -0.4]],
    arm: { u0: -0.36, u1: 0.18, psi0: -2.6, v0: 0.7, v1: 2, wd: 40, psiR: 0.12 },
    feet: [['R', -0.36, -0.17, -0.03, 0.02, -1.05, 0.14], ['L', -0.16, 0.28, -0.08, 0.32, -0.25, 0.12], ['R', 0.36, 0.7, 0.05, 0.12, 0.3, 0.1]],
    leap: -0.57, ft: 0.75, gaitAt: 0.37, post: 0.6, decel: 1.2,
    // the finger-spinner's wrist: cocked back, then the flick through the release (handR about x)
    wrist: [[-0.62, 0], [-0.25, -0.35], [0, 0.35], [0.2, 0.45], [0.75, 0.1]],
  },
};
// The other actions, as changes to those two:
//   medium — a seamer who hits the crease rather than leaping at it: a lower,
//            shorter bound, the front arm not as high, less of a fall away.
//   leg    — the wrist-spinner: more side-on and a bigger turn of the trunk
//            through the ball, the bowling arm finishing well across, the
//            wrist cocked right back and flicked through hard.
BOWL.medium = {
  ...BOWL.pace,
  hipsY: [[-0.38, -0.035], [-0.31, -0.075], [-0.14, -0.07], [0, -0.01], [0.16, -0.05], [0.32, -0.1], [0.55, -0.06], [0.9, -0.04]],
  hipL: [[-0.62, 0.42], [-0.5, -0.6], [-0.39, -1.1], [-0.2, -0.55], [0, -0.35], [0.18, 0.34], [0.34, 0.3]],
  kneeL: [[-0.62, 0.35], [-0.5, 1.25], [-0.39, 0.9], [-0.2, 0.06], [0.06, 0.1], [0.14, 0.42], [0.24, 0.9], [0.34, 1.1]],
  hipR: [[-0.62, -0.5], [-0.51, -0.55], [-0.38, 0.05], [-0.2, 0.5], [-0.05, 0.55], [0.2, -0.82], [0.27, -0.75], [0.33, -0.45]],
  kneeR: [[-0.62, 0.95], [-0.51, 0.9], [-0.38, 0.35], [-0.2, 0.55], [0.08, 1.6], [0.17, 1.4], [0.27, 0.48], [0.33, 0.3]],
  shL: [[-0.62, -0.3], [-0.45, -2.35], [-0.2, -2.7], [0, -0.8], [0.15, 0.25], [0.32, 0.5], [0.6, 0.3], [0.9, 0.1]],
  spine: [[-0.62, 0.1], [-0.38, -0.1], [-0.14, -0.02], [0, 0.2], [0.22, 0.66], [0.55, 0.38], [0.9, 0.12]],
  roll: [[-0.62, 0], [-0.3, 0.04], [-0.1, -0.08], [0, -0.2], [0.2, -0.06], [0.5, 0]],
  leap: -0.62, post: 0.5, decel: 1.3,
};
BOWL.leg = {
  ...BOWL.spin,
  hipsYaw: [[-0.62, 0], [-0.45, -0.9], [-0.2, -1.0], [0, -0.2], [0.25, 0.6], [0.5, 0.9], [0.75, 0.45]],
  chest: [[-0.62, 0], [-0.45, -0.45], [-0.2, -0.42], [0, 0.32], [0.3, 0.6], [0.75, 0.2]],
  spine: [[-0.62, 0.08], [-0.36, -0.06], [-0.15, 0.0], [0, 0.18], [0.22, 0.6], [0.5, 0.4], [0.75, 0.12]],
  shRz: [[-0.62, 0.15], [-0.48, 0.0], [0.08, -0.05], [0.35, 0.85], [0.75, 0.15]],
  elL: [[-0.62, -1.6], [-0.45, -0.25], [-0.15, -0.2], [0.05, -1.5], [0.3, -0.95], [0.75, -0.5]],
  wrist: [[-0.62, 0], [-0.3, -0.75], [-0.08, -0.85], [0.04, 0.55], [0.2, 0.8], [0.75, 0.15]],
  wristY: [[-0.62, 0], [-0.25, 0.5], [0, -0.6], [0.3, -0.4], [0.75, 0]],
};
// Its two arms alone, the left u s from the ball's going and the right v, mixed in by l and r (viewModes.js: yours, on a monitor).
const ACTION = { fast: BOWL.pace, medium: BOWL.medium, offspin: BOWL.spin, legspin: BOWL.leg };
export function actionArms(h, kind, u, v, l, r) {
  const B = ACTION[kind] || BOWL.pace, b = h.bones;
  if (l > 0) { turnTo(b.shoulderL, flow(B.shL, u), 0, flow(B.shLz, u), l); turnTo(b.elbowL, flow(B.elL, u), 0, 0, l); }
  if (r > 0) { turnTo(b.shoulderR, flow(B.shR, v), 0, flow(B.shRz, v), r); turnTo(b.elbowR, flow(B.elR, v), 0, 0, r); turnTo(b.handR, B.wrist ? flow(B.wrist, v) : 0, B.wristY ? flow(B.wristY, v) : 0, 0, r); }
}
function turnTo(b, x, y, z, w) { b.quaternion.slerp(_q2.setFromEuler(_eu.set(x, y, z)), w); }
const BALL_OFF = 0.06;                  // ball centre beyond the wrist joint (model units; see Actor.handPos)
const _gaze = new THREE.Vector3(0, 0.7, 0);
const _T = new THREE.Vector3(), _W = new THREE.Vector3(), _pl = new THREE.Vector3(), _q2 = new THREE.Quaternion(), _eu = new THREE.Euler();

export class BowlerActor extends Actor {
  constructor(scene, opts) {
    super(scene, { headgear: 'bare', ...opts });
    this.home = new THREE.Vector3(0.75, 0, -31);
    this.place(this.home.x, this.home.z, 0);
    this.run = null;
    this.snap = null;
    this.style = BOWL.pace;
    this.side = 1;
    this.hand = 'R';                   // the one he bowls with
    this.bowls = true;
    this.state = 'idle';
    this._knees = { L: null, R: null };
    // (what the frame code sets later, declared now as it was -- unset -- so every bowler has one shape)
    this.next = undefined; this.hurry = undefined; this._fkLeg = undefined; this._fkA = undefined; this._ikA = undefined;
    this._footIdx = undefined; this._fkArm = undefined; this._wb = undefined; this.obstacles = undefined;
  }

  // Plan the run-up so the ball in the bowling hand passes through `releasePos`
  // `dur` s after it starts. kind: 'long' | 'medium' (seamers / quicks) |
  // 'short' (spinners). Nothing that can be seen is changed: the figure is
  // posed to take the measurements and put back as it was.
  // left: a left-armer. His run-up and delivery are the right-armer's in a mirror: everything of the run (its line, the
  // release, how wide he swings) is worked out over there, x turned round, and mirrored() turns what is seen back.
  planRunup(releasePos, kind = 'long', left = false) {
    const h = this.h, m = left ? -1 : 1, relX = m * releasePos.x;
    const keep = { snap: h.snapshot(), pos: this.pos.clone(), heading: this.heading, scale: h.root.scale.x, run: this.run, style: this.style, side: this.side,
      rp: h.root.position.clone(), rq: h.root.quaternion.clone() };
    const st = this.style = kind === 'leg' ? BOWL.leg : kind === 'short' ? BOWL.spin : kind === 'medium' ? BOWL.medium : BOWL.pace;
    const vTop = { long: 6.4, medium: 5.2, short: 3.3, leg: 3.0 }[kind] || 6.4;
    const psiR = st.arm.psiR;
    // Measure the shoulder at the release pose with the root at the origin.
    this.run = null;
    h.root.scale.setScalar(h.baseScale);
    this.heading = 0;
    this.pos.set(0, 0, 0);
    this.poseDelivery(0);
    this.apply();
    h.update();
    const S = h.worldPos('shoulderR', new THREE.Vector3());
    const E = h.worldPos('elbowR', new THREE.Vector3());
    const H = h.worldPos('handR', new THREE.Vector3());
    // Shoulder → ball with an (almost) straight arm, at the base scale.
    const reach1 = 0.985 * (S.distanceTo(E) + E.distanceTo(H)) + BALL_OFF * h.baseScale;
    const reachY = S.y + reach1 * Math.cos(psiR);
    const scale = clamp(releasePos.y / reachY, 0.92, 1.12);
    // Anything still out of reach: up onto the toes of the braced front leg.
    const lift = clamp(releasePos.y - reachY * scale, 0, 0.12);
    h.root.scale.setScalar(h.baseScale * scale);
    const reach = reach1 * scale;
    const rootX = relX - S.x * scale;
    const rootZ = releasePos.z - (S.z * scale + reach * Math.sin(psiR));
    // Speed profile → position table.
    // (the approach: still gathering speed all the way to the crease -- quick at first, easing as he nears
    // his top speed, which he reaches as he leaps into the bound -- not a jog held from half-way: the
    // power p keeps the distance covered, so the mark and the release are where they were)
    // He has measured it out, as bowlers do: that much longer or shorter (a step at the most) that he sets off on the foot, from the way he
    // stands on his mark, that brings his left one down to leave the turf as he leaps, in the strides he has at that speed.
    const sc = h.baseScale * scale, lay = (dur) => {
      const N = 240, prof = new Array(N + 1), cycles = new Float64Array(N + 1), T = dur - 0.62, pAcc = 2 * T / Math.min(1.3, dur * 0.5) - 1, du = (dur + 1.2) / N;
      const vAt = (u) => {                       // u = time relative to release
        if (u < -0.62) { const x = clamp((u + dur) / T, 0, 1); return vTop * (1 - (1 - x) ** pAcc) + 0.6; }
        if (u < 0) return mix(vTop, vTop * 0.53, sstep(-0.62, 0, u));
        return vTop * 0.53 * (1 - st.post * sstep(0, st.ft, u));
      };
      for (let i = 0, z = 0; i <= N; i++) { const u = i * du - dur; prof[i] = { u, z }; z += vAt(u + du / 2) * du; }
      // (strides from each of those moments to his leap)
      for (let i = N - 1; i >= 0; i--) { const u = prof[i].u; if (u < st.leap) { const v = vAt(u + du / 2) / sc; cycles[i] = cycles[i + 1] + Math.min(du, st.leap - u) * v / strideOf(v, 1); } }
      // dv/dt of the approach (m/s^2), for the lean that goes with it
      return { dur, prof, cycles, vAt, aAt: (u) => (u < -0.62 ? vTop * pAcc * (1 - clamp((u + dur) / T, 0, 1)) ** (pAcc - 1) / T : 0) };
    };
    const least = { long: 2.7, medium: 2.3, short: 1.7, leg: 1.6 }[kind] || 2.7, down = strideDown(vTop / sc);
    let way = lay(least);
    for (let n = 0; n < 2; n++) { const over = this.strides(way, down, sc, left ? MARK_R : MARK_L, left ? MARK_L : MARK_R).over; way = lay(way.dur - over * (way.dur + st.leap) / way.cycles[0]); }
    const run = this.run = { t0: 0, tr: way.dur, ...way, rootX, reach, lift: lift / sc, released: false, gait: false, style: st, scale: sc, down,
      kind, left, m, rel: { x: releasePos.x, y: releasePos.y, z: releasePos.z } };
    const z0 = this.zAt(0);
    for (const p of run.prof) p.z += rootZ - z0;
    this.side = run.side = relX < 0 ? -1 : 1;
    run.wide = 0; run.wide2 = 0;
    run.wide = this.stumpClearance(-0.62, -0.1, wideAt, 0.4);
    run.wide2 = this.stumpClearance(-0.14, 0.2, wide2At, 0.08);
    // put the figure back as it was
    this.run = keep.run; this.style = keep.style; this.side = keep.side;
    this.pos.copy(keep.pos); this.heading = keep.heading;
    h.root.scale.setScalar(keep.scale);
    h.blendFrom(keep.snap, 0);
    h.root.position.copy(keep.rp); h.root.quaternion.copy(keep.rq);
    h.update();
    return run;
  }

  // His left foot is the one that leaves the turf as he leaps: which one he sets off on for that (aL, aR: how far ahead of him they stand), and how
  // much of a stride too long (+) or too short his way there is then.
  strides(way, down, sc, aL, aR) {
    const v = way.vAt(-way.dur) / sc, over = (left) => { const k = way.cycles[0] - down + offPhase(left, left ? aR : aL, v) / TAU; return k - Math.round(k); };
    const l = over(true), r = over(false), left = Math.abs(l) < Math.abs(r);
    return { left, over: left ? l : r };
  }
  // (what is still over, he takes in drawing his strides out or shortening them a little, all the way in: G.len)
  toLeap(u) {
    const r = this.run, G = this.G, C = r.cycles, f = clamp((u + r.dur) / (r.dur + 1.2), 0, 1) * (C.length - 1), i = Math.min(Math.floor(f), C.length - 2);
    const left = C[i] + (C[i + 1] - C[i]) * (f - i);
    if (G.on <= 0 || left < 0.3) return;
    let part = r.down - this.phase / TAU; part -= Math.floor(part);
    const n = part + Math.max(0, Math.round(left / G.len - part));
    if (n > 0.2) G.len = clamp(left / n, 0.84, 1.2);
  }
  // That joint k of the way to these turns.
  easeRot(name, x, y, z, k) { const b = this.h.bones[name]; _e2.set(x, y, z); _q.setFromEuler(_e2); b.quaternion.slerp(_q, k); }
  // (a left-armer's run-up is made in a mirror: his stance turned round there, for him to stand as he does)
  stance(t) { super.stance(t); if (this.inMirror) this.h.mirrorPose(); }

  // The next ball will be bowled from this run-up: he walks to the top of it
  // (his mark) and turns to face the batter. The session starts the run-up
  // once he is there (atMark()).
  setMark(releasePos, kind = 'long', left = false) {
    this.next = this.planRunup(releasePos, kind, left);
    this.home.set(this.next.m * this.next.rootX, 0, this.next.prof[0].z);
    if (this.state === 'idle') this.state = 'walkback';
  }
  atMark() {
    const G = this.G;                          // (there, facing the batter, and standing: both feet down)
    return this.state === 'idle' && hyp(this.home.x - this.pos.x, this.home.z - this.pos.z) < 0.4 && Math.abs(angDiff(this.heading, 0)) < 0.12 && G.on <= 0 && G.feet[0].held && G.feet[1].held;
  }

  // Start the run-up: the ball in the bowling hand passes through `releasePos`
  // at `t + duration`. He should be standing on his mark (setMark() / atMark());
  // if he is not (nobody waited for him) he is stood there.
  startRunup(t, releasePos, kind = 'long', left = false) {
    const h = this.h, n = this.next;
    const same = n && n.kind === kind && n.left === left && Math.abs(n.rel.x - releasePos.x) < 1e-6 && Math.abs(n.rel.y - releasePos.y) < 1e-6 && Math.abs(n.rel.z - releasePos.z) < 1e-6;
    const run = same ? n : this.planRunup(releasePos, kind, left), x = run.m * run.rootX;
    this.next = null;
    run.t0 = t; run.tr = t + run.dur; run.released = false; run.lag = 0; run.gait = false;
    this.run = run;
    this.style = run.style;
    this.side = run.m * run.side; this.hand = left ? 'L' : 'R';
    h.root.scale.setScalar(run.scale);
    const onMark = hyp(x - this.pos.x, run.prof[0].z - this.pos.z) < 0.45;
    if (!onMark) this.pos.set(x, 0, run.prof[0].z);
    run.offX = run.m * this.pos.x - run.rootX; run.offZ = this.pos.z - run.prof[0].z;       // (a little off his mark: onto his line as he goes)
    this.home.set(x, 0, run.prof[0].z);
    this.heading = 0;
    this.state = 'runup';
    this.hurry = false;
    this.G.len = 1;
    if (left) { mirrorGait(this.G); this.phase = (this.phase + Math.PI) % TAU; }
    const G = this.G, [A, B] = G.feet;
    G.way = 0; G.dir = 1;                      // (straight ahead, however he came to stand here)
    G.first = A.held && B.held ? (this.strides(run, run.down, run.scale, ahead(G, A, run.scale), ahead(G, B, run.scale)).left ? 1 : -1) : 0;
    if (!onMark) {
      // (Until the first update he stands at his mark.)
      this.cut();
      h.reset();
      this.idle(t);
      this.apply();
      h.syncShadow();
    }
  }

  // Past the stumps in the bound the leading leg swings across the body: on a
  // line close to the stumps (over the wicket with the release near the
  // middle) it would go through them. Rehearse the bound once and find how far
  // the body must swing wide (m, signed away from the stumps; WIDE_BUMP shapes
  // it over time, back on the line well before the arm comes over).
  // (A second, smaller swing around the release, wide2, for the back leg
  // coming through: small, because there the bowling arm has to reach the
  // release point from the moved shoulder.)
  stumpClearance(u0, u1, prof, cap) {
    const r = this.run, h = this.h, out = Math.sign(r.rootX) || this.side;
    let A = 0;
    for (let u = u0; u <= u1; u += 0.03) {
      this.pos.set(r.rootX, 0, this.zAt(u));
      this.poseDelivery(u);
      this.apply(this.wideOff(u), 0);
      this.plantSteps(u);
      h.update();
      for (const b of STUMP_CHECK) {
        const p = h.worldPos(b, _a);
        if (Math.abs(p.z - PITCH.bowlingStumpsZ) > 0.35) continue;
        const need = (STUMP_GAP - out * p.x) / Math.max(0.25, prof(u));
        if (need > A) A = need;
      }
    }
    return out * Math.min(cap, A);
  }
  // A left-armer: he has just been posed as his mirror image (planRunup); turned round, he and where he is. (His going, G, stays over there: inMirror.)
  mirrored() { const p = this.h.root.position; this.h.mirrorPose(); p.x = -p.x; this.pos.x = -this.pos.x; }
  get inMirror() { return this.state === 'runup' && this.run.left; }
  // (the ball in the hand he bowls with)
  handPos(out, side = this.hand) { return super.handPos(out, side); }
  wideOff(u) { const r = this.run; return (r.wide || 0) * wideAt(u) + (r.wide2 || 0) * wide2At(u); }

  zAt(u) {
    const p = this.run.prof;
    const f = clamp((u + this.run.dur) / (this.run.dur + 1.2), 0, 1) * (p.length - 1);
    const i = Math.floor(f), k = f - i;
    return p[i].z + (p[Math.min(i + 1, p.length - 1)].z - p[i].z) * k;
  }

  // Delivery-stride pose (u = time relative to release, −0.62 … ft).
  poseDelivery(u) {
    const h = this.h, B = this.style;
    h.reset();
    // (off the ground from the leap to the back foot's landing: up and down as a body goes that is in the air for that long)
    const land = B.hipsY[0][0], T = land - B.leap, x = Math.max(0, (u - B.leap) / T), y = u < land ? mix(TAKE_OFF_Y, B.hipsY[0][1], x) + G_8 * 4 * T * T * x * (1 - x) : flow(B.hipsY, u);
    h.bones.hips.position.y = h.hipsRest.y + y + (this.run ? this.run.lift * keys(LIFT, u) : 0);
    h.rot('hips', 0, flow(B.hipsYaw, u), 0);
    h.rot('spine', flow(B.spine, u), 0, flow(B.roll, u));
    h.rot('chest', 0, flow(B.chest, u), 0);
    h.rot('hipL', flow(B.hipL, u), 0, 0.05);
    h.rot('kneeL', flow(B.kneeL, u), 0, 0);
    h.rot('ankleL', flow(ANKLE_L, u), 0, 0);
    h.rot('hipR', flow(B.hipR, u), 0, -0.05 - 0.2 * sstep(-0.42, -0.22, u) * (1 - sstep(-0.08, 0.12, u)));       // (the back leg comes through a little round the side)
    h.rot('kneeR', flow(B.kneeR, u), 0, 0);
    h.rot('ankleR', flow(ANKLE_R, u), 0, 0);
    h.rot('shoulderL', flow(B.shL, u), 0, flow(B.shLz, u));
    h.rot('elbowL', flow(B.elL, u), 0, 0);
    // Bowling arm (FK outside the IK window).
    h.rot('shoulderR', flow(B.shR, u), 0, flow(B.shRz, u));
    h.rot('elbowR', flow(B.elR, u), 0, 0);
    if (B.wrist) h.rot('handR', flow(B.wrist, u), B.wristY ? flow(B.wristY, u) : 0, 0);
  }

  // Feet planted where they land (leg IK), blended in and out of the FK legs.
  // (The leg is solved onto the planted spot and its joint rotations are
  // blended in from the FK leg by w: blending the IK's target instead lets
  // the knee jump to the IK's plane the moment the plant starts or ends.)
  plantSteps(u) {
    const h = this.h, r = this.run;
    for (const [side, land, lift, fx, fz, yaw, bin] of this.style.feet) {
      // (a step after the release -- the follow-through, the body still going at a run -- is put down from above
      // and picked up straight off the turf: the leg reaches its spot while the foot is still in the air, then the
      // foot drops onto it; at the lift it rises before the leg swings on. Blended in and out as the others, it
      // skimmed the turf 7-14 cm into and out of the plant)
      const ft = land > 0 && bin > 0;
      const off = ft ? 1 - sstep(lift + 0.05, lift + 0.13, u) : 1 - sstep(lift, lift + 0.08, u);
      const w = (ft ? sstep(land - bin, land - 0.4 * bin, u) : sstep(land - (bin || 0.06), land, u)) * off;      // (bin: how long the swinging foot is taken to its spot)
      // (the foot turns to its planted angle in the air, before it lands -- a
      // back foot landing side-on is turned through the bound, not on the
      // turf -- and back again after it lifts, over a stride, not a frame)
      const wA = Math.max(w, sstep(land - 0.2, land, u) * (1 - sstep(lift, lift + 0.2, u)));
      if (wA < 0.002) continue;
      const J = LEG_J[side], fk = this._fkLeg || (this._fkLeg = J.map(() => new THREE.Quaternion()));
      J.forEach((b, i) => fk[i].copy(h.bones[b].quaternion));
      h.update();
      const fkA = h.bones[nm('ankle', side)].getWorldQuaternion(this._fkA || (this._fkA = new THREE.Quaternion()));
      _pl.set(r.rootX + fx + this.wideOff(land), h.ankleHeight * h.root.scale.y, this.zAt(land) + fz);
      // (a foot carried a long way to its spot comes in over the turf, not skimming it)
      if (ft) _pl.y += 0.5 * bin * (1 - sstep(land - 0.4 * bin, land, u)) + 0.07 * sstep(lift, lift + 0.06, u);
      else if (bin) _pl.y += 0.5 * bin * (1 - w * w * w);
      // (the knee over the toes: a pole from the planted foot's direction, not
      // from the FK knee, which crosses the hip-foot line as the leg straightens)
      const pole = h.worldPos(nm('hip', side), _c).lerp(_pl, 0.5).add(_d.set(Math.sin(yaw * 0.7) * 0.8, 0.1, Math.cos(yaw * 0.7) * 0.8));
      h.ikLeg(side, _pl, pole);
      _q2.setFromAxisAngle(_up, yaw);
      h.setWorldQuat(nm('ankle', side), _q2);
      // Out of the leg's reach (up on the toes to reach the release): the heel
      // comes up and the ball of the foot stays on the turf.
      // (only once the foot is down: in the air it is just out of reach)
      // (it comes in over the first tenth on the ground and stays through the
      // lift: a foot leaves the turf off its toes)
      const up = h.worldPos(nm('ankle', side), _a).y - _pl.y, onToes = sstep(land - 0.02, land + 0.1, u);
      if (up > 0.004 && onToes > 0) h.addRot(nm('ankle', side), Math.asin(Math.min(0.95, up / (h.toeLength * h.root.scale.y))) * onToes, 0, 0);
      this.liftFoot(side, pole, false);
      if (w < 1 || wA < 1) {
        // the solved leg blended in from the FK leg (rotations, not the target:
        // the knee would jump to the IK's plane as the plant starts or ends)
        const ikA = h.bones[nm('ankle', side)].getWorldQuaternion(this._ikA || (this._ikA = new THREE.Quaternion()));
        for (let i = 0; i < 2; i++) { _q.copy(h.bones[J[i]].quaternion); h.bones[J[i]].quaternion.copy(fk[i]).slerp(_q, w); }
        h.update();
        h.setWorldQuat(nm('ankle', side), _q.copy(fkA).slerp(ikA, wA));
        this.liftFoot(side, pole, true);
      }
    }
  }
  // The foot (or shin) under the turf: up onto it. With keepPlane the knee
  // stays in the plane it is bending in (pole only if the leg is straight);
  // without, solved with `pole` (a leg just solved with it). Humanoid.clearFoot's
  // own pole flips when the leg is nearly straight, and the knee with it.
  liftFoot(side, pole = null, keepPlane = true) {
    const h = this.h;
    h.update();
    const fi = this._footIdx || (this._footIdx = {});
    const under = h.lowest(fi[side] || (fi[side] = [nm('ankle', side), nm('knee', side)].map((n) => h.boneList.indexOf(h.bones[n]))));
    if (under >= -0.001) return;
    const hip = h.worldPos(nm('hip', side), _a), knee = h.worldPos(nm('knee', side), _b), ank = h.worldPos(nm('ankle', side), _e);
    const bend = _v1.copy(knee).sub(_v2.copy(hip).lerp(ank, 0.5));
    let P = pole;
    if (keepPlane && bend.length() > 0.06) P = _v2.copy(knee).addScaledVector(bend.normalize(), 0.5);
    else if (!P) P = _v2.copy(hip).lerp(ank, 0.5).addScaledVector(this.forward(_fwd), 0.6);
    h.bones[nm('ankle', side)].getWorldQuaternion(_q2);
    _pl.copy(ank); _pl.y -= under;
    h.ikLeg(side, _pl, P);
    h.setWorldQuat(nm('ankle', side), _q2);
  }

  // Straight-arm circle in the vertical plane through the shoulder, accelerating
  // into release; the ball (not the wrist) is placed on it, so at u = 0 it sits
  // exactly on the release point. Blended from / back to the FK arm at the ends.
  bowlingArmIK(u) {
    const r = this.run, h = this.h, A = this.style.arm;
    if (u < A.u0 || u > A.u1) return;
    // (s through the circle; its speed eases from v0 up to v1 times the mean at the release and runs on at that
    // after it, slowing by wd: the arm is fastest as the ball leaves the hand, not slowing into it)
    const D = A.psiR - A.psi0, s = 1 + u / -A.u0;
    const psi = u <= 0 ? A.psi0 + D * s * (A.v0 + s * (3 - 2 * A.v0 - A.v1 + s * (A.v0 + A.v1 - 2))) : A.psiR + D * A.v1 / -A.u0 * u - A.wd * u * u;
    const w = u === 0 ? 1 : sstep(A.u0, A.u0 + 0.16, u) * (1 - sstep(A.u1 - 0.1, A.u1, u));
    // (solved onto the circle, then blended in from the FK arm by w -- not
    // the target blended: the IK's elbow plane is not the FK arm's, and the
    // arm would jump to it as the window opens and closes. Full weight
    // through the release: the ball is exactly on the release point.)
    const fk = this._fkArm || (this._fkArm = ARM_J.map(() => new THREE.Quaternion()));
    if (w < 1) ARM_J.forEach((b, i) => fk[i].copy(h.bones[b].quaternion));
    h.update();
    const S = h.worldPos('shoulderR', _a);
    _T.set(S.x - this.wideOff(u), S.y + r.reach * Math.cos(psi), S.z + r.reach * Math.sin(psi));   // (the circle stays on the run-up line when the body swings wide of the stumps)
    const pole = _b.copy(S).add(_d.set(-0.6, -0.2, -0.3));
    _W.copy(_T);
    for (let i = 0; i < 3; i++) {             // solve for the wrist that puts the ball on target
      h.ikArm('R', _W, pole);
      this.handPos(_c, 'R');
      _W.add(_c.subVectors(_T, _c));
    }
    if (w < 1) ARM_J.forEach((b, i) => { _q.copy(h.bones[b].quaternion); h.bones[b].quaternion.copy(fk[i]).slerp(_q, w); });
  }

  // Returns true on the frame of release.
  update(dt, t) {
    const h = this.h;
    if (this.state === 'runup' && this.run) {
      const r = this.run, st = this.style;
      let u = t - r.tr;
      let released = false;
      if (!r.released && u >= 0) { r.released = true; released = true; r.lag = u; u = 0; }
      // (the release frame is posed at u = 0 however late in its frame the ball went: after it the action
      // takes that lag up over a few frames, not in one -- the arm is at its fastest there and would hitch)
      else if (r.released && u > 0) u -= r.lag * (1 - sstep(0, 0.15, u));
      if (u <= st.ft) {
        const into = sstep(st.leap - 0.05, st.leap + 0.12, u), off = u >= st.gaitAt;
        let feet = FREE;
        const on = 1 - sstep(0, 0.45 * r.dur, u + r.dur);
        this.pos.set(r.rootX + this.wideOff(u) + r.offX * on, 0, this.zAt(u) + r.offZ * on);
        this.speed = r.vAt(u);
        this.heading = 0;
        if (into < 1) {
          this.toLeap(u - dt);
          this.gait(dt);
          h.reset();
          // (Taller through the trunk than a sprinter: a bowler's approach is upright.)
          // (and leaning into his acceleration: well forward driving off his mark, coming up as he nears top speed)
          this.onFeet(t, -0.08);
          // each kind sets off his own way: the quick rocks back before he goes, the seamer a smaller rock, the spinners lean in and walk into it
          const s0 = t - r.t0, k = sstep(0, 0.35, s0), sway = Math.cos(this.phase);
          if (s0 < START_T) { const k = Math.sin(Math.PI * s0 / START_T); h.addRot('spine', (START_LEAN[r.kind] ?? 0) * k, 0, 0); h.addRot('neck', -0.6 * (START_LEAN[r.kind] ?? 0) * k, 0, 0); }
          if (st === BOWL.spin || st === BOWL.leg) {  // ball cupped in both hands at the chest
            this.easeRot('shoulderR', -0.55 - 0.1 * sway, 0, 0.12, k); this.easeRot('elbowR', -1.75, 0, 0, k);
            this.easeRot('shoulderL', -0.5 + 0.1 * sway, 0, -0.12, k); this.easeRot('elbowL', -1.65, 0, 0, k);
          } else {                                   // ball carried by the chest, the other arm pumping
            this.easeRot('elbowR', -1.6, 0, 0, k);
            this.easeRot('shoulderR', -0.5 - 0.22 * sway, 0, -0.15, k);
          }
          feet = GOING;
        }
        if (into > 0) {
          if (into < 1) this.snap = h.snapshot(this.snap || undefined);
          this.poseDelivery(u);
          if (into < 1) { h.blendFrom(this.snap, into); feet = LEAVING; } else if (u < -0.3) { feet = LEAVING; this.G.feet[0].on = this.G.feet[1].on = false; }
          if (off) {                                 // the run-off strides take over
            if (!r.gait) { r.gait = true; this.G.len = 1; this.apply(); this.plantSteps(u); this.footing(); this._fn = this._n; this.poseDelivery(u); }     // (from where his feet are now)
            this.speed = Math.max(this.speed, 1.2);
            this.gait(dt);
            this._key = this.poseKey;                // (his stride comes in by itself, below: no cross-fade)
            this.snap = h.snapshot(this.snap || undefined);
            h.reset();
            this.onFeet(t);
            this.speed = r.vAt(u);
            h.blendFrom(this.snap, sstep(st.gaitAt, st.ft, u));
            feet = GOING;
          }
          this.apply();
          if (!off) { this.plantSteps(u); this.liftFoot('L'); this.liftFoot('R'); }      // the landing / trailing / swinging leg
          this.bowlingArmIK(u);
        }
        if (feet !== FREE) this.feet(dt, feet, off);
        // (his knees swing round from the delivery's way to the run-off's, not in one frame)
        if (u > 0.2) steadyKnees(h, this._knees, dt, 12, 0, 0); else this._knees.L = this._knees.R = null;
        if (r.left) this.mirrored();
        // eyes on the target through the delivery, then on the ball he has let go
        lookSteady(h, u > 0.2 && live.ball ? live.ball : _gaze, u < 0.3 ? 0.9 : 0.75, dt, this._gs);
        // (his approach is the going he had, or the walk: no change of pose. From the leap to the ball's release the body goes as the delivery has it)
        if (into > 0) this.poseKey = 'runup';
        this.smooth(dt, 0.18, into === 0 || u > 0.3);
        if (feet !== FREE) this._fn = this._n;
        h.syncShadow();
        return released;
      }
      this.state = 'runoff';
      this.speed = r.vAt(st.ft);
      if (r.left) { mirrorGait(this.G); this.phase = (this.phase + Math.PI) % TAU; }       // (the other foot is the one in front)
    }
    // Run off the pitch, ease up, turn and walk back to the mark (moving along
    // the way he faces, so the turn is a curve, not a spin on the spot).
    const dx = this.home.x - this.pos.x, dz = this.home.z - this.pos.z;
    const dist = hyp(dx, dz);
    // Who / what to walk round (umpire, batters, stumps; set by the game each frame).
    const obs = this.obstacles || NO_OBS;
    if (this.state === 'runoff') {
      const ahead = steerAmong(this.pos.x, this.pos.z, this.pos.x + Math.sin(this.side * 0.5) * 6, this.pos.z + Math.cos(this.side * 0.5) * 6, obs, _st);
      this.turnToward(Math.atan2(ahead.x, ahead.z), dt, 0.9);
      this.speed = Math.max(0, this.speed - dt * this.style.decel);
      if (this.speed < 0.9) this.state = 'walkback';
    }
    if (this.state === 'walkback') {
      if (dist > 0.3) {
        const u = steerAmong(this.pos.x, this.pos.z, this.home.x, this.home.z, obs, _st);
        const want = Math.atan2(u.x, u.z);
        const err = Math.abs(angDiff(this.heading, want));
        this.turnToward(want, dt, dist < 1.5 ? 4.5 : 2.4);
        // (a walk; a jog when it is a long way or the batter is waiting for him)
        const top = this.hurry ? 4.4 : dist > 16 ? 3.2 : 2.1;
        const vt = Math.min(top, 0.25 + dist * 1.2) * clamp(0.3 + 0.85 * Math.cos(err), 0.2, 1);
        this.speed += clamp(vt - this.speed, -dt * 2.5, dt * (this.hurry ? 2.5 : 1.4));
      } else this.state = 'idle';
    }
    // (he grows or shrinks to the next ball's bowler a little at a time, never in one frame)
    if (this.next && this.state !== 'runup') {
      const sc = h.root.scale.x, d = this.next.scale - sc;
      if (Math.abs(d) > 1e-5) h.root.scale.setScalar(sc + clamp(d, -0.04 * dt, 0.04 * dt));
    }
    if (this.state === 'runoff' || this.state === 'walkback') {
      this.pos.x += Math.sin(this.heading) * this.speed * dt;
      this.pos.z += Math.cos(this.heading) * this.speed * dt;
      for (let i = 0; i < obs.length; i++) {         // (never inside one, whatever the turn rate allowed)
        const o = obs[i], ox = this.pos.x - o.x, oz = this.pos.z - o.z, d = hyp(ox, oz);
        if (d < o.r && d > 1e-4) { this.pos.x = o.x + ox / d * o.r; this.pos.z = o.z + oz / d * o.r; }
      }
      this.gait(dt);
    } else {
      // At his mark: he turns to face the batter, stepping round (not spun on the spot).
      this.state = 'idle';
      this.speed = Math.max(0, this.speed - dt * 4);
      this.turnToward(0, dt, 2.8);
      if (dist > 0.02 && dist < 0.6) { const k = Math.min(1, 2.5 * dt); this.pos.x += dx * k; this.pos.z += dz * k; if (dt > 0) this.speed = Math.max(this.speed, dist * k / dt); }
      this.gait(dt);
    }
    this._wb = this.state === 'walkback' ? (this._wb || 0) + dt : 0;
    // Pose LOD (humanoid.js ANIM_LOD): far from your eyes and calm -- walking back or
    // standing at his mark, no ball live, no reaction -- his pose is made every 2nd / 3rd
    // frame a frame or two ahead and shown between; his place and turn every frame.
    const calm = (this.state === 'walkback' || this.state === 'idle') && !this.hurry && !live.ball && !(this._moodW > 0.01) && !moodAt(t);
    const div = poseEvery(this.pos, calm), tk = this.lodNext(div, 1, t, dt);
    if (div > 1 && tk === null) { this.apply(); this.lodShow(t); return false; }
    if (div > 1) {
      this.lodBefore(t, dt);
      const ph = this.phase;
      if (tk > t) { this.gait(tk - t); this.G.ahead = tk - t; }
      this.walkPose(Math.max(1e-4, tk - (this._poseT ?? t - dt)), tk);
      this.phase = ph; this.G.ahead = 0;
      this.lodKey(tk, t);
      return false;
    }
    this.walkPose(this._lod.was ? Math.max(1e-4, t - (this._poseT ?? t - dt)) : dt, t);
    return false;
  }
  // The pose walking back / standing at his mark (for time t; dt: since the last pose was made).
  walkPose(dt, t) {
    const h = this.h;
    h.reset();
    this.onFeet(t);
    this.poseKey = 'move';
    // After the ball: a wicket, a play-and-miss, a boundary, an appeal (gestures.js).
    const mood = this.bodyLanguage(t, dt, false, this.speed > 0.25);
    // Walking back with the ball: shining it on his trousers, then a look round the field he has set.
    let fieldLook = null;
    if (this.state === 'walkback' && !mood) {
      const w = envelope(this._wb - 0.6, 2.8, 0.4, 0.5);
      if (w > 0.001) poseArms(h, this.forward(_fwd), 'shine', w, t, this._gs);
      const ph = Math.floor((this._wb - 3.6) / 1.8);
      if (ph >= 0 && ph < 2) fieldLook = _fl.set(this.pos.x + (ph ? -14 : 14), 1.2, this.pos.z + 9);
    }
    if (mood === 'appeal' || (mood === 'celebrate' && this.state === 'runoff')) {
      // (running off away from the batter: he turns round to the umpire / the batter from the waist)
      const want = Math.atan2(-this.pos.x, PITCH.battingStumpsZ - this.pos.z), d = clamp(angDiff(this.heading, want), -1.1, 1.1) * this._moodW;
      h.addRot('spine', 0, d * 0.45, 0); h.addRot('chest', 0, d * 0.55, 0);
    }
    this.watch(live.ball || fieldLook || (this.state === 'runoff' ? _gaze : null), dt, mood, 0.75);
    this.smooth(dt);
    this.feet(dt, GOING);
    h.syncShadow();
    this.posed(t);
  }

  holdingBall() { return this.state === 'runup' && this.run && !this.run.released; }
  // Stood on his mark at once, facing the batter, at the next ball's size:
  // only while nobody can see it (a skip to the next ball, in the dark).
  // (his last run-up is long over: he may have been fielding since, his own figure not posed)
  placeAtMark() {
    if (this.next) this.h.root.scale.setScalar(this.next.scale);
    this.state = 'idle'; this.speed = 0; this.hurry = false;
    this.cut();
    this.place(this.home.x, this.home.z, 0);
    this.h.syncShadow();
  }
  // From the fielder's figure that fielded for him: he walks back to his mark from there.
  takeOver(o, speed) { super.takeOver(o, speed); this.state = 'walkback'; }
}
const LIFT = [[-0.3, 0], [0, 1], [0.2, 0]];
const MARK_L = 0.158, MARK_R = -0.255;         // his feet on his mark, as he stands there (m ahead of him: the idle clip's)
const ANKLE_L = [[-0.62, -0.2], [-0.38, 0.3], [-0.2, 0.45], [0.16, 0.4], [0.3, 0]], ANKLE_R = [[-0.62, -0.2], [-0.38, 0], [0.1, -0.5], [0.24, -0.4], [0.33, 0.1]];
const TAKE_OFF_Y = -0.02, G_8 = 9.81 / 8;       // his hips from where they are standing as he leaps (m); in the air for T s he rises G_8 * T * T
// The first steps of the run-up (s, and the lean of the trunk at their middle: back = negative).
const START_T = 0.6, START_LEAN = { long: -0.16, medium: -0.08, short: 0.08, leg: 0.12 };
const _fl = new THREE.Vector3();
const LEG_J = { L: ['hipL', 'kneeL', 'ankleL'], R: ['hipR', 'kneeR', 'ankleR'] };
const ARM_J = ['shoulderR', 'elbowR', 'handR'];
// (is bone i one of his arms': every figure has the same bones in the same order)
const ARM_I = [];
const inArms = (h, i) => (ARM_I.length ? ARM_I : (ARM_I.push(...h.boneList.map((b) => /^(shoulder|elbow|hand)[LR]$/.test(b.name))), ARM_I))[i];
// Swinging wide of the stumps in the bound (see stumpClearance): in by the
// bound, back on the run-up line before the arm IK takes the ball to the release point.
const wideAt = (u) => sstep(-0.85, -0.55, u) * (1 - sstep(-0.3, -0.14, u));
const wide2At = (u) => sstep(-0.3, -0.14, u) * (1 - sstep(0.2, 0.45, u));
const STUMP_CHECK = ['ankleL', 'ankleR', 'kneeL', 'kneeR'];
const STUMP_ZS = [PITCH.battingStumpsZ, PITCH.bowlingStumpsZ];
const STUMP_GAP = PITCH.wicketHalfWidth + 0.2;    // ankle / knee joint to the middle stump's line, at least (m)
const NO_OBS = [], _st = { x: 0, z: 0 };

// ---------------------------------------------------------------- batters
// While a stumping is judged (and in its replay) your figure's back foot (R)
// is put where your real back foot is (src/game/crease.js BackFoot), so the
// stride a captured shot plays cannot show it over the line when you were in.
// crease: { z (world), pin 0..1 } from BattingSession.bodyState(), or null.
function pinBack(foot, crease) {
  if (!crease || crease.z == null || !(crease.pin > 0)) return;
  foot.z = mix(foot.z, crease.z, Math.min(1, crease.pin));
}
const STANCE = { footL: [-0.31, -1.40], footR: [-0.34, -0.99] };
const STANCE_MID = [(STANCE.footL[0] + STANCE.footR[0]) / 2, (STANCE.footL[1] + STANCE.footR[1]) / 2];
const STANCE_AT = { L: STANCE.footL, R: STANCE.footR };
const _mi = new THREE.Matrix4(), _zAxis = new THREE.Vector3(0, 0, 1);
const PALM = 0.075;                 // wrist to the middle of the palm (where a handle sits)
const HALF_ROLL = new THREE.Quaternion(0, 1, 0, 0);       // half a turn about the bat's own length: its back where its face was
const HAND_GAP = 0.105;             // bottom hand to top hand, up the handle
export const SKULL = new THREE.Vector3(0, 0.085, 0.06);      // from his head joint: the middle of his head, helmet and grille and all
// The batting stance (a crouch with the head out over the toes, cf. the classic side-on stance).
// (feet about shoulder width, knees softly flexed over the toes, the front toe opened a little down
// the pitch: a deep, wide crouch splayed the pads like wings from behind -- review 5 #10)
const STANCE_LEAN = 0.42, STANCE_KNEES = 0.04, STANCE_DROP = 0.18, FRONT_OPEN = 0.42;
// (the AI's stance: knees a little more flexed than your figure's, and up on the balls of both feet --
// the heels a touch off the turf -- until the shot takes over)
const AI_KNEES = 0.06, AI_TOES = 0.12;
const FOOT_FRONT = 0.2, FOOT_BACK = 0.26;      // your feet: front foot ahead of your head, back foot behind it
const POLE_RATE = 10;              // rad/s: the bend direction of an elbow turns at most this fast (steadyPole: the monitor's own arms)
const ELBOW_SPEED = 7;             // m/s: how fast a batter's elbow may swing round from where it was, besides going with the hand (arms.js)
const OWN_PULL = 2;                // how hard your own elbows are drawn to where the stroke has a batter's, once it is sure (ArmGrip.pull; the computer's PULL: his bat goes the stroke's own way)
const EASE_LEAN = 3.2, EASE_SHIFT = 1;      // rad/s, m/s: how fast its trunk leans, its pelvis goes, after a bat beyond its reach (reachLean, reachShift)
const _lean = new THREE.Vector3(), _botA = new THREE.Vector3(), _topA = new THREE.Vector3(), _qw = [new THREE.Quaternion(), new THREE.Quaternion()];
const hyp3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
// Three numbers of E, from the i-th, toward the vector v by at most `most`.
function easeTo(E, i, v, most) {
  const x = v.x - E[i], y = v.y - E[i + 1], z = v.z - E[i + 2], d = hyp3(x, y, z), k = d > most ? most / d : 1;
  E[i] += x * k; E[i + 1] += y * k; E[i + 2] += z * k;
}
const TWIST_RATE = 24, ROLL_RATE = 8;   // rad/s: the forearm's share of the hand's turn, and the hand's roll round the handle, change at most this fast
const MAX_STRIDE = 1.0;             // feet apart at most in a lunge (m)
const KNEEL_TOE = 1.2, KNEEL_LEAN = [0.57, 0.82];   // your own kneel: the back heel up (rad), the way the trunk leans (off, to the bowler)
const KNEEL_PAD = 0.12;             // knee joint above the turf when kneeling: the pad's knee roll rests on it

export class BatterActor extends Actor {
  constructor(scene, opts = {}) {
    super(scene, { headgear: 'helmet', pads: true, gloves: true, ...opts });
    this.bat = buildBatMesh();
    scene.add(this.bat);
    this.h.extras = [this.bat];          // hidden with the figure when it is inside your head
    this.batPose = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    this.footL = new THREE.Vector3(); this.footR = new THREE.Vector3();
    this.mode = 'bat';        // 'bat' (driven by a bat pose) | 'run' | 'idle'
    this.stretchArms = false;     // your figure: the arms may lengthen so the gloves are always on your bat (gripBat)
    this.h.update();
    this.armLen = this.h.worldPos('shoulderR', new THREE.Vector3()).distanceTo(this.h.worldPos('elbowR', new THREE.Vector3()))
      + this.h.worldPos('elbowR', new THREE.Vector3()).distanceTo(this.h.worldPos('handR', new THREE.Vector3()));
    this.armScale0 = this.h.root.scale.x;
    // Trunk measurements (model units): hips -> head joint, and the knee height when kneeling.
    const hp0 = this.h.worldPos('hips', new THREE.Vector3()), hd0 = this.h.worldPos('head', new THREE.Vector3());
    this.spineLen = hp0.distanceTo(hd0) / this.armScale0;
    this.headRestY = hd0.y / this.armScale0;
    this.spineRest = hd0.clone().sub(hp0).normalize();
    this.kneelHipY = (this.h.worldPos('hipR', new THREE.Vector3()).distanceTo(this.h.worldPos('kneeR', new THREE.Vector3())) * 0.93 + KNEEL_PAD) / this.armScale0;
    this.carryBat = false; this.was = null;       // (was: how he looks himself, kept while he looks like you: crew.js asYou)
    // (what the frame code sets later, declared now as it was -- unset -- so that every batter figure, yours
    // and the others, has one shape and the code they share sees few)
    this._pSnap = undefined; this._legN = undefined; this._legM = undefined; this._legP = undefined; this._lk = undefined;
    this._kd = undefined; this._ft = undefined; this._mPlan = undefined; this._mType = undefined; this._mT0 = undefined;
    this._elbowUp = undefined; this._ways = undefined; this._arms = undefined; this.kneelYaw = 0.5; this.kneelToe = 0.5;
    this.handX = undefined; this.step = undefined; this._sweepT = undefined; this._poleL = undefined; this._poleR = undefined;
    this._roll = undefined; this._tw = undefined; this.gripErr = 0; this._held = undefined; this.batBack = false; this._eb = undefined; this._rs = undefined;
    // (gripErr, written each frame and read by the tests alone, starts at 0 so that it is held as a number in place)
    // (and what your figure's body (playerBody.js) gives it)
    this.leanMax = undefined; this.reachLimit = undefined; this.reachEase = undefined; this.reachAhead = undefined; this.trunkUp = undefined; this._gframe = undefined; this._gdt = undefined; this.skull = undefined; this.headRoom = undefined;
  }
  set visible(v) { if (v && !this._vis) this.cut(); this._vis = v; if (this.h) this.h.visible = v; if (this.bat) this.bat.visible = v; }
  cut() { super.cut(); this.batBack = false; this._batFrom = null; this._batKey = undefined; this._batShown = null; this._grip = null; this._armFrom = null; this._armKey = undefined; this._armShown = null; }
  // (the bat too: it swings round from where it was to where it is carried)
  handover() {
    super.handover();
    this.restArms();
    this.h.update(); this.noteBat(); this.noteHold();
    this._batFrom = this.batFrom();
    this._batKey = undefined;
    this._armFrom = null; this._armKey = undefined;
    const H = this._held;
    if (H.on) (this._grip ||= new THREE.Vector3()).set(0, -1, 0).applyQuaternion(this.h.bones.handR.getWorldQuaternion(_q));
  }
  // Where it starts from (hold: in his right hand; up: he was leaning on it).
  batFrom(up = false) { const S = this._batShown, H = this._held; return { p: S.p.clone(), q: S.q.clone(), t: 0, w: 0, up, side: null, handSide: null, hold: H && H.on ? { p: H.p.clone(), q: H.q.clone() } : null }; }
  // Call after the bat has been placed for the frame (and before the hand
  // grips it). Whenever the way the bat is held changes (carried on the move,
  // leaning on it, held standing) it swings over from where it was last
  // shown instead of jumping there; so does it after a handover().
  batSmooth(dt, dur = 0.28) {
    const B = this.batClock(dt, dur);
    if (B) {
      this.bat.position.lerpVectors(B.p, this.bat.position, B.w);
      _q.copy(this.bat.quaternion); slerpOn(this.bat.quaternion, B.q, _q, B.w, B.side ||= sameSide());
    }
    this.noteBat();
  }
  // Is it still on its way over (w: how far)? null once it is there.
  batClock(dt, dur) {
    const key = this.poseKey;
    if (this._batKey !== undefined && key !== this._batKey && this._batShown) this._batFrom = this.batFrom(this._batKey === 'lean');
    this._batKey = key;
    const B = this._batFrom;
    if (!B) return null;
    B.t += dt; B.w = sstep(0, 1, B.t / (B.dur || dur));
    if (B.w >= 1) this._batFrom = null;
    return this._batFrom;
  }
  // From the way it lay in his hand to the way he carries it (placed and gripped: as this leaves them once it is there).
  // It goes with his hand out of a shot, straight up off the turf where he was leaning on it; the hand turns on the
  // handle meanwhile from the one hold to the other, and the bat stays out of his legs.
  carryOver(B, dt) {
    const h = this.h, R = h.bones.handR, q = this.bat.quaternion, p = this.bat.position, at = B.at || (B.at = new THREE.Vector3());
    h.update(); R.getWorldPosition(at);
    if (!B.lay) {                                  // (the hand on it and the wrist behind it, seen from the bat)
      B.lay = B.hold.q.clone().invert(); B.off = B.hold.p.clone().applyQuaternion(B.lay);
      this._grip = null;
    }
    if (!B.up) R.getWorldQuaternion(B.q).multiply(B.hold.q);
    this.placeCarriedBat(); this.gripHandle();
    // (he carries it whichever way round the face already is: no need to twirl it)
    if (!B.side && Math.abs(_q.copy(q).multiply(HALF_ROLL).dot(B.q)) > Math.abs(q.dot(B.q))) { this.batBack = !this.batBack; q.copy(_q); }
    _q2.copy(q).invert();
    const off = _v2.copy(p).sub(at).applyQuaternion(_q2).lerp(B.off, 1 - B.w);
    const lay = slerpOn(_ql, B.lay, _q2.multiply(R.getWorldQuaternion(_ql)), B.w, B.handSide ||= sameSide());
    slerpOn(q, B.q, _q.copy(q), B.w, B.side ||= sameSide());
    // (one that hangs in front of him as he sets off, the way a block leaves it: its toe comes up ahead of him, out of his knees' way)
    if (B.hung == null) B.hung = sstep(-0.3, -0.8, _y.set(0, -1, 0).applyQuaternion(B.q).y);
    this.forward(_fwd); _y.set(0, -1, 0).applyQuaternion(q);
    const ahead = clamp(_y.dot(_fwd), -1, 1), lift = B.hung * sstep(0, 0.1, B.t) * (1 - sstep(0.6, 1, B.w));
    if (ahead < 0.7) q.premultiply(_qt.setFromAxisAngle(_x.crossVectors(_y, _fwd).normalize(), lift * (0.775 - Math.asin(ahead))));
    p.copy(off).applyQuaternion(q).add(at);
    this.batClearOfLegs(at, off); this.toeUp(dt); this.swingOn(dt);
    p.copy(off).applyQuaternion(q).add(at);
    h.setWorldQuat('handR', _q.copy(q).multiply(lay));
  }
  // His hand comes round to the new hold as the bat does (from: which way it was turned, world).
  turnHand(B, from) {
    this.h.bones.handR.getWorldQuaternion(_qt);
    this.h.setWorldQuat('handR', slerpOn(_ql, from, _qt, B.w, B.handSide ||= sameSide()));
  }
  // How each of his hands lies on the bat, seen from it (p: the wrist, q: the hand; on: it is on the handle).
  holds(out = null) {
    const h = this.h, bat = this.bat;
    out ||= { L: { p: new THREE.Vector3(), q: new THREE.Quaternion(), on: false, way: null }, R: { p: new THREE.Vector3(), q: new THREE.Quaternion(), on: false, way: null } };
    h.update(); _q2.copy(bat.quaternion).invert();
    for (const side of SIDES) {
      const o = out[side], H = h.bones[nm('hand', side)];
      H.getWorldPosition(o.p).sub(bat.position).applyQuaternion(_q2);
      H.getWorldQuaternion(o.q).premultiply(_q2);
      o.on = hyp3(o.p.x, o.p.y - (side === 'L' ? HAND_GAP : 0), o.p.z) < 0.16;
    }
    return out;
  }
  // The body cross-faded from one pose to another (w: how far), a hand that was on the bat stays on it, and goes over from the
  // hold it had (from) to the new one (to). begin: from here on, the forearms as they are turned now.
  keepHolds(from, to, w, begin = false) {
    const h = this.h, bat = this.bat;
    if (begin) for (const side of SIDES) { const e = h.bones[nm('elbow', side)].quaternion, T = this._tw || (this._tw = { L: 0, R: 0, bL: null, bR: null, f: null }); T[side] = 4 * Math.atan2(e.w < 0 ? -e.y : e.y, Math.abs(e.w)); }
    if (begin) return;
    h.update();
    for (const side of SIDES) {
      const A = from[side], Z = to[side];
      if (!A.on || !Z.on) continue;
      _wr.lerpVectors(A.p, Z.p, w).applyQuaternion(bat.quaternion).add(bat.position);
      slerpOn(_q, A.q, Z.q, w, A.way ||= sameSide()); _q.premultiply(bat.quaternion);
      h.ikArm(side, _wr, h.worldPos(nm('elbow', side), _pole));
      this.setHand(side, _q);
    }
  }
  // How the bat lies in his right hand (in the hand's frame; on: his hand is on it).
  noteHold() {
    const R = this.h.bones.handR, H = this._held || (this._held = { p: new THREE.Vector3(), q: new THREE.Quaternion(), on: false });
    R.getWorldQuaternion(H.q).invert();
    H.p.copy(this.bat.position).sub(R.getWorldPosition(_hold));
    H.on = H.p.length() < 0.16;
    H.p.applyQuaternion(H.q); H.q.multiply(this.bat.quaternion);
  }
  // The bat arm swings over too when the way the bat is held changes (the
  // lean's arm on the grounded bat, the carry's arm by the side): the body's
  // own cross-fade (smooth()) does not see it -- leaning and standing play the
  // same idle underneath -- so the right arm is blended here from where it was
  // shown last frame. Call after the arm is posed for the frame.
  armBlend(dt, dur = 0.25) {
    const h = this.h, key = this.poseKey;
    if (this._armKey !== undefined && key !== this._armKey && this._armShown) this._armFrom = { q: this._armShown.map((q) => q.clone()), t: 0 };
    this._armKey = key;
    const A = this._armFrom;
    if (!A) return;
    A.t += dt;
    const w = sstep(0, 1, A.t / dur);
    if (w >= 1) { this._armFrom = null; return; }
    ARM_J.forEach((b, i) => { _q.copy(h.bones[b].quaternion); h.bones[b].quaternion.copy(A.q[i]).slerp(_q, w); });
  }
  noteArm() {
    const S = this._armShown || (this._armShown = ARM_J.map(() => new THREE.Quaternion()));
    ARM_J.forEach((b, i) => S[i].copy(this.h.bones[b].quaternion));
    this.h.update(); this.noteHold();
  }
  // The bat as shown this frame (where the next change of hold starts from).
  noteBat() {
    const S = this._batShown || (this._batShown = { p: new THREE.Vector3(), q: new THREE.Quaternion() });
    S.p.copy(this.bat.position); S.q.copy(this.bat.quaternion);
  }
  get visible() { return this._vis; }

  // Batting: pose the body around a bat pose.
  // opts: { t, plan (AIBatter plan or null), adv (m down the pitch), ball, poseAt (the AI's bat at a time), tap (the bat lifted back off the ground, rad) }
  // The AI's strokes come from src/render/strokes.js: his body and the bat's path round it, authored from
  // footage, the physics' bat as it is through contact. The stance, a leave and the way back to guard are
  // procedural, and so is all of your controller-driven figure.
  updateBatting(dt, batPos, batQuat, opts) {
    const p = opts.plan, t = opts.t;
    this.poseKey = 'bat';
    let w = 0, so = null;
    offTurf(batPos, batQuat);
    if (!opts.head && p && opts.poseAt && (p.feet || p.shot.type === 'leave')) {
      so = this._so || (this._so = new StrokeSolver());
      if (t < p.t0 || !so.begin(p, opts.poseAt, this._sp || (this._sp = new Pose()), STANCE_AT, t, opts.adv || 0)) so = null;
      else {
        const d = so.phase(t - so.Tc);
        w = sstep(p.t0 - 0.02, p.t0 + 0.2, t) * (1 - sstep(p.adv > 0 ? 1.3 : 0.95, 1.38, d));
        so.batAt(d);           // (his bat all the way back to guard, and there: the physics' may still be finishing its swing)
        batPos = so.bat.p; batQuat = so.bat.q;
      }
    }
    // On guard: how long he has been, and tapping his bat.
    this.guardT = so && !so.done(t - so.Tc) ? 0 : (this.guardT ?? 1) + dt;
    if (opts.tap) batQuat.premultiply(_qt.setFromAxisAngle(_v1.set(1, 0, 0), -opts.tap * sstep(0, 0.6, this.guardT)));
    this._gframe = t; this._gdt = dt;
    if (w < 1) this.batProcedural(dt, batPos, batQuat, opts);
    if (w > 0) this.batStroke(so, t, w, batPos, batQuat);
    // (his eyes first: his arms keep clear of his head)
    if (w > 0) strokeGaze(this, so, t, opts.ball);
    else if (opts.ball) this.h.lookAt(opts.ball, 1, 1.7);
    else this.h.lookAt(_c.set(0.4, 1.9, -18.8), 1, 1.7);
    // (one hold on the bat for all of it: a change of hold is a twitch of the hands)
    this.gripBat(batPos, batQuat, w > 0 ? this._elbowUp * w : 0, w > 0 && this._ways || GUARD_WAYS, w);
    this._gframe = this._gdt = undefined;
    this.steadyLegs(dt);
  }

  // Stroke `so` at t, w of it over the procedural pose he is in (0..1).
  batStroke(so, t, w, batPos, batQuat) {
    const h = this.h;
    let snap = null;
    if (w < 1) {
      // The procedural pose, re-expressed about the root the stroke uses.
      snap = this._pSnap = h.snapshot(this._pSnap);
      const sc = h.root.scale.x, dx = this.pos.x - STANCE_MID[0], dz = this.pos.z - STANCE_MID[1];
      snap.hipsP.x += -dz / sc; snap.hipsP.z += dx / sc;
      legsNow(h, this._legN || (this._legN = {}));
    }
    this.bat.position.copy(batPos); this.bat.quaternion.copy(batQuat);
    poseStroke(this, so, t, STANCE_MID);
    if (snap) {
      legsNow(h, this._legM || (this._legM = {}));
      h.blendFrom(snap, w);
      // (the legs on the blended ankles, knees turned from the one way to the other: never wrung round)
      const P = this._legP || (this._legP = {});
      legsBlend(h, this._legN, this._legM, w, P);
      h.update(); h.clearFoot('L', P.L); h.clearFoot('R', P.R);          // (the blend of two grounded poses can dip a toe)
    }
  }

  // The legs last (src/render/legs.js): a knee's bend direction turns no faster
  // than a knee does (a straight leg in a capture, a blend, or the pad clearing
  // the bat can swing it round in a frame: the pad wrings round the leg), no
  // knee or pad in the turf; then nothing under the turf (syncShadow).
  // The head too turns no faster than a neck does (looking at the ball as the
  // body spins round, it would whip from one shoulder to the other).
  steadyLegs(dt) {
    const h = this.h, sc = h.root.scale.x;
    const L = this._lk || (this._lk = { neck: null, head: null });
    for (const b of ['neck', 'head']) {
      const q = h.bones[b].quaternion;
      if (L[b] && dt > 0 && dt < 0.1) { const a = L[b].angleTo(q), m = 7 * dt; if (a > m) q.copy(L[b].slerp(q, m / a)); }
      (L[b] ||= new THREE.Quaternion()).copy(q);
    }
    steadyKnees(h, this._kd || (this._kd = { L: null, R: null }), dt, 7, 0.12 * sc, 0.3 * sc);
    // (and the feet: a capture's foot turns are rough, from video)
    const F = this._ft || (this._ft = { L: null, R: null });
    for (const sd of SIDES) {
      h.bones[nm('ankle', sd)].getWorldQuaternion(_ql);
      if (F[sd] && dt > 0 && dt < 0.1) {
        const a = F[sd].angleTo(_ql), m = 9 * dt;
        if (a > m) {
          _ql.copy(F[sd].slerp(_ql, m / a)); h.setWorldQuat(nm('ankle', sd), _ql);
          // (a foot turned less than the capture's may put its toe in the turf: the leg bends, its knee the way it was)
          h.update();
          const k = h.worldPos(nm('knee', sd), _a), mid = _b.addVectors(h.worldPos(nm('hip', sd), _c), h.worldPos(nm('ankle', sd), _d)).multiplyScalar(0.5);
          h.clearFoot(sd, _e.subVectors(k, mid).multiplyScalar(3).add(k));
          h.bones[nm('ankle', sd)].getWorldQuaternion(_ql);
        }
      }
      (F[sd] ||= new THREE.Quaternion()).copy(_ql);
    }
    h.syncShadow();
  }

  // The stance; your figure's body without its captures.
  batProcedural(dt, batPos, batQuat, opts) {
    const h = this.h, t = opts.t;
    this.mode = 'bat';
    this.bat.position.copy(batPos);
    this.bat.quaternion.copy(batQuat);
    const fl = _a.set(STANCE.footL[0], 0, STANCE.footL[1]);
    const fr = _b.set(STANCE.footR[0], 0, STANCE.footR[1]);
    const ai = !opts.head;
    const hipsDrop = ai ? AI_KNEES : STANCE_KNEES, lean = STANCE_LEAN;
    let weight = 0.5, open = FRONT_OPEN;
    const adv = opts.adv || 0;
    fl.z -= adv; fr.z -= adv;                        // (setting off down the pitch, and home again: his strokes have the steps)
    let heading = Math.PI / 2;
    const H = _H, sc = h.root.scale.x;
    if (opts.head) {
      // You: side-on feet under where you stand (they step to keep up), and a
      // batter's stance however you are really standing: the head comes down
      // and forward over the toes (up to STANCE_DROP lower than you hold
      // yours), the knees bend and the hips go back. Crouch lower yourself and
      // the body follows you down.
      // Across the pitch the body lines up on the hands (shoulders out over
      // them, as in a real stance), wherever you hold them.
      const realY = opts.head.y - 0.11, stand = this.headRestY * sc;           // head joint: a little below the eyes
      const drop = clamp(realY - (stand - STANCE_DROP), 0, STANCE_DROP - 0.04);
      this.handX = this.handX == null ? batPos.x : this.handX + (batPos.x - this.handX) * Math.min(1, dt * 2.5);
      const hx = clamp(mix(opts.head.x + 0.05 + 0.6 * drop, this.handX + 0.14, 0.6), opts.head.x - 0.25, opts.head.x + 0.35);
      H.set(hx, realY - drop, opts.head.z);
      heading = this.stepFeet(dt, H, batPos, fl, fr, !!(opts.sweep && opts.sweep.k > 0.05));
      open = this.step.open;
      pinBack(fr, opts.crease);
      // (your back foot held where it really is while you lean far out: the front foot comes no further than a real stride)
      const st = hyp(fl.x - fr.x, fl.z - fr.z);
      if (st > MAX_STRIDE) { fl.x = fr.x + (fl.x - fr.x) * MAX_STRIDE / st; fl.z = fr.z + (fl.z - fr.z) * MAX_STRIDE / st; }
      const wide = hyp(fl.x - fr.x, fl.z - fr.z) || 1;
      weight = clamp(0.5 + ((H.x - (fl.x + fr.x) / 2) * (fl.x - fr.x) + (H.z - (fl.z + fr.z) / 2) * (fl.z - fr.z)) / (wide * wide) * 0.9, 0.2, 0.8);
    } else {
      // No headset (the AI, or you on a monitor): the head goes where the stance puts it.
      const sl = Math.sin(lean), px = mix(fr.x, fl.x, weight), pz = mix(fr.z, fl.z, weight);
      H.set(px + (0.1 + 0.42 * sl) + (batPos.x - px) * 0.12, this.headRestY * sc - hipsDrop - this.spineLen * sc * (1 - Math.cos(lean)) * 0.9, pz + (batPos.z - pz) * 0.12);
    }
    const sweep = opts.sweep && opts.sweep.k > 0.01 ? opts.sweep : null;
    if (sweep) {
      // Sweep: a long stride to the pitch of the ball, down on the back knee,
      // head over the front knee.
      const k = sweep.k, fx = Math.sin(heading), fz = Math.cos(heading), lx = fz, lz = -fx;
      fl.x = mix(fl.x, fr.x + lx * 0.66 + fx * 0.1, k); fl.z = mix(fl.z, fr.z + lz * 0.66 + fz * 0.1, k);
      weight = mix(weight, 0.36, k);
      const hy = (this.kneelHipY + this.spineLen * (sweep.slog ? 0.9 : 0.8)) * sc;
      H.x = mix(H.x, fr.x + lx * 0.46 + fx * 0.2, k); H.z = mix(H.z, fr.z + lz * 0.46 + fz * 0.2, k);
      H.y = Math.min(H.y, mix(H.y, hy, k));
    }
    this.footL.copy(fl); this.footR.copy(fr);
    this.solveBody({ heading, weight, head: H, batPos, batQuat, elbowUp: 0, heel: 0, sweep, t, yawL: heading + open, yawR: heading - 0.04, toes: ai ? AI_TOES : 0, noGrip: ai });
    if (ai) return;                                  // (hands and eyes: updateBatting)
    if (opts.ball) h.lookAt(opts.ball, 1, 1.7);
    else h.lookAt(_c.set(0.4, 1.9, -18.8), 1, 1.7);
    h.syncShadow();
  }

  // Your feet. A batter stands side-on (toes toward point, the front foot
  // opened a little toward the bowler), about shoulder width apart, whichever
  // way you happen to be looking. They are planted and step one at a time:
  // lean into a front-foot shot and the front foot strides out while the back
  // foot stays where it is; go back and the back foot moves first. Returns
  // the heading (side-on); the front foot's opening is left in this.step.open.
  stepFeet(dt, head, batPos, fl, fr, hold = false) {
    const S = this.step || (this.step = { L: new THREE.Vector3(), R: new THREE.Vector3(), mL: null, mR: null, init: false, ax: 0, open: FRONT_OPEN });
    const yaw = Math.PI / 2;
    // Across the pitch: the ankles a little behind the head (it is out over the toes).
    const ax = head.x - 0.3;
    S.ax = S.init ? S.ax + (ax - S.ax) * Math.min(1, dt * 2.5) : ax;
    // Along it: the front foot a little ahead of the head, further the more you
    // lean forward of your back foot; the back foot behind.
    const lunge = clamp(S.R.z - FOOT_BACK - head.z, 0, 0.7);
    _iL.set(S.ax + 0.03, 0, head.z - FOOT_FRONT - 0.45 * lunge);
    _iR.set(S.ax, 0, head.z + FOOT_BACK);
    if (!S.init || _iL.distanceTo(S.L) > 1.5 || _iR.distanceTo(S.R) > 1.5) { S.L.copy(_iL); S.R.copy(_iR); S.mL = S.mR = null; S.init = true; }
    if (!hold && !S.mL && !S.mR) {
      const eL = _iL.distanceTo(S.L) / 0.11, eR = _iR.distanceTo(S.R) / 0.24;
      const wide = hyp(S.L.x - S.R.x, S.L.z - S.R.z);
      if (eL > 1 || eR > 1 || wide > 1.0 || wide < 0.22) {
        if (eL >= eR) S.mL = { from: S.L.clone(), k: 0, dur: 0.15 }; else S.mR = { from: S.R.clone(), k: 0, dur: 0.17 };
      }
    }
    for (const side of SIDES) {
      const ideal = side === 'L' ? _iL : _iR, foot = S[side], key = nm('m', side), m = S[key];
      if (!m) continue;
      m.k += dt / m.dur;
      const e = sstep(0, 1, m.k);
      foot.lerpVectors(m.from, ideal, e);
      foot.y = 0.07 * Math.sin(Math.PI * clamp(m.k, 0, 1));
      if (m.k >= 1) { foot.y = 0; S[key] = null; }
    }
    fl.copy(S.L); fr.copy(S.R);
    // The front foot turns toward the bowler as it strides.
    const stride = Math.max(0, S.R.z - S.L.z - 0.45);
    S.open = clamp(FRONT_OPEN + 0.55 * stride, FRONT_OPEN, 0.8);
    return yaw;
  }

  // Pose the whole body from where the feet are, where the head is and where
  // the bat is: hips back and down, trunk leaning to the head, shoulders
  // turned to the hands, then legs and arms by IK.
  solveBody(o) {
    const h = this.h, sc = h.root.scale.x, H = o.head, batPos = o.batPos, batQuat = o.batQuat;
    const fl = this.footL, fr = this.footR;
    const s = Math.sin(o.heading), c = Math.cos(o.heading);
    this.heading = o.heading;
    this.pos.set(mix(fr.x, fl.x, o.weight), 0, mix(fr.z, fl.z, o.weight));
    h.reset();
    this.apply();
    const T = this.spineLen * sc, hipTop = h.hipsRest.y * sc;
    const crouch = Math.max(0, this.headRestY * sc - H.y);
    // Pelvis: between the feet and the head, pushed well back as you bend (a
    // batter hinges at the hips with the knees only softly bent; hinge: m more, into a stance's few cm of it, not a squat's).
    const back = 0.04 + 0.95 * crouch + (o.hinge ? o.hinge * sstep(0, 0.13, crouch) * (1 - sstep(0.2, 0.45, crouch)) : 0);
    let px = this.pos.x + (H.x - this.pos.x) * 0.22 - s * back, pz = this.pos.z + (H.z - this.pos.z) * 0.22 - c * back;
    let d = hyp(H.x - px, H.z - pz);
    // (o.wicket: the z of the one behind him; his hips are not in it, however far back your head goes: he bends back over it)
    const wall = o.wicket != null && H.z < o.wicket + 0.3;
    if (wall) { pz = Math.min(pz, o.wicket - 0.27 + Math.max(0, Math.abs(px) - 0.35) * 2); d = hyp(H.x - px, H.z - pz); }
    if (d > 0.88 * T) { const k = 0.88 * T / d; px = H.x + (px - H.x) * k; pz = H.z + (pz - H.z) * k; d = 0.88 * T; }
    const sw = o.sweep ? o.sweep.k : 0;
    // (not a sweep: the pelvis never comes down to a kneel, however far your head goes)
    const hipMin = mix(this.kneelHipY * sc + 0.1, 0.28, sw);
    let py = clamp(H.y - Math.sqrt(T * T - d * d), hipMin, hipTop);
    const hipMax = mix(hipTop, this.kneelHipY * sc, sw);
    if (sw > 0) {
      py = Math.min(py, hipMax);
      // (your own: behind the head as far as the trunk leans to it, the feet go to suit: Footwork; else over the back foot)
      const far = Math.sqrt(Math.max(0, T * T - (H.y - py) * (H.y - py))), own = o.sweep.planted;
      px = mix(px, own ? H.x - far * (s * KNEEL_LEAN[0] + c * KNEEL_LEAN[1]) : fr.x + (fl.x - fr.x) * 0.22, sw);
      pz = mix(pz, own ? H.z - far * (c * KNEEL_LEAN[0] - s * KNEEL_LEAN[1]) : fr.z + (fl.z - fr.z) * 0.22, sw);
    }
    const setHips = () => {
      const dx = px - this.pos.x, dz = pz - this.pos.z;
      h.bones.hips.position.set((dx * c - dz * s) / sc, py / sc, (dx * s + dz * c) / sc);
    };
    setHips();
    // Lean the trunk so the head is where it should be.
    _v1.set(H.x - px, H.y - py, H.z - pz).normalize();
    _v2.set(_v1.x * c - _v1.z * s, _v1.y, _v1.x * s + _v1.z * c);          // into the root's frame
    _ql.setFromUnitVectors(this.spineRest, _v2);
    h.bones.hips.quaternion.identity().slerp(_ql, 0.3);
    h.bones.spine.quaternion.identity().slerp(_ql, 0.4);
    h.bones.chest.quaternion.identity().slerp(_ql, 0.3);
    // Turn the hips, trunk and shoulders to the hands (coil in the backlift, as much of the way as o.coil and no
    // further than o.closed; open up through the ball).
    h.update();
    const chest = h.worldPos('chest', _c), yp = o.yawPoint || batPos;
    const hx = yp.x - chest.x, hz = yp.z - chest.z;
    const to = Math.atan2(hx * c - hz * s, Math.max(0.05, hx * s + hz * c)), yaw = clamp(to < 0 ? to * (o.coil ?? 1) : to, o.closed ?? -1.3, 1.45);
    const yh = yaw * 0.2, ys = yaw * 0.3, yc = yaw * 0.44;
    h.addRot('hips', 0, yh, 0);
    h.addRot('spine', 0, ys, 0);
    h.addRot('chest', 0.018 * Math.sin(o.t * 1.6), yc, 0);
    // Slide the pelvis so the head lands exactly on its target…
    h.update();
    h.worldPos('head', _d);
    if (sw < 1) { px += (H.x - _d.x) * (1 - sw); pz += (H.z - _d.z) * (1 - sw); }
    if (wall) pz = Math.min(pz, o.wicket - 0.27 + Math.max(0, Math.abs(px) - 0.35) * 2);
    py = clamp(py + H.y - _d.y, hipMin, hipMax);
    setHips();
    // …and if the bat is still out of reach, go with it.
    h.update();
    const top = _top.copy(batPos).addScaledVector(_e.set(0, 1, 0).applyQuaternion(batQuat), 0.105);
    const over = Math.max(h.worldPos('shoulderR', _a).distanceTo(batPos), h.worldPos('shoulderL', _b).distanceTo(top)) - (this.armLen * sc / this.armScale0 + PALM * 0.8) * 0.985;   // the hands reach a palm past the wrist
    if (over > 0) {
      const sh = h.worldPos('chest', _c);
      _v1.set(batPos.x - sh.x, batPos.y - sh.y, batPos.z - sh.z).normalize().multiplyScalar(Math.min(0.35, over));
      px += _v1.x * (1 - sw); pz += _v1.z * (1 - sw); py = clamp(py + _v1.y, hipMin, hipMax);
      setHips();
    }
    this.forward(_fwd);
    _left.set(_fwd.z, 0, -_fwd.x);
    if (sw > 0.01 && o.sweep.planted) this.kneelOwn(sstep(0, 1, sw), o.yawL, o.yawR);
    else if (sw > 0.01) this.kneel(o.sweep, sw);
    else this.plantFeetYaw(fl, fr, o.yawL ?? o.heading, o.yawR ?? o.heading, Math.max(o.heel > 0.01 ? 0.75 * o.heel : 0, o.toes || 0), o.toes || 0);
    // (the same knee poles as the feet were planted with: a foot a hair under the turf must not flick its knee about)
    if (sw <= 0.01) { h.update(); h.clearFoot('L', this._poleL); h.clearFoot('R', this._poleR); if (!o.noLegClear) this.legsClearOfBat(batPos, batQuat); }
    if (!o.noGrip) this.gripBat(batPos, batQuat, o.elbowUp);
  }

  // Feet flat on the ground with their own toe directions, knees over the toes.
  // toeR: the back heel up by this angle (rad), pivoting on the ball of the
  // foot: the ankle rises with it (rotating the foot about the ankle instead
  // would push the toes into the turf).
  plantFeetYaw(fl, fr, yawL, yawR, toeR = 0, toeL = 0) {
    const h = this.h;
    h.update();
    for (let n = 0; n < 2; n++) {
      const side = n ? 'R' : 'L', target = n ? fr : fl, yaw = n ? yawR : yawL, toe = n ? toeR : toeL;
      h.worldPos(nm('knee', side), _pole).add(_e.set(Math.sin(yaw) * 0.7, 0, Math.cos(yaw) * 0.7));
      _ft.copy(target); _ft.y += h.ankleHeight * h.root.scale.y;
      if (toe > 0) {
        const fx = Math.sin(yaw), fz = Math.cos(yaw), b = h.toeLength * h.root.scale.y;
        _ft.x += fx * b * (1 - Math.cos(toe)); _ft.z += fz * b * (1 - Math.cos(toe)); _ft.y += b * Math.sin(toe);
      }
      h.ikLeg(side, _ft, _pole);
      (this[nm('_pole', side)] ||= new THREE.Vector3()).copy(_pole);
    }
    h.setWorldQuat('ankleL', _q.setFromAxisAngle(_up, yawL));
    h.setWorldQuat('ankleR', _q.setFromAxisAngle(_up, yawR));
    if (toeR > 0) h.addRot('ankleR', toeR, 0, 0);
    if (toeL > 0) h.addRot('ankleL', toeL, 0, 0);
  }

  // The captured sweep at its lowest (the finish, settled): legs relative to
  // the hips in the figure's own frame, hip height, feet orientations. Null
  // without the capture.
  sweepTemplate() {
    if (this._sweepT !== undefined) return this._sweepT;
    const use = shotFor('sweep');
    if (!use) return null;            // (asked again later: the shots may still be loading)
    const h = this.h, s = use.shot, T = {};
    const snap = h.snapshot();
    h.reset();
    poseShot(h, s, Math.min(s.dur, s.events.finish + 0.15));
    h.update();
    _mi.copy(h.root.matrixWorld).invert();
    h.root.getWorldQuaternion(_ql).invert();
    for (const n of ['hips', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR']) T[n] = h.worldPos(n, new THREE.Vector3()).applyMatrix4(_mi);
    for (const n of ['ankleL', 'ankleR']) T['q' + n] = h.bones[n].getWorldQuaternion(new THREE.Quaternion()).premultiply(_ql);
    T.hipY = T.hips.y;
    h.blendFrom(snap, 0);          // put back whatever was posed
    h.update();
    return (this._sweepT = T);
  }

  // Sweep: down on the back knee, front leg bent out in front. With the
  // capture: its legs (the back leg trailing well behind on the toe, the
  // front knee up over the front foot) at its height.
  kneel(sweep, k) {
    const h = this.h, fl = this.footL, fr = this.footR, T = this.sweepTemplate();
    h.update();
    const sc = h.root.scale.y;
    // Front foot flat, knee over the ankle (pole: the capture's front knee).
    _ft.copy(fl); _ft.y += h.ankleHeight * sc;
    if (T) _pole.subVectors(T.kneeL, T.hipL).multiplyScalar(2).applyQuaternion(h.root.getWorldQuaternion(_q)).multiplyScalar(sc).add(h.worldPos('hipL', _a)).add(_b.set(0, 0.3, 0));
    else _pole.copy(h.worldPos('hipL', _a).lerp(_ft, 0.5).add(_b.set(0, 0.8, 0)).addScaledVector(_fwd, 0.5));
    h.ikLeg('L', _ft, _pole);
    (this._poleL ||= new THREE.Vector3()).copy(_pole);
    // Back leg: knee down behind the hip, shin and foot trailing behind it.
    h.worldPos('hipR', _a);
    if (T) {
      // The capture is a half-kneel (its back knee stays a hand off the
      // floor), so the knee still goes right down under the hip; the back
      // foot trails where the capture's does, halfway, on its toe.
      h.root.getWorldQuaternion(_q);
      _c.subVectors(T.ankleR, T.hipR).applyQuaternion(_q).multiplyScalar(sc).add(_a);
      _d.set(_a.x - _left.x * 0.42 - _fwd.x * 0.05, 0, _a.z - _left.z * 0.42 - _fwd.z * 0.05);
      _c.set(mix(_d.x, _c.x, 0.5), 0.09, mix(_d.z, _c.z, 0.5));
      _ft.set(mix(fr.x, _c.x, k), mix(fr.y + h.ankleHeight * sc, _c.y, k), mix(fr.z, _c.z, k));
      _pole.set(_a.x - _left.x * 0.05, -0.6, _a.z - _left.z * 0.05);
      h.ikLeg('R', _ft, _pole);
      (this._poleR ||= new THREE.Vector3()).copy(_pole);
      h.setWorldQuat('ankleL', _ql.copy(_q).multiply(T.qankleL).slerp(_q, 0.5));
      h.setWorldQuat('ankleR', _ql.copy(_q).multiply(T.qankleR));
      h.update();          // the trailing foot on its toe, not through the turf
      h.clearFoot('L'); h.clearFoot('R');
      return;
    }
    _ft.set(mix(fr.x, _a.x - _left.x * 0.42 - _fwd.x * 0.05, k), mix(fr.y + h.ankleHeight * h.root.scale.y, 0.09, k), mix(fr.z, _a.z - _left.z * 0.42 - _fwd.z * 0.05, k));
    h.ikLeg('R', _ft, _b.set(_a.x - _left.x * 0.05, -0.6, _a.z - _left.z * 0.05));
    h.root.getWorldQuaternion(_q);
    h.setWorldQuat('ankleL', _q);
    h.setWorldQuat('ankleR', _q.multiply(_toeDown));
    h.update(); h.clearFoot('L'); h.clearFoot('R');
  }

  // Your own figure's, from standing (k 0) to right down (1) on the feet it has (footL, footR, planted pointing yawL, yawR), so
  // going down and getting up have no jump in them: the front foot flat and its knee up over it; the back one round on its toe
  // to point at the front one, the shin back along the turf from a knee on the ground under the hip (a sweeper's, side on).
  kneelOwn(k, yawL, yawR) {
    const h = this.h, fl = this.footL, fr = this.footR;
    h.update();
    for (let n = 0; n < 2; n++) {
      const side = n ? 'R' : 'L', yaw = n ? yawR : yawL, pole = (this[nm('_pole', side)] ||= new THREE.Vector3());
      pole.copy(h.worldPos(nm('knee', side), _a)).add(_e.set(Math.sin(yaw) * 0.7, 0, Math.cos(yaw) * 0.7));
      if (n) this.kneelFoot(fr, yaw, 0, k, _ft); else { _ft.copy(fl); _ft.y += h.ankleHeight * h.root.scale.y; }
      pole.lerp(this.kneelPole(side, _ft, h.worldPos(nm('hip', side), _a), yaw, _b), k);
      if (n) liftPole(h, side, _ft, pole, PAD_KNEE * h.root.scale.y * k);
      h.ikLeg(side, _ft, pole);
      h.setWorldQuat(nm('ankle', side), _q.setFromAxisAngle(_up, n ? this.kneelYaw : yaw));
    }
    h.addRot('ankleR', this.kneelToe, 0, 0);
    h.update(); h.clearFoot('L', this._poleL); h.clearFoot('R', this._poleR, true);
  }

  // The back foot of a kneel (k 0..1), planted at f pointing yaw with its heel up by toe (rad): round on its toe to point at the
  // front foot, the heel right up. out: where its ankle is; this.kneelYaw, kneelToe: how it is turned.
  kneelFoot(f, yaw, toe, k, out) {
    const h = this.h, sc = h.root.scale.y, len = h.toeLength * sc, up = h.ankleHeight * sc, L = this.footL;
    const to = Math.atan2(L.x - f.x, L.z - f.z), y = this.kneelYaw = yaw + clamp(angDiff(yaw, to), -2, 2) * k, a = this.kneelToe = mix(toe, Math.max(toe, KNEEL_TOE), k);
    const back = len * Math.cos(a) - up * Math.sin(a);        // (the ankle behind the toe, which stays where it is)
    return out.set(f.x + Math.sin(yaw) * len - Math.sin(y) * back, f.y + up * Math.cos(a) + len * Math.sin(a), f.z + Math.cos(yaw) * len - Math.cos(y) * back);
  }

  // Which way a kneeling leg's knee goes: the front one up over its foot (with the hip over the foot too, as he goes down or gets up,
  // the way the foot points: yaw), the back one onto the turf under the hip, a little to his off side.
  kneelPole(side, ankle, hip, yaw, out) {
    if (side === 'L') {
      const f = 0.7 * (1 - sstep(0.1, 0.35, hyp(hip.x - ankle.x, hip.z - ankle.z)));
      return out.set(ankle.x + Math.sin(yaw) * f, ankle.y + 1, ankle.z + Math.cos(yaw) * f);
    }
    const s = Math.sin(this.heading), c = Math.cos(this.heading);
    return out.set(hip.x + s * 0.12, -0.6, hip.z + c * 0.12);
  }

  // Both hands on the handle the way a batter holds it: top (left) hand above the bottom one, both V's of thumb and forefinger
  // down the back of the handle, both thumbs toward the blade and the handle running diagonally across each palm
  // (battingGripAngle). The hands are placed from the bat; arms.js chooses how far each is turned round the handle and which
  // way its elbow goes, the arms reach them by IK (elbows bending on their hinge), and the forearm takes half of the hand's
  // turn so the wrist doesn't wring. elbowUp: 0..1, the top hand's elbow leads high (a straight bat); ways: the elbows' own
  // ways in the stroke he plays ({ L, R }, strokes.js elbowWays), if it is one of those; into: how far he is into it (0..1: on
  // guard, and going over from there and back, his elbows are not thrown about).
  //
  // The hands are always on the handle (for you a hard rule: your gloves are drawn on your real bat every frame, whatever the
  // body is doing). A bat out of the arms' reach first leans the trunk toward it, and then a bounded arm adjustment closes the
  // last gap.
  gripBat(batPos, batQuat, elbowUp = 0, ways = null, into = 1) {
    const h = this.h, own = this.stretchArms;
    this.restArms();
    h.update();
    _bx.set(1, 0, 0).applyQuaternion(batQuat);
    _by.set(0, 1, 0).applyQuaternion(batQuat);
    _bz.set(0, 0, 1).applyQuaternion(batQuat);
    // The torso follows the tracked hands. Fit the glove leather to the bat
    // separately, so changing glove size cannot pull the headset pose down.
    _top.copy(batPos).addScaledVector(_by, HAND_GAP);
    this.reachLean(batPos, _top);
    if (own) this.reachShift(batPos, _top);
    const sc = h.root.scale.y;
    const gap = own ? 0.092 * sc : HAND_GAP;
    // Leave room for the upper little finger below the cap. A larger pair
    // of gloves sits slightly lower on the same full-size tracked bat.
    const bottom = own ? Math.min(0, CONFIG.bat.gripFromHandleTop - 0.046 * sc - gap) : 0;
    _bottomGrip.copy(batPos).addScaledVector(_by, bottom);
    _top.copy(_bottomGrip).addScaledVector(_by, gap);
    h.worldPos('shoulderR', _sR); h.worldPos('shoulderL', _sL);
    // the trunk between the arms: to his left, up, and the way his chest faces
    _left.subVectors(_sL, _sR).normalize();
    _fwd.set(0, 0, 1).applyQuaternion(h.bones.chest.getWorldQuaternion(_q)); _fwd.addScaledVector(_left, -_fwd.dot(_left)).normalize();
    _f.crossVectors(_fwd, _left);
    if (this.skull) _sk.copy(this.skull); else h.bones.head.localToWorld(_sk.copy(SKULL));
    const G = this._arms || (this._arms = { L: new ArmGrip('L'), R: new ArmGrip('R') }), palm = own ? PALM * sc : PALM, dt = Math.min(this._gdt ?? 1 / 72, 0.05);
    let err = 0;
    for (const side of SIDES_RL) {
      const g = G[side], at = side === 'R' ? _bottomGrip : _top, sh = side === 'R' ? _sR : _sL;
      toList(sh, g.S); toList(at, g.at); toList(_bx, g.X); toList(_by, g.Y); toList(_bz, g.Z); toList(_left, g.l); toList(_f, g.u); toList(_fwd, g.f);
      for (let i = 0; i < 3; i++) g.O[i] = (_sL.getComponent(i) + _sR.getComponent(i)) / 2;
      toList(_sk, g.K); g.head = this.headRoom ?? HEAD_ROOM * sc;
      g.a = h.bones[nm('elbow', side)].position.length() * sc; g.b = h.bones[nm('hand', side)].position.length() * sc;
      g.palm = palm; g.beta = battingGripAngle(side); g.high = side === 'L' ? elbowUp : 0;
      const last = this.lastBend(side);
      g.was = last ? toList(last, g.last) : null; g.most = ELBOW_SPEED * mix(0.15, 1, into) * dt; g.hint = ways ? ways[side] : null; g.loose = own; g.pull = own ? OWN_PULL * (ways ? ways[nm('k', side)] : 0) : PULL;
      g.solve();
      // (kept continuous: no faster than a hand goes round a handle, an elbow round its arm)
      const turn = this.limitStep(this._roll || (this._roll = { L: null, R: null, bL: null, bR: null, f: null }), side, g.turn, ROLL_RATE);
      if (turn !== g.turn) g.place(turn);
      fromList(this._eb[side], g.n); this._eb[nm('ok', side)] = true;
      fromList(_wr, g.W); fromList(_pole, g.n).multiplyScalar(0.6).add(sh);
      h.ikArm(side, _wr, _pole);
      this.stretchTo(side, _wr, _pole, own ? 1.5 : 1.18);          // (a smaller correction for the AI than for tracked hands)
      // the hand on it: x the back of the left hand / the palm of the right, y knuckles to wrist, z the thumb's side
      const c = Math.cos(turn), s = Math.sin(turn);
      _xr.copy(_bx).multiplyScalar(c).addScaledVector(_bz, s);
      _gx.copy(_bz).multiplyScalar(c).addScaledVector(_bx, -s);
      _gy.copy(_xr).multiplyScalar(-g.sb).addScaledVector(_by, g.cb);
      _gz.copy(_xr).multiplyScalar(-g.cb).addScaledVector(_by, -g.sb);
      this.setHand(side, _q.setFromRotationMatrix(_m.makeBasis(_gx, _gy, _gz)));
      err = Math.max(err, h.worldPos(nm('hand', side), _el).distanceTo(_wr));
    }
    this.gripErr = err;
  }

  // The bat beyond the arms' reach: lean the trunk (spine and chest) toward it,
  // up to ~40 deg, so that both shoulders come within reach of their hand.
  // (your own figure: begun for where the hands will be in a moment, and no faster than a trunk leans: reachEase; and not for the
  // last few cm, for which a shoulder goes after its hand: this body has no collar-bones, the arms are that much longer instead)
  reachLean(bot, top) {
    const h = this.h, sc = h.root.scale.x, reach = (this.armLen * sc / this.armScale0 + PALM * 0.8) * (this.reachEase ? 1.03 : 0.97), E = this.reachEase, lean = E && _lean.set(0, 0, 0);
    if (E) { for (let i = 0; i < 2; i++) _qw[i].copy(h.bones[TRUNK_SHARE2[i][0]].quaternion); bot = _botA.copy(bot).add(this.reachAhead); top = _topA.copy(top).add(this.reachAhead); }
    for (let pass = 0; pass < 2; pass++) {
      h.update();
      const over = Math.max(h.worldPos('shoulderR', _a).distanceTo(bot), h.worldPos('shoulderL', _b).distanceTo(top)) - reach;
      if (over <= 0.002) break;
      const sp = h.worldPos('spine', _v1), shm = _v2.addVectors(_a, _b).multiplyScalar(0.5);
      _x.subVectors(shm, sp); const L = _x.length(); _x.normalize();
      _y.addVectors(bot, top).multiplyScalar(0.5).sub(sp).normalize();
      const full = Math.acos(clamp(_x.dot(_y), -1, 1));
      if (full < 1e-3) break;
      const ang = Math.min(full, over / Math.max(0.2, L) * 1.1, this.leanMax ? this.leanMax[pass] : pass ? 0.35 : 0.4);
      _q.setFromUnitVectors(_x, _y);
      _ql.identity().slerp(_q, ang / full);
      if (E) lean.addScaledVector(_x.cross(_y).normalize(), ang);
      this.leanTrunk(_ql);
    }
    if (!E) return;
    for (let i = 0; i < 2; i++) h.bones[TRUNK_SHARE2[i][0]].quaternion.copy(_qw[i]);
    easeTo(E, 0, lean, EASE_LEAN * this.easeDt());
    const a = fromList(_x, E).length();
    if (a > 1e-4) this.leanTrunk(_ql.setFromAxisAngle(_x.divideScalar(a), a));
  }
  leanTrunk(q) {
    const h = this.h;
    for (const [b, f] of TRUNK_SHARE2) {
      h.bones[b].getWorldQuaternion(_qt);
      h.setWorldQuat(b, _qt.premultiply(_q.identity().slerp(q, f)));
    }
  }
  easeDt() { return Math.min(this._gdt ?? 1 / 72, 0.05); }

  // Still well out of reach after leaning (your figure down on its knee for a
  // sweep while you stand, a stride that left your hands behind): the pelvis
  // goes toward the bat (up to 0.45 m), the feet staying where they are.
  reachShift(bot, top) {
    const h = this.h, sc = h.root.scale.x, reach = (this.armLen * sc / this.armScale0 + PALM * 0.8) * 1.04, E = this.reachEase;
    h.update();
    if (E) { bot = _botA.copy(bot).add(this.reachAhead); top = _topA.copy(top).add(this.reachAhead); }
    const over = Math.max(h.worldPos('shoulderR', _a).distanceTo(bot), h.worldPos('shoulderL', _b).distanceTo(top)) - reach;
    if (over <= 0 && !(E && hyp3(E[3], E[4], E[5]) > 1e-4)) { if (E) E[3] = E[4] = E[5] = 0; return; }
    const S = this._rs || (this._rs = { aL: new THREE.Vector3(), aR: new THREE.Vector3(), kL: new THREE.Vector3(), kR: new THREE.Vector3(), qL: new THREE.Quaternion(), qR: new THREE.Quaternion(), d: new THREE.Vector3() });
    for (const sd of SIDES) { h.worldPos(nm('ankle', sd), S[nm('a', sd)]); h.worldPos(nm('knee', sd), S[nm('k', sd)]); h.bones[nm('ankle', sd)].getWorldQuaternion(S[nm('q', sd)]); }
    S.d.addVectors(bot, top).multiplyScalar(0.5).sub(_v1.addVectors(_a, _b).multiplyScalar(0.5)).normalize().multiplyScalar(clamp(over, 0, 0.45));
    // (your own figure: only so far along the ground, and hardly down: it does not crouch after a bat you let hang)
    const lim = this.reachLimit;
    if (lim) { const l = hyp(S.d.x, S.d.z); if (l > lim.along) { S.d.x *= lim.along / l; S.d.z *= lim.along / l; } S.d.y = Math.max(S.d.y, -lim.down); }
    if (E) { easeTo(E, 3, S.d, EASE_SHIFT * this.easeDt()); fromList(S.d, E, 3); }
    const hips = h.bones.hips;
    hips.getWorldPosition(_v1).add(S.d);
    hips.position.copy(hips.parent.worldToLocal(_v1));
    h.update();
    for (const sd of SIDES) {
      h.ikLeg(sd, S[nm('a', sd)], S[nm('k', sd)].add(S.d));
      h.setWorldQuat(nm('ankle', sd), S[nm('q', sd)]);
    }
  }

  // In pads, a bat in his hand: his arms hang wider as he goes.
  onFeet(t, lean = 0) {
    super.onFeet(t, lean);
    const k = sstep(0, 1, this.G.on) * sstep(0, 1, this.G.arms);
    if (k > 0) { this.h.addRot('shoulderR', 0, 0, -0.13 * k); this.h.addRot('shoulderL', 0, 0, 0.07 * k); }
  }
  // Generic locomotion (running between the wickets / walking), carrying the bat.
  updateMoving(dt, t, look = null, diving = false, sad = false, joy = 0) {
    this.restArms();
    const h = this.h;
    this.mode = 'run';
    this.gait(dt);
    h.reset();
    this.onFeet(t);
    this.poseKey = diving ? 'dive' : 'move';
    if (sad) { const k = +sad; h.addRot('spine', 0.12 * k, 0, 0); h.addRot('neck', 0.34 * k, 0, 0); h.addRot('head', 0.16 * k, 0, 0); }     // out: walking off, head down (sad: 0..1)
    if (diving) {                                  // full-length dive for the crease, bat stretched out
      h.bones.hips.position.y = h.hipsRest.y * 0.42;
      h.rot('spine', 1.15, 0, 0); h.rot('chest', 0.2, 0, 0); h.rot('neck', -0.7, 0, 0);
      h.rot('shoulderR', -2.7, 0, -0.1); h.rot('elbowR', -0.05, 0, 0); h.rot('shoulderL', -2.2, 0, 0.3);
      h.rot('hipL', 0.5, 0, 0.1); h.rot('hipR', 0.9, 0, -0.1); h.rot('kneeL', 0.3, 0, 0); h.rot('kneeR', 0.5, 0, 0);
      this.apply();
    }
    lookSteady(h, !diving ? look : null, 0.8, dt, this._gs);      // (at a neck's pace: the ball appearing, or a turn at the crease)
    this.smooth(dt);
    this.feet(dt, diving ? FREE : GOING);
    // (the batting side has won: both arms up, the bat raised in the right hand -- the carried bat follows the forearm)
    if (joy > 0.001) { this.forward(_fwd); poseArms(h, _fwd, 'arms', joy, t, this._gs); }
    this.armBlend(dt);
    this.carryOn(dt);
    this.noteArm();
    this._shown = h.snapshot(this._shown || undefined); this._sameShown = false;     // (what is shown: the hand round the handle)
    this.settle();
  }
  // On the turf, and lifted out of it if any of him is in it: the bat with him.
  settle() { const h = this.h; h.syncShadow(); if (h.guardLift > 0) this.bat.position.y += h.guardLift; }
  // His right hand, the handle in it, kept off his thigh as that comes through there.
  handOut() {
    const h = this.h, most = (THIGH_R + 0.035) * h.root.scale.y;
    h.update(); h.worldPos('handR', _a); h.worldPos('hipR', _b); h.worldPos('kneeR', _e).sub(_b);
    _v1.subVectors(_a, _b); _v1.addScaledVector(_e, -clamp(_v1.dot(_e) / _e.lengthSq(), 0, 1));       // (from the middle of the thigh out to the hand)
    const off = most * most - _v1.lengthSq();
    if (off <= 0) return;
    this.forward(_fwd); _v2.copy(_v1).normalize(); _v2.x -= 0.7 * _fwd.z; _v2.z += 0.7 * _fwd.x; _v2.normalize();      // (away from it, and to his right)
    const out = _v1.dot(_v2);
    h.nudgeArm('R', _a.addScaledVector(_v2, Math.sqrt(out * out + off) - out), _f.copy(_v2), 0);
  }
  // The bat carried in his right hand, on its way there or there already; ground: run in along the turf (runPose.js).
  carryOn(dt, ground = null) {
    this.handOut();
    if (this._batFrom ? this._batFrom.hold : this._batKey !== this.poseKey && this._held && this._held.on) {
      const B = this.batClock(dt, 0.28);
      // (it may have begun anew this very frame, from where he had no hold of it: then as it would have without one)
      if (B && B.hold) this.carryOver(B, dt); else { this.placeCarriedBat(); this.toeUp(dt); this.swingOn(dt); if (B) this.batSmooth(0); this.gripHandle(); }
      this.noteBat();
    } else { this.placeCarriedBat(); if (ground) { this.toeUp(); ground(this); } this.toeUp(dt); this.swingOn(dt); if (ground) this.toeOut(); this.batSmooth(dt); this.gripHandle(); }
  }
  // Running between the wickets (M: render/runMotion.js).
  updateRunning(dt, t, M, look = null, joy = 0) {
    poseRun(this, dt, t, M, look, joy);
    this.noteArm();
    this._shown = this.h.snapshot(this._shown || undefined); this._sameShown = false;
    this.settle();
  }

  // Full-length dive for the crease. dv = { t: s since the launch, down: s
  // since coming to rest (0 while still moving), up: 0..1 getting up }.
  // A real dive: the last stride throws him forward, a low flat flight of
  // about a third of a second, down on the chest and thighs with the bat at
  // full stretch along the ground, sliding in; he lies where he stops for a
  // moment (as long as the third umpire is looking at it), then pushes up
  // onto his hands and a knee, onto his feet, and stands.
  // The body is put on the turf, not held over it: its height is set from the
  // lowest point of the trunk and thighs (down to the turf from the landing
  // on), and hands, forearms, shins and boots are kept on top of the turf.
  updateDive(dt, t, dv) {
    const h = this.h, sc = h.root.scale.y;
    this.mode = 'run';
    this.poseKey = 'dive';
    const u = dv.t, g = dv.up || 0;
    const flat = sstep(0, 0.24, u);                         // tipping forward to horizontal
    const air = 1 - sstep(0.28, 0.4, u);                    // still in the air (1) -> down (0)
    const reach = sstep(0, 0.16, u);                        // arms and bat thrown forward
    const rest = dv.down > 0 ? sstep(0, 0.35, dv.down) : 0; // stopped: the head comes up
    h.reset();
    if (g <= 0) {
      h.rot('hips', DIVE_PITCH * flat, 0, 0);
      h.rot('spine', 0.25 * (1 - flat) - 0.12 * flat - 0.1 * rest, 0, 0);
      h.rot('chest', -0.1 * flat, 0, 0);
      h.rot('neck', -0.5 * flat - 0.12 * rest, 0, 0); h.rot('head', -0.42 * flat - 0.1 * rest, 0, 0);     // eyes on the line
      h.rot('shoulderR', -2.98 * reach, 0, -0.05); h.rot('elbowR', -0.04, 0, 0);                         // bat arm at full stretch
      h.rot('shoulderL', mix(-2.75, -2.2, 1 - air) * reach, 0, 0.32 * flat); h.rot('elbowL', -0.2 - 0.75 * (1 - air), 0, 0);
      // the take-off leg trails straight, the other knee drives through and then straightens
      const drive = reach * (1 - flat);                                                                 // (only as he leaves the ground)
      h.rot('hipL', -0.95 * drive + 0.05 * flat, 0, 0.09); h.rot('kneeL', 1.2 * drive + (0.5 * air + 0.14 * (1 - air)) * flat, 0, 0);
      h.rot('hipR', 0.45 * drive + (0.22 * air + 0.1 * (1 - air)) * flat, 0, -0.09); h.rot('kneeR', 0.2 * drive + 0.22 * flat, 0, 0);
      h.rot('ankleL', 0.95 * flat, 0, 0); h.rot('ankleR', 0.95 * flat, 0, 0);                            // toes pointed back
    } else {
      // getting up: prone -> hands and a knee -> crouched on the feet -> standing
      h.rot('hips', keys(GETUP.pitch, g), 0, 0);
      h.rot('spine', keys(GETUP.spine, g), 0, 0);
      h.rot('chest', -0.1 * (1 - g), 0, 0);
      h.rot('neck', -0.62 * (1 - sstep(0, 0.7, g)), 0, 0); h.rot('head', -0.52 * (1 - sstep(0, 0.7, g)), 0, 0);
      h.rot('shoulderR', keys(GETUP.shR, g), 0, -0.05); h.rot('elbowR', keys(GETUP.elR, g), 0, 0);
      h.rot('shoulderL', keys(GETUP.shL, g), 0, 0.32 * (1 - g)); h.rot('elbowL', keys(GETUP.elL, g), 0, 0);
      h.rot('hipL', keys(GETUP.hipL, g), 0, 0.09); h.rot('kneeL', keys(GETUP.kneeL, g), 0, 0);
      h.rot('hipR', keys(GETUP.hipR, g), 0, -0.09); h.rot('kneeR', keys(GETUP.kneeR, g), 0, 0);
      const ank = keys(GETUP.ankle, g);
      h.rot('ankleL', ank, 0, 0); h.rot('ankleR', ank, 0, 0);
    }
    this.apply();
    this.smooth(dt, 0.12);
    // Height. In the air: the underside of the trunk follows the flight (a
    // low arc down to the turf). Down: the body lies on the turf. Getting up:
    // whatever is lowest (hands and knee, then the feet) stands on it.
    h.update();
    const body = h._diveIdx || (h._diveIdx = ['hips', 'spine', 'chest', 'hipL', 'hipR'].map((n) => h.boneList.indexOf(h.bones[n])));
    const all = h.lowest() - h.root.position.y;
    if (g > 0) h.bones.hips.position.y -= all / sc;
    else {
      // (the take-off foot is still on the turf for the first few hundredths:
      // from the pose standing on its lowest point over to the flight's arc)
      const low = h.lowest(body) - h.root.position.y, tau = Math.max(0, u - DIVE_OFF);
      const arc = Math.max(0, DIVE_H0 - 0.5 * 9.81 * tau * tau) * sc;
      h.bones.hips.position.y += (mix(low - all, arc, sstep(DIVE_OFF - 0.03, DIVE_OFF + 0.07, u)) - low) / sc;
    }
    h.update();
    if (g <= 0) { h.clearFoot('L'); h.clearFoot('R'); h.update(); h.clearHand('L'); h.clearHand('R'); h.update(); }
    // The bat: out in front of the right hand along the ground, toe on the
    // turf, face down; carried again as he gets up.
    const k = g > 0 ? 1 - sstep(0.15, 0.6, g) : reach;
    if (k < 1) this.placeCarriedBat();                                                     // (from / back to the way it is carried on the run)
    h.bones.handR.getWorldPosition(_a);
    this.forward(_fwd);
    const drop = Math.asin(clamp((_a.y - 0.03) / -BLADE_TOE, -0.2, 0.9));                  // enough tilt for the toe to touch
    _y.set(-_fwd.x * Math.cos(drop), Math.sin(drop), -_fwd.z * Math.cos(drop));      // bat +Y: from the toe back up the handle
    _x.set(_fwd.z, 0, -_fwd.x);
    _z.crossVectors(_x, _y);                                                        // face down
    _q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    this.bat.quaternion.slerp(_q, k);
    this.bat.position.lerp(_a.addScaledVector(_y, -PALM), k);
    this.gripHandle();
    // (the dive places the bat itself, continuous from and back to the carry)
    this._batFrom = null; this._batKey = this.poseKey; this.noteBat();
    this._armFrom = null; this._armKey = this.poseKey; this.noteArm();
    h.syncShadow();
  }

  // Bat in the right hand while running or standing: it carries on the line
  // of the forearm, so it hangs toe-down by the leg when the arm hangs and
  // points ahead when the arm is pumping; the toe never goes into the ground.
  carry() { this.placeCarriedBat(); this.gripHandle(); }
  placeCarriedBat() {
    const h = this.h;
    h.update();
    h.bones.handR.getWorldPosition(_a);
    h.bones.elbowR.getWorldPosition(_el);
    this.forward(_fwd);
    _f.subVectors(_a, _el).normalize().multiplyScalar(0.7).add(_b.set(0, -0.45, 0)).addScaledVector(_fwd, 0.18).normalize();
    const toeY = _a.y - _f.y * BLADE_TOE;
    if (toeY < 0.03) { _f.y += (0.03 - toeY) / -BLADE_TOE; _f.normalize(); }
    _y.copy(_f).negate();                                     // bat +Y: back up the handle
    _z.copy(_fwd).addScaledVector(_y, -_fwd.dot(_y));         // face forward
    if (_z.lengthSq() < 1e-4) _z.set(_fwd.z, 0, -_fwd.x);
    _z.normalize();
    _x.crossVectors(_y, _z);
    this.bat.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    if (this.batBack) this.bat.quaternion.multiply(HALF_ROLL);
    this.bat.position.copy(_a).addScaledVector(_f, PALM);
    this.batClearOfLegs(_a, OFF_WRIST);
  }
  // The toe of the bat he carries never in the turf: the bat turned up about his hand. dt: from the way it pointed last
  // frame it goes round at a bat's pace too (BAT_TURN), rather than flick across as it passes straight down.
  toeUp(dt = 0) {
    const bat = this.bat, S = dt > 0 ? this._batShown : null, y = _y.set(0, 1, 0).applyQuaternion(bat.quaternion), low = 0.025;
    const most = clamp((bat.position.y + PALM * y.y - low) / (PALM - BLADE_TOE), -0.3, 1), under = y.y > most;
    if (!under && !S) return;
    // (nearly straight down it says little about which way: out in front of him, then)
    this.forward(_fwd); _f.set(y.x, 0, y.z);
    if (under) _f.addScaledVector(_fwd, -0.25);
    let s = Math.min(y.y, most), c = Math.sqrt(1 - s * s), az = Math.atan2(_f.x, _f.z), by = 0;
    if (S) {
      _x.set(0, 1, 0).applyQuaternion(S.q);
      if (hyp(_x.x, _x.z) > 0.03) {
        const was = Math.atan2(_x.x, _x.z); let d = az - was; if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
        const lim = BAT_TURN * dt / Math.max(c, 0.05); by = clamp(d, -lim, lim) - d; az += by;
      }
    }
    if (!under && Math.abs(by) < 1e-3) return;
    _f.set(c * Math.sin(az), s, c * Math.cos(az));
    bat.quaternion.premultiply(_qt.setFromUnitVectors(y, _f));
    bat.position.addScaledVector(y, PALM).addScaledVector(_f, -PALM);       // (about his wrist)
  }
  // No quicker than that from the way it lay last frame, whatever turned it (his legs in its way, now on the one side of it, now on the other).
  swingOn(dt) {
    const bat = this.bat, S = this._batShown;
    if (!S || !(dt > 0)) return;
    const a = S.q.angleTo(bat.quaternion), lim = BAT_TURN * dt;
    if (a <= lim) return;
    bat.position.addScaledVector(_y.set(0, 1, 0).applyQuaternion(bat.quaternion), PALM);
    bat.quaternion.copy(_q.copy(S.q).slerp(bat.quaternion, lim / a));
    bat.position.addScaledVector(_y.set(0, 1, 0).applyQuaternion(bat.quaternion), -PALM);
  }
  // Its toe in the turf all the same (his hand gone down quicker than it comes round): his hand up until it is out.
  toeOut() {
    const h = this.h, bat = this.bat, y = _y.set(0, 1, 0).applyQuaternion(bat.quaternion), up = 0.02 - bat.position.y - y.y * BLADE_TOE;
    if (up <= 0) return;
    h.worldPos('handR', _a); _a.y += up;
    h.nudgeArm('R', _a, _f.set(0, 1, 0), 0); h.update();
    bat.position.copy(h.worldPos('handR', _a)).addScaledVector(_y.set(0, 1, 0).applyQuaternion(bat.quaternion), -PALM);
  }
  // The fist round the handle: the right hand turned to the bat as it is now
  // (carried, leaning on it, or on its way between the two).
  gripHandle() {
    const h = this.h;
    h.update();
    h.bones.handR.getWorldPosition(_a);
    h.bones.elbowR.getWorldPosition(_el);
    _y.set(0, 1, 0).applyQuaternion(this.bat.quaternion);
    _f.subVectors(_a, _el);
    const fl = _f.length();
    _f.addScaledVector(_y, -_f.dot(_y));
    // (the forearm nearly along the handle -- leaning on the bat -- says little
    // about which way the fist turns: keep turning it the way it was)
    const R = this._grip;
    if (R && _f.lengthSq() > 1e-10) {
      const w = sstep(0.08, 0.3, _f.length() / Math.max(1e-6, fl));
      R.addScaledVector(_y, -R.dot(_y));
      if (R.lengthSq() > 1e-8) {
        // turned about the handle from the way it was toward the forearm's way
        // (by w, and never faster than GRIP_TURN a frame)
        R.normalize(); _f.normalize();
        const th = Math.atan2(_v1.crossVectors(R, _f).dot(_y), R.dot(_f));
        _f.copy(R).applyAxisAngle(_y, clamp(th * w, -GRIP_TURN, GRIP_TURN));
      }
    }
    if (_f.lengthSq() > 1e-6) {
      _f.normalize();
      (this._grip || (this._grip = new THREE.Vector3())).copy(_f);
      _v1.copy(_f).negate();
      _v2.copy(_y).negate();
      _x.crossVectors(_v1, _v2);
      h.setWorldQuat('handR', _q.setFromRotationMatrix(_m.makeBasis(_x, _v1, _v2)));
    }
  }

  // Turn the bat about the grip (the hand) until its blade is clear of the
  // legs and pads (a carried bat swinging past the thigh / shin on the run, a
  // bat hanging by the knee). Iterated on the worst point of the blade.
  // Carried it turns about his wrist instead (world; off: from there to the bat's origin, seen from the bat).
  batClearOfLegs(wrist = null, off = null) {
    const h = this.h, bat = this.bat, sc = h.root.scale.y, G = BAT_GEO;
    h.update();
    const segs = _legSegs;
    h.worldPos('hipL', segs[0]); h.worldPos('kneeL', segs[1]); h.worldPos('ankleL', segs[2]);
    h.worldPos('hipR', segs[3]); h.worldPos('kneeR', segs[4]); h.worldPos('ankleR', segs[5]);
    for (let it = 0; it < 4; it++) {
      bat.updateMatrixWorld(true);
      _mi.copy(bat.matrixWorld).invert();
      let worst = 0;
      for (const [a, b] of LEG_PAIRS) {
        const r = (b === 1 || b === 4 ? THIGH_R : PAD_R) * sc;
        for (let i = 0; i <= 5; i++) {
          _bx.lerpVectors(segs[a], segs[b], i / 5);
          _bz.copy(_bx).applyMatrix4(_mi);                       // into the bat's frame
          const gap = r - G.bladeSdf(_bz);
          if (gap <= worst) continue;
          worst = gap;
          // the nearest point of the blade (box clamp; inside: straight across the face)
          _gx.set(clamp(_bz.x, -G.bladeHalf.x, G.bladeHalf.x), clamp(_bz.y, G.toeY, G.shoulderY), clamp(_bz.z, -G.bladeHalf.z, G.bladeHalf.z));
          _xr.subVectors(_gx, _bz);
          if (_xr.lengthSq() < 1e-8) _xr.set(0, 0, _bz.z >= 0 ? -1 : 1);
          _gx.applyMatrix4(bat.matrixWorld);
          _xr.transformDirection(bat.matrixWorld);
        }
      }
      if (worst < 0.003) break;
      // turn the bat about the grip so that blade point moves out of the leg
      _gy.subVectors(_gx, wrist || bat.position);
      const L = _gy.length();
      _gz.crossVectors(_gy, _xr);
      if (L < 1e-3 || _gz.lengthSq() < 1e-8) break;
      _qt.setFromAxisAngle(_gz.normalize(), Math.min(0.5, (worst + 0.01) / L));
      bat.quaternion.premultiply(_qt);
      if (wrist) bat.position.copy(off).applyQuaternion(bat.quaternion).add(wrist);
    }
  }

  // The bat is where the bat is (physics / your hands): a pad in its way gives,
  // the knee turned aside about the line from the hip to the planted foot by the
  // least that clears it (either way round), and only as a knee can: it stays on
  // the side its foot points.
  legsClearOfBat(batPos, batQuat) {
    const h = this.h, lim = LEG_CLEAR * h.root.scale.y;
    _by.set(0, 1, 0).applyQuaternion(batQuat);
    h.update();
    for (const side of SIDES) {
      const hip = h.worldPos(nm('hip', side), _legSegs[0]), knee = h.worldPos(nm('knee', side), _legSegs[1]), ank = h.worldPos(nm('ankle', side), _legSegs[2]);
      const g0 = lim - legToBat(hip, knee, ank, batPos, _by);
      if (g0 < 0.004) continue;
      const ax = _gx.subVectors(ank, hip).normalize(), c = _gy.copy(hip).addScaledVector(ax, _gz.subVectors(knee, hip).dot(ax)), out = _gz.subVectors(knee, c);
      if (out.lengthSq() < 1e-8) continue;
      let best = g0, turn = 0, wasP = g0, wasN = g0;
      for (let i = 1; i <= 12 && best > 0; i++) for (let sg = 1; sg >= -1; sg -= 2) {
        const g = lim - legToBat(hip, _xr.copy(out).applyAxisAngle(ax, sg * i * 0.1).add(c), ank, batPos, _by), was = sg > 0 ? wasP : wasN;
        if (sg > 0) wasP = g; else wasN = g;
        if (g < best - 1e-4) { best = g; turn = sg * 0.1 * (g <= 0 && was > 0 ? i - 1 + was / (was - g) : i); if (g <= 0) break; }
      }
      h.bones[nm('ankle', side)].getWorldQuaternion(_qt);
      kneeWay(out.applyAxisAngle(ax, turn).normalize(), footYaw(_qt), 0);
      h.ikLeg(side, ank, _xr.copy(c).addScaledVector(out, 0.6));
      h.setWorldQuat(nm('ankle', side), _qt);
      h.update();
    }
  }

  // Non-striker style: bat grounded in front, leaning on it.
  // opt (the striker's routines between balls, people.js): { upright: bat held up
  // straight in front (taking guard), shadow: 0..1 through a practice push and
  // shadowW its weight, twirl: rad the bat is spun about its handle }.
  updateLeaning(dt, t, look, tap = 0, opt = null) {
    this.restArms();
    const h = this.h;
    this.mode = 'idle';
    this.gait(dt);
    h.reset();
    this.onFeet(t);
    this.poseKey = 'lean';
    lookSteady(h, look, 0.8, dt, this._gs);
    // (the body cross-fades first, his feet where they stand; then the hand goes onto the bat, wherever the bat is)
    this.smooth(dt);
    this.feet(dt, GOING);
    // (the ball has hit him: bent to the place, his free hand on it: below)
    const hurt = opt && opt.soreW > 0.001 ? SORE[opt.sore] : null;
    if (hurt) { h.addRot('spine', hurt[1] * opt.soreW, 0, 0); h.addRot('chest', 0.3 * hurt[1] * opt.soreW, 0, hurt[2] * opt.soreW); h.addRot('neck', -0.4 * hurt[1] * opt.soreW, 0, 0); h.update(); }
    // Bat: toe grounded ~45 cm ahead to the right, handle up toward the hand.
    this.forward(_fwd);
    _left.set(_fwd.z, 0, -_fwd.x);
    // (wide enough of the right pad that the blade stays out of it)
    const toe = _c.copy(this.h.root.position).addScaledVector(_fwd, 0.44).addScaledVector(_left, -0.33);
    toe.y = 0.06 * tap;                    // (tapping the pitch with it)
    const handle = _d.copy(toe).addScaledVector(_fwd, -0.18).add(_e.set(0, 0.72, 0));
    let both = 0;
    if (opt && opt.upright > 0.001) {
      // held up straight in front of him, both hands on it (asking the umpire for his guard)
      const u = opt.upright, r = this.h.root.position;
      toe.lerp(_v3.copy(r).addScaledVector(_fwd, 0.4).addScaledVector(_left, -0.04).setY(0.3), u);
      handle.lerp(_v3.setY(1.02), u);
      both = u;
    }
    if (opt && opt.shadowW > 0.001) {
      // a practice push: from a short backlift down and through, the head over it
      const s = opt.shadow, w = opt.shadowW, r = this.h.root.position;
      _v3.copy(r).addScaledVector(_fwd, 0.05 + 0.6 * s).addScaledVector(_left, -0.22).setY(0.32 - 0.24 * s);
      toe.lerp(_v3, w);
      _v3.copy(r).addScaledVector(_fwd, 0.22 + 0.3 * s).addScaledVector(_left, -0.08).setY(1.0 - 0.08 * s);
      handle.lerp(_v3, w);
      h.addRot('spine', 0.22 * w * (0.4 + 0.6 * s), 0, 0); h.update();
      both = Math.max(both, w);
    }
    const dir = _e.subVectors(handle, toe).normalize();
    _q.setFromUnitVectors(_up, dir);
    if (opt && opt.twirl) _q.premultiply(_ql.setFromAxisAngle(dir, opt.twirl));       // (a twirl of the bat in the fingers)
    this.bat.quaternion.copy(_q);
    // bat origin (grip point) is the bat's own grip-to-toe length above the toe along its axis
    // (a shorter one put the toe in the turf and the bat beside his hand, not in it)
    this.bat.position.copy(toe).addScaledVector(dir, -BAT_GEO.toeY);
    this.batSmooth(dt);
    if (this._batFrom) { this.batClearOfLegs(); this.noteBat(); }                    // (on its way over there: round his legs)
    // the wrist a palm up the handle from the grip point (as when he carries it)
    h.update();
    _y.set(0, 1, 0).applyQuaternion(this.bat.quaternion);
    const wrist = _hold.copy(this.bat.position).addScaledVector(_y, PALM);
    const poleR = h.worldPos('shoulderR', _pole).add(_v2.set(0, -0.5, 0)).addScaledVector(_left, -0.4), B = this._batFrom;
    if (B && B.hold) {
      // (from the way it held the bat before, out of his stance: the wrist, the elbow and the forearm's twist go
      // over to this hold with the bat, the hand on it all the way)
      const E = h.bones.elbowR.quaternion;
      _q2.copy(this.bat.quaternion).multiply(_ql.copy(B.hold.q).invert());                       // (the hand as it lay on the bat)
      wrist.lerp(_v1.copy(B.hold.p).applyQuaternion(_q2).negate().add(this.bat.position), 1 - B.w);
      poleR.lerp(h.worldPos('elbowR', _v1), 1 - B.w);
      _qt.copy(E);
      h.ikArm('R', wrist, poleR);
      if (!B.fore) B.fore = _ql.copy(E).invert().multiply(_qt).clone();
      E.multiply(_qt.identity().slerp(B.fore, 1 - B.w));
      this._armFrom = null; this._armKey = this.poseKey;
    } else { h.ikArm('R', wrist, poleR); this.armBlend(dt); }
    this.gripHandle();
    if (B && B.hold) this.turnHand(B, _q2.copy(this.bat.quaternion).multiply(_ql.copy(B.hold.q).invert()));
    if (both > 0.001) {
      // the top hand on the handle above the bottom one
      const Q = this._gs.q, B = h.bones;
      Q[0].copy(B.shoulderL.quaternion); Q[1].copy(B.elbowL.quaternion);
      h.update();
      _y.set(0, 1, 0).applyQuaternion(this.bat.quaternion);
      const wl = _hold.copy(this.bat.position).addScaledVector(_y, PALM + HAND_GAP);
      h.ikArm('L', wl, h.worldPos('shoulderL', _pole).add(_v2.set(0, -0.5, 0)).addScaledVector(_left, 0.4));
      if (both < 1) { _ql.copy(B.shoulderL.quaternion); B.shoulderL.quaternion.copy(Q[0]).slerp(_ql, both); _ql.copy(B.elbowL.quaternion); B.elbowL.quaternion.copy(Q[1]).slerp(_ql, both); }
    }
    // A boundary (or a let-off) for his side: a pump of the free fist, eyes up.
    if (hurt && both < 0.01) { this.forward(_fwd); poseArms(h, _fwd, hurt[0], opt.soreW, t, this._gs); }
    const md = moodAt(t);
    if (md && md.mood === 'dejected' && both < 0.01 && !hurt) { this.forward(_fwd); poseArms(h, _fwd, 'fistL', envelope(md.age - 0.3, 2.2, 0.2, 0.5), t, this._gs); }
    this.noteArm();
    this._shown = h.snapshot(this._shown || undefined); this._sameShown = false;     // (what is shown: the arm on the bat)
    h.syncShadow();
  }
}
const _e = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _hold = new THREE.Vector3(), _e2v = new THREE.Vector3();
const _bottomGrip = new THREE.Vector3();
const BAT_TURN = 16;          // rad/s: the fastest a bat carried in one hand is swung round
const _H = new THREE.Vector3(), _iL = new THREE.Vector3(), _iR = new THREE.Vector3(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _top = new THREE.Vector3();
const _ql = new THREE.Quaternion(), _ft = new THREE.Vector3(), _sR = new THREE.Vector3(), _sL = new THREE.Vector3(), _ch = new THREE.Vector3(), _pole = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _hp = new THREE.Vector3(), _el = new THREE.Vector3(), _f = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
const _sk = new THREE.Vector3(), _wr = new THREE.Vector3(), _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3(), _xr = new THREE.Vector3(), _gx = new THREE.Vector3(), _gy = new THREE.Vector3(), _gz = new THREE.Vector3(), _qt = new THREE.Quaternion();
// Blade from the shoulder to the toe, along the bat's +Y from the grip point (m).
const BLADE_TOP = CONFIG.bat.gripFromHandleTop - CONFIG.bat.handleLength, BLADE_TOE = BLADE_TOP - CONFIG.bat.bladeLength;
const THIGH_R = 0.12, PAD_R = 0.17;   // thigh (and the pad's flap), padded shin and knee roll: axis to surface (m)
const BAT_GEO = new BatGeometry(CONFIG.bat);
const LEG_CLEAR = 0.19;          // (legsClearOfBat) leg axis to the blade's centre line: the pad (to ~0.15 at the front) + a little
const LEG_PAIRS = [[0, 1], [1, 2], [3, 4], [4, 5]];
const OFF_WRIST = new THREE.Vector3(0, -PALM, 0);
const _legSegs = [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3());
// How near a leg (hip, knee, ankle) comes to the middle line of a blade (the grip at `at`, `up` up the handle).
function legToBat(hip, knee, ank, at, up) {
  let d = 9;
  for (let i = 0; i <= 6; i++) {
    _bx.copy(at).addScaledVector(up, BLADE_TOP - (BLADE_TOP - BLADE_TOE) * i / 6);
    d = Math.min(d, _bx.distanceTo(closestOnSeg(_bx, hip, knee, _bz)), _bx.distanceTo(closestOnSeg(_bx, knee, ank, _bz)));
  }
  return d;
}
function closestOnSeg(p, a, b, out) {
  out.subVectors(b, a);
  const l2 = out.lengthSq();
  const t = l2 > 1e-9 ? clamp(_hp.subVectors(p, a).dot(out) / l2, 0, 1) : 0;
  return out.multiplyScalar(t).add(a);
}
// Dive: how far the body tips (just short of flat: the chest a little up).
const DIVE_PITCH = 1.5;
const DIVE_OFF = 0.07, DIVE_H0 = 0.42;       // s after the launch that the feet leave the turf; the underside's height then (m): it falls from there
// Getting up after a dive (0 = lying, 1 = on his feet).
const GETUP = {
  pitch: [[0, DIVE_PITCH], [0.3, 1.32], [0.62, 0.8], [1, 0.1]],
  spine: [[0, -0.22], [0.3, -0.08], [0.62, 0.3], [1, 0.05]],
  shR: [[0, -2.98], [0.3, -1.7], [0.62, -0.85], [1, -0.15]], elR: [[0, -0.04], [0.3, -0.35], [1, -0.3]],
  shL: [[0, -2.2], [0.3, -1.62], [0.62, -0.8], [1, 0.05]], elL: [[0, -0.95], [0.3, -0.3], [1, -0.2]],
  hipL: [[0, 0.05], [0.3, -1.25], [0.62, -1.75], [1, -0.08]], kneeL: [[0, 0.14], [0.3, 1.75], [0.62, 1.95], [1, 0.1]],
  hipR: [[0, 0.1], [0.3, -0.25], [0.62, -1.3], [1, 0]], kneeR: [[0, 0.22], [0.3, 0.85], [0.62, 1.7], [1, 0.1]],
  ankle: [[0, 0.95], [0.35, 0.25], [0.62, -0.35], [1, 0]],
};
const _toeDown = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.25, 0, 0));
const _carryRot = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 + 0.3, 0, 0));
