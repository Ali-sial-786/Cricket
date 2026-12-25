// A bowler of your choice in the nets (src/game/netBowler.js) and the same ball again (batting.js sameAgain): who he is, that he
// bowls what he is asked for and nothing else, and that asked again it is that very ball.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NetBowler, NET_BOWLERS, NET_PACE, FROM, netsOf, ballsOf, ballOf, whoBowls, bandOf, DEFAULT_NETS } from '../src/game/netBowler.js';
import { BOWLER_TYPES } from '../src/game/aiBowler.js';
import { TEAMS } from '../src/game/teams.js';
import { setMirror } from '../src/game/hands.js';
import { makeRng } from '../src/physics/math.js';
import { machineDelivery } from '../src/physics/bowlingMachine.js';
const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
const { BattingSession } = await import('../src/game/batting.js').catch(() => ({}));

const rnd = makeRng;
const many = (nets, n = 60, seed = 1, o = {}) => { const b = new NetBowler(nets, { rng: rnd(seed), ...o }), out = []; for (let i = 0; i < n; i++) { const s = b.next(); if (s.newBowler) b.told = true; out.push(s); b.bowled(); } return out; };
const kinds = NET_BOWLERS.filter((t) => t !== 'attack');

test('what is kept of the nets is put right, whatever it was', () => {
  assert.deepEqual(netsOf(undefined), DEFAULT_NETS);
  assert.deepEqual(netsOf({ by: 'underarm', ball: 3, pace: 9, from: 'behind' }), { ...DEFAULT_NETS, pace: NET_PACE.most });
  assert.deepEqual(netsOf({ by: 'legspin', ball: 'googly', pace: 0.8, from: 'around' }), { by: 'legspin', ball: 'googly', pace: 0.8, from: 'around' });
  assert.equal(ballOf({ by: 'fast', ball: 'googly' }), 'mix', 'a ball he does not have');
});

test('every kind of bowler is there, one of the side you meet if they have him', () => {
  assert.deepEqual([...kinds].sort(), Object.keys(BOWLER_TYPES).sort());
  for (const t of kinds) for (const R of Object.values(TEAMS)) {
    const w = whoBowls(t, R, TEAMS.HK);
    assert.ok(w.side.bowlers.some(([i, k]) => i === w.place && k === t) && w.name === w.side.players[w.place]);
    if (R.bowlers.some(([, k]) => k === t)) assert.equal(w.side, R);
  }
});

test('his mix has all of his balls in it; asked for one, that is all he bowls', () => {
  for (const t of kinds) {
    const list = ballsOf(t);
    assert.ok(list.length >= 5 && list[0] === 'mix', t);
    const mix = new Set(many({ by: t }, 400).map((s) => s.name));
    for (const name of list.slice(1)) {
      assert.ok(mix.has(name), `${t}: ${name} in his mix`);
      assert.ok(many({ by: t, ball: name }, 40).every((s) => s.name === name), `${t}: nothing but ${name}`);
    }
  }
});

test('bouncers as often as you like, and bouncers they are', () => {
  const list = many({ by: 'fast', ball: 'bouncer' }, 30);
  assert.ok(list.every((s) => s.length > 9.5), 'short, every one');
});

test('his pace as you ask for it, on top of what your level makes of it', () => {
  const mean = (l) => l.reduce((a, s) => a + s.paceKmh, 0) / l.length;
  for (const level of ['easy', 'medium', 'hard']) {
    const full = mean(many({ by: 'fast', ball: 'good length' }, 80, 3, { difficulty: level })), slow = mean(many({ by: 'fast', ball: 'good length', pace: 0.7 }, 80, 3, { difficulty: level }));
    assert.ok(Math.abs(slow / full - 0.7) < 1e-9, level);
    const [lo, hi] = bandOf('fast', level, 1, whoBowls('fast').side);
    assert.ok(full > lo && full < hi, `${level}: ${full.toFixed(0)} in ${lo}-${hi}, what the page says`);
  }
});

test('from the side of the stumps you ask for', () => {
  for (const from of FROM.slice(1)) for (const t of kinds) assert.ok(many({ by: t, from }, 30).every((s) => s.release === from), `${t} ${from}`);
  assert.equal(new Set(many({ by: 'fast' }, 200).map((s) => s.release)).size, 2, 'his own choice: both');
});

test('all five of them, an over each, told as each comes on', () => {
  const list = many({ by: 'attack' }, 36);
  for (let o = 0; o < 6; o++) {
    const six = list.slice(o * 6, o * 6 + 6);
    assert.equal(new Set(six.map((s) => s.bowler)).size, 1, `over ${o + 1}: one man`);
    assert.deepEqual(six.map((s) => s.newBowler), [true, false, false, false, false, false]);
  }
  assert.equal(new Set(list.slice(0, 30).map((s) => s.bowler)).size, 5);
  assert.equal(list[30].bowler, list[0].bowler, 'and round again');
});

