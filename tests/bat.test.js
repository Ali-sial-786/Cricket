import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vec3, Quat, Pose } from '../src/physics/math.js';
import { PhysicsWorld, InterpolatedBatProvider } from '../src/physics/world.js';
import { BatGeometry, aiBatConfig } from '../src/physics/bat.js';
import { CONFIG } from '../src/config.js';
import { cfgWith, kmh } from './helpers.js';

// Bat facing the bowler (face normal -Z), blade vertical: 180° about Y.
const Q_FACE_BOWLER = new Quat(0, 1, 0, 0);

// Analytic bat motion: rotation rate `omega` (rad/s) about the world X axis
// through a fixed hand position, plus a constant linear velocity.
function makeMotion({ hand, omega = 0, linVel = new Vec3(), axis = new Vec3(1, 0, 0) }) {
  const qa = new Quat();
  return {
    pose(t, out) {
      qa.setFromAxisAngle(axis, omega * t);
      out.q.multiplyQuats(qa, Q_FACE_BOWLER);
      out.p.copy(hand).addScaled(linVel, t);
      return out;
    },
    vel(t, lin, ang, grip) {
      lin.copy(linVel);
      ang.copy(axis).scale(omega);
      grip.copy(hand).addScaled(linVel, t);
    },
  };
}

// Provider that evaluates the analytic motion exactly at any time.
class ExactProvider {
  constructor(m) { this.m = m; }
  poseAt(t, out) { return this.m.pose(t, out); }
  velAt(t, l, a, g) { this.m.vel(t, l, a, g); }
}

// Simulate like the game: frames at `fps`, bat pose sampled only at frame
// times and interpolated by the world across physics substeps.
function runFramed({ cfg, motion, fps, tStart, tEnd, launch, phase = 0 }) {
  const world = new PhysicsWorld(cfg);
  const prov = new InterpolatedBatProvider();
  world.addBat('player', prov);
  world.time = tStart;
  const pose = new Pose(), lin = new Vec3(), ang = new Vec3(), grip = new Vec3();
  let t = tStart + phase;
  motion.pose(tStart, pose); motion.vel(tStart, lin, ang, grip);
  prov.push(tStart, pose, grip, lin, ang);
  world.launch(launch);
  const events = [];
  while (t < tEnd) {
    motion.pose(t, pose); motion.vel(t, lin, ang, grip);
    prov.push(t, pose, grip, lin, ang);
    world.advanceTo(t);
    events.push(...world.drainEvents());
    t += 1 / fps;
  }
  return { world, events, bat: events.find((e) => e.type === 'bat') };
}

function runExact({ cfg, motion, tStart, tEnd, launch }) {
  const world = new PhysicsWorld(cfg);
  world.addBat('player', new ExactProvider(motion));
  world.time = tStart;
  world.launch(launch);
  world.advanceTo(tEnd);
  const events = world.drainEvents();
  return { world, events, bat: events.find((e) => e.type === 'bat') };
}

const noGravity = () => cfgWith({ physics: { gravity: 0 } });

test('stationary bat: ball rebounds straight back at the sweet-spot restitution', () => {
  const cfg = noGravity();
  const geom = new BatGeometry(cfg.bat);
  const hand = new Vec3(0, 0.6 - geom.sweetY, -1.5 + geom.faceZ);
  const motion = makeMotion({ hand });
  const v = kmh(130);
  const { bat, world } = runExact({ cfg, motion, tStart: 0, tEnd: 0.6, launch: { pos: new Vec3(0, 0.6, -12), vel: new Vec3(0, 0, v) } });
  assert.ok(bat, 'contact expected');
  assert.ok(bat.quality > 0.95, `quality ${bat.quality}`);
  const out = bat.vel;
  assert.ok(out.z < 0, 'rebounds toward the bowler');
  const expected = cfg.bat.restitutionSweet * bat.speedIn;
  assert.ok(Math.abs(out.length() - expected) < 0.05 * expected, `exit ${out.length()} expected ${expected}`);
  assert.ok(Math.abs(out.x) < 0.01 && Math.abs(out.y) < 0.01);
  assert.ok(world.ball.pos.z < -1.5);
});

