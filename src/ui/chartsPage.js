// The charts of a game, from its result page or the menu while it goes on: the score as it went and the runs an over, where
// the runs came, where the balls pitched, and how you timed them. What they show is worked out in game/matchCharts.js.
// Canvas 2D, drawn when the page is opened and when you point at another part of it.
import { C, font, rr, surface, caps, drawIcon } from './theme.js';
import { fillFit } from './panel.js';
import { drawWheel, wheelRim } from './broadcast.js';
import { wagonShots } from '../game/scoring.js';
import { TEAMS } from '../game/teams.js';
import { TIMING, SPOT } from '../game/timing.js';
import { progress, lots, ticks, PARTS, areas, LENGTHS, pitched, FULL, timing, adviceOf, STEP, HALF } from '../game/matchCharts.js';
import { lookBack } from '../game/bowlerMind.js';

const TAU = Math.PI * 2;
// Yours and theirs, whatever the kits are: told apart by any eye on this ground (checked: contrast, and the common colour blindnesses).
// (and on time from not: what the shot card says of them in green and amber, a step darker: these are bars)
const SIDE = { you: '#3987e5', them: '#d95926' }, TIMED = { on: '#1db978', off: '#d98a1f', onLit: '#5fdca6', offLit: '#f5b75c' }, GROUND = '#121d33', GRID = 'rgba(255,255,255,0.13)', LIT = 'rgba(255,255,255,0.1)';
const OF = { wicket: C.wicket, six: C.six, four: C.four, runs: '#e9eef5' };
const plural = (n, w, many = `${w}s`) => `${n} ${n === 1 ? w : many}`, cap = (s) => s.replace(/^./, (c) => c.toUpperCase());
const RIM = '#0e1628', AROUND = [[-3, 0], [3, 0], [0, -3], [0, 3], [-2, -2], [2, -2], [-2, 2], [2, 2]];
const say = (c, t, x, y, size, color, { weight = 600, align = 'left', maxW = 400, min = 22, rim = false } = {}) => {
  c.textAlign = align; c.textBaseline = 'middle';
  if (rim) { c.font = font(weight, size); c.fillStyle = RIM; for (const [dx, dy] of AROUND) c.fillText(t, x + dx, y + dy); }      // (over lines. strokeText() of small letters is drawn several times too big by some browsers)
  c.fillStyle = color; return fillFit(c, t, x, y, maxW, weight, size, Math.min(min, size), 'menu');
};
const dot = (c, x, y, r, fill, ring = GROUND, w = 3) => { c.beginPath(); c.arc(x, y, r, 0, TAU); if (ring) { c.strokeStyle = ring; c.lineWidth = w * 2; c.stroke(); } if (fill) { c.fillStyle = fill; c.fill(); } };
const box = (c, r) => surface(c, r.x, r.y, r.w, r.h, 18, { top: '#1b2a46', bottom: GROUND, lift: false });

// The innings there are to look at, the first first: of the match whose result is up, or of the game that is on.
export function inningsOf(g, result) {
  const r = result ? g.resultInfo : null, s = g.session, M = g.match;
  const L = r && r.innings ? r.innings : [s && s.kind === 'match' && M && M.first !== s.innings ? M.first : null, s && s.innings];
  return L.filter((i) => i && i.log && i.log.length);
}
export const hasCharts = (g, result) => !(g.session && g.session.challenge) && inningsOf(g, result).length > 0;

