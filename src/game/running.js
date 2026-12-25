// Running between the wickets + run-outs. Pure JS.
//
// Progress `p` counts runs: 0 = both batters in their ground at the start,
// 1.0 = one completed run, and so on. A run is only attempted when someone
// calls it (the player with a button, or the AI); the batters stop at the end
// of each run and wait for the next call. They can be sent back mid-run and
// can dive for the line. A throw that reaches an end while a run is still in
// progress runs out the batter heading for that end.
import { CONFIG } from '../config.js';
import { PITCH } from '../physics/pitch.js';
import { hypot2 } from '../physics/math.js';

const CREASE_TO_CREASE = PITCH.length - 2 * PITCH.poppingOffset;     // 17.68 m
const Z_BAT = -PITCH.poppingOffset + 0.35, Z_BOWL = PITCH.bowlingStumpsZ + PITCH.poppingOffset - 0.35;
const F_GETUP = (r) => r.cfg.field.getUp;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// (The first run, getting going and all, takes F.runFirst: Runs.pace. This much quicker, all the way, than its ups and downs would make it.)
const START = (() => { let s = 0; for (let i = 0; i < 1000; i++) s += 0.001 / (0.55 + 0.9 * ss(0, 0.35, (i + 0.5) / 1000)); return s; })();

// Lanes either side of the pitch, and how wide of the player's head a runner passes.
const LANE = 0.85;
export const STILL = 0.6;           // s
const ROUND = 0.3;           // s
const LIE = 0.3;             // s a diver lies where he stopped before he starts to get up (then CONFIG.field.getUp - LIE to get up)
const DIVE_PUSH = 20;        // m/s^2: the push into a dive, up to the dive's speed
export const RUNNER_CLEAR = 1.4;

export class Runs {
  constructor(cfg = CONFIG) {
    this.cfg = cfg;
    // The player's head on the ground {x, z, r, striker}: nobody runs within r
    // of it. striker: the player is the striker (his runner is his own body,
    // and the non-striker takes the lane on the far side of him).
    this.keepOut = null;
    this.reset();
  }

  reset() {
    this.active = false;     // a ball is in play and runs may be taken
    this.p = 0;
    this.target = 0;
    this.rate = 0;           // d(p)/dt this frame (signed)
    this.diving = false;     // in the air / sliding for the line
    this.diveT = 0;          // s since the dive was launched
    this.diveV = 0;          // m/s along the pitch during the dive
    this.diveHeld = false;   // the dive button is down: dive as soon as the crease is in range
    this.diveWanted = false; // (a tap) dive when in range on this run
    this.diveWho = null;     // 'striker' | 'nonStriker': which batter is diving
    this.diveEnd = null;     // the end to dive for ('batting' | 'bowling'); null = the striker's
    this.down = 0;           // s left on the ground after a dive
    this.rest = 0;           // s since the diver came to rest
    this.stay = false;       // stay down for now (the third umpire is looking at it): set by the controller
    this.safe = false;       // the run in progress was judged safe (makeGround): it is being finished off
    this.diveStarted = false;// set on the frame a dive launches (cleared by whoever reads it)
    this.t0 = 0;
    this.sStart = { x: -0.4, z: -1.1 };
    this.nStart = { x: -1.35, z: -18.75 };
    this.side = -1;
    this.calls = 0;          // times they have been told to go, or to go back (the drawing: a new way to go)
    this.fresh = true;       // this run is from a standing start: the first of the ball, or one called when they had come to rest (STILL s after the last)
    this.round = 0;          // s until they are off: they had run through, no other to come, and have to pull up and turn round first
    this.idle = 0;           // s since the last run was done
    this.again = 0;          // will they run another when this one is done? 0 no, 1 they may (yours to call), 2 yes (set by the controller, for the drawing)
    this.due = Infinity;     // s until the throw that is coming in gets to the stumps (the same)
    this.closed = false;     // ball dead: no more calls
    this.boundary = false;   // closed by a boundary
    this.official = null;    // { completed, crossed } as they stood when the ball went dead
  }

  begin(t, strikerStart = null, nonStrikerStart = null) {
    this.reset();
    this.active = true;
    this.t0 = t;
    if (strikerStart) this.sStart = { x: strikerStart.x, z: strikerStart.z };
    if (nonStrikerStart) this.nStart = { x: nonStrikerStart.x, z: nonStrikerStart.z };
    this.pickSide();
  }

  get running() { return this.active && Math.abs(this.p - this.target) > 1e-6; }
  get completed() { return Math.floor(this.p + 1e-6); }
  get goingBack() { return this.target < this.p - 1e-6; }
  // Fraction of the current run still to go (0 when standing in the crease).
  get remaining() { return this.running ? Math.abs(this.target - this.p) : 0; }

