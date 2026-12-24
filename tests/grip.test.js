// How the bat is held (DECISIONS.md, ST17), on the computer's batter and on your own figure (headset, sweep button, mouse), measured
// off the figure as it is drawn: both hands where a batter has them on the handle, the front elbow up over a straight bat, the hands
// out in front of him, wrists bent no further than wrists go, no arm through his helmet, nothing jumping. tools/strokes/arms.mjs
// prints the same for any stroke.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ArmGrip } from '../src/render/arms.js';
import { curve, Quat, Vec3 } from '../src/physics/math.js';
import { strideTo } from '../src/game/stride.js';
import { ARC, CROSS } from '../src/xr/input.js';
import { mouseBat, MOUSE } from '../tools/strokes/own.mjs';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';
const DEG = 180 / Math.PI, V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const CASES = JSON.parse(fs.readFileSync(new URL('../tools/strokes/cases.json', import.meta.url)));

let M = null;
async function load() {
  if (M) return M;
  const lib = await import('../tools/strokes/lib.mjs'), arms = await import('../tools/strokes/arms.mjs');
  M = { ...await lib.load(), lib, arms, runs: {} };
  M.own = await arms.ownPlayer(M);
  return M;
}

// The figure as it stands: for each hand (L the top one) its turn round the handle, the bend of its wrist, how far its forearm slopes
// down onto it (`up`: deg), its elbow above the shoulder (`sh`: cm) and across the chest (`across`: of the upper arm's length); how
// far the hands are in front of the chest (cm), and the nearest an arm comes to the middle of the head (cm, of a figure life size).
function look(m, h, bat) {
  const o = {}, sL = h.worldPos('shoulderL', V()), sR = h.worldPos('shoulderR', V()), l = sL.clone().sub(sR).normalize();
  const f = V().set(0, 0, 1).applyQuaternion(h.bones.chest.getWorldQuaternion(Q())); f.addScaledVector(l, -f.dot(l)).normalize();
  const mid = sL.clone().add(sR).multiplyScalar(0.5), hands = h.worldPos('handL', V()).add(h.worldPos('handR', V())).multiplyScalar(0.5);
  const K = h.bones.head.localToWorld(V().set(0, 0.085, 0.06));
  const gap = (a, b) => { const d = b.clone().sub(a), t = Math.max(0, Math.min(1, K.clone().sub(a).dot(d) / d.lengthSq())); return K.distanceTo(a.clone().addScaledVector(d, t)); };
  o.front = hands.sub(mid).dot(f) * 100; o.head = 999;
  for (const s of 'LR') {
    const a = m.arms.armOf(THREE, h, s, bat.quaternion);
    o[s] = { ...a, across: (s === 'L' ? -1 : 1) * a.E.clone().sub(a.S).dot(l) / a.E.distanceTo(a.S) };
    o.head = Math.min(o.head, gap(a.S.clone().lerp(a.E, 0.35), a.E) * 100 / h.root.scale.x, gap(a.E, a.W) * 100 / h.root.scale.x);
  }
  return o;
}

// A stroke played through (once): on guard, as the ball is met, and every frame of it. ai:NAME:CASE, track:NAME (the headset's
// hand-made ones), mouse:NAME, button:NAME (tools/strokes/arms.mjs).
function played(m, name) {
  if (m.runs[name]) return m.runs[name];
  const F = [], see = ({ d, i, h, bat }) => { if (d !== -9 || !F.length) F.push({ d, i, ...look(m, h, bat) }); };
  let trk = null;
  if (name.startsWith('ai:')) { const [, n, k] = name.split(':'); m.lib.play(m, CASES[n][k], see, { tEnd: 1.4 }); } else { const [t, tc, eye] = m.arms.ownTrack(name); trk = t; m.own(trk, tc, see, eye); }
  return m.runs[name] = { F, guard: F.find((x) => x.d === -9 || x.d >= -0.62), met: F.find((x) => x.d !== -9 && x.d >= -0.004 && (!trk || trk[x.i].swung == null || trk[x.i].swept < 1 || trk[x.i].swung > -0.2)) || F[0] };       // (the mouse's: its bat hanging, as a ball on time is met)
}

