// You bowl at the AI batter, headless: the deliveries the game makes from
// your aim (bowlingInput.js playerDelivery, the aim marker on), the AI
// batter's own plan and swing as a bat in the physics world (aiBatter.js), the
// session's pad check and LBW judging (lbwFlow.js padHit, lbw.js: the umpire,
// and the batter's review of a wrong one), bowled off the stumps, and the
// field for a ball he hits (fielding.js: caught, a boundary, or fielded and
// the runs the AI batters would take, running.js planRuns). Used by
// aiBalance.test.js and to measure the batter's balance.
import { Vec3, makeRng } from '../src/physics/math.js';
import { PhysicsWorld } from '../src/physics/world.js';
import { predict } from '../src/physics/trajectory.js';
import { CONFIG } from '../src/config.js';
import { AIBatter } from '../src/game/aiBatter.js';
import { BatGeometry, aiBatConfig } from '../src/physics/bat.js';
import { playerDelivery } from '../src/game/bowlingInput.js';
import { playerBowler, autoPaceKmh } from '../src/game/bowlerTypes.js';
import { padHit } from '../src/game/lbwFlow.js';
import { trackLbw, umpireDecision, lawOut } from '../src/game/lbw.js';
import { aiWillReview } from '../src/game/edgeTrack.js';
import { Fielding } from '../src/game/fielding.js';
import { planRuns } from '../src/game/running.js';
import { FIELD_CLEAR, FAST_CLEAR } from '../src/game/playerSpace.js';
import { chooseCatch, planFrom } from '../src/game/catching.js';
import { FieldRead } from '../src/game/gaps.js';
import { lineOn, lengthOn } from '../src/game/pitches.js';

const DT = 1 / 72;
const UMPIRE = { easy: 0.8, medium: 0.86, hard: 0.92 };      // (lbwFlow.js ACC)
// Where you aim (the marker: where it pitches): x across (+ off side), length m from the stumps.
export const AIMS = {
  goodOff: { fast: { x: 0.1, len: 6.5 }, spin: { x: 0.1, len: 4.6 }, label: 'good length, off stump' },
  fullMiddle: { fast: { x: 0.0, len: 3.4 }, spin: { x: 0.0, len: 2.8 }, label: 'full, middle' },
  yorker: { fast: { x: -0.06, len: 1.0 }, spin: { x: -0.06, len: 1.0 }, label: 'yorker, middle and leg' },
  backOff: { fast: { x: 0.35, len: 8.6 }, spin: { x: 0.35, len: 6.3 }, label: 'back of a length, outside off' },
};
// A sensible bowler's spread (aim 'mix'): 60% good length on or just outside off, 20% full and
// straight, 10% short, 10% yorkers, each spread over its band.
const _mix = { x: 0, len: 0, cls: '' };
export function mixAim(kind, rng) {
  const u = rng(), j = (a, b) => a + (b - a) * rng(), spin = kind === 'spin';
  if (u < 0.6) { _mix.x = j(0.05, 0.3); _mix.len = spin ? j(4.0, 5.5) : j(5.5, 7.5); _mix.cls = 'good'; }
  else if (u < 0.8) { _mix.x = j(-0.08, 0.08); _mix.len = spin ? j(2.4, 3.4) : j(2.8, 4.0); _mix.cls = 'full'; }
  else if (u < 0.9) { _mix.x = j(-0.1, 0.25); _mix.len = spin ? j(6.5, 7.5) : j(8.5, 10); _mix.cls = 'short'; }
  else { _mix.x = j(-0.1, 0.05); _mix.len = j(0.6, 1.4); _mix.cls = 'yorker'; }
  // (as this pitch wants it: pitches.js; the good one changes nothing)
  _mix.len = lengthOn(_mix.len); if (spin) _mix.x = lineOn(_mix.x, 'off', 0.8);
  return _mix;
}
const CHOICES = { fast: ['stock', 'stock', 'outswinger', 'inswinger', 'offcutter', 'legcutter', 'slower'], spin: ['offbreak', 'offbreak', 'offbreak', 'armball', 'doosra'] };

