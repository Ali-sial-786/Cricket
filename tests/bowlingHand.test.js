// You, bowling (src/render/viewModes.js PlayerBowlerActor, DECISIONS BH1): the ball in the fingers of your figure's own hand
// where your controller holds it, arms that go where a bowler's go, the body hung from your head, feet that stand still,
// and the same you in the replay, with the bat and running between the wickets. Driven by a scripted right-arm bowler
// (tests/bowlingTracks.js). Needs three.js (npm install); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bowlTrack } from './bowlingTracks.js';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';

// (each figure starts its run at a random stride: the same ones every time here)
let seed = +(process.env.SEED || 1);
Math.random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };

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
  return (M = { H, V: await import('../src/render/viewModes.js'), CONFIG: (await import('../src/config.js')).CONFIG });
}
const vec = (o) => new THREE.Vector3(o.x, o.y, o.z), quat = (o) => new THREE.Quaternion(o.x, o.y, o.z, o.w), DEG = 180 / Math.PI;
const bowler = async () => { const { V } = await load(), B = new V.PlayerBowlerActor(new THREE.Scene()); B.visible = true; return B; };
const held = (CONFIG, pose) => vec(pose.p).add(new THREE.Vector3(...CONFIG.bowling.ballHoldOffset).applyQuaternion(quat(pose.q)));
// One ball bowled through him; f(e, h, B) every frame once his fingers have had time to close.
function bowl(B, T, f, dz = null) {
  for (const e of T) {
    B.hold(e.held); B.update(e.dt, e.t, e.head, e.right, e.left, null, true, dz ? dz(e) : 0); B.h.update();
    if (e.at > T[0].at + 0.4) f(e, B.h, B);
  }
}

test('the ball is in your figure\'s fingers, where your hand holds it, all the way to the release', { skip }, async () => {
  const { CONFIG, H } = await load(), v = new THREE.Vector3(), q = new THREE.Quaternion(), G = H.athleteRig().grip, I = H.athleteRig();
  const palm = (h, side) => { // (which way the palm faces: the rig's own, carried by the hand's bone)
    const m = side === 'R' ? 1 : -1; return new THREE.Vector3(G.n.x * m, G.n.y, G.n.z).transformDirection(I.inverses[I.index['hand' + side]]).applyQuaternion(h.bones['hand' + side].getWorldQuaternion(q));
  };
  for (const [size, hz] of [[1, 72], [0.9, 90], [1.1, 72]]) {
    const B = await bowler(); let off = 0, turned = 0, n = 0, shut = 1, open = null;
    bowl(B, bowlTrack({ size, hz }), (e, h) => {
      if (e.held) { n++; shut = Math.min(shut, B.grip); off = Math.max(off, h.gripBall(v).distanceTo(held(CONFIG, e.right))); } else if (open == null && B.grip === 0) open = e.at;
      for (const s of ['R', 'L']) turned = Math.max(turned, palm(h, s).angleTo(vec(e.truth[s].n)) * DEG);
    });
    assert.ok(n > 150 && shut === 1, `his fingers are round it: ${n} frames, closed at least ${shut}`);
    assert.ok(off < 0.002, `size ${size}, ${hz} Hz: the ball ${(off * 100).toFixed(1)} cm out of his fingers`);
    assert.ok(turned < 3, `size ${size}: a palm ${turned.toFixed(0)} deg off the way yours faces`);
    assert.ok(open != null && open < 0.13, `they open as it goes: after ${open} s`);
  }
});

