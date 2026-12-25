// Walking and running, for everybody on the ground: steps of the length and rate people really take at each speed, and a foot
// that is down stays exactly where it came down, whatever the body does over it: setting off, pulling up, turning. (The captured
// clips this took over from bounded along in 5.4 m strides, bent double, at every pace, and their standing foot slid or hovered.)
//
// One stride (phase 0..2 pi, 0: the left foot comes down) at speed v. While a foot is down its leg is solved to its print in the
// turf: heel first, flat, then up over the toe. In the air the thigh, the knee and the foot turn as they do in people
// walking and running at that speed (WALK, RUN: the usual gait-laboratory curves), joined to the step before and after without a
// jerk. The pelvis rises and falls as it must: over the straight leg at a walk, down into the knee and up off it at a run. The
// trunk turns against the legs, the arms swing with it, the head stays level. He leans into his start, back against his
// stop, and in to a turn.
//
// moveGait: a frame of it (Actor.gait); poseGait writes the figure's local rotations and where its hips are (metres of the 1.8 m
// figure); no matrices are read, nothing is made anew.
const TAU = Math.PI * 2, D = Math.PI / 180;
// What a figure's feet are doing (Actor.feet, actors.js).
export const FREE = 0, STAND = 1, HOLD = 2, GOING = 3, LEAVING = 4, PUT = 5;
const { sqrt, sin, cos, acos, atan2, min, max, abs } = Math;

// By speed (m/s). s: m a stride (two steps). d: how much of it each foot is down. hip: m, the hip joints' height (the mean at a walk; as
// a foot comes down, or leaves, at a run). out: m the ankle is ahead of the hip joint as it comes down. foot: the sole's pitch (deg, toe
// down +) coming down and leaving. thigh (deg forward), knee (deg bent), sole: in the air, at AIR. arm: how far it is back, on the
// whole, and how far it swings; elbow: the same, bent. lean, turn: the trunk's; tilt, yaw, list: the pelvis'; wide: m each foot is out from
// the line he goes along.
const WALK = [
  { v: 0.0, s: 0.36, d: 0.68, hip: 0.905, out: 0.05, foot: [-3, 14], thigh: [2, 5, 6, 6, 5, 4], knee: [16, 17, 15, 11, 7, 5], sole: [9, 6, 3, 1, -1, -2], arm: [2, 3], elbow: [12, 1], lean: 2, turn: 0.5, tilt: 4, yaw: 0.5, list: 0.6, wide: 0.105 },
  { v: 0.6, s: 0.86, d: 0.65, hip: 0.895, out: 0.17, foot: [-12, 36], thigh: [4, 12, 17, 18, 18, 16], knee: [44, 50, 43, 28, 13, 6], sole: [32, 21, 8, 0, -7, -11], arm: [4, 9], elbow: [15, 4], lean: 2, turn: 3, tilt: 5, yaw: 3, list: 2, wide: 0.085 },
  { v: 1.4, s: 1.46, d: 0.61, hip: 0.885, out: 0.285, foot: [-20, 50], thigh: [8, 17, 23, 26, 26, 25], knee: [60, 66, 57, 38, 17, 5], sole: [45, 29, 12, -1, -11, -18], arm: [5, 18], elbow: [22, 9], lean: 3, turn: 6, tilt: 6, yaw: 5, list: 4, wide: 0.07 },
  { v: 2.1, s: 1.8, d: 0.57, hip: 0.87, out: 0.34, foot: [-20, 52], thigh: [9, 22, 29, 32, 32, 29], knee: [64, 72, 63, 43, 20, 7], sole: [47, 32, 13, 0, -12, -18], arm: [6, 27], elbow: [40, 13], lean: 5, turn: 8, tilt: 7, yaw: 6, list: 4, wide: 0.06 },
];
const RUN = [
  { v: 0.0, s: 0.8, d: 0.5, hip: 0.885, out: 0.06, foot: [-3, 26], thigh: [0, 7, 11, 12, 10, 7], knee: [28, 36, 32, 23, 14, 9], sole: [22, 17, 9, 3, -1, -3], arm: [8, 9], elbow: [60, 5], lean: 5, turn: 4, tilt: 6, yaw: 1, list: 1, wide: 0.095 },
  { v: 1.2, s: 1.18, d: 0.46, hip: 0.878, out: 0.14, foot: [-7, 38], thigh: [-4, 7, 17, 23, 23, 18], knee: [42, 58, 56, 42, 23, 12], sole: [42, 38, 23, 8, -2, -7], arm: [10, 17], elbow: [74, 8], lean: 6, turn: 7, tilt: 7, yaw: 3, list: 3, wide: 0.075 },
  { v: 2.5, s: 1.92, d: 0.39, hip: 0.875, out: 0.2, foot: [-12, 44], thigh: [-7, 6, 21, 33, 34, 28], knee: [50, 74, 76, 58, 31, 14], sole: [54, 52, 34, 13, -3, -12], arm: [12, 24], elbow: [84, 11], lean: 7, turn: 10, tilt: 8, yaw: 4, list: 4, wide: 0.055 },
  { v: 3.2, s: 2.32, d: 0.342, hip: 0.875, out: 0.225, foot: [-10, 45], thigh: [-10, 5, 24, 38, 39, 31], knee: [55, 83, 85, 65, 34, 15], sole: [58, 57, 39, 15, -3, -12], arm: [13, 28], elbow: [88, 12], lean: 8, turn: 12, tilt: 8, yaw: 5, list: 4, wide: 0.05 },
  { v: 4.6, s: 3.12, d: 0.272, hip: 0.872, out: 0.25, foot: [-7, 45], thigh: [-14, 7, 30, 47, 48, 36], knee: [61, 95, 98, 76, 40, 16], sole: [65, 65, 46, 18, -2, -11], arm: [15, 34], elbow: [90, 14], lean: 10, turn: 14, tilt: 9, yaw: 6, list: 4, wide: 0.045 },
  { v: 6.5, s: 4.02, d: 0.218, hip: 0.868, out: 0.26, foot: [-3, 45], thigh: [-18, 8, 36, 56, 57, 41], knee: [66, 107, 110, 87, 45, 18], sole: [70, 72, 52, 22, -1, -10], arm: [17, 42], elbow: [92, 16], lean: 12, turn: 17, tilt: 10, yaw: 7, list: 4, wide: 0.04 },
  { v: 8.8, s: 4.65, d: 0.19, hip: 0.862, out: 0.27, foot: [0, 45], thigh: [-20, 14, 48, 70, 68, 47], knee: [78, 122, 122, 92, 46, 20], sole: [78, 76, 55, 24, -2, -8], arm: [18, 52], elbow: [92, 18], lean: 14, turn: 20, tilt: 11, yaw: 8, list: 4, wide: 0.035 },
];
const AIR = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1];        // how far through its swing (0: it leaves, 1: it comes down)
// (a row of plain numbers a speed, angles in radians; what they are: I_...)
const I_S = 0, I_D = 1, I_HIP = 2, I_OUT = 3, I_DOWN = 4, I_OFF = 5, I_TH = 6, I_ARM = 24, I_SW = 25, I_EL = 26, I_ES = 27, I_LEAN = 28, I_TURN = 29, I_TILT = 30, I_YAW = 31, I_LIST = 32, I_WIDE = 33, I_END = 34, NP = 36;       // (END: the thigh and the knee as the foot comes down, going along evenly)
const rows = (T) => T.map((g) => Float64Array.from([g.s, g.d, g.hip, g.out, ...[...g.foot, ...g.thigh, ...g.knee, ...g.sole, ...g.arm, ...g.elbow, g.lean, g.turn, g.tilt, g.yaw, g.list].map((x) => x * D), g.wide, 0, 0]));
const WALKS = { v: WALK.map((g) => g.v), row: rows(WALK) }, RUNS = { v: RUN.map((g) => g.v), row: rows(RUN) };
const P = new Float64Array(NP), P2 = new Float64Array(NP);
function at(T, v, out) {
  const V = T.v; let i = 0; while (i < V.length - 2 && v > V[i + 1]) i++;
  const a = T.row[i], b = T.row[i + 1], k = min(1.4, max(0, (v - V[i]) / (V[i + 1] - V[i])));
  for (let j = 0; j < NP; j++) out[j] = a[j] + (b[j] - a[j]) * k;
}
function strideIn(T, v) {
  const V = T.v; let i = 0; while (i < V.length - 2 && v > V[i + 1]) i++;
  const a = T.row[i][0], b = T.row[i + 1][0];
  return a + (b - a) * min(1.4, max(0, (v - V[i]) / (V[i + 1] - V[i])));
}
// Metres a stride at v m/s (for the 1.8 m figure). run: 0 walking .. 1 running; without it, as he would go at that speed.
export const RUN_FROM = 2.1;
export function strideOf(v, run = v > RUN_FROM ? 1 : 0) {
  return run <= 0 ? strideIn(WALKS, v) : run >= 1 ? strideIn(RUNS, v) : strideIn(WALKS, v) * (1 - run) + strideIn(RUNS, v) * run;
}

