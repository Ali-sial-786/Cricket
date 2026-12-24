// Every batting stroke, on the AI striker and on your own figure (headset, sweep button, mouse), kept to what the coaching footage
// shows and a body can do: the bat stays out of him, he never turns past facing the bowler, his gloves stay on the handle, no
// joint flips, and the bat drawn is where the ball is met. tools/strokes measures the same things and prints them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SHOTS, shotTrack, gloveError } from './battingTracks.js';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';
const DEG = 180 / Math.PI, V = () => new THREE.Vector3();
const at = (h, j) => h.worldPos(j, V());
const LIMBS = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'elbowL', 'handL', 'shoulderR', 'elbowR', 'handR', 'hipL', 'kneeL', 'hipR', 'kneeR'];

let M = null;
async function load() {
  if (M) return M;
  const lib = await import('../tools/strokes/lib.mjs'), own = await import('../tools/strokes/own.mjs');
  M = { ...await lib.load(), lib, own, PlayerBodyView: (await import('../src/render/playerBody.js')).PlayerBodyView };
  M.geom = new M.AIBatter().geom;
  return M;
}

// What must hold of the AI striker in every frame, in order: keeps(what)({ h, bat, view, geom, d }) (d: s from contact).
function keeps(m, what) {
  const { lib } = m;
  let prev = null;
  return ({ h, bat, view, geom, d, moving = true }) => {
    const D = lib.depths(m, h, bat, geom), worst = Object.entries(D).sort((a, b) => b[1] - a[1])[0];
    assert.ok(worst[1] < 0.025, `${what}: the bat is ${(worst[1] * 100).toFixed(1)} cm into his ${worst[0]} ${d.toFixed(2)} s from contact`);
    const chest = lib.facing(m, h, 'chest'), hips = lib.facing(m, h, 'hips');
    assert.ok(chest > -50 && chest < 95 && hips > -25 && hips < 85, `${what}: chest ${chest.toFixed(0)}, hips ${hips.toFixed(0)} deg round ${d.toFixed(2)} s from contact`);
    assert.ok((view.actor.gripErr || 0) < 0.01, `${what}: a glove ${(view.actor.gripErr * 100).toFixed(1)} cm off the handle`);
    const now = { q: LIMBS.map((j) => h.bones[j].quaternion.clone()), hd: at(h, 'head') };
    if (prev && moving) {
      now.q.forEach((q, k) => { const a = q.angleTo(prev.q[k]) * DEG; assert.ok(a < 50, `${what}: ${LIMBS[k]} turns ${a.toFixed(0)} deg in a frame ${d.toFixed(2)} s from contact`); });
      const s = now.hd.distanceTo(prev.hd); assert.ok(s < 0.11, `${what}: his head goes ${(s * 100).toFixed(0)} cm in a frame ${d.toFixed(2)} s from contact`);
    }
    prev = now;
  };
}

test('the AI striker, every stroke: the bat clear of his body, chest never past the bowler, gloves on, no flips, the ball met by the bat you see', { skip }, async () => {
  const m = await load();
  for (const [name, list] of Object.entries(JSON.parse(fs.readFileSync(new URL('../tools/strokes/cases.json', import.meta.url))))) {
    for (const [n, c] of list.entries()) {
      const what = `${name} ${n}`, check = keeps(m, what);
      let met = 0;
      m.lib.play(m, c, ({ t, d, i, view, h, bat, ai, hit }) => {
        check({ h, bat, view, geom: ai.geom, d, moving: i > 0 });
        // (the ball where it was hit, against the bat drawn in the frame nearest to it, carried to that moment by its own speed)
        if (hit && !met) {
          met = 1;
          const p = V().copy(hit.pos), off = Math.abs(t - hit.t);
          bat.updateMatrixWorld(true); bat.worldToLocal(p);
          const gap = Math.min(ai.geom.bladeSdf(p), ai.geom.handleSdf(p));
          assert.ok(gap < 0.036 + 0.02 + 25 * off, `${what}: the ball is met ${((gap - 0.036) * 100).toFixed(1)} cm off the bat you see`);
        }
      });
    }
  }
});

