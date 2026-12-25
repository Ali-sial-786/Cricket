import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Innings, chaseTarget } from '../src/game/scoring.js';

test('overs, wides and boundaries are counted correctly', () => {
  const inn = new Innings({ balls: 6, wickets: 2 });
  inn.record({ runs: 4, boundary: 4 });
  inn.record({ runs: 0, wide: true });
  inn.record({ runs: 1 });
  inn.record({ runs: 6, boundary: 6 });
  assert.equal(inn.runs, 12);
  assert.equal(inn.legal, 3);
  assert.equal(inn.overs, '0.3');
  assert.equal(inn.fours, 1);
  assert.equal(inn.sixes, 1);
  inn.record({ wicket: 'bowled' });
  inn.record({ runs: 2 });
  const r = inn.record({ runs: 0 });
  assert.equal(r.overDone, true);
  assert.equal(inn.overs, '1.0');
  assert.ok(inn.complete);
});

test('chase result: won / lost / tied', () => {
  const a = new Innings({ balls: 6, wickets: 3, target: 10 });
  a.record({ runs: 6 }); a.record({ runs: 4 });
  assert.equal(a.chaseResult, 'won');
  const b = new Innings({ balls: 2, wickets: 3, target: 10 });
  b.record({ runs: 4 }); b.record({ runs: 5 });
  assert.equal(b.chaseResult, 'tied');
  const c = new Innings({ balls: 2, wickets: 1, target: 10 });
  c.record({ runs: 1 }); c.record({ wicket: 'caught' });
  assert.equal(c.chaseResult, 'lost');
});

test('chase targets scale with overs and difficulty', () => {
  assert.equal(chaseTarget('medium', 2), Math.round(1.4 * 12));
  assert.ok(chaseTarget('hard', 2) > chaseTarget('easy', 2));
});

test('the wagon wheel: a shot\'s bearing (0 straight back, + toward +x, behind the batter +-PI) and the scoring shots off the bat only', async () => {
  const { shotAngle, wagonShots } = await import('../src/game/scoring.js');
  assert.ok(Math.abs(shotAngle({ x: 0, z: -20 })) < 1e-9);
  assert.ok(Math.abs(shotAngle({ x: 10, z: 0 }) - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(Math.abs(shotAngle({ x: 0, z: 5 })) - Math.PI) < 1e-9);
  const inn = new Innings({ balls: 12, wickets: 3 });
  inn.record({ runs: 4, boundary: 4, dir: 0.5 });
  inn.record({ runs: 0, dir: 1 });                          // (a dot off the bat: not drawn)
  inn.record({ runs: 2, byes: true, dir: 0.2 });            // (byes: not off the bat)
  inn.record({ runs: 1, wide: true });
  inn.record({ runs: 6, boundary: 6, dir: -0.3 });
  inn.record({ runs: 1, wicket: 'run out', dir: 2 });       // (the completed run of a run-out counts)
  inn.record({ runs: 3 });                                  // (no direction: an old save / a ball not tracked)
  assert.deepEqual(wagonShots(inn.log), [{ a: 0.5, runs: 4, boundary: 4 }, { a: -0.3, runs: 6, boundary: 6 }, { a: 2, runs: 1, boundary: 0 }]);
});

test('leg byes: runs to the side, not to the batter and not off the bat; told apart from byes', async () => {
  const { runsText, wagonShots } = await import('../src/game/scoring.js');
  const inn = new Innings({ balls: 12, wickets: 3 });
  inn.record({ runs: 1, byes: true, legBye: true, dir: 0.4 }); inn.record({ runs: 2, byes: true }); inn.record({ runs: 0, byes: true, legBye: true });
  assert.equal(inn.runs, 3); assert.equal(inn.extras, 3); assert.equal(inn.legal, 3);
  assert.deepEqual(inn.log.map((b) => b.sym), ['1lb', '2b', '•']);
  assert.deepEqual(wagonShots(inn.log), []);
  assert.equal(runsText({ runs: 1, byes: true, leg: true }), '1 leg bye'); assert.equal(runsText({ runs: 2, byes: true, leg: true }), '2 leg byes');
  assert.equal(runsText({ runs: 3, overthrows: 1, byes: true, leg: true }), '2 leg byes + 1 overthrow');
});
