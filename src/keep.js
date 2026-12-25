// The game kept on your device (sw.js, at the site's root, does the keeping): this page's side of it. Runs before main.js and does not
// need it, so that a copy that cannot start is thrown away and fetched anew.
//   - the first visit: once the page has what it needs itself, the worker keeps a copy: from then on the game starts from the
//     device, without the internet too
//   - a newer version: fetched whole beside the old one as you open the page; if you have touched nothing yet it starts with it
//     there and then, else the next time (or when you say so): never in the middle of a game
//   - an Install button, where the browser offers it. Installed, every line of the commentary is kept as well (a few at a time)
// Only on the published site (https); on localhost with ?keep in the address.
const sw = navigator.serviceWorker, body = document.body, $ = (id) => document.getElementById(id);
const on = !!sw && (location.protocol === 'https:' || (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /[?&]keep\b/.test(location.search)));
const TRIED = 'creasevr.fresh', FIRST = 2500, LINES = { at: 24, inVR: 2, every: 1000 };       // (ms after the page's start that the first copy is made; the commentary: lines at a time, in the headset, ms between)
let wanted = false, reg = null;

const say = (text, button = false) => { const k = $('kept'); if (!k) return; k.hidden = !text; k.firstElementChild.textContent = text; $('renew').hidden = !button; };
// (nobody has done anything with this page yet: it may load again without anyone losing anything)
const untouched = () => !body.classList.contains('in-xr') && !(window.__game && window.__game.session) && (navigator.userActivation ? !navigator.userActivation.hasBeenActive : body.classList.contains('loading'));
const takeIt = (w) => { wanted = true; w.postMessage({ now: true }); };

function waiting(w) { if (untouched()) takeIt(w); else say('A newer version is here. It starts the next time you open the game.', true); }
function watch(w) {
  if (!w) return;
  const see = () => {
    if (w.state === 'installed' && sw.controller) waiting(w);
    else if (w.state === 'activated' && !wanted) say('Kept on this device: it plays without the internet too.');
  };
  w.addEventListener('statechange', see); see();
}

// A kept copy that cannot start the game: away with it, and the page once more from the network.
async function fresh() {
  try { sessionStorage.setItem(TRIED, '1'); } catch { return; }
  try { const r = await sw.getRegistration('./'); if (r) await r.unregister(); for (const k of await caches.keys()) if (k.startsWith('crease-')) await caches.delete(k); } catch { /* the reload may do */ }
  location.reload();
}
const failed = () => { let tried = true; try { tried = !!sessionStorage.getItem(TRIED); } catch { /* no storage: once is enough */ } if (sw.controller && !window.__game && !tried) fresh(); };

// All of the commentary, once the game is installed.
function lines() {
  const w = reg && reg.active; if (!w) return;
  const c = new MessageChannel();
  c.port1.onmessage = (e) => { c.port1.close(); if (e.data.left > 0) setTimeout(lines, LINES.every); };
  w.postMessage({ more: body.classList.contains('in-xr') ? LINES.inVR : LINES.at }, [c.port2]);
}
const installed = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)').matches;
function stay() { try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch { /* old browser */ } sw.ready.then(() => setTimeout(lines, 4 * LINES.every)); }

async function keep() {
  try { reg = await sw.register('./sw.js', { updateViaCache: 'none' }); } catch { return; }        // (no list of the site's files here: not the published site)
  reg.addEventListener('updatefound', () => watch(reg.installing));
  if (reg.waiting && sw.controller) { waiting(reg.waiting); return; }
  watch(reg.installing || reg.active);
  if (sw.controller) reg.update().catch(() => {});                    // (is there a newer one? The browser asks of itself, but in its own time)
  if (installed()) stay();
}

if (on) {
  addEventListener('error', failed, true); addEventListener('unhandledrejection', failed);
  sw.addEventListener('controllerchange', () => { if (wanted) { wanted = false; location.reload(); } });
  // (there is a newer one, fetched on your last visit: with that one, from the start)
  if (sw.controller) keep(); else setTimeout(keep, FIRST);
  $('renew')?.addEventListener('click', () => { if (reg && reg.waiting) takeIt(reg.waiting); });
  let ask = null; const b = $('install');
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ask = e; if (b) b.hidden = false; });
  b?.addEventListener('click', () => { if (ask) { ask.prompt(); ask = null; b.hidden = true; } });
  addEventListener('appinstalled', () => { if (b) b.hidden = true; stay(); });
}
