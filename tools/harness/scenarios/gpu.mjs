// A GPU-cost proxy in software GL: the wall time of drawing fixed views (render + a 1-pixel readPixels, so
// SwiftShader's rasterising is inside the time), median of many draws, with the whole scene and with each
// big group hidden (the variants drawn in turn, draw by draw). What a group costs = all - (all with it hidden).
//
//   node tools/harness/run.mjs tools/harness/scenarios/gpu.mjs <out>              one run of this tree
//   BASE_ROOT=<tree> node tools/harness/scenarios/gpu.mjs [out]                   compare: base vs this tree
//
// Views (vertical fov FOV, default 96, in a Quest-eye-shaped canvas 774 x 828):
//   crease   from the crease ahead, the batter's eye down the pitch to the bowler's end
//   pitch    looking down at the pitch in front of you
//   sky      a fielder looking up into the sky
//   stands   side-on at the stands from the middle
// Groups hidden in turn: crowd, stadium (the bowl, roofs, screens: all of the stadium's tree but the crowd,
// the sky and the boards, which hang inside it), sky (sky dome,
// skyline), boards (the LED boundary boards), players (every figure).
// The scene: a seeded chase, 200 frames in (the field set, the bowler at his mark), quality QUALITY (high).
// Output: `GPU {json}` with ms[view][variant] = median, and a table (also the cost of each group).
// Compare: RUNS runs (default 3) of base and build interleaved; a table of medians, deltas and spread.
// env: N=15 (draws per view and variant), QUALITY=high, FOV=96, VIEWS, GROUPS (comma lists), RUNS, TIME (day, evening, night: the light).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const width = 774, height = 828;
const here = path.dirname(fileURLToPath(import.meta.url));
const CZ = -10.06;
const VIEWS = {
  crease: [[-0.1, 1.65, -1.15], [0.1, 1.25, -20]],
  pitch: [[0.3, 1.7, -1.6], [0.2, 0, -4.2]],
  sky: [[10, 1.7, 50], [8, 30, 56]],
  stands: [[0, 1.7, CZ], [84, 9, CZ + 4]],
};
const GROUPS = ['crowd', 'stadium', 'sky', 'boards', 'players'];

export default async function ({ page, log }) {
  const n = +(process.env.N || 15), fov = +(process.env.FOV || 96);
  const views = (process.env.VIEWS || Object.keys(VIEWS).join(',')).split(',').filter((v) => VIEWS[v]);
  const groups = (process.env.GROUPS || GROUPS.join(',')).split(',').filter((v) => GROUPS.includes(v));
  await page.evaluate((q) => window.__game.perf.force(q), process.env.QUALITY || 'high');
  await page.evaluate((s) => window.__seed(s), +(process.env.SEED || 1));
  await page.evaluate((t) => { const g = window.__game; if (t) g.settings.time = t; g.startSession('chase'); if (g.ui.menuOpen) g.ui.closeMenu(); window.__step(200, 72); }, process.env.TIME || '');
  await page.evaluate(async () => { window.__HumanoidAll = (await import('/src/render/humanoid.js')).Humanoid.all; });
  const found = await page.evaluate(installGpu);
  log(`gpu: groups ${JSON.stringify(found)}`);
  const ms = {};
  for (const v of views) {
    ms[v] = await page.evaluate(({ e, t, fov, variants, n }) => window.__gpu.time(e, t, fov, variants, n), { e: VIEWS[v][0], t: VIEWS[v][1], fov, variants: ['all', ...groups], n });
  }
  log('GPU ' + JSON.stringify({ ms, n, fov, size: `${width}x${height}`, groups: found }));
  const pad = (s, k) => String(s).padEnd(k);
  log(pad('view', 9) + pad('all', 9) + groups.map((g) => pad('-' + g, 15)).join(''));
  for (const v of views) log(pad(v, 9) + pad(ms[v].all.toFixed(1), 9) + groups.map((g) => pad(`${ms[v][g].toFixed(1)} (${(ms[v].all - ms[v][g]).toFixed(1)})`, 15)).join(''));
  log('gpu: ms per draw (median); "-group" = with that group hidden, (n) = what the group costs');
}

