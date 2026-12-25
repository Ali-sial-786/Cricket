// The edges of your view go soft and dark while the game carries you over the ground (running to a catch): what streams by out there is
// what turns stomachs. As dark as you go fast, clear the moment you stand; a ring round the view, so that its middle -- where you look, and
// where the ball is -- costs the headset nothing. (How dark is told at the ring's corners and spread between them: no picture is looked up for
// each of the headset's pixels, and there are millions of them out there.)
import * as THREE from 'three';

// Half angles of the view (rad): clear out to `from`, as dark as it gets at `full`, and on to `to`; how dark at most; the pace (m/s, as you see
// it) it starts at, and is all there; s to come and go.
export const TUNNEL = { from: 0.52, full: 0.88, to: 1.17, most: 0.6, slow: 1.2, fast: 5.5, ease: 0.18 };
const SOFT = [0, 0.12, 0.4, 0.75, 1], ROUND = 48;       // from `from` to `full`: how much of it

export class Tunnel {
  constructor(scene) {
    this.dark = { value: 1e-9 };
    this.mesh = new THREE.Mesh(ring(), new THREE.ShaderMaterial({
      uniforms: { uDark: this.dark },
      vertexShader: 'attribute float shade; varying float vShade; void main() { vShade = shade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uDark; varying float vShade; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, uDark * vShade); }',
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.mesh.renderOrder = 20; this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.k = 1e-9;
    scene.add(this.mesh);
  }
  // speed: how fast you are carried just now (m/s, as you see it); 0 on a monitor.
  update(eye, dt, speed) {
    const T = TUNNEL, want = Math.max(0, Math.min(1, (speed - T.slow) / (T.fast - T.slow))) * T.most, m = this.mesh;
    this.k += (want - this.k) * Math.min(1, dt / T.ease);
    m.visible = this.k > 0.01;
    if (!m.visible) { if (want === 0) this.k = 1e-9; return; }
    this.dark.value = this.k;
    m.position.copy(eye.p); m.quaternion.copy(eye.q);
  }
  hide() { this.k = 1e-9; this.mesh.visible = false; }
}

// The ring, a metre in front of you: both eyes see one.
function ring() {
  const T = TUNNEL, r0 = Math.tan(T.from), r1 = Math.tan(T.full), at = [...SOFT.map((k, i) => [r0 + (r1 - r0) * i / (SOFT.length - 1), k]), [Math.tan(T.to), 1]];
  const pos = [], shade = [], index = [], n = ROUND + 1;
  at.forEach(([r, k], i) => {
    for (let j = 0; j < n; j++) {
      const a = 2 * Math.PI * j / ROUND;
      pos.push(r * Math.cos(a), r * Math.sin(a), -1); shade.push(k);
      if (i && j) { const o = i * n + j; index.push(o - n - 1, o - 1, o, o - n - 1, o, o - n); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1)); g.setIndex(index);
  return g;
}
