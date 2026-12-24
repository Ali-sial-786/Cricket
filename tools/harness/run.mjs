// Headless harness for Crease VR: loads the game in Chromium with software GL and runs a scenario.
//
//   node tools/harness/run.mjs <scenario.mjs> <outDir>           (GAME_ROOT defaults to this repo)
//   GAME_ROOT=/path/to/other/tree node tools/harness/run.mjs ...  (test another worktree or snapshot)
//
// env:
//   XR=1          install the IWER WebXR emulator (Meta Quest 3, stereo) before the page loads; the game
//                 can then enter VR (scenario calls window.__game.requestXR('vr')). XR frames run in real time.
//   MANUAL=0      leave requestAnimationFrame alone in desktop mode (default: frames only advance on __step).
//   HZ=72         frame rate __step simulates (a scenario can pass its own to __step(n, hz)).
//   WIDTH/HEIGHT  viewport (else the scenario's `width`/`height` exports, else 1280x720).
//   TIMEOUT_MS    how long to wait for loading (default 15 min: software GL compiles every shader).
//   HEADFUL=1     show the browser (needs a display).
//   KEEP_DOM=1    keep the page's hero card and help over the canvas (hidden by default; or export keepDom).
//   ECHO=1        echo the page's console to stdout.
//   ISOLATE=1     serve the page cross-origin isolated (COOP/COEP; or export isolate = true): a ~5 us clock.
//   COLD=1        the page without the game's hidden run while it loads (src/game/dressRehearsal.js).
//   STORE='{"creasevr.settings.v2":{"batHand":"left"}}'   what the browser has kept of an earlier visit (localStorage).
//
// A scenario is an ES module:
//   export const width = 2064, height = 2208;        // optional viewport
//   export const xr = true;                           // optional: same as XR=1
//   export const isolate = true;                      // optional: same as ISOLATE=1
//   export default async function ({ page, shot, errors, outDir, log, step, cam }) { ... }
//     shot(name)        screenshot the page to <outDir>/<name>.png (returns the path)
//     errors            array of page errors and console.error lines so far (live)
//     step(n, hz)       advance n frames (desktop manual mode)
//     cam(x,y,z, lx,ly,lz, fov)   free camera: put the view at (x,y,z) looking at (lx,ly,lz), draw one frame
//     log(...)          console.log, also appended to <outDir>/log.txt
//
// In the page: window.__game (set by src/main.js when loading is done), window.__step(n, hz),
// window.__cam(x,y,z, lx,ly,lz, fov), window.__camOff() (give the camera back to the game),
// window.__harnessErrors, window.__simT (ms of simulated time), window.__seed(n) (async: reseed Math.random,
// game.rng and the physics rng, and put the stepped clock on a fixed base: a repeatable passage).
// In stepped mode no frame runs on the wall clock at all: manual mode starts as the game is set ready.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// Playwright: the container's preinstalled copy (CommonJS, found through NODE_PATH), else a local install.
const { chromium } = createRequire(import.meta.url)('playwright');
const repo = path.resolve(here, '../..');
const root = path.resolve(process.env.GAME_ROOT || repo);
const [scenarioArg, outArg] = process.argv.slice(2);
if (!scenarioArg) { console.error('usage: node tools/harness/run.mjs <scenario.mjs> [outDir]'); process.exit(2); }
const scenarioPath = path.resolve(scenarioArg);
const outDir = path.resolve(outArg || path.join(here, 'out', path.basename(scenarioArg, '.mjs')));
fs.mkdirSync(outDir, { recursive: true });
const scenario = await import(pathToFileURL(scenarioPath).href);
const XR = process.env.XR === '1' || scenario.xr === true;
const MANUAL = !XR && process.env.MANUAL !== '0' && scenario.manual !== false;
// Cross-origin isolated page (COOP/COEP): performance.now() to ~5 us instead of 100 us (cost measurements).
const ISOLATE = process.env.ISOLATE === '1' || scenario.isolate === true;
const width = +(process.env.WIDTH || scenario.width || 1280), height = +(process.env.HEIGHT || scenario.height || 720);
const logFile = path.join(outDir, 'log.txt');
fs.writeFileSync(logFile, '');
const log = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(s); fs.appendFileSync(logFile, s + '\n'); };

