// The Decision Review System presentation: TV-style ball tracking for an LBW
// review, Snicko and Hot Spot for an edge (caught, or bat first in an LBW),
// and the third umpire's line call for run-outs / stumpings. World space, VR
// friendly: a handful of unlit meshes, one canvas board and, for the edge
// checks, a second canvas (the "screen") beside it on the side toward the
// middle of the pitch; no post-processing, no per-frame allocation (the
// screen is redrawn only when the third umpire steps a frame).
//
//   const drs = new DRSView(scene);
//   drs.startLbw({ track, deliveryPath, onFieldOut, outcome, viewerPos, edge });
//   // or drs.startCaught({ edge, deliveryPath, onFieldOut, outcome, viewerPos });
//   // or drs.startThird({ kind: 'run_out', end: 'batting', margin, viewerPos });
//   (edge: edgeTrack.js edgeEvidence(log): the contact log, its Snicko trace,
//   Hot Spot marks and the edge rows.)
//   each frame: drs.update(dt); for (const cue of drs.takeCues()) …
//   when drs.done: read drs.result, then drs.hide().
//
// Everything lives under one group that is only in the scene between start*()
// and hide(). Frame: config.js (batting stumps at the origin, ball travels +Z).

import * as THREE from 'three';
import { CanvasPanel, roundRect } from '../ui/panel.js';
import { PITCH, battingPoppingZ, bowlingPoppingZ } from '../physics/pitch.js';
import { CONFIG } from '../config.js';
import { reviewOutcome, verdictRows } from '../game/lbw.js';
import { frameAt, snickoTrace, hotspotMarks } from '../game/edgeTrack.js';
import { radialTexture } from './util.js';
import { drawSnicko, batDims } from './snicko.js';
import { drawHotspot } from './hotspot.js';

const HEX = { green: 0x39e07a, red: 0xff4d5e, amber: 0xffb547, white: 0xffffff, blue: 0x3d8bff };
const CSS = { green: '#39e07a', red: '#ff4d5e', amber: '#ffb547', white: '#f2f5f9' };
// verdictRows() colours by the law (green = the OUT condition is met). The
// board shows them the broadcast way round: red = hitting / in line (bad for
// the batter), green = safe (outside the line, missing). Amber stays amber.
const BOARD_COLOUR = { green: 'red', red: 'green' };

// Timeline (seconds at speed 1).
const LBW_T = {
  onField: 0.5,       // the ON-FIELD CALL row
  extras: 0.9,        // NO BALL / BAT FIRST rows, if any
  track: 1.4,         // the delivery starts drawing…
  toImpact: 2.3,      // …and takes this long to reach the pad
  rowAfter: 0.2,      // a verdict row comes up this long into its phase
  hold: 1.1,          // 'pitching' and 'impact' phases
  project: 1.3,       // the projection from the pad to the stumps
  wicketsRow: 0.2,    // after the projection arrives
  decideAfter: 1.0,
  showDecision: 2.2,
};
const THIRD_T = { check: 1.0, freeze: 2.8, decide: 3.8, end: 6.0 };
// The edge checks (Snicko, then Hot Spot), from EDGE_T.start.
const EDGE_T = {
  start: 1.2,         // the screen comes up (after the ON-FIELD CALL row)
  far: 0.075,         // s on each camera frame away from the bat…
  near: 0.3,          // …on the two either side of the ball at the bat…
  at: 1.0,            // …and on the frame of the ball at the bat
  snickoRow: 0.25,    // the SNICKO row this long after the last frame
  toHot: 0.55,        // the Hot Spot pictures this long after the SNICKO row
  mark: 0.5,          // the marks bloom in
  hotRow: 1.3,        // the HOT SPOT row
  hold: 2.2,          // the Hot Spot stage lasts this long
  batRow: 0.35,       // LBW: the BAT row after the HOT SPOT row
};
const BOARD_W = 2.2, SCREEN_W = 2.4, SCREEN_H = 1.35, SCREEN_GAP = 0.08;
const PAST_STUMPS = 1.0;      // m a missing projection is drawn on past the stumps
const NEAR_CLEAR = 4.5;       // m round the viewer's head the delivery is not drawn (the bowler's own release)
const CORRIDOR = 0.14;        // the stump-to-stump strip: a hint on the pitch, not a painted stripe

const SIDES = 8;
const MAX_DELIVERY = 128;     // rings in the delivery tube
const MAX_PROJECTION = 40;
const EMPTY = Object.freeze([]);

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const _sv = new THREE.Vector3(), _sr = new THREE.Vector3();
const TRACKING_ROWS = new Set(['PITCHING', 'IMPACT', 'WICKETS']);

// CanvasPanel plus a filled 'bar' widget (the coloured verdict pills).
class Board extends CanvasPanel {
  drawWidget(g, w) {
    if (w.type === 'bar') {
      g.fillStyle = w.color;
      roundRect(g, w.x, w.y, w.w, w.h, w.radius ?? 12);
      g.fill();
      return;
    }
    super.drawWidget(g, w);
  }
}

function basic(color, opacity = 1, extra = {}) {
  return new THREE.MeshBasicMaterial({
    color, opacity, transparent: opacity < 1, depthWrite: opacity >= 1,
    side: THREE.DoubleSide, toneMapped: false, fog: false, ...extra,
  });
}

// A preallocated tube along a polyline, revealed by arc length.
function makeTube(maxRings, material) {
  const pos = new Float32Array(maxRings * SIDES * 3);
  const geom = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(pos, 3);
  attr.setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute('position', attr);
  // shaded round the tube (lit from above, darker under): it reads as a round tube, not a flat ribbon
  const col = new Float32Array(maxRings * SIDES * 3);
  for (let i = 0; i < maxRings * SIDES; i++) { const v = 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(((i % SIDES) / SIDES) * Math.PI * 2)); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v; }
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const idx = new Uint16Array((maxRings - 1) * SIDES * 6);
  let o = 0;
  for (let i = 0; i < maxRings - 1; i++) {
    for (let k = 0; k < SIDES; k++) {
      const a = i * SIDES + k, b = i * SIDES + ((k + 1) % SIDES), c = a + SIDES, d = b + SIDES;
      idx[o++] = a; idx[o++] = c; idx[o++] = b;
      idx[o++] = b; idx[o++] = c; idx[o++] = d;
    }
  }
  geom.setIndex(new THREE.BufferAttribute(idx, 1));
  geom.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(geom, material);
  mesh.frustumCulled = false;
  return {
    mesh, geom, attr, pos,
    src: new Float32Array(pos.length),      // the full tube's rings
    ctr: new Float32Array(maxRings * 3),    // centre line
    len: new Float32Array(maxRings),        // cumulative arc length
    max: maxRings, n: 0, total: 0, live: -1, seg: 0, s: -1,
  };
}

