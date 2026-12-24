// Challenges (src/game/challenges.js): what each asks, how its balls score, its medals, the book of bests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHALLENGES, CHALLENGE_ORDER, Challenge, GATE, GATES, MATS, MAT, SLOTS, LEVELS, GROUPS, MEDALS, medalFor, medalCount, scoreText, nextChallenge, newBook, readBook, written, bestOf } from '../src/game/challenges.js';
import { machineDelivery } from '../src/physics/bowlingMachine.js';
import { releasePath } from '../src/game/batting.js';
import { lengthName } from '../src/physics/pitch.js';
import { isShort } from '../src/game/stride.js';

const DEG = Math.PI / 180;
// A ball off the bat that goes by the gate's line `off` degrees round, `y` up, bounced or not; a look every 1/72 s.
function hitTo(c, off, { y = 0.1, bounced = true, v = 30 } = {}) {
  c.begin();
  for (let i = 0; i < 120; i++) { const r = 0.4 + v * i / 72; if (c.watch({ x: GATE.x + Math.sin(off * DEG) * r, y, z: GATE.z - Math.cos(off * DEG) * r }, bounced, i / 72)) return; }
}
const BAT = { kind: 'hit', hit: true, edge: false, quality: 0.9, carry: 8 };

test('twelve of them, each with a name, a task and three goals that rise', () => {
  assert.equal(CHALLENGE_ORDER.length, 12);
  for (const k of ['name', 'task']) assert.equal(new Set(CHALLENGE_ORDER.map((i) => CHALLENGES[i][k])).size, 12, k);
  for (const id of CHALLENGE_ORDER) {
    const C = CHALLENGES[id], [b, s, g] = C.goals;
    assert.ok(GROUPS[C.group], id); assert.ok(0 < b && b < s && s < g, id);
    assert.deepEqual([0, b, s - 1, s, g - 1, g, g * 3].map((n) => medalFor(id, n)), [0, 1, 1, 2, 2, 3, 3], id);
    assert.ok(C.rule && C.balls >= 6 && C.balls <= 18, id);
  }
  assert.deepEqual(['bat', 'bowl', 'field'].map((g) => CHALLENGE_ORDER.filter((i) => CHALLENGES[i].group === g).length), [5, 4, 3]);
  assert.equal(nextChallenge(CHALLENGE_ORDER[11]), CHALLENGE_ORDER[0]);
  assert.deepEqual([scoreText('gate', 1), scoreText('gate', 45), scoreText('sixes', 412), scoreText('hands', 1), scoreText('hands', 8)], ['1 point', '45 points', '412 m', '1 catch', '8 catches']);
});

test('the gold can be had: every ball played as well as it can be', () => {
  const top = {
    gate: (c) => { hitTo(c, c.gate.off); return BAT; }, sixes: () => ({ ...BAT, six: true, carry: 80 }), target: (c) => ({ pitch: { x: c.mat.x, length: c.mat.length } }),
    lastover: (c) => ({ ...BAT, runs: 4, total: 4 * (c.n + 1), wickets: 0 }), newball: () => ({ ...BAT, runs: 1, total: 1, wickets: 0 }), dust: (c) => ({ ...BAT, runs: 4, total: 4 * (c.n + 1), wickets: 0 }),
    timber: (c) => ({ wicket: 'bowled', wickets: c.n + 1, total: 0 }), burst: () => ({ beaten: true, wickets: 0, total: 0 }), web: () => ({ beaten: true, wickets: 0, total: 0 }),
    hands: () => ({ ok: true }), high: () => ({ ok: true }), reflex: () => ({ ok: true }),
  };
  for (const id of CHALLENGE_ORDER) {
    const c = new Challenge(id), told = [];
    for (let i = 0; !c.done; i++) { assert.ok(i < 40, id); const r = c.ball(top[id](c)); if (r.medal) told.push(r.medal); }
    assert.equal(c.view().medal, 3, `${id}: ${c.score}`); assert.equal(c.goal, null);
    if (id !== 'dust') assert.ok(told.length && told[told.length - 1] === 3, `${id}: the gold is told when it comes`);
  }
});

