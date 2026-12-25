// Long frames: every frame of a whole match measured, so that one slow frame in ten thousand has a name.
//
//   node tools/harness/scenarios/hitches.mjs [out]            RUNS runs of this tree, frame by frame the fastest of them
//   GAME_ROOT=<tree> node tools/harness/scenarios/hitches.mjs [out]      another tree
//   XR=1 node tools/harness/scenarios/hitches.mjs [out]                  played in the emulated headset, with two controllers
//   node tools/harness/run.mjs tools/harness/scenarios/hitches.mjs <out>  one run
//
// The passage: a seeded match of OVERS a side with everything on (the toss, the walk out, replays, reviews, the change of
// innings, the result), played by the smoke test's controller, the pages answered as they come. The same seed plays the same
// frames, so frame k of one run is frame k of another and what the machine's other loads added to one run drops out.
// Per frame: upd (game.frame) and rend (the draw's submission) in ms, what each part of the update took, the textures sent
// to the graphics chip (kilopixels), the buffers (kB), programs linked, calls that wait for the chip, garbage made (kB), and
// what was going on. Output: a table of the longest frames, then the totals by part.
// env: PASSES=2 (the match again in the same page, code already compiled: what is left is real work), DRAW=1 (rasterise too), OVERS=1, SEED=1, FRAMES=9000 (at most), KIND=match (chase|over|cup), HZ=72, RUNS=2, TOP=40, TIME, SETTINGS='{"batHand":"left"}'.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installSmoke } from './smoke.mjs';
import { enterHeadset } from './headset.mjs';

export const width = 240, height = 136;           // (small: the drawing itself is software here; what is timed is its submission)
export const isolate = true;
const here = path.dirname(fileURLToPath(import.meta.url));

export default async function ({ page, log, errors, outDir }) {
  const E = process.env, seed = +(E.SEED || 1), max = +(E.FRAMES || 9000), hz = +(E.HZ || 72);
  await page.evaluate(() => window.__game.perf.force('high'));
  if (E.XR === '1') { await page.evaluate(() => { const r = window.__game.renderer, f = r.render; r.render = () => {}; window.__draws = () => { r.render = f; }; }); await enterHeadset(page); await page.evaluate(() => window.__draws()); }
  await page.evaluate((n) => window.__seed(n), seed);
  await page.evaluate(installSmoke, 1);
  await page.evaluate(async () => { window.__panels = (await import('/src/ui/panel.js')).CanvasPanel; });
  if (E.PRE) { log(await page.evaluate(fs.readFileSync(E.PRE, 'utf8'))); await page.evaluate((n) => window.__seed(n), seed); }     // (a page script run before the match: what running the code once buys)
  await page.evaluate(installHitches, E.DRAW === '1');
  const o = { kind: E.KIND || 'match', overs: +(E.OVERS || 1), time: E.TIME || '', more: JSON.parse(E.SETTINGS || '{}') };
  let r;
  for (let pass = 1; pass <= +(E.PASSES || 1); pass++) {
    if (pass > 1) { log(`HITCHES (before) frames ${r.upd.length} digest ${r.digest} end ${r.end}`); fs.writeFileSync(path.join(outDir, `hitches${pass - 1}.json`), JSON.stringify(r)); await page.evaluate((n) => { window.__game.actions.quit && window.__game.actions.quit(); window.__step(300, 72); window.__hitch.again(); return window.__seed(n); }, seed); }
    await page.evaluate(({ kind, overs, time, more }) => {
      const g = window.__game;
      Object.assign(g.settings, { overs, ceremonies: 'on', replay: 'auto', drs: true, rival: 'next' }, time ? { time } : {}, more);
      g.actions.play(kind);
    }, o);
    for (let n = 0; n < max; n += 72) { const done = await page.evaluate(({ hz }) => window.__hitch.run(72, hz), { hz }); if (done) break; }
    r = await page.evaluate(() => window.__hitch.result());
  }
  fs.writeFileSync(path.join(outDir, 'hitches.json'), JSON.stringify(r));
  log(`HITCHES frames ${r.upd.length} digest ${r.digest} end ${r.end} errors ${errors.length} ${errors.slice(0, 2).join(' ; ')}`);
}

