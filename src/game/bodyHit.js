// The ball into the batter: his pads, his boots, his thigh, his trunk, his arms, his helmet.
//
// His body is a few capsules (a line with a thickness) laid along his bones where they are drawn this frame
// (render/bodyShape.js): what you see is what the ball hits, and out of its way is out of its way. The ball's path through
// the frame is swept against them (a 150 km/h ball goes further in a frame than a helmet is wide), and the first thing it
// meets turns it: of its speed into him a part comes back (little off a chest guard, plenty off a helmet), its speed along
// him mostly rubs off.
// Pure JS (no three.js); tests/bodyHit.test.js.
import { hypot3 } from '../physics/math.js';

export const PARTS = ['pad', 'boot', 'thigh', 'body', 'arm', 'helmet'];
// e: how much of its speed into him comes back; rub: how much of its speed along him goes, for each m/s into him;
// loose: scatter (m/s either way): a strap, a fold, a buckle; up: how fast it loops up off him before what is over that is
// mostly swallowed (m/s; 5 = 1.3 m high).
export const TAKES = {
  pad: { e: 0.17, rub: 0.5, loose: 0.7, up: 4.5 },
  boot: { e: 0.14, rub: 0.5, loose: 0.6, up: 4 },
  thigh: { e: 0.13, rub: 0.55, loose: 0.6, up: 4 },
  body: { e: 0.1, rub: 0.6, loose: 0.6, up: 4 },
  arm: { e: 0.2, rub: 0.45, loose: 0.9, up: 6 },
  helmet: { e: 0.42, rub: 0.15, loose: 0.9, up: 12 },
};
const MOST = 16;              // capsules at most

// The capsules of one man this frame, in lists made once.
export class BodyShape {
  constructor() { this.n = 0; this.c = new Float64Array(MOST * 7); this.part = new Uint8Array(MOST); }
  clear() { this.n = 0; return this; }
  // part: its name; a, b: the ends of its line (world, m); r: how thick (m)
  add(part, ax, ay, az, bx, by, bz, r) {
    if (this.n >= MOST) return this;
    const c = this.c, o = this.n * 7;
    c[o] = ax; c[o + 1] = ay; c[o + 2] = az; c[o + 3] = bx; c[o + 4] = by; c[o + 5] = bz; c[o + 6] = r;
    this.part[this.n++] = PARTS.indexOf(part);
    return this;
  }

  // A ball of radius R going from p to q ({ x, y, z }): the first of him it meets, into out (meeting()), or null.
  // (It only meets what it is going into: a ball that starts inside him and is on its way out is let go.)
  sweep(p, q, R, out) {
    const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z;
    let u = 2, k = -1;
    for (let i = 0; i < this.n; i++) {
      const t = enter(this.c, i * 7, p.x, p.y, p.z, dx, dy, dz, R);
      if (t >= 0 && t < u) { u = t; k = i; }
    }
    if (k < 0 || u > 1) return null;
    out.u = u; out.k = k; out.part = PARTS[this.part[k]];
    out.x = p.x + dx * u; out.y = p.y + dy * u; out.z = p.z + dz * u;
    outOf(this.c, k * 7, out);
    return out;
  }
}
export const meeting = () => ({ u: 0, k: 0, part: '', x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 1 });

// The way out of capsule o at the ball's centre (out.x ..), into out.nx ..
function outOf(c, o, out) {
  const bx = c[o + 3] - c[o], by = c[o + 4] - c[o + 1], bz = c[o + 5] - c[o + 2];
  const px = out.x - c[o], py = out.y - c[o + 1], pz = out.z - c[o + 2];
  const l2 = bx * bx + by * by + bz * bz, h = l2 > 1e-12 ? Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / l2)) : 0;
  let nx = px - bx * h, ny = py - by * h, nz = pz - bz * h;
  const l = hypot3(nx, ny, nz);
  if (l < 1e-6) { nx = 0; ny = 0; nz = -1; } else { nx /= l; ny /= l; nz /= l; }
  out.nx = nx; out.ny = ny; out.nz = nz;
}

