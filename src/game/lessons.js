// The batting lessons: eight strokes, each with the ball that asks for it. A lesson goes in three steps: you watch the stroke
// played, you play it along with a see-through bat that does it with you, and then you have six balls on your own. Here is
// what each lesson teaches, how a ball of yours is marked, and the book of your stars. Nothing is drawn or moved here: the
// session is lessonPlay.js, the bat that shows the way ghostStroke.js, the page ui/lessonsPage.js.
// Pure JS. Tested in tests/lessons.test.js.
import { CONFIG } from '../config.js';
import { Challenge, LEVELS, GATE } from './challenges.js';

// ball: the machine's, as you watch the stroke and play it along (on your own it comes at your level's pace, and not always on
//   the same spot). way: where it should go: off, degrees from straight back past the bowler, + to the off side; half, how far
//   either side of that is still right.
// soft: a block, right when it goes down and dies; loft: right when it goes up, and far enough.
// shot: the same stroke for the computer's batter who shows it (aiBatter.js planDelivery, opts.shot); from: where you stand to
//   watch him [x, z].
// see: what you are told meanwhile: [s from the ball meeting the bat, the words]; the picture all but stands still for each.
// tell: the one thing to keep in mind on your turn. hold: what to keep pressed for it, in the headset and at a monitor.
export const LESSONS = {
  defence: {
    name: 'Forward Defence', task: 'A good ball on the stumps: stop it dead at your feet', where: 'down at your feet', soft: true, way: { off: 0, half: 60 },
    ball: { length: 5.0, line: 0.04, pace: 112 }, shot: { type: 'defend', ang: 0, loft: -0.2, pow: 1 }, from: [3.1, -2.9],
    see: [[-0.13, 'Front foot out to the pitch of the ball,\nhead right over it'], [0, 'Bat and pad close together, the face\nangled down, and soft hands'], [0.3, 'No follow-through: it drops at your feet,\nand nobody can catch it']],
    tell: 'Soft hands: let the ball come to the bat',
  },
  straight: {
    name: 'Straight Drive', task: 'A full ball on the stumps: back past the bowler', where: 'past the bowler', way: { off: 6, half: 18 },
    ball: { length: 4.0, line: 0.02, pace: 112 }, shot: { type: 'drive', ang: 0.06, loft: -0.12, pow: 1 }, from: [3.2, -2.9],
    see: [[-0.15, 'Bat up high, front foot out\nto the pitch of the ball'], [0, 'Head over the ball: meet it with the full\nface, right under your eyes'], [0.3, 'Front elbow up: the bat goes on\nthrough after the ball']],
    tell: 'Swing straight down the line of the ball',
  },
  cover: {
    name: 'Cover Drive', task: 'A full ball outside off stump: through the covers', where: 'through the covers', way: { off: 43, half: 18 },
    ball: { length: 4.0, line: 0.26, pace: 112 }, shot: { type: 'drive', ang: 0.5, loft: -0.1, pow: 1 }, from: [3.0, -3.7],
    see: [[-0.15, 'Foot and head both go out\nto the line of the ball'], [0, 'Meet it beside the front foot, the face\nopen toward the covers'], [0.3, 'Swing through high, the way\nyou want the ball to go']],
    tell: 'Lean into it, and hit through the line of the lane',
  },
  flick: {
    name: 'Flick', task: 'A full ball on your legs: through midwicket', where: 'through midwicket', way: { off: -38, half: 20 },
    ball: { length: 4.2, line: -0.22, pace: 112 }, shot: { type: 'flick', ang: -0.39, loft: -0.12, pow: 1 }, from: [2.6, -4.0],
    see: [[-0.15, 'Front foot straight down the pitch,\nnot across: the bat needs the room'], [0, 'Wait for it: as you meet it the wrists\nturn the face to the leg side'], [0.3, 'The bat finishes up in front\nof your front shoulder']],
    tell: 'Let it come, and turn the wrists on the ball',
  },
  cut: {
    name: 'Cut', task: 'A short, wide ball: square past point', where: 'square, past point', way: { off: 92, half: 26 },
    ball: { length: 9.5, line: 0.78, pace: 108 }, shot: { type: 'cut', ang: 1.06, loft: -0.08, pow: 1 }, from: [2.9, -3.6],
    see: [[-0.15, 'Back and across, the bat up high:\na short ball gives you time'], [0, 'Hit it late, when it is beside you,\narms thrown right out at it'], [0.3, 'Come down over the top of it:\nthat keeps it on the ground']],
    tell: 'Wait for it: hit it when it is beside you',
  },
  pull: {
    name: 'Pull', task: 'A short ball at your body: round to square leg', where: 'to square leg', way: { off: -76, half: 28 },
    ball: { length: 9.5, line: 0.16, pace: 108 }, shot: { type: 'pull', ang: -0.89, loft: -0.09, pow: 1 }, from: [2.6, -4.0],
    see: [[-0.15, 'On to the back foot,\nthe bat up high behind you'], [0, 'Swing across it, well out in front of your\nchest, arms straight'], [0.3, 'Turn with it, and roll the wrists\nover the ball']],
    tell: 'Bat up early, then swing level in front of your chest',
  },
  sweep: {
    name: 'Sweep', task: 'A full ball from a spinner: round to square leg', where: 'to square leg', way: { off: -62, half: 34 },
    ball: { length: 4.2, line: 0.04, pace: 80, spin: 'off', turn: 0.3 }, shot: { type: 'sweep', ang: -0.94, loft: -0.1, pow: 1 }, from: [2.9, -4.4],
    see: [[-0.15, 'Front foot out to the ball,\nthe back knee down on the turf'], [0, 'The bat comes round level, out\nin front of the pad'], [0.3, 'Roll the wrists over it:\nalong the ground, round to leg']],
    tell: 'Bat level, out in front of your pad', hold: { xr: 'Hold the right grip: down on one knee', desk: 'Hold S: down on one knee' },
  },
  lofted: {
    name: 'Over the Top', task: 'A ball in the slot: back over the bowler', where: 'over the bowler', loft: true, way: { off: 4, half: 24 },
    ball: { length: 4.3, line: 0.04, pace: 108 }, shot: { type: 'drive', ang: 0.04, loft: 0.34, pow: 1 }, from: [3.2, -2.9],
    see: [[-0.15, 'To the pitch of the ball,\nas for any drive'], [0, 'The face laid back a little:\nget under the ball'], [0.3, 'A full, free swing, all the way\nround over the shoulder']],
    tell: 'Get under it, and swing all the way through', hold: { xr: '', desk: 'Hold the mouse button as you swing' },
  },
};
export const LESSON_ORDER = Object.keys(LESSONS);
export const nextLesson = (id) => LESSON_ORDER[(LESSON_ORDER.indexOf(id) + 1) % LESSON_ORDER.length];

