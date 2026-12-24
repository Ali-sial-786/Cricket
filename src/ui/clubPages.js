// The menu's club pages: Teams (your side, the one you meet), the Crease Cup, and your records and milestones.
// Each builds its widgets with ui.js buildPage's helpers (h: { P, M, CW, PW, PH, btn, step, label, custom, header, hint }).
import { C, font, rr, surface, caps, drawIcon, vgrad, hgrad, teamBlock } from './theme.js';
import { fillFit, fitText } from './panel.js';
import { drawCrest } from '../render/crests.js';
import { TEAMS, TEAM_ORDER } from '../game/teams.js';
import { OVERS, wicketsForOvers } from '../game/scoring.js';
import { table, nextGame, lastResults, yours, STAGES, pitchOf, timeOf } from '../game/cup.js';
import { GAME_TIMES } from '../game/timeOfDay.js';
import { pitchName } from '../game/pitches.js';
import { describeGame } from '../game/matchSave.js';
import { MILESTONES, BESTS, countDone } from '../game/records.js';

const G = 14;
const text = (c, t, x, y, size, color, { weight = 600, align = 'left', maxW = 400, min = 18 } = {}) => { c.fillStyle = color; c.textAlign = align; c.textBaseline = 'middle'; fillFit(c, t, x, y, maxW, weight, size, Math.min(min, size), 'menu'); };

// How good at something, 1 to 5: five pips after a word.
function pips(c, word, n, x, y, w, col) {
  caps(c, word, x, y, 18, C.text2, { weight: 800, track: 0.04 });
  const x0 = x + 62, pw = (w - 62 - 4 * 4) / 5;
  for (let i = 0; i < 5; i++) { rr(c, x0 + i * (pw + 4), y - 6, pw, 11, 3); c.fillStyle = i < n ? col : 'rgba(255,255,255,0.13)'; c.fill(); }
}

// ---------------------------------------------------------------- teams
// (when your next cup game is played; nothing for an ordinary day)
const hourOf = (cup, s) => { const t = timeOf(cup, s.time); return t === 'day' ? '' : `${GAME_TIMES[t].name} · `; };

