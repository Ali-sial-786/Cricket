// Your own last strides as you bowl, posed (viewModes.js PlayerBowlerActor): off the left foot into the bound, the right one down
// behind the crease, turned out, he side-on over it; the left one out to the line, heel first, its leg braced; his hips round as the
// arm comes over; and, the ball gone, the right leg through and down in front of him. Your head and your hands are where the
// headset and the controllers have them: this is what is under them. When each foot lands is known ahead from the run-up
// (RunUp.timeTo), where it lands from the place it brings you to a stop at; and running in his strides are drawn out or
// shortened a little, so that it is his left foot he goes off. A foot that is down stays where it came down (footfall.js).
import * as THREE from 'three';
import { sstep, clamp, mix } from './anim.js';
import { strideOf, offPhase, ahead, RUN_FROM } from './gait.js';
import { foot, print, leave, past, far, stood, spot, HEEL } from './footfall.js';

const TAU = Math.PI * 2, { sin, cos, min, max, sqrt } = Math;
const _a = new THREE.Vector3();
// [a spinner off a few paces, a quick]: how far (m) you have to go still as his back foot and as his front one land; and where
// they do, from under your neck as you come to a stop: ahead of it, to his left, the way they point (rad, + to his left).
const BACK_AT = [0.66, 0.78], FRONT_AT = [0.15, 0.16], BACK = [[-0.44, -0.04, -1.2], [-0.6, -0.05, -1.05]], FRONT = [[0.22, 0.03, -0.16], [0.27, 0.04, -0.1]];
const BOUND = [0.38, 0.36];                              // s: his left foot down before the back one lands: the bound
const THROUGH = { t: 0.36, at: [0.1, -0.14, -0.1] };     // the back leg through, once the ball has gone: s, where to
const LENS = [0.75, 0.9, 1.1];                           // his strides in the run-up, of the length others run in: the shortest, what he likes, the longest
const WAITS = 0.9;                                       // s at the crease with the ball still in his hand: he stands up
const SIDE_ON = [0.95, 0.75], BACK_OFF = 0.14, SINK = 0.1;      // rad his pelvis is turned away as he lands, his trunk leans back; m his hips may be lower than your head has them
const HIPS = 0.6535, TRUNK = 0.62, HIP = 0.11;           // m from the head's joint down to the hip joints, along the trunk; a hip joint from the middle
const TOE_OFF = 0.5;                                     // m his hip is past a foot as it leaves the turf
const STRIKE = [0.32, 0.07];                             // rad his front foot's toe is up as its heel lands; s till it is flat
const UP = [0.12, 0.2, 0.26];                            // m a foot is lifted on its way: the last strides', the front one's, the one that comes through

export const deliveryState = () => ({ on: false, done: false, state: 'mark', c: 0.5, q: 0.5, m: 1, k: 0, T: new Float64Array(5), at: new Float64Array(4), n: 1e-9, stop: 0.5, rel: -1.5, gone: false, quiet: false, fa: 0.5,
  w: 1e-9, yaw: 1e-9, chest: 1e-9, lean: 1e-9, roll: 1e-9, sink: 1e-9, over: 1e-9, feet: [0, 1].map(() => Object.assign(foot(), { r0: 0.5, rv: 0.5 })) });

// Running in: his strides so long that his left foot comes down as he is a bound away from the back foot's landing. (Off his mark he goes on the foot that makes that easiest.)
export function measured(a, D, run, dt) {
  const was = D.state; D.state = run.state;
  if (run.state !== 'running' && run.state !== 'committed') { D.n = 0; return; }
  if (D.on) return;
  const G = a.G, sc = a.h.root.scale.y, S = run.spec, q = kindOf(run), T = run.timeTo(mix(BACK_AT[0], BACK_AT[1], q)) - mix(BOUND[0], BOUND[1], q), N = 10;
  if (T < 0.06) return;
  let left = 0;
  for (let i = 0; i < N; i++) { const v = min(S.top, max(run.speed, 0.05) + S.accel * T * (i + 0.5) / N) / sc; left += T / N * v / strideOf(v, S.accel / sc > 3.5 || v > RUN_FROM + 0.1 ? 1 : 0); }
  if (was === 'mark' && G.on <= 0) {
    const v = max(run.speed, 0.05) / sc, over = (l) => { const k = left + offPhase(l, ahead(G, G.feet[l ? 1 : 0], sc), v) / TAU; return Math.abs(k - Math.round(k)); };
    G.first = over(true) <= over(false) ? 1 : -1;
    return;
  }
  if (G.on <= 0) return;
  // (so many strides, the last part of the one he is in and whole ones: as many as he meant to take a moment ago, as long as they are of a length to run in)
  const part = 1 - a.phase / TAU; let n = part + max(0, Math.round(D.n - part));
  if (!(D.n > 0) || left / n < LENS[0] || left / n > LENS[2]) n = part + max(0, Math.round(left / LENS[1] - part));
  D.n = n;
  if (n > 0.12) G.len += clamp(clamp(left / n, LENS[0], LENS[2]) - G.len, -1.5 * dt, 1.5 * dt);
}
const kindOf = (run) => clamp((run.spec.top - 2.4) / 3.2, 0, 1);

