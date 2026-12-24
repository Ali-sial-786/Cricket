// Performance control: measures every frame (render/quality.js FrameStats),
// runs the two quality governors (graphics, processor) in the headset (on a monitor its own, for how finely the
// picture is drawn: desk()), turns the levers each level
// names (the hooks in session.js, crowd.js, shadows.js, humanoid.js,
// ground.js, particles.js, visionCorrect.js) and keeps the per-headset
// level in localStorage. The game calls sample() once a frame from its
// animation loop (main.js -> Game.sampleFrame) with the CPU time of the
// update and of the draw submission. Nothing here allocates per frame.
//
// Console / harness: __game.perf.force('low') (or 'auto'), __game.perf.report()
// (texture / geometry memory estimates and the current numbers).
import { CONFIG } from '../config.js';
import { LEVELS, CPU_LEVELS, cpuLevelFor, sharpnessScale, sharpSteps, sharpMovable, graphicsTurn, nextStart, RATE_TRIAL_S, FrameStats, Governor, DeskGuard, fixedLevel, deviceKey, startLevel } from './quality.js';
import { ShadowPool, Humanoid, ANIM_LOD } from './humanoid.js';
import { GROUND_QUALITY } from './ground.js';
import { SKY_QUALITY } from './sky.js';
import { PerfPanel } from './perfPanel.js';
import { loadJSON, saveJSON } from '../game/settings.js';

const KEY = 'creasevr.quality.v3';   // (v1: the old single ladder, which cut resolution for a slow CPU; v2: a sharpness that tuned
                                     // itself and ratcheted the load up, then the resolution down: forgotten, with its levels)
const REMEMBER_S = 20;          // a level held this long in the headset is remembered for it
// How often far, calm fielders get a new pose at each processor level's `anim` (the root, the
// ground guard and the shadow still move every frame; nothing inside 12 m is ever thinned).
const ANIM_LEVELS = [
  { near: 18, far: 40, midDiv: 2, farDiv: 3 },
  { near: 16, far: 36, midDiv: 2, farDiv: 3 },
  { near: 14, far: 30, midDiv: 2, farDiv: 4 },
];

export class PerfControl {
  constructor(game) {
    this.game = game;
    this.stats = new FrameStats();
    const G = CONFIG.xr.governor || {};
    this.ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    this.device = deviceKey(this.ua, gpuName(game.renderer));
    const saved = loadJSON(KEY) || {};
    this.rec = saved[this.device] || {};            // { level, cpu, hz90Fail, at }
    this.remembered = this.rec.level ?? null;
    const opt = { dropPct: G.dropPct, badS: G.badS, climbS: G.climbS, holdS: G.holdS, topPct: G.topPct };
    this.gov = new Governor({ ...opt, start: startLevel(this.rec.level, this.ua) });                                              // graphics
    this.cgov = new Governor({ ...opt, levels: CPU_LEVELS.length, start: startLevel(this.rec.cpu, this.ua, CPU_LEVELS.length) }); // processor
    // (sharpness on Auto: the drawn part of a Standard eye buffer, quality.js sharpSteps; starts every session at full)
    this.sgov = new Governor({ ...opt, levels: 3, start: 0, topPct: 0 }); this.sgov.setFixed(0); this.sMov = false;
    this.guard = new DeskGuard(); this.deskAt = 0; this.newRatio = 0;          // (a monitor's)
    this.applied = -1; this.cApplied = -1; this.sApplied = -1;
    this.setting = null;          // the settings value last read ('auto' | 'ultra' ...)
    this.sharp = null;            // the sharpness setting last read
    this.panel = null;
    this.panelT = 0;
    this.held = 0;                // s at the current levels (remembering)
    this.played = 0;              // s of play this session, and how long at each level (where the next session starts)
    this.levelT = new Float64Array(LEVELS.length); this.cpuT = new Float64Array(CPU_LEVELS.length);
    this.startLv = this.gov.level;        // the graphics level this session began at
    this.askAt = RATE_TRIAL_S; this.fell = false;      // s of play after which the faster rate is thought of; it was tried and had to go
    // What the player saw over the session's play (the menu's readout, the next session's rate):
    this.play = { frames: 0, late: 0, missed: 0, work: 0, cpuS: 0, gpuS: 0, changes: 0, hz: 0 };
    this.last = null;             // the last session's play, kept for the readout outside VR
    this.cut = 0;                 // s left of the pause after a camera cut
    this.ex = 0; this.ey = 0; this.ez = 0;
    this.heapMB = 0;
    this.lastNow = null;
    this.visT = 0; this.vision = false; this.xm = null;
    this.lines = ['', '', '', '', ''];
    this.applyLevel(this.gov.level, this.cgov.level);
  }

