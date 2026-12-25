// Running to a catch (CONFIG.catching.run). You are the fielder it goes to: from his own place -- or as much nearer as it takes for the
// chance to be a fair one -- you run to where it comes down, your eyes on the ball, and go full length for it if you must.
//
//   planRun(spec, from, o)       a chance (catching.js) to be run to: where you start, when it begins, how slow time goes on the way
//   slowFor(spec, left, go, …)   the time scale: as slow as it always was while you are a long way from it, a little quicker the nearer you are
//   Legs                         you on the move: the stick, your last steps to it (taken for you, by the level), the rope, the stumps, the dive
//
// You run the way you push the stick, from the way you look. Near enough the way to it, you go straight there, and pull up where it will come
// down in front of your face -- whichever way that is turned: in under it, going back with it over your head, or across.
//
// Pure JS (no three.js), nothing made per frame. Tested in tests/catchMove.test.js.
import { CONFIG } from '../config.js';
import { clamp, hypot2 } from '../physics/math.js';
import { PITCH } from '../physics/pitch.js';

const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const lerp = (a, b, k) => a + (b - a) * k;
const of = (o, level) => o[level] ?? o.medium;

// spec: the chance; from {x, z}: where he stood as it was hit; after: s from the hit, no sooner than this (it is past his pads).
// -> the same chance with start {x, z}, gap (m from there to where it is taken), tStart, face, and how time goes (slowFor): tight, takeAt.
export function planRun(spec, from, { level = 'medium', after = 0, C = CONFIG.catching } = {}) {
  const U = C.run, S = spec.stand, dx = from.x - S.x, dz = from.z - S.z, d = hypot2(dx, dz), v = U.speed * U.eff;
  const find = of(U.look, level) + U.ease, near = of(C.near, level), tA = spec.tArrive;
  let gap = d < U.least ? 0 : Math.min(d, U.most), t0, tight = null, takeAt = null;
  if (spec.kind === 'sky') {
    const spare = of(U.spare, level);
    t0 = Math.max(C.skyAfterHit, after);
    const W = tA - t0 - spare, k = lerp(near[0], C.skyScale, smooth(gap / C.farSky));
    if (find * k + gap / v > W) {
      // (no time in hand: time goes slower, and what that does not give you, you start nearer)
      tight = clamp((W - gap / v) / find, U.slowest, k);
      gap = clamp((W - find * tight) * v, 0, gap);
    } else t0 = Math.max(t0, Math.min(spec.tStart, tA - spare - find * k - gap / v - 0.6));
  } else {
    // A close one, a step or two away: its last C.leadTime s, all of it slow. Further off, you are off sooner, and it is not so slow on the way.
    const cap = Math.min(tA, C.leadTime) / C.minReal, k = Math.min(cap, lerp(near[2], C.slowMo, smooth(gap / C.farTake)));
    const last = tA - Math.max(spec.tStart, after), a = clamp((last - find * k - U.hands) * v, 0, gap);
    const first = Math.max(after, Math.min(C.skyAfterHit, spec.tStart)), b = clamp((tA - first - find * U.flat - U.hands) * v, 0, gap);
    t0 = Math.max(spec.tStart, after);
    if (gap > a && b > a + 0.3) { gap = b; takeAt = U.flatAt; t0 = Math.max(first, tA - U.hands - find * U.flat - gap / v); } else gap = a;
  }
  if (gap < U.least) gap = 0;
  const x = S.x + (gap ? dx / d * gap : 0), z = S.z + (gap ? dz / d * gap : 0);
  const out = { ...spec, legs: true, start: { x, z }, gap, tStart: t0, tight, takeAt };
  // (you look to where the ball is by then)
  const b = gap && spec.path && at(spec.path, t0, _b);
  if (b) { const fx = b.x - x, fz = b.z - z, l = hypot2(fx, fz); if (l > 0.5) out.face = { x: fx / l, z: fz / l }; }
  return out;
}