  // Call a run. Only possible when the batters are in their ground.
  call() {
    if (!this.active || this.closed || this.running || this.down > 0.3) return false;   // still getting up
    this.target = this.completed + 1; this.calls++; this.pickSide();
    const thru = this.completed > 0 && this.again === 0;
    this.fresh = this.completed === 0 || thru || this.idle > STILL;
    this.round = thru ? ROUND * Math.min(1, Math.max(0, (STILL + 0.3 - this.idle) / 0.4)) : 0;
    this.diving = false; this.diveWanted = false; this.down = 0;
    return true;
  }

  // Which side of the pitch the non-striker runs down (1: +x), for this run.
  pickSide() { const ko = this.keepOut; this.side = ko && ko.striker ? (ko.x > 0 ? -1 : 1) : this.nStart.x > 0 ? 1 : -1; }

  // Send them back (mid-run only).
  turnBack() {
    if (!this.running || this.goingBack) return false;
    this.target = Math.floor(this.p + 1e-6); this.calls++;
    this.diving = false; this.diveWanted = false;
    return true;
  }

  // Dive for the line. Hold the button (diveHeld) or tap it (dive()): the
  // batter launches full length, bat stretched out in front, as soon as the
  // crease is within range, slides in, and then needs a moment to get up.
  dive() {
    if (!this.running || this.diving) return false;
    this.diveWanted = true;
    return true;
  }

  // The ball is dead. The score is fixed as it stands (`official`), but the
  // batters do not freeze where they are: one who is nearly home finishes the
  // run, anyone else trots back to the crease he left, a diver gets up. `stop`
  // (a run-out) leaves them standing where they are.
  // `boundary`: the ball has gone for four or six; they pull up at once and
  // walk back to the crease they left (unless all but home). `to`: the run
  // in progress counts all the same (overthrows to the rope, crossed when the
  // throw was made): they finish it.
  close({ stop = false, boundary = false, to = null, short = null } = {}) {
    if (this.closed) return;
    this.closed = true;
    this.boundary = boundary;
    this.official = { completed: this.completed, crossed: this.crossed };
    this.diveWanted = false; this.diveHeld = false;
    // Run out in the middle of a dive (`short`: m short when the wicket was
    // broken): the slide carries him on only a little, so he comes to rest
    // short of the line as given, not across it.
    if (this.diving && short != null && short > 0) {
      const more = Math.max(0, short - 0.3) * 0.4 / CREASE_TO_CREASE;
      this.target = this.p + Math.sign(this.target - this.p) * Math.min(this.remaining, more);
      return;
    }
    if (!this.running || this.diving) return;
    if (to != null && !this.goingBack && Math.ceil(this.p - 1e-6) === to) { this.target = to; return; }
    if (stop) this.target = this.p;
    else if (this.remaining > (boundary ? 0.12 : 0.3) && !this.goingBack) this.target = Math.floor(this.p + 1e-6);
  }

  // The throw has arrived and the batters were home (or near enough to be
  // given in): the run counts. They are not moved: they run (or slide) the
  // last of it as they were going. Returns the runs completed, this one included.
  makeGround() {
    const runs = this.running ? Math.round(this.target) : this.completed;
    if (this.running) this.safe = true;
    this.closed = true; this.boundary = false;
    this.diveWanted = false; this.diveHeld = false;
    this.official = { completed: runs, crossed: runs % 2 === 1 };
    return runs;
  }

  update(dt) {
    if (!this.active) { this.rate = 0; return; }
    const F = this.cfg.field;
    const prev = this.p;
    if (this.down > 0 && !this.running) {
      this.rest += dt;
      // (lying where he landed while the third umpire looks at it; then up)
      if (!(this.stay && this.down >= F.getUp - LIE)) this.down = Math.max(0, this.down - dt);
    }
    if (!this.running) this.idle += dt;
    else {
      this.idle = 0;
      let rate = this.pace(this.p);
      if (this.round > 0) { this.round -= dt; rate = 0; }
      const left = this.remaining * CREASE_TO_CREASE;
      if (!this.diving && !this.closed && (this.diveHeld || this.diveWanted) && left <= F.diveFrom && left > 0.4) {
        this.diving = true; this.diveStarted = true; this.diveT = 0;
        this.diveV = rate * CREASE_TO_CREASE;                 // (leaves the ground at the speed he was running: no jump in speed)
        const end = this.diveEnd || (this.headingTo('bowling') === 'striker' ? 'bowling' : 'batting');
        this.diveWho = this.headingTo(end);
      }
      if (this.diving) {
        this.diveT += dt;
        if (this.diveT > 0.3) this.diveV = Math.max(2.5, this.diveV - F.diveSlide * dt);    // down and sliding
        else if (this.diveV < F.diveSpeed) this.diveV = Math.min(F.diveSpeed, this.diveV + DIVE_PUSH * dt);   // the push off the ground
        rate = this.diveV / CREASE_TO_CREASE;
      }
      const d = this.target - this.p;
      const step = Math.min(Math.abs(d), rate * dt);
      this.p += Math.sign(d) * step;
      if (Math.abs(this.target - this.p) < 1e-6) {
        this.p = this.target;
        if (this.diving) { this.down = F.getUp; this.rest = 0; }
        this.diving = false; this.diveWanted = false;
      }
    }
    this.rate = dt > 0 ? (this.p - prev) / dt : 0;
  }