// How much of a stride a foot is down, running at v m/s.
export function strideDown(v) { at(RUNS, v, P); return P[I_D]; }

// What a figure keeps of his going from frame to frame. on: standing 0 .. 1 in his stride; arms: the same of his arms, which get going after his legs; run: walking 0 .. 1 running; lean: into his start
// (rad); bank: over to his left as he turns that way; way: which way he goes, from the way he faces (rad to the left; dir -1: backwards, the
// other way from there); hip: how far his hips turn that way; near: how much shorter his steps are, turning; k: and so in all, going sideways too; len: and as asked (longer or
// shorter, for a foot to come down where it is wanted); leans: how much of the lean and the bank he shows; feet: the left one and the
// right one, each: down in his stride (on), the end of its heel in the turf (x, z) and which way it points (yaw), when and how its leg was as it left;
// where the stride has its ankle (px, py, pz, world), which way it points (to) and its sole's pitch (pt). And standing (Actor.feet): held
// where it is (hx, hz: its ankle; hw: its yaw), as far off where his stance has it (ox, oz, ow), or st s into a step from there (sx, sz, sw; from sy up, its sole at sp).
// Last shown at (qx, qy, qz; qw, qp: its yaw and pitch), going at (vx ..); its place has jumped (jump; both of them: the gait's own): it goes
// over to the new one, e of the way there, from (ex ..) off it.
// cut: nothing to go on from (he was not seen); begin: something else had him up to now, and he goes from where that left his feet.
const footState = () => ({ on: false, set: false, x: 0.5, z: 0.5, yaw: 0.5, c: 0.5, a: 0.5, k: 0.5, so: 0.5, least: -1.5, inn: 0.5, turn: 0.5, px: 0.5, py: 0.5, pz: 0.5, to: 0.5, pt: 0.5,
  held: false, hx: 0.5, hz: 0.5, hw: 0.5, ox: 1e-9, oz: 1e-9, ow: 1e-9, st: -1.5, dur: 0.25, sx: 0.5, sy: 1e-9, sz: 0.5, sw: 0.5, sp: 1e-9, up: 0.05, tx: 0.5, ty: 0.5, tz: 0.5, tw: 0.5,
  qx: 0.5, qy: 0.5, qz: 0.5, qw: 0.5, qp: 0.5, vx: 1e-9, vy: 1e-9, vz: 1e-9, vw: 1e-9, vp: 1e-9, jump: false, e: 1.0001, ex: 0.5, ey: 0.5, ez: 0.5, ew: 0.5, ep: 0.5 });
