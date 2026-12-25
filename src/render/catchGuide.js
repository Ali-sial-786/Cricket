// The way to a catch you are running to, while your eyes are on the ball: low in your view, wherever you look, an arrow (up: straight ahead of
// you) and how many metres it still is; a green tick once you are under it; DIVE! when it will take one. The ring on the grass shows the
// spot itself (ballFinder.js) -- but you are looking up. Two cards from one picture, nothing made per frame. (game.updateBallFinder)
import * as THREE from 'three';
import { font } from '../ui/theme.js';
import { MIRROR, onMirror } from '../game/hands.js';

const D = 1.6, DEG = Math.PI / 180;                 // m from your eyes
const UNDER = 7;                                    // degrees further down while the call is up (it is slower than your head, and so lower than its place as you look up)
const W = 1024, H = 512, MOST = 32;
// In the picture (px): x, y, w, h.
const CELL = { arrow: [0, 256, 128, 128], tick: [128, 256, 128, 128], dive: [256, 256, 384, 128] };
const metres = (n) => [(n - 1) % 8 * 128, Math.floor((n - 1) / 8) * 64, 128, 64];
const AMBER = '#ffc531', GREEN = '#6dff8e', HOT = '#ff8a3c', INK = 'rgba(8,12,18,0.85)';

export class CatchGuide {
  constructor(scene) {
    const map = picture(), mat = () => new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    this.root = new THREE.Group(); this.root.visible = false;
    this.sign = card(mat()); this.word = card(mat());
    this.root.add(this.sign, this.word);
    this.shown = 1e-9; this.swell = 1e-9; this.was = ''; this.t = 0.5; this.low = 1e-9;
    scene.add(this.root);
    onMirror(() => { this.was = ''; this.word.n = 0; });
  }
  hide() { this.root.visible = false; this.shown = 1e-9; this.was = ''; }
  fade(dt, eye) { this.update(dt, eye, this.sign.rotation.z, this.word.n, this.was === 'tick', this.was === 'dive', 0, this.low > 0.5); }      // (as it was, going)

  // rel: which way it is from straight ahead of you (rad, + to the left); m: how far still; under: you are there; dive: it wants a dive; alpha: how much of
  // it is shown (0: nothing); told: the call is up as well, in the same part of your view -- this goes under it; eye: { p, q }.
  update(dt, eye, rel, m, under, dive, alpha, told = false) {
    this.t += dt;
    this.shown += (alpha - this.shown) * Math.min(1, dt * 9);
    if (this.shown < 0.02) { this.root.visible = false; this.low = told ? 1 : 1e-9; return; }
    this.low += ((told ? 1 : 0) - this.low) * Math.min(1, dt * 6);
    const what = dive ? 'dive' : under ? 'tick' : 'arrow', S = this.sign, T = this.word, R = this.root, down = UNDER * this.low;
    if (what !== this.was) { this.was = what; this.swell = 1; cell(S, CELL[what]); }
    this.swell = Math.max(0, this.swell - dt * 4);
    const big = 1 + 0.35 * this.swell * this.swell;
    if (what === 'dive') { put(S, -17 - down, 0.42, 0.14); S.scale.multiplyScalar(big * (1 + 0.07 * Math.sin(this.t * 16))); S.rotation.z = 0; }
    else { put(S, -20.5 - down, 0.15, 0.15); S.scale.multiplyScalar(big); S.rotation.z = under ? 0 : rel; }
    S.material.opacity = this.shown;
    T.visible = what === 'arrow';
    if (T.visible) {
      const n = Math.max(1, Math.min(MOST, Math.round(m)));
      if (n !== T.n) { T.n = n; cell(T, metres(n)); }
      put(T, -25.5 - down, 0.2, 0.1); T.material.opacity = this.shown;
    }
    R.position.copy(eye.p); R.quaternion.copy(eye.q); R.visible = true;
  }
}

function card(mat) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  m.geometry.attributes.uv.setUsage(THREE.DynamicDrawUsage);
  m.renderOrder = 32; m.frustumCulled = false; m.n = 0;
  return m;
}
// That part of the picture on the card (its corners: top left, top right, bottom left, bottom right); for a left-hander, whose game is seen in
// a mirror, the other way round, to read right.
function cell(m, [x, y, w, h]) {
  const a = m.geometry.attributes.uv, l = MIRROR.on, x0 = (l ? x + w : x) / W, x1 = (l ? x : x + w) / W, y0 = 1 - y / H, y1 = 1 - (y + h) / H;
  a.setXY(0, x0, y0); a.setXY(1, x1, y0); a.setXY(2, x0, y1); a.setXY(3, x1, y1); a.needsUpdate = true;
}
// So many degrees up from the middle of your view, w x h m.
function put(m, up, w, h) { m.position.set(0, Math.tan(up * DEG) * D, -D); m.scale.set(w, h, 1); }

function picture() {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = x.lineCap = 'round';
  // (a dark edge all round: read against the sky, the stands and the grass alike)
  const write = (s, cx, cy, px, col) => {
    x.font = font(800, px); x.fillStyle = INK;
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; x.fillText(s, cx + Math.cos(a) * px * 0.075, cy + Math.sin(a) * px * 0.075); }
    x.fillStyle = col; x.fillText(s, cx, cy);
  };
  for (let n = 1; n <= MOST; n++) { const [a, b] = metres(n); write(`${n} m`, a + 64, b + 34, 44, '#ffffff'); }
  const line = (pts, col, w) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); };
  const [ax, ay] = CELL.arrow, up = [[ax + 26, ay + 66], [ax + 64, ay + 24], [ax + 102, ay + 66]], up2 = up.map(([a, b]) => [a, b + 36]);
  line(up, INK, 28); line(up2, INK, 28); line(up2, 'rgba(255,197,49,0.6)', 14); line(up, AMBER, 16);
  const [tx, ty] = CELL.tick, ok = [[tx + 26, ty + 68], [tx + 54, ty + 94], [tx + 104, ty + 32]];
  line(ok, INK, 32); line(ok, GREEN, 19);
  const [dx, dy, dw, dh] = CELL.dive; write('DIVE!', dx + dw / 2, dy + dh / 2 + 4, 104, HOT);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
