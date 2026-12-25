// The marks of a challenge (game/challenges.js): a gate out in the field -- a lit lane on the grass from your feet to two posts
// with a bar -- and the mat you bowl at, with a stick at each of its corners. A geometry each, one material: whichever is up is
// one draw, and it is lit up for a moment with what came of the ball.
import * as THREE from 'three';
import { GATE, MAT } from '../game/challenges.js';

const DEG = Math.PI / 180;
const TINT = new THREE.Color('#ffd34d'), FLASH = ['#ff6b5e', '#cfe3f5', '#ffd34d', '#5dff7a'].map((c) => new THREE.Color(c));       // (by the ball's mark: nothing .. the best)
const FLASH_SECS = 1.5, FLASH_UP = 3.2;        // how long it is lit, and how much stronger everything is as it begins
const GROUND = 0.016;                          // m: above the grass and the pitch (both drawn with a bias toward the eye: so is this)
const LANE_FROM = 2.6;                         // m from where you meet the ball

// Triangles with a colour and an alpha at each corner.
class Shape {
  constructor() { this.p = []; this.c = []; }
  tri(a, b, c) { for (const v of [a, b, c]) { this.p.push(v[0], v[1], v[2]); this.c.push(1, 1, 1, v[3]); } return this; }
  // (corners in order round it: [x, y, z, alpha])
  quad(a, b, c, d) { return this.tri(a, b, c).tri(a, c, d); }
  box(x, z, w, h, a0, a1, y = 0) {
    const s = [[-w, -w], [w, -w], [w, w], [-w, w]];
    for (let i = 0; i < 4; i++) { const [ax, az] = s[i], [bx, bz] = s[(i + 1) % 4]; this.quad([x + ax, y, z + az, a0], [x + bx, y, z + bz, a0], [x + bx, y + h, z + bz, a1], [x + ax, y + h, z + az, a1]); }
    return this.quad(...s.map(([ax, az]) => [x + ax, y + h, z + az, a1]));
  }
  mesh(mat, order) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.c), 4));
    const m = new THREE.Mesh(g, mat);
    m.renderOrder = order; m.visible = false; m.matrixAutoUpdate = false;
    return m;
  }
}

// The gate and its lane, as for a ball straight back past the bowler (-z), about the place you meet the ball. half: how wide it is
// to either side, degrees (a lesson's lane is as wide as its shot asks for: lessons.js).
function gateShape(half = GATE.half) {
  const S = new Shape(), H = half * DEG, R = GATE.r, N = 10;
  const at = (r, a, alpha, y = GROUND) => [Math.sin(a) * r, y, -Math.cos(a) * r, alpha];
  // The lane: faint at your feet, more and more of it toward the gate; a line along each side.
  const rs = [LANE_FROM, 7, 14, 22, R], fill = (r) => 0.05 + 0.2 * (r / R), edge = (r) => (r <= LANE_FROM ? 0 : 0.75);
  for (let k = 1; k < rs.length; k++) {
    const r0 = rs[k - 1], r1 = rs[k];
    for (let i = 0; i < 6; i++) { const a = -H + 2 * H * i / 6, b = -H + 2 * H * (i + 1) / 6; S.quad(at(r0, a, fill(r0)), at(r0, b, fill(r0)), at(r1, b, fill(r1)), at(r1, a, fill(r1))); }
    for (const s of [-1, 1]) { const w = 0.012; S.quad(at(r0, s * H, edge(r0), GROUND + 0.004), at(r0, s * (H + w), edge(r0), GROUND + 0.004), at(r1, s * (H + w), edge(r1), GROUND + 0.004), at(r1, s * H, edge(r1), GROUND + 0.004)); }
  }
  // Arrows along it, each as large to the eye as the one before (further off they are longer: seen from low down).
  for (let r = 4.4; r < R - 4; r *= 1.42) {
    const w = Math.min(H, GATE.half * DEG) * 0.42, d = 0.16 * r * Math.min(2.2, r / 6), t = 0.45 * d, y = GROUND + 0.008, al = 0.7;
    for (const s of [-1, 1]) S.quad(at(r + d, 0, al, y), at(r + d + t, 0, al, y), at(r + t, s * w, al, y), at(r, s * w, al, y));
  }
  // The posts and the bar, along the circle; the faint sheet between them.
  for (const s of [-1, 1]) S.box(Math.sin(s * H) * R, -Math.cos(H) * R, 0.1, GATE.bar + 0.1, 0.95, 0.95);
  for (let i = 0; i < N; i++) {
    const a = -H + 2 * H * i / N, b = -H + 2 * H * (i + 1) / N, y = GATE.bar, h = 0.16;
    S.quad(at(R, a, 0.95, y - h / 2), at(R, b, 0.95, y - h / 2), at(R, b, 0.95, y + h / 2), at(R, a, 0.95, y + h / 2));
    S.quad(at(R, a, 0.26, 0), at(R, b, 0.26, 0), at(R, b, 0.06, y), at(R, a, 0.06, y));
  }
  return S;
}