function installGpu() {
  const g = window.__game, r = g.renderer, gl = r.getContext(), scene = g.scene, cam = g.camera;
  const named = (re) => { const out = []; scene.traverse((o) => { if (o.name && re.test(o.name)) out.push(o); }); return out; };
  const crowd = g.env && g.env.crowd ? [g.env.crowd] : named(/^crowd$/);
  const stadium = named(/^stadium$/);
  const sky = named(/^(sky|skyline)$/);
  const boards = named(/^led$|board/i).filter((o) => !crowd.includes(o));
  // The figures: every Humanoid's root (humanoid.js keeps the list).
  const players = (window.__HumanoidAll || []).map((h) => h.root).filter(Boolean);
  // Hide a group: its objects; the stadium keeps the crowd, sky and boards (they hang inside its tree).
  const hideExcept = (root, keep, list) => {
    for (const c of root.children) {
      if (keep.some((k) => k === c)) continue;
      let holds = false; c.traverse((o) => { if (keep.includes(o)) holds = true; });
      if (holds) hideExcept(c, keep, list); else if (c.visible) { c.visible = false; list.push(c); }
    }
  };
  const hide = (variant) => {
    const list = [];
    const off = (arr) => { for (const o of arr) if (o.visible) { o.visible = false; list.push(o); } };
    if (variant === 'crowd') off(crowd);
    else if (variant === 'stadium') for (const s of stadium) hideExcept(s, [...crowd, ...sky, ...boards], list);
    else if (variant === 'sky') off(sky);
    else if (variant === 'boards') off(boards);
    else if (variant === 'players') off(players);
    return () => { for (const o of list) o.visible = true; };
  };
  const px = new Uint8Array(4);
  window.__gpu = {
    // The variants in turn, draw by draw (so drift on a shared machine falls on all of them alike).
    time(e, t, fov, variants, n) {
      if (cam.parent !== scene) scene.add(cam);
      cam.position.set(e[0], e[1], e[2]); cam.up.set(0, 1, 0); cam.lookAt(t[0], t[1], t[2]);
      cam.fov = fov; cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
      const ts = {};
      for (const v of variants) ts[v] = [];
      for (let i = 0; i < n + 2; i++) {
        for (const v of variants) {
          const restore = hide(v);
          const t0 = performance.now();
          r.render(scene, cam);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          const dt = performance.now() - t0;
          restore();
          if (i >= 2) ts[v].push(dt);
        }
      }
      const out = {};
      for (const v of variants) { const a = ts[v].sort((x, y) => x - y); out[v] = +a[Math.floor(a.length / 2)].toFixed(2); }
      return out;
    },
  };
  return { crowd: crowd.length, stadium: stadium.length, sky: sky.length, boards: boards.length, players: players.length };
}

async function driver() {
  const repo = path.resolve(here, '../../..');
  const out = path.resolve(process.argv[2] || path.join(repo, 'tools/harness/out/gpu'));
  const runs = +(process.env.RUNS || 3), base = process.env.BASE_ROOT ? path.resolve(process.env.BASE_ROOT) : null;
  const sides = base ? [['base', base], ['build', repo]] : [['build', repo]];
  const got = { base: [], build: [] };
  for (let i = 0; i < runs; i++) {
    for (const [name, root] of (i % 2 ? sides.slice().reverse() : sides)) {
      const p = spawnSync(process.execPath, [path.join(repo, 'tools/harness/run.mjs'), fileURLToPath(import.meta.url), path.join(out, `${name}${i + 1}`)], { env: { ...process.env, GAME_ROOT: root }, encoding: 'utf8', maxBuffer: 64 << 20 });
      const line = (p.stdout || '').split('\n').find((l) => l.startsWith('GPU '));
      if (!line) { console.log(`gpu: ${name} run ${i + 1} gave no result (exit ${p.status})\n${(p.stdout || '').slice(-1500)}`); continue; }
      got[name].push(JSON.parse(line.slice(4)).ms);
      console.log(`gpu: ${name} run ${i + 1} done`);
    }
  }
  const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const lines = [];
  const pad = (s, k) => String(s).padEnd(k);
  const first = got.build[0] || got.base[0];
  if (!first) { console.log('gpu: no results'); return; }
  lines.push(pad('view/variant', 20) + (base ? pad('base', 9) + pad('build', 9) + pad('delta', 9) + pad('delta%', 8) + pad('spread b/B', 12) : pad('build', 9) + pad('spread', 9)));
  for (const v of Object.keys(first)) {
    for (const variant of Object.keys(first[v])) {
      const B = got.build.map((m) => m[v][variant]), A = got.base.map((m) => m[v][variant]);
      const sp = (x) => (x.length ? (Math.max(...x) - Math.min(...x)).toFixed(1) : '-');
      const label = `${v} ${variant === 'all' ? 'all' : '-' + variant}`;
      if (base) lines.push(pad(label, 20) + pad(med(A)?.toFixed(1), 9) + pad(med(B)?.toFixed(1), 9) + pad((med(B) - med(A) >= 0 ? '+' : '') + (med(B) - med(A)).toFixed(1), 9) + pad(((med(B) / med(A) - 1) * 100).toFixed(1) + '%', 8) + pad(`${sp(A)}/${sp(B)}`, 12));
      else lines.push(pad(label, 20) + pad(med(B)?.toFixed(1), 9) + pad(sp(B), 9));
    }
  }
  const txt = lines.join('\n');
  console.log(txt);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'table.txt'), txt + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await driver();
