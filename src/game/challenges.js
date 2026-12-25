// Challenges: twelve short tasks with a medal to win -- five with the bat, four with the ball, three in the field. Here is
// what each one asks (its balls, how they score, what its medals take), the one being played (Challenge), and the book of
// your bests. Nothing is drawn or moved here: the sessions (batting.js, bowling.js, catchPractice.js) bowl its balls and tell
// it what came of each; modes.js puts them together; the pages are ui/challengePage.js, the marks on the grass and the pitch
// render/challengeMarks.js.
//
// A challenge asks the same at every level -- a harder one is quicker bowling, better players, a smaller reach -- and the
// medals are kept level by level. The machine's balls are the same each time, so that one go compares with the next.
// Pure JS. Tested in tests/challenges.test.js.
import { CONFIG } from '../config.js';
import { hypot2 } from '../physics/math.js';

export const GROUPS = { bat: 'Batting', bowl: 'Bowling', field: 'Fielding' };
export const MEDALS = [null, { name: 'Bronze', color: '#d9935a' }, { name: 'Silver', color: '#d3dcea' }, { name: 'Gold', color: '#ffc93c' }];
const GOOD = '#7dff8a', FAIR = '#ffd34d', POOR = '#ff9f43', BAD = '#ff8080', PLAIN = '#cfe3f5';

// How: 'machine' (you bat, the machine bowls its own balls), 'attack' (you bat against their bowlers), 'mat' (you bowl at a
// mat, nobody bats), 'batters' (you bowl at theirs), 'catching'. by: how a ball scores (SCORES). goals: bronze, silver, gold.
export const CHALLENGES = {
  gate: {
    group: 'bat', icon: 'target', name: 'Through the Gate', how: 'machine', balls: 10, by: 'gate', unit: 'point', goals: [30, 55, 80],
    task: 'Ten balls, ten strokes: play each through its gate',
    rule: 'Under the bar 10 · over it 5 · just wide 3 · last ball double',
  },
  sixes: {
    group: 'bat', icon: 'bat', name: 'Into the Stands', how: 'machine', balls: 10, by: 'sixes', unit: 'm', goals: [100, 200, 350],
    task: 'Ten balls to hit: the metres of your sixes add up',
    rule: 'Only a six counts, as far as it carries',
  },
  lastover: {
    group: 'bat', icon: 'over', name: 'The Last Over', how: 'attack', balls: 6, wickets: 2, by: 'runs', unit: 'run', goals: [8, 14, 20],
    task: 'Six balls from their best at the death, two wickets',
    rule: 'Every run counts', bowlers: 'death', fieldKey: 'spread',
  },
  newball: {
    group: 'bat', icon: 'stumps', name: 'See Off the New Ball', how: 'attack', balls: 18, wickets: 3, by: 'care', unit: 'point', goals: [10, 18, 26],
    task: 'Three overs of pace, green pitch, at night: stay in',
    rule: 'Middled or left alone 2 · any other bat 1 · three lives', bowlers: 'quick', fieldKey: 'attack', pitch: 'green', time: 'night',
  },
  dust: {
    group: 'bat', icon: 'ball', name: 'Spin on a Dust Bowl', how: 'attack', balls: 12, wickets: 10, by: 'less', unit: 'run', goals: [8, 15, 24],
    task: 'Two overs of spin on a worn, dry pitch',
    rule: 'Your runs, less 5 for each time you are out', bowlers: 'spin', fieldKey: 'spin', pitch: 'dry', wear: [1, 0],
  },
  target: {
    group: 'bowl', icon: 'target', name: 'On the Spot', how: 'mat', balls: 10, by: 'mat', unit: 'point', goals: [25, 45, 70],
    task: 'No batter, no aim marker: land it on the mat',
    rule: 'On the mat 10 · round it 5 · right length 2 · last ball double',
  },
  timber: {
    group: 'bowl', icon: 'stumps', name: 'Clean Up the Tail', how: 'batters', balls: 12, wickets: 5, by: 'wickets', unit: 'wicket', goals: [1, 2, 3],
    task: 'Two overs at their last six batters',
    rule: 'Wickets are all that count', order: [5, 6, 7, 8, 9, 10], aggression: 0.8,
  },
  burst: {
    group: 'bowl', icon: 'ball', name: 'New-Ball Burst', how: 'batters', balls: 12, wickets: 10, by: 'spell', unit: 'point', goals: [12, 22, 35],
    task: 'Two overs of pace at their openers, on a green one',
    rule: 'A wicket 10 · an edge or past the bat 4 · into him 2 · a dot 1', bowlers: ['fast', 'medium'], aggression: 0.35, pitch: 'green', time: 'night',
  },
  web: {
    group: 'bowl', icon: 'ball', name: 'A Web of Spin', how: 'batters', balls: 12, wickets: 10, by: 'spell', unit: 'point', goals: [12, 22, 35],
    task: 'Two overs of your spin on a worn, dry pitch',
    rule: 'A wicket 10 · an edge or past the bat 4 · into him 2 · a dot 1', bowlers: ['offspin', 'legspin'], aggression: 0.45, pitch: 'dry', wear: [1, 0],
  },
  hands: {
    group: 'field', icon: 'catch', name: 'Safe Hands', how: 'catching', drill: 'mixed', balls: 10, by: 'catches', unit: 'catch', goals: [5, 7, 9],
    task: 'Ten catches of every kind',
    rule: 'Hold on to as many as you can',
  },
  high: {
    group: 'field', icon: 'catch', name: 'Under the High Ball', how: 'catching', drill: 'high', kinds: ['deep', 'steepler', 'rope'], balls: 10, by: 'catches', unit: 'catch', goals: [5, 7, 9],
    task: 'Ten that go a long way up, some on the rope',
    rule: 'Hold on to as many as you can',
  },
  reflex: {
    group: 'field', icon: 'catch', name: 'Reflexes', how: 'catching', drill: 'ring', balls: 10, by: 'catches', unit: 'catch', goals: [5, 7, 9],
    task: 'Ten hit flat and hard at you in the ring',
    rule: 'Quicker on you than in practice: hold on to them',
    quick: { easy: 0.3, medium: 0.4, hard: 0.5 },      // (the time scale as one gets to you: CONFIG.catching.slowMo in practice)
  },
};
export const CHALLENGE_ORDER = Object.keys(CHALLENGES);
export const LEVELS = ['easy', 'medium', 'hard'];
export const nextChallenge = (id) => CHALLENGE_ORDER[(CHALLENGE_ORDER.indexOf(id) + 1) % CHALLENGE_ORDER.length];

