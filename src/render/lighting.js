// The light: one for the whole scene, in one place, so the sky's sun disc, the light baked into the
// stands, the crowd and the turf, the figures' shadows (shadows.js) and the lights themselves all agree.
//
// Three times of day (TIMES). By day the sun ~36 deg up, side-on to the pitch (behind square leg for the
// batter, over the bowler's right shoulder at the far end), so it is never in the eyeline down the pitch
// from either end: warm key, cool sky fill, lit kit reads warm, shade blue. In the evening it is low and
// golden, more square still; the leg side's stands throw their shade a long way over the outfield, never
// over the pitch. At night the four floodlight towers are the light: two of them as the scene's two
// directional lights (a tower and the one across the ground, so every side of a figure has one of them),
// the other two in the dome's; four faint shadows a figure, one from each tower; no shade from the stands.
//
// LIGHT is the light in use, lightOf(key) any of them: whatever is worked out ahead for a change (env.js
// prepare) takes the light it is for; what runs every frame reads LIGHT. setLight(key) changes it.
import * as THREE from 'three';
import { SUN_BLOCKERS } from './stadium.js';
import { PITCH } from '../physics/pitch.js';

export const TIMES = {
  day: {
    sunDir: [-0.70, 0.588, 0.405], sun: 0xffe6c4, sunK: 3.5,        // toward the sun
    sky: 0x9ec3ee, ground: 0x7c7650, hemiK: 1.4,                    // the sky dome's light; warm turf bounce
    // A weak cool fill from the side away from the sun (the bright sky opposite), so the shade side of a
    // figure keeps its shape instead of going flat.
    fillDir: [0.62, 0.32, -0.45], fill: 0xb7cdf0, fillK: 0.4,
    // Aerial haze: the sky's horizon colour, so distant things melt into it (from 60 m: a touch of aerial
    // perspective on the far stands, ~8% at 120 m; nothing near the play).
    haze: 0xcfdbe6, fogNear: 60, fogFar: 760,
    zenith: 0x2d62b4, mid: 0x6f9fdb, sunHaze: 0xf3dcb8, disc: 0xfff6e2, cloudLit: 0xffffff, cloudShade: 0xa6b2c4,
    halo: 1,                                                        // the sun's glow in the sky (sky.js)
    glow: 1, glowSize: 1,                                           // the lamp heads' glow (stadium.js)
    bounce: [0.15, 0.145, 0.135], house: 0, rooms: 1, boards: 1, trees: 0xffffff,      // in the stands: light off the field, the lights under the roofs and behind the glass; the LED boards; the trees
  },
  evening: {
    sunDir: [-0.917, 0.352, 0.186], sun: 0xffcf96, sunK: 4.3,
    sky: 0x9fb4e6, ground: 0x7d6c48, hemiK: 1.25,
    fillDir: [0.70, 0.34, -0.30], fill: 0xb9b7ea, fillK: 0.55,
    haze: 0xeacfb4, fogNear: 60, fogFar: 700,
    zenith: 0x2b4f9a, mid: 0x7d93cc, sunHaze: 0xffc382, disc: 0xffe2b0, cloudLit: 0xffe3c6, cloudShade: 0x8f8cad,
    halo: 1.25, glow: 0.7, glowSize: 1.7,
    bounce: [0.128, 0.105, 0.088], house: 0.55, rooms: 1.7, boards: 0.95, trees: 0xffffff,
  },
  night: {
    lamps: 1,
    sun: 0xf3f7ff, sunK: 2.45, fill: 0xf3f7ff, fillK: 1.9,          // (the two towers; their directions from where they stand)
    sky: 0xd3def5, ground: 0x59633f, hemiK: 0.72,
    haze: 0x141c2c, fogNear: 60, fogFar: 900,
    zenith: 0x04060d, mid: 0x0a1020, sunHaze: 0x1c2740, disc: 0xc9d6ee, cloudLit: 0x2a3143, cloudShade: 0x151b29,
    halo: 0.3, glow: 1, glowSize: 2.6,
    bounce: [0.062, 0.07, 0.052], house: 1, rooms: 2.7, boards: 0.84, trees: 0x7a8088,
    moon: [-0.27, 0.60, 0.75],                                      // the disc in the sky by night: over the pavilion end, clear of the towers
  },
};
export const TIME_KEYS = Object.keys(TIMES);

