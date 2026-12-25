// The player's catches: one piece of code for a chance in a match (fieldController.js, when you bowl)
// and for Catching practice (catchPractice.js).
//
//   chooseCatch   where and how a chance is taken, from the ball's predicted flight: a close catch (an
//                 edge, a flat one at the ring: the chance starts 0.75 s before it gets to you, in deep
//                 slow motion, as it always has) or an outfield catch / skier (in the air CONFIG.catching
//                 .skyHang s or more, or taken beyond the inner ring): you are put there early -- at its
//                 peak or while it is still climbing -- and watch it come down out of the sky at nearly
//                 normal speed, the slow motion deepening only in its last moments.
//   CatchRun      the chance itself, live: the view put where you stand -- or where you start from, one you
//                 run to yourself (spec.legs: catchMove.js; Settings -> Run to your catches) --, the time
//                 scale, the markers, your hands against the ball (two hands a little more
//                 forgiving than one; the wrist / forearm just outside the hand pops it up: a fumble, with
//                 a moment to grab it again), the buzz of the take scaled by the ball's pace, the ball kept
//                 in the hand that caught it.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { clamp, hypot2 } from '../physics/math.js';
import { groundDistance } from '../physics/pitch.js';
import { slowFor, comesDown } from './catchMove.js';

// Closest distance from point (px, py, pz) to the segment a -> b (the ball's path this frame).
export function segDist(ax, ay, az, bx, by, bz, px, py, pz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, L = dx * dx + dy * dy + dz * dz;
  let u = L < 1e-12 ? 0 : ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / L;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const x = ax + dx * u - px, y = ay + dy * u - py, z = az + dz * u - pz;
  return Math.sqrt(x * x + y * y + z * z);
}

// Where a chance is taken. samples: predict() samples from the bat (t from the hit); opts:
//   planT  when the fielder whose catch it is could get there (Fielding.plan.t; null: any time)
//   bat    the striker {x, z} (you never stand inside his space: C.minGap), or null
//   eyeY   your standing eye height (the take is about chest high for you: eyeY - 0.37)
//   R      the boundary radius (m from the middle); you stand C.ropeIn inside it
//   from   where that fielder is as it is hit {x, z} (null: anywhere), react his reaction (s) -- the
//          place you are put is one he could really have got to (planFrom(Fielding) gives these three)
//   up     he is the keeper standing up to the stumps (or the slip beside him): the striker is that near
//   skyUp  m above your eyes a skier is taken (null: about chest high): a monitor's, C.deskUp
// Every chance is a fair one (fair() below), or none: it is the fielder's own (Fielding: his catchSkill).
// Returns null (no chance for you: it bounces first, or there is no fair one) or
//   { kind: 'close' | 'sky', x, y, z (the ball at the take), tArrive, tStart (s from the hit),
//     dir {x, z} (the ball's way along the ground at the take), stand {x, z} (your eyes),
//     face {x, z} (the way you face as the view cuts to you), rope (a catch on the rope), peak, hang,
//     scale (a close one: its time scale -- deeper than C.slowMo when it is on you that soon) }
export function chooseCatch(samples, opts = {}) {
  const C = opts.C || CONFIG.catching;
  const c = choose(samples, opts, C);
  if (c || !(C.lowTake < C.takeLow)) return c;
  // (none at a crouch or above: the low one -- the fielder's own take is down by his boots, a dive
  // forward -- is yours too, down to C.lowTake: you get down to it)
  const lo = choose(samples, opts, lowOf(C));
  if (lo) lo.low = true;
  return lo;
}
const _low = new WeakMap();
function lowOf(C) { let L = _low.get(C); if (!L) { L = { ...C, takeLow: C.lowTake }; _low.set(C, L); } return L; }
function choose(samples, { planT = null, bat = null, eyeY = 1.62, R = CONFIG.field.boundaryRadius, from = null, react = 0, up = false, skyUp = null } = {}, C) {
  if (!samples || samples.length < 2) return null;
  const chest = clamp(eyeY - 0.37, 0.95, 1.45);
  let land = samples.length, peak = 0;
  for (let i = 0; i < samples.length; i++) {
    if (samples[i].bouncesSinceBat > 0) { land = i; break; }
    if (samples[i].y > samples[peak].y) peak = i;
  }
  if (land < 2) return null;
  const t0 = planT == null ? 0 : planT - 0.1;
  // The skier / outfield catch: where it comes down through your chest height, once the fielder could be there.
  let down = -1;
  for (let i = Math.max(1, peak); i < land; i++) {
    const s = samples[i];
    if (s.t < t0 || s.vy >= 0) continue;
    if (down < 0 || Math.abs(s.y - chest) < Math.abs(samples[down].y - chest)) down = i;
    if (s.y < chest) break;
  }
  const sky = down >= 0 && Math.abs(samples[down].y - chest) < 0.35
    && (samples[down].t >= C.skyHang || groundDistance(samples[down].x, samples[down].z) >= C.innerRing);
  const ok = { from, react, eyeY };
  // (one that comes down where nobody standing inside the rope can reach it, even overhead, is no chance)
  if (sky) {
    // Running back for it (he would have had to go C.shoulderRun or more back along its line, and it hangs):
    // over the shoulder -- you stand facing the way it is going, the take up in front of your face.
    if (overShoulder(samples[down], from, C)) {
      const hi = descentAt(samples, peak, land, t0, eyeY + C.shoulderUp + (skyUp || 0));
      const c = hi >= 0 ? skyCatch(samples, hi, peak, land, { bat, chest, eyeY, R, C, ok, over: true }) : null;
      if (c) return c;
    }
    const hi = skyUp == null ? -1 : descentAt(samples, peak, land, t0, eyeY + skyUp);
    return skyCatch(samples, hi >= 0 ? hi : down, peak, land, { bat, chest, eyeY, R, C, ok });
  }
  return closeCatch(samples, land, planT, bat, chest, R, C, ok, up);
}

