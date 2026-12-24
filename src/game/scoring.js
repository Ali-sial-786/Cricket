// Innings / match scoring. Pure JS.

export class Innings {
  constructor({ balls = 12, wickets = 3, target = null, batting = 'player', label = '', card = null } = {}) {
    this.ballsLimit = balls;
    this.wicketsLimit = wickets;
    this.target = target;          // runs needed to win (chases), or null
    this.batting = batting;        // 'player' | 'ai'
    this.label = label;
    this.runs = 0;
    this.wickets = 0;
    this.legal = 0;
    this.extras = 0;
    this.fours = 0;
    this.sixes = 0;
    this.log = [];
    this.thisOver = [];
    this.card = card;              // Scorecard (batters, bowlers) or null
    this.freeHit = false;          // the next ball is a free hit (follows a no-ball)
  }

  // Record a delivery. outcome: { runs, wide, noBall, byes, legBye (with byes: off the batter), wicket: null | 'bowled'
  // | 'caught' | 'lbw' | 'stumped' | 'run out', boundary: 0|4|6, who, fielder }.
  // A wide or a no-ball costs one run and is bowled again; a no-ball also
  // makes the next ball a free hit.
  record(outcome) {
    const o = { runs: 0, wide: false, noBall: false, wicket: null, boundary: 0, ...outcome };
    let total = o.runs;
    const extra = o.wide || o.noBall;
    if (extra) { total += 1; this.extras += 1; } else { this.legal++; }
    if (o.byes || o.wide) this.extras += o.runs;          // not off the bat
    this.runs += total;
    if (o.boundary === 4) this.fours++;
    if (o.boundary === 6) this.sixes++;
    if (o.wicket) this.wickets++;
    if (o.noBall) this.freeHit = true; else if (!o.wide) this.freeHit = false;
    const sym = o.wicket ? 'W' : o.wide ? `${total}wd` : o.noBall ? `${total}nb` : o.byes && total ? `${total}${o.legBye ? 'lb' : 'b'}` : String(total === 0 ? '•' : total);
    this.thisOver.push(sym);
    this.log.push({ ...o, total, sym, over: Math.floor((this.legal - (extra ? 0 : 1)) / 6) });
    const overDone = !extra && this.legal % 6 === 0;
    const prevOver = overDone ? this.thisOver.slice() : null;
    if (overDone) this.thisOver = [];
    const card = this.card ? this.card.record(o, { overDone, score: this.scoreText, overs: this.overs, final: this.complete }) : null;
    return { total, overDone, prevOver, card };
  }

  // On a no-ball or a free hit only a run-out counts.
  static canDismiss(wicket, { noBall = false, freeHit = false } = {}) {
    return !(noBall || freeHit) || wicket === 'run out';
  }

  get overs() { return `${Math.floor(this.legal / 6)}.${this.legal % 6}`; }
  get ballsLeft() { return Math.max(0, this.ballsLimit - this.legal); }
  get wicketsLeft() { return Math.max(0, this.wicketsLimit - this.wickets); }
  get runsNeeded() { return this.target == null ? null : Math.max(0, this.target - this.runs); }
  get scoreText() { return `${this.runs}/${this.wickets}`; }

  get complete() {
    if (this.target != null && this.runs >= this.target) return true;
    return this.legal >= this.ballsLimit || this.wickets >= this.wicketsLimit;
  }

  // For a chase: 'won' | 'lost' | 'tied' | null (in progress). Without a
  // target: null.
  get chaseResult() {
    if (this.target == null) return null;
    if (this.runs >= this.target) return 'won';
    if (!this.complete) return null;
    return this.runs === this.target - 1 ? 'tied' : 'lost';
  }

  summary() {
    let s = `${this.scoreText} (${this.overs} ov)`;
    if (this.target != null && !this.complete) s += ` · need ${this.runsNeeded} off ${this.ballsLeft}`;
    return s;
  }
}

// Where a hit went, for the wagon wheel: its bearing in radians from the batter, 0 straight back past the
// bowler, + toward +x (the off side of a right-hander), +-PI fine behind him. v: the ball's velocity off the bat.
export function shotAngle(v) { return Math.atan2(v.x, -v.z); }

// The innings' scoring shots for the wagon wheel: [{ a, runs, boundary }] -- runs off the bat (no byes,
// wides or no-ball penalties; a run-out's completed runs count), from balls that carry a direction.
export function wagonShots(log) {
  const out = [];
  for (const o of log) {
    if (o.dir == null || o.byes || o.wide) continue;
    const r = o.boundary || o.runs || 0;
    if (r > 0) out.push({ a: o.dir, runs: r, boundary: o.boundary || 0 });
  }
  return out;
}

// The innings lengths to choose from (overs a side).
export const OVERS = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20];

// Wickets a side has in an innings of so many overs: few in a short one (each must cost something when there are so few
// balls to use them in), seven from six overs, the whole side from ten.
export function wicketsForOvers(overs) { return overs >= 10 ? 10 : overs > 5 ? 7 : Math.max(2, Math.min(5, overs + 1)); }

// Run-chase target for difficulty and overs (the longer the innings, the fewer a ball: 1 % for each over past five).
// par: what the pitch makes of it (pitches.js).
export function chaseTarget(difficulty, overs, par = 1) {
  const perBall = { easy: 1.35, medium: 1.4, hard: 1.6 }[difficulty] || 1.4;      // (what a good batter makes against the captain's fields)
  return Math.round(perBall * par * overs * 6 * (1 - 0.01 * Math.max(0, overs - 5)));
}

// How hard a side goes in the first innings (0 .. 1), from what it has left: `base` in a short innings (five overs or
// fewer), whatever happens. In a longer one it depends on the wickets in hand for the balls to come -- plenty left for
// the last overs: everything goes; wickets gone early: the rest play themselves in.
export function firstInningsAggression(inn, base = 0.5) {
  if (!inn || inn.ballsLimit <= 30) return base;
  const left = inn.ballsLeft / inn.ballsLimit, hand = inn.wicketsLeft / inn.wicketsLimit;
  // (what a side has left when it goes well: all but a third of its wickets by the last fifth)
  const par = 0.32 + 0.68 * left, k = hand - par;
  const phase = left > 0.7 ? 0.04 : left > 0.2 ? -0.1 : 0.22;      // (the new ball and the field up; the middle; the end)
  return Math.max(0.15, Math.min(0.95, base + phase + k * (k < 0 ? 0.9 : 0.6)));
}

// The result line for runs off a ball, overthrows included: "2 runs",
// "2 + 2 overthrows", "4 overthrows", "1 + 4 overthrows" (runs: all the runs
// off the ball; overthrows: those of them that came from the throw getting
// away), "2 byes + 2 overthrows", "1 leg bye" (leg: byes off the batter). Null for no runs.
export function runsText({ runs = 0, overthrows = 0, byes = false, leg = false } = {}) {
  const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (!runs) return null;
  const bye = leg ? 'leg bye' : 'bye';
  if (!overthrows) return pl(runs, byes ? bye : 'run');
  const base = runs - overthrows, ot = pl(overthrows, 'overthrow');
  if (base <= 0) return byes ? `${ot} (${bye}s)` : ot;
  return byes ? `${pl(base, bye)} + ${ot}` : `${base} + ${ot}`;
}
