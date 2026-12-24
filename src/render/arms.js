// How a batter's arms hold the bat. Pure numbers (no three.js).
//
// The bat fixes both hands and the trunk both shoulders. What is left to choose is each elbow's way round the line from its
// shoulder to its wrist, and how far each hand is turned round the handle; ArmGrip chooses them the way a body does: wrists
// nearly straight, forearms turned no further than they turn, upper arms where shoulders let them go, elbows out of the ribs.
//
// The hold (DECISIONS.md, "Strokes from footage", ST17): both V's of thumb and forefinger down the back of the handle between
// the spine of the bat and its outside edge, so that the back of the top hand looks to mid-off or extra cover and the bottom
// palm is behind the handle. A hand's `turn` is which way from the handle its wrist lies: 0 the outside edge, 90 deg the spine.
const RAD = Math.PI / 180, DEG = 180 / Math.PI;

// Turn of the hands round the handle (deg): where they sit by themselves, and how far they go to spare the wrist (`far`: this
// much further where it would else be folded hard: a block at chest height). The top hand is the firm one; the bottom one, held
// in thumb and fingers, comes round behind the handle.
// `slip`: how far (deg) the handle pivots in the hand, across the palm, to spare the wrist: the loose bottom hand lets it.
// `across`: how far the upper arm goes across his chest before that is hard (of its length, toward the other shoulder).
const HOLD = {
  L: { at: 58, from: 28, to: 88, far: 30, slip: [-25, 8], ext: [-34, 46, 24], twist: [-66, 85, 24], across: 0.25 },
  R: { at: 66, from: 34, to: 98, far: 0, slip: [-14, 45], ext: [-30, 60, 24], twist: [-80, 88, 24], open: [100, 65], across: 0.55 },
};
// `open`: the bottom hand is no fist: with a straight bat its palm comes round under the handle, held in thumb and fingers, and
// lets the elbow hang. That much further round (deg) than its forearm turns, and how hard it is (deg).
// (ext, twist, and these) what a joint does easily, and how fast it gets hard beyond that (deg): the wrist bent back (+) or
// folded, bent to the thumb's side (+) or the little finger's, the forearm turned from "thumb up", the upper arm about its own length.
const RADIAL = [-25, 14, 12], TURN = [-72, 72, 32];
const FOLD = [50, 10];               // a hand closed round a handle folds this far at the wrist (deg) and hardly any further
const RIBS = [0.19, 0.165, 0.52];   // m: half the width, half the depth and the height below the shoulders the arms keep out of
export const HEAD_ROOM = 0.2;       // m: from the middle of his head (K: helmet, grille and all, 0.15) to the middle of an arm (0.05) at least
const UPPER = [0.4, 0.65, 0.9], FORE = [0.15, 0.4, 0.7];       // where along the two parts of an arm that is looked at
// solve(): the elbow's ways round tried all the way round, and in how many frames once it has been round; what it costs to leave last
// frame's for one a quarter turn round, and how much easier another must be for it to set off there, and for how hard it gets on the
// way (through his head, say): this part of that; how close it looks (rad: closer()); a stroke's own way (hint): the ways tried about
// it, so far apart, and how hard it draws the elbow (this.pull)
const RING = 24, STEP = 2 * Math.PI / RING, FRAMES = 4, NEAR = 0.35, STAY = 3, CROSS = 0.6, FINE = 4 * RAD, CLOSE = 10 * RAD;
const KEPT = 3 * RING + 7;            // (save(): so many numbers)
export const PULL = 20;
// An arm that is nearly straight has its elbow close to the line, and going round that rolls the whole arm: for how fast it may go
// the elbow counts as never closer to the line than this (m).
export const ROLL = 0.18;
const turnBy = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const over = (v, r) => (v < r[0] ? (r[0] - v) / r[2] : v > r[1] ? (v - r[1]) / r[2] : 0);
const hyp3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);

