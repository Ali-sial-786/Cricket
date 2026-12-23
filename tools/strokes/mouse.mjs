// Works out how the mouse's bat goes before and after the part of its swing that meets the ball (ARC and SWEPT in
// src/xr/input.js), so that the batter made up for it can hold it as a batter does:
//   node tools/strokes/mouse.mjs lift|thru|sweep:lift|sweep:thru|reverse:lift|reverse:thru [rounds] [seed] [--write]
// Without rounds it only says how good the table is now; --aim starts from the table that looks right. Run it again when the
// figure's body in those strokes changes, or what arms.js finds hard; TRACKS=... plays other strokes (own.mjs MOUSE), MS=... stops
// after so many ms, SAVE=<file> keeps the table.
//
// The strokes are played through the whole figure, and what counts is: how hard its arms find it (arms.js); the bat clear of
// head, trunk and legs; no lurches of hands and elbows; and how it looks (LOOK): the hands from the middle of the shoulders, which
// way the toe points and the face looks, by how far the bat has swung (rad from hanging straight down).
import fs from 'node:fs';
import { load } from './lib.mjs';
import { ownPlayer, ownTrack } from './arms.mjs';
import { ARC, SWEPT } from '../../src/xr/input.js';
import { curve, Quat, Vec3 } from '../../src/physics/math.js';

// [rad, hands off, up, to the bowler (cm), toe off, up, to the bowler, face (same)]. A drive: the computer's batter lofting one.
// The sweeps: photographs (DECISIONS.md, ST17), hands up in front of the face and the bat over his head; after the ball round to
// his front side and upright. The other way round: over the front shoulder, and after the ball over the back one.
const LOOK = {
  lift: [[0.7, 18, -30, 22, 8, -80, -58, 10, -56, 80], [1.1, 22, -32, 10, 12, -45, -88, 42, -78, 45], [1.55, 27, -30, -10, 10, 15, -98, 72, -67, -8], [2.05, 24, -20, -27, 20, 73, -65, 95, -27, 0]],
  thru: [[0.7, 14, -28, 42, 45, -75, 45, 10, 60, 72], [1.05, 26, -20, 45, 80, -30, 52, -25, 65, 70], [1.4, 29, -6, 47, 69, 42, 60, -73, 40, 60], [1.75, 19, 8, 47, 6, 94, 34, -86, -13, 50], [2.05, -4, 14, 33, -55, 73, -40, -72, -15, 67]],
  'sweep:lift': [[0.45, 20, -16, 26, 94, -5, -33, 33, -10, 94], [1, 32, -12, 20, 68, 25, -68, 65, 20, 73], [1.55, 32, -3, 15, 35, 72, -60, 45, 45, 77], [2.1, 30, 1, 14, 15, 88, -45, 40, 35, 85]],
  'sweep:thru': [[0.7, -6, -17, 46, 5, -28, 96, -98, 20, 10], [1.05, -13, -14, 42, -45, 12, 88, -80, -45, -35], [1.4, -20, -10, 37, -82, 42, 38, -50, -85, -10], [1.75, -20, -5, 33, -65, 75, -5, -74, -62, 25], [2.15, -15, -3, 32, -15, 97, -5, -88, -12, 46]],
  'reverse:lift': [[0.45, 16, -14, 40, -75, -5, 66, 66, 5, 75], [1, -2, -8, 40, -88, 30, 35, 35, 5, 93], [1.55, -8, -2, 36, -62, 76, -5, 0, 12, 99], [2.1, -8, 3, 33, -30, 86, -40, -35, 30, 88]],
  'reverse:thru': [[0.7, 40, -18, 34, 62, -28, 72, 78, 10, -62], [1.05, 42, -16, 32, 92, 5, 38, 33, -65, -69], [1.4, 44, -14, 26, 88, 42, 5, 38, -88, 25], [1.75, 44, -6, 18, 62, 74, -25, 62, -45, 62], [2.15, 42, 0, 14, 28, 85, -45, 62, 20, 76]],
};
const PARTS = {
  lift: [() => ARC, 'lift', 'straight,off,leg,slow,straight_short,leg_short,off_short', [-0.5, 0.03]], thru: [() => ARC, 'thru', 'straight,off,leg,slow,straight_short,leg_short,off_short', [-0.05, 1.2]],
  'sweep:lift': [() => SWEPT.lift, 0, 'leg_sweep,straight_sweep', [-0.5, 0.03]], 'sweep:thru': [() => SWEPT.thru, 0, 'leg_sweep,straight_sweep', [-0.05, 1.3]],
  'reverse:lift': [() => SWEPT.lift, 1, 'reverse_sweep', [-0.5, 0.03]], 'reverse:thru': [() => SWEPT.thru, 1, 'reverse_sweep', [-0.05, 1.3]],
};
const HARD = 60, STRETCH = 4000;          // an arm's cost counts up to this; and an arm that cannot reach the handle, per (part of its length)^2
const HEAD = [0.24, 900], TRUNK = [0.22, 600], LEG = [0.13, 600];        // the middle of the bat nearer than this (m), per m
const QUICK = 6, LURCH = [3, 1.5];        // m/s: hands (from the shoulders) and elbows faster than this, per m/s
const STILL = [1.2, 2.5];                 // and his head, pulled along by his hands
const WANT = { hands: 60, up: 0.5, toe: 7, face: 5, ease: [0.7, 1.3], turn: 3 };  // (LOOK: per m^2, how much less up and down, per 1 - cos; coming in between these, rad. turn: per rad^2, the bat turned from the pendulum's before that)
const STEP = [0.05, 0.05, 0.05, 0.2, 0.25, 0.2, 0.2], BEND = [30, 30, 30, 1.5, 1.5, 2, 2];       // first tries; what a kink at a knot costs, per (change of slope)^2

