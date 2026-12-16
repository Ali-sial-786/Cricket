// The yorker (REVIEW13: one every ball was unplayable). Your side: with the aim marker on, the fullest
// lengths are not exact (bowlingInput.js yorkerMiss) -- some come out low full tosses or over-pitched,
// more the faster you bowl them; a good length is still where the marker is. His side (aiBatter.js):
// he learns what you are bowling (sawLength), and once he expects the full one he sets up for it before
// it is bowled (premeditate): a stride out of his crease, so it is a full toss to him, or backed away to
// leg, so it is outside his off stump with room to hit it -- his pads out of line, his stumps open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRng, Vec3 } from '../src/physics/math.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { mapRelease, playerDelivery, yorkerMiss } from '../src/game/bowlingInput.js';
import { playerBowler } from '../src/game/bowlerTypes.js';
import { AIBatter, STANCE_FEET, AI_HOME } from '../src/game/aiBatter.js';
import { PITCH } from '../src/physics/pitch.js';
import { CONFIG } from '../src/config.js';

const rel = new Vec3(0.5, 2.05, -18.95);
const toward = (aim, speed) => {
  const el = CONFIG.bowling.neutralElevationDeg * Math.PI / 180, az = Math.atan2(aim.x - rel.x, aim.z - rel.z);
  return new Vec3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).scale(speed);
};
const lengths = (aimLen, handSpeed, n = 600, bowler = playerBowler('fast')) => {
  const rng = makeRng(5), aim = { x: 0, z: PITCH.battingStumpsZ - aimLen }, out = [];
  for (let i = 0; i < n; i++) out.push(mapRelease({ releasePos: rel, handVel: toward(aim, handSpeed), handAngVel: new Vec3(), aim, assist: true, bowler, choice: 'stock', rng }).length);
  return out;
};

test('aimed at the yorker, not every one lands: some low full tosses, some over-pitched, most still at the toes; faster is harder (the spinner lands it more often)', () => {
  const fast = lengths(1.0, 14), slow = lengths(1.0, 9, 600, playerBowler('offspin'));
  const share = (a, f) => a.filter(f).length / a.length;
  const ft = share(fast, (L) => L < 0.3), over = share(fast, (L) => L > 1.6), toes = share(fast, (L) => L >= 0.3 && L <= 1.6);
  const say = `at full pace: ${(100 * ft).toFixed(0)}% full tosses, ${(100 * over).toFixed(0)}% over-pitched, ${(100 * toes).toFixed(0)}% at the toes`;
  assert.ok(ft > 0.005 && ft < 0.12, say);
  assert.ok(over > 0.01 && over < 0.15, say);
  assert.ok(toes > 0.75, say);
  const sd = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };
  assert.ok(sd(slow) < 0.75 * sd(fast), `spread ${sd(slow).toFixed(2)} m slow, ${sd(fast).toFixed(2)} m fast`);
});

test('a good length, and anything without an rng (the marker tests), still pitches on the marker', () => {
  const good = lengths(6.5, 14, 200);
  assert.ok(good.every((L) => Math.abs(L - 6.5) < 0.1), `${Math.min(...good).toFixed(2)}..${Math.max(...good).toFixed(2)}`);
  assert.equal(yorkerMiss(1.0, 140, null), 0);
  assert.equal(yorkerMiss(3.0, 140, makeRng(1)), 0);
});

// A yorker on middle and leg at 140 km/h, read by the batter at release.
function yorker(ai, rng, type = 'fast') {
  const world = new PhysicsWorld(CONFIG, 1), aim = { x: -0.05, z: PITCH.battingStumpsZ - 1.0 };
  const d = playerDelivery({ releasePos: rel, handVel: toward(aim, type === 'fast' ? 14 : 9), handAngVel: new Vec3(), aim, assist: true, bowler: playerBowler(type), choice: type === 'fast' ? 'stock' : 'offbreak' });
  world.time = 1;
  world.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: 0, seamRandomScale: 0 });
  return ai.planDelivery(world.ball.clone(), 1, rng);
}

