// Ball-in-play controller: glue between the pure Fielding / Runs logic, the
// physics world, the animated figures and the player.
//   - batters run only when called (player: buttons; AI: its own judgement),
//     can be sent back and can dive; a throw that beats them is a run out
//   - when the player's side is fielding: catching chances are taken by the
//     player in slow motion (reach a hand to the ball), and the player picks
//     the end a fielder throws to
import * as THREE from 'three';
import { Fielding, STUMP_CLEAR } from './fielding.js';
import { planRuns, planMoreRuns, underThrow } from './running.js';
import { Partner, SAYS } from './partner.js';
import { EYE_CLEAR, FIELD_CLEAR, FAST_CLEAR } from './playerSpace.js';
import { overthrowRuns } from './throwing.js';
import { Vec3, clamp, smoothstep as sstep, hypot2, hypot3 } from '../physics/math.js';
import { PITCH } from '../physics/pitch.js';
import { CONFIG } from '../config.js';
import { HINTS } from '../ui/controllerHint.js';
import { FIELDS } from './fields.js';
import { FieldRead } from './gaps.js';
import { SQUADS } from './squad.js';
import { other } from './hands.js';
import { chooseCatch, planFrom, CatchRun } from './catching.js';
import { planRun } from './catchMove.js';
import { DIVE, dive as goFullLength, landing, doneAt } from './diving.js';
import { ballOnItsWay } from './pickup.js';
import { shapeNow, inHisWay } from './struck.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _g = new THREE.Vector3(), _lob = new THREE.Vector3(), _at = { x: 0.5, z: 0.5 };
// A kept circle {x, z, r, soft} from pool[i], refilled.
function circle(pool, i, x, z, r, soft) {
  const o = pool[i] || (pool[i] = { x: 0, z: 0, r: 0, soft: false });
  o.x = x; o.z = z; o.r = r; o.soft = soft;
  return o;
}

// The player's space (render/crew.js, one rule for every figure): no fielder, keeper or umpire's feet
// within FIELD_CLEAR of your head (on the ground: EYE_CLEAR and the reach of a body in motion), no
// runner's within EYE_CLEAR (his lane is drawn bent round you besides: people.js).
// Fielders do not walk through the batters either.
const BATTER_CLEAR = 0.95;     // (a batter's stance / lean on the bat reaches forward)
const UMPIRE_CLEAR = 0.9;      // (his signals reach out)
const BOWLER_CLEAR = 0.8;
const PLAYER_PATH = FAST_CLEAR;   // anyone running past you gives you this much room (playerSpace.js)
export const HUDDLE_YOU = FAST_CLEAR + 0.45;    // the ring of a huddle round you (you took the wicket): its jumps and arms out outside FAST_CLEAR
export const HUDDLE_AWAY = FAST_CLEAR + 1.6;    // a huddle round someone else forms at least this far from you
export const HUDDLE_ROUTE = 3.0;   // m: a man jogging to a huddle past you (you batting) goes round this circle from your eye
// Each frame of a huddle while you bat: a man whose straight way to his place cuts the HUDDLE_ROUTE circle
// round you heads instead for the circle's tangent point on your off side -- away from the bat hand
// (side +1: the right of a right-hander facing down the pitch, +x) -- and so runs round its edge, then
// straight on once his place is in clear view. f._hGoal keeps his place; f.target is his way there.
// Only while a huddle is on (returns whether one still is): nothing in ordinary play.
export function routeHuddle(L, hp, side = 1, R = HUDDLE_ROUTE) {
  let any = false;
  for (const f of L.fielders) {
    if (f.state !== 'huddle' || !f.target) { if (f._hGoal && f.state !== 'huddle') f._hGoal = null; continue; }
    any = true;
    const G = f._hGoal || (f._hGoal = { x: f.target.x, z: f.target.z, W: f.target });
    const px = f.pos.x - hp.x, pz = f.pos.z - hp.z, d = hypot2(px, pz), gx = G.x - f.pos.x, gz = G.z - f.pos.z, gl = hypot2(gx, gz);
    // (does the straight way cut the circle? the nearest point of the segment to you)
    const u = gl > 1e-6 ? Math.max(0, Math.min(1, -(px * gx + pz * gz) / (gl * gl))) : 0;
    const cut = gl > 0.3 && d > R * 0.98 && hypot2(px + gx * u, pz + gz * u) < R;
    if (!cut) { G.W.x = G.x; G.W.z = G.z; continue; }
    const th = Math.acos(Math.min(1, R / d)), ph = Math.atan2(px, pz);
    // (the two tangent points; the one on the chosen side, a touch past it so he keeps moving round)
    const a1 = ph + th + 0.08, a2 = ph - th - 0.08;
    const s1 = Math.sin(a1) * side, s2 = Math.sin(a2) * side;
    const a = s1 >= s2 ? a1 : a2, Rr = R + 0.15;
    G.W.x = hp.x + Math.sin(a) * Rr; G.W.z = hp.z + Math.cos(a) * Rr;
  }
  return any;
}
// After Fielding.celebrateWicket: nobody's way to the huddle ends nearer you than `min` (a deep man coming
// part of the way in, past your end, would jog up to the edge of your space): his stop is put out along
// his line from you, so his jog -- fast -- passes you wide. Once a wicket.
// round: the huddle is round you -- each man's place on the ring is on his own side of you, so his
// straight jog in never cuts across your space to a place on the far side.
export function clearHuddle(L, hp, min, round = false) {
  for (const f of L.fielders) {
    const T = f.state === 'huddle' && f.target;
    if (!T) continue;
    if (round && f.huddleInner) {
      const ox = f.pos.x - hp.x, oz = f.pos.z - hp.z, o = hypot2(ox, oz) || 1;
      T.x = hp.x + ox / o * min; T.z = hp.z + oz / o * min;
      continue;
    }
    const dx = T.x - hp.x, dz = T.z - hp.z, d = hypot2(dx, dz);
    if (d >= min) continue;
    const ux = d > 1e-3 ? dx / d : f.pos.x - hp.x, uz = d > 1e-3 ? dz / d : f.pos.z - hp.z, ul = hypot2(ux, uz) || 1;
    T.x = hp.x + ux / ul * min; T.z = hp.z + uz / ul * min;
  }
}
const LANE_CLEAR = 1.5;        // half-width of your run-up lane kept empty between balls
const BOWL_CREASE_Z = PITCH.bowlingStumpsZ + PITCH.poppingOffset;
const THROW_HINTS = [HINTS.toKeeper, HINTS.toBowler];     // (asked for every frame: one list, not one a frame)
const KEEPER_BREAK_REACH = 1.6;  // m from the stumps: the keeper can lunge in and take the bails off
const DEAD_BALL_REACH = 4.0;    // m in front of the stumps: an unhit ball that dies this close is the keeper's to pick up
const PAST_HIM = 0.03;          // s: a ball that passes close to the batter is taken to have missed him this much later
const DEAD_BALL_SPEED = 0.8;    // m/s: ...once it is barely rolling
const CALLED = { kind: 'call' };
const RUN_HINTS = [HINTS.runTo, HINTS.fullLength];
// The call as you are off to a catch: which way it is from where you start, looking at the ball.
const toldToRun = (s) => {
  const x = s.stand.x - s.start.x, z = s.stand.z - s.start.z, on = (x * s.face.x + z * s.face.z) / (hypot2(x, z) || 1);
  return `${s.kind === 'sky' ? 'SKIER!' : 'CATCH IT!'}  ${s.rope ? 'Run round, inside the rope' : on > 0.6 ? 'Run in to it' : on < -0.5 ? 'It is over your head: run back' : 'Run to it'}`;
};
const LOOK = 0.4;               // s your partner takes to see what a misfield, a dropped catch or an overthrow is worth

