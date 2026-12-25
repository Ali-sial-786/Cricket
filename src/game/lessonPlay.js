// A batting lesson being taken. What it teaches and how a ball is marked is lessons.js's; this is how it goes:
//   watch          you stand beside the pitch and the computer's batter plays the stroke to the lesson's own ball: once as it is,
//                  once slowed down, the picture all but standing still at the three moments that make the stroke, a word on each;
//   with the bat   the same ball comes to you, slowly, every time to the millimetre, and a see-through bat (ghostStroke.js; at a
//                  monitor xr/ghostPointer.js, with the pointer that plays it) goes through the stroke with it: put yours on it.
//                  Before each ball it shows you the stroke by itself;
//   on your own    six balls at your level's pace, a point each for where it goes, the timing and the middle of the bat.
// It is a session at the bowling machine (batting.js) that has a lesson where that one has a challenge.
import { CONFIG } from '../config.js';
import { BattingSession, releasePath } from './batting.js';
import { machineDelivery } from '../physics/bowlingMachine.js';
import { GhostStroke } from './ghostStroke.js';
import { GhostPointer } from '../xr/ghostPointer.js';
import { BatGeometry } from '../physics/bat.js';
import { Pose, Vec3, clamp } from '../physics/math.js';
import { LESSONS, nextLesson, starsFor, writeLesson, newLessons } from './lessons.js';
import { mapGate, cleared, opened } from './challengePlay.js';

const GOLD = '#ffd34d', PLAIN = '#ffffff';
// Watching. s of your own time: he takes guard, the machine counts down, a look between the two, out into the dark and back; how fast
// the game goes on the way to each moment, at it, and as the ball runs away; s before it that it is slowed down for it.
export const WATCH = { ready: 0.9, cue: [1.5, 0.9], after: 1.3, between: 0.8, out: 0.25, in: 0.35, come: 0.7, slow: 0.28, still: 0.002, back: 0.7, end: 0.9, lead: 0.035, step: [-0.2, -1.4] };
// (s each word of it is up: as long as it takes to read)
export const readFor = (text) => 1.1 + text.length / 23;
// With the bat: how fast the game goes while you play it along, from how long before the ball is let go; how long it takes going out.
export const PACE = 0.55, SLOW_FROM = 0.95, OUT = [0.75, 1.15];
const KEPT = 0.35;                                       // s after the ball is hit that it stays slow
// Your bat is on it: the middle of it this near (m), the blade this much the same way (cos): all of it .. none of it. At a monitor:
// your pointer this near the ring (of the picture's half); and how firmly the ring takes a pointer near it along (input.js guide).
const ON = { near: [0.1, 0.26], same: [0.95, 0.8], in: 12, point: [0.14, 0.42] }, LEAD = 0.6;
const EYE = { x: [-0.6, 0.15], z: [-1.5, -0.6], y: [1.05, 2.05] };       // where you may stand for it to come to you
const LOFT_UP = 30, SOFT_UP = -14, FLAT_UP = -4;         // degrees off the bat, for the stroke the ghost plays
const SURE = 2.0;                                        // s at most that a ball gone by waits for what your swing was like

const _mid = new Vec3(), _his = new Vec3(), _up = new Vec3(), _lo = new Vec3(), _p = new Pose(), _xy = { x: 0, y: 0 }, G = new BatGeometry(CONFIG.bat);

export class LessonSession extends BattingSession {
  constructor(game, { lesson, title, onDone = null }) {
    super(game, { kind: 'lesson', title, challenge: lesson, onDone });
    this.lesson = lesson;
    this.watch = null;                                   // (while you watch: how far it is)
    this.ghosts = {}; this.laidXr = null;                // (the headset's and the mouse's; which of them is laid)
    this.way = null; this.laid = false;                  // (the next ball's way from the hand; the ghost worked out for it)
    this.shownAt = null; this.runs = 1;                  // (it shows the stroke by itself: since when, how often)
    this.on = 0.5; this.withN = this.withOn = 0;         // (your bat on it now, 0 .. 1; looks at it this ball, and how many of them it was on)
    this.pend = null; this.pendFor = 0;
  }
  get watching() { return !!this.watch; }
  // (the headset may go on or come off half-way through)
  get ghost() { const G = this.ghosts; return this.game.input.xr ? G.head || (G.head = new GhostStroke()) : G.hand || (G.hand = new GhostPointer()); }
  get closer() { return true; }                          // (a monitor's camera: game.js placeDesktopCamera)
  // (its balls are all alike: no seam of their own)
  get sure() { return this.lesson.step !== 'own'; }

