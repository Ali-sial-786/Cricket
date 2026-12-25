// Early, late, where on the bat, by how much missed (src/game/timing.js), read from a bat swung like a
// pendulum at a ball coming in a straight line: told what was wrong, does it say so?
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SwingRecord, Coach, words, faultOf, spotOf, FIX, TIPS, TIMING } from '../src/game/timing.js';
import { Vec3, Quat, Pose, hypot3 } from '../src/physics/math.js';
import { BatGeometry } from '../src/physics/bat.js';

const G = new BatGeometry(), BLADE = { toeY: G.toeY, shoulderY: G.shoulderY, sweetY: G.sweetY, half: G.bladeHalf.x };
const HAND = { x: 0.05, y: 0.98, z: -1.2 }, X = new Vec3(1, 0, 0);
// A swing: lifted back 1.6 rad, held, down through straight at real time `down` and on to 1.4 rad: the angle by a smooth step
// (fastest half-way, which is straight down), `dur` s long.
const angle = (rt, down, dur = 0.24) => { const u = Math.min(1, Math.max(0, (rt - down) / dur + 0.5)); return -1.5 + 3 * (u * u * u * (u * (6 * u - 15) + 10)); };
const pose = (a, x = 0) => { const p = new Pose(); p.p.set(HAND.x + x, HAND.y, HAND.z); p.q.setFromAxisAngle(X, a); return p; };       // (+a: the toe forward, toward the bowler)
// The ball: past the hand's z at real time 1, at height y and x, v m/s.
const ball = (t, x = HAND.x, y = HAND.y + BLADE.sweetY, v = 30) => ({ x, y, z: HAND.z + (t - 1) * v });

function play({ down = 1, dur = 0.24, x = HAND.x, y = HAND.y + BLADE.sweetY, batX = 0, rate = 1, hz = 72, still = false, met = null } = {}) {
  const R = new SwingRecord(BLADE);
  for (let k = 0; k < hz * 1.5; k++) {
    const rt = k / hz, t = 1 + (rt - 1) * rate;                       // (rate: the game's clock against yours)
    const b = ball(1 + (rt - 1), x, y);                               // (as you see it: its speed by your clock)
    const live = b.z > -7 && b.z < 1 && (met == null || rt <= met);
    if (b.z < -7) continue;
    R.add(t, rt, pose(still ? 0.02 : angle(rt, down, dur), batX), live ? b : null);
  }
  return R;
}

test('the toe swings toward the bowler (the frame the rest is written in)', () => {
  const p = pose(0.5), toe = p.p.clone().add(new Vec3(0, G.toeY, 0).applyQuat(p.q));
  assert.ok(toe.z < HAND.z - 0.2 && toe.y < HAND.y);
});

test('missed: the bat there first is early, the ball there first is late, by how much in your own time', () => {
  for (const rate of [1, 0.85, 0.7]) {
    for (const off of [-0.09, -0.05, 0.05, 0.08]) {
      const r = play({ down: 1 + off, rate }).missed();
      assert.equal(r.when, off > 0 ? 'late' : 'early', `off ${off} at ${rate}`);
      assert.ok(Math.abs(r.late - off) < 0.012, `off ${off} at ${rate}: said ${r.late.toFixed(3)}`);
      assert.ok(r.gap < 0.05);
    }
  }
});

test('missed on time, but in the wrong place: which side, and how far', () => {
  const by = (o) => { const r = play(o).missed(); return [r.when, r.side, Math.round(r.gap * 100)]; };
  let [w, s, cm] = by({ batX: -0.2 }); assert.deepEqual([w, s], ['line', 'inside']); assert.ok(Math.abs(cm - 20) <= 1);
  [w, s, cm] = by({ batX: 0.25 }); assert.deepEqual([w, s], ['line', 'outside']); assert.ok(Math.abs(cm - 25) <= 1);
  // one that shoots along the ground, under the toe
  [w, s] = by({ y: HAND.y + BLADE.toeY - 0.16 }); assert.deepEqual([w, s], ['line', 'over']);
  // one over his hands
  [w, s] = by({ y: HAND.y + 0.35 }); assert.deepEqual([w, s], ['line', 'under']);
});

test('a bat held still is no swing: only which side it went by', () => {
  const r = play({ still: true, batX: -0.15 }).missed();
  assert.equal(r.when, 'push'); assert.equal(r.side, 'inside'); assert.ok(Math.abs(r.gap - 0.15) < 0.02);
  // (and the bat lifted out of the way is none either)
  const R = new SwingRecord(BLADE);
  for (let k = 60; k < 90; k++) { const rt = k / 72; R.add(rt, rt, pose(-1.5 * Math.min(1, Math.max(0, (rt - 0.85) / 0.2))), ball(rt)); }
  assert.equal(R.missed().when, 'push');
});

test('the way back up, or standing with the bat on the line of it, is never taken for the swing', () => {
  // on guard on the ball's line all along; the swing 0.07 s late
  const R = new SwingRecord(BLADE);
  for (let k = 0; k < 110; k++) {
    const rt = k / 72, up = Math.min(1, Math.max(0, (rt - 0.62) / 0.2)), a = rt < 0.9 ? -1.5 * up : angle(rt, 1.07), b = ball(rt);
    if (b.z > -7) R.add(rt, rt, pose(a), b.z < 1 ? b : null);
  }
  const r = R.missed();
  assert.equal(r.when, 'late'); assert.ok(Math.abs(r.late - 0.07) < 0.012, r.late.toFixed(3));
});

