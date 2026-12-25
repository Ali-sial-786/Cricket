// What the grass shows of your own room while you play in the headset: how far your play area goes, the roomiest spot in it (or the spot
// your place is on, where the headset tells of no area), and -- while your place is being put right -- an arrow from your feet the way
// the pitch will go (game/yourPlace.js). All of it is told in your room, a child of the rig: your room goes over the ground with you.
import * as THREE from 'three';
import { buildRingMarker } from './objects.js';

const YELLOW = 0xffd34d;
const LINE = 0.035, GLOW = 0.3;            // m: the edge's bright line, and the light inside it that fades toward you
const ARROW = { wide: 0.72, near: 0.55, far: 6, bar: [1.5, 0.05] };       // m: from your feet out (looking level you see the end of it), and the line you stand at

const flat = (o) => Object.assign(o, { transparent: true, depthWrite: false, toneMapped: false,
  polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });      // (over the pitch and the turf's shadows, which lean toward the eye: objects.js)

// The arrow's picture: chevrons that get stronger the further out, a head at the end; its bottom rows solid, for the line at your feet.
function arrowTexture() {
  const W = 128, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#fff'; g.fillRect(0, H - 12, W, 12);
  const chevron = (y, h, t, a) => {
    g.globalAlpha = a; g.beginPath();
    g.moveTo(8, y + h); g.lineTo(W / 2, y); g.lineTo(W - 8, y + h); g.lineTo(W - 8, y + h + t); g.lineTo(W / 2, y + t); g.lineTo(8, y + h + t); g.closePath(); g.fill();
  };
  for (let k = 0; k < 5; k++) chevron(H - 100 - k * 70, 34, 26, 0.35 + 0.1 * k);
  g.globalAlpha = 1; g.beginPath(); g.moveTo(2, 118); g.lineTo(W / 2, 14); g.lineTo(W - 2, 118); g.lineTo(W / 2, 92); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function buildArrow() {
  const A = ARROW, L = A.far - A.near, g = new THREE.BufferGeometry(), p = [], uv = [], ix = [];
  const quad = (x, z0, z1, v0, v1) => {
    const n = p.length / 3;
    p.push(-x, 0, z0, x, 0, z0, x, 0, z1, -x, 0, z1); uv.push(0, v0, 1, v0, 1, v1, 0, v1); ix.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  quad(A.wide / 2, -A.near, -A.near - L, 14 / 512, 1);
  quad(A.bar[0] / 2, -A.near + 0.12 + A.bar[1], -A.near + 0.12, 3 / 512, 8 / 512);
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
  return new THREE.Mesh(g, flat(new THREE.MeshBasicMaterial({ map: arrowTexture(), color: YELLOW, side: THREE.DoubleSide })));
}

// The edge of a play area ([{ x, z }, …], m): a line along it, and light inside it that fades out. Three points for each of its corners.
export function edgeGeometry(poly) {
  const n = poly.length, p = new Float32Array(n * 9), c = new Float32Array(n * 12), ix = new Uint16Array(n * 12);
  let area = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) area += poly[j].x * poly[i].z - poly[i].x * poly[j].z;
  const s = area > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const a = poly[(i + n - 1) % n], b = poly[i], d = poly[(i + 1) % n];
    const e = (u, v) => { const x = v.x - u.x, z = v.z - u.z, l = Math.sqrt(x * x + z * z) || 1; return [-z / l * s, x / l * s]; };      // (into the area)
    const [ax, az] = e(a, b), [bx, bz] = e(b, d), l2 = (ax + bx) ** 2 + (az + bz) ** 2, k = l2 > 0.25 ? 2 / l2 : 1;      // (mitred; a very sharp corner is not drawn out)
    const mx = (ax + bx) * k, mz = (az + bz) * k;
    [0, LINE, GLOW].forEach((w, q) => { const o = (i * 3 + q) * 3; p[o] = b.x + mx * w; p[o + 2] = b.z + mz * w; const f = (i * 3 + q) * 4; c[f] = c[f + 1] = c[f + 2] = 1; c[f + 3] = [0.95, 0.42, 0][q]; });
    const o = i * 3, t = ((i + 1) % n) * 3, f = i * 12;
    ix.set([o, t, o + 1, o + 1, t, t + 1, o + 1, t + 1, o + 2, o + 2, t + 1, t + 2], f);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 4)); g.setIndex(new THREE.BufferAttribute(ix, 1));
  return g;
}

export class RoomMarks {
  constructor(rig) {
    this.ring = buildRingMarker(YELLOW, 0.3);
    this.edge = new THREE.Mesh(edgeGeometry([{ x: -1, z: -1 }, { x: 1, z: -1 }, { x: 1, z: 1 }, { x: -1, z: 1 }]), flat(new THREE.MeshBasicMaterial({ color: YELLOW, vertexColors: true, side: THREE.DoubleSide, opacity: 0 })));
    this.arrow = buildArrow();
    this.ring.name = 'room-spot'; this.edge.name = 'room-edge'; this.arrow.name = 'room-way';
    this.edge.renderOrder = 2; this.arrow.renderOrder = 41;      // (the arrow over the darkened ground: ViewFade, 40)
    for (const o of [this.ring, this.edge, this.arrow]) { o.visible = false; o.frustumCulled = false; rig.add(o); }
    this.of = null; this.edgeA = 1e-9; this.arrowA = 1e-9; this.yaw = 1e-9;
  }
  // y: m the grass is under the rig's floor. ring: a spot { x, z } or null. area: { poly } or null, and is its edge to be seen? way: null, or
  // { x, z, yaw, k } -- where you stand, which way, and how far the hold has got (0..1).
  update(dt, y, ring, area, edge, way) {
    const R = this.ring, E = this.edge, W = this.arrow;
    R.visible = !!ring;
    if (ring) R.position.set(ring.x, y + 0.005, ring.z);
    if (area && area !== this.of) { this.of = area; E.geometry.dispose(); E.geometry = edgeGeometry(area.poly); }
    this.edgeA += ((edge && area ? 1 : 0) - this.edgeA) * Math.min(1, dt * (edge ? 8 : 3));
    E.visible = this.edgeA > 0.01 && !!area;
    if (E.visible) { E.material.opacity = 0.8 * this.edgeA; E.position.y = y + 0.012; }
    this.arrowA += ((way ? 1 : 0) - this.arrowA) * Math.min(1, dt * 12);
    W.visible = this.arrowA > 0.02;
    if (way) {
      let d = way.yaw - this.yaw; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
      this.yaw += this.arrowA < 0.25 ? d : d * Math.min(1, dt * 18);          // (a tremor of the head is not the arrow's)
      W.position.set(way.x, y + 0.014, way.z); W.rotation.set(0, this.yaw, 0); W.scale.set(1, 1, 0.3 + 0.7 * way.k);
    }
    if (W.visible) W.material.opacity = 0.95 * this.arrowA;
  }
  hide() { this.ring.visible = this.edge.visible = this.arrow.visible = false; this.edgeA = this.arrowA = 0; }
}
