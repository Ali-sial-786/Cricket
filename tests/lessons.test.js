// The batting lessons (src/game/lessons.js): what they teach and how a ball is marked, the book of stars; the see-through bat that
// shows the way (game/ghostStroke.js in the headset, xr/ghostPointer.js at a monitor), which must be right: whoever follows it hits the
// ball out of the middle, on time, down the lane; and the computer's batter who shows the stroke first (aiBatter.js show).
import test from 'node:test';
import assert from 'node:assert/strict';
import { LESSONS, LESSON_ORDER, Lesson, STEPS, STARS, GHOST_BALLS, OWN_BALLS, starsFor, nextLesson, newLessons, readLessons, writeLesson, lessonBest, starCount, lessonToTake } from '../src/game/lessons.js';
import { GhostStroke } from '../src/game/ghostStroke.js';
import { AIBatter } from '../src/game/aiBatter.js';
import { Season } from '../src/game/season.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { Pose } from '../src/physics/math.js';
import { CONFIG } from '../src/config.js';
import { LEVELS } from '../src/game/challenges.js';
import { ballOf, want, withBat, withMouse } from './lessonRig.js';

const three = await import('three').catch(() => null), skip = three ? false : 'three.js is not here';
const GOOD = { hit: true, edge: false, off: 0, launch: -5, exit: 25, carry: 5, read: { when: 'time', spot: 'middle', late: 0 } };
const marks = (L, r) => { L.begin(); return L.marks(r); }, all = (m) => m.way + m.time + m.middle;

test('eight strokes, each with its ball, its lane, three things to see and one to keep in mind', () => {
  assert.deepEqual(LESSON_ORDER, ['defence', 'straight', 'cover', 'flick', 'cut', 'pull', 'sweep', 'lofted']);
  assert.equal(new Set(LESSON_ORDER.map((i) => LESSONS[i].name)).size, 8);
  assert.equal(nextLesson('lofted'), 'defence');
  for (const id of LESSON_ORDER) {
    const D = LESSONS[id];
    assert.ok(D.name && D.task.length < 60 && D.where && D.tell.length < 60, id);
    assert.deepEqual(D.see.map((s) => Math.sign(s[0])), [-1, 0, 1], `${id}: before the ball, at it, after it`);
    // (what is told while the picture stands still: two lines that a card holds)
    for (const [, s] of D.see) { assert.ok(s.split('\n').length === 2, s); for (const l of s.split('\n')) assert.ok(l.length <= 44, `${l.length}: ${l}`); }
    const L = new Lesson(id), G = L.gate;
    assert.equal(!!G, !D.soft); if (G) { assert.equal(G.off, D.way.off); assert.ok(G.half >= 15 && G.half <= 40, id); }
  }
  // (a lane is wider on easy, narrower on hard; your own six come at your level's pace, the ones with the bat always at the lesson's)
  const at = (level, step) => { const L = new Lesson('cover', { level }); L.step = step; return L; };
  assert.ok(at('easy', 'own').half > at('medium', 'own').half && at('medium', 'own').half > at('hard', 'own').half);
  assert.ok(at('hard', 'own').settings().paceKmh > at('medium', 'own').settings().paceKmh);
  assert.equal(at('hard', 'ghost').settings().paceKmh, at('easy', 'ghost').settings().paceKmh);
});

