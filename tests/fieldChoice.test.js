// Your field is a real choice (fields.js, DECISIONS CF2): men up and he gets out as often or more but scores faster;
// men back and it is hard to score, and hard to get him out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bowlAt } from './aiBalance.js';

const N = 3000;
function off(key) {
  const c = bowlAt({ aim: 'mix', kind: 'fast', difficulty: 'medium', n: N, seed: 23, aggression: 0.62, set: { key, powerplay: false } });
  const runs = c.r1 + 2 * c.r2 + 3 * c.r3 + 4 * c.r4 + 6 * c.r6, out = c.bowled + c.lbw + c.caught + c.stumped;
  return { over: 6 * runs / N, every: N / out, fours: c.r4 / N };
}

test('men up, men back or the standard field: runs against wickets', () => {
  const up = off('attack'), std = off('standard'), back = off('spread');
  const say = [['attack', up], ['standard', std], ['spread', back]].map(([k, r]) => `${k} ${r.over.toFixed(2)} an over, out every ${r.every.toFixed(1)}`).join('; ');
  assert.ok(back.over < 0.88 * std.over && back.every > 1.1 * std.every, say);
  assert.ok(up.over > 1.02 * std.over && up.every < 1.08 * std.every, say);
  assert.ok(back.fours < 0.75 * std.fours, `fours: ${(100 * back.fours).toFixed(1)}% of the balls with men back, ${(100 * std.fours).toFixed(1)}% to the standard field`);
  console.log(say);
});