const every = (names) => names.flatMap((n) => CASES[n].map((_, k) => `ai:${n}:${k}`));
const UPRIGHT = ['straight_drive', 'cover_drive', 'lofted_drive', 'flick', 'forward_defence', 'push', 'charge', 'back_defence'];
const ACROSS = ['square_cut', 'late_cut', 'pull', 'hook'];
const HEADSET = ['forward_defence', 'cover_drive', 'straight_drive', 'on_drive', 'back_foot_punch', 'advance_drive', 'deep_back'].map((n) => 'track:' + n);
const POINTER = ['straight', 'off', 'leg', 'block', 'slow', 'straight_good', 'off_good', 'leg_good', 'block_good', 'straight_loft', 'off_loft', 'leg_loft', 'straight_good_loft', 'straight_short', 'leg_short', 'off_short', 'block_short'].map((n) => 'mouse:' + n);
// (its pull and its cut at a short ball)
const FLAT = ['pull', 'cut'].flatMap((n) => ['', '_loft', '_square', '_high', '_late', '_early'].map((how) => `mouse:${n}${how}`));
const LOW = ['track:sweep', 'mouse:leg_sweep', 'mouse:reverse_sweep', 'button:sweep', 'button:slog_sweep', 'button:reverse_sweep'];
const ALL = [...every([...UPRIGHT, ...ACROSS]), ...HEADSET, 'track:cut', 'track:pull', 'track:hook', 'track:wild_slog', ...POINTER, ...FLAT, ...LOW];
// (a ball at his chest or higher: he blocks it with his hands up there)
const HIGH = (n) => /back_defence:[23]/.test(n);
// (the mouse's, up at the waist or over the top, or a hook at his head: the top wrist is bent further for the moment the bat hangs)
const UP = (n) => /^mouse:(.*_(good|loft)|pull_high)/.test(n);

test('the hold: the back of the top hand to mid-off, the bottom palm behind the handle, from the backlift to the follow-through', { skip }, async () => {
  const m = await load();
  for (const n of ALL) for (const x of played(m, n).F) {
    if (!(x.d > -0.35 && x.d < 0.5) && x !== played(m, n).guard) continue;
    const s = `${n} ${x.d.toFixed(2)} s from the ball: the top hand ${x.L.turn.toFixed(0)} deg round the handle from the outside edge of the bat, the bottom one ${x.R.turn.toFixed(0)}`;
    assert.ok(x.L.turn > 24 && x.L.turn < 112 && x.R.turn > 28 && x.R.turn < 106, s);
  }
});

test('a straight bat: the front elbow up over the handle and not across his chest, the hands well out in front of him as he meets the ball', { skip }, async () => {
  const m = await load();
  for (const n of [...every(UPRIGHT), ...HEADSET, ...POINTER]) {
    if (HIGH(n)) continue;
    const { met: x } = played(m, n), a = x.L, own = n.startsWith('mouse:');
    const s = `${n}: the front forearm slopes ${a.up.toFixed(0)} deg down onto the handle, the elbow ${a.sh.toFixed(0)} cm above the shoulder and ${a.across.toFixed(2)} of the arm across the chest, the hands ${x.front.toFixed(0)} cm in front of it`;
    assert.ok(a.up > (own ? 20 : 38) && a.sh > -12 && a.across < 0.45, s);
    assert.ok(x.front > (own ? 20 : n.startsWith('ai:') ? 30 : 22), s);
  }
});

test('wrists: next to straight on guard, no further than a wrist goes as the ball is met, and strained for a moment at most', { skip }, async () => {
  const m = await load(), said = [];
  for (const n of ALL) {
    const { guard: g, met: x, F } = played(m, n), s = `${n}: wrists bent ${g.L.bend.toFixed(0)} and ${g.R.bend.toFixed(0)} deg on guard, ${x.L.bend.toFixed(0)} and ${x.R.bend.toFixed(0)} as the ball is met`;
    assert.ok(Math.max(g.L.bend, g.R.bend) < 50, s);
    assert.ok(x.L.bend < (UP(n) ? 92 : HIGH(n) ? 82 : 70) && x.R.bend < (HIGH(n) ? 82 : 70), s);
    // (the headset's hand-made bats end in places no wrist takes them)
    if (HIGH(n) || n.startsWith('track:') || n.startsWith('button:')) continue;
    const I = F.filter((y) => y.d > -0.35 && y.d < 0.5), k = (h) => I.filter((y) => y[h].bend > 60).length / I.length;
    said.push([n, k('L'), k('R')]); assert.ok(k('L') < 0.25 && k('R') < 0.2, `${n}: the top wrist bent past 60 deg ${(k('L') * 100).toFixed(0)}% of the stroke, the bottom one ${(k('R') * 100).toFixed(0)}%`);
  }
});

