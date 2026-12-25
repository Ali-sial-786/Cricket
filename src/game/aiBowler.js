// AI bowling attack (pure JS). Seven bowler types, two of them left-armers, each
// with its own pace band and repertoire of named deliveries; one bowler per over,
// rotating. next() returns machine-style settings (+ name / bowler info) for the
// solver; releaseX() is where across the pitch the ball is let go. think(): from medium
// on they watch you bat and set you up (bowlerMind.js).
import { clamp } from '../physics/math.js';
import { CONFIG } from '../config.js';
import { TEAMS } from './teams.js';
import { lengthOn, lineOn, swingOn } from './pitches.js';
import { MIRROR } from './hands.js';
import { BowlerMind, MIND, wayOf } from './bowlerMind.js';

// length: metres from the batter's stumps; line: x at the stumps (+ = off side).
const D = (name, weight, o) => ({ name, weight, ...o });
export const BOWLER_TYPES = {
  fast: {
    label: 'Fast', pace: [138, 152], runup: 'long',
    deliveries: [
      D('good length', 6, { length: 6.6, line: 0.14 }),
      D('back of a length', 3, { length: 8.6, line: 0.12 }),
      D('bouncer', 2, { length: 11.3, line: 0.0, pace: 1.0 }),      // shoulder to head high at 140 km/h, not over it
      D('yorker', 2, { length: 0.9, line: 0.02 }),
      D('full outside off', 2, { length: 3.6, line: 0.3 }),
      D('slower ball', 1, { length: 6.0, line: 0.1, pace: 0.8 }),
    ],
  },
  swing: {
    label: 'Swing', pace: [130, 141], runup: 'long',
    deliveries: [
      D('outswinger', 5, { length: 5.6, line: 0.16, swing: 0.8 }),
      D('inswinger', 4, { length: 5.2, line: 0.1, swing: -0.8 }),
      D('full outswinger', 2, { length: 3.4, line: 0.22, swing: 0.9 }),
      D('inswinging yorker', 2, { length: 1.0, line: 0.0, swing: -0.9 }),
      D('wobble seam', 2, { length: 6.6, line: 0.12, seam: 0.5 }),
      D('bouncer', 1, { length: 11.0, line: 0.0 }),
    ],
  },
  seam: {
    label: 'Medium-pace seam', pace: [114, 127], runup: 'medium',
    deliveries: [
      D('seamer, nipping away', 4, { length: 6.4, line: 0.14, seam: 0.8 }),
      D('seamer, nipping back', 4, { length: 6.4, line: 0.18, seam: -0.8 }),
      D('off-cutter', 2, { length: 6.0, line: 0.16, seam: -1.0, pace: 0.9 }),
      D('leg-cutter', 2, { length: 6.0, line: 0.06, seam: 1.0, pace: 0.9 }),
      D('slower ball', 2, { length: 5.5, line: 0.1, pace: 0.78 }),
      D('yorker', 1, { length: 1.0, line: 0.04 }),
    ],
  },
  offspin: {
    label: 'Off-spin', pace: [78, 92], runup: 'short', spinner: true,
    deliveries: [
      D('off-break', 6, { length: 4.8, line: 0.2, spinType: 'off', spinAmount: 0.8 }),
      D('flighted off-break', 2, { length: 3.6, line: 0.22, spinType: 'off', spinAmount: 0.9, pace: 0.9 }),
      D('arm ball', 2, { length: 5.2, line: 0.1, spinType: 'off', spinAmount: 0.1, pace: 1.06 }),
      D('doosra', 2, { length: 5.0, line: 0.08, spinType: 'leg', spinAmount: 0.6 }),
      D('quicker one', 1, { length: 6.0, line: 0.06, spinType: 'off', spinAmount: 0.4, pace: 1.12 }),
    ],
  },
  legspin: {
    label: 'Leg-spin', pace: [74, 89], runup: 'short', spinner: true,
    deliveries: [
      D('leg-break', 6, { length: 4.8, line: -0.02, spinType: 'leg', spinAmount: 0.85 }),
      D('googly', 3, { length: 4.8, line: 0.16, spinType: 'off', spinAmount: 0.7 }),
      D('top-spinner', 2, { length: 5.4, line: 0.06, spinType: 'leg', spinAmount: 0.15, pace: 1.04 }),
      D('flipper', 1, { length: 6.4, line: 0.04, spinType: 'none', pace: 1.14 }),
      D('tossed-up leg-break', 2, { length: 3.4, line: 0.0, spinType: 'leg', spinAmount: 1.0, pace: 0.9 }),
    ],
  },
  // The left-armers, from the other side of the stumps. The quick goes across a right-hander with the angle, over the
  // wicket, or swings it back in to him; the spinner comes round the wicket: in with the arm, and away off the pitch.
  leftfast: {
    label: 'Left-arm fast', pace: [134, 147], runup: 'long', arm: 'left',
    deliveries: [
      D('angled across', 5, { length: 6.4, line: 0.24, way: 1 }),
      D('inswinger', 4, { length: 5.2, line: 0.12, swing: -0.8 }),
      D('back of a length', 2, { length: 8.6, line: 0.18 }),
      D('inswinging yorker', 2, { length: 1.0, line: 0.02, swing: -0.9 }),
      D('bouncer', 2, { length: 11.2, line: 0.0 }),
      D('slower ball', 1, { length: 6.0, line: 0.16, pace: 0.8 }),
    ],
  },
  leftspin: {
    label: 'Left-arm spin', pace: [77, 91], runup: 'short', spinner: true, arm: 'left', from: 'around',
    deliveries: [
      D('turning away', 6, { length: 4.8, line: 0.02, spinType: 'leg', spinAmount: 0.7 }),
      D('arm ball', 3, { length: 5.2, line: 0.08, spinType: 'off', spinAmount: 0.1, pace: 1.06 }),
      D('flighted, turning away', 2, { length: 3.6, line: 0.04, spinType: 'leg', spinAmount: 0.8, pace: 0.9 }),
      D('quicker one', 2, { length: 6.0, line: 0.06, spinType: 'leg', spinAmount: 0.35, pace: 1.12 }),
    ],
  },
};

