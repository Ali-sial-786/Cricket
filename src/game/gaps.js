// What a batter makes of the field (the computer's, aiBatter.js): where a ball along the ground goes through, where
// there is one in it, or two, and where somebody is back under one in the air. Pure JS.
//
//   new FieldRead(fielders)   the men as they stand for the next ball (fielding.js Fielding.fielders)
//   .runs(dir, v)             the runs in a ball hit along the ground that way at v m/s, 0 to 4
//   .back(dir)                0..1: is a man back under one hit in the air that way?
//   .out                      how many are outside the thirty-yard circle
//
// A direction is the way the ball goes, in rad from straight back past the bowler, + to the off side. It is worked
// out from where the men stand and how fast they and the ball are (held to the fielders themselves by
// tests/gaps.test.js), one direction at a time as it is asked for, and kept for as long as the field stands.
import { CONFIG } from '../config.js';
import { PITCH, groundDistance } from '../physics/pitch.js';
import { isOut } from './fields.js';

const FROM = { x: 0.05, z: -1.8 };       // where he meets it
const STEP = 4 * Math.PI / 180, N = 90;  // the directions kept
const DT = 0.12;
// A ball along the turf, its first bounces and all: it slows by this much a second (m/s2), the quicker the more.
const slowing = (v) => 3.6 + 0.125 * Math.max(0, v - 9);
const PULL_UP = 0.55, LET_GO = 0.3;      // s more to pick up a ball that has stopped, and to get the throw away
const YOURS = { z: -12.5, x: 4 };        // a ball that dies past here and this near the middle is the bowler's (Fielding.update)

export class FieldRead {
  constructor(fielders, cfg = CONFIG) {
    this.cfg = cfg;
    this.up = false;
    this.men = [];
    for (const f of fielders) {
      if (f.bowler) continue;
      const h = f.home || f;
      if (f.keeper) this.up = h.z < 2;
      this.men.push({ x: h.x, z: h.z, near: !!(f.keeper || f.close), stumps: !!(f.keeper || f.cordon), out: !f.keeper && isOut(h.x, h.z) });
    }
    this.out = this.men.reduce((n, m) => n + (m.out ? 1 : 0), 0);
    this.kept = new Map();
  }

  // dir: rad; v: m/s off the bat. spread: how far off that way it may go (rad): half of it straight, a quarter either side.
  runs(dir, v, spread = 0) {
    if (!spread) return this.at(dir, v);
    return 0.5 * this.at(dir, v) + 0.25 * (this.at(dir - spread, v) + this.at(dir + spread, v));
  }
  at(dir, v) {
    let K = this.kept.get(v);
    if (!K) this.kept.set(v, K = new Float32Array(N).fill(-1));
    const i = ((Math.round(dir / STEP) % N) + N) % N;
    if (K[i] < 0) K[i] = this.work(i * STEP, v);
    return K[i];
  }

  // (s for a man to be at a ball `d` m away)
  reachTime(m, d) {
    const F = this.cfg.field, s = Math.max(0, d - F.reach), v = F.fielderSpeed, a = F.fielderAccel, up = v * v / (2 * a);
    return (m.near ? F.keeperReaction : F.fielderReaction) + (s < up ? Math.sqrt(2 * s / a) : v / a + (s - up) / v);
  }
  work(dir, v) {
    const F = this.cfg.field, sx = Math.sin(dir), cz = -Math.cos(dir), a = slowing(v), T = v / a;
    let t = 0, x = FROM.x, z = FROM.z, met = null;
    // while it rolls: the first man who can be there as it comes by
    for (t = DT; t <= T && !met; t += DT) {
      const s = v * t - a * t * t / 2;
      x = FROM.x + sx * s; z = FROM.z + cz * s;
      if (groundDistance(x, z) > F.boundaryRadius) return 4;
      if (z < YOURS.z && Math.abs(x) < YOURS.x && v - a * t < 2.5) return 0;
      for (const m of this.men) {
        if (m.stumps && this.up && z < -1.5) continue;        // (up at the stumps: what is pushed out in front is not theirs)
        if (this.reachTime(m, Math.hypot(x - m.x, z - m.z)) <= t) { met = m; break; }
      }
      if (met) break;
    }
    let there = t;
    if (!met) {
      // it has stopped: whoever is there first picks it up
      there = Infinity;
      for (const m of this.men) if (!(m.stumps && this.up && z < -1.5)) there = Math.min(there, this.reachTime(m, Math.hypot(x - m.x, z - m.z)));
      there += PULL_UP + LET_GO;
    }
    const back = there + F.pickupTime + Math.min(Math.hypot(x, z), Math.hypot(x, z - PITCH.bowlingStumpsZ)) / F.throwSpeed;
    const run = (n) => Math.min(1, Math.max(0, (back - (3.75 + F.runFirst - 3.4 + n * F.runNext)) / 0.7));
    return run(0) + run(1);
  }

  back(dir) {
    let c = 0;
    for (const m of this.men) {
      if (!m.out) continue;
      const q = Math.atan2(m.x - FROM.x, -(m.z - FROM.z)), d = Math.abs(Math.atan2(Math.sin(dir - q), Math.cos(dir - q)));
      c = Math.max(c, Math.min(1, Math.max(0, (0.42 - d) / 0.22)));
    }
    return c;
  }
}
