// Every challenge (src/game/challenges.js) played to its end on a monitor by a stand-in: the bat on the ball, the arm let go for
// the mat, auto-bowl at the batters, the mouse's hand under the catches. Then: the page is there and says what the balls came
// to, "Again" begins from nothing, and leaving it half-way leaves nothing of it out on the grass.
//
//   node tools/harness/run.mjs tools/harness/scenarios/challenges.mjs [out]
//   env: IDS=gate,web (some of them)  CER=on|short|off (the title card)  SKIP=1 (N after every other ball)  AGAIN=1 (a replay asked
//        for after the second ball)  MISS=0.1 (m the hand is off at a catch)  LEVEL=medium  SEED=1  DRAW_EVERY=12 (0: nothing drawn)
//
// One JSON line each { id, n, score, medal, secs, ok, why } and `CHALLENGES: errlines=<n> ok=<n>/<n>`.
export const width = 960, height = 540;

export default async function ({ page, errors, log }) {
  const E = process.env, seed = +(E.SEED || 1);
  await page.evaluate(async () => { window.__CH = Object.keys((await import('/src/game/challenges.js')).CHALLENGES); });
  await page.evaluate(install, { every: +(E.DRAW_EVERY || 12), miss: +(E.MISS || 0), skip: E.SKIP === '1', again: E.AGAIN === '1' });
  const all = await page.evaluate(({ cer, level }) => {
    const g = window.__game; g.settings.ceremonies = cer; g.settings.replay = 'off'; g.settings.difficulty = level; g.applyDifficulty();
    g.season.store = { load: () => null, save() {}, remove() {} };       // (nothing of this is kept)
    return window.__challenges.order();
  }, { cer: E.CER || 'on', level: E.LEVEL || 'medium' });
  const ids = E.IDS ? E.IDS.split(',') : all;
  let okN = 0;
  for (const id of ids) {
    const e0 = errors.length;
    await page.evaluate((s) => window.__seed(s), seed);
    let r;
    try {
      r = await page.evaluate((id) => window.__challenges.start(id), id);
      for (let k = 0; k < 60 && !r.over && !r.why; k++) r = await page.evaluate(() => window.__challenges.play(900));       // (a stretch at a time)
      if (!r.why) r = { ...r, ...await page.evaluate((id) => window.__challenges.after(id), id) };
    } catch (e) { r = { why: String(e.message || e).split('\n')[0].slice(0, 200) }; }
    const ok = !r.why && errors.length === e0;
    if (ok) okN++;
    log(JSON.stringify({ id, n: r.n, score: r.score, medal: r.medal, title: r.title, secs: r.secs, skipped: r.skipped, replays: r.replays, ok, ...(r.why ? { why: r.why } : {}), ...(errors.length > e0 ? { errors: errors.slice(e0, e0 + 3) } : {}) }));
  }
  const over = await page.evaluate(() => [...new Set((window.__uiOverflow || []).map((o) => `${o.panel}: ${o.text}`))]);
  if (over.length) log('text that does not fit', JSON.stringify(over));
  log(`CHALLENGES: errlines=${errors.length} ok=${okN}/${ids.length}`);
}

