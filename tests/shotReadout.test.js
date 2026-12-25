// What the board says of a shot. The launch angle is the ball's as it left the bat, read with which way it went (a top edge
// that climbs over your shoulder is not a low drive), and a second touch of the bat re-reads it. A moment after the ball comes
// the shot card: how it was timed and where it met the bat (timing.js), noted with the ball in the innings too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BattingSession, launchAngle, shotWhere, shotNumbers, batWork } from '../src/game/batting.js';
import { BallState } from '../src/physics/ball.js';
import { BatGeometry } from '../src/physics/bat.js';
import { Pose, Vec3 } from '../src/physics/math.js';
import { Innings } from '../src/game/scoring.js';

test('launch angle: degrees above the horizontal, whichever way the ball goes', () => {
  assert.equal(Math.round(launchAngle({ x: 0, y: 0, z: -20 })), 0);
  assert.equal(Math.round(launchAngle({ x: 10, y: 10, z: 0 })), 45);
  assert.equal(Math.round(launchAngle({ x: 0, y: 4, z: 17 })), 13);       // behind, 13° up
  assert.equal(Math.round(launchAngle({ x: 0, y: -3, z: -10 })), -17);    // into the ground
  assert.ok(launchAngle({ x: 0.3, y: 25, z: 0.5 }) > 85);                 // skied
});

test('shot direction: the fielding position it went to (right-hander: off side +x, bowler -z)', () => {
  const at = (x, z) => shotWhere({ x, y: 1, z });
  assert.equal(at(0.5, -20), 'straight');
  assert.equal(at(6, -18), 'mid-off');
  assert.equal(at(-6, -18), 'mid-on');
  assert.equal(at(15, -12), 'cover');
  assert.equal(at(-15, -9), 'midwicket');
  assert.equal(at(20, 0), 'point');
  assert.equal(at(-20, 0), 'square leg');
  assert.equal(at(6, 15), 'third man');
  assert.equal(at(-6, 15), 'fine leg');
  assert.equal(at(0.3, 20), 'over the keeper');
  assert.equal(shotWhere({ x: 0.2, y: 20, z: 0.3 }), 'straight up');
});

test('the numbers: a top edge over the shoulder reads its real launch and fine leg, not a low shot', () => {
  const h = { exit: 17.5, launch: launchAngle({ x: -4, y: 4, z: 16.5 }), dir: { x: -4, y: 4, z: 16.5 }, carry: 18 }, r = shotNumbers(h);
  assert.equal(r[0], '63 km/h · fine leg · 13° up · 18 m');
  for (let i = 1; i < r.length; i++) assert.ok(r[i].length < r[i - 1].length, 'each shorter than the one before');
  assert.equal(shotNumbers({ ...h, launch: 1, dir: { x: 0, y: 0, z: -20 } })[0], '63 km/h straight, along the ground');
  assert.equal(shotNumbers({ ...h, launch: -9, dir: { x: 15, y: -2, z: -12 } })[0], '63 km/h to cover, along the ground');
});

test('your own part in it: the bat, and the backlift when the swing reports one (h.load 0..1)', () => {
  assert.equal(batWork({ batSpeed: 14.2, load: 0.734 }), 'Bat 51 km/h · backlift 73%');
  assert.equal(batWork({ batSpeed: 14.2 }, 20), 'Bat 72 km/h');
});

test('read-out: struck a second time, the read-out is of the ball as it finally left the bat', () => {
  const ball = new BallState();
  ball.active = true; ball.pos.set(-0.3, 1.6, -1.0); ball.vel.set(-4, 4, 16.5);
  const g = {
    world: { ball }, input: { right: { buttons: { squeeze: { pressed: false } } } },
    ui: { setHud() {}, prompt() {} }, say() {}, cheer() {}, crowdReact() {}, settings: {}, rng: () => 0.5,
  };
  const s = new BattingSession(g, { kind: 'nets' });
  s.state = 'live'; s.shotName = '';
  s.onEvent({ type: 'bat', batId: 'player', t: 5, quality: 0.05, isEdge: true, batSpeed: 30, face: 'front' });
  assert.equal(Math.round(s.hit.launch), 13);
  ball.vel.set(-0.5, 18, 2);                                    // the bat came round into it again
  s.onEvent({ type: 'bat', batId: 'player', t: 5.2, quality: 0.1, isEdge: true, batSpeed: 25, face: 'front' });
  assert.ok(s.hit.launch > 80, `launch ${s.hit.launch}`);
  assert.match(shotNumbers(s.hit)[0], /straight up/);
});

