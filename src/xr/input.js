// Unified controller input: real WebXR controllers, or desktop emulation
// (mouse swings the bat / bowls, keyboard for actions). Both produce the same
// Controller objects in WORLD space using physics math types, so game code
// has one path.
import * as THREE from 'three';
import { Vec3, Quat, Pose, angularVelocityFromQuats, clamp, smoothstep, curve } from '../physics/math.js';
import { CONFIG } from '../config.js';
import { MIRROR, other, mirrorPose, mirrorSpin, mirrorMatrix } from '../game/hands.js';

class Button {
  constructor() { this.pressed = false; this.value = 0; this.down = false; this.up = false; this.muted = false; }
  // This press has been used up (it skipped a replay): the button reads as up
  // until it has really been let go, so it cannot also start something else.
  swallow() { this.muted = this.pressed; this.pressed = false; this.value = 0; this.down = false; this.up = false; }
  set(pressed, value = pressed ? 1 : 0) {
    if (this.muted) { if (pressed) { pressed = false; value = 0; } else this.muted = false; }
    this.down = pressed && !this.pressed;
    this.up = !pressed && this.pressed;
    this.pressed = pressed;
    this.value = value;
  }
}

const HISTORY = 48;

export class Controller {
  constructor(hand) {
    this.hand = hand;
    this.connected = false;
    this.tracked = true;           // false while the runtime has no pose (e.g. blurred session)
    this.seen = true;              // false until it has had a pose since it was connected
    this.source = null;            // XRInputSource
    this.gripPose = new Pose();    // world
    this.gripRef = new Pose();     // reference space (before rig)
    this.rayPose = new Pose();     // world (target ray)
    this.linVel = new Vec3();      // world, at grip origin
    this.angVel = new Vec3();      // world
    this.hasXRVel = false;
    this.buttons = { trigger: new Button(), squeeze: new Button(), a: new Button(), b: new Button(), stick: new Button() };
    this.stick = { x: 0, y: 0 };
    this.history = [];             // {t, p, v}
    this._prev = new Pose();
    this._prevRef = new Pose();
    this._prevT = -1;
    this.hapticsScale = 1;
  }

  // Haptic pulse; intensity 0..1, duration ms. Never throws.
  pulse(intensity, ms) {
    const i = clamp(intensity * this.hapticsScale, 0, 1);
    if (i <= 0) return;
    try {
      const gp = this.source && this.source.gamepad;
      if (!gp) return;
      const act = gp.hapticActuators && gp.hapticActuators[0];
      if (act && act.pulse) { act.pulse(i, ms); return; }
      if (gp.vibrationActuator && gp.vibrationActuator.playEffect) {
        gp.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: i, weakMagnitude: i });
      }
    } catch { /* haptics are best-effort */ }
  }

  // Record pose; derive velocities by finite difference when XR does not
  // provide them (or when forced to by config).
  // t: the real (frame) clock in seconds, never the slowed game clock. rigQ:
  // the rig's world rotation (headset): the velocity from pose differences is
  // then taken in the rig's own space (gripRef) and turned into the world, as
  // the runtime's XR velocities are - the rig moving you (striding out, the
  // stick turn, the sweep's view drop, the run-up) is not hand speed.
  _record(t, useXRVel, rigQ = null) {
    // (a long gap - a hitch, a pause, tracking back after a loss - or time going backwards: no velocity
    // is read across it and the history starts again, so it can never read as a swing)
    if (this._prevT >= 0 && (t < this._prevT || t - this._prevT > MOTION_GAP)) { this._prevT = -1; this.history.length = 0; }
    if (this._prevT >= 0 && t > this._prevT) {
      const dt = t - this._prevT;
      if (!useXRVel) {
        const cur = rigQ ? this.gripRef : this.gripPose, prev = rigQ ? this._prevRef : this._prev;
        const lv = _tmpV.copy(cur.p).sub(prev.p).scale(1 / dt);
        const av = angularVelocityFromQuats(_tmpW, prev.q, cur.q, dt);
        if (rigQ) { lv.applyQuat(rigQ); av.applyQuat(rigQ); }
        // Light smoothing to tame tracking jitter.
        this.linVel.lerp(lv, 0.75);
        this.angVel.lerp(av, 0.75);
      }
    } else if (!useXRVel) {
      this.linVel.set(0, 0, 0); this.angVel.set(0, 0, 0);
    }
    this._prev.copy(this.gripPose);
    this._prevRef.copy(this.gripRef);
    this._prevT = t;
    const h = this.history.length >= HISTORY ? this.history.shift() : { t: 0, p: new Vec3(), v: new Vec3(), w: new Vec3() };
    h.t = t; h.p.copy(this.gripPose.p); h.v.copy(this.linVel); h.w.copy(this.angVel);
    this.history.push(h);
  }

  resetMotion() { this._prevT = -1; this.history.length = 0; this.linVel.set(0, 0, 0); this.angVel.set(0, 0, 0); }
  releaseButtons() { for (const b of Object.values(this.buttons)) b.set(false); this.stick.x = 0; this.stick.y = 0; }

  // Peak-speed sample in the last windowSec.
  peak(now, windowSec) {
    let best = null;
    for (let i = this.history.length - 1; i >= 0; i--) {
      const h = this.history[i];
      if (now - h.t > windowSec) break;
      if (!best || h.v.lengthSq() > best.v.lengthSq()) best = h;
    }
    return best;
  }
}
const _tmpV = new Vec3(), _tmpW = new Vec3();
export const MOTION_GAP = 0.25;    // s between samples: more than this and the motion history starts again

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const _rq = new THREE.Quaternion(), _v = new THREE.Vector3(), _rqv = new Quat();
// Where a controller is in the world (o: its grip or its ray, a child of the rig); in a left-hander's game its place in the
// mirror (game/hands.js): the left one is the game's right hand, and moved to your right it goes to the game's left.
function worldPose(o, rig, out) {
  if (MIRROR.on) { mirrorMatrix(_m.copy(o.matrix).elements); _m.premultiply(rig.matrixWorld).decompose(_p, _q, _s); } else o.matrixWorld.decompose(_p, _q, _s);
  out.p.set(_p.x, _p.y, _p.z);
  out.q.set(_q.x, _q.y, _q.z, _q.w);
}

