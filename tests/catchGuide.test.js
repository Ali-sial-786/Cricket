// What helps you to a catch you run to (render/catchGuide.js, tunnel.js): the way there, low in your view; under it, and when to go full length;
// and the edges of your view, dark only while you are carried along.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 10 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
const { CatchGuide } = await import('../src/render/catchGuide.js');
const { Tunnel, TUNNEL } = await import('../src/render/tunnel.js');
const { setMirror } = await import('../src/game/hands.js');

const DT = 1 / 72, eye = { p: new THREE.Vector3(3, 1.6, -20), q: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.6) };
const us = (m) => [...m.geometry.attributes.uv.array].filter((_, i) => i % 2 === 0);

test('the arrow points the way it is, with the metres there still are; a tick once you are under it; DIVE! when it wants one; gone when it is over', () => {
  const G = new CatchGuide(new THREE.Scene());
  assert.equal(G.root.visible, false);
  for (let i = 0; i < 40; i++) G.update(DT, eye, 0.7, 8.6, false, false, 1);
  assert.ok(G.root.visible && G.word.visible && G.word.n === 9 && G.sign.rotation.z === 0.7 && G.sign.material.opacity > 0.95);
  assert.ok(G.root.position.distanceTo(eye.p) < 1e-9 && G.root.quaternion.angleTo(eye.q) < 1e-6, 'with your head: your eyes are on the ball');
  const low = Math.atan2(G.word.position.y, -G.word.position.z) * 180 / Math.PI;
  assert.ok(low < -18 && low > -32, `${low.toFixed(0)} degrees: under the ball, still in sight`);
  // (the call is up in the same place: it goes under it)
  for (let i = 0; i < 90; i++) G.update(DT, eye, 0.7, 8.6, false, false, 1, true);
  assert.ok(Math.atan2(G.word.position.y, -G.word.position.z) * 180 / Math.PI < low - 5);
  G.update(DT, eye, 0.7, 0.4, true, false, 1);
  assert.ok(G.was === 'tick' && !G.word.visible && G.sign.rotation.z === 0);
  G.update(DT, eye, 0.7, 4, false, true, 1);
  assert.ok(G.was === 'dive' && !G.word.visible && G.sign.scale.x > G.sign.scale.y * 2.5);
  // the better you are, the sooner it leaves you to it; and after the catch it goes in a moment
  for (let i = 0; i < 90; i++) G.update(DT, eye, 0.7, 4, false, false, 0.5);
  assert.ok(Math.abs(G.sign.material.opacity - 0.5) < 0.01);
  for (let i = 0; i < 40; i++) G.fade(DT, eye);
  assert.equal(G.root.visible, false);
});

test('a left-hander\'s: the words read the right way in the mirror', () => {
  const G = new CatchGuide(new THREE.Scene());
  G.update(DT, eye, 0, 5, false, false, 1); G.update(DT, eye, 0, 5, false, false, 1);
  const [a, b] = us(G.word);
  assert.ok(a < b);
  setMirror(true);
  try { G.update(DT, eye, 0, 5, false, false, 1); const [c, d] = us(G.word); assert.ok(c === b && d === a, 'the other way round'); } finally { setMirror(false); }
});

test('the edges of your view: clear standing still, dark (never black) flat out, there and gone in a moment; its middle is not drawn over at all', () => {
  const T = new Tunnel(new THREE.Scene()), go = (secs, v) => { for (let t = 0; t < secs; t += DT) T.update(eye, DT, v); };
  go(1, 0.5); assert.equal(T.mesh.visible, false);
  go(0.6, 7); assert.ok(T.mesh.visible && T.dark.value > TUNNEL.most * 0.9 && T.dark.value <= TUNNEL.most && TUNNEL.most < 0.75);
  go(1.2, 0); assert.equal(T.mesh.visible, false);
  let inner = Infinity;
  const P = T.mesh.geometry.attributes.position, K = T.mesh.geometry.attributes.shade;
  for (let i = 0; i < P.count; i++) {
    const a = Math.atan2(Math.hypot(P.getX(i), P.getY(i)), -P.getZ(i));
    inner = Math.min(inner, a);
    if (a < TUNNEL.from + 1e-6) assert.equal(K.getX(i), 0, 'it comes in out of nothing: no edge to see'); else if (a > TUNNEL.full - 1e-6) assert.equal(K.getX(i), 1);
  }
  assert.ok(inner > 28 * Math.PI / 180, `clear out to ${(inner * 180 / Math.PI).toFixed(0)} degrees`);
});
