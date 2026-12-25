// The computer's batter reads your field (gaps.js, aiBatter.js chooseShot): what he makes of it is what the fielders
// really do, he hits into the gaps the surer the better he is at it, and he thinks twice about the man back on the rope.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3, makeRng } from '../src/physics/math.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { CONFIG } from '../src/config.js';
import { Fielding } from '../src/game/fielding.js';
import { FieldRead } from '../src/game/gaps.js';
import { chooseShot } from '../src/game/aiBatter.js';
import { YOUR_FIELDS } from '../src/game/fields.js';
import { field } from './aiBalance.js';

const D = Math.PI / 180;
const setField = (key, spinner = false) => { const L = new Fielding({ rng: makeRng(1), bowlerFields: false, spinner }); L.setField(key, {}); return L; };
const readOf = (key, spinner = false) => new FieldRead(setField(key, spinner).fielders);

// The runs really made off a ball hit along the ground that way (deg) at v m/s: played out by the fielders and the
// runners, a few times each.
const world = new PhysicsWorld(CONFIG, 3);
let clock = 0;
function played(key, deg, v, n = 5) {
  const rng = makeRng(deg + 200); let sum = 0;
  for (let k = 0; k < n; k++) {
    const dir = (deg + (k - (n - 1) / 2) * 1.6) * D, el = v < 15 ? -0.1 : -0.05;
    clock += 20; world.time = clock; world.removeBall(); world.resetWickets();
    world.launch({ pos: new Vec3(0.1, 0.4, -1.8), vel: new Vec3(Math.sin(dir) * Math.cos(el) * v, Math.sin(el) * v, -Math.cos(dir) * Math.cos(el) * v), spin: new Vec3() });
    world.ball.batted = true; world.ball.bouncesSinceBat = 0; world.drainEvents();
    const r = field(world, rng, 0.62, clock, 'medium', false, null, 0, { key });
    sum += r[0] === 'r' ? +r.slice(1) / n : 0;
  }
  return sum;
}

test('what he reads in the field is what the fielders do: a push for one to within a fifth of a run on average, a firm drive to within half of one', () => {
  for (const key of ['standard', 'spread']) {
    const read = readOf(key);
    for (const [v, most] of [[8.5, 0.2], [22, 0.3], [33, 0.5]]) {
      let e = 0, n = 0;
      for (let a = -120; a <= 120; a += 15) { e += Math.abs(read.runs(a * D, v, 0.05) - played(key, a, v)); n++; }
      assert.ok(e / n <= most, `${key} at ${v} m/s: ${(e / n).toFixed(2)} runs out on average`);
    }
  }
});

test('the men back on the rope, and how many there are', () => {
  const std = readOf('standard'), spread = readOf('spread'), attack = readOf('attack');
  assert.ok(std.out === 3 && spread.out === 5 && attack.out === 1, `${std.out} ${spread.out} ${attack.out}`);
  assert.equal(attack.back(-20 * D), 0, 'nobody straight in the attacking field');
  assert.equal(spread.back(-20 * D), 1, 'long-on is under it in the spread one');
  assert.ok(spread.back(-20 * D) > spread.back(0), 'and there is room between him and long-off');
  // (a direction and a full turn more are the same way)
  assert.equal(std.runs(0.3, 33), std.runs(0.3 + 2 * Math.PI, 33));
});

// A ball he drives, pushes or pulls, chosen n times against a field by a batter who reads it this well.
const BALLS = {
  drive: { length: 3.2, xb: 0.12, yb: 0.5, hitsStumps: false, speed: 36, expect: 0 },
  pull: { length: 9.5, xb: -0.2, yb: 1.0, hitsStumps: false, speed: 36, expect: 0 },
  push: { length: 6.2, xb: 0.05, yb: 0.75, hitsStumps: true, speed: 36, expect: 0 },
};
const V = { drive: 33, pull: 32, push: 8.5 }, TURN = { drive: (a) => 1.72 * a, pull: (a) => 1.37 * a - 0.12, push: (a) => 3.9 * a - 0.08 };
function chosen(kind, key, gaps, n = 1500, aggression = 0.7) {
  const men = key ? readOf(key) : null, rng = makeRng(77), skill = { ...CONFIG.ai.medium, gaps, mistakeRate: 0 };
  let runs = 0, up = 0, k = 0;
  for (let i = 0; i < n; i++) {
    const s = chooseShot({ ...BALLS[kind], men }, skill, aggression, rng);
    if ((s.push ? 'push' : s.type) !== kind) continue;
    k++;
    if (s.loft > 0.15) up++; else if (men) runs += men.runs(TURN[kind](s.ang), V[kind], 0.05);
  }
  return { runs: runs / Math.max(1, k - up), up: up / k, n: k };
}

test('he hits into the gaps, the surer the better he reads a field: more in his drives, pulls and pushes', () => {
  for (const kind of ['drive', 'pull', 'push']) {
    let blind = 0, half = 0, sharp = 0;
    for (const key of YOUR_FIELDS) { blind += chosen(kind, key, 0).runs; half += chosen(kind, key, 0.45).runs; sharp += chosen(kind, key, 0.9).runs; }
    const say = `${kind}: ${[blind, half, sharp].map((x) => (x / YOUR_FIELDS.length).toFixed(2)).join(' ')} runs`;
    // (a push for one goes for one nearly anywhere in front of the wicket: there is less in it)
    assert.ok(sharp > half && half > blind && sharp > blind * (kind === 'push' ? 1.04 : 1.12), say);
  }
});

test('a man back under it and he keeps it down more often; nobody back and he goes over the top more often than with no field to think of', () => {
  const none = chosen('drive', null, 0.45), attack = chosen('drive', 'attack', 0.45), spread = chosen('drive', 'spread', 0.45);
  assert.ok(spread.up < 0.7 * none.up, `spread ${spread.up.toFixed(2)}, no field ${none.up.toFixed(2)}`);
  assert.ok(attack.up > 0.9 * none.up, `attack ${attack.up.toFixed(2)}, no field ${none.up.toFixed(2)}`);
});

test('without a field he plays as he did: the same shots from the same dice', () => {
  const skill = CONFIG.ai.medium;
  for (const kind of Object.keys(BALLS)) for (let s = 1; s < 60; s++) {
    const a = chooseShot({ ...BALLS[kind] }, skill, 0.6, makeRng(s)), b = chooseShot({ ...BALLS[kind], men: null }, { ...skill, gaps: undefined }, 0.6, makeRng(s));
    assert.deepEqual(a, b);
  }
});