test('a ball is marked for where it went, when, and off which part of the bat; and one word says what to mend', () => {
  const L = new Lesson('cover', { from: 'own' }), at = LESSONS.cover.way.off, say = (r) => marks(L, { ...GOOD, off: at, ...r });
  assert.equal(all(say({})), 3); assert.equal(say({}).text, '');
  assert.deepEqual([say({ off: 0 }).way, say({ off: 0 }).text], [0, 'Too straight']);
  assert.equal(say({ off: 95 }).text, 'Too square');
  assert.deepEqual([say({ read: { when: 'late', spot: 'middle' } }).time, say({ read: { when: 'late', spot: 'middle' } }).text], [0, 'Too late: start sooner']);
  assert.equal(say({ read: { when: 'early', spot: 'middle' } }).text, 'Too early: wait for it');
  assert.equal(say({ read: { when: 'time', spot: 'low' } }).text, 'Low on the bat');
  assert.deepEqual([say({ edge: true }).middle, say({ edge: true }).text], [0, 'Off the edge']);
  assert.equal(all(say({ hit: false })), 0); assert.equal(say({ hit: false }).text, 'Missed');
  assert.equal(say({ hit: false, left: true }).text, 'Left alone'); assert.equal(say({ wicket: 'bowled' }).text, 'Bowled!');
  // A block goes down and dies, wherever it goes; it has no timing, only a bat that is there.
  const B = new Lesson('defence', { from: 'own' }), soft = { ...GOOD, off: 50, launch: -14, exit: 6, read: { when: 'push', spot: 'middle' } };
  assert.equal(all(marks(B, soft)), 3); assert.equal(marks(B, { ...soft, exit: 20 }).way, 0); assert.match(marks(B, { ...soft, exit: 20 }).text, /hard/);
  assert.equal(marks(B, { ...soft, launch: 25 }).way, 0); assert.match(marks(B, { ...soft, launch: 25 }).text, /air/);
  // Over the top: up, and far enough on your own; met on the way up, a moment after the bat was at its fastest, is what it is.
  const T = new Lesson('lofted', { from: 'own' }), up = { ...GOOD, launch: 28, exit: 26, carry: 48 };
  assert.equal(all(marks(T, up)), 3); assert.equal(marks(T, { ...up, launch: 3, carry: 6 }).way, 0); assert.equal(marks(T, { ...up, carry: 20 }).way, 0);
  assert.equal(marks(T, { ...up, read: { when: 'early', spot: 'middle', late: -0.04 } }).time, 1); assert.equal(marks(T, { ...up, read: { when: 'early', spot: 'middle', late: -0.12 } }).time, 0);
  assert.equal(marks(L, { ...GOOD, off: at, read: { when: 'early', spot: 'middle', late: -0.04 } }).time, 0, 'for a drive that is early');
  const G = new Lesson('lofted', { from: 'ghost' }); assert.equal(all(marks(G, { ...up, carry: 20 })), 3, 'in slow motion with the bat nobody hits it that far');
});

test('three steps: watching, along with the bat, six on your own; points are only for your own', () => {
  const L = new Lesson('straight', { level: 'hard', best: 9 }), at = LESSONS.straight.way.off;
  assert.deepEqual([L.step, L.score, L.done, L.view().text], ['watch', 0, false, 'Practice']);
  L.step = 'ghost'; assert.deepEqual(L.turn, { n: 1, of: GHOST_BALLS });
  for (let i = 0; i < GHOST_BALLS; i++) { L.begin(); const r = L.ball({ ...GOOD, off: at }); assert.equal(r.pts, 3); assert.equal(r.text, 'Perfect'); }
  assert.deepEqual([L.shown, L.n, L.score, L.done], [GHOST_BALLS, 0, 0, false]);
  L.step = 'own'; assert.deepEqual(L.turn, { n: 1, of: OWN_BALLS });
  for (let i = 0; i < OWN_BALLS; i++) { assert.ok(!L.done); L.begin(); L.ball(i === 2 ? { ...GOOD, hit: false } : { ...GOOD, off: at }); }
  assert.deepEqual([L.done, L.score, L.stars, L.left], [true, 15, 3, 0]);
  const v = L.view(); assert.deepEqual([v.lesson, v.score, v.stars, v.text], [true, 15, 3, '15 points']);
  assert.deepEqual(STEPS, ['watch', 'ghost', 'own']);
  assert.deepEqual([0, STARS[0] - 1, STARS[0], STARS[1], STARS[2], 18].map(starsFor), [0, 0, 1, 2, 3, 3]);
  // What to work on: what cost the most.
  const run = (r) => { const M = new Lesson('straight', { from: 'own' }); while (!M.done) { M.begin(); M.ball({ ...GOOD, off: at, ...r }); } return M.advice(); };
  assert.match(run({}), /level up/); assert.match(run({ hit: false }), /Watch it/); assert.match(run({ read: { when: 'late', spot: 'middle' } }), /late/i); assert.match(run({ read: { when: 'early', spot: 'middle' } }), /early/i);
  assert.equal(run({ off: at + 60 }), LESSONS.straight.tell); assert.match(run({ read: { when: 'time', spot: 'high' } }), /Eyes on the ball/);
});

