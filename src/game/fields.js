// Where the fielding side stands, and the captain who decides it.
//
//   PLACES             every place in the field by its name, for a right-handed batter (off side = +X, the bowler's end = -Z)
//   FIELDS             the fields a captain can set: nine names each (the keeper and the bowler are always there)
//   fieldAt(key, o)    one of them as it stands for this ball: who is close, who is out, the powerplay kept to
//   Powerplay          the first three tenths of an innings: two men outside the thirty-yard circle, after it five
//   Captain            the other side's: what field he sets for the next ball (batting.js asks him when a ball is dead)
//
// Pure JS (no three.js). Fielding.setField (fielding.js) walks the men there.
import { CONFIG } from '../config.js';
import { PITCH } from '../physics/pitch.js';

const BACK = CONFIG.keeper.standBack;

// The thirty-yard circle: 27.4 m round the middle stump at each end, the two halves joined by straight lines.
export const RING_R = 27.43;
export function isOut(x, z) {
  const far = z > PITCH.battingStumpsZ ? z - PITCH.battingStumpsZ : z < PITCH.bowlingStumpsZ ? z - PITCH.bowlingStumpsZ : 0;
  return x * x + far * far > RING_R * RING_R;
}

// close: catching men near the bat: crouched as the ball is bowled, quick to react, they do not walk in.
// cordon: of those, the ones behind the stumps in the keeper's line (the slips): what goes in front of the
// wicket is not theirs. up: where they stand to a spinner, the keeper up at the stumps.
export const PLACES = {
  slip: { x: 1.5, z: BACK + 1.1, up: [0.9, 1.8], close: true, cordon: true },
  'second slip': { x: 3.3, z: BACK + 0.8, up: [2.6, 2.9], close: true, cordon: true },
  gully: { x: 8.6, z: 2.4, up: [6.4, 1.2], close: true },
  point: { x: 22, z: -1.5 }, 'backward point': { x: 20.5, z: 6.5 }, cover: { x: 19, z: -15 }, 'extra cover': { x: 16.5, z: -22 },
  'mid-off': { x: 9, z: -29 }, 'mid-on': { x: -9, z: -29 }, midwicket: { x: -23, z: -13 }, 'square leg': { x: -25, z: -1 },
  'short fine leg': { x: -15, z: 15 }, 'short third': { x: 15, z: 15 },
  'fine leg': { x: -30, z: 38 }, 'third man': { x: 30, z: 38 },
  'deep point': { x: 58, z: -5 }, 'deep cover': { x: 52, z: -36 }, 'long-off': { x: 23, z: -64 }, 'long-on': { x: -23, z: -64 },
  'deep midwicket': { x: -52, z: -32 }, 'deep square leg': { x: -58, z: -3 },
};
// The place inside the circle a man in the deep comes up to when there are too many out: the first one nobody has.
const UP = {
  'third man': ['short third', 'backward point'], 'fine leg': ['short fine leg', 'square leg'], 'deep point': ['point', 'backward point'],
  'deep cover': ['cover', 'extra cover'], 'long-off': ['mid-off', 'extra cover'], 'long-on': ['mid-on', 'midwicket'],
  'deep midwicket': ['midwicket', 'square leg'], 'deep square leg': ['square leg', 'short fine leg'],
};

