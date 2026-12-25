// Mode factory: wires sessions, innings, scorecards, AI bowler/batter and fielders.
// The presentation between pieces of play (the intro, the toss, the teams
// taking the field, the innings break, the result) is ceremony.js's: with
// Settings -> Ceremonies 'off' every path here is the plain one (cards and
// buttons), and the beats never change what is played or scored.
import { BattingSession } from './batting.js';
import { BowlingSession } from './bowling.js';
import { Innings, wicketsForOvers, chaseTarget } from './scoring.js';
import { Scorecard } from './scorecard.js';
import { SQUADS } from './squad.js';
import { packGame } from './matchSave.js';
import { TEAMS } from './teams.js';
import { AIBowler, BOWLER_TYPES, spinName } from './aiBowler.js';
import { NetBowler, netsOf } from './netBowler.js';
import { FieldController } from './fieldController.js';
import { ceremonyMode, holdSession, playerOfMatch } from './ceremony.js';
import { CatchPractice } from './catchPractice.js';
import { PITCHES, strip, pitchFor, pitchLine, pitchName } from './pitches.js';
import { pitchOf, timeOf } from './cup.js';
import { GAME_TIMES, timeFor, lightAt, timeLine, airLine, batFirst } from './timeOfDay.js';
import { CHALLENGES, MEDALS, Challenge, bestOf } from './challenges.js';
import { finished } from './challengePlay.js';
import { LESSONS, LESSON_ORDER, STARS, Lesson, lessonBest } from './lessons.js';
import { LessonSession, lessonOver } from './lessonPlay.js';

const DEFEND = { easy: 14, medium: 12, hard: 10 };
const PART_TIMER = 3;                 // the place in the eleven of a batter who bowls a bit (theirAttack)
const HOME = SQUADS.home, AWAY = SQUADS.away;
const homeCard = () => new Scorecard(HOME.batters, { team: HOME.name });
const awayCard = () => new Scorecard(AWAY.batters, { team: AWAY.name });
const fieldForBowling = (game) => new FieldController(game, { bowlerFields: false, playerBatting: false });
// The sessions' classes (a test plays the flow with stand-ins).
export const SESSIONS = { Batting: BattingSession, Bowling: BowlingSession, Lesson: LessonSession };
const bat = (game, o) => holdSession(game, new SESSIONS.Batting(game, o));
const bowl = (game, o) => holdSession(game, new SESSIONS.Bowling(game, o));

// The pitch of the game about to start (pitches.js): the one picked in Settings or today's; the nets have a good one unless you pick.
const today = (game) => (game.season ? game.season.pitch(game.settings.pitch) : pitchFor(game.settings.pitch));
const netsPitch = (game) => strip(PITCHES[game.settings.pitch] ? game.settings.pitch : 'balanced');
// When it is played (timeOfDay.js): the one picked in Settings, whatever the game's own is (one left half-way, the cup's), else
// that, else today's.
const hour = (game, own = null) => { const pick = game.settings.time; return GAME_TIMES[pick] ? pick : own || (game.season ? game.season.time(pick) : timeFor(pick)); };
// (a session, what it is played on and when; late: the second innings, a chase; the nets: as light as it is, unless one is picked)
const on = (pitch, session, time = null, late = false) => { session.pitch = pitch; session.time = time; session.late = late; return session; };
const netsTime = (game) => (GAME_TIMES[game.settings.time] ? game.settings.time : null);
export const lightOf = (session) => (session.time ? lightAt(session.time, session.late) : null);
// The light of the next game, as far as is known: yours in the cup while you look at the cup's page.
export const nextLight = (game) => lightAt(hour(game, game.ui.page === 'cup' && game.season.cupGame() ? timeOf(game.season.cup) : null));
// And its pitch: what you have in front of you in the menu.
export const nextPitch = (game) => (game.ui.page === 'cup' && game.season.cupGame() ? pitchOf(game.season.cup) : today(game));
// Settings: another time of day picked. It is seen at once, also in a game (left to the day again: that goes on as it is).
export function timePicked(game) {
  const s = game.session, M = game.match, pick = GAME_TIMES[game.settings.time] ? game.settings.time : null;
  if (s && pick) { s.time = pick; if (M && s.kind === 'match') M.time = pick; }
  game.daylight.set(s ? lightOf(s) : nextLight(game), 0.5);
}
// (what is next is known: the light changes in the first dark moment of its scenes)
const dawn = (game, light) => { if (game.daylight && light) game.daylight.set(light, 3); };

