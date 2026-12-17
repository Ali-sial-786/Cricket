// A fielder's bare hands cup when they come together (humanoid.js CUP, worked out in the kit's vertex
// shader from the two hand bones): only at a take's spacing, never with the arms at the sides, and the
// fingers curl to a catching shape (more than at rest, short of a fist), the palm hollowed by less than
// a finger's thickness. The constants feed the shader; this holds what they mean.
// Needs three.js (npm install); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';

async function load() {
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => null, style: {} }) };
  return import('../src/render/humanoid.js');
}

test('hands cup only when the wrists are close, as at a take', { skip }, async () => {
  const { CUP } = await load();
  assert.ok(CUP.near < CUP.far, 'fully cupped nearer than it starts');
  // hands at the sides, or one out to each side, are 40 cm and more apart: flat
  assert.ok(CUP.far <= 0.3, `starts at ${CUP.far} m`);
  // a two-handed take holds the wrists ~8-15 cm apart: fully cupped there
  assert.ok(CUP.near >= 0.15, `full at ${CUP.near} m`);
});

test('a cupped finger bends from the knuckle to a catching shape, not a fist', { skip }, async () => {
  const { CUP, HAND } = await load();
  const bend = (cu) => (cu / HAND.r) * HAND.L * 180 / Math.PI;   // the arc's angle over the finger's length
  const rest = bend(HAND.rest), cup = bend(CUP.curl);
  assert.ok(cup > 2 * rest, `cupped ${cup.toFixed(0)} deg, at rest ${rest.toFixed(0)} deg`);
  assert.ok(cup > 55 && cup < 100, `cupped ${cup.toFixed(0)} deg`);
  assert.ok(CUP.hollow > 0 && CUP.hollow < 0.012, `palm hollowed ${CUP.hollow} m`);
  assert.ok(CUP.thumb > 0 && CUP.thumb <= HAND.thumb, 'the thumb turns in, no further than on the ball');
});