const args = process.argv.slice(2).filter((a) => !a.startsWith('--')), part = args[0], M = await load(), own = await ownPlayer(M), v3 = () => new M.THREE.Vector3();
if (!PARTS[part]) { console.log('which? ' + Object.keys(PARTS).join(' ')); process.exit(1); }
const [table, key, strokes, SPAN] = PARTS[part], names = (process.env.TRACKS || strokes).split(','), rows = table()[key];
if (process.env.FROM) JSON.parse(fs.readFileSync(process.env.FROM)).forEach((r, i) => { rows[i] = r; });

const K = LOOK[part].map((r) => [...r, ...new Array(10 - r.length).fill(0)]), lk = new Array(10), sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const gap = (p, a, b) => { let t = 0, l = 0; for (const k of ['x', 'y', 'z']) { t += (p[k] - a[k]) * (b[k] - a[k]); l += (b[k] - a[k]) ** 2; } t = Math.min(1, Math.max(0, t / l)); return Math.hypot(p.x - a.x - (b.x - a.x) * t, p.y - a.y - (b.y - a.y) * t, p.z - a.z - (b.z - a.z) * t); };
const J = Object.fromEntries(['head', 'neck', 'hips', 'kneeL', 'kneeR', 'ankleL', 'ankleR'].map((n) => [n, v3()])), Y = v3(), F = v3(), p = v3(), m = v3(), P = v3();
const near = ([r, k], d) => (d < r ? k * (r - d) : 0);