// ---------------------------------------------------------------- Through the Gate
// Where a gate stands: r m from where you meet the ball, half degrees to each side of its middle; its bar is `bar` m up.
export const GATE = { x: 0, z: -1.2, r: 30, half: 12, bar: 2.2 };
// The strokes: off, the middle of the gate, in degrees from straight back past the bowler, + to the off; and the ball that asks
// for the stroke. Straight on is behind the bowler's stumps and the machine, so the straight drive goes past mid-off's hand.
const STROKES = {
  straight: { name: 'STRAIGHT DRIVE', where: 'past mid-off', off: 13, length: 4.0, line: 0.02, pace: 112 },
  on: { name: 'ON DRIVE', where: 'past mid-on', off: -19, length: 4.0, line: -0.16, pace: 112 },
  cover: { name: 'COVER DRIVE', where: 'through the covers', off: 43, length: 4.0, line: 0.26, pace: 112 },
  sweep: { name: 'SWEEP', where: 'through midwicket', off: -52, length: 4.2, line: -0.1, pace: 80, spin: 'off', turn: 0.4 },
  pull: { name: 'PULL', where: 'in front of square leg', off: -66, length: 9.5, line: 0, pace: 110 },
  cut: { name: 'CUT', where: 'past point', off: 106, length: 9.5, line: 0.45, pace: 110 },
};
export const GATES = ['straight', 'cover', 'on', 'sweep', 'pull', 'cut', 'straight', 'pull', 'cut', 'cover'].map((k) => ({ key: k, ...STROKES[k] }));

