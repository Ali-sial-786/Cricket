// Your own body when you bat: the figure seen looking down (see-through),
// from behind, on a monitor and in replays.
//
// Three things are tracked and they are the truth: your head, your bat (the
// dominant controller) and your other hand. The body is solved from them
// every frame; no shot is chosen ahead of time and nothing plays on a clock:
//
//   1. ShotSense (shotSense.js) reads what the bat is doing: the phase of the
//      stroke from the bat's own angle and speed, soft weights over the
//      strokes there are, and how far one is engaged.
//   2. Footwork (footwork.js) keeps planted feet under your head and steps
//      them (never slides them) when your head goes further than a body
//      reaches, with the stroke's footwork on top.
//   3. With no stroke the body is the side-on stance solved from the feet,
//      your head and your hands (BatterActor.solveBody): hips back, trunk to
//      the head, shoulders turned to the hands; right down, it kneels.
//   4. In a stroke the hips, chest, lean, knees and back heel come from the
//      strokes' own tables (strokes.js, the AI striker's), weighted, at the
//      phase YOUR bat is in (the backlift's body while the bat is up, contact's
//      at contact, the finish when the bat is there), placed so that the head
//      is on your head and the legs reach the planted feet; blended with (3) by
//      the engagement. The chest follows your hands round, but no further than
//      a batter turns: he ends facing the bowler or midwicket.
//   5. The gloves are put on the real bat's handle, the head looks where you
//      look, and nothing goes under the turf (Humanoid.groundGuard).
//
// One solver for live play and for replays: every frame's inputs are logged
// (with the solver's state now and then), and a replay re-solves the clip
// from them through the same code (resolve), so it shows the body you had.
import * as THREE from 'three';
import { BatterActor, SKULL } from './actors.js';
import { HEAD_ROOM } from './arms.js';
import { ShotSense, FAMILIES, bodyPhase, leadElbow, SENSE } from './shotSense.js';
import { Footwork } from './footwork.js';
import { liftPole, steadyKnees, kneeWay, PAD_KNEE } from './legs.js';
import { strokeRow, phaseTime, ownFeet, trunkQuat, elbowWays, TILT, ROW } from './strokes.js';
import { sstep, clamp, mix, nm, SIDES, hyp, angDiff } from './anim.js';
import { PITCH } from '../physics/pitch.js';
import { strideTo } from '../game/stride.js';
import { CONFIG } from '../config.js';

const EYES = 0.11, FACE = 0.1;     // m: the eyes above the figure's head joint, and in front of it the way the head looks
const EYE_ROOM = 0.35;             // m: how near your eyes the middle of an arm comes at most, seen through them (skull())
const SOFT = 0.03;                 // m: the knees are never quite locked (the head joint this far under standing height)
const KNEEL_BAND = [0.11, 0.01];   // m: the head joint this far below an upright kneel's -> right down on the back knee; above (+) -> up
const KNEEL_RATE = 11;             // 1/s: how quickly the kneel follows your head (critically damped)
const SIT_BY = 0.3;                // that far down it is a kneel's legs that bend, not the hips that come down to the feet
const ON_FOOT = 0.8, UP_IN = 0.14, DOWN_IN = 0.2;    // m/s: carried by the game faster than this he is on his feet, not on a knee; s: how long getting up for it, and going down after it, takes
// Blade from its shoulder to its toe, along the bat's +Y from the grip point (m); leg axis to the blade's centre line at least.
const BLADE_TOP = CONFIG.bat.gripFromHandleTop - CONFIG.bat.handleLength, BLADE_TOE = BLADE_TOP - CONFIG.bat.bladeLength, LEG_CLEAR = 0.19;
const YIELD = 0.7, YIELD_RATE = 9;                 // m: a knee's pole gives this far at most, m/s
const YIELD_AHEAD = 0.05, YIELD_PATH = 4;          // s: for the bat's way this far ahead, looked at in so many places
const HIP_DOWN = 2.5;              // the pelvis moving down costs this many times moving along the ground (reachBoth)
const HAND_TOP = 0.105;            // m up the handle from the bottom hand to the top hand (actors.js HAND_GAP)
const CAP_IN = 0.12;               // s: the stroke's body blends in over this once named
const HAND_ROOM = 0.26, ROOM_LEAN = 0.16;   // m: a hand nearer its shoulder than this and the trunk leans away (by at most ROOM_LEAN)
const KNEE_LOW = 0.3;              // m: a knee joint lower than this has its pad checked against the turf (kneesUp)
const KNEE_MIN = 0.12;             // knee joint above the turf at least (the pad's knee roll rests on it)
// On a monitor no head is tracked: one is made, where a batter's is for his bat (m): [across, below standing, along the pitch] on
// guard, and at the ball: gone out to a full one, back to a short one (stride.js; good: a stroke with no ball about), with room for his arms between his chest and the
// hands the mouse has out in front of him; going across with them (follow, as far as that), and a little along the pitch.
// on: a drive's bat that swings on up after the ball (its phase, from .. to) takes his chest and arms round with it, as one hit
// over the top does. (its eyes are over the head joint)
export const DESK = { guard: [-0.1, -0.08, -0.93], full: [-0.1, -0.07, -1.19], good: [-0.1, -0.05, -1.04], short: [-0.1, -0.01, -0.9], follow: 0.85, wide: [-0.25, 0.35], along: 0.15, on: [1.6, 2.4],
  sweep: [-0.34, -0.12, -1.37], reverse: 0.36, followSweep: 0.1, down: 0.07, tau: 0.1 };
const DRIVES = ['straight_drive', 'cover_drive', 'flick'];
const SNAP_EVERY = 12;             // frames between saved solver states in the log
const LOG_SECONDS = 24, LOG_MAX = 3200;   // the log covers what the replay tape does (24 s of game time; 120 Hz frames)
const LOOK_RATE = 7;               // rad/s: the head turns (and nods) at most this fast

const HALF_PI = Math.PI / 2;
const REACH_AHEAD = 0.03;          // s: the trunk leans, and the pelvis goes, for hands that will be out of reach this soon
const NO_LEAN = [0, 0], NO_SHIFT = { along: 0, down: 0 }, _ahead = new THREE.Vector3();
const RAD = Math.PI / 180;
// Which way hips and chest may face (deg: 0 side-on, 90 chest on to the bowler) and how fast they get there. However the bat goes
// round, he ends facing the bowler or midwicket, never with his back to the off side.
const HIP_TWIST = [-34, 52];       // the hips from the way the feet point, at most (closed .. open)
const CHEST_TWIST = 48;            // the chest from the hips, at most
const CHEST_AT = [-42, 100], CHEST_FAR = 12;     // the chest, at most; this much further round for a bat out of the arms' reach
const HANDS_FREE = 0.6, HANDS_BEHIND = [2.3, 3]; // rad: the hands this far round from the chest need no turn; right behind it, there is no way to turn
// (deg, m, rad /s: a row's hips, chest, leans, weight, height, back heel, knees and their way: strokes.js strokeRow)
const ROW_RATE = [0, 560, 620, 150, 150, 9, 9, 5, 9, 300, 300];
const BACK_LEG = 0.915;            // of its length: the back leg in a drive at least (a knee of 132 deg)
const KNEE_RATE = 10;              // rad/s: a knee's bend direction turns at most this fast (kneesUp)

const _ax = new THREE.Vector3(), _fc = new THREE.Vector3(), _Hj = new THREE.Vector3(), _bp = new THREE.Vector3(), _bq = new THREE.Quaternion();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
const _P = new THREE.Vector3(), _yp = new THREE.Vector3(), _hf = new THREE.Vector3();
const _sg = new THREE.Vector3(), _so = new THREE.Vector3(), _hd = new THREE.Vector3(), _qt = new THREE.Quaternion();
const _eul = new THREE.Euler(), _dh = new THREE.Vector3(), _dg = new THREE.Vector3(), _do = new THREE.Vector3();
const v3 = () => new THREE.Vector3(), q4 = () => new THREE.Quaternion();

