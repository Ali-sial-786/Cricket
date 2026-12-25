// Your hands when you catch (REVIEW12 #1): the figures' own right hand (humanoid.js LOD 0, with its
// lengthened fingers) and the forearm (faded out toward the elbow), drawn at each
// controller's grip -- in place of the two grey spheres there were. Open while the ball is on its way;
// on the take the fingers close round the ball in the hand that has it (catching.js CatchRun.hold():
// 6 cm out along the controller), or both hands cup it between them for a two-handed take, each
// drawn in toward it until its palm meets the ball (the hands are where the controllers are;
// only that last few centimetres is made up). The left hand is the right one mirrored.
//
// The skin is shaded as skin (REVIEW13 #12): light wrapped round the fingers with a warm band where it
// turns into shade, a soft sheen, palms paler than the backs, nails on the fingertips; a sweatband at
// the wrist. The forearm runs from the wrist toward where your elbow would be (a two-bone guess from
// your head and the controller), so it goes down and back out of your line of sight to the ball, and
// its faded end never lies over the ball at the take.
//
// Built once (catchHands(scene) after the rig has loaded); update() each frame allocates nothing.
// The fingers curl from the knuckle line (humanoid.js KNUCKLE) round an arc, in the hand's own frame,
// the thumb brought in across the palm as they close.
import * as THREE from 'three';
import { athleteRig, KNUCKLE } from './humanoid.js';

// Grip space (WebXR): x right, y up, -z out along the controller; the palm of the right hand faces -x,
// the thumb +y. The hand's own frame (built below): x along the hand (wrist to fingertips), y out of the
// palm, z = x cross y (to the thumb).
export const HOLD = { x: 0, y: 0.02, z: -0.06 };    // catching.js CatchRun.hold(): the ball in one hand (grip space)
export const CURL = { open: 0.36, rest: 0.3, one: 1, two: 0.5, rod: 2.55 };   // (open: ready, the fingers a little curled -- a catcher's hands, not flat blades, REVIEW14 #10)
const RB = 0.036;                                   // the ball's radius (CONFIG.ball.radius)
const BEND_K = 1 / (RB + 0.015), BEND_L = 0.065, BEND_Y = 0.028;   // the fingers' bend at curl 1 (1/m), how far it runs, its centre-line
const THUMB = { y: 0.01, z: 0.04, k: 1.0, max: 1.3 };          // the thumb's turn across the palm: its axis (along the hand), rad at curl 1, and the most (round a rod it closes over the fingers)
const PULL_N = 0.14, PULL_T = 0.04;                 // m a hand may be drawn toward the ball it cups: along its palm's normal, across it
const FORE = 0.3, FADE = [0.2, 0.1];                  // m of forearm kept behind the wrist joint (to the elbow), and where it fades out
const ARM_BEND = 0.65;                                // rad the forearm is turned down from the hand's line, with no elbow to aim at (the desktop)
const WRIST_MAX = 1.25;                               // rad the forearm may turn from the hand's line at the wrist
const BAND = [-0.064, -0.026];                        // m behind the wrist joint: the sweatband
// Your arm, for the elbow's guess: the shoulder from the eyes (m: out to the side, down, back, in the head's
// level frame), the upper arm and the forearm (wrist joint to elbow).
const SHOULDER = { side: 0.19, down: 0.24, back: 0.06 }, UPPER = 0.29, FOREARM = 0.262;

