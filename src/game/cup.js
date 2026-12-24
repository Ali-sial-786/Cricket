// The Crease Cup: eight sides (teams.js) in two groups of four, everyone plays everyone in his group, the first two of
// each go through to the semi-finals (the winner of one group against the second of the other), then the final. Pure JS.
//
// You play your side's games; the others are worked out from how good the sides are (playedWithout) the moment yours is
// over, round by round, so the tables are always up to date with your own. The whole cup is one plain object (it is kept
// in localStorage as it is: season.js), and everything in it that is luck comes from its own seed.
import { TEAMS, TEAM_ORDER } from './teams.js';
import { wicketsForOvers } from './scoring.js';
import { GAME_TIMES } from './timeOfDay.js';

export const STAGES = ['group', 'group', 'group', 'semi', 'final'];
export const ROUND_NAMES = ['First group game', 'Second group game', 'Last group game', 'Semi-final', 'Final'];
const PAIRS = [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]];

// The cup's own dice: a number 0 .. 1 from its seed and how many it has thrown.
function dice(cup) { let t = (cup.seed + 0x6d2b79f5 * ++cup.thrown) >>> 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const gauss = (cup) => Math.sqrt(-2 * Math.log(Math.max(1e-9, dice(cup)))) * Math.cos(2 * Math.PI * dice(cup));

export function newCup({ team = 'HK', overs = 5, seed = 1, when = 0 } = {}) {
  const cup = { v: 1, team, overs, seed: seed >>> 0, thrown: 0, when, round: 0, games: [], groups: [[team], []], done: false, champion: null, out: null };
  const others = TEAM_ORDER.filter((t) => t !== team);
  for (let i = others.length - 1; i > 0; i--) { const j = Math.floor(dice(cup) * (i + 1)); [others[i], others[j]] = [others[j], others[i]]; }
  // (your first game is not against the two strongest of your group: the sides you meet get better as it goes on)
  const mine = others.slice(0, 3).sort((a, b) => strength(a) - strength(b));
  cup.groups = [[team, ...mine], others.slice(3)];
  for (let r = 0; r < 3; r++) for (let g = 0; g < 2; g++) for (const [a, b] of PAIRS[r]) cup.games.push({ round: r, group: g, a: cup.groups[g][a], b: cup.groups[g][b], res: null });
  return cup;
}
export const strength = (id) => TEAMS[id].bat + TEAMS[id].bowl;

// The pitch of your game in this round: a cup goes over all five, the four that do something in an order of its own
// (from its seed, not its dice), and the final is on a good one.
export function pitchOf(cup, round = cup.round) {
  if (round >= 4) return 'balanced';
  const L = ['green', 'hard', 'dry', 'slow'];
  let s = (cup.seed ^ 0x9e3779b9) >>> 0;
  for (let i = 3; i > 0; i--) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; const j = (s >>> 16) % (i + 1); [L[i], L[j]] = [L[j], L[i]]; }
  return L[round];
}

// When it is played: the group games by day, in the evening and as a day-night match (in an order of the cup's own), the
// semi-final a day-night one, the final under the lights; or all of it as you have picked it in Settings (what is easy on the
// eyes is yours to say, final or not).
export function timeOf(cup, pick = 'surprise', round = cup.round) {
  if (GAME_TIMES[pick]) return pick;
  return round >= 4 ? 'night' : round === 3 ? 'daynight' : ['day', 'evening', 'daynight', 'day', 'evening'][round + (cup.seed >>> 3) % 3];
}

export const yours = (cup, g) => g.a === cup.team || g.b === cup.team;
// Your next game: { round, name, against, group }, or null (you are out, or the cup is over).
export function nextGame(cup) {
  if (!cup || cup.done) return null;
  const g = cup.games.find((x) => x.round === cup.round && yours(cup, x) && !x.res);
  return g ? { round: g.round, stage: STAGES[g.round], name: ROUND_NAMES[g.round], against: g.a === cup.team ? g.b : g.a, game: g } : null;
}

// A side's line in its group's table: played, won, lost, points (two a win), net run rate (runs an over made less
// runs an over given away; a side all out is taken to have used all its overs).
export function table(cup, group) {
  const rows = cup.groups[group].map((team) => ({ team, p: 0, w: 0, l: 0, pts: 0, nrr: 0, _: [0, 0, 0, 0] }));
  const row = (t) => rows.find((r) => r.team === t);
  for (const g of cup.games) {
    if (g.round > 2 || g.group !== group || !g.res) continue;
    for (const [me, it, side] of [[g.a, g.b, 'a'], [g.b, g.a, 'b']]) {
      const r = row(me), S = g.res[side], O = g.res[side === 'a' ? 'b' : 'a'];
      void it;
      r.p++; if (g.res.win === side) { r.w++; r.pts += 2; } else r.l++;
      r._[0] += S.r; r._[1] += oversUsed(cup, S); r._[2] += O.r; r._[3] += oversUsed(cup, O);
    }
  }
  for (const r of rows) { const [a, b, c, d] = r._; r.nrr = b && d ? a / b - c / d : 0; delete r._; }
  return rows.sort((a, b) => b.pts - a.pts || b.nrr - a.nrr || strength(b.team) - strength(a.team));
}
const oversUsed = (cup, s) => (s.out ? cup.overs : s.b / 6);

