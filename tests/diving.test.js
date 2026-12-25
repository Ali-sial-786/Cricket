// Men who go full length for a ball, and balls that go wrong in a man's hands (src/game/diving.js, sprint.js, fielding.js), and what his
// figure makes of both (src/render/divePose.js, pickPose.js). Seeded passages of play (tests/fieldTrace.js). The figure's part needs
// three.js (npm install); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Vec3, makeRng } from '../src/physics/math.js';
import { CONFIG } from '../src/config.js';
import { sprintTime } from '../src/game/sprint.js';
import { DIVE, passing, dive, alongDive, upAt, doneAt, stretch, stopped, misfield } from '../src/game/diving.js';
import { FUMBLE } from '../src/game/pickup.js';
import { playPassage } from './fieldTrace.js';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';
const F = CONFIG.field, DT = 1 / 72;

test('how long a run takes: quick off the mark, up to his pace, and faster still the further he goes', () => {
  for (const top of [F.fielderSpeed, F.sprintSpeed, 5]) {
    let v = 0, d = 0, t = 0, k = 0; const at = [0.5, 1.5, 3, 6, 12, 25, 45];
    while (k < at.length) {
      v = Math.min(top, v + (v < F.fielderSpeed ? F.fielderAccel : F.sprintGain) * 1e-4); d += v * 1e-4; t += 1e-4;
      if (d >= at[k]) { const s = sprintTime(at[k], F, top); assert.ok(Math.abs(s - t) < 0.01, `${at[k]} m at ${top} m/s: ${s.toFixed(3)} s, run out ${t.toFixed(3)} s`); k++; }
    }
  }
  assert.equal(sprintTime(0, F), 0);
});

// A man at (0, 0) going at (vx, vz), and a ball along the ground that goes by `wide` m to one side of him at v m/s: the dive he goes into for it.
function goes(wide, v, vx = 0, vz = 0, room = Infinity) {
  const f = { pos: { x: 0, z: 0 }, vel: { x: vx, z: vz }, yaw: 0 }, ball = { pos: new Vec3(wide, 0.036, 12), vel: new Vec3(0, 0, -v), batted: true, bouncesSinceBat: 2, bounces: 2 };
  let t = 0;
  for (; t < 3; t += DT) {
    const P = passing(f, ball); if (P) return { P, f, A: dive(f, P, t, ball, DIVE.stays, room) };
    ball.pos.z -= v * DT; f.pos.x += vx * DT; f.pos.z += vz * DT;
  }
  return null;
}

test('a dive: off his run, at full stretch as the ball comes by, down, a slide, and up again; never faster than a man, nor further than there is room', () => {
  for (const [wide, v, vx, vz] of [[1.4, 20, 0, 0], [-1.4, 20, 0, 0], [1.6, 28, 0, 0], [4.5, 18, 5.5, 0], [-6, 15, -6, 2], [3.6, 25, 4, -2]]) {
    const { P, f, A } = goes(wide, v, vx, vz), id = `${wide} m wide at ${v} m/s, running at ${Math.hypot(vx, vz).toFixed(1)}`, a = {}, b = {};
    assert.ok(A && P.T <= DIVE.lead + 1e-9 && P.T >= DIVE.least, `${id}: goes ${P.T.toFixed(2)} s before`);
    // (his hand is on it then: his arm's length from his hips to the ball)
    alongDive(A, A.t0 + A.lead, a);
    const hand = Math.hypot(P.x - a.x, P.z - a.z, P.y - A.hips);
    if (P.d <= stretch(f, P)) assert.ok(hand < DIVE.arm + 0.02, `${id}: ${hand.toFixed(2)} m from his hips to the ball`);
    // (from the pace he was going at; no jolt anywhere; to rest, and he stays there)
    alongDive(A, A.t0, a); assert.ok(Math.hypot(a.x - f.pos.x, a.z - f.pos.z) < 1e-9 && Math.hypot(a.vx - vx, a.vz - vz) < 1e-9, id);
    for (let t = A.t0; t < doneAt(A); t += 0.005) {
      alongDive(A, t, a); alongDive(A, t + 0.005, b);
      const far = Math.hypot(b.x - a.x, b.z - a.z), at = Math.hypot(a.vx, a.vz);
      assert.ok(Math.abs(far - at * 0.005) < 0.004, `${id}: jumps ${far.toFixed(3)} m`); assert.ok(at < 9.5, `${id}: ${at.toFixed(1)} m/s`);
    }
    alongDive(A, upAt(A), a); assert.ok(Math.hypot(a.vx, a.vz) < 0.6, `${id}: still sliding as he gets up`);
    assert.ok(doneAt(A) - A.t0 > 1.2 && doneAt(A) - A.t0 < 2.2, `${id}: down and up again in ${(doneAt(A) - A.t0).toFixed(2)} s`);
  }
  // (towards the rope: he has come to rest short of it, or does not go)
  const near = goes(4.5, 18, 5.5, 0, 2.6), end = {}; assert.ok(near.A); alongDive(near.A, doneAt(near.A), end); assert.ok(end.x - near.f.pos.x < 2.6, `slides ${(end.x - near.f.pos.x).toFixed(2)} m with 2.6 m of room`);
  assert.equal(goes(4.5, 18, 5.5, 0, 0.5).A, null, 'no room to go down');
});