// The stump-to-stump strip, flat on the pitch: faded to nothing over its last 2.5 m at each end
// (vertex alpha), so it is a hint of the line rather than a painted stripe.
function corridorGeometry(w, len) {
  const n = 16, g = new THREE.PlaneGeometry(w, len, 1, n);
  g.rotateX(-Math.PI / 2);
  const P = g.attributes.position, col = new Float32Array(P.count * 4);
  for (let i = 0; i < P.count; i++) {
    const e = len / 2 - Math.abs(P.getZ(i)), a = Math.min(1, e / 2.5);
    col[i * 4] = col[i * 4 + 1] = col[i * 4 + 2] = 1; col[i * 4 + 3] = a * a * (3 - 2 * a);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  return g;
}

function incomingEnd(path, stopZ) {
  // A ball hit back up the pitch can cross the same plane twice.
  let i = 0;
  while (i < path.length && path[i].z < stopZ - 0.02 && (!i || path[i].z >= path[i - 1].z)) i++;
  return i - 1;
}

// The delivery seen from its own end (the bowler reviewing his own ball) starts NEAR_CLEAR m in
// front of the viewer, not at his head: drops the points inside that, starting the polyline where it
// leaves the sphere. Returns how many points went.
function trimNear(pts, v, minD = NEAR_CLEAR) {
  const d = (p) => Math.hypot(p.x - v.x, p.y - v.y, p.z - v.z);
  if (pts.length < 2 || d(pts[0]) >= minD) return 0;
  let k = 0;
  while (k < pts.length - 2 && d(pts[k + 1]) < minD) k++;
  const a = pts[k], b = pts[k + 1], da = d(a), db = d(b);
  if (db < minD) return 0;                               // (all of it near: leave it)
  const f = (minD - da) / Math.max(1e-6, db - da);
  pts.splice(0, k + 1, { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f });
  return k;
}

// Lay the tube along pts[0..n-1] ({x,y,z}); nothing is shown until growTube.
function fillTube(tube, pts, n, radius) {
  n = Math.min(n, tube.max);
  tube.n = n; tube.live = -1; tube.seg = 0; tube.s = -1; tube.total = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)];
    let dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    let l = Math.hypot(dx, dy, dz);
    if (l < 1e-6) { dx = 0; dy = 0; dz = 1; l = 1; }
    dx /= l; dy /= l; dz /= l;
    // side = dir x up (horizontal), up2 = side x dir.
    let sx = -dz, sz = dx;
    const sl = Math.hypot(sx, sz);
    if (sl < 1e-4) { sx = 1; sz = 0; } else { sx /= sl; sz /= sl; }
    const ux = -sz * dy, uy = sz * dx - sx * dz, uz = sx * dy;
    for (let k = 0; k < SIDES; k++) {
      const ang = (k / SIDES) * Math.PI * 2, c = Math.cos(ang) * radius, s = Math.sin(ang) * radius;
      const o = (i * SIDES + k) * 3;
      tube.src[o] = p.x + sx * c + ux * s;
      tube.src[o + 1] = p.y + uy * s;
      tube.src[o + 2] = p.z + sz * c + uz * s;
    }
    tube.ctr[i * 3] = p.x; tube.ctr[i * 3 + 1] = p.y; tube.ctr[i * 3 + 2] = p.z;
    if (i > 0) {
      const q = pts[i - 1];
      tube.total += Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
    }
    tube.len[i] = tube.total;
  }
  tube.pos.set(tube.src);
  tube.attr.needsUpdate = true;
  tube.geom.setDrawRange(0, 0);
}

// Show the tube up to arc length s; writes the tip into `head` (Vector3).
function growTube(tube, s, head) {
  const n = tube.n;
  if (n < 2) return;
  s = s < 0 ? 0 : s > tube.total ? tube.total : s;
  if (Math.abs(s - tube.s) < 1e-6) return;
  tube.s = s;
  const len = tube.len;
  let i = tube.seg;
  while (i < n - 2 && len[i + 1] < s) i++;
  while (i > 0 && len[i] > s) i--;
  tube.seg = i;
  const span = len[i + 1] - len[i];
  const f = span > 1e-9 ? (s - len[i]) / span : 1;
  const pos = tube.pos, src = tube.src, ring = i + 1, W = SIDES * 3;
  // Put back the ring that was the moving tip, then slide the new tip ring.
  if (tube.live >= 0 && tube.live !== ring) {
    const o = tube.live * W;
    for (let k = 0; k < W; k++) pos[o + k] = src[o + k];
  }
  const a = i * W, b = ring * W;
  for (let k = 0; k < W; k++) pos[b + k] = src[a + k] + (src[b + k] - src[a + k]) * f;
  tube.live = ring;
  tube.attr.needsUpdate = true;
  tube.geom.setDrawRange(0, s > 0 ? ring * SIDES * 6 : 0);
  const c = tube.ctr, ca = i * 3, cb = ring * 3;
  head.set(c[ca] + (c[cb] - c[ca]) * f, c[ca + 1] + (c[cb + 1] - c[ca + 1]) * f, c[ca + 2] + (c[cb + 2] - c[ca + 2]) * f);
}

// Arc length along the tube's centre line nearest to a z plane crossing.
function arcAtZ(tube, z) {
  const c = tube.ctr;
  for (let i = 1; i < tube.n; i++) {
    const za = c[(i - 1) * 3 + 2], zb = c[i * 3 + 2];
    if (za <= z && zb >= z) {
      const f = zb > za ? (z - za) / (zb - za) : 0;
      return tube.len[i - 1] + (tube.len[i] - tube.len[i - 1]) * f;
    }
  }
  return z < c[2] ? 0 : tube.total;
}