// ---------------------------------------------------------------- Into the Stands
// Balls to hit: most in the slot, two short, two slower.
export const SLOTS = [
  { length: 4.4, line: 0.05, pace: 108 }, { length: 4.2, line: 0.14, pace: 112 }, { length: 9.5, line: 0, pace: 110 }, { length: 4.6, line: 0, pace: 114 },
  { length: 4.0, line: 0.05, pace: 84, spin: 'off', turn: 0.25 }, { length: 4.2, line: -0.08, pace: 110 }, { length: 9.5, line: 0.05, pace: 112 }, { length: 4.4, line: 0.16, pace: 118 },
  { length: 3.8, line: 0.05, pace: 96 }, { length: 4.4, line: 0.02, pace: 110 },
];

// ---------------------------------------------------------------- On the Spot
// The mat: x and length its middle, its inner half [across, along] in m; round it as much again.
export const MAT = { half: [0.3, 0.9], round: 2 };
const LENGTHS = {
  good: { name: 'GOOD LENGTH', length: 6.3 }, full: { name: 'FULL', length: 3.3 }, yorker: { name: 'YORKER', length: 1.2 }, short: { name: 'SHORT OF A LENGTH', length: 9.2 },
};
export const MATS = [['good', 0.1], ['good', 0.1], ['full', 0.1], ['good', 0.2], ['yorker', 0], ['good', 0.1], ['short', 0.1], ['full', 0], ['good', 0.2], ['yorker', 0]].map(([k, x]) => ({ key: k, x, ...LENGTHS[k] }));

// ---------------------------------------------------------------- scores and medals
const many = (n, w) => `${n} ${n === 1 ? w : w === 'catch' ? 'catches' : `${w}s`}`;
// A score in words: '45 points', '412 m', '1 wicket'.
export const scoreText = (id, n) => { const u = CHALLENGES[id].unit; return u === 'm' ? `${n} m` : many(n, u); };
// The medal a score is worth: 0 none, 1 bronze, 2 silver, 3 gold.
export const medalFor = (id, score) => (score == null ? 0 : CHALLENGES[id].goals.filter((g) => score >= g).length);

// ---------------------------------------------------------------- one being played
export class Challenge {
  constructor(id, { level = 'medium', best = null } = {}) {
    this.id = CHALLENGES[id] ? id : 'gate';
    this.def = CHALLENGES[this.id];
    this.level = LEVELS.includes(level) ? level : 'medium';
    this.best = best;                  // (your best at this level so far, or null)
    this.score = 0;
    this.log = [];                     // a mark for each ball gone: { pts, m }, m 0 nothing .. 3 the best there is
    this.medal = 0;
    this.wickets = 0;
    this.passed = null; this._r = -1; this._x = this._y = this._z = 0;       // (the gate: where the ball went by, watch)
  }
  get n() { return this.log.length; }
  get left() { return Math.max(0, this.def.balls - this.n); }
  get done() { return !this.left || (!!this.def.wickets && this.wickets >= this.def.wickets); }
  get machine() { return this.def.how === 'machine'; }
  get mat() { return this.def.how === 'mat' ? MATS[Math.min(this.n, MATS.length - 1)] : null; }
  get gate() { return this.id === 'gate' ? GATES[Math.min(this.n, GATES.length - 1)] : null; }
  // (the last ball of these two is worth double)
  get double() { return this.left === 1 && (this.id === 'gate' || this.id === 'target') ? 2 : 1; }
  // The medal still to win: { medal: 1..3, at }, or null with the gold won.
  get goal() { const m = medalFor(this.id, this.score); return m < 3 ? { medal: m + 1, at: this.def.goals[m] } : null; }

  // The machine's next ball, as it is set (physics/bowlingMachine.js machineDelivery).
  settings() {
    const L = this.gate ? GATES : SLOTS, b = L[Math.min(this.n, L.length - 1)], D = CONFIG.difficulty;
    const quick = (D[this.level] || D.medium).paceScale / D.medium.paceScale;
    return { paceKmh: b.pace * quick, length: b.length, line: b.line, swing: 0, seam: 0, spinType: b.spin || 'none', spinAmount: b.turn || 0, release: 'over', variation: 0 };
  }
  // What you are told before a ball: [what, where], or null.
  tell() {
    const two = this.double > 1 ? 'LAST BALL, DOUBLE · ' : '';
    if (this.gate) return [two + this.gate.name, this.gate.where];
    if (this.mat) return [two + this.mat.name, this.mat.x > 0.15 ? 'outside off stump' : this.mat.x > 0.05 ? 'off stump' : 'middle stump'];
    return null;
  }

