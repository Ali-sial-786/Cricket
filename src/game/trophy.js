// The cup, won: a gold cup on a stand in the middle, your side behind it with their arms up, paper coming down. In the
// headset you take it, in one hand or both, and hold it up; on a monitor it comes up to you. Played by ceremony.js
// (the 'champions' beat). The cup is one mesh (a matcap: gold that turns with it, one texture, no lights); the stand
// uses the materials the ground has already. Both are made at load and drawn only here.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ballShadowMesh } from '../render/shadows.js';
import { SHADOW_X, SHADOW_Z } from '../render/lighting.js';
import { HOLD } from '../render/catchHands.js';

const PI = Math.PI, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), ease = (x) => { const u = clamp(x, 0, 1); return u * u * (3 - 2 * u); };
export const STAND_H = 0.94;         // m: the stand's top
export const AT = 0.74;              // m in front of you it stands
const GRIP = { y: 0.325, x: 0.182 };  // m above its foot, and out from its middle: the handles, for two hands
const STEM_Y = 0.13;                 // ... and the stem, for one
const REACH = 0.3;                   // m from your hand to the cup: it is yours
const MEN = [                        // the side: degrees round the cup from straight behind it, m from it; up: arms up, else clapping
  [-19, 1.9, 1], [20, 1.95, 1], [-47, 2.05, 0], [49, 2.1, 1], [1, 2.8, 1], [-33, 2.9, 1], [34, 2.95, 0], [-76, 2.35, 1], [78, 2.4, 0], [-60, 3.1, 1],
];

// The cup, standing on y = 0: a lathe for foot, stem and bowl, a tube for each handle, a dark wooden base under it.
export function cupGeometry() {
  const V = (L) => L.map(([x, y]) => new THREE.Vector2(x, y));
  const B = 0.055;                   // (the base's height)
  const bowl = new THREE.LatheGeometry(V([[0.001, 0], [0.066, 0], [0.07, 0.008], [0.062, 0.02], [0.032, 0.034], [0.017, 0.054], [0.013, 0.078], [0.021, 0.09], [0.022, 0.097], [0.013, 0.108], [0.017, 0.126], [0.05, 0.15],
    [0.084, 0.186], [0.1, 0.226], [0.107, 0.272], [0.111, 0.33], [0.119, 0.352], [0.121, 0.358], [0.117, 0.362], [0.107, 0.35], [0.1, 0.27], [0.08, 0.2], [0.001, 0.165]]), 40).translate(0, B, 0);
  const handle = (s) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.105, 0.318], [0.137, 0.342], [0.176, 0.328], [0.187, 0.282], [0.168, 0.226], [0.128, 0.196], [0.09, 0.196]].map(([x, y]) => new THREE.Vector3(s * x, y + B, 0))), 26, 0.0085, 8);
  const base = new THREE.CylinderGeometry(0.083, 0.09, B, 36, 1).translate(0, B / 2, 0);
  const parts = [[bowl, [1, 1, 1]], [handle(1), [1, 1, 1]], [handle(-1), [1, 1, 1]], [base, [0.2, 0.11, 0.07]]].map(([g, c]) => {
    const n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set(c, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.deleteAttribute('uv');
    return g;
  });
  return mergeGeometries(parts, false);
}
// Gold as a ball in a bright ground shows it: sky over a dark horizon, the grass under it, a hot highlight.
function goldMatcap() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), v = x.createLinearGradient(0, 4, 0, 124);
  for (const [a, col] of [[0, '#fff3c4'], [0.2, '#ffdf82'], [0.4, '#eab13a'], [0.52, '#8a5a10'], [0.6, '#5f3c08'], [0.7, '#b9831f'], [0.86, '#f2c65a'], [1, '#8d6417']]) v.addColorStop(a, col);
  x.fillStyle = v; x.fillRect(0, 0, 128, 128);
  const h = x.createRadialGradient(44, 34, 2, 44, 34, 34); h.addColorStop(0, 'rgba(255,255,255,1)'); h.addColorStop(0.35, 'rgba(255,250,225,0.75)'); h.addColorStop(1, 'rgba(255,240,190,0)');
  x.fillStyle = h; x.fillRect(0, 0, 128, 128);
  const r = x.createRadialGradient(64, 64, 44, 64, 64, 66); r.addColorStop(0, 'rgba(60,34,0,0)'); r.addColorStop(1, 'rgba(60,34,0,0.75)');
  x.fillStyle = r; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// The stand's cloth: navy, a gold band top and bottom, the cup's name round it.
function standTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const x = c.getContext('2d'), v = x.createLinearGradient(0, 0, 0, 256); v.addColorStop(0, '#16315f'); v.addColorStop(1, '#0b1a36');
  x.fillStyle = v; x.fillRect(0, 0, 512, 256);
  x.fillStyle = '#e8b93c'; x.fillRect(0, 8, 512, 9); x.fillRect(0, 238, 512, 9);
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#ffe9a8';
  for (const cx of [128, 384]) { x.font = '900 40px Inter, sans-serif'; x.fillText('CREASE', cx, 82); x.fillText('CUP', cx, 124); x.fillStyle = '#e8b93c'; for (const s of [-12, 0, 12]) x.fillRect(cx + s - 3, 156, 6, 52); x.fillRect(cx - 18, 150, 36, 6); x.fillStyle = '#ffe9a8'; }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// Where the cup is with your palms at a and b (either null: not on it). -> { x, y, z of its foot, yaw, roll }
export function heldAt(a, b, out = {}) {
  if (a && b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.sqrt(dx * dx + dz * dz) || 1e-3;
    out.x = (a.x + b.x) / 2; out.y = (a.y + b.y) / 2 - GRIP.y; out.z = (a.z + b.z) / 2;
    out.yaw = Math.atan2(-dz, dx); out.roll = clamp(Math.atan2(dy, d), -0.6, 0.6);
  } else { const h = a || b; out.x = h.x; out.y = h.y - STEM_Y; out.z = h.z; out.yaw = null; out.roll = 0; }
  return out;
}

const _q = new THREE.Quaternion(), _z = new THREE.Vector3(0, 0, 1), _y = new THREE.Vector3(0, 1, 0), _p = new THREE.Vector3(), _q2 = new THREE.Quaternion(), _t = {};
export class Trophy {
  constructor(game) {
    this.g = game; this.on = false;
    const S = game.scene, G = this.group = new THREE.Group(); G.name = 'trophy'; G.visible = false;
    this.cup = new THREE.Mesh(cupGeometry(), new THREE.MeshMatcapMaterial({ matcap: goldMatcap(), vertexColors: true, side: THREE.DoubleSide }));
    this.cup.name = 'cup';
    const top = new THREE.CylinderGeometry(0.19, 0.23, STAND_H, 28, 1), uv = top.attributes.uv;
    for (let i = 58; i < uv.count; i++) uv.setXY(i, 0, 0.5);               // (its top is plain cloth: the side's vertices come first, 2 x 29)
    this.stand = new THREE.Mesh(top, new THREE.MeshLambertMaterial({ map: standTexture() }));
    this.stand.name = 'cupStand'; this.stand.position.y = STAND_H / 2;
    this.shadow = ballShadowMesh(); this.shadow.name = 'cupShadow';
    G.add(this.cup, this.stand, this.shadow);
    if (S) S.add(G);
    this.men = [];
    this.run = { grip: [false, false] };            // (your hands close round it: catchHands.js)
    this.palm = [new THREE.Vector3(), new THREE.Vector3()]; this.on1 = [0, 0];       // (each hand closing: 0 .. 1)
  }
  prewarm(r) { if (r && r.initTexture) { r.initTexture(this.cup.material.matcap); r.initTexture(this.stand.material.map); } }

