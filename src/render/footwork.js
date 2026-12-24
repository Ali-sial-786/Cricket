// Where your feet are. Nothing tracks them, so they are worked out from what
// is tracked: they stay planted under you while your head moves within what
// a body can reach (lean, sway, a small crouch never shuffle them), and step,
// one at a time, picked up and put down, never slid, when it goes further:
//   head forward of the front foot     the front foot strides (the back foot stays)
//   further than a lunge reaches       the back foot comes up, then the front again: real steps down the pitch
//   the game takes you there at a run  (down the pitch, or back) three steps: the front foot, the back one up past it, the front one on again
//   head back over the back foot       the back foot goes back, the front foot follows
//   across                             both follow, the nearer one first
//   right down (a sweep)               a long stride with the back knee to go down behind it
// and during a stroke the feet do what that stroke's do (pattern: how far
// each goes from where it was, src/render/strokes.js ownFeet), as far as your
// head allows.
// Standing still for a while brings them back to a stance under you.
//
// Pure JS (no three.js), deterministic; its state is plain data (save / load).
// Tested in tests/footwork.test.js. World frame: the bowler is toward -Z, a
// right-hander faces +X, so the front (left) foot is the one nearer -Z.
import { copyOf } from './copyState.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, k) => a + (b - a) * k;
const hyp = (x, y) => Math.sqrt(x * x + y * y);      // (Math.hypot makes garbage in V8)
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

export const FEET = {
  back: 0.26, front: 0.1,        // m: back foot behind the head, front foot ahead of it, in the stance (crease.js CREASE.footBack; the front
                                 // foot close under you, so the bat you swing meets the ball before the pad: batting.js PLAYER_PAD)
  lunge: 0.45,                   // the front foot goes this much further for every metre the head leads the back foot
  reach: 0.9,                    // m: the head this far ahead of the back foot is a full lunge (crease.js CREASE.reach)
  backMin: 0.12,                 // m: the head nearer than this to the back foot (or behind it): the back foot goes back
  frontMin: -0.05, frontSlack: 0.27,  // m: the front foot at least this far ahead of the head (-: the head out over it); at most its place + this
  xLo: 0.0, xHi: 0.42,           // m: the head this far to the off side of the ankles is fine (it is out over the toes)
  sway: 0.18,                    // m: and in a stroke this much further to leg of them (half of it to off)
  maxStride: 1.0,                // m between the feet at most
  minApart: 0.24,                // m between the feet at least
  stepMin: 0.15, stepMax: 0.32,  // s a step takes (longer for a longer one)
  lift: 0.04, liftMore: 0.06,    // m a stepping foot is picked up (more for a long step)
  settleAfter: 0.8,              // s still (and upright) before the feet come back to a stance under you
  lead: 0.12, early: 0.15,       // s: a foot is put down where your head will be this much later; carried by the game he sets off this much earlier
  retarget: 3,                   // m/s: how fast the landing spot of a foot in the air may be moved (twice that if the game has just carried you along)
  teleport: 1.6,                 // m: further than this in one go is not a step (the rig was moved): the feet are just put there
  stumpX: 0.3, stumpZ: 0.27,     // the feet stay out of this box round the stumps (m, from the middle stump)
  kneelBack: 0.64, kneelSide: 0.2, kneelFront: 0.18,   // m: right down, the back foot behind your head (its knee goes down in front of it, under the hips), both to the leg side of it, the front one ahead
  kneelNear: 0.52, kneelFar: 0.95,                    // m: a back foot this far behind it is fine where it is (its knee can be down)
  kneelStride: 0.1, kneelOver: -0.05, kneelAhead: 0.42,   // m: and a front foot this far ahead of it (Stride: going down; Over: once it has been put there)
  turnStep: 0.45,                // rad: turned this far (the stick) past the way a planted foot points, it steps round
  turnJump: 0.5,                 // rad in one frame: not a turn but the rig put back: the feet go with it
  yawMaxL: 1.0, yawMaxR: 1.45,   // rad: the feet turned toward the bowler at most (front, back)
  // at a run (the game takes you along faster than from m/s), three steps (two for less than few m): when each sets off and how long
  // it takes (of the time it takes to get there; the last one lands late s after your head), how much of the way the first one covers
  // (m at most), how far round it the back foot passes, and the front one then round that (m), a stroke's stride at most (m), the way
  // the feet point as he runs (rad, front, back), no foot quicker than this (s a metre), your head
  // this far below standing, and as far again, for a kneeler's stride (m)
  run: { from: 2.2, go: [0, 0.18, 0.55], twoGo: [0, 0.3], len: [0.5, 0.62], late: 0.06, half: 0.5, most: 0.75, round: [0.12, 0.12], stride: 0.35, yaw: [0.6, 0.8], few: 0.7, perM: 0.17, bent: [0.2, 0.25] },
};