export class FieldController {
  constructor(game, { spinner = false, bowlerFields = true, playerBatting = true } = {}) {
    this.game = game;
    const skill = CONFIG.ai[game.settings.difficulty] || CONFIG.ai.medium;
    // (throwing: easy 0.85, medium 1, hard 1.15 -- the spread of a throw is divided by it)
    const throwSkill = 0.85 + (skill.catchSkill - 0.55) / (0.88 - 0.55) * 0.3;
    this.logic = new Fielding({ rng: game.rng, catchSkill: skill.catchSkill, throwSkill, spinner, bowlerFields });
    this.logic.autoRuns = false;
    this.logic.runs = game.runs;           // (where to throw depends on how the batters are running)
    this.playerBatting = playerBatting;
    this.playerFielding = !playerBatting;
    this.delivering = false;
    this.keeperTold = false;
    this.outcome = null;
    this.catch = null;
    this.aiRunsLeft = 0; this.goAt = 0;        // (runs he means to take; not before goAt)
    this.partner = new Partner();              // (you bat: he calls)
    this.pred = null;
    this.restoreViewAt = 0;
    this.youAre = -1;                          // (the fielder you are out there at a catch: asYou)
  }
  get runs() { return this.game.runs; }

  enter() {
    const g = this.game;
    g.fieldView.show(true);
    this.logic.reset();
    this.logic.runs = g.runs;
    g.fieldView.update(0, this.logic.states(), { t: g.simTime, ball: null, delivering: false });
    this.clearRunners();
    this.mapField();
  }
  exit() {
    const g = this.game;
    this.beHim(-1);
    g.fieldView.show(false);
    g.ui.fieldMap.hide();
    g.ballOverride = null;
    this.endCatchView(true);
    this.clearRunners();
  }

  // The ball is dead (the session has its result): everyone starts for where
  // he belongs for the next ball now -- fielders back to their marks, the
  // batters to their ends (changed after an odd number of runs), a batter who
  // is out off to the pavilion and the next one in. info: { wicket, who }.
  ballDead(info = {}) {
    this.logic.ballDead();
    if (this.game.crew) this.game.crew.ballDead(info);
    this.deadT = 0;
    if (info.wicket && this.huddleOn !== false) this.huddle();
    else if (this.logic.outcome && this.logic.outcome.kind === 'boundary') this.logic.reactBoundary(this.game.simTime);
  }
  // A wicket (decided): the fielding side gets together round the catcher, the
  // man who broke the stumps, or the bowler (the AI's figure, or you: they
  // stand round the edge of your space), then back to their marks (Fielding.celebrateWicket).
  huddle() {
    const g = this.game, L = this.logic, t = g.simTime;
    const held = L.caught && L.ballOverride && L.ballOverride.holder != null ? L.ballOverride.holder : -1;
    let center = held >= 0 ? held : L.fielders.findIndex((f) => f.action && ((f.action.type === 'catch' && f.action.success) || f.action.type === 'break' || (f.action.type === 'take' && f.action.breakAt != null)));
    if (center >= 0 && L.fielders[center].bowler && !L.bowlerFields) center = -1;
    let focus = center >= 0 ? L.fielders[center].pos : null, r, budget = 11;
    // (how long the next ball waits anyway: the AI bowler's walk back to his mark, and 2 s of grace)
    const bw0 = g.figures && g.figures.bowler.actor;
    if (bw0 && bw0.visible) budget = hypot2(bw0.home.x - bw0.pos.x, bw0.home.z - bw0.pos.z) / 2.6 + 3.5;
    else if (g.session && g.session.isBowling) budget = 11.5;          // (you bowl: the new batter has to walk out from the gate first)
    if (L.outcome && L.outcome.by === 'you') r = HUDDLE_YOU;          // (you took it: they stand round the edge of your space)
    let you = false;                   // (the huddle is round you yourself)
    if (!focus) {
      const bw = g.figures && g.figures.bowler.actor;
      // (the AI bowler: where he is, a few steps toward the pitch -- he walks on toward his mark, the side comes to meet him)
      if (bw && bw.visible) { const dz = PITCH.centerZ - bw.pos.z, dx = -bw.pos.x, d = hypot2(dx, dz), k = d > 1e-3 ? Math.min(3.5, d) / d : 0; focus = { x: bw.pos.x + dx * k, z: bw.pos.z + dz * k }; }
      else if (g.session && g.session.isBowling) { const p = this.playerSpot(); if (p) { focus = p; r = HUDDLE_YOU; you = true; } }
    }
    // (a huddle round a man near you -- the keeper's catch, a run-out at your end -- forms further off: its
    // jumps and arms out are fast, outside FAST_CLEAR; the man joins it there)
    const hp = this.playerSpot();
    if (focus && hp && !you) {
      const dx = focus.x - hp.x, dz = focus.z - hp.z, d = hypot2(dx, dz);
      if (d < HUDDLE_AWAY) { const k = d > 1e-3 ? HUDDLE_AWAY / d : 0; focus = { x: hp.x + (k ? dx * k : 0), z: hp.z + (k ? dz * k : -HUDDLE_AWAY) }; center = -1; }
    }
    if (focus) { L.celebrateWicket(t, focus, center, r, budget); if (hp) clearHuddle(L, hp, you ? HUDDLE_YOU : HUDDLE_AWAY, you); for (const f of L.fielders) f._hGoal = null; this._route = this.playerBatting; }
  }
  // Everyone in place for the next ball at once (a skip to the next ball, the
  // view dark): the catching view over, every fielder on his mark (the AI
  // bowler back in his own figure: the session stands him on his mark), the
  // batters at their ends (crew.js settleNow), the umpires on theirs.
  settleNow() {
    const g = this.game, L = this.logic;
    this.endCatchView(true);
    this.pendingBreak = null;
    L.settleAll();
    g.fieldView.placeAll(L.states());
    if (L.bowlerFields && g.fieldView.visible) { g.fieldView.actors[L.fielders.length - 1].visible = false; g.figures.bowler.show(true); }
    if (g.crew) g.crew.settleNow(); else this.clearRunners();
    if (g.umpires.settleNow) g.umpires.settleNow();
    g.ballOverride = null;
  }
  // Is everyone where he should be, standing still, for the bowler to run in?
  settled() {
    const g = this.game;
    return this.logic.settled() && (!g.crew || g.crew.settled()) && (!g.umpires.settled || g.umpires.settled());
  }
  // The bowler is waiting: `secs` left before the ball is bowled regardless. Whoever is not back yet runs.
  hurry(secs) { this.logic.hurry = Math.max(0.01, secs); }

  // Next ball: whoever is still away from his place keeps going there (nobody is put anywhere).
  reset() {
    if (this.game.viewOverride && !this.game.viewOverride.scene) this.endCatchView(true);      // (whatever became of a catch: you are back for the next ball)
    this.beHim(-1);
    this.logic.newBall();
    this.pendingBreak = null;
    this.droppedTold = false;
    this.game.ballOverride = null;
    this.delivering = false;
    this.keeperTold = false;
    this.outcome = null;
    this.catch = null;
    this.aiRunsLeft = 0; this.goAt = 0;
    this.partner.reset();
    this.ropeWatch = false;
    this.pred = null;
    this.throwPrompted = false;
    this.turnedBack = false;
    // (a ball that ended without a result, e.g. a dead ball: the batters still sort themselves out on foot)
    const g = this.game;
    if (g.crew) {
      if (this.runs.active && !g.crew.pending) g.crew.ballDead({});
      if (g.crew.pending) { const p = g.crew.pending; g.crew.pending = null; g.crew.resolve(p); }
      g.crew.asThemselves();
    } else this.clearRunners();
  }
  // Everyone stood where he starts (a session beginning or ending: nobody is watching).
  clearRunners() {
    const g = this.game, r = this.runs;
    r.reset();
    if (g.crew) g.crew.reset();
    g.batterView.running = null;
    g.nonStrikerView.running = null;
    g.nonStrikerView.reset();
    if (g.batterView.runnerOnly) g.batterView.show(false);
  }

