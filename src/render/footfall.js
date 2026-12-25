// A foot from one print to the next: down on the turf where it came down, flat or up over its toe as he goes on over it, and through
// the air to where it is to come down. For steps worked out ahead: a fielder's to a ball and his throw (pickPose.js), your own
// delivery stride (ownDelivery.js). (Strides as they come: gait.js.)
import * as THREE from 'three';
import { sstep, clamp, angDiff } from './anim.js';
import { HEEL, leansOver } from './gait.js';

const { sin, cos, min, max, sqrt, abs, acos, atan2 } = Math, _a = new THREE.Vector3();
export { HEEL };
// Where a foot is (stood, air): its ankle, the way it points, its sole's pitch (toe down +).
export const spot = { x: 0.5, y: 0.5, z: 0.5, yaw: 0.5, pitch: 0.5 };

// A foot: down on its print (the end of its heel, the way it points), or on its way (from t0 to t1) from where it left, as it was going then, to (tx, tz, tw).
export const foot = () => ({ down: false, hx: 0.5, hz: 0.5, w: 0.5, since: 0.5, t0: 0.5, t1: 0.5, lift: 0.5, sx: 0.5, sy: 0.5, sz: 0.5, sw: 0.5, sp: 0.5, vx: 0.5, vy: 0.5, vz: 0.5, tx: 0.5, tz: 0.5, tw: 0.5, on: false, ex: 1e-9, ez: 1e-9, ew: 1e-9 });
export const print = (F, x, z, w, sc, u) => { F.down = true; F.w = w; F.hx = x - sin(w) * HEEL * sc; F.hz = z - cos(w) * HEEL * sc; F.since = u; };
export function leave(F, g, u, t1) { F.down = false; F.t0 = u; F.t1 = t1; F.sx = g.qx; F.sy = g.qy; F.sz = g.qz; F.sw = g.qw; F.sp = g.qp; F.vx = g.vx; F.vy = g.vy; F.vz = g.vz; }

