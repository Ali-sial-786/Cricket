// Load time (render/warmup.js): a small match of the game itself, out of sight, before anybody plays it.
//
// A browser compiles a function the first time it is called and only then learns what it is given. So the first of
// everything was a long frame: the first look at the ground 20 ms here, the players coming out 12 and 13, the first ball
// hit, the first replay, the change of innings 5 to 8 (each a few times that on a headset, where a frame has 11 to 14) --
// and the same match played a second time in the same page had not one of them. So the first time is here: the walk out and
// the toss, a ball each way with its replay, the change of innings, the result and the way back to the menu, twenty steps
// a second, nothing drawn.
//
// It is the real game (its figures, its field, its cards), so that everything it calls has been called. What it would
// leave behind goes to stand-ins: the book (your records, the cup, a game to carry on: season.js), the sound (a context
// nobody hears), the commentary; nothing is saved (game.rehearsing); and the settings, the game's dice, the sides and the
// bat's face are put back as they were. The match you play next is the same, ball for ball, as without it.
import { Season } from './season.js';
import { loadJSON } from './settings.js';
import { makeRng } from '../physics/math.js';
import { CONFIG } from '../config.js';
import { Sfx } from '../audio/sfx.js';
import { Samples } from '../audio/samples.js';
import { CrowdAudio } from '../audio/crowd.js';
import { AudioDirector } from '../audio/director.js';
import { Commentary } from '../audio/commentary.js';
import { cleanBat } from '../render/objects.js';
import { HeadsetStandIn } from './headsetStandIn.js';

const STEP = CONFIG.physics.maxFrameDt;      // s: the longest step the game takes
// Its dice: his bat meets the ball you bowl (and he is out, on a review), and yours the ball he does; lead: runs the side
// batting first has on top. tools/harness/scenarios/rehearsal.mjs has what happened, and that nothing of it is left.
const DICE = { monitor: { first: 5, second: 17, lead: 7 }, headset: { first: 5, second: 37, lead: 7 } };
// What is played: a short game with everything on.
const SHOW = { overs: 1, difficulty: 'medium', pitch: 'balanced', time: 'day', view: 'eyes', ceremonies: 'on', replay: 'every', ownBody: true, trail: true, ballFinder: true, drs: true, sound: true, commentary: true, autoFeed: true, runUp: true, aimMarker: true, bowlByFeel: false, contactAssist: 'high' };
const LONGEST = 900;                         // (steps: never stuck in it, whatever happens)

const nowhere = { load: loadJSON, save() {}, remove() {} };
const HEARD = ['sfx', 'samples', 'crowd', 'audio', 'commentary'];

// The sound's objects, on a context that is never heard. What it would fetch is a tenth of a second of nothing.
function quietly(g) {
  const AC = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext, m = g.commentary && g.commentary.manifest;
  if (!AC) return;
  const sfx = new Sfx();
  sfx.init(new AC(2, 128, 48000));
  if (!sfx.bus) return;
  const nothing = sfx.ctx.createBuffer(1, 4800, 48000);
  const lend = (o, kept) => { o._load = (id) => { kept.set(id, nothing); return Promise.resolve(nothing); }; };
  g.sfx = sfx;
  g.samples = new Samples(sfx); lend(g.samples, g.samples.buffers);
  g.samples.preload();
  g.crowd = new CrowdAudio(sfx, g.samples);
  g.audio = new AudioDirector(g); g.audio.applySettings(g.settings);
  if (m) {
    g.commentary = new Commentary({ sfx, rng: () => g.rng() });
    g.commentary.manifest = m; lend(g.commentary.backend, g.commentary.backend.cache);
  }
}

// The mouse's bat, timed on the ball: up as it comes, through the vertical as it arrives.
function swing(g) {
  const D = g.input.desktop, s = g.session, b = g.world.ball;
  let nx = 0, ny = 0.3;
  if (s.state === 'runup' || s.state === 'cue') ny = 0.9;
  else if (s.state === 'live' && b.active && !s.hit && !b.batted && b.vel.z > 1) {
    const t = (-1.02 - b.pos.z) / b.vel.z, x = b.pos.x + b.vel.x * Math.max(0, t);
    nx = Math.max(-1, Math.min(1, (x + 0.1) / 0.32)); ny = Math.max(-1, Math.min(1, t / Math.max(0.2, g.timeScale) / 0.11));
  } else if (s.state === 'live') ny = -1;
  D.nx = nx; D.ny = ny;
}

// What the last one came to: how many steps, and what happened in them (the harness and the tests read it).
export const PLAYED = { monitor: { steps: 0, did: [] }, headset: { steps: 0, did: [] } };

// What the game has in these is its own again after.
const MINE = [...HEARD, 'season', 'rng', 'lastMode', 'gameOver', 'match', 'desktopView', 'desktopViews', 'waveIn'];

