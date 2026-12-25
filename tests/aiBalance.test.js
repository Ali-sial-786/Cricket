// The AI batter's balance when you bowl, the owner-facing numbers: seeded balls, headless
// (tests/aiBalance.js: the game's deliveries as the auto run-up bowls them, the AI's plan and
// swing in the physics world, the session's pad check and LBW judging, the field and the runs the
// AI batters take). A sensible bowler's mix (60% good length on or just outside off, 20% full and
// straight, 10% short, 10% yorkers) from the fast bowler, at the batting side's first-innings
// intent (aggression 0.5, modes.js). At medium: a wicket every 11-18 balls or so, a boundary every
// 5-8, about four balls in ten dots, caught the commonest way out, LBW a regular one (15-25% of
// them, the owner's "for AI batter lbw shouldn't be rare"; with bowled, the likeliest off full straight
// balls and yorkers). The levels stay apart; chasing hard means more runs and more wickets. Every catch
// is yours when you bowl (fieldController.js planCatch), taken here at the level's catchSkill as the
// in-game harness takes them. The off-spinner (at the auto run-up's 84 km/h) is milked for singles in
// a chase, not blocked: 7-9 an over, under half the balls dots.
// REVIEW13: yorkers every ball are no longer a cheat (he sees them coming: digs them out, stands out
// of his crease or backs away to hit them, and not every one lands -- bowlingInput.js yorkerMiss),
// while one he does not expect is still the best ball you have; and hard takes a wicket every
// 18-25 balls even for a player who holds only 30% of his chances.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bowlAt } from './aiBalance.js';
import { batProfile } from '../src/game/squad.js';

const outs = (c) => c.bowled + c.lbw + c.caught + c.stumped;
const runs = (c) => c.r1 + 2 * c.r2 + 3 * c.r3 + 4 * c.r4 + 6 * c.r6;
const mix = (difficulty, n, seed, aggression = 0.5, kind = 'fast') => {
  const c = bowlAt({ aim: 'mix', kind, difficulty, n, seed, aggression, auto: true });
  const w = outs(c);
  return { c, w, bpw: n / Math.max(1, w), rpo: 6 * runs(c) / n, bpb: n / Math.max(1, c.r4 + c.r6), dots: (c.r0 + c.beaten + c.left) / n };
};
const f1 = (x) => x.toFixed(1);

test('medium, a sensible mix: a wicket every 11-18 balls, 5.5-8 an over, a boundary every 4.5-8.5, dots 38-52%; caught the commonest dismissal, LBW 15-25%', () => {
  const N = 3000, m = mix('medium', N, 21), { c, w } = m;
  const say = `rpo ${f1(m.rpo)}, a wicket every ${f1(m.bpw)}, a boundary every ${f1(m.bpb)}, dots ${(100 * m.dots).toFixed(0)}%, out b/lbw/c/st ${c.bowled}/${c.lbw}/${c.caught}/${c.stumped}`;
  assert.ok(m.bpw >= 11 && m.bpw <= 18, say);
  assert.ok(m.rpo >= 5.5 && m.rpo <= 8, say);
  assert.ok(m.bpb >= 4.5 && m.bpb <= 8.5, say);
  assert.ok(m.dots >= 0.38 && m.dots <= 0.52, say);
  assert.ok(c.lbw / w >= 0.15 && c.lbw / w <= 0.25, say);
  assert.ok(c.bowled / w >= 0.1 && c.bowled / w <= 0.35, say);
  assert.ok(c.caught > c.lbw && c.caught > c.bowled, say);
});