export function teamsPage(ui, h) {
  const { M, CW, PH, btn, custom, header, hint } = h, g = ui.game, s = g.settings, pickRival = ui.teamTab === 'rival';
  header('Teams', 'shirt', () => ui.go('main'));
  const next = g.season.rival(s.team, s.rival), tw = (CW - G) / 2;
  btn('tt-you', { x: M, y: 106, w: tw, h: 54 }, `You play as ${TEAMS[s.team].name}`, () => { ui.teamTab = 'you'; ui.go('teams'); }, { variant: 'tab', active: !pickRival, size: 25 });
  btn('tt-rival', { x: M + tw + G, y: 106, w: tw, h: 54 }, `Against ${TEAMS[next].name}`, () => { ui.teamTab = 'rival'; ui.go('teams'); }, { variant: 'tab', active: pickRival, size: 25 });
  const w = (CW - 3 * G) / 4, ch = 170, y0 = 172, sel = pickRival ? (s.rival === 'next' ? null : s.rival) : s.team;
  TEAM_ORDER.forEach((id, i) => {
    const T = TEAMS[id], r = { x: M + (i % 4) * (w + G), y: y0 + Math.floor(i / 4) * (ch + 12), w, h: ch }, on = id === sel, mine = pickRival && id === s.team;
    btn('team-' + id, r, '', () => (pickRival ? g.actions.rival(id) : g.actions.team(id)), { active: on, disabled: mine });
    custom((c) => {
      const lit = h.P.hover && h.P.hover.startsWith(`team-${id}:`);
      c.save(); if (mine) c.globalAlpha = 0.45;
      drawCrest(c, id, r.x + 12, r.y + 9, 80);
      if (on) drawIcon(c, 'check', r.x + r.w - 28, r.y + 28, 34, '#ffffff', { weight: 3.2 });
      else if (pickRival && s.rival === 'next' && id === next) { rr(c, r.x + r.w - 84, r.y + 12, 72, 30, 8); c.fillStyle = 'rgba(255,201,60,0.22)'; c.fill(); caps(c, 'NEXT', r.x + r.w - 48, r.y + 28, 18, C.accentHi, { align: 'center' }); }
      else if (mine) caps(c, 'YOU', r.x + r.w - 40, r.y + 28, 20, C.text2, { align: 'center' });
      text(c, T.name, r.x + 14, r.y + 109, 25, on || lit ? '#ffffff' : C.text, { weight: 800, maxW: r.w - 28 });
      pips(c, 'BAT', T.bat, r.x + 14, r.y + 134, r.w - 28, on ? '#ffffff' : C.accent);
      pips(c, 'BOWL', T.bowl, r.x + 14, r.y + 154, r.w - 28, on ? '#ffffff' : C.accent);
      c.restore();
    });
  });
  const by = y0 + 2 * ch + 12 + 12, bw = pickRival ? 300 : 0;
  if (pickRival) btn('rival-next', { x: M + CW - bw, y: by, w: bw, h: 50 }, 'Each side in turn', () => g.actions.rival('next'), { active: s.rival === 'next', size: 25, icon: 'refresh' });
  custom((c) => {
    const id = h.P.hover && h.P.hover.startsWith('team-') ? h.P.hover.slice(5, 7) : pickRival ? next : s.team, T = TEAMS[id];
    const best = T.bowlers[0][1] === 'fast' || T.bowlers[1][1] !== 'fast' ? T.bowlers[0] : T.bowlers[1];
    text(c, T.style, M + 4, by + 12, 25, C.text, { weight: 700, maxW: CW - bw - 30, min: 20 });
    text(c, `Opens: ${T.players[0]}, ${T.players[1]} · New ball: ${T.players[best[0]]}`, M + 4, by + 40, 22, C.text2, { weight: 500, maxW: CW - bw - 30, min: 18 });
  });
  hint(g.session ? 'For your next game' : pickRival ? 'The side you meet in a chase, an over or a match (the cup has its own draw)' : 'Your colours, your names on the shirts');
  void PH;
}

