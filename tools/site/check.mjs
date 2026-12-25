// The published site in a real browser: put together as .github/workflows/pages.yml does, visited, kept on the device (sw.js,
// src/keep.js), started and played with every server gone, followed by a newer version, and a kept copy that is broken.
//   node tools/site/check.mjs [step,...]        steps: offline, newer, asked, broken (default: all; about half a minute each)
// Needs the harness's Chromium (tools/harness/README.md) and node_modules/three (npm install): it stands in for the CDN.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listOf, walk } from './files.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), { chromium } = createRequire(import.meta.url)('playwright');
const steps = (process.argv[2] || 'offline,newer,asked,broken').split(','), site = fs.mkdtempSync(path.join(os.tmpdir(), 'crease-site-')), GAME = 'src/game/game.js';
const say = (...a) => console.log(...a), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (yes, text) => { say(`${yes ? 'ok  ' : 'BAD '} ${text}`); if (!yes) bad++; };

// (as the workflow puts it together)
for (const f of ['index.html', 'sw.js', 'manifest.webmanifest', 'src', 'assets']) fs.cpSync(path.join(root, f), path.join(site, f), { recursive: true });
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
// A server of a folder that can be switched off; seen: what it was asked for (and what it sent whole).
function serve(dir, strip = '') {
  const S = { seen: [], port: 0, socks: new Set(), stale: {} };
  const answer = (q, a) => {
    const u = new URL(q.url, 'http://x'), p = decodeURIComponent(u.pathname).replace(strip, '').replace(/^\//, '') || 'index.html', f = path.join(dir, p); S.seen.push(p + u.search);
    if (!f.startsWith(dir) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { a.writeHead(404); return a.end(); }
    const body = S.stale[p] && !u.search ? S.stale[p] : fs.readFileSync(f);
    a.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'max-age=600', 'access-control-allow-origin': '*' }); a.end(body);
  };
  S.on = () => new Promise((r) => { S.server = http.createServer(answer); S.server.on('connection', (s) => { S.socks.add(s); s.on('close', () => S.socks.delete(s)); }); S.server.listen(S.port, '127.0.0.1', () => { S.port = S.server.address().port; r(); }); });
  S.off = () => new Promise((r) => { S.server.close(r); for (const s of S.socks) s.destroy(); });
  return S;
}
const web = serve(site), cdn = serve(path.join(root, 'node_modules/three'), /^\/npm\/three@[^/]+/);
await web.on(); await cdn.on();
{ const f = path.join(site, 'index.html'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll('https://cdn.jsdelivr.net/', `http://127.0.0.1:${cdn.port}/`)); }
let made = 0; const publish = (as) => { if (as) { const f = path.join(site, GAME); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/this\.version = '[^']*'/, `this.version = '${as}'`)); } const l = listOf(site, `v${++made}`); fs.writeFileSync(path.join(site, 'files.js'), `self.SITE = ${JSON.stringify(l)};\n`); return l; };

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
async function open(ctx) { const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message)); page.on('framenavigated', (f) => { if (f === page.mainFrame()) page.loads = (page.loads || 0) + 1; }); return page; }
const url = () => `http://127.0.0.1:${web.port}/?keep`, ready = (page) => page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 100000 }), version = (page) => page.evaluate(() => window.__game.version);
const kept = (page) => page.evaluate(async () => { const o = {}; for (const k of await caches.keys()) o[k] = (await (await caches.open(k)).keys()).length; return o; });
const worker = (page, state) => page.waitForFunction(async (s) => { const r = await navigator.serviceWorker.getRegistration(); return !!r && !!r[s]; }, state, { timeout: 60000 });
const note = (page) => page.evaluate(() => { const k = document.getElementById('kept'); return k.hidden ? '' : k.innerText.trim(); });

