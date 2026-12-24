// Where a monitor's camera looks while a catch comes to you. In the headset that is your own head; a camera held level never
// had a high ball in the picture at all, nor a low one's take: there was nothing to put the mouse's hand to.
//
// The ball is kept in the picture, near its middle while it is a long way off; then, in the last moments, what is held there is
// the ball and the place where it can be taken, both, the take low in the picture and the ball above it. The view turns no more
// than that asks for, and eases into it; where it is cut to you with the ball in the air it is there at once. A ball that loops down
// to a take by your boots is too far above it for one picture: that one opens out a little (zoom).
// Pure JS (no three.js), nothing made per frame. Tested in tests/catchLook.test.js.

// near, far: how much of half the picture (across, up) the ball may be off its middle -- a long way off, and at the take;
// take: ... the take; from, till: s (game time) before the take between which the one becomes the other; ease: s, about how
// long the view takes to get there; top: the steepest it looks up (sine); wide: how much wider the picture may get, open: a second.
export const LOOK = { near: [0.35, 0.3], far: [0.8, 0.84], take: [0.5, 0.7], from: 1.5, till: 0.7, ease: 0.26, top: 0.97, edge: [0.95, 0.93], wide: 1.3, open: 0.9 };

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; v[0] /= l; v[1] /= l; v[2] /= l; return v; };

export class CatchLook {
  constructor() {
    this.f = [0, 0, -1];             // where it looks (unit)
    this.goal = [0, 0, -1];          // ... and where it is going
    this.v = [0, 0, 0];
    this.zoom = 1;                   // x the picture's half width and height
    this.on = false;
    this._d = [0, 0, 0];
  }
  // Look that way, now.
  set(x, y, z) { const f = this.f; f[0] = x; f[1] = y; f[2] = z; unit(f); for (let i = 0; i < 3; i++) { this.goal[i] = f[i]; this.v[i] = 0; } this.zoom = 1; this.on = true; return this; }

  // A frame. eye; ball: { x, y, z } or null (not in the air: nothing moves); take: { x, y, z }; left: s (game time) to the take;
  // half: [across, up], the tangents of half the picture's angles (at zoom 1); dt: s of real time (0: there at once).
  update(dt, eye, ball, take, left, half) {
    const g = this.goal, d = this._d, L = LOOK;
    if (ball) {
      const u = clamp((L.from - left) / (L.from - L.till), 0, 1), k = u * u * (3 - 2 * u);
      for (let n = dt > 0 ? 1 : 6; n > 0; n--) {
        // (the take first, then the ball: where both cannot be had it is the ball that is)
        if (take && k > 0) { d[0] = take.x - eye.x; d[1] = take.y - eye.y; d[2] = take.z - eye.z; this.hold(unit(d), half, 1 + (L.take[0] - 1) * k, 1 + (L.take[1] - 1) * k, k); }
        d[0] = ball.x - eye.x; d[1] = ball.y - eye.y; d[2] = ball.z - eye.z;
        this.hold(unit(d), half, L.near[0] + (L.far[0] - L.near[0]) * k, L.near[1] + (L.far[1] - L.near[1]) * k, 1);
        if (!take || k < 1) continue;
        // (no room for the both of them: each to the edge, and the picture opened out while that will not do)
        const bx = d[0], by = d[1], bz = d[2];
        d[0] = take.x - eye.x; d[1] = take.y - eye.y; d[2] = take.z - eye.z; this.hold(unit(d), half, L.edge[1], L.edge[1], 1);
        d[0] = bx; d[1] = by; d[2] = bz;
        if (this.hold(d, half, L.edge[0], L.edge[0], 1)) this.zoom = Math.min(L.wide, this.zoom + (dt > 0 ? dt * L.open : 0.05));
      }
      if (g[1] > L.top) { const h = Math.hypot(g[0], g[2]) || 1, c = Math.sqrt(1 - L.top * L.top) / h; g[0] *= c; g[2] *= c; g[1] = L.top; }
    }
    this.go(dt);
  }

  // The goal turned as little as has the direction d within mx, my of half the picture's width and height (part: that much of the
  // turn). True if it had to be.
  hold(d, half, mx, my, part) {
    const g = this.goal, w = this.zoom;
    for (let n = 0; n < 3; n++) {
      // (the camera's own axes: right, level; up)
      const hl = Math.hypot(g[0], g[2]) || 1e-6, rx = -g[2] / hl, rz = g[0] / hl, ux = -g[1] * rz, uy = hl, uz = g[1] * rx;
      const f = d[0] * g[0] + d[1] * g[1] + d[2] * g[2], x = d[0] * rx + d[2] * rz, y = d[0] * ux + d[1] * uy + d[2] * uz;
      const ax = Math.atan2(x, Math.max(f, 1e-3)), ay = Math.atan2(y, Math.max(f, 1e-3)), lx = Math.atan(mx * half[0] * w), ly = Math.atan(my * half[1] * w);
      const tx = clamp((ax - clamp(ax, -lx, lx)) * part, -0.8, 0.8), ty = clamp((ay - clamp(ay, -ly, ly)) * part, -0.8, 0.8);
      if (Math.abs(tx) + Math.abs(ty) < 1e-4) return n > 0;
      const sx = Math.tan(tx), sy = Math.tan(ty);
      g[0] += rx * sx + ux * sy; g[1] += uy * sy; g[2] += rz * sx + uz * sy; unit(g);
      if (part < 1) return true;
    }
    return true;
  }

  // Toward the goal, eased (a damped spring: no jerk as it sets off, no overshoot).
  go(dt) {
    const f = this.f, g = this.goal, v = this.v;
    if (!(dt > 0)) { for (let i = 0; i < 3; i++) { f[i] = g[i]; v[i] = 0; } return; }
    const w = 2 / LOOK.ease, x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    for (let i = 0; i < 3; i++) { const c = f[i] - g[i], t = (v[i] + w * c) * dt; v[i] = (v[i] - w * t) * e; f[i] = g[i] + (c + t) * e; }
    unit(f);
  }
}