function installHitches(draw) {
  const g = window.__game, r = g.renderer, gl = r.getContext(), S = window.__smoke;
  const now = window.__real || (() => performance.now()), H = window.__headset;       // (in the headset performance.now is the stepped clock)
  const cur = { px: 0, tex: 0, kb: 0, prog: 0, wait: 0, mip: 0 };
  const area = (a) => { const s = a[a.length - 1]; if (s && s.width) return s.width * s.height; for (let i = 3; i < 6; i++) if (a[i] > 1 && a[i + 1] > 1) return a[i] * a[i + 1]; return 0; };
  for (const n of ['texImage2D', 'texSubImage2D']) { const f = gl[n].bind(gl); gl[n] = (...a) => { cur.tex++; cur.px += area(a); const s = a[a.length - 1]; if (!draw && s instanceof HTMLCanvasElement) return undefined; return f(...a); }; }
  { const f = gl.generateMipmap.bind(gl); gl.generateMipmap = (t) => { cur.mip++; return f(t); }; }
  { const f = gl.bufferData.bind(gl); gl.bufferData = (t, d, u) => { cur.kb += (typeof d === 'number' ? d : d ? d.byteLength : 0) / 1024; return f(t, d, u); }; }
  { const f = gl.bufferSubData.bind(gl); gl.bufferSubData = (t, o, d, ...a) => { cur.kb += (a.length > 1 ? a[1] * d.BYTES_PER_ELEMENT : d.byteLength) / 1024; return f(t, o, d, ...a); }; }
  { const f = gl.linkProgram.bind(gl); gl.linkProgram = (p) => { cur.prog++; return f(p); }; }
  for (const n of ['readPixels', 'getError', 'finish', 'getParameter', 'getProgramParameter', 'checkFramebufferStatus', 'clientWaitSync']) { const f = gl[n].bind(gl); gl[n] = (...a) => { cur.wait++; return f(...a); }; }
  // (the drawing itself is software here, 50 ms a frame, and no part of what is timed: everything is sent, nothing rasterised. DRAW=1: drawn.
  // The same for a canvas panel's copy into its texture: 3-9 ms of software here; with a graphics chip the browser copies it on the chip,
  // Chromium's TexImageViaGPU, and this thread only asks for it)
  if (!draw) for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) gl[n] = () => {};
  // What each part of the update took (own time of the part, not of the parts within it).
  const parts = {}, stack = [];
  const wrap = (o, k, name) => {
    if (!o || typeof o[k] !== 'function' || o[k].__t) return;
    const f = o[k];
    const w = function (...a) { const e = { name, t: now(), kids: 0 }; stack.push(e); try { return f.apply(this, a); } finally { stack.pop(); const d = now() - e.t; parts[name] = (parts[name] || 0) + d - e.kids; if (stack.length) stack[stack.length - 1].kids += d; } };
    w.__t = true; o[k] = w;
  };
  // (a canvas panel's step: which panel, painted or sent up)
  { const C = window.__panels.prototype, f = C.step; C.step = function () { const at = this.stepAt || 0, name = `${at === 0 ? 'paint' : 'send'}(${this.mesh.name})`, e = { name, t: now(), kids: 0 }; stack.push(e); try { return f.call(this); } finally { stack.pop(); const d = now() - e.t; parts[name] = (parts[name] || 0) + d; if (stack.length) stack[stack.length - 1].kids += d; } }; }
  const wrapAll = () => {
    wrap(g.input, 'update', 'input'); wrap(g.replay, 'update', 'replay'); wrap(g.replay, 'record', 'record'); wrap(g.replay, 'placeOverlays', 'overlays'); wrap(g, 'recordForReplay', 'record');
    wrap(g.commentary, 'update', 'commentary'); wrap(g.world, 'advanceTo', 'physics'); wrap(g, 'onPhysicsEvent', 'event'); wrap(g, 'updateViews', 'views'); wrap(g, 'updatePlayerBat', 'bat');
    wrap(g.umpires, 'update', 'umpires'); wrap(g.ceremony, 'update', 'ceremony'); wrap(g.daylight, 'update', 'daylight'); wrap(g.ui, 'update', 'ui'); wrap(g.ui, 'updatePointer', 'pointer'); wrap(g.env, 'update', 'env');
    wrap(g.audio, 'update', 'audio'); wrap(g.batterView, 'update', 'batter'); wrap(g.nonStrikerView, 'update', 'nonstriker'); wrap(g.season, 'update', 'season'); wrap(g, 'tellNews', 'news'); wrap(g, 'startSession', 'startSession');
    wrap(g.playerBody, 'update', 'yourBody'); wrap(g.particles, 'update', 'particles'); wrap(g.quickSkip, 'update', 'skip'); wrap(g, 'nightCrowd', 'nightCrowd'); wrap(g, 'lookAhead', 'lookAhead'); wrap(g, 'endSession', 'endSession');
    wrap(g.env.crowd && g.env.crowd.userData, 'dress', 'crowdDress'); wrap(g.env.crowd && g.env.crowd.userData, 'setOccupancy', 'crowdFill'); wrap(g.ballFinder, 'update', 'finder'); wrap(g.crew, 'update', 'crew'); wrap(g.crew, 'duringReplay', 'crew');
    if (g.session) { wrap(g.session, 'update', 'session'); if (g.session.field) { wrap(g.session.field, 'update', 'field'); wrap(g.session.field, 'updateViews', 'fieldViews'); if (g.session.field.logic) wrap(g.session.field.logic, 'update', 'fieldLogic'); } wrap(g.session, 'updateViews', 'sessionViews'); wrap(g.session, 'planNext', 'planNext'); wrap(g.session, 'release', 'release'); wrap(g.session, 'finish', 'finish'); wrap(g.session, 'prepare', 'prepare'); }
    if (g.aiBatter) wrap(g.aiBatter, 'planShot', 'planShot');
    if (g.drs) wrap(g.drs, 'update', 'drs');
  };
  // (the next light on the ground is worked out for so many ms a frame, env.js work(): with a clock that stands still within a
  // frame that is all of it at once. Here a step for each ms instead, the same in every run.)
  if (g.env && g.env.work) { const f = g.env.work; g.env.work = (ms, painting) => { let more = true; for (let i = Math.max(1, Math.round(ms)); i > 0 && more; i--) more = f(0, painting); return more; }; }
  const sample0 = g.sampleFrame; let last = { upd: 0, rend: 0 };
  g.sampleFrame = function (n, work, upd, rend) { if (!H) last = { upd, rend }; return sample0.call(this, n, work, upd, rend); };
  if (H) { const f = g.frame, d = r.render; g.frame = function (...a) { const t = now(); f.apply(this, a); last = { upd: now() - t, rend: 0 }; }; r.render = function (...a) { const t = now(); d.apply(this, a); last.rend += now() - t; }; }
  let h = 0x811c9dc5 >>> 0;
  const mix = (s) => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } };
  const R = { upd: [], rend: [], px: [], tex: [], mip: [], kb: [], prog: [], wait: [], heap: [], what: [], parts: [], ctx: [] };
  let fi = 0, lastCtx = '', heap0 = 0, over = 0;
  const r2 = (x) => Math.round(x * 100) / 100;
  window.__hitch = {
    again() { for (const k in R) R[k] = []; h = 0x811c9dc5 >>> 0; fi = 0; lastCtx = ''; over = 0; },
    run(n, hz) {
      for (let k = 0; k < n; k++) {
        wrapAll();
        if (fi % hz === 36) {
          // (a page with a choice on it: the first; a new over's bowler page or a card: away with it)
          const w = g.ui.menuOpen && g.resultInfo && g.resultInfo.choices && g.ui.menu.widgets.find((x) => x.id === 'choice0');
          if (w) (w.onClick || w.fn || w.action)(); else if (H && g.ui.menuOpen && g.session && !g.session.done) g.ui.closeMenu(); else if (!H && g.session) S.ask();
        }
        if (H) H.frame(); else if (g.session && !g.ui.menuOpen) S.batControl();
        for (const q in cur) cur[q] = 0;
        for (const q in parts) delete parts[q];
        const m0 = performance.memory ? performance.memory.usedJSHeapSize : 0;
        window.__step(1, hz);
        const m1 = performance.memory ? performance.memory.usedJSHeapSize : 0;
        const s = g.session, c = g.ceremony && g.ceremony.cur, rep = g.replay && g.replay.active, inn = s && s.innings, b = g.world.ball;
        const ctx = `${s ? (s.isBowling ? 'bowl:' : 'bat:') + s.state + (s.hit ? '+hit' : '') : g.state}${c ? ' ' + c.name : ''}${rep ? ' replay:' + (g.replay.phase || '') : ''}${g.ui.menuOpen ? ' menu:' + g.ui.page : ''}${g.drs && g.drs.active ? ' drs' : ''}`;
        const top = Object.entries(parts).filter((e) => e[1] > 0.12).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([q, v]) => `${q} ${v.toFixed(2)}`).join(', ');
        R.upd.push(r2(last.upd)); R.rend.push(r2(last.rend)); R.px.push(Math.round(cur.px / 1000)); R.tex.push(cur.tex); R.mip.push(cur.mip); R.kb.push(Math.round(cur.kb)); R.prog.push(cur.prog); R.wait.push(cur.wait);
        R.heap.push(Math.round((m1 - m0) / 1024)); R.parts.push(top); R.ctx.push(ctx + (g.eventFrame ? ' *event' : '') + (ctx !== lastCtx ? ' <' : '')); lastCtx = ctx;
        mix(`${fi}|${b.active ? b.pos.x.toFixed(4) + ',' + b.pos.z.toFixed(4) : '-'}|${inn ? inn.runs + '/' + inn.wickets + '/' + inn.legal : ''}|${ctx};`);
        fi++;
        void heap0;
        if (g.gameOver && g.ui.menuOpen && g.ui.page === 'result' && ++over > 300) return true;
      }
      return false;
    },
    result() { const s = g.session, i = s && s.innings; return { ...R, digest: h.toString(16).padStart(8, '0'), end: `${s ? s.name || s.kind : '-'} ${i ? i.runs + '/' + i.wickets : ''} ${g.ui.page || ''}` }; },
  };
}

