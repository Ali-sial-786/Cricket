// Every kind of replay, forced, in the headset (IWER Quest 3): a chase with ceremonies off and replays on
// highlights; the ball is made to do what each kind needs, then the replay is pictured every ~0.5 s.
//
//   XR=1 node tools/harness/run.mjs tools/harness/scenarios/replays.mjs <out>
//   KINDS=six,bowled XR=1 node tools/harness/run.mjs tools/harness/scenarios/replays.mjs <out>
//
// Kinds: six (a straight six), six2 (over mid-wicket), four, skier (up to mid-off: caught or dropped),
// bowled (a full toss into middle stump, your bat taken out of play), skip (a four whose replay you skip with
// the off-hand trigger after ~1 s: it must stop within 3 s). Forcing: the ball's velocity is set off the bat as it reaches you (a
// 'bat' event as the physics would send it), or at release for the bowled one; everything after that is the
// game's own (the field, the result, the director's cut, the skip). Per kind it logs the plan (takes, shots
// and where their cameras are) and a line per picture (the take, the replay's clock, the rig); pictures
// `<kind>_00_result`, `<kind>_NN` and `<kind>_99_back` (after it). Ends `REPLAYS: <kind>=<takes>|NONE ...`.
// env: W/H (default 2064x1104: both eyes at half the headset's pixels), FOV (100), KINDS.
export const width = +(process.env.W || 2064), height = +(process.env.H || 1104), xr = true;
const KINDS = (process.env.KINDS || 'six,six2,four,skier,bowled,skip').split(',');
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
  // (the rig, then the striker in the left eye: [tall px, centre x px, centre y px] at the eye's own pixels)
  const rig = () => page.evaluate(() => {
    const g = window.__game, r = g.rig, out = [+r.position.x.toFixed(1), +r.position.y.toFixed(1), +r.position.z.toFixed(1), +(r.rotation.y * 57.3).toFixed(0)];
    try {
      const xc = g.renderer.xr.getCamera(), cam = (xc.cameras && xc.cameras[0]) || g.camera, a = g.batterView.actor;
      const V = a.pos.constructor, h = new V(); a.h.bones.head.getWorldPosition(h); h.y += 0.12;
      const f = new V(h.x, 0, h.z), W = innerWidth / 2, H = innerHeight;
      const ph = h.clone().project(cam), pf = f.clone().project(cam);
      out.push([Math.round((ph.y - pf.y) / 2 * H), Math.round((ph.x + 1) / 2 * W), Math.round((1 - (ph.y + pf.y) / 2) / 2 * H)]);
    } catch { /* */ }
    return out;
  });
  const summary = [];
  for (const kind of KINDS) {
    log('==', kind);
    await page.evaluate(() => { if (window.__unbat) { for (const bt of window.__game.world.bats) if (bt.id === 'player') bt.enabled = true; window.__unbat = false; } });
    await until("g.session && g.session.state === 'runup'", 72 * 60);
    await page.evaluate(({ kind, V }) => { window.__force = kind === 'bowled' ? { bowled: true } : { vel: V }; }, { kind, V: VEL[kind] || VEL.four });
    await until("g.session && g.session.state === 'settle'", 72 * 30);
    log('result', JSON.stringify(await st()));
    await step(0); await shot(`${kind}_00_result`);
    const wait = await until('g.replay.active', 72 * 12);
    if (!(await page.evaluate(() => window.__game.replay.active))) { log('NO REPLAY', kind); summary.push(`${kind}=NONE`); continue; }
    const plan = await page.evaluate(() => { const P = window.__game.replay.path; return { len: +P.len.toFixed(2), takes: (P.takes || []).map((t) => t.name), shots: P.shots.map((x) => ({ kind: x.kind, canon: x.canon, pos: x.pos && [+x.pos.x.toFixed(1), +x.pos.y.toFixed(1), +x.pos.z.toFixed(1)], face: x.face && [+x.face.x.toFixed(1), +x.face.z.toFixed(1)], who: x.who })), marks: Object.fromEntries(Object.entries(window.__game.replay.marks).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, +v.toFixed(2)])), leftOut: P.leftOut, tried: P.tried }; });
    log('starts', (wait / 72).toFixed(2), 's after the result; plan', JSON.stringify(plan));
    summary.push(`${kind}=${plan.takes.length}`);
    for (let i = 1; i <= 40; i++) {
      const a = await st();
      if (!a.rep) break;
      log('pic', i, JSON.stringify(a), 'rig', JSON.stringify(await rig()));
      await shot(`${kind}_${String(i).padStart(2, '0')}`);
      if (kind === 'skip' && i === 3) {
        // (the off-hand trigger: the skip to the next ball -- quickSkip.js takes the press first and goes down
        // to dark; the replay stops as the view goes dark)
        await page.evaluate(() => { const h = window.__game.replay.skipHand(); window.__xrDevice.controllers[h.hand].updateButtonValue('trigger', 1); });
        await step(2, false);
        await page.evaluate(() => { const d = window.__xrDevice; d.controllers.left.updateButtonValue('trigger', 0); d.controllers.right.updateButtonValue('trigger', 0); });
        const f = await until('!g.replay.active', 72 * 3);
        const after = await st();
        log('after the skip press: stopped', ((f + 2) / 72).toFixed(2), 's later', JSON.stringify(after));
        if (after.rep) summary.push('skip=FAILED');
        await step(0); await shot(`${kind}_after_skip`);
        break;
      }
      await step(36);
    }
    log('after', JSON.stringify(await st()));
    await step(0); await shot(`${kind}_99_back`);
  }
  log('REPLAYS:', summary.join(' '));
}
