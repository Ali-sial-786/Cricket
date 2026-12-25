// The ball into the batter (game/bodyHit.js, game/struck.js): his thigh, his ribs, his arm, his helmet -- where it meets him,
// how it comes off, and what it comes to (an appeal, leg byes, a dead ball). No three.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BodyShape, meeting, turnBall, PARTS, SAID, TAKES } from '../src/game/bodyHit.js';
import { Seen, meets, pathTo, strikes, judge, edgeOnto, inHisWay, shapeNow, BLOWS, FEEL, LOOSE } from '../src/game/struck.js';
import { predict } from '../src/physics/trajectory.js';
import { BallState } from '../src/physics/ball.js';
import { Vec3, makeRng } from '../src/physics/math.js';

const R = 0.036, len = (v) => Math.hypot(v.x, v.y, v.z);
const ball = (x, y, z, vx = 0, vy = -1, vz = 33) => { const b = new BallState(); b.active = true; b.pos.set(x, y, z); b.vel.set(vx, vy, vz); return b; };
// a man on guard: helmet, trunk, thigh, an arm across in front of him; a leg in its pad and its boot, at `leg`
const man = (x = -0.3, z = -1.05, leg = x) => {
  const S = new BodyShape();
  S.add('pad', leg, 0.22, z - 0.3, leg, 0.52, z - 0.3, 0.113);
  S.add('boot', leg, 0.055, z - 0.4, leg, 0.05, z - 0.2, 0.055);
  S.add('helmet', x, 1.66, z, x, 1.62, z - 0.05, 0.13);
  S.add('body', x, 0.98, z, x, 1.37, z, 0.135);
  S.add('thigh', x - 0.05, 0.86, z - 0.15, x - 0.05, 0.56, z - 0.2, 0.108);
  S.add('arm', x + 0.1, 1.35, z - 0.1, x + 0.2, 1.1, z - 0.3, 0.06);
  return S;
};

test('a ball on its way to him meets the first of him in its path, at the front of him, however fast it goes', () => {
  const S = man(), m = meeting();
  for (const step of [0.05, 0.46, 1.4]) {                              // (a frame at 36 m/s is half a metre; a slow frame more)
    let hit = null;
    for (let z = -2.4; z < 0 && !hit; z += step) hit = S.sweep({ x: -0.3, y: 1.64, z }, { x: -0.3, y: 1.64, z: z + step }, R, m) && { ...m };
    assert.ok(hit, `went through his helmet in steps of ${step}`);
    assert.equal(hit.part, 'helmet');
    assert.ok(hit.z < -1.05 && hit.z > -1.4 && hit.nz < -0.9, JSON.stringify(hit));
  }
  const at = (x, y) => { const h = S.sweep({ x, y, z: -2 }, { x, y, z: 0 }, R, m); return h && h.part; };
  assert.equal(at(-0.3, 1.2), 'body'); assert.equal(at(-0.35, 0.7), 'thigh'); assert.equal(at(-0.12, 1.15), 'arm', 'the arm in front of his ribs');
  assert.equal(at(-0.3, 1.95), null, 'over his helmet'); assert.equal(at(0.2, 1.2), null, 'past him outside off'); assert.equal(at(-0.3, 0.3), 'pad'); assert.equal(at(-0.3, 0.05), 'boot');
});

test('it only meets what it is going into: a ball that is in him and on its way out is let go', () => {
  const S = man(), m = meeting();
  assert.ok(S.sweep({ x: -0.3, y: 1.2, z: -1.1 }, { x: -0.3, y: 1.2, z: -1.06 }, R, m) && m.u === 0, 'in him and going in: at once');
  assert.equal(S.sweep({ x: -0.3, y: 1.2, z: -1.0 }, { x: -0.3, y: 1.2, z: 0 }, R, m), null, 'in him and going out');
  assert.equal(S.sweep({ x: -0.3, y: 1.2, z: -2 }, { x: -0.3, y: 1.2, z: -2 }, R, m), null, 'a ball that does not move');
  assert.equal(new BodyShape().sweep({ x: 0, y: 1, z: -2 }, { x: 0, y: 1, z: 0 }, R, m), null);
});

