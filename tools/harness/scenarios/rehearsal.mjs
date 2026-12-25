// The game's hidden run while the page loads (src/game/dressRehearsal.js): what was played in it, and that it leaves nothing.
//
//   node tools/harness/scenarios/rehearsal.mjs [out]        two pages at once, the second without it (COLD=1)
//   XR=1 node tools/harness/scenarios/rehearsal.mjs [out]   the same where there is a headset (the emulated one): the run is in it, and the match after it
//
// (STORE='{…}' for both, run.mjs: a player who has been here before.)
//
// Of each page: what the run did, what is stored in the browser, the settings and what else a player could notice of the game
// (the sides, the hands, the cards, the boards, the marks on the bat, the sounds asleep), the menu's picture, and then a seeded match
// of FRAMES frames, played by the smoke test's controller, as one number every 250 frames (where the ball is, the score, what is
// going on). Both pages must say the same. Ends `REHEARSAL: ok` or what differs; exit code 1 then.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installSmoke } from './smoke.mjs';
import { enterHeadset } from './headset.mjs';

export const width = 480, height = 270;
const here = path.dirname(fileURLToPath(import.meta.url));

export default async function ({ page, shot, log, errors, outDir }) {
  const frames = +(process.env.FRAMES || 4000), worn = process.env.XR === '1';
  if (worn) await page.evaluate(() => window.__manual(true));
  const at = await page.evaluate(async () => {
    const g = window.__game, m = await import('/src/game/dressRehearsal.js');
    window.__step(2);
    const env = g.env, bat = g.batMesh.material.userData;
    return {
      did: ['monitor', 'headset'].flatMap((k) => m.PLAYED[k].did.map((t) => `${k} ${t}`)), steps: m.PLAYED.monitor.steps + m.PLAYED.headset.steps, played: Math.round(g.loadTiming.warm.played), warm: Math.round(g.loadTiming.warm.total),
      left: {
        stored: Object.keys(localStorage).sort().map((k) => `${k} ${localStorage.getItem(k)}`), settings: { ...g.settings }, state: g.state, session: !!g.session, page: g.ui.menuOpen ? g.ui.page : '-',
        sides: [g.sheet && g.sheet.batting, g.lastMode, g.gameOver, g.match], view: [g.desktopView, g.desktopViews], speed: [g.timeScale, g.timeScaleTarget],
        light: [env.time, g.daylight.want, g.daylight.next, g.daylight.held], marks: bat.marks.filter((v) => v.w > 0).length, prompt: g.ui.promptText || '', result: g.resultInfo || null,
        tasks: g.crew.leaving.length + g.crew.all.filter((a) => a.task).length, scene: g.ceremony.cur ? g.ceremony.cur.name : null, replay: [g.replay.active, !!g.replay.pending, g.replay.fade.level], coach: g.coachSeen.size,
        sound: [g.sfx.awake, g.sfx.ctx && g.sfx.ctx.state], commentary: [g.commentary.queue.length, (g.commentary.history || []).length], stumps: g.world.stumps ? !!g.world.stumps.broken : null, board: g.ui.boardData.lines, menu: g.ui.menu.widgets.map((w) => [w.id, w.label, w.sub, w.text].filter(Boolean).join('/')),
        ball: g.world.ball.active, seen: g.scene.children.filter((o) => o.visible && !o.isLight).map((o) => o.name || o.type).sort(), fans: g.env.crowd.userData.uniforms.uCheer.value,
      },
    };
  });
  // The menu, half a second on from the same moment.
  await page.evaluate(() => window.__seed(1));
  await page.evaluate(() => window.__step(36));
  await shot('menu');
  // The match after it.
  if (worn) await enterHeadset(page);
  await page.evaluate(() => window.__seed(1));
  await page.evaluate(installSmoke, 1);
  await page.evaluate(() => {
    const g = window.__game, gl = g.renderer.getContext(), H = window.__headset;
    for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) gl[n] = () => {};
    { const f = gl.texSubImage2D.bind(gl); gl.texSubImage2D = (...a) => (a[a.length - 1] instanceof HTMLCanvasElement ? undefined : f(...a)); }
    Object.assign(g.settings, { overs: 1, ceremonies: 'on', replay: 'every', drs: true });
    let h = 2166136261, k = 0;
    const mix = (v) => { h = Math.imul(h ^ (Math.round(v * 1e4) | 0), 16777619) >>> 0; };
    window.__go = (n) => {
      for (let i = 0; i < n; i++) {
        if (k++ % 72 === 36) {
          // (a page with a choice on it: the first)
          const w = g.ui.menuOpen && g.resultInfo && g.resultInfo.choices && g.ui.menu.widgets.find((x) => x.id === 'choice0');
          if (w) (w.onClick || w.fn || w.action)(); else if (H && g.ui.menuOpen && g.session && !g.session.done) g.ui.closeMenu(); else if (!H && g.session) window.__smoke.ask();
        }
        if (H) H.frame(); else if (g.session && !g.ui.menuOpen) window.__smoke.batControl();
        window.__step(1);
        const b = g.world.ball, s = g.session, c = s && s.innings;
        if (b.active) { mix(b.pos.x); mix(b.pos.y); mix(b.pos.z); }
        mix(c ? c.runs : -1); mix(c ? c.wickets : -1); mix(s ? s.state.length : -1); mix(g.ceremony.cur ? g.ceremony.cur.name.length : 0); mix(g.replay.active ? 1 : 0);
      }
      return h.toString(16);
    };
    g.actions.play('match');
  });
  const match = [];
  for (let n = 0; n < frames; n += 250) match.push(await page.evaluate(() => window.__go(250)));
  const end = await page.evaluate(() => { const s = window.__game.session; return s ? `${s.innings.scoreText} (${s.innings.overs}) ${s.state}` : '-'; });
  fs.writeFileSync(path.join(outDir, 'rehearsal.json'), JSON.stringify({ ...at, match, end, errors }));
  log(`played: ${at.did.join(' | ') || 'nothing'}; ${at.steps} steps, ${at.played} ms of ${at.warm}; then ${frames} frames ${match.at(-1)} ${end}, errors ${errors.length} ${errors.slice(0, 2).join(' ; ')}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.resolve(process.argv[2] || path.join(here, '../out/rehearsal')), dirs = ['with', 'without'].map((d) => path.join(out, d));
  await Promise.all(dirs.map((d, i) => new Promise((done) => {
    fs.mkdirSync(d, { recursive: true });
    const p = spawn(process.execPath, [path.join(here, '../run.mjs'), fileURLToPath(import.meta.url), d], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, COLD: i ? '1' : '' } });
    p.stdout.on('data', (b) => { for (const l of String(b).split('\n')) if (/^played/.test(l)) console.log(`${path.basename(d)}: ${l}`); });
    p.on('close', done);
  })));
  const [a, b] = dirs.map((d) => JSON.parse(fs.readFileSync(path.join(d, 'rehearsal.json'), 'utf8'))), bad = [];
  for (const k of Object.keys(b.left)) if (JSON.stringify(a.left[k]) !== JSON.stringify(b.left[k])) bad.push(`${k}: ${JSON.stringify(a.left[k])} with it, ${JSON.stringify(b.left[k])} without`);
  const at = b.match.findIndex((d, i) => d !== a.match[i]);
  if (at >= 0) bad.push(`the match after it, from frame ${at * 250} on`);
  if (!fs.readFileSync(path.join(dirs[0], 'menu.png')).equals(fs.readFileSync(path.join(dirs[1], 'menu.png')))) bad.push('the menu\'s picture (menu.png)');
  for (const w of ['bowled', 'batted', 'replay', 'page result']) if (!a.did.some((d) => d.includes(w))) bad.push(`it had no "${w}"`);
  for (const r of [a, b]) for (const e of r.errors) bad.push(e);
  console.log(bad.length ? 'REHEARSAL: ' + bad.join('\n  ') : 'REHEARSAL: ok');
  process.exit(bad.length ? 1 : 0);
}
