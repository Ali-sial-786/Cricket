// Your own figure through the strokes a player makes in the headset, as strips of pictures (see README.md):
// TRACKS=pull,coach:hook,mouse:straight,button:sweep (+out: coming down the pitch, +side, +legside: across the crease) AT=1.0,1.2,1.5 (s into the track; coach: from contact) VIEWS=side,front,back,hands,grip SIZE=300x340
import fs from 'node:fs';
import path from 'node:path';
import { SHOTS, shotTrack } from '../../../tests/battingTracks.js';
import { buttonTrack, coachTracks, mouseTrack, movedTrack } from '../../strokes/own.mjs';
export const [width, height] = (process.env.SIZE || '300x340').split('x').map(Number);
const cams = { side: [5.6, 1.15, -1.55, 0, 1.0, -1.35, 25], front: [0.3, 1.35, -7.2, -0.2, 1.0, -1.2, 23], back: [-3.9, 2.0, 1.9, -0.2, 1.0, -1.2, 27],
  hands: [1.7, 0.35, -1.5, 0, 0, 0, 24, 1], grip: [1.9, 0.3, 0.9, 0, 0, 0, 22, 1] };
export default async function ({ page, log, outDir }) {
  const coach = coachTracks(), want = (process.env.TRACKS || Object.keys(SHOTS).join(',')).split(',').filter(Boolean), views = (process.env.VIEWS || 'side,front').split(',');
  await page.evaluate(async () => {
    await window.__seed(31);
    const game = window.__game, R = game.renderer, render = R.render;
    game.perf.force('high'); R.render = () => {};
    try { game.settings.replay = 'off'; game.actions.start('chase'); if (game.ui.menuOpen) game.ui.closeMenu(); window.__step(60); if (game.ui.menuOpen) game.ui.closeMenu(); window.__step(2); } finally { R.render = render; }
    const [THREE, { ShadowPool }] = await Promise.all([import('three'), import('/src/render/humanoid.js')]);
    const body = game.playerBody, A = body.actor, h = A.h, bat = game.batMesh;
    game.scene.traverse((o) => { if (o.isInstancedMesh && o.count > 300) o.visible = false; });
    game.world.ball.active = false; game.ballView.setVisible(false);
    window.__own = (trk, eye, at, t0, cams) => {
      body.show(true); bat.visible = true; body.reset(); h.setGhost(false); h.setFade?.(1); h.root.traverse((o) => o.layers.set(0));
      h.root.scale.setScalar(h.baseScale * eye / (A.headRestY * h.baseScale + 0.11));
      const cv = document.createElement('canvas'), W = innerWidth, H = innerHeight; cv.width = W * at.length; cv.height = H * cams.length; const g = cv.getContext('2d');
      const bp = new THREE.Vector3(), bq = new THREE.Quaternion(); let k = 0;
      for (const e of trk) {
        bp.copy(e.bp); bq.copy(e.bq); body.update(e.dt, e.t, bp, bq, null, e.head, e.extra, e.off, e.turn || 0, e.drop == null ? null : { t: e.t, dt: e.dt, drop: e.drop });
        bat.position.copy(bp); bat.quaternion.copy(bq); bat.updateMatrixWorld(true);
        while (k < at.length && e.t - t0 >= at[k] - e.dt / 2) {
          h.update(); ShadowPool.update();
          cams.forEach(([x, y, z, X, Y, Z, f, near], r) => {
            const o = near ? bp : { x: 0, y: 0, z: e.extra && e.extra.moved ? -0.7 : e.head ? Math.min(0, e.head.p.z + 1.6) : 0 }; window.__cam(x + o.x, y + o.y, z + o.z, X + o.x, Y + o.y, Z + o.z, f); g.drawImage(game.renderer.domElement, W * k, H * r, W, H); });
          g.fillStyle = '#fff'; g.font = '18px sans-serif'; g.fillText(`${at[k].toFixed(2)} ${body.shotLabel()}`, W * k + 6, 20); k++;
        }
      }
      return cv.toDataURL('image/jpeg', 0.85).split(',')[1];
    };
  });
  const AT = process.env.AT && process.env.AT.split(',').map(Number);
  for (const full of want) {
    const [n, how] = full.split('+'), c = n.startsWith('coach:') ? coach[n.slice(6)] : null, m = n.startsWith('mouse:'), b = n.startsWith('button:');
    let trk = c ? c.trk : m ? mouseTrack(n.slice(6), { how }) : b ? buttonTrack(n.slice(7)) : shotTrack(n);
    if (how && !m) trk = movedTrack(trk, how, c ? c.contact - trk[0].t : 1.4);
    const at = AT || (c ? [-0.5, -0.25, -0.1, 0, 0.1, 0.25, 0.5, 1] : m ? [0.3, 0.88, 0.96, 1, 1.04, 1.08, 1.14, 1.6] : (b ? SHOTS.sweep : SHOTS[n]).marks);
    fs.writeFileSync(path.join(outDir, `${full.replace(':', '_')}.jpg`), Buffer.from(await page.evaluate(([t, eye, at, t0, q]) => window.__own(t, eye, at, t0, q), [trk, c ? c.eye : 1.62, at, c ? c.contact : trk[0].t, views.map((v) => cams[v])]), 'base64')); log(full);
  }
}