test('a ball thought of and not bowled is not one of his six', () => {
  const b = new NetBowler({ by: 'attack' }, { rng: rnd(2) }), first = b.next().bowler;
  for (let i = 0; i < 20; i++) assert.equal(b.next().bowler, first);
  assert.equal(b.next().newBowler, true, 'nor has he been told of');
});

test('what you ask for in the middle of it, from the next ball on; the level too', () => {
  const b = new NetBowler({ by: 'legspin' }, { rng: rnd(4), difficulty: 'easy' });
  b.next(); const was = b.paceScale;
  b.set({ by: 'legspin', ball: 'googly', pace: 1, from: 'own' }, 'hard');
  assert.ok(b.paceScale > was);
  for (let i = 0; i < 10; i++) assert.equal(b.next().name, 'googly');
  assert.ok(b.same({ by: 'legspin' }) && !b.same({ by: 'fast' }) && !b.same({ by: 'machine' }));
  b.set({ by: 'fast', ball: 'bouncer' });
  assert.ok(ballsOf('legspin').includes(b.next().name), 'another man looked at on the page: he bowls on');
});

test('to a left-hander he has the balls of that game', () => {
  try {
    setMirror(true);
    for (const t of kinds) for (const name of ballsOf(t).slice(1)) assert.ok(many({ by: t, ball: name }, 10).every((s) => s.name === name), `${t}: ${name}`);
    assert.ok(ballsOf('offspin').every((n) => n !== 'doosra'));
  } finally { setMirror(false); }
});

// ---- the same ball again
function nets(bowler) {
  const said = [];
  const g = {
    settings: { machine: { paceKmh: 120, length: 6, line: 0.1, swing: 0, seam: 0, spinType: 'none', spinAmount: 0, release: 'over', variation: 1 }, nets: netsOf({}), difficulty: 'medium', autoFeed: true, replay: 'off' },
    rng: rnd(7), umpires: { place() {} }, ui: { prompt: (t) => said.push(t), setHud() {} }, replay: null, simTime: 0,
  };
  const s = new BattingSession(g, { kind: 'nets', ...(bowler ? { bowler: 'ai', aiBowler: new NetBowler(bowler, { rng: rnd(9) }) } : {}) });
  s.updateHud = () => {};
  // (a ball gone: what prepare() keeps of it)
  const bowl = () => { if (!s.planned) s.planNext(); const p = s.planned; s.had = { settings: { ...p.settings, newBowler: false }, delivery: p.delivery }; if (s.aiBowler) s.aiBowler.bowled(); s.planned = null; s.state = 'settle'; s.timer = 2; return p; };
  return { g, s, said, bowl };
}
const path = (d) => [d.vel.x, d.vel.y, d.vel.z, d.spin.x, d.spin.y, d.spin.z, d.swing, d.seamDeg, d.releasePos.x];

test('the same ball again: that very ball, and only once', { skip: !BattingSession }, () => {
  for (const by of [null, { by: 'swing' }, { by: 'legspin' }]) {
    const { s, bowl, said } = nets(by), a = bowl();
    assert.equal(s.sameAgain(), true);
    assert.equal(s.timer, 0, 'and now');
    assert.ok(/same ball/i.test(said[0]));
    s.planNext(); assert.ok(s.planned.same);
    const b = bowl();
    assert.deepEqual(path(b.delivery), path(a.delivery));
    assert.ok(!b.settings.newBowler, 'nobody is told of twice');
    assert.equal(s.sameAgain(), true); assert.deepEqual(path(bowl().delivery), path(a.delivery), 'and again');
    assert.notDeepEqual(path(bowl().delivery), path(a.delivery), 'not asked for: another one');
  }
});

test('the next ball thought of already: the one asked for goes first', { skip: !BattingSession }, () => {
  const { s, bowl } = nets({ by: 'seam' }), a = bowl();
  s.state = 'idle'; s.planNext();
  assert.equal(s.sameAgain(), true);
  assert.deepEqual(path(bowl().delivery), path(a.delivery));
});

test('never before there has been one, never once he is on his way, never in a game', { skip: !BattingSession }, () => {
  const { s, bowl } = nets();
  assert.equal(s.sameAgain(), false);
  bowl();
  for (const st of ['cue', 'runup', 'live', 'review']) { s.state = st; assert.equal(s.sameAgain(), false, st); }
  s.state = 'settle'; s.kind = 'chase';
  assert.equal(s.sameAgain(), false);
});

test('the machine set anew: the ball you had is still that ball', { skip: !BattingSession }, () => {
  const { g, s, bowl } = nets(), a = bowl();
  g.settings.machine.paceKmh = 80; g.settings.machine.length = 9;
  s.sameAgain();
  const b = bowl();
  assert.equal(b.settings.paceKmh, 120);
  assert.deepEqual(path(b.delivery), path(a.delivery));
  assert.ok(Math.abs(machineDelivery(g.settings.machine, null).paceKmh - 80) < 1, '(and the next as it is set)');
});