// How slow time goes, `left` s (game) before the take with `go` m still to go. (A chance with a time scale of its own keeps to it: spec.fixed.)
export function slowFor(spec, left, go, level = 'medium', C = CONFIG.catching) {
  if (spec.fixed) return spec.scale;
  const N = of(C.near, level), last = smooth(go / C.farTake);
  if (spec.kind === 'sky') {
    if (left < C.deepAt) return lerp(N[1], C.deepScale, last);
    const T = spec.tight;
    return T != null ? lerp(N[0], T, smooth(go / Math.min(C.farSky, Math.max(1, spec.gap)))) : lerp(N[0], C.skyScale, smooth(go / C.farSky));
  }
  if (spec.takeAt != null && left > spec.takeAt) return C.run.flat;
  return Math.min(Math.min(spec.tArrive, C.leadTime) / C.minReal, lerp(N[2], C.slowMo, last));
}

// ---- the ball's way (trajectory.js predict's samples, t from the hit)
const _b = { t: 0.5, x: 0.5, y: 0.5, z: 0.5 };
function between(a, b, u, out) { out.t = lerp(a.t, b.t, u); out.x = lerp(a.x, b.x, u); out.y = lerp(a.y, b.y, u); out.z = lerp(a.z, b.z, u); return out; }
export function at(path, t, out) {
  for (let i = 1; i < path.length; i++) if (path[i].t >= t) { const a = path[i - 1], b = path[i]; return between(a, b, clamp((t - a.t) / Math.max(1e-6, b.t - a.t), 0, 1), out); }
  return null;
}
// Where it comes down to `low` m, from t on (or where it lands, if it is lower than that already). null: it is down.
export function comesDown(path, t, low, out) {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    if (b.t < t) continue;
    if (b.bouncesSinceBat > 0) return a.bouncesSinceBat > 0 ? null : between(a, a, 0, out);
    if (b.y <= low && b.y < a.y) return a.y > low ? between(a, b, (a.y - low) / (a.y - b.y), out) : null;
  }
  return null;
}

// ---- you
const AWAY = [0.28, 0.22], MID = 1 - (AWAY[0] + AWAY[1]) / 2, SLIDES = 4.6;       // a dive: up to speed, and down to the slide (shares of its time); m/s along the grass
export class Legs {
  constructor() {
    this.vx = 1e-9; this.vz = 1e-9;                        // m/s (the game's clock)
    this.dx = 1e-9; this.dz = 1e-9; this.drop = 1e-9;      // this frame: m along the ground; m your eyes are down
    this.ran = 1e-9;                                       // m so far
    this.air = { on: false, t: 0.5, T: 0.5, ex: 0.5, ez: 0.5, m: 0.5, v0: 0.5, v: 0.5, v1: 0.5, down: 0.5, flat: 0.5, up: 0.5, short: 0.5, sx: 0.5, sz: 0.5 };
    this.dived = false;
    this.long = false;                                     // too far on your feet: you are running to where you would go full length for it (way)
    this.here = this.off = false; this.hx = 0.5; this.hy = 0.5;      // under it, and how the stick was pushed as you got there; off: you have been away from it
  }
  begin() { this.vx = this.vz = this.dx = this.dz = this.drop = this.ran = 1e-9; this.air.on = this.dived = this.long = this.here = this.off = false; }
  get speed() { return hypot2(this.vx, this.vz); }

