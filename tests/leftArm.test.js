// Left-arm bowlers (DECISIONS LA1-LA3): one in every side, over or round the wicket from the other side of the stumps; the
// figure's delivery is the right-armer's in a mirror, with the ball in his left hand and himself as he was; what they bowl
// goes the ways a left-armer's goes; the commentator calls none of it a leg-break. The figure needs three.js (npm install).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CONFIG } from '../src/config.js';
import { Vec3, makeRng } from '../src/physics/math.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { machineDelivery } from '../src/physics/bowlingMachine.js';
import { TEAMS, TEAM_ORDER } from '../src/game/teams.js';
import { AIBowler, BOWLER_TYPES, releaseX, calledAs } from '../src/game/aiBowler.js';
import { Commentary } from '../src/audio/commentary.js';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';
const LEFT = Object.keys(BOWLER_TYPES).filter((k) => BOWLER_TYPES[k].arm === 'left');

test('one of every side\'s five bowls left-arm: quick in half of them, a spinner in the other half', () => {
  assert.deepEqual(LEFT, ['leftfast', 'leftspin']);
  const kinds = TEAM_ORDER.map((id) => TEAMS[id].bowlers.map((b) => b[1]).filter((k) => LEFT.includes(k)));
  for (let i = 0; i < 8; i++) assert.equal(kinds[i].length, 1, `${TEAM_ORDER[i]}: ${kinds[i]}`);
  assert.equal(kinds.filter((k) => k[0] === 'leftfast').length, 4);
});

// n balls of one kind of bowler, each followed to a foot in front of the stumps: { set, rel, x, y (where it gets there), straight (x, had it gone straight on from where it pitched) }
const NEAR = -0.3;
function balls(type, n, seed = 5) {
  const rng = makeRng(seed), B = new AIBowler('hard', rng, { ...TEAMS.SS, bowlers: [5, 6, 7, 8, 9].map((i) => [i, type]) }), w = new PhysicsWorld(CONFIG, seed), out = [];
  for (let i = 0; i < n; i++) {
    const set = B.next(null), rel = new Vec3(releaseX(set), set.spinner ? CONFIG.bowlerAI.releaseHeight : CONFIG.bowlerAI.releaseHeightPace, CONFIG.machine.releaseZ), d = machineDelivery(set, rng, CONFIG, rel);
    const t0 = 20 * (i + 1); w.time = t0; w.removeBall(); w.resetWickets(); w.drainEvents(); w.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: d.seamDeg });
    let was = null, bounce = null;
    for (let t = t0; t < t0 + 2 && w.ball.pos.z < NEAR; t += 1 / 240) { was = w.ball.pos.clone(); w.advanceTo(t); if (!bounce && w.drainEvents().some((e) => e.type === 'bounce')) bounce = was; }
    if (!bounce || bounce.z > NEAR - 1) continue;
    out.push({ set, rel, straight: rel.x + (bounce.x - rel.x) * (NEAR - rel.z) / (bounce.z - rel.z), x: w.ball.pos.x, y: w.ball.pos.y });
  }
  return out;
}
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

test('from the other side of the stumps: the quick over the wicket and across him, the spinner round it', () => {
  assert.deepEqual([['right', 'over'], ['right', 'around'], ['left', 'over'], ['left', 'around']].map(([arm, release]) => Math.sign(releaseX({ arm, release }))), [1, -1, -1, 1]);
  assert.ok(Math.abs(releaseX({ arm: 'left', release: 'around' })) > 2 * Math.abs(releaseX({ arm: 'left', release: 'over' })), 'wider round the wicket');
  assert.equal(releaseX({ arm: 'right', release: 'over' }), CONFIG.machine.releaseX);
  const q = balls('leftfast', 300), s = balls('leftspin', 300);
  assert.ok(q.every((b) => b.set.arm === 'left') && s.every((b) => b.set.arm === 'left' && b.set.spinner));
  assert.ok(mean(q.map((b) => (b.rel.x < 0 ? 1 : 0))) > 0.75, 'the quick: over the wicket, from the leg side of a right-hander');
  assert.ok(mean(s.map((b) => (b.rel.x > 0 ? 1 : 0))) > 0.75, 'the spinner: round it, from the off side');
  const across = q.filter((b) => b.set.name === 'angled across' && b.set.release === 'over'), arm = q.filter((b) => /inswinger|inswinging/.test(b.set.name));
  assert.ok(across.length > 40 && mean(across.map((b) => b.x)) > 0.15, `angled across: ${mean(across.map((b) => b.x)).toFixed(2)} m outside the middle`);
  assert.ok(arm.length > 40 && mean(arm.map((b) => b.x)) < mean(across.map((b) => b.x)) - 0.12, 'the one that swings comes back in to him');
  for (const b of q) assert.ok(b.y < 2.1, `${b.set.name}: ${b.y.toFixed(2)} m up at the stumps`);
});

