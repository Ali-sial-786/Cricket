import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vec3, makeRng } from '../src/physics/math.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { predict } from '../src/physics/trajectory.js';
import { Fielding, FIELD, stopTime } from '../src/game/fielding.js';
import { reaches } from '../src/game/diving.js';
import { CONFIG } from '../src/config.js';

// Launch a "hit" ball from the batter toward (dirX, dirZ) and play it out.
function play({ toward, speed, elev, catchSkill = 1, seed = 5 }) {
  const world = new PhysicsWorld();
  const from = new Vec3(0, 0.8, -1.6);
  const d = new Vec3(toward.x - from.x, 0, toward.z - from.z).normalize();
  const vel = new Vec3(d.x * Math.cos(elev), Math.sin(elev), d.z * Math.cos(elev)).scale(speed);
  world.launch({ pos: from, vel });
  world.ball.batted = true;
  world.ball.bouncesSinceBat = 0;
  const f = new Fielding({ rng: makeRng(seed), catchSkill });
  f.onHit(world.ball, 0, predict(world.ball, { maxTime: 10 }));
  for (let t = 1 / 60; t < 14 && !f.outcome; t += 1 / 60) {
    world.advanceTo(t);
    for (const e of world.drainEvents()) if (e.type === 'boundary') f.onBoundary(e);
    f.update(1 / 60, t, world.ball.active ? world.ball : null, world);
  }
  return { f, outcome: f.outcome };
}

test('a lofted drive straight at cover is caught by a sure-handed fielder', () => {
  const cover = FIELD.find((x) => x.name === 'cover');
  const { outcome } = play({ toward: cover, speed: 17, elev: 0.42 });
  assert.equal(outcome && outcome.kind, 'caught');
  assert.equal(outcome.by, 'Cover');
});

test('a big hit over long-on is a six; a hard ground shot into the gap reaches the rope for four', () => {
  const six = play({ toward: { x: -2, z: -70 }, speed: 40, elev: 0.6 }).outcome;
  assert.deepEqual(six, { kind: 'boundary', runs: 6 });
  const four = play({ toward: { x: 40, z: -40 }, speed: 34, elev: -0.05 }).outcome;
  assert.equal(four.kind, 'boundary');
  assert.equal(four.runs, 4);
});

test('a soft push into the gap gets runs, a block to a close fielder gets none', () => {
  // Bisector of the cover / mid-off gap (~36° off straight), ground shot.
  const a = 36 * Math.PI / 180;
  const gap = play({ toward: { x: Math.sin(a) * 40, z: -1.6 - Math.cos(a) * 40 }, speed: 21, elev: -0.08 }).outcome;
  assert.ok(gap.kind === 'runs' || gap.kind === 'boundary', gap.kind);
  assert.ok(gap.runs >= 1, `runs ${gap.runs}`);
  // A forward-defensive block off a quick ball (~35 km/h off the bat: DECISIONS W3) straight back to the
  // bowler, who has it in his follow-through: no run. (A deader one that dies halfway, 9 m out, is a real
  // quick single on the slower outfield, W4 - and the field logic gives it.)
  const block = play({ toward: { x: 0, z: -12 }, speed: 9.7, elev: -0.2 }).outcome;
  assert.equal(block.kind, 'runs');
  assert.equal(block.runs, 0);
});

test('standing up to the spinner, the keeper and his slip leave a push into the ring to the ring (a single), but have the dab at their feet', () => {
  const hit = (toward, speed, elev) => {
    const world = new PhysicsWorld();
    const from = new Vec3(0, 0.8, -1.6);
    const d = new Vec3(toward.x - from.x, 0, toward.z - from.z).normalize();
    world.launch({ pos: from, vel: new Vec3(d.x * Math.cos(elev), Math.sin(elev), d.z * Math.cos(elev)).scale(speed) });
    world.ball.batted = true; world.ball.bouncesSinceBat = 0;
    const f = new Fielding({ rng: makeRng(5), spinner: true, bowlerFields: false });
    f.onHit(world.ball, 0, predict(world.ball, { maxTime: 10 }));
    const busy = f.fielders.filter((x) => x.state === 'chase' || x.state === 'backup').map((x) => x.name);
    return { busy };
  };
  // (a push in front of square on the leg side, as the AI batter plays it: about 7 m/s, dying 10 m out)
  const push = hit({ x: -8, z: -8 }, 7, -0.1);
  assert.ok(!push.busy.includes('keeper') && !push.busy.includes('slip'), push.busy.join(' '));
  // (a dead-bat dab that stops a couple of metres in front of him)
  const dab = hit({ x: 0.3, z: -6 }, 2.5, -0.2);
  assert.ok(dab.busy.includes('keeper'), dab.busy.join(' '));
});

