// Your place in your own room (run.mjs XR=1; room.mjs): every way of putting yourself right -- Recenter in the menu, the grip held,
// the headset's own button -- from wherever you stand, whichever way you look, whatever the game is doing just then. After each one the
// crease has to be under you and the bowler in front of you, and it has to be so in the room: `off` m your place is from where you
// stand, `turn` degrees the pitch is from the way you look. And what is no such wish -- a glance round, a grip closed on the bat, tracking
// lost and found -- must leave everything where it is. Lines with FAIL are what must not be.
//
//   XR=1 node tools/harness/run.mjs tools/harness/scenarios/recentre.mjs <out>          (ONLY=enter,meta …: some of them; HAND=left)
import { enterHeadset } from './headset.mjs';
import { room } from './room.mjs';
export const width = +(process.env.W || 640), height = +(process.env.H || 360), xr = true;
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const NEAR = 0.06, STRAIGHT = 4;       // m, degrees: as good as right

export default async function ({ page, shot, log, errors }) {
  const wants = (k) => !ONLY.length || ONLY.includes(k);
  let bad = 0;
  await page.evaluate(async () => { await window.__seed(3); const g = window.__game; g.settings.ceremonies = 'off'; g.settings.replay = 'highlights'; g.perf.force('high'); window.__draw = g.renderer.render.bind(g.renderer); g.renderer.render = () => {}; });
  if (process.env.HAND) await page.evaluate((h) => { const g = window.__game; g.settings.batHand = g.settings.bowlArm = h; g.updateHands(); }, process.env.HAND);
  await room(page, { poly: [[-1.4, -1.2], [1.4, -1.2], [1.4, 1.2], [-1.4, 1.2]] });
  // Into VR looking well to the left of where you will play, as you do with a page beside you.
  await page.evaluate(() => { window.__enterYaw = 0.9; });
  await enterHeadset(page);
  await page.evaluate((h) => { const c = window.__xrDevice.controllers; window.__off = h === 'left' ? c.right : c.left; }, process.env.HAND || '');       // (the hand that is not the bat's: the grip that puts you right)
  const step = (n) => page.evaluate((n) => window.__room.step(n), n);
  const until = (pred, max) => page.evaluate(({ pred, max }) => { const f = new Function('g', 'return (' + pred + ')'); let i = 0; for (; i < max && !f(window.__game); i++) window.__room.step(1); return i; }, { pred, max });
  const stand = (x, z, yaw, dy = 0, pitch = 0) => page.evaluate((a) => window.__room.walk(...a), [x, z, yaw, dy, pitch]);
  // (between balls for as long as it takes: the next one is not bowled meanwhile)
  const calm = async () => { await until("g.session && g.session.state === 'idle'", 72 * 40); await page.evaluate(() => { const s = window.__game.session, was = s.update.bind(s); if (s.__calm) return; s.__calm = true; s.update = (...a) => { if (window.__calm && s.state === 'idle') s.timer = 99; return was(...a); }; }); await page.evaluate(() => { window.__calm = true; window.__game.session.timer = 99; }); };
  const off = () => page.evaluate(() => {
    const R = window.__room, h = R.head(), c = R.crease(), g = window.__game;
    let t = (c.yaw - h.yaw) * 180 / Math.PI; while (t > 180) t -= 360; while (t < -180) t += 360;
    return { off: +Math.hypot(c.x - h.x, c.z - h.z).toFixed(2), turn: +t.toFixed(1), edge: +R.edge(c.x, c.z).toFixed(2), state: g.state, ses: g.session && g.session.state, menu: g.ui.menuOpen ? g.ui.page : null, end: g.end, area: !!g.playArea, at: [R.toWorld(0, 0).x, R.toWorld(0, 0).z, g.rig.rotation.y] };
  });
  const say = async (name, o = null, near = NEAR, straight = STRAIGHT) => { o = o || await off(); const ok = o.off <= near && Math.abs(o.turn) <= straight; if (!ok) bad++; log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(46), JSON.stringify({ ...o, at: undefined })); return ok; };
  const grip = async (frames) => { await page.evaluate(() => window.__off.updateButtonValue('squeeze', 1)); await step(frames); await page.evaluate(() => window.__off.updateButtonValue('squeeze', 0)); await step(12); };
  const meta = async (lag, event = true) => { await page.evaluate((o) => window.__room.reset(o), { lag, event }); await step(lag + 110); };
  const chase = async () => { await page.evaluate(() => { const g = window.__game; g.actions.start('chase'); if (g.ui.menuOpen) g.ui.closeMenu(); }); await until("g.session && g.session.state === 'idle'", 72 * 20); };

  if (wants('enter')) {
    // In at 50 degrees to the left; round to the front in a second; then the game is chosen in the menu.
    await stand(0.3, 0.2, 0.9); await step(4);
    await page.evaluate(() => { const g = window.__game; g.endSession(); g.onXRStart('vr'); });
    await step(6);
    for (let i = 0; i <= 40; i++) { await stand(0.3, 0.2, 0.9 * (1 - i / 40)); await step(1); }
    await page.evaluate(() => { const g = window.__game; g.actions.safetyOk(); if (g.ui.page === 'calibrate') g.actions.calibSkip(); }); await step(20);
    await chase(); await step(5);
    await say('into VR looking aside, then a game started');
  } else await chase();
  await calm();
  if (wants('grip')) {
    await stand(-0.5, 0.3, -1.2); await step(20); await grip(100); await say('the grip held, turned 69 deg');
    await stand(0.4, -0.2, 2.6); await step(20); await grip(100); await say('the grip held, nearly right round');
    // (your crease moved about with the stick first)
    await page.evaluate(() => { const s = window.__game.session; if (s.crease) { s.crease.x = 0.7; s.crease.z = 0.6; } }); await step(10);
    await stand(0.1, 0.1, 0.4); await step(20); await grip(100); await say('the grip held after moving in the crease');
    // What is no wish to be put right: the grip closed for a moment; closed on the bat, both hands at it; and a look round.
    const same = async (name, was) => { const o = await off(), moved = Math.hypot(o.at[0] - was.at[0], o.at[1] - was.at[1]), turned = Math.abs(o.at[2] - was.at[2]) * 57.3, ok = moved < 0.01 && turned < 0.5; if (!ok) bad++; log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(46), JSON.stringify({ moved: +moved.toFixed(3), turned: +turned.toFixed(2) })); };
    let was = await off(); await stand(0.1, 0.1, 1.5); await grip(40); await step(60); await same('the grip closed for a moment, looking aside', was);
    await page.evaluate(() => { const c = window.__xrDevice.controllers, o = window.__off, R = (o === c.left ? c.right : c.left).position; o.position.set(R.x - 0.05, R.y + 0.1, R.z); }); await step(3); await grip(200); await same('the grip closed on the bat, looking aside', was);
  }
  if (wants('lose')) {
    // The ground stays where it was round you: the bowler as far off and as straight ahead as before.
    const see = () => page.evaluate(() => { const g = window.__game, h = g.input.headPose, q = h.q; return [h.p.x, h.p.z, Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y))]; });
    for (const [x, z, a] of [[0.6, -0.4, 0.5], [-1.4, 0.8, -2.2], [0.05, 0.02, 3]]) {
      await stand(0.2, 0.1, 0.3); await step(20);
      const a0 = await see(); await page.evaluate((v) => window.__room.lose(...v), [x, z, a]); await step(30);
      const a1 = await see(), moved = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]), turned = Math.abs(Math.atan2(Math.sin(a1[2] - a0[2]), Math.cos(a1[2] - a0[2]))) * 57.3, ok = moved < 0.02 && turned < 0.5; if (!ok) bad++;
      log((ok ? 'ok   ' : 'FAIL ') + `tracking found again ${Math.hypot(x, z).toFixed(1)} m, ${Math.round(a * 57.3)} deg away`.padEnd(46), JSON.stringify({ moved: +moved.toFixed(3), turned: +turned.toFixed(2) }));
    }
    await step(200); await grip(110); await say('the grip held after that');
  }
  if (wants('menu')) {
    // The menu opened, then you turn to where you want the pitch, and press it there.
    for (const id of ['realign', 'recenter']) {
      await stand(-0.2, 0.2, 0.2); await step(5);
      await page.evaluate(() => window.__game.ui.openMenu('main')); await step(10);
      // (the button is up on the right of the page: that is where you look as you press it)
      const has = await page.evaluate((id) => { const w = window.__game.ui.menu.widgets.find((q) => q.id === id); return !!w; }, id);
      if (!has) { log('     (no button ' + id + ')'); await page.evaluate(() => window.__game.ui.closeMenu()); continue; }
      await stand(-0.2, 0.2, 0.2 - 0.26, 0, 0.1); await step(5);
      await page.evaluate((id) => { const w = window.__game.ui.menu.widgets.find((q) => q.id === id); w.onClick(); }, id);
      await step(10); await stand(-0.2, 0.2, 1.5); await step(260);
      await say(`the menu's "${id}", then you look 86 deg to the left`);
      await page.evaluate(() => window.__game.ui.closeMenu()); await step(5);
    }
  }
  if (wants('meta')) {
    let k = 0;
    for (const lag of [0, 1, 2, 3, 5, 12, 30]) { await stand(k % 2 ? 0.6 : -0.6, k % 3 ? 0.4 : -0.4, k++ * 1.1 - 2); await step(20); await meta(lag); await say(`the Meta button, the poses ${lag} frames after the word`); }
    await stand(0.5, 0.5, -1.9); await step(20); await meta(0, false); await say('the Meta button, and no word of it');
    await page.evaluate(() => window.__game.ui.openMenu('main')); await step(10); await stand(-0.4, 0.1, 0.7); await step(10); await meta(4); await say('the Meta button with the menu open');
    await page.evaluate(() => window.__game.ui.closeMenu()); await step(10);
    const area = await page.evaluate(() => { const g = window.__game, A = g.playArea; return A ? { room: +A.spot.room.toFixed(2) } : null; });
    if (!area) bad++;
    log((area ? 'ok   ' : 'FAIL ') + 'the play area is still known', JSON.stringify(area));
  }
  if (wants('replay')) {
    // A replay on: the button in the middle of it; afterwards you are in your place.
    await page.evaluate(() => { window.__calm = false; window.__game.session.timer = 1; });
    await page.evaluate(() => { const g = window.__game, W = g.world, sub = W.substep.bind(W); window.__four = true; W.substep = (a, b) => { const q = W.ball; if (window.__four && q.active && !q.batted && !q.thrown && q.pos.z > -1.5 && q.vel.z > 0) { window.__four = false; q.vel.set(-14, 6, -26); q.batted = true; q.bouncesSinceBat = 0; q.lastBatTime = a; q.maxHeightSinceBat = q.pos.y; W.emit({ type: 'bat', t: a, batId: 'player', quality: 0.95, isEdge: false, face: 'front', speedOut: 30, batSpeed: 26, bladeSpeed: 26, load: 1, strength: 0.9, local: { x: 0, y: -0.3, z: 0.02 }, vel: q.vel.clone(), pos: q.pos.clone(), incoming: q.vel.clone() }); } return sub(a, b); }; });
    await stand(0.2, 0.1, 0.1); await step(10);
    await page.evaluate(() => window.__off.updateButtonValue(window.__off === window.__xrDevice.controllers.left ? 'x-button' : 'a-button', 1)); await step(3); await page.evaluate(() => window.__off.updateButtonValue(window.__off === window.__xrDevice.controllers.left ? 'x-button' : 'a-button', 0));
    const n = await until('g.replay.active', 72 * 40);
    const on = await page.evaluate(() => window.__game.replay.active);
    if (!on) { bad++; log('FAIL no replay came', n); } else {
      await step(60);
      // (where you see it from, and by how much the way you look is off the replay's own)
      const eye = () => page.evaluate(() => { const g = window.__game, R = g.replay, h = g.input.headPose, q = h.q, a = R.at; return { on: R.active, shot: R.shotNow, from: +Math.hypot(h.p.x - a.ex, h.p.z - a.ez).toFixed(2), aside: +(Math.atan2(Math.sin(Math.atan2(-2 * (q.x * q.z + q.w * q.y), -(1 - 2 * (q.x * q.x + q.y * q.y))) - a.way), Math.cos(Math.atan2(-2 * (q.x * q.z + q.w * q.y), -(1 - 2 * (q.x * q.x + q.y * q.y))) - a.way)) * 57.3).toFixed(1) }; });
      const a = await eye();
      await stand(-0.2, 0.3, 0.5); await page.evaluate(() => window.__room.reset({ lag: 5 })); await step(12);
      const b = await eye(), ok = b.on && b.from < 0.1 && Math.abs(b.aside) < STRAIGHT; if (!ok) bad++;
      log((ok ? 'ok   ' : 'FAIL ') + 'in a replay: still where it is seen from, looking its way', JSON.stringify({ before: a, after: b }));
      await until('!g.replay.active', 72 * 12); await step(30);
      await say('after a replay in which the button was held');
    }
  }
  if (wants('catch')) {
    await page.evaluate(() => { const g = window.__game; g.endSession(); g.actions.catching('deep'); if (g.ui.menuOpen) g.ui.closeMenu(); });
    await stand(0.2, 0.1, 0.3);
    await until("g.session.state === 'flight' && g.session.run && g.session.run.state === 'live'", 72 * 30);
    const at = () => page.evaluate(() => { const g = window.__game, o = g.viewOverride, h = g.input.headPose.p, q = g.input.headPose.q; return { on: !!o, from: o ? +Math.hypot(h.x - o.x, h.z - o.z).toFixed(2) : null, x: h.x, z: h.z, aside: o ? +(Math.acos(Math.min(1, (-2 * (q.x * q.z + q.w * q.y) * o.dirX - (1 - 2 * (q.x * q.x + q.y * q.y)) * o.dirZ) / Math.hypot(o.dirX, o.dirZ))) * 57.3).toFixed(1) : null }; });
    const a = await at();
    await page.evaluate(() => window.__off.updateButtonValue('squeeze', 1)); await step(84);
    const b = await at(); await page.evaluate(() => window.__off.updateButtonValue('squeeze', 0));
    const ok = !b.on || b.from < 6; if (!ok) bad++;
    log((ok ? 'ok   ' : 'FAIL ') + 'a grip held while you wait under a skier: m you were moved', JSON.stringify({ before: a, after: b }));
    await until("g.session.state === 'wait'", 72 * 30); await step(5);
    await stand(-0.6, 0.5, -0.9); await step(5); const c0 = await at(); await meta(4);
    const c = await at(), moved = +Math.hypot(c.x - c0.x, c.z - c0.z).toFixed(2); const ok2 = c.on && moved < 0.1 && c.aside < STRAIGHT; if (!ok2) bad++;
    log((ok2 ? 'ok   ' : 'FAIL ') + 'the Meta button where you wait for a catch: m you were moved, degrees from the way it comes', JSON.stringify({ moved, aside: c.aside }));
    await page.evaluate(() => { const g = window.__game; g.endSession(); g.ui.openMenu('main'); }); await step(5);
  }
  if (wants('bowl')) {
    await page.evaluate(() => { const g = window.__game; g.actions.start('bowlnets'); if (g.ui.menuOpen) g.ui.closeMenu(); }); await until("g.session && g.session.state === 'ready'", 72 * 20);
    const mark = async () => page.evaluate(() => { const g = window.__game, h = g.input.headPose, q = h.q, z = -(1 - 2 * (q.x * q.x + q.y * q.y)), x = -2 * (q.x * q.z + q.w * q.y); return { x: +(h.p.x - 0.75).toFixed(2), z: +(h.p.z + 19.6 - g.rigOffset.z).toFixed(2), turn: +(Math.atan2(x, z) * 57.3).toFixed(1) }; });
    for (const [name, act] of [['the grip held at your mark', () => grip(100)], ['the Meta button at your mark', () => meta(4)]]) {
      await stand(0.5, -0.3, -1.4); await step(20); await act();
      const m = await mark(), ok = Math.hypot(m.x, m.z) < NEAR && Math.abs(m.turn) < STRAIGHT; if (!ok) bad++;
      log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(46), JSON.stringify(m));
    }
  }
  log('RECENTRE:', bad ? `${bad} FAILED` : 'all ok', 'errors', errors.length, errors.slice(0, 3).join(' | '));
}
