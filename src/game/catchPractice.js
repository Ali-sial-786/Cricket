// Catching practice (the menu, beside the nets): a set of balls hit to you by the striker at the far
// crease -- his own swing, the sound of the bat -- and nothing to bowl. You are stood at a fielding spot
// for each ball (you never walk: only arms and a lean) and take it with the match's own catch code
// (catching.js CatchRun): flat catches at the ring, high skiers to the deep, steeplers straight up, catches
// on the rope, or a mix. The streak and the best streak count; the level sets the hang time and how far
// from your hand a catch still sticks. A short card at the end.
import { CONFIG } from '../config.js';
import { BallState } from '../physics/ball.js';
import { predict } from '../physics/trajectory.js';
import { groundDistance, PITCH } from '../physics/pitch.js';
import { Vec3, clamp, hypot2 } from '../physics/math.js';
import { CatchRun, cutTime, shoulderStand, sampleAt } from './catching.js';
import { SHOTS } from './aiBatter.js';
import { said } from './hands.js';
import { MEDALS } from './challenges.js';
import { opened, called, boardOf, finished } from './challengePlay.js';

export const DRILLS = {
  mixed: { name: 'Mixed', sub: 'A bit of everything' },
  ring: { name: 'Ring catches', sub: 'Flat and hard, inside the circle' },
  deep: { name: 'High skiers', sub: 'Out in the deep, a long way up' },
  steepler: { name: 'Steeplers', sub: 'Straight up off the top edge' },
  rope: { name: 'On the rope', sub: 'Take it inside the boundary' },
};
// Per level: x CONFIG.catching.handRadius, and the hang time (s) range of each kind of ball.
// shoulder: the share of High skiers that are over the shoulder (running back from the ring, catching.js
// shoulderStand); wide: the share of ring catches that come wide of you, a one-handed stretch (0.45-0.65 m
// to the side, knee to head high).
export const LEVELS = {
  easy: { radius: 1.15, ring: [1.25, 1.55], deep: [3.6, 4.2], steepler: [3.9, 4.3], rope: [3.8, 4.2], high: 0.15, shoulder: 0.3, wide: 0.15 },
  medium: { radius: 1.0, ring: [1.0, 1.3], deep: [3.2, 3.8], steepler: [4.2, 4.7], rope: [3.4, 3.9], high: 0.35, shoulder: 0.4, wide: 0.3 },
  hard: { radius: 0.85, ring: [0.8, 1.05], deep: [2.8, 3.4], steepler: [4.4, 4.9], rope: [3.0, 3.5], high: 0.6, shoulder: 0.5, wide: 0.4 },
};
export const SET_BALLS = 10;
// Where the bat meets it: the striker's drive, at the batting crease.
export const CONTACT = { x: 0.05, y: 0.62, z: SHOTS.drive.zc };
// Square of the wicket nobody drives: to leg he pulls one that is up at his waist, to the off he cuts one wide of him. By the way
// the ball goes (rad from straight back past the bowler, off side +): the stroke, where the bat meets it, and how far round it is played.
const SWINGS = [
  { type: 'pull', from: { x: 0.02, y: 1.02, z: SHOTS.pull.zc }, to: -0.4, round: [-1.05, -0.56] },
  { type: 'drive', from: CONTACT, to: 0.8, round: [-0.4, 0.8] },
  { type: 'cut', from: { x: 0.52, y: 0.88, z: SHOTS.cut.zc }, to: 9, round: [0.95, 1.28] },
];
export const swingFor = (ang) => SWINGS.find((s) => ang < s.to);
const SWING_LOFT = 0.45;            // rad: as far up as he swings
const MIX = ['ring', 'deep', 'steepler', 'rope'];
const DEG = Math.PI / 180;

// A seeded generator (the same seed: the same balls).
export function seeded(seed) {
  let x = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => (x = (x * 48271) % 2147483647) / 2147483647;
}