// label: what it is called. men: the ones out in the deep last, the one who comes up first (powerplay) at the very end.
// tip: what it is for (told as you set it, bowling.js).
export const FIELDS = {
  standard: { label: 'Standard', tip: 'a man for everything', men: ['slip', 'point', 'cover', 'mid-off', 'mid-on', 'midwicket', 'square leg', 'fine leg', 'third man'] },
  attack: { label: 'Attacking', tip: 'slips for the edge', men: ['slip', 'second slip', 'gully', 'cover', 'mid-off', 'mid-on', 'midwicket', 'square leg', 'fine leg'] },
  spin: { label: 'Spin', tip: 'men back for the big hit', men: ['slip', 'backward point', 'cover', 'mid-on', 'midwicket', 'short fine leg', 'deep midwicket', 'long-off', 'deep square leg'] },
  sweepers: { label: 'Sweepers', men: ['backward point', 'extra cover', 'mid-off', 'midwicket', 'short fine leg', 'deep square leg', 'deep cover', 'long-on', 'third man'] },
  spread: { label: 'Spread', tip: 'save fours, give ones', men: ['short third', 'cover', 'midwicket', 'short fine leg', 'long-on', 'deep midwicket', 'long-off', 'deep point', 'deep square leg'] },
  offside: { label: 'Off side', tip: 'now bowl outside off', men: ['slip', 'backward point', 'cover', 'extra cover', 'mid-off', 'mid-on', 'midwicket', 'deep point', 'third man'] },
  legside: { label: 'Leg side', tip: 'now bowl at the stumps', men: ['point', 'cover', 'mid-off', 'mid-on', 'midwicket', 'square leg', 'deep midwicket', 'fine leg', 'deep square leg'] },
  straight: { label: 'Straight', men: ['point', 'cover', 'extra cover', 'midwicket', 'square leg', 'short fine leg', 'long-on', 'long-off', 'third man'] },
};
// The fields you can set when you bowl, in the order X goes through them.
export const YOUR_FIELDS = ['standard', 'attack', 'spread', 'offside', 'legside', 'spin'];

export const MAX_OUT = 5, MAX_OUT_POWERPLAY = 2;
// How many overs of an innings are its powerplay (T20: six of twenty; one over on its own has none).
export function powerplayOvers(overs) { return overs < 2 ? 0 : Math.max(1, Math.round(overs * 0.3)); }
// Is the next ball of this innings (scoring.js) in its powerplay?
export function inPowerplay(innings) {
  if (!innings || !innings.ballsLimit) return false;
  return innings.legal < 6 * powerplayOvers(Math.round(innings.ballsLimit / 6));
}

// A field for this ball: the nine men, [{ name, x, z, close, cordon, out }].
// spinner: the keeper and the slips stand up; powerplay: no more than two men out (the last ones named come up);
// you: you are the one bowling -- to your quicks the standard field keeps a man back at deep midwicket, under the
// computer's lofted pulls (CONFIG.field.aiBatting; DECISIONS CM5).
export function fieldAt(key, { spinner = false, powerplay = false, you = false } = {}) {
  const F = FIELDS[key] || FIELDS.standard, back = you && !spinner && key === 'standard' ? CONFIG.field.aiBatting : null;
  const men = F.men.map((name) => {
    const m = back && back[name];
    if (m) return man(m[2] || name, m[0], m[1], PLACES[name]);
    const P = PLACES[name], up = spinner && P.up;
    return man(name, up ? up[0] : P.x, up ? up[1] : P.z, P);
  });
  const most = powerplay ? MAX_OUT_POWERPLAY : MAX_OUT;
  let out = 0; for (const m of men) if (m.out) out++;
  for (let i = men.length - 1; i >= 0 && out > most; i--) {
    if (!men[i].out) continue;
    const to = (UP[men[i].name] || []).find((n) => !men.some((m) => m.name === n));
    if (!to) continue;
    men[i] = man(to, PLACES[to].x, PLACES[to].z, PLACES[to]); out--;
  }
  return men;
}
function man(name, x, z, P) { return { name, x, z, close: !!P.close, cordon: !!P.cordon, out: isOut(x, z) }; }

// Who goes where: `from` (the men, { x, z }) to `to` (the places), the shortest walks (the sum of the squares,
// so that nobody has a very long one). Returns for each man the index of his place.
export function assign(from, to) {
  const n = Math.min(from.length, to.length), at = [];
  const d = (i, j) => (from[i].x - to[j].x) ** 2 + (from[i].z - to[j].z) ** 2;
  const free = to.map((_, j) => j).slice(0, n);
  for (let i = 0; i < n; i++) at.push(free[i]);
  // (from any start, exchanging two places while that shortens the walks: nine men, a handful of rounds)
  for (let go = true, k = 0; go && k < 30; k++) {
    go = false;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      if (d(a, at[b]) + d(b, at[a]) < d(a, at[a]) + d(b, at[b]) - 1e-6) { const s = at[a]; at[a] = at[b]; at[b] = s; go = true; }
    }
  }
  return at;
}

