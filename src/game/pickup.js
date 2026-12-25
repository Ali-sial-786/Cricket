// How a fielder has a ball on the ground: on the run. Three times in four he is at full pace when it comes into his reach, so
// he does not stop for it. He is getting down to it in his last strides, his hand closes on it beside his right foot, and he
// comes up with it over the next step or two into his throw, still going the way he came:
//
//   run    in to it, or across to it: easing up all the way to the throw (hard only where there is somebody, or the rope, ahead)
//   turn   running away from the stumps he will throw at: he pulls up over it on his right foot, and round on it to the throw
//   stand  hardly moving: down to it with both hands
//
// Pure JS: Fielding.gather (fielding.js) asks once, when he has it; render/pickPose.js is the body that does it.

const G = 9.81, BALL_R = 0.036;
export const PICK = {
  near: 0.32,          // m: the ball this far ahead of his hips as his hand closes on it ...
  over: 0.12,          // ... chasing it: all but under him
  slow: 1.6,           // m/s: no quicker than this he is standing
  turnAt: 1.9,         // rad between the way he runs and the way he will throw: from here on it is a turn
  hard: 19.5,          // m/s²: the hardest he pulls up
  late: 0.3,           // s: the longest between having it in reach and his hand on it
  past: 0.3,           // m: turning, he stops this far on from where he had it
  watch: 0.7,          // s before he has it that the figure hears of it (meeting)
};
const hyp = (x, y) => Math.sqrt(x * x + y * y), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// A ball on its way to a man on his way to it: s until it is at his hand (into out.t; -1: it is not coming to him), and where it
// will be then (x, y, z). turn: he is chasing it.
export function meeting(f, ball, turn, out) {
  const rx = ball.pos.x - f.pos.x, rz = ball.pos.z - f.pos.z, d = hyp(rx, rz), near = turn ? PICK.over : PICK.near;
  out.t = -1;
  if (d < 1e-3) return out;
  const close = -((ball.vel.x - f.vel.x) * rx + (ball.vel.z - f.vel.z) * rz) / d;
  if (close < 0.8 && d > near) return out;
  const t = d <= near ? 0 : (d - near) / close;
  return where(ball, t, out);
}
function where(ball, t, out) {
  out.t = t; out.x = ball.pos.x + ball.vel.x * t; out.z = ball.pos.z + ball.vel.z * t;
  out.y = clamp(ball.pos.y + ball.vel.y * t - 0.5 * G * t * t, BALL_R, 1.1);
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
  const how = v <= PICK.slow ? 'stand' : chasing(f, to.x, to.z) ? 'turn' : 'run', m = meeting(f, ball, how === 'turn', { t: 0, x: 0, y: 0, z: 0 });
  let lag = m.t < 0 ? PICK.late : Math.min(m.t, PICK.late, 0.75 * dur);
  where(ball, lag, m);
  // (pulled up over it, or eased up by the time his arm goes back; never into anybody, nor over the rope)
  const want = how === 'turn' ? v * v / (2 * Math.max(0.3, (m.x - f.pos.x) * ux + (m.z - f.pos.z) * uz + PICK.past)) : v / (dur + 0.05);
  const clear = Math.max(0.05, room ? room(f.pos.x, f.pos.z, ux, uz) : 9);
  const slow = clamp(Math.max(want, v * v / (2 * clear)), 5, PICK.hard);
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