const TABS = { runs: 'Runs', shots: 'Shots', pitch: 'Pitch', timing: 'Timing' };
export function chartsPage(ui, h) {
  const { M, CW, PW, PH, btn, area, custom, header } = h, g = ui.game, from = ui.chartsFrom === 'result' ? 'result' : 'main';
  const S = inningsOf(g, from === 'result').map((inn) => {
    const you = inn.batting === 'player', name = (inn.card && inn.card.team) || inn.label || '', id = Object.keys(TEAMS).find((k) => TEAMS[k].name === name);
    return { inn, you, name, tag: you ? 'You' : id ? id : 'They', col: you ? SIDE.you : SIDE.them, left: !!inn.left };
  });
  header('Charts', 'chart', () => (from === 'result' ? ui.go('result') : ui.go('main')));
  const mine = S.find((s) => s.you), keys = Object.keys(TABS).filter((k) => k !== 'timing' || mine), tab = keys.includes(ui.chartTab) ? ui.chartTab : 'runs';
  const G = 14, tw = (CW - (keys.length - 1) * G) / keys.length;
  keys.forEach((k, i) => btn('tab-' + k, { x: M + i * (tw + G), y: 100, w: tw, h: 56 }, TABS[k], () => { ui.chartTab = k; ui.go('charts'); }, { variant: 'tab', active: k === tab, size: 26 }));
  const body = { x: M, y: 170, w: CW, h: PH - 52 - 170 };
  // (what you point at: its id; the line at the foot says it in full)
  const at = () => { const k = h.P.hover ? h.P.hover.split(':')[0] : ''; return /^(ov|ar|ln|tm)-/.test(k) ? k : ''; };
  const foot = (fn) => custom((c) => { const t = fn(at()); if (typeof t === 'string') say(c, t, PW / 2, PH - 25, 24, at() ? C.accentHi : C.text2, { align: 'center', maxW: CW }); });
  if (!S.length) { custom((c) => say(c, 'No ball bowled yet', PW / 2, body.y + body.h / 2, 32, C.text2, { align: 'center' })); return; }
  ({ runs: runsTab, shots: shotsTab, pitch: pitchTab, timing: timingTab })[tab]({ S, mine, body, custom, area, at, foot });
}
// (one box, or one for each side)
const halves = (S, b, gap = 18) => (S.length < 2 ? [b] : S.map((_, i) => ({ x: b.x + i * ((b.w - gap) / 2 + gap), y: b.y, w: (b.w - gap) / 2, h: b.h })));