test('met: against the bat at its fastest, before it late, after it early, near enough on time', () => {
  const mid = { x: 0.01, y: BLADE.sweetY + 0.02, z: 0.05 };
  const at = (down) => play({ down, met: 1 }).met(1, mid);
  assert.equal(at(1).when, 'time'); assert.equal(at(1.015).when, 'time');
  const late = at(1.07), early = at(0.93);
  assert.equal(late.when, 'late'); assert.ok(Math.abs(late.late - 0.07) < 0.012); assert.ok(late.share < TIMING.full);
  assert.equal(early.when, 'early'); assert.ok(Math.abs(early.late + 0.07) < 0.012);
  assert.equal(at(1).spot, 'middle');
  // (in slow motion the same)
  const slow = play({ down: 1.07, met: 1, rate: 0.7 }).met(1, mid);
  assert.equal(slow.when, 'late'); assert.ok(Math.abs(slow.late - 0.07) < 0.012);
});

test('a push has a spot but no timing', () => {
  const r = play({ still: true, met: 1 }).met(1, { x: 0, y: BLADE.sweetY - 0.2, z: 0.05 });
  assert.equal(r.when, 'push'); assert.equal(r.spot, 'low'); assert.equal(words(r).what, 'Low on the bat');
});

test('where on the bat', () => {
  assert.equal(spotOf(0.1, 0), 'middle'); assert.equal(spotOf(-0.9, 0), 'edge'); assert.equal(spotOf(0, 0.2), 'high'); assert.equal(spotOf(0, -0.2), 'low');
});

test('an edge on the card is an edge in the game, whatever the level: the bat that plays the ball is wider than the one you see at easy and medium', async () => {
  const { BatGeometry, contactQuality } = await import('../src/physics/bat.js'), { CONFIG } = await import('../src/config.js');
  const S = play({ met: 1 }); let differ = 0;
  for (const level of ['easy', 'medium', 'hard']) {
    const a = CONFIG.difficulty[level].batAssist, bat = new BatGeometry({ ...CONFIG.bat, bladeWidth: CONFIG.bat.bladeWidth * a });
    for (let x = -0.09; x <= 0.09; x += 0.003) {
      if (Math.abs(x) > bat.bladeHalf.x) continue;
      const q = contactQuality(bat, { x, y: bat.sweetY, z: bat.faceZ }, { x: 0, y: 0, z: 1 }, 'blade'), r = S.met(1, { x, y: BLADE.sweetY, z: 0.05 }, bat.bladeHalf.x), old = S.met(1, { x, y: BLADE.sweetY, z: 0.05 });
      assert.equal(r.spot === 'edge', q.isEdge, `${level}, ${(x * 100).toFixed(1)} cm off the middle: ${q.quality.toFixed(2)} good, and the card says ${r.spot}`);
      if (q.quality > 0.85 && old.spot === 'edge') differ++;
    }
  }
  assert.ok(differ > 4, 'measured on the bat you see, balls out of the middle would be called edges');
});

test('the words: what it was, and what to do about it, short enough for the board', () => {
  const late = play({ down: 1.08 }).missed(), w = words(late);
  assert.match(w.what, /^Late by 0\.0[78] s$/); assert.equal(w.fix, FIX.late);
  assert.match(words(play({ batX: -0.2 }).missed()).what, /^Inside the line by 1[67] cm$/);
  const edge = play({ met: 1 }).met(1, { x: 0.072, y: BLADE.sweetY, z: 0.02 });
  assert.equal(words(edge, 'outside').what, 'Outside edge, on time'); assert.equal(faultOf(edge, 'outside'), 'inside'); assert.equal(faultOf(edge, 'inside'), 'outside');
  assert.equal(words(null).what, '');
  for (const s of [...Object.values(FIX), ...Object.values(TIPS)]) { assert.ok(s.length <= 66, s); assert.ok(!/  |\.$/.test(s), s); }
  for (const f in FIX) assert.ok(TIPS[f], f);
});

test('the coach speaks when the same thing keeps happening, not after every ball, and not twice running', () => {
  const C = new Coach(), said = (list) => list.map((f) => C.see(f)).filter(Boolean);
  assert.deepEqual(said(['late', '', 'early', 'late']), []);
  assert.deepEqual(said(['late']), ['late']);
  assert.deepEqual(said(['late', '', '', '']), [], 'told; it is getting better');
  assert.deepEqual(said(['low', 'low', 'late', 'low']), ['low']);
  const D = new Coach(), good = Array.from({ length: 7 }, () => D.see('', true)).filter(Boolean);
  assert.deepEqual(good, ['good']);
});

test('nothing on it, one sample, time standing still: no word, no error', () => {
  const R = new SwingRecord(BLADE);
  assert.equal(R.missed(), null);
  R.add(1, 1, pose(0), ball(1)); assert.equal(R.missed(), null);
  R.add(1, 1, pose(0), ball(1)); assert.equal(R.n, 1);
  assert.equal(R.met(1, { x: 0, y: BLADE.sweetY, z: 0 }).when, 'push');
  for (let i = 0; i < 400; i++) R.add(1 + i * 0.01, 1 + i * 0.01, pose(0.01 * i), null);
  assert.ok(R.n <= 96 && hypot3(R.s[R.n - 1].mx, 0, 0) >= 0);
  R.reset(); assert.equal(R.n, 0);
});