// three.js: the page's import map points at the CDN; serve the repo's own copy instead (offline, pinned).
const threeDir = [path.join(root, 'node_modules/three'), path.join(repo, 'node_modules/three')].find((d) => fs.existsSync(d));
if (!threeDir) { console.error('three.js not found: run `npm ci` in the repo (and GAME_ROOT)'); process.exit(2); }
const iwerFile = path.join(here, 'node_modules/iwer/build/iwer.js');
if (XR && !fs.existsSync(iwerFile)) { console.error('IWER not found: run `npm install` in tools/harness'); process.exit(2); }

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.svg': 'image/svg+xml', '.css': 'text/css', '.txt': 'text/plain' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = path.join(root, u === '/' ? 'index.html' : u);
  if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
    const iso = ISOLATE ? { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' } : {};
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store', ...iso });
    fs.createReadStream(f).pipe(res);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({
  headless: process.env.HEADFUL !== '1',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--js-flags=--expose-gc', '--enable-precise-memory-info'],
});
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => { errors.push('pageerror: ' + (e.stack || e.message || String(e)).split('\n').slice(0, 4).join(' | ')); });
page.on('console', (m) => {
  const t = m.text();
  if (m.type() === 'error' && !/favicon|Failed to load resource: the server responded with a status of 404/.test(t)) errors.push('console.error: ' + t.slice(0, 400));
  if (process.env.ECHO === '1') console.log('[page]', m.type(), t.slice(0, 300));
});
await page.route(/^https:\/\/cdn\.jsdelivr\.net\/npm\/three@[^/]+\/(.*)$/, (route) => {
  const rel = route.request().url().replace(/^https:\/\/cdn\.jsdelivr\.net\/npm\/three@[^/]+\//, '');
  const f = path.join(threeDir, rel);
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'missing ' + rel });
  route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(f), headers: { 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin' } });
});

// STORE='{…}': what the browser has kept of an earlier visit.
if (process.env.STORE) await page.addInitScript((kept) => { for (const k in kept) localStorage.setItem(k, typeof kept[k] === 'string' ? kept[k] : JSON.stringify(kept[k])); }, JSON.parse(process.env.STORE));
// COLD=1: without the game's hidden run while the page loads (src/game/dressRehearsal.js): what it is worth, and that it leaves nothing.
if (process.env.COLD === '1') await page.route('**/src/game/dressRehearsal.js', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: 'export const PLAYED = { monitor: { steps: 0, did: [] }, headset: { steps: 0, did: [] } }; export function* dressRehearsal() {}', headers: { 'cross-origin-resource-policy': 'cross-origin' } }));

