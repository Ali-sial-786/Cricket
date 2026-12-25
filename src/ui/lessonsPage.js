// The batting lessons on the panels (game/lessons.js): their page in the menu, a tab of the nets', how the one you are taking stands
// on the score display, and the page at its end. Also the stars.
import { C, font, rr, surface, caps, chip, drawIcon, vgrad, hgrad } from './theme.js';
import { fillFit } from './panel.js';
import { netsHead } from './netsPage.js';
import { ballRow } from './challengePage.js';
import { MIRROR } from '../game/hands.js';
import { LESSONS, LESSON_ORDER, OWN_BALLS, STEP_SAID, lessonBest, lessonToTake, starsFor, starCount } from '../game/lessons.js';

const TAU = Math.PI * 2, POINTS = 3 * OWN_BALLS, RAD = Math.PI / 180;
export const LESSON_RULE = 'A point each: where it goes, on time, the middle of the bat';
const text = (c, t, x, y, size, color, { weight = 600, align = 'left', maxW = 400, min = 22 } = {}) => { c.fillStyle = color; c.textAlign = align; c.textBaseline = 'middle'; fillFit(c, t, x, y, maxW, weight, size, Math.min(min, size), 'menu'); };
export const starWord = (n) => ['No star yet', 'One star', 'Two stars', 'Three stars'][n];

// A star, r to its points: won, or the place where one goes.
export function drawStar(c, cx, cy, r, on) {
  c.save(); c.lineJoin = 'round';
  c.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? r * 0.45 : r; c.lineTo(cx + Math.cos(a) * k, cy + Math.sin(a) * k); }
  c.closePath();
  if (on) { const g = c.createLinearGradient(cx, cy - r, cx, cy + r); g.addColorStop(0, '#ffe9a0'); g.addColorStop(0.5, '#ffc93c'); g.addColorStop(1, '#d9930f'); c.fillStyle = g; c.fill(); c.strokeStyle = '#fff3c4'; c.lineWidth = Math.max(1, r * 0.07); c.stroke(); }
  else { c.fillStyle = 'rgba(255,255,255,0.07)'; c.fill(); c.strokeStyle = 'rgba(255,255,255,0.32)'; c.lineWidth = Math.max(1.5, r * 0.1); c.stroke(); }
  c.restore();
}
export function drawStars(c, x, cy, r, n, gap = r * 0.45) { for (let i = 0; i < 3; i++) drawStar(c, x + r + i * (2 * r + gap), cy, r, i < n); }

// Where a stroke sends the ball: the ground as you face it, the lane in gold (a block: a dot at your feet).
function drawWay(c, cx, cy, r, D) {
  const f = MIRROR.on ? -1 : 1, by = cy + r * 0.24;
  c.save();
  c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fillStyle = '#2f7d45'; c.fill(); c.clip();
  if (!D.soft) {
    const a = (d) => (-90 + f * d) * RAD, a0 = a(D.way.off - D.way.half), a1 = a(D.way.off + D.way.half);
    c.beginPath(); c.moveTo(cx, by); c.arc(cx, by, 2 * r, Math.min(a0, a1), Math.max(a0, a1)); c.closePath();
    c.fillStyle = D.loft ? 'rgba(255,107,214,0.72)' : 'rgba(255,201,60,0.8)'; c.fill();
  }
  c.fillStyle = '#d9bf8a'; c.fillRect(cx - r * 0.05, cy - r * 0.26, r * 0.1, r * 0.52);
  if (D.soft) { c.beginPath(); c.arc(cx, by - r * 0.12, r * 0.13, 0, TAU); c.fillStyle = C.accent; c.fill(); }
  c.restore();
  c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = Math.max(2, r * 0.06); c.stroke();
}

