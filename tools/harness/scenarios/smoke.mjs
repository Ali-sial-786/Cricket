// Merge-gate smoke: three modes, 3 balls each, everything on simulated frames (load-independent).
//   chase     you bat against the AI bowler (the desktop bat driven by a timing controller)
//   over      you bowl an over to the AI batter (the desktop auto run-up and auto bowl, key B)
//   bowlnets  nets, you bowl (the same)
// Per ball: ask for the next ball every simulated second (batting: BattingSession.requestNext, the X
// button; bowling: the X button's cut of the wait in 'settle', then B at the mark) until session.state
// is 'live' (40 simulated s: NOT-LIVE), then play until it is not live (60 simulated s: STUCK).
// Token per ball: <i>:live@<frames>:<state after>:<shot>:<hit>
//   frames = frames from the first ask to 'live'; shot = the AI batter's shot when you bowl, else '-';
//   hit = 'hit' when the bat touched the ball, else '-'.
// Output: one JSON line per mode {"mode","log":[...],"ok"} and `SMOKE: errlines=<n> ok=<n>/3`.
// env: MODES=chase,over,bowlnets (subset), BALLS=3, HZ=72, SEED=<n> (a seeded run; default unseeded),
//   DRAW_EVERY=6: the game updates every frame but only every 6th is drawn (software GL is the slow part;
//   every shader and draw path still runs many times a ball). DRAW_EVERY=1 draws them all.
export const width = 960, height = 540;

export default async function ({ page, errors, log }) {
  const modes = (process.env.MODES || 'chase,over,bowlnets').split(',').map((s) => s.trim()).filter(Boolean);
  const balls = +(process.env.BALLS || 3), hz = +(process.env.HZ || 72);
  if (process.env.SEED) await page.evaluate((n) => window.__seed(n), +process.env.SEED);
  await page.evaluate(installSmoke, +(process.env.DRAW_EVERY || 6));
  let okN = 0;
  for (const mode of modes) {
    const e0 = errors.length;
    let res;
    try {
      await page.evaluate((m) => window.__smoke.start(m), mode);
      const toks = [];
      for (let i = 1; i <= balls; i++) toks.push(await page.evaluate(({ i, hz }) => window.__smoke.ball(i, hz), { i, hz }));
      res = { toks, hits: toks.filter((t) => t.endsWith(':hit')).length };
    } catch (e) {
      res = { toks: ['EXC:' + String(e.message || e).split('\n')[0].slice(0, 200)], hits: 0 };
    }
    const allPlayed = res.toks.length === balls && res.toks.every((t) => /:live@\d+:/.test(t) && !/:STUCK:/.test(t));
    // Batting must make contact on most balls (the controller times a straight bat to the ball).
    const ok = allPlayed && errors.length === e0 && (mode !== 'chase' || res.hits * 2 > balls);
    if (ok) okN++;
    log(JSON.stringify({ mode, log: res.toks, ok, ...(errors.length > e0 ? { errors: errors.slice(e0, e0 + 3) } : {}) }));
  }
  log(`SMOKE: errlines=${errors.length} ok=${okN}/${modes.length}`);
}

// In the page: start a mode, play one ball.
export function installSmoke(drawEvery) {
  const g = window.__game, r = g.renderer, render0 = r.render;
  let drawN = 0;
  r.render = function (scene, cam) { if (drawEvery > 1 && (drawN++ % drawEvery) !== 0) return; return render0.call(this, scene, cam); };
  const S = {
    mode: null,
    start(mode) {
      S.mode = mode;
      g.sfx.init();
      g.actions.start(mode);
      if (g.ui.menuOpen) g.ui.closeMenu();
      window.__step(2);
      return g.session ? g.session.kind : null;
    },
    // The desktop bat: mouse up lifts (backlift), down swings through; left/right moves the hands across.
    // Timed on the ball's predicted arrival at the bat (in real seconds: the slow motion is on the game clock):
    // up while it comes, through the vertical as it arrives.
    batControl() {
      const D = g.input.desktop, s = g.session, b = g.world.ball;
      if (!s || s.isBowling) return;
      let nx = 0, ny = 0.3;
      if (s.state === 'runup' || s.state === 'cue') ny = 0.9;
      if (s.state === 'live' && b.active && !s.hit && !b.batted && b.vel.z > 1) {
        const zc = -1.02;                          // where the blade passes the vertical
        const tg = (zc - b.pos.z) / b.vel.z, tr = tg / Math.max(0.2, g.timeScale);
        const xa = b.pos.x + b.vel.x * Math.max(0, tg);
        nx = Math.max(-1, Math.min(1, (xa + 0.1) / 0.32));
        ny = Math.max(-1, Math.min(1, tr / 0.11));
      } else if (s.state === 'live') ny = -1;
      D.nx = nx; D.ny = ny;
    },
    ask() {
      const s = g.session;
      if (!s) return;
      if (g.ui.menuOpen) g.ui.closeMenu();          // (a new over's bowler page, a card)
      if (!s.isBowling) { s.requestNext(); return; }
      if (s.state === 'settle') s.timer = 0;         // X between balls: the next ball now
      else if (s.state === 'ready' && s.run) {       // B at the mark: run in and bowl by itself
        if (s.run.canRelease) s.autoBowl(); else s.autoRun = true;
      }
    },
    ball(i, hz) {
      const s0 = g.session;
      if (!s0) return `${i}:NO-SESSION`;
      let f = 0;
      while (!(g.session && g.session.state === 'live')) {
        if (f >= 40 * hz) return `${i}:NOT-LIVE:${g.session ? g.session.state : 'none'}:-:-`;
        if (f % hz === 0) S.ask();
        S.batControl();
        window.__step(1, hz);
        f++;
      }
      const liveAt = f, s = g.session;
      let hit = false, shot = '-', n = 0;
      while (g.session === s && s.state === 'live') {
        if (n >= 60 * hz) return `${i}:live@${liveAt}:STUCK:${shot}:${hit ? 'hit' : '-'}`;
        S.batControl();
        window.__step(1, hz);
        n++;
        if (s.hit || g.world.ball.batted) hit = true;
        if (s.isBowling && g.aiBatter.plan && g.aiBatter.plan.shot) shot = g.aiBatter.plan.shot.type;
      }
      return `${i}:live@${liveAt}:${g.session === s ? s.state : 'ended'}:${shot}:${hit ? 'hit' : '-'}`;
    },
  };
  window.__smoke = S;
}