test('your arms go where a bowler\'s go: elbows, wrists and forearms, without a jump, hardly lengthened', { skip }, async () => {
  for (const [size, hz] of [[1, 72], [0.92, 72], [1.08, 90]]) {
    const B = await bowler(), S = { off: 0, n: 0, worst: 0, side: 0, twist: 0, long: 1, jump: 0 }, was = {};
    bowl(B, bowlTrack({ size, hz }), (e, h) => {
      for (const s of ['R', 'L']) {
        const at = (n) => h.worldPos(n + s, new THREE.Vector3()), tr = e.truth[s], el = at('elbow'), wr = at('hand'), d = el.distanceTo(vec(tr.elbow));
        S.off += d; S.n++; S.worst = Math.max(S.worst, d); S.long = Math.max(S.long, h.arms[s === 'L' ? 0 : 1]);
        const f = wr.clone().sub(el).normalize(), qh = h.bones['hand' + s].getWorldQuaternion(new THREE.Quaternion()), qf = h.bones['elbow' + s].getWorldQuaternion(new THREE.Quaternion());
        S.side = Math.max(S.side, new THREE.Vector3(0, -1, 0).applyQuaternion(qh).angleTo(f) * DEG);
        const x = (qq) => { const w = new THREE.Vector3(1, 0, 0).applyQuaternion(qq); return w.addScaledVector(f, -w.dot(f)).normalize(); };
        S.twist = Math.max(S.twist, x(qh).angleTo(x(qf)) * DEG);
        // (an elbow may go as far in a frame as the true one does, and a little more)
        if (was[s]) S.jump = Math.max(S.jump, el.distanceTo(was[s].el) - vec(tr.elbow).distanceTo(was[s].tr));
        was[s] = { el, tr: vec(tr.elbow) };
      }
    });
    const what = `arms ${size}, ${hz} Hz:`;
    assert.ok(S.off / S.n < 0.09 && S.worst < (size === 1 ? 0.18 : 0.22), `${what} an elbow ${(S.off / S.n * 100).toFixed(1)} cm from yours on average, ${(S.worst * 100).toFixed(1)} at worst`);
    assert.ok(S.side < 48, `${what} a wrist bent ${S.side.toFixed(0)} deg`);
    assert.ok(S.twist < (size === 1 ? 48 : 60), `${what} a forearm twisted ${S.twist.toFixed(0)} deg against its hand`);
    assert.ok(S.long < 1.16 * Math.max(1, size), `${what} an arm ${((S.long - 1) * 100).toFixed(0)}% longer than it is`);
    assert.ok(S.jump < 0.08, `${what} an elbow jumps ${(S.jump * 100).toFixed(1)} cm in a frame`);
  }
});

