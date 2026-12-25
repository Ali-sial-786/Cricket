// Game orchestrator: owns the physics world, views, input, UI, audio and the
// active session (nets / run chase / bowl an over / match). One frame():
//   input -> session logic -> physics advanceTo(simTime) -> events -> views -> UI -> render
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { Vec3, Quat, Pose, DEG, clamp, makeRng, hypot2, hypot3, smoothstep } from '../physics/math.js';
import { PhysicsWorld, InterpolatedBatProvider } from '../physics/world.js';
import { SwingLoad } from '../physics/swingLoad.js';
import { PITCH } from '../physics/pitch.js';
import { buildEnvironment } from '../render/env.js';
import { buildBatMesh, addBatMark, BallView, StumpsView, MachineView, PitchMark, buildRingMarker } from '../render/objects.js';
import { ChallengeMarks } from '../render/challengeMarks.js';
import { GhostBat } from '../render/ghostBat.js';
import { toV3, toQ } from '../render/util.js';
import { InputManager } from '../xr/input.js';
import { UI } from '../ui/ui.js';
import { Sfx } from '../audio/sfx.js';
import { loadSettings, saveSettings, loadCalibration, saveCalibration } from './settings.js';
import { computeBatOffset, defaultBatOffset, computeRig, computeRigFacing, headYaw, heading, forwardOf, rigToWorld, wrapAngle } from './calibration.js';
import { YourPlace, PLACE } from './yourPlace.js';
import { RoomMarks } from '../render/roomMarks.js';
import { LENGTH_PRESETS, LINE_PRESETS } from '../physics/bowlingMachine.js';
import { ballsOf, ballOf, NET_PACE, FROM } from './netBowler.js';
import { createSession, startMatch, startWithIntro, resumeGame, gameNow, slotOf, lightOf, nextLight, nextPitch, timePicked } from './modes.js';
import { Ceremony, ceremonyMode } from './ceremony.js';
import { buildHelmetGrille, PlayerBowlerActor, NearCull, MOUSE, SELF } from '../render/viewModes.js';
import { PLAYER_BOWLER_ORDER } from './bowlerTypes.js';
import { Replay, tailFor } from './replay.js';
import { BallFinder, catchRingTexture, ropeCueTexture } from '../render/ballFinder.js';
import { CatchGuide } from '../render/catchGuide.js';
import { CrowdAudio } from '../audio/crowd.js';
import { MRPlacer } from '../xr/mr.js';
import { edgeDistance, inMirror } from '../xr/playArea.js';
import { VisionCorrector } from '../render/visionCorrect.js';
import { eyeError } from './vision.js';
import { AIBatter } from './aiBatter.js';
import { BatterView, BowlerView, FieldView, NonStrikerView, PlayerBodyView } from '../render/people.js';
import { BatterCrew } from '../render/crew.js';
import { FIELD } from './fielding.js';
import { SQUADS, setFixture } from './squad.js';
import { Season } from './season.js';
import { layFor, pitchLook, pitchNow } from './pitches.js';
import { Daylight } from './daylight.js';
import { TeamSheet } from './teamSheet.js';
import { dressSides } from '../render/playerLook.js';
import { Particles } from '../render/particles.js';
import { Samples } from '../audio/samples.js';
import { Commentary } from '../audio/commentary.js';
import { AudioDirector } from '../audio/director.js';
import { DRSView } from '../render/drsView.js';
import { ContactLog } from './edgeTrack.js';
import { BodyShape } from './bodyHit.js';
import { shapeOf } from '../render/bodyShape.js';
import { picturesToTurn } from '../render/mirror.js';
import { UmpireView } from '../render/umpires.js';
import { BatGeometry, aiBatConfig } from '../physics/bat.js';
import { Runs } from './running.js';
import { ShadowPool, Humanoid } from '../render/humanoid.js';
import { warmFigures, variants, ownKinds } from '../render/warmup.js';
import { CatchHands } from '../render/catchHands.js';
import { FrameLog } from './frameLog.js';
import { QuickSkip } from './quickSkip.js';
import { MIRROR, setMirror, mirroredAt, said } from './hands.js';
import { CatchLook } from './catchLook.js';
import { Legs } from './catchMove.js';
import { Tunnel } from '../render/tunnel.js';
import { noteCrowd, noteBlow } from '../render/gestures.js';
import { PerfControl } from '../render/perf.js';

export const BAT_HEAD = { z: -1.05, legOffset: -0.35 };      // head relative to guard (hand) x
export const BOWL_HEAD = { x: 0.75, z: -19.6 };

const DIFFS = ['easy', 'medium', 'hard'];
// Your place in your room (yourPlace.js): not put anywhere else by a grip in these states of a game, nor by one within OFF_BAT m of the other
// hand (it holds the bat); the area's edge is on the grass within EDGE_NEAR m of it; an area whose best spot has less room than ROOM_LEAST
// is no place to swing a bat, and not a play area we were meant to be told of.
const BUSY = new Set(['live', 'review', 'flight']);
const OFF_BAT = 0.3, EDGE_NEAR = [0.5, 0.35], ROOM_LEAST = 0.45, ASTRAY = 0.45, PUT_IN = 0.28, CARD_ASIDE = 0.55;

export class Game {
  // env: a prebuilt environment (main.js builds it as its own loading step); deferPrewarm: main.js
  // warms up asynchronously behind the loading bar (render/warmup.js) and sets `ready` when done.
  constructor({ renderer, scene, camera, rig, dom, env = null, deferPrewarm = false }) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.rig = rig;
    this.dom = dom;
    this.rng = makeRng((Date.now() & 0xffff) + 1);
    this.rehearsing = false;               // played out of sight while the page loads (dressRehearsal.js)
    this.version = '1.8.0';
    this.xrManager = null;

    this.settings = loadSettings();
    this.season = new Season();                                    // your records, the cup, a game left half-way (season.js)
    this.match = null;                                             // (the match being played: modes.js newMatch)
    this.gameOver = true;                                          // (nothing to carry on: no game, or its result is in the book)
    this.applySettingsToConfig();
    const cal = loadCalibration();
    this.calibration = cal ? new Quat(cal.offset.x, cal.offset.y, cal.offset.z, cal.offset.w).normalize() : null;
    this.calib = { step: 'capture' };

    this.env = env || buildEnvironment(scene);
    ShadowPool.init(scene);
    this.world = new PhysicsWorld(CONFIG, (Date.now() & 0xffff) + 7);
    this.playerBatProvider = new InterpolatedBatProvider();
    this.playerBat = this.world.addBat('player', this.playerBatProvider);
    this.playerBat.swing = new SwingLoad(new BatGeometry(CONFIG.bat).sweetY);     // how loaded your swing is (the shot's power)
    this.aiBatter = new AIBatter(CONFIG);
    this.aiBat = this.world.addBat('ai', this.aiBatter, new BatGeometry(aiBatConfig()), 1);     // (his bat's original restitution: bat.js aiBatConfig)
    this.aiBat.enabled = false;

    // Views.
    this.batMesh = buildBatMesh();
    scene.add(this.batMesh);
    this.ballView = new BallView(scene);
    this.ballView.setVisible(false);
    this.stumps = {
      batting: new StumpsView(this.env.pitchGroup, PITCH.battingStumpsZ),
      bowling: new StumpsView(this.env.pitchGroup, PITCH.bowlingStumpsZ),
    };
    for (const s of Object.values(this.stumps)) for (const p of s.pieces) if (p.kind === 'stump') ShadowPool.track(p.mesh, 'stump');   // (sun shadows)
    this.machine = new MachineView(this.env.pitchGroup);
    this.pitchMark = new PitchMark(scene);
    this.aimMarker = buildRingMarker(0x1e8bff, 0.38, 0xffffff, 0.5);   // (0.5 m: its top stays below the batter's feet as seen from the crease)   // blue, so it stands out on the pitch and the grass
    this.aimMarker.visible = false;
    scene.add(this.aimMarker);
    this.marks = new ChallengeMarks(scene);              // a challenge's gate out in the field, or its mat on the pitch
    this.ghostBat = new GhostBat(scene);                 // the bat that shows you the way in a batting lesson (lessonPlay.js)
    this.batterView = new BatterView(scene, this.aiBatter);
    this.figures = { bowler: new BowlerView(scene) };
    this.fieldView = new FieldView(scene, FIELD);
    this.nonStrikerView = new NonStrikerView(scene);
    // Who walks where between balls (batters changing ends, off and in at a wicket).
    this.crew = new BatterCrew(this, scene);
    this.batterView.crew = this.nonStrikerView.crew = this.crew;
    // (the AI bowler is drawn by his own figure and, when he fields, by a fielder's: the same man)
    this.fieldView.actors[this.fieldView.actors.length - 1].h.copyLook(this.figures.bowler.actor.h);
    this.runs = new Runs(CONFIG);
    this.umpires = new UmpireView(scene);
    this.drs = new DRSView(scene);
    this.contacts = new ContactLog(CONFIG).attach(this.world);   // what the ball touched each delivery (edgeTrack.js: Snicko, Hot Spot)
    this.playerBody = new PlayerBodyView(scene);
    this.playerBowler = new PlayerBowlerActor(scene);   // your body when you bowl (your own arms and legs, third person, replays)
    this.playerBowler.h.copyLook(this.playerBody.actor.h);   // (the same you)
    this.sheet = new TeamSheet(this);                        // who is who: the names and numbers on the shirts
    this.particles = new Particles(scene);
    if (this.env.night) this.env.night.sound = (p, kind, bursts) => { if (this.settings.sound) this.sfx.firework(p, bursts, kind === 3); };      // (render/nightShow.js)
    // The headset camera hangs off its own rig so it can sit behind your
    // player while the controllers (and the game) stay at the crease.
    this.camRig = new THREE.Group();
    this.camRig.name = 'cameraRig';
    rig.add(this.camRig);
    this.camRig.add(camera);
    this.eye = { p: new THREE.Vector3(0, 1.6, 0), q: new THREE.Quaternion() };
    this.grille = buildHelmetGrille();
    scene.add(this.grille);
    this.nearCull = new NearCull();
    this.replay = new Replay(this);
    this.ballFinder = new BallFinder(scene);
    this.catchGuide = new CatchGuide(scene);
    this.ballOverride = null;   // fielding drives the ball view after a catch / pick-up
    this.tapeBall = null;       // where the replay has the ball you hold out in the field: in his hand who is you there (fieldController.js)
    this.sixDown = false;       // a six is over the rope and has not come down yet (onPhysicsEvent)

