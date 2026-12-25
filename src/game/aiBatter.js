// AI batter (when you bowl). Pure JS.
//
// It reads the delivery (imperfectly: seam/spin movement is only partly
// anticipated, plus timing/position noise by difficulty), chooses
// leave / defend / drive / pull / cut / flick, and generates an analytic bat
// swing that aims the sweet spot at the predicted ball position. It is also a
// bat-pose *provider* for the physics world, so contact is resolved by exactly
// the same swept collision as the player's bat: it can middle it, edge it,
// miss it or be bowled. After the bounce it gets one late, partial correction.

import { Vec3, Quat, Pose, clamp, lerp, smoothstep, angularVelocityFromQuats, hypot3 } from '../physics/math.js';
import { BatGeometry } from '../physics/bat.js';
import { predict, crossingAtZ } from '../physics/trajectory.js';
import { CONFIG } from '../config.js';
import { pitchNow } from './pitches.js';

export const AI_HOME = { x: -0.42, z: -1.0 };       // body position in stance (pads / LBW)
// Where the feet are in the stance (x, z): front (left) and back (right) foot.
export const STANCE_FEET = { L: [-0.31, -1.43], R: [-0.35, -0.95] };
const BASE = { x: -0.33, z: -1.19 };                // between the feet
const UP = new Vec3(0, 1, 0);
// The furthest he can play the ball (contact point: x from middle stump, height),
// arms and bat at full stretch from where his feet can get to. Beyond it he
// lets it go (under it if it is too high) rather than throw the bat at it.
// A block keeps the hands in by the ball, so it reaches less far (defOff).
export const REACH = { off: 1.1, defOff: 0.95, leg: -1.0, high: 2.0 };
const offReach = (type) => (type === 'defend' || type === 'backdef' ? REACH.defOff : REACH.off);
// (sx: where he stands across from his guard, + to off: stepped away to leg, -0.4 or so, he reaches that much less far to off)
export const canReach = (x, y, type, sx = 0) => x - sx <= offReach(type) && x - sx >= REACH.leg && y <= REACH.high;
// Where his pads are (x) for a ball he plays at (plan.C) or leaves: with the
// front leg by the ball, but never further to leg than his stance (a ball down
// the leg side goes past his legs, not into them).
export const padX = (plan) => plan && plan.away ? BASE.x - plan.away : Math.max(plan && plan.C ? plan.C.x - 0.14 : BASE.x, BASE.x);
// The front pad's box playing forward (AIBatter.padAt), for the ball's centre: the pad (16 cm across) and
// the ball's radius either side of the shin (`off` m to the off side of the foot); its middle `ahead` m
// behind the foot, reaching `front` toward the bowler (its face 2 cm ahead of the foot) and `back` behind.
const PAD = { off: 0.02, halfX: 0.12, ahead: 0.08, front: 0.1, back: 0.2 };
const NO_EX = { kind: null, dx: 0, dy: 0, dt: 0 };
const DEF_POS = 0.6;          // a defensive shot's placement error, x the swing's (skill.posSigma)
const HALF_VOLLEY_POS = 0.5;  // a drive at a half-volley's
const SWEEP_SURE = 0.5;       // a sweep's, down at the height of the ball and to a slow one, in place and in time; ...
const SLOG_SURE = 0.85;      // ...and a slog sweep's

// Rotation whose +Y = y and +Z = z (orthonormalised, right-handed).
export function basisQuat(y, z) {
  const Y = y.clone().normalize();
  const Z = z.clone().addScaled(Y, -z.dot(Y)).normalize();
  const X = new Vec3().crossVectors(Y, Z).normalize();
  return new Quat().setFromBasis(X, Y, Z);
}

// Stance: the arms hang, hands in front of the front thigh, the bat sloping back (36 degrees) to its toe on the turf behind the
// back foot, the face a little open.
const STANCE_POSE = new Pose(new Vec3(0, 0.69, -1.3), basisQuat(new Vec3(0, 0.809, -0.588), new Vec3(0.3, 0, -1)));
// Backlift as the bowler delivers: hands by the back hip, the toe of the bat
// lifted up toward second slip (about 45 degrees), face opened toward gully.
const READY_POSE = new Pose(new Vec3(0.02, 1.05, -1.0), basisQuat(new Vec3(-0.22, -0.7, -0.68), new Vec3(0.92, -0.15, -0.15)));
// Shouldering arms: bat lifted high inside the line.
const LEAVE_POSE = new Pose(new Vec3(-0.22, 1.42, -1.0), basisQuat(new Vec3(0.1, -0.55, -0.83), new Vec3(0, 0.83, -0.55)));
const DUCK_POSE = new Pose(new Vec3(-0.5, 0.62, -1.05), basisQuat(new Vec3(-0.25, 0.5, -0.83), new Vec3(0.3, 0.2, -0.93)));

// Shot templates.
//   zc     contact plane (z)          hand   hands relative to the contact point (sets the bat angle)
//   speed  sweet-spot speed (m/s)     th     swing angle at the top / at the finish (rad, contact = 0)
//   top    hands at the top of the backswing, relative to the body      topDir/topFace: bat there (optional)
//   fin    hands at the finish, relative to the contact point (C) or the contact hands (H)
//   roll   wrist roll about the handle at the top / finish (rad)
//   linW   how far (rad) the hands keep travelling with the bat either side of contact
export const SHOTS = {
  drive:   { zc: -1.95, hand: [0, 0.55, -0.16], speed: 14, th: [-2.6, 3.3], loft: 0.02, foot: 'front', handMove: 0.18, linW: 0.6,
             top: [0.31, 1.08, 0.2], fin: ['C', -0.1, 1.4, 0.34], roll: [0.45, -0.75], drop: 0.14, weight: 0.7 },
  defend:  { zc: -1.8, hand: [0, 0.55, -0.22], speed: 2.0, th: [-0.85, 0.1], loft: -0.1, foot: 'front', handMove: -2.0, linW: 0.1,
             top: [0.29, 0.98, 0.12], topDir: [0.15, 0.62, 0.77], topFace: [0.9, -0.25, -0.1], fin: null, roll: [0.25, 0], drop: 0.15, weight: 0.66 },
  // (the push: a forward defensive with soft hands, angled into a gap in front of square for a single -- played as a 'defend')
  push:    { zc: -1.8, hand: [0, 0.55, -0.22], speed: 2.0, th: [-0.85, 0.1], loft: -0.1, foot: 'front', handMove: -3.7, give: 5.5, linW: 0.1, ang: [0.2, 0.34],
             top: [0.29, 0.98, 0.12], topDir: [0.15, 0.62, 0.77], topFace: [0.9, -0.25, -0.1], fin: null, roll: [0.25, 0], drop: 0.15, weight: 0.66 },
  backdef: { zc: -1.2, hand: [0, 0.55, -0.18], speed: 2.0, th: [-0.75, 0.1], loft: -0.1, foot: 'back', handMove: -2.0, linW: 0.1,
             top: [0.29, 1.06, 0.3], topDir: [0.15, 0.62, 0.77], topFace: [0.9, -0.25, -0.1], fin: null, roll: [0.2, 0], drop: 0.04, weight: 0.36 },
  pull:    { zc: -1.7, hand: [-0.4, 0.06, 0.37], speed: 15, th: [-2.0, 2.6], loft: 0.1, foot: 'back', handMove: 0.12, linW: 0.5,
             top: [0.2, 1.3, 0.34], topDir: [-0.2, 0.72, 0.66], topFace: [0.7, -0.4, -0.3], fin: ['H', -0.1, 1.42, 0.3], roll: [0, -0.7], drop: 0.09, weight: 0.45 },
  cut:     { zc: -1.05, hand: [-0.36, 0.2, -0.93], speed: 13, th: [-1.8, 2.5], loft: -0.03, foot: 'back', handMove: 0.12, linW: 0.5,
             top: [0.24, 1.26, 0.3], topDir: [-0.15, 0.75, 0.64], topFace: [0.75, -0.3, -0.3], fin: ['H', -0.08, 1.46, -0.36], roll: [0, -0.6], drop: 0.07, weight: 0.4 },
  flick:   { zc: -1.95, hand: [0.06, 0.5, -0.12], speed: 10, th: [-1.9, 2.3], loft: 0.05, foot: 'front', handMove: 0.12, linW: 0.5,
             top: [0.3, 1.04, 0.2], fin: ['C', -0.32, 1.36, 0.05], roll: [0.3, -1.0], drop: 0.1, weight: 0.64 },
  // Down on the back knee, the front foot out to the pitch of a spinner's ball, the bat all but flat, round from the off side:
  // rolled over it, square or finer; or a full swing up under it, over midwicket (slog).
  sweep:   { zc: -2.85, hand: [-0.12, 0.15, 0.52], speed: 14, th: [-2.0, 2.5], loft: -0.05, foot: 'front', kneel: true, handMove: 0.12, linW: 0.5,
             top: [0.3, 1.02, 0.1], topDir: [-0.1, 0.8, 0.6], topFace: [0.75, -0.35, -0.3], fin: ['H', -0.25, 0.95, 0.3], roll: [0, -0.7], drop: 0.42, weight: 0.6 },
  slogsweep: { zc: -2.72, hand: [-0.16, 0.3, 0.45], speed: 16, th: [-2.0, 2.7], loft: 0.45, foot: 'front', kneel: true, handMove: 0.12, linW: 0.5,
             top: [0.3, 1.05, 0.12], topDir: [-0.1, 0.8, 0.6], topFace: [0.75, -0.35, -0.3], fin: ['H', -0.25, 1.35, 0.3], roll: [0, -0.7], drop: 0.38, weight: 0.6 },
};

