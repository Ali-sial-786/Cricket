// The time of day: which game is played when (timeOfDay.js, cup.js), the light of each (render/lighting.js: where it comes
// from, where shadows fall, how bright the turf is), the ground worked out again for another light (env.js: the same as built in
// it), and when it changes: only while the view is black, never while a ball is on its way (daylight.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
const px = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h) * 4) });
const ctx = () => new Proxy({}, {
  get: (o, k) => (k in o ? o[k] : k === 'getImageData' ? (x, y, w, h) => px(w, h) : k === 'createImageData' ? (w, h) => px(w, h) : () => ({ addColorStop() {}, width: 10 })),
  set: (o, k, v) => { o[k] = v; return true; },
});
globalThis.document ??= { createElement: () => { const c = ctx(); return { width: 0, height: 0, getContext: () => c, style: {} }; } };
const { GAME_TIMES, TIME_PICKS, timeFor, lightAt, timeLine } = await import('../src/game/timeOfDay.js');
const { pitchFor } = await import('../src/game/pitches.js');
const { newCup, timeOf } = await import('../src/game/cup.js');
const { Daylight } = await import('../src/game/daylight.js');
const L = await import('../src/render/lighting.js');
const { PITCH } = await import('../src/physics/pitch.js');

test('each game in turn: by day first, and every time of day comes round with every pitch; a pick is a pick', () => {
  assert.equal(timeFor('surprise', 0), 'day'); assert.equal(timeFor(undefined, 0), 'day');
  const seen = new Set(); for (let n = 0; n < 20; n++) seen.add(timeFor('surprise', n) + pitchFor('surprise', n));
  assert.equal(seen.size, 20);
  for (const t of Object.keys(GAME_TIMES)) { assert.equal(timeFor(t, 7), t); assert.ok(TIME_PICKS.includes(t)); }
  assert.equal(lightAt('daynight'), 'evening'); assert.equal(lightAt('daynight', true), 'night');
  for (const t of ['day', 'evening', 'night']) for (const late of [false, true]) assert.equal(lightAt(t, late), t);
  for (const t of Object.keys(GAME_TIMES)) for (const late of [false, true]) assert.ok(L.TIME_KEYS.includes(lightAt(t, late)));
  assert.equal(timeLine('day', ' · '), ''); assert.equal(timeLine('daynight', ' · '), ' · day-night'); assert.equal(timeLine('daynight', '', true), 'under the lights');
});

test('the cup: three different times in the group, a day-night semi-final, the final under the lights; or as picked', () => {
  for (let seed = 0; seed < 200; seed += 7) {
    const c = newCup({ seed }), T = [0, 1, 2, 3, 4].map((r) => timeOf(c, 'surprise', r));
    assert.deepEqual(new Set(T.slice(0, 3)), new Set(['day', 'evening', 'daynight'])); assert.equal(T[3], 'daynight'); assert.equal(T[4], 'night');
    assert.equal(timeOf(c, 'day', 4), 'day');
  }
});

const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
test('the light of each time: above the ground, never down the pitch, shadows the other way, the turf bright enough', () => {
  const day = lum(L.flatIrradiance(false, undefined, L.lightOf('day')));
  for (const key of L.TIME_KEYS) {
    const l = L.lightOf(key), d = l.sunDir;
    assert.ok(Math.abs(d.length() - 1) < 1e-9 && d.y > 0.3, key);
    // (from either end the light is at least 40 degrees to the side of the line down the pitch)
    assert.ok(Math.abs(Math.atan2(d.x, d.z)) * 180 / Math.PI > 40 && Math.abs(Math.atan2(d.x, -d.z)) * 180 / Math.PI > 40, key);
    assert.ok((l.shadowX * d.x + l.shadowZ * d.z) / Math.hypot(l.shadowX, l.shadowZ) / Math.hypot(d.x, d.z) < -0.9999, key);
    // the pitch and where the batter's feet are: never in the stands' shade
    for (let z = PITCH.stripMinZ; z <= PITCH.stripMaxZ; z += 1) for (const x of [-3, 0, 3]) assert.equal(L.standShade(x, z, PITCH.centerZ, l), 0, `${key} ${x} ${z}`);
    const lit = lum(L.flatIrradiance(false, undefined, l)), sh = lum(L.flatIrradiance(true, undefined, l));
    assert.ok(lit > 0.62 * day && lit < 1.05 * day, `${key}: ${(lit / day).toFixed(2)} of the day's light`);
    assert.ok(sh < 0.85 * lit, `${key}: a shadow can be seen`);
  }
  // the evening's shadows are long; at night each of the four towers gives one, evenly round, and nothing is in the stands' shade
  const e = L.lightOf('evening'), n = L.lightOf('night');
  assert.ok(Math.hypot(e.shadowX, e.shadowZ) > 2.4 && Math.hypot(e.shadowX, e.shadowZ) < 3);
  assert.equal(n.towers.length, 4);
  const at = n.towers.map((t) => Math.round(Math.atan2(t.x, t.z - PITCH.centerZ) * 180 / Math.PI)).sort((a, b) => a - b);
  assert.deepEqual(at, [-135, -45, 45, 135]);
  for (let a = 0; a < 6.28; a += 0.1) assert.equal(L.standShade(Math.sin(a) * 62, PITCH.centerZ + Math.cos(a) * 62, PITCH.centerZ, n), 0);
  // the lit side of a figure is lit from a tower, the other side from the one across the ground
  assert.ok(n.sunDir.x * n.fillDir.x + n.sunDir.z * n.fillDir.z < -0.7);
});

