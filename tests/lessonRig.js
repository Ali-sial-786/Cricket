// A ball of a batting lesson, played outside the browser (tests/lessons.test.js): the machine's own ball, the game's own physics with
// your bat as a level of difficulty and the contact assist make it (game.js applyDifficulty), the game's own reading of the swing.
//   withBat     the headset: your bat held on the see-through one (game/ghostStroke.js), or a little off it, early or late
//   withMouse   a monitor: your pointer kept in the ring (xr/ghostPointer.js), the bat the one the game's own mouse controls hold
//               for it (xr/input.js), frame by frame in the order game.js goes
// Both return { hit: false, read } or what batting.js finish() would hand on: { hit, edge, off, launch (degrees), exit (m/s), read, … }.
import { CONFIG } from '../src/config.js';
import { Lesson } from '../src/game/lessons.js';
import { SwingRecord, TIMING } from '../src/game/timing.js';
import { sweepShot } from '../src/game/sweepShot.js';
import { strideTo, isShort } from '../src/game/stride.js';
import { releasePath } from '../src/game/batting.js';
import { machineDelivery } from '../src/physics/bowlingMachine.js';
import { crossingAtZ } from '../src/physics/trajectory.js';
import { PhysicsWorld, InterpolatedBatProvider } from '../src/physics/world.js';
import { SwingLoad } from '../src/physics/swingLoad.js';
import { BatGeometry } from '../src/physics/bat.js';
import { makeRng, Vec3, Pose, angularVelocityFromQuats } from '../src/physics/math.js';

const DEG = 180 / Math.PI, G = new BatGeometry(CONFIG.bat);

// The lesson's ball: { L, d (the delivery), way (where it will go) }.
export function ballOf(id, level = 'medium', step = 'ghost') {
  const L = new Lesson(id, { level }); L.step = step;
  const d = machineDelivery(L.settings(), makeRng(1), CONFIG);
  return { L, d, way: releasePath(d).pred };
}
// The way asked of the bat that shows it (lessonPlay.js workOut).
export const want = (D) => ({ off: D.way.off, up: D.loft ? 30 : D.soft ? -14 : -4 });

function world(level, assist) {
  const a = CONFIG.difficulty[level].batAssist, B = CONFIG.bat, l = CONFIG.contactAssist[assist], W = new PhysicsWorld(CONFIG, 3), prov = new InterpolatedBatProvider();
  const bat = W.addBat('player', prov, new BatGeometry({ ...B, bladeWidth: B.bladeWidth * a, bladeThickness: B.bladeThickness * (1 + (a - 1) * 0.6), sweetSpotSigma: B.sweetSpotSigma * (1 + (a - 1) * 0.8), bladeLength: B.bladeLength + l.toe, sweetSpotFromToe: B.sweetSpotFromToe + l.toe }));
  bat.assist = l.capture > 0 ? { capture: l.capture, magnet: l.magnet } : null;
  bat.swing = new SwingLoad(bat.geom.sweetY); bat.mods = { faceLed: B.faceLed, power: 1, sigmaScale: 1, loftPower: 0 };
  return { W, prov, bat, rec: new SwingRecord({ toeY: G.toeY, shoulderY: G.shoulderY, sweetY: G.sweetY, half: G.bladeHalf.x }) };
}
const let_go = (W, d) => W.launch({ pos: d.releasePos.clone(), vel: d.vel.clone(), spin: d.spin, swing: d.swing, seamDeg: d.seamDeg, seamRandomScale: 0 });
function what(hit, off, read, tc) {
  if (!hit) return { hit: false, read };
  const h = Math.hypot(off.x, off.z), v = Math.hypot(h, off.y), up = Math.atan2(off.y, h);
  return { hit: true, edge: hit.isEdge || hit.face !== 'front', off: Math.atan2(off.x, -off.z) * DEG, launch: up * DEG, exit: v, carry: v * v * Math.sin(2 * Math.max(0, up)) / 9.81 * 0.8, read, at: hit.t - tc, quality: hit.quality };
}