// n balls at `aim` ('goodOff' ...) by 'fast' (the fast bowler) or 'spin' (the off-spinner).
// Returns counts: bowled, lbw, caught, r0..r6 (runs off a ball he hit; r0 = dot), beaten (played
// and missed, not out: off the pad too), left, appeals (pad hits: you appeal every one), plumb (of
// them, out by the Law: the rest are the close ones and the not-outs), edges, your catch chances
// (catching.js chooseCatch: skyChances -- skiers and outfield catches -- of which skyCaught held, and
// closeChances: edges and the flat ones at the ring),
// byShot: { shot: { n, out, pad, edge, miss, runs } }, byEx: { misplay kind: {...} },
// byCls: { length band (the mix's good / full / short / yorker, or the aim): {...} }.
// auto: bowled as the game's auto run-up bowls them (bowling.js autoBowl): the stock ball at the
// machine's pace (130 km/h) or, outside the bowler's range, his stock pace (bowlerTypes.js autoPaceKmh),
// released exactly at the aim; otherwise a
// pace across his range, a few degrees off the aim, and one of his deliveries at random.
// profile: the batter (squad.js batProfile; null: the standard one). hold: how often you hold a chance
// (null: the level's catchSkill, as the in-game harness takes them; a player new to it holds fewer).
// expect: the batter's expectation of the full one pinned before every ball (aiBatter.js sawLength: 0 -- each
// yorker a surprise, 1 -- he knows it is coming); null: he learns it from what you bowl, as in the game.
// set: the field you bowl to ({ key, powerplay }: fields.js); null: the standard one.
// each: called after every ball with (plan, ball, res), ball = { dir, exit, vy, q, edge }: to look at one kind of ball.
// c.pre: the balls he set up for the full one before it was bowled ({ out, away }: aiBatter.js premeditate).
export function bowlAt({ aim = 'fullMiddle', kind = 'fast', difficulty = 'medium', n = 200, seed = 1, aggression = 0.35, auto = false, profile = null, hold = null, expect = null, set = null, each = null } = {}) {
  const rng = makeRng(seed * 9973 + 7);
  const world = new PhysicsWorld(CONFIG, seed);
  const ai = new AIBatter();
  world.addBat('ai', ai, new BatGeometry(aiBatConfig()), 1);      // (his bat, as game.js gives him: bat.js aiBatConfig)
  const bowler = playerBowler(kind === 'spin' ? 'offspin' : 'fast');
  const MIX = aim === 'mix';
  let A = MIX ? null : AIMS[aim][kind];
  const B = CONFIG.bowling;
  const c = { bowled: 0, lbw: 0, caught: 0, stumped: 0, r0: 0, r1: 0, r2: 0, r3: 0, r4: 0, r6: 0, dot: 0, beaten: 0, left: 0, appeals: 0, plumb: 0, edges: 0, skyChances: 0, closeChances: 0, skyCaught: 0, byShot: {}, byEx: {}, byCls: {}, pre: { out: 0, away: 0, charge: 0, across: 0 } };
  const ball = { res: '', edge: false, keeper: null };
  // (the field he sees: bowling.js gives him the men where they stand)
  const F0 = new Fielding({ rng: makeRng(1), spinner: kind === 'spin', bowlerFields: false });
  if (set) F0.setField(set.key, { powerplay: !!set.powerplay });
  const men = new FieldRead(F0.fielders);
  const krng = makeRng(seed * 7919 + 3);         // (the keeper's: his shy at the stumps, kept off the batting stream)
  let t = 0;
  for (let i = 0; i < n; i++) {
    world.resetWickets(); world.removeBall(); ai.reset();
    // Your release: the aim (a few degrees off it either way), a pace across the bowler's range, one of his deliveries.
    const rel = new Vec3(0.5, 2.05, -18.95);
    if (MIX) A = mixAim(kind, rng);
    const aimPt = { x: A.x, z: -A.len };
    const effort = auto ? Math.pow((autoPaceKmh(bowler, 130) - bowler.pace[0]) / Math.max(1, bowler.pace[1] - bowler.pace[0]), 1 / 0.85)
      : kind === 'spin' ? 0.35 + 0.4 * rng() : 0.55 + 0.4 * rng();
    const speed = (B.effortHandSpeed[0] + (B.effortHandSpeed[1] - B.effortHandSpeed[0]) * effort) * 2.6 / B.paceMultiplier;
    const el = (B.neutralElevationDeg + (auto ? 0 : rng.gauss() * 4)) * Math.PI / 180;
    const az = Math.atan2(aimPt.x - rel.x, aimPt.z - rel.z) + (auto ? 0 : rng.gauss() * 4 * Math.PI / 180);
    const vel = new Vec3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).scale(speed);
    const dir = new Vec3(Math.sin(az), 0, Math.cos(az));
    const choice = auto ? bowler.deliveryList[0].key : CHOICES[kind][Math.floor(rng() * CHOICES[kind].length)];
    const d = playerDelivery({ releasePos: rel, handVel: vel, handAngVel: dir.clone().scale(kind === 'spin' && !auto ? 30 : 0), palmDir: dir, swingChoice: 0, bowler, choice, paceScale: 1, aim: aimPt, assist: true, rng });
    t += 4;
    world.time = t;
    world.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: d.seamDeg, seamRandomScale: 0.5 });
    ai.setProfile(difficulty, profile);
    ai.aggression = aggression;
    if (expect != null) ai.expect = expect;
    const plan = ai.planDelivery(world.ball.clone(), t, rng, { charge: (CONFIG.ai.charge[difficulty] ?? 0.4), men });
    // (down the pitch to it: the keeper, up to the spinner, can stump him if it beats him -- bowling.js keeperHold)
    ball.keeper = plan.adv ? new Fielding({ rng: krng, spinner: kind === 'spin', bowlerFields: false }) : null;
    if (plan.pre) c.pre[plan.pre]++;
    playBall(world, ai, plan, t, rng, difficulty, ball);
    let res = ball.res;
    if (res === 'r') res = field(world, rng, aggression, world.time, difficulty, kind === 'spin', c, hold, set);        // he hit it: the field (from now: the hit)
    if (each) each(plan, ball, res);
    if (res === 'padNotOut' || res === 'lbw') { c.appeals++; if (ball.plumb) c.plumb++; }
    if (res === 'r0') c.dot++;
    if (res !== 'padNotOut') c[res]++;
    else c.beaten++;
    if (ball.edge) c.edges++;
    const key = plan.shot.type + (plan.shot.charge ? '+charge' : plan.shot.push ? '+push' : '');
    const S = c.byShot[key] || (c.byShot[key] = { n: 0, out: 0, pad: 0, edge: 0, miss: 0, runs: 0 });
    S.n++;
    const runs = res[0] === 'r' ? +res.slice(1) : 0;
    S.runs += runs;
    if (process.env.AIBAL_LOG && key === process.env.AIBAL_LOG) console.log('LOG', key, (plan.ex && plan.ex.kind) || '-', plan.info.length.toFixed(1), plan.info.xb.toFixed(2), plan.shot.loft.toFixed(2), (ball.exit || 0).toFixed(1), (+ball.q || 0).toFixed(2), ball.vy.toFixed(1), ball.dir.toFixed(2), ball.edge ? 'E' : '.', res, plan.pre || '-');
    const ck = MIX ? A.cls : aim;
    const K = c.byCls[ck] || (c.byCls[ck] = { n: 0, bowled: 0, lbw: 0, caught: 0, shout: 0, runs: 0, b4: 0, dot: 0 });
    K.n++; K.runs += runs; if (res === 'bowled' || res === 'lbw' || res === 'caught' || res === 'stumped') K[res] = (K[res] || 0) + 1; if (res === 'lbw' || res === 'padNotOut') K.shout++;
    if (res === 'r4' || res === 'r6') K.b4++; if (res === 'r0' || res === 'beaten' || res === 'left' || res === 'padNotOut') K.dot++;
    const xk = (plan.ex && plan.ex.kind) || '-';
    const X = c.byEx[xk] || (c.byEx[xk] = { n: 0, bowled: 0, lbw: 0, caught: 0, shout: 0, runs: 0 });
    X.n++; X.runs += runs; if (res === 'bowled' || res === 'lbw' || res === 'caught' || res === 'stumped') X[res] = (X[res] || 0) + 1; if (res === 'lbw' || res === 'padNotOut') X.shout++;
    if (res === 'bowled' || res === 'lbw' || res === 'caught' || res === 'stumped') S.out++;
    if (res === 'lbw' || res === 'padNotOut') S.pad++;
    if (ball.edge) S.edge++;
    if (res === 'beaten' || res === 'bowled' || res === 'padNotOut' || res === 'stumped') S.miss++;
  }
  return c;
}

