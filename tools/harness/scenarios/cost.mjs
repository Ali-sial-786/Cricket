// Deterministic cost measurement: a seeded chase passage, the same frame for frame on every run of a build.
//
//   node tools/harness/run.mjs tools/harness/scenarios/cost.mjs <out>              one run of this tree
//   BASE_ROOT=<tree> node tools/harness/scenarios/cost.mjs [out]                   compare: base vs this tree
//   node tools/harness/scenarios/cost.mjs [out]                                     RUNS runs of this tree (noise)
//
// The passage: quality forced (QUALITY, default high: no governor), every random choice seeded (__seed:
// Math.random, game.rng -- the AI bowler, the AI batter, the fielders -- and the physics rng), the stepped
// clock on a fixed base, no audio (its samples decode on the wall clock), a chase started directly (no
// intro), your bat timed to the ball by the smoke test's controller. WARM frames, then FRAMES measured in a
// cycle of four (all from the same passage):
//   0 mono, timed       game.frame() CPU (upd) and the draw's CPU (rend: renderer.render, three + GL calls)
//   1 mono, counted     every WebGL call counted (wrappers on the context: never on a timed frame)
//   2 stereo, timed     the draw as a stereo pair (an ArrayCamera of two eyes 64 mm apart side by side, as
//                       three draws an XR frame): rendS; upd is also taken here
//   3 stereo, counted
// A per-frame digest of the ball (position to 1e-5 m), the score and the session state proves the passage
// repeats: two runs of a build print the same `digest`.
// Output: `COST {json}` (medians, means, p25/p75 of each metric; digest; ms resolution of the clock).
// Compare mode prints a table: base and build (mean over runs of each run's mean / median), the delta,
// and the run-to-run spread (max - min over runs) of each side, and whether each side's digests agree.
// env: QUALITY=high, SEED=1, WARM=300, FRAMES=960, RUNS=3 (compare), WIDTH/HEIGHT (default 640x360), HZ=72, TIME (day, evening, night).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installSmoke } from './smoke.mjs';

export const width = 640, height = 360;
export const isolate = true;          // (run.mjs: cross-origin isolated page, a ~5 us performance.now())
const here = path.dirname(fileURLToPath(import.meta.url));

export default async function ({ page, log, errors }) {
  const q = process.env.QUALITY || 'high', seed = +(process.env.SEED || 1);
  const warm = +(process.env.WARM || 300), frames = +(process.env.FRAMES || 960), hz = +(process.env.HZ || 72);
  await page.evaluate((q) => window.__game.perf.force(q), q);
  await page.evaluate((n) => window.__seed(n), seed);
  await page.evaluate(installSmoke, 1);
  await page.evaluate(async () => { window.__THREE = await import('three'); });
  await page.evaluate(installCost);
  await page.evaluate((t) => { const g = window.__game; if (t) g.settings.time = t; g.startSession('chase'); if (g.ui.menuOpen) g.ui.closeMenu(); }, process.env.TIME || '');
  for (let k = 0; k < warm; k += 120) await page.evaluate(({ n, hz }) => window.__cost.run(n, hz, false), { n: Math.min(120, warm - k), hz });
  for (let k = 0; k < frames; k += 120) await page.evaluate(({ n, hz }) => window.__cost.run(n, hz, true), { n: Math.min(120, frames - k), hz });
  const res = await page.evaluate(() => window.__cost.result());
  res.quality = q; res.seed = seed; res.warm = warm; res.frames = frames; res.errors = errors.length;
  log('COST ' + JSON.stringify(res));
  log(`cost: draws ${res.m.draws.med} programs ${res.m.programs.med} gl ${res.m.gl.med} | upd ${res.m.upd.tmean} ms rend ${res.m.rend.tmean} ms rendS ${res.m.rendS.tmean} ms (trimmed means) | digest ${res.digest} | clock res ${res.clockRes} ms`);
}