// You bat left-handed (the game in a mirror: hands.js). Each still bowls with the arm he is listed with, which in the
// right-hander's game underneath is the other one: so he bowls what a man of that arm bowls to a right-hander, under his own
// names for it. The right-arm quick slants it across you as a left-armer does to the others, the left-armer does not; the
// off-break turns away from you, the leg-break and the slow left-armer's in to you.
const renamed = (type, names, not = null) => BOWLER_TYPES[type].deliveries.filter((d) => d.name !== not).map((d) => ({ ...d, name: names[d.name] || d.name }));
const TO_LEFT_HANDER = {
  fast: { arm: 'left', deliveries: BOWLER_TYPES.leftfast.deliveries },
  swing: { arm: 'left' },
  seam: { arm: 'left', deliveries: renamed('seam', { 'off-cutter': 'leg-cutter', 'leg-cutter': 'off-cutter' }) },
  offspin: { arm: 'left', from: 'around', deliveries: renamed('leftspin', { 'turning away': 'off-break', 'flighted, turning away': 'flighted off-break' }) },
  legspin: {
    arm: 'left',
    deliveries: [
      D('leg-break', 6, { length: 4.8, line: 0.2, spinType: 'off', spinAmount: 0.85 }),
      D('googly', 3, { length: 4.8, line: 0.02, spinType: 'leg', spinAmount: 0.7 }),
      D('top-spinner', 2, { length: 5.4, line: 0.06, spinType: 'off', spinAmount: 0.15, pace: 1.04 }),
      D('flipper', 1, { length: 6.4, line: 0.04, spinType: 'none', pace: 1.14 }),
      D('tossed-up leg-break', 2, { length: 3.4, line: 0.22, spinType: 'off', spinAmount: 1.0, pace: 0.9 }),
    ],
  },
  leftfast: { arm: 'right', deliveries: BOWLER_TYPES.fast.deliveries },
  leftspin: { arm: 'right', from: null, deliveries: renamed('offspin', { 'off-break': 'turning in', 'flighted off-break': 'flighted, turning in' }, 'doosra') },
};
export const toYou = (b) => (MIRROR.on ? { ...b, ...TO_LEFT_HANDER[b.type] } : b);
// The machine's spin as you know it: what turns in to a right-hander is an off-break, to a left-hander a leg-break.
export const spinName = (type) => (MIRROR.on ? (type === 'off' ? 'leg' : type === 'leg' ? 'off' : type) : type);

