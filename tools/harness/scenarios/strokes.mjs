// Every stroke of the AI striker as a strip of pictures (see README.md): STROKES=pull,hook CASE=0 AT=-0.2,0,0.2
// VIEWS=side,front,back,hands,grip (the last two close up on the gloves), SIZE=300x340 (a picture)
import fs from 'node:fs';
import path from 'node:path';
export const [width, height] = (process.env.SIZE || '300x340').split('x').map(Number);
const cams = { side: [5.6, 1.15, -1.55, 0, 1.0, -1.45, 25], front: [0.5, 1.35, -7.2, 0, 1.0, -1.4, 23], back: [-3.9, 2.0, 1.9, 0, 1.0, -1.4, 27],
  hands: [1.7, 0.35, -1.5, 0, 0, 0, 24, 1], grip: [1.9, 0.3, 0.9, 0, 0, 0, 22, 1] };
export default async function ({ page, log, outDir }) {
  const all = JSON.parse(fs.readFileSync(process.env.CASES || new URL('../../strokes/cases.json', import.meta.url)));
  const want = (process.env.STROKES || '').split(',').filter(Boolean), ci = (process.env.CASE || '0').split(',').map(Number);
  const at = (process.env.AT || '-0.3,-0.16,-0.08,-0.03,0,0.04,0.09,0.15,0.22,0.32,0.5,0.8,1.2').split(',').map(Number), views = (process.env.VIEWS || 'side,front').split(',');
  await page.evaluate(async () => {
    await window.__seed(31);
    const game = window.__game, R = game.renderer, render = R.render;
    game.perf.force('high'); R.render = () => {};
    try { game.startSession('over'); if (game.ui.menuOpen) game.ui.closeMenu(); window.__step(150); if (game.ui.menuOpen) game.ui.closeMenu(); window.__step(2); } finally { R.render = render; }
    const [{ makeRng }, { PhysicsWorld }, { machineDelivery }, { AIBatter }, { CONFIG }, { ShadowPool }] = await Promise.all(['physics/math', 'physics/world', 'physics/bowlingMachine', 'game/aiBatter', 'config', 'render/humanoid'].map((f) => import(`/src/${f}.js`)));
    const view = game.batterView, ball = game.ballView;
    game.scene.traverse((o) => { if (o.isInstancedMesh && o.count > 300) o.visible = false; });
    window.__strip = (c, at, cams) => {
      const world = new PhysicsWorld(CONFIG, c.seed), ai = new AIBatter(); ai.setDifficulty('hard'); ai.aggression = c.aggr; world.addBat('ai', ai, undefined, 1);
      view.ai = ai; view.actor.cut(); view.show(false); view.show(true); view.actor.task = view.blend = view.running = null; view.between = view.relaxed = false;
      const d = machineDelivery({ paceKmh: c.pace, length: c.len, line: c.line }, null);
      world.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: d.seamDeg, seamRandomScale: 0 });
      const cv = document.createElement('canvas'), W = innerWidth, H = innerHeight; cv.width = W * at.length; cv.height = H * cams.length; const g = cv.getContext('2d');
      let k = 0, bounced = false;
      for (let i = -60; k < at.length; i++) {
        const t = i / 120;
        if (t >= -0.38) ai.setReady(-0.38);
        if (i === 0) ai.planDelivery(world.ball.clone(), 0, makeRng(c.seed * 7919 + 13), { charge: c.charge || 0 });
        if (i >= 0) { world.advanceTo(t); for (const e of world.drainEvents()) if (e.type === 'bounce' && !bounced) { bounced = true; ai.adjust(world.ball.clone(), world.time); } }
        view.update(t, 1 / 120, i >= 0 ? world.ball.pos : null);
        ball.setVisible(i >= 0); ball.update(world.ball.pos, 1 / 120, world.ball.spin, false);
        const so = view.actor._so, dd = i < 0 ? -9 : t - so.Tc, dz = i < 0 ? 0 : -ai.advanceAt(t);      // (the camera goes down the pitch with him)
        while (k < at.length && dd >= at[k] - 1 / 240) {
          ShadowPool.update();
          cams.forEach(([x, y, z, X, Y, Z, f, near], r) => {
            const o = near ? view.actor.bat.position : { x: 0, y: 0, z: dz }; window.__cam(x + o.x, y + o.y, z + o.z, X + o.x, Y + o.y, Z + o.z, f); g.drawImage(game.renderer.domElement, W * k, H * r, W, H); });
          g.fillStyle = '#fff'; g.font = '20px sans-serif'; g.fillText(dd.toFixed(2), W * k + 6, 22); k++;
        }
      }
      return cv.toDataURL('image/jpeg', 0.85).split(',')[1];
    };
  });
  for (const [n, L] of Object.entries(all)) {
    if (want.length && !want.includes(n)) continue;
    for (const c of ci) if (L[c]) { fs.writeFileSync(path.join(outDir, `${n}_${c}.jpg`), Buffer.from(await page.evaluate(([c, at, q]) => window.__strip(c, at, q), [L[c], at, views.map((v) => cams[v])]), 'base64')); log(n, c); }
  }
}
