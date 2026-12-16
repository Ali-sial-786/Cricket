import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vec3, makeRng } from '../src/physics/math.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { predict } from '../src/physics/trajectory.js';
import { Runs } from '../src/game/running.js';
import { FieldController } from '../src/game/fieldController.js';

// The least of a game a FieldController's hit and ball-dead paths read.
function stubGame() {
  const actor = () => ({ pos: new Vec3(-0.4, 0, -1.1), heading: 0, speed: 0, visible: true });
  return {
    settings: { difficulty: 'medium' }, rng: makeRng(7), runs: new Runs(), crew: { ballDead() {}, pending: null },
    figures: { bowler: { actor: actor() } }, input: { headPose: { p: new Vec3(-0.1, 1.5, -1.2) }, xr: false },
    batterView: { runnerOnly: true, actor: actor() }, nonStrikerView: { visible: true, actor: { pos: new Vec3(-2.4, 0, -19) } },
    aiBatter: { aggression: 0.4 }, simTime: 0,
  };
}

test('a bat contact after the ball is dead (it came back off the broken stumps onto your bat) starts no runs and no chase', () => {
  const g = stubGame();
  const fc = new FieldController(g, { playerBatting: true });
  fc.logic.walkIn();                       // a delivery under way
  fc.huddleOn = false;                     // (the huddle round the bowler needs his whole figure: not this stub's business)
  fc.ballDead({ wicket: 'bowled' });       // bowled: dead
  const world = new PhysicsWorld();
  world.launch({ pos: new Vec3(-0.2, 0.4, -0.6), vel: new Vec3(3, 2, -8) });
  world.ball.batted = true; world.ball.bouncesSinceBat = 0;
  fc.onHit(world.ball, 1.0, predict(world.ball, { maxTime: 6 }));
  assert.equal(g.runs.active, false, 'no runs begun on a dead ball');
  assert.equal(fc.logic.dead, true, 'the ball stays dead');
  assert.ok(!fc.logic.fielders.some((f) => f.state === 'chase'), 'nobody chases it');
});

test('a live hit still begins the run and the chase', () => {
  const g = stubGame();
  const fc = new FieldController(g, { playerBatting: true });
  fc.logic.walkIn();
  const world = new PhysicsWorld();
  world.launch({ pos: new Vec3(-0.2, 0.8, -1.6), vel: new Vec3(8, 1, -20) });
  world.ball.batted = true; world.ball.bouncesSinceBat = 0;
  fc.onHit(world.ball, 1.0, predict(world.ball, { maxTime: 6 }));
  assert.equal(g.runs.active, true);
  assert.ok(fc.logic.fielders.some((f) => f.state === 'chase'));
});
