// The batters running between the wickets as you see them (DECISIONS.md, ST23-ST24): bodies that get going, brake, run the bat in,
// turn and push off (render/runMotion.js, runPose.js), on top of runs that are judged as they always were (game/running.js). They
// are where the run has them when it matters: the bat over the line in the moment the game says so, home or out at a throw as given.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vec3, makeRng } from '../src/physics/math.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { predict } from '../src/physics/trajectory.js';
import { CONFIG } from '../src/config.js';
import { Fielding } from '../src/game/fielding.js';
import { Runs, planRuns, underThrow } from '../src/game/running.js';
import { RunMotion, RUN } from '../src/render/runMotion.js';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';
const DT = 1 / 72, MID = -10.06, STRIKER = { x: -0.35, z: -1.1 }, NON = { x: -2.4, z: -18.75 };
const line = (dir) => (dir > 0 ? -1.22 : -18.9);
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// n: how many they run; again: how much of the next one they know (2 it is on, 1 it is yours to call: `wait` s after they are home,
// 0 there is none); back, no, four, out: sent back, called for another and sent back at once, over the rope, run out, that many s in.
const CASES = {
  'a single': { again: 0, T: 5 }, 'two': { n: 2, T: 8 }, 'one, perhaps another': { again: 1, T: 6 },
  'called again at the line': { n: 2, again: 1, wait: 0.15, T: 8.5 }, 'called again as he gets up': { n: 2, again: 1, wait: 0.7, T: 9 }, 'called again, standing': { n: 2, again: 1, wait: 1.3, T: 10 },
  'called back, run through': { n: 2, again: 0, wait: 0.25, T: 10 },
  'sent back': { again: 0, back: 1.1, T: 5 }, 'sent back at once': { again: 0, back: 0.5, T: 4 }, 'sent back half way': { again: 0, back: 1.4, T: 5.5 },
  'sent back as he slides in': { again: 0, back: 2.7, T: 7 }, 'no second': { again: 1, no: 3.6, T: 7 }, 'over the rope': { four: 1.2, T: 9 }, 'run out': { out: 2.3, T: 5 },
};
// The run itself, frame by frame; see(t, r).
function script(o, r, see) {
  const { n = 1, again = 2, wait = 0 } = o; let done = 1, idle = 0;
  for (let i = 1; i * DT < o.T; i++) {
    const t = i * DT, now = (at) => at != null && i === Math.round(at / DT);
    r.again = done < n || again === 1 ? again : 0;
    r.update(DT);
    if (now(o.back)) assert.ok(r.turnBack());
    if (now(o.no)) assert.ok(r.call());
    if (now(o.no + 2 * DT)) assert.ok(r.turnBack());
    if (now(o.four)) r.close({ boundary: true });
    if (now(o.out)) r.close({ stop: true, short: r.shortBy() });
    if (!r.running && done < n) { if (idle >= wait && r.call()) { done++; idle = 0; } else idle += DT; }
    see(t, r);
  }
}

test('the men who run a run: no faster and no harder than a batter goes, home when it is, at the end it left them', () => {
  for (const [name, o] of Object.entries(CASES)) {
    const r = new Runs(), M = [new RunMotion(), new RunMotion()];
    r.begin(0, STRIKER, NON); r.call();
    M[0].begin(STRIKER.x, STRIKER.z, 0, 0, r.state(true)); M[1].begin(NON.x, NON.z, 0, Math.PI, r.state(false));
    const was = M.map((m) => ({ h: m.heading, x: m.px, vx: 0 })); let passed = false, home = null;
    script(o, r, (t) => {
      M.forEach((m, k) => {
        m.step(DT, r.state(k === 0));
        const W = was[k], at = `${name}, ${k ? 'non-striker' : 'striker'}, ${t.toFixed(2)} s: `;
        assert.ok(m.speed <= RUN.most + 1e-6, `${at}${m.speed.toFixed(1)} m/s`);
        assert.ok(Math.abs(m.acc) <= RUN.brake.turn * 1.3, `${at}${m.acc.toFixed(1)} m/s^2`);
        assert.ok(Math.abs(angle(m.heading - W.h)) <= 11 * DT, `${at}he spins`);
        const vx = (m.px - W.x) / DT;
        assert.ok(Math.abs(vx) <= 4.2 && Math.abs(vx - W.vx) <= 12 * DT, `${at}${vx.toFixed(1)} m/s across the pitch, ${W.vx.toFixed(1)} the frame before`);
        W.h = m.heading; W.x = m.px; W.vx = vx;
      });
      // (they pass each other wide, the non-striker on the side he started from)
      if (!passed && M[0].pz < M[1].pz) { passed = true; assert.ok(M[0].px - M[1].px > 1.5, `${name}: they pass ${(M[0].px - M[1].px).toFixed(2)} m apart`); }
      home = r.running ? null : home ?? t;
    });
    M.forEach((m, k) => {
      const s = r.state(k === 0), who = `${name}, ${k ? 'non-striker' : 'striker'}`;
      assert.ok(m.speed < 0.05, `${who}: still going`);
      if (o.out) { assert.ok(Math.abs(m.pz - s.z) < 7, `${who}: ${(m.pz - s.z).toFixed(1)} m from where he was run out`); return; }
      const dir = s.z > MID ? 1 : -1, over = dir * (m.pz - line(dir));
      assert.ok(over > 0 && over < 2.6, `${who}: he ends ${over.toFixed(2)} m over the line at the ${dir > 0 ? 'striker' : 'bowler'}'s end`);
    });
  }
});