  // The settings' choice: 'auto' or a level name.
  readSetting() {
    const st = this.game.settings, s = st.quality || 'auto', sh = st.sharpness || 'standard';
    if (sh !== this.sharp) { this.sharp = sh; this.applied = -1; }
    if (s === this.setting) return;
    this.setting = s;
    const f = fixedLevel(s);
    this.gov.setFixed(f);
    this.cgov.setFixed(f >= 0 ? cpuLevelFor(f) : -1);
    this.applied = -1;
    const xm = this.game.xrManager;
    if (xm) xm.autoRate = f >= 0;          // (a fixed level: the old rate step-down still guards it)
  }

  // Force a level from the console / a harness: 'auto' | 'ultra' | ... | 'minimum'.
  force(name) { this.game.settings.quality = name; this.readSetting(); this.applyLevel(this.gov.level, this.cgov.level); }

  get level() { return this.gov.level; }
  // The viewport scale of this session's sharpness step (1: all of the eye buffer).
  get sharpStep() { const xm = this.game.xrManager; return sharpSteps(xm && xm.nativeScale)[Math.max(0, this.sApplied)]; }
  get spec() { return LEVELS[Math.max(0, this.applied)]; }
  get cspec() { return CPU_LEVELS[Math.max(0, this.cApplied)]; }
  // The eye buffers' scale for the next session: the player's setting (the headset's own size unless they ask for more).
  get sharpness() { const xm = this.game.xrManager; return sharpnessScale(this.sharp, xm && xm.nativeScale); }

  // Nobody judges the next s seconds: work done on purpose while the view is black (daylight.js).
  rest(s) { this.cut = Math.max(this.cut, s); }

  // Would the game's own work fit the period of `hz` with room to spare?
  fits(hz, share = 0.7) { return this.stats.work < share * 1000 / hz; }

