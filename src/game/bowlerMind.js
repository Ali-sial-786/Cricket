// Bowlers who watch you bat (pure JS; the computer's attack, aiBowler.js, thinks with this at medium and hard).
//
//   what they see   every ball you have faced is a line in the innings' log (scoring.js): what kind of ball it was (noteKind,
//                   here), and what you did with it: missed it, mishit it, middled it, hit it for four (matchCharts.js
//                   noteShot). readBatter() makes of the last two dozen how much trouble each kind gives you: + you miss and
//                   mishit it, - you score off it. Nothing else is kept, so a game carried on later has lost nothing.
//   the next ball   is picked from his own repertoire as ever, the likelier the more trouble its kind gives you (weigh), and a
//                   little nearer the line you do not like.
//   a set-up        now and then he bowls to a plan (PLANS): one or two balls that get you used to something, then one that is
//                   something else, the sooner the more trouble that last one gives you. It is begun only if it can be ended in
//                   the over, and given up when you hit him or he misses his mark.
//   told            beaten by the last ball of one, the board says what the plan was (toldOf); at a new over the card says what
//                   they have seen of you (brief): both are true, it is what the choice was made from.
import { clamp } from '../physics/math.js';

// heed: how much what they have seen weighs; plans: the chance, ball by ball, that he starts on a set-up; easy: they just bowl.
export const MIND = {
  easy: null,
  medium: { heed: 1.4, plans: 0.16 },
  hard: { heed: 2.4, plans: 0.3 },
};
const LAST = 24, FADE = 0.94;          // balls they go by, the older the less (x a ball)
const DOUBT = 2.5;                     // balls' worth of not being sure yet
const MOST = 0.8;                      // however sure they are: e to the power of heed x this, no more
const LINE = 0.08;                     // m: how far he shifts his line to the one that troubles you

// ---------------------------------------------------------------- kinds of ball
// A delivery (aiBowler.js D): which way it goes at you off the pitch or in the air (- in, 0 straight on, + away), and its length.
export function wayOf(d) {
  const m = (d.swing || 0) + (d.seam || 0) + (d.spinType === 'leg' ? 1 : d.spinType === 'off' ? -1 : 0) * (d.spinAmount || 0);
  return Math.abs(m) >= 0.45 ? Math.sign(m) : d.way || 0;
}
export const LEN = { yorker: 0, full: 1, good: 2, back: 3, short: 4 };
export const lenOf = (m) => (m < 2 ? LEN.yorker : m < 4.5 ? LEN.full : m < 7.6 ? LEN.good : m < 10 ? LEN.back : LEN.short);
const slowOf = (d) => (d.pace || 1) < 0.86;
const LINES = { off: 0, on: 1, leg: 2 };
const lineOf = (x) => (x > 0.2 ? LINES.off : x < -0.2 ? LINES.leg : LINES.on);

// What kind of ball it was, on its line in the log: name; way; slow; x: where it came past you (m from the middle stump, + the off
// side); plan: the last ball of a set-up (its number in PLANS + 1), after how many. s: its settings (AIBowler.next).
export function noteKind(ball, s, x = null) {
  if (!ball || !s || !s.name) return;
  ball.name = s.name;
  if (s.way) ball.way = s.way;
  if (s.slow) ball.slow = 1;
  if (x != null) ball.x = Math.round(x * 100) / 100;
  if (s.sting) { ball.plan = s.sting.id + 1; ball.led = s.sting.led; }
}

// How much trouble a ball was to you: 1 it got you out .. -1 you hit it for six; null: it says nothing (left alone, a wide, run out).
export function troubleOf(o) {
  if (o.wide || o.wicket === 'run out') return null;
  if (o.wicket) return 1;
  const edge = o.spot === 'edge';
  if (o.boundary && !o.byes) return edge ? 0.2 : o.boundary === 6 ? -1 : -0.8;
  if (!o.spot) return o.when ? 0.7 : null;                    // (missed, or nothing played at it)
  if (edge) return 0.5;
  const runs = o.byes ? 0 : o.runs || 0;
  return (o.spot === 'middle' ? 0 : 0.25) - 0.12 * Math.min(3, runs);
}

