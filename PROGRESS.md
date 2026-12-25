# Progress

_Last updated after the round you asked for from your own headset: replays that stand still, recentring that works, catches you run to._

## In your headset: replays, your place, catches (done)
- **Replays stand still.** In the headset you are put on the grass near the batter and see the whole ball from there; a wicket, a catch or
  a run-out has one more place. Nothing in the picture moves but by your own head. (They used to be three views in a few seconds,
  one of them turning after the ball.)
- **Your place in the room.** Recenter (a count of three, with an arrow on the grass), the left grip held and the Meta button held do
  one and the same thing now: the crease under you, the pitch the way you look. The edge of your play area is shown on the grass
  when you are near it, a yellow ring where there is most room.
- **You run to your catches**, in a match and in Catching practice: the left stick, full length with a trigger, slow motion that is a
  little quicker the nearer you are. Catching practice has points, a streak that multiplies them, a golden ball, *Three lives*, stars
  and your best for each drill (DECISIONS.md, RV / YP / CG, P41).
- Found on the way, and in the game since before: the second view of a replay of a ball you had bowled was nowhere, and you stood
  inside the catcher in the replay of your own catch.
- **Not tried on a real Quest from here**: whether running feels right to your stomach, and the Meta button on your own headset, are the
  first things to look at (TESTING.md, 19).

## Two more rounds (six and seven, done)
- **Round 6: bowlers who think, and somebody to teach you.** At medium and hard the other side goes by what it has seen of you,
  sets you up over two or three balls, and tells you afterwards how; nets against any of seven kinds of bowler, or the attack you
  meet next, and the same ball again as often as you like; eight batting lessons: watch the stroke, play it along with a
  see-through bat, then six balls on your own, with stars to win. The contact assist waits for the middle of the bat, and a mouse
  swing on time is no longer called early (DECISIONS.md, BM / NB / BC).
- **Round 7: in the field.** Fielders go full length for a ball on its way past them, stop it, get a hand to it or miss it, and
  are up again and throw; now and then one goes through somebody; a run takes what it takes, so there are tight ones, batters
  who turn back or dive, and run-outs; your partner calls *YES!*, *NO!*, *WAIT…*, *GO BACK!*, *DIVE!* (a setting turns him off);
  the crowd and the replays make something of a good stop. Runs and wickets per ball are where they were (DECISIONS.md, IF).

## Five rounds of overall improvement (done)
- **Round 1: something to play for.** Eight teams with their own players, kits, crests, supporters and strengths; 1 to 20
  overs a side; super overs; the Crease Cup (three group games, semi-final, final) with a trophy to pick up and lift;
  records and 24 milestones; any game left at any ball and carried on later; a result page about the whole match
  (DECISIONS.md, TM / LG / SO / CU / RC / SV / RS).
- **Round 2: smarter cricket.** The other side's captain sets and moves his field, with a powerplay and a map; you set yours
  when you bowl (X, or `F`); the computer's batter looks for the gaps and sweeps the spinners; five pitches that wear; a
  left-arm bowler in every side; chase targets to match (DECISIONS.md, CF / GP / SW / KR / CT / PT / LA). Not done:
  left-handed batters on the computer's side.
- **Round 3: the ground.** Evening games, games under the lights and day-night matches, the cup final at night; the light
  changes only in the dark; five pitches you can tell apart and that age ball by ball; at night phone lights, beams and
  fireworks; boards that say SIX, FOUR, WICKET and WINNERS; early swing and later dew under the lights; loading in half the
  time (DECISIONS.md, TD / PL / NS, P27, P28).
- **Round 4: feel and learning.** After every ball the board says what your shot was (when the bat came down, where on it the
  ball met) and in the nets what to do about it; the whole game left-handed; a ball that meets pads, body or helmet does what
  it would, for you and for the computer's batter; pull, cut and shots in the air with the mouse; twelve challenges with
  medals; catches on a monitor that you can see coming; charts of every game (DECISIONS.md, SH / LH / HB / MS / CH / CL / MC).
  And, asked for on the way: **no long frames** (the first of everything happens while the page loads, no frame does two big
  things, far less garbage), a guard for slow graphics chips on a monitor, 90 Hz between games where 72 is easy, and nothing
  that flickers or pops (P29 to P38).