// How far one stroke is from all that; tell: each frame's own.
function play(name, tell) {
  const [all, tc, eye] = ownTrack('mouse:' + name), t0 = all[0].t, trk = all.filter((e) => e.t - t0 - tc > -0.62 && e.t - t0 - tc < SPAN[1] + 0.02), lead = trk[0].t - t0;
  let sum = 0, n = 0, was = null;
  own(trk, tc - lead, ({ d, i, h, bat, body }) => {
    if (d < SPAN[0] || d > SPAN[1]) return;
    const A = body.actor._arms, L = A.L, R = A.R, x = trk[i].swung; let j = 0;
    for (const g of [L, R]) { const o = Math.max(0, g.reach - 0.99); j += Math.min(HARD, Math.max(0, g.cost)) + STRETCH * o * o; }
    for (const k in J) h.worldPos(k, J[k]);
    J.head.y += 0.09; Y.set(0, 1, 0).applyQuaternion(bat.quaternion); F.set(0, 0, 1).applyQuaternion(bat.quaternion); p.copy(bat.position);
    let hit = 0;
    for (let q = 0; q < 5; q++) { P.copy(p).addScaledVector(Y, -0.05 - 0.18 * q); hit += near(HEAD, P.distanceTo(J.head)) + near(TRUNK, gap(P, J.neck, J.hips)); for (const s of 'LR') hit += near(LEG, Math.min(gap(P, J.hips, J['knee' + s]), gap(P, J['knee' + s], J['ankle' + s]))); }
    m.set(p.x - (L.S[0] + R.S[0]) / 2, p.y - (L.S[1] + R.S[1]) / 2, p.z - (L.S[2] + R.S[2]) / 2);
    let look = 0; const w = sstep(...WANT.ease, Math.abs(x)) * sstep(0.5, 1, trk[i].swept) * (key === 'lift' || SPAN[0] < -0.2 ? x < 0 : x > 0);
    if (w > 0) {
      curve(K, Math.abs(x), lk); const l = (i) => Math.hypot(lk[i], lk[i + 1], lk[i + 2]), dx = m.x - lk[1] / 100, dy = m.y - lk[2] / 100, dz = -m.z - lk[3] / 100;
      look = WANT.hands * (dx * dx + WANT.up * dy * dy + dz * dz) + WANT.toe * (1 + (Y.x * lk[4] + Y.y * lk[5] - Y.z * lk[6]) / l(4)) + (l(7) ? WANT.face * (1 - (F.x * lk[7] + F.y * lk[8] - F.z * lk[9]) / l(7)) : 0);
    }
    const now = { m: m.clone(), e: [L, R].map((g) => g.S.map((s, k) => s + (g.D[k] * g.c + g.n[k] * g.s) * g.a - p.getComponent(k) + m.getComponent(k))) }; let lurch = 0;
    now.head = J.head.clone(); if (was) { lurch += STILL[1] * Math.max(0, now.head.distanceTo(was.head) * 72 - STILL[0]); lurch += LURCH[0] * Math.max(0, now.m.distanceTo(was.m) * 72 - QUICK); for (let s = 0; s < 2; s++) lurch += LURCH[1] * Math.max(0, Math.hypot(...now.e[s].map((v, k) => v - was.e[s][k])) * 72 - QUICK); }
    was = now; const all = j + hit + w * look + lurch; sum += all; n++;
    if (tell) tell({ d, x, m, Y, F, L, R, hit, look: w * look, lurch, all, chest: 90 - Math.atan2(L.f[0], -L.f[2]) * 57.3 });
  }, eye);
  return sum / n;
}
function score() {
  let s = 0; for (const n of names) s += play(n) / names.length;
  for (let i = 1; i < rows.length - 1; i++) for (let c = 1; c < 8; c++) { const b = (rows[i + 1][c] - rows[i][c]) / (rows[i + 1][0] - rows[i][0]) - (rows[i][c] - rows[i - 1][c]) / (rows[i][0] - rows[i - 1][0]); s += 0.05 * BEND[c - 1] * b * b; }
  for (const r of rows) if (r[0] < WANT.ease[1]) for (let c = 4; c < 8; c++) s += WANT.turn * r[c] * r[c] * (1 - sstep(...WANT.ease, r[0])) / 4;
  return s;
}

