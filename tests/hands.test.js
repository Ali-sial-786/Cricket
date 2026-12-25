// Left-handed play (game/hands.js, render/mirror.js): the game stays a right-hander's and is played in a mirror. What comes
// in from your hands and head is reflected, what you see is reflected back, and what has a right way round (words, letters)
// is told round once.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => null, style: {} }) };
const H = await import('../src/game/hands.js');
const { MIRROR, setMirror, onMirror, mirroredAt, mirrorPose, mirrorSpin, mirrorMatrix, other, said } = H;
const M = await import('../src/render/mirror.js');
const { Vec3, Quat } = await import('../src/physics/math.js');
const near = (a, b, e = 1e-9, what = '') => assert.ok(Math.abs(a - b) <= e, `${what} ${a} != ${b}`);
const inMirror = (fn) => { setMirror(true); try { return fn(); } finally { setMirror(false); } };
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
const quat = () => new THREE.Quaternion(rnd(), rnd(), rnd(), rnd()).normalize();

test('a pose reflected: a point on it is where its reflection is; a turn goes the other way round; twice is where it was', () => {
  for (let i = 0; i < 50; i++) {
    const p = new THREE.Vector3(rnd(), rnd(), rnd()), q = quat(), a = new THREE.Vector3(rnd(), rnd(), rnd());
    const P = { x: p.x, y: p.y, z: p.z }, Q = { x: q.x, y: q.y, z: q.z, w: q.w };
    mirrorPose(P, Q);
    const was = a.clone().applyQuaternion(q).add(p);
    const is = new THREE.Vector3(-a.x, a.y, a.z).applyQuaternion(new THREE.Quaternion(Q.x, Q.y, Q.z, Q.w)).add(P);
    near(is.x, -was.x); near(is.y, was.y); near(is.z, was.z);
    // the speed of that point, from the angular velocity
    const w = new THREE.Vector3(rnd(), rnd(), rnd()), W = { x: w.x, y: w.y, z: w.z }; mirrorSpin(W);
    const v = w.clone().cross(a), u = new THREE.Vector3(W.x, W.y, W.z).cross(new THREE.Vector3(-a.x, a.y, a.z));
    near(u.x, -v.x); near(u.y, v.y); near(u.z, v.z);
    // the same as a 4 x 4
    const m = new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)), F = new THREE.Matrix4().makeScale(-1, 1, 1);
    const want = F.clone().multiply(m).multiply(F); mirrorMatrix(m.elements);
    for (let k = 0; k < 16; k++) near(m.elements[k], want.elements[k]);
    mirrorPose(P, Q);
    for (const k of 'xyz') { near(P[k], p[k]); near(Q[k], q[k]); }
  }
});

test('told once each time it changes, and what comes later than that is told at once', () => {
  const heard = []; onMirror((on) => heard.push(on));
  assert.deepEqual(heard, []);
  assert.equal(setMirror(false), false); assert.deepEqual(heard, []);
  assert.equal(setMirror(true), true); assert.equal(setMirror(true), false); assert.deepEqual(heard, [true]);
  const late = []; onMirror((on) => late.push(on)); assert.deepEqual(late, [true]);
  assert.equal(setMirror(false), true); assert.deepEqual(heard, [true, false]); assert.deepEqual(late, [true, false]);
});

test('the bat and the ball have each their own hand', () => {
  const s = { batHand: 'left', bowlArm: 'right' };
  assert.equal(mirroredAt(s, 'batting'), true); assert.equal(mirroredAt(s, 'bowling'), false);
  assert.equal(mirroredAt({}, 'batting'), false); assert.equal(mirroredAt({}, 'bowling'), false);      // (settings from before there was a choice)
});

