// The end of a game on its page (ui.js, the 'result' page): a match's two innings side by side, an innings' whole
// scorecard however many batted, and the lines under them (the player of the match, what it means for the cup, what is
// new in the book). Canvas 2D, drawn once.
import { C, font, rr, surface, caps, drawIcon, teamBlock, teamByName, slant } from './theme.js';
import { fillFit } from './panel.js';
import { drawResultBody, drawWheel, brief } from './broadcast.js';
import { wagonShots } from '../game/scoring.js';
import { drawCrest } from '../render/crests.js';
import { TEAMS } from '../game/teams.js';

const N = 'menu';
const oversOf = (balls) => `${Math.floor(balls / 6)}.${balls % 6}`;
const say = (c, t, x, y, maxW, weight, size, min, color, align = 'left') => { c.fillStyle = color; c.textAlign = align; c.textBaseline = 'middle'; return fillFit(c, t, x, y, maxW, weight, size, min, N); };
const idOf = (name) => { for (const k in TEAMS) if (TEAMS[k].name === name) return k; return null; };

// Two innings, the first on the left: crest, score, the best with the bat, the best with the ball against them.
// win: the side that won (its box is edged in gold); superOver: { a, b } its two innings in the same order, or null.
export function drawMatchCard(c, rect, { pair, win = null, superOver = null }) {
  const { x, y, w } = rect, so = superOver ? 42 : 0, h = rect.h - so, G = 18, cw = (w - G) / 2;
  const head = 78, rows = Math.max(1, Math.min(4, Math.floor((h - head - 46) / 30))), rh = Math.min(34, (h - head - 46) / rows);
  pair.forEach((inn, i) => {
    const cx = x + i * (cw + G), card = inn.card, name = card.team || inn.label, id = idOf(name), won = win === name, R = cx + cw - 18;
    surface(c, cx, y, cw, h, 18, { top: '#1b2a46', bottom: '#121d33', lift: false });
    if (won) { rr(c, cx + 1.5, y + 1.5, cw - 3, h - 3, 17); c.strokeStyle = 'rgba(255,201,60,0.75)'; c.lineWidth = 3; c.stroke(); }
    if (id) drawCrest(c, id, cx + 14, y + 8, 64); else teamBlock(c, teamByName(name), cx + 14, y + 16, 64, 44, 26);
    c.font = font(900, 46); const sw = c.measureText(inn.scoreText).width;
    say(c, inn.scoreText, cx + 92, y + 30, 170, 900, 46, 30, '#ffffff');
    say(c, `${inn.overs} ov`, cx + 102 + Math.min(170, sw), y + 35, cw - 120 - Math.min(170, sw), 600, 24, 18, C.text3);
    say(c, name, cx + 92, y + 62, cw - 110, 700, 22, 16, won ? C.accentHi : C.text2);
    const bats = card.battedList().slice().sort((p, q) => q.runs - p.runs || p.balls - q.balls).slice(0, rows);
    bats.forEach((b, k) => {
      const cy = y + head + (k + 0.5) * rh;
      if (k % 2 === 0) { c.fillStyle = 'rgba(255,255,255,0.045)'; c.fillRect(cx + 8, cy - rh / 2, cw - 16, rh); }
      say(c, b.name, cx + 18, cy, cw - 170, 700, 24, 17, C.text);
      say(c, `(${b.balls})`, R, cy + 1, 58, 600, 21, 16, C.text3, 'right');
      say(c, `${b.runs}${b.out ? '' : '*'}`, R - 62, cy, 70, 900, 25, 17, C.accentHi, 'right');
    });
    const best = card.bowlers.filter((q) => q.balls > 0).sort((p, q) => q.wickets - p.wickets || p.runs - q.runs)[0];
    const by = y + h - 24;
    // (few batters: where the runs went, in the room they leave)
    const top = y + head + bats.length * rh, free = by - 24 - top, X = card.extrasTotal();
    const L = [`${inn.fours} four${inn.fours === 1 ? '' : 's'}`, `${inn.sixes} six${inn.sixes === 1 ? '' : 'es'}`, `${X} extra${X === 1 ? '' : 's'}`];
    if (free >= 92) {
      const Rw = Math.min(56, free / 2 - 6), my = top + free / 2;
      drawWheel(c, cx + 34 + Rw, my, Rw, wagonShots(inn.log), inn.left);
      L.forEach((t, k) => say(c, t, cx + 60 + 2 * Rw, my + (k - 1) * 30, cw - 2 * Rw - 80, 600, 23, 17, k === 0 ? C.four : k === 1 ? C.six : C.text2));
    } else if (free >= 30) say(c, L.join('  ·  '), cx + 18, top + free / 2, cw - 36, 600, 22, 16, C.text3);
    c.fillStyle = 'rgba(255,255,255,0.14)'; c.fillRect(cx + 16, by - 20, cw - 32, 2);
    if (best) {
      drawIcon(c, 'ball', cx + 30, by, 24, C.accent);
      say(c, best.name, cx + 50, by, cw - 220, 700, 23, 16, C.text2);
      say(c, `${best.wickets}/${best.runs} (${oversOf(best.balls)})`, R, by, 140, 800, 24, 16, C.text, 'right');
    }
  });
  if (!superOver) return;
  const cy = y + h + so / 2 + 3, t = (i) => `${teamByName(i.card.team || i.label).short} ${i.scoreText}`;
  c.font = font(900, 24); const tag = 'SUPER OVER', tw = c.measureText(tag).width + 40, text = `${t(superOver[0])}   ·   ${t(superOver[1])}`;
  c.font = font(800, 28); const ww = c.measureText(text).width, x0 = x + w / 2 - (tw + 18 + ww) / 2;
  slant(c, x0, cy - 17, tw, 34, 8); c.fillStyle = C.primary; c.fill();
  say(c, tag, x0 + tw / 2, cy + 1, tw - 24, 900, 22, 16, '#04150d', 'center');
  say(c, text, x0 + tw + 18, cy + 1, w - tw - 40, 800, 28, 18, '#ffffff');
}