  // Once a frame, after the draw. now: the frame's time (ms); upd / rend: CPU ms of game.frame and of render().
  sample(now, upd, rend) {
    const g = this.game, xm = g.xrManager, inXR = !!(g.input && g.input.xr);
    this.readSetting();
    this.stats.setTarget(inXR && xm && xm.frameRate ? xm.frameRate : 0);
    // (real seconds between frames: the game's dt is clamped for the simulation, and a governor
    // that counts clamped time would take minutes to decide anything on a struggling device)
    const dt = this.lastNow == null ? 0 : Math.min(0.5, Math.max(0, (now - this.lastNow) / 1000));
    this.lastNow = now;
    this.stats.frame(now, upd, rend);
    // A camera cut (a replay's, a recenter, a teleport) or a hitch right after it is not the level's fault.
    const e = g.eye && g.eye.p;
    if (e) {
      const dx = e.x - this.ex, dy = e.y - this.ey, dz = e.z - this.ez;
      if (dx * dx + dy * dy + dz * dz > 2.25) this.cut = 0.75;
      this.ex = e.x; this.ey = e.y; this.ez = e.z;
    }
    if (this.cut > 0) this.cut -= dt;
    const visible = !xm || !xm.session || !xm.session.visibilityState || xm.session.visibilityState === 'visible';
    // Hard pauses (loading, out of the headset, the headset's own menu, a cut) stop even the benchmark;
    // our menus only stop the governors proper (the benchmark runs on the safety screen).
    // (out of the headset they sit still: a monitor's frame rate says nothing about the headset)
    const hard = !g.ready || !inXR || !visible || this.cut > 0;
    const paused = hard || !!(g.ui && g.ui.menuOpen);
    // Sharpness may give way on Auto only, with Sharpness left at Standard, where the drawn viewport can be scaled
    // (and not under the vision pass, which reads the whole eye viewports).
    const mov = sharpMovable(this.setting, this.sharp, xm && xm.vpActive) && !this.vision;
    if (mov !== this.sMov) { this.sMov = mov; this.sgov.setFixed(mov ? -1 : 0); }      // (applied between balls, below)
    let lv = this.gov.level, cv = this.cgov.level, sv = this.sgov.level;
    // A change decided while a ball is on (applied after it, below) is waited for: the governors do not go on
    // judging frames the change has not touched yet, which would take a second step before the first was tried.
    const ss = g.session, busy = !!ss && (ss.state === 'live' || ss.state === 'runup' || ss.state === 'cue');
    if (!inXR && g.ready) this.desk(dt, busy, !ss || this.cut > 0 || !!(g.ui && g.ui.menuOpen));
    const pending = this.applied >= 0 && this.cApplied >= 0 && this.sApplied >= 0 && (lv !== this.applied || cv !== this.cApplied || sv !== this.sApplied);
    if (!hard || this.gov.fixed >= 0) {
      // Who is late? The processor ladder when the game's own work nearly fills the period, the
      // graphics ladder when it leaves most of it, both in between. Neither climbs while frames are late;
      // a climb to a faster rate (or to more animation) waits until the work would fit it.
      const S = this.stats, late = S.latePct, b = S.bound, full = S.spanMs >= 900;
      const rate = Math.min(LEVELS[lv].hz, CPU_LEVELS[cv].hz);
      const gUp = lv > 0 ? LEVELS[lv - 1] : null, cUp = cv > 0 ? CPU_LEVELS[cv - 1] : null;
      // (never up to a faster display rate while there is play: the switch is a hiccup, and a rate that
      // then fails is another. 90 Hz is earned between two games, faster(), or two sessions: quality.js nextStart)
      const gOK = !gUp || gUp.hz <= rate;
      const cOK = !cUp || (cUp.hz <= rate && this.fits(rate, 0.6));
      const g0 = lv, c0 = cv, s0 = sv;
      // (on Auto with Standard sharpness, late frames the GPU is blamed for cost sharpness before a level, quality.js graphicsTurn)
      const T = graphicsTurn(lv, sv, 3, this.sMov, b !== 'cpu', gOK);
      const wait = paused || pending;
      lv = this.gov.update(dt, late, wait, full, T.g, gOK);
      sv = this.sgov.update(dt, late, wait, full, T.s, T.sClimbOK);
      cv = this.cgov.update(dt, late, wait, full, b !== 'gpu', cOK);
      // (one change at a time: whichever moved, the others wait and watch what it did)
      const hold = (G) => { G.clean = 0; G.bad = 0; G.hold = Math.max(G.hold, G.holdS); };
      if (lv !== g0) { hold(this.cgov); hold(this.sgov); }
      if ((g0 === 0 && lv > 0) || (c0 === 0 && cv > 0)) this.fell = true;
      if (sv !== s0) { hold(this.cgov); hold(this.gov); }
      if (cv !== c0) { hold(this.gov); hold(this.sgov); }
      if (inXR && !xm?.holdRate && (!ss || ss.done) && g.ui && g.ui.menuOpen && this.faster()) { lv = this.gov.level; cv = this.cgov.level; }
    } else { this.gov.clean = 0; this.gov.bad = 0; this.cgov.clean = 0; this.cgov.bad = 0; this.sgov.clean = 0; this.sgov.bad = 0; }
    // Re-send every lever when the session manager appears (main.js sets it after loading: the next
    // session's framebuffer scale) and when the vision pass turns on or off (it wants full viewports).
    this.visT -= dt;
    if (this.visT <= 0) {
      this.visT = 1;
      const v = typeof g.visionActive === 'function' && g.visionActive();
      if (v !== this.vision) { this.vision = v; this.applied = -1; }
    }
    if (xm !== this.xm) { this.xm = xm; this.applied = -1; }
    // A change of level waits for the gap between balls: nothing in the picture or the display
    // rate moves while a ball is being bowled or is in play (a re-send to a new session does not wait).
    if (xm) xm.holdRate = busy;
    if ((lv !== this.applied || cv !== this.cApplied || sv !== this.sApplied) && (this.applied < 0 || this.cApplied < 0 || this.sApplied < 0 || !busy)) {
      if (this.applied >= 0 && this.sApplied >= 0 && inXR) {
        this.play.changes++;
        // (the change is on screen from now: each governor waits for a window of frames that shows it)
        for (const G of [this.gov, this.cgov, this.sgov]) { G.clean = 0; G.bad = 0; G.hold = Math.max(G.hold, G.holdS); }
      }
      this.applyLevel(lv, cv, sv);
    }
    // The play as the player saw it (the menu's readout; where the next session starts).
    if (inXR && !paused) {
      const S = this.stats, P = this.play, miss = S.miss[(S.head - 1 + S.cap) % S.cap];
      P.frames++; P.missed += miss; if (miss > 0) P.late++; P.work += upd + rend; P.hz = xm && xm.frameRate ? xm.frameRate : P.hz;
      if (S.bound === 'cpu') P.cpuS += dt; else if (S.bound === 'gpu') P.gpuS += dt; else if (S.bound === 'both') { P.cpuS += dt / 2; P.gpuS += dt / 2; }
      this.played += dt; this.levelT[Math.max(0, this.applied)] += dt; this.cpuT[Math.max(0, this.cApplied)] += dt;
    }
    // Remember levels that have held in the headset (auto only).
    if (inXR && this.gov.fixed < 0 && !paused) {
      this.held += dt;
      if (this.held >= REMEMBER_S && (this.rec.level !== lv || this.rec.cpu !== cv) && LEVELS[lv].hz <= (xm && xm.frameRate ? xm.frameRate : 999)) this.remember(lv, cv);
    }
    if (g.settings.debugFrames) this.updatePanel(dt);
    else if (this.panel && this.panel.mesh.visible) this.panel.mesh.visible = false;
  }