const made = {};
const col = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);
export function lightOf(key) {
  if (made[key]) return made[key];
  const T = TIMES[key] || TIMES.day, L = { key: TIMES[key] ? key : 'day', T, lamps: !!T.lamps };
  if (L.lamps) {
    // Each tower's lamp head, in the world (stadium.js: the middle of its frame).
    L.towers = SUN_BLOCKERS.towers.map((t) => { const m = [0, 0, 0]; for (const c of t.head) for (let k = 0; k < 3; k++) m[k] += c[k] / 4; return new THREE.Vector3(m[0], m[1], m[2] + PITCH.centerZ); });
    const from = (i) => new THREE.Vector3(L.towers[i].x, L.towers[i].y - 1, L.towers[i].z - PITCH.centerZ).normalize();
    L.sunDir = from(0); L.fillDir = from(2);
  } else {
    L.sunDir = new THREE.Vector3(...T.sunDir).normalize(); L.fillDir = new THREE.Vector3(...T.fillDir).normalize();
  }
  L.discDir = T.moon ? new THREE.Vector3(...T.moon).normalize() : L.sunDir;
  L.sun = col(T.sun, T.sunK); L.fill = col(T.fill, T.fillK); L.sky = col(T.sky, T.hemiK); L.ground = col(T.ground, T.hemiK);     // (colour x intensity)
  L.haze = col(T.haze);
  // Ground shadow projection: a point at height y lands on the turf at (x + y * shadowX, z + y * shadowZ).
  const d = L.sunDir, h = Math.hypot(d.x, d.z);
  L.shadowX = -d.x / d.y; L.shadowZ = -d.z / d.y;
  L.hx = d.x / h; L.hz = d.z / h; L.tanE = d.y / h;                 // (standShade)
  return (made[key] = L);
}

export let LIGHT = lightOf('day');
// The light's direction and its shadow, as the code that runs every frame reads them (live).
export const SUN_DIR = LIGHT.sunDir.clone();
export let SHADOW_X = LIGHT.shadowX, SHADOW_Z = LIGHT.shadowZ;
export function setLight(key) {
  LIGHT = lightOf(key);
  SUN_DIR.copy(LIGHT.sunDir); SHADOW_X = LIGHT.shadowX; SHADOW_Z = LIGHT.shadowZ;
  return LIGHT;
}

// What a flat, up-facing Lambert surface receives from these lights (linear, already / PI like three's
// BRDF_Lambert): the custom turf, pitch and rope shaders multiply their albedo by this so they match the
// Lambert world. shade = in shadow: by day the sky's light only; under the lamps, one tower of the four gone
// (a little more than its quarter: four shadows round a man read at a glance, as they do on a real ground).
export function flatIrradiance(shade = false, out = new THREE.Color(), L = LIGHT) {
  const f = Math.max(0, L.fillDir.y), s = L.sunDir.y;
  out.setRGB(L.sky.r + L.fill.r * f, L.sky.g + L.fill.g * f, L.sky.b + L.fill.b * f);
  if (L.lamps) {
    const k = shade ? 0.66 : 1;
    out.r = L.sky.r + (L.fill.r * f + L.sun.r * s) * k; out.g = L.sky.g + (L.fill.g * f + L.sun.g * s) * k; out.b = L.sky.b + (L.fill.b * f + L.sun.b * s) * k;
  } else if (!shade) { out.r += L.sun.r * s; out.g += L.sun.g * s; out.b += L.sun.b * s; }
  return out.multiplyScalar(1 / Math.PI);
}

// Shade / sun ratio per channel (linear): how much a shadow keeps of the lit turf. By day cool, because only
// the blue sky still reaches it.
export function shadeRatio(out = new THREE.Color(), L = LIGHT) {
  const lit = flatIrradiance(false, undefined, L), sh = flatIrradiance(true, out, L);
  return out.setRGB(sh.r / lit.r, sh.g / lit.g, sh.b / lit.b);
}