// The hand's geometry in its own frame, and where a ball sits in it at a curl (for the placing).
function handGeometry(R) {
  const body = R.lods[0].find((p) => p.name === 'Athlete_Body').geo;
  const P = body.attributes.position, N = body.attributes.normal, KT = body.attributes.kit, I = body.index.array;
  const { o, a, n } = R.grip, z = new THREE.Vector3().crossVectors(a, n);
  const map = new Int32Array(P.count).fill(-1), pos = [], nrm = [], col = [], kind = [];
  const d = new THREE.Vector3(), q = new THREE.Vector3();
  for (let v = 0; v < P.count; v++) {
    if (KT.getX(v) !== 5 || P.getX(v) >= 0) continue;          // (skin, on the figure's right)
    d.set(P.getX(v), P.getY(v), P.getZ(v)).sub(o);
    const t = d.dot(a);
    if (t < -FORE || d.addScaledVector(a, -t).length() > 0.075) continue;
    map[v] = pos.length / 3;
    d.set(P.getX(v), P.getY(v), P.getZ(v)).sub(o);
    // (the forearm turned down from the wrist, away from the thumb, as it runs from a controller held
    // pointing ahead -- not straight back at your eyes, where you would look down it into its faded end)
    // (turned at the wrist toward the elbow in the vertex shader, uArm: here it runs straight on from the hand)
    pos.push(t, d.dot(n), d.dot(z));
    q.set(N.getX(v), N.getY(v), N.getZ(v));
    nrm.push(q.dot(a), q.dot(n), q.dot(z));
    const ao = 0.55 + 0.45 * KT.getY(v), fade = THREE.MathUtils.smoothstep(t, -FADE[0], -FADE[1]);
    col.push(ao, ao, ao, fade);
    kind.push(0);
  }
  const idx = [];
  for (let i = 0; i < I.length; i += 3) {
    const A = map[I[i]], B = map[I[i + 1]], C = map[I[i + 2]];
    if (A >= 0 && B >= 0 && C >= 0) idx.push(A, B, C);
  }
  // the sweatband: a ribbed sleeve round the wrist, its section the forearm's own a few millimetres out,
  // its edges rolled (kind 1: the shader gives it its colour and ribs)
  {
    const NA = 20, base = pos.length / 3, rows = [[BAND[0], 0.0015], [BAND[0] + 0.004, 0.0038], [BAND[1] - 0.004, 0.0038], [BAND[1], 0.0015]];
    let cy = 0, cz = 0, cn = 0;
    for (let i = 0; i < base; i++) if (pos[i * 3] > BAND[0] - 0.006 && pos[i * 3] < BAND[1] + 0.006) { cy += pos[i * 3 + 1]; cz += pos[i * 3 + 2]; cn++; }
    cy /= Math.max(1, cn); cz /= Math.max(1, cn);
    const rAt = (t, ang) => {
      let r = 0.026;
      for (let i = 0; i < base; i++) {
        if (Math.abs(pos[i * 3] - t) > 0.008) continue;
        const dy = pos[i * 3 + 1] - cy, dz = pos[i * 3 + 2] - cz, da = Math.atan2(dz, dy) - ang;
        if (Math.abs(Math.atan2(Math.sin(da), Math.cos(da))) < 0.4) r = Math.max(r, Math.hypot(dy, dz));
      }
      return r;
    };
    // (each angle's radius the most the skin reaches anywhere under the band and a little past its edges,
    // smoothed round: a radius per row let the wrist's flare toward the hand poke through the band's edge
    // in a zigzag, REVIEW16 A4; the band is a straight-edged sleeve over all of it)
    const R0 = [];
    for (let k = 0; k < NA; k++) { const ang = (k / NA) * Math.PI * 2; let r = 0; for (let t = BAND[0] - 0.002; t <= BAND[1] + 0.0061; t += 0.004) r = Math.max(r, rAt(t, ang)); R0.push(r); }
    const RS = R0.map((r, k) => Math.max(r, (R0[(k + NA - 1) % NA] + 2 * r + R0[(k + 1) % NA]) / 4));
    for (const [t, out] of rows) for (let k = 0; k < NA; k++) {
      const ang = (k / NA) * Math.PI * 2, r = RS[k] + out;
      pos.push(t, cy + Math.cos(ang) * r, cz + Math.sin(ang) * r);
      const tilt = t === BAND[0] ? -0.6 : t === BAND[1] ? 0.6 : 0;
      nrm.push(tilt, Math.cos(ang), Math.sin(ang));
      col.push(0.9, 0.9, 0.9, 1);
      kind.push(1);
    }
    for (let r = 0; r < rows.length - 1; r++) for (let k = 0; k < NA; k++) {
      const a0 = base + r * NA + k, a1 = base + r * NA + (k + 1) % NA, b0 = a0 + NA, b1 = a1 + NA;
      idx.push(a0, a1, b0, a1, b1, b0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.attributes.normal.normalized = false;
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(idx);
  { const Nn = g.attributes.normal; for (let i = 0; i < Nn.count; i++) { const x = Nn.getX(i), y = Nn.getY(i), w = Nn.getZ(i), l = Math.hypot(x, y, w) || 1; Nn.setXYZ(i, x / l, y / l, w / l); } }
  g.computeBoundingSphere();
  return g;
}

// The curl (the vertex shader below, on the CPU): p (hand frame) at curl c, into out. Past the knuckle
// line the fingers bend round an arc (curl 1: one round the ball, the fingers' centre-line RB + 15 mm from its centre) for
// BEND_L, straight beyond; the thumb turns in across the palm.
export function curlPoint(x, y, z, c, out) {
  const s = x - KNUCKLE, tw = thumbW(x, z, s);
  if (s > 0) {
    const k = c * BEND_K + 1e-4, th = k * Math.min(s, BEND_L), e = Math.max(0, s - BEND_L), cs = Math.cos(th), sn = Math.sin(th), m = y - BEND_Y;
    x = KNUCKLE + sn / k + e * cs - m * sn; y = BEND_Y + (1 - cs) / k + e * sn + m * cs;
  }
  if (tw > 0) {
    const psi = Math.min(c * THUMB.k, THUMB.max) * tw, cs = Math.cos(psi), sn = Math.sin(psi), dy = y - THUMB.y, dz = z - THUMB.z;
    y = THUMB.y + dy * cs + dz * sn; z = THUMB.z - dy * sn + dz * cs;
  }
  return out.set(x, y, z);
}
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
function thumbW(x, z, s) { return s > 0 ? 0 : sstep(0.035, 0.055, z) * sstep(0.0, 0.05, x); }

// Where a ball of radius RB sits in the hand curled to c: touching it nowhere closer than RB, in the
// most contact with it (the fingers round it, the palm under it); the hand frame.
export function nestle(geo, c, out) {
  const P = geo.attributes.position, n = P.count, pts = new Float32Array(n * 3), v = new THREE.Vector3();
  let zc = 0, nz = 0;
  for (let i = 0; i < n; i++) {
    curlPoint(P.getX(i), P.getY(i), P.getZ(i), c, v); pts[i * 3] = v.x; pts[i * 3 + 1] = v.y; pts[i * 3 + 2] = v.z;
    if (P.getX(i) > KNUCKLE) { zc += P.getZ(i); nz++; }
  }
  zc /= Math.max(1, nz);
  let best = -1, bx = 0.08, by = 0.07;
  for (let x = 0.03; x <= 0.14; x += 0.003) for (let y = 0.02; y <= 0.12; y += 0.003) {
    let ok = true, hit = 0;
    for (let i = 0; i < n && ok; i++) {
      const dx = pts[i * 3] - x, dy = pts[i * 3 + 1] - y, dz = pts[i * 3 + 2] - zc, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < (RB + 0.0015) * (RB + 0.0015)) ok = false;
      else if (d2 < (RB + 0.01) * (RB + 0.01)) hit++;
    }
    if (ok && hit - y * 200 > best) { best = hit - y * 200; bx = x; by = y; }
  }
  return out.set(bx, by, zc);
}

// (two passes over the one geometry: the hand and the forearm's solid part opaque, then the faded end
// blended without writing depth -- else, the forearm running back toward your eyes, its faded end hid
// the hand behind it)
// arm: { value: Matrix3 } the forearm's turn at the wrist (hand frame), shared by a hand's two passes.
// ball: { value: Vector4 } the ball (world xyz, w 1 when it counts): the faded pass is never drawn over it.
function handMaterial(curl, arm, fade, ball, band) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xc89a7a, vertexColors: true, transparent: fade, depthWrite: !fade });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uCurl = curl; sh.uniforms.uArm = arm; sh.uniforms.uBallW = ball; sh.uniforms.uBand = band;
    const K = KNUCKLE.toFixed(4), f = (x) => x.toFixed(4);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        uniform float uCurl; uniform mat3 uArm; attribute float kind;
        varying vec3 vHandP; varying vec3 vHandN; varying float vKind; varying vec3 vWorldP;`)
      .replace('#include <beginnormal_vertex>', `
        vec3 objectNormal = vec3(normal);
        vHandP = position; vHandN = normal; vKind = kind;
        // (the forearm, behind the wrist joint, turned toward the elbow: all of it past 3.5 cm back, eased in from the wrist)
        float aw = 1.0 - smoothstep(-0.035, 0.0, position.x);
        objectNormal = normalize(mix(objectNormal, uArm * objectNormal, aw));
        float cs_ = position.x - ${K}, ck = uCurl * ${f(BEND_K)} + 1e-4, cth = cs_ > 0.0 ? ck * min(cs_, ${f(BEND_L)}) : 0.0;
        float cc = cos(cth), csn = sin(cth);
        objectNormal.xy = vec2(objectNormal.x * cc - objectNormal.y * csn, objectNormal.x * csn + objectNormal.y * cc);
        float tw = cs_ > 0.0 ? 0.0 : smoothstep(0.035, 0.055, position.z) * smoothstep(0.0, 0.05, position.x);
        float psi = min(uCurl * ${f(THUMB.k)}, ${f(THUMB.max)}) * tw, pc = cos(psi), ps = sin(psi);
        objectNormal.yz = vec2(objectNormal.y * pc + objectNormal.z * ps, -objectNormal.y * ps + objectNormal.z * pc);`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = vec3(position);
        if (aw > 0.0) transformed = mix(transformed, uArm * transformed, aw);
        if (cs_ > 0.0) {
          float e_ = max(0.0, cs_ - ${f(BEND_L)}), m_ = position.y - ${f(BEND_Y)};
          transformed.x = ${K} + csn / ck + e_ * cc - m_ * csn; transformed.y = ${f(BEND_Y)} + (1.0 - cc) / ck + e_ * csn + m_ * cc;
        }
        if (tw > 0.0) { float dy_ = transformed.y - ${f(THUMB.y)}, dz_ = transformed.z - ${f(THUMB.z)};
          transformed.y = ${f(THUMB.y)} + dy_ * pc + dz_ * ps; transformed.z = ${f(THUMB.z)} - dy_ * ps + dz_ * pc; }
        vWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vHandP; varying vec3 vHandN; varying float vKind; varying vec3 vWorldP; uniform vec4 uBallW; uniform vec3 uBand;
        float gSSS = 1.0, gSpec = 0.05;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (diffuseColor.a ${fade ? '>=' : '<'} 0.995) discard;
        ${fade ? `// (the faded forearm is never blended over the ball: where it is in front of it, it is not drawn)
        if (uBallW.w > 0.5) {
          vec3 r = vWorldP - cameraPosition, b = uBallW.xyz - cameraPosition; float rl = length(r); vec3 rd = r / rl;
          float tb = dot(b, rd);
          if (rl < tb && length(b - rd * tb) < ${f(RB * 1.25)}) discard;
        }` : ''}
        {
          // skin (hand frame, before the curl: x along the hand, y out of the palm). The palm and the
          // fingers' undersides paler and pinker (the more so on dark skin), the backs and knuckles a shade
          // darker; nails on the backs of the fingertips; a faint mottle
          vec3 sk = diffuseColor.rgb;
          float lum = dot(sk, vec3(0.3, 0.55, 0.15)), dark = 1.0 - smoothstep(0.15, 0.45, lum);
          float palm = smoothstep(-0.1, 0.6, vHandN.y) * smoothstep(-0.03, 0.0, vHandP.x);
          vec3 palmC = mix(sk * vec3(1.08, 0.98, 0.94), mix(sk, vec3(0.78, 0.6, 0.52), 0.55), dark);
          sk = mix(sk, palmC, palm);
          float knuck = exp(-pow((vHandP.x - ${K}) / 0.012, 2.0)) * (1.0 - smoothstep(-0.6, 0.0, vHandN.y));
          sk *= 1.0 - 0.1 * knuck - 0.05 * (1.0 - smoothstep(-0.7, 0.0, vHandN.y));
          float tipX = vHandP.x - ${K};
          float nail = smoothstep(0.052, 0.06, tipX) * (1.0 - smoothstep(-0.7, -0.35, vHandN.y));
          sk = mix(sk, mix(vec3(0.86, 0.68, 0.64), sk, 0.35) * (0.95 + 0.1 * dark), nail * 0.85);
          gSpec = mix(0.05, 0.3, nail);
          sk *= 1.0 + 0.035 * sin(vHandP.x * 210.0 + 1.3 * sin(vHandP.z * 170.0)) * sin(vHandP.z * 190.0 - vHandP.y * 120.0);
          diffuseColor.rgb = sk;
          // the sweatband: towelling in your team's trim, in ribs round the wrist, its rolled edges in shade
          if (vKind > 0.5) {
            float rib = 0.93 + 0.07 * sin(atan(vHandP.z, vHandP.y) * 44.0);
            float edge = smoothstep(0.0, 0.006, min(vHandP.x - ${f(BAND[0])}, ${f(BAND[1])} - vHandP.x));
            diffuseColor.rgb = uBand * rib * (0.78 + 0.22 * edge);
            gSSS = 0.0; gSpec = 0.0;
          }
        }`)
      .replace('#include <lights_lambert_pars_fragment>', `
        varying vec3 vViewPosition;
        struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
        // skin: light wrapped round the fingers, a warm red band where it turns into shade, a soft broad sheen
        void RE_Direct_Hand( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
          float nl = dot( geometryNormal, directLight.direction ), w = 0.35 * gSSS + 0.1;
          vec3 irr = directLight.color * max( 0.0, ( nl + w ) / ( ( 1.0 + w ) * ( 1.0 + w ) ) );
          irr += directLight.color * gSSS * vec3( 0.4, 0.12, 0.05 ) * max( 0.0, max( 0.0, ( nl + 0.5 ) / 1.5 ) - max( nl, 0.0 ) );
          reflectedLight.directDiffuse += irr * BRDF_Lambert( material.diffuseColor );
          vec3 H = normalize( directLight.direction + geometryViewDir );
          reflectedLight.directSpecular += directLight.color * gSpec * pow( max( dot( geometryNormal, H ), 0.0 ), 12.0 ) * smoothstep( -0.05, 0.3, nl );
        }
        void RE_IndirectDiffuse_Hand( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
          reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
        }
        #define RE_Direct RE_Direct_Hand
        #define RE_IndirectDiffuse RE_IndirectDiffuse_Hand`);
  };
  mat.customProgramCacheKey = () => 'catchHand6' + (fade ? 'f' : 'o');
  return mat;
}