// Ceremonies on (or cards only) for this game?
const beats = (game) => !!game.ceremony && ceremonyMode(game) !== 'off';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// The end of a game: the result beat (the winning moment, the banner), then the result page.
function finale(game, info, ctx) {
  if (!beats(game)) return game.showResult(info);
  const page = () => game.showResult(info);
  game.ceremony.play('result', ctx, ctx.champion ? () => game.ceremony.play('champions', { margin: ctx.margin, xr: !!game.input.xr }, page) : page);      // (the final won: the cup, trophy.js)
}

// A new innings: with ceremonies, the take-the-field beat starts it (in the dark); else at once.
function begin(game, session, ctx = {}) {
  if (!beats(game)) return game.startSessionObj(session);
  const inn = session.innings, playerBats = !session.isBowling, card = inn && inn.card;
  const openers = card ? [card.onStrike, card.offStrike].filter(Boolean).map((b) => b.name).join(' and ') : '';
  if (game.ui && game.ui.menuOpen) game.ui.closeMenu();          // (the card it was picked on: the beat takes over)
  dawn(game, lightOf(session));
  const again = ctx.again && inn ? { score: inn.scoreText, done: inn.overs, need: inn.runsNeeded, left: inn.ballsLeft } : null;     // (carried on: where it stands)
  game.ceremony.play('takeField', {
    playerBats, openers, resumed: again, overs: inn ? inn.ballsLimit / 6 : 1, target: inn ? inn.target : null, balls: inn ? inn.ballsLimit : 0,
    batting: playerBats ? HOME.name : AWAY.name, mode: session.kind, modeName: session.title, ...ctx,
    begin: () => game.startSessionObj(session),
  });
}

export function createSession(game, kind) {
  const s = game.settings;
  const diff = s.difficulty;
  switch (kind) {
    case 'bowlnets':
      return on(netsPitch(game), bowl(game, { kind: 'bowlnets', title: 'Nets · Bowling' }), netsTime(game));

    case 'over': {
      const target = DEFEND[diff] || 12;
      return on(strip(today(game), 0.5), bowl(game, {
        kind: 'over', title: `Bowl an Over · defend ${target - 1}`,
        innings: new Innings({ balls: 6, wickets: 5, target, batting: 'ai', card: awayCard() }),
        fielders: fieldForBowling(game),
        onDone: (inn) => {
          const won = inn.runs < target;
          const info = {
            title: won ? 'Over defended!' : 'They got there',
            color: won ? '#7dff8a' : '#ff8080',
            lines: [`${inn.runs} runs conceded · ${inn.wickets} wicket${inn.wickets === 1 ? '' : 's'}`, `Over: ${inn.log.map((l) => l.sym).join('  ')}`, ...inn.card.lines({ bowlers: 1 })],
          };
          kept(game, inn, { kind: 'over', won, against: AWAY.id });
          finale(game, info, { winner: won ? 'home' : 'away', fieldingWon: won, title: won ? 'OVER DEFENDED' : `${AWAY.name.toUpperCase()} GOT THERE`, word: won ? 'DEFENDED' : 'CHASED', margin: `${inn.runs} off the over · target ${target}`, sub: info.lines[0] });
        },
      }), hour(game), true);
    }

    case 'chase':
      return chaseSession(game);

    case 'match':
      return null;          // starts with the toss: see startMatch()

    case 'challenge':       // a set task with a medal (challenges.js): the one picked on its page
      return challengeSession(game, game.challengePick);

    case 'lesson':          // a batting lesson (lessons.js): the one picked on its page
      return lessonSession(game, game.lessonPick);

    case 'catching':        // Catching practice (catchPractice.js): the drill picked on its menu page
      return new CatchPractice(game, { drill: game.catchDrill || 'mixed' });

    case 'nets':
    default:
      return on(netsPitch(game), bat(game, { kind: 'nets', title: 'Nets · Batting', ...netsBowler(game) }), netsTime(game));
  }
}

