// A game from the menu to its result (src/game/modes.js, the parts of game.js that start, leave and carry on a game,
// season.js), with sessions that play a script of balls instead of cricket: a tie goes to a super over, and to another;
// a cup is played to its end; and a match left after any ball, on any card, and carried on after the page has been
// closed ends exactly as if it had never been left.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
// (the cards and the coin draw on canvases: a stand-in document)
const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 10 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
const { Game } = await import('../src/game/game.js');
const M = await import('../src/game/modes.js');
const { Season } = await import('../src/game/season.js');
const { Ceremony } = await import('../src/game/ceremony.js');
const { ViewFade } = await import('../src/game/replay.js');
const { Reviews } = await import('../src/game/reviews.js');
const { SQUADS } = await import('../src/game/squad.js');
const { TEAMS } = await import('../src/game/teams.js');
const { makeRng } = await import('../src/physics/math.js');

// What happens to ball i of an innings: g.script(session, i) -> an outcome (scoring.js record).
class Scripted {
  constructor(game, o) { Object.assign(this, o); this.game = game; this.state = 'idle'; this.isBowling = false; this.done = false; this.reviews = new Reviews(1); }
  enter() { this.game.log.push(this.title); }
  exit() {}
  update() {}
  ball() {
    const inn = this.innings, g = this.game;
    if (inn.legal % 6 === 0 && !inn.thisOver.length) inn.card.setBowler(this.isBowling ? 'You' : this.aiBowler.next(inn).bowler);
    inn.record({ runs: 0, wide: false, noBall: false, wicket: null, boundary: 0, ...g.script(this, inn.log.length) });
    g.ballScored(this, {});
    if (inn.complete) { this.done = true; this.onDone(inn); }
  }
}
class ScriptedBowling extends Scripted { constructor(g, o) { super(g, o); this.isBowling = true; } }
M.SESSIONS.Batting = Scripted; M.SESSIONS.Bowling = ScriptedBowling;

const memory = () => { const m = new Map(); return { load: (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), save: (k, v) => m.set(k, JSON.stringify(v)), remove: (k) => m.delete(k), m }; };
// The game, without what it draws: its own ways of starting, leaving and carrying on.
function newGame(store, { ceremonies = 'off', overs = 1, team = 'HK', rival = 'next', script = null } = {}) {
  const scene = new THREE.Scene(), g = Object.create(Game.prototype);
  Object.assign(g, {
    settings: { ceremonies, overs, difficulty: 'medium', sound: false, replay: 'off', team, rival, machine: { paceKmh: 130, spinType: 'none' } },
    season: new Season(store), match: null, gameOver: true, rng: makeRng(5), scene, state: 'menu', session: null, simTime: 0, clock: 0, log: [], cards: [], resultInfo: null, viewOverride: null,
    coachSeen: new Set(), input: { xr: false, desktop: { took: () => false }, left: { connected: true }, right: { connected: true } }, lastMode: null, script,
    eye: { p: new THREE.Vector3(0, 1.6, 0), q: new THREE.Quaternion() },
    ui: { menuOpen: false, quiet: null, page: 'main', closeMenu() { this.menuOpen = false; }, openMenu(p) { this.menuOpen = true; this.page = p; }, go(p) { this.page = p; }, boardCard() {}, bigSting() {} },
    startSessionObj(s) { if (this.session) this.endSession(); this.session = s; this.state = 'play'; this.ui.menuOpen = false; s.enter(); },
    endSession() { if (this.session) { this.session.exit(); this.session = null; } },
    showResult(info) { this.resultInfo = info; this.ui.openMenu('result'); this.cards.push(info.title); },
    beginViewOverride(x, z) { this.viewOverride = { x, z }; }, endViewOverride() { this.viewOverride = null; }, setEnd() {}, dressTeams() {},
    say() {}, sample() {}, cheer() {}, crowdReact() {},
  });
  g.actions = { page(p) { g.leave(); g.ui.openMenu(p); } };
  // (the menu's own two buttons: makeActions)
  g.play = (kind) => { if (g.session) g.leaveGame(); g.pickSides(kind); g.startSession(kind, { intro: true }); };
  g.leave = () => { g.ceremony.stop(); if (g.session) g.leaveGame(); g.pickSides(); g.state = 'menu'; g.ui.openMenu('main'); };
  g.replay = { active: false, pending: null, fade: new ViewFade(scene), skipHand: () => ({ buttons: { trigger: { down: false } } }) };
  g.ceremony = new Ceremony(g);
  return g;
}
// On to the next ball or the result: cards answered with their first choice, beats let run. stop(): leave it now?
function run(g, { stop = () => false, first = 0, max = 4000 } = {}) {
  const dt = 1 / 30;
  for (let i = 0; i < max; i++) {
    if (stop()) return 'left';
    if (g.ceremony.active) { g.clock += dt; g.simTime += dt; g.ceremony.input(); g.ceremony.update(dt); g.replay.fade.update(g.eye, dt); continue; }
    if (g.ui.menuOpen && g.resultInfo) {
      const r = g.resultInfo;
      if (r.choices) { g.resultInfo = null; r.choices[Math.min(first, r.choices.length - 1)].fn(); } else if (r.next && !r.cup) { g.resultInfo = null; r.next(); } else return 'result';
      continue;
    }
    if (g.session && !g.session.done) { g.session.ball(); continue; }
    if (!g.session) return 'nothing';
  }
  return 'stuck';
}
const total = (runs) => (s, i) => ({ runs: i < runs.length ? runs[i] : 0 });