// ---------------------------------------------------------------- where the runs go
// Shares of what a batter has scored lately: off side, leg side (behind square too) and straight (within 25 degrees
// of the bowler), each of the last `n` scoring shots counting its runs. shots: scoring.js wagon().
export function scoringAreas(shots, n = 12) {
  let off = 0, leg = 0, straight = 0, all = 0;
  for (let i = Math.max(0, shots.length - n); i < shots.length; i++) {
    const s = shots[i], w = s.runs, a = Math.abs(s.a);
    all += w;
    if (a < 25 * Math.PI / 180) straight += w; else if (s.a > 0) off += w; else leg += w;
  }
  return { off: all ? off / all : 0, leg: all ? leg / all : 0, straight: all ? straight / all : 0, n: Math.min(n, shots.length) };
}

// The other side's captain. How much he thinks depends on the level: easy sets the standard field and leaves it;
// medium goes by the match (attack with the new ball and at a new batter, men out later and at the end); hard also
// reads where you score. decide() gives a field's key for the next ball; it changes a field at the start of an
// over, for a new batter, or (hard) after two fours in an over -- never just to and fro.
export class Captain {
  constructor(level = 'medium') { this.level = level; this.key = 'standard'; this.why = ''; this.over = -1; this.moved = false; }

  // innings: scoring.js; bowler: who bowls the next ball ({ spinner }); shots: wagon(innings).
  decide(innings, bowler, shots = []) {
    if (this.level === 'easy' || !innings) return this.set('standard', '');
    const legal = innings.legal, over = Math.floor(legal / 6), last = innings.log && innings.log[innings.log.length - 1];
    const fresh = over !== this.over, wicket = !!(last && last.wicket), hard = this.level === 'hard';
    if (fresh) this.moved = false;
    const hit = hard && !this.moved && innings.thisOver && innings.thisOver.filter((b) => b === '4' || b === '6').length >= 2;
    if (!fresh && !wicket && !hit) return this.key;
    this.over = over;
    if (hit && !fresh) this.moved = true;
    const overs = Math.round(innings.ballsLimit / 6), left = innings.ballsLeft, spin = !!(bowler && bowler.spinner);
    const need = innings.target != null ? innings.runsNeeded : null, rate = need != null ? 6 * need / Math.max(1, left) : 6 * innings.runs / Math.max(1, legal);
    // A handful wanted and plenty of balls: nobody back, save the single.
    if (need != null && need <= 6 && left >= 6 && rate < 5) return this.set('standard', 'saving the single');
    if (inPowerplay(innings)) {
      if (spin) return this.set('spin', '');
      return over === 0 || wicket ? this.set('attack', wicket ? 'new batter' : 'new ball') : this.set('standard', '');
    }
    const death = left <= 6 * Math.max(1, Math.round(overs * 0.2)) && overs > 1;
    if (death || (need != null && rate >= 11)) return this.set('spread', death ? (left <= 6 ? 'the last over' : 'the last overs') : 'you have to hit out');
    if (wicket && !spin && (need == null || rate < 9)) return this.set('attack', 'new batter in');
    const A = hard ? scoringAreas(shots) : null;
    if (A && A.n >= 5) {
      if (A.straight >= 0.5) return this.set('straight', 'for your straight hits');
      if (A.off >= 0.62) return this.set('offside', 'for your off-side shots');
      if (A.leg >= 0.62) return this.set('legside', 'for your leg-side shots');
    }
    return this.set(spin ? 'spin' : 'sweepers', '');
  }
  set(key, why) { this.key = key; this.why = why; return key; }
}
