// The shot card on the board beside the pitch: a small bat with the spot the
// ball met, a bar from early to late, what happened in a few words, and the
// numbers (or what to do about it). Pure canvas 2D, drawn with the board (ui.js
// drawHud) and only then. What it says is worked out in src/game/timing.js.
import { C, rr, vgrad, font } from './theme.js';
import { fitText, reportOverflow } from './panel.js';
import { TIMING } from '../game/timing.js';
import { MIRROR } from '../game/hands.js';

const GOOD = '#7dff8a', OFF = '#ffb347', BAD = '#ff8a80';
export const CARD_ROW = 44;

const timed = (r) => !!r && (r.when === 'time' || r.when === 'late' || r.when === 'early');
export const cardRows = (s) => (timed(s.read) ? 1 : 0) + (s.what ? 1 : 0) + (s.lines || []).filter(Boolean).length;

// s: { read (timing.js), what, lines } (a line: its words, or [the same said longer, shorter, ...]: the longest that fits).
// Draws from y, `rows` rows of it, the bat h tall beside them; F: the smallest text the board may have.
export function drawShotCard(g, x, y, w, rows, s, F, h = Math.max(3, rows) * CARD_ROW - 6) {
  const r = s.read, bar = timed(r);
  const words = [s.what && [s.what, 800, tone(r)], ...(s.lines || []).filter(Boolean).map((t) => [t, 600, C.text2])].filter(Boolean);
  const bw = r ? 58 : 0;
  if (r) drawBat(g, x, y, bw, h, r);
  let yy = y; const tx = x + (bw ? bw + 20 : 0), tw = w - (tx - x);
  if (bar) { drawTiming(g, tx, yy, tw, CARD_ROW - 4, r, F); yy += CARD_ROW; }
  for (const [t, weight, color] of words.slice(0, rows - (bar ? 1 : 0))) {
    let text = t, f = null;
    for (const o of Array.isArray(t) ? t : [t]) { text = o; f = fitText(g, o, { maxW: tw, size: weight > 700 ? F + 4 : F, min: F, weight }); if (f.fits) break; }
    if (!f.fits) reportOverflow('hud', text, f.width, tw);
    g.fillStyle = color; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(text, tx, yy + CARD_ROW / 2 - 1);
    yy += CARD_ROW;
  }
}

// The board's lower part once you have played a shot: the card; then, as far as there is room and in this order, what the
// coach says, the rest of the card, what else there is to tell (a new batter), the ball it was, the controls.
// d: the board's texts (ui.hudData); y .. floor: the room.
export function drawShot(g, d, { x, y, w, floor, F, name = 'hud' }) {
  const s = d.shot, want = cardRows(s), all = floor - y;
  let left = all, rows = Math.max(1, Math.min(want, 3, Math.floor((all + 6) / CARD_ROW)));
  const take = (h) => h <= left && ((left -= h), true), tall = Math.min(all, 3 * CARD_ROW - 6);      // (as tall as three rows: the bat)
  take(tall);
  let tip = s.tip && block(g, s.tip, w - 26, 700, F), foot = null;
  if (tip && !take(tip.h)) tip = null;
  while (rows >= 3 && rows < want && take(CARD_ROW)) rows++;
  if (!tip && d.detail) { foot = block(g, d.detail, w, 600, F); if (!take(foot.h)) foot = null; }
  // (the ball: its speed is up there already, and so is all of it where the machine bowls what it is set to)
  const ball = String(d.last || '').replace(/^\d+ km\/h · /, ''), short = ball.replace(/ \([\d.]+ m\)/, '');
  if (ball && !(d.sub || '').includes(short) && take(F + 9)) {
    // (too long: without the metres; then without its length, if it has a name of its own: "back of a length · middle")
    const p = short.split(' · ');
    for (const t of [ball, short, p.length > 2 ? `${p[0]} · ${p[p.length - 1]}` : short]) {
      if (!fitText(g, t, { maxW: w, size: F, min: F, weight: 600 }).fits) continue;
      g.fillStyle = C.text; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(t, x, y + F / 2);
      break;
    }
    y += F + 9;
  }
  if (!tip && !foot && d.footer) for (const n of [2, 1]) { foot = block(g, d.footer, w, 500, F, n); if (take(foot.h)) break; foot = null; }
  drawShotCard(g, x, y, w, rows, s, F, Math.max(tall, rows * CARD_ROW - 6));
  const b = tip || foot;
  if (!b) return;
  if (b.wide) reportOverflow(name, b.lines.join(' '), b.wide, w);
  const top = floor - b.h + 16, h = b.h - 16;
  if (tip) { rr(g, x, top - 4, w, h + 8, 10); g.fillStyle = 'rgba(127,211,255,0.16)'; g.fill(); g.fillStyle = C.info; g.fillRect(x, top - 4, 6, h + 8); }
  else { g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x, top - 8, w, 2); }
  g.font = font(tip ? 700 : foot && d.detail ? 600 : 500, F); g.fillStyle = tip ? '#dff3ff' : C.text2; g.textAlign = 'left'; g.textBaseline = 'middle';
  b.lines.forEach((ln, i) => g.fillText(ln, x + (tip ? 20 : 0), top + F / 2 + i * F * 1.2));
}
// A text in lines of size F, at most n of them, and the room it takes with the gap above it.
function block(g, text, maxW, weight, F, n = 2) {
  const r = fitText(g, text, { maxW, size: F, min: F, weight, wrap: true, lineHeight: 1.2 }), lines = r.lines.slice(0, n);
  return { lines, wide: r.width > maxW + 0.5 ? r.width : 0, h: F + (lines.length - 1) * F * 1.2 + 16 };
}

