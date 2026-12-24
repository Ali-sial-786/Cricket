// Works out ELBOWS (src/render/strokes.js), which way round each elbow goes through every stroke of the AI striker:
//   node tools/strokes/elbows.mjs [name,...] [--write]
// Run it again whenever a stroke's body or bat rows change, or what arms.js finds hard.
//
// Wherever the hands are, an elbow has often two good places (up in front, or tucked in): the easiest one of each moment
// would have it snap from one to the other in the middle of a swing. So every case in cases.json is played, how hard each way
// round is comes from arms.js for every hundredth of a second, and the way through all of it that is the easiest for that
// stroke's cases together, with the elbow never thrown about, is found by dynamic programming.
import fs from 'node:fs';
import { load, play } from './lib.mjs';
import { ArmGrip, ROLL } from '../../src/render/arms.js';
import { ELBOW_AT, GUARD_WAYS } from '../../src/render/strokes.js';

const RAD = Math.PI / 180, DT = 0.01, FROM = ELBOW_AT[0], TO = ELBOW_AT[ELBOW_AT.length - 1], n = Math.round((TO - FROM) / DT) + 1;
const RING = 30, FINE = [8, 1.5];         // ways tried all round; then so many each side of the best way through, so far apart (deg)
const FREE = 3, THROWN = 0.35, EVEN = 0.03; // an elbow that goes faster than this (m/s) costs so much, and any that moves so much ((m/s)^-2)
const SPIN = 25, SPUN = 0.02;             // and an arm that rolls faster than this about its own length (rad/s), however straight it is
const HOME = 1e3;                         // an elbow that is not where it is on guard before the stroke, and after it
const SOFT = 0.7, MOST = 40;              // the mean of the cases counts so much, the worst of them the rest; as hard as it gets
const HARD = 5, SPIKE = 0.1;              // (a moment harder than this counts for more than its share)
const IN = ['S', 'at', 'X', 'Y', 'Z', 'O', 'l', 'u', 'f', 'K'], SIZES = ['a', 'b', 'palm', 'beta', 'high', 'head'];

const copy = (g) => { const o = {}; for (const k of SIZES) o[k] = g[k]; for (const k of IN) o[k] = [...g[k]]; return o; };
// The arm between two frames of it.
function between(A, B, w) {
  const o = {};
  for (const k of SIZES) o[k] = A[k] + (B[k] - A[k]) * w;
  for (const k of IN) o[k] = A[k].map((v, i) => v + (B[k][i] - v) * w);
  for (const k of ['X', 'Y', 'Z', 'l', 'u', 'f']) { const m = Math.hypot(...o[k]); o[k] = o[k].map((v) => v / m); }
  return o;
}
// How hard each of these ways round (deg) is for arm A, and where it puts the elbow (from its shoulder).
const G = { L: new ArmGrip('L'), R: new ArmGrip('R') };
function look(side, A, ways) {
  const g = G[side], J = [], E = []; g.was = g.hint = null;
  for (const k of SIZES) g[k] = A[k]; for (const k of IN) for (let i = 0; i < 3; i++) g[k][i] = A[k][i];
  for (const way of ways) {
    const p = way * RAD; g.turn = g.hold.at * RAD; g.place(g.turn, 0);
    for (let i = 0; i < 2; i++) { g.hard(p, true); g.place(g.turn, g.slip); }
    J.push(Math.min(MOST, g.hard(p, false))); const c = Math.cos(p) * g.s, s = Math.sin(p) * g.s;
    for (let i = 0; i < 3; i++) E.push((g.D[i] * g.c + g.e1[i] * c + g.e2[i] * s) * g.a);
  }
  return { J, E };
}
// The easiest way through: cases[q][i] = the arm at time i; ways[i]: the ways round tried then. -> [mean cost, the way at each time]
function through(side, cases, ways) {
  const m = cases.length, C = [], B = []; let last = null;
  for (let i = 0; i < n; i++) {
    const N = ways[i].length, c = new Array(N), b = new Array(N), now = cases.map((A) => look(side, A[i], ways[i])); C.push(c); B.push(b);
    for (let k = 0; k < N; k++) {
      let j = 0, worst = 0; for (const F of now) { j += F.J[k]; worst = Math.max(worst, F.J[k]); }
      j = SOFT * j / m + (1 - SOFT) * worst; const w = j - HARD; if (w > 0) j += SPIKE * w * w;
      if (!i) { c[k] = j; continue; }
      let best = Infinity;
      for (let r = 0; r < C[i - 1].length; r++) {
        let v = C[i - 1][r]; if (v >= best) continue;
        const turn = (((ways[i][k] - ways[i - 1][r]) % 360 + 540) % 360 - 180) * RAD, by = turn * ROLL, spin = Math.abs(turn) / DT - SPIN;
        if (spin > 0) v += SPUN * spin * spin;
        for (let q = 0; q < m && v < best; q++) {
          const E = now[q].E, P = last[q].E, s = Math.max(Math.abs(by), Math.hypot(E[3 * k] - P[3 * r], E[3 * k + 1] - P[3 * r + 1], E[3 * k + 2] - P[3 * r + 2])) / DT, w = s - FREE;
          v += (EVEN * s * s + (w > 0 ? THROWN * w * w : 0)) / m;
        }
        if (v < best) { best = v; b[k] = r; }
      }
      c[k] = best + j;
    }
    // (from guard, and back there)
    if (!i || i === n - 1) for (let r = 0; r < N; r++) c[r] += HOME * (1 - Math.cos(ways[i][r] * RAD - GUARD_WAYS[side]));
    last = now;
  }
  const end = C[n - 1]; let k = end.indexOf(Math.min(...end)); const cost = end[k] / n, a = new Array(n);
  for (let i = n - 1; i >= 0; i--) { a[i] = ways[i][k]; k = B[i][k]; }
  for (let i = 1; i < n; i++) a[i] -= 360 * Math.round((a[i] - a[i - 1]) / 360);       // (no turn of the count from 360 back to 0)
  return [cost, a];
}
function wayOf(side, cases) {
  const all = Array.from({ length: RING }, (_, k) => k * 360 / RING), near = (v) => Array.from({ length: 2 * FINE[0] + 1 }, (_, k) => v + (k - FINE[0]) * FINE[1]);
  let [, a] = through(side, cases, Array.from({ length: n }, () => all)), cost;
  for (let k = 0; k < 2; k++) { const e = a; [cost, a] = through(side, cases, a.map((_, i) => near((e[Math.max(0, i - 1)] + 2 * e[i] + e[Math.min(n - 1, i + 1)]) / 4))); }
  const at = (i) => a[Math.min(n - 1, Math.max(0, i))], turn = 360 * Math.round(Math.min(...a) / 360 - 0.2);
  return [cost, ELBOW_AT.map((d) => { const i = Math.round((d - FROM) / DT); return Math.round((at(i - 1) + 2 * at(i) + at(i + 1)) / 4 - turn); })];
}