test('medium in a short-format chase (needing 8 an over: aggression 0.62, bowling.js aggressionNow): about 7-9 an over, a wicket every 10-16 balls, LBW still 15-25%', () => {
  // (three seeds, 9000 balls: on one 3000-ball seed the rate runs anywhere from 10.1 to 12.2 -- REVIEW17: the
  // bound held on seed 41 alone while others read 9.4-10.4; each seed is held to 9.5 at the least)
  const N = 3000, ms = [41, 42, 43].map((seed) => mix('medium', N, seed, 0.62)), m = ms[0], { c } = m;
  for (const x of ms.slice(1)) for (const k of ['bowled', 'lbw', 'caught', 'stumped', 'r0', 'r1', 'r2', 'r3', 'r4', 'r6', 'beaten', 'left']) c[k] += x.c[k];
  const n3 = 3 * N, w = outs(c), bpw = n3 / w, rpo = 6 * runs(c) / n3;
  const say = `rpo ${f1(rpo)}, a wicket every ${f1(bpw)} (by seed ${ms.map((x) => f1(x.bpw)).join(' ')}), out b/lbw/c/st ${c.bowled}/${c.lbw}/${c.caught}/${c.stumped}`;
  assert.ok(rpo >= 6.8 && rpo <= 9, say);
  assert.ok(bpw >= 10 && bpw <= 16, say);
  for (const x of ms) assert.ok(x.bpw >= 9.5, say);
  assert.ok(c.lbw / w >= 0.15 && c.lbw / w <= 0.25, say);
  assert.ok(c.caught > c.lbw && c.caught > c.bowled, say);
});

test('the off-spinner in the same chase: 7-9 an over, dots under half the balls (he works it round for one), a wicket every 10-17 balls, LBW a regular way out', () => {
  const N = 3000, m = mix('medium', N, 41, 0.62, 'spin'), { c, w } = m;
  const say = `rpo ${f1(m.rpo)}, a wicket every ${f1(m.bpw)}, dots ${(100 * m.dots).toFixed(0)}%, out b/lbw/c/st ${c.bowled}/${c.lbw}/${c.caught}/${c.stumped}`;
  assert.ok(m.rpo >= 6.8 && m.rpo <= 9, say);
  assert.ok(m.dots < 0.5, say);
  assert.ok(m.bpw >= 10 && m.bpw <= 17, say);
  assert.ok(c.lbw / w >= 0.12 && c.lbw / w <= 0.28, say);
});

// (REVIEW12: a player new to catching in VR holds far fewer than the level's catchSkill; the wicket
// rate off good-length spin must not hang on his hands -- some of it is bowled, LBW and stumped)
test('the off-spinner at a good length, medium: a wicket every 15-24 balls if you hold 72% or 50% of your chances, under 30 if you hold 30%; stumpings come when he charges and is beaten in the flight', () => {
  // (two seeds, 8000 balls: on one the share that is bowled, LBW and stumped runs anywhere from 0.39 to 0.48)
  const N = 8000, at = (hold) => {
    const c = {};
    for (const seed of [61, 62]) { const x = bowlAt({ aim: 'goodOff', kind: 'spin', difficulty: 'medium', n: N / 2, seed, aggression: 0.5, auto: true, hold }); for (const k in x) if (typeof x[k] === 'number') c[k] = (c[k] || 0) + x[k]; }
    return { c, bpw: N / Math.max(1, outs(c)), rpo: 6 * runs(c) / N };
  };
  const a = at(0.72), b = at(0.5), d = at(0.3);
  const say = [a, b, d].map((m, i) => `hold ${[72, 50, 30][i]}%: every ${f1(m.bpw)} (${f1(m.rpo)} an over), b/lbw/c/st ${m.c.bowled}/${m.c.lbw}/${m.c.caught}/${m.c.stumped}`).join('; ');
  assert.ok(a.bpw >= 15 && a.bpw <= 24 && b.bpw >= 15 && b.bpw <= 24, say);
  assert.ok(d.bpw < 30, say);
  // (stumped a regular way out off him, not the main one)
  const w = outs(b.c);
  assert.ok(b.c.stumped / w >= 0.08 && b.c.stumped / w <= 0.3, say);
  // (0.54 of them until DECISIONS IF10: knowing better where the gaps are he goes at the ball straighter, and misses it less)
  assert.ok(b.c.bowled + b.c.lbw + b.c.stumped >= 0.36 * w, say);
});

test('LBW 15-25% of his dismissals at every level (the fast bowler, chasing)', () => {
  const N = 3000;
  // (two seeds, 6000 balls a level: on one 3000-ball seed the share at medium runs anywhere from 14% to 23%)
  const got = ['easy', 'medium', 'hard'].map((d) => {
    const a = mix(d, N, 43, 0.62), b = mix(d, N, 44, 0.62), lbw = a.c.lbw + b.c.lbw, w = a.w + b.w;
    return { d, share: lbw / w, say: `${d} ${lbw}/${w}` };
  });
  const say = got.map((g) => g.say).join(', ');
  for (const g of got) assert.ok(g.share >= 0.15 && g.share <= 0.25, say);
});

