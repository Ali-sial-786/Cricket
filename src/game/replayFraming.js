import { hypot2, hypot3 } from '../physics/math.js';
// Replay camera geometry and timing (no three.js, so it can be tested in node).
// The cut itself (angles, tempo, which balls) is src/game/replayDirector.js.
//
// 1. Clearance. keepClear / nearestOnBody: the camera is never nearer than
//    CLEAR to anybody. A body is { a: top of the head, b: hips, c: the ground
//    under the hips }, points as { x, y, z }; the two segments a–b and b–c
//    stand in for the person. blocksSight / badness: who is in the way.
// 2. pathStats: what a run of camera poses did (cuts, speeds, the ball in view).
// 3. When a replay plays (replayAt) and how much tape it needs after the ball
//    is dead (tailFor).

export const CLEAR = 1.0;     // m: the replay camera never comes closer than this to anybody's head or body
export const SIGHT = 0.42;    // m: a body this close to the line of sight to the batter blocks the view

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Where along a→b (0..1) is nearest p.
export function segParam(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const L = abx * abx + aby * aby + abz * abz;
  if (L < 1e-9) return 0;
  return clamp(((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / L, 0, 1);
}
function lerpP(a, b, u, out) { out.x = a.x + (b.x - a.x) * u; out.y = a.y + (b.y - a.y) * u; out.z = a.z + (b.z - a.z) * u; return out; }
const dist = (p, q) => hypot3(p.x - q.x, p.y - q.y, p.z - q.z);

// The nearest point of a body to p (written into out).
const _t = { x: 0, y: 0, z: 0 };
export function nearestOnBody(p, B, out = { x: 0, y: 0, z: 0 }) {
  lerpP(B.a, B.b, segParam(p, B.a, B.b), out);
  const t = lerpP(B.b, B.c, segParam(p, B.b, B.c), _t);
  if (dist(p, t) < dist(p, out)) { out.x = t.x; out.y = t.y; out.z = t.z; }
  return out;
}

// Is p nearer than r to a body? (Most are nowhere near: told from above first.)
const _near = { x: 0, y: 0, z: 0 };
export function nearBody(p, B, r) {
  const { a, b, c } = B, dx = Math.abs(p.x - b.x), dz = Math.abs(p.z - b.z);
  const lx = r + Math.max(Math.abs(a.x - b.x), Math.abs(c.x - b.x)), lz = r + Math.max(Math.abs(a.z - b.z), Math.abs(c.z - b.z));
  if (dx > lx + 1e-6 || dz > lz + 1e-6) return false;
  return dist(p, nearestOnBody(p, B, _near)) < r;
}

// Move p (in place) until it is at least r from every body, and above the grass.
export function keepClear(p, bodies, r = CLEAR) {
  const q = { x: 0, y: 0, z: 0 };
  for (let it = 0; it < 4; it++) {
    let moved = false;
    for (const B of bodies) {
      nearestOnBody(p, B, q);
      const d = dist(p, q);
      if (d >= r - 1e-6) continue;
      let nx = 0, ny = 1, nz = 0;
      if (d > 1e-4) { nx = (p.x - q.x) / d; ny = (p.y - q.y) / d; nz = (p.z - q.z) / d; }
      p.x = q.x + nx * r; p.y = q.y + ny * r; p.z = q.z + nz * r;
      moved = true;
    }
    if (p.y < 0.35) p.y = 0.35;
    if (!moved) break;
  }
  return p;
}

// Does this body stand in the line of sight from pos to at?
const _w = { x: 0, y: 0, z: 0 }, _x = { x: 0, y: 0, z: 0 };
export function blocksSight(pos, at, B, sight = SIGHT) {
  const w = _w, x = _x;
  for (let i = 0; i <= 4; i++) {
    lerpP(B.a, B.c, i / 4, w);                            // head … ground
    const u = segParam(w, pos, at);
    if (u < 0.04 || u > 0.93) continue;
    if (dist(lerpP(pos, at, u, x), w) < sight) return true;
  }
  return false;
}

// How badly a camera at pos looking at `at` is placed: 3 for each body too
// close, 1 for each body in the way.
export function badness(pos, at, bodies) {
  let bad = 0;
  for (const B of bodies) {
    if (nearBody(pos, B, CLEAR)) bad += 3;
    if (blocksSight(pos, at, B)) bad += 1;
  }
  return bad;
}

const D2R = Math.PI / 180;
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// What a path (or a recorded run of camera poses) did, for tests and the
// harness: frames = [{ t, x, y, z, yaw, bx, by, bz, ball (in play and drawn) }].
// cuts: frames where the camera jumped (more than `jump` m, or `turn` rad, in one step).
export function pathStats(frames, { jump = 0.5, turn = 0.2, cone = 20 * D2R } = {}) {
  const s = { frames: frames.length, maxStep: 0, maxSpeed: 0, maxAccel: 0, maxYawRate: 0, maxYawAccel: 0, cuts: 0, maxRise: 0, minBall: Infinity, inCone: 1, worstOff: 0 };
  let pv = null, pw = null, seen = 0, inside = 0;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (i > 0) {
      const p = frames[i - 1], dt = Math.max(1e-6, f.t - p.t);
      const step = hypot3(f.x - p.x, f.y - p.y, f.z - p.z), dy = Math.abs(wrap(f.yaw - p.yaw));
      const v = step / dt, wr = dy / dt;
      s.maxStep = Math.max(s.maxStep, step); s.maxSpeed = Math.max(s.maxSpeed, v); s.maxYawRate = Math.max(s.maxYawRate, wr);
      s.maxRise = Math.max(s.maxRise, Math.abs(f.y - p.y));
      if (step > jump || dy > turn) s.cuts++;
      const vel = [(f.x - p.x) / dt, (f.z - p.z) / dt], wv = wrap(f.yaw - p.yaw) / dt;
      if (pv) s.maxAccel = Math.max(s.maxAccel, hypot2(vel[0] - pv[0], vel[1] - pv[1]) / dt);
      if (pw != null) s.maxYawAccel = Math.max(s.maxYawAccel, Math.abs(wv - pw) / dt);
      pv = vel; pw = wv;
    }
    if (f.ball) {
      const dx = f.bx - f.x, dz = f.bz - f.z;
      s.minBall = Math.min(s.minBall, hypot3(dx, f.by - f.y, dz));
      const off = hypot2(dx, dz) > 0.5 ? Math.abs(wrap(Math.atan2(dx, dz) - f.yaw)) : 0;
      seen++; if (off <= cone) inside++;
      s.worstOff = Math.max(s.worstOff, off);
    }
  }
  s.inCone = seen ? inside / seen : 1;
  return s;
}

// ---------------------------------------------------------------- the timing
export const TAIL = 1.0;    // s on the tape after the ball is dead before its replay starts…
export const TAIL_OUT = 2.0;   // …after a catch, or the stumps broken by a fielder (stumped, run out, or a near thing)
// …and after what is to be enjoyed first: a six goes on into the stands (the crowd up, at night the fireworks), a four has its
// signal, the stumps lie there a moment.
export const TAIL_FOR = { six: 2.8, four: 1.6, bowled: 1.5 };
export const tailFor = (m) => (m && (m.caught != null || m.break != null) ? TAIL_OUT : (m && TAIL_FOR[m.story]) || TAIL);

// When the replay of a ball whose result went up at t plays (game s): once
// tailFor s of its aftermath are on the tape; after a review (the result came
// well after the ball was dead), a moment after the verdict.
export function replayAt(m, t) {
  const dead = m.dead ?? t;
  return Math.max(dead + tailFor(m) + 0.05, t + (t - dead > 0.5 ? 1.0 : 0));
}

// ---------------------------------------------------------------- what a view shows
// What fills a view from cam (x, y, z) facing (yaw, pitch), as shares of an n x n
// grid of rays over hfov x vfov degrees: { turf, boards, screen, stand, sky } (the ground
// inside the boards; the advertising boards, BOARD_R m from the middle and
// BOARD_TOP m tall; a sightscreen; the stands and the crowd above / beyond them, up to 25° above
// level; the sky). For the tests, the harness and the director's choice of a
// boundary's last angle (at plan time, never per frame): its last picture must
// not be a board close-up or a sightscreen.
export const BOARD_R = 68.2, BOARD_TOP = 0.975;
// The sightscreens (render/ground.js SIGHTSCREEN): a dark face 26 m wide, 0.6-10.8 m up, 6 m behind the rope
// straight behind either end. A picture full of one is as bad as one full of boards.
export const SCREEN = { half: 13, bottom: 0.6, top: 10.8, dist: 71, back: 4.6 };   // (back: its braces and bogies behind the face)
// The stands (render/stadium.js BOWL): the front wall 84 m out, rising to 22 m at 110 m; the pavilion between
// 78° and 102° round from behind the batter (toward +x); the covered seats behind the sightscreens (350-10°,
// 170-190°: nobody sits there); the big screen (it shows REPLAY during a replay) at 241°, 93.8 m out, 26.8 m
// wide, 22.2-34 m up.
export const STAND = { front: 84, back: 110, top: 25, pavilion: [78, 102], covers: [[350, 10], [170, 190]] };
export const BIG = { az: -2.08, r: 93.8, half: 13.4, bottom: 22.2, top: 34 };
const inArc = (d, a0, a1) => (a0 <= a1 ? d >= a0 && d <= a1 : d >= a0 || d <= a1);
// The far root of |p + t dir| = R in xz (p in the ground's centred frame), or Infinity.
function circleT(ox, oz, dx, dz, R) {
  const a = dx * dx + dz * dz, b = 2 * (ox * dx + oz * dz), c = ox * ox + oz * oz - R * R;
  if (a < 1e-9) return Infinity;
  const disc = b * b - 4 * a * c; if (disc < 0) return Infinity;
  const t = (-b + Math.sqrt(disc)) / (2 * a); return t > 0 ? t : Infinity;
}
const SCREEN_PLANES = [0, SCREEN.back], SCREEN_ENDS = [-SCREEN.half, SCREEN.half];
export function viewShares(cam, yaw, pitch = 0, { hfov = 100, vfov = 90, n = 24, nv = n, cz = -10.06 } = {}) {
  const out = { turf: 0, boards: 0, screen: 0, stand: 0, pavilion: 0, covers: 0, bigscreen: 0, sky: 0 };
  const cy = Math.cos(yaw), sy = Math.sin(yaw), tH = Math.tan(hfov / 2 * Math.PI / 180), tV = Math.tan(vfov / 2 * Math.PI / 180);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const bnx = Math.sin(BIG.az), bnz = Math.cos(BIG.az), bpx = bnx * BIG.r, bpz = cz + bnz * BIG.r;
  const ox = cam.x, oz = cam.z - cz, inside = ox * ox + oz * oz < BOARD_R * BOARD_R;
  for (let i = 0; i < n; i++) for (let j = 0; j < nv; j++) {
    const u = ((i + 0.5) / n * 2 - 1) * tH, v = ((j + 0.5) / nv * 2 - 1) * tV;
    // camera space: forward (0, 0, 1) as yaw 0 faces +z (yaw: atan2(x, z))
    const fy = sp + v * cp, fh = cp - v * sp;                       // pitched forward / up
    let dx = sy * fh + cy * u, dz = cy * fh - sy * u, dy = fy;
    const L = Math.sqrt(dx * dx + dy * dy + dz * dz); dx /= L; dy /= L; dz /= L;
    const tg = dy < -1e-6 ? -cam.y / dy : Infinity;
    // (down onto the turf inside the boards, from inside them: nothing stands in between)
    if (inside && tg < Infinity && cam.y > 0) { const gx = ox + dx * tg, gz = oz + dz * tg; if (gx * gx + gz * gz < (BOARD_R - 0.01) * (BOARD_R - 0.01)) { out.turf++; continue; } }
    // the boards: |p - c| = BOARD_R in xz, BOARD_TOP >= y >= 0
    const tb = circleT(ox, oz, dx, dz, BOARD_R);
    // a sightscreen: the plane z = cz ± SCREEN.dist, |x| <= half, bottom..top (its face), and from behind
    // its back and braces (the plane SCREEN.back further out, and its ends)
    let ts = Infinity;
    for (let e = -1; e <= 1; e += 2) {
      if (inside && e * dz <= 0) continue;                       // (behind you)
      for (const dd of SCREEN_PLANES) {
        if (Math.abs(dz) < 1e-9) continue;
        const t = (cz + e * (SCREEN.dist + dd) - cam.z) / dz;
        if (t <= 0 || t >= ts) continue;
        const x = cam.x + dx * t, y = cam.y + dy * t;
        if (Math.abs(x) <= SCREEN.half && y >= (dd ? 0 : SCREEN.bottom) && y <= SCREEN.top) ts = t;
      }
      for (const sx of SCREEN_ENDS) {
        if (Math.abs(dx) < 1e-9) continue;
        const t = (sx - cam.x) / dx;
        if (t <= 0 || t >= ts) continue;
        const z = (cam.z + dz * t - cz) * e, y = cam.y + dy * t;
        if (z >= SCREEN.dist && z <= SCREEN.dist + SCREEN.back && y >= 0 && y <= SCREEN.top) ts = t;
      }
    }
    // the big screen: its plane, facing the middle
    let tB = Infinity;
    { const dn = dx * bnx + dz * bnz; if (Math.abs(dn) > 1e-6) { const t = ((bpx - cam.x) * bnx + (bpz - cam.z) * bnz) / dn; if (t > 0) { const x = cam.x + dx * t - bpx, z = cam.z + dz * t - bpz, y = cam.y + dy * t; if (Math.abs(x * bnz - z * bnx) <= BIG.half && y >= BIG.bottom && y <= BIG.top) tB = t; } } }
    // (the boards stop a ray only where it meets them below their top; above, it goes on to the screen or the stand)
    const yb = cam.y + dy * tb, tbv = tb < Infinity && yb <= BOARD_TOP && yb >= 0 && inside ? tb : Infinity;
    // (the ground: inside the boards the turf, out to the stands' wall an apron, under the stands their seats)
    let tgv = Infinity, groundStand = false;
    if (tg < Infinity) { const r2 = (ox + dx * tg) ** 2 + (oz + dz * tg) ** 2; if (r2 <= STAND.front * STAND.front) tgv = tg; else groundStand = true; }
    const near = Math.min(ts, tgv, tbv, tB);
    if (near === Infinity && !groundStand && dy <= 0 && tg === Infinity) { out.sky++; continue; }
    if (near < Infinity && near === ts) { out.screen++; continue; }
    if (near < Infinity && near === tB) { out.bigscreen++; continue; }
    if (near < Infinity && near === tgv) { out.turf++; continue; }
    if (near < Infinity && near === tbv) { out.boards++; continue; }
    // the stands, or over them: where the ray is at their back, and round which way it goes
    const tf = circleT(ox, oz, dx, dz, STAND.front), tk = circleT(ox, oz, dx, dz, STAND.back);
    if (!groundStand && (tk === Infinity || cam.y + dy * tk > STAND.top)) { out.sky++; continue; }
    const th = Math.min(tf, tk), deg = ((Math.atan2(ox + dx * th, oz + dz * th) * 180 / Math.PI) + 360) % 360;
    if (inArc(deg, STAND.pavilion[0], STAND.pavilion[1])) out.pavilion++;
    else if (STAND.covers.some(([a0, a1]) => inArc(deg, a0, a1))) out.covers++;
    else out.stand++;
  }
  const N = n * nv;
  for (const k in out) out[k] /= N;
  return out;
}
