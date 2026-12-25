// The pitches (src/game/pitches.js; DECISIONS PT1-PT4): what each does to a ball, that the good one is the game's own
// numbers and comes back untouched, how they wear, which one is on when, and that the bowlers use them sensibly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { Vec3, makeRng } from '../src/physics/math.js';
import { BallState } from '../src/physics/ball.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { machineDelivery } from '../src/physics/bowlingMachine.js';
import { predict, crossingAtZ } from '../src/physics/trajectory.js';
import { PITCHES, PITCH_KEYS, DAYS, layPitch, layFor, pitchFor, pitchLine, pitchLook, strip, wearOf, lengthOn, lineOn } from '../src/game/pitches.js';
import { newCup, pitchOf } from '../src/game/cup.js';
import { AIBowler, BOWLER_TYPES } from '../src/game/aiBowler.js';

const own = JSON.stringify(CONFIG.surfaces);
test.afterEach(() => { layPitch('balanced'); });

// One ball as the machine bowls it: its height at the batter (1.2 m out) and the stumps, when it gets there, the turn off the pitch.
function ball(s) {
  const d = machineDelivery(s), b = new BallState();
  b.pos.copy(d.releasePos); b.vel.copy(d.vel); b.spin.copy(d.spin); b.swing = d.swing; b.seamDeg = d.seamDeg; b.seamRandomScale = 0; b.active = true;
  const p = predict(b, { maxTime: 2.5, sampleEvery: 1 / 240, stop: (x) => x.pos.z > 3 || x.bounces > 1 }), a = crossingAtZ(p, -1.2), z = crossingAtZ(p, 0);
  return { y: a.y, top: z.y, t: a.t, turn: p.bounces[0].deviationDeg, left: p.bounces[0].speedOut / p.bounces[0].speedIn };
}
const QUICK = { paceKmh: 142, length: 6.6, line: 0.1 }, OFF = { paceKmh: 85, length: 4.8, line: 0.2, spinType: 'off', spinAmount: 0.8 };

test('the good pitch is the game\'s own numbers, and they come back after any other', () => {
  layPitch('balanced', 1); assert.equal(JSON.stringify(CONFIG.surfaces), own);
  for (const k of PITCH_KEYS) { layPitch(k, 0.7); layPitch('balanced'); assert.equal(JSON.stringify(CONFIG.surfaces), own, `after ${k}`); }
  layPitch('nothing like it'); assert.equal(JSON.stringify(CONFIG.surfaces), own);
  assert.equal(lengthOn(6.6), 6.6); assert.equal(lineOn(0.2, 'off', 0.8), 0.2);
});

test('hard climbs, slow stops, dry turns more and more, green seams', () => {
  const at = (k, w, s) => { layPitch(k, w); return ball(s); };
  const good = at('balanced', 0, QUICK), hard = at('hard', 0, QUICK), slow = at('slow', 0.5, QUICK);
  assert.ok(hard.top > good.top + 0.07 && hard.left > good.left, `hard: ${hard.top.toFixed(2)} m at the stumps, good ${good.top.toFixed(2)}`);
  assert.ok(slow.top < good.top - 0.06 && slow.left < good.left - 0.04 && slow.t > good.t + 0.006, `slow: ${slow.top.toFixed(2)} m, ${(1000 * (slow.t - good.t)).toFixed(0)} ms later`);
  const turn = (k, w) => Math.abs(at(k, w, OFF).turn), t0 = turn('balanced', 0);
  assert.ok(turn('dry', 0) > 1.2 * t0 && turn('dry', 1) > 1.7 * t0 && turn('green', 0) < t0, `off-break: good ${t0.toFixed(1)}°, dry ${turn('dry', 0).toFixed(1)}° new, ${turn('dry', 1).toFixed(1)}° worn, green ${turn('green', 0).toFixed(1)}°`);
  layPitch('green', 0); const seam = CONFIG.surfaces.seamRandomDeg; layPitch('green', 1);
  assert.ok(seam > 2 * JSON.parse(own).seamRandomDeg && CONFIG.surfaces.seamRandomDeg < 0.7 * seam, 'green: seams most when new');
});

// n balls of a kind really bowled: how each came off the pitch.
function bowled(k, w, n, s = QUICK, seed = 5) {
  layPitch(k, w);
  const world = new PhysicsWorld(CONFIG, seed), kept = [];
  for (let i = 0; i < n; i++) {
    const d = machineDelivery(s); world.time = i * 5; world.removeBall(); world.resetWickets(); world.drainEvents();
    world.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: d.seamDeg });
    for (let t = 0; t < 0.6; t += 1 / 60) { world.advanceTo(i * 5 + t); const b = world.drainEvents().find((e) => e.type === 'bounce'); if (b) { kept.push(b.kept); break; } }
  }
  return kept;
}
test('only a dry pitch is uneven: worn, one ball in six or so keeps low, new hardly any', () => {
  for (const k of ['balanced', 'green', 'hard', 'slow']) assert.ok(bowled(k, 1, 40).every((x) => x === 1), k);
  const low = (w) => bowled('dry', w, 600).filter((x) => x < 0.9).length / 600;
  const old = low(1), fresh = low(0);
  assert.ok(old > 0.1 && old < 0.25 && fresh < 0.04, `kept low: ${(100 * fresh).toFixed(0)}% new, ${(100 * old).toFixed(0)}% worn`);
});