test('the drives: hit leaning into the ball off a long stride, and he stays in them as the bat finishes; over the top he rises after it', { skip }, async () => {
  const m = await load(), C = JSON.parse(fs.readFileSync(new URL('../tools/strokes/cases.json', import.meta.url)));
  for (const name of ['straight_drive', 'cover_drive', 'lofted_drive', 'charge']) for (const [k, c] of C[name].entries()) {
    const L = {}, S = {};
    m.lib.play(m, c, ({ d, h }) => {
      const a = at(h, 'hips'), b = at(h, 'neck'), l = at(h, 'ankleL'), r = at(h, 'ankleR');
      for (const x of [0, 0.32, 0.6]) if (L[x] == null && d >= x) { L[x] = Math.atan2(a.z - b.z, b.y - a.y) * DEG; S[x] = Math.hypot(l.x - r.x, l.z - r.z); }
    }, { tEnd: 0.62 });
    const s = `${name} ${k}: leaning ${Object.values(L).map((x) => x.toFixed(0)).join(', ')} deg to the bowler 0, 0.32 and 0.6 s after contact, his feet ${(S[0] * 100).toFixed(0)} cm apart`;
    assert.ok(L[0] > 8 && L[0] < 45 && S[0] > 0.6, s);
    if (name === 'straight_drive' || name === 'cover_drive') assert.ok(L[0.32] > 12 && L[0.6] > 8, s);
    else if (name === 'lofted_drive') assert.ok(L[0.6] < 5 && L[0.6] > -15, s);        // (down the pitch he plays either)
  }
});

test('the flick: a real stride down the pitch, the ball met in front of the front pad, and he goes on over his front knee as it is worked away', { skip }, async () => {
  const m = await load(), C = JSON.parse(fs.readFileSync(new URL('../tools/strokes/cases.json', import.meta.url)));
  for (const [k, c] of C.flick.entries()) {
    const L = {}; let f0 = null, step = 0, apart = 0, front = 0, ball = null;
    m.lib.play(m, c, ({ d, h, hit }) => {
      const a = at(h, 'hips'), b = at(h, 'neck'), l = at(h, 'ankleL'), r = at(h, 'ankleR');
      if (f0 == null) f0 = l.z;
      if (hit && !ball) ball = hit.pos;
      for (const x of [0, 0.32, 0.6]) if (L[x] == null && d >= x) { L[x] = Math.atan2(a.z - b.z, b.y - a.y) * DEG; if (!x) { step = f0 - l.z; front = l.z; apart = Math.hypot(l.x - r.x, l.z - r.z); } }
    }, { tEnd: 0.62 });
    const s = `flick ${k}: the front foot ${(step * 100).toFixed(0)} cm down the pitch, ${(apart * 100).toFixed(0)} cm from the back one, the ball met ${ball ? `${((front - ball.z) * 100).toFixed(0)} cm in front of it` : 'by nothing'}, leaning ${Object.values(L).map((x) => x.toFixed(0)).join(', ')} deg to the bowler 0, 0.32 and 0.6 s after contact`;
    assert.ok(step > 0.25 && step < 0.6 && apart > 0.6, s);
    assert.ok(ball && front - ball.z > 0.12 && front - ball.z < 0.5, s);
    assert.ok(L[0] > 7 && L[0.32] > 15 && L[0.6] > 15 && L[0.6] < 40, s);
  }
});

// Per frame of play(): what may not happen to him or his bat between one frame and the next, whatever he goes on to do.
function steady(m, what, most) {
  let prev = null;
  return ({ d, h, bat, ai }) => {
    if (d < 0.02) return;
    const D = Object.entries(m.lib.depths(m, h, bat, ai.geom)).sort((a, b) => b[1] - a[1])[0], s = `${what}, ${d.toFixed(2)} s after contact:`;
    assert.ok(D[1] < 0.01, `${s} the bat is ${(D[1] * 100).toFixed(1)} cm into his ${D[0]}`);
    const hand = at(h, 'handR').distanceTo(bat.position);
    assert.ok(hand < 0.1, `${s} the bat is ${(hand * 100).toFixed(0)} cm from his right hand`);
    const now = { q: LIMBS.map((j) => (j === 'hips' ? h.bones[j].getWorldQuaternion(new THREE.Quaternion()) : h.bones[j].quaternion.clone())), b: bat.quaternion.clone(), hd: at(h, 'head'), f: m.lib.facing(m, h, 'hips') };
    if (prev && d > 0.12) {
      now.q.forEach((q, k) => { const a = q.angleTo(prev.q[k]) * DEG; assert.ok(a < most.joint, `${s} ${LIMBS[k]} turns ${a.toFixed(0)} deg in a frame`); });
      const b = now.b.angleTo(prev.b) * DEG, r = Math.abs(((now.f - prev.f + 540) % 360) - 180), g = now.hd.distanceTo(prev.hd) * 100;
      assert.ok(b < 30 && r < 10 && g < most.head, `${s} in a frame the bat turns ${b.toFixed(0)} deg, his hips ${r.toFixed(0)}, his head goes ${g.toFixed(0)} cm`);
    }
    prev = now;
  };
}

