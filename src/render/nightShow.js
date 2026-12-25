// What a ground has after dark: phone lights held up in the stands, a few stars, the red lamps on the masts (one draw of points), and for the
// big moments light beams from the roofs and fireworks behind them (a draw each, only while they last). By day and in the evening sun
// nothing of it is drawn.
//
//   show(L)            another light (env.js)
//   moment(kind, at)   'six' 'four' 'wicket' 'milestone' 'break' 'intro' 'win': what goes up for it (WHAT). at { x, z }: toward where
//   update(dt)         once a frame
//   shell(...)         one firework
//
// It all moves in the vertex shaders, from a clock and a start: nothing is worked out or sent per lamp, beam or spark. And it is easy on
// the eyes: nothing flashes; lamps and beams come and go over half a second and more, a beam swings in about nine seconds, and a
// firework is a few degrees of the sky.
import * as THREE from 'three';

const D = Math.PI / 180;
// share: of the phones up, for secs   beams: s   dim: s, the stands' own lights down (the field stays lit)
// shells: [how many, over s, how wide either side (deg), how high from, to (m)]
const WHAT = {
  six: { share: 0.3, secs: 7, beams: 4.5, shells: [4, 1.5, 15, 62, 88] },
  four: { shells: [2, 0.35, 6, 52, 62] },
  wicket: { share: 0.25, secs: 5, beams: 4 },
  milestone: { share: 0.6, secs: 9 },
  break: { share: 0.9, secs: 12, beams: 8, dim: 5 },
  intro: { share: 0.8, secs: 12, beams: 10, dim: 6 },
  win: { share: 0.95, secs: 26, beams: 12, dim: 11, shells: [10, 7, 46, 48, 76] },
};
const DIM = 0.4;                                      // what is left of the stands' light
const FEW = 0.045;                                    // the phones out at any time
const RISE = 0.9;                                     // s: from the roof to the burst
const BEAT = 0.15, ROUND = (2 * Math.PI / BEAT) * 20;  // every swing and twinkle here is so many times BEAT a second: after ROUND s the clock starts again and nothing jumps
const SHELLS = 12, SPARKS = 76;
// Kinds of shell: how long it burns (s), how fast it opens (m/s), drag, fall, how long its streaks are (s).
export const KINDS = { peony: 0, ring: 1, willow: 2, crackle: 3 };
const LIFE = [1.9, 1.7, 3.1, 2.2];
const GOLD = 0xffc65a, WHITE = 0xfff2dc;

function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const additive = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, toneMapped: false, fog: false };