test('full and straight, or a yorker on the stumps: a plumb LBW shout every 10-22 balls at medium, out LBW or bowled more than caught, close ones too; more at easy, fewer at hard', () => {
  const N = 400;
  const at = (difficulty) => {
    const t = { n: 0, appeals: 0, plumb: 0, lbw: 0, bowled: 0, caught: 0 };
    for (const aim of ['fullMiddle', 'yorker']) {
      // (each one a surprise: bowled every ball he would see the yorker coming -- the test below)
      const c = bowlAt({ aim, kind: 'fast', difficulty, n: N, seed: 27, aggression: 0.5, auto: true, expect: 0 });
      t.n += N; t.appeals += c.appeals; t.plumb += c.plumb; t.lbw += c.lbw; t.bowled += c.bowled; t.caught += c.caught;
    }
    return t;
  };
  const e = at('easy'), m = at('medium'), h = at('hard');
  const say = (t) => `a plumb shout every ${f1(t.n / Math.max(1, t.plumb))} balls (${t.appeals} appeals), out lbw/b/c ${t.lbw}/${t.bowled}/${t.caught}`;
  assert.ok(m.n / m.plumb >= 10 && m.n / m.plumb <= 22, say(m));
  assert.ok(m.appeals > m.plumb, `some close ones and not-outs as well: ${say(m)}`);
  assert.ok(m.lbw + m.bowled > m.caught && m.lbw >= m.bowled, say(m));
  assert.ok(e.plumb > 1.5 * m.plumb && m.plumb > 1.3 * h.plumb, `easy: ${say(e)}; medium: ${say(m)}; hard: ${say(h)}`);
});

// (the levels compared as you play them -- your arm, and the same hands: you hold half your chances at every
// level, your catching is yours, not the level's; at the level's own catchSkill, 0.88 at hard, hard's edges are
// mostly held; two seeds, 6000 balls a level)
test('the levels stay apart (your arm, holding half your chances: easy out every 5-10 balls, hard 15 or more, each level 1.1x or more the one below; each scores faster than the one below) and chasing hard brings more runs and more wickets', () => {
  const N = 3000, at = (d) => {
    let w = 0, r = 0;
    for (const seed of [33, 34]) { const c = bowlAt({ aim: 'mix', kind: 'fast', difficulty: d, n: N, seed, aggression: 0.5, auto: false, hold: 0.5 }); w += outs(c); r += runs(c); }
    return { bpw: 2 * N / Math.max(1, w), rpo: 6 * r / (2 * N) };
  };
  const e = at('easy'), m = at('medium'), h = at('hard');
  const say = `balls a wicket / an over: easy ${f1(e.bpw)} / ${f1(e.rpo)}, medium ${f1(m.bpw)} / ${f1(m.rpo)}, hard ${f1(h.bpw)} / ${f1(h.rpo)}`;
  assert.ok(e.bpw >= 5 && e.bpw <= 10 && h.bpw >= 15, say);
  assert.ok(e.bpw * 1.25 < m.bpw && m.bpw * 1.1 < h.bpw, say);
  assert.ok(e.rpo < m.rpo && m.rpo < h.rpo, say);
  // (at the level's own catchSkill -- the in-game harness's hands -- hard is still no easier than medium)
  // (three seeds, 9000 balls a level: on one 3000-ball seed medium runs anywhere from 12.6 to 15.9, hard from 12.2 to 15.4)
  const pool = (d) => { let w = 0; for (const seed of [33, 34, 35]) w += mix(d, N, seed).w; return 3 * N / w; }, hc = pool('hard'), mc = pool('medium');
  assert.ok(hc >= 13 && hc >= 0.9 * mc, `at catchSkill: hard every ${f1(hc)}, medium every ${f1(mc)}`);
  // (aggressionNow in a chase: 0.85 needing well over a run a ball, 0.3 with time in hand)
  const hot = mix('medium', N, 33, 0.85), calm = mix('medium', N, 33, 0.3);
  assert.ok(hot.rpo > calm.rpo + 1.5 && hot.bpw < calm.bpw * 0.8, `chasing: ${f1(hot.rpo)} an over, out every ${f1(hot.bpw)}; in no hurry: ${f1(calm.rpo)}, every ${f1(calm.bpw)}`);
});

