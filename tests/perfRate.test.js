// The headset's picture rate over an evening of play (src/render/perf.js): 72 Hz, and 90 Hz at the next pause
// between two games once 72 was held easily; back to 72 for good if 90 is not as clean; a quality you chose
// yourself is left alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PerfControl } from '../src/render/perf.js';

// A stand-in for the game and its headset: `play(s, { menu, session, late })` lets s seconds go by, `late` the share of
// frames that miss a refresh.
function evening(quality = 'auto') {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const rates = [];
  const xr = {
    session: { visibilityState: 'visible' }, frameRate: 72, nativeScale: 1, vpActive: true, holdRate: false, autoRate: false,
    setFoveation() {}, setViewportScale() {}, setFramebufferScale() {},
    setMaxRate(hz) { if (rates[rates.length - 1] !== hz) rates.push(hz); this.frameRate = Math.min(90, hz); },
  };
  const g = { settings: { quality, sharpness: 'standard' }, renderer: null, xrManager: null, input: { xr: true, right: {} }, eye: { p: { x: 0, y: 1.6, z: 0 } }, ready: true, ui: { menuOpen: false }, session: null, env: null };
  const P = new PerfControl(g);
  P.remembered = 1;                      // (not its first time in a headset: no benchmark)
  if (P.gov.fixed < 0) { P.gov.level = 1; P.cgov.level = 1; }
  g.xrManager = xr;
  P.onXRStart();
  let now = 1000, k = 0;
  const play = (s, { menu = false, session = null, late = 0 } = {}) => {
    g.ui.menuOpen = menu; g.session = session;
    for (const end = now + s * 1000; now < end;) {
      const T = 1000 / xr.frameRate;
      now += (k++ * 0.618034) % 1 < late ? 2 * T : T;
      P.sample(now, 2, 0.6);
    }
  };
  return { P, g, xr, rates, play };
}
const LIVE = { state: 'live', done: false }, OVER = { state: 'settle', done: true };

test('72 Hz held easily for two minutes: 90 at the next pause between two games, not before', () => {
  const E = evening();
  E.play(60, { session: { state: 'settle', done: false } });
  E.play(3, { menu: true });
  assert.equal(E.xr.frameRate, 72, 'after a minute: too early to tell');
  E.play(75, { session: { state: 'settle', done: false } });
  assert.equal(E.xr.frameRate, 72, 'never while a game is on');
  E.play(3, { menu: true, session: { state: 'settle', done: false } });
  assert.equal(E.xr.frameRate, 72, 'a pause in the middle of a game is not between two games');
  E.play(1, { menu: true, session: OVER });
  assert.equal(E.xr.frameRate, 90);
  assert.equal(E.P.gov.level, 0);
  E.play(300, { session: { state: 'settle', done: false } });
  assert.equal(E.xr.frameRate, 90, 'and it stays while it is clean');
  assert.deepEqual(E.rates, [72, 90]);
});

test('90 Hz that is not as clean goes back to 72 between two balls, and is not asked for again', () => {
  const E = evening();
  E.play(130, { session: { state: 'settle', done: false } });
  E.play(1, { menu: true });
  assert.equal(E.xr.frameRate, 90);
  E.play(40, { session: LIVE, late: 0.07 });
  assert.equal(E.xr.frameRate, 90, 'never while a ball is on');
  E.play(1, { session: { state: 'settle', done: false }, late: 0.07 });
  assert.equal(E.xr.frameRate, 72);
  E.play(300, { session: { state: 'settle', done: false } });
  E.play(5, { menu: true });
  assert.equal(E.xr.frameRate, 72, 'once is enough for one sitting');
  E.P.onXREnd();
  assert.equal(E.P.rec.hz90Fail, 1, 'and the next one knows');
});

test('frames late at 72 Hz: no 90', () => {
  const E = evening();
  E.play(130, { session: { state: 'settle', done: false }, late: 0.03 });
  E.play(5, { menu: true });
  assert.ok(E.xr.frameRate <= 72, `${E.xr.frameRate}`);
});

test('a quality you chose yourself is left alone', () => {
  const E = evening('high');
  E.play(200, { session: { state: 'settle', done: false } });
  E.play(5, { menu: true });
  assert.deepEqual(E.rates, [72], 'not even for a moment');
  assert.equal(E.P.gov.level, E.P.gov.fixed);
});
