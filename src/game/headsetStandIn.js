// A headset and two controllers that are not there: for the match the game plays to itself while it loads (dressRehearsal.js).
//
// In a headset the game goes ways of its own -- your head and hands move your figure, the bat is a controller's, you look out
// of your own eyes, everything stands somewhere else -- and nothing of that had been run when you put it on: the first second
// of a match had frames of 10 ms here that took half a millisecond the second time. So where there is a headset that match is
// played in one: the game's input (xr/input.js) reads these poses instead of the browser's, and after it everything it has of
// your room and your height is as it was, which is nothing.
import * as THREE from 'three';
import { Controller } from '../xr/input.js';
import { YourPlace } from './yourPlace.js';

const EYES = 1.64;                         // m: how tall whoever wears it stands
// What the game knows of you in a headset (game.js, where it is worked out).
const YOURS = ['xrMode', 'roomForward', 'homeRef', 'standEye', 'pendingRecenter', 'rigState', '_driftT', 'place', 'roomUntil', 'roomAsk'];
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _o = new THREE.Quaternion(), _m = new THREE.Matrix4(), _w = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1);

export class HeadsetStandIn {
  constructor(game) {
    this.g = game;
    this.n = 0; this.arm = 0;
    this.head = { position: { x: 0, y: EYES, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } };
    const pose = { transform: this.head };
    this.frame = { getViewerPose: () => pose };         // (what stands for an XRFrame)
    this.mouse = { left: new Controller('left'), right: new Controller('right') };      // (the bat as a monitor's mouse has it: DesktopControls)
  }

  on() {
    const g = this.g, I = g.input, mine = {};
    for (const k of YOURS) mine[k] = g[k];
    this.kept = { mine, renderer: I.renderer, left: I.left, right: I.right, slots: I.slots.map((s) => ({ source: s.source, seen: s.grip.visible, grip: s.grip.matrix.clone(), ray: s.ray.matrix.clone() })) };
    const here = {};
    I.renderer = { xr: { isPresenting: true, getCamera: () => g.camera, getReferenceSpace: () => here } };
    I.left = new Controller('left'); I.right = new Controller('right');
    I.slots.forEach((s, i) => { s.source = { handedness: i ? 'right' : 'left', gamepad: { buttons: Array.from({ length: 6 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] } }; s.grip.visible = true; });
    g.xrMode = 'vr'; g.roomForward = null; g.pendingRecenter = 1; g.place = new YourPlace();
  }

  // Before each frame of the game: where the head and the hands are. ms: its clock.
  pose(ms) {
    const g = this.g, s = g.session, n = ++this.n, H = this.head, [L, R] = g.input.slots;
    H.position.x = 0.02 * Math.sin(n * 0.031); H.position.y = EYES + 0.01 * Math.sin(n * 0.05); H.position.z = 0.01 * Math.sin(n * 0.02);
    _q.setFromEuler(_e.set(-0.1, 0.05 * Math.sin(n * 0.02), 0, 'YXZ')); H.orientation.x = _q.x; H.orientation.y = _q.y; H.orientation.z = _q.z; H.orientation.w = _q.w;
    if (s && s.isBowling) {
      // The ball in the hand by the shoulder, and over the top as you get there; then both hands out for a catch.
      this.arm = s.state === 'live' || (s.run && s.run.canRelease) ? this.arm + 1 : 0;
      const a = -2.4 + 4.6 * Math.min(1, this.arm / 8), caught = this.arm > 16;
      if (caught) this.put(R, 0.12, 0.95, -0.38, -0.6); else this.put(R, 0.24, EYES - 0.2 + 0.64 * Math.cos(a), -0.05 - 0.64 * Math.sin(a), -a);
      this.put(L, -0.16, caught ? 0.95 : 1.1, -0.36, -0.5);
      return;
    }
    // The bat where the mouse has it (its swing is timed on the ball: dressRehearsal.js), so the hands that hold it there.
    this.arm = 0;
    g.input.desktop.update(ms / 1000, this.mouse);
    const b = this.mouse.right.gripPose, o = g.batOffset();
    _w.copy(g.rig.matrixWorld).invert();
    _p.set(b.p.x, b.p.y, b.p.z); _q.set(b.q.x, b.q.y, b.q.z, b.q.w);
    const up = _up.set(0, 0.11, 0).applyQuaternion(_q);          // (the top hand, up the handle from the other)
    _q.multiply(_o.set(o.x, o.y, o.z, o.w).conjugate());
    for (const [slot, at] of [[R, _p], [L, up.add(_p)]]) { _m.compose(at, _q, _one).premultiply(_w); slot.grip.matrix.copy(_m); slot.ray.matrix.copy(_m); }
  }
  // A hand in the room, turned over sideways by `a`.
  put(slot, x, y, z, a) { slot.grip.matrix.compose(_p.set(x, y, z), _q.setFromAxisAngle(_x, a), _one); slot.ray.matrix.copy(slot.grip.matrix); }

  off() {
    const g = this.g, I = g.input, K = this.kept;
    I.renderer = K.renderer; I.left = K.left; I.right = K.right; I.mode = 'desktop';
    I.slots.forEach((s, i) => { const k = K.slots[i]; s.source = k.source; s.grip.visible = k.seen; s.grip.matrix.copy(k.grip); s.ray.matrix.copy(k.ray); });
    for (const k of YOURS) g[k] = K.mine[k];
  }
}
const _e = new THREE.Euler(), _x = new THREE.Vector3(1, 0, 0), _up = new THREE.Vector3();
