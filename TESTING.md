# On-headset test checklist (Quest 3S)

About 45 minutes; what is newest is section 19. Each item says what to try and **what to report back**. Report numbers where
asked: they map straight onto constants in `src/config.js`.

Setup: open the GitHub Pages URL in the Quest Browser. Wear the wrist straps and clear 2 × 2 m. Set a
**room-scale** boundary (with a stationary boundary the headset shows your room when you step off centre).

## 1. Boot, comfort, performance (5 min)
- [ ] Press **Enter VR**. The safety screen appears; click it with the **left trigger** (laser pointer).
- [ ] Open **Settings** (left stick click → Settings…). The top line shows the frame rate and whether the controllers
      report XR velocities.
  - **Report:** frame rate (Hz) and controller velocity (`XR` or `pose`).
- [ ] Look around the stadium and play a few nets balls.
  - **Report:** any judder, stutter when the ball is released or hit, or flicker at the edges (foveation).
    Knobs: `xr.maxFrameRate`, `xr.foveation`, `xr.framebufferScale`. If the frame rate sags with the full stadium,
    set Settings → Performance yourself (it starts on *Auto*: 72 Hz, 90 between two games when 72 was held easily, and a
    step less sharpness or detail between balls when it cannot be held).
- [ ] Watch a few deliveries from the AI bowler (Run Chase). The bowler runs in, bounds and lands side-on, and the ball
      should leave his hand. Fielders walk in and crouch, chase, pick up and throw. Batters run between the wickets: bat slid
      in over the line, a low turn and off again for a second, through the line for a single.
  - **Report:** anything that looks wrong: sliding feet, arms in odd places, the ball appearing away from the hand,
    a batter given in or out who looked otherwise, or a fielder that gets stuck.

## 2. Bat calibration and feel (5 min)
- [ ] Follow the calibration prompt: stance, look at the bowler, bat hanging straight down with the face
      toward the bowler, then press **A**. Use the left stick to tilt the bat until it feels right, then press **A** to save.
  - **Report:** whether the bat lines up with your hand afterwards, and the angle you settled on (shown in degrees).
- [ ] Hold the left grip, that hand off the bat, until the arrow on the grass is full (1.2 s). You are at the crease, the bowler
      straight ahead of where you were looking.
  - **Report:** whether you end up in a sensible guard position. If not, say which way it is off.
    Knobs: `settings.guardX`, `BAT_HEAD` in `game.js`.
- [ ] Is the bat length and weight right, and is your hand at a natural point on the handle?
  - **Report:** "too long / short / hand too high / low". Knobs: `bat.gripFromHandleTop`, `bat.bladeLength`.

## 3. Nets batting: the core (10 min)
Start **Nets: Batting**. The default machine is 130 km/h, good length, middle and off. Auto-feed is on;
**X** bowls immediately.
- [ ] Watch the lights: red → amber → green, with a beep on each. The ball leaves on green.
  - **Report:** whether timing is readable, and whether the countdown is too long or too short (`machine.countdownSec`).
- [ ] Play 10 balls: some forward defensives, some straight drives, some full swings.
      After every contact the HUD (up and to your right) shows *Exit km/h · launch ° · bat m/s · sweet % · carry m*.
  - **Report:** typical **bat m/s** for a block and for a big swing, and the best exit km/h and carry you managed.
    Knobs: `bat.speedMultiplier` (also **Settings → Bat power**), `bat.restitutionSweet`.
- [ ] Does the ball ever pass through the bat when it clearly should have hit?
  - **Report:** any tunnelling, with pace and roughly where on the bat. This should never happen.
- [ ] Edges: play away from your body outside off stump.
  - **Report:** whether edges fly believably (thin edges carry behind, thick edges squirt square).
    Knobs: `bat.edgeStart`, `bat.edgeDeflectDeg`, `bat.thinEdge*`.
- [ ] Haptics: compare a sweet-spot hit with an edge.
  - **Report:** whether you can feel the difference, and whether pulses are too strong or too weak
    (`haptics.*`, **Settings → Haptics**).
- [ ] Sound: the crack should be sharp in the middle and a dull click off an edge.
- [ ] Machine settings (menu → Bowling machine…): try 150 km/h, a bouncer, a yorker, out-swing 1.0, seam ±1,
      and off-spin / leg-spin around 85 km/h.
  - **Report:** whether swing, seam and spin are visible and believable, and whether there is too much or too little
    (`ball.swingCoeff`, `surfaces.seamMaxDeg`, `surfaces.spinTurnScale`), and whether bounce height looks right
    (`surfaces.pitch.restitution`).

