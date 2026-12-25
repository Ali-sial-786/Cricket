// A player in the emulated headset (run.mjs XR=1): into VR, and two controllers moved by a script. For other scenarios:
//
//   import { enterHeadset } from './headset.mjs';
//   await enterHeadset(page);                in VR, the first pages passed, frames stepped on the simulated clock from here on
//   … window.__headset.frame()               in the page, before every __step(1): head, hands and buttons of this frame
//
// Batting: the bat held up as the bowler comes in, swung through the ball as it arrives, X for the next ball (or a run).
// Bowling: run in (GRIP), the ball held (trigger), the arm over, let go at the top; hands low for a catch after it.
// performance.now() is the simulated clock from then on (IWER stamps its frames with it); the real one: window.__real().
export async function enterHeadset(page, { tall = 1.62 } = {}) {
  await page.evaluate((tall) => {
    window.__real = () => Performance.prototype.now.call(performance);
    window.__manual(true); performance.now = () => window.__simT;
    window.__xrDevice.position.set(0, tall, 0);
    window.__game.requestXR('vr');
  }, tall);
  for (let i = 0; i < 100; i++) { await page.waitForTimeout(100); if (await page.evaluate(() => { window.__step(1); return !!window.__game.input.xr; })) break; }
  await page.evaluate(installHeadset, tall);
  return page.evaluate(() => { const g = window.__game; g.actions.safetyOk(); window.__step(3); if (g.state === 'calibrate' || g.ui.page === 'calibrate') g.actions.calibSkip(); window.__step(20); return !!g.input.xr; });
}

function installHeadset(tall) {
  const g = window.__game, d = window.__xrDevice, R = d.controllers.right, L = d.controllers.left;
  const put = (o, x, y, z, q) => { o.position.set(x, y, z); o.quaternion.set(q[0], q[1], q[2], q[3]); };
  const rx = (a) => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)], ry = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
  const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  let f = 0, swing = -1, arm = 0, wait = 0;
  const press = (c, id, on) => c.updateButtonValue(id, on ? 1 : 0);
  window.__headset = {
    reset() { f = arm = wait = 0; swing = -1; for (const b of ['trigger', 'squeeze', 'a-button', 'b-button']) press(R, b, 0); for (const b of ['trigger', 'squeeze', 'x-button', 'y-button']) press(L, b, 0); },
    frame() {
      const s = g.session, b = g.world.ball, menu = g.ui.menuOpen; f++;
      put(d, 0.03 * Math.sin(f * 0.031), tall + 0.01 * Math.sin(f * 0.05), 0.02, mul(ry(-0.12 + 0.05 * Math.sin(f * 0.02)), rx(-0.1)));
      const x = f % 72 < 3 && s && !menu && (s.isBowling ? s.state === 'settle' : true);       // (the next ball)
      press(L, 'x-button', x);
      if (s && s.isBowling) {
        // (a few frames with nothing held first: a button that was down already does not start a run-up)
        const ready = s.state === 'ready' && !menu && !g.ceremony.active, go = ready && ++wait > 5;
        if (!ready) wait = 0;
        if (go && s.run && s.run.canRelease) arm++;                                              // (the last stride: the arm comes over)
        else if (arm > 0) arm = s.state === 'live' ? arm + 1 : 0;
        const u = Math.min(1, arm / 16), a = -2.4 + 4.6 * u;                                     // from behind and below, over the top, down in front
        press(R, 'squeeze', go); press(R, 'trigger', go && a < 0.25);
        if (go && arm > 60) { wait = arm = 0; }                                                  // (it did not go: once more from the mark)
        if (s.state === 'live' && arm > 40) put(R, 0.12, 0.95, -0.38, rx(-0.6));
        else put(R, 0.24, tall - 0.2 + 0.64 * Math.cos(a), -0.05 - 0.64 * Math.sin(a), rx(-a));
        put(L, -0.16, s.state === 'live' ? 0.95 : 1.1, -0.36, rx(-0.5));
        return;
      }
      if (swing < 0 && s && s.state === 'live' && b.active && b.pos.z > -5.2 && b.vel.z > 0) swing = 0;
      if (swing >= 0 && ++swing > 70) swing = -1;
      const u = swing < 0 ? 0 : Math.min(1, swing / 20), a = -0.9 + 2.6 * u * u * (3 - 2 * u);    // down and through
      put(R, 0.17, 0.98 - 0.12 * Math.sin(u * 3), -0.18 - 0.4 * u, mul(ry(0.1), rx(-a)));
      put(L, 0.12, 1.08 - 0.12 * Math.sin(u * 3), -0.2 - 0.4 * u, mul(ry(0.12), rx(-a)));
    },
  };
}