test('the bat is run in along the turf and over the line in the moment the game says he is in, and stays down until he is', () => {
  for (const name of ['a single', 'two', 'one, perhaps another', 'called again at the line', 'called again as he gets up', 'called again, standing', 'called back, run through']) {
    const r = new Runs(), M = [new RunMotion(), new RunMotion()]; let crossed = 0, was = 9;
    r.begin(0, STRIKER, NON); r.call();
    M[0].begin(STRIKER.x, STRIKER.z, 0, 0, r.state(true)); M[1].begin(NON.x, NON.z, 0, Math.PI, r.state(false));
    script(CASES[name], r, (t) => {
      const short = r.running ? r.shortBy() : -1, now = was > 0 && short <= 0; was = short; crossed += now;
      M.forEach((m, k) => {
        m.step(DT, r.state(k === 0));
        const dir = m.turning ? m.u : m.dir, L = line(dir), toe = dir * (m.toe - L), hips = dir * (m.pz - L), who = `${name}, ${k ? 'non-striker' : 'striker'}, ${t.toFixed(2)} s: `;
        if (now) assert.ok(m.bat > 0.95 && toe > -0.09 && toe < 0.16, `${who}his bat ${(toe * 100).toFixed(0)} cm over as he makes it (down: ${m.bat.toFixed(2)})`);
        // (his own feet are in when his hips are 0.3 m short of it; till then the bat stays there. Away again for the next: the turn's own test)
        if (short <= -0.2 && !r.running && m.kind !== 'rest' && m.dir === dir && hips < -0.3) assert.ok(m.bat > 0.95 && toe > 0, `${who}bat up (${m.bat.toFixed(2)}) with his hips ${(-hips).toFixed(2)} m short`);
      });
    });
    assert.equal(crossed, CASES[name].n ?? 1);
  }
});

