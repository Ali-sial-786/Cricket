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
  const N = 3000, m = mix('medium', N, 41, 0.62), { c, w } = m;
  const say = `rpo ${f1(m.rpo)}, a wicket every ${f1(m.bpw)}, a boundary every ${f1(m.bpb)}, dots ${(100 * m.dots).toFixed(0)}%, out b/lbw/c/st ${c.bowled}/${c.lbw}/${c.caught}/${c.stumped}`;
  assert.ok(m.rpo >= 6.8 && m.rpo <= 9, say);
  assert.ok(m.bpw >= 10 && m.bpw <= 16, say);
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
  const N = 4000, at = (hold) => {
    const c = bowlAt({ aim: 'goodOff', kind: 'spin', difficulty: 'medium', n: N, seed: 61, aggression: 0.5, auto: true, hold });
    return { c, bpw: N / Math.max(1, outs(c)), rpo: 6 * runs(c) / N };
  };
  const a = at(0.72), b = at(0.5), d = at(0.3);
  const say = [a, b, d].map((m, i) => `hold ${[72, 50, 30][i]}%: every ${f1(m.bpw)} (${f1(m.rpo)} an over), b/lbw/c/st ${m.c.bowled}/${m.c.lbw}/${m.c.caught}/${m.c.stumped}`).join('; ');
  assert.ok(a.bpw >= 15 && a.bpw <= 24 && b.bpw >= 15 && b.bpw <= 24, say);
  assert.ok(d.bpw < 30, say);
  // (stumped a regular way out off him, not the main one)
  const w = outs(b.c);
  assert.ok(b.c.stumped / w >= 0.08 && b.c.stumped / w <= 0.3, say);
  assert.ok(b.c.bowled + b.c.lbw + b.c.stumped >= 0.4 * w, say);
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
      const c = bowlAt({ aim, kind: 'fast', difficulty, n: N, seed: 27, aggression: 0.5, auto: true });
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

test('the levels stay apart (easy out every 5-10 balls, hard 15 or more; each scores faster than the one below) and chasing hard brings more runs and more wickets', () => {
  const N = 3000, e = mix('easy', N, 33), m = mix('medium', N, 33), h = mix('hard', N, 33);
  const say = `balls a wicket / an over: easy ${f1(e.bpw)} / ${f1(e.rpo)}, medium ${f1(m.bpw)} / ${f1(m.rpo)}, hard ${f1(h.bpw)} / ${f1(h.rpo)}`;
  assert.ok(e.bpw >= 5 && e.bpw <= 10 && h.bpw >= 15, say);
  assert.ok(e.bpw * 1.25 < m.bpw && m.bpw * 1.25 < h.bpw, say);
  assert.ok(e.rpo < m.rpo && m.rpo < h.rpo, say);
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
  const tail = bowlAt({ aim: 'mix', kind: 'fast', difficulty: 'medium', n: N, seed: 51, aggression: 0.62, auto: true, profile: batProfile(9) });
  const top = bowlAt({ aim: 'mix', kind: 'fast', difficulty: 'medium', n: N, seed: 51, aggression: 0.62, auto: true, profile: batProfile(2) });
  assert.ok(per(tail) > 1.2 * per(top), `a tail-ender ${per(tail).toFixed(2)} an over, the number three ${per(top).toFixed(2)}`);
});
