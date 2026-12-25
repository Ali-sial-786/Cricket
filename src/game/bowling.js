// Bowling session: the player bowls from the bowler's end to the AI batter.
// Pick the delivery (A / B), run in (hold right GRIP or left TRIGGER), hold the
// right trigger (ball in hand), bowl overarm and let go in the delivery stride.
import { CONFIG } from '../config.js';
import { Vec3, clamp, DEG, hypot2, hypot3 } from '../physics/math.js';

// After the result is shown, wait this long (s) at most for the batters and fielders to be in place.
const UNHIT_DEAD = 6;           // s of game time after the release: a ball nobody hit and nobody is doing anything with is dead
const ATTACK_DEAD = 2.5;         // s after the keeper's attack was due: dead ball, whatever became of it
const WAIT_HURRY = 1.0, WAIT_CAP = 4, WAIT_CAP_WICKET = 10;
const _hold = new Vec3();
import { PITCH, lengthName, lineName, groundDistance, battingPoppingZ, bowlingPoppingZ } from '../physics/pitch.js';
import { predict, crossingAtZ } from '../physics/trajectory.js';
import { playerDelivery } from './bowlingInput.js';
import { LbwFlow } from './lbwFlow.js';
import { Seen, meets, strikes, judge, edgeOnto, shapeNow, BLOWS } from './struck.js';
import { SAID } from './bodyHit.js';
import { isWide, heldBallAlpha, strikerHeights, isShortPitched, BouncerCount, bouncerCall } from './bowlingRules.js';
import { ThirdUmpireFlow } from './thirdUmpire.js';
import { Reviews } from './reviews.js';
import { Innings, runsText, shotAngle, firstInningsAggression } from './scoring.js';
import { FIELDS, YOUR_FIELDS, inPowerplay } from './fields.js';
import { batProfile, SQUADS } from './squad.js';
import { pitchNow, pitchLine, wearOf } from './pitches.js';
import { playerBowler, seamFromWrist, stepDelivery, deliveryInfo, PLAYER_BOWLER_ORDER, autoPaceKmh, ballName, ballCalled } from './bowlerTypes.js';
import { MIRROR, said } from './hands.js';
import { RunUp } from './runup.js';
import { AI_HOME } from './aiBatter.js';
import { HINTS } from '../ui/controllerHint.js';
import { opened, called, callText, plus, boardOf, cleared } from './challengePlay.js';
import { noteBall } from './matchCharts.js';

const _palm = new Vec3();
const RUN_BUTTONS = ['grip', 'ltrig', 'key'];
// Ball mesh: the seam is the equator (normal = local Y). Upright seam = normal across the pitch.
const S2 = Math.SQRT1_2;
const SEAM_CANT = 0.5;           // rad: the seam turned off straight for full swing

export class BowlingSession {
  // challenge: the one this is (challenges.js), or null
  constructor(game, { kind = 'bowlnets', title = 'Nets · Bowling', innings = null, fielders = null, aggression = 0.35, onDone = null, challenge = null } = {}) {
    this.game = game;
    this.challenge = challenge;
    this.own = this.kinds && !this.kinds.includes(game.settings.bowlerType) ? this.kinds[0] : null;      // (the bowler a challenge asks for: the one of your settings stays)
    this.kind = kind;
    this.title = title;
    this.innings = innings;
    this.field = fielders;
    this.baseAggression = aggression;
    this.onDone = onDone;
    this.isBowling = true;
    this.state = 'ready';
    this.swingChoice = 0;
    this.holding = false;
    this.stats = { balls: 0, runs: 0, wickets: 0, dots: 0, beaten: 0, edges: 0, fastest: 0 };
    this.calibSamples = [];
    this.done = false;
    const s = game.settings;
    this.aim = { x: 0.08, z: -6.5 };
    this.assist = this.aimOn;
    this.reviews = new Reviews(CONFIG.match.reviews);   // 2 per side this innings
    this.lbw = new LbwFlow(game, this.reviews);
    this.third = new ThirdUmpireFlow(game);
    this.reviewFlow = null; this.pendingRes = null;
    this.path = [];
    this.seen = new Seen(); this.struck = this.judging = null;       // the ball from frame to frame; where it hit him this ball (struck.js)
    this.partnership = 0; this.dots = 0;
    this.noBall = false; this.freeHit = false; this.stumpAt = 0;
    this.bouncers = new BouncerCount();   // fast short-pitched balls this over (ICC 41.6)
    this.keeperUp = false;           // the keeper stands up to the spinners
    this.fieldKey = 'standard';      // the field you have set (fields.js), kept until you change it
    this.seamYaw = 0;                // how far the wrist has been turned since gripping the ball (rad)
    this.pick = null;                // the delivery picked with A / B (null = the stock ball)
    this.run = null;                 // the run-up (see runup.js), made at your mark
    this.autoRun = false; this.autoIn = 0.5;      // desktop B: run in and bowl by itself (with no run-up: autoIn s from now, once the arm has come over)
    this.latched = {};               // run buttons still down from a menu click: let go first (at your mark only)
    this.rigShift = 0;               // m the run-up moved you this frame after the controllers were read
    this.cardKey = '';
  }

  get bowler() { return playerBowler(this.own || this.game.settings.bowlerType); }
  // The bowlers you can be: a challenge may be for the quicks or the spinners alone (null: any). At a mat there is no aim marker
  // to put the ball on, and nobody bats.
  get kinds() { const c = this.challenge; return c ? c.def.bowlers || null : null; }
  get atMat() { return !!this.challenge && this.challenge.def.how === 'mat'; }
  get aimOn() { return !!this.game.settings.aimMarker && !this.atMat; }
  // No ball after this one: the innings is over, or a challenge without one.
  get over() { return this.innings ? this.innings.complete : !!this.challenge && this.challenge.done; }
  // The delivery to bowl: the picked one, or null when the wrist decides (Settings: by feel).
  get choice() { return this.game.settings.bowlByFeel ? null : deliveryInfo(this.bowler, this.pick).key; }
  // Seam position for this ball: A / B plus the wrist turn. -1 inswing .. +1 outswing.
  get seam() { return this.bowler.spinner ? 0 : clamp(this.swingChoice + seamFromWrist(this.seamYaw), -1, 1); }
  seamText() {
    const s = this.seam;
    if (!this.game.settings.bowlByFeel) return deliveryInfo(this.bowler, this.pick).label;
    if (this.bowler.spinner) return this.bowler.deliveries;
    return Math.abs(s) < 0.05 ? 'seam upright' : `${s > 0 ? 'OUT-swing' : 'IN-swing'} ${Math.round(Math.abs(s) * 100)}%`;
  }
  // Matches: only at the start of an over (at your mark). Nets: any time.
  canChangeBowler() {
    if (!this.innings) return true;
    return this.state === 'ready' && !this.runStarted() && this.innings.thisOver.length === 0;
  }
  setBowler(key) {
    const g = this.game;
    if (key === this.bowler.key) return true;
    if (this.kinds && !this.kinds.includes(key)) { g.ui.prompt(`This one is for ${playerBowler(this.kinds[0]).spinner ? 'the spinners' : 'the quicks'}`, 1.8, '#ffb347'); return false; }
    if (!this.canChangeBowler()) { g.ui.prompt('You can change bowler at the start of an over', 1.8, '#ffb347'); return false; }
    this.own = this.kinds ? key : null;
    if (!this.kinds) { g.settings.bowlerType = key; g.saveSettings(); }
    this.swingChoice = 0; this.seamYaw = 0; this.pick = null;
    this.keeperUp = this.bowler.spinner;
    if (this.field && this.state === 'ready') this.field.setSpinner(this.keeperUp);
    if (this.state === 'ready') this.toMark();
    g.ui.prompt(`You are bowling ${this.bowler.label.toLowerCase()}`, 2.5, '#ffd34d');
    g.sfx.ui();
    this.updateHud();
    return true;
  }
  // Your field, from the next ball on: the men go to it while you are at your mark (X, the bowler page), two of them
  // back at the most while the powerplay lasts. True if the powerplay has just begun or ended.
  setField(key = this.fieldKey) {
    if (!this.field) return false;
    this.fieldKey = key;
    const on = inPowerplay(this.innings), was = this.field.logic.powerplay;
    this.field.setField(key, { powerplay: on });
    return on !== was;
  }
  // X at your mark: the next of your fields.
  stepField(dir = 1) {
    const g = this.game, n = YOUR_FIELDS.length;
    if (!this.field) return;
    this.setField(YOUR_FIELDS[(YOUR_FIELDS.indexOf(this.fieldKey) + dir + n) % n]);
    const F = FIELDS[this.fieldKey];
    g.input.left.pulse(0.15, 15); g.sfx.ui(); g.ui.wakeCards();
    g.ui.prompt(`Field: ${F.label}\n${F.tip}`, 2, '#cfe3f5');
    g.ui.setHud({ last: this.howTo() });
  }

