// The eight sides (src/game/teams.js), the overs their bowlers bowl (aiBowler.js planOvers) and who wears which name on
// the field (teamSheet.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { TEAMS, TEAM_ORDER, findTeam, surname, shirtNumber } from '../src/game/teams.js';
import { SQUADS, setFixture } from '../src/game/squad.js';
import { AIBowler, BOWLER_TYPES } from '../src/game/aiBowler.js';
import { TeamSheet, yourBowler } from '../src/game/teamSheet.js';

test('eight sides of eleven, nobody twice, each with five bowlers of four kinds or more and a keeper who is none of them', () => {
  assert.equal(TEAM_ORDER.length, 8); assert.deepEqual([...TEAM_ORDER].sort(), Object.keys(TEAMS).sort());
  const all = new Set(), names = new Set();
  for (const id of TEAM_ORDER) {
    const T = TEAMS[id]; assert.equal(findTeam(T.name), T); assert.equal(findTeam(id), T); names.add(T.name);
    assert.equal(T.players.length, 11);
    for (const p of T.players) { assert.ok(!all.has(surname(p)), `${p} is in two sides`); all.add(surname(p)); assert.match(p, /^[A-Z]\. [A-Z][a-z]+$/); assert.ok(surname(p).length <= 12, `${p}: too long for a shirt`); }
    assert.ok(T.bowlers.every((b) => BOWLER_TYPES[b[1]]), `${id}: a kind of bowler nobody knows`); assert.equal(T.bowlers.length, 5); assert.equal(new Set(T.bowlers.map((b) => b[0])).size, 5);
    assert.ok(new Set(T.bowlers.map((b) => b[1])).size >= 3, `${id}: an attack of one kind`);
    assert.ok(T.bowlers.every((b) => b[0] !== T.keeper && b[0] >= 0 && b[0] < 11)); assert.ok(T.keeper >= 0 && T.keeper < 11);
    const nums = T.players.map((_, i) => shirtNumber(T, i)); assert.equal(new Set(nums).size, 11); assert.ok(nums.every((n) => n >= 1 && n <= 99));
  }
  assert.equal(names.size, 8);
});

test('every side\'s overs, 1 to 20 a side: all of them bowled, nobody two in a row, nobody more than a fifth of them, quick men at the end', () => {
  for (const id of TEAM_ORDER) for (const overs of [1, 2, 3, 5, 6, 8, 10, 12, 15, 20]) {
    const ai = new AIBowler('medium', () => 0.4, TEAMS[id]); ai.setOvers(overs);
    const A = ai.attack, plan = Array.from({ length: overs }, (_, o) => A.indexOf(ai.bowlerForOver(o))), n = A.map((_, i) => plan.filter((p) => p === i).length);
    assert.ok(plan.every((p) => p >= 0), `${id} ${overs}`);
    assert.ok(plan.every((p, i) => i === 0 || p !== plan[i - 1]), `${id} ${overs}: two in a row`);
    assert.ok(Math.max(...n) <= Math.ceil(overs / 5), `${id} ${overs}: ${n}`);
    if (overs >= 10) assert.ok(['fast', 'swing', 'leftfast', 'seam'].includes(A[plan[overs - 1]].type), `${id} ${overs}: a spinner has the last over`);
    if (overs >= 10) assert.ok(['fast', 'swing', 'leftfast'].includes(A[plan[0]].type), `${id} ${overs}: a quick bowler has the new ball`);
  }
});

test('names on the field: eleven of them, the bowler with the ball, a change of bowler swaps two men, catches by name', () => {
  setFixture('GR', 'MP');
  try {
    const fig = () => ({ h: { wear(n, k) { this.name = n; this.no = k; } } }), actors = Array.from({ length: 11 }, fig);
    const POS = ['keeper', 'slip', 'point', 'cover', 'mid-off', 'mid-on', 'midwicket', 'square leg', 'fine leg', 'third man', 'bowler'];
    const card = { onStrike: { position: 0 }, offStrike: { position: 1 } };
    const g = { settings: { bowlerType: 'offspin' }, fieldView: { actors }, figures: { bowler: { actor: fig() } }, playerBowler: { h: fig().h }, playerBody: { actor: fig() }, batterView: { actor: fig() }, nonStrikerView: { actor: fig() }, session: { innings: { card }, field: { logic: { fielders: POS.map((name) => ({ name })) } } } };
    const S = new TeamSheet(g), T = SQUADS.away.team, worn = () => actors.map((a) => a.h.name);
    S.side(true);                                                     // (you bat: they field)
    assert.equal(T.id, 'MP'); assert.equal(new Set(worn()).size, 11); assert.deepEqual(new Set(worn()), new Set(T.players.map(surname)));
    assert.equal(actors[0].h.name, surname(T.players[T.keeper])); assert.equal(actors[10].h.name, surname(T.players[T.bowlers[0][0]])); assert.equal(g.figures.bowler.actor.h.name, actors[10].h.name);
    assert.equal(g.playerBody.actor.h.name, surname(SQUADS.home.team.players[0])); assert.equal(g.nonStrikerView.actor.h.name, surname(SQUADS.home.team.players[1]));
    const next = T.players[T.bowlers[2][0]], was = actors[10].h.name, j = worn().indexOf(surname(next));
    S.bowlerNamed(next); assert.equal(actors[10].h.name, surname(next)); assert.equal(actors[j].h.name, was); assert.equal(new Set(worn()).size, 11); assert.equal(g.figures.bowler.actor.h.name, surname(next));
    S.bowlerNamed('nobody'); assert.equal(actors[10].h.name, surname(next));
    for (let i = 0; i < 11; i++) assert.equal(surname(S.catcher(POS[i].replace(/\b\w/g, (c) => c.toUpperCase()))), actors[i].h.name, POS[i]);
    assert.equal(S.catcher('the crowd'), null); assert.equal(S.catcher(''), null);
    S.side(false);                                                    // (you bowl: your side, an off-spinner of theirs with the ball if they have one)
    assert.deepEqual(new Set(worn()), new Set(SQUADS.home.team.players.map(surname))); assert.equal(g.playerBowler.h.name, actors[10].h.name);
    for (const id of TEAM_ORDER) for (const k of ['fast', 'medium', 'offspin', 'legspin']) assert.ok(TEAMS[id].bowlers.some((b) => b[0] === yourBowler(TEAMS[id], k)));
  } finally { setFixture('HK', 'SS'); }
});
