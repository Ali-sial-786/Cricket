// A scripted bowler: what a headset and its two controllers report while a right-hander stands at the mark with the ball,
// runs in and bowls overarm, and where their shoulders, elbows and wrists really are meanwhile. Used by the unit tests
// (tests/bowlingHand.test.js) and the headless harness. Pure JS (no three.js).
//
// World frame: the bowler faces +Z (down the pitch to the batter), +Y up, +X to their left.
import { RunUp } from '../src/game/runup.js';
import { CONFIG } from '../src/config.js';

const BETA = 62 * Math.PI / 180;                 // a rod's angle across a palm (gear.js GRIP_BETA)
export const UPPER = 0.30, FORE = 0.265;         // m: shoulder to elbow, elbow to wrist
const FIST = [0.075, 0.025];                     // m: the middle of a closed fist from the wrist, along the hand and out of the palm

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a) => mul(a, 1 / (Math.hypot(...a) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const obj = (a) => ({ x: a[0], y: a[1], z: a[2] });
function quatOf(x, y, z) {
  const m = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]], tr = m[0] + m[4] + m[8];
  let q;
  if (tr > 0) { const s = 0.5 / Math.sqrt(tr + 1); q = [(m[7] - m[5]) * s, (m[2] - m[6]) * s, (m[3] - m[1]) * s, 0.25 / s]; }
  else if (m[0] > m[4] && m[0] > m[8]) { const s = 2 * Math.sqrt(1 + m[0] - m[4] - m[8]); q = [0.25 * s, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s]; }
  else if (m[4] > m[8]) { const s = 2 * Math.sqrt(1 + m[4] - m[0] - m[8]); q = [(m[1] + m[3]) / s, 0.25 * s, (m[5] + m[7]) / s, (m[2] - m[6]) / s]; }
  else { const s = 2 * Math.sqrt(1 + m[8] - m[0] - m[4]); q = [(m[2] + m[6]) / s, (m[5] + m[7]) / s, 0.25 * s, (m[3] - m[1]) / s]; }
  return { x: q[0], y: q[1], z: q[2], w: q[3] };
}
// The controller in a hand whose fingers point along a and whose palm faces n (WebXR's grip space: a fist round a rod whose
// thumb end is -Z, the arm to +Y, the back of the right hand +X, of the left -X).
export function gripOf(side, wrist, a, n) {
  const thumb = side === 'R' ? cross(a, n) : cross(n, a), s = Math.sin(BETA), c = Math.cos(BETA);
  const z = mul(add(mul(a, c), thumb, s), -1), y = add(mul(a, -s), thumb, c), x = side === 'R' ? mul(n, -1) : n;
  return { p: obj(add(add(wrist, a, FIST[0]), n, FIST[1])), q: quatOf(x, y, z) };
}

