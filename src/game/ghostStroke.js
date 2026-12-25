// The see-through bat of a batting lesson (lessons.js): a stroke played where you stand, that meets the very ball on its way,
// out of the middle, and sends it the way the lesson wants. Keep your own bat on it and yours does the same.
//
// Each stroke is a player's own, kept as rows of a table: where his bottom hand is, which way the blade points from it and
// which way its face looks, from his guard to his guard again, 0 s being the bat on the ball. For a player and a ball it is
//   put where he stands, at his size (everything is taken from a head 1.56 m above the turf);
//   moved so that the middle of the face is on the ball as it comes by;
//   turned about the ball, round and up or down, until the contact itself (physics/bat.js: the same sum that will be done on
//   your bat) gives the way asked for.
// All of it before the ball is let go: a lookup afterwards. Pure JS. Tested in tests/lessons.test.js.
import { CONFIG } from '../config.js';
import { Pose, Vec3, Quat, curve, clamp, angularVelocityFromQuats } from '../physics/math.js';
import { BatGeometry, resolveBatContact } from '../physics/bat.js';
import { crossingAtZ } from '../physics/trajectory.js';

export const HEAD = [-0.25, 1.56, -1.05];            // the head of the player the tables were taken from, in his guard
const GUARD = [0.02, 0.8, -0.98, 0.1, -0.95, 0.28, 0, 0, -1];
// [s, hand x, y, z, blade x, y, z (hand to toe), face x, y, z]
export const WAYS = {
  defence: [[-0.95, ...GUARD], [-0.42, 0.03, 0.98, -0.86, 0.2, 0.05, 0.98, 0, 0, -1], [-0.02, -0.02, 0.74, -1.58, 0.02, -0.95, 0.27, 0, -0.3, -0.95], [0.02, -0.02, 0.74, -1.6, 0.02, -0.95, 0.28, 0, -0.3, -0.95], [0.75, -0.02, 0.74, -1.6, 0.02, -0.95, 0.28, 0, -0.3, -0.95], [1.4, ...GUARD]],
  straight: [[-0.75, ...GUARD], [-0.2, 0.03, 1.08, -0.8, 0.2, 0.45, 0.87, 0, 0, -1], [-0.1, 0, 1, -1.1, 0.12, -0.35, 0.93, 0, 0, -1], [0, -0.06, 0.8, -1.55, 0.02, -0.99, -0.1, 0, 0, -1],
    [0.16, -0.1, 1.25, -1.85, 0, 0.5, -0.86, 0, 0.8, 0.6], [0.35, -0.14, 1.5, -1.7, 0, 0.94, -0.3, 0, 0.3, 0.95], [0.8, -0.14, 1.5, -1.7, 0, 0.94, -0.3, 0, 0.3, 0.95], [1.2, -0.03, 1.05, -1.38, 0.03, -0.2, -0.98, 0, 0.9, -0.3], [1.6, ...GUARD]],
  cover: [[-0.75, ...GUARD], [-0.2, 0.05, 1.08, -0.8, 0.3, 0.45, 0.84, 0, 0, -1], [-0.1, 0.1, 1, -1.1, 0.25, -0.35, 0.9, 0, 0, -1], [0, 0.14, 0.8, -1.55, 0.12, -0.98, -0.1, 0.3, 0, -0.95],
    [0.16, 0.34, 1.2, -1.74, 0.52, 0.45, -0.73, 0.3, 0.7, 0.6], [0.35, 0.24, 1.5, -1.6, 0.3, 0.9, -0.3, 0.2, 0.3, 0.9], [0.8, 0.24, 1.5, -1.6, 0.3, 0.9, -0.3, 0.2, 0.3, 0.9], [1.2, 0.15, 1.05, -1.35, 0.1, -0.2, -0.97, 0, 0.9, -0.3], [1.6, ...GUARD]],
  flick: [[-0.75, ...GUARD], [-0.2, 0.03, 1.08, -0.8, 0.2, 0.45, 0.87, 0, 0, -1], [-0.1, -0.05, 1, -1.1, 0.1, -0.35, 0.93, 0, 0, -1], [0, -0.22, 0.8, -1.52, -0.1, -0.98, -0.15, -0.35, 0, -0.93],
    [0.16, -0.5, 1.2, -1.72, -0.45, 0.45, -0.77, -0.5, 0.6, 0.6], [0.35, -0.52, 1.48, -1.5, -0.4, 0.9, -0.15, -0.4, 0.2, 0.9], [0.8, -0.52, 1.48, -1.5, -0.4, 0.9, -0.15, -0.4, 0.2, 0.9], [1.2, -0.24, 1.08, -1.6, -0.1, -0.2, -0.97, 0, 0.9, -0.3], [1.6, ...GUARD]],
  cut: [[-0.8, ...GUARD], [-0.2, 0.06, 1.34, -0.8, -0.02, 0.86, 0.5, 0.35, 0.5, -0.8], [-0.09, 0.18, 1.26, -1, 0.5, 0.42, 0.76, 0.4, 0.55, -0.72], [0, 0.28, 1.12, -1.24, 0.82, -0.08, 0.55, 0.55, 0.3, -0.78],
    [0.1, 0.24, 1.08, -1.4, 0.75, -0.2, -0.62, -0.4, -0.45, -0.75], [0.3, -0.02, 1.3, -1.32, -0.3, 0.45, -0.84, -0.85, -0.45, 0.06], [0.75, -0.02, 1.3, -1.32, -0.3, 0.45, -0.84, -0.85, -0.45, 0.06], [1.2, 0, 1.05, -1.15, 0, -0.5, -0.86, -0.7, -0.5, 0.2], [1.6, ...GUARD]],
  pull: [[-0.8, ...GUARD], [-0.2, 0.08, 1.28, -0.8, 0.35, 0.5, 0.8, 0.3, 0.6, -0.7], [-0.1, 0, 1.25, -1.15, 0.9, 0.2, 0.4, 0.3, 0.3, -0.9], [0, -0.22, 1.15, -1.5, 0.72, -0.05, -0.69, -0.69, 0.05, -0.72],
    [0.1, -0.48, 1.16, -1.45, -0.3, 0, -0.95, -0.92, -0.25, 0.3], [0.3, -0.62, 1.38, -0.98, -0.85, 0.4, 0.35, -0.3, -0.3, 0.9], [0.75, -0.62, 1.38, -0.98, -0.85, 0.4, 0.35, -0.3, -0.3, 0.9], [1.15, -0.32, 1.14, -1.4, -0.25, -0.3, -0.92, -0.5, 0.4, 0.5], [1.6, ...GUARD]],
  sweep: [[-1, ...GUARD], [-0.4, 0.12, 1, -1.05, 0.55, 0.45, 0.7, 0.3, 0.6, -0.7], [-0.15, 0.12, 0.75, -1.35, 0.92, 0.1, 0.38, 0.3, 0.3, -0.9], [0, -0.2, 0.55, -1.66, 0.68, -0.22, -0.7, -0.7, 0, -0.71],
    [0.12, -0.5, 0.62, -1.55, -0.35, -0.05, -0.93, -0.92, -0.2, 0.35], [0.3, -0.55, 0.95, -1.32, -0.85, 0.35, 0.4, -0.4, -0.2, 0.9], [0.8, -0.55, 0.95, -1.32, -0.85, 0.35, 0.4, -0.4, -0.2, 0.9], [1.3, -0.3, 0.86, -1.7, -0.25, -0.3, -0.92, -0.5, 0.4, 0.5], [1.9, ...GUARD]],
};
WAYS.lofted = WAYS.straight;
// (the swing itself: from the top of the backlift to the finish, whose times the blade's own way through the air sets: see time())
const SWING = { straight: 0.35, cover: 0.35, flick: 0.35, lofted: 0.35, cut: 0.3, pull: 0.3, sweep: 0.3 };
// How much of the move onto the ball he has at a time: none in his guard, nearly all of it by the top of the backlift, all of it at the
// ball and for the follow-through; and of the turn about the ball: none at the top, all of it as the bat comes through.
const MOVE = [[-0.6, 0], [-0.2, 0.9], [-0.05, 1], [0.35, 1], [1.4, 0]], TURN = [[-0.22, 0], [-0.07, 1], [0.12, 1], [0.6, 0]];
const FAR = { x: 0.5, up: 0.5, down: 0.4 };          // m: no further than this is he made to reach for it
const H = 0.004;                                     // s: either side of the ball, for how fast the bat is going
const N = 40;                                        // looks along the blade's way, down to the ball and on from it