  // The bowler page (opening a menu pauses play).
  chooseBowler() { this.game.ui.openMenu('bowler'); }
  stepPick(dir) {
    const g = this.game;
    this.pick = stepDelivery(this.bowler, this.choice, dir);
    g.input.right.pulse(0.15, 15); g.sfx.ui();
    this.updateHud();
  }

  // ------------------------------------------------------------- run-up
  // Back to the top of your mark (an instant reposition).
  toMark() {
    const g = this.game, b = this.bowler;
    this.run = new RunUp(CONFIG.bowling.runUp[b.key] || CONFIG.bowling.runUp.fast, { enabled: !!g.settings.runUp });
    this.autoRun = false; this.latchRunButtons();
    this.fumbled = false;
    // Put back at your mark from somewhere else: the view comes in from dark, it does not just jump.
    if (g.rigOffset && Math.abs(g.rigOffset.z + this.run.dist) > 0.5 && g.replay && g.replay.fade && !g.ui.menuOpen) g.replay.fade.cut();
    g.setRigOffset(0, -this.run.dist);
    g.showRunMarks(this.run.enabled ? this.run.spec : null);
    if (this.state === 'ready') g.ui.setHud({ last: this.howTo() });     // back on the mark: instructions again
  }
  // Running in (or, without a run-up, the ball gripped): the batter settles, fielders walk in.
  runStarted() { return this.run && this.run.enabled ? this.run.started : this.holding; }
  runButtons(input) {
    const R = input.right, L = input.left, D = input.desktop;
    return { grip: R.buttons.squeeze.pressed, ltrig: L.buttons.trigger.pressed, key: !input.xr && D.held('KeyR') };
  }
  // A run button that is down now (a menu click, the last ball) has to be let go
  // before it can start a run from your mark.
  latchRunButtons() {
    const b = this.runButtons(this.game.input);
    this.latched = {};
    for (const k of RUN_BUTTONS) if (b[k]) this.latched[k] = true;
  }
  runHeld(input) {
    const b = this.runButtons(input), started = !!(this.run && this.run.started);
    let held = false;
    for (const k of RUN_BUTTONS) {
      if (!b[k]) delete this.latched[k];
      else if (started || !this.latched[k]) held = true;       // once running, any run button keeps you going
    }
    return this.autoRun || held;
  }
  onMenuChanged(open) {
    if (open) return;
    if (this.challenge && this.run && !this.told) { this.told = true; opened(this.game, this.challenge); }      // (the bowler page is closed: now it can be read)
    this.latchRunButtons();
    // Back from the menu mid run-up: a moment to find the button again before it is a pull-out.
    if (this.run && this.run.enabled && this.state === 'ready') this.run.grace(CONFIG.bowling.runUp.menuGrace);
  }
  // Running in (a run under way, ball not yet bowled): the menu click is ignored.
  runningIn() { return this.state === 'ready' && !!(this.run && this.run.enabled && this.run.started); }
  startedRunning() {
    const g = this.game;
    // The delivery has started: the instructions get out of the way.
    g.ui.setHud({ last: '' });
    g.ui.clearHints();
    g.aiBatter.setReady(g.world.time + 0.15);
    if (this.field && !this.field.delivering) this.field.beginDelivery();
  }
  // Drive the run-up (real time) and move you with it.
  stepRun(dt) {
    const g = this.game, run = this.run;
    if (!run || !run.enabled) { if (this.autoRun && this.state === 'ready' && (this.autoIn -= dt) <= 0) { this.autoRun = false; this.autoBowl(); } return; }
    const z0 = g.rigOffset ? g.rigOffset.z : -run.dist;
    const ev = run.update(dt, this.runHeld(g.input));
    if (ev === 'start' || ev === 'resume') { if (ev === 'start') this.startedRunning(); g.input.right.pulse(0.12, 12); }
    else if (ev === 'commit') g.input.right.pulse(0.25, 20);
    else if (ev === 'pullout') g.ui.prompt(`Pulled out — hold ${g.input.xr ? 'GRIP' : 'R'} to carry on`, CONFIG.bowling.runUp.resumeWindow, '#cfe3f5');
    else if (ev === 'crease' && this.autoRun && this.state === 'ready') { this.autoRun = false; this.autoBowl(); }
    else if (ev === 'cancel' || ev === 'backToMark' || ev === 'deadBall') {
      // A tap that hardly moved you is no pull-out: quietly back on the mark.
      if (ev === 'deadBall') { g.ui.prompt('Dead ball — back to your mark', 2.2, '#ffb347'); g.umpires.signal('deadball', g.clock); }
      else if (ev === 'backToMark') g.ui.prompt('Back to your mark', 1.4, '#cfe3f5');
      g.aiBatter.reset();
      if (this.field) { this.field.reset(); this.field.setSpinner(this.keeperUp); }
      this.toMark();
      return;
    }
    g.setRigOffset(0, -run.dist);
    this.rigShift = -run.dist - z0;              // (the controllers were read before this move: handShift)
  }

  usesY() { return false; }

  // A replay has just put you back at the crease: straight on to your mark
  // (one move from the replay, not a second one a moment later).
  afterReplay() { if (this.state === 'settle') this.timer = 0; }

  // What may be in your view (src/ui/ui.js quiet): once your delivery has
  // started (you are running in, or without a run-up the ball is gripped)
  // nothing at all until the ball has left your hand; then, while it is in
  // play, only the calls of the moment (what you bowled, the throw). At your
  // mark, pulled out of a run or after dropping the ball: everything.
  // An appeal (your window to appeal included), an umpire's decision, a DRS
  // review or the third umpire is under way (lbwFlow.js, thirdUmpire.js): the
  // ball is dead but nothing may skip on to the next delivery yet.
  decisionPending() {
    return this.state === 'review' || !!(this.lbw && this.lbw.active) || !!(this.third && this.third.active) || !!(this.game.drs && this.game.drs.active);
  }

  quiet() {
    if (this.state === 'live') return 'live';
    if (this.state !== 'ready' || this.fumbled) return null;
    const r = this.run;
    if (r && r.enabled) return r.state === 'running' || r.state === 'committed' || r.state === 'crease' ? 'clear' : null;
    return this.holding ? 'clear' : null;
  }

  // The ball is no longer in your hand: solid again, your fingers open.
  dropHeldBall() {
    const g = this.game;
    g.ballView.setFade(1);
    if (g.playerBowler) g.playerBowler.hold(false);
  }
  // The ball in your fingers (your figure's hand comes round it: viewModes.js PlayerBowlerActor): true size, where your
  // hand is now, and never in front of your eyes: it fades out as the hand comes up to your face.
  holdBall() {
    const g = this.game, R = g.input.right;
    if (!R.connected || !R.seen) { this.dropHeldBall(); return; }
    _hold.set(...CONFIG.bowling.ballHoldOffset).applyQuat(R.gripPose.q).add(R.gripPose.p);
    _hold.z += this.handShift;
    g.ballView.setFade(heldBallAlpha(_hold, g.input.headPose.p));
    g.ballView.setVisible(true);
    g.ballView.update(_hold, 0, null, false);
    if (!g.playerBowler) return;
    g.playerBowler.hold(true);
    g.playerBowler.seam(R.gripPose.q, g.input.xr, this.bowler.spinner, this.seam * SEAM_CANT, g.ballView.mesh.quaternion);
  }
  // m the drawn hands go on along the pitch from where the controllers were read: the run-up has moved you since, and only
  // a headset's are read again when it does (Game.setRigOffset). (The ball leaves your hand -- attemptRelease, before the
  // run-up's next step -- where it is about to be drawn: rigShift, the last step.)
  get handShift() { return this.game.input.xr || this.game.ui.menuOpen ? 0 : this.rigShift; }

