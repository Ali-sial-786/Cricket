// The change of the light on the ground (render/lighting.js), where nobody sees it happen. Pure JS: the game's env does the work.
//
// A new light has first to be worked out (env.prepare: the stands, the crowd, the turf and the skyline have theirs baked in), a
// little a frame: between balls only what goes in tiny steps, the rest in a menu, a scene or the dark. When it is known ahead what
// comes next (the second innings of a day-night match, the next game), that is ready long before it is wanted: ahead().
// Then it is put on in one frame, while the view is black: in the first dark moment there is (every scene of ceremony.js begins
// with one), or, if none comes within `wait` seconds, in a short one of its own. The black is held until it is all on the graphics
// chip, also what is behind you.
const OUT = 0.22, IN = 0.4;                      // s: its own dip
const HOLD = 2;                                 // frames the black is held after the change (what is new is sent when it is first drawn)
const BUDGET = { play: 0.7, soon: 1.5, menu: 2, dark: 40 };    // ms a frame: between balls, nothing due | something due | a menu is up | in the dark
const BUSY = new Set(['cue', 'runup', 'live', 'review']);

export class Daylight {
  constructor(g) {
    this.g = g;
    this.want = g.env.time;                      // the light there is to be
    this.wait = 0;                               // s until it has its own dark moment
    this.next = null;                            // the one after it, if known
    this.only = null;                            // (mixed reality: your room is lit as it is)
    this.held = false;                           // nobody changes it (the game's hidden run while the page loads: dressRehearsal.js)
    this.dip = false; this.shown = 0;
  }

  // The light is `key` from now on. wait: s a dark moment of somebody else's is waited for (0: at once).
  set(key, wait = 0) { if (key && !this.held) { this.want = key; this.wait = wait; } }
  // It will be that one some time later (null: nothing known).
  ahead(key) { if (!this.held) this.next = key; }
  // Only this one, at once, nothing dark about it (null: as it was wanted again).
  force(key) {
    this.only = key;
    const k = key || this.want;
    if (this.g.env.time !== k) this.change(k);
  }

  change(key) {
    const g = this.g, env = g.env;
    env.show(key);
    if (g.renderer) g.renderer.setClearColor(env.haze);
    env.drawAll(true); this.shown = HOLD;
  }

  // Once a frame, after the scenes have run (ceremony.js) and before the picture is drawn.
  update(dt) {
    const g = this.g, env = g.env, fade = g.replay && g.replay.fade, s = g.session, key = this.only || this.want, due = env.time !== key;
    if (this.shown > 0 && --this.shown === 0) env.drawAll(false);
    if (!due && this.dip) { this.dip = false; if (fade) fade.cut(IN); }                    // (its own dip: done, back in)
    if (!due && !this.next) return;
    env.prepare(due ? key : this.next);
    if (due && fade && fade.dark) {
      // (not all worked out yet: the black waits for it)
      fade.held = HOLD;
      if (g.perf && g.perf.rest) g.perf.rest(0.5);               // (long frames, black ones: not what the quality is judged by)
      if (!env.ready(key)) env.work(BUDGET.dark);
      if (env.ready(key)) this.change(key);
      return;
    }
    const menu = !!(g.ui && g.ui.menuOpen) || !s, busy = !menu && (BUSY.has(s.state) || !!(g.replay && g.replay.active));
    if (!busy) env.work(menu ? BUDGET.menu : due ? BUDGET.soon : BUDGET.play, menu);
    if (!due) return;
    if (this.dip && fade && !fade.fadingOut) { this.dip = false; this.wait = 0.5; }         // (somebody else brought the view back in)
    this.wait -= dt;
    if (this.dip || this.wait > 0 || busy) return;
    if (!fade) { this.change(key); return; }
    // (as much of it as can be is done before it gets dark, a few seconds at the most)
    if (fade.fadingOut || fade.level > 0 || (g.replay && g.replay.active) || (this.wait > -4 && !(menu ? env.ready(key) : env.nearly(key)))) return;
    this.dip = true; fade.fadeOut(OUT);
  }
}