export const gaitState = () => ({ on: 1e-9, arms: 1e-9, run: 1e-9, lean: 1e-9, bank: 1e-9, way: 1e-9, hip: 1e-9, near: 1e-9, k: 1.0001, len: 1.0001, leans: 1.0001, d: 0.501, mid: 0.401, dir: 1, v: 0.5, head: 0.5, x: 0.5, z: 0.5, vx: 0.5, vz: 0.5, turn: 1e-9, ahead: 1e-9,
  still: 0.5, go: false, set: false, left: false, cut: true, jump: false, begin: false, turns: false, mode: 0, first: 0, feet: [footState(), footState()] });       // (first: 1 / -1: he is to set off on his left / right foot; turns, said anew each frame: he is turning round as he goes, never going backwards)

// dt on, at speed v (m/s of the 1.8 m figure, who is sc times that), facing head (rad), at (x, z) metres: his stride's phase, from what it was. (A
// figure put somewhere else, or not seen for a while: from there.)
const GRAV = 9.81, LEAN = [-0.2, 0.34], BANK = 0.3, GO = 0.12, SET_OFF = 0.17, PULL_UP = 0.28, ARMS = 0.32, ROUND = 1.9, IN_STRIDE = 1.9;
const wrap = (a) => a - TAU * Math.round(a / TAU), toward = (a, b, most) => (b > a ? min(b, a + most) : max(b, a - most));
export function moveGait(g, dt, v, head, x, z, phase, sc = 1) {
  if (!(dt > 0)) return phase;
  const turn = wrap(head - g.head), dx = x - g.x, dz = z - g.z, far = sqrt(dx * dx + dz * dz), fresh = !g.set || far > 0.6 + 12 * dt;
  const acc = fresh ? 0 : max(-13, min(13, (v - g.v) / dt)), begin = g.begin && !fresh, was = begin ? min(1, v / 2.5) : g.on, go = v > GO || (v > 0.3 * GO && acc > 0.5);
  const turns = g.turns; g.begin = g.turns = false;
  if (fresh) { g.lean = g.bank = g.way = g.vx = g.vz = 0; g.dir = 1; g.cut = true; for (let i = 0; i < 2; i++) { const F = g.feet[i]; F.on = F.set = F.held = false; F.st = -1; F.ox = F.oz = F.ow = 0; } }
  g.go = go;
  g.on = fresh ? (go ? 1 : 0) : toward(was, go ? 1 : 0, dt / (go ? SET_OFF : PULL_UP));
  g.arms = fresh ? g.on : begin ? 0 : min(g.on, g.arms + dt / ARMS);
  const off = go && (was === 0 || begin) && !fresh;
  // (off his mark he runs from the first; to a walk again only once he is slow and no longer pulling up)
  const run = v > RUN_FROM + 0.1 || (acc > 3.5 && v > 0.02) ? 1 : v < RUN_FROM - 0.2 && abs(acc) < 1.5 ? 0 : g.run > 0.5 ? 1 : 0;
  g.run = fresh ? (v > RUN_FROM ? 1 : 0) : off ? run : toward(g.run, run, dt * (run ? 7 : 4));
  const ln = max(LEAN[0], min(LEAN[1], (0.36 + 0.26 * g.run) * atan2(acc, GRAV))), bk = max(-BANK, min(BANK, 0.7 * atan2(v * turn / dt, GRAV)));
  g.lean += (ln - g.lean) * (1 - Math.exp(-dt / (abs(ln) > abs(g.lean) ? 0.16 - 0.06 * g.run : 0.17)));
  g.bank += (bk - g.bank) * (1 - Math.exp(-dt / 0.12));
  // which way he goes (past square on: backwards)
  let flip = false;
  if (!fresh && far > 1e-5) {
    g.vx = dx / dt; g.vz = dz / dt;
    if (v > 0.08 && far > 0.2 * v * dt) {
      let w = wrap(atan2(dx, dz) - head - (g.dir < 0 ? Math.PI : 0));
      // (not if he is coming round to it, though)
      if (!turns && abs(w) - 0.25 * max(0, w < 0 ? -turn : turn) / dt > ROUND) { w = wrap(w - Math.PI); g.dir = -g.dir; g.way = wrap(g.way - Math.PI); if (abs(g.way) > ROUND) g.way = w; flip = true; }
      g.way = off || was === 0 ? w : toward(g.way, w, 9 * dt);
    }
  }
  const hip = g.way * 0.55 * min(1, max(0, v - 0.6) / 2.2); g.hip = fresh || off ? hip : toward(g.hip, hip, 5 * dt);
  // (turning sharply he gets round in short quick steps: no more than so far round in a stride)
  const s = sin(g.way - g.hip), S = strideOf(v, g.run), round = abs(turn) / dt / IN_STRIDE * S;
  g.near = toward(g.near, round > v ? 1 - max(0.2, v / round) : 0, 6 * dt);
  g.k = (1 - 0.42 * s * s) * (1 - g.near);
  g.still = v < 0.03 && abs(turn) < 0.05 * dt ? g.still + dt : 0; g.turn = fresh ? 0 : turn / dt;
  g.v = v; g.head = head; g.x = x; g.z = z; g.set = true;
  if (off) { if (begin) g.jump = true; return setOff(g, sc); }
  if (flip) { phase = TAU * g.mid - phase; g.jump = true; for (let i = 0; i < 2; i++) if (!g.feet[i].on) g.feet[i].c = g.dir > 0 ? g.d : 0; }
  phase += g.dir * dt * TAU * v / (S * g.k * g.len);
  return phase - TAU * Math.floor(phase / TAU);
}
// He sets off from where he stands: which foot steps out (the one he is told to, g.first; the one in the air; the one on the side he goes; the one
// behind; or by turns), the other one pushing off from where it is.
function setOff(g, sc) {
  const side = sin(g.way + (g.dir < 0 ? Math.PI : 0)), A = g.feet[0], B_ = g.feet[1], al = ahead(g, A, sc), ar = ahead(g, B_, sc);
  const left = g.first ? g.first > 0 : A.held !== B_.held ? B_.held : side > 0.35 ? true : side < -0.35 ? false : abs(al - ar) > 0.04 ? al < ar : !g.left;
  at(g.run ? RUNS : WALKS, g.v, P);
  const u = through(left ? ar : al, P[I_S] * g.k * g.len, g.dir < 0), d = P[I_D];
  g.left = left; g.first = 0; fromHeld(left ? B_ : A, true, sc); fromHeld(left ? A : B_, g.dir > 0 && 0.5 + u * d < d, sc);        // (at a walk the other is still down for a moment too)
  return TAU * (left ? 0.5 + u * d : u * d);
}
// The phase he would set off at, at v m/s, running, his left (or right) foot first and the other one a m ahead of him.
export function offPhase(left, a, v) {
  at(RUNS, v, P);
  return TAU * (through(a, P[I_S], false) * P[I_D] + (left ? 0.5 : 0));
}
// How far (m) that foot stands ahead of him, the way he goes.
export const ahead = (g, F, sc) => { const w = g.head + g.way + (g.dir < 0 ? Math.PI : 0); return F.held ? ((F.hx - g.x) * sin(w) + (F.hz - g.z) * cos(w)) / sc : 0; };
// How far through its time on the ground a foot is that is a m ahead of him, his stride s m (backwards that runs the other way).
const through = (a, s, back) => max(back ? 0.4 : 0.08, min(back ? 0.92 : 0.6, (P[I_OUT] + (back ? a : -a)) / (s * P[I_D])));
function fromHeld(F, down, sc) {
  F.on = F.set = down && F.held; F.least = -1.5;
  if (F.on) { F.yaw = F.hw; F.x = F.hx - sin(F.hw) * HEEL * sc; F.z = F.hz - cos(F.hw) * HEEL * sc; }
}