  inPosition() { return this.logic.inPosition(); }
  beginDelivery() { this.delivering = true; this.logic.walkIn(); }
  released() { this.logic.onRelease(); }
  endDelivery() { this.delivering = false; }
  setSpinner(on) {
    if (this.logic.keeperUp === !!on) return;
    this.logic.setSpinner(on);
    if (this.mapped) this.mapField(this.mapped);
  }
  // Another field (fields.js FIELDS) from the next ball on: everyone walks to it. o: { powerplay, note } (note: the
  // line under the map, why he has set it).
  setField(key, o = {}) {
    const from = this.homes(), moved = this.logic.setField(key, o);
    this.note = o.note || '';
    if (this.mapped) this.mapField(this.logic.started ? from : null);       // (before the first ball they are simply stood there)
    return moved;
  }
  // Where everyone stands for the next ball, on the map beside the pitch (ui/fieldMap.js). from: where they stood till now.
  homes() { return this.logic.fielders.map((f) => ({ x: f.home.x, z: f.home.z })); }
  // The field as the batter you bowl to reads it (gaps.js), kept for as long as it stands.
  read() {
    const L = this.logic, key = `${L.fieldKey} ${L.powerplay} ${L.keeperUp}`;
    if (!this.seen || this.seen.key !== key) this.seen = Object.assign(new FieldRead(L.fielders), { key });
    return this.seen;
  }
  mapField(from = null) {
    const L = this.logic, F = FIELDS[L.fieldKey];
    this.mapped = from || this.homes();
    this.game.ui.fieldMap.set({
      label: F.label, powerplay: L.powerplay, note: this.note || '', button: this.playerBatting ? null : this.game.input.xr ? other('X') : 'F', you: this.playerBatting ? 'bat' : 'bowl', team: (this.playerBatting ? SQUADS.away : SQUADS.home).team,
      men: L.fielders.map((f, i) => ({ x: f.home.x, z: f.home.z, keeper: f.keeper, bowler: f.bowler, from: from && !f.keeper && !f.bowler && hypot2(from[i].x - f.home.x, from[i].z - f.home.z) > 3 ? from[i] : null })),
    });
  }
  // ...and where the last ball was hit to (the runs off it; out: caught), or null: it was not hit.
  mapHit(hit) { const e = this.logic.hitEnd; this.game.ui.fieldMap.shot(hit && e ? { x: e.x, z: e.z, runs: hit.runs, out: hit.out } : null); }
  // The keeper goes for the wicket (bails off, or a throw at the stumps from
  // where he stands back). Returns when it will be broken (or the throw gets there).
  keeperAttack(t) { return this.logic.keeperAttack(t, this.game.rng, CONFIG.keeper.shyHit[this.game.settings.difficulty] ?? 0.5); }
  get attack() { return this.logic.attack; }
  get keeperMissed() { return this.logic.keeperMissed; }
  get keeperUp() { return this.logic.keeperUp; }
  get fielded() { return this.logic.fielded; }
  get message() { return this.logic.message; }
  get keeperHold() { return this.logic.keeperHold; }
  result() { return this.outcome; }

  // ------------------------------------------------------------- the hit
  onHit(ball, t, pred, opts = undefined) {
    const g = this.game, L = this.logic;
    // (the ball already dead -- bowled, and your bat comes through onto it as it rebounds off the stumps: no
    // play, no runs. Runs begun after the batters were sorted out for the next ball (crew.resolve) left them
    // active with nobody to resolve them: the non-striker stood frozen in his run until the next run-up began,
    // then walked across your line to the bowler during it)
    if (L.dead) return;
    // (a catch of yours already on: the ball has come off him since, and everything is planned afresh)
    const on = this.catch && this.catch.state !== 'done' ? this.catch : null;
    const there = !!on && on.state === 'live' && on.run.view;
    if (on) { on.f.playerControlled = false; this.catch = null; if (on.state === 'live') on.run.finish('dropped'); }      // (its mark, its slow motion)
    // The bowler fields as himself: from where his follow-through has taken him, at the pace he is going.
    if (L.bowlerFields) {
      const A = g.figures.bowler.actor, f = L.fielders[L.fielders.length - 1];
      if (A.visible && f.state === 'set') { f.pos.set(A.pos.x, 0, A.pos.z); f.face = f.yaw = A.heading; f.speed = A.speed; f.vel.set(Math.sin(A.heading) * A.speed, 0, Math.cos(A.heading) * A.speed); }
    }
    L.onHit(ball, t, pred, opts);
    this.pred = pred;
    this.delivering = false;
    // When you bat, a runner in your kit sets off from where you are standing.
    const hp = g.input.headPose.p, o = g.rigOffset;
    const striker = g.batterView.runnerOnly
      ? (g.input.xr ? new Vec3(hp.x, 0, hp.z) : new Vec3(-0.4 + (o ? o.x : 0), 0, -1.1 + (o ? o.z : 0)))
      : new Vec3(g.batterView.actor.pos.x, 0, g.batterView.actor.pos.z);
    this.runs.begin(t, striker, g.nonStrikerView.visible ? g.nonStrikerView.actor.pos : null);
    if (!this.playerBatting) {
      // Going to the rope: they watch it go (and run only if it is stopped).
      const est = L.estimateReturn();
      const bold = 0.25 + 0.5 * (g.aiBatter.aggression || 0.4);
      this.ropeWatch = L.boundaryAhead();
      this.aiRunsLeft = this.ropeWatch || est === 0 ? 0 : est === Infinity ? 3 : planRuns(est, bold, g.rng);
      // (he plays his shot before he runs)
      const s = g.aiBatter.plan && g.aiBatter.plan.shot, soft = s && (s.push || s.type === 'defend' || s.type === 'backdef');
      this.goAt = opts && opts.byes ? t : t + CONFIG.field[soft ? 'setOffSoft' : 'setOff'];
    }
    // A catch for the player to take?
    if (!this.playerFielding) return;
    if (there) this.turned(on);
    else if (!this.planReturn() && L.plan && L.plan.airborne) this.planCatch(t);
  }
  // ...with you at that catch by now: yours still if it comes to where you stand; else that chance is gone, and you are
  // back where you were.
  turned(on) {
    const g = this.game, hp = g.input.headPose.p, stand = on.spec.legs ? { x: hp.x, z: hp.z } : on.spec.stand, spec = this.comesTo(stand);
    if (!spec) { this.endCatchView(true); g.ui.prompt('Off the batter: no catch', 1.4, '#ffb347'); return; }
    spec.tStart = 0; spec.stand = stand;
    this.catch = { f: on.f, fi: on.fi, state: 'pending', spec, run: new CatchRun(g, spec, this.logic.hitT, { there: true }), tStart: this.logic.hitT, tArrive: this.logic.hitT + spec.tArrive };
    on.f.playerControlled = true;
  }

  onBoundary(e) {
    this.logic.onBoundary(e);
    if (this.logic.outcome && !this.outcome) this.takeLogicOutcome();
  }
  // A boundary or a catch: the ball is dead. Overthrows to the rope: a run in
  // progress that they had crossed on when the throw was made counts, and is finished.
  takeLogicOutcome() {
    const o = this.outcome = this.logic.outcome;
    this.runs.close({ boundary: o.kind === 'boundary', to: o.overthrows && o.crossed ? o.ran : null });
  }

  // Player batting controls.
  callRun() { if (!this.playerBatting || this.outcome) return false; const ok = this.runs.call(); if (ok) this.game.sample('footstep'); return ok; }
  turnBack() { return this.playerBatting && !this.outcome && this.runs.turnBack(); }
  dive(t) { return this.playerBatting && !this.outcome && this.runs.dive(t); }
  // The end a throw is on its way to (null: none in the air).
  throwEnd() { const th = this.logic.throw; return th && th.released && !this.logic.throwArrived ? th.end : null; }

