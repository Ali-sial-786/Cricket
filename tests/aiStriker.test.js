// The AI striker's body through real deliveries (as the game drives it:
// PhysicsWorld + AIBatter + BatterView): from the stance into the
// stroke and back, no joint turns over in a frame, nothing sinks, the feet do
// not skate. Needs three.js (npm install); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';

async function load() {
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  globalThis.fetch = async (url) => {
    const buf = fs.readFileSync(new URL(url));
    return { ok: true, status: 200, json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  };
  const root = new URL('../', import.meta.url).href;
  const humanoid = await import('../src/render/humanoid.js'), clips = await import('../src/render/clips.js'), shots = await import('../src/render/shots.js');
  await humanoid.loadAthlete(root + 'assets/models/'); await clips.loadClips(root + 'assets/anim/'); await shots.loadShots(root + 'assets/anim/');
  return {
    makeRng: (await import('../src/physics/math.js')).makeRng, PhysicsWorld: (await import('../src/physics/world.js')).PhysicsWorld,
    machineDelivery: (await import('../src/physics/bowlingMachine.js')).machineDelivery, AIBatter: (await import('../src/game/aiBatter.js')).AIBatter,
    CONFIG: (await import('../src/config.js')).CONFIG, BatterView: (await import('../src/render/people.js')).BatterView,
  };
}

const BODY = ['hips', 'spine', 'chest', 'neck', 'head', 'hipL', 'kneeL', 'ankleL', 'hipR', 'kneeR', 'ankleR'];

test('AI striker: drives, pulls, flicks and blocks without a joint flipping, sinking or skating', { skip }, async () => {
  const M = await load(), scene = new THREE.Scene();
  const seen = new Set();
  // [pace km/h, length m, line m, aggression, seed]
  for (const [pace, len, line, aggr, seed] of [[135, 6.5, 0, 0.4, 2], [128, 6, -0.2, 0.6, 1], [140, 9.5, 0, 0.7, 4], [140, 11, -0.1, 0.8, 1], [125, 4.5, -0.25, 0.7, 2], [135, 6.5, 0, 0.4, 3], [110, 3, 0, 0.8, 3]]) {
    const rng = M.makeRng(seed * 7919 + 13), world = new M.PhysicsWorld(M.CONFIG, seed), ai = new M.AIBatter();
    ai.setDifficulty('hard'); ai.aggression = aggr;
    world.addBat('ai', ai, undefined, 1);
    const d = M.machineDelivery({ paceKmh: pace, length: len, line }, null);
    world.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: d.seamDeg, seamRandomScale: 0 });
    ai.planDelivery(world.ball.clone(), world.time, rng);
    const view = new M.BatterView(scene, ai); view.show(true);
    const h = view.actor.h, ix = BODY.map((n) => h.boneList.indexOf(h.bones[n])), ankleY = h.ankleHeight * h.root.scale.x;
    for (let t = -1; t < 0; t += 1 / 72) view.update(t, 1 / 72, null);
    const type = ai.plan.shot.type, key = `${type} ${pace}/${len}/${line}/${seed}`;
    seen.add(type);
    let prev = null, bounced = false;
    for (let t = 1 / 72; t < 2.6; t += 1 / 72) {
      world.advanceTo(t);
      for (const e of world.drainEvents()) if (e.type === 'bounce' && !bounced) { bounced = true; ai.adjust(world.ball.clone(), world.time); }
      view.update(t, 1 / 72, null);
      h.update();
      const f = { q: h.boneList.map((b) => b.quaternion.clone()), aL: h.worldPos('ankleL', new THREE.Vector3()), aR: h.worldPos('ankleR', new THREE.Vector3()) };
      if (prev) {
        for (const k of ix) { const a = f.q[k].angleTo(prev.q[k]) * 180 / Math.PI; assert.ok(a < 50, `${key}: ${h.boneList[k].name} turns ${a.toFixed(0)} deg in a frame at ${t.toFixed(2)}`); }
        for (const sd of ['L', 'R']) {
          const a = f['a' + sd], b = prev['a' + sd];
          if (a.y < ankleY + 0.012 && b.y < ankleY + 0.012) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.045, `${key}: ${sd} foot skates at ${t.toFixed(2)}`);
        }
      }
      assert.ok((h.guardLift || 0) < 0.03, `${key}: the ground guard lifts him ${((h.guardLift || 0) * 100).toFixed(1)} cm`);
      prev = f;
    }
    scene.remove(h.root);
  }
  assert.ok(seen.size >= 4, 'several kinds of stroke: ' + [...seen].join(', '));
});