test('level after both innings: a super over, the side that batted second first, and another if that is level too', () => {
  for (const ceremonies of ['off', 'on', 'short']) {
    // (n: which super over; yours and theirs, six balls each)
    const you = [[1, 2, 0, 0, 1, 1], [4, 0, 0, 0, 0, 0], [6, 0, 0, 0, 0, 2]], them = [[0, 0, 4, 1, 0, 0], [0, 2, 2, 0, 0, 0], [1, 1, 0, 0, 0, 0]];
    const g = newGame(memory(), { ceremonies });
    g.script = (s, i) => total((s.isBowling ? them : you)[g.match.n])(s, i);
    g.play('match');
    assert.equal(run(g, { first: 0 }), 'result', ceremonies);
    assert.equal(g.match.n, 2, 'two super overs');
    // who went in when: the side batting second in one goes in first in the next
    const order = g.log.map((t) => (/bowl|defend/.test(t) ? 'them' : 'you'));
    assert.equal(order.length, 6); assert.notEqual(order[0], order[1]); assert.equal(order[2], order[1]); assert.notEqual(order[2], order[3]); assert.equal(order[4], order[3]); assert.notEqual(order[4], order[5]);
    assert.match(g.resultInfo.title, /You win in a super over/);
    assert.match(g.resultInfo.lines[0], /^HK 5\/0 \(1\.0\) .* 5\/0 \(1\.0\) .*super over 8\/0 – 2\/0$/);
    const r = g.season.records; assert.equal(r.played, 1); assert.equal(r.won, 1); assert.ok(r.done.super_over); assert.equal(r.tied, 0);
    assert.equal(r.best.total.text, '5/0 v Summit Stars', 'a super over is no record total');
    assert.equal(r.runs, 5 + 4 + 8);
    assert.ok(g.gameOver); assert.equal(g.season.saved.game, null);
  }
});

test('a super over: six balls, two wickets, the best three bat, and the bowler of one does not bowl the next', () => {
  const g = newGame(memory(), {}), seen = [];
  g.script = (s, i) => {
    if (i === 0 && g.match.n) seen.push({ n: g.match.n, inn: s.innings, plan: s.aiBowler && s.aiBowler.plan.slice(), bowling: s.isBowling });
    if (g.match.n < 2) return { runs: i === 1 && g.match.n === 0 ? 4 : i < 2 ? 1 : 0, ...(i === 3 && !g.match.n ? { wicket: 'bowled' } : {}) };
    return s.isBowling ? { wicket: 'bowled' } : { runs: 6, boundary: 6 };
  };
  g.play('match'); assert.equal(run(g), 'result');
  for (const { inn } of seen) { assert.equal(inn.ballsLimit, 6); assert.equal(inn.wicketsLimit, 2); assert.equal(inn.card.batters.length, 3); }
  const yours = seen.filter((x) => !x.bowling && x.n === 1)[0], main = g.match.main.home.card;
  assert.deepEqual(yours.inn.card.batters.map((b) => b.position), M.bestThree(main));
  const plans = seen.filter((x) => !x.bowling).map((x) => x.plan[0]); assert.equal(plans.length, 2); assert.notEqual(plans[0], plans[1], 'another bowler');
  assert.equal(seen.filter((x) => x.bowling && x.n === 2)[0].inn.wickets, 2, 'two wickets end it');
});

