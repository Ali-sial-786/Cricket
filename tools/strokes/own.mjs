// The coaching video's batter as a player in the headset: head and hands from his tracked ears and wrists
// (tools/video_shots/takes.json), as entries for PlayerBodyView.update. Pure JS (no three.js).
import fs from 'node:fs';
import { batQuat, buildTrack, SHOTS } from '../../tests/battingTracks.js';
import { coachingFrames } from '../harness_scenarios/vrshots.mjs';
import { DesktopControls, CROSS } from '../../src/xr/input.js';
import { strideTo } from '../../src/game/stride.js';

// label (spaces as _) -> { trk, contact (s, on the track's clock), eye (m, standing), ev }
export function coachTracks({ hz = 72, t0 = 40, tail = 1.2 } = {}) {
  const { fps, takes } = JSON.parse(fs.readFileSync(new URL('../video_shots/takes.json', import.meta.url))), out = {};
  for (const take of takes) {
    const F = coachingFrames(take), ev = take.events, trk = [], end = (F.length - 1) / fps, sweepy = /sweep/.test(take.label);
    const eye = F.slice(0, 5).reduce((s, f) => s + f.eyes[1], 0) / 5 + 0.08;
    for (let i = 0; i / hz <= end + tail; i++) {
      const t = i / hz, x = Math.min(F.length - 1.001, t * fps), j = Math.floor(x), k = x - j, L = (n) => F[j][n].map((v, a) => v + (F[j + 1][n][a] - v) * k);
      const eyes = L('eyes'), look = F[j].look, hand = L('hand'), ax = L('ax'), l = Math.hypot(...ax); for (let a = 0; a < 3; a++) ax[a] /= l;
      const s = sweepy ? Math.min(1, Math.max(0, (t - ev.top + 0.35) / 0.2)) * (1 - Math.min(1, Math.max(0, (t - ev.finish - 0.5) / 0.3))) : 0;
      const sweep = s > 0.01 ? { k: s * s * (3 - 2 * s), slog: /slog/.test(take.label), reverse: /reverse/.test(take.label) } : null;
      trk.push({ t: t0 + t, dt: 1 / hz, bp: { x: hand[0], y: hand[1], z: hand[2] }, bq: batQuat([-ax[0], -ax[1], -ax[2]], Math.abs(ax[2]) > 0.98 ? [1, 0, 0] : [0, 0, -1]),
        head: { p: { x: eyes[0], y: eyes[1], z: eyes[2] }, q: { ...look } }, off: null, extra: { sweep, hit: t >= ev.contact ? { t: t0 + ev.contact } : null, crease: null, live: t < ev.contact + 0.02 } });
    }
    out[take.label.replace(/ /g, '_')] = { trk, contact: t0 + ev.contact, eye, ev };
  }
  return out;
}