export const STEPS = ['watch', 'ghost', 'own'];
export const STEP_SAID = { watch: 'Watch', ghost: 'With the bat', own: 'On your own' };
export const GHOST_BALLS = 4, OWN_BALLS = 6;
export const STARS = [6, 10, 14];                    // points out of 18 for one, two, three stars
const OWN = [[0, 0], [0.25, 0.02], [-0.2, -0.03], [0.1, 0.04], [-0.3, 0], [0.2, -0.02]];       // (m fuller or shorter, m across: your own six)
const HALF = { easy: 1.3, medium: 1, hard: 0.8 };    // (how wide the lane is at a level)
const DEAD = { exit: 11, launch: 9 };                // a block: off the bat no faster (m/s) and no higher (degrees) than this
const UP = { launch: 13, carry: 32, soon: 0.065 };   // over the top: at least this high (degrees) and this far (m); met this soon (s) after the bat's fastest at most
const GOOD = '#7dff8a', FAIR = '#ffd34d', POOR = '#ff9f43', BAD = '#ff8080';

export const starsFor = (points) => (points == null ? 0 : STARS.filter((n) => points >= n).length);
const wrap = (d) => ((d % 360) + 540) % 360 - 180;

// One being taught. It answers batting.js as a challenge at the machine does (challenges.js Challenge).
export class Lesson {
  // from: the step it starts with (a second go: straight to the bat that shows it); withBat: how many balls it shows it for
  constructor(id, { level = 'medium', best = null, from = 'watch', withBat = GHOST_BALLS } = {}) {
    this.id = LESSONS[id] ? id : 'straight';
    this.def = { ...LESSONS[this.id], group: 'bat', icon: 'bat', how: 'machine', unit: 'point', balls: OWN_BALLS };
    this.level = LEVELS.includes(level) ? level : 'medium';
    this.best = best;                    // (the most points you have had at this level, or null)
    this.step = STEPS.includes(from) ? from : 'watch';
    this.withBat = withBat; this.shown = 0;       // (how many you have played along with the bat)
    this.log = [];                       // your own six: { pts, m, way, time, middle, word: what was wrong with it }
    this.score = 0;
    this.passed = null; this._r = -1; this._x = this._y = this._z = 0;
  }
  get n() { return this.log.length; }
  get left() { return Math.max(0, OWN_BALLS - this.n); }
  get done() { return this.step === 'own' && !this.left; }
  // (which ball of how many, in the step you are at)
  get turn() { return this.step === 'own' ? { n: Math.min(this.n + 1, OWN_BALLS), of: OWN_BALLS } : { n: Math.min(this.shown + 1, this.withBat), of: this.withBat }; }
  get stars() { return starsFor(this.score); }
  get machine() { return true; }
  get mat() { return null; }
  get double() { return 1; }
  get medal() { return 0; }
  // The lane it should go down, on the grass (render/challengeMarks.js); a block has none.
  get gate() { const D = this.def; return D.soft ? null : { key: this.id, name: D.name.toUpperCase(), where: D.where, off: D.way.off, half: this.half, lane: true, short: D.ball.length > 8 }; }
  get half() { return this.def.way.half * HALF[this.level]; }