// The velocity off the bat that puts the ball at P (world) T s after it leaves `from`, with the game's
// own flight (drag): shot at, corrected a few times.
export function aimBall(from, P, T, opts = {}) {
  const g = 9.81, st = new BallState();
  st.pos.set(from.x, from.y, from.z);
  st.batted = true;
  // (from above the drag-free shot: Newton then finds the flight that is still in the air at T)
  const v = [(P.x - from.x) / T * 1.2, (P.y - from.y) / T + 0.5 * g * T + 2, (P.z - from.z) / T * 1.2];
  const where = (u) => { st.vel.set(u[0], u[1], u[2]); const pr = predict(st, { maxTime: T + 0.1, h: 1 / 240, sampleEvery: 1 / 120, ...opts }); return { s: at(pr.samples, T), pr }; };
  let cur = where(v), err = Infinity;
  // (Newton on the three components, the Jacobian by finite differences: drag makes it far from linear)
  for (let k = 0; k < 16; k++) {
    const e = [P.x - cur.s.x, P.y - cur.s.y, P.z - cur.s.z];
    err = Math.hypot(e[0], e[1], e[2]);
    if (err < 0.005) break;
    const J = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], h = 0.05;
    for (let j = 0; j < 3; j++) {
      const u = v.slice(); u[j] += h;
      const q = where(u).s;
      J[0][j] = (q.x - cur.s.x) / h; J[1][j] = (q.y - cur.s.y) / h; J[2][j] = (q.z - cur.s.z) / h;
    }
    const d = solve3(J, e);
    if (!d) break;
    // (a step no bigger than 6 m/s, halved until it helps: past a bounce the flight is another curve)
    const dl = Math.hypot(d[0], d[1], d[2]), k0 = dl > 6 ? 6 / dl : 1;
    let k1 = k0, next = null, u = null;
    for (let tries = 0; tries < 6; tries++, k1 *= 0.5) {
      u = v.map((x, j) => x + d[j] * k1);
      next = where(u);
      if (Math.hypot(P.x - next.s.x, P.y - next.s.y, P.z - next.s.z) < err) break;
    }
    for (let j = 0; j < 3; j++) v[j] = u[j];
    cur = next;
  }
  const e = [P.x - cur.s.x, P.y - cur.s.y, P.z - cur.s.z];
  err = Math.hypot(e[0], e[1], e[2]);
  // (it must get there on the full: a flight that bounces first does not count)
  for (const q of cur.pr.samples) { if (q.t > T) break; if (q.bouncesSinceBat > 0) { err = Infinity; break; } }
  return { vel: { x: v[0], y: v[1], z: v[2] }, err, pred: cur.pr };
}
// (3x3 linear solve, Cramer's rule; null if singular)
function solve3(A, b) {
  const det = (M) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  const D = det(A);
  if (Math.abs(D) < 1e-9) return null;
  const out = [];
  for (let j = 0; j < 3; j++) { const M = A.map((r, i) => r.map((x, c) => (c === j ? b[i] : x))); out.push(det(M) / D); }
  return out;
}
function at(samples, t) {
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    if (b.t >= t) { const u = (t - a.t) / Math.max(1e-6, b.t - a.t); return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u }; }
  }
  return samples[samples.length - 1];
}