test('his shot played, he runs, walks off or stands up between balls and takes guard again: the bat in his hand and out of him, nothing whipping round', { skip }, async () => {
  const m = await load(), C = JSON.parse(fs.readFileSync(new URL('../tools/strokes/cases.json', import.meta.url)));
  for (const [how, tEnd] of [['run', 1.4], ['off', 2.4], ['dot', 4.6]]) for (const [name, list] of Object.entries(C)) {
    if (how === 'run' && (name === 'charge_beaten' || /^leave|duck/.test(name))) continue;      // (no run off those)
    m.lib.play(m, list[0], steady(m, `${name}, ${how}`, { joint: 35, head: how === 'run' ? 12.5 : 11 }), { tEnd, before: m.lib.after(m, how) });
  }
});

test('the ball over, no run: he gets back on guard himself, not turned round and walked there; out, he finishes his shot and then walks', { skip }, async () => {
  const m = await load(), C = JSON.parse(fs.readFileSync(new URL('../tools/strokes/cases.json', import.meta.url)));
  const { BatterCrew } = await import('../src/render/crew.js'), nobody = { visible: false }, far = { visible: false, task: null, pos: V(), h: { setTeam() {} } };
  for (const [name, how] of [['forward_defence', null], ['cover_drive', null], ['charge_beaten', null], ['cover_drive', 'bowled'], ['pull', 'caught']]) {
    let crew = null, man = null, off = null, held = 0;
    m.lib.play(m, C[name][0], ({ d, view, h }) => {
      if (view.actor === man && !off && d > 0) { const f = m.lib.facing(m, h, 'hips'); assert.ok(f > -30 && f < 90, `${name} ${how || 'dot'}: hips ${f.toFixed(0)} deg round ${d.toFixed(2)} s after contact`); }
    }, { tEnd: 3, before: ({ t, d, dt, view, ai, world }) => {
      if (!crew) {
        man = view.actor;
        crew = view.crew = new BatterCrew({ batterView: view, nonStrikerView: { visible: false, actor: far }, runs: new m.Runs(), aiBatter: ai, session: null, fieldView: nobody, umpires: nobody, figures: { bowler: { actor: nobody } } }, new THREE.Scene());
      }
      if (d > 0.1 && !held) { held = 1; crew.ballDead({ wicket: how }); }
      crew.update(dt, t); view.between = d > 0.1;
      assert.ok(how || !man.task, `${name}: sent for a walk ${d.toFixed(2)} s after contact`);
      if (off == null && crew.leaving.includes(man)) {
        off = d; assert.ok(d > 1, `${name}, ${how}: walks off ${d.toFixed(2)} s after contact`);
        assert.ok(at(man.h, 'handR').distanceTo(man.bat.position) < 0.1, 'with his bat');
      }
    } });
    assert.ok(how ? off < 1.6 : off == null, `${name}, ${how || 'dot'}: off ${off == null ? 'nowhere' : off.toFixed(2) + ' s after contact'}`);
  }
});

test('crossing from one pose to another a joint goes on round the way it set out, when half a turn between them makes the other way the shorter', { skip }, async () => {
  const { slerpOn, sameSide } = await import('../src/render/anim.js'), Q = () => new THREE.Quaternion();
  for (const axis of [[0, 1, 0], [0.6, 0, -0.8]]) {
    const n = V().set(...axis), S = sameSide(); let prev = null, a = null, out = null;
    for (let i = 0; i <= 60; i++) {
      a = Q().setFromAxisAngle(V().set(1, 0, 0), i * 0.01);
      const b = a.clone().multiply(Q().setFromAxisAngle(n, (150 + i) / DEG));
      if (i % 5 < 2) b.set(-b.x, -b.y, -b.z, -b.w);                   // (the same turn, written the other way)
      out = slerpOn(Q(), a, b, 0.5, S);
      if (prev) assert.ok(out.angleTo(prev) * DEG < 2, `${150 + i} deg between them: jumps ${(out.angleTo(prev) * DEG).toFixed(0)} deg`);
      prev = out;
    }
    assert.ok(Math.abs(a.angleTo(out) * DEG - 105) < 0.1, 'half way there, the long way by now');
  }
});