// ---------------------------------------------------------------- the score as it went, and the runs an over
function runsTab({ S, body, custom, area, at, foot }) {
  const limit = Math.max(...S.map((s) => s.inn.ballsLimit)), per = limit <= 12 ? 1 : 6, n = Math.ceil(limit / per), what = per === 6 ? 'over' : 'ball';
  const D = S.map((s) => ({ ...s, P: progress(s.inn.log), L: lots(s.inn.log, per) }));
  const last = S[S.length - 1].inn, target = last.target;
  const x0 = body.x + 62, x1 = body.x + body.w - 4, cw = (x1 - x0) / n, wormT = body.y + 50, wormB = body.y + 262, barT = wormB + 46, barB = body.y + body.h - 34;
  const Y = ticks(Math.max(target || 0, ...S.map((s) => s.inn.runs), 4), 4), B = ticks(Math.max(2, ...D.map((d) => Math.max(...d.L.map((o) => o.runs)))), 2);
  const wy = (r) => wormB - (wormB - wormT) * r / Y.top, by = (r) => barB - (barB - barT) * r / B.top;
  const X = (b) => x0 + (cw * b) / per;
  for (let i = 0; i < n; i++) if (D.some((d) => d.L[i])) area(`ov-${i}`, { x: x0 + i * cw, y: wormT - 8, w: cw, h: barB + 34 - wormT + 8 });
  custom((c) => {
    const lit = at() ? Number(at().slice(3)) : -1;
    if (lit >= 0) { c.fillStyle = LIT; c.fillRect(x0 + lit * cw, wormT - 8, cw, barB - wormT + 8); }
    // whose is whose (the second at the middle, or as far along as the first needs)
    const size = (t, w, px) => { c.font = font(w, px); return c.measureText(t).width; }, y = body.y + 14, right = body.x + body.w - 4;
    const K = D.map((d) => { const who = d.you ? `${d.name} (you)` : d.name, sc = d.inn.scoreText, ov = `(${d.inn.overs})`; return { d, who, sc, ov, nw: size(who, 700, 25), sw: size(sc, 900, 27), ow: size(ov, 600, 23) }; });
    const over = K.reduce((n, k) => n + k.nw + k.sw + k.ow + 68, 0) + (K.length - 1) * 30 - (right - body.x - 6);
    if (over > 0) { const f = 1 - over / K.reduce((n, k) => n + k.nw, 0); for (const k of K) k.nw *= f; }
    let x = body.x + 6;
    K.forEach((k, i) => {
      const w = 68 + k.nw + k.sw + k.ow; if (i) x = Math.max(x + 30, Math.min(body.x + 6 + body.w / 2, right - w));
      c.strokeStyle = k.d.col; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); c.moveTo(x + 4, y); c.lineTo(x + 34, y); c.stroke();
      say(c, k.who, x + 48, y, 25, C.text, { weight: 700, maxW: k.nw + 1 });
      say(c, k.sc, x + 60 + k.nw, y, 27, '#ffffff', { weight: 900 }); say(c, k.ov, x + 68 + k.nw + k.sw, y + 1, 23, C.text3);
      x += w;
    });
    // the grid of both
    const grid = (T, y) => { for (let v = 0; v <= T.top; v += T.step) { c.fillStyle = v ? GRID : 'rgba(255,255,255,0.32)'; c.fillRect(x0, Math.round(y(v)) - 1, x1 - x0, 2); say(c, String(v), x0 - 12, y(v), 22, C.text3, { align: 'right', maxW: 52 }); } };
    grid(Y, wy); grid(B, by);
    caps(c, per === 6 ? 'RUNS AN OVER' : 'RUNS A BALL', x0 + 2, wormB + 24, 22, C.text2); if (per === 6 || n > 6) caps(c, what.toUpperCase(), x0 - 10, barB + 19, 20, C.text3, { align: 'right', track: 0, maxW: 56 });
    for (let i = 0; i < n; i++) if (cw >= 30 || i % 5 === 4 || !i) say(c, String(i + 1), x0 + (i + 0.5) * cw, barB + 19, 22, i === lit ? '#ffffff' : C.text3, { align: 'center', maxW: cw + 20, weight: i === lit ? 800 : 600 });
    if (target) {
      const y = wy(target), t = `Target ${target}`;
      c.strokeStyle = 'rgba(255,224,138,0.85)'; c.lineWidth = 3; c.setLineDash([12, 9]); c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke(); c.setLineDash([]);
      say(c, t, x0 + 6, y + (y - wormT < 26 ? 20 : -18), 23, C.accentHi, { weight: 700, rim: true });
    }
    // bars, side by side
    const bw = Math.min(46, (cw - (cw > 60 ? 18 : 7)) / D.length - (D.length > 1 ? 1 : 0)), full = bw * D.length + (D.length - 1) * 3;
    D.forEach((d, k) => d.L.forEach((o, i) => {
      const x = x0 + (i + 0.5) * cw - full / 2 + k * (bw + 3), y = by(o.runs), hh = barB - 1 - y;
      if (o.runs > 0) { const r = Math.min(7, bw / 3, hh); c.fillStyle = d.col; c.beginPath(); c.moveTo(x, barB - 1); c.lineTo(x, y + r); c.arcTo(x, y, x + r, y, r); c.lineTo(x + bw - r, y); c.arcTo(x + bw, y, x + bw, y + r, r); c.lineTo(x + bw, barB - 1); c.closePath(); c.fill(); }
      for (let q = 0; q < o.out; q++) dot(c, x + bw / 2, Math.max(barT - 14, y - 12) + q * 17, Math.min(7, bw / 2), '#ffffff', GROUND, 2);
    }));
    // the lines; a dot for each wicket
    D.forEach((d) => {
      c.strokeStyle = GROUND; c.lineJoin = c.lineCap = 'round';
      const line = () => { c.beginPath(); d.P.forEach((p, i) => (i ? c.lineTo(X(p.b), wy(p.r)) : c.moveTo(X(p.b), wy(p.r)))); c.stroke(); };
      c.lineWidth = 9; line(); c.strokeStyle = d.col; c.lineWidth = 5; line();
    });
    D.forEach((d) => { for (const p of d.P) if (p.out) dot(c, X(p.b), wy(p.r), 7, '#ffffff'); });
    // At the end of each line whose it is: after it, or at the edge the upper one over its line and the lower one under its
    // own; not where the two end together.
    const E = D.map((d) => { const p = d.P[d.P.length - 1]; return { d, x: X(p.b), y: wy(p.r), w: size(d.tag, 800, 23) }; }), far = (p, q) => Math.abs(p.y - q.y) > 34 || Math.abs(p.x - q.x) > 90;
    if (E.length < 2 || far(E[0], E[1])) E.forEach((e, i) => {
      const o = E[1 - i], after = e.x + 14 + e.w < x1, over = !(o && o.x > x1 - 90 && o.y < e.y) && e.y - wormT > 26;
      say(c, e.d.tag, after ? e.x + 13 : x1 - 4, after ? e.y : e.y + (over ? -23 : 24), 23, C.text, { weight: 800, align: after ? 'left' : 'right', rim: true });
    });
    if (lit >= 0) for (const d of D) { const p = d.P[Math.min(d.P.length - 1, (lit + 1) * per)]; if (d.L[lit]) dot(c, X(p.b), wy(p.r), 8, d.col, '#ffffff', 2); }
  });
  foot((id) => {
    if (!id) return D.some((d) => d.inn.wickets) ? `Point at ${per === 6 ? 'an over' : 'a ball'} to read it  ·  white dots: wickets` : `Point at ${per === 6 ? 'an over' : 'a ball'} to read it`;
    const i = Number(id.slice(3)), had = D.filter((d) => d.L[i]), one = (d) => {
      const o = d.L[i], p = d.P[Math.min(d.P.length - 1, (i + 1) * per)];
      return `${D.length > 1 ? `${d.tag} ` : ''}${plural(o.runs, 'run')}${o.out ? `, ${plural(o.out, 'wicket')}` : ''}${D.length < 2 && per === 6 ? `  (${o.syms.join(' ')})` : ''}, ${p.r}/${p.w}${D.length > 1 ? '' : ' after it'}`;
    };
    return `${cap(what)} ${i + 1}:  ${had.map(one).join('   ·   ')}`;
  });
}