// Who bowls in the nets: the machine, or the bowler picked on their page (netBowler.js).
function netsBowler(game) {
  const s = game.settings, n = netsOf(s.nets);
  return n.by === 'machine' ? {} : { bowler: 'ai', aiBowler: new NetBowler(n, { difficulty: s.difficulty, rng: game.rng, rival: AWAY.team, own: HOME.team }) };
}

// A run chase. saved: one left half-way (matchSave.js unpackGame).
function chaseSession(game, saved = null) {
  const s = game.settings, diff = s.difficulty;
  const pitch = saved ? saved.pitch : today(game), time = hour(game, saved ? saved.time : null);
  const overs = saved ? saved.inn.ballsLimit / 6 : s.overs, target = saved ? saved.inn.target : chaseTarget(diff, overs, PITCHES[pitch].par);
  const inn = saved ? saved.inn : new Innings({ balls: overs * 6, wickets: wicketsForOvers(overs), target, batting: 'player', card: homeCard() });
  return on(strip(pitch, 0.5, 0.5), restore(bat(game, {
    kind: 'chase', title: `Run Chase · ${target} off ${overs * 6}`, innings: inn,
    bowler: 'ai', aiBowler: new AIBowler(diff, game.rng, AWAY.team).think(), fielders: new FieldController(game),
    onDone: (i) => {
      const r = i.chaseResult;
      const info = {
        title: r === 'won' ? 'Chased it down!' : r === 'tied' ? 'Tied!' : 'Fell short',
        color: r === 'won' ? '#7dff8a' : r === 'tied' ? '#ffd34d' : '#ff8080',
        lines: [`${i.scoreText} in ${i.overs} overs (target ${target})`, `4s: ${i.fours} · 6s: ${i.sixes}`, ...i.card.lines({ bowlers: 2 })],
      };
      const margin = r === 'won' ? `by ${plural(i.wicketsLeft, 'wicket')}` : r === 'tied' ? '' : `by ${plural(target - 1 - i.runs, 'run')}`;
      const potm = playerOfMatch([i], r === 'won' ? HOME.name : AWAY.name);
      if (potm) info.potm = potm;
      kept(game, i, { kind: 'chase', won: r === 'won', tied: r === 'tied', against: AWAY.id, chase: i, hard: diff === 'hard' });
      finale(game, info, { winner: r === 'won' ? 'home' : r === 'tied' ? 'tie' : 'away', fieldingWon: r === 'lost', potm, margin, word: r === 'won' ? `${HOME.short} WIN` : r === 'tied' ? 'TIED' : `${AWAY.short} WIN`, title: r === 'tied' ? 'MATCH TIED' : `${(r === 'won' ? HOME : AWAY).name.toUpperCase()} WIN ${margin.toUpperCase()}` });
    },
  }), saved), time, true);
}

