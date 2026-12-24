// The ball has hit the batter: which part of him first, how it comes off, and what it comes to -- an appeal for LBW, leg
// byes, or a dead ball at his feet. The same for you and for the computer's batter (batting.js, bowling.js: `ses`).
//
//   meets()     the first of him -- pads, boots, thigh, trunk, arms, helmet: capsules where he is drawn, bodyHit.js -- that the
//               ball got to on its way through this frame
//   strikes()   the ball turned off him (turnOff), what is felt and seen of it
//   judge()     a frame later: nothing, if his bat has met it since; a shout if it could be out; else, if it runs away from him, it is in play for leg byes; else
//               it is dead
//   edgeOnto()  an edge into him: on the pads maybe a shout; else the ball goes on from there, still off the bat
//
// Leg byes need a shot, or an attempt to get out of the way (Law 23.2): off the pads or the thigh with no shot offered there
// are none. Off the body, the arm or the helmet: he was not trying to be hit.
import { CONFIG } from '../config.js';
import { Vec3, clamp, hypot2 } from '../physics/math.js';
import { PITCH } from '../physics/pitch.js';
import { predict } from '../physics/trajectory.js';
import { replanAfterPad } from './lbwFlow.js';
import { trackLbw, lawOut } from './lbw.js';
import { shouldAppeal } from './bowlingRules.js';
import { meeting, turnBall, SAID } from './bodyHit.js';
import { EDGE } from './edgeTrack.js';

const R = CONFIG.ball.radius;
export const LOOSE = 7;              // m from the stumps: a ball that gets this far off him is in play (leg byes), a nearer one dead
const BEHIND = 0.6;                  // m past his stumps nobody is looked at any more
const NEAR = 5;                      // m in front of them he is looked at from (he may have come down the pitch)
const LATE = 0.09;                   // s the ball may have gone on through him before it is turned (batting.js: the bat gets its go first)
const MORE = 0.03;                   // s: how soon after one part of him it may be in another
export const BLOWS = new Set(['body', 'arm', 'helmet']);          // (what makes the ground gasp)
const PADS = new Set(['pad', 'boot']), LEGS = new Set(['pad', 'boot', 'thigh']);      // (what he is padded for; what he can be LBW on)
const _m = meeting(), _n = { nx: 0, ny: 0, nz: -1 }, _q = new Vec3(), _p = new Vec3();

// Where he is drawn (render/bodyShape.js), once the ball is near enough to reach him; null: too far, or no figure (tests).
export function shapeNow(g, yours) {
  const b = g.world.ball;
  return g.batterShape && b.active && b.pos.z > PITCH.battingStumpsZ - NEAR && b.pos.z < PITCH.battingStumpsZ + BEHIND ? g.batterShape(yours) : null;
}

// The ball from one look at it to the next: `from`, where it was then (null: the first look), at t0; now it is t1.
export class Seen {
  constructor() { this.n = 0; this.t0 = this.t1 = 0; this.from = null; this._a = new Vec3(); this._b = new Vec3(); }
  reset() { this.n = 0; this.from = null; }
  look(p, t) {
    this._a.copy(this._b); this.t0 = this.n ? this.t1 : t; this.from = this.n ? this._a : null;
    this._b.copy(p); this.t1 = t; this.n = 1;
    return this;
  }
  // (it left the bat at p: on a new line from there)
  turned(p, t) { if (p) { this._b.copy(p); this.t1 = t; this.n = 1; } }
}

