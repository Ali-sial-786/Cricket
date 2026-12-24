// Every stroke the AI striker plays, for measuring and drawing them: deliveries
// that bring each one out, the figure stepped through them, and how far the bat
// goes into his body. Node only (three.js from node_modules).
import fs from 'node:fs';

export async function load(root = new URL('../../', import.meta.url).href) {
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  globalThis.fetch = async (url) => {
    const buf = fs.readFileSync(new URL(url));
    return { ok: true, status: 200, json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  };
  const at = (f) => import(root + f);
  const [THREE, humanoid, clips, shots] = await Promise.all([import('three'), at('src/render/humanoid.js'), at('src/render/clips.js'), at('src/render/shots.js')]);
  await humanoid.loadAthlete(root + 'assets/models/'); await clips.loadClips(root + 'assets/anim/'); await shots.loadShots(root + 'assets/anim/');
  return { THREE, makeRng: (await at('src/physics/math.js')).makeRng, PhysicsWorld: (await at('src/physics/world.js')).PhysicsWorld,
    machineDelivery: (await at('src/physics/bowlingMachine.js')).machineDelivery, AIBatter: (await at('src/game/aiBatter.js')).AIBatter,
    CONFIG: (await at('src/config.js')).CONFIG, BatterView: (await at('src/render/people.js')).BatterView, strokeName: (await at('src/render/strokes.js')).strokeName, leaveKind: (await at('src/render/strokes.js')).leaveKind,
    Runs: (await at('src/game/running.js')).Runs, walkTask: (await at('src/render/crew.js')).walkTask, stepWalk: (await at('src/render/crew.js')).stepWalk };
}

export function start(M, c) {
  const world = new M.PhysicsWorld(M.CONFIG, c.seed), ai = new M.AIBatter();
  ai.setDifficulty('hard'); ai.aggression = c.aggr;
  world.addBat('ai', ai, undefined, 1);
  const d = M.machineDelivery({ paceKmh: c.pace, length: c.len, line: c.line }, null);
  world.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: d.seamDeg, seamRandomScale: 0 });
  return { world, ai, plan: () => ai.planDelivery(world.ball.clone(), 0, M.makeRng(c.seed * 7919 + 13), { charge: c.charge ?? 0 }) };
}

const v3 = (THREE) => new THREE.Vector3();
// Steps the figure through case c; each(frame) with frame = { t, d (s from contact), view, h, bat, ai, world, hit }.
// before(frame): called ahead of his pose for the frame (what the game does to him then: after() below); true: it has posed him.
export function play(M, c, each, { hz = 72, t0 = -0.7, tEnd = 2.7, before = null } = {}) {
  const s = start(M, c), { world, ai } = s, view = new M.BatterView(new M.THREE.Scene(), ai);
  view.show(true); view.actor.phase = 0; view.actor.idleOff = (c.seed * 7.31) % 40;      // (how far on he is in standing there: chance in the game, the same every time here)
  let bounced = false, hit = null, Tc = null;
  for (let i = Math.round(t0 * hz); ; i++) {
    const t = i / hz;
    if (t >= -0.38) ai.setReady(-0.38);
    if (i === 0) s.plan();
    if (i >= 0) {
      world.advanceTo(t);
      for (const e of world.drainEvents()) {
        if (e.type === 'bounce' && !bounced) { bounced = true; ai.adjust(world.ball.clone(), world.time); }
        if (e.type === 'bat' && !hit) hit = { t: e.t, part: e.part, pos: { ...e.pos } };
      }
      const p = ai.plan; if (p && p.adv && p.C && !world.ball.batted && world.ball.pos.z > p.C.z + 0.35) ai.retreat(t);      // (beaten down the pitch: bowling.js)
    }
    if (!before || !before({ t, d: Tc == null ? -9 : t - Tc, i, dt: 1 / hz, view, ai, world, hit })) view.update(t, 1 / hz, i >= 0 ? world.ball.pos : null);
    view.actor.h.update();
    const so = view.actor._so;
    if (ai.plan && so && so.def) Tc = so.Tc;
    const d = Tc == null ? -9 : t - Tc;
    each({ t, d, i, view, h: view.actor.h, bat: view.actor.bat, ai, world, hit });
    if (d > tEnd) break;
  }
  return { ai, hit };
}

// What the game does with him once he has played his shot, as a before() for play(): 'run', he sets off for a run
// (fieldController.js goAt); 'off', he is out and walks off (crew.js); 'dot', no run: he stands up between balls, and NEXT s
// from contact the next one is coming.
export const NEXT = 3.8;
export function after(M, how) {
  const F = M.CONFIG.field;
  let runs = null, walking = false;
  return ({ t, d, dt, view, ai }) => {
    const a = view.actor, s = ai.plan && ai.plan.shot;
    if (how === 'dot') { view.between = d > 0.5 && d < NEXT; if (d >= NEXT && ai.plan) ai.reset(); return false; }
    if (how === 'run') {
      if (d < 0 || (!runs && d < (s.push || s.type === 'defend' || s.type === 'backdef' ? F.setOffSoft : F.setOff))) return false;
      if (!runs) { runs = new M.Runs(); runs.begin(t, { x: a.pos.x, z: a.pos.z }, { x: -1.35, z: -18.4 }); runs.call(); }
      runs.update(dt); view.running = runs.state(true);
      return false;
    }
    if (!walking) {
      if (d < 0.05 || view.finishing(t)) return false;
      walking = true;
      if (view.leaveStance(0.8)) a.rebase(a.h.root.position.x, a.h.root.position.z);
      a.task = M.walkTask({ x: 74, z: -2 }, null, { kind: 'off', speed: 2.1, tol: 0.6 });
    }
    M.stepWalk(a, dt, []); a.updateMoving(dt, t, null, false, 0);
    return true;
  };
}

// His body as capsules: [from, to, radius (m, clothed), extra beyond the end]. Radii are measured off the mesh.
export const PARTS = {
  head: ['head', null, 0.115, 0.1], chest: ['chest', 'neck', 0.135, 0], belly: ['hips', 'chest', 0.125, 0],
  thighL: ['hipL', 'kneeL', 0.08, 0], thighR: ['hipR', 'kneeR', 0.08, 0], shinL: ['kneeL', 'ankleL', 0.075, 0], shinR: ['kneeR', 'ankleR', 0.075, 0],
};
// How deep the bat is in each part (m; <= 0 clear).
export function depths(M, h, bat, geom) {
  const { THREE } = M, out = {}, inv = new THREE.Matrix4();
  bat.updateMatrixWorld(true); inv.copy(bat.matrixWorld).invert();
  const sc = h.root.scale.x;
  for (const [n, [a, b, r, up]] of Object.entries(PARTS)) {
    const A = h.worldPos(a, v3(THREE)), B = b ? h.worldPos(b, v3(THREE)) : v3(THREE).set(0, up, 0).applyQuaternion(h.bones[a].getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(sc).add(A);
    let g = -1;
    for (let i = 0; i <= 10; i++) { const p = A.clone().lerp(B, i / 10).applyMatrix4(inv); g = Math.max(g, r * sc - Math.min(geom.bladeSdf(p), geom.handleSdf(p))); }
    out[n] = g;
  }
  return out;
}
// Which way a bone faces along the ground, deg: 0 = the off side (side-on), + toward the bowler (90 = chest on to him).
export function facing(M, h, bone) {
  const f = v3(M.THREE).set(0, 0, 1).applyQuaternion(h.bones[bone].getWorldQuaternion(new M.THREE.Quaternion()));
  return Math.atan2(-f.z, f.x) * 180 / Math.PI;
}