  enter() {
    const g = this.game;
    g.setEnd('bowling');
    if (this.innings) this.innings.left = MIRROR.on;       // (played to left-handers: its wagon wheel, broadcast.js)
    g.machine.setVisible(false);
    g.machine.setCue(0);
    g.aiBatter.setDifficulty(g.settings.difficulty);
    g.aiBatter.reset();
    g.aiBatter.forget();          // (a new innings: he has not seen your yorkers yet -- his expectation starts again)
    g.aiBat.enabled = !this.atMat;
    g.setTeams(false);
    g.batterView.runnerOnly = false;
    g.batterView.running = null;
    g.batterView.show(!this.atMat);
    g.nonStrikerView.show(!!this.innings);
    // Wider of the stumps than usual, so he is not at the edge of your view at the crease.
    this.nsHome = g.nonStrikerView.home.clone();
    g.nonStrikerView.home.set(CONFIG.bowling.nonStriker[0], 0, CONFIG.bowling.nonStriker[1]);
    g.nonStrikerView.reset();
    g.umpires.place(true);
    g.umpires.show(!!this.field);
    if (this.field) this.field.enter();
    this.keeperUp = this.bowler.spinner;
    if (this.field) this.field.setSpinner(this.keeperUp);
    this.setField();
    if (this.innings && !this.challenge) { g.say('toss', { choice: 'bowl' }); g.say('innings', { chase: this.innings.target != null }); }
    if (this.atMat) this.layMat();
    // By feel there is no delivery card: show the old hints.
    if (g.settings.bowlByFeel) g.coach('bowl', this.bowler.spinner ? [HINTS.bowl] : [HINTS.bowl, HINTS.outswing, HINTS.inswing], 8);
    this.toMark();
    this.resetEnds();
    this.updateAim();
    this.updateHud();
    g.ui.setHud({ big: 'Your ball', bigColor: '#ffd34d', last: this.howTo(), detail: this.innings && this.pitch ? pitchLine(this.pitch.key, wearOf(this)) : '' });
    this.chooseBowler();
  }

  exit() {
    const g = this.game;
    g.aiBat.enabled = false;
    g.batterView.show(false);
    g.aimMarker.visible = false;
    if (this.challenge) cleared(g);
    g.ui.setBowlCard(null);
    this.dropHeldBall();
    g.showRunMarks(null);
    g.setRigOffset(0, 0);
    if (this.field) this.field.exit();
    g.nonStrikerView.show(false);
    if (this.nsHome) { g.nonStrikerView.home.copy(this.nsHome); g.nonStrikerView.reset(); }
    g.umpires.show(false);
    g.drs.hide();
    g.timeScaleTarget = 1;
    g.ballOverride = null;
    g.ui.setHud({ players: '' });
    g.ui.showHud(true);
  }

  howTo() {
    const g = this.game, run = g.settings.runUp;
    if (g.settings.bowlByFeel) {
      return g.input.xr
        ? (this.bowler.spinner ? 'Roll the wrist at release · back of the hand = the wrong \'un' : said('Turn the wrist before you bowl (or A/B) = swing · roll at release = cutter · back of hand = slower'))
        : 'Mouse: hold, sweep down, release · B auto-bowl · Q/E wrist roll (+H back of hand) · Z/X swing · 1–4 bowler';
    }
    if (this.field) { const F = FIELDS[this.fieldKey]; return `Field: ${F.label} · ${F.tip}`; }      // (how to bowl it is on the delivery card)
    return g.input.xr
      ? said(`${run ? 'Hold GRIP to run in · ' : ''}hold TRIGGER, bowl overarm, let go${this.atMat ? '' : ' · A / B: delivery'}`)
      : this.atMat ? `${run ? 'Hold R to run in · ' : ''}hold the mouse, sweep down, let go` : `${run ? 'Hold R: run in · ' : ''}hold the mouse, sweep down, let go · Z/X: delivery · B: auto-bowl`;
  }

  footer() {
    if (this.field) return this.game.input.xr ? said('Sticks: aim, look · A/B: delivery · X: field · B: appeal · A: review · Y: menu') : 'Arrows: aim · R: run in · Z/X: delivery · F: field · B: auto-bowl · Esc: menu';
    if (this.atMat) return this.game.input.xr ? said('R stick: look · A/B: delivery · Y: menu') : 'R: run in · Z/X: delivery · 1–4: bowler · Esc: menu';      // (no aim marker there)
    return this.game.input.xr ? said('L / R stick: aim / look · A/B: delivery · B appeal · A review · Y: menu') : 'Arrows: aim · R: run in · Z/X: delivery · B: auto-bowl · 1–4: bowler · Esc: menu';
  }

  resetEnds() {
    const g = this.game;
    g.stumps.batting.reset(); g.stumps.bowling.reset();
    g.world.resetWickets();
  }

  updateAim() {
    const g = this.game;
    g.aimMarker.visible = this.aimShown();
    g.aimMarker.position.set(this.aim.x, 0, this.aim.z);
  }
  // The marker is there while you can aim: not with the ball in play or a decision pending, not once the
  // innings is over, not through a ceremony or a replay (it sat beside the batters all through the result),
  // and not with a card or menu up (it drew over the result card from the desktop camera, REVIEW16 D4).
  aimShown() {
    const g = this.game;
    return this.aimOn && !this.done && this.state !== 'live' && this.state !== 'review'
      && !(g.ceremony && g.ceremony.active) && !(g.replay && g.replay.active) && !(g.ui && g.ui.menuOpen);
  }

  // ------------------------------------------------------------- input
  handleInput(input) {
    const R = input.right, L = input.left, D = input.desktop;
    if (this.state === 'ready') {
      const g = this.game, seamer = !this.bowler.spinner, byFeel = g.settings.bowlByFeel;
      if (R.buttons.a.down || R.buttons.b.down) {
        // A = next delivery, B = previous (desktop Z / X).
        if (!byFeel) this.stepPick(R.buttons.a.down ? 1 : -1);
        // By feel, seamers: A = seam to the slips (out-swing), B = to fine leg (in-swing); again for upright.
        else if (seamer) { const want = R.buttons.a.down ? 1 : -1; this.swingChoice = this.swingChoice === want ? 0 : want; this.updateHud(); R.pulse(0.15, 15); g.ui.prompt(`Seam: ${this.seamText()}`, 1.2, '#ffd34d'); }
        else g.ui.prompt(`${this.bowler.label}: roll the wrist at release`, 1.5, '#cfe3f5');
      }
      if (!input.xr) PLAYER_BOWLER_ORDER.forEach((k, i) => { if (D.took('Digit' + (i + 1))) this.setBowler(k); });
      if ((input.xr ? L.buttons.a.down : D.took('KeyF')) && !this.runStarted()) this.stepField();
      if (R.buttons.trigger.down) {
        this.holding = true; this.seamYaw = 0; this.seamShown = 0; g.sfx.ui();
        if (!this.run.enabled) this.startedRunning();
      }
      // By feel: with the ball in the hand, turning the wrist left / right angles the seam (it locks once the arm is moving).
      if (byFeel && this.holding && seamer && input.xr && R.linVel.length() < 1.5) {
        this.seamYaw = clamp(this.seamYaw + R.angVel.y * (g.realDt || 0.014), -0.9, 0.9);
        const s = this.seam, step = Math.round(s * 4);
        if (step !== this.seamShown) { this.seamShown = step; R.pulse(0.2, 12); this.updateHud(); }
        g.ui.prompt(`Seam: ${this.seamText()}`, 0.3, Math.abs(s) < 0.05 ? '#cfe3f5' : '#ffd34d');
      }
      if (this.holding && R.buttons.trigger.up) this.attemptRelease();
      if (!input.xr && D.took('KeyB')) {
        // Auto-bowl: run in by itself, then let it go at the crease. (At a mat it is your aim that counts.)
        if (this.atMat) g.ui.prompt('This one is yours to bowl: hold the button, sweep down, let go', 2.2, '#ffb347');
        else if (this.run.enabled && this.run.canRelease) this.autoBowl();
        else if (!this.autoRun) { this.autoRun = true; this.autoIn = CONFIG.bowling.armSwing; if (!this.run.enabled) this.startedRunning(); }
      }
    }
    if (L.buttons.a.down && this.state === 'settle') this.timer = 0;
    if (!R.connected || R.tracked === false) this.holding = false;
  }

