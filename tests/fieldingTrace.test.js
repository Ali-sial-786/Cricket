// The fielding logic gives exactly the same passage of play as it did before
// it was made allocation-free: seeded innings (every kind of hit, running,
// run-outs, overthrows, catches and drops, the huddle, the walk back, balls to
// the keeper), digested frame by frame (tests/fieldTrace.js). The reference
// digests were written from the unmodified code; a change to the logic that
// changes any result, however small, changes them.
// Seeds 4-6 were re-recorded once, on the owner's acceptance, when a six began to fly on over the boards
// into the stand instead of being put back at their foot (the fielders watch the ball for 30 frames after
// it crosses the rope); every passage is frame-identical up to that moment.
// Seed 2 (the spinner's field) was re-recorded once, in round 13, when the slip standing up beside the
// keeper stopped being sent to back up a ball hit into the ring (fielding.js onHit: a man from the ring
// goes): the same outcomes, the backup man differs on two hits from the eighth ball on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playPassage } from './fieldTrace.js';

const CASES = [
  [{ seed: 1, balls: 14 }, '5b821ac4', 12181],
  [{ seed: 2, balls: 14, spinner: true }, '49d1eabc', 11799],
  [{ seed: 3, balls: 14, bowlerFields: false }, 'aa95ef5f', 12050],
  [{ seed: 4, balls: 14, greedy: 2 }, '29fce07d', 12316],
  [{ seed: 5, balls: 14, spinner: true, bowlerFields: false, greedy: 1 }, '47442845', 12622],
  [{ seed: 6, balls: 14, greedy: 3 }, '44dfb8d0', 13155],
];

for (const [opts, digest, frames] of CASES) {
  test(`a seeded passage of play is unchanged, frame for frame (${JSON.stringify(opts)})`, () => {
    const r = playPassage(opts);
    assert.equal(r.frames, frames);
    assert.equal(r.digest, digest, r.outcomes.join(' | '));
  });
}