// ---------------------------------------------------------------- where the runs came
function shotsTab({ S, body, custom, area, at, foot }) {
  const D = S.map((s) => ({ ...s, shots: wagonShots(s.inn.log) })); D.forEach((d) => { d.A = areas(d.shots); });
  const boxes = halves(S, body), one = S.length < 2;
  D.forEach((d, k) => {
    const b = boxes[k], R = one ? 134 : 121, cx = one ? b.x + 234 : b.x + b.w / 2, cy = b.y + 50 + (b.h - 50 - (one ? 8 : 36)) / 2;
    // (each part's number stands outside the rope, in the middle of it)
    const spot = (i) => { const p = wheelRim(cx, cy, R, i * Math.PI / 4, d.left), l = Math.hypot(p.x - cx, p.y - cy); return { x: p.x + (p.x - cx) / l * 31, y: p.y + (p.y - cy) / l * 27 }; };
    PARTS.forEach((_, i) => { if (d.A.parts[i].runs) { const p = spot(i); area(`ar-${k}-${i}`, { x: p.x - 32, y: p.y - 24, w: 64, h: 48 }); } });
    custom((c) => {
      box(c, b);
      title(c, b, d, d.you ? 'Your runs' : 'Their runs', `${d.A.total} off the bat`);
      const id = at(), lit = id.startsWith(`ar-${k}-`) ? Number(id.split('-')[2]) : -1, show = lit >= 0 ? lit : d.A.best;
      drawWheel(c, cx, cy, R, d.shots, d.left, { lit: show, spokes: true });
      d.A.parts.forEach((p, i) => { if (p.runs) { const q = spot(i); say(c, String(p.runs), q.x, q.y, i === show ? 29 : 25, i === show ? C.accentHi : C.text, { weight: i === show ? 900 : 700, align: 'center', maxW: 64 }); } });
      const F = d.shots.filter((s) => s.boundary === 4).length, X = d.shots.filter((s) => s.boundary === 6).length, rest = d.shots.length - F - X;
      key(c, one ? { x: b.x + 230, w: 460 } : b, one ? b.y + 31 : b.y + b.h - 22, [[OF.four, `${F} × 4`], [OF.six, `${X} × 6`], [OF.runs, `${rest} × 1-3`]]);
      // (one side only: room to put the parts in order beside it)
      if (one) {
        const L = d.A.parts.map((p, i) => ({ ...p, i })).filter((p) => p.runs).sort((p, q) => q.runs - p.runs), x = b.x + 480, w = b.x + b.w - 24 - x, rh = Math.min(42, (b.h - 78) / Math.max(1, L.length));
        L.forEach((p, j) => {
          const y = b.y + 66 + (j + 0.5) * rh, on = p.i === show, bx = x + 142, bw = (w - 142 - 58) * p.runs / L[0].runs;
          say(c, cap(PARTS[p.i]), x, y, 24, on ? C.accentHi : C.text2, { weight: on ? 800 : 600, maxW: 136 });
          c.fillStyle = d.col; c.beginPath(); c.moveTo(bx, y - 11); c.lineTo(bx + bw - 6, y - 11); c.arcTo(bx + bw, y - 11, bx + bw, y - 5, 6); c.lineTo(bx + bw, y + 5); c.arcTo(bx + bw, y + 11, bx + bw - 6, y + 11, 6); c.lineTo(bx, y + 11); c.closePath(); c.fill();
          say(c, String(p.runs), bx + bw + 10, y, 25, on ? C.accentHi : C.text, { weight: 800 });
        });
        if (!L.length) say(c, 'No runs off the bat yet', x, b.y + b.h / 2, 26, C.text3, { maxW: w });
      }
    });
  });
  foot((id) => {
    const of = (d, i) => { const p = d.A.parts[i]; return `${plural(p.runs, 'run')} from ${plural(p.shots, 'shot')}${p.boundaries ? `, ${p.boundaries} to the rope` : ''}`; };
    if (id) { const [, k, i] = id.split('-').map(Number), d = D[k]; return `${d.you ? 'You' : d.name}, ${PARTS[i]}:  ${of(d, i)}`; }
    const best = D.filter((d) => d.A.best >= 0).map((d) => (D.length > 1 ? `${d.tag}: most ${where(d.A.best)} (${d.A.parts[d.A.best].runs})` : `Most ${where(d.A.best)}, ${plural(d.A.parts[d.A.best].runs, 'run')}`));
    return best.join('   ·   ');
  });
}
const where = (i) => ({ straight: 'straight past the bowler', behind: 'fine behind the batter', 'third man': 'to third man', 'fine leg': 'to fine leg' }[PARTS[i]] || `through ${PARTS[i]}`);
const title = (c, b, d, t, right) => {
  c.fillStyle = d.col; rr(c, b.x + 18, b.y + 16, 8, 26, 4); c.fill();
  say(c, t, b.x + 38, b.y + 30, 27, '#ffffff', { weight: 800, maxW: b.w * 0.55 }); if (right) say(c, right, b.x + b.w - 18, b.y + 31, 23, C.text2, { align: 'right', maxW: b.w * (b.w > 600 ? 0.62 : 0.42) });
};
// What the colours are, in a row in the middle of r ({ x, w }; w 0: from x on): [colour (null: a ring), its words]. Returns how long it is.
function key(c, r, y, L) {
  c.font = font(600, 22); const ws = L.map(([, t]) => c.measureText(t).width + 26), all = ws.reduce((n, w) => n + w, 0) + (L.length - 1) * 24; let x = r.x + (r.w ? (r.w - all) / 2 : 0);
  L.forEach(([col, t], i) => { if (col) dot(c, x + 8, y, 7.5, col, null); else { c.beginPath(); c.arc(x + 8, y, 6, 0, TAU); c.strokeStyle = C.text3; c.lineWidth = 3; c.stroke(); } say(c, t, x + 24, y + 1, 22, C.text2); x += ws[i] + 24; });
  return all;
}