test('the book of stars: the best of each lesson at each level, kept between visits, whatever is found in the store', () => {
  const kept = {}, store = { load: (k) => kept[k] ?? null, save: (k, v) => { kept[k] = JSON.parse(JSON.stringify(v)); } }, over = (id, score, level = 'medium') => { const l = new Lesson(id, { level }); l.step = 'own'; l.score = score; return l; };
  const S = new Season(store);
  assert.equal(lessonToTake(S.lessons, 'medium'), 'defence');
  let w = S.lessonOver(over('defence', 11)); assert.deepEqual([w.was, w.best, w.record, w.fresh], [null, 11, true, 2]);
  w = S.lessonOver(over('defence', 7)); assert.deepEqual([w.was, w.best, w.record, w.fresh], [11, 11, false, 0], 'a worse one takes nothing away');
  S.lessonOver(over('straight', 18)); S.lessonOver(over('cover', 14, 'hard'));
  assert.equal(starCount(S.lessons, 'medium'), 5); assert.equal(starCount(S.lessons, 'hard'), 3); assert.equal(lessonToTake(S.lessons, 'medium'), 'cover');
  const again = new Season(store); assert.deepEqual(again.lessons, S.lessons); assert.equal(again.lessons.done, 4);
  for (const bad of [null, 5, 'x', {}, { best: 3 }, { best: { 'cover:medium': 'many', 'nothing:medium': 4, 'cut:hard': 400 }, done: -2 }]) { const B = readLessons(bad); assert.equal(lessonBest(B, 'cover', 'medium'), null); assert.ok((lessonBest(B, 'cut', 'hard') ?? 0) <= 18); assert.equal(B.done, 0); }
  const B = newLessons(); for (const id of LESSON_ORDER) writeLesson(B, over(id, id === 'pull' ? 6 : 12)); assert.equal(lessonToTake(B, 'medium'), 'pull', 'every one has a star: the one with the fewest');
});

test('in the headset: held on the see-through bat, yours does the lesson, wherever you stand and however tall you are', () => {
  for (const id of LESSON_ORDER) {
    const { L, d, way } = ballOf(id), g = new GhostStroke(), bad = []; let n = 0;
    for (const eye of [1.3, 1.5, 1.66, 1.85]) for (const x of [-0.55, -0.4, -0.25, 0]) for (const z of [-1.35, -1.05, -0.75]) for (const level of LEVELS) {
      assert.ok(g.plan(id, way, { x, z, eye }, want(L.def), 0.55), id);
      const r = withBat(g, d, { level, hz: n % 2 ? 90 : 72, assist: ['normal', 'off', 'high'][n % 3], sweep: id === 'sweep' }), m = marks(L, r); n++;
      if (all(m) < 3) bad.push(`eye ${eye} at ${x}, ${z}, ${level}: ${r.hit ? `${r.off.toFixed(0)} round, ${r.launch.toFixed(0)} up, ${r.exit.toFixed(0)} m/s, ${r.read.when} ${r.read.spot}` : 'missed'}`);
    }
    assert.equal(bad.length, 0, `${id}: ${bad.length} of ${n}: ${bad.slice(0, 3).join(' | ')}`);
  }
});

test('in the headset: nobody is on it to the millimetre: 20 ms early or late, or 3 cm off it, is still good', () => {
  for (const id of LESSON_ORDER) {
    const { L, d, way } = ballOf(id), g = new GhostStroke(); let got = 0, n = 0;
    g.plan(id, way, { x: -0.3, z: -1.05, eye: 1.6 }, want(L.def), 0.55);
    for (const late of [-0.02, 0, 0.02]) for (const [dx, dy] of [[0, 0], [0.03, 0], [-0.03, 0], [0, 0.03], [0, -0.03]]) { got += all(marks(L, withBat(g, d, { late, dx, dy, sweep: id === 'sweep' }))); n += 3; }
    assert.ok(got >= 0.88 * n, `${id}: ${got} of ${n}`);
  }
});

