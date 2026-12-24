// What you are doing with the bat, read continuously from the three things
// that are tracked: your head, your bat (the dominant controller) and your
// other hand. Nothing is chosen ahead of time and nothing is played on a
// clock: every frame this turns the live tracks into
//
//   features   where your head is against where you took guard (forward,
//              back, across, down the pitch, how low), the bat's swing plane
//              (upright .. across the line), which way it is going (off ..
//              leg, up), how fast, how high, how far it is lifted, whether
//              the other hand is on the handle
//   phase      where the bat is in a stroke, from its own angle and speed:
//              0 stance .. 1 top of the backlift .. 2 contact .. 3 finish
//   weights    soft weights over the strokes there are (src/render/strokes.js),
//              with hysteresis, settled at contact
//   engage     0 (no stroke: the body just follows your head and hands)
//              .. 1 (a stroke is being played)
//
// The body (src/render/playerBody.js) is posed from the weighted strokes at
// the phase the bat is really in. Pure JS: no three.js, deterministic, its
// whole state is plain data (save() / load() for replays). Tested in
// tests/shotSense.test.js.
//
// World frame: the bowler is toward -Z, a right-hander faces +X (the off side).

export const FAMILIES = ['forward_defence', 'back_defence', 'straight_drive', 'cover_drive', 'lofted_drive', 'back_foot_punch', 'flick',
  'square_cut', 'late_cut', 'pull', 'hook', 'sweep', 'slog_sweep', 'reverse_sweep'];
import { hypot2, hypot3 } from '../physics/math.js';
import { copyOf } from './copyState.js';

const IX = Object.fromEntries(FAMILIES.map((n, i) => [n, i]));
const NF = FAMILIES.length;
const HB = 13, HN = 13;     // the bat a few frames ago (ShotSense.s.hist): numbers a row, rows at most
const GAP = 0.2;     // s: a longer gap between frames and the velocity history starts again

// The blade at contact: hanging down (upright bat), square out to the off side (bat across the line); unit.
const DOWN = [0, -0.99273, -0.12033], OUT = [0.96952, -0.04998, -0.23988];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, k) => a + (b - a) * k;

export const SENSE = {
  sweet: 0.6,          // m from the bottom hand down the blade to the middle of the bat
  liftFull: 2.0,       // rad: the blade this far round from hanging down is a full backlift
  vOn: 2.6,            // m/s at the middle of the bat: faster than this (and into the ball) is a stroke
  vFull: [4, 7.5],     // m/s: a swing this fast takes the body with it (slower: only a block does)
  vSweep: [2.6, 5],    // m/s: the same with the sweep button held (a paddle is a sweep too)
  vIdle: [6.5, 9.5],   // m/s: the same between balls (no delivery on its way): only a real shadow stroke, not a twirl
  vQuiet: 1.0,         // m/s: slower than this the bat is still
  followFull: 1.9,     // rad the blade turns past contact in a full follow-through
  rise: 16, fall: 6.5, // 1/s: how fast the body is taken into a stroke and let out of it (critically damped)
  wTau: 0.07,          // s: smoothing of the shot weights
  stay: 1.3,           // the leading shot's score counts this much more (hysteresis)
  stops: [0.2, 0.45],  // the bat slowed to this much of its speed just after the ball: it has been stopped there (a block) .. it goes on through
  goesOn: [0.35, 0.9, 0.4],  // rad the blade turns after the ball, within this many s of it: it was a block .. a drive
  uRate: 2.2,          // the body moves through a stroke at most this many times its real speed
  homeAfter: 1.0, homeTau: 0.5,   // s: where you took guard follows your head once you have been still this long
  offOn: 0.24,         // m: the other controller this near the top of the handle is "on the handle"
  flatFrom: [0.1, 0.4],  // stroke progress over which the blade's lie (upright / flat) comes to count for the swing plane
  faceDir: 1.1,        // how much the bat's face (opened to the off side / closed to the leg side) says about the way it goes
};

