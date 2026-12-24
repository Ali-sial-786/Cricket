// What a ground has after dark (render/nightShow.js) and what its boards say (stadium.js): nothing of it by day, what goes up for
// a big moment and where, that nothing in the stands ever flashes, that it all ends; and what the night does to the ball
// (game/timeOfDay.js airAt, pitches.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const px = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h) * 4) });
const ctx = () => new Proxy({}, {
  get: (o, k) => (k in o ? o[k] : k === 'getImageData' ? (x, y, w, h) => px(w, h) : k === 'createImageData' ? (w, h) => px(w, h) : () => ({ addColorStop() {}, width: 10 })),
  set: (o, k, v) => { o[k] = v; return true; },
});
globalThis.document ??= { createElement: () => { const c = ctx(); return { width: 0, height: 0, getContext: () => c, style: {} }; } };
const { buildEnvironment } = await import('../src/render/env.js');
const { MESSAGES } = await import('../src/render/stadium.js');
const { TEAMS } = await import('../src/game/teams.js');
const { airAt, airLine, batFirst } = await import('../src/game/timeOfDay.js');
const { layFor, layPitch, pitchNow, strip, swingOn } = await import('../src/game/pitches.js');
const { CONFIG } = await import('../src/config.js');
const { PITCH } = await import('../src/physics/pitch.js');
const L = await import('../src/render/lighting.js');

const DT = 1 / 72, HK = TEAMS.HK.fans, SS = TEAMS.SS.fans;
// Another light, all at once.
const turn = (env, key) => { env.prepare(key); while (env.work(5)); env.show(key); };
let t = 0; const run = (env, s, each = null) => { for (let i = 0; i < Math.round(s / DT); i++) { t += DT; env.update(DT, t); if (each) each(); } };
const env = buildEnvironment(new THREE.Scene()), N = env.night, house = () => env.crowd.userData.uniforms.uHouse.value;
const boards = () => { let m = null; env.root.traverse((o) => { if (o.name === 'led') m = o; }); return m.material.uniforms; };

test('by day and in the evening nothing of it is there, whatever happens; the boards say it at any time', () => {
  for (const key of ['day', 'evening']) {
    turn(env, key);
    for (const kind of ['six', 'four', 'wicket', 'win']) {
      env.moment(kind, HK, { x: 20, z: -80 }); run(env, 1);
      assert.ok(!N.lamps.visible && !N.beams.visible && !N.fireworks.visible, `${key} ${kind}`); assert.equal(house(), 1);
      const M = boards().uMsg.value; assert.equal(M.z, 1); assert.equal(MESSAGES[M.x], { six: 'SIX', four: 'FOUR', wicket: 'WICKET', win: 'WINNERS' }[kind]);
    }
  }
  run(env, 14); assert.equal(boards().uMsg.value.z, 0, 'the ads again');
});

test("the boards: rolled up over the ads and down again, in the side's own colours, which can be told apart", () => {
  env.moment('four', SS); const z = []; run(env, 8, () => z.push(boards().uMsg.value.z));
  for (let i = 1; i < z.length; i++) assert.ok(Math.abs(z[i] - z[i - 1]) < 0.05, 'never at once');
  assert.ok(z.includes(1) && z.at(-1) === 0);
  assert.equal(boards().uMsgA.value.getHex(), SS.a[0]); assert.equal(boards().uMsgB.value.getHex(), SS.b[0]);
  // (nobody's moment, or one the boards have no word for: they go on with the ads)
  env.moment('six', null); env.moment('milestone', HK); run(env, 1); assert.equal(boards().uMsg.value.z, 0);
  const lum = (h) => { const c = new THREE.Color(h); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };
  for (const [k, T] of Object.entries(TEAMS)) { const [a, b] = [lum(T.fans.a[0]), lum(T.fans.b[0])].sort((x, y) => y - x); assert.ok((a + 0.05) / (b + 0.05) > 2.9, `${k}: ${((a + 0.05) / (b + 0.05)).toFixed(1)}`); }
});

test('at night a six: fireworks over the stand it went toward, heard as they go up and as they burst, and then gone', () => {
  turn(env, 'night'); assert.ok(N.lamps.visible);
  const heard = []; N.sound = (p, kind, bursts) => heard.push({ ...p, bursts, t });
  const at = { x: 40, z: -70 }, dir = Math.atan2(at.x, at.z - PITCH.centerZ);
  env.moment('six', HK, at); const t0 = t; assert.ok(N.fireworks.visible); run(env, 1.5); assert.ok(N.beams.visible);
  run(env, 12); assert.ok(!N.fireworks.visible && !N.beams.visible, 'all over');
  const up = heard.filter((h) => !h.bursts), burst = heard.filter((h) => h.bursts); assert.equal(up.length, 4); assert.equal(burst.length, 4);
  for (const h of burst) {
    let d = Math.atan2(h.x, h.z - PITCH.centerZ) - dir; d = Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180 / Math.PI;
    assert.ok(d < 16 && Math.hypot(h.x, h.z - PITCH.centerZ) > 100 && h.y > 45, 'behind the roofs, over them');
    assert.ok(up.some((u) => u.x === h.x && h.t - u.t > 0.88 && h.t - u.t < 0.93), 'after it went up');
  }
  assert.ok(Math.min(...up.map((h) => h.t)) - t0 < 0.3 && Math.max(...burst.map((h) => h.t)) - t0 < 3, 'while it is still news');
  N.sound = null;
});