test('moving bat adds exit speed; sweet spot beats toe and shoulder', () => {
  const cfg = noGravity();
  const geom = new BatGeometry(cfg.bat);
  const exitAt = (yLocal, batSpeed) => {
    const hand = new Vec3(0, 0.6 - yLocal, -1.5 + geom.faceZ);
    // Move toward the bowler at batSpeed; arrange to meet at t = 0.
    const motion = makeMotion({ hand, linVel: new Vec3(0, 0, -batSpeed) });
    const v = kmh(130);
    const zc = -1.5 - cfg.ball.radius;
    const z0 = zc - v * 0.4;
    const r = runExact({ cfg, motion, tStart: -0.4, tEnd: 0.3, launch: { pos: new Vec3(0, 0.6, z0), vel: new Vec3(0, 0, v) } });
    assert.ok(r.bat, `contact expected at y=${yLocal}`);
    return r.bat.vel.length();
  };
  const still = exitAt(geom.sweetY, 0);
  const moving = exitAt(geom.sweetY, 15);
  assert.ok(moving > still + 15, `moving ${moving} vs still ${still}`);
  const toe = exitAt(geom.toeY + 0.03, 15);
  const shoulder = exitAt(geom.shoulderY - 0.04, 15);
  assert.ok(moving > toe * 1.1, `sweet ${moving} vs toe ${toe}`);
  assert.ok(moving > shoulder * 1.1, `sweet ${moving} vs shoulder ${shoulder}`);
});

test('edge contact deflects the ball sideways and kills pace', () => {
  const cfg = noGravity();
  const geom = new BatGeometry(cfg.bat);
  const hand = new Vec3(0, 0.6 - geom.sweetY, -1.5 + geom.faceZ);
  const motion = makeMotion({ hand });
  const v = kmh(130);
  // Bat local +X is world -X for this pose; offset the ball to the world -X edge.
  const middle = runExact({ cfg, motion, tStart: 0, tEnd: 0.6, launch: { pos: new Vec3(0, 0.6, -12), vel: new Vec3(0, 0, v) } }).bat;
  const edge = runExact({ cfg, motion, tStart: 0, tEnd: 0.6, launch: { pos: new Vec3(-geom.bladeHalf.x * 0.82, 0.6, -12), vel: new Vec3(0, 0, v) } }).bat;
  assert.ok(edge, 'edge contact expected');
  assert.ok(edge.isEdge, 'flagged as edge');
  const dev = Math.asin(Math.abs(edge.vel.x) / edge.vel.length()) * 180 / Math.PI;
  assert.ok(dev > 10, `edge deflection ${dev}°`);
  assert.ok(edge.vel.length() < 0.8 * middle.vel.length(), 'edge is slower');
});

// A cross bat (the pull, the hook: blade flat, its edges up and down) hit on the edge (across = side
// of the blade, local x; 1.05: the ball's centre just beyond it) by a 130 km/h ball, no gravity.
function crossBatEdge(cfgBat, across, flat = true) {
  const geom = new BatGeometry(cfgBat), qz = new Quat();
  qz.setFromAxisAngle(new Vec3(0, 0, 1), flat ? Math.PI / 2 : 0);
  const q = new Quat().multiplyQuats(qz, Q_FACE_BOWLER), pose = new Pose();
  pose.q.copy(q);
  const hand = new Vec3(0.3, 1.0, -1.5).sub(pose.toWorld(new Vec3(), new Vec3(0, geom.sweetY, geom.faceZ)));
  pose.p.copy(hand);
  const at = pose.toWorld(new Vec3(), new Vec3(across * geom.bladeHalf.x, geom.sweetY, 0));
  const up = pose.dirToWorld(new Vec3(), new Vec3(Math.sign(across), 0, 0)).y;
  const world = new PhysicsWorld(noGravity());
  world.addBat('ai', { poseAt: (t, o) => { o.q.copy(q); o.p.copy(hand); return o; }, velAt: (t, l, a, g) => { l.set(0, 0, 0); a.set(0, 0, 0); g.copy(hand); } }, geom);
  world.launch({ pos: new Vec3(at.x, at.y, -12), vel: new Vec3(0, 0, kmh(130)) });
  world.advanceTo(0.6);
  const e = world.drainEvents().find((x) => x.type === 'bat'), v = world.ball.vel;
  return { up, edge: !!(e && e.isEdge), vy: v.y, h: Math.hypot(v.x, v.z) };
}

