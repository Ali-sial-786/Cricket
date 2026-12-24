import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, CPU_LEVELS, cpuLevelFor, QUALITY_NAMES, fixedLevel, FrameStats, Governor, deviceKey, startLevel, nextStart, sharpnessScale, SHARPNESS_NAMES, sharpSteps, sharpMovable, graphicsTurn, deskSteps, DeskGuard, DESK_MOST, DESK_LEAST, DESK_COARSE } from '../src/render/quality.js';

// Drive the governor with frames at `hz`, each with probability `miss` of having missed one refresh.
function run(gov, stats, { seconds, hz = 90, miss = 0, rng = Math.random, paused = false, t0 = 0, onLevel = null }) {
  let t = t0;
  const p = 1000 / hz;
  for (let i = 0; i < seconds * hz; i++) {
    const m = rng() < miss ? 1 : 0;
    t += p * (1 + m);
    stats.frame(t, 2, 1);
    const before = gov.level;
    gov.update((p * (1 + m)) / 1000, stats.latePct, paused, stats.spanMs >= 900);
    if (onLevel && gov.level !== before) onLevel(gov.level, t);
  }
  return t;
}
function seeded(s) { return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

test('levels: the top level is the game as designed; the rate goes first, then the lens edges; the resolution never', () => {
  const top = LEVELS[0];
  assert.equal(top.foveation, 0.25); assert.equal(top.viewport, 1); assert.equal(top.crowd, 1);
  assert.equal(top.crowdAnim, true); assert.equal(top.shadows, 2); assert.equal(top.detail, true); assert.equal(top.turf, true); assert.equal(top.particles, 1);
  for (let i = 1; i < LEVELS.length; i++) {
    const a = LEVELS[i - 1], b = LEVELS[i];
    assert.ok(b.crowd <= a.crowd && b.hz <= a.hz && b.particles <= a.particles && b.lodNear <= a.lodNear && b.shadows <= a.shadows, b.name);
    assert.ok(b.foveation >= a.foveation, 'each step down gives up more of the lens edges, never the middle');
  }
  // the first step down is the rate alone
  assert.deepEqual({ ...LEVELS[1], name: 0, hz: 0, visionSteps: 0 }, { ...LEVELS[0], name: 0, hz: 0, visionSteps: 0 });
  // the owner: "I can barely see detail when looking at the bowler": every level draws the full viewport,
  // and the players' cloth and the whole crowd stay until the last one
  assert.ok(LEVELS.every((l) => l.viewport === 1));
  // (REVIEW11: a side-on batter sees the bowler off the middle of the eye buffer: the lens edges go late and never fully)
  assert.ok(LEVELS.slice(0, 3).every((l) => l.foveation === 0.25) && LEVELS.every((l) => l.foveation <= 0.75));
  assert.ok(LEVELS[2].sky === 0 && LEVELS[2].turfFar < 100 && LEVELS[1].sky === 1 && LEVELS[1].turfFar >= 1e4, 'the cheap shader detail goes before the lens edges');
  assert.ok(LEVELS.slice(0, -1).every((l) => l.detail && l.crowd === 1 && l.turf));
  assert.deepEqual(QUALITY_NAMES, ['auto', 'ultra', 'high', 'medium', 'low', 'minimum']);
  assert.equal(fixedLevel('auto'), -1); assert.equal(fixedLevel('low'), 3);
});

test('processor levels: the rate first, then how often far figures are posed', () => {
  assert.deepEqual(CPU_LEVELS[0], { hz: 90, anim: 0, shadows: 2, particles: 1 });
  assert.equal(CPU_LEVELS[1].hz, 72); assert.equal(CPU_LEVELS[1].anim, 0);
  for (let i = 1; i < CPU_LEVELS.length; i++) { const a = CPU_LEVELS[i - 1], b = CPU_LEVELS[i]; assert.ok(b.hz <= a.hz && b.anim >= a.anim && b.shadows <= a.shadows && b.particles <= a.particles); }
  for (let i = 0; i < LEVELS.length; i++) assert.ok(cpuLevelFor(i) < CPU_LEVELS.length && CPU_LEVELS[cpuLevelFor(i)].hz <= LEVELS[i].hz);
});

test('governor: a ladder that is not to blame never drops, and does not climb while frames are late', () => {
  const g = new Governor({ start: 2 }), s = new FrameStats(); s.setTarget(72);
  let t = 0; const p = 1000 / 72;
  for (let i = 0; i < 72 * 30; i++) { t += p * 2; s.frame(t, 11, 4); g.update(p * 2 / 1000, s.latePct, false, s.spanMs >= 900, s.bound !== 'cpu'); }
  assert.equal(s.bound, 'cpu');                          // 15 ms of work in a 13.9 ms period
  assert.equal(g.level, 2, 'the graphics ladder holds: the processor is the cause');
  // clean frames, but the level above is not worth trying (the work would not fit its period): no climb
  for (let i = 0; i < 72 * 30; i++) { t += p; s.frame(t, 6, 3); g.update(p / 1000, s.latePct, false, s.spanMs >= 900, s.bound !== 'cpu', false); }
  assert.equal(g.level, 2);
  for (let i = 0; i < 72 * 13; i++) { t += p; s.frame(t, 6, 3); g.update(p / 1000, s.latePct, false, s.spanMs >= 900, s.bound !== 'cpu', true); }
  assert.equal(g.level, 1);
});

test('frame stats: who is late (processor, graphics, or either)', () => {
  const s = new FrameStats(); s.setTarget(72); let t = 0; const p = 1000 / 72;
  for (let i = 0; i < 100; i++) { t += p * 2; s.frame(t, 3, 2); }
  assert.equal(s.bound, 'gpu');                          // 5 of 13.9 ms
  for (let i = 0; i < 100; i++) { t += p * 2; s.frame(t, 6, 3); }
  assert.equal(s.bound, 'both');                         // 9 of 13.9 ms
  for (let i = 0; i < 100; i++) { t += p * 2; s.frame(t, 8, 4); }
  assert.equal(s.bound, 'cpu');
  for (let i = 0; i < 100; i++) { t += p; s.frame(t, 8, 4); }
  assert.equal(s.bound, '');
});

test('sharpness: the choice of the player, never changed by the game; 90 Hz is earned between sessions', () => {
  // Standard is the panel's own pixels (the browser's recommended size is smaller on the Quest)
  assert.deepEqual(SHARPNESS_NAMES, ['lighter', 'standard', 'high']);
  assert.equal(sharpnessScale('lighter', 1.2), 1);
  assert.equal(sharpnessScale('standard', 1.2), 1.2);
  assert.equal(sharpnessScale('standard', null), 1.2, 'a guess until a session has said');
  assert.equal(sharpnessScale('standard', 1), 1);
  assert.equal(sharpnessScale('standard', 3), 1.5, 'never a silly size');
  assert.ok(sharpnessScale('high', 1.2) > 1.2 && sharpnessScale('high', 1.5) <= 1.6);
  assert.ok(SHARPNESS_NAMES.every((n) => sharpnessScale(n, 1.2) >= 1), 'never under the browser\'s own size');
  // a short session decides nothing
  assert.deepEqual(nextStart({ level: 1, cpu: 1 }, { s: 60, start: 1, typical: 1, cpu: 1, latePct: 0, fits90: true }), { level: 1, cpu: 1, hz90Fail: 0 });
  // 72 Hz held easily and the work would fit 90: try 90 next time
  const good = { s: 300, start: 1, typical: 1, cpu: 1, latePct: 0.4, fits90: true };
  assert.deepEqual(nextStart({ level: 1, cpu: 1 }, good), { level: 0, cpu: 0, hz90Fail: 0 });
  assert.equal(nextStart({ level: 1, cpu: 1 }, { ...good, latePct: 3 }).level, 1);
  assert.equal(nextStart({ level: 1, cpu: 1 }, { ...good, fits90: false }).level, 1);
  // 90 Hz that did not hold: back to 72, counted; after two failures it is not tried again
  const failed = nextStart({ level: 0, cpu: 0 }, { s: 300, start: 0, typical: 1, cpu: 1, latePct: 6, fits90: true });
  assert.deepEqual(failed, { level: 1, cpu: 1, hz90Fail: 1 });
  assert.equal(nextStart({ level: 1, cpu: 1, hz90Fail: 2 }, good).level, 1);
  // a session that sat lower starts there
  assert.equal(nextStart({ level: 1, cpu: 1 }, { s: 300, start: 1, typical: 3, cpu: 2, latePct: 9, fits90: false }).level, 3);
});

test('frame stats: missed refreshes from the gaps between frames', () => {
  const s = new FrameStats();
  s.setTarget(90);
  let t = 0;
  for (let i = 0; i < 90; i++) { t += 1000 / 90; s.frame(t, 3, 2); }
  assert.equal(s.missedPct, 0);
  assert.ok(Math.abs(s.fps - 90) < 1, String(s.fps));
  // every other frame takes two refreshes: a third of the refreshes are missed
  for (let i = 0; i < 120; i++) { t += (1000 / 90) * (i % 2 ? 2 : 1); s.frame(t, 3, 2); }
  assert.ok(Math.abs(s.missedPct - 33.3) < 3, String(s.missedPct));
  assert.equal(s.bound, 'gpu');                            // 5 ms of CPU work in an 11 ms period (under half)
  for (let i = 0; i < 120; i++) { t += 2000 / 90; s.frame(t, 9, 3); }
  assert.equal(s.bound, 'cpu');
  assert.ok(Math.abs(s.updMs - 9) < 1e-3 && Math.abs(s.rendMs - 3) < 1e-3);
  assert.equal(s.latePct, 100);
  // a long hitch counts all the refreshes it covered, but is one late frame
  const s2 = new FrameStats(); s2.setTarget(90); let u = 0;
  for (let i = 0; i < 80; i++) { u += 1000 / 90; s2.frame(u, 3, 2); }
  const before = s2.totalMissed; u += 100; s2.frame(u, 0, 0);
  assert.equal(s2.totalMissed - before, 8);
  assert.ok(s2.latePct < 2 && s2.missedPct > 8, `${s2.latePct} ${s2.missedPct}`);
});

test('frame stats: no target rate (a monitor) learns the period from the gaps', () => {
  const s = new FrameStats();
  let t = 0;
  for (let i = 0; i < 300; i++) { t += 1000 / 144; s.frame(t); }
  assert.ok(Math.abs(s.period - 1000 / 144) < 0.3, String(s.period));
  assert.equal(s.missedPct, 0);
});

test('governor: drops within about a second of missed frames, two levels on a bad stall', () => {
  const g = new Governor({ start: 0 }), s = new FrameStats();
  s.setTarget(90);
  let at = null;
  run(g, s, { seconds: 3, miss: 0 });
  assert.equal(g.level, 0);
  run(g, s, { seconds: 1.6, miss: 0.2, rng: seeded(1), t0: 3000, onLevel: (l, t) => { if (at == null) at = t; } });
  assert.equal(g.level, 1);
  assert.ok(at - 3000 < 1300, `dropped after ${at - 3000} ms`);
  const g2 = new Governor({ start: 0 }), s2 = new FrameStats(); s2.setTarget(90);
  run(g2, s2, { seconds: 3, miss: 0 });
  run(g2, s2, { seconds: 0.8, miss: 0.9, rng: seeded(2), t0: 3000 });   // (~1.5 s: most frames take two refreshes)
  assert.equal(g2.level, 2);
  // one long hitch a second (a GC): never a drop
  const g3 = new Governor({ start: 0 }), s3 = new FrameStats(); s3.setTarget(90);
  let t3 = 0;
  for (let i = 0; i < 90 * 30; i++) { t3 += i % 90 === 0 ? 120 : 1000 / 90; s3.frame(t3, 2, 1); g3.update(1 / 90, s3.latePct, false, s3.spanMs >= 900); }
  assert.equal(g3.level, 0);
});

test('governor: climbs only after ~10 s clean, holds after every change', () => {
  const g = new Governor({ start: 3 }), s = new FrameStats(); s.setTarget(90);
  const ups = [];
  run(g, s, { seconds: 9, miss: 0, onLevel: (l, t) => ups.push([l, t]) });
  assert.equal(g.level, 3, 'no climb before 10 s');
  run(g, s, { seconds: 4, t0: 9000, onLevel: (l, t) => ups.push([l, t]) });
  assert.equal(g.level, 2);
  assert.ok(ups[0][1] >= 10000);
  // the next climb needs its own 10 s (the hold, then the clean spell from zero)
  run(g, s, { seconds: 9, t0: 13000 });
  assert.equal(g.level, 2);
});

test('governor: no oscillation on a level that is just too slow (backoff), nor on noise', () => {
  // Level 0 misses 15% of refreshes, level 1 is clean: it must settle on 1 and try 0 less and less often.
  const g = new Governor({ start: 1 }), s = new FrameStats(); s.setTarget(90);
  const rng = seeded(7); let t = 0, changes = 0;
  const p = 1000 / 90;
  for (let i = 0; i < 90 * 600; i++) {                       // ten minutes
    const m = g.level === 0 && rng() < 0.15 ? 1 : 0;
    t += p * (1 + m); s.frame(t, 2, 1);
    const b = g.level; g.update(p * (1 + m) / 1000, s.latePct, false, s.spanMs >= 900); if (g.level !== b) changes++;
  }
  assert.equal(g.level, 1);
  assert.ok(changes <= 12, `${changes} changes in 10 min`);
  assert.ok(g.climbNeed(0) >= 80, String(g.climbNeed(0)));
  // A noisy signal around the thresholds (0-6% misses at every level) never moves it down, rarely up.
  const g2 = new Governor({ start: 2 }), s2 = new FrameStats(); s2.setTarget(90);
  let c2 = 0; const r2 = seeded(11);
  for (let i = 0; i < 90 * 300; i++) {
    const m = r2() < 0.03 ? 1 : 0; t += p * (1 + m); s2.frame(t, 2, 1);
    const b = g2.level; g2.update(p * (1 + m) / 1000, s2.latePct, false, true); if (g2.level !== b) c2++;
  }
  assert.ok(g2.level >= 1 && c2 <= 2, `level ${g2.level}, ${c2} changes`);
});

test('governor: paused (menus, loading, cuts) never changes the level; fixed overrides', () => {
  const g = new Governor({ start: 0 }), s = new FrameStats(); s.setTarget(90);
  run(g, s, { seconds: 5, miss: 0.5, rng: seeded(3), paused: true });
  assert.equal(g.level, 0);
  g.setFixed(4);
  run(g, s, { seconds: 20, miss: 0, t0: 5000 });
  assert.equal(g.level, 4);
  g.setFixed(-1);
  run(g, s, { seconds: 1, miss: 0, t0: 25000 });
  assert.equal(g.level, 4, 'back to auto: starts from where it was');
});

test('governor: benchmark decides fast (drops in well under a second, climbs after 2 s)', () => {
  const g = new Governor({ start: 2 }), s = new FrameStats(); s.setTarget(90);
  g.benchmark(6);
  run(g, s, { seconds: 3.2, miss: 0, paused: true });         // (menus are open on the safety screen: still measured)
  assert.equal(g.level, 1);
  const g2 = new Governor({ start: 1 }), s2 = new FrameStats(); s2.setTarget(90);
  g2.benchmark(6); let at = null;
  run(g2, s2, { seconds: 2, miss: 0.4, rng: seeded(5), onLevel: (l, t) => { if (at == null) at = t; } });
  assert.ok(g2.level >= 2 && at < 1500, `${g2.level} at ${at}`);
});

test('sharpness steps on Auto: from the full Standard buffer down to exactly Lighter\'s pixels', () => {
  for (const n of [undefined, 1, 1.2, 1.35, 1.5, 2]) {
    const st = sharpSteps(n);
    assert.equal(st.length, 3); assert.equal(st[0], 1);
    if (sharpnessScale('standard', n) > 1) assert.ok(st[1] < st[0] && st[2] < st[1], 'each step draws less');
    else assert.deepEqual(st, [1, 1, 1], 'Standard is Lighter there: nothing to give');
    assert.ok(Math.abs(st[2] * sharpnessScale('standard', n) - sharpnessScale('lighter', n)) < 1e-12, 'the last step is Lighter');
  }
  // only Auto with Sharpness left at Standard, and only where the drawn viewport can be scaled
  assert.equal(sharpMovable('auto', 'standard', true), true);
  assert.equal(sharpMovable('auto', 'standard', false), false);
  assert.equal(sharpMovable('auto', 'high', true), false, 'a player\'s High is kept');
  assert.equal(sharpMovable('auto', 'lighter', true), false);
  for (const q of QUALITY_NAMES.slice(1)) assert.equal(sharpMovable(q, 'standard', true), false, `a fixed ${q} level keeps its sharpness`);
});

// perf.js's graphics side in miniature: the level and the sharpness governors, one change at a time.
function runGraphics(g, s, stats, { seconds, hz = 72, miss = 0, rng, movable = true, log, gClimbOK = (lv) => lv > 1 }) {
  let t = stats.lastAt || 0;
  const p = 1000 / hz;
  for (let i = 0; i < seconds * hz; i++) {
    const m = rng() < miss ? 1 : 0;
    t += p * (1 + m);
    stats.frame(t, 2, 1);
    const dt = (p * (1 + m)) / 1000, full = stats.spanMs >= 900, l0 = g.level, s0 = s.level, ok = gClimbOK(g.level);
    const T = graphicsTurn(g.level, s.level, 3, movable, true, ok);
    g.update(dt, stats.latePct, false, full, T.g, ok);
    s.update(dt, stats.latePct, false, full, T.s, T.sClimbOK);
    if (g.level !== l0) { s.clean = 0; s.hold = s.holdS; }
    if (s.level !== s0) { g.clean = 0; g.hold = g.holdS; }
    if (g.level !== l0 || s.level !== s0) log.push(`L${g.level}S${s.level}`);
  }
}

test('Auto, GPU short at 72 Hz: sharpness steps down to Lighter before any level drops, and comes back last', () => {
  const opt = { holdS: 1, climbS: 3, badS: 0.5 };
  const g = new Governor({ ...opt, start: 1, top: 1 }), s = new Governor({ ...opt, levels: 3, start: 0 }), stats = new FrameStats(), log = [], rng = seeded(4);
  runGraphics(g, s, stats, { seconds: 4, miss: 0.3, rng, log });
  assert.deepEqual(log.slice(0, 2), ['L1S1', 'L1S2'], 'sharpness first, a step at a time');
  runGraphics(g, s, stats, { seconds: 4, miss: 0.3, rng, log });
  assert.ok(log.includes('L2S2'), 'then the levels, with sharpness already at Lighter');
  const down = log.length;
  runGraphics(g, s, stats, { seconds: 120, miss: 0, rng, log });
  const up = log.slice(down), firstS = up.findIndex((x) => /S1$/.test(x));
  assert.ok(up.length >= 3 && firstS > 0, up.join(' '));
  assert.ok(up.slice(0, firstS).every((x) => /S2$/.test(x)) && up[firstS - 1] === 'L1S2', 'the levels climb back first');
  assert.equal(up[up.length - 1], 'L1S0', 'then sharpness, to the full Standard size');
});

test('sharpness is not moved off Auto / Standard, nor at 90 Hz (the rate goes first)', () => {
  const opt = { holdS: 1, climbS: 3, badS: 0.5 };
  // not movable (a fixed level, High or Lighter chosen, no viewport scaling): the levels drop as before
  let g = new Governor({ ...opt, start: 1 }), s = new Governor({ ...opt, levels: 3, start: 0 }), log = [];
  runGraphics(g, s, new FrameStats(), { seconds: 4, miss: 0.3, rng: seeded(5), movable: false, log });
  assert.ok(log.length >= 1 && log.every((x) => /S0$/.test(x)), log.join(' '));
  // at Ultra (90 Hz) the first step is the rate, then sharpness at 72
  g = new Governor({ ...opt, start: 0 }); s = new Governor({ ...opt, levels: 3, start: 0 }); log = [];
  runGraphics(g, s, new FrameStats(), { seconds: 3, hz: 90, miss: 0.3, rng: seeded(6), log, gClimbOK: () => false });
  assert.equal(log[0], 'L1S0');
  assert.equal(log[1], 'L1S1');
});

test('device key and start level', () => {
  const q = 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/36.0 Chrome/128 VR Safari/537.36';
  const k1 = deviceKey(q, 'Adreno (TM) 740'), k2 = deviceKey(q, 'Adreno (TM) 740'), k3 = deviceKey(q, 'Adreno (TM) 650');
  assert.equal(k1, k2); assert.notEqual(k1, k3); assert.ok(/^Quest3-/.test(k1), k1);
  assert.equal(startLevel(null, q), 1);
  assert.equal(startLevel(null, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 0);
  assert.equal(startLevel(3, q), 3);
  assert.equal(startLevel(9, q), 1);
});

test('the simulation is fixed-step: the same ball at 72, 90 or a stuttering frame rate', async () => {
  const { PhysicsWorld } = await import('../src/physics/world.js');
  const { machineDelivery, DEFAULT_MACHINE } = await import('../src/physics/bowlingMachine.js');
  const { CONFIG } = await import('../src/config.js');
  const fly = (frameTimes) => {
    const w = new PhysicsWorld(CONFIG, 5), d = machineDelivery(DEFAULT_MACHINE, null);
    w.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: d.seamDeg, seamRandomScale: 0 });
    const ev = [];
    for (const t of frameTimes) { w.advanceTo(t); for (const e of w.drainEvents()) ev.push(`${e.type}@${e.t.toFixed(5)}`); }
    return { p: [w.ball.pos.x, w.ball.pos.y, w.ball.pos.z].map((v) => v.toFixed(9)).join(), ev: ev.join() };
  };
  const at = (hz) => Array.from({ length: Math.ceil(1.5 * hz) }, (_, i) => Math.min(1.5, (i + 1) / hz));
  const r72 = fly(at(72)), r90 = fly(at(90));
  const rng = seeded(9), jit = []; for (let t = 0; t < 1.5;) { t = Math.min(1.5, t + (rng() < 0.2 ? 2 : 1) / 90); jit.push(t); }
  const rj = fly(jit);
  assert.equal(r72.p, r90.p); assert.equal(r72.ev, r90.ev);
  assert.equal(rj.p, r90.p); assert.equal(rj.ev, r90.ev);
});