// ---- the keeper only has the ball if he can physically reach it ----
function bowlPast({ x = 0.2, y, vy = -1, spinner = false, speed = 30 }) {
  const f = new Fielding({ rng: makeRng(3), spinner });
  const k = f.fielders[0];
  const ball = { pos: new Vec3(x, y, k.pos.z - 3), vel: new Vec3(0, vy, speed), bounces: 1, batted: false };
  let got = null, t = 0;
  for (; t < 1 && !got; t += 1 / 240) {
    ball.pos.z += ball.vel.z / 240;
    f.keeperTrack(ball, t);
    f.update(1 / 240, t, null, null);
    got = f.keeperTry(ball, t);
  }
  return { f, got };
}

test('a ball at chest height straight to the keeper is taken', () => {
  const { f, got } = bowlPast({ y: 1.2, vy: 0 });
  assert.equal(got, 'take');
  assert.equal(f.keeperHold, true);
  assert.equal(f.fielders[0].action.how, 'take');
});

test('a bouncer above his standing reach makes him leap; one well over his head beats him', () => {
  const leap = bowlPast({ y: 2.4, vy: 0 });
  assert.equal(leap.got, 'take');
  assert.equal(leap.f.fielders[0].action.how, 'leap');
  const over = bowlPast({ y: 3.2, vy: 0 });
  assert.equal(over.got, 'miss');
  assert.equal(over.f.keeperHold, false);
  assert.ok(over.f.keeperMissed);
  assert.equal(over.f.keeperAttack(1), null, 'no ball, no stumping');
});

test('a ball fired far down the leg side beats the dive', () => {
  const { f, got } = bowlPast({ x: -3.4, y: 0.6, vy: 0, speed: 38 });
  assert.equal(got, 'miss');
  assert.equal(f.keeperHold, false);
});

test('standing up to the spinner he breaks the wicket himself; standing back he has to throw', () => {
  const up = bowlPast({ y: 0.9, vy: 0, spinner: true, speed: 20 }).f;
  const at = up.keeperAttack(0.5);
  assert.equal(up.attack.kind, 'break');
  assert.ok(at >= 0.5 && at < 1.2);
  const back = bowlPast({ y: 0.9, vy: 0 }).f;
  back.keeperAttack(0.5, () => 0.01, 0.5);
  assert.equal(back.attack.kind, 'shy');
  assert.equal(back.attack.hit, true);
  back.keeperAttack(0.5, () => 0.99, 0.5);
  assert.equal(back.attack.hit, false);
});

test('a leading edge ballooning out in front of the wicket is not the keeper\'s catch (he and his slip stay square or behind); a skier several can get under goes to the man with the most time', () => {
  const plan = (toward, speed, elevDeg) => {
    const world = new PhysicsWorld();
    const from = new Vec3(0, 0.8, -1.6), e = elevDeg * Math.PI / 180;
    const d = new Vec3(toward.x - from.x, 0, toward.z - from.z).normalize();
    world.launch({ pos: from, vel: new Vec3(d.x * Math.cos(e), Math.sin(e), d.z * Math.cos(e)).scale(speed) });
    world.ball.batted = true; world.ball.bouncesSinceBat = 0;
    const f = new Fielding({ rng: makeRng(5), spinner: false, bowlerFields: false });
    f.onHit(world.ball, 0, predict(world.ball, { maxTime: 10 }));
    return { p: f.plan, name: f.plan ? f.fielders[f.plan.fi].name : null, f };
  };
  // (up 2.4 s, down 8 m in front of the bat on the leg side: before, the keeper ran 13 m forward and took it)
  const front = plan({ x: -4, z: -8 }, 12, 74);
  assert.ok(!(front.p && front.p.airborne && (front.name === 'keeper' || front.name === 'slip')), `${front.name} ${front.p && front.p.airborne}`);
  // (straight up the pitch, 12 m out: mid-on's, not the keeper's -- before, it was his on a tie)
  const straight = plan({ x: -3, z: -12 }, 13.5, 72);
  assert.ok(straight.name !== 'keeper' && straight.name !== 'slip', straight.name);
  // (square on the leg side, 12 m out: his to take, coming round from behind the stumps)
  const square = plan({ x: -17, z: 2 }, 14, 66);
  assert.ok(square.p && square.p.airborne, 'a catch square of the wicket');
  // (whoever has it, he had the most time of all who could be under it when it came down)
  const { p, f } = square;
  for (let fi = 0; fi < f.fielders.length; fi++) {
    if (fi === p.fi || f.fielders[fi].bowler) continue;
    const o = f.fielders[fi], s = { x: p.x, z: p.z }, react = o.keeper || fi === 1 ? f.cfg.field.keeperReaction : f.cfg.field.fielderReaction, need = f.runTime(Math.max(0, Math.hypot(s.x - o.pos.x, s.z - o.pos.z) - reaches(p.t - react)), react);
    assert.ok(p.t - need <= p.slack + 1e-6, `${o.name} had more time under it than ${f.fielders[p.fi].name}`);
  }
});

