// Stadium environment, built for Quest 3S: everything static is merged into a
// handful of meshes with vertex colours / small canvas textures, one instanced
// crowd with a cheering vertex shader, no realtime shadows.
//
//   sky dome with painted clouds + sun · distant skyline · tone-mapped lighting
//   the bowl, roofs, pavilion, towers, boards and crowd (stadium.js, crowd.js)
//   · striped turf with a worn rim · detailed pitch · sightscreens
import * as THREE from 'three';
import { PITCH } from '../physics/pitch.js';
import { CONFIG } from '../config.js';
import { part, merge } from './util.js';
import { buildLights, aimLights, setLight, lightOf } from './lighting.js';
import { ShadowPool } from './shadows.js';
import { buildSky } from './sky.js';
import { buildGround, SIGHTSCREEN } from './ground.js';
import { buildStadium, sunVisibility, SUN_BLOCKERS } from './stadium.js';
import { buildCrowd } from './crowd.js';
import { buildNight } from './nightShow.js';
import { freezeStatic } from './drawCost.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CZ = PITCH.centerZ;
const rand = mulberry(7);
function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function canvasTex(w, h, draw, { repeat = null, srgb = true, aniso = 8 } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

// The sightscreen's face: vertical slats (panels with seams), a soft sheen
// that is lighter toward the top, and faint weathering. Its own random
// stream, so the rest of the ground is laid out as before.
function sightscreenTexture() {
  const r = mulberry(1234);
  return canvasTex(1024, 512, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#3a4554'); grad.addColorStop(0.45, '#2a3341'); grad.addColorStop(1, '#1d232d');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    const n = 16, pw = w / n;
    for (let i = 0; i < n; i++) {
      // Each panel a touch different, darker at its edges (slightly curved slats).
      const v = (r() - 0.5) * 0.06;
      g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v * 1.5})`;
      g.fillRect(i * pw, 0, pw, h);
      const s = g.createLinearGradient(i * pw, 0, (i + 1) * pw, 0);
      s.addColorStop(0, 'rgba(0,0,0,0.22)'); s.addColorStop(0.5, 'rgba(255,255,255,0.03)'); s.addColorStop(1, 'rgba(0,0,0,0.22)');
      g.fillStyle = s; g.fillRect(i * pw, 0, pw, h);
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(i * pw, 0, 7, h);                 // seam (~18 cm: a line still at 85 m)
      g.fillStyle = 'rgba(255,255,255,0.13)'; g.fillRect(i * pw + 7, 0, 3, h);     // its lit lip
    }
    // A fine horizontal weave (the mesh of the slats), too faint to move against a white ball.
    for (let y = 0; y < h; y += 4) { g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(0, y, w, 1); }
    // Horizontal stiffeners showing through.
    for (const y of [0.33, 0.66]) { g.fillStyle = 'rgba(0,0,0,0.32)'; g.fillRect(0, y * h - 3, w, 6); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(0, y * h + 3, w, 2); }
    // Weathering: faint streaks and grain.
    for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.035})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 20 + r() * 120); }
    for (let i = 0; i < 9000; i++) { const l = r() < 0.5; g.fillStyle = l ? `rgba(255,255,255,${r() * 0.05})` : `rgba(0,0,0,${r() * 0.12})`; g.fillRect(r() * w, r() * h, 1.5, 1.5); }
  }, { aniso: 4 });
}

// The rope (cushion and 30-yard discs, ground.js), the sightscreens' faces and their frames, posts
// and bogies: three looks, one draw (they were three materials: a switch each, twice a frame).
// One Lambert with the rope's map, the screen's map as a second sampler and vertex colours; aKind
// picks per triangle (0 rope: its map, 1 screen face: the screen map and its faint emissive lift,
// 2 frame: vertex colour only), so each keeps exactly the colour it had. Two-sided, as the rope
// was; the screens' back faces are dropped in the shader, as they were culled (drawn, they would
// tie with the front faces at the edges). Nothing here is ever 140 m from a camera: no fog.
function groundFurniture(rope, faces, frame, screenMap) {
  const kinds = [];
  const prep = (g, kind, white) => {
    g = g.clone();
    if (!g.index) { const n = g.attributes.position.count, ix = new Uint32Array(n); for (let i = 0; i < n; i++) ix[i] = i; g.setIndex(new THREE.BufferAttribute(ix, 1)); }
    const n = g.attributes.position.count;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (white) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    g.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color', 'aKind'].includes(k)) g.deleteAttribute(k);
    kinds.push(g);
  };
  rope.updateMatrix();
  prep(rope.geometry.clone().applyMatrix4(rope.matrix), 0, true);
  for (const f of faces) prep(f, 1, true);
  prep(frame, 2, false);
  const geo = mergeGeometries(kinds, false);
  geo.computeBoundingSphere();
  const mat = new THREE.MeshLambertMaterial({ map: rope.material.map, vertexColors: true, emissive: 0x0d1117, side: THREE.DoubleSide, fog: false });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uScreen = { value: screenMap };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aKind;\nvarying float vKind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = aKind;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uScreen;\nvarying float vKind;')
      // (a kind is the same over a whole triangle, so each fetch keeps its own derivatives)
      .replace('#include <map_fragment>', 'vec2 dUx = dFdx(vMapUv), dUy = dFdy(vMapUv);\nif (vKind > 0.5 && !gl_FrontFacing) discard;\nif (vKind < 0.5) diffuseColor *= textureGrad(map, vMapUv, dUx, dUy);\nelse if (vKind < 1.5) diffuseColor *= textureGrad(uScreen, vMapUv, dUx, dUy);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (vKind < 0.5 || vKind > 1.5) totalEmissiveRadiance = vec3(0.0);');
  };
  mat.customProgramCacheKey = () => 'ground-furniture';
  mat.userData.uniforms = { uScreen: { value: screenMap } };      // (warmup.js: its textures)
  rope.removeFromParent();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'boundary';
  return mesh;
}

// time: the time of day it is built in (lighting.js TIMES).
export function buildEnvironment(scene, { time = 'day' } = {}) {
  const L0 = setLight(time);
  const root = new THREE.Group(); root.name = 'environment';
  const stadium = new THREE.Group(); stadium.name = 'stadium';
  const pitchGroup = new THREE.Group(); pitchGroup.name = 'pitch';
  root.add(stadium, pitchGroup);

  // ---------------------------------------------------------- light, sky, ground
  // (render/lighting.js: the light, at any time of day; render/sky.js: dome, clouds, skyline;
  // render/ground.js: turf, pitch and creases, boundary cushion, 30-yard discs.)
  const lights = buildLights(root, scene);
  const skyView = buildSky(stadium, CZ);
  const sky = skyView.sky;
  const field = buildGround(stadium, pitchGroup, L0), { ground, pitchMesh, rope } = field;
  pitchGroup.userData.pitchMesh = pitchMesh;

  // ---------------------------------------------------------- stadium + crowd
  // The bowl, roofs, pavilion, towers, screen frame, boards and the crowd
  // live in stadium.js / crowd.js, lit by the same light.
  const bowlRoot = new THREE.Group(); bowlRoot.position.z = CZ; stadium.add(bowlRoot);
  const bowl = buildStadium(bowlRoot, L0);
  const crowd = buildCrowd(bowl.spots, { blocks: bowl.blocks, light: L0, sunSeen: sunVisibility, maxCount: CONFIG.render.crowdMax });
  bowlRoot.add(crowd);
  const screenPos = bowl.screenPos.clone().setZ(bowl.screenPos.z + CZ);
  // What there is after dark (nightShow.js), on the stands' own frame: over some seats, on the masts' heads, along the roofs' edge.
  const S = SUN_BLOCKERS, night = buildNight(bowlRoot, {
    centreZ: CZ, people: crowd.children, house: (k) => { bowl.house(k); crowd.userData.uniforms.uHouse.value = k; },
    masts: S.towers.map((t) => ({ x: t.cx * 0.99, y: t.H + 8.4, z: t.cz * 0.99 })),
    lips: [326, 338, 350, 10, 18, 56, 74, 106, 124, 148, 166, 194, 212, 262, 281, 300].map((a) => ({ x: Math.sin(a * Math.PI / 180) * (S.roof.rF + 0.6), y: S.roof.yF + 0.4, z: Math.cos(a * Math.PI / 180) * (S.roof.rF + 0.6) })),
  });

  // ---------------------------------------------------------- sightscreens
  // Black for a white ball, but a real structure: a lit, slatted face (dark
  // charcoal-navy with panel seams, a soft top-to-bottom sheen and a little
  // weathering) in a galvanised frame, on posts with back braces and wheeled
  // bogies, so it reads as a screen and not as a hole in the world.
  const { w: SW, h: SH, bottom: SB } = SIGHTSCREEN;           // face width, height, bottom edge (ground.js: its baked shadow)
  const ssTex = sightscreenTexture();
  // (a faint emissive lift: the screen in the stands' shade is a dark face, not a hole; no fog on
  // the screens: never 140 m from a camera, where the haze starts, so it only cost uniforms)
  const ss = [], faces = [];
  for (const dir of [-1, 1]) {
    const z = CZ + dir * (CONFIG.field.boundaryRadius + SIGHTSCREEN.behindRope);
    const face = new THREE.PlaneGeometry(SW, SH);
    if (dir > 0) face.rotateY(Math.PI);                       // face the pitch
    faces.push(face.translate(0, SB + SH / 2, z));
    const back = z + dir * 0.18;                              // behind the face
    // (open toward the pitch: that side of it lay 3 cm behind the face, which from the far, high cameras is
    // nearer than the depth buffer can tell apart -- half the face went dark and flickered)
    const slab = new THREE.BoxGeometry(SW, SH, 0.3), I = Array.from(slab.index.array);
    I.splice(dir > 0 ? 30 : 24, 6); slab.setIndex(I);
    ss.push(part(slab, 0x3a4049, [0, SB + SH / 2, back]));
    // Frame: top, bottom and side rails, standing a little proud of the face.
    const fz = z - dir * 0.06, rail = 0x9ba3ac;
    ss.push(part(new THREE.BoxGeometry(SW + 0.7, 0.4, 0.26), rail, [0, SB + SH + 0.14, fz]));
    ss.push(part(new THREE.BoxGeometry(SW + 0.7, 0.32, 0.26), rail, [0, SB - 0.1, fz]));
    for (const sx of [-1, 1]) ss.push(part(new THREE.BoxGeometry(0.36, SH + 0.7, 0.26), rail, [sx * (SW / 2 + 0.17), SB + SH / 2, fz]));
    // Its shadow on the turf: a dark band at its foot, darkest right under it (it stands in it).
    ss.push(part(new THREE.BoxGeometry(SW + 1.6, 0.02, 1.4), 0x26331f, [0, 0.012, z - dir * 0.55]));
    ss.push(part(new THREE.BoxGeometry(SW + 3.0, 0.02, 0.95), 0x33452a, [0, 0.01, z - dir * 1.725]));      // (side by side, not one on the other)
    // A cap along the top.
    ss.push(part(new THREE.BoxGeometry(SW + 0.8, 0.12, 0.9), 0x2b3038, [0, SB + SH + 0.4, back]));
    // Posts, back braces and wheeled bogies.
    for (const x of [-12.4, -6.2, 0, 6.2, 12.4]) {
      ss.push(part(new THREE.BoxGeometry(0.22, SB + SH + 0.4, 0.22), 0x6b737d, [x, (SB + SH + 0.4) / 2, back + dir * 0.28]));
      const brace = new THREE.BoxGeometry(0.12, 7.6, 0.12);
      ss.push(part(brace, 0x5d646e, [x, 3.4, back + dir * 2.2], [-dir * 0.62, 0, 0]));
      ss.push(part(new THREE.BoxGeometry(0.3, 0.25, 4.6), 0x4a5059, [x, 0.42, back + dir * 2.0]));
      for (const wz of [0.4, 3.9]) ss.push(part(new THREE.CylinderGeometry(0.28, 0.28, 0.16, 12), 0x1d2025, [x, 0.28, back + dir * wz], [0, 0, Math.PI / 2]));
    }
  }
  stadium.add(groundFurniture(rope, faces, merge(ss), ssTex));

  night.show(L0);
  scene.add(root);
  // Nothing built here moves (the crowd and the LED boards move in their shaders; MR moves
  // the rig, not this): matrices once, not every frame (drawCost.js). Things added later
  // (the stumps, the machine, the scoreboard) keep their own updates.
  freezeStatic(root);
  // The time of day changes in two parts (game/daylight.js decides when). prepare(key): everything that has the light painted or baked
  // into it worked out again on the processor, work(ms) a little a frame, while the graphics chip goes on drawing the copies it has:
  // the stands and the crowd per vertex, in steps of a fraction of a millisecond, then what is painted (the ground's and the skyline's
  // canvases: single strokes there take several, so `painting` says whether this is a moment for them). show(key): the new ones sent,
  // the lights, the sky and the haze with them, all in one frame (a dark one).
  let held = L0.key, making = null;               // (what the processor's copies are lit by, and what is being made)
  const PAINT = {};
  function* make(L) { yield* bowl.prepare(L); yield* crowd.userData.prepare(L); yield PAINT; yield* skyView.prepare(L); yield* field.prepare(L); }
  const culled = [];
  const env = {
    root, stadium, pitchGroup, crowd, sky, ground,
    time: L0.key,
    prepare(key) {
      key = lightOf(key).key;
      if (making ? making.key === key : held === key) return;
      held = null; making = { key, it: make(lightOf(key)), painting: false };
    },
    // Some of it, for about ms: true while there is more to do (now).
    work(ms, painting = true) {
      if (!making || (making.painting && !painting)) return false;
      const t = performance.now();
      do {
        const r = making.it.next();
        if (r.done) { held = making.key; making = null; return false; }
        if (r.value === PAINT) { making.painting = true; if (!painting) return false; }
      } while (performance.now() - t < ms);
      return true;
    },
    ready(key) { return held === lightOf(key).key; },
    nearly(key) { return env.ready(key) || (!!making && making.painting && making.key === lightOf(key).key); },      // (all but the painting)
    show(key) {
      const L = lightOf(key);
      if (env.time === L.key) return false;
      env.prepare(L.key); env.work(Infinity);
      setLight(L.key); env.time = L.key;
      aimLights(lights, scene);
      for (const part of [skyView, bowl, crowd.userData, field, night]) part.show(L);
      ShadowPool.relight();
      return true;
    },
    get haze() { return lightOf(env.time).haze; },          // (what the sky is cleared to: main.js, game/daylight.js)
    // Everything in the ground drawn for a frame, also what is behind you: what is new goes to the graphics chip now, in the dark,
    // and not when you turn round.
    drawAll(on) {
      if (on) { env.drawAll(false); root.traverse((o) => { if (o.isMesh && o.frustumCulled) { o.frustumCulled = false; culled.push(o); } }); } else { for (const o of culled) o.frustumCulled = true; culled.length = 0; }
    },
    screen: { pos: screenPos, look: new THREE.Vector3(0, screenPos.y - 5, CZ) },
    // The stadium screen's panel (ui.js), placed: drawn with the LED boards (stadium.js).
    adoptScreen(panel) { stadium.add(panel.mesh); bowl.adoptScreen(panel); },
    update(dt, t) {
      bowl.update(t);
      skyView.update(t);
      field.update(dt);
      night.update(dt);
    },
    // What kind of pitch it is, as it looks (game/pitches.js pitchLook). now: at once.
    setPitch: (look, now) => field.setPitch(look, now),
    night,
    // A big moment ('six' 'four' 'wicket' 'win' and more: nightShow.js), fans: the colours of the side it is for (teams.js), at: where the ball
    // went. The boards say so all round the ground, and after dark there is something in the sky.
    moment(kind, fans, at = null) {
      const word = { six: 'SIX', four: 'FOUR', wicket: 'WICKET', win: 'WINNERS' }[kind];
      if (fans) { night.colours(fans.a[0], fans.b[0]); if (word) bowl.message(word, fans.a[0], fans.b[0], kind === 'win' ? 12 : 5.5); }
      night.moment(kind, at);
    },
    // Nothing of a game left on the ground: the boards' ads, the stands in their seats, an empty night sky.
    quiet() { bowl.message(null); crowd.userData.still(); night.clear(); },
    // The crowd's visual reaction (game.crowdReact): boundaries spread from where the ball went.
    crowdReact(kind, strength, ballPos) {
      const ang = ballPos && Math.hypot(ballPos.x, ballPos.z - CZ) > 40 ? Math.atan2(ballPos.x, ballPos.z - CZ) : null;
      return crowd.userData.react(kind, strength, ang == null ? null : (ang + Math.PI * 2) % (Math.PI * 2));
    },
  };
  return env;
}