// Everything of one figure's going onto another's (a man handed from one figure to another).
export function copyGait(to, from) {
  for (const k in from) if (k !== 'feet') to[k] = from[k];
  for (let n = 0; n < 2; n++) { const a = to.feet[n], b = from.feet[n]; for (const k in b) a[k] = b[k]; }
}

// His going in a mirror, x turned round (a left-armer's run-up is worked out as a right-armer's). His stride is half a turn on, too.
const ACROSS = ['x', 'yaw', 'inn', 'turn', 'px', 'to', 'hx', 'hw', 'ox', 'ow', 'sx', 'sw', 'tx', 'tw', 'qx', 'qw', 'vx', 'vw', 'ex', 'ew'];
export function mirrorGait(g) {
  g.x = -g.x; g.vx = -g.vx; g.head = -g.head; g.bank = -g.bank; g.first = -g.first; g.way = -g.way; g.hip = -g.hip; g.left = !g.left;
  const a = g.feet[0]; g.feet[0] = g.feet[1]; g.feet[1] = a;
  for (let n = 0; n < 2; n++) for (let i = 0; i < ACROSS.length; i++) g.feet[n][ACROSS[i]] *= -1;
}

// The figure (the same bones for everyone): his thigh and shin, his hip joints from the hips' bone, his foot (m).
const B = { set: false, l1: 0.5, l2: 0.5, hx: 0.5, hy: 0.5, hz: 0.5, ankle: 0.5, toe: 0.5, base: 0.5 };
export const HEEL = 0.11;     // m from the ankle back to the heel's end (the boot's, what touches as it rolls: tests/gait.test.js holds it to the model)
function build(h) {
  const b = h.bones, hip = b.hipL.position;
  B.l1 = -b.kneeL.position.y; B.l2 = -b.ankleL.position.y; B.hx = abs(hip.x); B.hy = hip.y; B.hz = hip.z;
  B.ankle = h.ankleHeight; B.toe = h.toeLength; B.base = b.hips.parent.position.y; B.set = true;
  for (let i = 0; i < WALK.length; i++) steady(WALKS, i, 0);
  for (let i = 0; i < RUN.length; i++) steady(RUNS, i, 1);
}
// How his left leg is as its foot comes down, at that speed of the table, going along evenly (poseGait's own sums).
function steady(T, i, run) {
  P.set(T.row[i]); _run = run; _v = max(0.05, T.v[i]); _ht = 0;
  const mid = cos(Math.PI * P[I_D]), down = P[I_DOWN], H = { x: 0, y: 0, z: 0, w: 1, set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; } };
  qset(H, P[I_TILT], -P[I_YAW], P[I_LIST] * mid);
  turned(H, 0, B.hy, B.hz); const jy = _o[1]; turned(H, B.hx, B.hy, B.hz);
  standing(0, hipsAt(0) + _o[1] - jy, P[I_WIDE] - _o[0] - (0.008 + 0.014 * (1 - run)) * min(1, _v) * mid, P[I_OUT] - cos(down) * HEEL - sin(down) * B.ankle - _o[2] + B.hz, TOE_OUT);
  T.row[i][I_END] = _s[0]; T.row[i][I_END + 1] = _s[1];
}