test('off him: little off the ribs, plenty off a helmet, a glancing one goes on, and never faster than it came', () => {
  const rng = makeRng(5), square = { nx: 0, ny: 0, nz: -1 }, back = {};
  for (const part of PARTS) {
    let sum = 0;
    for (let i = 0; i < 200; i++) {
      const b = ball(0, 1, -1.2, 0, 0, 34); turnBall(b, part, square, rng);
      assert.ok(b.padded); assert.ok(b.vel.z < 0 && len(b.vel) < 34 * 0.62, `${part}: ${len(b.vel).toFixed(1)} m/s`);
      sum += -b.vel.z / 34;
      const g = ball(0, 1, -1.2, 0, 0, 34); turnBall(g, part, { nx: 0.97, ny: 0, nz: -0.243 }, rng);          // (14 degrees off his side)
      assert.ok(g.vel.z > 34 * 0.6 && len(g.vel) < 34.5, `${part}, off the side of him: ${g.vel.z.toFixed(1)}`);
      const o = ball(0, 1, -1.2, 0, 0, 34); turnBall(o, part, { nx: 0, ny: 0, nz: 1 }, rng); assert.equal(o.vel.z, 34, 'already on its way off him');
    }
    back[part] = sum / 200; assert.ok(SAID[part] && FEEL[part] && TAKES[part]);
  }
  // off the round top of a pad it loops up, it does not fly; off a helmet it does
  const top = (part) => { let y = 0; for (let i = 0; i < 100; i++) { const b = ball(0, 1, -1.2, 0, 0, 36); turnBall(b, part, { nx: 0, ny: Math.SQRT1_2, nz: -Math.SQRT1_2 }, rng); y = Math.max(y, b.vel.y); assert.ok(b.vel.y - b.vel.z > -1e-9, 'never back into him'); } return y; };
  assert.ok(top('pad') < 8 && top('thigh') < 8 && top('helmet') > 12, `${top('pad')} ${top('helmet')}`);
  assert.ok(back.body < 0.14 && back.helmet > 0.35 && back.body < back.thigh && back.thigh < back.arm && back.arm < back.helmet, JSON.stringify(back));
});

// --- struck.js
const seenAt = (a, b, t0 = 1, t1 = 1.014) => { const s = new Seen(); s.look(a, t0); s.look(b, t1); return s; };

test('the first of him the ball came to, where and when; the ball itself is left alone', () => {
  const run = (y, z1 = -0.8, S = man()) => { const b = ball(-0.3, y, z1, 0, 0, 33); const M = meets(b, seenAt({ x: -0.3, y, z: -1.9 }, b.pos), S); assert.ok(b.pos.z === z1 && b.pos.y === y && b.padAt == null && !b.padded); return M; };
  const boot = run(0.05), pad = run(0.3), thigh = run(0.8), ribs = run(1.2), head = run(1.64);
  assert.deepEqual([boot, pad, thigh, ribs, head].map((S) => S.part), ['boot', 'pad', 'thigh', 'body', 'helmet']);
  for (const S of [boot, pad, thigh, ribs, head]) {
    assert.ok(S.impact.pos.z < -0.9 && S.impact.pos.z > -1.9, `${S.part} at ${S.impact.pos.z}`);
    assert.ok(S.at > 1 && S.at < 1.014 && S.n.nz < 0 && S.padAt.part === S.part && S.impact.padAt === S.padAt);
  }
  assert.ok(Math.abs(pad.impact.pos.z - (-1.35 - 0.113 - 0.036)) < 1e-9, 'at the face of the pad');
  // nothing about him any more: batted, off him once, thrown, going away from him, past the stumps
  for (const f of [(b) => { b.batted = true; }, (b) => { b.padded = true; }, (b) => { b.thrown = true; }, (b) => { b.vel.z = -3; }, (b) => { b.active = false; }, (b) => { b.pos.z = 0.7; }]) {
    const b = ball(-0.3, 1.2, -0.8); f(b); assert.equal(meets(b, seenAt({ x: -0.3, y: 1.2, z: -1.9 }, b.pos), man()), null);
  }
  const b = ball(-0.3, 1.2, -0.8); assert.equal(meets(b, seenAt({ x: -0.3, y: 1.2, z: -1.9 }, b.pos), null), null, 'no figure (a test, the menu): nothing to hit');
});

