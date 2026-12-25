// Going full length for a ball along the ground, and getting one wrong. Pure JS: fielding.js asks, render/actors.js is the body that does it.
//
//   divePlan(...)   a hit nobody can have on his feet, or not for a while: who gets to it with a dive, and where he takes off
//   passing(...)    is it now that he must go? He is off his feet DIVE.lead s before the ball is as near as it comes, and at full stretch as it gets there
//   stopped(...)    has he got it, a hand to it, or nothing?
//   misfield(...)   a ball straight at him goes wrong as well, now and then: through him, or out of his hands

import { where } from './pickup.js';

export const DIVE = {
  lead: 0.30,       // s from his last step to full stretch (the figure's: anim.js poseDive)
  reach: 2.35,      // m from where he will have got to on his feet to his hands, at full stretch …
  despair: 2.9,     // … and for one this far off he goes all the same, and does not get there
  near: 0.95,       // m: what passes nearer than this he picks up on his feet …
  wide: 0.6, hot: 12,        // … or than this, one that goes by faster than so many m/s: down to his side for it
  high: 0.7,        // m: nothing higher than this
  slow: 6.5,        // m/s: nobody throws himself at a slower ball: he runs after it
  gain: 0.1,        // s sooner than anybody has it on his feet: else it is not worth the grass stains
  body: 1.0,        // m from his hips to his hands, stretched out
  brake: 19.5,      // m/s²: how his run stops as he goes down …
  short: 0.88,      // … and so (m) he lands this much short of where he would have run to, at the most
  react: 0.3,       // s: it is going past him: quicker off the mark than after a ball he will have to run for
  up: 0.5,          // s longer than off his feet until he has thrown it
  down: 1.0,        // s on the ground, beaten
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

// Where f, at the pace he is going, will have got to on his feet by the time he is at full stretch (out.x, out.z).
export function landing(f, out) {
  const v = hyp(f.vel.x, f.vel.z), T = Math.min(DIVE.lead, v / DIVE.brake), s = v * T - 0.5 * DIVE.brake * T * T;
  out.x = f.pos.x + (v > 1e-6 ? f.vel.x / v * s : 0); out.z = f.pos.z + (v > 1e-6 ? f.vel.z / v * s : 0);
  return out;
}
// It has bounced, or will have by the time he is there (before that it is a catch).
export const down = (ball) => { const y = ball.pos.y - 0.036, vy = ball.vel.y, T = DIVE.lead; return !ball.batted || ball.bouncesSinceBat > 0 || y + vy * T - 4.905 * T * T <= 0; };
const _p = { x: 0, z: 0 }, _a = { t: 0, x: 0, y: 0, z: 0 }, _b = { t: 0, x: 0, y: 0, z: 0 };
// Is this the moment? (The ball is as near as it comes to him DIVE.lead s from now.) -> null, or { d: how far from him (m), x, y, z: where it is then,
// dx, dz: the way to it } -- d under DIVE.near or over DIVE.despair: it went by, and no dive.
export function passing(f, ball) {
  landing(f, _p);
  where(ball, DIVE.lead, _a); where(ball, DIVE.lead + 0.03, _b);
  const d = hyp(_a.x - _p.x, _a.z - _p.z);
  if (hyp(_b.x - _p.x, _b.z - _p.z) < d) return null;
  return { d, x: _a.x, y: _a.y, z: _a.z, dx: d > 1e-3 ? (_a.x - _p.x) / d : 0, dz: d > 1e-3 ? (_a.z - _p.z) / d : 1 };
}
// How far off (m) it would go by him if he just ran on as he is going.
export function wideOf(f, ball) {
  const rx = ball.pos.x - f.pos.x, rz = ball.pos.z - f.pos.z, vx = ball.vel.x - f.vel.x, vz = ball.vel.z - f.vel.z, k = Math.max(0, -(rx * vx + rz * vz) / Math.max(1e-6, vx * vx + vz * vz));
  return hyp(rx + vx * k, rz + vz * k);
}
// d: how far he has to stretch, v: how fast it is going (m/s), skill 0.85 .. 1.15 -> 2 he has it, 1 a hand to it, 0 it beats him.
export function stopped(d, v, skill, rng) {
  const far = (d - DIVE.near) / (DIVE.reach - DIVE.near), u = rng();
  if (far > 1) return u < 0.25 - 0.5 * (far - 1) ? 1 : 0;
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
