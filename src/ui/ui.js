// Menus (laser-pointer driven), HUD, scoreboard, safety + calibration screens.
// The look (colours, type, icons, wordmark) is theme.js; the broadcast
// graphics (score bug, big screen, stings, scorecard) are broadcast.js.
import * as THREE from 'three';
import { CanvasPanel, fitText, fillFit, reportOverflow, FONT } from './panel.js';
import { C, font, rr, surface, caps, drawIcon, drawWordmark, vgrad, hgrad, slant, teamBlock, teamByName } from './theme.js';
import { matchState, drawScoreBug, drawBigBar, drawBigScreen, drawPromptCard, drawResultBody, stingKind, shade, HUD_MIN } from './broadcast.js';
import { drawHintCard, drawController, drawKey } from './controllerHint.js';
import { playerBowler, PLAYER_BOWLER_ORDER } from '../game/bowlerTypes.js';
import { said } from '../game/hands.js';
import { headYaw } from '../game/calibration.js';
import { chaseTarget, wicketsForOvers } from '../game/scoring.js';
import { PITCHES, PITCH_PICKS, pitchLine, wearOf } from '../game/pitches.js';
import { GAME_TIMES, TIME_PICKS } from '../game/timeOfDay.js';
import { CONFIG } from '../config.js';
import { buildVisionChart } from './visionChart.js';
import { QUALITY_NAMES, SHARPNESS_NAMES, sharpnessScale } from '../render/quality.js';
import { CEREMONIES, CEREMONY_NAMES, drawCoinIcon } from '../game/ceremony.js';
import { SQUADS } from '../game/squad.js';
import { teamsPage, cupPage, recordsPage, stepOvers, cupLine, describeGame } from './clubPages.js';
import { drawMatchCard, drawCard, footLines, drawFoot, FOOT } from './resultCard.js';
import { challengesPage, drawChallengeBody } from './challengePage.js';
import { lessonsPage, drawLessonBody } from './lessonsPage.js';
import { chartsPage, hasCharts } from './chartsPage.js';
import { machinePage, netBowlerPage, netsPageOf, netsLine } from './netsPage.js';
import { TEAMS as SIDES } from '../game/teams.js';
import { FieldMap } from './fieldMap.js';
import { drawShot } from './shotCard.js';
import { FIELDS, YOUR_FIELDS } from '../game/fields.js';
import { DRILLS as CATCH_DRILLS, LEVELS as CATCH_LEVELS, SET_BALLS as CATCH_SET } from '../game/catchPractice.js';

const fmt1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const signed = (v, d = 2) => (v > 0 ? '+' : '') + v.toFixed(d);

const CONTACT = ['off', 'low', 'normal', 'high'];
const VIEWS = ['eyes', 'helmet', 'behind'];
const VIEW_NAMES = { eyes: 'your eyes', helmet: 'eyes + helmet grille', behind: 'behind the player' };
const REPLAYS = ['off', 'highlights', 'every'];
const REPLAY_NAMES = { off: 'off', highlights: 'highlights', every: 'every ball', bowler: 'highlights' };
const TURNS = ['smooth', 'snap', 'off'];
// The result page's "change mode": the mode it offers after each.
const NEXT_MODE = { chase: 'over', over: 'match', match: 'chase', cup: 'chase', nets: 'chase', bowlnets: 'over' };
const MODE_NAMES = { chase: 'Run Chase', over: 'Bowl an Over', match: 'Match', nets: 'Nets', bowlnets: 'Bowling nets' };
// Graphics setting: 'auto' shows the level the governor is on now.
const sharpName = (g, v) => { const xm = g.xrManager, pc = Math.round(sharpnessScale(v, xm && xm.nativeScale) * 100); return v === 'lighter' ? 'Lighter · 100%' : v === 'high' ? `High · ${pc}%` : `Standard · ${pc}%`; };
// (the last play in a line the player can read out: render/perf.js summary)
const perfLine = (g) => { const p = g.perf && g.perf.summary && g.perf.summary(); return p ? `Last: ${p.fps.toFixed(0)}/${p.hz} fps · ${p.latePct.toFixed(0)}% late · limit ${p.limit}${p.size ? ' · ' + p.size : ''}` : 'Frame rate and quality below your view'; };
const qualityName = (g, q) => (q === 'auto' || !q ? `Auto · ${g.perf ? g.perf.spec.name : 'Ultra'}` : q[0].toUpperCase() + q.slice(1));
const DEG = Math.PI / 180;
// Running controls: only while the ball is live.
const RUN_HINTS = new Set(['RUN', 'ANOTHER', 'GO BACK', 'DIVE']);
// The big calls also go up on the stadium screen, for this long (real s).
const STING_SECS = 4;
const SCREEN_STINGS = new Set(['four', 'six', 'wicket', 'notout', 'review', 'milestone', 'catch']);
const PRESS_SECS = 0.14;       // a clicked button looks pressed this long

// Where the floating panels sit, as seen from your eyes: yaw (degrees, + to
// the right of where you face), elevation (degrees, + up), distance (m).
// Batting: ~28° off to the left of your gaze and below the horizon line, clear
// of the pitch, the ball's path and the HUD (which is up and to the right); the
// prompt above the control hints, both above the helmet grille's top bar (~19° down).
// Bowling: the delivery card low-left beside the run-up, the prompt and hints
// low-right (the HUD is above them, beside the pitch); all outside the cone from
// your eyes to the batter and the aim marker (MARK_CLEAR either side of the line).
const LAYOUT = {
  batting: { prompt: [-28, -6, 1.6], hints: [-28, -15, 1.45] },
  bowling: { prompt: [30, -14, 1.5], hints: [30, -24, 1.4], card: [-31, -12, 1.15] },
};
// At the bowler's mark: while you look down the pitch (within MARK_YAW of the line
// to the batter, MARK_PITCH up or down) the delivery card and the score panel fade
// to MARK_DIM, over MARK_TAU; they come back when you look or point at one, or for
// MARK_WAKE after you change the delivery. Held to MARK_RUN once you start to run in.
const MARK_YAW = 15, MARK_PITCH = 20, MARK_DIM = 0.28, MARK_RUN = 0.15, MARK_TAU = 0.08, MARK_WAKE = 1.5, MARK_GAZE = 4;
// The panels stay put while you look around them, and follow (sliding) once you
// turn more than this far: they keep their place to the side of your gaze and
// are never dragged into the middle of the view (following the ball after a
// shot used to pull the RUN cards across it).
const FOLLOW_CONE = 9, FOLLOW_IN = 3, CARD_CONE = 32;
const GAZE_BELOW = 12, GAZE_DIST = 1.4;   // a catch's message: degrees under the middle of your view, m out
const LIVE_SCALE = 0.82;       // the cards shrink a little while the ball is in play
// The Vision page: the menu turned this far left (rad), the chart (m across) this far right of where the menu was, this far off.
const VISION_YAW = 14 * Math.PI / 180, CHART_YAW = 31 * Math.PI / 180, CHART_W = 0.6, CHART_DIST = 1.25;
const _UP = new THREE.Vector3(0, 1, 0);

// Settings, by tab: [tab id, label, icon].
// (Settings -> Match: what each time of day means)
const TIME_TELL = {
  surprise: 'Whatever the fixture list says: day, evening, day-night or night',
  day: 'Every game in the afternoon sun', evening: 'Low sun and long shadows; the lights come on',
  daynight: 'First innings in the evening, the chase at night', night: 'Every game under the floodlights',
};
const SET_TABS = [['gameplay', 'Match'], ['batting', 'Batting'], ['bowling', 'Bowling'], ['ball', 'Ball'], ['view', 'View & comfort'], ['audio', 'Audio'], ['vision', 'Vision']];

const easeOutBack = (t) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

// (deskPlace) m before the camera; shares of the picture's height (the board, the map) and width (the board at the most);
// where in it: its top, the board's right edge and the map's, from the middle (1: the picture's edge).
const DESK = { at: 3, hud: 0.4, map: 0.32, wide: 0.34, top: 0.94, right: 0.95, left: 0.3 };

export class UI {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    CanvasPanel.renderer = game.renderer || null;     // (every panel from here on redraws in steps: panel.js)
    // Menus and result cards draw over everything else (world panels included).
    // 1.28 x 0.84 m at 1.1 m: ~60° x 42°, room for cards, tabs and a scorecard.
    this.menu = new CanvasPanel({ width: 1.28, height: 0.84, ppm: 760, name: 'menu', bg: 'rgb(11,18,32)' });     // (opaque: nothing ghosts through a card)
    this.menu.mesh.visible = false;
    this.menu.mesh.renderOrder = 30;
    this.menu.mesh.material.depthTest = false;
    this.scene.add(this.menu.mesh);
    this.chart = buildVisionChart();            // (beside the Vision page: tune by eye)
    this.scene.add(this.chart);
    this.page = 'main';
    this.setTab = 'gameplay';

    // HUD (world-locked, beside the pitch): the score bug.
    this.hud = new CanvasPanel({ width: 1.3, height: 1.05, ppm: 600, name: 'hud', bg: 'rgba(9,15,27,0.95)', interactive: false });
    this.scene.add(this.hud.mesh);
    this.fieldMap = new FieldMap(this.scene);      // (under it: where the fielders stand)
    this.hudData = { title: 'Crease VR', score: '', sub: '', players: '', drs: '', last: '', big: '', bigColor: '#ffd34d', detail: '', footer: '' };

    // Big stadium scoreboard: an opaque LED face, mipmapped (it is seen from
    // ~85 m: 1024 px across ~16°, so it must filter down cleanly).
    this.board = new CanvasPanel({ width: 24, height: 9, ppm: 1024 / 24, name: 'scoreboard', bg: null, interactive: false, fog: true });
    { const t = this.board.tex, m = this.board.mesh.material;
      t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
      m.transparent = false; m.depthWrite = true; }
    this.board.mesh.position.copy(game.env.screen.pos);
    this.board.mesh.lookAt(game.env.screen.look);
    if (game.env.adoptScreen) game.env.adoptScreen(this.board); else game.env.stadium.add(this.board.mesh);
    this.boardData = { lines: ['CREASE VR', 'Nets'] };
    this.boardSting = null;      // { kind, word, sub, until }: a call up on the screen
    this.boardOver = null;       // { lines, until }: a beat's card on the screen (ceremony.js)
    this._boardReplay = false;

