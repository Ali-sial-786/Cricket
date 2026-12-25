// Records and milestones (src/game/records.js), and what is kept between games (src/game/season.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/game/records.js';
import { Season, packGame } from '../src/game/season.js';
import { Innings } from '../src/game/scoring.js';
import { Scorecard } from '../src/game/scorecard.js';
import { TEAMS } from '../src/game/teams.js';

const bat = (o = {}) => new Innings({ balls: 30, wickets: 5, batting: 'player', card: new Scorecard(TEAMS.HK.players, { team: 'Harbour Kings' }), ...o });
const bowl = (o = {}) => { const i = new Innings({ balls: 30, wickets: 5, batting: 'ai', card: new Scorecard(TEAMS.SS.players, { team: 'Summit Stars' }), ...o }); i.card.setBowler('You'); return i; };
const go = (rec, inn, balls) => balls.flatMap(([o, x]) => { inn.record({ ...o }); return (inn.batting === 'player' ? R.batted : R.bowled)(rec, inn, inn.log[inn.log.length - 1], x); });
const ids = (news) => news.map((n) => n.id);
const SIX = [{ runs: 6, boundary: 6 }, { carry: 80, exit: 38 }];

test('twenty-four milestones, each with its own name and what it takes', () => {
  assert.equal(R.MILESTONES.length, 24);
  for (const k of ['id', 'title', 'text']) assert.equal(new Set(R.MILESTONES.map((m) => m[k])).size, 24, k);
});

test('batting: sixes, a big over, a fifty', () => {
  const rec = R.newRecords(), inn = bat();
  assert.deepEqual(ids(go(rec, inn, [SIX])), ['first_six']);
  assert.deepEqual(ids(go(rec, inn, [[{ runs: 6, boundary: 6 }, { carry: 104 }]])), ['six', 'big_six'], 'longer than the first, and a hundred metres');
  assert.deepEqual(ids(go(rec, inn, [SIX])), ['six_three']);
  assert.deepEqual(ids(go(rec, inn, [[{ runs: 2 }], [{ wide: true, runs: 1 }], [{}]])), []);
  assert.deepEqual(ids(go(rec, inn, [[{ runs: 4, boundary: 4 }]])), ['over20'], 'told when the over is done');
  const news = go(rec, inn, [SIX, SIX, SIX, SIX, SIX]);
  assert.deepEqual(ids(news), ['fifty']); assert.equal(rec.fifties, 1);
  go(rec, inn, [[{ runs: 1 }]]); assert.equal(rec.fifties, 1, 'once an innings a batter');
  assert.equal(rec.runs, 18 + 2 + 4 + 30 + 1, 'the wide and its run are not yours');
  assert.equal(rec.sixes, 8); assert.equal(rec.best.six.v, 104); assert.equal(rec.best.exit.v, 137);
});

test('bowling: a hat-trick, five wickets, a maiden, a quick one', () => {
  const rec = R.newRecords(), inn = bowl(), W = (wicket, x) => [{ wicket }, x];
  assert.deepEqual(ids(go(rec, inn, [W('bowled', { pace: 131 })])), ['timber']);
  assert.deepEqual(ids(go(rec, inn, [W('caught', { yours: true, pace: 141.6 })])), ['pace140', 'catch']);
  assert.deepEqual(ids(go(rec, inn, [W('run out')])), ['runout'], 'a run-out is not one of the three');
  assert.deepEqual(ids(go(rec, inn, [W('lbw'), W('stumped')])), ['stumped']);
  assert.equal(rec.wickets, 4); assert.equal(rec.catches, 1);
  const b = bowl({ wickets: 10 }), n = go(rec, b, [W('caught'), W('lbw'), W('bowled'), W('caught'), W('lbw'), [{}]]);
  assert.deepEqual(ids(n), ['hat_trick', 'five_for', 'maiden']);
  const c = bowl(); assert.deepEqual(ids(go(R.newRecords(), c, [[{}], [{}], [{}], [{ wide: true }], [{}], [{}], [{}]])), [], 'a wide spoils the maiden');
  assert.equal(rec.best.pace.v, 142);
});