// Scores (0..1) for every shot from the features of the swing. Pure.
//   cross   0 upright bat .. 1 across the line           power  0 push .. 1 full swing
//   front   -1 back foot .. +1 front foot                dirX   which way the bat goes through: +1 off .. -1 leg
//   up      how much of the bat's way through is upward  fine   .. toward the keeper
//   handX   the hands across the pitch from the head (m, + off side)
//   handY   the hands below (-) / above (+) the head (m)
//   low     0 standing .. 1 right down (kneeling)        lowBat 0 .. 1 the bat down by the turf
//   sense   +1 the usual way round (off to leg) .. -1 the other way (a reverse)
//   sweep   { k, slog, reverse } the sweep button, if held: then the stroke is a sweep (slog / reverse as held)
//   flat    { cut, round, flatAt } a stroke known to be a pull (cut 0) or a cut (1), or null (see update)
export function scoreShots(f, out = new Array(NF)) {
  const V = 1 - f.cross, C = f.cross, F = f.flat;
  if (F) {
    const high = sstep(1.2, 1.45, F.flatAt.y), late = sstep(0.15, 0.5, -F.round); out.fill(0);
    out[IX.square_cut] = F.cut * (1 - late); out[IX.late_cut] = F.cut * late; out[IX.pull] = (1 - F.cut) * (1 - high); out[IX.hook] = (1 - F.cut) * high;
    return out;
  }
  const pw = f.power, fr = sstep(-0.3, 0.3, f.front);
  const off = sstep(0.12, 0.42, f.dirX), leg = sstep(0.18, 0.5, -f.dirX), mid = 1 - Math.max(off, leg);
  const up = sstep(0.25, 0.6, f.up);
  const lowS = Math.max(f.low, f.lowBat * sstep(0.08, 0.25, f.low + f.lowBat * 0.2));
  const offSide = sstep(0.14, 0.38, f.handX + 0.25 * f.dirX), hi = sstep(-0.3, -0.12, f.handY);
  const sw = f.sweep ? sstep(0.05, 0.4, f.sweep.k) : 0, rev = Math.max(sstep(0.3, 0.7, -f.sense), sw && f.sweep.reverse ? 1 : 0);
  // (the sweep button held: the stroke is a sweep, whether you are down yourself or not - your figure goes down)
  const stand = (1 - lowS) * (1 - sw);
  out[IX.forward_defence] = V * (1 - pw) * fr * stand;
  out[IX.back_defence] = V * (1 - pw) * (1 - fr) * stand;
  out[IX.straight_drive] = V * pw * fr * mid * (1 - up) * stand;
  out[IX.cover_drive] = V * pw * fr * off * stand;
  out[IX.lofted_drive] = V * pw * fr * (1 - leg * 0.6) * up * stand;
  out[IX.flick] = V * pw * leg * (0.45 + 0.55 * fr) * stand;
  out[IX.back_foot_punch] = V * pw * (1 - fr) * (1 - leg) * stand;
  const fine = sstep(0.2, 0.55, f.fine);
  out[IX.square_cut] = C * offSide * stand * (1 - fine * 0.8) * (1 - rev);
  out[IX.late_cut] = C * offSide * stand * fine * (1 - rev);
  out[IX.pull] = C * (1 - offSide) * stand * (1 - hi) * (1 - rev);
  out[IX.hook] = C * (1 - offSide) * stand * hi * (1 - rev);
  const sg = lowS * (1 + 2 * sw);
  const slog = Math.max(pw * up, sw && f.sweep.slog ? 1 : 0);
  out[IX.sweep] = Math.min(1, C * sg * (1 - slog) * (1 - rev) + sw * (1 - slog) * (1 - rev));
  out[IX.slog_sweep] = Math.min(1, C * sg * slog * (1 - rev) + sw * slog * (1 - rev));
  out[IX.reverse_sweep] = Math.min(1, C * sg * rev + sw * rev);
  return out;
}

// Soft weights from scores: sharpened, the current leader favoured (hysteresis). Returns the new leader (or -1).
export function weighShots(scores, leader, out = new Array(NF)) {
  let sum = 0, best = -1, bv = 0;
  for (let i = 0; i < NF; i++) {
    const s = scores[i] * (i === leader ? SENSE.stay : 1), v = s * s;
    out[i] = v; sum += v;
    if (s > bv) { bv = s; best = i; }
  }
  if (sum < 1e-6) { out.fill(0); return -1; }
  for (let i = 0; i < NF; i++) out[i] /= sum;
  return best;
}

export class ShotSense {
  constructor() { this.reset(); }