// ---------------------------------------------------------------- a monitor's picture
test('monitor: from the screen\'s own pixels down, never too many and never too few', () => {
  assert.deepEqual(deskSteps(1, 1280, 720), [1]);                          // a small window is left alone
  const hd = deskSteps(1, 1920, 1080); assert.equal(hd[0], 1); assert.ok(hd.length === 2 && hd[1] > 0.8 && hd[1] < 0.85);
  const five = deskSteps(2, 2560, 1440); assert.ok(five[0] ** 2 * 2560 * 1440 <= DESK_MOST + 1 && five[0] > 1.4);      // a 5K screen: not all of its 15 million
  for (const [d, w, h] of [[1, 1920, 1080], [2, 1920, 1080], [3, 1440, 900], [1.5, 2560, 1440], [undefined, 1600, 900]]) {
    const s = deskSteps(d, w, h);
    assert.ok(s[0] <= 2 && s[0] > 0); for (let i = 1; i < s.length; i++) { assert.ok(s[i] < s[i - 1]); assert.ok(s[i] ** 2 * w * h >= DESK_LEAST && s[i] >= DESK_COARSE); }
  }
});

// A screen of `hz` whose graphics chip needs `perPixel` ms a million pixels: a frame is shown at the next refresh.
function screen({ hz = 60, perPixel = 4, work = 3, dpr = 2, w = 1920, h = 1080, cap = 0 }) {
  const S = new FrameStats(), G = new DeskGuard(); G.size(dpr, w, h);
  let t = 0; const seen = [];
  return { S, G, seen, run(s, paused = false) {
    for (const end = t + s * 1000; t < end;) {
      const ms = Math.max(work, perPixel * G.ratio ** 2 * w * h / 1e6), gap = Math.max(Math.ceil(ms / (1000 / hz) - 1e-6) * 1000 / hz, cap);
      t += gap; S.frame(t, work * 0.7, work * 0.3); const r = G.ratio; if (G.update(gap / 1000, S, paused) !== r) seen.push([t / 1000, G.ratio]);
    }
    return G.ratio;
  } };
}
test('monitor: a chip that cannot draw them all gets fewer, and then holds the screen\'s rate', () => {
  const s = screen({ perPixel: 4 });                                        // 33 ms at the full 8.3 million: 30 pictures a second
  s.run(30);
  assert.ok(s.seen.length >= 1 && s.G.ratio < 2, JSON.stringify(s.seen));
  assert.ok(s.S.fps > 58, `${s.S.fps}`);
  const at = s.G.ratio; s.run(60); assert.equal(s.G.ratio, at);             // and stays there
});
test('monitor: a chip that can is left alone, also on a fast screen', () => {
  for (const o of [{ perPixel: 1 }, { perPixel: 1, hz: 144 }, { perPixel: 1.5, hz: 120 }, { perPixel: 0.5, hz: 75 }]) { const s = screen(o); s.run(30); assert.deepEqual(s.seen, [], JSON.stringify(o)); }
});
test('monitor: thirty a second to save the battery is not the pixels\' fault: they are given back', () => {
  const s = screen({ perPixel: 0.5, cap: 1000 / 30 }); s.run(60);
  assert.equal(s.G.ratio, s.G.steps[0]); assert.ok(s.G.done);
  const n = s.seen.length; s.run(60); assert.equal(s.seen.length, n);
});
test('monitor: nor is a slow processor\'s, and nothing is judged out of play', () => {
  const cpu = screen({ perPixel: 1, work: 28 }); cpu.run(20); assert.deepEqual(cpu.seen, []);
  const menu = screen({ perPixel: 6 }); menu.run(20, true); assert.deepEqual(menu.seen, []);
});
test('monitor: a new window starts again at the top', () => {
  const s = screen({ perPixel: 4 }); s.run(30); assert.ok(s.G.at > 0);
  s.G.size(2, 1920, 1080); assert.ok(s.G.at > 0);                           // (the same one: nothing changes)
  assert.equal(s.G.size(2, 1600, 900), deskSteps(2, 1600, 900)[0]);
});