export class InputManager {
  constructor(renderer, rig, camera, dom) {
    this.renderer = renderer;
    this.rig = rig;
    this.camera = camera;
    this.left = new Controller('left');
    this.right = new Controller('right');
    this.mode = 'desktop';
    this.slots = [0, 1].map((i) => {
      const ray = renderer.xr.getController(i);
      const grip = renderer.xr.getControllerGrip(i);
      rig.add(ray, grip);
      const slot = { ray, grip, source: null };
      ray.addEventListener('connected', (e) => { slot.source = e.data; });
      ray.addEventListener('disconnected', () => { slot.source = null; });
      return slot;
    });
    this.desktop = new DesktopControls(dom, camera);
    this.headPose = new Pose();
    this.headRef = new Pose();
    // this frame had a pose of your head; one the headset has seen, not guessed (tracking lost: it goes by its gyros); this session has had one
    this.headSeen = this.headSure = this.headKept = false;
  }

  get xr() { return this.mode === 'xr'; }

  // The controller you hold in the hand that is c's in the game (in a left-hander's game the other one).
  slotOf(c) { const hand = other(c.hand); return this.slots.find((s) => s.source && s.source.handedness === hand); }

  // The game has just gone over to the mirror, or back (game/hands.js): what it knows of where you are is told round, and the
  // hands have changed places -- a trigger still held (the one that chose it in the menu) is not one pressed anew by the other.
  changeHands() {
    mirrorPose(this.headRef.p, this.headRef.q);
    if (this.mode !== 'xr') return;
    const L = this.left, R = this.right;
    [L.buttons, R.buttons] = [R.buttons, L.buttons];
    for (const c of [L, R]) {
      c.resetMotion(); c.stick.x = c.stick.y = 0;
      for (const b of Object.values(c.buttons)) b.swallow();
      const slot = this.slotOf(c);
      c.source = slot ? slot.source : null; c.connected = c.seen = c.tracked = !!slot;
      if (slot) { slot.grip.matrix.decompose(_p, _q, _s); c.gripRef.p.set(_p.x, _p.y, _p.z); c.gripRef.q.set(_q.x, _q.y, _q.z, _q.w); if (MIRROR.on) mirrorPose(c.gripRef.p, c.gripRef.q); }
    }
    this.refreshHeadWorld();
  }

  // Recompute the world head and controller poses from the reference-space
  // ones (after the rig moved: crease stick, charging, turning, recentering),
  // so the bat and your figure are posed this frame from where the rig is now,
  // not a frame behind it. Velocities and history are left as recorded.
  // (a monitor's head is its camera, put somewhere else since)
  headAtCamera() {
    this.camera.matrixWorld.decompose(_p, _q, _s);
    this.headPose.p.set(_p.x, _p.y, _p.z); this.headPose.q.set(_q.x, _q.y, _q.z, _q.w);
    this.headRef.copy(this.headPose);
  }
  refreshHeadWorld() {
    if (this.mode !== 'xr') return;
    this.rig.updateMatrixWorld(true);
    _p.set(this.headRef.p.x, this.headRef.p.y, this.headRef.p.z).applyMatrix4(this.rig.matrixWorld);
    this.rig.getWorldQuaternion(_rq);
    _q.set(this.headRef.q.x, this.headRef.q.y, this.headRef.q.z, this.headRef.q.w).premultiply(_rq);
    this.headPose.p.set(_p.x, _p.y, _p.z);
    this.headPose.q.set(_q.x, _q.y, _q.z, _q.w);
    for (const c of [this.left, this.right]) {
      if (!c.connected || !c.seen) continue;
      const slot = this.slotOf(c);
      if (!slot) continue;
      if (!c.tracked) {              // (the headset has lost sight of it: it goes on with you, held where it was last)
        _p.set(c.gripRef.p.x, c.gripRef.p.y, c.gripRef.p.z).applyMatrix4(this.rig.matrixWorld);
        _q.set(c.gripRef.q.x, c.gripRef.q.y, c.gripRef.q.z, c.gripRef.q.w).premultiply(_rq);
        c.gripPose.p.set(_p.x, _p.y, _p.z);
        c.gripPose.q.set(_q.x, _q.y, _q.z, _q.w);
        continue;
      }
      worldPose(slot.grip, this.rig, c.gripPose);
      worldPose(slot.ray, this.rig, c.rayPose);
    }
  }

  update(t, frame) {
    this.mode = this.renderer.xr.isPresenting ? 'xr' : 'desktop';
    this.rig.updateMatrixWorld(true);
    // Head pose (world + ref).
    const cam = this.renderer.xr.isPresenting ? this.renderer.xr.getCamera() : this.camera;
    cam.matrixWorld.decompose(_p, _q, _s);
    this.headPose.p.set(_p.x, _p.y, _p.z);
    this.headPose.q.set(_q.x, _q.y, _q.z, _q.w);
    if (this.mode === 'xr') {
      // Prefer this frame's viewer pose (the XR camera matrix is only updated
      // inside render(), i.e. one frame late).
      let got = false, sure = false;
      try {
        const ref = this.renderer.xr.getReferenceSpace();
        const vp = frame && ref ? frame.getViewerPose(ref) : null;
        if (vp) {
          const P = this.headRef;
          { const { position: a, orientation: b } = vp.transform; P.p.set(a.x, a.y, a.z); P.q.set(b.x, b.y, b.z, b.w); }
          if (MIRROR.on) mirrorPose(P.p, P.q);
          const tp = P.p, to = P.q;
          _p.set(tp.x, tp.y, tp.z).applyMatrix4(this.rig.matrixWorld);
          this.rig.getWorldQuaternion(_rq);
          _q.set(to.x, to.y, to.z, to.w).premultiply(_rq);
          this.headPose.p.set(_p.x, _p.y, _p.z);
          this.headPose.q.set(_q.x, _q.y, _q.z, _q.w);
          got = true; sure = !vp.emulatedPosition;
        }
      } catch { /* fall back below */ }
      this.headSeen = got; this.headSure = sure;
      if (got) this.headKept = true;
      else if (this.headKept) {
        // (none this frame: you are where you were in your room, on the rig as it is now)
        _p.set(this.headRef.p.x, this.headRef.p.y, this.headRef.p.z).applyMatrix4(this.rig.matrixWorld);
        this.rig.getWorldQuaternion(_rq);
        _q.set(this.headRef.q.x, this.headRef.q.y, this.headRef.q.z, this.headRef.q.w).premultiply(_rq);
        this.headPose.p.set(_p.x, _p.y, _p.z);
        this.headPose.q.set(_q.x, _q.y, _q.z, _q.w);
      } else {
        // head in ref space = rig^-1 * world
        _m.copy(this.rig.matrixWorld).invert().multiply(cam.matrixWorld).decompose(_p, _q, _s);
        this.headRef.p.set(_p.x, _p.y, _p.z);
        this.headRef.q.set(_q.x, _q.y, _q.z, _q.w);
      }
      this.updateXR(t);
    } else {
      this.headRef.copy(this.headPose);
      this.desktop.update(t, this);
    }
  }

