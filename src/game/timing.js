import { intoSpeed } from './shotOffered.js';
import { hypot3, clamp } from '../physics/math.js';
import { said } from './hands.js';
// Why a shot went the way it did: was the bat early or late, where on it did
// the ball come, and when it did not, by how much and which side did it miss.
// Read from the bat's own track and the ball's path (one sample a frame while
// the ball is on its way and just after), so it says what you did, not what
// came of it.
//
//   met it     timing: the bat's fastest moment against the moment it met the
//              ball. Met before the bat was at its fastest: late. After: early.
//              It is "on time" while the bat still had TIMING.full of its top
//              speed: nothing worth having was lost
//              spot: where on the blade, from its middle
//   missed it  the bat's way down and the ball's way past, each taken by itself:
//              where the two lines come closest, and when each was there.
//              The bat there first: early. The ball there first: late. Lines
//              that never came within a bat's width: not the timing, the line
//              or the height was wrong, and which way
//   a push     (a block, a bat hardly moved) has no timing: only the spot or the gap
//
// Times are real ones (your hands' own clock), whatever the game's speed.
// Pure JS (no three.js); tested in tests/timing.test.js.
export const TIMING = {
  swing: 3.5,        // m/s at the middle of the bat: slower than this it was a push, not a swing
  full: 0.86,        // of the top speed at the ball: on time
  run: 0.3,          // the swing: as long as it goes at least this share of its top speed
  before: 0.45,      // s (real) of the swing before the ball that count, and
  after: 0.2,        // after it (as long is waited before anything is said)
  near: 0.115,       // m from the middle line of the blade to the ball's: half a bat and the ball: they would have met
  middle: 0.35,      // (m the lines are apart against m from the middle of the blade: which moment was "there")
  soon: 0.012,       // s: closer than this to right and still missed: no word on the timing
  sub: 4,            // looks between two frames
  scale: 0.12,       // s: early or late by this much is the end of the picture's scale
};
export const SPOT = { edge: 0.78, high: 0.12, low: -0.13 };      // (of half the width; m from the middle, up the blade)
const MAX = 96;

export class SwingRecord {
  // blade: { toeY, shoulderY, sweetY, half (half its width) }: the bat's own frame, +Y up the handle
  constructor(blade) {
    this.blade = blade; this.n = 0;
    this.s = Array.from({ length: MAX }, () => ({ t: 0, rt: 0, tx: 0, ty: 0, tz: 0, sx: 0, sy: 0, sz: 0, mx: 0, my: 0, mz: 0, v: 0, into: 0, ball: false, bx: 0, by: 0, bz: 0 }));
    this.reset();
  }
  reset() { this.n = 0; this.hit = null; }

  // Run through once before play: the first time anything runs it is several times slower, and that would be a frame of the game.
  warm() {
    const a = { p: { x: 0, y: 1, z: -1.2 }, q: { x: 0, y: 0, z: 0, w: 1 } }, b = { x: 0.05, y: 0.4, z: 0 };
    for (let n = 0; n < 3; n++) {
      this.reset();
      for (let i = 0; i < 60; i++) { const h = -0.8 + 0.8 * Math.min(2, Math.max(0, (i - 30) / 9)); a.q.x = Math.sin(h); a.q.w = Math.cos(h); b.z = -7 + i * 0.14; this.add(i / 72, i / 72, a, b); }
      this.missed(); this.met(0.55, { x: 0, y: this.blade.sweetY });
    }
    this.reset();
  }