// ------------------------------------------------------------------ the small lamps
// people: the crowd's sector meshes (crowd.js); masts: where the lamp heads end (stadium.js).
function lamps(people, masts, time) {
  const pos = [], own = [], r = mulberry(99);
  // Phones: people spread through the stands, of those drawn at every quality (crowd.js: its first quarter, by the same number).
  for (const m of people) {
    const p = m.geometry.attributes.position.array, f = m.geometry.attributes.aFace.array, info = m.geometry.attributes.aInfo.array;
    for (let i = 0; i < p.length / 12; i++) {
      if (info[i * 16 + 2] !== 0) continue;                // (KIND.FAN)
      const x = p[i * 12], y = p[i * 12 + 1], z = p[i * 12 + 2], v = Math.sin(x * 12.9898 + z * 78.233 + y * 37.719) * 43758.5453, h = v - Math.floor(v);
      if (h > 0.075) continue;
      // (held up at arm's length, over the heads in front)
      pos.push(x + f[i * 16] * 0.3, y + 1.62 * f[i * 16 + 2], z + f[i * 16 + 1] * 0.3); own.push(0, h / 0.075, r() * 6.28, 0.8 + 0.35 * r());
    }
  }
  const phones = pos.length / 3;
  for (let i = 0; i < 150; i++) {
    const a = r() * 6.2832, e = Math.asin(0.2 + 0.8 * r()), q = r();
    pos.push(Math.sin(a) * Math.cos(e) * 600, Math.sin(e) * 600, Math.cos(a) * Math.cos(e) * 600); own.push(1, q * q * q, r() * 6.28, 2.2 + 2.2 * q * q);
  }
  for (const t of masts) { pos.push(t.x, t.y, t.z); own.push(2, 0, t.x > 0 === t.z > 0 ? 0 : 3.14, 1.7); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aOwn', new THREE.Float32BufferAttribute(own, 4));
  const mat = new THREE.ShaderMaterial({
    ...additive, uniforms: { uT: time, uShare: { value: 0 }, uHalfH: { value: 500 } },
    vertexShader: /* glsl */`
      uniform float uT, uShare, uHalfH;
      attribute vec4 aOwn;     // 0 a phone, 1 a star, 2 a mast's red lamp; its own number (a phone is up while the share is past it); phase; size (m)
      varying vec3 vC;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float on; vec3 c;
        if (aOwn.x < 0.5) {
          // (swung slowly from side to side, all together, the swing running round the ground)
          vec2 n = normalize(position.xz);
          wp.xyz += vec3(n.y, 0.35, -n.x) * vec3(1.0, 0.0, 1.0) * (0.2 * sin(uT * 1.35 + atan(position.x, position.z) * 3.0 + 0.5 * sin(aOwn.z)));
          on = smoothstep(0.0, 0.05, uShare * 1.05 - aOwn.y) * (0.78 + 0.22 * sin(uT * floor(5.0 + aOwn.y * 7.0) * ${BEAT} + aOwn.z)) * 1.35;
          c = mix(vec3(0.8, 0.9, 1.0), vec3(1.0, 0.95, 0.86), step(5.2, aOwn.z));
        } else if (aOwn.x < 1.5) { on = (0.16 + 0.6 * aOwn.y) * (0.88 + 0.12 * sin(uT * 0.9 + aOwn.z)); c = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.75), step(4.4, aOwn.z)); }
        else { on = 0.08 + 0.75 * smoothstep(-0.1, 0.9, sin(uT * 2.1 + aOwn.z)); c = vec3(1.0, 0.13, 0.07); }
        vec4 mv = viewMatrix * wp;
        gl_Position = projectionMatrix * mv;
        // (never under two and a half pixels, where a lamp crawls as the head turns: fainter instead)
        float px = aOwn.w * projectionMatrix[1][1] * uHalfH / max(1.0, -mv.z), k = clamp(px / 2.5, 0.0, 1.0);
        gl_PointSize = on > 0.01 ? max(px, 2.5) : 0.0;
        if (on <= 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vC = c * on * k * k;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vC;
      void main() {
        vec2 d = gl_PointCoord - 0.5; float r2 = dot(d, d) * 4.0;
        gl_FragColor = vec4(vC * ((exp(-r2 * 16.0) + 0.2 * exp(-r2 * 3.2)) * max(0.0, 1.0 - r2)), 0.0);
      }`,
  });
  const o = new THREE.Points(geo, mat);
  o.name = 'night-lamps'; o.frustumCulled = false; o.renderOrder = 2; o.visible = false; o.userData.phones = phones;
  return o;
}

// ------------------------------------------------------------------ light beams
// From the roofs' front edge up over the ground, swinging. at: [{ x, y, z }].
function beams(at, time) {
  const pos = [], own = [], idx = [], N = 7, r = mulberry(5);
  at.forEach((p, i) => {
    const base = pos.length / 3, ph = r() * 6.28, sp = 0.62 + 0.16 * r();
    for (let k = 0; k <= N; k++) for (const s of [-1, 1]) { pos.push(p.x, p.y, p.z); own.push(k / N, s, ph, sp * (i % 2 ? -1 : 1)); }
    for (let k = 0; k < N; k++) idx.push(base + k * 2, base + k * 2 + 1, base + k * 2 + 2, base + k * 2 + 2, base + k * 2 + 1, base + k * 2 + 3);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aOwn', new THREE.Float32BufferAttribute(own, 4));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    ...additive, side: THREE.DoubleSide, uniforms: { uT: time, uOn: { value: 0 }, uA: { value: new THREE.Color(0xffffff) }, uB: { value: new THREE.Color(0xffffff) } },
    vertexShader: /* glsl */`
      uniform float uT, uOn; uniform vec3 uA, uB;
      attribute vec4 aOwn;     // how far along it, which side, phase, how fast (its sign: which of the two colours)
      varying vec2 vP; varying vec3 vC;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec2 n = -normalize(position.xz);                                    // (toward the middle)
        float a = uT * abs(aOwn.w) + aOwn.z;
        vec3 dir = normalize(vec3(n.x, 0.0, n.y) * (0.42 + 0.34 * sin(a)) + vec3(-n.y, 0.0, n.x) * (0.62 * sin(a * 0.77 + 1.3)) + vec3(0.0, 1.0, 0.0));
        wp.xyz += dir * (aOwn.x * 115.0);
        vec3 eye = normalize(cameraPosition - wp.xyz), side = cross(dir, eye);
        float across = length(side); side /= max(across, 1e-4);              // (seen nearly along it, it is a blob: gone)
        wp.xyz += side * (aOwn.y * mix(0.7, 5.5, aOwn.x));
        vP = vec2(aOwn.y, aOwn.x);
        vC = mix(aOwn.w < 0.0 ? uB : uA, vec3(0.9, 0.95, 1.0), 0.45) * (uOn * smoothstep(0.12, 0.42, across));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vP; varying vec3 vC;
      void main() {
        float x = 1.0 - vP.x * vP.x, y = 1.0 - vP.y;
        gl_FragColor = vec4(vC * (x * x * y * sqrt(y) * 0.36 * smoothstep(0.0, 0.05, vP.y)), 0.0);
      }`,
  });
  const o = new THREE.Mesh(geo, mat);
  o.name = 'night-beams'; o.frustumCulled = false; o.renderOrder = 2; o.visible = false;
  return o;
}

// ------------------------------------------------------------------ fireworks
// SHELLS at a time, each of SPARKS streaks (and one soft glow as it opens); a shell is a place, a start, a colour and a kind.
function fireworks(time) {
  const own = [], at = [], idx = [], r = mulberry(41);
  // (spark by spark through all the shells: a lower quality draws the first of them, setQuality)
  for (let i = 0; i <= SPARKS; i++) {
    const glow = i === 0, y = 1 - 2 * ((i - 0.5) / SPARKS), a = i * 2.39996, c = Math.sqrt(Math.max(0, 1 - y * y)), q = r();     // (evenly over a ball)
    for (let s = 0; s < SHELLS; s++) {
      const b = own.length / 4;
      for (const [end, side] of [[0, -1], [0, 1], [1, -1], [1, 1]]) { own.push(c * Math.cos(a), y, c * Math.sin(a), q); at.push(s, glow ? -1 - end : end, side, i / SPARKS); }
      idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((own.length / 4) * 3), 3));
  geo.setAttribute('aOwn', new THREE.Float32BufferAttribute(own, 4));
  geo.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 4));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    ...additive, side: THREE.DoubleSide,
    uniforms: { uT: time, uAt: { value: Array.from({ length: SHELLS }, () => new THREE.Vector4(0, 0, 0, -100)) }, uHow: { value: Array.from({ length: SHELLS }, () => new THREE.Vector4(1, 1, 1, 0)) }, uSize: { value: new Array(SHELLS).fill(1) } },
    vertexShader: /* glsl */`
      uniform float uT; uniform vec4 uAt[${SHELLS}]; uniform vec4 uHow[${SHELLS}]; uniform float uSize[${SHELLS}];     // where it opens, when it was lit; colour, kind; size
      attribute vec4 aOwn;     // the spark's way out, its own number
      attribute vec4 aAt;      // which shell; 0 the streak's head, 1 its tail (-1, -2: the glow); which side; its place among the sparks
      varying vec2 vP; varying vec3 vC;
      const float PI2 = 6.2831853;
      // Where a spark is, t after the burst: thrown out at v, slowed by the air (k), falling (g).
      vec3 out_(vec3 d, float v, float k, float g, float t) { float e = (1.0 - exp(-k * t)) / k; return d * (v * e) - vec3(0.0, g * (t - e) / k, 0.0); }
      void main() {
        int s = int(aAt.x + 0.5);
        vec4 A = uAt[s], H = uHow[s];
        float t = uT - A.w, tb = t - ${RISE.toFixed(2)}, kind = H.w, size = uSize[s];
        float life = kind < 0.5 ? ${LIFE[0].toFixed(1)} : kind < 1.5 ? ${LIFE[1].toFixed(1)} : kind < 2.5 ? ${LIFE[2].toFixed(1)} : ${LIFE[3].toFixed(1)};
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vP = vec2(0.0); vC = vec3(0.0);
        if (t < 0.0 || tb > life) return;
        vec3 c = (modelMatrix * vec4(A.xyz, 1.0)).xyz;
        if (aAt.y < -0.5) {                                                  // the glow as it opens
          if (tb < 0.0 || tb > 0.9) return;
          vec4 mv = viewMatrix * vec4(c, 1.0);
          mv.xy += vec2(aAt.z, aAt.y < -1.5 ? 1.0 : -1.0) * 20.0 * size;
          vP = vec2(aAt.z, aAt.y < -1.5 ? 2.0 : -2.0); vC = mix(vec3(1.0), H.rgb, 0.6) * (0.3 * smoothstep(0.0, 0.06, tb) * pow(1.0 - tb / 0.9, 2.0));
          gl_Position = projectionMatrix * mv;
          return;
        }
        vec3 h, q; float bright, w = 0.26;
        if (tb < 0.0) {
          // On its way up: a dozen sparks strung out behind one another.
          if (aAt.w > 0.17) return;
          float lag = aAt.w * 1.6, u0 = clamp((t - lag) / ${RISE.toFixed(2)}, 0.0, 1.0), u1 = clamp((t - lag - 0.05) / ${RISE.toFixed(2)}, 0.0, 1.0);
          if (t < lag) return;
          vec3 from = vec3(c.x * 0.985, 27.0, c.z + (A.z * -0.015));
          h = mix(from, c, 1.0 - (1.0 - u0) * (1.0 - u0)); q = mix(from, c, 1.0 - (1.0 - u1) * (1.0 - u1));
          h.x += 0.25 * sin(aOwn.w * 40.0) * lag * 4.0;
          bright = 0.75 * (1.0 - aAt.w * 5.0); vC = vec3(1.0, 0.82, 0.5) * bright;
        } else {
          float v = 44.0, k = 1.7, g = 4.6, tail = 0.24;
          vec3 d = aOwn.xyz;
          if (kind > 0.5 && kind < 1.5) { float a = aAt.w * PI2; vec3 e = normalize(vec3(A.w * 7.0 - floor(A.w * 7.0) - 0.5, 0.9, 0.35)), x = normalize(cross(e, vec3(0.0, 0.0, 1.0))); d = x * cos(a) + cross(e, x) * sin(a); v = 36.0; }     // a ring
          else if (kind > 1.5 && kind < 2.5) { v = 27.0; k = 1.35; g = 7.0; tail = 0.6; d.y = d.y * 0.8 + 0.25; }                        // a willow
          v *= size * (kind > 0.5 && kind < 1.5 ? 1.0 : 0.82 + 0.3 * aOwn.w);
          h = c + out_(d, v, k, g, tb); q = c + out_(d, v, k, g, max(0.0, tb - tail));
          float u = tb / (life * (0.8 + 0.2 * aOwn.w));
          bright = u < 1.0 ? pow(1.0 - u, 0.8) : 0.0;
          if (kind > 2.5 && u > 0.45) bright *= 0.25 + 1.6 * step(0.62, fract(sin(aOwn.w * 91.7 + floor(tb * 11.0) * 7.13) * 437.5));     // (crackling out, spark by spark)
          vC = mix(vec3(1.0, 0.97, 0.88), H.rgb, smoothstep(0.02, 0.3, tb)) * bright;
        }
        if (bright <= 0.0) return;
        // The streak, as wide as it is but never under two pixels or so.
        vec4 a = viewMatrix * vec4(h, 1.0), b = viewMatrix * vec4(q, 1.0), m = aAt.y < 0.5 ? a : b;
        vec2 ax = a.xy / -a.z - b.xy / -b.z; float l = length(ax);
        ax = l > 1e-6 ? ax / l : vec2(0.0, 1.0);
        w = max(w, -m.z * 0.0023);
        m.xy += vec2(-ax.y, ax.x) * (aAt.z * w) + ax * (aAt.y < 0.5 ? w : -w);
        vP = vec2(aAt.z, aAt.y < 0.5 ? 0.0 : 1.0);
        gl_Position = projectionMatrix * m;
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vP; varying vec3 vC;
      void main() {
        float a;
        if (abs(vP.y) > 1.0001 || (vP.y < -0.0001)) { vec2 q = vec2(vP.x, vP.y * 0.5); a = max(0.0, 1.0 - length(q)); a *= a; }
        else { float x = 1.0 - vP.x * vP.x, y = 1.0 - vP.y; a = x * (0.5 * y + 0.9 * y * y * y); }
        gl_FragColor = vec4(vC * a, 0.0);
      }`,
  });
  const o = new THREE.Mesh(geo, mat);
  o.name = 'fireworks'; o.frustumCulled = false; o.renderOrder = 2; o.visible = false;
  return o;
}