test('at a monitor: keep the pointer in the ring and it is all right, at any frame rate, right- and left-handed; and the bat shown is yours', { skip }, async () => {
  const { GhostPointer } = await import('../src/xr/ghostPointer.js'), { setMirror } = await import('../src/game/hands.js');
  try {
    for (const left of [false, true]) {
      setMirror(left);
      for (const id of LESSON_ORDER) {
        const { L, d, way } = ballOf(id), g = new GhostPointer(); assert.ok(g.plan(id, way, { x: -0.05 }, null, 0.55), id);
        for (const hz of [60, 72, 144]) {
          let far = 0; const r = await withMouse(id, g, d, way, { hz, track: (k, a, b) => { if (k > -0.4 && k < 0) far = Math.max(far, a.p.distanceTo(b.p)); } }), m = marks(L, r);
          assert.equal(all(m), 3, `${id} ${left ? 'left' : 'right'} ${hz} Hz: ${r.hit ? `${r.off.toFixed(0)} round, ${r.launch.toFixed(0)} up, ${r.exit.toFixed(0)} m/s, ${r.read.when} ${r.read.spot}` : 'missed'}`);
          assert.ok(far < 0.1, `${id} ${hz} Hz: the bat shown is ${(far * 100).toFixed(1)} cm from yours`);
        }
      }
    }
  } finally { setMirror(false); }
});

test('at a monitor a swing is as early or late as the pointer is: half-way as the ball comes is on time', { skip }, async () => {
  const { GhostPointer } = await import('../src/xr/ghostPointer.js'), { d, way } = ballOf('straight'), g = new GhostPointer();
  g.plan('straight', way, { x: -0.05 }, null, 1);
  // (one easy pull from top to bottom, `long` s, half-way c s after the ball is there)
  const pull = (long, c) => (s) => { const u = Math.min(1, Math.max(0, (s - c) / long + 0.5)); return { x: 0.12, y: s < c - long / 2 - 0.35 ? 0.3 : 0.92 - 1.84 * u * u * u * (10 - 15 * u + 6 * u * u) }; };
  for (const hz of [60, 144]) for (const long of [0.18, 0.25, 0.35]) {
    const at = async (c) => (await withMouse('straight', g, d, way, { hz, pace: 1, own: pull(long, c) })).read;
    const mid = await at(0); assert.equal(mid.when, 'time', `${long} s at ${hz} Hz: ${mid.when} ${mid.share && mid.share.toFixed(2)}`);
    const soon = await at(-0.1), late = await at(0.1);
    assert.equal(soon.when, 'early', `${long} at ${hz}`); assert.equal(late.when, 'late', `${long} at ${hz}`);
    assert.ok(Math.abs(Math.abs(soon.late) - 0.1) < 0.045 && Math.abs(Math.abs(late.late) - 0.1) < 0.045, `100 ms: ${soon.late.toFixed(3)} ${late.late.toFixed(3)}`);
  }
});

test('the computer\'s batter who shows it first sends it down the lane too', () => {
  for (const id of LESSON_ORDER) {
    const { L, d } = ballOf(id), ai = new AIBatter(CONFIG), W = new PhysicsWorld(CONFIG, 3), bat = W.addBat('ai', ai, ai.geom, 1); bat.enabled = true;
    ai.setDifficulty('hard'); ai.reset(); ai.forget(); ai.setReady(-0.6);
    W.advanceTo(0); W.launch({ pos: d.releasePos.clone(), vel: d.vel.clone(), spin: d.spin, swing: d.swing, seamDeg: d.seamDeg, seamRandomScale: 0 });
    const plan = ai.show(W.ball.clone(), 0, L.def.shot); assert.ok(plan, `${id}: he can reach it`);
    let hit = null; for (let t = 1 / 90; t < 2 && !hit; t += 1 / 90) { W.advanceTo(t); hit = W.drainEvents().find((e) => e.type === 'bat') || null; }
    assert.ok(hit && !hit.isEdge && hit.face === 'front', id);
    const v = hit.vel, off = Math.atan2(v.x, -v.z) * 180 / Math.PI, up = Math.atan2(v.y, Math.hypot(v.x, v.z)) * 180 / Math.PI, D = L.def;
    assert.ok(Math.abs(off - D.way.off) < D.way.half, `${id}: ${off.toFixed(0)} round, not ${D.way.off}`);
    assert.ok(D.loft ? up > 13 : up < 12, `${id}: ${up.toFixed(0)} up`);
  }
});