    this.input = new InputManager(renderer, rig, camera, dom);
    this.quickSkip = new QuickSkip(this);   // the off-hand trigger once the ball is dead: straight to the next ball
    this.sfx = new Sfx();
    this.sfx.setEnabled(this.settings.sound);
    this.samples = new Samples(this.sfx);
    this.crowd = new CrowdAudio(this.sfx, this.samples);   // (its own dice: the sound must not change the game's)
    this.commentary = new Commentary({ sfx: this.sfx, rng: () => this.rng() });
    this.commentary.load().catch((e) => console.warn('Commentary unavailable', e));
    this.commentary.setEnabled(this.settings.commentary && this.settings.sound);
    this.audio = new AudioDirector(this);     // where every sound comes from (director.js)
    this.ui = new UI(this);
    this.daylight = new Daylight(this);   // the time of day: when the light on the ground changes, where nobody sees it (daylight.js)
    this.ceremony = new Ceremony(this);   // the beats between pieces of play: intro, toss, wickets, the result (ceremony.js)
    this.timeScale = 1;              // current game-time scale (slow motion)
    this.timeScaleTarget = 1;
    // The hand with the bat and the ball. The game reads both from the right controller (a left-hander's
    // game is this one in a mirror, where the left one is it: hands.js); the other one is your off hand
    // (its trigger skips to the next ball once the ball is dead, quickSkip.js, and dives while running).
    this.mainHand = 'right';
    this.rigOffset = { x: 0, z: 0 }; // stick movement / coming down the pitch / the bowling run-up
    this.place = new YourPlace();    // where you stand in your room and which way you play (headset)
    this.roomMarks = new RoomMarks(this.rig);      // … and what the grass shows of that
    this.roomUntil = 0.5; this.roomAsk = 0.5; this.headless = 0; this.cardT = 0.5;
    // Right stick: look around without turning your body. The rig turns by
    // lookYaw about your head; lookOff keeps the head where it was.
    this.lookYaw = 0;
    this.lookOff = { x: 0, z: 0 };
    this.rigDrop = 0;                     // m the sweep button has lowered your view (updateRigDrop)
    this.turnArmed = true;
    this.turnRate = 0;                    // smooth turn: current rad/s (eased toward the stick)
    this.runMarks = buildRunMarks();
    scene.add(this.runMarks);
    this.viewOverride = null;        // temporary rig (catching)
    this.legs = new Legs();          // ... running to one yourself (takeToLegs)
    this.tunnel = new Tunnel(scene);
    this.deskYaw = 1e-9;
    this.catchLook = new CatchLook(); this.deskReach = 0.55;      // (a monitor's: deskCatch)
    this.catchSky = null;            // the skier you are under (catching.js CatchRun), for the ball finder
    this.clock = 0;                  // real seconds since start
    // (a close catch's mark: a thin dashed ring on the turf under the catch point, depth-tested; catching.js pulses it)
    this.catchMarker = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: catchRingTexture(), transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
    this.catchMarker.rotation.x = -Math.PI / 2;
    this.catchMarker.visible = false; this.catchMarker.renderOrder = 3;
    scene.add(this.catchMarker);
    // (a catch on the rope: a line at your feet along the rope, chevrons pointing the way to it; catching.js)
    this.ropeMarker = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.3), new THREE.MeshBasicMaterial({ map: ropeCueTexture(), transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
    this.ropeMarker.rotation.order = 'YXZ';
    this.ropeMarker.visible = false; this.ropeMarker.renderOrder = 3;
    scene.add(this.ropeMarker);
    this.catchHands = new CatchHands(scene);   // your hands when you catch (render/catchHands.js)
    this._hands = [new Vec3(), new Vec3()];
    this.applyDifficulty();
    this.vision = renderer && renderer.xr ? new VisionCorrector(renderer) : null;     // (vision correction: render/visionCorrect.js)
    this.applyVision();
    this._lastView = this.settings.view;
    this.coachSeen = new Set();       // control hints already shown this game

    this.simTime = 0;
    this.lastNow = null;
    this.session = null;
    this.lastMode = 'nets';
    this.challengePick = null;       // the challenge played last (challenges.js)
    this.lessonPick = null;          // the batting lesson taken last: { id, again } (lessons.js)
    this.paused = false;
    this.state = 'menu';             // 'menu' | 'safety' | 'calibrate' | 'play' | 'mrplace'
    this.end = 'batting';
    this.rigState = { x: 0, z: 0, yaw: 0 };
    this.pendingRecenter = null;
    this.xrMode = null;              // null | 'vr' | 'ar'
    this.mr = false;
    this.xrSupported = { vr: false, ar: false };
    this.desktopView = 0; this.desktopViews = {};       // (the camera on a monitor; what each end's was: setEnd)
    this.resultInfo = null;
    this.stats = { frames: 0, fpsAccum: 0, fps: 0 };
    this.actions = makeActions(this);
    this.mrPlacer = null;

    this.setEnd('batting');
    this.pickSides(); this.dressTeams();
    // (the headset taken off for good, the page closed: the last ball is written down first)
    if (globalThis.addEventListener) globalThis.addEventListener('pagehide', () => this.season.write());
    this.ui.setHud({ title: 'Crease VR', sub: 'Choose a mode from the menu', footer: this.footerText() });
    this.ui.setBoard(['CREASE VR', 'Welcome', 'Nets · Run Chase · Bowl an Over · Match']);
    this.ui.openMenu('main');
    this.ready = !deferPrewarm;      // loaded and warmed up (main.js): the headset can be entered
    if (!deferPrewarm) this.prewarm();
    this.perf = new PerfControl(this);   // frame stats, the quality governor, the perf panel (render/perf.js)
    // Long frames (src/game/frameLog.js), sampled by the animation loop (main.js): window.__longFrames.
    this.frameLog = new FrameLog();
    if (typeof window !== 'undefined') { window.__longFrames = this.frameLog.entries; window.__frameLog = this.frameLog; }
  }

  // The animation loop's measure of one frame (main.js): ms spent in frame() + render() (upd, rend: each).
  sampleFrame(now, work, upd = work, rend = 0) {
    const i = this.renderer && this.renderer.info;
    if (!i) return;
    const fi = this._fi || (this._fi = { programs: 0, textures: 0, geometries: 0 }), ctx = this._fctx || (this._fctx = () => this.frameContext());
    fi.programs = i.programs ? i.programs.length : 0; fi.textures = i.memory.textures; fi.geometries = i.memory.geometries;
    this.frameLog.sample(now, work, fi, ctx);
    if (this.perf) this.perf.sample(now, upd, rend);
    // (debug setting: the count on the HUD footer, between balls)
    if (this.settings.debugFrames && this.frameLog.count !== this._longShown && this.ui) {
      this._longShown = this.frameLog.count;
      this.ui.setHud({ footer: `${this.session ? this.session.footer() : this.footerText()} · long frames ${this.frameLog.count}` });
    }
  }

  // What was going on (for a long frame): game / session state, the replay's time and phase.
  frameContext() {
    const s = this.session, R = this.replay, c = R && R.active ? R.clip : null;
    const mem = typeof performance !== 'undefined' && performance.memory ? +(performance.memory.usedJSHeapSize / 1e6).toFixed(1) : null;
    return {
      clock: +this.clock.toFixed(2), state: this.state, xr: !!this.input.xr, menu: !!(this.ui && this.ui.menuOpen),
      session: s ? `${s.kind}:${s.state}` : null,
      replay: c ? { t: +(R.rt - c.start).toFixed(2), phase: R.rt < c.release ? 'run-up' : R.rt < c.key ? 'delivery' : c.dead != null && R.rt >= c.dead ? 'tail' : 'play', job: !!R.job }
        : R && R.pending ? 'due' : null,
      heapMB: mem,
    };
  }

  // Everything that is drawn only now and then (the DRS review and its board,
  // the shade of a run, the replay's fade and label, the menus, cards and message strips,
  // the catch and hand markers, the ball finder, fireworks) has its shader
  // programs compiled and its textures uploaded now, at load, instead of the
  // first time it shows: the first LBW appeal compiled 2 programs, the first
  // review 6, the first replay uploaded 9 textures. On Quest a frame that
  // stalls on that is reprojected by the compositor, which smears / darkens
  // the side of the view you are turning toward (the recording: the first LBW
  // appeal, a replay).
  prewarm() {
    const r = this.renderer;
    if (!r || !r.compile) return;
    const t0 = performance.now();
    try {
      this.drs._build();
      this.drs.prewarmScreen(r);       // (the DRS screen: Snicko and Hot Spot drawn and uploaded once)
      r.compile(this.scene, this.camera);
      // the figures' other looks: your own body through your eyes, and fading (coming / going)
      for (const kind of ownKinds()) { const undo = variants(this, kind); try { r.compile(this.scene, this.camera); } finally { undo(); } }
      r.compile(this.drs.group, this.camera, this.scene);    // (the review is out of the scene until it starts)
      const seen = new Set();
      const up = (o) => {
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) for (const k of ['map', 'alphaMap', 'emissiveMap', 'normalMap', 'aoMap', 'lightMap', 'bumpMap', 'roughnessMap', 'metalnessMap', 'specularMap']) {
          const t = m[k];
          if (t && t.isTexture && !seen.has(t)) { seen.add(t); r.initTexture(t); }
        }
      };
      this.scene.traverse(up);
      this.drs.group.traverse(up);
      // One draw of everything, hidden things too, both levels of detail of
      // every figure, into a single pixel of the canvas (the next frame draws
      // over it): the geometry buffers and skeleton textures are made now, not
      // the first time a figure comes near or a replay shows one up close.
      const restore = [], layers = this.camera.layers.mask;
      this.scene.add(this.drs.group);
      this.scene.traverse((o) => { restore.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
      this.camera.layers.enableAll();
      const vp = r.getViewport(new THREE.Vector4()), sc = r.getScissor(new THREE.Vector4()), sct = r.getScissorTest();
      r.setViewport(0, 0, 1, 1); r.setScissor(0, 0, 1, 1); r.setScissorTest(true);
      const lods = Humanoid.all.map((h) => h.lod);
      for (const lod of [1, 0]) { for (const h of Humanoid.all) h.setLod(lod); r.render(this.scene, this.camera); }
      Humanoid.all.forEach((h, i) => h.setLod(lods[i]));
      r.setViewport(vp); r.setScissor(sc); r.setScissorTest(sct);
      this.camera.layers.mask = layers;
      for (const [o, v, f] of restore) { o.visible = v; o.frustumCulled = f; }
      this.scene.remove(this.drs.group);
      for (const _ of warmFigures());                 // (the figures' hulls, the clips' ground tables)
    } catch (e) { console.warn('prewarm', e); }
    this.prewarmMs = performance.now() - t0;
  }

  // ------------------------------------------------------------- settings
  applySettingsToConfig() {
    CONFIG.bowling.paceMultiplier = this.settings.paceMultiplier;
    CONFIG.bat.speedMultiplier = this.settings.batSpeedMultiplier;
    this.input && (this.input.right.hapticsScale = this.input.left.hapticsScale = this.settings.hapticsScale);
  }
  saveSettings() {
    if (this.rehearsing) return;               // (dressRehearsal.js: nothing of it is kept)
    saveSettings(this.settings); this.applySettingsToConfig();
    if (this.commentary) this.commentary.setEnabled(this.settings.commentary && this.settings.sound);
    if (this.audio) this.audio.applySettings(this.settings);
  }

  get diff() { return CONFIG.difficulty[this.settings.difficulty] || CONFIG.difficulty.medium; }

  // Difficulty changes the player's bat hit-zone (invisible assist).
  // Vision correction: the prescription from the settings to the GPU pass.
  applyVision() {
    if (!this.vision) return;
    const v = this.settings.vision;
    this.vision.configure({ L: { ...v.L }, R: { ...v.R }, pupil: v.pupil, tune: v.tune, strength: v.strength, steps: v.steps, region: v.region, imageDist: v.imageDist });
  }

  // On, in the headset, and an eye that needs it (not in mixed reality: the room is real, nothing to correct there).
  visionActive() {
    const v = this.settings.vision;
    if (!this.vision || !v || !v.on || this.mr || !this.input.xr) return false;     // (in the headset: its lenses are what the eye model is of)
    const o = { imageDist: v.imageDist, tune: v.tune };
    return [v.L, v.R].some((rx) => { const e = eyeError(rx, o); return Math.max(Math.abs(e.e1), Math.abs(e.e2)) >= 0.15; });
  }

  applyDifficulty() {
    const a = this.diff.batAssist, B = CONFIG.bat;
    const lvl = CONFIG.contactAssist[this.settings.contactAssist] || CONFIG.contactAssist.normal;
    const c = {
      ...B, bladeWidth: B.bladeWidth * a, bladeThickness: B.bladeThickness * (1 + (a - 1) * 0.6), sweetSpotSigma: B.sweetSpotSigma * (1 + (a - 1) * 0.8),
      bladeLength: B.bladeLength + lvl.toe, sweetSpotFromToe: B.sweetSpotFromToe + lvl.toe,     // invisible extra toe
    };
    this.playerBat.geom = new BatGeometry(c);
    this.playerBat.assist = lvl.capture > 0 || lvl.magnet > 0 ? { capture: lvl.capture, magnet: lvl.magnet } : null;
  }

  // Where the toe of your (visible) bat is, world space.
  batToe(out) {
    if (!this._toeY) this._toeY = new BatGeometry(CONFIG.bat).toeY;
    return out.set(0, this._toeY, 0).applyQuat(this.playerBatProvider.curr.pose.q).add(this.playerBatProvider.curr.pose.p);
  }

  // Distance (m) from a world point to the surface of your bat as the physics sees it.
  batDistance(p) {
    const pose = this.playerBatProvider.curr.pose;
    pose.toLocal(_bd, p);
    return this.playerBat.geom.sdf(_bd);
  }

  // Where the batter is, for the ball: his figure's capsules as it was last posed, yours or the computer's (struck.js).
  batterShape(yours) { return shapeOf((yours ? this.playerBody : this.batterView).actor.h, this._shape || (this._shape = new BodyShape())); }

  // Unit vector out of the right palm (world), from the calibrated bat face.
  palmDir(out) {
    const base = this.input.xr ? (this.calibration || _defaultOff) : _identity;
    return out.set(0, 0, 1).applyQuat(base).applyQuat(this.input.right.gripPose.q);
  }

  // Control hints. coach(): once per game for each id; hint(): every time.
  coach(id, list, secs = 6) {
    if (this.coachSeen.has(id)) return false;
    this.coachSeen.add(id);
    this.ui.hints(list, secs);
    return true;
  }
  hint(list, secs = 0.5) { this.ui.hints(list, secs); }

  // Short commentary / crowd helpers (never throw).
  say(kind, ctx) {
    try { this.commentary.say(kind, ctx || {}); } catch { /* optional */ }
    try { this.audio.cue(kind, ctx || {}); } catch { /* optional: the crowd's mood follows the match */ }
  }
  sample(name, opts) { try { return this.audio.sample(name, opts); } catch { return false; } }
  // A big moment for a side ('home' yours, 'away'; else nobody's): the boards round the ground say so, and after dark there is
  // something in the sky (env.js moment). Not on a training day in the nets.
  moment(kind, side, at = null) {
    if (!this.particles.celebrations) return;
    const S = SQUADS[side];
    try { this.env.moment?.(kind, S ? S.team.fans : null, at); } catch { /* optional */ }
  }
  // The ball has hit the batter, on the thigh, in the ribs, on the arm or the helmet (struck.js).
  blow(part) {
    noteBlow(part, this.simTime);               // (what he does about it)
    if (part !== 'thigh') this.crowdReact('blow');
  }
  crowdReact(kind, strength) {
    noteCrowd(kind, this.simTime);              // (the players' body language: src/render/gestures.js)
    if (kind === 'blow') kind = 'close';        // (the stands gasp)
    if (kind === 'wicketFor' || kind === 'wicketAgainst') this.moment('wicket', kind === 'wicketFor' ? 'home' : 'away');
    else if (kind === 'milestone') this.moment('milestone', 'home');
    try { this.env.crowdReact?.(kind, strength, this.world.ball.pos); } catch { /* optional: the stands react even with the sound off */ }
    try { if (this.settings.sound) this.audio.react(kind, strength, this.world.ball.pos); } catch { /* optional */ }
  }

  get difficulty() { return this.settings.difficulty; }

  batOffset() {
    if (!this.input.xr) return _identity;
    const base = this.calibration || _defaultOff;
    _off.copy(base);
    if (this.settings.batAngleDeg) _off.multiply(_tilt.setFromAxisAngle(_xAxis, this.settings.batAngleDeg * DEG));
    return _off;
  }

  // ------------------------------------------------------------- view modes
  // 'eyes' | 'helmet' | 'behind', as it applies right now (menus, catches
  // and replays are always seen through your own eyes).
  viewMode() {
    const v = this.settings.view;
    if (v !== 'behind') return v;
    const live = this.state === 'play' && this.session && !this.ui.menuOpen && !this.viewOverride && !(this.replay && this.replay.active) && !this.mr;
    return live ? 'behind' : 'eyes';
  }

  // Put the camera rig where the view mode wants it (called every frame).
  applyView() {
    const mode = this.viewMode();
    if (this.input.xr) {
      let x = 0, y = 0, z = 0;
      if (mode === 'behind') {
        const D = this.session.isBowling ? CONFIG.view.behindBowling : CONFIG.view.behindBatting;
        const yaw = this.rig.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw);
        x = D[0] * c - D[2] * s; y = D[1]; z = D[0] * s + D[2] * c;    // world offset -> rig space
      }
      const cp = this.camRig.position;
      if (cp.x !== x || cp.y !== y || cp.z !== z) { cp.set(x, y, z); this.camRig.updateMatrixWorld(true); }
    } else {
      if (this.camRig.position.lengthSq() > 0) this.camRig.position.set(0, 0, 0);
      if (this.settings.view !== this._lastView) {
        // On a monitor the setting picks each end's camera (C still cycles the one you are at).
        this.desktopViews = {};
        this.desktopView = this.deskViewFor(this.end);
        this.placeDesktopCamera();
      }
    }
    this._lastView = this.settings.view;
  }

  // Where your eyes really are this frame (after the camera rig moved).
  updateEye() {
    if (this.input.xr) {
      this.rig.updateMatrixWorld(true);
      const hr = this.input.headRef;
      this.eye.p.set(hr.p.x, hr.p.y, hr.p.z).applyMatrix4(this.camRig.matrixWorld);
      this.camRig.getWorldQuaternion(_eq);
      this.eye.q.set(hr.q.x, hr.q.y, hr.q.z, hr.q.w).premultiply(_eq);
    } else {
      this.camera.updateMatrixWorld(true);
      this.camera.getWorldPosition(this.eye.p);
      this.camera.getWorldQuaternion(this.eye.q);
    }
    // Helmet grille: only when batting, through your own eyes (and not while a
    // menu or result card is open: its buttons would sit behind the bars).
    const batting = this.state === 'play' && this.session && !this.session.isBowling && !(this.ui && this.ui.menuOpen);
    const firstPerson = this.input.xr ? this.viewMode() === 'helmet' : this.settings.view === 'helmet' && (this.desktopView % 5) === 1 && this.end === 'batting';
    const g = this.grille;
    g.visible = !!(firstPerson && batting && !this.viewOverride && !(this.replay && this.replay.active));
    if (g.visible) { g.position.copy(this.eye.p); g.quaternion.copy(this.eye.q); }
  }

  footerText() {
    if (this.input && this.input.xr) return said('Left trigger: select · X: next ball · Y: menu');
    return 'Mouse: bat · Space: next ball · Esc: menu · C: camera · B: auto-bowl';
  }

  // ------------------------------------------------------------- rig / ends
  deskViewFor(end) { return this.settings.view === 'behind' ? (end === 'bowling' ? 3 : 0) : end === 'bowling' ? 0 : 1; }

  setEnd(end) {
    this.changeHands(end);
    // (a monitor's camera is each end's own: the other end's number is another view)
    if (end !== this.end) { const V = this.desktopViews; V[this.end] = this.desktopView; this.desktopView = V[end] ?? this.deskViewFor(end); }
    this.end = end;
    this.ui.setHudPose(this.mr && end !== 'bowling' ? 'mr' : end);
    if (this.mr) {
      // MR: batting end stays anchored to the stumps you placed on the floor;
      // bowling re-anchors the bowler's end at your feet.
      if (end === 'bowling') this.recenter();
      else if (this.mrPlacer && this.mrPlacer.placedRig) this.setRig(this.mrPlacer.placedRig);
      return;
    }
    if (this.input.xr) this.recenter();
    else this.placeDesktopCamera();
  }

  // Batting left-handed or bowling with the left arm, the whole game is the right-hander's seen in a mirror (hands.js): over
  // to that, or back, for this end. What is remembered of your room changes sides with you; the caller puts you in your place.
  changeHands(end) {
    if (!setMirror(mirroredAt(this.settings, end))) return;
    if (this.input.xr && this.replay && this.replay.fade) this.replay.fade.cut(HANDS_IN, picturesToTurn() + 1);       // (everything you see changes sides: in from dark, once the lettering is turned)
    this.input.changeHands(); this.place.forget();
    for (const o of [this.homeRef, this.roomForward]) if (o) o.x = -o.x;
    const P = this.mrPlacer;
    if (P) { if (P.point) P.point.x = -P.point.x; if (P.placedRig) { P.placedRig.x = -P.placedRig.x; P.placedRig.yaw = -P.placedRig.yaw; } }
  }
  // The hand you play with changed in the settings: at once -- or, with a replay, a catch or a scene on, as soon as you are
  // back in your place.
  updateHands() {
    if (mirroredAt(this.settings, this.end) === MIRROR.on || this.viewOverride || (this.replay && (this.replay.active || this.replay.pending)) || (this.ceremony && this.ceremony.active)) return;
    this.setEnd(this.end);
    if (this.session && this.session.innings) this.session.innings.left = MIRROR.on;
    this.ui.refresh();
    if (this.session && this.session.onSettingsChanged) this.session.onSettingsChanged();
  }

  // Your place (the crease, your mark) where you stand, the pitch the way it has gone in your room so far -- you may be looking
  // anywhere: another end, another game, the ring you have stepped into. (Which way it goes is put right by putHere.)
  recenter() {
    if (this.mr && this.end !== 'bowling') return;
    if (!this.input.xr) { this.placeDesktopCamera(); return; }
    const head = this.input.headRef;
    if (!this.roomForward) this.roomForward = heading(head.q);
    // You are always put in your place where you stand: never left away from it because the room's best spot is somewhere else.
    const at = head.p, f = this.roomForward;
    this.homeRef = { x: at.x, z: at.z };             // (driftCheck)
    this.lookYaw = 0; this.lookOff.x = this.lookOff.z = 0;
    const r = this.end === 'bowling' ? computeRig(at, f, BOWL_HEAD.x, BOWL_HEAD.z, +1)
      : computeRig(at, f, this.settings.guardX + BAT_HEAD.legOffset, BAT_HEAD.z, -1);
    // (a replay, a catch or a scene has you somewhere else: you come back to it)
    if (this.viewOverride || (this.replay && this.replay.active)) this.rigState = r; else this.setRig(r);
  }

  // ------------------------------------------------------------- your place in your own room (yourPlace.js)
  // Headset, as soon as the head's pose is in: the Meta button held, the grip held, the menu's count -- each puts your place here, this way.
  updatePlace(dt) {
    const P = this.place, I = this.input;
    if (!I.xr) return;
    const did = I.headSure ? P.watch(this.realNow, I.headRef) : null;
    if (this.pendingRecenter != null) return;                       // (just gone in: it is about to be put anyway)
    if (did && this.mr) {
      // (mixed reality: the stumps stand on your own floor, and stay there -- unless where that is now cannot be told)
      if (P.jumped && this.state !== 'mrplace') this.carryRoom();
      else if (did === 'here' && this.mrPlacer && (this.state === 'mrplace' || this.realNow - P.lostAt < 2)) { this.endSession(); this.ui.closeMenu(); this.mrPlacer.restart(); }
    } else if (did === 'moved') this.carryRoom();
    else if (did === 'here') this.putHere(P.way(this.realNow));
    if (P.lostAt === this.realNow && this.ui.menu.mesh.visible) this.ui.placeMenu();       // (the headset on again: the menu where you are now)
    const L = I.left, held = L.connected && L.buttons.squeeze.pressed;
    if (P.grip(held, held && this.mayPut(), dt)) { this.putHere(P.looked(PLACE.mean)); this.placed(); }
    if (P.counting) {
      const n = P.number;
      if (P.tick(dt)) {
        this.putHere(P.looked(PLACE.mean)); this.placed();
        // (on with the game, if it was between balls; else back to the menu)
        const s = this.session;
        if (s && this.state === 'play' && !s.done && s.state !== 'runup' && !BUSY.has(s.state)) this.ui.closeMenu(); else this.ui.openMenu(this.ui.page);
      } else if (n !== this.countN) { this.countN = n; this.ui.countWay(n, this.end); this.sfx.ui('hover'); L.pulse(0.25, 20); I.right.pulse(0.25, 20); }
    } else this.countN = 0;
    if (this.state === 'safety') this.cardComesRound(dt);
  }
  // May the grip put your place right just now? Not with a ball on its way or a chance in the air, nor in a replay or a scene; and a hand on
  // the bat's handle closes its grip to hold the bat.
  mayPut() {
    const s = this.session, I = this.input;
    if ((this.mr && this.end !== 'bowling') || this.place.counting || (this.replay && this.replay.active) || (this.ceremony && this.ceremony.active)) return false;
    if (this.ui.menuOpen || !s || this.state !== 'play') return true;
    if (BUSY.has(s.state) || (s.runningIn && s.runningIn()) || (s.state === 'after' && s.kind === 'catching')) return false;      // (the ball you caught is in that hand)
    return s.isBowling || !(I.right.connected && I.right.tracked && I.left.gripRef.p.distanceTo(I.right.gripRef.p) < OFF_BAT);
  }
  // Here, this way: your place is where you stand, the pitch goes the way of `yaw` in your room. In a replay, a catch or a scene you stay where
  // that has you, looking its way, and find your place put right when you are back.
  putHere(yaw) {
    const P = this.place, R = this.replay, s = this.session, r = this.rig, H = this.input.headRef.p, O = this.viewOverride;
    const at = O ? rigToWorld(new Vec3(), { x: r.position.x, z: r.position.z, yaw: r.rotation.y }, P.jumped ? new Vec3(P.from[0], 0, P.from[1]) : H) : null;      // (on the ground, before the jump)
    this.roomForward = forwardOf(yaw);
    if (s && s.ownPlace) s.ownPlace();                              // (where the stick had moved you to in the crease)
    this.recenter();
    if (R && R.active) R.sit(); else if (O) this.layView(at.x, at.z);
    if (R) R.fade.cut(PUT_IN);
    this.roomUntil = this.clock + 4; this.roomAsk = this.clock + 0.7;
  }
  placed() { this.sfx.ui(); this.input.left.pulse(0.6, 60); this.input.right.pulse(0.6, 60); }

  // The menu's Recenter: three, two, one, while you stand where you want to play and look down your room. The game waits as for a menu.
  askWay() {
    if (!this.input.xr) { this.placeDesktopCamera(); return; }
    if (this.mr && this.end !== 'bowling') { this.actions.mr(); return; }       // (the stumps are put down anew)
    this.place.begin();
    this.ui.menu.mesh.visible = false;
  }

  // The space of the headset's poses has jumped and nobody asked for it (tracking lost and found): all that the game has told in it is told in
  // the new one, and the ground stays where it was round you.
  carryRoom() {
    const P = this.place, r = this.rig, I = this.input, R = this.replay, M = this.mrPlacer;
    const live = P.rig({ x: r.position.x, z: r.position.z, yaw: r.rotation.y }), s = this.rigState = P.rig(this.rigState);
    if (this.roomForward) P.turn(this.roomForward);
    if (this.homeRef) P.carry(this.homeRef);
    if (R && R.active && R.at) P.rig(R.at, R.at);
    if (M && M.placedRig) P.rig(M.placedRig, M.placedRig);
    if (M && M.point) P.carry(M.point);
    if (!this.viewOverride && !(R && R.active)) { this.lookOff.x = live.x - s.x - this.rigOffset.x; this.lookOff.z = live.z - s.z - this.rigOffset.z; }
    r.position.x = live.x; r.position.z = live.z; r.rotation.y = live.yaw;
    I.right.resetMotion(); I.left.resetMotion();
    I.refreshHeadWorld();
    this.snapBat = true;
    if (this.xrManager && this.xrManager.forgetArea) this.xrManager.forgetArea();
  }

  // The first card in the headset comes round with you as you find where to stand and which way to play; pressing it puts your place there
  // (safetyOk).
  cardComesRound(dt) {
    const m = this.ui.menu.mesh, h = this.input.headPose, off = m.visible ? Math.abs(wrapAngle(Math.atan2(h.p.x - m.position.x, h.p.z - m.position.z) - headYaw(h.q))) : 0;
    this.cardT = off > CARD_ASIDE && this.place.steady ? this.cardT + dt : 0;
    if (this.cardT > 0.4) { this.cardT = 0; this.ui.placeMenu(); }
  }

  // What the grass shows of your room (render/roomMarks.js). The Roomscale play area (xr/playArea.js): its edge, for a moment after your place
  // has been put and whenever you are near it, and the yellow ring on the spot with the most room, when you are off it, before play and
  // between balls -- step into it and your place comes with you. No area told: the ring is where your place is, once you have strayed from it.
  updatePlayArea(xrFrame, dt) {
    const I = this.input, M = this.roomMarks, P = this.place, H = this.homeRef;
    if (!I.xr || this.mr) { this.playArea = null; M.hide(); return; }
    let A = this.xrManager && this.xrManager.playArea ? this.xrManager.playArea(xrFrame) : null;
    if (MIRROR.on) A = inMirror(A);
    const p = I.headRef.p, here = A ? edgeDistance(A.poly, p.x, p.z) : 0;
    if (A && (here < -0.5 || A.spot.room < ROOM_LEAST)) A = null;       // (you are well outside it, or it has no room: not an area to trust)
    this.playArea = A;
    const s = this.session, sst = s ? s.state : null, O = this.viewOverride, replay = !!(this.replay && this.replay.active);
    const calm = !O && !replay && (this.state === 'safety' || this.state === 'calibrate' || this.state === 'menu' || (this.state === 'play' && sst !== 'live' && sst !== 'review'));
    const astray = H ? hypot2(p.x - H.x, p.z - H.z) : 0, off = A ? hypot2(p.x - A.spot.x, p.z - A.spot.z) : 0;
    // (the ring is only a suggestion: walk into it and your place comes with you -- re-centred there, not mid-ball)
    if (A && calm && this.pendingRecenter == null && H && off < 0.2 && astray > 0.3) this.recenter();
    const ring = !calm ? null : A ? (off > 0.25 && (A.spot.room - here > 0.15 || astray > ASTRAY) ? A.spot : null) : astray > ASTRAY && this.state === 'play' ? H : null;
    const way = P.counting || P.held > 0 ? this._way || (this._way = { x: 0.5, z: 0.5, yaw: 0.5, k: 0.5 }) : null;
    if (way) { way.x = p.x; way.z = p.z; way.yaw = P.looked(0.1); way.k = P.counting ? 1 : P.held; }
    const edge = !!A && !replay && !(O && O.scene) && (!!way || this.clock < this.roomUntil || this.state === 'safety' || here < EDGE_NEAR[sst === 'live' || O ? 1 : 0]);
    M.update(dt, O ? -(O.y || 0) : this.rigDrop, ring, A, edge, replay ? null : way);
    if (this.replay) this.replay.fade.dim = P.counting ? 0.55 : 0;
    // Your place has just been put where there is little room, and there is more: say so.
    if (this.roomAsk > 0 && this.clock > this.roomAsk && !this.ui.menuOpen) {
      this.roomAsk = 0;
      if (ring && A && here < 0.8 && A.spot.room - here > 0.2) this.ui.prompt('Little room here — step into the yellow ring', 3.5, '#ffd34d');
    }
  }

  // Between balls in VR: wandered well away from the spot play was centred on?
  // Tell the player (and buzz) to step back -- drift adds up ball by ball and
  // ends in the Quest's boundary, which takes you out of the game.
  driftCheck(sst) {
    if (!this.input.xr || this.mr || !this.homeRef || this.state !== 'play' || !this.session || this.viewOverride) return;
    if (sst === 'live' || sst === 'review' || this.ui.menuOpen) return;
    const p = this.input.headRef.p, d = hypot2(p.x - this.homeRef.x, p.z - this.homeRef.z);
    const now = this.clock;
    const A = this.playArea, near = A && edgeDistance(A.poly, p.x, p.z) < Math.min(1.0, A.spot.room - 0.25);
    if ((d > CONFIG.xr.driftWarn || near) && !(now < (this._driftT || 0))) {
      this._driftT = now + 4;
      this.ui.prompt(A ? 'Near the edge of your play area — step into the yellow ring' : 'You have drifted — step back into the yellow ring', 2.5, '#ffd34d');
      if (this.input.left) this.input.left.pulse(0.3, 60);
    }
  }

  // Temporarily put the player somewhere else, facing (dirX, dirZ) — used
  // for catching chances.
  beginViewOverride(x, z, dirX, dirZ, y = 0) {
    this.viewOverride = { x, z, dirX, dirZ, y };          // (y: m you stand above the turf -- the ceremonies' raised vantage points)
    this.lookYaw = 0; this.lookOff.x = this.lookOff.z = 0;       // set the rig directly; face forward afterwards
    if (this.input.xr) this.layView(x, z);
    else {
      const l = 6 / (hypot2(dirX, dirZ) || 1);
      this.camera.position.set(x, DESK_EYE + y, z);
      this.camera.lookAt(x + dirX * l, 1.45 + y - (y > 0 ? 0.6 : 0), z + dirZ * l);
      this.camera.updateMatrixWorld(true); this.input.headAtCamera();
      this.catchLook.on = false;                          // (deskCatch: from here, and to the ball at once if it is in the air)
    }
  }
  // (headset) You at (x, z) on the ground, the way you look turned to that view's own.
  layView(x, z) {
    const O = this.viewOverride, head = this.input.headRef, r = computeRigFacing(head.p, heading(head.q), x, z, O.dirX, O.dirZ);
    this.rig.position.set(r.x, O.y, r.z);
    this.rig.rotation.set(0, r.yaw, 0);
    this.input.right.resetMotion(); this.input.left.resetMotion();
    this.input.refreshHeadWorld();
  }
  // ---- a catch you run to yourself (catchMove.js): the stick carries you over the ground, from the way you look, and a button takes you full
  // length. pen: before the ball is hit, no further than this many m from here.
  takeToLegs(pen = 0) {
    const O = this.viewOverride;
    O.legs = true; O.pen = pen > 0 ? { x: O.x, z: O.z, r: pen } : null;
    this.legs.begin();
    this.input.desktop.walks = true;
    if (!this.input.xr) { this.camera.getWorldDirection(_lk); this.deskYaw = Math.atan2(-_lk.x, -_lk.z); }
  }
  // Is a chance on that you are running to?
  get chasing() { const O = this.viewOverride, r = O && O.legs ? this.catchRun() : null; return !!r && r.state === 'live'; }
  // The ground goes by under you before your head and hands are read (Game.frame): nothing of you lags behind.
  runToIt(dt, real) {
    const O = this.viewOverride, M = this.legs, I = this.input, C = CONFIG.catching;
    if (!O.legs || (this.replay && this.replay.active)) return;
    const L = I.left.buttons, R = I.right.buttons, on = this.chasing, run = on ? this.catchRun() : null;
    if (on && (L.trigger.down || R.trigger.down || L.a.down || R.a.down || L.b.down)) run.dive(this.simTime);
    const W = this._ways || (this._ways = { R: 0.5, men: [], n: 0, pen: null, kept: [] });
    W.R = CONFIG.field.boundaryRadius - C.ropeIn; W.pen = O.pen; W.n = 0;
    const f = this.session && this.session.field, obs = f ? f.logic.obstacles : null, b = this.batterView;
    this.goRound(0, PITCH.battingStumpsZ); this.goRound(0, PITCH.bowlingStumpsZ);
    if (obs) for (let i = 0; i < obs.length; i++) this.goRound(obs[i].x, obs[i].z);
    else if (b.shown) this.goRound(b.actor.pos.x, b.actor.pos.z);
    const way = I.xr ? headYaw(I.headPose.q) : this.deskWay(real), bend = C.run.bend[this.settings.difficulty] ?? C.run.bend.medium;
    M.step(dt, real, I.left.stick, way, I.headPose.p, on ? run.way(this.simTime, way, _spot) : null, I.xr ? bend : Math.max(bend, C.run.deskBend), W);
    O.x += M.dx; O.z += M.dz;
    if (I.xr) {
      const p = this.rig.position;
      p.x += M.dx; p.z += M.dz; p.y = O.y - M.drop;
    } else {
      const c = this.camera; c.position.x += M.dx; c.position.z += M.dz; c.position.y = DESK_EYE + O.y - M.drop;
      c.updateMatrixWorld(true);
    }
  }
  goRound(x, z) { const W = this._ways, m = W.kept[W.n] || (W.kept[W.n] = { x: 0.5, z: 0.5, r: CONFIG.catching.run.clear }); m.x = x; m.z = z; W.men[W.n++] = m; }
  // A monitor's view turns with the ball, over your head and round behind you: the keys keep the ways they had as you pressed them, and
  // come round after it slowly.
  deskWay(dt) {
    const s = this.input.left.stick, most = s.x || s.y ? CONFIG.catching.run.deskTurn * dt : 9;
    this.camera.getWorldDirection(_lk);
    if (hypot2(_lk.x, _lk.z) > 0.05) this.deskYaw = wrapAngle(this.deskYaw + clamp(wrapAngle(Math.atan2(-_lk.x, -_lk.z) - this.deskYaw), -most, most));
    return this.deskYaw;
  }
  // The right stick turns you there too, about where your head is.
  turnOut(d) {
    const O = this.viewOverride, r = this.rig, h = this.input.headRef.p, a = r.rotation.y, b = a + d, c = Math.cos(d), s = Math.sin(d), x = O.dirX, z = O.dirZ;
    r.position.x += h.x * (Math.cos(a) - Math.cos(b)) + h.z * (Math.sin(a) - Math.sin(b));
    r.position.z += -h.x * (Math.sin(a) - Math.sin(b)) + h.z * (Math.cos(a) - Math.cos(b));
    r.rotation.set(0, b, 0);
    O.dirX = x * c + z * s; O.dirZ = -x * s + z * c;
    this.input.refreshHeadWorld();
  }
  // On a monitor the camera watches the ball you are to catch and comes down with it to where you take it (catchLook.js) -- in
  // the headset your own head does. Caught and bowled, through your own eyes: a step on from where they look over your shoulder, and back.
  // The mouse's hand is out as far as the take (from another camera: where the take is in its picture).
  deskCatch(dt) {
    const L = this.catchLook, c = this.camera, O = this.viewOverride, ov = O && !O.scene, run = this.input.xr ? null : this.catchRun();
    const on = run && run.state !== 'done', s = run && run.spec, b = this.world.ball, up = on && b.active && b.batted;
    const own = !O && !this.input.xr && this.end === 'bowling' && this.desktopView % 4 === 0;
    let far = on && (ov || run.state === 'live') ? Math.max(0.4, _lk.set(s.x, s.y, s.z).distanceTo(c.position)) : run && run.held ? this.deskReach : 0.55, quick = 9;
    if (on && ov && O.legs) {
      // (on your feet: at arm's length; and at the ball as it gets to you, wherever you have got to along its way)
      const D = CONFIG.catching.run.desk, m = up ? _lk.set(b.pos.x, b.pos.y, b.pos.z).distanceTo(c.position) : 9;
      far = clamp(m < 2.5 ? Math.min(m, D) : far, 0.4, D); if (m < 2.5) quick = 30;
    }
    const cut = ov && up && !L.on;
    this.deskReach += (far - this.deskReach) * (cut ? 1 : Math.min(1, dt * quick));
    if (!(ov ? run : own && (on || L.on))) { if (L.on) { L.on = false; this.deskFov(1); if (!O && !this.input.xr) this.placeDesktopCamera(); } return; }
    if (!L.on) { c.getWorldDirection(_lk); L.set(_lk.x, _lk.y, _lk.z); this.lookStep = 0; }
    const half = this._half || (this._half = [1, 1]); half[1] = Math.tan(DESK_FOV * Math.PI / 360); half[0] = half[1] * c.aspect;
    if (!ov) {
      const E = BOWL_EYES[0], A = BOWL_EYES[1], oz = this.rigOffset.z, h = this.bowlerHead().p, G = L.goal;
      const k = this.lookStep += ((on && run.state === 'live' ? 1 : 0) - this.lookStep) * Math.min(1, dt * 7);
      c.position.set(E[0] + (h.x - E[0]) * k, E[1], E[2] + oz + (h.z - E[2] - oz) * k);
      if (!on) {
        _lk.set(A[0] - E[0], A[1] - E[1], A[2] - E[2]).normalize(); G[0] = _lk.x; G[1] = _lk.y; G[2] = _lk.z;
        if (k < 0.004 && G[0] * L.f[0] + G[1] * L.f[1] + G[2] * L.f[2] > 0.99999) { L.on = false; this.deskFov(1); this.placeDesktopCamera(); return; }
      }
    }
    L.update(cut ? 0 : dt, c.position, up ? b.pos : null, s, run ? run.tArrive - this.simTime : 0, half);
    this.deskFov(L.zoom);
    const f = L.f; c.lookAt(_lk.set(c.position.x + f[0], c.position.y + f[1], c.position.z + f[2])); c.updateMatrixWorld(true);
  }
  // The monitor's camera k times as wide as it is.
  deskFov(k) {
    const c = this.camera, fov = k === 1 ? DESK_FOV : Math.atan(Math.tan(DESK_FOV * Math.PI / 360) * k) * 360 / Math.PI;
    if (Math.abs(c.fov - fov) > 1e-3) { c.fov = fov; c.updateProjectionMatrix(); }
  }
  endViewOverride() {
    if (!this.viewOverride) return;
    this.viewOverride = null;
    this.legs.begin(); this.tunnel.hide(); this.input.desktop.walks = false;
    if (this.catchLook.on) { this.catchLook.on = false; this.deskFov(1); }
    this.catchHands.hide();
    if (this.input.xr) this.setRig(this.rigState); else this.placeDesktopCamera();
    if (this.input.xr && this.replay && !this.replay.active) this.replay.fade.cut();   // back from the catch: in from dark, not a jump
  }

  // The chance you are taking (catching.js CatchRun: a match's, or Catching practice's), or null.
  catchRun() {
    const s = this.session;
    if (!s) return null;
    const c = s.field && s.field.catch;
    if (c) return c.run || null;
    return s.run && s.run.holdPos ? s.run : null;      // (practice's; a bowling session's run is its run-up)
  }

  // World positions of the player's hands (XR controllers, or a point on the
  // mouse ray on desktop).
  playerHands() {
    const out = [];
    if (this.input.xr) {
      if (this.input.left.connected) out.push(this._hands[0].copy(this.input.left.gripPose.p));
      if (this.input.right.connected) out.push(this._hands[1].copy(this.input.right.gripPose.p));
    } else {
      this.input.desktop.mouseRay(_ro, _rd);
      const r = this.deskReach; out.push(this._hands[0].set(_ro.x + _rd.x * r, _ro.y + _rd.y * r, _ro.z + _rd.z * r));
    }
    return out;
  }

  // Move within the crease / down the pitch (added to the anchored rig).
  setRigOffset(x, z) {
    if (x === this.rigOffset.x && z === this.rigOffset.z) return;
    this.rigOffset.x = x; this.rigOffset.z = z;
    if (this.end === 'bowling' && !(this.mr)) this.ui.setHudPose('bowling', z);
    if (this.viewOverride) return;
    if (this.input.xr) {
      this.rig.position.set(this.rigState.x + x + this.lookOff.x, -this.rigDrop, this.rigState.z + z + this.lookOff.z);
      this.rig.updateMatrixWorld(true);
      this.input.refreshHeadWorld();
    } else if ((this.desktopView % 5) === 1 && this.end === 'batting') this.deskEyes();
    else if (this.end === 'bowling' && !(this.replay && this.replay.active)) this.placeDesktopCamera();   // the run-up moves the bowler's cameras
  }

  setRig(r) {
    this.rigState = r;
    const ov = !!this.viewOverride;
    this.rig.position.set(r.x + (ov ? 0 : this.rigOffset.x + this.lookOff.x), ov ? (this.viewOverride.y || 0) : -this.rigDrop, r.z + (ov ? 0 : this.rigOffset.z + this.lookOff.z));
    this.rig.rotation.set(0, r.yaw + (ov ? 0 : this.lookYaw), 0);
    this.rig.updateMatrixWorld(true);
    this.input.right.resetMotion();
    this.input.left.resetMotion();
    // The world head pose was computed this frame with the old rig.
    this.input.refreshHeadWorld();
    this.snapBat = true;
    // Keep an open menu in front of the player after the world moves.
    if (this.ui && this.ui.menuOpen && this.input.xr) this.ui.placeMenu();
  }

  placeDesktopCamera() {
    this.rig.position.set(0, 0, 0);
    this.rig.rotation.set(0, 0, 0);
    const c = this.camera;
    const views = this.end === 'bowling'
      ? [BOWL_EYES, [[9, 3.5, -14], [0, 0.8, -6]], [[0.4, 2.6, 6.0], [0, 0.8, -12]], [[1.1, 2.5, -23.6], [0.0, 0.8, -2.0]]]
      : [[[0.7, 3.3, 7.2], [0.0, 0.9, -12]], [[-0.42, 1.62, -0.85], [0.25, 1.35, -19]], [[6.5, 1.6, -1.6], [-0.2, 0.9, -1.4]], [[0.4, 2.6, -24], [0, 0.8, -2]], [[0, 55, -10], [0, 0, -10.01]]];
    const i = this.desktopView % views.length, v = i === 0 && this.end === 'batting' && this.session && this.session.closer ? CLOSER : views[i];
    // Bowling: your eyes (0) and behind you (3) come with you on the run-up. Batting: your eyes (1), deskEyes.
    const oz = this.end === 'bowling' && (i === 0 || i === 3) ? this.rigOffset.z : 0;
    c.position.set(v[0][0], v[0][1], v[0][2] + oz);
    c.lookAt(_lk.set(v[1][0], v[1][1], v[1][2] + oz));
    if (this.end === 'batting' && i === 1) this.deskEyes();
    c.updateMatrixWorld(true);
    const eyes = this.end === 'bowling' ? i === 0 : i === 1;       // (the board and the field map: beside the pitch for your own eyes, else in the picture's corners)
    if (eyes) this.ui.setHudPose(this.end, this.end === 'bowling' ? this.rigOffset.z : 0); else this.ui.deskPlace(c, this.end, this.rigOffset.z);
    if (this.input) {
      this.input.desktop.batHand.set(this.settings.guardX + 0.04, 1.02, -1.25);
      this.input.desktop.bowlShoulder.set(0.6 + this.rigOffset.x, 1.55, -19.4 + (this.end === 'bowling' ? this.rigOffset.z : 0));
    }
  }

  // On a monitor, through your own eyes (camera 1, batting): they go where the crease and the pitch take you, and while the
  // sweep key is held down to about a kneeling sweeper's (once your figure is off his feet: st.walk), looking down a little, so
  // you see the bat come round in front of you instead of under the picture (Settings -> Sweep view drop).
  deskEyes(dt = 0) {
    const ses = this.session, on = this.settings.sweepDrop !== false && ses && !ses.isBowling && ses.sweepDrop && this.state === 'play' && !this.ui.menuOpen && !(this.playerBody.st.walk > 0.3) && ses.sweepDrop();
    const u = this.deskDrop = clamp((this.deskDrop || 0) + (on ? dt / DROP_IN : -dt / DROP_OUT), 0, 1), k = u * u * u * (u * (u * 6 - 15) + 10);
    const W = ses && !ses.isBowling && ses.away, x = this.rigOffset.x + (W ? W.k * W.side : 0), z = this.rigOffset.z, y = 1.62 - DESK_DROP[0] * k - (W ? W.k * W.down : 0);      // (and out of a short ball's way: batting.js stepAway)
    this.camera.position.set(-0.42 + x, y, -0.85 + z);
    this.camera.lookAt(_lk.set(0.25 + x, y - 0.27 - DESK_DROP[1] * k, -19 + z));
  }

  // Where your bowling body is: your head in XR -- out in the field for a catch you are somebody else, and he stands where you left
  // him; on a monitor the bowler's eyes at the mark / on the run-up (the desktop camera can be elsewhere).
  bowlerHead() {
    if (this.input.xr) {
      const K = this._bowlerAt || (this._bowlerAt = new Pose()), h = this.input.headPose;
      if (!this.viewOverride) { K.p.copy(h.p); K.q.copy(h.q); }
      return K;
    }
    const h = this._deskHead || (this._deskHead = new Pose());
    h.p.set(BOWL_HEAD.x + this.rigOffset.x, 1.62, BOWL_HEAD.z + this.rigOffset.z);
    h.q.set(0, 1, 0, 0);                                   // facing +Z, down the pitch
    return h;
  }

  // The floor marks for the run-up: the top of your mark and the commit line.
  // spec: { length, commit } (CONFIG.bowling.runUp[type]) or null to hide.
  showRunMarks(spec) {
    const m = this.runMarks;
    m.visible = !!spec && !this.mr;
    if (!spec) return;
    m.userData.mark.position.set(BOWL_HEAD.x, 0.006, BOWL_HEAD.z + 0.25 - spec.length);
    m.userData.commit.position.set(BOWL_HEAD.x, 0.006, BOWL_HEAD.z + 0.25 - spec.commit);
  }

  // Holding the sweep button lowers your view to a kneeling sweeper's eyes
  // (the figure's kneeling head for your height), vertically only. The drop
  // is set when you press (how far your real eyes are above that height
  // then) and never grows while held, so your own head still moves the view
  // 1:1; crouching further only shrinks it, as far as needed to keep your
  // eyes no lower than DROP_FLOOR under the kneeling height (never a double
  // drop). It moves in a fixed-time smootherstep blend (DROP_IN down, DROP_OUT
  // back up; a new target is blended from where it is), so a long frame never
  // overshoots. Settings -> Sweep view drop; not in replays, menus, a catch,
  // MR, while running or diving, or when not batting.
  updateRigDrop(dt) {
    const ses = this.session, D = this.drop || (this.drop = { held: false, latched: 0, from: 0, to: 0, t: 0, dur: DROP_IN });
    const allow = this.input.xr && !this.mr && this.settings.sweepDrop !== false && ses && !ses.isBowling && ses.sweepDrop && this.end === 'batting'
      && this.state === 'play' && !this.ui.menuOpen && !this.viewOverride && !(this.replay && this.replay.active);
    const held = !!(allow && ses.sweepDrop()), real = this.input.headRef.p.y;
    const kneel = this.playerBody.kneelEyeY(!!(ses && ses.sweepSlog));
    let floor = Infinity;
    if (held) {
      if (!D.held) D.latched = Math.max(0, real - kneel);                     // (set on the press)
      floor = Math.max(0, real - (kneel - DROP_FLOOR));                       // (eyes no lower than the floor)
      D.latched = Math.min(D.latched, floor);                                 // (only ever shrinks while held)
    }
    D.held = held;
    const to = held ? D.latched : 0;
    if (Math.abs(to - D.to) > 1e-6) {                                         // a new target: blended from where it is now
      D.from = this.rigDrop; D.to = to; D.t = 0;
      D.dur = to > D.from ? DROP_IN : DROP_OUT;
    }
    D.t = Math.min(D.dur, D.t + dt);
    const u = D.t / D.dur, e = u * u * u * (u * (u * 6 - 15) + 10);
    let v = D.from + (D.to - D.from) * e;
    if (v > floor) { v = floor; D.from = floor; D.t = 0; D.dur = DROP_OUT; }   // (held to the floor: the blend goes on from there)
    this.rigDrop = Math.max(0, v);
    if (!this.input.xr || this.viewOverride || (this.replay && this.replay.active)) return;    // (they place the rig themselves)
    if (Math.abs(this.rig.position.y + this.rigDrop) > 1e-7) {
      this.rig.position.y = -this.rigDrop;
      this.rig.updateMatrixWorld(true);
      this.input.refreshHeadWorld();
    }
  }

  // ------------------------------------------------------------- look around
  // Turn your view by `delta` rad about where your head is now.
  // smooth: a continuous turn (the stick turning you like turning your body):
  // the bat keeps its swept motion. A snap turn teleports the bat.
  turnLook(delta, smooth = false) {
    if (!this.input.xr) return;
    if (this.viewOverride) { if (this.viewOverride.legs) this.turnOut(delta); return; }
    const h = this.input.headRef.p, y0 = this.rigState.yaw + this.lookYaw, y1 = y0 + delta;
    // Head offset from the rig origin, in world xz, at a rig yaw y.
    const wx = (y) => h.x * Math.cos(y) + h.z * Math.sin(y), wz = (y) => -h.x * Math.sin(y) + h.z * Math.cos(y);
    this.lookOff.x += wx(y0) - wx(y1);
    this.lookOff.z += wz(y0) - wz(y1);
    this.lookYaw += delta;
    const r = this.rigState;
    this.rig.position.set(r.x + this.rigOffset.x + this.lookOff.x, -this.rigDrop, r.z + this.rigOffset.z + this.lookOff.z);
    this.rig.rotation.set(0, r.yaw + this.lookYaw, 0);
    this.rig.updateMatrixWorld(true);
    this.input.refreshHeadWorld();
    if (!smooth) this.snapBat = true;
  }
  // Face forward again (back to the anchored view).
  resetLook() {
    if (!this.lookYaw && !this.lookOff.x && !this.lookOff.z) return;
    this.lookYaw = 0; this.lookOff.x = this.lookOff.z = 0;
    if (this.input.xr && !this.viewOverride && !(this.replay && this.replay.active)) this.setRig(this.rigState);
  }
  // Right stick left / right (VR): smooth (default) or snap turn. Click: face forward.
  // Smooth turning is continuous, like turning your body: the rate follows
  // how far the stick is pushed, eased in and out so it never jerks.
  handleTurn(dt) {
    const R = this.input.right, L = this.input.left, mode = this.settings.turn;
    if (!this.input.xr || this.mr || this.ui.menuOpen || (this.viewOverride && !this.viewOverride.legs) || (this.replay && this.replay.active) || this.state === 'mrplace') { this.turnRate = 0; return; }
    if (R.buttons.stick.down && L.connected) { this.turnRate = 0; this.resetLook(); return; }     // (no left controller: the click is the menu)
    const x = R.stick.x, V = CONFIG.view;
    if (mode === 'smooth') {
      const dz = V.smoothTurnDeadzone, a = Math.abs(x);
      const want = a > dz ? -Math.sign(x) * Math.pow((a - dz) / (1 - dz), 1.4) * V.smoothTurnDegPerSec * DEG : 0;
      this.turnRate += (want - this.turnRate) * (1 - Math.exp(-dt / V.smoothTurnEase));
      if (Math.abs(this.turnRate) < 1e-3 && !want) this.turnRate = 0;
      if (this.turnRate) this.turnLook(this.turnRate * dt, true);
    }
    else if (mode === 'snap') {
      if (Math.abs(x) < 0.3) this.turnArmed = true;
      else if (this.turnArmed && Math.abs(x) > 0.7) {
        this.turnArmed = false;
        this.turnLook(-Math.sign(x) * V.snapTurnDeg * DEG);
        R.resetMotion(); L.resetMotion();
      }
    }
  }

  // ------------------------------------------------------------- XR hooks
  onXRStart(mode) {
    this.xrMode = mode;
    if (this.perf) this.perf.onXRStart();
    this.roomForward = null;              // taken from where you look at the first recenter
    this.place = new YourPlace(); this.input.headKept = false; this.headless = 0;
    this.sfx.init();
    this.mr = mode === 'ar';
    this.daylight.force(this.mr ? 'day' : null);      // (your own room is as light as it is)
    this.env.stadium.visible = !this.mr;
    this.ui.board.mesh.visible = !this.mr;
    if (this.session) this.endSession();
    this.ceremony.stop();
    this.ui.closeMenu();
    this.pendingRecenter = 2;          // after a couple of frames of valid pose
    if (this.mr) {
      this.state = 'mrplace';
      this.startMRPlacement();
    } else {
      this.state = 'safety';
    }
  }

  // The Meta button held: the headset says that it has moved its space, or is about to (updatePlace).
  onReferenceReset() { this.place.word(this.realNow ?? 0); }

  // Headset taken off / system menu open: pause play.
  onVisibilityChange(state) {
    if (state !== 'visible' && this.state === 'play' && this.session && !this.ui.menuOpen) this.ui.openMenu('main');
  }

  onXREnd() {
    this.xrMode = null;
    if (this.perf) this.perf.onXREnd();
    this.mr = false;
    this.daylight.force(null);
    this.input.mode = 'desktop';
    this.pendingRecenter = null;
    // three copied the XR projection onto the user camera: restore it.
    this.camera.fov = DESK_FOV;
    this.camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera.updateProjectionMatrix();
    this.env.stadium.visible = true;
    this.ui.board.mesh.visible = true;
    if (this.mrPlacer) { this.mrPlacer.dispose(); this.mrPlacer = null; }
    this.env.root.position.set(0, 0, 0);
    this.env.root.updateMatrix(); this.env.root.updateMatrixWorld(true);   // (the environment's matrices are frozen: render/drawCost.js freezeStatic)
    if (this.session) this.endSession();
    this.ceremony.stop();
    this.state = 'menu';
    this.setEnd('batting');
    this.ui.openMenu('main');
  }

  startMRPlacement() {
    try {
      if (this.mrPlacer) this.mrPlacer.restart();
      else this.mrPlacer = new MRPlacer(this);
    } catch (e) {
      console.warn('MR placement unavailable', e);
      this.state = 'menu';
      this.ui.openMenu('main');
    }
  }

  onMenuChanged(open) {
    this.input.desktop.mode = open ? 'menu' : (this.session && this.session.isBowling ? 'bowl' : 'bat');
    if (!open) this.snapBat = true;
    if (this.session && this.session.onMenuChanged) this.session.onMenuChanged(open);
  }

  // ------------------------------------------------------------- sessions
  // intro: started from the menu (the intro and the toss when Ceremonies are on); a direct start has none.
  startSession(kind, { intro = false } = {}) {
    if (this.session) this.leaveGame();
    this.ceremony.stop();
    this.lastMode = kind;
    this.coachSeen.clear();                 // a new game: show each control hint again
    this.gameOver = false; this.season.fresh = [];
    if (intro && ceremonyMode(this) !== 'off') { this.state = 'play'; this.ui.closeMenu(); startWithIntro(this, kind); return; }
    if (kind === 'match' || kind === 'cup') { this.state = 'menu'; this.setEnd('batting'); startMatch(this, { cup: kind === 'cup' }); return; }
    this.startSessionObj(createSession(this, kind));
  }

  // The sides of the game about to start from the menu: yours, and the one you meet (the teams page; the cup's draw).
  // They change into their kit in the dark, as the game begins (dressTeams).
  pickSides(kind = '') {
    const S = this.season, c = kind === 'cup' ? S.cupGame() : null, home = c ? S.cup.team : this.settings.team;
    setFixture(home, c ? c.against : S.rival(home, this.settings.rival));
  }
  // A game left half-way, carried on (slot: season.js saved).
  resumeGame(slot = 'game') {
    const saved = this.season.resume(slot);
    if (!saved) return false;
    if (this.session) this.leaveGame();
    this.ceremony.stop();
    this.lastMode = slot === 'cupGame' ? 'cup' : saved.kind;
    this.coachSeen.clear(); this.gameOver = false; this.season.fresh = [];
    setFixture(saved.home, saved.away);
    if (ceremonyMode(this) !== 'off') { this.state = 'play'; this.ui.closeMenu(); }
    resumeGame(this, saved);
    return true;
  }
  // The session is left (the menu, another game): if there is a game in it to come back to, it is written down.
  leaveGame() {
    const s = this.session, inn = s && s.innings, M = this.match;
    if (inn && !this.gameOver && (inn.log.length || (s.kind === 'match' && M && (M.first || M.n)))) this.season.keep(slotOf(this), () => gameNow(this));
    else this.season.write();
    this.endSession();
  }
  // A ball of a game is dead and scored: into the records, and the game written down (season.js; a moment later).
  // (A challenge has a book of its own: season.js challengeOver.)
  ballScored(session, x) {
    const L = session.innings && session.innings.log;
    this.layPitch(session);                 // (a ball older)
    if (L && L.length && !session.challenge) this.season.ball(session, L[L.length - 1], x, () => gameNow(this), slotOf(this));
  }
  // The pitch of a game, as worn as it is by now: how it plays (pitches.js), and how it looks (render/ground.js).
  layPitch(session) { const p = layFor(session); this.pitchSeen = null; if (this.env) this.env.setPitch(pitchLook(p.key, p.wear)); }
  // In the menu the ground is got ready for the game to come: its pitch is there to be seen, its light is worked out (daylight.js).
  lookAhead() {
    this.daylight.ahead(this.mr ? null : nextLight(this));
    const key = this.ui.page === 'result' || this.ui.page === 'charts' ? this.pitchSeen : nextPitch(this);
    if (key !== this.pitchSeen) { this.env.setPitch(pitchLook(key), this.pitchSeen === undefined); this.pitchSeen = key; }
  }
  // What is new in the book is told between balls, when nothing else is up.
  tellNews() {
    const S = this.season, s = this.session, u = this.ui, wet = pitchNow().dew > 0.5 && s && !s.dewTold;
    if (!(S.news.length || wet) || !s || !s.innings || u.menuOpen || u.promptShown || u.quiet || (this.replay && this.replay.active) || this.ceremony.cardUp) return;
    if (s.state === 'live' || s.state === 'review' || (this.crew && this.crew.pending)) return;
    if (wet) {                             // (at night, some way into a chase: timeOfDay.js; a game that starts so late says nothing of it)
      s.dewTold = true;
      if (s.innings.log.length > 1) u.prompt('Dew on the grass\nThe ball skids on and turns less', 2.8, '#9fd8ff', { kind: 'milestone' });
      return;
    }
    const n = S.tell(), big = n.kind === 'milestone';
    u.prompt(`${n.title}\n${n.text}`, big ? 3.2 : 2.6, '#ffd34d', { kind: 'milestone' });
    if (big) this.sample('chime', { gain: 0.6 });
  }

  startSessionObj(session) {
    if (this.session) this.endSession();
    this.resultInfo = null;
    this.ballOverride = null;
    this.session = session;
    this.state = 'play';
    this.layPitch(session);
    this.daylight.set(lightOf(session));    // (and the light; the second innings of a day-night match will be at night)
    this.daylight.ahead(session.time === 'daynight' && !session.late ? 'night' : null);
    this.ui.setHud({ big: '', last: '', detail: '', players: '', shot: null, challenge: null });   // a new game: nothing left over from the last one
    this.ui.closeMenu();
    this.eventFrame = true;
    this.session.enter();
    if (!this.ui.menuOpen) this.input.desktop.mode = this.session.isBowling ? 'bowl' : 'bat';   // (enter() may open a page: the bowler)
  }

  endSession() {
    if (!this.session) return;
    if (this.replay) { this.replay.stop(); this.replay.pending = null; this.replay.count = 0; }
    this.session.exit();
    this.session = null;
    this.world.removeBall();
    this.ballView.setVisible(false);
    this.ballOverride = null;
    this.particles.clear(); this.env.night?.clear();       // (a six's confetti, dust, sparkle, fireworks: nothing of this game left in the air)
    this.pitchMark.clear();
    this.stumps.batting.reset(); this.stumps.bowling.reset(); this.world.resetWickets();   // (no stumps left lying where a wicket fell)
    try { this.commentary.stop(); } catch { /* optional */ }   // (no call of this game's last ball over the menu)
    if (this.crowd) this.crowd.chant = null;
  }

  showResult(info) {
    this.resultInfo = info; this.ui.resView = 0;
    this.ui.openMenu('result');
  }

  // ------------------------------------------------------------- frame
  frame(timeMs, xrFrame) {
    const now = timeMs / 1000;
    let dt = this.lastNow == null ? 1 / 72 : now - this.lastNow;
    this.lastNow = now;
    this.eventFrame = false;                 // (a physics event this frame, or something else that takes a while: the UI does no canvas work in it)
    dt = clamp(dt, 0, CONFIG.physics.maxFrameDt);
    this.stats.fpsAccum += dt; this.stats.frames++;
    if (this.stats.fpsAccum > 1) {
      this.stats.fps = this.stats.frames / this.stats.fpsAccum; this.stats.frames = 0; this.stats.fpsAccum = 0;
      if (this.xrManager && this.input.xr) this.xrManager.checkPerformance(this.stats.fps);
    }

    const paused = this.ui.menuOpen && this.state === 'play' && !!this.session;   // (no session: a beat before the game, e.g. the toss's call, goes on round the card)
    // Game-time scale (slow motion for easier difficulties and catching).
    this.timeScale += (this.timeScaleTarget - this.timeScale) * Math.min(1, dt * 10);
    if (Math.abs(this.timeScale - this.timeScaleTarget) < 0.005) this.timeScale = this.timeScaleTarget;
    const realDt = dt;
    this.clock += dt;
    const sdt = dt * (this.session ? this.timeScale : 1);
    this.realDt = realDt;
    if (!paused && !(this.replay && this.replay.active)) this.simTime += sdt;
    // Your controllers and head are sampled on the real clock (the raw frame
    // time): a velocity from pose differences is physical m/s whatever the
    // slow motion, as the runtime's own XR velocities are. The ball, the
    // physics, collisions and the replay tape run on simTime.
    this.realNow = now;
    if (!paused && this.viewOverride) this.runToIt(sdt, realDt);
    this.input.update(now, xrFrame);

    this.updatePlace(realDt);
    this.updateHands();
    this.updatePlayArea(xrFrame, realDt);
    if (this.pendingRecenter != null && this.input.xr && (this.input.headSeen || ++this.headless > 90)) {      // (frames that have a pose of your head)
      if (--this.pendingRecenter <= 0) { this.pendingRecenter = null; this.recenter(); this.afterXRSettled(); }
    }

    this.ceremony.input();                   // (a beat's skip press first, then the skip to the next ball: each uses its press up)
    this.quickSkip.update(realDt);           // (first: a press it uses is gone before anything else reads it)
    if (!this.session || this.session.state !== 'live') { this.season.update(realDt); this.tellNews(); }     // (the book: written, and read out, between balls)
    this.handleGlobalInput(dt);
    this.updateRigDrop(realDt);
    if (!this.input.xr && (this.desktopView % 5) === 1 && this.end === 'batting' && !this.viewOverride && !(this.replay && this.replay.active) && (this.deskDrop > 0 || (this.session && this.session.sweepK > 0))) this.deskEyes(realDt);
    this.replay.update(realDt);
    // Face forward again: during replays (they move the rig), and when the next
    // ball is about to come (batting: leaving 'idle'; bowling: back to 'ready').
    if (this.replay.active) { this.lookYaw = 0; this.lookOff.x = this.lookOff.z = 0; }
    const sst = this.session ? this.session.state : null;
    if (sst !== this._lookState) {
      if (this.session && (this.session.isBowling ? sst === 'ready' : this._lookState === 'idle')) this.resetLook();
      this._lookState = sst;
    }
    if (this.replay.active) {
      // Replay: play is frozen; the recording poses everything.
      this.applyView();
      this.updateEye();
      this.playerBody.actor.h.setGhost(false); this.playerBowler.h.setGhost(false);   // (Replay.apply poses the joints and your figure's arm lengths)
      if (this.session && this.session.field) this.crew.duringReplay(realDt);   // (a batter walking off / in keeps going)
      this.replay.placeOverlays(this.eye, realDt); this.tunnel.hide();
      this.ballView.faceTrail(this.eye.p, this.replay.trailDt ?? realDt);   // (the trail on the tape's clock: Replay.trailDt)
      this.ballFinder.hide(); this.catchGuide.hide();
      Humanoid.updateLods(this.eye.p);
      this.nearCull.update(this.eye.p, Humanoid.all, 0.6);
      this.commentary.update(realDt);
    } else {
      this.updatePlayerBat(paused);
      if (!paused) this.driftCheck(sst);

      if (this.state === 'calibrate') this.updateCalibration(dt);
      if (this.mrPlacer && this.state === 'mrplace') this.mrPlacer.update(xrFrame, dt);

      if (!paused) {
        if (this.session) this.session.update(sdt, this.simTime);
        this.commentary.update(realDt);
        this.world.advanceTo(this.simTime);
        for (const e of this.world.drainEvents()) { this.eventFrame = true; this.onPhysicsEvent(e); }
      }
      this.applyView();
      if (!paused) this.deskCatch(realDt);
      this.updateEye();
      this.updateViews(sdt, paused);
      this.ballView.faceTrail(this.eye.p, paused ? 0 : sdt);
      this.umpires.update(paused ? 0 : realDt, this.clock);
      if (this.session && this.state === 'play' && !paused && !this.session.watching) this.recordForReplay();
      this.replay.placeOverlays(this.eye, realDt);
      this.tunnel.update(this.eye, realDt, this.input.xr && this.settings.runShade !== false && this.viewOverride && this.viewOverride.legs && !paused ? this.legs.speed * this.timeScale : 0);
    }
    this.ceremony.update(realDt);            // (after the eye: its cards and the coin; the beats on real time)
    if (this.ui.menuOpen && (!this.session || this.session.done)) this.lookAhead();
    this.daylight.update(realDt);
    this.ui.updatePointer(this.input);
    this.ui.update();
    this.env.update(dt, now);
    ShadowPool.update();                     // (after everything is posed: bats, stumps, the upload)
    try { this.audio.update(realDt); } catch (err) { console.warn('audio', err); }   // the listener in your head, the crowd, what has no event of its own
    const cu = this.env.crowd.userData.uniforms;
    // The nets are a training day: a few people scattered round the stands, no cannons, no wave.
    const nets = !!(this.session && (this.session.kind === 'nets' || this.session.kind === 'bowlnets' || this.session.kind === 'lesson' || (this.session.kind === 'catching' && !this.session.challenge)));
    this.env.crowd.userData.dress?.();                             // (two new sides: their supporters' colours, a sector a frame)
    this.env.crowd.userData.setOccupancy?.(nets ? 0.1 : 1); this.particles.celebrations = !nets;
    if (this.env.night) this.nightCrowd(nets);
    cu.uTime.value = now;
    cu.uCheer.value = Math.max(0, cu.uCheer.value - dt * 0.35);
    // Now and then a Mexican wave goes round the ground.
    this.waveIn = (this.waveIn ?? 45) - dt;
    if (this.waveIn <= 0 && !(this.waveLeft > 0) && this.state === 'play' && !nets) {
      this.waveLeft = 16; this.waveIn = 80 + this.rng() * 70;
      if (this.settings.sound) this.sample('crowd_whoa', { gain: 0.35 });
    }
    if (this.waveLeft > 0) {
      this.waveLeft -= dt;
      cu.uWave.value = (cu.uWave.value + dt * 0.7) % (Math.PI * 2);
      cu.uWaveOn.value = Math.max(0, Math.min(1, this.waveLeft / 2, (16 - this.waveLeft) / 2));
    } else cu.uWaveOn.value = 0;
    this.input.desktop.endFrame();
  }

  // At night: phone lights in the stands, many more of them in the last over of a chase; none on a training day (render/nightShow.js).
  nightCrowd(nets) {
    const N = this.env.night, i = this.session && this.session.innings;
    N.on = !nets; N.floor = i && i.target != null && i.ballsLeft <= 6 && !this.session.done ? 0.25 : 0.045;
  }

  // After a hit: an arrow to the ball when it's out of view, a halo when it's
  // far away, and where it will land while it's in the air.
  updateBallFinder(dt) {
    const ses = this.session, b = this.world.ball;
    if (this.input.xr) this.ballFinder.frame = null;
    else { const F = this.ballFinder.frame || (this.ballFinder.frame = [1, 1]); F[1] = Math.tan(this.camera.fov * Math.PI / 360) * 0.98; F[0] = F[1] * this.camera.aspect; }
    // A skier you are under (catching.js): the ball against the sky and a ring where it comes down,
    // shrinking as it does (Settings -> Ball finder; faded sooner on the harder levels).
    const sky = this.catchSky, after = this.chasing ? this.catchRun() : null;
    const real = dt > 0 ? this.realDt || dt : 0;
    if (after && after.spec.gap > 0 && this.settings.ballFinder !== false) {
      // (one you are running to: the way there, low in your view while you look up at it)
      const p = this.eye.p, way = this.input.xr ? headYaw(this.eye.q) : this.deskYaw, to = after.way(this.simTime, way, _spot), x = to.x - p.x, z = to.z - p.z;
      this.catchGuide.update(real, this.eye, wrapAngle(Math.atan2(-x, -z) - way), hypot2(x, z), after.under, after.diveNow && this.settings.difficulty !== 'hard', after.shows(this.simTime), this.ui.promptShown && this.ui.promptGaze);
      if (!sky && b.active) { this.ballFinder.update(dt, this.eye, this.ballView.mesh.position, null); return; }
    } else if (this.catchGuide.root.visible) this.catchGuide.fade(real, this.eye);
    if (sky && this.viewOverride && b.active) {
      const ring = sky.ring(this.simTime, this._skyRing || (this._skyRing = { x: 0, z: 0, scale: 1, alpha: 1, under: false }));
      this.ballFinder.update(dt, this.eye, this.settings.ballFinder !== false ? this.ballView.mesh.position : null, ring, ring);
      return;
    }
    // (not over a card -- the result, a menu -- and not once a boundary is dead: the arrow was left pointing
    // at a ball in the crowd beside the FOUR / SIX banner, and drawn over the result card)
    const hit = ses && this.state === 'play' && (ses.hit || ses.byes) && (ses.state === 'live' || (ses.state === 'settle' && !b.crossedBoundary)) && !this.viewOverride && !this.ui.menuOpen;
    let ball = null, landing = null;
    if (hit && this.settings.ballFinder !== false) {
      if (b.active && (b.batted || ses.byes)) {
        ball = this.ballView.mesh.position;
        const first = ses.hit && ses.hit.pred && ses.hit.pred.bounces && ses.hit.pred.bounces[0];
        if (first && first.t > IN_THE_AIR && b.bouncesSinceBat === 0 && !b.crossedBoundary) landing = first.pos;      // (not of one hit into the ground)
      } else if (this.ballOverride && ses.state === 'live') ball = this.ballView.mesh.position;   // in a fielder's hand / being thrown
    }
    this.ballFinder.update(dt, this.eye, ball, landing);
  }

  // Your other hand (not the bat's) in the headset, or null: your batting body reads it (on the handle or off).
  offHandPos() {
    const off = this.mainHand === 'left' ? this.input.right : this.input.left;
    return this.input.xr && off.connected ? off.gripPose.p : null;
  }

  // Record this frame for the replay and spot the moments it needs.
  recordForReplay() {
    const R = this.replay, ses = this.session, m = R.marks;
    const st = ses.state, t = this.simTime;
    if (m.release != null && !m.played) {
      if (this.ballOverride) R.mark('held', t);
      if (this.world.ball.padded) R.mark('pad', t);
      if (ses.field && ses.field.logic.caught) R.mark('caught', t);
      // The ball is dead once play leaves 'live' (to a review, or to its result).
      if (st === 'review' || st === 'settle') R.mark('dead', t);
      R.observe(ses, t);                        // (the field's moments: a drop, a dive, a direct hit, overthrows)
    }
    // A review (the appeal, DRS, the third umpire) can outlast the tape: only
    // its first moments are recorded, so the ball is still there afterwards.
    if (!(st === 'review' && m.dead != null && t > m.dead + tailFor(m) + 0.2)) R.record(t);
    // The ball's replay, if what happened earns one (Settings -> Replays), after the result (and any review's verdict) is up.
    // (thought about in the frame after it: the result has enough to do in its own)
    this.settledN = st === 'settle' ? (this.settledN || 0) + 1 : 0;
    if (this.settledN === 2 && ses.kind !== 'lesson') R.schedule(t);       // (a lesson goes straight on)
  }

  afterXRSettled() {
    this.footerRefresh();
    if (this.state === 'safety') this.ui.openMenu('safety');
    if (this.state === 'mrplace' && this.mrPlacer) this.mrPlacer.restart();   // re-place its prompt at the real head pose
  }

  footerRefresh() { this.ui.setHud({ footer: this.session ? this.session.footer() : this.footerText() }); }

  handleGlobalInput(dt) {
    const L = this.input.left, R = this.input.right, D = this.input.desktop;
    // Menu toggle: Y (left B) in XR, Esc / M on desktop. Without a left
    // controller, the right thumbstick click does it.
    // Left thumbstick click always toggles the menu; Y does too unless the
    // session is using it (diving while running).
    // (and running to a catch: it is one of the buttons that take you full length)
    const after = this.chasing, yFree = !after && !(this.session && this.session.usesY && this.session.usesY());
    // Running in to bowl, or after a ball in the air, a stick click is easily knocked: it has to be held a moment.
    const runningIn = !this.ui.menuOpen && ((after && this.input.xr) || !!(this.session && this.session.runningIn && this.session.runningIn()));
    let stickMenu = L.buttons.stick.down;
    if (runningIn) {
      const hold = CONFIG.bowling.runUp.menuStickHold;
      const was = this.stickHold || 0;
      this.stickHold = L.buttons.stick.pressed ? was + dt : 0;
      stickMenu = was < hold && this.stickHold >= hold;
    } else this.stickHold = L.buttons.stick.pressed && !L.buttons.stick.down ? Infinity : 0;   // (a click held over the end of the run opens nothing)
    const menuBtn = stickMenu || (L.buttons.b.down && yFree) || (this.input.xr && !L.connected && R.buttons.stick.down && !runningIn);
    if (menuBtn && (this.state === 'play' || this.state === 'menu')) {
      if (this.ui.menuOpen) {
        if (this.session) this.ui.closeMenu();
        else this.ui.openMenu(this.ui.page);   // re-place it in front of you
      } else this.ui.openMenu('main');
    }
    this.handleTurn(dt);
    // Bowler page: keys 1-4 pick on a monitor too.
    if (!this.input.xr && this.ui.menuOpen && this.ui.page === 'bowler') PLAYER_BOWLER_ORDER.forEach((k, i) => { if (D.took('Digit' + (i + 1))) this.actions.pickBowler(k); });
    if (!this.input.xr) {
      if (D.took('KeyC')) { this.desktopView++; this.placeDesktopCamera(); this.ui.anchorYaw = null; }
      if (D.took('KeyT')) { this.settings.trail = !this.settings.trail; this.saveSettings(); }
    }
    if (this.session && this.state === 'play' && !this.ui.menuOpen && !(this.replay && this.replay.active) && !this.ceremony.holding) this.session.handleInput(this.input);
  }

  updatePlayerBat(paused) {
    const R = this.input.right;
    const batting = this.session ? !this.session.isBowling : this.state === 'calibrate' || this.state === 'menu';
    const show = batting && R.connected && !(this.state === 'calibrate' && this.calib.step === 'capture' && this.input.xr && !this.calibration);
    this.batMesh.visible = show && !this.viewOverride && !(this.ui.menuOpen && this.input.xr && this.state !== 'calibrate' && !this.session);
    this.playerBat.enabled = batting && !!this.session && !paused && R.connected && R.tracked && !this.session.watching;      // (watching: a lesson's batter has the ball)
    if (!R.connected || !R.tracked) { this.snapBat = true; return; }
    this.poseBatMesh();
    if (paused) return;
    // (the provider on the game clock, as the ball; the controller's velocities are real m/s, so slow
    // motion gives you more time, not more power. The swing's load is measured on the real clock.)
    // (the grip the bat turns about is the bat's own: lifted onto the turf with it, and a bat riding the
    // turf is not going down into it - its downward speed is not bat speed)
    let lin = R.linVel;
    if (this.batLift > 0 && R.linVel.y < 0) lin = _lin.set(R.linVel.x, 0, R.linVel.z);
    if (this.snapBat) { this.playerBatProvider.snap(this.simTime, _batPose, _batPose.p); this.playerBat.swing.reset(); this.snapBat = false; }
    else this.playerBatProvider.push(this.simTime, _batPose, _batPose.p, lin, R.angVel);
    if (this.input.xr) { const hp = this.input.headPose.p; _swRef.x = hp.x; _swRef.z = hp.z; _swRef.y = this.rig.position.y; }
    this.playerBat.swing.push(this.simTime, this.realNow ?? this.clock, _batPose, this.input.xr ? _swRef : null);
  }

  // The bat where your controller is now (_batPose too). Posed again just
  // before your figure, in case the rig moved since (a new ball resets it).
  poseBatMesh() {
    const R = this.input.right;
    if (!R.connected || !R.tracked) return;
    _batPose.p.copy(R.gripPose.p);
    _batPose.q.multiplyQuats(R.gripPose.q, this.batOffset()).normalize();
    // (moving in the crease or down the pitch takes the mouse's hands with you, as the rig does a controller)
    if (!this.input.xr && this.end === 'batting') { _batPose.p.x += this.rigOffset.x; _batPose.p.z += this.rigOffset.z; }
    // Bat reach (Settings -> Batting): the bat sits this far out in front of your chest from your real
    // hand (your stance is side-on, chest to the off side; it turns with the stick as your body does).
    // A controller is held closer to the body than a bat is: without it the blade hangs by your pads.
    // A fixed shift: it adds no bat speed, and your drawn hands go with the handle.
    const reach = this.input.xr ? this.settings.batReach || 0 : 0;
    if (reach > 0) { _batPose.p.x += reach * Math.cos(this.lookYaw); _batPose.p.z -= reach * Math.sin(this.lookYaw); }
    // (the sweep's view drop takes your hands down too: a bat that would go into the turf rides on it
    // instead - lifted by no more than the drop, so a real bat is never moved)
    if (this.rigDrop > 0) {
      const B = CONFIG.bat, toeY = B.gripFromHandleTop - B.handleLength - B.bladeLength, q = _batPose.q;
      _bd.set(0, 1, 0).applyQuat(q); const ay = _bd.y;
      _bd.set(1, 0, 0).applyQuat(q); const xy = Math.abs(_bd.y);
      _bd.set(0, 0, 1).applyQuat(q); const zy = Math.abs(_bd.y);
      const low = _batPose.p.y + ay * toeY - xy * B.bladeWidth / 2 - zy * B.bladeThickness / 2;
      this.batLift = clamp(BAT_ABOVE_TURF - low, 0, this.rigDrop);
      _batPose.p.y += this.batLift;
    } else this.batLift = 0;
    toV3(this.batMesh.position, _batPose.p);
    toQ(this.batMesh.quaternion, _batPose.q);
  }

  onPhysicsEvent(e) {
    try { this.audio.physics(e); } catch (err) { console.warn('audio', err); }   // (the bat, the pitch, the stumps, the boards: where they happen)
    if (e.type === 'launch') { this.replay.mark('release', e.t); this.replay.marks.playerBatting = !!(this.session && !this.session.isBowling); }
    else if (e.type === 'bat') this.replay.mark('hit', e.t);
    else if (e.type === 'wicket') this.replay.mark('wicket', e.t);
    this.replay.event(e);                       // (the ball's exact moments for slow motion; an edge, over the rope)
    // A six: the stand where it comes down goes up (the first thing it meets past the
    // rope -- the seats, a roof, or the grass short of the stand).
    if (e.type === 'boundary') this.sixDown = e.onFull && e.batted;
    else if (this.sixDown && (e.type === 'stand' || e.type === 'bounce' || e.type === 'launch')) {
      this.sixDown = false;
      if (e.type !== 'launch') try { this.env.crowdReact?.('six', 1, e.pos); } catch { /* optional: the stands */ }
    }
    if (e.type === 'stand') this.ballView.vanish();        // (gone into the crowd: no bounce back onto the field)
    else if (e.type === 'bounce') {
      if (e.speedIn > 3) this.particles.dust(e.pos, e.speedIn, e.surface !== 'pitch', this.world.ball.vel);
      if (!e.batted && e.surface === 'pitch' && e.index === 1) this.pitchMark.show(e.pos, this.world.ball.vel);
    } else if (e.type === 'bat') {
      this.particles.contact(e.pos, e.quality, e.isEdge);
      if (e.batId === 'player') addBatMark(this.batMesh, e.local, e.quality);      // (a cherry on the face)
      if (e.batId === 'player') {
        const H = CONFIG.haptics;
        const R = this.input.right;
        if (e.isEdge) R.pulse(H.edgeIntensity, H.edgeDurationMs);
        else R.pulse(H.contactMin + (H.contactMax - H.contactMin) * e.quality, H.durationMinMs + (H.durationMaxMs - H.durationMinMs) * e.quality);
      }
    } else if (e.type === 'wicket') {
      this.stumps[e.end].break({ x: 0, y: 0, z: (e.end === 'batting' ? 1 : -1) * e.speed }, e.stump);
      this.particles.splinters({ x: 0, z: e.end === 'batting' ? 0 : -20.12 });
    } else if (e.type === 'boundary' && e.batted) {
      this.particles.celebrate(e.pos, !!e.onFull);         // (roof cannons: five for a six, two for a four)
      this.moment(e.onFull ? 'six' : 'four', this.session && this.session.isBowling ? 'away' : 'home', e.pos);
    }
    if (this.session) this.session.onEvent(e);
  }

  updateViews(dt, paused) {
    const b = this.world.ball;
    if (this.ballOverride) {
      this.ballView.trailGrowing = false;
      this.ballView.update(this.ballOverride.pos, 0, null, false);
      const bw = this.figures.bowler;     // (in the bowler's fingers: its seam along them -- BowlerView.handPos drew it there)
      if (bw._ballOut === this.ballOverride.pos && bw.holdingBall()) bw.seam(this.ballView.mesh.quaternion);
    } else if (b.active && this.ballView.visible) {
      // Extrapolate the sub-step remainder so the ball is drawn at frame time.
      const lag = paused ? 0 : clamp(this.simTime - this.world.time, 0, 0.01);
      _render.copy(b.pos).addScaled(b.vel, b.stopped ? 0 : lag);
      if (_render.y < CONFIG.ball.radius) _render.y = CONFIG.ball.radius;
      this.ballView.trailGrowing = !!(this.settings.trail && b.batted);
      this.ballView.streakEnabled = !!this.settings.trail;     // (Settings -> Ball trail: the delivery's streak too)
      this.ballView.update(_render, paused ? 0 : dt, b.spin, this.ballView.trailGrowing);
    }
    // Visibility assist: keep the ball at a minimum angular size (render only).
    let k = 1;
    const inHand = !!(this.session && this.session.isBowling && this.session.state === 'ready');   // true size in your hand
    if (this.settings.ballBoost && this.ballView.visible && !inHand) {
      const hp = this.input.headPose.p, bp = this.ballView.mesh.position;
      const d = hypot3(bp.x - hp.x, bp.y - hp.y, bp.z - hp.z);
      const want = d * Math.tan((CONFIG.render.ballMinAngleDeg * Math.PI) / 360);
      k = Math.max(1, Math.min(2.2, want / CONFIG.ball.radius));
    }
    this.ballView.mesh.scale.setScalar(k);
    // (in the AI bowler's fingers, a ball drawn larger than life is moved out of his palm by what it grew,
    // so its near side stays in his fingers; less as it rolls out onto the release point, none there:
    // the drawn ball still meets the ball in flight with no jump. The flight itself is not touched.)
    if (k > 1 && this.ballOverride) {
      const bw = this.figures.bowler;
      if (bw._ballOut === this.ballOverride.pos && bw.holdingBall()) {
        const m = this.ballView.mesh.position, h = bw.actor.h, hand = bw.actor.hand;
        const gp = h.gripBall(_bbG, hand), rp = bw.actor.handPos(_bbR), span = gp.distanceTo(rp);
        const rolled = span > 1e-4 ? Math.min(1, m.distanceTo(gp) / span) : 0;
        m.addScaledVector(h.gripOut(_bbO, hand), (k - 1) * CONFIG.ball.radius * (1 - rolled));
      }
    }
    if (!paused) {
      this.stumps.batting.update(dt);
      this.stumps.bowling.update(dt);
      this.pitchMark.update(dt); this.marks.update(dt);
    }
    if (this.session && this.session.updateViews) this.session.updateViews(dt, paused);
    Humanoid.updateLods(this.input.headPose.p);
    // (a catch: put out there, or a caught-and-bowled chance where you stand -- the marker up)
    // (your hands: while the chance is on, and while the ball you caught is still in them)
    const run = this.catchRun(), bo = this.ballOverride;
    const caughtIn = !!(run && run.held && bo && Math.abs(bo.pos.x - run.holdPos.x) + Math.abs(bo.pos.y - run.holdPos.y) + Math.abs(bo.pos.z - run.holdPos.z) < 1e-3);
    const cup = !!(this.viewOverride && this.viewOverride.hands), catching = cup || (this.viewOverride && !this.viewOverride.scene) || this.catchMarker.visible;       // (cup: the trophy is yours to pick up, trophy.js)
    if ((catching || caughtIn) && !(this.replay && this.replay.active)) {
      if (!this.catchHands.visible) this.catchHands.setSkin(this.playerBowler.h.u.uSkin.value, this.playerBowler.h.u.uKit2.value);   // (your skin; your team's trim on the sweatbands)
      this.catchHands.update(paused ? 0 : dt, this.input, cup ? this.ceremony.trophy.run : run, this.input.xr ? null : this.playerHands()[0], this.input.headPose.q);
    } else this.catchHands.hide();
    // Particles (point size needs the per-eye half height).
    this.particles.pollContacts(this.contacts);     // (dust where the bat's toe hits the turf)
    const halfH = this.input.xr ? 900 : this.renderer.getDrawingBufferSize(_dbs).y / 2;
    this.particles.update(pdtFx(paused, dt), halfH);
    if (this.env.night) this.env.night.halfH = halfH;
    // People.
    const lookBall = b.active ? _look.set(b.pos.x, b.pos.y, b.pos.z) : (this.ballOverride ? _look.set(this.ballOverride.pos.x, this.ballOverride.pos.y, this.ballOverride.pos.z) : null);
    const pdt = paused ? 0 : dt;
    this.batterView.between = !!(this.session && this.session.isBowling && this.session.state === 'settle');     // (the AI striker out of his stance between balls)
    this.batterView.update(this.simTime, pdt || 1e-4, lookBall);
    const nc = _nsCtx; nc.backingUp = this.nonStrikerBacksUp(); nc.ball = lookBall; nc.watch = this.bowlerSpot(_watch);   // (kept: read at once)
    this.nonStrikerView.update(pdt || 1e-4, this.simTime, nc);
    if (!this.session || !this.session.field) {
      if (!this.session || this.session.isBowling || this.session.bowler !== 'ai') this.figures.bowler.show(false);
    }
    // Your own body: posed every frame you play (replays show it) but only
    // drawn when you are not looking out through its eyes.
    const behind = this.viewMode() === 'behind';
    const replaying = !!(this.replay && this.replay.active);
    const watching = !!(this.session && this.session.watching);       // (somebody else is at the crease: a lesson's batter)
    const batting = !!(this.session && !this.session.isBowling && this.end === 'batting') && !watching;
    const deskThird = !this.input.xr && (this.desktopView % 5) !== 1 && !(this.session && this.session.isBowling) && this.end === 'batting' && !watching;
    // A runner in your kit has taken over: your (solid) figure fades out as he fades in beside it.
    const cover = this.batterView.runnerOnly && this.batterView.shown ? (this.batterView.actor.h.fade ?? 1) : 0;
    const runnerOut = cover > 0.5;
    if (!replaying) {
      // Your figure is your height: sized from the tallest you have stood in the headset.
      if (this.input.xr) {
        this.standEye = Math.min(1.95, Math.max((this.standEye ?? 1.55) - (pdt || 0) * 0.002, this.input.headRef.p.y));   // (your real eyes: not the sweep's view drop)
        for (let i = 0; i < 2; i++) {
          const h = i === 0 ? this.playerBody.actor.h : this.playerBowler.h;
          const k = clamp(this.standEye / (this.playerBody.actor.headRestY * h.baseScale + 0.11), 0.84, 1.12);
          if (Math.abs(h.root.scale.x - h.baseScale * k) > 0.002) h.root.scale.setScalar(h.baseScale * k);
        }
      }
      // Through your own eyes you see a faint body below you (no head), so you
      // know where your feet are in the crease; on a monitor, the arms that hold your bat.
      const ghost = batting && (this.input.xr ? !behind : !deskThird) && !this.viewOverride && !this.mr && this.settings.ownBody !== false;
      if (batting || deskThird) {
        this.poseBatMesh();
        this.playerBody.inside = ghost && !!this.input.xr;
        this.playerBody.update(pdt || 1e-4, this.simTime, this.batMesh.position, this.batMesh.quaternion, lookBall, this.input.xr ? this.input.headPose : null,
          this.session && this.session.bodyState ? this.session.bodyState() : null, this.offHandPos(), this.input.xr ? this.lookYaw || 0 : 0,
          motionNow(this.realNow ?? this.clock, paused ? 1e-4 : this.realDt || pdt || 1e-4, this.input.xr ? this.rigDrop : 0));
      }
      this.playerBody.actor.h.setGhost(ghost, !this.input.xr);    // (solid; it steps aside from the ball and your blade: Humanoid.seeThrough)
      if (ghost && !this.input.xr) {     // (a monitor's camera is fixed, just behind your figure's head: its shoulders drawn under the picture, and while its hands are under it so is the front elbow, which a straight bat puts up by its chin)
        const H = _fpA.copy(this.batMesh.position).applyMatrix4(this.camera.matrixWorldInverse), low = -H.y / Math.max(0.05, -H.z) / Math.tan(this.camera.fov * Math.PI / 360);
        this.playerBody.actor.h.fpShift(_fpE.set(0, -0.14 - 0.5 * smoothstep(1.03, 1.22, low), 0.12));
      }
      else if (ghost) {
        // (your upper body behind your eyes, along your level gaze, eased so a glance does not swing it)
        const hq = this.input.headPose.q, fw = _fpC.set(0, 0, -1).applyQuaternion(_fpQ.set(hq.x, hq.y, hq.z, hq.w)).setY(0);
        if (fw.lengthSq() > 0.04) { fw.normalize(); _fpD.lerp(fw, Math.min(1, (pdt || 0.016) * 4)).normalize(); }
        this.playerBody.actor.h.fpShift(_fpE.copy(_fpD).multiplyScalar(-0.12));
      }
      if (ghost) { const G = this.batMesh.geometry.userData, M = this.batMesh.updateMatrixWorld() || this.batMesh.matrixWorld, bv = this.ballView.mesh.visible, live = bv && this.world.ball.active; this.playerBody.actor.h.seeThrough(bv ? this.ballView.mesh.position : null, live && _fpA.set(0, G.shY, 0).applyMatrix4(M), live && _fpB.set(0, G.toeY, 0).applyMatrix4(M), 0.06, this.eye.p); }
      // (through your own eyes the faint body stays under you: it is where you stand)
      if (!ghost) this.playerBody.actor.h.setFade(1 - cover);
      this.playerBody.show((deskThird || (((behind && this.input.xr) || ghost) && batting)) && (ghost || cover < 0.98));
      this.playerBody.actor.h.replayVisible = batting && !runnerOut;      // replays show your body
      this.batReplayVisible = !runnerOut;                                 // …and your bat, unless your runner has it
      const bowling = !!(this.session && this.session.isBowling);
      if (bowling) {
        const R = this.input.right, L = this.input.left, away = this.input.xr && !!this.viewOverride;       // (away: your hands are out in the field with you)
        const B = this.playerBowler, S = this.session, K = S.bowler;       // (K: none in catching practice)
        B.run = K ? S.run : null; B.kind = K ? K.key : 'fast'; B.has = S.holding ? MOUSE : S.autoRun ? SELF : null;
        B.update(pdt || 1e-4, this.simTime, this.bowlerHead(), R.connected && R.seen && !away ? R.gripPose : null, L.connected && L.seen && this.input.xr && !away ? L.gripPose : null, lookBall, this.input.xr, S.handShift || 0);
        if (!this.input.xr) B.carry(this.ballView.mesh);
      }
      // Bowling through your own eyes: the same body, so you can see your feet against the crease
      // as you land, and your hand round the ball (that arm alone, with your own body switched off).
      const bGhost = bowling && this.input.xr && !behind && !this.viewOverride;
      this.playerBowler.h.setGhost(bGhost, false, this.settings.ownBody === false);
      if (bGhost) this.playerBowler.h.seeThrough(null, null, null, 0, this.eye.p);
      // (on a monitor: from every camera but your own eyes, those of a caught and bowled too -- and at his end while you are a man in the field)
      const O = this.viewOverride, ret = O && this.session && this.session.field && this.session.field.catch && this.session.field.catch.ret;      // (no game yet: the toss)
      this.playerBowler.visible = bowling && (behind || bGhost || (!this.input.xr && (O ? !O.scene && !ret : this.desktopView % 4 !== 0)));
      this.playerBowler.h.replayVisible = bowling;
    }
    // Nobody (and no bat) is ever drawn inside your head.
    this.nearCull.update(this.eye.p, Humanoid.all, 0.6, false, true);
    this.updateBallFinder(paused ? 0 : dt);
    if (this.ui.menuOpen || !this.session || !this.session.isBowling) this.aimMarker.visible = false;   // (the session stops updating under a card)
  }

  // The non-striker backs up as the ball is bowled, not all through the
  // run-up: from the bowler's last strides (the AI: 0.8 s before release;
  // you: your delivery stride) until the ball is hit or dead.
  nonStrikerBacksUp() {
    const ses = this.session;
    if (!ses || !ses.backingUp || !ses.backingUp()) return false;
    if (ses.state === 'live') return true;
    if (ses.isBowling) return !!(ses.run && ses.run.canRelease);
    const run = this.figures.bowler.actor.run;
    return ses.state === 'runup' && !!run && this.simTime > run.tr - 0.8;
  }
  // Where the bowler is (for the non-striker to watch): the AI's figure, or you.
  bowlerSpot(out) {
    const ses = this.session;
    if (ses && ses.isBowling) { const p = this.bowlerHead().p; return out.set(p.x, p.y, p.z); }
    const a = this.figures.bowler.actor;
    return a.visible ? out.set(a.pos.x, 1.5, a.pos.z) : null;
  }

  // The two sides of the next game (teams.js ids): kits, badges, the crowd's colours. Yours is 'home'.
  setSides(home, away) { setFixture(home, away); this.dressTeams(); }
  dressTeams() {
    const H = SQUADS.home.team, A = SQUADS.away.team;
    if (dressSides(H, A)) Humanoid.refreshKits();
    this.env.crowd.userData.setTeams?.(H.fans, A.fans);          // (put on over the next few frames: frame())
  }

  // Kit colours: the player's team is 'home'.
  setTeams(playerBatting) {
    this.dressTeams();
    const bat = playerBatting ? 'home' : 'away', bowl = playerBatting ? 'away' : 'home';
    this.fieldView.setTeam(bowl);
    this.figures.bowler.setTeam(bowl);
    this.batterView.setTeam(bat);
    this.nonStrikerView.setTeam(bat);
    this.crew.setTeam(bat);
    this.sheet.side(playerBatting);
  }

  // After an odd number of runs the batters have changed ends.
  swapBatters() {
    const a = this.batterView.actor;
    this.batterView.actor = this.nonStrikerView.actor;
    this.nonStrikerView.actor = a;
    this.nonStrikerView.actor.visible = this.nonStrikerView.visible;
    this.batterView.actor.visible = !!this.batterView.shown;
  }

  cheer(intensity) {
    this.audio.cheer(intensity);
    const cu = this.env.crowd.userData.uniforms;
    cu.uCheer.value = Math.min(1, intensity);
  }

  // ------------------------------------------------------------- calibration
  beginCalibration() {
    if (this.session) this.endSession();
    this.state = 'calibrate';
    this.calib.step = 'capture';
    this.end = 'batting';
    this.ui.openMenu('calibrate');
  }

  captureCalibration() {
    const R = this.input.right;
    if (!R.connected) return;
    if (this.input.xr) {
      const f = heading(this.input.headRef.q);
      this.calibration = computeBatOffset(R.gripRef.q, f);
      this.recenter();
    }
    this.settings.batAngleDeg = 0;
    this.calib.step = 'adjust';
    R.pulse(0.6, 60);
    this.ui.refresh();
  }

  updateCalibration(dt) {
    const L = this.input.left, R = this.input.right;
    if (this.calib.step === 'capture') {
      if (R.buttons.a.down || (L.buttons.trigger.down && !this.ui.hoverHit)) this.captureCalibration();
    } else {
      if (Math.abs(L.stick.y) > 0.3) {
        this.settings.batAngleDeg = clamp(this.settings.batAngleDeg - Math.sign(L.stick.y) * 20 * dt, -30, 30);
        this.calibAdjustT = (this.calibAdjustT || 0) + dt;
        if (this.calibAdjustT > 0.15) { this.calibAdjustT = 0; this.ui.refresh(); }
      }
      if (R.buttons.a.down) this.finishCalibration();
      if (R.buttons.b.down) { this.calib.step = 'capture'; this.ui.refresh(); }
    }
  }

  finishCalibration() {
    if (this.calibration) {
      const q = this.calibration;
      saveCalibration({ offset: { x: q.x, y: q.y, z: q.z, w: q.w }, when: new Date().toISOString() });
    }
    this.settings.batAngleDeg = Math.round(this.settings.batAngleDeg);
    this.saveSettings();
    this.state = 'menu';
    this.ui.openMenu('main');
  }
}