test('off the bat the ball starts a new line: what it passed before that is not what it hits', () => {
  const s = new Seen(); s.look({ x: 0, y: 1, z: -2 }, 1); s.turned({ x: 0.1, y: 0.9, z: -1.5 }, 1.01); s.look({ x: 0.4, y: 0.9, z: -1.2 }, 1.02);
  assert.deepEqual([s.from.x, s.from.y, s.from.z, s.t0, s.t1], [0.1, 0.9, -1.5, 1.01, 1.02]);
  s.reset(); s.look({ x: 0, y: 1, z: -2 }, 3); assert.equal(s.from, null);
});

// a session as strikes() sees it
function session({ yours = false, field = true, lbw = true, noBall = false, freeHit = false, quiet = false } = {}) {
  const log = { finish: null, lbw: null, hits: [], said: [], blow: [], tape: null, pads: [], react: [], pulses: 0 };
  const c = { pulse: () => { log.pulses++; } };
  const g = { world: { ball: new BallState(), time: 1.02 }, rng: makeRng(9), diff: { lbwAgainstPlayer: lbw }, ui: { prompt: (s) => log.said.push(s) }, crowdReact: (k) => log.react.push(k),
    blow: (p) => log.blow.push(p), replay: { struck: (t, p) => { log.tape = { t, z: p.z }; } }, input: { left: c, right: c } };
  const s = { game: g, path: [{ x: -0.3, y: 0.5, z: -3 }, { x: -0.3, y: 0.5, z: -0.8 }], wide: true, noBall, freeHit, state: 'live', byes: null, struck: null,
    field: field ? { onHit: (b, t, pr, o) => log.hits.push(o) } : null, finish: (r) => { log.finish = r; },
    lbw: { notePad: (b, t) => log.pads.push(t), fieldersQuiet: () => quiet, start: (o) => { log.lbw = o; } } };
  const go = (y, { x = -0.3, vx = 0, vy = -1, offered = true, leg = -0.3 } = {}) => {
    const b = g.world.ball; b.active = true; b.pos.set(x, y, -0.8); b.vel.set(vx, vy, 33);
    const S = meets(b, seenAt({ x, y, z: -1.9 }, b.pos, 1, 1.014), man(-0.3, -1.05, leg));
    strikes(s, S, 1.02, { offered, yours });
    assert.ok(b.padded && s.judging && !log.finish && !log.lbw && !log.hits.length && s.struck === S.part, 'off him in this frame; what it comes to in the next');
    g.eventFrame = false; const r = judge(s, 1.034);
    assert.ok(g.eventFrame && !s.judging);
    return { S, r };
  };
  return { s, g, log, go };
}

test('in the ribs: not a wide, nobody appeals; dead at his feet, and told what it was', () => {
  for (const yours of [false, true]) {
    const A = session({ yours }), { r } = A.go(1.2);
    assert.equal(r, 'dead'); assert.equal(A.log.lbw, null); assert.equal(A.s.wide, false); assert.equal(A.s.struck, 'body');
    assert.deepEqual(A.log.finish, yours ? { kind: 'beaten', padded: true, part: 'body' } : { kind: 'dot', padded: true, part: 'body' });
    assert.deepEqual(A.log.blow, ['body']); assert.ok(A.g.eventFrame);
    assert.equal(A.log.pulses, yours ? 2 : 0, 'felt in your hands only when it is you');
    assert.ok(Math.abs(A.log.tape.t - A.log.pads[0]) < 1e-9 && A.log.tape.t < 1.014 && A.log.tape.z < -1.1, 'on the tape and in the contact log where and when it was');
    assert.ok(A.g.world.ball.padded && A.g.world.ball.vel.z < 8);
  }
});