- **Round 5: movement and polish.** Everybody on the ground walks, jogs, sprints, stops and turns with one stride made from his
  speed, and a foot that is down stays where it came down; fielders take the ball in their stride, hand on it, and go on into the
  throw; your own bowling figure runs in and strides through the delivery, headset and mouse; nobody is lifted off the turf by a
  pad or a finger any more. The game is kept on your device: it starts at once, plays without the internet and installs like an
  app (DECISIONS.md, GT / PU / BH5, BH6 / KD, P39).

## Done
- **Phase 1: Nets (batting core)**
  - Real-scale pitch (20.12 m, creases, 71.1 cm stumps, 7.2 cm / 160 g ball).
  - Pure-JS physics at 480 Hz: gravity, quadratic drag, swing, Magnus, spin-coupled bounce, seam.
  - Bowling machine: pace, line, length, swing, seam, off/leg spin, over/around, variation, auto-feed.
    It solves the launch so the ball pitches where you asked. Release cue: red → amber → green lights plus beeps.
  - Swept bat collision. Bat pose is lerp/slerp-interpolated across substeps and sphere-traced
    against the bat SDF, so nothing tunnels at 72/90/120 Hz.
  - Contact physics: relative restitution, sweet spot, thick and thin edges, back of bat, handle.
    Haptics are strongest on the sweet spot.
  - WebXR: `immersive-vr` + `local-floor`, highest frame rate up to 120 Hz, fixed foveation, safety screen,
    calibration saved to `localStorage`, laser menus, recenter, metric units / km/h.
  - Desktop debug mode with mouse batting and bowling, keyboard actions and multiple cameras.
- **Phase 2: Bowling**
  - Teleport to the bowling end; hold the trigger, bowl overarm, release.
  - Pace from hand speed × multiplier with a cap. Line and length come from release direction, with an aim marker assist.
  - Wrist roll gives spin; A/B pick swing; one-tap release calibration.
  - Physics-driven AI batter: leave/defend/drive/pull/cut/flick by line, length and difficulty. It can edge, miss or be bowled.
  - 6-ball overs, runs conceded and wickets.
- **Phase 3: Match**
  - Ten fielders plus the keeper (and the bowler when the AI bowls) with chase, catch, throw and automatic running. 65 m boundary.
  - Run Chase, Bowl an Over (defend a total) and Match (bat, then bowl). Result screens.
  - In-world HUD and stadium scoreboard.
- **Phase 4: Polish**
  - Synthesised audio: quality-dependent bat crack, bounce, stumps, beeps, crowd and cheers.
  - Difficulty (easy/medium/hard) and a settings menu: overs, bat angle, bat power, bowling pace,
    haptics, aim assist and marker, trail, sound.
  - MR nets: place the stumps on your real floor (hit-test, with floor-plane fallback); the pitch extends into passthrough.
- 44 unit tests (`npm test`) covering physics, machine solver, tunnelling, calibration maths,
  bowling mapping, AI batter, fielding and scoring.
- GitHub Pages workflow: tests, then deploy.

## Next (suggested after the first headset session)
1. Tune from the TESTING.md numbers: bat power, pace multiplier, neutral release angle, AI difficulty, fielders.
2. A non-striker figure, and both batters visibly running between the wickets.
3. Simplified LBW (pad collider + "would it hit the stumps" check).
4. Optional left-handed batting (mirror X).
5. A replay of the last ball from a broadcast camera.
6. Wide/no-ball umpire signals; a third-man/fine-leg rotation for left-handers.

## Visual & animation upgrade
- Articulated skinned athletes (IK hands and feet, ball-tracking heads, team kits), with a full bowling action
  (run-up, bound, braced front leg, IK arm through the release point, follow-through).
- Batting footwork and torso rotation. Fielders walk in, crouch, chase, dive, pick up, throw and celebrate;
  the keeper gathers; batters run between the wickets.
- Rebuilt stadium: tiers, roofs, pavilion, LED boards, cloud sky, skyline, floodlight halos, tone mapping.
  Shaped bat, leather ball, dust and fireworks particles.
- Desktop broadcast camera with the player's own animated body.