// Plain data (objects, arrays, numbers, strings, booleans, null) copied into dst, reusing dst's objects and
// arrays where they are there to reuse: what structuredClone(src) gives, without making new ones each time.
const own = Object.prototype.hasOwnProperty;
const isObj = (v) => v !== null && typeof v === 'object';
// (what a copy held where src now has nothing - a null, a shorter array - kept for when src has one
// there again, so that it is filled in place, not made anew: dst -> { key: object } / [object])
const SPARE = new WeakMap();
function spare(o, k, v) { let sp = SPARE.get(o); if (!sp) SPARE.set(o, (sp = Array.isArray(o) ? [] : {})); sp[k] = v; }
function unspare(o, k) { const sp = SPARE.get(o), v = sp ? sp[k] : undefined; if (!v) return null; sp[k] = null; return v; }
function copyInto(dst, src) {
  if (!isObj(src)) return src;
  if (Array.isArray(src)) {
    // (a new one is src.slice(), so that its numbers are held unboxed as src's are; its own objects and arrays made anew)
    if (!Array.isArray(dst)) { const n = src.slice(); for (let i = 0; i < n.length; i++) if (isObj(n[i])) n[i] = copyInto(null, n[i]); return n; }
    for (let i = src.length; i < dst.length; i++) if (isObj(dst[i])) spare(dst, i, dst[i]);
    if (dst.length !== src.length) dst.length = src.length;
    for (let i = 0; i < src.length; i++) {
      const sv = src[i], dv = dst[i];
      if (isObj(sv)) dst[i] = copyInto(isObj(dv) ? dv : unspare(dst, i), sv);
      else { if (isObj(dv)) spare(dst, i, dv); dst[i] = sv; }
    }
    return dst;
  }
  const o = isObj(dst) && !Array.isArray(dst) ? dst : null;
  if (!o) {
    // (a new one is a copy of src's own shape, {...src}, so its numbers are held as src's are: a {} filled
    // key by key goes over to a dictionary past a dozen keys, and every number put in it later is a new
    // object kept as long as the copy is; its own objects and arrays made anew)
    const n = { ...src };
    for (const k in n) { const v = n[k]; if (isObj(v)) n[k] = copyInto(null, v); }
    return n;
  }
  for (const k in o) if (!own.call(src, k)) { if (isObj(o[k])) spare(o, k, o[k]); delete o[k]; }
  for (const k in src) {
    if (!own.call(src, k)) continue;
    const sv = src[k], dv = o[k];
    if (isObj(sv)) o[k] = copyInto(isObj(dv) ? dv : unspare(o, k), sv);
    else { if (isObj(dv)) spare(o, k, dv); o[k] = sv; }
  }
  return o;
}
// The log's entries and saved solver states: made once and filled in place, taken in turn. An entry
// is filled again only LOG_MAX + 1 frames after it was last, when the log no longer holds it (the
// log keeps the last LOG_MAX at most); a state only after as many saved states as the log can hold
// and some. (A log of new objects each frame, each kept 24 s, filled the old generation: the
// collector's long pauses.)
const XYZ = () => ({ x: 0.5, y: 0.5, z: 0.5 }), XYZW = () => ({ x: 0.5, y: 0.5, z: 0.5, w: 0.5 });
const logEntry = () => ({
  t: 0.5, dt: 0.5, mt: 0.5, mdt: 0.5, drop: 0.5, bp: XYZ(), bq: XYZW(), head: null, off: null, ball: null, extra: null, sc: 0.5, turn: 0.5, state: null,
  _head: { p: XYZ(), q: XYZW() }, _off: XYZ(), _ball: XYZ(),
  _extra: { sweep: null, hit: null, crease: null, live: null, lifting: false, step: 0.5, near: 0.5, at: 0.5, aim: 0.5, mx: 0.5, mz: 0.5, vx: 0.5, vz: 0.5, left: 0.5 }, _sweep: null, _hit: { t: 0.5 }, _crease: null,
});
const LOG_POOL = LOG_MAX + 1, STATE_POOL = Math.ceil(LOG_MAX / SNAP_EVERY) + 4;
const xyz = (o, v) => { o.x = v.x; o.y = v.y; o.z = v.z; return o; };
const xyzw = (o, v) => { o.x = v.x; o.y = v.y; o.z = v.z; o.w = v.w; return o; };

export class PlayerBodyView {
  constructor(scene) {
    this.actor = new BatterActor(scene, { team: 'home', seed: 3, playerGrip: true });
    this.actor.bat.visible = false;     // the real player bat mesh is drawn by the game
    this.actor.stretchArms = true;      // your gloves are on your bat, always
    // A bat beyond the figure's reach (your arms and shoulders are not its): the trunk leans a little
    // after it, the pelvis hardly moves (no crouch you did not make), the arms lengthen for the rest.
    this.actor.leanMax = [0.2, 0.1];
    this.actor.reachLimit = { along: 0.08, down: 0.04 };
    this.sense = new ShotSense();
    this.feet = new Footwork();
    this.log = [];
    this.inside = false;                // seen through its own eyes, in the headset (game.js)
    this._ents = Array.from({ length: LOG_POOL }, logEntry); this._ei = 0;
    this._states = Array.from({ length: STATE_POOL }, () => ({ sense: null, feet: null, st: null, tw: null, roll: null, eb: null, arms: null, _tw: null, _roll: null, _eb: null, _pb: null, _arms: null })); this._si = 0;
    this.visible = false;
    this.actor.visible = false;
    { // hip joints to the head joint, standing (model units)
      const h = this.actor.h; h.reset(); h.update();
      this.actor.trunkUp = (h.worldPos('head', v3()).y - h.worldPos('hipL', v3()).y) / h.root.scale.x;
    }
    // scratch
    this.N = { aL: v3(), aR: v3(), qL: q4(), qR: q4(), pL: v3(), pR: v3() };
    this.M = { H: v3(), hd: v3(), aL: v3(), aR: v3(), hL: v3(), hR: v3(), qL: q4(), qR: q4(), tL: v3(), tR: v3(), pL: v3(), pR: v3(), oL: v3(), oR: v3() };
    this._row = new Array(ROW).fill(0); this._r1 = new Array(ROW).fill(0);
    this.reset();
  }