// Real passages: hits of every kind, the game's fielding, the batters' own running (the computer's: planned, sent back when they will
// not make it, a dive; yours: another one risked, sent back whenever you please). Every throw that gets there: is the man it finds
// where the umpire says he is?
function passages(yours, balls, seed) {
  const F = CONFIG.field, rng = makeRng(seed), world = new PhysicsWorld(undefined, seed + 100), L = new Fielding({ rng: makeRng(seed + 7), catchSkill: 0.7, throwSkill: 1, spinner: seed % 2 === 0, bowlerFields: true });
  const r = new Runs(), ko = { x: 0, z: STRIKER.z, r: 1.4, path: 2.1 }, o = { throws: 0, back: 0, out: 0, wrong: [] }; let t = 0;
  L.runs = r; L.autoRuns = false;
  const idle = (n) => { for (let k = 0; k < n; k++) { t += DT; L.update(DT, t, null, world); } };
  for (let b = 0; b < balls; b++) {
    L.newBall(); world.removeBall(); world.resetWickets(); idle(40); L.walkIn(); idle(70); L.onRelease();
    const a = (rng() - 0.5) * Math.PI * 2, speed = 6 + rng() * 30, up = -0.2 + rng() * 0.45;
    world.launch({ pos: new Vec3(-0.2, 0.8, -1.6), vel: new Vec3(Math.sin(a) * Math.cos(up), Math.sin(up), -Math.cos(a) * Math.cos(up)).scale(speed) });
    world.ball.batted = true; world.ball.bouncesSinceBat = 0;
    L.onHit(world.ball, t, predict(world.ball, { maxTime: 10 })); r.begin(t, STRIKER, NON);
    const est = L.estimateReturn(), goAt = t + 0.25, wait = yours ? rng() * 0.6 : 0, turnAt = yours && rng() < 0.35 ? 0.2 + rng() * 0.7 : null, M = [new RunMotion(), new RunMotion()];
    let left = est === 0 || L.boundaryAhead() ? 0 : est === Infinity ? 2 : planRuns(est, 0.25 + 0.5 * rng(), rng), sent = false, stood = 0, on = false;
    if (yours && rng() < 0.4) left = Math.min(3, left + 1);
    const back = () => { r.turnBack(); sent = true; left = 0; o.back++; };
    for (let k = 0; k < 72 * 14; k++) {
      t += DT; world.advanceTo(t); for (const e of world.drainEvents()) if (e.type === 'boundary') L.onBoundary(e);
      L.keepOut = ko; r.update(0); L.update(DT, t, world.ball.active ? world.ball : null, world); L.events.length = 0;
      const th = L.throw, see = th && r.running ? underThrow(r, t, th) : null;
      if (left > 0 && t >= goAt && !r.running && (r.completed === 0 || stood >= wait) && r.call()) { left--; stood = 0; } else if (!r.running) stood += DT;
      if (th && r.running) {
        if (!yours && see === 'back' && !sent && rng() < 0.75) back();
        if (see === 'dive' && rng() < (yours ? 0.02 : 1)) { r.diveEnd = th.end; r.dive(t); }
      }
      if (turnAt != null && !sent && r.running && r.p % 1 >= turnAt) back();
      r.again = yours ? (th && th.released && !L.throwArrived ? 0 : 1) : left > 0 ? 2 : 0; r.due = th && !L.throwArrived ? th.tArrive - t : Infinity;
      r.update(DT);
      if (r.running && !on) { on = true; M[0].begin(STRIKER.x, STRIKER.z, 0, 0, r.state(true)); M[1].begin(NON.x, NON.z, 0, 0, r.state(false)); }
      if (on) M.forEach((m, i) => m.step(DT, r.state(i === 0)));
      if (L.outcome) break;
      if (!L.throwArrived) continue;
      if (on) {
        const end = L.throwArrived.end, dir = end === 'batting' ? 1 : -1, short = r.running ? r.shortBy() : -1;
        const m = M[(r.running ? r.headingTo(end) : (r.completed % 2 === 0) === (dir > 0) ? 'striker' : 'non') === 'striker' ? 0 : 1];
        // (over the line: his feet, about under his hips, or the bat while it is down)
        const over = m.diving ? -short : Math.max(dir * (m.pz - line(dir)), m.bat > 0.5 ? dir * (m.toe - line(dir)) : -9);
        o.throws++; if (short > 0) o.out++;
        if (short > 0 ? over > 0.1 : over < -0.15) o.wrong.push(`${short > 0 ? 'out' : 'in'}, drawn ${over.toFixed(2)} m over (${m.kind})`);
      }
      break;
    }
  }
  return o;
}
test('a throw that gets there finds him where the umpire says he is', () => {
  let throws = 0, back = 0, out = 0; const wrong = [];
  for (const [yours, seed] of [[false, 1], [false, 3], [true, 2], [true, 4]]) { const o = passages(yours, 350, seed); throws += o.throws; back += o.back; out += o.out; wrong.push(...o.wrong); }
  assert.ok(throws > 350 && back > 80 && out > 12, `enough of them: ${throws} throws, sent back ${back} times, ${out} run out`);
  // (sent back late, with a throw gone astray and picked up again, he can be nowhere near: 3 in 2,075 throws of ten games' worth, 4 in 2,085 before the
  // fielders ran on through their pick-up)
  assert.ok(wrong.length <= 2, `${wrong.length} of ${throws}: ${wrong.slice(0, 4).join('; ')}`);
});