const _identity = new Quat();
const _defaultOff = defaultBatOffset();     // (read only: built once, not on every frame it is asked for)
// (updateViews hands these to the figures every frame: kept and refilled, read at once)
const _nsCtx = { backingUp: false, ball: null, watch: null }, _motion = { t: 0, dt: 0, drop: 0 };
function motionNow(t, dt, drop) { _motion.t = t; _motion.dt = dt; _motion.drop = drop; return _motion; }
const _off = new Quat(), _tilt = new Quat(), _xAxis = new Vec3(1, 0, 0);
const _batPose = new Pose();
const _swRef = { x: 0, y: 0, z: 0 }, _lin = new Vec3();
const BAT_ABOVE_TURF = 0.01;       // m: the lowest corner of your bat's toe is kept this far up while the view is dropped
const IN_THE_AIR = 0.45;           // s a hit ball has to stay up for a ring where it comes down
const DESK_FOV = 70, DESK_EYE = 1.62;               // the monitor's camera (main.js); how high it stands (m)
const CLOSER = [[0.62, 2.3, 3.1], [0.08, 0.72, -12]];      // from behind, in a batting lesson: near enough to see the bat that shows the way (lessonPlay.js)
const BOWL_EYES = [[0.75, 1.72, -20.3], [0.0, 0.9, 0.0]];      // ... bowling, camera 0: over your own shoulder, down the pitch
const DESK_DROP = [0.42, 2];       // the monitor's own-eyes camera while the sweep key is held: m lower, m lower where it looks (18 m off)
const HANDS_IN = 0.4;              // s the view comes back in over when the hand you play with changes
const DROP_IN = 0.22, DROP_OUT = 0.3, DROP_FLOOR = 0.12;   // s the sweep's view drop takes down / back up; m your eyes may go under the kneeling height
const _fpA = new THREE.Vector3(), _fpB = new THREE.Vector3(), _fpC = new THREE.Vector3(), _fpD = new THREE.Vector3(0, 0, -1), _fpE = new THREE.Vector3(), _fpQ = new THREE.Quaternion();   // (your blade's shoulder and toe, for your own body to stay out of your view of it)
const _bd = new Vec3();
const _eq = new THREE.Quaternion();
const _render = new Vec3();
const _bbG = new THREE.Vector3(), _bbR = new THREE.Vector3(), _bbO = new THREE.Vector3();   // (updateViews: the boosted ball in the bowler's fingers)
const _look = new THREE.Vector3();
const _dbs = new THREE.Vector2();
const _ro = new THREE.Vector3(), _rd = new THREE.Vector3();
const _lk = new THREE.Vector3(), _spot = { x: 0.5, z: 0.5 };
const _watch = new THREE.Vector3();

