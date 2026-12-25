// Your place in your own room: where you stand in it, and which way the pitch goes from there. Pure JS.
//
// One rule puts it right, whatever asked for it: HERE, THIS WAY -- the crease (or your mark) under you, the pitch straight ahead of
// where you look. What asks for it:
//   the menu's Recenter    a count of three, with an arrow on the grass that turns as you look: nobody looks down the pitch at a button
//   the left grip held     the same arrow while it is held; let go before it is full and nothing has happened
//   the Meta button held   the headset moves the space that all its poses are in. It says so -- a few frames before the first pose in the
//                          new one, with it, after it, some browsers not at all. So two things are watched for: the word (told) and the
//                          jump, which no head makes (watch); and the word alone is enough, a moment later.
// A jump nobody asked for (tracking lost and found again) is taken out: whatever the game has told in that space is told in the new one
// (carry, turn, rig), and the ground stays where it was round you.
import { headYaw, wrapAngle } from './calibration.js';
import { hypot2 } from '../physics/math.js';

const DEG = Math.PI / 180, N = 64;

export const PLACE = {
  gap: 0.25,             // s without a pose: what came before says nothing of what comes after (you may have walked)
  // A jump: the head this much further (m, degrees) than it was going, and `more` of it for a long frame (m/s², degrees/s²: beyond what
  // a neck does). far: wherever it lands; near: with the headset's word, or landing where its reset puts you -- at the middle of the new
  // space and looking along it (home: within this of it).
  jump: { far: [0.25, 25], near: [0.08, 6], more: [40, 8000], home: [0.12, 6], ahead: 20 },
  word: { wait: 0.3, stands: 1.5 },     // s: the word and no jump with it, put right all the same; and how long after it a jump belongs to it
  still: { secs: 0.25, turn: 4, move: 0.05, most: 1 },      // the head is steady: that long within this many degrees and m; waited for, `most` s
  mean: 0.2,             // s the way you look is the middle of
  hold: { secs: 1.2, show: 0.25 },      // the grip: held this long; the arrow is seen from here on (a grip closed for a moment shows nothing)
  count: [3, 0.8],       // three, two, one: s each
};

const home = (x, z, a) => { const H = PLACE.jump.home; return hypot2(x, z) < H[0] && Math.abs(wrapAngle(a)) < H[1] * DEG; };

export class YourPlace {
  constructor() {
    this.T = new Float64Array(N); this.X = new Float64Array(N); this.Z = new Float64Array(N); this.A = new Float64Array(N);     // (the last poses, a ring)
    this.n = 0; this.i = -1;
    this.v = new Float64Array(3);                         // how the head was going (m/s, m/s, rad/s)
    this.from = new Float64Array(3); this.to = new Float64Array(3);      // the last jump: where the head would have been in the old space, and where it is in the new
    this.saidAt = -99.5; this.answered = true;            // the headset's word
    this.jumpedAt = -99.5; this.putAt = -99.5; this.lostAt = -99.5;
    this.jumped = false;                                  // in this frame
    this.holdT = 1e-9; this.dead = false;                 // the grip: s held; this press does nothing (any more)
    this.left = 1e-9; this.over = 1e-9; this.stop();      // the count: s to go; s over it, waiting for a steady head
  }

  // Nothing is known of where the head was (the game went over to its mirror, a session began).
  forget() { this.n = 0; this.i = -1; this.v.fill(0); this.jumped = false; }

  // The headset says that its space has moved (the Meta button held). (Seen already by where it put you: then that was it.)
  word(now) { this.saidAt = now; this.answered = now - this.putAt < 0.5; }