test('the slow left-armer turns it away from a right-hander, and his arm ball does not', () => {
  const s = balls('leftspin', 400, 8), turn = (re) => mean(s.filter((b) => re.test(b.set.name)).map((b) => b.x - b.straight));
  const away = turn(/turning away/), armBall = turn(/arm ball/), off = mean(balls('offspin', 200, 8).filter((b) => /off-break/.test(b.set.name)).map((b) => b.x - b.straight));
  assert.ok(away > 0.12, `turns ${(away * 100).toFixed(0)} cm`); assert.ok(off < -0.12, `an off-break ${(off * 100).toFixed(0)} cm`);
  assert.ok(Math.abs(armBall) < 0.08 && armBall < away - 0.1, `the arm ball ${(armBall * 100).toFixed(0)} cm`);
});

test('the commentator: a slow left-armer\'s ball is never a leg-break, his arm ball is one', async () => {
  const DIR = new URL('../assets/commentary/', import.meta.url), M = JSON.parse(fs.readFileSync(new URL('manifest.json', DIR), 'utf8'));
  const C = new Commentary({ manifest: M, backend: { ready: true, play() {}, stop() {}, decode() {}, preload() {} }, rng: makeRng(4) });
  await C.load();
  const lines = C.manifest.clips.deliv_left_spin.map((x) => x[0][1]);
  assert.ok(lines.length >= 3, lines.join(' / ')); assert.ok(!lines.some((l) => /leg.?break|off.?break|ripped|turning in/i.test(l)), lines.join(' / '));
  assert.equal(M.clips.deliv_left_spin, undefined, 'the manifest given is left as it was');
  const say = (name, extra = {}) => C._deliveryLine({ type: calledAs({ name, bowlerType: 'leftspin', spinType: 'leg', ...extra }), pace: 85 })[1];
  assert.equal(say('turning away'), 'deliv_left_spin'); assert.equal(say('arm ball'), 'deliv_arm_ball');
  assert.equal(C._deliveryLine({ type: calledAs({ name: 'inswinger', bowlerType: 'leftfast' }), pace: 138 })[1], 'deliv_inswing');
  // (the right-armers' as they were)
  assert.deepEqual([{ name: 'leg-break', spinType: 'leg' }, { name: 'off-break', spinType: 'off' }, { name: 'slower ball' }, { name: 'good length', bowlerType: 'fast' }, { name: 'bouncer', bowlerType: 'swing' }].map(calledAs), ['leg_spin', 'off_spin', 'slower_ball', 'fast', 'swing']);
});