// An innings' whole card. As many as fit one under the other with how each was out, the bowling, the falls and the
// balls beside them (broadcast.js); a longer list in two columns, the bowlers in a row under it.
export function drawCard(c, rect, inn) {
  const bats = inn.card.battedList();
  if ((bats.length + 2) * 30 + 48 <= rect.h) return drawResultBody(c, rect, { inn });
  const { x, y, w, h } = rect, card = inn.card, team = teamByName(card.team || inn.label), G = 22, cw = (w - G) / 2;
  const bowl = card.bowlers.filter((b) => b.balls > 0 || b.runs > 0).slice(0, 6), foot = 84, head = 46;
  const per = Math.ceil((bats.length + 1) / 2), rh = Math.min(38, (h - head - foot) / per), fs = Math.round(Math.min(25, rh * 0.74));
  teamBlock(c, team, x, y, 66, 34, 20);
  caps(c, 'BATTING', x + 80, y + 18, 20, C.accent);
  say(c, `${inn.scoreText}`, x + w - 118, y + 18, 200, 900, 36, 24, '#ffffff', 'right');
  say(c, `(${inn.overs} ov)`, x + w - 4, y + 21, 106, 600, 23, 16, C.text3, 'right');
  const cell = (i) => ({ cx: x + (i < per ? 0 : cw + G), cy: y + head + ((i % per) + 0.5) * rh });
  bats.forEach((b, i) => {
    const { cx, cy } = cell(i), at = !b.out;
    if ((i % per) % 2 === 0) { c.fillStyle = 'rgba(255,255,255,0.045)'; c.fillRect(cx, cy - rh / 2, cw, rh); }
    c.font = font(700, fs); const nw = Math.min(cw * 0.46, c.measureText(b.name).width);
    say(c, b.name, cx + 8, cy, cw * 0.46, 700, fs, 15, at ? C.text : C.text2);
    say(c, at ? 'not out' : brief(b.out), cx + 18 + nw, cy + 1, cw - nw - 134, 500, Math.round(fs * 0.76), 12, at ? C.primaryHi : C.text3);
    say(c, `${b.runs}${at ? '*' : ''}`, cx + cw - 52, cy, 60, 900, fs, 15, at ? C.accentHi : C.text, 'right');
    say(c, String(b.balls), cx + cw - 6, cy, 42, 600, Math.round(fs * 0.84), 14, C.text3, 'right');
  });
  const e = card.extras, L = cell(bats.length);
  say(c, `Extras  (b ${e.byes}, w ${e.wides}, nb ${e.noBalls})`, L.cx + 8, L.cy, cw - 90, 500, Math.round(fs * 0.86), 14, C.text3);
  say(c, String(card.extrasTotal()), L.cx + cw - 52, L.cy, 60, 800, fs, 15, C.text2, 'right');
  // The bowlers, a cell each.
  const by = y + h - foot + 12, bw = w / Math.max(4, bowl.length);
  c.fillStyle = 'rgba(255,255,255,0.14)'; c.fillRect(x, by - 7, w, 2);
  bowl.forEach((b, i) => {
    const cx = x + i * bw;
    say(c, b.name, cx + 6, by + 18, bw - 14, 700, 22, 14, C.text2);
    say(c, `${b.wickets}/${b.runs}`, cx + 6, by + 49, bw * 0.5, 900, 27, 17, b.wickets ? C.accentHi : C.text);
    c.font = font(900, 27); const fw = Math.min(bw * 0.5, c.measureText(`${b.wickets}/${b.runs}`).width);
    say(c, `${oversOf(b.balls)} ov`, cx + 16 + fw, by + 50, bw - fw - 26, 600, 20, 14, C.text3);
  });
}