// A skier (in the air ~3.5-4.4 s, 35-50 m out), played at 72 Hz: the catcher's speed, frame by frame,
// until he takes it. -> { f (catcher), plan, sp: [speeds], take: catch action or null }
function skier({ toward, speed, elev }) {
  const world = new PhysicsWorld(undefined, 3);
  const from = new Vec3(-0.2, 0.8, -1.6);
  const d = new Vec3(toward.x - from.x, 0, toward.z - from.z).normalize();
  world.launch({ pos: from, vel: new Vec3(d.x * Math.cos(elev), Math.sin(elev), d.z * Math.cos(elev)).scale(speed) });
  world.ball.batted = true; world.ball.bouncesSinceBat = 0;
  const L = new Fielding({ rng: makeRng(4), catchSkill: 0.72 });
  L.onHit(world.ball, 0, predict(world.ball, { maxTime: 10 }));
  const plan = L.plan, f = L.fielders[plan.fi], sp = [];
  let take = null;
  for (let t = 1 / 72; t < 8 && !take && world.ball.active && world.ball.bouncesSinceBat === 0; t += 1 / 72) {
    world.advanceTo(t);
    L.update(1 / 72, t, world.ball, world);
    sp.push(f.speed);
    if (f.action && f.action.type === 'catch') take = f.action;
  }
  return { f, plan, sp, take };
}
const stillFor = (sp) => { let n = 0; for (let i = sp.length - 1; i >= 0 && sp[i] < 0.3; i--) n++; return n / 72; };

test('under a skier he has time for, the fielder gets there, pulls up smoothly and is still well before he takes it at the chest', () => {
  // (mid-off, cover, midwicket: ~1.4-1.5 s of slack on the earliest he could get a hand to it; mid-off, ~1.1 s)
  for (const [toward, speed, elev, minStill] of [[{ x: 14, z: -38 }, 24, 1.0, 0.5], [{ x: 25, z: -25 }, 22, 1.05, 0.5], [{ x: -32, z: -21 }, 23, 1.05, 0.5], [{ x: 9, z: -40 }, 25, 1.0, 0.25]]) {
    const { f, sp, take, plan } = skier({ toward, speed, elev });
    assert.ok(take, `${f.name}: a take`);
    assert.ok(plan.take, `${f.name}: judged`);
    assert.ok(!take.dive, `${f.name}: no dive`);
    assert.ok(sp[sp.length - 1] < 0.3, `${f.name}: still at the take (${sp[sp.length - 1].toFixed(2)} m/s)`);
    assert.ok(stillFor(sp) >= minStill, `${f.name}: still ${stillFor(sp).toFixed(2)} s before the take`);
    assert.ok(take.target.y > 0.9 && take.target.y <= 1.45, `${f.name}: taken at ${take.target.y.toFixed(2)} m`);
    // never speeds up again once he is pulling up: from his top speed on, the speed only falls
    let top = 0; for (let i = 1; i < sp.length; i++) if (sp[i] > sp[top]) top = i;
    for (let i = top + 1; i < sp.length; i++) assert.ok(sp[i] <= sp[i - 1] + 1e-9, `${f.name}: speeds up again at frame ${i}`);
    // and pulls up over strides, not in a stop: about UNDER_DEC (6.5 m/s^2), well short of a sudden stop (BRAKE, 13), while still running (> 1.2 m/s)
    for (let i = top + 1; i < sp.length; i++) if (sp[i - 1] > 1.2) assert.ok((sp[i - 1] - sp[i]) * 72 < 10.5, `${f.name}: pulled up at ${((sp[i - 1] - sp[i]) * 72).toFixed(1)} m/s^2`);
  }
});