// Where he lets the ball go (x, + = a right-hander's off side): just past the stumps from over the wicket, wider from
// round it; a left-armer the other way about.
export const releaseX = (s) => (s.arm === 'left' ? -1 : 1) * (s.release === 'around' ? -CONFIG.bowlerAI.aroundX : CONFIG.machine.releaseX);
// The kind of ball the commentator calls (commentary.js).
export function calledAs(s) {
  if (s.name && /googly|doosra|arm ball|slower|outswing|inswing/.test(s.name)) return s.name.replace('outswinger', 'outswing').replace('inswinger', 'inswing').replace(' ', '_');
  if (s.bowlerType === 'leftspin') return MIRROR.on ? 'left_in' : 'left_spin';
  if (s.bowlerType === 'offspin') return MIRROR.on ? 'off_away' : 'off_spin';
  if (s.bowlerType === 'legspin') return MIRROR.on ? 'leg_in' : 'leg_spin';
  const spin = spinName(s.spinType);
  return spin === 'off' ? (MIRROR.on ? 'off_away' : 'off_spin') : spin === 'leg' ? (MIRROR.on ? 'leg_in' : 'leg_spin') : s.bowlerType === 'swing' ? 'swing' : 'fast';
}

// One bowler per over; a five-over innings sees all five of the side's bowlers (teams.js: who, and what each bowls),
// starting anywhere in their order. A longer one is planned: planOvers.

// Who bowls which over of a longer innings (more than five overs). bowlers: [{ type, spinner }]; returns a place in
// that list for every over. Nobody bowls two in a row, or more than a fifth of the overs (rounded up). The quicks take
// the new ball (the first third) and the last fifth, for which one or two overs each are kept back; the spinners and
// the medium-pacer bowl the middle.
export function planOvers(overs, bowlers) {
  const n = bowlers.length, most = Math.ceil(overs / n), left = bowlers.map(() => most), plan = [];
  const quick = (b) => b.type === 'fast' || b.type === 'swing' || b.type === 'leftfast', pace = (b) => !b.spinner;
  const start = Math.round(overs * 0.3), death = Math.round(overs * 0.2), quicks = Math.max(1, bowlers.filter(quick).length);
  const keep = Math.min(most - 1, Math.ceil(death / quicks));
  const want = (b, i, o) => {
    if (o === overs - 2 && pace(b) && left[i] === 1 && !bowlers.some((c, j) => j !== i && left[j] && pace(c))) return -1;     // (the last of the quicker men with an over left: he has the last one)
    if (o >= overs - death) return (b.type === 'fast' || b.type === 'leftfast' ? 3 : b.type === 'swing' ? 2.6 : b.type === 'seam' ? 1.5 : 0) + 0.3 * left[i];
    if (quick(b) && left[i] <= keep) return -2;                                   // (his last overs are for the end)
    if (o < start) return (quick(b) ? 3 : b.type === 'seam' ? 1 : 0) - 0.01 * i;
    return (b.spinner ? 2 : b.type === 'seam' ? 2 : 0) + 0.5 * left[i] - 0.01 * i;
  };
  for (let o = 0; o < overs; o++) {
    const after = overs - o - 1, prev = plan[o - 1];
    let best = -1, bw = -Infinity;
    for (let i = 0; i < n; i++) {
      if (!left[i] || i === prev) continue;
      // (could the rest still be bowled without anyone bowling two in a row or over his share?)
      let sum = 0;
      for (let j = 0; j < n; j++) { const l = left[j] - (j === i ? 1 : 0); sum += Math.min(l, j === i ? Math.floor(after / 2) : Math.ceil(after / 2)); }
      if (sum < after) continue;
      const w = want(bowlers[i], i, o);
      if (w > bw) { bw = w; best = i; }
    }
    if (best < 0) best = (prev ?? -1) + 1 < n ? (prev ?? -1) + 1 : 0;              // (never: kept from standing still)
    plan.push(best); if (left[best]) left[best]--;
  }
  return plan;
}