test('skiers and outfield catches when you bowl (catching.js chooseCatch): at medium in a chase one every 3-8 overs, more at easy, fewer at hard; more when he has to go for it and from the tail; the edges to the keeper and slip still come', () => {
  const N = 3000, per = (c) => 6 * c.skyChances / N;
  const e = mix('easy', N, 51, 0.62).c, m = mix('medium', N, 51, 0.62).c, h = mix('hard', N, 51, 0.62).c;
  const say = `skiers an over: easy ${per(e).toFixed(2)}, medium ${per(m).toFixed(2)}, hard ${per(h).toFixed(2)}; edges and the like an over at medium ${(6 * m.closeChances / N).toFixed(2)}`;
  assert.ok(per(m) >= 1 / 8 && per(m) <= 1 / 3, say);
  assert.ok(per(e) > per(m) && per(m) > per(h) && per(h) > 0.04, say);
  assert.ok(6 * m.closeChances / N >= 0.15, say);
  // (yours to take: held at about the level's catchSkill, 0.72)
  assert.ok(m.skyCaught / m.skyChances > 0.6 && m.skyCaught / m.skyChances < 0.85, say);
  const hot = mix('medium', N, 51, 0.85).c, calm = mix('medium', N, 51, 0.3).c;
  assert.ok(per(hot) > 1.5 * per(calm), `needing well over a run a ball ${per(hot).toFixed(2)}, time in hand ${per(calm).toFixed(2)}`);
  // (two seeds: on one the share runs anywhere from 1.1x to 1.4x)
  const two = (pos) => [51, 52].reduce((a, seed) => a + bowlAt({ aim: 'mix', kind: 'fast', difficulty: 'medium', n: N, seed, aggression: 0.62, auto: true, profile: batProfile(pos) }).skyChances, 0);
  const tail = two(9), top = two(2);
  assert.ok(tail > 1.2 * top, `a tail-ender ${(3 * tail / N).toFixed(2)} an over, the number three ${(3 * top / N).toFixed(2)}`);
});

// (as REVIEW13 bowled them: your arm -- a pace across the bowler's range, a few degrees off the aim, any of his deliveries)
const arm = (aim, difficulty, n, seed, hold, extra = {}) => {
  const c = bowlAt({ aim, kind: 'fast', difficulty, n, seed, aggression: 0.5, auto: false, hold, ...extra });
  return { c, bpw: n / Math.max(1, outs(c)), rpo: 6 * runs(c) / n, dots: (c.r0 + c.beaten + c.left) / n };
};
// (the same over several seeds, in one)
const arms = (aim, difficulty, n, seeds, hold, extra = {}) => {
  const c = { pre: {} };
  for (const seed of seeds) { const x = arm(aim, difficulty, n, seed, hold, extra).c; for (const k in x) if (typeof x[k] === 'number') c[k] = (c[k] || 0) + x[k]; for (const k in x.pre) c.pre[k] = (c.pre[k] || 0) + x.pre[k]; }
  const all = n * seeds.length;
  return { c, bpw: all / Math.max(1, outs(c)), rpo: 6 * runs(c) / all, dots: (c.r0 + c.beaten + c.left) / all };
};

test('yorkers every ball at medium (REVIEW13): at least 4 an over and a wicket no more often than a sensible mix -- he sets up for them, and some come out full tosses and half-volleys', () => {
  // (two seeds: on one the two rates lie anywhere from 0.88 to 1.1 of each other)
  const S = [71, 72], N = 3000 * S.length, y = arms('yorker', 'medium', 3000, S, 0.3), m = arms('mix', 'medium', 3000, S, 0.3);
  const say = `yorkers: ${f1(y.rpo)} an over, a wicket every ${f1(y.bpw)}, dots ${(100 * y.dots).toFixed(0)}%, b/lbw/c ${y.c.bowled}/${y.c.lbw}/${y.c.caught}, set up out/away ${y.c.pre.out}/${y.c.pre.away}; the mix: ${f1(m.rpo)} an over, every ${f1(m.bpw)}`;
  assert.ok(y.rpo >= 4 && y.rpo <= 8, say);
  assert.ok(y.bpw >= 0.9 * m.bpw, say);
  assert.ok(y.dots < 0.75, say);
  // (he stands out of his crease or backs away to most of them once he has seen a few, both ways)
  assert.ok(y.c.pre.out > 0.15 * N && y.c.pre.away > 0.15 * N, say);
  // (a sensible mix gives him no reason to: hardly ever)
  assert.ok(m.c.pre.out + m.c.pre.away < 0.05 * N, say);
});

