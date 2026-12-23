// The rehearsal at load (src/game/rehearse.js): it runs without a page, and leaves nothing behind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../tools/strokes/lib.mjs';

test('the rehearsal goes through its balls and leaves no figure and no shadow slot behind', async () => {
  await load();
  const { rehearse } = await import('../src/game/rehearse.js'), { Humanoid, ShadowPool } = await import('../src/render/humanoid.js');
  const n = Humanoid.all.length, slots = ShadowPool.n;
  let steps = 0, most = 0;
  for (const _ of rehearse()) { steps++; most = Math.max(most, Humanoid.all.length); }
  assert.equal(most, n + 1, 'a figure of its own');
  assert.equal(Humanoid.all.length, n);
  assert.equal(ShadowPool.n, slots);
  assert.ok(steps > 40, `${steps} steps`);
});