// In the stands (stadium.js's vertices and crowd.js's people: a place there, the middle of the pitch the origin, and
// what it faces). The lights under the roofs and over the concourse, warm, brightest on the upper tier just below them.
export function houseLight(x, y, z, ny, L, out) {
  const k0 = L.T.house, r = Math.hypot(x, z), R = SUN_BLOCKERS.roof;
  if (!k0 || r < R.rF - 2 || r > R.rB || y > R.yB || !SUN_BLOCKERS.roofed(Math.atan2(x, z) * DEG)) return;
  const k = k0 * (0.4 + 0.6 * Math.max(0, ny)) * (0.075 + 0.13 * smooth(4, 17, y)) * smooth(R.rF - 2, R.rF + 3, r);
  out[0] += k; out[1] += k * 0.8; out[2] += k * 0.53;
}
// The floodlights, there: aimed at the field and cut off at its edge, so the stands have only what spills over from the
// towers across the ground, low, coming in under the roofs to the last row; and the bright field itself.
export function spillLight(x, z, nx, ny, nz, open, L, out) {
  const r = Math.hypot(x, z) || 1, f = -(nx * x + nz * z) / r, B = L.T.bounce;
  const k = 0.6 * Math.max(0, f * 0.965 + ny * 0.262) * (1 - 0.5 * smooth(73, 90, r) - 0.12 * smooth(90, 112, r)), b = open * (0.8 + 0.2 * f);
  out[0] += k * 0.98 + B[0] * b; out[1] += k + B[1] * b; out[2] += k * 1.06 + B[2] * b;
}

// The stands' shadow on the outfield (0 = sunlit .. 1 = in shade), from the
// bowl as stadium.js builds it (SUN_BLOCKERS): a sun ray from the turf is
// blocked if it passes under a roof lip, or below the stand / bank / pavilion
// profile at that angle. Soft over ~2 m (the edges are far away and not knife
// edges) and over a degree at the ends of the roofs. Used for the baked turf
// shadow, to fade the sun shadows of figures standing in it, and for the light on them.
const DEG = 180 / Math.PI;
export function standShade(x, z, centreZ, L = LIGHT) {
  if (L.lamps) return 0;                                            // (lamps on masts over the roofs: nothing in their way)
  const px = x, pz = z - centreZ, B = SUN_BLOCKERS, Rf = B.roof, _hx = L.hx, _hz = L.hz, TAN_E = L.tanE;
  const b = px * _hx + pz * _hz, c = px * px + pz * pz;
  let s = 0;
  // Roof lip: under it, the ray meets the roof or the closed back of the stand.
  let t = rayHit(b, c, Rf.rF);
  if (t > 0) {
    const a = Math.atan2(px + _hx * t, pz + _hz * t) * DEG;
    const roofed = (B.roofed(a - 0.6) + B.roofed(a) + B.roofed(a + 0.6)) / 3;
    if (roofed > 0) s = roofed * smooth(-1.6, 1.6, Rf.yF - t * TAN_E);
  }
  // The open profile: stands without a roof, the grass bank, the pavilion.
  if (s > 0.999) return 1;
  for (let i = 0, radii = B.radii; i < radii.length; i++) {      // (no closure, no iterator: every figure, every frame)
    const R = radii[i];
    if ((t = rayHit(b, c, R)) <= 0 || t * TAN_E > Rf.yF + 1) continue;     // (already above anything the bowl has)
    const top = B.top(Math.atan2(px + _hx * t, pz + _hz * t) * DEG, R);
    if (top > 0) s = Math.max(s, smooth(-1.6, 1.6, top - t * TAN_E));
  }
  return s;
}
// Where the ray from the turf toward the sun meets the circle of radius R (b, c: its terms), or -1.
function rayHit(b, c, R) { const disc = b * b - (c - R * R); return disc > 0 ? -b + Math.sqrt(disc) : -1; }
function smooth(a, b, v) { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); }

export function buildLights(parent, scene) {
  const lights = { hemi: new THREE.HemisphereLight(), sun: new THREE.DirectionalLight(), fill: new THREE.DirectionalLight() };
  scene.fog = new THREE.Fog(0xffffff, 1, 2);
  aimLights(lights, scene);
  parent.add(lights.hemi, lights.sun, lights.fill);
  return lights;
}
// The scene's own lights and its haze as LIGHT has them (the same three lights at every time of day: no
// material's program knows the difference).
export function aimLights({ hemi, sun, fill }, scene, L = LIGHT) {
  const T = L.T;
  hemi.color.set(T.sky); hemi.groundColor.set(T.ground); hemi.intensity = T.hemiK;
  sun.color.set(T.sun); sun.intensity = T.sunK; sun.position.copy(L.sunDir).multiplyScalar(100);
  fill.color.set(T.fill); fill.intensity = T.fillK; fill.position.copy(L.fillDir).multiplyScalar(100);
  for (const l of [hemi, sun, fill]) { l.updateMatrix(); l.updateMatrixWorld(true); }       // (their matrices are frozen: drawCost.js)
  scene.fog.color.copy(L.haze); scene.fog.near = T.fogNear; scene.fog.far = T.fogFar;
}