// (update's working frame: your head and the stance's turn; its own scratch points)
const _f = { hx: 0, hz: 0, cs: 1, sn: 0 };
const _pL = { x: 0, z: 0 }, _pR = { x: 0, z: 0 }, _tL = { x: 0, z: 0 }, _tR = { x: 0, z: 0 }, _q = { x: 0, z: 0 }, _pa = { x: 0, z: 0 }, _pb = { x: 0, z: 0 };
const xz = (o, x, z) => { o.x = x; o.z = z; return o; };
function toS(x, z, o) { const dx = x - _f.hx, dz = z - _f.hz; o.x = _f.hx + dx * _f.cs - dz * _f.sn; o.z = _f.hz + dx * _f.sn + dz * _f.cs; return o; }
function toW(o) { const dx = o.x - _f.hx, dz = o.z - _f.hz; o.x = _f.hx + dx * _f.cs + dz * _f.sn; o.z = _f.hz - dx * _f.sn + dz * _f.cs; return o; }
function rot(o, kx, kz, hx, hz, c2, s2) { const dx = o[kx] - hx, dz = o[kz] - hz; o[kx] = hx + dx * c2 + dz * s2; o[kz] = hz - dx * s2 + dz * c2; }
const lungeOf = (rz, hz) => clamp(rz - FEET.back - hz, 0, 0.7);
const air = (f) => (f.m ? (1 - f.m.k) * f.m.dur : 0.17) + 0.07;      // s until a step lands (this one, or one that sets off now), and a little more
const busy = (f, hurry) => f.m && f.m.k < (hurry ? 0.6 : 1);
const turnWant = (f, E, th) => (!f.m && E < 0.12 && Math.abs(angDiff(f.th0 ?? th, th)) > FEET.turnStep ? 1.01 + Math.abs(angDiff(f.th0 ?? th, th)) : 0);
function ease(k) { return k * k * k * (10 - 15 * k + 6 * k * k); }           // (no speed and no acceleration at either end)
function hop(k) { const a = k * (1 - k); return 16 * a * a; }

export class Footwork {
  constructor() { this.reset(); }
  reset() {
    const foot = () => ({ x: 0, y: 0, z: 0, yaw: 0, m: null });
    this.s = { init: false, L: foot(), R: foot(), hx: 0, hz: 0, vx: 0, vz: 0, cool: 0, anchor: null, steps: 0, knelt: false, led: false };
  }
  save() { return copyOf(this.s); }
  load(s) { this.s = copyOf(s); }

