// Made-up balls on the tape for the replay's tests (replayCamera, stillViews): bowled, hit, caught, run out; the plan the director makes
// of one, and that plan walked through at 72 Hz.
import { direct, planAt } from '../src/game/replayDirector.js';
import { hypot2 } from '../src/physics/math.js';

export const DT = 1 / 90, PRE = 2, T0 = 100, CZ = -10.06;
export const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// A ball on the tape: in the bowler's hand, bowled to the bat in 0.6 s, then
// hit with velocity v (gravity, damped bounces, rolling friction, stopped by
// the boards 68 m from the middle); v null: left alone, on to the keeper.
export function shot(v, { after = 5 } = {}) {
  const pts = [], rel = [0.4, 2.1, -18.9], bat = [-0.2, 0.8, -1.2], fl = 0.6;
  const p = bat.slice(), vel = v ? v.slice() : [0, 0, 0];
  for (let t = -PRE; t < fl + after; t += DT) {
    if (t < 0) pts.push({ x: rel[0], y: rel[1], z: rel[2], vis: true });
    else if (t < fl) { const k = t / fl; pts.push({ x: rel[0] + (bat[0] - rel[0]) * k, y: rel[1] + (bat[1] - rel[1]) * k, z: rel[2] + (bat[2] - rel[2]) * k, vis: true }); }
    else {
      if (v) {
        if (vel[0] || vel[1] || vel[2]) vel[1] -= 9.81 * DT;
        for (let a = 0; a < 3; a++) p[a] += vel[a] * DT;
        if (p[1] < 0.036) { p[1] = 0.036; vel[1] = Math.abs(vel[1]) * 0.45; if (vel[1] < 0.5) vel[1] = 0; }
        if (p[1] <= 0.04) { vel[0] *= 1 - 0.35 * DT; vel[2] *= 1 - 0.35 * DT; }
        const r = Math.hypot(p[0], p[2] - CZ);
        if (r > 68 && r < 70 && p[1] < 1) { p[0] *= 68 / r; p[2] = CZ + (p[2] - CZ) * 68 / r; vel[0] = vel[2] = 0; }   // (the boards)
        else if (r >= 70 && p[1] < 1 + (r - 70) * 0.6) vel[0] = vel[1] = vel[2] = 0;                                    // (into the raked seats)
      } else { if (p[2] < 6) p[2] += 22 * DT; p[1] = 0.9; }
      pts.push({ x: p[0], y: p[1], z: p[2], vis: true });
    }
  }
  return pts;
}
export const person = (x, z) => ({ a: { x, y: 1.9, z }, b: { x, y: 0.95, z }, c: { x, y: 0.05, z } });
export function tapeOf(pts, people = [person(-0.4, -1.1), person(0.4, -21.6), person(0.9, 5)]) {
  const first = T0 - PRE, last = first + (pts.length - 1) * DT;
  const at = (t) => Math.max(0, Math.min(pts.length - 1, (t - first) / DT));
  return {
    first, last, pts,
    ball: (t, o) => { const f = at(t), i = Math.min(pts.length - 2, Math.floor(f)), k = f - i, a = pts[i], b = pts[i + 1]; o.x = a.x + (b.x - a.x) * k; o.y = a.y + (b.y - a.y) * k; o.z = a.z + (b.z - a.z) * k; return a.vis; },
    bodies: () => people.map((p, k) => ({ k, a: { ...p.a }, b: { ...p.b }, c: { ...p.c } })),
    figure: (k, t, o) => { const p = people[k]; if (!p) return false; o.x = p.c.x; o.y = 0; o.z = p.c.z; return true; },
    // the first time the ball is past the rope, and where it was caught (it stops there)
    crossAt() { for (let i = 0; i < pts.length; i++) if (Math.hypot(pts[i].x, pts[i].z - CZ) > 65) return first + i * DT; return null; },
  };
}
// A catch: the ball's flight from the bat ends in a fielder's hands at `at` s after the hit.
export function caughtAt(v, at) {
  const pts = shot(v), i = Math.round((PRE + 0.6 + at) / DT), c = { ...pts[i] };
  for (let j = i; j < pts.length; j++) pts[j] = { x: c.x, y: 1.2, z: c.z, vis: true };
  return { pts, catcher: c };
}

// A run-out: pushed to a fielder at `f` (there 2 s after the hit), held, thrown at the stumps at `end`, there at T0 + 0.6 + 3.2.
export function thrown(f, end = 'bowling') {
  const pts = shot(null), sz = end === 'bowling' ? -20.12 : 0, iHit = Math.round((PRE + 0.6) / DT);
  for (let i = iHit; i < pts.length; i++) {
    const t = (i - iHit) * DT;
    if (t < 2) { const k = t / 2; pts[i] = { x: -0.2 + (f.x + 0.2) * k, y: 0.05, z: -1.2 + (f.z + 1.2) * k, vis: true }; }
    else if (t < 2.6) pts[i] = { x: f.x, y: 1.4, z: f.z, vis: true };
    else if (t < 3.2) { const k = (t - 2.6) / 0.6; pts[i] = { x: f.x + (0 - f.x) * k, y: 1.4 - 0.6 * k + 1.2 * Math.sin(Math.PI * k), z: f.z + (sz - f.z) * k, vis: true }; }
    else pts[i] = { x: 0.1, y: 0.4, z: sz, vis: true };
  }
  return pts;
}

