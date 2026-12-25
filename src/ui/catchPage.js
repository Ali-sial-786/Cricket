// Catching practice on the panels (game/catchPractice.js, catchGame.js): its page in the menu -- a card for each way to practise, with your
// stars and your best -- and the card at the end: what you made of it, and of what.
import { C, font, rr, surface, caps, chip } from './theme.js';
import { fillFit } from './panel.js';
import { drawStar, drawStars, starWord } from './lessonsPage.js';
import { DRILLS, SET_BALLS } from '../game/catchPractice.js';
import { bests, TIMES } from '../game/catchGame.js';
import { said } from '../game/hands.js';

const TAU = Math.PI * 2;
const text = (c, t, x, y, size, color, { weight = 600, align = 'left', maxW = 400, min = 22 } = {}) => { c.fillStyle = color; c.textAlign = align; c.textBaseline = 'middle'; fillFit(c, t, x, y, maxW, weight, size, Math.min(min, size), 'menu'); };

// ---------------------------------------------------------------- the page
export function catchingPage(ui, h) {
  const { M, CW, PW, P, btn, tog, label, custom, header, hint } = h, g = ui.game, s = g.settings, level = s.difficulty, book = bests(), run = s.runCatch !== false;
  const cur = g.session && g.session.kind === 'catching' && !g.session.challenge && !g.session.done ? g.session : null, G = 12, w = (CW - G) / 2, ch = 122, y0 = 108;
  header('Catching', 'catch', () => ui.go('main'));
  btn('dr-level', { x: PW - M - 160 - 12 - 236, y: 24, w: 236, h: 56 }, `Level: ${level}`, () => g.actions.difficulty(level === 'hard' ? -2 : 1), { size: 25, icon: 'swap' });
  Object.keys(DRILLS).forEach((k, i) => {
    const D = DRILLS[k], r = { x: M + (i % 2) * (w + G), y: y0 + Math.floor(i / 2) * (ch + G), w, h: ch }, b = book[`${k}:${level}`], playing = cur && cur.drill === k && cur.level === level;
    btn('drill-' + k, r, '', () => (playing ? ui.closeMenu() : g.actions.catching(k)));
    custom((c) => {
      const lit = P.hover && P.hover.startsWith(`drill-${k}:`), x = r.x + 112;
      drawKindIcon(c, k, r.x + 58, r.y + ch / 2, 80, lit ? '#ffffff' : C.accent);
      text(c, D.name, x, r.y + 32, 29, '#ffffff', { weight: 900, maxW: w - 126 });
      text(c, D.sub, x, r.y + 63, 22, lit ? '#ffffff' : C.text2, { weight: 500, maxW: w - 126 });
      drawStars(c, x, r.y + 95, 12, b ? b.stars : 0, 6);
      text(c, playing ? 'in play' : b ? `Best ${b.points}` : 'New', x + 106, r.y + 96, 23, playing || !b ? C.accentHi : lit ? '#ffffff' : C.text2, { weight: 800, maxW: w - 232 });
    });
  });
  const y = y0 + 3 * ch + 2 * G + 14;
  tog('runCatch', { x: M, y, w, h: 56 }, 'You run to the ball', run, () => g.actions.toggle('runCatch'), { size: 25 });
  const at = [...TIMES].reverse().map(([n, x]) => `x${x} from ${n}`).join(', '), tx = M + w + G + 6;
  label(tx, y + 15, run ? `More for a long run, a dive${g.input.xr ? ', one hand' : ', the rope'}` : `More for ${g.input.xr ? 'a catch in one hand' : 'one on the rope'}`, { size: 22, color: C.text2, maxW: w - 8 });
  label(tx, y + 43, `In a row: ${at}`, { size: 22, color: C.text2, maxW: w - 8 });
  hint(g.input.xr ? said(run ? 'Left stick: run to it · trigger: full length · either hand, both are safer' : 'You stand where the ball comes down · reach for it with either hand, both are safer')
    : run ? 'Arrows or W A S D: run · Space: full length · mouse: your hand · Esc: menu' : 'Mouse: your hand · Esc: menu');
}