// Swings made with the mouse on a monitor: [s, x -1 leg .. 1 off, y 1 up .. -1 down] of the pointer, contact at 1
// (to a full ball; name_good: a good length, name_short: a short one, ballY m high as it gets to him; name_loft: with the button held,
// in the air; name_sweep: with the sweep key held).
export const MOUSE = {
  straight: [[0, 0, 0.3], [0.5, 0, 0.3], [0.8, 0, 0.95], [0.9, 0, 0.95], [1.12, 0, -0.95], [1.8, 0, -0.95], [2.4, 0, 0.3], [2.8, 0, 0.3]],
  off: [[0, 0, 0.3], [0.5, 0, 0.3], [0.8, 0.5, 0.95], [0.9, 0.6, 0.95], [1.12, 0.65, -0.95], [1.8, 0.65, -0.95], [2.4, 0, 0.3], [2.8, 0, 0.3]],
  leg: [[0, 0, 0.3], [0.5, 0, 0.3], [0.8, -0.2, 0.95], [0.9, -0.3, 0.95], [1.12, -0.7, -0.95], [1.8, -0.7, -0.95], [2.4, 0, 0.3], [2.8, 0, 0.3]],
  reverse: [[0, 0, 0.3], [0.4, 0.9, 0.3], [0.8, 0.9, 0.95], [0.9, 0.9, 0.95], [1.12, 0.9, -0.95], [1.8, 0.9, -0.95], [2.4, 0, 0.3], [2.8, 0, 0.3]],     // (with the sweep key: reverse_sweep)
  block: [[0, 0, 0.3], [0.7, 0, 0.3], [0.85, 0.1, 0.45], [1.05, 0.1, -0.05], [1.8, 0.1, -0.05], [2.4, 0, 0.3], [2.8, 0, 0.3]],
  pull: [[0, 0, 0.3], [0.5, 0, 0.3], [0.7, -0.1, 0.95], [0.9, -0.1, 0.95], [1.12, -0.1, -0.95], [1.8, -0.1, -0.95], [2.4, 0, 0.3], [2.8, 0, 0.3]],     // (at a short one: name_square: further across; name_high: at his head)
  cut: [[0, 0, 0.3], [0.5, 0.2, 0.3], [0.7, 0.65, 0.95], [0.9, 0.65, 0.95], [1.12, 0.65, -0.95], [1.8, 0.65, -0.95], [2.4, 0, 0.3], [2.8, 0, 0.3]],
  slow: [[0, 0, 0.3], [0.4, 0, 0.3], [0.7, 0.2, 0.9], [1.25, 0.2, -0.9], [2.0, 0.2, -0.9], [2.6, 0, 0.3], [3.0, 0, 0.3]],
};
// The mouse's bat without a page: D.nx, D.ny are the pointer, D.batPose(R, t, sweep) poses R.gripPose as the game does.
export function mouseBat(guardX = -0.05) {
  const on = globalThis.addEventListener; globalThis.addEventListener = () => {};
  const D = new DesktopControls({ addEventListener() {} }, null); globalThis.addEventListener = on;
  D.batHand.set(guardX + 0.04, 1.02, -1.25);      // (Game.placeDesktopCamera)
  return { D, R: { gripPose: { p: D.batHand.clone(), q: D._q.clone() } } };
}
// (how: with the game taking you along meanwhile, movedTrack)
export function mouseTrack(name, { hz = 72, t0 = 40, guardX = -0.05, ballY = /_short|^pull|^cut/.test(name) ? (/_high/.test(name) ? 1.4 : 1.05) : /_good/.test(name) ? 0.8 : 0.5, how = null } = {}) {
  const sweepy = /_sweep/.test(name), K = MOUSE[name.replace(/_.*/, '')], { D, R } = mouseBat(guardX), trk = [], took = how && taken(how);
  D.mouseDown = /_loft/.test(name); D.mode = 'bat';
  const late = /_late/.test(name) ? -0.02 : /_early/.test(name) ? 0.02 : 0;      // (s the ball is further on, or still away, as the bat comes through)
  const at = { x: /^cut/.test(name) ? 0.5 : 0.1, y: ballY }, square = /_square/.test(name) ? (/^cut/.test(name) ? 0.3 : -0.7) : 0;
  for (let i = 0; i / hz <= K[K.length - 1][0]; i++) {
    const t = i / hz; let j = 0; while (j < K.length - 2 && t > K[j + 1][0]) j++;
    const A = K[j], B = K[j + 1], u = Math.min(1, (t - A[0]) / (B[0] - A[0])), k = u * u * (3 - 2 * u);
    const ball = { live: t < 1.02, arrive: t0 + 1, y: ballY };
    strideTo(ball, t0 + t, D.stride); D.gone = t > 1.02; if (took) D.walk = took(t - 1, 1 / hz).going.x;      // (BattingSession.handleInput)
    D.short = /^pull|^cut/.test(name) && t > 0.45 && t < 1.02 ? { pull: at, cut: at, z: CROSS.z[/^cut/.test(name) ? 1 : 0] - 23 * (1.02 + late - t + 1 / hz), v: 23 } : null;
    D.nx = A[1] + (B[1] - A[1]) * k + square * Math.max(0, Math.min(1, (t - 0.5) / 0.2, (2.4 - t) / 0.3)); D.ny = A[2] + (B[2] - A[2]) * k; D.batPose(R, t, D.sweepKey(sweepy && t > 0.55 && t < 1.8));
    const { p, q } = R.gripPose, sw = sweepy ? Math.min(1, Math.max(0, (t - 0.55) / 0.22)) * (1 - Math.min(1, Math.max(0, (t - 1.8) / 0.35))) : 0;
    trk.push({ t: t0 + t, dt: 1 / hz, swung: D.swing, swept: sweepy ? D.sw : 1, bp: { x: p.x, y: p.y, z: p.z }, bq: { x: q.x, y: q.y, z: q.z, w: q.w }, head: null, off: null, extra: { lifting: D.lifting, loft: D.loft, sweep: sw > 0.01 ? { k: sw * sw * (3 - 2 * sw), slog: false, reverse: D.side < 0 } : null, hit: t >= 1 ? { t: t0 + 1 } : null, crease: null, ball, aim: D.aim, flat: { ...D.flat } } });
  }
  return how ? movedTrack(trk, how, 1) : trk;
}