// One ball of a drill: where you stand, the way you face, the ball off the bat, and the catch (a
// catching.js spec, its times from the hit). eyeY: your standing eye height; up: m above your eyes a high one is taken (null: about
// chest high -- a monitor's is C.deskUp).
export function practiceBall(rng, kind, level = 'medium', eyeY = 1.62, C = CONFIG.catching, up = null) {
  // (a ball the bat cannot put there on the full -- rare: too far, too soon -- is rolled again)
  let b = null;
  for (let k = 0; k < 6; k++) { b = rollBall(rng, kind, level, eyeY, C, up); if (b.err < 0.05) return b; }
  return b;
}
function rollBall(rng, kind, level, eyeY, C, up) {
  const L = LEVELS[level] || LEVELS.medium, R = CONFIG.field.boundaryRadius;
  const chest = clamp(eyeY - 0.37, 0.95, 1.45);
  const r = (a, b) => a + (b - a) * rng();
  const side = rng() < 0.5 ? -1 : 1;
  let stand, T, y = chest, wide = 0;
  if (kind === 'deep' && rng() < (L.shoulder ?? 0)) return shoulderBall(rng, r, side, level, L, eyeY, C, up);
  if (kind === 'ring') {
    const d = r(18, 24), a = side * r(25, 110) * DEG;
    stand = { x: CONTACT.x + Math.sin(a) * d, z: CONTACT.z - Math.cos(a) * d };
    T = r(...L.ring);
    if (rng() < L.high) y = rng() < 0.5 ? r(eyeY + 0.05, eyeY + 0.4) : r(0.7, 0.95);     // (above the head, or down at the knees)
    // (wide of you: a one-handed stretch to the side, low as often as not)
    if (rng() < (L.wide ?? 0)) { wide = (rng() < 0.5 ? -1 : 1) * r(0.45, 0.65); y = rng() < 0.5 ? r(0.6, 0.95) : r(1.0, eyeY); }
  } else if (kind === 'deep') {
    const a = side * r(10, 120) * DEG, d0 = r(50, 57);
    stand = { x: CONTACT.x + Math.sin(a) * d0, z: CONTACT.z - Math.cos(a) * d0 };
    T = r(...L.deep);
    if (rng() < L.high) y = r(eyeY, eyeY + 0.35);
  } else if (kind === 'steepler') {
    const a = side * r(0, 140) * DEG, d = r(8, 15);
    stand = { x: CONTACT.x + Math.sin(a) * d, z: CONTACT.z - Math.cos(a) * d };
    T = r(...L.steepler);
  } else {
    // (on the rope: a point on the circle R - ropeIn - a little, somewhere in front of square)
    const a = side * r(20, 100) * DEG, rr = R - C.ropeIn - r(0.2, 0.6);
    stand = { x: Math.sin(a) * rr, z: PITCH.centerZ - Math.cos(a) * rr };
    T = r(...L.rope);
    if (rng() < L.high) y = r(eyeY, eyeY + 0.35);
  }
  if (up != null && kind !== 'ring') y = Math.max(y, eyeY + up);
  // The take: C.standOff in front of you along the line from the bat.
  const swing = swingFor(Math.atan2(stand.x - CONTACT.x, CONTACT.z - stand.z)), from = swing.from;
  const ux = stand.x - from.x, uz = stand.z - from.z, ul = hypot2(ux, uz) || 1, u = { x: ux / ul, z: uz / ul };
  // (a wide one: that far to the side, square to the line from the bat)
  const P = { x: stand.x - u.x * C.standOff - u.z * wide, y, z: stand.z - u.z * C.standOff + u.x * wide };
  const shot = aimBall(from, P, T);
  const sm = shot.pred;
  let peak = 0;
  for (const s of sm.samples) if (s.y > sm.samples[peak].y) peak = sm.samples.indexOf(s);
  const tPeak = sm.samples[peak].t;
  const sky = T >= C.skyHang || groundDistance(P.x, P.z) >= C.innerRing;
  const spec = {
    kind: sky ? 'sky' : 'close', x: P.x, y: P.y, z: P.z, tArrive: T, dir: u, stand, face: { x: -u.x, z: -u.z },
    tStart: cutTime(sky ? 'sky' : 'close', T, tPeak, C), rope: groundDistance(stand.x, stand.z) > R - C.ropeNear, peak: sm.samples[peak].y, hang: T,
  };
  return { kind, level, stand, face: spec.face, swing, vel: shot.vel, err: shot.err, spec, radius: L.radius, wide };
}
// A High skier over the shoulder: hit up over a ring fielder's head (32-42 m out), you running back for it --
// stood facing the way it goes, the take up in front of your face (catching.js shoulderStand).
function shoulderBall(rng, r, side, level, L, eyeY, C, up) {
  const a = side * r(10, 110) * DEG, d = r(32, 42), T = r(...L.deep);
  const P = { x: CONTACT.x + Math.sin(a) * d, y: eyeY + C.shoulderUp + (up || 0) + r(-0.1, 0.12), z: CONTACT.z - Math.cos(a) * d };
  const swing = swingFor(a), shot = aimBall(swing.from, P, T), sm = shot.pred;
  let peak = 0;
  for (let i = 0; i < sm.samples.length; i++) if (sm.samples[i].y > sm.samples[peak].y) peak = i;
  const s = sampleAt(sm.samples, T);
  // (he came from one side of its line or the other: it drops over the other shoulder)
  const hv = hypot2(s.vx, s.vz) || 1, from = { x: P.x - s.vx / hv * 8 + (rng() < 0.5 ? -1 : 1) * s.vz / hv * 3, z: P.z - s.vz / hv * 8 - (rng() < 0.5 ? -1 : 1) * s.vx / hv * 3 };
  const st = shoulderStand({ ...s, x: P.x, z: P.z }, from, C);
  const spec = {
    kind: 'sky', over: st.side, x: P.x, y: P.y, z: P.z, tArrive: T, dir: st.dir, stand: { x: st.x, z: st.z }, face: st.face,
    tStart: cutTime('sky', T, sm.samples[peak].t, C), rope: false, peak: sm.samples[peak].y, hang: T,
  };
  return { kind: 'deep', over: true, level, stand: spec.stand, face: spec.face, swing, vel: shot.vel, err: shot.err, spec, radius: L.radius, wide: 0 };
}