test('a glancing blow that runs away is in play: leg byes, with a shot or a blow on the body; none if he padded it away', () => {
  const thin = { x: -0.17, y: 1.64, vx: 0 };
  const A = session(), a = A.go(1.64, { x: -0.17 });
  assert.equal(a.S.part, 'helmet'); assert.equal(a.r, 'play', `v ${JSON.stringify(A.g.world.ball.vel)}`);
  assert.deepEqual(A.s.byes, { t: 1.034, leg: 'helmet' }); assert.deepEqual(A.log.hits, [{ byes: true, offHim: true }]); assert.equal(A.log.finish, null);
  const B = session(), b = B.go(1.64, { x: thin.x, offered: false }); assert.equal(b.r, 'play', 'struck while getting out of the way: leg byes too (Law 23.2)');
  // off the edge of the pad, wide of the stumps: with a shot they may run, with none it is dead
  const C = session(), c = C.go(0.3, { x: -0.42, vx: -4 }); assert.equal(c.S.part, 'pad'); assert.equal(c.r, 'play');
  const D = session({ yours: true }), d = D.go(0.3, { x: -0.42, vx: -4, offered: false }); assert.equal(d.r, 'dead', 'no shot offered: no leg byes');
  // the nets: nobody runs
  const E = session({ yours: true, field: false }), e = E.go(1.64, { x: -0.17 }); assert.equal(e.r, 'dead'); assert.ok(LOOSE > 5);
});

test('off one part of him into another (the top of a pad, then the thigh above it): turned again, never on through him', () => {
  let twice = 0, n = 0; const m = meeting(), back = { x: 0, y: 0, z: 0 };
  for (let y = 0.05; y < 1.78; y += 0.03) for (let x = -0.47; x < -0.12; x += 0.05) {
    const A = session(), b = A.g.world.ball; b.active = true; b.pos.set(x, y, -0.8); b.vel.set(0, -2, 36);
    const S = meets(b, seenAt({ x, y, z: -1.9 }, b.pos, 1, 1.014), man());
    if (!S) continue;
    n++; A.g.world.time = S.at;                                         // (seen at once: where it left him)
    strikes(A.s, S, 1.02);
    if (Math.hypot(b.pos.x - S.impact.pos.x, b.pos.y - S.impact.pos.y, b.pos.z - S.impact.pos.z) > 1e-6) twice++;
    back.x = b.pos.x + b.vel.x * 0.03; back.y = b.pos.y + b.vel.y * 0.03; back.z = b.pos.z + b.vel.z * 0.03;
    assert.equal(man().sweep(b.pos, back, R, m), null, `into his ${m.part} at ${x.toFixed(2)}, ${y.toFixed(2)} after his ${S.part}`);
  }
  assert.ok(n > 200 && twice > 5, `${n} balls, ${twice} met two parts of him`);
});