test('he learns what you bowl: each full one raises what he expects, a good length lowers it again; a new game he expects nothing', () => {
  const ai = new AIBatter();
  ai.setDifficulty('medium');
  assert.equal(ai.expect, 0);
  ai.sawLength(1.0); const one = ai.expect;
  ai.sawLength(0.8); ai.sawLength(1.2);
  assert.ok(one > 0.3 && ai.expect > 0.8, `${one.toFixed(2)} after one, ${ai.expect.toFixed(2)} after three`);
  ai.sawLength(6.5); ai.sawLength(7);
  assert.ok(ai.expect < 0.3, ai.expect.toFixed(2));
  ai.sawLength(-1);                                 // (a full toss is a yorker that missed: he is still looking for it)
  assert.ok(ai.expect > 0.4);
  ai.forget();
  assert.equal(ai.expect, 0);
});

test('expecting the yorker, he sets up for it before it is bowled -- a stride out, or backed away to leg with his pads out of line; not expecting it, never', () => {
  const ai = new AIBatter();
  ai.setDifficulty('medium'); ai.aggression = 0.5;
  const rng = makeRng(9), seen = { out: 0, away: 0, none: 0 };
  for (let i = 0; i < 120; i++) {
    ai.reset(); ai.expect = 0;
    const p = yorker(ai, rng);
    assert.equal(p.pre, null, 'a surprise yorker: no set-up');
  }
  for (let i = 0; i < 200; i++) {
    ai.reset(); ai.expect = 1;
    const p = yorker(ai, rng);
    seen[p.pre || 'none']++;
    if (p.pre === 'out' && p.shot.type !== 'leave') assert.ok(p.adv >= CONFIG.ai.fullBall.outM[0] - 1e-9 && ai.advanceAt(p.Tc) > 0.4, 'out of his crease as he meets it');
    if (p.pre === 'away' && p.shot.type !== 'leave') {
      // (backed away: his body and front pad to leg of where he stands, the ball outside them)
      assert.ok(ai.bodyAt(p.Tc).x < -0.6, `body at ${ai.bodyAt(p.Tc).x.toFixed(2)}`);
      if (p.feet) assert.ok(p.feet.L[0] < STANCE_FEET.L[0] - 0.1 && p.feet.L[0] < p.Cp.x - 0.3, `front foot ${p.feet.L[0].toFixed(2)}, the ball read at ${p.Cp.x.toFixed(2)}`);
      const pad = ai.padAt(p.Tc, { x: 0, z: 0, halfX: 0, front: 0, back: 0 });
      assert.ok(pad.x + pad.halfX < -0.12, `pad to ${(pad.x + pad.halfX).toFixed(2)}: clear of the stumps' line`);
    }
  }
  const say = JSON.stringify(seen);
  assert.ok(seen.out > 30 && seen.away > 30, say);
  assert.ok(seen.none > 30, `not every time: ${say}`);
});

test('to the off-spinner (REVIEW14) the set-ups are his own: down the pitch to drive it, or shuffled across to off to work it to leg -- never backing away or a stride out as to the quick', () => {
  const ai = new AIBatter();
  ai.setDifficulty('medium'); ai.aggression = 0.5;
  const rng = makeRng(13), seen = { charge: 0, across: 0, none: 0 };
  for (let i = 0; i < 200; i++) {
    ai.reset(); ai.expect = 1;
    const p = yorker(ai, rng, 'offspin');
    assert.ok(p.pre !== 'out' && p.pre !== 'away', p.pre);
    seen[p.pre || 'none']++;
    if (p.pre === 'charge' && p.shot.type !== 'leave') assert.ok(p.shot.type === 'drive' && p.shot.charge && ai.advanceAt(p.Tc) > 0.8, 'down the pitch, driving');
    if (p.pre === 'across' && p.shot.type !== 'leave') assert.ok(p.shot.type === 'flick' && ai.bodyAt(p.Tc).x > AI_HOME.x + 0.15, `across to off: body at ${ai.bodyAt(p.Tc).x.toFixed(2)}, ${p.shot.type}`);
  }
  const say = JSON.stringify(seen);
  assert.ok(seen.charge > 30 && seen.across > 20 && seen.none > 30, say);
});
