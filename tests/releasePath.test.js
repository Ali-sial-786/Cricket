// The delivery's path worked out during the run-up (batting.js releasePath) is exactly the one the
// release frame used to work out from the launched ball: same crossing time and height at the
// batter, same length, same height at the popping crease, for every kind of delivery.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../src/physics/math.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { predict, crossingAtZ } from '../src/physics/trajectory.js';
import { battingPoppingZ } from '../src/physics/pitch.js';
import { machineDelivery } from '../src/physics/bowlingMachine.js';
import { CONFIG } from '../src/config.js';
import { releasePath } from '../src/game/batting.js';

test('releasePath (run-up) equals the prediction from the launched ball (the old release frame), bit for bit', () => {
  const rng = makeRng(77);
  const world = new PhysicsWorld(CONFIG, 5);
  let n = 0;
  for (const paceKmh of [70, 95, 120, 140, 152]) for (const length of [-0.5, 1.0, 3.0, 5.5, 7.5, 10.5, 12]) for (const line of [-0.3, 0, 0.12, 0.5]) {
    const spinType = n % 4 === 1 ? 'off' : n % 4 === 3 ? 'leg' : 'none';
    const d = machineDelivery({ paceKmh, length, line, spinType, spinAmount: 0.4 + (n % 4) * 0.2, variation: 0.6, swing: (n % 3) - 1, seam: (n % 2) * 2 - 1 }, rng);
    n++;
    world.time += 3;
    world.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: d.seamDeg });
    const pred = predict(world.ball, { maxTime: 3, h: 1 / 240, stop: (bb) => bb.pos.z > 0.5 });
    const c = crossingAtZ(pred, -1.5), b0 = pred.bounces[0], k = crossingAtZ(pred, battingPoppingZ);
    const old = { cT: c ? c.t : null, cY: c ? c.y : null, length: b0 ? -b0.pos.z : -1, crease: k ? { y: k.y, bounced: !!b0 && b0.pos.z < battingPoppingZ } : null };
    const P = releasePath(d);
    assert.deepEqual({ cT: P.cT, cY: P.cY, length: P.length, crease: P.crease }, old, `pace ${paceKmh} length ${length} line ${line} ${spinType}`);
    world.removeBall();
  }
  assert.equal(n, 140);
});
