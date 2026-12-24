// Sky, built for Quest 3S: one dome whose shader paints the late-afternoon
// gradient (deep zenith, hazy warm horizon, a brighter aureole round the sun),
// the sun disc and its glow where the key light comes from (lighting.js), and
// two populations of fair-weather cumulus from one baked 1024^2 texture
// (density + baked sun-side shading; the second twice the size, turned,
// drifting slowly), the sky showing both. Two fetches, no loops. The clouds
// lie on a flat layer (direction / height), so they shrink and flatten toward
// the horizon like real ones. Plus a hazy distant skyline on an open cylinder
// behind the stands. Evening and night are the same shader with other colours
// (lighting.js TIMES): a low gold sun; a dark sky, dim clouds and a moon.
import * as THREE from 'three';
import { LIGHT, lightOf } from './lighting.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// R = cumulus density, G = how sunlit (0.5 neutral), B = cirrus, A = thickness (the density
// blurred: deep in a cloud = its shadowed underside). Tileable.
function cloudTexture() {
  const N = 1024, r = mulberry(4242);
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#000'; g.fillRect(0, 0, N, N); return g; };
  const wrapDraw = (g, x, y, rad, fn) => {
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      const px = x + ox, py = y + oy;
      if (px + rad < 0 || px - rad > N || py + rad < 0 || py - rad > N) continue;
      fn(px, py);
    }
  };
  // Cumulus as a heightfield of domes (the union of many spheres, the brighter the higher): each
  // cloud a few elliptical domes of different sizes on an irregular walk along its long axis, each
  // budding smaller domes round its rim, and those smaller ones again (cauliflower: lobes on lobes,
  // never a chain of equal puffs), so the footprints come out varied and elongated. The
  // density is a threshold of the height, so outlines are crisp, lobed curves, not soft blobs, and
  // the height's slope toward the sun (below) shades every billow on its own.
  const cu = mk();
  cu.globalCompositeOperation = 'lighten';            // (max: the union of the domes)
  const DOME = [[0, 1], [0.35, 0.94], [0.55, 0.84], [0.7, 0.71], [0.8, 0.6], [0.88, 0.47], [0.94, 0.34], [0.98, 0.2], [1, 0]];   // sqrt(1 - d^2)
  // A dome: an ellipse (aspect k, turned rot), its height falling smoothly to nothing at the rim, so
  // the density threshold draws a smooth curve however far the layer magnifies it overhead (a jump
  // at the rim read as square and diamond outlines once bilinear-magnified ~3x straight up).
  let quiet = false;
  // (Small lobes: a small dome's height falls to its rim over a few texels, so its outline came out
  // harder than the body's, its slope lit it brighter, and it hung off the rim as a bright bead once
  // magnified. None under ~5.5 texels, and those under ~16 lower, so their slope is no steeper than a
  // big lobe's: they swell the rim instead of standing off it.)
  const dome = (x, y, rad, a0, k = 1, rot = 0) => quiet || rad < 5.5 || wrapDraw(cu, x, y, rad * k, (px, py) => {
    const a = a0 * Math.min(1, 0.5 + 0.5 * (rad - 5.5) / 10.5);
    cu.save(); cu.translate(px, py); cu.rotate(rot); cu.scale(k, 1);
    const gr = cu.createRadialGradient(0, 0, 0, 0, 0, rad);
    for (const [s, v] of DOME) gr.addColorStop(s, `rgb(${Math.round(255 * a * v)},0,0)`);
    cu.fillStyle = gr; cu.beginPath(); cu.arc(0, 0, rad, 0, Math.PI * 2); cu.fill(); cu.restore();
  });
  const bud = (x, y, rad, a, depth, rot) => {
    dome(x, y, rad, a, 1 + r() * 0.35, rot + (r() - 0.5) * 0.8);
    if (depth === 0 || rad < 3) return;
    const n = 4 + Math.floor(r() * 4), a0 = r() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      // Children of very different sizes (mostly small, now and then a big one) and spacings: the
      // outline is lumps of every size, not a ring of equal bumps (REVIEW15: the edges read as foam).
      const ang = a0 + (i / n) * Math.PI * 2 + (r() - 0.5) * 1.1, d = rad * (0.6 + r() * 0.4), big = r() < 0.15, u = r();
      const k = big ? 0.6 + u * 0.15 : 0.16 + u * u * 0.56;
      bud(x + Math.cos(ang) * d, y + Math.sin(ang) * d, rad * k, a * (0.78 + r() * 0.22), depth - 1, rot);
    }
  };
  // Three kinds, so not every cloud is the same cauliflower: heaped cumulus (most), long flat-based
  // streets (domes in a straight line on a low flat base) and ragged, broken ones (low domes the noise below
  // eats into: torn edges and holes).
  for (let c = 0; c < 15; c++) {
    const big = r(), kind = r(), street = kind < 0.22, ragged = kind > 0.72;
    const size = 24 + big * big * 150, rot = r() * Math.PI;           // (mostly small, a few large)
    // The base domes on an irregular walk along the cloud's long axis, each its own size.
    let x = r() * N, y = r() * N;
    const n = 2 + Math.floor(size / 30 + r() * 2) + (street ? 2 : 0);
    for (let i = 0; i < n; i++) {
      const rad = size * (0.15 + r() * 0.26);
      if (street) dome(x, y, rad * 1.1, 0.5 + r() * 0.12, 1.25 + r() * 0.25, rot);     // (a low flat base: the domes on it make the outline)
      bud(x, y, rad * (street ? 0.85 : 1), ragged ? 0.56 + r() * 0.12 : 0.7 + r() * 0.3, size > 60 ? 3 : 2, rot);
      const step = rad * (street ? 0.7 + r() * 0.3 : 0.35 + r() * 0.4), turn = rot + (r() - 0.5) * (street ? 0.3 : 1.4);     // (overlapping: one mass, not a chain of puffs)
      x += Math.cos(turn) * step; y += Math.sin(turn) * step;
    }
  }
  // (The 8 loose tufts that stood here read as detached puffs scattered round the clouds:
  // their random draws are still taken, nothing drawn, so every cloud and strand after is unchanged.)
  quiet = true;
  for (let i = 0; i < 8; i++) bud(r() * N, r() * N, 4 + r() * r() * 14, 0.5 + r() * 0.3, 1, r() * Math.PI);
  quiet = false;
  // Cirrus: long, thin, slightly curved hair strands in families (mare's tails), on a sheet of their own,
  // added up and then softened all at once (soft hair, not scratches, once the layer magnifies it). A canvas
  // filter on every stroke is the same picture and took 8 s, half of the whole loading.
  const ci = mk();
  ci.globalCompositeOperation = 'lighter';
  ci.lineCap = 'round';
  for (let s = 0; s < 16; s++) {
    const cx = r() * N, cy = r() * N, rot = r() * Math.PI, bend = (r() - 0.5) * 0.8;
    for (let i = 0; i < 26; i++) {
      const x = cx + (r() - 0.5) * 220, y = cy + (r() - 0.5) * 110, len = 50 + r() * 150, a0 = rot + (r() - 0.5) * 0.25;
      wrapDraw(cu, x, y, len, (px, py) => {
        ci.strokeStyle = `rgba(0,0,255,${0.07 + r() * 0.1})`; ci.lineWidth = 2.5 + r() * 4;
        ci.beginPath(); ci.moveTo(px - Math.cos(a0) * len / 2, py - Math.sin(a0) * len / 2);
        ci.quadraticCurveTo(px + Math.cos(a0 + Math.PI / 2) * len * bend * 0.3, py + Math.sin(a0 + Math.PI / 2) * len * bend * 0.3, px + Math.cos(a0 + bend) * len / 2, py + Math.sin(a0 + bend) * len / 2);
        ci.stroke();
      });
    }
  }
  const a = cu.getImageData(0, 0, N, N).data, hair = softened(ci.getImageData(0, 0, N, N).data, 2, N, 2.5);
  // Density with defined, slightly soft edges; shading = how much less cloud
  // there is toward the sun (the sunward rim is bright, the far side and the
  // thick cores grey). Texel u, v follow world x, z.
  const { hx: sx, hz: sz } = lightOf('day'), off = 12;          // (the day's: the low sun is but 20 deg round from it)
  const ox = Math.round(sx * off), oy = Math.round(sz * off);
  const M = N - 1;
  // thickness: the raw density box-blurred (radius 14, both ways, wrapping)
  // A tileable value-noise fBm (four octaves, 128..16 px) varies the domes' heights a little, so no
  // scallop is a perfect circle and the cores are uneven. (Built at half size
  // and read back bilinearly: ~40 ms instead of ~150.)
  const H = N / 2, fbm = new Float32Array(H * H);
  for (let o = 0, amp = 0.5; o < 4; o++, amp *= 0.55) {
    const P = 8 << o, cell = H / P, L = new Float32Array(P * P);
    for (let i = 0; i < P * P; i++) L[i] = r();
    for (let j = 0; j < H; j++) {
      const fy = j / cell, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty), r0 = (y0 % P) * P, r1 = ((y0 + 1) % P) * P;
      for (let i = 0; i < H; i++) {
        const fx = i / cell, x0 = Math.floor(fx), tx = fx - x0, sx2 = tx * tx * (3 - 2 * tx), c0 = x0 % P, c1 = (x0 + 1) % P;
        const top = L[r0 + c0] + (L[r0 + c1] - L[r0 + c0]) * sx2, bot = L[r1 + c0] + (L[r1 + c1] - L[r1 + c0]) * sx2;
        fbm[j * H + i] += (top + (bot - top) * sy) * amp;
      }
    }
  }
  const noiseAt = (i, j) => {
    const x = i * 0.5, y = j * 0.5, x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0, x1 = (x0 + 1) % H, y1 = (y0 + 1) % H;
    const t = fbm[y0 * H + x0] + (fbm[y0 * H + x1] - fbm[y0 * H + x0]) * tx, b = fbm[y1 * H + x0] + (fbm[y1 * H + x1] - fbm[y1 * H + x0]) * tx;
    return t + (b - t) * ty;
  };
  const R = 14, raw = new Float32Array(N * N), tmp = new Float32Array(N * N), thick = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, m = a[k * 4] / 255; raw[k] = Math.max(0, m * (0.85 + 0.7 * (noiseAt(i, j) - 0.45))); }
  for (let j = 0; j < N; j++) { let sum = 0; for (let k = -R; k <= R; k++) sum += raw[j * N + (k & M)]; for (let i = 0; i < N; i++) { tmp[j * N + i] = sum / (2 * R + 1); sum += raw[j * N + ((i + R + 1) & M)] - raw[j * N + ((i - R) & M)]; } }
  for (let i = 0; i < N; i++) { let sum = 0; for (let k = -R; k <= R; k++) sum += tmp[(k & M) * N + i]; for (let j = 0; j < N; j++) { thick[j * N + i] = sum / (2 * R + 1); sum += tmp[((j + R + 1) & M) * N + i] - tmp[((j - R) & M) * N + i]; } }
  const out = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const o = (j * N + i) * 4, v = raw[j * N + i], vs = raw[((j + oy) & M) * N + ((i + ox) & M)];
    const t = Math.min(1, Math.max(0, (v - 0.18) / 0.42)), dens = t * t * (3 - 2 * t);
    const lit = Math.min(1, Math.max(0, 0.74 + (v - vs) * 1.8 - Math.max(0, v - 0.55) * 0.6));
    out[o] = dens * 255; out[o + 1] = lit * 255; out[o + 2] = Math.min(255, hair[j * N + i] * 1.6); out[o + 3] = Math.min(255, thick[j * N + i] * 255 * 1.6);
  }
  const tex = new THREE.DataTexture(out, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// One channel of a tileable N x N picture, softened by a Gaussian of `sigma` texels, across and down, round the edges.
function softened(px, ch, N, sigma) {
  const M = N - 1, n = Math.ceil(sigma * 3), k = new Float32Array(n + 1), a = new Float32Array(N * N), b = new Float32Array(N * N);
  let sum = 0;
  for (let i = 0; i <= n; i++) { k[i] = Math.exp(-(i * i) / (2 * sigma * sigma)); sum += k[i] * (i ? 2 : 1); }
  for (let i = 0; i <= n; i++) k[i] /= sum;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const v = px[(j * N + i) * 4 + ch];
    if (!v) continue;                                 // (most of the sheet is empty)
    for (let d = -n; d <= n; d++) a[j * N + ((i + d) & M)] += v * k[d < 0 ? -d : d];
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const v = a[j * N + i];
    if (!v) continue;
    for (let d = -n; d <= n; d++) b[((j + d) & M) * N + i] += v * k[d < 0 ? -d : d];
  }
  return b;
}