// ---------------------------------------------------------------- the page
export function lessonsPage(ui, h) {
  const { M, CW, PW, PH, P, btn, custom } = h, g = ui.game, level = g.settings.difficulty, book = g.season.lessons, top = netsHead(ui, h, 'lessons');
  const cur = g.session && g.session.lesson, best = lessonToTake(book, level), G = 12, w = (CW - 3 * G) / 4, ch = 174;
  btn('le-level', { x: PW - M - 160 - 12 - 236, y: 24, w: 236, h: 56 }, `Level: ${level}`, () => g.actions.difficulty(level === 'hard' ? -2 : 1), { size: 25, icon: 'swap' });
  LESSON_ORDER.forEach((id, i) => {
    const D = LESSONS[id], r = { x: M + (i % 4) * (w + G), y: top + 6 + Math.floor(i / 4) * (ch + G), w, h: ch }, got = lessonBest(book, id, level), playing = cur && cur.id === id && cur.level === level;
    btn(`le-${id}`, r, '', () => (playing ? ui.closeMenu() : g.actions.lesson(id)));
    custom((c) => {
      const lit = P.hover && P.hover.startsWith(`le-${id}:`), x = r.x + 16, R = 41;
      if (id === best && !lit) { c.strokeStyle = C.accent; c.lineWidth = 4; c.beginPath(); c.roundRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, 18); c.stroke(); }
      text(c, D.name, x, r.y + 29, 27, '#ffffff', { weight: 900, maxW: r.w - 32 });
      text(c, D.where, x, r.y + 59, 22, lit ? '#ffffff' : C.text2, { weight: 600, maxW: r.w - 32 });
      drawWay(c, r.x + r.w - 14 - R, r.y + r.h - 12 - R, R, D);
      text(c, playing ? 'in play' : got == null ? (id === best ? 'next up' : 'new') : `${got} of ${POINTS}`, x, r.y + 102, 22, playing || (got == null && id === best) ? C.accentHi : lit ? '#ffffff' : C.text3, { weight: 700, maxW: r.w - 32 - 2 * R - 12 });
      drawStars(c, x, r.y + r.h - 33, 13, starsFor(got), 7);
    });
  });
  // (at the foot: what the one you point at asks of you; else how a lesson goes)
  custom((c) => {
    const id = LESSON_ORDER.find((k) => P.hover && P.hover.startsWith(`le-${k}:`)), y = top + 6 + 2 * ch + G + 34;
    text(c, id ? LESSONS[id].task : 'Watch it played, play it along with a bat that shows the way, then six balls on your own', PW / 2, y, 25, id ? C.accentHi : C.text, { weight: 700, align: 'center', maxW: CW });
    text(c, id ? LESSONS[id].tell : `${LESSON_RULE} · ${starCount(book, level)} of ${3 * LESSON_ORDER.length} stars`, PW / 2, y + 34, 22, C.text2, { weight: 500, align: 'center', maxW: CW });
  });
}

// ---------------------------------------------------------------- on the score display
// Which step you are at and which ball of it; on your own also the next star and how far off it is. v: lessons.js Lesson.view().
export function lessonBar(g, x, y, w, v, F) {
  const h = 82, own = v.step === 'own';
  rr(g, x, y, w, h, 10); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fill();
  g.save(); rr(g, x, y, w, h, 10); g.clip(); g.fillStyle = own ? C.accent : C.info; g.fillRect(x, y, 6, h); g.restore();
  const rw = caps(g, own && !v.left ? 'ALL DONE' : `BALL ${v.turn.n}/${v.turn.of}`, x + w - 18, y + 31, F, C.text2, { align: 'right', weight: 800, track: 0 });
  if (own) {
    drawStars(g, x + 20, y + 30, 15, v.stars, 5);
    caps(g, v.goal ? `Next at ${v.goal}` : 'All three', x + 136, y + 31, F, C.accentHi, { weight: 900, track: 0.02, maxW: w - 136 - 18 - rw - 20 });
    const x0 = x + 22, x1 = x + w - 26, ty = y + h - 16, at = (n) => x0 + (x1 - x0) * n / POINTS;
    rr(g, x0, ty - 4, x1 - x0, 8, 4); g.fillStyle = 'rgba(255,255,255,0.16)'; g.fill();
    if (v.score > 0) { rr(g, x0, ty - 4, Math.max(8, at(v.score) - x0), 8, 4); g.fillStyle = hgrad(g, x0, x1, C.primary, C.primaryHi); g.fill(); }
    for (const n of v.goals) { g.beginPath(); g.arc(at(n), ty, 13, 0, TAU); g.fillStyle = '#17233b'; g.fill(); drawStar(g, at(n), ty, 12, v.score >= n); }
    return h;
  }
  caps(g, STEP_SAID[v.step], x + 22, y + 31, F, C.info, { weight: 900, track: 0.02, maxW: w - 22 - 18 - rw - 20 });
  const n = v.turn.of, x0 = x + 22, sw = (w - 44 - (n - 1) * 8) / n;
  for (let i = 0; i < n; i++) { rr(g, x0 + i * (sw + 8), y + h - 20, sw, 8, 4); g.fillStyle = i < v.shown ? C.primaryHi : i === v.shown ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.16)'; g.fill(); }
  return h;
}

