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
// Seeds 2 and 5 were re-recorded once, in round 15, when a man going for a catch he has time for began to
// judge it (fielding.js planChase takeSpot / underPace): he runs to where it comes down to his hands, pulls
// up, turns to face it and waits for it, instead of sprinting to the earliest point and over-running it.
// Every outcome is the same and the same man goes for every ball; seed 2 differs from the bowler's catch
// (ball 3) on, seed 5 from mid-on's catch (ball 6, taken 10 frames later, at the chest) on, and its fine
// leg's drop (ball 10) is over 138 frames sooner (he dropped it standing under it, not running past it).
// All but seed 3 were re-recorded once more in round 16, when the keeper stopped turning to face the way he
// was moving across as he pulled up in a take (or a ball that beat him): he stays square to the pitch, so a
// dive at the end of it goes sideways, not head first down the pitch (actors.js poses it about his facing).
// Same outcomes and frame counts; the passages differ from the first keeper take on.
// Seed 5 once more in round 17: a man under a judged catch now stops within 0.12 m of his spot (was 0.35), so
// the ball comes down in front of him where his hands are, not onto his chest. Same outcomes and frame count.
// Seeds 2 and 5 once more in round 18: under a judged catch his spot is read again off the ball itself in its
// last 1.5 s and he stands 0.5 m on along its line (was 0.35), the take as it reaches his palms (TAKE_HANDS),
// so the ball comes down into his hands, not onto his forearms. Same outcomes; seed 2 is one frame longer.
// Seed 3 once in round 20: when you bowl a seamer, square leg stands back at deep midwicket (CONFIG.field.aiBatting,
// DECISIONS CM5), so he walks and fields from there. Same outcomes and frame count.
// Seeds 2 and 5 once more when the keeper standing up, and his slip, stopped getting to an edge 2 m away in the 0.15 s
// it takes to react (fielding.js catchReach: as far as their hands get in the time). The same outcomes but for one edge
// between the two of them (seed 2, ball 10), which slip now has, not the keeper; the takes come a few frames later.
// All six once more when fielders began to pick the ball up on the run (fielding.js gather, pickup.js): he takes it in his
// stride and runs on into his throw, where he used to stop dead over it. Every outcome is the same (40 passages, 560 balls,
// the old code against the new); a passage is up to 37 frames longer or shorter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playPassage } from './fieldTrace.js';

const CASES = [
  [{ seed: 1, balls: 14 }, '86e40a02', 12218],
  [{ seed: 2, balls: 14, spinner: true }, '4a757fa6', 11810],
  [{ seed: 3, balls: 14, bowlerFields: false }, '80b33466', 12042],
  [{ seed: 4, balls: 14, greedy: 2 }, '94b57228', 12305],
  [{ seed: 5, balls: 14, spinner: true, bowlerFields: false, greedy: 1 }, '0f470bfb', 12477],
  [{ seed: 6, balls: 14, greedy: 3 }, 'd5360778', 13161],
];

for (const [opts, digest, frames] of CASES) {
  test(`a seeded passage of play is unchanged, frame for frame (${JSON.stringify(opts)})`, () => {
    const r = playPassage(opts);
    assert.equal(r.frames, frames);
    assert.equal(r.digest, digest, r.outcomes.join(' | '));
  });
}