// How far (m) he is past that foot, going that way: his hip joint past its ankle.
export function past(h, F, n, way) { const hip = h.worldPos(n ? 'hipR' : 'hipL', _a), sc = h.root.scale.y; return (hip.x - F.hx - sin(F.w) * HEEL * sc) * sin(way) + (hip.z - F.hz - cos(F.w) * HEEL * sc) * cos(way); }
// How far (m) that foot, flat on its print, is out of its leg's reach.
export function far(h, F, n, sc) {
  const hip = h.worldPos(n ? 'hipR' : 'hipL', _a), x = F.hx + sin(F.w) * HEEL * sc - hip.x, z = F.hz + cos(F.w) * HEEL * sc - hip.z, y = h.ankleHeight * sc - hip.y;
  return sqrt(x * x + y * y + z * z) - 1.02 * sc * (h.bones.kneeL.position.length() + h.bones.ankleL.position.length());
}
// How far (m of the 1.8 m figure) a sole reaches down from its ankle, at that pitch (toe down +).
export const under = (h, p) => { const s = sin(p); return cos(p) * h.ankleHeight + (s > 0 ? s * h.toeLength : -s * HEEL); };
// How far (rad) his shin leans over his sole then, his ankle at (x, y, z), that sole pointing (sy, cy) and pitched p, his hip joint where the pose has it (hip); l1, l2: thigh, shin.
function leans(hip, x, y, z, sy, cy, p, l1, l2) {
  x = hip.x - x; y = hip.y - y; z = hip.z - z; const r = min(0.999 * (l1 + l2), sqrt(x * x + y * y + z * z));
  return atan2(x * sy + z * cy, y) + acos(max(-1, min(1, (l2 * l2 + r * r - l1 * l1) / (2 * l2 * r)))) - p;
}
// The pitch of a sole, p or as much more as an ankle needs that bends no further: the heel of a foot that stands with its ankle over (x, z).
export function heelUp(h, n, x, z, yaw, p) {
  const sc = h.root.scale.y, hip = h.worldPos(n ? 'hipR' : 'hipL', _a), l1 = sc * h.bones.kneeL.position.length(), l2 = sc * h.bones.ankleL.position.length(), sy = sin(yaw), cy = cos(yaw), from = p;
  let p0 = p, g0 = 0, want = 0;
  for (let i = 0; i < 5; i++) {
    const has = leans(hip, x, sc * under(h, p), z, sy, cy, p, l1, l2);
    if (i === 0) { want = leansOver(has); if (want === has) break; }
    const g = has - want, by = i === 0 ? 1.6 : (p - p0) / (g0 - g); if (abs(g) < 4e-3) break;
    p0 = p; g0 = g; p = max(from, min(1.15, p + g * (by > 0.4 && by < 5 ? by : 1.6))); if (p === p0) break;
  }
  return p;
}
// A foot on its print: flat, or up over its toe as he goes on over it, as far as its leg needs, and as his shin leans over it further than an ankle bends. -> spot
export function stood(h, F, n, sc, piv, to, way) {
  const A = h.ankleHeight, toe = h.toeLength, yaw = F.w + angDiff(F.w, to - 0.15) * piv, hip = h.worldPos(n ? 'hipR' : 'hipL', _a), L = 0.985 * sc * (h.bones.kneeL.position.length() + h.bones.ankleL.position.length());
  const tx = F.hx + sin(F.w) * (HEEL + toe) * sc, tz = F.hz + cos(F.w) * (HEEL + toe) * sc;
  const least = max(0.8 * piv, 0.95 * sstep(0.1, 0.62, past(h, F, n, way) / sc)), sy = sin(yaw), cy = cos(yaw); let p = least;
  for (let i = 0; i < 6; i++) {
    const c = cos(p), s = sin(p), b = (c * toe - s * A) * sc; spot.x = tx - sy * b; spot.z = tz - cy * b; spot.y = (c * A + s * toe) * sc;
    const x = spot.x - hip.x, y = spot.y - hip.y, z = spot.z - hip.z, r = sqrt(x * x + y * y + z * z), over = r - L;
    if (abs(over) < 1e-4 || (over < 0 && p <= least) || (over > 0 && p >= 1.15)) break;
    const per = ((x * sy + z * cy) * (s * toe + c * A) + y * (c * toe - s * A)) * sc / r;        // (m a rad: how much nearer his hip that brings his ankle; one ahead of him hardly)
    if (per > -0.06) break;
    p = max(least, min(1.15, p + over / max(0.12, -per)));
  }
  const l1 = sc * h.bones.kneeL.position.length(), l2 = sc * h.bones.ankleL.position.length(); let p0 = p, g0 = 0, want = 0;
  for (let i = 0; i < 5; i++) {
    const has = leans(hip, spot.x, spot.y, spot.z, sy, cy, p, l1, l2);
    if (i === 0) { want = leansOver(has); if (want === has) break; }
    const g = has - want, by = i === 0 ? 1.6 : (p - p0) / (g0 - g); if (abs(g) < 4e-3) break;
    p0 = p; g0 = g; p = max(p, min(1.15, p + g * (by > 0.4 && by < 5 ? by : 1.6))); if (p === p0) break;
    const c = cos(p), s = sin(p), b = (c * toe - s * A) * sc; spot.x = tx - sy * b; spot.z = tz - cy * b; spot.y = (c * A + s * toe) * sc;
  }
  spot.yaw = yaw; spot.pitch = p;
}
// A foot on its way, from where it left and as it was going then. -> spot
export function air(h, F, u, sc) {
  const D = max(0.05, F.t1 - F.t0), q = clamp((u - F.t0) / D, 0, 1), q2 = q * q, q3 = q2 * q, h0 = 2 * q3 - 3 * q2 + 1, h1 = (q3 - 2 * q2 + q) * D, h2 = 1 - h0;
  const dx = F.tx - F.sx, dz = F.tz - F.sz, d = sqrt(dx * dx + dz * dz), v = sqrt(F.vx * F.vx + F.vz * F.vz), c = min(1, 2.4 * d / max(1e-3, v * D)), b = sin(Math.PI * q);
  spot.x = h0 * F.sx + h1 * F.vx * c + h2 * F.tx; spot.z = h0 * F.sz + h1 * F.vz * c + h2 * F.tz; spot.yaw = F.sw + angDiff(F.sw, F.tw) * h2;
  spot.pitch = h0 * F.sp + min(1.1, 1.2 * d) * 4 * q * (1 - q) * (1 - q) * 1.2 - 0.12 * sstep(0.6, 0.95, q) * (1 - sstep(0.95, 1, q));
  spot.y = max(under(h, spot.pitch) * sc + 0.015 * sc * min(1, 4 * b), h0 * F.sy + h1 * F.vy * 0.5 + h2 * h.ankleHeight * sc + min(0.2, 0.12 * d) * sc * b);
}