  reset() {
    this.s = {
      t: null, n: 0,
      // the bat a few frames ago (for velocities over >= 30 ms)
      hist: new Array(HB * HN).fill(0.5), hn: 0,   // hn rows of t, sx, sy, sz, dx, dy, dz, gx, gy, gz, hx, hy, hz, the oldest first (one list: copyState.js)
      speed: 0,                 // smoothed speed of the middle of the bat
      quiet: 0, headQuiet: 0,   // s the bat / the head has been still
      guard: null,              // settled handle position relative to the head, and blade direction
      home: null,               // where you took guard: the head { x, y, z } when settled
      stand: 0,                 // your standing head height (the highest seen, slowly forgotten)
      state: 'ready', tState: 0,
      lift: 0, phase: 0, phaseS: 0,
      E: 0, Ev: 0, target: 0,
      w: new Array(NF).fill(0), g: new Array(NF).fill(0), leader: -1, locked: false, switches: 0,
      sw: null,                 // the swing in progress (see begin())
      offOn: 1,
      btn: false, again: false, // the sweep button as it was; a swing it has interrupted is to be read again
      feat: null,
    };
  }
  save() { return copyOf(this.s); }
  load(s) { this.s = copyOf(s); }

  get state() { return this.s.state; }
  get engage() { return this.s.E; }
  get phase() { return this.s.phaseS; }
  get weights() { return this.s.w; }
  get leader() { return this.s.leader >= 0 && this.s.E > 0.02 ? FAMILIES[this.s.leader] : null; }
  get home() { return this.s.home; }

