// Catching practice (the menu, beside the nets): balls hit to you by the striker at the far
// crease -- his own swing, the sound of the bat -- and nothing to bowl. You start from a fielder's place, run to
// each of them yourself (catchMove.js; Settings -> Run to your catches off: you are stood where it comes down) and take
// it with the match's own catch code (catching.js CatchRun): flat catches at the ring, high skiers to the deep,
// steeplers straight up, catches on the rope, or a mix -- a set of ten, or Three lives: no end to it, further and
// further, till you have put three down. Points for each (catchGame.js): how far you ran, one hand, full length, how
// many in a row; the level sets the hang time and how far from your hand a catch still sticks. A card at the end.
import { CONFIG } from '../config.js';
import { BallState } from '../physics/ball.js';
import { predict } from '../physics/trajectory.js';
import { groundDistance, PITCH } from '../physics/pitch.js';
import { Vec3, clamp, hypot2 } from '../physics/math.js';
import { CatchRun, cutTime, shoulderStand, sampleAt } from './catching.js';
import { RUN, runUp, wantsDive, farFor, lagFor, lagAfter, CatchScore, LIVES, starsFor, nextStar, harder, bests, keepBest } from './catchGame.js';
import { SHOTS } from './aiBatter.js';
import { said } from './hands.js';
import { MEDALS } from './challenges.js';
import { opened, called, boardOf, finished } from './challengePlay.js';
import { HINTS } from '../ui/controllerHint.js';