// The sample where it comes down through height y (the nearest to it, falling, from t0 on), or -1.
function descentAt(samples, peak, land, t0, y) {
  let k = -1;
  for (let i = Math.max(1, peak); i < land; i++) {
    const s = samples[i];
    if (s.t < t0 || s.vy >= 0) continue;
    if (k < 0 || Math.abs(s.y - y) < Math.abs(samples[k].y - y)) k = i;
    if (s.y < y) break;
  }
  return k >= 0 && Math.abs(samples[k].y - y) < 0.35 ? k : -1;
}
// A skier he runs back for: from where he stood it comes down C.shoulderRun or more on along its line (away
// from the bat), and he has time to get there (C.shoulderHang).
export function overShoulder(s, from, C = CONFIG.catching) {
  if (!from || !s || s.t < C.shoulderHang) return false;
  const hv = hypot2(s.vx, s.vz);
  if (hv < 0.5) return false;
  return ((s.x - from.x) * s.vx + (s.z - from.z) * s.vz) / hv >= C.shoulderRun;
}

// The fielder whose catch it is, for chooseCatch: { planT, from, react, up } (Fielding: its plan).
export function planFrom(L, F = CONFIG.field) {
  const p = L.plan, f = p ? L.fielders[p.fi] : null;
  if (!f) return { planT: null, from: null, react: 0, up: false };
  const close = f.keeper || f.cordon;
  return { planT: p.t, from: { x: f.pos.x, z: f.pos.z }, react: f.keeper || f.close ? F.keeperReaction : F.fielderReaction, up: !!(L.keeperUp && close) };
}

// A fair chance (every one you are given):
//  - time: C.minReal s (real, after the slow motion) from the cut to the take at least. The view cuts and
//    you must find the ball (~0.5 s), then see its line and move your hands to it (~0.25 s to react, ~0.4 s
//    to move them), with a little to spare. A close one is slowed to C.slowMo, or deeper (to C.slowMin) when
//    it is on you sooner -- the keeper standing up -- and is no chance if even that leaves too little;
//  - height: between C.takeLow (a crouch) and C.takeHigh above your eyes (a skier: C.reachUp, overhead,
//    having watched it all the way down);
//  - place: where you stand is somewhere that fielder could have run to (within his reach) by the take.
function fieldRunTime(dist, reaction, F = CONFIG.field) {
  const v = F.fielderSpeed, a = F.fielderAccel, dAcc = (v * v) / (2 * a);
  return reaction + (dist <= dAcc ? Math.sqrt((2 * dist) / a) : v / a + (dist - dAcc) / v);
}
function canReach(ok, x, z, tA, reach, F = CONFIG.field) {
  if (!ok.from) return true;
  return fieldRunTime(Math.max(0, hypot2(x - ok.from.x, z - ok.from.z) - reach), ok.react) <= tA;
}
// A close one taken tA s from the hit: its time scale, or null (no fair one).
export function closeScale(tA, C = CONFIG.catching) {
  const k = Math.min(tA, C.leadTime) / C.minReal;
  return k < C.slowMin ? null : Math.min(C.slowMo, k);
}
// Real seconds from the cut to the take of a skier (C.skyScale, then C.deepScale for the last C.deepAt s).
export function skyReal(tA, tStart, C = CONFIG.catching) {
  const w = tA - tStart, deep = Math.min(w, C.deepAt);
  return (w - deep) / C.skyScale + deep / C.deepScale;
}

