// The challenges on the panels (game/challenges.js): their page in the menu, how the one you are at stands on the score
// display, and the page at its end. Also the medal itself, at any size.
import { C, font, rr, surface, caps, chip, drawIcon, vgrad, hgrad } from './theme.js';
import { fillFit } from './panel.js';
import { CHALLENGES, CHALLENGE_ORDER, GROUPS, MEDALS, bestOf, medalFor, scoreText } from '../game/challenges.js';

const TAU = Math.PI * 2, G = 14;
const text = (c, t, x, y, size, color, { weight = 600, align = 'left', maxW = 400, min = 22 } = {}) => { c.fillStyle = color; c.textAlign = align; c.textBaseline = 'middle'; fillFit(c, t, x, y, maxW, weight, size, Math.min(min, size), 'menu'); };
const METAL = [null, ['#f7c79b', '#d9935a', '#8d4f22'], ['#ffffff', '#d3dcea', '#7f8da3'], ['#fff3c4', '#ffc93c', '#b3780c']];      // (light, itself, in shade)
const MARK = ['rgba(255,77,94,0.25)', '#8fa9c8', C.accent, C.primaryHi], ON_MARK = ['#ffd6da', '#0c1626', '#1a1406', '#08140f'];      // (a ball by its mark, 0..3)

function star(c, cx, cy, r) {
  c.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? r * 0.44 : r; c.lineTo(cx + Math.cos(a) * k, cy + Math.sin(a) * k); }
  c.closePath();
}
// A medal, its disc r across the half: 1 bronze, 2 silver, 3 gold, 0 the place where one goes. ribbon: it hangs from one.
export function drawMedal(c, cx, cy, r, m, { ribbon = false } = {}) {
  c.save();
  if (!m) {
    c.beginPath(); c.arc(cx, cy, r * 0.92, 0, TAU); c.fillStyle = 'rgba(255,255,255,0.05)'; c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.26)'; c.lineWidth = Math.max(2, r * 0.09); c.setLineDash([r * 0.3, r * 0.22]); c.stroke(); c.setLineDash([]);
    star(c, cx, cy, r * 0.42); c.fillStyle = 'rgba(255,255,255,0.12)'; c.fill();
    c.restore(); return;
  }
  const [hi, mid, lo] = METAL[m];
  if (ribbon) for (const s of [-1, 1]) {
    c.beginPath(); c.moveTo(cx + s * r * 0.95, cy - r * 1.75); c.lineTo(cx + s * r * 0.42, cy - r * 1.75); c.lineTo(cx - s * r * 0.16, cy - r * 0.6); c.lineTo(cx + s * r * 0.36, cy - r * 0.6); c.closePath();
    c.fillStyle = s < 0 ? '#1d6fd1' : '#2f8bf0'; c.fill();
    c.beginPath(); c.moveTo(cx + s * r * 0.77, cy - r * 1.75); c.lineTo(cx + s * r * 0.62, cy - r * 1.75); c.lineTo(cx + s * r * 0.04, cy - r * 0.6); c.lineTo(cx + s * r * 0.2, cy - r * 0.6); c.closePath();
    c.fillStyle = 'rgba(255,255,255,0.75)'; c.fill();
  }
  const g = c.createLinearGradient(cx - r * 0.7, cy - r, cx + r * 0.7, cy + r);
  g.addColorStop(0, hi); g.addColorStop(0.45, mid); g.addColorStop(1, lo);
  c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fillStyle = lo; c.fill();
  c.beginPath(); c.arc(cx, cy, r * 0.95, 0, TAU); c.fillStyle = g; c.fill();
  if (r > 14) {
    c.beginPath(); c.arc(cx, cy, r * 0.76, 0, TAU); c.strokeStyle = lo; c.globalAlpha = 0.55; c.lineWidth = Math.max(1.5, r * 0.05); c.stroke(); c.globalAlpha = 1;
    star(c, cx, cy + r * 0.03, r * 0.52); c.fillStyle = lo; c.globalAlpha = 0.85; c.fill(); c.globalAlpha = 1;
    star(c, cx - r * 0.03, cy - r * 0.02, r * 0.5); c.fillStyle = hi; c.fill();
  }
  c.restore();
}

