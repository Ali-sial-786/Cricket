// Going full length for a ball, along the ground or in the air, and getting one wrong. Pure JS: fielding.js asks, render/divePose.js is the body
// that does it.
//
//   divePlan(...)   a hit along the ground nobody can have on his feet, or not for a while: who gets to it with a dive, and where he takes off
//   passing(...)    is it now that he must go? He is off his feet `lead` s before the ball is as near as it comes, and at full stretch as it gets there
//   dive(...)       the dive: the action the figure plays; and the way his hips go (alongDive): off his run, down, a slide; up again (upAt, doneAt)
//   stopped(...)    a ball on the ground: has he got it, a hand to it, or nothing?
//   misfield(...)   a ball straight at him goes wrong as well, now and then: through him, or out of his hands

import { Vec3 } from '../physics/math.js';
import { where } from './pickup.js';

const G = 9.81, BALL_R = 0.036;
export const DIVE = {
  lead: 0.34,       // s from his last step to full stretch …
  least: 0.12,      // … and no less: one that is by him sooner he has no time for
  reach: 2.35,      // m from where he will have got to on his feet to his hands, at full stretch, at a run …
  despair: 2.9,     // … and for one along the ground this far off he goes all the same, and does not get there
  hopes: 0.3,       // … and for a catch he goes, hoping, this much further than he can have it
  near: 0.95,       // m: what passes nearer than this along the ground he picks up on his feet …
  wide: 0.6, hot: 12,        // … or than this, one that goes by faster than so many m/s: down to his side for it
  high: 0.7,        // m: nothing off the ground higher than this
  chest: 1.25,      // m: where a catch is taken standing
  waist: 1.1, side: 0.6,     // a catch lower than this he takes on his feet only within so much of him, a higher one as far as he can reach
  slow: 6.5,        // m/s: nobody throws himself at a slower ball along the ground: he runs after it
  gain: 0.1,        // s sooner than anybody has it on his feet: else it is not worth the grass stains
  arm: 1.08,        // m from his hips to the ball in his hand, stretched out
  push: 7.5,        // m/s²: off his feet he gets this × lead² m further than his run takes him, from standing …
  top: 8,           // … and nothing further at this pace (m/s)
  hips: 0.88,       // m: how high they are as he goes; …
  flat: 0.2,        // … and lying
  brake: 19.5,      // m/s²: how his run would stop, if he did not go down …
  short: 0.88,      // … and so (m) he lands this much short of where he would have run to, at the most
  react: 0.3,       // s: it is going past him: quicker off the mark than after a ball he will have to run for …
  eyes: 0.08,       // … and the keeper and the men close in, down and watching the edge of the bat
  grass: 11,        // m/s²: how he comes to rest, sliding
  lies: 0.16, stays: 0.42, holds: 0.75,      // s down before he gets up: with the ball to throw; without; with a catch
  rise: 0.62,       // s to get up
  dips: 0.25,       // m: a ball in the air that comes down in front of him: his hands are under it this high
  room: 6,          // m short of the rope: what he gets a hand to here he flicks back in
};
const hyp = (x, y) => Math.sqrt(x * x + y * y), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Who: the first of `men` a dive would get to the ball (samples: trajectory.js predict's; till: s it crosses the rope) at least DIVE.gain s
// before `best` (s: the soonest anybody has it on his feet; Infinity: nobody has). time(d, f): s for f to run d m, his reaction and all (0 m: that alone).
// -> { f, t, x, z } (where the ball is then) or null.
export function divePlan(samples, men, time, best, till) {
  let to = null, by = Math.min(best - DIVE.gain, till);
  for (const f of men) {
    for (const s of samples) {
      if (s.t >= by) break;
      if (s.y > DIVE.high || s.bouncesSinceBat === 0 || s.vx * s.vx + s.vz * s.vz < DIVE.slow * DIVE.slow) continue;
      const run = Math.max(0, hyp(s.x - f.pos.x, s.z - f.pos.z) - DIVE.reach + 0.1);
      if (s.t < time(0, f) + DIVE.lead || time(run + Math.min(run, DIVE.short), f) > s.t) continue;
      to = { f, t: s.t, x: s.x, z: s.z }; by = s.t;
      break;
    }
  }
  return to;
}

// Where f, at the pace he is going, will have got to on his feet T s from now, stopping (out.x, out.z).
export function landing(f, T, out) {
  const v = hyp(f.vel.x, f.vel.z), S = Math.min(T, v / DIVE.brake), s = v * S - 0.5 * DIVE.brake * S * S;
  out.x = f.pos.x + (v > 1e-6 ? f.vel.x / v * s : 0); out.z = f.pos.z + (v > 1e-6 ? f.vel.z / v * s : 0);
  return out;
}
// Along the ground: it has bounced, or will have T s from now (before that it is a catch).
export const down = (ball, T = DIVE.lead) => !ball.batted || ball.bouncesSinceBat > 0 || ball.pos.y - BALL_R + ball.vel.y * T - G / 2 * T * T <= 0;
const _p = { x: 0.5, z: 0.5 }, _a = { t: 0.5, x: 0.5, y: 0.5, z: 0.5 };
// How far (m) it is, T s from now, from where he will have got to.
const off = (f, ball, T) => { landing(f, T, _p); where(ball, T, _a); return hyp(_a.x - _p.x, _a.z - _p.z); };
// Is this the moment? The ball is as near as it comes to him within DIVE.lead s from now; or, in the air, no higher than DIVE.dips by then (one that comes
// down in front of him). -> null (it is still coming, or by him), or { T: s until then, d: how far from him (m), x, y, z: where it is then, dx, dz: the way
// to it, lx, lz: from where; on: how near he can be to it then on his feet; chest: ... and as it comes down past his chest }.
export function passing(f, ball) {
  let low = Infinity;
  if (ball.batted && ball.bouncesSinceBat === 0) { const h = ball.pos.y - DIVE.dips, v = ball.vel.y, q = v * v + 2 * G * h; low = q > 0 ? (v + Math.sqrt(q)) / G : 0; }
  let T = Math.min(DIVE.lead, low);
  if (T < DIVE.least || (T === DIVE.lead && off(f, ball, T + 0.03) < off(f, ball, T))) return null;
  // (nearer still on its way there: a quick one, close in; or gone by already)
  for (let d = off(f, ball, T); ; T -= 0.02) { const e = off(f, ball, T - 0.02); if (e >= d) break; d = e; if (T - 0.02 < DIVE.least) return null; }
  const d = off(f, ball, T), x = _a.x, y = _a.y, z = _a.z, lx = _p.x, lz = _p.z, on = onFeet(f, T);
  // (and a ball on its way down, as it comes past his chest)
  const h = ball.pos.y - DIVE.chest, v = ball.vel.y; let chest = Infinity;
  if (h > 0 && ball.batted && ball.bouncesSinceBat === 0) { const t = (v + Math.sqrt(v * v + 2 * G * h)) / G; if (t < T) { off(f, ball, t); chest = onFeet(f, t); } }
  return { T, d, x, y, z, dx: d > 1e-3 ? (x - lx) / d : 0, dz: d > 1e-3 ? (z - lz) / d : 1, lx, lz, on, chest };
}
// How near (m) he can be to where it is (_a) T s from now on his feet: anywhere from where he pulls up to (_p) to where he runs on to.
function onFeet(f, T) {
  const ex = f.pos.x + f.vel.x * T - _p.x, ez = f.pos.z + f.vel.z * T - _p.z, l = ex * ex + ez * ez, rx = _a.x - _p.x, rz = _a.z - _p.z, k = l > 1e-6 ? clamp((rx * ex + rz * ez) / l, 0, 1) : 0;
  return hyp(rx - ex * k, rz - ez * k);
}
// How far off (m) it would go by him if he just ran on as he is going.
export function wideOf(f, ball) {
  const rx = ball.pos.x - f.pos.x, rz = ball.pos.z - f.pos.z, vx = ball.vel.x - f.vel.x, vz = ball.vel.z - f.vel.z, k = Math.max(0, -(rx * vx + rz * vz) / Math.max(1e-6, vx * vx + vz * vz));
  return hyp(rx + vx * k, rz + vz * k);
}

// ---- the dive
// His hips' height as his hand is on a ball y m up, and how far (m) ahead of them that hand is then.
export const hipsAt = (y) => clamp(0.25 + 0.52 * y, 0.26, 1.0);
export const handsAt = (y) => { const r = y - hipsAt(y); return Math.sqrt(Math.max(0.2, DIVE.arm * DIVE.arm - r * r)); };
// How far (m) from where he would have stopped he can have a hand to the ball: what his run and his push give him in T s.
export function stretch(f, P) {
  const v = Math.max(0, f.vel.x * P.dx + f.vel.z * P.dz), run = (P.lx - f.pos.x) * P.dx + (P.lz - f.pos.z) * P.dz;
  return Math.min(DIVE.reach, v * P.T + DIVE.push * Math.max(0, 1 - v / DIVE.top) * P.T * P.T - run + handsAt(P.y));
}
// (Planning.) How far (m) from where his run would have got him by then a ball in the air is still his, t s after he set off.
export function reaches(t) {
  const T = clamp(t, 0, DIVE.lead), v = Math.min(DIVE.top, 7.5 * (Math.max(0, t) - T));
  return DIVE.arm + 0.5 * DIVE.push * (1 - v / DIVE.top) * T * T;
}
// He goes, now (t), for the ball that passes at P (passing). till: s he stays down (DIVE.lies …); room: m his hips have that way. -> the action
// (fielding.js: f.action), or null: he has not the room.
export function dive(f, P, t, ball, till = DIVE.stays, room = Infinity) {
  const T = P.T, H = hipsAt(P.y), go = Math.max(0, P.d - handsAt(P.y)), x1 = P.lx + P.dx * go, z1 = P.lz + P.dz * go;
  // how fast his hips go as his hand is on it: as he was going, and what he put into it
  const mx = (x1 - f.pos.x) / T, mz = (z1 - f.pos.z) / T, m = hyp(mx, mz), v0 = m > 1e-3 ? (f.vel.x * mx + f.vel.z * mz) / m : 0, v1 = m > 1e-3 ? clamp(2 * m - v0, 0.6 * m, Math.min(1.4 * m, 5)) / m : 0;
  // up or down: a throw from DIVE.hips to H in T s, and on, down to the turf
  const vy = (H - DIVE.hips) / T - G / 2 * T, fall = (vy + Math.sqrt(vy * vy + 2 * G * Math.max(0, H - DIVE.flat))) / G;
  // the slide, no further than there is room for
  const v = m * v1, left = room - Math.max(0, (x1 - f.pos.x) * P.dx + (z1 - f.pos.z) * P.dz) - v * fall;
  if (left < 0.1) return null;
  // to his left or his right: from the way he faces; running along the way he goes, his front is to where the ball comes from
  const l = P.dx * Math.cos(f.yaw) - P.dz * Math.sin(f.yaw), side = Math.abs(l) > 0.5 ? Math.sign(l) : P.dz * ball.vel.x - P.dx * ball.vel.z >= 0 ? 1 : -1;
  return {
    type: 'catch', dive: true, t0: t, lead: T, fall, till, rise: DIVE.rise, success: false, stop: down(ball, T), held: false, side, yaw: f.yaw, dir: { x: P.dx, z: P.dz }, lunge: go, stretch: P.d,
    target: new Vec3(P.x, Math.max(BALL_R, P.y), P.z), from: new Vec3(-ball.vel.x, down(ball, T) ? 0 : G * T - ball.vel.y, -ball.vel.z).normalize(), grass: Math.max(DIVE.grass, v * v / (2 * left)), hips: H, vy: (H - DIVE.hips) / T + G / 2 * T,
    x0: f.pos.x, z0: f.pos.z, vx0: f.vel.x, vz0: f.vel.z, x1, z1, vx1: mx * v1, vz1: mz * v1,
  };
}
// When he gets up, and when he is up (game time).
export const upAt = (A) => A.t0 + A.lead + A.fall + A.till;
export const doneAt = (A) => upAt(A) + A.rise;
// Where his hips are at t, and how fast they go (out.x, z, vx, vz).
export function alongDive(A, t, out) {
  const T = A.lead, s = t - A.t0;
  if (s < T) {
    const q = Math.max(0, s / T), q2 = q * q, q3 = q2 * q, a = 2 * q3 - 3 * q2 + 1, b = (q3 - 2 * q2 + q) * T, c = 1 - a, d = (q3 - q2) * T;
    const e = (6 * q2 - 6 * q) / T, g = 3 * q2 - 4 * q + 1, h = 3 * q2 - 2 * q;
    out.x = a * A.x0 + b * A.vx0 + c * A.x1 + d * A.vx1; out.z = a * A.z0 + b * A.vz0 + c * A.z1 + d * A.vz1;
    out.vx = e * (A.x0 - A.x1) + g * A.vx0 + h * A.vx1; out.vz = e * (A.z0 - A.z1) + g * A.vz0 + h * A.vz1;
    return out;
  }
  const v = hyp(A.vx1, A.vz1), air = Math.min(s - T, A.fall), S = v / A.grass, r = clamp(s - T - A.fall, 0, S), way = air + r - (S > 0 ? 0.5 * r * r / S : 0), k = s - T <= A.fall ? 1 : S > 0 ? 1 - r / S : 0;
  out.x = A.x1 + A.vx1 * way; out.z = A.z1 + A.vz1 * way; out.vx = A.vx1 * k; out.vz = A.vz1 * k;
  return out;
}

// d: how far he has to stretch, v: how fast it is going (m/s), skill 0.85 .. 1.15 -> 2 he has it, 1 a hand to it, 0 it beats him.
export function stopped(d, v, skill, rng, most = DIVE.reach) {
  const far = (d - DIVE.near) / (DIVE.reach - DIVE.near), u = rng();
  if (d > most) return u < 0.25 - 0.5 * (d - most) ? 1 : 0;
  const has = clamp((0.86 - 0.3 * far - 0.014 * Math.max(0, v - 10)) * Math.min(1.12, skill), 0.12, 0.95);
  return u < has ? 2 : u < has + 0.45 * (1 - has) ? 1 : 0;
}
// A ball he gets to on his feet, going at him at v m/s: does it go wrong? 0 no; 1 out of his hands, a step or two away; 2 through him.
export function misfield(v, hop, skill, rng) {
  const u = rng();
  if (v < 4) return 0;
  const p = (0.014 + 0.0022 * Math.max(0, v - 8) + 0.02 * hop) * clamp(1.9 - 0.9 * skill, 0.6, 1.5);
  return u < p ? (u < p * clamp((v - 9) / 16, 0, 0.7) ? 2 : 1) : 0;
}
