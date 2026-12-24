// Load time (render/warmup.js): one ball of each kind gone through out of sight, so that the browser has the
// code for it compiled before the first real one. (The first ball you bowled stopped the picture for ~17 ms
// here, several times that on a headset: the AI batter's plan and his whole stroke worked out for the first
// time in the frame it left your hand.) A world, a batter with a figure of his own and a field, thrown away
// after: nothing of the game's own is touched, nothing is drawn or heard. ~0.1 s here.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { Vec3, makeRng } from '../physics/math.js';
import { PhysicsWorld } from '../physics/world.js';
import { machineDelivery } from '../physics/bowlingMachine.js';
import { predict } from '../physics/trajectory.js';
import { BatterView } from '../render/people.js';
import { AIBatter } from './aiBatter.js';
import { playerDelivery } from './bowlingInput.js';
import { Fielding } from './fielding.js';
import { FieldRead } from './gaps.js';
import { SwingRecord } from './timing.js';
import { BatGeometry } from '../physics/bat.js';

const DT = 1 / 72;
// (a full one outside off he drives, a short one he pulls)
const BALLS = [{ paceKmh: 133, length: 4.27, line: 0.58, seed: 10, dash: 0.46 }, { paceKmh: 138, length: 8.09, line: 0.18, seed: 2, dash: 0.25 }];
// (where it is hit to, m; how fast, m/s; how high, rad: in the air to cover, along the ground to the rope)
const HITS = [[20, -18, 17, 0.42], [40, -40, 34, -0.05]];

// A step at a time (each a millisecond or two): warmUp lets the page breathe between them.
export function* rehearse() {
  const view = new BatterView(new THREE.Scene(), new AIBatter());
  try {
    view.show(true);
    yield;
    for (const b of BALLS) {
      const world = new PhysicsWorld(CONFIG, b.seed), ai = new AIBatter();
      ai.setDifficulty('hard'); ai.aggression = b.dash;
      world.addBat('ai', ai, undefined, 1);
      view.ai = ai;
      const d = machineDelivery(b, null);
      world.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: d.seamDeg, seamRandomScale: 0 });
      let down = false;
      for (let i = -8; i < 70; i++) {
        const t = i * DT;
        if (i === -8) ai.setReady(t);
        if (i === 0) ai.planDelivery(world.ball.clone(), 0, makeRng(b.seed * 7919 + 13), {});
        if (i >= 0) {
          world.advanceTo(t);
          for (const e of world.drainEvents()) if (e.type === 'bounce' && !down) { down = true; ai.adjust(world.ball.clone(), world.time); }
        }
        view.update(t, DT, i >= 0 ? world.ball.pos : null);
        view.actor.h.update();
        if (i % 4 === 0) yield;
      }
    }
  } finally { view.actor.h.dispose(); }
  for (const [x, z, speed, up] of HITS) {
    const world = new PhysicsWorld(CONFIG, 5), pos = new Vec3(0, 0.8, -1.6), l = Math.hypot(x - pos.x, z - pos.z);
    world.launch({ pos, vel: new Vec3((x - pos.x) / l * Math.cos(up), Math.sin(up), (z - pos.z) / l * Math.cos(up)).scale(speed) });
    world.ball.batted = true; world.ball.bouncesSinceBat = 0;
    const f = new Fielding({ rng: makeRng(5), catchSkill: 0.7 });
    f.onHit(world.ball, 0, predict(world.ball, { maxTime: 10 }));
    for (let i = 1; i < 72 * 5 && !f.outcome; i++) {
      world.advanceTo(i * DT);
      for (const e of world.drainEvents()) if (e.type === 'boundary') f.onBoundary(e);
      f.update(DT, i * DT, world.ball.active ? world.ball : null, world);
      if (i % 40 === 0) yield;
    }
  }
  // (what the batter makes of your field)
  const read = new FieldRead(new Fielding({ rng: makeRng(5) }).fielders);
  for (let a = -1.6; a <= 1.6; a += 0.1) { read.runs(a, 33, 0.06); read.runs(a, 8.5, 0.16); }
  yield;
  // (what the shot card makes of your swings: timing.js)
  { const B = new BatGeometry(CONFIG.bat); new SwingRecord({ toeY: B.toeY, shoulderY: B.shoulderY, sweetY: B.sweetY, half: B.bladeHalf.x }).warm(); }
  yield;
  // (and the ball out of your hand: its launch solved for the marker, twice)
  for (const z of [-9, -4]) {
    playerDelivery({ releasePos: new Vec3(0.45, 2.0, -19), handVel: new Vec3(0, -1.5, 13), handAngVel: new Vec3(), aim: { x: 0, z }, assist: true, rng: makeRng(3) });
    yield;
  }
}