  // One frame. dt: s of the game's clock, real: s of yours; stick {x, y}; yaw: the way you look; p: your head {x, z}; to: where you are to be {x, z}: way()
  // (null: nobody knows yet); bend: how much of the way there is found for you (rad: C.run.bend); W: how far you may go { R: m from the middle,
  // men: [{x, z, r}], n, pen: {x, z, r} or null }.
  step(dt, real, stick, yaw, p, to, bend, W) {
    const U = CONFIG.catching.run;
    if (this.air.on) { this.fly(dt, real); this.keepIn(p, W, U.dive.rope); this.move(dt); return; }
    const mag = hypot2(stick.x, stick.y);
    let wx = 0, wz = 0;
    if (mag > U.dead) {
      const f = Math.min(1, (mag - U.dead) / (0.95 - U.dead)), s = Math.sin(yaw), c = Math.cos(yaw);
      let ux = (s * stick.y + c * stick.x) / mag, uz = (c * stick.y - s * stick.x) / mag, V = U.speed * f * (0.4 + 0.6 * f);
      if (to && bend > 0) {
        const tx = to.x - p.x, tz = to.z - p.z, d = hypot2(tx, tz), px = stick.x / mag, py = stick.y / mag;
        if (d > 0.6) this.off = true;
        if (this.here && px * this.hx + py * this.hy > 0.6) {
          // (there: while you only go on pushing you stay, whichever way you turn to look up at it; push another way, or anew, and you go)
          V = Math.min(d * 7, 2.5);
          if (d > 1e-3) { ux = tx / d; uz = tz / d; }
        } else if (d > 0.02) {
          const ex = tx / d, ez = tz / d, a = Math.atan2(ux * ez - uz * ex, ux * ex + uz * ez), off = Math.abs(a);
          this.here = this.off && d < 0.35 && off < 1.1;
          if (this.here) { this.off = false; this.hx = px; this.hy = py; }
          // (near enough: by the angle; and near it by how far to the side of it you would go by: a stride is put right for you)
          const by = off < 1.1 ? smooth(d * Math.sin(off) / (bend * 1.2) - 1) : 1, k = a * (1 - Math.min(by, smooth(off / (bend * 0.5) - 1))), ck = Math.cos(k), sk = Math.sin(k), nx = ux * ck - uz * sk;
          uz = ux * sk + uz * ck; ux = nx;
          if (off < 1.1) V = Math.min(V, Math.sqrt(2 * U.brake * d), d * 7);
        }
      }
      wx = ux * V; wz = uz * V;
    } else this.here = false;
    const ax = wx - this.vx, az = wz - this.vz, al = hypot2(ax, az), most = U.speed / U.ease * real, k = al > most ? most / al : 1;
    this.vx += ax * k; this.vz += az * k;
    this.keepIn(p, W);
    this.move(dt);
  }
  move(dt) { this.dx = this.vx * dt; this.dz = this.vz * dt; this.ran += this.speed * dt; }
  // Where to run (s: the chance; left: s till it is there, game time): under it; and when that is too far on your feet, to where you would go
  // full length for it (Q: comesDown, meet) -- a metre or two on from there, along its way.
  way(s, Q, left, p, yaw, out) {
    const C = CONFIG.catching;
    this.long = !!Q && hypot2(s.x - p.x, s.z - p.z) - C.standOff > C.run.speed * Math.max(0, left) + C.run.dive.arm * (this.long ? 0.4 : 1);
    if (this.long) { out.x = Q.x; out.z = Q.z; return out; }
    return this.spot(s, yaw, out);
  }
  // Where you want to be for a ball that comes down at `to`: with it in front of your face.
  spot(to, yaw, out) { const s = CONFIG.catching.standOff; out.x = to.x + Math.sin(yaw) * s; out.z = to.z + Math.cos(yaw) * s; return out; }

  // Not over the rope; round the stumps and the men; and before the ball is hit no further than a few steps from where you were put.
  keepIn(p, W, more = 0) {
    const B = CONFIG.catching.run.brake;
    this.inside(p.x, p.z - PITCH.centerZ, W.R + more, B);
    if (W.pen) this.inside(p.x - W.pen.x, p.z - W.pen.z, W.pen.r, B);
    for (let i = 0; i < W.n; i++) {
      const m = W.men[i], x = p.x - m.x, z = p.z - m.z, d = hypot2(x, z);
      if (d > m.r + 2 || d < 1e-3) continue;
      const nx = x / d, nz = z / d, on = -(this.vx * nx + this.vz * nz), may = Math.sqrt(2 * 40 * Math.max(0, d - m.r));
      if (on <= may) continue;
      // (what is left of it goes round him, on the side you are passing)
      const side = this.vx * -nz + this.vz * nx >= 0 ? 1 : -1, rest = on - may;
      this.vx += nx * rest - nz * side * rest * 0.8; this.vz += nz * rest + nx * side * rest * 0.8;
    }
  }
  // (x, z): you, from the middle of a circle of R m that you stay inside.
  inside(x, z, R, brake) {
    const r = hypot2(x, z);
    if (r < 1e-3) return;
    const ox = x / r, oz = z / r, out = this.vx * ox + this.vz * oz, room = Math.max(0, R - r), may = Math.min(Math.sqrt(2 * brake * room), room * 8);
    if (out > may) { this.vx -= ox * (out - may); this.vz -= oz * (out - may); }
  }