  // On a monitor: how finely the picture is drawn (quality.js DeskGuard), changed between balls only -- by main.js, before the
  // next draw: a canvas given another size is empty until something is drawn into it.
  desk(dt, busy, paused) {
    const v = this.guard.update(dt, this.stats, paused);
    if (busy || v === this.deskAt || !this.deskAt) return;
    this.deskAt = this.newRatio = v; this.stats.reset();
  }
  // The window as it is now (main.js, at the start and whenever its size changes) -> the pixel ratio to draw it at.
  window(dpr, w, h) { this.newRatio = 0; return (this.deskAt = this.guard.size(dpr, w, h)); }

  remember(lv, cv, extra = null) {
    this.remembered = lv;
    Object.assign(this.rec, { level: lv, cpu: cv, at: Date.now() }, extra);
    const saved = loadJSON(KEY) || {};
    saved[this.device] = this.rec;
    saveJSON(KEY, saved);
  }

  onXRStart() {
    this.stats.reset(); this.lastNow = null;
    this.fresh();
    this.readSetting();
    this.startLv = this.gov.level;
    this.sgov.level = 0; this.sgov.fails.fill(0); this.sApplied = -1;      // (every session starts at the full Standard size)
    const xm = this.game.xrManager;
    if (xm) xm.autoRate = this.gov.fixed >= 0;
    // First time in this headset: a quick benchmark on the safety screen (the stadium in view).
    if (this.remembered == null && this.gov.fixed < 0) { const s = (CONFIG.xr.governor || {}).benchmarkS || 8; this.gov.benchmark(s); this.cgov.benchmark(s); this.sgov.benchmark(s); }
    else { this.gov.hold = this.gov.holdS; this.cgov.hold = this.cgov.holdS; this.sgov.hold = this.sgov.holdS; }
    this.applied = -1;              // (re-send every lever to the new session)
  }