// ---------------------------------------------------------------- the faster rate
test('90 Hz is kept only clean on the whole: a frame late here and there all the time is worse than 72 without any', () => {
  for (const [miss, stays] of [[0.005, true], [0.015, true], [0.05, false]]) {
    const gov = new Governor({ dropPct: 8, badS: 0.5, climbS: 20, holdS: 2, topPct: 3, start: 0 }), stats = new FrameStats(); stats.setTarget(90);
    run(gov, stats, { seconds: 90, hz: 90, miss, rng: seeded(7) });
    assert.equal(gov.level === 0, stays, `${miss * 100}% late: level ${gov.level} (${gov.lastReason})`);
  }
  const plain = new Governor({ dropPct: 100, cleanPct: -1, start: 1, topPct: 3 }), st = new FrameStats(); st.setTarget(72);
  run(plain, st, { seconds: 60, hz: 72, miss: 0.04, rng: seeded(5) });
  assert.ok(plain.level === 1, 'only the faster rate is held to it');
});
test('a spell at 90 Hz that had to go back counts against it, however long it lasted', () => {
  const r = nextStart({ level: 0, cpu: 0 }, { s: 200, start: 0, typical: 0, cpu: 0, latePct: 2, fits90: true, fell: true });
  assert.deepEqual(r, { level: 1, cpu: 1, hz90Fail: 1 });
  assert.equal(nextStart({ level: 0, cpu: 0 }, { s: 200, start: 0, typical: 0, cpu: 0, latePct: 1, fits90: true }).level, 0);
});