// ---------------------------------------------------------------- the cup
export function cupPage(ui, h) {
  const { M, CW, PH, btn, step, custom, header, hint } = h, g = ui.game, s = g.settings, S = g.season, cup = S.cup;
  header('The Crease Cup', 'trophy', () => ui.go('main'));
  if (!cup) {
    const lw = 340, x = M + lw + 20, w = CW - lw - 20;
    custom((c) => {
      surface(c, M, 112, lw, 410, 22, { top: '#1d2c4a', bottom: '#101a2d', lift: false });
      const cx = M + lw / 2, gl = c.createRadialGradient(cx, 300, 20, cx, 300, 190);
      gl.addColorStop(0, 'rgba(255,201,60,0.26)'); gl.addColorStop(1, 'rgba(255,201,60,0)');
      c.fillStyle = gl; c.fillRect(M + 2, 114, lw - 4, 406);
      drawTrophy(c, cx, 312, 300);
      text(c, 'Eight sides, one cup', x, 138, 38, C.text, { weight: 900, maxW: w });
      const L = ['Two groups of four: you play the other three.', 'The first two of each group go to the semi-finals,', 'and the winners meet in the final.'];
      L.forEach((t, i) => text(c, t, x, 186 + i * 34, 26, C.text2, { weight: 500, maxW: w, min: 20 }));
      surface(c, x, 300, w, 100, 18, { top: '#18263f', bottom: '#111c30', lift: false });
      drawCrest(c, s.team, x + 14, 310, 80);
      caps(c, 'YOU PLAY AS', x + 112, 332, 20, C.accent);
      text(c, TEAMS[s.team].name, x + 112, 366, 32, C.text, { weight: 800, maxW: w - 320 });
    });
    btn('cup-side', { x: x + w - 190, y: 320, w: 176, h: 60 }, 'Change side', () => { ui.teamTab = 'you'; ui.go('teams'); }, { size: 24 });
    step('overs', { x, y: 414, w, h: 62 }, 'Overs a side', String(s.overs), () => stepOvers(g, -1), () => stepOvers(g, 1), { labelSize: 26, size: 28, vw: 130 });
    custom((c) => text(c, `${wicketsForOvers(s.overs)} wickets a side · the level is the one in Settings (${s.difficulty})`, x + 4, 502, 23, C.text3, { weight: 500, maxW: w, min: 18 }));
    btn('cup-new', { x: M, y: 534, w: CW, h: 62 }, `Start the cup as ${TEAMS[s.team].name}`, () => g.actions.cupNew(), { variant: 'primary', active: true, icon: 'trophy', size: 30 });
    return;
  }
  // Left: the two groups, or from the semi-finals on, the draw. Right: your next game (or how it ended).
  const lw = 540, rx = M + lw + 18, rw = CW - lw - 18, knock = cup.round >= 3;
  if (!knock || ui.cupTab === 'groups') { for (const k of [0, 1]) custom((c) => drawTable(c, cup, k, M, 108 + k * 232, lw, 222)); }
  else custom((c) => drawBracket(c, cup, M, 108, lw, 454));
  if (knock) btn('cup-view', { x: M, y: PH - 66, w: 250, h: 46 }, ui.cupTab === 'groups' ? 'Show the draw' : 'Show the groups', () => { ui.cupTab = ui.cupTab === 'groups' ? 'draw' : 'groups'; ui.go('cup'); }, { size: 22 });
  const n = nextGame(cup), left = S.saved.cupGame;
  custom((c) => {
    surface(c, rx, 108, rw, 300, 20, { top: '#1d2c4a', bottom: '#111c30', lift: false });
    const cx = rx + rw / 2;
    if (n) {
      caps(c, n.name.toUpperCase(), cx, 136, 25, C.accent, { align: 'center', weight: 900, maxW: rw - 30 });
      drawCrest(c, cup.team, cx - 132, 164, 108); drawCrest(c, n.against, cx + 24, 164, 108);
      caps(c, 'V', cx, 220, 28, C.text3, { align: 'center', weight: 900 });
      text(c, TEAMS[n.against].name, cx, 302, 32, C.text, { weight: 800, align: 'center', maxW: rw - 30 });
      text(c, TEAMS[n.against].style, cx, 336, 22, C.text2, { weight: 500, align: 'center', maxW: rw - 30, min: 17 });
      // (what kind of game: how long and on what; when and how hard)
      const kind = left ? [describeGame(left)] : [`${cup.overs} over${cup.overs === 1 ? '' : 's'} · ${pitchName(pitchOf(cup)).toLowerCase()}`, `${hourOf(cup, s)}${s.difficulty}`];
      kind.forEach((t, i) => text(c, t, cx, (kind.length > 1 ? 366 : 376) + i * 27, 23, left ? C.accentHi : C.text3, { weight: 700, align: 'center', maxW: rw - 30, min: 18 }));
    } else {
      const won = cup.champion === cup.team;
      const gl = c.createRadialGradient(cx, 210, 10, cx, 210, 150); gl.addColorStop(0, won ? 'rgba(255,201,60,0.35)' : 'rgba(255,255,255,0.10)'); gl.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = gl; c.fillRect(rx + 2, 110, rw - 4, 296);
      drawTrophy(c, cx - 66, 214, 170); drawCrest(c, cup.champion, cx + 10, 154, 118);
      caps(c, 'CHAMPIONS', cx, 324, 28, C.accent, { align: 'center', weight: 900 });
      text(c, TEAMS[cup.champion].name, cx, 358, 31, C.text, { weight: 800, align: 'center', maxW: rw - 30 });
      text(c, won ? 'The cup is yours' : `You went out ${cup.out === 'group' ? 'in the group' : cup.out === 'semi' ? 'in the semi-final' : 'in the final'}`, cx, 388, 23, C.text2, { align: 'center', maxW: rw - 30 });
    }
    // what happened elsewhere
    const L = lastResults(cup, undefined, false).slice(-3);
    if (L.length) { caps(c, 'ELSEWHERE', rx + 4, 428, 19, C.accent); L.forEach((t, i) => text(c, t, rx + 4, 454 + i * 27, 21, C.text2, { weight: 500, maxW: rw - 8, min: 16 })); }
  });
  if (n) btn('cup-play', { x: rx, y: PH - 98 - 8, w: rw, h: 62 }, left ? 'Carry on' : 'Play', () => (left ? g.actions.resume('cupGame') : g.actions.play('cup')), { variant: 'primary', active: true, icon: 'play', size: 32 });
  else btn('cup-again', { x: rx, y: PH - 98 - 8, w: rw, h: 62 }, 'A new cup', () => g.actions.cupEnd(), { variant: 'primary', active: true, icon: 'trophy', size: 30 });
  if (n) {
    const sure = ui.cupSure && ui.clock < ui.cupSure;
    btn('cup-stop', { x: M + lw - 270, y: PH - 66, w: 270, h: 46 }, sure ? 'Sure? The cup ends here' : 'Give up this cup', () => { if (sure) { ui.cupSure = 0; g.actions.cupEnd(); } else { ui.cupSure = ui.clock + 5; ui.go('cup'); } }, { variant: 'danger', size: 20 });
  }
  void hint;
}