  onXREnd() {
    // Where the next session starts (auto): the levels this one spent most of its time at; and 90 Hz
    // next time only if this one held 72 easily (quality.js nextStart).
    if (this.gov.fixed < 0 && this.played >= 5) {
      const n = this.judged();
      this.remember(n.level ?? this.gov.level, n.cpu ?? this.cgov.level, { hz90Fail: n.hz90Fail });
      this.gov.level = Math.min(LEVELS.length - 1, Math.max(0, n.level ?? this.gov.level)); this.cgov.level = Math.min(CPU_LEVELS.length - 1, Math.max(0, n.cpu ?? this.cgov.level));
      this.applied = -1;
    }
    if (this.played >= 5) this.last = this.summary();
    this.held = 0; this.played = 0;
  }

  // What the play since the start (of the session, or at the faster rate) says about where to go on from: quality.js nextStart.
  judged() {
    const typ = (T) => { let acc = 0; for (let i = 0; i < T.length; i++) { acc += T[i]; if (acc >= this.played / 2) return i; } return T.length - 1; };
    const P = this.play, late = P.frames ? (P.late / P.frames) * 100 : 0, work = P.frames ? P.work / P.frames : 0;
    return nextStart(this.rec, { s: this.played, start: this.startLv, typical: typ(this.levelT), cpu: typ(this.cpuT), latePct: late, fell: this.fell, fits90: work < 0.55 * 1000 / 90 });
  }
  // Between two games (a menu up, nothing being played), on Auto: the ones before them held 72 Hz easily, for two minutes and
  // more, so the next is at 90 -- judged anew from here, and back to 72 between two balls if it is not as clean (Governor topPct).
  faster() {
    if (this.gov.fixed >= 0 || this.startLv !== 1 || this.gov.level !== 1 || this.cgov.level > 1 || this.played < this.askAt) return false;
    const n = this.judged();
    if (n.level !== 0) { this.askAt = this.played + 60; return false; }
    this.last = this.summary();
    this.gov.set(0, 'held 72 Hz easily'); this.cgov.set(0, 'held 72 Hz easily');
    this.fresh(); this.startLv = 0;
    return true;
  }
  // The play as the player sees it, counted from now.
  fresh() { this.held = 0; this.played = 0; this.askAt = RATE_TRIAL_S; this.fell = false; this.levelT.fill(0); this.cpuT.fill(0); const P = this.play; P.frames = P.late = P.missed = P.work = P.cpuS = P.gpuS = P.changes = P.hz = 0; }

  // The session's play in a line a player can read out: the rate held, how much of it was late and
  // what ran out. { text, fps, hz, latePct, limit, level } (allocates: for the menu, not per frame).
  summary() {
    const P = this.play;
    if (!P.frames || this.played < 5) return this.last;
    const hz = P.hz || this.stats.targetHz || 72, shown = P.frames + P.missed;
    const fps = shown ? hz * P.frames / shown : 0, late = (P.late / P.frames) * 100, work = P.work / P.frames;
    const lim = late < 2 ? 'nothing' : P.gpuS > P.cpuS * 1.5 ? 'graphics' : P.cpuS > P.gpuS * 1.5 ? 'processor' : 'both';
    const L = this.spec, fb = this.xm && this.xm.fbActive ? this.xm.fbActive : this.sharpness;
    return {
      fps, hz, latePct: late, limit: lim, level: L.name, work, size: this.xm && this.xm.fbSize ? this.xm.fbSize : null,
      text: `${fps.toFixed(0)} of ${hz} fps · ${late.toFixed(0)}% late · limit: ${lim} · ${L.name}${this.gov.fixed >= 0 ? '' : ' (auto)'} · ${Math.round(fb * this.sharpStep * 100)}% res · work ${work.toFixed(1)} ms · ${P.changes} changes`,
    };
  }