const templateOf = (shot) => SHOTS[shot.push ? 'push' : shot.type === 'sweep' && shot.slog ? 'slogsweep' : shot.type];

// What the batter perceives about a delivery.
// (spinRead: how much of the spin he picks -- from the hand and the flight he reads turn better than
// late movement off the seam)
export function analyzeDelivery(state, readFactor = 1, cfg = CONFIG, spinRead = readFactor) {
  const s = state.clone();
  s.seamDeg *= readFactor;
  s.seamRandomScale = 0;
  s.spin.scale(spinRead);
  const pred = predict(s, { cfg, maxTime: 2.5, sampleEvery: 1 / 240, wicket: true, stop: (b) => b.pos.z > 1.2 || b.bounces > 1 });
  const b0 = pred.bounces[0];
  const length = b0 ? -b0.pos.z : -1;
  const at = crossingAtZ(pred, -1.2) || { x: 0, y: 0.5, t: 0.5 };
  return { pred, length, xb: at.x, yb: at.y, tb: at.t, hitsStumps: !!pred.wicketHit, speed: state.vel.length(), state };
}

// How full a ball is for driving (1 = a half-volley, 0 = a good length): the length he can get
// forward to and meet it as it lands, longer the slower it is.
export const fullness = (L, speed = 33) => clamp((3.3 + 0.035 * speed - L) / 1.2, 0, 1);
// The length that is hardest to play at this pace (neither forward nor back): about 6.5 m from a
// fast bowler, 4.5 m from a spinner.
export const goodLength = (speed = 33) => 1.0 + 0.15 * speed;

// The way the ball goes for the way he means to hit it (rad): the bat turns it further than its face, and the
// slower he hits it the further: a push goes three or four times as far round. Measured, tests/gaps.test.js.
const TURN = {
  drive: (a, sp) => a * (sp < 27.5 ? 1.5 : 1.72), push: (a, sp) => a * (sp < 27.5 ? 3.0 : 3.9) - 0.08,
  pull: (a) => a * 1.37 - 0.12, flick: (a) => a * 1.78, cut: (a) => a * 1.25,
  sweep: (a) => a * 1.12 - 0.3, slogsweep: (a) => a * 1.25 - 0.14,
};
// How fast it leaves the bat along the ground, and how far off the way he means it goes (rad).
const OFF_BAT = { drive: 33, push: 8.5, pull: 32, flick: 24, cut: 28, sweep: 24 }, STRAY = { drive: 0.06, push: 0.16, pull: 0.12, flick: 0.06, cut: 0.1, sweep: 0.12 };
// Where he can hit it to: how far round from the natural line, either way (rad, the bat), in steps.
const ROOM = { drive: [-0.26, -0.13, 0, 0.13, 0.26], pull: [-0.24, -0.12, 0, 0.12, 0.24], flick: [-0.28, -0.14, 0, 0.12], cut: [-0.24, -0.12, 0, 0.12], sweep: [-0.26, -0.13, 0, 0.13, 0.26] };
const FORCE = 1.1;          // runs it costs him (the chance of a mishit) to hit it as far round as he can

// The field he sees (info.men, gaps.js FieldRead) and where he hits it: into the gap nearest the natural way.
function intoGap(type, ang, info, r, lo, hi) {
  const sp = info.speed || 33;
  let best = -Infinity, at = ang;
  for (const d of ROOM[type]) {
    const a = clamp(ang + d, lo, hi);
    const v = info.men.runs(TURN[type](a, sp), OFF_BAT[type], STRAY[type]) - FORCE * (d / 0.26) ** 2 + 0.8 * r();
    if (v > best) { best = v; at = a; }
  }
  return at;
}
// ...and the push for one: to leg or to off, squarer or straighter.
function pushGap(xb, info, r) {
  const sp = info.speed || 33, own = clamp(xb * 0.3, -0.06, 0.08);
  let best = -Infinity, at = 0;
  for (const s of [-1, 1]) for (const m of [0.15, 0.22, 0.29, 0.35]) {
    const a = s * m + own;
    // (off the stumps the natural side is leg, outside off it is off)
    const v = info.men.runs(TURN.push(a, sp), OFF_BAT.push, STRAY.push) + s * clamp(1.6 * (xb - 0.12), -0.3, 0.3) + 0.5 * r();
    if (v > best) { best = v; at = a; }
  }
  return at;
}

// The sweep: to a spinner, at a ball on a length that he can get his pad to, on the stumps or his legs. How often is
// skill.sweep: more when he is going for it, less at one outside off (across the line), and as the field leaves room
// for it behind square. 0 for any other ball.
const SWEEP = { from: 3.6, to: 5.4, leg: -0.32, off: 0.3, high: 0.9, fine: -1.5, slog: -0.92 };
function sweeps(info, skill, aggression) {
  const { length: L, xb, yb, men } = info;
  if (!(info.speed < 27.5) || info.pre || L < SWEEP.from || L > SWEEP.to || xb < SWEEP.leg || xb > SWEEP.off || yb > SWEEP.high) return 0;
  const room = men ? clamp(0.45 + 0.35 * men.runs(TURN.sweep(SWEEP.fine), OFF_BAT.sweep, STRAY.sweep), 0.45, 1.5) : 1;
  return (skill.sweep ?? 0) * (0.4 + aggression) * (xb > 0.14 ? 0.6 : 1) * lerp(1, room, Math.min(1, 1.5 * (skill.gaps ?? 0)));
}
// (in the air with a man back under it he thinks again, the more so the better he reads a field; nobody back at all: over the top)
const overTop = (men, dir, skill) => (!men ? 1 : men.out === 0 ? 1.2 : 1 - lerp(CONFIG.ai.under, 1, Math.min(1, 1.5 * (skill.gaps ?? 0))) * men.back(dir));

