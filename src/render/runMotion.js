// How a run is run: where a batter is drawn between the wickets, and how he goes, on top of the run
// the game has (src/game/running.js).
//
// The game's runner goes from crease to crease at one speed and turns there in no time: the run-outs
// are judged by that, and it stays as it is. The one you see has a body. He gets going, brakes, turns
// and pushes off no harder than a batter in pads does, and he is where the run has him when it
// matters: the toe of his bat is where the game's reach is, so it crosses the line in the moment the
// game says he has made his ground.
//
//   thru   no other run to come: over the line bat first, pulled up in the strides after it, round
//   turn   another is on: down low and side on short of the line, the bat run in over it, and off again
//   may    it is up to you: the same, ready to go again; not called, he straightens up and walks in ('in')
//   home   sent back: to the end he came from, by the same turn out on the pitch
//   easy   the ball is dead: he pulls up in his own time and trots back
//   out    run out: he runs on a few strides and stops
//
// Pure JS: render/people.js drives it, BatterActor.updateRunning (actors.js) poses it.
import { PITCH } from '../physics/pitch.js';
import { pushOut, intoLane } from '../game/running.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const keys = (K, x) => { if (x <= K[0][0]) return K[0][1]; for (let i = 1; i < K.length; i++) if (x < K[i][0]) { const a = K[i - 1], b = K[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); } return K[K.length - 1][1]; };
const TAU = Math.PI * 2;

export const RUN = {
  push: 9.5, top: 11, ease: 4,                    // getting going: dv/dt = push * (1 - v / top); m/s^2 he slows down at to keep to the run
  most: 8.6, flatOut: 10.8, hard: 3.5,            // m/s: the fastest he goes to be where the run has him, and with a throw coming in; how much harder he goes then, at most
  brake: { thru: 5.5, home: 7, may: 12, turn: 12.5, in: 2.5, easy: 4.5, out: 4.5, rest: 5, dive: 5 },     // m/s^2
  past: { thru: 1.9, home: 0.5, may: -1.2, turn: -1.4, in: 0.25, easy: 0.2, out: 1.0 },   // m past the end of the run (0.35 m inside the line) that he pulls up
  late: 0.09,                                     // s: running through, he is this much behind the run's own time: it is the bat, out ahead of him, that is there in time
  reach: 1.36, near: 1.28,                        // m the toe of the bat is ahead of his hips, at most and at least, run in along the turf (never nearer the line than the run allows)
  hold: 0.4, rise: 0.6, walk: 1.6,                // s he stays down looking for another, and takes to straighten up out of it; m/s he walks in
  turnIn: 0.62, turnOut: 0.5,                     // s before he stops that the turn begins, and after he sets off that it is over
  hear: 0.07,                                     // s before a call he did not expect moves him
};
// The way he faces through a turn (share of the half turn, always round to his left: the bat is in his right hand, out to the line).
const ROUND = [[-0.52, 0], [-0.38, 0.04], [-0.25, 0.15], [-0.15, 0.29], [0, 0.5], [0.1, 0.65], [0.2, 0.81], [0.3, 0.93], [0.42, 1]];
const MID = PITCH.centerZ;
const lineAt = (dir) => (dir > 0 ? -PITCH.poppingOffset : PITCH.bowlingStumpsZ + PITCH.poppingOffset);     // the popping crease at the end he runs toward