test('hands, sticks and buttons are named for the hand you play with, and only then', () => {
  const t = 'Hold the right trigger (or left grip): A runs, B turns them back; X / Y on the LEFT hand, L and R';
  assert.equal(said(t), t); assert.equal(other('left'), 'left');
  const back = 'Hold the left trigger (or right grip): X runs, Y turns them back; A / B on the RIGHT hand, R and L';
  assert.equal(said(t, true), back); assert.equal(said(said(t, true), true), t);
  assert.equal(said('A brighter copyright, all upright: BATS, XR', true), 'X brighter copyright, all upright: BATS, XR');   // (whole words)
  inMirror(() => { assert.equal(said('left stick'), 'right stick'); assert.equal(other('A'), 'X'); assert.equal(other('bat'), 'bat'); assert.equal(said(''), ''); });
});

// ---- what you see
const project = (cam, p) => new THREE.Vector4(p.x, p.y, p.z, 1).applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
const ndc = (cam, p) => { const v = project(cam, p); return [v.x / v.w, v.y / v.w, v.z / v.w]; };

test('a monitor shows the ground left for right, and everything else as it was', () => {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 700);
  const told = {}, renderer = { xr: { isPresenting: false, updateCamera() {}, getCamera: () => ({ cameras: [] }) }, state: { setMaterial(m, cw) { told.last = cw; } } };
  cam.position.set(0.7, 3.3, 7.2); cam.lookAt(0, 0.9, -12); cam.updateMatrixWorld(true);
  M.mirrorView(renderer, scene, cam); cam.updateProjectionMatrix();
  const pts = Array.from({ length: 20 }, () => new THREE.Vector3(8 * rnd(), 2 + 2 * rnd(), -12 + 8 * rnd())), was = pts.map((p) => ndc(cam, p));
  const proj = cam.projectionMatrix.toArray();
  inMirror(() => pts.forEach((p, i) => { const n = ndc(cam, p); near(n[0], -was[i][0]); near(n[1], was[i][1]); near(n[2], was[i][2]); }));
  assert.deepEqual(cam.projectionMatrix.toArray(), proj);
  // which side of a triangle is drawn changes with it, for the ground only (not for a flat pass over the finished picture)
  const S = renderer.state;
  inMirror(() => {
    scene.onBeforeRender(); S.setMaterial({}, false); assert.equal(told.last, true); S.setMaterial({}, true); assert.equal(told.last, false);
    scene.onAfterRender(); S.setMaterial({}, false); assert.equal(told.last, false);
  });
  scene.onBeforeRender(); S.setMaterial({}, true); assert.equal(told.last, true); scene.onAfterRender();
});

test('in the headset each eye sees what an eye there would see of the reflected ground: the right depth, not its opposite', () => {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(70, 1, 0.05, 700), rig = new THREE.Group();
  rig.position.set(-0.4, 0, -1.05); rig.rotation.y = 0.12; rig.add(cam); scene.add(rig); scene.updateMatrixWorld(true);
  // an eye as a headset gives it: its own off-centre picture, its place in your room (as three.js keeps it: cam.matrix)
  const eye = (x) => { const c = new THREE.PerspectiveCamera(); c.projectionMatrix.makePerspective(-0.09 - x, 0.09 - x, 0.1, -0.1, 0.05, 700); c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); c.x0 = x; return c; };
  const X = new THREE.PerspectiveCamera(); X.cameras = [eye(-0.0315), eye(0.0315)];
  const head = new THREE.Matrix4().compose(new THREE.Vector3(0.06, 1.62, 0.03), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, 0.3, 0.05)), new THREE.Vector3(1, 1, 1));
  const renderer = {
    xr: {
      isPresenting: true, getCamera: () => X,
      updateCamera() {
        for (const c of X.cameras) { c.matrix.copy(head).multiply(new THREE.Matrix4().makeTranslation(c.x0, 0, 0)); c.matrixWorld.multiplyMatrices(rig.matrixWorld, c.matrix); c.matrixWorldInverse.copy(c.matrixWorld).invert(); }
        X.matrixWorld.multiplyMatrices(rig.matrixWorld, head); X.projectionMatrix.copy(X.cameras[0].projectionMatrix);
      },
    },
    state: { setMaterial() {} },
  };
  M.mirrorView(renderer, scene, cam);
  const F = rig.matrixWorld.clone().multiply(new THREE.Matrix4().makeScale(-1, 1, 1)).multiply(rig.matrixWorld.clone().invert());      // (the mirror: the middle of your room, as the rig carries it)
  const pts = Array.from({ length: 20 }, () => new THREE.Vector3(3 * rnd(), 1 + rnd(), -8 + 5 * rnd()));
  renderer.xr.updateCamera(cam);
  const want = X.cameras.map((c) => pts.map((p) => ndc(c, p.clone().applyMatrix4(F))));
  inMirror(() => {
    renderer.xr.updateCamera(cam); renderer.xr.updateCamera(cam);              // (every frame anew, from the headset's own numbers)
    X.cameras.forEach((c, k) => pts.forEach((p, i) => { const n = ndc(c, p); for (let j = 0; j < 3; j++) near(n[j], want[k][i][j], 1e-6); }));
    const off = new THREE.Vector3().setFromMatrixPosition(X.cameras[1].matrixWorld).sub(new THREE.Vector3().setFromMatrixPosition(X.cameras[0].matrixWorld));
    near(off.length(), 0.063, 1e-6);
  });
  renderer.xr.updateCamera(cam);
  X.cameras.forEach((c) => assert.ok(c.projectionMatrix.elements[0] > 0));
});