// The kinds of a set's balls: one drill's all the way, or Mixed -- each kind once in every four, the
// order shuffled, never the same kind twice running (10 balls: 3, 3, 2, 2).
// kinds: the ones a mix is made of (a challenge has its own).
export function drillKinds(drill, n, rng, kinds = drill === 'mixed' ? MIX : null) {
  if (!kinds) return new Array(n).fill(drill);
  const out = [];
  while (out.length < n) {
    const bag = kinds.slice();
    for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const x = bag[i]; bag[i] = bag[j]; bag[j] = x; }
    if (out.length && bag[0] === out[out.length - 1]) bag.push(bag.shift());
    out.push(...bag);
  }
  return out.slice(0, n);
}
// A whole set, deterministic for a seed.
export function practiceSet(seed, drill = 'mixed', level = 'medium', n = SET_BALLS, eyeY = 1.62) {
  const rng = seeded(seed);
  return drillKinds(drill, n, rng).map((k) => practiceBall(rng, k, level, eyeY));
}

export const KIND_NAME = { ring: 'RING CATCH', deep: 'HIGH SKIER', steepler: 'STEEPLER', rope: 'ON THE ROPE' };
const BEST_KEY = 'crease.catchBest';
function loadBest() { try { return JSON.parse(globalThis.localStorage?.getItem(BEST_KEY) || '{}') || {}; } catch { return {}; } }
function saveBest(b) { try { globalThis.localStorage?.setItem(BEST_KEY, JSON.stringify(b)); } catch { /* private mode: this session only */ } }
const _c = new Vec3();

export class CatchPractice {
  // challenge: the one this is (challenges.js), or null; kinds: what it mixes, if not one kind or all of them
  constructor(game, { drill = 'mixed', kinds = null, seed = null, challenge = null } = {}) {
    this.game = game;
    this.kind = 'catching';
    this.challenge = challenge; this.kinds = kinds || undefined;
    this.drill = DRILLS[drill] || kinds ? drill : 'mixed';
    this.title = challenge ? `Challenge · ${challenge.def.name}` : `Catching · ${DRILLS[this.drill].name}`;
    this.isBowling = true;           // (no bat in your hand, no helmet: you are fielding)
    this.state = 'intro';
    this.seed = seed ?? Math.floor((game.rng ? game.rng() : Math.random()) * 1e9);
    this.rng = seeded(this.seed);
    this.n = 0; this.caught = 0; this.streak = 0; this.bestRun = 0;
    this.best = loadBest();
    this.timer = 0;
    this.ball = null; this.run = null; this.hitT = null;
    this.done = false;
    this.log = [];
  }
  get level() { return this.game.settings.difficulty || 'medium'; }
  get bestKey() { return `${this.drill}:${this.level}`; }

  enter() {
    const g = this.game;
    g.setEnd('bowling');
    if (g.machine) { g.machine.setVisible(false); g.machine.setCue(0); }
    g.aiBatter.setDifficulty(g.settings.difficulty);
    g.aiBatter.reset();
    if (g.aiBat) g.aiBat.enabled = false;      // (the ball comes off our shot, not his physics bat)
    g.setTeams(false);
    g.batterView.runnerOnly = false; g.batterView.running = null; g.batterView.between = false;
    g.batterView.show(true);
    g.nonStrikerView.show(false);
    g.umpires.show(false);
    g.ui.showHud(false);
    // The set, worked out now (a few ms a ball: the flights are solved with the game's drag), not between balls in play.
    const eye = g.input.xr ? clamp(g.standEye ?? 1.62, 1.2, 1.95) : 1.62;
    this.balls = [];
    for (const k of drillKinds(this.drill, SET_BALLS, this.rng, this.kinds)) this.balls.push(practiceBall(this.rng, k, this.level, eye, CONFIG.catching, g.input.xr ? null : CONFIG.catching.deskUp));
    this.state = 'intro'; this.timer = 1.2;
    if (this.challenge) { this.board(); this.timer = Math.max(this.timer, opened(g, this.challenge)); return; }
    g.ui.prompt(`CATCHING · ${DRILLS[this.drill].name.toUpperCase()}  ${SET_BALLS} balls · ${this.level}`, 2.6, '#ffd34d', { gaze: true });
  }

