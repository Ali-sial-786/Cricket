import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SUN_DIR, SHADOW_X, SHADOW_Z, buildLights } from '../src/render/lighting.js';
import { openFront } from '../src/render/stadium.js';

// One sun for everything: the scene's light (players, turf), the stands' and the crowd's baked light
// (env.js hands them the light's direction), the sky's disc and the ground shadows all read SUN_DIR.
test('the scene light shines from SUN_DIR, the way every baked light and the sky take it', () => {
  const root = new THREE.Group(), { sun } = buildLights(root, new THREE.Scene());
  const dir = sun.position.clone().sub(sun.target.position).normalize();      // (env.js: lights.dirs)
  assert.ok(dir.distanceTo(SUN_DIR) < 1e-6);
});

test('ground shadows fall away from the sun, along its bearing', () => {
  const sx = SUN_DIR.x, sz = SUN_DIR.z, h = Math.hypot(sx, sz);
  const dot = (SHADOW_X * sx + SHADOW_Z * sz) / (Math.hypot(SHADOW_X, SHADOW_Z) * h);
  assert.ok(dot < -0.9999, `shadow bearing ${dot}`);
  // a 1 m post's shadow is 1 / tan(elevation) long
  assert.ok(Math.abs(Math.hypot(SHADOW_X, SHADOW_Z) - h / SUN_DIR.y) < 1e-9);
});

test('open-front rows: the first, and the first behind each tier\'s gangway', () => {
  assert.equal(openFront(0, 0), true);
  assert.equal(openFront(0, 1), true);
  assert.equal(openFront(9, 0), true);       // lower gangway: rows 7-8
  assert.equal(openFront(8, 1), true);       // upper gangway: rows 6-7
  for (const r of [1, 2, 6, 8, 10, 14]) assert.equal(openFront(r, 0), false);
  for (const r of [1, 5, 9, 13]) assert.equal(openFront(r, 1), false);
});