  // The machine's next ball (physics/bowlingMachine.js machineDelivery).
  settings() {
    const b = this.def.ball, own = this.step === 'own', [dl, dx] = own ? OWN[Math.min(this.n, OWN_BALLS - 1)] : OWN[0], D = CONFIG.difficulty;
    const quick = own ? (D[this.level] || D.medium).paceScale / D.medium.paceScale : 1;
    return { paceKmh: b.pace * quick, length: b.length + dl, line: b.line + dx, swing: 0, seam: 0, spinType: b.spin || 'none', spinAmount: b.turn || 0, release: 'over', variation: 0 };
  }
  tell() { return null; }        // (its cards are lessonPlay.js's)
  begin() { this.passed = null; this._r = -1; }
  watch(at, bounced, t) { return Challenge.prototype.watch.call(this, at, bounced, t); }

  // What came of a ball of yours: batting.js finish()'s, with read (timing.js: when, spot), launch (degrees), exit (m/s), off (degrees
  // the ball left the bat at). Returns what Challenge.ball does, and way, time, middle: whether each of the three was right.
  ball(f) {
    const r = this.marks(f), pts = r.way + r.time + r.middle, own = this.step === 'own';
    if (own) { this.log.push({ pts, m: pts, way: r.way, time: r.time, middle: r.middle, word: r.text }); this.score += pts; } else if (this.step === 'ghost') this.shown++;
    return { ...r, pts, mark: pts, medal: 0, text: pts === 3 ? 'Perfect' : r.text, color: pts === 3 ? GOOD : pts === 2 ? FAIR : pts ? POOR : BAD };
  }
  marks(f) {
    const D = this.def, R = f.read, out = { way: 0, time: 0, middle: 0, text: '' };
    if (!f.hit || f.wicket) { out.text = f.wicket ? 'Bowled!' : f.left ? 'Left alone' : 'Missed'; return out; }
    // (where it went: as it goes by its gate, or, not far enough for that, as it left the bat)
    const d = wrap((this.passed ? this.passed.off : f.off || 0) - D.way.off), off = Math.abs(d) <= this.half;
    const down = f.launch <= DEAD.launch, dead = f.exit <= DEAD.exit, up = f.launch >= UP.launch, far = f.carry >= UP.carry || this.step !== 'own';        // (with the bat, in slow motion, nobody hits it far)
    out.way = +(D.soft ? down && dead : D.loft ? off && up && far : off);
    // (a block: the bat only has to be there; a loft is met on the way up, when the bat has just been at its fastest at the ball)
    out.time = +(!!R && (D.soft ? R.when !== 'late' : R.when === 'time' || (!!D.loft && R.when === 'early' && R.late > -UP.soon)));
    out.middle = +(!!R && !f.edge && R.spot === 'middle');
    // The one word that helps most: the edge, then the timing, then the way, then where on the bat.
    out.text = f.edge ? 'Off the edge' : !out.time && R ? WHEN[R.when] || '' : !out.way ? (D.soft ? (dead ? 'In the air: face down over it' : 'Too hard: softer hands') : D.loft && off ? (up ? 'Up, but not far enough' : 'Get under it') : astray(D.way.off, d))
      : !out.middle && R ? `${SPOTS[R.spot] || 'Not quite the middle'}` : '';
    return out;
  }