test('through the gate: under the bar, over it, just wide, and past it; the last ball twice over', () => {
  const c = new Challenge('gate'), off = () => c.gate.off;
  hitTo(c, off()); let r = c.ball(BAT); assert.deepEqual([r.pts, r.mark], [10, 3]);
  hitTo(c, off() + 9, { y: 1.9, bounced: false }); assert.equal(c.ball(BAT).pts, 10, 'on the full, but under the bar');
  hitTo(c, off() - 9, { y: 6, bounced: false }); assert.equal(c.ball(BAT).pts, 5, 'over it');
  hitTo(c, off() + 18); assert.equal(c.ball(BAT).pts, 3, 'just wide');
  hitTo(c, off() - 40); assert.equal(c.ball(BAT).pts, 0, 'nowhere near');
  c.begin(); assert.equal(c.ball(BAT).text, 'It did not get there');
  c.begin(); assert.equal(c.ball({ kind: 'beaten', hit: false }).text, 'Missed');
  hitTo(c, off()); c.ball(BAT); hitTo(c, off()); r = c.ball(BAT);
  assert.equal(c.score, 48); assert.equal(c.left, 1); assert.equal(c.double, 2); assert.match(c.tell()[0], /DOUBLE/);
  hitTo(c, off()); r = c.ball(BAT); assert.equal(r.pts, 20); assert.equal(r.medal, 2, 'and with it the silver'); assert.ok(c.done);
  // (either side of straight behind is one place: 175 and -175 are ten degrees apart)
  const b = new Challenge('gate'); b.begin(); b.passed = { off: -360 + GATES[0].off + 5, y: 0, bounced: true }; assert.equal(b.ball(BAT).pts, 10);
});

test('the gate: each stroke\'s ball asks for that stroke, and its gate is where the stroke sends it', () => {
  assert.deepEqual([...new Set(GATES.map((g) => g.key))].sort(), ['cover', 'cut', 'on', 'pull', 'straight', 'sweep']);
  for (let i = 1; i < GATES.length; i++) assert.notEqual(GATES[i].key, GATES[i - 1].key, 'never the same twice running');
  for (const level of LEVELS) for (let i = 0; i < GATES.length; i++) {
    const c = new Challenge('gate', { level }); for (let k = 0; k < i; k++) c.log.push({ pts: 0, m: 0 });
    const G = c.gate, p = releasePath(machineDelivery(c.settings(), () => 0.5)), short = G.key === 'pull' || G.key === 'cut';
    assert.equal(isShort(p.cY), short, `${level} ${G.key}: ${p.cY.toFixed(2)} m up as it gets to you`);
    assert.ok(Math.abs(p.length - G.length) < 0.3, `${G.key}: pitches where it is set`);
    // (on a monitor the bat goes through the line of the ball, a little inside-out or across it: xr/input.js)
    if (!short) assert.ok(Math.abs(p.cX - G.line) < 0.16, `${G.key}: ${p.cX}`);
  }
});

test('into the stands: metres of sixes, nothing else', () => {
  const c = new Challenge('sixes');
  assert.equal(c.ball({ ...BAT, six: true, carry: 92.4 }).pts, 92);
  assert.deepEqual([c.ball({ ...BAT, six: false, boundary: 4, carry: 60 }).pts, c.ball({ ...BAT, carry: 58 }).pts, c.ball({ kind: 'bowled', hit: false, wicket: 'bowled' }).pts], [0, 0, 0]);
  assert.equal(c.view().text, '92 m'); assert.equal(c.left, 6); assert.equal(c.done, false);
  for (const b of SLOTS) assert.ok(b.length > 3 && b.length < 5 || b.length > 9, 'in the slot, or short');
});

test('on the spot: on the mat, round it, the right length; too full, too short, on the full', () => {
  const c = new Challenge('target'), at = (dx, dl) => ({ pitch: { x: c.mat.x + dx, length: c.mat.length + dl } }), [w, l] = MAT.half;
  assert.deepEqual([c.ball(at(w - 0.01, -l + 0.01)).pts, c.ball(at(-w - 0.05, 0)).pts, c.ball(at(0, l + 0.1)).pts, c.ball(at(1, 0)).pts], [10, 5, 5, 2]);
  assert.match(c.ball(at(0, 3)).text, /^Too short/); assert.match(c.ball(at(0, -3)).text, /^Too full/); assert.equal(c.ball({ pitch: null }).text, 'Full toss');
  for (const m of MATS) { const n = lengthName(m.length); assert.ok(m.name.toLowerCase().startsWith(n), `${m.name} is ${n}`); assert.ok(m.length - MAT.half[1] > 0.2, 'in front of the stumps'); }
});