test('down the pitch: he walks back to his ground, one foot planted at a time, his hips level; beaten, he hurries, upright', { skip }, async () => {
  const m = await load(), C = JSON.parse(fs.readFileSync(new URL('../tools/strokes/cases.json', import.meta.url)));
  for (const [name, c] of [...C.charge.map((c) => ['charge', c]), ...C.charge_beaten.map((c) => ['beaten', c])]) {
    const beaten = name === 'beaten'; let prev = null, low = 9, high = 0, fast = 0, slip = 0, lean = 0, steps = 0, up = null;
    const { ai } = m.lib.play(m, c, ({ d, h }) => {
      const f = { d, hips: at(h, 'hips'), L: at(h, 'ankleL'), R: at(h, 'ankleR') }, nk = at(h, 'neck');
      if (prev && d > (beaten ? 0.3 : 0.7)) {
        const l = f.L.distanceTo(prev.L), r = f.R.distanceTo(prev.R), go = l > 0.03 && l > r ? 'L' : r > 0.03 ? 'R' : null;
        low = Math.min(low, f.hips.y); high = Math.max(high, f.hips.y); fast = Math.max(fast, f.hips.distanceTo(prev.hips) * 72); slip = Math.max(slip, Math.min(l, r));
        lean = Math.max(lean, Math.acos((nk.y - f.hips.y) / nk.distanceTo(f.hips)) * DEG);
        if (go && go !== up) { steps++; up = go; }
      }
      prev = f;
    }, { tEnd: 3 });
    assert.ok(ai.plan.adv > 1, 'he came down the pitch');
    assert.ok(steps >= 4 && (beaten || slip < 0.034), `${name}: ${steps} steps, both feet going at once ${(slip * 100).toFixed(1)} cm in a frame`);
    assert.ok(high - low < (beaten ? 0.2 : 0.09) && lean < 36, `${name}: his hips between ${low.toFixed(2)} and ${high.toFixed(2)} m up, bent ${lean.toFixed(0)} deg`);
    assert.ok(beaten ? fast > 3 : fast < 2.6, `${name}: back at up to ${fast.toFixed(1)} m/s`);
    assert.ok(Math.abs(prev.hips.z + 1.18) < 0.06, `${name}: his hips at ${prev.hips.z.toFixed(2)} m, on guard`);
  }
});

test('a block stops where it meets the ball: the hands ride up with a ball that gets up, never swung on above it', { skip }, async () => {
  const m = await load(), C = JSON.parse(fs.readFileSync(new URL('../tools/strokes/cases.json', import.meta.url)));
  const chest = { pace: 132.7, len: 10.12, line: -0.351, aggr: 0.19, seed: 251, charge: 0 };      // (met 1.27 m up)
  for (const [n, c] of [chest, ...C.back_defence, ...C.forward_defence].entries()) {
    let y0 = null, up = 0, over = -1;
    m.lib.play(m, c, ({ d, h, bat }) => {
      if (d >= -0.007 && y0 == null) y0 = bat.position.y;
      if (y0 != null && d < 0.4) { up = Math.max(up, bat.position.y - y0); over = Math.max(over, h.worldPos('handL', V()).y - h.worldPos('head', V()).y); }
    });
    assert.ok(up < 0.035, `block ${n}: the hands go on up ${(up * 100).toFixed(0)} cm past the ball`);
    assert.ok(over < 0.2, `block ${n}: his gloves ${(over * 100).toFixed(0)} cm over the base of his head`);
  }
});

test('waiting for the bowler: the bat down beside his back foot, clear of the pads, both knees over their toes', { skip }, async () => {
  const m = await load(), ai = new m.AIBatter(), view = new m.BatterView(new THREE.Scene(), ai), h = view.actor.h;
  ai.setDifficulty('hard'); view.show(true);
  for (let i = -72 * 5; i < 0; i++) {
    view.update(i / 72, 1 / 72, null); h.update();
    if (i < -72 * 4) continue;
    const D = m.lib.depths(m, h, view.actor.bat, ai.geom);
    for (const s of ['L', 'R']) {
      assert.ok(D['shin' + s] < -0.03 && D['thigh' + s] < -0.03, `the bat ${(-100 * Math.max(D['shin' + s], D['thigh' + s])).toFixed(1)} cm clear of the ${s} leg`);
      const k = at(h, 'knee' + s), a = at(h, 'ankle' + s);
      assert.ok(Math.abs(k.z - a.z) < 0.1 && k.x > a.x + 0.08, `${s} knee ${(k.z - a.z).toFixed(2)} m along the pitch from its foot, ${(k.x - a.x).toFixed(2)} in front of it`);
    }
  }
});

