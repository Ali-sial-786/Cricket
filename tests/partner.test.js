// Your partner's calls (src/game/partner.js): what he goes by, when he says it and when he keeps quiet; and that it is good advice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Partner, SAYS, CALL, toSpare } from '../src/game/partner.js';
import { Fielding } from '../src/game/fielding.js';
import { Runs, underThrow } from '../src/game/running.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { predict } from '../src/physics/trajectory.js';
import { Vec3, makeRng } from '../src/physics/math.js';
import { CONFIG } from '../src/config.js';
import { defaultSettings } from '../src/game/settings.js';

const F = CONFIG.field, DT = 1 / 72;
// A ball hit at 0 that is back at the stumps at `back` s; you at your end, or on a run.
const field = (o = {}) => ({ hitT: 0, dead: false, outcome: null, throwArrived: null, throw: null, plan: null, byes: false, fielded: false, dropped: false, back: 9, estimateBack(t) { return this.back - t; }, boundaryAhead: () => false, ...o });
const batters = (o = {}) => ({ active: true, closed: false, completed: 0, running: false, goingBack: false, diving: false, timeLeft: 0, remaining: 0, idle: 0, ...o });
// (when it has to be back for so many s to spare on the next run, at t)
const with_ = (spare, t, r = batters()) => t + spare + (r.running ? r.timeLeft : CALL.off) + (r.running || r.completed ? F.runNext : F.runFirst);
const partner = () => { const p = new Partner(); p.reset(); return p; };
const first = (spare, t = 0.5, o = {}, ro = {}) => { const r = batters(ro); return partner().hear(t, field({ back: with_(spare, t, r), ...o }), r); };

test('the first run: yes with time in hand, a quick one, no; and wait where it could be either', () => {
  assert.equal(first(1), 'yes'); assert.equal(first(CALL.yes + 0.02), 'yes');
  assert.equal(first(0), 'quick'); assert.equal(first(CALL.quick + 0.02), 'quick');
  assert.equal(first(-0.3), 'wait'); assert.equal(first(CALL.no - 0.05), 'no');
  assert.equal(first(CALL.idle - 0.3), '', 'a ball straight to a man: nobody asks');
  assert.equal(first(1, 0.2), '', 'before he can tell');
  for (const o of [{ dead: true }, { outcome: { kind: 'runs' } }, { throwArrived: {} }, { hitT: null }, { boundaryAhead: () => true }]) assert.equal(first(1, 0.5, o), '', JSON.stringify(o));
  assert.equal(first(1, 0.5, {}, { closed: true }), ''); assert.equal(first(1, 0.5, {}, { active: false }), '');
  assert.ok(Math.abs(toSpare(field({ back: 6, throw: { tArrive: 5 } }), batters(), 1) - (4 - CALL.off - F.runFirst)) < 1e-9, 'a throw on its way is what counts');
});

test('a ball in the air: wait, until it is down or caught', () => {
  const p = partner(), r = batters(), L = field({ plan: { airborne: true }, back: 9 });
  assert.equal(p.hear(0.4, L, r), 'wait'); for (let t = 0.41; t < 3; t += DT) assert.equal(p.hear(t, L, r), '');
  L.dropped = true; p.look(3); assert.equal(p.hear(3, L, r), 'yes');
});

test('he says it once, does not change his mind at once, and waits no longer than he may', () => {
  const p = partner(), r = batters(), L = field(), out = [];
  const go = (from, to, spare) => { for (let t = from; t < to; t += DT) { L.back = with_(spare, t, r); const c = p.hear(t, L, r); if (c) out.push([c, t]); } };
  go(0, 0.5, 0.6); go(0.5, 1.2, -0.7);
  assert.deepEqual(out.map((x) => x[0]), ['yes', 'no']); assert.ok(out[1][1] - out[0][1] >= CALL.again);
  go(1.2, 2.5, -2); assert.equal(out.length, 2, 'no, and no more about it');
  p.reset(); out.length = 0; go(0, 3, -0.3);
  assert.deepEqual(out.map((x) => x[0]), ['wait', 'no']); assert.ok(Math.abs(out[1][1] - out[0][1] - CALL.waits) < 0.05);
  // (from yes to a sharp one is still yes)
  p.reset(); out.length = 0; go(0, 0.5, 0.3); go(0.5, 2, 0); assert.deepEqual(out.map((x) => x[0]), ['yes']);
});

