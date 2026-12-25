// What a batting lesson draws (game/lessonPlay.js): the see-through bat that plays the stroke with you, the road the middle of its
// blade runs on, and the rings on the place where it meets the ball, the outer one closing on it as the ball comes. At a monitor
// also the pointer's own way down the picture, and the ring to keep it in. A draw each, hidden but in the scene from the start
// (so that every program is there when it is wanted: render/warmup.js).
import * as THREE from 'three';
import { batGeometry } from './batModel.js';
import { BatGeometry } from '../physics/bat.js';
import { Pose, Vec3 } from '../physics/math.js';
import { CONFIG } from '../config.js';

const ICE = '#8fdcff', GOOD = '#6dff8f', AMBER = '#ffd34d';
const ROAD = { half: 0.05, strips: 56, looks: 168 };                // m either side of the middle of the blade; how finely it is laid, and measured
const RING = { card: 0.5, r: 0.075, from: 0.44, lead: 0.75, burst: 0.28 };      // m: half of what it is drawn on, the still ring, where the other one starts; s of the game that takes, and the flash after
const POINT = { half: 0.007, card: 0.075, r: 0.034 };               // the pointer's track and ring, at 1 m from the camera

const FLAT = { transparent: true, depthWrite: false, toneMapped: false };
const uniforms = (o) => Object.fromEntries(Object.entries({ uAlpha: 1, uOn: 0, uColor: new THREE.Color(ICE), uGood: new THREE.Color(GOOD), ...o }).map(([k, value]) => [k, { value }]));

const G = new BatGeometry(CONFIG.bat);
// Its edges glow and its face is there for the ball: the middle of it the brightest.
const batMat = () => new THREE.ShaderMaterial({
  ...FLAT, uniforms: uniforms({ uFace: new THREE.Vector2(G.faceZ, G.sweetY) }),
  vertexShader: /* glsl */`
    varying vec3 vN, vV, vP;
    void main() { vP = position; vec4 m = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -m.xyz; gl_Position = projectionMatrix * m; }`,
  fragmentShader: /* glsl */`
    uniform vec3 uColor, uGood; uniform float uOn, uAlpha; uniform vec2 uFace;
    varying vec3 vN, vV, vP;
    void main() {
      float rim = 1.0 - abs(dot(normalize(vN), normalize(vV))); rim *= rim;
      float face = smoothstep(uFace.x - 0.005, uFace.x - 0.002, vP.z), dy = vP.y - uFace.y;
      float spot = face * exp(-dy * dy / 0.0072 - vP.x * vP.x / 0.0016);
      vec3 c = mix(uColor, uGood, uOn);
      gl_FragColor = vec4(mix(c, vec3(1.0), 0.3 * rim + 0.45 * spot), uAlpha * min(1.0, 0.2 + 0.1 * face + 0.75 * rim + 0.4 * spot));
      #include <colorspace_fragment>
    }`,
});
// aAt: when the bat is there (s from the ball), and how far across the road (-1 .. 1). Two lines and a little between them; it comes in
// from the top of the backlift and goes out on the way through, and lights up behind the bat for a moment.
const roadMat = (o) => new THREE.ShaderMaterial({
  ...FLAT, side: THREE.DoubleSide, forceSinglePass: true, uniforms: uniforms({ uNow: -9, uEnds: new THREE.Vector2(-0.4, 0.4), uBody: 0.14, ...o }),
  vertexShader: /* glsl */`
    attribute vec2 aAt; varying vec2 vAt;
    void main() { vAt = aAt; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform vec3 uColor, uGood; uniform float uOn, uAlpha, uNow, uBody; uniform vec2 uEnds;
    varying vec2 vAt;
    void main() {
      float t = vAt.x, e = abs(vAt.y), since = uNow - t;
      float a = smoothstep(uEnds.x, uEnds.x * 0.6, t) * (1.0 - smoothstep(uEnds.y * 0.3, uEnds.y, t));
      float line = smoothstep(0.66, 0.84, e) * (1.0 - smoothstep(0.92, 1.0, e)), run = step(0.0, since) * exp(-since * 9.0);
      vec3 c = mix(uColor, uGood, uOn);
      gl_FragColor = vec4(mix(c, vec3(1.0), 0.4 * run), uAlpha * a * min(1.0, uBody * (1.0 - e * e) + 0.6 * line + 0.5 * run));
      #include <colorspace_fragment>
    }`,
});
// uShut: 1 .. 0, the outer ring on its way in (over 1: not yet); uBurst: 1 .. 0 the flash as they meet. aR: m from the middle of the card.
const ringMat = (o) => new THREE.ShaderMaterial({
  ...FLAT, depthTest: false, side: THREE.DoubleSide, forceSinglePass: true, uniforms: uniforms({ uShut: 2, uBurst: 0, uR: new THREE.Vector3(RING.r, RING.from, 0.0055), uAmber: new THREE.Color(AMBER), ...o }),
  vertexShader: /* glsl */`
    varying vec2 vP;
    void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform vec3 uColor, uGood, uAmber, uR; uniform float uOn, uAlpha, uShut, uBurst;
    varying vec2 vP;
    float ring(float r, float at, float w, float aa) { return 1.0 - smoothstep(w, w + aa, abs(r - at)); }
    void main() {
      float r = length(vP), aa = fwidth(r) * 1.3;
      vec3 c = mix(uColor, uGood, uOn);
      float still = 0.85 * ring(r, uR.x, uR.z, aa) + 0.16 * (1.0 - smoothstep(uR.x, uR.x + aa, r));
      float in_ = uShut < 1.0 ? ring(r, mix(uR.x, uR.y, uShut), uR.z * 1.3, aa) * (1.0 - uShut * uShut) : 0.0;
      float out_ = uBurst * ring(r, uR.x * (1.0 + 1.6 * (1.0 - uBurst)), 0.012, 0.03);
      float a = max(max(still, in_), out_);
      if (a < 0.004) discard;
      vec3 col = in_ > still ? uAmber : c;
      gl_FragColor = vec4(mix(col, vec3(1.0), out_ * 0.7), uAlpha * a);
      #include <colorspace_fragment>
    }`,
});

