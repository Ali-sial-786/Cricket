// The edges of your view go soft and dark while the game carries you over the ground (running to a catch): what streams by out there is
// what turns stomachs. As dark as you go fast, clear the moment you stand; a ring round the view, so that its middle -- where you look, and
// where the ball is -- costs the headset nothing.
import * as THREE from 'three';

// Half angles of the view (rad): clear out to `from`, as dark as it gets at `full`, and on to `to`; how dark at most; the pace (m/s, as you see
// it) it starts at, and is all there; s to come and go.
export const TUNNEL = { from: 0.52, full: 0.88, to: 1.17, most: 0.6, slow: 1.2, fast: 5.5, ease: 0.18 };

export class Tunnel {
  constructor(scene) {
    const T = TUNNEL, r0 = Math.tan(T.from), r1 = Math.tan(T.to);
    this.mesh = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 48, 1), new THREE.MeshBasicMaterial({ map: shade(r0 / r1, Math.tan(T.full) / r1), transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }));
    this.mesh.geometry.translate(0, 0, -1);        // (a metre off: both eyes see one ring)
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
    m.material.opacity = this.k;
    m.position.copy(eye.p); m.quaternion.copy(eye.q);
  }
  hide() { this.k = 1e-9; this.mesh.visible = false; }
}

function shade(a, b) {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(a, 'rgba(0,0,0,0)');
  g.addColorStop(a + (b - a) * 0.5, 'rgba(0,0,0,0.42)'); g.addColorStop(b, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,1)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(c);
}