test('the further off and the faster, the less often he has it; the better they are, the more', () => {
  const n = 4000, rate = (d, v, skill) => { const r = makeRng(4); let has = 0, hand = 0; for (let i = 0; i < n; i++) { const s = stopped(d, v, skill, r); has += s === 2; hand += s === 1; } return [has / n, hand / n]; };
  const near = rate(1.1, 14, 1)[0], far = rate(2.2, 14, 1)[0], fast = rate(1.1, 32, 1)[0], good = rate(2.2, 14, 1.12)[0], poor = rate(2.2, 14, 0.85)[0];
  assert.ok(near > 0.7 && near < 0.95 && far < near - 0.15 && fast < near - 0.15 && good > far && poor < far, [near, far, fast, good, poor].map((x) => x.toFixed(2)).join(' '));
  assert.ok(rate(1.8, 20, 1)[1] > 0.08, 'a hand to some of the others');
  assert.equal(rate(DIVE.despair, 20, 1)[0], 0, 'out of his reach');
  const bad = (v, skill, hop = 0) => { const r = makeRng(6); let k = 0; for (let i = 0; i < 20000; i++) k += misfield(v, hop, skill, r) > 0; return k / 20000; };
  assert.equal(bad(3, 1), 0, 'a ball that is hardly moving');
  assert.ok(bad(9, 1) > 0.005 && bad(9, 1) < 0.04 && bad(28, 1) > 2 * bad(9, 1) && bad(28, 1) < 0.1 && bad(18, 0.85) > bad(18, 1.15) && bad(18, 1, 1) > bad(18, 1), [bad(9, 1), bad(28, 1), bad(18, 0.85), bad(18, 1.15), bad(18, 1, 1)].join(' '));
});

test('in the game: whoever goes full length has the ball in his hand as it stops, lies where he comes to rest, and has nothing more to do with it until he is up', () => {
  const n = { dives: 0, stops: 0, hand: 0, thrown: 0 }, a = {}, off = (L, p) => Math.hypot(p.x - L.keepOut.x, p.z - L.keepOut.z);
  for (let seed = 1; seed <= 24; seed++) {
    let D = null;
    playPassage({ seed, balls: 14, digest: false, spinner: seed % 3 === 0, onStep: (L, t, ball) => {
      const S = L.stop;
      if (S && (!D || D.S !== S)) {
        D = { S, f: S.f, A: S.act, ball: ball ? { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z, v: Math.hypot(ball.vel.x, ball.vel.z) } : null, near: 9 }; n.dives++;
        D.you = Math.min(2.5, off(L, D.f.pos));
      }
      if (!D) return;
      const { A, f } = D;
      if (t > doneAt(A) + 3) { D = null; return; }
      if (f.action === A && t >= A.t0 && t < doneAt(A)) { alongDive(A, t, a); assert.ok(Math.hypot(f.pos.x - a.x, f.pos.z - a.z) < 0.12, `seed ${seed}: ${f.name} is where his dive has him`); assert.ok(off(L, a) > D.you - 0.1, `seed ${seed}: ${f.name} dives to ${off(L, a).toFixed(1)} m from you`); }
      if (ball && t < A.t0 + A.lead + 2 * DT) D.near = Math.min(D.near, Math.hypot(ball.pos.x - A.target.x, ball.pos.y - A.target.y, ball.pos.z - A.target.z));
      if (S && S === D.S && S.done && !D.done) {
        D.done = true; D.x = null;
        if (A.held) { n.stops++; assert.ok(D.near < 0.35, `seed ${seed}: ${f.name} has a ball that came no nearer than ${D.near.toFixed(2)} m to his hand`); } else n.hand += S.got === 1;
      }
      if (!A.held && t < doneAt(A) - DT && L.fielded && L.throw && L.throw.f === f) assert.fail(`seed ${seed}: ${f.name} picks it up lying down`);
      if (A.held && L.throw && L.throw.f === f && L.throw.released && !D.threw) { D.threw = true; n.thrown++; assert.ok(t >= upAt(A), `seed ${seed}: ${f.name} throws before he gets up`); }
    } });
  }
  assert.ok(n.dives >= 20 && n.stops >= 6 && n.thrown >= 3, JSON.stringify(n));
});