test('no arm goes through his helmet, and none jumps', { skip }, async () => {
  const m = await load();
  for (const n of ALL) {
    const { F } = played(m, n), made = /^(track|button)/.test(n);
    for (const [i, x] of F.entries()) {
      if (x.d < -0.6 || x.d > 1.4) continue;
      if (!made) assert.ok(x.head > 12.5, `${n}: an arm ${x.head.toFixed(0)} cm from the middle of his head ${x.d.toFixed(2)} s from the ball`);
      const w = F[i - 1]; if (!w || w.d === -9) continue;
      for (const s of 'LR') { const by = (x[s].E.distanceTo(w[s].E) - x[s].W.distanceTo(w[s].W)) * 100; assert.ok(by < 12, `${n}: the ${s} elbow goes ${by.toFixed(0)} cm further than its hand in a frame ${x.d.toFixed(2)} s from the ball`); }
    }
  }
});

// (names as render/shotSense.js reads them: a push is read as a block or a drive, a late cut as a cut)
const PLAYERS = { 'straight_drive:0': 'straight_drive', 'cover_drive:0': 'cover_drive', 'flick:2': 'flick', 'forward_defence:1': 'forward_defence', 'back_defence:0': 'back_defence', 'square_cut:0': 'square_cut',
  'late_cut:0': 'square_cut', 'pull:0': 'pull', 'hook:0': 'hook', 'lofted_drive:1': null, 'push:1': null, 'leave:0': null };
test('the headset: from the eyes and the bat of a batter who holds it right, and nothing else, your figure is that batter, arms and all', { skip }, async () => {
  const m = await load(), mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
  for (const [key, shot] of Object.entries(PLAYERS)) {
    const [name, n] = key.split(':'), { trk, tc, J } = m.arms.aiTrack(m, name, +n), off = { sh: [], L: [], R: [] }; let near = 999, read = null, last = null, jump = 0;
    m.own(trk, tc, ({ d, i, h, bat, body }) => {
      if (d < -0.6 || d > 1.2) return;
      const x = look(m, h, bat), his = J[i]; near = Math.min(near, x.head); if (d >= 0.12) read ??= body.st.out.leader;
      off.sh.push(100 * Math.max(x.L.S.distanceTo(his.shoulderL), x.R.S.distanceTo(his.shoulderR))); for (const s of 'LR') off[s].push(100 * x[s].E.distanceTo(his['elbow' + s]));
      if (last) for (const s of 'LR') jump = Math.max(jump, 100 * (x[s].E.distanceTo(last[s].E) - x[s].W.distanceTo(last[s].W)));
      last = x;
    });
    const s = `${key}: shoulders ${mean(off.sh).toFixed(1)}, elbows ${mean(off.L).toFixed(1)} and ${mean(off.R).toFixed(1)} cm from his; an arm ${near.toFixed(0)} cm from the middle of the helmet; an elbow ${jump.toFixed(0)} cm further than its hand in a frame`;
    assert.ok(mean(off.sh) < 11 && mean(off.L) < 14 && mean(off.R) < 22 && near > 10.5 && jump < 11, s);
    if (shot) assert.equal(read, shot, key);
  }
});

test('seen through your own eyes the front elbow stays out of your face; in a replay, seen from outside, it is up where a batter has it', { skip }, async () => {
  const m = await load();
  for (const name of ['straight_drive', 'back_defence', 'cover_drive']) {
    const { trk, tc } = m.arms.aiTrack(m, name), run = (inside) => {
      let near = 9, up = -99;
      m.own(trk, tc, ({ d, i, h, body }) => { body.inside = inside; if (d < -0.5 || d > 1) return; const e = h.worldPos('elbowL', V()); near = Math.min(near, e.distanceTo(V().copy(trk[i].head.p))); if (d > -0.03 && d < 0.1) up = Math.max(up, (e.y - h.worldPos('shoulderL', V()).y) * 100); });
      return { near, up };
    }, own = run(true), out = run(false);
    assert.ok(own.near > 0.24 && own.near > out.near + 0.04, `${name}: the elbow ${(own.near * 100).toFixed(0)} cm from your eyes (${(out.near * 100).toFixed(0)} as it is seen from outside)`);
    assert.ok(out.up > 4, `${name}: from outside, ${out.up.toFixed(0)} cm above the shoulder`);
  }
});

