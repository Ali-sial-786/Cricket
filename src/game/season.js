// What is kept between games: your records (records.js), your best at each challenge (challenges.js) and in each batting lesson (lessons.js), the cup you are in (cup.js), a game left half-way
// (matchSave.js) and who you meet next. Written to localStorage a moment after a ball is dead, never in the frame it
// is worked out in; read once, at the start.
import { loadJSON, saveJSON, removeKey } from './settings.js';
import { TEAMS, TEAM_ORDER } from './teams.js';
import * as R from './records.js';
import { newCup, nextGame, played, validCup } from './cup.js';
import { packGame, unpackGame } from './matchSave.js';
import { readBook, written } from './challenges.js';
import { readLessons, writeLesson } from './lessons.js';
import { pitchFor } from './pitches.js';
import { timeFor, lightAt } from './timeOfDay.js';

const KEY = { records: 'creasevr.records.v1', cup: 'creasevr.cup.v1', game: 'creasevr.game.v1', cupGame: 'creasevr.cupgame.v1', challenges: 'creasevr.challenges.v1', lessons: 'creasevr.lessons.v1' };
const WRITE_AFTER = 0.9;             // s after the ball
const FIRST_RIVAL = 'SS';

export class Season {
  constructor(store = { load: loadJSON, save: saveJSON, remove: removeKey }) {
    this.store = store;
    this.records = R.readRecords(store.load(KEY.records));
    if (!Number.isFinite(this.records.fixture)) this.records.fixture = 0;          // (how many games ago the round of the other seven began)
    this.challenges = readBook(store.load(KEY.challenges));                       // (your best at each challenge: challenges.js)
    this.lessons = readLessons(store.load(KEY.lessons));                          // (your stars: lessons.js)
    const c = store.load(KEY.cup); this.cup = validCup(c) ? c : null;
    this.saved = { game: store.load(KEY.game), cupGame: store.load(KEY.cupGame) };
    for (const k of ['game', 'cupGame']) if (!unpackGame(this.saved[k])) this.saved[k] = null;
    if (this.saved.cupGame && !(this.cup && nextGame(this.cup))) this.saved.cupGame = null;
    this.news = [];                                       // (what is new, to be told: tell())
    this.fresh = [];                                      // (the milestones of this game: the result card lists them)
    this.dirty = null; this.due = 0;                      // ({ records, slot, make }: what to write when it is due)
  }

  // Whom you meet: the side picked in the menu, or each of the others in turn.
  rival(team, pick = 'next') {
    if (pick !== 'next' && TEAMS[pick] && pick !== team) return pick;
    const order = TEAM_ORDER.filter((t) => t !== team), i = Math.max(0, order.indexOf(FIRST_RIVAL));
    return order[(i + this.records.fixture) % order.length];
  }
  // The pitch of your next game: the one picked in Settings, or each in turn (the cup has its own: cup.js pitchOf).
  pitch(pick) { return pitchFor(pick, this.records.fixture); }
  // And when it is played (timeOfDay.js; the cup: cup.js timeOf).
  time(pick) { return timeFor(pick, this.records.fixture); }

  // ---- during a game
  // A ball of a game is dead. session: whose innings it was; x: what the records want to know of it; make(): the game
  // as it stands, to be written down (null: a kind that is not kept).
  ball(session, o, x, make = null, slot = 'game') {
    const inn = session.innings; if (!inn) return;
    this.add((inn.batting === 'player' ? R.batted : R.bowled)(this.records, inn, o, x));
    this.dirty = { records: true, slot, make }; this.due = WRITE_AFTER;
  }
  add(news) { for (const n of news) { this.news.push(n); if (n.kind === 'milestone') this.fresh.push(n); } }
  inningsOver(inn, against) { this.add(R.inningsOver(this.records, inn, { against })); this.touch(); }
  touch() { this.dirty = this.dirty || {}; this.dirty.records = true; if (!(this.due > 0)) this.due = WRITE_AFTER; }

  // A game is over: g as records.js gameOver. slot: whose saved copy goes.
  over(g, slot = 'game') {
    this.add(R.gameOver(this.records, g));
    if (slot === 'game') this.records.fixture++;           // (the cup has its own draw)
    this.dirty = null; this.forget(slot);
    this.store.save(KEY.records, this.records);
  }

  update(dt) { if (this.dirty && (this.due -= dt) <= 0) this.write(); }
  write() {
    const d = this.dirty; if (!d) return;
    this.dirty = null; this.due = 0;
    if (d.make) { const s = d.make(); if (s) { this.saved[d.slot] = s; this.store.save(KEY[d.slot], s); } }
    if (d.records) this.store.save(KEY.records, this.records);
  }
  // The game as it stands, now (it is being left).
  keep(slot, make) { this.dirty = { records: true, slot, make }; this.write(); }
  forget(slot) { this.saved[slot] = null; this.store.remove(KEY[slot]); }
  resume(slot) { return unpackGame(this.saved[slot]); }

  // What to tell next, one at a time, a milestone before a best: { kind, title, text }, or null.
  tell() {
    if (!this.news.length) return null;
    const i = Math.max(0, this.news.findIndex((n) => n.kind === 'milestone'));
    return this.news.splice(i, 1)[0];
  }

  // A challenge is over: into its book. Returns challenges.js written().
  challengeOver(c) { const w = written(this.challenges, c); this.store.save(KEY.challenges, this.challenges); return w; }
  // A batting lesson is over: into its book. Returns lessons.js writeLesson().
  lessonOver(l) { const w = writeLesson(this.lessons, l); this.store.save(KEY.lessons, this.lessons); return w; }

  // ---- the cup
  startCup({ team, overs, seed, when = 0 }) { this.cup = newCup({ team, overs, seed, when }); this.forget('cupGame'); this.saveCup(); return this.cup; }
  cupGame() { return nextGame(this.cup); }
  cupPlayed(r) { const w = played(this.cup, r); this.saveCup(); return w; }
  endCup() { this.cup = null; this.forget('cupGame'); this.store.remove(KEY.cup); }
  saveCup() { this.store.save(KEY.cup, this.cup); }
}
// The light the ground is built in, while loading: your next game's.
export const firstLight = (settings) => lightAt(new Season().time(settings.time));
export { packGame };