// (under 3.5 an over until DECISIONS IF6: one dug out that died on the pitch was nobody's ball, and no run; now somebody has to come in for it, and
// there is a single in it -- 3.8 to 3.9 an over, six seeds, against 7 for the mix)
test('the yorker he does not expect is still your best ball (under 4.2 an over, a wicket every 9-16 balls, more often than the mix); the same yorker he knows is coming goes for 5 or more', () => {
  const S = [73, 74], s = arms('yorker', 'medium', 3000, S, 0.3, { expect: 0 }), k = arms('yorker', 'medium', 3000, S, 0.3, { expect: 1 }), m = arms('mix', 'medium', 3000, S, 0.3);
  const say = `a surprise: ${f1(s.rpo)} an over, a wicket every ${f1(s.bpw)} (b/lbw/c ${s.c.bowled}/${s.c.lbw}/${s.c.caught}); expected: ${f1(k.rpo)}, every ${f1(k.bpw)}; the mix every ${f1(m.bpw)}`;
  assert.ok(s.rpo < 4.2 && s.rpo < 0.65 * m.rpo && s.bpw >= 9 && s.bpw <= 16 && s.bpw < m.bpw, say);
  assert.ok(k.rpo >= 5 && k.bpw > s.bpw * 1.1, say);
});

test('hard, a sensible mix (REVIEW13): a wicket every 18-25 balls and 8-9.5 an over even if you hold only 30% of your chances; easier to get out the more you hold; medium and easy still give wickets more often', () => {
  // (4000 balls: on 3000 one seed's rate runs anywhere from 19 to 25)
  const N = 4000, h3 = arm('mix', 'hard', N, 75, 0.3), h7 = arm('mix', 'hard', N, 75, 0.72), m3 = arm('mix', 'medium', N, 75, 0.3), e3 = arm('mix', 'easy', N, 75, 0.3);
  const say = `hard at 30%: every ${f1(h3.bpw)}, ${f1(h3.rpo)} an over (b/lbw/c ${h3.c.bowled}/${h3.c.lbw}/${h3.c.caught}); at 72%: every ${f1(h7.bpw)}; medium at 30% every ${f1(m3.bpw)}, ${f1(m3.rpo)}; easy every ${f1(e3.bpw)}, ${f1(e3.rpo)}`;
  assert.ok(h3.bpw >= 18 && h3.bpw <= 25 && h3.rpo >= 8 && h3.rpo <= 9.5, say);
  assert.ok(h7.bpw < h3.bpw, say);
  assert.ok(m3.bpw < h3.bpw && e3.bpw < m3.bpw && e3.rpo < m3.rpo && m3.rpo < h3.rpo, say);
});

// (REVIEW14: the off-spinner's yorker every ball still held him to 0.7 an over, 87% dots)
test('off-spin yorkers every ball at medium (REVIEW14): 5 or more an over and under 60% dots -- he comes down the pitch to drive them or shuffles across to work them to leg -- and no more wickets than a sensible spin mix; the spinner\'s yorker he does not expect stays tight', () => {
  const N = 3000, sp = { kind: 'spin' };
  const y = arm('yorker', 'medium', N, 81, 0.3, sp), m = arm('mix', 'medium', N, 81, 0.3, sp), s = arm('yorker', 'medium', N, 81, 0.3, { ...sp, expect: 0 });
  const say = `spin yorkers: ${f1(y.rpo)} an over, dots ${(100 * y.dots).toFixed(0)}%, a wicket every ${f1(y.bpw)} (b/lbw/c/st ${y.c.bowled}/${y.c.lbw}/${y.c.caught}/${y.c.stumped}), down the pitch / across ${y.c.pre.charge}/${y.c.pre.across}; the spin mix ${f1(m.rpo)}, every ${f1(m.bpw)}, set up ${m.c.pre.charge + m.c.pre.across}; a surprise: ${f1(s.rpo)}, dots ${(100 * s.dots).toFixed(0)}%`;
  assert.ok(y.rpo >= 5 && y.rpo <= 8.5 && y.dots < 0.6, say);
  assert.ok(y.bpw >= 0.85 * m.bpw, say);
  assert.ok(y.c.pre.charge > 0.15 * N && y.c.pre.across > 0.1 * N && y.c.pre.out + y.c.pre.away === 0, say);
  assert.ok(m.c.pre.charge + m.c.pre.across < 0.05 * N, say);
  assert.ok(s.rpo < 2.5 && s.dots > 0.6 && s.bpw > y.bpw, say);
});