// (the close catch: the ball nearest chest height once the fielder could be there, as it always was --
// of the fair ones: not one that reaches you almost at once, nor one right behind the striker, nor
// where he could not have been; a little later along its flight if that is what it takes)
function closeCatch(samples, land, planT, bat, chest, R, C, ok, up) {
  const pt = planT == null ? samples[land - 1].t : planT;
  const gap = up ? C.upGap : C.minGap, hi = ok.eyeY + C.takeHigh;
  let best = null;
  for (let i = 0; i < land; i++) {
    const s = samples[i];
    if (s.t < pt - 0.1) continue;
    if (s.y < C.takeLow || s.y > hi) continue;
    const scale = closeScale(s.t, C);
    if (scale == null) continue;
    const hv = hypot2(s.vx, s.vz) || 1, dx = s.vx / hv, dz = s.vz / hv, sx = s.x + dx * C.standOff, sz = s.z + dz * C.standOff;
    if (groundDistance(sx, sz) > R - C.ropeIn) continue;
    if (bat && hypot2(sx - bat.x, sz - bat.z) < gap) continue;
    if (!canReach(ok, s.x, s.z, s.t, C.stretch)) continue;     // (his hands at it: at full stretch, as his own catch would be)
    const score = Math.abs(s.y - chest) + Math.max(0, s.t - pt - 0.5);
    if (!best || score < best.score) best = { s, score, scale, dir: { x: dx, z: dz }, stand: { x: sx, z: sz } };
  }
  if (!best) return null;
  const s = best.s, dir = best.dir;
  return {
    kind: 'close', x: s.x, y: s.y, z: s.z, tArrive: s.t, dir,
    stand: best.stand, face: { x: -dir.x, z: -dir.z },
    tStart: cutTime('close', s.t, 0, C), rope: false, peak: 0, hang: s.t, scale: best.scale,
  };
}

function skyCatch(samples, down, peak, land, { bat, chest, eyeY, R, C, ok, over = false }) {
  // (from the take back up its flight while you would be standing outside the rope: a higher take,
  // up to overhead, so your feet are inside it; then, if he could not have been there by then, on down
  // its flight to a lower one -- more time to get there)
  // (a quarter of a sample at a time: on a steep one a sample is ~0.3 m of height, and the take that
  // just has you inside the rope can lie between two)
  const top = eyeY + C.reachUp;
  for (let pass = 0; pass < 2; pass++) {
    const j0 = pass ? down * 4 + 1 : down * 4, step = pass ? 1 : -1;
    for (let j = j0; pass ? j < (land - 1) * 4 : j > peak * 4; j += step) {
      const i = j >> 2, s = (j & 3) ? lerpSample(samples[i], samples[i + 1] || samples[i], (j & 3) / 4) : samples[i];
      if (s.y > top || s.y < C.takeLow) break;
      const st = over ? shoulderStand(s, ok.from, C) : standFor(s, bat, C);
      if (!st) continue;
      if (groundDistance(st.x, st.z) > R - C.ropeIn) continue;
      const tA = s.t, tStart = cutTime('sky', tA, samples[peak].t, C);
      if (!canReach(ok, st.x, st.z, tA, CONFIG.field.reach) || skyReal(tA, tStart, C) < C.minReal) continue;
      const rope = groundDistance(st.x, st.z) > R - C.ropeNear;
      if (over) {
        // (no catch on the rope this way: that one is taken side-on, the rope in view -- below)
        if (rope || (bat && hypot2(st.x - bat.x, st.z - bat.z) < C.skyGap)) continue;
        return {
          kind: 'sky', over: st.side, x: s.x, y: s.y, z: s.z, tArrive: tA, dir: st.dir, stand: { x: st.x, z: st.z }, face: st.face,
          tStart, rope: false, peak: samples[peak].y, hang: tA,
        };
      }
      // Facing: toward where the ball is as the view cuts to you (it is in front of you, up in the sky).
      const b = sampleAt(samples, tStart);
      let fx = b.x - st.x, fz = b.z - st.z, fl = hypot2(fx, fz);
      if (fl < 0.5) { fx = -st.dir.x; fz = -st.dir.z; fl = 1; }
      fx /= fl; fz /= fl;
      if (rope) {
        // On the rope: stood a little side-on (as a boundary fielder is), so the rope running past
        // behind you is in the corner of your view, the ball still well in front.
        const ox = st.x, oz = st.z - (-10.06), ol = hypot2(ox, oz) || 1;
        const side = (fx * oz / ol - fz * ox / ol) >= 0 ? 1 : -1, a = C.ropeTurn * side, c = Math.cos(a), sn = Math.sin(a);
        const nx = fx * c - fz * sn, nz = fx * sn + fz * c; fx = nx; fz = nz;
      }
      return {
        kind: 'sky', x: s.x, y: s.y, z: s.z, tArrive: tA, dir: st.dir, stand: { x: st.x, z: st.z }, face: { x: fx, z: fz },
        tStart, rope, peak: samples[peak].y, hang: tA,
      };
    }
  }
  return null;
}

