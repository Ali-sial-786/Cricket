// How you see yourself: first person (optionally from behind a helmet grille)
// or from just behind your player. Plus the pieces that need:
//   buildHelmetGrille()   head-locked peak + grille bars, placed at the eyes each frame
//   PlayerBowlerActor     a body for you when you bowl (its hands on your controllers, the ball in its fingers)
//   NearCull              hides any body (or bat) that would be inside your head
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Actor } from './actors.js';
import { Humanoid } from './humanoid.js';
import { heelFor, clamp, sstep, hyp, nm, angDiff } from './anim.js';
import { GRIP_BETA } from './gear.js';
import { CONFIG } from '../config.js';

// ---------------------------------------------------------------- helmet
// Built in eye space: x right, y up, -z forward, metres from the point
// between the eyes. Bars sit below the eye line, the peak above it, so the
// view straight ahead stays clear (as through a real helmet).
export function buildHelmetGrille() {
  const g = new THREE.Group();
  g.name = 'helmetGrille';
  // Titanium grille: smooth round bars, lit, with a soft highlight; welds a shade darker.
  const steel = new THREE.MeshPhongMaterial({ color: 0x5d646d, specular: 0xe8eef5, shininess: 70, vertexColors: true });
  // Shell: glossy navy outside, dark padded lining inside.
  const shell = new THREE.MeshPhongMaterial({ color: 0x172d63, specular: 0x5a6f9e, shininess: 55, side: THREE.DoubleSide });
  const lining = new THREE.MeshLambertMaterial({ map: liningTexture(), color: 0xffffff, side: THREE.DoubleSide });
  // Parts are collected per material and merged: three draws for the whole helmet.
  const S = [], SH = [], LI = [];
  const put = (list, geo, pos = [0, 0, 0], rotY = 0, tint = 1) => {
    geo.rotateY(rotY); geo.translate(...pos);
    const g2 = geo.index ? geo.toNonIndexed() : geo;
    if (list === S) { const n = g2.attributes.position.count; g2.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(tint), 3)); }
    list.push(g2);
  };
  const R = 0.12;                                    // grille radius around the face
  const arc = 2.0;                                   // radians of wrap
  // Torus arcs start on +X and turn toward +Z once laid flat; this yaw puts
  // the middle of the arc straight ahead (-Z).
  const AHEAD = arc / 2 + Math.PI / 2;
  const levels = [[-0.042, R], [-0.074, R + 0.004], [-0.106, R + 0.008]];
  for (const [y, r] of levels) {
    const t = new THREE.TorusGeometry(r, 0.0028, 8, 64, arc);
    t.rotateX(Math.PI / 2);
    put(S, t, [0, y, 0], AHEAD);
  }
  // Vertical bars, and a small weld where each crosses a horizontal one.
  for (const a of [0, -0.6, 0.6]) {
    const r = R + 0.004;
    put(S, new THREE.CylinderGeometry(0.0028, 0.0028, 0.072, 8), [Math.sin(a) * r, -0.075, -Math.cos(a) * r]);
    for (const [y, rr] of levels) put(S, new THREE.SphereGeometry(0.0042, 8, 6), [Math.sin(a) * rr, y, -Math.cos(a) * rr], 0, 0.62);
  }
  // The grille's side mounts where it bolts to the shell (at the edge of vision).
  for (const sx of [-1, 1]) {
    const a = sx * (arc / 2 - 0.05);
    put(SH, new THREE.BoxGeometry(0.006, 0.07, 0.012), [Math.sin(a) * (R + 0.004), -0.07, -Math.cos(a) * (R + 0.004)], -a);
  }
  // Peak: smooth shell edge, the brim, and the padded lining just above the eyes.
  put(SH, new THREE.CylinderGeometry(R + 0.01, R + 0.012, 0.016, 64, 1, true, Math.PI - 1.15, 2.3), [0, 0.1, 0]);
  put(LI, new THREE.CylinderGeometry(R - 0.002, R - 0.002, 0.022, 64, 1, true, Math.PI - 1.1, 2.2), [0, 0.088, 0]);
  const brim = new THREE.RingGeometry(R + 0.008, R + 0.034, 64, 1, Math.PI + Math.PI / 2 - 0.95, 1.9);
  brim.rotateX(-Math.PI / 2 + 0.2);
  put(SH, brim, [0, 0.094, 0]);
  const clean = (list, keep) => list.map((x) => { for (const k of Object.keys(x.attributes)) if (!keep.includes(k)) x.deleteAttribute(k); return x; });
  g.add(new THREE.Mesh(mergeGeometries(clean(S, ['position', 'normal', 'color'])), steel));
  g.add(new THREE.Mesh(mergeGeometries(clean(SH, ['position', 'normal'])), shell));
  g.add(new THREE.Mesh(mergeGeometries(clean(LI, ['position', 'normal', 'uv'])), lining));
  g.traverse((o) => { if (o.isMesh) { o.renderOrder = 10; o.frustumCulled = false; } });
  g.visible = false;
  return g;
}