function install({ every, miss, skip, again }) {
  const g = window.__game, D = g.input.desktop, HZ = 72, render0 = g.renderer.render;
  let drawN = 0;
  g.renderer.render = function (s, c) { if (!every || drawN++ % every) return; return render0.call(this, s, c); };
  const tap = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code })) && window.dispatchEvent(new KeyboardEvent('keyup', { code }));
  let f = 0, sweep = 1, gone = false, was = '', skipped = 0, replays = 0, asked = -1, off = [0, 0];

  // The bat: up as it comes, down through the vertical as it arrives (as smoke.mjs), the hands on its line.
  const bat = (s) => {
    const b = g.world.ball; let nx = 0, ny = 0.3;
    if (s.state === 'runup' || s.state === 'cue') ny = 0.9;
    if (s.state === 'live' && b.active && !s.hit && !b.batted && b.vel.z > 1) {
      const tg = (-1.02 - b.pos.z) / b.vel.z, xa = b.pos.x + b.vel.x * Math.max(0, tg);
      nx = Math.max(-1, Math.min(1, (xa + 0.1) / 0.32)); ny = Math.max(-1, Math.min(1, tg / Math.max(0.2, g.timeScale) / 0.11));
    } else if (s.state === 'live') ny = -1;
    D.nx = nx; D.ny = ny;
    if (s.state === 'idle' && f % HZ === 0) s.requestNext();
  };
  // The arm over the mat: run in (R), the button held, let go where the ball comes down at the mat's length.
  const arm = (s, m) => {
    if (s.state !== 'ready' || g.ceremony.holding) { D.mouseDown = false; D.keys.delete('KeyR'); D.ny = 0.95; gone = false; sweep = 0.95; return; }
    D.keys.add('KeyR'); D.nx = 0; if (!gone) D.mouseDown = true;
    // (CONFIG.bowling: 8 degrees below level is 6.5 m, 0.15 m a degree; the mouse at D.ny has the arm at 2.2 D.ny - 0.2 rad: xr/input.js)
    const at = (0.2 + (-8 - (m.length - 6.5) / 0.15) * Math.PI / 180) / 2.2;
    if (s.run.canRelease && s.holding && !gone) { sweep -= 5 / HZ; if (sweep <= at) { D.mouseDown = false; gone = true; } }
    D.ny = Math.max(-1, sweep);
  };
  // The hand: where the ball will be there to take, as the mouse points at it. One you run to: the keys to where the arrow says, full length
  // when it is told to, and the hand at the ball.
  const hand = (s) => {
    const r = s.run, c = r && r.spec; if (!c) return;
    const p = g.camera.position, b = g.world.ball.pos, runs = !!c.legs && r.state === 'live', press = (k, on) => (on ? D.keys.add(k) : D.keys.delete(k));
    let X = 0, Y = 0;
    if (runs) {
      const to = r.way(g.simTime, g.deskYaw, { x: 0, z: 0 }), dx = to.x - p.x, dz = to.z - p.z, a = Math.round((Math.atan2(-dx, -dz) - g.deskYaw) / (Math.PI / 4)) * (Math.PI / 4);
      if (Math.hypot(dx, dz) > 0.3) { X = -Math.sin(a); Y = Math.cos(a); }
    }
    press('KeyW', Y > 0.3); press('KeyS', Y < -0.3); press('KeyD', X > 0.3); press('KeyA', X < -0.3); press('Space', runs && r.diveNow);
    const v = p.clone(); if (runs) v.set(b.x + off[0], b.y + off[1], b.z); else v.set(c.x + off[0], c.y + off[1], c.z);
    v.project(g.camera);
    D.nx = Math.max(-1, Math.min(1, v.x)); D.ny = Math.max(-1, Math.min(1, v.y));
  };
  const frame = () => {
    const s = g.session, C = s && s.challenge; f++;
    if (g.ui.menuOpen && s && !s.done) { D.keys.clear(); D.mouseDown = false; if (g.ui.page === 'bowler') g.actions.pickBowler(s.bowler.key); else g.ui.closeMenu(); }
    if (C && s.kind === 'catching') { if (was !== s.state) { was = s.state; if (was === 'wait') { const a = Math.random() * 6.283; off = [miss * Math.cos(a), miss * Math.sin(a)]; } } hand(s); }
    else if (C && s.isBowling) { if (C.mat) arm(s, C.mat); else if (s.state === 'ready' && s.run && !g.ui.menuOpen) s.autoRun = true; }
    else if (C) bat(s);
    // (one ball in two skipped as soon as it is dead; one looked at again)
    if (C && !C.done && s.state === 'settle' && asked !== C.n) {
      if (again && C.n === 2 && g.replay.againReady()) { asked = C.n; replays++; tap('KeyX'); }
      else if (skip && C.n % 2) { asked = C.n; skipped++; tap('KeyN'); }
    }
    window.__step(1, HZ);
  };
  const out = () => g.marks.gateMesh.visible || g.marks.matMesh.visible || g.ui.fieldMap.panel.mesh.visible;
  const until = (n, ok) => { for (let i = 0; i < n; i++) { if (ok()) return true; frame(); } return ok(); };
  let C0 = null, t0 = 0;
  window.__challenges = {
    order: () => window.__CH,
    start(id) {
      f = 0; asked = -1; skipped = replays = 0; was = ''; gone = false; t0 = g.simTime;
      g.actions.challenge(id);
      if (!until(12 * HZ, () => g.session && g.session.challenge)) return { why: 'did not begin' };
      C0 = g.session.challenge;
      return C0.id !== id ? { why: `another one: ${C0.id}` } : { over: false };
    },
    play(n) { return { over: until(n, () => g.session && g.session.done && g.resultInfo && g.ui.menuOpen) }; },
    after(id) {
      const R = g.resultInfo, v = R.challenge, r = { n: C0.n, score: C0.score, medal: C0.medal, title: R.title, secs: Math.round(g.simTime - t0), skipped, replays };
      const sum = C0.def.by === 'less' || C0.def.by === 'wickets' || C0.def.by === 'runs' ? null : C0.log.reduce((a, l) => a + l.pts, 0);
      if (!v || v.score !== C0.score) return { ...r, why: 'the page says something else' };
      if (sum != null && sum !== C0.score) return { ...r, why: `the balls come to ${sum}` };
      if (out()) return { ...r, why: 'its marks are still out there at the end' };
      // Again: from nothing, a ball or two of it, then out by the menu
      g.actions.again();
      if (!until(12 * HZ, () => g.session && g.session.challenge && g.session.challenge !== C0)) return { ...r, why: 'again: did not begin' };
      const C = g.session.challenge;
      if (C.id !== id || C.n || C.score) return { ...r, why: 'again: not from nothing' };
      if (!until(60 * HZ, () => C.n >= 1)) return { ...r, why: 'again: no ball' };
      until(3 * HZ, () => false);
      g.actions.quit(); window.__step(4, HZ);
      if (g.session || out()) return { ...r, why: 'left: something stayed' };
      return r;
    },
  };
}