export class DRSView {
  constructor(scene, { speed = 1 } = {}) {
    this.scene = scene;
    this.speed = speed;              // playback rate of the whole sequence
    this.result = null;              // { kind, out, umpiresCall, reviewKept } once done
    this.phase = 'done';             // 'intro'|'tracking'|'pitching'|'impact'|'wickets'|'decision'|'done'
    this.group = new THREE.Group();
    this.group.name = 'DRS';
    this._built = false;
    this._kind = null;               // 'lbw' | 'run_out' | 'stumping' while shown
    this._active = false;
    this._done = false;
    this._t = 0;                     // sequence clock (scaled by speed)
    this._clock = 0;                 // wall clock for pulses
    this._events = [];
    this._ev = 0;
    this._cues = [];
    this._rows = [];
    this._shown = 0;
    this._decided = false;
    this._note = '';
    this._dots = -1;
    this._title = '';
    this._outcome = null;
    this._tProject = 0;
    this._pitchS = -1;
    this._markScale = 1;
    this._hasPitch = false;
    this._hasStumps = false;
    this._head = new THREE.Vector3();
    this._viewer = new THREE.Vector3(0, 1.6, 1);
    this._pts = [];                  // scratch polyline (rebuilt per review, not per frame)
    this._dirty = false;
    this._tipAtStumps = false;
    this._tipHidden = false;
    this._tTrack = LBW_T.track;      // LBW: when ball tracking starts (later after the edge checks)
    this._edge = null;               // edgeEvidence() while the edge checks are on
    this._stage = null;              // 'snicko' | 'hotspot' | null: what the screen shows
    this._frameK = -1;               // Snicko: the camera frame shown
    this._markOn = false;            // Hot Spot: the marks are in
    this._screenDirty = false;
    this._contactT = null;           // caught: the bat contact time (the ring at the bat)
    this._cS = null;                 // caught: arc length of the delivery tube at each camera frame
    this._cPreS = 0;
    this._dims = batDims();
  }

  get active() { return this._active; }
  get done() { return this._done; }
  // The board's mesh (to re-parent or tweak).
  get board() { this._build(); return this._panel.mesh; }

  // ------------------------------------------------------------------ build

  _build() {
    if (this._built) return;
    this._built = true;
    const g = this.group;
    const R = CONFIG.ball.radius;
    const half = PITCH.wicketHalfWidth, top = PITCH.stumpHeight + PITCH.bailRise;
    const flat = (geom) => geom.rotateX(-Math.PI / 2);
    const add = (mesh, order, name) => { mesh.name = name; mesh.renderOrder = order; mesh.visible = false; g.add(mesh); return mesh; };
    const ground = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };

    // Board.
    this._panel = new Board({ width: 2.2, height: 1.45, ppm: 400, name: 'drs-board', bg: 'rgba(8,13,22,0.94)', interactive: false, renderer: null });
    this._panel.mesh.material.fog = false;
    this._panel.mesh.material.side = THREE.DoubleSide;
    g.add(this._panel.mesh);
    // The screen for Snicko and Hot Spot, hung beside the board (it follows it).
    this._screen = new Board({ width: SCREEN_W, height: SCREEN_H, ppm: 400, name: 'drs-screen', bg: 'rgba(3,5,9,0.97)', interactive: false, renderer: null });   // (drawn at once: prewarmScreen and the review draw it on demand)
    this._screen.mesh.material.fog = false;
    this._screen.mesh.material.side = THREE.DoubleSide;
    this._screen.mesh.visible = false;
    this._screen.set([{ type: 'custom', draw: (ctx) => this._drawScreen(ctx) }], '');
    this._panel.mesh.add(this._screen.mesh);

    // Stump-to-stump corridor.
    this._corridor = add(new THREE.Mesh(corridorGeometry(half * 2, PITCH.length), basic(HEX.blue, CORRIDOR, { ...ground, vertexColors: true })), 1, 'drs-corridor');
    this._corridor.position.set(0, 0.012, (PITCH.battingStumpsZ + PITCH.bowlingStumpsZ) / 2);

    // Delivery (solid) and projection (pale, see-through) tubes.
    this._delivery = makeTube(MAX_DELIVERY, basic(0xff3b4e, 1, { vertexColors: true }));
    this._projection = makeTube(MAX_PROJECTION, basic(0x8fd4ff, 0.62, { vertexColors: true }));
    add(this._delivery.mesh, 0, 'drs-delivery');
    add(this._projection.mesh, 6, 'drs-projection');

