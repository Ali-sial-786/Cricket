// Catches you run to yourself (src/game/catchMove.js), played by a script that does what people do: eyes on the ball, the stick -- or the
// keys -- to where the ring and the arrow say it comes down (a moment to find it first, never quite straight), hands up for it, or the mouse on
// it, full length when it is told to. In Catching practice, or in a match you bowl in. A line per ball; the card's numbers at the end.
//
//   XR=1 node tools/harness/run.mjs tools/harness/scenarios/catches.mjs <out>            in the headset (IWER); without XR=1 on a monitor
//   DRILL=mixed,lives,ring,deep,steepler,rope,match   which (default mixed); LEVEL=easy,medium,hard; HAND=left; SEED (1); BALLS (all of them)
//   SHOTS=1   pictures: before it is hit, on the way, under it, the dive, the catch, the card; PICS=5 or PICS=4,9: of which balls (the first three)
//   LATE=0.6  s (real) slower off the mark than most; MISS=1 hands kept down; STAND=1 "Run to your catches" off
//   HITS='3:7:0:3.2;…'   (a match) where he hits them: whose way (0 the nearest man), m across to that man's left, m on past him, s in the air
//   EVERY=26  frames from one picture of a replay to the next; WHAT=1 a line, every other frame, of what the man who is you does as you dive
import { enterHeadset } from './headset.mjs';
export const xr = process.env.XR === '1';
export const width = +(process.env.W || (xr ? 1032 : 1280)), height = +(process.env.H || (xr ? 552 : 720));
const E = process.env, DRILLS = (E.DRILL || 'mixed').split(','), SHOTS = E.SHOTS === '1', MOST = +(E.BALLS || 999), PICS = (E.PICS || '1,2,3').split(',').map(Number);