// A challenge: its own balls, bowlers, field, batters, pitch and hour; what counts is what challenges.js makes of each ball.
function challengeSession(game, id) {
  const s = game.settings, def = CHALLENGES[id] || CHALLENGES.gate, level = s.difficulty;
  const c = new Challenge(id, { level, best: game.season ? bestOf(game.season.challenges, id, level) : null });
  const played = strip(def.pitch || 'balanced', ...(def.wear || [0, 0])), time = def.time || lightAt(hour(game)), title = `Challenge · ${def.name}`, o = { kind: 'challenge', title, challenge: c, onDone: () => finished(game, c) };
  const innings = (batting, card) => new Innings({ balls: def.balls, wickets: def.wickets, batting, card });
  if (def.how === 'catching') return on(played, holdSession(game, new CatchPractice(game, { drill: def.drill, kinds: def.kinds, challenge: c })), time);
  if (def.how === 'machine') return on(played, bat(game, o), time);
  if (def.how === 'mat') return on(played, bowl(game, o), time);
  if (def.how === 'attack') {
    const ai = theirAttack(game, def.bowlers);
    return on(played, bat(game, { ...o, innings: innings('player', homeCard()), bowler: 'ai', aiBowler: ai, fielders: new FieldController(game), fieldKey: def.fieldKey }), time);
  }
  const card = new Scorecard(AWAY.batters, { team: AWAY.name, order: def.order || null });
  return on(played, bowl(game, { ...o, innings: innings('ai', card), aggression: def.aggression, fielders: fieldForBowling(game) }), time);
}
// Its title card: what it is about, and what the medals take.
const introOf = (c) => ({ tag: `CHALLENGE · ${c.level.toUpperCase()}`, title: c.def.name.toUpperCase(), sub: c.def.task, color: MEDALS[3].color, chips: [1, 2, 3].map((m) => [MEDALS[m].name, c.def.goals[m - 1]]) });
// A batting lesson, at the machine on a good pitch. pick: { id, again: you have watched it already: twice with the bat, then your own six }.
function lessonSession(game, pick) {
  const level = game.settings.difficulty, id = pick && LESSONS[pick.id] ? pick.id : LESSON_ORDER[0], again = !!(pick && pick.again);
  const l = new Lesson(id, { level, best: game.season ? lessonBest(game.season.lessons, id, level) : null, ...(again ? { from: 'ghost', withBat: 2 } : {}) });
  return on(strip('balanced'), holdSession(game, new SESSIONS.Lesson(game, { lesson: l, title: `Lesson · ${l.def.name}`, onDone: () => lessonOver(game, l) })), netsTime(game));
}
const lessonIntro = (l) => ({ tag: `BATTING LESSON · ${l.level.toUpperCase()}`, title: l.def.name.toUpperCase(), sub: l.def.task, color: MEDALS[3].color, chips: ['One star', 'Two stars', 'Three stars'].map((w, i) => [w, STARS[i]]) });
// Whom you face in a challenge: 'quick' their fast bowlers, 'spin' their spinners, 'death' the one who bowls the last over.
function theirAttack(game, who) {
  const ai = new AIBowler(game.settings.difficulty, game.rng, AWAY.team);
  if (who === 'death') { ai.plan = [superBowler(ai.attack, { bowlers: [] })]; ai.planFor = 1; return ai; }
  const them = ai.attack = ai.attack.filter((b) => !!b.spinner === (who === 'spin'));
  // (a side with one spinner: nobody bowls two overs running, so one of their batters turns his arm over)
  if (them.length === 1) { const type = them[0].type === 'offspin' ? 'legspin' : 'offspin'; them.push({ type, place: PART_TIMER, name: AWAY.team.players[PART_TIMER], ...BOWLER_TYPES[type] }); }
  return ai;
}

// A session carried on from where it was left: the reviews and the bowlers' order with it.
function restore(session, saved) {
  if (!saved) return session;
  if (saved.reviews && session.reviews) Object.assign(session.reviews, saved.reviews);
  if (saved.bowler && session.aiBowler) Object.assign(session.aiBowler, saved.bowler);
  return session;
}

// ---------------------------------------------------------------- what is kept (season.js)
// An innings and, with g, the game are over: into the records.
function kept(game, inn, g = null, slot = 'game') {
  const S = game.season; if (!S) return;
  if (inn) S.inningsOver(inn, (inn.batting === 'player' ? AWAY : HOME).name);
  if (g) { S.over(g, slot); game.gameOver = true; }
}
// The game as it stands, to be carried on later: a run chase, a match, a cup game (null: not one of those).
export function gameNow(game) {
  const s = game.session, inn = s && s.innings, kind = s && s.kind;
  if (!inn || (kind !== 'chase' && kind !== 'match')) return null;
  return packGame({ kind, match: kind === 'match' ? game.match : null, session: s, home: HOME.id, away: AWAY.id, when: Date.now() });
}
export const slotOf = (game) => (game.session && game.session.kind === 'match' && game.match && game.match.cup ? 'cupGame' : 'game');

// What the intro's title card says for a mode.
export function introCtx(game, kind) {
  const s = game.settings, cup = kind === 'cup' ? game.season.cupGame() : null, overs = cup ? game.season.cup.overs : s.overs;
  const key = kind === 'cup' && cup ? pitchOf(game.season.cup) : today(game), pitch = pitchName(key), time = hour(game, cup ? timeOf(game.season.cup) : null);
  if (kind === 'chase') return { mode: 'chase', target: chaseTarget(s.difficulty, overs, PITCHES[key].par), balls: overs * 6, wickets: wicketsForOvers(overs), pitch, time: timeLine(time, '', true) };
  if (kind === 'over') return { mode: 'over', target: DEFEND[s.difficulty] || 12, pitch, time: timeLine(time, '', true) };
  return { mode: 'match', overs, wickets: wicketsForOvers(overs), toss: true, cup: cup ? cup.name : '', pitch, time: timeLine(time), light: lightAt(time) };
}

