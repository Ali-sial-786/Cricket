// The game kept on your device (sw.js, src/keep.js, tools/site/files.mjs, manifest.webmanifest): the list has every file the page and
// the game load, three.js too; the worker keeps one whole version, each file checked, fetches of a newer one only what has changed,
// and never gives a page half of each; the commentator's lines are kept as they are heard, or all of them when asked.
// (In a real browser, with every server gone: tools/site/check.mjs.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { listOf, cdnOf, hash } from '../tools/site/files.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
// The site as the workflow puts it together: only what it copies.
function site() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crease-')), copied = /cp ([^\n]*index\.html[^\n]*) _site\//.exec(read('.github/workflows/pages.yml'))[1].split(/\s+/);
  for (const f of [...copied, 'src', 'assets']) fs.cpSync(path.join(root, f), path.join(dir, f), { recursive: true });
  return dir;
}

test('the list of the published site has every file the page, the game and three.js load', () => {
  const dir = site(), L = listOf(dir, 'abc');
  try {
    for (const m of read('index.html').matchAll(/(?:src|href)="\.\/([^"]+)"/g)) assert.ok(m[1] in L.files, `index.html loads ${m[1]}`);
    for (const p of Object.keys(L.files).filter((f) => /^src\/.*\.js$/.test(f))) for (const m of read(p).matchAll(/(?:from|import)\s+['"](\.[^'"]+)['"]/g)) { const q = path.posix.join(path.posix.dirname(p), m[1]); assert.ok(q in L.files, `${p} imports ${q}`); }
    const lines = read('assets/commentary/manifest.json').match(/[\w-]+\.ogg/g); assert.ok(lines.length > 1000);
    for (const id of lines) assert.ok(`assets/commentary/${id}` in L.files, `a line of the commentary: ${id}`);
    assert.ok(Object.values(L.files).every((h) => /^[0-9a-f]{12}$/.test(h)) && !('sw.js' in L.files) && !('files.js' in L.files));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  // three.js: what its modules import of their own is in it too
  const three = path.join(root, 'node_modules/three'); if (!fs.existsSync(three)) return;
  const cdn = cdnOf(root), at = /^https:\/\/cdn\.jsdelivr\.net\/npm\/three@([^/]+)\//.exec(cdn[0]); assert.equal(at[1], JSON.parse(read('package.json')).devDependencies.three, 'the version the tests run with');
  for (const u of cdn) for (const m of fs.readFileSync(path.join(three, u.slice(at[0].length)), 'utf8').matchAll(/from\s+['"](\.[^'"]+)['"]/g)) assert.ok(cdn.includes(new URL(m[1], u).href), `${u} imports ${m[1]}`);
});

test('the app\'s manifest: its icons are there, as big as it says', () => {
  const m = JSON.parse(read('manifest.webmanifest')); assert.ok(m.name && m.short_name && m.display === 'standalone' && m.start_url === './' && m.scope === './');
  for (const i of m.icons) {
    const b = fs.readFileSync(path.join(root, i.src)); if (i.type !== 'image/png') continue;
    assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, i.sizes, i.src);
  }
  assert.ok(['192x192', '512x512'].every((s) => m.icons.some((i) => i.sizes === s && i.purpose === 'any')) && m.icons.some((i) => i.purpose === 'maskable'));
  assert.match(read('.github/workflows/pages.yml'), /node tools\/site\/files\.mjs _site/);
  assert.equal(/this\.version = '([^']+)'/.exec(read('src/game/game.js'))[1], JSON.parse(read('package.json')).version, 'the version the menu shows');
});

