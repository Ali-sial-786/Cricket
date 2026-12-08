// Your hands when you catch (REVIEW12 #1): the figures' own right hand (humanoid.js LOD 0, with its
// lengthened fingers) and the forearm (faded out toward the elbow), drawn at each
// controller's grip -- in place of the two grey spheres there were. Open while the ball is on its way;
// on the take the fingers close round the ball in the hand that has it (catching.js CatchRun.hold():
// 6 cm out along the controller), or both hands cup it between them for a two-handed take, each
// drawn in toward it until its palm meets the ball (the hands are where the controllers are;
// only that last few centimetres is made up). The left hand is the right one mirrored.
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
export const CURL = { open: 0.12, rest: 0.3, one: 1, two: 0.5 };
const RB = 0.036;                                   // the ball's radius (CONFIG.ball.radius)
const BEND_K = 1 / (RB + 0.015), BEND_L = 0.065, BEND_Y = 0.028;   // the fingers' bend at curl 1 (1/m), how far it runs, its centre-line
const THUMB = { y: 0.01, z: 0.04, k: 1.0 };          // the thumb's turn across the palm: its axis (along the hand) and rad at curl 1
const PULL_N = 0.14, PULL_T = 0.04;                 // m a hand may be drawn toward the ball it cups: along its palm's normal, across it
const FORE = 0.3, FADE = [0.2, 0.1];                  // m of forearm kept behind the wrist joint (to the elbow), and where it fades out
const ARM_BEND = 0.65;                                // rad the forearm is turned down from the hand's line

// The hand's geometry in its own frame, and where a ball sits in it at a curl (for the placing).
function handGeometry(R) {
  const body = R.lods[0].find((p) => p.name === 'Athlete_Body').geo;
  const P = body.attributes.position, N = body.attributes.normal, KT = body.attributes.kit, I = body.index.array;
  const { o, a, n } = R.grip, z = new THREE.Vector3().crossVectors(a, n);
  const map = new Int32Array(P.count).fill(-1), pos = [], nrm = [], col = [];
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
    const b = ARM_BEND * THREE.MathUtils.smoothstep(-t, 0, 0.04), cb = Math.cos(b), sb = Math.sin(b), pt = t, pz = d.dot(z);
    pos.push(pt * cb - pz * sb, d.dot(n), pt * sb + pz * cb);
    q.set(N.getX(v), N.getY(v), N.getZ(v));
    const nt = q.dot(a), nz = q.dot(z);
    nrm.push(nt * cb - nz * sb, q.dot(n), nt * sb + nz * cb);
    const ao = 0.55 + 0.45 * KT.getY(v), fade = THREE.MathUtils.smoothstep(t, -FADE[0], -FADE[1]);
    col.push(ao, ao, ao, fade);
  }
  const idx = [];
  for (let i = 0; i < I.length; i += 3) {
    const A = map[I[i]], B = map[I[i + 1]], C = map[I[i + 2]];
    if (A >= 0 && B >= 0 && C >= 0) idx.push(A, B, C);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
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
    const psi = c * THUMB.k * tw, cs = Math.cos(psi), sn = Math.sin(psi), dy = y - THUMB.y, dz = z - THUMB.z;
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
function handMaterial(curl, fade) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xc89a7a, vertexColors: true, transparent: fade, depthWrite: !fade });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uCurl = curl;
    const K = KNUCKLE.toFixed(4), f = (x) => x.toFixed(4);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uCurl;')
      .replace('#include <beginnormal_vertex>', `
        vec3 objectNormal = vec3(normal);
        float cs_ = position.x - ${K}, ck = uCurl * ${f(BEND_K)} + 1e-4, cth = cs_ > 0.0 ? ck * min(cs_, ${f(BEND_L)}) : 0.0;
        float cc = cos(cth), csn = sin(cth);
        objectNormal.xy = vec2(objectNormal.x * cc - objectNormal.y * csn, objectNormal.x * csn + objectNormal.y * cc);
        float tw = cs_ > 0.0 ? 0.0 : smoothstep(0.035, 0.055, position.z) * smoothstep(0.0, 0.05, position.x);
        float psi = uCurl * ${f(THUMB.k)} * tw, pc = cos(psi), ps = sin(psi);
        objectNormal.yz = vec2(objectNormal.y * pc + objectNormal.z * ps, -objectNormal.y * ps + objectNormal.z * pc);`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = vec3(position);
        if (cs_ > 0.0) {
          float e_ = max(0.0, cs_ - ${f(BEND_L)}), m_ = position.y - ${f(BEND_Y)};
          transformed.x = ${K} + csn / ck + e_ * cc - m_ * csn; transformed.y = ${f(BEND_Y)} + (1.0 - cc) / ck + e_ * csn + m_ * cc;
        }
        if (tw > 0.0) { float dy_ = transformed.y - ${f(THUMB.y)}, dz_ = transformed.z - ${f(THUMB.z)};
          transformed.y = ${f(THUMB.y)} + dy_ * pc + dz_ * ps; transformed.z = ${f(THUMB.z)} - dy_ * ps + dz_ * pc; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        if (diffuseColor.a ${fade ? '>=' : '<'} 0.995) discard;`);
  };
  mat.customProgramCacheKey = () => 'catchHand2' + (fade ? 'f' : 'o');
  return mat;
}

const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _n = new THREE.Vector3();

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
    this.hands = [0, 1].map((i) => {
      const curl = { value: CURL.open };
      const mesh = new THREE.Mesh(geo, handMaterial(curl, false)), fade = new THREE.Mesh(geo, handMaterial(curl, true));
      for (const m of [mesh, fade]) { m.position.copy(off); m.quaternion.copy(toGrip); m.frustumCulled = false; }
      mesh.name = i ? 'catchHandR' : 'catchHandL'; fade.name = mesh.name + 'Fade';
      const grip = new THREE.Group();                             // at the controller's grip
      const mirror = new THREE.Group();                           // (the left hand: the right one mirrored across the grip's x)
      if (i === 0) mirror.scale.x = -1;
      mirror.add(mesh, fade); grip.add(mirror);
      grip.visible = false;
      scene.add(grip);
      return { grip, mirror, mesh, fade, curl, target: CURL.open };
    });
    this.material = this.hands.flatMap((h) => [h.mesh.material, h.fade.material]);
    // (the desktop's one hand: raised in front of you, palm to the ball, fingers up)
    this.deskQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, -1, 0)));
    this.visible = false;
  }

  setSkin(color) { for (const m of this.material) m.color.copy(color); }

  hide() {
    if (!this.visible) return;
    this.visible = false;
    for (const h of this.hands) { h.grip.visible = false; h.curl.value = CURL.open; h.target = CURL.open; }
  }

  // dt: s; input: the InputManager (xr: its left / right grip poses); run: the CatchRun (or null);
  // desk: the desktop hand's point {x, y, z} and the head's quaternion (not in XR).
  update(dt, input, run, desk, headQ) {
    this.visible = true;
    const held = run && run.held, two = held && run.two && run.cupped !== false;
    for (let i = 0; i < 2; i++) {
      const h = this.hands[i], side = i ? 'right' : 'left', g = h.grip;
      h.target = !held ? CURL.open : two ? CURL.two : (held === side || held === 'mouse') ? CURL.one : CURL.rest;
      // (closing fast, the take; opening slower)
      const k = h.target > h.curl.value ? dt / 0.06 : dt / 0.3;
      h.curl.value += Math.max(-k, Math.min(k, h.target - h.curl.value));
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
}