    // The ball at the tip, with a soft halo.
    this._ball = add(new THREE.Mesh(new THREE.SphereGeometry(R, 16, 12), basic(0xff6a5c)), 0, 'drs-ball');   // real size
    this._haloTex = radialTexture(64, 'rgba(255,130,110,0.85)', 'rgba(255,130,110,0)');
    this._halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._haloTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }));
    this._halo.scale.setScalar(R * 3);   // a faint glow just round the real-size ball
    this._ball.add(this._halo);

    // Pitching spot, impact ring.
    this._pitchMark = add(new THREE.Mesh(flat(new THREE.CircleGeometry(0.11, 28)), basic(HEX.white, 0.92, ground)), 3, 'drs-pitching');
    this._impactMark = add(new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.016, 8, 32), basic(HEX.white, 0.95)), 7, 'drs-impact');

    // Wicket zone: the umpire's-call margin around the exact zone.
    this._zone = add(new THREE.Mesh(new THREE.BoxGeometry(half * 2 + R * 2, top + R, 0.05), basic(HEX.blue, 0.26)), 4, 'drs-zone');
    this._zone.position.set(0, (top + R) / 2, PITCH.battingStumpsZ);
    this._zoneInner = add(new THREE.Mesh(new THREE.BoxGeometry(half * 2, top, 0.062), basic(HEX.white, 0.2)), 5, 'drs-zone-inner');
    this._zoneInner.position.set(0, top / 2, PITCH.battingStumpsZ);
    this._zoneEdges = add(new THREE.LineSegments(new THREE.EdgesGeometry(this._zoneInner.geometry),
      new THREE.LineBasicMaterial({ color: HEX.white, transparent: true, opacity: 0.85, toneMapped: false, fog: false })), 5, 'drs-zone-edges');
    this._zoneEdges.position.copy(this._zoneInner.position);
    // Where the ball would have been in the plane of the stumps.
    this._stumpsBall = add(new THREE.Mesh(new THREE.SphereGeometry(R, 20, 14), basic(HEX.white)), 0, 'drs-stumps-ball');

    // Third umpire: the popping crease, the gap to the bat, the bat's line.
    this._crease = add(new THREE.Mesh(flat(new THREE.PlaneGeometry(PITCH.poppingHalfLength * 2, 0.07)), basic(0xfff27a, 0.95, ground)), 2, 'drs-crease');
    this._gap = add(new THREE.Mesh(flat(new THREE.PlaneGeometry(2.0, 1)), basic(HEX.green, 0.6, ground)), 2, 'drs-gap');
    this._batLine = add(new THREE.Mesh(flat(new THREE.PlaneGeometry(2.0, 0.03)), basic(HEX.white, 0.95, ground)), 3, 'drs-bat');

    this._lbwParts = [this._corridor, this._delivery.mesh, this._projection.mesh, this._ball, this._pitchMark,
      this._impactMark, this._zone, this._zoneInner, this._zoneEdges, this._stumpsBall];
    this._thirdParts = [this._crease, this._gap, this._batLine];
  }

  // ------------------------------------------------------------------ board

  // Put the board beside the pitch, a few metres from the viewer along it,
  // facing them. viewerPos: head (or feet) position. side: +1 off side (+X),
  // -1 leg side, 0 = automatic. Call again any time to re-place it.
  placeBoard(viewerPos, { distance = 5, side = 0, offsetX = 2.6, height = 2.7, scale = 1 } = {}) {
    this._build();
    if (viewerPos) this._viewer.copy(viewerPos);
    const v = this._viewer;
    const eyeY = v.y > 0.5 ? v.y : 1.6;
    const along = v.z > PITCH.centerZ ? -1 : 1;            // toward the middle of the pitch
    const sx = side || (v.x > 0.5 ? -1 : 1);
    const m = this._panel.mesh;
    m.position.set(sx * offsetX, height, v.z + along * distance);
    m.scale.setScalar(scale);
    m.lookAt(v.x, eyeY, v.z);
    this._placeScreen(_sv.set(v.x, eyeY, v.z));
    return m;
  }

  // Explicit placement: position, a point to face, uniform scale.
  setBoardTransform(position, faceToward, scale = 1) {
    this._build();
    const m = this._panel.mesh;
    m.position.copy(position);
    m.scale.setScalar(scale);
    if (faceToward) m.lookAt(faceToward.x, faceToward.y, faceToward.z);
    this._placeScreen(faceToward || this._viewer);
    return m;
  }

  // The screen goes beside the board on the side toward the middle of the
  // pitch (over the pitch, above the eye line: nothing on the pitch is behind
  // it), turned in to face the viewer.
  _placeScreen(viewer) {
    const m = this._panel.mesh, sc = this._screen.mesh;
    const right = _sr.set(1, 0, 0).applyQuaternion(m.quaternion);
    const toward = Math.abs(m.position.x + right.x * 0.5) <= Math.abs(m.position.x) ? 1 : -1;
    const L = BOARD_W / 2 + SCREEN_GAP + SCREEN_W / 2;
    const D = Math.max(1, Math.hypot(m.position.x - viewer.x, m.position.z - viewer.z) / Math.max(1e-3, m.scale.x));
    sc.position.set(toward * L, 0.04, 0.02);
    sc.rotation.set(0, Math.atan2(-toward * L, D), 0);
    this.screenSide = toward;
  }

  // The screen's mesh (Snicko / Hot Spot).
  get screen() { this._build(); return this._screen.mesh; }

  // Game.prewarm(): Snicko and Hot Spot drawn once into the screen from a
  // made-up edge (an outside edge, then the pad), each uploaded, so the first
  // review neither builds the canvas work (gradients, glow, text) nor uploads
  // the screen texture for the first time. The mesh stays hidden.
  prewarmScreen(renderer = null) {
    this._build();
    const t = 1, frame = (dt) => ({ t: t + dt, x: 0.1, y: 0.45, z: -1.2 + dt * 30, lx: 0.1, ly: 0.3, lz: -dt * 30, d: 0.003, ax: 1, px: 0, py: 0.15, pz: -1.2, qx: 0, qy: 1, qz: 0, qw: 0 });
    const log = {
      events: [{ type: 'bat', t, where: 'edge', edge: 'outside', thickness: 'thin', strength: 0.4, u: 0.95, v: 0.3, vBlade: 0.3 },
        { type: 'pad', t: t + 0.008, leg: 'front', u: 0.3, v: 0.4, speed: 20 }],
      frames: [-0.012, -0.008, -0.004, 0, 0.004, 0.008, 0.012].map(frame),
    };
    this._edge = { trace: snickoTrace(log, { seed: 1 }), marks: hotspotMarks(log), log };
    for (const [stage, k] of [['snicko', 0], ['snicko', 3], ['hotspot', -1]]) {
      this._stage = stage; this._frameK = k; this._markOn = true;
      this._screen.dirty = true; this._screen.update();
      if (renderer && renderer.initTexture) renderer.initTexture(this._screen.tex);
    }
    this._edge = null; this._stage = null; this._frameK = -1; this._markOn = false;
  }

  _drawScreen(g) {
    const P = this._screen, ed = this._edge;
    if (!ed || !this._stage) return;
    const rect = { x: 16, y: 16, w: P.W - 32, h: P.H - 32 };
    if (this._stage === 'snicko') drawSnicko(g, rect, { trace: ed.trace, log: ed.log, k: Math.max(0, this._frameK), dims: this._dims });
    else drawHotspot(g, rect, { marks: ed.marks, reveal: this._markOn ? 1 : 0, seed: 11, dims: this._dims });
  }

  _drawBoard() {
    const p = this._panel, W = p.W, H = p.H;
    const w = [];
    const rows = this._rows;
    const top = H * 0.16, bottom = H * 0.71;
    const pitch = (bottom - top) / Math.max(rows.length, 4), h = pitch - 8;
    const fs = Math.round(Math.min(h * 0.5, H * 0.062));
    const pillX = W * 0.44, pillW = W * 0.56 - 30;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], y = top + i * pitch, shown = i < this._shown;
      w.push({ type: 'bar', x: 24, y, w: W - 48, h, color: 'rgba(255,255,255,0.07)' });
      w.push({ type: 'label', text: r.label, x: 44, y: y + h / 2 + 1, size: fs, bold: true, color: shown ? '#e8eef5' : 'rgba(232,238,245,0.32)' });
      if (shown) {
        w.push({ type: 'bar', x: pillX, y: y + 5, w: pillW, h: h - 10, color: CSS[r.colour] || CSS.white, radius: 10 });
        w.push({ type: 'label', text: r.text, x: pillX + pillW / 2, y: y + h / 2 + 1, size: fs, bold: true, align: 'center', color: '#0a0f16', maxW: pillW - 32 });
      }
    }
    const dy = H * 0.735, dh = H * 0.235;
    if (this._decided) {
      const o = this._outcome;
      w.push({ type: 'bar', x: 24, y: dy, w: W - 48, h: dh, color: o.out ? '#d7263d' : '#17a655', radius: 18 });
      w.push({ type: 'label', text: o.out ? 'OUT' : 'NOT OUT', x: W / 2, y: dy + dh * (o.sub ? 0.4 : 0.52), size: Math.round(dh * 0.56), bold: true, align: 'center', color: '#ffffff' });
      if (o.sub) w.push({ type: 'label', text: o.sub, x: W / 2, y: dy + dh * 0.82, size: Math.round(dh * 0.19), bold: true, align: 'center', color: o.umpiresCall ? '#ffe9a8' : '#ffffff' });
    } else if (this._note) {
      const dots = this._dots >= 0 ? '.'.repeat(this._dots + 1) : '';
      w.push({ type: 'label', text: this._note + dots, x: W / 2, y: dy + dh * 0.5, size: Math.round(dh * 0.3), bold: true, align: 'center', color: 'rgba(255,211,77,0.9)' });
    }
    p.set(w, this._title);
  }

  // ------------------------------------------------------------------ start

  _begin(kind, viewerPos) {
    this._build();
    this.hide();
    this._kind = kind;
    this._active = true;
    this._done = false;
    this.result = null;
    this.phase = 'intro';
    this._t = 0; this._clock = 0; this._ev = 0;
    this._events.length = 0;
    this._cues.length = 0;
    this._shown = 0;
    this._decided = false;
    this._note = '';
    this._dots = -1;
    this._edge = null;
    this._stage = null;
    this._frameK = -1;
    this._markOn = false;
    this._contactT = null;
    this._cS = null;
    this._tTrack = LBW_T.track;
    this._tDecision = Infinity;
    this._screen.mesh.visible = false;
    this.placeBoard(viewerPos);
    this._cues.push('stinger');
    this.scene.add(this.group);
    this.group.visible = true;
  }

  _at(t, type, arg) { this._events.push({ t, type, arg }); }

  // track: trackLbw()'s result. deliveryPath: the real flight, release ->
  // impact, [{x,y,z}]. outcome: reviewOutcome()'s result. edge: edgeEvidence()
  // (review 'lbw'): Snicko and Hot Spot come first ("bat first?"); with the
  // bat first the review ends there, NOT OUT, without ball tracking.
  startLbw({ track, deliveryPath = null, onFieldOut = false, outcome = null, viewerPos = null, edge = null } = {}) {
    this._begin('lbw', viewerPos);
    const R = CONFIG.ball.radius;
    const batFirst = !!edge?.truth.batFirst;
    const options = { onFieldOut, edgeRows: edge?.rows, batFirst };
    outcome ??= reviewOutcome(track, options);
    let verdicts = outcome.rows ?? verdictRows(track, options);
    if (batFirst) verdicts = verdicts.filter((r) => !TRACKING_ROWS.has(r.label));
    const out = !!outcome.out, umpiresCall = !!outcome.umpiresCall;
    const reviewKept = outcome.reviewKept ?? (umpiresCall || out !== !!onFieldOut);
    const stands = out === !!onFieldOut;
    this._outcome = {
      kind: 'lbw', out, umpiresCall, reviewKept,
      sub: `${umpiresCall ? "UMPIRE'S CALL" : stands ? 'DECISION STANDS' : 'DECISION OVERTURNED'}  ·  ${reviewKept ? 'REVIEW RETAINED' : 'REVIEW LOST'}`,
    };
    this._title = edge ? 'DECISION REVIEW · LBW' : 'DECISION REVIEW';
    this._rows = [{ label: 'ON-FIELD CALL', text: onFieldOut ? 'OUT' : 'NOT OUT', colour: 'white' },
      ...verdicts.map((r) => ({ ...r, colour: BOARD_COLOUR[r.colour] ?? r.colour }))];
    this._setEdge(edge);

    // --- geometry
    const impact = track.impactPos;
    const pts = this._pts;
    pts.length = 0;
    const src = deliveryPath || [];
    const last = incomingEnd(src, impact.z);
    if (last >= 1) {
      const n = Math.min(last + 1, MAX_DELIVERY - 2);     // room for the pitching point and the impact
      for (let k = 0; k < n; k++) pts.push(src[n > 1 ? Math.round(k * last / (n - 1)) : 0]);
    } else {
      // No recorded flight: the machine's release point, straight to the pitch.
      const m = CONFIG.machine;
      pts.push({ x: m.releaseX, y: m.releaseHeight, z: m.releaseZ });
    }
    // The exact pitching point, so the kink touches the ground.
    this._hasPitch = !!track.pitchPos;
    if (this._hasPitch) {
      const pp = { x: track.pitchPos.x, y: R, z: track.pitchPos.z };
      let near = -1, best = 0.35;
      for (let i = 1; i < pts.length; i++) {
        const d = Math.abs(pts[i].z - pp.z);
        if (d < best) { best = d; near = i; }
      }
      if (near >= 0) pts[near] = pp;
      else {
        let at = pts.length;
        for (let i = 0; i < pts.length; i++) if (pts[i].z > pp.z) { at = i; break; }
        if (at > 0) pts.splice(at, 0, pp);
      }
    }
    pts.push(impact);
    trimNear(pts, this._viewer);
    fillTube(this._delivery, pts, pts.length, R);
    this._pitchS = this._hasPitch ? arcAtZ(this._delivery, track.pitchPos.z) : -1;

    // Projection: impact -> stumps (drawn on past them when it is missing).
    pts.length = 0;
    const path = track.path || [];
    const pn = Math.min(path.length, MAX_PROJECTION - 1);
    for (let k = 0; k < pn; k++) pts.push(path[pn > 1 ? Math.round(k * (path.length - 1) / (pn - 1)) : 0]);
    if (pts.length < 2) { pts.length = 0; pts.push(impact, { x: impact.x, y: impact.y, z: PITCH.battingStumpsZ }); }
    this._hasStumps = track.projectionValid !== false && Number.isFinite(track.stumpsPos?.x) && Number.isFinite(track.stumpsPos.y);
    if (track.wickets === 'missing' && this._hasStumps) {
      const a = pts[pts.length - 2], b = pts[pts.length - 1];
      const l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      if (l > 1e-4 && b.z > a.z) {
        const k = PAST_STUMPS / l;
        pts.push({ x: b.x + (b.x - a.x) * k, y: Math.max(R, b.y + (b.y - a.y) * k), z: b.z + (b.z - a.z) * k });
      }
    }
    fillTube(this._projection, pts, pts.length, R);
    pts.length = 0;
    this._tipAtStumps = track.wickets !== 'missing';
    this._tipHidden = false;

    // --- marks
    const dist = Math.hypot(this._viewer.x - impact.x, this._viewer.z - impact.z);
    this._markScale = Math.min(2.4, Math.max(1, dist / 8));
    for (const part of this._lbwParts) part.visible = false;
    this._corridor.visible = true;
    this._corridor.material.opacity = 0;
    this._zone.material.color.setHex(HEX.blue);
    this._delivery.mesh.visible = !batFirst;
    this._projection.mesh.visible = !batFirst && this._hasStumps;
    this._zone.visible = this._zoneInner.visible = this._zoneEdges.visible = !batFirst;
    if (this._hasPitch) this._pitchMark.position.set(track.pitchPos.x, 0.02, track.pitchPos.z);
    this._pitchMark.material.color.setHex(HEX.white);
    this._impactMark.position.set(impact.x, impact.y, impact.z);
    this._impactMark.material.color.setHex(HEX.white);
    if (this._hasStumps) this._stumpsBall.position.set(track.stumpsPos.x, track.stumpsPos.y, PITCH.battingStumpsZ);
    this._ball.position.set(this._delivery.ctr[0], this._delivery.ctr[1], this._delivery.ctr[2]);

    // --- timeline
    const T = LBW_T;
    const E = edge ? this._edgeStage(EDGE_T.start) : null;
    const tTrack = E ? E.end + 0.2 : T.track;
    this._tTrack = batFirst ? Infinity : tTrack;
    const tPitching = tTrack + T.toImpact;
    const tImpact = tPitching + T.hold;
    const tWickets = tImpact + T.hold;
    const tWicketsRow = tWickets + T.project + T.wicketsRow;
    let tDecision = tWicketsRow + T.decideAfter;
    this._tProject = this._projection.mesh.visible ? tWickets : Infinity;
    if (batFirst) tDecision = E.hotRow + EDGE_T.batRow + 0.9;
    else {
      this._at(tTrack, 'phase', 'tracking');
      this._at(tPitching, 'phase', 'pitching');
      this._at(tImpact, 'phase', 'impact');
      this._at(tWickets, 'phase', 'wickets');
    }
    for (let i = 0; i < this._rows.length; i++) {
      const label = this._rows[i].label;
      const t = i === 0 ? T.onField
        : label === 'PITCHING' ? tPitching + T.rowAfter
        : label === 'IMPACT' ? tImpact + T.rowAfter
        : label === 'WICKETS' ? tWicketsRow
        : label === 'SNICKO' && E ? E.snickoRow
        : label === 'HOT SPOT' && E ? E.hotRow
        : label === 'BAT' && E ? E.hotRow + EDGE_T.batRow
        : T.extras;
      this._at(t, 'row', i);
    }
    this._at(tDecision, 'decision', null);
    this._at(tDecision + T.showDecision, 'done', null);
    this._tDecision = tDecision;
    this._events.sort((a, b) => a.t - b.t);
    this._drawBoard();
  }

  // A catch where the edge is the question. edge: edgeEvidence() (review
  // 'caught'); deliveryPath: the flight up to the bat. The ball is drawn on to
  // the bat and past it in step with the Snicko frames (the ball-tracking
  // replay of the ball past the bat), a ring marks the contact, then Hot Spot,
  // then OUT / NOT OUT.
  startCaught({ edge, deliveryPath = null, onFieldOut = true, outcome = null, viewerPos = null, title = 'CAUGHT' } = {}) {
    this._begin('caught', viewerPos);
    const R = CONFIG.ball.radius;
    const out = outcome ? !!outcome.out : !!edge.truth.touched;
    const reviewKept = outcome ? !!outcome.reviewKept : out !== !!onFieldOut;
    this._outcome = {
      kind: 'caught', out, umpiresCall: false, reviewKept,
      sub: `${out === !!onFieldOut ? 'DECISION STANDS' : 'DECISION OVERTURNED'}  ·  ${reviewKept ? 'REVIEW RETAINED' : 'REVIEW LOST'}`,
    };
    this._title = `DECISION REVIEW · ${title}`;
    const rows = (outcome && outcome.rows) || edge.rows;
    this._rows = [{ label: 'ON-FIELD CALL', text: onFieldOut ? 'OUT' : 'NOT OUT', colour: 'white' },
      ...rows.map((r) => ({ ...r, colour: BOARD_COLOUR[r.colour] ?? r.colour }))];
    this._setEdge(edge);

    // --- geometry: the delivery, then the ball past the bat frame by frame
    const log = edge.log, tr = edge.trace;
    const pts = this._pts;
    pts.length = 0;
    const F = log.frames.length ? tr.frames.map((t) => frameAt(log, t)) : [];
    const zStart = F.length ? F[0].z : Infinity;
    const src = deliveryPath || [];
    const last = incomingEnd(src, zStart);
    const room = MAX_DELIVERY - F.length - 1;
    if (last >= 1) {
      const n = Math.max(2, Math.min(last + 1, room));
      for (let k = 0; k < n; k++) pts.push(src[Math.round(k * last / (n - 1))]);
    } else {
      const m = CONFIG.machine;
      pts.push({ x: m.releaseX, y: m.releaseHeight, z: m.releaseZ });
    }
    // Include the first close-up sample when clipping a short delivery.
    if (F.length) pts.push(F[0]);
    trimNear(pts, this._viewer);
    if (F.length) pts.pop();
    const pre = pts.length;
    for (const f of F) pts.push({ x: f.x, y: Math.max(R, f.y), z: f.z });
    if (pts.length < 2) pts.push({ x: 0, y: 0.5, z: PITCH.battingStumpsZ - 1 });
    fillTube(this._delivery, pts, pts.length, R);
    this._cPreS = this._delivery.len[Math.min(pre, this._delivery.n - 1)];
    this._cS = F.map((_, k) => this._delivery.len[Math.min(this._delivery.n - 1, pre + k)]);
    pts.length = 0;
    const bat = edge.truth.bat;
    this._contactT = bat ? bat.t : null;
    for (const part of this._lbwParts) part.visible = false;
    this._corridor.visible = true;
    this._corridor.material.opacity = 0;
    this._delivery.mesh.visible = true;
    if (bat && bat.pos) this._impactMark.position.set(bat.pos.x, bat.pos.y, bat.pos.z);
    this._impactMark.material.color.setHex(HEX.white);
    const v = this._viewer;
    this._markScale = Math.min(2.4, Math.max(1, Math.hypot(v.x, v.z - PITCH.battingStumpsZ) / 8)) * 0.8;
    this._ball.position.set(this._delivery.ctr[0], this._delivery.ctr[1], this._delivery.ctr[2]);

    // --- timeline
    const E = this._edgeStage(EDGE_T.start);
    for (let i = 0; i < this._rows.length; i++) {
      const label = this._rows[i].label;
      this._at(i === 0 ? LBW_T.onField : label === 'SNICKO' ? E.snickoRow : label === 'HOT SPOT' ? E.hotRow : LBW_T.extras, 'row', i);
    }
    const tDecision = E.end + 0.2;
    this._tDecision = tDecision;
    this._at(tDecision, 'decision', null);
    this._at(tDecision + LBW_T.showDecision, 'done', null);
    this._events.sort((a, b) => a.t - b.t);
    this._drawBoard();
  }

  _setEdge(edge) {
    this._edge = edge || null;
    this._dims = (edge && edge.log && edge.log.dims) || batDims();
  }

  // Snicko (the third umpire steps through the frames: quickly away from the
  // bat, slowly either side of it, holding on the ball at the bat), then Hot
  // Spot. Returns the times of its rows and its end.
  _edgeStage(t0) {
    const tr = this._edge.trace, fr = tr.frames, fdt = tr.frameDt;
    let t = t0;
    this._at(t, 'phase', 'snicko');
    for (let k = 0; k < fr.length; k++) {
      this._at(t, 'frame', k);
      const off = Math.abs(fr[k] - tr.tc) / fdt;
      t += off < 0.5 ? EDGE_T.at : off < 2.5 ? EDGE_T.near : EDGE_T.far;
    }
    const snickoRow = t + EDGE_T.snickoRow - EDGE_T.far;
    const tHot = snickoRow + EDGE_T.toHot;
    this._at(tHot, 'phase', 'hotspot');
    this._at(tHot + EDGE_T.mark, 'mark', null);
    return { snickoRow, hotRow: tHot + EDGE_T.hotRow, end: tHot + EDGE_T.hold };
  }

  // kind: 'run_out' | 'stumping'. end: 'batting' | 'bowling'. margin (m): how
  // far the bat / foot was SHORT of the popping crease when the wicket was
  // broken: > 0 short (OUT), 0 on the line (OUT: the line belongs to the
  // umpire), < 0 grounded behind it (NOT OUT). `out` overrides that.
  startThird({ kind = 'run_out', end = 'batting', margin = 0, viewerPos = null, out = null, by = null } = {}) {
    kind = kind === 'stumping' ? 'stumping' : 'run_out';
    this._begin(kind, viewerPos);
    const isOut = out == null ? margin > -1e-6 : !!out;
    this._outcome = { kind, out: isOut, umpiresCall: false, reviewKept: true, sub: '' };
    this._title = `THIRD UMPIRE — ${kind === 'run_out' ? 'RUN OUT' : 'STUMPING'}`;
    const cm = Math.abs(margin) * 100;
    const distance = cm < 1 ? '<1 cm' : Math.round(cm) + ' cm';
    const grounding = Math.abs(margin) <= 1e-6 ? 'ON THE LINE' : (margin > 0 ? 'SHORT BY ' : 'IN BY ') + distance;
    this._rows = [
      { label: 'CHECKING', text: end === 'bowling' ? "BOWLER'S END" : "STRIKER'S END", colour: 'white' },
      { label: 'GROUNDING', text: grounding, colour: isOut ? 'red' : 'green' },
    ];
    // what the margin was measured to (by: 'bat' | 'foot', the one that counted)
    if (by === 'bat' || by === 'foot') this._rows.push({ label: 'JUDGED ON', text: by === 'bat' ? 'THE BAT' : 'BACK FOOT', colour: 'white' });

    const batting = end !== 'bowling';
    const creaseZ = batting ? battingPoppingZ : bowlingPoppingZ;
    const toGround = batting ? 1 : -1;                 // +Z is home at the batting end
    const batZ = creaseZ - toGround * margin;
    for (const part of this._thirdParts) part.visible = false;
    this._crease.position.set(0, 0.014, creaseZ);
    this._crease.visible = true;
    const gap = Math.max(Math.abs(margin), 0.012);
    this._gap.scale.set(1, 1, gap);
    this._gap.position.set(0, 0.016, (creaseZ + batZ) / 2);
    this._gap.material.color.setHex(isOut ? HEX.red : HEX.green);
    this._batLine.position.set(0, 0.018, batZ);
    this._markScale = 1;

    const T = THIRD_T;
    this._at(0.3, 'row', 0);
    this._at(T.check, 'phase', 'tracking');
    this._at(T.freeze, 'row', 1);
    if (this._rows.length > 2) this._at(T.freeze + 0.3, 'row', 2);
    this._at(T.decide, 'decision', null);
    this._at(T.end, 'done', null);
    this._drawBoard();
  }

  // ------------------------------------------------------------------ run

  _fire(e) {
    if (e.type === 'phase') {
      this.phase = e.arg;
      if (e.arg === 'snicko' || e.arg === 'hotspot') {
        this._stage = e.arg;
        this._note = e.arg === 'snicko' ? 'SNICKO' : 'HOT SPOT';
        this._screen.mesh.visible = true;
        this._screenDirty = true;
      } else if (this._kind === 'lbw') {
        if (e.arg === 'tracking') {
          this._note = 'BALL TRACKING';
          // The edge checks are done: the screen goes, ball tracking has the view.
          this._stage = null;
          this._screen.mesh.visible = false;
        }
      } else if (e.arg === 'tracking') { this._note = 'CHECKING'; this._dots = 0; }
    } else if (e.type === 'frame') {
      this._frameK = e.arg;
      this._screenDirty = true;
      const tr = this._edge && this._edge.trace;
      if (tr && Math.abs(tr.frames[e.arg] - tr.tc) < tr.frameDt * 0.5 && this._edge.truth.touched) this._cues.push('spike');
    } else if (e.type === 'mark') {
      this._markOn = true;
      this._screenDirty = true;
      if (this._edge && this._edge.marks.length) this._cues.push('mark');
    } else if (e.type === 'row') {
      this._shown = Math.max(this._shown, e.arg + 1);
      const row = this._rows[e.arg];
      if (row.colour !== 'white') this._cues.push(`chime:${row.colour}`);
      const hex = HEX[row.colour] ?? HEX.white;
      if (this._kind === 'lbw') {
        if (row.label === 'PITCHING') this._pitchMark.material.color.setHex(hex);
        else if (row.label === 'IMPACT') this._impactMark.material.color.setHex(hex);
        else if (row.label === 'WICKETS') {
          this._zone.material.color.setHex(hex);
          this._stumpsBall.material.color.setHex(hex);
          this._stumpsBall.visible = this._hasStumps;
          // The tip has arrived there: the verdict-coloured ball replaces it
          // (a missing one has flown on past the stumps and stays).
          if (this._hasStumps && this._tipAtStumps) this._tipHidden = true;
        }
      } else if (this._kind === 'caught') {
        if (row.label === 'SNICKO') this._impactMark.material.color.setHex(hex);
      } else if (row.label === 'GROUNDING') {
        this._gap.visible = true;
        this._batLine.visible = true;
      }
    } else if (e.type === 'decision') {
      this.phase = 'decision';
      this._decided = true;
      this._dots = -1;
      this._cues.push(this._outcome.out ? 'out' : 'not_out');
    } else if (e.type === 'done') {
      this.phase = 'done';
      this._active = false;
      this._done = true;
      const o = this._outcome;
      this.result = { kind: o.kind, out: o.out, umpiresCall: o.umpiresCall, reviewKept: o.reviewKept };
    }
    this._dirty = true;
  }

  update(dt) {
    if (!this._kind) return;
    this._clock += dt;
    if (this._active) {
      this._t += dt * this.speed;
      const ev = this._events;
      this._dirty = false;
      while (this._ev < ev.length && this._t >= ev[this._ev].t) this._fire(ev[this._ev++]);
      // "CHECKING..." ticks (a board redraw only when the dot count changes).
      if (this._dots >= 0) {
        const d = Math.floor(this._t * 2.5) % 3;
        if (d !== this._dots) { this._dots = d; this._dirty = true; }
      }
      if (this._dirty) this._drawBoard();
    }
    if (this._kind === 'lbw') this._animateLbw();
    else if (this._kind === 'caught') this._animateCaught();
    else this._animateThird();
    this._panel.update();
    if (this._screenDirty) { this._screenDirty = false; this._screen.dirty = true; }
    if (this._screen.mesh.visible) this._screen.update();
  }

  // The stump-to-stump strip: only while the ball is being tracked (in with the delivery, out as the
  // decision comes up), never a stripe left painted down the pitch.
  _corridorAt(t, t0) {
    return CORRIDOR * clamp01((t - t0) / 0.6) * (1 - clamp01((t - (this._tDecision ?? Infinity)) / 0.6));
  }

  _animateLbw() {
    const T = LBW_T, t = this._t;
    const pulse = 1 + 0.08 * Math.sin(this._clock * 9);
    this._corridor.material.opacity = this._corridorAt(t, this._tTrack);

    // The delivery, eased so it settles into the pad.
    const u = clamp01((t - this._tTrack) / T.toImpact);
    const d = this._delivery;
    // Slow only on the final approach, with zero velocity on the pad.
    const brake = Math.max(0, (u - 0.75) * 4);
    const s = d.total * (u + 0.25 * brake * brake * (1 - brake));
    const u2 = clamp01((t - this._tProject) / T.project);
    const p = this._projection;
    growTube(d, s, this._head);
    if (u2 > 0) growTube(p, p.total * u2 * u2 * (3 - 2 * u2), this._head);
    this._ball.visible = t >= this._tTrack && !this._tipHidden;
    if (this._ball.visible && (u2 > 0 || u > 0)) this._ball.position.copy(this._head);

    const k = this._markScale * pulse;
    this._pitchMark.visible = this._hasPitch && t >= this._tTrack && s >= this._pitchS;
    if (this._pitchMark.visible) this._pitchMark.scale.set(k, 1, k);
    this._impactMark.visible = u >= 1;
    if (this._impactMark.visible) this._impactMark.scale.setScalar(k);
    this._zone.material.opacity = 0.26 + 0.06 * Math.sin(this._clock * 5);
  }

  // Caught: the delivery draws to the start of the Snicko window, then its
  // tip goes with the camera frame being shown (on to the bat and past it).
  _animateCaught() {
    const t = this._t, d = this._delivery;
    this._corridor.material.opacity = this._corridorAt(t, 0.3);
    const u = clamp01((t - 0.3) / (EDGE_T.start - 0.35));
    let s = this._cPreS * u * (2 - u);
    const tr = this._edge.trace;
    if (this._frameK >= 0 && this._cS && this._cS.length) s = this._cS[Math.min(this._frameK, this._cS.length - 1)];
    growTube(d, s, this._head);
    this._ball.visible = t >= 0.3;
    if (this._ball.visible) this._ball.position.copy(this._head);
    const atBat = this._contactT != null && this._frameK >= 0 && tr.frames[this._frameK] >= this._contactT - tr.frameDt * 0.5;
    this._impactMark.visible = atBat;
    if (atBat) this._impactMark.scale.setScalar(this._markScale * (1 + 0.08 * Math.sin(this._clock * 9)) * 0.7);
  }

  _animateThird() {
    this._crease.material.opacity = 0.7 + 0.28 * Math.sin(this._clock * 8);
    if (this._gap.visible) this._gap.material.opacity = 0.55 + 0.15 * Math.sin(this._clock * 8);
  }

  // Jump straight to the result (a person skips the replay).
  skip() {
    if (!this._active) return;
    const ev = this._events;
    while (this._ev < ev.length) this._fire(ev[this._ev++]);
    // Only the result is announced: no backlog of chimes.
    this._cues = this._cues.filter((c) => c === 'out' || c === 'not_out');
    this._t = ev.length ? ev[ev.length - 1].t : 0;
    this._drawBoard();
    this._screenDirty = true;
    this.update(0);
  }

  // Cues since the last call: 'stinger', 'chime:green|red|amber', 'out',
  // 'not_out', and in the edge checks 'spike' (Snicko on the frame of a bat
  // contact) and 'mark' (Hot Spot's marks come up).
  takeCues() {
    if (this._cues.length === 0) return EMPTY;
    const out = this._cues;
    this._cues = [];
    return out;
  }

  // Take everything out of the scene. `result` stays readable; `done` and
  // `active` go false.
  hide() {
    this._active = false;
    this._done = false;
    this._kind = null;
    this.phase = 'done';
    this.group.visible = false;
    if (this.group.parent) this.group.parent.remove(this.group);
    if (this._built) {
      for (const part of this._lbwParts) part.visible = false;
      for (const part of this._thirdParts) part.visible = false;
      this._screen.mesh.visible = false;
    }
    this._stage = null;
    this._edge = null;
  }

  dispose() {
    this.hide();
    if (!this._built) return;
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    this._panel.tex.dispose();
    this._screen.tex.dispose();
    this._haloTex.dispose();
    this.group.clear();
    this._built = false;
  }
}