// { name: { L: [...], R: [...], cost: [L, R], cases } } for these strokes (none given: every one the cases bring out).
export async function elbowWays(names = [], M = null) {
  M ||= await load();
  const all = JSON.parse(fs.readFileSync(new URL('cases.json', import.meta.url))), got = {}, out = {};
  for (const [list, L] of Object.entries(all)) for (const c of L) {
    if (names.length && !names.includes(list)) continue;
    const F = []; let name = null;
    // (by the tables' own time, which runs slower than the clock on his way back to guard: StrokeSolver.phase)
    play(M, c, ({ d, view }) => { const a = view.actor, so = a._so, t = so ? so.phase(d) : d; if (so && d > FROM - 0.03 && t < TO + 0.03) { name = so.name; F.push({ d: t, L: copy(a._arms.L), R: copy(a._arms.R) }); } }, { hz: 200, tEnd: 2.3 });
    if (!name || (names.length && !names.includes(name))) continue;
    const to = (got[name] ||= { L: [], R: [] });
    for (const s of ['L', 'R']) {
      const A = []; let q = 0;
      for (let i = 0; i < n; i++) { const d = FROM + i * DT; while (q < F.length - 2 && F[q + 1].d < d) q++; A.push(between(F[q][s], F[q + 1][s], Math.min(1, Math.max(0, (d - F[q].d) / (F[q + 1].d - F[q].d))))); }
      to[s].push(A);
    }
  }
  for (const [name, F] of Object.entries(got)) { const [cl, l] = wayOf('L', F.L), [cr, r] = wayOf('R', F.R); out[name] = { L: l, R: r, cost: [cl, cr], cases: F.L.length }; }
  return out;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const names = process.argv.slice(2).filter((a) => !a.startsWith('-')).join(',').split(',').filter(Boolean), W = await elbowWays(names);
  for (const [k, w] of Object.entries(W)) console.log(`${k.padEnd(16)} ${w.cases} cases, how hard for the top arm ${w.cost[0].toFixed(2)}, the bottom one ${w.cost[1].toFixed(2)}\n  L ${w.L.join(' ')}\n  R ${w.R.join(' ')}`);
  if (process.argv.includes('--write')) {
    const f = new URL('../../src/render/strokes.js', import.meta.url), { ELBOWS } = await import(f.href), src = fs.readFileSync(f, 'utf8'), all = { ...ELBOWS, ...W };
    const a = src.indexOf('export const ELBOWS = {'), b = src.indexOf('};', a) + 2;
    fs.writeFileSync(f, src.slice(0, a) + 'export const ELBOWS = {\n' + Object.entries(all).map(([k, w]) => `  ${k}: { L: [${w.L.join(', ')}],\n    R: [${w.R.join(', ')}] },\n`).join('') + '};' + src.slice(b));
  }
}