test('the scene has the same three lights at every time of day, from where that light comes, and its haze', () => {
  const scene = new THREE.Scene(), root = new THREE.Group(), lights = L.buildLights(root, scene);
  for (const key of ['night', 'evening', 'day']) {
    L.setLight(key); L.aimLights(lights, scene);
    assert.equal(root.children.filter((o) => o.isLight).length, 3);
    assert.ok(lights.sun.position.clone().normalize().distanceTo(L.lightOf(key).sunDir) < 1e-9);
    assert.ok(L.SUN_DIR.distanceTo(L.lightOf(key).sunDir) < 1e-9);
    assert.ok(scene.fog.color.equals(L.lightOf(key).haze));
  }
});

test('the ground changed to another light is the one built in it, to the byte, and by day again it is as it was', async () => {
  const { buildEnvironment } = await import('../src/render/env.js');
  const baked = (env) => {
    const out = {};
    env.root.traverse((o) => { if (o.geometry) for (const [k, a] of Object.entries(o.geometry.attributes)) if (a.array && /color|aFar|aC|aSky|sun/i.test(k)) out[`${o.parent.name}/${o.name}/${o.parent.children.indexOf(o)}/${k}`] = createHash('md5').update(Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength)).digest('hex'); });
    return out;
  };
  const env = buildEnvironment(new THREE.Scene()), day = baked(env); assert.ok(Object.keys(day).length > 12);
  const at = { day };
  for (const key of ['night', 'evening', 'day']) {
    // (a step at a time, the painting only when it may)
    env.prepare(key); assert.equal(env.ready(key), false);
    let n = 0; while (env.work(0, false)) n++;
    assert.ok(n > 100, 'in small steps'); assert.equal(env.ready(key), false); assert.equal(env.nearly(key), true); assert.notEqual(env.time, key);
    while (env.work(0)); assert.equal(env.ready(key), true);
    assert.equal(env.show(key), true); assert.equal(env.time, key); assert.equal(env.show(key), false, 'nothing to do twice');
    at[key] = key === 'day' ? at.day : baked(env);
    if (key === 'day') assert.deepEqual(baked(env), day, 'as it was');
  }
  assert.notDeepEqual(at.night, day); assert.notDeepEqual(at.evening, at.night);
  assert.deepEqual(baked(buildEnvironment(new THREE.Scene(), { time: 'night' })), at.night, 'built at night');
  // (left half-way for another one: that one is made from the start)
  env.prepare('night'); for (let i = 0; i < 300; i++) env.work(0); env.prepare('evening'); env.show('evening');
  assert.deepEqual(baked(env), at.evening);
  L.setLight('day');
});