const _row = new Float64Array(10), _w = new Float64Array(2), _x = new Vec3(), _y = new Vec3(), _z = new Vec3(), _g = new Vec3(), _lin = new Vec3(), _ang = new Vec3(), _loc = new Vec3(), _was = new Vec3(), _q = new Quat();
const _a = new Pose(), _b = new Pose(), _c = new Pose();

// The bat's own frame: +Y up the handle, +Z out of the face (as batQuat in tests/battingTracks.js).
function lie(out, tx, ty, tz, fx, fy, fz) {
  _y.set(-tx, -ty, -tz).normalize(); _z.set(fx, fy, fz).addScaled(_y, -(fx * _y.x + fy * _y.y + fz * _y.z));
  if (_z.lengthSq() < 1e-6) _z.set(1, 0, 0).addScaled(_y, -_y.x);
  _z.normalize(); _x.crossVectors(_y, _z);
  return out.setFromBasis(_x, _y, _z);
}

export class GhostStroke {
  constructor() {
    this.geom = new BatGeometry(CONFIG.bat);
    this.id = ''; this.way = WAYS.straight; this.k = 1; this.x = HEAD[0]; this.z = HEAD[2];
    this.dx = this.dy = this.dz = 0.5; this.round = 0.5; this.tip = 0.5;
    this.at = new Vec3(); this.side = new Vec3(1, 0, 0); this.tc = 0.5; this.vel = new Vec3();
    this.len = new Float64Array(2 * N + 1); this.fin = 0; this.over = 0.5;      // (how far the middle of the blade has gone; the finish: in the table, and for him)
    this.out = null;
  }
  get from() { return this.way[0][0]; }
  get to() { return this.way[this.way.length - 1][0] + (this.fin ? this.over - this.fin : 0); }
  // (the top of the backlift)
  get top() { return this.way[1][0]; }
  get down() { return this.top; }

