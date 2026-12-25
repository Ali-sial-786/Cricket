// The headset's replays: where you stand to see a ball again, and which way that faces (no three.js, so it can be tested in node).
//
// On a monitor a replay is cut like a broadcast, its cameras turning with the ball (replayDirector.js). In the headset whatever the
// view does by itself you feel, and a turn you did not make is the worst of it: so there a view is one place on the ground and one way
// round for as long as it is up, and only your own head moves in it (replay.js). What is left to choose is the place: the bat on the
// ball in the middle, the bowler letting it go somewhere in front of you, and the ball going away from you after it, not past you.
//
//   standBy(tape, o)     the place beside the batter for a take of the ball he plays, and the way it faces
//   faceFrom(c, S, mid)  the way round that has all of S in view from c, with what matters most near the middle
// Bearings are the plan's: atan2(x, z), rad.
import { nearBody, blocksSight } from './replayFraming.js';
import { hypot2, hypot3 } from '../physics/math.js';

const D2R = Math.PI / 180;
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export const STILL = {
  // s (real): down to dark and in again as a replay starts, at its one cut, and as it ends (a blink each, not a flash)
  fade: { out: 0.16, in: 0.26, cutOut: 0.14, cutIn: 0.26, endOut: 0.18, back: 0.28 },
  // s: the first take: from `pre` before the ball is let go, but no more than `build` before the slow moment; `slow` (real) round it;
  // then on for this long (a six: until it has come down in the crowd, `six` at most)
  pre: 0.55, build: 1.2, slow: 0.7, on: { least: 0.75, four: 1.5, six: 3.8, held: 0.4, most: 1.3 },
  later: { lead: 1.15, on: 0.6 },          // a later take: from `lead` before its moment, slowed round it as well, `on` after
  least: 2.0,                              // s: no view is up for less
  budget: { wicket: 6.0, boundary: 6.4, close: 6.0, routine: 2.6 },     // s: a whole replay at most
  // m: from the batter; your eyes above the grass as it is worked out (you stand on it, as tall as you are), and no lower than this
  // (you play sitting down); nobody and no ball nearer than this
  far: [4.9, 5.6, 6.4], up: 1.7, low: 1.5, clear: 1.5, ball: 2.2,
  man: [4.4, 5.0, 5.8, 6.8], crease: [5.6, 6.6, 8.0],      // (the same from the man who takes it, and square of a crease)
  round: [40, -40, 52, -52, 28, -28, 70, -70, 95, -95, 120, -120], by: 2.6,     // degrees round from his front, the best first; m: on his way to it he comes no nearer
  // degrees: how far off the middle the batter may stand; what is in front of you without turning your head, and what is in the picture
  // at all (a Quest 3S shows about 48 either way); and the bowler's hand, which may be further to the side
  off: 18, easy: 26, seen: 44, hand: 36,
  gaze: 15,                                // degrees: the middle of a view is no further than this from the way you look as it comes up
};

const STEPS = 6, _b = [];                  // (the ways round tried either side of the middle; the bearings of S from where you stand)
// The way round from c that has S ([{ x, z }]) in view, no more than `most` off `mid` (the bearing of what matters most).
export function faceFrom(c, S, mid, most = STILL.off * D2R, out = { yaw: 0, cost: 0 }) {
  const n = S.length;
  for (let i = 0; i < n; i++) _b[i] = wrap(Math.atan2(S[i].x - c.x, S[i].z - c.z) - mid);
  out.cost = Infinity;
  for (let k = -STEPS; k <= STEPS; k++) {
    const s = most * k / STEPS;
    let cost = 0;
    for (let i = 0; i < n; i++) { const d = Math.abs(wrap(_b[i] - s)) / D2R; if (d > STILL.easy) cost += (d - STILL.easy) / 10 + (d > STILL.seen ? (d - STILL.seen) / 6 : 0); }
    cost = cost / Math.max(1, n) + Math.abs(k) * 0.03;
    if (cost < out.cost - 1e-9) { out.cost = cost; out.yaw = wrap(mid + s); }
  }
  return out;
}