test('the body hangs from your head: under it, on its feet, which stand still until you move', { skip }, async () => {
  const B = await bowler(), sc = B.h.root.scale.y; let far = 0, under = 1, slide = 0, was = null, low = 9, high = 0;
  const T = bowlTrack({ eye: 1.64 * sc });
  bowl(B, T, (e, h) => {
    // (your eyes are 11 cm over the head's joint and 10 in front of it)
    const J = new THREE.Vector3(0, -0.11, 0.1).applyQuaternion(quat(e.head.q)).add(vec(e.head.p)), hd = h.worldPos('head', new THREE.Vector3());
    far = Math.max(far, hd.distanceTo(J)); under = Math.min(under, h.lowest());
    const hips = h.worldPos('hips', new THREE.Vector3()).y; low = Math.min(low, hips); high = Math.max(high, hips);
    const feet = ['L', 'R'].map((s) => h.worldPos('ankle' + s, new THREE.Vector3()));
    if (e.at < -2.25 && was) feet.forEach((p, i) => { slide = Math.max(slide, p.distanceTo(was[i])); });
    was = feet;
  });
  assert.ok(far < 0.075, `the head ${(far * 100).toFixed(1)} cm from where yours is`);
  assert.ok(under > -0.012, `${(-under * 100).toFixed(1)} cm of him under the turf`);
  assert.ok(slide < 0.002, `a foot slides ${(slide * 1000).toFixed(1)} mm in a frame while you stand at your mark`);
  assert.ok(low > 0.7 * sc && high < 1.02 * sc, `hips ${low.toFixed(2)}..${high.toFixed(2)} m up`);
  // crouching right down at your mark and up again: his feet stay (a step back, one at a time, as his weight goes back), the
  // knees bend over them without a jump, nothing goes through the turf, his head stays on yours
  const C = await bowler(), at = bowlTrack({ to: -2.9 }).pop(), feet0 = []; let moved = 0, both = 0, deep = 1, dh = 0, jump = 0, splay = 0, knees = null, feet = null;
  for (let i = 0; i < 420; i++) {
    const u = Math.min(1, Math.max(0, i < 200 ? (i - 40) / 80 : 1 - (i - 240) / 80)), dy = -0.85 * u * u * (3 - 2 * u), low1 = (o) => ({ p: { ...o.p, y: Math.max(0.1, o.p.y + dy) }, q: o.q });
    C.hold(true); C.update(1 / 72, 5 + i / 72, low1(at.head), low1(at.right), low1(at.left), null, true, 0); C.h.update();
    const P = (n) => ['L', 'R'].map((s) => C.h.worldPos(n + s, new THREE.Vector3())), f = P('ankle'), k = P('knee'), flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    if (i === 39) feet0.push(...f);
    if (i > 39) { moved = Math.max(moved, flat(f[0], feet0[0]), flat(f[1], feet0[1])); if (flat(f[0], feet[0]) > 2e-3 && flat(f[1], feet[1]) > 2e-3) both++; jump = Math.max(jump, k[0].distanceTo(knees[0]), k[1].distanceTo(knees[1])); splay = Math.max(splay, Math.abs(k[0].x - f[0].x), Math.abs(k[1].x - f[1].x)); }
    knees = k; feet = f; deep = Math.min(deep, C.h.lowest() - C.h.guardLift);
    dh = Math.max(dh, C.h.worldPos('head', new THREE.Vector3()).distanceTo(new THREE.Vector3(0, -0.11, 0.1).applyQuaternion(quat(at.head.q)).add(vec(low1(at.head).p))));
  }
  assert.ok(moved < 0.25 && both === 0, `crouching: his feet went ${(moved * 100).toFixed(0)} cm, both at once in ${both} frames`);
  assert.ok(jump < 0.055 && splay < 0.13, `a knee jumps ${(jump * 100).toFixed(1)} cm in a frame, goes ${(splay * 100).toFixed(0)} cm to the side of its foot`);
  assert.ok(deep > -0.012, `${(-deep * 100).toFixed(1)} cm of him under the turf, crouched`);
  assert.ok(dh < 0.11, `crouched, his head is ${(dh * 100).toFixed(0)} cm from yours`);
});

test('on a monitor the run-up takes the hand and the ball in it along; in a headset nothing is moved a second time', { skip }, async () => {
  const { CONFIG } = await load(), { BowlingSession } = await import('../src/game/bowling.js'), { Vec3, Quat } = await import('../src/physics/math.js');
  const pose = { p: new Vec3(0.3, 1.2, -25), q: new Quat(0.1, 0.2, 0.3, 0.9).normalize() }, at = held(CONFIG, pose);
  for (const [xr, menu, want] of [[true, false, 0], [false, false, 0.08], [false, true, 0]]) {
    const seen = {}, S = Object.create(BowlingSession.prototype), mesh = new THREE.Object3D();
    S.rigShift = 0.08; Object.defineProperties(S, { seam: { value: 1 }, bowler: { value: { spinner: false } } });
    S.game = { input: { xr, right: { connected: true, seen: true, gripPose: pose }, headPose: { p: new Vec3(0, 1.7, -25) } }, ui: { menuOpen: menu },
      ballView: { mesh, setFade: (a) => { seen.fade = a; }, setVisible() {}, update: (p) => mesh.position.copy(p) }, playerBowler: { hold: (on) => { seen.held = on; }, seam: (q, x) => { seen.xr = x; } } };
    S.holdBall();
    assert.ok(mesh.position.distanceTo(at.clone().setZ(at.z + want)) < 1e-6, `${xr ? 'headset' : menu ? 'monitor, under a card' : 'monitor'}: drawn ${((mesh.position.z - at.z) * 100).toFixed(1)} cm on from the hand, not ${want * 100}`);
    assert.ok(seen.held === true && seen.xr === xr && seen.fade === 1);
    S.game.input.right.seen = false; S.holdBall(); assert.equal(seen.held, false, 'no controller seen yet: nothing in the hand');
  }
  // (the figure's hand goes along with it)
  const B = await bowler(), v = new THREE.Vector3(); let off = 0;
  bowl(B, bowlTrack({ to: -0.02 }), (e, h) => { off = Math.max(off, h.gripBall(v).distanceTo(held(CONFIG, e.right).add(new THREE.Vector3(0, 0, 0.08)))); }, () => 0.08);
  assert.ok(off < 0.002, `the hand ${(off * 100).toFixed(1)} cm from the ball`);
});