  // id: whose stroke (WAYS); path: how the ball will come (trajectory.js predict); you: { x, z, eye }: where your head is, and how
  // high above the turf; want: { off (degrees from straight back past the bowler, + to the off side), up (degrees) }; pace: how fast your
  // hands really go for the game's clock (slower than 1 while the game runs slowly).
  // Returns itself, or null when the ball cannot be met from there.
  plan(id, path, you, want, pace = 1) {
    this.id = id; this.way = WAYS[id] || WAYS.straight;
    this.k = clamp(you.eye / HEAD[1], 0.7, 1.25); this.x = you.x; this.z = you.z; this.out = null;
    this.dx = this.dy = this.dz = 0; this.round = this.tip = 0; this.fin = 0;
    // Where the middle of his face comes through, and the ball at that place along the pitch: he is moved onto it.
    this.plain(0, _c); _loc.set(0, this.geom.sweetY, this.geom.faceZ + CONFIG.ball.radius); _c.toWorld(_g, _loc);
    const c = crossingAtZ(path, _g.z);
    if (!c) return null;
    this.tc = c.t; this.at.set(c.x, c.y, c.z); this.vel.set(c.vx, c.vy, c.vz);
    this.dx = clamp(c.x - _g.x, -FAR.x, FAR.x); this.dy = clamp(c.y - _g.y, -FAR.down, FAR.up);
    this.short = Math.abs(c.x - _g.x - this.dx) + Math.abs(c.y - _g.y - this.dy) > 0.03;
    // (across the way the face looks, level: turned about that, the bat leans back or over, or the wrists roll, as he holds it)
    _z.set(0, 0, 1).applyQuat(_c.q); this.side.set(-_z.z, 0, _z.x).normalize();
    this.time();
    // Turned about the ball until it goes the way asked for: two unknowns, two wants, a few steps.
    const off = want.off * Math.PI / 180, up = want.up * Math.PI / 180, e = 0.02;
    for (let i = 0; i < 9; i++) {
      const o = this.meet(pace); if (!o) break;
      const a = turn(o.az - off), b = o.el - up;
      if (Math.abs(a) < 0.004 && Math.abs(b) < 0.004) break;
      this.round += e; const r = this.meet(pace); this.round -= e; this.tip += e; const t = this.meet(pace); this.tip -= e;
      if (!r || !t) break;
      const aa = turn(r.az - o.az) / e, ab = turn(t.az - o.az) / e, ba = (r.el - o.el) / e, bb = (t.el - o.el) / e, det = aa * bb - ab * ba;
      if (Math.abs(det) < 0.02) break;
      this.round = clamp(this.round - clamp((a * bb - b * ab) / det, -0.25, 0.25), -1.1, 1.1); this.tip = clamp(this.tip - clamp((b * aa - a * ba) / det, -0.2, 0.2), -0.7, 0.7);
    }
    this.out = this.meet(pace);
    return this;
  }