// A game started from the menu with ceremonies on: the intro, then the game
// (a match goes on to the toss); nets get their title card. Direct starts
// (Game.startSession(kind) without intro: the harness, tests) skip all this.
export function startWithIntro(game, kind) {
  const C = game.ceremony;
  if (kind === 'match' || kind === 'cup') { const c = introCtx(game, kind); dawn(game, c.light); C.play('intro', c, () => startMatch(game, { intro: true, cup: kind === 'cup' })); return; }
  if (kind === 'catching') { game.startSessionObj(createSession(game, kind)); return; }     // (its own prompt says what it is)
  if (kind === 'challenge') {
    const session = createSession(game, kind);
    dawn(game, lightOf(session));
    C.play('challenge', { ...introOf(session.challenge), begin: () => game.startSessionObj(session) });
    return;
  }
  if (kind === 'lesson') {
    const session = createSession(game, kind);
    dawn(game, lightOf(session));
    C.play('challenge', { ...lessonIntro(session.lesson), begin: () => game.startSessionObj(session) });
    return;
  }
  if (kind === 'nets' || kind === 'bowlnets') {
    const session = createSession(game, kind), B = session.aiBowler;
    if (B && beats(game)) B.told = true;              // (the title card says who he is)
    game.startSessionObj(session);
    const m = game.settings.machine;
    const sub = B ? B.line : kind === 'nets' ? `Bowling machine ${Math.round(m.paceKmh)} km/h${m.spinType !== 'none' ? ` · ${spinName(m.spinType)}-spin` : ''} · no fielders, no score` : 'Bowl at the batter · no fielders, no score';
    C.play('nets', { title: kind === 'nets' ? 'BATTING' : 'BOWLING', sub });
    return;
  }
  // (a chase, an over: straight to the fielding side's huddle in the middle, with the title)
  const session = createSession(game, kind);
  begin(game, session, { ...introCtx(game, kind), titleCard: true });
}

// ---------------------------------------------------------------- match
// The match being played (game.match): what is not in its innings. cup: it is a cup game (season.js), round: which.
// first: its first innings, once that is over. n: which super over this is (0: the match itself); main, last: the
// match's own two innings and the last pair played, { home, away, homeFirst }.
function newMatch(game, cup) {
  const c = cup && game.season ? game.season.cupGame() : null;
  return { cup: !!c, pitch: c ? pitchOf(game.season.cup) : today(game), time: hour(game, c ? timeOf(game.season.cup) : null), round: c ? c.name : '', overs: c ? game.season.cup.overs : game.settings.overs, first: null, n: 0, main: null, last: null };
}

// Coin toss, then one innings each. The call and its outcome are the same
// either way: with ceremonies (`intro`) the call is made in the middle with
// the other captain and a real coin (ceremony.js), and the cards go compact;
// without, the toss is a card.
export function startMatch(game, { intro = false, cup = false } = {}) {
  const M = game.match = newMatch(game, cup);
  dawn(game, lightAt(M.time));
  const scene = intro && beats(game) && ceremonyMode(game) === 'on', air = airLine(M.time), ground = pitchLine(M.pitch) + (air ? ` · ${air}` : '');
  const start = (youBat) => begin(game, matchInnings(game, youBat, null));
  const decide = (side) => {
    const coin = game.rng() < 0.5 ? 'heads' : 'tails';
    const won = coin === side;
    // (they know a pitch when they see one: first use of a dry one, a bowl on a green one; and at night they would rather chase)
    return { side, coin, won, aiBats: won ? null : game.rng() < PITCHES[M.pitch].bat * batFirst(M.time), pitch: pitchName(M.pitch) };
  };
  const choose = (o) => {
    if (o.won) {
      game.showResult({
        title: `${o.coin.toUpperCase()} — you win the toss`, color: '#7dff8a', toss: o.coin, compact: scene,
        lines: [`${HOME.name} v ${AWAY.name}`, `${plural(M.overs, 'over')} a side · ${wicketsForOvers(M.overs)} wickets${timeLine(M.time, ' · ')}`, ground, 'Bat first or bowl first?'], pitch: pitchLine(M.pitch), air: air && `Under the lights: ${air}`,
        choices: [
          { text: 'Bat first', fn: () => start(true) },
          { text: 'Bowl first', fn: () => start(false) },
        ],
      });
    } else if (scene) {
      // (the card on the coin said it: they bat or bowl, and on we go)
      start(!o.aiBats);
    } else {
      const aiBats = o.aiBats;
      game.showResult({
        title: `${o.coin.toUpperCase()} — ${AWAY.name} win the toss`, color: '#ffd34d', toss: o.coin,
        lines: [`${HOME.name} v ${AWAY.name}`, ground, aiBats ? 'They will bat first. You bowl.' : 'They put you in. You bat first.'],
        choices: [{ text: aiBats ? 'Take the ball' : 'Pad up', fn: () => start(!aiBats) }],
      });
    }
  };
  const call = (side) => {
    const o = decide(side);
    if (!scene) return choose(o);
    game.ui.closeMenu();
    game.ceremony.play('flip', o, () => choose(o));
  };
  const ask = () => game.showResult({
    title: M.round || 'The toss', color: '#ffd34d', toss: 'call', compact: scene,
    lines: scene ? [`${HOME.name} (you) v ${AWAY.name}`, `${AWAY.name}' captain tosses. Call it.`] : [`${HOME.name} (you) v ${AWAY.name}`, ground, 'Call it.'],
    choices: [{ text: 'Heads', fn: () => call('heads') }, { text: 'Tails', fn: () => call('tails') }],
  });
  if (scene) game.ceremony.play('toss', {}, ask);
  else ask();
}