  exit() {
    const g = this.game;
    if (this.run && this.run.state !== 'done') this.run.finish('dropped');
    g.endViewOverride();
    g.timeScaleTarget = 1;
    g.catchMarker.visible = false;
    if (g.ropeMarker) g.ropeMarker.visible = false;
    g.catchSky = null;
    g.batterView.show(false);
    if (g.aiBat) g.aiBat.enabled = false;
    g.aiBatter.reset();
    g.ballOverride = null;
    g.ui.showHud(true);
  }

  footer() { return this.game.input.xr ? said('Reach for the ball with either hand (both together is safer) · Y: menu') : 'Mouse: your hand · Esc: menu'; }
  handleInput() { /* nothing to press: your hands do it */ }
  onEvent() { /* the ball's bounces: nothing to judge (the catch is CatchRun's) */ }
  canChangeBowler() { return false; }
  quiet() { return this.state === 'flight' ? 'live' : null; }

  update(dt, t) {
    const g = this.game;
    if (this.done) return;
    if (this.state === 'intro' || this.state === 'between') {
      this.timer -= g.realDt || dt;
      if (this.timer <= 0) this.place(t);
      return;
    }
    if (this.state === 'wait') {
      if (t >= this.hitT) this.hit(t);
      return;
    }
    if (this.state === 'flight') {
      const r = this.run.update(t, g.world.ball);
      if (r) this.result(r === 'caught', t);
      return;
    }
    if (this.state === 'after') {
      if (this.run && this.run.held) { g.ballOverride = this._bo || (this._bo = { pos: { x: 0, y: 0, z: 0 } }); const h = this.run.hold(); g.ballOverride.pos.x = h.x; g.ballOverride.pos.y = h.y; g.ballOverride.pos.z = h.z; g.ballView.setVisible(true); }
      this.timer -= g.realDt || dt;
      if (this.timer <= 0) {
        g.ballOverride = null; g.world.removeBall(); g.ballView.setVisible(false);
        if (this.n >= SET_BALLS) this.finishSet(); else { this.state = 'between'; this.timer = 0.2; }
      }
    }
  }

  // The next ball: you are stood at its spot (in from dark), the striker settles, then swings.
  place(t) {
    const g = this.game, b = this.ball = this.balls[this.n], kind = b.kind;
    if (g.input.xr && g.replay && g.replay.fade) g.replay.fade.cut();
    // (on a monitor you watch it off his bat, whichever way you turn after that: catchLook.js)
    const xr = g.input.xr; g.beginViewOverride(b.stand.x, b.stand.z, xr ? b.face.x : CONTACT.x - b.stand.x, xr ? b.face.z : CONTACT.z - b.stand.z);
    this.n++;
    // The striker's swing at the ball that goes to you, timed to meet it at hitT.
    this.hitT = t + 1.9;
    this.planSwing(this.hitT);
    this.state = 'wait';
    const best = this.best[this.bestKey] || 0, C = this.challenge, G = C && C.goal;
    g.ui.prompt(C ? `Ball ${this.n} of ${SET_BALLS} · ${b.over ? 'OVER THE SHOULDER' : b.wide ? 'WIDE OF YOU' : KIND_NAME[kind]}   ${C.score} held${G ? ` · ${MEDALS[G.medal].name.toLowerCase()} at ${G.at}` : ''}` : `Ball ${this.n} of ${SET_BALLS} · ${b.over ? 'OVER THE SHOULDER' : b.wide ? 'WIDE OF YOU' : KIND_NAME[kind]}   Streak ${this.streak}${best ? ` · best ${best}` : ''}`, 1.8, '#ffffff', { gaze: true });
  }

  planSwing(Tc) {
    const g = this.game, ai = g.aiBatter, b = this.ball, v = b.vel;
    // (a higher one than SWING_LOFT is that swing got under: it goes up off the bat steeper than he hit it)
    const { type, from, round } = b.swing, T = SHOTS[type], ang = clamp(Math.atan2(v.x, -v.z), round[0], round[1]), loft = clamp(Math.atan2(v.y, hypot2(v.x, v.z)), 0, SWING_LOFT);
    const shot = { type, ang, loft, pow: 1 };
    const plan = { shot, info: null, t0: Tc - 0.75, tCommit: Tc - 0.55, adv: 0, tBack: Infinity, tPass: Tc };
    ai.reset();
    ai.tReady = Tc - 1.1;
    ai.buildSwing(plan, T, shot, _c.set(from.x, from.y, from.z), Tc);
    ai.plan = plan;
  }