## 4. Bowling: your priority feature (10 min)
Start **Nets: Bowling**. The bowler page opens: pick a bowler with the laser. You are at the top of your mark
(white line on the floor); the yellow ring on the pitch is the target; move it with the left stick.
- [ ] Delivery card (low on your left): **Report** whether it is readable without squinting, whether it ever covers
      the batter or the pitch, and whether **A** / **B** step through the deliveries the right way.
- [ ] Run-up: hold the **right grip** (or left trigger) and run in; let go early (before the amber commit line) to
      pull out, press again within 1.5 s to carry on; let go inside the commit line and you should still reach the
      crease. Stand at the crease 2.5 s without bowling: "Dead ball".
  - **Report:** comfort (any sickness at 5.6 m/s for the fast run), whether the commit point is where you expect
    (`bowling.runUp.*.commit`), and the run-up speed / pace factor in the HUD after release.
- [ ] Right stick: flick left / right (30° turns), click to face forward. **Report:** comfort; try
      **Settings → R-stick turn: smooth**.
- [ ] Hold the **right trigger**, bowl a normal overarm action in your stride, and let go of the trigger at release.
      The HUD shows *km/h* and the delivery; a line in the middle says where it pitched and passed the stumps.
  - **Report:** km/h for a gentle, a normal and a flat-out action, and the hand m/s values.
    Knob: **Settings → Bowling pace ×** (`bowling.paceMultiplier`, default 2.6, capped at `paceCapKmh` 150).
- [ ] Bowl five balls aimed at a good length. **Report** the `elev °` values you see.
      Then run **Settings → Calibrate bowling release**: bowl three normal balls and the game learns your
      neutral release angle.
  - **Report:** whether length is controllable before and after calibration (`bowling.lengthPerDeg`, `assistStrength`).
- [ ] Line: aim at off stump and bowl ten balls.
  - **Report:** whether line feels too twitchy or too sticky (`bowling.lineGain`).
- [ ] Spin: roll your wrist hard at release, clockwise for off-spin and anti-clockwise for leg-spin (from behind your hand).
  - **Report:** the `roll rad/s` values, and whether spin triggers too easily or not enough
    (`bowling.spinDeadzone`, `bowling.spinMultiplier`). Check the turn direction looks right.
- [ ] Pick the out-swinger / in-swinger with **A** / **B**.
  - **Report:** whether the swing is visible.
- [ ] Turn the aim assist off (**Settings**) and try again. **Report:** whether it is playable without it.
- [ ] AI batter: on **Settings → Difficulty** easy, medium and hard, bowl a few overs.
  - **Report:** whether it leaves wide balls, defends straight ones, drives full ones, pulls short ones, edges and gets bowled
    sometimes. Say if any difficulty is too easy or too hard (`ai.easy/medium/hard`).

## 5. New batting controls (5 min)
Use **Run Chase** on *Easy* first.
- [ ] Difficulty: play an over each on easy, medium and hard.
  - **Report:** whether easy feels about 30% slower and hittable, and medium a bit slower than hard
    (`difficulty.*.timeScale`, `batAssist`, `paceScale`).
- [ ] Bat face: play the same drive with the face straight, then opened upward.
  - **Report:** whether a straight face keeps the ball on the ground and an open face lofts it (`bat.faceLed`, `loftGain`).
- [ ] Hold the **right trigger** before the ball: you stride down the pitch. Hit a few, miss one on purpose.
  - **Report:** whether the stride feels comfortable (it moves the world 1.6 m; `bat.advanceDistance`, `advanceSpeed`),
    whether hits go clearly further, and whether the keeper stumps you when you miss.
- [ ] Hold the **right grip** and sweep; swing to the off side for a reverse sweep; trigger + grip for the slog sweep.
  - **Report:** whether the right shot is recognised (the HUD names it) and the ball goes where you expect.
- [ ] Move in the crease with the **left stick** and by physically stepping.
  - **Report:** whether the world stays put when you step, and how far you can go before the Quest boundary appears.
