// A batting lesson at a monitor (game/lessons.js): the pointer that plays the stroke, and the bat it has -- the very bat your own
// pointer would have there (input.js DesktopControls), worked out from start to finish before the ball is let go. Follow the
// ring with your pointer and your bat goes with the see-through one. In the headset the bat is game/ghostStroke.js's.
// Pure JS (no page). Tested in tests/lessons.test.js.
import { DesktopControls, CROSS } from './input.js';
import { strideTo, isShort } from '../game/stride.js';
import { crossingAtZ } from '../physics/trajectory.js';
import { BatGeometry } from '../physics/bat.js';
import { CONFIG } from '../config.js';
import { MIRROR } from '../game/hands.js';
import { Vec3, Quat, Pose, curve } from '../physics/math.js';

// Where the pointer is, s from the ball on your own clock: [s, across, up], -1 .. 1 of the picture, + to the off side. A swing is one
// easy pull from top to bottom, as a hand makes it: slowly away, quickest half-way, `long` s in all, half-way as the ball comes
// (by: s after it). That a real one is a little early or late, or to one side, costs it nothing (tools' search: the way that
// forgives the most; tests/lessons.test.js). late: s the ball is met after the ring. key: 'sweep' (S), 'loft' (the mouse button).
const UP = 0.9, half = (u) => u * u * u * (10 - 15 * u + 6 * u * u);
const swing = (x, long, by = 0, more = null) => ({ down: by - long / 2, low: by + long / 2, ...more, way: [[by - long / 2 - 0.62, 0, 0.3], [by - long / 2 - 0.16, x * 0.85, UP - 0.04], ...[0, 0.25, 0.5, 0.75, 1].map((u) => [by + (u - 0.5) * long, x, UP - 2 * UP * half(u)]), [by + long / 2 + 0.6, x, -UP], [by + long / 2 + 1.2, 0, 0.3]] });
export const POINTER = {
  defence: { down: -0.45, low: -0.1, way: [[-0.9, 0, 0.3], [-0.45, 0.12, 0.42], [-0.1, 0.14, 0.05], [0.8, 0.14, 0.05], [1.3, 0, 0.3]] },
  straight: swing(0.12, 0.42),
  cover: swing(0.8, 0.48, -0.01),
  flick: swing(-0.58, 0.48),
  cut: swing(0.42, 0.42, -0.01),
  pull: swing(-0.3, 0.42, -0.01),
  sweep: swing(0.1, 0.48, 0, { late: -0.08, key: 'sweep' }),
  lofted: swing(0.16, 0.48, 0.01, { key: 'loft' }),
};
export const HZ = 72, FROM = -1.4, TILL = 1.8, N = Math.round((TILL - FROM) * HZ) + 1;
const SWEEP_AT = -2.2, MET_AT = -1.5, GONE_BY = -1.1, KEYED = [-0.45, 0.75];           // (as batting.js; the key held from .. to)
const _r = new Float64Array(3), _q = new Quat(), _was = new Quat(), _a = new Pose(), _b = new Pose();

export class GhostPointer {
  constructor() {
    this.D = new DesktopControls(null, null); this.R = { gripPose: { p: new Vec3(), q: new Quat() } };
    this.S = new Float64Array(N * 7);               // the bat, frame by frame
    this.at = new Vec3(); this.tc = 0.5; this.pace = 1; this.id = ''; this.way = POINTER.straight.way; this.geom = new BatGeometry(CONFIG.bat); this.out = null;
  }
  // (as the pointer sets off down, and is there)
  get down() { return (POINTER[this.id] || POINTER.straight).down * this.pace; }
  get low() { return (POINTER[this.id] || POINTER.straight).low * this.pace; }
  get over() { return 0.35 * this.pace; }
  get from() { return FROM * this.pace; }
  get to() { return TILL * this.pace; }