  updateXR(t) {
    this.rig.getWorldQuaternion(_rq);
    const useXR = CONFIG.bat.velocitySource !== 'pose';
    for (const c of [this.left, this.right]) {
      const slot = this.slotOf(c);
      if (!slot) {
        if (c.connected) c.releaseButtons();
        c.connected = false; c.source = null;
        continue;
      }
      if (!c.connected) { c.resetMotion(); c.seen = false; }
      c.connected = true;
      c.source = slot.source;
      // three hides the grip group when the runtime has no grip pose.
      c.tracked = slot.grip.visible !== false;
      if (!c.tracked) { c.linVel.set(0, 0, 0); c.angVel.set(0, 0, 0); c.hasXRVel = false; c.resetMotion(); c.releaseButtons(); continue; }
      c.seen = true;
      worldPose(slot.grip, this.rig, c.gripPose);
      slot.grip.matrix.decompose(_p, _q, _s);
      c.gripRef.p.set(_p.x, _p.y, _p.z);
      c.gripRef.q.set(_q.x, _q.y, _q.z, _q.w);
      if (MIRROR.on) mirrorPose(c.gripRef.p, c.gripRef.q);
      worldPose(slot.ray, this.rig, c.rayPose);
      const g = slot.grip;
      const xrVel = useXR && g.hasLinearVelocity && g.hasAngularVelocity;
      c.hasXRVel = !!xrVel;
      if (xrVel) {
        _v.copy(g.linearVelocity); if (MIRROR.on) _v.x = -_v.x;
        _v.applyQuaternion(_rq);
        c.linVel.set(_v.x, _v.y, _v.z);
        _v.copy(g.angularVelocity); if (MIRROR.on) mirrorSpin(_v);
        _v.applyQuaternion(_rq);
        c.angVel.set(_v.x, _v.y, _v.z);
      }
      _rqv.set(_rq.x, _rq.y, _rq.z, _rq.w);
      c._record(t, xrVel, _rqv);
      // xr-standard gamepad mapping.
      const gp = slot.source.gamepad;
      if (gp) {
        const b = gp.buttons;
        const val = (i) => (b[i] ? b[i].value : 0);
        const pr = (i) => !!(b[i] && b[i].pressed);
        c.buttons.trigger.set(pr(0) || val(0) > 0.55, val(0));
        c.buttons.squeeze.set(pr(1) || val(1) > 0.55, val(1));
        c.buttons.stick.set(pr(3));
        c.buttons.a.set(pr(4));
        c.buttons.b.set(pr(5));
        const ax = gp.axes || [];
        c.stick.x = ax.length >= 4 ? ax[2] : (ax[0] || 0);
        c.stick.y = ax.length >= 4 ? ax[3] : (ax[1] || 0);
        if (MIRROR.on) c.stick.x = -c.stick.x;
      }
    }
  }

  // World-space ray for the menu pointer: left controller in XR, mouse on desktop.
  pointerRay(outOrigin, outDir) {
    if (this.mode === 'xr') {
      const c = this.left.connected ? this.left : this.right.connected ? this.right : null;
      if (!c) return false;
      outOrigin.set(c.rayPose.p.x, c.rayPose.p.y, c.rayPose.p.z);
      outDir.set(0, 0, -1).applyQuaternion(_q.set(c.rayPose.q.x, c.rayPose.q.y, c.rayPose.q.z, c.rayPose.q.w));
      return true;
    }
    return this.desktop.mouseRay(outOrigin, outDir);
  }

  pointerController() {
    if (this.mode === 'xr') return this.left.connected ? this.left : this.right;
    return this.left; // desktop: left button state mirrors mouse click
  }
}

