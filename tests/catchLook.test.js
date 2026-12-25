// A monitor's view of a catch (src/game/catchLook.js): over whole sets of practice balls, the ball and the place it is taken are in
// the picture when they are wanted, and the view never whips round.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CatchLook, LOOK } from '../src/game/catchLook.js';
import { practiceSet, practiceBall, drillKinds, seeded, CONTACT, SET_BALLS } from '../src/game/catchPractice.js';
import { sampleAt } from '../src/game/catching.js';
import { predict } from '../src/physics/trajectory.js';
import { BallState } from '../src/physics/ball.js';
import { CONFIG } from '../src/config.js';

const C = CONFIG.catching, HALF = [Math.tan(35 * Math.PI / 180) * 16 / 9, Math.tan(35 * Math.PI / 180)], HZ = 60;
// Where a point is in the picture: across, up (1: its edge), or null behind you.
function seen(L, eye, p) {
  const f = L.f, h = Math.hypot(f[0], f[2]), rx = -f[2] / h, rz = f[0] / h, d = [p.x - eye.x, p.y - eye.y, p.z - eye.z];
  const z = d[0] * f[0] + d[1] * f[1] + d[2] * f[2]; if (z < 0.02) return null;
  return [(d[0] * rx + d[2] * rz) / z / HALF[0] / L.zoom, (d[0] * -f[1] * rz + d[1] * h + d[2] * f[1] * rx) / z / HALF[1] / L.zoom];
}
const inside = (q, m = 1) => !!q && Math.abs(q[0]) <= m && Math.abs(q[1]) <= m;

// One ball as it is played: the time scales of catching.js, the look from the bat on. Returns what was in the picture, frame by frame.
function watch(b, { cut = false } = {}) {
  const st = new BallState(); st.pos.set(b.swing.from.x, b.swing.from.y, b.swing.from.z); st.vel.set(b.vel.x, b.vel.y, b.vel.z); st.batted = true;
  const S = predict(st, { maxTime: b.spec.tArrive + 0.1, h: 1 / 240, sampleEvery: 1 / 240 }).samples, eye = { x: b.stand.x, y: 1.62, z: b.stand.z }, L = new CatchLook(), out = [];
  const T = b.spec.tArrive, sky = b.spec.kind === 'sky'; let t = 0, first = true;
  if (cut) { t = b.spec.tStart; L.set(b.spec.face.x, -0.02, b.spec.face.z); } else L.set(CONTACT.x - eye.x, -0.4, CONTACT.z - eye.z);
  while (t < T) {
    const p = sampleAt(S, t), f0 = [...L.f];
    L.update(cut && first ? 0 : 1 / HZ, eye, p, b.spec, T - t, HALF);
    const turn = Math.acos(Math.min(1, f0[0] * L.f[0] + f0[1] * L.f[1] + f0[2] * L.f[2])) * 180 / Math.PI * HZ;
    out.push({ t, left: T - t, ball: seen(L, eye, p), take: seen(L, eye, b.spec), turn: first && cut ? 0 : turn }); first = false;
    const scale = t < b.spec.tStart ? 1 : sky ? (T - t < C.deepAt ? C.deepScale : C.skyScale) : C.slowMo;
    t += scale / HZ;
  }
  return out;
}
const balls = [];
for (let seed = 1; seed <= 6; seed++) for (const level of ['easy', 'medium', 'hard']) {
  const rng = seeded(seed * 77);
  for (const k of drillKinds('mixed', SET_BALLS, rng)) balls.push({ ...practiceBall(rng, k, level, 1.62, C, C.deskUp), level });
}

test('a high one is taken above your eyes on a monitor, a flat one where it always was', () => {
  for (const b of balls) if (b.kind !== 'ring') assert.ok(b.spec.y >= 1.62 + C.deskUp - 0.11 && b.spec.y <= 1.62 + C.reachUp, `${b.kind} at ${b.spec.y.toFixed(2)}`);
  const a = practiceSet(5, 'mixed', 'medium'), r = seeded(5), c = drillKinds('mixed', SET_BALLS, r).map((k) => practiceBall(r, k, 'medium', 1.62, C, null));
  assert.deepEqual(a.map((x) => x.vel), c.map((x) => x.vel), 'without it nothing changes');
});

test('as it gets to you, the ball and the take are both in the picture', () => {
  for (const b of balls) for (const cut of [false, true]) {
    const W = watch(b, { cut }), late = W.filter((w) => w.left < 0.22), tag = `${b.level} ${b.kind}${b.over ? ' over' : ''}${b.wide ? ` wide ${b.wide.toFixed(2)}` : ''} at ${b.spec.y.toFixed(2)}${cut ? ' cut' : ''}`;
    const bad = late.filter((w) => !inside(w.take, 0.97));
    assert.ok(bad.length <= late.length * 0.1, `${tag}: the take out of the picture ${bad.length} of ${late.length} frames, ${JSON.stringify(late[0].take)}`);
    const lost = W.filter((w) => w.t > 0.25 && !inside(w.ball, 1));
    assert.ok(lost.length <= W.length * 0.1, `${tag}: the ball out of the picture ${lost.length} of ${W.length} frames`);
  }
});

test('the view follows, it does not whip round', () => {
  for (const b of balls) {
    const W = watch(b), most = Math.max(...W.map((w) => w.turn));
    assert.ok(most < (b.over ? 260 : 170), `${b.level} ${b.kind}${b.over ? ' over' : ''}: ${most.toFixed(0)} deg/s`);
  }
});

test('it stays where it is without a ball, looks no steeper than it may, and is there at once when it is cut to', () => {
  const L = new CatchLook().set(0, 0, -2), eye = { x: 0, y: 1.62, z: 0 };
  for (let i = 0; i < 30; i++) L.update(1 / 60, eye, null, null, 1, HALF);
  assert.deepEqual(L.f, [0, 0, -1]);
  L.update(0, eye, { x: 0, y: 30, z: -0.5 }, null, 3, HALF);
  assert.ok(L.f[1] <= LOOK.top + 1e-9 && L.f[1] > 0.7);
  L.set(0, 0, -1).update(0, eye, { x: 20, y: 1, z: -2 }, null, 3, HALF);
  const s = seen(L, eye, { x: 20, y: 1, z: -2 });
  assert.ok(s && Math.abs(s[0]) <= LOOK.near[0] + 0.02 && Math.abs(L.f[0] ** 2 + L.f[1] ** 2 + L.f[2] ** 2 - 1) < 1e-9);
});