  // Runs a second at p on the way they are going now (a dive apart).
  pace(p) {
    const F = this.cfg.field, q = p - (this.target - 1), fresh = this.fresh && !this.goingBack && q < 1;
    let rate = 1 / (fresh ? F.runFirst : F.runNext);
    if (fresh) rate *= START * (0.55 + 0.9 * ss(0, 0.35, q));            // getting going from a standing start (and F.runFirst s for the whole of it)
    if (this.closed && !this.safe) rate *= this.boundary ? 0.4 : 0.6;   // ball dead: easing up (walking, after a boundary)
    return rate;
  }
  // s until they are where they are going, at that pace (0: there).
  get timeLeft() {
    if (!this.running) return 0;
    let p = this.p, t = Math.max(0, this.round);
    if (this.fresh && !this.goingBack) for (const to = this.target - 0.65; p < to - 1e-9;) { const d = Math.min(0.035, to - p); t += d / this.pace(p + d / 2); p += d; }
    return t + Math.abs(this.target - p) / this.pace(p);
  }

  // Metres short of the popping crease for the batter heading to either end
  // (both are equally far from their ground at any moment). <= 0: in.
  shortBy() {
    if (!this.running) return 0;
    const F = this.cfg.field;
    const reach = this.diving ? 1.0 + (F.batDive - 1.0) * ss(0.05, 0.3, this.diveT) : 1.0;   // bat (and body) stretched for the line
    return this.remaining * CREASE_TO_CREASE - reach;
  }

  // Who is heading for `end` ('batting' | 'bowling') right now?
  // Returns 'striker' | 'nonStriker' (as they were at the start of the ball).
  headingTo(end) {
    const k = Math.floor(this.p + 1e-6);
    const forward = !this.goingBack;
    // On an even run index the striker runs batting -> bowling.
    const strikerTo = (k % 2 === 0) === forward ? 'bowling' : 'batting';
    return strikerTo === end ? 'striker' : 'nonStriker';
  }

  // The x each batter runs along: the non-striker down the side of the pitch he
  // starts on (when the player is the striker: the far side of him, wide of him),
  // the striker down the other; an AI runner's lane passes the player wide.
  lane(striker) {
    const ko = this.keepOut, side = striker ? -this.side : this.side;
    let lane = side * LANE;
    if (!ko || (striker && ko.striker)) return lane;
    const r = ko.r ?? RUNNER_CLEAR;
    if (ko.striker) return side > 0 ? Math.max(LANE, ko.x + r) : Math.min(-LANE, ko.x - r);
    if (Math.abs(lane - ko.x) < r) lane = ko.x + (lane - ko.x >= 0 ? r : -r);
    return lane;
  }

  // Have the batters swapped ends (odd number of completed runs)?
  get crossed() { return this.completed % 2 === 1; }