  // t: the game's clock (the ball's); rt: the real one (your hands'); pose { p, q }: the bat; ball { x, y, z } or null once it
  // is hit or dead; head { x, z }: what your bat's speed is measured against (walking down the pitch is no swing); vel { x, y, z }
  // m/s: how fast the middle of it is swung, where that is known better than from where it is seen (a monitor: input.js swingVel).
  add(t, rt, pose, ball, head = null, vel = null) {
    let i = this.n;
    const last = i ? this.s[i - 1] : null;
    if (last && (t < last.t || rt <= last.rt)) return;
    if (i === MAX) { const e = this.s.shift(); this.s.push(e); i = MAX - 1; } else this.n++;
    const e = this.s[i], q = pose.q, p = pose.p, B = this.blade;
    const ax = 2 * (q.x * q.y - q.w * q.z), ay = 1 - 2 * (q.x * q.x + q.z * q.z), az = 2 * (q.y * q.z + q.w * q.x);
    e.t = t; e.rt = rt;
    e.tx = p.x + ax * B.toeY; e.ty = p.y + ay * B.toeY; e.tz = p.z + az * B.toeY;
    e.sx = p.x + ax * B.shoulderY; e.sy = p.y + ay * B.shoulderY; e.sz = p.z + az * B.shoulderY;
    const hx = head ? head.x : 0, hz = head ? head.z : 0;
    e.mx = p.x + ax * B.sweetY - hx; e.my = p.y + ay * B.sweetY; e.mz = p.z + az * B.sweetY - hz;
    e.ball = !!ball; if (ball) { e.bx = ball.x; e.by = ball.y; e.bz = ball.z; }
    e.v = e.into = 0;
    if (i > 0) {
      const a = this.s[i - 1], dt = Math.max(1e-4, rt - a.rt);
      if (vel) { _v.x = vel.x; _v.y = vel.y; _v.z = vel.z; } else { _v.x = (e.mx - a.mx) / dt; _v.y = (e.my - a.my) / dt; _v.z = (e.mz - a.mz) / dt; }
      e.v = hypot3(_v.x, _v.y, _v.z); e.into = intoSpeed(_v);
    }
  }

  // The real time at game time t.
  real(t) {
    const S = this.s, n = this.n;
    if (!n) return 0;
    let i = 1; while (i < n && S[i].t < t) i++;
    if (n === 1) return S[0].rt + t - S[0].t;
    if (i === n) { const a = S[n - 1]; return a.rt + (t - a.t); }
    const a = S[i - 1], b = S[i], d = b.t - a.t;
    return d > 1e-9 ? a.rt + (b.rt - a.rt) * (t - a.t) / d : b.rt;
  }

  // The swing round real time rc (or the fastest one there is): { i0, i1, top (its fastest sample), v } or null (a push).
  swing(rc = null) {
    const S = this.s, n = this.n;
    let top = -1;
    for (let i = 1; i < n; i++) {
      if (rc != null && (S[i].rt < rc - TIMING.before || S[i].rt > rc + TIMING.after)) continue;
      if (top < 0 || S[i].into > S[top].into) top = i;
    }
    if (top < 0 || S[top].into < TIMING.swing) return null;
    const lim = S[top].into * TIMING.run;
    let i0 = top, i1 = top;
    while (i0 > 1 && S[i0 - 1].into >= lim) i0--;
    while (i1 < n - 1 && S[i1 + 1].into >= lim) i1++;
    return { i0, i1, top, v: S[top].into };
  }

  // The ball was met at game time t; local: where on the bat (its own frame); half: half the width of the bat that hit it (wider
  // than the one you see at easy and medium: what flew out of the middle of that one is no edge).
  met(t, local, half = this.blade.half) {
    const rc = this.real(t), W = this.swing(rc), B = this.blade;
    const across = clamp(local.x / half, -1.2, 1.2), along = local.y - B.sweetY;
    const r = { hit: true, across, along, spot: spotOf(across, along), when: 'push', late: 0, share: 1, v: W ? W.v : 0 };
    if (!W) return r;
    // (the speed at the ball: between two frames)
    const S = this.s; let i = 1; while (i < this.n - 1 && S[i].rt < rc) i++;
    const v = Math.max(S[i].into, i > 1 ? S[i - 1].into : 0);
    // when it was at its fastest: the middle of the time it was within a few hundredths of that (a peak is flat, a sample apart is noise)
    let a = W.top, b = W.top; while (a > W.i0 && S[a - 1].into > 0.96 * W.v) a--; while (b < W.i1 && S[b + 1].into > 0.96 * W.v) b++;
    const top = (S[a - 1].rt + S[b].rt) / 2;
    r.share = Math.min(1, v / W.v);
    r.late = top - rc;                                 // (+: it had not got there yet)
    r.when = r.share >= TIMING.full ? 'time' : r.late > 0 ? 'late' : 'early';
    if (r.when === 'time') r.late = clamp(r.late, -0.03, 0.03);
    return r;
  }