test('how worn: a match goes from new to worn over both innings, a chase is the second half', () => {
  const s = (pitch, legal) => ({ pitch, innings: { legal, ballsLimit: 30 } });
  assert.deepEqual([wearOf(s(strip('dry', 0, 0.5), 0)), wearOf(s(strip('dry', 0, 0.5), 30)), wearOf(s(strip('dry', 0.5, 0.5), 0)), wearOf(s(strip('dry', 0.5, 0.5), 30))], [0, 0.5, 0.5, 1]);
  assert.equal(wearOf(null), 0); assert.equal(wearOf({ pitch: strip('dry', 0.5), innings: null }), 0.5);
  layFor(s(strip('dry', 0, 0.5), 0)); const early = CONFIG.surfaces.spinTurnScale;
  layFor(s(strip('dry', 0.5, 0.5), 30)); assert.ok(CONFIG.surfaces.spinTurnScale > 1.3 * early);
  layFor({}); assert.equal(JSON.stringify(CONFIG.surfaces), own, 'a session that says nothing: the good one');
  assert.equal(pitchLine('dry', 0), 'Dry pitch: it will turn more and more'); assert.match(pitchLine('dry', 0.6), /keep low/);
});

test('which one: picked in Settings, or each in turn from a good one; a cup goes over all five, the final on a good one', () => {
  assert.equal(pitchFor('green', 3), 'green'); assert.equal(pitchFor('surprise', 0), 'balanced');
  assert.deepEqual(new Set([0, 1, 2, 3, 4].map((n) => pitchFor('surprise', n))), new Set(PITCH_KEYS)); assert.equal(DAYS.length, PITCH_KEYS.length);
  const firsts = new Set();
  for (let seed = 1; seed < 60; seed++) {
    const cup = newCup({ seed }), all = [0, 1, 2, 3, 4].map((r) => pitchOf(cup, r));
    assert.equal(new Set(all).size, 5); assert.equal(all[4], 'balanced'); firsts.add(all[0]);
    assert.deepEqual(all, [0, 1, 2, 3, 4].map((r) => pitchOf(JSON.parse(JSON.stringify(cup)), r)));
  }
  assert.equal(firsts.size, 4, 'any of the four may come first');
});

test('the bowlers use it: a bouncer about head high on any pitch, a spinner who starts it wider the more it turns', () => {
  for (const k of PITCH_KEYS) for (const w of [0, 1]) {
    layPitch(k, w);
    const y = ball({ paceKmh: 142, line: 0, length: lengthOn(BOWLER_TYPES.fast.deliveries.find((d) => d.name === 'bouncer').length) }).y;
    assert.ok(y > 1.45 && y < 1.78, `${k}${w ? ' worn' : ''}: a bouncer ${y.toFixed(2)} m high at the batter`);
  }
  // (the same bowler, the same dice)
  const line = (k, w) => { layPitch(k, w); const b = new AIBowler('medium', makeRng(4)); let s = 0, n = 0; for (let i = 0; i < 300; i++) { const d = b.next({ legal: i % 30, ballsLimit: 30, ballsLeft: 30 - (i % 30), log: [] }); if (d.spinType === 'off') { s += d.line; n++; } } return s / n; };
  assert.ok(line('dry', 1) > line('balanced', 0) + 0.04);
});

test('each looks like what it is: grass on the green one, open cracks and dust on the dry one, all of it growing with use', () => {
  const L = (k, w = 0) => pitchLook(k, w);
  // (the good one, new, is the picture as it is painted)
  assert.deepEqual(L('balanced'), { grass: 0, cracks: 1, dust: 0, shine: 0, clay: [1, 1, 1] }); assert.deepEqual(L('nonsense'), L('balanced'));
  const seen = new Set(PITCH_KEYS.map((k) => JSON.stringify(L(k)))); assert.equal(seen.size, PITCH_KEYS.length);
  for (const k of PITCH_KEYS) {
    for (const w of [0, 0.5, 1]) for (const v of [L(k, w).grass, L(k, w).dust, L(k, w).shine]) assert.ok(v >= 0 && v <= 1, k);
    assert.ok(L(k, 1).cracks > L(k).cracks, `${k} cracks`); assert.ok(L(k, 1).grass <= L(k).grass && L(k, 1).dust >= L(k).dust, k); assert.deepEqual(L(k, 2), L(k, 1));
    if (k !== 'green') assert.ok(L('green', 1).grass > 2 * L(k).grass); if (k !== 'dry') { assert.ok(L('dry').cracks > L(k, 1).cracks); assert.ok(L('dry').dust > L(k, 1).dust); }
    if (k !== 'hard') assert.equal(L(k).shine, 0);
  }
});

test('a captain knows a pitch: first use of a dry or a slow one, a bowl on a green one', () => {
  assert.ok(PITCHES.dry.bat >= 0.75 && PITCHES.slow.bat >= 0.7 && PITCHES.green.bat <= 0.25 && PITCHES.balanced.bat === 0.5);
});
void Vec3;