  // Every lever of a graphics level and a processor level. Hooks default to the top (the game as designed).
  applyLevel(i, c = this.cgov.level, sh = this.sgov.level) {
    const L = LEVELS[i], C = CPU_LEVELS[c], g = this.game, xm = g.xrManager;
    if (i !== this.applied || c !== this.cApplied) this.held = 0;
    this.applied = i; this.cApplied = c; this.sApplied = sh;
    const vision = typeof g.visionActive === 'function' && g.visionActive();
    if (xm) {
      xm.setFoveation(L.foveation);
      // (the vision pass reads the full eye viewports; on Auto the sharpness step scales the drawn part)
      xm.setViewportScale(vision ? 1 : L.viewport * sharpSteps(xm.nativeScale)[sh]);
      xm.setMaxRate(Math.min(L.hz, C.hz));
      xm.setFramebufferScale(this.sharpness);                  // (the next session's)
      xm.pickScale = (native) => sharpnessScale(this.sharp, native);     // (once the session can say what the panel's own size is)
    }
    const crowd = g.env && g.env.crowd;
    if (crowd && crowd.userData.setQuality) crowd.userData.setQuality(L.crowd, L.crowdAnim);
    ShadowPool.setDetail(Math.min(L.shadows, C.shadows));
    Humanoid.lodNear = L.lodNear;
    const h = Humanoid.all[0];
    if (h && h.material.userData.uniforms.uDetail) h.material.userData.uniforms.uDetail.value = L.detail ? 1 : 0;   // (shared by every figure)
    GROUND_QUALITY.uDetOn.value = L.turf ? 1 : 0;
    GROUND_QUALITY.uDetFar.value = L.turfFar;
    SKY_QUALITY.uSkyDetail.value = L.sky;
    if (g.particles) g.particles.keep = Math.min(L.particles, C.particles);
    if (g.env && g.env.night) g.env.night.setQuality(L.particles);
    if (g.vision && g.vision.setCap) g.vision.setCap(L.visionSteps, L.visionRegion);
    Object.assign(ANIM_LOD, ANIM_LEVELS[C.anim] || ANIM_LEVELS[0]);   // (far, calm fielders posed less often: render/humanoid.js)
  }

  updatePanel(dt) {
    const g = this.game;
    if (!this.panel) this.panel = new PerfPanel(g.scene);
    const P = this.panel;
    P.mesh.visible = true;
    if (g.eye) P.place(g.eye, dt);
    this.panelT -= dt;
    if (this.panelT > 0) return;
    this.panelT = 0.5;
    const s = this.stats, xm = g.xrManager, L = this.spec, i = g.renderer.info;
    if (typeof performance !== 'undefined' && performance.memory) this.heapMB = performance.memory.usedJSHeapSize / 1048576;
    const hz = xm && xm.frameRate ? `${xm.frameRate} Hz` : 'monitor';
    const C = this.cspec, fb = xm && xm.fbActive ? xm.fbActive : this.sharpness;
    const lines = this.lines;
    lines[0] = `${s.fps.toFixed(0)} fps · ${hz} · late ${s.latePct.toFixed(1)}% · missed ${s.missedPct.toFixed(1)}%`;
    lines[1] = `${L.name}${this.gov.fixed >= 0 ? ' (fixed)' : ' (auto)'}${this.gov.bench > 0 ? ' benchmarking' : ''} · CPU level ${this.cApplied} · res ${(fb * (xm && xm.vpActive ? L.viewport * this.sharpStep : 1)).toFixed(2)}${this.sApplied > 0 ? ' (sharpness step ' + this.sApplied + ')' : ''} · fov ${L.foveation.toFixed(2)}`;
    lines[2] = `CPU ${s.updMs.toFixed(1)} update + ${s.rendMs.toFixed(1)} draw of ${s.period.toFixed(1)} ms${s.bound ? ' · late: ' + s.bound : ''} · anim ${C.anim}`;
    lines[3] = `${i.render.calls} calls · ${(i.render.triangles / 1000).toFixed(0)}k tris · ${i.programs ? i.programs.length : 0} prog · ${i.memory.textures} tex`;
    const vel = g.input && g.input.xr ? (g.input.right.hasXRVel ? 'XR' : 'pose') : 'desktop';     // (was on the Settings page)
    lines[4] = `heap ${this.heapMB.toFixed(0)} MB · long frames ${g.frameLog ? g.frameLog.count : 0} · velocity ${vel} · v${g.version}`;
    P.draw(lines, s.latePct >= 3);
  }

