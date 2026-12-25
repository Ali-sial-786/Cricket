// Replays: every frame of play is recorded (ball, every figure's pose, the
// bats, the stumps, your head) and the ball just played can be shown again
// while the game is frozen, cut like a broadcast (src/game/replayDirector.js):
//
//   * which balls: Settings -> Replays: highlights (the default: wickets,
//     boundaries, close calls), every ball, or off; any ball can be watched
//     again on demand between balls (right B; X on a monitor);
//   * the cut, on a monitor: a few fixed angles chosen from what happened
//     (behind the arm, side-on at the crease, a tracking spot picked from the
//     ball's flight), each turning to keep the ball near the middle of the
//     view; real speed for the build-up, slow motion through the key moment, a
//     freeze as a run-out's stumps break; cuts go through the view fading down
//     and back in;
//   * the off-hand trigger (the hand without the bat / the ball, see
//     skipHand; Space on a monitor) skips it, and that press does nothing
//     else; nothing but the skip or its own end stops it (an open menu only
//     pauses it);
//   * order with reviews: ball -> appeal / DRS / third umpire (unchanged) ->
//     verdict -> the ball's replay -> the result banner again -> next ball.
//     The recording stops TAIL s into a review, so the ball is still there
//     when the review is over;
//   * in the headset (stillViews.js) you are stood beside the batter, and for
//     a wicket, a six, a catch, a run-out once more where that happened: one or
//     two places, and while you are at one nothing moves but your own head. The
//     view goes down to dark before it puts you there and comes in on the way
//     you are looking (sit()), at the cut and as it puts you back too; the label
//     hangs in the scene, not on your face.
import * as THREE from 'three';
import { font, rr } from '../ui/theme.js';
import { oneFont } from '../ui/oneFont.js';
import { Humanoid } from '../render/humanoid.js';
import { flipPlane } from '../render/mirror.js';
import { computeRigFacing, gazeToward } from './calibration.js';
import { hypot2, hypot3 } from '../physics/math.js';
import { PITCH } from '../physics/pitch.js';
import { CONFIG } from '../config.js';
import { pathStats, replayAt, tailFor, TAIL } from './replayFraming.js';
import { classify, directing, planAt, replayMode, replayTakes, missBy, prewarm, DIRECTOR } from './replayDirector.js';
import { STILL } from './stillViews.js';
import { decisionPending } from './quickSkip.js';
export { TAIL, tailFor };

const PITCH_CZ = (PITCH.battingStumpsZ + PITCH.bowlingStumpsZ) / 2;   // the middle of the ground (z)
const RATE = 90;                 // recorded frames per second (max): every frame at 72 and 90 Hz
const SECONDS = 24;              // ring buffer length (a ball can be live for 20 s)
const CAP = RATE * SECONDS;
const KEYS = 32;                 // the ball's exact moments (bat, bounce, stumps) kept beside the frames
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _cam = {}, _o = { x: 0, y: 0, z: 0 };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const FADE_IN = 0.22;            // real seconds the view takes to come in from dark after it was moved
const PLAN_STEPS = 2;            // steps of the plan (replayDirector.js directing, ~0.1-0.3 ms each) a frame before the replay starts
const LABEL_SECS = 1.5, LABEL_FADE = 0.5;   // the REPLAY label: up this long (real s), then fades out over this
// The label in the headset: m away, hung in the scene off the middle of the view (rad: to the left, down).
const HUNG = { d: 1.6, left: 0.46, down: 0.4 };
// The on-demand replay's card (the first time between balls in a game).
const AGAIN_HINT = { hand: 'R', button: 'b', label: 'REPLAY', sub: 'press B: see it again', key: 'X' };

export class Replay {
  constructor(game) {
    this.g = game;
    this.buf = null;
    this.times = new Float64Array(CAP);
    this.head = 0; this.count = 0; this.lastT = -1;
    this.keyT = new Float64Array(KEYS).fill(-1); this.keyP = new Float32Array(KEYS * 3); this.keyHead = 0;
    this.marks = {};
    this.active = false;
    this.pending = null;                               // (a replay due: { at })
    this.job0 = null;                                  // (its plan under way: ready())
    this.vignette = buildVignette();
    game.scene.add(this.vignette);
    this.fade = new ViewFade(game.scene);
    this.label = buildLabel();
    game.scene.add(this.label);
    this.slowTag = buildSlowTag();
    game.scene.add(this.slowTag);
    // (the planner compiled once while the game loads, not in the first replay's frame)
    const idle = globalThis.requestIdleCallback || ((f) => setTimeout(f, 1500));
    idle(() => { try { prewarm(); } catch { /* (only a warm-up) */ } });
  }

  // ---------------------------------------------------------------- layout
  layout() {
    const g = this.g;
    this.humans = Humanoid.all.slice();
    this.extras = [];
    for (const h of this.humans) for (const x of h.extras || []) this.extras.push(x);
    this.pieces = [...g.stumps.batting.pieces, ...g.stumps.bowling.pieces].map((p) => p.mesh);
    this.nb = this.humans[0].boneList.length;
    this.hStride = 1 + 3 + 4 + 1 + 3 + this.nb * 4 + 3;     // (seen, root, its size, hips, joints; the bowler's fingers round the ball, how far each arm is lengthened)
    this.stride = 7 + 9 + 8 + this.humans.length * this.hStride + this.extras.length * 8 + this.pieces.length * 7;
    this.buf = new Float32Array(CAP * this.stride);
    this.head = 0; this.count = 0;                     // (frames in the old layout can't be read any more)
  }

  // A new delivery is on its way.
  mark(name, t) {
    if (name === 'release') { this.marks = {}; this.pending = null; }
    if (this.marks[name] == null) this.marks[name] = t;
  }

  // A physics event (game.onPhysicsEvent): the ball's exact place at the bat,
  // a bounce or the stumps, kept beside the frames so that slow motion shows
  // the ball touching the bat / the pitch instead of cutting the corner
  // between two frames 1/72 s apart (~0.4 m at 30 m/s); and the moments the
  // director reads (an edge, over the rope).
  event(e) {
    const m = this.marks;
    if (e.type === 'bat' && m.release != null && m.edge == null) m.edge = !!e.isEdge;
    if (e.type === 'boundary' && m.release != null && m.cross == null) m.cross = e.t;
    // (a six coming down in the crowd: where and when -- the tape's ball is hidden from that moment)
    if (e.type === 'stand' && m.release != null && m.land == null) { m.land = e.t; m.landAt = { x: e.pos.x, y: e.pos.y, z: e.pos.z }; }
    if ((e.type === 'bat' || e.type === 'bounce' || e.type === 'wicket') && e.pos && !this.active) {
      const k = this.keyHead; this.keyHead = (k + 1) % KEYS;
      this.keyT[k] = e.t; this.keyP[k * 3] = e.pos.x; this.keyP[k * 3 + 1] = e.pos.y; this.keyP[k * 3 + 2] = e.pos.z;
    }
  }

  // The ball turned off the batter at t, at p, and went on at v -- found a frame or a few later (batting.js: the bat gets its go
  // first): the frames recorded since have it going on through him. Put right, so that what is shown is the ball hitting him.
  // (off one part of him into another: it left him for good at q, `took` s after p)
  struck(t, p, v, took = 0, q = p) {
    if (this.active || !this.buf) return;
    if (this.marks.release != null && this.marks.pad == null) this.marks.pad = t;
    const B = this.buf;
    for (let i = this.count - 1; i >= 0 && this.count - i < 12 && this.timeAt(i) > t; i--) {
      const o = this.slotAt(i) * this.stride + 7, d = this.timeAt(i) - t - took, k = d < 0 ? 1 + d / took : 1, f = d < 0 ? 0 : d;
      B[o] = p.x + (q.x - p.x) * k + v.x * f; B[o + 1] = p.y + (q.y - p.y) * k + v.y * f; B[o + 2] = p.z + (q.z - p.z) * k + v.z * f;
    }
    const k = this.keyHead; this.keyHead = (k + 1) % KEYS;
    this.keyT[k] = t; this.keyP[k * 3] = p.x; this.keyP[k * 3 + 1] = p.y; this.keyP[k * 3 + 2] = p.z;
  }