  // ------------------------------------------------------------- catching (player)
  // Every chance in the air that one of your fielders could take is yours (catching.js chooseCatch):
  // a close one (an edge, a flat one at the ring) in deep slow motion as it gets to you; an outfield
  // catch or a skier from early on, watching it come down. Off your own bowling, a ball coming back at
  // you in the air is your caught-and-bowled chance, where you stand.
  planCatch(t) {
    const g = this.game, L = this.logic, p = L.plan;
    const bat = g.batterView && g.batterView.actor ? g.batterView.actor.pos : null;
    // (a chance that cannot be a fair one -- too soon, out of reach of a standing player, or somewhere he
    // could not have got to -- is his own: he takes it, or not, at his catchSkill)
    let spec = chooseCatch(this.pred.samples, { ...planFrom(L), bat, eyeY: this.eyeY(), skyUp: g.input.xr ? null : CONFIG.catching.deskUp });
    if (!spec) return;
    // (his pads or his body in its way: you go when it is past him -- it may come off them, and be planned afresh)
    const f = L.fielders[p.fi], met = inHisWay(shapeNow(g, false), this.pred.samples), past = met ? met + PAST_HIM : 0;
    // (you run to it, from where he is: catchMove.js; Settings -> Run to your catches off: you are stood there)
    if (g.legs && g.settings.runCatch !== false) { spec.path = this.pred.samples; spec = planRun(spec, f.pos, { level: g.settings.difficulty, after: past }); }
    else if (met) spec.tStart = Math.max(spec.tStart, past);
    this.catch = { f, fi: p.fi, state: 'pending', spec, run: new CatchRun(g, spec, L.hitT), tStart: L.hitT + spec.tStart, tArrive: L.hitT + spec.tArrive };
    f.playerControlled = true;
    // (he sets off for where you will be -- what the replay shows -- and is you from the cut)
    const to = spec.legs ? spec.start : spec.stand;
    if (spec.kind === 'sky') { f.state = 'chase'; f.target = new Vec3(to.x, 0, to.z); }
  }
  // Caught and bowled: off your bowling, the ball back at you in the air, within C.returnReach of your head
  // (where you are: no cut -- on a monitor's other cameras to your own eyes), sooner than anyone else could take it.
  planReturn() {
    const g = this.game, L = this.logic, hp = this.playerSpot(), spec = hp && !L.bowlerFields && this.pred && this.comesTo(hp);
    if (!spec) return false;
    const fi = L.fielders.length - 1;
    this.catch = { f: L.fielders[fi], fi, state: 'pending', spec, ret: true, run: new CatchRun(g, spec, L.hitT, { view: !g.input.xr && g.desktopView % 4 !== 0 }), tStart: L.hitT + spec.tStart, tArrive: L.hitT + spec.tArrive };
    this.catch.f.playerControlled = true;
    return true;
  }
  // The ball in the air within your reach of where you stand (hp), before anyone else could take it: the chance, or null.
  comesTo(hp) {
    const C = CONFIG.catching, eye = this.eyeY(), p = this.logic.plan;
    for (const s of this.pred.samples) {
      if (s.bouncesSinceBat > 0 || (p && p.airborne && s.t > p.t + 0.05)) break;
      if (s.t < 0.15 || s.y < 0.25 || s.y > eye + C.reachUp) continue;
      if (hypot2(s.x - hp.x, s.z - hp.z) > C.returnReach) continue;
      const hv = hypot2(s.vx, s.vz) || 1, dir = { x: s.vx / hv, z: s.vz / hv };
      return { kind: 'close', x: s.x, y: s.y, z: s.z, tArrive: s.t, tStart: Math.max(0.12, s.t - C.leadTime), dir, stand: { x: hp.x, z: hp.z }, face: { x: -dir.x, z: -dir.z }, rope: false, peak: 0, hang: s.t };
    }
    return null;
  }
  // Your standing eye height (the take is about chest high for you).
  eyeY() { const g = this.game; return g.input && g.input.xr ? clamp(g.standEye ?? g.input.headRef.p.y, 1.2, 1.95) : 1.62; }

  updateCatch(t) {
    const g = this.game, c = this.catch, b = g.world.ball, L = this.logic, hp = g.input.headPose.p;
    if (!c || c.state === 'done') return;
    let r;
    if (c.state === 'pending') {
      if (t < c.tStart) return;
      c.state = 'live';
      const s = c.spec, at = s.legs ? s.start : s.stand, x = c.f.pos.x, z = c.f.pos.z;
      if (c.ret) { c.f.pos.set(at.x, 0, at.z); c.f.speed = 0; c.f.vel.set(0, 0, 0); c.f.state = 'set'; c.f.target = null; }
      r = c.run.update(t, b);                       // (the cut, the marker, the time scale)
      if (!c.ret) { c.f.state = 'chase'; c.f.target = null; this.makeUp(c, x - at.x, z - at.z, t, c.tArrive - 0.35); }
      // (the call is short: it sits under the middle of your view, where the ball is once you are watching it)
      g.ui.prompt(c.ret ? 'CAUGHT AND BOWLED?  Hands!' : s.gap > 0 ? toldToRun(s) : s.rope ? 'ON THE ROPE!  Take it inside' : s.over ? 'OVER YOUR SHOULDER!  Find it' : s.kind === 'sky' ? 'SKIER!  Watch it all the way down' : s.low ? 'LOW!  Get down to it' : 'CATCH IT!  Get a hand to the ball', s.kind === 'sky' ? 1.6 : 0.9, '#ffd34d', { gaze: true });
      if (s.gap > 0) g.hint(RUN_HINTS, 2.2);
      g.say('catch_chance', { time: c.tArrive - L.hitT });
    } else if (c.state === 'live') r = c.run.update(t, b);
    if (c.run.dived != null && !c.went) { c.went = true; c.dive = this.fullLength(c, t); }
    if (!r) return;
    if (r === 'caught') {
      const h = c.run.hold();
      L.playerCaught(c.f);
      c.at = t;
      if (c.dive) { c.f.action = c.dive; c.dive.success = c.dive.held = true; }
      else c.f.action = { type: 'catch', t0: t - 0.2, success: true, dive: false, side: 1, dir: { x: -c.spec.dir.x, z: -c.spec.dir.z }, lunge: 0, target: new Vec3(h.x, h.y, h.z) };
      L.ballOverride = { pos: new Vec3(h.x, h.y, h.z), hand: h };
      // A great catch (one-handed, juggled, on the rope): the commentator's and the crowd's moment.
      if (c.run.great) g.say('catch_chance', { time: 0 });
      g.cheer(c.run.great ? 1 : 0.8);
    } else if (b.active) {
      if (c.dive) c.dive.till = DIVE.stays;
      if (c.run.safe) { L.playerMissed(c.f, b, t); g.crowdReact('close'); } else L.playerDropped(c.f, b);
      if (c.dive) c.f.noGatherUntil = doneAt(c.dive);
      // Put down: the batters (who held back while it was in the air) now run what they can get.
      const runs = this.runs;
      if (!this.playerBatting && runs.active && !runs.closed && !c.ret) {
        const bold = 0.25 + 0.5 * (g.aiBatter.aggression || 0.4);
        this.ropeWatch = false; this.turnedBack = false;
        this.aiRunsLeft = planMoreRuns(L.estimateBack(t), runs, bold, g.rng);
      }
    } else c.f.playerControlled = false;
    this.finishCatch(r === 'caught');
  }

