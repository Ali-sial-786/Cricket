import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../src/physics/math.js';
import { AIBowler, BOWLER_TYPES } from '../src/game/aiBowler.js';
import { BowlerMind, PLANS, LEN, wayOf, lenOf, plansOf, readBatter, weakness, brief, troubleOf, toldOf, noteKind, lookBack } from '../src/game/bowlerMind.js';
import { Innings } from '../src/game/scoring.js';
import { packInnings, unpackInnings } from '../src/game/matchSave.js';
import { TEAMS } from '../src/game/teams.js';
import { MIRROR } from '../src/game/hands.js';
import { CONFIG } from '../src/config.js';

// A ball on its line in the log, as batting.js writes it: what was bowled, and how you got on with it.
const faced = (inn, s, how = {}) => {
  inn.record({ runs: how.runs || 0, boundary: how.boundary || 0, wicket: how.wicket || null, wide: !!how.wide });
  const o = inn.log[inn.log.length - 1]; o.at = [0, s.length]; if (how.when) o.when = how.when; if (how.spot) o.spot = how.spot;
  noteKind(o, s, how.x ?? 0.1); return o;
};
const long = () => new Innings({ balls: 6000, wickets: 1e9 });
const MISSED = { when: 'late' }, MIDDLED = { when: 'time', spot: 'middle' };

test('what a ball says of you: out worst, then missed, edged, mishit; runs the other way; a leave or a wide nothing', () => {
  const T = (o) => troubleOf({ runs: 0, boundary: 0, ...o });
  assert.equal(T({ wicket: 'bowled' }), 1);
  assert.ok(T(MISSED) > T({ when: 'time', spot: 'edge' }) && T({ when: 'time', spot: 'edge' }) > T({ when: 'late', spot: 'low' }) && T({ when: 'late', spot: 'low' }) > T(MIDDLED));
  assert.ok(T({ ...MIDDLED, runs: 1 }) < 0 && T({ ...MIDDLED, runs: 4, boundary: 4 }) < T({ ...MIDDLED, runs: 2 }) && T({ ...MIDDLED, runs: 6, boundary: 6 }) === -1);
  assert.ok(T({ when: 'time', spot: 'edge', runs: 4, boundary: 4 }) > 0, 'four off the edge is no reason to bowl something else');
  for (const o of [{}, { wide: true, when: 'late' }, { wicket: 'run out' }]) assert.equal(T(o), null);
});

test('at easy they bowl as they always did; no evidence, no difference', () => {
  const run = (level, think) => { const b = new AIBowler(level, makeRng(5)), inn = long(); if (think) b.think(); return Array.from({ length: 120 }, () => { const s = b.next(inn); inn.record({ runs: 1 }); return `${s.name} ${s.line.toFixed(4)} ${s.length.toFixed(4)}`; }).join(); };
  assert.equal(run('easy', true), run('easy', false));
  const M = new BowlerMind('hard'), list = BOWLER_TYPES.fast.deliveries;
  assert.deepEqual(M.weigh(list, []).map((d) => d.weight), list.map((d) => d.weight));
  assert.equal(M.shift([]), 0);
});

test('they bowl more of what you miss and less of what you hit: hard more than medium', () => {
  const share = (level, how) => {
    let n = 0, all = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const b = new AIBowler(level, makeRng(seed), { ...TEAMS.SS, bowlers: [[5, 'fast']] }).think(), inn = long(); b.L = { ...b.L, loose: 0 };
      for (let i = 0; i < 90; i++) { const s = b.next(inn); faced(inn, s, s.name === 'yorker' ? how : MIDDLED); if (i >= 30) { all++; if (s.name === 'yorker') n++; } }
    }
    return n / all;
  };
  const base = share('medium', MIDDLED);
  const m = share('medium', MISSED), h = share('hard', MISSED), hit = share('hard', { ...MIDDLED, runs: 4, boundary: 4 });
  assert.ok(m > 1.25 * base, `yorkers: ${base.toFixed(3)} of the balls, missed ${m.toFixed(3)} at medium`);
  assert.ok(h > 1.5 * hit && h > m * 0.95, `at hard: missed ${h.toFixed(3)}, hit for four ${hit.toFixed(3)}`);
  assert.ok(h < 0.5, `still not all he bowls: ${h.toFixed(3)}`);
});