test("catching practice: whatever catch he hits you, he hits it with a stroke, at the ball", { skip }, async () => {
  const m = await load(), { CatchPractice, swingFor } = await import('../src/game/catchPractice.js');
  for (const ang of [-2.4, -1.4, -0.95, -0.42, -0.38, 0, 0.5, 0.78, 0.82, 1.2, 2.4]) for (const loft of [0.1, 0.4, 0.8, 1.2]) {
    const ai = new m.AIBatter(), view = new m.BatterView(new THREE.Scene(), ai), h = view.actor.h, what = `a catch ${ang} rad round, ${loft} up`, check = keeps(m, what), v = 24;
    ai.setDifficulty('hard'); view.show(true);
    const swing = swingFor(ang), ball = { swing, vel: { x: v * Math.cos(loft) * Math.sin(ang), y: v * Math.sin(loft), z: -v * Math.cos(loft) * Math.cos(ang) } };
    for (let i = -72 * 2; i < 72 * 1.3; i++) {
      if (i === -115) CatchPractice.prototype.planSwing.call({ game: { aiBatter: ai }, ball }, 0);
      view.update(i / 72, 1 / 72, null); h.update();
      if (i > -72) check({ h, bat: view.actor.bat, view, geom: ai.geom, d: i / 72 });
      if (i === 0) {
        const p = V().copy(swing.from); view.actor.bat.updateMatrixWorld(true); view.actor.bat.worldToLocal(p);
        assert.ok(ai.geom.bladeSdf(p) < 0.046, `${what}: the ball ${((ai.geom.bladeSdf(p) - 0.036) * 100).toFixed(1)} cm off the bat you see`);
      }
    }
  }
});

// Your own figure through a track: per frame what is measured below.
function mine(m, trk, each) {
  const { lib } = m, body = new m.PlayerBodyView(new THREE.Scene()), A = body.actor, h = A.h, bat = new THREE.Object3D();
  h.root.scale.setScalar(h.baseScale * 1.62 / (A.headRestY * h.baseScale + 0.11));       // (eyes 1.62 m)
  for (const e of trk) {
    bat.position.copy(e.bp); bat.quaternion.copy(e.bq); bat.updateMatrixWorld(true);
    body.update(e.dt, e.t, bat.position, bat.quaternion, null, e.head, e.extra, e.off, 0, e.drop == null ? null : { t: e.t, dt: e.dt, drop: e.drop }); h.update();
    each({ e, t: e.t - trk[0].t, body, h, bat, D: lib.depths(m, h, bat, m.geom), chest: lib.facing(m, h, 'chest') });
  }
}
// (the mouse's pull and cut at a short ball: along the ground and in the air, squarer, higher, at one he is late or early for)
const FLAT = ['pull', 'cut'].flatMap((n) => ['', '_loft', '_square', '_high', '_late', '_early'].map((how) => n + how));

test('your own figure, headset, sweep button and mouse: the bat clear of your body, never turned right round, gloves on, no flips', { skip }, async () => {
  const m = await load(), { buttonTrack, mouseTrack, movedTrack } = m.own, all = {};
  for (const n in SHOTS) if (n !== 'turn_round') all[n] = shotTrack(n);
  for (const n of ['still', 'sweep', 'slog_sweep', 'reverse_sweep']) all['button ' + n] = buttonTrack(n);
  for (const n of ['straight', 'off', 'leg', 'block', 'slow', 'straight_good', 'off_good', 'leg_good', 'block_good', 'straight_short', 'off_short', 'leg_short', 'straight_loft', 'off_loft', 'leg_loft', 'straight_good_loft', 'leg_good_loft',
    'straight_short_loft', 'straight_sweep', 'leg_sweep', 'off_sweep', 'reverse_sweep', ...FLAT]) all['mouse ' + n] = mouseTrack(n);
  // (the same with the game taking you down the pitch before you meet it and back after, or across the crease)
  for (const n of ['straight_drive', 'cover_drive', 'pull', 'wild_slog']) for (const how of ['out', 'side', 'legside']) all[`${n}, ${how}`] = movedTrack(shotTrack(n), how, 1.4);
  for (const n of ['sweep', 'slog_sweep', 'reverse_sweep']) all[`button ${n}, out`] = movedTrack(buttonTrack(n), 'out', 1.4);
  for (const n of ['straight', 'off', 'leg', 'block', 'straight_loft', 'straight_sweep', 'reverse_sweep', 'pull', 'pull_square', 'cut', 'cut_square']) for (const how of ['out', 'side']) all[`mouse ${n}, ${how}`] = mouseTrack(n, { how });
  for (const [what, trk] of Object.entries(all)) {
    let deep = 0, brush = 0, prev = null, was = null;
    const onTheMove = what.includes(',');      // (still on his way as the ball gets there: a flick across his legs may brush a pad in passing)
    mine(m, trk, ({ e, t, body, h, bat, D, chest }) => {
      const w = Object.entries(D).sort((a, b) => b[1] - a[1])[0];
      if (w[1] > 0.01) deep++;
      if (w[1] > 0.025) brush++;
      assert.ok(w[1] < (onTheMove && brush <= 2 && !/head|chest|hips/.test(w[0]) ? 0.05 : 0.025), `${what}: the bat is ${(w[1] * 100).toFixed(1)} cm into your ${w[0]} at ${t.toFixed(2)} s`);
      assert.ok(chest > -60 && chest < 125, `${what}: chest ${chest.toFixed(0)} deg round at ${t.toFixed(2)} s`);
      const g = gloveError(h, bat.position, bat.quaternion);
      assert.ok(g < 0.006, `${what}: a glove ${(g * 100).toFixed(1)} cm off the handle at ${t.toFixed(2)} s`);
      const q = LIMBS.map((j) => h.bones[j].quaternion.clone());
      if (prev && t > 0.06) q.forEach((x, k) => { const a = x.angleTo(prev[k]) * DEG; assert.ok(a < 75, `${what}: ${LIMBS[k]} turns ${a.toFixed(0)} deg in a frame at ${t.toFixed(2)} s`); });
      prev = q;
      // (his head and hips never jump: a frame moves them hardly more than it moved yours)
      const K = body.st.desk, mv = (e.extra && e.extra.moved) || { x: 0, z: 0 }, now = [e.head ? V().copy(e.head.p) : V().set(K.x + mv.x, 0, K.z + mv.z), at(h, 'head'), at(h, 'hips')];
      if (was && t > 0.06) for (const k of [1, 2]) { const d = now[k].distanceTo(was[k]) - now[0].distanceTo(was[0]); assert.ok(d < 0.07, `${what}: his ${k === 1 ? 'head' : 'hips'} jump ${(d * 100).toFixed(0)} cm in a frame at ${t.toFixed(2)} s`); }
      was = now;
    });
    assert.ok(deep <= 12, `${what}: the bat is over 1 cm into you in ${deep} frames`);
  }
});