  attemptRelease() {
    const g = this.game, R = g.input.right;
    this.holding = false;
    // Only in the delivery stride or at the crease; anywhere else you keep the ball.
    if (!this.run.canRelease) { g.ui.prompt(`Run in first — hold ${g.input.xr ? 'GRIP' : 'R'}`, 1.8, '#ffb347'); return; }
    // Pace: the fastest the hand came down in the last quarter-second.
    // Length: the hand's direction as you let go (early = up/full, late = down/short).
    // Line: the way the hand was travelling across the ground over the last 0.12 s.
    // Running in moves the rig: take your own run out of the hand's world motion
    // (XR velocities are already relative to the rig; poses are not).
    const runV = this.run.enabled ? this.run.speed : 0, vz = R.hasXRVel || g.input.xr ? 0 : runV;    // (headset velocities are the rig's own, either way)
    const last = R.history[R.history.length - 1];
    let pk = null, pkS = -1;
    for (let i = R.history.length - 1; i >= 0; i--) {
      const h = R.history[i];
      if (last.t - h.t > CONFIG.bowling.peakWindowMs / 1000) break;     // (the history is on the real clock: relative to its last sample)
      const sp = hypot3(h.v.x, h.v.y, h.v.z - vz);
      if (sp > pkS) { pkS = sp; pk = h; }
    }
    const rel = (v) => new Vec3(v.x, v.y, v.z - vz);
    if (!pk || !last || pkS < CONFIG.bowling.minReleaseHandSpeed) {
      // Barely moving (e.g. let go by your face): no delivery. You keep your run and can grip again.
      this.fumbled = true;                       // (this delivery is off: the message may show)
      g.ui.prompt('Dropped it — grip again and bowl through', 1.8, '#ffb347');
      g.ui.setHud({ big: 'Dropped', bigColor: '#ffb347' });
      g.aiBatter.reset();
      this.seamYaw = 0; this.updateHud();
      return;
    }
    const dir = rel(last.v).length() > pkS * 0.45 ? rel(last.v) : rel(pk.v);
    let from = last;
    for (let i = R.history.length - 1; i >= 0; i--) { from = R.history[i]; if (last.t - from.t >= 0.12) break; }
    const dx = last.p.x - from.p.x, dz = last.p.z - from.p.z - runV * (last.t - from.t);
    const aimAzDeg = hypot2(dx, dz) > 0.05 ? Math.atan2(dx, dz) / DEG : null;
    const pos = R.gripPose.p.clone().add(new Vec3(...CONFIG.bowling.ballHoldOffset).applyQuat(R.gripPose.q));
    pos.z += this.rigShift;
    this.bowl({ releasePos: pos, handVel: dir, handAngVel: pk.w.clone(), palmDir: g.palmDir(_palm).clone(), paceSpeed: pkS, aimAzDeg });
  }