// dt on. -> whether his legs are this one's (else: standing, or in his stride).
export function delivering(a, D, run, dt) {
  const st = run ? run.state : 'mark';
  if (!run || (st !== 'committed' && st !== 'crease')) { D.on = D.done = false; return false; }
  if (D.done) return false;
  if (!D.on) {
    // (from his stride, in the bound; at the latest as the back foot is due)
    if (st !== 'committed') { D.done = true; return false; }
    const q = kindOf(run), tb = run.timeTo(mix(BACK_AT[0], BACK_AT[1], q)), bound = mix(BOUND[0], BOUND[1], q);
    if (!(tb < 0.24 || (tb < bound + 0.04 && a.G.feet[0].on && a.phase < Math.PI))) return false;
    begin(a, D, run, q, tb);
  } else D.c += dt;
  const c = D.c;
  if (run.dist > 0) { D.stop = c + run.timeTo(0); for (let i = D.k; i <= D.m; i++) D.T[i] = c + run.timeTo(D.at[i]); }
  if (!D.gone && (run.bowled || c > D.stop + WAITS)) { D.gone = true; D.quiet = !run.bowled; D.rel = c; }
  if (D.gone) D.T[D.m + 1] = max(D.rel + THROUGH.t, D.T[D.m] + 0.26);
  return true;
}

function begin(a, D, run, q, tb) {
  const next = a.phase > Math.PI ? 0 : 1;                                        // (the foot that comes down next)
  D.on = true; D.gone = D.quiet = false; D.c = 0; D.q = q; D.k = 0; D.rel = -1; D.w = D.yaw = D.chest = D.roll = D.sink = D.over = 1e-9; D.lean = 0.08;
  // (his left one still to come down before the back one: one more step, if there is time for it)
  D.m = next ? 1 : tb > 0.16 ? 2 : 0;
  D.at[D.m] = mix(FRONT_AT[0], FRONT_AT[1], q); if (D.m > 0) D.at[D.m - 1] = mix(BACK_AT[0], BACK_AT[1], q);
  if (D.m > 1) { let lo = D.at[1], hi = run.dist; for (let i = 0; i < 12; i++) { const d = (lo + hi) / 2; if (run.timeTo(d) > 0.45 * tb) lo = d; else hi = d; } D.at[0] = hi; }
  D.fa = mix(FRONT[0][0], FRONT[1][0], q);
  for (let n = 0; n < 2; n++) D.feet[n].since = -1;
}

// How his body is over his feet by now: his trunk's lean forward and to his left, his pelvis turned, his chest where your arms leave it free (rad, + to his left).
// J: your neck; run: m you have to go; over: how far your bowling arm has come up over your head (0..1).
export function turning(a, D, J, run, dt, over) {
  const c = D.c, T = D.T, m = D.m, tb = m > 0 ? T[m - 1] : T[m] - 0.15, tf = T[m], r = D.gone ? max(D.rel, tf - 0.02) : 99;
  const into = sstep(tb - 0.3, tb - 0.01, c), come = D.quiet ? sstep(r, r + 0.5, c) : max(sstep(r - 0.06, r + 0.14, c), 0.75 * over * sstep(tb, tf, c), 0.3 * sstep(tf, tf + 0.5, c));
  const on = D.quiet || !D.gone ? 0 : sstep(r + 0.04, r + 0.26, c) * (1 - sstep(r + 0.36, r + 0.7, c)), side = mix(SIDE_ON[0], SIDE_ON[1], D.q), e = 14 * dt;
  D.w = min(1, D.w + dt / 0.15); D.over = over;
  const yaw = -side * into * (1 - come) + 0.32 * on, up = D.gone ? 1 - sstep(r + 0.1, r + 0.5, c) : 1;
  D.yaw += clamp(yaw - D.yaw, -e, e);
  D.chest = -0.5 * into * (1 - come) + 0.2 * on;
  D.lean = mix(0.08, -BACK_OFF, into) + ((BACK_OFF + 0.06) * max(sstep(tf, tf + 0.22, c), over * sstep(tb, tf, c)) + 0.06 * over) * up;
  D.roll = 0.12 * over * up;
  // (his head is where yours is: bent forward his hips are behind it, so no further than his front leg reaches out to its foot, down or about to be)
  const h = a.h, sc = h.root.scale.y, F = D.feet[0], w = F.down && D.k > m ? 1 : !F.down && D.k <= m ? sstep(0.35, 0.9, (c - F.t0) / max(0.05, tf - F.t0)) : 0;
  if (w > 0) {
    const z = F.down ? F.hz + cos(F.w) * HEEL * sc - J.z : D.fa * sc + D.at[m], y = J.y - a.sag - (HIPS + h.ankleHeight) * sc, x = sqrt(max(1e-4, reach(h, sc) ** 2 - y * y)), most = Math.asin(clamp((x - z - HIP * sc * sin(D.yaw)) / (TRUNK * sc), -0.4, 0.9)) / 0.8;
    if (most < D.lean) D.lean = mix(D.lean, max(-0.25, most), w);
  }
}