  // ---- a ball
  begin() { this.passed = null; this._r = -1; }
  // The gate: the ball off your bat, a look a frame, until it is as far out as the gate. at: its position; bounced: since the bat.
  watch(at, bounced, t) {
    if (this.passed) return this.passed;
    const x = at.x - GATE.x, z = at.z - GATE.z, r = hypot2(x, z), r0 = this._r;
    if (r >= GATE.r && r0 >= 0) {
      const k = (GATE.r - r0) / Math.max(1e-6, r - r0), px = this._x + (x - this._x) * k, pz = this._z + (z - this._z) * k;
      this.passed = { off: Math.atan2(px, -pz) * 180 / Math.PI, y: this._y + (at.y - this._y) * k, bounced: !!bounced, t };
    }
    this._r = r; this._x = x; this._y = at.y; this._z = z;
    return this.passed;
  }

  // What came of a ball. f, as the session has it: { kind (finish's), hit, edge, quality, carry, six, left, struck, beaten, runs,
  // boundary, wicket, extra, total, wickets (of the innings, this ball in it), pitch: { x, length } where it landed, or null
  // on the full; ok, juggled (a catch) }.
  // Returns { pts, mark (0..3), text, color, medal (a new one reached with it: 1..3, else 0) }.
  ball(f) {
    const was = this.score, r = SCORES[this.def.by](this, f);
    if (f.wickets != null) this.wickets = f.wickets;
    if (r.score != null) this.score = r.score; else this.score += (r.pts || 0) * (r.pts > 0 ? this.double : 1);
    const out = { pts: this.score - was, mark: r.mark || 0, text: r.text || '', color: r.color || PLAIN, medal: 0 };
    if (!f.extra || f.wicket) this.log.push({ pts: out.pts, m: out.mark });      // (a wide or a no-ball is bowled again)
    const m = medalFor(this.id, this.score);
    if (m > this.medal && this.def.by !== 'less') out.medal = m;                 // (that score can fall again: its medal is what you end with)
    this.medal = m;
    return out;
  }