// ---------------------------------------------------------------- the worker, in a make-believe browser
const HOME = 'https://a.b/game/';
// net: { path: text } as the server has it now; stale: what a cache on the way still gives for a plain address.
function browser() {
  const stores = new Map(), W = { net: {}, stale: {}, cdn: { 'https://cdn.x/three@1/three.js': 'three' }, asked: [], stores, down: false };
  const urlOf = (r) => (typeof r === 'string' ? r : r.url);
  const open = (name) => { if (!stores.has(name)) stores.set(name, new Map()); const m = stores.get(name); return {
    match: async (r) => { const e = m.get(urlOf(r)); return e ? new Response(e.body, { headers: e.headers }) : undefined; },
    put: async (r, res) => { m.set(urlOf(r), { body: Buffer.from(await res.arrayBuffer()), headers: { 'Content-Type': res.headers.get('Content-Type') || '' } }); },
    keys: async () => [...m.keys()].map((url) => ({ url })), delete: async (r) => m.delete(urlOf(r)) }; };
  const caches = { open: async (n) => open(n), keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n) };
  const fetch = async (r) => {
    if (W.down) throw new TypeError('no network'); const u = urlOf(r), [plain, query] = u.split('?'); W.asked.push(u.replace(HOME, ''));
    if (W.cdn[plain]) return new Response(W.cdn[plain], { headers: { 'Content-Type': 'text/javascript' } });
    const p = plain.replace(HOME, ''), text = !query && p in W.stale ? W.stale[p] : W.net[p]; return text === undefined ? new Response('', { status: 404 }) : new Response(text, { headers: { 'Content-Type': 'text/x' } });
  };
  // A worker of the version the server has now. -> { install, activate, get(url) -> text | null (not ours) , more(n) }
  W.worker = (version) => {
    const files = Object.fromEntries(Object.entries(W.net).map(([p, t]) => [p, hash(t)])), on = {}, self = { location: { href: HOME + 'sw.js' }, addEventListener: (k, f) => { on[k] = f; }, clients: { claim: async () => {} }, skipWaiting: () => { self.skipped = true; } };
    const ctx = vm.createContext({ self, caches, fetch, crypto: webcrypto, URL, Response, console, importScripts: () => { self.SITE = JSON.parse(JSON.stringify({ version, files, cdn: Object.keys(W.cdn) })); } });
    vm.runInContext(read('sw.js'), ctx);
    const run = async (k, e = {}) => { const waits = []; let answer; on[k]({ ...e, waitUntil: (p) => waits.push(p), respondWith: (p) => { answer = p; } }); const r = answer && await answer; await Promise.all(waits); return r; };
    return { self, install: () => run('install'), activate: () => run('activate'), get: async (p, method = 'GET') => { const r = await run('fetch', { request: { url: p.startsWith('https:') ? p : HOME + p, method } }); return r ? r.text() : null; },
      more: async (n) => { let left; await run('message', { data: { more: n }, ports: [{ postMessage: (m) => { left = m.left; } }] }); return left; } };
  };
  return W;
}
const LINE = (n) => `assets/commentary/line_${n}.ogg`;
const first = () => ({ 'index.html': 'page 1', 'src/main.js': 'main 1', 'src/a.js': 'a 1', 'assets/commentary/manifest.json': '{}', [LINE(1)]: 'one', [LINE(2)]: 'two', [LINE(3)]: 'three' });

test('everything the game needs is kept, and given from the device with the network gone; the lines only as they are heard', async () => {
  const W = browser(); W.net = first(); const w = W.worker('v1'); await w.install(); await w.activate();
  assert.deepEqual([...W.stores.get('crease-v1').keys()].map((u) => u.replace(HOME, '')).sort(), ['assets/commentary/manifest.json', 'files.json', 'https://cdn.x/three@1/three.js', 'index.html', 'src/a.js', 'src/main.js']);
  assert.equal(await w.get(LINE(1)), 'one'); W.down = true;
  for (const [p, text] of [['', 'page 1'], ['?from=home', 'page 1'], ['index.html', 'page 1'], ['src/a.js', 'a 1'], [LINE(1), 'one'], ['https://cdn.x/three@1/three.js', 'three']]) assert.equal(await w.get(p), text, p || 'the page');
  await assert.rejects(w.get(LINE(2)), /no network/); W.down = false;
  // (not ours, or not something to be kept: left to the browser)
  for (const [p, m] of [['https://elsewhere.x/a.js', 'GET'], ['src/not-there.js', 'GET'], ['src/a.js', 'POST'], ['files.js', 'GET']]) assert.equal(await w.get(p, m), null, p);
  assert.equal(await w.more(1), 1); assert.equal(await w.more(5), 0); W.down = true; assert.equal(await w.get(LINE(3)), 'three');
});

