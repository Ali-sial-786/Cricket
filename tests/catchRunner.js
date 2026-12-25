// Somebody who runs to catches (catchMove.js Legs) as people do, for the tests: a moment to find the ball, then the stick to where the ring and
// the arrow say it comes down, never quite straight; full length for it when told to. His clock is the real one, the ball's is slowed.
import { CONFIG } from '../src/config.js';
import { slowFor, comesDown, at, Legs } from '../src/game/catchMove.js';

const C = CONFIG.catching, U = C.run, hyp = Math.hypot, _b = { t: 0, x: 0, y: 0, z: 0 };
export const WAYS = { R: CONFIG.field.boundaryRadius - C.ropeIn, men: [{ x: 0, z: 0, r: U.clear }, { x: 0, z: -20.12, r: U.clear }], n: 2, pen: null };

// s: the chance (planRun's); look: s (real) before he is off; err: rad he is off the way to it, at most (it changes four times a second); dives: he
// does as he is told (react: s after); H: s a frame; ways: where he may go.
// -> off (m from the ball's line as it is at his hands), there (s from its start till he was under it, or null), real (s, all of it), spare (s, real,
// under it before it is there), most (m/s), left (m from the ball low down, if he dived: `dived`, the time), over (m his eyes are above it), way: [[x, z]…]
export function runTo(s, level, rng, { look = U.look[level], err = 0.35, dives = false, react = 0.25, H = 1 / 72, bend = U.bend[level], ways = WAYS, stop = 0.35 } = {}) {
  const M = new Legs(), p = { x: s.start.x, z: s.start.z }, G = { x: 0, z: 0 }, way = [], q = { t: 0, x: 0, y: 0, z: 0 };
  let Q = s.path ? comesDown(s.path, s.tStart, U.dive.low, q) : null;
  M.begin();
  let t = s.tStart, real = 0, ts = 1, wrong = 0, next = 0, yaw = Math.atan2(-s.face.x, -s.face.z), there = null, since = null, most = 0, asked = 0, dived = null;
  const end = () => (dived != null ? Q.t : s.tArrive);
  while (t < end()) {
    if (s.path && at(s.path, t, _b)) { const dx = _b.x - p.x, dz = _b.z - p.z; if (hyp(dx, dz) > 1.5) yaw = Math.atan2(-dx, -dz); }      // (eyes on it)
    const off = hyp(p.x - s.x, p.z - s.z), want = slowFor(s, s.tArrive - t, Math.max(0, off - C.standOff), level);
    ts += (want - ts) * Math.min(1, H * 10);
    if (off < U.under) { there ??= t - s.tStart; since ??= real; } else since = null;
    if (s.kind !== 'sky' && s.path && dived == null) Q = M.meet(s.path, t, p, q);
    if (dives && Q && dived == null) { asked = M.wants(Q, Q.t - t, p) ? asked + H : 0; if (asked >= react && M.dive(Q, Q.t - t, p, 1.62)) dived = t; }
    M.way(s, Q, s.tArrive - t, p, yaw, G);
    const gx = G.x - p.x, gz = G.z - p.z, d = hyp(gx, gz), stick = { x: 0, y: 0 };
    if (real >= next) { next = real + 0.25; wrong = err * (rng() * 2 - 1); }
    if (real >= look && d > stop) { const a = Math.atan2(-gx, -gz) - yaw + wrong, k = d < 1 ? 0.6 : 1; stick.x = -Math.sin(a) * k; stick.y = -Math.cos(a) * k; }
    M.step(H * ts, H, stick, yaw, p, G, bend, ways);
    p.x += M.dx; p.z += M.dz; most = Math.max(most, M.speed); way.push([p.x, p.z, M.drop]);
    t += H * ts; real += H;
  }
  return { off: hyp(p.x - s.x, p.z - s.z), there, real, spare: since == null ? 0 : real - since, most, ran: M.ran, dived, left: dived == null ? null : hyp(p.x - Q.x, p.z - Q.z), over: dived == null ? null : 1.62 - M.drop - Q.y, way };
}
