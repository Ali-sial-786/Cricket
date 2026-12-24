// The pitch: how the ball bounces, seams and turns, and how that changes as it is played on. Pure JS.
//
//   PITCHES           what each kind does (factors on the good pitch: CONFIG.surfaces, which is the balanced one number for number)
//   layPitch(key, w)  makes it the pitch everything is bowled on (the ball, the bowlers' and the batters' own reckoning, the replays'
//                     ball-tracking all read CONFIG.surfaces). w: how worn it is, 0 new .. 1 the end of the match. air: and what the
//                     night does to the ball (timeOfDay.js airAt)
//   pitchFor(pick, n) which one today: the one picked in Settings, or each in turn (n: games played), a good one first
//   strip(...)        a game's pitch as its session keeps it (session.pitch), and layFor(session): that one, as worn as it is by now
//
// A number is the same all day; a pair is [new, worn].
//   bounce  how high it comes up        grip  how much the pitch takes hold of it: pace lost on pitching (and turn with it)
//   turn    how far it turns for its spin   seam  what a bowler gets from the seam when he means to
//   nip     what it does off the seam by itself   uneven  how much one ball's bounce differs from the next's (1 sigma, a part of it)
// and what it does to the computer's batters, who know the pitch as well as anyone (aiBatter.js), but not what the next ball will do:
//   pace, spin  how much more often they play a quick bowler's or a spinner's ball wrong   late  how much worse their timing is
//   go      how much more (or less) they go for their shots while there is no target
// par: what a chase asks for on it.   bat: how often a captain who wins the toss bats.   tip, worn: what it is like, new and old.
import { CONFIG } from '../config.js';
import { clamp } from '../physics/math.js';
import { airAt } from './timeOfDay.js';

export const PITCHES = {
  balanced: { name: 'Good pitch', short: 'Good', tip: 'something in it for everyone', bounce: 1, grip: 1, turn: 1, seam: 1, nip: 1, uneven: 0,
    pace: 1, spin: 1, late: 1, go: 0, par: 1, bat: 0.5 },
  green: { name: 'Green pitch', short: 'Green', tip: 'it seams, most of all early on', worn: 'the grass has gone: it seams less', bounce: 1.03, grip: 0.95, turn: 0.85, seam: [1.35, 1.1], nip: [2.3, 1.4], uneven: 0,
    pace: [1.6, 1.25], spin: 1, late: 1, go: -0.05, par: 0.95, bat: 0.2 },
  hard: { name: 'Hard pitch', short: 'Hard', tip: 'quick, and the ball climbs', bounce: 1.12, grip: 0.75, turn: 1.15, seam: 1, nip: 0.9, uneven: 0,
    pace: 0.85, spin: 1, late: 1, go: 0.08, par: 1.05, bat: 0.5 },
  dry: { name: 'Dry pitch', short: 'Dry', tip: 'it will turn more and more', worn: 'it turns a lot, and some keep low', bounce: 0.96, grip: 1.15, turn: [1.15, 1.6], seam: 0.85, nip: 0.9, uneven: [0.03, 0.08],
    pace: 1, spin: [1.6, 2.3], late: 1, go: -0.04, par: 0.95, bat: 0.8 },
  slow: { name: 'Slow pitch', short: 'Slow', tip: 'the ball stops in it, so wait', worn: 'slower still: wait for the ball', bounce: 0.9, grip: [1.7, 2.1], turn: [0.62, 0.55], seam: 0.8, nip: 0.8, uneven: 0,
    pace: 1.15, spin: 1.25, late: [1.3, 1.45], go: -0.06, par: 0.9, bat: 0.75 },
};
export const PITCH_KEYS = Object.keys(PITCHES);
// What each looks like (render/ground.js draws it, from the good pitch's own picture): how much live grass is left on it, how far
// its cracks have opened (1: the good pitch's, new), loose dust, the shine of a rolled hard one, and the clay's colour against the
// good one's. A number, or a pair [new, worn] as above.
const LOOKS = {
  balanced: { grass: 0, cracks: [1, 1.5], dust: [0, 0.18], shine: 0, clay: [1, 1, 1] },
  green: { grass: [1, 0.62], cracks: [0.3, 0.6], dust: 0, shine: 0, clay: [0.96, 1, 0.93] },
  hard: { grass: [0.1, 0], cracks: [0.55, 0.9], dust: 0, shine: [1, 0.8], clay: [1.1, 1.12, 1.2] },
  dry: { grass: 0, cracks: [2.2, 3.4], dust: [0.45, 1], shine: 0, clay: [1.06, 0.93, 0.78] },
  slow: { grass: [0.2, 0.1], cracks: [0.5, 0.8], dust: 0, shine: 0, clay: [0.74, 0.71, 0.66] },
};
export function pitchLook(key, wear = 0) {
  const l = LOOKS[key] || LOOKS.balanced, w = clamp(wear, 0, 1), at = (v) => (Array.isArray(v) ? v[0] + (v[1] - v[0]) * w : v);
  return { grass: at(l.grass), cracks: at(l.cracks), dust: at(l.dust), shine: at(l.shine), clay: l.clay };
}
// What Settings goes through, and the order the games go through when it is left to the day.
export const PITCH_PICKS = ['surprise', ...PITCH_KEYS], DAYS = ['balanced', 'hard', 'dry', 'green', 'slow'];
export function pitchFor(pick, n = 0) { return PITCHES[pick] ? pick : DAYS[((n % DAYS.length) + DAYS.length) % DAYS.length]; }
export const pitchName = (key) => (PITCHES[key] || PITCHES.balanced).name;
// What it is like, in a line: "Dry pitch: it will turn more and more".
export function pitchLine(key, wear = 0) { const p = PITCHES[key] || PITCHES.balanced; return `${p.name}: ${(wear > 0.45 && p.worn) || p.tip}`; }