const lin = (hex, out) => { const c = new THREE.Color(hex); return out.set(c.r, c.g, c.b); };

// Quality hooks (uniforms: switching them recompiles nothing). uSkyDetail 1: the full sky; 0: one
// cloud population and no screen-space shading of the cloud edges (the second fetch and the
// derivatives skipped; flatter, softer-edged clouds).
export const SKY_QUALITY = { uSkyDetail: { value: 1 } };
// The sky's colours by the light it is lit by.
function paintSky(u, L) {
  const T = L.T;
  u.uSunDir.value.copy(L.discDir);
  lin(T.zenith, u.uZenith.value); lin(T.mid, u.uMid.value); lin(T.haze, u.uHorizon.value); lin(T.sunHaze, u.uSunHaze.value);
  lin(T.disc, u.uSun.value); lin(T.cloudLit, u.uCloudLit.value); lin(T.cloudShade, u.uCloudShade.value);
  u.uSunGlow.value = T.halo; u.uNight.value = L.lamps ? 1 : 0;
}

export function buildSky(parent, centreZ) {
  const uniforms = {
    uClouds: { value: cloudTexture() },        // (~80 ms in software GL)
    uTime: { value: 0 },
    ...Object.fromEntries(['uSunDir', 'uZenith', 'uMid', 'uHorizon', 'uSunHaze', 'uSun', 'uCloudLit', 'uCloudShade'].map((k) => [k, { value: new THREE.Vector3() }])),
    uSunGlow: { value: 1 }, uNight: { value: 0 },
    uSkyDetail: SKY_QUALITY.uSkyDetail,
  };
  paintSky(uniforms, LIGHT);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    vertexShader: /* glsl */`
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uClouds; uniform float uTime; uniform vec3 uSunDir;
      uniform vec3 uZenith; uniform vec3 uMid; uniform vec3 uHorizon; uniform vec3 uSunHaze; uniform vec3 uSun;
      uniform vec3 uCloudLit; uniform vec3 uCloudShade; uniform float uSkyDetail; uniform float uSunGlow; uniform float uNight;
      varying vec3 vWorld;
      #include <common>
      void main() {
        vec3 d = normalize(vWorld - cameraPosition);
        float h = max(d.y, 0.0);
        float sd = max(dot(d, uSunDir), 0.0);
        // Gradient: haze at the horizon, through a clear mid blue, to a deep zenith.
        vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.28, pow(h, 0.8)));
        sky = mix(sky, uZenith, smoothstep(0.25, 1.0, h));
        // Warm aureole round the sun, strongest low down.
        float aur = sd * sd; aur *= aur;
        sky = mix(sky, uSunHaze, aur * aur * (0.75 - 0.45 * h));
        // Clouds on a flat layer, drawn finer overhead (x1.9 at the zenith): a plain flat layer is
        // closest straight up, where its soft puffs were magnified into smeared swirls. (A slow,
        // linear rise: it keeps the mapping near isotropic at every height, so nothing is drawn
        // out into streaks on the way up; the layer's own foreshortening stays at the horizon.)
        vec2 cp = d.xz / (h + 0.09) * (1.0 + 0.9 * h);
        float up = smoothstep(0.35, 0.85, h);
        // The one cumulus tile repeats every ~7 units of the layer, so (REVIEW13 #10: the clouds repeated
        // one lobed outline) the second fetch is a second population from the same texture, twice the
        // size, turned 65 deg and drifting slowly; the sky shows both (a texel takes the denser one's
        // channels, so no cloud is faded into a ghost), and their repeats never line up. Both lookups
        // stay isotropic (a stretched one cost more anisotropic taps: ~5% of a sky-filling frame).
        // (The second fetch was the cirrus layer: its strands, seen in the layer's perspective, read
        // as god-ray streaks over the whole sky.)
        vec2 cu = cp * 0.15 + vec2(0.31, 0.17); vec4 c1;
        // (after dark from small mips: soft, and no single puffs hanging there. A branch, not a bias of 0 by day: that look-up is dearer)
        if (uNight > 0.5) c1 = texture2D(uClouds, cu, 4.0); else c1 = texture2D(uClouds, cu);
        bool fine = uSkyDetail > 0.5 && uNight < 0.5;       // (dim clouds in a dark sky: the one look-up)
        if (fine) {
          vec2 q = vec2(0.42 * cp.x + 0.91 * cp.y, -0.91 * cp.x + 0.42 * cp.y);
          vec4 c2 = texture2D(uClouds, q * 0.072 + vec2(0.6, 0.2) + vec2(0.0011, 0.0005) * uTime);
          // (the union: each texel the denser of the two, whole; fading either by height made ghosts,
          // eroding it made bubbles, so the overhead count is the texture's own: fewer, varied clouds)
          c1 = c1.r >= c2.r ? c1 : c2;
        }
        float fade = smoothstep(0.015, 0.16, h);
        // Fair-weather cumulus bank toward the horizon; a clearer, deeper sky overhead, with crisper,
        // broken (not blurrier) edges where the texture is magnified most.
        // (the cirrus streaks in the same texel fray the cumulus edges a little overhead: wisps, not a blur)
        float e = c1.r - c1.b * 0.5 * up * (1.0 - c1.r);     // (only the thin edges: no streaks across a billow)
        float cr = mix(c1.r, smoothstep(0.1, 0.75, e), 0.15 + 0.3 * up);
        // Which way the cloud's edge faces on screen (the density's screen gradient, free from the
        // derivatives): where it thickens upward we are at its base - flatter, firmer and greyer, seen
        // from below; where it thins upward, the billowed top catching the light.
        float gx = dFdx(c1.r), gy = dFdy(c1.r);
        // Only where the texture is magnified (a texel over two pixels or more): there the derivatives,
        // one per 2 x 2 pixel quad, change smoothly from quad to quad. Where it is near a texel a pixel
        // (the bank low over the stands) they jump from one quad to the next, the shading followed in
        // 2 x 2 blocks, and the blocks crawled along the roofline as the head turned.
        vec2 fwc = fwidth(cp) * 153.6;     // texels a pixel (0.15 x 1024)
        float magn = 1.0 - smoothstep(0.25, 0.7, max(fwc.x, fwc.y));
        float gdir = fine ? magn * gy / (abs(gx) + abs(gy) + 0.004) : 0.0;
        float base = smoothstep(0.15, 0.8, gdir) * (1.0 - up), top = smoothstep(0.15, 0.8, -gdir);
        cr = mix(cr, smoothstep(0.28, 0.55, c1.r), base * 0.55);
        float dens = cr * fade * (1.0 - 0.3 * up);      // (overhead too: the catch puts your eyes there)
        float rim = sd * sd * sd * sd; rim *= rim;
        // Thin edges are lit through; only the thick cores show the shaded side,
        // and not round the sun, where the glare through the haze fills them in.
        float near = sd * sd * sd; near *= near;
        float lk = mix(mix(0.92, c1.g, smoothstep(0.1, 0.7, c1.r)), 1.0, near * 0.85);
        // Deep in a cloud is its shadowed underside: greyer, the thin billow edges lit through. Most of
        // all straight up (the catch puts your eyes there), where a cumulus is seen from below and its
        // whole thick middle is the flat grey base in its own shadow.
        float under = smoothstep(0.25, 0.75, c1.a) * (1.0 - near * 0.8);
        lk *= 1.0 - under * (0.38 + 0.24 * up);
        lk = clamp(lk - 0.16 * base + 0.1 * top * (1.0 - c1.r), 0.0, 1.0);
        vec3 cc = mix(uCloudShade, uCloudLit, lk) + uSunHaze * rim * (1.0 - c1.r) * 0.9;
        cc = mix(cc, uHorizon, (1.0 - fade) * 0.5);
        sky = mix(sky, cc, dens);
        // The sun: a hot disc, a tight glow and a wide one, dimmed through cloud.
        float disc = smoothstep(0.99990, 0.99994, sd);
        float glow = pow(sd, 1200.0) * 0.9 + pow(sd, 90.0) * 0.28;
        sky += uSun * (glow * uSunGlow) * (1.0 - dens * 0.8);
        sky = mix(sky, uSun * 1.6, disc * (1.0 - dens * 0.92));
        gl_FragColor = vec4(min(sky, vec3(1.0)), 1.0);
        #include <colorspace_fragment>
        // (a dark sky's slow gradient steps where the panel's 256 levels do: half a level of still, fine noise)
        if (uNight > 0.5) gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
      }`,
  });
  // Only the dome above world y = -12 m: below that, from any camera in the ground, the turf, the
  // stands or the skyline's opaque foot are always in front (the open bottom is never seen), and
  // the lower half of a full sphere was rasterised under the whole field in every view.
  const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 9, 0, Math.PI * 2, 0, Math.acos((40 - 12) / 600)), mat);
  // Drawn LAST of the opaque things (it neither writes depth nor is ever in front of anything): the
  // depth test then rejects every pixel the stands, turf and figures already cover, so the sky's
  // shader only runs where the sky shows (a third of the batter's view, not all of it).
  sky.renderOrder = 100;
  sky.name = 'sky';
  sky.position.set(0, -40, centreZ);
  sky.frustumCulled = false;
  parent.add(sky);

  const skylineMap = new THREE.CanvasTexture(canvas(2048, 512));
  skylineMap.colorSpace = THREE.SRGBColorSpace;
  skylineMap.anisotropy = 2;
  for (const _ of paintSkyline(skylineMap.image, LIGHT));
  const skyline = new THREE.Mesh(skylineGeometry(),
    new THREE.MeshBasicMaterial({ map: skylineMap, transparent: true, side: THREE.BackSide, depthWrite: false, fog: true }));
  skyline.position.set(0, 26, centreZ);
  skyline.renderOrder = -9;
  skyline.name = 'skyline';
  parent.add(skyline);

  return {
    sky, skyline, update(t) { uniforms.uTime.value = t % 10000; },
    // Another light (env.js): the skyline painted for it, a step at a time; then shown.
    prepare: (L) => paintSkyline(skylineMap.image, L),
    show(L) { paintSky(uniforms, L); skylineMap.needsUpdate = true; },
  };
}