  // i: { hx, hz    your head along the ground (m)
  //      crouch    how far it is below standing (m)         quiet   s you and the bat have been still
  //      engage    0..1 a stroke is being played            pat     its feet: { Lx, Lz, Rx, Rz, yawL, yawR } against the stance, or null
  //      turn      rad the stroke has opened the hips (the feet pivot after them)
  //      heading   rad the stick has turned you from side-on (your stance turns with it; your feet step round)
  //      kneel     0..1 right down                          pin     { z, k }: your real back foot while a stumping is judged, or null
  //      carried   the game is carrying you along (across the crease, down the pitch), at vx, vz m/s: real steps, however low you are
  //      left      m it has still to take you down the pitch (+) or back (-), 0: no end to it known; low: you go right down there
  //      to        { x, z } where your head is going, if that is known (a monitor's), or null
  //      stumpsZ   the wicket's z (your feet stay out of it), or null
  //      maxStride m between the feet at most (legs only reach so far with the head where it is) }
  // The planner works in the frame of your stance (side-on, turned by `heading` about your head);
  // the feet themselves stay where they are planted in the world, so turning makes them step.
  // Returns { L, R }: { x, y (m off the turf), z, yaw (rad from side-on, world: + = toes turned toward the bowler), moving }.
  // out: an object to write the answer into (reused frame to frame), or a new one.
  update(dt, i, out = null) {
    const S = this.s, F = FEET, hx = i.hx, hz = i.hz;
    const ax = clamp(0.1 + 0.8 * (i.crouch || 0), 0.1, 0.3);
    // your stance's frame: side-on, turned by the stick about your head (toS: world -> stance, toW: back)
    const th = i.heading || 0, cs = Math.cos(th), sn = Math.sin(th);
    _f.hx = hx; _f.hz = hz; _f.cs = cs; _f.sn = sn;
    if (!S.init) { this.place(ax, th); S.hx = hx; S.hz = hz; S.vx = S.vz = 0; S.init = true; S.th = th; }
    // (a jump in the turn is the rig being put back, not a turn: the feet go round with it)
    const jump = angDiff(S.th ?? th, th);
    if (Math.abs(jump) > F.turnJump) {
      const c2 = Math.cos(jump), s2 = Math.sin(jump);
      for (let n = 0; n < 2; n++) {
        const f = n ? S.R : S.L;
        rot(f, 'x', 'z', hx, hz, c2, s2); f.yaw += jump; f.th0 = (f.th0 ?? 0) + jump;
        if (f.m) { rot(f.m, 'fx', 'fz', hx, hz, c2, s2); rot(f.m, 'tx', 'tz', hx, hz, c2, s2); f.m.yaw0 += jump; }
      }
    }
    S.th = th;
    // how fast you are going (smoothed; carried along by the game, just that), to lead a foot to where you will be when it lands
    const go = !!i.carried;
    if (go) { S.vx = i.vx || 0; S.vz = i.vz || 0; }
    else if (dt > 0) {
      const k = Math.min(1, dt / 0.08);
      S.vx += ((hx - S.hx) / dt - S.vx) * k; S.vz += ((hz - S.hz) / dt - S.vz) * k;
    }
    S.hx = hx; S.hz = hz;
    // (walking: going somewhere standing up, or carried along by the game; a lunge goes down as it goes forward)
    const sp = hyp(S.vx, S.vz), hurry = sp > 0.9 && ((i.crouch || 0) < 0.16 || go);
    const L = S.L, R = S.R;
    const E = i.engage || 0, kneel = i.kneel || 0, maxStride = kneel > 0.5 ? F.maxStride : clamp(i.maxStride ?? F.maxStride, 0.4, F.maxStride);
    if (i.left && Math.abs(i.vz || 0) > F.run.from) return this.runTo(dt, i, ax, th, out);
    S.run = null;
    // where the feet are (or are landing), in the stance's frame; how fast your head goes in it
    const pL = toS(L.m ? L.m.tx : L.x, L.m ? L.m.tz : L.z, _pL), pR = toS(R.m ? R.m.tx : R.x, R.m ? R.m.tz : R.z, _pR);
    const vx = S.vx * cs - S.vz * sn, vz = S.vx * sn + S.vz * cs;
    // the stroke's footwork is measured from where the feet were when it began (a foot already on its way: along the
    // pitch from where it set off, so a stride your head has called for is not made twice; the game has just carried you
    // here: from a stance under you, not from where the last step was going)
    if (go) S.led = true;
    if (E > 0.12 && i.pat) {
      if (!S.anchor) S.anchor = S.led ? { Lx: hx - ax + 0.03, Lz: hz - F.front, Rx: hx - ax, Rz: hz + F.back, pL: null, pR: null, done: false }
        : { Lx: pL.x, Lz: L.m ? toS(L.m.fx, L.m.fz, _q).z : pL.z, Rx: pR.x, Rz: R.m ? Math.min(pR.z, toS(R.m.fx, R.m.fz, _q).z) : pR.z, pL: null, pR: null, done: false };
    }
    else if (E < 0.06) S.anchor = null;

    // ---- where each foot ought to be (its own place if that is still fine)
    // (tL, tR: this call's own two objects, set in place: no garbage a frame)
    const Rz0 = pR.z, Lz0 = pL.z, Rx0 = pR.x, Lx0 = pL.x;
    // (carried along he steps in good time - ox, oz: that much further on - to where you will be just after it lands, but not past
    // where it leaves you, in `there` s)
    const there = !go ? 0 : i.left && S.vz ? Math.abs(i.left / S.vz) : 9, on = Math.min(F.early, there), ox = vx * on, oz = vz * on;
    const lR = go ? Math.min(there, air(R)) : F.lead, lL = go ? Math.min(there, air(L)) : F.lead;
    const tL = xz(_tL, Lx0, Lz0), tR = xz(_tR, Rx0, Rz0);
    let thrL = 0.05, thrR = 0.05;
    if (kneel > 0.5) {
      // right down: the back leg trails (its knee goes down), the front foot a stride ahead of it. A planted foot stays
      // wherever a knee can still go down behind you (to leg of it you may be further: that is where you kneel to sweep) / your
      // head still be over the front one; a stepping one goes to where your head will be as it lands
      const cx = i.to ? i.to.x : hx, cz = i.to ? i.to.z : hz;
      const kb = Rz0 - cz, kx = cx - Rx0, ka = cz - Lz0, kl = cx - Lx0;
      if (R.m || !(kb > F.kneelNear && kb < F.kneelFar && kx > -0.3 && kx < 0.45)) {
        const l = i.to ? 0 : R.m ? (1 - R.m.k) * R.m.dur : F.stepMax;
        xz(tR, cx + vx * l - F.kneelSide, cz + vz * l + F.kneelBack);
      }
      if (!L.m && ka > F.kneelStride) S.knelt = true;
      if (S.anchor) S.anchor.done = true;       // (these are the stroke's feet: getting up from it they do not go to the ones it has standing)
      if (L.m || !(ka > (S.knelt ? F.kneelOver : F.kneelStride) && ka < F.kneelAhead && kl > -0.15 && kl < 0.35)) {
        const l = i.to ? 0 : L.m ? (1 - L.m.k) * L.m.dur : F.stepMax;
        xz(tL, cx + vx * l - F.kneelSide + 0.1, cz + vz * l - F.kneelFront);
      }
    } else {
      S.knelt = false;
      // (and as soon as the game has put you down: a foot sent on to where you would have been comes back under you)
      const settle = (i.quiet > F.settleAfter || (S.led && !go)) && E < 0.05 && (i.crouch || 0) < 0.14;
      // back foot: fine anywhere from just behind the head to a full lunge behind it
      // (on the move the back foot keeps up; standing tall the legs do not reach a lunge)
      const b = Rz0 - hz - oz, bLo = settle ? 0.19 : F.backMin, bHi = Math.max(F.back + 0.1, Math.min(settle ? 0.42 : hurry ? 0.62 : F.reach, maxStride - 0.08));
      const offR = hx + ox - Rx0, offL = hx + ox - Lx0;
      const xLo = settle ? ax - 0.1 : F.xLo, xHi = settle ? ax + 0.1 : F.xHi;
      // (in a stroke of his own he sways over feet that stay where the stroke has them: they are not lifted and put back, over and over)
      const sway = !go && S.anchor && !S.anchor.done && i.pat && E > 0.12 ? F.sway : 0;
      if (b < bLo || b > bHi || offR < xLo - sway || offR > xHi + sway / 2) xz(tR, hx - ax + vx * lR, hz + F.back + vz * lR);
      // front foot: ahead of the head, further the more the head leads the back foot
      const want = F.front + F.lunge * lungeOf(tR.z, hz), a = hz + oz - Lz0;
      const aLo = settle ? F.front - 0.08 : F.frontMin, aHi = settle ? want + 0.1 : want + F.frontSlack;
      if (a < aLo || a > aHi || offL < xLo - 0.03 - sway || offL > xHi + 0.03 + sway / 2) xz(tL, hx - ax + 0.03 + vx * lL, hz - want + vz * lL);
      // a stroke: the feet the shot has, from where they were, as far as the head allows.
      // Each foot goes there once (again only if the shot turned out to be another one; while it
      // is in the air it follows the shot): after that it stays planted until your head moves it.
      if (S.anchor && !S.anchor.done && i.pat && E > 0.12) {
        const A = S.anchor, p = i.pat, pin = i.pin && i.pin.k > 0;
        const pl = hyp(p.Lx, p.Lz), pr = hyp(p.Rx, p.Rz);
        if (pr > 0.05 && !pin && b >= bLo && b <= bHi) {
          const z = clamp(A.Rz + p.Rz, hz + 0.08, hz + bHi), x = clamp(A.Rx + p.Rx, hx - F.xHi, hx - F.xLo + 0.05);
          if (!A.pR || R.m || hyp(x - A.pR.x, z - A.pR.z) > 0.2) { A.pR = xz(A.pR || {}, x, z); xz(tR, x, z); thrR = 0.06; }
        }
        if (pl > 0.05 && a >= aLo) {
          const ahead = F.front + 0.16 + F.lunge * lungeOf(tR.z, hz);
          const z = clamp(A.Lz + p.Lz, hz - ahead, hz - F.frontMin), x = clamp(A.Lx + p.Lx, hx - F.xHi - 0.1, hx - F.xLo + 0.2);
          if (!A.pL || L.m || hyp(x - A.pL.x, z - A.pL.z) > 0.2) { A.pL = xz(A.pL || {}, x, z); xz(tL, x, Math.min(z, tL.z)); thrL = 0.06; }
        }
      }
    }
    // never crossed, never on top of each other, never further apart than a stride
    if (tL.z > tR.z - 0.15) { if (tL.z !== Lz0) tL.z = tR.z - 0.3; else tR.z = tL.z + 0.3; }
    const st = hyp(tL.x - tR.x, tL.z - tR.z);
    if (st > maxStride) { tL.x = tR.x + (tL.x - tR.x) * maxStride / st; tL.z = tR.z + (tL.z - tR.z) * maxStride / st; }
    // (back in the world)
    toW(tL); toW(tR);
    // while a stumping is judged the back foot is where yours really is
    if (i.pin && i.pin.k > 0 && i.pin.z != null) { tR.z = mix(tR.z, i.pin.z, Math.min(1, i.pin.k)); thrR = 0.03; }
    // the wicket: a foot is never in it, and never behind it unless you have walked round there yourself
    if (i.stumpsZ != null) for (let n = 0; n < 2; n++) {
      const t = n ? tR : tL;
      if (Math.abs(t.x) >= F.stumpX) continue;
      const front = i.stumpsZ - F.stumpZ;
      if (hz < i.stumpsZ + 0.3) t.z = Math.min(t.z, t === tL ? front - 0.3 : front);
      else if (Math.abs(t.z - i.stumpsZ) < F.stumpZ) t.z = i.stumpsZ + F.stumpZ;
    }
    const eL = hyp(tL.x - L.x, tL.z - L.z), eR = hyp(tR.x - R.x, tR.z - R.z);
    // the rig was moved: no step covers that
    if (Math.max(eL, eR) > F.teleport) {
      this.place(ax, th); L.y = R.y = 0; L.m = R.m = null; S.anchor = null; S.cool = 0;
      return this.out(out);
    }
    // ---- start a step: one foot at a time (the other may go once this one is most of the way, when you are moving)
    const quick = hurry || kneel > 0.5;       // (or going right down)
    S.cool = quick ? 0 : Math.max(0, S.cool - dt);
    if (!busy(L, quick) && !busy(R, quick) && S.cool <= 0) {
      // (turned well past the way a planted foot points: it steps round, it does not spin on the spot)
      const nL = !L.m && eL > thrL ? eL / thrL : turnWant(L, E, th), nR = !R.m && eR > thrR ? eR / thrR : turnWant(R, E, th);
      if (nL > 0 || nR > 0) {
        // (both: going forward the front foot leads, going back the back foot, else the one further out;
        // turning round, one and then the other; taken to the leg side, the back foot, which has the bat beside it)
        const along = (toS(tL.x, tL.z, _q).z - pL.z) + (toS(tR.x, tR.z, _q).z - pR.z);
        const turning = Math.abs(angDiff(L.th0 ?? th, th)) > 0.2 || Math.abs(angDiff(R.th0 ?? th, th)) > 0.2;
        const front = nR <= 0 || (nL > 0 && (turning ? S.last !== 'L' : go && vx < -Math.abs(vz) ? S.last === 'R' : along < -0.05 || (along <= 0.05 && nL >= nR)));
        if (front) this.start(L, tL, eL, hurry); else this.start(R, tR, eR, hurry);
      } else if (!go && !L.m && !R.m) S.led = false;
    }
    // ---- move the stepping feet; planted feet do not move
    // (and as the stroke opens the hips, the back foot pivots round on its toe and the front foot opens)
    const open = Math.max(0, i.turn || 0);
    // (right down the front foot points more the way its knee goes, at the bowler)
    const yawL = Math.min(F.yawMaxL, 0.3 + 0.55 * Math.max(0, pR.z - pL.z - 0.45) + 0.4 * kneel + (S.anchor && i.pat ? i.pat.yawL * E : 0) + Math.min(0.7, open * 0.45));
    // (right down it is turned round on its toe by the kneel itself: BatterActor.kneelFoot)
    const yawR = Math.min(F.yawMaxR, -0.04 + ((S.anchor && i.pat ? i.pat.yawR * E : 0) + Math.min(1.4, open * 0.85)) * (1 - Math.min(1, kneel * 2)));
    this.move(dt, th, tL, tR, yawL, yawR, hurry);
    return this.out(out);
  }