export class ArmGrip {
  constructor(side) {
    this.side = side; this.sx = side === 'L' ? 1 : -1; this.hold = HOLD[side];
    // in: the shoulder, the handle where this hand is, the bat's axes (x across the blade, y up the handle, z its face), the
    // trunk's (l to his left shoulder, u up, f the way the chest faces) from O, the middle of the shoulders
    this.S = [0, 0, 0]; this.at = [0, 0, 0]; this.X = [0, 0, 0]; this.Y = [0, 0, 0]; this.Z = [0, 0, 0];
    this.O = [0, 0, 0]; this.l = [0, 0, 0]; this.u = [0, 0, 0]; this.f = [0, 0, 0];
    this.K = [0, 0, 0]; this.head = HEAD_ROOM;                        // the middle of his head, and how near an arm comes to it (m; 0: anywhere)
    this.a = 0.3; this.b = 0.26; this.palm = 0.075; this.beta = 1;          // upper arm, forearm, wrist to handle (m); the handle's angle across the palm (rad)
    this.high = 0;                                               // 1: this is the elbow that leads a straight bat, up
    this.hint = null; this.pull = PULL;                          // a stroke's own way for the elbow (rad, as place() has it), and how hard it draws
    this.loose = false;                                          // the hint is of a stroke it only looks like (your own figure): the whole ring is tried
    this.was = null; this.most = 0.06; this.last = [0, 0, 0];    // last frame's way (unit, world; `last`: room for it) and how far round from there it may go (m)
    // out: the hand's turn (rad), the handle's angle in it (its sine and cosine; slip: rad from beta), the elbow's way (unit, across
    // the shoulder-wrist line; `way`: rad), the wrist; the joints (deg) and how hard it all is
    this.turn = this.hold.at * RAD; this.slip = 0; this.sb = 1; this.cb = 0; this.n = [0, 0, 0]; this.way = 0; this.W = [0, 0, 0];
    this.ext = 0; this.rad = 0; this.tw = 0; this.rot = 0; this.reach = 0; this.cost = 0;
    // (the shoulder-wrist line, its length, and two ways across it)
    this.D = [0, 0, 0]; this.d = 0; this.c = 0; this.s = 0; this.e1 = [0, 0, 0]; this.e2 = [0, 0, 0];
    this.along = 1; this.J = new Float64Array(5);
    // (the way round that is looked at (rad), and how hard it is. Numbers go from one method to the next in here: handed over or given
    // back, each would be a new one on the heap, thousands a second)
    this.p = 0; this.j = 0;
    // (all the way round: how hard each way was when it was last tried, and the hand then; which of them are to be tried next; whether
    // it has been round)
    const A = this.all = new Float64Array(KEPT); this.ring = A.subarray(0, RING); this.turns = A.subarray(RING, 2 * RING); this.slips = A.subarray(2 * RING, 3 * RING);
    this.next = 0; this.rung = false;
  }

  // What one frame leaves to the next, into K and back (null: nothing): your body is worked out again from a saved state for a replay,
  // and must come out the same (PlayerBodyView.saveState).
  save(K = new Float64Array(KEPT)) {
    const { all, n } = this, o = 3 * RING; all[o] = n[0]; all[o + 1] = n[1]; all[o + 2] = n[2]; all[o + 3] = this.turn; all[o + 4] = this.slip; all[o + 5] = this.next; all[o + 6] = this.rung ? 1 : 0;
    K.set(all); return K;
  }
  load(K) {
    if (!K) { this.rung = false; return; }
    const { n } = this, o = 3 * RING; this.all.set(K); n[0] = K[o]; n[1] = K[o + 1]; n[2] = K[o + 2]; this.turn = K[o + 3]; this.slip = K[o + 4]; this.next = K[o + 5]; this.rung = K[o + 6] === 1;
  }

  // The wrist for the hand turned `turn` round the handle, which lies `slip` (rad) off its usual angle in it; and the circle the
  // elbow can be on.
  place(turn, slip = this.slip) { this.turn = turn; this.slip = slip; this.wrist(); }
  wrist() {
    const { S, at, X, Y, Z, W, D, e1, e2, u, f, turn, slip } = this;
    const sb = this.sb = Math.sin(this.beta + slip), cb = this.cb = Math.cos(this.beta + slip), ct = Math.cos(turn), st = Math.sin(turn);
    for (let i = 0; i < 3; i++) { W[i] = at[i] + this.palm * (Y[i] * cb - (X[i] * ct + Z[i] * st) * sb); D[i] = W[i] - S[i]; }
    const d = hyp3(D[0], D[1], D[2]) || 1e-6, long = this.a + this.b;
    D[0] /= d; D[1] /= d; D[2] /= d;
    this.reach = d / long;
    const dd = this.d = Math.min(Math.max(d, Math.abs(this.a - this.b) + 1e-3), long - 1e-4);
    const c = this.c = Math.max(-1, Math.min(1, (this.a * this.a + dd * dd - this.b * this.b) / (2 * this.a * dd)));
    this.s = Math.sqrt(1 - c * c);
    // (from his back when the hand hangs, and turned with the arm from there: smooth wherever a hand goes but straight up)
    const w = 1 - (u[0] * D[0] + u[1] * D[1] + u[2] * D[2]), k = (f[0] * D[0] + f[1] * D[1] + f[2] * D[2]) / Math.max(1e-3, w);
    for (let i = 0; i < 3; i++) e1[i] = k * (D[i] - u[i]) - f[i];
    const m = hyp3(e1[0], e1[1], e1[2]) || 1e-6; e1[0] /= m; e1[1] /= m; e1[2] /= m;
    e2[0] = D[1] * e1[2] - D[2] * e1[1]; e2[1] = D[2] * e1[0] - D[0] * e1[2]; e2[2] = D[0] * e1[1] - D[1] * e1[0];
  }

