// Two trees (or two lights) drawn in turns in one browser: the graphics cost of one against the other, paired.
// Separate runs on a shared machine differ by 20-40 %, more than what is looked for; here both pages are open at
// once and draw the same views turn by turn, so whatever else the machine does falls on both.
//
//   node tools/harness/pair.mjs <treeA>[:day|evening|night] <treeB>[:day|evening|night] [pairs, default 13]
//   e.g. git worktree add /tmp/old <commit>; node tools/harness/pair.mjs /tmp/old:day .:day
//        node tools/harness/pair.mjs .:day .:night
//
// Prints for each view the median ms a draw of A and of B (software GL: only their ratio means anything) and the
// median of B / A over the pairs: good to about 2 % with 25 pairs.
// env: VIEWS=crease,pitch,sky,stands (as scenarios/gpu.mjs), bowl; KIND=chase|over|match, AT=200 (frames into it, seeded), QUALITY=high,
//      ONLY=<regex> / HIDE=<regex> (objects by name: '^crowd-sector$', '^stadium-sector$', '^led$', '^sky$' ...),
//      NOPEOPLE=1 (the men hidden: two trees seldom have the same of them in the picture)
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
if (process.argv.length < 4) { console.error('usage: node tools/harness/pair.mjs <treeA>[:light] <treeB>[:light] [pairs]'); process.exit(2); }
const sides = process.argv.slice(2, 4).map((a) => { const [root, time] = a.split(':'); return [path.resolve(root), time || '']; });
const N = +(process.argv[4] || 13);
const VIEWS = {
  crease: [[-0.1, 1.65, -1.15], [0.1, 1.25, -20]],
  pitch: [[0.3, 1.7, -1.6], [0.2, 0, -4.2]],
  sky: [[10, 1.7, 50], [8, 30, 56]],
  stands: [[0, 1.7, -10.06], [84, 9, -6.06]],
  bowl: [[-0.4, 1.75, -18.6], [0, 1.1, 0]],         // (what you see as you let the ball go: with KIND=over)
};
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.css': 'text/css' };
const serve = (root) => new Promise((ok) => {
  const s = http.createServer((q, r) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(root, u === '/' ? 'index.html' : u);
    if (!f.startsWith(root)) { r.writeHead(403); return r.end(); }
    fs.stat(f, (e, st) => {
      if (e || !st.isFile()) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' });      // (a 5 us clock)
      fs.createReadStream(f).pipe(r);
    });
  });
  s.listen(0, '127.0.0.1', () => ok(s));
});
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows'] });

const pages = await Promise.all(sides.map(async ([root, time]) => {
  const threeDir = [path.join(root, 'node_modules/three'), path.join(repo, 'node_modules/three')].find((d) => fs.existsSync(d));
  const srv = await serve(root), page = await (await browser.newContext({ viewport: { width: 774, height: 828 }, deviceScaleFactor: 1 })).newPage();
  await page.route(/^https:\/\/cdn\.jsdelivr\.net\/npm\/three@[^/]+\/(.*)$/, (route) => {
    const f = path.join(threeDir, route.request().url().replace(/^https:\/\/cdn\.jsdelivr\.net\/npm\/three@[^/]+\//, ''));
    route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(f), headers: { 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin' } });
  });
  // (frames only when asked for, from the game's first one: run.mjs)
  await page.addInitScript(() => {
    let q = new Map(), id = 1, manual = false, g; const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => { if (!manual) return raf(cb); q.set(++id, cb); return id; };
    window.cancelAnimationFrame = (i) => q.delete(i);
    window.__t = 1e7;
    window.__step = (n) => { for (let i = 0; i < n; i++) { window.__t += 1000 / 72; const p = q; q = new Map(); for (const cb of p.values()) cb(window.__t); } };
    Object.defineProperty(window, '__game', { configurable: true, get: () => g, set: (v) => { g = v; manual = true; } });
  });
  await page.goto(`http://127.0.0.1:${srv.address().port}/`);
  await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 600000, polling: 300 });
  await page.evaluate(async ({ time, frames, quality, hide, only, nop, kind }) => {
    const g = window.__game, { makeRng } = await import('/src/physics/math.js'), r0 = makeRng(7932);
    Math.random = () => r0(); g.rng = makeRng(1); g.world.rng = makeRng(7);
    g.perf.force(quality); if (time) g.settings.time = time;
    const R = g.renderer.render; g.renderer.render = () => {};
    g.startSession(kind); if (g.ui.menuOpen) g.ui.closeMenu();
    window.__step(frames - 2); g.renderer.render = R; window.__step(2);
    const named = (o, re) => { for (let p = o; p; p = p.parent) if (p.name && re.test(p.name)) return true; return false; };
    if (hide) { const re = new RegExp(hide); g.scene.traverse((o) => { if (o.name && re.test(o.name)) o.visible = false; }); }
    // (only: everything else drawn as nothing, its children still there)
    if (only) { const re = new RegExp(only); g.scene.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLine) && !named(o, re)) { const m = (Array.isArray(o.material) ? o.material : [o.material]).map((x) => Object.assign(x.clone(), { visible: false })); o.material = Array.isArray(o.material) ? m : m[0]; } }); }
    if (nop) for (const h of (await import('/src/render/humanoid.js')).Humanoid.all) h.root.visible = false;
    const cam = g.camera, gl = g.renderer.getContext(), px = new Uint8Array(4);
    window.__draw = (e, t, n) => {
      if (cam.parent !== g.scene) g.scene.add(cam);
      cam.position.set(...e); cam.up.set(0, 1, 0); cam.lookAt(...t); cam.fov = 96; cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
      const out = [];
      for (let i = 0; i < n + 1; i++) { const a = performance.now(); g.renderer.render(g.scene, cam); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i) out.push(performance.now() - a); }     // (read back: the drawing is inside the time)
      return out;
    };
  }, { time, frames: +(process.env.AT || 200), quality: process.env.QUALITY || 'high', hide: process.env.HIDE || '', only: process.env.ONLY || '', nop: process.env.NOPEOPLE === '1', kind: process.env.KIND || 'chase' });
  return page;
}));

const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
console.log(`A ${sides[0].filter(Boolean).join(' ')}\nB ${sides[1].filter(Boolean).join(' ')}`);
for (const v of (process.env.VIEWS || Object.keys(VIEWS).join(',')).split(',').filter((k) => VIEWS[k])) {
  const got = [[], []], ratio = [];
  for (let i = 0; i < N; i++) {
    const m = [];
    for (const k of i % 2 ? [1, 0] : [0, 1]) { const a = await pages[k].evaluate(({ e, t }) => window.__draw(e, t, 3), { e: VIEWS[v][0], t: VIEWS[v][1] }); m[k] = Math.min(...a); got[k].push(...a); }
    ratio.push(m[1] / m[0]);
  }
  console.log(`${v.padEnd(8)} A ${med(got[0]).toFixed(1).padStart(6)} ms   B ${med(got[1]).toFixed(1).padStart(6)} ms   B / A ${med(ratio).toFixed(3)}`);
}
await browser.close();
process.exit(0);
