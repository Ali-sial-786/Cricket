# Gate scenarios

Run from the repo root (or a worktree). Every scenario runs through `tools/harness/run.mjs` (one browser,
software GL). `GAME_ROOT=<tree>` tests another tree with this harness. All but `xr.mjs`'s session start run on
stepped frames (simulated time), so a busy machine changes how long they take, not what they do.

## The merge gate

    tools/harness/scenarios/gate.sh [outDir]
    BASE_ROOT=<base tree> tools/harness/scenarios/gate.sh [outDir]      # + the cost compare

npm test, smoke, scenes, xr and (with `BASE_ROOT`) the cost compare, then a summary:

    tests: # pass 521 # fail 0 (PASS)
    SMOKE: errlines=0 ok=3/3            (+ the three mode lines)
    SCENES: errlines=0 end=result scenes=intro,toss,...
    XR: errors=0 presenting=true inXR=true views=2 input=2 vision=true
    COSTDELTA: draws <d> upd <d> ms rend <d> ms rendS <d> ms (min-of-runs means; ...)   (+ table rows)
    GATE: PASS | FAIL

Exit 0 when tests pass, `SMOKE` is `errlines=0 ok=3/3`, `SCENES` is `errlines=0 end=result` and XR has no errors and is in VR. The cost compare is
reported, not judged. env: `RUNS` (cost runs per side, default 2), `GPU=1` (the GPU compare too, ~5 min),
`SKIP_TESTS=1`. About 12 min with `BASE_ROOT` on a quiet machine (tests 1.7, smoke 3, xr 1.3, cost 2x2x2.3).
`BASE_ROOT` is any tree with `index.html`, `src`, `assets` (three.js is taken from this repo's
`node_modules` when the base has none), e.g. `git archive main index.html src assets | tar -x -C /tmp/base`.

## scenes.mjs

    [XR=1] [HAND=left] [TIME=night] node tools/harness/run.mjs tools/harness/scenarios/scenes.mjs <out>

A match of a few balls a side from its title card to the result page, with the toss, the walk-ins, the replays and the change of
innings all switched on: no page error on the way, and it gets to the end. The other scenarios start in the middle of the pitch.

## coverDrive.mjs

    node tools/harness/run.mjs tools/harness/scenarios/coverDrive.mjs <out>
    GAME_ROOT=<checkpoint tree> node tools/harness/run.mjs tools/harness/scenarios/coverDrive.mjs <before>
    node --test tests/aiStriker.test.js

Compare the AI cover drive from the side and the bowler's end. The batter and ball use the game's
physics and views. Other players stay still for a clean comparison. A 125 km/h machine delivery
(length 3.55 m, line 0.25 m, seed 11) reaches the bat at 0.515 s. The scenario checks the shot and
hit, logs the outgoing velocity and draw count, and saves seven pairs of pictures. Each filename
gives the sample number plus 1000 at 120 Hz. Compare `side1052.jpg` for the stride, `front1062.jpg`
for impact and `side1110.jpg` for the finish. Set `SEQUENCE=side` for 60 fps from preparation to
recovery or `SEQUENCE=front` for 120 fps around contact. These are capture rates on a simulated clock.