test('right down for a sweep, straight or reverse: the back shin along the turf behind its knee, the front one upright, the feet still', { skip }, async () => {
  const m = await load(), { buttonTrack, mouseTrack } = m.own;
  for (const [what, trk, tc] of [['button', buttonTrack('sweep'), 1.4], ['button, slog', buttonTrack('slog_sweep'), 1.4], ['button, reverse', buttonTrack('reverse_sweep'), 1.4], ['button, no stroke', buttonTrack('still'), 1.4],
    ['mouse', mouseTrack('straight_sweep'), 1], ['mouse, reverse', mouseTrack('reverse_sweep'), 1]]) {
    const feet = [];
    mine(m, trk, ({ t, body, h }) => {
      if (t < tc || t > tc + 0.35) return;
      const kR = at(h, 'kneeR'), aR = at(h, 'ankleR'), kL = at(h, 'kneeL'), aL = at(h, 'ankleL'), hp = at(h, 'hips'), hd = at(h, 'head'), s = `${what} at ${t.toFixed(2)} s:`;
      assert.ok(kR.y < 0.24 && aR.y < 0.27, `${s} back knee ${kR.y.toFixed(2)}, ankle ${aR.y.toFixed(2)} m up`);
      assert.ok(aR.z - kR.z > 0.2 && hp.z - kR.z < 0.17, `${s} the back foot ${(aR.z - kR.z).toFixed(2)} m behind its knee, the hips ${(hp.z - kR.z).toFixed(2)}`);
      assert.ok(Math.acos((kL.y - aL.y) / kL.distanceTo(aL)) * DEG < 38, `${s} front shin upright`);
      assert.ok(aR.z - aL.z > 0.5 && Math.abs(hd.z - aL.z) < 0.35, `${s} front foot ${(aR.z - aL.z).toFixed(2)} m ahead, the head over it (${(hd.z - aL.z).toFixed(2)})`);
      feet.push([body.feet.s.L.x, body.feet.s.L.z, body.feet.s.R.x, body.feet.s.R.z]);
    });
    for (const f of feet) assert.ok(f.every((v, k) => Math.abs(v - feet[0][k]) < 0.01), `${what}: no foot moves while the bat comes round`);
  }
});