test('a panel\'s picture is turned back on its plane, and the pointer still hits what it looks at', () => {
  const g = M.flipPlane(new THREE.PlaneGeometry(1, 1)), was = Array.from(g.attributes.uv.array);
  inMirror(() => {
    for (let i = 0; i < 4; i++) near(g.attributes.uv.getX(i), 1 - was[2 * i]);
    const hit = new THREE.Raycaster(new THREE.Vector3(0.3, 0.1, 1), new THREE.Vector3(0, 0, -1)).intersectObject(new THREE.Mesh(g))[0];
    near(hit.uv.x, 0.2, 1e-6);                 // (0.3 to the right in the game is 0.3 to the left of what you see: 0.2 across the picture)
  });
  assert.deepEqual(Array.from(g.attributes.uv.array), was);
});

test('lettering painted into textures: one picture a frame is turned, none twice, none that has been turned back', () => {
  const T = Array.from({ length: 3 }, () => M.flipAreas(new THREE.Texture({}), [])), v0 = T.map((t) => t.version);
  const seen = () => T.map((t, i) => t.version - v0[i]);
  setMirror(true); assert.deepEqual(seen(), [0, 0, 0]);
  M.turnPicture(); assert.deepEqual(seen(), [1, 0, 0]); M.turnPicture(); assert.deepEqual(seen(), [1, 1, 0]);
  assert.deepEqual(T.map(M.turnedOver), [true, true, false]);
  setMirror(false); while (M.turnPicture());
  assert.deepEqual(seen(), [2, 2, 0]);
  const late = inMirror(() => M.flipAreas(new THREE.Texture({}), []));
  assert.equal(M.turnedOver(late), true); while (M.turnPicture()); assert.equal(M.turnedOver(late), false);
});

test('...and the view stays black for them all, whatever else brings it in meanwhile, then comes in once', async () => {
  const { ViewFade } = await import('../src/game/replay.js'), f = new ViewFade(new THREE.Scene()), T = Array.from({ length: 4 }, () => M.flipAreas(new THREE.Texture({}), []));
  setMirror(true); const n = M.picturesToTurn(); assert.ok(n >= T.length);
  f.cut(0.4, n + 1); const level = [];
  for (let i = 0; i < 60; i++) { M.turnPicture(); if (i === 2) f.cut(0.5); level.push(f.level); f.update(null, 1 / 72); }          // (a scene begins two frames on)
  assert.equal(M.picturesToTurn(), 0);
  assert.ok(level.slice(0, n + 1).every((v) => v === 1), 'black until the last is turned');
  for (let i = n + 1; i < level.length; i++) assert.ok(level[i] <= level[i - 1], `it came in and went dark again at ${i}`);
  assert.equal(level[59], 0);
  setMirror(false); while (M.turnPicture());
});