// Shot selection. info from analyzeDelivery; skill = CONFIG.ai[difficulty];
// info.men: the field he plays to (gaps.js FieldRead), or none: he takes no account of it. He looks for the gap as
// often as he is good at it (skill.gaps, 0..1); a man back on the rope he sees well enough whoever he is.
// aggression 0..1. Returns { type, ang, loft, push?, pow }.
//   A half-volley he drives when he means to go for it (more readily the more he attacks); a
//   good-length ball he defends, leaves outside off, or pushes into a gap for one -- driven only
//   when he must score (aggression high), and then on the up, along the ground. pow scales the
//   swing: a drive's power with how full the ball is.
export function chooseShot(info, skill, aggression, rng = Math.random) {
  const r = typeof rng === 'function' ? rng : Math.random;
  const { length: L, xb, yb, hitsStumps, men } = info;
  const sp = info.speed || 33;
  const full = fullness(L, sp);
  const attack = r() < aggression;
  const mistake = r() < skill.mistakeRate;
  let type, push = false, pow = 1, glance = false, dab = false, dig = false, slog = false;
  const down = sweeps(info, skill, aggression);
  if (down > 0 && r() < down) {
    type = 'sweep';
    slog = attack && r() < (0.15 + 0.6 * aggression) * overTop(men, TURN.slogsweep(SWEEP.slog), skill);
    pow = slog ? 0.8 + 0.28 * r() : attack ? 1 : 0.72 + 0.2 * r();
  } else if (L < 0) type = 'drive';                                // full toss: hit it
  else if (yb > 1.3) {                                      // bouncer
    if (xb > 0.35 && attack) type = 'cut';
    else if (attack || (yb < 1.6 && r() < 0.5)) type = 'pull';
    else type = 'duck';
  } else if ((L > 8.0 && yb > 0.75) || (sp < 27.5 && L > goodLength(sp) + 1.4)) {   // short of a length (from a spinner: the long hop)
    // (short and wide, or short at the body: the bad ball he is waiting for -- cut or pulled more often than not)
    if (xb > 0.3) type = attack || mistake || r() < 0.55 ? 'cut' : 'leave';
    else if (xb < -0.12) type = attack || r() < 0.7 ? 'pull' : 'backdef';
    else type = hitsStumps ? ((attack || r() < 0.35) && yb > 0.95 ? 'pull' : 'backdef') : (attack || r() < 0.55 ? 'pull' : 'leave');
  } else if (L < 1.5) {                                     // yorker: dig it out
    // (expecting it -- the last few have been full -- he is ready to come down on it and squeeze it
    // into a gap for one, or open the face to third man, rather than just keep it out; stepped away
    // to leg to make room, he jams it out through the off side, or squeezes it past the keeper)
    const e = info.expect || 0;
    if (info.pre === 'away') { if (r() < 0.3) { type = 'defend'; dig = dab = true; } else type = 'drive'; }
    else if (info.pre === 'across') type = 'flick';                // (shuffled across: worked off his pads to leg)
    else if (xb < -0.25) type = 'flick';
    else if (xb > 0.55) type = attack ? 'drive' : 'leave';
    else if (attack && r() < 0.3) type = 'drive';
    else { type = 'defend'; dig = e > 0 && r() < 0.15 + 0.6 * e; dab = dig && xb > -0.05 && r() < 0.45; if (dig && sp < 27.5) { push = true; dig = dab = false; } }
    pow = info.pre === 'across' ? 0.85 : 0.55;
  } else if (full > 0) {                                    // pitched up: the half-volley is there to drive
    const drive = r() < Math.min(0.95, (0.4 + 0.6 * full) * (0.6 + aggression));
    if (xb > 0.55) type = drive || mistake ? 'drive' : 'leave';
    else if (xb < -0.22) { type = 'flick'; pow = 0.8 + 0.2 * full; }      // on the pads and pitched up: clipped away
    else if (drive) type = 'drive';
    else { type = 'defend'; push = r() < 0.45 + 0.3 * aggression; }
    if (type === 'drive') pow = 0.72 + 0.28 * full;
  } else {                                                  // good length
    // on the pads: worked firmly square when he is looking to score, else glanced fine
    if (xb < -0.2) { type = 'flick'; if (attack || r() < 0.4) pow = 0.85; else { pow = 0.55; glance = true; } }
    else if (xb > 0.22 && !hitsStumps) {                    // outside off: leave it, or a push / run it down to third man
      // (in the corridor he plays at it more often than not; a wide one he leaves unless he is after it)
      // (width and a bad length: a wide one back of a length he cuts, a wide one up to him he square
      // drives; a wide one on a good length he lets go unless he is after it)
      const gl = goodLength(sp);
      const width = xb > 0.45 && (L > gl + 0.5 || L < gl - 1.5) && (attack || r() < 0.5);
      type = width ? (L > gl - 0.3 ? 'cut' : 'drive') : (xb < 0.45 && r() < 0.45 + 0.6 * aggression) || mistake ? 'defend' : 'leave';
      if (type === 'defend') { push = r() < 0.6 + 0.3 * aggression; dab = push && r() < 0.4; }
      if (type === 'drive') pow = 0.7;
    } else if (!hitsStumps && aggression > 0.7 && r() < aggression - 0.6) { type = 'drive'; pow = 0.5; }   // on the up (not at one on the stumps): he has to score
    // (going for it, he backs himself to hit a good-length ball over the top: the slog -- it goes for six, or he
    // does not get to the pitch of it and it goes up, a skier for the man in the deep: skill.slog, DECISIONS CM5)
    else if (attack && !hitsStumps && aggression >= (skill.slogFrom ?? SLOG_FROM) && r() < (skill.slog ?? 0) * aggression) { type = 'drive'; pow = 1; slog = true; }
    else { type = 'defend'; push = r() < 0.85 + 0.2 * aggression; }
  }
  // (to a spinner he pushes into the ring for one as he does to the quicks -- the keeper standing up leaves
  // it to the ring, fielding.js; a block he plays down, a dead bat over the ball, so it drops at his feet,
  // not to the man at bat-pad)
  const deadBat = type === 'defend' && !push && sp < 27.5;
  if (type === 'duck') return { type: 'leave', duck: true, ang: 0, loft: 0, pow: 1 };
  if (type === 'leave') return { type: 'leave', ang: 0, loft: 0, pow: 1 };
  const t = templateOf({ type, push, slog });
  let ang = 0;
  const sees = men ? r() < (skill.gaps ?? 0) : false;
  // (backed away to leg: hit inside-out through extra cover -- jammed out from a yorker, straighter still)
  if (type === 'drive' && info.pre === 'away') ang = L >= 0 && L < 1.5 ? clamp(xb * 1.1, -0.1, 0.4) : clamp(xb * 1.3, 0, 0.5);
  else if (type === 'drive') { ang = clamp(xb * 2.2, -0.55, 0.8); if (sees) ang = intoGap('drive', ang, info, r, -0.55, 0.85); }
  else if (dig) ang = dab ? 0.42 + 0.15 * r() : (r() < 0.5 ? -1 : 1) * (0.2 + 0.18 * r());   // dug out: squeezed to third man, or angled into a gap
  else if (dab) ang = 0.5 + 0.15 * r();                            // opened the face: down to third man
  // into the gap in front of square: off the stumps to leg (into the bigger gap), outside off to the off side
  else if (push && sees) ang = pushGap(xb, info, r);
  else if (push) ang = (r() < clamp(0.75 - 3 * xb, 0.2, 0.85) ? -1 : 1) * (t.ang[0] + (t.ang[1] - t.ang[0]) * r()) + clamp(xb * 0.3, -0.06, 0.08);
  else if (deadBat) ang = clamp(xb * 0.5, -0.12, 0.15);
  else if (type === 'defend' || type === 'backdef') ang = clamp(xb * 1.1, -0.3, 0.4);
  else if (type === 'pull') { ang = -0.75 + (r() - 0.5) * 0.4; if (sees) ang = intoGap('pull', ang, info, r, -1.05, -0.45); }
  else if (type === 'cut') { ang = 1.2 + (r() - 0.5) * 0.3; if (sees) ang = intoGap('cut', ang, info, r, 0.95, 1.4); }
  // (swept behind square, finer the straighter it is; or up and over midwicket)
  else if (type === 'sweep' && slog) ang = SWEEP.slog + (r() - 0.5) * 0.24;
  else if (type === 'sweep') { ang = SWEEP.fine + 0.4 * clamp(-xb, -0.2, 0.3) + (r() - 0.5) * 0.36; if (sees) ang = intoGap('sweep', ang, info, r, -1.9, -1.15); }
  else if (glance) ang = -0.95 - 0.25 * r();                       // helped round the corner to fine leg
  else if (type === 'flick') { ang = -0.45 + (r() - 0.5) * 0.3; if (sees) ang = intoGap('flick', ang, info, r, -0.8, -0.2); }   // worked through midwicket, not swiped across the line
  const air = TURN[type] ? overTop(men, TURN[type](ang, sp), skill) : 1;
  let loft = t.loft;
  // (in the air only off a ball he can get under: a half-volley, a full toss, a short one)
  // (over the top only when he goes for it -- and then properly over the top, not a chip to the ring; otherwise kept down)
  // (the pull: in the air the more he goes for it -- unless, with a man back on the leg side, he rolls his
  // wrists and keeps it down, as a better batter does more often: skill.keepDown, DECISIONS CM5)
  if (type === 'pull') loft += r() < (men ? 1 - (1 - (skill.keepDown ?? 0)) * air : skill.keepDown ?? 0) ? -0.12 : aggression * 0.3 * r();
  else if (type === 'sweep') loft = slog ? t.loft + (r() - 0.5) * 0.12 : t.loft;
  else if (slog) loft = 0.3 + 0.15 * r();
  else if (type === 'drive' && (L < 0 || (full > 0.25 && L >= 1.5))) loft = attack && r() < ((skill.loftDrive ?? 0.3) + 0.9 * aggression) * air ? 0.26 + 0.14 * r() : -0.12;   // (a half-volley comes up off the pitch: a face kept over it)
  else if (type === 'drive') loft = -0.06;
  else if (deadBat) loft = -0.28;
  return push ? { type, push, ang, loft, pow } : slog ? { type, ang, loft, pow, slog } : { type, ang, loft, pow };
}

