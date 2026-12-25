// Dynamic quality: the levels, how frames are landing (FrameStats) and the
// governor that picks a level from that. Pure JS (no three.js, no DOM), so the
// rules are unit-tested (tests/quality.test.js); render/perf.js wires the
// levers to the renderer, the XR session and the scene.
//
// Nobody here has timed the game on a Quest 3S, so instead of guessing one
// setting the game measures itself: in WebXR the frame callback comes once
// per display refresh it makes, so a frame that took too long shows up as a
// gap of two (or more) refresh periods. A missed refresh is reprojected by
// the compositor (smear / judder): that is the signal. The governor drops a
// level fast when refreshes are missed for about a second, climbs back
// slowly after a long clean spell, and backs off (twice as long each time)
// from a level that failed soon after it climbed to it, so it never
// oscillates. It holds still during loading, menus, camera cuts and for a
// moment after every change (its own window must refill first).

// Two ladders, because two things can run out and they need different cures:
//
// LEVELS (the graphics ladder; index 0 is the best, Ultra is the game as designed): what costs GPU time,
// cheapest visual loss first. It is only blamed for late frames when the game's own CPU work leaves
// room in the period (FrameStats.bound), so a slow CPU never costs picture quality it cannot buy back.
//   hz          highest display rate asked for (capped by CONFIG.xr.maxFrameRate). 72 Hz that holds beats
//               90 Hz that judders, and it is a quarter off every other cost. The rate is never changed
//               upward in a game, and downward only between balls (render/perf.js): a switch is a hiccup
//   foveation   fixed foveation (XRProjectionLayer.fixedFoveation): the lens edges at lower resolution. The
//               graphics ladder's main lever, because it is the only one that leaves the middle of the view
//               at full resolution. Low at the top: a batter stands side-on and looks at the bowler partly
//               out of the corner of the eye, which is where foveation takes resolution away
//   viewport    dynamic viewport scale: 1 at every level. The resolution is what makes far things (the bowler,
//               the ball out of the hand, fielders) readable; the owner asked for it back twice
//   crowd       share of spectators drawn (whole quarters, spread through the stands); crowdAnim: their motion
//   shadows     2 sun shadows of every limb + contact pools · 1 legs and trunk · 0 one soft blob a figure + contact pools
//   detail      players' procedural cloth folds and bump (the decals, faces and lighting stay)
//   lodNear     distance (m) inside which a player gets the full-detail mesh
//   turf        the turf's / pitch's blade-and-clay detail texture
//   particles   share of dust / spark particles spawned
//   visionSteps / visionRegion  caps on the vision correction's steps per frame and corrected area (when it is on)
// The eye buffers' own size (the framebuffer scale) is the player's Sharpness setting, fixed for the session;
// on Auto with Standard sharpness the drawn part of it is stepped down before the levels (sharpSteps).
export const LEVELS = [
  { name: 'Ultra',   hz: 90, foveation: 0.25, viewport: 1.0, crowd: 1.0,  crowdAnim: true,  shadows: 2, detail: true,  lodNear: 13, turf: true,  turfFar: 1e4, sky: 1, particles: 1.0,  visionSteps: 6, visionRegion: 1.0 },
  { name: 'High',    hz: 72, foveation: 0.25, viewport: 1.0, crowd: 1.0,  crowdAnim: true,  shadows: 2, detail: true,  lodNear: 13, turf: true,  turfFar: 1e4, sky: 1, particles: 1.0,  visionSteps: 4, visionRegion: 1.0 },
  { name: 'Medium',  hz: 72, foveation: 0.25, viewport: 1.0, crowd: 1.0,  crowdAnim: true,  shadows: 2, detail: true,  lodNear: 13, turf: true,  turfFar: 12,  sky: 0, particles: 0.75, visionSteps: 2, visionRegion: 0.9 },
  { name: 'Low',     hz: 72, foveation: 0.5,  viewport: 1.0, crowd: 1.0,  crowdAnim: true,  shadows: 1, detail: true,  lodNear: 12, turf: true,  turfFar: 12,  sky: 0, particles: 0.5,  visionSteps: 1, visionRegion: 0.8 },
  { name: 'Minimum', hz: 72, foveation: 0.75, viewport: 1.0, crowd: 0.75, crowdAnim: false, shadows: 0, detail: false, lodNear: 10, turf: false, turfFar: 12,  sky: 0, particles: 0.35, visionSteps: 1, visionRegion: 0.7 },
];
export const QUALITY_NAMES = ['auto', ...LEVELS.map((l) => l.name.toLowerCase())];   // the setting's values