  // Desktop helper: a clean release at the marker with the machine pace.
  autoBowl() {
    const g = this.game, D = g.input.desktop;
    const rel = new Vec3(0.55, 2.05, -19.4);                 // (where his hand is then: viewModes.js)
    const bw = this.bowler;
    const kmh = autoPaceKmh(bw, g.settings.machine.paceKmh);
    const E = CONFIG.bowling.effortHandSpeed;
    const effort = Math.pow((kmh - bw.pace[0]) / Math.max(1, bw.pace[1] - bw.pace[0]), 1 / 0.85);
    const speed = (E[0] + (E[1] - E[0]) * effort) * 2.6 / CONFIG.bowling.paceMultiplier;
    const el = (this.neutralElev() ?? CONFIG.bowling.neutralElevationDeg) * DEG;
    const az = Math.atan2(this.aim.x - rel.x, this.aim.z - rel.z);
    const v = new Vec3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).scale(speed);
    const roll = (D.held('KeyQ') ? 1 : 0) - (D.held('KeyE') ? 1 : 0);
    const w = new Vec3(Math.sin(az), 0, Math.cos(az)).scale(roll * 30);
    const dirv = new Vec3(Math.sin(az), 0, Math.cos(az));
    this.bowl({ releasePos: rel, handVel: v, handAngVel: w, palmDir: D.held('KeyH') ? dirv.scale(-1) : dirv });
  }

  neutralElev() { return typeof this.game.settings.bowlNeutralElevDeg === 'number' ? this.game.settings.bowlNeutralElevDeg : null; }

  bowl({ releasePos, handVel, handAngVel, palmDir = null, paceSpeed = null, aimAzDeg = null }) {
    const g = this.game;
    const d = playerDelivery({
      releasePos, handVel, handAngVel, palmDir, paceSpeed, aimAzDeg,
      swingChoice: this.seam,
      bowler: this.bowler,
      choice: this.choice,
      paceScale: this.run.paceFactor,
      aim: this.aimOn ? this.aim : null,      // (the marker on = the ball pitches on it)
      assist: this.aimOn,
      neutralElevDeg: this.neutralElev(),
      rng: g.rng,
    });
    this.delivery = d;
    this.fumbled = false;
    this.run.released();
    this.dropHeldBall();
    if (!this.bowler.spinner) { const a = this.seam * SEAM_CANT / 2, sn = Math.sin(a) * S2, cs = Math.cos(a) * S2; g.ballView.mesh.quaternion.set(sn, sn, cs, cs); }   // (it leaves upright, or angled to swing)
    this.resetEnds();
    g.world.launch({ pos: d.releasePos, vel: d.vel, spin: d.spin, swing: d.swing, seamDeg: d.seamDeg, seamRandomScale: 0.5 });
    g.ballView.setVisible(true);
    g.ballView.clearTrail();
    g.input.right.pulse(CONFIG.haptics.releaseIntensity, CONFIG.haptics.releaseDurationMs);
    g.sample('whoosh', { gain: 0.5 }) || g.sfx.whoosh(d.speed * 0.5);
    this.path.length = 0; this.shotOffered = true;
    g.say('release', { type: ballCalled(d.name), length: d.fullToss ? 'full_toss' : d.length < 2 ? 'yorker' : d.length > 11 ? 'bouncer' : undefined, pace: d.paceKmh });
    this.launchT = g.world.time;
    // Where it would pass the stumps (for the one-line summary at the bounce).
    // And at the popping crease (the bouncer limit: the height it would have passed him at).
    try {
      const pr = predict(g.world.ball, { maxTime: 2.5, h: 1 / 240 }), c = crossingAtZ(pr, PITCH.battingStumpsZ), k = crossingAtZ(pr, battingPoppingZ), b0 = pr.bounces[0];
      this.atStumps = c ? { x: c.x, y: c.y } : null;
      this.atCrease = k ? { y: k.y, bounced: !!b0 && b0.pos.z < battingPoppingZ } : null;
    } catch { this.atStumps = null; this.atCrease = null; }
    this.state = 'live';
    this.hit = null; this.byes = null; this.firstBounce = null; this.adjusted = false; this.crossedCrease = false; this.wide = false; this.beamerChecked = false; this.shortChecked = false;
    this.stumpAt = 0; this.pendingRes = null; this.reviewFlow = null;
    this.seen.reset(); this.struck = this.judging = null;
    // Overstepping: your head is past the popping crease as you let go.
    this.noBall = false;
    this.freeHit = !!(this.innings && this.innings.freeHit);
    if (this.innings && g.input.xr && g.input.headPose.p.z > bowlingPoppingZ + CONFIG.match.overstep) this.callNoBall('overstepped — stay behind the line');
    if (d.note) g.ui.prompt(d.note, 2.6, '#ffb347');
    this.keeperUp = this.bowler.spinner;                   // the keeper stands up to the spinners
    // The batter reads it in the next frame (readBall), from the ball as it leaves your hand and at that moment, so nothing he
    // does changes for it (he has a tenth of a second and more before he moves): a ball let go and his plan for it, in one, was
    // the longest frame of every ball.
    this.unread = { ball: g.world.ball.clone(), t: g.world.time, late: false }; g.eventFrame = true;
    if (this.field) { if (!this.field.delivering) this.field.beginDelivery(); this.field.released(); }
    g.aimMarker.visible = false;
    const run = this.run.enabled ? ` · run-up ${this.run.best.toFixed(1)} m/s (pace ×${this.run.paceFactor.toFixed(2)})` : '';
    // The big line is just the launch speed (always fits); what it was goes underneath.
    g.ui.setHud({ big: `${Math.round(d.vel.length() * 3.6)} km/h`, bigColor: '#ffffff', last: `${cap(ballName(d.name))}${d.spinAmount ? ` · ${Math.round(d.spinAmount * 100)}% spin` : ''}${run}`, detail: '' });
    this.ballPace = d.paceKmh;
    if (d.paceKmh > this.stats.fastest) this.stats.fastest = d.paceKmh;
    if (g.bowlCalibPending) this.calibSamples.push(d.elevDeg);
  }

  // The computer's batter reads the ball you have bowled and picks his stroke. Each batter in the order has their own ability.
  readBall() {
    const g = this.game, u = this.unread, diff = g.settings.difficulty;
    this.unread = null; g.eventFrame = true;                 // (no canvas is painted in this frame: ui.js update)
    if (this.atMat) return;
    const card = this.innings && this.innings.card;
    const prof = card && card.onStrike ? batProfile(card.onStrike.position, SQUADS.away.team) : null;
    g.aiBatter.setProfile(diff, prof);
    g.aiBatter.aggression = clamp(this.aggressionNow() + (prof ? prof.aggr : 0) + (this.freeHit ? 0.4 : 0), 0.05, 1);
    const plan = g.aiBatter.planDelivery(u.ball, u.t, g.rng, { charge: (CONFIG.ai.charge[diff] ?? 0.4) * (prof ? prof.charge : 1) * (this.freeHit ? 1.3 : 1), men: this.field ? this.field.read() : null });
    const sp = setUpCall(plan);
    if (sp) { if (sp.say) g.say(sp.say); g.ui.prompt(sp.text, 1.2, '#ffd34d'); }
  }

  callNoBall(why) {
    const g = this.game;
    if (this.noBall || !this.innings) return;
    this.noBall = true;
    g.umpires.signal('noball', g.clock);
    g.ui.prompt(`NO BALL — ${why}`, 2.6, '#ffb347');
    g.sample('umpire_not_out', { gain: 0.6 });
  }

  // Close run-outs go to the third umpire. Returns true if the result waits for the verdict.
  upstairs(res) {
    const g = this.game, lim = CONFIG.match.thirdUmpire;
    let margin = null;
    if (res.kind === 'runout' && res.margin < lim) margin = res.margin;
    else if (res.kind === 'runs' && res.closeCall != null && res.closeCall < lim * 0.8) {
      margin = -res.closeCall;
      const end = res.end || 'batting';
      if (this.field) this.field.breakStumps(end, g.simTime, 0.05);
    }
    if (margin == null) return false;
    this.pendingRes = res; this.reviewFlow = this.third; this.state = 'review';
    this.third.start({ kind: 'run_out', end: res.end || 'batting', margin, out: res.kind === 'runout' });
    return true;
  }

  aggressionNow() {
    const inn = this.innings;
    if (!inn || inn.target == null) return firstInningsAggression(inn, this.baseAggression + pitchNow().go);
    const need = inn.runsNeeded, balls = Math.max(1, inn.ballsLeft);
    const rate = need / balls;                 // runs per ball required
    const wk = inn.wicketsLimit - inn.wickets;
    let a = clamp(0.15 + rate * 0.35, 0.1, 0.95);
    if (wk <= 1) a *= 0.75;
    return a;
  }

  // ------------------------------------------------------------- per frame
  update(dt, t) {
    const g = this.game;
    g.aimMarker.visible = this.aimShown();
    if (this.done) return;
    const L = g.input.left;
    if (this.state !== 'live' && this.aimOn && (Math.abs(L.stick.x) > 0.15 || Math.abs(L.stick.y) > 0.15)) {
      this.aim.x = clamp(this.aim.x - L.stick.x * 0.8 * dt, -1.0, 1.0);
      this.aim.z = clamp(this.aim.z - L.stick.y * 3.0 * dt, -13, -0.3);
      this.updateAim();
    }
    if (this.field) this.field.update(dt, t);
    // The run-up goes on after the ball has gone (a committed run reaches the crease).
    this.rigShift = 0;
    if (this.state === 'ready' || this.state === 'live' || this.state === 'settle') this.stepRun(g.realDt || dt);
    this.updateCard();
    if (this.state === 'ready') {
      if (this.field && this.runStarted() && !this.field.delivering) this.field.beginDelivery();
      this.holdBall();
    } else if (this.state === 'live') {
      try { if (this.unread) { if (this.unread.late) this.readBall(); else this.unread.late = true; } this.checkLive(t); } catch (e) { this.deadOnError(e); }
    } else if (this.state === 'review') {
      try {
        const flow = this.reviewFlow || this.lbw;
        flow.update(g.realDt || dt);
        if (flow.done) {
          const res = flow === this.lbw ? this.lbw.result({ kind: 'dot', padded: true }) : this.pendingRes;
          this.reviewFlow = null;
          this.finish(res);
        }
      } catch (e) { this.deadOnError(e); }
    } else if (this.state === 'settle') {
      this.timer -= dt;
      // You get the ball back once the batters are at their ends (a new batter
      // has come in) and the fielders are back; the wait is capped, and past
      // WAIT_HURRY s whoever is not there runs.
      let ready = true;
      if (this.timer <= 0 && this.field && !(this.innings && this.innings.complete)) {
        this.waitPeople = (this.waitPeople || 0) + dt;
        const cap = g.crew && g.crew.busy && g.crew.busy() ? WAIT_CAP_WICKET : WAIT_CAP;
        ready = this.field.settled() || this.waitPeople > cap;
        if (!ready && this.waitPeople > WAIT_HURRY) this.field.hurry(cap - this.waitPeople);
      }
      if (this.timer <= 0 && ready) {
        if (this.over) { this.complete(); return; }
        this.nextBall();
      }
    }
  }

  // Your next ball: back on your mark with the ball (a new over: the bowler page).
  nextBall() {
    const g = this.game;
    if (this.field) { this.field.reset(); this.field.setSpinner(this.keeperUp); }
    this.state = 'ready';
    g.world.removeBall();
    g.aiBatter.reset();
    if (this.innings && this.innings.freeHit) {
      g.umpires.signal('freehit', g.clock);
      g.ui.prompt('FREE HIT — only a run-out counts', 3.5, '#ffd34d');
    } else if (this.innings && this.innings.thisOver.length === 0 && this.innings.legal > 0) {
      g.ui.prompt(`New over · ${this.bowler.label}`, 2.5, '#ffd34d');
      if (!this.challenge) this.chooseBowler();
    }
    if (this.atMat) this.layMat();
    this.seamYaw = 0; this.holding = false;
    this.toMark();
    this.resetEnds();
    this.updateAim();
    g.ui.setHud({ big: 'Your ball', bigColor: '#ffd34d', last: this.howTo() });
  }

  // The ball is dead and you skip the rest of it (quickSkip.js, while the
  // view is dark): the result's wait, the replay and the walk back are over at
  // once. Everyone is stood where the next ball needs him (fielders on their
  // marks, the batters at their creases, a new batter in) and you are back on
  // your mark (toMark) with the ball. Never past the end of the innings.
  // Returns 'next', 'done' or null (nothing to skip).
  skipToNext() {
    const g = this.game;
    if (this.done || this.state !== 'settle') return null;
    if (this.over) { this.complete(); return 'done'; }
    if (this.field) { this.field.setSpinner(this.keeperUp); this.field.settleNow(); }
    g.ballOverride = null;
    g.ballView.clearTrail();
    this.nextBall();
    return 'next';
  }

  // The mat for your next ball, and what it is called.
  layMat() {
    const g = this.game, C = this.challenge, m = C.mat, [what, where] = C.tell();
    g.marks.mat(m.x, PITCH.battingStumpsZ - m.length);
    if (C.n) g.ui.prompt(`${what}\n${where}`, 2, '#ffd34d', { kind: 'info' });
  }

  checkLive(t) {
    const g = this.game, b = g.world.ball;
    if (this.judging) { judge(this, t); return; }            // (it hit him a frame ago: struck.js)
    if (b.active && !b.batted) this.path.push({ x: b.pos.x, y: b.pos.y, z: b.pos.z });
    if (!this.crossedCrease && b.pos.z > battingPoppingZ) {
      this.crossedCrease = true;
      if (!b.batted && !b.padded && isWide(b.pos.x, b.pos.y, { shiftX: g.aiBatter.bodyAt(t).x - AI_HOME.x })) this.wide = true;   // too wide, or over his head
    }
    // Past him (or hit): was it a bouncer over his shoulder? One an over; the next is a no-ball.
    if (!this.shortChecked && (this.crossedCrease || b.batted || b.padded)) {
      this.shortChecked = true;
      const live = this.crossedCrease && !b.batted && !b.padded, at = live ? { y: b.pos.y, bounced: b.bounces > 0 } : this.atCrease;
      if (this.innings && at && isShortPitched({ ...at, shoulder: strikerHeights().shoulder, spinner: this.bowler.spinner })) {
        const r = this.bouncers.add(Math.floor(this.innings.legal / 6));
        if (r.noBall) this.callNoBall(bouncerCall(r));
        else g.ui.prompt(bouncerCall(r), 2.2, '#ffd34d');
      }
    }
    const plan = g.aiBatter.plan;
    // A full toss above the waist is a no-ball.
    if (!b.batted && b.bounces === 0 && !this.beamerChecked && b.pos.z > (plan && plan.C ? plan.C.z - 0.3 : battingPoppingZ)) {
      this.beamerChecked = true;
      if (b.pos.y > CONFIG.match.beamerHeight) this.callNoBall('full toss above the waist');
    }
    // Gone past a batter who came down the pitch: he scrambles back.
    if (!b.batted && plan && plan.adv && plan.C && b.pos.z > plan.C.z + 0.35) g.aiBatter.retreat(t);
    // Beaten the bat and into him: his pads, or the rest of him where he stands (struck.js). An appeal, leg byes, or dead.
    this.seen.look(b.pos, g.world.time ?? t);
    if (!this.hit && !b.batted && !b.thrown && !b.padded && plan) {
      const S = meets(b, this.seen, shapeNow(g, false));
      if (S) { strikes(this, S, t, { offered: plan.shot.type !== 'leave' }); return; }
    }
    // An edge into him: on the pads maybe a shout for LBW (the review finds the bat first); else it goes on from there.
    if (this.hit && this.hit.edge && !b.padded && edgeOnto(this, shapeNow(g, false), this.seen, t - this.hit.t, t, { offered: !plan || plan.shot.type !== 'leave', law: !!(plan && plan.C) && !this.noBall && !this.freeHit }) === 'appeal') { this.state = 'review'; this.reviewFlow = null; return; }
    if (this.field && (b.batted || this.byes)) {
      const res = this.field.result();
      // A catch off an edge: the umpire's decision (your appeal if the fielders keep quiet), maybe a review (lbwFlow.js caught).
      if (res && res.kind === 'caught' && !this.noBall && !this.freeHit && this.lbw.caught(res, { notOut: { kind: 'runs', runs: 0 }, path: this.path.slice(), playerIsBatter: false })) { this.state = 'review'; this.reviewFlow = null; return; }
      if (res) { if (!this.upstairs(res)) this.finish(res); return; }
      if (t - this.launchT > 20) this.finish({ kind: 'runs', runs: g.runs.completed });
      return;
    }
    // Not hit. What happens next is whatever the ball and the keeper really do.
    if (!b.batted && this.field) {
      if (this.field.keeperHold) {
        // He has it: out of his ground, the batter can be stumped (or thrown out from where the keeper stands back).
        if (!this.stumpAt) {
          if (g.aiBatter.safe(t)) {
            // Close to the bat (or a noise as it passed): caught behind? The fielders' appeal, or yours (lbwFlow.js behind).
            if (!this.noBall && !this.freeHit && this.lbw.behind({ notOut: { kind: 'dot' }, path: this.path.slice(), playerIsBatter: false })) { this.state = 'review'; this.reviewFlow = null; return; }
            this.finish({ kind: 'dot' }); return;
          }
          this.stumpAt = this.field.keeperAttack(t);
          return;
        }
        if (t < this.stumpAt) return;
        // (whatever happened to his attack, the ball is dead a moment later: nothing waits on it for ever)
        if (t > this.stumpAt + ATTACK_DEAD && !this.byes) { this.finish({ kind: 'dot' }); return; }
        const atk = this.field.attack, margin = g.aiBatter.advanceAt(t) - 0.5, lim = CONFIG.match.thirdUmpire;   // m short of his ground
        // (his shy misses: the ball runs on past the stumps -- byes, if they run them)
        if (atk.kind === 'shy' && !atk.hit) { if (b.active) this.startByes(t, true); return; }
        if (atk.kind === 'break') this.field.breakStumps('batting', t, 0);
        const res = margin <= 0 ? { kind: 'dot', backInTime: true }
          : atk.kind === 'break' ? { kind: 'stumped' } : { kind: 'runout', runs: 0, margin, end: 'batting', who: 'striker' };
        if (Math.abs(margin) < lim) {
          this.pendingRes = res; this.reviewFlow = this.third; this.state = 'review';
          this.third.start({ kind: atk.kind === 'break' ? 'stumping' : 'run_out', end: 'batting', margin, out: margin > 0 });
        } else this.finish(res);
        return;
      }
      // It beat the keeper as well: byes.
      if (this.field.keeperMissed && b.active) { this.startByes(t); return; }
    } else if (!b.batted && b.pos.z > 2.4) {                           // nets: past the stumps
      this.finish({ kind: 'dot' });
      return;
    }
    if (b.batted && !this.field) {
      if (b.stopped || groundDistance(b.pos.x, b.pos.z) > 95 || t - this.hit.t > 6 || (b.crossedBoundary && t - this.hit.t > 1.2)) {
        this.finish(this.estimateRuns(b));
        return;
      }
    }
    if (t - this.launchT > (b.batted ? 10 : UNHIT_DEAD)) this.finish({ kind: b.batted ? 'runs' : 'dot', runs: 0 });
  }

  // The ball has gone past the bat and the keeper: it is in play, like a hit.
  startByes(t, shy = false) {
    const g = this.game, b = g.world.ball;
    this.byes = { t };
    this.field.onHit(b, t, predict(b, { maxTime: 9, h: 1 / 240 }), { byes: true });
    g.ui.prompt(shy ? 'The keeper misses the stumps!' : this.wide && !this.noBall ? 'Wide — and past the keeper!' : 'Past the keeper — byes!', 2.2, '#ffb347');
    g.crowdReact('close');
  }

  // Without fielders (bowling nets): estimate runs from where the ball went.
  estimateRuns(b) {
    if (b.crossedBoundary) return { kind: 'boundary', runs: this.hit && this.hit.sixOnFull ? 6 : 4 };
    const d = hypot2(b.pos.x, b.pos.z + 1.2);
    return { kind: 'runs', runs: d < 18 ? 0 : d < 35 ? 1 : d < 52 ? 2 : 3 };
  }

  onEvent(e) {
    const g = this.game;
    if (this.state !== 'live' && this.state !== 'settle') return;
    if (e.type === 'bounce' && !e.batted && !this.firstBounce) {
      this.firstBounce = e.pos.clone();
      if (this.unread) this.readBall();
      g.aiBatter.adjust(g.world.ball.clone(), g.world.time);
      // (Where it pitched, not a wide call: "wide of off" there is only a line.)
      const ln = lineName(e.pos.x).replace('wide outside off', 'well outside off');
      // What you bowled and where it went: on the score display, which comes back once the ball is
      // dead (not a card floating over the pitch while the batters run).
      g.ui.setHud({ last: ballReport(this.delivery, e, stumpLine(this.atStumps) || ln), speed: this.delivery ? Math.round(this.delivery.vel.length() * 3.6) : null });
    }
    if (e.type === 'bat' && e.batId === 'ai' && !this.hit) {
      this.seen.turned(e.pos, e.t);
      this.byes = null;                        // (off him and then the bat: runs are the bat's, Law 23.2)
      const pred = predict(g.world.ball, { maxTime: 8, h: 1 / 240 });
      const v0 = g.world.ball.vel;
      this.hit = { t: e.t, quality: e.quality, edge: e.isEdge, exit: e.speedOut, sixOnFull: !!(pred.boundary && pred.boundary.onFull), pred, dir: { x: v0.x, z: v0.z } };
      if (e.isEdge) { this.stats.edges++; g.ui.setHud({ big: 'Edged!', bigColor: '#ff9f43' }); g.crowdReact('edge'); }
      else if (e.vel.y > 7 && e.speedOut > 20) g.crowdReact('skied');
      const v = g.world.ball.vel;
      g.say('hit', { shot: plan0(g), edge: e.isEdge, top_edge: e.isEdge && v.y > 6, speed: v.length(), vel: { x: v.x, y: v.y, z: v.z } });
      if (this.field) this.field.onHit(g.world.ball, e.t, pred);
    }
    if (e.type === 'wicket' && e.thrown) { if (this.field && this.state === 'live') this.field.onThrownWicket(e); }      // (a throw into the stumps: a run-out chance, never "bowled")
    else if (e.type === 'wicket' && e.end === 'batting' && this.state === 'live' && (!this.field || !this.field.fielded) && (!this.hit || e.t - this.hit.t < 0.6)) this.finish({ kind: 'bowled', wicket: 'bowled' });
    if (e.type === 'boundary' && (e.batted || this.byes)) {
      g.cheer(e.onFull && e.batted ? 1 : 0.7);
      if (this.hit) this.hit.sixOnFull = e.onFull;
      if (this.field) this.field.onBoundary(e);
    }
  }

  // Judging the ball threw (a bug): it must never freeze play (the frame
  // would stop here every time, the keeper holding the ball for ever). The
  // ball is dead: whatever runs were completed, else nothing.
  deadOnError(e) {
    const g = this.game, b = g.world.ball;
    console.error(e);
    this.reviewFlow = null;
    if (this.lbw && this.lbw.active) { this.lbw.active = false; this.lbw.done = true; try { g.drs.hide(); g.ui.showHud(true); } catch { /* (as it is) */ } }
    try { this.finish(b.batted || this.byes ? { kind: 'runs', runs: this.field && g.runs ? g.runs.completed : 0 } : { kind: 'dot', runs: 0 }); } catch (e2) { console.error(e2); this.state = 'settle'; this.timer = 3; g.timeScaleTarget = 1; }
  }

  finish(res) {
    const g = this.game;
    if (this.state === 'settle') return;
    if (this.field) this.field.endDelivery();
    this.state = 'settle'; g.eventFrame = true;
    this.timer = this.kind === 'bowlnets' || this.atMat ? 2.4 : 3.2;
    const outcome = { runs: 0, wide: false, wicket: null, boundary: 0 };
    if (this.hit && this.hit.dir) outcome.dir = shotAngle(this.hit.dir);      // (the wagon wheel: scoring.js shotAngle)
    let big = '', color = '#ffffff';
    const now = g.clock;
    switch (res.kind) {
      case 'bowled': big = 'BOWLED HIM!'; color = '#7dff8a'; outcome.wicket = 'bowled'; break;
      case 'caught': big = res.by === 'you' ? (this.field && this.field.catch && this.field.catch.ret ? 'CAUGHT AND BOWLED!' : 'CAUGHT — by you!') : `CAUGHT${res.by ? ' — ' + res.by : ''}!`; color = '#7dff8a'; outcome.wicket = 'caught'; break;
      case 'lbw': big = 'LBW — OUT!'; color = '#7dff8a'; outcome.wicket = 'lbw'; break;
      case 'stumped': big = 'STUMPED!'; color = '#7dff8a'; outcome.wicket = 'stumped'; break;
      case 'runout': big = `RUN OUT! (${res.margin.toFixed(1)} m short)`; color = '#7dff8a'; outcome.wicket = 'run out'; outcome.runs = res.runs; break;
      case 'boundary':
        if (res.overthrows) { big = runsText(res) + '…'; color = '#ff8080'; outcome.runs = res.runs; outcome.overthrows = res.overthrows; g.umpires.signal('four', now); break; }   // (Law 19.8: not a four)
        big = res.runs === 6 ? 'Six…' : 'Four…'; color = '#ff8080'; outcome.runs = res.runs; outcome.boundary = res.runs; break;
      case 'runs': big = res.runs ? runsText(res) : 'Dot ball'; outcome.runs = res.runs || 0; if (res.overthrows) outcome.overthrows = res.overthrows; break;
      default:
        big = res.part ? SAID[res.part] : res.noAppeal ? 'Off the pad' : res.padded ? 'Not out' : res.backInTime ? 'Not out — back in time' : res.shyMissed ? 'Keeper misses the stumps' : this.hit ? 'Dot ball' : (g.aiBatter.plan && g.aiBatter.plan.shot.type === 'leave' ? 'Left alone' : 'Beaten!');
        if (!this.hit && g.aiBatter.plan && g.aiBatter.plan.shot.type !== 'leave') this.stats.beaten++;
    }
    outcome.who = res.who; outcome.fielder = res.by === 'you' ? 'You' : res.by;
    if ((outcome.wicket === 'caught' && res.by !== 'you') || outcome.wicket === 'stumped') outcome.man = g.sheet?.catcher(outcome.wicket === 'stumped' ? 'keeper' : res.by);     // (his name, for the scorecard)
    // A no-ball or a free hit: only a run-out counts.
    if (outcome.wicket && !Innings.canDismiss(outcome.wicket, { noBall: this.noBall, freeHit: this.freeHit })) {
      big = `NOT OUT — ${this.noBall ? 'no-ball' : 'free hit'}`; color = '#ffb347'; outcome.wicket = null;
    }
    // Everyone starts for where the next ball needs him (src/render/crew.js, Fielding.ballDead).
    if (this.field) this.field.mapHit(this.hit ? { runs: outcome.boundary || outcome.runs, out: outcome.wicket === 'caught' } : null);
    if (this.field) this.field.ballDead({ wicket: outcome.wicket, who: res.who });
    this.waitPeople = 0;
    // Byes: runs off a ball that was not hit are extras.
    if (this.byes && !outcome.wicket) {
      const leg = outcome.legBye = !!this.byes.leg;
      outcome.byes = true; outcome.boundary = 0;
      big = res.kind === 'boundary' && !res.overthrows ? (leg ? 'Four leg byes' : 'Four byes') : outcome.runs ? runsText({ ...res, runs: outcome.runs, byes: true, leg }) : leg ? SAID[this.byes.leg] : 'No run'; color = '#ffb347';
      if (outcome.runs) g.umpires.signal(leg ? 'legbye' : 'bye', now);
    }
    if (this.noBall) { outcome.noBall = true; if (!outcome.wicket && !outcome.boundary) big = `No-ball${outcome.runs ? ` + ${outcome.runs}` : ''}`; }
    else if (this.wide && !this.hit && !outcome.wicket) { outcome.wide = true; big = outcome.runs ? `Wide + ${outcome.runs}` : 'Wide'; color = '#ffb347'; g.umpires.signal('wide', now); }
    if (g.replay && g.replay.note) g.replay.note(res, outcome);     // (what happened decides the ball's replay: replayDirector.js)
    if (outcome.boundary) {
      g.umpires.signal(outcome.boundary === 6 ? 'six' : 'four', now);
      g.crowdReact('boundaryAgainst');
      g.say('boundary', { runs: outcome.boundary });
    } else if (outcome.wicket) {
      if (res.kind !== 'lbw') g.umpires.signal('out', now);
      g.crowdReact('wicketFor'); g.cheer(0.9);
      if (res.kind === 'caught') g.say('catch', { keeper: res.by === 'Keeper' });
      else if (res.kind === 'runout') g.say('run_out');
      else if (res.kind === 'stumped') g.say('third_result', { what: 'stumping', out: true });
      g.say('wicket', { how: res.kind === 'runout' ? 'run_out' : res.kind });
    }
    const extra = outcome.wide || outcome.noBall;
    if (!outcome.wicket && !outcome.boundary) {
      if (res.backInTime || res.padded) { if (!BLOWS.has(res.part)) g.crowdReact('close'); }      // (a blow on the body: struck.js)
      else if (!this.hit && g.aiBatter.plan && g.aiBatter.plan.shot.type !== 'leave') g.crowdReact('beaten');
      else if (!outcome.runs) g.crowdReact('dot');
    }
    this.stats.balls += extra ? 0 : 1;
    this.stats.runs += outcome.runs + (extra ? 1 : 0);
    if (outcome.wicket) this.stats.wickets++;
    if (!outcome.runs && !extra && !outcome.wicket) this.stats.dots++;
    if (this.innings) {
      if (this.innings.card) this.innings.card.setBowler('You');
      const r = this.innings.record(outcome);
      noteBall(this.innings.log[this.innings.log.length - 1], this.firstBounce, this.path, this.ballPace);      // (the charts of the result page)
      if (r.overDone && !this.challenge) big += ' · over';      // (a challenge counts its balls: challengePage.js)
      this.cardNews(r.card);
      this.partnership = outcome.wicket ? 0 : this.partnership + outcome.runs;
      this.dots = outcome.runs || extra ? 0 : this.dots + 1;
      const inn = this.innings;
      g.commentary.situation = { runs: inn.runs, wickets: inn.wickets, balls: inn.legal, ballsLimit: inn.ballsLimit, target: inn.target, wicketsLimit: inn.wicketsLimit, partnershipRuns: this.partnership, dotsInRow: this.dots, battingIsPlayer: false };
      const pl = g.aiBatter.plan;
      if (!this.hit && !outcome.wicket && pl && !(res.padded || this.byes)) g.say('swing', { result: pl.shot.duck ? 'duck' : pl.shot.type === 'leave' ? 'leave' : 'miss', shot: pl.shot.type, short: pl.info && pl.info.yb > 1.3 });
      g.say('ball', { runs: outcome.runs, wide: outcome.wide, boundary: outcome.boundary, wicket: outcome.wicket, blow: BLOWS.has(this.struck), overDone: r.overDone });
      g.ballScored?.(this, { pace: this.ballPace || 0, yours: res.by === 'you' });     // (the records; the game kept: season.js)
    }
    // (a challenge: what this ball is worth)
    const C = this.challenge, inn = this.innings, H = this.hit, P = this.firstBounce, own = !!(outcome.wicket || outcome.boundary);
    const won = C && C.ball({ kind: res.kind, hit: !!H, edge: !!H && H.edge, struck: this.struck || res.padded, beaten: !H && !!g.aiBatter.plan && g.aiBatter.plan.shot.type !== 'leave', runs: outcome.runs, boundary: outcome.boundary, wicket: outcome.wicket,
      extra, total: inn ? inn.runs : 0, wickets: inn ? inn.wickets : 0, pitch: P && { x: P.x, length: PITCH.battingStumpsZ - P.z } });
    if (won) {
      if (!inn) { big = callText(C, won); color = won.color; g.marks.light(won.mark); } else if (won.pts && C.def.by === 'spell') big += ` · ${plus(won.pts)}`;
    }
    const told = won && called(g, C, won, { own });
    g.ui.setHud({ big, bigColor: color });
    if (!told && own) g.ui.prompt(big, 2.4, color);
    this.updateHud();
    if (this.setField()) g.ui.setHud({ detail: 'Powerplay over: five men can go back' });
    if (g.bowlCalibPending && this.calibSamples.length >= g.bowlCalibPending) this.finishReleaseCalibration();
  }

  // New batter / milestone announcements from the scorecard.
  cardNews(c) {
    const g = this.game;
    if (!c) return;
    for (const m of c.milestones) { g.ui.prompt(`${m.name} reaches ${m.runs}`, 2.5, '#ffd34d'); g.sample('applause_warm', { gain: 0.6 }); }
    if (c.newBatter && !this.innings.complete) {
      const prof = batProfile(c.newBatter.position);
      g.ui.setHud({ detail: `New batter: ${c.newBatter.name} (${prof.role})` });
    }
  }

  finishReleaseCalibration() {
    const g = this.game;
    const s = this.calibSamples;
    const mean = s.reduce((a, b) => a + b, 0) / s.length;
    g.settings.bowlNeutralElevDeg = Math.round(mean * 10) / 10;
    g.bowlCalibPending = 0;
    g.saveSettings();
    g.ui.setHud({ big: 'Release calibrated', bigColor: '#7dff8a', detail: `Neutral release elevation ${g.settings.bowlNeutralElevDeg}° (from ${s.length} balls)` });
  }

  updateHud() {
    const g = this.game, s = this.stats;
    const sw = `${this.bowler.label}${this.bowler.spinner ? '' : ' · ' + this.seamText()}`;
    let score, sub;
    if (this.innings) {
      score = `${this.innings.scoreText}  (${this.innings.overs})`;
      sub = this.innings.target != null
        ? `Defend: they need ${this.innings.runsNeeded} off ${this.innings.ballsLeft} · ${sw}`
        : `${this.innings.legal ? `Rate ${(this.innings.runs * 6 / this.innings.legal).toFixed(1)} · ` : ''}${sw}`;
      const card = this.innings.card;
      g.ui.setBoard([this.title.toUpperCase(), score, card ? card.pairText() : sub.split(' · ')[0], card ? `${card.bowlerText()}   ·   ${this.innings.thisOver.join(' ') || '-'}` : `This over: ${this.innings.thisOver.join(' ') || '-'}`]);
      g.ui.setHud({ players: card ? `${card.pairText()}${this.innings.freeHit ? '   ·   FREE HIT' : ''}` : '' });
      g.ui.setHud({ drs: this.reviews.text() });       // reviews left (lbwFlow.js / reviews.js)
    } else if (this.challenge) {
      const v = this.challenge.view();
      score = v.text; sub = '';
      g.ui.setHud({ players: '', drs: '' });
      g.ui.setBoard(boardOf(this.challenge));
    } else {
      g.ui.setHud({ players: '', drs: '' });
      score = `${s.runs}/${s.wickets} (${Math.floor(s.balls / 6)}.${s.balls % 6})`;
      sub = `${sw} · difficulty ${g.settings.difficulty}${g.bowlCalibPending ? ` · calibrating release ${this.calibSamples.length}/${g.bowlCalibPending}` : ''}`;
      g.ui.setBoard(['BOWLING NETS', score, `Dots ${s.dots} · beaten ${s.beaten} · edges ${s.edges}`, `Fastest ${Math.round(s.fastest)} km/h`]);
    }
    g.ui.setHud({ title: this.title, score, sub, footer: this.footer(), challenge: this.challenge && this.challenge.view() });
  }

  onSettingsChanged() {
    if (this.state === 'ready' && !this.runStarted() && this.run && this.run.enabled !== !!this.game.settings.runUp) this.toMark();
    this.updateAim(); this.updateHud();
    this.game.ui.setHud({ last: this.howTo() });
  }

  // The delivery card: while you stand at your mark waiting to bowl.
  updateCard() {
    const g = this.game, b = this.bowler, s = g.settings;
    const btn = this.runButtons(g.input);
    const show = this.state === 'ready' && !this.runStarted() && !RUN_BUTTONS.some((k) => btn[k] && !this.latched[k]);
    if (!show) { if (this.cardKey) { this.cardKey = ''; g.ui.setBowlCard(null); } return; }
    const m = this.atMat ? this.challenge.mat : null, len = lengthName(m ? m.length : PITCH.battingStumpsZ - this.aim.z);
    const target = `${len === 'good' ? 'good length' : len} · ${lineName(m ? m.x : this.aim.x)}`;
    const sel = this.choice;
    const key = [b.key, sel, target, s.bowlByFeel, s.runUp, this.aimOn, g.input.xr].join('|');
    if (key === this.cardKey) return;
    this.cardKey = key;
    g.ui.setBowlCard({
      title: b.label, pace: `${b.pace[0]}–${b.pace[1]} km/h`, byFeel: s.bowlByFeel, runUp: s.runUp,
      list: b.deliveryList.map((d) => ({ label: d.label, sel: !s.bowlByFeel && d.key === sel })),
      effect: s.bowlByFeel ? 'By feel: your wrist action decides the delivery' : deliveryInfo(b, sel).effect,
      target: this.aimOn || m ? target : 'where you throw it',
    });
  }

  complete() {
    this.done = true;
    if (this.onDone) this.onDone(this.innings);
  }

  backingUp() { return (this.state === 'ready' && this.runStarted()) || (this.state === 'live' && !this.game.world.ball.batted); }

  // (the batters are the game's; under a card your hands move on, and the ball with them)
  updateViews(dt, paused) { if (paused && this.state === 'ready') this.holdBall(); }
}