test('a newer version: fetched whole beside the old, only what has changed, and the old one gone once it takes over', async () => {
  const W = browser(); W.net = first(); const old = W.worker('v1'); await old.install(); await old.activate(); await old.get(LINE(1)); await old.get(LINE(2));
  W.net = { ...first(), 'src/a.js': 'a 2', 'src/b.js': 'b 2', [LINE(2)]: 'two, again' }; delete W.net['src/main.js']; W.asked = [];
  const now = W.worker('v2'); await now.install();
  assert.deepEqual(W.asked, ['src/a.js', 'src/b.js'], 'what it fetched'); assert.equal(await old.get('src/a.js'), 'a 1', 'the one in use goes on as it is');
  await now.activate(); W.down = true;
  assert.deepEqual([...W.stores.keys()].sort(), ['crease-lines', 'crease-v2']); assert.equal(await now.get('src/a.js'), 'a 2'); assert.equal(await now.get(LINE(1)), 'one');
  await assert.rejects(now.get(LINE(2)), /no network/, 'a line that has been recorded again is not the old one');
});

test('never a mixture: a stale copy on the way is fetched past, and with a file missing or wrong nothing is kept at all', async () => {
  const W = browser(); W.net = first(); W.stale = { 'src/a.js': 'a 0' }; const w = W.worker('v1'); await w.install(); W.stale = {};
  assert.equal(await w.get('src/a.js'), 'a 1');
  const list = W.net; W.net = { ...list, 'src/a.js': 'a 2' }; const next = W.worker('v2'); W.net = { ...list, 'src/a.js': 'a 3' };       // (published again as it was being fetched)
  await assert.rejects(next.install(), /src\/a\.js: not the file of version v2/); assert.equal(await w.get('src/a.js'), 'a 1');
  delete W.net['src/a.js']; await assert.rejects(next.install(), /not the file/);
  // (a line that is not what the list says is played, but not kept)
  const other = W.worker('v4'); W.net[LINE(1)] = 'something else'; assert.equal(await other.get(LINE(1)), 'something else'); W.down = true; await assert.rejects(other.get(LINE(1)), /no network/);
});

test('a new version waits until it is told to take over', async () => {
  const W = browser(); W.net = first(); const w = W.worker('v1'); await w.install(); assert.ok(!w.self.skipped, 'not of itself');
  assert.match(read('src/keep.js'), /postMessage\(\{ now: true \}\)/); assert.match(read('src/keep.js'), /hasBeenActive/);
});

test('the browser\'s own Enter VR button: goes in with the session it gives, is offered again after, and not in the middle of a switch', async () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator'), { XRSessionManager } = await import('../src/xr/session.js');
  const offers = [], asked = [], heard = {}, session = () => ({ addEventListener() {}, supportedFrameRates: [72, 90], updateTargetFrameRate: async () => {}, requestReferenceSpace: async () => { throw new Error('none'); }, end: async () => { heard.sessionend(); } });
  const xr = { offerSession: (mode, init) => new Promise((yes, no) => offers.push({ mode, init, yes, no })), requestSession: async (mode) => { asked.push(mode); return session(); } };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { xr } });
  try {
    const r = { xr: { addEventListener: (k, f) => { heard[k] = f; }, setReferenceSpaceType() {}, setFoveation() {}, setFramebufferScaleFactor() {}, setSession: async () => {}, getReferenceSpace: () => null, getBaseLayer: () => null, getBinding: () => null }, setClearAlpha() {} };
    let inside = 0; const m = new XRSessionManager(r, { onStart: () => { inside++; }, onEnd: () => { inside--; m.offer(); } }), beat = () => new Promise((f) => setTimeout(f, 5));
    m.offer((s) => m.start('vr', s)); assert.equal(offers.length, 1); assert.deepEqual([offers[0].mode, offers[0].init.requiredFeatures], ['immersive-vr', ['local-floor']]);
    const s = session(); offers[0].yes(s); await beat(); assert.ok(m.session === s && inside === 1 && !asked.length, 'in, with that session');
    await m.switchTo('ar'); assert.deepEqual([asked, m.mode, inside, offers.length], [['immersive-ar'], 'ar', 1, 1], 'over to the room: nothing offered in between');
    await m.session.end(); await beat(); assert.deepEqual([inside, offers.length], [0, 2], 'out again: offered again');
    xr.requestSession = async () => { throw new Error('not now'); }; const log = console.error; console.error = () => {};
    offers[1].yes(session()); await beat(); await m.switchTo('ar'); console.error = log; assert.deepEqual([m.session, inside, offers.length], [null, 0, 3], 'a switch that fails: out, and offered');
    offers[2].no(new Error('withdrawn')); await beat();
    delete xr.offerSession; m.offer(); assert.equal(offers.length, 3);
  } finally { if (had) Object.defineProperty(globalThis, 'navigator', had); else delete globalThis.navigator; }
});
