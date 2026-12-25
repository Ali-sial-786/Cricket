// The computer's batter sweeps the spinner (aiBatter.js sweeps): when he does, what your field has to say to it, where the
// ball goes, and what a keeper standing up can and cannot get to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3, makeRng } from '../src/physics/math.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { predict } from '../src/physics/trajectory.js';
import { machineDelivery } from '../src/physics/bowlingMachine.js';
import { CONFIG } from '../src/config.js';
import { Fielding } from '../src/game/fielding.js';
import { FieldRead } from '../src/game/gaps.js';
import { AIBatter, chooseShot } from '../src/game/aiBatter.js';

const D = Math.PI / 180;
const readOf = (key) => { const L = new Fielding({ rng: makeRng(1), bowlerFields: false, spinner: true }); L.setField(key, {}); return new FieldRead(L.fielders); };

// How often he sweeps a ball like this one, and how many of those he slogs.
const BALL = { length: 4.5, xb: 0, yb: 0.55, hitsStumps: true, speed: 23, expect: 0 };
function share(over = {}, { level = 'medium', aggression = 0.6, key = null, n = 6000 } = {}) {
  const men = key ? readOf(key) : null, rng = makeRng(41); let sweep = 0, slog = 0;
  for (let i = 0; i < n; i++) { const s = chooseShot({ ...BALL, ...over, men }, CONFIG.ai[level], aggression, rng); if (s.type === 'sweep') { sweep++; if (s.slog) slog++; } }
  return { sweep: sweep / n, slog: slog / Math.max(1, sweep) };
}

test('a spinner\'s good-length ball he sweeps now and then: the better he is, and the more he goes for it, the more often', () => {
  const [easy, medium, hard] = ['easy', 'medium', 'hard'].map((level) => share({}, { level }).sweep), say = `${easy.toFixed(3)} ${medium.toFixed(3)} ${hard.toFixed(3)}`;
  assert.ok(easy > 0.02 && medium > 1.4 * easy && hard > 1.1 * medium && hard < 0.4, say);
  assert.ok(share({}, { aggression: 0.9 }).sweep > 1.4 * share({}, { aggression: 0.35 }).sweep);
  assert.ok(share({}, { aggression: 0.9 }).slog > 1.5 * share({}, { aggression: 0.35 }).slog, 'and the more of them go up over midwicket');
});

test('never a quick bowler\'s, nor one that is short, right up to him, wide of off stump or climbing', () => {
  for (const [what, over] of [['quick', { speed: 33 }], ['short', { length: 6.5 }], ['a yorker', { length: 1.2 }], ['a full one', { length: 3.2 }], ['wide', { xb: 0.5 }], ['down the leg side', { xb: -0.5 }], ['climbing', { yb: 1.1 }], ['on his way down the pitch', { pre: 'charge' }]])
    assert.equal(share(over, { level: 'hard', aggression: 0.9, n: 1500 }).sweep, 0, what);
});

test('your field has a say in it: men back on the leg side and he keeps it down', () => {
  const open = share({}, { level: 'hard', aggression: 0.8, key: 'attack' }), shut = share({}, { level: 'hard', aggression: 0.8, key: 'spread' });
  assert.ok(shut.slog < 0.6 * open.slog, `slogged with the leg side open ${open.slog.toFixed(2)}, men back ${shut.slog.toFixed(2)}`);
});

// The ball off a stroke played just as he means to: where it goes (deg from straight: - to leg) and how high it gets.
function hit(seed, slog) {
  const world = new PhysicsWorld(CONFIG, seed), ai = new AIBatter(), rng = makeRng(seed), j = (a, b) => a + (b - a) * rng();
  ai.setDifficulty('hard'); ai.aggression = 0.8;
  ai.skill = { ...ai.skill, posSigma: 0, timingSigma: 0, err: 0, miscue: 0, mistakeRate: 0, sweep: 99 };
  world.addBat('ai', ai, undefined, 1);
  const d = machineDelivery({ paceKmh: j(78, 90), length: j(3.8, 5.2), line: j(-0.25, 0.25) }, null);
  world.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: d.seamDeg, seamRandomScale: 0 });
  let k = 0, plan;
  do plan = ai.planDelivery(world.ball.clone(), 0, makeRng(seed * 7919 + ++k)); while (k < 60 && (plan.shot.type !== 'sweep' || !!plan.shot.slog !== slog));
  if (plan.shot.type !== 'sweep' || !!plan.shot.slog !== slog) return null;
  let bounced = false;
  for (let t = 0; t < 1.6; t += 1 / 120) {
    world.advanceTo(t);
    for (const e of world.drainEvents()) {
      if (e.type === 'bounce' && !bounced) { bounced = true; ai.adjust(world.ball.clone(), world.time); }
      if (e.type === 'bat') { const v = world.ball.vel; return { dir: Math.atan2(v.x, -v.z) / D, up: Math.atan2(v.y, Math.hypot(v.x, v.z)) / D, v: v.length() }; }
    }
  }
  return { missed: true };
}

test('played as he means it: a sweep goes along the ground behind square on the leg side, a slog sweep up over midwicket', () => {
  for (const slog of [false, true]) {
    let n = 0, good = 0, seen = [];
    for (let seed = 1; seed <= 24; seed++) {
      const r = hit(seed, slog); if (!r) continue; n++;
      const ok = !r.missed && (slog ? r.dir > -100 && r.dir < -35 && r.up > 12 && r.v > 18 : r.dir > -165 && r.dir < -75 && r.up < 14);
      if (ok) good++; seen.push(r.missed ? 'missed' : `${r.dir.toFixed(0)}/${r.up.toFixed(0)}`);
    }
    assert.ok(n >= 20 && good >= 0.8 * n, `${slog ? 'slog sweep' : 'sweep'}: ${good} of ${n}: ${seen.join(' ')}`);
  }
});

test('up at the stumps the keeper and his slip take the edge that comes to them, not a sweep two metres away a sixth of a second off the bat', () => {
  const off = (to, v, up) => {
    const world = new PhysicsWorld(CONFIG, 5), from = new Vec3(0.1, 0.5, -2.2), L = new Fielding({ rng: makeRng(5), spinner: true, bowlerFields: false });
    const k = L.fielders.find((f) => f.keeper).pos, d = { x: k.x + to - from.x, z: k.z - from.z }, m = Math.hypot(d.x, d.z);
    world.launch({ pos: from, vel: new Vec3(d.x / m * v, up, d.z / m * v), spin: new Vec3() });
    world.ball.batted = true; world.ball.bouncesSinceBat = 0; world.drainEvents();
    L.onHit(world.ball, 0, predict(world.ball, { maxTime: 10 }));
    const p = L.plan, f = p && p.airborne && L.fielders[p.fi];
    return f && (f.keeper || f.cordon) ? f.name : null;
  };
  assert.ok(off(0.1, 12, 1.6) === 'keeper' && off(-0.7, 14, 1.6) === 'keeper' && off(1.1, 16, 1.6) === 'slip', 'an edge on to either of them is his');
  for (const [side, v] of [[-2, 16], [-1.6, 20], [-1.2, 24], [2.2, 24]]) assert.equal(off(side, v, 1.6), null, `${side} m from the keeper at ${v} m/s`);
});