test('a controller the headset loses sight of in the run-up goes on with you, held where it was last', { skip }, async () => {
  const { InputManager, Controller } = await import('../src/xr/input.js'), rig = new THREE.Object3D(), ref = { x: 0.3, y: 1.1, z: -0.4 };
  const slot = (hand) => { const grip = new THREE.Object3D(), ray = new THREE.Object3D(); rig.add(grip, ray); return { grip, ray, source: { handedness: hand } }; };
  const I = Object.create(InputManager.prototype); Object.assign(I, { mode: 'xr', rig, left: new Controller('left'), right: new Controller('right'), slots: [slot('left'), slot('right')] });
  const { Pose } = await import('../src/physics/math.js'); I.headRef = new Pose(); I.headPose = new Pose(); I.headRef.p.set(0, 1.6, 0);
  rig.position.set(0.7, 0, -30); rig.rotation.y = Math.PI;
  const { right: R, left: L } = I; R.connected = L.connected = true; R.tracked = L.tracked = false; L.seen = false;
  R.gripRef.p.set(ref.x, ref.y, ref.z); L.gripPose.p.set(9, 9, 9);
  I.refreshHeadWorld(); const a = vec(R.gripPose.p).sub(vec(I.headPose.p));
  rig.position.z = -22; I.refreshHeadWorld(); const b = vec(R.gripPose.p).sub(vec(I.headPose.p));
  assert.ok(a.distanceTo(b) < 1e-6 && a.length() < 0.8, `8 m on, the hand is ${b.length().toFixed(2)} m from your head`);
  assert.equal(L.gripPose.p.x, 9, 'one that has never been seen is left alone');
});

test('with your own body switched off, the arm you bowl with is all there is of you, and it throws no shadow', { skip }, async () => {
  const { H } = await load(), rig = H.athleteRig(), { ShadowPool } = await import('../src/render/shadows.js'), B = await bowler(), h = B.h;
  const parts = () => { const g = h.mesh.geometry, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, by = new Map(); for (const i of new Set(g.index.array)) { let n = 0; for (let k = 1; k < 4; k++) if (SW.getComponent(i, k) > SW.getComponent(i, n)) n = k; const b = rig.bones[SI.getComponent(i, n)]; by.set(b, (by.get(b) || 0) + 1); } return by; };
  h.setGhost(true, false, true); const arm = parts(); h.setGhost(true, false, false); const all = parts();
  assert.ok([...arm.keys()].every((b) => /R$|chest/.test(b) && !/hip|knee|ankle|toe/.test(b)), `drawn: ${[...arm.keys()]}`);
  assert.ok(arm.get('handR') > 200 && arm.get('handR') === all.get('handR'), 'the whole of the hand');
  assert.ok(all.has('handL') && all.has('ankleR'), 'and with it on, both arms and your legs');
  const set = ShadowPool.set, shadow = []; ShadowPool.set = (slot, x, z, on) => { shadow.push(!!on); };
  try { h.placeShadow(); h.setGhost(true, false, true); h.placeShadow(); } finally { ShadowPool.set = set; }
  assert.deepEqual(shadow, [true, false]);
});