// A first visit: the copy is made.
async function visit() {
  const list = publish('1.0.1'), ctx = await browser.newContext({ viewport: { width: 640, height: 400 } }), page = await open(ctx); errors.length = 0; web.seen.length = 0;
  await page.goto(url()); await ready(page); await worker(page, 'active'); await wait(300);
  return { list, ctx, page };
}
const STEPS = {
  async offline() {
    const { list, ctx, page } = await visit(), c = await kept(page), core = Object.keys(list.files).filter((p) => !p.endsWith('.ogg') || !p.startsWith('assets/commentary/'));
    ok(c['crease-v1'] === core.length + list.cdn.length + 1, `kept: ${JSON.stringify(c)} (${core.length} files, ${list.cdn.length} of three.js, the list)`); ok(/without the internet/.test(await note(page)), `the page says: "${await note(page)}"`);
    await web.off(); await cdn.off(); await page.reload(); const t0 = Date.now(); await ready(page);
    ok(true, `started with every server gone, in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    const s = await page.evaluate(async () => { const g = window.__game; g.actions.start('chase'); if (g.ui.menuOpen) g.ui.closeMenu(); await new Promise((r) => setTimeout(r, 4000)); return { on: !!g.session, t: g.world.time, sounds: g.samples.buffers.size, files: Object.keys(g.samples.files).length }; });
    ok(s.on && s.sounds === s.files, `a match under way, ${s.sounds} of ${s.files} sounds there`); ok(!errors.length, `errors: ${errors.join(' | ') || 'none'}`);
    await web.on(); await cdn.on(); await ctx.close();
  },
  async newer() {
    const { ctx, page } = await visit(); web.seen.length = 0; publish('1.0.2'); page.loads = 0;
    await page.reload(); await page.waitForFunction(() => window.__game && window.__game.version === '1.0.2', null, { timeout: 100000 });
    const got = web.seen.filter((p) => !/^(sw|files)\.js/.test(p)), c = await kept(page); ok(page.loads === 2, `a newer version: the page loaded ${page.loads} times (the old one, then by itself the new one)`);
    ok(got.every((p) => p.startsWith(GAME)), `fetched: ${[...new Set(got)].join(', ')}`); ok(Object.keys(c).filter((k) => k !== 'crease-lines').join() === 'crease-v2', `kept: ${JSON.stringify(c)}`);
    // (an old copy of a file in the network's way: fetched past it, or not taken at all)
    const f = path.join(site, GAME); web.stale[GAME] = fs.readFileSync(f); publish('1.0.3'); await page.reload(); await page.waitForFunction(() => window.__game && window.__game.version === '1.0.3', null, { timeout: 100000 }); web.stale = {};
    ok(true, 'the next one past a stale copy of a file'); ok(!errors.length, `errors: ${errors.join(' | ') || 'none'}`); await ctx.close();
  },
  async asked() {
    const { ctx, page } = await visit(); await page.reload({ waitUntil: 'commit' }); await page.waitForFunction(() => document.getElementById('app')); await ready(page); await page.mouse.click(600, 380); publish('1.0.4');
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update()); await worker(page, 'waiting'); await wait(300);
    ok(/newer version/i.test(await note(page)) && await version(page) === '1.0.1', `in the middle of a game it waits: "${(await note(page)).replace(/\s+/g, ' ')}"`);
    await page.click('#renew'); await page.waitForFunction(() => window.__game && window.__game.version === '1.0.4', null, { timeout: 100000 }); ok(true, 'and starts when asked to'); ok(!errors.length, `errors: ${errors.join(' | ') || 'none'}`); await ctx.close();
  },
  async broken() {
    const { ctx, page } = await visit();
    await page.evaluate(async () => { const c = await caches.open('crease-v' + [...await caches.keys()].map((k) => +(/^crease-v(\d+)$/.exec(k) || [0, 0])[1]).sort((a, b) => b - a)[0]), k = (await c.keys()).find((r) => /src\/main\.js$/.test(r.url)); await c.put(k, new Response('import { nothing } from "./keep.js";', { headers: { 'Content-Type': 'text/javascript' } })); });
    await page.reload(); await ready(page); ok(await version(page) === '1.0.1', 'a kept copy that cannot start is thrown away, and the game started from the network'); await ctx.close();
  },
};
for (const s of steps) { say(`-- ${s}`); made = 0; for (const f of [GAME]) fs.copyFileSync(path.join(root, f), path.join(site, f)); try { await STEPS[s](); } catch (e) { ok(false, `${s}: ${(e.message || e).split('\n')[0]}`); } }
await browser.close(); await web.off().catch(() => {}); await cdn.off().catch(() => {}); fs.rmSync(site, { recursive: true, force: true });
say(bad ? `${bad} BAD` : 'all well'); process.exit(bad ? 1 : 0);