  // It was not met.
  missed() {
    const S = this.s, n = this.n, W = this.swing(), B = this.blade;
    let last = -1, first = -1;
    for (let i = 0; i < n; i++) if (S[i].ball) { if (first < 0) first = i; last = i; }
    if (last - first < 1) return null;
    const r = { hit: false, when: 'push', late: 0, gap: 0, side: '', dx: 0, dy: 0, v: W ? W.v : 0 };
    const L = S[last], P = S[last - 1], on = ON / Math.max(1e-4, L.rt - P.rt);        // (how it goes on past the last one: as it was going)
    let best = Infinity;
    if (W) {
      // the bat's way down, a few looks between frames, against the whole of the ball's
      for (let i = W.i0; i <= W.i1; i++) for (let k = 0; k < TIMING.sub; k++) {
        const a = S[i - 1], b = S[i], u = (k + 1) / TIMING.sub;
        between(a, b, u, B);
        const rb = a.rt + (b.rt - a.rt) * u, z0 = Math.min(_t.z, _s.z) - REACH, z1 = Math.max(_t.z, _s.z) + REACH;
        for (let j = first + 1; j <= last + 1; j++) {
          const c = S[j - 1];
          let d = S[Math.min(j, last)], dt = d.rt - c.rt;
          if (c.bz > z1 || (j <= last && d.bz < z0)) continue;        // (nowhere near the bat, as far down the pitch as it is now)
          if (j > last) {                              // (on past the last sample as it was going: he may have it, or it is dead)
            _e.bx = c.bx + (L.bx - P.bx) * on; _e.by = c.by + (L.by - P.by) * on; _e.bz = c.bz + (L.bz - P.bz) * on; d = _e; dt = ON;
          }
          // (a bat coming down is on the ball's line for a good part of its way, first with its toe: what counts is when the
          // middle of it was there; of two such moments the one nearer to the ball)
          const q = closest(_t, _s, c, d), e = rb - (c.rt + dt * q.w);
          const cost = q.d + TIMING.middle * Math.abs(B.toeY + q.s * (B.shoulderY - B.toeY) - B.sweetY) + 0.15 * Math.abs(e);
          if (cost < best) { best = cost; r.late = e; r.dx = q.x; r.dy = q.y; r.gap = q.d; }
        }
      }
      if (best < Infinity && r.gap < TIMING.near) {
        if (Math.abs(r.late) > TIMING.soon) r.when = r.late > 0 ? 'late' : 'early'; else r.when = 'time';
        return r;
      }
      r.when = 'line'; best = Infinity;
    }
    // Not the timing: the bat's line was wrong, or it hardly moved. How far from it the ball really went by, and which side.
    if (!W) for (let j = first + 1; j <= last; j++) for (let k = 0; k < TIMING.sub; k++) {
      const a = S[j - 1], b = S[j], u = (k + 1) / TIMING.sub;
      between(a, b, u, B);
      _c.bx = _e.bx = a.bx + (b.bx - a.bx) * u; _c.by = _e.by = a.by + (b.by - a.by) * u; _c.bz = _e.bz = a.bz + (b.bz - a.bz) * u;
      const q = closest(_t, _s, _c, _e);
      if (q.d < best) { best = q.d; r.dx = q.x; r.dy = q.y; r.gap = q.d; }
    }
    r.side = Math.abs(r.dy) > Math.abs(r.dx) ? (r.dy > 0 ? 'under' : 'over') : r.dx > 0 ? 'inside' : 'outside';
    return r;
  }
}

