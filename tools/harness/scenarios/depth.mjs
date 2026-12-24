// Surfaces too close together for the depth buffer: they flicker into each other when your head moves by a hair.
// The same picture is drawn twice from each place, the second time with the near plane much further out (a hundred
// times the depth precision): the geometry covers the very same samples, so every pixel that differs is two
// surfaces fighting. Places: your own (both creases, looking round), the field's, the TV cameras' and fly-overs'.
//   [VIEWS=bat,tvo,…] [TIME=day|night] [CROWD=0] [AT=x,y,z,lx,ly,lz FOV=12] node tools/harness/run.mjs tools/harness/scenarios/depth.mjs <out>
// -> <out>/<view>.png with the fighting pixels in red over the darkened picture (only where there are any)
import fs from 'node:fs';
import path from 'node:path';
export const width = +(process.env.W || 1400), height = +(process.env.H || 788);
const V = {
  bat: [0.1, 1.62, 1, 0, 1.2, -20], batL: [0, 1.62, 0.5, -40, 1, -10], batR: [0, 1.62, 0.5, 40, 1, -20], batB: [0.2, 1.62, 0.5, 6, 2, 60], batBL: [0, 1.6, 0.5, -40, 6, 40], batBR: [0, 1.6, 0.5, 40, 6, 40],
  bowl: [0.6, 1.7, -24, 0, 0.8, 0], bowlB: [0.6, 1.7, -24, 0, 4, -80], bowlL: [0.6, 1.7, -24, -60, 4, -30], bowlR: [0.6, 1.7, -24, 60, 4, -30],
  deepO: [58, 1.7, -10, 0, 1, -10], deepL: [-58, 1.7, -10, 0, 1, -10], deepS: [10, 1.7, 45, 0, 4, -40], deepN: [-10, 1.7, -65, 0, 4, 40],
  tvo: [92, 24, -10, 0, 0, -10], tvl: [-92, 24, -10, 0, 0, -10], tvn: [4, 21, -108, 0, 0, 0], tvs: [-5, 22, 88, 0, 0, -20], high: [0, 20, 60, 0, 0, -40], fly: [30, 34, 60, 0, 0, -30], flyB: [-40, 30, -70, 10, 0, 20],
  cor: [62, 9, 48, -10, 2, -30], cob: [-60, 9, -66, 10, 2, 10], top: [10, 60, -8, 0, 0, -10],
};
export default async function ({ page, log, errors, shot, outDir }) {
  if (process.env.AT) V.at = process.env.AT.split(',').map(Number);
  const views = (process.env.VIEWS || (V.at ? 'at' : Object.keys(V).join(','))).split(','), time = process.env.TIME || 'day';
  await page.evaluate(async ({ time, crowd }) => {
    const g = window.__game; g.perf.force('ultra'); Object.assign(g.settings, { ceremonies: 'off', time, pitch: 'balanced', view: 'eyes' });
    await window.__seed(3); g.startSession('chase'); if (g.ui.menuOpen) g.ui.closeMenu(); window.__step(40);
    // (the people are closer to one another and to things than this can judge: they are looked at one by one)
    const hide = []; g.scene.traverse((o) => { if (o.isMesh && (o.isSkinnedMesh || o.userData.humanoid)) hide.push(o); });
    for (const o of hide) o.visible = false;
    if (g.ui.hud) g.ui.hud.mesh.visible = false;
    if (!crowd) g.env.crowd.visible = false;
  }, { time, crowd: process.env.CROWD !== '0' });
  let all = 0;
  for (const v of views) {
    const r = await page.evaluate(async ({ c, W, H, FOV }) => {
      const g = window.__game, r = g.renderer, THREE = await import('three'), NEAR = g.camera.near, cam = new THREE.PerspectiveCamera(FOV, W / H, NEAR, 700);
      cam.position.set(c[0], c[1], c[2]); cam.lookAt(c[3], c[4], c[5]); cam.updateMatrixWorld(true);
      const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4, colorSpace: THREE.SRGBColorSpace }), A = new Uint8Array(W * H * 4), B = new Uint8Array(W * H * 4);
      const draw = (near, buf) => { cam.near = near; cam.updateProjectionMatrix(); r.setRenderTarget(rt); r.clear(); r.render(g.scene, cam); r.readRenderTargetPixels(rt, 0, 0, W, H, buf); r.setRenderTarget(null); };
      draw(NEAR, A); draw(c[1] < 5 ? 0.4 : 3, B);
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d'), I = x.createImageData(W, H), D = I.data; let n = 0; const bl = new Map();
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const k = (j * W + i) * 4, o = ((H - 1 - j) * W + i) * 4, d = Math.max(Math.abs(A[k] - B[k]), Math.abs(A[k + 1] - B[k + 1]), Math.abs(A[k + 2] - B[k + 2]));
        const bad = d > 8; if (bad) { n++; const b = `${Math.floor(i / 50) * 50},${Math.floor((H - 1 - j) / 50) * 50}`; bl.set(b, (bl.get(b) || 0) + 1); }
        D[o] = bad ? 255 : A[k] * 0.6; D[o + 1] = bad ? 40 : A[k + 1] * 0.6; D[o + 2] = bad ? 40 : A[k + 2] * 0.6; D[o + 3] = 255;
      }
      x.putImageData(I, 0, 0); rt.dispose();
      return { n, worst: [...bl].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, m]) => `${k}:${m}`), png: n > 20 ? cv.toDataURL('image/png').split(',')[1] : null };
    }, { c: V[v], W: width, H: height, FOV: +(process.env.FOV || 70) });
    all += r.n;
    log(`${v}: ${r.n} pixels${r.n > 20 ? '  ' + r.worst.join('  ') : ''}`);
    if (r.png) fs.writeFileSync(path.join(outDir, `${v}.png`), Buffer.from(r.png, 'base64'));
  }
  log(`DEPTH: ${all} pixels fighting in ${views.length} views (${time}), errors ${errors.length} ${errors.slice(0, 2).join(' | ')}`);
}