export class RunMotion {
  constructor() {
    this.on = false;
    this.x = 0; this.z = 0; this.v = 0; this.acc = 0; this.heading = 0; this.speed = 0;
    this.px = 0; this.pz = 0;                      // where he is drawn (x, z: never through you)
    this.dir = 1; this.end = null; this.calls = 0; this.kind = 'rest'; this.locked = false; this.back = false; this.wait = 0; this.goal = 0; this.pace = 6.3;
    this.turning = false; this.spun = false; this.u = 1; this.c = 0; this.held = 0; this.up = 0; this.stop = 0; this.ts = 9; this.lx = 0;
    this.bat = 0; this.trail = 0; this.toe = 0; this.short = 9; this.gone = false; this.diving = false; this.off = 0; this.tread = 0;
    this._at = { x: 0, z: 0 };
  }
  // Something else had him up to now: from where he is, as fast as he was going down the pitch (v, along z).
  begin(x, z, v, heading, s) {
    this.on = true; this.x = this.px = x; this.z = this.pz = z; this.v = v; this.speed = Math.abs(v); this.acc = 0; this.heading = heading;
    this.calls = s.calls - (s.run ? 1 : 0); this.end = null; this.kind = 'rest'; this.locked = false; this.back = false; this.wait = s.first ? 1 : 0;
    this.dir = z > MID ? 1 : -1; this.goal = z;
    this.turning = this.spun = false; this.c = 0; this.held = 0; this.up = 0; this.ts = 9;
    this.bat = this.trail = 0; this.short = 9; this.gone = false; this.diving = false; this.off = 0; this.tread = 0;
  }
  // Still busy with the run: at a run, the bat on its way in, or down in the turn (render/crew.js waits for it).
  get busy() { return this.on && !this.diving && (this.speed > 2 || this.bat > 0.2 || (this.turning && this.up < 0.6)); }