// ---------------------------------------------------------------- the page
export function challengesPage(ui, h) {
  const { M, CW, PW, PH, btn, custom, header } = h, g = ui.game, s = g.settings, book = g.season.challenges, level = s.difficulty, tabs = Object.keys(GROUPS);
  const cur = g.session && g.session.challenge, tab = GROUPS[ui.chTab] ? ui.chTab : (cur && cur.def.group) || (g.challengePick && CHALLENGES[g.challengePick].group) || 'bat';
  header('Challenges', 'medal', () => ui.go('main'));
  btn('ch-level', { x: PW - M - 160 - 12 - 236, y: 24, w: 236, h: 56 }, `Level: ${level}`, () => g.actions.difficulty(level === 'hard' ? -2 : 1), { size: 25, icon: 'swap' });
  const tw = (CW - 2 * G) / 3, of = (k) => CHALLENGE_ORDER.filter((id) => CHALLENGES[id].group === k);
  tabs.forEach((k, i) => {
    const r = { x: M + i * (tw + G), y: 100, w: tw, h: 56 };
    btn('ct-' + k, r, GROUPS[k], () => { ui.chTab = k; ui.go('challenges'); }, { variant: 'tab', active: k === tab, size: 26 });
    custom((c) => { const ids = of(k); ids.forEach((id, j) => drawMedal(c, r.x + r.w - 20 - (ids.length - 1 - j) * 17.5, r.y + 28, 7, medalFor(id, bestOf(book, id, level)))); });      // (what you have of these)
  });
  const list = of(tab), y0 = 170, gap = 10, rh = Math.min(104, (PH - 50 - y0 - gap * (list.length - 1)) / list.length);
  list.forEach((id, i) => {
    const D = CHALLENGES[id], r = { x: M, y: y0 + i * (rh + gap), w: CW, h: rh }, best = bestOf(book, id, level), m = medalFor(id, best), playing = cur && cur.id === id && cur.level === level;
    btn('ch-' + id, r, '', () => g.actions.challenge(id));
    custom((c) => {
      const lit = h.P.hover && h.P.hover.startsWith(`ch-${id}`), cy = r.y + r.h / 2, tx = r.x + 96, rx = r.x + r.w - 66;
      if (m) { c.fillStyle = MEDALS[m].color; c.fillRect(r.x, r.y + 12, 5, r.h - 24); }
      drawMedal(c, r.x + 50, cy, Math.min(30, r.h * 0.36), m);
      text(c, D.name, tx, cy - 17, 30, '#ffffff', { weight: 900, maxW: 400 });
      if (playing) { c.font = font(900, 30); chip(c, 'IN PLAY', tx + Math.min(400, c.measureText(D.name).width) + 16, cy - 33, 30, { bg: C.accent, fg: '#1a1406', px: 22 }); }
      text(c, D.task, tx, cy + 18, 23, lit ? C.text : C.text2, { weight: 500, maxW: rx - 214 - tx });
      // your best, and what the next medal takes
      const next = m < 3 ? `${MEDALS[m + 1].name}: ${scoreText(id, D.goals[m])}` : 'Gold';
      text(c, best == null ? 'Not played yet' : scoreText(id, best), rx, cy - 17, best == null ? 23 : 28, best == null ? C.text3 : C.accentHi, { weight: best == null ? 600 : 900, align: 'right', maxW: 200 });
      text(c, next, rx, cy + 18, 23, m < 3 ? MEDALS[m + 1].color : MEDALS[3].color, { weight: 700, align: 'right', maxW: 200 });
      c.beginPath(); c.arc(r.x + r.w - 34, cy, 19, 0, TAU); c.fillStyle = lit ? C.primaryHi : C.primary; c.fill();
      drawIcon(c, 'play', r.x + r.w - 32, cy, 20, '#ffffff');
    });
  });
  // (at the foot: how the one you point at counts)
  custom((c) => {
    const id = h.P.hover && h.P.hover.startsWith('ch-') ? list.find((k) => h.P.hover.startsWith(`ch-${k}`)) : null;
    text(c, id ? CHALLENGES[id].rule : 'A medal for each at every level: point at one to see how it counts', PW / 2, PH - 24, 23, id ? C.accentHi : C.text2, { weight: 600, align: 'center', maxW: CW });
  });
}

