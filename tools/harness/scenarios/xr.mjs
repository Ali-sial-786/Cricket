// Merge-gate XR check (IWER WebXR emulator, Meta Quest 3, stereo; XR frames run in real time):
//   1. fix the graphics level (perf.force) so nothing depends on the governor's first benchmark;
//   2. enter VR (game.requestXR('vr'), what the page's Enter VR button does), wait until it presents;
//   3. check the session: presenting, 2 views, both controllers seen as input sources and by the game;
//   4. start a chase and play a few seconds of it;
//   5. turn on vision correction the way Settings does (settings.vision, game.applyVision) with a
//      prescription in each eye; check it is active and draws both eyes; a few more seconds.
// Output lines:
//   session {"presenting","views","inputSources","handedness","gameInput":{left,right},"rt":"WxH","level"}
//   play {"frames","states","balls"}       (the chase: frames seen, session states, how many went live)
//   on {"active","info":{R,views,live,eyes},"fps","frames"}
//   errors <n> [first 5]
//   XR: errors=<n> presenting=<bool> views=<n> input=<n> vision=<bool>
// env: QUALITY=low (the level forced: ultra|high|medium|low|minimum), PLAY_S=8 (real seconds of chase
//   before and after vision is turned on), RX=-2 (the sphere in each eye, dioptres).
export const xr = true;
export const width = 960, height = 540;

export default async function ({ page, errors, log }) {
  const quality = process.env.QUALITY || 'low', playS = +(process.env.PLAY_S || 8), rx = +(process.env.RX || -2);
  const wait = async (fn, arg, s, what) => {
    try { await page.waitForFunction(fn, arg, { timeout: s * 1000, polling: 250 }); return true; } catch { log(`xr: timed out waiting for ${what}`); return false; }
  };
  await page.evaluate((q) => { window.__game.perf.force(q); }, quality);
  await page.evaluate(() => window.__game.requestXR('vr'));
  const presenting = await wait(() => window.__game.renderer.xr.isPresenting && window.__game.input.xr, null, 120, 'presenting');
  // a few XR frames: the recenter, the controllers' first poses
  await wait(() => window.__game.input.right.connected && window.__game.input.left.connected, null, 60, 'the controllers');
  const session = await page.evaluate(() => {
    const g = window.__game, xr = g.renderer.xr, s = xr.getSession && xr.getSession();
    const cam = xr.getCamera ? xr.getCamera() : null;
    const bl = xr.getBaseLayer ? xr.getBaseLayer() : null;
    const rt = bl ? `${bl.framebufferWidth || bl.textureWidth}x${bl.framebufferHeight || bl.textureHeight}` : null;
    const srcs = s ? Array.from(s.inputSources) : [];
    return {
      presenting: !!xr.isPresenting, views: cam && cam.cameras ? cam.cameras.length : 0,
      inputSources: srcs.length, handedness: srcs.map((x) => x.handedness).join(','),
      gameInput: { left: !!g.input.left.connected, right: !!g.input.right.connected },
      rt, fbSize: g.xrManager && g.xrManager.fbSize, level: g.perf.spec.name, fixed: g.perf.gov.fixed >= 0,
    };
  });
  log('session ' + JSON.stringify(session));

  // A chase, a few seconds of it (real time: whatever frames the machine manages).
  const play = async (s) => {
    const t0 = await page.evaluate(() => { const g = window.__game; g.__xrSeen = { frames: 0, states: [], live: 0, last: null, id: g.stats.frames }; return g.clock; });
    const end = Date.now() + s * 1000;
    while (Date.now() < end) {
      await page.evaluate(() => {
        const g = window.__game, o = g.__xrSeen, st = g.session ? g.session.state : '-';
        if (g.session && g.session.state === 'idle' && g.session.requestNext) g.session.requestNext();
        if (st !== o.last) { o.states.push(st); if (st === 'live') o.live++; o.last = st; }
      });
      await page.waitForTimeout(100);
    }
    return page.evaluate((t0) => { const g = window.__game, o = g.__xrSeen; return { clock: +(g.clock - t0).toFixed(2), states: o.states.join('>'), balls: o.live, fps: +g.stats.fps.toFixed(2) }; }, t0);
  };
  await page.evaluate(() => { const g = window.__game; g.actions.start('chase'); if (g.ui.menuOpen) g.ui.closeMenu(); });
  log('play ' + JSON.stringify(await play(playS)));

  // Vision correction, as the Settings page turns it on.
  await page.evaluate((rx) => {
    const g = window.__game, v = g.settings.vision;
    v.on = true; v.L.sph = rx; v.R.sph = rx; v.R.cyl = -0.75; v.R.axis = 90;
    g.applyVision();
  }, rx);
  const p2 = await play(playS);
  const on = await page.evaluate(() => {
    const g = window.__game, V = g.vision, i = V ? V.info : null;
    return {
      active: g.visionActive(),
      info: i ? { R: i.R, views: i.views, live: i.live, eyes: i.eyes } : null,
      fps: +g.stats.fps.toFixed(2),
    };
  });
  on.play = p2;
  log('on ' + JSON.stringify(on));
  const bothEyes = !!(on.info && on.info.views === 2 && on.info.eyes && on.info.eyes.filter((e) => e && e.taps > 0).length === 2);
  log(`errors ${errors.length} ${JSON.stringify(errors.slice(0, 5))}`);
  log(`XR: errors=${errors.length} presenting=${presenting && session.presenting} views=${session.views} input=${session.inputSources} vision=${on.active && bothEyes}`);
}