test('the ways the elbows go (ELBOWS) are the ones worked out for the strokes as they are now: tools/strokes/elbows.mjs --write', { skip }, async () => {
  const m = await load(), { ELBOWS } = await import('../src/render/strokes.js'), { elbowWays } = await import('../tools/strokes/elbows.mjs');
  const now = await elbowWays(['forward_defence', 'pull'], m);
  for (const n of ['forward_defence', 'pull']) for (const s of ['L', 'R']) now[n][s].forEach((a, i) => assert.ok(Math.abs(a - ELBOWS[n][s][i]) <= 3, `${n}, ${s} ${i}: ${a.toFixed(0)}, in the table ${ELBOWS[n][s][i]}`));
});

test('an upper arm\'s own turn (its sleeve and skin follow it): none however it is lifted the short way, all of it once it is turned', { skip }, async () => {
  const { armTurn } = await import('../src/render/humanoid.js'), down = new THREE.Vector3(0, -1, 0);
  for (const sg of [1, -1]) {
    const ahead = new THREE.Vector3(sg * 0.5, -0.1, 0.86).normalize();
    for (let k = 0; k <= 1; k += 0.1) {
      const to = down.clone().lerp(ahead, k).normalize(), q = Q().setFromUnitVectors(down, to);
      assert.ok(Math.abs(armTurn(q, sg)) < 0.02, `lifted ${k.toFixed(1)} of the way: ${armTurn(q, sg)}`);
      for (const t of [-1.2, -0.4, 0.7, 1.4]) { const r = armTurn(q.clone().premultiply(Q().setFromAxisAngle(to, t)), sg); assert.ok(Math.abs(Math.abs(r) - Math.abs(t)) < 0.03, `turned ${t}: ${r}`); }
    }
  }
});

test('the stride a monitor\'s batter takes: out to a full ball, back to a short one, there as it arrives, home again after it', () => {
  const at = (y, d) => ({ ...strideTo({ arrive: 40, y }, 40 + d) });
  for (const y of [0.5, 0.8, 0.92, 1.2]) {            // (and never caught in between, where his thigh is in the bat's way)
    const w = y < 0.86 ? 1 : -1;
    assert.ok(at(y, -0.6).near === 0 && at(y, 0).near === 1 && at(y, 0).step === w && at(y, 0.6).step === w && at(y, 2).near === 0, JSON.stringify(at(y, 0)));
    for (let d = -0.6, was = at(y, d); d < 2; d += 1 / 72) { const o = at(y, d); assert.ok(Math.abs(o.step - was.step) < 0.09 && o.home >= 0 && o.wait >= 0 && o.wait <= 1, `a jump ${d.toFixed(2)} s from the ball`); was = o; }
  }
  assert.ok(at(1.2, -0.6).wait === 1 && at(1.2, -0.01).wait === 0 && at(1.2, 0.1).wait === 1); assert.ok(Object.values(strideTo(null, 40)).every((x) => x === 0 || x === 1));
});

