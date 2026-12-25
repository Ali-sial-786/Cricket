// Fielding AI + run calculation. Pure JS (no three.js); the session renders
// the fielder states it exposes.
//
// When the ball is hit we predict its whole path, find for every fielder the
// earliest moment they could reach it (reaction + run time vs. ball time), and
// send the best one. Airborne arrivals within reach become catch attempts
// (success chance from difficulty, ball speed and how stretched the fielder
// is); otherwise the ball is gathered and thrown in (src/game/throwing.js
// decides where: a shy, into a teammate's gloves over the stumps, a safe
// return, or he waits for someone to get there). While the ball is in play
// the keeper and the bowler (or whoever is free when they are busy) cover
// their stumps and a fielder backs up behind the end being thrown to; a
// throw nobody takes runs on as a live ball (overthrows).

import { Vec3, clamp, makeRng, hypot2 as hyp, distGT, distGE, distLT } from '../physics/math.js';
import { PITCH, groundDistance } from '../physics/pitch.js';
import { PICK, FUMBLE, pickup, meeting, chasing, easeIn } from './pickup.js';
import { DIVE, divePlan, down, passing, reaches, wideOf, stretch, dive, alongDive, upAt, doneAt, stopped, misfield } from './diving.js';
import { sprintTime } from './sprint.js';
import { FAST_CLEAR } from './playerSpace.js';
import { predict } from '../physics/trajectory.js';
import { CONFIG } from '../config.js';
import { fieldAt, assign } from './fields.js';
import { THROW, ENDS, STUMPS_Z, CREASE_TO_CREASE, throwSpeedFor, decideThrow, aimThrow, throwPoint, continuation, deflectOffStumps, glovesPoint, stumpsAim, crossedNow, boundaryOverthrowRuns } from './throwing.js';

// The eleven as they first stand (off side = +X): the keeper, the nine men of the standard field (fields.js: the
// others the captain, or you, can set), the bowler where his follow-through takes him (he only fields when the AI bowls).
export const FIELD = [
  { name: 'keeper', x: 0.0, z: CONFIG.keeper.standBack, keeper: true },
  ...fieldAt('standard'),
  { name: 'bowler', x: 0.6, z: -17.4, bowler: true },
];

const pretty = (n) => n.replace(/\b\w/g, (c) => c.toUpperCase());

// No fielder, keeper or umpire stands within this of the player's head (on the ground).
export const PLAYER_CLEAR = 1.3;
// Nobody stands in the stumps: feet stay at least this far from the middle stump.
export const STUMP_CLEAR = 0.55;
// Extra room round the keeper (pads, gloves, a wide crouch), on top of the usual gap.
export const KEEPER_PADS = 0.4;
const STUMPS = [{ x: 0, z: PITCH.battingStumpsZ }, { x: 0, z: PITCH.bowlingStumpsZ }];
const BOWL_Z = PITCH.bowlingStumpsZ;

// Where the man taking a throw at `end` stands: just behind the stumps on the
// side the throw comes from (side +1 / -1), close enough to sweep the bails
// off, never in them.
export function receiverSpot(end, side = 1) {
  const s = side < 0 ? -1 : 1;
  return end === 'batting'
    ? new Vec3(0.35 * s, 0, PITCH.battingStumpsZ + 0.6)
    : new Vec3(0.35 * s, 0, PITCH.bowlingStumpsZ - 0.6);
}
// receiverSpot into `out` (to measure to, not to keep).
function receiverSpotInto(end, side, out) {
  const s = side < 0 ? -1 : 1;
  return end === 'batting' ? out.set(0.35 * s, 0, PITCH.battingStumpsZ + 0.6) : out.set(0.35 * s, 0, PITCH.bowlingStumpsZ - 0.6);
}
// How far receiverSpot(end, side) is from p (on the ground).
function spotFrom(end, side, p) { const q = receiverSpotInto(end, side, _spot2); return hyp(q.x - p.x, q.z - p.z); }
const _spot = new Vec3(), _spot2 = new Vec3();

// A goal inside a no-go circle {x, z, r} is moved to its edge (on the side
// the mover is coming from), so nobody runs on the spot trying to reach it.
function clampGoal(gx, gz, px, pz, o, out) {
  let dx = gx - o.x, dz = gz - o.z, d = hyp(dx, dz);
  if (d >= o.r) return out.set(gx, 0, gz);
  if (d < 1e-3) { dx = px - o.x; dz = pz - o.z; d = hyp(dx, dz); if (d < 1e-3) { dx = 1; dz = 0; d = 1; } }
  return out.set(o.x + dx / d * o.r, 0, o.z + dz / d * o.r);
}

// Direction (unit {x, z}) from (px, pz) toward (gx, gz) that bends round the
// circle o = {x, z, r} when the straight line would cut through it: the
// tangent on the side nearer the goal.
export function steerAround(px, pz, gx, gz, o, out = { x: 0, z: 0 }) {
  let dx = gx - px, dz = gz - pz;
  const d = hyp(dx, dz);
  if (d < 1e-6) { out.x = 0; out.z = 0; return out; }
  dx /= d; dz /= d;
  out.x = dx; out.z = dz;
  if (!o) return out;
  const cx = o.x - px, cz = o.z - pz, cd = hyp(cx, cz);
  const R = o.r + 0.15;
  const along = cx * dx + cz * dz;
  if (along <= 0 || cd - R > d) return out;                       // behind him, or the goal comes first
  if (Math.abs(cx * dz - cz * dx) >= R) return out;               // the line clears it
  const tc = Math.atan2(cx, cz), tg = Math.atan2(dx, dz);
  const a = cd <= R ? Math.PI / 2 : Math.asin(R / cd);
  const diff = (u) => Math.abs(Math.atan2(Math.sin(u - tg), Math.cos(u - tg)));
  // (round another person on the move: keep to your right, as he does, so two
  // coming at each other don't both pick the same side and meet head-on)
  const t = o.keepRight ? tc - a : diff(tc + a) < diff(tc - a) ? tc + a : tc - a;
  out.x = Math.sin(t); out.z = Math.cos(t);
  return out;
}
const _goal = new Vec3(), _dir = { x: 0, z: 0 }, _meet = { t: -0.5, x: 0.5, y: 0.5, z: 0.5 };
const _circ = { x: 0, z: 0, r: 0, set(x, z, r) { this.x = x; this.z = z; this.r = r; return this; } };
// f's feet out of the circle (ox, oz, r), straight away from its middle.
// (The test small enough to be inlined at every call in separate(): a call
// that is not inlined boxes its number arguments, every time.)
function pushOut(f, ox, oz, r) {
  if (!distGE(f.pos.x - ox, f.pos.z - oz, r)) pushInside(f, ox, oz, r);
}
function pushInside(f, ox, oz, r) {
  let dx = f.pos.x - ox, dz = f.pos.z - oz, d = hyp(dx, dz);
  if (d >= r) return;
  if (d < 1e-6) { dx = f.pos.x - f.home.x || 1; dz = f.pos.z - f.home.z; d = hyp(dx, dz); }
  f.pos.x = ox + dx / d * r; f.pos.z = oz + dz / d * r;
}