// An innings of the match: yours (you bat) or theirs (you bowl). first: the other side's, completed, if this one is
// the chase, else null. saved: this one was left half-way (matchSave.js unpackGame).
// A super over (match.n > 0): six balls, two wickets; the three who go in are the side's best of the match, and
// their one bowler is their best with the ball (the quicks first), not the one who bowled the last super over.
function matchInnings(game, youBat, first, saved = null) {
  const M = game.match, s = game.settings, so = M.n > 0, overs = so ? 1 : M.overs;
  const side = youBat ? HOME : AWAY, target = first ? first.runs + 1 : null, half = so ? strip(M.pitch, 1) : strip(M.pitch, first ? 0.5 : 0, 0.5);
  const inn = saved ? saved.inn : new Innings({
    balls: overs * 6, wickets: so ? 2 : wicketsForOvers(overs), target, batting: youBat ? 'player' : 'ai', label: side.name,
    card: new Scorecard(side.batters, { team: side.name, order: so ? bestThree(M.main[youBat ? 'home' : 'away'].card) : null }),
  });
  M.time = hour(game, M.time || 'day');
  const what = so ? (M.n > 1 ? `Super over ${M.n}` : 'Super over') : M.round || 'Match';
  const onDone = (i) => {
    if (!so) kept(game, i);
    if (first) return matchOver(game, youBat ? i : first, youBat ? first : i, !youBat);
    M.first = i;
    dawn(game, lightAt(M.time, true));                  // (a day-night match: night has fallen)
    game.say('innings_break');
    inningsBreak(game, i, () => matchInnings(game, !youBat, i), {
      title: youBat ? `You made ${i.scoreText}` : `${AWAY.name} made ${i.scoreText}`,
      lines: [`${i.overs} overs · 4s: ${i.fours} · 6s: ${i.sixes}`, ...i.card.lines({ bowlers: youBat ? 2 : 1 }), youBat ? `Now bowl — ${AWAY.name} need ${i.runs + 1} to win.` : `Now bat — you need ${i.runs + 1} to win.`],
      nextText: youBat ? 'Bowl 2nd innings' : 'Bat 2nd innings',
      next: () => game.startSessionObj(matchInnings(game, !youBat, i)),
    });
  };
  if (youBat) {
    const ai = new AIBowler(s.difficulty, game.rng, AWAY.team).think();
    if (so && !saved) { M.soBowler = superBowler(ai.attack, M.main.home.card, M.soBowler); ai.plan = [M.soBowler]; ai.planFor = 1; }
    return on(half, restore(bat(game, { kind: 'match', title: first ? `${what} · chase ${target}` : so ? `${what} · you bat first` : `${what} · 1st innings (you bat)`, innings: inn, bowler: 'ai', aiBowler: ai, fielders: new FieldController(game), onDone }), saved), M.time, !!first || so);
  }
  return on(half, restore(bowl(game, { kind: 'match', title: first ? `${what} · defend ${first.runs}` : so ? `${what} · you bowl first` : `${what} · 1st innings (you bowl)`, innings: inn, aggression: so ? 0.85 : first ? 0.35 : 0.5, fielders: fieldForBowling(game), onDone }), saved), M.time, !!first || so);
}