  // ---- full length
  // How far (m) a dive now would take you toward (ex, ez) in T s: off at the speed you are going, up to more than that at once, and down onto a
  // slide as you land (the shares of T: AWAY).
  diveReach(ex, ez, T) { const D = CONFIG.catching.run.dive, v = Math.max(0, this.vx * ex + this.vz * ez); return T * (v * AWAY[0] / 2 + (D.leap + D.carry * v) * MID + SLIDES * AWAY[1] / 2); }
  // Where to meet a flat one, there in the air from now on (t: s from the hit): where you are least far off getting to it. out, or null: it is down.
  meet(path, t, p, out) {
    const F = CONFIG.catching.run.dive.flat;
    let best = 1e9, got = false;
    for (let i = 1; i < path.length; i++) {
      const b = path[i];
      if (b.bouncesSinceBat > 0) break;
      if (b.t < t + 0.05 || b.y < F[0] || b.y > F[1]) continue;
      const x = b.x - p.x, z = b.z - p.z, d = hypot2(x, z) || 1e-6, off = d - Math.max((this.vx * x + this.vz * z) / d, 4.5) * (b.t - t);
      if (off < best) { best = off; got = true; out.t = b.t; out.x = b.x; out.y = b.y; out.z = b.z; }
    }
    return got ? out : null;
  }
  // Is it one to dive for? Not to be had on your feet in `left` s (game) from here, and full length it is.
  wants(Q, left, p) {
    const D = CONFIG.catching.run.dive, x = Q.x - p.x, z = Q.z - p.z, d = hypot2(x, z);
    if (this.air.on || this.drop > 0.05 || d < D.least || left > D.early || left < 0.2) return false;
    const ex = x / d, ez = z / d, v = this.vx * ex + this.vz * ez;
    return d > Math.max(v, 4.5) * left + D.arm && d - D.short - 0.4 < this.diveReach(ex, ez, clamp(left, D.secs[0], D.secs[1]));
  }
  // For the ball at Q {x, y, z}, there in `left` s (game); eyes: m up. True: you are off your feet.
  dive(Q, left, p, eyes) {
    const D = CONFIG.catching.run.dive, A = this.air, x = Q.x - p.x, z = Q.z - p.z, d = hypot2(x, z);
    if (A.on || this.drop > 0.05 || d < D.least || left > D.early || left < 0.08) return false;
    const ex = x / d, ez = z / d, v0 = this.vx * ex + this.vz * ez, run = Math.max(0, v0);
    let T = clamp(left, D.secs[0], D.secs[1]);
    const m = Math.min(d - D.short, this.diveReach(ex, ez, T));
    // (no slower through the air than you were running: you are there first, and wait for it on the grass)
    T = clamp(m / Math.max(3.5, run), D.secs[0], T);
    A.on = this.dived = true; A.t = A.up = 0; A.T = T; A.ex = ex; A.ez = ez; A.m = m; A.short = d - D.short - m;
    A.v0 = Math.min(run, m / T / (AWAY[0] / 2)); A.v1 = Math.min(T < left - 0.1 ? 2.5 : SLIDES, m / T); A.v = (m / T - A.v0 * AWAY[0] / 2 - A.v1 * AWAY[1] / 2) / MID;
    A.sx = this.vx - v0 * ex; A.sz = this.vz - v0 * ez;         // (what you were doing across it dies away)
    // (down to it as you get there; and onto the grass)
    A.flat = Math.max(0, eyes - D.floor); A.down = clamp(eyes - Q.y - D.eyes, Math.min(0.2, A.flat), A.flat);
    return true;
  }
  fly(dt, real) {
    const D = CONFIG.catching.run.dive, A = this.air, T = A.T;
    A.t += dt;
    let v = 0, side = 0;
    if (A.t < T) {
      const u = A.t / T, w = 1 - u;
      v = u < AWAY[0] ? lerp(A.v0, A.v, u / AWAY[0]) : w < AWAY[1] ? lerp(A.v1, A.v, w / AWAY[1]) : A.v; side = w * w;
      this.drop = A.down * smooth(Math.pow(u, 1.25));
    } else {
      const s = A.t - T;
      v = Math.max(0, A.v1 - D.slide * s); this.drop = lerp(A.down, A.flat, smooth(s / D.down));
      if (v === 0 && s >= D.down) {
        A.up += real;
        const g = (A.up - D.lies) / D.rise;
        this.drop = A.flat * (1 - smooth(g));
        if (g >= 1) { A.on = false; this.drop = 0; }
      }
    }
    this.vx = A.ex * v + A.sx * side; this.vz = A.ez * v + A.sz * side;
  }
}
