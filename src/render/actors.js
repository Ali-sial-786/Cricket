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
import { swingAt } from './swingProfile.js';
import { battingGripAngle } from './gear.js';
import { poseIdle, poseLocomotion, plantFeet, heelFor, poseReady, poseThrow, poseDive, posePickup, poseCelebrate, strideFor, keys, sstep, clamp, mix, nm, SIDES, SIDES_RL, SIDE_SG, hyp } from './anim.js';
import { clipsReady, applyClip, applyLocomotion, strideAt, clipInfo, settle, MASK_ALL, MASK_LEGS } from './clips.js';
import { bodyPhase, captureTime, leadElbow } from './shotSense.js';
import { shotFor, poseShot } from './shots.js';
import { coverDriveBat, coverDriveBody, finishCoverDrive } from './coverDrive.js';
import { steadyKnees, legsNow, legsBlend, kneeWay, footYaw } from './legs.js';
import { CONFIG } from '../config.js';
import { FAST_CLEAR } from '../game/playerSpace.js';
import { BatGeometry } from '../physics/bat.js';
import { PITCH } from '../physics/pitch.js';
import { steerAmong } from '../game/fielding.js';
import { moodAt, reactionFor, idleGesture, envelope, poseArms, lookSteady, gestureStore, live, hash01, MOOD_DUR, IDLE_SLOT } from './gestures.js';

const TAU = Math.PI * 2;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _reach = new THREE.Vector3();
const _fwd = new THREE.Vector3(), _left = new THREE.Vector3();
const _lkA = new THREE.Vector3(), _lkB = new THREE.Vector3(), _lkP = new THREE.Vector3(), _lkT = new THREE.Vector3(), _lkQ = new THREE.Quaternion();
const LOCK_RUN = 1.6;               // the feet held at a walk / setting off / pulling up, below this speed (m/s)
const LOCK_STEP = 0.24;             // a held foot let go on the turf steps back to the pose's spot in this long (s)
const LOCK_MAX = 0.35;               // a held foot no further than this from where the pose has it (m)
const _cm = new THREE.Matrix4(), _cp = new THREE.Vector3(), _cq = new THREE.Quaternion();
const TRUNK_SHARE = [['spine', 0.45], ['chest', 0.55]], TRUNK_SHARE2 = [['spine', 0.55], ['chest', 0.45]];   // (a turn of the trunk shared out)
// The fielders' states in which a far man may be posed less often (FielderActor.calm).
const CALM_STATES = { set: 1, walkin: 1, return: 1, backup: 1, stumps: 1, backstop: 1 };

function copySnap(src, out = { q: [], hipsY: 0, hipsP: new THREE.Vector3() }) {
  for (let i = 0; i < src.q.length; i++) (out.q[i] ||= new THREE.Quaternion()).copy(src.q[i]);
  out.hipsP.copy(src.hipsP);
  return out;
}

function angDiff(a, b) { let d = b - a; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; }