  // While the ball is live (game.recordForReplay): the field's moments the
  // director reads (read only: Fielding's own state).
  observe(ses, t) {
    const m = this.marks;
    if (ses.state === 'review' && m.review == null) m.review = t;
    const L = ses.field && ses.field.logic;
    if (!L) return;
    if (L.dropped && m.dropT == null) m.dropT = t;
    if (L.throwArrived && m.throwAt == null) { m.throwAt = L.throwArrived.t ?? t; m.direct = !!L.throwArrived.direct; }
    if (L.overthrow && m.overthrow == null) m.overthrow = t;
    if (m.diveT == null && m.hit != null) {
      const F = L.fielders;
      for (let i = 0; i < F.length; i++) { const a = F[i].action; if (a && a.dive && a.held && a.t0 > m.hit) { m.diveT = a.t0 + a.lead; break; } }
    }
  }

  // The session's result for the ball (its finish()): what the director needs.
  note(res, outcome) {
    const m = this.marks;
    if (m.release == null || !res) return;
    m.part = res.part || (this.g.session && this.g.session.struck) || null;       // (where it hit the batter: struck.js)
    m.res = { kind: res.kind, runs: res.runs, closeCall: res.closeCall, margin: res.margin, padded: !!res.padded, backInTime: !!res.backInTime, shyMissed: !!res.shyMissed, overthrows: res.overthrows || 0 };
    m.out = { wicket: outcome ? outcome.wicket : null, boundary: outcome ? outcome.boundary || 0 : 0 };
  }

  // ---------------------------------------------------------------- record
  record(t) {
    if (this.active) return;
    if (!this.buf) this.layout();
    if (Humanoid.all.length !== this.humans.length) this.layout();
    if (t < this.lastT) { this.count = 0; this.keyT.fill(-1); }    // time went backwards (new game)
    if (this.count && t - this.lastT < 1 / RATE - 1e-4) return;
    this.lastT = t;
    const g = this.g, B = this.buf, S = this.stride;
    const slot = this.head;
    this.head = (this.head + 1) % CAP;
    this.count = Math.min(CAP, this.count + 1);
    this.times[slot] = t;
    let o = slot * S;
    const hp = g.input.headPose;
    B[o++] = hp.p.x; B[o++] = hp.p.y; B[o++] = hp.p.z; B[o++] = hp.q.x; B[o++] = hp.q.y; B[o++] = hp.q.z; B[o++] = hp.q.w;
    const bm = g.ballView.mesh;
    o = put(B, o, bm.position, bm.quaternion); B[o++] = bm.scale.x; B[o++] = g.ballView.visible ? (g.ballView.trailGrowing ? 2 : 1) : 0;   // (2: its trail growing)
    // Your bat: not when a runner in your kit has taken over (he carries his own;
    // yours would stand on its own at the crease where you are).
    o = put(B, o, g.batMesh.position, g.batMesh.quaternion); B[o++] = g.batMesh.visible && g.batReplayVisible !== false ? 1 : 0;
    // (indexed loops: ~500 bones a frame, and no iterator garbage when this is not optimised)
    for (let k = 0; k < this.humans.length; k++) {
      const h = this.humans[k], r = h.root, bl = h.boneList;
      B[o++] = (h.replayVisible ?? r.visible) ? 1 : 0;
      o = put(B, o, r.position, r.quaternion); B[o++] = r.scale.x;
      const hp2 = h.bones.hips.position; B[o++] = hp2.x; B[o++] = hp2.y; B[o++] = hp2.z;
      // (THREE.Quaternion's own fields, not its x/y/z/w getters: ~2000 reads a frame, each a call
      // while this runs below the top tier)
      for (let i = 0; i < bl.length; i++) { const q = bl[i].quaternion; B[o++] = q._x; B[o++] = q._y; B[o++] = q._z; B[o++] = q._w; }
      o = putHands(B, o, h);
    }
    for (let k = 0; k < this.extras.length; k++) { const x = this.extras[k]; o = put(B, o, x.position, x.quaternion); B[o++] = x.visible ? 1 : 0; }
    for (let k = 0; k < this.pieces.length; k++) { const m = this.pieces[k]; o = put(B, o, m.position, m.quaternion); }
  }

  // Replace figure k's pose in the recorded frame of game time t (Game.frame
  // poses the figures and then records the frame, so a frame holds the pose
  // made at its own time). Only a frame recorded at exactly t is written: a
  // pose made for a frame that was not recorded (frames over RATE are
  // skipped) is not moved into a neighbouring one.
  overwrite(k, t, h) {
    const i = this.find(t);
    if (i < 0 || Math.abs(this.timeAt(i) - t) > 1e-6) return;
    const B = this.buf;
    let o = this.slotAt(i) * this.stride + 7 + 9 + 8 + k * this.hStride;
    o += 1;                                                 // (visibility as recorded)
    const r = h.root;
    o = put(B, o, r.position, r.quaternion); B[o++] = r.scale.x;
    const hp = h.bones.hips.position; B[o++] = hp.x; B[o++] = hp.y; B[o++] = hp.z;
    for (const b of h.boneList) { const q = b.quaternion; B[o++] = q.x; B[o++] = q.y; B[o++] = q.z; B[o++] = q.w; }
    putHands(B, o, h);
  }