// Which way the bat is with it swung x (rad), as batPose has it: how far the toe and the face are from what they should be.
const AX = [new Vec3(1, 0, 0), new Vec3(0, 1, 0), new Vec3(0, 0, 1)], q = new Quat(), qa = new Quat(), V = new Vec3();
function off(x, a, beta) {
  const S = table() === ARC ? 0 : key ? -1 : 1;
  q.set(0, 1, 0, 0).multiply(qa.setFromAxisAngle(AX[1], -a[1])).premultiply(qa.setFromAxisAngle(AX[0], x + a[0])).premultiply(qa.setFromAxisAngle(AX[2], S * SWEPT.roll + a[3])).premultiply(qa.setFromAxisAngle(AX[1], (S ? S * SWEPT.yaw[key] : 0) + a[2] - beta));
  curve(K, Math.abs(x), lk); let s = 0;
  for (const [i, k, v] of [[4, -1, AX[1]], [7, 1, AX[2]]]) { const l = Math.hypot(lk[i], lk[i + 1], lk[i + 2]); V.copy(v).applyQuat(q); s += (V.x * k - lk[i] / l) ** 2 + (V.y * k - lk[i + 1] / l) ** 2 + (V.z * k + lk[i + 2] / l) ** 2; }
  return s;
}
function aim(beta) {
  const sign = part.endsWith('lift') ? -1 : 1, rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; let a = [0, 0, 0, 0];
  for (let i = 1; i < rows.length; i++) { let b = off(sign * rows[i][0], a, beta), st = 0.6; for (let n = 0; n < 6000; n++) { const w = a.map((v) => v + (rnd() * 2 - 1) * st), j = off(sign * rows[i][0], w, beta); if (j < b) { b = j; a = w; } else st = Math.max(0.01, st * 0.999); } rows[i].splice(4, 4, ...a); }
  // (the hands: where the shoulders are says where they go)
  for (let n = 0; n < 3; n++) { const at = rows.map(() => [9, 0, 0, 0]); for (const s of names) play(s, ({ d, x, m }) => { rows.forEach((r, i) => { const w = Math.abs(sign * x - r[0]); if (w < at[i][0] && d > -0.18 && d < 0.6) at[i] = [w, m.x, m.y, m.z]; }); });
    rows.forEach((r, i) => { if (!i) return; curve(K, r[0], lk); r[1] += lk[1] / 100 - at[i][1]; r[2] += lk[2] / 100 - at[i][2]; r[3] += -lk[3] / 100 - at[i][3]; }); }
}
let seed = +(args[2] || 1); if (process.argv.includes('--aim')) aim(part.startsWith('reverse') ? 0.54 : part.startsWith('sweep') ? -0.2 : 0);
const rounds = +(args[1] || 0), t0 = Date.now(); let best = score(); console.log(part, 'now', best.toFixed(2), 'in', Date.now() - t0, 'ms');
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, step = rows.map(() => STEP.slice()), MS = +(process.env.MS || 6e5);
for (let r = 0; r < rounds && Date.now() - t0 < MS; r++) {
  const before = best;
  for (let i = 1; i < rows.length; i++) for (let c = 1; c < 8; c++) {
    if (Date.now() - t0 > MS) break;
    for (const s of rnd() < 0.5 ? [1, -1] : [-1, 1]) { const v = rows[i][c]; rows[i][c] = v + s * step[i][c - 1]; const j = score(); if (j < best - 1e-6) { best = j; step[i][c - 1] *= 1.3; break; } rows[i][c] = v; step[i][c - 1] *= 0.8; }
  }
  for (let k = 0; k < 12 && Date.now() - t0 < MS; k++) { const i = 1 + Math.floor(rnd() * (rows.length - 1)), v = rows[i].slice(); for (let c = 1; c < 8; c++) rows[i][c] += (rnd() - 0.5) * STEP[c - 1] * (r % 2 ? 1 : 0.3); const j = score(); if (j < best) best = j; else rows[i] = v; }
  if (r % 5 === 4) console.log(r + 1, best.toFixed(3)); if (before - best < 1e-3 && r > 6) break;
}
const short = (v) => (Math.abs(v) < 0.005 ? '0' : String(+v.toFixed(2)));
if (process.env.SAVE) fs.writeFileSync(process.env.SAVE, JSON.stringify(rows));
const text = '[' + rows.map((r) => '[' + r.map(short).join(', ') + ']').join(', ') + ']'; if (rounds) console.log(best.toFixed(3), text);
if (process.argv.includes('--tell')) for (const n of names) {
  const r = (v) => String(Math.round(v * 100)).padStart(4), D = (v) => String(Math.round(v)).padStart(5); let last = -9; console.log('\n' + n);
  play(n, (f) => { if (f.d > 0.3 && f.d - last < 0.09) return; last = f.d;
    const S = (g) => `el${r(g.D[0] * g.c * g.a + g.n[0] * g.s * g.a)}${r(g.D[1] * g.c * g.a + g.n[1] * g.s * g.a)}${r(-(g.D[2] * g.c * g.a + g.n[2] * g.s * g.a))} ext${D(g.ext)} rad${D(g.rad)} tw${D(g.tw)} rot${D(g.rot)} r${g.reach.toFixed(2)} J${g.cost.toFixed(1).padStart(5)}`;
    console.log(`${f.d.toFixed(2).padStart(5)} x${f.x.toFixed(2).padStart(6)} h${r(f.m.x)}${r(f.m.y)}${r(-f.m.z)} toe${r(-f.Y.x)}${r(-f.Y.y)}${r(f.Y.z)} f${r(f.F.x)}${r(f.F.y)}${r(-f.F.z)} ch${D(f.chest)} | L ${S(f.L)} | R ${S(f.R)} | hit${f.hit.toFixed(1).padStart(5)} look${f.look.toFixed(1).padStart(5)} lurch${f.lurch.toFixed(1).padStart(5)}`); });
}
if (process.argv.includes('--write')) {
  const file = new URL('../../src/xr/input.js', import.meta.url), src = fs.readFileSync(file, 'utf8'), was = JSON.stringify(rows.map((r) => r[0]));
  const at = src.indexOf(table() === ARC ? 'export const ARC' : 'export const SWEPT'), k = src.indexOf('  ' + (table() === ARC ? key : part.split(':')[1]) + ': [', at);
  // (the table: from its first [[ to the ]] that closes it; the second one of a pair is the next)
  let a = src.indexOf('[[', k), b = src.indexOf(']]', a) + 2; if (table() !== ARC) { a = src.indexOf('[[[', k) + 1; b = src.indexOf(']]', a) + 2; if (key === 1) { a = src.indexOf('[[', b); b = src.indexOf(']]', a) + 2; } }
  const old = JSON.stringify(JSON.parse(src.slice(a, b)).map((r) => r[0])); if (old !== was) throw new Error('not where it was: ' + src.slice(a, b));
  fs.writeFileSync(file, src.slice(0, a) + text + src.slice(b)); console.log('written');
}