// A group's table: place, side, played, won, lost, net run rate, points. The first two go through.
function drawTable(c, cup, k, x, y, w, h) {
  surface(c, x, y, w, h, 18, { top: '#18263f', bottom: '#111c30', lift: false });
  const cols = [['P', 268], ['W', 222], ['L', 176], ['NET RR', 86], ['PTS', 18]], rows = table(cup, k), rh = (h - 44) / 4;
  caps(c, `GROUP ${k ? 'B' : 'A'}`, x + 18, y + 24, 21, C.accent, { weight: 900 });
  for (const [t, off] of cols) caps(c, t, x + w - off, y + 24, 18, C.text3, { align: 'right' });
  rows.forEach((r, i) => {
    const cy = y + 42 + (i + 0.5) * rh, me = r.team === cup.team, T = TEAMS[r.team];
    if (me) { rr(c, x + 6, cy - rh / 2 + 1, w - 12, rh - 3, 9); c.fillStyle = 'rgba(29,185,120,0.26)'; c.fill(); }
    else if (i % 2 === 0) { c.fillStyle = 'rgba(255,255,255,0.035)'; c.fillRect(x + 6, cy - rh / 2, w - 12, rh); }
    if (i === 1) { c.fillStyle = 'rgba(255,201,60,0.5)'; c.fillRect(x + 14, cy + rh / 2 - 1, w - 28, 2); }       // (the line: above it you go on)
    drawCrest(c, r.team, x + 14, cy - 19, 38);
    text(c, T.name, x + 62, cy + 1, 24, me ? '#ffffff' : C.text, { weight: me ? 800 : 600, maxW: w - 268 - 84, min: 17 });
    const v = [r.p, r.w, r.l, r.p ? `${r.nrr >= 0 ? '+' : '−'}${Math.abs(r.nrr).toFixed(2)}` : '–', r.pts];
    cols.forEach(([, off], j) => text(c, String(v[j]), x + w - off, cy + 1, 24, j === 4 ? (me ? '#ffffff' : C.accentHi) : C.text2, { weight: j === 4 ? 900 : 600, align: 'right', maxW: 80 }));
  });
}

