// A ball on the ground, the man who has it and the throw: what the game says about it (src/game/pickup.js, fielding.js), and what his
// figure makes of that (src/render/pickPose.js): his hand on the ball, his feet where they came down, no joint that jumps. Seeded
// passages of play (tests/fieldTrace.js). The figure's part needs three.js (npm install); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { doneAt } from '../src/game/diving.js';
import { playPassage } from './fieldTrace.js';
import { PICK, where, meeting } from '../src/game/pickup.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { Vec3 } from '../src/physics/math.js';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';
const off = (a, b) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));

test('where a ball will be in a moment, in the air, off the turf and along it, is where the physics has it then', () => {
  for (const [y, v, vy] of [[0.036, 6, 0], [0.036, 14, 0], [0.6, 12, 0], [1.4, 18, 2], [0.5, 9, -3], [2.2, 15, 4]]) {
    const world = new PhysicsWorld(undefined, 5); world.launch({ pos: new Vec3(12, y, 9), vel: new Vec3(v * 0.6, vy, v * 0.8) });
    const from = { pos: { x: 12, y, z: 9 }, vel: { x: v * 0.6, y: vy, z: v * 0.8 } }, out = { t: 0, x: 0, y: 0, z: 0 };
    for (const t of [0.2, 0.5, 0.8, 1.1]) {
      world.advanceTo(t); where(from, t, out);
      const p = world.ball.pos, far = Math.hypot(out.x - p.x, out.z - p.z), up = Math.abs(out.y - p.y);
      // (told again every frame: what counts is the last half second)
      assert.ok(far < (t <= 0.5 ? 0.06 : t < 1 ? 0.3 : 0.5), `${v} m/s from ${y} m up: ${far.toFixed(2)} m out along the ground ${t} s on`);
      assert.ok(up < 0.08, `${v} m/s from ${y} m up: ${up.toFixed(2)} m out in height ${t} s on`);
    }
  }
});

test('a man hears of the ball that is coming to his hand, not of one that goes past him out of reach', () => {
  const f = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 5 }, yaw: 0 }, out = { t: 0, x: 0, y: 0, z: 0 };
  const at = (x) => meeting(f, { pos: { x, y: 0.036, z: 9 }, vel: { x: 0, y: 0, z: -6 } }, out).t;
  assert.ok(at(0) > 0.6 && at(0) < 1, `in line: ${at(0)}`); assert.ok(at(0.5) > 0.6, 'half a metre off');
  assert.equal(at(PICK.wide + 0.2), -1); assert.equal(at(-4), -1);
  assert.equal(meeting(f, { pos: { x: 0, y: 0.036, z: 9 }, vel: { x: 0, y: 0, z: 9 } }, out).t, -1, 'one running away from him');
});

test('a catch put down is on the turf before anybody has it; who dived for it gets up first; a keeper turns and runs after it', () => {
  let drops = 0, dives = 0, ran = 0;
  for (const seed of [1, 14, 16, 24, 26, 31]) {
    let D = null, was = false;
    playPassage({ seed, balls: 14, digest: false, spinner: seed % 4 === 0, onStep: (L, t, ball) => {
      if (L.dropped && !was) {
        const f = L.fielders.find((x) => x.action && x.action.type === 'catch' && !x.action.success && Math.abs(x.action.t0 + (x.action.lead || 0) - t) < 0.02);
        D = f ? { L, f, t, low: 9, x: null, A: f.action } : null; if (D) { drops++; if (D.A.dive) dives++; }
      }
      was = L.dropped;
      if (!D || t - D.t > 8) return;
      const { f, A } = D;
      if (ball) D.low = Math.min(D.low, ball.pos.y);
      if (L.fielded && !D.got) { D.got = true; assert.ok(D.low < 0.06, `seed ${seed}: picked up ${D.low.toFixed(2)} m off the ground, never down`); }
      // (who dived: down, sliding to a stop, lying there; and not off anywhere before he is up)
      if (A.dive) {
        const rests = A.t0 + A.lead + A.fall + Math.hypot(A.vx1, A.vz1) / A.grass;
        if (D.x == null && t > rests) { D.x = f.pos.x; D.z = f.pos.z; }
        if (D.x != null && t < doneAt(A)) assert.ok(Math.hypot(f.pos.x - D.x, f.pos.z - D.z) < 0.05, `seed ${seed}: ${f.name} goes along the ground, lying on it`);
      }
      if (f.keeper && !L.fielded && f.speed > 5) { const by = off(f.yaw, Math.atan2(f.vel.x, f.vel.z)); D.fast = (D.fast || 0) + 1; if (D.fast > 40) { ran++; assert.ok(by < 0.6, `seed ${seed}: the keeper runs ${(by * 57.3).toFixed(0)}° off the way he faces`); } }
    } });
  }
  assert.ok(drops >= 5 && dives >= 2 && ran > 20, `${drops} drops, ${dives} dives, ${ran} frames of a keeper running`);
});