## Robustness pass (after an independent review of headset-only code paths)
- Menus re-placed from the fresh head pose after every rig move. Y re-summons the menu if you lose it.
- The laser now points forwards. The Quest system recenter (Meta button) triggers a game recenter (VR)
  or stump re-placement (MR).
- The game pauses when the session loses focus. The right thumbstick click opens the menu if the left controller is off.
- Exit VR restores the desktop camera. A failed session start ends the session.
- Automatic frame-rate step-down if 120 Hz can't be held.

## Gameplay overhaul (third pass)
- **Models:** the athlete from the Courtside project, re-rigged to this game's 17-bone IK skeleton, with kit
  colours, helmets, caps, pads and gloves; two LODs. Umpires at the bowler's end and square leg.
- **Difficulty:** easy / medium / hard now change ball-in-flight time scale (0.70 / 0.85 / 1), sweet-spot size,
  bowler pace, fielder speed and the chase target.
- **Bowler types:** swing, fast, seam, off-spin and leg-spin, each with its own pace range, run-up and named
  deliveries; one bowler per over.
- **Batting:** bat-face-led launch angle, wider blade, stride down the pitch (trigger), sweep / reverse sweep /
  slog sweep (grip), movement in the crease (stick or real steps), stumpings.
- **Running:** manual calls (X), one run at a time, turn back (left trigger), dive (Y), run-outs at either end.
- **Bowling:** delivery decided by the action. Hand speed = pace, release timing = length (full toss to bouncer),
  wrist roll + palm direction = off-break / leg-break / doosra / googly / cutters.
- **Fielding:** player-taken catches in slow motion by reaching for the ball; throw to the keeper (A) or the
  bowler's end (B).
- **LBW and DRS:** pad contact, the LBW law, an umpire with an error rate, one review per innings, a review board
  with pitching / impact / wickets and ball tracking (ported from Courtside).
- **Presentation:** umpire signals, two-voice commentary, recorded bat / crowd / stumps samples,
  a How to play page, floating prompts.
- **Format:** 5 overs, 5 wickets.
- 84 unit tests.

## Fourth pass
- **Batting animation:** the AI batters' swings were rebuilt: grounded stance, backlift as the bowler delivers,
  a downswing that accelerates into the ball, wrist roll, a full follow-through and a relaxed recovery. Cross-bat
  shots start from a raised bat. The body strides with the foot picked up, transfers weight, coils and opens with
  the hands, keeps a high front elbow and comes up on the back toe. Contact is still resolved by the same physics.
- **Stumpings when you bowl:** batters come down the pitch to slow bowling; beat the bat and the keeper (who stands
  up to slow bowling) takes the bails off. You could already be stumped when batting.
- **Third umpire** for close run-outs and stumpings, at both ends, in both innings.
- **Extras:** no-balls (you overstepping or bowling a waist-high full toss; the AI bowler overstepping now and
  then) and free hits, as well as wides.
- **Squads and scorecards:** two named teams; batters with their own ability (openers to tail-enders); strike
  rotation; bowling figures; milestones; card on the HUD, the big screen and the result pages.
- **Toss:** call heads or tails; bat or bowl first. The match works in either order.
- 92 unit tests.

## Fifth pass
- **Your bowler types:** fast, medium-fast, off-spin and leg-spin, each with a pace range and only their own
  deliveries. A leg-spinner cannot bowl an off-break or a doosra; an off-spinner cannot bowl a leg-break.
- **Swing and seam for the quicks:** the seam position is set by turning the wrist with the ball in the hand
  (or A / B); cutters by rolling the wrist at release; slower ball from the back of the hand. Fast bowlers swing it
  more, medium-pacers seam it more.
- New spin variations: arm ball, top-spinner, slider.
- The bowler is changed with the right stick at the start of an over; the keeper stands up to your spinners.
- 99 unit tests.

## Sixth pass
- **Bat contact:** measured with simulated swings (timing and placement error at headset frame rate): with
  ±45 ms / ±7 cm the old bat connected 57% of the time. The bat is now 14 x 61 cm, the grip a little higher, and a
  contact assist (normal: 8 cm capture, contact pulled 30% toward the sweet spot, 12 cm invisible toe) brings that
  to about 80%. The pad check (LBW) was also stealing balls from the bat; it is tighter and the bat goes first.