// ---- who bowls what
const { AIBowler, spinName, calledAs, releaseX } = await import('../src/game/aiBowler.js');
const { TEAMS } = await import('../src/game/teams.js');
const MATH = await import('../src/physics/math.js');
const { playerBowler, ballName, ballCalled, PLAYER_BOWLER_ORDER } = await import('../src/game/bowlerTypes.js');

test('the machine\'s spin is called by how it turns to you', () => {
  assert.equal(spinName('off'), 'off'); assert.equal(spinName('leg'), 'leg');
  inMirror(() => { assert.equal(spinName('off'), 'leg'); assert.equal(spinName('leg'), 'off'); assert.equal(spinName('none'), 'none'); });
});

test('the bowlers a left-hander meets bowl with their own arm, and by their own names for it', () => {
  const { makeRng } = MATH, seen = new Set();
  for (const T of Object.values(TEAMS)) {
    const bowl = (type) => { const B = new AIBowler('hard', makeRng(3), T), man = B.attack.find((b) => b.type === type); B.bowlerForOver = () => man; return { man, balls: Array.from({ length: 60 }, () => B.next(null)) }; };
    for (const type of new Set(new AIBowler('hard', makeRng(3), T).attack.map((b) => b.type))) {
      seen.add(type);
      const R = bowl(type), L = inMirror(() => bowl(type)), arm = R.man.arm || 'right';
      // (in the mirror the arm he really bowls with is the other one: so what you see is a man bowling with his own)
      assert.ok(R.balls.every((b) => b.arm === arm), type); assert.ok(L.balls.every((b) => b.arm === (arm === 'left' ? 'right' : 'left')), type);
      assert.equal(L.balls[0].bowler, R.balls[0].bowler); assert.equal(L.balls[0].bowlerLabel, R.balls[0].bowlerLabel);
      assert.ok(Math.sign(releaseX(L.balls[0])) * Math.sign(releaseX({ ...R.balls[0], release: L.balls[0].release })) < 0);
      // the stock ball turns the way it does for him: an off-break away from a left-hander, a leg-break and a left-armer's in
      const stock = (balls, name) => new Set(balls.filter((b) => b.name === name).map((b) => b.spinType));
      if (type === 'offspin') { assert.deepEqual([...stock(R.balls, 'off-break')], ['off']); assert.deepEqual([...stock(L.balls, 'off-break')], ['leg']); }
      if (type === 'legspin') { assert.deepEqual([...stock(R.balls, 'leg-break')], ['leg']); assert.deepEqual([...stock(L.balls, 'leg-break')], ['off']); }
      if (type === 'leftspin') { assert.deepEqual([...stock(R.balls, 'turning away')], ['leg']); assert.deepEqual([...stock(L.balls, 'turning in')], ['off']); assert.ok(!L.balls.some((b) => /away|off-break/.test(b.name))); }
    }
  }
  for (const t of ['fast', 'offspin', 'legspin', 'leftfast', 'leftspin']) assert.ok(seen.has(t), t);
});

test('bowling with the left arm: the same balls under a left-armer\'s names', () => {
  for (const k of PLAYER_BOWLER_ORDER) {
    const R = playerBowler(k, false), L = playerBowler(k, true);
    assert.deepEqual(L.deliveryList.map((d) => d.key), R.deliveryList.map((d) => d.key));
    assert.deepEqual([L.pace, L.stockKmh, L.maxLength, L.key], [R.pace, R.stockKmh, R.maxLength, R.key]);
  }
  assert.equal(playerBowler('offspin', true).label, 'Finger spin'); assert.equal(playerBowler('legspin', true).label, 'Wrist spin');
  assert.ok(!/break/i.test(playerBowler('offspin', true).deliveries + playerBowler('legspin', true).deliveries));      // (no off-break or leg-break from the left arm)
  assert.equal(ballName('off-break'), 'off-break');
  inMirror(() => { assert.equal(ballName('off-break'), 'stock ball'); assert.equal(ballName('googly'), 'googly'); assert.equal(ballCalled('leg-break'), 'left_spin'); assert.equal(playerBowler('offspin').label, 'Finger spin'); });
});