  // ---- the man you are out there: he goes where you go, as you go -- in the replay; you never see him (viewModes.js NearCull).
  beHim(i) {
    if (i === this.youAre) return;
    const L = this.logic, A = this.game.fieldView ? this.game.fieldView.actors : null, tell = (k, on) => { if (k < 0) return; L.fielders[k].you = on; if (A && A[k] && A[k].h) A[k].h.you = on; };
    tell(this.youAre, false); tell(i, true);
    this.youAre = i;
  }
  // He is (ox, oz) from you: made up by `by`, at a steady pace.
  makeUp(c, ox, oz, t, by) { c.ox = ox; c.oz = oz; c.from = t; c.by = Math.max(t + 0.3, by); }
  asYou(dt, t) {
    const g = this.game, c = this.catch, on = !!c && !c.ret && (c.state === 'live' || (c.state === 'done' && c.success && !!g.viewOverride));
    this.beHim(on ? c.fi : -1);
    if (!on || dt < 1e-5) return;
    const f = c.f, hp = g.input.headPose.p;
    if (c.dive) {
      // (full length he goes his own way: diving.js; and is with you again once he is up)
      if (t < doneAt(c.dive)) return;
      c.dive = null; this.makeUp(c, f.pos.x - hp.x, f.pos.z - hp.z, t, t + 1);
    }
    const k = clamp((c.by - t) / (c.by - c.from), 0, 1), x = hp.x + c.ox * k, z = hp.z + c.oz * k, e = Math.min(1, dt * 12);
    f.vel.x += ((x - f.pos.x) / dt - f.vel.x) * e; f.vel.z += ((z - f.pos.z) / dt - f.vel.z) * e;
    f.pos.x = x; f.pos.z = z; f.speed = hypot2(f.vel.x, f.vel.z);
    // (the way he runs; pulling up under it, back up its line)
    f.face = f.speed > 2 ? Math.atan2(f.vel.x, f.vel.z) : Math.atan2(-c.spec.dir.x, -c.spec.dir.z);
    const d = f.face - f.yaw;
    f.yaw += clamp(Math.atan2(Math.sin(d), Math.cos(d)), -8 * dt, 8 * dt);
  }
  // You have gone full length for it, and so does he, for the same ball (diving.js): the dive, or null.
  fullLength(c, t) {
    const g = this.game, f = c.f, Q = c.run.low, T = g.legs.air.T;
    landing(f, T, _at);
    const x = Q.x - _at.x, z = Q.z - _at.z, d = hypot2(x, z);
    const A = goFullLength(f, { T, d, x: Q.x, y: Q.y, z: Q.z, dx: d > 1e-3 ? x / d : 0, dz: d > 1e-3 ? z / d : 1, lx: _at.x, lz: _at.z }, t, g.world.ball, DIVE.holds, Math.max(0.6, this.logic.roomAhead(f, d > 1e-3 ? x / d : 0, d > 1e-3 ? z / d : 1) - 0.45));
    if (A) f.action = A;
    return A;
  }

  finishCatch(success) {
    const g = this.game, c = this.catch;
    c.state = 'done';
    c.success = success;
    const safe = c.run.safe, how = success ? c.run.how() : '';
    g.ui.prompt(success ? `${c.run.great ? 'WHAT A CATCH!' : 'CAUGHT!'}${how ? `\n${how}` : ''}` : safe ? 'It falls safe' : c.run.fumbleT != null ? 'Put down…' : 'Dropped…', 1.6, success ? '#7dff8a' : safe ? '#ffd34d' : '#ff9f43', { gaze: true });
    this.restoreViewAt = c.run.view ? (g.clock || 0) + (success ? 1.6 : 0.7) : 0;
    if (!success && !safe) g.say('drop');
  }

  endCatchView(force = false) {
    const g = this.game, L = this.logic, c = this.catch;
    if (g.viewOverride && (force || (this.restoreViewAt && (g.clock || 0) >= this.restoreViewAt))) {
      this.restoreViewAt = 0;
      g.endViewOverride();
      g.timeScaleTarget = 1;
      g.catchMarker.visible = false;
      g.catchSky = null;
      // (back to where you were: the ball you caught goes with the man who is you out there)
      if (c && c.success && L.ballOverride && L.ballOverride.hand) L.ballOverride = { pos: L.ballOverride.pos, holder: c.fi };
    }
    if (c && c.ret && c.state === 'done' && L.ballOverride && L.ballOverride.hand && force) L.ballOverride = null;
  }

  // Break the stumps at `end` `delay` s from now, with whoever holds the ball
  // there sweeping a glove into them (run-outs, stumpings, close calls).
  breakStumps(end, t, delay = 0.12) {
    const L = this.logic;
    const holder = L.ballOverride && L.ballOverride.holder != null ? L.fielders[L.ballOverride.holder] : (end === 'batting' ? L.fielders[0] : L.receiverAt(end));
    const a = holder && holder.action;
    if (a && a.type === 'take') a.breakAt = t + delay;
    else if (a && a.type === 'break') { if (a.at < t) a.at = t + delay; }
    // (the keeper sweeps the bails off only if he is at the stumps: off chasing
    // the ball, a throw that runs a batter out has hit them on its own)
    else if (holder && end === 'batting' && holder.keeper && hypot2(holder.pos.x, holder.pos.z - PITCH.battingStumpsZ) < KEEPER_BREAK_REACH) L.keeperBreak(t, t + delay);
    this.pendingBreak = { end, t: t + delay };
  }

  // The wicket at `end` is broken this instant (the replay cuts to that crease).
  breakNow(end, t) {
    const g = this.game;
    const w = g.world && g.world.wickets ? g.world.wickets.find((x) => x.end === end) : null;
    if (w) w.broken = true;                    // (a ball rolling into them later does not break them again)
    if (g.stumps[end].broken) return;
    g.stumps[end].break({ x: 0, y: 0, z: end === 'batting' ? -8 : 8 }, 1);
    g.sample('stumps') || g.sfx.stumps();
    g.sample('bails', { gain: 0.6 });
    g.replay.mark('break', t);
    g.replay.marks.breakEnd = end;
  }

  // A thrown ball carrying on (an overthrow, a fumble) has hit a set of stumps
  // itself (the ball physics): that wicket is broken by the fielding side's
  // throw -- a run-out if the batter heading there is short.
  onThrownWicket(e) {
    const L = this.logic;
    if (this.outcome || L.dead || L.throwArrived) return;
    L.throwArrived = { end: e.end, t: e.t, direct: true, rolled: true };
  }

  // What has happened out there: a throw has hit the stumps, got past everyone (overthrows) or been put down; a man has stopped a
  // ball at full length, got only a hand to it or none; or it has gone through his hands.
  onFieldEvent(e, t) {
    const g = this.game, L = this.logic, r = this.runs, yours = this.playerBatting;
    if (e.type === 'stumps') { this.breakNow(e.end, t); return; }
    if (this.outcome || L.dead) return;
    this.partner.look(t, e.type === 'misfield' || e.type === 'overthrow' ? LOOK : 0);
    if (e.type === 'stop') { g.say('good_fielding'); g.crowdReact('stop', yours ? 0.75 : 1.1); return; }
    if (e.type === 'beaten') { g.crowdReact('beaten', 0.7); return; }
    if (e.type === 'misfield') {
      g.say('misfield');
      g.ui.prompt(yours ? 'MISFIELD!' : 'Misfield!', 1.4, yours ? '#7dff8a' : '#ffb347');
      g.crowdReact(yours ? 'miss' : 'dropped', yours ? 1 : 0.5);
    }
    if (e.type === 'overthrow' || e.type === 'loose' || e.type === 'misfield') {
      if (e.type === 'overthrow' && L.hitT != null) {       // (the keeper's missed shy: the session calls that one)
        g.ui.prompt(yours ? (g.settings.partnerCalls === false ? 'OVERTHROW!  Run?' : 'OVERTHROW!') : 'Overthrow!', 1.6, yours ? '#7dff8a' : '#ffb347');
        g.crowdReact('close');
      }
      // The AI batters: more runs if the ball is well away and nobody is backing up.
      if (!yours && r.active && !r.closed) {
        const bold = 0.25 + 0.5 * (g.aiBatter.aggression || 0.4);
        this.ropeWatch = false;
        this.turnedBack = false;
        this.aiRunsLeft = planMoreRuns(L.estimateBack(t), r, bold, g.rng);
      }
    }
  }