test('on the pads in front: the appeal, with the path only as far as him; a no-ball, a free hit or easy: none', () => {
  const plumb = (o, k = {}) => { const A = session(o); return { ...A, ...A.go(0.3, { x: -0.05, vx: 0.3, leg: -0.06, ...k }) }; };
  const A = plumb({}); assert.equal(A.r, 'review'); assert.equal(A.s.state, 'review');
  assert.equal(A.log.lbw.by, 'fielders'); assert.equal(A.log.lbw.shotOffered, true); assert.equal(A.log.lbw.playerIsBatter, false);
  const P = A.log.lbw.path; assert.ok(P[P.length - 1].z < -1.2 && P.length === 2, JSON.stringify(P));
  assert.equal(plumb({ quiet: true }).log.lbw.by, 'offer', 'they keep quiet: yours to appeal for');
  assert.equal(plumb({ yours: true, quiet: true }).log.lbw.by, 'fielders', 'against you there is no offer');
  assert.ok(plumb({ yours: true }).log.lbw.playerIsBatter);
  for (const o of [{ noBall: true }, { freeHit: true }, { yours: true, lbw: false }]) { const B = plumb(o); assert.equal(B.log.lbw, null, JSON.stringify(o)); assert.notEqual(B.r, 'review'); }
  // the nets: no appeal, but you are told
  const N = plumb({ yours: true, field: false }); assert.equal(N.r, 'dead'); assert.equal(N.log.finish.plumb, true);
  const M = plumb({ yours: true, field: false }, { x: -0.42, vx: -4, leg: -0.3 }); assert.ok(M.log.finish && !M.log.finish.plumb, 'going down leg');
});

test('an edge into his ribs goes on from there, still off the bat; onto the pads it may be a shout (the review finds the bat)', () => {
  const s = new Seen(), b = ball(-0.3, 1.2, -0.8, 0, 0, 25); b.batted = true;
  s.look({ x: -0.3, y: 1.2, z: -1.9 }, 1); s.look(b.pos, 1.01);
  const log = []; const ses = { game: { world: { ball: b }, rng: makeRng(2) }, lbw: { notePad: (i) => log.push(i.pos.z) }, field: null, struck: null };
  assert.equal(edgeOnto(ses, man(), s, 0.05, 1.01, { law: true }), 'play');
  assert.ok(b.batted && b.padded && b.vel.z < 0 && b.pos.z < -1.1 && log.length === 1 && ses.struck === 'body');
  const onPad = (law) => {
    const e = ball(-0.3, 0.3, -0.8, 0, 0, 25), q = new Seen(); e.batted = true; q.look({ x: -0.3, y: 0.3, z: -1.9 }, 1); q.look(e.pos, 1.01); let asked = null;
    const S = { game: { world: { ball: e }, rng: makeRng(2) }, path: [1, 2], field: null, lbw: { notePad() {}, batPad: (bb, at, o) => { asked = { z: bb.pos.z, at, ...o }; o.turn(); return 'appeal'; } } };
    return { r: edgeOnto(S, man(), q, 0.05, 1.01, { law, yours: true, offered: true }), asked, e };
  };
  const p = onPad(true); assert.equal(p.r, 'appeal'); assert.ok(p.asked.z < -1.4 && p.asked.at.part === 'pad' && p.asked.playerIsBatter && p.asked.shotOffered && p.e.padded && p.e.vel.z < 0);
  const n = onPad(false); assert.equal(n.r, 'play', 'a free hit, a no-ball, easy, the nets: no shout'); assert.equal(n.asked, null);
  // long after the bat, or going away from him: nothing
  const c = ball(-0.3, 1.2, -0.8, 0, 0, 25); c.batted = true; ses.game.world.ball = c;
  assert.equal(edgeOnto(ses, man(), s, 0.9, 1.01), null); c.vel.z = -20; assert.equal(edgeOnto(ses, man(), s, 0.05, 1.01), null);
});

test('he is only looked at while the ball is about him', () => {
  let n = 0; const S = man(), g = { world: { ball: ball(0, 1, -10) }, batterShape: (yours) => { n++; assert.equal(yours, true); return S; } };
  assert.equal(shapeNow(g, true), null); g.world.ball.pos.z = -3; assert.equal(shapeNow(g, true), S); g.world.ball.pos.z = 2; assert.equal(shapeNow(g, true), null);
  assert.equal(n, 1); assert.equal(shapeNow({ world: g.world }, true), null, 'no figure');
  assert.ok(BLOWS.has('helmet') && !BLOWS.has('pad') && !BLOWS.has('thigh'));
  const P = pathTo([{ z: -4 }, { z: -3 }, { z: -0.8 }], { impact: { pos: { x: 0, y: 1, z: -1.2 } } }); assert.deepEqual(P.map((p) => p.z), [-4, -3, -1.2]);
});

