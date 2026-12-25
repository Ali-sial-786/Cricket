// How a fielder has a ball on the ground: on the run. Getting to it he eases up to a pace he can bend down at (easeIn), his hand
// closes on it beside his front foot, and he comes up with it over the next steps into his throw, still going the way he came:
//
//   run    in to it, or across to it: easing up all the way to the throw (hard only where there is somebody, or the rope, ahead)
//   turn   running away from the stumps he will throw at: he pulls up over it, and round on his right foot to the throw
//   stand  hardly moving: down to it with both hands
//
// Pure JS: Fielding.gather (fielding.js) asks once, when he has it; render/pickPose.js is the body that does it.

import { CONFIG } from '../config.js';
import { aeroParams } from '../physics/ball.js';

const G = 9.81, BALL_R = 0.036, TURF = CONFIG.surfaces.outfield, ROLLS = CONFIG.surfaces.rollVerticalSpeed, DRAG = aeroParams().kDrag, REACH = CONFIG.field.reach;
export const PICK = {
  near: 0.34,          // m: the ball this far ahead of him as his hand closes on it
  slow: 1.6,           // m/s: no quicker than this he is standing
  turnAt: 1.9,         // rad between the way he runs and the way he will throw: from here on it is a turn
  pace: 4.7,           // m/s: what he eases up to, going in to it ...
  over: 1.2,           // ... and so much quicker than a ball going the same way; never under ...
  least: 3.2,          // ... this
  ease: 7,             // m/s²: how he eases up
  off: 0.5,            // m: a ball that would pass him further off than this he is cutting off: flat out to it;
  wide: 1.05,          // ... and one further off than this he does not get to
  hard: 19.5,          // m/s²: the hardest he pulls up, having it (into the rope)
  carry: 0.35,         // s after his arm goes back that he comes to a stop: the throw is made on the move
  round: 0.42,         // s: turning, he stops in no less
  late: 0.3,           // s: the longest between having it in reach and his hand on it
  watch: 1.2,          // s before he has it that the figure hears of it (meeting)
};
export const FUMBLE = 0.55;   // s he is down over a ball that has just gone through his hands, or out of them (fielding.js fumbles)
const hyp = (x, y) => Math.sqrt(x * x + y * y), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// The quickest (m/s) a fielder after a ball on the ground should be going: he could run at `want`. (dir: the way he goes, unit.)
export function easeIn(f, ball, want, turn) {
  const rx = ball.pos.x - f.pos.x, rz = ball.pos.z - f.pos.z, vx = ball.vel.x - f.vel.x, vz = ball.vel.z - f.vel.z, vv = vx * vx + vz * vz, sp = hyp(f.vel.x, f.vel.z);
  if (vv < 1e-3 || sp < PICK.least || rx * rx + rz * rz > 64) return want;
  const t = -(rx * vx + rz * vz) / vv; if (t <= 0) return want;
  const ox = rx + vx * t, oz = rz + vz * t;
  if (ox * ox + oz * oz > PICK.off * PICK.off) return want;
  const along = (ball.vel.x * f.vel.x + ball.vel.z * f.vel.z) / sp, pace = Math.max(turn ? PICK.least : PICK.pace, along + PICK.over);
  return Math.min(want, pace + PICK.ease * Math.max(0, t - PICK.near / Math.sqrt(vv)));
}