// Quilted foam with a stitched seam, for the inside of the peak.
function liningTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 32;
  const x = c.getContext('2d');
  x.fillStyle = '#1d2026'; x.fillRect(0, 0, 256, 32);
  for (let i = 0; i < 256; i += 16) {
    const gr = x.createLinearGradient(i, 0, i + 16, 0);
    gr.addColorStop(0, '#16181d'); gr.addColorStop(0.5, '#2a2e36'); gr.addColorStop(1, '#16181d');
    x.fillStyle = gr; x.fillRect(i, 4, 16, 24);
  }
  x.strokeStyle = '#5a6170'; x.setLineDash([3, 3]); x.lineWidth = 1;
  x.beginPath(); x.moveTo(0, 5.5); x.lineTo(256, 5.5); x.moveTo(0, 26.5); x.lineTo(256, 26.5); x.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------- your bowler
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _w = new THREE.Vector3(), _p = new THREE.Vector3(), _al = new THREE.Vector3(), _pm = new THREE.Vector3();
const _q = new THREE.Quaternion(), _hq = new THREE.Quaternion(), _e = new THREE.Euler(), _M = new THREE.Matrix4();
const FIST = [0.075, 0.025];       // m: the middle of a closed hand from its wrist joint, along it and out of the palm
const HAND_LEN = 0.19, WRIST_Y = 0.04;   // m: wrist joint to fingertips; the wrist's own thickness
const EYES = [0.11, 0.1];          // m: your eyes above and in front of your head's joint
const LEAN = 0.08, SAG = 0.04;     // rad: how far forward a run's trunk leans; m his head may ride lower than yours on the run (a run bobs, your headset does not)
const TRUNK = 0.66, SHOULDER = [0.182, -0.184, 0.006];   // m (model units): hips to the head's joint; that joint to a shoulder (across, up, ahead)
const REACH = 0.545, TURN = [0.06, 0.12], TURN_MOST = [1.4, 0.4], TURN_RATE = 9;   // m an arm reaches before its shoulder goes with it (model units); what turning and tipping the shoulders 1 rad costs against it (m); the most (rad); rad/s
const STANCE = [[0.14, 0.04], [-0.14, 0]];   // m: where you stand, left foot and right (to your left, ahead)
const STEP = { off: 0.13, turn: 0.55, t: 0.26, up: 0.05 };   // a foot steps back under you from so far off (m, rad), in t s, so high
const BEND = { side: 0.3, flex: 0.9, turn: 1.0, hang: 0.35 };   // what an elbow gives way to: the wrist bent sideways, bent, the forearm twisted (rad that cost 1 each), and hanging