// Where to stand by the batter for the take from tape time o.from to o.to, bat on ball (or pad, or stumps) at o.key:
//   o.P        what it is about { x, z }: the batter, the stumps
//   o.release  when the ball was let go (null: it does not matter to this take)
//   o.until    how long where the ball goes matters (none given: all through; bowled, on the pad: only as far as that)
//   o.other    a place already used in this replay: this one is well round from it
// A few spots a step; returns { pos, yaw, cost, name } (name: 'behindBat' | 'frontOn' | 'sideOn').
export function* standBy(tape, o) {
  const P = o.P, L = STILL, path = [], gone = [], bodies = [], q = { x: 0, y: 0, z: 0 };
  for (let t = o.release ?? o.from; t <= o.to; t += 1 / 30) if (tape.ball(t, q)) { const p = { x: q.x, y: q.y, z: q.z }; path.push(p); if (t >= o.key && t <= (o.until ?? o.to)) gone.push(p); }
  for (let t = o.from; t <= o.to + 0.05; t += 0.22) for (const b of tape.bodies(t)) if (hypot2(b.b.x - P.x, b.b.z - P.z) < 11) bodies.push(b);
  const at = { x: P.x, y: 1.0, z: P.z }, atKey = tape.bodies(o.key).filter((b) => hypot2(b.b.x - P.x, b.b.z - P.z) < 9);
  const hand = o.release != null && tape.ball(o.release, q) ? { x: q.x, z: q.z } : null, met = tape.ball(o.key, q) ? { x: q.x, y: q.y, z: q.z } : { x: P.x, y: 0.8, z: P.z };
  if (!gone.length) gone.push(at);
  yield;
  let best = null, n = 0;
  const f = { yaw: 0, cost: 0 };
  for (const d of L.far) for (let a = 0; a < 360; a += 15) {
    if (n && n % 8 === 0) yield;
    const c = { x: P.x + Math.sin(a * D2R) * d, y: L.up, z: P.z + Math.cos(a * D2R) * d };
    let cost = (n++) * 1e-4;
    if (Math.abs(c.x) < 1.9 && c.z > -22 && c.z < 2.4) cost += 5;                                  // (not on the pitch)
    if (a % 180 === 0) cost += 0.3;                                                              // (nor right behind him, where he hides the bat)
    if (o.other) { const r = Math.abs(wrap(a * D2R - Math.atan2(o.other.x - P.x, o.other.z - P.z))) / D2R; cost += Math.max(0, 90 - r) / 15 + (180 - r) / 180; }
    if (best && cost > best.cost) continue;
    let near = Infinity;
    for (const p of path) near = Math.min(near, hypot3(p.x - c.x, p.y - c.y, p.z - c.z));
    if (near < L.ball) cost += 3 + (L.ball - near) * 6;
    if (best && cost > best.cost) continue;
    faceFrom(c, gone, Math.atan2(P.x - c.x, P.z - c.z), L.off * D2R, f);
    cost += f.cost * 1.6;
    if (hand) cost += Math.min(2.4, Math.max(0, Math.abs(wrap(Math.atan2(hand.x - c.x, hand.z - c.z) - f.yaw)) / D2R - L.hand) / 12);
    if (best && cost > best.cost) continue;
    for (const b of bodies) if (nearBody(c, b, L.clear)) { cost += 6; break; }
    // (the batter himself between you and the ball he meets; anybody else between you and him: the keeper up at the stumps)
    for (const b of atKey) { if (hypot2(b.b.x - P.x, b.b.z - P.z) < 0.9) { if (blocksSight(c, met, b, 0.36)) cost += 0.6; } else if (blocksSight(c, at, b, 0.6) || blocksSight(c, met, b, 0.5)) cost += 2; }
    if (!best || cost < best.cost) best = { pos: c, yaw: f.yaw, cost, a, name: '' };
  }
  const r = best.a > 180 ? 360 - best.a : best.a;                                                 // (round from straight behind him)
  best.name = r <= 60 ? 'behindBat' : r >= 120 ? 'frontOn' : 'sideOn';
  return best;
}