test('cover drive: stride, contact, two-handed finish and recovery at headset rates', { skip }, async () => {
  const M = await load();
  // Repeat the comparison ball at three rates, then vary the time to take
  // the stride and the distance the batter has to reach across the crease.
  const cases = [[72, 125, 0.25], [90, 125, 0.25], [120, 125, 0.25],
    [72, 150, 0.42], [90, 95, 0.57], [120, 150, 0.25, 2.5]];
  for (const [hz, pace, line, length = 3.55] of cases) {
    const seed = 11, dt = 1 / hz, ai = new M.AIBatter(), world = new M.PhysicsWorld(M.CONFIG, seed);
    ai.setDifficulty('hard'); ai.aggression = 0.65;
    world.addBat('ai', ai, undefined, 1);
    const delivery = M.machineDelivery({ paceKmh: pace, length, line }, null);
    world.launch({ pos: delivery.releasePos, vel: delivery.vel, spin: delivery.spin, swing: delivery.swing, seamDeg: delivery.seamDeg, seamRandomScale: 0 });
    const view = new M.BatterView(new THREE.Scene(), ai);
    view.show(true);
    const a = view.actor, h = a.h, pos = (name) => h.worldPos(name, new THREE.Vector3());
    const label = `${pace} km/h at ${hz} Hz, line ${line} m, length ${length} m`;
    const { toeY, bladeHalf, sweetY } = ai.geom;
    let prev = null, bounce = false, hit = false, strike = false, extension = false, finish = false;
    for (let i = -hz; i <= Math.ceil(2.5 * hz); i++) {
      const t = i * dt, key = label + ', frame ' + i;
      if (t >= -0.38) ai.setReady(-0.38);
      if (i === 0) ai.planDelivery(world.ball.clone(), 0, M.makeRng(seed * 7919 + 13));
      if (i >= 0) {
        world.advanceTo(t);
        for (const e of world.drainEvents()) {
          if (e.type === 'bounce' && !bounce) { bounce = true; ai.adjust(world.ball.clone(), world.time); }
          if (e.type === 'bat') hit = true;
        }
      }
      view.update(t, dt, i >= 0 ? world.ball.pos : null);
      h.update();
      const head = pos('head'), foot = pos('ankleL'), bat = a.bat.quaternion.clone();
      if (i >= 0) {
        const p = ai.plan, so = a._so, d = t - so.Tc;           // (drawn from when bat and ball will meet, strokes.js)
        if (d < 1.9) assert.equal(so.name, 'cover_drive', key);
        assert.ok(foot.distanceTo(prev.foot) < 5 * dt, key + ' ankle jumps');
        assert.ok(head.distanceTo(prev.head) < 4.5 * dt, key + ' head jumps');
        assert.ok(bat.angleTo(prev.bat) < 31 * dt, key + ' bat flips');
        assert.ok(a.gripErr < 0.006, key + ' glove leaves handle');
        assert.ok(h.guardLift < 0.015, key + ' sinks into turf');
        if (d > -0.04 && d < 0.65) {
          assert.ok(Math.hypot(foot.x - so.fF.L[0], foot.z - so.fF.L[1]) < 0.002, key + ' planted front foot slides');
          assert.ok(foot.y < h.ankleHeight + 0.015, key + ' front foot lifts');
        }
        if (Math.abs(d) < 0.08) {
          // Check all four corners, including the lower edge of a tilted blade.
          for (const x of [-bladeHalf.x, bladeHalf.x]) for (const z of [-bladeHalf.z, bladeHalf.z]) {
            const toe = new THREE.Vector3(x, toeY, z).applyQuaternion(bat).add(a.bat.position);
            assert.ok(toe.y >= 0, key + ' toe buried in pitch');
          }
        }
        if (Math.abs(d) <= dt / 2) {
          strike = true;
          // On low balls the grip can rise along the blade. The contact plane,
          // edge lines and the ball's contact point must still match physics.
          // (at contact itself; the frame drawn is up to half a frame off it)
          const drawn = so.batAt(0), phys = ai.poseAt(so.Tp, view.pose);
          assert.ok(drawn.q.angleTo(new THREE.Quaternion().copy(phys.q)) < 1e-6, key + ' face changes at contact');
          const shift = drawn.p.clone().sub(phys.p).applyQuaternion(drawn.q.clone().invert());
          ai.poseAt(so.Tp + d, view.pose);
          const sweet = (q, at) => new THREE.Vector3(0, sweetY, 0).applyQuaternion(q).add(at);
          assert.ok(sweet(bat, a.bat.position).distanceTo(sweet(view.pose.q, new THREE.Vector3(0, shift.y, 0).applyQuaternion(view.pose.q).add(view.pose.p))) < 0.05, key + ' the drawn blade is off the ball');
          assert.ok(Math.hypot(shift.x, shift.z) < 1e-6, key + ' face or edge moves off the ball');
          assert.ok(shift.y >= -1e-6 && sweetY - shift.y > toeY, key + ' contact outside blade');
          if (pace === 125) assert.ok(shift.length() < 1e-6, key + ' unnecessary grip adjustment');
          if (length === 2.5) assert.ok(shift.y > 0.1, key + ' expected a low half-volley');
          assert.ok(Math.abs(head.z - (foot.z - 0.1)) < 0.12, key + ' head falls away');      // (over the middle of the front foot)
          assert.ok(pos('elbowL').y > pos('handL').y, key + ' lead elbow drops');
        }
        if (d > 0.08 && d < 0.19 && a.bat.position.z < p.Hc.z - 0.1) extension = true;
        if (d > 0.28 && d < 0.55 && a.bat.position.y > pos('shoulderL').y + 0.05 && pos('elbowL').y > pos('shoulderL').y && pos('ankleR').y > 0.12) finish = true;
      }
      prev = { foot, head, bat };
    }
    assert.ok(hit, label + ' misses ball');
    assert.ok(strike, label + ' never sampled contact');
    assert.ok(extension, label + ' fails to extend through the ball');
    assert.ok(finish, label + ' missing high finish on the back toe');
    assert.ok(prev.foot.distanceTo(new THREE.Vector3(-0.31, h.ankleHeight, -1.4)) < 0.03, label + ' fails to return to guard');
  }
});