test('missed outside off, the line goes there, a little', () => {
  const M = new BowlerMind('hard'), inn = long();
  for (let i = 0; i < 12; i++) faced(inn, { name: 'good length', length: 6.6 }, i % 2 ? { ...MISSED, x: 0.35 } : { ...MIDDLED, runs: 4, boundary: 4, x: 0 });
  const d = M.shift(inn.log);
  assert.ok(d > 0.02 && d <= 0.08, `${d.toFixed(3)} m`);
});

test('every kind of bowler has set-ups of his own, to a right-hander and a left-hander: the last ball is not like the ones before it', () => {
  for (const left of [false, true]) {
    MIRROR.on = left;
    try {
      for (const type of Object.keys(BOWLER_TYPES)) {
        const b = new AIBowler('hard', makeRng(2), { ...TEAMS.SS, bowlers: [[5, type]] }).think(); b.L = { ...b.L, loose: 0 }; b.mind.M = { ...b.mind.M, plans: 1 };
        const inn = long(), seen = new Set(); let run = [];
        for (let i = 0; i < 400; i++) {
          const over = Math.floor(inn.legal / 6), s = b.next(inn); run.push({ ...s, over }); faced(inn, s, MIDDLED);
          if (!s.sting) continue;
          const p = PLANS[s.sting.id], lead = run.slice(-1 - s.sting.led, -1); seen.add(p.id);
          assert.equal(lead.length, s.sting.led); assert.ok(s.sting.led >= 1 && s.sting.led <= 2);
          assert.ok(lead.every((q) => q.over === over), `${type} ${p.id}: within the over`);
          if (p.id === 'away-in') assert.ok(lead.every((q) => q.way > 0) && s.way < 0, `${type}: ${lead.map((q) => q.name)} then ${s.name}`);
          if (p.id === 'in-away') assert.ok(lead.every((q) => q.way < 0) && s.way > 0, `${type}: ${lead.map((q) => q.name)} then ${s.name}`);
          if (p.id === 'turn-straight') assert.ok(lead.every((q) => q.way && q.way === lead[0].way) && !s.way, `${type}: ${lead.map((q) => q.name)} then ${s.name}`);
          if (p.id === 'back-yorker') assert.ok(lead.every((q) => q.length > 6.5) && s.length < 2.6, `${type}: ${lead.map((q) => q.length.toFixed(1))} then ${s.length.toFixed(1)}`);
          if (p.id === 'quick-slow') assert.ok(lead.every((q) => q.paceKmh > 1.08 * s.paceKmh), `${type}: ${lead.map((q) => Math.round(q.paceKmh))} then ${Math.round(s.paceKmh)}`);
          if (p.id === 'up-bouncer') assert.ok(s.name === 'bouncer' && lead.every((q) => q.name !== 'bouncer'));
          run = [];
        }
        const can = plansOf(b.attack[0].type === type ? { ...BOWLER_TYPES[type] } : BOWLER_TYPES[type]);
        assert.ok(seen.size >= 2, `${type}${left ? ' to a left-hander' : ''}: ${[...seen]} (of ${can.map((i) => PLANS[i].id)})`);
      }
    } finally { MIRROR.on = false; }
  }
});

test('never a second bouncer in the over for a set-up, and none at the death', () => {
  const b = new AIBowler('hard', makeRng(8)).think(), inn = long(); b.mind.M = { ...b.mind.M, plans: 1 };
  let over = -1, n = 0;
  for (let i = 0; i < 1200; i++) { const o = Math.floor(inn.legal / 6); if (o !== over) { over = o; n = 0; } const s = b.next(inn); if (s.name === 'bouncer') n++; assert.ok(n <= CONFIG.match.bouncersPerOver); faced(inn, s, MIDDLED); }
  const last = new Innings({ balls: 6 }); for (let i = 0; i < 6; i++) { const s = b.next(last); if (!s.spinner) assert.equal(s.sting, null); faced(last, s, MIDDLED); }
});

