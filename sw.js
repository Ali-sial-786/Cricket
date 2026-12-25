// The game kept on your device: it starts at once, plays without the internet, and is always one whole version, never half of an
// old one and half of a new. (Registered by src/keep.js; only on the published site, which has files.js, the list of what is in it,
// made as it is published: tools/site/files.mjs. Without that list this never installs, and the page is an ordinary page.)
//
//   crease-<version>   everything the game needs to start and be played: the page, its scripts (three.js too), models, sounds
//   crease-lines       the commentator's lines (1400 files, 20 MB): each one kept as it is heard; all of them once the game is installed
//
// A new version is fetched whole beside the one in use (what has not changed is copied from it), each file checked against its hash,
// and only then waits for its turn: src/keep.js lets it take over as you open the page, never in the middle of a game.
importScripts('files.js');
const { version, files, cdn } = self.SITE, CORE = `crease-${version}`, LINES = 'crease-lines', LIST = 'files.json', AT_ONCE = 6;
const root = new URL('./', self.location.href).href;
const isLine = (p) => p.startsWith('assets/commentary/') && p.endsWith('.ogg');
const core = Object.keys(files).filter((p) => !isLine(p)), lines = Object.keys(files).filter(isLine);
// (what a line is kept as: a new recording under the old name is another one)
const lineKey = (p) => `${root}${p}?h=${files[p]}`;

const hashOf = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');
// f over a list, a few at a time; the first that fails fails it.
async function each(list, f) {
  let i = 0; const lane = async () => { while (i < list.length) await f(list[i++]); };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, list.length) }, lane));
}
// File p as it is in this version: a copy the browser or the network still has of an older one does not pass.
async function right(p) {
  for (const [url, cache] of [[root + p, 'no-cache'], [`${root}${p}?h=${files[p]}`, 'reload']]) {
    const r = await fetch(url, { cache }); if (r.status !== 200) continue;
    const bytes = await r.arrayBuffer(); if (await hashOf(bytes) === files[p]) return new Response(bytes, { headers: { 'Content-Type': r.headers.get('Content-Type') || 'application/octet-stream' } });
  }
  throw new Error(`${p}: not the file of version ${version}`);
}

async function install() {
  const to = await caches.open(CORE), olds = [];
  for (const k of await caches.keys()) if (k !== CORE && k !== LINES && k.startsWith('crease-')) { const c = await caches.open(k), l = await c.match(root + LIST); if (l) olds.push([c, await l.json()]); }
  await each(core, async (p) => {
    let r = null; for (const [c, had] of olds) if (!r && had[p] === files[p]) r = await c.match(root + p);
    await to.put(root + p, r || await right(p));
  });
  // (three.js: its address has its version in it, so it never changes)
  await each(cdn, async (url) => {
    let r = null; for (const [c] of olds) r = r || await c.match(url);
    if (!r) { r = await fetch(url, { mode: 'cors', credentials: 'omit' }); if (r.status !== 200) throw new Error(`${url} ${r.status}`); }
    await to.put(url, r);
  });
  await to.put(root + LIST, new Response(JSON.stringify(files), { headers: { 'Content-Type': 'application/json' } }));
}

async function takeOver() {
  for (const k of await caches.keys()) if (k !== CORE && k !== LINES && k.startsWith('crease-')) await caches.delete(k);
  const c = await caches.open(LINES), now = new Set(lines.map(lineKey));
  for (const r of await c.keys()) if (!now.has(r.url)) await c.delete(r);
  await self.clients.claim();
}

// What the page asks for: ours from the device; anything else, or something of ours that is not there, from the network as ever.
async function serve(e, p) {
  const line = p in files && isLine(p), c = await caches.open(line ? LINES : CORE), hit = await c.match(line ? lineKey(p) : p.startsWith('https:') ? p : root + p);
  if (hit) return hit;
  const r = await fetch(e.request);
  if (line && r.status === 200) { const copy = r.clone(); e.waitUntil(copy.arrayBuffer().then(async (b) => { if (await hashOf(b) === files[p]) await c.put(lineKey(p), new Response(b, { headers: { 'Content-Type': 'audio/ogg' } })); }).catch(() => {})); }
  return r;
}

// Up to n more of the commentator's lines. -> how many are still to come
async function more(n) {
  const c = await caches.open(LINES), have = new Set((await c.keys()).map((r) => r.url)), want = lines.filter((p) => !have.has(lineKey(p)));
  await each(want.slice(0, n), async (p) => c.put(lineKey(p), await right(p)));
  return Math.max(0, want.length - n);
}

self.addEventListener('install', (e) => e.waitUntil(install()));
self.addEventListener('activate', (e) => e.waitUntil(takeOver()));
self.addEventListener('fetch', (e) => {
  const r = e.request, url = r.url.split(/[?#]/)[0]; if (r.method !== 'GET') return;
  if (cdn.includes(url)) return e.respondWith(serve(e, url));
  if (!url.startsWith(root)) return;
  const p = decodeURI(url.slice(root.length)) || 'index.html'; if (p in files) e.respondWith(serve(e, p));
});
self.addEventListener('message', (e) => {
  const m = e.data || {};
  if (m.now) self.skipWaiting();
  if (m.more && e.ports[0]) e.waitUntil(more(m.more).then((left) => e.ports[0].postMessage({ left }), () => e.ports[0].postMessage({ left: -1 })));
});
