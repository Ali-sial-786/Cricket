// A match through every scene with nothing switched off: the title card, the toss, the sides taking the field, a few balls each
// way with their replays, the change of innings, the result and its page. Nothing may go wrong on the way, and it must get to
// the end. (The other scenarios start a game in the middle of the pitch: an error in the toss would pass them all, and did.)
//
//   node tools/harness/run.mjs tools/harness/scenarios/scenes.mjs [out]
//   env: XR=1 (in the emulated headset)  HAND=left  TIME=night  BALLS=3 (an innings)  SEED=1  WIN=1 (1: you win, 0: you lose)
//
// One line: `SCENES: errlines=<n> end=<page> scenes=<in the order they came>`.
import { installSmoke } from './smoke.mjs';
import { enterHeadset } from './headset.mjs';
export const width = 480, height = 270;

export default async function ({ page, errors, log, shot }) {
  const E = process.env;
  await page.evaluate(() => { const r = window.__game.renderer, f = r.render; r.render = () => {}; window.__draws = (on) => { r.render = on ? f : () => {}; }; });
  if (E.XR === '1') await enterHeadset(page);
  await page.evaluate((n) => window.__seed(n), +(E.SEED || 1));
  await page.evaluate(installSmoke, 1);
  await page.evaluate(({ hand, time, balls, win }) => {
    const g = window.__game, S = window.__smoke; window.__draws(false);
    g.season.store = { load: () => null, save() {}, remove() {} };           // (nothing of this is kept)
    Object.assign(g.settings, { overs: 1, ceremonies: 'on', replay: 'auto', drs: true, rival: 'next', batHand: hand, bowlArm: hand }, time ? { time } : {});
    const seen = []; let k = 0, over = 0;
    // (an innings of a few balls that comes out as asked, whatever the cricket did)
    const cut = () => {
      const s = g.session, i = s && s.innings; if (!i || i.cut) return;
      i.cut = true; i.ballsLimit = balls; const rec = i.record.bind(i);
      i.record = (o) => rec(i.log.length === 1 ? { ...o, runs: 0, boundary: 0, wide: false, noBall: false, byes: false, wicket: 'bowled' } : { ...o, wide: false, noBall: false, wicket: null, runs: (s.isBowling ? 1 : 2) === (win ? 1 : 2) ? 0 : 6, boundary: (s.isBowling ? 1 : 2) === (win ? 1 : 2) ? 0 : 6 });
    };
    window.__scenes = {
      play(n) {
        for (let q = 0; q < n; q++, k++) {
          cut();
          const c = g.ceremony.cur, r = g.replay.active ? 'replay' : c ? c.name : g.ui.menuOpen ? `page:${g.ui.page}` : g.session ? (g.session.isBowling ? 'bowl' : 'bat') : '-';
          if (seen[seen.length - 1] !== r) seen.push(r);
          const last = g.ui.menuOpen && g.ui.page === 'result' && g.gameOver && !(g.resultInfo && g.resultInfo.choices);
          if (last && ++over > 72) return 'result';
          if (k % 36 === 35 && !last) { const w = g.ui.menuOpen && g.resultInfo && g.resultInfo.choices && g.ui.menu.widgets.find((x) => x.id === 'choice0'); if (w) (w.onClick || w.fn)(); else S.ask(); }
          if (!g.input.xr) S.batControl();
          window.__step(1, 72);
        }
        return '';
      },
      seen,
    };
    g.actions.play('match');
  }, { hand: E.HAND || 'right', time: E.TIME || '', balls: +(E.BALLS || 3), win: E.WIN !== '0' });
  let end = '';
  for (let i = 0; i < 60 && !end && errors.length < 50; i++) end = await page.evaluate(() => window.__scenes.play(360));
  await page.evaluate(() => { window.__draws(true); window.__step(4, 72); }); await shot('end');
  const { seen, at } = await page.evaluate(() => ({ seen: window.__scenes.seen, at: `${window.__game.ui.menuOpen ? window.__game.ui.page : '-'} ${window.__game.resultInfo ? window.__game.resultInfo.title : ''}` }));
  if (errors.length) log(errors.slice(0, 2).join('\n').slice(0, 800));
  log(`SCENES: errlines=${errors.length} end=${end || 'NOT REACHED'} scenes=${seen.join(',')}  (${at})`);
}