// His feet: down where they come down, or on their way there (into his G.feet's p..). J: your neck; run: m you have to go, and how fast. (The body is in its place; his hips sink as far as his front leg needs.)
export function strides(a, D, J, run) {
  const h = a.h, G = a.G, sc = h.root.scale.y, T = D.T, c = D.c, dist = run.dist, goes = (dist > 0 ? run.speed : 0) + a.drift.y;
  h.update();
  for (let n = 0; n < 2; n++) if (D.feet[n].since < 0) { const F = D.feet[n], g = G.feet[n]; if (g.on) print(F, g.x + sin(g.yaw) * HEEL * sc, g.z + cos(g.yaw) * HEEL * sc, g.yaw, sc, 0); else off(F, g, c, T[0], J, goes); }
  for (let n = 0; n < 2; n++) { const F = D.feet[n], i = D.k; if (!F.down && which(D, i) === n && c >= T[i] - 1e-6 && i <= last(D)) { place(D, i, J, dist, sc, F); print(F, F.tx, F.tz, F.tw, sc, c); D.k++; } }
  if (D.gone && D.k > D.m + 1) { D.on = false; D.done = true; }
  for (let n = 0; n < 2; n++) {
    const F = D.feet[n], i = D.k + (which(D, D.k) === n ? 0 : 1); if (!F.down || i > last(D)) continue;
    if (i === D.m + 1 ? c >= max(D.rel + 0.02, T[D.m] + 0.04) : (i === D.k && i > 0 && c >= T[i - 1] + 0.02) || past(h, F, n, 0) > TOE_OFF * sc || far(h, F, n, sc) > 0) off(F, G.feet[n], c, T[i], J, goes);
  }
  // (his hips no higher than the leg reaches down to the foot in front of him, down or about to be)
  let sink = 0;
  for (let n = 0; n < 2; n++) {
    const F = D.feet[n], i = min(last(D), D.k + (which(D, D.k) === n ? 0 : 1)), w = F.down ? 1 : sstep(0.4, 0.97, (c - F.t0) / max(0.05, T[i] - F.t0)); if (w <= 0) continue;
    const hip = h.worldPos(n ? 'hipR' : 'hipL', _a), on = F.down || i > D.m ? 0 : dist - D.at[i], x = (F.down ? F.hx + sin(F.w) * HEEL * sc : F.tx) - hip.x, z = (F.down ? F.hz + cos(F.w) * HEEL * sc : F.tz) - hip.z - on;
    if (z > 0) sink = max(sink, w * (hip.y - h.ankleHeight * sc - sqrt(max(0.1, reach(h, sc) ** 2 - x * x - z * z))));
  }
  D.sink = min(SINK * sc, sink);
  if (D.sink > 0) { h.bones.hips.position.y -= D.sink / sc; h.update(); }
  for (let n = 0; n < 2; n++) {
    const F = D.feet[n], g = G.feet[n];
    if (F.down) {
      // (his back foot, the front one down: up on its toe, turning with his hips, and drawn along on it if he goes on)
      const drag = n === 1 && D.k === D.m + 1 && D.m > 0;
      if (drag) { const o = far(h, F, n, sc) - 0.12 * sc; if (o > 0) F.hz += o; }
      stood(h, F, n, sc, drag ? 0.55 * sstep(T[D.m] - 0.02, T[D.m] + 0.16, c) : 0, D.yaw, 0);
      // (his front one: heel first)
      if (n === 0 && D.k === D.m + 1 && c - F.since < STRIKE[1]) heel(h, F, sc, -STRIKE[0] * (1 - sstep(0, STRIKE[1], c - F.since)));
    } else {
      const i = min(last(D), D.k + (which(D, D.k) === n ? 0 : 1)), at = i > D.m ? 0 : D.at[i]; F.t1 = max(T[i], F.t0 + 0.06); place(D, i, J, dist, sc, F);
      swing(h, F, c, J, F.tz - J.z - (i > D.m ? 0 : dist - at), i > D.m ? 0 : min(run.speed, sqrt(2 * run.opts.strideBrake * at)), sc, D.quiet ? 0.08 : UP[clamp(i - D.m + 1, 0, 2)], i === D.m ? STRIKE[0] : 0);
    }
    g.on = F.down; g.px = spot.x; g.py = spot.y; g.pz = spot.z; g.to = spot.yaw; g.pt = spot.pitch;
  }
}
const last = (D) => (D.gone ? D.m + 1 : D.m);
// Which foot landing i is: m his front one, the left; the ones before and after it by turns.
const which = (D, i) => (D.m - i) & 1;
const reach = (h, sc) => 0.985 * sc * (h.bones.kneeL.position.length() + h.bones.ankleL.position.length());
// Where landing i is to be (into F's t..).
function place(D, i, J, dist, sc, F) {
  const q = D.q, m = D.m;
  if (i > m) { const A = THROUGH.at; F.tx = J.x + A[1] * sc; F.tz = J.z + A[0] * sc; F.tw = A[2]; return; }
  if (i >= m - 1) {
    const P = i === m ? FRONT : BACK, A = P[0], B = P[1];
    F.tx = J.x + mix(A[1], B[1], q) * sc; F.tz = J.z + dist + (i === m ? D.fa : mix(A[0], B[0], q)) * sc; F.tw = mix(A[2], B[2], q);
    return;
  }
  F.tx = J.x + (which(D, i) ? -0.07 : 0.07) * sc; F.tz = J.z + dist - D.at[i] + 0.3 * sc; F.tw = 0.05;
}

