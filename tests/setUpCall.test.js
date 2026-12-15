// The call when the AI batter shows his hand at release (bowling.js setUpCall), and that a new innings
// starts his yorker expectation again (aiBatter.forget, called from BowlingSession.enter).
import test from 'node:test';
import assert from 'node:assert/strict';
import { setUpCall } from '../src/game/bowling.js';
import { AIBatter } from '../src/game/aiBatter.js';

test('set-up calls: out of his crease, backing away, down the pitch', () => {
  assert.deepEqual(setUpCall({ pre: 'out', adv: 0.9, away: 0 }), { text: 'Out of his crease!', say: 'charge' });
  assert.deepEqual(setUpCall({ pre: 'away', adv: 0, away: 0.5 }), { text: 'Backing away!', say: null });
  assert.deepEqual(setUpCall({ pre: null, adv: 1.1, away: 0 }), { text: 'He comes down the pitch!', say: 'charge' });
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
