// A fielder getting to a ball, picking it up and throwing it, as strips of pictures: the ball is hit to him in the real game.
//
//   KINDS=in,hard,past,wide AT=-0.4,-0.2,0,0.15,0.3,0.45,0.78,1.1 VIEWS=side,front SIZE=300x340 node tools/harness/run.mjs tools/harness/scenarios/pickups.mjs <out>
//
// KINDS: in (pushed into the covers: he comes in to it), hard (hit at a man), past (between two men: he chases it), soft (dead a few metres
// out), or `x:y:z` (its velocity off the bat, m/s). AT: s from when he has it in reach (`gather`). VIEWS: side, front (from the pitch), eye
// (from the batter's eyes, zoomed). One file a kind, <kind>.jpg; a line a kind: who, how fast he and the ball were, how long until the throw.
// env: SEED (1), CLOSE=1 (nearer), HAND=left, MISS=1 (a misfield: it jumps out of his hands; AT is from then) or 2 (it goes through him: a hard one).
import fs from 'node:fs';
import path from 'node:path';
export const [width, height] = (process.env.SIZE || '300x340').split('x').map(Number);
const VEL = { in: [9, 0.6, -12], hard: [15, 1.2, -24], past: [-21, 1.5, -13], soft: [6, 0.4, -7], leg: [-10, 0.8, -8], straight: [2.5, 0.8, -22], square: [18, 0.8, -1.5] };