// A leg: the thigh's angle forward, the knee's bend, the sole's pitch, how far the leg is in or out, how far it is turned (rad) -> _s.
const NS = 5, _s = new Float64Array(NS), _t0 = new Float64Array(NS), _t1 = new Float64Array(NS), _d0 = new Float64Array(3), _d1 = new Float64Array(3);
// ... with its foot down, u of the way through (0: it comes down, 1: it leaves), the end of the heel at (hx, hz) from the hip joint, which
// is hy over the turf, the foot turned by yaw. up: how far (rad) that heel is up already: it does not go down again. -> m he is short of reaching it.
function standing(u, hy, hx, hz, yaw, up = -1.5) {
  const w = 1 - _run, f0 = 0.1 + 0.05 * w, f1 = 0.3 + 0.22 * w, fx = sin(yaw), fz = cos(yaw);
  let pitch = u < f0 ? P[I_DOWN] * (1 - u / f0) * (1 - u / f0) : u > f1 ? P[I_OFF] * ((min(1, u) - f1) / (1 - f1)) ** (1.6 + 0.4 * w) : 0;
  if (pitch < up) pitch = up;
  const L = (0.99 - 0.008 * _run) * (B.l1 + B.l2), most = 1.1 + (min(1.1, P[I_OFF] + 0.3) - 1.1) * _run;
  let x = 0, y = 0, z = 0, over = 0;
  // (over the heel, or over the toe: whichever stays put; further up on the toe, as far as he needs to reach it and no more)
  const least = pitch;
  for (let i = 0; i < 6; i++) {
    const c = cos(pitch), s = sin(pitch), f = pitch >= 0 ? HEEL + B.toe - c * B.toe + s * B.ankle : c * HEEL + s * B.ankle;
    x = hx + fx * f; z = hz + fz * f; y = hy - (c * B.ankle + (pitch >= 0 ? s * B.toe : -s * HEEL));
    const r = sqrt(x * x + y * y + z * z); over = r - L;
    if (pitch < 0 || abs(over) < 1e-4 || (over < 0 && pitch <= least) || (over > 0 && pitch >= most)) break;
    const per = ((x * fx + z * fz) * (s * B.toe + c * B.ankle) + y * (s * B.ankle - c * B.toe)) / r;      // (m a rad: how much nearer that brings his ankle; one ahead of him, going backwards, hardly)
    if (per > -0.06) break;
    pitch = max(least, min(most, pitch + over / max(0.12, -per)));
  }
  // (the leg turned part of the way with its foot; its heel comes up as his shin leans over it further than an ankle bends: setting off he drives off his toes)
  const t = _ht + 0.45 * yaw, ct = cos(t), st = sin(t), flat = pitch; let x1 = x * ct - z * st, want = 0, p0 = 0, g0 = 0;
  solve(x * st + z * ct, sqrt(x1 * x1 + y * y));
  for (let i = 0; i < 4 && pitch < most; i++) {
    const has = _s[1] - _s[0] - pitch;
    if (i === 0) { if (has <= BENDS) break; want = leansOver(has); }
    const g = has - want, sl = i === 0 ? 2 : (pitch - p0) / (g0 - g); if (abs(g) < 2e-3) break;
    p0 = pitch; g0 = g; pitch = max(flat, min(most, pitch + g * (sl > 0.5 && sl < 6 ? sl : 2))); if (pitch === p0) break;
    const c = cos(pitch), s = sin(pitch), f = pitch >= 0 ? HEEL + B.toe - c * B.toe + s * B.ankle : c * HEEL + s * B.ankle;
    x = hx + fx * f; z = hz + fz * f; y = hy - (c * B.ankle + (pitch >= 0 ? s * B.toe : -s * HEEL)); x1 = x * ct - z * st; over = -1;
    solve(x * st + z * ct, sqrt(x1 * x1 + y * y));
  }
  _s[2] = pitch; _s[3] = atan2(x1, y); _s[4] = yaw;
  return over;
}
const BENDS = 29 * D, GIVES = 3.5 * D;        // rad a shin leans over its foot before the heel starts to come up; half of what it gives from there on
// How far (rad) a shin leans over its foot that would lean over it a: no further than an ankle bends (the heel comes up instead).
export function leansOver(a) { const e = a - BENDS; return e <= 0 ? a : e < 4 * GIVES ? a - e * e / (8 * GIVES) : BENDS + 2 * GIVES; }
// The thigh and knee that put the ankle z ahead of and y below the hip joint.
function solve(z, y) {
  const l1 = B.l1, l2 = B.l2, r = min(sqrt(z * z + y * y), (l1 + l2) * 0.9995), at = atan2(z, y);
  const a = acos(min(1, max(-1, (l1 * l1 + r * r - l2 * l2) / (2 * l1 * r)))), b = acos(min(1, max(-1, (l2 * l2 + r * r - l1 * l1) / (2 * l2 * r))));
  _s[0] = at + a; _s[1] = a + b;
}
// The hips' height (the joints', m) at phase p (0..1) of the stride: over the straight leg at a walk, thrown from foot to foot at a run.
const WALK_RISE = 0.02;
let _v = 1, _run = 0, _ht = 0;            // (_ht: rad the legs' own planes are turned with his hips)
function hipsAt(p) {
  const d = P[I_D], q = p - Math.floor(p * 2) / 2;                       // (twice a stride)
  let run = 0;
  if (_run > 0) {
    const T = P[I_S] / max(0.8, _v), dd = min(d, 0.46), tf = (0.5 - dd) * T;
    run = q < dd ? -(GRAV * tf * dd * T / TAU) * sin(Math.PI * q / dd) : GRAV * tf * tf / 2 * ((q - dd) / (0.5 - dd)) * (1 - (q - dd) / (0.5 - dd));
  }
  return P[I_HIP] + _run * run + (1 - _run) * WALK_RISE * min(1, _v / 1.4) * cos(TAU * 2 * (p - 0.3));
}

