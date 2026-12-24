// When a game is played: by day, in the evening, under the lights, or a day-night match, whose first innings is an
// evening one and whose second is at night. What each looks like is lighting.js's (TIMES), when the ground changes from one to
// the other daylight.js's. Pure JS.
//
//   timeFor(pick, n)      which one today: the one picked in Settings, or each in turn (n: games played), by day first
//   lightAt(time, late)   the light it is played in (a TIMES key). late: the second innings, a chase, a super over
//   airAt(time, late, k)  what the night does to the ball (pitches.js layFor has it bowled so), k of this innings gone
export const GAME_TIMES = {
  day: { name: 'day', line: '' },
  evening: { name: 'evening', line: 'an evening game' },
  daynight: { name: 'day-night', line: 'day-night' },
  night: { name: 'night', line: 'under the lights' },
};
// What Settings goes through, and the order the games go through when it is left to the day (four of them against the five
// pitches of pitches.js: each comes round with each).
export const TIME_PICKS = ['surprise', ...Object.keys(GAME_TIMES)], TURNS = ['day', 'daynight', 'evening', 'night'];
export function timeFor(pick, n = 0) { return GAME_TIMES[pick] ? pick : TURNS[((n % TURNS.length) + TURNS.length) % TURNS.length]; }
export const lightAt = (time, late = false) => (time === 'daynight' ? (late ? 'night' : 'evening') : GAME_TIMES[time] ? time : 'day');
// Under the lights the new ball swings more, for the first third of an innings; in the second one the dew comes down on the grass from
// then on, and a wet ball does not grip: it skids on, turns less, and a spinner is easier to play. By day and in the evening, nothing.
//   swing, grip, turn: factors (pitches.js)   spin: how much more often a spinner's ball is played wrong   dew: 0..1
const STILL = Object.freeze({ swing: 1, grip: 1, turn: 1, spin: 1, dew: 0 }), some = (v) => Math.min(1, Math.max(0, v));
export function airAt(time, late = false, k = 0) {
  if (lightAt(time, late) !== 'night') return STILL;
  const fresh = some(1 - k / 0.35), dew = late ? some((k - 0.3) / 0.4) : 0;
  return { swing: 1 + 0.3 * fresh, grip: 1 - 0.18 * dew, turn: 1 - 0.25 * dew, spin: 1 - 0.3 * dew, dew };
}
// How much less a captain who wins the toss wants to bat first: the side that chases has the dew.
export const batFirst = (time) => (lightAt(time, true) === 'night' ? 0.7 : 1);
// Said at the toss.
export const airLine = (time) => (lightAt(time, true) === 'night' ? 'early swing, dew later on' : '');
// What is said of it ('' for an ordinary day), after `sep`: " · under the lights"; of one innings (a chase): how that is.
export function timeLine(time, sep = '', innings = false) { const l = GAME_TIMES[innings ? lightAt(time, true) : time]; return l && l.line ? sep + l.line : ''; }
