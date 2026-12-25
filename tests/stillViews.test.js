// The headset's replays (src/game/stillViews.js, replayDirector.js stillRecipe, replay.js sit): one or two places to stand, and while you are
// at one nothing of the view moves but your own head.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STILL, faceFrom, standBy } from '../src/game/stillViews.js';
import { direct, takeOK, segsLength } from '../src/game/replayDirector.js';
import { nearestOnBody } from '../src/game/replayFraming.js';
import { gazeToward, heading, yawOfForward, headForward } from '../src/game/calibration.js';
import { Vec3, Quat, hypot2, hypot3 } from '../src/physics/math.js';
import { T0, PRE, DT, wrap, HITS, shot, person, tapeOf, caughtAt, plan, walk, withMan, BALLS } from './replayTapes.js';
const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
const { Replay, ViewFade } = await import('../src/game/replay.js');
const THREE = await import('three');

const D2R = Math.PI / 180, BAT = { x: -0.4, z: -1.1 };
const bearing = (f, x, z) => Math.abs(wrap(Math.atan2(x - f.x, z - f.z) - f.yaw)) / D2R;
const secsOf = (p, j) => ((j + 1 < p.takes.length ? p.takes[j + 1].i : p.n) - p.takes[j].i) * p.du;

test('every kind of ball: one view or two, each one place and one way round for as long as it is up, none of them a flash', () => {
  for (const [story, tier, pts, extra, people] of BALLS()) {
    const { p, tape } = plan(story, tier, pts, extra, true, people);
    assert.ok(p, `${story}: no replay`);
    assert.ok(p.takes.length <= 2 && p.cuts.length === p.takes.length - 1, `${story}: ${p.takes.length} views, ${p.cuts.length} cuts`);
    assert.ok(p.len <= STILL.budget[tier] + 1e-6, `${story} (${tier}): ${p.len.toFixed(2)} s`);
    assert.ok(Math.abs(segsLength(p.segs) - p.len) < 1e-9, story);
    p.takes.forEach((t, j) => assert.ok(secsOf(p, j) >= (tier === 'routine' ? 1.8 : STILL.least) - 0.03, `${story}: view ${j + 1} up for ${secsOf(p, j).toFixed(2)} s`));
    const F = walk(p, tape);
    for (let i = 1; i < F.length; i++) {
      const a = F[i - 1], b = F[i];
      if (a.shot !== b.shot) continue;
      assert.ok(a.x === b.x && a.y === b.y && a.z === b.z && a.yaw === b.yaw, `${story}: the view moved at ${b.u.toFixed(2)} s`);
      assert.ok(b.t >= a.t - 1e-9, `${story}: back in time within a view`);
    }
    // (a six from one place, all the way into the crowd)
    if (story === 'six') { const l = p.takes.length === 1 && p.end >= tape.crossAt() + 0.2; assert.ok(l, `a six: ${p.takes.length} views, shown to ${(p.end - tape.crossAt()).toFixed(2)} s after it crosses`); }
    if (tier === 'routine') assert.ok(p.takes.length === 1 && p.segs.every((g) => g.rate === 1), `${story}: one view, at real speed`);
  }
});

test('the first view: beside the batter, him in the middle, the bowler letting it go and the ball going away in front of you, nobody and no ball near', () => {
  const seen = { behindBat: 0, frontOn: 0, sideOn: 0 };
  for (const [story, tier, pts, extra, people] of BALLS()) {
    const { p, tape } = plan(story, tier, pts, extra, true, people), sh = p.shots[p.takes[0].shot], F = walk(p, tape).filter((f) => f.shot === p.takes[0].shot);
    seen[sh.canon]++;
    const d = hypot2(sh.pos.x - BAT.x, sh.pos.z - BAT.z);
    assert.ok(d >= Math.min(...STILL.far) - 0.1 && d <= Math.max(...STILL.far) + 0.1, `${story}: ${d.toFixed(1)} m from the batter`);
    assert.ok(Math.abs(sh.pos.x) >= 1.9 || sh.pos.z > 2.4, `${story}: on the pitch (${sh.pos.x.toFixed(1)}, ${sh.pos.z.toFixed(1)})`);
    assert.ok(bearing(F[0], BAT.x, BAT.z) <= STILL.off + 0.1, `${story}: the batter ${bearing(F[0], BAT.x, BAT.z).toFixed(0)} degrees off the middle`);
    // from before it is let go, slowed as it reaches him
    assert.ok(F[0].t <= T0 - 0.3, `${story}: starts ${(T0 - F[0].t).toFixed(2)} s before the ball is let go`);
    if (tier !== 'routine') assert.ok(F.some((f) => Math.abs(f.t - p.takes[0].key) < 0.02 && f.rate < 0.6), `${story}: not slowed as it reaches him`);
    for (const b of tape.bodies(0)) { const q = nearestOnBody(sh.pos, b); assert.ok(hypot3(q.x - sh.pos.x, q.y - sh.pos.y, q.z - sh.pos.z) >= 1.2, `${story}: a man in your face`); }
    for (const f of F) assert.ok(hypot3(f.bx - f.x, f.by - f.y, f.bz - f.z) >= STILL.ball - 0.25, `${story}: the ball ${hypot3(f.bx - f.x, f.by - f.y, f.bz - f.z).toFixed(1)} m from you`);
    // a ball that is hit goes on in front of you
    if (extra && extra.noHit) continue;
    const after = F.filter((f) => f.t > T0 + 0.6 && f.t < T0 + 1.9), out = after.filter((f) => bearing(f, f.bx, f.bz) > STILL.seen);
    assert.ok(out.length <= after.length * 0.12, `${story}: the hit ball out of the picture ${(100 * out.length / after.length).toFixed(0)}% of the time`);
  }
  assert.ok(seen.behindBat >= 8 && seen.frontOn >= 4, JSON.stringify(seen));
});