test('the cup from the first group game to the trophy: seven sides\' results, the book, and nothing left over', () => {
  const store = memory(), g = newGame(store, { team: 'GR' });
  g.script = (s, i) => (s.isBowling ? { runs: i % 2 } : { runs: 6, boundary: 6 });
  g.season.startCup({ team: 'GR', overs: 1, seed: 11, when: 1 });
  const met = [];
  for (let k = 0; k < 5; k++) {
    const n = g.season.cupGame(); assert.ok(n, `game ${k + 1}`); met.push(n.against);
    g.play('cup');
    assert.equal(SQUADS.home.name, 'Greenvale Rangers'); assert.equal(SQUADS.away.name, TEAMS[n.against].name);
    assert.equal(run(g), 'result'); assert.ok(g.resultInfo.cup, 'the result says what it means for the cup');
    if (k < 4) assert.match(g.resultInfo.cupLine, /^Next: /); else assert.match(g.resultInfo.cupLine, /Greenvale Rangers win the Crease Cup/);
    g.resultInfo.next(); assert.equal(g.ui.page, 'cup');
  }
  assert.equal(new Set(met.slice(0, 3)).size, 3); assert.equal(g.season.cup.champion, 'GR'); assert.equal(g.season.cupGame(), null);
  const r = g.season.records; assert.equal(r.cups, 1); assert.equal(r.cupsPlayed, 1); assert.equal(r.won, 5); assert.ok(r.done.cup); assert.ok(r.done.streak3);
  assert.equal(r.fixture, 0, 'the cup has its own draw');
  assert.equal(new Season(store).cup.champion, 'GR', 'kept');
});

test('the final won: the trophy is brought out once, after the result and before its card; lost, it is not', () => {
  for (const [ceremonies, win] of [['on', true], ['short', true], ['off', true], ['on', false]]) {
    const g = newGame(memory(), { team: 'CK', ceremonies }), seen = [], play = g.ceremony.play.bind(g.ceremony); g.setTeams = () => {};
    g.ceremony.play = (name, ...a) => { seen.push(name); return play(name, ...a); };
    g.season.startCup({ team: 'CK', overs: 1, seed: 7, when: 1 });
    for (let k = 0; k < 5 && g.season.cupGame(); k++) {
      const final = g.season.cupGame().stage === 'final' || k === 4, w = win || !final; seen.length = 0;
      g.script = (s, i) => (s.isBowling === w ? { runs: i % 2 } : { runs: 6, boundary: 6 });
      g.play('cup'); assert.equal(run(g), 'result', `${ceremonies} game ${k + 1}`);
      assert.equal(seen.filter((b) => b === 'champions').length, w && k === 4 && ceremonies !== 'off' ? 1 : 0, `${ceremonies} game ${k + 1}: ${seen}`);
      if (k === 4 && w && ceremonies !== 'off') assert.equal(seen.indexOf('champions'), seen.indexOf('result') + 1);
      assert.equal(g.ceremony.trophy.on, false, 'put away'); assert.equal(g.viewOverride, null); g.resultInfo.next();
    }
    assert.equal(g.season.cup.champion === 'CK', win);
  }
});