// The skyline's cylinder in two halves sharing one 2048 x 512 texture (the 4096 x 256 panorama
// folded: the brief's 2048 limit, the same texels a metre). The second half's band is flipped so the
// two meet ground to ground in the middle (a mip level's bleed there is treeline into treeline) and
// the texture's outer edges are clear sky.
function skylineGeometry() {
  const halves = [0, 1].map((k) => {
    const g = new THREE.CylinderGeometry(330, 330, 70, 32, 1, true, k * Math.PI, Math.PI);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) { const v = uv.getY(i); uv.setY(i, k ? 0.5 - 0.5 * v : 0.5 + 0.5 * v); }
    return g;
  });
  return mergeGeometries(halves, false);
}

// Distant skyline (an open cylinder 330 m out, y -9..61 m; canvas x = the
// angle round the ground from +z toward +x, as in stadium.js). Seen over the
// roofs from up high and through the grass bank's gap (20-50 deg): layers of
// hazy hills, a town in two clusters (behind the North End and the west side)
// with varied silhouettes, sunlit faces and faint window rows, and a dense
// treeline in front; the further, the paler (mixed toward the horizon haze). By night dark shapes against the
// glow of the town, their windows lit; at dusk the first of them. A generator, onto the canvas f: a step at a time.
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function* paintSkyline(f, L) {
  const W = 4096, H = 256, r = mulberry(77), rw = mulberry(78), night = L.lamps, lit = night ? 0.34 : L.key === 'evening' ? 0.07 : 0;
  // (kept on the processor: painted again when the light changes, from one canvas to the other)
  const c = canvas(W, H), fg = f.getContext('2d', { willReadFrequently: true });
  const g = c.getContext('2d', { willReadFrequently: true });
  g.clearRect(0, 0, W, H);
  // (a canvas only notes what is drawn on it until it is read: read here, a pixel of it, so that the work is done a part at a time)
  const settle = () => g.getImageData(0, 0, 1, 1);
  const groundY = H - Math.round((9 / 70) * H);            // y = 0 on the canvas
  const haze = [L.haze.r, L.haze.g, L.haze.b].map((v) => Math.round(255 * Math.pow(v, 1 / 2.2)));
  const dim = night ? 0.09 : 1;
  const hz = (c3, k) => `rgb(${c3.map((v, i) => Math.round(v * dim + (haze[i] - v * dim) * k)).join(',')})`;
  const X = (deg) => (deg / 360) * W;
  const wrap = (fn) => { fn(0); fn(-W); fn(W); };
  // Hills: two ridgelines, the far one palest.
  for (const [base, amp, k, col, f] of [[62, 30, 0.72, [96, 122, 132], 1], [44, 18, 0.55, [78, 108, 92], 2.3]]) {
    g.fillStyle = hz(col, k);
    g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, groundY - base - amp * (0.5 + 0.3 * Math.sin(x * 0.0021 * f + base) + 0.2 * Math.sin(x * 0.0063 * f + 1.7)));
    g.lineTo(W, H); g.fill();
  }
  settle();
  yield;
  // Town: blocks and towers in clusters.
  const building = (x, w, h, k, tone) => {
    const top = groundY - h, base = [tone - 8, tone, tone + 12];
    g.fillStyle = hz(base, k); g.fillRect(x, top, w, h);
    g.fillStyle = hz(base.map((v) => v + 34), k); g.fillRect(x, top, w * 0.42, h);            // the sunlit face
    g.fillStyle = `rgba(30,40,50,${0.10 * (1 - k)})`;
    for (let y = top + 4; y < groundY - 3; y += 4) {                                         // window rows
      g.fillRect(x + 1, y, w - 2, 1);
      if (lit) for (let q = x + 1.5; q < x + w - 2; q += 2.6) if (rw() < lit) { const v = rw(); g.fillStyle = v < 0.7 ? 'rgba(255,206,132,0.85)' : v < 0.9 ? 'rgba(222,232,255,0.75)' : 'rgba(255,176,92,0.9)'; g.fillRect(q, y - 0.4, 1.4, 1.8); }
      g.fillStyle = `rgba(30,40,50,${0.10 * (1 - k)})`;
    }
    const roof = r();
    if (roof < 0.25) { g.fillStyle = hz(base, k); g.fillRect(x + w * 0.2, top - h * 0.12, w * 0.6, h * 0.12 + 1); g.fillRect(x + w * 0.35, top - h * 0.2, w * 0.3, h * 0.08 + 1); }   // setbacks
    else if (roof < 0.4) { g.fillStyle = hz(base, k); g.beginPath(); g.moveTo(x, top); g.lineTo(x + w, top); g.lineTo(x + w, top - w * 0.5); g.fill(); }   // a slanted crown
    else if (roof < 0.55) { g.fillStyle = hz(base, k); g.fillRect(x + w / 2 - 1, top - 22, 2, 22); }                  // mast
  };
  for (const [a0, a1] of [[150, 215], [262, 305]]) for (const o of [0, -W, W]) {
    for (const [n, k, tone, hmax] of [[70, 0.62, 150, 70], [40, 0.5, 132, 120], [10, 0.45, 120, 165]]) {
      for (let i = 0; i < n; i++) {
        const t = r(), x = o + X(a0 + (a1 - a0) * t), mid = 1 - Math.abs(t - 0.5) * 1.6;      // taller in the middle of a cluster
        building(x, 6 + r() * 16, 14 + r() * hmax * (0.35 + 0.65 * mid), k, tone + r() * 14);
        if (i % 12 === 11) { settle(); yield; }
      }
    }
    settle();
    yield;
  }
  // Elsewhere, a few low roofs and a church spire among the trees (seen through the bank).
  wrap((o) => {
    for (let i = 0; i < 60; i++) { const x = o + r() * W; if ((x / W) * 360 % 360 > 150 && (x / W) * 360 % 360 < 305) continue; building(x, 8 + r() * 14, 8 + r() * 14, 0.5, 150); }
    const sx = o + X(36);
    g.fillStyle = hz([150, 146, 140], 0.45); g.fillRect(sx, groundY - 34, 7, 34);
    g.beginPath(); g.moveTo(sx - 1, groundY - 34); g.lineTo(sx + 8, groundY - 34); g.lineTo(sx + 3.5, groundY - 62); g.fill();
  });
  settle();
  yield;
  // Treeline: overlapping crowns, darker low down, a few tall poplars.
  for (let i = 0; i < 4200; i++) {
    if (i % 60 === 59) { settle(); yield; }
    const x = r() * W, tall = r() < 0.06, tr = tall ? 4 + r() * 3 : 5 + r() * 9, y = groundY - (tall ? 18 + r() * 14 : 5 + r() * 14), v = r();
    g.fillStyle = hz([46 + v * 30, 70 + v * 34, 48 + v * 20], 0.32);
    g.beginPath();
    if (tall) g.ellipse(x, y, tr * 0.6, tr * 2.6, 0, 0, Math.PI * 2); else g.arc(x, y, tr, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = hz([44, 66, 48], 0.32); g.fillRect(0, groundY - 8, W, H - groundY + 8);
  // folded into 2048 x 512 (skylineGeometry): 0-180 deg on top, 180-360 deg below it upside down
  settle();
  yield;
  fg.clearRect(0, 0, W / 2, H * 2);
  fg.drawImage(c, 0, 0, W / 2, H, 0, 0, W / 2, H);
  fg.save(); fg.translate(0, H * 2); fg.scale(1, -1); fg.drawImage(c, W / 2, 0, W / 2, H, 0, 0, W / 2, H); fg.restore();
}