  // t (s), dt: the REAL motion clock (your movements' own time, not the slowed
  // game clock: speeds are physical m/s at every difficulty); head {x, y, z}
  // (the eyes); grip {x, y, z} (the bottom hand on the handle); axis: the
  // bat's +Y (up the handle), unit; off: the other controller {x, y, z} or
  // null; ctx: { sweep: {k, slog, reverse} | null, hitT: game time the ball
  // was hit | null, simT: the game time now (hitT is compared with it),
  // face: the bat's face direction (its +Z) {x, y, z} | null, foot: how far he has gone forward (+) or back (-) to the ball, 0..1, where
  // that is known better than from the head (the batter made up on a monitor), lifting: true while the bat is known not to be coming down (a monitor's), live: a delivery is on its way (true / false, or
  // null when not known: between balls a slow block is only waggling, not a stroke), flat: { cut, round, flatAt, toeX, toeY, toeZ }: a
  // monitor's pull or cut, which is known to be one (cut 0..1): how far round to leg it goes (rad), where it meets the ball and which way
  // its blade points there; else null }.
  update(t, dt, head, grip, axis, off = null, ctx = null) {
    const S = this.s;
    if (S.t != null && (t < S.t || t - S.t > 1.5)) {
      // (a long gap - a replay, another session - starts afresh; how tall you stand and where you took guard are kept)
      const keep = t >= S.t ? { stand: S.stand, home: S.home } : null;
      this.reset();
      if (keep) Object.assign(this.s, keep);
      return this.update(t, dt, head, grip, axis, off, ctx);
    }
    // (a shorter gap: no velocity is read across it)
    if (S.t != null && t - S.t > GAP) S.hn = 0;
    S.t = t; S.n++;
    const dx = -axis.x, dy = -axis.y, dz = -axis.z;                         // the blade, from the hands to the toe
    const sx = grip.x + dx * SENSE.sweet, sy = grip.y + dy * SENSE.sweet, sz = grip.z + dz * SENSE.sweet;
    const p = S.hist, r = HB * S.hn;
    p[r] = t; p[r + 1] = sx; p[r + 2] = sy; p[r + 3] = sz; p[r + 4] = dx; p[r + 5] = dy; p[r + 6] = dz;
    p[r + 7] = grip.x; p[r + 8] = grip.y; p[r + 9] = grip.z; p[r + 10] = head.x; p[r + 11] = head.y; p[r + 12] = head.z;
    let old = 0;
    S.hn++;
    while (S.hn - old > 2 && t - p[HB * (old + 1)] >= 0.03) old++;
    if (S.hn - old > HN - 1) old++;
    if (old) { S.hn -= old; for (let i = 0; i < HB * S.hn; i++) p[i] = p[i + HB * old]; }
    const lag = Math.max(1e-3, t - p[0]);                      // (p: the oldest row is its first)
    // velocities over the lag: the middle of the bat, the hands, the head; the blade's turning (rad/s, a vector)
    // (the bat's and the hands' are taken against your head: walking down the pitch is not a swing)
    let vx = 0, vy = 0, vz = 0, wx = 0, wy = 0, wz = 0, gvx = 0, hv = 0, dDown = 0;
    if (S.hn > 1) {
      const hvx = (head.x - p[10]) / lag, hvz = (head.z - p[12]) / lag;
      vx = (sx - p[1]) / lag - hvx; vy = (sy - p[2]) / lag; vz = (sz - p[3]) / lag - hvz;
      const cx = p[5] * dz - p[6] * dy, cy = p[6] * dx - p[4] * dz, cz = p[4] * dy - p[5] * dx;
      const sl = hypot3(cx, cy, cz), ang = Math.atan2(sl, p[4] * dx + p[5] * dy + p[6] * dz), k = sl > 1e-9 ? ang / sl / lag : 0;
      wx = cx * k; wy = cy * k; wz = cz * k;
      gvx = (grip.x - p[7]) / lag - hvx;
      hv = hypot2(hvx, hvz);
      dDown = (Math.acos(clamp(-dy, -1, 1)) - Math.acos(clamp(-p[5], -1, 1))) / lag;       // the blade coming down (-) or going up (+), rad/s
    }
    const speed = hypot3(vx, vy, vz), wmag = hypot3(wx, wy, wz);
    S.speed += (speed - S.speed) * Math.min(1, dt / 0.03);
    S.quiet = S.speed < SENSE.vQuiet ? S.quiet + dt : 0;
    S.headQuiet = hv < 0.25 ? S.headQuiet + dt : 0;
    // standing height and where you took guard
    S.stand = Math.max(S.stand - dt * 0.002, head.y);
    if (!S.home) S.home = { x: head.x, y: head.y, z: head.z };
    else if (S.state === 'ready' && S.quiet > SENSE.homeAfter && S.headQuiet > SENSE.homeAfter) {
      const k = Math.min(1, dt / SENSE.homeTau);
      S.home.x += (head.x - S.home.x) * k; S.home.y += (head.y - S.home.y) * k; S.home.z += (head.z - S.home.z) * k;
    }
    // Remember the actual guard, including a raised or angled bat. Freeze it
    // throughout the stroke so a held finish never replaces the starting pose.
    const gx = grip.x - head.x, gy = grip.y - head.y, gz = grip.z - head.z;
    if (!S.guard || (S.state === 'ready' && S.quiet > 0.35 && S.headQuiet > 0.35)) {
      const g = S.guard ||= {};
      g.gx = gx; g.gy = gy; g.gz = gz; g.dx = dx; g.dy = dy; g.dz = dz;
    }
    // the other hand on the handle?
    if (off) {
      const d = hypot3(off.x - (grip.x + axis.x * 0.105), off.y - (grip.y + axis.y * 0.105), off.z - (grip.z + axis.z * 0.105));
      S.offOn += ((d < SENSE.offOn ? 1 : 0) - S.offOn) * Math.min(1, dt / 0.15);
    }
    // the backlift: how far round the blade is from hanging down, while it is behind / above the hands
    const fromDown = Math.acos(clamp(-dy, -1, 1));
    const behind = sstep(-0.5, 0.1, dz + 0.6 * Math.max(0, dy));
    const lift = clamp(fromDown / SENSE.liftFull, 0, 1) * behind;
    S.lift += (lift - S.lift) * Math.min(1, dt / 0.05);

    const sweepBtn = ctx && ctx.sweep && ctx.sweep.k > 0.05 ? ctx.sweep : null;
    const blockOK = !(ctx && ctx.live === false), foot = ctx && ctx.foot != null ? ctx.foot : null, F = (ctx && ctx.flat) || null;
    const ox = F ? F.toeX : OUT[0], oy = F ? F.toeY : OUT[1], oz = F ? F.toeZ : OUT[2];     // (a bat across the line as it meets the ball)
    // which way the face looks, along the ground (+ off side): a cover drive opens it, an on drive closes it
    const fc = ctx && ctx.face, fh = fc ? hypot2(fc.x, fc.z) : 0, faceX = fh > 0.3 ? fc.x / fh : 0;
    const simT = ctx && ctx.simT != null ? ctx.simT : t;
    const hitNow = ctx && ctx.hitT != null && ctx.hitT > simT - 0.1 && ctx.hitT <= simT + 1e-6;
    // into the ball: toward the bowler, downward, or across (not the pick-up: upward and back, or up and round by the off side)
    // (and the blade coming down, or sweeping round: lifting the bat is not a stroke however fast)
    const into = speed > 1e-3 ? (-vz + 0.8 * Math.max(0, -vy) + 0.3 * Math.abs(vx)) / speed : 0;
    const unwinding = dDown < -2 || (Math.abs(wy) > 4 && Math.abs(wy) > 0.6 * wmag);
    const swinging = S.speed > SENSE.vOn && speed > SENSE.vOn && into > 0.2 && vy < 0.3 * speed && unwinding && !(ctx && ctx.lifting);

    // (the sweep button pressed after what looked like another stroke, the ball not hit: that was the bat on its way up to
    // the sweep, so the body is let out of it and the swing to come is read afresh)
    if (sweepBtn && !S.btn && S.sw && (S.state === 'follow' || S.state === 'recover') && !(ctx.hitT != null && ctx.hitT >= S.sw.t0 - 0.1) && S.leader >= 0 && S.leader < IX.sweep) {
      S.state = 'recover'; S.tState = 0; S.again = true;
    }
    S.btn = !!sweepBtn;
    S.tState += dt;
    if (S.state === 'ready' || (S.state === 'recover' && S.again) || ((S.state === 'follow' || S.state === 'recover') && S.sw && t - S.sw.tC > 0.5 && S.quietBefore > 0.12)) {
      if (swinging) this.begin(t, dx, dy, dz);
    }
    S.quietBefore = S.speed < SENSE.vOn * 0.6 ? (S.quietBefore || 0) + dt : 0;
    const sw = S.sw;
    if (S.state === 'down') {
      // the swing so far: how far the blade has turned, about what, how fast, which way, how high
      const a = Math.exp(-dt / 0.12);
      sw.th += wmag * dt;
      sw.nx += wx * dt; sw.ny += wy * dt; sw.nz += wz * dt;
      sw.peak = Math.max(sw.peak, S.speed);
      const wgt = speed * speed * dt;
      sw.ry = sw.ry * a + Math.abs(wy) * wgt; sw.rw = sw.rw * a + wmag * wgt;
      sw.vx = sw.vx * a + vx * wgt; sw.vy = sw.vy * a + vy * wgt; sw.vz = sw.vz * a + vz * wgt; sw.vw = sw.vw * a + speed * wgt;
      sw.sy = sw.sy * a + sy * wgt; sw.hx = sw.hx * a + (grip.x - head.x + 0.08 * clamp(gvx, -3, 3)) * wgt; sw.hy = sw.hy * a + (grip.y - head.y) * wgt;
      sw.ww = sw.ww * a + wgt; sw.fx = sw.fx * a + faceX * wgt;
      // (how upright the blade is, near contact only: at the top of a backlift every bat lies flat)
      const wa = wgt * sstep(SENSE.flatFrom[0], SENSE.flatFrom[1], sw.prog);
      sw.ay = sw.ay * a + Math.abs(dy) * wa; sw.aw = sw.aw * a + wa;
      const feat = this.features(head, sweepBtn, foot, F);
      // contact: the blade pointing down (upright bat) or square out to the off side (bat across the line)
      const cx = mix(DOWN[0], ox, feat.cross), cy = mix(DOWN[1], oy, feat.cross), cz = mix(DOWN[2], oz, feat.cross), cl = hypot3(cx, cy, cz);
      const rem = Math.acos(clamp((dx * cx + dy * cy + dz * cz) / cl, -1, 1));
      // (how far past either of them: apart, so that a bat found to be going round flat has not gone past anything by that)
      const d0 = Math.acos(clamp((dx * DOWN[0] + dy * DOWN[1] + dz * DOWN[2]), -1, 1)), d1 = Math.acos(clamp((dx * ox + dy * oy + dz * oz), -1, 1));
      sw.min0 = Math.min(sw.min0, d0); sw.min1 = Math.min(sw.min1, d1);
      const by = mix(d0 - sw.min0, d1 - sw.min1, feat.cross);
      const prog = sw.prog = sw.th / (sw.th + rem + 1e-6);
      S.phase = Math.max(S.phase, 1 + clamp(prog, 0, 1));
      const vf = !blockOK ? SENSE.vIdle : sweepBtn ? SENSE.vSweep : SENSE.vFull;
      S.target = clamp(Math.max(sstep(vf[0], vf[1], sw.peak), blockOK ? this.blockEvidence(head, grip.z, dy) : 0), 0, 1) * sstep(0.02, 0.15, Math.max(...feat.scores));
      // (no shot is named until the blade has turned enough to tell)
      if (sw.th > 0.6) this.weigh(feat, dt, false);
      const past = by > 0.12 && sw.th > 0.5;
      const died = S.speed < SENSE.vQuiet && S.tState > 0.08;
      if (past || (hitNow && prog > 0.3) || S.tState > 0.7 || (died && prog > 0.5)) {
        S.state = 'follow'; S.tState = 0; sw.tC = t; sw.past = past ? by : 0; sw.vC = Math.max(1, S.speed); if (died) sw.stop = 0; S.phase = 2;
      } else if (died) { S.state = 'recover'; S.tState = 0; sw.tC = t; }
    } else if (S.state === 'follow') {
      if (S.speed > 0.8) sw.past += wmag * dt;
      S.phase = Math.max(S.phase, 2 + clamp(sw.past / SENSE.followFull, 0, 1));
      if (!S.locked) {
        // (the way through the ball still counts for a moment: lofted or along the ground, how hard)
        if (S.tState < 0.06) {
          const a = Math.exp(-dt / 0.12), wgt = speed * speed * dt;
          sw.peak = Math.max(sw.peak, S.speed); sw.stop = Math.min(sw.stop, sstep(SENSE.stops[0], SENSE.stops[1], S.speed / sw.vC));
          sw.vx = sw.vx * a + vx * wgt; sw.vy = sw.vy * a + vy * wgt; sw.vz = sw.vz * a + vz * wgt; sw.vw = sw.vw * a + speed * wgt;
          sw.fx = sw.fx * a + faceX * wgt; sw.ww = sw.ww * a + wgt;
          this.weigh(this.features(head, sweepBtn, foot, F), dt, false);
        } else { S.locked = true; this.weigh(null, dt, true); }
      } else {
        // (how hard it was is all that can still change: a bat that goes on round after the ball was no block)
        const f = S.feat, on = S.tState < SENSE.goesOn[2] ? sstep(SENSE.goesOn[0], SENSE.goesOn[1], sw.past) : 0;
        if (f && on > f.power) { f.power = on; scoreShots(f, f.scores); this.weigh(f, dt, false); } else this.weigh(null, dt, true);
      }
      const vf = !blockOK ? SENSE.vIdle : sweepBtn ? SENSE.vSweep : SENSE.vFull;
      S.target = Math.max(S.target, sstep(vf[0], vf[1], sw.peak)) * (S.leader >= 0 ? 1 : 0);
      // Hold the finish for as long as the player does. Measure both the grip
      // and blade against the head so moving around with the bat held still
      // does not collapse the pose. A stroke without a pause can go straight
      // back to guard.
      // (one that never stops has finished by then all the same)
      if (!sw.finish && S.tState > 0.15 && (S.quiet > 0.12 || S.tState > 0.6)) {
        sw.finish = { gx, gy, gz, dx, dy, dz };
      }
      const f = sw.finish, scale = S.stand / 1.62;
      const leftFinish = f && (hypot3(gx - f.gx, gy - f.gy, gz - f.gz) > 0.085 * scale
        || dx * f.dx + dy * f.dy + dz * f.dz < Math.cos(0.35));
      const bladeY = sy - head.y;
      sw.highBladeY = Math.max(sw.highBladeY ?? bladeY, bladeY);
      const g = S.guard;
      const gripDistance = hypot3(gx - g.gx, gy - g.gy, gz - g.gz);
      const atGuard = gripDistance < 0.13 * scale && dx * g.dx + dy * g.dy + dz * g.dz > Math.cos(0.55);
      // Also recognise someone resting the bat low in a new position after
      // playing the ball, without having stopped at the top to hold a finish.
      const lowered = sw.highBladeY - bladeY > 0.30 * scale;
      const resting = gy < -0.35 * scale && (dy < -0.75 || lowered);
      if (S.tState > 0.25 && (leftFinish || ((atGuard || resting) && S.quiet > 0.45))) {
        S.state = 'recover'; S.tState = 0;
      }
    } else if (S.state === 'recover') {
      S.target = 0;
      this.weigh(null, dt, true);
      if (S.E < 0.02) { S.state = 'ready'; S.tState = 0; S.phase = S.lift; S.phaseS = S.lift; S.locked = false; S.leader = -1; S.w.fill(0); S.g.fill(0); }
    }
    if (S.state === 'ready') { S.phase = S.lift; S.target = 0; S.feat = null; }

    // engagement: critically damped toward its target (quick in, gentle out)
    const om = S.target > S.E ? SENSE.rise : SENSE.fall;
    const acc = om * om * (S.target - S.E) - 2 * om * S.Ev;
    S.Ev += acc * dt; S.E = clamp(S.E + S.Ev * dt, 0, 1);
    if (S.E <= 0 && S.Ev < 0) S.Ev = 0;
    if (S.E >= 1 && S.Ev > 0) S.Ev = 0;
    // the phase the body is shown at: follows the bat's, never faster than a body moves
    const dph = S.phase - S.phaseS;
    S.phaseS += S.state === 'ready' ? dph * Math.min(1, dt / 0.05) : clamp(dph * Math.min(1, dt / 0.035), -12 * dt, 12 * dt);
    return this.out();
  }