  // One frame. s: Runs.state() for this batter.
  step(dt, s) {
    if (s.dive) return this.slide(dt, s);
    if (this.diving) { this.diving = false; this.z = s.z; this.v = 0; this.kind = 'rest'; this.dir = this.z > MID ? 1 : -1; if (s.run) this.end = null; }
    // Told to go, or to go back (or the ball is dead and he turns for home): the expected at once, the rest when he has heard it.
    // (Called and sent back at once, it can all be over before he has: then he is to be where that left him.)
    if (s.calls !== this.calls || (s.run && s.end !== this.end)) {
      this.wait += dt;
      if ((this.kind === 'turn' && s.run) || this.wait > RUN.hear) this.go(s);
    } else this.wait = 0;
    const was = this.v;
    if (this.kind === 'in' && this.ts === 0 && this.speed < 0.05) this.kind = 'rest';
    if (this.kind === 'rest') this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), RUN.brake.rest * dt);
    else this.v += this.dir * this.push(dt, s) * dt;
    this.z += (was + this.v) / 2 * dt;
    this.acc = dt > 0 ? (this.v - was) / dt : 0;
    this.speed = Math.abs(this.v);
    this.clock(dt);
    this.face(dt);
    this.lane(dt, s);
    this.ground(dt, s);
    return this;
  }
  // A dive is the game's own, where the game has him (what he was ahead or behind goes in the first of it).
  slide(dt, s) {
    if (!this.diving) { this.diving = true; this.off = this.z - s.z; this.turning = false; this.bat = this.trail = 0; this.kind = 'dive'; }
    this.off *= Math.exp(-dt / 0.12);
    const z = s.z + this.off;
    this.v = dt > 0 ? (z - this.z) / dt : 0; this.z = z; this.acc = 0; this.speed = s.speed; this.heading = s.heading;
    this.calls = s.calls; this.end = s.end; this.tread = 0; this.ts = 9;
    this.lane(dt, s);
    return this;
  }

  // Off to s.end (the run over already: to the end it left him at).
  go(s) {
    const end = s.run ? s.end : s.z > MID ? lineAt(1) + 0.35 : lineAt(-1) - 0.35, dir = end > MID ? 1 : -1, w = dir * this.v;
    this.back = !s.run || s.back; this.calls = s.calls; this.end = end; this.wait = 0; this.short = 9; this.gone = false; this.pace = s.len / 2.9;
    // (sent back at a run: the same turn, out on the pitch)
    if (dir !== this.dir && w < -2 && !this.turning && !s.easy) {
      this.turning = this.spun = true; this.u = -dir; this.c = -Math.max(0.52, -w / RUN.brake.turn); this.stop = this.z - dir * w * w / (2 * RUN.brake.turn); this.held = 0; this.up = 0; this.lx = this.x;
    } else if (this.turning && (this.up > 0 || dir === this.u)) this.turning = false;      // (called while he was straightening up: from where he is)
    this.dir = dir; this.kind = !this.back ? 'thru' : s.easy ? 'easy' : 'home'; this.locked = false;
  }

  // What he has left to do, and how hard: m/s^2 along his way (this.dir).
  push(dt, s) {
    const dir = this.dir, w = dir * this.v, R = RUN, live = s.run && s.calls === this.calls;
    if (live) {
      if (s.speed > 0.5) this.pace = Math.max(s.speed * s.len / 17.68, 1.5);
      if (!this.locked) this.kind = this.back ? (s.easy ? 'easy' : 'home') : s.again === 2 ? 'turn' : s.again === 1 ? 'may' : 'thru';
    }
    // (a throw on its way in: he runs it right through, however he is getting home)
    const rush = s.due < 3 && s.calls === this.calls && (this.kind === 'thru' || this.kind === 'home');
    const B0 = R.brake[rush ? 'turn' : this.kind], past = rush ? clamp(w * w / (2 * B0) - 1.6, R.past.thru, 2.4) : R.past[this.kind], p = this.pace;
    this.goal = this.end + dir * past;
    // Run out (or the ball dead) well short of it: a few strides more, and he has stopped.
    if (!s.run && s.easy && this.kind !== 'easy' && this.kind !== 'out' && dir * (this.goal - this.z) > w * w / 9 + 0.5) { this.kind = 'out'; this.turning = false; }
    if (this.kind === 'out') this.goal = this.z + dir * w * w / (2 * R.brake.out);
    // (already in his ground when he is told to stay: he pulls up where he is)
    if (this.back && dir * (this.z - this.end) > -0.1) this.goal = Math.max(dir * this.goal, dir * this.z) * dir;
    const D = dir * (this.goal - this.z), k = this.effort(w, s), Bk = (this.kind === 'easy' || this.kind === 'in' ? B0 : R.brake.turn) * k;
    if (w < -1e-3) { this.ts = 9; return Math.min(Bk, -w / Math.max(dt, 1e-3)); }               // (still going the other way)
    if (D <= 1e-3) { this.ts = 0; return -Math.min(Bk, w / Math.max(dt, 1e-3)); }
    // braking: exactly what stops him there
    const need = w * w / (2 * D);
    if (need >= B0 * 0.98) { this.locked = true; this.ts = 2 * D / Math.max(w, 1e-3); return -Math.min(need, 3 * B0); }
    // the time he has: the run's own to the end of it, and the rest of the pulling up after that
    const T = live ? s.left + (past < 0 ? 0 : past / p + p / (2 * B0) + (this.kind === 'thru' ? R.late : 0)) : 0, easy = this.kind === 'easy' || this.kind === 'in';
    const V = easy ? (this.kind === 'in' ? R.walk : p) : this.cruise(D, w, T, B0, k), a = clamp((V - w) / Math.max(dt, 1 / 120), -R.ease, R.push * k * (easy ? 0.4 : 1) * (1 - w / (R.top * Math.sqrt(k))));
    const brk = V * V / (2 * B0);
    this.ts = D > brk ? (D - brk) / Math.max(1, (V + w) / 2) + V / B0 : V / B0;
    if (this.ts < 0.75 && (this.kind === 'turn' || this.kind === 'may')) this.locked = true;
    return a;
  }
  // The least speed that gets him D m on, stopped, in T s (from w; braking at B): his top speed if none does, next to none if he
  // is too far ahead as it is (he slows down for a run at no more than `ease` m/s^2).
  cruise(D, w, T, B, k = 1) {
    const P = RUN.push * k, M = RUN.top * Math.sqrt(k), most = Math.min(RUN.most * Math.sqrt(k), RUN.flatOut);
    if (!(T > 0)) return Math.min(most, Math.max(2.2, Math.sqrt(2 * B * D)));
    const E = RUN.ease; let lo = 0.3, hi = most, got = 0;
    for (let i = 0; i < 18; i++) {
      const V = (lo + hi) / 2;
      const up = V > w, ta = up ? -(M / P) * Math.log((M - V) / (M - Math.max(0, w))) : (w - V) / E, sa = up ? M * ta - (V - w) * M / P : (w * w - V * V) / (2 * E);
      const tc = T - ta - V / B, d = sa + V * V / (2 * B) + V * tc;
      if (tc < 0 || d > D) hi = V; else { lo = V; got = d; }
    }
    if (got > 0) return got >= D - 0.03 ? lo : most;
    return w > 1 && (D - w * w / (2 * B)) / w + w / B < T - 0.12 ? lo : most;
  }
  // How much harder than he likes he has to go (1: not at all) for the bat to be over the line, as the
  // game says it will be, before the throw that is coming in.
  effort(w, s) {
    if (s.calls !== this.calls || !(s.due < 3) || (!s.run && this.kind !== 'home' && this.kind !== 'thru')) return 1;
    const by = s.due - 0.05, d = this.dir * (lineAt(this.dir) - this.z) - RUN.reach + 0.06;
    if (d <= 0 || s.left - 0.16 > by || this.takes(d, w, 1) <= by) return 1;      // (there already; out by the game's reckoning too; in time as it is)
    let lo = 1, hi = RUN.hard;
    for (let i = 0; i < 6; i++) { const k = (lo + hi) / 2; if (this.takes(d, w, k) <= by) hi = k; else lo = k; }
    return hi;
  }
  // s to get d m on from w m/s, going k times as hard.
  takes(d, w, k) {
    const q = Math.sqrt(k), top = RUN.top * q, most = Math.min(RUN.most * q, RUN.flatOut); let t = 0;
    if (w < 0) { const b = RUN.brake.turn * k; t = -w / b; d += w * w / (2 * b); w = 0; }
    for (; d > 0 && t < 4; t += 0.04) { d -= w * 0.04; w = Math.min(most, w + RUN.push * k * (1 - w / top) * 0.04); }
    return t;
  }
  // How fast he will be going s seconds from now, pulling up as he plans to (the strides are timed by it).
  speedIn(s) { const b = this.speed / RUN.brake[this.kind], w = this.ts - s; return w <= 0 ? 0 : w >= b ? this.speed : this.speed * w / b; }

  // The turn's own clock, s from the moment he stands still (negative: braking into it).
  clock(dt) {
    const w = this.dir * this.v;
    if (!this.turning) {
      if ((this.kind === 'turn' || this.kind === 'may') && this.ts < RUN.turnIn && w > 1.5) {
        this.turning = true; this.spun = false; this.u = this.dir; this.c = -this.ts; this.stop = this.goal; this.held = 0; this.up = 0; this.lx = this.x;
      } else return;
    }
    if (this.dir === this.u) {                          // running in, or down at the line looking for another
      if (this.c < 0) this.c = Math.min(0, this.c + clamp(-this.ts - this.c, 0.3 * dt, 2.2 * dt));
      if (this.up > 0 || w < 0.05) {
        this.c = 0; this.held += dt;
        if (this.held > RUN.hold) { if (this.kind !== 'in') { this.kind = 'in'; this.ts = 1; } this.up = Math.min(1, this.up + dt / RUN.rise); if (this.up >= 1) this.turning = false; }
      }
    } else if (w < 0) {                                 // called (or sent back) before he has stopped: harder
      this.c = Math.min(0, this.c + clamp(w / RUN.brake.turn - this.c, 0.3 * dt, 2.2 * dt));
    } else {                                            // and away
      this.c = Math.max(0, this.c) + dt;
      if (this.c > RUN.turnOut) this.turning = false;
    }
  }
  // Which way he faces (rad, about +Y; 0 = +z).
  face(dt) {
    const was = this.heading;
    if (this.turning) this.heading = (this.u > 0 ? 0 : Math.PI) + Math.PI * (this.up > 0 ? 0.5 - 0.5 * ss(0.05, 0.95, this.up) : keys(ROUND, this.c));
    else {
      // the way he goes; standing, back up the pitch
      const w = this.speed, go = this.kind !== 'rest' && (w > 1.2 || (!this.back && this.kind !== 'out' && this.ts > 0.3)), to = (go ? (w > 1.2 ? this.v : this.dir) : MID - this.z) > 0 ? 0 : Math.PI;
      let d = (to - this.heading) % TAU; if (d > Math.PI) d -= TAU; else if (d <= -Math.PI) d += TAU;
      if (Math.abs(Math.abs(d) - Math.PI) < 0.02) d = Math.PI;                // (right round: to his left, as in a turn)
      const rate = (go ? 7 : 3.6) * dt;
      this.heading += clamp(d, -rate, rate);
    }
    this.tread = dt > 0 && this.speed < 1 ? Math.abs(this.heading - was) / dt : 0;
    if (this.heading > Math.PI) this.heading -= TAU; else if (this.heading <= -Math.PI) this.heading += TAU;
  }
  // The bat along the turf: how much of it (0: carried), and where its toe is. trail: how much it still points back there
  // (away from the line his hand comes in first and the bat after it, up off the turf behind him).
  ground(dt, s) {
    const dir = this.turning ? this.u : this.dir, line = lineAt(dir);
    const live = s.run && s.calls === this.calls && !this.spun && dir === this.dir, inBy = dir * (this.pz - line);
    // (how short of it the bat is: as the game has it, or what his own arm can make of it when he is behind that)
    this.short = Math.max(live ? s.short : -9, -inBy - RUN.reach);
    let w = this.bat, v = this.trail;
    if (this.turning && this.spun) {                        // (sent back: down on it for his balance, where he is)
      const on = ss(-0.42, -0.2, this.c), to = (x, y, up, off) => x + clamp(y - x, -dt / off, dt / up);
      this.bat = to(w, on * (1 - ss(0.05, 0.27, this.c)), 0.05, 0.12); this.trail = to(v, on * (1 - ss(0.12, 0.5, this.c)), 0.05, 0.2);
      this.toe = this.pz + this.u * Math.min(this.u * (this.stop - this.pz) + 1.3, RUN.reach);
      return;
    }
    // (run in: its toe where the run says his reach is, and on along the turf until he is in himself; from then on it is left
    // where it lay, and comes up)
    const down = 1 - ss(0.8, 2.2, this.short), run = !s.easy && (this.kind === 'thru' || this.kind === 'home') && !this.gone && this.speed > 1.5;
    if (down > 0 && (this.turning ? this.dir === this.u && !this.up : run)) {
      w = Math.max(Math.min(w, down), Math.min(down, w + dt / 0.12));
      const D = dir * (line - this.pz); this.toe = this.pz + dir * clamp(D - this.short, Math.min(RUN.near, D - 0.4 * this.short), RUN.reach);
      if (run && this.short < -0.35 && inBy > -0.05) this.gone = true;
      v = w;
    } else if (this.turning) {
      w = Math.min(w, 1 - (this.up ? ss(0.45, 1, this.up) * ss(-0.3, 0.1, inBy) : ss(0.05, 0.27, this.c)));
      v = Math.min(v, 1 - (this.up ? ss(0.45, 1, this.up) * ss(-0.3, 0.1, inBy) : ss(0.12, 0.5, this.c)));
    } else if (this.kind === 'in' && inBy < 0.1) {          // (walking the last of it in, still leaning on it)
      w = Math.min(w, 1 - ss(-0.3, 0.1, inBy)); v = Math.min(v, w);
    } else { w = Math.max(0, w - dt / 0.22); v = Math.max(0, v - dt / 0.3); }
    this.bat = w; this.trail = v;
  }
  // Across the pitch: out of his start into his lane, and never through you.
  lane(dt, s) {
    let x = s.lane;
    if (s.first) x = intoLane(s.x0, s.lane, clamp((this.z - s.z0) * Math.sign(MID - s.z0) / s.len, 0, 1));
    const most = (0.1 + 0.45 * this.speed) * dt;                                   // (across no faster than he can lean into it)
    this.x += clamp((x - this.x) * (1 - Math.exp(-dt / 0.06)), -most, most);
    const o = pushOut(s.ko, s.lane, this.x, this.z, this._at);
    this.px = o.x; this.pz = o.z;
  }
}