// CPU_LEVELS (the processor ladder): what costs the game's own time on the one JavaScript thread.
// Blamed when the update and the draw submission together nearly fill the period.
//   hz          as above (the effective rate is the lower of the two ladders')
//   anim        how often far, calm figures get a new pose (render/humanoid.js ANIM_LOD, render/perf.js ANIM_LEVELS: 0 as designed ... 2 sparse)
//   shadows / particles   as above (the lower of the two ladders' wins)
export const CPU_LEVELS = [
  { hz: 90, anim: 0, shadows: 2, particles: 1.0 },
  { hz: 72, anim: 0, shadows: 2, particles: 1.0 },
  { hz: 72, anim: 1, shadows: 1, particles: 0.5 },
  { hz: 72, anim: 2, shadows: 0, particles: 0.35 },
];
// A level fixed in the settings: the processor level that goes with it.
export const cpuLevelFor = (i) => [0, 1, 1, 2, 3][i] ?? 1;

// Sharpness: the eye buffers' scale for the NEXT session (most runtimes fix it at session start).
// 1.0 is the headset's recommended size; more is supersampling, which costs the GPU its square.
// It is the player's choice and nothing else: an earlier version tuned it by itself from one
// session to the next (a step up after a good session, to 130%; a step down after a bad one, to
// 90%, never retried), which on the owner's headset ratcheted the load up until the governor had
// to strip the picture, then left the resolution low. 'auto' (old saves) is the standard size.
// The eye buffers' size (the Sharpness setting), as a multiple of the size the headset's browser
// recommends (1.0). On the Quest that recommended size is under the panel's own pixel count:
// XRWebGLLayer.getNativeFramebufferScaleFactor(session) (`native`, about 1.2) reaches it. Standard
// (the default) is the panel's own pixels; Lighter is the browser's size; High supersamples.
export const SHARPNESS_NAMES = ['lighter', 'standard', 'high'];
export const NATIVE_SCALE = 1.2;          // (until a session has told us the headset's)
export function sharpnessScale(name, native) {
  const n = Math.min(1.5, Math.max(1, native > 0 ? native : NATIVE_SCALE));
  return name === 'lighter' ? 1 : name === 'high' ? Math.min(1.6, n * 1.15) : n;
}

// In a session the eye buffers' size is fixed, but the part of them drawn is not (XRView.requestViewportScale,
// render/session.js): on Auto, with Sharpness left at Standard, a GPU that falls short gives up sharpness
// first, toward Lighter's pixel count, before the graphics ladder takes anything (the sky, the turf's far
// detail, foveation: the owner's "auto is worse"), and gets it back last. The steps, as viewport scales of
// a Standard eye buffer: full, half-way, and Lighter's size (1 / native: the browser's recommended size).
// Sharpness chosen by the player (Lighter, High) or a fixed graphics level is never moved.
export function sharpSteps(native) {
  const n = Math.min(1.5, Math.max(1, native > 0 ? native : NATIVE_SCALE)), low = 1 / n;
  return [1, (1 + low) / 2, low];
}
export const sharpMovable = (quality, sharpness, viewportOK) => quality === 'auto' && sharpness === 'standard' && !!viewportOK;
// Which of the two (graphics level `level`, sharpness step `sharp` of `steps`) answers late frames
// blamed on the GPU, and which may climb on a clean spell. One ladder in effect: at 90 Hz (level 0) the
// rate goes first, as before; at 72 Hz sharpness steps down to its last before the levels drop; coming
// back, the levels climb first (while they can, `gClimbOK`) and sharpness last.
// -> { g: blame the levels, s: blame sharpness, sClimbOK }
export function graphicsTurn(level, sharp, steps, movable, blame, gClimbOK) {
  if (!movable) return { g: blame, s: false, sClimbOK: false };
  const sLeft = sharp < steps - 1;
  return { g: blame && (level === 0 || !sLeft), s: blame && level >= 1 && sLeft, sClimbOK: !(level > 0 && gClimbOK) };
}

