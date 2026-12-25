// Two umpires (bowler's end and square leg) with the standard signals:
// four, six, out, not out, wide, no-ball, free hit, bye, leg bye, dead ball and "review"
// (the TV square). Between signals the hands are clasped behind the back.
import * as THREE from 'three';
import { Actor } from './actors.js';
import { plantFeet, keys, sstep, nm, SIDE_SG, hyp } from './anim.js';
import { hash01, envelope, live, lookSteady, restAt, restTurn } from './gestures.js';
import { clipsReady } from './clips.js';
import { poseEvery } from './humanoid.js';
import { PITCH } from '../physics/pitch.js';
import { walkTask, stepWalk } from './crew.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _t = new THREE.Vector3(), _f = new THREE.Vector3(), _l = new THREE.Vector3();
const _fl = new THREE.Vector3(), _fr = new THREE.Vector3(), _ql = new THREE.Quaternion(), _qr = new THREE.Quaternion();
const _crease = new THREE.Vector3(0, 0.1, PITCH.bowlingStumpsZ + 1.22), _bat = new THREE.Vector3(0, 1.0, PITCH.battingStumpsZ);

class UmpireActor extends Actor {
  constructor(scene, seed) {
    super(scene, { team: 'umpire', headgear: 'hat', seed, vary: true });
    this.sig = null;
    // (what the frame code and the ceremonies set later, declared now as it was -- unset -- so both umpires have one shape)
    this.nodAt = undefined; this.still = undefined; this.goal = undefined; this.mark = undefined; this.rest = undefined;
    this.placed = undefined; this._dodge = undefined; this._arm = undefined;
    // (the delivery: s since the bowler set off, how far down into his watch he is, which way his weight went)
    this.dlvT = -1; this.crouch = 0; this.relT = -1; this.leanSide = seed % 2 ? 1 : -1; this.amp = 1; this.dh = 0;
  }
  signal(type, now, dur = 2.6) { this.sig = { type, t0: now, dur }; }
  // (ceremonies: still = standing square, hands behind his back, eyes on what he is shown -- no idling, no dodging; nod(now): a nod)
  nod(now) { this.nodAt = now; }
  // The hands while he stands: clasped behind his back, and now and then
  // (idleHands) clasped in front, in his trouser pockets, or the right hand
  // at his waist counting the balls of the over -- always by way of behind the
  // back, the hands moving there over most of a second, round his sides.
  clasp(left, right, now = 0) {
    const h = this.h, sc = h.root.scale.y;
    h.update();
    this.forward(_f);
    _l.set(_f.z, 0, -_f.x);                        // figure's left
    const T = now + this.idleOff, slot = Math.floor(T / UMP_SLOT), mode = this.still ? 'front' : handsIn(this.seed, slot);
    // (a ceremony -- the toss: standing square, hands clasped in front of him, all the time)
    const w = this.still ? 1 : mode ? envelope(T - slot * UMP_SLOT, UMP_SLOT, 0.8, 0.8) : 0;
    for (let n = 0; n < 2; n++) {
      const side = n ? 'R' : 'L', sg = n ? -1 : 1, on = n ? right : left;
      if (!on) continue;
      restAt(h, side, 'behind', 0, _t);
      h.worldPos(nm('shoulder', side), _b).addScaledVector(_l, sg * 0.5).addScaledVector(_f, -0.2);
      let round = 0, turn = 1;                      // (how far on its way round his side; how much of a resting hand's turn)
      if (w > 0.001 && !(mode === 'count' && side === 'L')) {
        round = swing(w); turn = mode === 'front' || w < 0.5 ? 1 : round;
        if (mode === 'front') restAt(h, side, mode, 0, _a);
        else if (mode === 'pockets') h.worldPos(nm('hip', side), _a).addScaledVector(_f, 0.07 * sc).addScaledVector(_l, sg * 0.03).add(_c.set(0, -0.02 * sc, 0));
        else h.worldPos('hips', _a).addScaledVector(_f, 0.3 * sc).add(_c.set(0, (0.12 + 0.015 * Math.sin(now * 7)) * sc, 0)).addScaledVector(_l, -0.07);   // (count: fingers at the waist)
        _t.lerp(_a, w);
        _b.addScaledVector(_f, 0.3 * w);
      }
      // (the delivery: whatever his hands were doing, they come together in front of him, low, quiet)
      if (this.dh > 0.001) {
        const there = mode === 'front' || (mode === 'count' && side === 'R') ? w : 0, way = swing(this.dh) * (1 - there);
        _t.lerp(restAt(h, side, 'front', -0.03, _a), this.dh);
        _b.addScaledVector(_f, 0.3 * this.dh * (1 - there));
        round = Math.max(round * (1 - this.dh), way); turn = Math.max(turn, this.dh, way);
      }
      _t.addScaledVector(_l, sg * 0.2 * sc * round);
      h.ikArm(side, _t, _b);
      restTurn(h, side, 'behind', turn, round);
    }
  }
  // Out of the way of a ball hit straight at him (look: the ball, each frame):
  // weight 0..1 of a sway away from it, and which way (the figure's left = +1).
  dodge(look, dt) {
    const D = this._dodge || (this._dodge = { p: new THREE.Vector3(), ok: false, e: 0, side: 1 });
    let want = 0;
    if (look && D.ok && dt > 0) {
      const vx = (look.x - D.p.x) / dt, vz = (look.z - D.p.z) / dt, px = look.x - this.pos.x, pz = look.z - this.pos.z;
      const v2 = vx * vx + vz * vz, tc = -(px * vx + pz * vz) / Math.max(1e-6, v2);
      // (a ball hit away from the striker -- not the delivery leaving the bowler's hand beside him)
      const away = look.x * vx + (look.z - PITCH.battingStumpsZ) * vz > 0;
      if (away && v2 > 64 && tc > 0 && tc < 0.7 && look.y < 2.3) {
        const cx = px + vx * tc, cz = pz + vz * tc;                     // closest the ball comes (relative to him)
        if (hyp(cx, cz) < 1.1) { want = 1; this.forward(_f); D.side = (cx * _f.z - cz * _f.x) >= 0 ? -1 : 1; }
      }
    }
    if (look) { D.p.copy(look); D.ok = true; } else D.ok = false;
    D.e = want > D.e ? Math.min(want, D.e + dt * 5) : Math.max(0, D.e - dt * 1.4);       // (quick out of the way, but never in one frame)
    return D;
  }
  // Pose LOD (humanoid.js ANIM_LOD): far from your eyes (the bowler's-end umpire and the
  // square-leg umpire are 20 m and more away when you bowl) and calm -- standing, no
  // signal, no nod, not dodging, not a ceremony -- his pose is made every 2nd / 3rd frame
  // a frame or two ahead and shown between; his place every frame.
  update(dt, now, look) {
    const D = this._dodge, calm = !this.sig && this.speed <= 0.25 && !this.still && !(D && D.e > 0) && !(this.nodAt != null && now - this.nodAt < 1)
      && this.dlvT < 0 && this.relT < 0 && this.crouch < 0.001;      // (not while he settles or crouches: the keyposes' in-betweens would slide his feet)
    const div = poseEvery(this.pos, calm), tk = this.lodNext(div, this.seed % 3, now, dt);
    if (div > 1 && tk === null) { this.apply(); this.lodShow(now); return; }
    if (div > 1) {
      this.lodBefore(now, dt);
      this.posePlain(Math.max(1e-4, tk - (this._poseT ?? now - dt)), tk, look);
      this.lodKey(tk, now);
      return;
    }
    this.posePlain(this._lod.was ? Math.max(1e-4, now - (this._poseT ?? now - dt)) : dt, now, look);
  }
  posePlain(dt, now, look) {
    const h = this.h;
    h.reset();
    // Walking to his place (the other side of the stumps, out of your way) or standing.
    const walking = this.speed > 0.25;
    if (walking) { this.gait(dt); this.locomote(now); } else this.idle(now);
    const s = this.sig;
    this.poseKey = walking ? 'move' : s ? s.type : 'idle';
    this.apply();
    // The delivery: as the bowler runs in, his weight goes onto one foot and back, and he settles; at the
    // release he is down a little, knees soft, leaning in, still; then up again once it has gone by.
    if (!walking && !this.still && (this.crouchNow(dt) > 0.001 || (this.dlvT >= 0 && this.relT < 0))) this.watchStance();
    if (!this.far) {
      this.footWorld(_a, 0.13, 0.02); this.footWorld(_b, -0.13, 0);
      // (With the idle clip the feet are already planted where it stands them.)
      if (!clipsReady() && !walking) plantFeet(h, _a, s && s.type === 'legbye' ? null : _b, this.forward(_c).multiplyScalar(0.6));
      // Hands clasped behind the back (or in front, in his pockets, counting); walking, the arms swing.
      if (!walking) this.clasp(true, true, now);
    }
    // A ball hit straight at him: he sways out of its way, arms in (visual: his mark is where it was).
    const D = this.dodge(this.still ? null : look, dt), e = D.e > 0 ? sstep(0, 1, D.e) : 0;
    if (e > 0.001) {
      this.forward(_f);
      h.addRot('spine', 0.2 * e, 0, D.side * 0.35 * e); h.addRot('chest', 0, -D.side * 0.3 * e, 0);
      h.root.position.x += _f.z * D.side * 0.4 * e; h.root.position.z += -_f.x * D.side * 0.4 * e;
    }
    // A signal goes up from wherever the arms are (clasped) and comes back down
    // to them: the arms are posed for the signal in full and slerped in by k.
    if (s) {
      const u = (now - s.t0) / s.dur;
      if (u >= 1) this.sig = null;
      else this.pose(s, now - s.t0, u);
    }
    // (a ceremony: upright, not the idle's easy slouch)
    if (this.still) { h.addRot('spine', -0.07, 0, 0); h.addRot('chest', -0.04, 0, 0); }
    // (eyes on the ball while it is live -- at a neck's pace; until the bowler lets it go, on the crease at his end, then the batter)
    if (look && !(s && s.type === 'notout')) lookSteady(h, look, 0.7, dt, this._gs, 9);
    // a nod (nodAt: when it began, on his clock)
    const nu = this.nodAt != null ? now - this.nodAt : -1;
    if (nu > 0 && nu < 0.9) { const k = Math.sin(Math.PI * 2 * nu / 0.45) * (1 - sstep(0.5, 0.9, nu)) * sstep(0, 0.08, nu); h.addRot('neck', 0.15 * k, 0, 0); h.addRot('head', 0.1 * k, 0, 0); }
    if (!this.far) this.smooth(dt);
    h.syncShadow();
    this.posed(now);
  }
  // How far down into his watching stance he is (0..1), moved on by dt: settling over the run-up (dlvT),
  // all the way at the release (relT), up again when the ball has gone past or the delivery is over.
  crouchNow(dt) {
    this.dh = Math.max(0, Math.min(1, this.dh + (this.dlvT >= 0 || this.relT >= 0 ? 1 : -1) * dt / 0.7));
    let want = 0;
    if (this.relT >= 0) want = this.relT < 0.9 ? 1 : 0;
    else if (this.dlvT >= 0) want = 0.5 * sstep(0.2, 1.4, this.dlvT);
    const r = want > this.crouch ? (this.relT >= 0 ? 4 : 0.8) : 1.4;
    this.crouch += Math.max(-r * dt, Math.min(r * dt, want - this.crouch));
    return this.crouch;
  }
  // The stance over the idle: hips down and back, a lean in from the hips, the weight across onto one foot
  // early in the run-up and back between the feet; the feet stay where the idle has them (legs solved to them).
  watchStance() {
    const h = this.h, sc = h.root.scale.y || 1, c = sstep(0, 1, this.crouch) * this.amp;
    // (onto one foot as the bowler sets off, back between them as he settles, then a slow sway while he waits)
    const t = this.dlvT, lat = this.relT < 0 && t >= 0 ? (this.leanSide * 0.035 * sstep(0, 0.45, t) * (1 - sstep(0.7, 1.5, t)) + 0.014 * sstep(1.3, 1.9, t) * Math.sin((t - 1.3) * 2.6)) * this.amp : 0;
    if (c < 0.001 && Math.abs(lat) < 0.001) return;
    h.update();
    h.worldPos('ankleL', _fl); h.worldPos('ankleR', _fr);
    h.bones.ankleL.getWorldQuaternion(_ql); h.bones.ankleR.getWorldQuaternion(_qr);
    const P = h.bones.hips.position;
    P.y -= (0.075 * c + 0.6 * Math.abs(lat)) / sc; P.z -= 0.035 * c / sc; P.x += lat / sc;      // (onto one leg the hips sink a little: the other, straight in the idle, still reaches its foot)
    h.addRot('spine', 0.13 * c, 0, -lat * 1.2); h.addRot('chest', 0.06 * c, 0, 0);
    h.addRot('neck', -0.12 * c, 0, 0); h.addRot('head', -0.06 * c, 0, 0);       // (head up: eyes still level on the pitch)
    h.update();
    // (each knee kept in the plane it bends in -- a pole of our own would twist the leg in one frame)
    for (let n = 0; n < 2; n++) {
      const side = n ? 'R' : 'L', a = n ? _fr : _fl;
      h.worldPos(n ? 'hipR' : 'hipL', _t).lerp(h.worldPos(n ? 'ankleR' : 'ankleL', _b), 0.5);
      h.worldPos(n ? 'kneeR' : 'kneeL', _c);
      _t.subVectors(_c, _t);
      if (_t.lengthSq() > 1e-6) _c.addScaledVector(_t.normalize(), 0.5); else _c.addScaledVector(this.forward(_f), 0.5);
      h.ikLeg(side, a, _c);
      h.setWorldQuat(n ? 'ankleR' : 'ankleL', n ? _qr : _ql);
    }
  }
  pose(s, tt, u) {
    const h = this.h, B = h.bones, A = this._arm || (this._arm = ARMS.map(() => new THREE.Quaternion()));
    // (a crisp lift with a hint of overshoot, a slower, softer return)
    const k = sstep(0, 0.1, u) * (1 - sstep(0.82, 1, u)), up = Math.min(1, k * (1 + 0.08 * Math.sin(Math.PI * sstep(0.05, 0.16, u))));
    for (let i = 0; i < 6; i++) A[i].copy(B[ARMS[i]].quaternion);
    let arms = true;
    if (s.type === 'six') {
      h.rot('shoulderL', -3.05, 0, 0.12); h.rot('shoulderR', -3.05, 0, -0.12);
      h.rot('elbowL', -0.05, 0, 0); h.rot('elbowR', -0.05, 0, 0); h.rot('handL', 0, 0, 0); h.rot('handR', 0, 0, 0);
    } else if (s.type === 'four') {
      // the arm waved to and fro across the chest, from his left to well out to his right
      const w = Math.sin(Math.max(0, tt - 0.15) * 6.5);
      h.rot('shoulderR', -1.45, 0, -0.35 + 0.95 * w, 'ZXY'); h.rot('elbowR', -0.15, 0, 0); h.rot('handR', 0, 0, 0);
    } else if (s.type === 'out' || s.type === 'bye') {
      // out: the forearm raised in front, finger up; bye: the open hand straight up over the head
      if (s.type === 'out') { h.rot('shoulderR', -2.55, 0, -0.08); h.rot('elbowR', -0.45, 0, 0); h.rot('handR', 0.2, 0, 0); }
      else { h.rot('shoulderR', -3.08, 0, -0.06); h.rot('elbowR', -0.03, 0, 0); h.rot('handR', 0, 0, 0); }
    } else if (s.type === 'wide') {
      h.rot('shoulderL', 0, 0, 1.52); h.rot('shoulderR', 0, 0, -1.52);
      h.rot('elbowL', 0, 0, 0); h.rot('elbowR', 0, 0, 0); h.rot('handL', 0, 0, 0); h.rot('handR', 0, 0, 0);
    } else if (s.type === 'noball') {           // one arm held straight out
      h.rot('shoulderR', 0, 0, -1.52); h.rot('elbowR', 0, 0, 0); h.rot('handR', 0, 0, 0);
    } else if (s.type === 'freehit') {          // one hand circling above the head
      h.rot('shoulderR', -2.9 + 0.22 * Math.sin(tt * 9), 0, -0.1 + 0.22 * Math.cos(tt * 9));
      h.rot('elbowR', -0.15, 0, 0);
    } else if (s.type === 'review') {
      // drawing the TV screen in the air: from together at the top, out, down and together again
      this.screen(tt);
    } else if (s.type === 'legbye') {           // touching a raised knee
      h.rot('hipR', -1.3 * k, 0, -0.05); h.rot('kneeR', 1.45 * k, 0, 0);
      h.addRot('spine', 0.3 * k, 0, 0);
      h.update();
      this.forward(_f);
      h.worldPos('kneeR', _t).addScaledVector(_f, 0.06).add(_c.set(0, 0.07, 0));
      h.ikArm('R', _t, h.worldPos('shoulderR', _b).addScaledVector(_f, -0.3).add(_c.set(0, -0.2, 0)));
    } else if (s.type === 'deadball') {
      // dead ball: the wrists crossed and uncrossed below the waist
      h.update();
      this.forward(_f);
      _l.set(_f.z, 0, -_f.x);
      const x = 0.09 * Math.cos(tt * 7.5);
      for (const [side, sg] of SIDE_SG) {
        h.worldPos('hips', _t).addScaledVector(_f, 0.3).add(_c.set(0, -0.12 + (side === 'L' ? 0.02 : 0), 0)).addScaledVector(_l, -sg * x);
        h.ikArm(side, _t, h.worldPos(nm('shoulder', side), _b).addScaledVector(_l, sg * 0.6).add(_c.set(0, -0.3, 0)));
      }
    } else if (s.type === 'notout') {
      arms = false;
      h.rot('head', 0, 0.45 * Math.sin(tt * 8) * k, 0);
    }
    if (arms) for (let i = 0; i < 6; i++) { const q = B[ARMS[i]].quaternion; _q.copy(q); q.copy(A[i]).slerp(_q, up); }
  }
  // The TV screen: both hands trace a rectangle (0.56 x 0.34 m) in front of the face.
  screen(tt) {
    const h = this.h;
    h.update();
    this.forward(_f);
    _l.set(_f.z, 0, -_f.x);
    const p = Math.min(1, Math.max(0, tt - 0.25) / 1.3);           // along the outline
    const x = 0.04 + 0.24 * sstep(0, 0.3, p) * (1 - sstep(0.7, 1, p)), y = -0.34 * sstep(0.3, 0.7, p);
    h.worldPos('neck', _t).addScaledVector(_f, 0.42).add(_c.set(0, 0.12 + y, 0));
    for (const [side, sg] of SIDE_SG) {
      _a.copy(_t).addScaledVector(_l, sg * x);
      h.ikArm(side, _a, h.worldPos(nm('shoulder', side), _b).addScaledVector(_l, sg * 0.6).add(_c.set(0, -0.5, 0)));
    }
  }
}

