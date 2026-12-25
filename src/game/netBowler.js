// A real bowler in the nets, in the machine's place: he runs in and bowls what you ask him for. Which of the seven kinds
// (aiBowler.js), what he bowls (his own mix, or one of his balls again and again), how quick beside what he is at your
// level, and from which side of the stumps. The man is one of the side you meet next, if they have one of that kind; or
// all five of them, an over each: what you will face, before you face it.
// Pure JS. The page is ui/netsPage.js; tested in tests/netBowler.test.js.
import { AIBowler, BOWLER_TYPES, toYou } from './aiBowler.js';
import { CONFIG } from '../config.js';
import { TEAMS } from './teams.js';
import { clamp } from '../physics/math.js';

export const NET_BOWLERS = ['fast', 'swing', 'leftfast', 'seam', 'offspin', 'legspin', 'leftspin', 'attack'];
// by: 'machine' or one of them. ball: 'mix' or the name of one of his. pace: beside his own (1). from: 'own' (his choice), 'over', 'around' the wicket.
export const DEFAULT_NETS = { by: 'machine', ball: 'mix', pace: 1, from: 'own' };
export const NET_PACE = { least: 0.7, most: 1.1, step: 0.05 };
export const FROM = ['own', 'over', 'around'];
export const FROM_SAID = { own: 'his choice', over: 'over the wicket', around: 'round the wicket' };

// As it was kept, whatever was kept (an older game's, one written by hand).
export function netsOf(s) {
  const n = { ...DEFAULT_NETS, ...(s && typeof s === 'object' ? s : null) };
  if (n.by !== 'machine' && !NET_BOWLERS.includes(n.by)) n.by = 'machine';
  if (typeof n.ball !== 'string') n.ball = 'mix';
  n.pace = Number.isFinite(n.pace) ? clamp(n.pace, NET_PACE.least, NET_PACE.most) : 1;
  if (!FROM.includes(n.from)) n.from = 'own';
  return n;
}

// What he can be asked for, by its name (to you as you bat: a left-hander's off-spinner has other balls than a right-hander's).
export const ballsOf = (type) => (BOWLER_TYPES[type] ? ['mix', ...toYou({ type, ...BOWLER_TYPES[type] }).deliveries.map((d) => d.name)] : ['mix']);
export const ballOf = (n) => (ballsOf(n.by).includes(n.ball) ? n.ball : 'mix');
export const ballSaid = (name) => (name === 'mix' ? 'everything he has' : name);

// Who it is: { name, side (teams.js), place } -- the side you meet has one of that kind, or yours, or another.
export function whoBowls(type, rival = TEAMS.SS, own = TEAMS.HK) {
  for (const T of [rival, own, ...Object.values(TEAMS)]) {
    const m = T.bowlers.find(([, k]) => k === type);
    if (m) return { name: T.players[m[0]], side: T, place: m[0] };
  }
  return null;
}
// How quick his ordinary ball is, km/h, [least, most].
export function bandOf(type, level, pace = 1, side = TEAMS.SS) {
  const k = (CONFIG.difficulty[level] || CONFIG.difficulty.medium).paceScale * (1 + (side.pace || 0)) * pace;
  return BOWLER_TYPES[type].pace.map((v) => Math.round(v * k));
}

export class NetBowler extends AIBowler {
  constructor(nets, { difficulty = 'medium', rng = Math.random, rival = TEAMS.SS, own = TEAMS.HK } = {}) {
    const n = netsOf(nets), all = n.by === 'attack', type = n.by === 'machine' ? 'fast' : n.by, who = all ? { name: rival.name, side: rival, place: 0 } : whoBowls(type, rival, own);
    super(difficulty, rng, all ? rival : { ...who.side, bowlers: [[who.place, type]] });
    this.type = type;
    this.who = who;
    this.yours = who.side === own;        // (one of your own men: in your shirt)
    this.told = false;                    // (who he is, once: batting.js announce)
    this.balls = 0;
    this.set(n);
  }
  // What he is asked for from here on, and how well he bowls it.
  set(nets, level = null) {
    const n = netsOf(nets);
    this.asked = n; this.ball = ballOf({ ...n, by: this.type });
    if (level && level !== this.difficulty) this.atLevel(level, this.who.side);
  }
  // (another man, not just another ball: the nets begin again)
  same(nets) { return netsOf(nets).by === this.type; }

  next() {
    const n = this.asked, was = this.current;
    if (this.startOver(this.type === 'attack' ? Math.floor(this.balls / 6) : 0) && this.current !== was) this.told = false;
    this.bouncers.n = 0;                  // (nobody counts his bouncers here)
    this.only = this.ball === 'mix' ? null : this.ball;
    const s = super.next({ legal: 6 * this.over, log: NO_LOG });
    s.paceKmh *= n.pace;
    if (n.from !== 'own') s.release = n.from;
    s.newBowler = !this.told;
    return s;
  }
  bowled() { this.balls++; }              // (one he runs in with: not every ball that is thought of is bowled)
  describe() { return this.line; }
  // One line of him: what the score display and the title card say.
  get line() {
    return this.type === 'attack' ? `${this.current.name} · ${this.current.label}` : `${this.current.name} · ${this.current.label} · ${ballSaid(this.ball)}`;
  }
}
const NO_LOG = [];