// The mouse's bat, frame by frame: pointer(t) -> [across, up]; gone(t): no ball can be met any more.
function swung(pointer, gone, { t1 = 3, hz = 72, walk = () => 0, key = () => false, y = 0.6, short = () => null, button = () => false } = {}) {
  const { D, R } = mouseBat(), F = []; let p0 = null, q0 = null; D.mode = 'bat';
  for (let i = 0; i / hz <= t1; i++) {
    const t = i / hz; strideTo({ arrive: 41, y }, 40 + t, D.stride); D.gone = gone(t); D.walk = walk(t); D.short = short(t); D.mouseDown = button(t); [D.nx, D.ny] = pointer(t); D.batPose(R, t, D.sweepKey(key(t)));
    const { p, q } = R.gripPose, f = { t, ang: D.ang, to: -D.sy * 2.15, wide: D.wide, lifting: D.lifting, aim: D.aim, p: { x: p.x, y: p.y, z: p.z }, q: { x: q.x, y: q.y, z: q.z, w: q.w }, flat: { ...D.flat, at: { ...D.flat.at } }, v: 0, w: 0 };
    assert.ok([...Object.values(f.p), ...Object.values(f.q), f.ang].every(Number.isFinite), `not a number ${t.toFixed(2)} s in`);
    if (p0) { f.v = Math.hypot(p.x - p0.x, p.y - p0.y, p.z - p0.z) * hz; f.w = 2 * Math.acos(Math.min(1, Math.abs(q.x * q0.x + q.y * q0.y + q.z * q0.z + q.w * q0.w))) * DEG; }
    p0 = f.p; q0 = f.q; F.push(f);
  }
  return F;
}
const keyed = (K) => (t) => { let j = 0; while (j < K.length - 2 && t > K[j + 1][0]) j++; const A = K[j], B = K[j + 1], u = Math.min(1, Math.max(0, (t - A[0]) / (B[0] - A[0]))), k = u * u * (3 - 2 * u); return [A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k]; };

test('the mouse\'s bat after the ball: it slows down as a bat does, comes back at a batter\'s pace, and a new swing takes it along', () => {
  const past = (t) => t > 1.02;
  for (const n of ['straight', 'off', 'leg']) {
    const F = swung(keyed(MOUSE[n]), past), K = Math.max(...F.map((f) => f.ang));
    assert.ok(K > 1.9 && K < 2.2, `${n}: as far round as the pointer (${K.toFixed(2)} rad)`);
    for (const f of F) if (f.t > 1.06) assert.ok(f.w < (f.t < 1.2 ? 18 : 14) && f.v < 5, `${n}: the bat turns ${f.w.toFixed(0)} deg in a frame, the hands go ${f.v.toFixed(1)} m/s ${f.t.toFixed(2)} s in`);
  }
  // (the pointer jumping back up, or down there from the start: the bat does not)
  const J = swung((t) => [0, t < 0.9 ? 1 : t < 1.4 ? -1 : 1], past), S = swung((t) => [0, t < 0.5 ? -1 : 0.3], () => true);
  for (const f of [...J.filter((x) => x.t > 1.2), ...S]) assert.ok(f.w < 18, `the bat turns ${f.w.toFixed(0)} deg in a frame ${f.t.toFixed(2)} s in`);
  // (a new swing while it is still on its way back: through the ball with the pointer again)
  const A = swung(keyed([[0, 0, 1], [0.1, 0, 1], [0.3, 0, -1], [0.45, 0, -1], [0.55, 0, 0.5], [0.75, 0, -0.9], [2, 0, -0.9]]), (t) => t < 0.5);
  const at = A.find((f, i) => i > 40 && f.to >= -0.05); assert.ok(Math.abs(at.ang - at.to) < 0.35, `the bat ${(at.ang - at.to).toFixed(2)} rad from the pointer as it comes through again`);
});

test('as long as a ball can be met the mouse\'s bat is where the pointer has it, walking across or not; what it takes round his legs is gone by then', () => {
  for (const walk of [0, 1.3]) {
    const F = swung(keyed([[0, 0.2, 0.3], [0.7, 0.2, 1], [0.85, 0.2, 1], [1.1, 0.2, -1], [3, 0.2, -1]]), (t) => t > 1.02, { walk: () => walk });
    if (walk) assert.ok(Math.max(...F.filter((f) => f.t < 0.5).map((f) => f.wide)) > 0.1, 'carried ahead of his legs as he walks');
    const met = F.filter((f) => f.t > 0.95 && f.to < ARC.from && f.t < 1.02); assert.ok(met.length > 2);
    for (const f of met) assert.ok(f.wide < 1e-3 && f.ang === f.to, `${f.wide.toFixed(3)} m to off of the pointer, ${(f.ang - f.to).toFixed(3)} rad round, as the ball is met`);
    assert.ok(F.every((f) => Math.abs(f.aim - 0.06) < 1e-9), 'and it is known where across the crease he aims');
    assert.ok(F.filter((f) => f.t > 0.2 && f.t < 0.6).every((f) => f.lifting) && F.filter((f) => f.t > 0.93 && f.t < 1.02).every((f) => !f.lifting), 'lifting it is not a swing at the ball');
  }
});