// In the page: the instrumentation and the stepped passage.
function installCost() {
  const g = window.__game, r = g.renderer, gl = r.getContext(), S = window.__smoke;
  const proto = Object.getPrototypeOf(gl);
  const names = Object.getOwnPropertyNames(proto).filter((k) => { try { return typeof proto[k] === 'function' && k !== 'constructor'; } catch { return false; } });
  const counts = Object.create(null);
  const wrappers = {};
  for (const k of names) { const f = proto[k]; counts[k] = 0; wrappers[k] = function (...a) { counts[k]++; return f.apply(this, a); }; }
  const instrument = (on) => { for (const k of names) { if (on) gl[k] = wrappers[k]; else delete gl[k]; } };
  const zero = () => { for (const k of names) counts[k] = 0; };
  // The stereo pair: two eyes 64 mm apart, side by side in the canvas (three's ArrayCamera path, as in XR).
  const T = window.__THREE;
  const eyes = [new T.PerspectiveCamera(), new T.PerspectiveCamera()];
  for (const e of eyes) e.viewport = new T.Vector4();
  const Arr = T.ArrayCamera;
  let arr = null;
  const makeStereo = (cam) => {
    if (!arr) {
      arr = new Arr(eyes);
      arr.matrixAutoUpdate = false;
    }
    const W = r.domElement.width, H = r.domElement.height;
    cam.updateMatrixWorld();
    for (let i = 0; i < 2; i++) {
      const e = eyes[i];
      e.fov = cam.fov; e.aspect = (W / 2) / H; e.near = cam.near; e.far = cam.far; e.updateProjectionMatrix();
      e.matrixWorld.copy(cam.matrixWorld);
      e.matrixWorld.multiply(e.matrix.makeTranslation(i ? 0.032 : -0.032, 0, 0));
      e.matrixWorldInverse.copy(e.matrixWorld).invert();
      e.layers.mask = cam.layers.mask;
    }
    arr.matrix.copy(cam.matrixWorld); arr.matrixWorldNeedsUpdate = true;
    arr.projectionMatrix.copy(eyes[0].projectionMatrix); arr.projectionMatrixInverse.copy(eyes[0].projectionMatrixInverse);
    arr.layers.mask = cam.layers.mask;
    return { W, H };
  };
  const render0 = r.render;
  let stereo = false, timed = false, drawT = 0;
  // (Drawing a frame again and keeping the fastest is no good: a repeat of the same frame uploads nothing --
  // matrices, bones, dynamic textures are already there -- and takes a quarter of the time.)
  r.render = function (scene, cam) {
    if (cam !== g.camera) return render0.call(this, scene, cam);
    let c = cam;
    if (stereo) { const { W, H } = makeStereo(cam); eyes[0].viewport.set(0, 0, W / 2, H); eyes[1].viewport.set(W / 2, 0, W / 2, H); c = arr; }
    if (!timed) return render0.call(this, scene, c);
    const t0 = performance.now();
    render0.call(this, scene, c);
    drawT = performance.now() - t0;
  };
  let last = null;
  const sample0 = g.sampleFrame;
  g.sampleFrame = function (now, work, upd, rend) { last = { upd, rend }; return sample0.call(this, now, work, upd, rend); };
  // The digest (FNV-1a over the frame's line).
  let h = 0x811c9dc5 >>> 0;
  const mix = (s) => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } };
  const rec = { upd: [], rend: [], rendS: [], draws: [], drawsS: [], calls: [], programs: [], textures: [], uniforms: [], buffers: [], gl: [], glS: [] };
  let fi = 0, lastEv = '';
  const timeline = [];
  const C = {
    run(n, hz, measure) {
      for (let k = 0; k < n; k++) {
        const ph = measure ? fi % 4 : 0, counted = measure && (ph === 1 || ph === 3);
        stereo = measure && ph >= 2;
        timed = measure && !counted; drawT = NaN;
        if (fi % hz === 0) S.ask();
        S.batControl();
        if (counted) { zero(); instrument(true); }
        r.info.autoReset = true;
        window.__step(1, hz);
        if (counted) instrument(false);
        stereo = false; timed = false;
        const s = g.session, b = g.world.ball, inn = s && s.innings;
        const ev = `${s ? s.state : '-'}${s && s.hit ? '+hit' : ''}`;
        if (ev !== lastEv) { timeline.push(`${fi}:${ev}`); lastEv = ev; }
        mix(`${fi}|${b.active ? b.pos.x.toFixed(5) + ',' + b.pos.y.toFixed(5) + ',' + b.pos.z.toFixed(5) : '-'}|${inn ? inn.runs + '/' + inn.wickets + '/' + inn.legal : ''}|${s ? s.state : '-'};`);
        fi++;
        if (!measure) continue;
        if (counted) {
          let tot = 0, draws = 0, uni = 0, buf = 0;
          for (const k of names) {
            const c = counts[k];
            if (!c) continue;
            tot += c;
            if (k.startsWith('draw') || k.startsWith('multiDraw')) draws += c;
            else if (k.startsWith('uniform')) uni += c;
            else if (k === 'bindBuffer' || k === 'bindVertexArray' || k.startsWith('buffer')) buf += c;
          }
          if (ph === 1) {
            rec.draws.push(draws); rec.gl.push(tot); rec.calls.push(r.info.render.calls);
            rec.programs.push(counts.useProgram); rec.textures.push(counts.bindTexture); rec.uniforms.push(uni); rec.buffers.push(buf);
          } else { rec.drawsS.push(draws); rec.glS.push(tot); }
        } else if (last) {
          rec.upd.push(last.upd);
          if (drawT === drawT) { if (ph === 0) rec.rend.push(drawT); else rec.rendS.push(drawT); }
        }
      }
      return fi;
    },
    result() {
      const st = (a) => {
        if (!a.length) return { n: 0 };
        const s = a.slice().sort((x, y) => x - y), q = (p) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))];
        const r4 = (x) => +x.toFixed(4);
        const lo = Math.floor(s.length * 0.1), hi = Math.max(lo + 1, s.length - lo), tr = s.slice(lo, hi);
        return { n: a.length, med: r4(q(0.5)), mean: r4(a.reduce((x, y) => x + y, 0) / a.length), tmean: r4(tr.reduce((x, y) => x + y, 0) / tr.length), p10: r4(q(0.1)), p25: r4(q(0.25)), p75: r4(q(0.75)), max: r4(s[s.length - 1]) };
      };
      // the clock's resolution: the smallest non-zero step of performance.now()
      let res = Infinity, t = performance.now();
      for (let i = 0; i < 200000 && res > 0.0005; i++) { const u = performance.now(); if (u !== t) { res = Math.min(res, u - t); t = u; } }
      const m = {};
      for (const k of Object.keys(rec)) m[k] = st(rec[k]);
      const s = g.session, inn = s && s.innings;
      const r3 = (a) => a.map((x) => Math.round(x * 1000) / 1000);
      return { m, per: { upd: r3(rec.upd), rend: r3(rec.rend), rendS: r3(rec.rendS) }, digest: h.toString(16).padStart(8, '0'), clockRes: +res.toFixed(4), framesRun: fi, timeline: timeline.join(' '), isolated: !!window.crossOriginIsolated, end: { state: s ? s.state : null, score: inn ? `${inn.runs}/${inn.wickets} (${inn.legal})` : null, middledOrEdged: s ? s.stats.middled + s.stats.edges : null }, level: g.perf.spec.name };
    },
  };
  window.__cost = C;
}