Watch the plant before contact, the eyes staying down and the hands extending before the bat
finishes high beside the face. References for those cues include [Sikana's cover drive lesson](https://www.sikana.tv/en/sport/cricket/cover-drive),
the YouTube footage in [UCF101](https://www.crcv.ucf.edu/data/UCF101.php)
(`CricketShot_g22_c02` and `CricketShot_g22_c05`, around 4 s) and the gameplay trailers for
[Cricket 22](https://store.steampowered.com/app/1701380/Cricket_22/) and
[Cricket 24](https://store.steampowered.com/app/2358260/Cricket_24/).

## strokes.mjs

    STROKES=pull,hook CASE=0 AT=-0.16,0,0.32 VIEWS=side,front node tools/harness/run.mjs tools/harness/scenarios/strokes.mjs <out>

Every stroke of the AI striker as a strip of pictures, one file a delivery (`<stroke>_<case>.jpg`): real deliveries
that bring it out (`tools/strokes/cases.json`, found by `tools/strokes/find.mjs`), the game's physics and views, the time
from contact on each picture. `VIEWS`: `side`, `front`, `back`, and `hands` / `grip` close up on the gloves. `SIZE=460x460`
for a bigger picture. No variable set: all of them, case 0.

    node tools/strokes/audit.mjs [pull,hook] [-v]

measures the same deliveries without a browser: how deep the bat goes into his body, which way hips and chest face, the
fastest any joint, the bat, the head and a planted foot move in a frame, and the gloves on the handle.

    node tools/strokes/after.mjs [run|off|dot] [pull,hook]

goes on from contact into what follows: he sets off for a `run`, is out and walks `off`, or there is no run (`dot`: back on
guard, standing up between balls, into his stance for the next one). How deep the bat goes into his body, how far it is from
his right hand, and the fastest his joints, bat, head and hips move in a frame.

    node tools/strokes/arms.mjs [names]

measures the arms of any stroke (`ai:pull`, `track:pull`, `mouse:leg`, `button:sweep`; none given: all of them) frame by frame:
where each hand lies round the handle, how far wrist, forearm and upper arm are turned, where the elbows are. How it should be:
DECISIONS.md, ST17-ST19. After changing a stroke's table (`src/render/strokes.js`), `node tools/strokes/elbows.mjs --write` works out
its elbows again; `tools/strokes/mouse.mjs` fits the paths of the mouse's hands (`src/xr/input.js`).

## runs.mjs

    RUNS=2 TURN=-0.4,-0.15,0,0.1,0.25,0.55 VIEWS=side,leg SIZE=420x340 node tools/harness/run.mjs tools/harness/scenarios/runs.mjs <out>

The batters running between the wickets as a strip of pictures (`runs<n>....jpg`): `RUNS` of them called one after the other,
at the times in `AT` (s from the call) or `TURN` (s from the end of the first run). `AGAIN=1`: they only know that there may be
another (yours to call), `0`: that there is none. `WAIT=0.5`: called again that long after they are in, `BACK=1.2`: sent back
that long after the call, `FOUR=1.2`: the ball over the rope by then. `VIEWS`: `side`, `leg`, `front`, `far` (the bowler's end),
`wide` (the whole pitch). What they do and when: `src/render/runMotion.js`; `tests/runners.test.js` measures it.

## ownStrokes.mjs

    TRACKS=pull,coach:sweep,mouse:leg,button:sweep AT=1.0,1.2,1.5 VIEWS=side,front SIZE=300x340 node tools/harness/run.mjs tools/harness/scenarios/ownStrokes.mjs <out>

The same strips of your own figure (what replays, the view from behind and a monitor show), one file a track, driven by scripted
players: a shot of `tests/battingTracks.js` by its name (none given: all of them); `coach:<stroke>`, the coaching video's batter as if
he wore the headset (his tracked ears and wrists: noisy, and his hands often nearer his body than a real player's); `mouse:<swing>`, a
flick of the mouse on a monitor (`straight`, `off`, `leg`, `block`, `slow`; `_short` after it for a short ball, `_sweep` with the sweep
key held; `reverse_sweep`); `button:<sweep>`, a player who stays standing with the sweep button held (`still`, `sweep`, `slog_sweep`,
`reverse_sweep`). `+out`, `+side` or `+legside` after any of them: the same while the game takes you down the pitch and back, or
across the crease (`pull+out`). They are made in `tools/strokes/own.mjs`. `AT`: seconds into the track (`coach:`, from contact); `VIEWS` as above.

## smoke.mjs

    node tools/harness/run.mjs tools/harness/scenarios/smoke.mjs <out>

Three modes, 3 balls each: `chase` (you bat against the AI bowler; the desktop bat is driven by a controller
timed to the ball's predicted arrival: lifted while it comes, through the vertical as it arrives), `over`
(you bowl an over to the AI batter) and `bowlnets` (nets, you bowl); bowling uses the desktop auto run-up and
auto bowl (key B: `autoRun` / `autoBowl`). Per ball: ask for the next ball every simulated second
(`BattingSession.requestNext`; bowling: the X button's cut of the wait in `settle`, then B at the mark) until
`session.state === 'live'` (40 s: `NOT-LIVE`), then play until it is not live (60 s: `STUCK`).

    {"mode":"chase","log":["1:live@397:settle:-:hit", ...],"ok":true}
    SMOKE: errlines=0 ok=3/3

Token `<i>:live@<frames>:<state after>:<shot>:<hit>`: frames from the first ask to live; the AI batter's shot
type when you bowl (else `-`); `hit` if the bat touched the ball. A mode is ok when every ball went live and
ended, no page error came in it, and (chase) the bat hit at least 2 of 3. env: `MODES`, `BALLS` (3), `SEED`
(a seeded run), `DRAW_EVERY` (6: the game updates every frame, every 6th is drawn; 1 draws all, ~4x slower).

## xr.mjs

    XR=1 node tools/harness/run.mjs tools/harness/scenarios/xr.mjs <out>

IWER (Meta Quest 3, stereo). Forces the graphics level (`perf.force`, `QUALITY`, default low), enters VR with
`game.requestXR('vr')` (real time until the session presents), then steps XR frames on a simulated clock
(IWER stamps frames with `performance.now()`, which is put on the stepped clock). Passes the safety and
calibration screens, plays a chase (`PLAY_S` simulated s, default 8), turns on vision correction as Settings
does (`settings.vision`, `applyVision`; sphere `RX` in each eye, default -2, cylinder in the right) and plays on.

    session {"presenting":true,"inXR":true,"views":2,"inputSources":2,"handedness":"left,right","gameInput":{...},"rt":"960x540","fov":90,...}
    play {"frames":576,"states":"idle>runup>live>settle>idle","balls":1,"inXR":true,"fps":72}
    on {"active":true,"info":{"R":172,"views":2,"live":true,"eyes":[...]},"fps":72,"play":{...}}
    errors 0 []
    XR: errors=0 presenting=true inXR=true views=2 input=2 vision=true

Pictures `xr_stereo.png`, `xr_vision.png` (the emulator's canvas: both eyes). `vision=true` needs it active,
drawing 2 views and a kernel with taps in both eyes. The emulated eye buffer is the canvas (960x540, 480x540
an eye) with IWER's 90 degree vertical fov, not the headset's.

## cost.mjs

    node tools/harness/run.mjs tools/harness/scenarios/cost.mjs <out>            # one run
    BASE_ROOT=<tree> RUNS=3 node tools/harness/scenarios/cost.mjs <out>          # compare, interleaved
    RUNS=3 node tools/harness/scenarios/cost.mjs <out>                           # this tree N times (noise)

A deterministic passage: quality forced (`QUALITY`, high), every random choice seeded (`__seed`: Math.random,
`game.rng` -- AI bowler, AI batter, fielders -- and the physics rng), the stepped clock on a fixed base, no
audio, a chase started directly, the smoke controller batting. `WARM` (300) frames, then `FRAMES` (960) in a
cycle of four: mono timed, mono counted (every WebGL call counted by wrappers on the context, never on a timed
frame), stereo timed (an ArrayCamera of two eyes side by side, as three draws an XR frame), stereo counted.
The page is cross-origin isolated (a 5 us clock). A per-frame digest of ball position, score and state proves
the repeat: two runs of a build print the same digest (compare prints `deterministic: ... same digest`).

    COST {"m":{"upd":{n,med,mean,tmean,p25,p75,max},"rend":...,"rendS":...,"draws":...,"drawsS":...,"calls":...,
          "programs":...,"textures":...,"uniforms":...,"buffers":...,"gl":...,"glS":...},"digest":"b91aedc8",
          "timeline":"0:idle 171:runup 337:live ...","clockRes":0.005,...}

`upd` = CPU ms of `game.frame()`, `rend` = CPU ms of the draw (mono), `rendS` = stereo; `tmean` = 10%-trimmed
mean; `per` = the per-frame times. Compare prints a table (base, build, delta, delta%, run-to-run spread of each
side) and `COSTDELTA: ...`. Because the passage repeats frame for frame, the CPU deltas use the min-of-runs
mean: for each frame the fastest of that side's runs, averaged (what other loads on the machine added to one
run drops out). Counts are exact (spread 0). Noise measured with a build against an identical base tree,
RUNS=3, on the shared machine at load average 5-6 on 4 CPUs: min-of-runs deltas -0.035 (frame), +0.041 (mono
draw), -0.011 ms (stereo draw); p25 deltas +0.010 / +0.043 / +0.015 ms; trimmed means move 0.07-0.12 ms and
plain means more. So ~0.05 ms is resolvable with RUNS=3 on a busy machine; read a smaller change as noise.
A run is ~2.5 min (RUNS=3 compare: ~15 min).

## gpu.mjs

    node tools/harness/run.mjs tools/harness/scenarios/gpu.mjs <out>
    BASE_ROOT=<tree> RUNS=3 node tools/harness/scenarios/gpu.mjs <out>

A GPU-cost proxy in software GL: the wall time of a draw plus a 1-pixel `readPixels` (SwiftShader's
rasterising inside the time), median of `N` (15) draws, of four fixed views (`crease` down the pitch from the
batter's eye, `pitch` looking down, `sky` looking up, `stands` side-on) in a Quest-eye-shaped 774x828 canvas
(vertical fov `FOV`, 96), with the whole scene and with each group hidden in turn (`crowd`, `stadium` -- the
bowl, roofs, screens: the stadium's tree but crowd, sky and boards --, `sky`, `boards` -- the LED boards --,
`players` -- every figure); variants are drawn in turn, draw by draw. Output `GPU {...}` and a table of ms per
view and variant with what each group costs. Compare as for cost. Noise: 5-8% of a view's time between runs on
a shared machine; what a group costs within one run is steadier. env: `N`, `QUALITY`, `FOV`, `VIEWS`, `GROUPS`.

## pictures.mjs

    node tools/harness/run.mjs tools/harness/scenarios/pictures.mjs <out>
    PICS=bowler_mark,face PREFIX=after_ node tools/harness/run.mjs tools/harness/scenarios/pictures.mjs <out>

The standard set at Quest 3 eye resolution (2064x2208), vertical fov `FOV` (96), seeded, `QUALITY` high:
`menu`, `bowler_mark`, `bowler_runup`, `bowler_release`, `ball_flight` (the batter's view from your figure's
eyes in its stance, a chase), `batter_view` (the bowler's view of the AI batter from the release point),
`fielder` (cover point), `skier` (looking up at a ball 16 m overhead), `stands_close`, `stands_far`, `face`
(the AI batter's face at 0.8 m). Files `<out>/<PREFIX><name>.png`; a `PICTURES:` line at the end. ~40 s.

## probe.mjs

A minimal example: start a chase, 20 s of frames, two pictures.

## replays.mjs

    XR=1 node tools/harness/run.mjs tools/harness/scenarios/replays.mjs <out>
    KINDS=six,bowled XR=1 node tools/harness/run.mjs tools/harness/scenarios/replays.mjs <out>

Every kind of replay forced in a headset chase (ceremonies off, replays on highlights): `six` (straight),
`six2` (over mid-wicket), `four`, `skier` (to mid-off: caught or dropped), `bowled` (a full toss into middle stump,
your bat out of play), `skip` (a four's replay skipped with the off-hand trigger after ~1 s). The ball's velocity
is set off the bat as it reaches you (a `bat` event as the physics sends it) or at release; the rest is the
game's own. Logs each plan (takes, the cameras' spots), a line per picture (take, replay clock, rig) and ends
`REPLAYS: six=2 six2=2 four=2 skier=2 bowled=2 skip=2` (`=NONE`: no replay came; `skip=FAILED`: still on 3 s after
the press). Pictures `<kind>_00_result`, `<kind>_NN` every 0.5 s, `<kind>_99_back`. Both eyes at half the headset's
pixels by default (`W`, `H`, `FOV`). ~2 min.

Kinds `stop` and `dive` are a ball stopped at full stretch and a diving catch.

`WATCH=1`: no pictures; every frame of each replay with a head that moves a little, and a line per view: how long it is up, how far
and how fast it turned or slid by itself (0.0 degrees and 0.00 m, or something is wrong: DECISIONS.md, RV1), where the ball was in it.

## room.mjs, recentre.mjs

    XR=1 [HAND=left] [ONLY=enter,meta] node tools/harness/run.mjs tools/harness/scenarios/recentre.mjs <out>

`room.mjs` puts a room round the emulated headset: a play area, where you stand in it, walking about in it, tracking lost and found, and the
Meta button held (told to the page early, late or not at all). `recentre.mjs` puts your place right every way there is, from everywhere, whatever the
game is doing (`enter`, `grip`, `lose`, `menu`, `meta`, `replay`, `catch`, `bowl`): the crease under you, the bowler in front of you, in the
room. Ends `RECENTRE: all ok errors 0`; a line with `FAIL` is what must not be.

## catches.mjs

    XR=1 [HAND=left] [DRILL=mixed,lives,rope] [LEVEL=hard] node tools/harness/run.mjs tools/harness/scenarios/catches.mjs <out>
    XR=1 DRILL=match HITS='1:0:9:3.4;4:2.6:0:1.2' SHOTS=1 node tools/harness/run.mjs tools/harness/scenarios/catches.mjs <out>

Catches run to by a script that does what people do: a moment to find the ball, the stick (without `XR=1` the keys) to where the arrow
says, never quite straight, hands up for it, full length when it is told to. A line a ball: how far it was, how far and how fast he ran, how long he
was under it, how slow time went, what came of it; then the card's numbers. `DRILL=match`: hit to a man of yours in a match you bowl in
(`HITS`: which man from the nearest, m across, m past him, s in the air), with the replay after it. `SHOTS=1`: pictures (`PICS=3,5` of
which balls; `EVERY` frames apart in a replay), and at the end what was *first made ready in play*: anything but noughts belongs in the
pre-warm (DECISIONS.md, P8). `MISS=1` hands kept down, `LATE=0.6` slower off the mark, `STAND=1` *Run to your catches* off.

## dives.mjs, pickups.mjs

    KINDS=mid-off:2.2:20,mid-on:-2.4:16:beaten VIEWS=side,front AT=-0.15,0,0.2,0.45,1,1.6 node tools/harness/run.mjs tools/harness/scenarios/dives.mjs <out>
    [MISS=1|2] KINDS=in,hard node tools/harness/run.mjs tools/harness/scenarios/pickups.mjs <out>

A fielder going full length for a ball hit past him, and one picking it up and throwing, as strips of pictures a moment apart.
Dives: who, how far to his side, how fast, and what comes of it (`stop`, `hand`, `beaten`, `catch`, `drop`; left out: as it
falls). Pick-ups: `MISS=1` out of his hands, `MISS=2` through him.

## audio.mjs

    node tools/harness/run.mjs tools/harness/scenarios/audio.mjs <out>

The synthesised sounds (sfx.js) rendered offline through the game's mix (groups, limiter, soft clip), one
OfflineAudioContext each, and a pile-up (bat, stumps, two cheers, a sting, gloves at once): peak, loudest 50 ms
RMS, the largest sample step, whether it ends silent. `AUDIO: peak -8.2 dBFS (pile-up -8.3), sounds ending
unsilenced: none` (round 19). The recorded clips are levelled by `tools/audio_levels.py` (tests/audioMix.test.js).

## hitches.mjs, rehearsal.mjs

    node tools/harness/scenarios/hitches.mjs <out>            # every frame of a match measured, the longest named
    [XR=1] node tools/harness/scenarios/rehearsal.mjs <out>   # the hidden match while the page loads leaves nothing behind

`hitches.mjs` plays the same seeded game `RUNS` times and takes each frame's fastest run: what stays long is the game's own work,
with what it was made of. `COLD=1` loads the page without its hidden match (DECISIONS.md, P30), `XR=1` plays in the emulated
headset, where over half of each frame is the emulator's own. One browser at a time, or the numbers mean nothing.

## challenges.mjs, leftovers.mjs, depth.mjs

    [IDS=gate,web] node tools/harness/run.mjs tools/harness/scenarios/challenges.mjs <out>     # every challenge to its end, again, and left half-way
    XR=1 node tools/harness/run.mjs tools/harness/scenarios/leftovers.mjs <out>                # what is still drawn after you quit
    [VIEWS=bat,tvo] [TIME=night] node tools/harness/run.mjs tools/harness/scenarios/depth.mjs <out>   # surfaces that flicker into each other
