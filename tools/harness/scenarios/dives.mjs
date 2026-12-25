// A fielder going full length for a ball along the ground (src/game/diving.js), as strips of pictures: it is hit past him in the real game.
//
//   KINDS=mid-off:2.2:20,mid-on:-2.4:16:beaten VIEWS=side,front AT=-0.15,0,0.1,0.2,0.3,0.45,0.7,1.0,1.3,1.6 SIZE=300x260 node tools/harness/run.mjs tools/harness/scenarios/dives.mjs <out>
//
// KINDS: who, how wide of him it goes (m, + to the batter's right), how fast (m/s off the bat), what comes of it (stop, hand, beaten; catch, drop; left out:
// as it falls), and for one in the air how high it is as it gets that far (m). AT: s from the moment he goes. VIEWS: side (across the ball's line), front (up the line, from the bat), back, eye (from the batter's eyes, zoomed).
// One file a kind; a line a kind: how far he stretched, how fast the ball was, when he threw. env: SEED (1), HAND=left, CLOSE=1, PACE=1 (a fast bowler: the keeper and his slip stand back).
import fs from 'node:fs';
import path from 'node:path';
export const [width, height] = (process.env.SIZE || '300x260').split('x').map(Number);

export default async function ({ page, log, outDir, errors }) {
  const E = process.env, kinds = (E.KINDS || 'mid-off:2.2:20,mid-on:-2.4:18:hand').split(','), at = (E.AT || '-0.15,0,0.1,0.2,0.3,0.45,0.7,1.0,1.3,1.6').split(',').map(Number), views = (E.VIEWS || 'side,front').split(',');
  if (E.PACE) await page.evaluate(async () => { const { AIBowler } = await import('/src/game/aiBowler.js'); AIBowler.prototype.bowlerForOver = function () { return this.attack.find((a) => !a.spinner); }; });
  await page.evaluate(() => {
    const g = window.__game, R = g.renderer, render = R.render;
    g.perf.force('high'); window.__draw = (on) => { R.render = on ? render : () => {}; };
    const W = g.world, sub = W.substep.bind(W), launch = W.launch.bind(W);
    W.launch = (o) => {
      if (window.__force) {        // (the same legal full toss every time, as pickups.mjs)
        const T = 0.62, p = o.pos, V = o.vel.constructor; o.vel = new V((0.05 - p.x) / T, (0.55 - p.y + 0.5 * 9.81 * T * T) / T, (-1.4 - p.z) / T); o.swing = 0; o.spin = new V(0, 0, 0);
        if (g.session) { g.session.noBall = false; g.session.wide = false; }
      }
      return launch(o);
    };
    W.substep = (t0, t1) => {
      const b = W.ball, F = window.__force;
      if (F && b.active && !b.batted && !b.thrown && b.pos.z > -1.5 && b.vel.z > 0) {
        if (/keeper|slip|gully/.test(F.who)) b.pos.x = 0.5;       // (past the stumps, not onto them)
        const f = g.session.field.logic.fielders.find((x) => x.name === F.who), dx = f.pos.x - b.pos.x, dz = f.pos.z - b.pos.z, d = Math.hypot(dx, dz), a = Math.atan2(dx, -dz) + F.wide / d;
        let up = -0.6;
        if (F.high != null) for (up = 0; up < 20; up += 0.1) {             // (how steeply up, for it to be that high there: with the air's drag)
          let x = 0, y = b.pos.y, u = F.v, w = up; for (let i = 0; i < 1500 && x < d; i++) { const h = 1 / 240, k = 0.0066 * Math.hypot(u, w); u -= k * u * h; w -= (9.81 + k * w) * h; x += u * h; y += w * h; }
          if (y >= F.high) break;
        }
        b.vel.set(Math.sin(a) * F.v, up, -Math.cos(a) * F.v); b.batted = true; b.bouncesSinceBat = 0; b.lastBatTime = t0; b.rolling = false; b.stopped = false; b.maxHeightSinceBat = b.pos.y; window.__forced = F; window.__force = null;
        W.emit({ type: 'bat', t: t0, batId: 'player', quality: 0.95, isEdge: false, face: 'front', speedOut: b.vel.length(), batSpeed: 20, bladeSpeed: 20, load: 1, strength: 0.9, local: { x: 0, y: -0.3, z: 0.02 }, vel: b.vel.clone(), pos: b.pos.clone(), assist: 0 });
      }
      return sub(t0, t1);
    };
    g.scene.traverse((o) => { if (o.isInstancedMesh && o.count > 300) o.visible = false; });       // (the crowd: quicker)
  });
  for (const kind of kinds) {
    const [who, wide, v, got, high] = kind.split(':');
    const r = await page.evaluate(async ({ F, at, views, seed, close, hand }) => {
      const g = window.__game; window.__draw(false); await window.__seed(seed);
      Object.assign(g.settings, { ceremonies: 'off', replay: 'off', overs: 5, batHand: hand, commentary: false });
      if (g.session) g.actions.quit(); window.__step(4); g.actions.start('chase'); if (g.ui.menuOpen) g.ui.closeMenu(); window.__step(8); if (g.ui.menuOpen) g.ui.closeMenu();
      window.__force = F; let i = 0;
      const s = g.session; for (; i < 2600 && !(s.field && s.field.logic.plan !== undefined && s.hit && !window.__force); i++) window.__step(1, 72);
      if (i >= 2600) return { why: 'no hit' };
      const L0 = s.field.logic; if (F.air !== null) L0.tryCatch = () => F.air === 1;
      const L = s.field.logic, shots = [], W = innerWidth, H = innerHeight; let near = 99, nearAt = 0, t0 = null, fi = L.fielders.findIndex((f) => f.name === F.who), info = null, cams = null;
      for (let k = 0; k < 700; k++) {
        window.__step(1, 72); const t = g.simTime, S = L.stop, b = g.world.ball, C = t0 == null && L.fielders.find((x) => x.action && x.action.type === 'catch' && x.action.dive && !x.action.stop && x.action.t0 > t - 0.1);
        if (C) { t0 = C.action.t0; fi = L.fielders.indexOf(C); info = { who: C.name, stretch: +C.action.stretch.toFixed(2), y: +C.action.target.y.toFixed(2), run: +C.speed.toFixed(1), success: C.action.success }; }
        if (S && t0 == null) { t0 = S.act.t0; fi = L.fielders.indexOf(S.f); if (F.got != null) S.got = F.got; info = { who: S.f.name, stretch: +S.act.stretch.toFixed(2), lead: +S.act.lead.toFixed(2), ball: +Math.hypot(b.vel.x, b.vel.z).toFixed(1), y: +S.act.target.y.toFixed(2), run: +S.f.speed.toFixed(1), got: S.got }; }
        if (t0 != null && t > t0 + at[at.length - 1] + 0.03) break;
        const f = L.fielders[fi], dn = b.active ? Math.hypot(b.pos.x - f.pos.x, b.pos.z - f.pos.z) : 99; if (dn < near) { near = dn; nearAt = b.pos.y; } if (t0 == null && !(b.active && Math.hypot(b.pos.x - f.pos.x, b.pos.z - f.pos.z) < 22)) continue;
        if (k % 2 && t0 == null) continue;
        if (!cams || t0 == null) { const q = Math.atan2(-f.pos.x, -10 - f.pos.z), D = close ? 2.8 : 4; cams = { side: [Math.cos(q) * D, 1.2, -Math.sin(q) * D], front: [Math.sin(q) * D, 1.3, Math.cos(q) * D], back: [-Math.sin(q) * D, 1.3, -Math.cos(q) * D] }; }
        const hud = [g.ui.menu, g.ui.hud, g.ui.promptPanel, g.ui.hintPanel, g.ui.card, g.fieldMap && g.fieldMap.panel].filter((q) => q && q.mesh).map((q) => q.mesh).concat([g.ballFinder && g.ballFinder.arrowRoot, g.ballFinder && g.ballFinder.ring].filter(Boolean)), was = hud.map((q) => q.visible); hud.forEach((q) => { q.visible = false; });
        window.__draw(true); const A = g.fieldView.actors[fi], cx = A.h.root.position.x, cz = A.h.root.position.z, pics = [];
        for (const v of views) {
          const c = cams[v];
          if (c) window.__cam(cx + c[0], c[1], cz + c[2], cx, 0.7, cz, close ? 46 : 42); else window.__cam(0.3, 1.65, -0.6, cx, 0.9, cz, 2 * Math.atan(1.8 / Math.hypot(cx, cz)) * 57.3);
          const cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.getContext('2d').drawImage(g.renderer.domElement, 0, 0, W, H); pics.push(cv);
        }
        window.__draw(false); hud.forEach((q, j) => { q.visible = was[j]; }); shots.push({ t, pics });
      }
      window.__camOff && window.__camOff();
      if (t0 == null) return { why: 'no dive', n: shots.length, end: L.outcome || L.message || null, near: +near.toFixed(2), at: +nearAt.toFixed(2) };
      const out = document.createElement('canvas'); out.width = W * at.length; out.height = H * views.length; const c = out.getContext('2d');
      at.forEach((a, j) => { let best = shots[0]; for (const q of shots) if (Math.abs(q.t - t0 - a) < Math.abs(best.t - t0 - a)) best = q; best.pics.forEach((p, v) => c.drawImage(p, W * j, H * v)); c.fillStyle = '#fff'; c.font = '16px sans-serif'; c.fillText(a.toFixed(2), W * j + 6, 18); });
      const th = L.throw; info.throws = th ? +(th.tStart - t0).toFixed(2) : null; info.kind = th && th.kind;
      return { info, img: out.toDataURL('image/jpeg', 0.86).split(',')[1] };
    }, { F: { who, wide: +wide, v: +v, high: high ? +high : null, got: got ? { stop: 2, hand: 1, beaten: 0, catch: 2, drop: 0 }[got] : null, air: got === 'catch' ? 1 : got === 'drop' ? 0 : null }, at, views, seed: +(E.SEED || 1), close: E.CLOSE === '1', hand: E.HAND || 'right' });
    if (r.img) fs.writeFileSync(path.join(outDir, `${kind.replace(/[^\w.-]/g, '_')}.jpg`), Buffer.from(r.img, 'base64'));
    log(kind, JSON.stringify(r.info || r));
  }
  log('errors', errors.length, errors.slice(0, 1).join('').slice(0, 300));
}