// --- with three.js: your batter on a monitor, the computer's, the tape
let T = null;
try {
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  globalThis.addEventListener ??= () => {};
  const [{ BattingSession }, { DesktopControls }, { leaveKind }, { Replay }] = await Promise.all([import('../src/game/batting.js'), import('../src/xr/input.js'), import('../src/render/strokes.js'), import('../src/game/replay.js')]);
  T = { BattingSession, DesktopControls, leaveKind, Replay };
} catch { T = null; }
const skip = T ? false : 'three.js is not installed (npm install)';

// a ball bowled at him on a monitor, nothing done about it (or a swing at `swing` s before it arrives; up: with the bat lifted): what his batter does
function comesAt(x, y, { swing = 9, xr = false, hz = 72, vz = 34, sweep = false, up = false } = {}) {
  const b = new BallState(), D = { angV: 0, swing: up ? -1.9 : -0.6 }, me = { x: -0.4, z: -1.05 };
  const s = Object.assign(Object.create(T.BattingSession.prototype), { game: { world: { ball: b }, input: { xr, desktop: D } }, state: 'live', hit: null, played: false, duckK: 0, away: { k: 0, bat: 0, down: 0, side: 0 }, body: () => me, sweepHeld: () => sweep });
  b.active = true; const at = me.z + 0.15; let best = 0, atHim = null, from = null;
  for (let t = -0.55; t < 1; t += 1 / hz) {
    // (as it is off the pitch: up to him and on over him)
    b.vel.set(0, 3 - 9.8 * (t + 0.3), vz); b.pos.set(x, y + (3 - 9.8 * 0.3) * t - 4.9 * t * t, at + vz * t);
    D.angV = -t < swing ? (swing < 9 ? 6 : 0) : 0;
    s.stepAway(1 / hz, t); best = Math.max(best, s.away.k); if (from == null && s.away.k > 0) from = -t; if (atHim == null && t >= -1e-9) atHim = { ...s.away };
  }
  return { ...atHim, best, from, after: s.away.k };
}

test('on a monitor he gets out of the way of a short ball you do not play at: under it, or inside it; up again after it', { skip }, () => {
  const head = comesAt(-0.1, 1.6), throat = comesAt(-0.2, 1.35), ribsLeg = comesAt(-0.3, 1.1), ribsOff = comesAt(0, 1.1);
  for (const [n, r, y] of [['at his head', head, 1.6], ['at his throat', throat, 1.35]]) {
    assert.ok(r.k > 0.99 && r.down >= 0.45 && r.side === 0, `${n}: ${JSON.stringify(r)}`);
    assert.ok(1.61 - r.down + 0.14 < y - 0.036, `${n}: his helmet is under it (${(1.75 - r.down).toFixed(2)} m)`); assert.equal(r.after, 0, 'on his feet again');
  }
  assert.ok(ribsLeg.k > 0.99 && ribsLeg.down === 0 && ribsLeg.side > 0.2, `inside a ball at his ribs: ${JSON.stringify(ribsLeg)}`);
  assert.ok(ribsOff.k > 0.99 && ribsOff.side < -0.2, 'the other way from one on the other side of him');
  // nothing to get out of the way of: past him, at his hips, over his head anyway; and in the headset you do it yourself
  for (const [n, r] of [['outside off', comesAt(0.4, 1.5)], ['down leg', comesAt(-0.75, 1.5)], ['at his hips', comesAt(-0.1, 0.85)], ['over him', comesAt(-0.1, 2.1)], ['in the headset', comesAt(-0.1, 1.6, { xr: true })]]) assert.equal(r.best, 0, n);
  // you are playing at it: he stays
  assert.equal(comesAt(-0.1, 1.6, { swing: 0.5 }).best, 0); assert.equal(comesAt(-0.1, 1.6, { sweep: true }).best, 0);
  const late = comesAt(-0.1, 1.6, { swing: 0.12 }); assert.ok(late.best > 0.5 && late.k < 1 && late.after === 0, 'a late swing: he comes up to it');
  assert.ok(late.bat < 0.02 && late.k > 0.3, `...his bat ahead of him: ${JSON.stringify(late)}`);
  // the bat lifted for a stroke: he waits longer for you to play it before he goes
  const lifted = comesAt(-0.1, 1.6, { up: true }), slack = comesAt(-0.1, 1.6), set = comesAt(-0.1, 1.6, { up: true, swing: 0.21 });
  assert.ok(lifted.from < 0.21 && lifted.from > 0.15 && slack.from > 0.3, `he goes ${lifted.from.toFixed(2)} and ${slack.from.toFixed(2)} s before it`); assert.equal(set.best, 0, 'and a stroke begun before that keeps him up');
});