  // A ball in one line, for the score display.
  said(r) { return this.step === 'own' ? (r.pts === 3 ? '3 of 3' : `${r.pts} of 3 · ${r.text}`) : r.pts === 3 ? 'That is it!' : r.text; }

  // At the end: the one thing to work on. What cost the most points, and the word for it.
  advice() {
    const L = this.log, lost = (k) => L.filter((b) => !b[k]).length, n = { time: lost('time'), way: lost('way'), middle: lost('middle') };
    const missed = L.filter((b) => b.word === 'Missed' || b.word === 'Left alone' || b.word === 'Bowled!').length;
    if (!L.length) return '';
    if (this.score >= 3 * OWN_BALLS - 1) return this.level === 'hard' ? 'There is nothing more to teach you here' : 'Time to try it a level up';
    if (missed * 2 >= L.length) return 'Watch it right on to the bat: play along with the see-through one again';
    const worst = Object.keys(n).reduce((a, k) => (n[k] > n[a] ? k : a)), often = (w) => L.filter((b) => b.word === w).length, most = Object.keys(TODO).reduce((a, w) => (often(w) > often(a) ? w : a));
    if (worst === 'time' && often(most)) return TODO[most];
    if (worst === 'way') return this.def.tell;
    return 'Eyes on the ball until it is on the bat: the middle will find it';
  }

  // How it stands, for the score display and the page at the end.
  view() {
    const s = this.stars;
    return { id: this.id, lesson: true, name: this.def.name, icon: 'bat', level: this.level, step: this.step, shown: this.shown, score: this.score, text: this.step === 'own' ? `${this.score} point${this.score === 1 ? '' : 's'}` : 'Practice', stars: s, goals: STARS, goal: s < 3 ? STARS[s] : null, turn: this.turn, medal: 0, n: this.n, balls: OWN_BALLS, left: this.left, log: this.log.slice() };
  }
}
const WHEN = { early: 'Too early: wait for it', late: 'Too late: start sooner', push: 'Swing right through it', line: 'Missed' };
const TODO = { [WHEN.late]: 'Mostly late: have the bat up before the ball is let go', [WHEN.early]: 'Mostly early: let the ball come all the way to you', [WHEN.push]: 'Do not push at it: a full swing, right through the ball' };
const SPOTS = { edge: 'Off the edge of the bat', toe: 'Low on the bat', low: 'Low on the bat', splice: 'High on the bat', high: 'High on the bat' };
// Which side of the lane it went: d, degrees further round to the off side than the middle of it.
function astray(off, d) {
  if (Math.abs(off) < 25) return d > 0 ? 'Too far to the off side' : 'Too far to the leg side';
  return (off > 0 ? d < 0 : d > 0) ? 'Too straight' : Math.abs(off) > 60 ? 'Too fine' : 'Too square';
}

// ---------------------------------------------------------------- the book
// { best: { 'cover:medium': 14, … }, done: n }: the most points you have had in each, level by level.
export const newLessons = () => ({ v: 1, done: 0, best: {} });
export function readLessons(raw) {
  const B = newLessons();
  if (!raw || typeof raw !== 'object') return B;
  if (Number.isInteger(raw.done) && raw.done > 0) B.done = raw.done;
  for (const id of LESSON_ORDER) for (const l of LEVELS) { const v = raw.best && raw.best[`${id}:${l}`]; if (Number.isFinite(v) && v >= 0) B.best[`${id}:${l}`] = Math.min(3 * OWN_BALLS, Math.round(v)); }
  return B;
}
export const lessonBest = (book, id, level) => book.best[`${id}:${level}`] ?? null;
// One is over: into the book. Returns { was, best, record, fresh (more stars than ever at this level: how many, or 0) }.
export function writeLesson(book, l) {
  const k = `${l.id}:${l.level}`, was = book.best[k] ?? null, s = starsFor(l.score);
  book.done++;
  if (was == null || l.score > was) book.best[k] = l.score;
  return { was, best: book.best[k], record: l.score > (was ?? 0), fresh: s > starsFor(was) ? s : 0 };
}
export const starCount = (book, level) => LESSON_ORDER.reduce((n, id) => n + starsFor(lessonBest(book, id, level)), 0);
// The lesson to take next at a level: the first without a star, else the one with the fewest.
export const lessonToTake = (book, level) => LESSON_ORDER.reduce((a, id) => (starsFor(lessonBest(book, id, level)) < starsFor(lessonBest(book, a, level)) ? id : a));
export { GATE };