// Which way a controller's hand points: along the fingers (a) and out of the palm (n), world. In a headset (WebXR's grip
// space) the hand is a fist round a rod: the thumb's end of it to -Z, the arm to +Y, the back of the right hand to +X (the
// left's to -X), and a rod lies askew across a palm (GRIP_BETA). On a monitor (input.js bowlPose) the arm runs up +Y and
// the palm faces +Z.
export function handAxes(q, side, xr, a, n) {
  if (xr) { a.set(0, -Math.sin(GRIP_BETA), -Math.cos(GRIP_BETA)); n.set(side === 'R' ? -1 : 1, 0, 0); } else { a.set(0, 1, 0); n.set(0, 0, 1); }
  _hq.set(q.x, q.y, q.z, q.w); a.applyQuaternion(_hq); n.applyQuaternion(_hq);
}

// You, bowling: a body under your head, its arms and hands on your controllers, the ball in the fingers of the right one.
export class PlayerBowlerActor extends Actor {
  constructor(scene) {
    super(scene, { team: 'home', seed: 9, headgear: 'bare' });
    this.visible = false;
    this.prev = null;
    this.held = false; this.grip = 0;             // the ball is in your hand; how far your fingers are round it (0..1)
    this.foot = [0, 1].map(() => ({ p: new THREE.Vector3(), a: 0, p0: new THREE.Vector3(), a0: 0, k: 1 }));
    this.down = false; this.onMove = 0;           // (the feet stand where they are put, on; how much he is on the move, 0..1)
    this.wrist = [new THREE.Vector3(), new THREE.Vector3()]; this.turn = new THREE.Vector2();      // where your wrists are, left and right; the shoulders' turn and tip (rad)
    this._gframe = 0; this._gdt = 1 / 72; this._tw = undefined; this._eb = undefined;
  }
  // The ball in your fingers, or gone from them.
  hold(on) { this.held = !!on; }
  // How it lies in them with the hand turned as handQ (into q): the seam along the first two fingers, turned by `cant` rad
  // to swing it; across them for a spinner. (The seam's plane is the ball mesh's XZ.)
  seam(handQ, xr, spinner, cant, q) {
    handAxes(handQ, 'R', xr, _al, _pm); _c.crossVectors(_al, _pm);
    q.setFromRotationMatrix(spinner ? _M.makeBasis(_c, _al, _pm) : _M.makeBasis(_al, _c.negate(), _pm));
    if (cant) q.premultiply(_hq.setFromAxisAngle(_al, cant));
  }
  // head, right, left: poses {p, q} in the world (or null: no such controller); t: seconds; xr: in a headset; dz: m the
  // hands go on along the pitch (on a monitor, where the run-up moves you after they were read).
  update(dt, t, head, right, left, look, xr = true, dz = 0) {
    const h = this.h;
    _q.set(head.q.x, head.q.y, head.q.z, head.q.w);
    const yaw = _e.setFromQuaternion(_q, 'YXZ').y + Math.PI;                       // headset looks down -Z; the figure faces +Z at heading 0
    const J = this._neck || (this._neck = new THREE.Vector3());
    J.set(0, -EYES[0], EYES[1]).applyQuaternion(_q).add(head.p);
    if (this.prev && dt > 0) {
      const v = hyp(J.x - this.prev.x, J.z - this.prev.z) / dt;
      this.speed += (Math.min(7, v) - this.speed) * Math.min(1, dt * 8);
    } else { this.down = false; this.prev = new THREE.Vector3(); this.turn.set(0, 0); }
    this.prev.copy(J);
    this.pos.set(J.x, 0, J.z);
    // (the chest does not turn with every look: looking round, it stays put until the head is well
    // off it (it follows a little behind); moving, it turns your way)
    const go = this.speed > 0.35, off = angDiff(this.heading, yaw);
    this.turnToward(this.speed > 0.6 ? yaw : Math.abs(off) > 0.7 ? yaw - Math.sign(off) * 0.7 : this.heading, dt, this.speed > 0.6 ? 9 : 4);
    this.gait(dt);
    // (his fingers close round the ball and open as it goes, as the other side's bowler's do: people.js BowlerView)
    this.grip = this.held ? Math.min(1, this.grip + dt / 0.3) : Math.max(0, this.grip - dt / 0.1);
    h.setGrip(this.grip);
    this.restArms();
    h.reset();
    this.onFeet(t);
    this.poseKey = 'own';
    this.smooth(dt, 0.25); this._fn = this._n;
    if (right) this.wristAt('R', right, xr, dz, this.wrist[1]);
    if (left) this.wristAt('L', left, xr, dz, this.wrist[0]);
    this.underHead(J, go, dt, xr ? _p.set(0, 0, -9).applyQuaternion(_q.set(head.q.x, head.q.y, head.q.z, head.q.w)).add(head.p) : look, !!left, !!right);
    if (go) this.down = false; else this.standOn(dt);
    this._gframe++; this._gdt = Math.max(dt, 1 / 144);        // (the arms' rates: your hands move on through a pause and slow motion)
    if (right) this.reach('R', right, xr);
    if (left) this.reach('L', left, xr);
    h.syncShadow();
  }
  // Your head is where the headset is, turned as yours is, and the body hangs from it: the trunk upright (bent over when you
  // are down low), the shoulders square but for what your hands need of them, the hips up or down for the rest with the
  // feet staying where the stride has them. J: your head's joint; go: on the move; look: a point ahead of your eyes.
  underHead(J, go, dt, look, hasL, hasR) {
    const h = this.h, sc = h.root.scale.y, B = h.bones, T = this.turn;
    h.update();
    for (let i = 0; i < 2; i++) { const s = i ? 'R' : 'L'; h.worldPos(nm('ankle', s), _ank[i]); B[nm('ankle', s)].getWorldQuaternion(_anq[i]); }
    // (down low: a third of the way by bending over, the rest in the knees)
    const on = sstep(0, 1, this.onMove = clamp(this.onMove + (go ? dt : -dt) / 0.2, 0, 1)), lean = Math.max(LEAN * on, Math.acos(clamp(1 - Math.max(0, STAND_J * sc - J.y) / (3 * TRUNK * sc), 0.5, 1)));
    this.shoulders(J, lean, dt, hasL, hasR);
    B.hips.quaternion.slerp(_q.setFromEuler(_e.set(lean / 2, 0.35 * T.x, 0, 'YXZ')), 0.6);
    B.chest.getWorldQuaternion(_hq).slerp(_tq.setFromEuler(_e.set(lean, this.heading + T.x, T.y, 'YXZ')), 0.85);
    h.setWorldQuat('spine', B.hips.getWorldQuaternion(_q).slerp(_hq, 0.5)); h.setWorldQuat('chest', _hq);
    if (look) h.lookAt(look, 1);
    h.update(); h.worldPos('head', _a);
    const up = J.y - _a.y, dx = J.x - _a.x, dz = J.z - _a.z;
    B.hips.position.y += (Math.max(Math.min(up, 0), Math.min(up - SAG, 0.16)) * on + clamp(up, -0.55, 0.14) * (1 - on)) / sc;
    h.root.position.x += dx; h.root.position.z += dz;
    if (!go) return;
    h.update();
    for (let i = 0; i < 2; i++) {
      const s = i ? 'R' : 'L'; _ank[i].x += dx; _ank[i].z += dz;
      // (a leg reaching for the turf is never locked straight)
      const hip = h.worldPos(nm('hip', s), _b), far = hip.distanceTo(_ank[i]), most = LEG * sc; if (far > most) _ank[i].lerp(hip, 1 - most / far);
      h.ikLeg(s, _ank[i], h.worldPos(nm('knee', s), _p).addScaledVector(this.forward(_c), 0.6));
      h.setWorldQuat(nm('ankle', s), _anq[i]);
    }
    h.update(); h.clearFoot('L'); h.clearFoot('R');
  }
  // The shoulders turned (this.turn.x, rad to the left) and tipped (.y, the right one up) as little as brings your hands
  // within an arm's length of them: side on with one hand up at the batter and the ball behind you, the bowling shoulder
  // up as the arm comes over. (A few steps of least squares from where they were, no faster than a trunk turns.)
  shoulders(J, lean, dt, hasL, hasR) {
    const T = this.turn, m = TURN_RATE * dt, e = 0.04, L = _over[0], Y = _over[1], R = _over[2], ky = TURN[0] * TURN[0], kr = TURN[1] * TURN[1];
    let y = T.x, r = T.y;
    for (let n = 0; n < 3; n++) {
      this.overreach(J, lean, y, r, hasL, hasR, L); this.overreach(J, lean, y + e, r, hasL, hasR, Y); this.overreach(J, lean, y, r + e, hasL, hasR, R);
      let a = ky, b = 0, c = kr, g = ky * y, f = kr * r;
      for (let i = 0; i < 2; i++) { const u = (Y[i] - L[i]) / e, v = (R[i] - L[i]) / e; a += u * u; b += u * v; c += v * v; g += L[i] * u; f += L[i] * v; }
      const det = a * c - b * b;
      y = clamp(y - (c * g - b * f) / det, -TURN_MOST[0], TURN_MOST[0]); r = clamp(r - (a * f - b * g) / det, -TURN_MOST[1], TURN_MOST[1]);
    }
    T.set(T.x + clamp(y - T.x, -m, m), T.y + clamp(r - T.y, -m, m));
  }
  // How far each hand (out: left, right; m) is beyond its arm with the shoulders turned y and tipped r.
  overreach(J, lean, y, r, hasL, hasR, out) {
    const sc = this.h.root.scale.y;
    _tq.setFromEuler(_e.set(lean, this.heading + y, r, 'YXZ'));
    for (let i = 0; i < 2; i++) {
      _a.set(i ? -SHOULDER[0] : SHOULDER[0], SHOULDER[1], SHOULDER[2]).multiplyScalar(sc).applyQuaternion(_tq).add(J);
      out[i] = (i ? hasR : hasL) ? Math.max(0, _a.distanceTo(this.wrist[i]) - REACH * sc) : 0;
    }
  }
  // Standing: each foot stays where it is on the turf as you lean and look about, and steps back under you, one at a time,
  // when you have moved off it. (They stay down as you crouch: up on the toes when it is deep.)
  standOn(dt) {
    const h = this.h, F = this.foot, sc = h.root.scale.y, heel = heelFor(h);
    h.update();
    for (let i = 0; i < 2; i++) {
      const o = F[i], side = i ? 'R' : 'L', at = this.footWorld(_a, STANCE[i][0], STANCE[i][1]);
      // (from a run: the foot that is down stays, the other steps to its place)
      if (!this.down) { h.worldPos(nm('ankle', side), o.p).y = 0; o.a = this.heading; o.k = 1; }
      if (o.k >= 1 && F[1 - i].k >= 1 && (hyp(at.x - o.p.x, at.z - o.p.z) > STEP.off || Math.abs(angDiff(o.a, this.heading)) > STEP.turn)) { o.k = 0; o.p0.copy(o.p); o.a0 = o.a; }
      let up = 0;
      if (o.k < 1) {
        o.k = Math.min(1, o.k + dt / STEP.t);
        const w = sstep(0, 1, o.k); o.p.lerpVectors(o.p0, at, w); o.a = o.a0 + angDiff(o.a0, this.heading) * w; up = STEP.up * Math.sin(Math.PI * o.k);
      }
      // (the knee over the toes: ahead, and up when you squat)
      _w.set(o.p.x, (h.ankleHeight + heel) * sc + up, o.p.z);
      h.ikLeg(side, _w, _p.set(o.p.x + Math.sin(o.a), _w.y + 1.4, o.p.z + Math.cos(o.a)));
      _hq.setFromAxisAngle(_up, o.a);
      if (heel > 0) _hq.multiply(_q.setFromAxisAngle(_side, Math.asin(Math.min(0.9, heel / h.toeLength))));
      h.setWorldQuat(nm('ankle', side), _hq);
    }
    this.down = true;
  }
  // Where a hand's wrist is (out): the hand turned as yours is and closed where your fist is, or, with the ball in it, where
  // the ball is in its fingers.
  wristAt(side, pose, xr, dz, out) {
    const h = this.h, sc = h.root.scale.y;
    handAxes(pose.q, side, xr, _al, _pm);
    out.set(pose.p.x, pose.p.y, pose.p.z + dz).sub(h.handPoint(_al, _pm, FIST[0], FIST[1], 0, _d));
    if (side === 'R' && this.grip > 0) {
      const o = CONFIG.bowling.ballHoldOffset;
      _p.set(o[0], o[1], o[2]).applyQuaternion(_q.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w)).add(pose.p); _p.z += dz;
      out.lerp(_p.sub(h.ballPoint(_al, _pm, _d)), this.grip);
    }
    // (a controller down at the floor: the hand stops on the turf, not in it)
    out.y = Math.max(out.y, Math.max(WRIST_Y, 0.015 - _al.y * HAND_LEN) * sc);
  }
  // ... and its arm to it.
  reach(side, pose, xr) {
    const h = this.h, w = this.wrist[side === 'L' ? 0 : 1];
    h.update();
    handAxes(pose.q, side, xr, _al, _pm);
    const sh = h.worldPos(nm('shoulder', side), _b);
    this.elbowFor(side, sh, w, _p);
    this.steadyPole(side, sh, w, _p);
    h.ikArm(side, w, _p);
    this.stretchTo(side, w, _p, 1.5);
    this.setHand(side, h.handTurn(side, _al, _pm, _hq));
  }
  // Which way the elbow points (out: a point off the arm that way), for the hand held as it is (_al along the fingers, _pm
  // out of the palm): round the line from shoulder to wrist, where the wrist bends least, sideways least of all, and the
  // forearm twists least (bent, a forearm folds toward its thumb), and hanging rather than up.
  elbowFor(side, sh, at, out) {
    const h = this.h, sc = h.root.scale.y, a = ARM_L[0] * sc, b = ARM_L[1] * sc;
    const D = _d.subVectors(at, sh), len = Math.max(D.length(), 1e-4), d = clamp(len, Math.abs(a - b) + 0.01, (a + b) * 0.998); D.multiplyScalar(1 / len);
    const x = (a * a - b * b + d * d) / (2 * d), r = Math.sqrt(Math.max(0, a * a - x * x));   // (the elbow's circle: this far along the line, this far off it)
    _th.crossVectors(_al, _pm); if (side === 'L') _th.negate();                                // the thumb
    // (two directions across the line)
    _u.set(0, -1, 0).addScaledVector(D, D.y); if (_u.lengthSq() < 1e-3) _u.set(0, 0, -1).addScaledVector(D, D.z); _u.normalize(); _v.crossVectors(D, _u);
    let best = 1e9, bi = 0;
    for (let i = 0; i < ELBOWS; i++) { const c = _cost[i] = this.elbowCost(ROUND[i][0], ROUND[i][1], d - x, r, b); if (c < best) { best = c; bi = i; } }
    // (between the samples: the least of the parabola through the best and its neighbours)
    const p = _cost[(bi + ELBOWS - 1) % ELBOWS], n = _cost[(bi + 1) % ELBOWS], den = p - 2 * best + n, k = (bi + (den > 1e-9 ? 0.5 * (p - n) / den : 0)) * 2 * Math.PI / ELBOWS;
    out.copy(sh).addScaledVector(D, x).addScaledVector(_u, Math.cos(k) * 0.5).addScaledVector(_v, Math.sin(k) * 0.5);
  }
  elbowCost(c, s, along, r, b) {
    // (o: from the line out to this elbow; f: its forearm; t: the thumb across it, against the way the forearm folds)
    const D = _d, ox = _u.x * c + _v.x * s, oy = _u.y * c + _v.y * s, oz = _u.z * c + _v.z * s;
    const fx = (D.x * along - ox * r) / b, fy = (D.y * along - oy * r) / b, fz = (D.z * along - oz * r) / b;
    const sd = fx * _th.x + fy * _th.y + fz * _th.z, fl = Math.atan2(fx * _pm.x + fy * _pm.y + fz * _pm.z, fx * _al.x + fy * _al.y + fz * _al.z);
    const of = ox * fx + oy * fy + oz * fz, tx = _th.x - sd * fx, ty = _th.y - sd * fy, tz = _th.z - sd * fz;
    const tw = Math.acos(clamp(-((ox - of * fx) * tx + (oy - of * fy) * ty + (oz - of * fz) * tz) / Math.max(1e-6, Math.sqrt((1 - of * of) * (1 - sd * sd))), -1, 1));
    const A = Math.asin(clamp(sd, -1, 1)) / BEND.side, F = fl / BEND.flex, T = tw / BEND.turn;
    return A * A + F * F + T * T + BEND.hang * (1 + oy);
  }
}
const ELBOWS = 20, ROUND = Array.from({ length: ELBOWS }, (_, i) => [Math.cos(i * 2 * Math.PI / ELBOWS), Math.sin(i * 2 * Math.PI / ELBOWS)]), _cost = new Float64Array(ELBOWS);
const ARM_L = [0.3, 0.262], LEG = 0.833, STAND_J = 1.572;   // m: the figure's upper arm and forearm; its leg with the knee 20 deg bent; its head's joint, standing (model units)
const _over = [new Float64Array(2), new Float64Array(2), new Float64Array(2)], _tq = new THREE.Quaternion();
const _u = new THREE.Vector3(), _v = new THREE.Vector3(), _th = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _side = new THREE.Vector3(1, 0, 0);
const _ank = [new THREE.Vector3(), new THREE.Vector3()], _anq = [new THREE.Quaternion(), new THREE.Quaternion()];