// ---------------------------------------------------------------------------
// Desktop emulation.
//   Batting: mouse position drives a virtual right controller (bat) — move the
//            mouse UP to lift the bat, flick DOWN to swing; left/right steers
//            the swing plane (off side / leg side).
//   Bowling: hold the left mouse button, sweep the mouse from top to bottom
//            (overarm), release the button to let go. Q/E = wrist roll.
//   Menus:   the mouse ray is the pointer; left click selects.
export class DesktopControls {
  constructor(dom, camera) {
    this.dom = dom;
    this.camera = camera;
    this.nx = 0; this.ny = 0.3;
    this.mouseDown = false;
    this.keys = new Set();
    this.pressedKeys = new Set();
    this.mode = 'bat';             // 'bat' | 'bowl' | 'menu'
    this.walks = false;            // you are on your feet, running to a catch: W A S D as well as the arrows (game.takeToLegs)
    this.batHand = new Vec3(-0.12, 1.02, -1.15);
    this.ballY = SWEPT.ballY;      // how high the ball will be where a sweep meets it (batting.js, at the release)
    this.stride = { near: 1, step: 0, home: 0, wait: 1 };   // how far your batter is on his way to the ball (game/stride.js; batting.js, every frame)
    this.aim = 0;                  // how far across the crease the pointer has the bat (m), and him with it (BattingSession.bodyState())
    this.sweeping = false; this.sw = 0; this.top = 0; this.gap = [0, 0];     // the sweep key, its hold on the bat (0..1), and where it was let go of (batPose)
    this.angV = 0;                 // rad/s the bat is swinging at (swung)
    this.gone = true; this.past = 1;   // no ball can be met any more: hit, or past him (batting.js); 0..1, his arms going out after it (ARC.gone)
    this.away = null;              // getting out of a short ball's way: { k, bat (0..1: him, his bat), down, side } (BattingSession.stepAway; tuck)
    this.loft = 0;                 // 0..1: the mouse button held as the bat comes down: in the air (LOFT)
    this.short = null;             // a short ball on its way: where a pull and a cut will meet it, { pull: { x, y }, cut: { x, y } }, where it is along the pitch (z, m) and how fast it comes (v, m/s) (batting.js; cross)
    // his pull or cut at it: under way, 0..1 for the bat and for the rest of him, 0 a pull .. 1 a cut, rad round to leg, m further on that he meets it (early or late), across and up for the one and the other; which way round the bat goes into it; where that comes to, and which way the bat points there
    this.flat = { on: false, k: 0, hold: 0, cut: 0, turn: 0, off: 0, x: 0, y: 1, cx: 0, cy: 1, way: 1, at: { x: 0, y: 1, z: -1.5 }, toe: { x: 1, y: 0, z: 0 } };
    this.guide = null;             // a lesson's pointer takes yours along while it is near: { x, y: where it is next, k: how firmly, 0..1 } (game/lessonPlay.js)
    this.walk = 0; this.wide = 0;  // m/s the game is taking him across to the off side (batting.js); m further that way he has the bat for it (clear)
    this.bowlShoulder = new Vec3(0.6, 1.55, -19.4);
    this.wheel = 0;
    this._q = new Quat(); this._qa = new Quat(); this._qb = new Quat();
    if (!dom) return;              // (a pointer of nobody's: xr/ghostPointer.js)
    const el = dom;
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      this.nx = ((e.clientX - r.left) / r.width) * 2 - 1;
      this.ny = -(((e.clientY - r.top) / r.height) * 2 - 1);
    });
    el.addEventListener('pointerdown', (e) => { if (e.button === 0) this.mouseDown = true; });
    globalThis.addEventListener('pointerup', (e) => { if (e.button === 0) this.mouseDown = false; });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    globalThis.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressedKeys.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    globalThis.addEventListener('keyup', (e) => this.keys.delete(e.code));
    globalThis.addEventListener('blur', () => { this.keys.clear(); this.mouseDown = false; });
  }

  // Edge-triggered key press (consumed).
  took(code) {
    if (this.pressedKeys.has(code)) { this.pressedKeys.delete(code); return true; }
    return false;
  }
  held(code) { return this.keys.has(code); }
  // Where the pointer is across the picture, for the bat and the bowling arm: + is the game's off side, in a left-hander's game
  // (seen in a mirror: game/hands.js) on the left. (The menus' pointer is a ray through the picture as it is: mouseRay.)
  get across() { return MIRROR.on ? -this.nx : this.nx; }
  endFrame() { if (this.pressedKeys.size) this.pressedKeys.clear(); }   // (clear() makes a new table: only when there is something)

  mouseRay(o, d) {
    _v.set(this.nx, this.ny, 0.5).unproject(this.camera);
    this.camera.getWorldPosition(o);
    d.copy(_v).sub(o).normalize();
    return true;
  }

  update(t, input) {
    const R = input.right, L = input.left;
    R.connected = L.connected = R.tracked = L.tracked = R.seen = L.seen = true;
    R.source = null; L.source = null;
    // Left "controller" = mouse pointer for menus.
    // Keyboard stand-ins for the controller buttons (see README).
    L.buttons.trigger.set((this.mouseDown && this.mode === 'menu') || this.held('KeyG'));   // select / "go back"
    L.buttons.a.set(this.held('Space') || this.held('Enter'));                              // X: next ball / RUN
    L.buttons.b.set(this.held('KeyV'));                                                     // Y: dive
    L.buttons.stick.set(this.held('Escape') || this.held('KeyM'));                          // stick click: menu
    const K = this.walks;
    L.stick.x = ((this.held('ArrowRight') || (K && this.held('KeyD')) ? 1 : 0) - (this.held('ArrowLeft') || (K && this.held('KeyA')) ? 1 : 0)) * (MIRROR.on ? -1 : 1);
    L.stick.y = (this.held('ArrowDown') || (K && this.held('KeyS')) ? 1 : 0) - (this.held('ArrowUp') || (K && this.held('KeyW')) ? 1 : 0);
    R.buttons.a.set(this.held('KeyZ'));
    R.buttons.b.set(this.held('KeyX'));
    R.buttons.trigger.set((this.mouseDown && this.mode === 'bowl') || (this.mode === 'bat' && this.held('ShiftLeft')));  // bowl / come down the pitch
    R.buttons.squeeze.set(this.mode === 'bat' && this.sweepKey(this.held('KeyS')));         // sweep
    L.rayPose.p.set(0, 0, 0);

    if (this.mode === 'bowl') this.bowlPose(R);
    else this.batPose(R, t, R.buttons.squeeze.pressed);
    R.gripRef.copy(R.gripPose);
    R._record(t, false);
    // Desktop wrist roll for spin (Q = off-spin, E = leg-spin).
    const roll = (this.held('KeyQ') ? 1 : 0) - (this.held('KeyE') ? 1 : 0);
    if (roll && this.mode === 'bowl') {
      R.angVel.addScaled(_fwdTravel, roll * 25);
      const h = R.history[R.history.length - 1];
      if (h) h.w.copy(R.angVel);
    }
  }

  // The sweep key, held or not: a sweep on its way down is played to its end, whenever in it the key is let go.
  sweepKey(down) { return this.sweeping = down || (this.sweeping && this.sw > 0 && this.angV > 1); }

  // Bat swing from the mouse. Pose is the BAT pose directly (offset = identity).
  // Light exponential smoothing (~15 ms) removes mouse-event jitter without
  // adding noticeable lag to a flick. sweep: the sweep key is held.
  batPose(R, t, sweep = false) {
    const dt = this._lastT != null ? Math.max(0, t - this._lastT) : 0;
    this._lastT = t;
    const k = dt > 0 ? 1 - Math.exp(-dt / 0.015) : 1, W = this.guide;
    let ax = this.across, ay = this.ny;
    if (W) { const x = W.x - ax, y = W.y - ay, near = W.k * (1 - smoothstep(LED[0], LED[1], Math.sqrt(x * x + y * y))); ax += x * near; ay += y * near; }
    this.sx = this.sx == null ? ax : this.sx + (ax - this.sx) * k;
    this.sy = this.sy == null ? ay : this.sy + (ay - this.sy) * k;
    let alpha = this.swung(clamp(-this.sy, -1, 1) * 2.15, dt);      // up = backlift, down = follow-through
    this.lifting = this.angV < 0.5;                       // (whatever else it does: not a swing at the ball, BattingSession.bodyState())
    // The sweep key's hold on the bat (SWEPT). Let go of, the sweep in it stays where it was as it fades (gap: rad ahead of the
    // pointer, of the sweep and of the bat as a whole); after the ball that takes longer, for it comes up with him as he gets to
    // his feet, and the bat is not back down before he is up.
    const G = this.gap;
    if (sweep) { const e = Math.exp(-dt / 0.06); G[0] *= e; G[1] *= e; this.top = alpha + G[0]; }
    const past = this.top > ARC.from;
    this.sw = clamp(this.sw + (sweep ? SWEPT.rate[0] : -SWEPT.rate[past ? 2 : 1]) * dt, 0, 1);
    if (!sweep) { this.top = Math.max(this.top, alpha); G[0] = this.sw > 0 ? this.top - alpha : 0; G[1] = past ? G[0] * smoothstep(0, 0.6, this.sw) : 0; }
    const swept = alpha + G[0];
    alpha = this.swing = alpha + G[1];
    const beta = clamp(this.sx, -1, 1) * 0.6;             // right = off side
    // Hands move forward slightly through the swing, and on a batter's way outside where the ball is met (ARC).
    const A = curve(alpha < 0 ? ARC.lift : ARC.thru, Math.abs(alpha), _arc);
    // (his arms go out after a ball that is gone; as long as it can still be met the bat is where the pointer has it, to the millimetre)
    this.past = clamp(this.past + (this.gone ? dt / ARC.gone[0] : -dt / ARC.gone[1]), 0, 1);
    if (alpha > 0 && this.past < 1) { const k = Math.max(smoothstep(0, 1, this.past), smoothstep(ARC.from, ARC.from + 0.35, alpha)); for (let i = 1; i < 8; i++) A[i] *= k; }
    const fwd = reach(alpha) - A[3], cb = Math.cos(beta), sb = Math.sin(beta);
    // (on guard they are lower and nearer him: a swing takes them out to where the ball is met, his stride a little on to a full one)
    const rest = (1 - this.stride.near) * (1 - smoothstep(ARC.rest[0], ARC.rest[1], alpha)), out = ARC.full * Math.max(0, this.stride.step);
    const across = this.aim = clamp(this.sx, -1, 1) * 0.3;         // hands move across the crease too
    // (in the air: the blade laid back about a point well down it, his hands so much lower and nearer the stumps; up to a ball that comes higher)
    const lay = this.layBack(alpha, dt), a0 = alpha + A[4], dn = LOFT.about * (Math.cos(a0 + lay) - Math.cos(a0)), bk = LOFT.about * (Math.sin(a0 + lay) - Math.sin(a0)), on = fwd - bk;
    const up = (this.stride.rise || 0) * curve(ARC.rise, alpha, _arc1)[1];
    const p = R.gripPose.p.set(this.batHand.x + across + sb * on + cb * A[1], this.batHand.y + Math.abs(Math.sin(alpha)) * 0.06 + A[2] + dn + up - ARC.guard[0] * rest, this.batHand.z - cb * on + sb * A[1] + ARC.guard[1] * rest - out);
    const q = turned(R.gripPose.q, a0 + lay, A[5], A[7], A[6] - beta);
    if (this.sw > 0) this.sweepPose(p, q, swept, beta, across, dt); else this.side = this.sd = null;
    p.x += this.clear(alpha, dt);
    this.cross(p, q, alpha, sweep, dt);
    if (this.away && this.away.bat > 0) this.tuck(p, q, this.away);
    q.normalize();
  }

  // The mouse button held as the bat comes down: through the ball its blade is laid back, so that it goes in the air (rad; LOFT).
  // Only a full swing, from well up; what it has begun as it is to its end, whatever the button does.
  layBack(alpha, dt) {
    const L = LOFT, down = this.angV > 2 && alpha > L.set && alpha < L.off[1];
    if (!down) this.lofted = this.mouseDown && this.mode === 'bat' && alpha < L.set;
    this.loft = clamp(this.loft + (this.lofted ? dt : -dt) * L.rate, 0, 1);
    return this.loft > 0 && !(this.sw > 0) ? L.tilt * smoothstep(0, 1, this.loft) * smoothstep(L.on[0], L.on[1], alpha) * (1 - smoothstep(L.off[0], L.off[1], alpha)) : 0;
  }

  // At a short ball, the bat well up: a pull, or a cut to one outside his off stump with the pointer over there (CROSS). The pointer
  // swings the bat as ever, and further across it goes squarer; where the ball will be his hands go to by themselves, as in a sweep.
  cross(p, q, alpha, sweep, dt) {
    const C = CROSS, B = this.short, F = this.flat, up = alpha < C.from;
    if (B && up && !sweep && this.stride.near > 0) {
      const to = B.cut.x > C.off[0] && this.sx > mix(C.off[1], C.off[2], smoothstep(C.off[0], C.off[3], B.cut.x)) ? 1 : 0;
      F.cut = F.on ? clamp(F.cut + clamp(to - F.cut, -C.flip * dt, C.flip * dt), 0, 1) : to;
      if (!F.on) { F.on = true; F.off = 0; }
    } else if (F.on && (sweep || (!B && (this.angV < -0.5 || this.stride.near < 1)))) F.on = false;     // (the finish is held as long as the pointer is)
    if (!F.on && !(F.k > 0) && !(F.hold > 0)) return;
    if (F.on && B) { F.x = B.pull.x; F.y = B.pull.y; F.cx = B.cut.x; F.cy = B.cut.y; }
    if (F.on && alpha < 0) {
      F.turn = mix(C.turn[0] * (C.at[0] - this.sx), C.turn[1] * (C.at[1] - this.sx), F.cut);
      // (where it will be as the bat gets there: his hands go on after it a little, or out to it)
      if (B && this.angV > 3 && -alpha < C.sees * this.angV) F.off += clamp(clamp(B.z + B.v * (dt - alpha / this.angV) - mix(C.z[0], C.z[1], F.cut), -C.reach, C.reach) - F.off, -C.go * dt, C.go * dt);
    }
    F.k = clamp(F.k + (F.on ? C.rate[0] : -C.rate[1]) * dt, 0, 1);
    F.hold = F.on ? F.k : sweep ? F.hold - C.rate[1] * dt : Math.min(F.hold, this.stride.near);      // (his feet stay where the stroke took them till he goes back on guard)
    const k = smoothstep(0, 1, F.k), c = smoothstep(0, 1, F.cut), s = Math.sin(F.turn), e = Math.cos(F.turn), face = mix(C.down, C.loft, smoothstep(0, 1, this.loft));
    let x = 0, y = 0, z = 0; F.toe.x = F.toe.y = F.toe.z = 0; F.at.x = mix(F.x, F.cx, c); F.at.y = mix(F.y, F.cy, c); F.at.z = mix(C.z[0], C.z[1], c) + F.off;
    for (let i = 0; i < 2; i++) {
      const w = i ? c : 1 - c, T = MET[i]; if (!(w > 0)) continue;
      const A = curve(i ? C.cutWay : C.pullWay, alpha, _arc), Q = i ? _qr : _qs;
      Q.set(A[4], A[5], A[6], A[7]).normalize().multiply(_qa.setFromAxisAngle(_Y, face)).premultiply(_qa.setFromAxisAngle(_Y, F.turn));
      x += w * ((i ? F.cx : F.x) + e * A[1] + s * A[3]); y += w * (clamp(i ? F.cy : F.y, C.low, C.high[i]) + A[2]); z += w * (C.z[i] + F.off - s * A[1] + e * A[3]);
      F.toe.x += w * (e * T.x + s * T.z); F.toe.y += w * T.y; F.toe.z += w * (e * T.z - s * T.x);
    }
    if (c === 1) _qs.copy(_qr); else if (c > 0) _qs.slerpQuats(_qs, _qr, c);
    if (k === 1 || F.on) F.way = q.dot(_qs) < 0 ? -1 : 1;
    p.x += (x - p.x) * k; p.y += (y - p.y) * k; p.z += (z - p.z) * k;
    q.slerpQuats(q, _qs, k, F.way);
  }

  // Out of a short ball's way his hands drop: under it, low in front of his knee with the bat laid back; inside it, to about where
  // they are on guard, and with him to the side he sways to.
  tuck(p, q, W) {
    const T = W.down > 0 ? TUCK.duck : TUCK.sway, B = this.batHand, k = W.bat;
    p.x += (B.x + T.at[0] + W.side - p.x) * k; p.y += (T.at[1] - p.y) * k; p.z += (B.z + T.at[2] - p.z) * k;
    turned(_qs, T.bat[0], T.bat[1], T.bat[2], T.bat[3]);
    q.slerpQuats(q, _qs, k);
  }

  // Coming back from a stroke he takes the bat round in front of him, clear of his knees, and walking across to the off side he has it
  // ahead of his legs: how much further that way (m) it is for it. By the time a ball gets to him it is where the pointer has it.
  clear(alpha, dt) {
    const back = this.free && this.angV < -1 ? ARC.round * (1 - smoothstep(0.9, 1.5, alpha)) : 0;
    const S = this.stride, to = Math.max(back, ARC.round * S.home, ARC.carry * clamp(this.walk, 0, 1) * (1 - S.near));
    this.wide += (to - this.wide) * (1 - Math.exp(-dt / (to > this.wide ? 0.05 : 0.15)));
    return this.wide = Math.min(this.wide, ARC.round * S.wait);
  }

  // The bat with the sweep key held, from the ordinary one (p, q): the same swing on its side, round in front of the pad at the
  // ball's height (SWEPT); with the pointer well over to the off side as it comes down, the other way round (a reverse sweep).
  sweepPose(p, q, alpha, beta, across, dt) {
    const S = SWEPT, along = reach(alpha), k = smoothstep(0, 1, this.sw), back = smoothstep(ARC.from, ARC.to, -alpha), thru = smoothstep(ARC.from, ARC.to, alpha), first = this.sd == null;
    if (this.side == null || back > 0.9) this.side = this.sx > S.reverse ? -1 : 1;
    // (the other way round: up as for any sweep, and over in front of his face to the other shoulder with the bat held high; not
    // lifted: up over the pad, once he is down; past the ball it is too late to begin)
    if (alpha > ARC.from && this.sd > 0) this.side = 1;
    if (first) this.sd = 1; else if (back > 0.3 || this.sw === 1) this.sd += clamp(this.side - this.sd, -S.flip * dt, S.flip * dt);
    this.low = this.low == null ? this.ballY : this.low + (this.ballY - this.low) * (1 - Math.exp(-dt / 0.08));
    const s = this.sd, r = (1 - s) / 2, over = 1 - s * s, T = alpha < 0 ? S.lift : S.thru, W = curve(T[0], Math.abs(alpha), _arc), V = curve(T[1], Math.abs(alpha), _arc1);
    turned(_qs, alpha + W[4], W[5], S.roll + W[7], S.yaw[0] + W[6] - beta);
    turned(_qr, alpha + V[4], V[5], V[7] - S.roll, V[6] - S.yaw[1] - beta);
    // (from one to the other the way round it was begun, to the end: which way that is only changes while it cannot be seen. Before
    // the ball it is the one that is short at the ball, whatever it is with the bat up: turned() makes both with the same sign)
    if (r === 0) this.wayR = _qs.dot(_qr) < 0 ? -1 : 1; else _qs.slerpQuats(_qs, _qr, r, this.wayR);
    if (first) this.way = 1; else if (k === 1) this.way = alpha > ARC.from ? (q.dot(_qs) < 0 ? -1 : 1) : r === 1 ? this.wayR : 1;
    q.slerpQuats(q, _qs, k, this.way);
    const yaw = S.yaw[0] + (S.yaw[1] - S.yaw[0]) * r, a = S.at[0], b = S.at[1];
    // (however wide to leg he reached for it, his hands finish by the shoulder)
    const x = this.batHand.x + across * (1 - thru * (1 - r)) + mix(a[0] + W[1], b[0] + V[1], r) - s * Math.sin(yaw) * along;
    const y = clamp(this.low, S.low[0], S.low[1]) + mix(a[1] + W[2], b[1] + V[2], r) + S.over[0] * over * (1 - back);
    const z = mix(a[2] + W[3], b[2] + V[3], r) - Math.cos(yaw) * along - S.over[1] * over * back;
    p.x += (x - p.x) * k; p.y += (y - p.y) * k; p.z += (z - p.z) * k;
  }

  // How far the bat has swung (rad), the pointer being at `to`. Until it is past the ball (or the ball gone) it is where the pointer
  // is, exactly. From there it runs on at its own speed and comes to rest where the pointer is, which can stop dead or jump, as no bat
  // does. It comes back at a batter's pace, until it has the pointer again; a pointer that comes down for another swing takes it along.
  swung(to, dt) {
    const F = this.gone ? 0 : ARC.from, was = this.ang, by = to - this.to; this.to = to;
    if (dt <= 0 || was == null) { this.free = to > F; this.angV = 0; return this.ang = to; }
    let a = was, v = this.angV, h = dt;
    if (!this.free) {
      if (to <= F) { this.angV = by / dt; return this.ang = to; }
      this.free = true; v = by / dt; if (to - by < F) { h *= (to - F) / by; a = F; }      // (as far as there with the pointer, and on from there)
    }
    if (by > 0 && to < F) { a = to + (was + by - to) * Math.exp(-ARC.again * by); v = (a - was) / dt; }
    else {
      const y = a - to, j = (v + ARC.ease * y) * h, e = Math.exp(-ARC.ease * h);
      a = to + (y + j) * e; v = (v - ARC.ease * j) * e;
      if (a < was - ARC.back * dt) { a = was - ARC.back * dt; v = -ARC.back; }
    }
    if (to <= F && Math.abs(a - to) < 0.02) { this.free = false; a = to; }
    this.angV = v;
    return this.ang = a;
  }

  // m/s, how fast the pointer swings the middle of the bat (timing.js). Not taken from where the bat is seen: its way up and back is a
  // batter's (ARC), and coming out of that behind his shoulder it is quicker for a moment than the pointer ever was -- timed by
  // that, a ball met at the very middle of the pointer's stroke was an early one. Swept, pulled and cut it goes round level.
  swingVel(out) {
    const w = this.angV * ARM, level = this.sw > 0.5 || this.flat.k > 0.5, a = this.ang || 0;
    out.x = 0; out.y = level ? 0 : Math.sin(a) * w; out.z = level ? -w : -Math.cos(a) * w;
    return out;
  }

  // Overarm bowling arc from the mouse: top of screen = arm back, bottom =
  // arm through. Facing +Z (bowling end).
  bowlPose(R) {
    const phi = -clamp(this.ny, -1, 1) * 2.2 + 0.2;       // radians from vertical
    const yaw = clamp(this.across, -1, 1) * 0.14;
    const L = 0.72;
    const s = this.bowlShoulder;
    const lx = 0, ly = Math.cos(phi) * L, lz = Math.sin(phi) * L;
    R.gripPose.p.set(s.x + lx + Math.sin(yaw) * lz, s.y + ly, s.z + Math.cos(yaw) * lz);
    this._qa.setFromAxisAngle(_X, phi);
    this._qb.setFromAxisAngle(_Y, yaw);
    R.gripPose.q.copy(this._qb).multiply(this._qa).normalize();
  }
}
const _X = new Vec3(1, 0, 0), _Y = new Vec3(0, 1, 0), _Z = new Vec3(0, 0, 1), _fwdTravel = new Vec3(0, 0, 1);
// How the mouse's bat swings. As long as a ball can be met it is, up to `from` rad either side of hanging straight down, the
// pendulum it always was. Otherwise it goes the way a batter's arms can take it (tools/strokes/mouse.mjs works it out), by how many
// rad it is from hanging down: the hands from where the pendulum's would be [m to the off side, up, to the stumps]; the bat swung
// on (rad), its face opened to off about its own length, turned to leg about the vertical, leant over to leg.
//   lift   the backlift: hands behind the back hip, the bat up toward the slips with its face open to off
//   thru   after the ball: his arms go out after it, the bat out and up on the off side, the wrists roll, and it ends over the
//          front shoulder (gone: s his arms take to go out once the ball is hit or past him, and to be ready for the next one)
// to: rad, the top of it; guard: m lower and nearer the stumps while he waits (rest: rad, gone by the time the bat hangs down); full: m
// further out to a full ball; ease: 1/s, how fast the bat past the ball comes to rest (arms cannot follow one that whips on much
// faster: the top wrist folds); back: rad/s, the most it comes back at; again: 1/rad, how soon a new swing has it; round, carry: m
// further to off, round his knees on the way back and as he walks across (clear)
export const ARC = { from: 0.7, to: 2.05, rise: [[-1.3, 0], [-0.4, 1], [0.7, 1], [2, 0.3]], guard: [0.27, 0.2], rest: [-0.6, -0.05], full: 0.2, ease: 11, back: 7, again: 2.5, round: 0.16, carry: 0.12, gone: [0.05, 0.3],
  lift: [[0.7, 0, 0, 0, 0, 0, 0, 0], [1.1, 0.11, -0.03, 0.04, -0.18, 0.22, 0.7, 0.29], [1.55, 0.15, 0.01, 0.14, -0.35, 0.45, 0.76, 0.37], [2.1, 0.16, 0.08, 0.35, -0.41, 0.72, 0.73, 0.23]],
  thru: [[0, 0, 0, 0, 0, 0, 0, 0], [0.35, 0.03, 0.02, -0.02, -0.06, 0, -0.09, 0.06], [0.7, 0.06, 0.04, -0.03, -0.04, -0.1, -0.3, 0.15], [1.05, 0.07, 0.07, -0.05, 0.15, -0.37, -0.67, 0.26], [1.4, 0.05, 0.14, -0.04, 0.59, -0.68, -1.05, 0.3], [1.75, -0.02, 0.23, 0.02, 1.05, -0.87, -1.29, 0.16], [2.15, -0.14, 0.36, 0.16, 1.47, -0.94, -1.47, -0.14]] };
