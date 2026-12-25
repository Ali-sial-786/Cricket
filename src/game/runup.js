// Run-up: how far you are from the bowling crease and how fast you are going.
// Pure JS (no three.js), driven by BowlingSession once a frame:
//
//   'mark'       standing at the top of your mark, waiting
//   'running'    the run button is held: accelerate toward the crease
//   'pulled'     let go before the commit point: brake to a stop where you are
//                (never past the commit point). Press again within resumeWindow
//                and you carry on from there; otherwise back to your mark.
//   'committed'  inside the commit zone: the run carries on by itself (button or
//                not) into the delivery stride and stops at the crease
//   'crease'     stopped at the crease; creaseWindow s to let the ball go
//   'dead'       nothing bowled in time: a dead ball (the session resets)
//
// update() returns an event when something changes: 'start' | 'resume' |
// 'pullout' | 'cancel' | 'commit' | 'crease' | 'backToMark' | 'deadBall' (or null).
// A tap that barely got you moving (under minRun m) is not a pull-out: you are
// quietly back on your mark ('cancel', nothing to tell the player).
// grace(s): for s seconds a let-go button does not pull you out (you keep
// jogging at the same speed) -- e.g. after a pause menu, while the player
// finds the button again.
// With the run-up switched off you are always at the crease, with no time limit
// and no momentum penalty.

import { CONFIG } from '../config.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class RunUp {
  // spec: { length, top, accel, commit, stand } (CONFIG.bowling.runUp[type]).
  constructor(spec, { enabled = true, opts = CONFIG.bowling.runUp } = {}) {
    this.spec = spec;
    this.opts = opts;
    this.enabled = enabled;
    this.reset();
  }

  reset() {
    this.state = this.enabled ? 'mark' : 'crease';
    this.dist = this.enabled ? this.spec.length : 0;   // m to the crease
    this.speed = 0;
    this.best = 0;                                     // fastest this run-up
    this.timer = 0;
    this.ran = 0;                                      // m covered since the start of this run
    this.graceT = 0;
    this.bowled = false;
    this.held = false;                                 // the run button, last frame
  }

  // Don't treat a let-go button as a pull-out for the next `secs` seconds.
  grace(secs) { if (this.state === 'running' || this.state === 'pulled') this.graceT = Math.max(this.graceT, secs); }

  get started() { return this.state !== 'mark'; }
  get atMark() { return this.state === 'mark'; }
  // The ball may only leave the hand in the delivery stride or at the crease.
  get canRelease() { return this.state === 'committed' || this.state === 'crease'; }
  // Pace multiplier from the best speed reached this run-up.
  get paceFactor() {
    if (!this.enabled) return 1;
    const s = this.spec.stand;
    return s + (1 - s) * clamp(this.best / this.spec.top, 0, 1);
  }
  // How far along the run you are, 0 (mark) .. 1 (crease).
  get progress() { return this.enabled ? 1 - this.dist / this.spec.length : 1; }

  // The ball has gone: no dead ball at the crease any more.
  released() { this.bowled = true; }

  // s from now until you are d m from the crease, the way you are going (the button held, short of the commit point): gathering
  // speed, at your pace, braking into the crease. 0: you are there; Infinity: you are not on your way.
  // (your figure's last strides are worked out from this: render/ownDelivery.js)
  timeTo(d) {
    const { spec: S, opts: O } = this, B = O.strideBrake, x0 = this.dist;
    if (x0 <= d) return 0;
    if (this.state !== 'running' && this.state !== 'committed') return Infinity;
    const a = this.state === 'running' || this.held ? S.accel : 0, end = Math.max(d, 0.36 / (2 * B));      // (the last of it at 0.6 m/s)
    let v = Math.max(this.speed, this.state === 'committed' ? O.carrySpeed : 0.05), x = x0, t = 0;
    v = Math.min(v, Math.sqrt(2 * B * x));
    if (a > 0 && v < S.top) {
      const to = Math.max(end, x - (S.top * S.top - v * v) / (2 * a), (v * v + 2 * a * x) / (2 * (a + B)));
      if (to < x) { const w = Math.sqrt(v * v + 2 * a * (x - to)); t += (w - v) / a; v = w; x = to; }
    }
    const brake = Math.max(end, v * v / (2 * B));
    if (brake < x) { t += (x - brake) / v; x = brake; }
    if (x > end) { t += (Math.sqrt(2 * B * x) - Math.sqrt(2 * B * end)) / B; x = end; }
    return x > d ? t + (x - d) / 0.6 : t;
  }

  update(dt, held) {
    if (!this.enabled || dt <= 0) return null;
    this.held = !!held;
    const S = this.spec, O = this.opts;
    let ev = null;
    switch (this.state) {
      case 'mark':
        if (held) { this.state = 'running'; this.ran = 0; ev = 'start'; }
        break;
      case 'pulled':
        this.timer += dt;
        if (held && this.timer <= O.resumeWindow) { this.state = 'running'; this.graceT = 0; ev = 'resume'; break; }
        this.speed = Math.max(0, this.speed - O.pullOutBrake * dt);
        this.dist -= this.speed * dt;
        if (this.dist <= S.commit + 0.01) { this.dist = S.commit + 0.01; this.speed = 0; }
        if (this.timer > O.resumeWindow && this.speed === 0) { this.reset(); return 'backToMark'; }
        return null;
      case 'committed': case 'crease': case 'dead':
        break;
    }
    if (this.state === 'running') {
      if (!held && this.dist > S.commit && this.graceT > 0) {
        // Grace: keep jogging at the same pace, no pull-out yet.
        this.graceT = Math.max(0, this.graceT - dt);
        this.dist -= this.speed * dt; this.ran += this.speed * dt;
        if (this.dist <= S.commit) { this.state = 'committed'; return 'commit'; }
        return ev;
      }
      if (!held && this.dist > S.commit) {
        // Barely started (a tap): no pull-out, just back on the mark.
        if (this.ran < (O.minRun ?? 0.75)) { this.reset(); return 'cancel'; }
        this.state = 'pulled'; this.timer = 0; return 'pullout';
      }
      if (held) this.graceT = 0;
      this.speed = Math.min(S.top, this.speed + S.accel * dt);
      this.best = Math.max(this.best, this.speed);
      this.dist -= this.speed * dt; this.ran += this.speed * dt;
      if (this.dist <= S.commit) { this.state = 'committed'; ev = ev || 'commit'; }
    } else if (this.state === 'committed') {
      // Carries on by itself; holding the button still adds speed.
      if (held) this.speed = Math.min(S.top, this.speed + S.accel * dt);
      this.best = Math.max(this.best, this.speed);
      this.speed = Math.max(this.speed, O.carrySpeed);           // (the carry alone earns no pace)
      // Delivery stride: brake so you stop at the crease (never over it).
      this.speed = Math.max(Math.min(this.speed, Math.sqrt(2 * O.strideBrake * Math.max(0, this.dist))), 0.6);
      this.dist -= this.speed * dt;
      if (this.dist <= 0) { this.dist = 0; this.speed = 0; this.state = 'crease'; this.timer = 0; return 'crease'; }
    } else if (this.state === 'crease') {
      this.timer += dt;
      if (!this.bowled && this.timer > O.creaseWindow) { this.state = 'dead'; return 'deadBall'; }
    }
    return ev;
  }
}
