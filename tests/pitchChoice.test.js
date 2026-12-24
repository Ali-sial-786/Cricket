// What a pitch does to the contest (pitches.js; DECISIONS PT2): bowling sensibly at the computer's batters, medium, in a chase.
// A green one is the quick bowler's, a worn dry one the spinner's, a slow one nobody scores on, a hard one is no harder than a good one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bowlAt } from './aiBalance.js';
import { layPitch } from '../src/game/pitches.js';

const N = 2000;
function on(key, wear, kind) {
  layPitch(key, wear);
  const c = bowlAt({ aim: 'mix', kind, difficulty: 'medium', n: N, seed: 9, aggression: 0.62, auto: true });
  layPitch('balanced');
  const runs = c.r1 + 2 * c.r2 + 3 * c.r3 + 4 * c.r4 + 6 * c.r6, out = c.bowled + c.lbw + c.caught + c.stumped;
  return { over: 6 * runs / N, every: N / out };
}
const say = (o) => Object.entries(o).map(([k, r]) => `${k} ${r.over.toFixed(2)} an over, out every ${r.every.toFixed(1)}`).join('; ');

test('the quick bowler: a green pitch gets him more wickets, a slow one saves him runs', () => {
  const r = { good: on('balanced', 0, 'fast'), green: on('green', 0, 'fast'), slow: on('slow', 0.5, 'fast'), hard: on('hard', 0, 'fast') };
  assert.ok(r.green.every < 0.9 * r.good.every, say(r));
  assert.ok(r.slow.over < 0.95 * r.good.over, say(r));
  assert.ok(r.hard.over > 0.88 * r.good.over && r.hard.every > 0.85 * r.good.every, say(r));
  console.log(say(r));
});

test('the spinner: a dry pitch is his once it is worn', () => {
  const r = { good: on('balanced', 0, 'spin'), 'dry, new': on('dry', 0, 'spin'), 'dry, worn': on('dry', 1, 'spin') };
  assert.ok(r['dry, worn'].every < 0.9 * r.good.every && r['dry, worn'].over < 0.9 * r.good.over, say(r));
  assert.ok(r['dry, worn'].every < r['dry, new'].every && r['dry, worn'].over < r['dry, new'].over, say(r));
  console.log(say(r));
});