  // A one-off report (allocates: debugging only): the numbers now and memory estimates.
  report() {
    const g = this.game, r = g.renderer, i = r.info, s = this.stats;
    const mem = sceneMemory(g.scene, [g.drs && g.drs.group]);
    return {
      level: this.spec.name, cpuLevel: this.cApplied, fixed: this.gov.fixed >= 0, changes: this.gov.changes, cpuChanges: this.cgov.changes, device: this.device, remembered: this.remembered, rec: this.rec, sharpness: this.sharpness,
      sharpStep: this.sApplied, sharpMovable: this.sMov, sharpChanges: this.sgov.changes, viewport: this.game.xrManager ? this.game.xrManager.vpScale : null,
      fps: +s.fps.toFixed(1), latePct: +s.latePct.toFixed(2), missedPct: +s.missedPct.toFixed(2), updMs: +s.updMs.toFixed(2), rendMs: +s.rendMs.toFixed(2), bound: s.bound,
      calls: i.render.calls, triangles: i.render.triangles, programs: i.programs ? i.programs.length : 0, textures: i.memory.textures, geometries: i.memory.geometries,
      heapMB: typeof performance !== 'undefined' && performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
      ...mem,
    };
  }
}

// The GPU's name, where the browser tells (the remembered level is per headset).
function gpuName(r) {
  try {
    const gl = r.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  } catch { return ''; }
}

// Texture and geometry memory, estimated from what the scene (and `extra` groups) use:
// a texture w x h x 4 bytes (x 4/3 with mipmaps), a geometry its attribute and index arrays.
export function sceneMemory(scene, extra = []) {
  const tex = new Map(), geo = new Set();         // texture -> where it was first seen
  const visit = (o) => {
    if (o.geometry) geo.add(o.geometry);
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) {
      const at = (k) => `${o.name || o.type}.${k}`;
      for (const k in m) { const v = m[k]; if (v && v.isTexture && !tex.has(v)) tex.set(v, at(k)); }
      const u = m.uniforms || (m.userData && m.userData.uniforms);
      if (u) for (const k in u) { const v = u[k] && u[k].value; if (v && v.isTexture && !tex.has(v)) tex.set(v, at(k)); }
    }
  };
  scene.traverse(visit);
  for (const g of extra) if (g) g.traverse(visit);
  let texBytes = 0; const big = [];
  for (const [t, where] of tex) {
    const im = t.image || {}, w = im.width || (im.data && im.width) || 0, h = im.height || 0;
    const bpp = t.type === 1015 ? 16 : t.type === 1016 ? 8 : 4;         // (float / half float data textures)
    const mip = t.generateMipmaps !== false && t.minFilter !== 1006 && t.minFilter !== 1003 ? 4 / 3 : 1;
    const b = w * h * bpp * mip;
    texBytes += b;
    big.push([t.name || where, w, h, Math.round(b / 1024)]);
  }
  let geoBytes = 0;
  for (const g of geo) {
    const seen = new Set();
    for (const k in g.attributes) { const a = g.attributes[k], arr = a.isInterleavedBufferAttribute ? a.data.array : a.array; if (!seen.has(arr)) { seen.add(arr); geoBytes += arr.byteLength; } }
    if (g.index) geoBytes += g.index.array.byteLength;
  }
  big.sort((a, b) => b[3] - a[3]);
  return { textureMB: +(texBytes / 1048576).toFixed(1), textureCount: tex.size, geometryMB: +(geoBytes / 1048576).toFixed(1), geometryCount: geo.size, biggestTextures: big.slice(0, 12) };
}
