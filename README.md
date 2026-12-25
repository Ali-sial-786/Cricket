# Crease VR

An original WebXR cricket game for **Meta Quest 3 / 3S** (Quest Browser). Bat against a
bowling machine or an AI bowler with your controller held like a bat handle, bowl overarm
to a physics-driven AI batter, and play run chases, two-innings matches of 1 to 20 overs a side and
a cup against seven other teams. It also runs in a normal desktop browser in a debug mode, so everything can be
tested without a headset.

* **Static site, no build step:** `index.html` + ES modules in `src/`; three.js r180 comes from
  cdn.jsdelivr.net through an import map.
* **Animated players:** skinned athletes (model from the Courtside project, re-rigged for IK) with helmets, pads and
  gloves. The bowler's arm passes exactly through the physics release point; fielders walk in, chase, dive, pick up
  and throw; batters run, turn and dive; umpires signal.
* **A live ground:** about 25,000 spectators who stand, bounce and do the Mexican wave, recorded crowd reactions
  (oohs, gasps, cheers, groans) and a terrace of clapping chants, drums and whistles.
* **Smart opponents:** their bowlers work out what troubles you and set you up for it, their captain changes his field to
  your score and your shots (with a powerplay in longer games), their batters look for the gaps in the field you set, and
  every side has a left-arm bowler.
* **Five pitches:** a good one, a green one that seams, a hard one that is quick and climbs, a dry one that turns more
  and more, a slow one that holds the ball up. They wear as the game goes on, and look it.
* **Day, evening and night:** a low golden sun, floodlights with four shadows a man, day-night matches and a cup final under
  the lights, with phone lights in the stands, light beams and fireworks for a six.
* **Full match rules:** bowled, caught, LBW (DRS with Snicko, Hot Spot and ball tracking, 2 reviews per side per
  innings), stumped and run out; wides, no-balls and free
  hits; a third umpire for close run-outs and stumpings (your bat grounded behind the line counts, even after
  coming down the pitch); manual running; catches you run to and take yourself;
  two-voice commentary.