test('left after any ball or on any card, the page closed, carried on: the same match to the same result', () => {
  // two overs a side, level, and a super over to settle it; wickets, extras and all
  const O = [{ runs: 1 }, { runs: 4, boundary: 4 }, { wide: true }, { wicket: 'bowled' }, { runs: 2 }, { noBall: true, runs: 1 }, { runs: 6, boundary: 6 }, {}, { wicket: 'caught' }, { runs: 1 }, { runs: 3 }, {}, { runs: 1 }, { runs: 2 }];
  const T = 24;
  const script = (g) => (s, i) => {
    const inn = s.innings;
    if (g.match && g.match.n) return s.isBowling ? { runs: i === 2 ? 4 : 0 } : { runs: 1 };
    if (s.kind === 'chase') return O[i % O.length];
    // (both sides make T exactly: the last ball is what is wanted, if it can be)
    const o = O[i % O.length], left = inn.ballsLeft, need = T - inn.runs;
    if (left === 1 && !o.wide && !o.noBall) return { runs: Math.max(0, Math.min(6, need)) };
    return need < 7 ? { runs: 0 } : o;
  };
  const book = (g) => { const r = JSON.parse(JSON.stringify(g.season.records)); return r; };
  for (const kind of ['match', 'cup', 'chase']) {
    const whole = newGame(memory(), { overs: 2 }); let balls = 0;
    whole.script = script(whole); if (kind === 'cup') whole.season.startCup({ team: 'HK', overs: 2, seed: 4 });
    whole.play(kind); assert.equal(run(whole), 'result');
    const want = { title: whole.resultInfo.title, lines: whole.resultInfo.lines, book: book(whole) };
    // where to stop: after ball k of the game (k up to well past its end), just as it starts, or with a card up
    let stops = 0;
    for (let k = 0; k < 60; k++) {
      const store = memory(); let g = newGame(store, { overs: 2 });
      if (kind === 'cup') g.season.startCup({ team: 'HK', overs: 2, seed: 4 });
      balls = 0; const S = script(g); g.script = (s, i) => { balls++; return S(s, i); };
      g.play(kind);
      if (run(g, { stop: () => balls >= k && !(g.ui.menuOpen && g.resultInfo && g.resultInfo.choices) }) === 'result' || g.gameOver) break;
      stops++;
      const slot = kind === 'cup' ? 'cupGame' : 'game';
      g.leave();
      if (k === 0) { assert.equal(g.season.saved[slot], null, 'nothing bowled yet: nothing to carry on'); continue; }
      // the page is closed and opened again: a new game on what was written down
      // (and the menu's overs changed meanwhile: not this game's; with and without the ceremonies; left again later on)
      g = newGame(store, { overs: 5, ceremonies: ['off', 'on', 'short'][k % 3] }); balls = 0; g.script = (s, i) => { balls++; return script(g)(s, i); };
      assert.ok(g.season.saved[slot], `${kind}: something is kept after ball ${k}`);
      assert.ok(g.resumeGame(slot));
      if (k % 4 === 1 && run(g, { stop: () => balls >= 5 }) === 'left' && !g.gameOver) { g.leave(); assert.ok(g.resumeGame(slot)); }
      assert.equal(run(g), 'result', `${kind}, left after ball ${k}`);
      assert.equal(g.resultInfo.title, want.title, `${kind}, left after ball ${k}`);
      assert.deepEqual(g.resultInfo.lines, want.lines, `${kind}, left after ball ${k}`);
      assert.deepEqual(book(g), want.book, `${kind}, left after ball ${k}: the book`);
      assert.equal(g.season.saved[slot], null, 'and nothing is left to carry on');
    }
    assert.ok(stops >= (kind === 'chase' ? 10 : 36), `${kind}: ${stops} places tried`);
  }
});

test('the side you meet: the one picked, or each of the others in turn, from Summit Stars', () => {
  const g = newGame(memory(), {}), met = [];
  g.script = () => ({ runs: 0 });
  for (let i = 0; i < 8; i++) { g.play('over'); met.push(SQUADS.away.team.id); assert.equal(run(g), 'result'); }
  assert.equal(met[0], 'SS'); assert.equal(new Set(met.slice(0, 7)).size, 7); assert.equal(met[7], 'SS'); assert.ok(!met.includes('HK'));
  g.settings.rival = 'PL'; g.play('over'); assert.equal(SQUADS.away.team.id, 'PL');
  g.settings.team = 'PL'; g.leave(); assert.notEqual(SQUADS.away.team.id, 'PL', 'never yourself'); assert.equal(SQUADS.home.team.id, 'PL');
});