// The sweep button held by a player who stays standing, their head coming forward only a little: the game takes the view (so
// the head and the bat) down with the figure's kneel (Game.updateRigDrop). button:still (held, no stroke), button:sweep,
// button:slog_sweep, button:reverse_sweep; contact at 1.4.
const DOWN = 0.44, { head: [HX,, HZ], hand: HAND, toe: TOE, face: FACE } = SHOTS.sweep.keys[0];
const GUARD = { head: [HX, 1.12, HZ], look: [0, -0.05], hand: [HAND[0], HAND[1] - DOWN, HAND[2]], toe: TOE, face: FACE };
const ROUND = { t: 2.52, head: [HX, 1.12, -1.2], look: [0.4, -0.1], hand: [-0.56, 0.92, -1.42], toe: [-0.85, 0.3, -0.45], face: [-0.4, 0.4, 0.8] };      // (off the front shoulder)
const BACK = { t: 2.75, head: [HX, 1.12, -1.12], look: [0, -0.1], hand: [-0.05, 0.74, -1.62], toe: [0.1, -0.5, -0.8], face: [0, 0.6, -0.8] };         // (and down to guard, round in front of him)
const REVERSE = [      // (hands in front of the chest, the bat from over the front shoulder round to the off side)
  { t: 0.8, head: [-0.25, 1.12, -1.07], hand: [0.04, 0.62, -1.45], toe: [-0.1, -0.6, -0.75], face: [0, 0.6, -0.8] },
  { t: 1.0, head: [-0.24, 1.12, -1.12], hand: [-0.34, 0.86, -1.52], toe: [-0.6, 0.6, 0.3], face: [0.2, 0.6, -0.8] },
  { t: 1.25, head: [-0.23, 1.12, -1.2], look: [0, -0.3], hand: [-0.32, 0.74, -1.62], toe: [-0.9, 0.05, -0.2], face: [0, 0.3, -0.95] },
  { t: 1.4, head: [-0.23, 1.1, -1.22], look: [-0.1, -0.35], hand: [-0.14, 0.6, -1.7], toe: [-0.5, -0.35, -0.8], face: [0.8, 0, -0.6] },
  { t: 1.52, head: [-0.23, 1.1, -1.22], hand: [0.12, 0.66, -1.6], toe: [0.6, -0.1, -0.8], face: [0.8, 0, 0.6] },
  { t: 1.6, head: [-0.23, 1.11, -1.22], look: [-0.6, -0.1], hand: [0.2, 0.76, -1.5], toe: [0.5, 0.5, -0.7], face: [0.85, -0.4, 0.25] },
  { t: 1.72, head: [-0.23, 1.12, -1.22], look: [-0.8, -0.1], hand: [0.25, 0.86, -1.4], toe: [0.4, 0.88, 0.2], face: [0.65, -0.1, -0.75] },
  { t: 2.3, head: [-0.23, 1.12, -1.22], look: [-0.8, -0.1], hand: [0.25, 0.86, -1.4], toe: [0.4, 0.88, 0.2], face: [0.65, -0.1, -0.75] },
  { t: 2.5, head: [-0.23, 1.12, -1.2], look: [-0.4, -0.1], hand: [0.2, 0.78, -1.5], toe: [0.5, 0.45, -0.74], face: [0.8, -0.2, 0.4] },          // (and down to guard the way it came, round in front of him)
  { t: 2.75, head: [HX, 1.12, -1.12], look: [0, -0.1], hand: [0.06, 0.74, -1.55], toe: [0.3, -0.6, -0.74], face: [0.6, 0.65, -0.3] }];