    // Laser pointer.
    // Along +Z: Object3D.lookAt() aims an object's +Z axis at the target.
    const lg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1)]);
    this.laser = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0x7fb8ff, transparent: true, opacity: 0.85 }));
    this.laser.frustumCulled = false;
    this.laser.visible = false;
    this.dot = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
    this.dot.visible = false;
    this.dot.renderOrder = 31;
    this.scene.add(this.laser, this.dot);
    this.ray = new THREE.Raycaster();
    this._o = new THREE.Vector3(); this._d = new THREE.Vector3();
    this.hoverHit = null;
    this.setHudPose('batting');

    // Message strip that floats in front of the player ("CATCH IT!",
    // decisions); the big calls (FOUR, SIX, OUT…) as broadcast stings.
    // Commentary is never captioned. 640 ppm at 1.6 m: ~28 px a degree.
    this.promptPanel = new CanvasPanel({ width: 0.9, height: 0.26, ppm: 640, name: 'prompt', bg: null, interactive: false });
    this.promptPanel.mesh.visible = false;
    this.promptPanel.mesh.renderOrder = 11;
    this.scene.add(this.promptPanel.mesh);
    this.promptText = ''; this.promptColor = '#ffffff'; this.promptUntil = 0; this.promptAt = 0; this.promptKind = 'info';
    // Control hints: small controller pictures with the button to press lit.
    this.hintPanel = new CanvasPanel({ width: 0.78, height: 0.25, ppm: 1000, name: 'hints', bg: null, interactive: false });
    this.hintPanel.mesh.visible = false;
    this.hintPanel.mesh.renderOrder = 11;
    this.scene.add(this.hintPanel.mesh);
    this.hintList = []; this.hintKey = ''; this.hintUntil = 0; this._hintAsked = null;
    // Delivery card (bowling, at your mark): bowler, deliveries, target, controls.
    // ~30 px text subtends ~1.1° at 1.15 m (ppm 1300).
    this.card = new CanvasPanel({ width: 900 / 1300, height: 640 / 1300, ppm: 1300, name: 'bowlCard', bg: 'rgba(9,14,25,0.88)', interactive: false });
    this.card.mesh.visible = false;
    this.card.mesh.renderOrder = 10;
    this.scene.add(this.card.mesh);
    this.cardData = null;
    // The count while your place is put (game.js askWay): over the darkened ground, no card behind it.
    this.wayPanel = new CanvasPanel({ width: 0.95, height: 0.56, ppm: 640, name: 'way', bg: null, interactive: false });
    this.wayPanel.mesh.visible = false; this.wayPanel.mesh.renderOrder = 42; this.wayPanel.mesh.material.depthTest = false;
    this.scene.add(this.wayPanel.mesh);
    this._pt = new THREE.Vector3(); this._pq = new THREE.Quaternion(); this._pf = new THREE.Vector3(); this._fdt = 0;
    this.clock = 0;
    this.hudOn = true;           // the HUD panel is wanted (a review board takes its place for a while)
    this.anchorYaw = null;       // where the floating panels were put (see updatePrompt): [left side, right side]
    this.pendingPick = null;     // bowler page: the bowler just picked, confirmed before it closes
    this.pressUntil = 0;
    this.resView = 0;            // the result page: a match's summary (0), its first innings in full (1), its second (2)
    this.markAlpha = 1;          // the bowler's-mark fade (see markFade)
    this.cardWakeUntil = 0; this._cardSel = -1;
    this._mf = new THREE.Vector3(); this._md = new THREE.Vector3(); this._mq = new THREE.Quaternion();
  }

  // The HUD panel beside the pitch: wanted or not (it is also hidden while a
  // delivery is on and during replays, see update()).
  showHud(v) { this.hudOn = !!v; }

  // What may be in the view right now, asked of the session (its quiet()):
  // 'clear': a delivery is on its way: from the start of the run-up (the
  // machine's countdown; your own run-up when you bowl) until the ball has
  // reached the batter (left your hand) there is nothing in the view at all:
  // no HUD panel, no message strip, no control hints, no cards, and messages
  // asked for meanwhile are dropped. 'live': the ball is in play: the HUD
  // panel stays away; only the calls of the moment (RUN!, CATCH IT!,
  // HOWZAT?!) and the running / throwing controls show. null: between balls,
  // everything.
  get quiet() {
    const g = this.game, s = g.session;
    return s && s.quiet && g.state === 'play' ? s.quiet() : null;
  }

  // Big hint line (stays `secs`, or until replaced). Empty string clears it.
  // The big calls (FOUR, SIX, OUT, NOT OUT, third umpire) come up as stings,
  // here and on the stadium screen.
  // opts.gaze: a catch's message -- just below the middle of where you are looking (up at a skier too),
  // following your gaze, at full strength at once (it comes with the cut to the catch).
  prompt(text, secs = 3, color = '#ffffff', opts = null) {
    if (text && this.quiet === 'clear') return;
    const gaze = !!(opts && opts.gaze);
    if (text === this.promptText && color === this.promptColor) { this.promptUntil = this.clock + secs; this.promptGaze = gaze; return; }
    this.promptText = text; this.promptColor = color; this.promptUntil = this.clock + secs; this.promptAt = this.clock; this._stale = false;
    this.promptGaze = gaze;
    this.promptKind = text ? (opts && opts.kind) || stingKind(text) : 'info';     // (opts.kind: e.g. practice's 'catch', not a wicket)
    if (text && SCREEN_STINGS.has(this.promptKind)) this.screenSting(this.promptKind, text);
    this.drawPrompt();
  }
  drawPrompt() {
    const P = this.promptPanel, W = [];
    const p = this.clock < this.promptUntil ? this.promptText : '';
    if (p) {
      const color = this.promptColor, kind = this.promptKind;
      W.push({ type: 'custom', draw: (g) => drawPromptCard(g, P.W, P.H, p, color, kind) });
    }
    P.set(W, '');
    this.promptShown = !!p;
  }

  // A call on the stadium screen for STING_SECS (the scoreboard comes back after).
  screenSting(kind, text) {
    const t = String(text).replace(/!+$/, '');
    let word, sub = null;
    if (kind === 'four' || kind === 'six') {
      word = kind === 'six' ? 'SIX' : 'FOUR';
      if (/BYES/i.test(t)) sub = 'BYES';
      else { const st = matchState(this.game); if (st) sub = `${st.team.short}  ${st.runs}/${st.wkts}  ·  ${st.overs} OV`; }
    } else if (kind === 'wicket') { word = /^OUT$/i.test(t) ? 'OUT' : 'WICKET'; sub = /^OUT$/i.test(t) ? 'THIRD UMPIRE' : t; }
    else if (kind === 'notout') { word = 'NOT OUT'; sub = /^NOT OUT$/i.test(t) ? null : t; }
    else if (kind === 'review') { word = 'DECISION PENDING'; sub = t.replace(/…|\.\.\./g, ''); }
    else if (kind === 'milestone') {
      // (a title and a line -- a medal, a first in your book -- stand as they are; a batter's fifty: the number)
      const [a, b] = t.split('\n'), m = /(\d+)/.exec(t);
      word = b ? a.toUpperCase() : m ? m[1] : 'MILESTONE'; sub = b || t;
    }
    else if (kind === 'catch') { word = /WHAT A CATCH/i.test(t) ? 'WHAT A CATCH' : 'CAUGHT'; const m = /STREAK (\d+)/i.exec(t); sub = m ? `STREAK ${m[1]}` : null; }
    this.boardSting = { kind, word, sub, until: this.clock + STING_SECS };
    this.drawBoard();
  }

  // A beat's sting / card on the stadium screen (ceremony.js), for `secs`; the scoreboard comes back after.
  bigSting(kind, word, sub, secs = STING_SECS) { this.boardSting = { kind, word, sub, until: this.clock + secs }; this.drawBoard(); }
  boardCard(lines, secs = 6) { this.boardOver = lines ? { lines: lines.slice(), until: this.clock + secs } : null; this.drawBoard(); }

  // Show control hints (up to three) for `secs`. Same set again just extends it.
  hints(list, secs = 4) {
    this.hintUntil = this.clock + secs;
    // (asked for every frame while it applies: the very same hints again need no key built to know it)
    if (sameRefs(list, this._hintAsked)) return;
    const key = list.map((h) => h.label + h.button + h.hand).join('|');
    this._hintAsked = list.slice();
    if (key === this.hintKey) return;
    this.hintKey = key; this.hintList = list.slice(0, 3);
    this.hintRunning = this.hintList.every((h) => RUN_HINTS.has(h.label));
    const P = this.hintPanel, n = this.hintList.length, desktop = !this.game.input.xr;
    const cw = 240, ch = P.H - 12, gap = 16, x0 = (P.W - (n * cw + (n - 1) * gap)) / 2;
    P.set(this.hintList.map((h, i) => ({ type: 'custom', draw: (g) => drawHintCard(g, x0 + i * (cw + gap), 6, cw, ch, h, desktop) })), '');
  }
  clearHints() { this.hintUntil = 0; }
  // The cards at your bowling mark up at full strength for a moment (markFade): something on them has changed.
  wakeCards() { this.cardWakeUntil = this.clock + MARK_WAKE; }

  // The bowling delivery card (null hides it). See BowlingSession.updateCard().
  setBowlCard(d) {
    // (a new card, or a new delivery picked on it: up at full strength for a moment)
    const sel = d ? d.list.findIndex((it) => it.sel) : -1;
    if (d && (!this.cardData || sel !== this._cardSel)) this.cardWakeUntil = this.clock + MARK_WAKE;
    this._cardSel = sel;
    this.cardData = d;
    if (!d) return;
    const P = this.card, desktop = !this.game.input.xr;
    P.set([{ type: 'custom', draw: (g) => drawBowlCard(g, P.W, P.H, d, desktop) }], '');
  }

  updatePrompt(dt) {
    this.clock += dt;
    if (this.promptShown && this.clock >= this.promptUntil) this.drawPrompt();
    if (this.pendingPick && this.clock >= this.pendingPick.at) {
      const k = this.pendingPick.key;
      this.pendingPick = null;
      if (this.menuOpen && this.page === 'bowler') this.game.actions.pickBowler(k);
    }
    const head = this.game.input.headPose;
    this._pq.set(head.q.x, head.q.y, head.q.z, head.q.w);
    this._pf.set(0, 0, -1).applyQuaternion(this._pq); this._pf.y = 0;
    if (this._pf.lengthSq() < 1e-6) this._pf.set(0, 0, -1);
    this._pf.normalize();
    const yaw = Math.atan2(this._pf.x, -this._pf.z);
    const eye = this.game.eye ? this.game.eye.p : head.p;
    const g = this.game, replay = !!(g.replay && g.replay.active);
    const ses = g.session;
    const bowling = !!(ses && ses.isBowling);
    // Nothing floats in the view during a replay, or while a delivery is on its way
    // (what was up when it started is taken down for good).
    const quiet = this.quiet === 'clear';
    if (quiet && !this._wasQuiet) { this.clearHints(); this.promptUntil = 0; this.promptText = ''; this.drawPrompt(); }
    // A beat's strap is up (ceremony.js): one card at a time -- the message strip, the hints and
    // the delivery card wait (their time does not run meanwhile) and come up after it.
    const strap = !!(g.ceremony && g.ceremony.cardUp);
    if (strap) { this.promptUntil += dt; this.promptAt += dt; this.hintUntil += dt; }
    // (a message that was up when a beat's strap came, held behind it for more than a moment -- the
    // ball's own result, BOWLED!, behind its wicket ceremony -- is stale by then: dropped, not shown late)
    if (strap) { if (!this._strapT) this._stale = this.clock < this.promptUntil; this._strapT = (this._strapT || 0) + dt; }
    else if (this._strapT) { if (this._stale && this._strapT > 1.0) { this.promptUntil = 0; this.promptText = ''; this.drawPrompt(); } this._strapT = 0; this._stale = false; }
    this._wasQuiet = quiet;
    const clear = replay || quiet || strap;
    const card = !!this.cardData && !this.menuOpen && !clear && g.state === 'play';
    // Running controls go as soon as the ball is dead (or a result is up).
    const live = !ses || ses.state === 'live';
    const hints = this.hintList.length > 0 && this.clock < this.hintUntil && !this.menuOpen && !card && !clear && !(this.hintRunning && !live);
    const prompt = this.promptShown && !this.menuOpen && !clear;
    // Tag-along: put the panels where you face when they appear; keep them
    // there while you look around, and drag them along. A message on the left may
    // drift FOLLOW_CONE further out as you look away from it, but only FOLLOW_IN
    // toward the middle as you look its way (the mirror image on the right); the
    // bowling card, read between balls, lets you turn CARD_CONE to look at it.
    const any = prompt || hints || card;
    if (!any) this.anchorYaw = null;
    else if (this.anchorYaw == null) this.anchorYaw = [yaw, yaw, yaw];
    else for (let k = 0; k < 3; k++) {
      const A = this.anchorYaw, d = Math.atan2(Math.sin(yaw - A[k]), Math.cos(yaw - A[k]));
      const lo = (k === 2 ? -CARD_CONE : k ? -FOLLOW_CONE : -FOLLOW_IN) * DEG, hi = (k === 2 ? CARD_CONE : k ? FOLLOW_IN : FOLLOW_CONE) * DEG;
      if (d < lo) A[k] += d - lo; else if (d > hi) A[k] += d - hi;
    }
    const L = LAYOUT[bowling ? 'bowling' : 'batting'];
    this._fdt = dt;
    if (prompt && this.promptGaze) this.gazePlace(this.promptPanel, eye);
    else this.follow(this.promptPanel, prompt, L.prompt, eye);
    const small = ses && ses.state === 'live' ? LIVE_SCALE : 1;
    if (prompt && this.promptGaze) {
      const m = this.promptPanel.mesh;
      m.scale.set(1, 1, 1);
      m.material.opacity = Math.min(1, Math.max(0, (this.promptUntil - this.clock) / 0.3));
    } else if (prompt) {
      // The sting comes in (a quick pop, transform only: no texture work) and
      // fades over its last moments; plain messages just fade in and out.
      const t = this.clock - this.promptAt, m = this.promptPanel.mesh;
      const sc = small * (this.promptKind === 'info' ? 1 : 0.8 + 0.2 * easeOutBack(Math.min(1, t / 0.26)));
      m.scale.set(sc, sc, 1);
      m.material.opacity = Math.min(1, t / 0.18) * Math.min(1, Math.max(0, (this.promptUntil - this.clock) / 0.3));
    }
    // The card already shows the bowling controls: no hint row while it is up.
    this.follow(this.hintPanel, hints, L.hints, eye);
    if (hints) {
      const m = this.hintPanel.mesh;
      m.scale.set(small, small, 1);
      m.material.opacity = Math.min(1, (this.clock - (this.hintPanel.shownAt ?? 0)) / 0.18) * Math.min(1, Math.max(0, (this.hintUntil - this.clock) / 0.3));
    }
    // Low and to the left: from the bowler's mark the pitch (and the HUD) are to your right.
    // Upright: turned only about the vertical toward you, not tipped to face the eye, which reads as tilted.
    this.follow(this.card, card, L.card || LAYOUT.bowling.card, eye, 2);
    if (card) this.card.mesh.rotation.set(0, Math.atan2(eye.x - this.card.mesh.position.x, eye.z - this.card.mesh.position.z), 0);
  }

  // (updatePrompt's) A panel shown where its anchor puts it, at `at` [yaw offset, elevation (deg), distance] from the eye.
  follow(panel, show, at, eye, side = at[0] < 0 ? 0 : 1) {
    const m = panel.mesh, wasShown = m.visible, dt = this._fdt;
    m.visible = show;
    if (!show) return;
    const [yd, el, dist] = at, a = this.anchorYaw[side] + yd * DEG, c = Math.cos(el * DEG);
    this._pt.set(eye.x + Math.sin(a) * c * dist, eye.y + Math.sin(el * DEG) * dist, eye.z - Math.cos(a) * c * dist);
    // (it comes in with a short rise from a little below its place, and slides when it follows)
    if (!wasShown || m.position.distanceTo(this._pt) > 3) { m.position.copy(this._pt); m.position.y -= 0.035 * dist; panel.shownAt = this.clock; }
    else m.position.lerp(this._pt, Math.min(1, dt * 6));
    // Square on to your eyes (no roll): upright and easy to read.
    m.lookAt(eye.x, eye.y, eye.z);
    panel.update();
  }

  // (updatePrompt's) A catch's message: GAZE_BELOW degrees under the middle of your view, straight
  // ahead of where you look, following your gaze (smoothed), square on to your eyes.
  gazePlace(panel, eye) {
    const m = panel.mesh, wasShown = m.visible;
    m.visible = true;
    this._pf.set(0, 0, -1).applyQuaternion(this._pq);
    const yaw = Math.atan2(this._pf.x, -this._pf.z), pitch = Math.asin(Math.max(-1, Math.min(1, this._pf.y)));
    const el = Math.max(-75, Math.min(70, pitch / DEG - GAZE_BELOW)) * DEG, c = Math.cos(el), dist = GAZE_DIST;
    this._pt.set(eye.x + Math.sin(yaw) * c * dist, eye.y + Math.sin(el) * dist, eye.z - Math.cos(yaw) * c * dist);
    if (!wasShown) { m.position.copy(this._pt); panel.shownAt = this.clock; }
    // (a jump no head makes in a frame -- a cut, a recentre: straight there, not sliding in from the edge)
    else if (m.position.distanceToSquared(this._pt) > (GAZE_DIST * 0.35) ** 2) m.position.copy(this._pt);
    else m.position.lerp(this._pt, Math.min(1, (this._fdt || 0) * 8));
    m.lookAt(eye.x, eye.y, eye.z);
    panel.update();
  }

  // (the count of Recenter too: the menu, with its card out of the way)
  get menuOpen() { return this.menu.mesh.visible || !!(this.game.place && this.game.place.counting); }

  // Place the HUD next to the pitch for the current end.
  // oz: the bowling run-up offset (the board comes with you to your mark).
  setHudPose(end, oz = 0) {
    const m = this.hud.mesh;
    this.fieldMap.place(end, oz);
    // Scaled up so the smallest text (HUD_MIN, 38 px) is a 16 px cap in the headset where the panel
    // sits in your view (REVIEW13 #13); its bottom edge where it was. Its centre ~23-24 degrees off the
    // line you look down (was ~32): with a straight-ahead gaze all of it sits inside both eyes' views
    // with a margin (REVIEW14 #4), its near edge still ~8 degrees clear of the bowler / the batter.
    if (end === 'bowling') {
      // right of the line to the batter, its bottom edge at eye level: beside the pitch, inside the view
      m.scale.setScalar(2.45);
      m.position.set(-1.62, 2.75, -14.21 + oz);
      m.lookAt(0.75, 1.65, -19.6 + oz);
    } else if (end === 'mr') {
      m.scale.setScalar(1.35);
      m.position.set(1.85, 1.95, -4.15);
      m.lookAt(-0.4, 1.6, -1.0);
    } else {
      m.scale.setScalar(2.3);
      m.position.set(1.83, 3.1, -6.26);
      m.lookAt(-0.4, 1.6, -1.05);
    }
  }

  // On a monitor, any camera but through your own eyes (from there the two stand beside the pitch, setHudPose): the board in the
  // top right corner of the picture, the field map left of the middle, square to it, as big in it as they are from your eyes.
  // Far off beside the pitch they were too small to read from behind the batter, and out of the picture from the side.
  deskPlace(cam, end, oz = 0) {
    const D = DESK.at, h = Math.tan(cam.fov * DEG / 2) * D, w = h * cam.aspect, m = this.hud.mesh, map = this.fieldMap.panel;
    const put = (o, x, y) => o.set(x, y, -D).applyQuaternion(cam.quaternion).add(cam.position);
    const s = Math.min(DESK.hud * 2 * h / this.hud.h, DESK.wide * 2 * w / this.hud.w), top = h * DESK.top;
    m.scale.setScalar(s); m.quaternion.copy(cam.quaternion);
    put(m.position, w * DESK.right - s * this.hud.w / 2, top - s * this.hud.h / 2);
    const d = this._desk || (this._desk = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: 1 });
    d.s = s * (DESK.map / DESK.hud) * this.hud.h / map.h; d.q.copy(cam.quaternion);
    put(d.p, -w * DESK.left - d.s * map.w / 2, top - d.s * map.h / 2);
    this.fieldMap.place(end, oz, d);
  }

  openMenu(page = 'main') {
    this.page = page;
    if (this.game.place) this.game.place.stop();
    if (!this.menu.mesh.visible) this.menu.renew();
    this.placeMenu();
    this.menu.mesh.visible = true;
    this.buildPage();
    this.game.onMenuChanged(true);
  }

  // Put the menu 1.1 m in front of the player's current head pose.
  placeMenu() {
    const m = this.menu.mesh;
    if (this.game.input.xr) {
      const head = this.game.input.headPose;
      const q = new THREE.Quaternion(head.q.x, head.q.y, head.q.z, head.q.w);
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      fwd.y = 0;
      if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
      fwd.normalize();
      // Centred just below eye level: the whole card (its buttons too) sits
      // above the helmet grille's top bar, which is hidden while a menu is open.
      m.position.set(head.p.x + fwd.x * 1.1, Math.max(1.0, head.p.y - 0.04), head.p.z + fwd.z * 1.1);
      // Square to your gaze (its yaw and pitch, the pitch within 11 degrees; no roll), not just upright: the
      // card is parallel to your view, so its rows' edges line up to the pixel (REVIEW14 #8).
      const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
      m.rotation.set(Math.max(-0.2, Math.min(0.2, e.x)), e.y, 0, 'YXZ');
      // A compact card (the toss in the middle): smaller and low, below the captain's face, tipped toward you.
      // (the toss in the middle: small, at waist height and nearer, under the captain -- never over him)
      if (this.compact()) { m.position.set(head.p.x + fwd.x * 0.8, Math.max(0.65, head.p.y - 0.66), head.p.z + fwd.z * 0.8); m.lookAt(head.p.x, head.p.y, head.p.z); }
    } else {
      // Desktop: centre it in front of the camera.
      const cam = this.game.camera;
      cam.updateMatrixWorld(true);
      const p = cam.getWorldPosition(new THREE.Vector3());
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()));
      m.position.copy(p).addScaledVector(fwd, 1.0);
      m.quaternion.copy(cam.getWorldQuaternion(new THREE.Quaternion()));
      if (this.compact()) m.position.addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(m.quaternion), -0.3);
    }
    m.scale.setScalar(this.compact() ? 0.5 : 1);
    // (where it was put, and from where: the Vision page turns it aside for the chart, placeChart)
    const rig = this.game.rig;
    this._menuAt = { p: m.position.clone(), q: m.quaternion.clone(), eye: this.game.input.xr ? new THREE.Vector3().copy(this.game.input.headPose.p) : this.game.camera.getWorldPosition(new THREE.Vector3()), yaw: 0,
      rig: rig ? [rig.position.x, rig.position.z, rig.rotation.y] : null };
    if (this.page === 'vision') this.placeChart();
  }
  // In VR, whenever the world has moved under you while a menu is open (a recentre, Face this way, a session
  // starting or ending, a scene's vantage, a stick turn), it is put in front of you again: centred on your
  // head as it is now, never left where the old world had it (REVIEW15 #2). A compare of three numbers a frame.
  // The count as your place is put: the number, and what to do while it runs (render/roomMarks.js has the arrow on the grass).
  countWay(n, end) {
    const P = this.wayPanel;
    P.set([{ type: 'custom', draw: (g) => {
      const x = P.W / 2; g.textAlign = 'center'; g.textBaseline = 'middle';
      const line = (text, y, size, weight, color, rim) => {
        g.font = font(weight, size); g.fillStyle = 'rgba(6,10,18,0.8)';
        for (let k = 0; k < 8; k++) g.fillText(text, x + rim * Math.cos(k * Math.PI / 4), y + rim * Math.sin(k * Math.PI / 4));
        g.fillStyle = color; g.fillText(text, x, y);
      };
      line(end === 'bowling' ? 'Stand at your mark' : 'Stand where you want to bat', 34, 33, 800, C.text, 3);
      line(end === 'bowling' ? 'and look where the batter should be' : 'and look where the bowler should be', 80, 33, 800, C.accentHi, 3);
      line(String(n), 210, 170, 900, C.accent, 6);
    } }], '');
  }
  placeWay() {
    const g = this.game, m = this.wayPanel.mesh, on = !!(g.place && g.place.counting && g.countN), was = m.visible;
    m.visible = on;
    if (!on) return;
    const h = g.input.headPose, a = headYaw(h.q), d = 1.6;
    this._pt.set(h.p.x - Math.sin(a) * d, h.p.y - 0.06, h.p.z - Math.cos(a) * d);
    if (was) m.position.lerp(this._pt, Math.min(1, (g.realDt || 0) * 14)); else m.position.copy(this._pt);
    m.lookAt(h.p.x, h.p.y, h.p.z);
    this.wayPanel.update();
  }

  keepMenuInFront() {
    const A = this._menuAt, rig = this.game.rig;
    if (!A || !A.rig || !rig || !this.game.input.xr || this.compact() || (this.game.replay && this.game.replay.active)) return;     // (a replay's moving camera: not chased)
    if (rig.position.x !== A.rig[0] || rig.position.z !== A.rig[1] || rig.rotation.y !== A.rig[2]) this.placeMenu();
  }
  compact() { return this.page === 'result' && !!(this.game.resultInfo && this.game.resultInfo.compact); }

  closeMenu() {
    if (this.game.place) this.game.place.stop();
    this.pendingPick = null;
    this.menu.mesh.visible = false;
    this.chart.visible = false;
    this.laser.visible = false;
    this.dot.visible = false;
    this.game.onMenuChanged(false);
  }

  refresh() { if (this.menuOpen) this.buildPage(); }

  // ---------------------------------------------------------------- pages
  buildPage() {
    const g = this.game, s = g.settings, P = this.menu, PW = P.W, PH = P.H;
    this.placeChart();
    const W = [];
    const btn = (id, r, text, onClick, extra = {}) => W.push({ type: 'button', id, ...r, text, onClick, ...extra });
    const step = (id, r, label, value, onDec, onInc, extra = {}) => W.push({ type: 'stepper', id, ...r, label, value, onDec, onInc, ...extra });
    const tog = (id, r, label, on, onClick, extra = {}) => W.push({ type: 'toggle', id, ...r, label, active: !!on, onClick, ...extra });
    const label = (x, y, text, extra = {}) => W.push({ type: 'label', x, y, text, ...extra });
    const custom = (draw) => W.push({ type: 'custom', draw });
    const area = (id, r) => W.push({ type: 'area', id, ...r });          // (a part of a picture you can point at: chartsPage.js)
    const M = 24, CW = PW - 2 * M;
    // The page header: an icon and a title (the wordmark on the main page),
    // a Back button on the right; a hairline under it.
    const header = (title, icon, back) => {
      custom((c) => {
        if (icon) { c.beginPath(); c.arc(M + 26, 52, 26, 0, Math.PI * 2); c.fillStyle = 'rgba(255,201,60,0.14)'; c.fill(); drawIcon(c, icon, M + 26, 52, 30, C.accent); }
        caps(c, title, M + (icon ? 66 : 4), 53, 40, C.text, { weight: 900, track: 0.02, maxW: PW - 2 * M - 70 - (back ? 190 : 0) });
        c.fillStyle = hgrad(c, M, PW - M, 'rgba(255,255,255,0.18)', 'rgba(255,255,255,0.02)'); c.fillRect(M, 94, PW - 2 * M, 2);
      });
      if (back) btn('back', { x: PW - M - 160, y: 24, w: 160, h: 56 }, 'Back', back, { icon: 'back', size: 26 });
    };
    const hint = (text) => label(PW / 2, PH - 24, text, { align: 'center', size: 21, color: C.text3 });

    if (this.page === 'safety') {
      custom((c) => {
        const cx = PW / 2;
        c.beginPath(); c.moveTo(cx, 54); c.lineTo(cx + 46, 134); c.lineTo(cx - 46, 134); c.closePath();
        c.fillStyle = C.accent; c.fill();
        c.fillStyle = '#16120a'; c.font = font(900, 54); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('!', cx, 108);
      });
      label(PW / 2, PH * 0.29, 'Before you play', { align: 'center', size: 48, bold: true, weight: 900, color: C.text });
      label(PW / 2, PH * 0.4,
        'Clear at least 2.5 × 2.5 m — you will swing hard. Use a\nRoomscale boundary (Quest Settings › Boundary), as big as you can.\nA yellow ring marks the roomiest spot: step into it if you can.\nThen look where you want the bowler: this card comes with you.\nKeep pets/people away. Wrist strap on. No walking needed.',
        { align: 'center', size: 30, color: C.text2 });
      btn('ok', { x: PW * 0.3, y: PH * 0.76, w: PW * 0.4, h: 84 }, 'My space is clear', () => g.actions.safetyOk(), { variant: 'primary', icon: 'check', size: 32 });
      P.set(W, '');
    } else if (this.page === 'calibrate') {
      const cal = g.calib, adjust = cal.step === 'adjust';
      header('Bat calibration', 'calibrate');
      // Left: the pose, drawn. Right: the steps.
      const dw = 400, top = 116, dh = PH - 140 - 16 - top;
      custom((c) => {
        surface(c, M, top, dw, dh, 20, { top: '#16233b', bottom: '#111c30', lift: false });
        drawCalibPose(c, M, top, dw, dh, adjust ? s.batAngleDeg : null);
        surface(c, M + dw + 16, top, CW - dw - 16, dh, 20, { top: '#16233b', bottom: '#111c30', lift: false });
      });
      const steps = adjust
        ? [['Check the bat in your hand', 'it should sit as a bat does in your grip'], [`[L STICK] up / down: tilt ${signed(s.batAngleDeg, 0)}°`, 'until the blade hangs straight'], ['[A] save', '[B] capture again']]
        : [['Hold the [RIGHT] controller', 'like a bat handle: top hand, knuckles forward'], ['Let the bat hang straight down', 'face toward the bowler, in your stance'], ['Look at the bowler', 'head still, eyes level'], ['Press [A]', 'or the left trigger']];
      custom((c) => {
        const x0 = M + dw + 40, wmax = CW - dw - 70, rowH = Math.min(96, (dh - 30) / steps.length);
        steps.forEach(([t, sub], i) => {
          const y = top + 28 + i * rowH + rowH * 0.32;
          c.beginPath(); c.arc(x0 + 18, y, 18, 0, Math.PI * 2); c.fillStyle = 'rgba(255,201,60,0.18)'; c.fill();
          c.fillStyle = C.accent; c.font = font(900, 22); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(i + 1), x0 + 18, y + 1);
          drawRich(c, said(t), x0 + 50, y, 29, wmax - 50, 800);
          c.fillStyle = C.text3; c.textAlign = 'left';
          fillFit(c, said(sub), x0 + 50, y + 34, wmax - 50, 500, 22, 16, 'menu');
        });
      });
      const bw = (CW - 2 * 16) / 3, by = PH - 140, bh = 76;
      if (adjust) {
        btn('cal-redo', { x: M, y: by, w: bw, h: bh }, 'Recapture', () => g.actions.calibRedo(), { icon: 'refresh' });
        btn('cal-save', { x: M + bw + 16, y: by, w: bw, h: bh }, 'Save', () => g.actions.calibSave(), { active: true, variant: 'primary', icon: 'check' });
      } else {
        btn('cal-hand', { x: M, y: by, w: bw, h: bh }, s.batHand === 'left' ? 'I’m right-handed' : 'I’m left-handed', () => g.actions.hand('batHand', 'bowlArm'), { icon: 'swap' });
        btn('cal-cap', { x: M + bw + 16, y: by, w: bw, h: bh }, 'Capture now', () => g.actions.calibCapture(), { active: true, variant: 'primary', icon: 'calibrate' });
      }
      btn('cal-skip', { x: M + 2 * (bw + 16), y: by, w: bw, h: bh }, g.calibration ? 'Cancel' : 'Use default', () => g.actions.calibSkip());
      P.set(W, '');
    } else if (this.page === 'main') {
      const playing = !!g.session;
      // Header: the wordmark; Recenter (which way you face, too) on the right.
      custom((c) => {
        drawWordmark(c, M + 8, 50, 44);
        c.fillStyle = hgrad(c, M, PW - M, 'rgba(255,255,255,0.18)', 'rgba(255,255,255,0.02)'); c.fillRect(M, 94, CW, 2);
        caps(c, 'PLAY', M + 4, 116, 21, C.text3);
        caps(c, 'MORE', M + 4, 434, 21, C.text3);
      });
      const xr = g.input.xr, rw = xr ? 396 : 200;
      btn('recenter', { x: PW - M - rw, y: 22, w: rw, h: 56 }, xr ? 'Recenter · face this way' : 'Recenter', () => g.actions.recenter(), { icon: 'recenter', size: 24 });
      // Play modes: big cards -- the practice (four) over the games (four) -- and the rows under them,
      // all on one four-column grid (every edge shared: REVIEW13 #18).
      const G = 14, colW = (CW - 3 * G) / 4, colX = (c) => M + c * (colW + G), span = (c0, n) => ({ x: colX(c0), w: n * colW + (n - 1) * G });
      const chh = 136, cy0 = 130;
      const cardR = (i) => ({ ...span(i % 4, 1), y: cy0 + (i < 4 ? 0 : chh + 14), h: chh });
      const cur = playing ? (g.session.kind === 'match' && g.match && g.match.cup ? 'cup' : g.session.kind) : null, S = g.season;
      // (whom you meet: known before you start)
      const foe = SIDES[S.rival(s.team, s.rival)];
      const mode = (i, id, text, sub, icon, fn) => btn(id, cardR(i), text, fn, { variant: 'card', icon, sub, size: 26, subSize: i < 4 ? 20 : 22,     // (one title size for every tile: REVIEW14 #8)
        tag: cur === id || (id === 'nets' && cur === 'lesson') || (id === 'bnets' && cur === 'bowlnets') ? 'IN PLAY' : '' });
      mode(0, 'nets', 'Nets: Batting', cur === 'lesson' ? 'A lesson' : netsLine(s), 'bat', () => this.go(cur === 'lesson' ? 'lessons' : netsPageOf(s)));
      mode(1, 'bnets', 'Nets: Bowling', 'Bowl at a batter', 'ball', () => g.actions.play('bowlnets'));
      mode(2, 'catching', 'Catching', 'Skiers, steeplers', 'catch', () => this.go('catching'));
      mode(3, 'challenge', 'Challenges', 'Win the medals', 'medal', () => this.go('challenges'));
      mode(4, 'chase', 'Run Chase', `Chase ${chaseTarget(s.difficulty, s.overs, PITCHES[S.pitch(s.pitch)].par)} · ${s.overs} ov`, 'target', () => g.actions.play('chase'));
      mode(5, 'over', 'Bowl an Over', 'Defend a total', 'over', () => g.actions.play('over'));
      mode(6, 'match', 'Match', `${s.overs} ov · ${foe.name}`, 'stumps', () => g.actions.play('match'));
      mode(7, 'cup', 'Crease Cup', cupLine(S), 'trophy', () => this.go('cup'));
      // Secondary.
      const sy = 450, sh = 60;
      // (How to play is lit green until you have seen it)
      const fw = (CW - 4 * 12) / 5, five = (i) => ({ x: M + i * (fw + 12), y: sy, w: fw, h: sh });
      btn('howto', five(0), 'How to play', () => this.go('howto'), { active: !s.seenHowTo, size: 23 });
      btn('teams', five(1), `Teams · ${s.team}`, () => this.go('teams'), { size: 23 });
      // (a game going on has its charts; else the batting coach: lessonsPage.js)
      if (playing && hasCharts(g, false)) btn('charts', five(2), 'Charts', () => { this.chartsFrom = 'main'; this.go('charts'); }, { size: 23, icon: 'chart' });
      else btn('lessons', five(2), 'Lessons', () => this.go('lessons'), { size: 23 });
      btn('records', five(3), 'Records', () => this.go('records'), { size: 23 });
      btn('settings', five(4), 'Settings', () => this.go('settings'), { size: 23 });
      // Primary row: back into the game, or mixed reality.
      const py = 526, ph = 70;
      if (playing && g.session.isBowling) {
        const ok = g.session.canChangeBowler();
        btn('resume', { ...span(0, 2), y: py, h: ph }, 'Resume', () => this.closeMenu(), { active: true, variant: 'primary', icon: 'play', size: 30 });
        btn('bowler', { ...span(2, 1), y: py, h: ph }, ok ? 'Change bowler' : 'Bowler: next over', () => this.go('bowler'), { disabled: !ok, icon: 'swap', size: 26 });
        btn('quit', { ...span(3, 1), y: py, h: ph }, 'End this game', () => g.actions.quit(), { variant: 'danger', icon: 'exit', size: 26 });
      } else if (playing) {
        btn('resume', { ...span(0, 2), y: py, h: ph }, 'Resume', () => this.closeMenu(), { active: true, variant: 'primary', icon: 'play', size: 30 });
        btn('calib', { ...span(2, 1), y: py, h: ph }, 'Calibrate bat', () => g.actions.calibrate(), { icon: 'calibrate', size: 25 });
        btn('quit', { ...span(3, 1), y: py, h: ph }, 'End this game', () => g.actions.quit(), { variant: 'danger', icon: 'exit', size: 25 });
      } else {
        // (a game left half-way, the cup's or another, is what the green button is for: the newer of the two)
        const A = S.saved.game, B = S.saved.cupGame, slot = B && (!A || (B.when || 0) >= (A.when || 0)) ? 'cupGame' : A ? 'game' : null, sv = slot && S.saved[slot];
        if (sv) btn('carry', { ...span(0, 2), y: py, h: ph }, `Carry on: ${describeGame(sv, true)}`, () => g.actions.resume(slot), { active: true, variant: 'primary', icon: 'play', size: 26 });
        btn('mr', { ...span(sv ? 2 : 0, sv ? 1 : 3), y: py, h: ph }, sv ? 'Mixed reality' : g.mr ? 'Mixed reality: re-place the stumps' : (g.input.xr ? 'Switch to mixed reality nets' : 'Mixed reality nets (in headset)'), () => g.actions.mr(), { icon: 'mr', size: sv ? 25 : 27 });
        btn('calib', { ...span(3, 1), y: py, h: ph }, 'Calibrate bat', () => g.actions.calibrate(), { icon: 'calibrate', size: 25 });
      }
      hint(g.input.xr ? said('Point with either controller · trigger selects · click the left stick to close') : 'Click to select · Esc / M closes the menu');
      P.set(W, '');
    } else if (this.page === 'teams' || this.page === 'cup' || this.page === 'records') {
      const h = { P, M, CW, PW, PH, btn, step, label, custom, header, hint };
      if (this.page === 'teams') teamsPage(this, h); else if (this.page === 'cup') cupPage(this, h); else recordsPage(this, h);
      P.set(W, '');
    } else if (this.page === 'charts') {
      chartsPage(this, { P, M, CW, PW, PH, btn, step, label, custom, area, header, hint });
      P.set(W, '');
    } else if (this.page === 'challenges') {
      challengesPage(this, { P, M, CW, PW, PH, btn, step, label, custom, header, hint });
      P.set(W, '');
    } else if (this.page === 'lessons') {
      lessonsPage(this, { P, M, CW, PW, PH, btn, step, label, custom, header, hint });
      P.set(W, '');
    } else if (this.page === 'howto') {
      const tab = this.howTab || 0;
      // Each action: the controller with its button lit (or an icon), what it is, what it does.
      const pages = [
        ['Batting', 'bat', [
          { hand: 'R', title: 'YOUR BAT', text: 'The right controller is the bat. Face square: along the ground; open: in the air.' },
          { hand: 'R', button: 'trigger', title: 'STEP OUT', text: 'Hold: stride down the pitch. More power, harder to time; miss and you can be stumped.' },
          { hand: 'R', button: 'grip', title: 'SWEEP', text: 'Hold and swing low. Swing to the off side for the reverse sweep.' },
          { hand: 'R', button: 'trigger', button2: 'grip', title: 'SLOG-SWEEP', text: 'Trigger and grip together: come down the pitch and slog-sweep.' },
          { hand: 'L', button: 'stick', title: 'MOVE', text: 'Left stick, or really step: move about in your crease.' },
          { hand: 'L', button: 'trigger', title: 'NEXT BALL', text: 'Ball dead? The left trigger skips the rest (and the replay).' },
        ]],
        ['Running', 'run', [
          { hand: 'L', button: 'a', title: 'RUN', text: 'X to run, X again for another. Your partner calls YES or NO.' },
          { hand: 'L', button: 'b', title: 'GO BACK', text: 'Y turns the batters back.' },
          { hand: 'L', button: 'trigger', title: 'DIVE', text: 'Hold the left trigger to dive for the line.' },
          { hand: 'R', button: 'a', title: 'REVIEW', text: 'Given out LBW? A sends it to the third umpire.' },
          { hand: 'R', button: 'b', title: 'LAST BALL AGAIN', text: 'Between balls, B shows the last ball again.' },
          { icon: 'ball', title: 'NO BALL', text: 'The next ball is a FREE HIT: you can only be run out off it.' },
        ]],
        ['Bowling', 'ball', [
          { hand: 'R', button: 'grip', title: 'RUN IN', text: 'Hold grip (or left trigger) to run in. Let go early to pull out.' },
          { hand: 'R', button: 'trigger', title: 'BOWL', text: 'Hold the trigger, bowl overarm, let go in your stride. Arm + run-up = pace.' },
          { hand: 'R', button: 'ab', title: 'DELIVERY', text: 'A / B: next / previous delivery, on the card. Pick your bowler each over.' },
          { hand: 'L', button: 'stick', title: 'AIM', text: 'Move the target on the pitch.' },
          { hand: 'R', button: 'stickX', title: 'LOOK', text: 'Right stick: look around. Click it to face forward.' },
          { icon: 'stumps', title: 'THE CREASE', text: 'Land behind the popping crease, or it is a no-ball.' },
        ]],
        ['Fielding', 'glove', [
          { hand: 'both', title: 'CATCH', text: 'Time slows and you are the fielder: get a hand to the ball. No button.' },
          { hand: 'R', button: 'a', title: 'TO KEEPER', text: 'Once a fielder has it, A throws to the keeper.' },
          { hand: 'R', button: 'b', title: "BOWLER'S END", text: "B throws to the bowler's end. Beat the batter home: run out." },
          { icon: 'glove', title: 'STUMPING', text: 'Bowl slow and they come down the pitch: beat the bat and the keeper stumps them.' },
          { hand: 'R', button: 'a', title: 'REVIEW', text: 'Turned-down LBW? A reviews it.' },
          { hand: 'L', button: 'click', title: 'MENU', text: 'Click the left stick: the menu (play pauses).' },
        ]],
        ['Games', 'trophy', [
          { icon: 'shirt', title: 'YOUR SIDE', text: 'Teams: who you play for and whom you meet. Eight sides, each good at something else.' },
          { icon: 'trophy', title: 'CREASE CUP', text: 'Three group games, a semi-final, the final. Win it and lift the trophy.' },
          { icon: 'bat', title: 'LESSONS', text: 'Eight strokes: watch it, play it with a see-through bat, then six balls on your own.' },
          { icon: 'medal', title: 'CHALLENGES', text: 'Twelve short tasks with bat, ball and hands: bronze, silver and gold, at each level.' },
          { icon: 'play', title: 'LONGER GAMES', text: 'Settings, Overs: 1 to 20 a side. Stop when you like: the green button carries on.' },
          { icon: 'stumps', title: 'RECORDS', text: 'Your bests and 24 milestones, kept in this browser.' },
        ]],
      ];
      const done = () => { s.seenHowTo = true; g.saveSettings(); this.go('main'); };
      header('How to play', 'help', done);
      const tw = (CW - (pages.length - 1) * 12) / pages.length;
      pages.forEach((pg, i) => btn('tab' + i, { x: M + i * (tw + 12), y: 110, w: tw, h: 56 }, pg[0], () => { this.howTab = i; this.go('howto'); }, { active: i === tab, variant: 'tab', icon: pg[1], size: 24 }));
      const tiles = pages[tab][2];
      custom((c) => {
        const top = 180, gap = 12, cols = 2, rows = Math.ceil(tiles.length / cols);
        const tw2 = (CW - gap) / cols, th = (PH - 46 - top - gap * (rows - 1)) / rows;
        const left = (tab < 2 ? s.batHand : s.bowlArm) === 'left';       // (batting and running, bowling and fielding: each its own hand)
        tiles.forEach((t, i) => drawHowTile(c, M + (i % cols) * (tw2 + gap), top + Math.floor(i / cols) * (th + gap), tw2, th, t, left));
      });
      hint('Buttons are for the Touch controllers · the page beside the pitch says the desktop keys');
      P.set(W, '');
    } else if (this.page === 'catching') {
      // Catching practice: the drills, as cards; the level is the game's difficulty (Settings).
      header('Catching practice', 'catch', () => this.go('main'));
      const lv = s.difficulty, rad = Math.round(CATCH_LEVELS[lv].radius * CONFIG.catching.handRadius * CONFIG.catching.oneHand * 100);     // (one hand's reach)
      const ch = 150, y0 = 118;
      const R = (i) => (i === 0 ? { x: M, y: y0, w: CW, h: 120 } : { x: M + ((i - 1) % 2) * ((CW - 14) / 2 + 14), y: y0 + 134 + Math.floor((i - 1) / 2) * (ch - 30 + 14), w: (CW - 14) / 2, h: ch - 30 });
      const cur = g.session && g.session.kind === 'catching' ? g.session.drill : null;
      Object.keys(CATCH_DRILLS).forEach((k, i) => {
        const d = CATCH_DRILLS[k];
        btn('drill-' + k, R(i), d.name, () => g.actions.catching(k), { variant: 'card', icon: i === 0 ? 'catch' : 'ball', sub: d.sub, size: 26, subSize: 20, tag: cur === k ? 'IN PLAY' : '' });   // (the practice cards' sizes: clear of the icon on a 120 high card)
      });
      label(PW / 2, y0 + 134 + 2 * (ch - 30 + 14) + 26, `${CATCH_SET} balls a set · level: ${lv} (Settings) · hand reach ${rad} cm · two hands are safer`, { align: 'center', size: 23, color: C.text2, maxW: CW });
      hint(g.input.xr ? said('You stand where the ball is going: no walking, just reach · Y: menu') : 'Mouse: your hand · Esc: menu');
      P.set(W, '');
    } else if (this.page === 'machine' || this.page === 'netbowler') {
      (this.page === 'machine' ? machinePage : netBowlerPage)(this, { P, M, CW, PW, PH, btn, step, tog, label, custom, header, hint });
      P.set(W, '');
    } else if (this.page === 'settings' || this.page === 'vision') {
      const vision = this.page === 'vision';
      const tab = vision ? 'vision' : this.setTab;
      header('Settings', 'gear', vision ? () => this.go('settings') : () => this.go('main'));
      // Tabs, sized to their words.
      { const tw = SET_TABS.map(([, t]) => { const c = P.ctx; c.font = font(700, 24); return c.measureText(t).width + 44; });
        const k = (CW - (SET_TABS.length - 1) * 8) / tw.reduce((a, b) => a + b, 0);
        let x = M;
        SET_TABS.forEach(([id, t], i) => {
          const w = tw[i] * k;
          const go = id === 'vision' ? () => this.go('vision') : () => { this.setTab = id; this.go('settings'); };
          btn(id === 'vision' ? 'vision' : 'stab-' + id, { x, y: 108, w, h: 54 }, id === 'vision' && s.vision.on ? 'Vision · on' : t, go, { variant: 'tab', active: tab === id, size: 24 });
          x += w + 8;
        }); }
      const y0 = 178;
      if (!vision) {
        // One full-width row per setting (label, a line of what it does, the control).
        const rows = [];
        const add = (kind, id, labelT, desc, extra) => rows.push({ kind, id, label: labelT, desc, ...extra });
        if (tab === 'gameplay') {
          add('step', 'diff', 'Difficulty', 'How good the bowlers, batters and fielders are', { value: s.difficulty, dec: () => g.actions.difficulty(-1), inc: () => g.actions.difficulty(1) });
          add('step', 'overs', 'Overs', `Length of a run chase or match innings: ${wicketsForOvers(s.overs)} wickets a side`, { value: String(s.overs), dec: () => stepOvers(g, -1), inc: () => stepOvers(g, 1) });
          add('step', 'pitch', 'Pitch', PITCHES[s.pitch] ? pitchLine(s.pitch) : 'Whatever the day brings: a different one each game', { value: PITCHES[s.pitch] ? PITCHES[s.pitch].short.toLowerCase() : 'surprise me', dec: () => g.actions.cycle('pitch', PITCH_PICKS, -1), inc: () => g.actions.cycle('pitch', PITCH_PICKS, 1) });
          add('step', 'time', 'Time of day', TIME_TELL[s.time] || TIME_TELL.surprise, { value: GAME_TIMES[s.time] ? GAME_TIMES[s.time].name : 'surprise me', dec: () => g.actions.cycle('time', TIME_PICKS, -1), inc: () => g.actions.cycle('time', TIME_PICKS, 1) });
          add('step', 'replay', 'Replays', 'A replay from the bowler’s end', { value: REPLAY_NAMES[s.replay] || s.replay, dec: () => g.actions.cycle('replay', REPLAYS, -1), inc: () => g.actions.cycle('replay', REPLAYS, 1) });
          add('step', 'cere', 'Ceremonies', 'Toss, walk-out, wicket and result scenes', { value: CEREMONY_NAMES[s.ceremonies] || 'full', dec: () => g.actions.cycle('ceremonies', CEREMONIES, -1), inc: () => g.actions.cycle('ceremonies', CEREMONIES, 1) });
        } else if (tab === 'ball') {
          add('tog', 'trail', 'Ball trail', 'A streak behind the ball in flight', { on: s.trail, fn: () => g.actions.toggle('trail') });
          add('tog', 'boost', 'Big ball', 'The ball never looks smaller than a dot far away', { on: s.ballBoost, fn: () => g.actions.toggle('ballBoost') });
          add('tog', 'finder', 'Ball finder', 'Arrow, halo and landing ring after a hit', { on: s.ballFinder, fn: () => g.actions.toggle('ballFinder') });
        } else if (tab === 'batting') {
          add('cyc', 'batHand', 'You bat', 'Left-handed: the bat in your left hand, the off side on your left', { value: s.batHand === 'left' ? 'left-handed' : 'right-handed', fn: () => g.actions.hand('batHand') });
          add('step', 'contact', 'Contact assist', 'Helps the bat find the ball', { value: s.contactAssist, dec: () => g.actions.cycle('contactAssist', CONTACT, -1), inc: () => g.actions.cycle('contactAssist', CONTACT, 1) });
          add('step', 'batAngle', 'Bat angle', 'Tilt of the bat in your hand', { value: `${signed(s.batAngleDeg, 0)}°`, dec: () => g.actions.setting('batAngleDeg', -2, -30, 30), inc: () => g.actions.setting('batAngleDeg', 2, -30, 30) });
          add('step', 'batReach', 'Bat reach', 'How far the bat sits out from your body', { value: `${Math.round((s.batReach || 0) * 100)} cm`, dec: () => g.actions.setting('batReach', -0.02, 0, 0.2), inc: () => g.actions.setting('batReach', 0.02, 0, 0.2) });
          add('step', 'batSpeed', 'Bat power', 'How hard your swing hits the ball', { value: `×${s.batSpeedMultiplier.toFixed(2)}`, dec: () => g.actions.setting('batSpeedMultiplier', -0.05, 0.7, 2.5), inc: () => g.actions.setting('batSpeedMultiplier', 0.05, 0.7, 2.5) });
          const gx = s.guardX;
          const guardName = gx < -0.08 ? 'leg' : gx < -0.02 ? 'mid-leg' : gx < 0.03 ? 'middle' : 'mid-off';
          add('step', 'guard', 'Guard', 'Where you take your stance on the crease', { value: `${guardName} ${gx >= 0 ? '+' : ''}${Math.round(gx * 100)}cm`, dec: () => g.actions.setting('guardX', -0.03, -0.2, 0.15), inc: () => g.actions.setting('guardX', 0.03, -0.2, 0.15) });
          add('tog', 'calls', 'Partner’s calls', 'Yes, no or wait: he tells you whether there is a run in it', { on: s.partnerCalls !== false, fn: () => g.actions.toggle('partnerCalls') });
          add('tog', 'sweepDrop', 'Sweep view drop', 'Holding sweep lowers your view to a kneeling sweeper’s', { on: s.sweepDrop !== false, fn: () => g.actions.toggle('sweepDrop') });
        } else if (tab === 'bowling') {
          add('cyc', 'bowlArm', 'You bowl', 'Left-arm: the ball in your left hand, over the wicket from the other side', { value: s.bowlArm === 'left' ? 'left-arm' : 'right-arm', fn: () => g.actions.hand('bowlArm') });
          add('step', 'pace', 'Bowl pace', 'Speed your arm action turns into', { value: `×${s.paceMultiplier.toFixed(2)}`, dec: () => g.actions.setting('paceMultiplier', -0.1, 1.0, 5), inc: () => g.actions.setting('paceMultiplier', 0.1, 1.0, 5) });
          add('tog', 'marker', 'Aim marker', said('The ball pitches on the target (left stick moves it). Off: where you throw it', s.bowlArm === 'left'), { on: s.aimMarker, fn: () => g.actions.toggle('aimMarker') });
          add('tog', 'runup', 'Run-up', 'Run in to bowl; off: bowl from the crease', { on: s.runUp, fn: () => g.actions.toggle('runUp') });
          add('cyc', 'feel', 'Deliveries', 'Choose them, or let your wrist decide', { value: s.bowlByFeel ? 'by wrist action' : said('pick with A/B', s.bowlArm === 'left'), fn: () => g.actions.toggle('bowlByFeel') });
          add('cyc', 'relcal', 'Calibrate release', 'Bowl a few balls to learn your release', { value: 'start', fn: () => g.actions.bowlCalib() });
        } else if (tab === 'view') {
          add('step', 'view', 'View', 'Where you see the game from', { value: VIEW_NAMES[s.view] || s.view, dec: () => g.actions.cycle('view', VIEWS, -1), inc: () => g.actions.cycle('view', VIEWS, 1), vw: 300 });
          add('tog', 'body', 'Own body', 'A faint body when you look down', { on: s.ownBody, fn: () => g.actions.toggle('ownBody') });
          add('cyc', 'turn', 'Turn with the stick', 'The bat hand’s stick turns you: smooth, snap, or off (turn for real)', { value: s.turn, fn: () => g.actions.cycle('turn', TURNS, 1) });
          add('step', 'quality', 'Graphics', 'Auto keeps the frame rate; or fix a level', { value: qualityName(g, s.quality), dec: () => g.actions.cycle('quality', QUALITY_NAMES, -1), inc: () => g.actions.cycle('quality', QUALITY_NAMES, 1), vw: 300 });
          add('step', 'sharpness', 'Sharpness', 'Standard is the headset\'s full resolution. From your next time in VR', { value: sharpName(g, s.sharpness), dec: () => g.actions.cycle('sharpness', SHARPNESS_NAMES, -1), inc: () => g.actions.cycle('sharpness', SHARPNESS_NAMES, 1), vw: 300 });
          add('tog', 'perfPanel', 'Performance panel', perfLine(g), { on: s.debugFrames, fn: () => g.actions.toggle('debugFrames') });
        } else if (tab === 'audio') {
          add('cyc', 'sound', 'Sound', 'Crowd, bat and ball; the commentators', { value: !s.sound ? 'off' : s.commentary ? 'sound + commentary' : 'sound, no commentary', fn: () => g.actions.soundCycle() });
          const vol = (k, id, label, desc) => add('step', id, label, desc, { value: `${Math.round((s[k] ?? 1) * 100)}%`, dec: () => g.actions.setting(k, -0.1, 0, 1), inc: () => g.actions.setting(k, 0.1, 0, 1) });
          vol('volMaster', 'volM', 'Volume', 'Everything together');
          vol('volCrowd', 'volC', 'Crowd', 'The stands: murmur, reactions, chants');
          vol('volEffects', 'volE', 'Effects', 'Bat, ball, stumps, footsteps; the menu');
          vol('volCommentary', 'volV', 'Commentary', 'The two commentators');
          add('step', 'hap', 'Haptics', 'Controller buzz on contact and catches', { value: `${Math.round(s.hapticsScale * 100)}%`, dec: () => g.actions.setting('hapticsScale', -0.25, 0, 1), inc: () => g.actions.setting('hapticsScale', 0.25, 0, 1) });
        }
        // (each row its label and control, >= 22 px; what it does in one help line under them, for the row
        // the laser is on: REVIEW14 #8 -- a line of 13-16 px under every label was ~9-13 px in the headset)
        const gap = rows.length > 6 ? 6 : 10, avail = PH - 104 - y0, rh = Math.min(74, (avail - (rows.length - 1) * gap) / rows.length);
        const fs = Math.max(22, Math.min(28, Math.round(rh * 0.42))), help = {};
        rows.forEach((r, i) => {
          const rect = { x: M, y: y0 + i * (rh + gap), w: CW, h: rh };
          const sz = { labelSize: fs, size: fs, stateSize: fs - 1 };
          help[r.id] = r.desc;
          if (r.kind === 'step') step(r.id, rect, r.label, r.value, r.dec, r.inc, { vw: r.vw || 250, ...sz });
          else if (r.kind === 'tog') tog(r.id, rect, r.label, r.on, r.fn, sz);
          else btn(r.id, rect, r.label, r.fn, { value: r.value, label: r.label, ...sz });
        });
        custom((c) => {
          const id = P.hover ? P.hover.split(':')[0] : null, d = id && help[id];
          c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = d ? C.text : C.text3;
          fillFit(c, d || 'Point at a setting: what it does shows here', PW / 2, PH - 62, CW - 20, d ? 600 : 500, 24, 21, 'menu');
        });
        // (the frame rate and the controllers' velocity source are on the performance panel)
        label(PW - M, PH - 24, `v${g.version}`, { align: 'right', size: 20, color: C.text3 });
        // (in the headset Esc means nothing, and with no game on there is no game to go back to: the header's Back)
        if (g.session) hint(g.input.xr ? said('Y: back to the game') : 'Esc: back to the game');
      } else {
        const v = s.vision, cw = (CW - 16) / 2, rh = 47, gap = 6;     // (clear of the two lines under them)
        const R = (c, r) => ({ x: M + c * (cw + 16), y: y0 + r * (rh + gap), w: cw, h: rh });
        const dz = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(2)}`;
        const info = g.vision && g.vision.info;
        const blur = info && info.eyes && info.eyes.length === 2 ? `left ${info.eyes[0] ? info.eyes[0].radius.toFixed(1) : 0} px · right ${info.eyes[1] ? info.eyes[1].radius.toFixed(1) : 0} px` : '–';
        for (const [col, eye, name] of [[0, 'L', 'Left'], [1, 'R', 'Right']]) {
          const rx = v[eye];
          step(`sph${eye}`, R(col, 0), `${name} sphere`, dz(rx.sph), () => g.actions.vision('sph', -0.25, -10, 6, eye), () => g.actions.vision('sph', 0.25, -10, 6, eye), { vw: 120, labelSize: 21, size: 21 });
          step(`cyl${eye}`, R(col, 1), `${name} cylinder`, dz(rx.cyl), () => g.actions.vision('cyl', -0.25, -6, 6, eye), () => g.actions.vision('cyl', 0.25, -6, 6, eye), { vw: 120, labelSize: 21, size: 21 });
          step(`axis${eye}`, R(col, 2), `${name} axis`, `${Math.round(rx.axis)}°`, () => g.actions.vision('axis', -5, -5, 185, eye), () => g.actions.vision('axis', 5, -5, 185, eye), { vw: 120, labelSize: 21, size: 21 });
        }
        step('tune', R(0, 3), 'Fine tune', `${dz(v.tune)} D`, () => g.actions.vision('tune', -0.25, -2, 2), () => g.actions.vision('tune', 0.25, -2, 2), { vw: 130, labelSize: 21, size: 21 });
        step('pupil', R(1, 3), 'Pupil', `${v.pupil.toFixed(1)} mm`, () => g.actions.vision('pupil', -0.5, 2, 7), () => g.actions.vision('pupil', 0.5, 2, 7), { vw: 130, labelSize: 21, size: 21 });
        step('strength', R(0, 4), 'Strength', `${Math.round(v.strength * 100)}%`, () => g.actions.vision('strength', -0.25, 0.25, 1), () => g.actions.vision('strength', 0.25, 0.25, 1), { vw: 130, labelSize: 21, size: 21 });
        step('steps', R(1, 4), 'Quality (GPU)', `${v.steps} step${v.steps > 1 ? 's' : ''}/frame`, () => g.actions.vision('steps', -1, 1, 6), () => g.actions.vision('steps', 1, 1, 6), { vw: 160, labelSize: 21, size: 21 });
        step('region', R(0, 5), 'Area', `${Math.round(v.region * 100)}%`, () => g.actions.vision('region', -0.05, 0.3, 0.9), () => g.actions.vision('region', 0.05, 0.3, 0.9), { vw: 130, labelSize: 21, size: 21 });
        step('dist', R(1, 5), 'Headset focus', `${v.imageDist.toFixed(1)} m`, () => g.actions.vision('imageDist', -0.1, 0.8, 3), () => g.actions.vision('imageDist', 0.1, 0.8, 3), { vw: 130, labelSize: 21, size: 21 });
        const by = y0 + 6 * (rh + gap) + 2, bw = (CW - 2 * 12) / 3;
        tog('von', { x: M, y: by, w: bw, h: 54 }, 'Correction', v.on, () => g.actions.visionToggle(), { stateSize: 21 });
        btn('vab', { x: M + bw + 12, y: by, w: bw, h: 54 }, g.vision && !g.vision.show ? 'Showing: without' : 'Showing: with', () => { g.actions.visionCompare(); this.refresh(); }, { size: 24, icon: 'swap' });
        btn('vcopy', { x: M + 2 * (bw + 12), y: by, w: bw, h: 54 }, 'Left eye = right eye', () => g.actions.visionCopyEye(), { size: 24 });
        label(PW / 2, PH - 52, `Your glasses' prescription. A help, not glasses. Blur: ${blur} · ${Math.round(g.stats.fps)} fps`, { align: 'center', size: 20, color: C.text2 });
        hint(said('Look at the chart on the right. Sphere/cylinder/axis as written on your prescription.'));
      }
      P.set(W, '');
    } else if (this.page === 'bowler') {
      // The tick marks who bowls: the bowler you just picked (shown for a
      // moment before the page closes), else the current one. Hover is blue.
      const ses = g.session, cur = ses && ses.isBowling ? ses.bowler.key : s.bowlerType, kinds = (ses && ses.kinds) || PLAYER_BOWLER_ORDER;     // (a challenge may be for some of them only)
      const chosen = this.pendingPick ? this.pendingPick.key : cur;
      const canChange = !ses || !ses.canChangeBowler || ses.canChangeBowler();
      // (a match: your field too, in a row under the bowlers -- picking the bowler closes the page)
      const field = !!(ses && ses.isBowling && ses.field && ses.setField);
      header(field ? 'Your bowler and field' : 'Choose your bowler', 'ball');
      // (what he bowls on)
      if (ses && ses.innings && ses.pitch) { const [n, t] = pitchLine(ses.pitch.key, wearOf(ses)).split(': '); label(PW - M, 38, n.toUpperCase(), { align: 'right', size: 25, weight: 900, bold: true, color: C.accentHi, maxW: 310 }); label(PW - M, 70, t, { align: 'right', size: 22, color: C.text2, maxW: 310 }); }
      const cw = (CW - 16) / 2, chh = field ? 172 : 196, y0 = field ? 110 : 116;
      PLAYER_BOWLER_ORDER.forEach((k, i) => {
        const b = playerBowler(k), r = { x: M + (i % 2) * (cw + 16), y: y0 + Math.floor(i / 2) * (chh + 16), w: cw, h: chh }, here = k === chosen, off = (!canChange && k !== cur) || !kinds.includes(k);
        const ru = CONFIG.bowling.runUp[k], tw = r.w - 44, ink = (col) => (off ? C.text3 : col);
        btn('bw-' + k, r, '', () => this.pickBowler(k), { active: here, disabled: off });
        custom((c) => {
          c.globalAlpha = off ? 0.4 : 1;
          c.beginPath(); c.arc(r.x + 44, r.y + 46, 24, 0, Math.PI * 2);
          c.fillStyle = here ? 'rgba(255,255,255,0.22)' : 'rgba(255,201,60,0.16)'; c.fill();
          c.fillStyle = here ? '#fff' : C.accent; c.font = font(900, 28); c.textAlign = 'center'; c.textBaseline = 'middle';
          c.fillText(String(i + 1), r.x + 44, r.y + 47);
          if (here) drawIcon(c, 'check', r.x + r.w - 40, r.y + 46, 40, '#ffffff', { weight: 3.2 });
          c.globalAlpha = 1;
        });
        label(r.x + 82, r.y + 46, b.label, { size: 40, bold: true, weight: 900, color: here ? '#ffffff' : ink(C.text), maxW: tw - 120 });
        label(r.x + 24, r.y + (field ? 90 : 98), `${b.pace[0]}–${b.pace[1]} km/h · run-up ${ru.length} m`, { size: 26, weight: 700, color: here ? '#ffffff' : ink(C.accentHi), maxW: tw });
        const names = b.deliveryList.map((d) => d.label);
        const lines = names.length > 4 ? [names.slice(0, 3).join(' · '), names.slice(3).join(' · ')] : [names.slice(0, 2).join(' · '), names.slice(2).join(' · ')];
        label(r.x + 24, r.y + (field ? 124 : 138), lines.filter(Boolean).join('\n'), { size: 23, color: here ? 'rgba(255,255,255,0.9)' : ink(C.text2), maxW: tw, maxH: field ? 56 : r.h - 138 + 6 });
      });
      if (field) {
        const fy = y0 + 2 * chh + 16 + 14, lw = 84, n = YOUR_FIELDS.length, fw = (CW - lw - 8 * (n - 1)) / n;
        label(M, fy + 29, 'Field', { size: 27, bold: true, weight: 900, color: C.text });
        YOUR_FIELDS.forEach((k, i) => btn('fld-' + k, { x: M + lw + i * (fw + 8), y: fy, w: fw, h: 58 }, FIELDS[k].label, () => { ses.setField(k); this.refresh(); }, { active: ses.fieldKey === k, size: 25 }));
      }
      const pp = field && ses.field.logic.powerplay, some = kinds.length < PLAYER_BOWLER_ORDER.length;
      const note = !canChange ? 'You can change bowler at the start of the next over'
        : some ? `${ses.challenge ? ses.challenge.def.name : 'Here'}: ${kinds.map((k) => playerBowler(k).label.toLowerCase()).join(' or ')} only · pick your bowler to start the over`
        : pp ? 'Powerplay: only two men back · pick your bowler to start the over'
          : field ? `${FIELDS[ses.fieldKey].tip[0].toUpperCase()}${FIELDS[ses.fieldKey].tip.slice(1)} · pick your bowler to start the over`
            : ses && ses.innings ? 'Pick for this over · your mark is behind you' : 'Pick a bowler · change any time from the menu';
      label(PW / 2, PH - (field ? 38 : 50), note, { align: 'center', size: field ? 25 : 27, color: canChange ? (pp ? C.accentHi : C.text2) : C.warn, maxW: PW - 60 });
      P.set(W, '');
    } else if (this.page === 'result') {
      const r = g.resultInfo || { title: 'Done', lines: [] };
      const lines = r.lines.filter(Boolean);
      if (r.compact) { this.buildCompact(W, r, btn, custom); P.set(W, ''); return; }
      // A match that is over: its two innings (modes.js), or one of them in full (resView 1, 2); else the innings
      // just played.
      const ses = g.session, pair = r.innings || null, view = pair ? this.resView || 0 : 0;
      const inn = pair ? (view ? pair[view - 1] : null) : ses && ses.innings && ses.innings.card ? ses.innings : null;
      const color = r.color || C.accent;
      const sub = !pair && (inn || r.catching || r.challenge || r.lesson) ? lines[0] : null;
      const cta = lines.filter((l) => /^Now /.test(l)).join(' ');
      // Result banner.
      custom((c) => {
        const bx = M, by = 22, bw = CW, bh = sub ? 116 : 96;
        shadow2(c, () => { slant(c, bx, by, bw, bh, 26); c.fillStyle = shade(color, -0.62); c.fill(); });
        c.save(); slant(c, bx, by, bw, bh, 26); c.clip();
        c.fillStyle = hgrad(c, bx, bx + bw, shade(color, -0.55), shade(color, -0.78)); c.fillRect(bx, by, bw, bh);
        c.fillStyle = vgrad(c, by, by + bh, 'rgba(255,255,255,0.12)', 'rgba(255,255,255,0)'); c.fillRect(bx, by, bw, bh * 0.5);
        c.fillStyle = color; c.fillRect(bx, by, 40, bh);
        c.restore();
        c.fillStyle = color; c.fillRect(bx + 26, by + bh - 4, bw - 52, 4);
        const tr = fitText(c, r.title, { maxW: bw - 120, size: 54, min: 30, weight: 900 });
        c.save(); c.translate(bx + 70, by + (sub ? 44 : bh / 2)); c.transform(1, 0, -0.1, 1, 0, 0);
        c.fillStyle = '#ffffff'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(r.title, 0, 2); c.restore();
        c.textAlign = 'left'; c.fillStyle = 'rgba(255,255,255,0.88)';
        if (sub) fillFit(c, sub, bx + 72, by + 92, bw - 120, 600, 28, 18, 'menu');
        void tr;
      });
      const bodyTop = sub ? 158 : 138, btnY = PH - 98;
      // (under it: what comes next, or the player of the match, the cup, the milestones of this game)
      const feet = cta || view || r.choices || r.challenge || r.lesson ? [] : footLines(r, r.toss || r.catching ? [] : g.season.fresh);
      const foot = cta ? 52 : feet.length ? 10 + feet.length * FOOT : 16;
      const body = { x: M + 4, y: bodyTop, w: CW - 8, h: btnY - bodyTop - foot };
      if (r.challenge) custom((c) => drawChallengeBody(c, body, r.challenge));
      else if (r.lesson) custom((c) => drawLessonBody(c, body, r.lesson));
      else if (r.catching) custom((c) => drawCatchBody(c, body, r.catching));
      else if (r.toss && !inn) custom((c) => drawTossBody(c, body, r, lines));
      else if (pair && !view) custom((c) => drawMatchCard(c, body, { pair, win: r.winner, superOver: r.superOver }));
      else if (inn) custom((c) => drawCard(c, body, inn));
      else custom((c) => drawResultBody(c, body, { lines }));
      if (cta) label(PW / 2, btnY - 28, cta, { align: 'center', size: 27, weight: 800, bold: true, color: C.accentHi, maxW: CW });
      else if (feet.length) custom((c) => drawFoot(c, feet, M, CW, btnY - 5));
      const bh = 76, four = () => (i) => ({ x: M + i * ((CW - 42) / 4 + 14), y: btnY, w: (CW - 42) / 4, h: bh });
      const charts = (R) => btn('charts', R, 'Charts', () => { this.chartsFrom = 'result'; this.go('charts'); }, { icon: 'chart', size: 26, disabled: !hasCharts(g, true) });
      if (r.choices) {
        const n = Math.max(2, r.choices.length + 1), bw = (CW - (n - 1) * 14) / n;
        const Rr = (i) => ({ x: M + i * (bw + 14), y: btnY, w: bw, h: bh });
        r.choices.forEach((ch, i) => btn('choice' + i, Rr(i), ch.text, ch.fn, { active: true, variant: 'primary', size: 30 }));
        btn('menu', Rr(Math.max(1, r.choices.length)), 'Main menu', () => g.actions.quit(), { icon: 'home', size: 28 });
      } else if (r.challenge) {
        // A challenge: again, the next one, all of them, the menu.
        const n = r.challenge, at = four();
        btn('again', at(0), 'Again', () => g.actions.again(), { active: true, variant: 'primary', icon: 'refresh', size: 30 });
        btn('nextch', at(1), 'Next one', () => g.actions.challenge(n.next), { icon: 'next', size: 27 });
        btn('allch', at(2), 'Challenges', () => { this.chTab = null; g.actions.page('challenges'); }, { icon: 'medal', size: 27 });
        btn('menu', at(3), 'Main menu', () => g.actions.quit(), { icon: 'home', size: 27 });
      } else if (r.lesson) {
        // A lesson: the same again (with the bat first), the next stroke, all of them, the menu. (the green one: what makes sense now)
        const n = r.lesson, at = four(), on = n.stars >= 2;
        btn('again', at(0), 'Again', () => g.actions.lesson(n.id, true), { active: !on, variant: on ? '' : 'primary', icon: 'refresh', size: 30 });
        btn('nextle', at(1), n.nextName, () => g.actions.lesson(n.next), { active: on, variant: on ? 'primary' : '', icon: 'next', size: 25 });
        btn('allle', at(2), 'All lessons', () => g.actions.page('lessons'), { icon: 'bat', size: 27 });
        btn('menu', at(3), 'Main menu', () => g.actions.quit(), { icon: 'home', size: 27 });
      } else if (pair) {
        // A match: again (or on to the cup), its scorecards one after the other, its charts, the menu.
        const at = four();
        btn('again', at(0), r.next ? r.nextText : 'Rematch', r.next || (() => g.actions.again()), { active: true, variant: 'primary', icon: r.next ? 'trophy' : 'refresh', size: 29 });
        btn('card', at(1), view === 2 ? 'Summary' : view === 1 ? 'Other innings' : 'Scorecards', () => { this.resView = (view + 1) % 3; this.refresh(); }, { icon: 'stumps', size: 26 });
        charts(at(2));
        btn('menu', at(3), 'Main menu', () => g.actions.quit(), { icon: 'home', size: 26 });
      } else if (r.next) {
        const bw = (CW - 14) / 2;
        btn('next', { x: M, y: btnY, w: bw, h: bh }, r.nextText || 'Continue', r.next, { active: true, variant: 'primary', icon: 'next', size: 30 });
        btn('menu', { x: M + bw + 14, y: btnY, w: bw, h: bh }, 'Main menu', () => g.actions.quit(), { icon: 'home', size: 28 });
      } else {
        // The next actions: the same again, another mode, its charts (an innings), or the menu.
        const drawn = !!inn && hasCharts(g, true), at = drawn ? four() : (i) => ({ x: M + i * ((CW - 28) / 3 + 14), y: btnY, w: (CW - 28) / 3, h: bh }), nm = NEXT_MODE[g.lastMode] || 'chase';
        btn('again', at(0), 'Rematch', () => g.actions.again(), { active: true, variant: 'primary', icon: 'refresh', size: drawn ? 29 : 30 });
        btn('mode', at(1), MODE_NAMES[nm], () => g.actions.play(nm), { icon: nm === 'match' ? 'trophy' : nm === 'over' ? 'over' : 'target', size: drawn ? 26 : 27 });
        if (drawn) charts(at(2));
        btn('menu', at(drawn ? 3 : 2), 'Main menu', () => g.actions.quit(), { icon: 'home', size: drawn ? 26 : 28 });
      }
      P.set(W, '');
    }
  }

  // The toss in the middle (ceremony.js): a compact card under the other
  // captain's face (placeMenu shrinks it): the coin, the call, two big buttons.
  buildCompact(W, r, btn, custom) {
    const g = this.game, P = this.menu, PW = P.W, PH = P.H, M = 30, CW = PW - 2 * M;
    const lines = r.lines.filter(Boolean), call = r.toss === 'call';
    const sub = call ? lines[1] || 'Call it.' : r.pitch || lines[lines.length - 1] || '';        // (what the pitch is like: what you decide on)
    custom((c) => {
      surface(c, M, M, CW, 250, 26, { top: '#18263f', bottom: '#111c30', lift: false });
      c.fillStyle = r.color || C.accent; c.fillRect(M, M + 246, CW, 4);
      drawCoinIcon(c, M + 120, M + 125, 84, call ? 'heads' : r.toss);
      const tx = M + 240, tw = CW - 250;
      caps(c, call ? 'THE TOSS' : 'YOU WIN THE TOSS', tx, M + 62, 34, C.accent, { weight: 900, maxW: tw });
      c.fillStyle = '#ffffff'; c.textAlign = 'left'; c.textBaseline = 'middle';
      fillFit(c, call ? `${SQUADS.home.name} to call` : String(r.toss).toUpperCase(), tx, M + 130, tw, 900, 62, 34, 'menu');
      c.fillStyle = C.text2;
      fillFit(c, sub, tx, M + (r.air ? 184 : 198), tw, 600, r.air ? 32 : 36, 22, 'menu');
      if (r.air) fillFit(c, r.air, tx, M + 222, tw, 600, 32, 22, 'menu');
    });
    const ch = r.choices || [], bw = (CW - 24) / Math.max(1, ch.length), by = M + 290, bh = 170;
    ch.forEach((x, i) => btn('choice' + i, { x: M + i * (bw + 24), y: by, w: bw, h: bh }, x.text, x.fn, { active: true, variant: 'primary', size: 60 }));
    btn('menu', { x: PW - M - 260, y: PH - M - 84, w: 260, h: 84 }, 'Main menu', () => g.actions.quit(), { icon: 'home', size: 32 });
    W.push({ type: 'label', x: M + 6, y: PH - M - 42, text: g.input.xr ? 'Point and pull the trigger' : 'Click to choose', size: 32, color: C.text3 });
  }

  go(page) { this.page = page; this.buildPage(); }

  // The test chart: on the Vision page, to the right of the menu and turned toward you. The menu turns
  // VISION_YAW to the left round your head for that page (back again after), so the two of them fit in
  // the view: the menu ~44 degrees left to ~16 right, the chart ~17 to ~45 right (REVIEW13 #18).
  placeChart() {
    const on = this.menuOpen && this.page === 'vision', A = this._menuAt, m = this.menu.mesh;
    this.chart.visible = on;
    if (!A) return;
    const yaw = on ? VISION_YAW : 0;
    if (A.yaw !== yaw) {
      const q = new THREE.Quaternion().setFromAxisAngle(_UP, yaw);
      m.position.copy(A.p).sub(A.eye).applyQuaternion(q).add(A.eye);
      m.quaternion.copy(q).multiply(A.q);
      m.updateMatrixWorld(true);
      A.yaw = yaw;
    }
    if (!on) return;
    const f = new THREE.Vector3().copy(A.p).sub(A.eye); f.y = 0;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize().applyAxisAngle(_UP, -CHART_YAW);
    const c = this.chart;
    c.scale.setScalar(CHART_W / 0.9);
    c.position.set(A.eye.x + f.x * CHART_DIST, A.p.y + 0.05, A.eye.z + f.z * CHART_DIST);
    c.lookAt(A.eye.x, c.position.y, A.eye.z);
  }

  // Bowler page: show the tick on the pick for a moment, then take it.
  pickBowler(k) {
    const ses = this.game.session;
    if (ses && ses.canChangeBowler && !ses.canChangeBowler() && k !== ses.bowler.key) { this.refresh(); return; }
    this.pendingPick = { key: k, at: this.clock + 0.35 };
    this.refresh();
  }

  // ---------------------------------------------------------------- pointer
  updatePointer(input) {
    if (!this.menu.mesh.visible) { this.laser.visible = false; this.dot.visible = false; this.hoverHit = null; return; }
    const has = input.pointerRay(this._o, this._d);
    if (!has) return;
    this.ray.set(this._o, this._d);
    const hits = this.ray.intersectObject(this.menu.mesh, false);
    let hit = null;
    if (hits.length) {
      const h = hits[0];
      hit = this.menu.hitTest(h.uv);
      this.dot.position.copy(h.point);
      this.dot.visible = true;
    } else this.dot.visible = false;
    if (this.menu.setHover(hit) && hit && hit.widget.type !== 'area') {
      this.game.sfx.ui('hover');
      input.pointerController()?.pulse(CONFIG.haptics.uiTickIntensity, 8);
    }
    this.hoverHit = hit;
    if (input.xr) {
      const len = hits.length ? hits[0].distance : 3;
      this.laser.position.copy(this._o);
      this.laser.lookAt(this._o.clone().add(this._d));
      this.laser.scale.set(1, 1, len);
    }
    this.laser.visible = !!input.xr;
    const c = input.pointerController();
    if (c && c.buttons.trigger.down && hit) this.click(hit);
  }

  click(hit) {
    const w = hit.widget;
    if (w.type === 'area') return;                       // (there to be pointed at)
    this.game.sfx.ui();
    this.menu.press(`${w.id}:${hit.part}`);
    this.pressUntil = this.clock + PRESS_SECS;
    if (w.type === 'stepper') {
      if (hit.part === 'dec' && w.onDec) w.onDec();
      else if (hit.part === 'inc' && w.onInc) w.onInc();
      else if (w.onInc) w.onInc();
    } else if (w.onClick) w.onClick();
    this.refresh();
  }

  // ---------------------------------------------------------------- HUD
  // The score bug (score, overs, the chase, batters, bowler, this over),
  // then this ball's result, the lines under it and the controls footer.
  setHud(patch) {
    if ('last' in patch && !('speed' in patch)) this.hudData.speed = null;      // (the ball's speed goes with what is said about the ball)
    Object.assign(this.hudData, patch);
    const d = { ...this.hudData }, P = this.hud, st = matchState(this.game);
    P.set([{ type: 'custom', draw: (g) => drawHud(g, P.W, P.H, d, st) }], '');
  }

  // The stadium screen. lines: [title, score, batters, bowler · this over]
  // (or a nets / welcome card); the scoreboard itself is read from the innings.
  setBoard(lines) {
    this.boardData = { lines: lines.slice(), st: matchState(this.game) };
    this.drawBoard();
  }
  drawBoard() {
    const P = this.board, b = this.boardData, g = this.game;
    const sting = this.boardSting || (this._boardReplay ? { kind: 'replay', word: 'REPLAY', sub: null } : null);
    const over = !sting && this.boardOver;
    const title = over ? over.lines[0] : b.st ? b.lines[0] : '';
    P.set([{ type: 'custom', draw: (c) => drawBigScreen(c, P.W, P.H, over ? { lines: over.lines, st: null, title } : { lines: b.lines, st: b.st, title, sting }) }], '');
    void g;
  }

  // The bowler's mark: the card and the score panel step back while you look down
  // the pitch (see MARK_*). A few dot products a frame on the two existing panels;
  // the opacity goes through their materials (no redraw, no upload, no allocation).
  markFade(dt) {
    const g = this.game, ses = g.session;
    const atMark = !!(ses && ses.isBowling && ses.state === 'ready' && g.state === 'play' && !this.menuOpen);
    let target = 1;
    if (atMark) {
      if (ses.runStarted && ses.runStarted()) target = MARK_RUN;
      else if (this.clock >= this.cardWakeUntil) {
        const head = g.input.headPose, eye = g.eye ? g.eye.p : head.p, f = this._mf;
        f.set(0, 0, -1).applyQuaternion(this._mq.set(head.q.x, head.q.y, head.q.z, head.q.w));
        // down the pitch: the head's yaw near the line to the batter (at the origin), its pitch near level
        const tx = -eye.x, tz = -eye.z, th = Math.hypot(tx, tz) || 1, fh = Math.hypot(f.x, f.z) || 1;
        const down = (f.x * tx + f.z * tz) / (fh * th) > Math.cos(MARK_YAW * DEG) && Math.abs(f.y) < Math.sin(MARK_PITCH * DEG);
        if (down && !this.markLooked(this.card, f, eye, g.input) && !this.markLooked(this.hud, f, eye, g.input) && !this.markLooked(this.fieldMap.panel, f, eye, g.input)) target = MARK_DIM;
      }
    }
    // (eased toward the target; snaps to full away from the mark)
    this.markAlpha = atMark ? this.markAlpha + (target - this.markAlpha) * Math.min(1, dt / MARK_TAU) : 1;
    this.card.mesh.material.opacity = this.markAlpha;
    this.hud.mesh.material.opacity = this.markAlpha;
  }

  // (markFade's) Is the gaze, or a controller's ray, on this panel (its angular size plus MARK_GAZE)?
  markLooked(panel, f, eye, input) {
    const m = panel.mesh;
    if (!m.visible) return false;
    const half = Math.max(panel.w, panel.h) * 0.5 * m.scale.x;
    if (rayOn(m.position, half, eye, f)) return true;
    return !!input.xr && (this.rayOnPanel(input.left, m.position, half) || this.rayOnPanel(input.right, m.position, half));
  }
  rayOnPanel(c, p, half) {
    if (!c.connected) return false;
    const r = c.rayPose;
    this._md.set(0, 0, -1).applyQuaternion(this._mq.set(r.q.x, r.q.y, r.q.z, r.q.w));
    return rayOn(p, half, r.p, this._md);
  }

  update() {
    this.updatePrompt(this.game.realDt || 0.016);
    if (this.menu.pressed && this.clock >= this.pressUntil) this.menu.release();
    if (this.menu.mesh.visible) this.keepMenuInFront();
    this.placeWay();
    this.menu.update();
    // The HUD panel: between balls only (not while a delivery is on, not in a replay).
    const g = this.game, replay = !!(g.replay && g.replay.active);
    const cut = !g.input.xr && g.viewOverride && !g.viewOverride.scene;       // (a monitor's camera gone to a catch: it stands where it was)
    this.hud.mesh.visible = this.hudOn && !this.quiet && !replay && !this.menuOpen && !cut;   // (not behind a menu or the result card)
    this.markFade(this.game.realDt || 0.016);
    this.hud.update();
    this.fieldMap.update(this.hud.mesh.visible, this.markAlpha, !!g.input.xr);
    // The screen: a sting ends, a replay starts or ends: one redraw each.
    if (this.boardSting && this.clock >= this.boardSting.until) { this.boardSting = null; this.drawBoard(); }
    if (this.boardOver && this.clock >= this.boardOver.until) { this.boardOver = null; this.drawBoard(); }
    if (replay !== this._boardReplay) { this._boardReplay = replay; this.drawBoard(); }
    this.board.update();
    CanvasPanel.pump(!!this.game.eventFrame);     // (the panels' redraw steps: none in a frame with a physics event)
  }
}