test('something has gone wrong out there: he looks again, and answers either way', () => {
  const p = partner(), r = batters(), L = field();
  L.back = with_(-2, 0.4, r); assert.equal(p.hear(0.4, L, r), '');
  p.look(1, 0.4); L.back = with_(1, 1.2, r); assert.equal(p.hear(1.2, L, r), '', 'not before he has seen where it goes');
  L.back = with_(1, 1.45, r); assert.equal(p.hear(1.45, L, r), 'yes');
  p.reset(); p.look(1, 0.4); L.back = with_(-3, 1.45, r); assert.equal(p.hear(1.45, L, r), 'no', 'you will be asking yourself');
});

test('running: another one or not, as you come to the end of this one', () => {
  const on = (o) => batters({ running: true, timeLeft: 0.6, remaining: 0.25, ...o }), t = 4;
  const say = (spare, o = {}) => { const r = on(o); return partner().hear(t, field({ back: with_(spare, t, r) }), r); };
  assert.equal(say(1), 'more'); assert.equal(say(0), 'hurry'); assert.equal(say(-0.8), 'enough'); assert.equal(say(-0.3), '', 'he keeps looking');
  assert.equal(say(1, { timeLeft: 2 }), '', 'too early to tell');
  assert.equal(say(1, { completed: 1 }), 'more');
});

test('a throw that is beating you home: go back, or dive; and back too where you have only just set off and it is nowhere near a run', () => {
  const t = 4, run = (o) => batters({ running: true, timeLeft: 2, remaining: 0.8, ...o });
  assert.equal(partner().hear(t, field({ throw: { tArrive: t + 1.5, released: false } }), run()), 'back');
  assert.equal(partner().hear(t, field({ throw: { tArrive: t + 0.4, released: true } }), run({ timeLeft: 0.5, remaining: 0.2 })), 'dive');
  assert.equal(partner().hear(t, field({ back: t + 1 }), run()), 'back', 'before there is a throw');
  assert.equal(partner().hear(t, field({ back: t + 1, plan: { airborne: true } }), run()), '', 'not under a ball in the air');
  const p = partner(), L = field({ throw: { tArrive: t + 1.5, released: false } });
  assert.equal(p.hear(t, L, run()), 'back'); assert.equal(p.hear(t + 0.1, L, run()), '', 'once');
});