const cell = () => ({ s: 0, w: 0 });
const at = (c) => c.s / (c.w + DOUBT);
// What the log says of you: sums over its last balls of the trouble each kind was, by length, way, pace and line.
export function readBatter(log, last = LAST, fade = FADE) {
  const R = { len: [cell(), cell(), cell(), cell(), cell()], way: [cell(), cell(), cell()], pace: [cell(), cell()], line: [cell(), cell(), cell()] };
  let w = 1, n = 0;
  for (let i = log.length - 1; i >= 0 && n < last; i--) {
    const o = log[i], t = troubleOf(o);
    if (t == null || !o.name) continue;
    const add = (c) => { c.s += t * w; c.w += w; };
    if (o.at) add(R.len[o.at[1] < 0 ? LEN.yorker : lenOf(o.at[1])]);
    add(R.way[1 + (o.way || 0)]); add(R.pace[o.slow ? 1 : 0]);
    if (o.x != null) add(R.line[lineOf(o.x)]);
    w *= fade; n++;
  }
  R.n = n;
  return R;
}
const kind = (R, d) => clamp(at(R.len[lenOf(d.length)]) + at(R.way[1 + wayOf(d)]) + (slowOf(d) ? at(R.pace[1]) : 0), -MOST, MOST);

// ---------------------------------------------------------------- set-ups
// Each step: which of his deliveries will do. The balls that lead up to it (`lead`, twice if there is room in the over), then the
// one it was all for (`last`). said: what it was, short enough for a line of the board: [the balls before it, the last].
const inOver = (d) => { const l = lenOf(d.length); return l === LEN.full || l === LEN.good; };
export const PLANS = [
  { id: 'away-in', lead: (d) => wayOf(d) > 0, last: (d) => wayOf(d) < 0, said: ['away', 'in'] },
  { id: 'in-away', lead: (d) => wayOf(d) < 0 && lenOf(d.length) !== LEN.yorker, last: (d) => wayOf(d) > 0, said: ['in', 'away'] },
  { id: 'turn-straight', spin: true, lead: (d) => wayOf(d) !== 0 && !((d.pace || 1) > 1), last: (d) => wayOf(d) === 0, said: ['turn', 'straight'] },
  { id: 'back-yorker', pace: true, lead: (d) => lenOf(d.length) >= LEN.back, last: (d) => lenOf(d.length) === LEN.yorker, said: ['short', 'a yorker'] },
  { id: 'back-full', pace: true, lead: (d) => lenOf(d.length) >= LEN.back, last: (d) => lenOf(d.length) === LEN.full && d.line > 0.18, said: ['short', 'full'] },
  { id: 'up-bouncer', pace: true, lead: (d) => inOver(d) && !slowOf(d), last: (d) => lenOf(d.length) === LEN.short, said: ['full', 'a bouncer'] },
  { id: 'quick-slow', pace: true, lead: (d) => !slowOf(d) && (inOver(d) || lenOf(d.length) === LEN.back), last: slowOf, said: ['quick', 'slow'] },
  { id: 'flight-quick', spin: true, lead: (d) => (d.pace || 1) <= 0.92, last: (d) => (d.pace || 1) >= 1.1, said: ['slow', 'quick'] },
];
// Those this bowler can bowl (b: { deliveries, spinner }): their numbers in PLANS.
export function plansOf(b) {
  const out = [];
  PLANS.forEach((p, i) => { if ((p.spin && !b.spinner) || (p.pace && b.spinner)) return; if (b.deliveries.some(p.lead) && b.deliveries.some(p.last)) out.push(i); });
  return out;
}
// Beaten by the last ball of a set-up: what it was, "away, away, then in" ('' otherwise). o: the ball's line in the log.
export function toldOf(o) {
  const p = o && o.plan ? PLANS[o.plan - 1] : null, t = p ? troubleOf(o) : null;
  return t != null && t >= 0.5 ? `${o.led > 1 ? `${p.said[0]}, ` : ''}${p.said[0]}, then ${p.said[1]}` : '';
}