test('the sweep key pressed or let go at any moment: a sweep on its way down is played to its end, the bat never thrown from one swing into the other', () => {
  const S = keyed(MOUSE.straight), at = (off) => swung(S, (t) => t > 1.02, { t1: 1, key: (t) => t >= 0.55 && t < off }).pop(), held = at(9);
  for (const off of [0.93, 0.96, 0.99]) { const f = at(off), d = Math.hypot(f.p.x - held.p.x, f.p.y - held.p.y, f.p.z - held.p.z); assert.ok(d < 0.03 && Math.abs(f.q.x * held.q.x + f.q.y * held.q.y + f.q.z * held.q.z + f.q.w * held.q.w) > 0.998, `let go of at ${off} s: ${(d * 100).toFixed(0)} cm from the sweep it was as the ball is met`); }
  for (const [on, off] of [[0.55, 0.9], [0.55, 0.97], [0.55, 1.05], [0.55, 1.3], [0.55, 2.6], [0.95, 1.8], [1.3, 1.8], [2, 2.4]]) {
    for (const f of swung(S, (t) => t > 1.02, { t1: 2.8, key: (t) => t >= on && t < off })) {
      if (f.t > 0.1 && (f.t < 0.9 || f.t > 1.14)) assert.ok(f.w < 24 && f.v < 7, `held from ${on} to ${off} s: the bat turns ${f.w.toFixed(0)} deg in a frame, the hands go ${f.v.toFixed(1)} m/s at ${f.t.toFixed(2)} s`);
    }
  }
});

// The mouse's bat at a short ball, x m across and y m up as it gets to him, `late` s later there than the bat (- sooner): which stroke,
// how far (cm) the middle of the bat is from the ball as it comes through, and where its face looks (deg round to off, deg up).
function crossed({ x = 0.1, y = 1.05, sx = 0, late = 0, button = false, sweep = false, from = 0.95, hz = 72 } = {}) {
  const at = keyed([[0, 0, 0.3], [0.5, sx, 0.3], [0.7, sx, from], [0.9, sx, from], [1.12, sx, -0.95], [3, sx, -0.95]]);
  let kind = 0; const short = (t) => t > 0.3 ? { pull: { x, y }, cut: { x, y }, z: CROSS.z[kind] - 23 * (1.01 + late - t + 1 / hz), v: 23 } : null;
  const run = () => swung(at, () => false, { t1: 1.2, hz, y, button: () => button, key: () => sweep, short });
  let F = run(); if (F[F.length - 1].flat.cut > 0.5) { kind = 1; F = run(); }      // (the ball comes by where a cut meets it a little later)
  const i = F.findIndex((f, k) => k > 0 && F[k - 1].ang < 0 && f.ang >= 0), A = F[i - 1], B = F[i], u = -A.ang / (B.ang - A.ang), on = B.flat;
  const s = [A, B].map((f) => { const q = new Quat(f.q.x, f.q.y, f.q.z, f.q.w), d = new Vec3(0, -0.62, 0).applyQuat(q), n = new Vec3(0, 0, 1).applyQuat(q); if (kind ? n.x < 0 : n.x > 0) n.scale(-1); return { p: new Vec3(f.p.x + d.x, f.p.y + d.y, f.p.z + d.z).addScaled(n, 0.06), n }; });
  const p = s[0].p.lerp(s[1].p, u), n = s[0].n.lerp(s[1].n, u);
  return { on: on.on, cut: kind === 1, gap: 100 * Math.hypot(p.x - x, p.y - y, p.z - CROSS.z[kind] - on.off), off: on.off, dir: Math.atan2(n.x, -n.z) * DEG, up: Math.asin(n.y) * DEG };
}