// Where you stand for a take at sample s: C.standOff on along its way (it comes down in front of your
// face), or -- for one dropping nearly straight down, or one that would have you inside the striker's
// space -- on the side away from him.
function standFor(s, bat, C) {
  const hv = hypot2(s.vx, s.vz), sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz) || 1;
  let dx = hv > 1e-3 ? s.vx / hv : 0, dz = hv > 1e-3 ? s.vz / hv : 1;
  const steep = hv < 0.25 * sp;
  const gap = (x, z) => !bat || hypot2(x - bat.x, z - bat.z) >= C.skyGap;
  let x = s.x + dx * C.standOff, z = s.z + dz * C.standOff;
  if ((steep || !gap(x, z)) && bat) {
    const ax = s.x - bat.x, az = s.z - bat.z, al = hypot2(ax, az);
    if (al > 1e-3) { dx = ax / al; dz = az / al; x = s.x + dx * C.standOff; z = s.z + dz * C.standOff; }
  }
  if (!gap(x, z)) return null;
  return { x, z, dir: { x: dx, z: dz } };
}

// Over the shoulder: you face the way it is going, turned C.shoulderTurn toward the side you came from
// (the ball comes down over the other shoulder), the take C.shoulderOff in front of your eyes and
// C.shoulderSide toward that shoulder, up in front of your face. { x, z, dir, face, side } (side +1: over
// your right shoulder).
export function shoulderStand(s, from, C = CONFIG.catching) {
  const hv = hypot2(s.vx, s.vz) || 1, dx = s.vx / hv, dz = s.vz / hv;
  // (which side of its line he came from: he turns that way, so it drops over the other shoulder)
  const lat = from ? (from.x - s.x) * -dz + (from.z - s.z) * dx : 1;      // (+: on its right, looking along it)
  const side = lat >= 0 ? -1 : 1, a = C.shoulderTurn * -side;
  // (dir turned by a: + toward its right)
  const c = Math.cos(a), sn = Math.sin(a), fx = dx * c - dz * sn, fz = dx * sn + dz * c;
  const rx = -fz, rz = fx;                       // (your right, facing f)
  const x = s.x - fx * C.shoulderOff - rx * side * C.shoulderSide, z = s.z - fz * C.shoulderOff - rz * side * C.shoulderSide;
  return { x, z, dir: { x: dx, z: dz }, face: { x: fx, z: fz }, side };
}

// When the chance starts (s from the hit). A close one: C.leadTime before it gets to you. A skier: at its
// peak, or C.skyWatch before the take if that is sooner -- never before you have seen it leave the bat,
// never later than a close chance would start.
export function cutTime(kind, tArrive, tPeak, C = CONFIG.catching) {
  if (kind !== 'sky') return Math.max(0, tArrive - C.leadTime);
  return Math.max(C.skyAfterHit, Math.min(tArrive - C.leadTime, Math.min(tPeak, tArrive - C.skyWatch)));
}

function lerpSample(a, b, u) {
  const m = (k) => a[k] + (b[k] - a[k]) * u;
  return { t: m('t'), x: m('x'), y: m('y'), z: m('z'), vx: m('vx'), vy: m('vy'), vz: m('vz'), bouncesSinceBat: a.bouncesSinceBat };
}

export function sampleAt(samples, t) {
  for (let i = 1; i < samples.length; i++) if (samples[i].t >= t) return samples[i];
  return samples[samples.length - 1];
}