  // The feet in the air go on to their landing spots (tL, tR: where each ought to be now); planted ones only pivot.
  // (yaws from side-on in the stance; in the world, a stepping foot turns to the way you are turned, a planted
  // one keeps the way it landed: it only pivots for the stroke)
  move(dt, th, tL, tR, yawL, yawR, hurry) {
    const S = this.s, F = FEET;
    for (let n = 0; n < 2; n++) {
      const f = n ? S.R : S.L, t = n ? tR : tL, yawS = n ? yawR : yawL, rate = n ? 5 : 1.5;
      const yawT = (!f.m && f.open ? Math.max(yawS, f.open) : yawS) + (f.m ? th : f.th0 ?? th);      // (open: landed from a run, the back foot stays the way it points)
      const m = f.m;
      if (m) {
        // the landing spot follows where the foot ought to be (you are still moving), while the foot
        // is up: less and less as it comes down, so it lands where it is going instead of sliding there
        const dx = t.x - m.tx, dz = t.z - m.tz, d = hyp(dx, dz), mv = Math.min(d, F.retarget * (S.led ? 2 : 1) * dt) * (1 - ease(m.k));
        if (d > 1e-6) { m.tx += dx / d * mv; m.tz += dz / d * mv; }
        m.k = Math.min(1, m.k + dt / m.dur);
        const e = ease(m.k), up = hop(m.k);
        f.x = mix(m.fx, m.tx, e) + (m.bx || 0) * up; f.z = mix(m.fz, m.tz, e) + (m.bz || 0) * up; f.y = m.fy * (1 - e) + m.lift * up;
        f.yaw = mix(m.yaw0, yawT, e);
        if (m.k >= 1) { f.m = null; f.y = 0; f.th0 = th; f.open = S.run && n ? yawS : 0; S.cool = hurry ? 0 : 0.05; }      // (it points the way you are turned as it lands)
      } else f.yaw += clamp(yawT - f.yaw, -rate * dt, rate * dt);
    }
  }