// ---- the figures themselves ----
let P = null;
async function figures() {
  if (P) return P;
  const { load } = await import('../tools/strokes/lib.mjs'); await load();
  return P = await import('../src/render/people.js');
}
const V = () => new THREE.Vector3();
test('drawn: feet that stand where they are put, joints that do not snap, the bat in his hand and never under the turf, its toe at the line in time', { skip }, async () => {
  const { BatterView, NonStrikerView } = await figures(), still = { poseAt() {}, plan: null, advanceAt: () => 0 };
  for (const [name, o] of Object.entries(CASES)) {
    const scene = new THREE.Scene(), A = new BatterView(scene, still), B = new NonStrikerView(scene), r = new Runs();
    A.show(true); B.show(true); A.actor.place(STRIKER.x, STRIKER.z, 0); B.actor.place(NON.x, NON.z, 0);
    for (let k = 300; k > 0; k--) { A.update(10 - k * DT, DT, null); B.update(DT, 10 - k * DT, {}); }       // (standing there, as they are when they are called)
    r.begin(0, A.actor.pos, B.actor.pos); r.call();
    const S = [A, B].map((v) => ({ v, q: null, feet: {}, head: null })); let was = 9;
    script(o, r, (t) => {
      A.running = r.state(true); B.running = r.state(false); A.update(10 + t, DT, null); B.update(DT, 10 + t, {});
      const short = r.running ? r.shortBy() : -1, now = was > 0 && short <= 0 && !r.goingBack && !r.closed && (r.running || o.back == null); was = short;
      S.forEach((s, k) => {
        const a = s.v.actor, h = a.h, m = s.v.motion, bat = a.bat, at = `${name}, ${k ? 'non-striker' : 'striker'}, ${t.toFixed(2)} s: `; h.update();
        const floor = h.ankleHeight * h.root.scale.y, head = h.worldPos('head', V()), q = h.boneList.map((b) => b.quaternion.clone());
        const toe = V().set(0, -0.85, 0).applyQuaternion(bat.quaternion).add(bat.position), hold = h.worldPos('handR', V()).distanceTo(bat.position);
        assert.ok(toe.y > -0.015, `${at}the toe of his bat ${(-toe.y * 100).toFixed(1)} cm in the turf`);
        assert.ok(hold < 0.135, `${at}his wrist ${(hold * 100).toFixed(1)} cm from the bat`);
        assert.ok(h.guardLift < 0.03, `${at}his ${h.boneList[h.lowBone].name} in the turf: all of him ${(h.guardLift * 100).toFixed(1)} cm off it`);       // (a pad, his shin leaning over a flat foot: up to 7 cm once)
        for (const sd of 'LR') {
          const p = h.worldPos('ankle' + sd, V()), F = s.feet[sd], down = p.y < floor + 0.012;
          assert.ok(p.y > floor - 0.006, `${at}his foot ${((floor - p.y) * 100).toFixed(1)} cm in the turf`);
          const slid = down && F && F.down ? F.slid + Math.hypot(p.x - F.p.x, p.z - F.p.z) : 0;
          assert.ok(slid < (t < 0.45 ? 0.01 : 0.055), `${at}his foot slides ${(slid * 100).toFixed(1)} cm`);
          s.feet[sd] = { p, down, slid };
        }
        if (s.q) {
          let w = 0, j = 0; q.forEach((x, i) => { const d = 2 * Math.acos(Math.min(1, Math.abs(x.dot(s.q[i])))) / DT; if (d > w) { w = d; j = i; } });
          assert.ok(w < 66, `${at}his ${h.boneList[j].name} turns ${(w * DT * 57.3).toFixed(0)} deg in a frame`);
          assert.ok(head.distanceTo(s.head) < 14.5 * DT, `${at}his head goes ${(head.distanceTo(s.head) * 100).toFixed(0)} cm in a frame`);
        }
        s.q = q; s.head = head;
        if (now) {
          const dir = m.turning ? m.u : m.dir, over = dir * (toe.z - line(dir));
          assert.ok(over > -0.1 && over < 0.16 && toe.y < 0.12, `${at}his bat's toe ${(over * 100).toFixed(0)} cm over the line, ${(toe.y * 100).toFixed(0)} cm up, as he makes his ground`);
        }
      });
    });
  }
});