test('the commentator\'s name for a ball follows the bowler\'s arm and your hand', () => {
  const ball = (bowlerType, spinType, name = 'x') => calledAs({ bowlerType, spinType, name });
  assert.equal(ball('offspin', 'off'), 'off_spin'); assert.equal(ball('leftspin', 'leg'), 'left_spin'); assert.equal(ball(undefined, 'off'), 'off_spin');
  inMirror(() => {
    assert.equal(ball('offspin', 'leg'), 'off_away'); assert.equal(ball('legspin', 'off'), 'leg_in'); assert.equal(ball('leftspin', 'off'), 'left_in');
    assert.equal(ball(undefined, 'off'), 'leg_in');              // (the machine's: what turns in to you is a leg-break now)
    assert.equal(ball('legspin', 'leg', 'googly'), 'googly');
  });
});

// ---- the pictures with a left and a right
const { hotspotLayout } = await import('../src/render/hotspot.js');
const { cameraView, project: snick } = await import('../src/render/snicko.js');
const { drawWheel } = await import('../src/ui/broadcast.js');
const { inMirror: areaAcross, edgeDistance } = await import('../src/xr/playArea.js');

test('Hot Spot and the edge detector draw a left-hander', () => {
  const rect = { x: 0, y: 0, w: 900, h: 480 }, marks = [{ on: 'pad', leg: 'front', v: 0.5, u: 1, size: 0.5, heat: 1 }];
  const R = hotspotLayout(rect, { marks, left: false }), L = hotspotLayout(rect, { marks, left: true }), mid = R.main.x + R.main.w / 2;
  R.pads.forEach((p, i) => near(L.pads[i].x - mid, mid - p.x, 1e-6)); near(L.bat.cx - mid, mid - R.bat.cx, 1e-6);
  R.spots.forEach((s, i) => { const m = s.view === 'main' ? mid : R.zoom.x + R.zoom.w / 2; near(L.spots[i].x - m, m - s.x, 1e-6); near(L.spots[i].y, s.y, 1e-6); });
  const cam = { x: 0, y: 0, w: 600, h: 400 }, at = () => snick(cameraView(null, { tc: 0 }, cam), 0.3, 0.5, -1);
  const a = at(), b = inMirror(at); near(a[0] - 300, 300 - b[0], 1e-6); near(a[1], b[1], 1e-6);
});

test('the wagon wheel of a left-hander\'s innings: the off side on the left', () => {
  const draw = (left) => { const pts = []; const g = new Proxy({}, { get: (o, k) => (k === 'lineTo' ? (x, y) => pts.push([x, y]) : k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } }); drawWheel(g, 100, 100, 80, [{ a: 0.7, runs: 4, boundary: 4 }, { a: -1.9, runs: 1 }], left); return pts; };
  const R = draw(false), L = draw(true);
  assert.equal(R.length, 2); R.forEach(([x, y], i) => { near(L[i][0] - 100, 100 - x, 1e-9); near(L[i][1], y, 1e-9); });
});

test('your play area is on the side of the ground you see it on', () => {
  const A = { poly: [{ x: -1, z: -1 }, { x: 2, z: -1 }, { x: 2, z: 1 }, { x: -1, z: 1 }], spot: { x: 0.5, z: 0, r: 1 } }, B = areaAcross(A);
  assert.equal(areaAcross(A), B); assert.equal(areaAcross(null), null);
  assert.deepEqual(B.poly[1], { x: -2, z: -1 }); assert.equal(B.spot.x, -0.5); assert.equal(B.spot.r, 1);
  for (const [x, z] of [[0, 0], [1.4, 0.5], [-0.7, -0.6]]) near(edgeDistance(B.poly, -x, z), edgeDistance(A.poly, x, z), 1e-9);
});