// The mat, about its middle: what is worth 10, round it what is worth 5.
function matShape() {
  const S = new Shape(), [w, l] = MAT.half, W = w * MAT.round, L = l * MAT.round, y = GROUND;
  const rect = (a, b, al, up = 0) => S.quad([-a, y + up, -b, al], [a, y + up, -b, al], [a, y + up, b, al], [-a, y + up, b, al]);
  const frame = (a, b, t, tl, al, up) => { for (const s of [-1, 1]) { S.quad([s * a, y + up, -b, al], [s * (a - t), y + up, -b, al], [s * (a - t), y + up, b, al], [s * a, y + up, b, al]); S.quad([-a, y + up, s * b, al], [a, y + up, s * b, al], [a, y + up, s * (b - tl), al], [-a, y + up, s * (b - tl), al]); } };
  rect(W, L, 0.16); rect(w, l, 0.42, 0.003);
  frame(W, L, 0.03, 0.07, 0.7, 0.006); frame(w, l, 0.045, 0.12, 0.95, 0.006);
  // (from the top of your run the mat is a sliver: its corners stand up)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) S.box(sx * w, sz * l, 0.022, 0.34, 0.95, 0.75, 0);
  return S;
}

export class ChallengeMarks {
  constructor(scene) {
    this.mat3 = new THREE.MeshBasicMaterial({ color: TINT.clone(), vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    this.gateMesh = gateShape().mesh(this.mat3, 2);
    this.matMesh = matShape().mesh(this.mat3, 2);
    this.gateMesh.name = 'challengeGate'; this.matMesh.name = 'challengeMat';
    scene.add(this.gateMesh, this.matMesh);
    this.lit = 0; this.mark = 0; this.half = GATE.half;
  }
  // The gate of the next ball (challenges.js GATES; with a half of its own: a lesson's lane), or null: none.
  gate(g) {
    this.rest(); this.matMesh.visible = false; this.gateMesh.visible = !!g;
    if (!g) return;
    const half = g.half || GATE.half, at = this.gateMesh.geometry.attributes.position;
    if (half !== this.half) { this.half = half; at.array.set(gateShape(half).p); at.needsUpdate = true; }
    this.gateMesh.position.set(GATE.x, 0, GATE.z); this.gateMesh.rotation.y = -g.off * DEG; this.gateMesh.updateMatrix();
  }
  // The mat, its middle at x, z on the pitch.
  mat(x, z) {
    this.rest(); this.gateMesh.visible = false; this.matMesh.visible = true;
    this.matMesh.position.set(x, 0, z); this.matMesh.updateMatrix();
  }
  // What came of the ball: 0 nothing .. 3 as good as it gets.
  light(mark) { this.lit = 1; this.mark = Math.max(0, Math.min(3, mark | 0)); }
  rest() { this.lit = 0; this.mat3.color.copy(TINT); this.mat3.opacity = 1; }
  clear() { this.rest(); this.gateMesh.visible = this.matMesh.visible = false; }
  update(dt) {
    if (!(this.lit > 0)) return;
    this.lit = Math.max(0, this.lit - dt / FLASH_SECS);
    // (the opacity multiplies every corner's own: the sheet and the lane light up, the posts have nowhere to go)
    const k = this.lit * this.lit * (3 - 2 * this.lit);
    this.mat3.color.lerpColors(TINT, FLASH[this.mark], Math.min(1, k * 1.6));
    this.mat3.opacity = 1 + (FLASH_UP - 1) * k * (this.mark ? 1 : 0.3);
  }
}
