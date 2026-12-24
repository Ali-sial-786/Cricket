// Who is who on the field: every figure wears his own name and number (teams.js), as the scorecard has them.
//
//   side(playerBats)   a game (or an innings) begins: the side in the field takes its places
//   bowler(name)       a new bowler: the man he changes places with goes to where he stood
//   batters()          the two at the crease are the scorecard's (after every ball: crew.js)
//   catcher(by)        the man at a fielding position ("Cover", "Keeper"): for the scorecard ("c Fairweather b Warrick")
//
// Pure JS: it only calls wear() on the figures (Humanoid).
import { surname, shirtNumber } from './teams.js';
import { SQUADS } from './squad.js';
import { MIRROR } from './hands.js';

// What your four bowlers (bowlerTypes.js) are in a side's list of five (teams.js), best match first.
// (a left-armer's shirt only if there is nobody else; bowling with your left arm, his first)
const LEFT = { fast: 'leftfast', offspin: 'leftspin', legspin: 'leftspin' };
const YOURS = { fast: ['fast', 'swing', 'leftfast'], medium: ['seam', 'swing', 'fast', 'leftfast'], offspin: ['offspin', 'legspin', 'leftspin'], legspin: ['legspin', 'offspin', 'leftspin'] };
export function yourBowler(team, key, left = false) {
  for (const type of [...(left && LEFT[key] ? [LEFT[key]] : []), ...(YOURS[key] || YOURS.fast)]) { const b = team.bowlers.find((x) => x[1] === type); if (b) return b[0]; }
  return team.bowlers[0][0];
}

export class TeamSheet {
  constructor(game) { this.g = game; this.men = []; this.team = null; }

  // The side in the field: the keeper behind the stumps, the bowler with the ball (the last of the field's figures is
  // the bowler once he has bowled: people.js), the others round the ground.
  side(playerBats) {
    const g = this.g, T = (playerBats ? SQUADS.away : SQUADS.home).team, A = g.fieldView.actors, n = A.length;
    this.team = T; this.playerBats = playerBats;
    const at = playerBats ? T.bowlers[0][0] : yourBowler(T, g.settings.bowlerType, MIRROR.on);
    const rest = []; for (let i = 0; i < T.players.length; i++) if (i !== T.keeper && i !== at) rest.push(i);
    this.men = A.map((a, i) => (i === 0 ? T.keeper : i === n - 1 ? at : rest[(i - 1) % rest.length]));
    for (let i = 0; i < n; i++) this.wear(A[i], T, this.men[i]);
    this.wear(playerBats ? g.figures.bowler.actor : g.playerBowler, T, at);
    this.batters();
  }
  wear(actor, T, i) { if (actor && actor.h) actor.h.wear(surname(T.players[i]), shirtNumber(T, i)); }

  // place: who bowls now (his place in the eleven).
  bowler(place) {
    const g = this.g, T = this.team, M = this.men, n = M.length - 1;
    if (!T || place == null || place < 0 || M[n] === place) return;
    const j = M.indexOf(place), was = M[n];
    M[n] = place; this.wear(g.fieldView.actors[n], T, place);
    if (j >= 0 && j < n) { M[j] = was; this.wear(g.fieldView.actors[j], T, was); }
    this.wear(this.playerBats ? g.figures.bowler.actor : g.playerBowler, T, place);
  }
  bowlerNamed(name) { if (this.team) this.bowler(this.team.players.indexOf(name)); }

  // The two at the crease, on the figures that are them: when you bat, the one on strike is you.
  batters() {
    const g = this.g, card = g.session && g.session.innings && g.session.innings.card;
    if (!card) return;
    const T = (this.playerBats ? SQUADS.home : SQUADS.away).team, s = card.onStrike, o = card.offStrike;
    if (s) this.wear(this.playerBats ? g.playerBody.actor : g.batterView.actor, T, s.position);
    if (o) this.wear(g.nonStrikerView.actor, T, o.position);
  }

  catcher(by) {
    const g = this.g, L = g.session && g.session.field && g.session.field.logic, T = this.team;
    if (!by || !L || !T) return null;
    const k = String(by).toLowerCase(), i = L.fielders.findIndex((f) => f.name.toLowerCase() === k);
    return i >= 0 && this.men[i] != null ? T.players[this.men[i]] : null;
  }
}
