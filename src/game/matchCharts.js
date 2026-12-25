// What the charts of a game are drawn from (ui/chartsPage.js): an innings, read from the log of its balls (scoring.js), as
// runs over time, runs an over, where the runs came, where the balls pitched and how you timed them. And what a ball needs
// on its line in the log for that, noted as it is bowled. Kept with the game (matchSave.js): plain numbers, rounded.
// Pure JS (no three.js); tested in tests/matchCharts.test.js.
import { battingPoppingZ } from '../physics/pitch.js';
import { TIMING, FIX } from './timing.js';

const round = (x, n) => Math.round(x * n) / n || 0;      // (never -0)

// ---------------------------------------------------------------- noted as it is bowled
// ball: its line in the log. at: [across, length]: where it pitched (m; + to the off side, and up the pitch from the batter's
// stumps); one that did not (a full toss) has where it was across at his crease, and FULL. kmh: how fast.
// bounce: where it first pitched ({ x, z }) or null; path: where it was, frame by frame, until it was hit.
export const FULL = -1;
export function noteBall(ball, bounce, path, kmh) {
  const pitched = bounce && bounce.z < 0;
  if (pitched) ball.at = [round(bounce.x, 100), round(-bounce.z, 100)];
  else {
    const n = path ? path.length : 0;
    let i = 0; while (i < n - 1 && path[i].z < battingPoppingZ) i++;
    if (n) ball.at = [round(path[i].x, 100), FULL];
  }
  if (kmh > 0) ball.kmh = Math.round(kmh);
}
// How you played it (timing.js): when 'early' | 'time' | 'late' | 'push' (no swing) | 'line' (missed, but not for its timing), and
// by how much (s, + late); met: spot, and where on the bat [across (of half its width), along (m from its middle, up the blade)].
export function noteShot(ball, read) {
  if (!read) return;
  ball.when = read.when;
  if (timed(read.when)) ball.late = round(read.late, 1000);
  if (read.hit) { ball.spot = read.spot; ball.bat = [round(read.across, 100), round(read.along, 100)]; }
}
const timed = (w) => w === 'early' || w === 'time' || w === 'late';
const extra = (o) => !!(o.wide || o.noBall);

// ---------------------------------------------------------------- over time
// The score as it went: [{ b (balls bowled), r (runs), w (wickets), out (of them, off this ball) }], from 0. What a wide or
// a no-ball brought is with the ball that was bowled again for it.
export function progress(log) {
  const P = [{ b: 0, r: 0, w: 0, out: 0 }];
  let r = 0, w = 0, out = 0, open = false;
  for (const o of log) {
    r += o.total || 0; if (o.wicket) { w++; out++; }
    if (extra(o)) { open = true; continue; }
    P.push({ b: P.length, r, w, out }); out = 0; open = false;
  }
  if (open) P.push({ b: P.length, r, w, out });          // (it ended, or stands, on one of those)
  return P;
}
// The same in lots of `per` balls (6: overs): [{ runs, out, syms (its balls as the score strip has them) }].
export function lots(log, per = 6) {
  const L = []; let b = 0;
  for (const o of log) {
    const i = Math.floor(b / per);
    while (L.length <= i) L.push({ runs: 0, out: 0, syms: [] });
    const e = L[i]; e.runs += o.total || 0; if (o.wicket) e.out++; e.syms.push(o.sym);
    if (!extra(o)) b++;
  }
  return L;
}
// Steps for an axis from 0 to at least `max`, not more than n of them: { step, top }.
export function ticks(max, n = 4) {
  for (let k = 1; ; k *= 10) for (const m of [1, 2, 5]) { const step = m * k; if (max <= step * n) return { step, top: step * Math.max(1, Math.ceil(max / step)) }; }
}

// ---------------------------------------------------------------- where the runs came
// The ground in eight, each a piece of 45 degrees round its middle: from straight back past the bowler round the off side.
export const PARTS = ['straight', 'cover', 'point', 'third man', 'behind', 'fine leg', 'square leg', 'midwicket'];
export const partOf = (a) => ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
// shots: scoring.js wagonShots(). Runs and shots in each part; best: where most came from (-1: nowhere yet).
export function areas(shots) {
  const A = PARTS.map(() => ({ runs: 0, shots: 0, boundaries: 0 }));
  for (const s of shots) { const p = A[partOf(s.a)]; p.runs += s.runs; p.shots++; if (s.boundary) p.boundaries++; }
  let best = -1; A.forEach((p, i) => { if (p.runs > (best < 0 ? 0 : A[best].runs)) best = i; });
  return { parts: A, best, total: A.reduce((n, p) => n + p.runs, 0) };
}