  // Set out at your feet (in the dark): you at (x, z) facing (dx, dz). The side: the field's own figures, in your kit.
  start({ x, z, dx, dz }) {
    const g = this.g, F = g.fieldView, px = x + dx * AT, pz = z + dz * AT;
    this.on = true; this.t = 0; this.held = 0; this.hands = [null, null]; this.up = 0; this.lifted = false;
    this.place = { x: px, z: pz, dx, dz };
    this.group.visible = true;
    this.stand.position.set(px, STAND_H / 2, pz); this.stand.rotation.y = Math.atan2(-dx, -dz) - PI / 2;
    this.at = { x: px, y: STAND_H, z: pz, yaw: Math.atan2(dx, dz) + PI, roll: 0 };
    const L = STAND_H * 0.5, sh = this.shadow; sh.position.set(px + SHADOW_X * L, 0.012, pz + SHADOW_Z * L); sh.scale.set(0.26, 1, 0.26 + L * Math.sqrt(SHADOW_X * SHADOW_X + SHADOW_Z * SHADOW_Z)); sh.material.uniforms.uSoft.value = 0.6;
    this.men.length = 0;
    const back = Math.atan2(dx, dz);
    if (F) MEN.forEach(([deg, d, up], i) => {
      const a = F.actors[i]; if (!a) return;
      const w = back + deg * PI / 180, mx = px + Math.sin(w) * d, mz = pz + Math.cos(w) * d, face = Math.atan2(px - mx, pz - mz);
      a.cut(); a.place(mx, mz, face); a.visible = true; a.foldArms = 0;
      this.men.push({ a, st: { x: mx, z: mz, face, speed: 0, state: up ? 'celebrate' : 'idle', action: null, crouch: false, armsUp: false, huddle: up ? 0 : 2 } });
    });
    this.show();
  }
  stop() {
    if (!this.on) return;
    this.on = false; this.group.visible = false;
    for (const m of this.men) { m.a.visible = false; m.a.foldArms = m.a.keeper ? 0 : 0.25; }
    this.men.length = 0;
  }
  // Your hands near enough to have it: each once its palm has been within REACH of the cup keeps it.
  grab(xr) {
    const I = this.g.input, A = this.at, H = this.hands;
    if (!xr) return;
    [I.left, I.right].forEach((c, i) => {
      const G = c && c.connected && c.seen !== false ? c.gripPose : null;
      if (!G) { H[i] = null; return; }
      const p = this.palm[i].set(HOLD.x, HOLD.y, HOLD.z).applyQuaternion(_q.set(G.q.x, G.q.y, G.q.z, G.q.w));
      p.x += G.p.x; p.y += G.p.y; p.z += G.p.z;
      const dx = p.x - A.x, dz = p.z - A.z, dy = p.y - (A.y + 0.22), d = Math.sqrt(dx * dx + dz * dz + dy * dy), had = !!H[i];
      H[i] = d < (had ? REACH * 2 : REACH) ? p : null;
      if (H[i] && !had && c.pulse) c.pulse(0.5, 40);
    });
  }
  // onUp(): it has gone up over your head for the first time.
  update(dt, ctx, onUp) {
    if (!this.on) return;
    const g = this.g, e = g.eye && g.eye.p, xr = !!(g.input && g.input.xr), A = this.at, P = this.place;
    this.t += dt;
    for (let i = 0; i < this.men.length; i++) { const m = this.men[i]; m.a.update(Math.max(dt, 1e-4), m.st, ctx); }
    this.grab(xr);
    const [a, b] = this.hands; this.run.grip[0] = !!a; this.run.grip[1] = !!b;
    let to = null, k = 1 - Math.exp(-dt * 22);
    if (a || b) { to = heldAt(a, b, _t); this.held = Math.min(1, this.held + dt * 5); k = Math.max(k, this.held); }
    else if (!xr && e && this.t > 1.5) {
      // (a monitor: up off the stand to in front of you, turning slowly)
      const u = ease((this.t - 1.5) / 1.6);
      _t.x = P.x + P.dx * 0.12; _t.z = P.z + P.dz * 0.12; _t.y = STAND_H + (e.y + 0.02 - 0.28 - STAND_H) * u; _t.yaw = Math.atan2(P.dx, P.dz) + PI + 0.9 * Math.sin((this.t - 1.5) * 0.7) * u; _t.roll = 0; to = _t; k = 1;
    } else if (xr && Math.abs(A.y - STAND_H) + Math.abs(A.x - P.x) + Math.abs(A.z - P.z) + Math.abs(A.roll) > 1e-3) {
      // (let go: back down on the stand, or it would hang in the air)
      this.held = Math.max(0, this.held - dt * 2); _t.x = P.x; _t.z = P.z; _t.y = STAND_H; _t.yaw = A.yaw; _t.roll = 0; to = _t; k = 1 - Math.exp(-dt * 6);
    }
    if (to) {
      A.x += (to.x - A.x) * k; A.y += (to.y - A.y) * k; A.z += (to.z - A.z) * k; A.roll += (to.roll - A.roll) * k;
      if (to.yaw != null) { let d = to.yaw - A.yaw; d -= 2 * PI * Math.round(d / (2 * PI)); if (xr && a && b) { this.flip = Math.abs(d) > PI / 2; if (this.flip) d -= PI * Math.sign(d); } A.yaw += d * k; }       // (either way round: it has two handles)
    }
    if (!this.lifted && e && A.y + 0.3 > e.y + (xr ? 0.06 : -0.06)) { this.lifted = true; if (onUp) onUp(); }
    this.show();
    // (each hand on it closes round its handle -- a lone one round the stem -- where the cup is now)
    if (xr && g.catchHands) {
      const two = !!(a && b), Q = _q.copy(this.cup.quaternion);
      if (two && this.flip) { Q.multiply(_q2.setFromAxisAngle(_y, PI)); }
      if (!two && e) { Q.setFromAxisAngle(_y, Math.atan2(e.x - A.x, e.z - A.z)); }        // (one hand: from where you are)
      for (let i = 0; i < 2; i++) {
        const k1 = this.on1[i] = clamp(this.on1[i] + (this.hands[i] ? dt / 0.14 : -1), 0, 1);
        if (k1 <= 0) continue;
        _p.set(two ? (i ? GRIP.x : -GRIP.x) : 0, two ? GRIP.y : STEM_Y, 0).applyQuaternion(two ? Q : this.cup.quaternion).add(this.cup.position);
        g.catchHands.grip(i, _p, Q, ease(k1), g.input.headPose);
      }
    }
  }
  show() { const A = this.at, m = this.cup; m.position.set(A.x, A.y, A.z); m.quaternion.setFromAxisAngle(_y, A.yaw).multiply(_q.setFromAxisAngle(_z, A.roll)); }
}