// What they have noticed: the kind that gives you the most trouble, if it is enough of it, by name; '' if there is none.
export function weakness(R) {
  const kinds = [[R.len[LEN.yorker], 'the yorker'], [R.len[LEN.full], 'the full ball'], [R.len[LEN.good], 'the good length'], [join(R.len[LEN.back], R.len[LEN.short]), 'the short ball'],
    [R.way[0], 'the ball coming in'], [R.way[2], 'the ball going away'], [R.pace[1], 'the slower ball']];
  let best = '', most = 0.24;
  for (const [c, name] of kinds) if (c.w >= 1.7 && at(c) > most) { most = at(c); best = name; }
  return best;
}
export const brief = (R) => { const w = weakness(R); return w ? `They think ${w} troubles you` : ''; };
// A whole innings of yours looked back on (the charts): what troubled you most, how often you were set up and how often that worked.
export function lookBack(log) {
  const ends = log.filter((o) => o.plan), won = ends.filter((o) => toldOf(o)).length;
  return { weak: weakness(readBatter(log, Infinity, 1)), plans: ends.length, won };
}
const join = (a, b) => ({ s: a.s + b.s, w: a.w + b.w });

export class BowlerMind {
  constructor(level = 'medium') { this.M = MIND[level] || MIND.medium; this.plan = null; this.R = null; this.seen = -1; this.told = ''; }

  // What there is to know before this ball. log: the innings'.
  look(log) { if (this.seen !== log.length || !this.R) { this.R = readBatter(log); this.seen = log.length; } return this.R; }

  // His deliveries, each the likelier the more trouble its kind gives you.
  weigh(list, log) { const R = this.look(log); return list.map((d) => ({ ...d, weight: d.weight * Math.exp(this.M.heed * kind(R, d)) })); }

  // The line he shifts to (m, + the off side): off or on the stumps, whichever you like less.
  shift(log) { const L = this.look(log).line; return LINE * clamp(0.6 * this.M.heed * (at(L[LINES.off]) - at(L[LINES.on])), -1, 1); }

  // The next ball of a set-up: { d (the delivery), sting: null | { id, led } }, or null (none on, none begun).
  // who: the bowler; b: what he bowls to you ({ deliveries, spinner }); list: what he may bowl now, as weighed; left: balls left in
  // the over with this one.
  step({ who, b, list, log, left, rng }) {
    const last = log[log.length - 1], P = this.plan;
    if (P && (P.who !== who || (last && last.boundary && !last.byes) || (last && last.wicket))) this.plan = null;      // (a new bowler, a boundary, a new batter: it is off)
    if (!this.plan) {
      if (left < 2 || !(rng() < this.M.plans)) return null;
      const R = this.look(log), can = plansOf(b).filter((i) => list.some(PLANS[i].lead) && list.some(PLANS[i].last));
      if (!can.length) return null;
      const sting = (i) => { let w = 0, k = 0; for (const d of list) if (PLANS[i].last(d)) { w += d.weight; k += d.weight * kind(R, d); } return Math.exp(this.M.heed * k / (w || 1)); };
      const i = pick(can.map((id) => ({ id, weight: sting(id) })), rng).id;
      this.plan = { i, n: left > 2 ? 2 : 1, led: 0, way: 0, who };
    }
    const Q = this.plan, p = PLANS[Q.i];
    let end = Q.led >= Q.n || left < 2, can = list.filter(end ? p.last : p.lead);
    if (!end && Q.led && Q.way) can = can.filter((d) => wayOf(d) === Q.way);      // (the same way as the one before)
    if (!can.length && !end && Q.led) { end = true; can = list.filter(p.last); }     // (no second one like it, the over's bouncer gone: now, then)
    if (!can.length) { this.plan = null; return null; }
    const d = pick(can, rng);
    if (end) { this.plan = null; return { d, sting: { id: Q.i, led: Q.led } }; }
    Q.led++; Q.way = wayOf(d);
    return { d, sting: null };
  }
  // He missed his mark (a loose ball): the set-up is off.
  off() { this.plan = null; }

  // At a new over: what they have seen of you, if that is not what you heard last time.
  word(log) { const w = brief(this.look(log)); if (!w || w === this.told) { this.told = ''; return ''; } this.told = w; return w; }
}
function pick(list, rng) {
  let x = rng() * list.reduce((a, d) => a + d.weight, 0);
  for (const d of list) if ((x -= d.weight) <= 0) return d;
  return list[list.length - 1];
}