- [ ] Bat width: the blade is 12.5 cm (real: 10.8). **Report:** easier to hit? too wide? (`bat.bladeWidth`)
- [ ] Your own hands and arms: look down on guard, then drive, defend, pull and cut slowly and look at your gloves and forearms.
  - **Report:** whether they feel like yours (an elbow somewhere yours is not, a hand turned round the handle, an arm that jumps)
    and whether an arm ever comes up in front of your eyes (`HOLD` in `src/render/arms.js`; `EYE_ROOM` in `src/render/playerBody.js`).
    Then watch the replay of a drive: the front elbow should be up beside your face.

## 6. Running, run-outs, umpires (5 min)
- [ ] Hit into a gap and press **X**. The floating prompt shows RUN / the runs so far. The batters stop after each run.
      Press **X** again for a second. Try **Y** to turn back and hold the **left trigger** to dive.
- [ ] Your partner calls: YES, NO or WAIT as soon as you have hit it, GO BACK or DIVE when a throw is beating you. Do as he
      says for a few balls, then take on a run he does not fancy.
  - **Report:** whether his call comes in time to be of use, and whether he is right often enough to be trusted.
- [ ] Hit a few hard along the ground a metre or two to the side of a fielder. He should go full length for it: some he stops,
      some he gets a hand to, some go past him.
  - **Report:** whether the dive looks right from where you stand, and whether you see in time what has come of it.
  - **Report:** whether the prompts make it clear what to press, whether you can judge a run from where the
    fielders are, and whether run-outs feel fair (`field.pickupTime`, `field.throwSpeed`).
- [ ] Watch the umpire at the bowler's end after a four, a six, a wide and a wicket.
- [ ] Get hit on the pad in front of the stumps (leave a straight one). The umpire decides; if given out, press **A**
      to review. **Report:** whether the review board is readable from the crease and how long it feels.

## 7. Bowling deliveries and fielding (10 min)
Start **Nets: Bowling**, then **Bowl an Over**.
- [ ] Pace: bowl gentle, normal and flat-out. The HUD names the delivery and speed.
- [ ] Length by release timing: let go early (full / full toss), normally, and late (short / bouncer).
  - **Report:** whether length follows your release point (`bowling.lengthRange`, `lengthPerDeg`).
- [ ] Bowler types: the bowler page before each over (or menu → **Change bowler** in the nets).
  - **Report:** km/h for a normal action with each bowler (ranges in `src/game/bowlerTypes.js`: `pace`, `paceScale`).
The rest of this section is for **Settings → Deliveries: by wrist action** (the old by-feel bowling).
- [ ] **Fast / medium, swing:** grip the ball, then turn your wrist left (seam to the slips) and right before you
      bowl. Watch the seam on the ball in your hand and the "Seam: …" prompt.
  - **Report:** whether the seam follows your wrist the right way round, whether it changes when you did not mean
    it to (dead zone 10°, full at 31°: `seamFromWrist` in `bowlerTypes.js`), whether it survives your wind-up
    (it should lock once the hand moves faster than 1.5 m/s), and whether the ball then swings the way it said.
    Also try **A** / **B**.
- [ ] **Fast / medium, cutters:** roll the wrist as you let go. Clockwise should be an off-cutter (seams in to the
      right-hander), anticlockwise a leg-cutter. Back of the hand: slower ball.
- [ ] **Off-spin:** clockwise roll = off-break; back of the hand = doosra; no roll = arm ball. An anticlockwise
      roll should *not* produce a leg-break (you get an arm ball and a note).
- [ ] **Leg-spin:** anticlockwise roll = leg-break; back of the hand = googly; clockwise = top-spinner; no roll = slider.
  - **Report:** whether the game names the delivery you meant. Back-of-the-hand detection uses the calibrated
    bat-face direction as your palm (`bowling.palmDot`), so calibrate first. Say which ones it gets wrong.
- [ ] Catching: when the batter skies one, time slows and you are moved under the ball. Reach for it.
  - **Report:** whether the move is comfortable, whether there is enough time, and whether the catch radius is fair
    (`catching.slowMo`, `leadTime`, `handRadius`).