// Where the next session (or, with 72 Hz held easily, the next game: perf.js) starts, from how this one went (the display
// rate is only ever raised between two of them, on evidence; a switch in play is a hiccup). rec: { level, cpu, hz90Fail };
// ses: { s: seconds of play, start: graphics level it began at, typical: the level it spent most
// of its time at, cpu: the processor level likewise, latePct: late frames over the play,
// fell: it had to go back from 90 Hz; fits90: the game's own work would fit a 90 Hz period with room to spare }.
export const RATE_TRIAL_S = 120;
export function nextStart(rec = {}, ses = null) {
  let level = rec.level ?? null, cpu = rec.cpu ?? null, hz90Fail = rec.hz90Fail || 0;
  if (!ses || !(ses.s >= RATE_TRIAL_S)) return { level, cpu, hz90Fail };
  if (ses.start === 0 && (ses.typical >= 1 || ses.fell)) { hz90Fail++; level = Math.max(1, ses.typical); cpu = Math.max(1, ses.cpu); }       // 90 Hz did not hold
  else if (ses.typical === 1 && ses.cpu <= 1 && ses.latePct < 1.5 && ses.fits90 && hz90Fail < 2) { level = 0; cpu = 0; }   // try 90 Hz next time
  else { level = ses.typical; cpu = ses.cpu; }
  return { level, cpu, hz90Fail };
}

// Settings value ('auto' | 'ultra' ...) -> fixed level index, or -1 for auto.
export function fixedLevel(setting) {
  const i = LEVELS.findIndex((l) => l.name.toLowerCase() === setting);
  return i;
}

// How frames are landing, over a rolling window (default 1 s). One call a
// frame; nothing is allocated after the constructor.
//   frame(nowMs, updMs, rendMs): this frame's callback time and the CPU ms
//   spent in the game's update and in submitting the draw.
// A refresh is "missed" when the gap since the frame before is more than
// 1.5 periods of the target rate (round(gap / period) - 1 refreshes went by
// without a new frame). Without a target (a monitor: the rate is the
// screen's) the period is learnt from the shortest recent gaps.
export class FrameStats {
  constructor({ windowMs = 1000, cap = 256 } = {}) {
    this.windowMs = windowMs; this.cap = cap;
    this.t = new Float64Array(cap); this.miss = new Uint8Array(cap); this.upd = new Float32Array(cap); this.rend = new Float32Array(cap); this.lw = new Float32Array(cap);
    this.head = 0; this.n = 0;
    this.sumMiss = 0; this.sumLate = 0; this.sumUpd = 0; this.sumRend = 0; this.sumLW = 0;
    this.lastAt = null; this.lastGap = 0; this.prevWork = 0;
    this.period = 1000 / 72; this.targetHz = 0;
    this.totalFrames = 0; this.totalMissed = 0;
    this.learnt = 1000 / 60;
  }

  setTarget(hz) { this.targetHz = hz || 0; if (hz) this.period = 1000 / hz; }
  reset() { this.head = 0; this.n = 0; this.sumMiss = this.sumLate = this.sumUpd = this.sumRend = this.sumLW = 0; this.lastAt = null; this.prevWork = 0; }