const SLOG_FROM = 0.45;      // the slog only when he is going for it (a batter content to bat time keeps the good-length ball down)
const SLOG_MISCUE = 1;        // (a good-length ball hit over the top: skied as often as a half-volley -- skill.miscue; it is hit harder)
const hermite = (p0, m0, p1, m1, s) => {
  const s2 = s * s, s3 = s2 * s;
  return p0 * (2 * s3 - 3 * s2 + 1) + m0 * (s3 - 2 * s2 + s) + p1 * (-2 * s3 + 3 * s2) + m1 * (s3 - s2);
};
const _Y = new Vec3(0, 1, 0);

const GROUND = 0.5;           // m: how far down the pitch his back foot or his bat still reaches the crease
// Down the pitch he hits it, finishes the shot and, unless he runs, steps back to his ground at a walk: from
// `after` s on, `perM` s a metre (`least` s at least). Beaten he does not wait: AIBatter.retreat.
const WALK = { after: 1.05, perM: 1, least: 1 };
// Where f, rising over 0..1, crosses zero.
function solve01(f) {
  let a = 0, b = 1;
  for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (f(m) < 0) a = m; else b = m; }
  return b;
}

export class AIBatter {
  constructor(cfg = CONFIG) {
    this.cfg = cfg;
    this.geom = new BatGeometry(cfg.bat);
    this.R = cfg.ball.radius;
    this.plan = null;
    this.skill = cfg.ai.medium;
    this.aggression = 0.4;
    this.expect = 0;                  // how much he expects the full one (sawLength)
    this.tReady = null;               // when the backlift started (the bowler is about to deliver)
    this.stancePose = STANCE_POSE.clone();
    this._pose = new Pose(); this._pre = new Pose(); this._sw = new Pose();
    this._p1 = new Pose(); this._p2 = new Pose();
    this._q = new Quat(); this._q2 = new Quat();
    this._v = new Vec3(); this._cTmp = new Vec3(); this._on = new Vec3();
  }

  setDifficulty(d) { this.skill = this.cfg.ai[d] || this.cfg.ai.medium; }

  // What he has been getting: expect (0..1) goes up with each full one (a yorker, or the full toss or
  // half-volley that one came out as) and down with each that is not (CONFIG.ai.fullBall). A batter at
  // the death knows when the bowler is going for the toes.
  sawLength(L) {
    const F = this.cfg.ai.fullBall;
    if (!F) return;
    this.expect = this.expect * (1 - F.learn) + (L < F.len ? F.learn : 0);
  }

  // Before the ball is bowled, from what he expects: set up for the full one (CONFIG.ai.fullBall; the
  // skill's premed). 'out' -- stand a stride out of his crease, so the yorker is a full toss to him; 'away'
  // -- back away to leg, so it is outside his off stump with room to hit it through the off side. Either
  // way he is committed, and a ball of another length catches him out of position. null: neither.
  // To the spinner (slower: he has time to get there) the same two ideas: 'charge' -- down the pitch to it,
  // a long stride or two (spinOutM m), and drive the full toss that makes; or 'across' -- shuffle across to
  // off (acrossM m), so the full one on the stumps is on his pads, and work it away into the leg side (his
  // pads in line now: miss it and he is LBW; beaten down the pitch, stumped).
  premeditate(r, speed) {
    const F = this.cfg.ai.fullBall;
    if (!F) return null;
    const p = (this.skill.premed ?? 0) * clamp((this.expect - F.from) / F.span, 0, 1) * (0.5 + this.aggression);
    if (!(p > 0) || !(r() < p)) return null;
    const j = (m) => m[0] + (m[1] - m[0]) * r();
    if (speed < 27.5) return r() < F.spinOut ? { kind: 'charge', d: j(F.spinOutM) } : { kind: 'across', d: j(F.acrossM) };
    return r() < F.out ? { kind: 'out', d: j(F.outM) } : { kind: 'away', d: j(F.awayM) };
  }

  // A particular batter: profile.sigma scales the timing / placement errors
  // of the difficulty's standard batter (1 = standard, more = worse).
  setProfile(d, profile = null) {
    const base = this.cfg.ai[d] || this.cfg.ai.medium;
    const k = profile ? profile.sigma : 1;
    this.skill = { ...base, timingSigma: base.timingSigma * k, posSigma: base.posSigma * k, mistakeRate: Math.min(0.5, base.mistakeRate * k), miscue: (base.miscue ?? 0) * k, keepDown: Math.min(1, (base.keepDown ?? 0) / k), slog: (base.slog ?? 0) * k };
  }

  reset() { this.plan = null; this.tReady = null; }
  // (a new innings, or a new game: he has seen nothing yet)
  forget() { this.expect = 0; }

  // The bowler is in the delivery stride: pick the bat up.
  setReady(t) { if (this.tReady == null) this.tReady = t; }

  // How much he goes for it against this field: nobody back, he takes it on; the men spread, he takes what is there.
  eager(men) { return men ? clamp(this.aggression + (men.out <= 1 ? 0.06 : men.out >= 4 ? -0.08 : 0), 0, 1) : this.aggression; }