// When (0 .. 1 of the way d) a ball of radius R from p comes into capsule o: -1 = not at all.
function enter(c, o, px, py, pz, dx, dy, dz, R) {
  const r = c[o + 6] + R, bx = c[o + 3] - c[o], by = c[o + 4] - c[o + 1], bz = c[o + 5] - c[o + 2];
  const ax = px - c[o], ay = py - c[o + 1], az = pz - c[o + 2];
  const bb = bx * bx + by * by + bz * bz, bd = bx * dx + by * dy + bz * dz, ba = bx * ax + by * ay + bz * az;
  const dd = dx * dx + dy * dy + dz * dz, da = dx * ax + dy * ay + dz * az, aa = ax * ax + ay * ay + az * az;
  // in him already: met at once if it is still going in
  const h = bb > 1e-12 ? Math.max(0, Math.min(1, ba / bb)) : 0;
  const nx = ax - bx * h, ny = ay - by * h, nz = az - bz * h;
  if (nx * nx + ny * ny + nz * nz < r * r) return nx * dx + ny * dy + nz * dz < 0 ? 0 : -1;
  if (dd < 1e-12) return -1;
  // the side
  const A = bb * dd - bd * bd;
  if (A > 1e-12) {
    const B = bb * da - ba * bd, C = bb * aa - ba * ba - r * r * bb, D = B * B - A * C;
    if (D < 0) return -1;
    const t = (-B - Math.sqrt(D)) / A, y = ba + t * bd;
    if (y > 0 && y < bb) return t >= 0 && t <= 1 ? t : -1;
  }
  // the round ends
  let best = -1;
  for (let e = 0; e < 2; e++) {
    const ox = e ? ax - bx : ax, oy = e ? ay - by : ay, oz = e ? az - bz : az;
    const b = dx * ox + dy * oy + dz * oz, cc = ox * ox + oy * oy + oz * oz - r * r, D = b * b - dd * cc;
    if (D < 0) continue;
    const t = (-b - Math.sqrt(D)) / dd;
    if (t >= 0 && t <= 1 && (best < 0 || t < best)) best = t;
  }
  return best;
}

// The ball off him: it is at the meeting's place, going into him; n: the way out of him there.
export function turnBall(ball, part, n, rng = Math.random) {
  const T = TAKES[part] || TAKES.body, v = ball.vel, into = -(v.x * n.nx + v.y * n.ny + v.z * n.nz);
  if (into <= 0) return ball;
  let tx = v.x + n.nx * into, ty = v.y + n.ny * into, tz = v.z + n.nz * into;
  const along = hypot3(tx, ty, tz), k = along > 1e-6 ? Math.max(0.2, 1 - T.rub * into / along) : 0;
  const back = into * T.e * (0.75 + 0.5 * rng()), s = Math.min(1, into / 12) * T.loose;
  tx = tx * k + n.nx * back + (rng() - 0.5) * 2 * s;
  ty = ty * k + n.ny * back + (rng() - 0.5) * s;
  tz = tz * k + n.nz * back + (rng() - 0.5) * s;
  if (ty > T.up) {
    ty = T.up + (ty - T.up) * 0.25;
    const w = tx * n.nx + ty * n.ny + tz * n.nz;                                  // (never back into him)
    if (w < 0) { tx -= n.nx * w; ty -= n.ny * w; tz -= n.nz * w; }
  }
  v.set(tx, ty, tz);
  ball.spin.scale(0.25);
  ball.padded = true;
  return ball;
}

// What was hit, in words.
export const SAID = {
  pad: 'On the pads', boot: 'On the boot', thigh: 'On the thigh pad', body: 'In the ribs', arm: 'On the arm', helmet: 'On the helmet!',
};
