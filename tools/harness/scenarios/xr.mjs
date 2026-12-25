// Merge-gate XR check (IWER WebXR emulator, Meta Quest 3, stereo):
//   1. fix the graphics level (perf.force) so nothing depends on the governor's first benchmark;
//   2. enter VR (game.requestXR('vr'), what the page's Enter VR button does) and wait until it presents
//      (real time: the session's promises), then step XR frames by hand on a simulated clock (IWER stamps
//      its frames with performance.now(), which is put on the stepped clock) -- load-independent from here;
//   3. check it is really VR: game.input.xr, the XR camera's 2 views, both controllers as input sources and
//      as the game's controllers; the safety and calibration screens are passed as a player would;
//   4. a chase, PLAY_S simulated seconds (the next ball asked for every second); a stereo picture;
//   5. vision correction on, the way Settings does it (settings.vision, game.applyVision) with a
//      prescription in each eye; check it is active and draws both eyes; more chase; a picture.
// Output lines:
//   session {"presenting","inXR","views","inputSources","handedness","gameInput","rt","fov","level","fixed"}
//   play {"frames","states","balls","fps"}
//   on {"active","info":{R,views,live,eyes},"fps","play"}
//   errors <n> [first 5]
//   XR: errors=<n> presenting=<bool> inXR=<bool> views=<n> input=<n> vision=<bool>
// Pictures: <out>/xr_stereo.png, <out>/xr_vision.png (the emulator's canvas: both eyes side by side).
// env: HAND=right (left: a left-hander's game, the whole ground in a mirror), QUALITY=low (ultra|high|medium|low|minimum), PLAY_S=8 (simulated s of chase, before and after vision
//   is on), RX=-2 (the sphere in each eye, dioptres), DRAW_EVERY=4 (frames drawn: 1 in N).
export const xr = true;
export const width = 960, height = 540;

export default async function ({ page, errors, log, shot }) {
  const quality = process.env.QUALITY || 'low', playS = +(process.env.PLAY_S || 8), rx = +(process.env.RX || -2);
  const drawEvery = +(process.env.DRAW_EVERY || 4);
  await page.evaluate((q) => { window.__game.perf.force(q); }, quality);
  await page.evaluate(() => window.__game.requestXR('vr'));
  let presenting = true;
  try {
    await page.waitForFunction(() => window.__game.renderer.xr.isPresenting && window.__game.input.xr, null, { timeout: 120000, polling: 100 });
  } catch { presenting = false; log('xr: timed out waiting for the session to present'); }
  // Stepped from here: XR frames on the simulated clock.
  await page.evaluate((drawEvery) => {
    window.__manual(true);
    performance.now = () => window.__simT;
    const g = window.__game, r = g.renderer, render0 = r.render;
    let n = 0;
    window.__xrDrawAll = false;
    r.render = function (s, c) { if (!window.__xrDrawAll && drawEvery > 1 && (n++ % drawEvery) !== 0) return; return render0.call(this, s, c); };
  }, drawEvery);
  const step = (k) => page.evaluate((k) => window.__step(k, 72), k);
  const drawn = async () => { await page.evaluate(() => { window.__xrDrawAll = true; window.__step(1, 72); window.__xrDrawAll = false; }); };
  await step(30);
  // The safety screen, then calibration skipped (what a player does on first entering).
  await page.evaluate(() => { const g = window.__game; if (g.state === 'safety') g.actions.safetyOk(); window.__step(5, 72); if (g.state === 'calibrate') g.actions.calibSkip(); window.__step(5, 72); });
  const session = await page.evaluate(() => {
    const g = window.__game, xr = g.renderer.xr, s = xr.getSession && xr.getSession();
    const cam = xr.getCamera ? xr.getCamera() : null;
    const bl = xr.getBaseLayer ? xr.getBaseLayer() : null;
    const rt = bl ? `${bl.framebufferWidth || bl.textureWidth}x${bl.framebufferHeight || bl.textureHeight}` : null;
    const srcs = s ? Array.from(s.inputSources) : [];
    const e = cam && cam.cameras && cam.cameras[0];
    const fov = e ? +(2 * Math.atan(1 / e.projectionMatrix.elements[5]) * 180 / Math.PI).toFixed(1) : null;
    return {
      presenting: !!xr.isPresenting, inXR: !!g.input.xr, state: g.state, views: cam && cam.cameras ? cam.cameras.length : 0,
      inputSources: srcs.length, handedness: srcs.map((x) => x.handedness).join(','),
      gameInput: { left: !!g.input.left.connected, right: !!g.input.right.connected },
      rt, fbSize: g.xrManager && g.xrManager.fbSize, fov, level: g.perf.spec.name, fixed: g.perf.gov.fixed >= 0,
    };
  });
  log('session ' + JSON.stringify(session));

  // A chase: PLAY_S simulated seconds, the next ball asked for every second.
  const play = (s) => page.evaluate((s) => {
    const g = window.__game, out = { frames: 0, states: [], balls: 0 };
    let last = null;
    for (let f = 0; f < s * 72; f++) {
      if (f % 72 === 0 && g.session && g.session.requestNext) g.session.requestNext();
      window.__step(1, 72);
      out.frames++;
      const st = g.session ? g.session.state : '-';
      if (st !== last) { out.states.push(st); if (st === 'live') out.balls++; last = st; }
    }
    return { frames: out.frames, states: out.states.join('>'), balls: out.balls, inXR: !!g.input.xr, fps: +g.stats.fps.toFixed(1) };
  }, s);
  await page.evaluate((hand) => { const g = window.__game; g.settings.batHand = g.settings.bowlArm = hand; g.actions.start('chase'); if (g.ui.menuOpen) g.ui.closeMenu(); }, process.env.HAND === 'left' ? 'left' : 'right');
  log('play ' + JSON.stringify(await play(playS)));
  await drawn();
  log('picture ' + await shot('xr_stereo'));

  // Vision correction, as the Settings page turns it on.
  await page.evaluate((rx) => {
    const g = window.__game, v = g.settings.vision;
    v.on = true; v.L.sph = rx; v.R.sph = rx; v.R.cyl = -0.75; v.R.axis = 90;
    g.applyVision();
  }, rx);
  const p2 = await play(playS);
  await drawn();
  const on = await page.evaluate(() => {
    const g = window.__game, V = g.vision, i = V ? V.info : null;
    return { active: g.visionActive(), info: i ? { R: i.R, views: i.views, live: i.live, eyes: i.eyes } : null, fps: +g.stats.fps.toFixed(1) };
  });
  on.play = p2;
  log('on ' + JSON.stringify(on));
  log('picture ' + await shot('xr_vision'));
  const bothEyes = !!(on.info && on.info.views === 2 && on.info.eyes && on.info.eyes.filter((e) => e && e.taps > 0).length === 2);
  log(`errors ${errors.length} ${JSON.stringify(errors.slice(0, 5))}`);
  log(`XR: errors=${errors.length} presenting=${presenting && session.presenting} inXR=${session.inXR && p2.inXR} views=${session.views} input=${session.inputSources} vision=${on.active && bothEyes}`);
}