  // Frame slots in time order.
  slotAt(i) { return (this.head - this.count + i + CAP) % CAP; }
  timeAt(i) { return this.times[this.slotAt(i)]; }
  // Index (into time order) of the last frame at or before t.
  find(t) {
    let lo = 0, hi = this.count - 1;
    if (hi < 0) return -1;
    if (t <= this.timeAt(0)) return 0;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.timeAt(mid) <= t) lo = mid; else hi = mid - 1; }
    return lo;
  }

  // ---------------------------------------------------------------- the story and the cut
  // What happened to the ball just finished (replayDirector.js classify).
  // (Read off the tape once, when the ball is dead: how near the ball came to the stumps, the bat's edge
  // and the batter's head; a lofted shot down by a fielder; a hard hit stopped before the rope.)
  whatHappened() {
    const m = this.marks, r = m.res || {}, o = m.out || {};
    let nearMiss = null, behind = false, batGap = null, headGap = null, safe = false, saved = false;
    if (this.count && m.release != null) {
      if (m.hit == null && !r.padded) nearMiss = missBy(this.passAt(m.release));
      if (m.edge && m.hit != null) for (let t = m.hit; t < m.hit + 1.5; t += 0.05) { if (this.tapeBall(t, _o) && _o.z > 1.5) { behind = true; break; } }
      const arr = this.arrival(m.release);
      if (arr != null && m.hit == null) { batGap = this.batGap(arr); headGap = this.headGap(arr, !!m.playerBatting); }
      if (m.hit != null && m.caught == null && m.dropT == null && !o.boundary && !o.wicket) {
        const f = this.flight(m.hit, m.dead ?? m.hit + 4);
        if (f.safeT != null) { safe = true; m.safeT = f.safeT; }
        if (f.savedT != null) { saved = true; m.savedT = f.savedT; }
      }
    }
    // (the ball that ends an innings or the match: the winning runs, the last wicket, the last ball)
    const ses = this.g && this.g.session, last = !!(ses && ses.innings && ses.innings.complete);
    return classify({ res: r, wicket: o.wicket, boundary: o.boundary, review: m.review != null, edge: !!m.edge, behind, nearMiss, batGap, headGap, safe, saved, last, part: m.part,
      dropped: m.dropT != null, dive: m.diveT != null, direct: !!m.direct, overthrow: m.overthrow != null, brk: m.break != null });
  }

  // How near (m) the ball passed the bat's blade (your bat as recorded) as it got to the batter; null: no bat.
  batGap(arr) {
    const C = CONFIG.bat, sh = -(C.handleLength - C.gripFromHandleTop), toe = sh - C.bladeLength, B = this.buf;
    let best = null;
    for (let t = arr - 0.12; t <= arr + 0.12; t += 1 / 90) {
      const i = this.find(t), a = this.slotAt(i) * this.stride + 16;
      if (B[a + 7] < 0.5 || !this.tapeBall(t, _o)) continue;
      _q.set(B[a + 3], B[a + 4], B[a + 5], B[a + 6]);
      const px = B[a], py = B[a + 1], pz = B[a + 2];
      _v.set(0, 1, 0).applyQuaternion(_q);
      // the ball onto the blade's axis (shoulder to toe), clamped
      const k = clamp((_o.x - px) * _v.x + (_o.y - py) * _v.y + (_o.z - pz) * _v.z, toe, sh);
      const d = hypot3(_o.x - (px + _v.x * k), _o.y - (py + _v.y * k), _o.z - (pz + _v.z * k)) - C.bladeWidth / 2 - CONFIG.ball.radius;
      best = best == null ? d : Math.min(best, d);
    }
    return best == null ? null : Math.max(0, best);
  }

  // How near (m) the ball passed the batter's head: yours (as recorded) when you bat, else the striker's.
  headGap(arr, mine) {
    let best = null;
    for (let t = arr - 0.1; t <= arr + 0.25; t += 1 / 90) {
      if (!this.tapeBall(t, _o)) continue;
      let hx, hy, hz;
      if (mine) { const a = this.slotAt(this.find(t)) * this.stride, B = this.buf; hx = B[a]; hy = B[a + 1]; hz = B[a + 2]; }
      else {
        let bd = 2.5, h = null;
        for (const b of this.bodiesAt(t)) { const d = hypot2(b.c.x, b.c.z + 0.6); if (d < bd) { bd = d; h = b; } }
        if (!h) continue;
        hx = h.a.x; hy = h.a.y - 0.12; hz = h.a.z;
      }
      const d = hypot3(_o.x - hx, _o.y - hy, _o.z - hz) - 0.12 - CONFIG.ball.radius;
      best = best == null ? d : Math.min(best, d);
    }
    return best == null ? null : Math.max(0, best);
  }

  // A fielder had the ball in his hand at tape time t (the play's own mark).
  heldAt(t) { const h = this.marks.held; return h != null && t >= h; }

  // The hit ball's flight (tape s hit..end): a lofted one (DIRECTOR.safeHigh m up) that came down within
  // DIRECTOR.safeNear m of a fielder (safeT: when it landed); one hit hard (DIRECTOR.savedSpeed) stopped
  // within a few metres of the rope (savedT: when it stopped).
  flight(hit, end) {
    const D = DIRECTOR, o = { x: 0, y: 0, z: 0 };
    let top = 0, v0 = 0, safeT = null, savedT = null, up = false, px = null, pz = 0, py = 0;
    for (let t = hit + 1 / 60; t <= Math.min(end, hit + 6); t += 1 / 60) {
      const seen = this.tapeBall(t, o), far = hypot2(o.x, o.z - PITCH_CZ) >= D.savedR - 8;
      // (stopped out there: it slows to a walk, or a fielder has it in his hand)
      if (savedT == null && v0 >= D.savedSpeed && far && (!seen || this.heldAt(t))) savedT = t;
      if (!seen) { px = null; continue; }
      if (px != null) {
        const v = hypot3(o.x - px, o.y - py, o.z - pz) * 60;
        if (t < hit + 0.2) v0 = Math.max(v0, v);
        if (savedT == null && v0 >= D.savedSpeed && far && v < 6) savedT = t;
      }
      top = Math.max(top, o.y);
      if (o.y > 0.3) up = true;
      if (safeT == null && up && top >= D.safeHigh && o.y < 0.08) {
        for (const b of this.bodiesAt(t)) {
          if (Math.abs(b.c.x) < 3 && b.c.z > -23 && b.c.z < 3) continue;          // (the batters, the bowler, the umpire)
          if (hypot2(b.c.x - o.x, b.c.z - o.z) <= D.safeNear) { safeT = t; break; }
        }
        if (safeT == null) up = false;                                          // (down in a gap: not near anyone)
      }
      px = o.x; py = o.y; pz = o.z;
    }
    return { safeT, savedT };
  }

  // The ball as it passed the batter's stumps (x, y), or null.
  passAt(release) {
    let px = 0, py = 0, pz = -99, ok = false;
    for (let i = Math.max(0, this.find(release)); i < this.count; i++) {
      const o = this.slotAt(i) * this.stride + 7, B = this.buf;
      if (this.timeAt(i) < release + 0.05 || B[o + 8] < 0.5) { ok = false; continue; }
      const x = B[o], y = B[o + 1], z = B[o + 2];
      if (ok && pz < PITCH.battingStumpsZ && z >= PITCH.battingStumpsZ) { const k = (PITCH.battingStumpsZ - pz) / Math.max(1e-6, z - pz); return { x: px + (x - px) * k, y: py + (y - py) * k }; }
      px = x; py = y; pz = z; ok = true;
      if (this.timeAt(i) > release + 2.5) break;
    }
    return null;
  }

  // The cut for the ball just finished, or null (replayDirector.js): planned in one go...
  plan(again = false) { const J = this.planJob(again); return J ? this.planOn(J, true) : null; }

  // ...or a few steps a frame (PLAN_STEPS), so that no frame pays for all of it: J, from planJob (null: no
  // replay in it). Returns the plan, null for none, undefined while there is more to do.
  planOn(J, all = false) {
    for (let i = 0; all || i < PLAN_STEPS; i++) {
      const r = J.gen.next();
      if (!r.done) continue;
      if (r.value) r.value.arrive = J.arrive;
      return r.value || null;
    }
    return undefined;
  }

  planJob(again = false) {
    const m = this.marks;
    if (m.release == null || !this.count) return null;
    const first = this.timeAt(0), last = this.timeAt(this.count - 1);
    if (m.release < first || last - m.release < 0.4) return null;
    if (!m.story) { const s = this.whatHappened(); m.story = s.story; m.tier = s.tier; }
    const arrive = this.arrival(m.release);
    const M = { release: m.release, arrive, hit: m.hit, pad: m.pad, wicket: m.wicket, brk: m.break, brkEnd: m.breakEnd, caught: m.caught, held: m.held,
      dropT: m.dropT, diveT: m.diveT, throwAt: m.throwAt, cross: m.cross, land: m.land, dead: m.dead, safeT: m.safeT, savedT: m.savedT, overthrow: m.overthrow };   // (land: where a six came down, if play marked it)
    const tape = { first, last, ball: (t, o) => this.tapeBall(t, o), bodies: (t) => this.bodiesAt(t), figure: (k, t, o) => this.figureAt(k, t, o) };
    return { arrive, again, gen: directing({ story: m.story, tier: m.tier, m: M, tape, xr: !!this.g.input.xr, maxTakes: again ? 0 : m.maxTakes || 0 }) };
  }

  // When the ball first got to the batter's end of the pitch after the release (null: never on the tape).
  arrival(release) {
    for (let i = Math.max(0, this.find(release)); i < this.count; i++) {
      const o = this.slotAt(i) * this.stride + 7, t = this.timeAt(i);
      if (t > release + 0.05 && this.buf[o + 8] > 0.5 && this.buf[o + 2] > -1.6) return t;
    }
    return null;
  }

  // The figures standing at tape time t, as { a: top of the head, b: hips, c: the ground } (for the camera's clearance).
  bodiesAt(t) {
    const out = [], B = this.buf, i = this.find(t);
    if (i < 0) return out;
    let o = this.slotAt(i) * this.stride + 7 + 9 + 8;
    for (let k = 0; k < this.humans.length; k++, o += this.hStride) {
      if (B[o] < 0.5) continue;
      const x = B[o + 1], y = B[o + 2], z = B[o + 3], s = B[o + 8] || 1;
      out.push({ k, a: { x, y: y + 1.85 * s, z }, b: { x, y: y + 0.95 * s, z }, c: { x, y: y + 0.05, z } });
    }
    return out;
  }

  // Figure k's place on the ground at tape time t (between frames), into out {x, y, z}; true if he was drawn.
  figureAt(k, t, out) {
    const i0 = this.find(t), i1 = Math.min(this.count - 1, i0 + 1);
    if (i0 < 0 || k < 0 || k >= this.humans.length) return false;
    const t0 = this.timeAt(i0), t1 = this.timeAt(i1), u = t1 > t0 ? clamp((t - t0) / (t1 - t0), 0, 1) : 0;
    const off = 7 + 9 + 8 + k * this.hStride, a = this.slotAt(i0) * this.stride + off, b = this.slotAt(i1) * this.stride + off, B = this.buf;
    out.x = mix(B[a + 1], B[b + 1], u); out.y = mix(B[a + 2], B[b + 2], u); out.z = mix(B[a + 3], B[b + 3], u);
    return B[a] > 0.5;
  }

  // The ball is dead and its result is up (the session has just gone to
  // 'settle'): what happened decides whether it gets a replay (Settings ->
  // Replays); if it does, it starts once TAIL s of aftermath are on the tape,
  // and a moment after a review's verdict (replayFraming.js replayAt).
  schedule(t) {
    const m = this.marks;
    if (m.release == null || m.played) return false;
    if (m.dead == null) m.dead = t;
    const s = this.whatHappened();
    m.story = s.story; m.tier = s.tier;
    // (how many takes: by what happened and what this over has had already: replayDirector.js replayTakes)
    m.maxTakes = replayTakes(replayMode(this.g.settings), s.story, s.tier, m.review != null, this.overNow());
    if (!m.maxTakes) return false;
    this.pending = { at: replayAt(m, t) };
    return true;
  }

  // This over's tally of replays ({ fours, close }): a fresh one when the over (or the session) changes.
  // The over: the innings' legal balls so far, else this session's balls counted here.
  overNow() {
    const ses = this.g.session, inn = ses && ses.innings;
    if (this.tallySes !== ses) { this.tallySes = ses; this.tallyBalls = 0; this.tally = null; }
    this.tallyBalls++;
    const idx = inn && Number.isFinite(inn.legal) ? Math.floor(Math.max(0, inn.legal - 1) / 6) : Math.floor((this.tallyBalls - 1) / 6);
    if (!this.tally || this.tally.idx !== idx) this.tally = { idx, fours: 0, close: 0 };
    return this.tally;
  }

  // When the pending replay is due (game s; Infinity if none): its tail of
  // aftermath on the tape, by the marks as they are now.
  dueAt() {
    const p = this.pending, m = this.marks;
    if (!p) return Infinity;
    return m.dead != null ? Math.max(p.at, m.dead + tailFor(m) + 0.05) : p.at;
  }

  // The hand that skips: your off hand, the one without the bat / the ball
  // (game.mainHand names the other; with one controller connected, that one).
  skipHand() {
    const I = this.g.input, main = this.g.mainHand === 'left' ? I.left : I.right, off = main === I.left ? I.right : I.left;
    return off.connected ? off : main;
  }
  skipButton() { return this.skipHand().buttons.trigger; }

  // The last ball again, on demand: between balls (the result, or batting
  // while the field walks back), never in an appeal / review, a menu or a skip.
  againReady() {
    const g = this.g, s = g.session, m = this.marks;
    if (this.active || this.pending || g.state !== 'play' || !s || s.done || g.ui.menuOpen || (g.quickSkip && g.quickSkip.busy)) return false;
    if (m.release == null || m.dead == null || !this.count || decisionPending(s)) return false;
    return s.state === 'settle' || (!s.isBowling && s.state === 'idle');
  }

  // ---------------------------------------------------------------- playback
  start(plan, again = false) {
    const g = this.g, xr = !!g.input.xr, m = this.marks;
    if (g.viewOverride) g.endViewOverride();           // (a catching view still up: back where you play from first)
    this.path = plan; this.again = again;
    this.clip = { start: plan.start, end: plan.end, release: m.release, key: plan.arrive ?? plan.key ?? m.release + 0.6, dead: m.dead ?? null, playerBatting: !!m.playerBatting };
    this.u = 0; this.rt = plan.T[0]; this.active = true; this.pending = null; this.trailDt = 0;
    this.nextCut = 0; this.slowNow = false; this.shotNow = plan.S[0]; this.cheered = false;
    m.played = true;                                    // (its automatic replay is done; on demand it can be seen again)
    this.stopReason = null;
    // What to put back afterwards.
    this.saved = {
      vis: this.humans.map((h) => h.root.visible),
      extras: this.extras.map((x) => x.visible),
      bat: { v: g.batMesh.visible, p: g.batMesh.position.clone(), q: g.batMesh.quaternion.clone() },
      ball: { v: g.ballView.visible, p: g.ballView.mesh.position.clone(), q: g.ballView.mesh.quaternion.clone(), s: g.ballView.mesh.scale.x },
      pieces: this.pieces.map((p) => [p.position.clone(), p.quaternion.clone()]),
      fov: g.camera.fov,
    };
    // Your figure: re-played with the shot as it turned out, a few poses a
    // frame while the camera is still behind the bowler; the first 0.8 s keep
    // the poses that were recorded live. All the replay asks of the body
    // (PlayerBodyView): resolveBegin(t0, t1) -> job | null (it saves the live
    // figure), resolveStep(job, count, write) -> true when done (write(t, h)
    // for each pose from t0 on), resolveEnd(job) (puts the live figure back);
    // it reads job.t0 and job.t (the time of the last pose made).
    this.job = null;
    const pb = g.playerBody, clip = this.clip;
    if (clip.playerBatting && pb && pb.resolveBegin) {
      const k = this.humans.indexOf(pb.actor.h);
      const job = k >= 0 ? pb.resolveBegin(Math.min(clip.start + 0.8, clip.key - 0.6), clip.end) : null;
      if (job) this.job = { job, k };
    }
    // Nothing but a small label low in the corner for the first moments (the
    // UI hides its panels while a replay is on). The result banner is kept for
    // after the replay; the stadium screen shows REPLAY meanwhile.
    const ui = g.ui;
    this.banner = !again && ui.promptText && ui.promptUntil - ui.clock > 0.2 ? { text: ui.promptText, color: ui.promptColor } : null;
    ui.clearHints?.();
    ui.prompt('', 0);
    if ('boardSting' in ui) ui.boardSting = null;
    this.tag(plan);
    this.label.visible = true; this.label.material.opacity = 1; this.labelT = 0;
    this.slowTag.visible = false; this.slowTag.material.opacity = 0;
    if (g.ballView.trail) g.ballView.clearTrail?.();
    this.trailT = -Infinity;
    this.look = null; this.camLog = []; this.going = false;
    this.fade.cut(xr ? STILL.fade.in : DIRECTOR.inOut);
    g.sample?.('cam_whoosh', { gain: 0.45 });          // (a soft whoosh in: the game's own sounds are not played again)
    planAt(plan, 0, _cam);
    this.findBall(plan.S[0]);
    this.apply(this.rt);
    if (xr) this.sit();
    this.moveCamera(0);
  }

  // The headset: where you are for as long as this view is up. The spot in your room your head is at goes to the view's place, and
  // the way you are looking to its way round (turned toward the pitch's direction in your room by STILL.gaze at most), so that what it
  // shows is in front of you: then nothing of it moves, whatever your head does. Taken in the dark only: as a replay starts and at
  // its cut -- and when your room has been set again in the middle of it (game.js reseat).
  sit() {
    const g = this.g, c = _cam, H = g.input.headRef, sh = this.path.shots[c.shot], at = this.at || (this.at = { x: 0, y: 0, z: 0, yaw: 0, ex: 0, ey: 0, ez: 0, way: 0 });
    const r = computeRigFacing(H.p, gazeToward(H.q, g.roomForward, STILL.gaze * Math.PI / 180), c.x, c.z, Math.sin(c.yaw), Math.cos(c.yaw));
    // (by the batter, a crease, a fielder you stand on the grass, as tall as you are -- sitting, no lower than STILL.low; else up where it is)
    at.x = r.x; at.z = r.z; at.yaw = r.yaw; at.y = sh && sh.onGrass ? Math.max(0, STILL.low - H.p.y) : c.y - H.p.y;
    at.ex = c.x; at.ey = at.y + H.p.y; at.ez = c.z; at.way = c.yaw;
  }

  stop() {
    if (!this.active) return;
    const g = this.g, s = this.saved;
    this.active = false;
    if (this.job) { g.playerBody.resolveEnd(this.job.job); this.job = null; }
    this.humans.forEach((h, i) => { h.visible = s.vis[i]; });
    this.extras.forEach((x, i) => { x.visible = s.extras[i]; });
    g.batMesh.visible = s.bat.v; g.batMesh.position.copy(s.bat.p); g.batMesh.quaternion.copy(s.bat.q);
    g.ballView.setVisible(s.ball.v); g.ballView.mesh.position.copy(s.ball.p); g.ballView.mesh.quaternion.copy(s.ball.q); g.ballView.mesh.scale.setScalar(s.ball.s);
    this.pieces.forEach((m, i) => { m.position.copy(s.pieces[i][0]); m.quaternion.copy(s.pieces[i][1]); });
    this.vignette.visible = false;
    this.findBall(-1);                                  // (the trail and the ball as play draws them)
    this.label.visible = false;
    this.slowTag.visible = false;
    if (!g.input.xr && s.fov != null && g.camera.fov !== s.fov) { g.camera.fov = s.fov; g.camera.updateProjectionMatrix(); }
    if (g.input.xr) g.setRig(g.rigState); else g.placeDesktopCamera();
    g.snapBat = true;
    this.fade.cut(g.input.xr ? STILL.fade.back : DIRECTOR.inOut);   // back where you play from: in from dark (quickly)
    // The result banner after the replay (it played over the start of it); not after a skip.
    if (this.banner && this.stopReason === 'end') { g.ui.prompt('', 0); g.ui.prompt(this.banner.text, 2.0, this.banner.color); }
    this.banner = null;
    if (g.session && g.session.afterReplay) g.session.afterReplay();
  }

  // The player skips it: this press of the button does nothing else.
  skip() {
    const b = this.skipButton();
    if (b.swallow) b.swallow();
    this.stopReason = 'skip';
    this.stop();
  }

  update(dt) {
    const g = this.g;
    if (!this.active) {
      this.next();
      // (the view going down for a replay that is not to be, or not yet: a menu opened, the game left -- up again)
      if (this.going && !this.active && (!this.job0 || g.ui.menuOpen)) { this.going = false; if (!(g.quickSkip && g.quickSkip.busy)) this.fade.cut(FADE_IN); }
      return;
    }
    this.play(dt);
  }

  // Between replays: the ball just played again when it is due, or when you ask for it.
  next() {
    const g = this.g;
    if (g.quickSkip && g.quickSkip.busy) return;         // (on to the next ball: no replay)
    if (this.againReady()) {
      const b = g.input.right.buttons.b;
      if (b.down && !this.job0) { if (b.swallow) b.swallow(); this.job0 = this.planJob(true); }
      // (a card for it, once a game, on a later ball than the skip card's)
      const cs = g.coachSeen;
      if (g.coach && cs && !cs.has('again') && g.session.state === 'settle') {
        if (this.coachSes !== g.session) { this.coachSes = g.session; this.skipCardBall = undefined; }
        if (!cs.has('skip')) this.skipCardBall = undefined;
        else if (this.skipCardBall === undefined) this.skipCardBall = this.marks.release;
        else if (this.skipCardBall !== this.marks.release) g.coach('again', [AGAIN_HINT], 3.5);
      }
      if (this.job0 && this.job0.again && this.ready()) return;
    } else if (this.job0 && this.job0.again) this.job0 = null;
    const p = this.pending;
    if (this.job0 && !this.job0.again && this.job0.of !== p) this.job0 = null;
    if (!p) return;
    const ses = g.session;
    if (replayMode(g.settings) === 'off' || !ses || g.state !== 'play') { this.pending = null; return; }
    if (g.ui.menuOpen) return;                        // (paused: it starts when the menu closes)
    // Due — or play is about to move on: it plays first. (A batting session
    // waits between balls, 'idle', for its replay; the due time moves on if
    // the stumps are broken a moment after the result: tailFor.)
    const now = ses.state !== 'settle' && ses.state !== 'idle';
    if (now || g.simTime >= this.dueAt()) {
      if (!this.job0 && (this.job0 = this.planJob())) this.job0.of = p;
      if (this.job0) this.ready(now); else this.pending = null;
    } else this.job0 = null;                           // (the due time moved on: planned again then, with what happened since)
  }

  // One frame of the replay that is on.
  play(dt) {
    const g = this.g, F = g.input.xr ? STILL.fade : DIRECTOR;
    const fade = this.fade, P = this.path, busy = !!(g.quickSkip && g.quickSkip.busy);
    if (g.ui.menuOpen) { this.trailDt = 0; if (fade.fadingOut && !busy) fade.cut(FADE_IN); this.moveCamera(0); return; }   // paused with the game
    if (this.skipButton().down || g.input.desktop.took('Space') || g.input.desktop.took('Enter')) { this.skip(); return; }
    this.u += dt;
    if (this.u >= P.len) { this.stopReason = 'end'; this.stop(); return; }
    // A cut: down to dark over its last moments, back in on the new angle; the end goes down to dark too.
    let cut = false;
    if (!busy) {
      const c = P.cuts[this.nextCut];
      if (c != null && this.u >= c * P.du) { fade.cut(F.cutIn); this.nextCut++; cut = true; this.strap(c); }
      // (dark a frame before the cut: the last frame on the old angle is black, not 95%)
      else if (c != null && c * P.du - this.u <= F.cutOut) { if (!fade.fadingOut) fade.fadeOut(Math.max(0.014, c * P.du - this.u - 0.014)); }
      else if (c == null && P.len - this.u <= F.endOut && !fade.fadingOut) fade.fadeOut(Math.max(0.02, P.len - this.u));
    }
    planAt(P, this.u, _cam);
    const was = this.rt;
    this.rt = _cam.t; this.slowNow = _cam.rate < 0.99; this.shotNow = _cam.shot;
    // The trail's clock runs on the tape (its bright head is the last 0.25 s of the ball's flight, slowed
    // with it); a cut that skips part of the flight grows the skipped part first (not a chord across the arc).
    this.trailDt = Math.max(0, Math.min(0.1, this.rt - was));
    if (this.rt - was > 0.05) this.regrowTrail(was, this.rt);
    this.stepJob();
    this.apply(this.rt);
    if (cut && g.input.xr) this.sit();
    this.moveCamera(dt);
    // A six: the ground goes up again as it lands in the stands (the look and the swell; no sound is played twice).
    const m = this.marks;
    if (P.story === 'six' && !this.cheered && m.cross != null && this.rt >= m.cross && P.shots[_cam.shot] && (P.shots[_cam.shot].stand || g.input.xr)) {   // (in the crowd's take, or the arc; the headset's one view)
      this.cheered = true;
      try { g.env && g.env.crowdReact && g.env.crowdReact('six', 1, g.ballView.mesh.position); } catch { /* (the stands are optional) */ }
      try { if (g.cheer) g.cheer(0.9); } catch { /* (the crowd's swell is optional) */ }
    }
  }

  // The plan under way (job0) taken on, a few steps a frame (now: all of it at once): then its label drawn and
  // uploaded, and the frame after that the replay starts -- in the headset once the view has gone down to dark for it.
  // True when it has just started.
  ready(now = false) {
    const J = this.job0;
    if (J.plan === undefined) {
      J.plan = this.planOn(J, now);
      if (J.plan === undefined) return false;
      if (!J.plan) { this.job0 = null; if (!J.again) this.pending = null; return false; }
      this.tag(J.plan);
      const r = this.g.renderer;
      if (r && r.initTexture) r.initTexture(this.label.userData.tex);
      if (!now) return false;
    }
    if (this.g.input.xr && !now && !this.fade.dark) { this.going = true; if (!this.fade.fadingOut) this.fade.fadeOut(STILL.fade.out); return false; }
    this.job0 = null;
    this.start(J.plan, J.again);
    return true;
  }

  // The label as plan p's first take has it.
  tag(p) {
    this.labelSub = this.g.input.xr ? `${this.skipHand().hand} trigger: next ball` : 'Space skips · N: next ball';
    setLabel(this.label, (p.takes && p.takes[0] && p.takes[0].name) || 'REPLAY', this.labelSub);
  }

  // A new take (at the cut into it): its name on the label ("ANOTHER ANGLE", "THE CATCH", "SIDE-ON"...),
  // up again for its moment. (Drawn once a take.)
  strap(i) {
    const T = this.path.takes;
    if (!T) return;
    for (let j = 1; j < T.length; j++) if (T[j].i === i) { setLabel(this.label, T[j].name, this.labelSub); this.label.visible = true; this.label.material.opacity = 1; this.labelT = 0; this.findBall(T[j].shot); return; }
  }

  // A take whose subject is a ball far off (the shot's `findBall`: from high, the arc): the ball drawn at
  // least DIRECTOR.findBall.px and its trail at least .trailPx wide while it plays; back to play's own as
  // the take ends (stop() on every way out, a skip included). Set once a take.
  findBall(k) {
    const sh = this.path && this.path.shots[k], on = !!(sh && sh.findBall), tr = this.g.ballView.trail;
    this.farBall = on;
    if (tr && 'minPx' in tr) tr.minPx = on ? DIRECTOR.findBall.trailPx : 0;
  }

  // Your figure's shot, a few poses a frame (always ahead of what is on screen;
  // a jump ahead in the cut is caught up a few poses a frame, never all at once).
  stepJob() {
    const J = this.job;
    if (!J) return;
    const pb = this.g.playerBody, write = J.write || (J.write = (t, h) => this.overwrite(J.k, t, h));   // (made once a replay)
    let done = pb.resolveStep(J.job, 4, write), extra = 12;
    while (!done && extra-- > 0 && J.job.t >= J.job.t0 - 0.05 && J.job.t < this.rt + 0.15) done = pb.resolveStep(J.job, 1, write);
    if (done) { pb.resolveEnd(J.job); this.job = null; }
  }

  // Pose everything as it was at time t.
  apply(t) {
    const g = this.g, B = this.buf, S = this.stride;
    const i0 = this.find(t), i1 = Math.min(this.count - 1, i0 + 1);
    const t0 = this.timeAt(i0), t1 = this.timeAt(i1);
    const k = t1 > t0 ? clamp((t - t0) / (t1 - t0), 0, 1) : 0;
    let a = this.slotAt(i0) * S, b = this.slotAt(i1) * S;
    a += 7; b += 7;
    const bm = g.ballView.mesh;
    lerpTo(B, a, b, k, bm.position, bm.quaternion); bm.scale.setScalar(B[a + 7]);
    this.ballKey(t, t0, t1, B, a, b, bm.position);
    g.ballView.setVisible(B[a + 8] > 0.5);
    g.ballView.placeShadow?.(bm.position);
    // the hit ball's trail grows again with the replayed ball (from nothing if the replay went back)
    if (t < (this.trailT ?? -Infinity)) g.ballView.clearTrail?.();
    this.trailT = t;
    if (B[a + 8] > 1.5 && g.settings && g.settings.trail) g.ballView.trail?.add?.(bm.position);
    a += 9; b += 9;
    lerpTo(B, a, b, k, g.batMesh.position, g.batMesh.quaternion); g.batMesh.visible = B[a + 7] > 0.5;
    a += 8; b += 8;
    for (let n = 0; n < this.humans.length; n++) {
      const h = this.humans[n], vis = B[a] > 0.5;
      h.visible = vis;
      if (vis) {
        const r = h.root;
        lerpTo(B, a + 1, b + 1, k, r.position, r.quaternion);
        r.scale.setScalar(B[a + 8]);
        h.bones.hips.position.set(mix(B[a + 9], B[b + 9], k), mix(B[a + 10], B[b + 10], k), mix(B[a + 11], B[b + 11], k));
        let o = a + 12, p = b + 12;
        const bl = h.boneList;
        for (let j = 0; j < bl.length; j++) {
          _q.set(B[o], B[o + 1], B[o + 2], B[o + 3]); _q2.set(B[p], B[p + 1], B[p + 2], B[p + 3]);
          bl[j].quaternion.slerpQuaternions(_q, _q2, k);
          o += 4; p += 4;
        }
        h.setGrip(mix(B[o], B[p], k)); h.setArms(mix(B[o + 1], B[p + 1], k), mix(B[o + 2], B[p + 2], k));
        r.updateMatrixWorld(true);
        h.syncShadow();
      }
      a += this.hStride; b += this.hStride;
    }
    for (let j = 0; j < this.extras.length; j++) { const x = this.extras[j]; lerpTo(B, a, b, k, x.position, x.quaternion); x.visible = B[a + 7] > 0.5; a += 8; b += 8; }
    for (let j = 0; j < this.pieces.length; j++) { lerpTo(B, a, b, k, this.pieces[j].position, this.pieces[j].quaternion); a += 7; b += 7; }
  }

  // The hit ball's trail over tape time (t0, t1), as it grew live (the tape's ball flag 2), at a cut that skips ahead.
  regrowTrail(t0, t1) {
    const g = this.g, tr = g.ballView.trail;
    if (!tr || !tr.add || !(g.settings && g.settings.trail)) return;
    for (let t = t0 + 1 / 90; t < t1; t += 1 / 90) {
      const i = this.find(t);
      if (i < 0 || this.buf[this.slotAt(i) * this.stride + 7 + 8] < 1.5) continue;
      this.tapeBall(t, _o); _v2.set(_o.x, _o.y, _o.z); tr.add(_v2);
    }
  }

  // The ball between two frames that have one of its exact moments between
  // them (a bat, a bounce, the stumps): through that point, not across the corner.
  ballKey(t, t0, t1, B, a, b, out) {
    if (!(t1 > t0) || B[a + 8] < 0.5 || B[b + 8] < 0.5) return false;
    const KT = this.keyT, KP = this.keyP;
    for (let j = 0; j < KEYS; j++) {
      const kt = KT[j];
      if (!(kt > t0 && kt < t1)) continue;
      const x = KP[j * 3], y = KP[j * 3 + 1], z = KP[j * 3 + 2];
      if (t <= kt) { const u = (t - t0) / (kt - t0); out.set(mix(B[a], x, u), mix(B[a + 1], y, u), mix(B[a + 2], z, u)); }
      else { const u = (t - kt) / (t1 - kt); out.set(mix(x, B[b], u), mix(y, B[b + 1], u), mix(z, B[b + 2], u)); }
      return true;
    }
    return false;
  }

  // The ball at tape time t (into out {x, y, z}); true if it was drawn.
  tapeBall(t, out) {
    const i0 = this.find(t), i1 = Math.min(this.count - 1, i0 + 1);
    const t0 = this.timeAt(i0), t1 = this.timeAt(i1);
    const k = t1 > t0 ? clamp((t - t0) / (t1 - t0), 0, 1) : 0;
    const a = this.slotAt(i0) * this.stride + 7, b = this.slotAt(i1) * this.stride + 7, B = this.buf;
    out.x = mix(B[a], B[b], k); out.y = mix(B[a + 1], B[b + 1], k); out.z = mix(B[a + 2], B[b + 2], k);
    if (this.ballKey(t, t0, t1, B, a, b, _v)) { out.x = _v.x; out.y = _v.y; out.z = _v.z; }
    return B[a + 8] > 0.5;
  }
  ballAt(t, out) { this.tapeBall(t, _o); return out.set(_o.x, _o.y, _o.z); }

  // ---------------------------------------------------------------- the camera
  // Put the camera where the plan is now (_cam, from planAt); in the headset, you where the view has you (sit()).
  moveCamera(dt) {
    const g = this.g, c = _cam, bm = g.ballView.mesh.position;
    if (g.input.xr) {
      const at = this.at, R = g.rig;
      if (R.position.x !== at.x || R.position.y !== at.y || R.position.z !== at.z || R.rotation.y !== at.yaw) {
        R.position.set(at.x, at.y, at.z); R.rotation.set(0, at.yaw, 0);
        R.updateMatrixWorld(true);
        g.input.refreshHeadWorld();
      }
    } else {
      // A monitor's camera also tilts to the ball (eased, in the plan), through each angle's lens.
      const sh = this.path.shots[c.shot], fov = (sh && sh.fov) || DIRECTOR.fov[sh ? sh.kind : 'arm'] || 36;
      if (g.camera.fov !== fov) { g.camera.fov = fov; g.camera.updateProjectionMatrix(); }
      g.camera.position.set(c.x, c.y, c.z);
      const ch = Math.cos(c.pitch);
      g.camera.lookAt(_v2.set(c.x + Math.sin(c.yaw) * ch, c.y + Math.sin(c.pitch), c.z + Math.cos(c.yaw) * ch));
      g.camera.updateMatrixWorld(true);
    }
    // The ball is drawn at least a minimum size from where the camera is (as it is live from where you stand).
    if ((g.settings.ballBoost || this.farBall) && g.ballView.visible) {
      const d = hypot3(bm.x - c.x, bm.y - c.y, bm.z - c.z), F = DIRECTOR.findBall;
      let k = g.settings.ballBoost ? clamp(d * Math.tan((CONFIG.render.ballMinAngleDeg * Math.PI) / 360) / CONFIG.ball.radius, 1, 2.2) : 1;
      // (a far take: at least F.px at the headset's 20 px a degree, whatever the distance)
      if (this.farBall) k = Math.max(k, clamp(d * Math.tan((F.px / 20) * Math.PI / 360) / CONFIG.ball.radius, 1, F.maxScale));
      g.ballView.mesh.scale.setScalar(k);
    }
    // What the camera did (for the harness and the tests): real time, tape time, the shot.
    // (only when asked for: an object a frame otherwise)
    if (this.logCamera && (dt > 0 || !this.camLog.length)) this.camLog.push({ t: this.u, rt: this.rt, x: c.x, y: c.y, z: c.z, yaw: c.yaw, bx: bm.x, by: bm.y, bz: bm.z, ball: this.rt >= this.clip.release + 0.08 && g.ballView.visible, shot: c.shot, slow: this.slowNow });
  }

  // How the camera moved in the replay that is playing (or the last one; set logCamera first).
  camStats() { return pathStats(this.camLog || []); }

  // The vignette in front of your eyes (after the eye pose is known), the label and the slow-motion tag in their places; the
  // fade needs no pose (it covers the whole view, in clip space). Called every frame, replay or not.
  placeOverlays(eye, dt) {
    this.fade.update(eye, dt);
    const v = this.vignette;
    if (v.visible) { v.position.copy(eye.p); v.quaternion.copy(eye.q); }
    const L = this.label, T = this.slowTag;
    if (L.visible && this.active) {
      // Up for LABEL_SECS, then gone (it would sit over the replayed run-up); the skip still works.
      this.labelT += dt;
      L.material.opacity = clamp(1 - (this.labelT - LABEL_SECS) / LABEL_FADE, 0, 1);
      if (L.material.opacity <= 0) L.visible = false;
    }
    // The slow-motion tag: in while the replay is slowed, out after (eased; no texture work).
    if (this.active || T.visible) {
      const want = this.active && this.slowNow ? 1 : 0;
      T.material.opacity = clamp(T.material.opacity + Math.sign(want - T.material.opacity) * dt * 5, 0, 1);
      T.visible = T.material.opacity > 0.01;
    }
    if (L.visible) this.placeTag(L, eye, 0);
    if (T.visible) this.placeTag(T, eye, L.visible || this.g.input.xr ? L.userData.h * 1.25 : 0);
  }
  // Low and to the left at the edge of the view, clear of the batter and the fielder: in the headset hung in the scene beside
  // the middle of the view, HUNG.d m from where you stand, facing you (it stays there as you look about); on a monitor in the
  // corner of the screen. up: m higher.
  placeTag(L, eye, up) {
    if (this.g.input.xr) {
      const at = this.at, H = HUNG, k = H.d / 0.6, a = at.way + H.left, c = Math.cos(H.down), n = Math.sin(H.down);     // (a bearing atan2(x, z): the greater, the further to the left)
      const out = c * H.d + n * up * k;
      L.position.set(at.ex + Math.sin(a) * out, at.ey - n * H.d + c * up * k, at.ez + Math.cos(a) * out);
      L.rotation.set(-H.down, a + Math.PI, 0, 'YXZ');
      L.scale.setScalar(k);
      return;
    }
    const cam = this.g.camera, ty = Math.tan((cam.fov * Math.PI) / 360), tx = ty * cam.aspect;
    const d = 0.6, k = ty / 0.7;
    L.position.set(-tx * d * 0.86 + L.userData.w * k / 2, -ty * d * 0.84 + (L.userData.h / 2 + up) * k, -d).applyQuaternion(eye.q).add(eye.p);
    L.quaternion.copy(eye.q);
    L.scale.setScalar(k);
  }
}

