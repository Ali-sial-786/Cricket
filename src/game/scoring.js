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

  // Record a delivery. outcome: { runs, wide, noBall, byes, wicket: null | 'bowled'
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
    const sym = o.wicket ? 'W' : o.wide ? `${total}wd` : o.noBall ? `${total}nb` : o.byes && total ? `${total}b` : String(total === 0 ? '•' : total);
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

// Wickets allowed per innings for a given number of overs.
export function wicketsForOvers(overs) { return Math.max(2, Math.min(5, overs + 1)); }

// Run-chase target for difficulty and overs.
export function chaseTarget(difficulty, overs) {
  const perBall = { easy: 1.35, medium: 1.6, hard: 1.9 }[difficulty] || 1.6;
  return Math.round(perBall * overs * 6);
}

// The result line for runs off a ball, overthrows included: "2 runs",
// "2 + 2 overthrows", "4 overthrows", "1 + 4 overthrows" (runs: all the runs
// off the ball; overthrows: those of them that came from the throw getting
// away), "2 byes + 2 overthrows". Null for no runs.
export function runsText({ runs = 0, overthrows = 0, byes = false } = {}) {
  const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (!runs) return null;
  if (!overthrows) return pl(runs, byes ? 'bye' : 'run');
  const base = runs - overthrows, ot = pl(overthrows, 'overthrow');
  if (base <= 0) return byes ? `${ot} (byes)` : ot;
  return byes ? `${pl(base, 'bye')} + ${ot}` : `${base} + ${ot}`;
}