  enter() {
    const g = this.game, L = this.lesson;
    g.coachSeen.add('bat'); g.coachSeen.add('short');    // (what the buttons do, and what a mouse does with a short ball, is not today's lesson)
    super.enter();
    this.timer = 0.6;
    if (L.step === 'watch') this.startWatch(opened(g, L));
  }
  exit() {
    if (this.watch) this.leaveWatch(true);
    this.hideGhost();
    super.exit();
  }

  // (the score board is out of the way as the machine counts; what to keep in mind stays up until the ball is on its way)
  quiet() { return this.watch ? null : this.lesson.step === 'ghost' && this.state === 'cue' ? 'live' : super.quiet(); }

  update(dt, t) {
    const g = this.game, L = this.lesson;
    if (this.watch) { this.watchOn(t, g.realDt || dt); return; }
    if (this.pend && (!this.swingOn || (this.pendFor += g.realDt || dt) > SURE)) { const r = this.pend; this.pend = null; super.finish(r); }
    if (L.step === 'ghost' && this.state === 'idle' && L.shown >= L.withBat) this.toOwn();
    super.update(dt, t);
    if (this.done || L.step !== 'ghost') return;
    this.workOut();
    const h = this.hit, b = g.world.ball;
    if (this.state === 'cue' ? CONFIG.machine.countdownSec - (t - this.cueStart) < SLOW_FROM : this.state === 'live' && (h ? t - h.t < KEPT : b.active && b.pos.z < 0.5)) g.timeScaleTarget = PACE;
  }

  // ---------------------------------------------------------------- watching
  startWatch(wait = 0) {
    const g = this.game, [x, z] = this.lesson.def.from, S = WATCH.step, fade = g.replay && g.replay.fade;
    this.watch = { phase: 'ready', t: -Math.max(0, wait), n: 0, plan: null, unread: null, look: 0, held: 0, at: 0, stage: 0 };
    g.beginViewOverride(x, z, S[0] - x, S[1] - z);
    if (g.viewOverride) g.viewOverride.scene = true;     // (nothing to catch)
    if (fade && !fade.dark && !(g.ceremony && g.ceremony.holding)) fade.cut(WATCH.in);
    g.ui.showHud(false);
    g.aiBatter.setDifficulty('hard'); g.aiBatter.reset(); g.aiBatter.forget();
    g.aiBat.enabled = true;
    const V = g.batterView; V.runnerOnly = false; V.running = null; V.show(true);
    this.ballGone();
  }
  // Back in your own shoes, and on to the bat that shows the way. gone: the session is being left.
  leaveWatch(gone = false) {
    const g = this.game, V = g.batterView;
    this.watch = null;
    this.ballGone();
    g.machine.setCue(0); g.timeScaleTarget = 1;
    g.aiBatter.reset(); g.aiBat.enabled = false;
    V.show(false); V.runnerOnly = true;
    if (g.viewOverride && g.viewOverride.scene) g.endViewOverride();
    g.ui.showHud(true); g.ui.prompt('', 0);
    if (gone) return;
    this.lesson.step = 'ghost';
    this.state = 'idle'; this.idleN = 0; this.timer = 0.4; this.planned = null; this.announced = false;
    this.updateHud();
  }
  ballGone() {
    const g = this.game;
    this.resetEnds(); g.world.removeBall(); g.ballView.setVisible(false); g.ballView.clearTrail();
  }

