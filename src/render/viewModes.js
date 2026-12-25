// How you see yourself: first person (optionally from behind a helmet grille)
// or from just behind your player. Plus the pieces that need:
//   buildHelmetGrille()   head-locked peak + grille bars, placed at the eyes each frame
//   PlayerBowlerActor     a body for you when you bowl (its hands on your controllers, the ball in its fingers)
//   NearCull              hides any body (or bat) that would be inside your head
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Actor, actionArms } from './actors.js';
import { Humanoid } from './humanoid.js';
import { heelFor, clamp, sstep, mix, hyp, nm, angDiff, flow } from './anim.js';
import { GOING, PUT } from './gait.js';
import { lookSteady } from './gestures.js';
import { deliveryState, measured, delivering, turning, strides } from './ownDelivery.js';
import { HEEL } from './footfall.js';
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
const LEAN = 0.08, SAG = [0.04, 0.12], GIVE = 0.03;     // rad: how far forward a run's trunk leans; m his head may ride lower than yours on the move (you going yourself; run in for you: a run bobs and sits, your headset does not), and as he bowls
const TRUNK = 0.66, SHOULDER = [0.182, -0.184, 0.006];   // m (model units): hips to the head's joint; that joint to a shoulder (across, up, ahead)
const REACH = 0.545, TURN = [0.06, 0.12], TURN_MOST = [1.4, 0.4], TURN_RATE = 9;   // m an arm reaches before its shoulder goes with it (model units); what turning and tipping the shoulders 1 rad costs against it (m); the most (rad); rad/s
const STANCE = [[0.14, 0.04], [-0.14, 0]];   // m: where you stand, left foot and right (to your left, ahead)
const STANDS = 0, GOES = 1, AFRESH = 2;
export const MOUSE = 1, SELF = 2;
const LETS_GO = 0.045;             // s: by the tables of actionArms his arm is at the top of its circle, where the ball goes, so long before their 0
// On a monitor, where nobody's head does it for him: how his goes with the ball and down over his front leg after it (m to his left, up, ahead; s from the ball's going).
const NOD = [[[-0.3, 0], [0, 0.1], [0.2, 0.12], [1.2, 0]], [[-0.3, 0], [-0.17, 0.01], [0, -0.05], [0.18, -0.27], [0.34, -0.24], [0.8, -0.04], [1.2, 0]], [[-0.34, 0], [-0.17, -0.06], [0, 0.08], [0.18, 0.28], [0.4, 0.26], [0.8, 0.12], [1.5, 0]]];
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
    this.run = null; this.D = deliveryState();    // (your run-up, src/game/runup.js: set by the game; your last strides, ownDelivery.js)
    // (on a monitor: which bowler you are, whether the mouse has your arm or, run in for you, he bowls himself (MOUSE, SELF, else null), both set by the game;
    // how far on his action is, s from the ball's going; how much each arm is in it, and the right one his own, not the mouse's: 0..1)
    this.kind = 'fast'; this.has = null; this.act = { u: -0.62, v: -0.62, s: -0.62, t: 1e-9, l: 1e-9, r: 1e-9, own: 1 - 1e-9, nod: 1e-9, at: 0.5, turns: false }; this._arm = ['shoulderR', 'elbowR', 'handR'].map((n) => [this.h.bones[n], new THREE.Quaternion()]);
    this.drift = new THREE.Vector2(); this.lead = new THREE.Vector2(); this.under = new THREE.Vector2();      // (m/s you move of yourself, across and along; how far ahead of his feet's middle his head is: standing, followed slowly; and as it is)
    this.held = false; this.grip = 0;             // the ball is in your hand; how far your fingers are round it (0..1)
    this.stand = [0, 1].map(() => ({ p: new THREE.Vector3(), a: 0.5, p0: new THREE.Vector3(), a0: 0.5, y0: 0.5, s0: 0.5, s: 0.5, k: 1 }));
    this.sag = 1e-9; this.settle = 1e-9; this.gives = 0;     // m his head is lower than yours, and of that what is left of how it was before; whether he bowls
    this.down = AFRESH; this.onMove = 1e-9;       // (his feet: STANDS, on the move, or put down afresh; how much he is on the move, 0..1)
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
    if (!xr && this.act.nod > 1e-6) { const A = this.act, k = A.nod * h.root.scale.y; J.x += k * flow(NOD[0], A.u); J.y += k * flow(NOD[1], A.u); J.z += k * flow(NOD[2], A.u); }
    // how fast you go: what the run-up moves you, and you yourself, smoothed (your head sways and nods)
    const run = this.run && this.run.enabled ? this.run : null, runs = !!run && (run.state === 'running' || run.state === 'committed' || (run.state === 'pulled' && run.speed > 0.1)), rv = runs ? run.speed : 0, V = this.drift, G = this.G, D = this.D;
    if (this.prev && dt > 0 && hyp(J.x - this.prev.x, J.z - this.prev.z) < 0.6 + 12 * dt) {
      const k = Math.min(1, dt * 8);
      V.x += (clamp((J.x - this.prev.x) / dt, -7, 7) - V.x) * k; V.y += (clamp((J.z - this.prev.z) / dt - rv, -7, 7) - V.y) * k;
    } else { this.down = AFRESH; D.on = false; D.w = this.onMove = 1e-9; G.on = 0; V.set(0, 0); this.lead.set(0, 0); this.under.set(0, 0); this.turn.set(0, 0); this.prev = this.prev || new THREE.Vector3(); }      // (you have been put somewhere else)
    this.prev.copy(J);
    const v = Math.min(7, hyp(V.x, V.y + rv)), going = runs || v > 0.35 || (G.on > 0 && v > 0.2); this.speed = going ? v : 0;
    this.pos.set(J.x - this.lead.x, 0, J.z - this.lead.y);
    if (this._fn !== this._n) { this.footing(); this._fn = this._n; }
    if (run) measured(this, D, run, dt);
    const was = D.on, bowls = delivering(this, D, run, dt);
    // (the chest does not turn with every look: looking round, it stays put until the head is well
    // off it (it follows a little behind); moving, it turns your way; bowling it goes the way you run)
    const off = angDiff(this.heading, yaw);
    if (bowls) this.turnToward(0, dt, 6); else this.turnToward(this.speed > 0.6 ? yaw : Math.abs(off) > 0.7 ? yaw - Math.sign(off) * 0.7 : this.heading, dt, this.speed > 0.6 ? 9 : 4);
    if (!bowls && (going || G.on > 0)) this.gait(dt);
    const go = bowls || G.on > 0;
    // (which way he goes is your head's; his stride is laid out under his hips where they are now, or a leg could not reach its place)
    if (!go && this.down === GOES) this.lead.copy(this.under);
    const w = go ? sstep(0, 1, this.onMove) : 0; this.pos.set(J.x - mix(this.lead.x, this.under.x, w), 0, J.z - mix(this.lead.y, this.under.y, w));
    // (his fingers close round the ball and open as it goes, as the other side's bowler's do: people.js BowlerView)
    this.grip = this.held ? Math.min(1, this.grip + dt / 0.3) : Math.max(0, this.grip - dt / 0.1);
    h.setGrip(this.grip);
    this.restArms();
    h.reset();
    // (in his last strides on the pose his run ended in: his feet, his body and his arms have places of their own)
    if (!bowls || !was) this.onFeet(t);
    if (bowls) { if (!was) this._ran = h.snapshot(this._ran); else { this.apply(); h.blendFrom(this._ran, 0); } }
    this.poseKey = 'own';
    this.smooth(dt, 0.25);
    if (right && xr) this.wristAt('R', right, xr, dz, this.wrist[1]);
    if (left) this.wristAt('L', left, xr, dz, this.wrist[0]);
    if (!xr) this.action(run, bowls, dt, right);
    const own = xr ? 0 : right ? sstep(0, 1, this.act.own) : 1;
    // (how far your bowling arm has come up over your head)
    const over = xr ? (right ? sstep(0.12, 0.5, (this.wrist[1].y - J.y) / h.root.scale.y) : 0) : own > 0.5 ? sstep(-0.2, 0.03, this.act.v) : sstep(0.4, 1, _a.set(0, 1, 0).applyQuaternion(_hq.set(right.q.x, right.q.y, right.q.z, right.q.w)).y);
    this.underHead(J, go, bowls, dt, xr ? _p.set(0, 0, -9).applyQuaternion(_q.set(head.q.x, head.q.y, head.q.z, head.q.w)).add(head.p) : look, xr, !!left, xr && !!right, over);
    // his feet: his last strides', his stride's, or standing where he stands
    if (bowls) { strides(this, D, J, run); this.feet(dt, PUT); if (D.done) { G.on = 0; this.sag += D.sink; } }
    else if (go) { this.feet(dt, GOING, true); if (!G.go) for (let i = 0; i < 2; i++) this.foot(i, G.feet[i]); }
    else this.standOn(dt);
    if (go) { this.down = GOES; this._fn = this._n; }
    this._gframe++; this._gdt = Math.max(dt, 1 / 144);        // (the arms' rates: your hands move on through a pause and slow motion)
    if (!xr) actionArms(h, this.kind, this.act.u, this.act.v, sstep(0, 1, this.act.l), sstep(0, 1, this.act.r));
    if (own > 0) for (const [b, q] of this._arm) q.copy(b.quaternion);
    if (right && own < 1) this.reach('R', xr ? right : this.deskArm(right, own), xr);
    if (own <= 0 || own >= 1) this.act.turns = false;
    if (own > 0 && own < 1) { const k = sstep(0.2, 1, own); for (const [b, q] of this._arm) b.quaternion.slerp(q, k); h.setArms(h.arms[0], mix(h.arms[1], 1, k)); }
    if (left) this.reach('L', left, xr);
    h.syncShadow();
  }
  // The mouse's arm (pose: along its +Y) from his own shoulder, straight; and k of the way from there to where his own is, the
  // shorter way round (drawn down and back as he loads up). -> the pose, its wrist in this.wrist[1]
  deskArm(pose, k) {
    const h = this.h, W = this.wrist[1], M = this._mid || (this._mid = { q: new THREE.Quaternion() });
    M.q.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w); W.set(0, (ARM_L[0] + ARM_L[1]) * 0.99 * h.root.scale.y, 0).applyQuaternion(M.q);
    h.update(); h.worldPos('shoulderR', _a);
    if (k > 0) {
      // (rad from straight up, + to the front; which way round is settled as the one takes over from the other)
      h.worldPos('handR', _b).sub(_a); const A = this.act, m = Math.atan2(W.z, W.y), from = A.turns ? A.at : m; A.at = from + angDiff(from, Math.atan2(_b.z, _b.y)); A.turns = true;
      const a = mix(m, A.at, k), r = mix(hyp(W.y, W.z), hyp(_b.y, _b.z), k);
      W.set(mix(W.x, _b.x, k), r * Math.cos(a), r * Math.sin(a)); M.q.premultiply(_q.setFromAxisAngle(_side, a - m));
    }
    W.add(_a);
    return M;
  }
  // (the ball, a mesh, in his fingers on a monitor: his hand is on the mouse's line, not where the mouse has it)
  carry(ball) { if (this.held) { this.h.gripBall(ball.position, 'R'); if (this.act.own > 0) this.h.gripSeam(ball.quaternion, 'R'); } }
  // On a monitor nobody has his left arm, and the mouse the right one only as he bowls (or at his mark, the button down): running
  // in they go as they do in any run; then as the computer's bowlers' do (actors.js actionArms), the right one from the ball's going.
  action(run, bowls, dt, pose) {
    const A = this.act, D = this.D, R = this.run, gone = !!R && R.bowled, self = this.has === SELF, stood = self && !run, on = (bowls && !D.quiet) || gone || stood, to = (v, x, t) => v + clamp(x - v, -dt / t, dt / t);
    // (until the ball goes: by when his front foot lands, and no further than his front arm up; the right arm goes on from the angle the mouse has it at)
    A.s = stood && !gone ? A.s + dt : -CONFIG.bowling.armSwing - LETS_GO;
    const u = gone ? A.u + dt : bowls ? (self ? D.c - D.stop - LETS_GO : Math.min(D.c - D.T[D.m] - 0.14, 0.1 * D.over - 0.12)) : stood ? A.s : -0.62;
    if (gone && A.t === 0) { A.v = -LETS_GO; if (A.own < 0.5 && pose) { _a.set(0, 1, 0).applyQuaternion(_hq.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w)); A.v += clamp(Math.atan2(_a.z, _a.y) / 18, -0.12, 0.08); A.r = 1; } } else A.v = gone ? A.v + dt : A.u;
    A.t = gone ? A.t + dt : 0;
    // (his other arm catches up with it, if it is up)
    if (gone && A.l < 0.3) A.u = A.v;
    A.u = !on && A.l <= 0.01 ? -0.62 : Math.min(Math.max(A.u, on ? (gone ? Math.max(u, A.v) : u) : A.u + dt), A.u + 2.2 * dt);
    A.l = to(A.l, on && A.u < 0.7 ? 1 : 0, 0.18); A.r = to(A.r, on && (gone || self) && A.v < 0.7 ? 1 : 0, 0.18);
    const free = this.has !== MOUSE ? 1 : run && (run.state === 'running' || run.state === 'pulled') ? clamp((run.timeTo(run.spec.commit) - 0.06) / 0.3, 0, 1) : 0;
    A.own = to(A.own, free, gone ? 0.12 : 0.22); A.nod = to(A.nod, gone || (bowls && self) ? (run ? 1 : 0.3) : 0, 0.2);
  }
  // Your head is where the headset is, turned as yours is, and the body hangs from it: the trunk upright (bent over when you
  // are down low), the shoulders square but for what your hands need of them, the hips up or down for the rest with the
  // feet staying where the stride has them. J: your head's joint; go: on the move; bowls: in his last strides; look: a point ahead of your eyes, or the ball if you have none (hands: you are in a headset).
  // over: how far your bowling arm has come up over your head, 0..1.
  underHead(J, go, bowls, dt, look, hands, hasL, hasR, over) {
    const h = this.h, sc = h.root.scale.y, B = h.bones, T = this.turn, D = this.D;
    h.update();
    if (bowls) turning(this, D, J, this.run, dt, over); else D.w = Math.max(0, D.w - dt / 0.3);
    // (down low: a third of the way by bending over, the rest in the knees)
    const on = sstep(0, 1, this.onMove = clamp(this.onMove + (go ? dt : -dt) / 0.2, 0, 1)), low = Math.acos(clamp(1 - Math.max(0, STAND_J * sc - J.y) / (3 * TRUNK * sc), 0.5, 1)), w = sstep(0, 1, D.w);
    const lean = mix(Math.max((LEAN + 0.6 * this.G.lean) * on, low), D.lean + low, w);
    this.shoulders(J, lean, dt, hasL, hasR, w * D.chest, w * D.roll);
    B.hips.quaternion.slerp(_q.setFromEuler(_e.set(lean / 2, mix(0.35 * T.x, D.yaw, w), 0.4 * w * D.roll, 'YXZ')), mix(0.6 * (1 - on), 1, w));
    B.chest.getWorldQuaternion(_hq).slerp(_tq.setFromEuler(_e.set(lean, this.heading + T.x, T.y, 'YXZ')), mix(0.85, 1, w));
    h.setWorldQuat('spine', B.hips.getWorldQuaternion(_q).slerp(_hq, 0.5)); h.setWorldQuat('chest', _hq);
    if (hands) h.lookAt(look, 1); else lookSteady(h, look && look.distanceTo(J) > 2.5 ? look : _far, 0.85, dt, this._gs);      // (on a monitor: the batter, then the ball, turning as fast as a neck does)
    h.update(); h.worldPos('head', _a);
    const up = J.y - _a.y, dx = J.x - _a.x, dz = J.z - _a.z;
    // (his head is on yours, or a little lower: in his stride as much as that rides up and down, in his last strides so that his knees give)
    // (from the one to the other at half a metre a second)
    const sag = bowls ? GIVE * sc : on * clamp(up, 0, SAG[this.run && this.run.enabled ? 1 : 0] * sc), was = this.gives; this.gives = bowls ? 1 : 0;
    if (was !== this.gives) this.settle = this.sag - sag; else this.settle -= clamp(this.settle, -0.5 * dt, 0.5 * dt);
    this.sag = Math.max(up - 0.16, sag + this.settle);
    B.hips.position.y += Math.max(-0.55, up - this.sag) / sc;
    h.root.position.x += dx; h.root.position.z += dz;
    // (his feet's middle goes under the middle of him, not under his head)
    const k = go ? 0 : Math.min(1, 5 * dt), L = this.lead, U = this.under.set(J.x - this.pos.x - dx, J.z - this.pos.z - dz); L.x += k * (U.x - L.x); L.y += k * (U.y - L.y);
    h.update();
  }
  // The shoulders turned (this.turn.x, rad to the left) and tipped (.y, the right one up) as little as brings your hands
  // within an arm's length of them: side on with one hand up at the batter and the ball behind you, the bowling shoulder
  // up as the arm comes over. (A few steps of least squares from where they were, no faster than a trunk turns.)
  // y0, r0: how they would be if your hands left them free.
  shoulders(J, lean, dt, hasL, hasR, y0 = 0, r0 = 0) {
    const T = this.turn, m = TURN_RATE * dt, e = 0.04, L = _over[0], Y = _over[1], R = _over[2], ky = TURN[0] * TURN[0], kr = TURN[1] * TURN[1];
    let y = T.x, r = T.y;
    for (let n = 0; n < 3; n++) {
      this.overreach(J, lean, y, r, hasL, hasR, L); this.overreach(J, lean, y + e, r, hasL, hasR, Y); this.overreach(J, lean, y, r + e, hasL, hasR, R);
      let a = ky, b = 0, c = kr, g = ky * (y - y0), f = kr * (r - r0);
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
    const h = this.h, F = this.stand, sc = h.root.scale.y, heel = heelFor(h);
    h.update();
    for (let i = 0; i < 2; i++) {
      const o = F[i], g = this.G.feet[i], side = i ? 'R' : 'L', at = this.footWorld(_a, STANCE[i][0], STANCE[i][1]), A = h.ankleHeight * sc;
      if (this.down === AFRESH) { o.p.copy(at); o.a = this.heading; o.s = 0; o.k = 1; }
      // (from a stride: the end of a foot that is on the turf stays there as the rest of it comes down; one in the air goes on to its place)
      else if (this.down === GOES) {
        o.a = g.qw; o.s = g.qp; const e = (o.s > 0 ? h.toeLength : -HEEL) * sc, f = Math.cos(o.s) * e - Math.sin(o.s) * A; o.p.set(g.qx + Math.sin(o.a) * (f - e), 0, g.qz + Math.cos(o.a) * (f - e));
        const y = g.qy - Math.cos(o.s) * A - Math.sin(o.s) * e; o.k = 1; if (y > 0.012 * sc) { o.k = 0; o.p0.set(g.qx, 0, g.qz); o.a0 = o.a; o.y0 = g.qy - A; o.s0 = o.s; }
      }
      // where it is: flat, or up on its toe or its heel's end, coming down
      o.s = Math.abs(o.s) < 7 * dt ? 0 : o.s - Math.sign(o.s) * 7 * dt;
      const e = (o.s > 0 ? h.toeLength : -HEEL) * sc, b = e - Math.cos(o.s) * e + Math.sin(o.s) * A;
      let x = o.p.x + Math.sin(o.a) * b, z = o.p.z + Math.cos(o.a) * b, y = Math.cos(o.s) * A + Math.sin(o.s) * e, sole = o.s;
      if (o.k >= 1 && F[1 - i].k >= 1 && (hyp(at.x - o.p.x, at.z - o.p.z) > STEP.off || Math.abs(angDiff(o.a, this.heading)) > STEP.turn)) { o.k = 0; o.p0.set(x, 0, z); o.a0 = o.a; o.y0 = y - A; o.s0 = o.s; }
      if (o.k < 1) {
        o.k = Math.min(1, o.k + dt / STEP.t);
        const w = sstep(0, 1, o.k); sole = o.s0 * (1 - w); o.s = 0; o.p.lerpVectors(o.p0, at, w); o.a = o.a0 + angDiff(o.a0, this.heading) * w; x = o.p.x; z = o.p.z;
        y = Math.max(A + STEP.up * Math.sin(Math.PI * o.k) + o.y0 * (1 - w), Math.cos(sole) * A + Math.sin(sole) * (sole > 0 ? h.toeLength : -HEEL) * sc);
      }
      this.leg(side, x, y + heel * sc, z, o.a, sole + (heel > 0 ? Math.asin(Math.min(0.9, heel / h.toeLength)) : 0));
    }
    this.down = STANDS;
  }
  // Where his stance has his feet, as he pulls up (Actor.onFeet).
  stanceFeet() {
    for (let i = 0; i < 2; i++) { const F = this.G.feet[i], at = this.footWorld(_a, STANCE[i][0], STANCE[i][1]); F.tx = at.x; F.ty = this.h.ankleHeight * this.h.root.scale.y; F.tz = at.z; F.tw = this.heading; }
  }
  // On the move: that leg to where its foot is shown (its q..).
  foot(n, F) { this.leg(n ? 'R' : 'L', F.qx, F.qy, F.qz, F.qw, F.qp); }
  // A leg to its ankle at x, y, z, the foot turned yaw, the toe down by pitch. The knee: standing, over the toes (ahead, and up
  // when he squats); on the move the way the foot points and a little the way his hips do.
  leg(side, x, y, z, yaw, pitch) {
    const h = this.h, e = h.bones.hips.matrixWorld.elements, w = sstep(0, 1, this.onMove), a = yaw + 0.35 * clamp(angDiff(yaw, Math.atan2(e[8], e[10])), -1, 1), hip = h.worldPos(nm('hip', side), _b);
    h.ikLeg(side, _w.set(x, y, z), _p.set(mix(x + Math.sin(yaw), (hip.x + x) / 2 + Math.sin(a), w), mix(y + 1.4, (hip.y + y) / 2, w), mix(z + Math.cos(yaw), (hip.z + z) / 2 + Math.cos(a), w)));
    _hq.setFromAxisAngle(_up, yaw); if (pitch) _hq.multiply(_q.setFromAxisAngle(_side, pitch)); h.setWorldQuat(nm('ankle', side), _hq);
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
const ARM_L = [0.3, 0.262], STAND_J = 1.572;   // m: the figure's upper arm and forearm; its head's joint, standing (model units)
const _over = [new Float64Array(2), new Float64Array(2), new Float64Array(2)], _tq = new THREE.Quaternion();
const _u = new THREE.Vector3(), _v = new THREE.Vector3(), _th = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _side = new THREE.Vector3(1, 0, 0), _far = new THREE.Vector3(0, 0.7, 0);     // (_far: the batter)

// ---------------------------------------------------------------- near cull
// Anything within `radius` of your eyes is moved to a camera layer nobody
// renders, so you never see the inside of a helmet (or of yourself). The
// objects keep their own `visible` flags, so game logic is unaffected.
const HIDDEN_LAYER = 7;
export class NearCull {
  constructor() { this.hidden = new Map(); }
  // humans: Humanoid list; extras(h) -> extra objects that go with a figure (its bat).
  // keepExtras: leave the bats drawn (replays through a batter's eyes). playing: ... nor is the man you are out in the field
  // (h.you, fieldController.asYou), wherever a dive or a step has him; the replay shows him.
  update(eye, humans, radius = 0.6, keepExtras = false, playing = false) {
    if (eye) Humanoid.eye = eye;                  // (where your eyes are: the pose LOD's distances)
    for (let i = 0; i < humans.length; i++) {              // (every frame: no iterator)
      const h = humans[i];
      let near = false;
      if (h.root.visible && eye && !h.ghost) {
        h.bones.neck.getWorldPosition(_a);
        const dx = _a.x - eye.x, dz = _a.z - eye.z, dy = _a.y - eye.y;
        near = (dx * dx + dz * dz < radius * radius && dy > -0.9 && dy < 0.5) || (playing && h.you === true);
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