test('the replay has your bowling hand as it was: round the ball, the arms as long, the fingers opening as it goes', { skip }, async () => {
  const { CONFIG } = await load(), B = await bowler(), h = B.h, { Replay } = await import('../src/game/replay.js'), v = new THREE.Vector3();
  const g = { scene: new THREE.Scene(), input: { headPose: { p: new THREE.Vector3(), q: new THREE.Quaternion() }, xr: false }, ballView: { mesh: new THREE.Object3D(), setVisible() {} },
    batMesh: new THREE.Object3D(), stumps: { batting: { pieces: [] }, bowling: { pieces: [] } }, playerBowler: B };
  const R = new Replay(g); h.replayVisible = true;
  const T = bowlTrack(), live = []; let long = 1;
  bowl(B, T, (e) => { R.record(e.t); live.push({ e, ball: h.gripBall(new THREE.Vector3()), grip: h.u.uGrip.value, arms: [...h.arms], elbow: h.worldPos('elbowR', new THREE.Vector3()) }); long = Math.max(long, ...h.arms); });
  assert.ok(R.humans.includes(h) && long > 1.01, 'on the tape, an arm lengthened somewhere');
  B.hold(false); h.setGrip(0); h.setArms(1, 1);
  let off = 0, elbow = 0, n = 0, grip = 0;
  for (const l of live) {
    R.apply(l.e.t); h.update(); n++;
    if (l.e.held) off = Math.max(off, h.gripBall(v).distanceTo(held(CONFIG, l.e.right)));
    elbow = Math.max(elbow, h.worldPos('elbowR', v).distanceTo(l.elbow)); grip = Math.max(grip, Math.abs(h.u.uGrip.value - l.grip));
  }
  assert.ok(n > 200 && off < 0.004, `the ball ${(off * 100).toFixed(2)} cm out of his fingers in the replay`);
  assert.ok(elbow < 0.004 && grip < 0.07, `elbow ${(elbow * 100).toFixed(2)} cm off, fingers ${grip.toFixed(2)}`);
});

test('bowling, batting and running you are the same man, and your runner is himself again by the next ball', { skip }, async () => {
  const { H } = await load(), actors = await import('../src/render/actors.js'), crew = await import('../src/render/crew.js'), scene = new THREE.Scene();
  const me = new actors.BatterActor(scene, { team: 'home', seed: 5, headgear: 'helmet', pads: true, gloves: true }), mine = new H.Humanoid({ team: 'home', seed: 9, headgear: 'bare' });
  const same = (a, b) => ['uSkin', 'uHair', 'uIris', 'uLook2', 'uLook3', 'uBody'].every((k) => JSON.stringify(a.u[k].value) === JSON.stringify(b.u[k].value)) && a.number === b.number && a.name === b.name;
  assert.ok(!same(me.h, mine)); const cap = mine.u.uLook4.value.z; mine.copyLook(me.h); assert.ok(same(me.h, mine), 'skin, hair, face, build, name and number');
  assert.equal(mine.u.uLook4.value.z, cap, 'but what is on his head is his own');
  const g = { playerBody: { actor: me }, batterView: { actor: new actors.BatterActor(scene, { seed: 11 }), shown: false }, nonStrikerView: { actor: new actors.BatterActor(scene, { seed: 23 }) } };
  const C = new crew.BatterCrew(g, scene), run = g.batterView.actor, partner = g.nonStrikerView.actor, P = partner.h.likeness(), Q = run.h.likeness();
  // you hit it and set off: your runner is you; back at your end for the next ball he looks as he did
  C.asYou(run); C.asYou(run); assert.ok(same(run.h, me.h), 'running, you look like you'); g.batterView.shown = true; C.asThemselves(); assert.ok(same(run.h, me.h), 'as long as he is seen');
  g.batterView.shown = false; C.asThemselves(); assert.ok(same(run.h, Q), 'his own look again'); assert.equal(run.was, null);
  // a single: you are at the other end now, and the man there looks as your partner did
  C.asYou(run); g.nonStrikerView.actor = run; g.batterView.actor = partner; C.asThemselves();
  assert.ok(same(run.h, P), 'the man at the other end is your partner'); assert.ok(same(partner.h, Q)); assert.equal(run.was, null);
});