  // Everything the solver remembers (plain data).
  reset() {
    this.sense.reset(); this.feet.reset();
    this.st = { u: {}, kneel: 0, kneelK: 0, down: [0, 0], duck: [0, 0], tall: 0.8, kd: { L: null, R: null }, row: null, turn: 0, look: 0, lookP: 0, lookN: 0, desk: null, n: 0, out: null, yield: { L: [0, 0, 0, 0], R: [0, 0, 0, 0] }, batWas: null, walk: 0, reach: [0, 0, 0, 0, 0, 0] };
    this.actor._tw = null; this.actor._eb = null; this.actor._roll = null;
    this.log.length = 0;
    this.gen = (this.gen || 0) + 1;     // (a replay re-solve begun before this has nothing left to make)
  }
  saveState() {
    const A = this.actor, eb = A._eb, G = A._arms;
    return {
      sense: this.sense.save(), feet: this.feet.save(), st: structuredClone(this.st),
      tw: A._tw ? { ...A._tw } : null, roll: A._roll ? { ...A._roll } : null,
      eb: eb ? { L: eb.L.toArray(), R: eb.R.toArray(), okL: eb.okL, okR: eb.okR, pbL: eb.pbL ? eb.pbL.toArray() : null, pbR: eb.pbR ? eb.pbR.toArray() : null, pokL: eb.pokL, pokR: eb.pokR, pf: eb.pf ?? null } : null,
      arms: G ? { L: G.L.save(), R: G.R.save() } : null,
    };
  }
  // The same into d, d's own objects and arrays filled in place (the log's saved states).
  saveStateInto(d) {
    const A = this.actor, eb = A._eb;
    d.sense = copyInto(d.sense, this.sense.s);      // (ShotSense.save() and Footwork.save(): their state, cloned)
    d.feet = copyInto(d.feet, this.feet.s);
    d.st = copyInto(d.st, this.st);
    d.tw = A._tw ? (d._tw = copyInto(d._tw, A._tw)) : null;
    d.roll = A._roll ? (d._roll = copyInto(d._roll, A._roll)) : null;
    if (eb) {
      const E = d._eb || (d._eb = { L: [0.5, 0.5, 0.5], R: [0.5, 0.5, 0.5], okL: false, okR: false, pbL: null, pbR: null, pokL: false, pokR: false, pf: null });
      const P = d._pb || (d._pb = [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5]]);
      eb.L.toArray(E.L); eb.R.toArray(E.R); E.okL = eb.okL; E.okR = eb.okR;
      E.pbL = eb.pbL ? eb.pbL.toArray(P[0]) : null; E.pbR = eb.pbR ? eb.pbR.toArray(P[1]) : null;
      E.pokL = eb.pokL; E.pokR = eb.pokR; E.pf = eb.pf ?? null;
      d.eb = E;
    } else d.eb = null;
    const G = A._arms, K = d._arms;
    d.arms = !G ? null : K ? (G.L.save(K.L), G.R.save(K.R), K) : (d._arms = { L: G.L.save(), R: G.R.save() });
    return d;
  }
  loadState(s) {
    const A = this.actor;
    this.sense.load(s.sense); this.feet.load(s.feet); this.st = structuredClone(s.st);
    A._tw = s.tw ? { ...s.tw } : null;
    A._roll = s.roll ? { ...s.roll } : null;
    const v = (a) => (a ? new THREE.Vector3().fromArray(a) : undefined);
    A._eb = s.eb ? { L: v(s.eb.L), R: v(s.eb.R), okL: s.eb.okL, okR: s.eb.okR, pbL: v(s.eb.pbL), pbR: v(s.eb.pbR), pokL: s.eb.pokL, pokR: s.eb.pokR, pf: s.eb.pf ?? null } : null;
    if (A._arms) { A._arms.L.load(s.arms && s.arms.L); A._arms.R.load(s.arms && s.arms.R); }
  }

  // What the body is doing, for the harness and the debug overlay: "state/shot engage".
  shotLabel() {
    const o = this.st.out;
    return o ? (o.leader && o.engage > 0.15 ? o.leader : '-') : '-';
  }

  show(v) { this.visible = v; this.actor.visible = v; this.actor.bat.visible = false; }

  // Where the eyes are when the figure kneels in a sweep, at its size now (the game lowers your view
  // to this while the sweep button is held): its kneeling sweeper's head + the eyes above it.
  kneelEyeY(slog = false) {
    const A = this.actor;
    return (A.kneelHipY + A.spineLen * (slog ? 0.9 : 0.8)) * A.h.root.scale.x + EYES;
  }

  // dt, t: the game clock (slowed while the ball is live: the log, the replay
  // and the hit are on it). head: your headset pose {p, q} (VR), or null on a
  // monitor. extra: the batting session's bodyState() ({ sweep, hit, crease,
  // ball }). off: your other controller's position, or null. turn: how far the
  // stick has turned you (rad about +Y, the game's lookYaw): your stance turns
  // with it, about your head, and your feet step round (looking round with
  // your head does not). motion: { t, dt, drop } the real clock your
  // movements are made on (the frame time, unscaled); the body reads your
  // speeds and moves at its rates on it; drop: how far the sweep button has
  // lowered your view (m; the body is solved to the lowered head, the stroke is
  // read without it). Logged per frame, so a replay solves the same. Null: the
  // game clock, no drop.
  update(dt, t, batPos, batQuat, ball, head = null, extra = null, off = null, turn = 0, motion = null) {
    const L = this.log, h = this.actor.h;
    if (L.length && t < L[L.length - 1].t) this.reset();
    // (the entry and its saved state are the pools', filled in place: see logEntry; the batting
    // session's sweep and crease are copied, not kept - it makes new ones each frame)
    const e = this._ents[this._ei];
    this._ei = (this._ei + 1) % LOG_POOL;
    e.t = t; e.dt = dt; e.mt = motion ? motion.t : t; e.mdt = motion ? motion.dt : dt; e.drop = motion && motion.drop ? motion.drop : 0;
    xyz(e.bp, batPos); xyzw(e.bq, batQuat);
    e.head = head ? (xyz(e._head.p, head.p), xyzw(e._head.q, head.q), e._head) : null;
    e.off = off ? xyz(e._off, off) : null;
    e.ball = ball ? xyz(e._ball, ball) : null;
    if (extra) {
      const x = e._extra;
      x.sweep = extra.sweep ? (e._sweep = copyInto(e._sweep, extra.sweep)) : null;
      x.hit = extra.hit ? ((e._hit.t = extra.hit.t), e._hit) : null;
      x.crease = extra.crease ? (e._crease = copyInto(e._crease, extra.crease)) : null;
      x.live = extra.ball ? !!extra.ball.live : extra.live ?? null;
      if (head) x.step = x.near = x.at = 0; else strideTo(extra.ball, t, x);
      const m = extra.moved, go = extra.going;
      x.mx = m ? m.x : 0; x.mz = m ? m.z : 0; x.vx = go ? go.x : 0; x.vz = go ? go.z : 0; x.left = extra.ahead || 0;
      x.aim = extra.aim ?? batPos.x - x.mx + 0.01; x.lifting = !!extra.lifting;
      e.extra = x;
    } else e.extra = null;
    e.sc = h.root.scale.x; e.turn = turn || 0;
    if (this.st.n % SNAP_EVERY === 0 || !L.length) {
      e.state = this.saveStateInto(this._states[this._si]);
      this._si = (this._si + 1) % STATE_POOL;
    } else e.state = null;
    this.solve(e, this.inside);
    L.push(e);
    while (L.length > LOG_MAX || (L.length && t - L[0].t > LOG_SECONDS)) L.shift();
    this.actor.bat.visible = false;
  }

  // Re-solve the figure over [t0, t1] for a replay, from the logged head, bat
  // and other-hand tracks, through the same solver (from a saved state, so it
  // is the body you had). write(t, h) stores each pose. The live figure is
  // put back as it was. Returns false if nothing was logged for the clip.
  resolve(t0, t1, write) {
    const job = this.resolveBegin(t0, t1);
    if (!job) return false;
    this.resolveStep(job, Infinity, write);
    this.resolveEnd(job);
    return job.n > 0;
  }
  // The same in slices, so a replay can spread the work over its first frames
  // instead of stopping the picture for it: resolveBegin -> resolveStep (until
  // it returns true) -> resolveEnd. Between begin and end the figure is the
  // replay's, not the live one (only while play is frozen). job.t: the time of
  // the last pose made; job.t0, job.t1: the clip. resolveBegin returns null if
  // nothing was logged for the clip.
  resolveBegin(t0, t1) {
    const L = this.log, A = this.actor, h = A.h;
    // (from the last saved solver state at or before t0)
    let i0 = -1;
    for (let i = 0; i < L.length && L[i].t <= t1; i++) if (L[i].state && (L[i].t <= t0 || i0 < 0)) i0 = i;
    if (i0 < 0) return null;
    const saved = { state: this.saveState(), snap: h.snapshot(), pos: A.pos.clone(), heading: A.heading, footL: A.footL.clone(), footR: A.footR.clone(), root: h.root.position.clone(), rq: h.root.quaternion.clone(), sc: h.root.scale.x, arms: [...h.arms] };
    this.loadState(L[i0].state);
    // (the log is the live one: the re-solve must not log again or shift it)
    return { t0, t1, i: i0, t: -Infinity, n: 0, done: false, saved, gen: this.gen };
  }
  // Make up to `count` more poses (at most `ms` milliseconds of work, if given); write(t, h)
  // stores each one from t0 on. True when all are made.
  resolveStep(job, count, write, ms = Infinity) {
    const L = this.log, h = this.actor.h;
    if (job.done) return true;
    // (the log was cleared since begin: a new game; nothing more to make)
    if (job.gen !== this.gen) { job.done = true; return true; }
    const tEnd = ms < Infinity ? performance.now() + ms : Infinity;
    // (the log moved on since: find the next frame by its time)
    if (job.i > 0 && L[job.i - 1] && L[job.i - 1].t !== job.t && job.t > -Infinity) { job.i = 0; while (job.i < L.length && L[job.i].t <= job.t) job.i++; }
    for (let n = 0; n < count; n++) {
      const e = L[job.i];
      if (!e || e.t > job.t1) { job.done = true; break; }
      job.i++;
      if (e.sc && Math.abs(h.root.scale.x - e.sc) > 1e-6) h.root.scale.setScalar(e.sc);
      this.solve(e);
      job.t = e.t;
      if (e.t >= job.t0) { write(e.t, h); job.n++; }
      if (tEnd < Infinity && performance.now() > tEnd) break;
    }
    return job.done;
  }
  // Put the live figure back as it was.
  resolveEnd(job) {
    const A = this.actor, h = A.h, saved = job.saved;
    if (!saved) return;
    job.done = true; job.saved = null;
    this.loadState(saved.state);
    h.setArms(...saved.arms);
    A.pos.copy(saved.pos); A.heading = saved.heading; A.footL.copy(saved.footL); A.footR.copy(saved.footR);
    h.root.scale.setScalar(saved.sc);
    h.root.position.copy(saved.root); h.root.quaternion.copy(saved.rq);
    h.blendFrom(saved.snap, 0);
    h.update();
  }

  // The solver: one frame's inputs -> the pose. Live and replay both come through here. inside: it is seen through its own eyes.
  solve(e, inside = false) {
    // (rates and speeds on the real motion clock; entries logged without one are on the game clock)
    const A = this.actor, h = A.h, sc = h.root.scale.x, st = this.st, dt = e.mdt ?? e.dt, mt = e.mt ?? e.t;
    const bp = _bp.set(e.bp.x, e.bp.y, e.bp.z), bq = _bq.set(e.bq.x, e.bq.y, e.bq.z, e.bq.w);
    const standJ = A.headRestY * sc;
    // the way your stance faces: side-on, turned by the stick
    const th = e.turn || 0, heading = HALF_PI + th;
    st.n++;
    // ---- your head (on a monitor there is none: a batter's, for where the bat is and the ball he is playing)
    let hp, hq = null, step = 0, to = null, due = 0;
    if (e.head) { hp = e.head.p; hq = e.head.q; } else {
      // (his stride: to the ball on its way; where he stands to a stroke with no ball about, as to one in between)
      const was = st.out, S = e.extra && e.extra.sweep, sw = S ? S.k : 0;      // (a sweep goes round in front of him, and he goes to it)
      const mx = (e.extra && e.extra.mx) || 0, mz = (e.extra && e.extra.mz) || 0;  // (how far you have moved in the crease, or come down the pitch: all of it goes with you)
      step = (e.extra && e.extra.step) || 0;
      due = (e.extra && e.extra.near) || 0;
      const near = Math.max(due, was ? was.engage : 0), x0 = bp.x - mx, z0 = bp.z - mz;
      const tx = mix(deskAt(0, step, near) + DESK.follow * clamp(e.extra ? e.extra.aim : x0 + 0.01, DESK.wide[0], DESK.wide[1]), DESK.sweep[0] + (S && S.reverse ? DESK.reverse : 0) + DESK.followSweep * clamp(x0, -0.2, 0.45), sw);
      const tz = mix(deskAt(2, step, near), DESK.sweep[2] + DESK.along * (z0 + 1.25), sw);
      // (lower as his feet go apart)
      const f = this.feet.s, ty = mix(deskAt(1, step, near), DESK.sweep[1], sw) - (f.init ? DESK.down * sstep(0.45, 0.8, hyp(f.L.x - f.R.x, f.L.z - f.R.z)) : 0);
      const D = st.desk || (st.desk = { x: tx, y: ty, z: tz, sw: 0 }), k = Math.min(1, dt / DESK.tau);
      D.x += (tx - D.x) * k; D.y += (ty - D.y) * k; D.z += (tz - D.z) * k;
      hp = this._hp || (this._hp = { x: 0.5, y: 0.5, z: 0.5 }); hp.x = D.x + mx; hp.y = standJ + EYES + D.y; hp.z = D.z + mz;
      // (going down into a sweep: where he is going, all the way)
      if (sw > 0 && sw >= D.sw) { to = this._to || (this._to = { x: 0, z: 0 }); to.x = tx + mx; to.z = DESK.sweep[2] + mz; }
      D.sw = sw;
    }
    _ax.set(0, 1, 0).applyQuaternion(bq);
    _fc.set(0, 0, 1).applyQuaternion(bq);
    // ---- what the bat is doing (read in your stance's frame: turned back by the stick, about your head)
    const ex = e.extra;
    let sg = bp, so = e.off;
    if (th) {
      _qt.setFromAxisAngle(_up, -th);
      _ax.applyQuaternion(_qt); _fc.applyQuaternion(_qt);
      sg = _sg.set(bp.x - hp.x, bp.y - hp.y, bp.z - hp.z).applyQuaternion(_qt).add(_hd.set(hp.x, hp.y, hp.z));
      if (so) so = _so.set(so.x - hp.x, so.y - hp.y, so.z - hp.z).applyQuaternion(_qt).add(_hd);
    }
    // (the stroke is read from what you do: the sweep's view drop moved your head and bat down, you did not)
    const dr = e.drop || 0;
    let shp = hp, ssg = sg, sso = so;
    if (dr) {
      shp = _dh.set(hp.x, hp.y + dr, hp.z); ssg = _dg.set(sg.x, sg.y + dr, sg.z);
      if (so) sso = _do.set(so.x, so.y + dr, so.z);
    }
    const o = dt > 5e-4 || !st.out ? this.sense.update(mt, dt, shp, ssg, _ax, sso, { sweep: ex ? ex.sweep : null, hitT: ex && ex.hit ? ex.hit.t : null, simT: e.t, live: ex ? ex.live ?? null : null, foot: e.head ? null : step, face: _fc, lifting: !!ex && ex.lifting }) : st.out;
    st.out = { state: o.state, phase: o.phase, engage: o.engage, leader: o.leader, weights: o.weights, quiet: o.quiet, offOn: o.offOn };
    // (the batter made up on a monitor is in his stroke before the bat has said which: a drive, or back for a short one)
    const E = Math.max(o.engage, due), weights = due > o.engage ? this.deskWeights(o.weights, o.engage / due, step, ex.sweep) : o.weights;
    // (your head joint: behind your eyes as well as under them, whichever way you look; nodding or looking round does not move it)
    const Hj = _Hj.set(0, -EYES, hq ? FACE : 0); if (hq) Hj.applyQuaternion(_q.set(hq.x, hq.y, hq.z, hq.w));
    Hj.x += hp.x; Hj.y = Math.min(Hj.y + hp.y, standJ - SOFT); Hj.z += hp.z;
    // ---- right down: onto the back knee as far as your head is below what an upright kneel reaches
    // (getting up begins as soon as a kneeling body could no longer have its head where yours is),
    // and whenever the sweep button is held, however you are standing yourself
    // (coming down the pitch to slog-sweep, or walking back: on his feet as long as he is carried along, down as he gets there)
    const vx = (ex && ex.vx) || 0, vz = (ex && ex.vz) || 0, carried = hyp(vx, vz) > ON_FOOT;
    st.walk = clamp((st.walk || 0) + (carried ? dt / UP_IN : -dt / DOWN_IN), 0, 1);
    const down = 1 - sstep(0, 1, st.walk), btn = (ex && ex.sweep ? ex.sweep.k : 0) * down;
    const kneelTop = (A.kneelHipY + A.spineLen) * sc + KNEEL_BAND[1];
    st.kneel = Math.max(sstep(kneelTop, kneelTop - KNEEL_BAND[0], Hj.y) * down, btn);
    // (the button's own hold - already a smooth ramp - is followed at once going down)
    st.kneelK = Math.max(damped(st.down, st.kneel, dt), btn);
    // (held the button: the head the body is solved to comes down with the kneel to a sweeper's - the
    // figure's head goes below yours, the gloves stay on your bat; let go and it comes back up to yours as he gets up)
    const bk = Math.max(damped(st.duck, btn, dt), btn);
    if (ex && ex.sweep) st.tall = ex.sweep.slog ? 0.9 : 0.8;
    if (bk > 0) { const hy = (A.kneelHipY + A.spineLen * st.tall) * sc; if (hy < Hj.y) Hj.y += (hy - Hj.y) * bk; }
    const crouch = Math.max(0, standJ - Hj.y);
    // ---- the strokes in play: each at the time in it that matches the bat's phase
    const list = this._list || (this._list = []), pool = this._pool || (this._pool = FAMILIES.map(() => ({ u: 0, w: 0, name: '' })));
    list.length = 0;
    let pat = null, upright = 0;
    if (E > 0.002) {
      let sum = 0;
      for (let i = 0; i < FAMILIES.length; i++) {
        const name = FAMILIES[i], w = weights[i];
        if (!(w > 0.03)) { delete st.u[name]; continue; }
        let uT = phaseTime(bodyPhase(name, o.phase));
        if (due) uT = Math.max(uT, mix(uT, ex.at, due));
        let u = st.u[name];
        u = u == null || E < 0.02 ? uT : u + clamp(uT - u, -SENSE.uRate * dt, SENSE.uRate * dt);
        st.u[name] = u;
        const c = pool[list.length]; c.u = u; c.w = w; c.name = name;
        list.push(c); sum += w;
      }
      if (sum > 0) {
        pat = this._pat || (this._pat = {});
        pat.Lx = pat.Lz = pat.Rx = pat.Rz = pat.yawL = pat.yawR = 0;
        for (const c of list) {
          c.w /= sum;
          const f = ownFeet(c.name), k = c.w * sc;
          pat.Lx += f[0] * k; pat.Lz -= f[1] * k; pat.Rx += f[2] * k; pat.Rz -= f[3] * k; pat.yawL += f[4] * c.w;
          upright += leadElbow(c.name) * c.w;
        }
      } else list.length = 0;
    } else { for (const k of Object.keys(st.u)) delete st.u[k]; st.row = null; st.handYaw = null; st.turn = 0; }
    // (the stroke comes in from nothing once a shot is first named: the engagement may be under way by then)
    st.capIn = list.length ? Math.min(1, (st.capIn || 0) + dt / CAP_IN) : 0;
    const Eb = E * sstep(0, 1, st.capIn);
    // ---- the feet
    const cr = ex && ex.crease;
    // (how far apart the legs can put them with the head this high: the hips under an all but upright trunk; the back foot up on its
    // toe in a stroke is that much further back)
    const legLen = (h.bones.kneeL.position.length() + h.bones.ankleL.position.length()) * sc, heel = st.row ? st.row[7] * Eb : 0;
    const hipUp = Hj.y - A.trunkUp * sc * 0.95 - h.ankleHeight * sc, len = h.toeLength * sc, up = h.ankleHeight * sc, hipUpR = hipUp - len * Math.sin(heel) + up * (1 - Math.cos(heel));
    const maxStride = Math.sqrt(Math.max(0, legLen * legLen - hipUp * hipUp)) + Math.sqrt(Math.max(0, legLen * legLen - hipUpR * hipUpR)) + len * (1 - Math.cos(heel)) + up * Math.sin(heel);
    const FI = this._fi || (this._fi = { pinAt: { z: 0, k: 0 } }), pinned = cr && cr.z != null && cr.pin > 0;     // (the footwork's inputs and answer: the same objects every frame)
    // (on a monitor the stride he took for the ball is his whole stroke's, whichever that turns out to be)
    const strode = due > 0 && !(ex.sweep && ex.sweep.k > 0);
    FI.hx = Hj.x; FI.hz = Hj.z; FI.crouch = crouch; FI.quiet = o.quiet; FI.engage = strode ? Math.abs(step) : Math.max(Eb, Math.abs(step)); FI.pat = strode ? this.deskFeet(step, sc) : pat; FI.turn = list.length ? st.turn * Eb : 0; FI.heading = th;
    FI.kneel = st.kneelK; FI.carried = carried; FI.vx = vx; FI.vz = vz; FI.left = (ex && ex.left) || 0; FI.low = (ex && ex.sweep && ex.sweep.k) || 0; FI.to = to; FI.maxStride = maxStride; FI.pin = pinned ? FI.pinAt : null; FI.stumpsZ = PITCH.battingStumpsZ;
    if (pinned) { FI.pinAt.z = cr.z; FI.pinAt.k = cr.pin; }
    const F = this.feet.update(dt, FI, this._fo || (this._fo = Footwork.outObject()));
    // ---- no stroke: the stance, from the feet, your head and your hands
    A.mode = 'bat'; A.poseKey = 'bat';
    A.bat.position.copy(bp); A.bat.quaternion.copy(bq);
    A.footL.set(F.L.x, F.L.y, F.L.z); A.footR.set(F.R.x, F.R.y, F.R.z);
    const fx = F.L.x - F.R.x, fz = F.L.z - F.R.z, wide = hyp(fx, fz) || 1;
    const weight = clamp(0.5 + ((Hj.x - (F.L.x + F.R.x) / 2) * fx + (Hj.z - (F.L.z + F.R.z) / 2) * fz) / (wide * wide) * 0.9, 0.2, 0.8);
    // (the other hand off the handle: the shoulders go a little its way)
    _yp.copy(bp);
    if (e.off && o.offOn < 0.5) _yp.lerp(_a.set(e.off.x, e.off.y, e.off.z), 0.3 * (1 - 2 * o.offOn));
    const yawL = HALF_PI + F.L.yaw, yawR = HALF_PI + F.R.yaw;
    A.solveBody({ heading, weight, head: Hj, batPos: bp, batQuat: bq, elbowUp: 0, heel: 0, sweep: st.kneelK > 0.01 ? { k: st.kneelK, planted: true } : null, t: mt, yawL, yawR, noGrip: true, noLegClear: true, yawPoint: _yp, closed: -0.5, coil: 0.8, hinge: 0.17, wicket: PITCH.battingStumpsZ });
    // (a leg that cannot reach its foot, e.g. you stood up out of a lunge before the foot has come back: sit until it does;
    // getting up off the knee, more and more)
    const sit = 1 - sstep(0, SIT_BY, st.kneelK);
    if (sit > 0) {
      h.update();
      let drop = 0;
      for (const sd of SIDES) {
        const hj = h.worldPos(nm('hip', sd), _a), f = sd === 'L' ? F.L : F.R, T = _b.set(f.x, f.y + h.ankleHeight * sc, f.z);
        const d = hj.distanceTo(T), over = d - legLen * 0.995;
        if (over > 0) drop = Math.max(drop, over * d / Math.max(0.3, hj.y - T.y) * sit);
      }
      if (drop > 0) { h.bones.hips.position.y -= Math.min(drop, 0.3) / sc; A.plantFeetYaw(A.footL, A.footR, yawL, yawR); h.update(); h.clearFoot('L', A._poleL); h.clearFoot('R', A._poleR); }
    }
    // (right down, a kneeler's trunk leans to where yours has its head, as his stroke's will)
    if (st.kneelK > 0.01) this.leanTo(Hj, 0.4 * st.kneelK);
    // ---- a stroke: its body (strokes.js) at the bat's phase, on your head and your feet
    // (on a monitor his chest and arms go on round with a bat that swings on up after the ball, as for one hit over the top)
    let on = null;
    if (!e.head && list.length) {
      let w = 0; for (const c of list) if (DRIVES.includes(c.name)) w += c.w;
      w *= sstep(DESK.on[0], DESK.on[1], o.phase);
      if (w > 0) { on = this._on || (this._on = { name: 'lofted_drive', u: 0, w: 0 }); on.w = w; on.u = phaseTime(bodyPhase(on.name, o.phase)); }
    }
    let elbowUp = 0, poleL = A._poleL, poleR = A._poleR;
    if (list.length) {
      h.update();
      const N = this.N, M = this.M;
      const snapN = this._snapN = h.snapshot(this._snapN);
      h.worldPos('ankleL', N.aL); h.worldPos('ankleR', N.aR);
      h.bones.ankleL.getWorldQuaternion(N.qL); h.bones.ankleR.getWorldQuaternion(N.qR);
      for (const sd of SIDES) {            // (the way each knee bends)
        const p = N[nm('p', sd)].copy(h.worldPos(nm('knee', sd), _a)).sub(_b.addVectors(h.worldPos(nm('hip', sd), _c), N[nm('a', sd)]).multiplyScalar(0.5));
        const yw = sd === 'L' ? yawL : yawR;
        kneeWay(p, yw);
      }
      this.strokeBody(list, F, Hj, bp, bq, th, yawL, yawR, dt, on);
      h.update();
      h.worldPos('ankleL', M.aL); h.worldPos('ankleR', M.aR);
      h.bones.ankleL.getWorldQuaternion(M.qL); h.bones.ankleR.getWorldQuaternion(M.qR);
      if (Eb < 0.999) {
        h.blendFrom(snapN, Eb);
        // (the blend of two bodies on the same feet: the legs put back on them, knees bending between the two ways)
        h.update();
        for (const sd of SIDES) {
          const tgt = _a.lerpVectors(N[nm('a', sd)], M[nm('a', sd)], Eb);
          const mid = h.worldPos(nm('hip', sd), _c).add(tgt).multiplyScalar(0.5);
          // (turned from one to the other, so two ways that differ a lot never cancel out)
          _q.setFromUnitVectors(N[nm('p', sd)], M[nm('p', sd)]);
          _d.copy(N[nm('p', sd)]).applyQuaternion(_q2.identity().slerp(_q, Eb));
          h.ikLeg(sd, tgt, M[nm('o', sd)].copy(mid.addScaledVector(_d, 0.6)));
          h.setWorldQuat(nm('ankle', sd), _q.copy(N[nm('q', sd)]).slerp(M[nm('q', sd)], Eb));
        }
        h.update(); h.clearFoot('L', M.oL); h.clearFoot('R', M.oR, st.kneelK > 0);
      }
      // (the blend of two trunks does not keep the head on yours, nor does a stroke's whose hips are held far from it: aimed at it again)
      this.leanTo(Hj, 0.4);
      poleL = M.oL; poleR = M.oR;
      // front elbow up and leading through an upright-bat front-foot stroke
      elbowUp = Eb * upright * sstep(1, 1.8, o.phase) * (1 - 0.6 * sstep(2, 2.8, o.phase));
    }
    // (the hands a moment from now, for the trunk that goes after them: your own way with them, not the game's with you)
    const mx = (ex && ex.mx) || 0, mz = (ex && ex.mz) || 0, w = st.batWas;
    if (w && dt > 1e-4 && dt < 0.05) { _ahead.set(bp.x - mx - w[0], bp.y - w[1], bp.z - mz - w[2]).multiplyScalar(REACH_AHEAD / dt); if (_ahead.length() > 0.15) _ahead.setLength(0.15); }
    else { _ahead.set(0, 0, 0); st.reach.fill(0); }
    A.reachEase = st.reach; A.reachAhead = _ahead;
    this.yieldLegs(bp, bq, poleL, poleR, yawL, yawR, dt, mx, mz);
    A._gframe = st.n; A._gdt = dt;          // (gripBat's hand roll / forearm twist limits are per second, from last frame's)
    if (this.debug) { h.update(); this.debug.pre = h.worldPos('head', _a).distanceTo(Hj); }
    // ---- the gloves on the handle; the head looking where you look
    this.handRoom(bp, bq, st.kneelK);
    this.steadyShoulders(dt);
    const ways = this.ways(list, Eb, on);
    this.skull(hq, e.ball, Hj, sc, inside);
    A.gripBat(bp, bq, elbowUp, ways);
    this.kneesUp(dt);
    this.look(hq, e.ball, dt, Hj);
    h.syncShadow();
    // (lifted clear of the turf: the gloves go back on the handle; the arms only, the trunk has leant already)
    if (h.guardLift > 0.002) {
      const lm = A.leanMax, rl = A.reachLimit;
      A.leanMax = NO_LEAN; A.reachLimit = NO_SHIFT; A.reachEase = undefined;
      A.gripBat(bp, bq, elbowUp, ways);
      A.leanMax = lm; A.reachLimit = rl;
    }
  }

  // Which way round the elbows go (arms.js: hint) in the strokes in play, at this phase of them, and how sure that is (kL, kR: 0..1;
  // on guard, however you hold your bat there, the way that is easiest for the arm).
  ways(list, engage, on = null) {
    const o = this._ways || (this._ways = { L: 0, R: 0, kL: 0, kR: 0 }), W = this._way1 || (this._way1 = { L: 0, R: 0 });
    let lc = 0, ls = 0, rc = 0, rs = 0;
    for (let i = on ? -1 : 0; i < list.length; i++) {
      const c = i < 0 ? on : list[i], w = elbowWays(c.name, c.u, W, true), k = c.w * engage * (on && i >= 0 ? 1 - on.w : 1); if (!w) continue;
      lc += Math.cos(w.L) * k; ls += Math.sin(w.L) * k; rc += Math.cos(w.R) * k; rs += Math.sin(w.R) * k;
    }
    o.L = Math.atan2(ls, lc); o.R = Math.atan2(rs, rc); o.kL = hyp(lc, ls); o.kR = hyp(rc, rs);
    return o;
  }

  // On a monitor: the strokes the bat is seen to play as far as it has shown (k 0..1), the rest what he goes to that ball with.
  deskWeights(w, k, step, sweep) {
    const o = this._deskW || (this._deskW = new Array(FAMILIES.length).fill(0)), s = sweep ? sweep.k : 0, f = (1 - s) * (1 + step) / 2, S = s && (sweep.reverse ? 'reverse_sweep' : sweep.slog ? 'slog_sweep' : 'sweep');
    for (let i = 0; i < o.length; i++) { const n = FAMILIES[i]; o[i] = w[i] * k + (1 - k) * (n === 'straight_drive' ? f : n === 'back_defence' ? 1 - s - f : n === S ? s : 0); }
    return o;
  }

  // On a monitor, before the bat has said which stroke it is: the feet of a stride to a full ball (step > 0) or back to a short one.
  deskFeet(step, sc) {
    const f = ownFeet(step > 0 ? 'straight_drive' : 'back_foot_punch'), p = this._dpat || (this._dpat = {});
    p.Lx = f[0] * sc; p.Lz = -f[1] * sc; p.Rx = f[2] * sc; p.Rz = -f[3] * sc; p.yawL = f[4]; p.yawR = 0;
    return p;
  }

  // Limit the actual shoulder turn after blending the stroke's body with the
  // tracking solve. Turn around the spine-to-head line, keeping the tracked
  // head in place. Remember the shoulder line relative to the rig so a snap
  // turn carries the whole batter around together.
  steadyShoulders(dt) {
    const h = this.actor.h, st = this.st;
    const axis = _a.subVectors(h.worldPos('head', _b), h.worldPos('spine', _c)).normalize();
    const across = _d.subVectors(h.worldPos('shoulderL', _b), h.worldPos('shoulderR', _c)).projectOnPlane(axis).normalize();
    if (st.shoulders && dt < 0.15) {
      const prev = _b.fromArray(st.shoulders).applyQuaternion(h.root.quaternion).projectOnPlane(axis).normalize();
      const turn = Math.atan2(_c.crossVectors(prev, across).dot(axis), prev.dot(across));
      const correction = clamp(turn, -7.5 * dt, 7.5 * dt) - turn;
      if (Math.abs(correction) > 1e-5) {
        _q.setFromAxisAngle(axis, correction);
        h.setWorldQuat('spine', h.bones.spine.getWorldQuaternion(_q2).premultiply(_q));
        across.applyQuaternion(_q);
      }
    }
    st.shoulders = across.applyQuaternion(_q.copy(h.root.quaternion).invert()).toArray(st.shoulders);
  }

  // The weighted strokes' body (strokes.js: the AI striker's own tables), placed for you: hips, chest and lean as the stroke has
  // them at your bat's phase, the shoulders turned a little further to the hands if they need it, but only as far as a batter
  // turns; the pelvis where your head puts it, held over the feet and low enough for the legs to reach them; the trunk leaning
  // the rest of the way to your head; the back foot up on its toe as the weight goes through.
  strokeBody(list, F, Hj, bp, bq, th, yawL, yawR, dt, on = null) {
    const A = this.actor, h = A.h, sc = h.root.scale.x, M = this.M, st = this.st, to = this._row, one = this._r1;
    to.fill(0);
    for (const c of list) { strokeRow(c.name, c.u, one); for (let i = 1; i < ROW; i++) to[i] += one[i] * c.w; }
    if (on) { strokeRow(on.name, on.u, one); for (let i = 1; i < 3; i++) to[i] += (one[i] - to[i]) * on.w; }
    // (no faster than a body turns: a change of shot half way never pops it)
    const r = st.row;
    if (!r || !(dt > 0 && dt < 0.1)) st.row = to.slice();
    else for (let i = 1; i < ROW; i++) r[i] += clamp(to[i] - r[i], -ROW_RATE[i] * dt, ROW_RATE[i] * dt);
    const R = st.row, kneel = sstep(0, 1, st.kneelK);
    st.turn = R[1] * RAD;                       // (the feet pivot after the hips)
    const feet = ((yawL + yawR) / 2 - HALF_PI - th) / RAD, hips = clamp(R[1], feet + HIP_TWIST[0], feet + HIP_TWIST[1]);
    h.reset(); A.apply(); h.update();
    let chest = R[2];
    this.trunk(R[3], R[4], hips, chest, th, R[10]);
    // the shoulders turned toward hands that are further round than the arms go in front of this chest, all the way when they are out
    // of reach. (Where he will be with his head on yours. Above the chest or behind it the hands have no bearing: no turn.)
    const at = _P.copy(Hj).sub(h.worldPos('head', _a));
    const ch = h.worldPos('chest', _a).add(at), dx = bp.x - ch.x, dz = bp.z - ch.z;
    _c.set(0, HAND_TOP, 0).applyQuaternion(bq).add(bp);
    const reach = A.armLen * sc / A.armScale0 + 0.06;
    const over = sstep(0, 0.12, Math.max(h.worldPos('shoulderR', _d).add(at).distanceTo(bp), h.worldPos('shoulderL', _e).add(at).distanceTo(_c)) - reach);
    const gap = angDiff(HALF_PI + th + chest * RAD, Math.atan2(dx, dz)), round = Math.abs(gap);
    const turn = Math.sign(gap) * Math.min(1.2, Math.max(0, round - HANDS_FREE * (1 - over)) * mix(0.6, 1, over)) * sstep(0.02 * sc, 0.08 * sc, hyp(dx, dz)) * (1 - sstep(HANDS_BEHIND[0], HANDS_BEHIND[1], round));
    const lo = Math.max(CHEST_AT[0], hips - CHEST_TWIST), hi = Math.min(CHEST_AT[1] + CHEST_FAR * over, hips + CHEST_TWIST);
    const want = (clamp(chest + turn / RAD, Math.min(lo, chest), Math.max(hi, chest)) - chest) * RAD, was = st.handYaw ?? want;
    st.handYaw = was + clamp(want - was, -6 * dt, 6 * dt);
    chest += st.handYaw / RAD;
    this.trunk(R[3], R[4], hips, chest, th, R[10]);
    h.worldPos('hips', M.H); h.worldPos('head', M.hd); h.worldPos('hipL', M.hL); h.worldPos('hipR', M.hR);
    // ankles: on the planted feet, the back one pivoting on the ball of the foot as its heel comes up (as plantFeetYaw); right
    // down, round on its toe (BatterActor.kneelFoot)
    let toe = R[7];
    M.tL.set(F.L.x, h.ankleHeight * sc + F.L.y, F.L.z);
    A.kneelFoot(F.R, yawR, toe, kneel, M.tR);
    // the way the knees bend: over the toes; in a drive down the pitch over the ball, the back knee turning in after it
    for (const sd of SIDES) {
      const yw = sd === 'L' ? yawL : yawR, k = R[8] * (sd === 'L' ? 0.85 : 0.7), w = yw + angDiff(yw, HALF_PI + th + (sd === 'L' ? R[9] : 70) * RAD) * k;
      M[nm('p', sd)].set(Math.sin(w), 0, Math.cos(w));
    }
    // pelvis: your head less the trunk
    const P = _P.copy(Hj).sub(M.hd).add(M.H);
    // (kept over the feet: along their line from a little behind the back foot to a little ahead of the front, and near it across)
    const lx = F.L.x - F.R.x, lz = F.L.z - F.R.z, ll = hyp(lx, lz) || 1;
    {
      const ux = lx / ll, uz = lz / ll, rx = P.x - F.R.x, rz = P.z - F.R.z;
      const a = clamp(rx * ux + rz * uz, -0.22, ll + 0.22), b = clamp(rx * -uz + rz * ux, -0.3, 0.34);
      P.x = F.R.x + a * ux + b * -uz; P.z = F.R.z + a * uz + b * ux;
    }
    // (not into the wicket behind him, however far back your head goes: he bends back over it)
    if (Hj.z < PITCH.battingStumpsZ + 0.3) P.z = Math.min(P.z, PITCH.battingStumpsZ - 0.27 + Math.max(0, Math.abs(P.x) - 0.35) * 2);
    // (where both legs reach their feet: moved the least it can, along the ground
    // before down, so a long stride shifts the weight over the front foot instead of squatting)
    const legLen = (h.bones.kneeL.position.length() + h.bones.ankleL.position.length()) * sc;
    reachBoth(P, _a.subVectors(M.hL, M.H), M.tL, _b.subVectors(M.hR, M.H), M.tR, legLen * 0.985, HIP_DOWN);
    P.y = Math.max(P.y, A.kneelHipY * sc * 0.82);
    // (sitting low he does not go up on his toe as far: the back leg stays long behind him, it does not drop to a knee)
    if (toe > 0.01 && kneel < 1) {
      const hip = _b.subVectors(M.hR, M.H).add(P), most = toe, long = legLen * BACK_LEG * (1 - kneel);
      let a = 0.3 * toe, b = toe;
      if (hip.distanceTo(M.tR) < long) {
        for (let i = 0; i < 9; i++) { toe = (a + b) / 2; if (hip.distanceTo(A.kneelFoot(F.R, yawR, toe, kneel, M.tR)) < long) b = toe; else a = toe; }
        toe = Math.min(a, most);
      }
      A.kneelFoot(F.R, yawR, toe, kneel, M.tR);
    }
    h.bones.hips.position.copy(h.bones.hips.parent.worldToLocal(_a.copy(P)));
    h.update();
    // the trunk leans the rest of the way to your head (it was clamped, or the legs could not reach)
    this.leanTo(Hj, 0.6);
    h.update();
    for (const sd of SIDES) {
      const T = M[nm('t', sd)], hip = h.worldPos(nm('hip', sd), _a);
      const pole = M[nm('o', sd)].addVectors(hip, T).multiplyScalar(0.5).addScaledVector(M[nm('p', sd)], 0.6);
      // (right down: the front knee up over its foot, the back one on the ground under the hip)
      if (kneel > 0) { pole.lerp(A.kneelPole(sd, T, hip, sd === 'L' ? yawL : yawR, _b), kneel); M[nm('p', sd)].copy(pole).sub(_b.addVectors(hip, T).multiplyScalar(0.5)).normalize(); }
      // (a knee that would go into the turf: it comes up onto its pad)
      liftPole(h, sd, T, pole, (sd === 'R' ? mix(KNEE_MIN, PAD_KNEE, kneel) : KNEE_MIN) * sc);
      h.ikLeg(sd, T, pole);
    }
    // feet flat the way they point (the back one tipped onto its toe)
    h.setWorldQuat('ankleL', _q.setFromAxisAngle(_up, yawL));
    h.setWorldQuat('ankleR', _q.setFromAxisAngle(_up, A.kneelYaw));
    if (A.kneelToe > 0) h.addRot('ankleR', A.kneelToe, 0, 0);
    h.update(); h.clearFoot('L', M.oL); h.clearFoot('R', M.oR, kneel > 0);
  }

  // The trunk leaning off / bow (deg), hips and chest facing hips, chest (deg from side-on), the front shoulder up by `up` (deg), in
  // the stance turned by th.
  trunk(off, bow, hips, chest, th, up = 0) {
    const h = this.actor.h, x = Math.tan(off * RAD), z = -Math.tan(bow * RAD), n = 1 / Math.sqrt(1 + x * x + z * z);
    _e.set(x * n, n, z * n); _qt.setFromAxisAngle(_up, th);
    for (const b in TILT) {
      h.setWorldQuat(b, trunkQuat(_e, b === 'hips' ? hips : b === 'chest' ? chest : (hips + chest) / 2, TILT[b], _q, b === 'hips' ? 0 : b === 'chest' ? up : up / 2).premultiply(_qt));
      h.bones[b].updateMatrixWorld(true);
    }
    h.update();
  }

  // Leave space to fold an arm when hands pass a shoulder, especially in
  // a kneeling sweep. Back away along the chest's facing direction so the
  // lean stays continuous when the bat crosses the sternum.
  handRoom(bp, bq, kneel) {
    const h = this.actor.h, sc = h.root.scale.x;
    const top = _a.set(0, HAND_TOP, 0).applyQuaternion(bq).add(bp);
    const reach = Math.min(h.worldPos('shoulderR', _b).distanceTo(bp), h.worldPos('shoulderL', _c).distanceTo(top));
    const need = Math.min(ROOM_LEAN * sc, HAND_ROOM * sc - reach);
    if (need <= 0) return;
    const back = _e.set(0, 0, -1).applyQuaternion(h.bones.chest.getWorldQuaternion(_q));
    back.y = 0;
    if (back.lengthSq() < 1e-8) return;
    back.setLength(need * mix(0.65, 1, kneel));
    this.leanTo(_P.copy(h.worldPos('head', _a)).add(back), 0.5);
  }

  // The trunk (from the spine joint) turned toward your head, by at most maxAng.
  leanTo(Hj, maxAng) {
    const h = this.actor.h;
    h.update();
    const sp = h.worldPos('spine', _a), hd = h.worldPos('head', _b);
    _c.subVectors(hd, sp).normalize();
    _d.subVectors(Hj, sp).normalize();
    const ang = Math.acos(clamp(_c.dot(_d), -1, 1));
    if (ang < 1e-3) return;
    _e.copy(_c).lerp(_d, Math.min(1, maxAng / ang)).normalize();
    h.bones.spine.getWorldQuaternion(_q2);
    h.setWorldQuat('spine', _q2.premultiply(_q.setFromUnitVectors(_c, _e)));
  }

  // The bat is where your hands have it: a pad in its way gives, the knee
  // swinging aside about the line from the hip to the planted foot. Gently
  // (the sideways push grows with how far the blade is in, or will be in a
  // moment at the speed it has, and moves at a limited speed) and only as a
  // knee can: it stays on the side its foot points. A blade deeper in than
  // that goes through the pad.
  // (mx, mz: how far the game has carried you, legs and bat alike: the bat's way is taken against your body)
  yieldLegs(bp, bq, poleL, poleR, yawL, yawR, dt, mx, mz) {
    const h = this.actor.h, sc = h.root.scale.y, st = this.st, Y = st.yield, B = this._path || (this._path = Array.from({ length: YIELD_PATH }, () => ({ p: v3(), a: v3() })));
    h.update();
    // (the bat now and along its way over the next YIELD_AHEAD s)
    const w = st.batWas, on = w && dt > 1e-4 && dt < 0.05 ? YIELD_AHEAD / dt : 0;
    if (on) {
      _q.set(w[3], w[4], w[5], w[6]).invert().premultiply(bq); if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
      _d.set(_q.x, _q.y, _q.z);
      const s = _d.length(), turn = Math.min(1.2, 2 * Math.atan2(s, _q.w) * on);
      if (s > 1e-7) _d.divideScalar(s); else _d.set(0, 1, 0);
      _e.set(bp.x - mx - w[0], bp.y - w[1], bp.z - mz - w[2]).multiplyScalar(on); if (_e.length() > 0.4) _e.setLength(0.4);
      for (let i = 0; i < YIELD_PATH; i++) {
        const k = i / (YIELD_PATH - 1);
        B[i].p.copy(bp).addScaledVector(_e, k); B[i].a.set(0, 1, 0).applyQuaternion(bq).applyAxisAngle(_d, turn * k);
      }
    } else { B[0].p.copy(bp); B[0].a.set(0, 1, 0).applyQuaternion(bq); }
    if (w) { w[0] = bp.x - mx; w[1] = bp.y; w[2] = bp.z - mz; w[3] = bq.x; w[4] = bq.y; w[5] = bq.z; w[6] = bq.w; } else st.batWas = [bp.x - mx, bp.y, bp.z - mz, bq.x, bq.y, bq.z, bq.w];
    for (const sd of SIDES) {
      const hip = h.worldPos(nm('hip', sd), _a), knee = h.worldPos(nm('knee', sd), _b), ank = h.worldPos(nm('ankle', sd), _c);
      let worst = 0, px = 0, pz = 0, at = 0;
      for (let j = on ? YIELD_PATH - 1 : 0; j >= 0; j--) for (let i = 0; i <= 6; i++) {
        _d.copy(B[j].p).addScaledVector(B[j].a, BLADE_TOP - (BLADE_TOP - BLADE_TOE) * i / 6);
        for (let g = 0; g < 2; g++) {                 // (thigh, shin: no arrays a frame)
          const q = closestOnSeg(_d, g ? knee : hip, g ? ank : knee, _P), gap = LEG_CLEAR * sc - _d.distanceTo(q);
          if (gap > worst) { worst = gap; px = q.x - _d.x; pz = q.z - _d.z; at = i; }
        }
      }
      // (out of the way of a moving blade, not along with it: aside from the way it goes there)
      const y = Y[sd];
      let still = 1;
      if (on && worst > 0) {
        const l = BLADE_TOP - (BLADE_TOP - BLADE_TOE) * at / 6, vx = B[1].p.x + B[1].a.x * l - B[0].p.x - B[0].a.x * l, vz = B[1].p.z + B[1].a.z * l - B[0].p.z - B[0].a.z * l;
        const v = hyp(vx, vz), k = sstep(1, 4, v * (YIELD_PATH - 1) / YIELD_AHEAD) * 0.9;
        if (v > 1e-6) { const al = (px * vx + pz * vz) / (v * v) * k; px -= al * vx; pz -= al * vz; }
        still = 1 - k / 0.9;
      }
      // (and of a bat held against it: it stays on the side of the blade it has gone to, y[2], y[3])
      const out = hyp(y[0], y[1]), back = px * y[2] + pz * y[3];
      if (out < 0.01) y[2] = y[3] = 0; else if (still < 0.5 || (!y[2] && !y[3])) { y[2] = y[0] / out; y[3] = y[1] / out; }
      else if (back < 0) { px -= 2 * back * y[2]; pz -= 2 * back * y[3]; }
      // (right down on the other knee, this one could only go round into the bat's way: it stays)
      const pl = hyp(px, pz), amt = pl > 1e-4 ? Math.min(1, worst / 0.1) * YIELD / pl * (1 - st.kneelK) : 0;
      const tx = px * amt, tz = pz * amt, dx = tx - y[0], dz = tz - y[1], dl = hyp(dx, dz), mv = Math.min(dl, YIELD_RATE * dt);
      if (dl > 1e-6) { y[0] += dx / dl * mv; y[1] += dz / dl * mv; }
      const pole = sd === 'L' ? poleL : poleR;
      if (hyp(y[0], y[1]) < 1e-3 || !pole) continue;
      const yw = sd === 'L' ? yawL : yawR, mid = _P.addVectors(hip, ank).multiplyScalar(0.5);
      _d.copy(pole).sub(mid); _d.x += y[0]; _d.z += y[1];
      const len = _d.length() || 1;
      kneeWay(_d.divideScalar(len), yw, 0);
      h.bones[nm('ankle', sd)].getWorldQuaternion(_q);
      h.ikLeg(sd, ank, mid.addScaledVector(_d, len));
      h.setWorldQuat(nm('ankle', sd), _q);
    }
  }

  // The knees last: each knee's bend direction (about its hip-ankle line) turns
  // no faster than KNEE_RATE from the last frame's (a nearly straight leg has
  // no clear bend direction, and a blend's can swing round in a frame or two),
  // and no knee is in the turf, whatever moved the legs last
  // (the yield, the reach): turned up just as far as it must.
  kneesUp(dt) {
    const sc = this.actor.h.root.scale.x;
    steadyKnees(this.actor.h, this.st.kd, dt, KNEE_RATE, KNEE_MIN * sc, KNEE_LOW * sc);
  }

  // The middle of your head, for your arms to keep clear of it (ArmGrip): your head joint at Hj, looking the way you do.
  // Seen through your own eyes they keep further off, and from your eyes: a straight bat has the front elbow up in front of
  // your face, which looks right from anywhere but there. (A replay solves the same strokes as they look from outside.)
  skull(hq, ball, Hj, sc, inside) {
    const A = this.actor, K = A.skull || (A.skull = v3());
    A.headRoom = (inside && hq ? EYE_ROOM : HEAD_ROOM) * sc;
    if (hq && inside) K.set(0, EYES, -FACE).applyQuaternion(_q.set(hq.x, hq.y, hq.z, hq.w));
    else if (hq) K.set(0, SKULL.y, -SKULL.z).applyQuaternion(_q.set(hq.x, hq.y, hq.z, hq.w));
    else {
      const x = (ball ? ball.x : 0.4) - Hj.x, y = (ball ? ball.y : 1.9) - Hj.y, z = (ball ? ball.z : -18.8) - Hj.z;
      K.copy(SKULL).applyQuaternion(_q.setFromEuler(_eul.set(clamp(Math.atan2(-y, hyp(x, z)), -0.7, 0.8), Math.atan2(x, z), 0, 'YXZ')));
    }
    K.multiplyScalar(sc).add(Hj);
  }

  // The head looks where you look (the headset's forward), as far as a neck
  // turns; on a monitor at the ball, or down the pitch.
  look(hq, ball, dt, target) {
    const h = this.actor.h, st = this.st;
    h.update();
    const neck = h.bones.neck;
    neck.parent.getWorldQuaternion(_q).invert();
    if (hq) _hf.set(0, 0, -1).applyQuaternion(_q2.set(hq.x, hq.y, hq.z, hq.w));
    else { neck.getWorldPosition(_a); if (ball) _hf.set(ball.x, ball.y, ball.z).sub(_a); else _hf.set(0.4, 1.9, -18.8).sub(_a); }
    _hf.applyQuaternion(_q);
    let yaw = Math.atan2(_hf.x, _hf.z);
    // (looking right round behind you: the head stays turned the way it was, it does not whip to the other shoulder)
    if (Math.abs(yaw) > 2.2 && yaw * st.look < 0) yaw = Math.sign(st.look) * 1.5;
    yaw = clamp(yaw, -1.5, 1.5);
    let pitch = clamp(Math.atan2(-_hf.y, hyp(_hf.x, _hf.z)), -0.7, 0.8);
    // (never faster than a neck turns: a look that swings round past the shoulder, or the
    // body turning under it, eases the head round instead of popping it)
    if (st.lookN++ > 0) {
      yaw = st.look + clamp(yaw - st.look, -LOOK_RATE * dt, LOOK_RATE * dt);
      pitch = st.lookP + clamp(pitch - st.lookP, -LOOK_RATE * dt, LOOK_RATE * dt);
    }
    st.look = yaw; st.lookP = pitch;
    h.rot('neck', pitch * 0.4, yaw * 0.45, 0, 'YXZ');
    h.rot('head', pitch * 0.6, yaw * 0.55, 0, 'YXZ');
    // After reaching for the handle, let the neck take up the remaining
    // headset offset. Counter-rotate the head to preserve the gaze exactly.
    if (hq && target) {
      const head = h.bones.head;
      const from = _a.copy(head.position).normalize(), to = neck.worldToLocal(_b.copy(target));
      if (to.lengthSq() < 1e-6) return;
      _q.setFromUnitVectors(from, to.normalize());
      const angle = 2 * Math.acos(clamp(_q.w, 0, 1));
      if (angle > 0.16) _q.slerp(_q2.identity(), 1 - 0.16 / angle);
      neck.quaternion.multiply(_q);
      head.quaternion.premultiply(_q.invert());
    }
  }
}
// On a monitor: his head (DESK), across, up or along the pitch (i), to a ball of that length (step: stride.js) that is `near` (0..1).
function deskAt(i, step, near) { return mix(DESK.guard[i], mix(DESK.good[i], (step < 0 ? DESK.short : DESK.full)[i], Math.abs(step)), near); }
// A value going after `to`, critically damped (KNEEL_RATE): s: [value, 1/s].
function damped(s, to, dt) {
  s[1] += (KNEEL_RATE * KNEEL_RATE * (to - s[0]) - 2 * KNEEL_RATE * s[1]) * dt;
  return (s[0] = clamp(s[0] + s[1] * dt, 0, 1));
}
// Move P (the pelvis) the least it must so that P + oL is within `reach` of
// TL and P + oR within reach of TR (both legs reach their feet). The distance
// is weighed with going down costing `down` times going along the ground.
// Alternating projections onto the two balls, each along the weighed
// gradient; continuous in its inputs.
const _rd = new THREE.Vector3(), _rg = new THREE.Vector3();
function reachBoth(P, oL, TL, oR, TR, reach, down) {
  const w2 = down * down;
  for (let it = 0; it < 6; it++) {
    let moved = false;
    for (let n = 0; n < 2; n++) {
      const o = n ? oR : oL, T = n ? TR : TL;
      const d = _rd.copy(P).add(o).sub(T), l = d.length();
      if (l <= reach + 1e-5) continue;
      // direction: toward the foot, with its vertical part scaled down (cheap sideways, dear downward)
      _rg.copy(d).multiplyScalar(-1 / l);
      if (_rg.y < 0) _rg.y /= w2;
      _rg.normalize();
      // step t along it so that |d + t g| = reach
      const b = d.dot(_rg), c = l * l - reach * reach, disc = b * b - c;
      const t = disc >= 0 ? -b - Math.sqrt(disc) : -b;
      P.addScaledVector(_rg, Math.max(0, t));
      moved = true;
    }
    if (!moved) break;
  }
  return P;
}
function closestOnSeg(p, a, b, out) {
  out.subVectors(b, a);
  const l2 = out.lengthSq(), t = l2 > 1e-9 ? clamp((p.x - a.x) * out.x + (p.y - a.y) * out.y + (p.z - a.z) * out.z, 0, l2) / l2 : 0;
  return out.multiplyScalar(t).add(a);
}