// ---------------------------------------------------------------- repeat and compare (node)
async function driver() {
  const repo = path.resolve(here, '../../..'), out = path.resolve(process.argv[2] || path.join(repo, 'tools/harness/out/hitches')), runs = +(process.env.RUNS || 2), all = [];
  for (let i = 0; i < runs; i++) {
    const dir = path.join(out, 'run' + (i + 1));
    const p = spawnSync(process.execPath, [path.join(repo, 'tools/harness/run.mjs'), fileURLToPath(import.meta.url), dir], { env: process.env, encoding: 'utf8', maxBuffer: 64 << 20 });
    const line = (p.stdout || '').split('\n').find((l) => l.startsWith('HITCHES'));
    if (!line) { console.log(`run ${i + 1} gave no result (exit ${p.status})\n${(p.stdout || '').slice(-1200)}`); continue; }
    console.log(line); all.push(JSON.parse(fs.readFileSync(path.join(dir, 'hitches.json'), 'utf8')));
  }
  report(all, +(process.env.TOP || 40));
}

export function report(all, top) {
  if (!all.length) return;
  const same = all.every((r) => r.digest === all[0].digest), n = Math.min(...all.map((r) => r.upd.length)), A = all[0];
  if (!same) console.log('(the runs differ: ' + all.map((r) => r.digest).join(' ') + ')');
  const min = (k, i) => Math.min(...all.map((r) => r[k][i]));
  const F = []; for (let i = 0; i < n; i++) { const u = min('upd', i), d = min('rend', i); const best = all.reduce((a, b) => (b.upd[i] < a.upd[i] ? b : a)); F.push({ i, u, d, w: u + d, px: min('px', i), kb: min('kb', i), tex: A.tex[i], mip: A.mip[i], prog: min('prog', i), wait: min('wait', i), heap: Math.max(...all.map((r) => r.heap[i])), parts: best.parts[i], ctx: A.ctx[i] }); }
  const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const W = F.map((f) => f.w), heaps = F.map((f) => f.heap).filter((x) => x >= 0);
  console.log(`${n} frames: work ms median ${q(W, 0.5).toFixed(2)}  p90 ${q(W, 0.9).toFixed(2)}  p99 ${q(W, 0.99).toFixed(2)}  p99.9 ${q(W, 0.999).toFixed(2)}  max ${Math.max(...W).toFixed(2)} | garbage kB a frame median ${q(heaps, 0.5)} mean ${(heaps.reduce((a, b) => a + b, 0) / heaps.length).toFixed(1)} p99 ${q(heaps, 0.99)} | programs linked ${F.reduce((a, f) => a + f.prog, 0)}`);
  console.log(`frames over 3 ms ${W.filter((x) => x > 3).length}, over 5 ms ${W.filter((x) => x > 5).length}, over 8 ms ${W.filter((x) => x > 8).length}; textures over 200 kpx in a frame ${F.filter((f) => f.px > 200).length}`);
  const row = (f) => `${String(f.i).padStart(6)}  ${f.w.toFixed(1).padStart(5)} = ${f.u.toFixed(1)}+${f.d.toFixed(1)}  tex ${f.tex}/${f.px}k${f.mip ? ' mip' + f.mip : ''} buf ${f.kb}k${f.prog ? ' PROG ' + f.prog : ''}${f.wait ? ' wait ' + f.wait : ''} heap ${f.heap}k  [${f.ctx}] ${f.parts}`;
  console.log('longest:'); for (const f of F.slice().sort((a, b) => b.w - a.w).slice(0, top)) console.log(row(f).slice(0, 230));
  console.log('most sent to the chip:'); for (const f of F.slice().sort((a, b) => b.px * 4 + b.kb - a.px * 4 - a.kb).slice(0, 12)) console.log(row(f).slice(0, 200));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await driver();