test('off a cross bat the AI top edge goes up, not on: skied over the keeper; your bat, his other edges and his straight bat as before', () => {
  const across = crossBatEdge(CONFIG.bat, 1.05).up > 0 ? 1.05 : -1.05;      // (the edge that faces up)
  const ai = crossBatEdge(aiBatConfig(), across), you = crossBatEdge(CONFIG.bat, across);
  const say = `AI vy ${ai.vy.toFixed(1)} on ${ai.h.toFixed(1)}; your bat vy ${you.vy.toFixed(1)} on ${you.h.toFixed(1)}`;
  assert.ok(ai.edge && you.edge, say);
  assert.ok(ai.vy > 13 && ai.h < 10, say);                         // (3 s and more in the air, 15-20 m back)
  assert.ok(you.vy < 9 && you.h > 14, say);                        // (yours: as it was)
  const low = crossBatEdge(aiBatConfig(), -across), lowYou = crossBatEdge(CONFIG.bat, -across);
  assert.ok(Math.abs(low.vy - lowYou.vy) < 0.2 && Math.abs(low.h - lowYou.h) < 0.2, 'the bottom edge as before');
  const str = crossBatEdge(aiBatConfig(), 1.05, false), strYou = crossBatEdge(CONFIG.bat, 1.05, false);
  assert.ok(Math.abs(str.vy - strYou.vy) < 0.2 && Math.abs(str.h - strYou.h) < 0.2, 'a straight bat\'s edge as before');
});

test('no tunnelling: stationary bat across the line, 110–150 km/h, 72/90/120 Hz, many phases', () => {
  const cfg = noGravity();
  const geom = new BatGeometry(cfg.bat);
  const hand = new Vec3(0, 0.6 - geom.sweetY, -1.5 + geom.faceZ);
  const motion = makeMotion({ hand });
  let runs = 0;
  for (const kmhSpeed of [110, 120, 130, 140, 150, 160]) {
    for (const fps of [72, 90, 120]) {
      for (let k = 0; k < 12; k++) {
        const phase = (k / 12) / fps;
        const { bat, world } = runFramed({
          cfg, motion, fps, tStart: 0, tEnd: 0.8, phase,
          launch: { pos: new Vec3(0.005 * (k - 6), 0.5 + 0.04 * k, -12), vel: new Vec3(0, 0, kmh(kmhSpeed)) },
        });
        assert.ok(bat, `missed contact at ${kmhSpeed} km/h, ${fps} Hz, phase ${k}`);
        assert.ok(world.ball.pos.z < -1.5, `ball got behind the bat at ${kmhSpeed} km/h ${fps} Hz`);
        runs++;
      }
    }
  }
  assert.equal(runs, 216);
});