// The session's pad box for the AI batter at t (bowling.js checkLive: AIBatter.padAt).
const _pad = { x: 0, z: 0, halfX: 0.2, front: 0.24, back: 0.24 }, _box = { halfX: 0.2, front: 0.24, back: 0.24 };

// One delivery to the bat or the pads or past, into out: res 'bowled' | 'lbw' | 'padNotOut' | 'beaten' | 'stumped' | 'left' | 'r' (hit); edge.
// out.keeper (a Fielding, when he came down the pitch): the keeper takes what beats him and goes for the stumping.
function playBall(world, ai, plan, t0, rng, difficulty, out) {
  out.res = playOut(world, ai, plan, t0, rng, difficulty, out);
}
function playOut(world, ai, plan, t0, rng, difficulty, out) {
  const b = world.ball, path = [];
  let bounced = false, hit = null, padded = false;
  out.edge = false; out.plumb = false; out.exit = 0; out.q = 0; out.vy = 0; out.dir = 0;
  for (let t = t0 + DT; t < t0 + 3; t += DT) {
    world.advanceTo(t);
    for (const e of world.drainEvents()) {
      if (e.type === 'bounce' && !e.batted && !bounced) { bounced = true; ai.adjust(world.ball.clone(), world.time); }
      if (e.type === 'bat' && e.batId === 'ai' && !hit) { hit = e; out.edge = !!e.isEdge; out.exit = e.speedOut; out.q = e.quality; out.vy = world.ball.vel.y; out.dir = Math.atan2(world.ball.vel.x, -world.ball.vel.z); }
      if (e.type === 'wicket' && e.end === 'batting' && !e.thrown && (!hit || e.t - hit.t < 0.6)) return 'bowled';
    }
    if (hit) return 'r';
    // (past the bat, he goes back for his ground: bowling.js retreat; the keeper takes it and attacks the stumps)
    const K = out.keeper;
    if (K && plan.adv && plan.C && b.pos.z > plan.C.z + 0.35) ai.retreat(t);
    if (K && !padded && b.active && !b.batted) {
      K.keeperTrack(b, t); K.update(DT, t, null, null);
      if (K.keeperTry(b, t) === 'take') return stumping(K, ai, t, difficulty);
      if (K.keeperMissed) return 'beaten';
    }
    if (b.active && !b.batted) path.push({ x: b.pos.x, y: b.pos.y, z: b.pos.z });
    if (!padded && plan.shot.type !== 'pull' && plan.shot.type !== 'cut') {
      const pad = ai.padAt(t, _pad);
      _box.halfX = pad.halfX; _box.front = pad.front; _box.back = pad.back;
      if (padHit(b, pad.x, pad.z, _box, path.length > 1 ? path[path.length - 2] : null)) {
        padded = true;
        const shotOffered = plan.shot.type !== 'leave';
        let track = null;
        try { track = trackLbw({ impactState: b.clone(), cfg: CONFIG }); } catch { track = null; }
        // (you appeal whenever it hits him: the umpire decides; a wrong one he may review)
        const given = umpireDecision(track, { shotOffered, rng, accuracy: UMPIRE[difficulty] });
        const truth = lawOut(track, { shotOffered });
        out.plumb = truth;
        if (given && !truth && aiWillReview({ kind: 'lbw', aiBatting: true, onFieldOut: true, truthOut: false, left: 1, rng })) return 'padNotOut';
        return given ? 'lbw' : 'padNotOut';
      }
    }
    if (b.pos.z > (K ? K.fielders[0].pos.z + 1 : 2.4) || !b.active) break;
  }
  return plan.shot.type === 'leave' ? 'left' : 'beaten';
}