// Heading (unit {x, z}) from (px, pz) toward (gx, gz) among several circles
// {x, z, r} (null entries skipped): straight if that is clear, otherwise the
// clear tangent (of any circle in the way) closest to the goal's direction,
// looking a few metres ahead. A circle marked keepRight (another person on
// the move) is passed keeping to the right, as he does, so two people coming
// at each other don't both step the same way. Circles the mover is already
// inside, or that hold the goal, don't block (separate() / clearGoal() deal
// with those).
const LOOK = 3.0, _candT = [], _candR = [];
export function steerAmong(px, pz, gx, gz, obs, out = { x: 0, z: 0 }) {
  _sp.x = px; _sp.z = pz; _sg.x = gx; _sg.z = gz;
  return steerAmongN(_sp, _sg, obs, obs ? obs.length : 0, out);
}
const _sp = { x: 0, z: 0 }, _sg = { x: 0, z: 0 };
// The circles that count (not one he is inside, nor one holding the goal),
// relative to the mover, packed for clearance(); _arg: its direction and
// look-ahead in, the answer out. (Numbers handed to or returned from a call
// the optimiser does not inline are boxed, every call: this one runs for
// every candidate heading of every moving fielder every frame.)
let _nLive = 0, _ox = new Float64Array(32), _oz = new Float64Array(32), _or = new Float64Array(32), _okr = new Uint8Array(32);
const _arg = new Float64Array(4);
function liveRoom(n) {
  if (n <= _ox.length) return;
  const k = Math.max(n, _ox.length * 2);
  _ox = new Float64Array(k); _oz = new Float64Array(k); _or = new Float64Array(k); _okr = new Uint8Array(k);
}
// clearance of the path along (_arg[0], _arg[1]) over the look-ahead _arg[2] (< 0: it cuts a circle) -> _arg[3]
function clearance() {
  const cx = _arg[0], cz = _arg[1], reach = _arg[2];
  let m = Infinity;
  for (let i = 0; i < _nLive; i++) {
    const ox = _ox[i], oz = _oz[i], t = Math.max(0, Math.min(reach, ox * cx + oz * cz));
    m = Math.min(m, hyp(ox - cx * t, oz - cz * t) - (_or[i] + 0.12));
  }
  _arg[3] = m;
}
// (steerAmong from p toward g over the first n entries of obs: the per-frame
// caller keeps one list and never shrinks it. No closures, no candidate
// objects: it runs for every moving fielder every frame.)
function steerAmongN(p, g, obs, n, out) {
  const px = p.x, pz = p.z, gx = g.x, gz = g.z;
  const dx = gx - px, dz = gz - pz, d = hyp(dx, dz);
  out.x = 0; out.z = 0;
  if (d < 1e-6) return out;
  const ux = dx / d, uz = dz / d, reach = Math.min(d, LOOK);
  if (!obs) { out.x = ux; out.z = uz; return out; }
  // (a circle he is inside, or that holds the goal, does not block)
  liveRoom(n);
  let nl = 0;
  for (let i = 0; i < n; i++) {
    const o = obs[i];
    if (!o || !distGT(px - o.x, pz - o.z, o.r) || !distGE(gx - o.x, gz - o.z, o.r)) continue;
    _ox[nl] = o.x - px; _oz[nl] = o.z - pz; _or[nl] = o.r; _okr[nl++] = o.keepRight ? 1 : 0;
  }
  _nLive = nl;
  _arg[0] = ux; _arg[1] = uz; _arg[2] = reach;
  clearance();
  if (_arg[3] >= 0) { out.x = ux; out.z = uz; return out; }
  let nc = 0;
  const tg = Math.atan2(ux, uz);
  for (let i = 0; i < nl; i++) {
    const ox = _ox[i], oz = _oz[i], r = _or[i], cd = hyp(ox, oz);
    if (cd - r > reach + 0.5) continue;
    const tc = Math.atan2(ox, oz), a = Math.asin(Math.min(1, (r + 0.15) / cd));
    _candT[nc] = tc + a; _candR[nc++] = !_okr[i];
    _candT[nc] = tc - a; _candR[nc++] = true;
  }
  let best = -1, bestScore = Infinity, fall = -1, fallClear = -Infinity;
  for (let k = 0; k < nc; k++) {
    const ct = _candT[k], cx = Math.sin(ct), cz = Math.cos(ct);
    _arg[0] = cx; _arg[1] = cz;
    clearance();
    const cl = _arg[3];
    const dev = Math.abs(Math.atan2(Math.sin(ct - tg), Math.cos(ct - tg)));
    if (cl >= -1e-3 && dev < Math.PI * 0.75) {
      const score = dev + (_candR[k] ? 0 : 0.6);
      if (score < bestScore) { bestScore = score; best = k; }
    } else if (cl > fallClear) { fallClear = cl; fall = k; }
  }
  const c = best >= 0 ? best : fall;
  if (c < 0) { out.x = ux; out.z = uz; return out; }
  out.x = Math.sin(_candT[c]); out.z = Math.cos(_candT[c]);
  return out;
}
// The circles a moving fielder steers round, rebuilt every frame from pooled
// objects (slot 0: the player's space; then the umpires, batters and stumps,
// the same for everyone in a frame; then the men near him).
const _on = { x: 0.5, z: 0.5, vx: 0.5, vz: 0.5 };       // (alongDive's)
const _step = new Float64Array(6);      // (Fielding.update -> moveOne -> driveOne: dt, t, want, ux, uz, d)
const _obs = [], _obsPool = [], _koObs = { x: 0, z: 0, r: 0, keepRight: false };
const pooledObs = (i) => _obsPool[i] || (_obsPool[i] = { x: 0, z: 0, r: 0, keepRight: false });
const ARRIVE = 0.05;         // m: there
const BACKPEDAL = 3.0;       // m: closer to his mark than this, a fielder steps back to it still facing in ...
const STEP_BACK = 1.7;       // m/s: ... at this
const KEEPERS_OWN = 4;       // m from the batting stumps
const BACK_OFF = 5;          // m
const DIVE_TOP = 1.9;        // m: a catch higher than this is no dive
const DIVE_TOUCH = 0.7;      // how often a catch he dived for and has not got was off his fingers: a chance put down, not one out of his reach
const LOOKS_FOR_IT = 0.55;   // s after he has put a catch down that he can have the ball again; ...
const HEARS = 34;            // m: the ball this near him, his figure hears when it will be at his hand
const FETCH_REACH = 0.85;     // m: a dead ball the keeper walks up to is picked up from this close
const FETCH_GIVEUP = 3.0;     // s: ...or this long after he set off for it (round the batter, the stumps)
const SELF_RUN = 3.2;
const LOOSE_SLOW = 1.0;      // m/s: a loose ball this slow is anyone's to pick up (the keeper's after byes; reached into your space)
// The wicket huddle (celebrateWicket): men within HUDDLE_NEAR m of it (at most
// HUDDLE_MAX) jog in at HUDDLE_JOG m/s and stand HUDDLE_R m round its middle for
// HUDDLE_HOLD s; the rest come HUDDLE_DEEP m in (a third of the way at most) and clap.
const HUDDLE_NEAR = 21, HUDDLE_MAX = 5, HUDDLE_JOG = 5.2, HUDDLE_R = 1.15, HUDDLE_HOLD = 1.3, HUDDLE_DEEP = 6, HUDDLE_BUDGET = 10, HUDDLE_GRACE = 2;
// s for a huddle trip of d m: there at the jog, the hold, back at a run, plus starting, stopping and turning.
export const huddleTrip = (d) => d / HUDDLE_JOG + HUDDLE_HOLD + d / 4.2 + 2.0;
const LOB_AFTER = 1.3;
const RELAY_MAX = 22;
const BOUNDARY_NEAR = 22;     // m: men this close to where a boundary went over walk after it (reactBoundary)         // m: the keeper tosses the ball to a man this close (else straight to the bowler)       // s after the ball is dead before it is tossed back (after the replay's tape ends: TAIL 1 s)        // m: a man with the ball this close to a set of stumps runs in and breaks them himself
const KEEPER_UP_FRONT = 5;    // m in front of the stumps: as far as a keeper standing up (and his slip) come after a hit ball …
const KEEPER_BACK_FRONT = 9;  // … and one standing back
const RELEASE_SET = 4;       // m: a fielder this close to his mark at the release stops and gets set
const BRAKE = 13;            // m/s^2 pulling up
const ROPE_ROOM = 0.7;       // m short of the rope: as far as a man runs on with the ball in his hand
// Under a catch (planChase's take, moveOne, update): a man with the time runs to where the ball will come
// down to his hands, pulls up smoothly, gets still and waits for it; one without it runs through it as before.
const TAKE_Y = 1.4;          // m: the ball taken at about the chest / chin by a man standing under it
const TAKE_HANDS = 0.12;     // m: his palms are this much above TAKE_Y (the figure's): the take is as the ball reaches them
const STAND_BACK = 0.5;      // m: he stands this far on along its line from that point (where his palms are, out in front of him)
const UNDER_DEC = 7.5;       // m/s^2: pulling up under it (a judged slow-down over a few strides, not BRAKE's sudden stop)
const UNDER_NEAR = 0.12;      // m: this close, slow, he is there (his hands make up the rest)
const UNDER_SPARE = 0.9;     // s: still, under it, this long before it comes down, when he has the time
const UNDER_HANG = 1.2;      // s: a ball in the air this long before he could be there is judged; less, he just goes for it
const TURN_STILL = 6.5;      // rad/s: how fast a man standing (busy with the ball) turns (driveOne)
const UNDER_TURN_V = 2.2, UNDER_TURN_D = 2.0;   // m/s, m: slower and nearer than this, pulling up under it, he turns to face it
const UNDER_AT = 0.5;        // m: within this of his spot and nearly still, he is under it (waits for it to come to his hands)
// Seconds to cover d m and stop from v0 m/s toward it: speed up at a, top speed V, pull up at b.
export function stopTime(d, v0, V, a, b) {
  if (d <= 0) return v0 / b;
  if (v0 * v0 / (2 * b) >= d) return 2 * d / Math.max(v0, 1e-3);
  const dAcc = (V * V - v0 * v0) / (2 * a), dDec = V * V / (2 * b);
  if (dAcc + dDec <= d) return (V - v0) / a + (d - dAcc - dDec) / V + V / b;
  const vp = Math.sqrt((2 * a * b * d + b * v0 * v0) / (a + b));
  return (vp - v0) / a + vp / b;
}
// (the wrap out of line: small enough to be inlined everywhere)
function angDiff(a, b) { const d = b - a; return d > Math.PI || d < -Math.PI ? wrapAngle(d) : d; }
function wrapAngle(d) { while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

export class Fielding {
  constructor({ cfg = CONFIG, rng = makeRng(99), catchSkill = 0.72, throwSkill = 1, spinner = false, bowlerFields = true } = {}) {
    this.cfg = cfg;
    this.bowlerFields = bowlerFields;
    this.autoRuns = true;        // legacy: score completed runs from timings; the match controller turns this off
    this.throwArrived = null;    // { end, t, direct } once a throw is taken at (or hits) the stumps
    this.rng = rng;
    this.catchSkill = catchSkill;
    this.throwSkill = throwSkill;
    // The batters' running (a Runs, src/game/running.js), read to decide where
    // to throw; null: they are taken as standing in their ground.
    this.runs = null;
    // Every throw (for measurement): counts by kind and what became of them.
    this.tally = { throws: 0, direct: 0, gloves: 0, return: 0, self: 0, oneBounce: 0, held: 0, runIn: 0, hits: 0, missed: 0, takes: 0, fumbles: 0, overthrows: 0, coverThere: 0, coverAway: 0 };
    this.throwLog = [];
    // (everything set on it later, here from the start: one shape for the
    // whole life of the object, so the per-frame code that reads it stays fast)
    this.keepOut = undefined; this.obstacles = undefined; this.lobTarget = undefined; this.lobFrom = undefined;
    this.keeperUp = undefined; this.keeperHow = undefined; this.attack = undefined; this.pendingRuns = undefined;
    this.lastThrower = undefined; this.huddle = undefined; this.hitPending = undefined; this.hitEnd = null; this._states = null; this.nStatic = -1; this.nowT = 0; this.ballNow = null;
    // (every field a fielder ever has, from the start and in this order: one
    // shape for all eleven, so the per-frame loops over them stay monomorphic)
    this.fielders = FIELD.map((f) => ({
      name: f.name, x: f.x, z: f.z, keeper: !!f.keeper, bowler: !!f.bowler,
      close: !!f.close, cordon: !!f.cordon,          // (a catching man near the bat; one of the slips: fields.js)
      home: new Vec3(f.x, 0, f.z),
      pos: new Vec3(f.x, 0, f.z),
      vel: new Vec3(),
      face: 0,                   // where he wants to face (rad)
      yaw: 0,                    // where he does face: turns toward `face` at a body's pace
      state: 'set',
      target: null,
      ballAim: new Vec3(),       // (his target while he goes after a loose ball: re-aimed every frame, so kept)
      speed: 0,
      playerControlled: false, you: false, prevDist: Infinity, action: null, leap: null, out: false, runIn: null, coverEnd: null, backEnd: null,       // (you: he goes where you go -- fieldController.asYou)
      coverSide: 0, noGatherUntil: 0, stopTried: false, prevStop: Infinity, _way: null, slow: 0.5,       // (slow: how hard he pulls up with the ball in his hand)
      huddleUntil: null, huddleCenter: false, huddleAt: null, huddleInner: undefined, huddleMood: null,
    }));
    // The field set (fields.js), and which of its places each of the nine men (fielders 1 to 9) has.
    this.fieldKey = 'standard'; this.powerplay = false; this.at = null;
    this.setSpinner(spinner);
    this.reset();
  }

  // The keeper up at the stumps, and the slips with him, to a spinner; back to the quicks. (You bowl: to a quick
  // the standard field's square leg goes back to deep midwicket, where the AI's lofted shots come down.)
  setSpinner(on) {
    on = !!on;
    if (this.keeperUp === on && this.at) return;
    this.keeperUp = on;
    this.sendTo(this.fielders[0], 0, on ? 0.75 : this.cfg.keeper.standBack);
    this.placeField(false);
  }
  // Another field for the next ball (fields.js FIELDS), or the same one in or out of the powerplay.
  // True if anybody has to move.
  setField(key, { powerplay = false } = {}) {
    if (key === this.fieldKey && powerplay === this.powerplay) return false;
    this.fieldKey = key; this.powerplay = powerplay;
    return this.placeField(true);
  }
  // Everyone to his place in it: on his feet between balls, like everyone returning to his mark (whoever is still
  // busy with the last ball goes there after it); only before any ball has been bowled are they simply stood there.
  // again: who has which place is decided afresh, for the shortest walks; else every man keeps his own.
  placeField(again) {
    const to = fieldAt(this.fieldKey, { spinner: this.keeperUp, powerplay: this.powerplay, you: !this.bowlerFields }), F = this.fielders;
    if (!this.at || (again && !this.started)) this.at = to.map((_, i) => i);
    else if (again) this.at = assign(F.slice(1, 1 + to.length).map((f) => f.pos), to);
    let moved = false;
    for (let i = 0; i < to.length; i++) {
      const p = to[this.at[i]], f = F[1 + i];
      f.name = p.name; f.close = p.close; f.cordon = p.cordon;
      if (this.sendTo(f, p.x, p.z)) moved = true;
    }
    return moved;
  }
  sendTo(f, x, z) {
    if (f.home.x === x && f.home.z === z) return false;
    f.home.set(x, 0, z);
    if (!this.started) { f.pos.copy(f.home); f.state = 'set'; f.target = null; f.speed = 0; f.vel.set(0, 0, 0); f.face = f.yaw = this.restFace(f); }
    else if (f.state === 'set' && (this.dead || this.hitT == null) && !this.keeperHold) { f.state = 'return'; f.target = null; }
    return true;
  }

  reset() {
    this.hitT = null;
    this.boundaryT = null;
    this.plan = null;
    this.dive = null;                                // who goes full length for it, or null (planDive: { f, t, x, z })
    this.stop = null;                                // ... and the dive itself, once he is off his feet (tryDive: { f, at, got, act, done })
    this.fumbled = false;                            // (a ball goes wrong once at the most: misfields)
    this.slip = null;                                // ... and is about to: { f, how, at }
    this.outcome = null;
    this.fielded = false;
    this.caught = false;
    this.boundary = null; this.boundaryAt = null; this.hitEnd = null;      // (hitEnd: where a hit was first fielded or caught, or went over the rope: { x, z })
    this.throw = null;
    this.ballOverride = null;
    this.message = '';
    this.dropped = false; this.putDown = -1;
    this.keeperHold = false; this.keeperMissed = null; this.keeperTookAt = null; this.shy = null; this.byes = this.offHim = false; this.fetchT0 = null;
    this.throwArrived = null;
    this.bowlEndReceiver = null;
    this.cover = { batting: null, bowling: null };   // who is covering each set of stumps
    this.backer = null;          // who is backing up behind the stumps being thrown to
    this.overthrow = null;       // { t, base, atThrow, count }: a throw has got away
    this.events = [];            // for the controller: { type: 'stumps' | 'overthrow' | 'fumble', end, t }
    this.lob = null;             // the ball tossed back once it is dead
    this.planT0 = null;          // the time the chase plan's sample times count from
    this.started = false;        // a ball has been bowled since the field was set
    this.dead = true;            // no ball in play (between balls)
    this.hurry = 0;              // s left for everyone to be back on his mark (0: no hurry)
    this.deadFor = 0;            // s since the ball went dead
    for (const f of this.fielders) {
      f.playerControlled = f.you = false;
      f.pos.copy(f.home); f.vel.set(0, 0, 0); f.state = 'set'; f.target = null; f.speed = 0; f.prevDist = Infinity;
      f.action = null; f.leap = null; f.out = false; f.runIn = null; f.coverEnd = null; f.backEnd = null; f.noGatherUntil = 0;
      f.huddleUntil = null; f.huddleCenter = false;
      f.face = f.yaw = this.restFace(f);
    }
  }

  // Which way a fielder standing at his mark faces: the batter (the keeper:
  // the bowler, down the pitch).
  restFace(f) {
    const p = f.pos;
    return f.keeper ? Math.atan2(-p.x * 0.3, BOWL_Z - p.z) : Math.atan2(0 - p.x, -1.0 - p.z);
  }

  // Next delivery: clear the ball's outcome but let fielders jog back to
  // their marks instead of teleporting.
  newBall() {
    this.hitT = null; this.boundaryT = null; this.plan = null; this.dive = null; this.stop = this.slip = null; this.fumbled = false; this.outcome = null; this.fielded = false; this.caught = false;
    this.boundary = null; this.boundaryAt = null; this.hitEnd = null; this.throw = null; this.ballOverride = null; this.message = ''; this.dropped = false; this.putDown = -1;
    this.keeperHold = false; this.keeperMissed = null; this.keeperTookAt = null; this.shy = null; this.byes = this.offHim = false; this.fetchT0 = null;
    this.throwArrived = null;
    this.cover = { batting: null, bowling: null }; this.backer = null; this.overthrow = null; this.events = []; this.planT0 = null; this.lob = null; this.hitPending = null;
    this.dead = true;
    for (const f of this.fielders) {
      f.playerControlled = f.you = false;
      f.prevDist = Infinity; f.action = null; f.leap = null; f.runIn = null; f.coverEnd = null; f.backEnd = null; f.noGatherUntil = 0;
      f.huddleUntil = null; f.huddleCenter = false;
      // Nobody is ever put back on his mark: whoever is away from it runs back
      // (flat out if it is a long way, see update()).
      // (the AI bowler, back in his own figure, is walking to his mark as himself)
      if (f.bowler && this.bowlerFields && !f.out) { f.state = 'set'; f.target = null; continue; }
      const far = hyp(f.pos.x - f.home.x, f.pos.z - f.home.z);
      if (far > 0.4) { f.state = 'return'; f.target = null; }
      else { f.state = 'set'; f.target = null; }
    }
  }

  // The ball is dead: whoever is not doing anything with it goes back to his
  // mark now (not when the next ball is about to be bowled). A man holding
  // the ball or in the middle of a throw / take finishes that first (see update()).
  ballDead() {
    this.dead = true;
    this.deadFor = 0;
  }
  // A wicket, the ball dead (and any review decided): the fielding side gets
  // together. The men near enough jog to `focus` (the catcher, the man who
  // broke the stumps, or the bowler) and stand round him for the high fives;
  // the ones in the deep come in part of the way and clap; then everyone jogs
  // back to his mark (goHome) and the next ball waits for them as always
  // (settled()). Visual only: nothing here happens while the ball is live.
  // focus {x, z}; center: index of the fielder at the middle (stays where he is), or -1; r: m from the
  // middle the ring stands (more round you, the bowler). budget: s the next ball is going to wait
  // anyway (the bowler walking back to his mark): a man only goes as far as he can and be back by then.
  celebrateWicket(t, focus, center = -1, r = HUDDLE_R, budget = HUDDLE_BUDGET) {
    if (!this.dead || !focus) return 0;
    const F = this.fielders, cand = [];
    // (they would take this long to get back anyway: whoever is furthest from his mark)
    let back = 0;
    for (const f of F) if (!f.bowler) back = Math.max(back, hyp(f.pos.x - f.home.x, f.pos.z - f.home.z) / 4.2 + 1.5);
    budget = Math.max(budget, back + HUDDLE_GRACE);
    F.forEach((f, i) => {
      // (not the bowler: his own figure walks back to his mark, the side comes to him on the way)
      if (f.playerControlled || f.bowler || i === center) return;
      cand.push({ f, d: hyp(f.pos.x - focus.x, f.pos.z - focus.z) });
    });
    cand.sort((a, b) => a.d - b.d);
    let inner = 0;
    const base = Math.atan2(-focus.x, PITCH.centerZ - focus.z);         // (the ring opens from the pitch side)
    for (const c of cand) {
      const f = c.f;
      f.huddleAt = f.huddleAt || new Vec3();
      f.huddleAt.set(focus.x, 0, focus.z);
      f.target = new Vec3();
      if (c.d <= HUDDLE_NEAR && inner < HUDDLE_MAX && huddleTrip(c.d) <= budget) {
        const a = base + (inner % 2 ? 1 : -1) * (0.6 + Math.floor(inner / 2) * 1.0) + (inner === 0 ? 0.6 : 0);
        f.target.set(focus.x + Math.sin(a) * r, 0, focus.z + Math.cos(a) * r);
        f.huddleInner = true; f.huddleMood = null;
        f.huddleUntil = t + Math.max(1.2, c.d / HUDDLE_JOG) + HUDDLE_HOLD;
        inner++;
      } else {
        let k = Math.min(0.3, HUDDLE_DEEP / Math.max(1, c.d));
        while (k > 0.05 && huddleTrip(c.d * k) > budget) k *= 0.8;
        f.target.set(f.pos.x + (focus.x - f.pos.x) * k, 0, f.pos.z + (focus.z - f.pos.z) * k);
        f.huddleInner = false; f.huddleMood = null;
        f.huddleUntil = t + c.d * k / 3.2 + HUDDLE_HOLD * 0.8;
      }
      f.state = 'huddle';
    }
    if (center >= 0) {
      const f = F[center];
      (f.huddleAt = f.huddleAt || new Vec3()).set(focus.x, 0, focus.z);
      f.huddleInner = true; f.huddleCenter = true;
      f.huddleUntil = t + Math.max(...cand.filter((c) => c.f.huddleInner).map((c) => c.f.huddleUntil - t), 1.5) + 0.2;
    }
    this.huddle = { focus: { x: focus.x, z: focus.z }, t0: t, center };
    return inner;
  }
  // A boundary, the ball dead: the men near where it went over walk a few
  // steps toward the rope after it, watching it, hands on head or hips
  // (FielderActor); then back to their marks as always. Visual only.
  reactBoundary(t) {
    const B = this.boundaryAt;
    if (!this.dead || !B) return 0;
    let n = 0;
    for (const f of this.fielders) {
      if (f.playerControlled || f.bowler || f.keeper || f.action || (f.state !== 'set' && f.state !== 'return' && f.state !== 'chase')) continue;
      const dx = B.x - f.pos.x, dz = B.z - f.pos.z, d = hyp(dx, dz);
      if (d > BOUNDARY_NEAR) continue;
      const step = Math.min(4, Math.max(0, d - 2));
      f.target = new Vec3(f.pos.x + dx / Math.max(d, 1e-3) * step, 0, f.pos.z + dz / Math.max(d, 1e-3) * step);
      (f.huddleAt = f.huddleAt || new Vec3()).set(B.x, 0, B.z);
      f.huddleInner = false; f.huddleMood = 'dejected'; f.huddleCenter = false;
      f.huddleUntil = t + 1.2 + step / 2.5;
      f.state = 'huddle';
      n++;
    }
    this.boundaryAt = null;
    return n;
  }
  // (once a frame while the ball is dead) Whoever has finished what he was
  // doing with the ball -- the throw, the take at the stumps, the catch and a
  // moment's celebration -- sets off back to his mark.
  goHome(dt, t) {
    this.deadFor = (this.deadFor || 0) + dt;
    for (let fi = 0; fi < this.fielders.length; fi++) {          // (every frame the ball is dead: no iterator)
      const f = this.fielders[fi];
      if (f.playerControlled || f.state === 'return') continue;
      // (standing still, nothing in hand: back to his mark if he is off it -- a ring fielder's walk-in, a man who pulled up where he was)
      if (f.state === 'set' && !f.action) {
        if (!(f.bowler && (!this.bowlerFields || !f.out)) && distGT(f.pos.x - f.home.x, f.pos.z - f.home.z, 0.4)) { f.state = 'return'; f.target = null; }
        continue;
      }
      if (f.bowler && (!this.bowlerFields || !f.out)) continue;
      const a = f.action, th = this.throw;
      const busy = a && (
        (a.type === 'throw' && t < a.t0 + 1.0)
        || (a.type === 'pickup')
        || (a.type === 'take' && (t < a.t0 + (a.relay ? 0.35 : 0.8) || (a.breakAt != null && t < a.breakAt + 0.7)))
        || (a.type === 'break' && t < a.at + 0.9)
        || ((a.type === 'catch' || a.type === 'keep' || a.type === 'kmiss') && (this.deadFor < 2.0 || t < a.t0 + 1.3)));
      if (busy || (th && th.f === f && !th.released) || (f.state === 'celebrate' && this.deadFor < 2.4)) continue;
      // (in the huddle until it breaks up; the man in the middle with the ball still tosses it back)
      const huddling = f.huddleUntil != null && t < f.huddleUntil && (f.state === 'huddle' || f.huddleCenter);
      // Holding the ball: he lobs it back toward the bowler first (nobody walks
      // about with it, and it never hangs in the air at a hidden hand).
      if (this.ballOverride && this.ballOverride.holder === fi && !this.lob && !(f.bowler && this.bowlerFields)) { if (this.deadFor >= LOB_AFTER) this.startLob(f, t); continue; }
      if (huddling) continue;
      f.huddleUntil = null; f.huddleCenter = false; f.huddleMood = null;
      f.action = null; f.leap = null; f.runIn = null; f.coverEnd = null; f.backEnd = null;
      if (distGT(f.pos.x - f.home.x, f.pos.z - f.home.z, 0.4)) { f.state = 'return'; f.target = null; }
      else { f.state = 'set'; f.target = null; }
    }
  }

  // The ball dead, the man holding it tosses it back: into the AI bowler's
  // hand (lobTarget, set by the controller: where his hand is), or, when you
  // bowl, rolled along the turf to just in front of your feet.
  // (The keeper does not throw it all the way himself: he tosses it to the
  // nearest man standing at his mark -- usually the slip -- who sends it on.)
  startLob(f, t) {
    const lt = this.lobTarget;
    let roll = !lt || !!lt.roll, relay = null;
    if (f.keeper && !roll) {
      let best = Infinity;
      for (const o of this.fielders) {
        if (o === f || o.bowler || o.keeper || o.playerControlled || o.state !== 'set' || o.action) continue;
        const d = hyp(o.pos.x - f.pos.x, o.pos.z - f.pos.z);
        if (d > 0.8 && d < RELAY_MAX && d < best) { best = d; relay = o; }
      }
    }
    const to = relay ? new Vec3(relay.pos.x, 1.2, relay.pos.z) : lt ? new Vec3(lt.x, roll ? this.cfg.ball.radius : lt.y, lt.z) : new Vec3(0.9, this.cfg.ball.radius, PITCH.bowlingStumpsZ + 1.5);
    if (relay) { roll = false; relay.face = Math.atan2(f.pos.x - relay.pos.x, f.pos.z - relay.pos.z); }
    const from = new Vec3(f.pos.x, 1.1, f.pos.z), d = hyp(to.x - from.x, to.z - from.z);
    this.lob = { from, to, roll, relay, tStart: t + 0.35, tArrive: t + 0.35 + Math.max(0.5, d / (roll ? 11 : 13)), arc: roll ? Math.min(1.5, 0.3 + d * 0.04) : Math.min(5, 0.6 + d * 0.16), bounce: roll ? 0.3 : 0 };
    f.action = { type: 'throw', t0: t + 0.35 - THROW.windup, quick: true };
    f.face = Math.atan2(to.x - f.pos.x, to.z - f.pos.z);
    this.lobFrom = f;
  }
  updateLob(t) {
    const L = this.lob;
    if (!L || !this.ballOverride) { this.lob = null; return; }
    if (t < L.tStart) return;                         // (still in his hand)
    if (!L.released) { L.released = true; this.ballOverride.holder = null; L.from.set(this.lobFrom.pos.x, 1.1, this.lobFrom.pos.z); }
    const k = clamp((t - L.tStart) / (L.tArrive - L.tStart), 0, 1);
    throwPoint(L, k, this.ballOverride.pos);
    // (relayed: in the next man's hands, and he sends it on; in the bowler's hand: gone into his own
    // figure; rolled to you: it lies at your feet until the next ball)
    if (L.relay && !L.caughtBy && t >= L.tArrive - 0.25) { L.caughtBy = true; L.relay.action = { type: 'take', t0: t, target: L.to.clone(), stumps: null, breakAt: null, relay: true }; }
    if (k >= 1) {
      if (L.relay) this.ballOverride.holder = this.fielders.indexOf(L.relay);
      else if (!L.roll) this.ballOverride = null;
      this.lob = null; this.lobFrom = null;
    }
  }

  // Everyone within this distance of their mark? (the bowler's own figure
  // looks after itself while the fielding bowler is not out)
  inPosition(tol = 2.5) {
    for (let i = 0; i < this.fielders.length; i++) { const f = this.fielders[i]; if (!((f.bowler && (!this.bowlerFields || !f.out)) || distLT(f.pos.x - f.home.x, f.pos.z - f.home.z, tol))) return false; }
    return true;
  }
  // …and standing still, facing the right way: ready for the bowler to run in.
  settled(tol = 0.6) {
    for (let i = 0; i < this.fielders.length; i++) {
      const f = this.fielders[i];
      if (!((f.bowler && (!this.bowlerFields || !f.out))
        || (distLT(f.pos.x - f.home.x, f.pos.z - f.home.z, tol) && f.speed < 0.3 && !f.action && f.state === 'set' && Math.abs(angDiff(f.yaw, this.restFace(f))) < 0.1))) return false;
    }
    return true;
  }

  // Ring fielders walk in a few paces as the bowler runs up.
  walkIn() {
    this.dead = false;           // the delivery has begun
    for (const f of this.fielders) {
      // (the AI bowler still out fielding the last ball -- the next one asked for at once, before he was
      // back: he is in his own figure on his mark now, running in; his fielding figure is hidden, states())
      if (f.bowler && this.bowlerFields && f.out) { f.out = false; f.state = 'set'; f.target = null; f.action = null; f.leap = null; f.speed = 0; f.vel.set(0, 0, 0); continue; }
      if (f.keeper || f.close || f.bowler || f.state !== 'set') continue;
      const dx = 0 - f.home.x, dz = -1.0 - f.home.z;
      const d = hyp(dx, dz);
      const step = d > 45 ? 2.2 : 3.2;
      f.state = 'walkin';
      f.target = new Vec3(f.home.x + (dx / d) * step, 0, f.home.z + (dz / d) * step);
    }
  }
  onRelease() {
    this.started = true; this.dead = false;
    for (const f of this.fielders) {
      if (f.state === 'walkin') f.state = 'set';
      // Still on his way back as the ball is bowled: he pulls up where he is
      // and gets set (only a man a long way from his mark keeps coming).
      else if (f.state === 'return' && !f.playerControlled && hyp(f.pos.x - f.home.x, f.pos.z - f.home.z) < RELEASE_SET) { f.state = 'set'; f.target = null; }
    }
  }

  // Time for a fielder to cover `dist` metres from standing (with accel).
  runTime(dist, reaction, v = this.cfg.field.sprintSpeed) { return reaction + sprintTime(dist, this.cfg.field, v); }

  // Called on the bat contact. ball = live BallState, pred = predict() result
  // from the contact (samples carry `t` relative to the hit).
  // byes: the ball was not hit — it beat the batter and the keeper — so there
  // is nothing to catch, the keeper does not chase it, and it is fielded
  // like any ball along the ground. offHim: it came off the batter instead (leg byes): nothing to catch either, but the
  // keeper has not been beaten, and goes after it like anybody else.
  onHit(ball, t, pred, { byes = false, offHim = false } = {}) {
    this.hitT = t;
    this.started = true; this.dead = false;
    this.byes = byes; this.offHim = byes && offHim;
    this.stop = this.slip = null; this.fumbled = false;
    for (const f of this.fielders) f.stopTried = false;
    if (byes) this.keeperHold = false;               // (his shy at the stumps has missed: the ball is loose)
    this.boundaryT = pred.boundary ? pred.boundary.t : null;
    const best = this.planChase(pred, t, { byes, offHim });
    // A backup fielder drifts toward the ball line.
    const samples = pred.samples;
    const end = samples[samples.length - 1];
    if (end) {
      let n = null, nd = Infinity;
      for (const f of this.fielders) {
        if (f.state !== 'set' || f.keeper || (f.bowler && !this.bowlerFields) || (this.keeperUp && f.cordon)) continue;
        const d = hyp(end.x - f.home.x, end.z - f.home.z);
        if (d < nd) { nd = d; n = f; }
      }
      // (where it will lie, somebody else picks it up: he comes no nearer than BACK_OFF)
      const k = best && best.dead ? clamp(BACK_OFF / Math.max(1e-3, nd), 0, 1) : 0;
      if (n && nd < 40) { n.state = 'backup'; n.target = new Vec3(end.x + (n.home.x - end.x) * k, 0, end.z + (n.home.z - end.z) * k); }
    }
    // A ball that has been hit never reaches the keeper: no leap or dive for it.
    const k = this.fielders[0];
    if ((!byes || offHim) && !this.keeperHold && !this.keeperMissed) { k.leap = null; if (k.state === 'gather') k.state = 'set'; }
    // The keeper and the bowler go to their stumps (from wherever they are),
    // or whoever is free if one of them is busy with the ball; someone backs
    // up behind the end the ball is likely to come to.
    this.cover = { batting: null, bowling: null };
    const side = (best ? best.x : end ? end.x : 1) < 0 ? -1 : 1;
    this.assignCovers(t, side);
    if (best && !best.airborne) this.assignBacker(this.nearerEnd(best.x, best.z), best.x, best.z, t);
  }

  // Send whoever gets to the ball first along the path `pred` (sample times
  // count from t0) after it; with nobody, the nearest man toward where it
  // crosses the rope. ground: the ball can no longer be caught (an
  // overthrow); exclude: a man who cannot go (he has just thrown it).
  // diver: who goes full length for it on its way (planDive), if anybody does: worked out here unless it is given.
  planChase(pred, t0, { byes = false, offHim = false, ground = false, exclude = null, react: extra = 0, diver = null } = {}) {
    const F = this.cfg.field;
    let best = null;
    const samples = pred.samples;
    const boundaryT = pred.boundary ? pred.boundary.t : Infinity;
    for (let fi = 0; fi < this.fielders.length; fi++) {
      const f = this.fielders[fi];
      if (f.bowler && !this.bowlerFields) continue;
      if (byes && !offHim && f.keeper && !ground) continue;
      if (f === exclude || f.playerControlled) continue;
      const react = (f.keeper || f.close ? F.keeperReaction : F.fielderReaction) + (byes && !ground ? 0.25 : 0) + (f.state === 'backstop' ? -0.15 : extra);
      // (when you bowl an edge is yours to take, and you are put where it comes: a chance as wide as catching.js deals them out, not only as far as he could throw himself)
      const yours = !this.bowlerFields && (f.keeper || f.close) ? this.cfg.catching.stretch : 0;
      for (let si = 0; si < samples.length; si++) {
        const s = samples[si];
        if (s.t > boundaryT) break;
        const airborne = !byes && !ground && s.bouncesSinceBat === 0;
        const reachable = airborne ? s.y <= F.catchHeightMax && s.y >= 0.05 : s.y <= 1.2;
        if (!reachable) continue;
        // (a keeper standing up, and the slips beside him, stay at the stumps for a ball pushed into the
        // ring: the dab at their feet and the edge are theirs, the push into the gap is the ring's to
        // field -- and a single)
        if ((f.keeper || f.cordon) && !ground && s.z < STUMPS_Z.batting - (this.keeperUp ? KEEPER_UP_FRONT : KEEPER_BACK_FRONT)) break;
        // (nor, standing back, does he or a slip go for a catch out in front of the wicket -- a leading
        // edge ballooning into the ring is the ring's: square and behind, it can be his)
        if ((f.keeper || f.cordon) && airborne && s.z < STUMPS_Z.batting - KEEPER_UP_FRONT) continue;
        const d = hyp(s.x - f.pos.x, s.z - f.pos.z);
        const reach = airborne ? this.catchReach(f, s.t, Math.max(yours, reaches(s.t - react) + DIVE.hopes)) : F.reach;
        const need = this.runTime(Math.max(0, d - reach), react);
        if (need <= s.t) {
          const cand = { fi, t: s.t, x: s.x, y: s.y, z: s.z, airborne, slack: s.t - need, dist: d, si, take: null };
          // (first there takes it; a ball that comes down out of the sky is reachable by several at the same
          // moment -- then the man with the most time under it calls, not whoever is first in the list: the
          // keeper does not run 13 m to square leg for a ballooned edge that square leg is standing under)
          if (!best || cand.t < best.t - 1e-6 || (cand.t <= best.t + 1e-6 && cand.slack > best.slack)) best = cand;
          break;
        }
      }
    }
    // A ball that will stop short of them all: whoever can be there first goes for it at once, at a run.
    const e = samples[samples.length - 1];
    if (!best && !pred.boundary && e && e.vx * e.vx + e.vz * e.vz < 0.1) {
      for (let fi = 0; fi < this.fielders.length; fi++) {
        const f = this.fielders[fi];
        if ((f.bowler && !this.bowlerFields) || (byes && !offHim && f.keeper && !ground) || f === exclude || f.playerControlled) continue;
        if ((f.keeper || f.cordon) && !ground && e.z < STUMPS_Z.batting - KEEPER_UP_FRONT) continue;       // (he is wanted at the stumps: the ring's, or the bowler's)
        const d = hyp(e.x - f.pos.x, e.z - f.pos.z), react = (f.keeper || f.close ? F.keeperReaction : F.softReaction) + (byes && !ground ? 0.25 : 0) + (f.state === 'backstop' ? -0.15 : extra);
        const pace = clamp(F.softSpeed + (d - F.softNear) * F.softMore, F.softSpeed, F.fielderSpeed), there = this.runTime(Math.max(0, d - F.reach), react, pace);
        if (!best || there < best.t) best = { fi, t: there, x: e.x, y: e.y, z: e.z, airborne: false, slack: 9, dist: d, si: samples.length - 1, take: null, dead: true, pace };
      }
      // (one that will lie beside the stumps: he goes up to them as for any ball, and picks it up from there; nobody else comes in over them, in his way)
      if (best && this.fielders[best.fi].keeper && !ground && hyp(e.x, e.z - STUMPS_Z.batting) < KEEPERS_OWN) best = null;
    }
    // A dive gets there (long) before anybody can on his feet: he goes for it, and the chase goes on behind him in case it beats him.
    if (!diver && !ground && !(best && (best.airborne || best.dead))) {
      diver = this.planDive(samples, best ? best.t : Infinity, boundaryT, byes);
      if (diver && best && this.fielders[best.fi] === diver.f) return this.planChase(pred, t0, { byes, offHim, exclude: diver.f, react: extra, diver });
    }
    this.dive = diver;
    this.plan = best;
    this.planT0 = t0;
    // (whoever was after the ball under an older plan leaves it to the new man)
    for (let fi = 0; fi < this.fielders.length; fi++) {
      const f = this.fielders[fi];
      if ((f.state === 'chase' || f.state === 'gather') && !(best && best.fi === fi) && this.hitT != null) { f.state = 'set'; f.target = null; }
    }
    if (best) {
      const f = this.fielders[best.fi];
      f.state = 'chase';
      f.target = new Vec3(best.x, 0, best.z);
      f.coverEnd = null; f.backEnd = null;
      // A catch he has time to judge: he goes to where it will come down to his hands (moveOne then decides
      // whether he can be there and still in time, or must run through it).
      if (best.airborne && best.t >= UNDER_HANG) {
        best.take = this.takeSpot(samples, best.si, boundaryT);
        if (best.take) f.target.set(best.take.sx, 0, best.take.sz);
      }
    } else if (pred.boundary) {
      const p = pred.boundary.pos;
      let n = null, nd = Infinity;
      for (const f of this.fielders) { if ((f.bowler && !this.bowlerFields) || f === exclude || f.playerControlled || (diver && f === diver.f)) continue; const d = hyp(p.x - f.pos.x, p.z - f.pos.z); if (d < nd) { nd = d; n = f; } }
      if (n) { n.state = 'chase'; n.target = new Vec3(p.x, 0, p.z); n.coverEnd = null; n.backEnd = null; }
    }
    if (diver) {
      // (he runs to where he will take off: a dive short of its line)
      const f = diver.f, dx = diver.x - f.pos.x, dz = diver.z - f.pos.z, d = Math.max(1e-3, hyp(dx, dz)), k = Math.max(0, d - DIVE.reach + 0.35) / d;
      f.state = 'chase'; f.target = new Vec3(f.pos.x + dx * k, 0, f.pos.z + dz * k); f.coverEnd = null; f.backEnd = null;
    }
    return best;
  }
  // Who gets to it with a dive, sooner than `soonest` (s: anybody, on his feet) and before it is over the rope (diving.js divePlan). The keeper has his own
  // (keeperTrack); at the stumps nobody goes full length into a batter.
  planDive(samples, soonest, till, byes) {
    const F = this.cfg.field, men = this.fielders.filter((f) => !f.keeper && !(f.bowler && !this.bowlerFields) && !f.playerControlled && !(this.keeperUp && f.cordon));
    return divePlan(samples, men, (d, f) => this.runTime(d, (f.close ? F.keeperReaction : DIVE.react) + (byes ? 0.25 : 0)), soonest, till);
  }

  // Where a ball still in the air from samples[i0] comes down through TAKE_Y (or, flatter, the lowest it is
  // before it lands), and where a man stands to take it there: { t, x, y, z, sx, sz } or null (it is over
  // the rope by then, or comes down there out of his reach).
  takeSpot(samples, i0, boundaryT) {
    let k = -1;
    for (let i = i0; i < samples.length; i++) {
      const s = samples[i];
      if (s.bouncesSinceBat > 0 || s.t > boundaryT) break;
      k = i;
      if (s.vy < 0 && s.y <= TAKE_Y) break;
    }
    if (k < 0) return null;
    const s = samples[k], hv = hyp(s.vx, s.vz);
    if (s.y < 0.3 || s.y > this.cfg.field.catchHeightMax) return null;
    const ux = hv > 0.5 ? s.vx / hv : 0, uz = hv > 0.5 ? s.vz / hv : 0;
    const sx = s.x + ux * STAND_BACK, sz = s.z + uz * STAND_BACK;
    if (groundDistance(sx, sz) > this.cfg.field.boundaryRadius - 0.6) return null;
    // (facing back up its line: the way it comes from)
    const face = hv > 0.5 ? Math.atan2(-ux, -uz) : Math.atan2(-sx, -sz);
    return { t: s.t, x: s.x, y: s.y, z: s.z, sx, sz, face };
  }
  // A ball he is after to pick up: on the ground, or off the bounce (not one he goes to catch, nor a delivery on its way to the keeper).
  isFielding(f, ball) {
    return !!ball && (f.state === 'chase' || f.state === 'gather') && !f.playerControlled && (!f.keeper || (this.hitT != null && !gloves(f))) && !(airborne(ball) && (!this.plan || this.plan.airborne));
  }
  // The man under a catch he has judged (planChase's take), or null.
  underTake(f) {
    const p = this.plan;
    return p && p.take && f.state === 'chase' && !this.fielded && !this.dropped && this.fielders[p.fi] === f ? p.take : null;
  }
  // His pace going to it: in time to get still under it (UNDER_SPARE s before it comes down, or as much of
  // that as there is), pulling up at UNDER_DEC; flat out through it when even that cannot get him there.
  underPace(f, tk, d, t, maxV) {
    const F = this.cfg.field;
    const left = (this.planT0 ?? t) + tk.t - t;
    const v0 = Math.max(0, f.speed);
    if (d < UNDER_NEAR && v0 < 1.0) return 0;
    const brake = Math.sqrt(0.36 + 2 * UNDER_DEC * Math.max(0, d - UNDER_NEAR));          // (a steady pull-up, down to a walk at UNDER_NEAR)
    if (stopTime(d, v0, maxV, F.fielderAccel, UNDER_DEC) > left) return d < F.reach ? Math.min(maxV, brake) : maxV;     // (late: he runs through it; his hands make up a last step)
    // (the steadiest pace that has him there, turned to face it and still UNDER_SPARE s ahead of it: bisected
    // on stopTime; a man running back with it over his head has to turn round when he gets there)
    const runYaw = d > 1 ? Math.atan2(tk.sx - f.pos.x, tk.sz - f.pos.z) : f.yaw;
    const spare = left - UNDER_SPARE - Math.abs(angDiff(runYaw, tk.face)) / TURN_STILL;
    let lo = Math.min(maxV, 2.4), hi = Math.min(maxV, Math.max(F.fielderSpeed, v0));
    if (stopTime(d, v0, hi, F.fielderAccel, UNDER_DEC) > spare) return Math.min(maxV, brake);
    if (stopTime(d, v0, lo, F.fielderAccel, UNDER_DEC) > spare) {
      for (let i = 0; i < 8; i++) { const m = 0.5 * (lo + hi); if (stopTime(d, v0, m, F.fielderAccel, UNDER_DEC) > spare) lo = m; else hi = m; }
      lo = hi;
    }
    return Math.min(lo, brake);
  }

  // The judged catch's spot, read again off the ball itself as it comes down (its last 1.5 s): the predicted
  // path is a little off the real one (a ball meant for his hands came down on his chest); he shuffles to it.
  refineTake(ball, t, dt) {
    const p = this.plan, tk = p && p.take;
    if (!tk || this.fielded || this.dropped || !airborne(ball) || ball.vel.y >= 0 || ball.pos.y <= TAKE_Y) return;
    const g = this.cfg.physics.gravity, vy = ball.vel.y, h = ball.pos.y - TAKE_Y;
    const tau = (vy + Math.sqrt(vy * vy + 2 * g * h)) / g;
    if (tau > 1.5) return;
    const hv = hyp(ball.vel.x, ball.vel.z);
    tk.x = ball.pos.x + ball.vel.x * tau; tk.z = ball.pos.z + ball.vel.z * tau; tk.y = TAKE_Y;
    tk.t = t + tau - (this.planT0 ?? t);
    // (his spot moves to it at a shuffle's pace -- 0.5 m/s -- not at once: he is already pulling up)
    const nx = hv > 0.5 ? tk.x + ball.vel.x / hv * STAND_BACK : tk.x, nz = hv > 0.5 ? tk.z + ball.vel.z / hv * STAND_BACK : tk.z;
    const ex = nx - tk.sx, ez = nz - tk.sz, e = hyp(ex, ez), st = 0.5 * dt;
    if (e > st) { tk.sx += ex / e * st; tk.sz += ez / e * st; } else { tk.sx = nx; tk.sz = nz; }
    const f = this.fielders[p.fi];
    if (f.state === 'chase' && f.target) f.target.set(tk.sx, 0, tk.sz);
  }

  // Still under the catch he has judged (UNDER_AT of his spot, nearly stopped).
  isUnder(f) {
    const tk = this.underTake(f);
    return !!tk && f.speed < 1.0 && distLT(f.pos.x - tk.sx, f.pos.z - tk.sz, UNDER_AT);
  }

  // A man running to his spot behind the stumps comes round behind them (or
  // round the side of them from in front), never across the face of the
  // wicket where the batter is coming in.
  coverWay(f, spot) {
    const sz = STUMPS_Z[f.coverEnd], back = f.coverEnd === 'batting' ? 1 : -1, side = spot.x < 0 ? -1 : 1;
    if (distLT(f.pos.x - spot.x, f.pos.z - spot.z, 0.9)) return spot;
    const inFront = (f.pos.z - sz) * back < 0.2;
    const w = f._way || (f._way = new Vec3());
    if (inFront && Math.abs(f.pos.x) < 1.3) return w.set(side * 1.35, 0, sz + back * 0.3);
    // (does the straight line pass close by the stumps?)
    const dx = spot.x - f.pos.x, dz = spot.z - f.pos.z, L = hyp(dx, dz) || 1;
    const u = clamp(((0 - f.pos.x) * dx + (sz - f.pos.z) * dz) / (L * L), 0, 1);
    const cx = f.pos.x + dx * u, cz = f.pos.z + dz * u;
    if (distLT(cx, cz - sz, 0.85)) return w.set(side * 0.85, 0, sz + back * 1.05);
    return spot;
  }

  nearerEnd(x, z) { return hyp(x, z - STUMPS_Z.batting) <= hyp(x, z - STUMPS_Z.bowling) ? 'batting' : 'bowling'; }

  // Is he tied up with the ball (chasing it, holding it, throwing it, in a
  // catch or a dive he has not got up from)?
  busyWithBall(f, t) {
    if (!f || f.playerControlled || f.state === 'chase' || f.state === 'gather' || f.state === 'throwing' || f.state === 'celebrate') return true;
    if (this.throw && this.throw.f === f && !this.throw.released) return true;
    if (this.ballOverride && this.ballOverride.holder === this.fielders.indexOf(f)) return true;
    const a = f.action;
    if (a && ((a.type === 'catch' && t - a.t0 < 1.0) || (a.type === 'kmiss' && t - a.t0 < 0.9) || (a.type === 'keep' && this.keeperHold))) return true;
    return false;
  }

  // Who covers each set of stumps while the ball is in play: the keeper his
  // own, the AI bowler his, from wherever they are; if one of them is busy
  // with the ball, the nearest man who is free. They sprint there (round
  // everyone in the way) and wait just behind the stumps, facing the ball.
  // side: the side of the pitch the throw will come from (+1 / -1).
  // (every frame the ball is in play: methods, not closures; the spots it
  // only measures to are worked out into scratch, not made new each time)
  assignCovers(t, side = null) {
    const F = this.fielders, k = F[0], bw = this.bowlerFields ? F[F.length - 1] : null;
    const bat = this.pickCover('batting', k, null, t);
    // (when you bowl, those stumps are yours: nobody comes to stand by you -- DECISIONS V4;
    // a throw there is at the stumps, with a man backing up behind them)
    const bowl = this.bowlerFields ? this.pickCover('bowling', bw, bat, t) : null;
    this.placeCover('batting', bat, side);
    this.placeCover('bowling', bowl, side);
    // The keeper (or the AI bowler) free again but not the man over his stumps
    // (someone took them while he was busy): he comes back to them all the same,
    // to the other side, and takes them over once he is there.
    this.ownStumps('batting', k, bat, bowl, t);
    this.ownStumps('bowling', bw, bat, bowl, t);
    this.bowlEndReceiver = this.cover.bowling;
  }
  // Busy with the ball, for covering (assignCovers): a man holding it at his stumps is not.
  coverBusy(f, t) { return this.busyWithBall(f, t) && !(f && f.coverEnd && this.ballOverride && this.ballOverride.holder === this.fielders.indexOf(f)); }
  // Who covers the stumps at `end`: pref (the keeper / the AI bowler) if he is free, not `taken` (the other end's man).
  pickCover(end, pref, taken, t) {
    const F = this.fielders, th = this.throw;
    // (a throw on its way to him: he stays the man at those stumps until it gets there)
    if (th && th.released && !th.done && th.end === end && th.receiverF && th.receiverF !== taken) return th.receiverF;
    const cur = this.cover[end];
    const curOk = cur && cur !== taken && !this.coverBusy(cur, t);
    if (pref && !this.coverBusy(pref, t) && pref !== taken) {
      // (the man over the stumps keeps them until the keeper / bowler would be there sooner)
      if (!curOk || cur === pref) return pref;
      const spot = receiverSpotInto(end, cur.coverSide || 1, _spot);
      return this.etaTo(pref, spot) <= this.etaTo(cur, spot) ? pref : cur;
    }
    if (curOk) return cur;                                    // (keeps whoever is on his way)
    const spot = receiverSpotInto(end, 1, _spot);
    let n = null, nd = Infinity;
    for (let i = 0; i < F.length; i++) {
      const f = F[i];
      if (f === taken || f === pref || f.keeper || f.bowler || this.coverBusy(f, t)) continue;
      const d = hyp(f.pos.x - spot.x, f.pos.z - spot.z) + (f.state === 'backstop' ? 12 : 0);
      if (d < nd) { nd = d; n = f; }
    }
    return n;
  }
  // Which side of the stumps at `end` the man covering them waits (side: the throw's, else his own).
  coverSideOf(end, side) {
    let s = side != null ? side : (this.cover[end] && this.cover[end].coverSide) || 1;
    // (never into the player's space: he may be standing at those stumps)
    const ko = this.keepOut;
    if (ko) {
      const ds = spotFrom(end, s, ko);
      if (ds < ko.r + 0.15 && spotFrom(end, -s, ko) > spotFrom(end, s, ko) + 0.05) s = -s;
    }
    return s;
  }
  // f is the man for the stumps at `end` (null: nobody); whoever had them and is still on his way goes back.
  placeCover(end, f, side) {
    const old = this.cover[end];
    if (old && old !== f && old.coverEnd === end && old.state === 'stumps') { old.state = 'return'; old.target = null; old.coverEnd = null; }
    this.cover[end] = f;
    if (!f) return;
    if (f.state === 'backstop' && this.backer === f) this.backer = null;
    const s = this.coverSideOf(end, side);
    const taking = f.action && (f.action.type === 'take' || f.action.type === 'break');
    if (taking) { f.coverEnd = end; return; }
    if (f.state !== 'stumps' || f.coverEnd !== end || f.coverSide !== s) {
      f.state = 'stumps'; f.coverEnd = end; f.coverSide = s; f.backEnd = null;
      f.target = receiverSpot(end, s);
    }
  }
  ownStumps(end, own, bat, bowl, t) {
    if (!own || this.cover[end] === own || own === bat || own === bowl || this.coverBusy(own, t) || !this.cover[end]) return;
    if (own.action && (own.action.type === 'take' || own.action.type === 'break')) return;
    const s = -(this.cover[end].coverSide || 1);
    if (own.state !== 'stumps' || own.coverEnd !== end || own.coverSide !== s) { own.state = 'stumps'; own.coverEnd = end; own.coverSide = s; own.backEnd = null; own.target = receiverSpot(end, s); }
  }

  // One fielder backs up behind the stumps at `end`, in line with a throw
  // from (fx, fz), THROW.backDist beyond them (inside the rope), to stop a
  // throw that gets past.
  assignBacker(end, fx, fz, t) {
    const sz = STUMPS_Z[end];
    let ux = -fx, uz = sz - fz;
    const d = hyp(ux, uz);
    if (d < 4) return;                              // (thrown from right by the stumps: nothing to back up)
    ux /= d; uz /= d;
    let bx = ux * THROW.backDist, bz = sz + uz * THROW.backDist;
    const lim = this.cfg.field.boundaryRadius - 6, gd = groundDistance(bx, bz);
    if (gd > lim) { const k = lim / gd; bx *= k; bz = PITCH.centerZ + (bz - PITCH.centerZ) * k; }
    const spot = new Vec3(bx, 0, bz);
    const cur = this.backer;
    const usable = (f) => f && !f.keeper && !f.bowler && !this.busyWithBall(f, t) && f !== this.cover.batting && f !== this.cover.bowling;
    let n = null, nd = Infinity;
    for (const f of this.fielders) {
      if (!usable(f)) continue;
      const dd = hyp(f.pos.x - spot.x, f.pos.z - spot.z) - (f === cur ? 4 : 0);
      if (dd < nd) { nd = dd; n = f; }
    }
    if (cur && cur !== n && cur.state === 'backstop') { cur.state = 'return'; cur.target = null; cur.backEnd = null; }
    this.backer = n && nd < 40 ? n : null;
    if (this.backer) { n.state = 'backstop'; n.target = spot; n.backEnd = end; n.coverEnd = null; }
  }

  onBoundary(e) {
    if (this.fielded || this.outcome || (this.dead && this.started)) return;
    if (this.overthrow) {
      // Overthrows to the rope (Law 19.8): four, plus the runs completed and the
      // one in progress if the batters had crossed when the throw was made.
      const s = boundaryOverthrowRuns(this.overthrow.atThrow || {}, 4);
      this.boundary = 4;
      this.outcome = { kind: 'boundary', runs: s.runs, overthrows: s.overthrows, ran: s.ran, crossed: !!(this.overthrow.atThrow && this.overthrow.atThrow.crossed) };
      this.message = `${s.ran ? s.ran + ' + ' : ''}4 overthrows`;
      return;
    }
    this.boundary = e.onFull && !this.byes ? 6 : 4;
    if (e.pos) this.boundaryAt = this.hitEnd = { x: e.pos.x, z: e.pos.z };       // (where it went over: the nearest men turn to watch it, reactBoundary)
    this.outcome = { kind: 'boundary', runs: this.boundary };
    this.message = this.boundary === 6 ? 'SIX' : 'FOUR';
  }

  // ------------------------------------------------------------- the keeper
  // The keeper only ever has the ball if he physically gets a glove to it.
  // While a delivery is on its way he moves across with its line (keeperTrack);
  // as it reaches him keeperTry() decides, from where the ball and he actually
  // are, whether it is a regulation take, a leap, a dive — or out of reach, in
  // which case it carries on (byes).
  keeperTrack(ball, t) {
    const k = this.fielders[0];
    if (this.keeperHold || this.keeperMissed || ball.vel.z < 1) return;
    const dt = (k.pos.z - ball.pos.z) / ball.vel.z;
    if (dt < 0 || (ball.bounces === 0 && ball.pos.z < -6)) return;        // wait for it to pitch (or to be nearly on him)
    const x = ball.pos.x + ball.vel.x * dt;
    const y = Math.max(0.05, ball.pos.y + ball.vel.y * dt - 0.5 * this.cfg.physics.gravity * dt * dt);
    k.state = 'gather';
    k.target = new Vec3(clamp(x, -2.4, 2.4), 0, k.home.z);
    // What he will have to do when it gets there (the figure times its jump or dive from this).
    const K = this.cfg.keeper, adx = Math.max(0, Math.abs(x - k.pos.x) - this.cfg.field.fielderSpeed * 0.6 * dt);   // what is left after he has moved across
    const how = y > K.standHigh ? 'leap' : adx > K.reach ? 'dive' : 'take';
    k.leap = { t: t + dt, how, x, y, side: x >= k.pos.x ? 1 : -1, done: false };
  }

  // Returns 'take' | 'miss' | null (not there yet / already decided).
  keeperTry(ball, t) {
    const k = this.fielders[0], K = this.cfg.keeper;
    if (this.keeperHold || this.keeperMissed) return null;
    if (ball.pos.z < k.pos.z - 0.3) return null;
    const dx = ball.pos.x - k.pos.x, adx = Math.abs(dx), y = ball.pos.y;
    let how = null;
    if (adx <= K.reach && y <= K.standHigh) how = 'take';
    else if (adx <= K.reach + 0.2 && y <= K.jumpHigh) how = 'leap';
    else if (adx <= K.diveReach && y <= K.diveHigh) how = 'dive';
    const side = dx >= 0 ? 1 : -1;
    const target = new Vec3(ball.pos.x, ball.pos.y, ball.pos.z);
    if (how) {
      this.keeperHold = true;
      this.keeperTookAt = t;
      this.keeperHow = how;
      k.leap = { t, how, x: ball.pos.x, y, side, done: true, reach: Math.max(0, adx - 0.3) };
      k.action = { type: 'keep', t0: t, target, hold: true, how, side };
      k.state = 'set';
      this.ballOverride = { pos: target.clone(), holder: 0 };
      return 'take';
    }
    // Out of reach: he goes for it anyway and it beats him.
    const tried = y > K.standHigh ? 'leap' : 'dive';
    this.keeperMissed = { t, how: tried, x: ball.pos.x, y };
    k.leap = { t, how: tried, x: ball.pos.x, y: Math.min(y, K.jumpHigh), side, done: true, missed: true, reach: Math.min(K.diveReach, adx) - 0.3 };
    k.action = { type: 'kmiss', t0: t, target, how: tried, side };
    k.state = 'set';
    return 'miss';
  }

  // An unhit delivery that has died short of him (or beside him, out of the
  // way of his gloves): he walks up and picks it up, so the ball is dead in his
  // hands (and a batter out of his ground can still be stumped). Returns
  // 'take' once he has it, else null (on his way).
  keeperFetch(ball, t) {
    const k = this.fielders[0];
    if (this.keeperHold || this.keeperMissed) return null;
    const dx = ball.pos.x - k.pos.x, dz = ball.pos.z - k.pos.z;
    if (hyp(dx, dz) <= FETCH_REACH || (this.fetchT0 != null && t - this.fetchT0 > FETCH_GIVEUP)) {
      const target = new Vec3(ball.pos.x, Math.max(ball.pos.y, 0.05), ball.pos.z);
      this.keeperHold = true;
      this.keeperTookAt = t;
      this.keeperHow = 'take';
      this.fetchT0 = null;
      k.leap = null;
      k.action = { type: 'keep', t0: t, target, hold: true, how: 'take', side: dx >= 0 ? 1 : -1 };
      k.state = 'set';
      k.vel.set(0, 0, 0); k.speed = 0;
      this.ballOverride = { pos: target.clone(), holder: 0 };
      return 'take';
    }
    if (this.fetchT0 == null) this.fetchT0 = t;
    // (stand just behind it, on the stumps' side)
    const back = ball.pos.z > PITCH.battingStumpsZ ? 0.35 : -0.35;
    k.state = 'gather'; k.leap = null;
    k.target = new Vec3(ball.pos.x, 0, ball.pos.z + (Math.abs(ball.pos.x) < 0.5 && Math.abs(ball.pos.z - PITCH.battingStumpsZ) < 0.6 ? back : 0.35));
    return null;
  }

  // Legacy entry points (the keeper used to be handed the ball).
  keeperTakes(ball) { this.keeperTrack(ball, 0); }
  keeperCollect(ball, t) { return this.keeperTry(ball, t); }

  // With the ball in his gloves and the batter out of his ground, the keeper
  // goes for the wicket. Standing up he whips the bails off; standing back he
  // shies at the stumps (and can miss). Returns the time the wicket is broken
  // (or the throw arrives).
  keeperAttack(t, rng = this.rng, hitChance = 0.5) {
    const k = this.fielders[0], K = this.cfg.keeper;
    if (!this.keeperHold) return null;
    const dist = hyp(k.pos.x, k.pos.z - PITCH.battingStumpsZ);
    const slow = this.keeperHow === 'take' ? 0 : K.diveRecover;
    const t0 = Math.max(t, (this.keeperTookAt ?? t) + slow);
    if (dist < 1.6) {
      const at = Math.max(t0, this.keeperTookAt + K.breakTime);
      this.keeperBreak(t, at);
      this.attack = { kind: 'break', at, hit: true };
    } else {
      const tStart = Math.max(t0, this.keeperTookAt + K.shyTime), at = tStart + dist / K.shySpeed;
      const hit = rng() < hitChance;
      const from = new Vec3(k.pos.x, 0.75, k.pos.z - 0.3);
      const to = hit ? new Vec3((rng() - 0.5) * 0.12, 0.3 + rng() * 0.3, PITCH.battingStumpsZ + 0.03) : new Vec3((rng() < 0.5 ? -1 : 1) * (0.22 + rng() * 0.35), 0.25, PITCH.battingStumpsZ - 0.6);
      this.shy = { from, to, tStart, at, hit };
      k.action = { type: 'throw', t0: tStart - 0.465, quick: true };
      k.face = Math.atan2(-k.pos.x, PITCH.battingStumpsZ - k.pos.z);
      this.attack = { kind: 'shy', at, hit };
    }
    return this.attack.at;
  }

  // Stumping: the keeper (ball in the gloves) takes the bails off at time `at`.
  keeperBreak(t, at) {
    const k = this.fielders[0];
    k.state = 'set';
    k.action = { type: 'break', t0: t, at, stumps: new Vec3(0, 0.72, PITCH.battingStumpsZ), from: k.pos.clone() };
    if (hyp(k.pos.x, k.pos.z - PITCH.battingStumpsZ) > 0.05) k.face = Math.atan2(-k.pos.x, PITCH.battingStumpsZ - k.pos.z);
    if (this.ballOverride) this.ballOverride.holder = 0;
  }

  // The keeper's shy has missed: the ball runs on past the stumps as a live
  // ball (byes, and overthrows), from where it got to.
  shyMissed(world, t) {
    const s = this.shy;
    if (!s || s.missed) return;
    s.missed = true;
    const T = Math.max(0.05, s.at - s.tStart);
    const vel = new Vec3((s.to.x - s.from.x) / T, -0.8, (s.to.z - s.from.z) / T).scale(THROW.carry);
    this.tally.throws++; this.tally.direct++; this.tally.missed++;
    const fake = { f: this.fielders[0], end: 'batting', atThrow: { completed: 0, crossed: false } };
    this.throw = fake;
    this.byes = true;                                // (the ball was not hit: whatever they run now is byes)
    this.relaunch(world, s.to, vel, t, 'miss');
  }

  // The keeper's under-arm throw at the stumps, in flight.
  updateShy(t) {
    const s = this.shy;
    if (!s || !this.ballOverride || t < s.tStart) return;
    const k = clamp((t - s.tStart) / (s.at - s.tStart), 0, 1);
    this.ballOverride.holder = null;
    this.ballOverride.pos.set(s.from.x + (s.to.x - s.from.x) * k, s.from.y + (s.to.y - s.from.y) * k + Math.sin(Math.PI * k) * 0.18, s.from.z + (s.to.z - s.from.z) * k);
  }

  // Whoever is waiting at that end for the throw (null: nobody there).
  receiverAt(end) {
    const f = this.cover[end] || (end === 'batting' ? this.fielders[0] : this.bowlEndReceiver);
    if (!f) return null;
    const sz = end === 'batting' ? PITCH.battingStumpsZ + 0.6 : PITCH.bowlingStumpsZ - 0.6;
    return hyp(f.pos.x, f.pos.z - sz) < 2.5 ? f : null;
  }

  // Seconds for `f` to get to `spot` from where he is.
  etaTo(f, spot) {
    const d = hyp(f.pos.x - spot.x, f.pos.z - spot.z);
    return d < 0.7 ? 0 : this.runTime(d - 0.5, f.speed > 2 ? 0 : 0.25);
  }

  // Seconds until the man covering `end` is over the stumps (0: there; Infinity: nobody).
  coverEta(end) {
    const f = this.cover[end];
    if (!f) return Infinity;
    const spot = this.clearGoal(f.target && f.coverEnd === end ? f.target : receiverSpot(end, 1), f, this.keepOut);
    const d = hyp(f.pos.x - spot.x, f.pos.z - spot.z);
    if (d < 0.7) return 0;
    return this.runTime(d - 0.5, f.speed > 2 ? 0 : 0.25) * (f.speed > 2 ? 0.85 : 1);
  }

  // Send whoever waits at `end` to the throw side of the stumps.
  setReceiverSide(end, fromX) {
    const f = this.receiverAt(end);
    if (!f || f.playerControlled || f.state === 'throwing' || (f.action && f.action.type === 'take')) return;
    f.state = 'stumps';
    f.target = receiverSpot(end, fromX < 0 ? -1 : 1);
  }

  result() { return this.outcome; }

  // Fill the frame's shared obstacle slots (see _obs); returns the first free slot.
  staticObstacles() {
    const ko = this.keepOut, ob = this.obstacles;
    if (ko) { _koObs.x = ko.x; _koObs.z = ko.z; _koObs.r = ko.path ?? ko.r; }
    let n = 1;
    if (ob) for (let i = 0; i < ob.length; i++) { const o = ob[i], q = pooledObs(n); q.x = o.x; q.z = o.z; q.r = o.r ?? 0.8; q.keepRight = false; _obs[n++] = q; }
    for (let i = 0; i < STUMPS.length; i++) { const q = pooledObs(n); q.x = STUMPS[i].x; q.z = STUMPS[i].z; q.r = STUMP_CLEAR; q.keepRight = false; _obs[n++] = q; }
    return n;
  }

  // One fielder's step (update()), in two halves: where he is going, then
  // how he moves (dt and t in _step; what the first half works out handed on
  // there too). Two methods because the optimiser's inlining budget is per
  // function, and every small helper they call -- hypot, the distance tests,
  // angDiff -- must be inlined or the call boxes its numbers, every time.
  moveOne(f, watch) {
    const F = this.cfg.field, FF = this.fielders, dt = _step[0], t = _step[1];
    if (f.action !== null && f.action.lead > 0 && t < doneAt(f.action)) { this.diving(f, f.action, watch); return; }
    if (f.you) return;
    let goal = null, maxV = F.sprintSpeed;
    if (f.state === 'chase' || f.state === 'backup' || f.state === 'stumps' || f.state === 'gather' || f.state === 'walkin' || f.state === 'backstop' || f.state === 'huddle') goal = f.target;
    else if (f.state === 'return') goal = f.home;
    else if (f.state === 'throwing' && f.runIn) goal = f.runIn;           // (running the ball in)
    if (f.state === 'backup') maxV *= 0.7;
    const soft = f.state === 'chase' && this.plan !== null && this.plan.dead === true && FF[this.plan.fi] === f;       // (in to a ball that will have stopped)
    if (soft) maxV = this.plan.pace;
    if (f.state === 'walkin') maxV = 1.6;
    if (f.state === 'huddle') maxV = f.huddleInner ? HUDDLE_JOG : 3.2;
    if (f.keeper && f.state === 'gather' && this.fetchT0 != null) maxV = 3.5;       // (walking up to a dead ball: brisk, no sprint)
    if (f.state === 'throwing') maxV = 5.0;
    const urgent = f.state === 'chase' || f.state === 'gather' || f.state === 'backup' || f.state === 'stumps' || f.state === 'backstop';
    let want = 0, ux = 0, uz = 0, d = 0;
    if (goal && f.state === 'stumps' && f.coverEnd) goal = this.coverWay(f, goal);
    if (goal) {
      // Never aim into the player or the stumps; go round the player.
      const ko = this.keepOut && !(f.bowler && !this.bowlerFields) && !f.playerControlled ? this.keepOut : null;
      goal = this.clearGoal(goal, f, ko);
      const dx = goal.x - f.pos.x, dz = goal.z - f.pos.z;
      d = hyp(dx, dz);
      if (f.state === 'return') {
        // Back to his mark: a jog; a run when it is a long way or the bowler is waiting.
        maxV = d > 14 ? F.fielderSpeed : d > 5 ? 4.6 : d > BACKPEDAL ? 3.4 : STEP_BACK;
        if (this.hurry > 0) maxV = Math.max(maxV, Math.min(F.fielderSpeed, d / Math.max(0.4, this.hurry - 0.6)));
      }
      const goes = this.dive !== null && this.dive.f === f && f.state === 'chase';        // (he will go full length for it)
      const react = f.keeper || f.close ? F.keeperReaction : soft ? F.softReaction : goes ? DIVE.react : F.fielderReaction;
      const moving = this.hitT == null || t - this.hitT > react || f.state === 'return' || f.state === 'gather';
      if (d > ARRIVE && moving) {
        // Round the player, the umpires, the batters, the stumps and the other fielders.
        if (this.nStatic < 0) this.nStatic = this.staticObstacles();
        _obs[0] = ko ? _koObs : null;
        let n = this.nStatic;
        for (let j = 0; j < FF.length; j++) {
          const o = FF[j];
          if (o !== f && !(o.bowler && (!this.bowlerFields || !o.out)) && distLT(o.pos.x - f.pos.x, o.pos.z - f.pos.z, 4)) {
            const q = pooledObs(n); q.x = o.pos.x; q.z = o.pos.z; q.r = 0.65 + (o.keeper || f.keeper ? KEEPER_PADS : 0); q.keepRight = true; _obs[n++] = q;
          }
        }
        const u = steerAmongN(f.pos, goal, _obs, n, _dir);
        ux = u.x; uz = u.z;
        // (pulling up as he gets there; a man after the ball runs through it)
        want = urgent && f.state !== 'stumps' && f.state !== 'backstop' ? maxV : Math.min(maxV, Math.sqrt(2 * BRAKE * Math.max(0, d - ARRIVE)) + 0.25);
        // (under a catch he has judged: there in time and still, if he can)
        const tk = f.state === 'chase' ? this.underTake(f) : null;
        if (tk) want = this.underPace(f, tk, d, t, maxV);
        // (a ball on the ground: easing up to a pace he can pick it up at)
        else if (this.isFielding(f, this.ballNow)) want = easeIn(f, this.ballNow, want, chasing(f, 0, STUMPS_Z[this.nearerEnd(f.pos.x, f.pos.z)]));
        // Turn before he goes: facing well away from where he is heading
        // he only shuffles round, then sets off (no running backwards).
        const sidestep = gloves(f) || (f.state === 'return' && d < BACKPEDAL) || (tk && d < UNDER_TURN_D);
        if (!sidestep) {
          const err = Math.abs(angDiff(f.yaw, Math.atan2(ux, uz)));
          if (f.speed < 2.5) want *= clamp(1.15 - err / 1.6, urgent ? 0.3 : 0.12, 1);
        }
      } else if (d <= ARRIVE && (f.state === 'return' || f.state === 'walkin') && f.speed < 0.4) {
        if (f.state === 'return') f.state = 'set';
      }
    }
    _step[2] = want; _step[3] = ux; _step[4] = uz; _step[5] = d;
    this.driveOne(f, goal, urgent, watch);
  }
  // Going full length for a ball, and up again (diving.js): the dive has where he is; getting up he turns to where he is to throw it, or it has gone.
  diving(f, A, watch) {
    const dt = _step[0], t = _step[1], th = this.throw, to = th && th.f === f && !th.released ? th.to : A.success ? null : watch;
    alongDive(A, t, _on);
    f.pos.x = _on.x; f.pos.z = _on.z; f.vel.x = _on.vx; f.vel.z = _on.vz; f.speed = hyp(_on.vx, _on.vz);
    if (t < upAt(A) + 0.35 * A.rise) f.face = A.yaw;
    else f.face = to ? Math.atan2(to.x - f.pos.x, to.z - f.pos.z) : Math.atan2(-f.pos.x, -f.pos.z);
    f.yaw += clamp(angDiff(f.yaw, f.face), -6.5 * dt, 6.5 * dt);
  }
  // ...and the second half: his velocity, his feet and his facing (want, ux, uz, d in _step).
  driveOne(f, goal, urgent, watch) {
    const F = this.cfg.field, dt = _step[0], want = _step[2], ux = _step[3], uz = _step[4], d = _step[5];
    // steer the velocity (over F.fielderSpeed he gets quicker only slowly)
    const sp0 = hyp(f.vel.x, f.vel.z), pace = want > F.fielderSpeed ? Math.min(want, Math.max(F.fielderSpeed, sp0 + F.sprintGain * dt)) : want;
    const tvx = ux * pace, tvz = uz * pace;
    const dvx = tvx - f.vel.x, dvz = tvz - f.vel.z, dv = hyp(dvx, dvz);
    const acc = (!goal ? (f.state === 'throwing' ? f.slow : BRAKE * 1.5) : want < sp0 - 0.05 ? BRAKE : dv > sp0 * 0.6 && sp0 > 1.5 ? F.fielderAccel * 1.6 : F.fielderAccel) * dt;
    if (dv > acc) { f.vel.x += dvx / dv * acc; f.vel.z += dvz / dv * acc; } else { f.vel.x = tvx; f.vel.z = tvz; }
    let vx = f.vel.x, vz = f.vel.z;
    f.speed = hyp(vx, vz);
    if (goal && d > 1e-6 && f.speed * dt > d) { vx *= d / (f.speed * dt); vz *= d / (f.speed * dt); }   // (never past where he is going)
    f.pos.x += vx * dt; f.pos.z += vz * dt;
    // which way he faces
    const taking = f.action && f.action.type === 'take';
    const aiming = this.throw && this.throw.f === f && !this.throw.released;
    const tk = f.state === 'chase' && f.speed < UNDER_TURN_V && d < UNDER_TURN_D ? this.underTake(f) : null;
    // (picking it up he still faces the way he runs; then he turns to throw)
    if (aiming) { const a = f.action; if (!a || a.type !== 'pickup' || _step[1] >= a.t0 + a.turn) f.face = Math.atan2(this.throw.to.x - f.pos.x, this.throw.to.z - f.pos.z); }
    else if (tk) f.face = tk.face;               // (pulling up under a catch: turning to face back up its line as he slows)
    // (the keeper going across for a ball -- and in his take, leap or dive at the end of it -- stays square to
    // the pitch: turned to his way across as he pulled up, his dive went along the pitch, head first, legs up)
    else if (f.speed > 0.7 && !gloves(f) && !keeperAct(f, _step[1]) && !(f.state === 'return' && d < BACKPEDAL) && !taking && f.state !== 'throwing') f.face = Math.atan2(f.vel.x, f.vel.z);
    // setting off for somewhere well away: he turns to face where he is going first (else, slow, he would stay facing in and only shuffle)
    else if (want > 0 && f.speed <= 0.7 && !f.action && (f.state === 'return' || f.state === 'walkin') && d >= BACKPEDAL) f.face = Math.atan2(ux, uz);
    else if (!f.action && f.state !== 'celebrate' && f.state !== 'throwing' && f.speed <= 0.7) {
      // standing: eyes on the ball while it is in play, else on the batter (the keeper: the bowler)
      const live = !this.dead && this.hitT != null && watch && distGT(watch.x - f.pos.x, watch.z - f.pos.z, 1.2);
      if (f.keeper && f.state === 'gather') f.face = Math.atan2(0, -1);
      else if (f.state === 'huddle' && f.huddleAt) f.face = Math.atan2(f.huddleAt.x - f.pos.x, f.huddleAt.z - f.pos.z);       // (in the huddle: facing its middle)
      else f.face = live ? Math.atan2(watch.x - f.pos.x, watch.z - f.pos.z) : this.restFace(f);
    }
    const turn = (f.speed > 3 ? 7.5 : urgent || f.action ? 6.5 : 4.2) * dt;
    let da = angDiff(f.yaw, f.face);
    // (chasing it: round by his left, his throwing arm comes round behind him)
    if (aiming && this.throw.left) { if (Math.abs(da) < 1) this.throw.left = false; else if (da < 0) da += 2 * Math.PI; }
    f.yaw += clamp(da, -turn, turn);
  }

  // dt step. ball = live BallState (physics), world provides removeBall().
  update(dt, t, ball = null, world = null) {
    const F = this.cfg.field;
    // Move fielders. Each has a velocity that is steered toward where he is
    // going (he speeds up, turns and pulls up at a body's pace: no instant
    // starts, stops or changes of direction), and a facing that turns toward
    // the way he is going, or, standing, toward what he is watching.
    this.nowT = t; this.ballNow = ball;
    if (this.hurry > 0) this.hurry = Math.max(0, this.hurry - dt);
    if (this.dead && this.started) this.goHome(dt, t);
    const watch = ball ? ball.pos : this.ballOverride ? this.ballOverride.pos : null;
    if (ball) this.refineTake(ball, t, dt);
    const FF = this.fielders;
    this.nStatic = -1;
    _step[0] = dt; _step[1] = t;
    for (let fi = 0; fi < FF.length; fi++) this.moveOne(FF[fi], watch);

    this.separate();
    this.updateShy(t);
    this.updateLob(t);
    // While the ball is in play, the stumps are covered.
    if (this.hitT != null && !this.dead && !this.outcome && !(this.throwArrived && !this.throwArrived.direct)) this.assignCovers(t);
    if (this.outcome || this.hitT == null || !ball || this.dead) return this.updateThrow(dt, t, world);
    if (this.fielded) return this.updateThrow(dt, t, world);

    // Interaction with the live ball.
    if (this.stop !== null && !this.stop.done && t >= this.stop.at && this.endDive(ball, t, world)) return;
    if (this.slip !== null && t >= this.slip.at) this.fumbles(ball, t);
    const p = this.plan;
    for (let i = 0; i < this.fielders.length; i++) {
      const f = this.fielders[i];
      if (f.bowler && !this.bowlerFields) continue;
      if (f.playerControlled) continue;                  // the player is taking this one
      if (f.state !== 'chase' && f.state !== 'backup' && f.state !== 'gather' && f.state !== 'set' && f.state !== 'stumps' && f.state !== 'walkin' && f.state !== 'return' && f.state !== 'backstop') continue;
      const dxz = hyp(ball.pos.x - f.pos.x, ball.pos.z - f.pos.z);
      // Getting past him within a dive: the one that goes for it (planDive) or is there on his feet, or a throw gone astray (an overthrow), whoever it passes.
      if (ball.thrown || (this.dive !== null && this.dive.f === f) || (p && p.fi === i && !p.dead)) this.tryDive(f, ball, dxz, t);
      if (f.noGatherUntil > t) continue;                 // (it has just left his hands / gone past him)
      const airborne = ball.batted && ball.bouncesSinceBat === 0;
      // (it has already beaten him -- until it has all but stopped: then it is his to pick up like anyone's)
      if (this.byes && !this.offHim && f.keeper && hyp(ball.vel.x, ball.vel.z) > LOOSE_SLOW) continue;
      if (airborne) {
        // Take the catch when the ball arrives (within normal reach: for one further off he has gone full length, tryDive).
        const prev = f.prevDist ?? Infinity;
        f.prevDist = dxz;
        let arriving = dxz < this.catchReach(f, t - (this.hitT ?? t), F.reach);
        // (a man still under it waits for it to come down to his hands, unless it is going past him)
        if (arriving && dxz <= prev && ball.pos.y > TAKE_Y + TAKE_HANDS && this.isUnder(f)) arriving = false;
        if (arriving && ball.pos.y < F.catchHeightMax && ball.pos.y > 0.05) {
          const success = this.tryCatch(f, ball, dxz, p, t);
          f.action = this.catchAction(f, ball, t, success);
          if (success) { this.catches(f, ball, world); return; }
          this.putsDown(f, ball, t);
          continue;
        }
      } else if (dxz < F.reach + this.reachIn(f, ball) && ball.pos.y < 1.0 && ball.bounces !== this.putDown) {      // (a catch put down: not before it is on the turf)
        if (!this.fumbled && !ball.thrown && !f.keeper && this.misfields(f, ball, t)) continue;
        this.gather(f, ball, t, world);
        return;
      }
    }
    // Ball stopped with nobody on it (or chaser re-targets a slow ball); a man already on his way to it has it.
    if ((ball.stopped && !(p && p.dead && this.fielders[p.fi].state === 'chase')) || (this.dropped && ball.vel.length() < 8)) {
      let n = null, nd = Infinity;
      for (const f of this.fielders) { if (f.bowler && !this.bowlerFields) continue; const d = hyp(ball.pos.x - f.pos.x, ball.pos.z - f.pos.z); if (d < nd) { nd = d; n = f; } }
      if (n) { n.state = 'gather'; n.target = n.ballAim.set(ball.pos.x, 0, ball.pos.z); }
    }
    // Keep the chaser attacking a ball on the ground once they have cut off
    // its line (rather than waiting for it to roll up to them).
    if (p && !airborne(ball)) {
      const f = this.fielders[p.fi];
      const atTarget = f.target && hyp(f.target.x - f.pos.x, f.target.z - f.pos.z) < 0.6;
      if (f.state === 'chase' && (t - (this.planT0 ?? this.hitT) > p.t || atTarget)) f.target = f.ballAim.set(ball.pos.x + ball.vel.x * 0.3, 0, ball.pos.z + ball.vel.z * 0.3);
    }
    // When the player is the bowler, a ball that dies near the bowler's end
    // is theirs to field.
    if (!this.bowlerFields && ball.pos.z < -12.5 && Math.abs(ball.pos.x) < 4 && hyp(ball.vel.x, ball.vel.z) < 2.5 && ball.pos.y < 0.3) {
      const b = this.fielders[this.fielders.length - 1];
      b.pos.set(ball.pos.x, 0, ball.pos.z - 0.6);
      this.gather(b, ball, t, world);
      b.action = null;
      this.ballOverride = { pos: new Vec3(ball.pos.x, 0.04, ball.pos.z) };
      this.message = 'Fielded by you';
      return;
    }
  }

  // A ball all but stopped inside the player's space (a block dead at your
  // feet): nobody may walk in there, so the man at its edge reaches in for it
  // (m beyond his normal reach; 0 for any other ball).
  reachIn(f, ball) {
    const ko = this.keepOut;
    if (!ko || f.playerControlled || ball.pos.y > 0.3 || hyp(ball.vel.x, ball.vel.z) > LOOSE_SLOW) return 0;
    const kr = ko.r + (f.keeper ? KEEPER_PADS : 0), d = hyp(ball.pos.x - ko.x, ball.pos.z - ko.z);
    return d < kr ? kr - d + 0.15 : 0;
  }

  // A ball going past him within a dive, along the ground or in the air: he is off his feet in time to be at full stretch as it gets there
  // (diving.js); endDive has what comes of it. Straight at him it is his on his feet.
  tryDive(f, ball, dxz, t) {
    if (f.stopTried || (this.stop !== null && !this.stop.done) || f === (this.lastThrower || null) || dxz > 14 || f.noGatherUntil > t) return;
    const F = this.cfg.field, air = airborne(ball) && !ball.thrown, v = hyp(ball.vel.x, ball.vel.z), quick = f.keeper || f.close;
    if (air ? t - this.hitT < (quick ? DIVE.eyes : DIVE.react) : v < (ball.thrown ? 3 : DIVE.slow - 1.5)) return;
    const P = passing(f, ball);
    if (P === null) return;                                   // (still coming: he waits for it)
    const most = stretch(f, P), caught = air && !down(ball, P.T);
    if (caught) {
      // (one he can have standing, or running on, he does not go down for -- low, only one hardly to his side; nor for one over his head)
      const near = P.y < DIVE.waist ? DIVE.side : F.reach;
      if (P.on < near || P.chest < F.reach || P.d > Math.min(most + DIVE.hopes, this.catchReach(f, t + P.T - this.hitT, DIVE.reach + DIVE.hopes)) || P.y > DIVE_TOP) return;
    } else {
      if (air && P.d > DIVE.despair) return;                  // (pitching a long way from him: not his yet)
      f.stopTried = true;
      if (P.d < (v > DIVE.hot ? DIVE.wide : DIVE.near) || P.d > DIVE.despair || wideOf(f, ball) < DIVE.wide || P.y > DIVE.high) return;
    }
    const act = dive(f, P, t, ball, caught ? DIVE.holds : DIVE.stays, this.roomAhead(f, P.dx, P.dz, FAST_CLEAR + 0.2) - 0.45);
    if (act === null) return;
    f.stopTried = true; f.action = act; f.noGatherUntil = doneAt(act);
    this.stop = { f, at: t + P.T, got: caught ? (P.d > most ? -2 : -1) : stopped(P.d, v, this.throwSkill, this.rng, most), act, done: false };
  }
  // He is at full stretch and the ball is there: in his hands (-> true), off them, or past him.
  endDive(ball, t, world) {
    const S = this.stop, f = S.f, A = S.act, T = this.tally;
    S.done = true;
    T.dives = (T.dives || 0) + 1;
    if (S.got < 0) {
      // (in the air: a catch; or off his fingers' ends, or out of their reach)
      if (S.got === -1 && this.tryCatch(f, ball, A.stretch, this.plan, t)) { A.success = A.held = true; this.catches(f, ball, world); return true; }
      if (S.got === -1 && this.rng() < DIVE_TOUCH) { this.putsDown(f, ball, t); return false; }
      if (f.state === 'chase') { f.state = 'set'; f.target = null; }
      this.events.push({ type: 'beaten', t, f, air: true });
      this.goAfter(ball, t, f);
      return false;
    }
    if (S.got === 2) {
      T.stops = (T.stops || 0) + 1;
      this.gather(f, ball, t, world);
      // (up again at once, and the throw)
      f.action = A; A.held = true; A.till = DIVE.lies;
      this.throw.tStart = this.throw.tPick = doneAt(A) + THROW.windup - 0.08; this.throw.hurried = true;
      this.events.push({ type: 'stop', t, f });
      return true;
    }
    if (f.state === 'chase') { f.state = 'set'; f.target = null; }
    const thrown = ball.thrown;
    if (S.got === 1) {
      // A hand to it: most of the pace is off it, and it runs away from him -- at the rope back in, flicked up to whoever is coming.
      const v = hyp(ball.vel.x, ball.vel.z), rope = groundDistance(ball.pos.x, ball.pos.z) > this.cfg.field.boundaryRadius - DIVE.room, k = 0.3 + 0.7 * this.rng();
      let x = ball.vel.x / v + A.dir.x * k, z = ball.vel.z / v + A.dir.z * k, u = v * (0.22 + 0.22 * this.rng());
      if (rope) { const a = Math.atan2(-ball.pos.x, PITCH.centerZ - ball.pos.z) + (this.rng() - 0.5); x = Math.sin(a); z = Math.cos(a); u = 2.5 + 2.5 * this.rng(); }
      const l = Math.max(1e-3, hyp(x, z));
      ball.vel.set(x / l * u, 0.5 + this.rng(), z / l * u); ball.rolling = false; ball.stopped = false;
      T.touches = (T.touches || 0) + 1;
      this.events.push({ type: 'loose', t, f, touch: true, rope });
    } else if (thrown) this.events.push({ type: 'loose', t });
    else { this.events.push({ type: 'beaten', t, f }); return false; }       // (whoever is behind him has been on his way all along)
    this.goAfter(ball, t, f);
    return false;
  }
  // He has caught it.
  catches(f, ball, world) {
    this.caught = true;
    this.fielded = true;
    this.hitEnd = { x: ball.pos.x, z: ball.pos.z };
    this.outcome = { kind: 'caught', by: pretty(f.name) };
    this.message = `Caught by ${pretty(f.name)}`;
    this.ballOverride = { pos: new Vec3(f.pos.x, 1.2, f.pos.z), holder: this.fielders.indexOf(f) };
    f.state = 'celebrate';
    if (world) world.removeBall();
  }
  // Dropped / missed: the ball carries on; mark so we don't retry instantly.
  putsDown(f, ball, t) {
    f.state = 'gather';
    f.target = new Vec3(ball.pos.x + ball.vel.x * 0.6, 0, ball.pos.z + ball.vel.z * 0.6);
    this.message = `Dropped by ${pretty(f.name)}!`;
    this.dropped = true;
    ball.vel.scale(0.35);
    ball.bouncesSinceBat = 1; // no longer catchable
    this.putDown = ball.bounces; f.noGatherUntil = f.action.lead > 0 ? doneAt(f.action) : t + LOOKS_FOR_IT;
  }
  // The ball goes another way than it did: whoever gets to it now (but for `not`).
  goAfter(ball, t, not = null) {
    const pred = predict(ball, { maxTime: 8, h: 1 / 240 });
    this.boundaryT = pred.boundary ? t + pred.boundary.t - (this.hitT ?? t) : null;
    return this.planChase(pred, t, { ground: true, exclude: not, react: -0.1 });
  }
  // A ball straight to him goes wrong as well, now and then: true if it will (fumbles), when his hand is on it.
  misfields(f, ball, t) {
    const v = hyp(ball.vel.x - f.vel.x, ball.vel.z - f.vel.z), m = misfield(v, ball.pos.y > 0.3 ? 1 : 0, this.throwSkill, this.rng);
    this.fumbled = true;                              // (once a ball is enough: no second look at it)
    if (!m) return false;
    const lag = clamp(meeting(f, ball, _meet).t, 0, PICK.late);
    this.slip = { f, how: m, at: t + lag };
    f.noGatherUntil = t + lag + FUMBLE + (m === 2 ? 0.55 : 0.3);        // (up again, and down to it once more)
    return true;
  }
  // 2: through his hands, and on; 1: out of them, a step or two away.
  fumbles(ball, t) {
    const { f, how: m } = this.slip;
    this.slip = null;
    this.tally.misfields = (this.tally.misfields || 0) + 1;
    const b = ball.vel, w = (this.rng() - 0.5) * (m === 2 ? 0.4 : 2.4), c = Math.cos(w), s = Math.sin(w), bv = Math.max(1e-3, hyp(b.x, b.z));
    const u = m === 2 ? bv * (0.55 + 0.25 * this.rng()) : 1.4 + 1.4 * this.rng(), x = b.x / bv, z = b.z / bv;
    b.set((x * c + z * s) * u, m === 2 ? 0.3 : 0.7 + 0.8 * this.rng(), (z * c - x * s) * u); ball.rolling = false; ball.stopped = false;
    f.action = { type: 'misfield', t0: t, how: m, ball: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z } };
    this.goAfter(ball, t, m === 2 ? f : null);
    this.events.push({ type: 'misfield', t, f, how: m });
  }

  // How far (m) from where he stands he catches one s after it left the bat, of the `full` reach he has given time: up at the
  // stumps the keeper and his slip have a fifth of a second, and get to what their hands get to in it, not to a full dive.
  catchReach(f, s, full) {
    if (!this.keeperUp || !(f.keeper || f.cordon)) return full;
    const F = this.cfg.field;
    return Math.min(full, F.upReach + F.upGlove * Math.max(0, s - F.keeperReaction));
  }

  tryCatch(f, ball, dist, plan, t) {
    const sp = ball.vel.length();
    let p = 1 - 0.8 * (1 - this.catchSkill);
    p *= 1 - 0.35 * clamp((sp - 18) / 25, 0, 1);         // hard-hit chances
    if (dist > this.cfg.field.reach) p *= 0.85 - 0.3 * clamp((dist - this.cfg.field.reach) / (DIVE.reach - this.cfg.field.reach), 0, 1);           // diving
    if (f.keeper || f.close) p = Math.min(0.97, p * 1.1);
    if (plan && plan.fi === this.fielders.indexOf(f) && plan.slack < 0.15 && dist > this.cfg.field.reach) p *= 0.85;
    return this.rng() < p;
  }

  gather(f, ball, t, world) {
    const F = this.cfg.field;
    this.fielded = true;
    if (!this.hitEnd) this.hitEnd = { x: ball.pos.x, z: ball.pos.z };
    f.state = 'throwing';          // (he pulls up over the ball: update() brakes him)
    f.runIn = null; f.coverEnd = null; f.backEnd = null;
    if (this.cover.batting === f) this.cover.batting = null;
    if (this.cover.bowling === f) this.cover.bowling = null;
    if (this.backer === f) this.backer = null;
    const from = new Vec3(ball.pos.x, 1.0, ball.pos.z);
    const pl = this.plan;
    const stretched = pl && this.fielders[pl.fi] === f && pl.slack < 0.2;
    const tStart = t + F.pickupTime + (stretched ? F.stretchPickupExtra : 0);
    const end = this.nearerEnd(from.x, from.z);
    const to = glovesPoint(end);
    this.throw = { from, to, tStart, tPick: tStart, tArrive: tStart + from.distanceTo(to) / throwSpeedFor(from.distanceTo(to), 'return', F.throwSpeed), f, anim: false, end, kind: 'return', hurried: !!stretched || f.speed > 4, held: 0, forced: null };
    this.ballOverride = { pos: from.clone() };
    this.decide(t);
    const th = this.throw;
    // (legacy: runs completed, with a third of a second to spare, before the ball gets back)
    const hitT = this.hitT;
    let runs = 0;
    while (runs < 3) {
      const tRun = hitT + F.setOff + F.runFirst + runs * F.runNext;
      if (tRun + 0.35 <= th.tArrive) runs++;
      else break;
    }
    this.pendingRuns = runs;
    const act = f.action = pickup(f, ball, th.to, Math.max(0.3, tStart - t - THROW.windup), (x, z, ux, uz) => this.roomAhead(f, ux, uz));
    act.t0 = t; act.to = th.to; f.slow = act.slow;
    th.left = act.left && angDiff(f.yaw, Math.atan2(th.to.x - f.pos.x, th.to.z - f.pos.z)) < -2.3;
    if (world) world.removeBall();
  }

  // m he can run straight on (ux, uz) before he is over the rope, in the player's space (but if he is the player), or in anybody's or anything's way.
  roomAhead(f, ux, uz, clear = 0) {
    const R = this.cfg.field.boundaryRadius - ROPE_ROOM, px = f.pos.x, pz = f.pos.z - PITCH.centerZ, b = px * ux + pz * uz, c = px * px + pz * pz - R * R;
    let m = c < 0 ? Math.sqrt(b * b - c) - b : 0;
    const way = (o, r) => {
      const ox = o.x - f.pos.x, oz = o.z - f.pos.z, along = ox * ux + oz * uz, off = r * r - (ox * ox + oz * oz - along * along);
      if (along > 0 && off > 0) m = Math.min(m, Math.max(0, along - Math.sqrt(off)));
    };
    if (this.keepOut && !f.you) way(this.keepOut, Math.max(clear, (this.keepOut.path ?? this.keepOut.r) + 0.1));
    for (const o of this.obstacles || []) way(o, (o.r ?? 0.8) + 0.2);
    for (const s of STUMPS) way(s, STUMP_CLEAR + 0.3);
    for (const o of this.fielders) if (o !== f && !(o.bowler && (!this.bowlerFields || !o.out))) way(o.pos, 0.9 + (o.keeper ? KEEPER_PADS : 0));
    return m;
  }

  // The batters as a thrower sees them: null (both in their ground), or how
  // far each still has to go and how fast he is going.
  runnerNow() {
    const r = this.runs;
    if (!r || !r.active || r.closed || !r.running) return null;
    const v = Math.abs(r.rate) > 0.05 ? Math.abs(r.rate) * CREASE_TO_CREASE : CREASE_TO_CREASE / this.cfg.field.runNext;
    return { remaining: r.remaining * CREASE_TO_CREASE, v: Math.max(4, v), back: r.goingBack };
  }

  // Decide (again) where the ball in his hand goes: until the throw starts he
  // keeps looking (a teammate getting to the stumps, the batters setting off
  // or turning back changes it).
  decide(t) {
    const th = this.throw, f = th.f, F = this.cfg.field;
    const ends = {};
    for (const E of ENDS) {
      const self = hyp(f.pos.x, f.pos.z - STUMPS_Z[E]) < SELF_RUN && (E === 'batting' || this.bowlerFields);
      const b = this.backer;
      const backed = !!(b && b.backEnd === E && b.target && hyp(b.pos.x - b.target.x, b.pos.z - b.target.z) < 4);
      ends[E] = { readyIn: this.cover[E] && this.cover[E] !== f ? this.coverEta(E) : Infinity, backed, self };
    }
    const d = decideThrow({ from: f.pos, release: Math.max(0, th.tStart - t), runner: this.runnerNow(), ends, speed: F.throwSpeed, skill: this.throwSkill, hurried: th.hurried, forced: th.forced, held: th.held });
    th.decision = d;
    th.self = ends[d.end].self;
    if (d.end !== th.end) { th.end = d.end; this.setReceiverSide(d.end, f.pos.x); }
    th.kind = d.kind; th.bounce = d.bounce; th.wait = d.wait;
    th.to = d.kind === 'direct' ? stumpsAim(d.end) : glovesPoint(d.end);
    if (f.action && f.action.type === 'pickup') f.action.to = th.to;             // (which way he turns with it)
    const dd = hyp(th.to.x - f.pos.x, th.to.z - f.pos.z);
    th.tArrive = th.tStart + dd / throwSpeedFor(dd, d.kind, F.throwSpeed);
    // (someone backs up behind the end it is going to, unless he is right there himself)
    if (!th.self && (!this.backer || this.backer.backEnd !== d.end)) this.assignBacker(d.end, f.pos.x, f.pos.z, t);
    return d;
  }

  // The ball leaves his hand: where it really goes (aim + error) and what
  // happens at the end of it is settled now.
  release(t) {
    const th = this.throw, f = th.f, F = this.cfg.field;
    th.released = true;
    th.from = new Vec3(f.pos.x, 1.2, f.pos.z);
    f.runIn = null;
    const c = this.cover[th.end];
    let receiver = null, rf = null;
    if (th.self) { rf = f; receiver = { pos: f.pos, there: true, reach: THROW.reach }; }
    else if (c) {
      const spot = this.clearGoal(c.target && c.coverEnd === th.end ? c.target : receiverSpot(th.end, 1), c, this.keepOut);
      const dist = hyp(th.to.x - th.from.x, th.to.z - th.from.z);
      rf = c; receiver = { pos: new Vec3(spot.x, 0, spot.z), there: this.coverEta(th.end) <= dist / throwSpeedFor(dist, th.kind, F.throwSpeed) + 0.1, reach: c.keeper ? THROW.keeperReach : THROW.reach };
    }
    aimThrow(th, this.rng, { skill: this.throwSkill, hurried: th.hurried, receiver, speed: F.throwSpeed });
    if (th.self) { th.result = 'take'; th.to = glovesPoint(th.end); }
    th.tArrive = th.tStart + Math.max(0.12, th.flight);
    th.receiverF = th.result === 'take' || th.result === 'fumble' ? rf : null;
    th.missedBy = th.result === 'miss' && receiver && receiver.there ? rf : null;
    const r = this.runs;
    th.atThrow = { completed: r && r.active ? r.completed : 0, crossed: crossedNow(r), running: !!(r && r.running) };
    const T = this.tally;
    T.throws++; T[th.kind] = (T[th.kind] || 0) + 1;
    if (th.bounce) T.oneBounce++;
    if (th.held > 0.05) T.held++;
    this.throwLog.push({ t, end: th.end, kind: th.kind, why: th.decision && th.decision.why, dist: +th.dist.toFixed(1), result: th.result, pHit: th.decision ? +th.decision.pHit.toFixed(2) : 0, short: th.decision && isFinite(th.decision.short) ? +th.decision.short.toFixed(2) : null, held: +th.held.toFixed(2), thrower: f.name, receiver: rf ? rf.name : null, bounce: !!th.bounce });
    if (this.throwLog.length > 400) this.throwLog.shift();
    // (he has thrown it: free again, to cover or back up if he is needed)
    if (f.state === 'throwing') f.state = 'set';
  }

  catchAction(f, ball, t, success) {
    const dx = ball.pos.x - f.pos.x, dz = ball.pos.z - f.pos.z;
    const lx = dx * Math.cos(f.face) - dz * Math.sin(f.face);
    const d = Math.max(1e-3, hyp(dx, dz));
    return {
      type: 'catch', t0: t, success, dive: false, side: lx >= 0 ? 1 : -1, dir: { x: dx / d, z: dz / d }, lunge: 0,
      target: new Vec3(ball.pos.x, ball.pos.y, ball.pos.z),
    };
  }

  updateThrow(dt, t, world = null) {
    const th = this.throw;
    if (!th) return;
    const f = th.f;
    if (!th.released) {
      if (!th.anim) {
        th.held = Math.max(0, t - (th.tPick - THROW.windup));
        if (!this.dead || th.wait > 0) this.decide(t);
        if (this.dead) th.wait = 0;
        // Right by the stumps he is going for: no throw -- he runs in with the
        // ball (once he has picked it up) and takes the bails off himself.
        // Nobody running: it is settled in his hands where he is (dead ball).
        if (th.self && t >= th.tPick - THROW.windup) {
          const spot = receiverSpot(th.end, f.pos.x < 0 ? -1 : 1);
          if (hyp(f.pos.x - spot.x, f.pos.z - spot.z) > 0.6 && th.held < 2 && this.runnerNow()) { f.runIn = spot; th.tStart = t + dt; this.ballOverride.pos.set(f.pos.x, 0.9, f.pos.z); return; }
          f.runIn = null; th.tStart = t; th.selfRun = true; th.kind = 'self';
          this.release(t);
        }
        // Waiting for a teammate to get to the stumps: he holds it (a long way
        // out, he runs it in meanwhile); then the throw.
        if (t >= th.tStart - THROW.windup) {
          if (th.wait > 1e-3) {
            th.tStart = t + THROW.windup + dt;
            const dz = STUMPS_Z[th.end];
            const far = hyp(f.pos.x, f.pos.z - dz);
            if (far > THROW.runInFrom && (!f.action || f.action.type !== 'pickup' || t - f.action.t0 > f.action.dur)) {
              if (!f.runIn) this.tally.runIn++;
              const k = (far - THROW.runInFrom * 0.6) / far;
              f.runIn = new Vec3(f.pos.x * (1 - k), 0, f.pos.z + (dz - f.pos.z) * k);
            }
          } else {
            th.anim = true;
            f.runIn = null;
            f.action = { type: 'throw', t0: th.tStart - THROW.windup, to: th.to };
          }
        }
      }
      if (t < th.tStart) {
        this.ballOverride.pos.set(f.pos.x, 0.9, f.pos.z);
        return;
      }
      this.release(t);
    }
    if (th.done || !this.ballOverride) return;         // (taken: it is in his hands now)
    const k = clamp((t - th.tStart) / (th.tArrive - th.tStart), 0, 1);
    throwPoint(th, k, this.ballOverride.pos);
    // The receiver reaches for it just before it arrives…
    if (!th.takeSet && t >= th.tArrive - 0.28) {
      th.takeSet = true;
      th.receiver = th.receiverF;
      if (th.receiver) {
        const spot = th.receiver === f ? receiverSpot(th.end, th.from.x < 0 ? -1 : 1) : (th.receiver.target && th.receiver.coverEnd === th.end ? th.receiver.target : receiverSpot(th.end, th.from.x < 0 ? -1 : 1));
        // Not quite there: he keeps going to his spot beside the stumps
        // (never stops wherever he happens to be, e.g. in the stumps).
        if (hyp(th.receiver.pos.x - spot.x, th.receiver.pos.z - spot.z) > 0.3) { th.receiver.state = 'stumps'; th.receiver.target = spot; }
        else { th.receiver.state = 'set'; }
        th.receiver.face = Math.atan2(th.from.x - th.receiver.pos.x, th.from.z - th.receiver.pos.z);
        th.receiver.action = { type: 'take', t0: t, target: th.to.clone(), stumps: new Vec3(0, 0.72, STUMPS_Z[th.end]), breakAt: null };
      }
    }
    if (k >= 1 && !th.done) {
      th.done = true;
      this.arrive(t, world);
    }
  }

  // The throw gets to the end of its flight.
  arrive(t, world) {
    const th = this.throw, T = this.tally;
    const c = this.cover[th.end];
    const there = th.self || (c && hyp(c.pos.x, c.pos.z - STUMPS_Z[th.end]) < 1.6);
    if (there) T.coverThere++; else T.coverAway++;
    th.coverThere = !!there;
    if (th.result === 'take') {
      // …and holds it, over the stumps.
      T.takes++;
      this.throwArrived = { end: th.end, t: th.tArrive, by: th.receiver ? th.receiver.name : null };
      if (th.receiver) this.ballOverride.holder = this.fielders.indexOf(th.receiver);
      if (!this.outcome && this.autoRuns) {
        this.outcome = { kind: 'runs', runs: this.pendingRuns };
        this.message = this.pendingRuns ? `${this.pendingRuns} run${this.pendingRuns > 1 ? 's' : ''}` : 'Fielded';
        th.f.state = 'return';
        for (const f of this.fielders) if (f.state !== 'set' && f.state !== 'throwing') f.state = 'return';
      }
      return;
    }
    if (this.dead) {
      // (the ball is dead already: no more play -- it drops where it got to)
      this.ballOverride = { pos: new Vec3(th.to.x, this.cfg.ball.radius, th.to.z) };
      this.throw = null;
      return;
    }
    const v = continuation(th);
    if (th.result === 'hit') {
      // A direct hit: the wicket is broken (the controller judges the run-out)
      // and the ball comes off the stumps, still in play.
      T.hits++;
      this.events.push({ type: 'stumps', end: th.end, t });
      this.throwArrived = { end: th.end, t: th.tArrive, direct: true };
      this.relaunch(world, th.to, deflectOffStumps(v, th.end, th.from.z), t, 'hit');
      return;
    }
    if (th.result === 'fumble') {
      // Over the stumps, and it goes down: it drops at his feet and he has to pick it up.
      T.fumbles++;
      const a = this.rng() * Math.PI * 2, sp = 1 + this.rng() * 1.6;
      const rcv = th.receiver;
      if (rcv) { rcv.action = null; rcv.state = 'set'; rcv.noGatherUntil = t + 0.35; }
      this.relaunch(world, th.to, new Vec3(Math.sin(a) * sp, 0.6, Math.cos(a) * sp), t, 'fumble');
      return;
    }
    T.missed++;
    if (th.missedBy) th.missedBy.noGatherUntil = t + 0.3;
    this.relaunch(world, th.to, v, t, 'miss');
  }

  // A throw nobody took is a live ball again (from `pos` at `vel`): the ball
  // physics carries it on (bounce, roll, the boards, the rope) and whoever gets
  // to it first goes after it. kind: 'miss' | 'hit' (off the stumps) | 'fumble'.
  relaunch(world, pos, vel, t, kind) {
    const th = this.throw;
    this.throw = null;
    this.fielded = false;
    if (!world || !world.ball) {
      // (no ball physics to hand it to: it lies where it got to)
      this.ballOverride = { pos: new Vec3(pos.x, this.cfg.ball.radius, pos.z) };
      return;
    }
    this.ballOverride = null;
    const b = world.ball;
    b.reset();
    b.pos.set(pos.x, Math.max(this.cfg.ball.radius, pos.y), pos.z);
    b.vel.copy(vel);
    b.spin.set(0, 0, 0); b.swing = 0; b.seamDeg = 0;
    b.active = true;
    b.batted = !this.byes;
    b.bounces = 1; b.bouncesSinceBat = 1;            // (not a catch now, and no seam / swing)
    b.thrown = true;
    for (const f of this.fielders) { f.stopTried = false; f.prevStop = Infinity; }
    this.lastThrower = th ? th.f : null;
    const r = this.runs, base = r && r.active ? r.completed + (r.running && !r.goingBack ? 1 : 0) : 0;
    if (kind === 'miss') this.overthrowNow(t, base, th ? th.atThrow : null, th ? th.end : null);
    // (off the stumps: an overthrow only if the controller finds nobody out and the ball runs on -- directRunsOn)
    else if (kind === 'hit') this.hitPending = { t, base, atThrow: th ? th.atThrow : null, end: th ? th.end : null };
    else this.events.push({ type: 'fumble', end: th ? th.end : null, t });
    if (th) th.f.noGatherUntil = Math.max(th.f.noGatherUntil || 0, t + 0.4);
    const pred = predict(b, { maxTime: 8, h: 1 / 240 });
    this.boundaryT = pred.boundary ? t + pred.boundary.t - (this.hitT ?? t) : null;
    const best = this.planChase(pred, t, { ground: true, react: -0.1 });
    if (best) this.assignBacker(this.nearerEnd(best.x, best.z), best.x, best.z, t);
  }

  // A throw has got away: the overthrow is on the books, and the controller told.
  overthrowNow(t, base, atThrow, end) {
    if (!this.overthrow) this.overthrow = { t, base, count: 0, atThrow: null };
    this.overthrow.count++;
    if (atThrow) this.overthrow.atThrow = atThrow;
    this.tally.overthrows++;
    this.message = 'Overthrow!';
    this.events.push({ type: 'overthrow', end, t });
  }
  // A direct hit with the batters home: the ball off the stumps is still in play (overthrows).
  directRunsOn(t) {
    const h = this.hitPending;
    this.hitPending = null;
    if (h) this.overthrowNow(t, h.base, h.atThrow, h.end);
  }

  // Re-aim a throw that has not left the hand yet (the player chose the end).
  setThrowEnd(end) {
    const th = this.throw;
    if (!th || th.released || th.forced === end) return false;
    const changed = th.end !== end || th.forced !== end;
    th.forced = end;
    if (th.anim) {
      // (already winding up: it goes there, as it is)
      th.end = end;
      th.to = th.kind === 'direct' ? stumpsAim(end) : glovesPoint(end);
      const dd = hyp(th.to.x - th.f.pos.x, th.to.z - th.f.pos.z);
      th.tArrive = th.tStart + dd / throwSpeedFor(dd, th.kind, this.cfg.field.throwSpeed);
      th.self = hyp(th.f.pos.x, th.f.pos.z - STUMPS_Z[end]) < 2.2;
      this.setReceiverSide(end, th.f.pos.x);
    } else this.decide(this.hitT ?? 0);
    th.f.face = Math.atan2(th.to.x - th.f.pos.x, th.to.z - th.f.pos.z);
    return changed;
  }

  // Seconds from now until a ball that has got away (an overthrow) should be
  // back at a set of stumps (Infinity: nobody gets to it before the rope).
  estimateBack(t) {
    const p = this.plan, F = this.cfg.field;
    if (!p) return Infinity;
    const d = Math.min(hyp(p.x, p.z), hyp(p.x, p.z - PITCH.bowlingStumpsZ));
    return Math.max(0, (this.planT0 ?? t) + p.t - t) + F.pickupTime + d / F.throwSpeed;
  }

  // Seconds after the hit until the ball should be back at the stumps
  // (Infinity if it is going for a boundary / nobody gets there).
  estimateReturn() {
    const p = this.plan, F = this.cfg.field;
    if (!p) return Infinity;
    if (p.airborne && !this.byes) return 0;         // a catch is on: don't run
    const d = Math.min(hyp(p.x, p.z), hyp(p.x, p.z - PITCH.bowlingStumpsZ));
    return p.t + F.pickupTime + d / throwSpeedFor(d, 'gloves', F.throwSpeed);
  }

  // Is the ball clearly on its way to the rope? (A boundary is predicted and
  // nobody cuts it off, or only just inside the rope at full stretch.)
  boundaryAhead() {
    if (this.boundaryT == null || this.byes) return false;
    const p = this.plan;
    if (!p) return true;
    if (p.airborne) return false;
    const R = this.cfg.field.boundaryRadius;
    return groundDistance(p.x, p.z) > 0.85 * R && p.slack < 0.35;
  }

  // The player (as a fielder) took / dropped the catch.
  playerCaught(f) {
    this.caught = true; this.fielded = true;
    this.hitEnd = { x: f.pos.x, z: f.pos.z };
    this.outcome = { kind: 'caught', by: 'you' };
    this.message = 'Caught!';
    f.playerControlled = false;
    f.state = 'celebrate';
    f.action = { type: 'catch', t0: -10, success: true, dive: false, side: 1, dir: { x: 0, z: 1 }, lunge: 0, target: null };
  }
  // Your catch, and you never got near it: down safe (or a catch for a man behind you), and whoever is first to it goes.
  playerMissed(f, ball, t) {
    f.playerControlled = f.you = false; f.state = 'set'; f.target = null;
    this.message = 'Safe';
    const pred = predict(ball, { maxTime: 8, h: 1 / 240 });
    this.boundaryT = pred.boundary ? t + pred.boundary.t - (this.hitT ?? t) : null;
    this.planChase(pred, t, { ground: ball.bouncesSinceBat > 0, react: -0.1 });
  }
  playerDropped(f, ball) {
    f.playerControlled = f.you = false;
    f.state = 'gather';
    f.target = new Vec3(ball.pos.x + ball.vel.x * 0.6, 0, ball.pos.z + ball.vel.z * 0.6);
    this.message = 'Dropped!';
    this.dropped = true;
    ball.bouncesSinceBat = Math.max(1, ball.bouncesSinceBat);
    this.putDown = ball.bounces; f.noGatherUntil = this.nowT + LOOKS_FOR_IT;
  }

  // Two fielders never stand inside each other (nor inside an umpire).
  // Nor in the stumps, nor in a batter; and nobody comes near the player's
  // head (keepOut {x, z, r}, set by the controller every frame).
  separate(min = 0.85) {
    const F = this.fielders, ob = this.obstacles;
    if (ob) for (let i = 0; i < ob.length; i++) { const o = ob[i]; if (!o.soft) for (let j = 0; j < F.length; j++) if (!this.unpushed(F[j])) pushOut(F[j], o.x, o.z, o.r ?? min); }
    for (let i = 0; i < STUMPS.length; i++) { const s = STUMPS[i]; for (let j = 0; j < F.length; j++) if (!this.unpushed(F[j])) pushOut(F[j], s.x, s.z, STUMP_CLEAR); }
    for (let i = 0; i < F.length; i++) {
      const a = F[i];
      if (a.bowler && (!this.bowlerFields || !a.out)) continue;
      for (let j = i + 1; j < F.length; j++) {
        const b = F[j];
        if (b.bowler && (!this.bowlerFields || !b.out)) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const need = min + (a.keeper || b.keeper ? KEEPER_PADS : 0);       // (the keeper is wider: pads, gloves, a low wide crouch)
        if (distGE(dx, dz, need)) continue;
        const d = hyp(dx, dz);
        if (d >= need || d < 1e-6) continue;
        // The one doing something (catching, holding the ball) stays put.
        const fixedA = a.playerControlled || a.you || !!a.action, fixedB = b.playerControlled || b.you || !!b.action;
        if (fixedA && fixedB) continue;
        const amt = (need - d) / (fixedA || fixedB ? 1 : 2);
        const ux = dx / d, uz = dz / d;
        if (!fixedA) { a.pos.x -= ux * amt; a.pos.z -= uz * amt; }
        if (!fixedB) { b.pos.x += ux * amt; b.pos.z += uz * amt; }
      }
    }
    // The player's space wins over everything else (the keeper -- pads, gloves,
    // a wide crouch -- keeps a little further off).
    const ko = this.keepOut;
    if (ko) for (let j = 0; j < F.length; j++) { const f = F[j]; if (!this.unpushed(f)) pushOut(f, ko.x, ko.z, ko.r + (f.keeper ? KEEPER_PADS : 0)); }
    // (pushed out of your space toward the stumps: round the stumps along your space's edge, never into them -
    // unless he is the man breaking them, his 'take' action)
    if (ko) for (let si = 0; si < STUMPS.length; si++) for (let j = 0; j < F.length; j++) {
      const s = STUMPS[si], f = F[j];
      if (this.unpushed(f) || (f.action && f.action.type === 'take')) continue;
      if (distGE(f.pos.x - s.x, f.pos.z - s.z, STUMP_CLEAR)) continue;
      pushOut(f, s.x, s.z, STUMP_CLEAR);
      // (still in your space: slide him round your space's edge, away from the stumps, until he is out of both)
      const r = ko.r + (f.keeper ? KEEPER_PADS : 0);
      for (let i = 0; i < 8 && hyp(f.pos.x - ko.x, f.pos.z - ko.z) < r; i++) {
        let ex = f.pos.x - ko.x, ez = f.pos.z - ko.z; const el = hyp(ex, ez) || 1; ex /= el; ez /= el;
        f.pos.x = ko.x + ex * r; f.pos.z = ko.z + ez * r;
        if (hyp(f.pos.x - s.x, f.pos.z - s.z) < STUMP_CLEAR) {
          const tx = -ez, tz = ex, sgn = (f.pos.x - s.x) * tx + (f.pos.z - s.z) * tz >= 0 ? 1 : -1;
          f.pos.x += tx * sgn * 0.1; f.pos.z += tz * sgn * 0.1;
        }
      }
    }
  }

  // Nobody shoves him (separate()): the player's own man, the AI bowler while his own figure is the body.
  unpushed(f) { return f.playerControlled || f.you || (f.bowler && (!this.bowlerFields || !f.out)); }

  // A movement goal moved out of the player's space and out of the stumps.
  clearGoal(goal, f, ko) {
    let g = goal;
    for (let i = 0; i < STUMPS.length; i++) { const s = STUMPS[i]; if (distLT(g.x - s.x, g.z - s.z, STUMP_CLEAR)) g = clampGoal(g.x, g.z, f.pos.x, f.pos.z, _circ.set(s.x, s.z, STUMP_CLEAR), _goal); }
    const kr = ko ? ko.r + (f.keeper ? KEEPER_PADS : 0) : 0;
    if (ko && distLT(g.x - ko.x, g.z - ko.z, kr)) g = clampGoal(g.x, g.z, f.pos.x, f.pos.z, _circ.set(ko.x, ko.z, kr), _goal);
    return g;
  }

  // Back to positions after a ball.
  // Everyone on his mark at once, standing still, facing in, the ball out of
  // anyone's hands (a skip to the next ball: nobody can see it). The AI
  // bowler fielding for himself goes back into his own figure (out = false).
  settleAll() {
    this.throw = null; this.lob = null; this.lobFrom = null; this.ballOverride = null; this.shy = null;
    this.throwArrived = null; this.overthrow = null; this.events = [];
    this.dead = true; this.hurry = 0;
    for (const f of this.fielders) {
      f.playerControlled = f.you = f.out = false;
      f.pos.copy(f.home); f.vel.set(0, 0, 0); f.state = 'set'; f.target = null; f.speed = 0; f.prevDist = Infinity;
      f.action = null; f.leap = null; f.runIn = null; f.coverEnd = null; f.backEnd = null; f.huddleUntil = null; f.huddleCenter = false;
      f.face = f.yaw = this.restFace(f);
    }
  }
  returnAll() {
    for (const f of this.fielders) if (f.state !== 'set') f.state = 'return';
    this.ballOverride = null;
  }

  // For rendering.
  // (the same objects every call, refilled: read them before the next call)
  states() {
    const F = this.fielders, S = this._states || (this._states = F.map(() => ({ x: 0, z: 0, face: 0, speed: 0, hidden: false, state: 'set', action: null, leap: null, crouch: false, await: false, armsUp: false, huddle: 0, under: -1, ux: 0, uy: 0, uz: 0, meet: -0.5, mx: 0.5, my: 0.5, mz: 0.5, chasing: false })));
    for (let i = 0; i < F.length; i++) {
      const f = F[i], s = S[i];
      s.x = f.pos.x; s.z = f.pos.z; s.face = f.yaw; s.speed = f.speed;
      s.hidden = f.bowler && (!this.bowlerFields || !f.out);      // (out: the fielding figure is standing in for the AI bowler's own)
      s.state = f.state; s.action = f.action; s.leap = f.leap;
      s.crouch = f.state === 'set' && (f.keeper || f.close);
      // (going for a ball on the ground that is about to be his: s until it is at his hand (-1: not), and where; pickup.js)
      const had = s.meet >= 0;
      s.meet = -1;
      const lb = this.ballNow;
      // (a catch he has put down is over by then)
      let A = f.action;
      if (A && A.type === 'misfield' && this.nowT > A.t0 + FUMBLE) A = f.action = s.action = null;
      const over = A && A.type === 'catch' && !A.success && this.nowT > (A.lead > 0 ? doneAt(A) : A.t0 + LOOKS_FOR_IT) - 0.05;
      if (!this.fielded && (!A || over) && this.isFielding(f, lb) && distLT(lb.pos.x - f.pos.x, lb.pos.z - f.pos.z, HEARS)) {
        const m = meeting(f, lb, _meet);
        if (m.t >= 0 && m.t < PICK.watch && m.y < 1.3) { s.meet = m.t; s.mx = m.x; s.my = m.y; s.mz = m.z; s.chasing = chasing(f, 0, STUMPS_Z[this.nearerEnd(f.pos.x, f.pos.z)]); if (over) s.action = null; }
      }
      // (at his hand, and about to be out of it again: he is on his way down to it till then -- fumbles)
      if (s.meet < 0 && had && this.slip !== null && this.slip.f === f) s.meet = Math.max(0, this.slip.at - this.nowT);
      // over the stumps, waiting for the throw: gloves up, a little crouched
      s.await = f.state === 'stumps' && !!f.target && distLT(f.pos.x - f.target.x, f.pos.z - f.target.z, 0.5) && !this.dead;
      s.armsUp = f.state === 'celebrate';
      // going for a catch he has judged: s until it comes down to his hands, and where (under < 0: not)
      const tk = f.state === 'chase' ? this.underTake(f) : null;
      s.under = tk ? Math.max(0, (this.planT0 ?? this.nowT) + tk.t - this.nowT) : -1;
      if (tk) { s.ux = tk.x; s.uy = tk.y; s.uz = tk.z; }
      // (the keeper going for a catch -- an edge -- that he has no time to judge: when and where it reaches him,
      // for his gloves; the figure rises with it out of his crouch as for a ball he gathers)
      else if (f.keeper && f.state === 'chase' && this.plan && this.plan.airborne && this.plan.fi === i && !this.fielded && !this.dropped && lb && airborne(lb)) {
        const p = this.plan;
        s.under = Math.max(0, (this.planT0 ?? this.nowT) + p.t - this.nowT); s.ux = p.x; s.uy = p.y; s.uz = p.z;
      }
      // the wicket huddle: 1 in the ring, 2 come in from the deep, 3 the man in the middle
      s.huddle = f.state === 'huddle' ? (f.huddleMood === 'dejected' ? 4 : f.huddleInner ? 1 : 2) : f.huddleCenter && f.huddleUntil != null ? 3 : 0;
    }
    return S;
  }

}


function airborne(ball) { return ball.batted && ball.bouncesSinceBat === 0; }
// The keeper's take, or the ball that has beaten him (he went for it), still under way.
function keeperAct(f, t) { const a = f.action; return !!a && (a.type === 'keep' || (a.type === 'kmiss' && t < a.t0 + 1.3)); }
// The keeper going across for a delivery on its way to him (keeperTrack): square to the pitch, low, his gloves ready.
function gloves(f) { const L = f.leap; return f.keeper && f.state === 'gather' && !!L && !L.done; }