  begin(t, dx, dy, dz) {
    const S = this.s;
    S.state = 'down'; S.tState = 0; S.phase = 1; S.locked = S.again = false;
    if (S.E < 0.05) { S.phaseS = 1; S.leader = -1; S.w.fill(0); S.g.fill(0); }
    S.sw = { t0: t, tC: t, th: 0, nx: 0, ny: 0, nz: 0, peak: 0, vC: 1, stop: 1, ry: 0, rw: 0, vx: 0, vy: 0, vz: 0, vw: 0, sy: 0, hx: 0, hy: 0, ay: 0, aw: 0, prog: 0, ww: 0, fx: 0, min0: 9, min1: 9, past: 0, lift0: S.lift };
  }

  // A slow, upright bat brought down in front of you (a block): a stroke too, though it is not swung.
  // (the hands out in front of the head, the blade hanging under them, after a pick-up)
  blockEvidence(head, gz, dy) {
    const S = this.s;
    return sstep(0.04, 0.22, head.z - gz) * sstep(0.6, 0.9, -dy) * sstep(0.25, 0.6, S.sw.lift0 + S.sw.th * 0.4);
  }

  // The features of the swing so far and the scores they give.
  features(head, sweepBtn, foot = null, flat = null) {
    const S = this.s, sw = S.sw, k = S.stand / 1.62, home = S.home;
    const nl = hypot3(sw.nx, sw.ny, sw.nz) || 1, vl = hypot3(sw.vx, sw.vy, sw.vz) || 1, hl = hypot2(sw.vx, sw.vz) || 1;
    const ww = sw.ww || 1;
    // the swing plane: the blade turning about the vertical is a bat across the line; near contact the bat lying flat says so too
    const turn = Math.max(Math.abs(sw.ny) / nl, sw.ry / (sw.rw || 1)), lies = sw.aw > 1e-6 ? (1 - sw.ay / sw.aw) * sstep(0, 0.3, sw.aw / ww) : 0;
    const cross = flat ? 1 : clamp(0.55 * sstep(0.35, 0.8, turn) + 0.45 * sstep(0.35, 0.75, lies), 0, 1);
    const fwd = home.z - head.z, down = S.stand - head.y;
    const sy = sw.sy / ww;
    const f = {
      cross, power: sstep(5, 11, sw.peak) * sw.stop, peak: sw.peak,
      // front or back foot: the head forward of / behind where you took guard; hardly moved: a low bat is forward, a high one back
      front: clamp(foot ?? fwd / 0.22, -1, 1) + sstep(0.75 * k, 0.4 * k, sy) * 0.35 - sstep(0.7 * k, 1.0 * k, sy) * 0.35,
      dirX: clamp(sw.vx / hl * sstep(0.15, 0.4, hl / vl) + SENSE.faceDir * sw.fx / ww, -1, 1), up: sw.vy / vl, fine: sw.vz / vl,
      faceX: sw.fx / ww,
      handX: sw.hx / ww, handY: sw.hy / ww,
      low: sstep(0.25 * k, 0.42 * k, down), lowBat: sstep(0.5 * k, 0.28 * k, sy),
      sense: sw.ny / nl, sweep: sweepBtn, flat,
      fwd, back: -fwd, lat: head.x - home.x, down, advance: sstep(0.55, 0.9, fwd), offOn: S.offOn, lift: S.lift, batY: sy,
    };
    f.scores = scoreShots(f, (S.feat && S.feat.scores) || new Array(NF));
    S.feat = f;
    return f;
  }