// What you bowled and what it did, in two lines for the score display (its speed has a box of its own there): only what
// there is to say, so a ball that went straight on and came through as it should has just its name on the first line.
// d: the delivery; e: the bounce; where: its line. (Its place in metres as well where the line has room for it: 40 characters.)
export function ballReport(d, e, where) {
  const len = -e.pos.z, dev = e.deviationDeg || 0, name = lengthName(len);
  const did = [d && cap(ballName(d.name)), Math.abs(dev) >= 0.5 && `${Math.abs(dev).toFixed(1)}° ${dev > 0 ? 'away' : 'in'}`, e.kept < 0.9 ? 'kept low' : e.kept > 1.07 && 'climbed'].filter(Boolean).join(' · ');
  const at = cap(name === 'good' ? 'good length' : name), m = `${at} (${len.toFixed(1)} m) · ${where}`;
  return `${did ? did + '\n' : ''}${m.length > 40 ? `${at} · ${where}` : m}`;
}

// What you are told when the batter shows his hand at release (aiBatter.js planDelivery): set up for the
// yorker a stride out of his crease ('out'), backed away to leg ('away'); to the spinner, down the pitch
// (plan.adv: 'charge', or the old charge at a flighted ball) or shuffled across to off ('across').
export function setUpCall(plan) {
  if (!plan) return null;
  if (plan.pre === 'out') return { text: 'Out of his crease!', say: 'charge' };
  if (plan.pre === 'away') return { text: 'Backing away!', say: null };
  if (plan.pre === 'across') return { text: 'Shuffles across!', say: null };      // (to the spinner: across to off, to work it to leg)
  if (plan.adv) return { text: 'He comes down the pitch!', say: 'charge' };
  return null;
}

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
// Where the ball passes the batter's stumps, in words (off side = +x for a right-hander).
function stumpLine(c) {
  if (!c) return '';
  const half = PITCH.wicketHalfWidth + CONFIG.ball.radius;
  // (its line as bowled, not what became of it: the batter may well play it)
  if (Math.abs(c.x) <= half) return c.y > PITCH.stumpHeight + 0.1 ? 'over the stumps' : 'on the stumps';
  const cm = Math.round((Math.abs(c.x) - PITCH.wicketHalfWidth) * 100);
  return `${cm} cm outside ${c.x > 0 ? 'off' : 'leg'}`;
}

function plan0(g) { const p = g.aiBatter.plan; return p ? p.shot.type : 'drive'; }