// ------------------------------------------------------------------ the chance, live
const _f = new THREE.Vector3(), _q = new THREE.Quaternion();
const SIDES = ['left', 'right'];
const HAD_A_HAND = 0.5;            // m: a ball no hand of yours came this near was never yours to drop
const CUT_IN = 0.18;               // s the view comes in over, out there

export class CatchRun {
  // spec: from chooseCatch (its times from hitT); opts: { radius: x CONFIG.catching.handRadius,
  // view: put you at spec.stand (false: you are there already -- a return catch off your own bowling); there: a view that is up already }
  constructor(game, spec, hitT, { radius = 1, view = true, there = false } = {}) {
    this.g = game; this.spec = spec; this.hitT = hitT;
    this.tArrive = hitT + spec.tArrive; this.tStart = hitT + spec.tStart;
    this.radius = radius; this.view = view; this.placed = there;
    this.state = 'pending';
    this.prev = null;                 // the ball where it was last frame {x, y, z}
    this.fumbleT = null;              // a fumble: when it popped up (a second grab until fumbleT + C.juggle)
    this.held = null;                 // 'left' | 'right' | 'mouse': the hand it is in
    this.two = false;
    this.holdPos = new THREE.Vector3();
    this.result = null;
    this.great = false;
    // Running to it: m still to go, whether you are under it (and since when), m you have run; when you went full length for it, and whether that is
    // what it takes just now; where you would meet it so; how near it a hand of yours has been.
    const s = spec, D = CONFIG.catching.run.dive;
    this.go = s.legs ? s.gap : 1e-9; this.under = false; this.ran = 1e-9; this.nearest = 1e9;
    this.there = null; this.dived = null; this.diveNow = false;
    this._low = { t: 0.5, x: 0.5, y: 0.5, z: 0.5 };
    this._ring = { x: s.x + 1e-9, z: s.z + 1e-9 };
    this.low = s.legs && s.path ? comesDown(s.path, s.tStart, D.low, this._low) : null;
  }
  get sky() { return this.spec.kind === 'sky'; }
  get level() { return this.g.settings.difficulty; }

  // The chance starts: the view goes to where you stand, the marker, the time scale, the prompt.
  begin() {
    const g = this.g, s = this.spec, C = CONFIG.catching, at = s.legs ? s.start : s.stand;
    this.state = 'live';
    if (this.view && !this.placed) {
      g.beginViewOverride(at.x, at.z, s.face.x, s.face.z);
      if (s.legs) g.takeToLegs();
      if (g.input.xr && g.replay && g.replay.fade) g.replay.fade.cut(CUT_IN);      // (a breath of dark, not a jump)
    }
    this.ran = s.legs ? -g.legs.ran : 0;
    g.timeScaleTarget = s.legs ? slowFor(s, s.tArrive - s.tStart, s.gap, this.level) : this.sky ? C.skyScale : (s.scale || C.slowMo);
    if (this.view) g.timeScale = g.timeScaleTarget;    // (the view cuts: straight into it -- the time you have is all slowed)
    if (!this.sky) {
      this.placeMark();
      g.catchMarker.material.opacity = 0.55;
      g.catchMarker.visible = true;
    }
    g.catchSky = this.sky ? this : null;          // (the ball finder follows it down: game.updateBallFinder)
    // On the rope: a line at your feet along it, chevrons pointing out to it (it is a pace behind you).
    if (s.rope && g.ropeMarker) {
      const ox = s.stand.x, oz = s.stand.z - (-10.06), ol = hypot2(ox, oz) || 1;
      g.ropeMarker.position.set(s.stand.x + ox / ol * 0.12, 0.014, s.stand.z + oz / ol * 0.12);
      g.ropeMarker.rotation.set(-Math.PI / 2, Math.atan2(-ox / ol, -oz / ol), 0);
      g.ropeMarker.visible = true;
    }
  }

  // The close catch's mark on the turf, where it is in line with the catch point as you see it (the ball
  // crosses the ring as it gets to your hands; under it, the turf at your feet would be out of sight), and
  // as big there as your hand's reach is round the catch point. (A take at eye height or above: under it.)
  placeMark() {
    const g = this.g, s = this.spec, I = g.input, m = g.catchMarker, C = CONFIG.catching;
    const e = I && (I.xr || s.legs) && I.headPose ? I.headPose.p : { x: s.stand.x, y: 1.62, z: s.stand.z };
    const drop = e.y - s.y;
    if (drop < 0.15) { m.position.set(s.x, 0.012, s.z); m.scale.setScalar(1); return; }
    // (a way off yet: on the turf under it, for you to run to)
    const k = 1 + (Math.min(e.y / drop, 6) - 1) * (s.legs ? 1 - clamp((this.go - 0.5) / 1.5, 0, 1) : 1), x = e.x + (s.x - e.x) * k, z = e.z + (s.z - e.z) * k;
    m.position.set(x, 0.012, z);
    // (0.36 m: the ring's radius at scale 1)
    m.scale.setScalar(clamp(C.handRadius * this.radius * k / 0.36, 0.8, 3));
  }