// The three who bat in a super over: who made most of the match's runs (then the order they are in), as places in the eleven.
export function bestThree(card) {
  return card.batters.slice().sort((a, b) => b.runs - a.runs || a.balls - b.balls || a.position - b.position).slice(0, 3).map((b) => b.position);
}
// Who bowls it: his place in the attack (aiBowler.js); most wickets in the match, then fewest runs a ball; a quick one if there is one.
export function superBowler(attack, card, not = -1) {
  const of = (b) => card.bowlers.find((x) => x.name === b.name) || { wickets: 0, runs: 9, balls: 6 };
  const rank = (b, i) => { const f = of(b); return (i === not ? -100 : 0) + (b.spinner ? -3 : b.type === 'seam' ? -1 : 0) + f.wickets - (f.balls ? f.runs / f.balls : 1.5) * 0.8; };
  let best = 0;
  attack.forEach((b, i) => { if (rank(b, i) > rank(attack[best], best)) best = i; });
  return best;
}

// Both innings are over (home, away: yours and theirs; homeFirst: you batted first): the result, or a super over.
function matchOver(game, home, away, homeFirst, { quiet = false } = {}) {
  const M = game.match, first = homeFirst ? home : away, second = homeFirst ? away : home;
  if (M.n === 0) M.main = { home, away, homeFirst };
  M.last = { home, away, homeFirst };
  const r = second.chaseResult;                       // 'won' | 'lost' | 'tied' for the side batting second
  if (r === 'tied') return superOver(game);
  const so = M.n > 0, homeWon = homeFirst ? r === 'lost' : r === 'won', A = M.main;
  const margin = so ? 'in a super over' : r === 'won' ? `by ${plural(second.wicketsLeft, 'wicket')}` : `by ${plural(first.runs - second.runs, 'run')}`;
  game.say('result', { winner: homeWon ? 0 : 1, tie: false, by: r === 'won' ? 'wickets' : 'runs' });
  const potm = playerOfMatch(so ? [A.home, A.away, home, away] : homeFirst ? [home, away] : [away, home], homeWon ? HOME.name : AWAY.name);
  const info = {
    title: homeWon ? `You win ${margin}!` : `${AWAY.name} win ${margin}`,
    color: homeWon ? '#7dff8a' : '#ff8080',
    lines: [
      `${HOME.short} ${A.home.scoreText} (${A.home.overs})   ·   ${AWAY.short} ${A.away.scoreText} (${A.away.overs})${so ? `   ·   super over ${home.scoreText} – ${away.scoreText}` : ''}`,
      `${HOME.short}: ${A.home.card.topBatters(2).join(' · ')}`,
      `${AWAY.short}: ${A.away.card.topBatters(2).join(' · ')}`,
      `Best bowling: ${[...A.away.card.topBowlers(1), ...A.home.card.topBowlers(1)].join(' · ')}`,
    ],
  };
  if (potm) info.potm = potm;
  // (for the page: the match's own two innings, the first first, and the super over's in the same order)
  const inOrder = (p) => (A.homeFirst ? [p.home, p.away] : [p.away, p.home]);
  info.innings = inOrder(A); info.superOver = so ? inOrder({ home, away }) : null; info.winner = homeWon ? HOME.name : AWAY.name;
  const S = game.season, was = M.cup && S && S.cupGame() ? S.cup : null;
  let end = null;
  if (was) {
    const of = (i) => ({ r: i.runs, w: i.wickets, b: i.legal, out: i.wickets >= i.wicketsLimit });
    end = S.cupPlayed({ you: of(A.home), them: of(A.away), won: homeWon, by: so ? 'a super over' : margin.replace(/^by /, ''), so });
    info.cupLine = end.champion ? `${HOME.name} win the Crease Cup!` : end.out ? (end.place ? `Out of the cup: ${['', 'first', 'second', 'third', 'last'][end.place]} in the group` : `Out of the cup in the ${M.round.toLowerCase()}`) : `Next: ${S.cupGame().name.toLowerCase()} v ${TEAMS[S.cupGame().against].name}`;
    info.cup = end;
    info.nextText = 'The cup'; info.next = () => game.actions.page('cup');
  }
  // (your innings chased: the last-ball and no-wicket-lost ones)
  kept(game, null, { kind: 'match', won: homeWon, against: AWAY.id, chase: A.homeFirst ? null : A.home, hard: game.settings.difficulty === 'hard', superOver: so, cup: end && (end.champion ? 'won' : end.out ? 'lost' : null) }, M.cup ? 'cupGame' : 'game');
  if (quiet) return game.showResult(info);
  // (the side batting second won with the ball in their hands' opponents': the fielding side won when the side batting last lost)
  const fieldingWon = r === 'lost';
  finale(game, info, {
    winner: homeWon ? 'home' : 'away', fieldingWon, potm, margin,
    word: end && end.champion ? 'CHAMPIONS' : `${homeWon ? HOME.short : AWAY.short} WIN`, champion: !!(end && end.champion),
    title: end && end.champion ? `${HOME.name.toUpperCase()} WIN THE CUP` : `${(homeWon ? HOME : AWAY).name.toUpperCase()} WIN ${margin.toUpperCase()}`,
  });
}