test('...and his hands drop with him: low and laid back under it, at his guard inside it; back where the mouse has them', { skip }, () => {
  const dom = { addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1, height: 1 }) };
  const pose = (away) => { const D = new T.DesktopControls(dom, null), R = { gripPose: { p: new Vec3(), q: null } }; R.gripPose.q = new D._q.constructor(); D.nx = 0; D.ny = 0; D.away = away; D.batPose(R, 1); const q = R.gripPose.q; return { p: R.gripPose.p.clone(), toe: new Vec3(0, -1, 0).applyQuat(q), l: Math.hypot(q.x, q.y, q.z, q.w) }; };
  const way = (bat, down, side) => pose({ k: 1, bat, down, side }), plain = pose(null), none = way(0, 0.5, 0), duck = way(1, 0.5, 0), sway = way(1, 0, 0.24), half = way(0.5, 0.5, 0);
  assert.deepEqual(none, plain, 'nothing about: the bat is where the mouse has it, to the last digit');
  assert.ok(duck.p.y < 0.65 && duck.p.y < plain.p.y - 0.3, `hands at ${duck.p.y.toFixed(2)} m`); assert.ok(Math.abs(duck.toe.z) > 0.7, 'the bat laid back');
  assert.ok(duck.p.y - 0.75 * Math.abs(duck.toe.y) > 0.05, 'and its toe not in the ground');
  assert.ok(sway.p.x > plain.p.x + 0.2 && sway.p.y < plain.p.y, 'with him, to the side he sways to');
  assert.ok(half.p.y < plain.p.y && half.p.y > duck.p.y && Math.abs(half.l - 1) < 1e-9);
});

test('the computer\'s batter sways only from a ball outside his head: straight at him he ducks; lifted arms only over a ball below them', { skip }, () => {
  const kind = (xb, yb, duck, t0) => T.leaveKind({ info: { xb, yb }, shot: { type: 'leave', duck }, t0 });
  let sways = 0;
  for (let i = 0; i < 200; i++) {
    const t0 = i * 0.137;
    for (const x of [-0.6, -0.4, -0.25]) assert.equal(kind(x, 1.45, true, t0), null, `at x ${x}: under it`);
    if (kind(0, 1.45, true, t0) === 'sway') sways++;
    assert.notEqual(kind(0, 1.0, false, t0), 'shoulder', 'rib high over off stump'); assert.notEqual(kind(0.35, 1.0, false, t0), 'late');
    assert.notEqual(kind(0.3, 0.6, false, t0), 'sway');
  }
  assert.ok(sways > 60 && sways < 140, `${sways} of 200 swayed from`);
  assert.equal(T.leaveKind({ info: { xb: 0, yb: 1 }, shot: { type: 'drive' }, t0: 1 }), null);
});

