// A challenge while it is played: what you are told of each ball, a medal as it comes, and the page at the end. The rules
// are challenges.js's; the sessions call these; modes.js puts a challenge together.
import { MEDALS, CHALLENGES, nextChallenge, scoreText, written } from './challenges.js';

const MEDAL_SECS = 2.8, CALL_SECS = 1.8;

// It begins. The title card says what it is about (ceremony.js); without ceremonies this does. Returns the s it takes to read.
export function opened(g, c) {
  if (g.settings.ceremonies !== 'off') return 0;
  g.ui.prompt(`${c.def.name}\n${c.def.task}`, 3.2, MEDALS[3].color, { kind: 'info', gaze: c.def.how === 'catching' });
  return 3.2;
}

// A ball is over. r: what the challenge made of it (Challenge.ball). own: the session has a card of its own for it (a four, a
// wicket). True if there is a card up now.
export function called(g, c, r, { own = false } = {}) {
  if (r.medal) {
    const M = MEDALS[r.medal];
    g.ui.prompt(`${M.name.toUpperCase()} MEDAL\n${scoreText(c.id, c.score)}`, MEDAL_SECS, M.color, { kind: 'milestone', gaze: c.def.how === 'catching' });
    g.sample('chime', { gain: 0.6 }); g.crowdReact('milestone'); g.cheer(0.4 + 0.2 * r.medal);
    return true;
  }
  if (own || !r.text) return false;
  g.ui.prompt(pointsLine(c, r), CALL_SECS, r.color, { kind: 'info' });
  if (r.mark === 3) { g.sample('chime', { gain: 0.3 }); g.cheer(0.3); }
  return true;
}
export const plus = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`;
const pointsLine = (c, r) => (c.def.unit === 'm' || !r.pts ? r.text : `${plus(r.pts)}\n${r.text}`);
// The same in one line, for the score display.
export const callText = (c, r) => (!r.text ? '' : c.def.unit === 'm' || !r.pts ? r.text : `${plus(r.pts)} · ${r.text}`);

// The big screen of one without an innings (the others have the scoreboard).
export function boardOf(c) {
  const v = c.view();
  return [v.name.toUpperCase(), v.text, v.left ? `Ball ${v.n + 1} of ${v.balls}` : 'All done', v.goal ? `${v.goal.name}: ${v.goal.text}` : 'Gold!'];
}

// It is over: into the book, then the page (ui/challengePage.js): Again, the next one, all of them.
export function finished(g, c) {
  const S = g.season, w = S ? S.challengeOver(c) : written({ best: {}, played: 0 }, c), v = c.view(), M = MEDALS[v.medal], next = nextChallenge(c.id);
  g.marks.clear();
  if (v.medal) { g.crowdReact('milestone'); if (g.sfx && g.settings.sound) g.sfx.sting('milestone'); }
  g.showResult({
    title: M ? `${M.name} medal` : v.n && v.goal && v.score >= v.goal.at * 0.75 ? 'So close' : 'No medal yet', color: M ? M.color : '#8fa8c4',
    lines: [`${v.name} · ${c.level}`, v.text], challenge: { ...v, ...w, next, nextName: CHALLENGES[next].name },
  });
}
