// Quick check that the harness works: start a chase, play 20 s of frames, a picture from the crease.
export const width = 960, height = 540;
export default async function ({ page, shot, step, log }) {
  await page.evaluate(() => { const g = window.__game; g.actions.start('chase'); if (g.ui.menuOpen) g.ui.closeMenu(); });
  const states = [];
  for (let i = 0; i < 20; i++) {
    await step(72);
    states.push(await page.evaluate(() => { const s = window.__game.session; return s ? s.state : '-'; }));
  }
  log('states', states.join(' '));
  await shot('crease');
  await page.evaluate(() => window.__cam(0, 1.7, -2.5, 0, 1.4, 18, 60));
  await shot('free_cam');
}