const UMP_WIDE = 1.6;      // m off the middle stump's line, on the side away from the bowler, when the AI bowls
const ARMS = ['shoulderL', 'elbowL', 'handL', 'shoulderR', 'elbowR', 'handR'];
// Standing about (clasp): slots of UMP_SLOT s, each with one of these for his hands (null: behind his back).
export const UMP_SLOT = 6.5;
// (a hand from behind his back to the front of him, w 0..1: how far out at his side it is -- out first, then round)
const swing = (w) => 1 - (1 - 2 * w) ** 4;
const UMP_HANDS = [null, null, 'front', 'pockets', 'count', null, 'front'];
export const handsIn = (seed, slot) => UMP_HANDS[Math.floor(hash01(seed, slot) * UMP_HANDS.length)];
const _q = new THREE.Quaternion();

export class UmpireView {
  constructor(scene) {
    this.main = new UmpireActor(scene, 41);       // bowler's end
    this.leg = new UmpireActor(scene, 57);        // square leg
    this.visible = false;
    this.place(false);
    this.show(false);
    this.look = new THREE.Vector3(0, 1, -1);
    this._bz = 0; this._bok = false;
  }
  // Where the umpires stand. The bowler's-end umpire: behind the stumps, on
  // the far side of them from the bowler's run-up (side: which side the
  // bowler runs in on, +1 = +X, i.e. right-arm over the wicket; -1 = around),
  // clear of the bowler's line and of his view of the batter. When you bowl
  // he is a little deeper and wider, so that you run in past him with room
  // to spare and he is never between you and the batter.
  // While the umpires are not on show they are simply stood there; otherwise
  // they WALK to a new place (the bowler changing sides of the wicket).
  place(playerBowling, side = 1) {
    this.side = side;
    // (facing the AI bowler you see past him to the bowler: wide enough that from your eyes -- wherever you take
    // guard, 35 cm either way -- the bowler never passes in front of or behind him, over or round the wicket)
    const mx = (playerBowling ? -1.2 : -UMP_WIDE) * side, mz = PITCH.bowlingStumpsZ - (playerBowling ? 2.0 : 1.9);
    const set = (u, x, z, face) => {
      if (!u.mark) { u.mark = new THREE.Vector3(); u.off = new THREE.Vector3(); u.goal = { x, z }; }
      u.mark.set(x, 0, z); u.rest = face;
      if (!this.visible || !u.placed) { u.placed = true; u.task = null; u.speed = 0; u.off.set(0, 0, 0); u.place(x, z, face); u.cut(); }
    };
    set(this.main, mx, mz, 0);
    set(this.leg, -17.5, -1.3, Math.PI / 2);
  }
  // Keep out of the player's space: an umpire whose spot you are standing in
  // (or next to) walks to the edge of it, and back to his mark once you go.
  keepClear(head, dt, r = 1.3) {
    for (const u of [this.main, this.leg]) {
      if (!u.mark) continue;
      let gx = 0, gz = 0;
      if (head) {
        const dx = u.mark.x - head.x, dz = u.mark.z - head.z, d = hyp(dx, dz);
        if (d < r) {
          const ux = d > 1e-3 ? dx / d : (u.mark.x <= head.x ? -1 : 1), uz = d > 1e-3 ? dz / d : 0;
          gx = head.x + ux * r - u.mark.x; gz = head.z + uz * r - u.mark.z;
        }
      }
      u.off.set(gx, 0, gz);
    }
  }
  // Both on their marks at once (out of your way), standing still, no signal
  // left over: a skip to the next ball, while the view is dark.
  settleNow() {
    for (const u of [this.main, this.leg]) {
      if (!u.mark) continue;
      u.goal.x = u.mark.x + u.off.x; u.goal.z = u.mark.z + u.off.z;
      u.task = null; u.speed = 0; u.sig = null;
      u.cut();
      u.place(u.goal.x, u.goal.z, u.rest);
    }
  }
  // Both where they should be, standing still?
  settled() {
    if (!this.visible) return true;
    return [this.main, this.leg].every((u) => !u.task && u.speed < 0.1);
  }
  show(v) { this.visible = v; this.main.visible = v; this.leg.visible = v; }
  // Ground positions (x, z) of both umpires (for the fielders to run round).
  spots() { return [this.main.pos, this.leg.pos]; }
  signal(type, now) { if (!this.visible) return; this.main.signal(type, now); if (type !== 'review') this.leg.signal(type, now, 2.2); }
  setLook(v) { if (v) this.look.copy(v); }
  // obstacles: circles {x, z, r} for a walking umpire to go round (set by the field controller).
  update(dt, now) {
    if (!this.visible) return;
    // (the delivery, as the fielders see it -- FieldView: the bowler on his way in until the ball is dealt
    // with; the ball while it is live)
    // (the ball in the bowler's hand is not watched: only once it is let go -- fast toward the batter)
    const dlv = !!live.delivering, b = live.ball;
    const vz = b && this._bok && dt > 0 ? (b.z - this._bz) / dt : 0;
    if (b) { this._bz = b.z; this._bok = true; } else this._bok = false;
    const ball = b && (!dlv || this.main.relT >= 0 || vz > 12) ? b : null;
    for (let n = 0; n < 2; n++) {
      const u = n ? this.leg : this.main;
      if (dlv && dt > 0) {
        u.dlvT = u.dlvT < 0 ? 0 : u.dlvT + dt;
        // (let go: the ball in the air by the bowling crease)
        if (u.relT < 0 && ball && ball.y > 0.5 && ball.z > PITCH.bowlingStumpsZ - 1.5 && ball.z < PITCH.bowlingStumpsZ + 6) u.relT = 0;
        else if (u.relT >= 0) u.relT += dt;
      }
      else if (!dlv) { u.dlvT = -1; u.relT = u.relT >= 0 && u.relT < 0.9 ? u.relT + dt : -1; }
      u.amp = n ? 0.6 : 1;
      // what he watches: the ball while it is live; in the run-up the bowler's end umpire the crease at his end
      // (the front foot), the square-leg umpire the batter; else whatever he was given
      const look = ball || (dlv ? (n || u.dlvT < 0.8 ? _bat : _crease) : this.look);
      if (u.mark) {
        u.goal.x = u.mark.x + u.off.x; u.goal.z = u.mark.z + u.off.z;
        const d = hyp(u.goal.x - u.pos.x, u.goal.z - u.pos.z);
        if (!u.task && dt > 0 && (d > 0.06 || Math.abs(Math.atan2(Math.sin(u.rest - u.heading), Math.cos(u.rest - u.heading))) > 0.08)) u.task = walkTask(u.goal, u.rest, { speed: d > 5 ? 2.6 : 1.3, tol: 0.05 });
        if (u.task && dt > 0) { u.task.to = u.goal; u.task.face = u.rest; if (stepWalk(u, dt, this.obstacles || null)) u.task = null; }
        if (!u.task) u.speed = 0;
      }
      u.update(dt, now, look);
    }
  }
}