// root: the group the stands are in (its middle the pitch's). people, masts, lips: see above; house(k): the stands' own light, of all of it.
// Everything here is in root's frame.
export function buildNight(root, { people, masts, lips, centreZ, house = () => {} }) {
  const time = { value: 0 }, L = lamps(people, masts, time), B = beams(lips, time), F = fireworks(time), R = mulberry(77);
  root.add(L, B, F);
  let night = false, share = 0, up = { share: 0, left: 0 }, beam = 0, glow = 0, next = 0, over = -1, dim = 0, light = 1;
  const col = new THREE.Color(), sides = [0xffffff, 0xffffff], heard = new Array(SHELLS).fill(2), at = { x: 0, y: 0, z: 0 };       // (heard: 0 still to go up, 1 up, 2 burst)
  const N = {
    lamps: L, beams: B, fireworks: F,
    on: true,                             // (off for a training day in the nets: game.js)
    floor: FEW,                           // the share of the phones that is out anyway
    sound: null,                          // (where, what kind, it bursts: else it goes up): game.js
    get share() { return share; }, get busy() { return F.visible || B.visible; },
    set halfH(v) { L.material.uniforms.uHalfH.value = v; },
    show(l) { night = l.lamps; if (!night) N.clear(); L.visible = night; },
    // The colours of the side whose moment it is: [shirt, trim] (game/teams.js fans).
    colours(a, b) { sides[0] = a; sides[1] = b; B.material.uniforms.uA.value.setHex(a, THREE.LinearSRGBColorSpace); B.material.uniforms.uB.value.setHex(b, THREE.LinearSRGBColorSpace); },
    moment(kind, at = null) {
      const w = WHAT[kind];
      if (!w || !night || !N.on) return;
      if (w.share && !(up.left > 0 && up.share > w.share)) up = { share: w.share, left: w.secs };
      if (w.beams) beam = Math.max(beam, w.beams);
      if (w.dim) dim = Math.max(dim, w.dim);
      if (w.shells) {
        const [n, secs, wide, lo, hi] = w.shells, a0 = at ? Math.atan2(at.x, at.z - centreZ) / D : R() * 360;
        for (let i = 0; i < n; i++) {
          const k = n > 1 ? i / (n - 1) : 0.5, a = (a0 + ((i * 0.618) % 1) * 2 * wide - wide) * D, r = 106 + 16 * R(), h = lo + (hi - lo) * (0.25 * R() + 0.75 * (((i * 0.382) + 0.2) % 1));
          const kinds = kind === 'four' ? [0, 0] : [0, 3, 1, 0, 2], hue = [sides[0], sides[1], GOLD, WHITE][i % 4];
          const what = kinds[i % kinds.length];
          N.shell(Math.sin(a) * r, h, Math.cos(a) * r, k * secs + 0.12 * R(), what === 2 ? GOLD : hue, what, kind === 'four' ? 0.62 : 0.85 + 0.3 * R());
        }
      }
    },
    // One firework, to open at (x, y, z), lit in `wait` seconds.
    shell(x, y, z, wait = 0, hex = GOLD, kind = 0, size = 1) {
      const U = F.material.uniforms, i = next; next = (next + 1) % SHELLS;
      U.uAt.value[i].set(x, y, z, time.value + wait);
      // (as bright as a light, whatever the shirt's colour: a navy side's shells are a light blue)
      col.setHex(hex, THREE.LinearSRGBColorSpace); const m = Math.max(col.r, col.g, col.b, 0.05); col.multiplyScalar(1 / m); const lift = 0.16;
      U.uHow.value[i].set(col.r + (1 - col.r) * lift, col.g + (1 - col.g) * lift, col.b + (1 - col.b) * lift, kind); U.uSize.value[i] = size;
      over = Math.max(over, time.value + wait + RISE + LIFE[kind]); F.visible = true; heard[i] = 0;
    },
    clear() { over = -1; F.visible = false; beam = glow = dim = 0; B.visible = false; up.left = 0; share = 0; if (light !== 1) house(light = 1); for (const a of F.material.uniforms.uAt.value) a.w = -100; heard.fill(2); },
    setQuality(keep = 1) { F.geometry.setDrawRange(0, keep >= 1 ? Infinity : Math.round(1 + SPARKS * Math.max(0.3, keep)) * SHELLS * 6); },
    update(dt) {
      if (!night) return;
      // (the clock starts again when nothing is up: a float's seconds stay fine enough for a streak)
      time.value += dt;
      if (time.value > ROUND && !F.visible && !B.visible) time.value -= ROUND;
      if (F.visible && time.value > over) { F.visible = false; over = -1; }
      if (F.visible) for (let i = 0; i < SHELLS; i++) {
        const A = F.material.uniforms.uAt.value[i];
        if (heard[i] > 1 || time.value < A.w + heard[i] * RISE) continue;
        at.x = A.x; at.y = heard[i] ? A.y : 28; at.z = A.z + centreZ;
        if (N.sound) N.sound(at, F.material.uniforms.uHow.value[i].w, heard[i] === 1);
        heard[i]++;
      }
      if (up.left > 0) up.left -= dt;
      const want = N.on ? Math.max(N.floor, up.left > 0 ? up.share : 0) : 0;
      share += Math.max(-0.14 * dt, Math.min(0.3 * dt, want - share)); L.material.uniforms.uShare.value = share;
      if (beam > 0) beam -= dt;
      glow += Math.max(-dt / 1.6, Math.min(dt / 1.1, (beam > 0 && N.on ? 1 : 0) - glow)); B.visible = glow > 0.004; B.material.uniforms.uOn.value = glow * glow * (3 - 2 * glow);
      if (dim > 0) dim -= dt;
      const k = Math.max(DIM, Math.min(1, light + (dim > 0 && N.on ? -dt / 1.6 : dt / 2)));
      if (k !== light) house(light = k);
    },
  };
  return N;
}