let M = null;
async function load() {
  if (M) return M;
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  globalThis.fetch = async (url) => { const buf = fs.readFileSync(new URL(url)); return { ok: true, status: 200, json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) }; };
  const root = new URL('../', import.meta.url).href, humanoid = await import('../src/render/humanoid.js'), clips = await import('../src/render/clips.js');
  await humanoid.loadAthlete(root + 'assets/models/'); await clips.loadClips(root + 'assets/anim/');
  return (M = { actors: await import('../src/render/actors.js'), gait: await import('../src/render/gait.js'), pick: await import('../src/render/pickPose.js') });
}

// Every ball picked up in a passage: what the game told of the man from 1.3 s before it until 2.2 s after.
function gathers(opts) {
  const out = []; let ring = [], open = [], seen = new Set(), thrown = false;
  playPassage({ balls: 14, digest: false, ...opts, onStep: (L, t, ball) => {
    const o = L.ballOverride, F = { t, ball: ball ? { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z } : o ? { x: o.pos.x, y: o.pos.y, z: o.pos.z } : null, st: L.states().map((s) => ({ ...s })) };
    F.st.forEach((s, fi) => { const A = s.action; if (A && A.type === 'pickup' && !seen.has(A)) { seen.add(A); if (!thrown) { const c = { fi, act: A, t0: t, name: L.fielders[fi].name, keeper: !!L.fielders[fi].keeper, frames: ring.slice() }; out.push(c); open.push(c); } } });
    open = open.filter((c) => { c.frames.push(F); return t < c.t0 + 2.2; });
    ring.push(F); if (ring.length > 94) ring.shift();
    thrown = !!(ball && ball.thrown);
  } });
  return out;
}

