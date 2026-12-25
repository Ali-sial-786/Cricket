// ============================================================================
// TUNING CONSTANTS — every number you are likely to tweak after a headset
// session lives here. Pure data (no three.js), shared by physics, game and
// render code. Units: metres, seconds, kilograms, radians unless the name says
// otherwise (…Kmh, …Deg, …Ms, …Rps).
//
// Coordinate frame (world):
//   +Y up. Batting-end stumps at the origin. Pitch runs along -Z: bowler's
//   stumps at z = -20.12. A right-handed batter at the origin faces the bowler
//   along -Z, so their OFF side is +X and LEG side is -X.
// ============================================================================

export const CONFIG = {
  physics: {
    substepHz: 480,          // fixed physics rate (>= 240 required)
    gravity: 9.81,
    airDensity: 1.2,         // kg/m^3
    maxFrameDt: 0.05,        // clamp long frames (hitches) to this
  },

  ball: {
    radius: 0.036,           // ~7.2 cm diameter
    mass: 0.160,             // 160 g
    inertiaFactor: 0.4,      // I = k m r^2 (solid sphere)
    dragCoeff: 0.40,         // quadratic drag Cd
    swingCoeff: 0.20,        // lateral force coefficient at |swing| = 1
    swingSpeedLow: 15,       // m/s: no swing below this…
    swingSpeedHigh: 30,      // …full swing above this
    magnusSlope: 0.40,       // lift coeff CL = slope * spin parameter (r*w/v)
    magnusMaxCL: 0.25,
    spinDecayPerSec: 0.05,   // fractional air spin decay
    hitSpinRetain: 0.0,      // fraction of incoming spin kept after bat contact
  },

  surfaces: {
    pitch: {
      restitution: 0.62,     // vertical COR of the ball on the pitch (a good length at 140 km/h arrives at bail height, 10-11 m at chest height)
      friction: 0.2,         // Coulomb friction during bounce
    },
    outfield: {
      restitution: 0.40,
      friction: 0.40,
      rollingDecel: 3.5,     // m/s^2 rolling resistance on grass (+ drag): a 90 km/h ground shot stops ~55 m out, 115+ km/h races to the rope
    },
    rollVerticalSpeed: 0.7,  // m/s: below this vertical rebound, the ball rolls
    spinTurnScale: 1.6,      // >1 exaggerates spin turn (energy neutral) — game feel
    seamMaxDeg: 3.0,         // seam slider at ±1 deflects this much off the pitch
    seamRandomDeg: 0.6,      // natural random seam wobble (1 sigma)
    unevenBounce: 0,         // how much one ball's bounce off the pitch differs from the next's (1 sigma, a part of it). All of these: the good pitch; game/pitches.js lays the others
  },

  bat: {
    // Geometry (bat local frame: origin = controller grip point, +Y toward
    // handle top, +Z = hitting face normal, +X across the face).
    bladeLength: 0.67,       // longer than a real blade (0.56): the toe reaches the turf in a tall player's stance, so low balls don't sneak under it
    bladeWidth: 0.15,        // wider than a real bat (10.8 cm) so contact is easier in VR
    bladeThickness: 0.056,
    edgeRadius: 0.012,       // rounding of the blade edges (affects edge deflection)
    handleLength: 0.30,
    handleRadius: 0.017,
    gripFromHandleTop: 0.12, // where your hand (controller) sits below the handle top
    sweetSpotFromToe: 0.23,  // (as far from your hands as on the 61 cm blade: the longer one is all reach)

    // Response
    speedMultiplier: 1.25,   // amplifies controller bat speed (home swings are gentle); Settings -> Bat power
    restitutionSweet: 0.42,  // apparent COR at the sweet spot (relative restitution)
    restitutionMin: 0.24,    // COR on the face far from the sweet spot: an off-centre hit loses some power, not most of it
    restitutionEnd: 0.10,    // COR off the toe, the shoulder or the side of the blade
    restitutionBack: 0.10,   // ball hits the back of the bat
    restitutionHandle: 0.08,
    sweetSpotSigma: 0.13,    // m: Gaussian falloff of contact quality along the blade
    edgeStart: 0.62,         // fraction of half-width where edge effects begin
    edgeDeflectDeg: 15,      // extra face-normal tilt for thick edges
    thinEdgeStart: 0.85,     // across-face fraction where thin-edge behaviour starts…
    thinEdgeFull: 1.15,      // …and is total (ball centre beyond the edge)
    thinEdgeRetain: 0.72,    // thin edge: ball keeps this much of its incoming velocity
    thinEdgeSidePush: 0.16,  // …plus this much sideways deflection (fraction of speed)
    tangentialRetain: 0.70,  // fraction of tangential relative velocity kept
    cooldown: 0.15,          // s: ignore further contacts with the same bat
    faceLed: 0.75,           // 0..1: how much the bat FACE angle (not the swing path) sets the launch angle
    loftGain: 1.0,           // launch elevation per unit of face elevation
    advanceDistance: 1.6,    // m you come down the pitch while the trigger is held
    advanceSpeed: 3.6,       // m/s
    advanceStay: 0.7, advanceReturn: 1.6,   // once you have hit it down there: s you stay where you met it, then m/s you walk back to the crease
    advancePower: 0.32,      // extra bat power at full advance (x1.32), more for lofted shots
    advanceSweetShrink: 0.4, // sweet spot shrinks by this fraction at full advance (harder to time)
    // YOUR shot's power (src/physics/swingLoad.js, resolveBatContact). Exit speed off the face:
    //   exit = e x H x ball + (1 + e x H) x bat x P
    // bat: your bat's real speed into the ball x speedMultiplier; e: the bat's restitution where it
    // hit (restitutionSweet .. restitutionMin); P = loadFloor + (1 - loadFloor) x load, load 0..1 =
    // how far back and high you took the bat and how far it travelled to the ball; H = soft +
    // (1 - soft) x smoothstep(hands, bat's real speed): a bat pushed gently is held softly and
    // takes the pace off the ball (a dead bat), a swung one is firm.
    power: { loadFloor: 0.6, soft: 0.5, hands: [1.5, 10] },
    sweepLift: [0.42, 0.62], // rad: a slog sweep goes up between these (a sweep is kept down: sweepShot.js)
    creaseMoveSpeed: 1.3,    // m/s with the left thumbstick
    creaseBox: [0.9, 0.55],  // how far (x, z) the stick can move you in the crease
    velocitySource: 'auto',  // 'auto' | 'xr' | 'pose' — where controller velocity comes from
  },

  haptics: {
    contactMin: 0.25,        // intensity for a poor contact
    contactMax: 1.0,         // intensity at the sweet spot
    durationMinMs: 18,
    durationMaxMs: 70,
    edgeIntensity: 0.35,
    edgeDurationMs: 22,
    releaseIntensity: 0.3,   // bowling release
    releaseDurationMs: 25,
    uiTickIntensity: 0.08,
  },

  machine: {
    releaseHeight: 2.15,     // m — like a tall seamer's release
    releaseX: 0.42,          // + = over the wicket for a right-arm bowler (off side)
    releaseZ: -18.75,        // just behind the bowler's popping crease
    countdownSec: 1.5,       // red → amber → green; ball leaves on green
    autoFeedDelay: 2.2,      // s after a ball is dead before the next one (auto feed)
    paceMinKmh: 70,
    paceMaxKmh: 160,
    seamerBackspinRps: 10,
    spinMaxRps: 30,
  },

  bowling: {
    paceMultiplier: 2.6,     // hand speed × this = ball speed
    paceCapKmh: 150,
    paceFloorKmh: 50,
    minPaceFrac: 0.62,       // with a bowler type: no delivery leaves the hand slower than this x the bottom of its pace range
    minReleaseHandSpeed: 3.0,// m/s: slower trigger releases are treated as drops
    peakWindowMs: 250,       // pace = the fastest the hand moved in this window before release (the downswing)
    effortHandSpeed: [4.5, 14.0], // m/s of downswing -> the bottom / top of your bowler's pace range
    releaseBlend: 0.75,      // release height: this much the bowler's typical height, the rest your real hand
    seamFromAngleDeg: 1.6,   // an angled seam also nips off the pitch this much (x bowler's seam factor)
    armSwing: 0.45,             // s: bowled for you from the crease (no run-up), the arm comes over for so long before the ball goes
    neutralElevationDeg: -8, // release elevation (at peak hand speed) that maps to a good length
    neutralLength: 6.5,      // m from batter's stumps at the neutral elevation
    lengthPerDeg: 0.15,      // m of length change per degree of elevation error
    lineGain: 0.6,           // 1 = fully geometric line from your release direction
    lengthRange: [-2.5, 13.5], // early release = full (negative = full toss), late = short
    fullTossHeight: [0.35, 1.25], // m at the batter for a full toss (waist-high no-balls not allowed)
    spinnerPaceKmh: 105,     // below this, wrist action gives a spin delivery; above, a cutter
    palmDot: 0.15,           // palm toward the batter above this, back of the hand below -this
    assistStrength: 0.97,    // 0..1, how strongly the aim marker pulls deliveries (the marker is where the ball goes; a wild release
                             // moves it a hand's width, no more: at 0.8 a 15 degree arm error was 0.6 m, which read as "still physical")
    spinMultiplier: 4.0,     // wrist roll rad/s × this = ball spin rad/s
    spinDeadzone: 2.5,       // rad/s of wrist roll ignored
    swingAmount: 0.75,       // swing value when inswing/outswing is chosen
    naturalSeamDeg: 0.8,
    ballHoldOffset: [0, -0.02, -0.06], // ball position in grip space while held
    heldBallFade: [0.12, 0.2], // m from the eyes: the ball in your hand is hidden nearer than [0], fully drawn beyond [1] (as your arms are: humanoid.js)
    nonStriker: [-2.4, -19.4], // x, z where the non-striker stands while YOU bowl: wide and level with you, so
                               // backing up (1.6 m) keeps him ~58° to your right at the crease, out of the way
    // With the aim marker on, the fullest lengths are not exact (bowlingInput.js yorkerMiss): the length's
    // error (m, 1 sigma) aimed at `full` m or fuller, none from `from` m out, x `slow` at kmh[0] or slower
    // rising to x1 at kmh[1]. At 135 km/h aimed at 1.0 m: about one in eight a low full toss, one in
    // twelve over-pitched into a half-volley (REVIEW13: yorkers every ball were unplayable).
    yorkerMiss: { sigma: 0.32, full: 1.2, from: 2.6, kmh: [80, 135], slow: 0.45 },
    pickedSpinFloor: 0.7,    // a picked delivery always gets this much of its spin / cut; wrist roll adds the rest (x 0.3)

    // Run-up (see src/game/runup.js). Hold right GRIP or left TRIGGER to run.
    //   length   m from your mark to the crease     top    m/s top speed
    //   accel    m/s^2 while the button is held      commit m from the crease: inside this you are committed
    //   stand    pace factor bowling from a standstill (best run speed / top speed scales it up to x1.0)
    runUp: {
      fast:    { length: 11.0, top: 5.6, accel: 4.0, commit: 3.0, stand: 0.86 },
      medium:  { length: 8.0,  top: 4.6, accel: 4.0, commit: 3.0, stand: 0.86 },
      offspin: { length: 3.5,  top: 2.4, accel: 2.6, commit: 1.5, stand: 0.95 },
      legspin: { length: 3.0,  top: 2.2, accel: 2.4, commit: 1.5, stand: 0.95 },
      pullOutBrake: 9.0,     // m/s^2 when you let go before the commit point (you never brake past it)
      resumeWindow: 1.5,     // s after pulling out to press again and carry on; then back to your mark
      strideBrake: 12.0,     // m/s^2: the delivery stride stops you at the crease
      carrySpeed: 1.4,       // m/s: once committed you always reach the crease at least this fast
      creaseWindow: 2.5,     // s at the crease to let the ball go, or it is a dead ball
      minRun: 0.75,          // m: let go before covering this much and it was only a tap (quietly back to the mark, no "pulled out")
      menuGrace: 0.8,        // s after the pause menu closes mid run-up to find the run button again before it counts as a pull-out
      menuStickHold: 0.6,    // s: while running in, the left-stick click must be held this long to open the menu (no accidental pauses)
    },
  },

  view: {
    // Settings -> View 'behind the player': where the headset camera sits
    // relative to you (world metres: x across, y up, z along the pitch).
    behindBatting: [-0.6, 0.35, 2.1],    // behind and to the leg side of the batter
    behindBowling: [0.55, 0.4, -2.4],    // behind the bowler, over the left shoulder
    // Right stick: look around without turning your body (Settings -> Turning).
    snapTurnDeg: 30,         // per flick
    smoothTurnDegPerSec: 110, // full stick
    smoothTurnDeadzone: 0.15,
    smoothTurnEase: 0.08,    // s: how quickly the turn rate follows the stick
  },

  render: {
    ballMinAngleDeg: 0.34,   // visibility assist: ball is drawn at least this big (physics unchanged)
    crowdMax: 26000,         // spectator cards (2 triangles each, merged into 8 sector meshes); lower this if the headset struggles
    animLodDistance: 32,     // fielders farther than this skip foot IK / head tracking
  },

  xr: {
    maxFrameRate: 90,        // highest rate we will ask for (Quest 3S: 72/80/90/120); each quality level has its own (render/quality.js)
    foveation: 0.25,         // fixed foveation 0..1 (the top quality level's; the governor raises it)
    framebufferScale: 1.0,   // (fixed per session: the remembered quality level picks the next session's)
    dynamicViewport: true,   // let the governor scale the drawn viewport (XRView.requestViewportScale, where the browser has it)
    // Quality governor (render/quality.js): drop when this share of frames is late for badS; climb after climbS clean.
    governor: { dropPct: 8, badS: 0.5, climbS: 20, holdS: 2, benchmarkS: 8, topPct: 3 },     // (topPct: the faster rate is kept only with fewer late than this on the whole)
    driftWarn: 0.6,          // m your head has wandered from where play was centred (between balls): "step back to your spot",
                             // so a few steps forward per ball never add up to walking into the Quest's own boundary
  },

  field: {
    boundaryRadius: 65,      // m from the centre of the pitch
    boardsOffset: 3.2,       // the advertising boards stand this far beyond the rope (m)
    boardsHeight: 0.975,     // top of the boards (m)
    groundRadius: 80,
    fielderSpeed: 6.5,       // m/s: up to this he is quickly (fielderAccel, m/s²) …
    fielderAccel: 7.5,
    sprintSpeed: 7.6,        // … and running on he gets up to this, slowly (sprintGain, m/s²)
    sprintGain: 1.3,
    fielderReaction: 0.40,   // s
    softReaction: 0.42,      // s: … to a soft one that will stop in front of them all, …
    softSpeed: 6.0,          // … and how fast (m/s) he comes in for it from up to softNear m away: under control, not flat out …
    softNear: 12, softMore: 0.1,        // … and so much quicker for every metre more (a quick single is on)
    keeperReaction: 0.15,
    reach: 1.0,              // m: pick up radius
    upReach: 0.65,           // the keeper standing up, and his slip: m from where he is that he catches one at once …
    upGlove: 5,              // … and how fast that grows (m/s), up to full stretch (diving.js)
    catchHeightMax: 2.6,
    throwSpeed: 27,          // m/s
    pickupTime: 0.78,         // gather + wind-up before the throw leaves the hand
    stretchPickupExtra: 0.45,// s extra when the stop was a stretch/dive
    runFirst: 3.1,           // s to complete the first run, from standing
    runNext: 2.9,            // s for each additional run
    setOff: 0.42,            // s after he has hit it before an AI striker is off: he finishes the shot first …
    setOffSoft: 0.3,         // … a block or a push is soon done
    runSafetyMargin: 0.12,   // s to spare an ordinary batter wants (planRuns: a timid one more, a bold one less)
    runMisjudge: 1.3,        // s: how far out he can be about it, at the most (nearly always much less)
    diveFrom: 4.2,           // m from the crease at which a held dive launches
    diveSpeed: 7.6,          // m/s through the air…
    diveSlide: 7.0,          // …then slowing by this much a second along the ground (never below 2.5 m/s)
    batDive: 2.1,            // m the bat reaches ahead of a batter at full stretch (1.0 running)
    getUp: 1.45,             // s on the ground after a dive (lying a moment, then ~1.1 s getting up) before another run can be called
    // When you bowl (the AI bats: Fielding bowlerFields false) the captain sends square leg back to deep
    // midwicket, where the AI's lofted pulls come down (45-57 m out, 60-90 degrees to leg): the man under
    // the skier, so it is a catch (yours) rather than a four. { name: [x, z, new name] } (DECISIONS CM5).
    aiBatting: { 'square leg': [-48, -24, 'deep midwicket'] },
  },

  keeper: {
    // What the wicket-keeper can physically get a glove to as the ball reaches him.
    reach: 0.65,             // m to either side taken on his feet
    standHigh: 2.05,         // m: highest ball taken with his feet on the ground
    jumpHigh: 2.75,          // m: highest ball taken with a leap
    diveReach: 1.9,          // m to either side with a full-length dive…
    diveHigh: 1.5,           // …if the ball is no higher than this
    standBack: 5.0,          // m behind the stumps to the seamers (up at the stumps for spin: 0.75)
    breakTime: 0.3,          // s from the take to the bails coming off, standing up
    shyTime: 0.4,            // s from the take to an under-arm throw at the stumps, standing back
    shySpeed: 16,            // m/s
    shyHit: { easy: 0.35, medium: 0.5, hard: 0.65 },   // chance that throw hits
    diveRecover: 0.7,        // extra s before he can do either after a dive or a leap
  },

  ai: {
    // AI batter skill (when you bowl). Lower sigma = better timing. err: the chance (x how hard the
    // ball is, aiBatter.js misplay) that he plays it wrong: across the line, late, an edge, the gate.
    // intent: added to his aggression in choosing his shots (a better batter goes after the ball he can hit).
    // errFull: err x this against the full straight ball and the yorker (a better batter's misplays come more at a good length).
    // line: of his misplays at a good length on the stumps, the share down the wrong line (bat outside it, the
    // pad in line: LBW) rather than an edge -- a better batter covers his edge and is beaten on the inside.
    // miscue: the chance (times 0.4 + his aggression, times his profile's sigma) that a lofted drive is skied --
    // under it, up and not far: your skier or outfield catch when you bowl (aiBatter.js misplay).
    // slog (x his aggression, from aggression slogFrom): a good-length ball hit over the top; loftDrive: the base
    // chance (+ 0.9 x aggression) a half-volley is driven in the air; keepDown: the share of pulls he keeps on
    // the ground with a man back at deep midwicket (DECISIONS CM5, CM9).
    // gaps: how often he looks for the gap in your field when he hits it along the ground, and how surely he sees
    // the man back under one in the air (gaps.js; under: how much less any of them hits it up straight at that man).
    // sweep: how often he goes down and sweeps a spinner's ball on a length (x 0.4 + his aggression, x the room behind square).
    easy:   { timingSigma: 0.024, posSigma: 0.052, readFactor: 0.35, adjust: 0.45, mistakeRate: 0.2, err: 0.3, catchSkill: 0.55, line: 0.14, miscue: 0.5, flight: 0.11, premed: 0.55, slog: 0.3, keepDown: 0.0, gaps: 0.2, sweep: 0.1 },
    medium: { timingSigma: 0.018, posSigma: 0.045, readFactor: 0.55, adjust: 0.6, mistakeRate: 0.12, err: 0.12, catchSkill: 0.72, line: 0.3, miscue: 0.52, flight: 0.09, premed: 0.55, slog: 0.2, slogFrom: 0.55, loftDrive: 0.2, errFull: 1.2, keepDown: 0.7, gaps: 0.4, sweep: 0.2 },
    hard:   { timingSigma: 0.010, posSigma: 0.028, readFactor: 0.8, adjust: 0.85, mistakeRate: 0.05, err: 0.18, errFull: 0.5, intent: 0.03, catchSkill: 0.88, line: 0.36, miscue: 0.08, flight: 0.05, premed: 0.6, slog: 0.35, slogFrom: 0.3, loftDrive: 0.6, keepDown: 0.9, gaps: 0.5, sweep: 0.26 },
    // premed (per level above): the chance (x how much he expects it, x 0.5 + his aggression) that he sets up for
    // the full one before it is bowled (Y5: at easy as often as at medium -- a weaker batter still reads a bowler
    // who bowls one ball every ball; set up, he is out more often too, so easy stays easy). fullBall (aiBatter.js sawLength / premeditate / hardness): each ball
    // shorter than `len` m moves his expectation `learn` of the way to 1, each longer one toward 0; he sets up
    // once it is over `from` (fully at from + span), standing a stride out (outM m, `out` of the time) or backing
    // away to leg (awayM m); expecting it, a yorker is (1 - ready x expect) as hard to dig out; set up for it and
    // given another length, x `caught` as hard.
    fullBall: { len: 2.2, learn: 0.45, from: 0.3, span: 0.45, out: 0.5, outM: [0.55, 0.9], awayM: [0.3, 0.45], ready: 0.8, caught: 1.5, move: 0.2,
      spinOut: 0.6, spinOutM: [0.9, 1.5], acrossM: [0.25, 0.4] },   // (to the spinner: down the pitch spinOut of the time, else across to off)
    under: 0.15,
    charge: { easy: 0.35, medium: 0.28, hard: 0.22 },   // chance (scaled by aggression) of coming down the pitch to a slow ball
    reactionTime: 0.20,      // s after release before the batter commits
    bounceReaction: 0.09,    // s after the bounce before it can adjust
  },

  bowlerAI: {
    // AI bowling quality per difficulty (pace comes from the bowler type x paceScale).
    easy:   { accuracy: 0.6, variation: 0.3 },
    medium: { accuracy: 0.75, variation: 0.5 },
    hard:   { accuracy: 0.88, variation: 0.75 },
    releaseHeight: 1.98,     // spinners
    releaseHeightPace: 2.15, // seamers and quicks
    aroundX: 0.9,            // m from the middle, bowling round the wicket (over it: machine.releaseX)
  },

  // What each difficulty changes for the PLAYER.
  // Contact assist for YOUR bat (Settings -> Contact assist). The physics bat is
  // the one you see plus an invisible margin:
  //   capture  m around the blade in which a passing ball still counts as hit
  //   magnet   0..1, how far such a contact is pulled toward the sweet spot
  //   toe      m of invisible blade below the toe (low balls)
  contactAssist: {
    off:    { capture: 0,    magnet: 0,    toe: 0 },
    low:    { capture: 0.05, magnet: 0.15, toe: 0.06 },
    normal: { capture: 0.08, magnet: 0.3,  toe: 0.12 },
    high:   { capture: 0.12, magnet: 0.45, toe: 0.18 },
  },

  difficulty: {
    //         ball flight slowed    bat hit-zone   AI pace    fielders   AI batter aggression
    easy:   { timeScale: 0.70, batAssist: 1.55, paceScale: 0.88, fieldScale: 0.85, chase: 1.7, lbwAgainstPlayer: false },
    medium: { timeScale: 0.85, batAssist: 1.25, paceScale: 0.94, fieldScale: 0.95, chase: 2.0, lbwAgainstPlayer: true },
    hard:   { timeScale: 1.00, batAssist: 1.00, paceScale: 1.02, fieldScale: 1.00, chase: 2.4, lbwAgainstPlayer: true },
  },

  catching: {
    slowMo: 0.22,            // time scale during a catching chance
    leadTime: 0.75,          // s (game time) before the ball arrives that the chance starts
    handRadius: 0.24,        // m: ball centre within this of either hand = caught
    standOff: 0.42,          // m you stand behind the catch point
    // A fair chance (game/catching.js chooseCatch), or it is the fielder's own:
    minReal: 1.5,            // s (real, after the slow motion) from the cut to the take at least: find the ball, react, move your hands
    slowMin: 0.1,            // the deepest slow motion for a close one that is on you sooner (the keeper standing up)
    takeLow: 0.5,            // m: the lowest take (a crouch)...
    lowTake: 0.25,           // m: ...or, when there is no take that high, the low one down by your boots (catching.js chooseCatch: low)
    takeHigh: 0.28,          // ...the highest of a close one: m above your eyes (a skier: reachUp)
    stretch: 2.1,            // m: ...where the fielder whose place you take could have been by then, his hands this far out
    minGap: 3.0,             // m from the striker to where you stand at least (nearer, his body fills your view)...
    upGap: 1.5,              // ...for the keeper standing up, and his slip: he is that near
    // The outfield catch and the skier (game/catching.js): in the air this long or more before the take,
    // or taken beyond the inner ring, you are put there early and watch it come down.
    skyHang: 2.0,            // s from the bat to the take
    innerRing: 27.4,         // m from the middle of the pitch (30 yards)
    skyWatch: 2.2,           // s (game) of its flight you watch at least: the view cuts at its peak, or this long before the take if sooner
    skyAfterHit: 0.35,       // s: never before it has left the bat
    skyScale: 0.8,           // time scale while it comes down...
    deepAt: 0.5,             // ...and for the last this-many s (game) before the take...
    deepScale: 0.35,         // ...this
    skyGap: 2.2,             // m from the striker at least for a skier's take (you are looking up)
    reachUp: 0.55,           // m above your eyes: the highest take (overhead)
    deskUp: 0.3,             // ...and where a monitor's skier is taken: hands up in front of the face, so that the ball coming down and the hands under it are in one picture (catchLook.js)
    // Over the shoulder (catching.js shoulderStand): a skier the fielder runs back for -- C.shoulderRun m or more on
    // along its line from where he stood, in the air shoulderHang s or more -- is taken facing the way it goes,
    // turned shoulderTurn rad, up in front of your face (shoulderUp m above your eyes), shoulderOff m ahead and
    // shoulderSide m toward the shoulder it comes over.
    shoulderRun: 5,
    shoulderHang: 2.6,
    shoulderTurn: 1.45,          // (83 deg: at the cut the ball is no more than ~96 deg off the way you face -- REVIEW16 C2 / REVIEW17 C2: under 100 deg of head turn)
    shoulderUp: 0.0,
    shoulderOff: 0.45,
    shoulderSide: 0.12,
    ropeIn: 1.0,             // m inside the rope you stand at least
    ropeNear: 4,             // m: a take within this of the rope is a catch on the rope
    ropeTurn: 0.6,           // rad you stand turned side-on there (the rope in the corner of your view)
    // Your hands: one hand catches within handRadius x oneHand, two together (within twoHandSpan of each
    // other) within handRadius x twoHand; just outside (fumbleZone more: the wrist, the forearm) it pops up.
    // (medium and a match: 0.17 m one-handed -- a hand 0.17 m off the ball's line puts it down, REVIEW13 #12,
    // REVIEW14 #12 -- and 0.27 m with both hands together: two hands stay the safer take; practice's levels
    // scale both, catchPractice.js: easy 0.19 m one-handed, hard 0.14 m)
    oneHand: 0.7,
    deskHand: 0.75,          // x that for the mouse's hand on a monitor: it goes exactly where you point
    twoHand: 1.12,
    twoHandSpan: 0.34,
    fumbleZone: 0.11,        // m
    juggle: 0.75,            // s (game) to grab it again after a fumble...
    juggleNear: 0.45,        // m: ...while a hand is this near it once it starts to drop (else it is down at once)
    juggleScale: 0.6,        // the time scale while you go for it again (most of the way back to real time)
    bodyR: 0.16,             // m: a ball this near the line down from your head, chest to knees, without a hand to it,
    bodyTop: 0.22,           // m below your eyes (the top of your chest) ... comes off you: grab it again, or it is down
    jugglePop: 2.2,          // m/s up off your arm
    returnReach: 0.9,        // m from your head: a ball coming back at you in the air off your own bowling is your catch
    // The slow motion by how far you are from it: as above while it is a long way to go, a little quicker the nearer you are
    // (game/catchMove.js slowFor). near: there already -- [a skier on its way down, its last moments, a close one].
    near: { easy: [0.9, 0.42, 0.26], medium: [0.95, 0.48, 0.3], hard: [1.0, 0.55, 0.34] },
    farSky: 8, farTake: 2.5,     // m still to go that are a long way: under a skier; in its last moments, and for a close one
    // You run to it yourself (game/catchMove.js; Settings -> Run to your catches): from the fielder's own place, or as much nearer
    // as it takes for the chance to be a fair one.
    run: {
      speed: 7.0,            // m/s flat out, whichever way you look (on the game's clock: slowed with everything else)
      ease: 0.2,             // s (real) to be going that fast, and to pull up
      dead: 0.18,            // the stick, off its middle
      look: { easy: 1.0, medium: 0.8, hard: 0.65 },        // s (real) to find it in the sky before you need to be off ...
      spare: { easy: 0.45, medium: 0.32, hard: 0.2 },      // ... and s (game) in hand once you are there ...
      hands: 0.15,           // ... a close one: this ...
      eff: 0.9,              // ... at this much of your speed (nobody runs quite straight)
      most: 18,              // m: never further than this
      least: 0.6,            // m: nearer than this and you are there
      deskTurn: 1.2,         // rad/s: on a monitor the arrow keys come round after the view this fast while they are held (it follows the ball)
      deskBend: 0.6,         // rad: ... and eight ways to go are too few to find it by, whatever the level: bend this much at least
      desk: 1.15,            // m: a monitor's hand, out at arm's length till the ball is nearer
      slowest: 0.6,          // a skier with no time to spare: down to this time scale first, then you start nearer
      flat: 0.5, flatAt: 0.45,   // a flat one you have to run for: this time scale on the way, and a close one's for the last this-many s
      bend: { easy: 0.9, medium: 0.65, hard: 0 },          // rad: the stick this near the way to it goes straight there
      brake: 15,             // m/s²: ... and pulls up as you get there (0 rad: neither)
      under: 0.8,            // m from its line: you are under it
      clear: 0.75,           // m round the stumps, an umpire, a batter: you go round them
      // Full length (either trigger, or A, X, Y): off your feet for one that you will not get to on them.
      dive: {
        secs: [0.28, 0.6],   // s (game) through the air
        low: 0.6,            // m: how high a skier is as you get to it (a flat one: wherever you get to it best, between ...
        flat: [0.35, 1.7],   // ... these)
        leap: 5, carry: 0.7,       // m/s off your feet from standing, and this much of your run on top (7 m/s: 9.9)
        rope: 0.55,          // m nearer the rope than on your feet
        short: 0.45,         // m: your eyes end this far from it ...
        eyes: 0.32, floor: 0.5,    // ... this much above it, and never lower than that
        early: 1.0,          // s (game) before the ball is there: no sooner than this
        least: 0.95,         // m: nearer than this you need no dive ...
        arm: 0.55,           // ... nor for one this much further off than you can run
        down: 0.24,          // s (game) from there to the grass
        slide: 13, lies: 0.35, rise: 0.8,      // m/s² along the grass; s down; s (real) to get up
      },
    },
  },

  match: {
    overs: 5, wickets: 5, reviews: 2,   // DRS reviews per side per innings (kept when overturned or umpire's call)
    noBallChance: { easy: 0.045, medium: 0.03, hard: 0.02 },   // AI bowler oversteps (per ball) -> free hit
    overstep: 0.3,           // m your head may be past the popping crease at release before it is a no-ball
    beamerHeight: 1.15,      // m: a full toss above this at the batter is a no-ball
    thirdUmpire: 0.55,       // m: run-outs / stumpings closer than this go upstairs
    batterHeight: 1.80,      // m: the AI striker standing upright (a 1.80 m figure), and yours without a headset
    shoulderFrac: 0.82,      // shoulder height / standing height
    bouncersPerOver: 1,      // fast short-pitched balls over the shoulder allowed per over (ICC T20I 41.6); more = no-ball
  },

  audio: {
    master: 0.8,
    crowd: 0.18,
  },
};

// Shallow-merge overrides (e.g. from settings) into CONFIG sections.
export function applyConfigOverrides(overrides) {
  if (!overrides) return;
  for (const [section, values] of Object.entries(overrides)) {
    if (CONFIG[section] && typeof values === 'object') Object.assign(CONFIG[section], values);
  }
}