  // At a run (i.left m to go at i.vz m/s: the game takes you down the pitch, or back): real steps, timed to be there with
  // your head. The front foot half way, the back one up past it (behind it), the front one on to where it ought to be; going
  // back the other way about. The stride of the stroke you play, or a kneeler's, is part of the last ones.
  runTo(dt, i, ax, th, out) {
    const S = this.s, F = FEET, G = F.run, E = i.engage || 0, on = i.left > 0, left = Math.abs(i.left), p = E > 0.12 && i.pat ? i.pat : null;
    let r = S.run;
    if (!r || r.on !== on) r = S.run = { on, t: 0, n: 0, T: clamp(left / Math.max(1, Math.abs(i.vz || 0)), 0.12, 0.8), few: left < G.few, x: 0, z: 0 };
    r.t += dt;
    S.knelt = false; S.cool = 0;
    S.anchor = p ? S.anchor || { Lx: 0, Lz: 0, Rx: 0, Rz: 0, pL: null, pR: null, done: true } : null;     // (the stroke's own feet: these are they)
    // where the feet end up: your stance under your head where it will be then
    // (as far apart as a kneeler's if you go right down there, or are that low already)
    const low = clamp(Math.max(i.low || 0, ((i.crouch || 0) - G.bent[0]) / G.bent[1]), 0, 1);
    const tL = xz(_tL, mix(clamp(0.03 - ax + (p ? p.Lx : 0), -F.xHi - 0.1, 0.2 - F.xLo), 0.1 - F.kneelSide, low), mix(-F.front + (p ? clamp(p.Lz, -G.stride, 0) : 0), -F.kneelFront, low));
    const tR = xz(_tR, mix(-ax, -F.kneelSide, low), mix(F.back, F.kneelBack, low));
    for (let n = 0; n < 2; n++) {
      const t = n ? tR : tL, x = t.x, z = t.z;
      xz(t, _f.hx + x * _f.cs + z * _f.sn, _f.hz - i.left - x * _f.sn + z * _f.cs);
      if (i.stumpsZ != null && Math.abs(t.x) < F.stumpX) t.z = Math.min(t.z, i.stumpsZ - F.stumpZ - (n ? 0 : 0.3));
    }
    // the steps, each at its time (a foot still in the air, turned back half way, goes there from where it is)
    const lead = on ? S.L : S.R, last = on ? S.R : S.L, tLead = on ? tL : tR, tLast = on ? tR : tL, N = r.few ? 2 : 3;
    while (r.n < N && r.t >= r.T * (r.few ? G.twoGo : G.go)[r.n] && !(r.n === 2 && lead.m)) {
      const half = !r.few && r.n === 0, f = r.n === 1 ? last : lead, t = r.n === 1 ? tLast : tLead;
      if (half) { const dx = tLead.x - lead.x, dz = tLead.z - lead.z, k = Math.min(G.half, G.most / Math.max(1e-6, hyp(dx, dz))); r.x = lead.x + dx * k; r.z = lead.z + dz * k; }
      const to = half ? xz(_q, r.x, r.z) : t, by = r.few || half ? 0 : G.round[r.n - 1] * ((r.n === 1) === on ? -1 : 1), e = hyp(to.x - f.x, to.z - f.z);
      this.start(f, to, e, true);
      f.m.dur = clamp(r.n === N - 1 ? r.T + G.late - r.t : r.T * G.len[r.n], Math.max(0.13, e * G.perM), 0.4); f.m.bx = by * _f.cs; f.m.bz = -by * _f.sn;
      r.n++;
    }
    if (!r.few && r.n < 3) xz(tLead, r.x, r.z);       // (the leading foot's first step)
    this.move(dt, th, tL, tR, Math.min(F.yawMaxL, G.yaw[0] + (p ? p.yawL * E : 0)), mix(G.yaw[1], -0.04, low), true);
    return this.out(out);
  }
  // (a stance under you, as it is turned)
  place(ax, th) {
    const S = this.s, F = FEET, hx = _f.hx, hz = _f.hz;
    const a = toW(xz(_pa, hx - ax + 0.03, hz - F.front)), b = toW(xz(_pb, hx - ax, hz + F.back));
    S.L.x = a.x; S.L.z = a.z; S.R.x = b.x; S.R.z = b.z; S.L.yaw = 0.3 + th; S.R.yaw = -0.04 + th; S.L.th0 = S.R.th0 = th;
  }
  start(f, t, e, hurry) {
    const S = this.s, F = FEET;
    const dur = clamp(0.13 + 0.25 * e, F.stepMin, F.stepMax) * (hurry ? 0.85 : 1);
    f.m = { fx: f.x, fy: f.y, fz: f.z, tx: t.x, tz: t.z, k: 0, dur, lift: F.lift + F.liftMore * Math.min(1, e / 0.5), yaw0: f.yaw };
    S.steps++; S.last = f === S.L ? 'L' : 'R';
  }

  out(o = null) {
    const S = this.s;
    if (!o) return (this._out = { L: { x: S.L.x, y: S.L.y, z: S.L.z, yaw: S.L.yaw, moving: !!S.L.m }, R: { x: S.R.x, y: S.R.y, z: S.R.z, yaw: S.R.yaw, moving: !!S.R.m }, steps: S.steps });
    for (let n = 0; n < 2; n++) { const f = n ? S.R : S.L, d = n ? o.R : o.L; d.x = f.x; d.y = f.y; d.z = f.z; d.yaw = f.yaw; d.moving = !!f.m; }
    o.steps = S.steps;
    return (this._out = o);
  }
  // An object update() can write its answer into, frame after frame.
  static outObject() { return { L: { x: 0, y: 0, z: 0, yaw: 0, moving: false }, R: { x: 0, y: 0, z: 0, yaw: 0, moving: false }, steps: 0 }; }
}
