// Batters running between the wickets as a strip of pictures (see README.md): RUNS=2 (called one after the other at the crease)
// AT=2.6,2.8,3.0 (s from the call) or TURN=-0.6,-0.3,0,0.3 (s from the end of the first run) VIEWS=side,front,far SIZE=340x340
// WAIT=0.5: that long at the crease before the next call; BACK=1.2: sent back that long after the first call; FOUR=1.2: the ball is over the rope by then
// AGAIN=1: they only know that there may be another (yours to call), 2 (as it is): that there is one
import fs from 'node:fs';
import path from 'node:path';
export const [width, height] = (process.env.SIZE || '340x340').split('x').map(Number);
const cams = { side: [6.4, 1.2, -2.0, 0, 0.85, -2.0, 34], front: [0.4, 1.4, -8.6, -0.1, 0.9, -1.0, 24], leg: [-6.4, 1.2, -2.0, 0, 0.85, -2.0, 34], far: [9.5, 1.6, -17.5, 0, 0.9, -18.6, 24], wide: [17, 4.2, -10.0, 0, 0.6, -10.0, 60] };
export default async function ({ page, log, outDir }) {
  const E = process.env, list = (s) => s && s.split(',').map(Number), views = (E.VIEWS || 'side,front').split(',');
  const opt = { n: +(E.RUNS || 2), at: list(E.AT), turn: E.AT ? null : list(E.TURN || '-0.6,-0.4,-0.25,-0.12,0,0.12,0.25,0.4,0.6,0.9'), wait: +(E.WAIT || 0), back: E.BACK ? +E.BACK : null, four: E.FOUR ? +E.FOUR : null, again: +(E.AGAIN || 2) };
  await page.evaluate(async () => {
    await window.__seed(31);
    const game = window.__game, R = game.renderer, render = R.render;
    game.perf.force('high'); R.render = () => {};
    try { game.startSession('over'); if (game.ui.menuOpen) game.ui.closeMenu(); window.__step(150); if (game.ui.menuOpen) game.ui.closeMenu(); window.__step(2); } finally { R.render = render; }
    const [{ Runs }, { ShadowPool }] = await Promise.all([import('/src/game/running.js'), import('/src/render/humanoid.js')]);
    const A = game.batterView, B = game.nonStrikerView;
    game.scene.traverse((o) => { if (o.isInstancedMesh && o.count > 300) o.visible = false; });
    window.__runs = (o, cams) => {
      const r = new Runs(), dt = 1 / 120, a = A.actor, b = B.actor; A.show(true); B.show(true); for (const v of [A, B]) { v.actor.cut(); v.actor.task = null; v.avoid = null; if (v._bend) v._bend.on = false; } A.blend = null; A.wasBat = false;
      a.place(-0.35, -1.1, 0); b.place(-2.4, -18.75, 0); r.begin(0, a.pos, b.pos); r.call();
      const at = o.at || o.turn, cv = document.createElement('canvas'), W = innerWidth, H = innerHeight; cv.width = W * at.length; cv.height = H * cams.length; const g = cv.getContext('2d');
      let k = 0, done = 1, tEnd = null, idle = 0;
      for (let i = 1; k < at.length && i < 4000; i++) {
        const t = i * dt; r.again = done < o.n || o.again === 1 ? o.again : 0; r.update(dt);
        if (o.back != null && t >= o.back && t - dt < o.back) r.turnBack();
        if (o.four != null && t >= o.four && t - dt < o.four) r.close({ boundary: true });
        if (!r.running) { if (tEnd == null) tEnd = t; if (done < o.n && idle >= o.wait && r.call()) { done++; idle = 0; } else idle += dt; }
        A.running = r.state(true); B.running = r.state(false);
        A.update(t, dt, null); B.update(dt, t, {});
        const now = o.at ? t : tEnd == null ? -(r.remaining / Math.max(1e-6, Math.abs(r.rate))) : t - tEnd;
        while (k < at.length && now >= at[k] - dt / 2) {
          ShadowPool.update();
          cams.forEach(([x, y, z, X, Y, Z, f], q) => { window.__cam(x, y, z, X, Y, Z, f); g.drawImage(game.renderer.domElement, W * k, H * q, W, H); });
          g.fillStyle = '#fff'; g.font = '20px sans-serif'; g.fillText(`${at[k].toFixed(2)}  p ${r.p.toFixed(2)}`, W * k + 6, 22); k++;
        }
      }
      A.running = B.running = null;
      return cv.toDataURL('image/jpeg', 0.85).split(',')[1];
    };
  });
  const name = `runs${opt.n}${opt.back != null ? '_back' : ''}${opt.four != null ? '_four' : ''}${opt.wait ? '_wait' : ''}${opt.again === 1 ? '_may' : ''}`;
  fs.writeFileSync(path.join(outDir, `${name}.jpg`), Buffer.from(await page.evaluate(([o, q]) => window.__runs(o, q), [opt, views.map((v) => cams[v])]), 'base64')); log(name);
}
