// Isolated AI striker and live ball on the over ground. Everything else stays
// still so two builds can be compared frame for frame. See scenarios/README.md.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

export const width = 800, height = 800;
const cameras = {
  side: [5.35, 1.25, -2.70, 0, 1.09, -1.58, 28.4],
  front: [1.65, 1.32, -6.9, 0.03, 1.09, -1.52, 27.8],
};

export default async function ({ page, log, outDir }) {
  const sequence = process.env.SEQUENCE;
  if (sequence && !Object.hasOwn(cameras, sequence)) throw new Error('SEQUENCE must be side or front');
  const views = sequence ? [sequence] : Object.keys(cameras);
  const frames = sequence === 'side' ? Array.from({ length: 157 }, (_, i) => i * 2 - 60)
    : sequence === 'front' ? Array.from({ length: 121 }, (_, i) => i + 6)
    : [0, 32, 52, 62, 74, 110, 236];

  await page.evaluate(async () => {
    await window.__seed(31);
    const game = window.__game, renderer = game.renderer, render = renderer.render;
    game.perf.force('high');
    renderer.render = () => {};
    try {
      game.startSession('over');
      if (game.ui.menuOpen) game.ui.closeMenu();
      window.__step(150);
      if (game.ui.menuOpen) game.ui.closeMenu();
      window.__step(2);
    } finally { renderer.render = render; }

    const { makeRng } = await import('/src/physics/math.js');
    const { PhysicsWorld } = await import('/src/physics/world.js');
    const { machineDelivery } = await import('/src/physics/bowlingMachine.js');
    const { AIBatter } = await import('/src/game/aiBatter.js');
    const { CONFIG } = await import('/src/config.js');
    const { ShadowPool } = await import('/src/render/humanoid.js');
    const seed = 11, world = new PhysicsWorld(CONFIG, seed), ai = new AIBatter();
    ai.setDifficulty('hard');
    ai.aggression = 0.65;
    world.addBat('ai', ai, undefined, 1);
    const view = game.batterView, ball = game.ballView;
    view.ai = ai;
    view.show(true);
    view.actor.task = view.blend = view.running = null;
    view.between = view.relaxed = false;
    const d = machineDelivery({ paceKmh: 125, length: 3.55, line: 0.25 }, null);
    world.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: d.seamDeg, seamRandomScale: 0 });

    let bounced = false, hit = null, i = -120;
    window.__driveFrame = (frame, camera) => {
      // Advance once per sample, even when drawing two views of the sample.
      for (; i <= frame; i++) {
        const t = i / 120;
        if (t >= -0.38) ai.setReady(-0.38);
        if (i === 0) ai.planDelivery(world.ball.clone(), 0, makeRng(seed * 7919 + 13));
        if (i >= 0) {
          world.advanceTo(t);
          for (const e of world.drainEvents()) {
            if (e.type === 'bounce' && !bounced) { ai.adjust(world.ball.clone(), world.time); bounced = true; }
            if (e.type === 'bat') hit = { t: e.t, velocity: e.vel };
          }
        }
        view.update(t, 1 / 120, i >= 0 ? world.ball.pos : null);
        ball.setVisible(i >= 0);
        ball.update(world.ball.pos, 1 / 120, world.ball.spin, false);
      }
      ShadowPool.update();
      window.__cam(...camera);
      const image = renderer.domElement.toDataURL('image/jpeg', 0.96).split(',')[1];
      return { image, calls: renderer.info.render.calls, hit, shot: view.actor._mUse?.name };
    };
  });

  for (const frame of frames) for (const view of views) {
    const { image, calls, hit, shot } = await page.evaluate(([f, c]) => window.__driveFrame(f, c), [frame, cameras[view]]);
    const name = view + (frame + 1000) + '.jpg';
    fs.writeFileSync(path.join(outDir, name), Buffer.from(image, 'base64'));
    if (frame === 62) {
      log(name, { shot, calls, hit });
      assert.equal(shot, 'cover_drive');
      assert.ok(hit, 'delivery missed the bat');
    }
  }
}