// g: the stroke, planned; late: s of your own time you are behind it; dx, dy: m off it.
export function withBat(g, d, { pace = 0.55, hz = 72, late = 0, dx = 0, dy = 0, level = 'medium', assist = 'normal', sweep = false } = {}) {
  const { W, prov, bat, rec } = world(level, assist), A = new Pose(), B = new Pose(), lin = new Vec3(), ang = new Vec3(), dt = pace / hz;
  const at = (t, o) => { g.poseAt(t - g.tc - late * pace, o); o.p.x += dx; o.p.y += dy; return o; };
  let hit = null, off = null;
  let_go(W, d);
  for (let i = 0, t = 0; t < g.tc + 0.5; i++, t = i * dt) {
    at(t - 0.004, A); at(t + 0.004, B); lin.subVectors(B.p, A.p).scale(pace / 0.008); angularVelocityFromQuats(ang, A.q, B.q, 0.008 / pace); at(t, A);
    prov.push(t, A, A.p, lin, ang); bat.swing.push(t, t / pace, A, null); W.advanceTo(t);
    rec.add(t, t / pace, A, !hit && W.ball.active && W.ball.pos.z < 1.2 ? W.ball.pos : null, null);
    for (const e of W.drainEvents()) if (e.type === 'bat' && !hit) { hit = e; off = e.vel.clone(); if (sweep) sweepShot(off, e, {}); }
  }
  return what(hit, off, hit ? rec.met(hit.t, hit.local, bat.geom.bladeHalf.x) : rec.missed(), g.tc);
}

// g: the pointer's way, planned; late: s your pointer is behind the ring; dx: how far to the off side of it; track(k, planned, real): called
// each frame with s from the ball and the two bats. own(s): a pointer of your own instead, { x, y } at s from the ball (real).
export async function withMouse(id, g, d, way, { hz = 72, pace = 0.55, late = 0, dx = 0, guard = -0.05, level = 'medium', assist = 'normal', track = null, own = null } = {}) {
  const { DesktopControls, Controller, CROSS } = await import('../src/xr/input.js'), { MIRROR } = await import('../src/game/hands.js'), { POINTER } = await import('../src/xr/ghostPointer.js');
  const { W, prov, bat, rec } = world(level, assist), D = new DesktopControls(null, null), C = new Controller('right'), key = POINTER[id].key, dt = 1 / hz, o = { x: 0, y: 0 }, pose = new Pose(), planned = new Pose(), vel = { x: 0, y: 0, z: 0 };
  const at = crossingAtZ(way, -1.5), low = crossingAtZ(way, -2.2), info = { arrive: at.t, y: at.y }, comesShort = isShort(at.y), short = { pull: { x: 0, y: 1 }, cut: { x: 0, y: 1 }, z: -20, v: 30 };
  let hit = null, off = null, read = null, due = null, out = false, sim = -1.2 * pace, real = 50;
  D.batHand.set(guard + 0.04, 1.02, -1.25); D.ballY = low.y;
  let_go(W, d);
  for (let i = 0; i < 1600 && !read; i++) {
    sim += dt * pace; real += dt;
    const k = sim - g.tc - late * pace, held = k / pace > -0.45 && k / pace < 0.75, b = W.ball;
    // (your hand; then the bat it has; then what the game tells it of the ball, for the next frame)
    if (own) { const p = own(k / pace); o.x = p.x; o.y = p.y; } else g.pointer(k, o);
    D.nx = (o.x + dx) * (MIRROR.on ? -1 : 1); D.ny = o.y; D.mouseDown = key === 'loft' && held;
    D.batPose(C, real, D.sweepKey(key === 'sweep' && held)); C.gripRef.copy(C.gripPose); C._record(real, false);
    const live = sim > 0 && !hit, coming = live && !b.batted && b.pos.z < -1.1;
    D.short = null;
    if (comesShort && coming) { for (let j = 0; j < 2; j++) { const c = crossingAtZ(way, CROSS.z[j] + D.flat.off), m = j ? short.cut : short.pull; if (c) { m.x = c.x; m.y = c.y; } } short.v = b.vel.z * pace; short.z = b.pos.z + short.v / hz; D.short = short; }
    strideTo(info, sim, D.stride); D.gone = !coming;
    pose.p.copy(C.gripPose.p); pose.q.copy(C.gripPose.q); prov.push(sim, pose, pose.p, C.linVel, C.angVel); bat.swing.push(sim, real, pose, null);
    const seen = b.active && !b.batted && !out;
    if (sim > 0 && !(seen && b.pos.z < -7)) rec.add(sim, real, pose, seen && b.pos.z < 1.2 ? b.pos : null, null, D.swingVel(vel));
    if (track && sim > 0) track(k / pace, g.poseAt(k, planned), pose);
    if (due == null) { if (sim > 0 && (hit || !seen || b.pos.z > 0)) due = real + TIMING.after + 0.03; } else if (real >= due) read = (hit ? rec.met(hit.t, hit.local, bat.geom.bladeHalf.x) : rec.missed()) || { when: 'push', late: 0 };
    if (sim > 0) W.advanceTo(sim);
    for (const e of W.drainEvents()) if (e.type === 'wicket') { due ??= real + TIMING.after + 0.03; out = true; } else if (e.type === 'bat' && !hit) { hit = e; off = e.vel.clone(); if (key === 'sweep') sweepShot(off, e, {}); }
  }
  return what(hit, off, read, g.tc);
}