  // How hard it is to hold it so with the elbow phi (rad) round (this.cost; this.j: and how hard a stroke's own way draws it from
  // there). `free`: the hand turns round the handle as it likes (this.turn).
  hard(phi, free) { this.p = phi; this.feel(free); return this.j; }
  feel(free) {
    const { S, X, Y, Z, D, e1, e2, l, u, f, O, sx, a, b, c, s, d, p } = this; let { sb, cb } = this; const cp = Math.cos(p), sp = Math.sin(p);
    const nx = e1[0] * cp + e2[0] * sp, ny = e1[1] * cp + e2[1] * sp, nz = e1[2] * cp + e2[2] * sp;
    // upper arm U, elbow E (from the shoulder), and L from the wrist back to the elbow
    const ux = D[0] * c + nx * s, uy = D[1] * c + ny * s, uz = D[2] * c + nz * s, ex = ux * a, ey = uy * a, ez = uz * a;
    const lx = (ex - D[0] * d) / b, ly = (ey - D[1] * d) / b, lz = (ez - D[2] * d) / b;
    // the forearm seen from the bat: along the handle, off its outside edge, off its spine
    const lY = lx * Y[0] + ly * Y[1] + lz * Y[2], lX = -(lx * X[0] + ly * X[1] + lz * X[2]), lZ = -(lx * Z[0] + ly * Z[1] + lz * Z[2]);
    const H = this.hold; let turn = this.turn, J = 0;
    if (free) {
      // (the hand goes some of the way toward having the forearm straight behind its wrist)
      const want = Math.atan2(lZ, lX) * DEG, w = Math.min(1, Math.sqrt(lX * lX + lZ * lZ) / 0.5) * 0.75;
      let q = want - H.at; if (q > 180) q -= 360; else if (q < -180) q += 360;
      const fade = w * Math.max(0, 1 - Math.max(0, Math.abs(q) - 100) / 60), more = Math.max(0, H.at + q - H.to - 55) * fade;
      turn = this.turn = (Math.max(H.from, Math.min(H.to, H.at + q * fade)) + Math.min(H.far, more)) * RAD;
    }
    const ct = Math.cos(turn), st = Math.sin(turn), out = lX * ct + lZ * st, side = lZ * ct - lX * st;      // (toward the wrist; toward the back of the bottom hand)
    if (free) {
      // (and the handle pivots in it until the wrist is as straight sideways as it can be; what is left of this is the wrist's)
      const off = Math.atan2(out * cb - lY * sb, Math.sqrt(side * side + (out * sb + lY * cb) * (out * sb + lY * cb))) * DEG + 6;
      const q = Math.max(H.slip[0], Math.min(H.slip[1], this.slip * DEG + 0.8 * off)) * RAD; this.slip = q; sb = Math.sin(this.beta + q); cb = Math.cos(this.beta + q);
    }
    // in the hand: gy knuckles to wrist, gx the back of the left hand / the palm of the right, gz the thumb's side
    const fy = out * sb + lY * cb, fz = out * cb - lY * sb, fx = -side;
    const ext = this.ext = Math.atan2(sx * fx, fy) * DEG, rad = this.rad = Math.atan2(fz, Math.sqrt(fx * fx + fy * fy)) * DEG;
    let v = over(ext, H.ext); J += v * v + ext * ext / 5600; if (ext < -FOLD[0]) { v = (ext + FOLD[0]) / FOLD[1]; J += v * v; }
    v = over(rad, RADIAL); J += v * v + (rad + 6) * (rad + 6) / 1000;
    // the forearm's turn: the hinge of the elbow (D x n) against the hand's own X, about the forearm
    const hx = D[1] * nz - D[2] * ny, hy = D[2] * nx - D[0] * nz, hz = D[0] * ny - D[1] * nx;
    let gx = Z[0] * ct - X[0] * st, gy = Z[1] * ct - X[1] * st, gz = Z[2] * ct - X[2] * st;
    const g = gx * lx + gy * ly + gz * lz; gx -= g * lx; gy -= g * ly; gz -= g * lz;
    const tw = this.tw = sx * Math.atan2((hy * gz - hz * gy) * lx + (hz * gx - hx * gz) * ly + (hx * gy - hy * gx) * lz, hx * gx + hy * gy + hz * gz) * DEG;
    v = over(tw, H.twist); let jt = v * v + tw * tw / 8100;
    if (H.open) {
      const o = (tw < 0 ? tw + 360 : tw) - H.twist[1];
      if (o > 0) { v = Math.min(o, H.open[0]) / H.open[1]; const w = Math.max(0, o - H.open[0]) / H.twist[2]; jt = Math.min(jt, v * v + w * w + H.twist[1] * H.twist[1] / 8100); }
    }
    J += jt;
    // the shoulder's: which way the forearm folds, against the way that is easy for an upper arm there (forward, and a little across him)
    const vx = 0.8 * f[0] - sx * 0.5 * l[0] + 0.2 * u[0], vy = 0.8 * f[1] - sx * 0.5 * l[1] + 0.2 * u[1], vz = 0.8 * f[2] - sx * 0.5 * l[2] + 0.2 * u[2];
    const vu = vx * ux + vy * uy + vz * uz, px = vx - vu * ux, py = vy - vu * uy, pz = vz - vu * uz, pl = hyp3(px, py, pz);
    const lu = lx * ux + ly * uy + lz * uz, qx = lu * ux - lx, qy = lu * uy - ly, qz = lu * uz - lz;
    const rot = this.rot = sx * Math.atan2((py * qz - pz * qy) * ux + (pz * qx - px * qz) * uy + (px * qy - py * qx) * uz, px * qx + py * qy + pz * qz) * DEG;
    v = over(rot, TURN); J += Math.min(1, pl / 0.5) * (v * v + rot * rot / 14400);
    // the ribs; and his head
    const { K, head } = this, kx = K[0] - O[0], ky = K[1] - O[1], kz = K[2] - O[2], hh = head * head; let in2 = 0, hit = 0;
    for (let i = 0; i < 6; i++) {
      const k = i < 3 ? UPPER[i] : 1, m = i < 3 ? 0 : FORE[i - 3] * b;
      const rx = S[0] - O[0] + ex * k - lx * m, ry = S[1] - O[1] + ey * k - ly * m, rz = S[2] - O[2] + ez * k - lz * m;
      const tx = rx - kx, ty = ry - ky, tz = rz - kz, t2 = tx * tx + ty * ty + tz * tz; if (t2 < hh) { const g2 = 1 - Math.sqrt(t2) / head; hit += g2 * g2; }
      const h = rx * u[0] + ry * u[1] + rz * u[2]; if (h > 0.02 || h < -RIBS[2]) continue;
      const w = (rx * l[0] + ry * l[1] + rz * l[2]) / RIBS[0], q = (rx * f[0] + ry * f[1] + rz * f[2] - 0.02) / RIBS[1], m2 = w * w + q * q;
      if (m2 < 1) { const g2 = (1 - Math.sqrt(m2)) * Math.min(1, (0.02 - h) / 0.06); in2 += g2 * g2; }
    }
    J += 40 * in2 + 60 * hit;
    // behind his back, across his chest; and hanging, unless this is the elbow that leads a straight bat
    const back = -(ux * f[0] + uy * f[1] + uz * f[2]); if (back > 0.55) J += 16 * (back - 0.55) * (back - 0.55);
    const past = -sx * (ux * l[0] + uy * l[1] + uz * l[2]) - H.across; if (past > 0) J += 22 * past * past;
    if (H === HOLD.R) { v = Math.max(0, uy + 0.75); J += 6 * v * v; } else J += 1.5 * (1 - this.high) * (uy + 1) - this.high * 1.2 * Math.min(0.25, uy);
    // the hand away from where it sits on the handle
    v = (turn * DEG - H.at) / 42; J += v * v; v = Math.max(0, turn * DEG - H.to) / 15; J += v * v; v = this.slip * DEG / 40; J += v * v;
    // (and from last frame's way)
    const W0 = this.was; if (W0) J += NEAR * (1 - (nx * W0[0] + ny * W0[1] + nz * W0[2]));
    this.cost = J; this.j = this.hint == null ? J : J + this.pull * (1 - Math.cos(p - this.hint));
  }

