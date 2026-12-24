// The ball into your pads: they are the legs you see (render/bodyShape.js, here a stand-in's), not a box under your eyes,
// and the bat gets its go at a ball that has met them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BallState } from '../src/physics/ball.js';
import { Vec3, Quat, Pose } from '../src/physics/math.js';
import { ShotEvidence } from '../src/game/shotOffered.js';
import { Seen } from '../src/game/struck.js';
import { BodyShape } from '../src/game/bodyHit.js';

let BattingSession = null;
try {
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  ({ BattingSession } = await import('../src/game/batting.js'));
} catch { BattingSession = null; }
const skip = BattingSession ? false : 'three.js is not installed (npm install)';

// head at (hx, -1.05); the feet planted `leg` m to its leg side, a pad on each; the bat `batD` m from the ball
const PAD_R = 0.113, FACE = -1.15 - PAD_R - 0.036;          // (where the middle of a ball is that touches the front pad)
function setup({ hx = 0, leg = 0.3, batD = 0.5 } = {}) {
  const ball = new BallState();
  ball.active = true; ball.vel.set(0, -1, 30);
  const out = { lbw: null, result: null };
  const legs = new BodyShape();
  for (const [x, z] of [[hx - leg + 0.03, -1.15], [hx - leg, -0.79]]) legs.add('pad', x, 0.21, z, x, 0.52, z, PAD_R);
  const g = { world: { ball }, realDt: 1 / 72, rng: () => 0.5, diff: { lbwAgainstPlayer: true },
    input: { xr: true, headPose: { p: new Vec3(hx, 1.45, -1.05) }, right: { connected: true, linVel: new Vec3(), angVel: new Vec3() } },
    playerBatProvider: { curr: { pose: new Pose(new Vec3(hx + 0.3, 0.95, -1.0), new Quat(0, 1, 0, 0)) } },
    batterShape: (yours) => { assert.equal(yours, true); return legs; }, batD, batDistance: () => g.batD };
  const s = Object.create(BattingSession.prototype);
  Object.assign(s, { game: g, path: [], seen: new Seen(), offer: new ShotEvidence(), crossedCrease: true, hit: null, noBall: false, freeHit: false,
    field: { result: () => null, keeperHold: false, keeperMissed: false }, lbw: { start: (o) => { out.lbw = o; }, notePad: (b, t) => { out.noted = { b, t }; } }, finish: (r) => { out.result = r; }, launchT: 0 });
  // (a ball that hit you has turned off you; the next frame says what it comes to)
  const at = (x, z, t) => { ball.pos.set(x, 0.3, z); s.checkLive(t); if (s.judging) { out.at = { z: ball.pos.z, vz: ball.vel.z }; s.checkLive(t + 1 / 72); } };
  return { s, g, ball, out, at };
}

test('a ball under your eyes, your legs 0.3 m to the leg side of them: no pad in its way', { skip }, () => {
  const { at, out, s, ball } = setup({ hx: 0, leg: 0.3 });
  for (let z = -1.6, t = 1; z < -0.72; z += 0.1, t += 0.01) at(0, z, t);
  assert.equal(out.lbw, null); assert.ok(!s.padPending && !ball.padded);
});

test('a ball into your front leg with the bat playing at it: the bat gets its go, and a hit means it never touched the pad', { skip }, () => {
  const { at, out, s, ball } = setup({ hx: 0, leg: 0.3, batD: 0.5 });
  at(-0.27, -1.5, 1); at(-0.27, -1.2, 1.01);
  assert.ok(s.padPending, 'waiting on the bat'); assert.equal(out.lbw, null); assert.equal(ball.padded, false);
  ball.batted = true; s.hit = { t: 1.015 };                // the bat gets there, 10 cm on
  at(-0.27, -1.1, 1.02);
  assert.ok(!s.padPending); assert.equal(out.lbw, null);
});

test('the bat misses it: the ball goes back to where it struck the pad, and that is the LBW shout', { skip }, () => {
  const { at, out, s, ball } = setup({ hx: 0.25, leg: 0.3, batD: 0.5 });
  at(-0.02, -1.5, 1); at(-0.02, -1.2, 1.01); at(-0.02, -0.9, 1.02);
  assert.equal(out.lbw, null, 'still the bat\'s go');
  at(-0.02, -0.6, 1.03);                                   // past where a late bat could reach (and well short of the stumps)
  assert.ok(out.lbw, 'given to the pad');
  assert.ok(Math.abs(out.lbw.impactState.pos.z - FACE) < 1e-3, `impact at the face of the pad: ${out.lbw.impactState.pos.z}`);
  assert.ok(ball.padded && ball.pos.z < -1.2 && ball.vel.z < 0, 'the ball comes off the pad there');
});

test('a bat nowhere near (a leave): the pad at once', { skip }, () => {
  const { at, out, ball } = setup({ hx: 0.25, leg: 0.3, batD: 1.5 });
  at(-0.02, -1.5, 1); at(-0.02, -1.2, 1.01);
  assert.ok(out.lbw && ball.padded);
});

test('the bat beside the ball all the way and never touching it: on the pad all the same (it used to go through your leg)', { skip }, () => {
  const { at, out, s } = setup({ hx: 0.25, leg: 0.3, batD: 0.2 });
  at(-0.02, -1.5, 1); at(-0.02, -1.2, 1.01); at(-0.02, -0.9, 1.02);
  assert.ok(s.padPending && !out.lbw, 'the bat has its go first');
  at(-0.02, -0.6, 1.03);
  assert.ok(out.lbw && !s.padPending); assert.ok(out.noted && out.noted.t > 1 && out.noted.t < 1.011, `told when it was: ${out.noted && out.noted.t}`);
});