// A foot leaves the turf (or is on its way already): from where it is, and as it is going then; along the pitch that is from his neck, which goes on at `goes` m/s.
function off(F, g, u, t1, J, goes) { leave(F, g, u, t1); F.since = 0; F.r0 = g.qz - J.z; F.rv = g.vz - goes; }
// ... on its way: with him along the pitch (to r1 m ahead of his neck, which is going at v1 by then), over the turf by `up`, the toe up by `strike` as it lands. -> spot
function swing(h, F, u, J, r1, v1, sc, up, strike) {
  const D = max(0.05, F.t1 - F.t0), q = clamp((u - F.t0) / D, 0, 1), q2 = q * q, q3 = q2 * q, h0 = 2 * q3 - 3 * q2 + 1, h1 = (q3 - 2 * q2 + q) * D, h2 = 1 - h0, h3 = (q3 - q2) * D;
  heel(h, F, sc, -strike, true); const x1 = spot.x, y1 = spot.y, b = sin(Math.PI * q);
  spot.z = J.z + h0 * F.r0 + h1 * F.rv + h2 * (r1 + spot.z - F.tz) - h3 * v1; spot.x = h0 * F.sx + h1 * F.vx * 0.5 + h2 * x1; spot.yaw = F.sw + angle(F.sw, F.tw) * h2;
  spot.pitch = h0 * F.sp + 1.5 * q * (1 - q) * (1 - q) * min(1, up * 6) - strike * sstep(0.45, 0.95, q);
  const s = sin(spot.pitch), under = (cos(spot.pitch) * h.ankleHeight + (s > 0 ? s * h.toeLength : -s * HEEL)) * sc;
  spot.y = max(under + 0.015 * sc * min(1, 4 * b), h0 * F.sy + h1 * F.vy * 0.5 + h2 * y1 + up * sc * b * b);
}
const angle = (a, b) => { const d = (b - a) % TAU; return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d; };
// A foot with its heel's end on its print (or on where that is to be), the toe up by -p. -> spot
function heel(h, F, sc, p, to = false) {
  const w = to ? F.tw : F.w, b = (HEEL * cos(p) + h.ankleHeight * sin(p)) * sc, x = to ? F.tx - sin(w) * HEEL * sc : F.hx, z = to ? F.tz - cos(w) * HEEL * sc : F.hz;
  spot.x = x + sin(w) * b; spot.z = z + cos(w) * b; spot.y = (h.ankleHeight * cos(p) - HEEL * sin(p)) * sc; spot.yaw = w; spot.pitch = p;
}