  // Once a frame while you watch (real: s of your own time).
  watchOn(t, real) {
    const g = this.game, W = this.watch, D = this.lesson.def, to = (phase) => { W.phase = phase; W.t = 0; };
    if (g.ceremony && g.ceremony.holding) return;        // (its title card first)
    W.t += real;
    if (W.phase === 'ready') {
      if (W.t < (W.n ? 0.2 : WATCH.ready)) return;
      this.delivery = machineDelivery(this.lesson.settings(), g.rng, CONFIG);
      W.at = t + WATCH.cue[W.n]; W.stage = 0; g.aiBatter.setReady(W.at - 0.35); to('cue');
      g.ui.prompt(W.n ? 'Once more, slowly' : `Watch: the ${D.name.toLowerCase()}`, WATCH.cue[W.n] + 0.6, GOLD, { kind: 'info' });
    } else if (W.phase === 'cue') {
      const k = 1 - (W.at - t) / WATCH.cue[W.n], stage = k < 0.5 ? 1 : k < 1 ? 2 : 3;
      if (stage !== W.stage) { W.stage = stage; g.machine.setCue(stage); g.sfx.beep(stage); }
      if (k >= 1) { this.letGo(); to('ball'); }
    } else if (W.phase === 'ball') {
      if (W.unread) { const u = W.unread; W.unread = null; g.eventFrame = true; W.plan = g.aiBatter.show(u.ball, u.t, D.shot); return; }
      const s = W.plan ? t - W.plan.Tc : W.t - 1;        // (s from the bat on the ball)
      if (!W.n || !W.plan) { if (s > WATCH.after) { g.machine.setCue(0); to(W.n ? 'over' : 'between'); } return; }
      this.slowly(s, real, to);
    } else if (W.phase === 'between') {
      if (W.t < WATCH.between) return;
      W.n = 1; this.ballGone(); g.aiBatter.reset(); to('ready');
    } else if (W.phase === 'over') {
      g.timeScaleTarget = 1;
      const f = g.replay && g.replay.fade;
      if (f && !f.fadingOut) f.fadeOut(WATCH.out);
      if (!f || f.dark || W.t > 4 * WATCH.out) { this.leaveWatch(); if (f) f.cut(WATCH.in); }
    }
  }
  letGo() {
    const g = this.game, d = this.delivery;
    g.world.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: d.seamDeg, seamRandomScale: 0 });
    g.ballView.setVisible(true); g.ballView.clearTrail(); g.ballView.mesh.quaternion.identity();
    g.sample('whoosh', { gain: 0.5 }) || g.sfx.whoosh(d.vel.length() * 0.4);
    this.watch.unread = { ball: g.world.ball.clone(), t: g.world.time }; g.eventFrame = true;
  }
  // The second time: slower as he comes to it, and all but still for as long as each word takes to read.
  slowly(s, real, to) {
    const g = this.game, W = this.watch, see = this.lesson.def.see, at = see[W.look];
    let k = at ? (s < see[0][0] - 0.22 ? WATCH.come : WATCH.slow) : WATCH.back;
    if (at && s >= at[0] - WATCH.lead) {
      const secs = readFor(at[1]);
      if (!W.held) g.ui.prompt(`${W.look + 1}\n${at[1]}`, secs + 0.25, PLAIN, { kind: 'info' });
      W.held += real; k = WATCH.still;
      if (W.held >= secs) { W.look++; W.held = 0; if (!see[W.look]) W.t = 0; }
    }
    g.timeScaleTarget = k;
    if (!at && W.t > WATCH.end) { g.machine.setCue(0); to('over'); }
  }
  // X / Space: enough of that.
  skipWatch() { const W = this.watch; if (W && W.phase !== 'over') { W.phase = 'over'; W.t = 0; } }

  // (what the bat, the pitch and the stumps say while you watch is about him, not you)
  onEvent(e) { if (!this.watch) super.onEvent(e); }
  handleInput(input) {
    const L = input.left, R = input.right;
    if (this.watch) { if (L.buttons.a.down || (input.xr && !L.connected && R.buttons.a.down)) this.skipWatch(); return; }
    super.handleInput(input);
    // (at a monitor the stroke is shown for a batter on his guard)
    if (this.lesson.step === 'ghost' && !input.xr && (this.crease.x || this.crease.z || this.advance)) { this.crease.x = this.crease.z = this.advance = 0; this.game.setRigOffset(0, 0); }
  }
  skipToNext(hold = 0) {
    if (this.watch) { this.leaveWatch(); return 'next'; }
    if (this.state === 'settle' && this.lesson.step === 'ghost' && this.lesson.shown >= this.lesson.withBat) { this.state = 'idle'; this.toOwn(); }
    return super.skipToNext(hold);
  }

  // ---------------------------------------------------------------- with the bat
  planNext() { super.planNext(); if (!this.sameWay(this.planned.delivery)) this.way = null; this.laid = false; }
  sameWay(d) { const w = this.way && this.way.d; return !!w && w.vel.x === d.vel.x && w.vel.y === d.vel.y && w.vel.z === d.vel.z && w.releasePos.x === d.releasePos.x; }
  // The ghost for the next ball, a part of it a frame: the ball's way from the hand, the stroke that meets it, the road it runs on.
  // Again as the machine starts to count: you have moved a little since.
  workOut() {
    const g = this.game, xr = !!g.input.xr, P = this.planned ? this.planned.delivery : this.state === 'cue' ? this.delivery : null;
    if (!P || (this.laid && this.laidXr === xr)) return;
    if (!this.way) { this.way = releasePath(P); g.eventFrame = true; return; }
    const D = this.lesson.def, h = g.input.headPose.p;
    const you = xr ? { x: clamp(h.x, ...EYE.x), z: clamp(h.z, ...EYE.z), eye: clamp(h.y, ...EYE.y) } : { x: g.settings.guardX };
    this.laid = true; this.laidXr = xr; g.eventFrame = true;
    const S = this.ghost.plan(this.lesson.id, this.way.pred, you, { off: D.way.off, up: D.loft ? LOFT_UP : D.soft ? SOFT_UP : FLAT_UP }, PACE);
    this.met = S ? S.tc : null;
    if (S) g.ghostBat.lay(S, xr ? null : g.camera);
  }
  prepare(t) { super.prepare(t); if (this.lesson.step === 'ghost') { this.laid = false; this.shownAt = null; this.withN = this.withOn = 0; } }

  // Drawn, once a frame: where it is in the stroke, and how near yours is to it.
  updateViews(dt, paused) {
    const g = this.game, V = g.ghostBat, S = this.ghost, t = g.simTime, D = g.input.xr ? null : g.input.desktop;
    if (this.watch || this.lesson.step !== 'ghost' || this.met == null || !this.laid || this.laidXr !== !!g.input.xr || g.viewOverride) { this.hideGhost(); return; }
    let s, a = 1;
    if (this.state === 'cue') s = t - (this.cueStart + CONFIG.machine.countdownSec + this.met);
    else if (this.state === 'live' || (this.state === 'settle' && this.launchT != null)) s = t - (this.launchT + this.met);
    else {
      // By itself, before the ball: from guard to guard, as slowly as it will be with the ball.
      if (this.shownAt == null) this.shownAt = t;
      const long = (S.to - S.from) / PACE, n = (t - this.shownAt) / long;
      if (n >= this.runs) s = S.from; else { const u = n % 1; s = S.from + u * long * PACE; a = clamp(Math.min(u, 1 - u) * long / 0.25, 0.25, 1); }
    }
    if (this.state === 'cue') a = clamp((t - this.cueStart) / 0.3, 0.25, 1);
    else if (this.state !== 'idle') a = 1 - clamp((s - OUT[0]) / (OUT[1] - OUT[0]), 0, 1);
    this.follow(dt, s, S, paused);
    // (where the ring will be when the pointer is next looked at)
    if (D && S.pointer) { const W = this.led || (this.led = { x: 0, y: 0, k: 0 }); S.pointer(s + (g.realDt || dt) * g.timeScale, W); W.k = paused ? 0 : LEAD * a; D.guide = W; }
    V.show(s, g.eye ? g.eye.p : g.input.headPose.p, this.on, a, g.input.xr ? null : g.camera);
  }
  follow(dt, s, S, paused) {
    const g = this.game, R = g.input.right;
    if (paused) return;
    let near = 0;
    if (S.pointer && !g.input.xr) {
      const D = g.input.desktop; S.pointer(s, _xy);
      near = clamp((ON.point[1] - Math.hypot(D.across - _xy.x, D.ny - _xy.y)) / (ON.point[1] - ON.point[0]), 0, 1);
    } else if (R.connected) {
      const me = g.playerBatProvider.curr.pose;
      S.poseAt(s, _p); _p.toWorld(_his, _lo.set(0, G.sweetY, 0)); me.toWorld(_mid, _lo);
      const d = _mid.distanceTo(_his), c = _up.set(0, 1, 0).applyQuat(me.q).dot(_lo.set(0, 1, 0).applyQuat(_p.q));
      near = clamp((ON.near[1] - d) / (ON.near[1] - ON.near[0]), 0, 1) * clamp((c - ON.same[1]) / (ON.same[0] - ON.same[1]), 0, 1);
    }
    this.on += (near - this.on) * Math.min(1, (g.realDt || dt) * ON.in);
    if (this.state === 'live' && s > S.down && s < 0.08) { this.withN++; this.withOn += near; }
  }
  hideGhost() { this.game.ghostBat.hide(); this.game.input.desktop.guide = null; }
  get withIt() { return this.withN > 4 ? this.withOn / this.withN : null; }        // (0 .. 1 of the way down to the ball)

  // ---------------------------------------------------------------- what you are told
  announce(hold) {
    const g = this.game, L = this.lesson, D = L.def, ghost = L.step === 'ghost', keep = D.hold && (g.input.xr ? D.hold.xr : D.hold.desk), quick = hold != null && hold < 1.5;
    if (!this.planned) this.planNext();
    this.announced = true;
    if (L.gate) mapGate(g, L);
    let text = '', secs = 0;
    if (ghost && !this.told) { this.told = true; this.runs = 2; text = g.input.xr ? 'Look down: a bat shows you the way\nPut yours on it, and go through with it' : 'A bat shows you the way\nKeep the pointer in its ring'; secs = 2 * this.showFor(); }
    else if (ghost) { this.runs = 1; text = keep || D.tell; secs = this.showFor(); }
    else if (!L.n) { text = `Now on your own: six balls\n${D.tell}`; secs = 2.8; }
    if (!text) return false;
    if (ghost && this.runs === 2 && keep) text += `\n${keep}`;
    if (quick) { secs = hold; this.runs = 1; }
    this.shownAt = null;
    g.ui.prompt(text, secs + (ghost ? CONFIG.machine.countdownSec + 0.5 : 0.3), GOLD, { kind: 'info' });
    this.timer = secs;
    return true;
  }
  showFor() { return clamp((this.ghost.to - this.ghost.from) / PACE, 1.5, 4.5); }

  toOwn() {
    this.lesson.step = 'own'; this.hideGhost();
    this.planned = null; this.announced = false; this.idleN = 0; this.timer = Math.min(this.timer, 0.4);
    this.updateHud();
  }

  // (what your swing was like is known a moment after the ball has gone by: a miss waits for that)
  finish(res) {
    if (this.state === 'settle' || this.pend) return;
    if (this.swingOn && this.state === 'live') { this.pend = res; this.pendFor = 0; return; }
    super.finish(res);
  }
  // The card for a ball.
  callBall(r) {
    const g = this.game, L = this.lesson, own = L.step === 'own', w = this.withIt;
    const head = own ? `${r.pts} of 3` : r.pts === 3 ? 'That is it!' : r.pts ? 'Nearly' : 'Not yet';
    const text = own ? (r.pts === 3 ? 'Right way, on time, out of the middle' : r.text) : w != null && r.pts < 3 && w < 0.5 && r.text ? `${r.text}\nWith the bat ${Math.round(w * 100)}% of the way` : r.text && r.pts < 3 ? r.text : w != null ? `With the bat ${Math.round(w * 100)}% of the way` : '';
    g.ui.prompt(text ? `${head}\n${text}` : head, 2.0, r.color, { kind: 'info' });
    if (r.pts === 3) { g.sample('chime', { gain: 0.35 }); if (own) g.cheer(0.3); }
    return true;
  }
}

// It is over: into the book, then the page (ui/lessonsPage.js): again (with the bat first, but nothing to watch), the next one, all of them.
export function lessonOver(g, l) {
  const S = g.season, w = S ? S.lessonOver(l) : writeLesson(newLessons(), l), n = starsFor(l.score), next = nextLesson(l.id);
  cleared(g);
  if (n) { g.crowdReact('milestone'); if (g.sfx && g.settings.sound) g.sfx.sting('milestone'); }
  g.showResult({
    title: ['Not yet: once more?', 'One star', 'Two stars', 'Three stars!'][n], color: n ? GOLD : '#8fa8c4',
    lines: [`${l.def.name} · ${l.level}`, `${l.score} of ${3 * l.def.balls} points`], lesson: { ...l.view(), ...w, advice: l.advice(), next, nextName: LESSONS[next].name },
  });
}