const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _n = new THREE.Vector3();
const _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _e = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
const _x = new THREE.Vector3(-1, 0, 0), _zAx = new THREE.Vector3(0, 0, 1);
const TURN_MAX = 0.9;                                 // rad: how far a palm turns toward the ball at the ready

export class CatchHands {
  constructor(scene) {
    const R = athleteRig();
    const geo = handGeometry(R);
    // (the hand frame in grip space: along the hand -> -z, out of the palm -> -x, to the thumb -> +y)
    const toGrip = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0)));
    this.b1 = nestle(geo, CURL.one, new THREE.Vector3());        // the ball in one hand (hand frame)
    this.b2 = nestle(geo, CURL.two, new THREE.Vector3());        // ... and cupped in two
    // The hand placed so the ball held in it is at HOLD.
    const off = this.b1.clone().applyQuaternion(toGrip).multiplyScalar(-1).add(new THREE.Vector3(HOLD.x, HOLD.y, HOLD.z));
    // (a rod gripped, CURL.rod: its middle at the centre of the fingers' bend; grip space, the right hand's)
    this.rod = new THREE.Vector3(KNUCKLE, BEND_Y + 1 / (CURL.rod * BEND_K), 0).applyQuaternion(toGrip).add(off);
    this.ballW = { value: new THREE.Vector4() };                   // (the ball, world: see handMaterial)
    this.band = { value: new THREE.Color(0.9, 0.89, 0.86) };      // (the sweatbands' colour: your team's trim, setSkin)
    this.hands = [0, 1].map((i) => {
      const curl = { value: CURL.open }, arm = { value: new THREE.Matrix3().setFromMatrix4(_m.makeRotationY(-ARM_BEND)) };
      const mesh = new THREE.Mesh(geo, handMaterial(curl, arm, false, this.ballW, this.band)), fade = new THREE.Mesh(geo, handMaterial(curl, arm, true, this.ballW, this.band));
      for (const m of [mesh, fade]) { m.position.copy(off); m.quaternion.copy(toGrip); m.frustumCulled = false; }
      mesh.name = i ? 'catchHandR' : 'catchHandL'; fade.name = mesh.name + 'Fade';
      const grip = new THREE.Group();                             // at the controller's grip
      const mirror = new THREE.Group();                           // (the left hand: the right one mirrored across the grip's x)
      if (i === 0) mirror.scale.x = -1;
      const turn = new THREE.Group();                             // (the palm turned toward the ball as it comes: about the hand's long axis)
      mirror.add(mesh, fade); turn.add(mirror); grip.add(turn);
      grip.visible = false;
      scene.add(grip);
      return { grip, turn, mirror, mesh, fade, curl, arm, target: CURL.open, tw: 0 };
    });
    this.material = this.hands.flatMap((h) => [h.mesh.material, h.fade.material]);
    // (the desktop's one hand: raised in front of you, palm to the ball, fingers up)
    this.deskQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, -1, 0)));
    this.visible = false;
  }

  // Your skin, and your team's trim for the sweatbands (off-white without one).
  setSkin(color, trim = null) {
    for (const m of this.material) m.color.copy(color);
    if (trim) this.band.value.copy(trim); else this.band.value.setRGB(0.9, 0.89, 0.86);
  }

  hide() {
    if (!this.visible) return;
    this.visible = false;
    for (const h of this.hands) { h.grip.visible = false; h.curl.value = CURL.open; h.target = CURL.open; }
  }

  // The drawn hand i (0 left, 1 right) closed round an upright rod at p (world), by w (0 on your controller .. 1 on
  // the rod): q is the holder's frame (x to the right, y up the rod), so its thumb is up the rod and its fingers go
  // round the far side -- however you hold the controller (trophy.js; after update(), which puts it back there).
  grip(i, p, q, w, headPose) {
    const h = this.hands[i], g = h.grip;
    if (!this.visible || !g.visible || w <= 0) return;
    g.quaternion.slerp(_qb.copy(q), w);
    _w.copy(this.rod); if (!i) _w.x = -_w.x;
    g.position.lerp(_v.copy(p).sub(_w.applyQuaternion(g.quaternion)), w);
    h.tw *= 1 - w; h.turn.quaternion.setFromAxisAngle(_zAx, h.tw);
    if (headPose) this.aimForearm(h, i ? 1 : -1, headPose);
  }

  // dt: s; input: the InputManager (xr: its left / right grip poses); run: the CatchRun (or null);
  // desk: the desktop hand's point {x, y, z} and the head's quaternion (not in XR).
  update(dt, input, run, desk, headQ) {
    this.visible = true;
    const held = run && run.held, two = held && run.two && run.cupped !== false, grip = run && run.grip;       // (grip: [left, right], round something else: the cup, trophy.js)
    { const b = held ? run.holdPos : run && run.g && run.g.world && run.g.world.ball ? run.g.world.ball.pos : null;
      if (b) this.ballW.value.set(b.x, b.y, b.z, 1); else this.ballW.value.w = 0; }
    for (let i = 0; i < 2; i++) {
      const h = this.hands[i], side = i ? 'right' : 'left', g = h.grip;
      h.target = grip ? (grip[i] ? CURL.rod : CURL.open) : !held ? CURL.open : two ? CURL.two : (held === side || held === 'mouse') ? CURL.one : CURL.rest;
      // (closing fast, the take; opening slower)
      const delta = h.target - h.curl.value;
      h.curl.value += Math.abs(delta) < 0.001 ? delta : delta * -Math.expm1(-dt / (delta > 0 ? 0.016 : 0.075));
      if (input.xr) {
        const c = input[side];
        g.visible = c.connected;
        if (!g.visible) continue;
        g.position.set(c.gripPose.p.x, c.gripPose.p.y, c.gripPose.p.z);
        g.quaternion.set(c.gripPose.q.x, c.gripPose.q.y, c.gripPose.q.z, c.gripPose.q.w);
      } else {
        g.visible = i === 1 && !!desk;
        if (!g.visible) continue;
        g.quaternion.copy(_q.set(headQ.x, headQ.y, headQ.z, headQ.w)).multiply(this.deskQ);
        g.position.set(desk.x, desk.y, desk.z).sub(_v.set(HOLD.x, HOLD.y, HOLD.z).applyQuaternion(g.quaternion));
      }
      if (input.xr) this.turnToBall(h, i, held ? null : run && run.g && run.g.world && run.g.world.ball && run.g.world.ball.active ? run.g.world.ball.pos : null, dt);
      if (input.xr) this.aimForearm(h, i ? 1 : -1, input.headPose);
      // Cupped in two: each hand drawn in toward the ball until its palm meets it.
      if (two && input.xr) {
        g.updateMatrixWorld(true);
        h.mesh.getWorldQuaternion(_q);
        _n.set(0, 1, 0).applyQuaternion(_q);                       // (out of the palm, the world)
        _w.copy(this.b2); h.mesh.localToWorld(_w);                   // (where the ball would sit in it)
        _v.set(run.holdPos.x, run.holdPos.y, run.holdPos.z).sub(_w);
        const dn = _v.dot(_n);
        _v.addScaledVector(_n, -dn);
        const lt = _v.length();
        if (lt > PULL_T) _v.multiplyScalar(PULL_T / lt);
        _v.addScaledVector(_n, Math.max(0, Math.min(PULL_N, dn)));
        g.position.add(_v);
      }
    }
  }

  // At the ready, each palm turned toward the ball as it comes (REVIEW14 #10): about the hand's long axis
  // (the controller's), at most TURN_MAX, eased; back square (palms facing each other, the cup) once it
  // is held. The hand stays where the controller is; only its roll is drawn. i: 0 left, 1 right.
  turnToBall(h, i, ball, dt) {
    let want = 0;
    if (ball) {
      const g = h.grip;
      g.updateMatrixWorld(true);
      _w.set(ball.x, ball.y, ball.z); g.worldToLocal(_w);
      _w.x -= HOLD.x; _w.y -= HOLD.y; _w.z -= HOLD.z;
      const lxy = Math.hypot(_w.x, _w.y), l = _w.length();
      if (l > 1e-3 && lxy > 1e-3) {
        // (the palm's way in grip space: the right hand's -x, the left's +x; the ball's way square to the hand)
        const ap = i ? Math.PI : 0, ad = Math.atan2(_w.y, _w.x);
        let th = ad - ap; th = Math.atan2(Math.sin(th), Math.cos(th));
        want = Math.max(-TURN_MAX, Math.min(TURN_MAX, th)) * Math.min(1, (lxy / l) * 2.5);
      }
    }
    h.tw += (want - h.tw) * -Math.expm1(-8 * dt);
    h.turn.quaternion.setFromAxisAngle(_zAx, h.tw);
  }

  // The forearm turned at the wrist toward where your elbow is (a guess): your shoulder from your eyes
  // (SHOULDER, in the head's level frame), the elbow where an upper arm and a forearm of your length
  // meet between it and your wrist, bent down and out (as an arm reaching for a ball is). side: -1
  // left, +1 right; head: { p, q } (world). Into h.arm (the hand frame), at most WRIST_MAX from the hand's line.
  aimForearm(h, side, head) {
    if (!head || !head.p) return;
    const hq = head.q;
    _f.set(0, 0, -1).applyQuaternion(_qa.set(hq.x, hq.y, hq.z, hq.w)).setY(0);
    if (_f.lengthSq() < 1e-6) _f.set(0, 0, -1);
    _f.normalize(); _r.set(-_f.z, 0, _f.x);                          // (level: ahead, and to the right)
    _s.set(head.p.x, head.p.y, head.p.z).addScaledVector(_r, side * SHOULDER.side).addScaledVector(_f, -SHOULDER.back);
    _s.y -= SHOULDER.down;
    h.grip.updateMatrixWorld(true);
    _w.set(0, 0, 0); h.mesh.localToWorld(_w);                        // (the wrist joint: the hand frame's origin)
    _v.subVectors(_w, _s);
    const D = Math.min(UPPER + FOREARM - 1e-3, Math.max(0.08, _v.length()));
    _v.normalize();
    // (the bend's way: down, and out to the arm's side, square to the shoulder-to-wrist line)
    _u.set(0, -1, 0).addScaledVector(_r, side * 0.6);
    _u.addScaledVector(_v, -_u.dot(_v));
    if (_u.lengthSq() < 1e-6) _u.set(0, -1, 0).addScaledVector(_v, -_v.y);
    _u.normalize();
    const a = (UPPER * UPPER - FOREARM * FOREARM + D * D) / (2 * D), hh = Math.sqrt(Math.max(0, UPPER * UPPER - a * a));
    _e.copy(_s).addScaledVector(_v, a).addScaledVector(_u, hh);      // the elbow (world)
    h.mesh.worldToLocal(_e);                                          // (the hand frame: the mirror for the left hand included)
    const l = _e.length();
    if (l < 1e-4) return;
    _e.multiplyScalar(1 / l);
    // from the hand's line behind the wrist (-x) to the elbow, at most WRIST_MAX
    const ang = Math.acos(Math.max(-1, Math.min(1, _e.dot(_x))));
    _qa.setFromUnitVectors(_x, _e);
    if (ang > WRIST_MAX) _qa.slerp(_q.identity(), 1 - WRIST_MAX / ang);
    h.arm.value.setFromMatrix4(_m.makeRotationFromQuaternion(_qa));
  }
}
