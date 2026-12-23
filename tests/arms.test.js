// How the arms are worked out from frame to frame (src/render/arms.js; DECISIONS.md, P25): still while the bat is still, smooth while
// it moves, never held where it is far harder than it need be, the same again from a saved state, and for a known stroke the same
// whatever went before. On a batter of numbers (no three.js): his chest to +Z, his left shoulder to +X, m.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ArmGrip } from '../src/render/arms.js';

const RAD = Math.PI / 180, DEG = 180 / Math.PI, BETA = { L: 45 * RAD, R: 55 * RAD };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// The arm `g` asked for the bottom hand at h (from the middle of his shoulders), the handle pointing up along y, the bat's face
// turned `face` (deg) round it from where he meets a ball coming at his left shoulder.
function ask(g, h, y, face) {
  y = unit(y); const z0 = unit([1 - y[0] * y[0], -y[0] * y[1], -y[0] * y[2]]), x0 = cross(y, z0), c = Math.cos(face * RAD), s = Math.sin(face * RAD);
  const z = z0.map((v, i) => v * c + x0[i] * s), x = cross(y, z), L = g.side === 'L';
  g.X = x; g.Y = y; g.Z = z; g.O = [0, 0, 0]; g.l = [1, 0, 0]; g.u = [0, 1, 0]; g.f = [0, 0, 1]; g.S = [L ? 0.18 : -0.18, 0, 0]; g.K = [0.05, 0.27, 0.05];
  g.at = L ? h.map((v, i) => v + y[i] * 0.09) : h; g.palm = 0.075; g.beta = BETA[g.side]; g.high = 0;
}
// One frame of it, on from the last (`fresh`: none before it); most: how far round its elbow may go (m).
function frame(g, fresh = false, most = 0.08) {
  if (fresh) g.was = null; else { for (let i = 0; i < 3; i++) g.last[i] = g.n[i]; g.was = g.last; }
  g.most = most; g.solve();
}
const elbow = (g) => [0, 1, 2].map((i) => (g.D[i] * g.c + g.n[i] * g.s) * g.a);
// (where a batter's hands go: on guard, forward, at his hip, in front of his chest, over his back shoulder; the handle up, forward, back, across)
const HANDS = []; for (const x of [-0.25, -0.05, 0.15, 0.3]) for (const y of [-0.5, -0.3, -0.1, 0.1]) for (const z of [0.18, 0.3, 0.42]) HANDS.push([x, y, z]);
const HANDLES = [[0, 1, 0], [0.35, 1, 0.1], [-0.5, 1, 0.2], [0.2, -1, 0.3], [-1, 0.2, 0.3], [0.2, 0.3, 1]], FACES = [0, 60, -60];
function* poses() { for (const h of HANDS) for (const y of HANDLES) for (const f of FACES) yield [h, y, f]; }
const rnd = (a) => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

test('a bat held still: the arms are still', () => {
  let n = 0, worst = [0, ''], sum = 0;
  for (const side of 'LR') for (const p of poses()) {
    const g = new ArmGrip(side); ask(g, ...p); frame(g, true); for (let k = 0; k < 40; k++) frame(g);
    let e = elbow(g), t = g.turn;
    for (let k = 0; k < 16; k++) { frame(g); const d = dist(e, elbow(g)) * 1000 + Math.abs(g.turn - t) * DEG; sum += d; n++; if (d > worst[0]) worst = [d, `${side} hands ${p[0]} handle ${p[1]} face ${p[2]}`]; e = elbow(g); t = g.turn; }
  }
  assert.ok(worst[0] < 1 && sum / n < 0.01, `an elbow or a hand trembles by ${worst[0].toFixed(2)} mm + deg a frame (${worst[1]}), ${(sum / n).toFixed(4)} on average`);
});

// A bat on the move: from one place to another and on, smoothly, `n` frames each.
function* moves(seed, count, n) {
  const r = rnd(seed), pick = (L) => L[Math.floor(r() * L.length)], next = () => [pick(HANDS), unit(pick(HANDLES)), pick(FACES)]; let a = next();
  for (let k = 0; k < count; k++) {
    const b = next(), q = a[1].reduce((s, v, i) => s + v * b[1][i], 0); if (q < -0.5) { k--; continue; }      // (not turned upside down on the way)
    for (let i = 0; i < n; i++) { const u = i / n, w = u * u * (3 - 2 * u), m = (x, y) => x + (y - x) * w; yield [a[0].map((v, j) => m(v, b[0][j])), a[1].map((v, j) => m(v, b[1][j])), m(a[2], b[2])]; }
    a = b;
  }
}

test('a bat on the move: the elbow goes no further round than it may, and is not held where it is far harder than it need be', () => {
  for (const side of 'LR') {
    // (ref: the easiest way of all to hold the bat there, never mind how he held it a frame ago)
    const g = new ArmGrip(side), ref = new ArmGrip(side); let first = true, n = 0, stuck = 0, sum = 0, far = 0;
    for (const p of moves(side === 'L' ? 5 : 6, 60, 60)) {
      const was = [...g.n]; ask(g, ...p); frame(g, first); if (!first) { const a = Math.acos(Math.min(1, was[0] * g.n[0] + was[1] * g.n[1] + was[2] * g.n[2])); far = Math.max(far, 2 * Math.sin(a / 2) * g.a * g.s); }
      ask(ref, ...p); frame(ref, true); const more = g.cost - ref.cost; sum += Math.max(0, more); n++; if (more > 6) stuck++; first = false;
    }
    assert.ok(far < 0.085, `${side}: the elbow goes ${(far * 100).toFixed(1)} cm round in a frame (8 allowed)`);
    assert.ok(sum / n < 4.2 && stuck / n < 0.13, `${side}: ${(sum / n).toFixed(2)} harder than need be on average, much harder in ${(stuck / n * 100).toFixed(1)}% of the frames`);
  }
});

test('what one frame leaves to the next can be saved and taken up again: the same to the last bit', () => {
  for (const side of 'LR') {
    const P = [...moves(9, 12, 40)], g = new ArmGrip(side), from = 137, out = []; let K = null;
    P.forEach((p, i) => { ask(g, ...p); frame(g, i === 0); if (i === from) K = g.save(); if (i > from) out.push([g.turn, g.slip, g.way, g.cost, ...g.n]); });
    for (const h of [new ArmGrip(side), g]) {
      h.load(K); P.slice(from + 1).forEach((p, i) => { ask(h, ...p); frame(h); assert.deepEqual([h.turn, h.slip, h.way, h.cost, ...h.n], out[i], `${side}: frame ${i} after it was taken up again`); });
    }
    // (nothing saved: as if it had never been asked before)
    g.load(null); const f = new ArmGrip(side); for (const h of [g, f]) { ask(h, ...P[0]); frame(h, true); }
    assert.deepEqual([g.turn, g.slip, g.way, ...g.n], [f.turn, f.slip, f.way, ...f.n]);
  }
});

test('a stroke whose elbows are known: the same whatever the arm did before', () => {
  const g = new ArmGrip('L'), P = [...moves(3, 8, 20)], r = rnd(4);
  for (const p of P) {
    const f = new ArmGrip('L'), hint = r() * 6.28;
    for (const h of [g, f]) { ask(h, ...p); h.hint = hint; h.loose = false; frame(h, true); }
    assert.deepEqual([g.turn, g.slip, g.way, g.cost, ...g.n], [f.turn, f.slip, f.way, f.cost, ...f.n]);
    g.hint = null; ask(g, ...P[Math.floor(r() * P.length)]); frame(g, r() < 0.3);      // (something else in between)
  }
});