// ---------------------------------------------------------------- at the end
const ROWS = [['way', 'Where it went'], ['time', 'On time'], ['middle', 'Middle of the bat']];
// rect: the page's body; v: lessonPlay.js lessonOver()'s: view(), what the book says of it, and what to work on.
export function drawLessonBody(c, rect, v) {
  const { x, y, w, h } = rect, lw = 270, footH = 58, bh = h - footH - 14;
  // The stars of this go.
  surface(c, x, y, lw, bh, 18, { top: v.stars ? '#22304a' : '#17233b', bottom: '#111b2f', lift: false });
  const cx = x + lw / 2;
  if (v.stars) { const gl = c.createRadialGradient(cx, y + 104, 10, cx, y + 104, 130); gl.addColorStop(0, 'rgba(255,226,140,0.26)'); gl.addColorStop(1, 'rgba(255,226,140,0)'); c.fillStyle = gl; c.fillRect(x, y, lw, bh); }
  drawStar(c, cx - 78, y + 112, 38, v.stars > 0); drawStar(c, cx + 78, y + 112, 38, v.stars > 2); drawStar(c, cx, y + 92, 48, v.stars > 1);
  text(c, `${v.score} of ${POINTS}`, cx, y + 196, 46, '#ffffff', { weight: 900, align: 'center', maxW: lw - 30 });
  if (v.record) chip(c, 'NEW BEST', cx + 82, y + bh - 58, 42, { bg: C.accent, fg: '#1a1406', px: 25, align: 'right', pad: 22 });
  else text(c, v.was == null ? starWord(v.stars) : `Your best: ${v.best}`, cx, y + bh - 36, 26, C.text2, { align: 'center', maxW: lw - 30 });
  // Ball by ball, a tick for each of the three.
  const tx = x + lw + 24, tw = w - lw - 24, lab = 212, cw = (tw - lab) / OWN_BALLS, y0 = y + 26, rh = (bh - 52) / 3;
  for (let i = 0; i < OWN_BALLS; i++) text(c, String(i + 1), tx + lab + cw * (i + 0.5), y0 - 6, 23, C.text3, { weight: 800, align: 'center' });
  ROWS.forEach(([k, name], j) => {
    const yy = y0 + 16 + j * (rh + 5), cy = yy + rh / 2, n = v.log.filter((b) => b[k]).length;
    rr(c, tx, yy, tw, rh, 12); c.fillStyle = 'rgba(255,255,255,0.05)'; c.fill();
    text(c, name, tx + 16, cy - 14, 25, '#ffffff', { weight: 800, maxW: lab - 20 });
    text(c, `${n} of ${OWN_BALLS}`, tx + 16, cy + 17, 22, n >= OWN_BALLS - 1 ? C.primaryHi : C.text2, { weight: 700, maxW: lab - 20 });
    v.log.forEach((b, i) => {
      const bx = tx + lab + cw * (i + 0.5), r = Math.min(20, cw / 2 - 5);
      c.beginPath(); c.arc(bx, cy, r, 0, TAU);
      if (b[k]) { c.fillStyle = 'rgba(63,227,156,0.18)'; c.fill(); drawIcon(c, 'check', bx, cy, r * 1.5, C.primaryHi, { weight: 3.4 }); } else { c.strokeStyle = 'rgba(255,77,94,0.6)'; c.lineWidth = 2.5; c.stroke(); const d = r * 0.4; c.beginPath(); c.moveTo(bx - d, cy - d); c.lineTo(bx + d, cy + d); c.moveTo(bx + d, cy - d); c.lineTo(bx - d, cy + d); c.strokeStyle = C.wicket; c.lineWidth = 3.5; c.lineCap = 'round'; c.stroke(); c.lineCap = 'butt'; }
    });
  });
  // What to work on.
  const fy = y + h - footH;
  c.fillStyle = vgrad(c, fy, fy + footH, 'rgba(255,201,60,0.16)', 'rgba(255,201,60,0.07)'); rr(c, x, fy, w, footH, 14); c.fill();
  drawIcon(c, 'bat', x + 32, fy + footH / 2, 30, C.accent);
  text(c, v.advice, x + 62, fy + footH / 2 + 1, 27, C.text, { weight: 700, maxW: w - 84 });
}
export { ballRow };