// The action by the clock (s; 0: the ball leaves). u: the upper arm, f: the forearm, n: the palm (directions, squared up
// below); cock: the wrist bent back (rad, - forward). (The arm goes down and back past the hip, over the top nearly
// straight, and across the body to the left hip; the palm faces the way the hand travels.)
const RIGHT = [
  { t: -3.2, u: [-0.18, -0.96, 0.12], f: [0.42, 0.22, 0.88], n: [0.9, 0.05, -0.42], cock: 0.15 },     // at the mark, the ball in front of the chest
  { t: -2.6, u: [-0.2, -0.95, 0.05], f: [0.35, 0.05, 0.93], n: [0.93, 0.05, -0.35], cock: 0.2 },
  { t: -1.6, u: [-0.25, -0.95, -0.1], f: [0.3, 0.1, 0.95], n: [0.95, 0.0, -0.3], cock: 0.2 },         // running in
  { t: -1.0, u: [-0.25, -0.93, 0.1], f: [0.3, 0.15, 0.94], n: [0.95, 0.0, -0.3], cock: 0.2 },
  { t: -0.46, u: [-0.35, -0.62, 0.7], f: [0.38, 0.9, 0.2], n: [0.75, -0.3, -0.55], cock: 0.3 },       // the gather: up by the chin
  { t: -0.32, u: [-0.3, -0.92, 0.2], f: [-0.1, -0.7, 0.7], n: [0.8, -0.3, -0.3], cock: 0.25 },        // ... and down
  { t: -0.24, u: [-0.3, -0.9, -0.3], f: [-0.25, -0.96, 0.05], n: [0.4, -0.1, -0.9], cock: 0.25 },
  { t: -0.17, u: [-0.35, -0.55, -0.76], f: [-0.33, -0.62, -0.71], n: [0.1, 0.72, -0.68], cock: 0.3 }, // back past the hip
  { t: -0.11, u: [-0.35, 0.1, -0.93], f: [-0.35, 0.22, -0.91], n: [0, 0.97, 0.2], cock: 0.4 },
  { t: -0.055, u: [-0.32, 0.72, -0.62], f: [-0.28, 0.82, -0.5], n: [0, 0.5, 0.85], cock: 0.45 },
  { t: 0, u: [-0.24, 0.95, 0.12], f: [-0.2, 0.95, 0.2], n: [0, -0.2, 0.98], cock: 0.1 },              // over the top: let go
  { t: 0.045, u: [-0.1, 0.45, 0.89], f: [0, 0.33, 0.94], n: [0.1, -0.94, 0.33], cock: -0.4 },
  { t: 0.09, u: [0.2, -0.45, 0.87], f: [0.35, -0.68, 0.64], n: [0, -0.68, -0.73], cock: -0.35 },
  { t: 0.17, u: [0.42, -0.85, 0.3], f: [0.62, -0.75, -0.2], n: [-0.3, 0, -0.95], cock: -0.1 },        // across to the left hip
  { t: 0.5, u: [0.1, -0.97, 0.15], f: [0.35, -0.7, 0.6], n: [0.6, -0.4, -0.6], cock: 0.05 },
  { t: 1.0, u: [-0.18, -0.97, 0.02], f: [-0.02, -0.9, 0.42], n: [0.97, 0, 0.1], cock: 0.1 },
];
const LEFT = [
  { t: -3.2, u: [0.18, -0.96, 0.12], f: [-0.42, 0.18, 0.88], n: [-0.9, 0.05, -0.42], cock: 0.1 },
  { t: -1.6, u: [0.25, -0.93, 0.1], f: [-0.2, 0.2, 0.95], n: [-0.95, 0, -0.2], cock: 0.1 },
  { t: -0.46, u: [0.25, -0.4, 0.88], f: [-0.2, 0.85, 0.45], n: [-0.85, -0.2, -0.4], cock: 0.1 },
  { t: -0.24, u: [0.25, 0.75, 0.6], f: [0.1, 0.93, 0.35], n: [0.2, -0.3, 0.93], cock: 0.0 },          // the front arm high, at the batter
  { t: -0.11, u: [0.4, 0.2, 0.89], f: [0.1, 0.1, 0.99], n: [-0.3, -0.95, 0.1], cock: 0.0 },
  { t: 0, u: [0.45, -0.85, 0.1], f: [-0.4, 0.1, 0.9], n: [-0.9, -0.1, -0.4], cock: 0.0 },             // ... and pulled down into the ribs
  { t: 0.17, u: [0.4, -0.75, -0.5], f: [0.25, -0.75, -0.6], n: [-0.8, 0.3, -0.5], cock: 0.0 },
  { t: 1.0, u: [0.18, -0.97, 0.02], f: [0.02, -0.9, 0.42], n: [-0.97, 0, 0.1], cock: 0.1 },
];
// The headset: from where it is standing at the mark (m), and which way it looks (rad: yaw to the left +, pitch up +).
const HEAD = [
  { t: -3.2, p: [0, 0, 0], look: [0.02, -0.25] }, { t: -2.6, p: [0, 0, 0], look: [0, -0.05] }, { t: -0.46, p: [0, 0.0, 0.0], look: [0, -0.02] },
  { t: -0.17, p: [0.02, 0.01, -0.06], look: [0.1, 0.0] }, { t: 0, p: [0.12, -0.05, 0.1], look: [0.02, -0.05] }, { t: 0.17, p: [0.12, -0.28, 0.3], look: [-0.05, -0.2] },
  { t: 0.6, p: [0.05, -0.08, 0.2], look: [0, -0.05] }, { t: 1.0, p: [0, 0, 0.1], look: [0, 0] },
];
function at(K, t, f) {
  const n = K.length; if (t <= K[0].t) return [].concat(K[0][f]); if (t >= K[n - 1].t) return [].concat(K[n - 1][f]);
  let i = 0; while (i < n - 2 && t > K[i + 1].t) i++;
  const k0 = K[Math.max(0, i - 1)], k1 = K[i], k2 = K[i + 1], k3 = K[Math.min(n - 1, i + 2)], h = k2.t - k1.t, s = (t - k1.t) / h, g = (k) => [].concat(k[f]);
  return g(k1).map((p1, c) => {
    const p0 = g(k0)[c], p2 = g(k2)[c], p3 = g(k3)[c], m1 = k0 === k1 ? 0 : (p2 - p0) / (k2.t - k0.t), m2 = k3 === k2 ? 0 : (p3 - p1) / (k3.t - k1.t), s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * p1 + (s3 - 2 * s2 + s) * h * m1 + (-2 * s3 + 3 * s2) * p2 + (s3 - s2) * h * m2;
  });
}
function arm(side, t, chest, K, size) {
  const m = side === 'R' ? -1 : 1, u = norm(at(K, t, 'u')), f = norm(at(K, t, 'f')), cock = at(K, t, 'cock')[0];
  // (an arm over the head lifts the shoulder with it)
  const sh = add(chest, [m * 0.18, 0.06 * Math.max(0, u[1]), 0.03 * u[2]]), el = add(sh, u, UPPER * size), wr = add(el, f, FORE * size);
  let n = at(K, t, 'n'); n = norm(add(n, f, -dot(n, f)));
  const a = add(mul(f, Math.cos(cock)), n, -Math.sin(cock)), nn = add(mul(n, Math.cos(cock)), f, Math.sin(cock));
  return { shoulder: obj(sh), elbow: obj(el), wrist: obj(wr), a: obj(a), n: obj(nn), grip: gripOf(side, wr, a, nn) };
}
// run: metres run in before letting go; size: the player's arms against the usual; eye: eye height (m).
// Entries: { t, dt, head: { p, q }, right, left: { p, q }, held, truth: { R, L } }.
export function bowlTrack({ hz = 72, run = 9, x = 0.3, z = -19.6, eye = 1.64, size = 1, from = -3.2, to = 1 } = {}) {
  const out = [], n = Math.round((to - from) * hz);
  for (let i = 0; i <= n; i++) {
    const t = from + i / hz, H = at(HEAD, t, 'p'), L = at(HEAD, t, 'look');
    // (from standing up to speed over a second, on into the crease, stopped half a second after)
    const s = Math.max(0, Math.min(1, (t + 2.2) / 2.7)), dz = -run * (1 - s * s * (3 - 2 * s)), bob = s > 0 && s < 1 ? 0.025 * Math.abs(Math.sin(t * 9)) : 0;
    const e = [x + H[0], eye + H[1] + bob, z + H[2] + dz], cy = Math.cos((L[0] + Math.PI) / 2), sy = Math.sin((L[0] + Math.PI) / 2), cp = Math.cos(L[1] / 2), sp = Math.sin(L[1] / 2);
    const chest = add(e, [0, -0.25, -0.09]), R = arm('R', t, chest, RIGHT, size), F = arm('L', t, chest, LEFT, size);
    out.push({ t: 100 + t, dt: 1 / hz, at: t, head: { p: obj(e), q: { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp } }, right: R.grip, left: F.grip, held: t < 0, truth: { R, L: F } });
  }
  return out;
}
// The same, run in as the game moves you (src/game/runup.js): with that kind's run-up, the button held all the way, the ball let
// go `rel` s after you have come to a stop at the crease. Entries as above, and run: the run-up as it is then; at: s from
// letting go; u: s from the stop. The hands are read before the run-up's step, as the game reads them (dz: that step).
export function runTrack({ hz = 72, kind = 'fast', rel = 0, x = 0.75, z = -19.6, eye = 1.64, size = 1, stand = 0.8, to = 1.4, hold = () => true, walk = null } = {}) {
  const R = new RunUp(CONFIG.bowling.runUp[kind]), S = [], copy = () => Object.assign(Object.create(RunUp.prototype), R);
  let t = -stand, stop = null;
  for (; stop === null || t < stop + Math.max(rel, 0) + to; t += 1 / hz) {
    const was = R.dist;
    if (stop !== null && t >= stop + rel || (stop === null && rel < 0 && R.state === 'committed' && R.timeTo && R.timeTo(0) <= -rel)) R.released();
    if (t >= 0) R.update(1 / hz, hold(R));
    if (R.state === 'crease' && stop === null) stop = t;
    if (t > 12) break;
    S.push({ t, run: copy(), was });
  }
  return S.map(({ t, run, was }) => {
    const at0 = t - stop - rel, H = at(HEAD, at0, 'p'), L = at(HEAD, at0, 'look'), W = walk ? walk(t - stop) : 0;
    const e = [x + H[0], eye + H[1], z + H[2] + W - run.dist], cy = Math.cos((L[0] + Math.PI) / 2), sy = Math.sin((L[0] + Math.PI) / 2), cp = Math.cos(L[1] / 2), sp = Math.sin(L[1] / 2);
    const chest = add(e, [0, -0.25, -0.09]), A = arm('R', at0, chest, RIGHT, size), F = arm('L', at0, chest, LEFT, size);
    run.bowled = at0 >= 0;
    return { t: 100 + t, dt: 1 / hz, at: at0, u: t - stop, head: { p: obj(e), q: { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp } }, right: A.grip, left: F.grip, held: at0 < 0, run, dz: was - run.dist, truth: { R: A, L: F } };
  });
}
