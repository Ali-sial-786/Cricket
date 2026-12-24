// Shadows without shadow maps: every figure, bat and stump casts a soft
// shadow along the light (lighting.js), all in ONE instanced draw.
//
// An instance is a quad on the turf round a set of capsules in ground space:
// for a figure, the shadows of its shins, thighs, trunk, head and arms (its
// bones, pushed down the light's rays onto the turf by the vertex shader), plus
// a tight dark contact blob under each foot that fades as the foot lifts. The
// quad lies along the shadow, so little more than the shadow itself is shaded.
// The fragment shader takes the union of the capsules (min of distances: no
// dark overlaps) and multiplies the ground by the shade colour, so a shadow is
// the turf with only the light that still reaches it, as the baked stand shadow
// is. A figure's shadow leaves its feet when it jumps or dives, and sticks (bat,
// stumps) use the shin slot alone.
//
// By day one light, the sun. Under the floodlights four (LIGHT.towers), each
// where it stands: the same bones drawn once a tower (the instance data steps on
// every fourth instance), so the four shadows of a man turn and stretch round him
// as he runs across the ground, soft away from his feet (a lamp head is 13 m wide).
import * as THREE from 'three';
import { LIGHT, shadeRatio, standShade } from './lighting.js';
import { PITCH } from '../physics/pitch.js';
import { CONFIG } from '../config.js';

const F = 48;                // floats per instance: 12 vec4 (the bones' places, 2 a vec4, then their heights)
const Y = 0.014;             // above the turf and the pitch (with polygon offset)
const SOLE = 0.08;           // ankle joint above the turf when standing (m, life size)

// The light as the shaders have it: how many throw a shadow, and each one: the sun as (x, z on the turf a metre of height
// throws a shadow, 0, 0), a tower as its lamp head's place and a 1. The shade's colour is a display-space multiplier.
const LAMPS = { uLamps: { value: 1 }, uLamp: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uSoft: { value: 0 }, uShade: { value: new THREE.Vector3() } };
const BALL_SHADE = { value: new THREE.Vector3() };
function readLight() {
  const c = shadeRatio(), g = 1 / 2.2, L = LAMPS.uLamp.value;
  LAMPS.uShade.value.set(Math.pow(c.r, g), Math.pow(c.g, g), Math.pow(c.b, g));
  BALL_SHADE.value.copy(LAMPS.uShade.value).multiplyScalar(0.82);
  LAMPS.uLamps.value = LIGHT.lamps ? 4 : 1; LAMPS.uSoft.value = LIGHT.lamps ? 0.055 : 0;
  if (LIGHT.lamps) LIGHT.towers.forEach((t, i) => L[i].set(t.x, t.y, t.z, 1)); else L[0].set(LIGHT.shadowX, LIGHT.shadowZ, 0, 0);
}
readLight();
// A point p at height y onto the turf, away from light l.
const CAST = /* glsl */`
  uniform vec4 uLamp[4]; uniform int uLamps;
  vec2 onTurf(vec2 p, float y, vec4 l) { return l.w < 0.5 ? p + y * l.xy : p + (p - l.xz) * (y / (l.y - y)); }`;

function shadowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...LAMPS, uY: { value: Y }, uDetail: { value: 2 } },
    transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,      // dst * src: a multiply
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    vertexShader: /* glsl */`
      uniform float uY; uniform float uSoft;
      attribute vec4 aAnk; attribute vec4 aKnee; attribute vec4 aHip; attribute vec4 aBody;
      attribute vec4 aHead; attribute vec4 aHand; attribute vec4 aFoot; attribute vec4 aRad; attribute vec4 aMisc;
      attribute vec4 aHigh; attribute vec4 aHigh2; attribute vec4 aHigh3;
      varying vec4 vAnk; varying vec4 vKnee; varying vec4 vHip; varying vec4 vBody; varying vec4 vHead; varying vec4 vHand; varying vec4 vFoot; varying vec4 vRad; varying vec4 vMisc;
      varying vec2 vP;${CAST}
      vec2 U, lo = vec2(1e6), hi = vec2(-1e6);
      void box(vec4 a) { vec2 V = vec2(-U.y, U.x), p = vec2(dot(a.xy, U), dot(a.xy, V)), q = vec2(dot(a.zw, U), dot(a.zw, V)); lo = min(lo, min(p, q)); hi = max(hi, max(p, q)); }
      void main() {
        int li = uLamps > 1 ? gl_InstanceID % uLamps : 0;
        vec4 L = uLamp[li];
        vAnk = vec4(onTurf(aAnk.xy, aHigh.x, L), onTurf(aAnk.zw, aHigh.y, L));
        vKnee = vec4(onTurf(aKnee.xy, aHigh.z, L), onTurf(aKnee.zw, aHigh.w, L));
        vHip = vec4(onTurf(aHip.xy, aHigh2.x, L), onTurf(aHip.zw, aHigh2.y, L));
        vBody = vec4(onTurf(aBody.xy, aHigh2.z, L), onTurf(aBody.zw, aHigh2.w, L));
        vHead = vec4(onTurf(aHead.xy, aHigh3.x, L), onTurf(aHead.zw, aHigh3.y, L));
        vHand = vec4(onTurf(aHand.xy, aHigh3.z, L), aHand.zw);
        vFoot = aFoot; vRad = aRad; vMisc = aMisc;
        // Far away (15 -> 45 m from the eye) a figure's shadow and contact pool grow a little and
        // darken, so a fielder at 40 m still stands on the turf at headset resolution (a 7 cm shin
        // shadow is a fraction of a pixel there).
        float far = smoothstep(15.0, 45.0, length(cameraPosition.xz - 0.5 * (aAnk.xy + aAnk.zw)));
        vRad = aRad * (1.0 + 0.5 * far);
        vMisc.z = aMisc.z * (1.0 + 1.4 * far);
        vMisc.y = aMisc.y * (1.0 + 0.3 * far);
        if (li > 0) vMisc.y = 0.0;                        // (the feet's own dark pools: once)
        // The quad: along the shadow, from round the feet out to its far end.
        vec2 feet = 0.5 * (aAnk.xy + aAnk.zw);
        U = normalize(L.w < 0.5 ? L.xy : feet - L.xz);
        box(vAnk); box(vKnee); box(vHip); box(vBody); box(vHead); box(vHand.xyxy);
        float m = max(max(vRad.x, vRad.y), max(vRad.z, vRad.w)) + (vMisc.y > 0.0 ? vMisc.z : 0.0) + 0.08 + uSoft * (hi.x - lo.x);
        vec2 q = mix(lo - m, hi + m, position.xz);
        vP = U * q.x + vec2(-U.y, U.x) * q.y;
        vMisc.w = q.x - dot(feet, U);                     // how far out from the feet
        gl_Position = max(vMisc.x, vMisc.y) <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(vP.x, uY, vP.y, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uShade; uniform float uSoft;
      varying vec4 vAnk; varying vec4 vKnee; varying vec4 vHip; varying vec4 vBody; varying vec4 vHead; varying vec4 vHand; varying vec4 vFoot; varying vec4 vRad; varying vec4 vMisc;
      varying vec2 vP;
      float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / (dot(ba, ba) + 1e-6), 0.0, 1.0)); }
      uniform float uDetail;    // quality.js: 2 every limb, 1 legs and trunk, 0 one soft blob + the contact pools
      void main() {
        vec2 p = vP;
        float sun = 0.0;
        if (uDetail > 0.5) {
        float sd = min(seg(p, vAnk.xy, vKnee.xy), seg(p, vAnk.zw, vKnee.zw));
        sd = min(sd, min(seg(p, vKnee.xy, vHip.xy), seg(p, vKnee.zw, vHip.zw))) - vRad.x;
        sd = min(sd, seg(p, vBody.xy, vBody.zw) - vRad.y);
        if (uDetail > 1.5) {
        sd = min(sd, seg(p, vBody.zw, vHead.xy) - vRad.z);                 // head: neck..crown
        sd = min(sd, min(seg(p, vBody.zw, vHead.zw), seg(p, vBody.zw, vHand.xy)) - vRad.w);
        }
        float aa = 0.03 + uSoft * max(vMisc.w, 0.0) + 0.7 * length(fwidth(p));       // soft edge, never narrower than a pixel
        sun = smoothstep(aa, -aa, sd) * vMisc.x;
        } else {
          // the cheapest level: one soft capsule from between the feet to the hips' shadow, so a figure
          // is still standing on the turf (not floating) when the limbs' shadows are off
          float sd = seg(p, (vAnk.xy + vAnk.zw) * 0.5, vBody.xy) - max(vRad.x, vRad.y);
          sun = smoothstep(0.14, -0.1, sd) * vMisc.x * 0.8;
        }
        // Contact: a soft dark pool centred under each foot (vMisc.z = its radius, vHand.zw = strengths):
        // smooth to its rim (no dark core), and cool grey rather than plain darker: on the pitch's clay a
        // straight multiply read as a brown stain.
        float r = max(vMisc.z, 1e-3);
        vec2 q0 = (p - vFoot.xy) / r, q1 = (p - vFoot.zw) / r;
        float c0 = max(1.0 - dot(q0, q0), 0.0), c1 = max(1.0 - dot(q1, q1), 0.0);
        float ao = min(max(c0 * c0 * vHand.z, c1 * c1 * vHand.w) * vMisc.y, 1.0);
        gl_FragColor = vec4(mix(vec3(1.0), uShade, sun) * mix(vec3(1.0), uShade * 0.6, ao * 0.85), 1.0);
      }`,
  });
}