test('the second: in place a second before what it is about, that near its middle, from well round the other side for one at the stumps', () => {
  const kinds = { bowled: 'by', lbw: 'by', appeal: 'by', caught: 'catch', dropped: 'catch', dive: 'catch', runout: 'square', stumped: 'square', four: 'rope' }, got = new Set();
  for (const [story, tier, pts, extra, people] of BALLS()) {
    const { p, tape } = plan(story, tier, pts, extra, true, people);
    if (!p.takes[1]) { assert.ok(!['bowled', 'lbw', 'appeal', 'dropped', 'dive', 'runout', 'stumped'].includes(story), `${story}: no second view (${p.leftOut})`); continue; }
    const one = p.shots[p.takes[0].shot], sh = p.shots[p.takes[1].shot], F = walk(p, tape).filter((f) => f.shot === p.takes[1].shot), key = p.takes[1].key;
    assert.ok(takeOK(p, 1, tape).ok, `${story}: ${takeOK(p, 1, tape).why}`);
    got.add(story);
    const want = kinds[story], is = sh.kind === 'by' ? 'by' : sh.canon;
    if (want) assert.ok(is === want, `${story}: the second view ${is}`);
    if (sh.kind === 'by') { const r = Math.abs(wrap(Math.atan2(sh.pos.x - BAT.x, sh.pos.z - BAT.z) - Math.atan2(one.pos.x - BAT.x, one.pos.z - BAT.z))) / D2R; assert.ok(r >= 85, `${story}: only ${r.toFixed(0)} degrees round from the first`); }
    assert.ok(key - F[0].t >= 0.9, `${story}: in place only ${(key - F[0].t).toFixed(2)} s before it`);
    assert.ok(F.some((f) => Math.abs(f.t - key) < 0.02 && f.rate < 0.6), `${story}: not slowed`);
    const at = sh.kind === 'by' || sh.kind === 'crease' || sh.kind === 'catch' ? sh.face : sh.subj;
    assert.ok(bearing(F[0], at.x, at.z) <= 20, `${story}: what it is about ${bearing(F[0], at.x, at.z).toFixed(0)} degrees off the middle`);
  }
  for (const k of ['bowled', 'lbw', 'caught', 'dropped', 'dive', 'runout', 'stumped', 'four']) assert.ok(got.has(k), `${k}: never a second view`);
});