// ---------------------------------------------------------------- compare / repeat driver (node)
async function driver() {
  const repo = path.resolve(here, '../../..');
  const out = path.resolve(process.argv[2] || path.join(repo, 'tools/harness/out/cost'));
  const runs = +(process.env.RUNS || 3), base = process.env.BASE_ROOT ? path.resolve(process.env.BASE_ROOT) : null;
  const sides = base ? [['base', base], ['build', repo]] : [['build', repo]];
  const got = { base: [], build: [] };
  for (let i = 0; i < runs; i++) {
    const order = i % 2 ? sides.slice().reverse() : sides;      // alternate who goes first (drift on a shared machine)
    for (const [name, root] of order) {
      const dir = path.join(out, `${name}${i + 1}`);
      const t0 = Date.now();
      const p = spawnSync(process.execPath, [path.join(repo, 'tools/harness/run.mjs'), fileURLToPath(import.meta.url), dir], { env: { ...process.env, GAME_ROOT: root }, encoding: 'utf8', maxBuffer: 64 << 20 });
      const line = (p.stdout || '').split('\n').find((l) => l.startsWith('COST '));
      if (!line) { console.log(`cost: ${name} run ${i + 1} gave no result (exit ${p.status})\n${(p.stdout || '').slice(-1500)}\n${(p.stderr || '').slice(-800)}`); continue; }
      const res = JSON.parse(line.slice(5));
      got[name].push(res);
      console.log(`cost: ${name} run ${i + 1}: digest ${res.digest} upd ${res.m.upd.tmean} rend ${res.m.rend.tmean} rendS ${res.m.rendS.tmean} (trim means) draws ${res.m.draws.med} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    }
  }
  const rows = [
    ['draws (GL draw calls, mono)', 'draws', 'med'], ['draws, stereo pair', 'drawsS', 'med'], ['three info.render.calls', 'calls', 'med'],
    ['program switches (useProgram)', 'programs', 'med'], ['texture binds', 'textures', 'med'], ['uniform uploads', 'uniforms', 'med'], ['buffer/VAO binds', 'buffers', 'med'],
    ['GL calls, mono', 'gl', 'med'], ['GL calls, stereo', 'glS', 'med'],
    ['game.frame CPU ms (mean)', 'upd', 'mean'], ['game.frame CPU ms (trim mean)', 'upd', 'tmean'], ['game.frame CPU ms (median)', 'upd', 'med'], ['game.frame CPU ms (p25)', 'upd', 'p25'],
    ['draw CPU ms mono (mean)', 'rend', 'mean'], ['draw CPU ms mono (trim mean)', 'rend', 'tmean'], ['draw CPU ms mono (median)', 'rend', 'med'], ['draw CPU ms mono (p25)', 'rend', 'p25'],
    ['draw CPU ms stereo (mean)', 'rendS', 'mean'], ['draw CPU ms stereo (trim mean)', 'rendS', 'tmean'], ['draw CPU ms stereo (median)', 'rendS', 'med'], ['draw CPU ms stereo (p25)', 'rendS', 'p25'],
  ];
  const agg = (list, k, f) => { const v = list.map((r) => r.m[k] && r.m[k][f]).filter((x) => x != null); if (!v.length) return null; return { avg: v.reduce((a, b) => a + b, 0) / v.length, spread: Math.max(...v) - Math.min(...v) }; };
  // Frame by frame: the passage is the same in every run, so frame k of one run is frame k of another. The
  // fastest of a side's runs, frame by frame, drops what the machine's other loads added to any one run.
  const minRuns = (list, k) => {
    const a = list.map((r) => r.per && r.per[k]).filter(Boolean);
    if (!a.length) return null;
    const n = Math.min(...a.map((x) => x.length)), out = [];
    for (let i = 0; i < n; i++) out.push(Math.min(...a.map((x) => x[i])));
    const s = out.slice().sort((x, y) => x - y);
    return { mean: out.reduce((x, y) => x + y, 0) / n, med: s[Math.floor(n / 2)] };
  };
  const fmt = (x, d = 3) => (x == null ? '-' : (+x).toFixed(d));
  const lines = [];
  const pad = (s, n) => String(s).padEnd(n);
  lines.push(pad('metric', 32) + (base ? pad('base', 11) + pad('build', 11) + pad('delta', 11) + pad('delta%', 9) + pad('spread b/B', 16) : pad('build', 11) + pad('spread', 10)));
  for (const [label, k, f] of rows) {
    const B = agg(got.build, k, f), A = base ? agg(got.base, k, f) : null;
    const d = k === 'upd' || k.startsWith('rend') ? 3 : 1;
    if (base) lines.push(pad(label, 32) + pad(fmt(A && A.avg, d), 11) + pad(fmt(B && B.avg, d), 11) + pad(A && B ? (B.avg - A.avg >= 0 ? '+' : '') + fmt(B.avg - A.avg, d) : '-', 11) + pad(A && B && A.avg ? ((B.avg / A.avg - 1) * 100).toFixed(1) + '%' : '-', 9) + pad(`${fmt(A && A.spread, d)}/${fmt(B && B.spread, d)}`, 16));
    else lines.push(pad(label, 32) + pad(fmt(B && B.avg, d), 11) + pad(fmt(B && B.spread, d), 10));
  }
  for (const [label, k] of [['game.frame CPU ms (min-of-runs)', 'upd'], ['draw CPU ms mono (min-of-runs)', 'rend'], ['draw CPU ms stereo (min-of-runs)', 'rendS']]) {
    const B = minRuns(got.build, k), A = base ? minRuns(got.base, k) : null;
    if (base) lines.push(pad(label, 32) + pad(fmt(A && A.mean), 11) + pad(fmt(B && B.mean), 11) + pad(A && B ? (B.mean - A.mean >= 0 ? '+' : '') + fmt(B.mean - A.mean) : '-', 11) + pad(A && B && A.mean ? ((B.mean / A.mean - 1) * 100).toFixed(1) + '%' : '-', 9) + pad('(mean of per-frame min)', 16));
    else lines.push(pad(label, 32) + pad(fmt(B && B.mean), 11));
  }
  const same = (list) => list.length ? (new Set(list.map((r) => r.digest)).size === 1 ? `same digest ${list[0].digest} x${list.length}` : `DIGESTS DIFFER ${list.map((r) => r.digest).join(',')}`) : 'no runs';
  lines.push(`deterministic: build ${same(got.build)}` + (base ? ` | base ${same(got.base)}` : ''));
  lines.push(`passage: ${(got.build[0] || got.base[0] || {}).frames || '?'} frames after ${(got.build[0] || got.base[0] || {}).warm || '?'} warm-up, quality ${(got.build[0] || {}).level || '?'}, end ${JSON.stringify((got.build[0] || {}).end || null)}; clock resolution ${(got.build[0] || {}).clockRes} ms`);
  const txt = lines.join('\n');
  console.log(txt);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'table.txt'), txt + '\n');
  if (base) {
    const B = agg(got.build, 'draws', 'med'), A = agg(got.base, 'draws', 'med');
    const U = minRuns(got.build, 'upd'), Ua = minRuns(got.base, 'upd'), R = minRuns(got.build, 'rend'), Ra = minRuns(got.base, 'rend'), S = minRuns(got.build, 'rendS'), Sa = minRuns(got.base, 'rendS');
    const sp = agg(got.build, 'upd', 'tmean'), spa = agg(got.base, 'upd', 'tmean');
    const d = (x, y) => (x && y ? (x.mean - y.mean >= 0 ? '+' : '') + fmt(x.mean - y.mean) : '?');
    console.log(`COSTDELTA: draws ${A && B ? fmt(B.avg - A.avg, 1) : '?'} upd ${d(U, Ua)} ms rend ${d(R, Ra)} ms rendS ${d(S, Sa)} ms (min-of-runs means; run-to-run spread of upd trimmed means ${sp && spa ? fmt(Math.max(sp.spread, spa.spread)) : '?'} ms)`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await driver();