// Sticks: a..b the thick part (shins + thighs slots), b..c a thin part (arm slot).
// Bat (mesh frame: grip at the origin, +Y up the handle): blade toe..shoulder, then the handle.
const _bc = CONFIG.bat, _sh = _bc.gripFromHandleTop - _bc.handleLength;
const BAT = { a: new THREE.Vector3(0, _sh - _bc.bladeLength, 0), b: new THREE.Vector3(0, _sh, 0), c: new THREE.Vector3(0, _bc.gripFromHandleTop, 0), r: _bc.bladeWidth * 0.36, rArm: _bc.handleRadius };
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _m = new THREE.Vector3();
// A bone's place into the instance at o: x, z at o + k, its height at o + HIGH + k / 2.
// (a plain function: a closure made per figure per frame was garbage; nothing returned: a number
// returned from a call that is not inlined is a heap number)
const HIGH = 36;
function P(d, o, bone, k) {
  const e = bone.matrixWorld.elements;
  d[o + k] = e[12]; d[o + k + 1] = e[14]; d[o + HIGH + (k >> 1)] = e[13];
}
// A point's.
function V(d, o, v, k) { d[o + k] = v.x; d[o + k + 1] = v.z; d[o + HIGH + (k >> 1)] = v.y; }

export const ShadowPool = {
  mesh: null, n: 0, max: 40, data: null, geos: null, owners: [], sticks: [], dirty: false, used: 0, scene: null, scanned: -1,
  init(scene) {
    if (this.mesh) return;
    this.scene = scene;
    const quad = new THREE.PlaneGeometry(1, 1);
    quad.rotateX(-Math.PI / 2);
    quad.translate(0.5, 0, 0.5);                        // corners 0..1 (the vertex shader spans them)
    this.data = new Float32Array(this.max * F);
    // One geometry for one light, one for four (the instance data then steps on every fourth instance; the
    // same numbers, each with a buffer of its own on the graphics chip, only the one in use sent).
    this.geos = [1, 4].map((lights) => {
      const g = new THREE.InstancedBufferGeometry(), buf = new THREE.InstancedInterleavedBuffer(this.data, F, lights).setUsage(THREE.DynamicDrawUsage);
      g.index = quad.index;
      g.setAttribute('position', quad.attributes.position);
      ['aAnk', 'aKnee', 'aHip', 'aBody', 'aHead', 'aHand', 'aFoot', 'aRad', 'aMisc', 'aHigh', 'aHigh2', 'aHigh3'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
      g.instanceCount = 0;
      g.userData.buf = buf;
      return g;
    });
    this.mesh = new THREE.Mesh(this.geos[0], shadowMaterial());
    this.relight();
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'sunShadows';
    scene.add(this.mesh);
  },
  // The light has changed (lighting.js setLight): its shadows, and the colour of its shade.
  relight() {
    readLight();
    if (!this.mesh) return;
    this.mesh.geometry = this.geos[LIGHT.lamps ? 1 : 0];
    this.dirty = true;
  },
  // A figure's slot (owner: the Humanoid, whose bones shape the shadow).
  alloc(owner = null) {
    if (this.n >= this.max - 12) return -1;           // (the last slots are for sticks)
    this.owners[this.n] = owner;
    return this.n++;
  },
  // The slot of a figure that is no more: empty, and the last one given out is free again.
  release(slot) {
    if (slot < 0 || !this.owners[slot]) return;
    if (this.data) this.data.fill(0, slot * F, slot * F + F);
    this.dirty = true;
    this.owners[slot] = null;
    if (slot === this.n - 1) { this.n--; this.used = Math.min(this.used, this.n); }
  },
  // A rigid stick that casts a shadow (kind 'bat' | 'stump'), read from its world matrix every frame.
  track(obj, kind) {
    if (this.sticks.some((s) => s.obj === obj) || this.sticks.length >= 12) return;
    const h = PITCH.stumpHeight, r = PITCH.stumpRadius;
    this.sticks.push(kind === 'bat' ? { obj, ...BAT } : { obj, a: new THREE.Vector3(0, 0, 0), b: new THREE.Vector3(0, h, 0), c: new THREE.Vector3(0, h, 0), r, rArm: 0 });
  },
  // Called by a figure once it is posed for the frame (Humanoid.syncShadow).
  set(slot, x, z, visible, scale = 1) {
    if (!this.mesh || slot < 0) return;
    const o = slot * F, d = this.data, h = this.owners[slot];
    this.dirty = true;
    if (slot + 1 > this.used) this.used = slot + 1;
    if (!visible || !h) {
      d.fill(0, o, o + F);
      if (visible) {                                    // (no bones: a plain blob at x, z)
        for (let k = 0; k < 28; k += 2) { d[o + k] = x; d[o + k + 1] = z; }
        d[o + 28] = 0.3 * scale; d[o + 33] = 1; d[o + 32] = 0.5;
      }
      return;
    }
    const s = h.root.scale.x, B = h.bones;
    const fade = h.ghost ? 1 : h.fade ?? 1;
    P(d, o, B.ankleL, 0); P(d, o, B.ankleR, 2);
    const yl = B.ankleL.matrixWorld.elements[13], yr = B.ankleR.matrixWorld.elements[13];
    P(d, o, B.kneeL, 4); P(d, o, B.kneeR, 6); P(d, o, B.hipL, 8); P(d, o, B.hipR, 10);
    P(d, o, B.hips, 12); P(d, o, B.neck, 14);
    // Head: up to near the crown, on along the neck's line from the head joint.
    {
      const e = B.head.matrixWorld.elements, n = B.neck.matrixWorld.elements;
      let ux = e[12] - n[12], uy = e[13] - n[13], uz = e[14] - n[14];
      const l = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1, k = 0.15 * s / l;
      d[o + 16] = e[12] + ux * k; d[o + 17] = e[14] + uz * k; d[o + HIGH + 8] = e[13] + uy * k;
    }
    P(d, o, B.handL, 18); P(d, o, B.handR, 20);
    // Contact strengths: full with the foot on the turf, gone 30 cm up.
    const sole = SOLE * s;
    d[o + 22] = 1 - Math.min(1, Math.max(0, (yl - sole) / (0.3 * s)));
    d[o + 23] = 1 - Math.min(1, Math.max(0, (yr - sole) / (0.3 * s)));
    // Contact pools: under the middle of each foot (the ankle's forward axis).
    for (let f = 0; f < 2; f++) {
      const e = (f ? B.ankleR : B.ankleL).matrixWorld.elements, fl = Math.sqrt(e[8] * e[8] + e[10] * e[10]) || 1, k = 24 + f * 2;
      d[o + k] = e[12] + (e[8] / fl) * 0.05 * s; d[o + k + 1] = e[14] + (e[10] / fl) * 0.05 * s;
    }
    d[o + 28] = 0.068 * s; d[o + 29] = 0.15 * s; d[o + 30] = 0.095 * s; d[o + 31] = 0.042 * s;
    // Opacity: faded figures fade theirs; in the stands' shade there is no sun to cast one, nor any on the man.
    const e = B.hips.matrixWorld.elements, dark = standShade(e[12], e[14], PITCH.centerZ);
    if (Math.abs(dark - h.shaded) > 0.04 || (dark === 0 && h.shaded !== 0)) h.setShaded(dark);
    d[o + 32] = fade * (1 - dark);
    d[o + 33] = fade;
    d[o + 34] = 0.15 * s;
    d[o + 35] = 0;
  },
  // Quality hook (render/quality.js): 2 every limb's shadow, 1 legs and trunk, 0 one soft blob a figure + the contact pools.
  setDetail(level) { if (this.mesh) this.mesh.material.uniforms.uDetail.value = level; },
  // Once a frame, after everything is posed: the sticks, and the upload.
  update() {
    if (!this.mesh) return;
    // The bats come with the figures that carry them: look again when a figure is added.
    if (this.scanned !== this.n) { this.scanned = this.n; this.scene.traverse((o) => { if (o.name === 'bat') this.track(o, 'bat'); }); }
    const base = this.max - 12, d = this.data;
    for (let i = 0; i < this.sticks.length; i++) {
      const st = this.sticks[i], o = (base + i) * F;
      let vis = true;
      for (let p = st.obj; p; p = p.parent) if (!p.visible) { vis = false; break; }
      if (!vis) { if (d[o + 32] !== 0) { d.fill(0, o, o + F); this.dirty = true; } continue; }
      st.obj.updateWorldMatrix(true, false);
      const M = st.obj.matrixWorld;
      _a.copy(st.a).applyMatrix4(M); _b.copy(st.b).applyMatrix4(M); _c.copy(st.c).applyMatrix4(M);
      _m.lerpVectors(_a, _b, 0.5);
      // shins = a..mid, thighs = mid..b, trunk/head collapsed on a, arm = b..c.
      V(d, o, _a, 0); V(d, o, _a, 2); V(d, o, _m, 4); V(d, o, _m, 6); V(d, o, _b, 8); V(d, o, _b, 10);
      V(d, o, _a, 12); V(d, o, _b, 14); V(d, o, _a, 16); V(d, o, _c, 18); V(d, o, _c, 20);
      // A little contact where the lower end touches the turf (a grounded bat toe, a stump's foot).
      const low = Math.min(1, Math.max(0, 1 - _a.y / 0.12));
      d[o + 22] = low; d[o + 23] = 0;
      d[o + 24] = d[o + 26] = _a.x; d[o + 25] = d[o + 27] = _a.z;
      d[o + 28] = st.r; d[o + 29] = 0; d[o + 30] = 0; d[o + 31] = st.rArm;
      d[o + 32] = 1 - standShade(_a.x, _a.z, PITCH.centerZ); d[o + 33] = 0.8; d[o + 34] = st.r * 2.2; d[o + 35] = 0;
      this.dirty = true;
    }
    const count = this.sticks.length ? base + this.sticks.length : this.used;
    const g = this.mesh.geometry;
    g.instanceCount = count * LAMPS.uLamps.value;
    if (this.dirty) { g.userData.buf.needsUpdate = true; this.dirty = false; }
  },
};

// The ball's own shadow (its own small mesh: replays place it too). The
// ball's disc pushed down the light's rays: an ellipse stretched along them,
// sharp on the ground, leaving the ball as it climbs and softening a little
// with height (the sun's penumbra) but never fading out: it is the depth cue
// for judging a catch or a bouncer. Under the floodlights four of them, one a
// tower, that run together under the ball as it comes down.
export function ballShadowMesh() {
  const g = new THREE.BufferGeometry(), pos = [], lamp = [], idx = [];
  for (let k = 0; k < 4; k++) {
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { pos.push(x, 0, z); lamp.push(k); }
    const b = k * 4; idx.push(b, b + 2, b + 1, b + 2, b + 3, b + 1);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aLamp', new THREE.Float32BufferAttribute(lamp, 1)); g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uLamp: LAMPS.uLamp, uLamps: LAMPS.uLamps, uShade: BALL_SHADE, uBall: { value: new THREE.Vector4() }, uSize: { value: new THREE.Vector4() }, uSoft: { value: 0.3 }, uOpacity: { value: 0 } },
    transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    vertexShader: /* glsl */`${CAST}
      attribute float aLamp;
      uniform vec4 uBall;      // its middle's place (x, z), height, and the turf's
      uniform vec4 uSize;      // half width; of its half length: a ball's radius, half a post's height, and what is added
      varying vec2 vQ;
      void main() {
        vQ = position.xz;
        int k = int(aLamp + 0.5);
        if (k >= uLamps || uOpacity <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        vec4 L = uLamp[k];
        vec2 c = onTurf(uBall.xy, uBall.z, L), s = L.w < 0.5 ? L.xy : (uBall.xy - L.xz) / (L.y - uBall.z);
        float l = max(length(s), 1e-4);
        vec2 d = s / l;
        vec2 p = c + vec2(d.y, -d.x) * (vQ.x * uSize.x) + d * (vQ.y * (uSize.y * sqrt(1.0 + l * l) + uSize.z * l + uSize.w));
        gl_Position = projectionMatrix * viewMatrix * vec4(p.x, uBall.w, p.y, 1.0);
      }`.replace('uniform vec4 uBall;', 'uniform float uOpacity; uniform vec4 uBall;'),
    fragmentShader: /* glsl */`
      uniform vec3 uShade; uniform float uSoft; uniform float uOpacity;
      varying vec2 vQ;
      void main() {
        float a = smoothstep(1.0, 1.0 - uSoft, length(vQ)) * uOpacity;
        gl_FragColor = vec4(mix(vec3(1.0), uShade, a), 1.0);
      }`,
  });
  const m = new THREE.Mesh(g, mat);                    // (nothing until it is first placed: uOpacity 0)
  m.renderOrder = 1;
  m.frustumCulled = false;
  m.name = 'ballShadow';
  return m;
}
export function placeBallShadow(m, pos, radius) {
  const y = Math.max(radius, pos.y), u = m.material.uniforms;
  const pen = (y - radius) * 0.012;                      // the penumbra (a little wider: it stays readable far off)
  const rx = radius * 1.05 + pen;
  u.uBall.value.set(pos.x, pos.z, y, Y);
  u.uSize.value.set(rx, radius * 1.05, 0, pen);
  u.uSoft.value = Math.min(0.9, 0.3 + pen / rx);
  u.uOpacity.value = Math.max(0.55, 1 - pen * 2) * (1 - 0.6 * standShade(pos.x + y * LIGHT.shadowX, pos.z + y * LIGHT.shadowZ, PITCH.centerZ));
}
// The shadow of a post of a given height and radius standing at (x, z) (the cup's stand: trophy.js).
export function placePostShadow(m, x, z, height, radius) {
  const u = m.material.uniforms;
  u.uBall.value.set(x, z, height / 2, 0.012);
  u.uSize.value.set(radius, 0, height / 2, radius);
  u.uSoft.value = 0.6; u.uOpacity.value = 1;
}