  // Render state for one batter.
  state(striker) {
    const p = Math.max(0, this.p);
    let leg = Math.floor(p + 1e-6), f = p - leg;
    if (f < 1e-6 && this.rate < 0 && leg > 0) { leg -= 1; f = 1; }
    const fromBat = striker ? leg % 2 === 0 : leg % 2 === 1;
    const z0 = fromBat ? Z_BAT : Z_BOWL, z1 = fromBat ? Z_BOWL : Z_BAT;
    const lane = this.lane(striker);
    const start = striker ? this.sStart : this.nStart;
    let x = lane, z = z0 + (z1 - z0) * f;
    if (leg === 0) { x = intoLane(start.x, lane, f); z = start.z + (z1 - start.z) * f; }
    const ko = striker && this.keepOut && this.keepOut.striker ? null : this.keepOut, at = pushOut(ko, lane, x, z, { x, z });
    const moving = Math.abs(this.rate) > 1e-4;
    const dir = Math.sign(z1 - z0) * (this.rate < 0 ? -1 : 1);
    // The dive (and the moment on the ground after it) belongs to one batter.
    const mine = (striker ? 'striker' : 'nonStriker') === this.diveWho;
    // dive: { t: s since the launch, down: s since he came to rest (0: still moving), up: 0..1 getting up }
    const G = F_GETUP(this);
    const dive = mine && this.diving ? { t: this.diveT, down: 0, up: 0 }
      : mine && this.down > 0 ? { t: this.diveT, down: Math.max(1e-3, this.rest), up: Math.min(1, Math.max(0, (G - this.down - LIE) / Math.max(1e-3, G - LIE))) } : null;
    const heading = (dive && !this.diving ? this.diveDir : dir) >= 0 ? 0 : Math.PI;
    if (this.diving) this.diveDir = dir;
    // (for the drawing, render/runMotion.js: the crease he is off to and how long he has, `len` m a run for him, `short` m of
    // the line there, and the lane he goes along: from x0, z0 on his first run; easy: the ball is dead and it no longer counts)
    const run = this.running, from = leg === 0 ? start.z : z0;
    return { x: at.x, z: at.z, speed: Math.abs(this.rate) * CREASE_TO_CREASE, heading, moving, diving: !!dive, dive, f,
      run, end: this.goingBack ? z0 : z1, len: Math.abs(z1 - from), left: this.timeLeft, short: this.shortBy(), lane, first: leg === 0, x0: start.x, z0: start.z,
      ko, calls: this.calls, again: this.closed ? 0 : this.again, due: this.closed ? Infinity : this.due, back: this.goingBack, easy: this.closed && !this.safe };
  }
}

// Out of where he starts (x0) into his lane, f of the way through his first run: the further it is, the longer he takes.
export const intoLane = (x0, lane, f) => x0 + (lane - x0) * ss(0, Math.min(0.75, Math.max(0.25, 0.3 * Math.abs(lane - x0))), f);

// Never through the player (ko: { x, z, r }, or null): x, z pushed out to the edge of his space, into `out`.
export function pushOut(ko, lane, x, z, out) {
  out.x = x; out.z = z;
  if (!ko) return out;
  const dx = x - ko.x, dz = z - ko.z, d = hypot2(dx, dz), r = ko.r ?? RUNNER_CLEAR;
  if (d < r) {
    const ux = d > 1e-6 ? dx / d : (lane >= ko.x ? 1 : -1), uz = d > 1e-6 ? dz / d : 0;
    out.x = ko.x + ux * r; out.z = ko.z + uz * r;
  }
  return out;
}

// AI calling: how many runs to attempt given an estimate of when the ball
// will be back at the stumps (seconds after the hit). `boldness` 0..1 trims
// the safety margin (and adds misjudgement).
export function planRuns(estReturn, boldness = 0.4, rng = Math.random, cfg = CONFIG) {
  const F = cfg.field;
  const noise = (rng() + rng() - 1) * F.runMisjudge * (0.4 + boldness);
  const margin = F.runSafetyMargin + 0.55 * (1 - boldness) - 0.25 * boldness;
  let n = 0;
  while (n < 3 && 0.3 + F.runFirst + n * F.runNext + margin <= estReturn + noise) n++;
  return n;
}

// Their batters running, and somebody with the ball in his hand or on its way in (th: fielding.js's throw): 'back' while they still can, seeing that
// they will not get there; 'dive' when it is touch and go (upright, bat out in front, he is in 0.14 s before he is over the line); else null.
export function underThrow(runs, t, th) {
  const late = t + runs.timeLeft - th.tArrive;
  if (!runs.goingBack && runs.remaining > 0.62 && late > 0.2) return 'back';
  return th.released && late > -0.05 ? 'dive' : null;
}

// More runs off a ball that has got away again (an overthrow): `est` s from
// now until it should be back at the stumps. The run in progress is finished
// first; each further run is called from the crease. Returns how many more to
// call (0..3). A ball nobody will reach before the rope (Infinity): two.
export function planMoreRuns(est, runs = null, boldness = 0.4, rng = Math.random, cfg = CONFIG) {
  const F = cfg.field;
  if (est === Infinity) return 2;
  if (!(est > 0)) return 0;
  const noise = (rng() + rng() - 1) * F.runMisjudge * (0.4 + boldness);
  const margin = F.runSafetyMargin + 0.55 * (1 - boldness) - 0.25 * boldness;
  const running = runs && runs.running;
  const finish = running ? runs.timeLeft : 0;
  const first = running || (runs && runs.completed > 0 && runs.idle <= STILL) ? F.runNext : F.runFirst;
  let n = 0;
  while (n < 3 && finish + 0.25 + first + n * F.runNext + margin <= est + noise) n++;
  return n;
}