// The view comes in from dark whenever the game moves you somewhere else at
// once (a replay starting, cutting or ending, back to the top of your mark):
// a black screen that clears over `sec` real seconds. (fadeOut: first down to
// dark, for a skip to the next ball, or a replay's cut.) It is drawn in clip
// space, straight over the whole picture of each eye: it needs no eye pose,
// so the frame a replay moves you in is dark everywhere (placed at the eye
// it lagged a frame behind a turned head: a lit wedge).
export class ViewFade {
  constructor(scene) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform float uOpacity; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, uOpacity); }',
      transparent: true, depthTest: false, depthWrite: false,
    });
    const m = this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    m.renderOrder = 40;
    m.frustumCulled = false;
    m.visible = false;
    scene.add(m);
    this.left = 0; this.sec = 1;
    this.outSec = 0; this.outT = 0;
    this.held = 0;                  // (frames it stays black, whatever it was doing, which waits: the ground's light changes, daylight.js)
    this.dim = 0; this.dimmed = 1e-9;       // (the ground darkened, this much, while your place is being put: game.js askWay)
  }
  // In from dark over `sec` real seconds, after `hold` frames that stay black (there is work to do that nobody should see).
  cut(sec = FADE_IN, hold = 0) { this.sec = sec; this.left = sec; this.outSec = 0; if (hold > this.held) this.held = hold; }
  // The other way: from where it is now to dark over `sec` real seconds, and
  // dark it stays until cut() brings the view back in (a skip to the next
  // ball: everyone is put in place while it is dark).
  fadeOut(sec) { const a = this.level; this.outSec = sec; this.outT = a * sec; }
  get fadingOut() { return this.outSec > 0; }
  get dark() { return this.held > 0 || (this.outSec > 0 && this.outT >= this.outSec); }
  get level() { if (this.held > 0) return 1; if (this.outSec > 0) return Math.min(1, this.outT / this.outSec); return this.left > 0 ? this.left / this.sec : 0; }
  update(eye, dt) {
    if (this.dimmed !== this.dim) this.dimmed += clamp(this.dim - this.dimmed, -5 * dt, 5 * dt);
    const m = this.mesh, a = Math.max(this.level, this.dimmed);
    m.visible = a > 0.01;
    if (m.visible) m.material.uniforms.uOpacity.value = a * a * (3 - 2 * a);
    if (this.held > 0) this.held--;
    else if (this.outSec > 0) this.outT = Math.min(this.outSec, this.outT + dt);
    else if (this.left > 0) this.left = Math.max(0, this.left - dt);
  }
}