  // Your partner's call (partner.js): is there a run in it? Told to go back, or to dive, when a throw is beating you home.
  partnerCalls(t) {
    const g = this.game;
    if (g.settings.partnerCalls === false) return;
    const c = this.partner.hear(t, this.logic, this.runs);
    if (c === '') return;
    const S = SAYS[c];
    g.ui.prompt(S[0], S[2], S[1], CALLED);
    if (S[3] && g.input.left) g.input.left.pulse(S[3], 60);
  }

  // ------------------------------------------------------------- per frame
  // The player's head, the umpires and the batters, for everyone to keep clear of.
  // Where the player is: your head in the headset; on a monitor (whose camera
  // may be anywhere) where your batter / bowler stands.
  playerSpot() {
    const g = this.game, s = g.session;
    if (!g.input) return null;
    if (g.input.xr || !s || (g.viewOverride && !g.viewOverride.scene)) return g.input.headPose ? g.input.headPose.p : null;       // (out in the field for a catch: there)
    if (s.isBowling && g.bowlerHead) return g.bowlerHead().p;
    if (s.body) return s.body();
    return g.input.headPose ? g.input.headPose.p : null;
  }

  // (Every frame: so it all goes into kept objects and lists, refilled --
  // nothing here is made new each frame. The lists are cut to length.)
  keepClear(dt) {
    const g = this.game, L = this.logic, r = this.runs;
    const hp = this.playerSpot();
    // (nobody stands within FIELD_CLEAR of you; anyone on the move passes PLAYER_PATH wide)
    const ko = this._ko || (this._ko = { x: 0, z: 0, r: FIELD_CLEAR, path: PLAYER_PATH });
    const rko = this._rko || (this._rko = { x: 0, z: 0, r: EYE_CLEAR, striker: false });
    if (hp) { ko.x = rko.x = hp.x; ko.z = rko.z = hp.z; rko.striker = this.playerBatting; }
    L.keepOut = hp ? ko : null;
    r.keepOut = hp ? rko : null;
    g.nonStrikerView.avoid = hp;
    g.batterView.avoid = hp;
    // (and the way your head faces, flat: the man becoming you walks round to behind you, out of your view)
    const hq = hp && g.input && g.input.headPose ? g.input.headPose.q : null, af = this._af || (this._af = { x: 0, z: -1 });
    if (hq) {
      const fx = -2 * (hq.x * hq.z + hq.w * hq.y), fz = -(1 - 2 * (hq.x * hq.x + hq.y * hq.y)), fl = hypot2(fx, fz);
      if (fl > 1e-3) { af.x = fx / fl; af.z = fz / fl; }
    }
    g.batterView.avoidFwd = g.nonStrikerView.avoidFwd = af;
    if (g.umpires.keepClear) g.umpires.keepClear(g.umpires.visible ? hp : null, dt, FIELD_CLEAR);
    const ump = g.umpires.visible ? g.umpires.spots() : null;
    const obs = this._fObs || (this._fObs = []), P = this._fPool || (this._fPool = []);
    let n = 0;
    if (ump) for (let i = 0; i < ump.length; i++) obs[n] = circle(P, n++, ump[i].x, ump[i].z, UMPIRE_CLEAR, false);
    const bv = g.batterView, ns = g.nonStrikerView;
    if (bv.shown && bv.actor.visible) obs[n] = circle(P, n++, bv.actor.pos.x, bv.actor.pos.z, BATTER_CLEAR, false);
    if (ns.visible) obs[n] = circle(P, n++, ns.actor.pos.x, ns.actor.pos.z, BATTER_CLEAR, false);
    // The AI bowler walking back (not running in: his line is his own) is in everyone's way too.
    const bw = g.figures && g.figures.bowler.actor;
    if (bw && bw.visible && bw.state !== 'runup') obs[n] = circle(P, n++, bw.pos.x, bw.pos.z, BOWLER_CLEAR, false);
    // Your run-up is yours: between balls and while you run in nobody walks
    // or stands in the lane from your mark to the crease.
    const ses = g.session;
    if (this.playerFielding && ses && ses.run && hp && (L.dead || ses.state === 'ready')) {
      const z1 = BOWL_CREASE_Z, z0 = Math.min(hp.z, z1 - (ses.run.spec ? ses.run.spec.length : 0));
      for (let z = z0 - 1; z <= z1 + 1.01; z += 1.5) obs[n] = circle(P, n++, hp.x, z, LANE_CLEAR, true);     // (steered round; nobody is shoved out of it)
    }
    // a batter on his way off or in
    if (g.crew) { const lv = g.crew.leaving; for (let i = 0; i < lv.length; i++) obs[n] = circle(P, n++, lv[i].pos.x, lv[i].pos.z, BATTER_CLEAR, false); }
    obs.length = n;
    L.obstacles = obs;
    // (a walking umpire goes round the bowler and the batters)
    const uo = this._umpObs || (this._umpObs = []), UP = this._umpPool || (this._umpPool = []);
    n = 0;
    if (g.figures && g.figures.bowler.actor.visible) uo[n] = circle(UP, n++, g.figures.bowler.actor.pos.x, g.figures.bowler.actor.pos.z, 0.9, false);
    if (bv.shown && bv.actor.visible) uo[n] = circle(UP, n++, bv.actor.pos.x, bv.actor.pos.z, BATTER_CLEAR, false);
    if (ns.visible) uo[n] = circle(UP, n++, ns.actor.pos.x, ns.actor.pos.z, BATTER_CLEAR, false);
    uo[n] = circle(UP, n++, 0, PITCH.bowlingStumpsZ, STUMP_CLEAR + 0.2, false);
    if (hp) uo[n] = circle(UP, n++, hp.x, hp.z, FIELD_CLEAR, false);
    uo.length = n;
    g.umpires.obstacles = uo;
    // ... and he walks round the umpire, the batters and both sets of stumps.
    if (bw) {
      const bo = bw.obstacles || (bw.obstacles = []), BP = this._bwPool || (this._bwPool = []);
      n = 0;
      if (ump) for (let i = 0; i < ump.length; i++) bo[n] = circle(BP, n++, ump[i].x, ump[i].z, UMPIRE_CLEAR, false);
      if (bv.shown && bv.actor.visible) bo[n] = circle(BP, n++, bv.actor.pos.x, bv.actor.pos.z, BATTER_CLEAR, false);
      if (ns.visible) bo[n] = circle(BP, n++, ns.actor.pos.x, ns.actor.pos.z, BATTER_CLEAR, false);
      bo[n] = circle(BP, n++, 0, PITCH.bowlingStumpsZ, STUMP_CLEAR, false);
      bo[n] = circle(BP, n++, 0, PITCH.battingStumpsZ, STUMP_CLEAR, false);
      if (hp) bo[n] = circle(BP, n++, hp.x, hp.z, FIELD_CLEAR, false);
      bo.length = n;
    }
  }