test('the tape: the frames in which the ball went on through him are put right, and it is kept exactly where it met him', { skip }, () => {
  const N = 20, stride = 20, R = Object.assign(Object.create(T.Replay.prototype), { active: false, marks: { release: 0.5 }, stride, count: N, buf: new Float32Array(N * stride), keyHead: 0, keyT: new Float64Array(8), keyP: new Float32Array(24), slotAt: (i) => i, timeAt: (i) => 1 + i / 72 });
  for (let i = 0; i < N; i++) { R.buf[i * stride + 7] = -0.3; R.buf[i * stride + 8] = 1.2; R.buf[i * stride + 9] = -9 + 0.46 * i; }
  const t = 1 + 16.4 / 72, p = { x: -0.3, y: 1.2, z: -1.2 }, v = { x: 1, y: 0, z: -4 };
  R.struck(t, p, v);
  assert.ok(Math.abs(R.buf[16 * stride + 9] - (-9 + 0.46 * 16)) < 1e-5, 'before it: as it was');
  for (const i of [17, 18, 19]) { const d = (i - 16.4) / 72; assert.ok(Math.abs(R.buf[i * stride + 9] - (-1.2 - 4 * d)) < 1e-5 && Math.abs(R.buf[i * stride + 7] - (-0.3 + d)) < 1e-5, `frame ${i}`); }
  assert.equal(R.marks.pad, t); assert.ok(R.keyT[0] === t && Math.abs(R.keyP[2] + 1.2) < 1e-6 && R.keyHead === 1);
  // off one part of him into another: from the first to the second, and away from there
  const q = { x: -0.3, y: 1.3, z: -1.1 }, took = 1.2 / 72; R.struck(t, p, v, took, q);
  assert.ok(Math.abs(R.buf[17 * stride + 8] - 1.25) < 1e-5 && Math.abs(R.buf[17 * stride + 9] + 1.15) < 1e-5, 'half way to the second');
  assert.ok(Math.abs(R.buf[19 * stride + 9] - (-1.1 - 4 * (2.6 - 1.2) / 72)) < 1e-5 && Math.abs(R.buf[19 * stride + 8] - 1.3) < 1e-5);
});

test('off him and then his bat, before anyone had said anything: it is in play off the bat, no leg byes and no shout', () => {
  for (const yours of [false, true]) for (const y of [0.3, 1.2, 1.64]) {
    const { s, g, log } = session({ yours }), b = g.world.ball;
    b.active = true; b.pos.set(-0.3, y, -0.8); b.vel.set(0, -1, 33);
    strikes(s, meets(b, seenAt({ x: -0.3, y, z: -1.9 }, b.pos, 1, 1.014), man()), 1.02, { offered: true, yours });
    s.hit = { t: 1.025 };                                    // (the bat met it in the same frame: the fielders are after it already)
    assert.equal(judge(s, 1.034), 'play'); assert.equal(s.judging, null); assert.equal(s.byes, null);
    assert.ok(!log.hits.length && !log.lbw && !log.finish, 'not planned again as a ball that never touched the bat');
  }
});

test('whether he is in the way of a ball off the edge, and until when', () => {
  const path = (x, y, vx, vy, vz) => { const b = ball(x, y, -1.9, vx, vy, vz); b.batted = true; b.bouncesSinceBat = 0; return predict(b, { maxTime: 2 }).samples; };
  const t = inHisWay(man(), path(-0.3, 0.5, 0, 0, 25)); assert.ok(t > 0.01 && t < 0.05, `onto his pad: ${t}`);
  assert.equal(inHisWay(man(), path(0.1, 0.9, 1.5, 1, 25)), 0, 'past him to slip'); assert.equal(inHisWay(man(), path(-0.3, 0.5, 0, 0, 25), 0), 0, 'not within the time'); assert.equal(inHisWay(null, path(-0.3, 0.5, 0, 0, 25)), 0, 'no figure');
});