- [ ] Throws: when a fielder picks up, press **A** (keeper) or **B** (bowler's end).
  - **Report:** whether you get run-outs and whether the prompt appears in time.
- [ ] Turned-down LBW: press **A** to review.

## 7b. The AI batters (5 min)
Bowl a few overs in **Bowl an Over** or a **Match** and watch the batter from your end.
- [ ] Stance and backlift: the bat is grounded by the back foot and comes up as you grip the ball.
- [ ] Drives, forward defence, pulls, cuts, flicks and leaves.
  - **Report:** any shot that looks stiff or wrong: a jerk at the start, arms detached from the bat, feet sliding,
    a finish that looks odd. Say which shot (the HUD names it) so the template in `SHOTS` (`src/game/aiBatter.js`)
    can be tuned.
- [ ] Bowl slow (under 100 km/h) for an over: the keeper comes up to the stumps and batters start coming down the pitch.
  - **Report:** how often they charge (`ai.charge`), whether you can get them **stumped**, and whether the third
    umpire board is readable from your end.
- [ ] Step well past the white line as you bowl: it should be called a **no-ball**, and the next ball a free hit.
  - **Report:** whether no-balls are called when you did not overstep (`match.overstep`, default 0.3 m).

## 8. Match modes and sound (5 min)
- [ ] **Run Chase** and one **Match** (toss, then 5 overs and 5 wickets each; try bowling first once).
  - **Report:** any point where the game got stuck (no ball coming, no way forward), and whether targets are
    fair on each difficulty.
- [ ] Commentary (Settings → Sound cycles all / effects only / off). There should be no captions on screen.
- [ ] The crowd: fans stand and cheer on boundaries and wickets, there's a Mexican wave now and then, oohs on a
      play-and-miss, gasps on edges and close run-outs, groans when you're out, clapping chants between balls.
  - **Report:** whether it's too loud / too busy (`src/audio/crowd.js`) and the frame rate with the full crowd
    (`render.crowdMax`, 26000).
  - **Report:** lines that are wrong for what happened, clipped, or too frequent.

## 9. Mixed reality nets (3 min)
- [ ] In VR, open the menu and choose **Switch to mixed reality nets**. If nothing happens after a second trigger
      pull, exit VR and press **Enter MR nets** on the page. **Report which one worked.**
- [ ] Point the **left** controller at the floor; a green ring and arrow follow it. Pull the trigger to drop the
      stumps. The pitch runs the way you are facing. Walk to the crease, then open **Nets: Batting**.
  - **Report:** whether the ring sits on the real floor (hit-test) and whether the stumps stay put when you move.

## 10. Contact, views, replays, keeper (10 min)
- [ ] **Contact:** Run Chase on *hard*, 12 balls with your normal swing. Count how many you hit.
  Then Settings → Contact assist *off*, *low* and *high* for 6 balls each.
  - **Report:** contact count per setting, and whether *normal* feels fair or still lets balls through
    (`contactAssist` in `src/config.js`: `capture`, `magnet`, `toe`). Also say if the bat is now too big.
- [ ] **Your own body:** after a hit, call a run in first person. You should never find yourself inside a
      helmet or a body (the runner who runs for you appears once it is clear of your head).
- [ ] **Settings → View → eyes + helmet grille:** is the grille comfortable or does it get in the way? Is it crisp?
- [ ] **Settings → View → behind the player:** bat a few balls and bowl a few.
  - **Report:** whether the camera position works (`view.behindBatting` / `behindBowling`), whether you can still
    time the ball, and whether your player copies you believably.
- [ ] **Replays:** bat and bowl a few balls each, including a leave, a single, a four, a six, a catch, a bowled
      and a run-out. With *highlights* (the default) the leave and the single get no replay; the others do: you stand a
      few metres from the batter and see the whole ball from there, slowed at the bat; a wicket, a catch or a run-out from
      one more place. Right B between balls shows the last ball again.
  - **Report:** above all, comfort: nothing in the picture should move but when you turn your head. Whether you can see
    the story without looking round for it (the ball let go, bat on ball, the catch, the stumps breaking, the six
    landing in the crowd); whether you ever stand somewhere odd (inside someone, too close to the ball); whether the **left
    (off-hand) trigger** skips it at once and does nothing else (it must not start your
    run-up), and whether any other button stops it (none should; the menu pauses it).
- [ ] **Text during the run-up:** batting in nets, a chase and a match, and bowling: from the moment the bowler sets
      off (the machine's countdown, your own run-up) until the ball reaches the batter there should be nothing in
      your view. A new bowler's name / FREE HIT should show just before, and the last result between balls.
- [ ] **Hints:** start a new Run Chase. The controller pictures should appear for the first ball and while running.
  - **Report:** are they easy to read, and is the lit button the right one on your controller?
- [ ] **Keeper and fielders:** watch the keeper take a few balls, a run-out at each end and a stumping.
  - **Report:** whether the ball ever sits somewhere odd (it should be in the gloves / right hand), and whether
    the bails come off when the glove gets there.

## 11. Bowling by feel, finding the ball, recentering (10 min)
- [ ] **Pace:** bowl with a slow, a medium and a very fast downswing for each bowler type (no button presses).
  - **Report:** the km/h you get; whether full effort reaches the top of the range (`bowling.effortHandSpeed`).
- [ ] **Line:** with no floor marker, aim at off stump, middle and leg by throwing that way.
  - **Report:** whether the ball goes where you throw it, and whether line is too twitchy (`bowling.lineGain`).
- [ ] **Bounce:** bowl a good length and then a bouncer (let go late) with the fast bowler at full pace.
  - **Report:** where the ball passes the batter (stumps / waist / chest / head) and whether you get wides for
    going over his head too often (`surfaces.pitch.restitution`, bowler `maxLength`, `match.wideHeight`).
- [ ] **Seam angle:** with the medium-pacer, turn the wrist for an away-seamer and an in-seamer.
  - **Report:** whether the movement off the pitch is visible and goes the right way.
- [ ] **Ball finder:** hit some balls in the air behind you or high. **Report:** whether the arrow, halo and
      landing ring help you find it quickly, and whether they get in the way.
- [ ] **Stick:** point your left controller somewhere and push the stick forward. You should move that way.
- [ ] **Recenter:** see section 19.
- [ ] **Stumping:** come down the pitch (trigger), miss a ball, then reach back and put the bat down behind the
      line. **Report:** whether you are given not out when the bat is down behind the line.
- [ ] **Players:** watch the umpire, non-striker and bowler for a few overs (over and round the wicket).
  - **Report:** anyone passing through anyone, poses that still snap, and how the faces and kits look up close.
- [ ] **Commentary:** the new voices (Kate and Geoff). **Report:** lines that don't match what happened.

## 12. Left-handed play (5 min; swap the words if you are right-handed: it is worth a look either way)
- [ ] On the bat calibration page press **I'm left-handed**, hold the **left** controller like the bat and calibrate.
  - **Report:** whether the bat lines up with your left hand, and whether the hints name the buttons you really press
    (**A** runs, **B** goes back, the right trigger dives, the left one takes you down the pitch).
- [ ] Bat an over. The off side is on your left; balls from a right-arm bowler come from the same side as they would to a
      right-hander in a mirror.
  - **Report:** any lettering that reads backwards (boards, big screen, shirts, bat stickers, menus), and whether depth
    feels natural (it should be exactly as good as right-handed).
- [ ] Bowl an over with your left arm (Settings → Bowling → *You bowl*).
- [ ] Bat left and bowl right (or the other way) in a match. **Report:** whether the change between innings is smooth: the
      view should come up from dark once, with no freeze.

## 13. A game worth winning (10 min)
- [ ] **Teams** (main menu): pick a side and look at the players, the crest and the kit; then play a **Match** of 2 overs.
  - **Report:** whether your side, the other side, the crowd, the boards and the commentary all agree on who is who.
- [ ] **Crease Cup:** play one group game; look at the table; leave the next game half-way (left stick → *End this game*) and press
      *Carry on*. **Report:** whether it goes on exactly where you left it (score, batters, over, pitch, light).
- [ ] If you win the cup: take it by its handles or stem and lift it. **Report:** whether your hands find it.
- [ ] **Charts** (result page, or the menu during a game): *Runs*, *Shots*, *Pitch*, *Timing*; point at an over, a part of the
      ground, a length, a column. **Report:** anything too small to read at arm's length, or that does not match what happened.

## 14. The contest: fields, pitches, spin (10 min)
- [ ] Bat in a chase: the captain moves men between balls. **Report:** whether the gaps you see (and the field map shows) are real.
- [ ] Bowl: change your field with **X** at your mark, and bowl to it. **Report:** whether the field you set makes a difference.
- [ ] Bowl spin for an over at a good length. The batter should sweep now and then. **Report:** whether a sweep looks like one.
- [ ] Settings → Match: play a ball or two on each **pitch** (green, hard, dry, slow). **Report:** whether you could tell them apart
      without being told, by eye and by what the ball does.

## 15. Evening and night (5 min)
- [ ] Settings → Match → time of day: an **evening** and a **night** game, and one **day-night** match.
  - **Report:** whether you always see the ball well; the frame rate at night; and whether you noticed the light change (you
    should not: it changes while the view is dark).
- [ ] Hit a six at night. **Report:** whether the beams, fireworks and boards are too much, or not enough.

## 16. Learning, and the ball on the body (10 min)
- [ ] After each ball you play at, the board shows a small bat, a bar from early to late and a few words. Swing early on
      purpose, then late, then off the toe. **Report:** whether what it says is what you felt.
- [ ] Leave the bat out of it and let a ball hit your pads, your thigh, and (easy level) your helmet. **Report:** whether the ball
      touches you where you see it touch, and whether the thump in the controllers is too strong. Duck one, too.
- [ ] **Challenges:** *Through the Gate*, *On the Spot*, *Safe Hands*, one of each kind. **Report:** your three scores and medals;
      whether a gold looks possible, and whether bronze is too easy.
- [ ] On a computer, with the mouse: hold the button as the bat comes down for a shot in the air; a high backlift to a short ball
      for a pull, with the pointer to the off side for a cut; **S** for a sweep. Catch a skier. **Report:** what did not do as you meant.

## 17. Feet, hands and the game on your device (10 min)
- [ ] Field a few balls' worth of a match from the bowler's end and watch the men nearest you walk in, stop, turn and run. **Report:**
      any foot that slides, any man who floats or jumps.
- [ ] Watch a pick-up and a throw close to you (hit one softly to cover or mid-off). **Report:** whether his hand is on the ball.
- [ ] Bowl an over and look down as you run in and let go; look at the replay of it too. **Report:** whether the legs feel like yours,
      and whether they are ever in the way of your view.
- [ ] Open the page once, wait for *Kept on this device*, switch the headset's wifi off and open it again. **Report:** whether it starts
      and how long that takes. Then *Install*, if the button is there, and start it from its own tile.

## 18. Bowlers who think, nets with a bowler, lessons (15 min)
- [ ] Bat ten overs or more on medium or hard and keep missing one kind of ball (a leg-break, a bouncer). **Report:** whether you
      get more of it, and whether *They think ... troubles you* on the new over's card is true.
- [ ] Nets, *A bowler*: a leg-spinner, his googly every time. After a ball press **A** for the same one again. **Report:** whether you
      can read it from the hand, and whether the ball again is the same.
- [ ] Nets, *Lessons*: the straight drive, the cut and the sweep. **Report:** in *With the bat*, whether you could keep your bat on the
      see-through one and whether the ball went where the lane is; your points on your own; whether three stars look possible.
- [ ] While you watch the stroke played: whether you stand well there, and whether the words stay up long enough.

## 19. Your place, replays, catches you run to (15 min)
- [ ] Walk to the middle of your room, look the way you want to play and hold the **Meta button** until the view resets. The crease should
      be under you and the bowler straight ahead. Do it again somewhere else, looking another way, five times or so, in the menu, between
      balls and in the middle of a ball. **Report:** any time it is not so, and whether the pitch ever takes you over your boundary.
- [ ] The same with **menu → Recenter** (count of three: look where you want the pitch to go) and with the **left grip** held.
- [ ] Walk toward the edge of your play area. **Report:** whether the line on the grass is where your boundary really is, and whether the yellow
      ring is a good place to stand.
- [ ] **Catching → Mixed**, then **High skiers** and **Three lives**: run with the left stick, eyes on the ball. **Report:** whether you find your way
      under it without looking down; too much help or too little at your level; whether 7 m/s feels right; whether the time you are given is
      too long, right or too short, far away and close to; whether you could dive when it said so.
- [ ] **Report above all** how your stomach takes the running: with *Shade while you run* (Settings → View & comfort) on and off.
- [ ] Bowl an over or two in a match at easy until one goes up. **Report:** whether it was clear at once that it was yours, and which way to go.

## What to send back
1. The numbers above: frame rate, velocity source, bat m/s, exit km/h, hand m/s, elev °, roll rad/s.
2. A "too much / too little" list for: bat power, bounce, swing, seam, spin, bowling pace, AI difficulty, fielders.
3. Anything that broke or got stuck, and what you pressed just before.