test('what he says has words, a colour and a time for it; it is on by default', () => {
  for (const [k, s] of Object.entries(SAYS)) assert.ok(typeof s[0] === 'string' && s[0].length < 24 && /^#[0-9a-f]{6}$/.test(s[1]) && s[2] > 0.5 && s[3] >= 0, k);
  for (const k of ['yes', 'quick', 'no', 'wait', 'more', 'hurry', 'enough', 'back', 'dive']) assert.ok(SAYS[k], k);
  assert.equal(defaultSettings().partnerCalls, true);
});

// You run when he says so, .35 s after, and turn back or dive when he says that: seeded hits, the field and the running as in the game.
function obey(n, seed) {
  const o = { runs: 0, out: 0, calls: {}, tries: 0 }, hits = makeRng(seed);
  for (let i = 0; i < n; i++) {
    const L = new Fielding({ rng: makeRng(seed + 100 + i), catchSkill: 0.72, throwSkill: 1, spinner: i % 3 === 0, bowlerFields: true }), W = new PhysicsWorld(undefined, 50 + i), r = new Runs(), P = partner();
    let t = 10; L.runs = r; L.autoRuns = false; L.newBall(); for (let k = 0; k < 40; k++) { t += DT; L.update(DT, t, null, W); } L.walkIn(); for (let k = 0; k < 70; k++) { t += DT; L.update(DT, t, null, W); } L.onRelease();
    const a = (hits() - 0.5) * 4.6, v = 9 + hits() * 24, e = -0.12 + 0.3 * hits() * hits();
    W.advanceTo(t); W.launch({ pos: new Vec3(-0.2, 0.7, -1.6), vel: new Vec3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).scale(v) }); W.ball.batted = true; W.ball.bouncesSinceBat = 0;
    L.onHit(W.ball, t, predict(W.ball, { maxTime: 8, h: 1 / 240 })); r.begin(t, { x: -0.4, z: -1.1 }, { x: -1.35, z: -18.75 });
    let due = null, res = null;
    for (let k = 0; k < 72 * 13 && res === null; k++) {
      t += DT; W.advanceTo(t); for (const ev of W.drainEvents()) if (ev.type === 'boundary') L.onBoundary(ev);
      L.update(DT, t, W.ball.active ? W.ball : null, W);
      for (const ev of L.events) if (/misfield|stop|beaten|loose/.test(ev.type)) P.look(t, ev.type === 'misfield' ? 0.4 : 0);
      L.events.length = 0;
      const c = P.hear(t, L, r); if (c) { o.calls[c] = (o.calls[c] || 0) + 1; due = { c, t: t + CALL.off }; }
      if (due && (t >= due.t || /more|hurry/.test(due.c))) {
        if (/yes|quick|more|hurry/.test(due.c)) { if (!r.running) { if (r.call()) o.tries++; due = null; } }
        else { if (due.c === 'back') r.turnBack(); if (due.c === 'dive' && L.throw) { r.diveEnd = L.throw.end; r.dive(t); } due = null; }
      }
      r.update(DT);
      if (L.outcome) res = L.outcome.kind === 'boundary' ? L.outcome.runs : 0;
      else if (L.throwArrived) { const ta = L.throwArrived, short = r.running ? r.shortBy() : -1; if (r.running && short > 0) { res = 0; o.out++; } else if (ta.direct && !(r.rate !== 0 && short > -0.45)) { L.throwArrived = null; L.directRunsOn(t); } else res = r.makeGround(); }
    }
    o.runs += res || 0;
  }
  return o;
}

test('it is good advice: most of the runs that are there, and hardly ever run out', () => {
  const a = obey(110, 3), b = obey(110, 40), tries = a.tries + b.tries, out = a.out + b.out;
  assert.ok(tries > 70, `${tries} runs tried`); assert.ok(out / tries < 0.05, `run out ${out} times in ${tries}`);
  const says = { ...a.calls }; for (const k in b.calls) says[k] = (says[k] || 0) + b.calls[k];
  for (const k of ['yes', 'quick', 'no', 'wait', 'more']) assert.ok(says[k] >= 2, `${k}: ${says[k] || 0} times (${JSON.stringify(says)})`);
  assert.ok((a.runs + b.runs) / 220 > 0.8, `${a.runs + b.runs} runs from 220 hits`);
});

test('a throw is judged the same way for them as for you (underThrow)', () => {
  assert.equal(underThrow({ timeLeft: 1, remaining: 0.7, goingBack: false }, 0, { tArrive: 0.7, released: false }), 'back');
  assert.equal(underThrow({ timeLeft: 1, remaining: 0.3, goingBack: false }, 0, { tArrive: 0.7, released: false }), null);
  assert.equal(underThrow({ timeLeft: 1, remaining: 0.3, goingBack: false }, 0, { tArrive: 1.02, released: true }), 'dive');
  assert.equal(underThrow({ timeLeft: 1, remaining: 0.3, goingBack: false }, 0, { tArrive: 1.3, released: true }), null);
});
