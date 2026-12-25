// The cup, won (src/game/trophy.js and the 'champions' beat of ceremony.js): a cup you can take by its handles or by its
// stem and lift over your head, that never slips out of your hands and goes back on its stand when you let go; ten men
// round it clear of you; everything put away afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 10 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
const { Trophy, cupGeometry, heldAt, STAND_H, AT } = await import('../src/game/trophy.js');
const { BEATS, SPOTS, beatPlan } = await import('../src/game/ceremony.js');

const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m || ''} ${a} is not ${b} +- ${e}`);
const SPOT = SPOTS.toss, EYE = 1.6;
function stage({ xr = true } = {}) {
  const men = Array.from({ length: 11 }, () => ({ visible: false, x: 0, z: 0, keeper: false, cut() {}, place(x, z, f) { Object.assign(this, { x, z, f }); }, update(dt, st) { this.st = st; } }));
  const hand = () => ({ connected: false, seen: true, gripPose: { p: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 } }, pulses: 0, pulse() { this.pulses++; } });
  const g = { scene: new THREE.Scene(), fieldView: { actors: men }, input: { xr, left: hand(), right: hand(), headPose: { p: { x: SPOT.x, y: EYE, z: SPOT.z }, q: { x: 0, y: 0, z: 0, w: 1 } } }, eye: { p: new THREE.Vector3(SPOT.x, EYE, SPOT.z) } };
  const T = new Trophy(g); let ups = 0; T.start(SPOT);
  const step = (n = 1) => { for (let i = 0; i < n; i++) T.update(1 / 72, {}, () => { ups++; }); };
  // a hand's palm put at: side (m to your right of the cup's stand), up (y), on (m further from you)
  const put = (c, side, y, on = 0) => {
    const P = T.place, x = P.x - P.dz * side + P.dx * on, z = P.z + P.dx * side + P.dz * on; c.connected = true;
    c.gripPose.p = { x, y: y - 0.02, z: z + 0.06 };                // (catchHands.js HOLD: the palm is 2 cm up and 6 cm on from the controller, held level facing -Z)
  };
  return { g, T, men, step, put, ups: () => ups };
}

test('the cup: on its foot, two handles you can get a hand round, one mesh', () => {
  const g = cupGeometry(); g.computeBoundingBox(); const b = g.boundingBox;
  near(b.min.y, 0, 1e-6); assert.ok(b.max.y > 0.38 && b.max.y < 0.46, `${b.max.y} m tall`);
  near(b.max.x, -b.min.x, 1e-3, 'the same on both sides'); assert.ok(b.max.x > 0.17 && b.max.x < 0.21);
  // no gap between the wooden base and the gold foot: something at every height
  const P = g.attributes.position, ys = Array.from({ length: P.count }, (_, i) => P.getY(i)).sort((a, c) => a - c);
  assert.ok(ys.some((y) => Math.abs(y - 0.055) < 1e-6)); assert.ok(g.attributes.color.count === P.count);
});

test('held in two hands it hangs between them by its handles; in one, by its stem', () => {
  const o = heldAt({ x: -0.18, y: 1.5, z: 2 }, { x: 0.18, y: 1.5, z: 2 }, {});
  near(o.x, 0, 1e-9); near(o.z, 2, 1e-9); near(o.y, 1.5 - 0.325, 1e-9); near(o.roll, 0, 1e-9); near(o.yaw, 0, 1e-9);
  assert.ok(heldAt({ x: -0.18, y: 1.4, z: 0 }, { x: 0.18, y: 1.6, z: 0 }).roll > 0.3, 'tipped with the higher hand');
  assert.ok(Math.abs(heldAt({ x: 0, y: 1, z: 0 }, { x: 0.02, y: 1.6, z: 0 }).roll) <= 0.6 + 1e-9, 'never on its side');
  const s = heldAt(null, { x: 1, y: 1.2, z: 3 }); near(s.x, 1, 1e-9); near(s.y, 1.07, 1e-9); assert.equal(s.yaw, null);
});

test('in the headset: yours once a hand is on it, with you wherever it goes, up over your head once, back on its stand let go', () => {
  const { g, T, step, put, ups } = stage(), { left: L, right: R } = g.input;
  step(100); near(T.at.y, STAND_H, 1e-9, 'it waits on its stand'); near(Math.hypot(T.at.x - SPOT.x, T.at.z - SPOT.z), AT, 1e-9);
  put(L, -0.6, 1.2); put(R, 0.6, 1.2); step(10); assert.deepEqual(T.hands, [null, null], 'hands out wide: not yours yet');
  put(L, -0.2, STAND_H + 0.3); put(R, 0.2, STAND_H + 0.3); step(30);
  assert.ok(T.hands[0] && T.hands[1]); assert.equal(L.pulses, 1); assert.equal(R.pulses, 1);
  // up and about, as fast as an arm goes (3.5 m/s): the handles stay in the palms, and nothing is lost on the way
  let y = STAND_H + 0.3;
  for (; y < 1.95; y += 3.5 / 72) { put(L, -0.2, y, -0.2 * (y - 1.24)); put(R, 0.2, y, -0.2 * (y - 1.24)); step(1); assert.ok(T.hands[0] && T.hands[1], `kept at ${y.toFixed(2)} m`); near(T.at.y + 0.325, y, 0.03, 'its handles in your hands'); }
  assert.equal(ups(), 1, 'over your head'); step(40); assert.equal(ups(), 1, 'once');
  L.connected = false; step(30); near(T.at.y + 0.13, y - 3.5 / 72, 0.02, 'one hand: by the stem');
  R.connected = false; step(200); near(T.at.y, STAND_H, 0.01, 'let go: back on its stand'); near(T.at.x, T.place.x, 0.01);
});

test('on a monitor it comes up to you by itself', () => {
  const { T, step, ups } = stage({ xr: false });
  step(72); near(T.at.y, STAND_H, 1e-9); step(72 * 3); assert.equal(ups(), 1); assert.ok(T.at.y + 0.42 > EYE && T.at.y < EYE, 'in the middle of the picture');
});

test('your side: ten men round it, arms up or clapping, none in your face or in another\'s, all put away after', () => {
  const { T, men, step } = stage(); step(5);
  const on = men.filter((m) => m.visible); assert.equal(on.length, 10);
  for (const m of on) {
    assert.ok(Math.hypot(m.x - SPOT.x, m.z - SPOT.z) > 1.5, 'clear of you');
    near(Math.sin(m.f - Math.atan2(T.place.x - m.x, T.place.z - m.z)), 0, 1e-9, 'facing the cup');
    assert.ok(m.st.state === 'celebrate' || m.st.huddle === 2);
    for (const o of on) if (o !== m) assert.ok(Math.hypot(m.x - o.x, m.z - o.z) > 0.75, 'room for each');
  }
  T.stop(); assert.ok(men.every((m) => !m.visible)); assert.equal(T.group.visible, false); assert.equal(T.on, false); step(3);
});

test('the beat: set out in the dark, cleared away in the dark, and it waits for you to lift it', () => {
  const S = beatPlan(BEATS.champions, 'on', {}).steps, at = (cue, k = 0) => S.filter((s) => s.cue === cue)[k];
  assert.ok(at('fade').out && at('podium').t >= at('fade').t + at('fade').out - 1e-9 && at('fade', 1).in && at('fade', 1).t > at('podium').t);
  assert.ok(at('fade', 2).out && at('clear').t >= at('fade', 2).t + at('fade', 2).out - 1e-9 && at('fade', 3).in);
  assert.equal(at('wait').for, 'cup'); assert.ok(BEATS.champions.hold && BEATS.champions.yours);
  const short = beatPlan(BEATS.champions, 'short', {}); assert.ok(short.dur > 2 && short.dur < 4); assert.ok(!short.steps.some((s) => s.cue === 'podium' || s.cue === 'fade'), 'cards only: no scene');
});
