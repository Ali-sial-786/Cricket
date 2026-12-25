// Catching practice as a game (catchPractice.js): how far you have to run for each ball, what a catch is worth, the streak that multiplies it,
// the golden ball, the stars of a set, and what is kept.
// Pure JS (no three.js). Tested in tests/catchGame.test.js.
import { CONFIG } from '../config.js';
import { clamp, hypot2 } from '../physics/math.js';
import { PITCH, groundDistance } from '../physics/pitch.js';
import { planRun, slowFor, comesDown } from './catchMove.js';

const DEG = Math.PI / 180;
// ---- where you start from
// A set's first ball .. its last (0 .. 1: of as far as you could run in the time there is), by the level; how many of them, once you are warm,
// you will have to go full length for.
export const RUN = {
  far: { easy: [0.3, 0.75], medium: [0.4, 0.9], hard: [0.5, 1] },
  dives: { easy: 0.18, medium: 0.28, hard: 0.38 },
  quick: { deep: 0.82, rope: 0.82, steepler: 0.7 },            // ... those hang this much less (x their time in the air): there would be time to run to them
  most: { ring: 3, steepler: 12, rope: 15, deep: 16 },         // m
  short: [0.65, 1.1], leap: 19,         // a dive: m short of it you would be on your feet, as it comes down to the grass; and no longer a run than that
  clear: 3,                            // m from the striker and the stumps
};
const of = (o, level) => o[level] ?? o.medium, _q = { t: 0.5, x: 0.5, y: 0.5, z: 0.5 };
// Your lag: s (real) you take over a run on top of running it flat out -- finding the ball, turning, not quite straight. At first what everybody is
// given for that; then what you have shown: the balls are as far off as they need to be for you.
export const lagFor = (level, C = CONFIG.catching) => of(C.run.look, level) + C.run.ease;
// after a run: s, its chance; took: s (game) from its start till you were under it (null: you never were: `off` m from it as it came down)
export function lagAfter(lag, s, took, off, level, C = CONFIG.catching) {
  if (s.kind !== 'sky' || s.gap < 3) return lag;
  const U = C.run, W = s.tArrive - s.tStart, ran = Math.max(0, s.gap + C.standOff - (took == null ? Math.max(U.under, off) : U.under));
  const now = ((took ?? W) - ran / U.speed) / slowFor(s, W, s.gap, level, C);
  return lag + (clamp(now, 0.35, 2) - lag) * 0.5;
}
// Is a ball `u` of the way through a set (0 .. 1; Three lives: how far on it is) to be one of those?
export const wantsDive = (kind, u, level, rng) => rng() < (kind !== 'ring' && u > 0.2 ? of(RUN.dives, level) * (0.5 + u) : 0);
// How far it is to a ball there (0 .. 1).
export const farFor = (u, level) => { const F = of(RUN.far, level); return F[0] + (F[1] - F[0]) * u; };
// b: a ball of catchPractice.js, its spec with the ball's path; k: 0 .. 1, how far; lag: yours; dive: it wants one.
// -> the chance, to be run to (catchMove.planRun).
export function runUp(b, rng, { k, level, lag = lagFor(level), dive = false }, C = CONFIG.catching) {
  const U = C.run, s = b.spec, S = s.stand, most = RUN.most[b.kind] ?? 12, R = CONFIG.field.boundaryRadius - C.ropeIn - 0.25;
  const out = Math.atan2(S.x, S.z + 1), r = (a, z) => a + (z - a) * rng();            // (the way from the bat, atan2(x, z))
  for (let i = 0; i < 24; i++) {
    // Over your head: from the bat's side of it; on the rope: along it, a little inside; a steepler: not from where he stands
    const side = rng() < 0.5 ? -1 : 1;
    const a = b.over ? out + 180 * DEG + r(-50, 50) * DEG : b.kind === 'rope' ? Math.atan2(S.x, S.z - PITCH.centerZ) + side * r(95, 130) * DEG : b.kind === 'steepler' ? out + side * r(0, 110) * DEG : r(-180, 180) * DEG;
    const x = Math.sin(a), z = Math.cos(a), there = (m) => ({ x: S.x + x * m, z: S.z + z * m });
    // (far: as far as is fair to anybody; foot: as far as you would get)
    const far = planRun(s, there(most), { level, C }), W = s.tArrive - far.tStart, foot = U.speed * (W - lag * slowFor(far, W, far.gap || 1, level, C));
    // (full length for it: so far from where it is down by the grass, a stride further on than your hands would have it)
    const Q = dive && s.kind === 'sky' && s.path ? comesDown(s.path, far.tStart, U.dive.low, _q) : null;
    let leap = RUN.leap;
    if (Q) { const ex = S.x - Q.x, ez = S.z - Q.z, on = x * ex + z * ez, m = foot + U.speed * (Q.t - s.tArrive) + r(...RUN.short); leap = Math.sqrt(Math.max(0, on * on - ex * ex - ez * ez + m * m)) - on; }
    const full = leap < RUN.leap;
    const gap = full ? leap : k * Math.min(most, Math.max(far.gap, foot - U.speed * (s.kind === 'sky' ? of(U.spare, level) : U.hands))), from = there(gap);
    if (groundDistance(from.x, from.z) > R || hypot2(from.x, from.z + 1.2) < RUN.clear || hypot2(from.x, from.z - PITCH.bowlingStumpsZ) < RUN.clear) continue;
    return full ? { ...far, start: from, gap, dive: true } : gap > far.gap ? { ...far, start: from, gap } : planRun(s, from, { level, C });
  }
  return planRun(s, S, { level, C });
}

