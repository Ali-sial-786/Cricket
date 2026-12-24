// A game written down and read back (src/game/matchSave.js) goes on exactly as if it had never stopped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { packGame, unpackGame, describeGame, packInnings, unpackInnings } from '../src/game/matchSave.js';
import { Innings, wicketsForOvers, firstInningsAggression } from '../src/game/scoring.js';
import { Scorecard } from '../src/game/scorecard.js';
import { TEAMS } from '../src/game/teams.js';
import { AIBowler } from '../src/game/aiBowler.js';
import { Reviews } from '../src/game/reviews.js';
import { makeRng } from '../src/physics/math.js';

const newInnings = (over = {}) => new Innings({ balls: 60, wickets: 10, batting: 'player', label: 'Harbour Kings', card: new Scorecard(TEAMS.HK.players, { team: 'Harbour Kings' }), ...over });
const KINDS = [{ runs: 1, dir: 0.4321987 }, { runs: 4, boundary: 4, dir: -1.2 }, {}, { runs: 2 }, { runs: 6, boundary: 6, dir: 0.01 }, { wide: true }, { noBall: true, runs: 1 }, { runs: 1, byes: true, legBye: true }, { wicket: 'caught', man: 'Dane Halvorsen', fielder: 'Cover' }, { runs: 1, byes: true }, { wicket: 'run out', runs: 1, who: 'nonStriker' }, { runs: 3 }, { wicket: 'bowled' }];
const bowl = (inn, rng, names) => { inn.card.setBowler(names[Math.floor(inn.legal / 6) % names.length], 'fast'); inn.record({ ...KINDS[Math.floor(rng() * KINDS.length)] }); };

test('stopped after any ball, read back, played on: the same innings and the same card', () => {
  const names = ['A Adder', 'B Bolt', 'C Crane'];
  for (let stop = 0; stop <= 40; stop += 4) {
    const a = newInnings(), rngA = makeRng(9);
    for (let i = 0; i < stop && !a.complete; i++) bowl(a, rngA, names);
    const session = { innings: a, reviews: Object.assign(new Reviews(2), { player: 1 }), aiBowler: null };
    const back = unpackGame(JSON.parse(JSON.stringify(packGame({ kind: 'chase', session, home: 'HK', away: 'SS', when: 5 }))));
    assert.ok(back); const b = back.inn;
    assert.equal(b.scoreText, a.scoreText); assert.equal(b.overs, a.overs); assert.equal(back.reviews.player, 1);
    if (a.card.bowler) { assert.equal(b.card.bowler, b.card.bowlers.find((x) => x.name === a.card.bowler.name), 'the bowler on is one of its own bowlers'); }
    const rngB = makeRng(9); for (let i = 0; i < stop; i++) rngB();
    for (let i = 0; i < 90 && !a.complete; i++) { const r = Math.floor(rngA() * KINDS.length); for (const x of [a, b]) { x.card.setBowler(names[Math.floor(x.legal / 6) % 3], 'fast'); x.record({ ...KINDS[r] }); } }
    assert.deepEqual(JSON.parse(JSON.stringify(packInnings(b))), JSON.parse(JSON.stringify(packInnings(a))), `stopped after ${stop}`);
    assert.equal(b.card.total(), b.runs, 'the card adds up'); assert.equal(b.complete, a.complete);
  }
});

test('a match in its second innings, a super over: the first innings and the tied match come back too', () => {
  const a = newInnings(), rng = makeRng(3); while (!a.complete) bowl(a, rng, ['A Adder']);
  const b = newInnings({ batting: 'ai', target: a.runs + 1, card: new Scorecard(TEAMS.SS.players, { team: 'Summit Stars' }) });
  for (let i = 0; i < 9; i++) bowl(b, rng, ['You']);
  const match = { cup: true, round: 'Semi-final', overs: 10, n: 1, first: a, main: { home: a, away: b, homeFirst: true }, last: { home: a, away: b, homeFirst: true } };
  const back = unpackGame(JSON.parse(JSON.stringify(packGame({ kind: 'match', match, session: { innings: b }, home: 'HK', away: 'SS' }))));
  assert.equal(back.match.first.runs, a.runs); assert.ok(back.match.first instanceof Innings && back.match.first.card instanceof Scorecard);
  assert.equal(back.match.main.homeFirst, true); assert.equal(back.match.main.away.scoreText, b.scoreText); assert.equal(back.match.round, 'Semi-final');
  assert.deepEqual(back.match.first.card.topBatters(3), a.card.topBatters(3));
});

test('the bowlers go on in the same order', () => {
  const a = new AIBowler('medium', makeRng(4), TEAMS.DF), inn = newInnings();
  const order = []; for (let o = 0; o < 10; o++) { inn.legal = o * 6; order.push(a.next(inn).bowler); }
  inn.legal = 24;
  const back = unpackGame(JSON.parse(JSON.stringify(packGame({ kind: 'chase', session: { innings: inn, aiBowler: a }, home: 'HK', away: 'DF' }))));
  const b = Object.assign(new AIBowler('medium', makeRng(77), TEAMS.DF), back.bowler);
  for (let o = 4; o < 10; o++) { inn.legal = o * 6; assert.equal(b.next(inn).bowler, order[o]); }
});

test('what is not a saved game is not taken, and the menu line says where it stands', () => {
  const s = packGame({ kind: 'chase', session: { innings: newInnings({ target: 40 }) }, home: 'HK', away: 'SS' });
  assert.ok(unpackGame(s)); assert.equal(describeGame(s), 'HK 0/0 (0.0) · need 40 off 60');
  for (const bad of [null, {}, { ...s, v: 99 }, { ...s, home: 'XX' }, { ...s, inn: null }, { ...s, inn: { ...s.inn, log: 7 } }, { ...s, inn: { ...s.inn, card: null } }]) assert.equal(unpackGame(bad), null);
  assert.equal(unpackInnings(null), null);
});

test('wickets by the length of the innings, and how hard a side goes in a long one', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 8, 10, 15, 20].map(wicketsForOvers), [2, 3, 4, 5, 5, 7, 7, 10, 10, 10]);
  const at = (legal, wickets, balls = 60) => firstInningsAggression(Object.assign(newInnings({ balls, wickets: balls > 30 ? 10 : 5 }), { legal, wickets }));
  for (const w of [0, 2, 4]) for (const l of [0, 12, 29]) assert.equal(at(l, w, 30), 0.5, 'five overs or fewer: as it was');
  assert.ok(at(50, 2) > at(30, 2), 'the last overs: they go'); assert.ok(at(50, 2) > 0.8, `with wickets in hand at the end ${at(50, 2)}`);
  assert.ok(at(18, 5) < at(18, 1) - 0.2, 'wickets gone early: they rebuild'); assert.ok(at(18, 8) >= 0.15);
});

test('a game kept before there were leg byes goes on, with none so far', () => {
  const a = newInnings(); a.card.setBowler('A Adder', 'fast'); a.record({ runs: 2, byes: true });
  const kept = JSON.parse(JSON.stringify(packInnings(a))); delete kept.card.extras.legByes;
  const b = unpackInnings(kept); assert.equal(b.card.extras.legByes, 0);
  b.record({ runs: 1, byes: true, legBye: true }); assert.equal(b.card.extras.legByes, 1); assert.equal(b.card.total(), b.runs);
});