export const DRILLS = {
  mixed: { name: 'Mixed', sub: 'A bit of everything' },
  lives: { name: 'Three lives', sub: 'Go on until you drop three', lives: LIVES },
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
const PEN = 1.6;                    // m from where you start: as far as you may creep before it is hit
const AHEAD = 4;                    // balls worked out ahead of the one in play, a flight a frame

// A seeded generator (the same seed: the same balls).
export function seeded(seed) {
  let x = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => (x = (x * 48271) % 2147483647) / 2147483647;
}

// The balls are worked out in steps, one flight each (a `function*`: catching practice takes a step a frame, while you play the one
// before); this takes them all at once.
export function whole(steps) { let r; do r = steps.next(); while (!r.done); return r.value; }

// The velocity off the bat that puts the ball at P (world) T s after it leaves `from`, with the game's
// own flight (drag): shot at, corrected a few times.
export const aimBall = (from, P, T, opts) => whole(aiming(from, P, T, opts));
function* aiming(from, P, T, opts = {}) {
  const g = 9.81, st = new BallState();
  st.pos.set(from.x, from.y, from.z);
  st.batted = true;
  // (from above the drag-free shot: Newton then finds the flight that is still in the air at T)
  const v = [(P.x - from.x) / T * 1.2, (P.y - from.y) / T + 0.5 * g * T + 2, (P.z - from.z) / T * 1.2];
  const where = (u) => { st.vel.set(u[0], u[1], u[2]); const pr = predict(st, { maxTime: T + 0.1, h: 1 / 240, sampleEvery: 1 / 120, ...opts }); return { s: at(pr.samples, T), pr }; };
  let cur = where(v), err = Infinity;
  yield;
  // (Newton on the three components, the Jacobian by finite differences: drag makes it far from linear)
  for (let k = 0; k < 16; k++) {
    const e = [P.x - cur.s.x, P.y - cur.s.y, P.z - cur.s.z];
    err = Math.hypot(e[0], e[1], e[2]);
    if (err < 0.005) break;
    const J = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], h = 0.05;
    for (let j = 0; j < 3; j++) {
      const u = v.slice(); u[j] += h;
      const q = where(u).s;
      yield;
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
      yield;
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
export const practiceBall = (...of) => whole(ballSteps(...of));
// full: one you will have to go full length for (catchGame.js): it hangs less.
export function* ballSteps(rng, kind, level = 'medium', eyeY = 1.62, C = CONFIG.catching, up = null, full = false) {
  // (a ball the bat cannot put there on the full -- rare: too far, too soon -- is rolled again)
  let b = null;
  for (let k = 0; k < 6; k++) { b = yield* rollBall(rng, kind, level, eyeY, C, up, full ? RUN.quick[kind] ?? 1 : 1); if (b.err < 0.05) break; }
  b.full = full;
  return b;
}
// The same ball, to be run to: `u` 0 .. 1 of the way through a set (Three lives: how far on it is) -- further from one to the next. lag: how quick
// you are off the mark (catchGame.js); after: how the last one went ({ ok }: put down, and this one is not to be dived for).
export function toRun(b, rng, level, u, lag, after = null, C = CONFIG.catching) {
  const st = new BallState();
  st.pos.set(b.swing.from.x, b.swing.from.y, b.swing.from.z); st.vel.set(b.vel.x, b.vel.y, b.vel.z); st.batted = true;
  b.spec.path = predict(st, { maxTime: b.spec.tArrive + 1.2, h: 1 / 240, sampleEvery: 1 / 60 }).samples;
  b.spec = runUp(b, rng, { k: farFor(u, level), level, lag, dive: b.full && (!after || after.ok) }, C);
  return b;
}
function* rollBall(rng, kind, level, eyeY, C, up, quick) {
  const L = LEVELS[level] || LEVELS.medium, R = CONFIG.field.boundaryRadius;
  // (one to dive for comes down where your chest would be: a high one is over your head there, and metres past you by the grass)
  const chest = clamp(eyeY - 0.37, 0.95, 1.45), full = quick < 1, high = full ? 0 : L.high;
  const r = (a, b) => a + (b - a) * rng();
  const side = rng() < 0.5 ? -1 : 1;
  let stand, T, y = chest, wide = 0;
  if (kind === 'deep' && rng() < (L.shoulder ?? 0)) return yield* shoulderBall(rng, r, side, level, L, eyeY, C, up, quick);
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
    T = r(...L.deep) * quick;
    if (rng() < high) y = r(eyeY, eyeY + 0.35);
  } else if (kind === 'steepler') {
    const a = side * r(0, 140) * DEG, d = r(8, 15);
    stand = { x: CONTACT.x + Math.sin(a) * d, z: CONTACT.z - Math.cos(a) * d };
    T = r(...L.steepler) * quick;
  } else {
    // (on the rope: a point on the circle R - ropeIn - a little, somewhere in front of square)
    const a = side * r(20, 100) * DEG, rr = R - C.ropeIn - r(0.2, 0.6);
    stand = { x: Math.sin(a) * rr, z: PITCH.centerZ - Math.cos(a) * rr };
    T = r(...L.rope) * quick;
    if (rng() < high) y = r(eyeY, eyeY + 0.35);
  }
  if (up != null && kind !== 'ring' && !full) y = Math.max(y, eyeY + up);
  // The take: C.standOff in front of you along the line from the bat.
  const swing = swingFor(Math.atan2(stand.x - CONTACT.x, CONTACT.z - stand.z)), from = swing.from;
  const ux = stand.x - from.x, uz = stand.z - from.z, ul = hypot2(ux, uz) || 1, u = { x: ux / ul, z: uz / ul };
  // (a wide one: that far to the side, square to the line from the bat)
  const P = { x: stand.x - u.x * C.standOff - u.z * wide, y, z: stand.z - u.z * C.standOff + u.x * wide };
  const shot = yield* aiming(from, P, T);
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
function* shoulderBall(rng, r, side, level, L, eyeY, C, up, quick) {
  const a = side * r(10, 110) * DEG, d = r(32, 42), T = r(...L.deep) * quick;
  const P = { x: CONTACT.x + Math.sin(a) * d, y: eyeY + C.shoulderUp + (up || 0) + r(-0.1, 0.12), z: CONTACT.z - Math.cos(a) * d };
  const swing = swingFor(a), shot = yield* aiming(swing.from, P, T), sm = shot.pred;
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
const _c = new Vec3(), KEYS = [HINTS.runTo, HINTS.fullLength];
const lives = (n) => (n === 1 ? 'last life' : `${n} lives`);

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
    this.rng = seeded(this.seed); this.where = seeded(this.seed + 77);      // (the balls; where you start from for them)
    this.level = (game.settings || {}).difficulty || 'medium';      // (the whole set's: what is kept is kept by it)
    this.n = 0;
    this.score = new CatchScore({ n: SET_BALLS, lives: challenge ? 0 : (DRILLS[this.drill] || {}).lives || 0 });
    this.best = (bests()[this.bestKey] || {}).points || 0;
    // (you run to them, unless you would rather be stood there; Reflexes is about your hands)
    this.lag = lagFor(this.level);
    this.legs = !!game.legs && (game.settings || {}).runCatch !== false && !(challenge && challenge.def.quick);
    this.timer = 0;
    this.balls = []; this.kindsLeft = []; this.making = null;
    this.ball = null; this.run = null; this.hitT = null; this.told = 0;
    this.done = false;
  }
  get bestKey() { return `${this.drill}:${this.level}`; }
  get log() { return this.score.log; }
  get endless() { return this.score.lives > 0; }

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
    this.eye = g.input.xr ? clamp(g.standEye ?? 1.62, 1.2, 1.95) : 1.62;
    this.up = g.input.xr ? null : CONFIG.catching.deskUp;
    this.balls.length = 0;
    this.ready(0);
    this.state = 'intro'; this.timer = 1.2;
    this.board();
    if (this.challenge) { this.timer = Math.max(this.timer, opened(g, this.challenge)); return; }
    this.timer = 2.2;
    g.ui.prompt(`CATCHING · ${DRILLS[this.drill].name.toUpperCase()}  ${this.endless ? `Drop ${LIVES} and it is over` : `${SET_BALLS} balls`} · ${this.level}`, 2.6, '#ffd34d', { gaze: true });
  }

  // ---- the balls: ball i, worked out -- by then it long is: a flight a frame, while you play the one before (the solver's few ms at once would
  // be a frame dropped in the headset); what is left of it is done here and now if it is not
  ready(i) { while (this.balls.length <= i) this.make(true); return this.balls[i]; }
  make(all = false) {
    if (!this.making) this.making = this.steps();
    let r;
    do r = this.making.next(); while (all && !r.done);
    if (r.done) { this.making = null; this.balls.push(r.value); }
  }
  *steps() {
    if (!this.kindsLeft.length) this.kindsLeft = drillKinds(this.endless ? 'mixed' : this.drill, this.endless ? 20 : SET_BALLS, this.rng, this.kinds);
    const kind = this.kindsLeft.shift(), full = wantsDive(kind, this.along(this.balls.length), this.level, this.rng);
    return yield* ballSteps(this.rng, kind, this.level, this.eye, CONFIG.catching, this.up, full && this.legs && !this.challenge);
  }
  // How far on ball i is: 0 .. 1.
  along(i) { return this.endless ? harder(i) : i / (SET_BALLS - 1); }

  exit() {
    const g = this.game;
    if (this.run && this.run.state !== 'done') this.run.finish('dropped');
    g.endViewOverride();
    g.timeScaleTarget = 1;
    g.catchMarker.visible = false;
    if (g.ropeMarker) g.ropeMarker.visible = false;
    g.catchSky = null; g.ballView.setGold(false);
    g.batterView.show(false);
    if (g.aiBat) g.aiBat.enabled = false;
    g.aiBatter.reset();
    g.ballOverride = null;
    g.ui.showHud(true);
  }

  footer() {
    if (this.game.input.xr) return said(this.legs ? 'Left stick: run · trigger: full length · either hand, both are safer · Y: menu' : 'Reach for the ball with either hand (both together is safer) · Y: menu');
    return `${this.legs ? 'Arrows or W A S D: run · Space: full length · ' : ''}Mouse: your hand · Esc: menu`;
  }
  handleInput() { /* nothing to press: your hands do it */ }
  onEvent() { /* the ball's bounces: nothing to judge (the catch is CatchRun's) */ }
  canChangeBowler() { return false; }
  quiet() { return this.state === 'flight' ? 'live' : null; }

  update(dt, t) {
    const g = this.game;
    if (this.done) return;
    if (this.making || this.balls.length < (this.endless ? this.n + AHEAD : SET_BALLS)) this.make();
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
      if (this.run.diveNow && this.told < 3 && !this.saidDive) { this.saidDive = true; g.hint(KEYS.slice(1), 1.2); }
      if (r) this.result(r === 'caught', t);
      return;
    }
    if (this.state === 'after') {
      if (this.run && this.run.held) { g.ballOverride = this._bo || (this._bo = { pos: { x: 0, y: 0, z: 0 } }); const h = this.run.hold(); g.ballOverride.pos.x = h.x; g.ballOverride.pos.y = h.y; g.ballOverride.pos.z = h.z; g.ballView.setVisible(true); }
      this.timer -= g.realDt || dt;
      if (this.timer <= 0) {
        g.ballOverride = null; g.world.removeBall(); g.ballView.setVisible(false); g.ballView.setGold(false);
        if (this.score.over) this.finishSet(); else { this.state = 'between'; this.timer = 0.2; }
      }
    }
  }

  // The next ball: you are where you start from for it (in from dark), the striker settles, then swings.
  place(t) {
    const g = this.game, b = this.ball = this.ready(this.n), n = this.n;
    if (this.legs) toRun(b, this.where, this.level, this.along(n), this.lag, this.log[this.log.length - 1]);
    const s = b.spec, at = s.legs ? s.start : b.stand, xr = g.input.xr, run = s.legs && s.gap > 0;
    if (xr && g.replay && g.replay.fade) g.replay.fade.cut();
    // (you watch it off his bat, whichever way you go after that; stood there, on a monitor only: catchLook.js)
    const own = xr && !s.legs; g.beginViewOverride(at.x, at.z, own ? b.face.x : CONTACT.x - at.x, own ? b.face.z : CONTACT.z - at.z);
    if (s.legs) g.takeToLegs(PEN);
    this.n++;
    // The striker's swing at the ball that goes to you, timed to meet it at hitT.
    this.hitT = t + 1.9;
    this.planSwing(this.hitT);
    this.state = 'wait';
    if (run && this.told < 2) { this.told++; g.hint(KEYS, 3); }
    const C = this.challenge, G = C && C.goal, S = this.score, what = b.over ? 'OVER THE SHOULDER' : b.wide && !run ? 'WIDE OF YOU' : KIND_NAME[b.kind], golden = !C && S.golden, x = S.times;
    const line = C ? `${C.score} held${G ? ` · ${MEDALS[G.medal].name.toLowerCase()} at ${G.at}` : ''}` : `${this.endless ? `${lives(S.left)} · ` : ''}${S.points} points${x > 1 ? ` · next one x${x}` : ''}`;
    g.ui.prompt(`${golden ? 'GOLDEN BALL, worth double' : `Ball ${this.n}${this.endless ? '' : ` of ${SET_BALLS}`}`} · ${what}   ${line}`, 1.8, golden ? '#ffd34d' : '#ffffff', { gaze: true });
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
    if (g.viewOverride) g.viewOverride.pen = null;      // (off you go)
    g.ballView.setGold(!this.challenge && this.score.golden);
    this.saidDive = false;
    this.run = new CatchRun(g, b.spec, w.time, { radius: b.radius, view: false });
    this.state = 'flight';
    if (b.spec.kind === 'sky') g.crowdReact('skied');
  }

  result(ok) {
    const g = this.game, b = this.ball, s = b.spec, run = this.run, S = this.score, C = this.challenge, juggled = run.fumbleT != null;
    const won = C && C.ball({ ok, juggled }), was = S.streak;
    if (s.legs && run.dived == null) this.lag = lagAfter(this.lag, s, run.there != null ? run.there - run.tStart : null, run.go + CONFIG.catching.standOff, this.level);
    // (the run it took, not a lap of the ground)
    const r = S.ball({ ok, kind: b.kind, ran: s.legs ? Math.min(run.ran, s.gap + 1.5) : 0, one: ok && !run.two, dive: run.dived != null, rope: s.rope, over: !!b.over, again: juggled });
    if (ok) {
      const did = r.said.join(' · '), more = r.gained ? 'A LIFE BACK!' : r.up ? `${S.streak} in a row: x${S.times} from here` : did;
      if (!C || !called(g, C, won, { own: true })) g.ui.prompt(`${run.great ? 'WHAT A CATCH!' : 'CAUGHT!'}\n${C ? `${C.score} of ${C.n}${did ? ` · ${did}` : ''}` : `+${r.points}${more ? ` · ${more}` : ''}`}`, 2, '#7dff8a', { gaze: true, kind: 'catch' });
      g.cheer(run.great ? 0.9 : 0.6);
      if (!C && (r.up || r.golden || r.gained)) g.sample('chime', { gain: 0.45 });
    } else {
      const put = run.safe ? 'It falls safe…' : juggled ? 'Put down…' : 'Dropped…';
      g.ui.prompt(`${put}  ${C ? `${C.score} of ${C.n}` : this.endless ? (S.left ? `${lives(S.left)} left` : 'That was the third') : was ? `Your ${was} in a row is over` : 'Next one'}`, 2, '#ff9f43', { gaze: true });
      g.crowdReact(run.safe ? 'close' : 'dropped');
    }
    this.board();
    this.state = 'after';
    this.timer = (ok ? 1.8 : 2.0) + (won && won.medal ? 1.2 : 0) + (run.dived != null ? 0.4 : 0);
  }

  // The big screen: a challenge's, or your points.
  board() {
    const S = this.score, g = this.game, U = g.ui;
    if (this.challenge) { U.setBoard(boardOf(this.challenge)); return; }
    const x = S.times, last = S.over;
    U.setBoard([`Catching · ${DRILLS[this.drill].name}`, `${S.points}${x > 1 && !last ? `  x${x}` : ''}`,
      this.endless ? `${S.caught} caught · ${S.left ? lives(S.left) : 'all over'}` : `${S.caught} of ${S.balls} caught${S.streak > 1 ? ` · ${S.streak} in a row` : ''}`,
      !last && S.golden ? 'Golden ball next: double points' : this.best ? `Your best: ${this.best}` : `Run further, ${g.input.xr ? 'use one hand' : 'go full length'}: more points`]);
  }

  finishSet() {
    const g = this.game, S = this.score;
    this.done = true; this.state = 'done';
    g.endViewOverride();
    if (this.challenge) { finished(g, this.challenge); return; }
    const stars = starsFor(S, this.balls), fresh = keepBest(this.bestKey, S, stars), next = nextStar(S, this.balls), by = {};
    for (const l of this.log) { const k = by[l.kind] || (by[l.kind] = [0, 0]); k[1]++; if (l.ok) k[0]++; }
    const parts = Object.entries(by).map(([k, [a, n]]) => `${KIND_NAME[k].toLowerCase()} ${a}/${n}`), name = DRILLS[this.drill].name;
    if (stars === 3 || fresh) { g.crowdReact('milestone'); if (g.sfx && g.settings.sound) g.sfx.sting('milestone'); }
    // (the card's body: the points and stars, what they were made of, a tile per kind of ball, every ball in order -- ui.js drawCatchBody)
    g.showResult({
      catching: {
        points: S.points, stars, next, best: this.best, fresh, lives: S.lives, caught: S.caught, n: S.balls, bestRun: S.bestRun, longest: S.longest, dives: S.dives, hands: g.input.xr ? S.hands : null, legs: this.legs,
        kinds: Object.entries(by).map(([k, [a, n]]) => ({ kind: k, name: KIND_NAME[k], caught: a, n })), log: this.log.map((l) => ({ ok: l.ok, juggled: l.juggled, golden: l.golden, dive: l.dive, points: l.points })),
      },
      title: `${S.points} points${fresh ? ': a new best!' : ''}`,
      color: ['#ff9f43', '#ffd34d', '#ffd34d', '#7dff8a'][stars],
      lines: [`Catching · ${name} · ${this.level} · ${this.endless ? `${S.caught} caught` : `${S.caught} of ${S.balls} caught`}`, `Best streak ${S.bestRun} · longest run ${Math.round(S.longest)} m`, parts.join(' · ')],
      choices: [{ text: 'Go again', fn: () => g.actions.catching(this.drill) }],
    });
  }
}