// The draw from the semi-finals on: two boxes, the final, the cup over it.
function drawBracket(c, cup, x, y, w, h) {
  surface(c, x, y, w, h, 18, { top: '#18263f', bottom: '#111c30', lift: false });
  const S = cup.games.filter((g) => STAGES[g.round] === 'semi'), F = cup.games.find((g) => STAGES[g.round] === 'final');
  const bw = 236, bh = 128, x0 = x + 18, x1 = x + w - bw - 18, y0 = y + 62, y1 = y + h - bh - 26, yf = (y0 + y1) / 2 + 24;
  caps(c, 'SEMI-FINALS', x0, y + 32, 21, C.accent, { weight: 900 });
  c.strokeStyle = 'rgba(255,255,255,0.28)'; c.lineWidth = 3;
  for (const yy of [y0, y1]) { c.beginPath(); c.moveTo(x0 + bw, yy + bh / 2); c.lineTo(x0 + bw + 16, yy + bh / 2); c.lineTo(x0 + bw + 16, yf + bh / 2); c.lineTo(x1, yf + bh / 2); c.stroke(); }
  const box = (g, bx, by) => {
    surface(c, bx, by, bw, bh, 14, { top: '#22365a', bottom: '#172540', lift: false });
    for (const [i, k] of [[0, 'a'], [1, 'b']]) {
      const id = g && g[k], cy = by + bh * (0.27 + 0.46 * i), r = g && g.res && g.res[k], lost = g && g.res && g.res.win !== k;
      if (!id) { text(c, 'to be decided', bx + 20, cy, 22, C.text3, { weight: 500, maxW: bw - 40 }); continue; }
      c.save(); if (lost) c.globalAlpha = 0.5;
      if (id === cup.team) { rr(c, bx + 5, cy - 27, bw - 10, 54, 10); c.fillStyle = 'rgba(29,185,120,0.28)'; c.fill(); }
      drawCrest(c, id, bx + 10, cy - 23, 46);
      text(c, TEAMS[id].name, bx + 64, r ? cy - 11 : cy, 22, C.text, { weight: 800, maxW: bw - 76, min: 16 });
      if (r) text(c, `${r.r}/${r.w}${g.res.so && g.res.win === k ? '  (super over)' : ''}`, bx + 64, cy + 14, 20, lost ? C.text3 : C.accentHi, { weight: 700, maxW: bw - 76 });
      c.restore();
    }
  };
  box(S[0], x0, y0); box(S[1], x0, y1); box(F, x1, yf);
  caps(c, 'FINAL', x1 + bw / 2, yf - 20, 21, C.accent, { weight: 900, align: 'center' });
  drawTrophy(c, x1 + bw / 2, yf - 110, 130);
}

// The cup itself, h px tall, its middle at (x, y).
export function drawTrophy(c, x, y, h) {
  const k = h / 200;
  c.save(); c.translate(x, y); c.scale(k, k);
  const gold = c.createLinearGradient(-60, 0, 60, 0);
  for (const [a, col] of [[0, '#a8720f'], [0.22, '#ffdf7a'], [0.42, '#fff6cf'], [0.6, '#f0b52c'], [1, '#8a5a08']]) gold.addColorStop(a, col);
  c.lineCap = 'round'; c.lineJoin = 'round';
  // the handles, the bowl, its rim, the stem, the foot, the plinth
  c.strokeStyle = '#d99c1f'; c.lineWidth = 9;
  for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 47, -70); c.bezierCurveTo(s * 92, -78, s * 88, -14, s * 30, -4); c.stroke(); }
  c.fillStyle = gold;
  c.beginPath(); c.moveTo(-54, -86); c.lineTo(54, -86); c.bezierCurveTo(54, -20, 34, 12, 9, 20); c.lineTo(9, 46); c.lineTo(-9, 46); c.lineTo(-9, 20); c.bezierCurveTo(-34, 12, -54, -20, -54, -86); c.closePath(); c.fill();
  c.beginPath(); c.ellipse(0, -86, 56, 9, 0, 0, Math.PI * 2); c.fillStyle = '#ffeeb0'; c.fill();
  c.beginPath(); c.ellipse(0, -86, 47, 6, 0, 0, Math.PI * 2); c.fillStyle = '#9a6a12'; c.fill();
  c.fillStyle = gold; c.beginPath(); c.ellipse(0, 27, 15, 6, 0, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.moveTo(-32, 60); c.quadraticCurveTo(0, 38, 32, 60); c.closePath(); c.fill();
  c.fillStyle = vgrad(c, 60, 94, '#3a2a1c', '#1c120a'); rr(c, -40, 60, 80, 34, 5); c.fill();
  c.fillStyle = '#ffd257'; rr(c, -22, 69, 44, 15, 3); c.fill();
  // stumps and a ball on the bowl
  c.strokeStyle = 'rgba(120,76,8,0.75)'; c.lineWidth = 4; for (const sx of [-10, 0, 10]) { c.beginPath(); c.moveTo(sx, -58); c.lineTo(sx, -18); c.stroke(); }
  c.beginPath(); c.moveTo(-14, -60); c.lineTo(14, -60); c.stroke();
  c.restore();
}