if (XR) {
  await page.addInitScript({ content: fs.readFileSync(iwerFile, 'utf8') });
  await page.addInitScript(() => {
    const d = new window.IWER.XRDevice(window.IWER.metaQuest3);
    d.stereoEnabled = true;
    d.installRuntime({ forceInstall: true });   // (headless Chromium has a navigator.xr of its own, with no runtime)
    window.__xrDevice = d;
  });
}
// Frame control and the free camera.
await page.addInitScript(({ manual }) => {
  const nativeRAF = window.requestAnimationFrame.bind(window);
  const nativeCAF = window.cancelAnimationFrame.bind(window);
  let queue = new Map(), nextId = 1e9, isManual = false;
  window.__harnessErrors = [];
  window.addEventListener('error', (e) => window.__harnessErrors.push(String(e.message)));
  window.__simT = 0;
  window.requestAnimationFrame = (cb) => { if (!isManual) return nativeRAF(cb); const id = nextId++; queue.set(id, cb); return id; };
  window.cancelAnimationFrame = (id) => { if (queue.has(id)) queue.delete(id); else nativeCAF(id); };
  window.__manual = (on) => { if (on && !isManual) window.__simT = performance.now(); isManual = on; };
  window.__step = (n = 1, hz = 72) => {
    if (!isManual) window.__manual(true);
    for (let i = 0; i < n; i++) {
      window.__simT += 1000 / hz;
      const q = queue; queue = new Map();
      for (const cb of q.values()) cb(window.__simT);
    }
    return window.__simT;
  };
  // Free camera: detach the view from the game's rig for a picture; __camOff gives it back.
  let camState = null;
  window.__cam = (x, y, z, lx, ly, lz, fov = 70) => {
    const g = window.__game, c = g.camera;
    if (!camState) camState = { parent: c.parent, fov: c.fov, p: c.position.clone(), q: c.quaternion.clone() };
    if (c.parent !== g.scene) g.scene.add(c);   // world space
    c.position.set(x, y, z); c.up.set(0, 1, 0); c.lookAt(lx, ly, lz);
    c.fov = fov; c.aspect = innerWidth / innerHeight; c.updateProjectionMatrix(); c.updateMatrixWorld(true);
    // Figures near the free camera at full detail, as the game picks them from its own viewer (else a close-up of
    // a man far from the game's eye shows his far mesh). The game's next frame picks again from its own eye.
    if (window.__Humanoid) window.__Humanoid.updateLods(c.position);
    g.renderer.render(g.scene, c);
  };
  window.__camOff = () => {
    if (!camState) return;
    const g = window.__game, c = g.camera;
    camState.parent.add(c); c.position.copy(camState.p); c.quaternion.copy(camState.q); c.fov = camState.fov; c.updateProjectionMatrix();
    camState = null;
  };
  window.__wantManual = manual;
  // Stepped mode from the game's very first frame: main.js sets window.__game just before it starts its
  // animation loop, so no frame runs on the wall clock (a busy machine would run a different number of them).
  let gameRef;
  Object.defineProperty(window, '__game', { configurable: true, get: () => gameRef, set: (v) => { gameRef = v; if (manual && v) window.__manual(true); } });
  // Determinism (cost runs, digests): __seed(n) reseeds Math.random, game.rng and the physics world's rng
  // (both seeded from Date.now at load) and puts the stepped clock on a fixed base, so the same build plays
  // the same passage frame for frame. Call it before starting the session to be repeated.
  window.__seed = async (n = 1) => {
    const { makeRng } = await import('/src/physics/math.js');
    const r = makeRng((n * 7919 + 13) >>> 0);
    Math.random = () => r();
    const g = window.__game;
    if (g) { g.rng = makeRng(n >>> 0 || 1); if (g.world) g.world.rng = makeRng(((n + 6) >>> 0) || 7); }
    // (and the game's own clocks: where a frame falls between two steps of the physics decides the frame a ball is hit in)
    if (g && g.world && !g.session) g.simTime = g.world.time = g.clock = 1000;
    if (isManual) window.__simT = 1e7;
    return n;
  };
}, { manual: MANUAL });

const t0 = Date.now();
log(`harness: root=${root} scenario=${path.basename(scenarioPath)} ${width}x${height} xr=${XR} manual=${MANUAL}`);
await page.goto(base, { waitUntil: 'load' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: +(process.env.TIMEOUT_MS || 900000), polling: 500 });
log(`harness: loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
await page.evaluate(async () => { try { window.__Humanoid = (await import('/src/render/humanoid.js')).Humanoid; } catch (e) { console.warn('harness: no Humanoid for __cam LODs', e.message); } });
if (MANUAL) await page.evaluate(() => window.__manual(true));
// Pictures show the game only: the page's hero card and help (DOM over the canvas) are hidden unless KEEP_DOM=1.
if (process.env.KEEP_DOM !== '1' && scenario.keepDom !== true) await page.addStyleTag({ content: 'body > *:not(#app):not(:has(canvas)) { display: none !important; }' });

let shots = 0;
const shot = async (name) => { const f = path.join(outDir, `${name || 'shot' + (++shots)}.png`); await page.screenshot({ path: f }); return f; };
const step = (n = 1, hz = +(process.env.HZ || 72)) => page.evaluate(({ n, hz }) => window.__step(n, hz), { n, hz });
const cam = (...a) => page.evaluate((a) => window.__cam(...a), a);
let code = 0;
try {
  await scenario.default({ page, shot, errors, outDir, log, step, cam, root, base });
} catch (e) {
  code = 1;
  log('scenario error: ' + (e.stack || e.message || e));
}
log(`harness: page errors ${errors.length}` + (errors.length ? '\n  ' + errors.slice(0, 10).join('\n  ') : ''));
await browser.close();
server.close();
process.exit(code);