// A road: two rows of corners, laid anew for each stroke.
class Road {
  constructor(mat, half, name, order) {
    const n = ROAD.strips + 1, idx = [];
    this.half = half; this.p = new Float32Array(n * 6); this.at = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { this.at[i * 4 + 1] = -1; this.at[i * 4 + 3] = 1; if (i) { const a = i * 2; idx.push(a - 2, a - 1, a, a, a - 1, a + 1); } }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aAt', new THREE.BufferAttribute(this.at, 2).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    this.mesh = still(new THREE.Mesh(g, mat), name, order);
    this.c = new Float64Array(ROAD.looks * 3); this.s = new Float64Array(ROAD.looks * 3); this.len = new Float64Array(ROAD.looks);
  }
  // look(t, middle, side): where it is t s from the ball, and which way is across it (1 long). from, to: of what is laid.
  lay(from, to, look) {
    const N = ROAD.looks, { c, s, len, p, at, half } = this, t = (i) => from + (to - from) * i / (N - 1);
    for (let i = 0, a = 0; i < N; i++, a += 3) {
      look(t(i), _m, _s);
      c[a] = _m.x; c[a + 1] = _m.y; c[a + 2] = _m.z; s[a] = _s.x; s[a + 1] = _s.y; s[a + 2] = _s.z;
      len[i] = i ? len[i - 1] + Math.hypot(c[a] - c[a - 3], c[a + 1] - c[a - 2], c[a + 2] - c[a - 1]) : 0;
    }
    for (let k = 0, i = 1; k <= ROAD.strips; k++) {              // (evenly along it, however fast the bat is there)
      const d = len[N - 1] * k / ROAD.strips; while (i < N - 1 && len[i] < d) i++;
      const u = len[i] > len[i - 1] ? Math.min(1, Math.max(0, (d - len[i - 1]) / (len[i] - len[i - 1]))) : 0, a = i * 3, b = a - 3;
      for (let j = 0; j < 3; j++) { const m = c[b + j] + (c[a + j] - c[b + j]) * u, w = (s[b + j] + (s[a + j] - s[b + j]) * u) * half; p[k * 6 + j] = m - w; p[k * 6 + 3 + j] = m + w; }
      at[k * 4] = at[k * 4 + 2] = t(i - 1 + u);
    }
    this.mesh.geometry.attributes.position.needsUpdate = this.mesh.geometry.attributes.aAt.needsUpdate = true;
    this.mesh.material.uniforms.uEnds.value.set(from, to);
  }
}
const still = (m, name, order) => { m.name = name; m.renderOrder = order; m.visible = false; m.frustumCulled = false; return m; };
const card = (half, mat, name, order) => still(new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2), mat), name, order);
const _m = new Vec3(), _s = new Vec3(), _pose = new Pose(), _l = new Vec3(), _xy = { x: 0, y: 0 };