  // Shot weights toward the scores' (smoothed); once locked they only settle.
  weigh(feat, dt, locked) {
    const S = this.s;
    if (feat && !locked) {
      const lead = weighShots(feat.scores, S.leader, S.g);
      if (lead !== S.leader && lead >= 0) { if (S.leader >= 0) S.switches++; S.leader = lead; }
    }
    const fresh = S.E < 0.05 && !locked;
    const k = fresh ? 1 : Math.min(1, dt / SENSE.wTau);
    let sum = 0;
    for (let i = 0; i < NF; i++) { S.w[i] += (S.g[i] - S.w[i]) * k; sum += S.w[i]; }
    if (sum > 1e-6) for (let i = 0; i < NF; i++) S.w[i] /= sum;
  }

  // (the same object every frame, refilled: read it before the next update)
  out() {
    const S = this.s, o = this._out || (this._out = { state: '', phase: 0, engage: 0, weights: null, leader: null, lift: 0, feat: null, home: null, stand: 0, offOn: 0, quiet: 0 });
    o.state = S.state; o.phase = S.phaseS; o.engage = S.E; o.weights = S.w; o.leader = this.leader; o.lift = S.lift; o.feat = S.feat;
    o.home = S.home; o.stand = S.stand; o.offOn = S.offOn; o.quiet = Math.min(S.quiet, S.headQuiet);
    return o;
  }
}