test('a skier he can only just reach he still runs through at full pace (and the same man goes for it)', () => {
  const { f, sp, take, plan } = skier({ toward: { x: 30, z: -28 }, speed: 25.6, elev: 1.0 });
  assert.equal(f.name, 'cover');
  assert.ok(plan.slack < 0.4, `slack ${plan.slack}`);
  assert.ok(take, 'a take');
  assert.ok(sp[sp.length - 1] > 5, `on the run at the take (${sp[sp.length - 1].toFixed(2)} m/s)`);
});

test('stopTime: from standing, a short way is up and down; a long way is mostly at top speed', () => {
  assert.ok(Math.abs(stopTime(0, 0, 6.5, 7.5, 6.5)) < 1e-9);
  const short = stopTime(2, 0, 6.5, 7.5, 6.5);
  assert.ok(short > 0.9 && short < 1.2, short);
  const long = stopTime(40, 0, 6.5, 7.5, 6.5);
  assert.ok(Math.abs(long - (6.5 / 7.5 + (40 - 6.5 * 6.5 / 15 - 6.5 * 6.5 / 13) / 6.5 + 1)) < 1e-9, long);
  assert.ok(stopTime(10, 6.5, 6.5, 7.5, 6.5) < long);
});

test('a delivery begun while the AI bowler is still out fielding the last ball puts him back in his own figure (no second bowler)', () => {
  const L = new Fielding({ rng: makeRng(3) });
  const b = L.fielders[L.fielders.length - 1];
  b.out = true; b.state = 'return'; b.action = { type: 'throw', t0: 0 }; b.pos.set(-12, 0, -25);
  assert.equal(L.states()[L.fielders.length - 1].hidden, false, 'out: his fielding figure is the one shown');
  L.newBall();
  L.walkIn();
  const s = L.states()[L.fielders.length - 1];
  assert.equal(b.out, false);
  assert.equal(s.hidden, true, 'his fielding figure is hidden while his own runs in');
  assert.equal(b.action, null);
});

test('the keeper stays square to the pitch through a take on the move (his dive goes sideways, not head first down the pitch)', () => {
  const world = new PhysicsWorld();
  const L = new Fielding({ rng: makeRng(2) });
  const k = L.fielders[0];
  // a ball wide down the leg side: he goes across, then dives / takes it at the end of his run
  world.launch({ pos: new Vec3(0, 1.0, -6), vel: new Vec3(-4.2, 0.6, 30) });
  world.ball.bounces = 1;
  let yawMax = 0, took = false;
  for (let t = 1 / 72; t < 1.6; t += 1 / 72) {
    world.advanceTo(t);
    if (world.ball.active && !L.keeperHold && !L.keeperMissed) { L.keeperTrack(world.ball, t); if (L.keeperTry(world.ball, t) === 'take') { world.removeBall(); took = true; } }
    L.update(1 / 72, t, null, world);
    if (k.action) yawMax = Math.max(yawMax, Math.abs(Math.atan2(Math.sin(k.yaw - L.restFace(k)), Math.cos(k.yaw - L.restFace(k)))));
  }
  assert.ok(took || L.keeperMissed, 'he went for it');
  assert.ok(yawMax < 0.2, `turned ${yawMax.toFixed(2)} rad off square in his take`);
});

test('you bowl a seamer: square leg stands back at deep midwicket (CONFIG.field.aiBatting); to the spinner he comes in to the ring, and back out again', () => {
  const [x, z, name] = CONFIG.field.aiBatting['square leg'];
  const ring = FIELD.find((f) => f.name === 'square leg');
  const L = new Fielding({ rng: makeRng(3), bowlerFields: false });
  const f = L.fielders.find((g) => g.name === name);
  assert.ok(f && f.home.x === x && f.home.z === z && f.pos.x === x, 'deep midwicket on his mark');
  L.setSpinner(true);
  assert.ok(f.name === 'square leg' && f.home.x === ring.x && f.home.z === ring.z, 'in for the spinner');
  L.setSpinner(false);
  assert.ok(f.name === name && f.home.x === x, 'back out for the seamer');
  // (you bat: the AI bowls to his own field, square leg where he was)
  const B = new Fielding({ rng: makeRng(3) });
  assert.ok(B.fielders.some((g) => g.name === 'square leg' && g.home.x === ring.x && g.home.z === ring.z));
});