// ---- what it is worth
export const WORTH = { catch: 10, metre: 1, free: 2, most: 15, hand: 5, dive: 10, rope: 5, over: 5 };      // (metre: each one run, after the first `free`, `most` at the most)
export const TIMES = [[10, 4], [6, 3], [3, 2]];          // this many in a row, and on: x that
export const LIVES = 3, GOLDEN = 5, BACK = 10;           // Three lives; ... every so many balls a golden one (a set: its last); this many in a row, and a life comes back
export const timesFor = (streak) => { for (const [n, x] of TIMES) if (streak >= n) return x; return 1; };
// What there was to a catch: { ran (m), one (hand), dive, rope, over } -> [points before anything is multiplied, the words for it].
export function worth(c) {
  const W = WORTH, m = Math.min(W.most, Math.max(0, Math.round((c.ran || 0) - W.free)) * W.metre), said = [];
  let n = W.catch + m;
  if (m) said.push(`${Math.round(c.ran)} m run`);
  if (c.dive) { n += W.dive; said.push('full length'); }
  if (c.one) { n += W.hand; said.push('one hand'); }
  if (c.rope) { n += W.rope; said.push('on the rope'); }
  if (c.over) { n += W.over; said.push('over the shoulder'); }
  return [n, said];
}

export class CatchScore {
  // n: balls in the set; lives: 0, or how many drops it is over after (and there is no end to the balls)
  constructor({ n = 10, lives = 0 } = {}) {
    this.n = n; this.lives = this.left = lives;
    this.points = 0; this.balls = 0; this.caught = 0; this.streak = 0; this.bestRun = 0;
    this.longest = 0; this.dives = 0; this.hands = 0; this.most = 0;
    this.log = [];
  }
  get over() { return this.lives ? this.left <= 0 : this.balls >= this.n; }
  // The next ball: is it golden (its points double)? And what will the streak make of it?
  get golden() { return this.lives ? (this.balls + 1) % GOLDEN === 0 : this.balls + 1 === this.n; }
  get times() { return timesFor(this.streak + 1); }
  // One ball. c: { ok, kind, ran, one, dive, rope, over, again } -> { points, times, golden, said, up: the streak has just made it more, gained: a life back }
  ball(c) {
    const golden = this.golden, times = this.times, [n, said] = worth(c);
    this.balls++;
    let points = 0, gained = false;
    if (c.ok) {
      points = n * times * (golden ? 2 : 1);
      this.points += points; this.caught++; this.streak++;
      this.bestRun = Math.max(this.bestRun, this.streak); this.longest = Math.max(this.longest, c.ran || 0); this.most = Math.max(this.most, points);
      if (c.dive) this.dives++;
      if (c.one) this.hands++;
      if (this.left < this.lives && this.streak % BACK === 0) { this.left++; gained = true; }
    } else { this.streak = 0; if (this.lives) this.left--; }
    this.log.push({ kind: c.kind, ok: !!c.ok, two: !c.one, juggled: !!c.again, dive: !!c.dive, points, golden });
    return { points, times, golden, said, up: !!c.ok && !this.over && this.times > times, gained };
  }
}
// The stars of a set (against every one of its balls caught, standing up, in both hands); of Three lives (how many you caught).
export const STARS = { set: [0.22, 0.5, 0.85], lives: [8, 15, 25] };
export function perfect(balls) {
  const S = new CatchScore({ n: balls.length });
  for (const b of balls) S.ball({ ok: true, ran: b.spec.gap || 0, rope: b.spec.rope, over: !!b.over });
  return S.points;
}
export function starsFor(score, balls) {
  const v = score.lives ? score.caught : score.points / Math.max(1, perfect(balls)), at = score.lives ? STARS.lives : STARS.set;
  return at.filter((x) => v >= x - 1e-9).length;
}
// ... and how much more it takes for the next one: points, or catches (0: he has them all).
export function nextStar(score, balls) {
  const n = starsFor(score, balls), at = score.lives ? STARS.lives : STARS.set;
  return n >= at.length ? 0 : score.lives ? at[n] - score.caught : Math.max(1, Math.ceil(at[n] * perfect(balls)) - score.points);
}
// Three lives: how far on it is at ball i (0: the first). As far as a set's last ball after thirty or so; and then, slowly, further than that:
// there is no end to the balls, but there is to it.
export const harder = (i) => Math.min(2, 1 - Math.exp(-i / 11) + Math.max(0, i - 20) * 0.02);

// ---- what is kept, in this browser: by drill and level { points, stars, caught }
const KEY = 'crease.catchScore';
export function bests() { try { return JSON.parse(globalThis.localStorage?.getItem(KEY) || '{}') || {}; } catch { return {}; } }
// -> true: a new best (there was one before to beat).
export function keepBest(key, score, stars) {
  const B = bests(), was = B[key];
  B[key] = { points: Math.max(score.points, was ? was.points : 0), stars: Math.max(stars, was ? was.stars : 0), caught: Math.max(score.caught, was ? was.caught : 0) };
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(B)); } catch { /* private mode: not kept */ }
  return !!was && score.points > was.points;
}