test('hit him for four, or get out, and the set-up is off', () => {
  for (const how of [{ ...MIDDLED, runs: 4, boundary: 4 }, { wicket: 'bowled', when: 'late' }]) {
    let checked = 0;
    for (let seed = 1; seed < 40; seed++) {
      const b = new AIBowler('hard', makeRng(seed), { ...TEAMS.SS, bowlers: [[5, 'swing']] }).think(), inn = long(); b.L = { ...b.L, loose: 0, adapt: 0 }; b.mind.M = { ...b.mind.M, plans: 1 };
      const s = b.next(inn); if (!b.mind.plan) continue;
      const was = b.mind.plan; faced(inn, s, how); b.next(inn); checked++;
      assert.notEqual(b.mind.plan, was);
    }
    assert.ok(checked > 10);
  }
});

test('told what it was only when it worked', () => {
  const s = { name: 'inswinger', length: 5.2, way: -1, sting: { id: PLANS.findIndex((p) => p.id === 'away-in'), led: 2 } }, inn = long();
  assert.equal(toldOf(faced(inn, s, { ...MISSED, wicket: 'bowled' })), 'away, away, then in');
  assert.equal(toldOf(faced(inn, { ...s, sting: { ...s.sting, led: 1 } }, MISSED)), 'away, then in');
  assert.equal(toldOf(faced(inn, s, { when: 'time', spot: 'edge' })), 'away, away, then in');
  assert.equal(toldOf(faced(inn, s, { ...MIDDLED, runs: 4, boundary: 4 })), '');
  assert.equal(toldOf(faced(inn, s, {})), '');                               // (left alone)
  assert.equal(toldOf(faced(inn, { ...s, sting: null }, MISSED)), '');
  assert.deepEqual([lookBack(inn.log).plans, lookBack(inn.log).won], [5, 3]);
  for (const p of PLANS) assert.ok(`Set up: ${p.said[0]}, ${p.said[0]}, then ${p.said[1]}`.length <= 36, `${p.id}: a line of the board`);
});

test('what they have seen of you, in words, once there is enough of it', () => {
  const inn = long(), yorker = { name: 'yorker', length: 0.9 }, good = { name: 'good length', length: 6.6 };
  faced(inn, yorker, MISSED); assert.equal(brief(readBatter(inn.log)), '', 'one ball is not enough');
  faced(inn, yorker, { ...MISSED, wicket: 'bowled' }); faced(inn, good, MIDDLED); faced(inn, good, { ...MIDDLED, runs: 2 });
  assert.equal(brief(readBatter(inn.log)), 'They think the yorker troubles you');
  const b = new AIBowler('hard', makeRng(3)).think();
  b.mind.word(inn.log); assert.equal(b.mind.word(inn.log), '', 'not the same twice running');
  const fine = long(); for (let i = 0; i < 20; i++) faced(fine, i % 2 ? yorker : good, { ...MIDDLED, runs: i % 3 });
  assert.equal(weakness(readBatter(fine.log)), '');
});

test('a game carried on later: they have forgotten nothing', () => {
  const b = new AIBowler('hard', makeRng(6)).think(), inn = long();
  for (let i = 0; i < 30; i++) faced(inn, b.next(inn), [MISSED, MIDDLED, { ...MIDDLED, runs: 4, boundary: 4 }, {}][i % 4]);
  const back = unpackInnings(JSON.parse(JSON.stringify(packInnings(inn))));
  assert.deepEqual(readBatter(back.log), readBatter(inn.log));
});

test('kinds of ball: which way each named delivery goes', () => {
  const way = (type, name) => wayOf(BOWLER_TYPES[type].deliveries.find((d) => d.name === name));
  assert.deepEqual([way('swing', 'outswinger'), way('swing', 'inswinger'), way('seam', 'off-cutter'), way('offspin', 'off-break'), way('offspin', 'doosra'), way('offspin', 'arm ball'), way('legspin', 'leg-break'), way('legspin', 'googly'), way('leftfast', 'angled across'), way('leftspin', 'turning away'), way('fast', 'yorker')],
    [1, -1, -1, -1, 1, 0, 1, -1, 1, 1, 0]);
  assert.deepEqual([0.9, 3.4, 6.6, 8.6, 11.3].map(lenOf), [LEN.yorker, LEN.full, LEN.good, LEN.back, LEN.short]);
});