test('no tunnelling: fast swinging bat (25 rad/s, ~14 m/s at the sweet spot) sampled at 72/90/120 Hz', () => {
  const cfg = noGravity();
  const geom = new BatGeometry(cfg.bat);
  const R = cfg.ball.radius;
  const hand = new Vec3(0, 1.15, -1.3);
  const omega = 25;
  const motion = makeMotion({ hand, omega });
  const yc = hand.y + geom.sweetY;
  const zc = hand.z - geom.faceZ - R;
  for (const kmhSpeed of [110, 130, 150]) {
    const v = kmh(kmhSpeed);
    const tStart = -0.35;
    const z0 = zc + v * tStart;
    const launch = { pos: new Vec3(0, yc, z0), vel: new Vec3(0, 0, v) };
    const ref = runExact({ cfg: cfgWith({ physics: { gravity: 0, substepHz: 20000 } }), motion, tStart, tEnd: 0.2, launch });
    assert.ok(ref.bat, 'reference contact');
    for (const fps of [72, 90, 120]) {
      for (let k = 0; k < 10; k++) {
        const { bat } = runFramed({ cfg, motion, fps, tStart, tEnd: 0.2, phase: (k / 10) / fps, launch });
        assert.ok(bat, `swing missed at ${kmhSpeed} km/h ${fps} Hz phase ${k}`);
        assert.ok(Math.abs(bat.local.y - ref.bat.local.y) < 0.03, `contact point drift ${bat.local.y} vs ${ref.bat.local.y}`);
        assert.ok(Math.abs(bat.t - ref.bat.t) < 0.003, `contact time drift ${bat.t} vs ${ref.bat.t}`);
        assert.ok(bat.vel.z < 0, 'ball driven back toward the bowler');
        const exitRatio = bat.vel.length() / ref.bat.vel.length();
        assert.ok(exitRatio > 0.95 && exitRatio < 1.05, `exit speed ratio ${exitRatio}`);
      }
    }
  }
});

test('genuine misses stay misses (ball passes under the toe of a swinging bat)', () => {
  const cfg = noGravity();
  const geom = new BatGeometry(cfg.bat);
  const hand = new Vec3(0, 1.15, -1.3);
  const motion = makeMotion({ hand, omega: 25 });
  const yc = hand.y + geom.toeY - 0.15;
  for (const fps of [72, 90, 120]) {
    const v = kmh(140);
    const { bat } = runFramed({ cfg, motion, fps, tStart: -0.35, tEnd: 0.2, launch: { pos: new Vec3(0, yc, -1.4 - v * 0.35), vel: new Vec3(0, 0, v) } });
    assert.equal(bat, undefined, `phantom contact at ${fps} Hz`);
  }
});

test('interpolated provider lerps position and slerps rotation between frames', () => {
  const prov = new InterpolatedBatProvider();
  const a = new Pose(new Vec3(0, 0, 0), new Quat());
  const b = new Pose(new Vec3(1, 0, 0), new Quat().setFromAxisAngle(new Vec3(0, 1, 0), Math.PI / 2));
  prov.push(0, a, a.p, new Vec3(), new Vec3());
  prov.push(1, b, b.p, new Vec3(), new Vec3());
  const mid = prov.poseAt(0.5, new Pose());
  assert.ok(Math.abs(mid.p.x - 0.5) < 1e-9);
  const expect = new Quat().setFromAxisAngle(new Vec3(0, 1, 0), Math.PI / 4);
  assert.ok(mid.q.angleTo(expect) < 1e-6);
});

test('contact assist: a ball passing just under the toe or beside the blade is still played', async () => {
  const { PhysicsWorld, InterpolatedBatProvider } = await import('../src/physics/world.js');
  const { Pose, Quat } = await import('../src/physics/math.js');
  const cfg = noGravity();
  const geom = new BatGeometry(cfg.bat);
  // Bat hanging still, face to the bowler (+Z of the bat = -Z world).
  const q = new Quat(0, 1, 0, 0);
  const hand = new Vec3(0, 1.1, -1.5);              // (high enough that the clear miss below is clear of the turf)
  const toeY = hand.y + geom.toeY;
  const shot = (pos, assist) => {
    const w = new PhysicsWorld(cfg, 1);
    const prov = new InterpolatedBatProvider();
    const bat = w.addBat('player', prov, geom);
    bat.assist = assist;
    prov.snap(0, new Pose(hand.clone(), q.clone()), hand.clone());
    w.launch({ pos, vel: new Vec3(0, 0, kmh(130)) });
    for (let t = 1 / 90; t < 0.6; t += 1 / 90) { prov.push(t, new Pose(hand.clone(), q.clone()), hand, new Vec3(), new Vec3()); w.advanceTo(t); }
    return w.drainEvents().find((e) => e.type === 'bat');
  };
  const under = new Vec3(0, toeY - 0.036 - 0.03, -12);         // 3 cm under the toe
  const beside = new Vec3(geom.bladeHalf.x + 0.036 + 0.03, 0.6, -12);
  assert.equal(shot(under, null), undefined, 'misses without assist');
  assert.equal(shot(beside, null), undefined, 'misses without assist');
  assert.ok(shot(under, { capture: 0.08, magnet: 0.3 }), 'played with assist');
  assert.ok(shot(beside, { capture: 0.08, magnet: 0.3 }), 'played with assist');
  assert.equal(shot(new Vec3(0, toeY - 0.036 - 0.15, -12), { capture: 0.08, magnet: 0.3 }), undefined, 'a clear miss is still a miss');
});

