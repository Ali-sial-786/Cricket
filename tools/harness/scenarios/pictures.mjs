// The standard picture set, at Quest 3 eye resolution (2064 x 2208), so workers and reviewers compare like
// with like. Seeded and stepped: the same build gives the same pictures.
//
//   node tools/harness/run.mjs tools/harness/scenarios/pictures.mjs <out>
//   PICS=bowler_mark,face PREFIX=after_ node tools/harness/run.mjs tools/harness/scenarios/pictures.mjs <out>
//
// Pictures (<out>/<PREFIX><name>.png):
//   menu          the main menu, the game's own desktop camera
//   bowler_mark   the batter's view (from your figure's eyes in its stance) of the AI bowler at his mark (chase)
//   bowler_runup  ... half way through his run-up
//   bowler_release ... at release
//   ball_flight   ... the ball in flight, ~0.3 s after release
//   batter_view   the bowler's view of the AI batter in his stance, from the release point          (over)
//   fielder       a fielder's view from cover point of the pitch
//   skier         a fielder at long-on looking up at a ball 16 m above him (the ball placed in the air)
//   stands_close  the stands from the boundary rope
//   stands_far    the stands across the ground from the middle
//   face          a player's face at 0.8 m (the AI batter, at his own detail level 0)
// The vertical fov is FOV (default 96 degrees: Quest 3's per-eye view is about 96-104 degrees high; the IWER
// emulator's Quest 3 uses 90). The free camera (__cam) is used for every picture but the menu; the figures'
// detail levels are set for the picture's eye, not the game's.
// env: PICS (comma list, default all), PREFIX (file name prefix), FOV=96, QUALITY=high, SEED=1,
//   WIDTH/HEIGHT (default 2064x2208).
export const width = 2064, height = 2208;

const ALL = ['menu', 'bowler_mark', 'bowler_runup', 'bowler_release', 'ball_flight', 'batter_view', 'fielder', 'skier', 'stands_close', 'stands_far', 'face'];
const CHASE = ['bowler_mark', 'bowler_runup', 'bowler_release', 'ball_flight'];
const OVER = ['batter_view', 'fielder', 'skier', 'stands_close', 'stands_far', 'face'];

