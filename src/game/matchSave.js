// A game left half-way, written down so it can be carried on: whose it is, what has been scored, who is in and who has
// bowled. A session reads everything it needs from its innings (scoring.js) and its scorecard (scorecard.js), so those,
// kept after every ball, are the game. Pure JS: season.js keeps the text.
import { Innings } from './scoring.js';
import { Scorecard } from './scorecard.js';
import { TEAMS } from './teams.js';

const VERSION = 1;
const BALL = { runs: 0, wide: false, noBall: false, wicket: null, boundary: 0 };

// An innings as plain data (what is nothing is left out of its balls), and back.
export function packInnings(inn) {
  if (!inn) return null;
  const c = inn.card;
  return {
    ...inn, thisOver: inn.thisOver.slice(),
    log: inn.log.map((b) => { const o = {}; for (const k in b) if (b[k] || k === 'over') o[k] = k === 'dir' ? Math.round(b[k] * 1000) / 1000 : b[k]; return o; }),
    card: c ? { ...c, bowler: c.bowlers.indexOf(c.bowler) } : null,
  };
}
export function unpackInnings(o) {
  if (!o) return null;
  const inn = Object.assign(new Innings(), o);
  inn.log = o.log.map((b) => ({ ...BALL, total: 0, ...b }));
  if (o.card) { const c = Object.assign(new Scorecard([]), o.card); c.extras = { legByes: 0, ...c.extras }; c.bowler = c.bowlers[o.card.bowler] || null; inn.card = c; }      // (saved before leg byes were kept)
  return inn;
}
const packPair = (p) => (p ? { home: packInnings(p.home), away: packInnings(p.away), homeFirst: p.homeFirst } : null);
const unpackPair = (p) => (p ? { home: unpackInnings(p.home), away: unpackInnings(p.away), homeFirst: p.homeFirst } : null);

// The game being played. kind: 'match' | 'chase'; match: modes.js's record of it (null for a chase); session: the
// innings now. home, away: the two sides' ids. when: ms.
// stage: 'play' (that innings is being played, or has just had its last ball) | 'break' (it was the first, the other
// side's is next) | 'super' (it was the last of a tie: a super over is next).
export function packGame({ kind, match = null, session, home, away, when = 0 }) {
  const b = session.aiBowler, i = session.innings, M = match;
  const stage = M && M.last && (i === M.last.home || i === M.last.away) ? 'super' : M && i === M.first ? 'break' : 'play';
  return {
    v: VERSION, kind, home, away, when, stage,
    match: match ? { ...match, first: packInnings(match.first), main: packPair(match.main), last: packPair(match.last) } : null,
    inn: packInnings(session.innings), pitch: session.pitch ? session.pitch.key : 'balanced', time: session.time || 'day',
    reviews: session.reviews ? { player: session.reviews.player, ai: session.reviews.ai } : null,
    bowler: b ? { offset: b.offset, plan: b.plan, planFor: b.planFor } : null,
  };
}
// { kind, home, away, stage, match, inn, reviews, bowler } to play on with, or null if it is not one that can be.
export function unpackGame(o) {
  try {
    if (!o || o.v !== VERSION || !TEAMS[o.home] || !TEAMS[o.away] || !o.inn || !Number.isFinite(o.inn.runs) || !Array.isArray(o.inn.log) || !o.inn.card) return null;
    const m = o.match;
    return {
      kind: o.kind, home: o.home, away: o.away, stage: o.stage, reviews: o.reviews, bowler: o.bowler, pitch: o.pitch || 'balanced', time: o.time || 'day',
      match: m ? { ...m, first: unpackInnings(m.first), main: unpackPair(m.main), last: unpackPair(m.last) } : null,
      inn: unpackInnings(o.inn),
    };
  } catch { return null; }
}
// What the menu says of it: "HK 34/2 (3.2) · need 20 off 10", or shorter "HK 34/2 v SS".
export function describeGame(o, brief = false) {
  if (!o || !o.inn) return '';
  const i = o.inn, side = TEAMS[i.batting === 'player' ? o.home : o.away], left = i.ballsLimit - i.legal;
  if (brief) return `${side.short} ${i.runs}/${i.wickets} v ${TEAMS[i.batting === 'player' ? o.away : o.home].short}`;
  const s = `${side.short} ${i.runs}/${i.wickets} (${Math.floor(i.legal / 6)}.${i.legal % 6})`;
  return i.target != null ? `${s} · need ${Math.max(0, i.target - i.runs)} off ${left}` : `${s} · ${left} balls left`;
}