// Does the ray from o along unit d pass within the angular radius of a panel (centre p, half size half)?
function rayOn(p, half, o, d) {
  const vx = p.x - o.x, vy = p.y - o.y, vz = p.z - o.z, dist = Math.hypot(vx, vy, vz) || 1;
  return (d.x * vx + d.y * vy + d.z * vz) / dist > Math.cos(Math.atan(half / dist) + MARK_GAZE * DEG);
}

function sameRefs(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function shadow2(c, fn) { c.save(); c.shadowColor = 'rgba(0,0,0,0.45)'; c.shadowBlur = 16; c.shadowOffsetY = 5; fn(); c.restore(); }

// The toss card (on a monitor, or with the ceremonies off / cards only): the
// two sides, the coin between them (its face once it has landed), the call or
// the choice under it.
function drawTossBody(c, rect, r, lines) {
  const { x, y, w, h } = rect, cx = x + w / 2;
  const home = teamByName(SQUADS.home.name), away = teamByName(SQUADS.away.name);
  surface(c, x, y, w, h, 20, { top: '#15223a', bottom: '#101a2d', lift: false });
  const cy = y + Math.min(130, h * 0.36), bw = 210, bh = 120;
  teamBlock(c, home, cx - 120 - bw, cy - bh / 2, bw, bh, 62);
  teamBlock(c, away, cx + 120, cy - bh / 2, bw, bh, 62);
  caps(c, `${home.name} (you)`, cx - 120 - bw / 2, cy + bh / 2 + 28, 24, C.text2, { align: 'center', maxW: 300 });
  caps(c, away.name, cx + 120 + bw / 2, cy + bh / 2 + 28, 24, C.text2, { align: 'center', maxW: 300 });
  const face = r.toss === 'heads' || r.toss === 'tails' ? r.toss : 'heads';
  c.save(); c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 18; c.shadowOffsetY = 6;
  drawCoinIcon(c, cx, cy, 74, face);
  c.restore();
  const rest = lines.slice(1);
  if ((r.toss === 'heads' || r.toss === 'tails') && rest.length < 3) caps(c, r.toss.toUpperCase(), cx, cy + 108, 30, C.accent, { align: 'center', weight: 900 });      // (the title says it too)
  const y0 = y + h - 34 - (rest.length - 1) * 44;
  rest.forEach((ln, i) => {
    c.fillStyle = i === rest.length - 1 ? '#ffffff' : C.text2; c.textAlign = 'center'; c.textBaseline = 'middle';
    fillFit(c, ln, cx, y0 + i * 44, w - 60, i === rest.length - 1 ? 800 : 600, i === rest.length - 1 ? 36 : 28, 18, 'menu');
  });
}

// The whole HUD panel: the bug, the result bar, then the lower lines (none below HUD_MIN:
// a line that no longer fits above the footer is left out, never squeezed smaller).
function drawHud(g, W, H, d, st) {
  const N = 'hud', M = 26, tw = W - 2 * M, F = HUD_MIN;
  let y = drawScoreBug(g, W, H, d, st);
  if (d.big) y = drawBigBar(g, W, y, d.big, d.bigColor || C.accent) + 8;
  // Lower lines flow down (each may wrap); the footer keeps to the bottom.
  let floor = H - 16;
  if (d.shot) { drawShot(g, d, { x: M, y, w: tw, floor, F, name: N }); return; }      // (the shot you just played: shotCard.js)
  if (d.footer) {
    const r = fitText(g, d.footer, { maxW: tw, maxH: F + F * 1.2, size: F, min: F, weight: 500, wrap: true, lineHeight: 1.2 });
    if (!r.fits) reportOverflow(N, d.footer, r.width, tw);
    const lines = r.lines.slice(0, 2);
    const h = r.size + (lines.length - 1) * r.lh, top = H - 16 - h;
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(M, top - 12, tw, 2);
    g.fillStyle = C.text2; g.textAlign = 'left'; g.textBaseline = 'middle';
    lines.forEach((ln, i) => g.fillText(ln, M, top + r.size / 2 + i * r.lh));
    floor = top - 10;
  }
  for (const [text, size, color, weight] of [[d.last, F, C.text, 600], [d.detail, F, C.text2, 500]]) {
    if (!text || y + F > floor) continue;
    const r = fitText(g, text, { maxW: tw, maxH: Math.min(floor - y, size * 2.4), size, min: F, weight, wrap: true, lineHeight: 1.2 });
    const n = Math.max(1, Math.min(r.lines.length, 1 + Math.floor((floor - y - r.size) / r.lh)));
    if (!r.fits || n < r.lines.length) reportOverflow(N, text, r.width, tw);
    g.fillStyle = color; g.textAlign = 'left'; g.textBaseline = 'middle';
    r.lines.slice(0, n).forEach((ln, i) => g.fillText(ln, M, y + r.size / 2 + i * r.lh));
    y += r.size + (n - 1) * r.lh + 9;
  }
}

// The catching practice card's body (REVIEW13 #12): a tile per kind of ball (its pictogram, the
// tally, a dot per ball), then the set's numbers, then every ball in order. info: catchPractice.js
// finishSet's `catching`. Every line >= 22 px (the menu panel: ~1.1 eye px a canvas px).
function drawCatchBody(c, rect, info) {
  const { x, y, w, h } = rect, kinds = info.kinds || [];
  const n = Math.max(1, kinds.length), gap = 14, tw = (w - gap * (n - 1)) / n, th = Math.min(186, h * 0.5);
  kinds.forEach((k, i) => {
    const tx = x + i * (tw + gap), all = k.caught === k.n;
    surface(c, tx, y, tw, th, 16, { top: '#1b2a46', bottom: '#132039', lift: false });
    c.fillStyle = all ? C.primary : k.caught ? C.accent : C.wicket; c.fillRect(tx, y + 14, 5, th - 28);
    drawKindIcon(c, k.kind, tx + 54, y + 52, 72, all ? C.primaryHi : C.accent);
    c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillStyle = all ? C.primaryHi : C.text;
    fillFit(c, `${k.caught}/${k.n}`, tx + 102, y + 54, tw - 114, 900, 56, 34, 'menu');
    caps(c, k.name, tx + 20, y + 112, 22, C.text2, { maxW: tw - 32, track: 0.03 });
    // a dot per ball of this kind: caught (green), juggled and held (gold), put down (red ring)
    const r = Math.min(14, (tw - 40) / (k.balls.length * 2.6)), dy = y + th - 30;
    k.balls.forEach((b, j) => {
      const cx = tx + 20 + r + j * r * 2.6;
      c.beginPath(); c.arc(cx, dy, r, 0, Math.PI * 2);
      if (b === 'd') { c.strokeStyle = C.wicket; c.lineWidth = 4; c.stroke(); }
      else { c.fillStyle = b === 'j' ? C.accent : C.primary; c.fill(); }
    });
  });
  // The numbers: best streak this set, your best (this drill, this level), two-handed, juggled.
  const sy = y + th + 18, sh = 92;
  const stats = [['BEST STREAK', String(info.bestRun), 'this set'], ['YOUR BEST', String(info.best), info.level], ['TWO HANDS', String(info.two), `of ${info.caught}`], ['JUGGLED', String(info.juggled), 'held']];
  const sw = (w - gap * 3) / 4;
  stats.forEach(([k, v, sub], i) => {
    const sx = x + i * (sw + gap);
    rr(c, sx, sy, sw, sh, 14); c.fillStyle = 'rgba(255,255,255,0.06)'; c.fill();
    const best = i === 0 && info.bestRun && info.bestRun >= info.best;
    caps(c, k, sx + 18, sy + 24, 22, best ? C.accent : C.text3, { maxW: sw - 36, track: 0.04 });
    c.textAlign = 'left'; c.fillStyle = best ? C.accentHi : C.text;
    fillFit(c, v, sx + 18, sy + 64, 70, 900, 44, 26, 'menu');
    c.font = font(900, 44); const vw = Math.min(70, c.measureText(v).width);
    c.fillStyle = C.text3; fillFit(c, sub, sx + 18 + vw + 12, sy + 66, sw - 48 - vw, 500, 22, 22, 'menu');
  });
  // Every ball in order: its number in a dot, green caught / gold juggled / red down.
  const by = sy + sh + 20, log = info.log || [];
  if (log.length && by + 40 <= y + h) {
    const lw = caps(c, 'BALL BY BALL', x + 4, by + 22, 22, C.text3, { track: 0.04 });
    const R = Math.min(21, (w - lw - 40) / (log.length * 2.35));
    log.forEach((l, i) => {
      const cx = x + lw + 28 + R + i * R * 2.35;
      c.beginPath(); c.arc(cx, by + 22, R, 0, Math.PI * 2);
      c.fillStyle = l.ok ? (l.juggled ? C.accent : C.primary) : 'rgba(255,77,94,0.22)'; c.fill();
      if (!l.ok) { c.strokeStyle = C.wicket; c.lineWidth = 3; c.stroke(); }
      c.fillStyle = l.ok ? '#08140f' : '#ffd6da'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = font(900, Math.round(R * 1.05)); c.fillText(String(i + 1), cx, by + 23);
    });
  }
}
// A small pictogram of a kind of catch, centred on (cx, cy), s across.
function drawKindIcon(c, kind, cx, cy, s, col) {
  const k = s / 74;
  c.save(); c.translate(cx, cy); c.scale(k, k);
  c.beginPath(); c.arc(0, 0, 37, 0, Math.PI * 2); c.fillStyle = 'rgba(255,255,255,0.06)'; c.fill();
  c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 3.5; c.lineCap = 'round';
  const ball = (bx, by) => { c.beginPath(); c.arc(bx, by, 6.5, 0, Math.PI * 2); c.fillStyle = '#f4f1ea'; c.fill(); c.fillStyle = col; };
  if (kind === 'ring') {
    c.setLineDash([6, 5]); c.beginPath(); c.ellipse(0, 12, 26, 11, 0, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
    c.beginPath(); c.arc(0, 12, 3, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.moveTo(-30, -22); c.quadraticCurveTo(-10, -24, 0, 4); c.stroke();
    ball(0, 4);
  } else if (kind === 'deep') {
    c.setLineDash([5, 5]); c.beginPath(); c.moveTo(-30, 24); c.quadraticCurveTo(-4, -62, 22, 8); c.stroke(); c.setLineDash([]);
    c.beginPath(); c.moveTo(14, 24); c.lineTo(30, 24); c.stroke();
    ball(22, 8);
  } else if (kind === 'steepler') {
    c.setLineDash([5, 5]); c.beginPath(); c.moveTo(-8, 26); c.bezierCurveTo(-10, -44, 10, -44, 6, 14); c.stroke(); c.setLineDash([]);
    c.beginPath(); c.moveTo(-6, -20); c.lineTo(0, -28); c.lineTo(6, -20); c.stroke();
    ball(6, 14);
  } else {
    // the rope: a thick line, the ball just inside it
    c.lineWidth = 6; c.beginPath(); c.moveTo(-30, 24); c.quadraticCurveTo(0, 18, 30, 24); c.stroke();
    c.lineWidth = 3.5; c.setLineDash([5, 5]); c.beginPath(); c.moveTo(-28, -24); c.quadraticCurveTo(12, -40, 10, 8); c.stroke(); c.setLineDash([]);
    ball(10, 8);
  }
  c.restore();
}

// How to play: one action -- the controller with its button lit (two for a
// pair, both hands for a catch, or an icon), its name, what it does.
function drawHowTile(c, x, y, w, h, t, left) {
  surface(c, x, y, w, h, 16, { top: '#1a2944', bottom: '#122038', lift: false });
  c.fillStyle = 'rgba(255,201,60,0.55)'; c.fillRect(x + 16, y, 4, h);
  const pw = Math.min(118, h * 0.95), pcx = x + 26 + pw / 2, pcy = y + h / 2;
  if (t.icon) {
    c.beginPath(); c.arc(pcx, pcy, pw * 0.36, 0, Math.PI * 2); c.fillStyle = 'rgba(255,201,60,0.14)'; c.fill();
    drawIcon(c, t.icon, pcx, pcy, pw * 0.42, C.accent, { weight: 2.4 });
  } else if (t.hand === 'both') {
    drawController(c, pcx - pw * 0.24, pcy, pw * 0.62, 'L', null, false);
    drawController(c, pcx + pw * 0.24, pcy, pw * 0.62, 'R', null, false);
  } else if (t.button2) {
    drawController(c, pcx - pw * 0.22, pcy - 4, pw * 0.66, t.hand, t.button, left);
    drawController(c, pcx + pw * 0.24, pcy + 4, pw * 0.66, t.hand, t.button2, left);
  } else drawController(c, pcx, pcy, pw * 0.92, t.hand, t.button || null, left);
  const tx = x + 40 + pw, tw = w - (tx - x) - 16;
  caps(c, t.title, tx, y + h * 0.27, 26, C.accent, { weight: 900, maxW: tw });
  const text = said(t.text, left), r = fitText(c, text, { maxW: tw, maxH: h * 0.56, size: 23, min: 16, weight: 500, wrap: true });
  if (!r.fits) reportOverflow('menu', text, r.width, tw);
  c.fillStyle = C.text; c.textAlign = 'left'; c.textBaseline = 'middle';
  r.lines.forEach((ln, i) => c.fillText(ln, tx, y + h * 0.54 + i * r.lh));
}

// Bat calibration, drawn: you side-on in your stance, the controller in your
// hands as the bat's handle, the blade hanging straight down from it, your
// eyes level toward the bowler. adjustDeg: the fine-tune step (the blade tilted
// by it, an arc and the angle) or null.
function drawCalibPose(c, x, y, w, h, adjustDeg) {
  const fx = x + w * 0.38, gy = y + h - 40, k = (h - 70) / 300;    // feet, ground line, scale (300 units: a 1.8 m figure)
  c.save();
  c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = 3;
  c.beginPath(); c.moveTo(x + 24, gy); c.lineTo(x + w - 24, gy); c.stroke();
  // the crease line under the feet and the stumps behind
  c.strokeStyle = 'rgba(255,255,255,0.5)'; c.beginPath(); c.moveTo(fx - 60 * k, gy + 6); c.lineTo(fx + 80 * k, gy + 6); c.stroke();
  c.fillStyle = 'rgba(255,255,255,0.35)';
  for (const sx of [-74, -66, -58]) c.fillRect(fx + sx * k, gy - 72 * k, 4 * k, 72 * k);
  const P = (px, py) => [fx + px * k, gy - py * k];
  const line = (pts, width, col) => { c.strokeStyle = col; c.lineWidth = width * k; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); pts.forEach(([a, b], i) => (i ? c.lineTo(a, b) : c.moveTo(a, b))); c.stroke(); };
  const body = '#9fb3cc';
  // legs (knees a little bent), back, head
  line([P(-18, 0), P(-12, 70), P(-4, 140)], 15, body);
  line([P(30, 0), P(22, 72), P(10, 140)], 15, body);
  line([P(3, 140), P(16, 225)], 22, body);
  c.fillStyle = body; c.beginPath(); c.arc(...P(24, 258), 22 * k, 0, Math.PI * 2); c.fill();
  // eye line to the bowler
  const [ex, ey] = P(40, 262);
  c.setLineDash([10 * k, 8 * k]); line([[ex, ey], [x + w - 34, ey]], 3, 'rgba(255,201,60,0.8)'); c.setLineDash([]);
  c.fillStyle = C.accent; c.beginPath(); c.moveTo(x + w - 30, ey); c.lineTo(x + w - 46, ey - 9); c.lineTo(x + w - 46, ey + 9); c.closePath(); c.fill();
  caps(c, 'BOWLER', x + w - 30, ey - 26, 18, C.accent, { align: 'right' });
  // arms down to the hands at the top of the handle
  const hand = P(40, 150);
  line([P(16, 215), [hand[0] - 4 * k, hand[1] - 6 * k]], 11, body);
  line([P(12, 210), [hand[0] + 2 * k, hand[1] + 8 * k]], 11, '#8da2bd');
  // the bat from the hands: straight down (tilted by the fine-tune)
  const tilt = (adjustDeg || 0) * Math.PI / 180, len = 150;
  const bx = hand[0] + Math.sin(tilt) * len * k, by = hand[1] + Math.cos(tilt) * len * k;
  c.save(); c.translate(hand[0], hand[1]); c.rotate(-tilt);
  c.fillStyle = '#e8d3a0'; rr(c, -9 * k, 34 * k, 18 * k, (len - 34) * k, 6 * k); c.fill();
  c.fillStyle = '#3a4250'; rr(c, -4 * k, 0, 8 * k, 38 * k, 3 * k); c.fill();
  c.restore();
  void bx; void by;
  // the controller in the hands (a small Touch controller, ring up)
  c.save(); c.translate(hand[0], hand[1] - 2 * k);
  c.fillStyle = '#232a33'; c.strokeStyle = '#8a96a3'; c.lineWidth = 2;
  c.beginPath(); c.ellipse(0, -14 * k, 20 * k, 13 * k, 0, 0, Math.PI * 2); c.fill(); c.stroke();
  rr(c, -8 * k, -6 * k, 16 * k, 30 * k, 6 * k); c.fill(); c.stroke();
  c.restore();
  c.strokeStyle = 'rgba(255,201,60,0.85)'; c.lineWidth = 2.5; c.beginPath(); c.arc(hand[0], hand[1] - 4 * k, 34 * k, 0, Math.PI * 2); c.stroke();
  if (adjustDeg == null) {
    // a plumb line beside the blade: straight down
    c.setLineDash([6 * k, 6 * k]); line([[hand[0] + 30 * k, hand[1] + 30 * k], [hand[0] + 30 * k, hand[1] + len * k]], 2, 'rgba(255,255,255,0.45)'); c.setLineDash([]);
    caps(c, 'BLADE STRAIGHT DOWN', hand[0] + 40 * k, hand[1] + len * k * 0.75, 16, C.text3, { maxW: x + w - 16 - (hand[0] + 40 * k) });
  } else {
    // the fine-tune: an arc from straight down to the blade, and the angle
    c.strokeStyle = C.accent; c.lineWidth = 3; c.beginPath();
    const a0 = Math.PI / 2, a1 = Math.PI / 2 - tilt;
    c.arc(hand[0], hand[1], 110 * k, Math.min(a0, a1), Math.max(a0, a1)); c.stroke();
    caps(c, `${adjustDeg > 0 ? '+' : ''}${Math.round(adjustDeg)}°`, hand[0] + 70 * k, hand[1] + 132 * k, 30, C.accentHi, { weight: 900 });
  }
  c.restore();
}

// A line with [KEY] tokens drawn as key caps, shrunk together to fit maxW.
function drawRich(g, text, x, y, size, maxW, weight = 500) {
  const parts = String(text).split(/(\[[^\]]+\])/).filter(Boolean);
  const measure = (s) => parts.reduce((t, p) => {
    if (p[0] === '[') { g.font = font(800, s * 0.74); return t + g.measureText(p.slice(1, -1)).width + s * 0.9; }
    g.font = font(weight, s); return t + g.measureText(p).width;
  }, 0);
  let s = size;
  while (measure(s) > maxW && s > 16) s -= 1;
  if (measure(s) > maxW) reportOverflow('menu', text, measure(s), maxW);
  let cx = x;
  g.textBaseline = 'middle'; g.textAlign = 'left';
  for (const p of parts) {
    if (p[0] === '[') {
      const k = p.slice(1, -1);
      g.font = font(800, s * 0.74);
      const w = g.measureText(k).width + s * 0.6;
      rr(g, cx + s * 0.08, y - s * 0.58, w, s * 1.16, s * 0.22);
      g.fillStyle = vgrad(g, y - s * 0.58, y + s * 0.58, '#2a3d60', '#1b2a45'); g.fill();
      g.strokeStyle = 'rgba(255,201,60,0.55)'; g.lineWidth = 2; g.stroke();
      g.fillStyle = C.accentHi; g.fillText(k, cx + s * 0.38, y + 1);
      cx += w + s * 0.3;
    } else {
      g.font = font(weight, s); g.fillStyle = C.text;
      g.fillText(p, cx, y);
      cx += g.measureText(p).width;
    }
  }
}

// The delivery card. d: { title, pace, list: [{label, sel}], effect, target, byFeel, runUp }.
// Every line is fitted to its column (shrunk, or wrapped where it may run on).
function drawBowlCard(g, W, H, d, desktop) {
  const N = 'bowlCard';
  const lines = (text, x, y, w, weight, size, maxLines, lh) => {
    const r = fitText(g, text, { maxW: w, maxH: size + (maxLines - 1) * lh, size, min: Math.round(size * 0.75), weight, wrap: true, lineHeight: lh / size });
    if (!r.fits) reportOverflow(N, text, r.width, w);
    r.lines.forEach((ln, i) => g.fillText(ln, x, y + i * r.lh));
    return r.lines.length;
  };
  g.textBaseline = 'middle';
  // Header band: the bowler, the pace range in a chip.
  g.save(); rr(g, 4, 4, W - 8, 92, 28); g.clip();
  g.fillStyle = vgrad(g, 4, 96, 'rgba(255,255,255,0.09)', 'rgba(255,255,255,0.02)'); g.fillRect(0, 0, W, 96);
  g.restore();
  g.font = FONT(800, 30);
  const pw = Math.min(g.measureText(d.pace).width + 36, W * 0.42);
  rr(g, W - 28 - pw, 30, pw, 48, 12); g.fillStyle = 'rgba(255,255,255,0.1)'; g.fill();
  g.textAlign = 'center'; g.fillStyle = C.text;
  fillFit(g, d.pace, W - 28 - pw / 2, 55, pw - 24, 800, 32, 22, N);
  g.textAlign = 'left'; g.fillStyle = C.accent;
  fillFit(g, d.title.toUpperCase(), 32, 54, W - 64 - pw - 24, 900, 46, 26, N);
  g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(24, 96, W - 48, 2);
  // Deliveries, the picked one lit.
  const top = 108, bot = 420, n = d.list.length, rh = Math.min(56, (bot - top) / n);
  d.list.forEach((it, i) => {
    const y = top + i * rh + rh / 2;
    if (it.sel) {
      rr(g, 22, y - rh / 2 + 3, 384, rh - 6, 12); g.fillStyle = vgrad(g, y - rh / 2, y + rh / 2, C.accentHi, C.accent); g.fill();
      g.fillStyle = '#16120a'; g.beginPath(); g.moveTo(36, y - 9); g.lineTo(50, y + 1); g.lineTo(36, y + 11); g.fill();
    }
    g.textAlign = 'left'; g.fillStyle = it.sel ? '#16120a' : C.text2;
    fillFit(g, it.label, 60, y + 1, 336, it.sel ? 900 : 600, Math.min(it.sel ? 36 : 32, rh * 0.62), 18, N);
  });
  g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(418, 112, 2, 304);
  // This ball + target.
  const x = 436, w = W - x - 30;
  caps(g, d.byFeel ? 'BY FEEL' : 'THIS BALL', x, 122, 24, C.text3, { maxW: w });
  g.fillStyle = C.text; g.textAlign = 'left';
  lines(d.effect, x, 162, w, 600, 31, 4, 38);
  caps(g, 'TARGET', x, 332, 24, C.text3, { maxW: w });
  g.fillStyle = C.ok; g.textAlign = 'left';
  lines(d.target, x, 372, w, 800, 32, 2, 40);
  // Controls.
  const items = [];
  if (d.runUp) items.push({ hand: 'R', button: 'grip', key: 'R', head: desktop ? 'HOLD R' : 'HOLD GRIP', text: 'run in' });
  items.push({ hand: 'R', button: 'trigger', key: 'Mouse', head: desktop ? 'MOUSE' : 'HOLD TRIGGER', text: desktop ? 'hold, sweep down, let go' : 'bowl overarm, let go' });
  items.push(d.byFeel
    ? { hand: 'R', button: 'ab', key: 'Z / X', head: desktop ? 'Z / X' : said('A / B'), text: 'seam out / in' }
    : { hand: 'R', button: 'ab', key: 'Z / X', head: desktop ? 'Z / X' : said('A / B'), text: 'delivery' });
  items.push({ hand: 'L', button: 'stick', key: 'Arrows', head: desktop ? 'ARROWS' : said('L STICK'), text: 'aim' });
  const cy = 436, ch = H - cy - 16, gap = 12, cw = (W - 48 - gap * (items.length - 1)) / items.length;
  items.forEach((it, i) => {
    const cx = 24 + i * (cw + gap), mx = cx + cw / 2;
    surface(g, cx, cy, cw, ch, 14, { top: '#1c2b46', bottom: '#142036', lift: false });
    if (desktop) drawKey(g, mx, cy + 46, 140, it.key);
    else drawController(g, mx, cy + 48, 90, it.hand, it.button);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = C.accent;
    fillFit(g, it.head, mx, cy + 108, cw - 14, 900, 27, 16, N);
    g.fillStyle = C.text;
    lines(it.text, mx, cy + 140, cw - 14, 600, 25, 2, 27);
  });
}


