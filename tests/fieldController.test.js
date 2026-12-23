import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vec3, makeRng } from '../src/physics/math.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { predict } from '../src/physics/trajectory.js';
import { Runs } from '../src/game/running.js';
import { CONFIG } from '../src/config.js';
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

test('the AI striker plays his shot before he runs: off once he has finished it, sooner off a block or a push, at once for byes', () => {
  const F = CONFIG.field;
  assert.ok(F.setOffSoft >= 0.2 && F.setOff > F.setOffSoft && F.setOff < 0.6, 'time to finish it, not so long that the run is gone');
  for (const [shot, opts, wait] of [[{ type: 'drive' }, undefined, F.setOff], [{ type: 'pull' }, undefined, F.setOff], [{ type: 'defend' }, undefined, F.setOffSoft], [{ type: 'backdef' }, undefined, F.setOffSoft],
    [{ type: 'defend', push: true }, undefined, F.setOffSoft], [null, { byes: true }, 0]]) {
    const g = stubGame();
    g.batterView.runnerOnly = false; g.aiBatter.plan = shot && { shot };
    const fc = new FieldController(g, { playerBatting: false });
    fc.logic.walkIn();
    const world = new PhysicsWorld();
    world.launch({ pos: new Vec3(-0.2, 0.8, -1.6), vel: new Vec3(6, 1, -9) });
    world.ball.batted = true; world.ball.bouncesSinceBat = 0;
    fc.onHit(world.ball, 1.0, predict(world.ball, { maxTime: 6 }), opts);
    assert.ok(Math.abs(fc.goAt - (1 + wait)) < 1e-9, `${shot ? shot.type : 'byes'}: off ${(fc.goAt - 1).toFixed(2)} s after`);
  }
});