// Run-up floor marks: a white line at the top of your mark, an amber one where
// you are committed (inside it the run carries you to the crease).
function buildRunMarks() {
  const g = new THREE.Group();
  g.name = 'runMarks';
  const strip = (color, w, d) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.renderOrder = 2;
    g.add(m); return m;
  };
  g.userData.mark = strip(0xffffff, 0.7, 0.06);
  g.userData.commit = strip(0xffb347, 0.9, 0.05);
  g.visible = false;
  return g;
}
const pdtFx = (paused, dt) => (paused ? 0 : dt);

// UI callbacks.
function makeActions(game) {
  const g = game;
  const persist = () => { g.saveSettings(); g.ui.refresh(); if (g.session && g.session.onSettingsChanged) g.session.onSettingsChanged(); };
  return {
    start: (kind) => { g.sfx.init(); g.startSession(kind); },
    play: (kind) => { g.sfx.init(); if (g.session) g.leaveGame(); g.pickSides(kind); g.startSession(kind, { intro: true }); },     // (from the menu: with its intro)
    again: () => { g.sfx.init(); g.startSession(g.lastMode, { intro: true }); },                      // (the same two sides)
    resume: (slot = 'game') => { g.sfx.init(); if (!g.resumeGame(slot)) g.ui.refresh(); },            // (a game left half-way)
    challenge: (id) => { g.sfx.init(); if (g.session) g.leaveGame(); g.challengePick = id; g.pickSides('challenge'); g.startSession('challenge', { intro: true }); },     // (challenges.js)
    lesson: (id, again = false) => { g.sfx.init(); if (g.session) g.leaveGame(); g.lessonPick = { id, again }; g.startSession('lesson', { intro: true }); },      // (a batting lesson; again: you have watched it: lessons.js)
    page: (name) => { g.actions.quit(); g.ui.go(name); },                                              // (out of the game, to a page of the menu)
    // The teams page: your side, the one you meet ('next': each of the others in turn).
    team: (id) => { const s = g.settings; s.team = id; if (s.rival === id) s.rival = 'next'; if (!g.session) { g.pickSides(); g.dressTeams(); } persist(); },
    rival: (id) => { const s = g.settings; if (id !== s.team) s.rival = id; if (!g.session) { g.pickSides(); g.dressTeams(); } persist(); },
    // The cup (season.js, cup.js).
    cupNew: () => { g.season.startCup({ team: g.settings.team, overs: g.settings.overs, seed: (Math.random() * 0xffffffff) >>> 0, when: Date.now() }); g.ui.refresh(); },
    cupEnd: () => { g.season.endCup(); g.ui.refresh(); },
    quit: () => { g.ceremony.stop(); if (g.session) g.leaveGame(); g.pickSides(); g.state = 'menu'; g.setEnd('batting'); g.ui.openMenu('main'); g.ui.setHud({ title: 'Crease VR', score: '', sub: 'Choose a mode', big: '', last: '', detail: '' }); },
    safetyOk: () => {
      g.settings.seenSafety = true; g.saveSettings();
      if (g.input.xr && !g.mr) g.putHere(g.place.looked(PLACE.mean));
      if (!g.calibration && g.input.xr) g.beginCalibration();
      else { g.state = 'menu'; g.ui.openMenu('main'); }
    },
    calibrate: () => g.beginCalibration(),
    calibCapture: () => g.captureCalibration(),
    calibRedo: () => { g.calib.step = 'capture'; g.ui.refresh(); },
    calibSave: () => g.finishCalibration(),
    calibSkip: () => { g.state = 'menu'; g.ui.openMenu('main'); },
    recenter: () => g.askWay(),
    mr: () => {
      if (g.mr) { g.endSession(); g.ui.closeMenu(); if (g.mrPlacer) g.mrPlacer.restart(); return; }
      if (g.input.xr && g.xrManager) {
        // Switch straight from VR: needs the trigger's "select" event, which arrives on release.
        g.wantMR = g.clock;
        g.ui.setHud({ big: 'Switching to mixed reality…', bigColor: '#5cf2a6', last: 'Pull the trigger once more if nothing happens — or exit VR and press "Enter MR nets" on the page.', detail: '' });
        return;
      }
      // A new XR session needs a page gesture: point the player at the page button.
      g.ui.setHud({ big: 'Mixed reality', bigColor: '#5cf2a6', last: g.input.xr ? 'Exit VR, then press "Enter MR nets" on the page.' : 'Press "Enter MR nets" on the page (needs a headset).', detail: '' });
    },
    machine: (key, d) => {
      const m = g.settings.machine;
      const lim = { paceKmh: [CONFIG.machine.paceMinKmh, CONFIG.machine.paceMaxKmh], line: [-0.6, 0.8], swing: [-1, 1], seam: [-1, 1], spinAmount: [0, 1], variation: [0, 1] }[key];
      m[key] = clamp(Math.round((m[key] + d) * 100) / 100, lim[0], lim[1]);
      persist();
    },
    machinePreset: (key, dir) => {
      const m = g.settings.machine;
      const list = key === 'length' ? LENGTH_PRESETS : LINE_PRESETS;
      let idx = 0, bd = Infinity;
      list.forEach((p, i) => { const d = Math.abs(p[key] - m[key]); if (d < bd) { bd = d; idx = i; } });
      if (bd > 0.02 && dir < 0 && list[idx][key] < m[key]) idx++;
      idx = clamp(idx + dir, 0, list.length - 1);
      m[key] = list[idx][key];
      persist();
    },
    machineSpin: (dir) => {
      const order = ['none', 'off', 'leg'];
      const m = g.settings.machine;
      const i = (order.indexOf(m.spinType) + dir + 3) % 3;
      m.spinType = order[i];
      if (m.spinType !== 'none' && m.paceKmh > 100) m.paceKmh = 85;
      if (m.spinType === 'none' && m.paceKmh < 110) m.paceKmh = 130;
      persist();
    },
    machineRelease: () => { const m = g.settings.machine; m.release = m.release === 'over' ? 'around' : 'over'; g.machine.setRelease(m.release); persist(); },
    // The nets' own bowler (netBowler.js): who, what he bowls, how quick, from which side; and in, with him or the machine.
    netsWho: (by) => { g.settings.nets.by = by; persist(); },
    netsBall: (by, dir) => { const n = g.settings.nets, list = ballsOf(by), i = list.indexOf(ballOf({ ...n, by })); n.by = by; n.ball = list[(i + dir + list.length) % list.length]; persist(); },
    netsPace: (d) => { const n = g.settings.nets; n.pace = clamp(Math.round((n.pace + d) * 100) / 100, NET_PACE.least, NET_PACE.most); persist(); },
    netsFrom: (dir) => { const n = g.settings.nets; n.from = FROM[(FROM.indexOf(n.from) + dir + FROM.length) % FROM.length]; persist(); },
    nets: (by) => { g.settings.nets.by = by; g.saveSettings(); g.actions.play('nets'); },
    soundCycle: () => {
      const s = g.settings;
      if (s.sound && s.commentary) s.commentary = false;
      else if (s.sound) s.sound = false;
      else { s.sound = true; s.commentary = true; }
      g.sfx.setEnabled(s.sound);
      if (!s.sound || !s.commentary) g.commentary.stop();
      persist();
    },
    cycle: (key, values, dir) => {
      const i = values.indexOf(g.settings[key]);
      g.settings[key] = values[(Math.max(0, i) + dir + values.length) % values.length];
      if (key === 'contactAssist') g.applyDifficulty();
      if (key === 'view') g.applyView();
      if (key === 'time') timePicked(g);
      persist();
    },
    // The hand you bat with, the arm you bowl with, or both (hands.js; the game goes over to the mirror, or back: updateHands).
    hand: (...keys) => { const s = g.settings, to = s[keys[0]] === 'left' ? 'right' : 'left'; for (const k of keys) s[k] = to; persist(); },
    toggle: (key) => { g.settings[key] = !g.settings[key]; if (key === 'sound') g.sfx.setEnabled(g.settings.sound); persist(); },
    // Vision page: a field of settings.vision (eye: 'L' | 'R' for the prescription), or turn it on / off.
    vision: (key, d, lo, hi, eye = null) => {
      const v = g.settings.vision, o = eye ? v[eye] : v;
      o[key] = clamp(Math.round((o[key] + d) * 100) / 100, lo, hi);
      if (key === 'axis') o.axis = ((o.axis % 180) + 180) % 180;
      g.applyVision(); persist();
    },
    visionToggle: () => { g.settings.vision.on = !g.settings.vision.on; g.applyVision(); persist(); },
    visionCompare: () => { if (g.vision) g.vision.show = !g.vision.show; },
    visionCopyEye: () => { const v = g.settings.vision; v.L = { ...v.R }; g.applyVision(); persist(); },
    setting: (key, d, lo, hi) => { g.settings[key] = clamp(Math.round((g.settings[key] + d) * 100) / 100, lo, hi); persist(); },
    difficulty: (dir) => { const i = clamp(DIFFS.indexOf(g.settings.difficulty) + dir, 0, 2); g.settings.difficulty = DIFFS[i]; g.applyDifficulty(); persist(); },
    // Catching practice: a drill (catchPractice.js DRILLS), started from its menu page.
    catching: (drill = 'mixed') => { g.sfx.init(); g.catchDrill = drill; g.startSession('catching'); },
    bowlCalib: () => { g.bowlCalibPending = 3; g.sfx.init(); g.startSession('bowlnets'); },
    // Bowler page: pick (closes the menu: you are at your mark).
    pickBowler: (key) => {
      const ses = g.session;
      if (!ses || !ses.isBowling) return;
      if (ses.setBowler(key) !== false) g.ui.closeMenu();
      else g.ui.refresh();
    },
  };
}