test('nothing flashes: phones, beams and the stands\' own light come and go slowly, and are back as they were', () => {
  run(env, 12); const calm = N.share; assert.ok(calm > 0.03 && calm < 0.06);
  let s = N.share, b = N.beams.material.uniforms.uOn.value, h = house(), low = 1, most = 0;
  const watch = () => {
    const now = [N.share, N.beams.material.uniforms.uOn.value, house()];
    assert.ok(Math.abs(now[0] - s) < 0.006 && Math.abs(now[1] - b) < 0.025 && Math.abs(now[2] - h) < 0.01); [s, b, h] = now; low = Math.min(low, h); most = Math.max(most, s);
  };
  env.moment('win', SS, { x: 0, z: -90 }); run(env, 20, watch); assert.ok(most > 0.9 && low >= 0.4 && low < 0.45);
  run(env, 20, watch); assert.ok(Math.abs(N.share - calm) < 0.01); assert.equal(house(), 1); assert.ok(!N.busy);
  // (the swings and twinkles go round together: the clock can start again)
  const src = N.lamps.material.vertexShader, turnOver = (2 * Math.PI / 0.15) * 20;
  for (const w of [1.35, 0.9, 2.1]) { assert.ok(src.includes(`uT * ${w}`)); const k = w * turnOver / (2 * Math.PI); assert.ok(Math.abs(k - Math.round(k)) < 1e-9); }
});

test('not on a training day; and nothing is left when a game is left', () => {
  N.on = false; env.moment('six', HK, { x: 0, z: -90 }); run(env, 3); assert.ok(!N.fireworks.visible && !N.beams.visible); assert.ok(N.share < 0.01);
  N.on = true; env.moment('win', HK, { x: 0, z: -90 }); run(env, 2.5); assert.ok(N.fireworks.visible && house() < 0.9);
  N.clear(); assert.ok(!N.fireworks.visible && !N.beams.visible); assert.equal(house(), 1); run(env, 0.1); assert.ok(!N.busy);
  env.moment('break', HK); run(env, 2); turn(env, 'day'); assert.ok(!N.lamps.visible && !N.busy); assert.equal(house(), 1); L.setLight('day');
});

test('a lower quality draws fewer sparks, never none; the lamps are in the stands, not over the field', () => {
  const g = N.fireworks.geometry, all = g.index.count;
  N.setQuality(1); assert.ok(g.drawRange.count >= all); N.setQuality(0.5); const half = g.drawRange.count; N.setQuality(0); assert.ok(g.drawRange.count < half && half < all && g.drawRange.count > all * 0.2); N.setQuality(1);
  const p = N.lamps.geometry.attributes.position, n = N.lamps.userData.phones; assert.ok(n > 700 && n < 2000, `${n} phones`);
  for (let i = 0; i < n; i++) assert.ok(Math.hypot(p.getX(i), p.getZ(i)) > 70 && p.getY(i) > 1);
});

test('the night air: early swing for whoever bowls first under the lights, dew for the side that chases, and by day nothing', () => {
  for (const time of ['day', 'evening', undefined]) for (const late of [false, true]) for (const k of [0, 0.5, 1]) { const a = airAt(time, late, k); assert.ok(a.swing === 1 && a.grip === 1 && a.turn === 1 && a.spin === 1 && a.dew === 0); }
  assert.equal(airAt('daynight', false, 0).swing, 1, 'its first innings is in the evening');
  for (const time of ['night', 'daynight']) {
    assert.ok(airAt(time, true, 0).swing > 1.2 && airAt(time, true, 0).dew === 0); assert.equal(airAt(time, true, 0.5).swing, 1);
    const wet = airAt(time, true, 1); assert.ok(wet.dew === 1 && wet.turn < 0.8 && wet.grip < 0.9 && wet.spin < 0.8);
    assert.ok(airLine(time)); assert.ok(batFirst(time) < 1);
  }
  assert.equal(airAt('night', false, 1).dew, 0); assert.equal(airLine('evening'), ''); assert.equal(batFirst('day'), 1);
  // As it is bowled, and as it was after it.
  const own = JSON.stringify(CONFIG.surfaces), s = (legal, late, time = 'night', balls = 30) => ({ time, late, pitch: strip('balanced', 0, 0.5), innings: { ballsLimit: balls, legal } });
  layFor(s(0, false)); assert.ok(swingOn(0.8) > 1); assert.equal(JSON.stringify(CONFIG.surfaces), own);
  layFor(s(28, true)); assert.equal(swingOn(0.8), 0.8); assert.ok(CONFIG.surfaces.spinTurnScale < 0.8 * JSON.parse(own).spinTurnScale); assert.ok(pitchNow().dew > 0.9 && pitchNow().spin < 0.75);
  layFor(s(0, true, 'night', 6)); assert.ok(swingOn(1) === 1 && pitchNow().dew === 1, 'a super over is at the end of the night');
  layFor(s(28, true, 'day')); assert.equal(JSON.stringify(CONFIG.surfaces), own); assert.equal(swingOn(0.8), 0.8);
  layFor({ time: 'night', late: true }); assert.equal(JSON.stringify(CONFIG.surfaces), own, 'the nets'); layPitch('balanced');
});