  frame(now, updMs = 0, rendMs = 0) {
    const gap = this.lastAt == null ? 0 : now - this.lastAt;
    this.lastAt = now; this.lastGap = gap;
    if (!this.targetHz && gap > 0) {
      // (no target: follow the shortest gaps, slowly upward so a slow spell is not taken for the rate)
      this.learnt = gap < this.learnt ? this.learnt * 0.8 + gap * 0.2 : this.learnt * 0.999 + gap * 0.001;
      this.period = this.learnt;
    }
    let missed = 0;
    if (gap > this.period * 1.5) missed = Math.min(255, Math.round(gap / this.period) - 1);
    // drop what has left the window (and the oldest when full)
    while (this.n > 0) {
      const i = (this.head - this.n + this.cap) % this.cap;
      if (this.n < this.cap && now - this.t[i] <= this.windowMs) break;
      this.sumMiss -= this.miss[i]; this.sumLate -= this.miss[i] > 0 ? 1 : 0; this.sumUpd -= this.upd[i]; this.sumRend -= this.rend[i]; this.sumLW -= this.lw[i];
      this.n--;
    }
    const j = this.head;
    // (a frame comes late because of the work done in the one before it: that work is what is weighed)
    const lw = missed > 0 ? this.prevWork : 0;
    this.prevWork = updMs + rendMs;
    this.t[j] = now; this.miss[j] = missed; this.upd[j] = updMs; this.rend[j] = rendMs; this.lw[j] = lw;
    this.sumMiss += missed; this.sumLate += missed > 0 ? 1 : 0; this.sumUpd += updMs; this.sumRend += rendMs; this.sumLW += lw;
    this.head = (j + 1) % this.cap; this.n++;
    this.totalFrames++; this.totalMissed += missed;
    return missed;
  }

  // Over the window: refreshes missed as a share of all refreshes (%): what you see.
  get missedPct() { const n = this.n + this.sumMiss; return n > 0 ? (this.sumMiss / n) * 100 : 0; }
  // Frames that came late as a share of frames (%): what the governor reads. One long hitch
  // (a GC, a first-time upload) is one late frame however many refreshes it covered, so it
  // cannot by itself cost a level; a GPU that cannot keep up makes most frames late.
  get latePct() { return this.n > 0 ? (this.sumLate / this.n) * 100 : 0; }
  get fps() {
    if (this.n > 1) return (this.n - 1) * 1000 / Math.max(1, this.spanMs);
    return this.lastGap > 0 ? 1000 / this.lastGap : 0;          // (under one frame a window: the last gap)
  }
  get updMs() { return this.n ? this.sumUpd / this.n : 0; }
  get rendMs() { return this.n ? this.sumRend / this.n : 0; }
  // Seconds of frames in the window (the governor waits for a full one).
  get spanMs() { return this.n > 1 ? this.t[(this.head - 1 + this.cap) % this.cap] - this.t[(this.head - this.n + this.cap) % this.cap] : 0; }
  // Where the time goes when frames are late: 'cpu' when the game's own work (update + draw
  // submission) in the frames that ran over nearly filled the period, 'gpu' when it left most
  // of it (the GPU or the compositor did not finish), 'both' in between (either could be the
  // cause), '' when none are late.
  get work() { return this.updMs + this.rendMs; }
  get bound() {
    if (this.latePct < 1 || this.sumLate <= 0) return '';
    const w = this.sumLW / this.sumLate / this.period;
    return w > 0.75 ? 'cpu' : w < 0.5 ? 'gpu' : 'both';
  }
}

