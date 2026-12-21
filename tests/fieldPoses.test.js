import { test } from 'node:test';
import assert from 'node:assert/strict';

const three = await import('three').catch(() => null);
const skip = three ? false : 'three.js is not installed (npm install)';

function sample(pose, phase, side) {
  const joints = {};
  const hips = { position: {} };
  pose({ bones: { hips }, hipsRest: { y: 1 }, rot(name, x) { joints[name] = x; } }, phase, side);
  return { ...joints, height: hips.position.y };
}

test('dives cushion the landing on either arm and tuck the opposite knee', { skip }, async () => {
  const { poseDive } = await import('../src/render/anim.js');
  for (let i = 0; i <= 72; ++i) {
    const l = sample(poseDive, i / 72, 1), r = sample(poseDive, i / 72, -1);
    assert.equal(l.height, r.height);
    for (const joint of ['elbow', 'knee', 'hip']) {
      assert.equal(l[joint + 'L'], r[joint + 'R']);
      assert.equal(l[joint + 'R'], r[joint + 'L']);
    }
  }
  const landing = sample(poseDive, 0.5, 1);
  assert.ok(landing.elbowL < landing.elbowR && landing.kneeR > landing.kneeL);
  assert.ok(sample(poseDive, 0.9, 1).elbowL > landing.elbowL);
});

test('pickup holds through collection and the lead arm folds through release', { skip }, async () => {
  const { posePickup, poseThrow } = await import('../src/render/anim.js');
  const low = sample(posePickup, 0.47);
  assert.deepEqual(low, sample(posePickup, 0.53));
  assert.ok(low.height < sample(posePickup, 0.35).height);
  assert.ok(low.height < sample(posePickup, 0.65).height);
  const release = sample(poseThrow, 0.62);
  assert.ok(release.elbowL < sample(poseThrow, 0.4).elbowL);
  assert.ok(release.elbowL < sample(poseThrow, 1).elbowL);
});