export function buttonTrack(name, { hz = 72, t0 = 40, on = 0.95, off = 2.4 } = {}) {
  const near = (k) => { const z = HZ + (k.head[2] - HZ) * 0.35; return { ...k, head: [HX, 1.12, z], hand: [k.hand[0], k.hand[1], k.hand[2] + z - k.head[2]] }; };
  const mid = name === 'still' ? [] : name === 'reverse_sweep' ? REVERSE : [...SHOTS.sweep.keys.filter((k) => k.t > 0.7 && k.t < 2.5).map(near), ROUND];
  let k = 0, last = null;
  const trk = buildTrack([{ t: 0, ...GUARD }, { t: 0.6, ...GUARD }, ...mid, ...(mid.length && name !== 'reverse_sweep' ? [BACK] : []), { t: 3.2, ...GUARD }, { t: 4, ...GUARD }], { hz, t0, extra: (t) => {
    const dt = last == null ? 0 : t - last; last = t; k = Math.min(1, Math.max(0, k + (t >= on && t < off ? 4.5 : -3.5) * dt));
    return { sweep: k > 0.01 ? { k: k * k * (3 - 2 * k), slog: name === 'slog_sweep', reverse: name === 'reverse_sweep' } : null, hit: mid.length && t >= 1.4 ? { t: t0 + 1.4 } : null, crease: null, live: t < 1.42 };
  } });
  // (standing until the button takes the view down, and up again after it)
  const ease = (u) => { const x = Math.min(1, Math.max(0, u)); return x * x * x * (x * (x * 6 - 15) + 10); };
  for (const e of trk) { const t = e.t - t0, d = DOWN * ease((t - on) / 0.22) * (1 - ease((t - off) / 0.3)); for (const p of [e.bp, e.head.p, e.off]) p.y += DOWN - d; e.drop = d; }
  return trk;
}

// The same track while the game carries you: how = out (down the pitch before the ball is met at tc (s into the track) and back a
// while after it), side / legside (a shuffle across the crease). As the game does it: the headset's rig takes your head and hands along; on a
// monitor bodyState().moved says how far; going, ahead: how fast, and how much further down the pitch.
export function movedTrack(trk, how, tc) {
  const took = taken(how);
  return trk.map((e) => {
    const t = e.t - trk[0].t - tc, { x, z, going } = took(t, e.dt), at = (p) => ({ ...p, x: p.x + x, z: p.z + z });
    return { ...e, bp: at(e.bp), head: e.head && { ...e.head, p: at(e.head.p) }, off: e.off && at(e.off), extra: { ...e.extra, moved: { x, z }, going, ahead: how === 'out' ? (t > -0.62 && t < 0 ? 1.6 : 0) + z : 0 } };
  });
}
// (how far it has taken you, and how fast it is, t s from contact: called frame by frame)
function taken(how) {
  let x = 0, z = 0;
  return (t, dt) => {
    const go = (v, to, sp) => v + Math.max(-sp * dt, Math.min(sp * dt, to - v)), x0 = x, z0 = z, end = t > -0.62 && t < 0.72 ? -1.6 : 0;
    if (how === 'out') z = go(z, end, t < 0.72 ? 3.6 : 1.6); else x = go(x, t > -0.9 ? (how === 'side' ? 0.6 : -0.6) : 0, 1.3);
    return { x, z, going: { x: (x - x0) / dt, z: z === end ? 0 : (z - z0) / dt } };
  };
}