// The keeper has it and the batter is down the pitch (bowling.js): back in time, a dot; out of his
// ground (the third umpire's call is the truth), stumped -- standing back, run out by his shy if it hits.
function stumping(K, ai, t, difficulty) {
  if (ai.safe(t)) return 'beaten';
  const at = K.keeperAttack(t, K.rng, CONFIG.keeper.shyHit[difficulty] ?? 0.5), atk = K.attack;
  if (atk.kind === 'shy' && !atk.hit) return 'beaten';
  return ai.advanceAt(at) - 0.5 > 0 ? 'stumped' : 'beaten';
}

// (the striker, where fieldController.js planCatch keeps you out of his space)
const STRIKER_AT = { x: -0.4, z: -1.1 };

// A ball he hit, to the field: 'caught' | 'r0'..'r6'.
export function field(world, rng, aggression, t0, difficulty, spinner, tally = null, hold = null, set = null) {
  const b = world.ball;
  const skill = CONFIG.ai[difficulty] || CONFIG.ai.medium;    // (the field's hands and arms by the difficulty, as fieldController.js)
  // (you bowl: the field is the ten others -- modes.js fieldForBowling, bowlerFields false)
  const L = new Fielding({ rng, catchSkill: skill.catchSkill, throwSkill: 0.85 + (skill.catchSkill - 0.55) / (0.88 - 0.55) * 0.3, spinner, bowlerFields: false });
  L.autoRuns = false;
  if (set) L.setField(set.key, { powerplay: !!set.powerplay });
  const pred = predict(b, { maxTime: 8, h: 1 / 240 });
  L.onHit(b, t0, pred);
  // (a catch is yours when you bowl: fieldController.js planCatch puts you where it can be taken and you
  // take it or drop it -- here at the level's catchSkill, as the in-game harness takes them; a chance
  // with no point to take it from, the fielder there takes himself)
  // (catching.js chooseCatch: a close one -- an edge, a flat one at the ring -- or a skier / outfield catch)
  const ch = L.plan && L.plan.airborne ? chooseCatch(pred.samples, { ...planFrom(L), bat: STRIKER_AT, eyeY: 1.62 }) : null;
  let dropAt = Infinity, mine = null, liveAt = Infinity, you = null;
  if (ch) {
    if (tally) tally[ch.kind === 'sky' ? 'skyChances' : 'closeChances']++;
    if (rng() < (hold ?? skill.catchSkill)) { if (tally && ch.kind === 'sky') tally.skyCaught++; return 'caught'; }
    mine = L.fielders[L.plan.fi]; mine.playerControlled = true; dropAt = t0 + ch.tArrive + 0.3;
    // (from when the chance is on you stand at it, and nobody stands in your space -- fieldController.js
    // keepClear: the slip beside the keeper you have become is pushed off, and has no second go at your drop)
    you = { x: ch.stand.x, z: ch.stand.z, r: FIELD_CLEAR, path: FAST_CLEAR };
    liveAt = t0 + ch.tStart;
  }
  const est = L.estimateReturn();
  const bold = 0.25 + 0.5 * aggression;
  const runs = L.boundaryAhead() || est === 0 ? 0 : est === Infinity ? 3 : planRuns(est, bold, rng);
  for (let t = t0 + DT; t < t0 + 14; t += DT) {
    world.advanceTo(t);
    if (you && t >= liveAt) L.keepOut = you;
    for (const e of world.drainEvents()) {
      if (e.type === 'boundary') L.onBoundary(e);
      // (played on: into his stumps off the bat, before anyone has fielded it -- bowling.js)
      if (e.type === 'wicket' && e.end === 'batting' && !e.thrown && !L.fielded && e.t - t0 < 0.6) return 'bowled';
    }
    if (mine && (t >= dropAt || b.bouncesSinceBat > 0 || !b.active)) { if (b.active) L.playerDropped(mine, b); else mine.playerControlled = false; mine = null; }
    L.update(DT, t, b.active ? b : null, world);
    if (L.outcome) {
      if (L.outcome.kind === 'caught') return 'caught';
      if (L.outcome.kind === 'boundary') return L.outcome.runs === 6 ? 'r6' : 'r4';
    }
    // (fielded: the runs they called that they can still finish before his throw is in -- the rest they turn back from)
    if (L.fielded) return `r${Math.min(3, runs, L.throw ? planRuns(L.throw.tArrive - t0, bold, rng) : runs)}`;
  }
  return `r${Math.min(3, runs)}`;
}