// b: the ball, just looked at; seen: a Seen; shape: a BodyShape, his legs with it, or null.
// The first of him it met: { part, impact (the ball there, as it came), padAt, n, at (when) }, or null. The ball itself is not
// touched.
export function meets(b, seen, shape) {
  if (!shape || !shape.n || !b.active || b.batted || b.padded || b.thrown || b.vel.z <= 0 || b.pos.z > PITCH.battingStumpsZ + BEHIND) return null;
  const from = seen.from || b.pos, M = b.pos.z > from.z - 0.01 ? shape.sweep(from, b.pos, R, _m) : null;
  if (!M) return null;
  const S = { part: M.part, shape, impact: b.clone(), padAt: partAt(M), n: { nx: M.nx, ny: M.ny, nz: M.nz }, at: seen.t0 + (seen.t1 - seen.t0) * M.u, path: null };
  S.impact.pos.set(M.x, M.y, M.z); S.impact.padAt = S.padAt;
  return S;
}
// (where that part of him is, for the mark on it and its sound: edgeTrack.js)
const HALF = 0.12, partAt = (M) => ({ x: M.x - M.nx * HALF, z: M.z - M.nz * HALF, halfX: HALF, part: M.part });

// The ball off him: turned at the part it met (its way out: n), and again at whatever else of him is in its way from there --
// off the top of a pad it goes into the thigh above it, not through it. Returns how long that took it (s).
function turnOff(b, part, n, shape, rng) {
  turnBall(b, part, n, rng);
  let took = 0;
  for (let k = 0; k < 2 && shape; k++) {
    const M = shape.sweep(b.pos, _q.copy(b.pos).addScaled(b.vel, MORE), R, _m);
    if (!M) break;
    b.pos.set(M.x, M.y, M.z); took += M.u * MORE;
    turnBall(b, M.part, M, rng);
  }
  return took;
}

// The way of the ball so far (ses.path, which goes on to where it is now), as far as him.
export function pathTo(path, S) {
  const P = path.slice(), p = S.impact.pos;
  if (P.length > 1) P.length--;
  P.push({ x: p.x, y: p.y, z: p.z });
  return P;
}

// S: from meets(); t: now; offered: he played a shot; yours: you are batting. The ball turns off him now; what it comes to is
// for the next frame (judge(): each is a millisecond or two's work on a headset, and there is time).
export function strikes(ses, S, t, { offered = true, yours = false } = {}) {
  const g = ses.game, b = g.world.ball, part = S.part, path = S.path || pathTo(ses.path, S);
  b.copyFrom(S.impact); b.padAt = S.padAt;
  const took = turnOff(b, part, S.n, S.shape, g.rng);
  g.replay?.struck?.(S.at, S.impact.pos, b.vel, took, _p.copy(b.pos));      // (the tape has it going on through him since then)
  b.pos.addScaled(b.vel, Math.max(0, clamp((g.world.time ?? S.at) - S.at, 0, LATE) - took)); if (b.pos.y < R) b.pos.y = R;
  ses.wide = false;                                      // it hit him: not a wide (Law 22.3)
  ses.struck = part;
  g.eventFrame = true;                                   // (no canvas is painted in this frame: ui.js update)
  ses.lbw.notePad(S.impact, S.at);                       // (its sound, Snicko, Hot Spot: from the contact log)
  if (yours) feel(g, part);
  if (!PADS.has(part)) g.blow?.(part);                   // (his wince, the bowler's hand up, the stands: game.js)
  ses.judging = { S, path, offered, yours };
}