// A game you had no part in: { a, b: { r, w, b, out }, win: 'a' | 'b', by }. Runs an over from the batting side's
// batting against the other's bowling, the side batting second going for the total; a tie is settled (a super over).
export function playedWithout(cup, a, b) {
  const wk = wicketsForOvers(cup.overs), balls = cup.overs * 6;
  const rate = (x, y) => Math.max(5, 10.4 - 0.12 * Math.min(20, cup.overs) + 0.7 * (TEAMS[x].bat - TEAMS[y].bowl) + (1.7 / Math.sqrt(Math.max(1, cup.overs / 5))) * gauss(cup));
  const wkts = () => Math.min(wk, Math.max(0, Math.round(wk * (0.55 + 0.22 * gauss(cup)))));
  const first = { r: Math.round(rate(a, b) * cup.overs), w: wkts(), b: balls, out: false };
  if (first.w >= wk) { first.out = true; first.b = Math.max(6, Math.round(balls * (0.75 + 0.24 * dice(cup)))); }
  const go = Math.round(rate(b, a) * cup.overs), target = first.r + 1;
  let second, win, by, so = false;
  if (go >= target) {
    second = { r: target + Math.floor(dice(cup) * 4), w: Math.min(wk - 1, wkts()), b: Math.max(6, Math.min(balls, Math.round(balls * target / Math.max(go, 1)))), out: false };
    win = 'b'; by = plural(wk - second.w, 'wicket');
  } else {
    second = { r: Math.max(4, go), w: wkts(), b: balls, out: false };
    if (second.w >= wk) { second.out = true; second.b = Math.max(6, Math.round(balls * (0.7 + 0.29 * dice(cup)))); }
    if (second.r === first.r) { so = true; win = dice(cup) < 0.5 ? 'a' : 'b'; by = 'a super over'; } else { win = 'a'; by = plural(first.r - second.r, 'run'); }
  }
  return { a: first, b: second, win, by, so };
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// Your game is over: you, them: { r, w, b (balls), out (all out) }; won: you did. The rest of the round is played, and
// the next one drawn. Returns what became of you: { through, champion, out, place } (through: you play on).
export function played(cup, { you, them, won, by = '', so = false }) {
  const n = nextGame(cup);
  if (!n) return null;
  const g = n.game, mine = g.a === cup.team ? 'a' : 'b', other = mine === 'a' ? 'b' : 'a';
  g.res = { [mine]: { ...you }, [other]: { ...them }, win: won ? mine : other, by, so };
  finishRound(cup);
  const what = { through: false, champion: false, out: false, place: 0 };
  if (cup.round < 2) { cup.round++; what.through = true; return what; }
  if (cup.round === 2) {
    const T = [table(cup, 0), table(cup, 1)];
    what.place = T[0].findIndex((r) => r.team === cup.team) + 1;
    cup.games.push({ round: 3, a: T[0][0].team, b: T[1][1].team, res: null }, { round: 3, a: T[1][0].team, b: T[0][1].team, res: null });
    cup.round = 3;
    if (what.place <= 2) { what.through = true; return what; }
    cup.out = 'group'; what.out = true; playOut(cup); return what;
  }
  if (cup.round === 3) {
    drawFinal(cup);
    if (won) { what.through = true; return what; }
    cup.out = 'semi'; what.out = true; playOut(cup); return what;
  }
  cup.done = true; cup.champion = won ? cup.team : n.against;
  if (won) what.champion = true; else { cup.out = 'final'; what.out = true; }
  return what;
}
function finishRound(cup) { for (const g of cup.games) if (g.round === cup.round && !g.res) g.res = playedWithout(cup, g.a, g.b); }
const winner = (g) => (g.res.win === 'a' ? g.a : g.b);
function drawFinal(cup) {
  const S = cup.games.filter((g) => g.round === 3);
  cup.games.push({ round: 4, a: winner(S[0]), b: winner(S[1]), res: null });
  cup.round = 4;
}
// (you are out: the others play it to the end)
function playOut(cup) {
  if (cup.round === 3) { finishRound(cup); drawFinal(cup); }
  finishRound(cup);
  cup.done = true; cup.champion = winner(cup.games.find((g) => g.round === 4));
}

// The other games of the last round played, for the page: ["SS 54/3 beat CK 49/4 by 5 runs"].
export function lastResults(cup, round = cup.done ? cup.round : cup.round - 1, withYours = false) {
  return cup.games.filter((g) => g.round === round && g.res && (withYours || !yours(cup, g))).map((g) => {
    const w = g.res.win === 'a' ? 'a' : 'b', l = w === 'a' ? 'b' : 'a', s = (k) => `${g[k]} ${g.res[k].r}/${g.res[k].w}`;
    return `${s(w)} beat ${s(l)} by ${g.res.by}`;
  });
}
// A cup read back from storage: is it one?
export function validCup(c) {
  return !!(c && c.v === 1 && TEAMS[c.team] && Array.isArray(c.games) && Array.isArray(c.groups) && c.groups.length === 2 && c.groups.every((g) => g.length === 4 && g.every((t) => TEAMS[t]))
    && c.games.every((g) => TEAMS[g.a] && TEAMS[g.b]) && c.round >= 0 && c.round <= 4);
}