// A ball at you and a swing at it, through the session's own frames: `down` the real time the bat is through at (the ball is
// there at 1), what the bat met (or null), a match's innings or the nets.
const G = new BatGeometry(), X = new Vec3(1, 0, 0);
function face({ down = 1, met = null, innings = null, offered = true, balls = 1 } = {}) {
  const ball = new BallState(), hud = {}, chimes = [];
  const g = {
    world: { ball }, input: { xr: null, right: { connected: true, buttons: { squeeze: { pressed: false } } }, desktop: { aim: 0, swingVel: () => null } }, playerBatProvider: { curr: { pose: new Pose() } },
    ui: { setHud(p) { Object.assign(hud, p); }, prompt() {}, setBoard() {} }, say() {}, cheer() {}, crowdReact() {}, sample(n) { chimes.push(n); }, settings: { machine: { paceKmh: 130, length: 6.5, line: 0 } }, rng: () => 0.5, realNow: 0, clock: 0, contacts: { events: [] },
  };
  const s = new BattingSession(g, { kind: innings ? 'chase' : 'nets', innings });
  s.body = () => ({ x: 0, z: -1 }); s.shotName = '';
  for (let k = 0; k < balls; k++) {
    Object.assign(ball.reset(), { active: true, batted: false }); s.state = 'live'; s.hit = null; s.shot = null; s.logged = null; s.swing.reset(); s.swingOn = true; s.swingDue = null; g.contacts.events.length = 0; hud.shot = null;
    s.offer.reset(); if (offered) Object.defineProperty(s.offer, 'offered', { value: true, configurable: true, writable: true });
    for (let i = 0; i < 110; i++) {
      const rt = i / 72, u = Math.min(1, Math.max(0, (rt - down) / 0.24 + 0.5)), p = g.playerBatProvider.curr.pose;
      g.realNow = k * 10 + rt;
      p.p.set(0.05, 0.98, -1.2); p.q.setFromAxisAngle(X, -1.5 + 3 * (u * u * u * (u * (6 * u - 15) + 10)));
      ball.pos.set(0.05, 0.98 + G.sweetY, -1.2 + (rt - 1) * 30);
      if (met && rt >= 1 && !s.hit) {
        ball.batted = true; ball.vel.set(3, 2, -30); g.contacts.events.push({ type: 'bat', batId: 'player', edge: met.edge || null, where: met.where });
        s.onEvent({ type: 'bat', batId: 'player', t: k * 10 + 1, quality: 0.9, isEdge: !!met.edge, batSpeed: 20, load: met.load, face: 'front', local: { x: met.x || 0, y: G.sweetY + (met.y || 0), z: G.faceZ } });
        ball.vel.set(3, 2, -30);
      }
      if (s.swingOn) s.watchSwing(k * 10 + rt);
    }
  }
  return { s, hud, chimes };
}

test('the shot card: a miss says early or late and by how much, a hit where on the bat and what came of it', () => {
  const late = face({ down: 1.07 }).hud.shot;
  assert.equal(late.read.when, 'late'); assert.match(late.what, /^Late by 0\.0[678] s$/); assert.equal(late.lines.length, 1);
  const good = face({ met: { x: 0.01 } });
  assert.equal(good.hud.shot.what, 'Out of the middle, on time'); assert.match(good.hud.shot.lines[0], /^Bat \d+ km\/h$/); assert.ok(Array.isArray(good.hud.shot.lines[1]));
  assert.equal(good.s.stats.time, 1); assert.equal(good.s.stats.late, 0);
  assert.equal(face({ met: { x: 0.01, load: 0.2 } }).hud.shot.lines[0], 'Lift the bat higher for more power');
  assert.equal(face({ met: { x: -0.07, edge: 'outside', where: 'edge' } }).hud.shot.what, 'Outside edge, on time');
  assert.equal(face({ met: { y: 0.3, where: 'glove' } }).hud.shot.what, 'Off the glove, on time');
  // left alone: nothing to say
  assert.equal(face({ down: 9, offered: false }).hud.shot, null);
});

test('in a match the card has the numbers, the ball in the innings its timing, and the coach keeps quiet', () => {
  const innings = new Innings({ balls: 30, wickets: 5 }), { s, hud, chimes } = face({ down: 0.93, met: { x: 0.01 }, innings, balls: 5 });
  assert.equal(hud.shot.read.when, 'early'); assert.equal(hud.shot.lines.length, 1); assert.match(hud.shot.lines[0][0], /km\/h/);
  assert.equal(hud.shot.tip, undefined); assert.equal(chimes.length, 0);
  innings.record({ runs: 4, boundary: 4 }); s.noteTiming(innings.log[0]);
  assert.equal(innings.log[0].when, 'early'); assert.equal(innings.log[0].spot, 'middle');
  // (the ball already in the book when the swing is read: there too)
  const b = new Innings({ balls: 6, wickets: 2 }), m = face({ innings: b }); b.record({ runs: 0 }); m.s.logged = b.log[0]; m.s.swing.reset(); m.s.hit = null;
  m.s.noteTiming(b.log[0]); assert.ok(b.log[0].when); assert.equal(b.log[0].spot, undefined, 'a miss met no part of the bat');
});

test('in the nets the coach speaks up when it keeps happening, in words for what you have in your hands', () => {
  const one = face({ down: 1.07, balls: 2 }); assert.equal(one.hud.shot.tip, undefined);
  const { hud, chimes } = face({ down: 1.07, balls: 4 });
  assert.equal(chimes.length + (hud.shot.tip ? 1 : 0) > 0, true);
  const low = face({ met: { y: -0.2 }, balls: 3 });
  assert.match(low.hud.shot.tip || '', /\(Shift\)$/);
});

test('a touch of the bat after the ball is dead (back off the broken stumps) shows nothing', () => {
  const ball = new BallState();
  ball.active = true; ball.pos.set(0, 0.4, -0.3); ball.vel.set(0.5, 1, -3);
  let hud = null;
  const g = {
    world: { ball }, input: { right: { buttons: { squeeze: { pressed: false } } } },
    ui: { setHud(p) { hud = p; }, prompt() {} }, say() {}, cheer() {}, crowdReact() {}, settings: {}, rng: () => 0.5,
  };
  const s = new BattingSession(g, { kind: 'nets' });
  s.state = 'settle'; s.shotName = '';
  s.onEvent({ type: 'bat', batId: 'player', t: 7, quality: 0.95, isEdge: false, batSpeed: 3, face: 'front' });
  assert.ok(!s.hit);
  assert.equal(hud, null, 'nothing said');
  s.state = 'live';
  s.onEvent({ type: 'bat', batId: 'player', t: 8, quality: 0.95, isEdge: false, batSpeed: 20, face: 'front' });
  assert.ok(s.hit && /MIDDLED/.test(hud.big));
});
