// The cup (src/game/cup.js): the draw, the tables, who goes through, and that your own games are the only ones that wait for you.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newCup, nextGame, played, table, playedWithout, lastResults, validCup, strength } from '../src/game/cup.js';
import { TEAMS, TEAM_ORDER, shirtNumber, surname } from '../src/game/teams.js';

const win = { you: { r: 60, w: 2, b: 30 }, them: { r: 40, w: 4, b: 30 }, won: true, by: '20 runs' };
const loss = { you: { r: 20, w: 5, b: 18, out: true }, them: { r: 60, w: 1, b: 30 }, won: false, by: '40 runs' };
const run = (cup, results) => { const seen = []; let what = null; for (const r of results) { const n = nextGame(cup); if (!n) break; seen.push(n); what = played(cup, r); } return { seen, what }; };

test('eight sides of eleven, five of them bowlers, no name or number twice', () => {
  assert.equal(TEAM_ORDER.length, 8);
  const names = TEAM_ORDER.flatMap((t) => TEAMS[t].players);
  assert.equal(new Set(names.map(surname)).size, 88, 'no two men share a surname');
  for (const id of TEAM_ORDER) {
    const T = TEAMS[id];
    assert.equal(T.id, id); assert.equal(T.players.length, 11);
    assert.equal(new Set(T.bowlers.map((b) => b[0])).size, 5);
    assert.ok(!T.bowlers.some((b) => b[0] === T.keeper), `${id}: the keeper does not bowl`);
    assert.equal(new Set(T.players.map((_, i) => shirtNumber(T, i))).size, 11, `${id}: eleven numbers`);
    assert.ok(T.players.every((p) => surname(p).length <= 12), 'a name fits the shirt');
  }
  assert.deepEqual([TEAMS.SS.sigma, TEAMS.SS.aggr, TEAMS.SS.acc, TEAMS.SS.pace], [1, 0, 0, 0], 'the standard side changes nothing');
});

test('win every game and the cup is yours, in five games against five sides', () => {
  const cup = newCup({ team: 'GR', seed: 7 });
  const { seen, what } = run(cup, [win, win, win, win, win, win]);
  assert.equal(seen.length, 5);
  assert.deepEqual(seen.map((n) => n.stage), ['group', 'group', 'group', 'semi', 'final']);
  assert.equal(new Set(seen.slice(0, 3).map((n) => n.against)).size, 3);
  assert.ok(strength(seen[0].against) <= strength(seen[2].against), 'the group gets harder');
  assert.equal(what.champion, true); assert.equal(cup.champion, 'GR'); assert.equal(cup.done, true); assert.equal(nextGame(cup), null);
  assert.equal(cup.games.length, 15); assert.ok(cup.games.every((g) => g.res), 'every game played');
});

test('lose all three and you are out; the others play it to the end', () => {
  const cup = newCup({ team: 'HK', seed: 3 });
  const { seen, what } = run(cup, [loss, loss, loss, win]);
  assert.equal(seen.length, 3); assert.equal(what.out, true); assert.equal(what.place, 4); assert.equal(cup.out, 'group');
  assert.ok(cup.done && cup.champion && cup.champion !== 'HK');
  assert.ok(cup.games.every((g) => g.res));
});

test('lose the semi-final, lose the final', () => {
  const a = newCup({ seed: 11 }); assert.equal(run(a, [win, win, win, loss]).what.out, true); assert.equal(a.out, 'semi'); assert.ok(a.done && a.champion !== 'HK');
  const b = newCup({ seed: 12 }); const r = run(b, [win, win, win, win, loss]); assert.equal(b.out, 'final'); assert.equal(r.what.champion, false); assert.equal(b.champion, r.seen[4].against);
});

test('the table: two points a win, then net run rate, all out counted as all the overs', () => {
  const cup = newCup({ team: 'HK', seed: 5 });
  played(cup, win); played(cup, loss);
  const T = table(cup, 0), me = T.find((r) => r.team === 'HK');
  assert.deepEqual([me.p, me.w, me.l, me.pts], [2, 1, 1, 2]);
  // (60 + 20 off 10 overs, 40 + 60 given away off 10)
  assert.ok(Math.abs(me.nrr - (8 - 10)) < 1e-9, `net run rate ${me.nrr}`);
  for (let i = 1; i < 4; i++) assert.ok(T[i - 1].pts > T[i].pts || (T[i - 1].pts === T[i].pts && T[i - 1].nrr >= T[i].nrr));
  assert.equal(T.reduce((s, r) => s + r.w, 0), 4); assert.equal(T.reduce((s, r) => s + r.l, 0), 4);
});

test('the games you are not in: believable scores, a winner every time, the better side more often', () => {
  const cup = newCup({ seed: 21, overs: 5 }); let better = 0; const N = 400, runs = [];
  for (let i = 0; i < N; i++) {
    const g = playedWithout(cup, i % 2 ? 'PL' : 'CS', i % 2 ? 'CS' : 'PL');
    const w = g.win === 'a', A = g.a, B = g.b;
    if (!g.so) assert.equal(w, A.r > B.r, 'who made more won');
    assert.ok(A.w <= 5 && B.w <= 5 && A.b <= 30 && B.b <= 30 && B.b >= 6);
    runs.push(A.r); if (w === !!(i % 2)) better++;
  }
  runs.sort((a, b) => a - b);
  assert.ok(runs[Math.floor(N * 0.1)] >= 20 && runs[Math.floor(N * 0.9)] <= 75, `five-over totals ${runs[Math.floor(N * 0.1)]}-${runs[Math.floor(N * 0.9)]}`);
  assert.ok(better / N > 0.6 && better / N < 0.95, `the champions beat the weakest batting side ${(100 * better / N).toFixed(0)} %`);
});

test('a cup survives being written down and read back, and a broken one is not taken', () => {
  const cup = newCup({ team: 'MP', seed: 9 }); played(cup, win);
  const again = JSON.parse(JSON.stringify(cup));
  assert.ok(validCup(again)); assert.deepEqual(nextGame(again).against, nextGame(cup).against);
  played(cup, win); played(again, win);
  assert.deepEqual(again, cup, 'and goes on exactly as it would have');
  assert.equal(lastResults(cup).length, 3);
  for (const bad of [null, {}, { ...again, team: 'XX' }, { ...again, groups: [['HK']] }, { ...again, games: 3 }]) assert.equal(validCup(bad), false);
});