// ---------------------------------------------------------------- on the score display
// Where you stand: the medal you have, what the next takes, how far along you are. v: challenges.js Challenge.view();
// scored: the runs are up already (an innings), so the challenge's own score goes here. Returns its height.
export function challengeBar(g, x, y, w, v, F, scored) {
  const h = 82, G0 = v.goal, col = MEDALS[v.medal ? v.medal : 1].color;
  rr(g, x, y, w, h, 10); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fill();
  g.save(); rr(g, x, y, w, h, 10); g.clip(); g.fillStyle = v.medal ? col : 'rgba(255,255,255,0.3)'; g.fillRect(x, y, 6, h); g.restore();
  drawMedal(g, x + 38, y + 30, 21, v.medal);
  const right = scored ? v.text : v.left ? `BALL ${v.n + 1}/${v.balls}` : 'ALL DONE';
  const rw = caps(g, right.toUpperCase(), x + w - 18, y + 31, F, scored ? C.accentHi : C.text2, { align: 'right', weight: 800, track: 0 });
  caps(g, G0 ? `${G0.name} at ${v.id === 'sixes' ? G0.text : G0.at}`.toUpperCase() : 'GOLD IT IS', x + 72, y + 31, F, G0 ? MEDALS[G0.medal].color : MEDALS[3].color, { weight: 900, track: 0.02, maxW: w - 72 - 18 - rw - 20 });
  // how far along, a notch at each medal
  const x0 = x + 22, x1 = x + w - 26, ty = y + h - 16, at = (n) => x0 + (x1 - x0) * Math.min(1, n / v.goals[2]);
  rr(g, x0, ty - 4, x1 - x0, 8, 4); g.fillStyle = 'rgba(255,255,255,0.16)'; g.fill();
  if (v.score > 0) { rr(g, x0, ty - 4, Math.max(8, at(v.score) - x0), 8, 4); g.fillStyle = hgrad(g, x0, x1, C.primary, C.primaryHi); g.fill(); }
  v.goals.forEach((n, i) => { g.beginPath(); g.arc(at(n), ty, 9, 0, TAU); g.fillStyle = v.score >= n ? MEDALS[i + 1].color : '#22314c'; g.fill(); g.strokeStyle = MEDALS[i + 1].color; g.lineWidth = 3; g.stroke(); });
  return h;
}
// Its balls so far, each with what it was worth.
// (next: the one to come is ringed)
export function ballRow(g, x, cy, w, v, r = 27, next = true) {
  const n = v.balls, step = Math.min(2 * r + 14, w / n), R = Math.min(r, step / 2 - 3);
  for (let i = 0; i < n; i++) {
    const cx = x + step * (i + 0.5), b = v.log[i];
    g.beginPath(); g.arc(cx, cy, R, 0, TAU);
    if (!b) { const on = next && i === v.n; g.strokeStyle = on ? C.accent : 'rgba(255,255,255,0.2)'; g.lineWidth = on ? 4 : 2.5; g.stroke(); continue; }
    g.fillStyle = MARK[b.m]; g.fill();
    if (!b.m) { g.strokeStyle = C.wicket; g.lineWidth = 2.5; g.stroke(); }
    const t = String(b.pts).replace('-', '−'), px = t.length > 2 ? R * 0.86 : R * 1.08;
    g.font = font(900, px); g.fillStyle = ON_MARK[b.m]; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, cx, cy + 1);
  }
}

