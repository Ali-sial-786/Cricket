// The figures' saved states (src/render/copyState.js): copied whole, sharing nothing, filled in place; and their lists stay the
// kind that holds its numbers as they are, never the one that holds an object for each (which spreads to three.js's matrices: a
// quarter of a megabyte of garbage a frame).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setFlagsFromString } from 'node:v8';
import { copyInto, copyOf } from '../src/render/copyState.js';
import { ShotSense } from '../src/render/shotSense.js';
import { Footwork } from '../src/render/footwork.js';

setFlagsFromString('--allow-natives-syntax');
const boxed = new Function('a', 'return %HasObjectElements(a)');
// every list in o by name; what: what it holds
function lists(o, at = '', out = []) {
  if (o === null || typeof o !== 'object') return out;
  if (Array.isArray(o)) out.push({ at, list: o, what: [...new Set(o.map((v) => (v === null ? 'null' : typeof v)))].join() });
  for (const k in o) lists(o[k], `${at}.${Array.isArray(o) ? '' : k}`, out);
  return out;
}
const state = () => ({ n: 3, name: 'a', on: true, none: null, at: [0.5, 1, 2.25], in: { at: [0, 1], deep: { v: -0.5 } } });

test('a copy is what structuredClone gives, and shares nothing', () => {
  const s = state(), c = copyOf(s);
  assert.deepEqual(c, structuredClone(s));
  c.in.at[0] = 9; c.at[0] = 9; c.in.deep.v = 9;
  assert.deepEqual(s, state());
  assert.equal(copyOf(null), null); assert.equal(copyOf(4), 4);
});

test('filled in place: the same objects and lists again, also after one was away', () => {
  const s = state(), d = copyInto(null, s), at = d.at, deep = d.in.deep;
  s.at[1] = 7; s.in.deep.v = 8; s.name = 'b';
  assert.equal(copyInto(d, s), d); assert.deepEqual(d, s); assert.equal(d.at, at); assert.equal(d.in.deep, deep);
  const kept = s.at; s.at = null; copyInto(d, s); assert.equal(d.at, null);
  s.at = kept; copyInto(d, s); assert.equal(d.at, at); assert.deepEqual(d, s);
});

test('its lists hold their numbers as they are, however often they are copied', () => {
  assert.ok(boxed(structuredClone([0.5, 1.5])) && !boxed([0.5, 1.5]), 'the two kinds, as this engine has them');
  const s = state(); let d = null;
  for (let i = 0; i < 20000; i++) { s.at[0] += 0.5; d = copyInto(i % 7 ? d : null, s); const c = copyOf(d); if (i % 5000 === 4999) for (const l of [...lists(s), ...lists(d), ...lists(c)]) assert.ok(!boxed(l.list), `${l.at} after ${i}`); }
});

test('no lists of lists, of objects or with gaps in what your figure keeps of your bat and your feet', () => {
  const S = new ShotSense(), F = new Footwork();
  let t = 0;
  for (let i = 0; i < 400; i++) {
    t += 1 / 72;
    const a = i < 60 ? 0.4 : i < 100 ? 0.4 + (i - 60) * 0.03 : 1.6 - Math.min(2.6, (i - 100) * 0.12), y = Math.cos(a), z = Math.sin(a);
    S.update(t, 1 / 72, { x: -0.05, y: 1.6, z: -0.8 - Math.max(0, Math.min(0.4, (i - 100) * 0.01)) }, { x: 0.1, y: 0.85, z: -1 }, { x: 0, y, z }, i % 50 < 25 ? { x: 0.1, y: 0.95, z: -1 } : null, { live: i > 60, simT: t, hitT: i > 112 ? 100 / 72 + 0.1 : null });
    if (i % 12 === 0) { S.load(S.save()); F.load(F.save()); }
    for (const l of [...lists(S.s, 'bat'), ...lists(F.s, 'feet')]) { assert.ok(l.what === 'number' || l.what === '', `${l.at}: ${l.what}`); assert.ok(!boxed(l.list), l.at); }
  }
  assert.ok(lists(S.s).length >= 3);
});