// ---------------------------------------------------------------- records
export function recordsPage(ui, h) {
  const { M, CW, PH, btn, custom, header, hint } = h, g = ui.game, r = g.season.records, tab = ui.recTab || 'records', tw = (CW - G) / 2;
  header('Your record', 'medal', () => ui.go('main'));
  btn('rt-rec', { x: M, y: 106, w: tw, h: 54 }, 'Records', () => { ui.recTab = 'records'; ui.go('records'); }, { variant: 'tab', active: tab === 'records', size: 25 });
  btn('rt-mil', { x: M + tw + G, y: 106, w: tw, h: 54 }, `Milestones · ${countDone(r)} of ${MILESTONES.length}`, () => { ui.recTab = 'milestones'; ui.go('records'); }, { variant: 'tab', active: tab !== 'records', size: 25 });
  if (tab === 'records') {
    custom((c) => {
      const T = [['MATCHES WON', `${r.won}`, `of ${r.played}`], ['CUPS WON', `${r.cups}`, `of ${r.cupsPlayed}`], ['BEST STREAK', `${r.bestStreak}`, r.streak > 1 ? `now ${r.streak}` : 'wins in a row'], ['CHASES', `${r.chased}`, `of ${r.chases}`]];
      const w = (CW - 3 * G) / 4;
      T.forEach(([t, v, u], i) => {
        const x = M + i * (w + G);
        surface(c, x, 174, w, 100, 16, { top: '#1d2c4a', bottom: '#131f36', lift: false });
        caps(c, t, x + 16, 198, 19, C.accent, { maxW: w - 30 });
        c.font = font(900, 50); const vw = c.measureText(v).width;
        text(c, v, x + 16, 242, 50, C.text, { weight: 900, maxW: 120 });
        text(c, u, x + 26 + vw, 250, 23, C.text3, { weight: 600, maxW: w - vw - 40, min: 16 });
      });
      // Batting and bowling, side by side; the bests under them.
      const per = (a, b, d = 1) => (b ? (a / b).toFixed(d) : '–'), y1 = 288, hh = 126, cw = (CW - G) / 2;
      const col = (x, title, L) => {
        surface(c, x, y1, cw, hh, 16, { top: '#18263f', bottom: '#111c30', lift: false });
        caps(c, title, x + 16, y1 + 24, 20, C.accent);
        L.forEach(([k, v], i) => { const cx = x + 16 + (i % 3) * ((cw - 24) / 3), cy = y1 + 52 + Math.floor(i / 3) * 40; text(c, String(v), cx, cy, 27, C.text, { weight: 800, maxW: 78 }); c.font = font(800, 27); const ww = Math.min(78, c.measureText(String(v)).width); text(c, k, cx + ww + 8, cy + 2, 20, C.text3, { weight: 500, maxW: (cw - 24) / 3 - ww - 14, min: 15 }); });
      };
      col(M, 'BATTING', [['runs', r.runs], ['fours', r.fours], ['sixes', r.sixes], ['a ball', per(r.runs, r.balls, 2)], ['fifties', r.fifties], ['hundreds', r.hundreds]]);
      col(M + cw + G, 'BOWLING', [['wickets', r.wickets], ['an over', per(r.conceded * 6, r.bowled)], ['catches', r.catches], ['a wicket', per(r.conceded, r.wickets, 1)], ['balls', r.bowled], ['defended', `${r.defended}/${r.overs}`]]);
      const y2 = y1 + hh + 12, bh = PH - 20 - y2;
      surface(c, M, y2, CW, bh, 16, { top: '#18263f', bottom: '#111c30', lift: false });
      BESTS.forEach(([id, t], i) => {
        const x = M + 16 + (i % 2) * (CW / 2), y = y2 + 32 + Math.floor(i / 2) * ((bh - 24) / 3), b = r.best[id];
        text(c, t, x, y, 23, C.text2, { weight: 600, maxW: 170 });
        text(c, b ? b.text : '–', x + 178, y, 23, b ? C.accentHi : C.text3, { weight: 800, maxW: CW / 2 - 210, min: 15 });
      });
    });
    return;
  }
  // Milestones: a tile each; what one takes shows in the line under them when you point at it.
  const w = (CW - 3 * 10) / 4, th = 62, y0 = 172;
  const NAME = { bat: 'batting', ball: 'bowling', field: 'fielding', match: 'matches' };
  MILESTONES.forEach((m, i) => {
    const R = { x: M + (i % 4) * (w + 10), y: y0 + Math.floor(i / 4) * (th + 8), w, h: th }, got = !!r.done[m.id];
    btn('ms-' + m.id, R, '', () => {}, {});
    custom((c) => {
      const lit = h.P.hover === `ms-${m.id}:main`;
      if (!lit) { rr(c, R.x, R.y, R.w, R.h, 16); c.fillStyle = got ? hgrad(c, R.x, R.x + R.w, 'rgba(255,201,60,0.30)', 'rgba(255,201,60,0.10)') : 'rgba(8,14,26,0.45)'; c.fill(); if (got) { c.strokeStyle = 'rgba(255,201,60,0.6)'; c.lineWidth = 2; c.stroke(); } }
      drawIcon(c, got ? 'medal' : 'lock', R.x + 28, R.y + R.h / 2, got ? 34 : 26, got ? C.accent : lit ? '#ffffff' : C.mute);
      const f = fitText(c, m.title, { maxW: R.w - 64, maxH: 54, size: 23, min: 19, weight: got ? 800 : 600, wrap: true, lineHeight: 1.08 }), n = f.lines.length;
      c.fillStyle = got || lit ? '#ffffff' : C.text2; c.textAlign = 'left'; c.textBaseline = 'middle';
      const of = m.of && !got ? m.of(r) : null, cy = R.y + R.h / 2 - (of ? 6 : 0) + 1;
      f.lines.forEach((t, k) => c.fillText(t, R.x + 52, cy + (k - (n - 1) / 2) * f.lh));
      if (of) { rr(c, R.x + 52, R.y + R.h - 15, R.w - 68, 6, 3); c.fillStyle = 'rgba(255,255,255,0.14)'; c.fill(); if (of[0] > 0) { rr(c, R.x + 52, R.y + R.h - 15, Math.max(6, (R.w - 68) * Math.min(1, of[0] / of[1])), 6, 3); c.fillStyle = C.accent; c.fill(); } }
    });
  });
  custom((c) => {
    const id = h.P.hover && h.P.hover.startsWith('ms-') ? h.P.hover.slice(3).split(':')[0] : null, m = id && MILESTONES.find((x) => x.id === id), of = m && m.of && !r.done[m.id] ? m.of(r) : null;
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = m ? C.text : C.text3;
    fillFit(c, m ? `${m.text}${r.done[m.id] ? ' · done' : of ? ` · ${of[0]} of ${of[1]}` : ` · ${NAME[m.group]}`}` : 'Point at one: what it takes shows here', M + CW / 2, PH - 36, CW - 20, m ? 700 : 500, 25, 20, 'menu');
  });
  void hint;
}

// The next length up or down the list of overs.
export function stepOvers(g, dir) {
  let i = OVERS.indexOf(g.settings.overs);
  if (i < 0) i = OVERS.findIndex((o) => o >= g.settings.overs);
  g.settings.overs = OVERS[Math.max(0, Math.min(OVERS.length - 1, i + dir))];
  g.saveSettings(); g.ui.refresh();
}

// The main menu's cup card says how far you are.
export function cupLine(S) {
  const n = S.cup && nextGame(S.cup);
  return !S.cup ? 'Win the trophy' : n ? `${n.round < 3 ? `Group game ${n.round + 1}` : n.name} v ${TEAMS[n.against].short}` : S.cup.champion === S.cup.team ? 'You won it' : `${TEAMS[S.cup.champion].short} won it`;
}
export { describeGame, yours, teamBlock };