// A ball on its way to a man on his way to it, on the ground or off the bounce: s until it is at his hand (into out.t; -1: it is
// not coming to him), and where it will be then (x, y, z).
export function meeting(f, ball, out) {
  const rx = ball.pos.x - f.pos.x, rz = ball.pos.z - f.pos.z, d = hyp(rx, rz);
  out.t = -1;
  if (d < 1e-3) return out;
  const vx = ball.vel.x - f.vel.x, vz = ball.vel.z - f.vel.z, close = -(vx * rx + vz * rz) / d;
  if (close < 0.8 && d > PICK.near) return out;
  if (d <= PICK.near) return where(ball, 0, out);
  // (as near as that; or, passing him, as near as it comes)
  const vv = vx * vx + vz * vz, by = close * d / vv, off = d * d - close * d * by, near = Math.max(PICK.near, Math.sqrt(Math.max(0, off)));
  if (near > PICK.wide) return out;
  let t = by - Math.sqrt(Math.max(0, near * near - off) / vv), k = 1;
  // (it slows down on its way: that much later -- or sooner, running away from him)
  for (let i = 0; i < 2 && d > near; i++) {
    where(ball, t, out);
    const did = d - hyp(out.x - f.pos.x - f.vel.x * t, out.z - f.pos.z - f.vel.z * t), more = clamp((d - near) / Math.max(did, 0.2 * d), 0.5, 1.6);
    if (Math.abs(more - 1) * t < 0.004) break;
    t *= more; k *= more;
  }
  // (after one that runs away from him he has it in reach well before that: his hand is on it no later than this, pickup)
  return where(ball, Math.min(t, Math.max(0, (d - REACH) / close * k) + PICK.late), out);
}
// Where a ball will be in t s: through the air, down, off the turf and on, or along it, slowing down all the way.
export function where(ball, t, out) {
  const v = hyp(ball.vel.x, ball.vel.z);
  let y = ball.pos.y, vy = ball.vel.y, u = v, s = 0, left = t;
  for (let i = 0; i < 4 && left > 0; i++) {
    const rolls = y < BALL_R + 0.005 && vy < 0.05, down = rolls ? left : (vy + Math.sqrt(vy * vy + 2 * G * Math.max(0, y - BALL_R))) / G, T = Math.min(left, down);
    const a = DRAG * u * u + (rolls ? TURF.rollingDecel : 0), go = a > 0 ? Math.min(T, u / a) : T;
    s += u * go - 0.5 * a * go * go; u -= a * go; left -= T;
    if (rolls) { y = BALL_R; break; }
    if (left <= 0 && T < down) { y += vy * T - 0.5 * G * T * T; break; }
    const vn = G * down - vy;
    y = BALL_R; u -= Math.min(TURF.friction * (1 + TURF.restitution) * vn, u * 2 / 7); vy = TURF.restitution * vn; if (vy < ROLLS) vy = 0;
  }
  out.t = t; out.x = ball.pos.x + (v > 1e-6 ? ball.vel.x / v * s : 0); out.z = ball.pos.z + (v > 1e-6 ? ball.vel.z / v * s : 0); out.y = Math.max(BALL_R, y);
  return out;
}

// Whether he is running away from where he will throw (tx, tz).
export const chasing = (f, tx, tz) => {
  const v = hyp(f.vel.x, f.vel.z), dx = tx - f.pos.x, dz = tz - f.pos.z, d = hyp(dx, dz);
  return v > PICK.slow && d > 1 && (f.vel.x * dx + f.vel.z * dz) / (v * d) < Math.cos(PICK.turnAt);
};

// He has it in reach: the whole of it. to: where he will throw, dur: s until his arm goes back, room(x, z, ux, uz): m he may run
// on that way. -> how; lag: s until his hand has it; at: where; ball, bv: the ball until then; run: the way he goes and how fast,
// slow: how hard he pulls up (m/s²); turn: s from now that he starts round to the throw; left: by his left.
export function pickup(f, ball, to, dur, room) {
  const v = hyp(f.vel.x, f.vel.z), ux = v > 1e-3 ? f.vel.x / v : Math.sin(f.yaw), uz = v > 1e-3 ? f.vel.z / v : Math.cos(f.yaw);
  const how = v <= PICK.slow ? 'stand' : chasing(f, to.x, to.z) ? 'turn' : 'run', m = meeting(f, ball, { t: 0, x: 0, y: 0, z: 0 });
  // (going away from him, or lying there: at once, or as soon as he can bend down to it)
  let lag = m.t < 0 ? (hyp(ball.vel.x - f.vel.x, ball.vel.z - f.vel.z) > 1 ? 0.03 : PICK.late) : Math.min(m.t, PICK.late, 0.75 * dur);
  where(ball, lag, m);
  // (never into anybody, nor over the rope)
  const clear = Math.max(0.05, room ? room(f.pos.x, f.pos.z, ux, uz) : 9);
  const slow = clamp(Math.max(v / (how === 'turn' ? Math.max(PICK.round, dur) : dur + PICK.carry), v * v / (2 * clear)), 4, PICK.hard);
  return {
    type: 'pickup', how, dur, lag, ball: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z }, bv: { x: ball.vel.x, z: ball.vel.z }, at: { x: m.x, y: m.y, z: m.z },
    run: { x: ux, z: uz, v }, slow, turn: how === 'stand' ? 0 : how === 'turn' ? lag + 0.06 : Math.min(lag + 0.12, 0.5 * dur), left: how === 'turn',
  };
}

// Where he will have got to t s after he had it in reach, from where he was then (x, z), easing up as `pickup` has it.
export function runOn(a, x, z, t, out) {
  const T = Math.min(t, a.run.v / a.slow), s = a.run.v * T - 0.5 * a.slow * T * T;
  out.x = x + a.run.x * s; out.z = z + a.run.z * s;
  return out;
}
// Where the ball is drawn until his hand has it.
export function ballOnItsWay(a, t, out) {
  const k = a.lag > 1e-3 ? clamp(t / a.lag, 0, 1) : 1;
  out.x = a.ball.x + (a.at.x - a.ball.x) * k; out.y = a.ball.y + (a.at.y - a.ball.y) * k; out.z = a.ball.z + (a.at.z - a.ball.z) * k;
  return out;
}