function tone(r) {
  if (!r) return C.text;
  if (!r.hit) return BAD;
  return r.spot === 'edge' ? OFF : r.spot === 'middle' && (r.when === 'time' || r.when === 'push') ? GOOD : r.when === 'late' || r.when === 'early' || r.spot !== 'middle' ? OFF : C.text;
}

// Your bat as you see it (off side on the right), its middle lit, and the ball where they met; past it, the ball where it went by.
function drawBat(g, x, y, w, h, r) {
  const cx = x + w / 2, bw = w * 0.62, top = y + h * 0.16, bh = h * 0.84, side = MIRROR.on ? -1 : 1;     // (a left-hander's: game/hands.js)
  g.save();
  rr(g, cx - bw * 0.13, y, bw * 0.26, h * 0.2, 4); g.fillStyle = '#c8433f'; g.fill();                     // the grip
  rr(g, cx - bw / 2, top, bw, bh, bw * 0.28); g.fillStyle = vgrad(g, top, top + bh, '#e9cf9c', '#cfa968'); g.fill();
  g.beginPath(); g.moveTo(cx - bw / 2 + 5, top + 2); g.lineTo(cx, top + bh * 0.13); g.lineTo(cx + bw / 2 - 5, top + 2); g.strokeStyle = 'rgba(120,80,30,0.55)'; g.lineWidth = 2; g.stroke();     // the splice
  // (along the blade: its toe at the bottom, the middle 23 cm up of 67)
  const Y = (along) => top + bh * (1 - (0.23 + along) / 0.67);
  g.beginPath(); g.ellipse(cx, Y(0), bw * 0.36, bh * 0.16, 0, 0, Math.PI * 2); g.fillStyle = 'rgba(63,227,156,0.55)'; g.fill();
  let bx = null, by = null;
  if (r.hit) { bx = cx - side * r.across * bw / 2; by = Y(Math.max(-0.21, Math.min(0.4, r.along))); }
  else if (r.side) {
    // (on the side it went by, as near as there is room for)
    const k = Math.min(1, r.gap / 0.3);
    if (r.side === 'inside' || r.side === 'outside') { bx = cx + side * (r.side === 'inside' ? 1 : -1) * (bw * 0.5 + 5 + k * 6); by = Y(0); }
    else { bx = cx; by = r.side === 'over' ? top + bh - 6 : y + 9; }
  }
  if (bx != null) {
    const R = Math.max(7, w * 0.15);
    g.beginPath(); g.arc(bx, by, R, 0, Math.PI * 2); g.fillStyle = '#c3202c'; g.fill(); g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.stroke();
  }
  g.restore();
}

// Early on the left, late on the right, the green part on time.
function drawTiming(g, x, y, w, h, r, F) {
  const cy = y + h / 2;
  g.font = font(700, F); const we = g.measureText('early').width, wl = g.measureText('late').width;
  const x0 = x + we + 16, x1 = x + w - wl - 16, mid = (x0 + x1) / 2, half = (x1 - x0) / 2, on = r.when === 'time';
  g.textBaseline = 'middle';
  g.fillStyle = r.when === 'early' ? OFF : C.text3; g.textAlign = 'left'; g.fillText('early', x, cy);
  g.fillStyle = r.when === 'late' ? OFF : C.text3; g.textAlign = 'right'; g.fillText('late', x + w, cy);
  rr(g, x0, cy - 9, x1 - x0, 18, 9); g.fillStyle = 'rgba(255,255,255,0.14)'; g.fill();
  const z = half * 0.024 / TIMING.scale;
  rr(g, mid - z, cy - 9, 2 * z, 18, 6); g.fillStyle = on ? C.primaryHi : C.primary; g.fill();
  const k = Math.max(-1, Math.min(1, r.late / TIMING.scale)), px = mid + (on ? Math.max(-z * 0.7, Math.min(z * 0.7, k * half)) : k * (half - 14));
  g.beginPath(); g.arc(px, cy, 15, 0, Math.PI * 2); g.fillStyle = on ? '#ffffff' : OFF; g.fill(); g.strokeStyle = '#0c1424'; g.lineWidth = 4; g.stroke();
}