test('taken down the pitch: on his feet all the way with his feet under him, on his knee for a sweep only once he is there; the replay the same', { skip }, async () => {
  const m = await load(), { buttonTrack, mouseTrack, movedTrack } = m.own;
  for (const [what, trk, sweep] of [['straight drive', movedTrack(shotTrack('straight_drive'), 'out', 1.4), false], ['mouse, off', mouseTrack('off', { how: 'out' }), false],
    ['slog sweep', movedTrack(buttonTrack('slog_sweep'), 'out', 1.4), true], ['mouse, sweep', mouseTrack('straight_sweep', { how: 'out' }), true]]) {
    let going = 0, was = 0, knelt = 0, body = null;
    const poses = [];
    mine(m, trk, ({ t, body: b, h }) => {
      body = b;
      const f = b.feet.s, z = trk[poses.length].extra.moved.z, on = Math.abs(z - was) > 0.03; was = z;
      going = on ? going + 1 : 0;
      const hips = at(h, 'hips'), mid = (f.L.z + f.R.z) / 2;
      if (on) assert.ok(Math.abs(hips.z - mid) < 0.36, `${what}: his feet are ${(mid - hips.z).toFixed(2)} m from under him at ${t.toFixed(2)} s`);
      if (going > 14) assert.ok(b.st.kneelK < 0.35 && hips.y > 0.5, `${what}: on his feet on the way (hips ${hips.y.toFixed(2)} m up at ${t.toFixed(2)} s)`);
      if (!on && z < -1.59) knelt = Math.max(knelt, b.st.kneelK);
      poses.push(h.boneList.map((x) => x.quaternion.clone()));
    });
    assert.ok(sweep ? knelt > 0.98 : knelt < 0.02, `${what}: ${sweep ? 'right down' : 'up on his feet'} once he is there (${knelt.toFixed(2)})`);
    // (what the replay makes again from its log: how far, how fast and how much further the game takes you is in it)
    const job = body.resolveBegin(trk[10].t, trk[trk.length - 1].t);
    let i = 10, off = 0;
    while (!body.resolveStep(job, 8, (t, h) => { while (trk[i].t < t - 1e-9) i++; h.boneList.forEach((x, k) => { off = Math.max(off, x.quaternion.angleTo(poses[i][k])); }); }));
    body.resolveEnd(job);
    assert.ok(off * DEG < 0.01, `${what}: the replay differs by ${(off * DEG).toFixed(2)} deg`);
  }
});

test('a sweep with the mouse: one stride of the front foot, the back foot stays at the crease', { skip }, async () => {
  const m = await load();
  for (const n of ['straight_sweep', 'reverse_sweep']) {
    let first = null, steps = 0, was = null, back = 0;
    mine(m, m.own.mouseTrack(n), ({ t, body }) => {
      const f = body.feet.s;
      if (t < 0.5) { first = [f.R.x, f.R.z]; return; }
      if (t > 1.7) return;
      back = Math.max(back, Math.hypot(f.R.x - first[0], f.R.z - first[1]));
      if (f.L.m && !was) steps++;
      was = !!f.L.m;
    });
    assert.ok(steps === 1 && back < 0.15, `${n}: ${steps} steps of the front foot, the back one moves ${(back * 100).toFixed(0)} cm`);
  }
});

test('on a monitor he strides out to a full ball and back to a short one before the bat comes down', { skip }, async () => {
  const m = await load(), apart = {};
  for (const n of ['straight', 'straight_short']) mine(m, m.own.mouseTrack(n), ({ t, body }) => { if (t <= 1) apart[n] = { stride: body.feet.s.R.z - body.feet.s.L.z, back: body.feet.s.R.z, head: body.st.desk.z }; });
  assert.ok(apart.straight.stride > 0.5, `to a full ball the feet are ${apart.straight.stride.toFixed(2)} m apart`);
  assert.ok(apart.straight_short.back > apart.straight.back + 0.1 && apart.straight_short.head > apart.straight.head + 0.15, `to a short one he goes back: ${JSON.stringify(apart)}`);
});

// The bat's +Y (up the handle) and +Z (its face) from its quaternion.
const up = (q) => ({ x: 2 * (q.x * q.y - q.w * q.z), y: 1 - 2 * (q.x * q.x + q.z * q.z), z: 2 * (q.y * q.z + q.w * q.x) });
const face = (q) => ({ x: 2 * (q.x * q.z + q.w * q.y), y: 2 * (q.y * q.z - q.w * q.x), z: 1 - 2 * (q.x * q.x + q.y * q.y) });

