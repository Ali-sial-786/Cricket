import test from 'node:test';
import assert from 'node:assert/strict';
import { edgeDistance, bestSpot, toLocal } from '../src/xr/playArea.js';

const rect = (x0, z0, x1, z1) => [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }];

test('distance to the nearest edge: positive inside, negative outside', () => {
  const r = rect(-1, -2, 2, 1);
  assert.ok(Math.abs(edgeDistance(r, 0, 0) - 1) < 1e-9);
  assert.ok(Math.abs(edgeDistance(r, 1.5, 0) - 0.5) < 1e-9);
  assert.ok(edgeDistance(r, 3, 0) < 0);
});

test('the spot with the most room is the middle of a rectangle, and of an L the fat part', () => {
  const s = bestSpot(rect(0, 0, 3, 2));
  assert.ok(Math.abs(s.x - 1.5) < 0.6 && Math.abs(s.z - 1) < 0.05 && Math.abs(s.room - 1) < 0.05, JSON.stringify(s));
  const L = [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 1 }, { x: 1, z: 1 }, { x: 1, z: 4 }, { x: 0, z: 4 }];
  const sl = bestSpot(L);
  assert.ok(edgeDistance(L, sl.x, sl.z) > 0.45 && sl.x < 1.2 && sl.z < 1.2, JSON.stringify(sl));
  assert.equal(bestSpot([{ x: 0, z: 0 }, { x: 1, z: 0 }]), null);
});

test('bounds go from the bounded-floor space into local-floor', () => {
  // bounded space turned 90 deg about y and moved (2, 0, -1)
  const m = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 2, 0, -1, 1];
  const [p] = toLocal([{ x: 1, z: 0 }], m);
  assert.ok(Math.abs(p.x - 2) < 1e-9 && Math.abs(p.z + 2) < 1e-9, JSON.stringify(p));
});

test('after the Meta button the play area is asked for anew until it is told in the new space: never the old one, never none for long', async () => {
  const { XRSessionManager } = await import('../src/xr/session.js'), heard = {}, ears = (o, k) => Object.assign(o, { addEventListener: (n, f) => { heard[k + ':' + n] = f; } });
  let now = 1000; const was = performance.now; performance.now = () => now;
  try {
    // The room's own area, and where the space of the poses is in it: pose() is what the browser would answer.
    const poly = rect(-1.5, -1, 1.5, 1), at = { x: 0, z: 0 }, ref = ears({}, 'ref'), bounded = ears({ boundsGeometry: poly.map((p) => ({ x: p.x, y: 0, z: p.z, w: 1 })) }, 'bounded');
    const frame = { getPose: () => ({ transform: { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -at.x, 0, -at.z, 1] } }) };
    const r = { xr: { addEventListener() {}, setReferenceSpaceType() {}, setFoveation() {}, setFramebufferScaleFactor() {}, setSession: async () => {}, getReferenceSpace: () => ref, getBaseLayer: () => null, getBinding: () => null }, setPixelRatio() {}, getPixelRatio: () => 1, setClearAlpha() {} };
    let told = 0; const m = new XRSessionManager(r, { onStart() {}, onEnd() {}, onReset: () => { told++; } });
    const session = { addEventListener() {}, supportedFrameRates: [72], updateTargetFrameRate: async () => {}, requestReferenceSpace: async () => bounded, end: async () => {} };
    await m.start('vr', session); await new Promise((f) => setTimeout(f, 5));
    const first = m.playArea(frame); assert.ok(first && Math.abs(first.spot.x) < 0.55 && Math.abs(first.spot.room - 1) < 0.1, JSON.stringify(first && first.spot));
    for (let i = 0; i < 400; i++) { now += 14; m.playArea(frame); }              // (it is known, and asked for only now and then)
    // Held 0.9 m to the right: the word first, the poses in the new space 12 frames later.
    heard['ref:reset'](); assert.equal(told, 1); let right = -1;
    for (let i = 0; i < 60; i++) {
      now += 14; if (i === 12) at.x = 0.9;
      const A = m.playArea(frame); assert.ok(A, `none told, ${i} frames after`);
      if (i > 12 && right < 0 && Math.abs(A.poly[0].x + 2.4) < 1e-9) right = i;
    }
    assert.ok(right > 0 && right <= 12 + 16, `told in the new space ${right - 12} frames after it came`);
  } finally { performance.now = was; }
});