function put(B, o, p, q) {
  B[o++] = p.x; B[o++] = p.y; B[o++] = p.z; B[o++] = q.x; B[o++] = q.y; B[o++] = q.z; B[o++] = q.w;
  return o;
}
function putHands(B, o, h) { B[o++] = h.u.uGrip.value; B[o++] = h.arms[0]; B[o++] = h.arms[1]; return o; }
function mix(a, b, k) { return a + (b - a) * k; }
function lerpTo(B, a, b, k, pos, quat) {
  pos.set(mix(B[a], B[b], k), mix(B[a + 1], B[b + 1], k), mix(B[a + 2], B[b + 2], k));
  _q.set(B[a + 3], B[a + 4], B[a + 5], B[a + 6]); _q2.set(B[b + 3], B[b + 4], B[b + 5], B[b + 6]);
  quat.slerpQuaternions(_q, _q2, k);
}

// A head-locked dark ring with a clear centre (dims the edges of your view
// while a replay camera moves you).
function buildVignette() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  // clear out to ~32° from the centre of the view, dark by ~58° (the plane is
  // 4.2 m wide, 1 m away: far enough that both eyes see the same ring; at
  // 0.12 m each eye saw it ~15° toward the other, its dark edge 20° from the
  // centre on the outer side of each eye)
  const gr = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(0,0,0,0)');
  gr.addColorStop(0.3, 'rgba(0,0,0,0)');
  gr.addColorStop(0.78, 'rgba(0,0,0,1)');
  gr.addColorStop(1, 'rgba(0,0,0,1)');
  x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.5 / 0.12, 0.5 / 0.12), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, opacity: 0 }));
  m.geometry.translate(0, 0, -1.0);
  m.renderOrder = 20;
  m.frustumCulled = false;
  m.visible = false;
  return m;
}