let M = null;
async function load() {
  if (M) return M;
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  globalThis.fetch = async (url) => {
    const buf = fs.readFileSync(new URL(url));
    return { ok: true, status: 200, json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  };
  const root = new URL('../', import.meta.url).href, H = await import('../src/render/humanoid.js'), clips = await import('../src/render/clips.js');
  await H.loadAthlete(root + 'assets/models/'); await clips.loadClips(root + 'assets/anim/');
  return (M = { H, P: await import('../src/render/people.js') });
}
const twin = (n) => n.replace(/[LR]$/, (c) => (c === 'L' ? 'R' : 'L')), flip = (v) => { v.x = -v.x; return v; };
const KINDS = [['long', 0.42, 2.15], ['medium', 0.42, 2.15], ['short', 0.42, 1.98], ['long', -0.9, 2.15], ['short', -0.9, 1.98]];

// One ball by a figure from his mark: f(u, B, released) every frame from the start of the run to 4 s after the release.
async function delivery(kind, x, y, left, f) {
  const { P } = await load(), B = new P.BowlerView(new THREE.Scene()), A = B.actor, rel = new THREE.Vector3(left ? -x : x, y, CONFIG.machine.releaseZ), dt = 1 / 72;
  B.show(true); A.phase = 1.2; A.idleOff = 3;
  B.setMark(rel, kind, left); A.placeAtMark();
  let t = 100;
  for (let i = 0; i < 10; i++) { t += dt; B.update(dt, t); }
  B.startRunup(t + dt * (1 - (A.next.dur / dt) % 1), rel, kind, left);       // (the release right on a frame, however long he has measured his run-up)
  while (t < A.run.tr + 4) { t += dt; const go = B.update(dt, t); A.h.update(); f(t - A.run.tr, B, go, rel); }
  return B;
}

test('his delivery is the right-armer\'s in a mirror, joint for joint, with the ball in his left hand; the man is not mirrored', { skip }, async () => {
  const { H } = await load(), rig = H.athleteRig();
  for (const [kind, x, y] of KINDS) {
    const what = `${kind} ${x > 0 ? 'over' : 'round'}`, R = [], v = new THREE.Vector3();
    const pose = (B) => { const p = {}; for (const n of rig.bones) p[n] = B.actor.h.worldPos(n, new THREE.Vector3()); if (B.holdingBall()) p.ball = B.handPos(new THREE.Vector3()); return p; };
    await delivery(kind, x, y, false, (u, B) => { R[Math.round(u * 72) + 999] = pose(B); });
    let off = 0, ball = 0, gone = null, held = 0, side = 1, low = 0;
    await delivery(kind, x, y, true, (u, B, go, rel) => {
      const p = pose(B), r = R[Math.round(u * 72) + 999], A = B.actor;
      // (from the bound till his strides after the ball: the way in he goes from how he stands, left foot forward like anybody, so not on the same feet)
      if (u > -0.42 && u < 0.33) for (const n of rig.bones) off = Math.max(off, flip(v.copy(r[twin(n)])).distanceTo(p[n]));
      if (p.ball && u > -0.42) { ball = Math.max(ball, flip(v.copy(r.ball)).distanceTo(p.ball)); assert.equal(A.h.u.uGrip.value, -B.grip, 'the left hand is the one round it'); }
      if (p.ball && u > -1.15 && B.grip === 1) held++;
      if (go) gone = Math.max(A.handPos(v).distanceTo(rel), p.handL.distanceTo(rel) - 0.12);
      side = Math.min(side, A.h.mesh.matrixWorld.determinant()); low = Math.min(low, A.h.lowest());
    });
    assert.ok(off < 1e-3, `${what}: a joint ${(off * 100).toFixed(1)} cm from its mirror image`);
    assert.ok(ball < 1e-3 && held > 40, `${what}: the ball ${(ball * 100).toFixed(1)} cm off, held ${held} frames`);
    assert.ok(gone != null && gone < 0.012, `${what}: it leaves ${(gone * 100).toFixed(1)} cm from where the flight starts`);
    assert.ok(side > 0, `${what}: he is drawn inside out`);
    assert.ok(low > -0.012, `${what}: ${(-low * 100).toFixed(1)} cm of him under the turf`);
  }
});

test('from his mark to the walk back, no jump: standing, running in, bowling, running off', { skip }, async () => {
  const { H } = await load(), bones = H.athleteRig().bones;
  for (const [kind, x, y] of KINDS) {
    let was = null, at = null, worst = 0, where = '', slip = 0;
    await delivery(kind, x, y, true, (u, B) => {
      const q = B.actor.h.boneList.map((b) => b.quaternion.clone()), p = B.actor.h.root.position.clone();
      if (was) {
        q.forEach((a, i) => { const w = 2 * Math.acos(Math.min(1, Math.abs(a.dot(was[i])))) * 72; if (w > worst) { worst = w; where = `${bones[i]} at ${u.toFixed(2)}`; } });
        slip = Math.max(slip, Math.hypot(p.x - at.x, p.z - at.z) * 72);
      }
      was = q; at = p;
    });
    // (a bowling arm turns at up to ~30 rad/s, a knee as he comes over it at up to 39)
    assert.ok(worst < 42, `${kind} ${x}: ${where} turned at ${worst.toFixed(0)} rad/s`);
    assert.ok(slip < 9, `${kind} ${x}: he moves at ${slip.toFixed(1)} m/s`);
  }
});

test('one man after another at the same mark: a right-armer\'s ball after a left-armer\'s is as if there had been no left-armer', { skip }, async () => {
  const { P } = await load(), sc = new THREE.Scene(), dt = 1 / 72, ends = [];
  for (const before of [false, true]) {
    const B = new P.BowlerView(sc), A = B.actor; B.show(true); A.phase = 0.4; A.idleOff = 2; let t = 50;
    for (const left of before ? [true, false] : [false]) {
      const rel = new THREE.Vector3(left ? -0.42 : 0.42, 2.15, CONFIG.machine.releaseZ);
      B.setMark(rel, 'long', left); A.placeAtMark(); A.phase = 0.4; t = Math.ceil(t) + 1; B.startRunup(t, rel, 'long', left);
      while (t < A.run.tr) { t += dt; B.update(dt, t); }
      if (!left) { A.h.update(); ends.push(['handR', 'handL', 'ankleL', 'ankleR', 'head'].map((n) => A.h.worldPos(n, new THREE.Vector3()))); assert.equal(A.hand, 'R'); }
    }
  }
  ends[0].forEach((p, i) => assert.ok(p.distanceTo(ends[1][i]) < 0.01, `joint ${i}: ${(p.distanceTo(ends[1][i]) * 100).toFixed(1)} cm`));
});