// Capture time (s from its stance) for a phase: 1 -> the top of its backlift, 2 -> contact, 3 -> its finish.
// (For a video capture; the strokes the figures play have their own: strokes.js phaseTime.)
export function captureTime(phase, ev) {
  if (phase <= 1) return ev.top * clamp(phase, 0, 1);
  if (phase <= 2) return ev.top + (ev.contact - ev.top) * (phase - 1);
  return ev.contact + (ev.finish - ev.contact) * Math.min(1, phase - 2);
}

// Timing within the three phases of a stroke. The body leads a long swing,
// waits on a late cut and settles early on a block. The bat itself stays
// on its tracked or simulated path. Each curve passes through 0,1,2,3.
const TIMING = {
  //                  pickup, transfer, finish, lead elbow
  forward_defence:    [0.12, 0.38, 0.58, 0.84],
  back_defence:       [0.08, 0.24, 0.50, 0.56],
  straight_drive:     [0.22, 0.36, 0.16, 1],
  cover_drive:        [0.24, 0.40, 0.12, 1],
  lofted_drive:       [0.34, 0.28, -0.2, 0.94],
  back_foot_punch:    [0.16, 0.22, 0.35, 0.72],
  flick:              [0.14, 0.18, 0.08, 0.33],
  square_cut:         [0.24, 0.08, 0.18, 0.24],
  late_cut:           [0.12, -0.3, 0.34, 0.16],
  pull:               [0.26, 0.36, 0.04, 0.2],
  hook:               [0.32, 0.31, -0.15, 0.14],
  sweep:              [0.22, 0.42, 0.18, 0.12],
  slog_sweep:         [0.34, 0.46, -0.18, 0.16],
  reverse_sweep:      [0.28, 0.32, 0.12, 0.08],
};

export function bodyPhase(name, phase) {
  const p = clamp(phase, 0, 3), i = Math.min(2, Math.floor(p)), u = p - i;
  // Zero slope of the correction at each landmark avoids a kick at contact.
  return p + (TIMING[name]?.[i] ?? 0) * 4 * u * u * (1 - u) * (1 - u);
}

export function leadElbow(name) { return TIMING[name]?.[3] ?? 0; }