export class Actor {
  constructor(scene, opts) {
    this.h = new Humanoid(opts);
    scene.add(this.h.root);
    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.speed = 0;
    this.phase = Math.random() * TAU;
    this.idleOff = Math.random() * 40;         // each figure's idle runs on its own clock
    this.foldArms = 0;                         // chance of standing with the arms folded (idle clip variant)
    this.poseKey = '';                         // which kind of pose: a change cross-fades (see smooth())
    this.seed = (opts && opts.seed) || Math.floor(this.idleOff * 1000);
    this._gs = gestureStore();                 // (gestures.js: arms under a gesture, the head's last turn)
    // (what the frame code sets later, declared now: one shape per kind of figure)
    this._from = null; this._raw = null; this._shown = null; this._sameShown = false; this._key = undefined; this._bt = 0; this._fd = 0; this.slowNext = 0;
    this._react = null; this._moodW = 0; this._mood = null; this._idleK = 1; this.folded = 0;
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
  cut() { this._from = null; this._raw = null; this._shown = null; this._sameShown = false; this._key = undefined; if (this._gs) this._gs.nOk = false; }
  // Something else posed the figure up to now (a batting stance, another
  // figure it takes over from): the next smooth() cross-fades from this pose.
  handover() { this._raw = this.h.snapshot(this._raw || undefined); this._shown = this.h.snapshot(this._shown || undefined); this._sameShown = false; this._key = '(handover)'; this._from = null; }
  // Take over from another figure of the same man (the AI bowler's own figure
  // and the fielder's figure that fields for him): same place, facing, size,
  // stride and pose, so that the swap cannot be seen; the next pose
  // cross-fades from it.
  takeOver(o, speed = o.speed) {
    this.pos.copy(o.pos); this.heading = o.heading; this.speed = speed; this.phase = o.phase; this.idleOff = o.idleOff;
    this.h.root.scale.copy(o.h.root.scale);
    this.h.boneList.forEach((b, i) => b.quaternion.copy(o.h.boneList[i].quaternion));
    this.h.bones.hips.position.copy(o.h.bones.hips.position);
    this.h.root.position.copy(o.h.root.position); this.h.root.quaternion.copy(o.h.root.quaternion);
    this.handover();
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
  place(x, z, heading = this.heading) { this.pos.set(x, 0, z); this.heading = heading; this.apply(); }
  turnToward(target, dt, rate = 8) {
    const d = angDiff(this.heading, target);
    this.heading += clamp(d, -rate * dt, rate * dt);
  }
  // Stride phase from distance travelled: with the clips the stride is the
  // one the blended walk / jog / sprint covers per cycle, so planted feet stay put.
  gait(dt) {
    const stride = clipsReady() ? strideAt(this.h, this.speed) : strideFor(this.speed);
    this.phase = (this.phase + dt * TAU * this.speed / stride) % TAU;
  }
  // Standing about: the idle clip on this figure's own clock, now and then
  // with the arms folded (procedural sway without the clips).
  idle(t) {
    const h = this.h;
    if (!clipsReady()) { poseIdle(h, t + this.idleOff, 1); return; }
    const T = t + this.idleOff, slot = Math.floor(T / 9), u = T / 9 - slot;
    const fold = (n) => this.foldArms > 0 && ((Math.sin(n * 91.7 + this.idleOff * 13.1) * 43758.5) % 1 + 1) % 1 < this.foldArms;
    const a = fold(slot), b = fold(slot + 1);
    applyClip(h, a ? 'idle_fold_arms' : 'idle', T);
    if (a !== b && u > 0.88) applyClip(h, b ? 'idle_fold_arms' : 'idle', T, sstep(0.88, 1, u));
    this.folded = a ? (b ? 1 : 1 - sstep(0.88, 1, u)) : b ? sstep(0.88, 1, u) : 0;     // (no other gesture over folded arms)
  }
  // Body language over the pose (gestures.js): how he reacts to what has just
  // happened (a wicket, a boundary, a play-and-miss, an appeal), or, standing
  // about with nothing happening, what he does with his hands. idleOK: he may
  // gesture between balls. Returns the reaction's mood (or null) so the head
  // can do its part (dejected: down; celebrating: not on the ball).
  bodyLanguage(t, dt, idleOK, moving) {
    const h = this.h, md = moodAt(t);
    this.folded = this.folded || 0;
    // (what he was doing with his hands gives way to a reaction, and comes back after it, over a few tenths)
    this._idleK = clamp((this._idleK ?? 1) + (md ? -1 : 1) * dt / 0.4, 0, 1);
    if (idleOK && this._idleK > 0.001) {
      const T = t + this.idleOff * 1.7, slot = Math.floor(T / IDLE_SLOT), kind = idleGesture(this.seed, slot, this.keeper);
      const w = kind ? envelope(T - slot * IDLE_SLOT, IDLE_SLOT, 0.7, 0.7) * (1 - this.folded) * (1 - sstep(0, 0.4, this.ready || 0)) * this._idleK : 0;
      if (w > 0.001) poseArms(h, this.forward(_fwd), kind, w, T, this._gs);
    }
    this._moodW = 0; this._mood = null;
    if (!md) return null;
    let r = this._react;
    if (!r || r.n !== md.n) r = this._react = Object.assign(reactionFor(md.mood, this.seed, md.n, hyp(this.pos.x, this.pos.z - PITCH.battingStumpsZ)), { n: md.n });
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
  // Walk / jog / sprint for the current speed and stride phase (lean: extra
  // forward lean of the trunk). Falls back to the procedural cycle.
  locomote(t, lean = 0) {
    const h = this.h;
    if (!clipsReady()) { poseLocomotion(h, this.phase, this.speed, lean); return; }
    if (this.speed < 0.75) applyClip(h, 'idle', t + this.idleOff);     // the walk fades in over the idle
    applyLocomotion(h, this.phase, this.speed);
    // Counter the shoulder roll with the neck. Keep the legs and their
    // distance-driven contact phase intact through turns and acceleration.
    const run = sstep(1.4, 5.8, this.speed);
    const sway = Math.sin(this.phase) * run;
    h.addRot('spine', lean, 0, 0.035 * sway);
    h.addRot('chest', 0, -0.055 * sway, 0);
    h.addRot('neck', -0.55 * lean, 0.04 * sway, -0.035 * sway);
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
  smooth(dt, dur = 0.18, allow = true, jdt = dt) {
    const h = this.h;
    const raw = this._raw;
    const switched = this._key !== undefined && this.poseKey !== this._key;
    this._key = this.poseKey;
    if (!allow) this._from = null;
    else if (raw && dt > 0) {
      // (the largest turn of any joint: the least |cos| of the half angle, one acos for the lot)
      let c = 1;
      for (let i = 0, L = h.boneList; i < L.length; i++) { const d = Math.abs(L[i].quaternion.dot(raw.q[i])); if (d < c) c = d; }
      const jump = 2 * Math.acos(c);
      if (jump > Math.max(0.7, 25 * jdt) || (switched && jump > 0.02)) { this._from = copySnap((this._sameShown ? raw : this._shown) || raw, this._from || undefined); this._bt = 0; this._fd = this.slowNext || dur; this.slowNext = 0; }
    }
    this._raw = h.snapshot(this._raw || undefined);
    if (this._from) {
      this._bt += dt;
      const w = sstep(0, 1, this._bt / (this._fd || dur));       // (slowNext: a change of pose that takes its time, e.g. standing up out of a stance)
      // (A cross-fade between two grounded poses can put a foot under the
      // turf half-way, e.g. legs straightening before the hips rise: re-land it.)
      if (w >= 1) this._from = null; else { h.blendFrom(this._from, w); h.update(); settle(h); h.update(); }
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
    this._lk = { L: { on: false, x: 0, z: 0, ox: 0, oz: 0, st: -1, sx: 0, sz: 0 }, R: { on: false, x: 0, z: 0, ox: 0, oz: 0, st: -1, sx: 0, sz: 0 }, any: false };     // (lockFeet)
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
    let offX = 0, offZ = 0, lunging = false, gest = false, idleOK = false, locked = false, xfade = false, up = 0;
    h.reset();
    const act = s.action;
    const ta = act ? t - act.t0 : 0;
    const clips = clipsReady();
    this.poseKey = act ? act.type : s.state;
    if (!(this.keeper && (s.state === 'gather' || (s.state === 'chase' && s.under >= 0) || (act && (act.type === 'keep' || act.type === 'kmiss' || act.type === 'catch'))))) this.kCrouch = null;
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
      if (lu > -0.26 && lu < (lp.missed ? 0.3 : 0.16)) this.reachBoth(_e.set(lp.x, lp.y + (lp.missed ? -0.12 : 0), this.pos.z - 0.1), 1);
      else if (!lp.missed && lu >= 0.16) this.handsToChest();
    } else if (lp && lp.how === 'dive' && lu > -0.3 && lu < 0.8 && !(act && (act.type === 'break' || act.type === 'throw'))) {
      const k = clamp((lu + 0.3) / 1.0, 0, 1);
      const sideLocal = lp.side * Math.cos(this.heading) >= 0 ? 1 : -1;      // which way that is for the figure
      poseDive(h, k, sideLocal);
      const lunge = Math.max(0.3, lp.reach || 0.8) * sstep(0, 0.3, k);
      offX = lp.side * lunge; lunging = true;
      this.apply(offX, 0);
      h.update(); settle(h);                       // down on the turf, not through it
      this.lieDown(k);
      if (k < 0.5) this.reachBoth(_e.set(lp.x, Math.max(0.12, lp.y), this.pos.z - 0.1), 0.6);
      else if (!lp.missed) this.handsToChest();
    } else if (act && act.type === 'catch' && act.dive && ta < 1.1) {
      const k = ta / 0.95;
      poseDive(h, k, act.side);
      // Slide a little on landing, then brake with the forearm.
      const lunge = act.lunge * (0.88 * sstep(0, 0.32, k) + 0.12 * sstep(0.19, 0.52, k));
      offX = act.dir.x * lunge; offZ = act.dir.z * lunge; lunging = true;
      this.apply(offX, offZ);
      h.update(); settle(h);
      this.lieDown(k);
      if (act.target && k < 0.65) {
        h.update();
        h.worldPos('chest', _e).addScaledVector(this.forward(_fwd), 0.24);
        const tuck = act.success ? sstep(0.18, 0.52, k) : 0;
        this.reachBoth(_e.lerpVectors(act.target, _e, tuck), 0.8 * (1 - sstep(0.48, 0.65, k)));
      }
    } else if (act && act.type === 'pickup' && ta < act.dur + 0.05) {
      poseIdle(h, t, 1);
      posePickup(h, ta / act.dur);
      this.apply();
      this.plant(0.16, true);
      xfade = true;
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
      locked = true;
    } else if ((s.state === 'celebrate' && !(act && act.type === 'catch' && !act.dive && ta <= 0.45)) || (act && act.type === 'catch' && act.success && ta > 0.45)) {
      const k = sstep(0.3, 0.7, act ? ta : 1);
      if (clips) {
        // Both arms up and pumping, over whatever the legs are doing (so the
        // feet don't shuffle into the clip's stance). Hands on the ball first.
        this.poseKey = 'celebrate';
        if (this.speed > 0.3) this.locomote(t); else applyClip(h, 'idle', t + this.idleOff);
        applyClip(h, 'cheer', t + this.idleOff, k, MASK_ALL & ~MASK_LEGS);
        if (act && act.type === 'catch' && act.target && ta < 0.3 && !this.far) { this.apply(); this.reachBoth(act.target, 1); }
      } else {
        if (this.speed > 0.3) poseLocomotion(h, this.phase, this.speed);
        poseCelebrate(h, t, k);
      }
      this.apply();
    } else if (clips && act && act.type === 'catch' && !act.success && !act.dive && ta > 0.7 && ta < 3.2 && this.speed < 0.3) {
      // Put it down: head goes down.
      applyClip(h, 'idle', t + this.idleOff);
      applyClip(h, 'sad', ta - 0.7, sstep(0.7, 1.1, ta) * (1 - sstep(2.7, 3.2, ta)), MASK_ALL & ~MASK_LEGS);
      this.apply();
    } else if (act && act.type === 'catch' && ta < 0.6) {
      if (this.keeper) {
        // (the keeper's catch: up out of his crouch from as low as he was, as for a ball he gathers)
        poseIdle(h, t, 1);
        poseReady(h, (this.kCrouch ?? 0.4) * (1 - sstep(0.15, 0.6, ta)), true);
        this.apply();
        this.plant(0.24, true);
      } else {
        if (this.speed > 0.3) this.locomote(t); else this.idle(t);
        this.apply();
      }
      if (act.target && act.success && !act.dive) {
        // (taken: the hands round it where it met them, then in toward the chest with it)
        h.update();
        this.palmsAt(this.bent(this.inFront(_e2v.copy(act.target), PALM_AHEAD), sstep(0, 0.1, ta)));
        h.worldPos('chest', _e).addScaledVector(this.forward(_fwd), 0.3).add(_d.set(0, -0.08, 0));
        this.reachBoth(_e.lerpVectors(_e2v, _e, (0.36 * sstep(0, 0.105, ta) + 0.64 * sstep(0.05, 0.36, ta))), 1);
      } else if (act.target && !act.dive) this.reachBoth(this.palmsAt(this.inFront(_e2v.copy(act.target), PALM_AHEAD)), 1);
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
      xfade = true;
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
    } else if (this.keeper && (s.state === 'gather' || (s.state === 'chase' && s.under >= 0 && !act))) {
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
    } else if (clips && !this.keeper && !act && s.under >= 0 && s.under < UNDER_SHOW && this.speed <= 0.25) {
      // Under a catch he has judged, and still: weight even, knees soft, the upper back arched a little so
      // his eyes stay on it up in the sky; the hands come up together to where it will come down.
      this.poseKey = 'under';
      applyClip(h, 'idle', t + this.idleOff);
      const w = sstep(UNDER_SHOW, UNDER_HANDS, s.under);
      applyClip(h, 'set', t + this.idleOff, 0.28 * w, MASK_LEGS);
      if (ctx.ball) {
        up = clamp((Math.atan2(ctx.ball.y - 1.6, hyp(ctx.ball.x - this.pos.x, ctx.ball.z - this.pos.z)) - 0.55) / 0.6, 0, 1) * sstep(0, 0.4, s.under);
        h.addRot('spine', -0.06 * up, 0, 0); h.addRot('chest', -0.2 * up, 0, 0);
      }
      this.apply();
      if (w > 0.001) this.handsUnder(s, w, ctx.ball);
      locked = !this.far;
    } else if (this.speed > 0.25) {
      this.poseKey = 'move';
      this.locomote(t, this.keeper ? 0.05 : 0);
      // (a ceremony's walk -- out to the toss, past you at the result: a stroll, not a fielder's
      // business-like walk: tall, head up, the arms swinging freely)
      if ((s.ceremony || this.ceremonyWalk) && this.speed < 2.6) {
        const sw = 0.2 * Math.sin(this.phase) * sstep(0.3, 1.0, this.speed);
        h.addRot('shoulderL', sw, 0, 0); h.addRot('shoulderR', -sw, 0, 0);
        h.addRot('elbowL', -0.12, 0, 0); h.addRot('elbowR', -0.12, 0, 0);
        h.addRot('spine', -0.05, 0, 0); h.addRot('neck', -0.04, 0, 0);
      }
      this.apply();
      if (!act && !this.keeper && s.under >= 0 && s.under < UNDER_LATE) this.handsUnder(s, sstep(UNDER_LATE, 0.25, s.under), ctx.ball);      // (taking it on the move)
      gest = !act && !s.ceremony;
      // (setting off, pulling up, walking: the planted foot stays planted while the body goes over it; at a run
      // the stride already matches the ground covered)
      locked = this.speed < LOCK_RUN && !this.far;
    } else if (clips && !this.keeper) {
      // Standing at his mark; as the bowler runs in, down into a low, wide set.
      this.poseKey = 'stand';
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
      this.apply();
      gest = !act && !s.ceremony; idleOK = !act && !s.await && !s.ceremony;
    } else {
      this.poseKey = 'stand';
      poseIdle(h, t + this.phase * 3, 1);
      if (this.ready > 0.01) poseReady(h, this.ready, this.keeper);
      this.apply();
      this.plant(this.keeper ? 0.24 : 0.15, true);
      if (this.keeper) this.glovesFront(sstep(0.1, 0.8, this.ready));
      gest = !act && !s.ceremony; idleOK = !act && !s.await && !s.ceremony; this.folded = 0;
    }
    // Where the body is off its spot (a dive's or a stumping's lunge): it
    // gets there at a lunge's pace, never in one frame (the keeper's read of
    // the ball can change from a take to a dive, or its reach when the ball
    // arrives), and once the lunge is over what is left is walked off.
    this.walkOff(fdt, lunging, offX, offZ);
    // Reacting to what has happened, or idling between balls; eyes on the ball while it is live.
    const mood = gest ? this.bodyLanguage(t, dt, idleOK && !s.huddle, this.speed > 0.25) : null;
    // The wicket huddle (Fielding.celebrateWicket): high fives in the ring, arms up in the middle, a clap from the deep.
    this._hw = clamp((this._hw || 0) + (s.huddle && gest && this.speed < 0.8 ? 1 : -1) * dt / 0.35, 0, 1);
    if (s.huddle) this._hkind = s.huddle === 4 ? (this.seed % 2 ? 'head' : 'hips') : s.huddle === 2 ? 'clap' : s.huddle === 3 || this.seed % 3 === 0 ? 'arms' : 'highfive';
    if (this._hw > 0.001 && this._hkind) poseArms(h, this.forward(_fwd), this._hkind, this._hw, t + this.idleOff, this._gs);
    this.watch(ctx.ball, dt, mood);
    if (up > 0.001) h.addRot('head', -0.3 * up, 0, 0);          // (under a skier: the head back, past what a glance gives, to keep it in sight)
    this.smooth(dt, 0.18, true, fdt);  // (far ones too: a change of pose snapping in one frame shows even at 50 m)
    // (on the pose shown: a cross-fade into or out of the throw slides the feet as much as the throw does)
    // (and through the cross-fade into a take over the stumps or a pick-up: a change of stance is stepped, not slid)
    if (locked || this._lk.any || (xfade && this._from)) this.lockFeet(dt, locked || !!this._from);
    if (!this._keying) h.syncShadow();             // (a pose LOD keypose: guarded and shadowed as the pose shown, lodShow)
    this.posed(t);
  }
  // Planted feet held where they came down: the authored throw keeps its root still while the weight goes
  // through, so its planted feet slide (about 2 cm a frame), and the man may still be moving as he lets go.
  // A foot on the turf stays on the spot it landed on, the leg solved to it; lifted, it is handed back to
  // the clip in the air over a few frames. hold = false: no new plants, and a held foot steps back to the
  // pose's spot (then nothing more is done).
  lockFeet(dt, hold) {
    const h = this.h, K = this._lk;
    K.any = hold;
    h.update();
    const floor = h.ankleHeight * h.root.scale.y, fall = Math.exp(-dt / 0.06);
    for (const sd of SIDES) {
      const k = K[sd], an = nm('ankle', sd), a = h.worldPos(an, _lkA);
      let lift = 0;
      if (k.on && a.y > floor + 0.045) k.on = false;                                  // lifted: let go (back to the pose's in the air)
      else if (k.on && !hold) {                                                       // let go on the turf: a step to where the pose has it
        k.on = false;
        if (hyp(k.ox, k.oz) > 0.02) { k.st = 0; k.sx = k.ox; k.sz = k.oz; }
      } else if (!k.on && hold && a.y < floor + 0.03) { k.on = true; k.st = -1; k.x = a.x + k.ox; k.z = a.z + k.oz; }   // down where it is shown
      if (k.on) {
        k.ox = k.x - a.x; k.oz = k.z - a.z;
        const d = hyp(k.ox, k.oz);
        if (d > LOCK_MAX) { k.ox *= LOCK_MAX / d; k.oz *= LOCK_MAX / d; k.x = a.x + k.ox; k.z = a.z + k.oz; }   // (no further than a leg will go: beyond that it drags)
      } else if (k.st >= 0) {
        k.st += dt;
        const p = Math.min(1, k.st / LOCK_STEP), e = 1 - p * p * (3 - 2 * p);
        k.ox = k.sx * e; k.oz = k.sz * e;
        lift = 0.05 * Math.sin(Math.PI * p) * Math.min(1, hyp(k.sx, k.sz) / 0.1);
        if (p >= 1) k.st = -1;
      } else { k.ox *= fall; k.oz *= fall; }
      if (Math.abs(k.ox) + Math.abs(k.oz) < 0.002) continue;
      K.any = true;
      h.bones[an].getWorldQuaternion(_lkQ);
      // (the knee kept in the plane it bends in)
      h.worldPos(nm('hip', sd), _lkB);
      const knee = h.worldPos(nm('knee', sd), _lkP);
      _lkB.lerp(a, 0.5); _lkB.subVectors(knee, _lkB);
      if (_lkB.lengthSq() > 1e-4) knee.addScaledVector(_lkB.normalize(), 0.5); else knee.addScaledVector(this.forward(_lkB), 0.5);
      h.ikLeg(sd, _lkT.set(a.x + k.ox, a.y + lift, a.z + k.oz), knee);
      h.setWorldQuat(an, _lkQ);
    }
  }
  // Every frame, posed or not: where he is, his turn and stride, how far down into his set he is.
  move(dt, s, ctx) {
    this.pos.set(s.x, 0, s.z);
    this.speed = s.speed;
    this.turnToward(s.face, dt, 12);                 // (the logic turns him at a body's pace: Fielding f.yaw)
    this.gait(dt);
    // (set as the ball is bowled; over the stumps waiting for a throw, part way: gloves up, knees a little bent)
    // (each man gets down in his own time, a little before or after the next: the field never drops as one)
    this._dlv = ctx.delivering ? (this._dlv || 0) + dt : 0;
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
    if (ahead > 0) this.move(ahead, s, ctx);
    this.pos.set(s.x, 0, s.z); this.heading = this._hd;
    lctx.t = tk; lctx.ball = ctx.ball; lctx.delivering = ctx.delivering; lctx.cam = ctx.cam; lctx.others = ctx.others;
    this._keying = true;
    this.pose(Math.max(1e-4, tk - (this._poseT ?? t - dt)), s, lctx, dt);
    this._keying = false;
    this.phase = ph; this.ready = rd; this._dlv = dl;
    this.lodKey(tk, t);
  }
  // Where the body is off its spot (dt: this frame's).
  walkOff(dt, lunging, offX, offZ) {
    const O = this.off || (this.off = { x: 0, z: 0 }), r = this.h.root.position;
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
    r.x += O.x - offX; r.z += O.z - offZ;
  }
  // Calm enough for the pose LOD: nothing to do with the ball, no reaction, standing or on his way at a jog.
  calm(s, ctx) {
    return !s.action && !s.leap && !s.await && !s.huddle && !s.armsUp && !s.ceremony && CALM_STATES[s.state] === 1 && s.speed < ANIM_LOD.calmSpeed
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
    hipsY: [[-0.62, -0.04], [-0.5, 0.12], [-0.38, -0.03], [-0.14, -0.08], [0, -0.01], [0.16, -0.06], [0.32, -0.12], [0.55, -0.07], [0.9, -0.04]],
    hipsYaw: [[-0.62, 0], [-0.45, -0.95], [-0.24, -1.05], [-0.03, -0.27], [0, -0.25], [0.3, 0.35], [0.9, 0.05]],
    spine: [[-0.62, 0.1], [-0.38, -0.16], [-0.14, -0.04], [0, 0.22], [0.22, 0.8], [0.55, 0.45], [0.9, 0.14]],
    roll: [[-0.62, 0], [-0.3, 0.05], [-0.1, -0.12], [0, -0.3], [0.2, -0.1], [0.5, 0]],
    chest: [[-0.62, 0], [-0.45, -0.45], [-0.2, -0.4], [-0.1, -0.5], [0, 0.35], [0.3, 0.45], [0.9, 0.05]],
    hipL: [[-0.62, -0.3], [-0.5, -0.95], [-0.38, -1.15], [-0.2, -0.6], [0, -0.35], [0.25, 0.1], [0.6, 0.3], [0.9, 0]],
    kneeL: [[-0.62, 0.6], [-0.5, 1.25], [-0.38, 0.7], [-0.2, 0.06], [0.1, 0.1], [0.3, 0.35], [0.4, 0.85], [0.65, 0.9], [0.9, 0.3]],
    hipR: [[-0.62, 0.45], [-0.5, -0.45], [-0.38, 0.12], [-0.2, 0.5], [0, 0.7], [0.2, 0.1], [0.37, -0.55], [0.9, 0]],
    kneeR: [[-0.62, 0.9], [-0.5, 1.15], [-0.38, 0.35], [-0.2, 0.6], [0.1, 1.35], [0.3, 1.2], [0.37, 0.25], [0.9, 0.2]],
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
    feet: [['R', -0.38, -0.13, -0.04, 0.02, -1.4, 0.16], ['L', -0.14, 0.33, -0.1, 0.42, -0.15], ['R', 0.32, 0.64, 0.0, 0.34, 0.15, 0.2]],
    ft: 0.9, post: 0.32, gaitAt: 0.55, decel: 0.85,
  },
  spin: {
    hipsY: [[-0.62, -0.03], [-0.48, 0.07], [-0.36, -0.03], [-0.16, -0.06], [0, 0.0], [0.18, -0.05], [0.4, -0.08], [0.75, -0.03]],
    hipsYaw: [[-0.62, 0], [-0.45, -0.75], [-0.2, -0.85], [0, -0.15], [0.25, 0.5], [0.5, 0.75], [0.75, 0.4]],
    spine: [[-0.62, 0.08], [-0.36, -0.05], [-0.15, 0.0], [0, 0.14], [0.22, 0.5], [0.5, 0.35], [0.75, 0.1]],
    roll: [[-0.62, 0], [-0.3, 0.04], [-0.1, -0.1], [0, -0.22], [0.25, -0.05], [0.5, 0]],
    chest: [[-0.62, 0], [-0.45, -0.35], [-0.2, -0.3], [0, 0.25], [0.3, 0.45], [0.75, 0.15]],
    hipL: [[-0.62, -0.3], [-0.5, -0.75], [-0.36, -0.85], [-0.2, -0.45], [0, -0.3], [0.3, 0.1], [0.75, 0]],
    kneeL: [[-0.62, 0.5], [-0.5, 0.95], [-0.36, 0.5], [-0.2, 0.12], [0.1, 0.12], [0.35, 0.35], [0.45, 0.8], [0.75, 0.3]],
    hipR: [[-0.62, 0.35], [-0.5, -0.3], [-0.36, 0.1], [-0.2, 0.35], [0, 0.5], [0.18, 0.0], [0.38, -0.5], [0.75, 0]],
    kneeR: [[-0.62, 0.8], [-0.5, 0.9], [-0.36, 0.3], [-0.2, 0.45], [0.1, 1.05], [0.28, 1.05], [0.4, 0.2], [0.75, 0.1]],
    shL: [[-0.62, -0.55], [-0.45, -2.3], [-0.2, -2.65], [0, -1.0], [0.2, 0.2], [0.4, 0.4], [0.75, 0.1]],
    shLz: [[-0.62, -0.15], [-0.45, 0.1], [-0.2, 0.15], [0.05, 0.2], [0.3, 0.3], [0.75, 0.1]],
    elL: [[-0.62, -1.6], [-0.45, -0.4], [-0.15, -0.3], [0.05, -1.4], [0.3, -0.9], [0.75, -0.5]],
    shR: [[-0.62, -0.55], [-0.48, -0.9], [-0.38, -0.2], [-0.3, 0.5], [-0.2, 0.8], [0.08, 4.35], [0.18, 4.8], [0.35, 5.5], [0.75, 6.2]],
    shRz: [[-0.62, 0.15], [-0.48, 0.0], [0.08, -0.05], [0.35, 0.65], [0.75, 0.1]],
    elR: [[-0.62, -1.7], [-0.48, -1.9], [-0.38, -1.0], [-0.3, -0.2], [0.3, -0.35], [0.75, -0.4]],
    arm: { u0: -0.36, u1: 0.18, psi0: -2.6, v0: 0.7, v1: 2, wd: 40, psiR: 0.12 },
    feet: [['R', -0.36, -0.15, -0.03, 0.02, -1.05, 0.14], ['L', -0.16, 0.4, -0.08, 0.32, -0.25, 0.12], ['R', 0.4, 0.75, 0.05, 0.1, 0.3, 0.2]],
    ft: 0.75, post: 0.6, gaitAt: 0.5, decel: 1.2,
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
  hipsY: [[-0.62, -0.04], [-0.5, 0.07], [-0.38, -0.04], [-0.14, -0.07], [0, -0.01], [0.16, -0.05], [0.32, -0.1], [0.55, -0.06], [0.9, -0.04]],
  hipL: [[-0.62, -0.3], [-0.5, -0.8], [-0.38, -0.95], [-0.2, -0.55], [0, -0.35], [0.25, 0.1], [0.6, 0.3], [0.9, 0]],
  kneeL: [[-0.62, 0.6], [-0.5, 1.05], [-0.38, 0.6], [-0.2, 0.06], [0.1, 0.1], [0.3, 0.35], [0.4, 0.8], [0.65, 0.85], [0.9, 0.3]],
  shL: [[-0.62, -0.3], [-0.45, -2.35], [-0.2, -2.7], [0, -0.8], [0.15, 0.25], [0.32, 0.5], [0.6, 0.3], [0.9, 0.1]],
  spine: [[-0.62, 0.1], [-0.38, -0.1], [-0.14, -0.02], [0, 0.2], [0.22, 0.66], [0.55, 0.38], [0.9, 0.12]],
  roll: [[-0.62, 0], [-0.3, 0.04], [-0.1, -0.08], [0, -0.2], [0.2, -0.06], [0.5, 0]],
  post: 0.5, decel: 1.3,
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
const BALL_OFF = 0.06;                  // ball centre beyond the wrist joint (model units; see Actor.handPos)
const _gaze = new THREE.Vector3(0, 0.7, 0);
const _T = new THREE.Vector3(), _W = new THREE.Vector3(), _pl = new THREE.Vector3(), _q2 = new THREE.Quaternion();

export class BowlerActor extends Actor {
  constructor(scene, opts) {
    super(scene, { headgear: 'bare', ...opts });
    this.home = new THREE.Vector3(0.75, 0, -31);
    this.place(this.home.x, this.home.z, 0);
    this.run = null;
    this.snap = null;
    this.style = BOWL.pace;
    this.side = 1;
    this.state = 'idle';
    // (what the frame code sets later, declared now as it was -- unset -- so every bowler has one shape)
    this.next = undefined; this.hurry = undefined; this._fkLeg = undefined; this._fkA = undefined; this._ikA = undefined;
    this._footIdx = undefined; this._fkArm = undefined; this._wb = undefined; this.obstacles = undefined;
  }

  // Plan the run-up so the ball in the bowling hand passes through `releasePos`
  // `dur` s after it starts. kind: 'long' | 'medium' (seamers / quicks) |
  // 'short' (spinners). Nothing that can be seen is changed: the figure is
  // posed to take the measurements and put back as it was.
  planRunup(releasePos, kind = 'long') {
    const h = this.h;
    const keep = { snap: h.snapshot(), pos: this.pos.clone(), heading: this.heading, scale: h.root.scale.x, run: this.run, style: this.style, side: this.side,
      rp: h.root.position.clone(), rq: h.root.quaternion.clone() };
    const st = this.style = kind === 'leg' ? BOWL.leg : kind === 'short' ? BOWL.spin : kind === 'medium' ? BOWL.medium : BOWL.pace;
    const dur = { long: 2.7, medium: 2.3, short: 1.7, leg: 1.6 }[kind] || 2.7;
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
    const rootX = releasePos.x - S.x * scale;
    const rootZ = releasePos.z - (S.z * scale + reach * Math.sin(psiR));
    // Speed profile → position table.
    const N = 240, prof = [];
    // (the approach: still gathering speed all the way to the crease -- quick at first, easing as he nears
    // his top speed, which he reaches as he leaps into the bound -- not a jog held from half-way: the
    // power p keeps the distance covered, so the mark and the release are where they were)
    const T = dur - 0.62, pAcc = 2 * T / Math.min(1.3, dur * 0.5) - 1;
    const vAt = (u) => {                       // u = time relative to release
      if (u < -0.62) { const x = clamp((u + dur) / T, 0, 1); return vTop * (1 - (1 - x) ** pAcc) + 0.6; }
      if (u < 0) return mix(vTop, vTop * 0.53, sstep(-0.62, 0, u));
      return vTop * 0.53 * (1 - st.post * sstep(0, st.ft, u));
    };
    let z = 0;
    for (let i = 0; i <= N; i++) {
      const u = -dur + (i / N) * (dur + 1.2);
      prof.push({ u, z });
      z += vAt(u) * ((dur + 1.2) / N);
    }
    // dv/dt of the approach (m/s^2), for the lean that goes with it
    const aAt = (u) => (u < -0.62 ? vTop * pAcc * (1 - clamp((u + dur) / T, 0, 1)) ** (pAcc - 1) / T : 0);
    const run = this.run = { t0: 0, tr: dur, dur, prof, rootX, reach, lift: lift / (h.baseScale * scale), released: false, vAt, aAt, gait: false, style: st, scale: h.baseScale * scale,
      kind, rel: { x: releasePos.x, y: releasePos.y, z: releasePos.z } };
    const z0 = this.zAt(0);
    for (const p of prof) p.z += rootZ - z0;
    this.side = run.side = releasePos.x < 0 ? -1 : 1;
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

  // The next ball will be bowled from this run-up: he walks to the top of it
  // (his mark) and turns to face the batter. The session starts the run-up
  // once he is there (atMark()).
  setMark(releasePos, kind = 'long') {
    this.next = this.planRunup(releasePos, kind);
    this.home.set(this.next.rootX, 0, this.next.prof[0].z);
    if (this.state === 'idle') this.state = 'walkback';
  }
  atMark() {
    return this.state === 'idle' && hyp(this.home.x - this.pos.x, this.home.z - this.pos.z) < 0.4 && Math.abs(angDiff(this.heading, 0)) < 0.12;
  }

  // Start the run-up: the ball in the bowling hand passes through `releasePos`
  // at `t + duration`. He should be standing on his mark (setMark() / atMark());
  // if he is not (nobody waited for him) he is stood there.
  startRunup(t, releasePos, kind = 'long') {
    const h = this.h, n = this.next;
    const same = n && n.kind === kind && Math.abs(n.rel.x - releasePos.x) < 1e-6 && Math.abs(n.rel.y - releasePos.y) < 1e-6 && Math.abs(n.rel.z - releasePos.z) < 1e-6;
    const run = same ? n : this.planRunup(releasePos, kind);
    this.next = null;
    run.t0 = t; run.tr = t + run.dur; run.released = false; run.lag = 0; run.gait = false;
    this.run = run;
    this.style = run.style;
    this.side = run.side;
    h.root.scale.setScalar(run.scale);
    const onMark = hyp(run.rootX - this.pos.x, run.prof[0].z - this.pos.z) < 0.45;
    this.pos.set(run.rootX, 0, run.prof[0].z);
    this.home.set(run.rootX, 0, run.prof[0].z);
    this.heading = 0;
    this.state = 'runup';
    this.hurry = false;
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
    h.bones.hips.position.y = h.hipsRest.y + keys(B.hipsY, u) + (this.run ? this.run.lift * keys(LIFT, u) : 0);
    h.rot('hips', 0, keys(B.hipsYaw, u), 0);
    h.rot('spine', keys(B.spine, u), 0, keys(B.roll, u));
    h.rot('chest', 0, keys(B.chest, u), 0);
    h.rot('hipL', keys(B.hipL, u), 0, 0.05);
    h.rot('kneeL', keys(B.kneeL, u), 0, 0);
    h.rot('ankleL', keys([[-0.62, -0.2], [-0.38, 0.3], [-0.2, 0.45], [0.2, 0.4], [0.9, 0]], u), 0, 0);
    h.rot('hipR', keys(B.hipR, u), 0, -0.05);
    h.rot('kneeR', keys(B.kneeR, u), 0, 0);
    h.rot('ankleR', keys([[-0.62, -0.2], [-0.38, 0.0], [0.1, -0.6], [0.9, 0]], u), 0, 0);
    h.rot('shoulderL', keys(B.shL, u), 0, keys(B.shLz, u));
    h.rot('elbowL', keys(B.elL, u), 0, 0);
    // Bowling arm (FK outside the IK window).
    h.rot('shoulderR', keys(B.shR, u), 0, keys(B.shRz, u));
    h.rot('elbowR', keys(B.elR, u), 0, 0);
    if (B.wrist) h.rot('handR', keys(B.wrist, u), B.wristY ? keys(B.wristY, u) : 0, 0);
  }

  // How firmly some foot is planted at u (0 = none: between steps).
  plantWeight(u) {
    let m = 0;
    for (const [, land, lift, , , , bin] of this.style.feet) m = Math.max(m, sstep(land - (bin || 0.06), land, u) * (1 - sstep(lift, lift + 0.08, u)));
    return m;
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
      this.handPos(_c);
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
        this.poseKey = 'runup';
        this.pos.set(r.rootX, 0, this.zAt(u));
        this.speed = r.vAt(u);
        this.heading = 0;
        if (u < -0.56) {
          this.gait(dt);
          h.reset();
          // (Taller through the trunk than a sprinter: a bowler's approach is upright.)
          // (and leaning into his acceleration: well forward driving off his mark, coming up as he nears top speed)
          this.locomote(t, 0.08 * (1 - sstep(-1.2, -0.7, u)) - (clipsReady() ? 0.16 : 0) - ACC_LEAN * Math.min(8, r.aAt ? r.aAt(u) : 0));
          // each kind sets off his own way: the quick rocks back before he goes, the seamer a smaller rock, the spinners lean in and walk into it
          const s0 = t - r.t0;
          if (s0 < START_T) { const k = Math.sin(Math.PI * s0 / START_T); h.addRot('spine', (START_LEAN[r.kind] ?? 0) * k, 0, 0); h.addRot('neck', -0.6 * (START_LEAN[r.kind] ?? 0) * k, 0, 0); }
          if (st === BOWL.spin || st === BOWL.leg) {  // ball cupped in both hands at the chest
            h.rot('shoulderR', -0.55 + 0.12 * Math.sin(this.phase), 0, 0.12); h.rot('elbowR', -1.75, 0, 0);
            h.rot('shoulderL', -0.5 - 0.12 * Math.sin(this.phase), 0, -0.12); h.rot('elbowL', -1.65, 0, 0);
          } else {                                   // ball carried by the chest, the other arm pumping
            h.rot('elbowR', -1.6, 0, 0);
            h.rot('shoulderR', -0.5 + 0.3 * Math.sin(this.phase), 0, -0.15);
          }
          if (u > -0.68) {
            this.snap = h.snapshot(this.snap || undefined);
            this.poseDelivery(u);
            h.blendFrom(this.snap, sstep(-0.68, -0.56, u));
          }
          this.apply();
          if (r.wide) this.apply(this.wideOff(u), 0);
          if (u > -0.7) { this.liftFoot('L'); this.liftFoot('R'); }      // stride into the bound
        } else {
          this.poseDelivery(u);
          if (u >= st.gaitAt) {                      // the run-off strides take over
            if (!r.gait) { r.gait = true; this.phase = 0; }
            this.gait(dt);
            this.snap = h.snapshot(this.snap || undefined);
            h.reset();
            const v = this.speed;
            this.speed = Math.max(v, 1.2);
            this.locomote(t);
            this.speed = v;
            h.blendFrom(this.snap, sstep(st.gaitAt, st.ft, u));
          }
          this.apply(this.wideOff(u), 0);
          // Between planted steps (the swing-through after release, the run-off
          // hand-over) the FK legs set the height: land the lower foot on the turf.
          const free = 1 - this.plantWeight(u);
          if (free > 0.002) { h.update(); h.bones.hips.position.y += settle(h) * free; }
          this.plantSteps(u);
          this.liftFoot('L'); this.liftFoot('R');      // the landing / trailing / swinging leg
          this.bowlingArmIK(u);
        }
        // eyes on the target through the delivery, then on the ball he has let go
        lookSteady(h, u > 0.2 && live.ball ? live.ball : _gaze, u < 0.3 ? 0.9 : 0.75, dt, this._gs);
        this.smooth(dt, 0.18, u < -0.75 || u > 0.3);
        h.syncShadow();
        return released;
      }
      this.state = 'runoff';
      this.speed = r.vAt(st.ft);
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
    let stepTurn = false;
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
      const e = angDiff(this.heading, 0);
      this.turnToward(0, dt, 2.8);
      if (dist > 0.02 && dist < 0.6) { const k = Math.min(1, 2.5 * dt); this.pos.x += dx * k; this.pos.z += dz * k; }
      stepTurn = Math.abs(e) > 0.1;
      if (stepTurn) { const v = this.speed; this.speed = 0.8; this.gait(dt); this.speed = v; }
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
      const ph = this.phase, v = this.speed;
      if (tk > t) { if (stepTurn) this.speed = 0.8; this.gait(tk - t); this.speed = v; }
      this.walkPose(Math.max(1e-4, tk - (this._poseT ?? t - dt)), tk, stepTurn);
      this.phase = ph;
      this.lodKey(tk, t);
      return false;
    }
    this.walkPose(this._lod.was ? Math.max(1e-4, t - (this._poseT ?? t - dt)) : dt, t, stepTurn);
    return false;
  }
  // The pose walking back / standing at his mark (for time t; dt: since the last pose was made).
  walkPose(dt, t, stepTurn) {
    const h = this.h;
    h.reset();
    if (this.state === 'runoff' || this.state === 'walkback') this.locomote(t);
    else if (stepTurn) { const v = this.speed; this.speed = 0.8; this.locomote(t); this.speed = v; }
    else this.idle(t);
    this.poseKey = this.state === 'idle' ? 'idle' : 'move';
    this.apply();
    if (this.state === 'idle' && !clipsReady()) {
      this.footWorld(_a, 0.13, 0.03); this.footWorld(_b, -0.13, 0);
      plantFeet(h, _a, _b, this.forward(_c).multiplyScalar(0.6));
    }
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
// The first steps of the run-up (s, and the lean of the trunk at their middle: back = negative).
const START_T = 0.6, START_LEAN = { long: -0.16, medium: -0.08, short: 0.08, leg: 0.12 };
const ACC_LEAN = 0.022;      // rad of forward lean per m/s^2 the run-up is gaining speed
const _fl = new THREE.Vector3();
const LEG_J = { L: ['hipL', 'kneeL', 'ankleL'], R: ['hipR', 'kneeR', 'ankleR'] };
const ARM_J = ['shoulderR', 'elbowR', 'handR'];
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
const _mi = new THREE.Matrix4(), _zAxis = new THREE.Vector3(0, 0, 1);
// How much of a full (baseball-style) body turn each cricket shot uses.
const SWING_AMP = { pull: 0.85, hook: 0.85, slog: 0.9, cut: 0.5, drive: 0.5, flick: 0.45, defend: 0.12, leave: 0 };
const _sw = {};
const ARM_STRETCH = 1;
const ARM_BONES = ['elbowL', 'handL', 'elbowR', 'handR'];       // (the bones an arm's stretch moves)                 // (the arms are adult length in the asset now)
const PALM = 0.075;                 // wrist to the middle of the palm (where a handle sits)
const HAND_GAP = 0.105;
// The batting stance (a crouch with the head out over the toes, cf. the classic side-on stance).
const ELBOW_FWD = 0.2;               // elbows out in front of the shoulders, over the hands
// (feet about shoulder width, knees softly flexed over the toes, the front toe opened a little down
// the pitch: a deep, wide crouch splayed the pads like wings from behind -- review 5 #10)
const STANCE_LEAN = 0.38, STANCE_KNEES = 0.04, STANCE_DROP = 0.18, FRONT_OPEN = 0.42;
// (the AI's stance: knees a little more flexed than your figure's, and up on the balls of both feet --
// the heels a touch off the turf -- until the shot takes over)
const AI_KNEES = 0.11, AI_TOES = 0.12;
const FOOT_FRONT = 0.2, FOOT_BACK = 0.26;      // your feet: front foot ahead of your head, back foot behind it             // bottom hand to top hand, up the handle
const GRIP_ROLL = 0.8;              // how far a hand may roll round the handle from the textbook grip (rad)
const POLE_RATE = 10;              // rad/s: your figure's elbow bend direction turns at most this fast (steadyPole)
const TWIST_RATE = 24, ROLL_RATE = 8;   // rad/s: the forearm's share of the hand's turn, and the hand's roll round the handle, change at most this fast
const MAX_STRIDE = 1.0;             // feet apart at most in a lunge (m)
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
    // The model's arms are short for holding a bat out in front: lengthen them a little.
    for (const b of ARM_BONES) this.h.bones[b].position.multiplyScalar(ARM_STRETCH);
    this.armRest = Object.fromEntries(ARM_BONES.map((b) => [b, this.h.bones[b].position.clone()]));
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
    this.carryBat = false;
    // (what the frame code sets later, declared now as it was -- unset -- so that every batter figure, yours
    // and the others, has one shape and the code they share sees few)
    this._pSnap = undefined; this._legN = undefined; this._legM = undefined; this._legP = undefined; this._lk = undefined;
    this._kd = undefined; this._ft = undefined; this._mPlan = undefined; this._mType = undefined; this._mT0 = undefined;
    this._mUse = undefined; this._tk = undefined; this._mw = undefined; this._elbowUp = undefined;
    this.handX = undefined; this.step = undefined; this._sweepT = undefined; this._poleL = undefined; this._poleR = undefined;
    this._roll = undefined; this._tw = undefined; this.gripErr = 0; this._eb = undefined; this._stretched = undefined; this._rs = undefined;
    // (gripErr, written each frame and read by nothing, starts at 0 so that it is held as a number in place)
    // (and what your figure's body (playerBody.js) gives it)
    this.leanMax = undefined; this.reachLimit = undefined; this.trunkUp = undefined; this._gframe = undefined; this._gdt = undefined;
  }
  set visible(v) { if (v && !this._vis) this.cut(); this._vis = v; if (this.h) this.h.visible = v; if (this.bat) this.bat.visible = v; }
  cut() { super.cut(); this._batFrom = null; this._batKey = undefined; this._batShown = null; this._grip = null; this._armFrom = null; this._armKey = undefined; this._armShown = null; }
  // (the bat too: it swings round from where it was to where it is carried)
  handover() {
    super.handover();
    this.restArms();
    this._batFrom = { p: this.bat.position.clone(), q: this.bat.quaternion.clone(), t: 0 };
    this._batKey = undefined; this.noteBat();
    this._armFrom = null; this._armKey = undefined;
  }
  // Call after the bat has been placed for the frame (and before the hand
  // grips it). Whenever the way the bat is held changes (carried on the move,
  // leaning on it, held standing) it swings over from where it was last
  // shown instead of jumping there; so does it after a handover().
  batSmooth(dt, dur = 0.28) {
    const key = this.poseKey;
    if (this._batKey !== undefined && key !== this._batKey && this._batShown) this._batFrom = { p: this._batShown.p.clone(), q: this._batShown.q.clone(), t: 0 };
    this._batKey = key;
    const B = this._batFrom;
    if (B) {
      B.t += dt;
      const w = sstep(0, 1, B.t / (B.dur || dur));
      if (w >= 1) this._batFrom = null;
      else {
        this.bat.position.lerpVectors(B.p, this.bat.position, w);
        _q.copy(this.bat.quaternion); this.bat.quaternion.copy(B.q).slerp(_q, w);
      }
    }
    this.noteBat();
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
  }
  // The bat as shown this frame (where the next change of hold starts from).
  noteBat() {
    const S = this._batShown || (this._batShown = { p: new THREE.Vector3(), q: new THREE.Quaternion() });
    S.p.copy(this.bat.position); S.q.copy(this.bat.quaternion);
  }
  get visible() { return this._vis; }

  // Batting: pose the body around a bat pose.
  // opts: { t, plan (AIBatter plan or null), adv (m down the pitch), ball }
  // The AI's shots are played with a real batter's body (motion capture,
  // src/render/shots.js) where there is one for the shot: its footwork, knees,
  // hips, trunk and head, time-warped onto the plan and fitted to the plan's
  // feet. The cover drive uses the capture for the trunk only and handles
  // its own recovery step. Your controller-driven figure stays procedural.
  updateBatting(dt, batPos, batQuat, opts) {
    const p = opts.plan;
    this.poseKey = 'bat';
    const use = !opts.head && p && p.feet && p.shot && !(p.adv > 0) && !(opts.adv > 0.001) ? this.mocapFor(p) : null;
    const cover = use?.name === 'cover_drive';
    const w = cover ? sstep(p.t0, p.t0 + 0.15, opts.t) : use ? this.mocapWeight(opts.t, p) : 0;
    if (w > 0) {
      this._gframe = opts.t; this._gdt = dt;
    }
    // Keep a low full ball on the blade. Raising the grip along the
    // shaft leaves the face plane and both edges on their physics lines.
    if (w > 0 && !cover && p.Hc && p.foot === 'front') {
      const d = opts.t - p.Tc, lift = 0.01 - (p.Hc.y + BAT_GEO.toeY);
      if (lift > 0 && d > -0.135 && d < 0.12) {
        const amount = sstep(-0.135, -0.02, d) * (1 - sstep(0.02, 0.12, d));
        batPos = this.bat.position.copy(batPos).addScaledVector(_by.copy(_up).applyQuaternion(batQuat), lift * amount);
      }
    }
    if (w > 0 && p.shot.type === 'cut') {
      // Fold a cut across the chest after the ball has passed.
      const d = opts.t - p.Tc;
      const fold = sstep(0.03, 0.26, d) * (1 - sstep(0.55, 1.07, d));
      this.bat.position.copy(batPos);
      this.bat.position.z += fold * (use.name === 'late_cut' ? 0.31 : 0.18);
      this.bat.position.y -= 0.09 * fold;
      batPos = this.bat.position;
    }
    if (cover && w > 0) {
      this.bat.position.copy(batPos);
      this.bat.quaternion.copy(batQuat);
      coverDriveBat(this.bat, p, opts.t, BAT_GEO);
      batPos = this.bat.position;
      batQuat = this.bat.quaternion;
    }
    // Recover to guard rather than blending back to an extended lunge.
    if (w < 1) this.batProcedural(dt, batPos, batQuat, opts, use && opts.t > p.Tc + 0.5);
    if (w <= 0) { this.steadyLegs(dt); return; }
    const h = this.h;
    let snap = null;
    if (w < 1) {
      // The procedural pose, re-expressed about the root the capture uses.
      snap = this._pSnap = h.snapshot(this._pSnap);
      const sc = h.root.scale.x, dx = this.pos.x - STANCE_MID[0], dz = this.pos.z - STANCE_MID[1];
      snap.hipsP.x += -dz / sc; snap.hipsP.z += dx / sc;
      legsNow(h, this._legN || (this._legN = {}));
    }
    if (cover) coverDriveBody(this, opts, use.shot, STANCE, STANCE_MID);
    else this.mocapBody(batPos, batQuat, opts, use);
    if (snap) {
      legsNow(h, this._legM || (this._legM = {}));
      h.blendFrom(snap, w);
      // (the legs on the blended ankles, knees turned from the one way to the other: never wrung round)
      const P = this._legP || (this._legP = {});
      legsBlend(h, this._legN, this._legM, w, P);
      h.update(); h.clearFoot('L', P.L); h.clearFoot('R', P.R);          // (the blend of two grounded poses can dip a toe)
      if (!cover) this.gripBat(batPos, batQuat, this._elbowUp, _gripAxis.set(1, 0, 0).applyQuaternion(batQuat));
    }
    if (cover) finishCoverDrive(this, opts);
    else {
      const d = opts.t - p.Tc;
      const gaze = opts.ball ? _c.copy(opts.ball) : _c.set(0.4, 1.9, -18.8);
      if (p.C) gaze.lerp(p.C, sstep(-0.08, 0, d) * (1 - sstep(0.045, 0.23, d)));
      h.lookAt(gaze, 1, 1.7);
    }
    this._gframe = this._gdt = undefined;
    this.steadyLegs(dt);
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

  // The capture for this plan (cached per plan), or null.
  mocapFor(p) {
    if (this._mPlan === p && this._mType === p.shot.type && this._mT0 === p.t0) return this._mUse;
    this._mPlan = p; this._mType = p.shot.type; this._mT0 = p.t0;
    const stride = hyp(p.feet.L[0] - STANCE.footL[0], p.feet.L[1] - STANCE.footL[1]);
    this._mUse = shotFor(p.shot.type, { stride, loft: p.shot.loft, ang: p.shot.ang, yb: p.info && p.info.yb });
    return this._mUse;
  }

  // How much of the body the capture has: none in the stance, all from just
  // after the release, none again once the finish has been held.
  mocapWeight(t, p) {
    const Tc = p.Tc ?? p.tCommit + 0.3, tRel = Tc + (p.Tf || 0.2) + 0.55;
    return sstep(p.t0 - 0.02, p.t0 + 0.2, t) * (1 - sstep(tRel, tRel + 0.8, t));
  }

  // Capture time for game time t: stance at the release, the top of the
  // backlift at the top of the bat's backswing, contact at contact, the finish
  // at the end of the bat's follow-through (with a stroke-specific transfer).
  shotTime(t, p, use) {
    const s = use.shot, ev = s.events;
    const Tc = p.Tc ?? p.tCommit + 0.3, Tf = p.Tf || 0.2;
    const tTop = clamp(p.tSwingStart ?? Tc - 0.2, p.t0 + 0.12, Tc - 0.08);
    const phase = t <= tTop ? (t - p.t0) / Math.max(0.01, tTop - p.t0)
      : t < Tc ? 1 + (t - tTop) / (Tc - tTop) : 2 + (t - Tc) / Tf;
    return captureTime(bodyPhase(use.name, phase), ev);
  }

  // Use the captured turn and knee directions with the planned footprints.
  mocapBody(batPos, batQuat, opts, use) {
    const h = this.h, t = opts.t, p = opts.plan, s = use.shot, sc = h.root.scale.x;
    const Tc = p.Tc ?? p.tCommit + 0.3;
    const u = this.shotTime(t, p, use);
    this.mode = 'bat';
    this.bat.position.copy(batPos);
    this.bat.quaternion.copy(batQuat);
    this.heading = Math.PI / 2;
    this.pos.set(STANCE_MID[0], 0, STANCE_MID[1]);
    h.reset();
    this.apply();
    poseShot(h, s, u);
    // (the capture's trunk at most so fast: time-warped onto a quick plan, a capture's hips can spin a quarter turn in a frame)
    const tk = this._tk || (this._tk = { t: -1, q: [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()] }), dtk = t - tk.t;
    ['hips', 'spine', 'chest'].forEach((b, i) => {
      const q = h.bones[b].quaternion;
      if (dtk > 0 && dtk < 0.1) { const a = tk.q[i].angleTo(q), m = 12 * dtk; if (a > m) q.copy(tk.q[i].slerp(q, m / a)); }
      tk.q[i].copy(q);
    });
    tk.t = t;
    // A push keeps the defensive stroke compact after the ball has gone.
    if (p.shot.push) h.bones.chest.quaternion.slerp(_q.identity(), 0.24 * sstep(Tc, Tc + 0.32, t));
    h.update();
    // Raw pose in world space, before fitting the legs.
    const M = this._mw || (this._mw = { L: new THREE.Vector3(), R: new THREE.Vector3(), kL: new THREE.Vector3(), kR: new THREE.Vector3(), qL: new THREE.Quaternion(), qR: new THREE.Quaternion(), H: new THREE.Vector3(), FL: new THREE.Vector3(), FR: new THREE.Vector3() });
    h.worldPos('ankleL', M.L); h.worldPos('ankleR', M.R); h.worldPos('hips', M.H);
    h.worldPos('kneeL', M.kL); h.worldPos('kneeR', M.kR);
    h.bones.ankleL.getWorldQuaternion(M.qL); h.bones.ankleR.getWorldQuaternion(M.qR);
    // Keep the bend direction, independent of the raw position of the knee.
    for (const sd of SIDES) {
      const k = M[nm('k', sd)], hip = h.worldPos(nm('hip', sd), _a);
      _b.addVectors(hip, M[sd]).multiplyScalar(0.5);
      k.sub(_b);
      // (a leg the capture has straight has no bend direction of its own: out over its toes)
      _d.set(0, 0, 1).applyQuaternion(M[nm('q', sd)]); _d.y = 0;
      if (_d.lengthSq() > 1e-6) k.addScaledVector(_d.normalize(), 0.08);
    }
    // Fit a continuous step to each planned footprint. The plant is
    // independent of the length and jitter of the step in the video.
    const front = p.foot === 'front', cross = p.shot.type === 'pull' || p.shot.type === 'cut';
    const land = Tc - (cross ? 0.085 : 0.055);
    const begin = Math.min(land - 0.13, Math.max(p.t0 + 0.07, land - (front ? 0.29 : 0.23)));
    const ankleY = h.ankleHeight * sc;
    const release = sstep(Tc + 0.62, Tc + 1.12, t);
    for (const sd of SIDES) {
      const primary = (sd === 'L') === front;
      const start = sd === 'L' ? STANCE.footL : STANCE.footR, end = p.feet[sd];
      const stride = hyp(end[0] - start[0], end[1] - start[1]);
      const step = (primary ? sstep(begin, land, t)
        : front ? sstep(p.t0, begin + 0.04, t) : sstep(begin + 0.08, Tc - 0.008, t))
        * (1 - (primary ? release : sstep(Tc + 1.02, Tc + 1.4, t)));
      const lift = (primary ? 0.085 : 0.055) * Math.min(1, stride / 0.27) * Math.sin(Math.PI * step);
      // Keep the weight-bearing boot level and let the other heel roll.
      const roll = primary ? 0 : (front ? 0.57 : 0.23) * sstep(land - 0.12, Tc + 0.15, t) * (1 - release);
      const q = M[nm('q', sd)];
      const yaw = (sd === 'L' ? 1.99 : 1.53) + step * (sd === 'L' ? 0.53 : 0.22);
      q.setFromAxisAngle(_up, yaw).multiply(_ql.setFromAxisAngle(_x.set(1, 0, 0), roll));
      const heel = h.toeLength * sc * Math.sin(roll) + ankleY * (Math.cos(roll) - 1);
      const pivot = h.toeLength * sc * (1 - Math.cos(roll)) + ankleY * Math.sin(roll);
      M[nm('F', sd)].set(mix(start[0], end[0], step) + pivot * Math.sin(yaw), ankleY + lift + heel,
        mix(start[1], end[1], step) + pivot * Math.cos(yaw));
    }
    // Project weight down the planned stance. The captured ankles can
    // cross in a hook, making their inferred line reverse in one frame.
    const load = sstep(begin - 0.025, Tc + 0.025, t) * (1 - release);
    const through = sstep(Tc, Tc + 0.32, t);
    const weight = mix(0.5, p.weight ?? 0.5, load) + (cross ? 0.1 : 0.025) * through;
    const Hg = _hp.lerpVectors(M.FR, M.FL, weight);
    Hg.x -= 0.055;
    Hg.z -= 0.035;
    Hg.y = mix(0.84 * sc, clamp(M.H.y, 0.71 * sc, 0.92 * sc), 0.35)
      - (p.drop ?? 0.1) * sc * load * (0.58 - 0.28 * through);
    // Legs too short for the plan's (longer) stride: sit lower.
    const legLen = (h.bones.kneeL.position.length() + h.bones.ankleL.position.length()) * sc;
    for (let pass = 0; pass < 2; pass++) {
      const shiftX = Hg.x - M.H.x, shiftY = Hg.y - M.H.y, shiftZ = Hg.z - M.H.z;
      let drop = 0;
      for (const sd of SIDES) {
        const hj = h.worldPos(nm('hip', sd), _a).add(_b.set(shiftX, shiftY, shiftZ)), F = M[nm('F', sd)];
        const d = hj.distanceTo(F), over = d - legLen * 0.992;
        if (over > 0) drop = Math.max(drop, over * d / Math.max(0.3, hj.y - F.y));
      }
      if (drop <= 0) break;
      Hg.y -= drop;
    }
    Hg.y = Math.max(Hg.y, M.H.y - 0.15);           // never much lower than the capture (no collapsing)
    // Move the pelvis (and the knee poles with it).
    for (const sd of SIDES) {
      const pole = M[nm('k', sd)], ankle = M[nm('F', sd)];
      _f.set(0, 0, 1).applyQuaternion(M[nm('q', sd)]).setY(0).normalize();
      pole.setY(0).normalize().lerp(_f, 0.72).setLength(0.6).add(ankle);
      pole.y += 0.42 * sc;
    }
    h.bones.hips.position.copy(h.bones.hips.parent.worldToLocal(_e.copy(Hg)));
    h.update();
    for (const sd of SIDES) {
      h.ikLeg(sd, M[nm('F', sd)], M[nm('k', sd)]);
      h.setWorldQuat(nm('ankle', sd), M[nm('q', sd)]);
    }
    // A deep stride (the pelvis sat lower to reach the plan's feet) can put the
    // front knee into the turf: up by that much, the feet staying where they are.
    h.update();
    const kneeLow = h.lowest(h._kneeIdx || (h._kneeIdx = [h.boneList.indexOf(h.bones.kneeL), h.boneList.indexOf(h.bones.kneeR)]));
    if (kneeLow < 0) {
      Hg.y -= kneeLow;
      h.bones.hips.position.copy(h.bones.hips.parent.worldToLocal(_e.copy(Hg)));
      h.update();
      for (const sd of SIDES) { h.ikLeg(sd, M[nm('F', sd)], M[nm('k', sd)]); h.setWorldQuat(nm('ankle', sd), M[nm('q', sd)]); }
    }
    // (the capture's toes pointed down / rolled: up onto them, not into the turf)
    h.update(); h.clearFoot('L'); h.clearFoot('R');
    this.legsClearOfBat(batPos, batQuat);
    this.footL.set(M.FL.x, 0, M.FL.z); this.footR.set(M.FR.x, 0, M.FR.z);
    // Turn the shoulders toward the hands where the capture's are turned away.
    h.update();
    const ch = h.worldPos('chest', _ch);
    h.bones.chest.getWorldQuaternion(_ql);
    _f.set(0, 0, 1).applyQuaternion(_ql);
    const want = Math.atan2(batPos.x - ch.x, batPos.z - ch.z), have = Math.atan2(_f.x, _f.z);
    const targetYaw = clamp(angDiff(have, want), -1.2, 1.2) * 0.45;
    const dyaw = tk.yaw = dtk > 0 && dtk < 0.1 && tk.yaw != null
      ? tk.yaw + clamp(targetYaw - tk.yaw, -5 * dtk, 5 * dtk) : targetYaw;
    for (const [b, f] of TRUNK_SHARE) {
      h.bones[b].getWorldQuaternion(_ql);
      h.setWorldQuat(b, _ql.premultiply(_q.setFromAxisAngle(_up, dyaw * f)));
    }
    // The capture leans well out to the off side through the finish (seen
    // front-on, a batter falling over): keep the head within a little of the
    // feet across the pitch.
    h.update();
    const hd = h.worldPos('head', _v1), off = hd.x - Math.max(M.FL.x, M.FR.x) - 0.1;
    if (off > 0) {
      const T = hd.distanceTo(h.worldPos('spine', _v2));
      h.bones.spine.getWorldQuaternion(_ql);
      h.setWorldQuat('spine', _ql.premultiply(_q.setFromAxisAngle(_zAxis, Math.asin(clamp(off / T, 0, 0.6)))));
    }
    // Hands still out of reach: lean the trunk toward the bat.
    h.update();
    const top = _top.copy(batPos).addScaledVector(_e.set(0, 1, 0).applyQuaternion(batQuat), 0.105);
    const over = Math.max(h.worldPos('shoulderR', _a).distanceTo(batPos), h.worldPos('shoulderL', _b).distanceTo(top)) - (this.armLen * sc / this.armScale0 + PALM * 0.8) * 0.985;
    if (over > 0) {
      const hp = h.worldPos('spine', _v1), chp = h.worldPos('chest', _v2);
      _x.subVectors(chp, hp).normalize();
      _y.subVectors(batPos, hp).normalize();
      _z.copy(_x).lerp(_y, clamp(over / 0.45, 0, 0.6)).normalize();
      h.bones.spine.getWorldQuaternion(_ql);
      h.setWorldQuat('spine', _ql.premultiply(_q.setFromUnitVectors(_x, _z)));
    }
    // Front elbow up and leading through a straight-bat front-foot shot.
    const kf = sstep(Tc - 0.03, Tc + (p.Tf || 0.2), t);
    this._elbowUp = leadElbow(use.name) * sstep(begin, land, t) * (1 - 0.6 * kf);
    this.gripBat(batPos, batQuat, this._elbowUp, _gripAxis.set(1, 0, 0).applyQuaternion(batQuat));
    // Where the batter is (for the runner taking over after the shot): under the pelvis.
    h.worldPos('hips', _a);
    this.pos.set(_a.x, 0, _a.z);
  }

  batProcedural(dt, batPos, batQuat, opts, recovering = false) {
    const h = this.h, t = opts.t;
    this.mode = 'bat';
    this.bat.position.copy(batPos);
    this.bat.quaternion.copy(batQuat);
    const fl = _a.set(STANCE.footL[0], 0, STANCE.footL[1]);
    const fr = _b.set(STANCE.footR[0], 0, STANCE.footR[1]);
    const ai = !opts.head;
    let hipsDrop = ai ? AI_KNEES : STANCE_KNEES, lean = STANCE_LEAN, weight = 0.5, heel = 0, elbowUp = 0, swing = null, open = FRONT_OPEN, leaveSway = 0, toes = ai ? AI_TOES : 0, trigLift = 0;
    const p = recovering ? null : opts.plan;
    const adv = opts.adv || 0;
    if (p && t >= p.t0) {
      const type = p.shot.type;
      const trig = sstep(p.t0 + 0.04, p.t0 + 0.2, t);
      fr.x += 0.06 * trig; fr.z += 0.04 * trig;       // trigger movement: back and across
      // (...the front foot pressed a little forward with it, the weight a touch back, then off the toes once he moves)
      if (ai) {
        const press = trig * (1 - sstep(p.tCommit, p.tCommit + 0.15, t));
        fl.z -= 0.035 * press; trigLift = 0.03 * Math.sin(Math.PI * trig);
        weight -= 0.04 * press;
        toes *= 1 - sstep(p.tCommit, p.tCommit + 0.12, t);
      }
      if (p.feet && type !== 'leave') {
        const Tc = p.Tc ?? p.tCommit + 0.3;
        const tLand = Math.max(p.tCommit + 0.12, Tc - 0.06);
        const front = p.foot === 'front';
        // The leading foot goes first; the other one follows.
        const k1 = sstep(p.tCommit, front ? tLand : mix(p.tCommit, tLand, 0.62), t);
        const k2 = sstep(mix(p.tCommit, tLand, front ? 0.55 : 0.3), tLand + (front ? 0.12 : 0), t);
        const kL = front ? k1 : k2, kR = front ? k2 : k1;
        const dL = hyp(p.feet.L[0] - fl.x, p.feet.L[1] - fl.z), dR = hyp(p.feet.R[0] - fr.x, p.feet.R[1] - fr.z);
        fl.x = mix(fl.x, p.feet.L[0], kL); fl.z = mix(fl.z, p.feet.L[1], kL);
        fr.x = mix(fr.x, p.feet.R[0], kR); fr.z = mix(fr.z, p.feet.R[1], kR);
        fl.y = 0.085 * Math.sin(Math.PI * kL) * Math.min(1, dL / 0.3);       // feet are picked up, not slid
        fr.y = 0.07 * Math.sin(Math.PI * kR) * Math.min(1, dR / 0.3);
        const kw = sstep(p.tCommit + 0.04, Tc, t);
        const kf = sstep(Tc - 0.03, Tc + (p.Tf || 0.2), t);                  // through the ball
        const big = p.th && p.th[1] > 1 ? 1 : 0;
        weight = mix(0.5, p.weight ?? 0.5, kw) + (front ? 0.07 : 0.06) * kf * big;
        hipsDrop = mix(hipsDrop, p.drop ?? 0.08, kw) - 0.05 * kf * big;
        lean = mix(lean, front ? 0.66 : type === 'cut' ? 0.4 : 0.22, kw) - (front ? 0.26 : 0.02) * kf * big;   // head over the front knee on the drive
        if (front) { heel = kf * big; elbowUp = sstep(p.tCommit, Tc - 0.05, t) * (1 - 0.6 * kf); open += 0.3 * kL; }
        // How a real hitter's body turns through a swing (measured from motion
        // capture): the hips coil, then lead the shoulders round; the back heel
        // comes up and the foot turns on its toe. Scaled to the shot.
        const amp = SWING_AMP[type] ?? 0.4;
        if (amp > 0) {
          swingAt(t - Tc, _sw);
          const fade = 1 - sstep(Tc + (p.Tf || 0.2) + 0.5, Tc + (p.Tf || 0.2) + 1.3, t);
          swing = { hips: _sw.pelvisYaw * amp * fade, chest: _sw.chestYaw * amp * fade, pivot: _sw.pivot * amp * fade };
          heel = Math.max(heel, clamp(_sw.heel * 2 * amp, 0, 1) * fade);
        }
        // Relax once the shot is played.
        const tRest = Tc + (p.Tf || 0.2) + 0.5;
        if (t > tRest) {
          const kr = sstep(tRest, tRest + 0.8, t);
          hipsDrop = mix(hipsDrop, 0.05, kr); lean = mix(lean, 0.16, kr); heel *= 1 - kr;
          weight = mix(weight, 0.5, kr);
        }
      } else if (p.shot.duck && p.leaveKind !== 'sway') {
        const k = sstep(p.tCommit, p.tCommit + 0.2, t) * (1 - sstep(p.tPass + 0.2, p.tPass + 0.85, t));
        hipsDrop += 0.4 * k; lean += 0.55 * k;
      } else if (type === 'leave') {
        // A leave (p.leaveKind, people.js): the front pad across the line and the
        // bat up out of it, the weight going back, the back foot shuffling across;
        // a short one ('sway') is swayed out of the way, head and shoulders back
        // and away from its line; a late one ('late') is half played at first --
        // the front foot going toward it -- then the bat pulled up out of the way.
        // The head goes with the ball through to the keeper (lookAt, below).
        const kind = p.leaveKind, k = sstep(p.tCommit, p.tCommit + 0.25, t) * (1 - sstep(p.tPass + 0.4, p.tPass + 0.87, t));
        const k2 = sstep(p.tCommit + 0.08, p.tCommit + 0.34, t) * (1 - sstep(p.tPass + 0.83, p.tPass + 1.23, t)), u = t - p.tCommit;
        const rel = 1 - sstep(p.tPass + 0.5, p.tPass + 1.3, t);           // (and back to his stance after)
        if (kind === 'sway') {
          fr.x -= 0.1 * k2; fr.z += 0.06 * k2; fr.y = 0.05 * Math.sin(Math.PI * k2);
          weight = 0.5 - 0.22 * k * rel; lean -= 0.3 * k * rel; hipsDrop -= 0.03 * k;
          leaveSway = k * rel;
        } else {
          const half = kind === 'late' ? Math.sin(Math.PI * clamp(u / 0.45, 0, 1)) : 0;     // (the start of a push, then not)
          fl.x += (0.06 + 0.04 * half) * k; fl.z -= (0.16 + 0.12 * half) * k; fl.y = 0.05 * Math.sin(Math.PI * k);
          fr.x += 0.08 * k2; fr.y = Math.max(fr.y, 0.045 * Math.sin(Math.PI * k2));          // (the shuffle across)
          hipsDrop -= 0.04 * k; lean += (0.18 * half - 0.14) * k * rel; weight = 0.5 + (0.12 * half - 0.12) * k * rel;
        }
      }
    }
    // (the trigger's little steps are steps: both feet just off the turf as they go, not slid)
    if (trigLift > 0) { fl.y = Math.max(fl.y, trigLift); fr.y = Math.max(fr.y, trigLift); }
    if (adv > 0.001) {                               // skipping down the pitch (and scrambling back)
      const ph = adv / 0.55 * Math.PI * 2;
      fl.z -= adv + 0.1 * Math.max(0, Math.sin(ph)); fr.z -= adv - 0.1 * Math.max(0, Math.sin(ph));
      fl.y += 0.06 * Math.max(0, Math.sin(ph)); fr.y += 0.06 * Math.max(0, -Math.sin(ph));
    }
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
      if (leaveSway > 0.001) { H.x -= 0.2 * leaveSway; H.z += 0.12 * leaveSway; }       // (swayed out of a short ball's way: back and to the leg side)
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
    this.solveBody({ heading, weight, head: H, batPos, batQuat, elbowUp, heel, sweep, swing, t, yawL: heading + open, yawR: heading - 0.04, toes });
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
    // batter hinges at the hips with the knees only softly bent).
    const back = 0.04 + 0.95 * crouch;
    let px = this.pos.x + (H.x - this.pos.x) * 0.22 - s * back, pz = this.pos.z + (H.z - this.pos.z) * 0.22 - c * back;
    let d = hyp(H.x - px, H.z - pz);
    if (d > 0.88 * T) { const k = 0.88 * T / d; px = H.x + (px - H.x) * k; pz = H.z + (pz - H.z) * k; d = 0.88 * T; }
    const sw = o.sweep ? o.sweep.k : 0;
    // (not a sweep: the pelvis never comes down to a kneel, however far your head goes)
    const hipMin = mix(this.kneelHipY * sc + 0.1, 0.28, sw);
    let py = clamp(H.y - Math.sqrt(T * T - d * d), hipMin, hipTop);
    const hipMax = mix(hipTop, this.kneelHipY * sc, sw);
    if (sw > 0) { py = Math.min(py, hipMax); px = mix(px, fr.x + (fl.x - fr.x) * 0.22, sw); pz = mix(pz, fr.z + (fl.z - fr.z) * 0.22, sw); }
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
    // Turn the hips, trunk and shoulders to the hands (coil in the backlift,
    // open up through the ball).
    h.update();
    const chest = h.worldPos('chest', _c), yp = o.yawPoint || batPos;
    const hx = yp.x - chest.x, hz = yp.z - chest.z;
    const yaw = clamp(Math.atan2(hx * c - hz * s, Math.max(0.05, hx * s + hz * c)), -1.3, 1.45);
    let yh = yaw * 0.2, ys = yaw * 0.3, yc = yaw * 0.44;
    if (o.swing) {
      // The hips turn as a real hitter's do (they lead); the shoulders settle
      // between that and where the hands are, so the arms still reach the bat.
      const total = clamp(mix(yaw * 0.94, o.swing.chest, 0.5), -1.4, 1.9);
      yh = clamp(o.swing.hips, -0.7, 1.5);
      ys = (total - yh) * 0.4; yc = (total - yh) * 0.6;
    }
    h.addRot('hips', 0, yh, 0);
    h.addRot('spine', 0, ys, 0);
    h.addRot('chest', 0.018 * Math.sin(o.t * 1.6), yc, 0);
    // Slide the pelvis so the head lands exactly on its target…
    h.update();
    h.worldPos('head', _d);
    if (sw < 1) { px += (H.x - _d.x) * (1 - sw); pz += (H.z - _d.z) * (1 - sw); }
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
    if (sw > 0.01) this.kneel(o.sweep, sw, o.sweep.planted ? o.yawL : undefined, o.yawR);
    else this.plantFeetYaw(fl, fr, o.yawL ?? o.heading, o.yawR ?? o.heading, Math.max(o.heel > 0.01 ? 0.75 * o.heel : 0, o.toes || 0), o.toes || 0);
    if (o.swing && Math.abs(o.swing.pivot) > 0.01) h.addRot('ankleR', 0, clamp(o.swing.pivot, -0.3, 1.2), 0);   // the back foot turns on its toe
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
  kneel(sweep, k, yawL, yawR) {
    const h = this.h, fl = this.footL, fr = this.footR, T = this.sweepTemplate();
    h.update();
    const sc = h.root.scale.y;
    // Your figure (yawL given): the feet stay where they are planted and the
    // legs go from standing to the kneel with k (knee poles and feet blended),
    // so going down and getting up have no jump in them.
    const own = yawL !== undefined, ks = own ? sstep(0, 1, k) : 1;
    if (own) {
      h.worldPos('kneeL', _kpL).add(_e.set(Math.sin(yawL) * 0.7, 0, Math.cos(yawL) * 0.7));
      h.worldPos('kneeR', _kpR).add(_e.set(Math.sin(yawR) * 0.7, 0, Math.cos(yawR) * 0.7));
    }
    // Front foot flat, knee over the ankle (pole: the capture's front knee).
    _ft.copy(fl); _ft.y += h.ankleHeight * sc;
    if (T) _pole.subVectors(T.kneeL, T.hipL).multiplyScalar(2).applyQuaternion(h.root.getWorldQuaternion(_q)).multiplyScalar(sc).add(h.worldPos('hipL', _a)).add(_b.set(0, 0.3, 0));
    else _pole.copy(h.worldPos('hipL', _a).lerp(_ft, 0.5).add(_b.set(0, 0.8, 0)).addScaledVector(_fwd, 0.5));
    if (own) _pole.lerpVectors(_kpL, _pole, ks);
    h.ikLeg('L', _ft, _pole);
    _kpL.copy(_pole); (this._poleL ||= new THREE.Vector3()).copy(_pole);
    // Back leg: knee down behind the hip, shin and foot trailing behind it.
    h.worldPos('hipR', _a);
    if (T) {
      // The capture is a half-kneel (its back knee stays a hand off the
      // floor), so the knee still goes right down under the hip; the back
      // foot trails where the capture's does, halfway, on its toe.
      h.root.getWorldQuaternion(_q);
      if (own) _ft.set(fr.x, fr.y + mix(h.ankleHeight * sc, 0.09, ks), fr.z);
      else {
        _c.subVectors(T.ankleR, T.hipR).applyQuaternion(_q).multiplyScalar(sc).add(_a);
        _d.set(_a.x - _left.x * 0.42 - _fwd.x * 0.05, 0, _a.z - _left.z * 0.42 - _fwd.z * 0.05);
        _c.set(mix(_d.x, _c.x, 0.5), 0.09, mix(_d.z, _c.z, 0.5));
        _ft.set(mix(fr.x, _c.x, k), mix(fr.y + h.ankleHeight * sc, _c.y, k), mix(fr.z, _c.z, k));
      }
      _pole.set(_a.x - _left.x * 0.05, -0.6, _a.z - _left.z * 0.05);
      if (own) _pole.lerpVectors(_kpR, _pole, ks);
      h.ikLeg('R', _ft, _pole);
      _kpR.copy(_pole); (this._poleR ||= new THREE.Vector3()).copy(_pole);
      h.setWorldQuat('ankleL', _ql.copy(_q).multiply(T.qankleL).slerp(_q, 0.5));
      if (own) h.setWorldQuat('ankleL', _qt.setFromAxisAngle(_up, yawL).slerp(_ql, ks));
      h.setWorldQuat('ankleR', _ql.copy(_q).multiply(T.qankleR));
      if (own) h.setWorldQuat('ankleR', _qt.setFromAxisAngle(_up, yawR).slerp(_ql, ks));
      h.update();          // the trailing foot on its toe, not through the turf
      if (own) { h.clearFoot('L', _kpL); h.clearFoot('R', _kpR); } else { h.clearFoot('L'); h.clearFoot('R'); }
      return;
    }
    _ft.set(mix(fr.x, _a.x - _left.x * 0.42 - _fwd.x * 0.05, k), mix(fr.y + h.ankleHeight * h.root.scale.y, 0.09, k), mix(fr.z, _a.z - _left.z * 0.42 - _fwd.z * 0.05, k));
    h.ikLeg('R', _ft, _b.set(_a.x - _left.x * 0.05, -0.6, _a.z - _left.z * 0.05));
    h.root.getWorldQuaternion(_q);
    h.setWorldQuat('ankleL', _q);
    h.setWorldQuat('ankleR', _q.multiply(_toeDown));
    h.update(); h.clearFoot('L'); h.clearFoot('R');
  }

  // Both hands on the handle the way a batter holds it: top (left) hand above
  // the bottom one, the back of the top hand toward the face of the bat (the
  // bowler), the bottom hand's palm behind the handle, both thumbs down the
  // handle toward the blade and the handle running diagonally across each palm
  // (battingGripAngle). The hands are placed from the bat; the arms reach them by IK
  // (elbows bending on their hinge), each hand may roll a little round the
  // handle to keep its wrist from bending too far, and the forearm takes half
  // of the hand's turn so the wrist doesn't wring.
  //
  // The hands are always on the handle (for you a hard rule: your gloves are
  // drawn on your real bat every frame, whatever the body is doing). The player's
  // gripAcross is the shared direction across the shaft from the forearms. A bat out
  // of the arms' reach first leans the trunk toward it, and for your figure
  // and the captured strokes, a bounded arm adjustment closes the last gap.
  gripBat(batPos, batQuat, elbowUp = 0, gripAcross = null) {
    const h = this.h;
    this.restArms();
    h.update();
    _bx.set(1, 0, 0).applyQuaternion(batQuat);
    _by.set(0, 1, 0).applyQuaternion(batQuat);
    _bz.set(0, 0, 1).applyQuaternion(batQuat);
    this.forward(_fwd);
    _left.set(_fwd.z, 0, -_fwd.x);
    // The torso follows the tracked hands. Fit the glove leather to the bat
    // separately, so changing glove size cannot pull the headset pose down.
    _top.copy(batPos).addScaledVector(_by, HAND_GAP);
    this.reachLean(batPos, _top);
    if (this.stretchArms) this.reachShift(batPos, _top);
    const sc = h.root.scale.y;
    const gap = gripAcross ? 0.092 * sc : HAND_GAP;
    // Leave room for the upper little finger below the cap. A larger pair
    // of gloves sits slightly lower on the same full-size tracked bat.
    const bottom = gripAcross ? Math.min(0, CONFIG.bat.gripFromHandleTop - 0.046 * sc - gap) : 0;
    _bottomGrip.copy(batPos).addScaledVector(_by, bottom);
    _top.copy(_bottomGrip).addScaledVector(_by, gap);
    h.worldPos('shoulderR', _sR); h.worldPos('shoulderL', _sL);
    if (gripAcross) {
      _left.subVectors(_sL, _sR).normalize();
      _fwd.set(-_left.z, 0, _left.x).normalize();
      _bx.copy(gripAcross);
      _bz.crossVectors(_bx, _by);
    }
    const palm = gripAcross ? PALM * sc : PALM;
    let err = 0;
    for (const side of SIDES_RL) {
      const beta = battingGripAngle(side, h.opts.playerGrip);
      const sb = Math.sin(beta), cb = Math.cos(beta);
      const at = side === 'R' ? _bottomGrip : _top, sh = side === 'R' ? _sR : _sL;
      // Elbows: down and in, close to the ribs (only a little out along the
      // pitch); the front (top-hand) elbow rises and leads toward the bowler
      // through a straight-bat shot.
      const sign = side === 'R' ? -1 : 1, lift = side === 'R' ? 0 : 0.75 * elbowUp;
      // With tracked hands the elbows stay outside the turning ribcage.
      // The bottom elbow tucks at guard and opens with the raised hands.
      const high = gripAcross ? sstep(-0.5, 0.1, (at.y - sh.y) / sc) : 0;
      const spread = (gripAcross ? mix(0.22, 0.65, high) : 0.1) + 0.3 * lift;
      _pole.copy(sh).addScaledVector(_fwd, gripAcross ? 0.04 : ELBOW_FWD).addScaledVector(_left, sign * spread);
      _pole.y += -0.6 + lift + 0.32 * high;
      if (gripAcross) _gripPole.copy(_pole);
      else this.steadyPole(side, sh, at, _pole);
      let roll = 0;
      for (let pass = 0; pass < 2; pass++) {
        // The grip frame, rolled `roll` round the handle.
        const cr = Math.cos(roll), sr = Math.sin(roll);
        _xr.copy(_bx).multiplyScalar(cr).addScaledVector(_bz, -sr);
        _gx.copy(_bz).multiplyScalar(cr).addScaledVector(_bx, sr);          // back of the hand (left) / palm (right)
        _gy.copy(_xr).multiplyScalar(-sb).addScaledVector(_by, cb);
        _gz.copy(_xr).multiplyScalar(-cb).addScaledVector(_by, -sb);
        _wr.copy(at).addScaledVector(_gy, palm);                            // the wrist, a palm's length from the handle
        // The elbow bends about the shoulder-to-wrist line. Near the chest
        // that can point a very different way from the line to the handle.
        if (gripAcross) this.steadyPole(side, sh, _wr, _pole.copy(_gripPole));
        h.ikArm(side, _wr, _pole);
        if (pass) {
          if (this.stretchArms || gripAcross) this.stretchTo(side, _wr, _pole);
          if (gripAcross) {
            // When the wrist passes close to the shoulder the arm axis can
            // turn sharply in a few millimetres. Preserve the upper arm's
            // actual direction to keep the elbow on the nearer IK solution.
            const folded = 1 - sstep(0.20 * sc, 0.40 * sc, sh.distanceTo(_wr));
            const upper = h.worldPos(nm('elbow', side), _v1).sub(sh).normalize();
            this._eb[side].lerp(upper, folded).normalize();
          }
          break;
        }
        // Roll toward the forearm: the knuckles (-gy) as near its line as the grip allows.
        h.update();
        _f.subVectors(_wr, h.worldPos(nm('elbow', side), _el)).normalize();
        const freedom = gripAcross ? 0.44 : GRIP_ROLL;
        roll = clamp(Math.atan2(-_f.dot(_gx), _f.dot(_xr)), -freedom, freedom);
        // (kept continuous: with the forearm along the handle's back the preferred roll swaps sides, the hand would flip)
        const rs = this._roll || (this._roll = { L: null, R: null, bL: null, bR: null, f: null });
        roll = this.limitStep(rs, side, roll, ROLL_RATE);
      }
      h.setWorldQuat(nm('hand', side), _q.setFromRotationMatrix(_m.makeBasis(_gx, _gy, _gz)));
      err = Math.max(err, h.worldPos(nm('hand', side), _el).distanceTo(_wr));
      // Share the hand's turn with the forearm.
      const fore = h.bones[nm('elbow', side)];
      fore.getWorldQuaternion(_ql);
      _v1.set(1, 0, 0).applyQuaternion(_ql);                                 // forearm's X
      _v2.set(0, 1, 0).applyQuaternion(_ql);                                 // forearm's axis
      _x.copy(_gx).addScaledVector(_v2, -_gx.dot(_v2));
      if (_x.lengthSq() > 1e-6) {
        _x.normalize();
        let tw = Math.atan2(_y.crossVectors(_v1, _x).dot(_v2), _v1.dot(_x));
        // (continuous from the last frame: across +-180 deg half of it would flip the forearm over)
        const tws = this._tw || (this._tw = { L: 0, R: 0, bL: null, bR: null, f: null }), prev = tws[side];
        if (tw - prev > Math.PI) tw -= TAU; else if (tw - prev < -Math.PI) tw += TAU;
        if (Math.abs(tw) > 1.4 * Math.PI) tw -= Math.sign(tw) * TAU;
        // (and never in one frame: wound past that the forearm turns back over a few frames, the hand stays on the handle)
        tw = this.limitStep(tws, side, tw, TWIST_RATE);
        fore.quaternion.multiply(_qt.setFromAxisAngle(_up, tw * 0.5));
        fore.updateMatrixWorld(true);
        h.setWorldQuat(nm('hand', side), _q);
      }
    }
    this.gripErr = err;
  }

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
    const S = this._eb || (this._eb = { L: new THREE.Vector3(), R: new THREE.Vector3(), okL: false, okR: false });
    const D = _v1.subVectors(at, sh); if (D.lengthSq() < 1e-8) return; D.normalize();
    const n = _v2.subVectors(pole, sh), len = n.length();
    n.addScaledVector(D, -n.dot(D));
    // With a frame time, turn at most POLE_RATE a second however often gripBat runs.
    // Otherwise turn at most 0.3 rad from the last call's bend direction.
    const fr = this._gframe ?? null;
    if (fr != null && S.pf !== fr) { (S.pbL ||= new THREE.Vector3()).copy(S.L); (S.pbR ||= new THREE.Vector3()).copy(S.R); S.pokL = S.okL; S.pokR = S.okR; S.pf = fr; }
    const prev = fr != null ? _v3.copy(S[nm('pb', side)]) : S[side], step = fr != null ? POLE_RATE * Math.min(this._gdt ?? 1 / 72, 0.05) : 0.3;
    let have = fr != null ? S[nm('pok', side)] : S[nm('ok', side)];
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

  // Arm bones back to their own length (after stretchTo).
  restArms() {
    if (!this._stretched) return;
    for (let i = 0; i < ARM_BONES.length; i++) this.h.bones[ARM_BONES[i]].position.copy(this.armRest[ARM_BONES[i]]);
    this._stretched = false;
  }

  // The bat beyond the arms' reach: lean the trunk (spine and chest) toward it,
  // up to ~40 deg, so that both shoulders come within reach of their hand.
  reachLean(bot, top) {
    const h = this.h, sc = h.root.scale.x, reach = (this.armLen * sc / this.armScale0 + PALM * 0.8) * 0.97;
    for (let pass = 0; pass < 2; pass++) {
      h.update();
      const over = Math.max(h.worldPos('shoulderR', _a).distanceTo(bot), h.worldPos('shoulderL', _b).distanceTo(top)) - reach;
      if (over <= 0.002) return;
      const sp = h.worldPos('spine', _v1), shm = _v2.addVectors(_a, _b).multiplyScalar(0.5);
      _x.subVectors(shm, sp); const L = _x.length(); _x.normalize();
      _y.addVectors(bot, top).multiplyScalar(0.5).sub(sp).normalize();
      const full = Math.acos(clamp(_x.dot(_y), -1, 1));
      if (full < 1e-3) return;
      const ang = Math.min(full, over / Math.max(0.2, L) * 1.1, this.leanMax ? this.leanMax[pass] : pass ? 0.35 : 0.4);
      _q.setFromUnitVectors(_x, _y);
      _ql.identity().slerp(_q, ang / full);
      for (const [b, f] of TRUNK_SHARE2) {
        h.bones[b].getWorldQuaternion(_qt);
        h.setWorldQuat(b, _qt.premultiply(_q.identity().slerp(_ql, f)));
      }
    }
  }

  // Still well out of reach after leaning (your figure down on its knee for a
  // sweep while you stand, a stride that left your hands behind): the pelvis
  // goes toward the bat (up to 0.45 m), the feet staying where they are.
  reachShift(bot, top) {
    const h = this.h, sc = h.root.scale.x, reach = (this.armLen * sc / this.armScale0 + PALM * 0.8) * 1.04;
    h.update();
    const over = Math.max(h.worldPos('shoulderR', _a).distanceTo(bot), h.worldPos('shoulderL', _b).distanceTo(top)) - reach;
    if (over <= 0) return;
    const S = this._rs || (this._rs = { aL: new THREE.Vector3(), aR: new THREE.Vector3(), kL: new THREE.Vector3(), kR: new THREE.Vector3(), qL: new THREE.Quaternion(), qR: new THREE.Quaternion(), d: new THREE.Vector3() });
    for (const sd of SIDES) { h.worldPos(nm('ankle', sd), S[nm('a', sd)]); h.worldPos(nm('knee', sd), S[nm('k', sd)]); h.bones[nm('ankle', sd)].getWorldQuaternion(S[nm('q', sd)]); }
    S.d.addVectors(bot, top).multiplyScalar(0.5).sub(_v1.addVectors(_a, _b).multiplyScalar(0.5)).normalize().multiplyScalar(Math.min(0.45, over));
    // (your own figure: only so far along the ground, and hardly down: it does not crouch after a bat you let hang)
    const lim = this.reachLimit;
    if (lim) { const l = hyp(S.d.x, S.d.z); if (l > lim.along) { S.d.x *= lim.along / l; S.d.z *= lim.along / l; } S.d.y = Math.max(S.d.y, -lim.down); }
    const hips = h.bones.hips;
    hips.getWorldPosition(_v1).add(S.d);
    hips.position.copy(hips.parent.worldToLocal(_v1));
    h.update();
    for (const sd of SIDES) {
      h.ikLeg(sd, S[nm('a', sd)], S[nm('k', sd)].add(S.d));
      h.setWorldQuat(nm('ankle', sd), S[nm('q', sd)]);
    }
  }

  // Still out of reach after the IK: lengthen the upper arm and forearm (same
  // share each). Allow a smaller correction for AI than for tracked hands.
  stretchTo(side, target, pole) {
    const h = this.h;
    h.update();
    if (h.worldPos(nm('hand', side), _el).distanceTo(target) < 0.002) return;
    const sh = h.worldPos(nm('shoulder', side), _a), d = sh.distanceTo(target);
    const L = h.worldPos(nm('elbow', side), _b).distanceTo(sh) + _b.distanceTo(_el);
    if (d <= L * 0.999) return;                          // (in reach: nothing to stretch)
    const k = Math.min(this.stretchArms ? 1.5 : 1.18, d / L * 1.0005);
    h.bones[nm('elbow', side)].position.copy(this.armRest[nm('elbow', side)]).multiplyScalar(k);
    h.bones[nm('hand', side)].position.copy(this.armRest[nm('hand', side)]).multiplyScalar(k);
    this._stretched = true;
    h.ikArm(side, target, pole);
  }

  // Generic locomotion (running between the wickets / walking), carrying the bat.
  updateMoving(dt, t, look = null, diving = false, sad = false, joy = 0) {
    this.restArms();
    const h = this.h;
    this.mode = 'run';
    this.gait(dt);
    h.reset();
    if (this.speed > 0.2) this.locomote(t);
    else this.idle(t);
    this.poseKey = diving ? 'dive' : this.speed > 0.2 ? 'move' : 'stand';
    this.apply();
    if (sad) { const k = +sad; h.addRot('spine', 0.12 * k, 0, 0); h.addRot('neck', 0.34 * k, 0, 0); h.addRot('head', 0.16 * k, 0, 0); }     // out: walking off, head down (sad: 0..1)
    if (this.speed <= 0.2 && !clipsReady()) {
      this.footWorld(_a, 0.14, 0.04); this.footWorld(_b, -0.14, 0);
      plantFeet(h, _a, _b, this.forward(_c).multiplyScalar(0.6));
    }
    if (diving) {                                  // full-length dive for the crease, bat stretched out
      h.bones.hips.position.y = h.hipsRest.y * 0.42;
      h.rot('spine', 1.15, 0, 0); h.rot('chest', 0.2, 0, 0); h.rot('neck', -0.7, 0, 0);
      h.rot('shoulderR', -2.7, 0, -0.1); h.rot('elbowR', -0.05, 0, 0); h.rot('shoulderL', -2.2, 0, 0.3);
      h.rot('hipL', 0.5, 0, 0.1); h.rot('hipR', 0.9, 0, -0.1); h.rot('kneeL', 0.3, 0, 0); h.rot('kneeR', 0.5, 0, 0);
      this.apply();
    }
    lookSteady(h, !diving ? look : null, 0.8, dt, this._gs);      // (at a neck's pace: the ball appearing, or a turn at the crease)
    this.smooth(dt);
    // (the batting side has won: both arms up, the bat raised in the right hand -- the carried bat follows the forearm)
    if (joy > 0.001) { this.forward(_fwd); poseArms(h, _fwd, 'arms', joy, t, this._gs); }
    this.armBlend(dt);
    this.placeCarriedBat();
    this.batSmooth(dt);
    this.gripHandle();
    this.noteArm();
    this._shown = h.snapshot(this._shown || undefined); this._sameShown = false;     // (what is shown: the hand round the handle)
    h.syncShadow();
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
    h.bones.handR.getWorldPosition(_a);
    this.forward(_fwd);
    const drop = Math.asin(clamp((_a.y - 0.03) / -BLADE_TOE, -0.2, 0.9));                  // enough tilt for the toe to touch
    _y.set(-_fwd.x * Math.cos(drop), Math.sin(drop), -_fwd.z * Math.cos(drop));      // bat +Y: from the toe back up the handle
    _x.set(_fwd.z, 0, -_fwd.x);
    _z.crossVectors(_x, _y);                                                        // face down
    _q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    if (reach < 1 || g > 0) {
      // (from / back to the way it is carried on the run)
      this.carry();
      _ql.copy(this.bat.quaternion);
      const k = g > 0 ? 1 - sstep(0.15, 0.6, g) : reach;
      this.bat.quaternion.copy(_ql).slerp(_q, k);
      h.bones.handR.getWorldPosition(_a);
      this.bat.position.lerp(_a, k);
    } else {
      this.bat.quaternion.copy(_q);
      this.bat.position.copy(_a);
    }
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
    this.bat.position.copy(_a).addScaledVector(_f, PALM);
    this.batClearOfLegs();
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
  batClearOfLegs() {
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
      _gy.subVectors(_gx, bat.position);
      const L = _gy.length();
      _gz.crossVectors(_gy, _xr);
      if (L < 1e-3 || _gz.lengthSq() < 1e-8) break;
      _qt.setFromAxisAngle(_gz.normalize(), Math.min(0.5, (worst + 0.01) / L));
      bat.quaternion.premultiply(_qt);
    }
  }

  // The bat is where the bat is (physics / your hands): if a pad is in it,
  // swing that knee out of its way (the foot stays planted, the leg turns
  // about the hip-ankle line).
  legsClearOfBat(batPos, batQuat) {
    const h = this.h, sc = h.root.scale.y;
    _by.set(0, 1, 0).applyQuaternion(batQuat);
    for (const side of SIDES) {
      for (let it = 0; it < 2; it++) {
        h.update();
        const hip = h.worldPos(nm('hip', side), _legSegs[0]), knee = h.worldPos(nm('knee', side), _legSegs[1]), ank = h.worldPos(nm('ankle', side), _legSegs[2]);
        let worst = 0;
        for (let i = 0; i <= 6; i++) {
          _bx.copy(batPos).addScaledVector(_by, BLADE_TOP - (BLADE_TOP - BLADE_TOE) * i / 6);
          for (let g = 0; g < 2; g++) {                 // (thigh, shin)
            const q = closestOnSeg(_bx, g ? knee : hip, g ? ank : knee, _bz), gap = LEG_CLEAR * sc - _bx.distanceTo(q);
            if (gap > worst) { worst = gap; _xr.subVectors(q, _bx).setY(0); }
          }
        }
        if (worst < 0.004 || _xr.lengthSq() < 1e-8) break;
        h.bones[nm('ankle', side)].getWorldQuaternion(_qt);
        _gy.copy(ank);
        _gx.copy(knee).addScaledVector(_xr.normalize(), 0.5 + worst * 4);
        // (the knee still bends the way its foot points: pushed aside, never bent backwards)
        _bz.addVectors(hip, ank).multiplyScalar(0.5);
        kneeWay(_gx.sub(_bz), footYaw(_qt), 0);
        _gx.multiplyScalar(0.6).add(_bz);
        h.ikLeg(side, _gy, _gx);
        h.setWorldQuat(nm('ankle', side), _qt);
      }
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
    this.poseKey = 'lean';
    h.reset();
    this.idle(t);
    this.apply();
    if (!clipsReady()) {
      this.footWorld(_a, 0.13, 0.03); this.footWorld(_b, -0.13, -0.02);
      plantFeet(h, _a, _b, this.forward(_c).multiplyScalar(0.6));
    }
    lookSteady(h, look, 0.8, dt, this._gs);
    // (the body cross-fades first; then the hand goes onto the bat, wherever the bat is)
    this.smooth(dt);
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
    // the wrist a palm up the handle from the grip point (as when he carries it)
    h.update();
    _y.set(0, 1, 0).applyQuaternion(this.bat.quaternion);
    const wrist = _hold.copy(this.bat.position).addScaledVector(_y, PALM);
    const poleR = h.worldPos('shoulderR', _pole).add(_v2.set(0, -0.5, 0)).addScaledVector(_left, -0.4);
    h.ikArm('R', wrist, poleR);
    this.armBlend(dt);
    this.gripHandle();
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
    const md = moodAt(t);
    if (md && md.mood === 'dejected' && both < 0.01) { this.forward(_fwd); poseArms(h, _fwd, 'fistL', envelope(md.age - 0.3, 2.2, 0.2, 0.5), t, this._gs); }
    this.noteArm();
    this._shown = h.snapshot(this._shown || undefined); this._sameShown = false;     // (what is shown: the arm on the bat)
    h.syncShadow();
  }
}
const _e = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _hold = new THREE.Vector3(), _e2v = new THREE.Vector3();
const _kpL = new THREE.Vector3(), _kpR = new THREE.Vector3();
const _bottomGrip = new THREE.Vector3(), _gripPole = new THREE.Vector3();
const _H = new THREE.Vector3(), _iL = new THREE.Vector3(), _iR = new THREE.Vector3(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _top = new THREE.Vector3();
const _gripAxis = new THREE.Vector3();
const _ql = new THREE.Quaternion(), _ft = new THREE.Vector3(), _sR = new THREE.Vector3(), _sL = new THREE.Vector3(), _ch = new THREE.Vector3(), _pole = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _hp = new THREE.Vector3(), _el = new THREE.Vector3(), _f = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
const _wr = new THREE.Vector3(), _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3(), _xr = new THREE.Vector3(), _gx = new THREE.Vector3(), _gy = new THREE.Vector3(), _gz = new THREE.Vector3(), _qt = new THREE.Quaternion();
// Blade from the shoulder to the toe, along the bat's +Y from the grip point (m).
const BLADE_TOP = CONFIG.bat.gripFromHandleTop - CONFIG.bat.handleLength, BLADE_TOE = BLADE_TOP - CONFIG.bat.bladeLength;
const THIGH_R = 0.12, PAD_R = 0.17;   // thigh (and the pad's flap), padded shin and knee roll: axis to surface (m)
const BAT_GEO = new BatGeometry(CONFIG.bat);
const LEG_CLEAR = 0.19;          // (legsClearOfBat) leg axis to the blade's centre line: the pad (to ~0.15 at the front) + a little
const LEG_PAIRS = [[0, 1], [1, 2], [3, 4], [4, 5]];
const _legSegs = [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3());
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
