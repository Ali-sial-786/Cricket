// On a monitor nothing says where you stand. The batter made up for you (render/playerBody.js) and the hands the mouse swings the
// bat with (xr/input.js) go to the ball together: back in his guard until it is on its way, forward to a full one, back to a short
// one, and back to guard a while after it. Pure numbers.
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const OUT = [-0.42, -0.08], BACK = [1, 1.7];    // s from the ball's arrival: he sets off, is there; starts back, is on guard again
const FULL = 0.86;                              // m: how high it comes up to him: forward to it below this, back above. (There is no in between:
                                                // caught in his crease his thigh is where the bat comes through)
const RISE = { mid: 0.42, take: 0.66, most: 0.28, short: 0.1 };      // m up a hanging bat its middle is: his hands go up with a ball that comes higher, by this much of it, no more than that; to a short one
const WAIT = [-0.2, 0.2, 0.7];                  // s: his stroke's time at the top of the backlift; gone past and not played at, he goes back to that, from .. to

// (a ball that high as it gets to him is a short one: he goes back to it)
export const isShort = (y) => y != null && y >= FULL;

// ball: { arrive (s), y (m) } (BattingSession.bodyState()) or null, t: the game's clock. out.near: 0 on guard .. 1 at the ball;
// out.step: how far he has gone to it, 0..1 forward or 0..-1 back; out.at: where in his stroke that is, in the time of the
// strokes' own tables (s from meeting the ball; render/strokes.js): hips and chest come round for the ball, not after the bat;
// out.rise: m his hands are higher than for a ball at his knees (the mouse says nothing of height: a ball of a good length comes
// through at the thigh, a short one at the waist, and would meet the splice); out.home: 0..1..0 on his way back to guard after it; out.wait: 1 while no ball is about to reach him .. 0 as one does.
export function strideTo(ball, t, out = {}) {
  if (!ball || ball.arrive == null || ball.y == null) { out.near = out.step = out.at = out.home = out.rise = 0; out.wait = 1; return out; }
  const d = t - ball.arrive;
  out.near = sstep(OUT[0], OUT[1], d) * (1 - sstep(BACK[0], BACK[1], d));
  out.step = ball.y < FULL ? out.near : -out.near;
  out.rise = out.near * (ball.y < FULL ? Math.min(RISE.most, Math.max(0, (ball.y - RISE.mid) * RISE.take)) : RISE.short);
  out.at = d < 0 ? d : WAIT[0] * sstep(WAIT[1], WAIT[2], d);
  out.home = d < 0 ? 0 : 4 * out.near * (1 - out.near);
  out.wait = d < 0 ? 1 - out.near : 1;
  return out;
}