test('a catch at full length: he is in the picture as he runs to it, as he has it and where he slides to after it, and never comes running by you', () => {
  let n = 0, left = 0, seen = 0, all = 0;
  for (const [v, at] of [[[9, 17, -14], 3.1], [[-14, 15, 6], 2.7], [[3, 19, -20], 3.5], [[-16, 14, -12], 2.6], [[13, 9, -3], 1.6]]) for (let a = 0; a < 360; a += 45) {
    const { pts, catcher } = caughtAt(v, at), ux = Math.sin(a * D2R), uz = Math.cos(a * D2R), tc = T0 + 0.6 + at;
    // (seven metres a second to it, a dive the last half second, and three metres along the grass)
    const where = (t) => { const s = t - tc, d = s < 0 ? s * 7 : s < 1 ? 5.4 * s - 2.7 * s * s : 2.7; return { x: catcher.x + ux * d, z: catcher.z + uz * d }; };
    const tape = tapeOf(pts), men = tape.bodies(0), body = (t) => { const w = where(t); return { k: 3, a: { x: w.x, y: 1.6, z: w.z }, b: { x: w.x, y: 0.9, z: w.z }, c: { x: w.x, y: 0.05, z: w.z } }; };
    tape.bodies = (t) => [...men.map((b) => ({ k: b.k, a: { ...b.a }, b: { ...b.b }, c: { ...b.c } })), body(t)];
    const fig = tape.figure; tape.figure = (k, t, o) => { if (k !== 3) return fig(k, t, o); const w = where(t); o.x = w.x; o.y = 0; o.z = w.z; return true; };
    const p = direct({ story: 'caught', tier: 'wicket', m: { release: T0, arrive: T0 + 0.6, hit: T0 + 0.6, cross: null, caught: tc, dead: tc }, tape, xr: true });
    n++;
    if (p.takes.length < 2) { left++; continue; }
    const F = walk(p, tape).filter((f) => f.shot === p.takes[1].shot);
    let run = 0, out = 0;
    for (const f of F) {
      const w = where(f.t), off = bearing(f, w.x, w.z);
      assert.ok(hypot2(w.x - f.x, w.z - f.z) > 2, `${v} ${a}: ${hypot2(w.x - f.x, w.z - f.z).toFixed(1)} m from you`);
      if (f.t >= tc) assert.ok(off < 24, `${v} ${a}: ${off.toFixed(0)} degrees off the middle ${(f.t - tc).toFixed(2)} s after it`);
      else { run++; if (off > STILL.seen) out++; }
    }
    all += run; seen += run - out;
  }
  assert.ok(left <= n * 0.05, `${left} of ${n} without it`);
  assert.ok(seen > all * 0.9, `on the way to it in the picture ${(100 * seen / all).toFixed(0)}% of the time`);
});

test('faceFrom: everything in view where it can be, what matters most never further off the middle than told; standBy goes nowhere near a keeper up at the stumps', () => {
  const c = { x: 3, z: 4 }, S = [{ x: 0, z: -20 }, { x: -0.4, z: -1.1 }, { x: 8, z: -20 }], mid = Math.atan2(BAT.x - c.x, BAT.z - c.z), f = faceFrom(c, S, mid);
  assert.ok(Math.abs(wrap(f.yaw - mid)) <= STILL.off * D2R + 1e-9);
  for (const p of S) assert.ok(Math.abs(wrap(Math.atan2(p.x - c.x, p.z - c.z) - f.yaw)) < STILL.seen * D2R);
  // all of it on one side: turned that way as far as it may, no further
  const g = faceFrom(c, [{ x: 40, z: -10 }], mid);
  assert.ok(Math.abs(Math.abs(wrap(g.yaw - mid)) - STILL.off * D2R) < 1e-9);
  const tape = tapeOf(shot(HITS.push), [person(BAT.x, BAT.z), person(0.4, -21.6), person(0.3, 1.3)]), it = standBy(tape, { P: BAT, key: T0 + 0.6, from: T0 - 0.5, to: T0 + 1.6, release: T0 });
  let r = it.next(), steps = 1; while (!r.done) { r = it.next(); steps++; }
  assert.ok(steps > 4, 'a few spots a frame');
  assert.ok(hypot2(r.value.pos.x - 0.3, r.value.pos.z - 1.3) > 2, `${r.value.pos.x.toFixed(1)}, ${r.value.pos.z.toFixed(1)}`);
});

const yawQ = (a, pitch = 0) => new Quat().setFromAxisAngle(new Vec3(0, 1, 0), a).multiply(new Quat().setFromAxisAngle(new Vec3(1, 0, 0), pitch));
test('gazeToward: the way you look, brought round toward the pitch by so much at most, chin up or down', () => {
  const fwd = new Vec3(0, 0, -1), most = 15 * D2R;
  for (const pitch of [0, -1.2, 0.9]) for (const [look, want] of [[0, 0], [0.2, 0], [-0.25, 0], [1.2, 1.2 - most], [-2.9, -2.9 + most]]) {
    assert.ok(Math.abs(wrap(yawOfForward(gazeToward(yawQ(look, pitch), fwd, most)) - want)) < 1e-6, `looking ${look} (chin ${pitch})`);
  }
  assert.ok(Math.abs(yawOfForward(gazeToward(yawQ(0.7), null, most)) - 0.7) < 1e-9, 'the pitch has no direction in your room yet');
  assert.ok(Math.abs(yawOfForward(heading(yawQ(0.7, -1.5))) - 0.7) < 1e-6 && Math.abs(yawOfForward(headForward(yawQ(0.7))) - 0.7) < 1e-9);
});