  // Your hands this frame: [{side, p}], kept.
  hands() {
    const g = this.g, I = g.input, out = this._hands || (this._hands = [{ side: 'left', p: new THREE.Vector3() }, { side: 'right', p: new THREE.Vector3() }]);
    if (I.xr) {
      let n = 0;
      for (let k = 0; k < 2; k++) { const c = I[SIDES[k]]; if (c.connected) { out[n].side = SIDES[k]; out[n].p.copy(c.gripPose.p); n++; } }
      out.n = n;
    } else {
      const h = g.playerHands()[0];
      out[0].side = 'mouse'; out[0].p.set(h.x, h.y, h.z); out.n = 1;
    }
    return out;
  }

  // The ball in the hand that has it: just in front of the grip (in the palm, not inside the controller).
  hold() {
    const g = this.g, I = g.input;
    if (!this.held) return this.holdPos;
    if (this.held === 'mouse' || !I.xr) { const h = g.playerHands()[0]; this.holdPos.set(h.x, h.y, h.z); return this.holdPos; }
    const c = I[this.held], o = I[this.held === 'left' ? 'right' : 'left'];
    // (two-handed: between them while they are together round it; once they part, in the hand that had it)
    if (this.two && this.cupped !== false && c.gripPose.p.distanceTo(o.gripPose.p) < CONFIG.catching.twoHandSpan * 1.4) {
      this.holdPos.copy(c.gripPose.p).lerp(o.gripPose.p, 0.5);
    } else {
      this.cupped = false;
      _q.set(c.gripPose.q.x, c.gripPose.q.y, c.gripPose.q.z, c.gripPose.q.w);
      this.holdPos.copy(c.gripPose.p).add(_f.set(0, 0.02, -0.06).applyQuaternion(_q));
    }
    return this.holdPos;
  }

  // Each frame while live (game time t; ball: the world's ball). Returns null, 'caught' or 'dropped'.
  update(t, ball) {
    const g = this.g, C = CONFIG.catching;
    if (this.state === 'pending') { if (t < this.tStart) return null; this.begin(); }
    if (this.state !== 'live') return null;
    if (this.spec.legs) this.onFoot(t);
    // The slow motion deepens only in the last moments of a skier.
    else if (this.sky && this.fumbleT == null) g.timeScaleTarget = t > this.tArrive - C.deepAt ? C.deepScale : C.skyScale;
    // (the close catch's mark on the turf: brighter, pulsing faster, as the ball gets to you)
    if (!this.sky && g.catchMarker.visible) {
      const u = clamp((t - this.tStart) / Math.max(0.05, this.tArrive - this.tStart), 0, 1);
      g.catchMarker.material.opacity = clamp(0.5 + 0.3 * u + 0.18 * Math.sin((g.clock || 0) * (10 + 24 * u)), 0.3, 1);
      this.placeMark();
    }
    if (!ball.active) { this.finish('dropped'); return this.result; }
    const b = ball.pos, P = this.prev || (this.prev = { x: b.x, y: b.y, z: b.z });
    const H = this.hands(), r1 = C.handRadius * C.oneHand * this.radius * (g.input && !g.input.xr ? C.deskHand : 1), r2 = C.handRadius * C.twoHand * this.radius;
    let best = -1, bd = Infinity, d0 = Infinity, d1 = Infinity;
    for (let i = 0; i < H.n; i++) {
      const p = H[i].p, d = segDist(P.x, P.y, P.z, b.x, b.y, b.z, p.x, p.y, p.z);
      if (i === 0) d0 = d; else d1 = d;
      if (d < bd) { bd = d; best = i; }
    }
    const together = H.n === 2 && H[0].p.distanceTo(H[1].p) < C.twoHandSpan;
    if (together && d0 < r2 && d1 < r2) { this.take(H[best].side, true, ball, t); return this.result; }
    if (bd < r1) { this.take(H[best].side, false, ball, t); return this.result; }
    // Into you with no hand to it (your hands down, or nowhere near): off your chest -- once.
    if (this.fumbleT == null && this.body(P, b)) {
      const hv = hypot2(ball.vel.x, ball.vel.z) || 1;
      this.fumble(ball, t, null, null, { x: -ball.vel.x / hv, z: -ball.vel.z / hv });
    }
    // Off the wrist or the forearm (just outside the hand) as it goes past: popped up -- once.
    // (judged as it starts to go away again: its nearest pass, last frame, was in that zone)
    else if (this.fumbleT == null && this.closing != null && this.closing < (together ? r2 : r1) + C.fumbleZone && bd > this.closing) {
      this.fumble(ball, t, H[best].side, H[best].p);
    }
    this.closing = bd;
    if (bd < this.nearest) this.nearest = bd;
    P.x = b.x; P.y = b.y; P.z = b.z;
    // (after a fumble, down as soon as that is clear -- no hanging about in slow motion: past the top of
    // its pop with no hand near it, or falling below your lowest hand)
    let gone = false;
    if (this.fumbleT != null && ball.vel.y < 0) {
      let low = 0.5;                                // (no hand tracked: half a metre)
      if (H.n) { low = Infinity; for (let i = 0; i < H.n; i++) low = Math.min(low, H[i].p.y); }
      gone = bd > C.juggleNear || b.y < Math.min(low - 0.2, 0.9) || b.y < 0.3;
    }
    // (on your feet you can still have a flat one a little further on along its way)
    const late = gone || (this.fumbleT != null ? t > this.fumbleT + C.juggle : t > this.tArrive + (this.spec.legs && !this.sky ? 0.8 : 0.3));
    if (ball.bouncesSinceBat > 0 || late) this.finish('dropped');
    return this.result;
  }