// (how that leg was as its foot left the turf)
function left(t, F) { t[0] = F.a; t[1] = F.k; t[2] = F.so; t[3] = F.inn; t[4] = F.turn; }
// A leg in the air, q of the way through its swing, from how it left (_t0, turning at _d0) to how it will come down (_t1, _d1) -> _s.
// (where it will come down otherwise than going along evenly -- leaning into his start, pulling up -- the leg goes there all the way, not at the last)
const PASS = AIR.map((q) => q * q * (3 - 2 * q));
let _own = 0;
function swing(k, i) {
  const x = P[I_TH + 6 * k + i - 1];
  return k > 1 ? x : max(k ? KNEE_LEAST : -9, x + (_t1[k] - P[I_END + k]) * PASS[i] * _own);
}
function swinging(q, turned, near) {
  let i = 0; while (i < AIR.length - 2 && q > AIR[i + 1]) i++;
  _own = max(min(1, 1.4 * near), max(0, turned) * max(0, turned));
  const x0 = AIR[i], w = AIR[i + 1] - x0, u = (q - x0) / w, u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = (u3 - 2 * u2 + u) * w, h01 = 3 * u2 - 2 * u3, h11 = (u3 - u2) * w;
  for (let k = 0; k < 3; k++) {
    const a = i === 0 ? _t0[k] : swing(k, i), b = i === 6 ? _t1[k] : swing(k, i + 1);
    const s0 = i === 0 ? _d0[k] : (b - (i === 1 ? _t0[k] : swing(k, i - 1))) / (AIR[i + 1] - AIR[i - 1]), s1 = i === 6 ? _d1[k] : ((i === 5 ? _t1[k] : swing(k, i + 2)) - a) / (AIR[i + 2] - AIR[i]);
    _s[k] = h00 * a + h10 * s0 + h01 * b + h11 * s1;
  }
  const e = q * q * (3 - 2 * q);
  _s[3] = _t0[3] + (_t1[3] - _t0[3]) * e; _s[4] = _t0[4] + (_t1[4] - _t0[4]) * e;
  if (turned < 1) _s[0] += (0.5 * (_t0[0] + _t1[0]) + 0.25 - _s[0]) * (1 - max(0.3, turned)) * min(1, 6 * q * (1 - q));        // (going sideways: the knee up and down, not through)
}
// (that foot never into the turf on its way: the ankle up as far as its sole needs, a little over it)
const CLEAR = 0.018;
function clear(q, hy) {
  const a = _s[0], k = _s[1], so = _s[2], c = cos(so), s = sin(so), y = B.l1 * cos(a) + B.l2 * cos(a - k), ci = cos(_s[3]);
  const need = CLEAR * min(1, 5 * q, 8 * (1 - q)) - (hy - y * ci - c * B.ankle - max(s * B.toe, -s * HEEL)), up = 0.5 * (need + sqrt(need * need + 1e-4 * min(1, 10 * q, 10 * (1 - q))));
  if (up > 5e-4) solve(B.l1 * sin(a) + B.l2 * sin(a - k), y - up / ci);
}