// Level: a super over each, the side that batted second going in first; and again until there is a winner.
function superOver(game) {
  const M = game.match, homeFirst = !M.last.homeFirst, level = M.last.home.runs;
  M.n++; M.first = null;
  dawn(game, lightAt(M.time, true));
  const start = () => matchInnings(game, homeFirst, null), side = homeFirst ? HOME.name : AWAY.name;
  game.say('innings_break');
  if (!beats(game)) return game.showResult({
    title: M.n > 1 ? 'Level again!' : 'Match tied!', color: '#ffd34d',
    lines: [`${HOME.name} (you) v ${AWAY.name}`, M.n > 1 ? `The super over was level too: ${level} each.` : `${level} runs each.`, `Super over: six balls and two wickets a side. ${side} bat first.`],
    nextText: homeFirst ? 'Pad up' : 'Take the ball', next: () => game.startSessionObj(start()),
  });
  game.ceremony.play('inningsBreak', { superOver: M.n, level, first: side, team: HOME.name, chasing: side }, () => begin(game, start(), { superOver: M.n }));
}

// A game left half-way, carried on (saved: season.js resume): straight back to the middle.
export function resumeGame(game, saved) {
  if (saved.kind === 'chase') return begin(game, chaseSession(game, saved), { again: true });
  const M = game.match = saved.match, inn = saved.inn, youBat = inn.batting === 'player';
  if (!inn.complete) return begin(game, matchInnings(game, youBat, M.first, saved), { again: true });
  // (left between the last ball of an innings and what comes after it: a super over, the result, the other innings)
  if (saved.stage === 'super') return begin(game, matchInnings(game, !M.last.homeFirst, null), { superOver: M.n });
  if (saved.stage === 'play' && M.first) return matchOver(game, youBat ? inn : M.first, youBat ? M.first : inn, !youBat, { quiet: true });
  M.first = inn;
  return begin(game, matchInnings(game, !youBat, inn), { second: true });
}

// The innings break: with ceremonies a scene (the score and the target on
// the big screen, the field emptying), then the second innings takes the
// field; without, the card with its button.
function inningsBreak(game, i, next, card) {
  if (!beats(game)) return game.showResult(card);
  const c = i.card, top = c ? c.topBatters(1)[0] : '', best = c ? c.topBowlers(1)[0] : '';
  const chasing = i.batting === 'player' ? AWAY.name : HOME.name;
  game.ceremony.play('inningsBreak', {
    team: i.label || (c && c.team) || '', score: i.scoreText, overs: i.overs, target: i.runs + 1, balls: i.ballsLimit, chasing,
    best: [top && `top score ${top}`, best && `best bowling ${best}`].filter(Boolean).join(' · ') || `${i.fours} fours · ${i.sixes} sixes`,
    names: [top, best].filter(Boolean).join(' · ') || `${i.fours} fours · ${i.sixes} sixes`,      // (the big screen's row has no room for the words)
  }, () => begin(game, next(), { second: true }));
}
