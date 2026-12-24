// When a game is played: by day, in the evening, under the lights, or a day-night match, whose first innings is an
// evening one and whose second is at night. What each looks like is lighting.js's (TIMES), when the ground changes from one to
// the other daylight.js's. It changes nothing in the play. Pure JS.
//
//   timeFor(pick, n)      which one today: the one picked in Settings, or each in turn (n: games played), by day first
//   lightAt(time, late)   the light it is played in (a TIMES key). late: the second innings, a chase, a super over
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
// What is said of it ('' for an ordinary day), after `sep`: " · under the lights"; of one innings (a chase): how that is.
export function timeLine(time, sep = '', innings = false) { const l = GAME_TIMES[innings ? lightAt(time, true) : time]; return l && l.line ? sep + l.line : ''; }