  // How hard it is (this.j) with the elbow this.p round, the hand on the handle the way that forearm has it, found from how it is on it
  // now (where the hand is moves the wrist, which moves the forearm: a round or two of it is enough).
  tried(rounds) { for (let k = 0; k < rounds; k++) { this.wrist(); this.feel(true); } }

  // The easiest way round about this.p (into it) of those `step` apart, k each side: evened out between the ones that are about as easy
  // (`soft`), so that it moves as smoothly as what the arm is asked for and never hops from one to the next.
  about(step, k, soft) {
    const J = this.J, p = this.p; let min = Infinity, sum = 0, to = 0;
    for (let i = -k; i <= k; i++) { this.p = p + i * step; this.tried(i === -k ? 2 : 1); min = Math.min(min, J[i + k] = this.j); }
    for (let i = -k; i <= k; i++) { const w = Math.exp((min - J[i + k]) / soft); sum += w; to += w * i; }
    this.p = p + step * to / sum;
  }

  // All the way round, the hand taken along from each way to the next (`on`: only every FRAMES-th of them, on from the last frames').
  // -> the easiest (which)
  round(on) {
    const { ring, turns, slips } = this;
    if (!on) { this.turn = this.hold.at * RAD; this.slip = 0; this.next = 0; }
    for (let i = on ? this.next : 0; i < RING; i += on ? FRAMES : 1) {
      if (on) { const k = i ? i - 1 : RING - 1; this.turn = turns[k]; this.slip = slips[k]; }
      this.p = i * STEP; this.tried(on || i ? 1 : 3); ring[i] = this.j; turns[i] = this.turn; slips[i] = this.slip;
    }
    this.next = (this.next + 1) % FRAMES; this.rung = true;
    let b = 0; for (let i = 1; i < RING; i++) if (ring[i] < ring[b]) b = i;
    return b;
  }