test('the see-through bat never jumps: from guard to guard, a frame at a time', () => {
  const p = new Pose(), q = new Pose();
  for (const id of LESSON_ORDER) {
    const { L, way } = ballOf(id), g = new GhostStroke(); g.plan(id, way, { x: -0.3, z: -1.05, eye: 1.6 }, want(L.def), 0.55);
    g.poseAt(g.from, p);
    for (let t = g.from; t <= g.to; t += 0.55 / 72) { g.poseAt(t, q); const v = q.p.distanceTo(p.p) * 72; assert.ok(v < 11, `${id} at ${t.toFixed(2)}: the hands at ${v.toFixed(1)} m/s`); assert.ok(p.q.angleTo(q.q) < 0.6, `${id} at ${t.toFixed(2)}: turned ${(p.q.angleTo(q.q) * 57.3).toFixed(0)} degrees in a frame`); p.copy(q); }
  }
});

// ---- how it goes (game/lessonPlay.js), with a stand-in for the game
async function lessonGame(id, { xr = false, from = 'watch' } = {}) {
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  const { LessonSession, WATCH, readFor } = await import('../src/game/lessonPlay.js'), said = [], shown = [];
  const btn = () => ({ down: false, pressed: false }), hand = () => ({ connected: xr, buttons: { a: btn(), b: btn(), trigger: btn(), squeeze: btn() }, stick: { x: 0, y: 0 } });
  const g = {
    simTime: 100, realDt: 1 / 72, timeScale: 1, timeScaleTarget: 1, clock: 0, rng: () => 0.5, rigOffset: { x: 0, z: 0 }, coachSeen: new Set(), viewOverride: null, eventFrame: false, said, shown,
    input: { xr, left: hand(), right: hand(), headPose: { p: { x: -0.3, y: 1.6, z: -1 } }, desktop: { guide: null } }, settings: { autoFeed: true, difficulty: 'medium', guardX: -0.05, sound: false }, diff: CONFIG.difficulty.medium,
    world: { ball: { active: false, pos: { x: 0, y: 0, z: -19 }, clone() { return this; } }, time: 0, launch() { g.launched = (g.launched || 0) + 1; }, removeBall() {}, resetWickets() {} },
    stumps: { batting: { reset() {} }, bowling: { reset() {} } }, machine: { setCue(n) { g.cue = n; } }, umpires: { setLook() {}, place() {}, signal() {} }, marks: { gate() {}, clear() {} },
    ballView: { visible: false, setVisible(v) { this.visible = v; }, clearTrail() {}, mesh: { quaternion: { identity() {} } } }, ghostBat: { on: false, hide() { this.on = false; }, lay() {}, show() { this.on = true; } },
    aiBatter: { setDifficulty() {}, reset() {}, forget() {}, setReady() {}, show: (b, t) => ({ Tc: t + 0.6 }) }, aiBat: { enabled: false }, batterView: { runnerOnly: true, running: null, up: false, show(v) { this.up = v; } },
    playerBatProvider: { curr: { pose: new Pose() } }, beginViewOverride(x, z) { this.viewOverride = { x, z }; }, endViewOverride() { this.viewOverride = null; }, sample: () => true, sfx: { beep() {}, whoosh() {} }, say() {}, cheer() {},
    replay: { pending: null, fade: { dark: false, fadingOut: false, cut() { this.dark = this.fadingOut = false; }, fadeOut() { this.fadingOut = true; this.dark = true; } } }, ceremony: { holding: false },
    ui: { hud: true, showHud(v) { this.hud = v; }, setHud() {}, setBoard(l) { this.board = l; }, setMap() {}, map() {}, prompt(t, secs) { if (t) said.push({ t, secs, at: g.clock }); }, bigSting() {} },
  };
  const s = new LessonSession(g, { lesson: new Lesson(id, { from }), title: 'Lesson' }); g.session = s;
  const step = (n = 1) => { for (let i = 0; i < n; i++) { g.clock += g.realDt; g.timeScale += (g.timeScaleTarget - g.timeScale) * Math.min(1, g.realDt * 10); g.simTime += g.realDt * g.timeScale; g.world.time = g.simTime; s.watchOn(g.simTime, g.realDt); if (!s.watch) return true; } return false; };
  return { g, s, step, said, WATCH, readFor };
}