// Returns 'review' (an appeal, or your chance to make one), 'play' (the ball is live off him: leg byes, or onto his stumps)
// or 'dead' (ses.finish() was called).
export function judge(ses, t) {
  const { S, path, offered, yours } = ses.judging, g = ses.game, b = g.world.ball, part = S.part;
  ses.judging = null;
  if (ses.hit) return 'play';                            // (off him and then the bat: in play off the bat, planned as it left it)
  g.eventFrame = true;
  const res = yours ? { kind: 'beaten', padded: true, part } : { kind: 'dot', padded: true, part };
  // Off him onto his own stumps: bowled, whatever else it was.
  const pr = predict(b, { maxTime: 6, h: 1 / 240, wicket: true }), onto = !!pr.wicketHit;
  const law = !ses.noBall && !ses.freeHit && !(yours && ses.field && !g.diff.lbwAgainstPlayer);
  let track = null;
  if (law && LEGS.has(part)) { try { track = trackLbw({ impactState: S.impact, cfg: CONFIG }); } catch { track = null; } }
  if (law && !onto && !(yours && !ses.field)) {
    const start = (by) => { ses.state = 'review'; ses.lbw.start({ impactState: S.impact, path, shotOffered: offered, playerIsBatter: yours, by }); return 'review'; };
    // The fielders go up when it could be out: not when it pitched outside leg, hit him outside the line playing a shot, or was
    // clearly missing. (They keep quiet at times: then you may appeal yourself, B, when you bowl.)
    if (track && shouldAppeal(track, { shotOffered: offered })) return start(!yours && ses.lbw.fieldersQuiet(track) ? 'offer' : 'fielders');
    // (...and you may appeal for anything on the pads that is not running away)
    if (!yours && track && !(ses.field && offered && away(pr) > LOOSE)) return start('offer');
  }
  if (onto && !ses.field) return 'play';
  if (ses.field && (onto || ((offered || BLOWS.has(part)) && away(pr) > LOOSE))) {
    ses.byes = { t, leg: part };
    g.timeScaleTarget = 1;
    ses.field.onHit(b, t, pr, { byes: true, offHim: true });
    if (!onto) { g.ui.prompt(`${SAID[part]}${yours ? ' — leg byes, run!' : ''}`, 1.8, '#ffb347'); if (!BLOWS.has(part)) g.crowdReact('close'); }
    return 'play';
  }
  // (in the nets nobody appeals: told what it was)
  if (yours && !ses.field && track && lawOut(track, { shotOffered: offered })) res.plumb = true;
  ses.finish(res);
  return 'dead';
}

// An edge, off the bat and into him within EDGE.batPadGap s. On the pads it may be a shout for LBW (lbwFlow.js batPad: the
// review finds the bat first): 'appeal'. Else it goes on from there, still off the bat: 'play'. null: it did not touch him.
// law: LBW is on (a match, no free hit, no no-ball); offered, yours: as for strikes().
export function edgeOnto(ses, shape, seen, since, t, { offered = true, yours = false, law = false } = {}) {
  const g = ses.game, b = g.world.ball, was = seen.from;
  if (!shape || !shape.n || !was || !b.active || !b.batted || b.padded || b.thrown || b.vel.z <= 0.5 || since > EDGE.batPadGap) return null;
  const M = shape.sweep(was, b.pos, R, _m);
  if (!M) return null;
  b.pos.set(M.x, M.y, M.z);
  _n.nx = M.nx; _n.ny = M.ny; _n.nz = M.nz;
  const at = partAt(M), part = M.part, turn = () => turnOff(b, part, _n, shape, g.rng);
  ses.struck = part; g.eventFrame = true;
  if (law && PADS.has(part)) return ses.lbw.batPad(b, at, { turn, path: ses.path.slice(), shotOffered: offered, playerIsBatter: yours, field: ses.field, t });
  const impact = b.clone(); impact.padAt = b.padAt = at;
  turn();
  ses.lbw.notePad(impact);
  replanAfterPad(ses.field, b, t);
  return 'play';
}

// When a ball on its way along `samples` (predict()) will have met him, s; 0: he is not in its way.
export function inHisWay(shape, samples, within = EDGE.batPadGap) {
  for (let i = 1; shape && shape.n && i < samples.length && samples[i - 1].t < within; i++) if (shape.sweep(samples[i - 1], samples[i], R, _m)) return samples[i].t;
  return 0;
}

// How far from his stumps it gets.
function away(pr) {
  const s = pr.samples, e = s.length ? s[s.length - 1] : null;
  return pr.boundary ? 99 : e ? hypot2(e.x, e.z - PITCH.battingStumpsZ) : 0;
}

// In your hands: a knock on the pads, a thump in the ribs, a ring off the helmet ([how hard 0..1, ms]).
export const FEEL = { pad: [0.35, 40], boot: [0.45, 50], thigh: [0.6, 55], body: [0.75, 75], arm: [0.85, 65], helmet: [1, 130] };
function feel(g, part) {
  const [k, ms] = FEEL[part], I = g.input;
  for (const c of [I.left, I.right]) if (c && c.pulse) c.pulse(k, ms);
}
