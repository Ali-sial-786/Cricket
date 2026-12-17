// What is left behind when you quit (REVIEW: six confetti still in the sky after quitting): a chase in the
// headset, a ball forced to each kind (as replays.mjs), then Quit from the menu at a moment (`kind@secs` after
// the result, or `kind@replay`: 1 s into its replay); 0.3 s and 3 s later it lists what is still drawn that a
// menu with no game never draws (scene objects by name), live particles, the time scale and the replay.
// Pictures `<case>_quit` and `<case>_3s`. Ends `LEFTOVERS: <case>=<n objects>,<particles> ...` (0,0 is clean).
//   XR=1 node tools/harness/run.mjs tools/harness/scenarios/leftovers.mjs <out>
export const width = +(process.env.W || 2064), height = +(process.env.H || 1104), xr = true;
const CASES = (process.env.CASES || 'six@0.4,six@replay,bowled@0.3,four@replay').split(',');
const VEL = { six: [5, 19, -31], six2: [-17, 17, -24], four: [-14, 6, -26], skip: [-14, 6, -26], skier: [3, 21, -9] };
const s = Math.sin(-35 * Math.PI / 180), c = Math.cos(-35 * Math.PI / 180);

export default async function ({ page, shot, log }) {
  await page.evaluate(async (fov) => {
    await window.__seed(1);
    const g = window.__game, R = window.__R = {};
    g.perf.force('high');
    const orig = g.renderer.render.bind(g.renderer);
    R.fast = (on) => { g.renderer.render = on ? () => {} : orig; };
    window.__manual(true);
    performance.now = () => window.__simT;
    const d = window.__xrDevice; try { d.visibilityMaskEnabled = false; } catch { /* (older IWER) */ }
    d.fovy = fov * Math.PI / 180;
    d.position.set(0, 1.62, 0);
    g.requestXR('vr');
  }, +(process.env.FOV || 100));
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(100);
    if (await page.evaluate(() => { window.__R.fast(true); window.__step(2); window.__R.fast(false); return !!window.__game.input.xr; })) break;
  }
  const step = (n, draw = true) => page.evaluate(({ n, draw }) => { const R = window.__R; R.fast(true); if (n) window.__step(n); R.fast(false); if (draw) window.__step(1); }, { n, draw });
  const until = (pred, max) => page.evaluate(({ pred, max }) => {
    const f = new Function('g', 'return (' + pred + ')'); window.__R.fast(true); let i = 0;
    for (; i < max; i++) { if (f(window.__game)) break; window.__step(1); }
    window.__R.fast(false); return i;
  }, { pred, max });
  await page.evaluate(() => { const g = window.__game; g.actions.safetyOk(); if (g.ui.page === 'calibrate') g.actions.calibSkip(); });
  await step(6, false);
  // In your stance, looking down the pitch.
  await page.evaluate(({ s, c }) => {
    const d = window.__xrDevice, h = Math.sin(-4 * Math.PI / 360);
    d.position.set(0, 1.58, 0); d.quaternion.set(h, 0, 0, Math.cos(-4 * Math.PI / 360));
    d.controllers.right.position.set(0.2, 0.86, -0.08); d.controllers.left.position.set(0.2, 0.96, -0.1);
    d.controllers.right.quaternion.set(s, 0, 0, c); d.controllers.left.quaternion.set(s, 0, 0, c);
  }, { s, c });
  await page.evaluate(() => {
    const g = window.__game; g.settings.ceremonies = 'off'; g.settings.replay = 'highlights'; g.settings.overs = 5;
    g.actions.start('chase'); if (g.ui.menuOpen) g.ui.closeMenu();
    const W = g.world, sub = W.substep.bind(W), launch = W.launch.bind(W);
    window.__force = null;
    W.substep = (t0, t1) => {
      const b = W.ball, F = window.__force;
      if (F && F.vel && b.active && !b.batted && !b.thrown && b.pos.z > -1.5 && b.vel.z > 0) {
        b.vel.set(...F.vel); b.batted = true; b.bouncesSinceBat = 0; b.lastBatTime = t0; b.rolling = false; b.stopped = false; b.maxHeightSinceBat = b.pos.y;
        W.emit({ type: 'bat', t: t0, batId: 'player', quality: 0.95, isEdge: false, face: 'front', speedOut: b.vel.length(), batSpeed: 26, bladeSpeed: 26, load: 1, strength: 0.9, local: { x: 0, y: -0.3, z: 0.02 }, vel: b.vel.clone(), pos: b.pos.clone() });
        window.__force = null;
      }
      return sub(t0, t1);
    };
    W.launch = (o) => {
      if (window.__force && window.__force.bowled) {      // (a full toss into middle stump, 0.62 s from the hand)
        const T = 0.62, p = o.pos, V = o.vel.constructor;
        o.vel = new V(-p.x / T, (0.45 - p.y + 0.5 * 9.81 * T * T) / T, -p.z / T); o.swing = 0; o.spin = new V(0, 0, 0);
        for (const bt of W.bats) if (bt.id === 'player') bt.enabled = false;
        window.__force = null; window.__unbat = true;
      }
      return launch(o);
    };
  });
  const st = () => page.evaluate(() => {
    const g = window.__game, s = g.session, R = g.replay;
    return { ss: s && s.state, rep: R.active, take: R.active ? R.shotNow : null, u: R.active ? +R.u.toFixed(2) : null, story: R.marks.story || null, score: s && s.innings ? `${s.innings.runs}/${s.innings.wickets}` : '-', prompt: g.ui.promptText || '' };
  });
  const rig = () => page.evaluate(() => { const r = window.__game.rig; return [+r.position.x.toFixed(1), +r.position.y.toFixed(1), +r.position.z.toFixed(1), +(r.rotation.y * 57.3).toFixed(0)]; });
  const vis = () => page.evaluate(() => {
    const g = window.__game, out = [];
    g.scene.traverse((o) => { if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return; for (let p = o; p; p = p.parent) if (!p.visible) return; let n = ''; for (let p = o; p && !n; p = p.parent) n = p.name; const w = o.getWorldPosition(o.position.clone()); out.push(`${o.type}:${n || (o.geometry && o.geometry.type) + '/' + (o.material && (o.material.name || o.material.type))}@${w.x.toFixed(1)},${w.y.toFixed(1)},${w.z.toFixed(1)}#${o.id}`); });
    return { out, live: g.particles.points.visible ? g.particles.live : 0, ts: +g.timeScale.toFixed(2), rep: g.replay.active, state: g.state, menu: g.ui.page };
  });
  // the baseline: the menu after a game that did nothing
  await until("g.session && g.session.state === 'runup'", 72 * 60);
  await page.evaluate(() => window.__game.actions.quit());
  await step(72 * 3, false);
  const base = new Set((await vis()).out);
  const summary = [];
  for (const cs of CASES) {
    const [kind, when] = cs.split('@');
    log('==', cs);
    await page.evaluate(() => { const g = window.__game; if (window.__unbat) { for (const bt of g.world.bats) if (bt.id === 'player') bt.enabled = true; window.__unbat = false; } g.actions.start('chase'); if (g.ui.menuOpen) g.ui.closeMenu(); });
    await until("g.session && g.session.state === 'runup'", 72 * 60);
    await page.evaluate(({ kind, V }) => { window.__force = kind === 'bowled' ? { bowled: true } : { vel: V }; }, { kind, V: VEL[kind] || VEL.four });
    await until("g.session && g.session.state === 'settle'", 72 * 30);
    if (when === 'replay') { await until('g.replay.active', 72 * 12); await step(72, false); }
    else await step(Math.round(+when * 72), false);
    log('quitting', JSON.stringify(await st()));
    await page.evaluate(() => window.__game.actions.quit());
    const res = [];
    for (const [dt, tag] of [[22, 'quit'], [72 * 3 - 22, '3s']]) {
      await step(dt);
      const v = await vis(), extra = v.out.filter((k) => !base.has(k));
      const names = {}; for (const k of extra) { const n = k.split('#')[0]; names[n] = (names[n] || 0) + 1; }
      log(tag, JSON.stringify({ extra: names, particles: v.live, timeScale: v.ts, replay: v.rep, state: v.state, page: v.menu }));
      await shot(`${kind}_${when}_${tag}`);
      res.push(`${extra.length},${v.live}`);
    }
    summary.push(`${cs}=${res[1]}`);
  }
  log('LEFTOVERS:', summary.join(' '));
}