// The replay player's headset half with a rig and a head: put where the view is in the dark, then left alone.
function seated(look, forward, y = 1.62) {
  const R = Object.create(Replay.prototype), rig = new THREE.Object3D();
  const head = { p: new Vec3(0.4, y, -0.3), q: yawQ(look, -0.2) };
  Object.assign(R, { g: { input: { xr: {}, headRef: head, refreshHeadWorld() {} }, rig, roomForward: forward, settings: {}, ballView: { mesh: { position: new THREE.Vector3() }, visible: true } }, path: { shots: [] }, active: true, marks: {} });
  const world = (p) => { rig.updateMatrixWorld(true); return new THREE.Vector3(p.x, p.y, p.z).applyMatrix4(rig.matrixWorld); };
  return { R, rig, head, world };
}
test('put where the view is (sit): your head over the place, what it shows in front of the way you look; then your head may do as it likes and the view stays', () => {
  const { p } = plan('bowled', 'wicket', shot(null), { noHit: true, wicket: T0 + 0.62 }, true);
  for (const [look, y] of [[0.1, 1.62], [1.4, 1.62], [-2.5, 1.2]]) {
    const { R, rig, head, world } = seated(look, new Vec3(0, 0, -1), y);
    R.path = p; R.u = 0; R.nextCut = 0; R.rt = p.T[0]; R.clip = { release: T0, start: p.start, end: p.end };
    // (planAt writes the module's own camera: through play's own road)
    R.apply = () => {}; R.stepJob = () => {}; R.strap = () => {}; R.findBall = () => {}; R.fade = new ViewFade(new THREE.Scene());
    R.g.ui = { menuOpen: false }; R.skipButton = () => ({ down: false }); R.g.input.desktop = { took: () => false }; R.stop = () => { R.active = false; };
    R.at = { x: 0, y: 0, z: 0, yaw: 0 };
    let seats = 0; const sit = R.sit; R.sit = function () { seats++; return sit.call(this); };
    R.moveCamera = Replay.prototype.moveCamera;
    R.play(1 / 72); R.sit(); R.moveCamera(0);
    const pose = () => [rig.position.x, rig.position.y, rig.position.z, rig.rotation.y], sh = p.shots[p.takes[0].shot];
    let W = world(head.p);
    assert.ok(hypot2(W.x - sh.pos.x, W.z - sh.pos.z) < 1e-6, 'your head over the place');
    assert.ok(Math.abs(W.y - Math.max(y, STILL.low)) < 1e-6, `eyes at ${W.y.toFixed(2)} m`);
    const mid = Math.abs(wrap(Math.atan2(Math.sin(sh.aim), Math.cos(sh.aim)) - Math.atan2(-Math.sin(rig.rotation.y + look), -Math.cos(rig.rotation.y + look)))) / D2R;
    assert.ok(mid <= STILL.gaze + 0.01, `the middle of the view ${mid.toFixed(1)} degrees from the way you look`);
    // your head moves and turns: nothing else does, until the cut; and there it is put right again, for where your head is then
    let was = pose(), n = 0; seats = 0;
    while (R.active && n++ < 1000) {
      const cut = R.nextCut;
      head.p.x = 0.4 + Math.sin(n / 9) * 0.3; head.p.y = y + Math.sin(n / 7) * 0.1; head.q.copy(yawQ(look + Math.sin(n / 11) * 0.6, -0.3));
      R.play(1 / 72);
      if (R.nextCut !== cut) { was = pose(); W = world(head.p); const s2 = p.shots[p.takes[1].shot]; assert.ok(hypot2(W.x - s2.pos.x, W.z - s2.pos.z) < 1e-6, 'over the second place'); assert.ok(R.fade.level > 0.99, 'moved in the dark'); }
      if (R.active) assert.deepEqual(pose(), was, `the view moved at frame ${n}`);
      R.fade.update(null, 1 / 72);
    }
    assert.equal(seats, p.cuts.length, 'only at the cut');
  }
});

test('the view goes down to dark before you are put anywhere: a replay in the headset waits for it (play moving on: at once)', () => {
  const R = Object.create(Replay.prototype), scene = new THREE.Scene();
  let started = 0;
  Object.assign(R, { g: { input: { xr: {} }, renderer: null }, fade: new ViewFade(scene), job0: { plan: {} }, start() { started++; } });
  assert.equal(R.ready(), false); assert.ok(R.fade.fadingOut && R.going);
  let n = 0; while (!started && n++ < 60) { R.fade.update(null, 1 / 72); R.ready(); }
  assert.ok(started === 1 && R.fade.dark && n / 72 >= STILL.fade.out - 0.02 && n / 72 < STILL.fade.out + 0.05, `started after ${(n / 72).toFixed(2)} s`);
  R.job0 = { plan: {} }; R.fade.cut(0.1);
  assert.equal(R.ready(true), true, 'the next ball is about to start: no waiting');
  assert.ok(STILL.fade.out >= 0.12 && STILL.fade.in >= 0.2 && STILL.fade.cutOut >= 0.12 && STILL.fade.cutIn >= 0.2, 'a blink, not a flash');
});