  // Called at release with the live ball state (cloned) and the release time.
  // opts.charge: 0..1 chance scale of coming down the pitch to a slow ball. opts.men: the field (gaps.js FieldRead).
  planDelivery(state, t0, rng = Math.random, opts = {}) {
    const r = typeof rng === 'function' ? rng : Math.random;
    const gauss = () => { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    if (this.tReady == null || this.tReady > t0 - 0.1) this.tReady = t0 - 0.1;
    const info = analyzeDelivery(state, this.skill.readFactor, this.cfg);
    const speed = hypot3(state.vel.x, state.vel.y, state.vel.z);
    // Set up for the full one before it is bowled (premeditate): the ball as he will meet it -- from a
    // stride down, its length that much less (inside 0.3 m: a full toss to him); backed away, its line
    // that much further outside his off stump.
    const exp = this.expect;
    const pre = this.premeditate(r, speed);
    this.sawLength(info.length);
    let rel = info;
    if (pre) {
      const down = pre.kind === 'out' || pre.kind === 'charge';
      const L = down ? (info.length < 0 || info.length - pre.d < 0.3 ? -1 : info.length - pre.d) : info.length;
      rel = { ...info, length: L, xb: info.xb + (pre.kind === 'away' ? pre.d : pre.kind === 'across' ? -pre.d : 0), pre: pre.kind };
    }
    rel.expect = exp; rel.men = opts.men || null;
    const eager = this.eagerNow = this.eager(rel.men);
    // (intent: a better batter backs himself to go after the ball he can hit)
    const shot = chooseShot(rel, this.skill, clamp(eager + (this.skill.intent || 0), 0, 1), r);
    const plan = { shot, info, t0, tCommit: t0 + this.cfg.ai.reactionTime, adv: 0, tBack: Infinity, tPass: t0 + (info.tb || 0.5), pre: null, away: 0, seen: null };
    if (shot.type === 'leave') {
      plan.leavePose = shot.duck ? DUCK_POSE : LEAVE_POSE;
      plan.tSwingStart = plan.tCommit + 0.25;
      plan.tSwingEnd = plan.tSwingStart;
      this.plan = plan;
      return plan;
    }
    if (pre) {
      plan.pre = pre.kind;
      if (pre.kind === 'out') plan.adv = pre.d;
      else if (pre.kind === 'away') plan.away = pre.d;
      else if (pre.kind === 'across') plan.away = -pre.d;
      else {                                            // (down the pitch to the spinner: he drives what he gets there)
        plan.adv = pre.d;
        shot.type = 'drive'; shot.push = false; shot.pow = 1;
        shot.ang = clamp(info.xb * 1.6, -0.5, 0.6);
        shot.loft = 0.08 + 0.2 * r();
        shot.charge = true;
      }
    }
    const sx = -plan.away;
    // Down the pitch to a slow, flighted ball (risk: beaten in the flight and stumped).
    const chance = (opts.charge ?? 0) * (0.25 + 0.75 * this.aggression);
    if (chance > 0 && !pre && speed < 27.5 && info.length > 2.6 && info.length < 8 && Math.abs(info.xb) < 0.45 && r() < chance) {
      plan.adv = clamp(info.length - 2.0, 0.6, 1.5);
      if (shot.type === 'sweep') { shot.slog = false; shot.pow = 1; }      // (he drives it instead)
      shot.type = 'drive';
      shot.ang = clamp(info.xb * 1.6, -0.5, 0.6);
      shot.loft = 0.08 + 0.2 * r();
      shot.charge = true;
    }
    // What goes wrong (if anything) in playing it: decided now, carried through the late correction.
    const ex = this.misplay(info, shot, speed, r, plan, rel);
    const T = templateOf(shot);
    let zc = T.zc - plan.adv;
    if (shot.type === 'drive' && !plan.adv && info.length >= 0 && info.length < 1.6) zc = -1.35; // dig out yorkers
    const c = crossingAtZ(info.pred, zc) || crossingAtZ(info.pred, -1.2);
    if (!c || !canReach(c.x, c.y, shot.type, sx)) {                     // out of reach: let it go
      const duck = !!c && c.y > REACH.high;
      plan.shot = { type: 'leave', duck, ang: 0, loft: 0 }; plan.adv = 0; plan.away = 0; plan.leavePose = duck ? DUCK_POSE : LEAVE_POSE;
      plan.tSwingStart = plan.tSwingEnd = plan.tCommit + (c ? 0.25 : 0); this.plan = plan; return plan;
    }
    // (a block is played late, under the eyes, with the hands by the ball: placed a good deal better than a swing)
    // (and a drive at a half-volley -- pitched up, nothing to read after it lands -- better than one at a good length, and better timed)
    // (set up for the full one and getting it -- a stride out to a full toss, backed away from the full one -- the same)
    const halfVolley = shot.type === 'drive' && ((!plan.adv && info.length >= 1.4 && info.length < 4.2) || (plan.pre && rel.length < 2.6));
    const sure = shot.slog ? SLOG_SURE : SWEEP_SURE;
    const ps = this.skill.posSigma * (shot.type === 'defend' || shot.type === 'backdef' ? DEF_POS : halfVolley ? HALF_VOLLEY_POS : shot.type === 'sweep' ? sure : 1);
    // (Cp: where he reads it -- his feet and pads go there; C: where the bat goes, with the misplay)
    const Cp = new Vec3(clamp(c.x + gauss() * ps, REACH.leg + sx, offReach(shot.type) + sx), clamp(c.y + gauss() * ps * 0.7, 0.06, REACH.high), c.z);
    const C = new Vec3(clamp(Cp.x + ex.dx, REACH.leg + sx, offReach(shot.type) + sx), clamp(Cp.y + ex.dy, 0.04, REACH.high), c.z);
    const Tc = t0 + c.t + gauss() * this.skill.timingSigma * pitchNow().late * (halfVolley ? HALF_VOLLEY_POS : shot.type === 'sweep' ? sure : 1) + ex.dt;
    this.buildSwing(plan, T, shot, C, Tc, Cp);
    this.plan = plan;
    this.seen(this._true.pred, t0);
    return plan;
  }

  // A lesson (lessons.js): this stroke and no other, played as it is taught -- the ball read right, the bat put on it, no dice.
  // shot: { type, ang, loft, pow }. The plan, or null when that stroke cannot reach this ball.
  show(state, t0, shot) {
    if (this.tReady == null || this.tReady > t0 - 0.1) this.tReady = t0 - 0.1;
    const info = this._true = analyzeDelivery(state, 1, this.cfg), T = templateOf(shot), c = crossingAtZ(info.pred, T.zc);
    if (!c || !canReach(c.x, c.y, shot.type, 0)) return null;
    const plan = { shot: { ...shot }, info, t0, tCommit: t0 + this.cfg.ai.reactionTime, adv: 0, tBack: Infinity, tPass: t0 + (info.tb || 0.5), pre: null, away: 0, seen: null, ex: { kind: null, dx: 0, dy: 0, dt: 0 } };
    const C = new Vec3(c.x, c.y, c.z);
    this.buildSwing(plan, T, plan.shot, C, t0 + c.t, C.clone());
    this.plan = plan;
    this.seen(info.pred, t0);
    return plan;
  }

  // How hard a ball is to play (about 0.5 for a slow half-volley .. 1.5 for a quick yorker or one
  // that moves late): its pace, the movement he did not pick (m at the stumps), the length (a
  // good length is hardest to get forward or back to; a yorker hardest of all) and the line
  // (at the stumps or in the corridor outside off he has to play).
  // (expecting the yorker -- info.expect -- he is ready for it, and it is that much less hard; set up for the
  // full one -- info.pre -- and it is not, he is caught out of position: CONFIG.ai.fullBall)
  static hardness(info, speed, misread, cfg = CONFIG) {
    const L = info.length, F = cfg.ai.fullBall || {};
    const pace = clamp((speed - 18) / 20, 0, 1.1);
    const len = (L < 0 ? 0 : Math.exp(-(((L - goodLength(speed)) / 1.5) ** 2)) + (L < 1.6 ? 0.8 * (1 - (F.ready ?? 0) * (info.expect || 0)) : 0))
      * (info.pre && L > 2.6 ? F.caught ?? 1 : 1) + (info.pre ? (F.move ?? 0) : 0);   // (on the move as it is bowled)
    const move = clamp(misread / 0.06, 0, 1);
    const line = info.xb > -0.15 && info.xb < 0.32 ? 1 : 0.6;
    return (0.2 + 0.4 * pace + 0.5 * len * (0.3 + 0.7 * pace) + 0.2 * move) * line;
  }

  // The misplay on this ball, if any, as plan.ex = { kind, dx, dy, dt }: the bat's error from where
  // he read the ball (dx across, + off side; dy up) and from when (dt, + late), which the late
  // correction after the bounce does not take out. Its chance is the difficulty's skill.err times
  // how hard the ball is (more when he is going for his shots); what it is depends on the ball:
  //   full and straight / a yorker: playing across the line (a flick, the pad in line), late on it,
  //     stuck on the crease to a yorker (back pad), under it (bowled) or outside the line (the gate);
  //   a good length on the stumps: through the gate, down the wrong line (the pad in line), the outside edge,
  //     late, the leading edge (it balloons);
  //   outside off: the outside edge (behind), beaten outside it, the leading edge or late;
  //   a drive: the edge, early (in the air), late; a lofted one skied (its own chance: skill.miscue);
  //   the pull and cut: the top edge, under it, early, late;
  //   the sweep: over it (the pad in line), the top edge, early, late.
  // The shot may change ('across' plays the flick; 'crease' the back-foot block).
  // rel: the ball as he meets it (planDelivery: from a stride down the pitch, or backed away to leg), info by default.
  misplay(info, shot, speed, r, plan, rel = info) {
    const ex = plan.ex = { kind: null, dx: 0, dy: 0, dt: 0 };
    if (shot.type === 'leave') return ex;
    const tr = this._true = analyzeDelivery(info.state, 1, this.cfg);
    const misread = Math.hypot(tr.xb - info.xb, 0.5 * (tr.yb - info.yb));
    const H = AIBatter.hardness(rel, speed, misread, this.cfg);
    const sweep = shot.type === 'sweep', attacking = shot.type === 'drive' || shot.type === 'pull' || shot.type === 'cut' || sweep || shot.charge;
    // (to a spinner he has longer to see it: a misplay is rarer -- the men round the bat punish the ones he makes)
    // (errFull: a better batter is surer against the full straight one -- his misplays come more at a good length)
    const fullStraight = (info.hitsStumps || Math.abs(info.xb) < 0.12) && rel.length >= 0 && (rel.length < 1.6 || fullness(rel.length, speed) > 0);
    // (and what this pitch does to that kind of bowling: pitches.js)
    const p = clamp(this.skill.err * (speed < 27.5 ? pitchNow().spin : pitchNow().pace) * (fullStraight ? this.skill.errFull ?? 1 : 1) * H * (attacking ? 1.3 : 1) * (0.55 + 0.9 * (this.eagerNow ?? this.aggression)) * (speed < 27.5 ? 0.65 : 1), 0, 0.85);
    ex.p = p; ex.H = H;
    // The slog skied: going over the top (a lofted drive) he gets under it, off the bottom of the bat --
    // up, and not far: a skier for the man in the deep or the one running back from the ring. More when
    // he has to go for it (the asking rate, the pressure of the dots: his aggression), more from the tail;
    // less off the spinner (down the pitch to him he is more often to the pitch of it), and less hit
    // straight back over the bowler's head at one on the stumps than slashed at one with width.
    // (the slog sweep, across the line and down on one knee: under it as often as a slog off a quick bowler)
    if ((shot.type === 'drive' || (sweep && shot.slog)) && shot.loft > 0.2 && r() < clamp((this.skill.miscue ?? 0) * (0.4 + this.aggression) * (sweep ? 1 : speed < 27.5 ? 0.35 : 1) * (info.hitsStumps ? 0.3 : 1) * (shot.slog ? SLOG_MISCUE : 1), 0, 0.8)) {
      ex.kind = 'skied'; shot.loft += 0.15 + 0.15 * r(); shot.pow = (shot.pow ?? 1) * 0.6;
      return ex;
    }
    // Down the pitch to the spinner and beaten in the flight: it dips on him short of where he went to
    // meet it and turns past the bat -- the keeper, standing up, has the bails off before he is back
    // (or it hits the stumps). A wicket that needs no catch (its own chance: skill.flight).
    // (set up to go down to the full one, he gets to the pitch of it more often: half as often beaten in the flight)
    if (shot.charge && r() < (this.skill.flight ?? 0) * (plan.pre === 'charge' ? 0.5 : 1)) {
      const j = (a, b) => a + (b - a) * r();
      ex.kind = 'flight'; ex.dx = (r() < 0.5 ? -1 : 1) * j(0.16, 0.26); ex.dy = j(0.06, 0.14); ex.dt = -j(0.02, 0.05);
      return ex;
    }
    if (!(r() < p)) return ex;
    const u = r(), j = (a, b) => a + (b - a) * r(), L = rel.length;
    const straight = info.hitsStumps || Math.abs(info.xb) < 0.12;
    let kind;
    // (backed away to leg and swinging at one on the stumps: missed, it is bowled -- under it, past the edge, late or the inside edge on)
    if (plan.pre === 'away' && shot.type === 'drive') kind = u < 0.3 ? 'under' : u < 0.55 ? 'edge' : u < 0.8 ? 'miss' : 'late';
    // (the sweep: over the ball, his pad behind it; off the top edge, up in the air; too soon or too late)
    else if (sweep) kind = u < 0.4 ? 'over' : u < 0.7 ? 'top' : u < 0.82 ? 'early' : 'late';
    else if (shot.type === 'pull' || shot.type === 'cut') kind = u < 0.45 ? 'top' : u < 0.6 ? 'under' : u < 0.8 ? 'early' : 'late';
    else if (straight && L >= 0 && L < 1.6) kind = u < 0.35 ? 'crease' : u < 0.6 ? 'across' : u < 0.75 ? 'under' : 'late';
    else if (straight && L >= 0 && fullness(L, speed) > 0 && !shot.charge) kind = u < 0.45 ? 'across' : u < 0.75 ? 'late' : u < 0.85 ? 'gate' : 'edge';
    else if (shot.type === 'drive') kind = u < 0.4 ? 'edge' : u < 0.75 ? 'early' : u < 0.9 ? 'late' : 'gate';
    // (to the spinner's turning ball more often down the wrong line: the off-break into the pad)
    else if (straight) { const ln = (this.skill.line ?? 0.14) * (speed < 27.5 ? 1.5 : 1); kind = u < 0.1 ? 'gate' : u < 0.1 + ln ? 'line' : u < 0.55 ? 'edge' : u < 0.7 ? 'late' : 'lead'; }
    else kind = u < 0.2 ? 'edge' : u < 0.6 ? 'miss' : u < 0.85 ? 'lead' : 'late';
    ex.kind = kind;
    switch (kind) {
      // across the line: the flick at a straight ball, front pad planted in line with it
      case 'across': shot.type = 'flick'; shot.push = false; shot.ang = -0.7 - 0.25 * r(); shot.loft = SHOTS.flick.loft; shot.pow = 0.8; ex.dx = -j(0.14, 0.24); ex.dt = j(0, 0.02); break;
      // stuck on the crease to a yorker: the back-foot block, late and coming down over it (the back pad)
      case 'crease': shot.type = 'backdef'; shot.push = false; shot.ang = 0; shot.loft = SHOTS.backdef.loft; ex.dt = j(0.08, 0.11); ex.dy = 0.04; break;
      // late on it: the front pad gets there before the bat (more in line with a full straight one)
      case 'late': ex.dt = j(0.05, 0.09); if (straight && L >= 0 && L < 4.2) ex.inside = 0.12; break;
      case 'early': ex.dt = -j(0.03, 0.06); if (shot.type === 'drive') shot.loft += 0.1 + 0.15 * r(); break;
      // the leading edge: early on it, the face closing, the ball off the front of the bat -- it balloons
      // up into the ring (a dolly for cover or midwicket, coming down out of the sky)
      case 'lead': ex.dx = -j(0.03, 0.06); ex.dt = -j(0.03, 0.06); shot.loft += 0.4 + 0.2 * r(); break;
      case 'gate': ex.dx = j(0.12, 0.16); break;       // outside the line: through the gate between bat and pad
      // down the wrong line: the bat outside it, the front pad across in line with the ball (beaten on the inside, hit on the pad)
      case 'line': ex.dx = j(0.1, 0.14); ex.inside = 0.04; break;
      case 'edge': ex.dx = -j(0.05, 0.09); break;      // inside the line: the outside edge, thick to thin
      case 'miss': ex.dx = -j(0.2, 0.26); break;       // well inside it: beaten, past the outside edge
      case 'under': ex.dt = j(0.09, 0.11); break;      // (late coming down on the yorker: under the bat)
      case 'top': ex.dy = -j(0.06, 0.1); break;
      case 'over': ex.dy = j(0.12, 0.18); break;       // (it kept low, or he was down too soon)
    }
    return ex;
  }

  buildSwing(plan, T, shot, C, Tc, Cp = C) {
    const g = this.geom, R = this.R;
    const dir = new Vec3(Math.sin(shot.ang) * Math.cos(shot.loft), Math.sin(shot.loft), -Math.cos(shot.ang) * Math.cos(shot.loft)).normalize();
    const f = dir.clone();
    const u = new Vec3(...T.hand).normalize();
    u.addScaled(f, -u.dot(f));
    if (u.lengthSq() < 1e-6) u.copy(UP);
    u.normalize();
    const x = new Vec3().crossVectors(u, f).normalize();
    const qc = new Quat().setFromBasis(x, u, f);
    const Sl = new Vec3(0, g.sweetY, g.faceZ);
    const Sw = C.clone().addScaled(f, -R);
    const Hc = Sw.clone().sub(Sl.clone().applyQuat(qc));
    const r = Sw.clone().sub(Hc);
    const A = new Vec3().crossVectors(r, f).normalize();
    const power = (0.85 + 0.3 * this.aggression) * (shot.pow ?? 1);
    const speed = T.speed * power;
    const omega = speed / Math.max(0.2, r.length());
    const adv = plan.adv || 0;
    plan.Tc = Tc; plan.TcFrom = Tc; plan.TcTo = Tc;
    if (adv > 0) { plan.tBack = Tc + WALK.after; plan.backT = Math.max(WALK.least, adv * WALK.perM); }
    plan.C = C.clone(); plan.Cfrom = C.clone(); plan.Cto = C.clone(); plan.Cp = Cp.clone();
    plan.blendStart = -1; plan.blendDur = 0.08;
    plan.qc = qc; plan.Hc = Hc; plan.A = A; plan.omega = omega;
    plan.handVel = f.clone().scale(speed * T.handMove);
    // (soft hands for the push: the bat gives with the ball as much as its pace needs for it to come off
    // at about T.give m/s -- the ball comes off at e (v - g) - g for a bat going back at g, e about 0.48)
    if (T.give && plan.info) plan.handVel.copy(f).scale(-clamp((0.48 * (plan.info.speed || 33) - T.give) / 1.48, 0, 9));
    plan.lin = plan.handVel.clone().scale(1 / omega);          // hand travel per radian at contact
    plan.linW = T.linW;
    // Swing arc: a bigger backlift and a fuller finish when going hard.
    const full = T.speed > 5 ? 0.82 + 0.3 * this.aggression : 1;
    const th0 = T.th[0] * (T.speed > 5 ? 0.9 + 0.15 * this.aggression : 1);
    const th1 = T.th[1] * full;
    plan.th = [th0, th1];
    // Timing: the bat accelerates from rest at the top to full speed at contact
    // and decelerates through the finish (cubic Hermite, so both ends are smooth).
    plan.Td = clamp(2.3 * Math.abs(th0) / omega, 0.14, Math.min(0.26, 2.9 * Math.abs(th0) / omega));
    plan.Tf = clamp(2.2 * th1 / omega, 0.1, Math.min(0.42, 2.9 * th1 / omega));
    plan.tSwingStart = Tc - plan.Td;
    plan.tSwingEnd = Tc + plan.Tf;
    plan.foot = T.foot;
    // Hands at the top of the backswing and at the finish (relative to the contact hands).
    const away = plan.away || 0;
    const bx = BASE.x - away, bz = BASE.z - adv;
    const top = new Vec3(bx + T.top[0], T.top[1], bz + T.top[2]);
    if (T.foot === 'front' && !adv) top.x += clamp(C.x * 0.35, -0.1, 0.18);
    plan.Dtop = top.sub(Hc).addScaled(plan.lin, -this.linTheta(th0, T.linW));
    if (T.fin) {
      const o = T.fin[0] === 'C' ? C : Hc;
      const fin = new Vec3(o.x + T.fin[1], T.fin[2], o.z + T.fin[3]);
      fin.y = Math.max(fin.y, Hc.y + 0.15);
      // A checked finish when not going hard.
      plan.Dfin = fin.sub(Hc).scale(0.55 + 0.45 * clamp(full, 0, 1)).addScaled(plan.lin, -this.linTheta(th1, T.linW));
    } else plan.Dfin = new Vec3();
    plan.roll = T.roll || [0, 0];
    // Bat orientation at the top where the arc alone would leave it wrong: cross-bat
  // shots (blade up behind the back shoulder) and the short-arc defensive shots
  // (toe still up toward the slips, not hanging down behind the hands).
    plan.qTopExtra = null;
    if (T.topDir) {
      const qTop = basisQuat(new Vec3(...T.topDir).scale(-1), new Vec3(...T.topFace));
      const qArc = new Quat().setFromAxisAngle(A, th0).multiply(qc);
      plan.qTopExtra = qArc.conjugate().multiply(qTop);
    }
    // Footwork (x, z of each foot at contact, before any advance down the
    // pitch is added) and where the weight goes.
    const feet = { L: [STANCE_FEET.L[0] - away, STANCE_FEET.L[1]], R: [STANCE_FEET.R[0] + 0.06 - away, STANCE_FEET.R[1] + 0.04] };
    const type = shot.type;
    const Cz = Cp.z + adv, Hz = Hc.z + adv;
    if (type === 'pull' || type === 'cut') {
      const cx = type === 'pull' ? clamp(Hc.x + 0.12, -0.75, -0.05) : clamp(Hc.x - 0.4, -0.5, 0.25);
      const cz = type === 'pull' ? clamp(Hz + 0.42, -1.25, -0.6) : clamp(Hz + 0.3, -1.2, -0.62);
      feet.R = [cx + 0.02, cz + 0.22];
      feet.L = type === 'pull' ? [cx - 0.2, cz - 0.36] : [cx + 0.06, cz - 0.34];
    } else if (T.kneel) {
      // the front foot out by the pitch of the ball, just to leg of where it comes; the back one drags up so that its knee can go down
      // (and behind his hands, so that the bat comes round in front of the pad)
      feet.L = [clamp(Cp.x - 0.1, -0.6, 0.3), clamp(Hz + 0.42, -2.3, -1.5)];
      feet.R = [STANCE_FEET.R[0] + 0.02, Math.min(STANCE_FEET.R[1], feet.L[1] + 0.95)];
    } else if (T.foot === 'front') {
      const reach = type === 'defend' ? 0.12 : type === 'flick' ? 0.17 : 0.14;      // foot to the pitch of the ball
      // (shuffled across to work it to leg: the front foot opens toward leg of the ball, the bat comes down outside the pad)
      const inside = plan.ex && plan.ex.inside != null ? plan.ex.inside : plan.pre === 'across' ? 0.14 : type === 'flick' ? 0.02 : 0.2;
      // (backed away: the front foot stays well to leg of the ball, the arms free to hit it)
      feet.L = away > 0 ? [clamp(Math.min(Cp.x - 0.5, STANCE_FEET.L[0] - 0.5 * away), -1.0, 0.42), clamp(Cz + reach, -2.3, -1.4)]
        : [clamp(Cp.x - inside, -0.6, 0.42), clamp(Cz + reach, -2.3, -1.4)];
      if (feet.L[1] - feet.R[1] < -1.05) feet.R[1] = feet.L[1] + 1.05;     // a long stride drags the back foot
    } else {
      feet.R = [clamp(Cp.x - 0.36 - (away > 0 ? 0.5 * away : 0), -0.9, 0.05), -0.68];      // (backed away: further to leg)
      feet.L = [feet.R[0] + 0.03, feet.R[1] - 0.44];
    }
    plan.feet = feet;
    plan.weight = T.weight ?? 0.5;
    plan.drop = T.drop ?? 0.08;
  }

  // The part of the hand travel that is tied to the bat's rotation saturates
  // away from contact (the hands "give" only around the ball).
  linTheta(theta, w) { return w * Math.tanh(theta / w); }

  // Late correction after the bounce, using the true ball state.
  // state = true ball state at time tState; the correction starts at tApply
  // (tState + reaction time).
  adjust(state, tState, tApply = tState + this.cfg.ai.bounceReaction) {
    const p = this.plan;
    const t = tApply;
    if (!p || p.shot.type === 'leave' || p.adjusted) return;
    const info = analyzeDelivery(state, 1, this.cfg);
    if (t <= p.Tc - 0.02) this.correct(p, info, tState, t);
    if (!state.batted) this.seen(info.pred, tState);
  }
  correct(p, info, tState, t) {
    p.adjusted = true;
    const c = crossingAtZ(info.pred, p.C.z);
    if (!c) return;
    const k = this.skill.adjust;
    const cur = this.currentC(t);
    p.Cfrom = cur.clone();
    const ex = p.ex || NO_EX;      // (the misplay stays in: he corrects his read of the ball, not his stroke)
    const sx = -(p.away || 0);
    p.Cto = cur.clone().lerp(new Vec3(clamp(c.x + ex.dx, REACH.leg + sx, offReach(p.shot.type) + sx), clamp(c.y + ex.dy, 0.04, REACH.high), c.z), k);   // (no further than he can reach)
    p.TcFrom = this.currentTc(t);
    p.TcTo = p.TcFrom + ((tState + c.t + ex.dt) - p.TcFrom) * k;
    p.blendStart = t;
  }

  // How the bat, as he is going to swing it, meets the ball of this prediction (pred, from time t). plan.seen: { t, Tc:
  // when he means to, hit: when it does (null: it does not), on: where on the bat (its own frame), miss, x: when and where
  // it then goes past, was: the one before }. For the picture only (render/strokes.js times the stroke by it): the swing
  // is as it was.
  seen(pred, t) {
    const p = this.plan, was = p.seen, hit = this.meetTime(pred, t), c = hit == null ? crossingAtZ(pred, p.C.z) : null;
    if (was) was.was = null;
    p.seen = { t, Tc: p.TcTo, hit, on: hit == null ? null : this._on.clone(), miss: c ? t + c.t : null, x: c ? c.x : null, was };
  }
  meetTime(pred, t0) {
    const S = pred.samples, Tc = this.plan.TcTo, a = new Vec3(), l0 = new Vec3(), l1 = new Vec3();
    for (let i = 1; i < S.length; i++) {
      const tA = t0 + S[i - 1].t, tB = t0 + S[i].t;
      if (tB < Tc - 0.15) continue;
      if (tA > Tc + 0.2) break;
      this.poseAt(tA, this._p1).toLocal(l0, a.set(S[i - 1].x, S[i - 1].y, S[i - 1].z));
      this.poseAt(tB, this._p2).toLocal(l1, a.set(S[i].x, S[i].y, S[i].z));
      const s = this.geom.sweep(l0, l1, this.R);
      if (s >= 0) { this._on.lerpVectors(l0, l1, s); return tA + s * (tB - tA); }
    }
    return null;
  }

  // The ball has gone past: get back in the crease (after coming down the pitch). When he is back in his ground
  // (GROUND m short of where he stands will do), and when he is well in, is as three metres a second from 0.3 s
  // on would have it; he gathers speed and pulls up on the way, as a man does.
  retreat(t) {
    const p = this.plan;
    if (!p || !(p.adv > 0) || p.beaten) return;
    const at = (m) => t + 0.3 + solve01((u) => 3 * u * smoothstep(0, 0.25, u) - Math.max(0, p.adv - m));
    p.beaten = true; p.tSafe = at(0.2);
    p.backT = 0.45 + 0.25 * p.adv;
    p.tBack = at(GROUND) - p.backT * solve01((u) => smoothstep(0, 1, u) - Math.max(0, 1 - GROUND / p.adv));
  }
  // He never left it, or is well back in it: nothing there for the keeper.
  safe(t) { const p = this.plan; return !p || !(p.adv > 0) || (!!p.beaten && t >= p.tSafe); }

  // How far down the pitch the batter is (m) at time t.
  advanceAt(t) {
    const p = this.plan;
    if (!p || !p.adv) return 0;
    return p.adv * smoothstep(p.t0 + 0.06, Math.max(p.t0 + 0.3, p.Tc - 0.14), t) * (1 - smoothstep(p.tBack, p.tBack + p.backT, t));
  }

  blendK(t) {
    const p = this.plan;
    if (p.blendStart < 0) return 1;
    return smoothstep(p.blendStart, p.blendStart + p.blendDur, t);
  }
  currentC(t) { const p = this.plan; return this._cTmp.lerpVectors(p.Cfrom, p.Cto, this.blendK(t)); }
  currentTc(t) { const p = this.plan; return p.TcFrom + (p.TcTo - p.TcFrom) * this.blendK(t); }

  // Swing angle at time t (0 at contact).
  thetaAt(t) {
    const p = this.plan;
    const d = t - this.currentTc(t);
    if (d <= -p.Td) return p.th[0];
    if (d < 0) return hermite(p.th[0], 0, 0, p.omega * p.Td, 1 + d / p.Td);
    if (d < p.Tf) return hermite(0, p.omega * p.Tf, p.th[1], 0, d / p.Tf);
    return p.th[1];
  }

  // Pose at the swing angle θ (radians) for the current plan.
  swingPose(theta, t, out) {
    const p = this.plan;
    const C = this.currentC(t);
    const back = theta < 0;
    const u = back ? theta / p.th[0] : theta / p.th[1];
    const u2 = u * u;
    this._q.setFromAxisAngle(p.A, theta);
    out.q.multiplyQuats(this._q, p.qc);
    if (back && p.qTopExtra) { this._q2.identity().slerp(p.qTopExtra, u2); out.q.multiply(this._q2); }
    const roll = (back ? p.roll[0] : p.roll[1]) * u2;
    if (roll) { this._q2.setFromAxisAngle(_Y, roll); out.q.multiply(this._q2); }
    out.p.copy(p.Hc).add(this._v.subVectors(C, p.C)).addScaled(p.lin, this.linTheta(theta, p.linW)).addScaled(back ? p.Dtop : p.Dfin, u2);
    return out;
  }

  // Stance (with a light tap of the bat) blending into the backlift.
  prePose(t, out) {
    const k = this.tReady == null ? 0 : smoothstep(this.tReady, this.tReady + 0.42, t);
    if (k >= 1) return out.copy(READY_POSE);
    const st = this._st || (this._st = new Pose());
    st.copy(STANCE_POSE);
    const tap = this.tReady == null ? Math.max(0, Math.sin(t * 7.2)) : 0;
    if (tap > 0) { st.p.y += 0.035 * tap; st.p.z += 0.01 * tap; }
    return k > 0 ? out.lerpPoses(st, READY_POSE, k) : out.copy(st);
  }

  // ---- bat provider interface (used by the physics world) ----
  poseAt(t, out) {
    const p = this.plan;
    if (!p || t < p.tCommit) return this.prePose(t, out);
    if (p.shot.type === 'leave') {
      this.prePose(t, this._pre);
      const k = smoothstep(p.tCommit, p.tSwingStart, t) * (1 - smoothstep(p.tPass + 0.55, p.tPass + 1.25, t));
      return out.lerpPoses(this._pre, p.leavePose, k);
    }
    const Tc = this.currentTc(t);
    this.swingPose(this.thetaAt(t), t, this._sw);
    // Pick-up: whatever the bat was doing blends into the top of the backswing.
    const tIn = Math.max(p.tCommit + 0.04, Math.min(Math.max(Tc - p.Td, p.tCommit + 0.1), Tc - 0.035));
    const kIn = smoothstep(p.tCommit, tIn, t);
    if (kIn < 1) { this.prePose(t, this._pre); out.lerpPoses(this._pre, this._sw, kIn); } else out.copy(this._sw);
    // Hold the finish, then relax.
    const tHold = Tc + p.Tf + (p.th[1] > 1 ? 0.45 : 0.3);
    if (t > tHold) out.lerpPoses(this._pose.copy(out), STANCE_POSE, smoothstep(tHold, tHold + 0.75, t));
    return out;
  }

  // Velocity of the bat at t (numerical derivative of the pose path).
  velAt(t, lin, ang, grip) {
    const h = 1 / 960;
    this.poseAt(t - h, this._p1);
    this.poseAt(t + h, this._p2);
    lin.subVectors(this._p2.p, this._p1.p).scale(1 / (2 * h));
    angularVelocityFromQuats(ang, this._p1.q, this._p2.q, 2 * h);
    this.poseAt(t, this._p1);
    grip.copy(this._p1.p);
  }

  // Body placement (pads / LBW / stumpings): where the batter is standing.
  bodyAt(t) {
    const p = this.plan;
    const out = { x: AI_HOME.x, z: AI_HOME.z, lean: 0, shot: p ? p.shot.type : 'stance', adv: 0 };
    if (!p || t < p.tCommit) return out;
    const k = smoothstep(p.tCommit, p.tCommit + 0.25, t);
    if (p.shot.type === 'leave') { out.x = AI_HOME.x - 0.05 * k; return out; }
    const front = p.foot === 'front';
    out.adv = this.advanceAt(t);
    out.z = AI_HOME.z + (front ? -0.45 : 0.15) * k - out.adv;
    out.x = p.away ? AI_HOME.x - p.away * k                          // (backed away to leg; shuffled across to off)
      : AI_HOME.x + clamp(p.C.x * 0.6, -0.1, 0.45) * k;             // (across to off; not off to leg after one down the leg side)
    out.lean = (front ? 0.25 : -0.05) * k;
    return out;
  }

  // His pads as a box { x, z, halfX, front, back } on the ground plan, into
  // `out`: for the balance runs, which have no figure (tests/aiBalance.js; in
  // the game it is the legs he is drawn with: struck.js). Playing forward
  // (drive, defend, flick) it is the front pad, where his front foot goes
  // (plan.feet.L, reached as the stride lands, as bodyAt's): just inside the
  // line of the bat and a little behind where it meets the ball, as a
  // batter's front pad is -- a ball that beats the inside edge hits it, one
  // he plays meets the bat first, one that beats the outside edge (or goes
  // through the gate) does not. Otherwise (a back-foot shot, a leave, the
  // stance) both pads, round his body as ever.
  padAt(t, out) {
    const p = this.plan;
    if (p && p.feet && p.foot === 'front' && p.shot.type !== 'leave' && t >= p.tCommit) {
      const k = smoothstep(p.tCommit, p.tCommit + 0.25, t);
      const fx = STANCE_FEET.L[0] + (p.feet.L[0] - STANCE_FEET.L[0]) * k;
      const fz = STANCE_FEET.L[1] + (p.feet.L[1] - STANCE_FEET.L[1]) * k - this.advanceAt(t);
      out.x = fx + PAD.off; out.z = fz + PAD.ahead; out.halfX = PAD.halfX; out.front = PAD.front; out.back = PAD.back;
      return out;
    }
    const b = this.bodyAt(t);
    out.x = padX(p); out.z = b.z - 0.2; out.halfX = 0.2; out.front = 0.24; out.back = 0.24;
    return out;
  }

  // Out of the ground (for stumpings / run-outs at the batting end)?
  outOfGround(t) { return this.advanceAt(t) > GROUND; }
}