test('the new ball: middled or left alone is worth most; out three times, and it is over', () => {
  const c = new Challenge('newball'), t = { total: 0, wickets: 0 };
  assert.equal(c.ball({ ...BAT, ...t }).pts, 2); assert.equal(c.ball({ ...t, kind: 'left', left: true }).pts, 2);
  assert.equal(c.ball({ ...BAT, ...t, quality: 0.5 }).pts, 1); assert.equal(c.ball({ ...BAT, ...t, edge: true }).pts, 1);
  assert.equal(c.ball({ ...t, beaten: true }).pts, 0); assert.equal(c.ball({ ...t, struck: 'pads' }).text, 'It hit you');
  assert.equal(c.ball({ ...t, extra: true }).pts, 0); assert.equal(c.n, 6, 'a wide does not count as one of the balls');
  for (const w of [1, 2, 3]) { assert.equal(c.done, false); c.ball({ total: 0, wickets: w, wicket: 'bowled' }); }
  assert.ok(c.done); assert.equal(c.score, 6);
});

test('runs: as the innings has them; on the dust bowl five off for a wicket, never below nothing', () => {
  const c = new Challenge('lastover');
  c.ball({ ...BAT, runs: 4, total: 4, wickets: 0 }); const w = c.ball({ extra: true, total: 5, wickets: 0 });
  assert.equal(w.pts, 1); assert.equal(c.n, 1); assert.equal(c.ball({ ...BAT, runs: 4, total: 9, wickets: 0 }).medal, 1);
  c.ball({ wicket: 'caught', total: 9, wickets: 1 }); assert.equal(c.done, false); c.ball({ wicket: 'bowled', total: 9, wickets: 2 }); assert.ok(c.done);
  const d = new Challenge('dust');
  d.ball({ wicket: 'bowled', total: 0, wickets: 1 }); assert.equal(d.score, 0);
  d.ball({ ...BAT, runs: 6, total: 6, wickets: 1 }); assert.equal(d.score, 1);
  const up = d.ball({ ...BAT, runs: 6, total: 16, wickets: 1 }); assert.equal(d.view().medal, 1); assert.equal(up.medal, 0, 'not told: it may go again');
  const o = d.ball({ wicket: 'stumped', total: 16, wickets: 2 }); assert.equal(o.pts, -5); assert.equal(d.view().medal, 0);
});

test('a spell: wickets most, then the edge and past the bat; a wide is bowled again', () => {
  const c = new Challenge('burst'), t = { total: 0, wickets: 0 };
  assert.deepEqual([{ wicket: 'lbw', wickets: 1 }, { edge: true, hit: true }, { beaten: true }, { struck: 'thigh' }, {}, { runs: 1, hit: true }, { runs: 1, edge: true, hit: true }, { extra: true }].map((f) => c.ball({ ...t, ...f }).pts), [10, 4, 4, 2, 1, 0, 0, 0]);
  assert.equal(c.n, 7); assert.equal(c.score, 21);
  const k = new Challenge('timber');
  k.ball({ wicket: 'bowled', wickets: 1, total: 0 }); k.ball({ wickets: 1, total: 4, runs: 4 }); assert.equal(k.score, 1); assert.equal(k.view().goal.text, '2 wickets');
});

test('the book: a best a level, the medal that is new, nothing odd let in', () => {
  const B = newBook(), go = (id, score, level = 'medium') => { const c = new Challenge(id, { level }); c.score = score; return written(B, c); };
  assert.deepEqual(go('gate', 31), { was: null, best: 31, record: true, fresh: 1 });
  assert.deepEqual(go('gate', 20), { was: 31, best: 31, record: false, fresh: 0 });
  assert.deepEqual(go('gate', 82), { was: 31, best: 82, record: true, fresh: 3 });
  assert.deepEqual(go('gate', 40, 'hard'), { was: null, best: 40, record: true, fresh: 1 });
  assert.deepEqual(go('hands', 0), { was: null, best: 0, record: false, fresh: 0 }, 'played, if to no good');
  assert.equal(bestOf(B, 'gate', 'easy'), null); assert.equal(B.played, 5);
  assert.deepEqual(medalCount(B, 'medium'), [11, 0, 0, 1]); assert.deepEqual(medalCount(B, 'hard', 'bat'), [4, 1, 0, 0]);
  assert.deepEqual(readBook(JSON.parse(JSON.stringify(B))), B);
  assert.deepEqual(readBook({ best: { 'gate:medium': 'x', 'nope:easy': 4, 'gate:hard': -2, 'cut:easy': 3, 'dust:easy': 7 }, played: -1 }), { v: 1, played: 0, best: { 'dust:easy': 7 } });
  for (const raw of [null, 3, 'a', []]) assert.deepEqual(readBook(raw), newBook());
  assert.equal(MEDALS.length, 4);
});