test('watching: once as it is, once slowed down with a word at each of the three moments, long enough to read; then it is your turn', { skip }, async () => {
  for (const id of LESSON_ORDER) {
    const { g, s, step, said, readFor } = await lessonGame(id); s.startWatch(0);
    assert.ok(g.viewOverride && !g.ui.hud && g.aiBat.enabled && g.batterView.up && !g.batterView.runnerOnly, `${id}: you stand aside, he is there`);
    let least = 1; for (let i = 0; i < 72 * 60 && s.watch; i++) { step(); if (s.watch) least = Math.min(least, g.timeScale); }
    assert.ok(!s.watch, `${id}: it ends`); assert.ok(g.clock > 14 && g.clock < 32, `${id}: ${g.clock.toFixed(1)} s`); assert.equal(g.launched, 2); assert.ok(least < 0.05, 'the picture all but stands still');
    const words = said.filter((x) => /^\d\n/.test(x.t)); assert.deepEqual(words.map((x) => x.t.slice(2)), LESSONS[id].see.map((x) => x[1]), id);
    for (let i = 0; i < 3; i++) { const secs = readFor(LESSONS[id].see[i][1]); assert.ok(secs >= 2.3 && secs < 5.5, `${secs}`); if (i) assert.ok(words[i].at - words[i - 1].at >= readFor(LESSONS[id].see[i - 1][1]) - 0.02, `${id}: the word before has been up long enough`); }
    assert.ok(!g.viewOverride && g.ui.hud && !g.aiBat.enabled && !g.batterView.up && g.batterView.runnerOnly && !g.ballView.visible && g.timeScaleTarget === 1, `${id}: and all is as it was`);
    assert.equal(s.lesson.step, 'ghost'); assert.equal(s.state, 'idle');
  }
});

test('X, Space or a skip end the watching at once, and leaving in the middle of it puts everything back', { skip }, async () => {
  let r = await lessonGame('cover'); r.s.startWatch(0); r.step(200); assert.ok(r.s.watch);
  r.g.input.left.buttons.a.down = true; r.s.handleInput(r.g.input); r.g.input.left.buttons.a.down = false;
  let n = 0; while (!r.step() && n++ < 200); assert.ok(n < 60, `${n} frames`); assert.equal(r.s.lesson.step, 'ghost');
  r = await lessonGame('cover'); r.s.startWatch(0); r.step(400); assert.equal(r.s.skipToNext(0.2), 'next'); assert.ok(!r.s.watch && !r.g.viewOverride && r.g.ui.hud); assert.equal(r.s.lesson.step, 'ghost');
  r = await lessonGame('cover'); r.s.startWatch(0); r.step(700); r.s.leaveWatch(true); assert.ok(!r.g.viewOverride && !r.g.aiBat.enabled && r.g.batterView.runnerOnly && r.g.ui.hud && r.g.timeScaleTarget === 1); assert.equal(r.s.lesson.step, 'watch', 'nothing has been taught yet');
});

test('with the bat: the next ball is known beforehand and the stroke for it laid before it comes; after the last one you are on your own', { skip }, async () => {
  for (const xr of [false, true]) {
    const { g, s } = await lessonGame('pull', { xr, from: 'ghost' });
    s.state = 'idle'; s.planNext(); assert.ok(!s.laid);
    let n = 0; while (!s.laid && n++ < 5) s.workOut(); assert.ok(s.laid && n <= 3 && s.met > 0.3 && s.met < 1.2, `${xr}: laid in ${n} looks, met ${s.met}`);
    const first = s.planned.delivery; s.planNext(); assert.ok(s.sameWay(first) && s.way, 'the same ball to the millimetre: its way is known already'); s.workOut(); assert.ok(s.laid, 'and one look lays it');
    s.updateViews(1 / 72, false); assert.equal(g.ghostBat.on, true); if (!xr) assert.ok(g.input.desktop.guide && g.input.desktop.guide.k > 0);
    s.lesson.shown = GHOST_BALLS; s.toOwn(); assert.equal(s.lesson.step, 'own'); assert.equal(g.ghostBat.on, false); assert.equal(g.input.desktop.guide, null);
    s.updateViews(1 / 72, false); assert.equal(g.ghostBat.on, false, 'nothing shows it now');
  }
});