const ON = 0.12, REACH = 0.4;     // s; m along the pitch
const _v = { x: 0, y: 0, z: 0 }, _t = { x: 0, y: 0, z: 0 }, _s = { x: 0, y: 0, z: 0 }, _c = { bx: 0, by: 0, bz: 0 }, _e = { bx: 0, by: 0, bz: 0 };
const _q = { d: 0, x: 0, y: 0, w: 0, s: 0 };
// The blade between two frames, into _t (its toe) and _s (its shoulder): the hands straight on, the bat turning about them (cut
// straight across from one to the other it would be shorter half-way: a third of a radian a frame is nothing to a swing).
function between(a, b, u, B) {
  const tx = a.tx + (b.tx - a.tx) * u, ty = a.ty + (b.ty - a.ty) * u, tz = a.tz + (b.tz - a.tz) * u, sx = a.sx + (b.sx - a.sx) * u, sy = a.sy + (b.sy - a.sy) * u, sz = a.sz + (b.sz - a.sz) * u;
  const k = B.shoulderY / (B.shoulderY - B.toeY), hx = sx - (sx - tx) * k, hy = sy - (sy - ty) * k, hz = sz - (sz - tz) * k;
  const dx = tx - hx, dy = ty - hy, dz = tz - hz, l = hypot3(dx, dy, dz) || 1, t = -B.toeY / l, s = -B.shoulderY / l;
  _t.x = hx + dx * t; _t.y = hy + dy * t; _t.z = hz + dz * t; _s.x = hx + dx * s; _s.y = hy + dy * s; _s.z = hz + dz * s;
}
// The blade (from a to b) and the ball's way (from c to d): how close they come (d), the ball seen from the blade there (x to
// the off side, y up), how far along its way it was (w, 0..1) and how far up the blade that is (s: 0 the toe .. 1).
function closest(a, b, c, e) {
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = e.bx - c.bx, vy = e.by - c.by, vz = e.bz - c.bz, wx = a.x - c.bx, wy = a.y - c.by, wz = a.z - c.bz;
  const A = ux * ux + uy * uy + uz * uz, B = ux * vx + uy * vy + uz * vz, C = vx * vx + vy * vy + vz * vz, D = ux * wx + uy * wy + uz * wz, E = vx * wx + vy * wy + vz * wz;
  const den = A * C - B * B;
  let s = den > 1e-9 ? clamp((B * E - C * D) / den, 0, 1) : 0.5, w = C > 1e-9 ? clamp((B * s + E) / C, 0, 1) : 0;
  s = A > 1e-9 ? clamp((B * w - D) / A, 0, 1) : 0;
  _q.x = c.bx + vx * w - a.x - ux * s; _q.y = c.by + vy * w - a.y - uy * s; const z = c.bz + vz * w - a.z - uz * s;
  _q.d = hypot3(_q.x, _q.y, z); _q.w = w; _q.s = s;
  return _q;
}

export function spotOf(across, along) {
  if (Math.abs(across) > SPOT.edge) return 'edge';
  return along > SPOT.high ? 'high' : along < SPOT.low ? 'low' : 'middle';
}

