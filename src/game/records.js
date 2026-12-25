// What you have done so far: totals, bests and twenty-four milestones. Pure JS, one plain object (season.js keeps it).
// Only games count (a run chase, an over, a match, the cup), not the nets or catching practice.
//
//   batted(rec, inn, o, x), bowled(...)  after a ball (scoring.js record): o its outcome, x what else is known of it
//   inningsOver(rec, inn, ctx)           an innings ends
//   gameOver(rec, g)                     a game ends
// Each returns what is new: [{ kind: 'milestone' | 'best', id, title, text }], to be told between balls (season.js).

export const MILESTONES = [
  { id: 'first_six', group: 'bat', title: 'Into the stands', text: 'Hit a six' },
  { id: 'big_six', group: 'bat', title: 'Out of sight', text: 'Hit a six of 100 m' },
  { id: 'six_three', group: 'bat', title: 'Three in a row', text: 'Three sixes off three balls' },
  { id: 'over20', group: 'bat', title: 'Big over', text: '20 runs off one over' },
  { id: 'fifty', group: 'bat', title: 'Half-century', text: '50 for one batter' },
  { id: 'hundred', group: 'bat', title: 'Century', text: '100 for one batter' },
  { id: 'chase_last', group: 'bat', title: 'Off the last ball', text: 'Win a chase off its last ball' },
  { id: 'no_loss', group: 'bat', title: 'None down', text: 'Win a chase without losing a wicket' },
  { id: 'sixes50', group: 'bat', title: 'Fifty sixes', text: 'Hit 50 sixes in all', of: (r) => [r.sixes, 50] },
  { id: 'timber', group: 'ball', title: 'Timber', text: 'Bowl a batter out' },
  { id: 'maiden', group: 'ball', title: 'Maiden over', text: 'Bowl an over for no runs' },
  { id: 'hat_trick', group: 'ball', title: 'Hat-trick', text: 'Three wickets in three balls' },
  { id: 'five_for', group: 'ball', title: 'Five-for', text: 'Take 5 wickets in an innings' },
  { id: 'pace140', group: 'ball', title: 'Express', text: 'Bowl a ball at 140 km/h' },
  { id: 'stumped', group: 'ball', title: 'Drawn out', text: 'Have a batter stumped' },
  { id: 'wickets50', group: 'ball', title: 'Fifty wickets', text: 'Take 50 wickets in all', of: (r) => [r.wickets, 50] },
  { id: 'catch', group: 'field', title: 'Safe hands', text: 'Take a catch yourself in a game' },
  { id: 'runout', group: 'field', title: 'Short of his ground', text: 'Run a batter out' },
  { id: 'win', group: 'match', title: 'First win', text: 'Win a match' },
  { id: 'win_hard', group: 'match', title: 'The hard way', text: 'Win a match on hard' },
  { id: 'streak3', group: 'match', title: 'On a roll', text: 'Win three matches in a row', of: (r) => [Math.min(3, Math.max(r.streak, r.bestStreak)), 3] },
  { id: 'super_over', group: 'match', title: 'Steady nerves', text: 'Win a super over' },
  { id: 'all_sides', group: 'match', title: 'Beaten them all', text: 'Beat all seven other sides', of: (r) => [Object.keys(r.beaten).length, 7] },
  { id: 'cup', group: 'match', title: 'Champions', text: 'Win the Crease Cup' },
];
const BY_ID = Object.fromEntries(MILESTONES.map((m) => [m.id, m]));

export function newRecords() {
  return {
    v: 1, played: 0, won: 0, lost: 0, tied: 0, streak: 0, bestStreak: 0, chases: 0, chased: 0, overs: 0, defended: 0, cups: 0, cupsPlayed: 0, beaten: {},
    runs: 0, balls: 0, fours: 0, sixes: 0, outs: 0, fifties: 0, hundreds: 0, wickets: 0, bowled: 0, conceded: 0, catches: 0,
    best: {}, done: {},
  };
}
// Read back: whatever is missing or not a number is as new.
export function readRecords(o) {
  const r = newRecords();
  if (!o || typeof o !== 'object' || o.v !== 1) return r;
  for (const k in r) if (typeof r[k] === 'number' ? Number.isFinite(o[k]) : o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) r[k] = o[k];
  return r;
}

const done = (rec, id, news) => { if (!rec.done[id]) { rec.done[id] = 1; const m = BY_ID[id]; news.push({ kind: 'milestone', id, title: m.title, text: m.text }); } };
// A best: v beats what stood (more is better); text says it. The first one of its kind is noted, not announced.
const best = (rec, id, v, text, title, news) => {
  const was = rec.best[id];
  if (was && was.v >= v) return;
  rec.best[id] = { v, text };
  if (was) news.push({ kind: 'best', id, title, text });
};
const tail = (inn, n) => (inn.log.length >= n ? inn.log.slice(-n) : []);
const overOf = (inn) => { const l = inn.log[inn.log.length - 1]; return l ? inn.log.filter((b) => b.over === l.over) : []; };