// A misfield, every time it can be one (how: 1 out of his hands, 2 through him): the passages with it, step by step.
function fumbles(seed, how, see) {
  let forced = false;
  playPassage({ seed, balls: 12, digest: false, onStep: (L, t, ball) => {
    if (!forced) { forced = true; const own = L.misfields; L.misfields = function (...a) { const r = this.rng; this.rng = () => (how === 2 ? 0 : 0.0083); try { return own.apply(this, a); } finally { this.rng = r; } }; }
    L.states();                                       // (the figures ask every frame: it is there that he is done with it)
    see(L, t, ball);
  } });
}

test('a misfield: it goes from his hand, out of it or through him; he is after it again, or whoever is nearer; the batters may have another', () => {
  let n = 0, got = 0, again = 0; const kinds = [0, 0, 0];
  for (const how of [1, 2]) for (const seed of [3, 7, 19, 30]) {
    let M = null, seen = new Set();
    fumbles(seed, how, (L, t, ball) => {
      const f = L.fielders.find((q) => q.action && q.action.type === 'misfield' && !seen.has(q.action));
      if (f) {
        n++; seen.add(f.action); M = { f, t, A: f.action, id: `seed ${seed}: ${f.name}` };
        const d = Math.hypot(ball.pos.x - f.pos.x, ball.pos.z - f.pos.z), v = Math.hypot(ball.vel.x, ball.vel.z);
        assert.ok(d < 1.1, `${M.id}: it goes from him ${d.toFixed(2)} m away`); kinds[f.action.how]++; assert.ok(f.action.how === 1 ? v < 9 : v > 2, `${M.id}: at ${v.toFixed(1)} m/s`);
        assert.ok(!L.fielded, 'nobody has it');
      }
      if (!M) return;
      if (L.fielded && !M.got) { M.got = true; got++; assert.ok(L.throw === null || L.throw.f !== M.f || t > M.t + FUMBLE, `${M.id}: has it again after ${(t - M.t).toFixed(2)} s`); if (L.throw && L.throw.f === M.f) again++; }
      if (t > M.t + FUMBLE + 0.05 && M.f.action === M.A) assert.fail(`${M.id}: still at it`);
      if (t > M.t + 6) M = null;
    });
  }
  assert.ok(n >= 12 && got >= n - 4 && again >= 1 && kinds[1] >= 4 && kinds[2] >= 4, `${n} misfields (${kinds[1]} out of his hands, ${kinds[2]} through him), ${got} picked up after, ${again} by the same man`);
});

let M = null;
async function load() {
  if (M) return M;
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  globalThis.fetch = async (url) => { const buf = fs.readFileSync(new URL(url)); return { ok: true, status: 200, json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) }; };
  const root = new URL('../', import.meta.url).href, humanoid = await import('../src/render/humanoid.js'), clips = await import('../src/render/clips.js');
  await humanoid.loadAthlete(root + 'assets/models/'); await clips.loadClips(root + 'assets/anim/');
  return (M = { actors: await import('../src/render/actors.js'), pose: await import('../src/render/divePose.js') });
}
// What the game told of a man from `before` s ahead of each moment `is` finds (L, t -> { f, id } or null) until `after` s past it.
function around(run, is, before, after) {
  const out = []; let ring = [], open = [];
  run((L, t, ball) => {
    const o = L.ballOverride, S = { t, ball: ball ? { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z } : o ? { x: o.pos.x, y: o.pos.y, z: o.pos.z } : null, st: L.states().map((s) => ({ ...s })) }, m = is(L, t);
    if (m) { const c = { ...m, t0: t, fi: L.fielders.indexOf(m.f), keeper: !!m.f.keeper, frames: ring.slice() }; out.push(c); open.push(c); }
    open = open.filter((c) => { c.frames.push(S); return t < c.t0 + after; });
    ring.push(S); if (ring.length > before * 72) ring.shift();
  });
  return out;
}
// The figure through it: see(a, h, u: s from the moment, dt); no joint of his turns faster than a man's (rad/s), and nothing of him so far into the turf that
// all of him has to be lifted out of it by more than `most` m.
function played(actors, c, id, most, see) {
  const a = new actors.FielderActor(new THREE.Scene(), { team: 'away', seed: 5, keeper: c.keeper }), h = a.h, s0 = c.frames[0].st[c.fi];
  a.off = { x: 0, z: 0 }; a.phase = 0.7; a.idleOff = 7; a.place(s0.x, s0.z, s0.face); a.cut(); a.speed = s0.speed;
  let last = c.frames[0].t, was = null;
  for (const F of c.frames) {
    const dt = Math.min(0.05, F.t - last || DT), u = F.t - c.t0; last = F.t;
    a.update(dt, F.st[c.fi], { t: F.t, ball: F.ball, delivering: false, cam: null }); h.update();
    if (u < -0.5) continue;
    assert.ok(h.guardLift < most, `${id}: ${h.boneList[h.lowBone].name} lifts him ${(h.guardLift * 100).toFixed(1)} cm off the turf, ${u.toFixed(2)} s on`);
    const q = h.boneList.map((b) => b.quaternion.clone());
    if (was) q.forEach((x, i) => { const r = 2 * Math.acos(Math.min(1, Math.abs(x.dot(was[i])))) / dt; assert.ok(r < 90, `${id}: ${h.boneList[i].name} turns at ${r.toFixed(0)} rad/s, ${u.toFixed(2)} s on`); });
    was = q;
    see(a, h, u, dt, F);
  }
}