// How each level bowls (round 20; kept here, not in config.js). stock / vary: weights on his first two
// (stock) deliveries and on the rest (the variations); loose: the chance of a bad ball (a half-volley or
// one short and wide: something to hit, named so on the HUD); adapt: after you hit him for four or six,
// the chance the next ball is a different length (a bowler who thinks); death: the yorker / slower-ball
// weight in the last over.
export const LEVEL = {
  easy: { stock: 1.6, vary: 0.5, loose: 0.12, adapt: 0.25, death: 1.5 },
  medium: { stock: 1, vary: 1, loose: 0.05, adapt: 0.55, death: 3 },
  hard: { stock: 0.85, vary: 1.3, loose: 0.015, adapt: 0.85, death: 4 },
};
const LOOSE = [
  { name: 'half-volley', weight: 1, length: 2.9, line: 0.18 },
  { name: 'short and wide', weight: 1, length: 8.4, line: 0.5 },
];
const SPIN_LOOSE = [
  { name: 'half-volley', weight: 1, length: 2.4, line: 0.16, spinType: 'off', spinAmount: 0.3 },
  { name: 'long hop', weight: 1, length: 8.0, line: 0.3, spinType: 'off', spinAmount: 0.3 },
];

export class AIBowler {
  // team: whose attack it is (teams.js: the names, what each bowls, how accurate and how quick they are)
  constructor(difficulty = 'medium', rng = Math.random, team = TEAMS.SS) {
    this.q = this.L = null; this.paceScale = 0.5; this.difficulty = '';
    this.atLevel(difficulty, team);
    this.lastLength = null;
    this.rng = rng;
    this.over = -1;
    this.offset = Math.floor(rng() * team.bowlers.length);
    this.attack = team.bowlers.map(([i, type]) => { rng(); return { type, place: i, name: team.players[i], ...BOWLER_TYPES[type] }; });   // (rng: a draw each, as always: a seeded game bowls the same balls)
    this.plan = null; this.planFor = 0;    // (more than five overs: who bowls which)
    this.current = this.attack[0];
    this.lastName = '';
    this.bouncers = { over: -1, n: 0 };   // bouncers bowled this over (one allowed: ICC T20I 41.6)
    this.mind = null;
    this.only = null;                     // (in the nets: nothing but this ball of his, by its name)
  }

  // How well and how quick they bowl.
  atLevel(difficulty, team) {
    const q = CONFIG.bowlerAI[difficulty] || CONFIG.bowlerAI.medium;
    this.q = team.acc ? { ...q, accuracy: clamp(q.accuracy + team.acc, 0.4, 0.95) } : q;
    this.L = LEVEL[difficulty] || LEVEL.medium;
    this.paceScale = (CONFIG.difficulty[difficulty] || CONFIG.difficulty.medium).paceScale * (1 + (team.pace || 0));
    this.difficulty = difficulty;
  }

  // They go by what they have seen of you (not at easy: then every ball is as it always was).
  think() { this.mind = MIND[this.difficulty] ? new BowlerMind(this.difficulty) : null; return this; }

  pick(list) {
    let x = this.rng() * list.reduce((a, d) => a + d.weight, 0);
    for (const d of list) { if ((x -= d.weight) <= 0) return d; }
    return list[list.length - 1];
  }

  // How long the innings is: past five overs it is planned.
  setOvers(overs) {
    if (this.planFor === overs) return;
    this.planFor = overs;
    this.plan = overs > this.attack.length ? planOvers(overs, this.attack) : null;
  }
  bowlerForOver(over) { return this.plan && over < this.plan.length ? this.attack[this.plan[over]] : this.attack[(over + this.offset) % this.attack.length]; }

  // Returns true when a new bowler has just come on.
  startOver(over) {
    if (over === this.over) return false;
    this.over = over;
    this.current = this.bowlerForOver(over);
    return true;
  }