// You batted a ball. x: { carry (m), exit (m/s off the bat) }.
export function batted(rec, inn, o, x = {}) {
  const news = [], own = o.byes || o.wide ? 0 : o.runs || 0;
  rec.runs += own; if (!o.wide) rec.balls++;
  if (o.wicket) rec.outs++;
  if (o.boundary === 4) rec.fours++;
  if (o.boundary === 6) {
    rec.sixes++;
    done(rec, 'first_six', news);
    const m = Math.round(x.carry || 0);
    if (m >= 60) best(rec, 'six', m, `${m} m`, 'Your longest six', news);
    if (m >= 100) done(rec, 'big_six', news);
    const t = tail(inn, 3); if (t.length && t.every((b) => b.boundary === 6)) done(rec, 'six_three', news);
    if (rec.sixes >= 50) done(rec, 'sixes50', news);
  }
  if (own && x.exit) { const k = Math.round(x.exit * 3.6); best(rec, 'exit', k, `${k} km/h`, 'Your hardest hit', []); }      // (kept, not announced: it would come too often)
  if (inn.thisOver.length === 0 && !o.wide && !o.noBall && overOf(inn).reduce((s, b) => s + b.total, 0) >= 20) done(rec, 'over20', news);
  const c = inn.card;
  if (c) for (const b of c.batters) {
    if (b.runs >= 50 && !b.noted50) { b.noted50 = 1; rec.fifties++; done(rec, 'fifty', news); }
    if (b.runs >= 100 && !b.noted100) { b.noted100 = 1; rec.hundreds++; done(rec, 'hundred', news); }
  }
  return news;
}

// You bowled one. x: { pace (km/h), yours (you took the catch) }.
export function bowled(rec, inn, o, x = {}) {
  const news = [], extra = o.wide || o.noBall;
  if (!extra) rec.bowled++;
  rec.conceded += (o.byes ? 0 : o.runs || 0) + (extra ? 1 : 0);
  if (x.pace) { const k = Math.round(x.pace); best(rec, 'pace', k, `${k} km/h`, 'Your fastest ball', []); if (k >= 140) done(rec, 'pace140', news); }
  if (o.wicket === 'run out') done(rec, 'runout', news);
  else if (o.wicket) {
    rec.wickets++;
    if (o.wicket === 'bowled') done(rec, 'timber', news);
    if (o.wicket === 'stumped') done(rec, 'stumped', news);
    if (o.wicket === 'caught' && x.yours) { rec.catches++; done(rec, 'catch', news); }
    const t = tail(inn, 3); if (t.length && t.every((b) => b.wicket && b.wicket !== 'run out')) done(rec, 'hat_trick', news);
    if (rec.wickets >= 50) done(rec, 'wickets50', news);
    const b = inn.card && inn.card.bowler; if (b && b.wickets >= 5) done(rec, 'five_for', news);
  }
  if (inn.thisOver.length === 0 && !extra) {
    const v = overOf(inn);
    if (v.length >= 6 && v.every((b) => !b.total || b.byes)) done(rec, 'maiden', news);
  }
  return news;
}

// An innings is over. against: the other side's name. (a super over's are not records)
export function inningsOver(rec, inn, { against = '' } = {}) {
  const news = [], c = inn.card;
  if (inn.batting === 'player') {
    best(rec, 'total', inn.runs, `${inn.scoreText} v ${against}`, 'Your highest total', news);
    if (c) { const t = c.batters.reduce((a, b) => (b.runs > a.runs ? b : a), c.batters[0]); if (t.runs) best(rec, 'score', t.runs, `${t.runs}${t.out ? '' : '*'} off ${t.balls} · ${t.name}`, 'Your highest score', news); }
  } else if (c) {
    const b = c.bowlers.find((x) => x.name === 'You');
    if (b && b.wickets) best(rec, 'figures', b.wickets * 1000 - b.runs, `${b.wickets}/${b.runs} v ${against}`, 'Your best bowling', news);
  }
  return news;
}

// A game is over. kind: 'chase' | 'over' | 'match' (cup games are matches); won, tied; against: the other side's id;
// chase: the innings you batted second in, if you did; hard; superOver: it took one; cup: 'won' | 'lost' when this game ended a cup.
export function gameOver(rec, { kind, won = false, tied = false, against = null, chase = null, hard = false, superOver = false, cup = null }) {
  const news = [];
  if (kind === 'chase') { rec.chases++; if (won) rec.chased++; }
  else if (kind === 'over') { rec.overs++; if (won) rec.defended++; }
  else {
    rec.played++;
    if (won) { rec.won++; rec.streak++; } else if (tied) { rec.tied++; } else { rec.lost++; rec.streak = 0; }
    if (rec.streak > rec.bestStreak) rec.bestStreak = rec.streak;
    if (won) {
      done(rec, 'win', news);
      if (hard) done(rec, 'win_hard', news);
      if (rec.streak >= 3) done(rec, 'streak3', news);
      if (superOver) done(rec, 'super_over', news);
      if (against) { rec.beaten[against] = (rec.beaten[against] || 0) + 1; if (Object.keys(rec.beaten).length >= 7) done(rec, 'all_sides', news); }
    }
    if (cup) { rec.cupsPlayed++; if (cup === 'won') { rec.cups++; done(rec, 'cup', news); } }
  }
  if (chase && won && !superOver) {
    if (chase.ballsLeft === 0) done(rec, 'chase_last', news);
    if (chase.wickets === 0 && chase.ballsLimit >= 12) done(rec, 'no_loss', news);
  }
  return news;
}

// The bests for the page: [label, text or '–'].
export const BESTS = [['total', 'Highest total'], ['score', 'Highest score'], ['six', 'Longest six'], ['exit', 'Hardest hit'], ['figures', 'Best bowling'], ['pace', 'Fastest ball']];
export const countDone = (rec) => MILESTONES.reduce((n, m) => n + (rec.done[m.id] ? 1 : 0), 0);