  // id: whose stroke; path: how the ball will come (trajectory.js predict); you: { x }: where your guard is; pace: how fast the game's
  // clock goes for yours. Returns itself, or null when the ball does not come that far.
  plan(id, path, you, want, pace = 1) {
    const P = POINTER[id] || POINTER.straight, D = this.D, R = this.R, S = this.S, at = crossingAtZ(path, MET_AT), low = crossingAtZ(path, SWEEP_AT);
    this.id = id; this.way = P.way; this.pace = pace;
    if (!at) return null;
    // (as if nothing had ever been played with it)
    D.sx = D.sy = D._lastT = D.ang = D.to = D.low = D.side = D.sd = null; D.sw = D.top = D.loft = D.wide = D.walk = D.angV = 0; D.gap[0] = D.gap[1] = 0; D.past = 1; D.gone = true; D.free = false; D.lofted = D.sweeping = false; D.short = null; D.away = null; D.mode = 'bat';
    Object.assign(D.flat, { on: false, k: 0, hold: 0, cut: 0, turn: 0, off: 0 });
    D.batHand.set(you.x + 0.04, 1.02, -1.25); if (low) D.ballY = low.y;
    const short = isShort(at.y), pull = crossingAtZ(path, CROSS.z[0]), cut = crossingAtZ(path, CROSS.z[1]);
    // (when it is met: where the bat hangs as the pointer comes through; a short one where his hands go out to it)
    this.tc = short ? (id === 'cut' ? cut || at : pull || at).t : at.t;
    if (P.late) this.tc += P.late * pace;
    const ball = { arrive: at.t, y: at.y }, meet = [{ x: 0, y: 1 }, { x: 0, y: 1 }], B = { pull: meet[0], cut: meet[1], z: 0, v: 0 };
    for (let i = 0; i < N; i++) {
      const s = FROM + i / HZ, t = this.tc + s * pace, key = s > KEYED[0] && s < KEYED[1]; D.mouseDown = P.key === 'loft' && key;
      curve(this.way, s, _r); D.nx = MIRROR.on ? -_r[1] : _r[1]; D.ny = _r[2];       // (its own pointer is the picture's: input.js across)
      D.batPose(R, 50 + i / HZ, D.sweepKey(P.key === 'sweep' && key));
      // (what the game tells it of the ball, a frame behind as there: batting.js handleInput. By then the ball met in the frame before is gone)
      const was = pathAt(path, t - pace / HZ), k = was.z, comes = t > 0 && s < 1 / HZ + 1e-6 && k < GONE_BY;
      strideTo(ball, t, D.stride); D.gone = !comes; D.short = null;
      if (short && comes) {
        for (let j = 0; j < 2; j++) { const c = crossingAtZ(path, CROSS.z[j] + D.flat.off); if (c) { meet[j].x = c.x; meet[j].y = c.y; } }
        B.v = was.v * pace; B.z = k + B.v / HZ; D.short = B;
      }
      const p = R.gripPose.p, q = R.gripPose.q, o = i * 7, n = i && q.dot(_was) < 0 ? -1 : 1;
      S[o] = p.x; S[o + 1] = p.y; S[o + 2] = p.z; S[o + 3] = q.x * n; S[o + 4] = q.y * n; S[o + 5] = q.z * n; S[o + 6] = q.w * n; _was.set(q.x * n, q.y * n, q.z * n, q.w * n);
    }
    // Where the middle of the blade is as the ball gets to it: the ring.
    const c = pathAt(path, this.tc); this.at.set(c.x, c.y, c.z);
    this.out = this;
    return this;
  }
  // t s from the ball on the game's clock.
  poseAt(t, out) {
    const f = Math.min(N - 1.0001, Math.max(0, (t / this.pace - FROM) * HZ)), i = f | 0, u = f - i, a = i * 7, b = a + 7, S = this.S;
    out.p.set(S[a] + (S[b] - S[a]) * u, S[a + 1] + (S[b + 1] - S[a + 1]) * u, S[a + 2] + (S[b + 2] - S[a + 2]) * u);
    out.q.set(S[a + 3] + (S[b + 3] - S[a + 3]) * u, S[a + 4] + (S[b + 4] - S[a + 4]) * u, S[a + 5] + (S[b + 5] - S[a + 5]) * u, S[a + 6] + (S[b + 6] - S[a + 6]) * u).normalize();
    return out;
  }
  // Where the pointer is then: { x, y }.
  pointer(t, out) { curve(this.way, t / this.pace, _r); out.x = _r[1]; out.y = _r[2]; return out; }
}

const _c = { x: 0, y: 0, z: 0, v: 0 };
function pathAt(path, t) {
  const S = path.samples; let i = 1; while (i < S.length - 1 && S[i].t < t) i++;
  const a = S[i - 1], b = S[i], u = Math.min(1, Math.max(0, (t - a.t) / Math.max(1e-6, b.t - a.t)));
  _c.x = a.x + (b.x - a.x) * u; _c.y = a.y + (b.y - a.y) * u; _c.z = a.z + (b.z - a.z) * u; _c.v = b.vz;
  return _c;
}
