// The two sides of the game being played, and how a batter bats by his place in the order. Pure JS.
//
// The sides are two of teams.js's eight: yours (home) and theirs (away). SQUADS.home and SQUADS.away are the
// same two objects for good (everything that shows a name reads them when it draws): setFixture() fills them.
//
// The AI batters differ: openers are steady, the middle order hits, the tail is
// easier to get out. `sigma` scales the batter's timing / placement errors
// (1 = the difficulty's standard, more = worse), `aggr` shifts how often
// they attack, `charge` how readily they come down the pitch to slow bowling.
import { TEAMS } from './teams.js';

const side = (id) => { const T = TEAMS[id]; return { id, name: T.name, short: T.short, batters: T.players.slice(), team: T }; };
export const SQUADS = { home: side('HK'), away: side('SS') };

// Who plays whom from now on. Returns true if that changed anything (kits, badges and shirts to make: Game.dressTeams).
export function setFixture(home, away) {
  if (!TEAMS[home] || !TEAMS[away] || home === away) return false;
  if (SQUADS.home.id === home && SQUADS.away.id === away) return false;
  Object.assign(SQUADS.home, side(home)); Object.assign(SQUADS.away, side(away));
  return true;
}

export const BAT_PROFILES = [
  { role: 'opener', sigma: 1.0, aggr: -0.06, charge: 0.6 },
  { role: 'opener', sigma: 1.05, aggr: 0.04, charge: 0.8 },
  { role: 'number three', sigma: 0.85, aggr: 0.0, charge: 1.0 },
  { role: 'hitter', sigma: 1.15, aggr: 0.2, charge: 1.5 },
  { role: 'all-rounder', sigma: 1.2, aggr: 0.1, charge: 1.1 },
  // (down the order a little worse with each place, not a cliff: the lower order bats, then the bowlers)
  { role: 'all-rounder', sigma: 1.3, aggr: 0.12, charge: 1.0 },
  { role: 'lower order', sigma: 1.42, aggr: 0.15, charge: 0.9 },
  { role: 'lower order', sigma: 1.54, aggr: 0.17, charge: 0.85 },
  { role: 'tail-ender', sigma: 1.66, aggr: 0.2, charge: 0.8 },
  { role: 'tail-ender', sigma: 1.78, aggr: 0.22, charge: 0.75 },
  { role: 'tail-ender', sigma: 1.9, aggr: 0.25, charge: 0.7 },
];

// (an eleven: past the eleventh, the last man's)
export function batProfile(position, team = null) {
  const p = BAT_PROFILES[Math.min(Math.max(0, position), BAT_PROFILES.length - 1)];
  if (!team || (team.sigma === 1 && !team.aggr)) return p;
  return { ...p, sigma: p.sigma * team.sigma, aggr: p.aggr + team.aggr };      // (his side's way: teams.js)
}