// A governor (one per ladder). update(dt, latePct, paused, windowFull) once a frame
// (dt in seconds, latePct: FrameStats.latePct); returns the level to use (an
// index into LEVELS). It drops when frames have been late (>= dropPct of the
// last second's) for badS on end: within about a second of trouble starting.
export class Governor {
  constructor({ levels = LEVELS.length, start = 0, top = 0, dropPct = 8, bigDropPct = 40, cleanPct = 1,
    badS = 0.5, climbS = 10, holdS = 2, probationS = 15, maxClimbS = 160, topPct = 0 } = {}) {
    Object.assign(this, { levels, top, dropPct, bigDropPct, cleanPct, badS, climbS, holdS, probationS, maxClimbS, topPct });
    this.late = 0; this.spell = 0;  // the late share on the whole (over the last quarter of a minute) at this level, and s of play at it
    this.bad = 0;                   // s the late share has been over dropPct
    this.level = Math.max(top, Math.min(levels - 1, start));
    this.fixed = -1;                // >= 0: a level chosen in the settings
    this.hold = holdS;              // s before the next decision
    this.clean = 0;                 // s of clean frames at this level
    this.fails = new Uint8Array(levels);   // failed climbs to each level (the wait to climb there doubles each time)
    this.sinceClimb = Infinity;     // s since the last climb (a drop inside probation counts as its failure)
    this.bench = 0;                 // s of benchmark left: quick decisions, menus allowed
    this.changes = 0;
    this.lastReason = '';
  }

  setFixed(i) {
    this.fixed = i;
    if (i >= 0) this.level = i;
    else this.hold = this.holdS;
  }

  // The first seconds in the headset: drop on half a second of misses, climb after 2 s clean.
  benchmark(seconds) { this.bench = seconds; this.hold = Math.min(this.hold, 0.5); }

  climbNeed(level) { return Math.min(this.maxClimbS, this.climbS * Math.pow(2, this.fails[level])); }

  set(level, reason) {
    level = Math.max(this.top, Math.min(this.levels - 1, level));
    if (level === this.level) return;
    if (level < this.level) this.sinceClimb = 0;
    this.level = level; this.changes++; this.lastReason = reason;
    this.hold = this.bench > 0 ? 1.0 : this.holdS; this.clean = 0; this.bad = 0; this.late = 0; this.spell = 0;
  }

  // blame: late frames count against this ladder (else it only refuses to climb while they last);
  // climbOK: the level above is worth trying (e.g. the CPU would fit a faster rate's period).
  update(dt, latePct, paused = false, windowFull = true, blame = true, climbOK = true) {
    if (this.fixed >= 0) return (this.level = this.fixed);
    const bench = this.bench > 0;
    if (bench) this.bench -= dt;
    this.sinceClimb += dt;
    if (paused && !bench) { this.clean = 0; this.bad = 0; return this.level; }
    if (this.hold > 0) { this.hold -= dt; this.clean = 0; this.bad = 0; return this.level; }
    if (!windowFull) return this.level;
    // topPct: the top level is the faster rate, and one frame late here and there all the time is worse than the slower rate
    // without any: it has to be clean on the whole, not only never bad.
    if (this.topPct && this.level === 0) {
      this.spell += dt; this.late += (latePct - this.late) * Math.min(1, dt / Math.min(15, this.spell));
      if (blame && this.spell > 12 && this.late >= this.topPct) { if (this.fails[0] < 8) this.fails[0]++; this.set(1, `late ${this.late.toFixed(1)}% on the whole`); return this.level; }
    }
    if (blame && latePct >= this.dropPct) {
      this.bad += dt; this.clean = 0;
      if (this.bad < (bench ? this.badS / 2 : this.badS)) return this.level;
      // a climb that failed soon after: wait twice as long before trying that level again
      if (this.sinceClimb < this.probationS && this.fails[this.level] < 8) this.fails[this.level]++;
      this.set(this.level + (latePct >= this.bigDropPct ? 2 : 1), `late ${latePct.toFixed(0)}%`);
      return this.level;
    }
    this.bad = 0;
    if (latePct <= this.cleanPct && climbOK) this.clean += dt; else this.clean = 0;
    if (this.level > this.top && this.clean >= (bench ? 2 : this.climbNeed(this.level - 1))) this.set(this.level - 1, 'clean');
    return this.level;
  }
}