* **First person throughout:** you see the game through the batter's eyes when you bat and the bowler's (or the
  catching fielder's) when you field. There are no broadcast cameras in the headset.
* **Physics** (`src/physics/`) is pure JS at a fixed 480 Hz, independent of the render rate.
  It covers gravity, quadratic drag, swing, Magnus, a spin-coupled bounce and seam movement,
  and swept bat collision that cannot tunnel. Unit tests use `node:test`.
* **All tuning numbers** live in [`src/config.js`](src/config.js).

| Mode | What you do |
|---|---|
| Nets: Batting | Bowling machine with pace (70–150 km/h), line, length, swing, seam, spin, over/around, variation, auto-feed. Red → amber → green lights and beeps cue each release. Or **a bowler**: any of seven kinds, or the attack of the side you meet next, his own mix or one ball every time, slower or quicker; **A** bowls you the same ball again. |
| Lessons | Eight strokes, from the forward defence to over the top: watch it played, slowed down with a word at each moment that matters; play it along with a see-through bat; then six balls on your own, three points each, for up to three stars. In Nets: Batting. |
| Nets: Bowling | Bowl to the AI batter from the bowler's end. Stats on dots, beaten balls and edges. |
| Run Chase | Chase a target against a rotating attack of five AI bowlers, with fielders, a keeper and two umpires. 5 overs, 5 wickets by default. |
| Bowl an Over | Defend a total off 6 balls against the AI batters with a full field. |
| Match | Coin toss (call heads or tails; the winner chooses to bat or bowl), then one innings each: 1 to 20 overs a side (Settings → Overs; 5 overs and 5 wickets by default, all ten wickets from ten overs). Level at the end: a super over. Named batters and bowlers, with a scorecard on the HUD, the big screen and the result page; and charts of the runs, the shots, where the balls pitched and your timing (*Charts*, on the result page and in the menu during a game). |
| Crease Cup | Eight teams, two groups: three group games, a semi-final and the final. Win it and the cup is yours to pick up and hold over your head. |
| Catching | Balls hit to you, and you run to them: ring catches, high skiers, steeplers, on the rope, or a mix of ten; or *Three lives*, which goes on until you have put three down. Points for how far you ran, a dive, one hand, and how many in a row; stars and your best for each. |
| Challenges | Twelve short tasks with a bronze, silver and gold medal each: five with the bat (strokes through a gate, sixes, the last over, the new ball, spin on a dust bowl), four with the ball (a mat to land it on, the tail, their openers, a web of spin) and three in the field. |
| Mixed reality nets | Passthrough. Place the stumps on your real floor; the pitch runs off into the room. |

**Difficulty** (Settings): *Easy* plays the ball in flight at 70% speed (a 140 km/h ball feels like ~100), with a
55% bigger sweet spot, slower bowlers, slower fielders and no LBW against you. *Medium* is 85% speed with a 25%
bigger sweet spot. *Hard* is real time and real size. The slow motion gives you more time, never more power: your
bat's speed is always measured in real time.

**Left-handed?** Say so once, on the calibration page or in Settings → Batting (*You bat*) and Settings → Bowling
(*You bowl*); each can be left or right on its own. The bat goes in your left hand, the off side is on your left, and
every button named below is the same button on the other controller.

**Teams** (menu → Teams): eight invented sides, each with its own players, kit, crest, supporters in the stands and
strengths. Pick the one you play for and whom you meet, or take the others as they come.

**Records** (menu → Records): your best scores, hits and bowling, and 24 milestones to reach. They are kept in this
browser on this device.

**Leave whenever you like:** a match, a chase or a cup game is kept after every ball. The green *Carry on* button in
the menu takes you back to where you left it, even after closing the page.

**The AI attack** (one bowler per over): swing (126–138 km/h: out-swinger, in-swinger, yorker), express pace
(136–150: bouncer, yorker, back of a length), seam (114–127: off-cutter, leg-cutter, slower ball), off-spin
(78–92: off-break, arm ball, doosra) and leg-spin (74–89: leg-break, googly, top-spinner, flipper). One of each
side's five bowls left-arm: a quick (134–147: across you from over the wicket, or swinging back in) or a spinner
(77–91: from round the wicket, turning away, with an arm ball).

**The field** is told on a map beside the pitch. On *Easy* it stays where it is; on *Medium* and *Hard* their captain moves
it: catchers in for the new ball and a new batter, men back on the rope later, and on *Hard* wherever you keep scoring.
In matches of two overs or more the first three tenths are the **powerplay** (a yellow **P** on the score display): only two men back.

**The pitch** (Settings → Match → Pitch: one you pick, or a surprise) is told at the toss, and it matters there: bat first
on a dry one, bowl first on a green one.

**The time of day** (Settings → Match → Time of day: day, evening, day-night, night, or a surprise). Under the lights the new
ball swings more, and later in a chase dew makes it skid on and turn less.

## Playing on Quest

1. Open the deployed URL in the Quest Browser and press **Enter VR**, or **Enter MR nets** for passthrough.
2. **Safety screen:** clear at least 2 × 2 m of swing space, then confirm. Use a **room-scale boundary**, not a
   stationary one: with a stationary boundary the headset shows your room as soon as you step away from the centre.
3. **Bat calibration** runs the first time, or from the menu. Left-handed? Press **I’m left-handed** on it first. Hold
   the **right** controller (left-handed: the left one) like a bat handle, stand in your stance and look at the bowler, letting the bat hang straight down with the
   face toward the bowler. Press **A**. Fine-tune the angle with the left thumbstick, then press **A** to save.
4. The menu has a **How to play** page with all of this in the headset.

**It stays on your headset.** The first visit puts the whole game on the device (about 10 MB; the page says when it is
done). From then on it starts from there, without the internet too, and a newer version is fetched when there is one: it is
used the next time you open the game, never in the middle of one. The commentators' lines are kept as you hear them. Where
the browser offers to install the game, the start page has an **Install the game on this device** button: it then has an icon
among your apps, and all of the commentary (another 20 MB) is fetched bit by bit as well. The Quest Browser may also show an
*Enter VR* button of its own next to the address: it does the same as the one on the page.

Below, everything is told for a right-hander. Left-handed it is all mirrored: the bat or the ball is in your left hand,
**A**/**B** and **X**/**Y** change places, and so do the sticks, triggers and grips. The hints in the headset, the *How to
play* page and the monitor's words (off side, leg side) say it your way round.

### Batting (right controller is the bat)

| Input | What it does |
|---|---|
| Swing | The **bat face angle at contact** decides ground or air: a straight/closed face keeps it down, an open face lofts it. **Power comes from your backlift and your bat speed**: the further back and higher you take the bat before the downswing, and the faster you bring it through, the harder the ball goes. A full backlift and a fast swing is the most you can hit it (six territory off the middle); a short backlift or a slow push is a controlled shot that stays in the ring; a gentle block is a dead bat that takes the pace off the ball. Off the middle of the bat you lose some power and the ball goes a bit wider, not most of it. After each hit the panel shows the exit speed, the launch angle, your **bat speed** (the middle of your bat, real m/s), your **backlift %** and how close to the middle you hit it. |
| Hold **right trigger** | Come down the pitch (about 1.6 m, three quick steps). The sweet spot shrinks, but a clean hit goes up to 32% harder and carries further. After the hit you stay there for a moment, then walk back. Miss and the keeper can stump you. |
| Hold **right grip** (side button) | Sweep: your view drops to a kneeling sweeper's height (about 0.2 s; if you are crouched already it drops only the rest of the way, and your own head still moves the view while you hold it; Settings → Sweep view drop turns it off) and your player goes down on the back knee with the front leg bent out in front, for as long as you hold it, whatever you are doing yourself. Let go and you come back up. Swing toward the leg side for a sweep, toward the off side for a **reverse sweep**: the ball goes where your bat sends it, helped into a sweeper's arc, as hard as your swing (and backlift) hit it. |
| **Trigger + grip** | Come down the pitch and slog-sweep (lofted, in front of square). |
| Get **down low yourself** | Crouch right down (your eyes at about two thirds of your standing height or lower) with the bat low across the line, or swing at the ball from down there, and it is a sweep, exactly as if you held the grip (no extra view drop). A batting crouch, a lunge, ducking under a bouncer with the bat out of the way, or crouching to ground the bat are not sweeps. |
| **Left stick**, or really stepping | Move around in your crease: stick forward = the way your left controller points. |
| **X** | Call a run. The batters stop after each run; press **X** again once they are home for another. Your partner tells you what he thinks: *YES!*, *NO!*, *WAIT…*, and *GO BACK!* or *DIVE!* with a buzz in your left hand when a throw is beating you. What you do is up to you (Settings → Batting → Partner's calls turns him off). |
| **Y** | Turn back mid-run. |
| Hold **left trigger** | Dive: as soon as the crease is within about 4 m your batter throws himself full length, bat stretched out along the ground, and slides in. He then needs a moment to get up before another run. (The trigger of your off hand, the one without the bat.) |
| Look down | You see a faint body (no head): your pads and boots show where you are standing in the crease. A stumping or run-out is judged on those feet **and** on your bat: either one grounded behind the line and you are in (Settings → Own body). |
| **A** | Review a decision that went against you — LBW, or caught off an edge — while the prompt is up. Each side has **2 reviews per innings**; a review that fails is lost, one that overturns the decision or ends on umpire's call is kept. Reviews left are on the HUD between balls. |
| — | **No-ball:** the AI bowler oversteps now and then. One run, the ball is bowled again and the next one is a **free hit** (you can only be run out). |
| **Left trigger**, once the ball is dead | **Skip to the next ball**: the rest of the result, the replay and everyone walking back are skipped. The view dims for a quarter of a second, everyone is put in place (fielders on their marks, the batters at their ends with a new batter in after a wicket, the stumps back up), and as it clears the bowler sets off from his mark (the machine starts its countdown). A new bowler or a free hit gets its card for 1 s first. Not during an appeal, a review or the third umpire, not with a menu open, and never past the end of an innings (that goes straight to its result). It takes a fresh press: a trigger still held from a dive does not skip. |
| **Left stick click** | Menu (also **Y** between balls). |
| Hold **left grip** (1.2 s, that hand off the bat) | Recenter: see *Your place in the room* below. |

### Your place in the room

* **Recenter** puts the crease (or your bowling mark) under your feet and the pitch straight ahead of where you are looking. Three
  ways: **menu → Recenter**, which counts to three while an arrow on the grass turns with you, so look where you want to
  play; **hold the left grip** until the arrow is full (let go sooner and nothing happens); or **hold the Meta button**,
  as in any app.
* **Your boundary** is shown on the grass as you get near it, and for a moment after every recenter. A **yellow ring** marks the
  spot with the most room: step into it and the crease comes with you.

### Bowling (right controller is your bowling hand)
* **Appeal yourself:** your fielders go up for the obvious shouts. When they keep quiet — the batter was hit on
  the pad, or an edge was caught (or taken by the keeper off what might have been the bat) — and the ball is
  dead, a hint shows **APPEAL · B** for 2.6 s. Press **B** and the umpire answers; if he says not out you can
  **review** it with **A** (2 per innings). Never shown during your run-up.

1. **Choose your bowler** — a page opens when you start bowling and before the first ball of every over: *Fast*,
   *Medium-fast*, *Off-spin* or *Leg-spin*. In the nets you can change any time from the menu (**Change bowler**);
   in a match only at the start of an over. **Your field** is on the same page, and at your mark **X** goes through the
   fields (*Standard, Attacking, Spread, Off side, Leg side, Spin*): the men walk there and the map beside the pitch
   shows them. Men up bring wickets and fours, men back save runs; the batter sees your field and looks for the gaps.
2. **Pick the delivery** with **A** (next) / **B** (previous). A **delivery card** low on your left while you wait at
   your mark shows your bowler and pace range, the deliveries with the picked one lit and what it does, the target
   in words ("good length · off stump") and the controls.
3. **Aim** with the **left stick**: the blue ring on the pitch is where the ball will land; your release only
   nudges it.
4. **Run in**: hold the **right grip** (or the **left trigger**). You start each ball at the top of your mark and
   accelerate toward the crease. Let go before the amber **commit line** and you pull out (press again within
   1.5 s to carry on, otherwise you go back to your mark); inside it you are committed and the run carries you to
   the crease by itself. The run always stops at the crease, and you then have 2.5 s to bowl (or it is a dead ball).
5. **Bowl**: hold the **right trigger** (the ball is in your hand), bowl overarm and let go in the delivery stride
   or at the crease. Letting go anywhere else is not a delivery ("Run in first").
6. **Skip to your next ball**: once the ball is dead, press the **left trigger** (your off hand): the result, the
   replay and the walk back are skipped and, after a quarter-second dim, you are on your mark with the ball and
   the batters and fielders are in place. That press does not start a run-up; press again to run in.

* **Pace:** how quickly you bring the ball down in the moment before you let go, spread across your bowler's pace
  range, times your run-up: a full run gives full pace; from a standstill a seamer loses about 14%, a spinner 5%.
* After each ball the score display says what you bowled, what it did off the pitch and where it went, e.g. *Out-swinger ·
  1.2° away* and *Good length (6.5 m) · 30 cm outside off*, with its speed above.
* **Bounce** comes from pace and length together: at 140 km/h a good length arrives about bail height and a ball
  pitched 10–11 m from the batter about chest height. Lengths stop at 12 m (fast), 11.5 m (medium) and 10.5 m
  (spin), and a ball that passes over the batter's head is a **wide**.

| Bowler | Pace · run-up | Deliveries (for a right-handed batter) |
|---|---|---|
| Fast | 118–152 km/h · 11 m | **Seam-up**, **out-swinger** (swings away), **in-swinger** (swings in), **off-cutter** (cuts back in), **leg-cutter** (cuts away), **slower ball** |
| Medium-fast | 100–132 km/h · 8 m | **Seam-up**, **away-seamer**, **in-seamer** (mostly off the pitch), **off-cutter**, **leg-cutter**, **slower ball** |
| Off-spin | 62–98 km/h · 3.5 m | **Off-break** (turns in), **arm ball** (straight on), **doosra** (turns away) |
| Leg-spin | 60–96 km/h · 3 m | **Leg-break** (turns away), **googly** (turns in), **top-spinner** (dips, bounces), **slider** (skids on) |

* Rolling the wrist as you let go adds a little more spin or cut to a spinner's or a cutter's delivery.
* **Settings → Deliveries: by wrist action** brings back the old "by feel" bowling: the wrist decides the delivery
  (roll = spin or cutter, back of the hand = doosra / googly / slower ball, wrist turn or A / B = swing).
  **Settings → Run-up: off** bowls from the crease with no momentum penalty.
* Stay behind the popping crease: if your head is more than 30 cm past it when you let go, it is a **no-ball** (one
  run, bowled again, and the next ball is a free hit). A full toss above the waist is a no-ball too.
* The keeper stands up to the stumps for your spinners, and batters come down the pitch to them. Beat the bat and
  they are **stumped**.

### Looking around

The **right stick** turns you (left / right) in one continuous motion, the same as turning your body: push it
further to turn faster; your figure turns with you. (Settings → **Turn with the stick**: smooth / snap 30° per
flick / off.) **Click the right stick** to face down the pitch again; the
view also faces forward by itself before each ball, on recenter and for catches.

### Fielding

* **Catches:** when a catch comes your way, time slows and you become the fielder. **Run to it with the left stick**: the way
  you push, from the way you look. An arrow low in your view shows the way and how many metres it is, a ring on the
  grass where it comes down; near enough is good enough (less so on *Hard*), and you pull up under it. Then get a hand to
  the ball, no button; both hands together are safer. Too far? When the arrow turns into **DIVE!**, press **either trigger** (or A, X or Y) and
  you go full length. Time is slowest while you have a long way to go and a little quicker the nearer you are.
  Settings → Bowling → *Run to your catches* off: you are stood where the ball comes down, as it used to be. The edges of your view darken a
  little while you run (Settings → View & comfort → *Shade while you run*).
* **Catching** (menu) is the same as a game of its own: ten points a catch, more for a long run, a dive, one hand, the rope or
  one over your shoulder; twice as much from three in a row, three times from six, four times from ten; the last ball of
  a set is **golden** and counts double. *Three lives* has no end to its balls, a golden one every five, and gives a life back for ten in a row.
  The balls get further away as you go, and as quick as you are off the mark.
* **Dives and stops:** a fielder goes full length for a ball on its way past him, along the ground or in the air. How far
  and how hard it is hit decides whether he has it, gets a hand to it or misses it. Now and then one goes through a man who
  was right behind it: look up, there may be another run in it.
* **Throws:** the fielders throw like fielders. As soon as the ball is hit the keeper runs to his stumps (from
  wherever he is) and the AI bowler to his (or whoever is free, when one of them has the ball), and a fielder backs
  up behind the end the ball is coming to. When you bowl, nobody comes to stand by your stumps: a throw to your end
  is at the stumps, with a man backing up behind them. With a run-out on, the man with the ball shies at the
  stumps (from close in, and he can miss) or throws into the gloves of whoever is over them; with nothing on, a
  safe return (on one bounce from the deep), or he waits a moment for someone to get there. When your side is
  fielding, **A** sends the throw to the keeper's end and **B** to the bowler's end.
* **Overthrows:** a throw nobody takes runs on (backing-up fielders dive to stop it) and the batters can run
  again: you with the usual buttons, the AI batters when the ball is well away. To the rope it is four overthrows
  plus the runs completed and the one in progress if they had crossed when the throw was made (Law 19.8), all to
  the batter (byes if the ball was not hit); shown as "2 + 2 overthrows", "1 + 4 overthrows". A keeper's shy at
  the stumps that misses is a live ball too. Once the ball is dead it is tossed back to the bowler and a broken
  wicket is put back up. A thrown ball never meets a bat, and a throw into the stumps can run a batter out
  (never "bowled").
* **Finding the ball:** after a hit, a yellow arrow at the edge of your view points to the ball when it's out of
  sight, a halo marks it when it's far away, and a ring shows where it will land (Settings → Ball finder).
* **Ball trail:** a hit ball draws its whole path behind it, a soft ribbon from the bat to wherever it goes, kept
  until the next ball (and drawn again in the replay). It never gets thinner than a readable line however far the
  ball goes; the finder's arrow, halo and landing ring still point to the ball itself (Settings → Trail).
* **The keeper is physical:** he moves across with the line of the ball, takes it on his feet if he can, leaps for
  a bouncer and dives for a wide one. He only ever has the ball if he actually reaches it. Standing up to the
  spinners he takes the bails off himself; standing back to the quicks he has to throw at the stumps, and can miss.
* **Byes:** a ball that beats the bat and the keeper is live. Press **X** to run; if it reaches the rope it is four
  byes (plus the wide, if it was one). Byes go down as extras, not to the batter or the bowler.
* **Reviews (DRS):** if a decision goes against your side, press **A** while "Review?" is up (2 per side per
  innings, kept when the decision is overturned or it is umpire's call). The board shows the on-field call,
  then, when the bat was involved, **Snicko** (the stump microphone's trace under the camera frames, stepped
  through by the third umpire: a sharp spike exactly as the ball passes the bat is an edge; a spike when the
  ball is nowhere near is the bat hitting the ground; the pad is a broad low bump) and **Hot Spot** (the
  infra-red picture: a bright white mark where the ball touched the bat's edge or the pad), then for an LBW
  ball tracking (pitching, impact, wickets). An inside edge on to the pad is NOT OUT (bat first). Catches
  where the edge is the question — caught behind, at slip, bat-pad — get an on-field decision first (the
  umpire can miss a faint edge, and is sometimes fooled by the bat hitting the ground); a clean catch off the
  middle of the bat is just out. Close run-outs and stumpings go to the third umpire automatically.
* Umpires signal fours, sixes, wides and wickets. Two commentators, Kate Marsden and Geoff Hollins, call the game
  (audio only, no captions; Settings → Sound).

### On-screen help, views and replays

* **Control hints:** a small picture of the controller with the button to press lit up. Each one appears the
  first time that control is needed in a game, and the running ones (RUN / GO BACK / DIVE), the throw choice and
  the review stay up for as long as you can use them. The menu's *How to play* page lists everything.
* **Settings → View:** *your eyes* (plain first person), *eyes + helmet grille* (first person from inside a
  batting helmet), or *behind the player* (third person: the camera sits behind and beside your player, who copies
  your bat, head and hands; menus and catches always switch back to your own eyes).
* **Settings → Vision… (playing without glasses):** enter the prescription from your glasses for each eye
  (sphere, cylinder, axis) and turn *Correction* on. In the headset, the middle of each eye's picture is
  pre-corrected for your eye's blur (the method of ChromaCorrect, Güzel et al. 2023: the picture whose blurred
  version is closest to the sharp one), so that the blur in your eye undoes some of it. It makes things crisper,
  not glasses-sharp: the finest detail (small text) the blur wipes out cannot come back, and to anyone else the
  picture looks over-sharpened. Tune it by eye on the chart beside the menu (*Fine tune*, *Pupil*; *Showing*
  flips with / without). It costs GPU time: lower *Area* or *Quality* if the frame rate drops. Prescription
  lens inserts remain the way to see sharply.
* **Settings → Replays** (*highlights* / *every ball* / *off*): by default the balls worth seeing again get a
  replay: every wicket and boundary, every catch held or put down, every appeal given or not, every run-out or
  stumping chance, edges anywhere, a play-and-miss within 25 cm of the stumps or 10 cm of the edge, a bouncer past
  the helmet, a lofted shot that comes down near a fielder, a hard hit stopped in the deep, overthrows, and the
  ball that wins the match or ends an innings. **In the headset** you are stood on the grass a few metres from the batter and see
  the whole ball from there: the bowler letting it go, bat on ball in slow motion, and the ball going away from you, a six
  all the way into the crowd. A wicket, a catch, a stop, a run-out or a four somebody chased has one more place, where that happened. Nothing in the
  picture moves by itself, only as you turn your head, and it comes up the way you are looking. **On a monitor** a replay is one or two whole takes, each one continuous shot from a
  fixed spot that turns gently to follow the ball. **Take 1, always**, is from the bowler's end, just behind the
  stumps on the bowling arm's side: from the last stride at real speed, 0.6 s of slow motion round the moment at
  the bat (or the stumps, the pad), and a beat after; for a boundary it follows the ball away for 1.2 s more,
  turning up to 70° and holding its direction rather than swinging after a ball hit back past it. **Take 2** only when there is something to see in it, and
  only from a short list of broadcast positions: the line of the stumps in front of the batter (bowled, lbw, a
  review), side-on at the crease with a freeze as the stumps break (run-out, stumping), the catcher three-quarter
  on and close (a catch, a drop, a stop), the fielder chasing a four to the rope (a four nobody chases: from high behind an end, the field and the
  ball's line to the rope), the people where a six comes down going up (or the whole arc from high at long-on / long-off, or from high on its side of the ground or behind an end; from
  high the ball and its trail are drawn a few pixels bigger so you can follow them). A take
  whose subject would be small, off the middle or missing is left out. About 5 s for a boundary, 3-4 s for a wicket.
  So that an over is not mostly replays: a four's second take only for the first four of an over (later fours get take 1,
  which still follows the ball away), an appeal that went to a decision always in full, and one other
  close call an over (take 1 only), reviews aside. *Every ball* gives every ball at least take 1. Between takes
  the view dips to dark and back (0.08 s); skipping skips the whole replay. After an appeal, a DRS review or the third umpire, the
  replay comes after the verdict; the result banner comes back once the replay is over. A small *REPLAY* label shows
  for the first 1.5 s. Your **off-hand trigger** (the hand without the bat or the ball: the left one) skips it at
  any moment and goes straight on to the next ball (see *Skip to the next ball* above); that press does nothing
  else; no other button stops it, and the menu only pauses it. **Right B** between balls (`X` on a monitor) shows
  the last ball again, whatever the setting.
* **The HUD panel** (beside the pitch, between balls only) shows the last ball's result, the delivery and your shot
  (exit speed, launch angle above the horizontal and where the ball went, e.g. "41° · fine leg", bat speed, how
  full the backlift was when the swing reports it, sweet spot, carry). It is cleared when the next ball starts and in a new game; during an appeal it reads *Appeal…*, then
  the umpire's call, *Third umpire…* for a run-out upstairs, then the verdict. The innings ends at the last wicket
  (5 in a 5-over chase): no ball is bowled after it, however quickly X is pressed.
* **Text while the ball is coming:** from the moment the bowler sets off (the machine's countdown; your own run-up
  when you bowl) until the ball reaches the batter, nothing floats in your view. A new bowler's name and a free hit
  are shown just before the run-up, the last ball's result between balls.
* **Settings → Contact assist** (off / low / normal / high, default normal): an invisible margin around your bat so a
  ball that would have just missed is still played (and pulled toward the middle of the bat). The bat itself is
  15 cm wide with a 67 cm blade.
* **Settings → Bat power** (×0.7–2.5, default ×1.25) multiplies your bat's real speed for the shot; the backlift and
  how firmly you swing still decide how much of it reaches the ball.

## Desktop debug mode

Open the page in any WebGL2 browser without a headset. The page starts on the menu; click a mode.

| Input | Batting | Bowling |
|---|---|---|
| Mouse move | Up lifts the bat (backlift), a fast flick down swings it. Left/right moves your hands and turns the swing plane (right = off side). | Arm angle of a virtual overarm action |
| Left button | Hold it as you swing (from well up): the ball goes in the air | Hold to grip the ball, sweep top → bottom, release near mid-screen (after running in) |
| Mouse, to a short ball | With the bat lifted the same flick pulls it. With the pointer over to the off side it cuts a ball outside off stump. Further across sends it squarer. | — |
| `W` `A` `S` `D` or arrows, a catch | — | Run to it, the way the arrow points; the picture turns to the ball by itself |
| Mouse, a catch | — | Your hand is where the pointer is: put it on the ball as it gets to you |
| `Space` or click, a catch | — | Full length for it, when it says *DIVE!* |
| `Space` / `Enter` | Next ball · call a run | — |
| `Shift` (hold) | Come down the pitch, bat and all: you meet the ball up to 1.6 m earlier, so swing sooner | — |
| `S` | Sweep (hold): down on the back knee, and the same flick of the mouse brings the bat round level, at the height of the ball, out in front of the pad. With the pointer well over to the right as you lift the bat it goes the other way: a reverse sweep. | — |
| `G` / `V` | Turn back / dive | — |
| Arrow keys | Move in the crease | Move the aim marker |
| `R` (hold) | — | Run in |
| `B` | — | Run in and bowl a clean delivery at the aim marker by itself |
| `1`–`4` | — | Bowler: fast, medium-fast, off-spin, leg-spin (also on the bowler page) |
| `Q` / `E` (+ `H`) | — | Wrist roll clockwise / anticlockwise (`H` = back of the hand) |
| `F` | — | Your field: the next one |
| `Z` / `X` | Review (`Z`) | Next / previous delivery (by feel: seam out / in) · throw to keeper / bowler's end · after the ball: appeal (`X`), review (`Z`) |
| `Esc` or `M` | Menu (click buttons with the mouse) | Menu |
| `C` / `T` | Cycle cameras (the second is your own eyes, with your arms and gloves on the bat; it goes down with you for a sweep) / toggle ball trail | |
| `Space` / `Enter` during a replay | Skip it | Skip it |
| `X` between balls | Watch the last ball again | Watch the last ball again (after the appeal window) |
| `N` once the ball is dead | Skip to the next ball (as the left trigger) | Skip to your next ball |

`window.__game` exposes the game object in the console, for example `__game.world.ball`,
`__game.settings` and `__game.actions.start('chase')`.

## Run locally

```bash
python3 -m http.server 8080     # or: npm run serve
# open http://localhost:8080
npm test                        # physics + game-logic unit tests (Node 20+)
```

WebXR needs a secure context. `localhost` counts as secure, but a headset loading your PC's LAN
IP does not, so use the GitHub Pages deploy (HTTPS) for headset testing. You can also use
`adb reverse tcp:8080 tcp:8080` and open `http://localhost:8080` on the Quest.

## Deploy to GitHub Pages

The workflow `.github/workflows/pages.yml` runs the unit tests on every push. If they pass and the push was to
the repository's **default branch**, it publishes `index.html`, `src/` and `assets/`, with what keeps the game on a visitor's
device: `sw.js`, `manifest.webmanifest` and a list of every file with its hash (`tools/site/files.mjs`).

1. In the repo on GitHub, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
2. Push to the default branch, or run the workflow from the **Actions** tab ("Test and deploy to GitHub Pages").
3. The site goes live at `https://<user>.github.io/<repo>/`. Open that URL in the Quest Browser.

`node tools/site/check.mjs` puts the site together the same way, visits it in Chromium, and checks that it is kept, starts with
every server gone, takes in a newer version, waits with it in the middle of a game, and mends a copy that is broken.

## Project layout

```
index.html            entry page, import map, desktop help overlay
sw.js                 the game kept on the device: one whole version at a time, each file checked (src/keep.js is the page's
                      side of it; manifest.webmanifest and assets/icons/ are for installing it)
src/config.js         ALL tuning constants (physics, bat, haptics, bowling, fielding, AI, XR)
src/physics/          pure JS, node-tested: math, ball (aero + bounce), bat (SDF sweep + response),
                      wicket, world (fixed step, bat providers), trajectory (prediction), bowlingMachine (solver)
src/game/             game.js (orchestrator + frame loop), batting.js / bowling.js sessions, modes.js,
                      aiBatter.js, aiBowler.js (bowler types), fielding.js (+fieldController), throwing.js
                      (where a fielder throws, accuracy, overthrows and their scoring), running.js,
                      lbw.js + lbwFlow.js (appeal, decision, review), edgeTrack.js (what the ball touched: Snicko,
                      Hot Spot), reviews.js, thirdUmpire.js, scoring.js, scorecard.js,
                      squad.js, bowlerTypes.js + bowlingInput.js (your bowlers and their deliveries),
                      fields.js (places, fields, the captain), gaps.js (what a batter makes of a field), pitches.js,
                      timeOfDay.js (when a game is, and the night air), daylight.js (when the light changes),
                      diving.js (who goes full length for it, and what comes of it), sprint.js (a fielder's run), partner.js
                      (what your partner calls),
                      teams.js (the eight sides), teamSheet.js (who is who on the field), cup.js, records.js,
                      matchSave.js (a game left half-way), season.js (what is kept between games), trophy.js,
                      replay.js (recording and replays), ceremony.js (the presentation beats and the result scene),
                      playerSpace.js (the player's space: how near a figure may come, walking or fast)
                      calibration.js, settings.js
src/render/           env (stadium), lighting (the three lights), nightShow (after dark), objects (bat/ball/stumps/machine), humanoid (skinned athlete + IK), gear (helmets, pads, gloves),
                      actors + people + anim, clips (authored animation clips), divePose (a fielder at full length), umpires, drsView (review board + ball tracking;
                      snicko / hotspot draw its screen),
                      viewModes (helmet grille, your bowling body, hiding bodies inside your head)
                      headMesh (every figure's head: a signed-distance sculpt meshed at load; the hair, six cuts,
                      is drawn on the scalp in humanoid's shader; per-player look: 19 of 24 texels in the bone texture)
src/ui/               canvas-texture panels: menus, HUD, scoreboard, field map, laser pointer
src/xr/               session.js (VR/MR, frame rate, foveation), input.js (controllers + desktop emulation), mr.js
src/audio/            sfx.js (synthesised), samples.js (recorded effects), commentary.js (two-voice engine),
                      crowd.js (crowd reactions and terrace)
assets/               athlete model, animation clips (anim/), commentary clips, recorded effects (see assets/CREDITS.md)
tools/                build_athlete.mjs (converts the Courtside athlete for this game),
                      build_clips.mjs (retargets the animation clips onto the game's 17-bone rig),
                      site/ (the list of the published files, and a check of the published site in a browser)
tests/                node:test suites
```

### Animation clips

Walking, jogging, sprinting, standing about (idle, arms folded), the fielders'
ready set (legs), the overarm throw and the celebrations are authored clips from
Quaternius' *Universal Animation Library* (CC0), retargeted offline by
`tools/build_clips.mjs` onto the 17-bone rig and stored as 30 Hz int16
quaternions (`assets/anim/clips.bin` + `clips.json`, ~65 KB):

```
node tools/build_clips.mjs <courtside>/assets/basketball/spocco/characters/sportsmate.glb <dir with node_modules/three>
```

`src/render/clips.js` samples and blends them (`applyClip`, `applyLocomotion`,
`strideAt`); the stride phase comes from distance travelled with the clips' own
stride length, so planted feet stay put. Everything IK-driven stays procedural
(the bowling action, batting, dives, the keeper's takes, catches, the pick-up),
and if the clips fail to load the old procedural poses in `anim.js` take over.

See also [TESTING.md](TESTING.md) (headset checklist), [PROGRESS.md](PROGRESS.md) and [DECISIONS.md](DECISIONS.md).