test('a short ball and the bat well up: the mouse pulls it, or cuts one outside his off stump with the pointer over there; the middle of the bat is where the ball is', () => {
  const say = (o) => JSON.stringify(o);
  for (const o of [{}, { sx: -0.7 }, { sx: 0.4 }, { y: 0.9 }, { y: 1.4 }, { x: -0.2 }, { late: 0.01 }, { late: -0.01 }, { x: 0.05, sx: 0.65 }, { x: 0.4, sx: -0.2 }, { x: 0.4, sx: 0.65 }, { x: 0.7, sx: 0.65 }, { x: 0.4, sx: 1, y: 1.2 }]) {
    const r = crossed(o), cut = o.x >= 0.4 && o.sx > 0; assert.ok(r.on && r.cut === cut, `${say(o)}: ${say(r)}`);
    assert.ok(r.gap < 4 && r.up < 0 && r.up > -12 && (cut ? r.dir > 30 : r.dir < -15), `${say(o)}, along the ground: ${say(r)}`);
  }
  // the pointer further across: squarer; the button held: in the air
  assert.ok(crossed({ sx: -0.7 }).dir < crossed().dir - 10 && crossed({ sx: 0.4 }).dir > crossed().dir + 5); assert.ok(crossed({ x: 0.4, sx: 1 }).dir > crossed({ x: 0.4, sx: 0.4 }).dir + 15);
  for (const o of [{}, { x: 0.4, sx: 0.65 }]) { const r = crossed({ ...o, button: true }); assert.ok(r.up > 20 && r.gap < 6, `${say(o)}, in the air: ${say(r)}`); }
  assert.ok(crossed({ late: 0.02 }).off < crossed({ late: -0.005 }).off - 0.15, 'early or late for it his hands go on to where it is');
  // the bat not lifted, or the sweep key held: neither
  assert.equal(crossed({ from: 0.4 }).on, false); assert.equal(crossed({ sweep: true }).on, false);
});

test('the mouse\'s pull and cut (CROSS) are the computer batter\'s own, as his are now: tools/strokes/cross.mjs --write', { skip }, async () => {
  const m = await load(), { crossWays } = await import('../tools/strokes/cross.mjs'), now = await crossWays(m);
  for (const n of ['pull', 'cut']) now[n].forEach((row, i) => row.forEach((v, k) => assert.ok(Math.abs(v - CROSS[n + 'Way'][i][k]) < 0.01, `${n}, row ${i}: ${row}, in the table ${CROSS[n + 'Way'][i]}`)));
});

test('his shot played with the mouse he stays where it left him: no foot stirs till he goes back on guard, his head goes nowhere', { skip }, async () => {
  const m = await load();
  for (const n of ['straight', 'off', 'leg', 'straight_short', 'leg_short', 'off_short', 'pull', 'pull_square', 'cut']) {
    let steps = null, was = null;
    const [trk, tc, eye] = m.arms.ownTrack('mouse:' + n);
    m.own(trk, tc, ({ d, h, body }) => {
      if (d < 0.02 || d > 0.95) return;
      const s = body.feet.s.steps, hd = h.worldPos('head', V()); if (d > 0.2) { steps ??= s; assert.equal(s, steps, `${n}: he steps ${d.toFixed(2)} s after the ball`); }
      if (was) assert.ok(hd.distanceTo(was) < 0.05, `${n}: his head goes ${(hd.distanceTo(was) * 100).toFixed(0)} cm in a frame ${d.toFixed(2)} s after the ball`);
      was = hd;
    }, eye);
  }
});

test('blending: the way between two bats that differ by half a turn is chosen, not whichever is shorter; a curve\'s numbers come smoothly from its rows', () => {
  const a = new Quat(0, 0, 0, 1), b = new Quat().setFromAxisAngle(new Vec3(0, 0, 1), 3.0), mid = (way) => new Quat().slerpQuats(a, b, 0.5, way);
  const A = mid(1), B = mid(-1), ang = (q) => 2 * Math.atan2(q.z, q.w);
  assert.ok(Math.abs(ang(A) - 1.5) < 1e-6 && Math.abs(Math.abs(ang(B)) - (Math.PI - 1.5)) < 1e-6, `${ang(A)}, ${ang(B)}`);
  const R = [[0, 0], [1, 1], [2, 0]], out = [0, 0]; let was = 0;
  for (let t = -0.5; t < 2.5; t += 0.01) { curve(R, t, out); assert.ok(out[1] >= -0.001 && out[1] < 1.2 && Math.abs(out[1] - was) < 0.03, `${t}: ${out[1]}`); was = out[1]; }
  for (const T of [ARC.lift, ARC.thru]) for (const r of T) { const o = curve(T, r[0], new Array(8).fill(0)); r.forEach((v, i) => i && assert.ok(Math.abs(o[i] - v) < 1e-9)); }
});