// ---------------------------------------------------------------- where they pitched
// The lengths (physics/pitch.js lengthName), nearest the batter first: up to `to` metres from his stumps.
export const LENGTHS = [{ name: 'Full toss', to: 0 }, { name: 'Yorker', to: 2 }, { name: 'Full', to: 4.5 }, { name: 'Good length', to: 8 }, { name: 'Short of a length', to: 10.5 }, { name: 'Short', to: Infinity }];
export const lengthOf = (m) => LENGTHS.findIndex((l, i) => (i === 0 ? m < 0 : m < l.to));
// What came of a ball: 'wicket' | 'six' | 'four' | 'runs' | 'dot' | 'extra' (a wide, a no-ball that nothing was made of).
export const cameOf = (o) => (o.wicket ? 'wicket' : o.boundary === 6 ? 'six' : o.boundary === 4 ? 'four' : o.runs > 0 ? 'runs' : extra(o) ? 'extra' : 'dot');
// balls: [{ x, m (metres from the stumps, FULL), of, kmh }]; by: for each length { balls, runs, outs }.
export function pitched(log) {
  const balls = [], by = LENGTHS.map(() => ({ balls: 0, runs: 0, outs: 0 }));
  for (const o of log) {
    if (!o.at) continue;
    const e = by[lengthOf(o.at[1])]; e.balls++; e.runs += o.total || 0; if (o.wicket && o.wicket !== 'run out') e.outs++;
    balls.push({ x: o.at[0], m: o.at[1], of: cameOf(o), kmh: o.kmh || 0 });
  }
  return { balls, by, fastest: balls.reduce((v, b) => Math.max(v, b.kmh), 0) };
}

// ---------------------------------------------------------------- how you timed them
// Columns STEP s wide round 0, the outermost with all that was further out; each { hit, missed }, and of those on time { onHit, onMissed }
// (how much is "on time" goes by the swing: a slow one has longer: timing.js). on: of n that were timed, how many on time; early, late; pushes; met: how many the bat met, middled: how many of those out of its middle; dots: where on it.
export const STEP = 0.02, HALF = Math.round(TIMING.scale / 0.02);
export function timing(log) {
  const T = { n: 0, on: 0, early: 0, late: 0, pushes: 0, met: 0, middled: 0, cols: Array.from({ length: 2 * HALF + 1 }, () => ({ hit: 0, missed: 0, onHit: 0, onMissed: 0 })), dots: [], fault: '' };
  const F = { late: 0, early: 0, high: 0, low: 0, inside: 0, outside: 0 };      // (timing.js FIX)
  for (const o of log) {
    if (!o.when) continue;
    if (o.when === 'push') T.pushes++;
    if (timed(o.when)) {
      T.n++; T[o.when === 'time' ? 'on' : o.when]++;
      const q = T.cols[HALF + Math.max(-HALF, Math.min(HALF, Math.round((o.late || 0) / STEP)))];
      q[o.spot ? 'hit' : 'missed']++; if (o.when === 'time') q[o.spot ? 'onHit' : 'onMissed']++;
    }
    if (!o.spot) continue;
    const [x, y] = o.bat || [0, 0];
    T.met++; T.dots.push({ x, y, spot: o.spot });
    if (o.spot === 'middle') T.middled++; else F[o.spot === 'edge' ? (x > 0 ? 'outside' : 'inside') : o.spot]++;      // (its inside edge: he was outside the line of it)
  }
  // (the thing to work on: what happened most, if it is a good part of them)
  F.late = T.late; F.early = T.early;
  for (const k in F) if (F[k] >= 2 && F[k] > 0.25 * Math.max(T.n, T.met) && F[k] > (F[T.fault] || 0)) T.fault = k;
  return T;
}
// One line on it: what you did most, and what to do about it.
export function adviceOf(T) {
  const said = { late: `Late on ${T.late} of ${T.n}`, early: `Early on ${T.early} of ${T.n}`, high: 'Often high on the bat', low: 'Often low on the bat', inside: 'Often off the outside edge', outside: 'Often off the inside edge' }[T.fault];
  if (said) return `${said}: ${FIX[T.fault].replace(/^./, (c) => c.toLowerCase())}`;
  if (T.n + T.met < 6) return '';
  return T.on >= 0.6 * T.n && T.middled >= 0.5 * T.met ? 'That is batting: on time, and out of the middle' : 'No one thing went wrong: a bit of each';
}