const _arc = new Array(8).fill(0), _arc1 = new Array(8).fill(0), _qa = new Quat(), _qs = new Quat(), _qr = new Quat();
const mix = (a, b, k) => a + (b - a) * k, reach = (alpha) => Math.sin(clamp(alpha, -1.2, 1.2)) * 0.18;       // (m the pendulum's hands go forward)
const LED = [0.3, 0.8];           // (of the picture's half) this near a lesson's pointer yours is taken along, this far off not at all
const ARM = 0.8;                  // m from what the pendulum turns about to the middle of the bat, his hands going with it
// The bat (into q) with its face to the bowler, hanging straight down, turned: about its own length, swung on, leant over to leg, round to leg.
function turned(q, swing, open, roll, turn) {
  q.set(0, 1, 0, 0).multiply(_qa.setFromAxisAngle(_Y, -open)).premultiply(_qa.setFromAxisAngle(_X, swing));
  return q.premultiply(_qa.setFromAxisAngle(_Z, roll)).premultiply(_qa.setFromAxisAngle(_Y, turn));
}
// Hitting in the air with the mouse (layBack): the blade laid back this much (rad), turned about a point so far down the bat (m: the
// ball is met where and when it is along the ground; his hands go back a little, and he stays back for it: render/playerBody.js, DESK),
// coming in and going out over these parts of the swing (rad from hanging down). set: rad, a swing from further up than this is one; rate: 1/s
export const LOFT = { tilt: 0.7, about: 0.36, on: [-1.1, -0.35], off: [0.8, 1.6], set: -1.2, rate: 9 };
// The mouse's pull and cut at a short ball (cross): the computer batter's own (tools/strokes/cross.mjs). from: rad, the bat up further
// than this; off: m outside his guard a ball can be cut from, and how far over the pointer is for that, to one there and to one as wide
// as the last; rate: 1/s, into it and out again; flip: 1/s, from the one to the other; z: m along the pitch where they meet it; reach,
// sees, go: early or late for it his hands go on up to so many m to where it will be, once the bat is that many s from it, at so many
// m/s; low, high: m, not under this height, nor over that (a pull, a cut); at, turn: where the pointer sends it as he does, and rad
// further round per the rest of the way across; down, loft: rad, the wrists rolled over it, and under it with the button held (LOFT).
// pullWay, cutWay: as in ARC, the hands from the ball (m), the bat (a quaternion)
export const CROSS = { from: -1.2, off: [0.12, 0.3, -0.35, 0.7], rate: [7, 2], flip: 8, z: [-1.76, -0.62], reach: 0.3, sees: 0.12, go: 6, low: 0.75, high: [1.55, 1.25], at: [-0.1, 0.65], turn: [0.5, 0.8], down: 0.1, loft: -0.5,
  pullWay: [[-2.15, -0.024, 0.205, 0.934, 0.895, -0.095, 0.373, -0.225], [-1.75, -0.124, 0.195, 0.841, 0.87, -0.287, 0.338, -0.215], [-1.4, -0.212, 0.165, 0.719, 0.796, -0.485, 0.308, -0.193], [-1.05, -0.281, 0.128, 0.615, 0.747, -0.628, 0.194, -0.098], [-0.7, -0.327, 0.098, 0.555, 0.717, -0.696, 0.039, 0.031], [-0.35, -0.362, 0.077, 0.512, 0.671, -0.713, -0.114, 0.166], [0, -0.388, 0.069, 0.483, 0.617, -0.685, -0.254, 0.294], [0.35, -0.406, 0.08, 0.477, 0.541, -0.625, -0.392, 0.403], [0.7, -0.497, 0.134, 0.381, 0.672, -0.398, -0.413, 0.468], [1.05, -0.623, 0.194, 0.282, 0.796, -0.11, -0.371, 0.465], [1.4, -0.806, 0.238, 0.26, 0.787, 0.157, -0.396, 0.446], [1.75, -0.955, 0.309, 0.306, 0.765, 0.369, -0.444, 0.286], [2.15, -0.995, 0.395, 0.4, 0.775, 0.376, -0.507, -0.007]],
  cutWay: [[-2.15, -0.433, 0.297, 0.026, 0.707, -0.201, 0.672, -0.091], [-1.75, -0.361, 0.323, -0.08, 0.675, -0.191, 0.693, -0.169], [-1.4, -0.374, 0.304, -0.133, 0.627, -0.217, 0.692, -0.283], [-1.05, -0.393, 0.27, -0.202, 0.555, -0.257, 0.671, -0.419], [-0.7, -0.392, 0.21, -0.322, 0.467, -0.345, 0.604, -0.545], [-0.35, -0.301, 0.143, -0.499, 0.441, -0.517, 0.497, -0.539], [0, -0.244, 0.123, -0.56, 0.508, -0.632, 0.38, -0.446], [0.35, -0.225, 0.136, -0.578, 0.59, -0.69, 0.244, -0.34], [0.7, -0.23, 0.156, -0.607, 0.697, -0.678, 0.155, -0.176], [1.05, -0.254, 0.184, -0.644, 0.795, -0.598, 0.094, 0.023], [1.4, -0.294, 0.235, -0.7, 0.86, -0.46, 0.029, 0.219], [1.75, -0.428, 0.418, -0.845, 0.938, -0.21, -0.008, 0.277], [2.15, -0.584, 0.523, -0.906, 0.984, 0.051, -0.055, 0.162]],
};
// (which way the blade points as each of them meets the ball)
const MET = [CROSS.pullWay, CROSS.cutWay].map((way) => { const r = way.find((r) => r[0] === 0); return new Vec3(0, -1, 0).applyQuat(new Quat(r[4], r[5], r[6], r[7]).normalize()); });
// The mouse's bat while he gets out of a short ball's way: the hands [m to the off side of the mouse's, m up, m toward the stumps],
// the bat as turned() has it [swing, open, roll, turn].
const TUCK = { duck: { at: [0.1, 0.6, 0.12], bat: [-1.05, 0.3, 0, 0.1] }, sway: { at: [0.02, 0.76, 0.2], bat: [-0.45, 0.2, 0, 0.1] } };
// The mouse's sweep, to leg and (the second of each pair) the other way round, a reverse sweep: the plane of the swing rolled over
// (rad) so that the blade comes round nearly level, meeting the ball out in front of the pad with its face the way it goes (yaw, rad).
// Hands: [m to the off side of guard, m above the ball, z] as they meet it; lift, thru: the way they and the bat go from there, as in ARC.
// over: m, on its way from one side of him to the other the bat goes this much higher, or, held up, this much further in front of
// him; reverse: the pointer this far to the off side; flip: 1/s, the turn to it; rate: 1/s, down into a sweep and up from it as the
// figure goes (batting.js SWEEP_IN, SWEEP_OUT), and up from it once the bat is past the ball
export const SWEPT = { roll: 1.22, yaw: [0.55, 0.95], at: [[-0.43, 0.2, -1.8], [0.06, 0.2, -1.75]], low: [0.2, 0.85], ballY: 0.45, reverse: 0.75, over: [0.5, 0.22], flip: 14, rate: [4.5, 3.5, 1.5],
  lift: [[[0.45, 0, 0, 0, 0, 0, 0, 0], [1, 0.06, 0.05, 0.05, 0.85, 0.13, -0.48, 0.85], [1.55, 0.13, 0.13, 0.17, 1.42, 0.28, -0.93, 1.39], [2.1, 0.23, 0.22, 0.3, 1.89, 0.36, -1.34, 1.7]],
    [[0.45, 0, 0, 0, 0, 0, 0, 0], [1, -0.02, 0.1, -0.06, 1.16, 0.35, 0.53, -0.85], [1.55, -0.11, 0.15, -0.03, 1.82, 0.44, 1.31, -1.45], [2.1, -0.32, 0.22, 0.02, 2.03, -0.04, 2.01, -1.72]]],
  thru: [[[0.7, 0, 0, 0, 0, 0, 0, 0], [1.05, -0.07, 0.03, 0.07, -0.51, -0.15, 0.22, 0.73], [1.4, -0.12, 0.07, 0.15, -0.9, -0.28, 0.49, 1.29], [1.75, -0.14, 0.13, 0.21, -1.36, -0.38, 0.72, 1.67], [2.15, -0.14, 0.22, 0.27, -1.96, -0.51, 0.95, 1.97]],
    [[0.7, 0, 0, 0, 0, 0, 0, 0], [1.05, -0.08, 0.06, 0.17, 0.51, 0.67, 0.96, 0.17], [1.4, -0.13, 0.1, 0.25, 1.06, 1.18, 1.67, 0.44], [1.75, -0.17, 0.16, 0.3, 1.43, 1.46, 2.16, 0.84], [2.15, -0.18, 0.23, 0.36, 1.65, 1.56, 2.58, 1.38]]] };