// ---------------------------------------------------------------- where the balls pitched
// Each map as you saw it: batting, your stumps at the bottom; bowling, theirs at the top.
const ACROSS = 72;                            // px a metre
function pitchTab({ S, body, custom, area, at, foot }) {
  const boxes = halves(S, body), one = S.length < 2, D = S.map((s) => ({ ...s, p: pitched(s.inn.log) }));
  // (what their bowlers made of you: bowlerMind.js)
  const you = D.find((d) => d.you), B = you ? lookBack(you.inn.log) : null;
  const planned = B && B.plans ? `Set up ${B.plans === 1 ? 'once' : `${B.plans} times`}, ${!B.won ? 'never beaten' : B.won === B.plans && B.won > 1 ? 'beaten each time' : `beaten ${B.won === 1 ? 'once' : `${B.won} times`}`}` : '';
  D.forEach((d, k) => {
    const b = boxes[k], up = d.you ? -1 : 1, sx = (d.you ? 1 : -1) * (d.left ? -1 : 1), k2 = one ? 1.35 : 1;
    const top = b.y + 56, bot = b.y + b.h - 12, along = (bot - top) / 14.7, y0 = d.you ? bot - 1.15 * along : top + 1.15 * along, half = 1.525 * ACROSS * k2, cx = b.x + 16 + half;
    const Y = (m) => y0 + up * along * m, X = (x) => cx + sx * ACROSS * k2 * Math.max(-1.45, Math.min(1.45, x));
    const band = (i) => { const a = i ? LENGTHS[i - 1].to : -1.15, z = Math.min(13.55, LENGTHS[i].to), p = Y(a), q = Y(z); return { y: Math.min(p, q), h: Math.abs(p - q) }; };
    const tx = cx + half + 16, tw = b.x + b.w - 12 - tx;
    LENGTHS.forEach((_, i) => { if (d.p.by[i].balls) { const r = band(i); area(`ln-${k}-${i}`, { x: b.x + 10, y: r.y, w: b.w - 20, h: r.h }); } });
    custom((c) => {
      box(c, b);
      title(c, b, d, d.you ? (one ? 'They bowled to you' : 'They bowled') : 'You bowled', [one && planned, d.p.fastest && `fastest ${d.p.fastest} km/h`].filter(Boolean).join('   ·   '));
      const id = at(), lit = id.startsWith(`ln-${k}-`) ? Number(id.split('-')[2]) : -1;
      // the pitch: its lengths, the creases, the line of the stumps
      c.save(); rr(c, cx - half, top, 2 * half, bot - top, 8); c.clip();
      LENGTHS.forEach((_, i) => { const r = band(i); c.fillStyle = i === lit ? 'rgba(214,190,140,0.5)' : i % 2 ? 'rgba(214,190,140,0.24)' : 'rgba(214,190,140,0.31)'; c.fillRect(cx - half, r.y, 2 * half, r.h + 0.5); });
      c.fillStyle = 'rgba(255,255,255,0.09)'; c.fillRect(cx - 0.115 * ACROSS * k2, top, 0.23 * ACROSS * k2, bot - top);
      c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillRect(cx - half, Y(1.22) - 1, 2 * half, 2); c.fillRect(cx - 1.32 * ACROSS * k2, Y(0) - 1, 2.64 * ACROSS * k2, 2);
      c.restore();
      for (const s of [-1, 0, 1]) dot(c, cx + s * 0.105 * ACROSS * k2, Y(0), 4, '#ffffff', null);
      // the balls: what mattered over what did not
      const order = ['dot', 'extra', 'runs', 'four', 'six', 'wicket'];
      for (const q of d.p.balls.slice().sort((a, z) => order.indexOf(a.of) - order.indexOf(z.of))) {
        const x = X(q.x), y = Y(q.m === FULL ? -0.6 : Math.min(13.2, q.m)), dim = lit >= 0 && LENGTHS.indexOf(LENGTHS.find((l, i) => (i ? q.m < l.to : q.m < 0))) !== lit;
        c.globalAlpha = dim ? 0.35 : 1;
        if (OF[q.of]) dot(c, x, y, q.of === 'wicket' ? 9 : 7.5, OF[q.of], q.of === 'wicket' ? '#ffffff' : GROUND, 2);
        else { c.beginPath(); c.arc(x, y, 6, 0, TAU); c.strokeStyle = GROUND; c.lineWidth = 6; c.stroke(); c.strokeStyle = '#c3cfdd'; c.lineWidth = 2.5; c.stroke(); }
        c.globalAlpha = 1;
      }
      // each length: how many, what they cost
      LENGTHS.forEach((l, i) => {
        const r = band(i), q = d.p.by[i], y = i > 1 ? r.y + r.h / 2 : Y(i ? 0.7 : -0.9), col = i === lit ? C.accentHi : q.balls ? C.text : C.text3;
        if (!i && !q.balls) return;
        const t = q.balls ? `${q.runs} off ${q.balls}${q.outs ? `, ${q.outs} out` : ''}` : '';
        if (one || !i) { say(c, l.name, tx, y, 24, col, { weight: 700, maxW: one ? 210 : tw - 74 }); if (t) say(c, one ? t : `${q.runs} (${q.balls})`, b.x + b.w - 20, y, 24, i === lit ? C.accentHi : C.text2, { align: 'right', maxW: one ? 200 : 70 }); return; }
        say(c, l.name, tx, y - (t ? 12 : 0), 23, col, { weight: 700, maxW: tw });
        if (t) say(c, t, tx, y + 13, 22, i === lit ? C.accentHi : C.text2, { maxW: tw });
      });
      if (!d.p.balls.length) say(c, 'Not kept for this game', cx, (top + bot) / 2, 24, C.text2, { align: 'center', maxW: 2 * half - 10 });
    });
  });
  foot((id) => {
    if (id) {
      const [, k, i] = id.split('-').map(Number), d = D[k], q = d.p.by[i], n = pitched(d.inn.log.filter((o) => o.at && LENGTHS.findIndex((l, j) => (j ? o.at[1] < l.to : o.at[1] < 0)) === i)).balls, dots = n.filter((e) => e.of === 'dot').length;
      return `${LENGTHS[i].name}${d.you ? ' to you' : ', yours'}:  ${plural(q.balls, 'ball')}, ${plural(q.runs, 'run')}, ${q.outs ? plural(q.outs, 'wicket') : 'no wicket'}${dots ? `, ${plural(dots, 'dot')}` : ''}`;
    }
    return null;
  });
  // What the colours are; and what gave you the most trouble, if anything did.
  const word = B && B.weak ? `Struggled with ${B.weak}` : one ? '' : planned;
  custom((c) => {
    if (at()) return;
    const L = [[OF.wicket, 'wicket'], [OF.four, 'four'], [OF.six, 'six'], [OF.runs, '1-3 runs'], [null, 'none']], y = body.y + body.h + 27;
    if (!word) { key(c, body, y, L); return; }
    const w = key(c, { x: body.x + 6, w: 0 }, y, L);
    say(c, word, body.x + body.w - 6, y + 1, 22, C.text, { align: 'right', maxW: body.w - w - 30 });
  });
}

