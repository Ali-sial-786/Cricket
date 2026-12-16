// The call when the AI batter shows his hand at release (bowling.js setUpCall), and that a new innings
// starts his yorker expectation again (aiBatter.forget, called from BowlingSession.enter).
import test from 'node:test';
import assert from 'node:assert/strict';
import { setUpCall } from '../src/game/bowling.js';
import { AIBatter } from '../src/game/aiBatter.js';

test('set-up calls: out of his crease, backing away, down the pitch, shuffling across', () => {
  assert.deepEqual(setUpCall({ pre: 'out', adv: 0.9, away: 0 }), { text: 'Out of his crease!', say: 'charge' });
  assert.deepEqual(setUpCall({ pre: 'away', adv: 0, away: 0.5 }), { text: 'Backing away!', say: null });
  assert.deepEqual(setUpCall({ pre: null, adv: 1.1, away: 0 }), { text: 'He comes down the pitch!', say: 'charge' });
  assert.deepEqual(setUpCall({ pre: 'across', adv: 0, away: -0.3 }), { text: 'Shuffles across!', say: null });
  assert.deepEqual(setUpCall({ pre: 'charge', adv: 1.2, away: 0 }), { text: 'He comes down the pitch!', say: 'charge' });
  assert.equal(setUpCall({ pre: null, adv: 0, away: 0 }), null);
  assert.equal(setUpCall(null), null);
});

test('forget(): the expectation of the full ball starts again', () => {
  const a = new AIBatter();
  for (let i = 0; i < 6; i++) a.sawLength(0.6);
  assert.ok(a.expect > 0.2);
  a.forget();
  assert.equal(a.expect, 0);
});

test('the spinner: a batter who expects the full one sets up down the pitch or across, and the call says which', async () => {
  const { CONFIG } = await import('../src/config.js');
  const a = new AIBatter();
  a.skill = { premed: 1 }; a.aggression = 0.5; a.expect = 1;
  const seen = new Set();
  const { seeded } = await import('../src/game/catchPractice.js');
  const r = seeded(7);
  for (let i = 0; i < 200; i++) { const p = a.premeditate(r, 22); if (p) seen.add(p.kind); }
  assert.ok(seen.has('charge') && seen.has('across'), [...seen].join());
  assert.ok(CONFIG.ai.fullBall.acrossM[0] > 0 && CONFIG.ai.fullBall.spinOut > 0.5);
  assert.equal(setUpCall({ pre: 'across', adv: 0, away: -CONFIG.ai.fullBall.acrossM[0] }).text, 'Shuffles across!');
});