// ---- when it changes
class Fade {
  constructor() { this.v = 0; this.outSec = 0; this.held = 0; this.inn = 0; this.log = []; }
  fadeOut(s) { this.outSec = s; } cut(s) { this.outSec = 0; this.inn = s; }
  get fadingOut() { return this.outSec > 0; } get level() { return this.held > 0 ? 1 : this.v; } get dark() { return this.held > 0 || (this.outSec > 0 && this.v >= 1); }
  step(dt) { if (this.held > 0) { this.held--; return; } if (this.outSec > 0) this.v = Math.min(1, this.v + dt / this.outSec); else this.v = Math.max(0, this.v - dt / (this.inn || 0.3)); }
}
// (work: how many units a light takes: `slow` of them small ones, then 20 of painting)
function ground({ slow = 60 } = {}) {
  const env = { time: 'day', haze: 0, log: [], all: 0, made: 'day', job: null, painted: [], showed: [],
    prepare(k) { if (this.job ? this.job.k === k : this.made === k) return; this.made = null; this.job = { k, n: 0 }; },
    work(ms, painting = true) { if (!this.job) return false; for (let i = 0; i < Math.ceil(ms); i++) { if (this.job.n >= slow && !painting) return false; if (this.job.n >= slow) this.painted.push(g.session ? g.session.state : 'menu'); if (++this.job.n >= slow + 20) { this.made = this.job.k; this.job = null; return false; } } return true; },
    ready(k) { return this.made === k; }, nearly(k) { return this.ready(k) || (!!this.job && this.job.k === k && this.job.n >= slow); },
    show(k) { assert.ok(this.ready(k)); this.time = k; this.showed.push({ k, level: g.replay.fade.level, state: g.session ? g.session.state : 'menu', t: g.t }); }, drawAll(on) { this.all = on; } };
  const g = { env, t: 0, session: null, ui: { menuOpen: false }, ceremony: { cur: null }, replay: { active: false, fade: new Fade() }, renderer: { setClearColor() { g.cleared = (g.cleared || 0) + 1; } } };
  g.day = new Daylight(g);
  g.run = (s, every = null) => { const dt = 1 / 72; for (let i = 0; i < Math.round(s * 72); i++) { g.t += dt; g.replay.fade.step(dt); if (every) every(g); g.day.update(dt); } };
  return g;
}

test('a change nobody makes dark for: worked out first, then a short dip of its own, black when it happens, and back', () => {
  const g = ground(); g.session = { state: 'idle' };
  g.day.set('night'); g.run(4);
  assert.equal(g.env.showed.length, 1); assert.equal(g.env.showed[0].level, 1); assert.equal(g.env.time, 'night'); assert.equal(g.replay.fade.level, 0, 'back in'); assert.equal(g.env.all, false); assert.equal(g.cleared, 1);
  // (in a menu too; asked for again, or for what it is: nothing)
  g.day.set('night'); g.run(2); assert.equal(g.env.showed.length, 1); assert.equal(g.replay.fade.level, 0);
  g.ui.menuOpen = true; g.day.set('day', 0.5); g.run(0.4); assert.equal(g.replay.fade.level, 0, 'not at once: another press may follow'); g.run(3); assert.equal(g.env.time, 'day'); assert.equal(g.env.showed[1].level, 1);
  // (changed your mind before it got dark: nothing happens)
  g.day.set('night', 0.5); g.run(0.2); g.day.set('day', 0.5); g.run(3); assert.equal(g.env.showed.length, 2); assert.equal(g.replay.fade.level, 0);
});

test('a scene that goes dark by itself: the light changes in it, with no dip of its own, and the black waits until it is done', () => {
  const g = ground({ slow: 400 }); g.session = { state: 'idle' }; g.ceremony.cur = { hold: true };
  g.day.set('evening', 3); g.run(1); assert.equal(g.replay.fade.level, 0, 'waited for');
  g.replay.fade.fadeOut(0.3); let black = 0, cut = false;
  g.run(1.5, () => { if (g.replay.fade.level >= 1) { black++; if (!cut && black > 3) { cut = true; g.replay.fade.cut(0.3); } } });
  assert.equal(g.env.showed.length, 1); assert.equal(g.env.showed[0].level, 1); assert.ok(black >= 5 && black < 40, `${black} black frames`); assert.equal(g.replay.fade.level, 0);
});

test('while a ball is on its way nothing is worked out and nothing changes; between balls only the small steps', () => {
  const g = ground(); g.session = { state: 'live' };
  g.day.set('night'); g.day.ahead('evening'); g.run(3); assert.equal(g.env.showed.length, 0); assert.equal(g.env.job ? g.env.job.n : 0, 0);
  g.session.state = 'idle'; g.run(3); assert.equal(g.env.time, 'night');
  // what comes later is made ready between balls, but for the painting
  g.run(3); assert.equal(g.env.nearly('evening'), true); assert.equal(g.env.ready('evening'), false); assert.equal(g.env.time, 'night');
  g.replay.active = true; const n = g.env.job.n; g.run(1); assert.equal(g.env.job.n, n); g.replay.active = false;
  assert.ok(g.env.painted.every((s) => s === 'idle'));
  // the innings over, its scene dark: at once
  g.day.set('evening', 3); g.replay.fade.fadeOut(0.3); g.run(0.36); assert.equal(g.env.time, 'evening'); assert.equal(g.env.showed.at(-1).level, 1);
});

test('mixed reality is always lit by day, at once; back out of it as it was wanted', () => {
  const g = ground(); g.env.show = function (k) { this.time = k; this.showed.push({ k }); };
  g.day.force('day'); assert.equal(g.env.showed.length, 0); g.day.set('night'); g.run(3); assert.equal(g.env.time, 'day');
  g.day.force(null); assert.equal(g.env.time, 'night');
});