// ---------------------------------------------------------------- near cull
// Anything within `radius` of your eyes is moved to a camera layer nobody
// renders, so you never see the inside of a helmet (or of yourself). The
// objects keep their own `visible` flags, so game logic is unaffected.
const HIDDEN_LAYER = 7;
export class NearCull {
  constructor() { this.hidden = new Map(); }
  // humans: Humanoid list; extras(h) -> extra objects that go with a figure (its bat).
  // keepExtras: leave the bats drawn (replays through a batter's eyes).
  update(eye, humans, radius = 0.6, keepExtras = false) {
    if (eye) Humanoid.eye = eye;                  // (where your eyes are: the pose LOD's distances)
    for (let i = 0; i < humans.length; i++) {              // (every frame: no iterator)
      const h = humans[i];
      let near = false;
      if (h.root.visible && eye && !h.ghost) {
        h.bones.neck.getWorldPosition(_a);
        const dx = _a.x - eye.x, dz = _a.z - eye.z, dy = _a.y - eye.y;
        near = dx * dx + dz * dz < radius * radius && dy > -0.9 && dy < 0.5;
      }
      const key = near ? (keepExtras ? 1 : 2) : 0;
      if (key !== (this.hidden.get(h) || 0)) {
        h.root.traverse((o) => o.layers.set(near ? HIDDEN_LAYER : 0));
        for (const x of h.extras || []) x.traverse((o) => o.layers.set(key === 2 ? HIDDEN_LAYER : 0));
        if (near) this.hidden.set(h, key); else this.hidden.delete(h);
      }
    }
  }
  clear(humans) { this.update(null, humans); }
}