test('a day-night match: the first innings in the evening, night from the break on, a super over too, also carried on', () => {
  for (const ceremonies of ['off', 'on', 'short']) {
    const store = memory(), seen = []; let balls = 0;
    // (what is asked of the light, and what each ball is played in; the first super over settles it)
    const open = (time) => {
      const g = newGame(store, { ceremonies }); g.settings.time = time;
      g.daylight = { set: (k, wait) => { assert.ok(wait > 0); if (seen.at(-1) !== k) seen.push(k); } };
      g.script = (s, i) => { balls++; assert.equal(M.lightOf(s), g.match.n || g.match.first ? 'night' : 'evening', `${ceremonies}, ball ${balls}`); return { runs: g.match.n && s.isBowling ? 0 : i < 3 ? 1 : 0 }; };
      return g;
    };
    let g = open('daynight'); g.play('match');
    assert.equal(run(g, { stop: () => balls >= 9 }), 'left'); assert.deepEqual(seen, ['evening', 'night']); g.leave();
    // (carried on with the setting back on 'surprise': the match is still a day-night one)
    g = open('surprise'); assert.ok(g.resumeGame('game')); assert.equal(run(g), 'result'); assert.equal(g.match.n, 1); assert.ok(balls > 13, 'the super over was played'); assert.deepEqual(seen, ['evening', 'night']);
  }
});

test('the pitch you see is the one you play on, older with every ball; in the menu the one to come', () => {
  const g = newGame(memory(), {}), seen = []; g.settings.pitch = 'dry';
  g.env = { setPitch: (look, now) => seen.push({ ...look, now }) }; g.daylight = { ahead() {}, set() {} }; g.script = (s) => ({ runs: s.isBowling ? 0 : 1 });
  g.ui.menuOpen = true; g.lookAhead(); g.lookAhead(); assert.equal(seen.length, 1); assert.equal(seen[0].now, true, 'at once, the first time');
  g.play('match'); assert.equal(run(g), 'result');
  const c = seen.map((l) => l.cracks); for (let i = 1; i < c.length; i++) assert.ok(c[i] >= c[i - 1], `${i}: ${c}`); assert.ok(c.at(-1) > c[0] + 0.6 && new Set(c).size >= 7, 'a step with each ball of both innings'); assert.ok(seen.every((l) => l.dust > 0.4));
  // the result: as it was left; back in the menu: the next game's
  let n = seen.length; g.ui.page = 'result'; g.lookAhead(); assert.equal(seen.length, n);
  g.settings.pitch = 'green'; g.leave(); g.lookAhead(); assert.equal(seen.length, n + 1); assert.equal(seen.at(-1).grass, 1); assert.equal(seen.at(-1).now, false);
});

test('a chase or an over to defend is a second innings: at night on a day-night day; the nets stay as light as it is', () => {
  const g = newGame(memory(), {});
  for (const [pick, light] of [['day', 'day'], ['evening', 'evening'], ['daynight', 'night'], ['night', 'night']]) {
    g.settings.time = pick;
    for (const kind of ['chase', 'over']) { const s = M.createSession(g, kind); assert.equal(M.lightOf(s), light, `${kind} ${pick}`); }
    for (const kind of ['nets', 'bowlnets']) assert.equal(M.lightOf(M.createSession(g, kind)), pick === 'daynight' ? 'evening' : light);
  }
  g.settings.time = 'surprise'; assert.equal(M.lightOf(M.createSession(g, 'nets')), null); assert.equal(M.lightOf(M.createSession(g, 'chase')), 'day');
  g.season.records.fixture = 1; assert.equal(M.lightOf(M.createSession(g, 'chase')), 'night'); assert.equal(M.nextLight(g), 'evening');
});

test('the cup final is played under the lights, unless you have picked something else', () => {
  for (const [pick, want] of [['surprise', 'night'], ['day', 'day']]) {
    const g = newGame(memory(), { team: 'GR' }), by = []; g.settings.time = pick;
    g.season.startCup({ team: 'GR', overs: 1, seed: 11, when: 1 });
    g.script = (s, i) => { if (i === 0) by.push(M.lightOf(s)); return s.isBowling ? { runs: i % 2 } : { runs: 6, boundary: 6 }; };
    for (let k = 0; k < 5; k++) { g.play('cup'); assert.equal(run(g), 'result'); g.resultInfo.next(); }
    assert.equal(by.length, 10); assert.deepEqual(by.slice(8), [want, want]); if (pick === 'surprise') { assert.deepEqual(by.slice(6, 8), ['evening', 'night']); assert.equal(new Set(by.slice(0, 6)).size, 3); }
  }
});