test('AI strokes keep both gloves on the bat and plant the supporting foot at 72 Hz', { skip }, async () => {
  const M = await load(), hz = 72;
  // Same pace, varying length, line and decision seed to exercise each AI clip.
  for (const [name, length, line, seed] of [
    ['lofted_drive', 3.55, 0, 1], ['straight_drive', 3.55, 0, 3], ['forward_defence', 3.55, 0, 25], ['push', 3.55, 0, 13],
    ['cover_drive', 3.55, 0.25, 3], ['flick', 3.55, -0.31, 1], ['square_cut', 7, 0.55, 1],
    ['late_cut', 7, 0.55, 13], ['pull', 9, 0, 2], ['back_defence', 9, -0.31, 22], ['hook', 11, 0, 1],
  ]) {
    const world = new M.PhysicsWorld(M.CONFIG, seed), ai = new M.AIBatter();
    ai.setDifficulty('hard'); ai.aggression = 0.65;
    world.addBat('ai', ai, undefined, 1);
    const d = M.machineDelivery({ paceKmh: 125, length, line }, null);
    world.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: d.seamDeg, seamRandomScale: 0 });
    ai.setReady(-0.38);
    const plan = ai.planDelivery(world.ball.clone(), 0, M.makeRng(seed * 7919 + 13));
    const view = new M.BatterView(new THREE.Scene(), ai), a = view.actor;
    view.show(true);
    let prev, bounced = false, hit = false, travel = 0;
    for (let i = -hz; i < 2.25 * hz; i++) {
      const t = i / hz;
      if (i >= 0) {
        world.advanceTo(t);
        for (const e of world.drainEvents()) {
          if (e.type === 'bat') hit = true;
          if (e.type === 'bounce' && !bounced) { ai.adjust(world.ball.clone(), world.time); bounced = true; }
        }
      }
      view.update(t, 1 / hz, i >= 0 ? world.ball.pos : null);
      a.h.update();
      const pos = ['head', 'ankleL', 'ankleR'].map(b => a.h.worldPos(b, new THREE.Vector3()));
      if (i >= 0) {
        assert.ok(a.gripErr < 0.006, name + ' glove leaves handle');
        const step = pos.map((v, j) => v.distanceTo(prev[j]));
        assert.ok(Math.max(...step) < 0.09, name + ' head or foot jumps at frame ' + i);
        if (t > a._so.Tc && t < a._so.Tc + 0.4) travel += step[plan.foot === 'front' ? 1 : 2];
      }
      prev = pos;
    }
    assert.equal(a._so?.name, name);
    assert.ok(hit, name + ' misses ball');
    assert.ok(travel < 0.065, name + ' support foot slides through finish');
  }
});