test('games: a streak, a super over, the last ball, everyone beaten, the cup', () => {
  const rec = R.newRecords(), last = Object.assign(bat({ target: 40 }), { legal: 30, runs: 41, wickets: 0 });
  assert.deepEqual(ids(R.gameOver(rec, { kind: 'match', won: true, against: 'SS', chase: last, hard: true })), ['win', 'win_hard', 'chase_last', 'no_loss']);
  assert.deepEqual(ids(R.gameOver(rec, { kind: 'match', won: true, against: 'DF', superOver: true })), ['super_over']);
  assert.deepEqual(ids(R.gameOver(rec, { kind: 'match', won: true, against: 'CS' })), ['streak3']);
  R.gameOver(rec, { kind: 'match', won: false, against: 'GR' }); assert.equal(rec.streak, 0); assert.equal(rec.bestStreak, 3);
  for (const t of ['GR', 'MP', 'PL']) assert.ok(!ids(R.gameOver(rec, { kind: 'match', won: true, against: t })).includes('all_sides'));
  assert.deepEqual(ids(R.gameOver(rec, { kind: 'match', won: true, against: 'CK', cup: 'won' })), ['all_sides', 'cup']);
  assert.deepEqual([rec.played, rec.won, rec.lost, rec.cups, rec.cupsPlayed], [8, 7, 1, 1, 1]);
  R.gameOver(rec, { kind: 'chase', won: true }); R.gameOver(rec, { kind: 'over', won: false });
  assert.deepEqual([rec.played, rec.chases, rec.chased, rec.overs, rec.defended], [8, 1, 1, 1, 0]);
});

test('bests: the first of a kind is noted, a better one is news', () => {
  const rec = R.newRecords(), a = bat(), b = bat();
  go(rec, a, [[{ runs: 4, boundary: 4 }], [{ runs: 2 }]]); go(rec, b, [[{ runs: 4, boundary: 4 }], [{ runs: 3 }]]);
  assert.deepEqual(R.inningsOver(rec, a, { against: 'Summit Stars' }), []);
  assert.deepEqual(ids(R.inningsOver(rec, b, { against: 'Desert Foxes' })), ['total', 'score']);
  assert.match(rec.best.total.text, /^7\/0 v Desert Foxes$/); assert.match(rec.best.score.text, /^7\* off 2 · /);
});

const memory = () => { const m = new Map(); return { m, load: (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), save: (k, v) => { m.set(k, JSON.stringify(v)); return true; }, remove: (k) => m.delete(k) }; };

test('kept between games: written a moment after the ball, read back, gone when the game is over', () => {
  const st = memory(), s = new Season(st), inn = bat(), ses = { innings: inn };
  inn.record({ runs: 6, boundary: 6 });
  s.ball(ses, inn.log[0], { carry: 77 }, () => packGame({ kind: 'chase', session: ses, home: 'HK', away: 'SS' }));
  assert.equal(st.m.size, 0, 'not in the frame of the ball'); s.update(0.5); assert.equal(st.m.size, 0); s.update(0.5); assert.equal(st.m.size, 2);
  const again = new Season(st);
  assert.equal(again.records.sixes, 1); assert.equal(again.resume('game').inn.runs, 6);
  again.over({ kind: 'chase', won: true });
  const third = new Season(st); assert.equal(third.resume('game'), null); assert.equal(third.records.chases, 1);
  assert.equal(s.tell().id, 'first_six'); assert.equal(s.tell(), null);
});

test('the others in turn, starting with the Summit Stars, or the one picked', () => {
  const s = new Season(memory()), met = [];
  for (let i = 0; i < 7; i++) { met.push(s.rival('HK')); s.over({ kind: 'match', won: i % 2 === 0, against: met[i] }); }
  assert.equal(met[0], 'SS'); assert.equal(new Set(met).size, 7); assert.ok(!met.includes('HK'));
  assert.equal(s.rival('HK', 'PL'), 'PL'); assert.notEqual(s.rival('PL', 'PL'), 'PL');
  assert.ok(new Set(Array.from({ length: 7 }, () => { const r = s.rival('SS'); s.over({ kind: 'over' }); return r; })).size === 7);
});

test('rubbish in storage never stops the game', () => {
  const st = memory(); st.save('creasevr.records.v1', { v: 1, runs: 'many', best: 3, played: 4 }); st.save('creasevr.cup.v1', { v: 1 }); st.save('creasevr.game.v1', { v: 1, inn: 5 });
  const s = new Season(st);
  assert.equal(s.records.runs, 0); assert.equal(s.records.played, 4); assert.deepEqual(s.records.best, {}); assert.equal(s.cup, null); assert.equal(s.resume('game'), null);
});