test('the figure of a man at full stretch: his hand is on the ball as he has it, he is down flat, slides, and is on his feet again', { skip }, async () => {
  const { actors, pose } = await load(), p = new THREE.Vector3(); let n = 0; const off = [];
  for (const seed of [2, 5, 8, 11, 14, 21]) {
    const seen = new Set();
    for (const c of around((see) => playPassage({ seed, balls: 14, digest: false, onStep: see }), (L) => { const S = L.stop; if (!S || seen.has(S)) return null; seen.add(S); return { f: S.f, A: S.act }; }, 0.6, 2.4)) {
      const id = `seed ${seed}: the dive ${n}`, A = c.A; if (c.keeper) continue; n++;
      let hand = 9, flat = 9, up = 0;
      played(actors, c, id, 0.06, (a, h, u) => {                // (his hand under the ball holds him up as much)
        if (Math.abs(u - A.lead) <= DT) for (const sd of 'LR') { h.gripBall(p, sd); hand = Math.min(hand, Math.hypot(p.x - A.target.x, p.y - A.target.y, p.z - A.target.z)); }
        h.worldPos('head', p); if (u > A.lead && u < A.lead + 0.6) flat = Math.min(flat, p.y); if (u > doneAt(A) - A.t0 + 0.25) up = Math.max(up, p.y);
      });
      if (A.held) off.push(hand);
      assert.ok(flat < 0.62, `${id}: his head is never lower than ${flat.toFixed(2)} m`); assert.ok(up > 1.2, `${id}: up again, his head at ${up.toFixed(2)} m`);
    }
  }
  assert.ok(pose.divedBall && n >= 6 && off.length >= 2, `${n} dives, ${off.length} of them stops`);
  off.forEach((d) => assert.ok(d < 0.2, `his hand is ${d.toFixed(2)} m from the ball as he has it`));
});

test('the figure of a man who misfields: down over the place while the ball goes, and up out of it after; not upright in a moment', { skip }, async () => {
  const { actors } = await load(), p = new THREE.Vector3(); let n = 0;
  for (const [seed, how] of [[7, 1], [19, 1], [7, 2], [30, 2]]) {
    const seen = new Set();
    for (const c of around((see) => fumbles(seed, how, see), (L) => { const f = L.fielders.find((q) => q.action && q.action.type === 'misfield' && !seen.has(q.action)); if (!f) return null; seen.add(f.action); return { f }; }, 1.2, 1)) {
      if (c.keeper) continue;
      const id = `seed ${seed}, ${how === 1 ? 'out of his hands' : 'through him'}, ball ${n}`; n++; let low = 9, then = 0, was = null;
      played(actors, c, id, 0.04, (a, h, u) => {
        h.worldPos('head', p); if (u >= 0 && u < 0.04) low = p.y; if (u > 0.13 && u < 0.17) then = p.y;
        const y = h.worldPos('hips', p).y; if (was != null && u > 0) assert.ok(Math.abs(y - was) < 0.065, `${id}: his hips go ${((y - was) * 100).toFixed(0)} cm in a frame, ${u.toFixed(2)} s on`); was = y;
      });
      if (low < 1.1) assert.ok(then < low + 0.25, `${id}: his head goes from ${low.toFixed(2)} to ${then.toFixed(2)} m in 0.15 s`);
    }
  }
  assert.ok(n >= 6, `${n} misfields`);
});