  // What comes of the ball meeting the bat now: { az, el (rad), v (m/s), r (bat.js) }, or null when they are going apart.
  meet(pace = 1) {
    this.poseAt(-H, _a); this.poseAt(H, _b); this.poseAt(0, _c);
    _lin.subVectors(_b.p, _a.p).scale(pace / (2 * H)); angularVelocityFromQuats(_ang, _a.q, _b.q, 2 * H / pace);
    const ball = { pos: this.at.clone(), vel: this.vel.clone(), spin: new Vec3() };
    _loc.set(0, this.geom.sweetY, this.geom.faceZ + CONFIG.ball.radius);
    const r = resolveBatContact(this.geom, ball, _c, _loc, _lin, _ang, _c.p, CONFIG.ball.radius, CONFIG, CONFIG.bat.speedMultiplier, { faceLed: CONFIG.bat.faceLed, power: 1, sigmaScale: 1, loftPower: 0, load: this.id === 'defence' ? 0.35 : 1 });
    if (!r) return null;
    const v = ball.vel, h = Math.hypot(v.x, v.z);
    return { az: Math.atan2(v.x, -v.z), el: Math.atan2(v.y, h), v: Math.hypot(h, v.y), r };
  }

  // The blade is at its fastest as it meets the ball: the way it goes is the table's, how fast it goes along it is this. From rest at
  // the top it gathers speed all the way down (as the first quarter of a sine), and loses it again as it gained it.
  time() {
    const fin = SWING[this.id] || 0; if (!fin) return;
    const L = this.len, top = this.top; L[0] = 0;
    for (let i = 0; i <= 2 * N; i++) {
      this.plain(i <= N ? top * (1 - i / N) : fin * (i - N) / N, _a); _a.toWorld(_g, _loc.set(0, this.geom.sweetY, 0));
      if (i) L[i] = L[i - 1] + _g.distanceTo(_was);
      _was.copy(_g);
    }
    this.fin = fin; this.over = -top * (L[2 * N] - L[N]) / L[N];
  }
  // Where in the table he is t s from the ball.
  own(t) {
    if (!this.fin || t <= this.top) return t;
    if (t >= this.over) return this.fin + t - this.over;
    const L = this.len, top = this.top, down = t <= 0, s = down ? L[N] * (1 - Math.cos(Math.PI / 2 * (1 - t / top))) : L[N] + (L[2 * N] - L[N]) * Math.sin(Math.PI / 2 * t / this.over);
    let a = down ? 0 : N, b = down ? N : 2 * N;
    while (b - a > 1) { const m = (a + b) >> 1; if (L[m] <= s) a = m; else b = m; }
    const i = a + (L[b] > L[a] ? (s - L[a]) / (L[b] - L[a]) : 0);
    return i <= N ? top * (1 - i / N) : this.fin * (i - N) / N;
  }

  // The stroke as it is in the table, at his place and size, and moved onto the ball: t s from the bat on the ball (the game's clock).
  plain(t, out) {
    curve(this.way, this.own(t), _row); curve(MOVE, t, _w);
    out.p.set(this.x + this.k * (_row[1] - HEAD[0]) + this.dx * _w[1], this.k * _row[2] + this.dy * _w[1], this.z + this.k * (_row[3] - HEAD[2]) + this.dz * _w[1]);
    lie(out.q, _row[4], _row[5], _row[6], _row[7], _row[8], _row[9]);
    return out;
  }
  poseAt(t, out) {
    this.plain(t, out); curve(TURN, t, _w);
    const w = _w[1];
    if (w > 0) {
      turnAbout(out, this.at, this.side, this.tip * w);
      turnAbout(out, this.at, UP, -this.round * w);
    }
    return out;
  }
  // The middle of the blade then (for the ribbon along its way).
  middle(t, out) { this.poseAt(t, _a); return _a.toWorld(out, _loc.set(0, this.geom.sweetY, 0)); }
}
const UP = new Vec3(0, 1, 0);
const turn = (a) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);
function turnAbout(pose, at, axis, a) {
  _q.setFromAxisAngle(axis, a);
  pose.p.sub(at).applyQuat(_q).add(at); pose.q.premultiply(_q).normalize();
}