export class GhostBat {
  constructor(scene) {
    this.bat = still(new THREE.Mesh(batGeometry(), batMat()), 'ghostBat', 5);
    this.road = new Road(roadMat(), ROAD.half, 'ghostRoad', 4);
    this.ring = card(RING.card, ringMat(), 'ghostRing', 30);
    // (the pointer's: laid in the picture itself, 1 m in front of a monitor's camera)
    this.track = new Road(roadMat({ uBody: 0.3 }), POINT.half, 'ghostTrack', 31);
    this.point = card(POINT.card, ringMat({ uR: new THREE.Vector3(POINT.r, POINT.r, 0.0035) }), 'ghostPoint', 32);
    this.track.mesh.material.depthTest = false;
    this.screen = new THREE.Group(); this.screen.name = 'ghostScreen'; this.screen.matrixAutoUpdate = false;
    this.screen.add(this.track.mesh, this.point);
    scene.add(this.bat, this.road.mesh, this.ring, this.screen);
    this.S = null; this.on = false; this.view = [1, 1];
  }

  // The stroke of the next ball, worked out (game/ghostStroke.js, or at a monitor xr/ghostPointer.js; camera: the monitor's, for
  // its pointer): its road is laid and its rings are put where it meets the ball.
  lay(S, camera = null) {
    this.S = S;
    this.road.lay(S.down, S.over * 0.7, (t, m, s) => { S.poseAt(t, _pose).toWorld(m, _l.set(0, G.sweetY, 0)); s.set(1, 0, 0).applyQuat(_pose.q); });
    this.ring.position.set(S.at.x, S.at.y, S.at.z);
    this.pointed = !!(camera && S.pointer);
    if (!this.pointed) return;
    const h = Math.tan(camera.fov * Math.PI / 360), w = h * camera.aspect;
    this.view[0] = w; this.view[1] = h;
    // (across it: at right angles to the way it goes, in the picture)
    const e = 0.004;
    this.track.lay(S.down, S.low, (t, m, s) => {
      S.pointer(t - e, _xy); const x0 = _xy.x * w, y0 = _xy.y * h; S.pointer(t + e, _xy); const dx = _xy.x * w - x0, dy = _xy.y * h - y0, d = Math.hypot(dx, dy);
      S.pointer(t, _xy); m.set(_xy.x * w, _xy.y * h, -1); if (d > 1e-7) s.set(dy / d, -dx / d, 0); else s.set(-1, 0, 0);
    });
  }

  // t: s from the bat meeting the ball, on the game's clock. eye: where you look from; on: 0 .. 1, your own bat is on it;
  // alpha: how much of it there is to see; hit: the ball has been met (the flash is green).
  show(t, eye, on = 0, alpha = 1, camera = null) {
    const S = this.S; if (!S || alpha < 0.01) { this.hide(); return; }
    this.on = true;
    const B = this.bat, R = this.ring;
    S.poseAt(t, _pose);
    B.position.set(_pose.p.x, _pose.p.y, _pose.p.z); B.quaternion.set(_pose.q.x, _pose.q.y, _pose.q.z, _pose.q.w);
    put(B, on, alpha);
    put(this.road.mesh, on, alpha); this.road.mesh.material.uniforms.uNow.value = t;
    // (the rings go once the ball is met)
    const gone = Math.max(0, t) / RING.burst, k = put(R, on, gone < 1 ? alpha : 0);
    k.uShut.value = t < 0 ? -t / RING.lead : 2; k.uBurst.value = t < 0 ? 0 : 1 - gone;
    R.lookAt(eye.x, eye.y, eye.z);
    if (!this.pointed || !camera) { this.screen.visible = this.track.mesh.visible = this.point.visible = false; return; }
    this.screen.visible = true; this.screen.matrix.copy(camera.matrixWorld); this.screen.matrixWorldNeedsUpdate = true;
    S.pointer(t, _xy);
    this.point.position.set(_xy.x * this.view[0], _xy.y * this.view[1], -1);
    put(this.track.mesh, on, alpha * 0.8); this.track.mesh.material.uniforms.uNow.value = t;
    put(this.point, on, alpha);
  }
  hide() {
    if (!this.on) return;
    this.on = false;
    this.bat.visible = this.road.mesh.visible = this.ring.visible = this.track.mesh.visible = this.point.visible = this.screen.visible = false;
  }
}
function put(mesh, on, alpha) {
  const u = mesh.material.uniforms;
  mesh.visible = alpha > 0.01; u.uOn.value = on; u.uAlpha.value = alpha;
  return u;
}