  // Off the bat: the ball on its way (the world's own flight), the sound, and the chance.
  hit() {
    const g = this.game, w = g.world, b = this.ball, v = b.vel;
    w.launch({ pos: b.swing.from, vel: v });
    const ball = w.ball;
    ball.batted = true; ball.bouncesSinceBat = 0; ball.lastBatTime = w.time;
    g.ballView.setVisible(true);
    const sp = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    g.onPhysicsEvent({ type: 'bat', batId: 'ai', t: w.time, quality: 0.9, isEdge: false, face: 'front', speedOut: sp, batSpeed: 22, speedIn: 18, vel: ball.vel.clone(), pos: ball.pos.clone() });
    const quick = this.challenge && this.challenge.def.quick;
    if (quick && b.spec.kind === 'close') b.spec.scale = quick[this.level];
    this.run = new CatchRun(g, b.spec, w.time, { radius: b.radius, view: false });
    this.state = 'flight';
    if (b.spec.kind === 'sky') g.crowdReact('skied');
  }

  result(ok, t) {
    const g = this.game, b = this.ball;
    const C = this.challenge, won = C && C.ball({ ok, juggled: !!(this.run && this.run.fumbleT != null) });
    this.log.push({ kind: b.kind, ok, two: !!(this.run && this.run.two), juggled: !!(this.run && this.run.fumbleT != null) });
    if (ok) {
      this.caught++; this.streak++;
      this.bestRun = Math.max(this.bestRun, this.streak);
      if (!C && this.streak > (this.best[this.bestKey] || 0)) { this.best[this.bestKey] = this.streak; saveBest(this.best); }
      if (!C || !called(g, C, won, { own: true })) g.ui.prompt(`${this.run.great ? 'WHAT A CATCH!' : 'CAUGHT!'}   ${C ? `${C.score} of ${C.n}` : `Streak ${this.streak}`}`, 1.8, '#7dff8a', { gaze: true, kind: 'catch' });
      g.cheer(this.run.great ? 0.9 : 0.6);
    } else {
      this.streak = 0;
      const put = this.run && this.run.fumbleT != null ? 'Put down…' : 'Dropped…';
      g.ui.prompt(`${put}  ${C ? `${C.score} of ${C.n}` : 'streak back to 0'}`, 1.8, '#ff9f43', { gaze: true });
      g.crowdReact('dropped');
    }
    if (C) this.board();
    this.state = 'after';
    this.timer = (ok ? 1.8 : 2.0) + (won && won.medal ? 1.2 : 0);
  }

  // The big screen of a challenge.
  board() { this.game.ui.setBoard(boardOf(this.challenge)); }

  finishSet() {
    const g = this.game, best = this.best[this.bestKey] || 0;
    this.done = true; this.state = 'done';
    g.endViewOverride();
    if (this.challenge) { finished(g, this.challenge); return; }
    const by = {};
    for (const l of this.log) { const k = by[l.kind] || (by[l.kind] = [0, 0]); k[1]++; if (l.ok) k[0]++; }
    const parts = Object.entries(by).map(([k, [a, n]]) => `${KIND_NAME[k].toLowerCase()} ${a}/${n}`);
    const two = this.log.filter((l) => l.ok && l.two).length;
    // (the card's body: a tile per kind of ball, the stats, every ball in order -- ui.js drawCatchBody)
    const kinds = Object.entries(by).map(([k, [a, n]]) => ({ kind: k, name: KIND_NAME[k], caught: a, n, balls: this.log.filter((l) => l.kind === k).map((l) => (l.ok ? (l.juggled ? 'j' : 'c') : 'd')) }));
    g.showResult({
      catching: { kinds, log: this.log.map((l) => ({ kind: l.kind, ok: l.ok, two: l.two, juggled: l.juggled })), caught: this.caught, n: this.log.length, bestRun: this.bestRun, best, two, juggled: this.log.filter((l) => l.ok && l.juggled).length, level: this.level, drill: DRILLS[this.drill].name },
      title: `${this.caught} of ${SET_BALLS} caught`,
      color: this.caught >= 8 ? '#7dff8a' : this.caught >= 5 ? '#ffd34d' : '#ff9f43',
      lines: [`Catching · ${DRILLS[this.drill].name} · ${this.level}`, `Best streak ${this.bestRun} · your best ${best}`, `${parts.join(' · ')}${two ? ` · ${two} two-handed` : ''}`],
      choices: [{ text: 'Go again', fn: () => g.actions.catching(this.drill) }],
    });
  }
}