// (round 19: at easy the batter set up for the full one half as often as at medium -- premed 0.3 -- and the
// off-spinner's yorker every ball held him to 3.5 an over, 69% dots, against 5.4 for a sensible spin mix: the
// same cheat REVIEW14 closed at medium, one level down. Y5: premed 0.55 at easy too)
test('easy, yorkers every ball (Y5): the off-spinner\'s go for 4.5 or more an over with under 65% dots and no more wickets than his sensible mix; the fast bowler\'s 4.5 or more', () => {
  const N = 3000, sp = { kind: 'spin' };
  const y = arm('yorker', 'easy', N, 81, 0.3, sp), m = arm('mix', 'easy', N, 81, 0.3, sp), f = arm('yorker', 'easy', N, 81, 0.3);
  const say = `easy spin yorkers: ${f1(y.rpo)} an over, dots ${(100 * y.dots).toFixed(0)}%, a wicket every ${f1(y.bpw)}, down the pitch / across ${y.c.pre.charge}/${y.c.pre.across}; the spin mix ${f1(m.rpo)}, every ${f1(m.bpw)}; fast yorkers ${f1(f.rpo)}, every ${f1(f.bpw)}`;
  assert.ok(y.rpo >= 4.5 && y.dots < 0.65, say);
  assert.ok(y.bpw >= 0.9 * m.bpw, say);
  assert.ok(y.c.pre.charge + y.c.pre.across > 0.3 * N, say);
  assert.ok(f.rpo >= 4.5, say);
});

// (round 20, the owner: more slow-motion catches, "especially outfield catches and long skiers". When you
// bowl a seamer square leg stands at deep midwicket, where the lofted pull comes down; going for it the batter
// hits a good-length ball over the top (skill.slog) and sometimes gets under it; a low one is yours too
// (catching.js lowTake). Before: ~0.34 chances an over in a medium chase, a third of them skiers.)
test('your catch chances when you bowl (DECISIONS CM5): about one an over in two at medium in a chase, more than a third of them skiers and outfield catches; fewer at hard; the spinner\'s still come', () => {
  const N = 3000, two = (kind, d) => [41, 42].map((seed) => bowlAt({ aim: 'mix', kind, difficulty: d, n: N, seed, aggression: 0.62, auto: true }));
  const per = (cs, k) => 6 * cs.reduce((a, c) => a + (k ? c[k] : c.skyChances + c.closeChances), 0) / (cs.length * N);
  const m = two('fast', 'medium'), h = two('fast', 'hard'), s = two('spin', 'medium');
  const say = `medium: ${per(m).toFixed(2)} an over (skiers ${per(m, 'skyChances').toFixed(2)}); hard ${per(h).toFixed(2)}; the spinner ${per(s).toFixed(2)}`;
  // (0.45 over five seeds, 0.43 to 0.47 on one)
  assert.ok(per(m) >= 0.41, say);
  assert.ok(per(m, 'skyChances') >= 0.35 * per(m), say);
  assert.ok(per(h) < per(m), say);
  assert.ok(per(s) >= 0.35, say);
  // (REVIEW17: and not at the cost of the levels -- your arm, the level's own hands, no hurry: medium still out
  // no more often than every 11.5 balls, his chances still 0.4 an over; four seeds: over twelve it is 0.43-0.44, one seed's anywhere from 0.38 to 0.49)
  const arm2 = [7, 11, 2, 5].map((seed) => bowlAt({ aim: 'mix', kind: 'fast', difficulty: 'medium', n: N, seed, aggression: 0.5, auto: false }));
  const bpw = arm2.length * N / arm2.reduce((a, c) => a + outs(c), 0);
  assert.ok(bpw >= 11.5 && per(arm2) >= 0.4, `your arm at medium: a wicket every ${f1(bpw)}, ${per(arm2).toFixed(2)} chances an over`);
});