- **No more seeing inside your own helmet:** any figure within reach of your eyes is hidden (the runner who runs
  for you used to stand inside your head).
- **View setting:** your eyes / eyes + helmet grille / behind the player (third person, with a body that copies you
  when batting and when bowling).
- **Replays after every ball** (bowler's or batter's view, then the camera chases the hit; skippable). (Since replaced: one camera from the bowler's end, see below.)
- **Keeper and ball handling:** a bug aimed every "hold the ball" pose at the elbow pole, so held balls sat at the
  keeper's crotch; fixed. Balls are held in the right hand; throws are taken over the stumps and the bails come off
  with the glove; stumpings lunge in. Fielders no longer stand inside each other. New gloves and pads.
- **Controller hints** with the button drawn; commentary captions removed.
- **Crowd:** about 25,000 fans (cheaper to draw than the old 3,000), cheering, Mexican wave; 25 recorded crowd
  reactions and synthesised chants, drums and whistles.
- 100 unit tests.

## Seventh pass
- **Bowling by feel:** no floor marker; line from where you throw, pace from the downswing across the bowler's
  range, length from when you let go. The seam angle now moves the ball both in the air and off the pitch.
- **Bounce physics:** release height mostly from the bowler type, pitch bounce 0.62: good length at bail height,
  short balls at chest height at 140 km/h (measured); length caps per bowler; over head height = wide.
- **Ball finder** after a hit: arrow to an out-of-sight ball, halo when far, landing ring.
- **Stick** moves you the way your left controller points; **recenter** keeps the pitch's direction in your room
  (look anywhere), with *Face this way* to re-aim.
- **Stumpings** honour a grounded bat behind the line.
- **No collisions:** the umpire and non-striker stand on the far side of the bowler's run (over or round the wicket).
- **Commentary:** Courtside's latest British voices and rewritten script (1,429 clips); new calls for
  played-and-missed, round the wicket, last ball, hundreds.
- **Players:** smooth blends between poses, idle weight shifts, cleaner kits, slightly smaller heads.
- The crowd is drawn as four merged meshes (much cheaper than 25,000 instances).
- 107 unit tests.

## Eighth pass (after a recorded headset session)
- **Your batter's body** is solved from where your headset and hands really are: hips back and down, trunk leaning
  to the head, shoulders turned to the hands, feet that step to stay under you. Longer arms; both fists close round
  the handle with the wrists in line; no bare fingers poking out of gloves; the bat hangs by the leg when carried.
- **Swing mechanics from motion capture:** `tools/build_swing.mjs` measures a captured bat swing (hips coil and lead
  the shoulders, the back heel lifts and the foot pivots) into `src/render/swingProfile.js`; the AI batter's trunk
  and back foot follow those curves, scaled per shot. Arms always go to the real (physics) bat.
- **Sweep:** holding grip puts the body on the back knee, front leg bent, head over the front knee (slog sweep more upright).
- **Own body:** a faint body with no head when you look down (batting and bowling), legs and feet drawn more solidly.
- **Crease:** stumpings and run-outs are judged on your displayed feet and your bat.
- **Dive:** hold Y; launches inside 4.2 m, flight, slide with the bat grounded ahead, then a get-up delay.
- **Keeper:** tracks the line, regulation take / leap / dive from real reach limits (`CONFIG.keeper`); a miss is byes
  (run or four); a stumping needs the take; standing back he shies at the stumps. Keeper stands 5 m back to pace.
- **Byes** in the scoring (extras, not charged to batter or bowler).
- **Crease replay:** square-on slow motion whenever the wicket is broken with a batter near the line. (Since removed: the ball's own replay is shown instead.)
- **Bowling:** bowler chosen on a page before every over; deliveries picked with A/B and listed on a card with what
  each does; target marker back on; run-up per bowler type (hold right grip or left trigger; pull out early, committed
  near the crease, dead ball if you don't bowl); momentum adds pace; result line after each ball.
- **Right stick** turns your view (snap, smooth or off); click to face forward.
- **AI bowler:** separate actions for quicks and spinners, feet planted, hand exactly on the release point; corrected
  AI backlift; umpire stance and leg-bye signal.
- 126 unit tests.

## Ninth pass
- **Player models rebuilt** from the full-detail Courtside athlete (`tools/build_athlete.mjs`): life-size head,
  adult-length arms, a collared shirt with piping, yoke and a back number, real trousers, relaxed bare hands, baked
  ambient occlusion and a soft rim light. About 24–33k triangles a figure close up, 3–4k far away; still one draw call.
- **Gear rebuilt** (`src/render/gear.js`): helmet with grille and ear guards, six-panel cap, sun hat, caned pads with
  knee roll and straps, batting gloves closed round the handle with a cuff that bends with the wrist, keeper mitts.
- **Animation clips** (`tools/build_clips.mjs`, `src/render/clips.js`, `assets/anim/`): walk, jog, sprint, idle, the
  ready set, the overarm throw and the catch celebration come from Quaternius' Universal Animation Library (CC0),
  retargeted onto the 17-bone rig. Batting, the bowling action, the dive, the keeper's takes and the pick-up stay
  procedural; without the clip file the old procedural poses take over.
- **Nobody frozen after the ball is dead:** batters finish the run or trot back, a diver gets up, your runner only
  appears when you call a run, and the batters go back to their places a second after the ball is dead.
- **Own body** is much fainter, and is sized to your standing height in the headset.
- 132 unit tests.

## Tenth pass: grip, stance and footwork
Checked against broadcast footage of a classic side-on stance and drive, and a coaching diagram of the grip.
- **Grip:** each hand is placed from the bat in a real batting grip (hands together, top hand above, back of the top
  hand toward the bowler, the handle running across the fingers at an angle, thumbs down the handle); a hand may roll
  a little round the handle and the forearm takes half its turn. Wrists end up cocked ~30-40 deg instead of 55-80.
  Gloves are re-shaped to wrap that handle line (`GRIP_BETA` in `src/render/gear.js`).
- **Elbows and knees** bend about their real hinge axis (`solveTwoBone(..., flex)` in `humanoid.js`), so the skin
  creases into the bend instead of twisting sideways. Elbows hang down and in, a little out in front over the hands.
- **Stance:** hips hinged back, knees softly bent (~125 deg), trunk leaning ~30-40 deg with the head over the toes,
  arms hanging to the hands at the front thigh, bat grounded by the back foot. Your own body takes this stance however
  upright you stand (up to 18 cm lower than your head), and lines up across the pitch on your hands.
- **Feet:** always side-on (toes to point, front foot opened ~17 deg toward the bowler), about shoulder width; the
  front foot strides out as you lean into a shot while the back foot stays planted; the back foot moves first going back.
- **Drive:** the head goes out over the front knee at contact.
- Stray tennis wristband geometry removed from the athlete asset (it showed as slivers at the wrists).

## Eleventh pass: batting shots from video motion capture
The owner converted a compilation of real cricket shots into a 3D take with mimem.ai (47 s, 24 swing windows).
`tools/build_shots.mjs` finds each swing, rejects the broken ones (camera cuts, teleports, floating feet, crossed
legs), cleans the rest (canonical facing, grounded, planted feet pinned, drift removed, smoothed, knee IK) and
retargets them to the 17-bone rig: `assets/anim/shots.*` (29 KB), played by `src/render/shots.js`.
- Kept: a front-foot drive (6.15 s), a pull (38.28 s) and a sweep (45.57 s); 21 windows rejected, reasons in `shots.json`.
- The AI batter's body (feet, stride, knees, hips, trunk turn, head, weight) follows the captured drive for drives,
  forward defence (held at contact) and flicks, and the captured pull for pulls, time-warped to the plan's
  stance / top of backswing / contact / finish. The hands stay on the physics bat through the grip; contact physics is
  unchanged. Cut and back-foot defence keep the procedural body (no usable capture).
- Your sweep takes its front-knee bend and trailing back foot from the captured sweep.

## Twelfth pass: shots from the owner's coaching video, for the AI and for you
The owner sent a coaching video of one right-handed batter playing every shot, each labelled on screen, from
several static cameras. `tools/video_shots/` turns it into the batting shots (`assets/anim/shots.*`, 116 KB):
- `index.json`: the 42 camera segments (labels read off the video, camera angle per segment: front-on from behind
  the bowler, square on the off side, square on the leg side, far front-on); `extract_pose.py`: MediaPipe Pose
  Landmarker (heavy, video mode) on a crop round the batter, every frame; `prepare_takes.py`: 60 swings cut into
  takes, left/right repair (knees and feet relabelled separately, muddled frames replaced, 3D legs matched to the
  2D), canonical facing, foot contacts from the picture, scores; `build_video_shots.mjs`: hinge-correct retarget,
  root path from the planted feet (a back toe may drag), floor, leg IK, events; `selection.json`: the 14 takes
  kept (with the contact frame read off the video) and the 50 rejected, each with a reason; `sheet.py`: check
  sheets (video + skeleton over the cleaned figure).
- Kept: forward defence, back defence, straight / cover / lofted drive, back-foot punch, hook, pull, sweep,
  slog sweep, flick, reverse sweep, square cut, late cut, all from side-on cameras. No capture: leg glance (only a
  far front-on take), the unorthodox shots. The mimem.ai shots are replaced.
- The AI picks the capture from its plan (drive by aim and loft, pull or hook by the ball's height, square or late
  cut by the angle); its bat path and contact physics are unchanged.
- **Your figure** (seen looking down, from behind, on a monitor, in replays) now plays a captured shot when you
  swing at a ball: `src/render/playerShot.js` reads the shot from your bat, head and the delivery, the capture gives
  the footwork, knees, hips, trunk and weight, your head and hands stay where they really are. Replays re-play it
  with the shot as it turned out (type and real contact time).

## Replays and run-up text (after the third headset recording)

- **Every ball gets a replay**, once, after its result (and after any review's verdict): dot balls, leaves, hits,
  boundaries, wickets, run-outs, LBW reviews, the balls you bowl. Asking for the next ball before it starts no
  longer loses it.
- **One camera:** high behind the bowler's arm for the last strides, the release and the flight, then it turns and
  glides after the ball until it is dead. No cuts, no dip to black, no side-on shot; level, speed and turn rate
  bounded. A ball driven straight back past it is side-stepped and the turn is started early.
- **Skip with the off-hand (left) trigger**, at any moment; the press does nothing else. Other buttons don't stop it.
- **The black slab** before replays was an 80–100 ms stall at the replay's start (re-posing your figure); the work is
  now spread over the first frames (start frame 2–4 ms on the desktop harness).
- **Nothing in view during the run-up** when you bat (HUD panel, bowler card, FREE HIT, hints) or bowl; the new
  bowler's card and a free hit are shown just before the bowler sets off.
- **Catch chances** are never right behind the striker or over in a tenth of a second (an edge to the keeper is taken
  a little further back); coming back from a catch and back to your bowling mark, the view fades in.
- "Hitting the stumps" in the bowling result line was the line as bowled, not the outcome: now "on the stumps".

## Strokes from footage (every batting stroke rebuilt)
The strokes did not look like cricket: the bat went 9-15 cm through the batter, he turned right round, the hands were
wrong. Rebuilt from frames of real batters (YouTube) and held to it by `tests/strokes.test.js`; the decisions are
ST1-ST16 in DECISIONS.md.
- **The AI striker** (`src/render/strokes.js`): forward and back defence, push, straight / cover / lofted drive, charge,
  back-foot punch, flick, square and late cut, pull, hook, the leaves, each with its own feet, trunk and path of the
  hands. The bat round contact is the physics' own; how the AI chooses and hits, and the contact physics, are unchanged.
- **After his shot** he finishes it: he keeps leaning into a drive, sets off for a run 0.3-0.4 s after the hit instead of
  at once, gets back on guard on his own feet (he used to be spun round to walk to his mark), walks back when he has come
  down the pitch, hurries when he is beaten there, walks off only once the shot is over. The bat stays in his hand all along.
- **Your figure** (seen looking down, in replays, on a monitor) takes trunk, feet and heels from the same strokes; head,
  hands and bat stay yours. A sweep is a sweeper's kneel: back shin along the turf, front one upright.
- **On a monitor** the hands go up and round in the backlift and the finish, and the sweep key (S) swings a level bat;
  with the pointer well to the off side it is a reverse sweep. It meets the ball further in front of you than before.
  The own-eyes camera (`C`) shows your arms and gloves on the bat and goes down for a sweep.
- **On the move** (stick / arrow keys in the crease, trigger / Shift down the pitch): bat and figure go along on a
  monitor too, on real steps; for a slog-sweep he kneels only when he gets there; after a hit you stay 0.7 s where you
  met it, then are walked back.
- Also: the waiting stance (back knee over its toes), the bat's way back to guard round the front knee, the dive for the
  crease (fist round the handle, no backward knee), catching practice's striker (drives and heaves instead of a pull).
- Measuring: `node tools/strokes/audit.mjs` (the strokes) and `after.mjs run|off|dot` (what follows); pictures:
  `strokes.mjs` and `ownStrokes.mjs` (tools/harness/scenarios).
- Not used any more, left in place: `src/render/coverDrive.js`, `src/render/swingProfile.js`, `tools/build_swing.mjs`,
  the captures `assets/anim/shots.*` (still loaded).

## Hands and grip (every stroke, everybody who bats)
Your picture of the mouse's leg-side shot was right: nobody holds a bat like that. Both hands were on the wrong side of the
handle, the wrists bent further than wrists go and the front elbow hung under his hands across his chest, in every stroke and
on every figure. Worked out afresh from photographs of real batters; decisions ST17-ST22 (and ST6) in DECISIONS.md.
- **The hold** (`src/render/arms.js`): both V's down the back of the handle, the bottom hand loose; wrists, forearms and
  shoulders go as far as a person's do, arms keep out of the ribs and the helmet, elbows never jump.
- **The front elbow leads a straight bat**, up beside his face; in pulls, hooks and cuts both arms go out straight. All
  fifteen strokes, the stance and the way back to guard were refitted for it: chest more open, hands well out in front.
- **On a monitor** hands and body go to the ball together (forward to a full one, back to a short one), the hands go out
  after the ball and up into a finish, the bat slows down like a bat, the feet stay where the stroke put them; the sweeps
  have paths of their own.
- **Your own figure in the headset** sits right under your eyes and has a batter's arms round your bat; through your own eyes
  the front elbow stays out of your face.
- `tests/grip.test.js` holds all of it to this. Measuring: `node tools/strokes/arms.mjs [names]`; after changing a stroke's
  table `node tools/strokes/elbows.mjs --write`; the mouse's paths are fitted by `tools/strokes/mouse.mjs`.
- Not tried on a real headset yet: whether the arms feel like your own there is the first thing to look at (TESTING.md).

## Running between the wickets
Decisions ST23-ST24 in DECISIONS.md; `tests/runners.test.js`.
- The batters slide the bat in over the line, turn low and push off again for the next run; with no other to come they run
  through and pull up; yours to call, they wait for it down on the bat; sent back, they turn out on the pitch. They used to
  stop dead at the line, spin on the spot and never ground the bat.
- Nobody's run got shorter or longer: runs and run-outs are worked out as before, and the drawn bat crosses the line when the
  game says so.
- Pictures: `RUNS=2 node tools/harness/run.mjs tools/harness/scenarios/runs.mjs <out>`.

## Frame rate (your own body, stutters)
Measured, not guessed, but on a computer: nobody has timed it on a headset yet. Decisions P21-P26 in DECISIONS.md.
- **Your own body** (looking down at your bat, pads and feet) was the dearest thing in the picture just when you bat: the
  headset's graphics chip worked through up to four whole pictures' worth of its pixels an eye, most of them thrown away.
  Now 0.05-0.26 of a picture, in a program less than half as long (`src/render/ownBody.js`). It looks the same.
- **Stutters**: the first ball, the first result, the ball leaving your hand, a replay about to start and new lettering on
  the boards each took one long frame. The work is done while loading or spread over many frames.
- **The processor's share**: the new arms had made an ordinary frame a fifth dearer. They are worked out for about a third of
  that now, the search for everybody's lowest point for a quarter, and a frame costs what it did before the hands-and-grip
  round (within 2 %, over eight passages). Your arms are stiller for it too: with the bat held still they do not move at all.
- **Found on the way**: every player's boots were inside out, a cocked wrist stuck out through its glove, and your bent
  elbows were torn in the headset. Put right.
- Checking: `tests/seen.test.js`, `tests/oneFont.test.js`, `tests/rehearse.test.js`, `tests/arms.test.js`; costs against another tree:
  `BASE_ROOT=<tree> node tools/harness/scenarios/cost.mjs <out>` (one run says little: a machine's own ups and downs are bigger
  than what is looked for; `RUNS=3` or more, and its min-of-runs lines).

## Bowling with your own hand
Decisions BH1-BH4 in DECISIONS.md; `tests/bowlingHand.test.js`, driven by the scripted bowler of `tests/bowlingTracks.js`.
- Your hand round the ball is now your player's own hand, with a seam grip, on an arm and shoulder that follow the
  action; it was a stand-in made of tubes. The ball lies in the fingers where the game lets go of it.
- In the headset the ball ran up to 8 cm ahead of the hand during the run-up: put right.
- Bowling, batting and running you are the same person now.
- Not done: your bowling figure still runs through the release (its legs have no delivery stride of their own); you see
  it only from behind and in replays.

## Known issues / not verified
- **Not tested on a real headset.** All XR paths ran only under Meta's IWER emulator in headless Chromium
  (no pose velocities, haptics, hit-test or passthrough there). Haptics, `updateTargetFrameRate`, pose velocities
  and MR hit-test are coded defensively but unverified.
- The uncalibrated default bat orientation is a guess about the Quest grip-space axes. Calibrate on first use
  (the game prompts you).
- Headless checks covered: all modes, running and run-outs, umpire signals, slow-motion catch, LBW appeal and both
  kinds of review, sweep, stride, stumping (both sides), the third umpire, no-ball and free hit, the toss,
  bowling first, crease movement, the emulated VR and MR flows, and frame strips of every AI batting shot,
  view modes, replays (desktop and emulated headset), keeper holding / taking throws, hints, the crowd.
- Not checkable without a headset: how the contact assist *feels*, replay comfort, the behind-the-player view's
  feel, helmet grille comfort in stereo, crowd audio balance, frame rate with 25,000 spectators. **Not** checkable without
  a headset: palm / back-of-hand detection for doosra and googly, whether the wrist turn for swing feels natural
  and stays put through a real wind-up (it works under the emulator), the feel of the stride and of catching, the
  in-VR switch to mixed reality, commentary timing by ear.
- The eighth pass was checked with headless renders and scripted balls only (desktop input, software GL): the
  body solver, grip, sweep, dive, keeper takes / leaps / misses, byes, a stumping and its crease replay, the bowling
  card, bowler page and run-up. **Not** seen in a headset: how the see-through body and stepping feet feel, run-up
  comfort and the feel of releasing on the run, snap / smooth turning, readability of the delivery card.
- The ninth pass (models, gear, clips, the dead-ball fix) was checked with headless renders and scripted balls only;
  frame rate with the heavier close-up figures has not been measured on a Quest.
- No free cricket-specific animation or model could be downloaded (paid marketplaces, or free packs behind a login);
  the clips used are general athletic motion.
- Trousers are roomy at the thigh, a thin gap shows between shirt and trousers when a man bends far forward, and trouser
  stripes and the shirt yoke disappear on distant figures.
- Grip/stance pass: compared with the reference in headless renders only. A VR player who stands tall with the hands
  high will still show bent elbows.
- Strokes from footage: the references were still frames (the videos themselves could not be played there), so the timing
  within a stroke is judged by eye. Your own bat is where your controller is: hold it inside your body and the figure's
  bat is there too.
- A batter's dive for the line is still a slide along the turf, as before. Fielders do not dive to stop a ball along the ground.
- Running to a catch, the shade round the edges of the view and the recentring were tried in the emulated headset only.
- Your own bowling figure's front foot lands about 30 cm behind the line, and with the run-up switched off it bowls standing.
- Installing the game and starting it without the internet were tried in a desktop Chromium, not on a Quest.
- You can bat left-handed; the computer's sides have no left-handed batters.
- Desktop bowling with the mouse is awkward by nature. Use **B** (auto-bowl at the marker) for quick tests.
- Headless test renders run at about 20 fps (software GL), so in-browser timings were checked with
  frame-synchronised scripts, not by feel.