  // ---- on your own legs (game.runToIt moves you, before your head and hands are read)
  // How far it still is, and what that makes of the slow motion; under it, a tick in your hands.
  onFoot(t) {
    const g = this.g, s = this.spec, C = CONFIG.catching, p = g.input.headPose.p, off = hypot2(p.x - s.x, p.z - s.z), was = this.under;
    this.go = Math.max(0, off - C.standOff);
    this.under = off < C.run.under + (was ? 0.2 : 0);
    if (this.under && !was && s.gap > 0) { if (this.there == null) this.there = t; this.pulse('left', 0.35, 30); this.pulse('right', 0.35, 30); }
    if (this.fumbleT == null) g.timeScaleTarget = slowFor(s, this.tArrive - t, this.go, this.level);
    // (a flat one: where you would get to it best from here)
    if (!this.sky && s.path && this.dived == null) this.low = g.legs.meet(s.path, t - this.hitT, p, this._low);
    const Q = this.low;
    this.diveNow = !!Q && this.fumbleT == null && g.legs.wants(Q, this.hitT + Q.t - t, p);
  }
  // Where to run to, as you look `yaw` just now (catchMove.js way).
  way(t, yaw, out) { return this.g.legs.way(this.spec, this.low, this.tArrive - t, this.g.input.headPose.p, yaw, out); }
  // Full length for it, now. False: there is no need, or it is too soon.
  dive(t) {
    const g = this.g, Q = this.low, p = g.input.headPose.p;
    if (this.state !== 'live' || !Q || !g.legs.dive(Q, this.hitT + Q.t - t, p, p.y)) return false;
    this.dived = t;
    this.pulse('left', 0.5, 45); this.pulse('right', 0.5, 45);
    return true;
  }
  // What there was to it, in a few words ('' : nothing out of the ordinary).
  how() {
    const run = this.ran >= 5 ? `${Math.round(this.ran)} m run` : '', dive = this.dived != null ? 'full length' : '', one = !this.two && this.held ? 'one hand' : '';
    const s = [run, dive, one].filter(Boolean).join(' · ');
    return s && s[0].toUpperCase() + s.slice(1);
  }
  // Put down, or never yours to have? (One you never got under, nor a hand near, came down safe.)
  get safe() { return this.result === 'dropped' && !!this.spec.legs && this.fumbleT == null && this.there == null && this.nearest > HAD_A_HAND; }

  // Your body this frame (the ball's path P -> b): through the line down from your head, between your
  // knees and the top of your chest, within C.bodyR.
  body(P, b) {
    const I = this.g.input, hp = I && I.xr && I.headPose ? I.headPose.p : null;
    if (!hp) return false;
    const C = CONFIG.catching, top = hp.y - C.bodyTop;
    for (let k = 1; k <= 4; k++) {
      const u = k / 4, y = P.y + (b.y - P.y) * u;
      if (y > top || y < 0.35) continue;
      if (hypot2(P.x + (b.x - P.x) * u - hp.x, P.z + (b.z - P.z) * u - hp.z) < C.bodyR) return true;
    }
    return false;
  }