// On a monitor there are no levels: the game is drawn as designed, and what a big screen on a small graphics chip can
// spare is how finely it is drawn (device pixels to the page's one). From the screen's own (two at most, no more than
// DESK_MOST in all) down in steps of a third fewer, never under DESK_LEAST pixels or DESK_COARSE.
export const DESK_MOST = 8.3e6, DESK_LEAST = 1.3e6, DESK_COARSE = 0.6;
export function deskSteps(dpr, w, h) {
  const n = Math.max(1, w * h), out = [Math.min(dpr > 0 ? dpr : 1, 2, Math.sqrt(DESK_MOST / n))];
  for (let r = out[0] * 0.82; r >= DESK_COARSE && r * r * n >= DESK_LEAST; r *= 0.82) out.push(r);
  return out;
}
// Is a monitor's picture stuttering for want of graphics power (S: FrameStats)? Under 57 pictures a second; or, on a
// screen of up to a hundred, one in ten late (a faster one at half its rate is still smoother than most). Not when the
// game's own work fills the time.
export function deskSlow(S) {
  const f = S.fps;
  if (f < 5 || S.spanMs < 900 || S.work > 0.6 * 1000 / f) return false;
  return f < 57 || (S.latePct > 10 && f < 100 && S.period > 9.5);
}
// Its governor: down a step when that has gone on for `badS`, never back up for the same window (nothing says from here how
// near the edge it runs, and up and down again is worse than either) -- unless even the last step brought nothing: then it
// is not the pixels (a browser saving the battery shows thirty pictures a second whatever they cost), and all are given back.
export class DeskGuard {
  constructor({ badS = 2.5, holdS = 2 } = {}) { this.badS = badS; this.holdS = holdS; this.key = ''; this.steps = [1]; this.from(0); }
  from(at) { this.at = at; this.bad = 0; this.hold = this.holdS; this.fps = 0; this.done = false; }
  // The window: its device pixel ratio and size in the page's pixels. A new one starts at the top. -> the ratio to draw at
  size(dpr, w, h) { const k = `${dpr}|${w}|${h}`; if (k !== this.key) { this.key = k; this.steps = deskSteps(dpr, w, h); this.from(0); } return this.ratio; }
  get ratio() { return this.steps[this.at]; }
  // Once a frame; paused: no play to judge by. -> the ratio it should be drawn at
  update(dt, S, paused = false) {
    if (this.done || this.steps.length < 2 || paused) { this.bad = 0; return this.ratio; }
    if (this.hold > 0) { this.hold -= dt; this.bad = 0; return this.ratio; }
    this.bad = deskSlow(S) ? this.bad + dt : 0;
    if (this.bad < this.badS) return this.ratio;
    if (!this.at) this.fps = S.fps;
    if (this.at < this.steps.length - 1) { this.at++; this.bad = 0; this.hold = this.holdS; }
    else { this.done = true; if (S.fps < this.fps * 1.15) this.at = 0; }
    return this.ratio;
  }
}

// A short stable key for "this headset / this GPU" (the remembered level is per device).
export function deviceKey(ua = '', gpu = '') {
  const m = /(Quest[^;)]*|Pico[^;)]*|Vive[^;)]*|Android [0-9.]+; [^;)]+)/.exec(ua);
  const s = `${m ? m[1].trim() : /Windows|Mac OS X|Linux|CrOS/.exec(ua)?.[0] || 'device'}|${gpu}`;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${(m ? m[1] : 'pc').replace(/[^A-Za-z0-9]+/g, '').slice(0, 16)}-${(h >>> 0).toString(36)}`;
}

// The level to start at: the one remembered for this device, else a guess
// (a standalone headset one below the top: 72 Hz, everything on; a PC the top).
export function startLevel(remembered, ua = '', levels = LEVELS.length) {
  if (remembered != null && remembered >= 0 && remembered < levels) return remembered;
  return /Quest|Pico|OculusBrowser|Android/.test(ua) ? 1 : 0;
}