test('a fielder has his hand on the ball, his feet stay where they came down and carry him, and no joint jumps, from his way in to the throw', { skip }, async () => {
  const { actors, gait, pick } = await load(), hands = [], k = new THREE.Vector3(), q0 = new THREE.Quaternion(), ball = new THREE.Vector3(), its = new THREE.Vector3(); let n = 0, keepers = 0;
  for (const opts of [{ seed: 7 }, { seed: 19 }, { seed: 30 }]) {
    const figure = [false, true].map((keeper) => new actors.FielderActor(new THREE.Scene(), { team: 'away', seed: 5, keeper })), v = new THREE.Vector3();
    for (const c of gathers(opts)) {
      const a = figure[+c.keeper], h = a.h, up = c.t0 + c.act.lag, s0 = c.frames[0].st[c.fi], id = `seed ${opts.seed}: ${c.name}, ${c.act.how} at ${c.act.run.v.toFixed(1)} m/s`;
      a._pk = null; a._raw = a._from = null; a._key = undefined; a.off = { x: 0, z: 0 }; a.phase = 0.7 + n; a.place(s0.x, s0.z, s0.face); a.cut(); a.speed = s0.speed; a.ready = 0;
      n++; if (c.keeper) keepers++;
      let last = c.frames[0].t, wasQ = null, hand = null; const was = [null, null]; let slid = 0;
      for (const F of c.frames) {
        const dt = Math.min(0.05, F.t - last || 1 / 72), u = F.t - up; last = F.t;
        a.update(dt, F.st[c.fi], { t: F.t, ball: F.ball, delivering: false, cam: null }); h.update();
        if (u < -0.75) continue;
        const mode = a.G.mode;
        // (nothing of him so far in the turf that all of him has to be lifted out of it; no shin over a flat foot further than an ankle bends)
        assert.ok(h.guardLift < 0.035, `${id}: ${h.boneList[h.lowBone].name} lifts him ${(h.guardLift * 100).toFixed(1)} cm off the turf, ${u.toFixed(2)} s from his hand on it`);
        for (const sd of 'LR') {
          h.worldPos('ankle' + sd, v); if (v.y > (h.ankleHeight + 0.02) * h.root.scale.y) continue;
          h.worldPos('knee' + sd, k).sub(v).applyQuaternion(h.bones['ankle' + sd].getWorldQuaternion(q0).invert()); const lean = Math.atan2(k.z, k.y) * 57.3;
          assert.ok(lean < 50, `${id}: his shin leans ${lean.toFixed(0)} deg over a foot flat on the turf, ${u.toFixed(2)} s from his hand on it`);
        }
        // the ball he has: over the turf, and into his palm without a jump
        if (pick.pickedBall(a, ball)) {
          assert.ok(ball.y > 0.02, `${id}: the ball in his fingers is ${(ball.y * 100).toFixed(1)} cm up, ${u.toFixed(2)} s from his hand on it`);
          h.bones.handR.worldToLocal(its.copy(ball)); if (a._ball) { const d = its.distanceTo(a._ball) / dt; assert.ok(d < 2, `${id}: the ball goes through his hand at ${d.toFixed(1)} m/s, ${u.toFixed(2)} s from his hand on it`); } (a._ball ||= new THREE.Vector3()).copy(its);
        } else a._ball = null;
        for (let k = 0; k < 2; k++) {
          h.worldPos(k ? 'ankleR' : 'ankleL', v); const down = v.y < (h.ankleHeight + 0.02) * h.root.scale.y && (mode === gait.STAND || mode === gait.HOLD || a.G.feet[k].on), p = was[k];
          if (down && p) { const d = Math.hypot(v.x - p.x, v.z - p.z); slid += d; assert.ok(d / dt < 2.4, `${id}: a foot on the ground goes at ${(d / dt).toFixed(1)} m/s, ${u.toFixed(2)} s from his hand on it`); }
          was[k] = down ? { x: v.x, z: v.z } : null;
        }
        const q = h.boneList.map((b) => b.quaternion.clone());
        if (wasQ) q.forEach((x, i) => { const r = 2 * Math.acos(Math.min(1, Math.abs(x.dot(wasQ[i])))) / dt; assert.ok(r < 85, `${id}: ${h.boneList[i].name} turns at ${r.toFixed(0)} rad/s, ${u.toFixed(2)} s from his hand on it`); });
        wasQ = q;
        if (hand == null && u >= 0) { if (c.keeper) a.handPos(v, 'R'); else h.gripBall(v, 'R'); hand = Math.hypot(v.x - c.act.at.x, v.y - c.act.at.y, v.z - c.act.at.z); }
      }
      assert.ok(hand < 0.17, `${id}: his hand is ${hand.toFixed(2)} m from the ball as he has it`); hands.push(hand);
      assert.ok(slid < 0.4, `${id}: his feet slide ${slid.toFixed(2)} m in all`);
    }
  }
  hands.sort((a, b) => a - b);
  assert.ok(n >= 15 && keepers >= 1, `${n} balls, ${keepers} by a keeper`);
  assert.ok(hands[n >> 1] < 0.06, `half of them within ${hands[n >> 1].toFixed(3)} m`);
});