const S = CONFIG.surfaces, BASE = { bounce: S.pitch.restitution, grip: S.pitch.friction, turn: S.spinTurnScale, seam: S.seamMaxDeg, nip: S.seamRandomDeg };

const NOW = { key: 'balanced', wear: 0, pace: 1, spin: 1, late: 1, go: 0, swing: 1, dew: 0 }, DAY = airAt('day');
export const pitchNow = () => NOW;

export function layPitch(key, wear = 0, air = DAY) {
  const p = PITCHES[key] || PITCHES.balanced, w = clamp(wear, 0, 1), at = (v) => (Array.isArray(v) ? v[0] + (v[1] - v[0]) * w : v);
  S.pitch.restitution = BASE.bounce * at(p.bounce); S.pitch.friction = BASE.grip * at(p.grip) * air.grip;
  S.spinTurnScale = BASE.turn * at(p.turn) * air.turn; S.seamMaxDeg = BASE.seam * at(p.seam); S.seamRandomDeg = BASE.nip * at(p.nip);
  S.unevenBounce = at(p.uneven);
  NOW.key = PITCHES[key] ? key : 'balanced'; NOW.wear = w;
  for (const k of ['pace', 'spin', 'late', 'go']) NOW[k] = at(p[k]);
  NOW.spin *= air.spin; NOW.swing = air.swing; NOW.dew = air.dew;
  return NOW;
}

// How the computer's bowlers use it (aiBowler.js): fuller when it climbs, shorter when it does not (a bouncer is to be head high
// on any pitch); a spinner starts it wider the more it turns, so that it still comes back at the stumps.
export function lengthOn(length) { return length > 4 ? length * (1 - 0.6 * (S.pitch.restitution / BASE.bounce - 1)) : length; }
export const swingOn = (swing) => swing * NOW.swing;
export function lineOn(line, spinType, spinAmount) {
  if (spinType !== 'off' && spinType !== 'leg') return line;
  const more = (S.spinTurnScale * Math.sqrt(S.pitch.friction / BASE.grip) / BASE.turn - 1) * 0.19 * (spinAmount || 0);
  return line + (spinType === 'off' ? 0.6 : -0.6) * more;
}

// The pitch of a game, as its session keeps it: which one, how worn it is when this innings begins and by how much more at its end.
// (A match goes from new to worn over its two innings; a chase is the second half of one.)
export const strip = (key, from = 0, span = 0) => ({ key, from, span });
const gone = (session) => { const i = session && session.innings; return i && i.ballsLimit ? Math.min(1, i.legal / i.ballsLimit) : 0; };
export function wearOf(session) { const p = session && session.pitch; return p ? p.from + p.span * gone(session) : 0; }
// (six balls of a super over are nobody's new ball: they get the end of the night)
export function layFor(session) {
  const p = session && session.pitch;
  return layPitch(p ? p.key : 'balanced', wearOf(session), session && session.innings ? airAt(session.time, session.late, session.innings.ballsLimit > 6 ? gone(session) : 1) : DAY);
}