export default async function ({ page, shot, log }) {
  const want = new Set((process.env.PICS || ALL.join(',')).split(',').map((s) => s.trim()).filter(Boolean));
  for (const p of want) if (!ALL.includes(p)) log(`pictures: unknown picture '${p}' (known: ${ALL.join(', ')})`);
  const prefix = process.env.PREFIX || '', fov = +(process.env.FOV || 96);
  const files = [];
  await page.evaluate((q) => window.__game.perf.force(q), process.env.QUALITY || 'high');
  await page.evaluate((n) => window.__seed(n), +(process.env.SEED || 1));
  await page.evaluate(async () => {
    const g = window.__game, r = g.renderer, render0 = r.render;
    const { Humanoid } = await import('/src/render/humanoid.js');
    const T = await import('three');
    window.__picDraw = true;
    // Stepping to a moment draws nothing (a full-size frame is ~1 s in software GL); pictures draw.
    r.render = function (s, c) { if (!window.__picDraw) return; return render0.call(this, s, c); };
    window.__pic = (e, t, fov) => {
      const v = new T.Vector3(e[0], e[1], e[2]);
      Humanoid.updateLods(v);
      if (g.nearCull) g.nearCull.update(v, Humanoid.all, 0.6);
      window.__picDraw = true;
      window.__cam(e[0], e[1], e[2], t[0], t[1], t[2], fov);
    };
    window.__run = (n) => { window.__picDraw = false; window.__step(n, 72); window.__picDraw = true; };
    window.__Humanoid = Humanoid;
  });
  const take = async (name) => { const f = await shot(prefix + name); files.push(f); log(`picture ${name}: ${f}`); };
  const pic = async (name, eye, target) => { await page.evaluate(({ eye, target, fov }) => window.__pic(eye, target, fov), { eye, target, fov }); await take(name); };

  if (want.has('menu')) {
    await page.evaluate(() => { const g = window.__game; if (!g.ui.menuOpen) g.ui.openMenu('main'); window.__run(30); window.__picDraw = true; window.__step(1, 72); });
    await take('menu');
  }

  if (CHASE.some((p) => want.has(p))) {
    await page.evaluate(() => { const g = window.__game; g.startSession('chase'); if (g.ui.menuOpen) g.ui.closeMenu(); window.__run(2); });
    // Ball 1: how long the run-up takes. Ball 2: the pictures.
    const until = (cond, max) => page.evaluate(({ cond, max }) => {
      const g = window.__game, f = new Function('g', 'return ' + cond);
      let n = 0;
      while (!f(g) && n < max) { if (n % 72 === 0 && g.session && g.session.state === 'idle') g.session.requestNext(); window.__run(1); n++; }
      return n;
    }, { cond, max });
    await until("g.session.state === 'runup'", 72 * 60);
    const runFrames = await until("g.session.state === 'live'", 72 * 30);
    await until("g.session.state !== 'live'", 72 * 60);
    await until("g.session.state === 'runup'", 72 * 90);
    // The batter's eye: your figure's head (its bone's +z is the way the face points), 12 cm in front of
    // the head's centre so no helmet is in the way; your own figure is hidden for these pictures.
    const eye = await page.evaluate(() => {
      const g = window.__game, h = g.playerBody && g.playerBody.actor && g.playerBody.actor.h, b = h && h.bones && h.bones.head;
      if (!b) { const p = g.eye.p; return [p.x, p.y, p.z]; }
      b.updateWorldMatrix(true, false);
      const v = b.localToWorld(new b.position.constructor(0, 0.03, 0.12));
      h.root.visible = false;
      return [v.x, v.y, v.z];
    });
    const bowler = () => page.evaluate(() => { const g = window.__game, h = g.figures.bowler.actor.h, b = h.bones.head || h.root; const v = b.getWorldPosition(new b.position.constructor()); return [v.x, v.y - 0.25, v.z]; });
    log(`pictures: batter's eye ${eye.map((x) => x.toFixed(2)).join(',')}, run-up ${runFrames} frames`);
    if (want.has('bowler_mark')) await pic('bowler_mark', eye, await bowler());
    await page.evaluate((n) => window.__run(n), Math.round(runFrames / 2));
    if (want.has('bowler_runup')) await pic('bowler_runup', eye, await bowler());
    await until("g.session.state === 'live'", 72 * 30);
    if (want.has('bowler_release')) await pic('bowler_release', eye, await bowler());
    await page.evaluate(() => window.__run(Math.round(0.3 * 72 / Math.max(0.2, window.__game.timeScale))));
    if (want.has('ball_flight')) {
      const b = await page.evaluate(() => { const p = window.__game.world.ball.pos; return [p.x, p.y, p.z]; });
      await pic('ball_flight', eye, [b[0] * 0.5, b[1], b[2]]);
    }
  }

  if (OVER.some((p) => want.has(p))) {
    await page.evaluate(() => { const g = window.__game; g.startSession('over'); if (g.ui.menuOpen) g.ui.closeMenu(); window.__run(150); if (g.ui.menuOpen) g.ui.closeMenu(); window.__run(2); });
    const CZ = -10.06;
    if (want.has('batter_view')) await pic('batter_view', [0.45, 1.78, -19.3], [0, 0.9, 0]);
    if (want.has('fielder')) await pic('fielder', [24, 1.68, -6], [0, 0.6, -9]);
    if (want.has('skier')) {
      await page.evaluate(() => { const g = window.__game; g.ballView.setVisible(true); g.ballView.mesh.position.set(9, 17.6, 52); g.ballView.mesh.updateMatrixWorld(); });
      await pic('skier', [10, 1.7, 50], [9, 17.6, 52]);
      await page.evaluate(() => window.__game.ballView.setVisible(false));
    }
    if (want.has('stands_close')) await pic('stands_close', [30, 1.7, CZ + 52], [44, 9, CZ + 77]);
    if (want.has('stands_far')) await pic('stands_far', [0, 1.7, CZ], [0, 8, CZ + 84]);
    if (want.has('face')) {
      const f = await page.evaluate(() => {
        // the AI batter: the figure whose head is nearest his stance at the batting crease
        let best = null, bestH = null, bd = Infinity;
        for (const h of window.__Humanoid.all) {
          if (!h.root.visible || !h.bones || !h.bones.head) continue;
          const v = h.bones.head.getWorldPosition(new h.root.position.constructor());
          const d = Math.hypot(v.x - 0, v.y - 1.55, v.z + 0.9);
          if (d < bd) { bd = d; best = v; bestH = h; }
        }
        if (!best) return null;
        // 0.8 m straight out from the face (the head bone's +z), level with the eyes
        const b = bestH.bones.head; b.updateWorldMatrix(true, false);
        const c = b.localToWorld(new b.position.constructor(0, 0.03, 0.8)), e = b.localToWorld(new b.position.constructor(0, 0.03, 0.05));
        return [c.x, c.y, c.z, e.x, e.y, e.z];
      });
      if (f) await pic('face', f.slice(0, 3), f.slice(3));
      else log('pictures: no figure for the face');
    }
  }
  log(`PICTURES: ${files.length} written to ${files.length ? files[0].replace(/[^/]+$/, '') : '-'}`);
}