  // Which way round last frame's is where the wrist is now (null: straight along the arm).
  lastWay() {
    const { was: w, e1, e2 } = this, x = w[0] * e1[0] + w[1] * e1[1] + w[2] * e1[2], y = w[0] * e2[0] + w[1] * e2[1] + w[2] * e2[2];
    const g = this.along = Math.min(1, Math.sqrt(x * x + y * y)); return g > 0.01 ? Math.atan2(y, x) : null;
  }
  // How far round from there it may go this frame (rad): less the more the hand has taken it along already, going round the shoulder.
  room() {
    const r = this.a * this.s;
    return Math.min(Math.PI, Math.max(0.3 * this.most, this.most - r * Math.sqrt(2 - 2 * this.along)) / Math.max(ROLL, r));
  }

  // The hardest it gets on the way round from a to b, going that way (1, -1): of the ways round that were tried.
  climb(a, b, dir) {
    let j = 0; const far = ((b - a) * dir % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    for (let p = STEP; p < far; p += STEP) j = Math.max(j, this.ring[((Math.round((a + dir * p) / STEP) % RING) + RING) % RING]);
    return j;
  }

  // Closer and closer round from this.p, with the hand as it is, between lo and hi: so far (h) to either side, then half as far, down to
  // FINE; last the lowest point of a curve through the three it is down to, which moves as smoothly as the arm. All three with the hand
  // from the same place on the handle: else how hard they are does not compare, and the elbow trembles.
  closer(h, lo, hi) {
    for (;; h /= 2) {
      const at = this.p, s0 = this.slip; let J = Infinity, l = Infinity, c = 0, r = Infinity, p = at, turn = 0, slip = 0;
      this.wrist();
      for (let i = -1; i < 2; i++) {
        const q = at + i * h; if (i !== 0 && (q < lo || q > hi)) continue;
        this.p = q; this.slip = s0; this.feel(true);
        const j = this.j; if (i < 0) l = j; else if (i > 0) r = j; else c = j;
        if (j < J) { J = j; p = q; turn = this.turn; slip = this.slip; }
      }
      this.p = p; this.j = J; this.turn = turn; this.slip = slip;
      if (h >= FINE) continue;
      const bow = l - 2 * c + r; if (bow > 1e-9 && bow < Infinity) this.p = at + h * Math.max(-1, Math.min(1, (l - r) / (2 * bow)));
      this.tried(1); return;
    }
  }

  // Chooses turn and n for what is set. Three ways to go about it:
  //  hint  the way round (rad, as place() measures it) a known stroke has its elbow just now (strokes.js, ELBOWS): the easiest close to that
  //  was   last frame's way: the easiest near it, so that the elbow never jumps; only where another is easier by far (STAY) it sets off for that
  //  neither: the easiest of all
  // (with `was`, never further round from it than `most` (m) either way; and the elbow goes nowhere that is not easier than where it
  // is, so that he is still while the bat is still)
  solve() {
    const { was: W0, e1, e2, n, ring, turns, slips } = this;
    let m = 0, from = null, p0 = null, t0 = 0, s0 = 0, stay = 0;
    if (this.hint != null && !this.loose) {
      // (from this moment alone, but for how fast it may go: a stroke is the same however he comes to it)
      this.rung = false; this.turn = this.hold.at * RAD; this.slip = 0; this.p = this.hint;
      this.about(CLOSE, 2, 0.5); this.about(CLOSE / 2, 1, 0.25); this.tried(2);
      if (W0) {
        this.wrist(); from = this.lastWay();
        if (from != null) { m = this.room(); const off = turnBy(this.p - from); this.p = from + off; if (Math.abs(off) > m) { this.p = from + Math.sign(off) * m; this.tried(2); } }
      }
    } else {
      // (on from last frame, the way and the hand it chose then: only some of the ring is tried again)
      const on = this.rung && W0 != null && W0[0] === n[0] && W0[1] === n[1] && W0[2] === n[2]; t0 = this.turn; s0 = this.slip; const b = this.round(on), to = b * STEP;
      if (W0) { this.turn = on ? t0 : turns[b]; this.slip = on ? s0 : slips[b]; this.wrist(); from = this.lastWay(); }
      if (from == null) { this.p = to; this.turn = turns[b]; this.slip = slips[b]; this.closer(STEP / 2, -Infinity, Infinity); } else {
        // (with the hand as it is on the handle with the elbow there: not as it would be where it is easiest)
        this.p = from; this.tried(2); this.wrist(); from = this.lastWay() ?? from; this.p = from; m = this.room();
        const off = turnBy(to - from), lo = from - m, hi = from + m;
        if (on) { p0 = from; t0 = this.turn; s0 = this.slip; this.feel(false); stay = this.j; }          // (as he would be with the elbow left there)
        this.closer(m / 2, lo, hi);
        if (Math.abs(off) > m && this.j > ring[b] + STAY) {
          // (another way is easier by far: if it still is as easy as when it was last tried he sets off for it, the shorter way round,
          // unless the other is easier)
          const { p, j: J, turn, slip } = this; this.p = to; this.turn = turns[b]; this.slip = slips[b]; this.tried(1); ring[b] = this.j;
          let dir = off > 0 ? 1 : -1, up = this.climb(from, to, dir); const other = this.climb(from, to, -dir);
          if (other < 0.7 * up - STAY) { dir = -dir; up = other; }
          const go = J > this.j + STAY + CROSS * Math.max(0, up - J); this.p = p; this.turn = turn; this.slip = slip;
          if (go) { this.p = dir > 0 ? hi : lo; this.tried(2); p0 = null; }
        }
      }
    }
    this.wrist();
    // (the hand's turn moves the wrist, and with it what the way round is measured from: no further from last frame's as it is now)
    if (W0) { from = this.lastWay(); if (from != null) { const off = turnBy(this.p - from); if (Math.abs(off) > m) this.p = from + Math.sign(off) * m; } }
    this.feel(false);
    if (p0 != null && !(this.j < stay)) { this.p = p0; this.turn = t0; this.slip = s0; this.wrist(); this.feel(false); }
    this.way = this.p;
    const cp = Math.cos(this.p), sp = Math.sin(this.p);
    for (let i = 0; i < 3; i++) n[i] = e1[i] * cp + e2[i] * sp;
  }
}