// ---------------------------------------------------------------- at the end
// rect: the page's body; v: challengePlay.js finished()'s challenge: view() and what the book says of it.
export function drawChallengeBody(c, rect, v) {
  const { x, y, w, h } = rect, D = CHALLENGES[v.id], lw = 270, rowH = 58, by = y + h - rowH;
  // The medal of this go.
  surface(c, x, y, lw, h - rowH - G, 18, { top: v.medal ? '#22304a' : '#17233b', bottom: '#111b2f', lift: false });
  const cx = x + lw / 2, r = 66;
  if (v.medal) { const gl = c.createRadialGradient(cx, y + 158, 10, cx, y + 158, 130); gl.addColorStop(0, 'rgba(255,226,140,0.28)'); gl.addColorStop(1, 'rgba(255,226,140,0)'); c.fillStyle = gl; c.fillRect(x, y, lw, h - rowH - G); }
  drawMedal(c, cx, y + 158, r, v.medal, { ribbon: true });
  caps(c, v.medal ? MEDALS[v.medal].name.toUpperCase() : 'NO MEDAL', cx, y + h - rowH - G - 28, 30, v.medal ? MEDALS[v.medal].color : C.text3, { align: 'center', weight: 900 });
  // What you scored, and how it compares.
  const tx = x + lw + 26, tw = w - lw - 26;
  text(c, v.text, tx, y + 36, 66, '#ffffff', { weight: 900, maxW: tw - 210, min: 40 });
  if (v.record) chip(c, 'NEW BEST', x + w, y + 14, 44, { bg: C.accent, fg: '#1a1406', px: 25, align: 'right' });
  else text(c, `Your best: ${scoreText(v.id, v.best)}`, x + w, y + 36, 25, C.text2, { align: 'right', maxW: 260 });
  text(c, D.rule, tx, y + 84, 23, C.text2, { weight: 500, maxW: tw });
  // The three it takes.
  const gy = y + 108, gh = (h - rowH - G - 108 - 2 * 10) / 3;
  for (let m = 3; m >= 1; m--) {
    const yy = gy + (3 - m) * (gh + 10), won = v.score >= v.goals[m - 1], M = MEDALS[m];
    rr(c, tx, yy, tw, gh, 12); c.fillStyle = won ? 'rgba(63,227,156,0.13)' : 'rgba(255,255,255,0.05)'; c.fill();
    drawMedal(c, tx + 36, yy + gh / 2, 19, m);
    text(c, M.name, tx + 72, yy + gh / 2, 28, won ? '#ffffff' : C.text2, { weight: 800, maxW: 130 });
    text(c, scoreText(v.id, v.goals[m - 1]), tx + 210, yy + gh / 2, 28, won ? C.text : C.text2, { weight: 700, maxW: 190 });
    if (won) drawIcon(c, 'check', tx + tw - 34, yy + gh / 2, 34, C.primaryHi, { weight: 3.4 });
    else text(c, `${v.goals[m - 1] - v.score} short`, tx + tw - 18, yy + gh / 2, 25, C.text3, { weight: 600, align: 'right', maxW: 150 });
  }
  // Ball by ball.
  c.fillStyle = vgrad(c, by, by + rowH, 'rgba(255,255,255,0.07)', 'rgba(255,255,255,0.03)'); rr(c, x, by, w, rowH, 14); c.fill();
  const lab = caps(c, 'BALL BY BALL', x + 18, by + rowH / 2, 22, C.text2, { track: 0.04 });
  ballRow(c, x + 18 + lab + 18, by + rowH / 2, w - lab - 52, v, 23, false);
}
