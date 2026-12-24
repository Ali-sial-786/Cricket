// On a monitor, from any camera but your own eyes, the board and the field map are in the picture's corners (ui.js deskPlace):
// all of them in the picture and off each other whatever its shape, and big enough to read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
let THREE = null, UI = null;
try { THREE = await import('three'); ({ UI } = await import('../src/ui/ui.js')); } catch { /* (no three here) */ }
const skip = !UI;

test('the board and the field map: in the picture, off each other and off the middle of it, from any camera, in any window', { skip }, () => {
  const views = [[[0.7, 3.3, 7.2], [0, 0.9, -12]], [[6.5, 1.6, -1.6], [-0.2, 0.9, -1.4]], [[1.1, 2.5, -23.6], [0, 0.8, -2]], [[0, 55, -10], [0, 0, -10.01]]];
  for (const aspect of [16 / 9, 21 / 9, 4 / 3, 1, 0.6]) for (const [at, to] of views) {
    const cam = new THREE.PerspectiveCamera(70, aspect, 0.05, 400); cam.position.set(...at); cam.lookAt(...to); cam.updateMatrixWorld(true);
    let map = null;
    const hud = { w: 1.3, h: 1.05, mesh: new THREE.Object3D() }, fm = { w: 0.62, h: 0.72 };
    UI.prototype.deskPlace.call({ hud, fieldMap: { panel: fm, place: (end, oz, d) => { map = d; assert.equal(end, 'batting'); } } }, cam, 'batting');
    const box = (p, q, s, w, h) => {
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new THREE.Vector3(x * w * s / 2, y * h * s / 2, 0).applyQuaternion(q).add(p).project(cam));
      const X = c.map((v) => v.x), Y = c.map((v) => v.y); return { x0: Math.min(...X), x1: Math.max(...X), y0: Math.min(...Y), y1: Math.max(...Y) };
    };
    const B = box(hud.mesh.position, hud.mesh.quaternion, hud.mesh.scale.x, hud.w, hud.h), M = box(map.p, map.q, map.s, fm.w, fm.h), name = `aspect ${aspect.toFixed(2)} from ${at}`;
    for (const b of [B, M]) assert.ok(b.x0 > -1 && b.x1 < 1 && b.y0 > -1 && b.y1 < 1, `inside: ${name}`);
    assert.ok(M.x1 < B.x0, `side by side: ${name}`);
    assert.ok(B.x0 > 0 && B.y0 > 0.1, `clear of the pitch in the middle: ${name}`);
    // (38 px of the board's 630: at 720 lines, 14 px or more in an ordinary window)
    if (aspect >= 4 / 3) assert.ok((B.y1 - B.y0) / 2 * 720 * 38 / 630 > 13, `readable: ${name}`);
  }
});