const ms = (s) => `${Math.round(Math.abs(s) * 100) / 100} s`, cm = (m) => `${Math.max(1, Math.round(m * 100))} cm`;
// In a few words: what happened (big enough to read on the board), and what to do about it.
// edge: which edge it was ('outside', 'inside', 'top', 'bottom'), if one; or 'glove', 'toe': what else it came off (edgeTrack.js).
export function words(r, edge = '') {
  if (!r) return { what: '', fix: '' };
  const late = r.when === 'late', early = r.when === 'early';
  if (r.hit) {
    const spot = edge === 'glove' || edge === 'toe' ? `Off the ${edge}` : r.spot === 'edge' ? `${edge || 'the'} edge`.replace(/^./, (c) => c.toUpperCase()) : r.spot === 'high' ? 'High on the bat' : r.spot === 'low' ? 'Low on the bat' : 'Out of the middle';
    const when = late ? 'late' : early ? 'early' : r.when === 'time' ? 'on time' : '';
    return { what: when ? `${spot}, ${when}` : spot, fix: FIX[faultOf(r, edge)] || '' };
  }
  if (late || early) return { what: `${late ? 'Late' : 'Early'} by ${ms(r.late)}`, fix: FIX[late ? 'late' : 'early'] };
  const how = { under: 'Under it', over: 'Over it', inside: 'Inside the line', outside: 'Outside the line' }[r.side];
  return { what: how ? `${how} by ${cm(Math.max(0.01, r.gap - 0.036))}` : 'Just missed it', fix: FIX[r.side] || '' };
}

// The one thing that was wrong with a shot, or '' (nothing was).
export function faultOf(r, edge = '') {
  if (!r) return '';
  if (!r.hit) return r.when === 'late' || r.when === 'early' ? r.when : r.side;
  if (edge === 'glove') return 'under';
  if (edge === 'toe') return 'low';
  if (r.spot === 'edge') return edge === 'inside' ? 'outside' : edge === 'top' ? 'under' : edge === 'bottom' ? 'over' : 'inside';
  if (r.when === 'late' || r.when === 'early') return r.when;
  return r.spot === 'high' ? 'high' : r.spot === 'low' ? 'low' : '';
}
export const FIX = {
  late: 'Bat up sooner, down as it pitches',
  early: 'Wait: let the ball come to you',
  inside: 'Move across to the line of it',
  outside: 'Play it closer to your pad',
  under: 'Hands higher, or leave it',
  over: 'Bend your knees, bat lower',
  high: 'Go back and give it room',
  low: 'Step out to the pitch of it',
};

// Someone watching you in the nets: says something only when he sees it again and again.
export class Coach {
  constructor() { this.last = []; this.since = 9; this.told = ''; }
  // One more shot played: what he says now, or ''.
  see(fault, good = false) {
    this.last.push(fault || (good ? 'good' : '')); if (this.last.length > 6) this.last.shift();
    this.since++;
    if (this.since < 4) return '';
    const n = {}; for (const f of this.last) if (f) n[f] = (n[f] || 0) + 1;
    let top = ''; for (const f in n) if (!top || n[f] > n[top]) top = f;
    // (three of the last six the same; the middle: five of them; the same thing twice running only if it is still most of them)
    if (!top || n[top] < (top === 'good' ? 5 : top === this.told ? 4 : 3)) return '';
    this.since = 0; this.told = top;
    return top;
  }
}
// {move}, {step}: what moves you across, and down the pitch (tipOf).
export const TIPS = {
  good: 'That is batting: out of the middle, again and again',
  late: 'You are late on these. Bat up earlier, start down as it pitches',
  early: 'You are through too early. Wait, and let it come under your eyes',
  inside: 'It keeps passing outside your bat. Move across to it ({move})',
  outside: 'You leave a gap by your pad. Bring the bat down closer to it',
  under: 'You are getting under these. Hands higher, or leave the short ones',
  over: 'You are over the top of these. Bend your knees, bat lower',
  high: 'They hit the bat near your hands. Go back, give yourself room',
  low: 'Off the toe each time. Step out to the pitch ({step})',
};
export const tipOf = (key, xr) => (TIPS[key] || '').replace('{move}', xr ? said('left stick') : 'arrow keys').replace('{step}', xr ? said('right trigger') : 'Shift');