export default async function ({ page, log, outDir, errors }) {
  const E = process.env, kinds = (E.KINDS || 'in,hard,past,soft').split(','), at = (E.AT || '-0.5,-0.3,-0.15,0,0.12,0.24,0.36,0.5,0.65,0.8,1.0,1.3').split(',').map(Number), views = (E.VIEWS || 'side,front').split(',');
  await page.evaluate(() => {
    const g = window.__game, R = g.renderer, render = R.render;
    g.perf.force('high'); window.__draw = (on) => { R.render = on ? render : () => {}; };
    const W = g.world, sub = W.substep.bind(W), launch = W.launch.bind(W);
    W.launch = (o) => {
      if (window.__force) {        // (the same legal full toss every time, as replays.mjs)
        const T = 0.62, p = o.pos, V = o.vel.constructor; o.vel = new V((0.05 - p.x) / T, (0.55 - p.y + 0.5 * 9.81 * T * T) / T, (-1.4 - p.z) / T); o.swing = 0; o.spin = new V(0, 0, 0);
        if (g.session) { g.session.noBall = false; g.session.wide = false; }
      }
      return launch(o);
    };
    W.substep = (t0, t1) => {
      const b = W.ball, F = window.__force;
      if (F && b.active && !b.batted && !b.thrown && b.pos.z > -1.5 && b.vel.z > 0) {
        b.vel.set(...F); b.batted = true; b.bouncesSinceBat = 0; b.lastBatTime = t0; b.rolling = false; b.stopped = false; b.maxHeightSinceBat = b.pos.y; window.__force = null;
        W.emit({ type: 'bat', t: t0, batId: 'player', quality: 0.95, isEdge: false, face: 'front', speedOut: b.vel.length(), batSpeed: 20, bladeSpeed: 20, load: 1, strength: 0.9, local: { x: 0, y: -0.3, z: 0.02 }, vel: b.vel.clone(), pos: b.pos.clone() });
      }
      return sub(t0, t1);
    };
    g.scene.traverse((o) => { if (o.isInstancedMesh && o.count > 300) o.visible = false; });       // (the crowd: quicker)
  });
  for (const kind of kinds) {
    const vel = VEL[kind] || kind.split(':').map(Number);
    const r = await page.evaluate(async ({ vel, at, views, seed, close, hand, miss }) => {
      const g = window.__game; window.__draw(false); await window.__seed(seed);
      Object.assign(g.settings, { ceremonies: 'off', replay: 'off', overs: 5, batHand: hand, commentary: false });
      if (g.session) g.actions.quit(); window.__step(4); g.actions.start('chase'); if (g.ui.menuOpen) g.ui.closeMenu(); window.__step(8); if (g.ui.menuOpen) g.ui.closeMenu();
      window.__force = vel; let i = 0;
      const s = g.session; for (; i < 2600 && !(s.field && s.field.logic.plan && s.hit && !window.__force); i++) window.__step(1, 72);
      if (i >= 2600) return { why: 'no hit' };
      const L = s.field.logic, shots = [], W = innerWidth, H = innerHeight; let tg = null, who = -1, info = null, cams = null;
      const now = () => g.simTime;
      if (miss) { const m = L.misfields; L.misfields = function (...a) { const r = this.rng; this.rng = () => (miss === 2 ? 0 : 0.0083); try { return m.apply(this, a); } finally { this.rng = r; } }; }
      for (let k = 0; k < 900; k++) {
        window.__step(1, 72); const p = L.plan, t = now();
        if (tg == null && miss && L.tally.misfields) { const f = L.fielders.find((q) => q.action && q.action.type === 'misfield'), b = window.__last || {}; tg = t; who = L.fielders.indexOf(f); info = { who: f.name, how: f.action.how, speed: +f.speed.toFixed(1), ball: b.v }; }
        if (tg == null && !miss && L.throw) { tg = t; who = L.fielders.indexOf(L.throw.f); const f = L.throw.f, b = window.__last || {}; info = { who: f.name, speed: +f.speed.toFixed(1), ball: b.v, dist: b.d }; }
        if (tg == null && g.world.ball.active && p && p.fi >= 0) { const b = g.world.ball, f = L.fielders[p.fi]; window.__last = { v: +Math.hypot(b.vel.x, b.vel.z).toFixed(1), d: +Math.hypot(b.pos.x - f.pos.x, b.pos.z - f.pos.z).toFixed(2) }; }
        const fi = tg == null ? (p ? p.fi : -1) : who; if (fi < 0) continue;
        const f = L.fielders[fi], b = g.world.ball, d = b.active ? Math.hypot(b.pos.x - f.pos.x, b.pos.z - f.pos.z) : 0, eta = b.active ? d / Math.max(3, Math.hypot(b.vel.x - f.vel.x, b.vel.z - f.vel.z)) : 0;
        if (tg != null && t > tg + at[at.length - 1] + 0.03) break;
        if (tg == null && eta > Math.max(0.2, 0.15 - at[0])) continue;
        if (k % 2 && !(miss && tg != null)) continue;
        // (the cameras go along with him, always looking the same way)
        if (!cams || tg == null) { const q = Math.atan2(-f.pos.x, -10 - f.pos.z), D = close ? 2.6 : 3.8; cams = { side: [Math.cos(q) * D, 1.1, -Math.sin(q) * D], front: [Math.sin(q) * D, 1.25, Math.cos(q) * D], back: [-Math.sin(q) * D, 1.6, -Math.cos(q) * D], eye: null }; }
        const hud = [g.ui.menu, g.ui.hud, g.ui.promptPanel, g.ui.hintPanel, g.ui.card, g.fieldMap && g.fieldMap.panel].filter((q) => q && q.mesh).map((q) => q.mesh).concat([g.ballFinder && g.ballFinder.arrowRoot, g.ballFinder && g.ballFinder.halo].filter(Boolean)), was = hud.map((q) => q.visible); hud.forEach((q) => { q.visible = false; });
        window.__draw(true); const A = g.fieldView.actors[fi], cx = A.h.root.position.x, cz = A.h.root.position.z, pics = [];
        for (const v of views) {
          const c = cams[v];
          if (c) window.__cam(cx + c[0], c[1], cz + c[2], cx, 0.85, cz, close ? 42 : 36); else window.__cam(0.3, 1.65, -0.6, cx, 0.9, cz, 2 * Math.atan(1.35 / Math.hypot(cx, cz)) * 57.3);
          const cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.getContext('2d').drawImage(g.renderer.domElement, 0, 0, W, H); pics.push(cv);
        }
        window.__draw(false); hud.forEach((q, j) => { q.visible = was[j]; }); shots.push({ t, pics });
      }
      window.__camOff && window.__camOff();
      if (tg == null) return { why: 'nobody got it', n: shots.length };
      const out = document.createElement('canvas'); out.width = W * at.length; out.height = H * views.length; const c = out.getContext('2d');
      at.forEach((a, j) => { let best = shots[0]; for (const q of shots) if (Math.abs(q.t - tg - a) < Math.abs(best.t - tg - a)) best = q; best.pics.forEach((p, v) => c.drawImage(p, W * j, H * v)); c.fillStyle = '#fff'; c.font = '18px sans-serif'; c.fillText((best.t - tg).toFixed(2), W * j + 6, 20); });
      const th = L.throw; info.until = th ? +(th.tStart - tg).toFixed(2) : 0; info.kind = th && th.kind; info.to = th && th.end;
      return { info, img: out.toDataURL('image/jpeg', 0.86).split(',')[1] };
    }, { vel, at, views, seed: +(E.SEED || 1), close: E.CLOSE === '1', hand: E.HAND || 'right', miss: +(E.MISS || 0) });
    if (r.img) fs.writeFileSync(path.join(outDir, `${kind.replace(/[^\w.-]/g, '_')}.jpg`), Buffer.from(r.img, 'base64'));
    log(kind, JSON.stringify(r.info || { why: r.why, n: r.n }));
  }
  log('errors', errors.length, errors.slice(0, 1).join('').slice(0, 300));
}