test('the mouse\'s bat: as long as a ball can be met, just as it always was through it; in the backlift and once the ball is gone the hands go up, out and round as a batter\'s do', { skip }, async () => {
  const m = await load(), { D, R } = m.own.mouseBat(), H = D.batHand;
  const pose = (nx, ny) => { D.sx = D.nx = nx; D.sy = D.ny = ny; D.batPose(R, 0); return R.gripPose; };
  const q = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
  D.gone = false; D.past = 0;
  for (let a = -0.69; a <= 0.69; a += 0.06) for (const nx of [-1, -0.4, 0, 0.7, 1]) {
    const P = pose(nx, -a / 2.15), b = nx * 0.6, f = Math.sin(a) * 0.18;
    const want = V().set(H.x + nx * 0.3 + Math.sin(b) * f, H.y + Math.abs(Math.sin(a)) * 0.06, H.z - Math.cos(b) * f);
    assert.ok(want.distanceTo(P.p) < 1e-9, `the hands ${a.toFixed(2)} rad from hanging down`);
    q.setFromAxisAngle(Y, -b).multiply(new THREE.Quaternion().setFromAxisAngle(X, a)).multiply(new THREE.Quaternion(0, 1, 0, 0));
    assert.ok(Math.abs(Math.abs(q.x * P.q.x + q.y * P.q.y + q.z * P.q.z + q.w * P.q.w) - 1) < 1e-9, `the bat ${a.toFixed(2)} rad from hanging down`);
  }
  // (up: the hands behind him and the bat up toward the slips, its face open to off; after the ball: his arms out after it, then the
  // hands up in front of him, the bat on round over the front shoulder)
  const was = pose(0, -0.55 / 2.15).p.clone(); D.gone = true; D.past = 1;
  const out = pose(0, -0.55 / 2.15).p.clone().sub(was); assert.ok(out.z < -0.02 && out.y > 0.01 && out.length() < 0.12, `0.55 rad past it the hands are ${JSON.stringify(out)} further on`);
  const at2 = (ny) => { const P = pose(0, ny), y = up(P.q); return { hands: P.p.clone().sub(H), toe: V().set(-y.x, -y.y, -y.z), face: face(P.q) }; }, top = at2(1), end = at2(-1);
  assert.ok(top.hands.y > 0.1 && top.hands.z > 0.2 && top.toe.y > 0.6 && top.toe.x > 0.1 && top.toe.z > 0.3 && top.face.x > 0.6, `top of the backlift: ${JSON.stringify(top)}`);
  assert.ok(end.hands.y > 0.3 && Math.abs(end.hands.z) < 0.2 && end.toe.y > 0.6 && end.toe.x < -0.3 && end.face.z < 0, `finish: ${JSON.stringify(end)}`);
});

test('the sweep key: the mouse\'s bat comes round nearly level at the ball\'s height, out in front of the pad; from the off side it goes the other way', { skip }, async () => {
  const m = await load();
  for (const [what, nx, way] of [['sweep', 0, -1], ['reverse sweep', 0.9, 1]]) for (const ballY of [0.25, 0.45, 0.8]) {
    const { D, R } = m.own.mouseBat(); D.ballY = ballY; D.nx = nx;
    let last = null, met = null;
    for (let i = 0; i <= 90; i++) {
      const t = i / 90;
      D.ny = t < 0.75 ? 1 : 1 - 2 * Math.min(1, (t - 0.75) / 0.22); D.batPose(R, t, t > 0.2);
      const y = up(R.gripPose.q), p = R.gripPose.p, mid = { x: p.x - 0.5 * y.x, y: p.y - 0.5 * y.y, z: p.z - 0.5 * y.z };
      const alpha = -D.sy * 2.15;
      if (last && last.alpha < 0 && alpha >= 0) met = { ...mid, tilt: Math.asin(Math.abs(y.y)) * DEG, vx: (mid.x - last.x) * 90, face: face(R.gripPose.q) };
      last = { ...mid, alpha };
    }
    assert.ok(met.tilt < 30, `${what}: the bat ${met.tilt.toFixed(0)} deg from level`);
    assert.ok(Math.abs(met.y - ballY) < 0.15 && met.z < -1.7, `${what}: the middle of the bat at ${met.y.toFixed(2)} m to a ball at ${ballY}, ${(-met.z).toFixed(2)} m in front of the stumps`);
    assert.ok(met.vx * way > 5 && met.face.x * way > 0.2, `${what}: going ${met.vx.toFixed(1)} m/s across, face ${met.face.x.toFixed(2)}`);
    assert.equal(D.side, -way, what);
  }
});

test('the sweep button after a bat lifted the other way: what looked like another stroke is let go and the sweep is read; a paddle counts', { skip }, async () => {
  const m = await load(), read = (trk) => { const out = []; mine(m, trk, ({ t, body }) => out.push({ t, lead: body.st.out.leader, E: body.st.out.engage })); return out; };
  const r = read(m.own.buttonTrack('reverse_sweep')).filter((o) => o.t > 1.3 && o.t < 2.2);
  assert.ok(r.every((o) => o.lead === 'reverse_sweep') && Math.max(...r.map((o) => o.E)) > 0.8, `read as ${[...new Set(r.map((o) => o.lead))].join(', ')}, engaged ${Math.max(...r.map((o) => o.E)).toFixed(2)}`);
  const s = read(m.own.buttonTrack('sweep')).filter((o) => o.t > 1.36 && o.t < 2.2);
  assert.ok(s.every((o) => o.lead === 'sweep') && Math.max(...s.map((o) => o.E)) > 0.8, `read as ${[...new Set(s.map((o) => o.lead))].join(', ')}`);
});