export default async function ({ page, shot, log, errors }) {
  await page.evaluate(async ({ seed, level, hand, stand }) => {
    await window.__seed(seed);
    const g = window.__game; g.settings.ceremonies = 'off'; g.settings.replay = 'off'; g.settings.difficulty = level; g.perf.force('high');
    g.settings.batHand = g.settings.bowlArm = hand; g.settings.runCatch = !stand; g.updateHands();
    window.__draw = g.renderer.render.bind(g.renderer);
  }, { seed: +(E.SEED || 1), level: E.LEVEL || 'medium', hand: E.HAND || 'right', stand: E.STAND === '1' });
  if (xr) await enterHeadset(page); else await page.evaluate(() => { window.__real = () => performance.now(); window.__manual(true); window.__game.actions.safetyOk(); window.__step(5); });
  await page.evaluate(() => { const g = window.__game; g.settings.difficulty = g.settings.difficulty; g.applyDifficulty && g.applyDifficulty(); });
  await page.evaluate(install, { xr, late: +(E.LATE || 0), miss: E.MISS === '1' });
  // (what has been made ready for the graphics chip: with SHOTS=1, whatever was not until it was drawn in play -- a frame lost, on the headset)
  const ready = () => page.evaluate(() => { const g = window.__game, I = g.renderer.info; return [I.programs.map((p) => p.name || p.type || '?'), I.memory.textures, I.memory.geometries]; }), had = await ready();
  // n frames, not drawn; or until something is so
  const until = (pred, max) => page.evaluate(({ pred, max }) => { const f = new Function('g', 'P', 'return (' + pred + ')'), g = window.__game, P = window.__player; g.renderer.render = () => {}; let i = 0; for (; i < max && !f(g, P); i++) P.step(); return i; }, { pred, max });
  const pic = async (name) => { if (!SHOTS) return; await page.evaluate(() => { const g = window.__game; g.renderer.render = window.__draw; for (let i = 0; i < 3; i++) window.__player.step(); }); await shot(name); await page.evaluate(() => { window.__game.renderer.render = () => {}; }); };
  const drive = async (max) => { for (let left = max; left > 0; left -= 600) { const n = await until('P.stop', Math.min(600, left)); if (n < 600) return; } };
  void drive;
  // The man who is you, from your dive until `end`: s since you went, his hips and head (m up, m from you), what he is at.
  const man = async (end) => {
    await until(`${end} || g.legs.air.on`, 72 * 20);
    const rows = await page.evaluate(({ end }) => {
      const g = window.__game, f = new Function('g', 'return (' + end + ')'), F = g.session.field, out = [], h = g.input.headPose.p;
      g.renderer.render = () => {};
      for (let i = 0; i < 72 * 6 && !f(g) && out.length < 90; i++) {
        window.__player.step();
        const c = F.catch, a = c && g.fieldView.actors[c.fi], b = a && a.h.bones; if (i % 4 || !b) continue;
        const at = (n) => (b[n] ? b[n].getWorldPosition(b[n].position.clone()) : null), H = at('hips') || at('pelvis'), K = at('head'), A = c.f.action, d = c.dive || A;
        out.push(`${(d && d.t0 != null ? g.simTime - d.t0 : 0).toFixed(2)}s ${A ? `${A.type}${A.lead > 0 ? '*' : ''}` : '-'} hips ${H ? `${H.y.toFixed(2)}` : '?'} head ${K ? K.y.toFixed(2) : '?'} off ${Math.hypot(c.f.pos.x - h.x, c.f.pos.z - h.z).toFixed(2)} v ${c.f.speed.toFixed(1)} eyes ${h.y.toFixed(2)} x${g.timeScale.toFixed(2)}`);
      }
      return out;
    }, { end });
    for (const r of rows) log('            ', r);
  };
  for (const D of DRILLS) {
    let k = 0;
    if (D !== 'match') {
      await page.evaluate((d) => { const g = window.__game; g.endSession(); g.actions.catching(d); if (g.ui.menuOpen) g.ui.closeMenu(); window.__player.reset(); }, D);
      for (; k < MOST; k++) {
        if (await until("g.session.done || g.session.state === 'wait'", 72 * 12) >= 72 * 12) { log('FAIL no ball', D, k); break; }
        if (await page.evaluate(() => window.__game.session.done)) break;
        const p = SHOTS && PICS.includes(k + 1);
        if (p) { await until("g.session.hitT - g.simTime < 0.25 || g.session.state !== 'wait'", 300); await pic(`${D}_${k + 1}a_wait`); }
        await until("g.session.state !== 'wait' && (g.session.state !== 'flight' || g.session.run.state === 'live')", 72 * 6);
        if (p) {
          await until("g.session.state !== 'flight' || P.live > 1", 72 * 8); await pic(`${D}_${k + 1}b_run`);
          await until("g.session.state !== 'flight' || g.session.run.under || g.session.run.diveNow || g.session.run.tArrive - g.simTime < 0.25", 72 * 12); await pic(`${D}_${k + 1}c_${await page.evaluate(() => (window.__game.session.run.diveNow ? 'now' : 'under'))}`);
          await until('g.session.state !== "flight" || g.legs.air.on && g.legs.drop > 0.5', 72 * 3); if (await page.evaluate(() => window.__game.legs.air.on)) await pic(`${D}_${k + 1}d_dive`);
        }
        await until("g.session.state !== 'flight'", 72 * 20);
        if (p) { await until('false', 12); await pic(`${D}_${k + 1}e_after`); }
        log(D, String(k + 1).padStart(2), await page.evaluate(() => window.__player.tell()));
        await until("g.session.state !== 'after'", 72 * 5);
      }
      if (await page.evaluate(() => window.__game.session.done)) {
        log(`${D}: `, await page.evaluate(() => { const S = window.__game.session.score; return JSON.stringify({ points: S.points, caught: `${S.caught}/${S.balls}`, streak: S.bestRun, longest: +S.longest.toFixed(1), dives: S.dives, hands: S.hands, title: window.__game.resultInfo && window.__game.resultInfo.title }); }));
        await until('false', 90); await pic(`${D}_card`);
        log(`${D}  the card is`, await page.evaluate(() => { const g = window.__game, m = g.ui.menu.mesh, h = g.input.headPose.p; return `${m.visible ? 'up' : 'NOT UP'}, ${Math.hypot(m.position.x - h.x, m.position.z - h.z).toFixed(2)} m from your eyes`; }));
        await page.evaluate(() => { const g = window.__game; g.ui.go('catching'); }); await pic(`${D}_menu`);
      }
      continue;
    }
    // A match: you bowl the last over -- a last over without an end -- and the ball goes up off his bat: where to, by the list: whose way (of the
    // field as it is set: the MEN'th of them, nearest first), m from him (across to his left, on past him), s in the air.
    const HITS = (E.HITS ? E.HITS.split(';') : ['1:0:9:3.4', '3:7:0:3.2', '5:-10:-3:3.8', '8:0:-9:3.6', '7:12:4:4.4', '4:2.6:0:1.2', '6:-5:14:4.2', '2:-1.8:0:0.95', '8:6:5:3.3', '0:3:3:4.4']).map((q) => q.split(':').map(Number)).slice(0, MOST);
    await page.evaluate(async () => {
      const { aimBall } = await import('/src/game/catchPractice.js');
      window.__aim = ([n, x, z, T]) => {
        const g = window.__game, F = g.session.field.logic.fielders.filter((f) => !f.keeper && !f.bowler).sort((a, b) => Math.hypot(a.home.x, a.home.z) - Math.hypot(b.home.x, b.home.z)), f = F[Math.min(n, F.length - 1)], l = Math.hypot(f.pos.x, f.pos.z), ux = f.pos.x / l, uz = f.pos.z / l;
        const P = { x: f.pos.x - uz * x + ux * z, y: 1.5, z: f.pos.z + ux * x + uz * z }, r = aimBall({ x: 0.05, y: 0.85, z: -2.6 }, P, T); return { who: f.name, v: [r.vel.x, r.vel.y, r.vel.z], at: [P.x, P.z] };
      };
      const g = window.__game, W = g.world, sub = W.substep.bind(W), launch = W.launch.bind(W);
      g.endSession(); g.settings.replay = 'highlights'; g.actions.start('over'); if (g.ui.menuOpen) g.ui.closeMenu();
      // (every ball the same full toss, and the shot put on it as it gets to him)
      W.launch = (o) => {
        if (window.__force) { const T = 0.62, p = o.pos, V = o.vel.constructor; o.vel = new V((0.05 - p.x) / T, (0.55 - p.y + 0.5 * 9.81 * T * T) / T, (-1.4 - p.z) / T); o.swing = 0; o.spin = new V(0, 0, 0); }
        return launch(o);
      };
      W.substep = (t0, t1) => {
        const b = W.ball, F = window.__force;
        if (F && g.aiBat) g.aiBat.enabled = false;
        if (F && b.active && !b.batted && !b.thrown && b.pos.z > -2.65 && b.vel.z > 0) {
          b.vel.set(...F); b.batted = true; b.bouncesSinceBat = 0; b.lastBatTime = t0; b.rolling = false; b.stopped = false; b.maxHeightSinceBat = b.pos.y; window.__force = null;
          W.emit({ type: 'bat', t: t0, batId: 'ai', quality: 0.95, isEdge: false, face: 'front', speedOut: b.vel.length(), batSpeed: 24, bladeSpeed: 24, load: 1, strength: 0.9, local: { x: 0, y: -0.3, z: 0.02 }, vel: b.vel.clone(), pos: b.pos.clone(), assist: 0 });
        }
        return sub(t0, t1);
      };
      window.__player.reset();
    });
    const C = 'g.session.field.catch';
    for (; k < HITS.length; k++) {
      const p = SHOTS && PICS.includes(k + 1);
      if (await until("g.session.state === 'ready' && !g.replay.active", 72 * 40) >= 72 * 40) { log('FAIL not ready for ball', k + 1, await page.evaluate(() => `${window.__game.session.state} ${window.__game.ui.page}`)); break; }
      if (!k) await until('false', 72);                       // (the ball is on the tape from its start: the replay)
      const hit = await page.evaluate((h) => { const g = window.__game, s = g.session, I = s.innings, A = window.__aim(h); I.legal = I.wickets = I.runs = 0; window.__player.last = null; window.__force = A.v; s.autoBowl(); return `${A.who} (${A.at.map((x) => x.toFixed(0)).join(', ')})`; }, HITS[k]);
      await until(`${C} && ${C}.state === 'live' || g.session.field.outcome || g.session.state !== 'live'`, 72 * 9);
      if (!await page.evaluate(() => { const c = window.__game.session.field.catch; return !!c && c.state === 'live'; })) { log(D, String(k + 1).padStart(2), hit, 'no chance of yours:', await page.evaluate(() => { const L = window.__game.session.field.logic; return JSON.stringify({ plan: L.plan && { t: +L.plan.t.toFixed(1), air: L.plan.airborne }, out: L.outcome && L.outcome.kind, told: window.__game.ui.promptText }); })); continue; }
      const going = `(${C} && ${C}.state === 'live')`;
      if (p) {
        await until(`!${going} || P.live > 0.15`, 200); await pic(`${D}_${k + 1}a_off`);
        await until(`!${going} || P.live > 1.1`, 72 * 8); await pic(`${D}_${k + 1}b_run`);
        await until(`!${going} || ${C}.run.under || ${C}.run.diveNow || ${C}.tArrive - g.simTime < 0.25`, 72 * 12); await pic(`${D}_${k + 1}c_near`);
        await until(`!${going} || g.legs.air.on && g.legs.drop > 0.5`, 72 * 4); if (await page.evaluate(() => window.__game.legs.air.on)) await pic(`${D}_${k + 1}d_dive`);
      }
      if (E.WHAT === '1') await man(`!${going} && !${C}.dive || g.replay.active`);
      await until(`!${going}`, 72 * 20);
      if (p) { await until('false', 12); await pic(`${D}_${k + 1}e_after`); }
      log(D, String(k + 1).padStart(2), await page.evaluate(() => window.__player.tell()));
      if (await page.evaluate(() => window.__game.session.state === 'live')) {
        const m = await until("g.session.state !== 'live'", 72 * 40), o = await page.evaluate(() => { const s = window.__game.session, L = s.field.logic, l = s.innings.log && s.innings.log[s.innings.log.length - 1]; return JSON.stringify({ state: s.state, out: L.outcome && L.outcome.kind, runs: s.innings.runs, told: window.__game.ui.promptText, last: l && (l.text || l.kind) }); });
        log('         and then', (m / 72).toFixed(1), 's:', o);
      }
      const n = await until('g.replay.active || g.session.state === "settle" && g.session.timer < 0.1 || g.session.state === "ready"', 72 * 8);
      if (!await page.evaluate(() => window.__game.replay.active)) log('         no replay', (n / 72).toFixed(1), 's:', await page.evaluate(() => { const g = window.__game, R = g.replay, M = R.marks; return JSON.stringify({ state: g.session.state, story: M.story, tier: M.tier, played: M.played, pending: !!R.pending, menu: g.ui.menuOpen }); }));
      else {
        log('         replay after', (n / 72).toFixed(1), 's:', await page.evaluate(() => { const R = window.__game.replay; return `${R.marks.story} ${(R.takes || []).map((q) => `${q.name || q.shot || ''} x${q.speed || q.rate || ''}`).join(', ')}`; }));
        for (let q = 0; p && q < 26 * 26 / +(E.EVERY || 26) && await page.evaluate(() => window.__game.replay.active); q++) { await pic(`${D}_${k + 1}r${String(q).padStart(2, '0')}`); await until('!g.replay.active', +(E.EVERY || 26)); }
        await until('!g.replay.active', 72 * 25);
      }
    }
  }
  if (SHOTS) { const now = await ready(); log('first made ready in play:', now[0].length - had[0].length, 'programs', now[0].slice(had[0].length).join(' '), now[1] - had[1], 'textures', now[2] - had[2], 'geometries'); }
  log(errors && errors.length ? `FAIL ${errors.length} page errors: ${errors[0]}` : 'ok    no page errors');
}