  // off: the way it comes off (horizontal unit); otherwise away from the hand it came off.
  fumble(ball, t, side, hand, off = null) {
    const g = this.g, C = CONFIG.catching, v = ball.vel, sp = v.length(), b = ball.pos;
    this.fumbleT = t;
    this.offBody = !!off;
    // (most of its pace gone into your arm: up, and off the arm away from the hand -- a moment to grab it again)
    // (off your chest: its pace back the way it came, a little)
    const keep = off ? 0 : 0.12, push = off ? 0.6 + 0.06 * hypot2(v.x, v.z) : 0.9;
    if (!off) { const ox = b.x - hand.x, oz = b.z - hand.z, ol = hypot2(ox, oz) || 1; off = { x: ox / ol, z: oz / ol }; }
    v.set(v.x * keep + off.x * push, C.jugglePop + Math.min(1.5, sp * 0.03), v.z * keep + off.z * push);
    if (ball.spin) ball.spin.set(0, 0, 0);
    this.pulse(side, 0.55, 28);
    g.sample('gloves', { gain: 0.45, rate: 1.25 }) || (g.sfx && g.sfx.catchThud && g.sfx.catchThud());
    g.timeScaleTarget = C.juggleScale;
    g.ui.prompt(this.offBody ? 'Off your chest… grab it!' : 'Juggled… grab it!', 1.2, '#ffd34d', { gaze: true });
  }

  take(side, two, ball, t) {
    const g = this.g, sp = ball.vel.length();
    if (side === 'mouse') two = true;             // (a mouse is all the hands there are: nothing out of the ordinary)
    this.held = side; this.two = two;
    const far = this.spec.legs && this.ran + g.legs.ran > 10;
    this.great = !two || this.fumbleT != null || !!this.spec.rope || this.dived != null || far;
    g.world.removeBall();
    // The buzz of the take: harder and longer for a ball that is really travelling.
    const k = clamp(0.35 + sp / 45, 0.35, 1), ms = Math.round(clamp(35 + sp * 1.6, 35, 110));
    if (two) { this.pulse('left', k, ms); this.pulse('right', k, ms); } else this.pulse(side, k, ms);
    g.sample('catch', { gain: clamp(0.5 + sp / 50, 0.5, 1) }) || g.sfx.catchThud();
    this.hold();
    this.finish('caught');
  }

  pulse(side, k, ms) {
    const I = this.g.input;
    if (!I.xr) return;
    if (side === 'left' || side === 'right') I[side].pulse(k, ms);
  }

  finish(result) {
    const g = this.g;
    if (this.spec.legs) this.ran = this.state === 'live' ? Math.max(0, this.ran + g.legs.ran) : 0;
    this.state = 'done';
    this.result = result;
    this.diveNow = false;
    g.timeScaleTarget = 1;
    g.catchMarker.visible = false;
    if (g.ropeMarker) g.ropeMarker.visible = false;
    if (g.catchSky === this) g.catchSky = null;
  }

  // The landing ring for a skier (the ball finder draws it): where it comes down, shrinking as it
  // does; faded by the skill setting (hard: only while you judge it early on). null: none.
  ring(t, out) {
    const g = this.g, s = this.spec;
    if (!this.sky || this.state !== 'live' || g.settings.ballFinder === false) return null;
    // (one to go full length for: it goes on to where that is)
    const R = this._ring, to = s.legs && this.low && g.legs.long ? this.low : s, k = Math.min(1, (g.realDt || 0) * 5);
    R.x += (to.x - R.x) * k; R.z += (to.z - R.z) * k;
    out.x = R.x; out.z = R.z;
    out.scale = 0.3 + 0.9 * this.time(t);
    out.alpha = this.shows(t);
    out.under = this.under;
    return out.alpha > 0.01 ? out : null;
  }
  // The time there still is: 1 at the cut .. 0 at the take.
  time(t) { return clamp((this.tArrive - t) / Math.max(0.3, this.tArrive - this.tStart), 0, 1); }
  // How much of the help there is just now (the ring, the way to it): the better you are, the sooner you are on your own.
  shows(t) {
    const from = { easy: 0, medium: 0.25, hard: 0.55 }[this.g.settings.difficulty] ?? 0.25;
    return from > 0 ? clamp((this.time(t) - from * 0.5) / (from * 0.5), 0, 1) : 1;
  }
}