export function plan(story, tier, pts, extra = {}, xr = false, people) {
  const tape = tapeOf(pts, people);
  const cross = tape.crossAt();
  const m = { release: T0, arrive: T0 + 0.6, hit: extra.noHit ? null : T0 + 0.6, cross, dead: cross != null ? cross + 0.02 : tape.last - 1.0, ...extra };
  return { p: direct({ story, tier, m, tape, xr }), tape, m };
}
// Walk a plan at 72 Hz (real time): the camera, the ball, the shot.
export function walk(p, tape) {
  const out = [], o = {}, b = { x: 0, y: 0, z: 0 };
  for (let u = 0; u <= p.len + 1e-9; u += 1 / 72) {
    planAt(p, u, o); tape.ball(o.t, b);
    out.push({ u, t: o.t, x: o.x, y: o.y, z: o.z, yaw: o.yaw, pitch: o.pitch, shot: o.shot, rate: o.rate, bx: b.x, by: b.y, bz: b.z });
  }
  return out;
}

export const HITS = { cover: [24, 3, -14], square: [30, 2, 0], pull: [-26, 5, -6], drive: [6, 2, -30], fine: [-6, 1, 20], push: [6, 0.5, -8] };

// The usual three and one more figure at p (a catcher, a fielder chasing a four to the rope).
export const withMan = (p) => [person(-0.4, -1.1), person(0.4, -21.6), person(0.9, 5), person(p.x + 0.3, p.z)];
export const ballOf = (pts, t) => { const o = { x: 0, y: 0, z: 0 }; tapeOf(pts).ball(t, o); return o; };
// (5 m inside the rope beside the ball's line where it crosses)
export const chaserOf = (pts) => { const t0 = tapeOf(pts), C = ballOf(pts, t0.crossAt()), r = hypot2(C.x, C.z - CZ); return { x: C.x - C.x / r * 5 + 2, z: C.z - (C.z - CZ) / r * 5 }; };
// Recorded balls of every story, for the takes' tests.
export const BALLS = () => [
  ['routine', 'routine', shot(HITS.push)], ['routine', 'routine', shot(HITS.pull)], ['routine', 'routine', shot(null), { noHit: true }],
  ['bowled', 'wicket', shot(null), { noHit: true, wicket: T0 + 0.62 }], ['lbw', 'wicket', shot(null), { noHit: true, pad: T0 + 0.58 }], ['lbw', 'close', shot(null), { noHit: true, pad: T0 + 0.58 }],
  ['beaten', 'close', shot(null), { noHit: true }], ['edge', 'close', shot(HITS.fine)], ['appeal', 'close', shot(null), { noHit: true }], ['bouncer', 'close', shot(null), { noHit: true }],
  ['four', 'boundary', shot(HITS.cover)], ['four', 'boundary', shot(HITS.square)], ['four', 'boundary', shot([0.5, 1.2, -29])], ['four', 'boundary', shot([-6, 1, 30])],
  ['six', 'boundary', shot([-17, 17, -14])], ['six', 'boundary', shot([1, 18, -24])],
  ['caught', 'wicket', caughtAt([-12, 14, -10], 2.4).pts, { caught: T0 + 3.0 }, withMan(caughtAt([-12, 14, -10], 2.4).catcher)], ['caught', 'wicket', caughtAt([1, 2, 20], 0.5).pts, { caught: T0 + 1.1 }, withMan(caughtAt([1, 2, 20], 0.5).catcher)],
  ['dropped', 'close', shot([-12, 14, -10]), { dropT: T0 + 3.0 }, withMan(caughtAt([-12, 14, -10], 2.4).catcher)], ['dive', 'close', shot(HITS.push), { diveT: T0 + 1.6 }, withMan(ballOf(shot(HITS.push), T0 + 1.6))],
  ['four', 'boundary', shot(HITS.cover), {}, withMan(chaserOf(shot(HITS.cover)))], ['four', 'boundary', shot([-6, 1, 30]), {}, withMan(chaserOf(shot([-6, 1, 30])))],
  ['runout', 'wicket', thrown({ x: 14, z: -32 }, 'bowling'), { brk: T0 + 3.8, brkEnd: 'bowling' }], ['runout', 'close', thrown({ x: -12, z: 4 }, 'batting'), { brk: T0 + 3.8, brkEnd: 'batting' }],
  ['stumped', 'wicket', shot(null), { noHit: true, brk: T0 + 1.2, brkEnd: 'batting' }], ['misfield', 'close', shot(HITS.drive)], ['misfield', 'close', shot(HITS.push)],
];