// A step at a time (each a frame of the game: a millisecond or two, the first of its kind up to twenty).
// headset: played in one (headsetStandIn.js), not on the monitor.
export function* dressRehearsal(g, { headset = false, dice = headset ? DICE.headset : DICE.monitor } = {}) {
  const D = g.input && g.input.desktop;
  if (!D || g.session || g.input.xr || g.state !== 'menu') return;
  const keep = { settings: { ...g.settings }, dice: g.world.rng, nx: D.nx, ny: D.ny, mine: {}, board: g.ui.boardData.lines, hud: { ...g.ui.hudData } };
  for (const k of MINE) keep.mine[k] = g[k];
  // (its clock ends before the page's begins: nothing it leaves in the stands or on the boards is still to come)
  let ms = performance.now() - LONGEST * STEP * 1000, n = 0;
  const state = () => (g.session ? g.session.state : null);
  // (a headset's frames while the ball is on its way to your bat: at twenty a second the swing would miss it)
  const coming = () => { const s = g.session; return !!s && !s.isBowling && s.state === 'live' && !s.hit && g.world.ball.active && g.world.ball.vel.z > 1; };
  const worn = headset ? new HeadsetStandIn(g) : null;
  const frame = () => { if (g.session && !g.session.isBowling && !g.ui.menuOpen) swing(g); ms += 1000 * (coming() ? 1 / 72 : STEP); n++; if (worn) worn.pose(ms); g.frame(ms, worn ? worn.frame : null); };
  // until(): over; most: steps
  function* go(most, until = null, each = null) { for (let i = 0; i < most && n < LONGEST && !(until && until()); i++) { if (each) each(i); frame(); yield; } }
  const roll = (seed) => { g.rng = makeRng(seed); g.world.rng = makeRng(seed + 6); };
  const book = PLAYED[headset ? 'headset' : 'monitor'];
  book.did.length = 0;
  const did = (what) => book.did.push(`${n}: ${what}`);
  try {
    g.season = new Season(nowhere);
    g.desktopViews = { ...g.desktopViews };
    g.rehearsing = true;                                     // (nothing is saved)
    g.daylight.held = true;                                  // (the light stays as it is: another is seconds of work)
    Object.assign(g.settings, SHOW);
    try { quietly(g); } catch (e) { console.warn('rehearsal: sound', e); }
    if (worn) { worn.on(); yield* go(3); }
    // A match of two balls, each the last of its innings: the sides come out and toss, a ball each way with its replay, the
    // change of innings, the result. Of every scene and page a few steps, then on to the next.
    let was = null, seen = 0, s = null;
    const pages = () => {
      const c = g.ceremony.cur, r = g.resultInfo, w = g.ui.menuOpen && r && r.choices ? r.choices[r.choices.length - 1] : null;
      if (w) { if (++seen > 2) { seen = 0; w.fn(); } return; }
      if (g.ui.menuOpen && g.session && !g.session.done) g.ui.closeMenu();      // (the bowler's page)
      if (c !== was) { was = c; seen = 0; } else if (c && ++seen > 14) { seen = 0; if (!g.ceremony.skipping) g.ceremony.finish(true); }
    };
    // Your part in it: run in and bowl; or call for the ball (the bat is swing's).
    const you = (i) => {
      if (!s.isBowling) { if (i % 20 === 4) s.requestNext(); return; }
      if (s.state === 'ready' && s.run) { if (s.run.canRelease) s.autoBowl(); else s.autoRun = true; }
    };
    g.startSession('match', { intro: true });
    for (const seed of [dice.first, dice.second]) {
      roll(seed);
      yield* go(200, () => g.session && g.session !== s && !g.ceremony.active && !g.ui.menuOpen && ['ready', 'idle'].includes(state()), pages);
      if (!g.session || g.session === s) break;
      s = g.session;
      s.innings.legal = s.innings.ballsLimit - 1; if (seed === dice.first) s.innings.runs += dice.lead;      // (a six is not enough: level, it would go on to a super over)
      yield* go(200, () => s.state === 'live', you);
      yield* go(300, () => s.innings.log.length > 0);
      s.innings.legal = Math.max(s.innings.legal, s.innings.ballsLimit);      // (a no-ball or a wide: over all the same)
      did(`${s.isBowling ? 'bowled' : 'batted'}, ${s.hit ? 'hit' : 'missed'}, ${s.innings.log.map((l) => l.sym)}`);
      yield* go(80, () => g.replay.active); did(g.replay.active ? 'replay' : 'no replay'); yield* go(24); g.replay.stop();
    }
    yield* go(160, () => g.ui.menuOpen && g.ui.page === 'result', pages); yield* go(4);
    did(`page ${g.ui.menuOpen ? g.ui.page : '-'}`);
  } finally {
    // The way back to the menu, on the stand-ins still; then everything of this game's own again.
    try { g.replay.stop(); g.actions.quit(); g.ui.prompt('', 0); g.ui.clearHints(); for (let i = 0; i < 12; i++) frame(); } catch (e) { console.warn('rehearsal: the way back', e); }
    if (worn && worn.kept) worn.off();
    if (g.sfx !== keep.mine.sfx && g.sfx._off) g.sfx._off();
    g.rehearsing = false; g.daylight.held = false;
    for (const k in g.settings) if (!(k in keep.settings)) delete g.settings[k];
    Object.assign(g.settings, keep.settings);
    Object.assign(g, keep.mine);
    g.world.rng = keep.dice;
    D.nx = keep.nx; D.ny = keep.ny;
    g.coachSeen.clear(); g.waveLeft = 0;
    cleanBat(g.batMesh); g.env.quiet();
    g.ceremony.rushUntil = -1; g.quickSkip.last = null;      // (it skipped its scenes; yours are played)
    g.resultInfo = null; g.pitchSeen = undefined;
    g.pickSides(); g.dressTeams();
    g.timeScale = g.timeScaleTarget = 1;
    g.lastNow = null; book.steps = n;                      // (the page's clock from here on)
    g.placeDesktopCamera(); g.ui.placeMenu();
    g.ui.setHud(keep.hud); g.ui.setBoard(keep.board); g.ui.refresh();      // (the menu: made anew with your own book and settings)
  }
}