// The "REPLAY · take" tag with the skip control under it. Sized for the headset: 0.21 m at 0.6 m
// (~20 degrees), a canvas px ~0.56 eye px, its text 40 px (a 16 px cap in the eye; REVIEW13 #13).
function buildLabel() {
  const c = document.createElement('canvas');
  c.width = 576; c.height = 120;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const w = 0.21, h = w * 120 / 576;
  const m = new THREE.Mesh(flipPlane(new THREE.PlaneGeometry(w, h)), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
  m.userData = { canvas: c, ctx: oneFont(c.getContext('2d', { willReadFrequently: false })), tex, w, h };     // (redrawn in play: on the GPU, like the panels)
  m.renderOrder = 22;
  m.frustumCulled = false;
  m.visible = false;
  setLabel(m, "REPLAY · BOWLER'S END", 'trigger: next ball');                 // (its first drawing, and its fonts, at load)
  return m;
}
function setLabel(m, title, sub) {
  // The broadcast replay tag: the word on a red slash, the skip control under it, on a near-opaque back.
  const { canvas: c, tex, ctx: x } = m.userData, key = title + '|' + sub;
  if (m.userData.key === key) return;                  // (as it is)
  m.userData.key = key;
  const W = c.width, H = c.height;
  x.clearRect(0, 0, W, H);
  x.fillStyle = 'rgba(8,14,26,0.9)';
  rr(x, 0, 0, W, H, 20); x.fill();
  let fs = 44;
  x.font = font(900, fs);
  while (fs > 40 && x.measureText(title).width > W - 80) x.font = font(900, fs -= 2);   // (a long take name fits the tag)
  const tw = Math.min(W - 14, x.measureText(title).width + 64);
  x.save(); rr(x, 0, 0, W, H, 20); x.clip();
  x.beginPath(); x.moveTo(0, 0); x.lineTo(tw + 14, 0); x.lineTo(tw, 62); x.lineTo(0, 62); x.closePath();
  const gr = x.createLinearGradient(0, 0, tw, 0); gr.addColorStop(0, '#a30f26'); gr.addColorStop(1, '#ef2b45');
  x.fillStyle = gr; x.fill();
  x.restore();
  x.fillStyle = '#ffffff'; x.beginPath(); x.arc(24, 32, 8, 0, Math.PI * 2); x.fill();     // the "live" dot
  x.textBaseline = 'middle'; x.textAlign = 'left';
  x.fillText(title, 42, 33);
  let ss = 40;
  x.font = font(600, ss);
  while (ss > 36 && x.measureText(sub).width > W - 36) x.font = font(600, ss -= 2);
  x.fillStyle = 'rgba(240,244,250,0.96)';
  x.fillText(sub, 18, 92);
  tex.needsUpdate = true;
}

// The slow-motion tag, in the replay label's style (drawn once): a small dark
// pill with two red bars and the word, shown while the replay is slowed.
function buildSlowTag() {
  const c = document.createElement('canvas');
  c.width = 320; c.height = 60;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(8,14,26,0.9)'; rr(x, 0, 0, 320, 60, 16); x.fill();
  x.fillStyle = '#ef2b45'; x.fillRect(18, 15, 8, 30); x.fillRect(32, 15, 8, 30);
  x.fillStyle = 'rgba(240,244,250,0.96)'; x.textBaseline = 'middle'; x.textAlign = 'left';
  // (measured: at 38 px the word ran past the pill's end, REVIEW16 D3; down to what fits, 16 px clear at the end)
  let px = 38; x.font = font(800, px);
  while (px > 24 && x.measureText('SLOW MOTION').width > 320 - 54 - 16) { px -= 1; x.font = font(800, px); }
  x.fillText('SLOW MOTION', 54, 31);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const w = 0.13, h = w * 60 / 320;
  const m = new THREE.Mesh(flipPlane(new THREE.PlaneGeometry(w, h)), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, opacity: 0 }));
  m.userData = { w, h };
  m.renderOrder = 22;
  m.frustumCulled = false;
  m.visible = false;
  return m;
}