// ---------------------------------------------------------------- at the end
// rect: the page's body; v: catchPractice.js finishSet()'s.
export function drawCatchBody(c, rect, v) {
  const { x, y, w, h } = rect, lw = 270;
  // The stars, the points, your best.
  surface(c, x, y, lw, h, 18, { top: v.stars ? '#22304a' : '#17233b', bottom: '#111b2f', lift: false });
  const cx = x + lw / 2;
  if (v.stars) { const gl = c.createRadialGradient(cx, y + 104, 10, cx, y + 104, 130); gl.addColorStop(0, 'rgba(255,226,140,0.26)'); gl.addColorStop(1, 'rgba(255,226,140,0)'); c.fillStyle = gl; c.fillRect(x, y, lw, h); }
  drawStar(c, cx - 78, y + 104, 38, v.stars > 0); drawStar(c, cx + 78, y + 104, 38, v.stars > 2); drawStar(c, cx, y + 84, 48, v.stars > 1);
  text(c, String(v.points), cx, y + 200, 76, '#ffffff', { weight: 900, align: 'center', maxW: lw - 30 });
  text(c, 'points', cx, y + 246, 25, C.text2, { weight: 700, align: 'center' });
  if (v.fresh) chip(c, 'NEW BEST', cx + 82, y + h - 84, 42, { bg: C.accent, fg: '#1a1406', px: 25, align: 'right', pad: 22 });
  else text(c, v.best ? `Your best: ${Math.max(v.best, v.points)}` : starWord(v.stars), cx, y + h - 64, 26, C.text, { weight: 700, align: 'center', maxW: lw - 30 });
  if (v.next) text(c, `${v.next} more: ${['one star', 'two stars', 'three stars'][v.stars]}`, cx, y + h - 26, 23, C.text2, { align: 'center', maxW: lw - 24 });

  const tx = x + lw + 18, tw = w - lw - 18, gap = 12;
  // A tile per kind of ball.
  const n = Math.max(1, v.kinds.length), kw = (tw - gap * (n - 1)) / n, kh = 98;
  v.kinds.forEach((k, i) => {
    const kx = tx + i * (kw + gap), all = k.caught === k.n, wide = kw > 200;
    surface(c, kx, y, kw, kh, 14, { top: '#1b2a46', bottom: '#132039', lift: false });
    c.fillStyle = all ? C.primary : k.caught ? C.accent : C.wicket; c.fillRect(kx, y + 12, 5, kh - 24);
    drawKindIcon(c, k.kind, kx + 44, y + 38, 54, all ? C.primaryHi : C.accent);
    text(c, `${k.caught}/${k.n}`, kx + 80, y + 40, wide ? 46 : 38, all ? C.primaryHi : C.text, { weight: 900, maxW: kw - 88 });
    if (wide) caps(c, k.name, kx + kw - 18, y + 40, 22, C.text2, { maxW: kw - 210, track: 0.03, align: 'right' });
    caps(c, wide ? `${k.caught} of ${k.n} caught` : k.name, kx + 18, y + 80, 22, C.text2, { maxW: kw - 26, track: 0.02 });
  });
  // What there was to them.
  const sy = y + kh + gap, sh = 88, run = v.legs && v.longest >= 1;
  const caught = ['Caught', `${v.caught}/${v.n}`], stats = [['In a row', String(v.bestRun)], run ? ['Longest run', `${Math.round(v.longest)} m`] : caught];
  if (v.legs) stats.push(['Full length', String(v.dives)]);
  if (v.hands != null) stats.push(['One hand', String(v.hands)]); else if (run) stats.push(caught);
  const sw = (tw - gap * (stats.length - 1)) / stats.length;
  stats.forEach(([k, val], i) => {
    const sx = tx + i * (sw + gap);
    rr(c, sx, sy, sw, sh, 14); c.fillStyle = 'rgba(255,255,255,0.06)'; c.fill();
    caps(c, k, sx + 14, sy + 23, 22, C.text3, { maxW: sw - 24, track: 0.02 });
    text(c, val, sx + 14, sy + 59, 40, C.text, { weight: 900, maxW: sw - 24, min: 26 });
  });
  // Every ball in order: green caught, amber juggled and held, red put down; a gold ring round a golden one, what it was worth under it.
  const by = sy + sh + 26, bh = y + h - by, log = v.log, few = log.length <= 12;
  caps(c, 'Ball by ball', tx + 4, by - 2, 22, C.text3, { track: 0.04 });
  let rows = 1, R = 0;
  for (let k = 1; k <= 4; k++) { const r = Math.min(21, tw / (Math.ceil(log.length / k) * 2.35), (bh - 22) / (k * (few ? 3.6 : 2.4))); if (r > R + 0.5) { R = r; rows = k; } }
  const per = Math.ceil(log.length / rows), dy = few ? 0 : R * 2.35;
  log.forEach((l, i) => {
    const bx = tx + R + 4 + (i % per) * (few ? Math.min(tw / per, 60) : R * 2.35), yy = by + 20 + R + Math.floor(i / per) * dy;
    c.beginPath(); c.arc(bx, yy, R, 0, TAU);
    c.fillStyle = l.ok ? (l.juggled ? C.accent : C.primary) : 'rgba(255,77,94,0.22)'; c.fill();
    if (l.golden || !l.ok) { c.strokeStyle = l.golden ? C.accentHi : C.wicket; c.lineWidth = l.golden ? 4 : 3; c.stroke(); }
    if (R >= 14) { c.fillStyle = l.ok ? '#08140f' : '#ffd6da'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = font(900, Math.round(R * 1.05)); c.fillText(String(i + 1), bx, yy + 1); }
    if (few && l.ok) text(c, String(l.points), bx, yy + R + 20, 22, C.text2, { weight: 800, align: 'center', maxW: 56 });
  });
}