  // How it stands, for the score display and the page at the end.
  view() {
    const G = this.goal;
    return {
      id: this.id, name: this.def.name, icon: this.def.icon, level: this.level, goals: this.def.goals, score: this.score, text: scoreText(this.id, this.score), medal: medalFor(this.id, this.score),
      goal: G && { ...G, name: MEDALS[G.medal].name, text: scoreText(this.id, G.at) }, n: this.n, balls: this.def.balls, left: this.left, log: this.log.slice(),
    };
  }
}
// How a ball scores, by the challenge's `by`: { pts } to add, or { score } as it stands; mark, text, color as ball() gives them.
const SCORES = {
  gate(c, f) {
    const P = c.passed, g = c.gate;
    if (!f.hit) return { pts: 0, text: f.wicket ? 'Bowled!' : f.left ? 'Left alone' : 'Missed', color: BAD };
    if (!P) return { pts: 0, text: 'It did not get there', color: POOR };
    const d = Math.abs(((P.off - g.off + 540) % 360) - 180);
    if (d <= GATE.half) return P.bounced || P.y <= GATE.bar ? { pts: 10, mark: 3, text: 'Through the gate!', color: GOOD } : { pts: 5, mark: 2, text: 'Over the bar', color: FAIR };
    if (d <= 2 * GATE.half) return { pts: 3, mark: 1, text: 'Just wide', color: PLAIN };
    return { pts: 0, text: 'Wide of it', color: POOR };
  },
  sixes(c, f) {
    const m = Math.round(f.carry || 0);
    if (f.six) return { pts: m, mark: m >= 85 ? 3 : 2, text: `SIX, ${m} m`, color: m >= 85 ? GOOD : FAIR };
    return { pts: 0, text: f.wicket ? 'Bowled!' : !f.hit ? (f.left ? 'Left alone' : 'Missed') : f.boundary ? 'Four: only sixes count' : m < 12 ? 'Along the ground' : `${m} m: not a six`, color: f.wicket ? BAD : POOR };
  },
  mat(c, f) {
    const m = c.mat, P = f.pitch;
    if (!P) return { pts: 0, text: 'Full toss', color: BAD };
    const dx = Math.abs(P.x - m.x), dl = P.length - m.length, al = Math.abs(dl), [w, l] = MAT.half, R = MAT.round;
    if (dx <= w && al <= l) return { pts: 10, mark: 3, text: 'On the spot!', color: GOOD };
    if (dx <= w * R && al <= l * R) return { pts: 5, mark: 2, text: 'Close', color: FAIR };
    if (al <= l * R) return { pts: 2, mark: 1, text: P.x > m.x ? 'Right length, too wide' : 'Right length, too far to leg', color: PLAIN };
    return { pts: 0, text: dl > 0 ? 'Too short: let go sooner' : 'Too full: let go later', color: POOR };
  },
  care(c, f) {
    if (f.wicket) return { pts: 0, text: 'Out!', color: BAD };
    if (f.extra) return { pts: 0 };
    if (f.left) return { pts: 2, mark: 3, text: 'Well left', color: GOOD };
    if (f.hit) return !f.edge && f.quality > 0.75 ? { pts: 2, mark: 3, text: 'Middled', color: GOOD } : { pts: 1, mark: 2, text: f.edge ? 'An edge, and safe' : 'Bat on it', color: FAIR };
    return { pts: 0, text: f.struck ? 'It hit you' : 'Beaten', color: POOR };
  },
  runs: (c, f) => ({ score: f.total, mark: f.wicket ? 0 : f.runs >= 4 ? 3 : f.runs ? 2 : 1 }),
  less: (c, f) => ({ score: Math.max(0, f.total - 5 * f.wickets), mark: f.wicket ? 0 : f.runs >= 4 ? 3 : f.runs ? 2 : 1, text: f.wicket ? 'Out: 5 off your score' : '', color: BAD }),
  wickets: (c, f) => ({ score: f.wickets, mark: f.wicket ? 3 : f.runs ? 0 : 1 }),
  spell(c, f) {
    if (f.wicket) return { pts: 10, mark: 3, text: 'Wicket!', color: GOOD };
    if (f.extra || f.runs) return { pts: 0 };
    if (f.edge) return { pts: 4, mark: 2, text: 'Off the edge', color: FAIR };
    if (f.struck) return { pts: 2, mark: 1, text: 'Into him', color: PLAIN };
    if (f.beaten) return { pts: 4, mark: 2, text: 'Past the bat', color: FAIR };
    return { pts: 1, mark: 1, text: 'Dot ball', color: PLAIN };
  },
  catches: (c, f) => (f.ok ? { pts: 1, mark: f.juggled ? 2 : 3 } : { pts: 0 }),
};

// ---------------------------------------------------------------- the book
// { best: { 'gate:medium': 45, … }, played: n }: your best at each, level by level.
export const newBook = () => ({ v: 1, played: 0, best: {} });
export function readBook(raw) {
  const B = newBook();
  if (!raw || typeof raw !== 'object') return B;
  if (Number.isInteger(raw.played) && raw.played > 0) B.played = raw.played;
  for (const id of CHALLENGE_ORDER) for (const l of LEVELS) { const v = raw.best && raw.best[`${id}:${l}`]; if (Number.isFinite(v) && v >= 0) B.best[`${id}:${l}`] = Math.round(v); }
  return B;
}
export const bestOf = (book, id, level) => book.best[`${id}:${level}`] ?? null;
// One is over: into the book. Returns { was, best, record (a new best), fresh (a better medal than ever at this level, or 0) }.
export function written(book, c) {
  const k = `${c.id}:${c.level}`, was = book.best[k] ?? null, record = c.score > (was ?? 0);
  book.played++;
  if (was == null || c.score > was) book.best[k] = c.score;
  const m = medalFor(c.id, c.score);
  return { was, best: book.best[k], record, fresh: m > medalFor(c.id, was) ? m : 0 };
}
// How many of each medal at a level: [without one, bronze, silver, gold].
export function medalCount(book, level, group = null) {
  const n = [0, 0, 0, 0];
  for (const id of CHALLENGE_ORDER) if (!group || CHALLENGES[id].group === group) n[medalFor(id, bestOf(book, id, level))]++;
  return n;
}
