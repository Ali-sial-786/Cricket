// Your partner's call when you bat: is there a run in it? He goes by what can be seen -- where the ball is going, who is after it and how long the throw
// will take (Fielding.estimateBack) -- and can be wrong as anybody can: a dive that stops it, or a ball through somebody's hands, he has not reckoned
// with until it has happened. Pure JS: fieldController.js asks every frame, and shows what he says.
import { CONFIG } from '../config.js';
import { underThrow, STILL } from './running.js';

export const CALL = {
  first: 0.28,     // s after the ball is hit before he can tell
  off: 0.35,       // s it takes you to hear him and go
  yes: 0.15,       // s to spare, or more: there is a run in it ...
  quick: -0.12,    // ... or this: a sharp one (four times in five you are home) ...
  no: -0.55,       // ... or less: there is none; between the two he waits ...
  waits: 0.9,      // ... no longer than this: then it is no
  idle: -1.0,      // ... this far from one: nobody asks
  again: 0.4,      // s before he changes his mind
  next: 0.9,       // s before you are home: he has looked at the next one
  turn: 0.62,      // (runs) this much of it still to go, or more: you can still turn back ...
  lost: -0.75,     // ... and he says so, throw or no throw, when you are this many s short
};
// What he says: the prompt's text, its colour, how long it stays (s), and the buzz in the hand that runs (0: none).
export const SAYS = {
  yes: ['YES!', '#7dff8a', 1.2, 0.45], quick: ['YES!  Quick!', '#c9f56a', 1.2, 0.45], no: ['NO!', '#ff7a6b', 1, 0], wait: ['WAIT…', '#ffd34d', 1, 0],
  more: ['YES!  Another!', '#7dff8a', 1.2, 0.45], hurry: ['Another!  Quick!', '#c9f56a', 1.2, 0.45], enough: ['No more!', '#ff7a6b', 1, 0],
  back: ['GO BACK!', '#ff7a6b', 1.2, 0.7], dive: ['DIVE!', '#ffd34d', 0.8, 0.7],
};

// s to spare for the next run as things stand (t: now); -Infinity: a catch is on; Infinity: nobody has it.
export function toSpare(L, r, t, cfg = CONFIG) {
  const F = cfg.field, th = L.throw, p = L.plan;
  if (p && p.airborne && !L.byes && !L.fielded && !L.dropped) return -Infinity;
  const back = th ? th.tArrive - t : L.estimateBack(t), on = r.running || (r.completed > 0 && r.idle <= STILL);
  return back - (r.running ? r.timeLeft : CALL.off) - (on ? F.runNext : F.runFirst);
}

export class Partner {
  constructor() { this.run = 0; this.said = ''; this.was = ''; this.at = 0.5; this.from = 0.5; this.ask = false; this.told = ''; this.toldRun = 0; }
  reset() { this.run = 0; this.said = this.was = ''; this.from = -1e9; this.ask = false; this.told = ''; this.toldRun = 0; }
  // Something has happened out there: what he said before does not count. secs: ... and it is worth a look first (a misfield, a dropped catch, a
  // throw gone by), and an answer either way.
  look(t, secs = 0) { this.was = this.said; this.said = ''; this.at = -1e9; this.from = t + secs; this.ask = secs > 0; }

  // t: now; L: the field; r: the running. -> a key of SAYS, or '' (nothing new).
  hear(t, L, r) {
    if (L.hitT == null || L.dead || L.outcome || L.throwArrived || !r.active || r.closed || t - L.hitT < CALL.first) return '';
    const n = r.completed + (r.running ? 1 : 0) + 1, up = L.plan && L.plan.airborne;
    if (r.running) {
      // This one is in danger: the throw will beat you; or it is nowhere near a run, and you have only just set off.
      const run = n - 1, u = r.goingBack || r.diving ? null : L.throw ? underThrow(r, t, L.throw) : !up && r.remaining > CALL.turn && L.estimateBack(t) - r.timeLeft < CALL.lost ? 'back' : null;
      if (u !== null && !(this.toldRun === run && (this.told === u || this.told === 'dive'))) { this.told = u; this.toldRun = run; return u; }
      if (r.goingBack || r.timeLeft > CALL.next || this.toldRun === run) return '';
    }
    if (t < this.from || L.boundaryAhead()) return '';                   // (on its way to the rope: they watch it go)
    if (n !== this.run) { this.run = n; this.said = this.was = ''; this.at = t; }
    const s = toSpare(L, r, t);
    let w = s === -Infinity ? 'wait' : s > CALL.yes ? 'yes' : s > CALL.quick ? 'quick' : s < CALL.no ? 'no' : 'wait';
    if (w === 'quick' && this.said === 'yes') w = 'yes';                 // (said so already)
    if (w === 'wait' && this.said === 'wait' && s !== -Infinity && t - this.at > CALL.waits) w = 'no';
    if (w === this.said || (this.said !== '' && t - this.at < CALL.again)) return '';
    if (w === 'wait' && (n > 1 || this.said === 'no')) return '';        // (he keeps looking; no was no)
    // (nobody asks for a run in a ball straight to a man; nor again once he has said no)
    const quiet = w === 'no' && !this.ask && (this.was === 'no' || (this.said === '' && s < CALL.idle));
    this.said = w; this.at = t; this.ask = false;
    return quiet ? '' : n === 1 ? w : w === 'yes' ? 'more' : w === 'quick' ? 'hurry' : 'enough';
  }
}