  update(dt, t) {
    const g = this.game, w = g.world, L = this.logic, b = w.ball, r = this.runs;
    // The AI bowler is one man drawn by two figures: his own (run-up, delivery,
    // the walk back) and a fielder's (when he fields). Each takes over from
    // the other where he is, as he is: same place, facing, stride and pose.
    if (L.bowlerFields) {
      const i = L.fielders.length - 1, f = L.fielders[i], BA = g.figures.bowler.actor, FA = g.fieldView.actors[i];
      if (f.out && L.dead && !f.action && (f.state === 'return' || f.state === 'set') && g.fieldView.visible) {
        if (L.ballOverride && L.ballOverride.holder === i) L.ballOverride = null;   // (the ball goes with him, into his own figure)
        BA.takeOver(FA, f.speed);
        f.out = false; f.state = 'set'; f.target = null; f.speed = 0; f.vel.set(0, 0, 0);
        g.figures.bowler.show(true);
        FA.visible = false;
      } else if (!f.out && L.hitT != null && !L.dead && f.state !== 'set' && BA.visible) {
        f.out = true;
        FA.visible = true;
        FA.takeOver(BA);
        g.figures.bowler.show(false);
      }
    }
    this.keepClear(dt);
    // (a huddle while you bat: the men coming past you go round your off side, HUDDLE_ROUTE wide)
    // (side: away from the bat hand -- in the game underneath you always bat right-handed: hands.js)
    if (this._route) { const hp = this.playerSpot(); this._route = !!hp && routeHuddle(L, hp, 1); }
    // Where the ball goes back to once it is dead: the AI bowler's hand (his own
    // figure, or his fielding one while he is out), or the turf in front of you when you bowl.
    if (L.bowlerFields) {
      const fb = L.fielders[L.fielders.length - 1], A = fb.out ? g.fieldView.actors[L.fielders.length - 1] : g.figures.bowler.actor;
      A.handPos(_lob);
      const lt = this._lt || (this._lt = { x: 0, y: 0, z: 0, roll: false });
      lt.x = _lob.x; lt.y = _lob.y; lt.z = _lob.z; lt.roll = false;
      L.lobTarget = lt;
    } else {
      const hp = this.playerSpot(), lt = this._lt || (this._lt = { x: 0, y: 0, z: 0, roll: false });
      if (hp) { lt.x = hp.x; lt.y = 0; lt.z = hp.z + 0.6; lt.roll = true; }
      L.lobTarget = hp ? lt : null;
    }
    // A broken wicket is put back up once the ball is dead and its replay has
    // played (the view comes back in from dark then); with no replay, before the next ball.
    if (L.dead && g.replay && g.replay.marks && g.replay.marks.played && !g.replay.active && (g.stumps.batting.broken || g.stumps.bowling.broken)) {
      g.stumps.batting.reset(); g.stumps.bowling.reset(); w.resetWickets();
    }
    L.update(dt, t, b.active ? b : null, w);
    this.updateCatch(t);
    this.endCatchView();
    this.asYou(dt, t);

    // The keeper moves with the line of a ball that has not been hit, and
    // takes it only if he can physically reach it. If he can't, it runs away
    // behind him and the session treats it as byes.
    if (b.active && !b.batted && !b.padded && !L.outcome && !L.keeperHold && !L.keeperMissed && L.hitT == null) {
      L.keeperTrack(b, t);
      const got = L.keeperTry(b, t);
      if (got === 'take') { w.removeBall(); g.sample('gloves') || g.sfx.catchThud(); g.replay.mark('held', t); }
      else if (got === 'miss') g.crowdReact('close');
      // It has died short of him (a ball that stopped on the pitch, or one that
      // came to rest beside him out of the way of his gloves): he walks up and
      // picks it up -- the ball is dead (or, the batter out of his ground, a stumping).
      else if (!got && L.started && b.bounces > 0 && b.pos.z > PITCH.battingStumpsZ - DEAD_BALL_REACH && hypot2(b.vel.x, b.vel.z) < DEAD_BALL_SPEED && b.pos.y < 0.3) {
        if (L.keeperFetch(b, t) === 'take') { w.removeBall(); g.replay.mark('held', t); }
      }
    }
    // His throw at the stumps arrives: it breaks them, or it misses and runs on (byes).
    if (L.shy && !L.shy.done && t >= L.shy.at) {
      L.shy.done = true;
      if (L.shy.hit) this.breakNow('batting', t);
      else L.shyMissed(w, t);
    }
    // What happened out there this frame: the stumps hit, a throw that got away (overthrows), a stop, a misfield.
    if (L.events.length) { const ev = L.events; L.events = []; for (const e of ev) this.onFieldEvent(e, t); }

    // ---- running ----
    if (r.active && !this.outcome) {
      if (!this.playerBatting) {
        // A ball they watched heading for the rope has been stopped: run if there is time.
        if (this.ropeWatch && L.throw && !L.throw.released && r.completed === 0 && !r.running) {
          this.ropeWatch = false;
          const bold = 0.25 + 0.5 * (g.aiBatter.aggression || 0.4);
          this.aiRunsLeft = planRuns(L.throw.tArrive - t, bold, g.rng);
        }
        if (this.aiRunsLeft > 0 && t >= this.goAt && !r.running && r.call()) this.aiRunsLeft--;
        const th = L.throw;
        if (th && r.running) {
          // Will they make it? If clearly not (and still early in the run), they turn back, or one time in four go through with it; touch and go at
          // the end the throw is coming to: he dives.
          const see = underThrow(r, t, th);
          if (see === 'back' && !this.turnedBack) { this.turnedBack = true; if (g.rng() < 0.75) { r.turnBack(); this.aiRunsLeft = 0; } }
          if (see === 'dive') { r.diveEnd = th.end; r.dive(t); }
        }
      }
    }
    if (r.active) {
      // When you bat, your runner only exists while there is running to do: he
      // appears when a run is called…
      if (g.batterView.runnerOnly && !g.batterView.shown && (r.running || r.completed > 0)) g.batterView.show(true);
      // The batters keep moving after the ball is dead (finishing a run,
      // trotting back, getting up from a dive): nobody is left frozen mid-stride.
      r.stay = !!(g.session && g.session.state === 'review');     // a diver stays down while the third umpire looks at it
      // (what the runners know, for the drawing -- render/runMotion.js: is there another run in it, and when does the throw get there?)
      const th = L.throw, away = !!(th && th.released && !L.throwArrived);
      r.again = this.playerBatting ? (away ? 0 : 1) : this.aiRunsLeft > 0 ? 2 : 0;
      r.due = th && !L.throwArrived ? th.tArrive - t : Infinity;
      r.update(dt);
      if (r.running && !r.closed && Math.floor(t * 4.5) !== Math.floor((t - dt) * 4.5)) g.sample('footstep', { gain: 0.5 });
      // The AI striker stays in his shot until he actually sets off (the run,
      // if there is one, starts from wherever the shot has left him).
      const started = r.p > 1e-6 || r.running || r.down > 0;
      if (!started && !g.batterView.runnerOnly) {
        const a = g.batterView.actor;
        r.sStart = { x: a.pos.x, z: a.pos.z };
        g.batterView.running = null;
      } else g.batterView.running = r.state(true);
      g.nonStrikerView.running = g.nonStrikerView.visible ? r.state(false) : null;
    }
    // …and once the ball is dead and everyone has stopped, the batters walk to
    // their places for the next ball (crew.js).
    if (g.crew) g.crew.update(dt, t);

    // ---- the player picks the end to throw to ----
    const th = L.throw;
    if (this.playerFielding && th && !th.released && !this.outcome) {
      g.hint(THROW_HINTS, 0.4);       // up until the throw is away
      const R = g.input.right;
      if (R.buttons.a.down && L.setThrowEnd('batting')) g.ui.prompt('To the keeper!', 1.2);
      if (R.buttons.b.down && L.setThrowEnd('bowling')) g.ui.prompt("Bowler's end!", 1.2);
    }

    // ---- outcomes ----
    if (!this.outcome) {
      if (L.dropped && !this.droppedTold) {
        this.droppedTold = true; this.partner.look(t, LOOK);
        g.crowdReact(this.playerBatting ? 'close' : 'dropped');
        // (yours has been told: finishCatch)
        if (!this.catch || this.catch.state !== 'done') { g.say('drop'); g.ui.prompt(this.playerBatting ? 'DROPPED!' : 'Dropped…', 1.4, this.playerBatting ? '#7dff8a' : '#ff9f43'); }
      }
      if (this.playerBatting && r.active) this.partnerCalls(t);
      if (L.outcome) {                                   // boundary or catch
        this.takeLogicOutcome();
      } else if (L.throwArrived) {
        const ta = L.throwArrived, end = ta.end;
        const short = r.running ? r.shortBy() : -1;
        const ot = L.overthrow ? overthrowRuns : null;
        if (r.running && short > 0) {
          this.outcome = { kind: 'runout', runs: r.completed, end, margin: short, who: r.headingTo(end), direct: !!ta.direct };
          if (ta.direct) this.breakNow(end, t);          // (the ball has broken them itself)
          else this.breakStumps(end, t, 0.12);
          r.close({ stop: !r.diving, short });
        } else if (ta.direct && !(r.rate !== 0 && short > -0.45)) {
          // A direct hit with the batters home: the ball comes off the stumps
          // and is still in play (they may run again on it): overthrows.
          L.throwArrived = null;
          L.directRunsOn(t);
        } else {
          // Made their ground: the run counts, and they finish it as they were going
          // (running through, or sliding in on the chest) instead of being put on the line.
          const close = r.rate !== 0 && short > -1.2 ? -short : null;
          const runs = r.makeGround();
          this.outcome = { kind: 'runs', runs, closeCall: close, end, overthrows: ot ? ot(runs, L.overthrow.base).overthrows : 0 };
          if (!ta.direct) g.sample('gloves', { gain: 0.7 });
          r.close();
        }
      }
    }

    const ballPos = b.active ? _v.set(b.pos.x, b.pos.y, b.pos.z) : (g.ballOverride ? _v.copy(g.ballOverride.pos) : null);
    const states = L.states();
    // (the fielder you are catching as, under it: his hands come up to where it will come down)
    const cc = this.catch;
    if (this.youAre >= 0) {
      const st = states[this.youAre], s = cc.spec;
      st.under = cc.state === 'live' && hypot2(s.x - st.x, s.z - st.z) < 2.5 ? Math.max(0, cc.tArrive - t) : -1;
      st.ux = s.x; st.uy = s.y; st.uz = s.z;
    }
    if (cc && cc.run && cc.run.held && L.ballOverride && L.ballOverride.hand) cc.run.hold();      // (the ball in the hand that caught it)
    // (everyone else whose body a lunging fielder must not go into)
    const others = this._others || (this._others = []);
    others.length = 0;
    if (g.umpires.visible) { const us = g.umpires.spots(); for (let i = 0; i < us.length; i++) others.push(us[i]); }
    const ba = g.batterView.shown && g.batterView.actor, na = g.nonStrikerView.visible && g.nonStrikerView.actor, wa = g.figures.bowler.actor;
    if (ba && ba.visible) others.push(ba.h.root.position);
    if (na && na.visible) others.push(na.h.root.position);
    if (wa && wa.visible) others.push(wa.h.root.position);
    const hp = this.playerSpot();
    if (hp) others.push(hp);                             // (nor into you)
    // (ready and crouched while the ball is on its way: not once the keeper has taken it or it has beaten him)
    const ready = this.delivering && !L.keeperHold && !L.keeperMissed;
    const vc = this._viewCtx || (this._viewCtx = { t: 0, ball: null, live: false, delivering: false, cam: null, others: null });
    vc.t = t; vc.ball = ballPos; vc.live = !L.dead && L.hitT != null; vc.delivering = ready; vc.cam = g.input.headPose.p; vc.others = others;
    g.fieldView.update(dt, states, vc);
    g.particles.pollDives(states, t);                    // (grass flecks where a fielder dives)
    // The ball you hold out there is in his hand in the replay, whatever you do with yours.
    g.tapeBall = null;
    if (this.youAre >= 0 && cc.success && L.ballOverride && L.ballOverride.hand) {
      const h = L.ballOverride.hand, k = sstep(0, 0.3, t - cc.at), a = cc.f.action, T = this._tape || (this._tape = new THREE.Vector3());
      if (a && !(a.lead > 0) && t - a.t0 < 0.3) g.fieldView.glovesPos(this.youAre, T); else g.fieldView.ballHandPos(this.youAre, T);
      g.tapeBall = T.set(h.x + (T.x - h.x) * k, h.y + (T.y - h.y) * k, h.z + (T.z - h.z) * k);
    }

    // Stumps broken by a glove: they fly when the hand gets there.
    if (this.pendingBreak && t >= this.pendingBreak.t) {
      const end = this.pendingBreak.end;
      this.pendingBreak = null;
      this.breakNow(end, t);
    }

    // Ball in a fielder's hands: both hands at the moment of the catch, then
    // held in the right hand (never floating between them).
    if (L.ballOverride) {
      const o = L.ballOverride;
      if (o.hand) _w.set(o.hand.x, o.hand.y, o.hand.z);
      else if (o.holder != null && o.holder >= 0) {
        const a = L.fielders[o.holder].action;
        // (between both hands only while they are together round it: half-way between two
        // hands still on their way in would be in the chest)
        const both = a && (a.type === 'keep' || a.type === 'take' || (a.type === 'catch' && !(a.lead > 0))) && t - a.t0 < 0.3 && g.fieldView.handsApart(o.holder) < 0.22;
        if (both) g.fieldView.glovesPos(o.holder, _w); else g.fieldView.ballHandPos(o.holder, _w);
      } else if (L.throw && t < L.throw.tStart) {
        const i = L.fielders.indexOf(L.throw.f);
        const a = L.throw.f.action;
        // (on its way until his hand is on it: pickup.js)
        if (!a || a.type !== 'pickup' || t >= a.t0 + a.lag) g.fieldView.ballHandPos(i, _w); else ballOnItsWay(a, t - a.t0, _w);
      } else if (L.lob && L.lob.released && L.lobFrom) {
        // The ball tossed back: from his hand, the difference fading out along the lob.
        const lb = L.lob, i = L.fielders.indexOf(L.lobFrom);
        if (!lb.handFrom) { lb.handFrom = new THREE.Vector3(); g.fieldView.handPos(i, lb.handFrom); }
        const k = 1 - clamp((t - lb.tStart) / Math.max(1e-3, lb.tArrive - lb.tStart), 0, 1);
        _w.copy(o.pos);
        _w.x += (lb.handFrom.x - lb.from.x) * k; _w.y += (lb.handFrom.y - lb.from.y) * k; _w.z += (lb.handFrom.z - lb.from.z) * k;
        // ... and into his hand wherever it has got to (he is walking back to his mark)
        const lt = L.lobTarget;
        if (!lb.roll && lt && !lb.relay) { const e = sstep(0.5, 1, 1 - k); _w.x += (lt.x - lb.to.x) * e; _w.y += (lt.y - lb.to.y) * e; _w.z += (lt.z - lb.to.z) * e; }
      } else {
        _w.copy(o.pos);
        // A throw leaves from the thrower's hand (where it was drawn a frame
        // ago), not from the logic's point in his chest: the difference fades out along the flight.
        const th = L.throw;
        if (th && th.released && t < th.tArrive) {
          if (!th.handFrom) { th.handFrom = new THREE.Vector3(); g.fieldView.ballHandPos(L.fielders.indexOf(th.f), th.handFrom); }
          const k = 1 - clamp((t - th.tStart) / Math.max(1e-3, th.tArrive - th.tStart), 0, 1);
          _w.x += (th.handFrom.x - th.from.x) * k; _w.y += (th.handFrom.y - th.from.y) * k; _w.z += (th.handFrom.z - th.from.z) * k;
          // ... and arrives in the receiver's gloves wherever he has got to (not at a
          // fixed point he may still be running to, through his arm or chest).
          const ri = th.receiver ? L.fielders.indexOf(th.receiver) : -1;
          if (ri >= 0 && g.fieldView.actors[ri].visible) {
            const e = sstep(0.4, 1, 1 - k);
            g.fieldView.glovesPos(ri, _g);
            _w.x += (_g.x - th.to.x) * e; _w.y += (_g.y - th.to.y) * e; _w.z += (_g.z - th.to.z) * e;
          }
        }
      }
      const bo = this._ballO || (this._ballO = { pos: { x: 0, y: 0, z: 0 } });
      bo.pos.x = _w.x; bo.pos.y = _w.y; bo.pos.z = _w.z;
      g.ballOverride = bo;
      g.ballView.setVisible(true);
      this.ownOverride = true;
    } else if (!b.active && this.ownOverride) {
      // (only its own: the bowler's hand holds the ball through his run-up (batting.js), which this
      // used to drop every frame, leaving the ball drawn at the foot of the stumps)
      g.ballOverride = null;
      this.ownOverride = false;
    }

  }
}

void PITCH;