  // Each frame that has a pose of your head (H: { p, q } in the headset's space): 'here' -- your place goes here, this way (way()); 'moved' --
  // the space jumped, nobody asked for it: carry what is told in it; or null.
  watch(now, H) {
    const J = PLACE.jump, W = PLACE.word, a = headYaw(H.q), x = H.p.x, z = H.p.z, i = this.i, v = this.v;
    const lt = i < 0 ? 0 : this.T[i], lx = i < 0 ? x : this.X[i], lz = i < 0 ? z : this.Z[i], la = i < 0 ? a : this.A[i], dt = now - lt;
    this.jumped = false;
    if (this.n > 0 && dt <= 0) return null;
    let jump = 0, landed = false;
    if (this.n > 0) {
      const seen = dt < PLACE.gap;
      if (!seen) { this.lostAt = now; v.fill(0); }
      const px = lx + v[0] * dt, pz = lz + v[1] * dt, pa = la + v[2] * dt;       // (where it was going)
      const far = hypot2(x - px, z - pz) - (seen ? J.more[0] * dt * dt : 0), round = Math.abs(wrapAngle(a - pa)) / DEG - (seen ? J.more[1] * dt * dt : 0);
      landed = home(x, z, a) && !home(lx, lz, la);
      if (far > J.far[0] || round > J.far[1]) jump = 2; else if (far > J.near[0] || round > J.near[1]) jump = 1;
      if (!seen && !landed) jump = 0;                       // (you walked, with the headset off or dark)
      if (jump) { const F = this.from, T = this.to; F[0] = px; F[1] = pz; F[2] = pa; T[0] = x; T[1] = z; T[2] = a; this.jumped = seen; }
      else if (seen) { v[0] = (x - lx) / dt; v[1] = (z - lz) / dt; v[2] = wrapAngle(a - la) / dt; }
    }
    if (jump) this.n = 0;                                   // (what is remembered is told in the old space)
    this.i = (this.i + 1) % N; this.n = Math.min(N, this.n + 1);
    this.T[this.i] = now; this.X[this.i] = x; this.Z[this.i] = z; this.A[this.i] = a;
    const said = now - this.saidAt < W.stands;
    if (jump && (said || landed)) { this.answered = true; this.jumpedAt = this.putAt = now; return 'here'; }
    if (jump === 2) { this.jumpedAt = now; return 'moved'; }
    this.jumped = false;                                    // (a small one that nobody asked for is let be)
    if (!said || this.answered || !(now - this.saidAt > W.wait || now - this.jumpedAt < 1)) return null;
    this.answered = true;
    return 'here';
  }
  // Which way the pitch goes from you now (a yaw): along the headset's new space if that has just come and you are looking down it (it was
  // taken from where you looked as the button was held), else the middle of where you have looked in the last moment.
  way(now) {
    const a = this.i < 0 ? 0 : this.A[this.i];
    if (now - this.jumpedAt < 0.5 && now - this.saidAt < PLACE.word.stands + 0.5 && Math.abs(wrapAngle(a)) < PLACE.jump.ahead * DEG) return 0;
    if (this.jumped && home(this.to[0], this.to[1], this.to[2])) return 0;
    return this.looked(PLACE.mean);
  }
  // The middle of where the head has faced in the last `secs`.
  looked(secs) {
    if (!this.n) return 0;
    const now = this.T[this.i], a0 = this.A[this.i];
    let s = 0, n = 0;
    for (let k = 0; k < this.n; k++) { const j = (this.i - k + N) % N; if (now - this.T[j] > secs) break; s += wrapAngle(this.A[j] - a0); n++; }
    return wrapAngle(a0 + s / n);
  }
  // Has the head been still (PLACE.still)?
  get steady() {
    const S = PLACE.still, now = this.i < 0 ? 0 : this.T[this.i];
    if (!this.n) return false;
    const x = this.X[this.i], z = this.Z[this.i], a = this.A[this.i];
    for (let k = 1; k < this.n; k++) {
      const j = (this.i - k + N) % N;
      if (now - this.T[j] > S.secs) return true;
      if (hypot2(this.X[j] - x, this.Z[j] - z) > S.move || Math.abs(wrapAngle(this.A[j] - a)) > S.turn * DEG) return false;
    }
    return this.n >= N;                                     // (looking back over all that is kept: long enough at any rate)
  }

  // ---- the jump taken out: something told in the old space (a point, a direction, a rig { x, z, yaw }), told in the new one
  carry(p) {
    const F = this.from, T = this.to, d = T[2] - F[2], c = Math.cos(d), s = Math.sin(d), x = p.x - F[0], z = p.z - F[1];
    p.x = T[0] + x * c + z * s; p.z = T[1] - x * s + z * c;
    return p;
  }
  turn(v) {
    const d = this.to[2] - this.from[2], c = Math.cos(d), s = Math.sin(d), x = v.x, z = v.z;
    v.x = x * c + z * s; v.z = -x * s + z * c;
    return v;
  }
  rig(r, out = {}) {
    const F = this.from, T = this.to, y0 = r.yaw, y1 = y0 - (T[2] - F[2]), c0 = Math.cos(y0), s0 = Math.sin(y0), c1 = Math.cos(y1), s1 = Math.sin(y1);
    out.x = r.x + F[0] * c0 + F[1] * s0 - T[0] * c1 - T[1] * s1; out.z = r.z - F[0] * s0 + F[1] * c0 + T[0] * s1 - T[1] * c1;
    out.yaw = wrapAngle(y1);
    return out;
  }

  // ---- the grip: true, once, when it has been held long enough and the head is steady. may: it can be done now -- a press begun when it
  // cannot (in the middle of a ball), or still on when that begins, does nothing for as long as it is held. held: 0..1, how far it has got.
  grip(pressed, may, dt) {
    const H = PLACE.hold;
    if (!pressed) { this.holdT = 0; this.dead = false; return false; }
    if (!may) this.dead = true;
    if (this.dead) return false;
    this.holdT += dt;
    if (this.holdT < H.secs || !(this.steady || this.holdT > H.secs + PLACE.still.most)) return false;
    return this.dead = true;
  }
  get held() { const H = PLACE.hold; return this.dead ? 0 : Math.max(0, Math.min(1, (this.holdT - H.show) / (H.secs - H.show))); }

  // ---- the menu's count
  begin() { this.left = PLACE.count[0] * PLACE.count[1]; this.over = 0; }
  stop() { this.left = 0; this.over = 0; }
  get counting() { return this.left > 0; }
  get number() { return Math.max(1, Math.ceil(this.left / PLACE.count[1] - 1e-6)); }
  // true once it is over and the head steady (or waited for long enough).
  tick(dt) {
    if (!(this.left > 0)) return false;
    if (this.left > dt) { this.left -= dt; return false; }
    this.left = 1e-6; this.over += dt;
    if (!this.steady && this.over < PLACE.still.most) return false;
    this.stop();
    return true;
  }
}