// He stands at (x, z), sc times the 1.8 m figure. phase: rad; g: gaitState (moveGait has been called).
const TOE_OUT = 0.1, LOST = 0.75, SHORT = 0.012, TWIST = 1.05, KNEE_LEAST = 0.06, SIT = 0.45;          // (SIT: m lower a rad he leans back, pulling up, his feet out ahead of him, or sideways or backwards into his start)
export function poseGait(h, g, phase, x, z, head, sc) {
  if (!B.set) build(h);
  x += g.vx * g.ahead; z += g.vz * g.ahead;                             // (posed for a moment ahead: pose LOD)
  const v = g.v, run = _run = g.run; _v = max(0.05, v);
  if (run < 1) at(WALKS, v, P); else at(RUNS, v, P);
  if (run > 0 && run < 1) { at(RUNS, v, P2); for (let j = 0; j < NP; j++) P[j] += (P2[j] - P[j]) * run; }
  const b = h.bones, p = phase / TAU - Math.floor(phase / TAU), d = g.d = P[I_D], along = cos(g.way - g.hip), si = 1 - along * along, under = max(si, g.near);
  P[I_S] *= g.k * g.len; P[I_WIDE] += 0.11 * si; P[I_OUT] += (P[I_S] * d / 2 - P[I_OUT]) * under; _ht = 0.55 * g.hip;          // (sideways: shorter steps, his feet apart, never crossed, and flat)
  P[I_DOWN] *= 1 - 0.8 * under; P[I_OFF] *= 1 - 0.4 * under; g.mid = 2 * P[I_OUT] / P[I_S];
  const w = 1 - run, cy = cos(TAU * p), mid = cos(TAU * (p - d / 2));
  // (his lean is the way he goes: into his start and against his stop, whichever way he faces)
  const W = g.way + (g.dir < 0 ? Math.PI : 0), into = g.lean * g.leans, lean = into * cos(W), bank = g.bank * g.leans + into * sin(W);
  P[I_HIP] -= SIT * (into < 0 ? -into : into * (1 - max(0, cos(W)))) + B.hx * abs(sin(bank));         // (and over to the side, for the leg on the outside to reach)
  const tall = cos(lean) * cos(bank), hy = hipsAt(p) * tall, sway = (0.008 + 0.014 * w) * min(1, _v) * mid + hy * sin(bank), fore = hy * sin(lean);
  const tilt = P[I_TILT] + lean, yaw = g.hip - P[I_YAW] * cy, list = P[I_LIST] * mid - bank;
  const H = b.hips.quaternion;
  qset(H, tilt, yaw, list);
  turned(H, 0, B.hy, B.hz);
  const jy = _o[1], ch = cos(head), sh = sin(head), sw = sin(g.way), cw = cos(g.way);             // (jy: the two joints' middle, from the hips' bone)
  for (let n = 0; n < 2; n++) {
    const sg = n ? -1 : 1, leg = n ? b.hipR : b.hipL, knee = n ? b.kneeR : b.kneeL, ank = n ? b.ankleR : b.ankleL, F = g.feet[n];
    // his hip joint, from where he stands, turned as the pelvis is
    turned(H, sg * B.hx, B.hy, B.hz);
    const jx = _o[0] + sway, jz = _o[2] - B.hz + fore, up = _o[1] - jy;
    let c = p - (n ? 0.5 : 0); c -= Math.floor(c);
    // where the end of its heel would be, u of the way through, had he gone at this speed all along: from where he stands
    const down = P[I_DOWN], reach = P[I_OUT], back = cos(down) * HEEL + sin(down) * B.ankle, side = sg * P[I_WIDE], fy = sg * TOE_OUT + g.hip + 0.15 * (g.way - g.hip);
    // (down it comes at the start of its time, and once: as he slows, the feet are down for longer, but one that has left has left)
    let on = c < d && (F.on || !F.set || (g.dir > 0 ? c < 0.5 * d : c > 0.5 * d));
    if (on) {
      const u = c / d, al = reach - P[I_S] * d * u, nx = side + sw * al, nz = cw * al - back;
      if (!F.on || !F.set) {
        if (F.set && (F.e < 1 || (g.dir > 0 ? c > 0.2 * d : c < 0.8 * d))) F.jump = true;             // (down before its time)
        F.on = F.set = true; F.x = x + sc * (nx * ch + nz * sh); F.z = z + sc * (nz * ch - nx * sh); F.yaw = head + fy; F.least = -1.5;
      }
      let ex = (F.x - x) / sc, ez = (F.z - z) / sc; const lx = ex * ch - ez * sh, lz = ex * sh + ez * ch;
      ex = lx - nx; ez = lz - nz;
      if (ex * ex + ez * ez > LOST * LOST) { F.x = x + sc * (nx * ch + nz * sh); F.z = z + sc * (nz * ch - nx * sh); F.yaw = head + fy; F.jump = true; standing(u, hy + up, nx - jx, nz - jz, fy); }
      else {
        let yr = F.yaw - head; yr -= TAU * Math.round(yr / TAU);
        // (he turns, or goes another way, over it: past what his hip gives, or his leg reaches, he picks it up there and then)
        // (running straight on that is only his toe leaving a moment early, the leg behind him: it swings on from there)
        if (standing(u, hy + up, lx - jx, lz - jz, yr, g.dir > 0 ? F.least : -1.5) > SHORT || abs(yr - g.hip) > TWIST) { on = false; F.jump = g.dir < 0 || under > 0.1 || u < 0.6 || abs(yr - g.hip) > TWIST; }
      }
      if (on) { F.c = c; F.a = _s[0]; F.k = _s[1]; F.so = F.least = _s[2]; F.inn = _s[3]; F.turn = _s[4]; }
    }
    if (!on) {
      if (F.on && F.e < 1) F.jump = true;
      F.on = false;
      // (from when it left; how that was, how it will come down, and how fast it was turning, and will be)
      const c0 = !F.set ? (g.dir > 0 ? d : 1) : g.dir > 0 ? min(F.c, d) : 1 + max(0, F.c), e = 0.02, air = g.dir > 0 ? 1 - c0 : c0 - d, f = air / (e * d), p0 = n ? 0.5 : 0, al1 = reach - P[I_S] * d, st = P[I_S] * d * e;
      const h1 = hipsAt(p0 + d) * tall + up, h0 = hipsAt(p0) * tall + up, x1 = side + sw * al1 - jx, z1 = cw * al1 - back - jz, x0 = side + sw * reach - jx, z0 = cw * reach - back - jz;
      standing(1 - e, hipsAt(p0 + d - e * d) * tall + up, x1 + sw * st, z1 + cw * st, fy); _d0[0] = -_s[0]; _d0[1] = -_s[1]; _d0[2] = -_s[2];
      standing(1, h1, x1, z1, fy); for (let i = 0; i < 3; i++) _d0[i] = (_d0[i] + _s[i]) * f;
      if (F.set && g.dir > 0) left(_t0, F); else _t0.set(_s);
      standing(e, hipsAt(p0 + e * d) * tall + up, x0 - sw * st, z0 - cw * st, fy); _d1[0] = _s[0]; _d1[1] = _s[1]; _d1[2] = _s[2];
      standing(0, h0, x0, z0, fy); for (let i = 0; i < 3; i++) _d1[i] = (_d1[i] - _s[i]) * f;
      if (F.set && g.dir < 0) left(_t1, F); else _t1.set(_s);             // (backwards: it left from this end)
      // (a knee straightening as it leaves, or as it came down: never past straight)
      // (and his thigh the less quickly for it, as his foot goes on at the same pace)
      const k0 = max(_d0[1], -max(0, _t0[1] - KNEE_LEAST) / (0.148 * AIR[1])), k1 = min(_d1[1], max(0, _t1[1] - KNEE_LEAST) / (0.148 * (1 - AIR[6])));
      _d0[0] += 0.5 * (k0 - _d0[1]); _d0[1] = k0; _d1[0] += 0.5 * (k1 - _d1[1]); _d1[1] = k1;
      const q = g.dir > 0 ? max(0, (c - c0) / air) : min(1, ((c < d ? c + 1 : c) - d) / air);
      swinging(q, along, g.near);
      clear(q, hy + up);
    }
    const a = _s[0], k = _s[1], so = _s[2];
    // where its ankle is, and how the foot is turned (world)
    const t = _ht + 0.45 * _s[4], ct = cos(t), st = sin(t), y1 = B.l1 * cos(a) + B.l2 * cos(a - k), z1 = B.l1 * sin(a) + B.l2 * sin(a - k), x1 = y1 * sin(_s[3]), X = x1 * ct + z1 * st + jx, Z = z1 * ct - x1 * st + jz;
    F.px = x + sc * (X * ch + Z * sh); F.pz = z + sc * (Z * ch - X * sh); F.py = sc * (hy + up - y1 * cos(_s[3])); F.to = head + _s[4]; F.pt = so;
    // thigh = Ry(turn) Rz(in) Rx(-a) seen from the pelvis; the knee is a hinge
    qaxis(_q, 1, t); qaxis(_r, 2, _s[3]); qmul(_q, _q, _r); qaxis(_r, 0, -a); qmul(_q, _q, _r);
    _h[0] = H.x; _h[1] = H.y; _h[2] = H.z; _h[3] = H.w; conjmul(leg.quaternion, _h, _q);
    knee.quaternion.set(sin(k / 2), 0, 0, cos(k / 2));
    // foot = Ry(turn) Rx(sole), seen from the shin
    qaxis(_r, 0, k); qmul(_q, _q, _r); qaxis(_r, 1, _s[4]); qaxis(_f, 0, so); qmul(_r, _r, _f);
    conjmul(ank.quaternion, _q, _r);
  }
  b.hips.position.set(h.hipsRest.x + sway, hy - jy - B.base, h.hipsRest.z + fore);
  upper(h, cy, w, tilt, yaw, list, lean, bank);
}