// ---------------------------------------------------------------- how you timed them
function timingTab({ mine, body, custom, area, at, foot }) {
  const T = timing(mine.inn.log), side = mine.left ? -1 : 1, bw = 300, a = { x: body.x, y: body.y, w: body.w - bw - 18, h: body.h }, b = { x: body.x + body.w - bw, y: body.y, w: bw, h: body.h };
  const n = T.cols.length, x0 = a.x + 26, x1 = a.x + a.w - 26, cw = (x1 - x0) / n, y1 = a.y + a.h - 66, y0 = a.y + 122, most = Math.max(3, ...T.cols.map((q) => q.hit + q.missed)), mid = (x0 + x1) / 2;
  T.cols.forEach((q, i) => { if (q.hit + q.missed) area(`tm-${i}`, { x: x0 + i * cw, y: y0 - 6, w: cw, h: y1 - y0 + 40 }); });
  custom((c) => {
    const id = at(), lit = id ? Number(id.slice(3)) : -1;
    box(c, a); box(c, b);
    title(c, a, mine, 'When the bat came down');
    // early, on time, late: how many (and what the colours of the columns are); the middle is what you are after
    const third = (a.w - 40) / 3, size = (t, w, px) => { c.font = font(w, px); return c.measureText(t).width; };
    [['Early', T.early, TIMED.off], ['On time', T.on, TIMED.on], ['Late', T.late, TIMED.off]].forEach(([t, v, col], i) => {
      const w = size(String(v), 900, 38), x = a.x + 20 + third * (i + 0.5) - (26 + w + 10 + size(t, 600, 25)) / 2, y = a.y + 82;
      rr(c, x, y - 9, 18, 18, 4); c.fillStyle = col; c.fill(); say(c, String(v), x + 26, y - 2, 38, '#ffffff', { weight: 900 }); say(c, t, x + 36 + w, y + 2, 25, C.text2);
    });
    c.fillStyle = 'rgba(255,255,255,0.16)'; c.fillRect(mid - 1, y0 - 6, 2, y1 - y0 + 6);
    c.fillStyle = 'rgba(255,255,255,0.32)'; c.fillRect(x0, y1, x1 - x0, 2);
    // each column from its foot: hit on time, hit but early or late; then, hollow, the ones missed
    T.cols.forEach((q, i) => {
      const x = x0 + i * cw + 4, w = cw - 8, hh = (v) => (y1 - y0) * v / most; let from = 0;
      for (const [v, on, solid] of [[q.onHit, 1, 1], [q.hit - q.onHit, 0, 1], [q.onMissed, 1, 0], [q.missed - q.onMissed, 0, 0]]) {
        if (!v) continue;
        const e = solid ? 0 : 1.5, yb = y1 - hh(from) - (from ? 3 : 0) - e, yt = y1 - hh(from + v) + e, col = TIMED[(on ? 'on' : 'off') + (i === lit ? 'Lit' : '')];
        rr(c, x + e, yt, w - 2 * e, Math.max(1, yb - yt), Math.min(6, Math.max(0.5, (yb - yt) / 2))); from += v;
        if (solid) { c.fillStyle = col; c.fill(); } else { c.strokeStyle = col; c.lineWidth = 3; c.stroke(); }
      }
    });
    const s = Math.round(TIMING.scale * 100) / 100;
    for (const [t, x, al] of [[`${s} s early`, x0, 'left'], ['on the ball', mid, 'center'], [`${s} s late`, x1, 'right']]) say(c, t, x, y1 + 20, 23, C.text3, { align: al });
    if (T.cols.some((q) => q.missed)) {
      let x = a.x + a.w - 210; const y = a.y + 31;
      rr(c, x, y - 9, 18, 18, 4); c.fillStyle = C.text2; c.fill(); say(c, 'hit', x + 26, y + 1, 22, C.text2); x += 80;
      rr(c, x + 1.5, y - 7.5, 15, 15, 4); c.strokeStyle = C.text2; c.lineWidth = 3; c.stroke(); say(c, 'missed', x + 26, y + 1, 22, C.text2);
    }
    if (!T.n) say(c, 'No swing timed yet', mid, (y0 + y1) / 2, 26, C.text2, { align: 'center' });
    // where on the bat
    title(c, b, mine, 'Off the bat');
    bat(c, b.x + b.w / 2, b.y + 58, 104, b.h - 58 - 62, T.dots, side);
    say(c, T.met ? `Middled ${T.middled} of ${T.met}` : 'None hit yet', b.x + b.w / 2, b.y + b.h - 30, 26, C.text, { weight: 700, align: 'center', maxW: b.w - 24 });
  });
  foot((id) => {
    if (!id) return adviceOf(T) || 'What the bat did on every ball you swung at';
    const i = Number(id.slice(3)), q = T.cols[i], t = Math.abs(i - HALF) * STEP, far = i === 0 || i === n - 1;
    return `${i === HALF ? 'Dead on time' : `${far ? 'More than ' : 'About '}${(far ? t - STEP / 2 : t).toFixed(2)} s ${i < HALF ? 'early' : 'late'}`}:  ${plural(q.hit + q.missed, 'ball')}${q.missed ? `, ${q.missed} missed` : ''}`;
  });
}
// Your bat as you see it, its middle lit, and a dot where each ball met it (as on the shot card, bigger).
function bat(c, cx, y, w, h, dots, side) {
  const top = y + h * 0.12, bh = h * 0.88, Y = (along) => top + bh * (1 - (0.23 + along) / 0.67);
  rr(c, cx - w * 0.13, y, w * 0.26, h * 0.16, 6); c.fillStyle = '#c8433f'; c.fill();
  rr(c, cx - w / 2, top, w, bh, w * 0.26); c.fillStyle = '#d9b97c'; c.fill();
  c.beginPath(); c.moveTo(cx - w / 2 + 8, top + 3); c.lineTo(cx, top + bh * 0.13); c.lineTo(cx + w / 2 - 8, top + 3); c.strokeStyle = 'rgba(120,80,30,0.55)'; c.lineWidth = 3; c.stroke();
  const m0 = Y(SPOT.high), m1 = Y(SPOT.low); rr(c, cx - SPOT.edge * w / 2, m0, SPOT.edge * w, m1 - m0, 26); c.fillStyle = 'rgba(29,185,120,0.45)'; c.fill();
  for (const d of dots) dot(c, cx - side * Math.max(-1.12, Math.min(1.12, d.x)) * w / 2, Y(Math.max(-0.21, Math.min(0.4, d.y))), 8, d.spot === 'middle' ? '#ffffff' : C.warn, '#22314c', 2);
}