function install({ xr, late, miss }) {
  const g = window.__game, d = window.__xrDevice, DEG = Math.PI / 180, TALL = 1.62;
  const V = g.rig.position.constructor, v = new V(), w = new V(), clamp = (x, a, b) => Math.min(b, Math.max(a, x)), wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  const left = () => g.settings.batHand === 'left', m = () => (left() ? -1 : 1);                       // (a left-hander's game is the mirror of the room)
  const P = window.__player = {
    yaw: 0, pitch: 0, found: 0, err: 0, next: 0, live: 0, wants: 0, dt: 1 / 72, h: [new V(), new V()], was: '', rng: 7, held: {}, dived: false, log: null, max: 0, real: 0, stop: false,
    reset() { this.live = this.found = this.wants = 0; this.was = ''; },
    rand() { this.rng = (this.rng * 48271) % 2147483647; return this.rng / 2147483647; },
    step() { this.frame(); window.__step(1); },
    ball() { const b = g.world.ball; return b.active ? b.pos : g.ballOverride ? g.ballOverride.pos : null; },
    frame() {
      const run = g.catchRun(), live = run && run.state === 'live', dt = this.dt, b = this.ball(), lv = g.settings.difficulty;
      if (live) { this.live += dt; this.max = Math.max(this.max, g.legs.speed); this.real += dt; } else this.live = 0;
      if (live && !this.was) { this.found = 0; this.wants = 0; this.dived = false; this.max = 0; this.real = 0; this.last = run; this.gap0 = run.go; this.under = 0; this.slow = [9, 0]; }
      this.was = live ? 'live' : '';
      if (live) { this.found += dt; if (run.under) this.under += dt; this.slow[0] = Math.min(this.slow[0], g.timeScale); this.slow[1] = Math.max(this.slow[1], g.timeScale); }
      // off to it, once it is found; never quite straight
      let sx = 0, sy = 0;
      const eye = g.input.headPose.p, way = xr ? this.head() : g.deskYaw;
      if (live && run.spec.legs && this.found > ({ easy: 0.8, medium: 0.65, hard: 0.55 }[lv] || 0.65) + late) {
        const G = run.way(g.simTime, way, { x: 0, z: 0 }), x = G.x - eye.x, z = G.z - eye.z, l = Math.hypot(x, z);
        if (this.found > this.next) { this.err = (this.rand() - 0.5) * 0.6; this.next = this.found + 0.3; }
        if (l > 0.3) { const a = wrap(Math.atan2(-x, -z) - way) + this.err * Math.min(1, l / 2), k = l < 1 ? 0.6 : 1; sx = -Math.sin(a) * k; sy = -Math.cos(a) * k; }
      } else if (!live) this.next = 0;
      const dive = live && run.diveNow ? (this.wants += dt) > 0.25 : (this.wants = 0, false);
      if (dive) this.dived = true;
      if (xr) this.headset(run, live, b, sx, sy, dive); else this.desk(run, live, b, sx, sy, dive);
    },
    head() { const q = g.input.headPose.q; return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); },
    // eyes on it; hands up as it comes, at most an arm's length off
    headset(run, live, b, sx, sy, dive) {
      const dt = this.dt, R = g.rig, k = m(), I = g.input;
      R.updateMatrixWorld(true);
      const card = g.ui.menu.mesh, ses = g.session || {}, rep = g.replay.active ? g.replay.path.shots[g.replay.shotNow].face || g.ballView.mesh.position : null, look = card.visible ? w.copy(card.position) : rep ? w.set(rep.x, Math.max(1, rep.y || 1), rep.z) : b && (live || ses.state === 'flight' || ses.state === 'after') ? w.set(b.x, b.y, b.z) : w.set(0, 1.4, 0);
      R.worldToLocal(look);
      const hx = 0.05, hz = 0.05, dx = look.x - hx, dy = look.y - TALL, dz = look.z - hz, ty = Math.atan2(-dx, -dz), tp = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.1, 1.25);
      this.yaw += clamp(wrap(ty - this.yaw) * Math.min(1, dt * 14), -5 * dt, 5 * dt); this.pitch += clamp((tp - this.pitch) * Math.min(1, dt * 14), -5 * dt, 5 * dt);
      const a = this.yaw * k / 2, p = this.pitch / 2;
      d.position.set(hx * k, TALL, hz); d.quaternion.set(Math.cos(a) * Math.sin(p), Math.sin(a) * Math.cos(p), -Math.sin(a) * Math.sin(p), Math.cos(a) * Math.cos(p));
      const s = Math.sin(this.yaw), c = Math.cos(this.yaw), at = b ? R.worldToLocal(v.set(b.x, b.y, b.z)) : null, near = live && at && Math.hypot(at.x - hx, at.y - TALL, at.z - hz);
      const C = [I.left, I.right];
      for (let i = 0; i < 2; i++) {
        const side = i ? 1 : -1, H = this.h[i], o = d.controllers[(i === 1) !== (k < 0) ? 'right' : 'left'];
        let x = hx + side * 0.16 * c - 0.32 * s, y = TALL - 0.42, z = hz - side * 0.16 * s - 0.32 * c;
        if (miss) { x = hx + side * 0.34 * c + 0.1 * s; y = TALL - 0.95; z = hz - side * 0.34 * s + 0.1 * c; }      // (hanging down by the hips)
        if (near && near < 2.2 && !miss) {
          // (the shoulder, and from there to the ball)
          const ox = hx + side * 0.17 * c, oy = TALL - 0.22, oz = hz - side * 0.17 * s, ax = at.x + side * 0.05 * c - ox, ay = at.y - 0.02 - oy, az = at.z - side * 0.05 * s - oz, l = Math.hypot(ax, ay, az), f = Math.min(1, 0.68 / l);
          x = ox + ax * f; y = oy + ay * f; z = oz + az * f;
        }
        if (!H.lengthSq()) H.set(x, y, z);
        const ex = x - H.x, ey = y - H.y, ez = z - H.z, el = Math.hypot(ex, ey, ez), most = 4.5 * dt, q = el > most ? most / el : 1; H.x += ex * q; H.y += ey * q; H.z += ez * q;
        o.position.set(H.x * k, H.y, H.z); o.quaternion.set(0.3, 0, 0, 0.954);
        void C;
      }
      const walk = d.controllers[k < 0 ? 'right' : 'left'], bat = d.controllers[k < 0 ? 'left' : 'right'];
      walk.updateAxes('thumbstick', sx * k, sy); bat.updateButtonValue('trigger', dive ? 1 : 0);
    },
    key(code, on) { if (!!this.held[code] === on) return; this.held[code] = on; globalThis.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, bubbles: true })); },
    desk(run, live, b, sx, sy, dive) {
      const mag = Math.hypot(sx, sy), a = Math.round(Math.atan2(sx, -sy) / (Math.PI / 4)) * (Math.PI / 4), X = mag > 0.1 ? Math.sin(a) : 0, Y = mag > 0.1 ? Math.cos(a) : 0, k = left() ? -1 : 1;
      this.key('KeyW', Y > 0.3); this.key('KeyS', Y < -0.3); this.key('KeyD', X * k > 0.3); this.key('KeyA', X * k < -0.3); this.key('Space', !!dive);
      const c = g.renderer.domElement, r = c.getBoundingClientRect();
      if (b && !miss) {
        g.camera.updateMatrixWorld(true); v.set(b.x, b.y, b.z).project(g.camera);
        const nx = clamp(v.x, -0.95, 0.95), ny = clamp(v.y, -0.95, 0.95);        // (a left-hander's picture is the mirror already: the camera's own)
        this.mx = (this.mx ?? 0) + clamp(nx - (this.mx ?? 0), -0.12, 0.12); this.my = (this.my ?? 0) + clamp(ny - (this.my ?? 0), -0.12, 0.12);
        c.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + (this.mx + 1) / 2 * r.width, clientY: r.top + (1 - this.my) / 2 * r.height, bubbles: true }));
      }
    },
    tell() {
      const r = this.last, s = r.spec, S = g.session.score, l = S && S.log[S.log.length - 1], c = g.session.field && g.session.field.catch;
      return [String(g.session.ball && g.session.ball.kind || (c ? c.f.name : '')).padEnd(c ? 14 : 9), s.over ? 'over' : '    ', String(r.result || r.state).padEnd(7), r.safe ? 'safe' : '    ', `gap ${(s.gap || 0).toFixed(1).padStart(4)} m  ran ${r.ran.toFixed(1).padStart(4)}  most ${this.max.toFixed(1)} m/s  ${this.real.toFixed(1)} s real  under it for ${this.under.toFixed(1)}  time x${this.slow.map((x) => x.toFixed(2)).join('-')}`, r.dived != null ? `DIVE (${s.dive ? 'meant' : 'not meant'})` : s.dive ? '(meant for a dive)' : '', r.two ? 'two hands' : r.held ? 'one hand' : `nearest ${r.nearest.toFixed(2)} m`, l ? `+${l.points}${l.golden ? ' golden' : ''}` : '', '·', g.ui.promptText].join(' ');
    },
  };
  void DEG;
}