test('contact assist never makes a hit worse: a cut that meets the ball in the middle is not given the edge it passes on the way there', async () => {
  const { PhysicsWorld, InterpolatedBatProvider } = await import('../src/physics/world.js');
  const { Pose, Quat } = await import('../src/physics/math.js');
  const cfg = noGravity(), geom = new BatGeometry(cfg.bat), from = new Vec3(0, 1, -12), vel = new Vec3(0, 0, kmh(110)), Z = -1.1;
  // (when the ball is level with the hands: it slows down on the way)
  const free = new PhysicsWorld(cfg, 1); free.launch({ pos: from.clone(), vel: vel.clone() }); let tm = 0; while (free.ball.pos.z < Z) free.advanceTo(tm += 1 / 1440);
  // The face turned `turn` round to the off side (0: at the bowler) and the bat going the way it looks at `v` m/s, so that the middle of
  // it is on the ball as that comes by; `late` s too late.
  const swing = (turn, v, late, assist) => {
    const w = new PhysicsWorld(cfg, 1), prov = new InterpolatedBatProvider(), bat = w.addBat('player', prov, geom), n = new Vec3(Math.sin(turn), 0, -Math.cos(turn)), q = new Quat(0, Math.sin((Math.PI - turn) / 2), 0, Math.cos((Math.PI - turn) / 2));
    const pose = (t) => new Pose(new Vec3(0, 1 - geom.sweetY, Z).addScaled(n, v * (t - tm - late) - geom.faceZ - cfg.ball.radius), q.clone());
    bat.assist = assist; prov.snap(0, pose(0), pose(0).p); w.launch({ pos: from.clone(), vel: vel.clone() });
    for (let t = 1 / 72; t < tm + 0.1; t += 1 / 72) { prov.push(t, pose(t), pose(t).p, n.clone().scale(v), new Vec3()); w.advanceTo(t); }
    return w.drainEvents().find((e) => e.type === 'bat');
  };
  let met = 0, reached = 0;
  for (const turn of [0, 0.5, 1.1, 1.5]) for (const v of [6, 10, 14, 18]) for (const late of [-0.004, -0.002, 0, 0.002, 0.004]) {
    const bare = swing(turn, v, late, null);
    for (const capture of [0.05, 0.08, 0.12]) {
      const help = swing(turn, v, late, { capture, magnet: 0.3 }), what = `face ${(turn * 57.3).toFixed(0)} degrees round at ${v} m/s, ${late * 1000} ms late`;
      reached += !!help;
      if (!bare) continue;
      met++; assert.ok(help, `${what}: the bat itself meets it, and with the help it is missed`);
      assert.ok(help.quality >= bare.quality - 0.03, `${what}: ${help.quality.toFixed(2)} with ${capture} m of help, ${bare.quality.toFixed(2)} without`);
    }
    if (late === 0) { const help = swing(turn, v, 0, { capture: 0.08, magnet: 0.3 }); assert.ok(help && !help.isEdge && help.quality > 0.95, `${(turn * 57.3).toFixed(0)} degrees round at ${v} m/s, right in the middle: ${help ? help.quality.toFixed(2) : 'missed'}`); }
  }
  assert.ok(met > 100 && reached > met, `${met} the bat meets by itself, ${reached} with the help`);
});