// A small pictogram of a kind of catch, centred on (cx, cy), s across.
export function drawKindIcon(c, kind, cx, cy, s, col) {
  const k = s / 74;
  c.save(); c.translate(cx, cy); c.scale(k, k);
  c.beginPath(); c.arc(0, 0, 37, 0, TAU); c.fillStyle = 'rgba(255,255,255,0.06)'; c.fill();
  c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 3.5; c.lineCap = 'round';
  const ball = (bx, by, r = 6.5) => { c.beginPath(); c.arc(bx, by, r, 0, TAU); c.fillStyle = '#f4f1ea'; c.fill(); c.fillStyle = col; };
  if (kind === 'ring') {
    c.setLineDash([6, 5]); c.beginPath(); c.ellipse(0, 12, 26, 11, 0, 0, TAU); c.stroke(); c.setLineDash([]);
    c.beginPath(); c.arc(0, 12, 3, 0, TAU); c.fill();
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
  } else if (kind === 'rope') {
    // the rope: a thick line, the ball just inside it
    c.lineWidth = 6; c.beginPath(); c.moveTo(-30, 24); c.quadraticCurveTo(0, 18, 30, 24); c.stroke();
    c.lineWidth = 3.5; c.setLineDash([5, 5]); c.beginPath(); c.moveTo(-28, -24); c.quadraticCurveTo(12, -40, 10, 8); c.stroke(); c.setLineDash([]);
    ball(10, 8);
  } else if (kind === 'lives') {
    for (const [hx, hy, q] of [[-17, 7, 0.62], [17, 7, 0.62], [0, -5, 0.86]]) {
      c.save(); c.translate(hx, hy); c.scale(q, q);
      c.beginPath(); c.moveTo(0, 15); c.bezierCurveTo(-24, -2, -14, -20, 0, -8); c.bezierCurveTo(14, -20, 24, -2, 0, 15); c.closePath();
      c.fillStyle = '#ff5a6e'; c.fill(); c.strokeStyle = '#122038'; c.lineWidth = 3; c.stroke(); c.restore();
    }
  } else {
    // a bit of everything: three of them, each its own way up
    c.setLineDash([5, 5]);
    for (const [a, b, d] of [[-20, -30, -18], [-4, -34, 2], [14, -14, 22]]) { c.beginPath(); c.moveTo(-26, 24); c.quadraticCurveTo(a, b - 12, d, a > 10 ? 10 : -4); c.stroke(); }
    c.setLineDash([]); ball(-18, -4, 5.5); ball(2, -4, 5.5); ball(22, 10, 5.5);
  }
  c.restore();
}