// The lines under the card, bottom up: { icon, tag, text, col }. fresh: the milestones of this game (season.js).
export function footLines(r, fresh = []) {
  const L = [];
  if (fresh.length) L.push({ icon: 'medal', tag: fresh.length > 1 ? 'NEW MILESTONES' : 'NEW MILESTONE', text: fresh.slice(0, 3).map((n) => n.title).join('  ·  ') + (fresh.length > 3 ? `  ·  +${fresh.length - 3}` : ''), col: C.accent });
  if (r.cupLine) L.push({ icon: 'trophy', tag: 'THE CUP', text: r.cupLine, col: r.cup && r.cup.champion ? C.accent : C.primary });
  if (r.potm) L.push({ icon: null, tag: 'PLAYER OF THE MATCH', text: `${r.potm.name}  ·  ${r.potm.text}`, col: C.accent });
  return L;
}
export const FOOT = 44;              // px a line
export function drawFoot(c, L, x, w, bottom) {
  L.forEach((l, i) => {
    const cy = bottom - (i + 0.5) * FOOT;
    c.font = font(900, 21); const tw = c.measureText(l.tag).width + (l.icon ? 74 : 40);
    c.font = font(800, 27); const ww = Math.min(w - tw - 24, c.measureText(l.text).width), x0 = x + (w - tw - 18 - ww) / 2;
    slant(c, x0, cy - 17, tw, 34, 8); c.fillStyle = l.col; c.fill();
    if (l.icon) drawIcon(c, l.icon, x0 + 27, cy, 24, '#1a1205', { weight: 2.6 });
    say(c, l.tag, x0 + (l.icon ? 45 + (tw - 60) / 2 : tw / 2), cy + 1, tw - 24, 900, 21, 14, '#1a1205', 'center');
    say(c, l.text, x0 + tw + 18, cy + 1, w - tw - 24, 800, 27, 17, C.accentHi);
  });
}