  next(innings) {
    const legal = innings ? innings.legal : 0;
    if (innings && innings.ballsLimit) this.setOvers(Math.ceil(innings.ballsLimit / 6));
    const newBowler = this.startOver(Math.floor(legal / 6));
    const b = toYou(this.current);
    const death = innings && innings.ballsLeft <= 6 && !b.spinner, L = this.L;
    let list = b.deliveries.map((d, i) => ({ ...d, weight: d.weight * (i < 2 ? L.stock : L.vary) }));
    const only = this.only && list.find((d) => d.name === this.only);
    if (only) list = [only];
    if (death) list = list.map((d) => ({ ...d, weight: d.weight * (d.name.includes('yorker') ? L.death : d.name.includes('slower') ? (1 + L.death) / 2 : 1) }));
    // Hit for four or six last ball: he changes his length (if he thinks: L.adapt), well away from that one.
    const last = innings && innings.log && innings.log[innings.log.length - 1];
    if (last && last.boundary >= 4 && !last.byes && this.lastLength != null && this.rng() < L.adapt) {
      const away = list.filter((d) => Math.abs(d.length - this.lastLength) > (b.spinner ? 1.2 : 2.2));   // (a spinner: flighted or quicker and flatter)
      if (away.length) list = away;
    }
    // Had his bouncer this over: no more of them (another would be a no-ball).
    const over = Math.floor(legal / 6);
    if (this.bouncers.over !== over) this.bouncers = { over, n: 0 };
    if (this.bouncers.n >= CONFIG.match.bouncersPerOver) list = list.filter((d) => d.name !== 'bouncer');
    // What they have seen of you: the kinds that trouble you are likelier; or this ball is part of a set-up (not at the death: he goes for his yorkers).
    const M = innings && this.mind, log = M ? innings.log : null;
    if (M) list = M.weigh(list, log);
    const plan = M && !death ? M.step({ who: this.current, b, list, log, left: 6 - legal % 6, rng: this.rng }) : null;
    let d = plan ? plan.d : this.pick(list), sting = plan ? plan.sting : null;
    if (!plan && d.name === this.lastName && this.rng() < 0.6) d = this.pick(list);   // avoid obvious repeats
    // (now and then a bad ball, more often the easier the level: not at the death)
    if (!death && !only && this.rng() < L.loose) { d = this.pick(b.spinner ? SPIN_LOOSE : LOOSE); if (M) { M.off(); sting = null; } }
    if (d.name === 'bouncer') this.bouncers.n++;
    this.lastName = d.name; this.lastLength = d.length;
    const acc = this.q.accuracy;
    const noise = (s) => (this.rng() - 0.5) * 2 * s * (1.45 - acc);
    const [lo, hi] = b.pace;
    // (most balls in the middle of his band, the odd one at the top: a hard-mode quick touches 155 now and then)
    const paceKmh = (lo + (this.rng() + this.rng()) / 2 * (hi - lo)) * (d.pace || 1) * this.paceScale;
    return {
      paceKmh,
      // (as this pitch wants it: pitches.js)
      line: clamp(lineOn(d.line, d.spinType, d.spinAmount) + (M ? M.shift(log) : 0) + noise(0.16), -0.5, 0.75),
      length: clamp(lengthOn(d.length) + noise(d.length < 2 ? 0.7 : 1.2), 0.3, 13),
      swing: swingOn((d.swing || 0) * (0.5 + 0.5 * this.q.variation + 0.3 * this.rng())),
      seam: clamp((d.seam || 0) * (0.5 + 0.5 * this.q.variation), -1, 1),
      spinType: d.spinType || 'none',
      spinAmount: d.spinAmount || 0,
      release: b.from ? (this.rng() < 0.85 ? b.from : 'over') : b.spinner || this.rng() < 0.85 ? 'over' : 'around',
      arm: b.arm || 'right',
      variation: 0,
      // info for the HUD / commentary / figure
      name: d.name, bowler: b.name, bowlerType: b.type, bowlerLabel: b.label, runup: b.runup, spinner: !!b.spinner, newBowler,
      // (what kind of ball it is; the last one of a set-up; at a new over, what they have seen of you)
      way: wayOf(d), slow: (d.pace || 1) < 0.86, sting, seen: M && newBowler ? M.word(log) : '',
    };
  }

  describe(s) { return `${s.bowler} · ${s.bowlerLabel}`; }
}