// From the waist up: the trunk against the legs, the head level, the arms with the other side's leg.
function upper(h, cy, w, tilt, yaw, list, lean, bank) {
  const b = h.bones, turn = P[I_TURN] * cy, over = P[I_LEAN] + lean, side = list + bank;
  qset(b.spine.quaternion, (over - tilt) * 0.5, (turn - yaw) * 0.45, -side * 0.8);
  qset(b.chest.quaternion, (over - tilt) * 0.5, (turn - yaw) * 0.55, -side * 0.4);
  qset(b.neck.quaternion, -over * 0.5 + 0.03, -turn * 0.45, side * 0.1 + bank * 0.35);
  qset(b.head.quaternion, -over * 0.5 + 0.03, -turn * 0.45, side * 0.1 + bank * 0.35);
  for (let n = 0; n < 2; n++) {
    const sg = n ? -1 : 1, sh = n ? b.shoulderR : b.shoulderL, el = n ? b.elbowR : b.elbowL, ha = n ? b.handR : b.handL, f = -sg * cy;      // (1: as far forward as it goes)
    const fwd = -P[I_ARM] + P[I_SW] * f + over * 0.6, bend = P[I_EL] + P[I_ES] * f;
    // out from his side a little, forward or back, turned in so the hand comes across him in front
    qaxis(_q, 2, sg * (0.1 + 0.16 * (1 - w))); qaxis(_r, 0, -fwd); qmul(_q, _q, _r); qaxis(_r, 1, -sg * (0.1 + 0.12 * (1 - w))); qmul(_q, _q, _r);
    sh.quaternion.set(_q[0], _q[1], _q[2], _q[3]);
    el.quaternion.set(sin(-bend / 2), 0, 0, cos(bend / 2));
    ha.quaternion.set(0, 0, 0, 1);
  }
}

// ---- small quaternions (x, y, z, w), nothing made anew
const _q = new Float64Array(4), _r = new Float64Array(4), _f = new Float64Array(4), _h = new Float64Array(4), _o = new Float64Array(3);
function qaxis(o, k, a) { o[0] = o[1] = o[2] = 0; o[k] = sin(a / 2); o[3] = cos(a / 2); }
function qmul(o, a, b) {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3], bx = b[0], by = b[1], bz = b[2], bw = b[3];
  o[0] = ax * bw + aw * bx + ay * bz - az * by; o[1] = ay * bw + aw * by + az * bx - ax * bz; o[2] = az * bw + aw * bz + ax * by - ay * bx; o[3] = aw * bw - ax * bx - ay * by - az * bz;
}
// q = Ry(y) Rz(z) Rx(x), into a bone's
function qset(q, x, y, z) {
  const c1 = cos(y / 2), s1 = sin(y / 2), c2 = cos(z / 2), s2 = sin(z / 2), c3 = cos(x / 2), s3 = sin(x / 2);
  const ax = s1 * s2, ay = s1 * c2, az = c1 * s2, aw = c1 * c2;
  q.set(ax * c3 + aw * s3, ay * c3 + az * s3, az * c3 - ay * s3, aw * c3 - ax * s3);
}
// out = conj(a) * b (out: a bone's; a, b: ours)
function conjmul(out, a, b) {
  const ax = -a[0], ay = -a[1], az = -a[2], aw = a[3], bx = b[0], by = b[1], bz = b[2], bw = b[3];
  out.set(ax * bw + aw * bx + ay * bz - az * by, ay * bw + aw * by + az * bx - ax * bz, az * bw + aw * bz + ax * by - ay * bx, aw * bw - ax * bx - ay * by - az * bz);
}
// (x, y, z) turned by q -> _o
function turned(q, x, y, z) {
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w, tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  _o[0] = x + qw * tx + qy * tz - qz * ty; _o[1] = y + qw * ty + qz * tx - qx * tz; _o[2] = z + qw * tz + qx * ty - qy * tx;
}
