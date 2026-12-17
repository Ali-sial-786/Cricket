import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../src/physics/math.js';
import { AIBowler, BOWLER_TYPES } from '../src/game/aiBowler.js';
import { Innings } from '../src/game/scoring.js';
import { machineDelivery } from '../src/physics/bowlingMachine.js';
import { CONFIG } from '../src/config.js';

test('five overs use five different bowler types, each within its pace band', () => {
  const b = new AIBowler('hard', makeRng(4));
  const inn = new Innings({ balls: 30, wickets: 5 });
  const seen = new Set();
  for (let i = 0; i < 30; i++) {
    const s = b.next(inn);
    seen.add(s.bowlerType);
    const [lo, hi] = BOWLER_TYPES[s.bowlerType].pace;
    assert.ok(s.paceKmh >= lo * 0.75 && s.paceKmh <= hi * 1.16, `${s.bowlerType} ${s.name} ${s.paceKmh}`);
    assert.ok(machineDelivery(s).solverError < 0.05, `${s.name} solves`);
    inn.record({ runs: 0 });
  }
  assert.equal(seen.size, 5);
});

test('easier difficulties bowl slower', () => {
  const avg = (d) => { const b = new AIBowler(d, makeRng(9)); const inn = new Innings({ balls: 6 }); let s = 0; for (let i = 0; i < 200; i++) s += b.next(inn).paceKmh; return s / 200; };
  assert.ok(avg('easy') < avg('medium') && avg('medium') < avg('hard'));
  assert.equal(CONFIG.difficulty.easy.timeScale, 0.7);
});

test('one bouncer an over at most (ICC T20I 41.6), and it comes at the head, not over it', async () => {
  const { predict, crossingAtZ } = await import('../src/physics/trajectory.js');
  const { BallState } = await import('../src/physics/ball.js');
  const b = new AIBowler('hard', makeRng(11));
  const inn = new Innings({ balls: 600, wickets: 10 });
  let bouncers = 0, over = 0, inOver = 0, high = 0;
  for (let i = 0; i < 600; i++) {
    const o = Math.floor(inn.legal / 6);
    if (o !== over) { over = o; inOver = 0; }
    const s = b.next(inn);
    if (s.name === 'bouncer') {
      bouncers++; inOver++;
      assert.ok(inOver <= CONFIG.match.bouncersPerOver, `over ${o}: ${inOver} bouncers`);
      const d = machineDelivery(s), ball = new BallState();
      ball.active = true; ball.pos.copy(d.releasePos); ball.vel.copy(d.vel); ball.spin.copy(d.spin);
      const c = crossingAtZ(predict(ball, { maxTime: 3, h: 1 / 240 }), -1.22);
      if (c && c.y > CONFIG.match.batterHeight) high++;
    }
    inn.record({ runs: 0 });
  }
  assert.ok(bouncers > 10, `${bouncers} bouncers`);
  assert.ok(high / bouncers < 0.35, `${high}/${bouncers} over head height`);
});

test('each level bowls its own way: easy more loose balls and fewer variations, hard the reverse (round 20)', async () => {
  const { LEVEL } = await import('../src/game/aiBowler.js');
  const tally = (lvl) => {
    const b = new AIBowler(lvl, makeRng(21)), inn = new Innings({ balls: 6000, wickets: 10 });
    let loose = 0, stock = 0;
    for (let i = 0; i < 3000; i++) {
      const s = b.next(inn);
      if (/half-volley|short and wide|long hop/.test(s.name)) loose++;
      if (BOWLER_TYPES[s.bowlerType].deliveries.slice(0, 2).some((d) => d.name === s.name)) stock++;
      inn.record({ runs: 1 });
    }
    return { loose: loose / 3000, stock: stock / 3000 };
  };
  const e = tally('easy'), m = tally('medium'), h = tally('hard');
  assert.ok(e.loose > m.loose && m.loose > h.loose, `loose balls ${e.loose} ${m.loose} ${h.loose}`);
  assert.ok(Math.abs(e.loose - LEVEL.easy.loose) < 0.03 && h.loose < 0.03, `easy ${e.loose}, hard ${h.loose}`);
  assert.ok(e.stock > m.stock && m.stock > h.stock, `stock balls ${e.stock} ${m.stock} ${h.stock}`);
  // the loose ones are something to hit, and still legal: a half-volley pitched up, the short one wide of off
  for (const n of [1, 2, 3]) { const s = new AIBowler('easy', makeRng(n)); s.L = { ...s.L, loose: 1 }; const d = s.next(new Innings({ balls: 60 })); assert.ok(/half-volley|short and wide|long hop/.test(d.name) && machineDelivery(d).solverError < 0.05, d.name); }
});

test('hit for four, he changes his length: hard nearly always, easy now and then', () => {
  const changed = (lvl) => {
    let n = 0, k = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const b = new AIBowler(lvl, makeRng(seed)), inn = new Innings({ balls: 60, wickets: 10 });
      const a = b.next(inn);
      inn.record({ runs: 4, boundary: 4 });
      const c = b.next(inn);
      if (b.bowlerForOver(0) !== b.current) continue;
      const lenOf = (s) => (BOWLER_TYPES[s.bowlerType].deliveries.find((d) => d.name === s.name) || { length: { 'half-volley': s.spinner ? 2.4 : 2.9, 'short and wide': 8.4, 'long hop': 8.0 }[s.name] }).length;
      n++; if (Math.abs(lenOf(c) - lenOf(a)) > (a.spinner ? 1.2 : 2.2)) k++;
    }
    return k / n;
  };
  const e = changed('easy'), h = changed('hard');
  assert.ok(h > 0.8 && h > e + 0.3, `changed length after a four: easy ${e.toFixed(2)}, hard ${h.toFixed(2)}`);
});
