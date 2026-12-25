// Broadcast graphics drawn into the canvas panels: the score bug (HUD), the
// stadium big screen, the event stings (FOUR / SIX / WICKET / decisions /
// REPLAY) and the result scorecard. Pure canvas 2D, drawn only when the
// panel's data changes (see ui.js); nothing here runs per frame.
import { C, TEAMS, font, rr, slant, vgrad, hgrad, caps, chip, teamBlock, ballDot, drawIcon, drawWordmark, teamByName, shadow } from './theme.js';
import { fitText, reportOverflow } from './panel.js';
import { wagonShots } from '../game/scoring.js';
import { inPowerplay } from '../game/fields.js';
import { SQUADS } from '../game/squad.js';
import { CHALLENGES } from '../game/challenges.js';
import { LESSONS } from '../game/lessons.js';
import { challengeBar, ballRow } from './challengePage.js';
import { lessonBar, LESSON_RULE } from './lessonsPage.js';

const oversOf = (balls) => `${Math.floor(balls / 6)}.${balls % 6}`;

// Darken (k < 0) or lighten (k > 0) a #rrggbb colour.
export function shade(hex, k) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16), ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const t = k < 0 ? 0 : 255, a = Math.abs(k);
  return '#' + ch.map((c) => Math.round(c + (t - c) * a).toString(16).padStart(2, '0')).join('');
}

// One line, shrunk to fit maxW (never below min); returns the size used.
function fit(g, text, x, y, maxW, weight, size, min, color, align = 'left', N = 'panel') {
  const r = fitText(g, text, { maxW, size, min, weight });
  if (!r.fits) reportOverflow(N, text, r.width, maxW);
  g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle';
  g.fillText(text, x, y);
  return r;
}

// Runs of [text, weight, size, color] side by side, scaled together to fit maxW.
// (never below minPx: the headset's smallest readable size, HUD_MIN; past that it is reported)
function runs(g, parts, x, y, maxW, align = 'left', gap = 0.28, minPx = 0) {
  const width = (k) => parts.reduce((t, p, i) => { g.font = font(p[1], p[2] * k); return t + g.measureText(p[0]).width + (i ? p[2] * k * gap : 0); }, 0);
  const kMin = minPx ? Math.min(1, minPx / Math.min(...parts.map((p) => p[2]))) : 0;
  let k = 1;
  for (let i = 0; i < 12 && width(k) > maxW && k * 0.94 >= kMin; i++) k *= 0.94;
  if (width(k) > maxW + 0.5 && minPx) reportOverflow('hud', parts.map((p) => p[0]).join(' '), width(k), maxW);
  const w = width(k);
  let cx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
  g.textAlign = 'left'; g.textBaseline = 'middle';
  parts.forEach((p, i) => {
    if (i) cx += p[2] * k * gap;
    g.font = font(p[1], p[2] * k); g.fillStyle = p[3];
    g.fillText(p[0], cx, y + (p[4] || 0) * k);
    cx += g.measureText(p[0]).width;
  });
  return w;
}

// Names without their initials, as a scorecard has them: "c K. Mensah b B. Harrowgate" -> "c Mensah b Harrowgate".
export const brief = (s) => String(s || '').replace(/(^|[ (])[A-Z]\. /g, '$1');

// The two batters in one row (parts per batter: name, runs, balls): each in its half, or as wide as it needs where the
// other leaves room; full names, else surnames, else without the balls.
function batterRow(g, x, y, W, batters, F) {
  const PAD = 22, GAP = 26, w = (parts) => parts.reduce((t, p, i) => { g.font = font(p[1], p[2]); return t + g.measureText(p[0]).width + (i ? p[2] * 0.28 : 0); }, 0);
  const of = (b, on, level) => {
    const P = [[level > 0 ? brief(b.name) : b.name, on ? 800 : 600, F, on ? C.text : C.text2], [`${b.runs}${b.out ? '' : '*'}`, 900, F, on ? C.accentHi : C.text2]];
    if (level < 2) P.push([`(${b.balls})`, 600, F, C.text2, 1]);
    return P;
  };
  let A = null, B = null, wa = 0, wb = 0;
  for (let level = 0; level < 3; level++) {
    A = batters[0] ? of(batters[0], true, level) : null; B = batters[1] ? of(batters[1], false, level) : null;
    wa = A ? w(A) : 0; wb = B ? w(B) : 0;
    if (wa + wb + (B ? 2 : 1) * PAD + (B ? GAP : 0) <= W) break;
  }
  const x2 = Math.min(x + Math.max(W / 2, PAD + wa + GAP), x + W - PAD - wb);
  if (A) {
    g.fillStyle = C.accent; g.beginPath(); g.moveTo(x + 2, y - 11); g.lineTo(x + 16, y); g.lineTo(x + 2, y + 11); g.fill();
    runs(g, A, x + PAD, y, W - PAD, 'left', 0.28, F);
  }
  if (B) runs(g, B, x2 + PAD, y, W - PAD, 'left', 0.28, F);
}

// Text leaning forward (the sporty cut), sheared about its own baseline so
// (x, y) stays where it is drawn.
function skewText(g, text, x, y, k) {
  g.save();
  g.transform(1, 0, -k, 1, k * y, 0);
  g.fillText(text, x, y);
  g.restore();
}

// ------------------------------------------------------------- state
// What the score graphics show, read from the session's innings (null in
// nets / menus: the panels fall back to the session's text lines).
export function matchState(game) {
  const s = game && game.session, inn = s && s.innings;
  if (!inn) return null;
  const card = inn.card;
  const team = teamByName((card && card.team) || inn.label || SQUADS[inn.batting === 'player' ? 'home' : 'away'].name);
  let over = inn.thisOver.slice(), overLabel = 'THIS OVER';
  if (!over.length && inn.log.length) {
    const last = inn.log[inn.log.length - 1].over;
    over = inn.log.filter((l) => l.over === last).map((l) => l.sym);
    overLabel = 'LAST OVER';
  }
  const legal = inn.legal, ballsLeft = inn.ballsLeft;
  return {
    team, runs: inn.runs, wkts: inn.wickets, overs: inn.overs, oversLimit: oversOf(inn.ballsLimit).replace(/\.0$/, ''),
    target: inn.target, need: inn.runsNeeded, ballsLeft,
    rrr: inn.target != null && ballsLeft > 0 ? (inn.runsNeeded * 6) / ballsLeft : null,
    crr: legal ? (inn.runs * 6) / legal : 0,
    over, overLabel, freeHit: !!inn.freeHit, powerplay: !inn.complete && inPowerplay(inn), wicketsLeft: inn.wicketsLeft,
    striker: card ? card.onStrike : null, non: card ? card.offStrike : null, bowler: card ? card.bowler : null,
    reviews: s.reviews ? { left: s.reviews.player, per: s.reviews.per } : null,
  };
}

const speedOf = (...texts) => {
  for (const t of texts) { const m = /(\d{2,3})\s?km\/h/.exec(t || ''); if (m) return m[1]; }
  return null;
};

// ------------------------------------------------------------- score bug
// The HUD panel beside the pitch (between balls). d: the HUD text fields
// (ui.hudData); st: matchState() or null. Returns the y where the message
// area starts. Sized for the headset: the panel's canvas px is ~0.8 eye px
// where it sits in your view, so no text is set below HUD_MIN (a 16 px cap
// in the eye; REVIEW13 #13).
export const HUD_MIN = 38;
export function drawScoreBug(g, W, H, d, st) {
  const N = 'hud', M = 26, F = HUD_MIN;
  // Title strip, review pips (DRS) on the right.
  let pipsW = 0;
  if (st && st.reviews) {
    const n = st.reviews.per, r = 11;
    for (let i = 0; i < n; i++) {
      const cx = W - M - r - i * (2 * r + 8);
      g.beginPath(); g.arc(cx, 34, r, 0, Math.PI * 2);
      g.fillStyle = i < st.reviews.left ? C.info : 'rgba(255,255,255,0.18)'; g.fill();
    }
    pipsW = n * (2 * r + 8) + 8;
    pipsW += caps(g, 'DRS', W - M - pipsW, 34, F, C.text2, { align: 'right', weight: 800 }) + 14;
  }
  caps(g, String(d.title || '').toUpperCase(), M, 34, F, C.accent, { maxW: W - 2 * M - pipsW - 10, weight: 900, track: 0.05 });

  // Score band: team block, score, overs; the last ball's speed on the right.
  // (None in the menus / mixed-reality set-up: nothing to score yet.)
  const by = 58, bh = st || d.score ? 76 : -12;
  const speed = bh > 0 ? d.speed || speedOf(d.last, d.big) : null;
  let right = W - M;
  if (speed) {
    const lw = caps(g, 'LAST BALL', right, by + 16, F, C.text2, { align: 'right' });
    g.font = font(600, F); const kw = g.measureText('km/h').width;
    g.fillStyle = C.text2; g.textAlign = 'right'; g.fillText('km/h', right, by + 60);
    g.font = font(900, 50); g.fillStyle = C.text; g.fillText(speed, right - kw - 8, by + 58);
    right -= Math.max(lw, kw + 8 + g.measureText(speed).width) + 22;
    g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(right + 8, by + 8, 2, bh - 16);
  }
  const team = st ? st.team : TEAMS.NETS, ch = d.challenge;
  if (bh > 0 && ch && !st) { slant(g, M, by + 2, 112, bh - 4, 13); g.fillStyle = hgrad(g, M, M + 112, '#8a5d08', '#d99a17'); g.fill(); drawIcon(g, ch.icon, M + 56, by + bh / 2, 48, '#ffffff', { weight: 2.6 }); }     // (a challenge without an innings: what kind it is)
  else if (bh > 0) teamBlock(g, team, M, by + 2, 112, bh - 4, team.short.length > 2 ? 32 : 44);
  const sx = M + 128;
  if (st) {
    g.font = font(900, 70); g.textAlign = 'left'; g.textBaseline = 'middle';
    const score = `${st.runs}/${st.wkts}`;
    // (the overs keep their room, "19.5 / 20" the widest: a long score is set a little smaller)
    g.font = font(800, 42); let ow = g.measureText(st.overs).width + 0.28 * F;
    g.font = font(600, F); ow = Math.max(118, ow + g.measureText(`/ ${st.oversLimit}`).width + 6);
    const room = Math.max(120, right - sx - 20 - ow), r = fit(g, score, sx, by + bh / 2 + 4, room, 900, 70, 46, C.text, 'left', N);
    g.font = font(900, r.size);
    const ox = sx + Math.min(r.width, room) + 20;
    const oe = ox + caps(g, 'OVERS', ox, by + 18, F, C.text2) + 12;
    if (st.powerplay && oe + 38 <= right) chip(g, 'P', oe, by + 1, 34, { bg: C.accent, fg: '#1a1406', px: 28, pad: 10, weight: 900 });     // (the powerplay)
    runs(g, [[st.overs, 800, 42, C.text], [`/ ${st.oversLimit}`, 600, F, C.text2, 3]], ox, by + 58, Math.max(60, right - ox - 2), 'left', 0.28, F);
  } else if (d.score) {
    fit(g, String(d.score || ''), sx, by + bh / 2 + 2, Math.max(80, right - sx - 8), 800, 56, 32, C.text, 'left', N);
  }

  let y = by + bh + 12;
  // Status bar: the chase equation (or the session's line).
  const bar = (h, col) => {
    rr(g, M, y, W - 2 * M, h, 10); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fill();
    g.save(); rr(g, M, y, W - 2 * M, h, 10); g.clip(); g.fillStyle = col; g.fillRect(M, y, 6, h); g.restore();
  };
  if (ch) {
    // A challenge: which medal is next, and how near it is; at the start how it counts, then its balls (challengePage.js).
    // (a batting lesson: which step, the stars: lessonsPage.js)
    y += (ch.lesson ? lessonBar(g, M, y, W - 2 * M, ch, F) : challengeBar(g, M, y, W - 2 * M, ch, F, !!st)) + 12;
    if (st && st.freeHit) { chip(g, 'FREE HIT', M, y, 44, { bg: C.warn, fg: '#1a1205', px: F }); y += 54; }
    if (!st && ch.n) { ballRow(g, M, y + 28, W - 2 * M, ch); y += 66; }
    else if (!st) { const rule = ch.lesson ? (ch.step === 'own' ? LESSON_RULE : LESSONS[ch.id].tell) : CHALLENGES[ch.id].rule, r = fitText(g, rule, { maxW: W - 2 * M, maxH: F + F * 1.2, size: F, min: F, weight: 500, wrap: true, lineHeight: 1.2 }); if (!r.fits) reportOverflow(N, rule, r.width, W - 2 * M); g.fillStyle = C.text2; g.textAlign = 'left'; r.lines.slice(0, 2).forEach((ln, i) => g.fillText(ln, M, y + F / 2 + i * r.lh)); y += F + r.lh * (Math.min(2, r.lines.length) - 1) + 14; }
  } else if (st && st.target != null) {
    bar(50, C.accent);
    let rx = W - M - 14;
    if (st.freeHit) rx -= chip(g, 'FREE HIT', rx, y + 7, 36, { bg: C.warn, fg: '#1a1205', px: F, align: 'right' }) + 12;
    if (st.rrr != null && !st.freeHit) rx -= runs(g, [['RRR', 800, F, C.text2, 1], [st.rrr.toFixed(st.rrr < 10 ? 2 : 1), 800, F, C.text]], rx, y + 26, 200, 'right', 0.28, F) + 16;
    runs(g, [['NEED', 800, F, C.text2, 1], [String(st.need), 900, 36, C.accentHi], ['OFF', 800, F, C.text2, 1], [String(st.ballsLeft), 900, 36, C.text], [st.ballsLeft === 1 ? 'BALL' : 'BALLS', 800, F, C.text2, 1]], M + 20, y + 26, rx - M - 30, 'left', 0.28, F);
    y += 58;
  } else if (d.sub) {
    // One line, or two when it must (machine settings).
    const r = fitText(g, d.sub, { maxW: W - 2 * M - 40 - (st && st.freeHit ? 170 : 0), maxH: F + F * 1.2, size: F, min: F, weight: 600, wrap: true, lineHeight: 1.2 });
    if (!r.fits) reportOverflow(N, d.sub, r.width, W - 2 * M - 40);
    const lines = r.lines.slice(0, 2);
    const h = 18 + r.size + (lines.length - 1) * r.lh;
    bar(h, st ? st.team.c2 : C.primary);
    g.fillStyle = C.text; g.textAlign = 'left';
    lines.forEach((ln, i) => g.fillText(ln, M + 20, y + 9 + r.size / 2 + i * r.lh + 1));
    if (st && st.freeHit) chip(g, 'FREE HIT', W - M - 14, y + h / 2 - 18, 36, { bg: C.warn, fg: '#1a1205', px: F, align: 'right' });
    y += h + 10;
  }

  // Batters (striker lit), then the bowler, then this over.
  if (st && st.striker) {
    batterRow(g, M, y + 22, W - 2 * M, [st.striker, st.non], F);
    y += 48;
  } else if (d.players || d.drs) {
    const t = [d.players, st ? '' : d.drs].filter(Boolean).join('   ·   ');
    if (t) { fit(g, t, M, y + 21, W - 2 * M, 600, F, F, '#ffe9a8', 'left', N); y += F + 14; }
  }
  // The bowler, and this over's balls on his row when they fit beside him (right-aligned: the over row
  // cost 54 px the result lines needed at the 38 px minimum); else their own row under him.
  const wOf = (s, r) => (String(s).length > 1 ? r * (2.2 + String(s).length * 0.84) : 2 * r);
  const dots = (x0, x1, cy, rMax) => {
    let r = rMax, wsum;     // (a wide's "1nb" is set at r px, a single symbol at 1.18 r)
    for (;;) { wsum = st.over.reduce((t, s) => t + wOf(s, r) + 6, -6); if (wsum <= x1 - x0 || r <= 22) break; r -= 1; }
    return { r, wsum, draw: (cx) => { for (const s of st.over) { const w = wOf(s, r); if (cx + w > x1 + 1) break; ballDot(g, cx + w / 2, cy, r, s); cx += w + 6; } } };
  };
  let overDone = !(st && st.over.length);
  if (st && st.bowler) {
    const b = st.bowler;
    drawIcon(g, 'ball', M + 14, y + 21, 28, C.text2);
    const bw = runs(g, [[b.name, 700, F, C.text2], [`${oversOf(b.balls)}-${b.runs}-${b.wickets}`, 900, F, C.text]], M + 38, y + 21, W - 2 * M - 42, 'left', 0.28, F);
    if (!overDone) {
      const x0 = M + 38 + bw + 26, D = dots(x0, W - M, y + 21, 23);
      if (D.wsum <= W - M - x0) {
        g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(x0 - 14, y + 4, 2, 34);
        D.draw(W - M - D.wsum); overDone = true;
      }
    }
    y += 46;
  }
  if (!overDone) {
    // (its own row: the balls as big as the words, ~16 px a symbol in the eye)
    const lw = caps(g, st.overLabel, M, y + 26, F, C.text2);
    const x0 = M + lw + 18;
    dots(x0, W - M, y + 26, 26).draw(x0);
    y += 54;
  }
  g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(M, y + 2, W - 2 * M, 2);
  return y + 9;
}

// The result readout under the score bug ('big'): a tinted bar in its colour.
export function drawBigBar(g, W, y, text, color) {
  const M = 26, h = 70;
  g.save();
  rr(g, M, y, W - 2 * M, h, 14);
  g.fillStyle = hgrad(g, M, W - M, hexA(color, 0.26), hexA(color, 0.08)); g.fill();
  g.save(); rr(g, M, y, W - 2 * M, h, 14); g.clip(); g.fillStyle = color; g.fillRect(M, y, 8, h); g.restore();
  fit(g, text, W / 2 + 4, y + h / 2 + 2, W - 2 * M - 40, 900, 54, HUD_MIN, color, 'center', 'hud');
  g.restore();
  return y + h;
}

function hexA(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return `rgba(255,255,255,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// ------------------------------------------------------------- stings
// What kind of call a prompt is (its look): from its words.
export function stingKind(text) {
  const t = String(text || '').toUpperCase();
  if (/^SIX\b/.test(t)) return 'six';
  if (/^FOUR\b/.test(t)) return 'four';
  if (/NOT OUT/.test(t)) return 'notout';
  if (/^(OUT(?![-\w])|BOWLED|CAUGHT|WHAT A CATCH|STUMPED|RUN OUT|GIVEN OUT|LBW|HIT WICKET|DECISION: OUT)/.test(t)) return 'wicket';
  if (/THIRD UMPIRE|UNDER REVIEW|^YOU REVIEW|^THE .+ REVIEWS$/.test(t)) return 'review';
  if (/REACHES \d+/.test(t)) return 'milestone';
  return 'info';
}
const STING = {
  four: { c0: '#075a9c', c1: '#1fa8f0', icon: 'ball', tag: 'BOUNDARY', word: 'FOUR' },
  six: { c0: '#7a1590', c1: '#d94df0', icon: 'ball', tag: 'MAXIMUM', word: 'SIX' },
  wicket: { c0: '#8c0f22', c1: '#e8283f', icon: 'stumps', tag: 'WICKET', word: 'WICKET' },
  notout: { c0: '#0b6b43', c1: '#1db978', icon: 'check', tag: 'DECISION', word: 'NOT OUT' },
  review: { c0: '#123f8f', c1: '#2f7cf6', icon: 'eye', tag: 'REVIEW', word: 'DECISION PENDING' },
  milestone: { c0: '#8a5d05', c1: '#e3a417', icon: 'trophy', tag: 'MILESTONE', word: 'MILESTONE' },
  replay: { c0: '#0c1a33', c1: '#1b3b6e', icon: 'replay', tag: 'ACTION REPLAY', word: 'REPLAY' },
  catch: { c0: '#0b6b43', c1: '#1db978', icon: 'catch', tag: 'CATCHING', word: 'CAUGHT' },     // (Catching practice: a take, not a wicket)
};

// The message strip in front of you: a broadcast band for the big calls, a
// dark glass card (text in its colour) for the rest.
export function drawPromptCard(g, W, H, text, color, kind) {
  const N = 'prompt', st = STING[kind];
  if (!st) {
    rr(g, 6, 8, W - 12, H - 16, 22); g.fillStyle = 'rgba(8,12,22,0.86)'; g.fill();
    g.save(); rr(g, 6, 8, W - 12, H - 16, 22); g.clip();
    g.fillStyle = vgrad(g, 8, H - 8, 'rgba(120,160,220,0.12)', 'rgba(120,160,220,0)'); g.fillRect(0, 0, W, H);
    g.fillStyle = color; g.fillRect(6, 8, 10, H - 16);
    g.restore();
    rr(g, 6, 8, W - 12, H - 16, 22); g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 2; g.stroke();
    // (kind 'call': your partner's yes or no, larger -- there is no time to read it -- and whose it is over it)
    const call = kind === 'call', r = fitText(g, text, { maxW: W - 80, maxH: H - (call ? 76 : 44), size: call ? 68 : 44, min: 22, weight: call ? 900 : 800, wrap: !call });
    if (!r.fits) reportOverflow(N, text, r.width, W - 80);
    if (call) caps(g, 'YOUR PARTNER', W / 2 + 6, 36, 24, 'rgba(255,255,255,0.78)', { align: 'center', maxW: W - 80, track: 0.1 });
    g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    const h = r.size + (r.lines.length - 1) * r.lh, y = H / 2 - h / 2 + r.size / 2 + (call ? 17 : 1);
    r.lines.forEach((ln, i) => g.fillText(ln, W / 2 + 6, y + i * r.lh));
    return;
  }
  const k = H * 0.2;
  shadow(g, () => { slant(g, 8, 14, W - 16, H - 28, k); g.fillStyle = st.c0; g.fill(); }, 16, 5);
  slant(g, 8, 14, W - 16, H - 28, k);
  g.fillStyle = hgrad(g, 8, W - 8, st.c0, st.c1); g.fill();
  g.save(); slant(g, 8, 14, W - 16, H - 28, k); g.clip();
  // A light sweep and pinstripes: the broadcast sheen.
  g.fillStyle = vgrad(g, 14, H - 14, 'rgba(255,255,255,0.22)', 'rgba(255,255,255,0)'); g.fillRect(0, 14, W, (H - 28) * 0.5);
  g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 6;
  for (let x = -H; x < W; x += 26) { g.beginPath(); g.moveTo(x, H); g.lineTo(x + H, 0); g.stroke(); }
  // The tag block on the left.
  const tw = 150;     // (the tag at 21 px: ~16 px cap in the headset at the strip's 1.5-1.6 m)
  slant(g, 8, 14, tw + k, H - 28, k); g.fillStyle = 'rgba(0,0,0,0.28)'; g.fill();
  g.restore();
  drawIcon(g, st.icon, 8 + k * 0.5 + tw / 2, H / 2 - 16, 48, '#ffffff', { weight: 2.4 });
  caps(g, st.tag, 8 + k * 0.5 + tw / 2, H / 2 + 36, 21, 'rgba(255,255,255,0.92)', { align: 'center', maxW: tw - 8, track: 0.04 });
  // The call itself, leaning forward; under it, smaller, what there was to it (a catch you ran to: a line of its own).
  const x0 = 8 + tw + k + 18, maxW = W - x0 - k - 22, cut = kind === 'milestone' ? -1 : text.indexOf('\n'), fit = { maxW: maxW * 0.95, weight: 900 };
  const r = cut > 0 ? fitText(g, text.slice(0, cut), { ...fit, size: 48, min: 28 }) : fitText(g, text, { ...fit, maxH: H - 50, size: 66, min: 26, wrap: text.length > 18, lineHeight: 1.05 });
  const s = cut > 0 ? fitText(g, text.slice(cut + 1), { ...fit, maxH: H - 60 - r.size, size: 32, min: 22, wrap: true, lineHeight: 1.12 }) : null;
  if (!r.fits || (s && !s.fits)) reportOverflow(N, text, Math.max(r.width, s ? s.width : 0), maxW);
  g.save();
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 6; g.shadowOffsetY = 2;
  const block = (b, y) => { g.font = font(900, b.size); b.lines.forEach((ln, i) => skewText(g, ln, x0 + maxW / 2, y + b.size / 2 + i * b.lh + 2, 0.12)); };
  const h = r.size + (r.lines.length - 1) * r.lh, all = s ? h + 10 + s.size + (s.lines.length - 1) * s.lh : h;
  block(r, H / 2 - all / 2);
  if (s) block(s, H / 2 - all / 2 + h + 10);
  g.restore();
}

// ------------------------------------------------------------- big screen
// The stadium screen (24 x 9 m, ~85 m from the crease): a scoreboard that
// reads from the middle, or a full-screen sting. Body text stays >= 48 px
// (~15 px in the headset at that range).
// The screen's ground (gradient and diagonal weave): the same every time, so painted once and
// copied in (it was half the raster of every score change). On the GPU like the screen's own
// canvas (panel.js), so the copy stays there.
let _screenBg = null;
function screenBackground(W, H) {
  if (_screenBg && _screenBg.width === W && _screenBg.height === H) return _screenBg;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: false });
  g.fillStyle = vgrad(g, 0, H, '#0d1a33', '#050a15'); g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(255,255,255,0.025)'; g.lineWidth = 8;
  for (let x = -H; x < W; x += 28) { g.beginPath(); g.moveTo(x, H); g.lineTo(x + H, 0); g.stroke(); }
  return (_screenBg = c);
}

export function drawBigScreen(g, W, H, { lines = [], st = null, title = '', sting = null } = {}) {
  const N = 'scoreboard';
  g.drawImage(screenBackground(W, H), 0, 0);
  if (sting) { drawScreenSting(g, W, H, sting); return; }
  const M = 24;
  if (lines[0] === 'CREASE VR' && !st) {
    g.save(); g.font = font(900, 112);
    const ww = drawWordmarkWidth(g, 104);
    drawWordmark(g, (W - ww) / 2, 140, 104);
    g.restore();
    if (lines[1]) fit(g, lines[1], W / 2, 268, W - 2 * M, 800, 64, 40, C.text, 'center', N);
    if (lines[2]) fit(g, lines[2], W / 2, 340, W - 2 * M, 600, 46, 30, C.text2, 'center', N);
    return;
  }
  // Header strip: what is on, the brand on the right.
  g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(0, 0, W, 62);
  g.fillStyle = hgrad(g, 0, W, C.primary, C.accent); g.fillRect(0, 62, W, 4);
  const wmW = drawWordmarkWidth(g, 30);
  drawWordmark(g, W - M - wmW, 30, 30, { crease: false });
  caps(g, String(title || lines[0] || '').toUpperCase(), M, 32, 40, C.accent, { maxW: W - 3 * M - wmW, weight: 900, track: 0.05 });
  if (!st) {
    // Nets: the session's lines (a big one, then two rows).
    if (lines[1]) fit(g, lines[1], W / 2, 150, W - 2 * M, 900, 96, 52, C.text, 'center', N);
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(M, 226, W - 2 * M, 2);
    if (lines[2]) fit(g, lines[2], W / 2, 266, W - 2 * M, 700, 52, 40, C.text2, 'center', N);
    if (lines[3]) fit(g, lines[3], W / 2, 342, W - 2 * M, 700, 52, 40, C.text2, 'center', N);
    return;
  }
  // Score row.
  const y0 = 74, h0 = 146;
  teamBlock(g, st.team, M, y0 + 6, 180, h0 - 12, st.team.short.length > 2 ? 52 : 76);
  const boxW = 220, bx = W - M - boxW;
  const sx = M + 204;
  const r = fit(g, `${st.runs}/${st.wkts}`, sx, y0 + h0 / 2 + 6, 360, 900, 140, 90, '#ffffff', 'left', N);
  g.font = font(900, r.size);
  const ox = sx + Math.min(360, r.width) + 28;
  const oe = ox + caps(g, 'OVERS', ox, y0 + 30, 30, C.text3) + 14;
  if (st.powerplay && oe + 40 <= bx - 16) chip(g, 'P', oe, y0 + 13, 34, { bg: C.accent, fg: '#1a1406', px: 28, pad: 10, weight: 900 });
  runs(g, [[st.overs, 800, 84, C.text], [`/${st.oversLimit}`, 700, 44, C.text3, 10]], ox, y0 + 98, bx - ox - 16);
  rr(g, bx, y0 + 6, boxW, h0 - 12, 16); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fill();
  if (st.target != null) {
    caps(g, 'NEED', bx + boxW / 2, y0 + 27, 28, C.text3, { align: 'center' });
    fit(g, String(st.need), bx + boxW / 2, y0 + 75, boxW - 20, 900, 70, 50, C.accentHi, 'center', N);
    fit(g, `OFF ${st.ballsLeft}`, bx + boxW / 2, y0 + 121, boxW - 20, 800, 30, 24, C.text2, 'center', N);
  } else {
    caps(g, 'RUN RATE', bx + boxW / 2, y0 + 32, 28, C.text3, { align: 'center' });
    fit(g, st.crr.toFixed(2), bx + boxW / 2, y0 + 96, boxW - 20, 900, 72, 48, C.text, 'center', N);
  }
  // Batters.
  g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(M, 226, W - 2 * M, 2);
  const half = (W - 2 * M) / 2;
  [[st.striker, true], [st.non, false]].forEach(([b, on], i) => {
    if (!b) return;
    const x = M + i * half + (i ? 16 : 0);
    if (on) { g.fillStyle = C.accent; g.beginPath(); g.moveTo(x, 248); g.lineTo(x + 24, 266); g.lineTo(x, 284); g.fill(); }
    runs(g, [[b.name, 700, 50, on ? '#ffffff' : C.text2], [`${b.runs}${b.out ? '' : '*'}`, 900, 54, on ? C.accentHi : C.text2], [`(${b.balls})`, 600, 38, C.text3, 3]], x + (on ? 34 : 0), 266, half - 40 - (on ? 34 : 0));
  });
  // Bowler, this over.
  g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(M, 306, W - 2 * M, 2);
  if (st.bowler) runs(g, [[st.bowler.name, 700, 48, C.text2], [`${oversOf(st.bowler.balls)}-${st.bowler.runs}-${st.bowler.wickets}`, 900, 52, '#ffffff']], M, 345, half - 20);
  else if (st.target != null) runs(g, [['TARGET', 800, 36, C.text3, 2], [String(st.target), 900, 52, C.accentHi]], M, 345, half - 20);
  if (st.over.length) {
    let rD = 26, wsum;
    const x1 = W - M;
    const wOf = (s, r) => (String(s).length > 1 ? r * (2.2 + String(s).length * 0.84) : 2 * r);
    for (;;) { wsum = st.over.reduce((t, s) => t + wOf(s, rD) + 10, -10); if (wsum <= half - 10 || rD <= 16) break; rD -= 1; }
    let cx = x1 - wsum;
    for (const s of st.over) { const w = wOf(s, rD); ballDot(g, cx + w / 2, 345, rD, s); cx += w + 10; }
  }
  if (st.freeHit) chip(g, 'FREE HIT', W / 2 + 16, 322, 46, { bg: C.warn, fg: '#1a1205', px: 30 });
}

function drawWordmarkWidth(g, h) {
  // (the same measure drawWordmark uses, without drawing)
  g.save(); g.font = font(900, h * 1.02);
  const wC = g.measureText('CREASE').width; g.font = font(900, h * 0.62);
  const wV = g.measureText('VR').width + h * 0.34; g.restore();
  return 3 * h * 0.09 + 2 * h * 0.075 + h * 0.26 + wC + h * 0.18 + wV;
}

// Full-screen sting: the call huge, its colour, a line under it.
function drawScreenSting(g, W, H, s) {
  const st = STING[s.kind] || STING.replay;
  g.fillStyle = hgrad(g, 0, W, st.c0, st.c1); g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 18;
  for (let x = -H; x < W; x += 64) { g.beginPath(); g.moveTo(x, H); g.lineTo(x + H, 0); g.stroke(); }
  g.fillStyle = vgrad(g, 0, H * 0.5, 'rgba(255,255,255,0.18)', 'rgba(255,255,255,0)'); g.fillRect(0, 0, W, H * 0.5);
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, H - 92, W, 92);
  const word = s.word || st.word;
  const hasSub = !!s.sub;
  g.save();
  fitText(g, word, { maxW: W - 120, size: word.length > 8 ? 150 : 210, min: 80, weight: 900 });
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = 'rgba(0,0,0,0.4)'; g.shadowBlur = 14; g.shadowOffsetY = 6;
  skewText(g, word, W / 2, (hasSub ? 150 : 175) + 6, 0.14);
  g.restore();
  if (s.icon !== false) drawIcon(g, st.icon, 70, H - 46, 54, '#ffffff', { weight: 2.6 });
  // The line under it, between the icon and the brand.
  const wmW = drawWordmarkWidth(g, 30), x0 = 116, x1 = W - 28 - wmW - 24;
  if (hasSub) fit(g, String(s.sub).toUpperCase(), (x0 + x1) / 2, H - 46, x1 - x0, 800, 54, 32, '#ffffff', 'center', 'scoreboard');
  else caps(g, st.tag, (x0 + x1) / 2, H - 46, 44, 'rgba(255,255,255,0.9)', { align: 'center', maxW: x1 - x0 });
  drawWordmark(g, W - 28 - wmW, H - 46, 30, { crease: false, accent: '#ffffff' });
}

// ------------------------------------------------------------- result card
// The scorecard on the result page. rect: the area between the banner and
// the buttons. inn: the innings (or null); lines: the result's text lines (fallback).
export function drawResultBody(g, rect, { inn = null, lines = [] } = {}) {
  const N = 'menu', { x, y, w, h } = rect;
  if (!inn || !inn.card) {
    // Text only (the toss): a "home v away" line becomes two team blocks.
    const vs = lines.length && /^(.+?)(?: \(you\))? v (.+)$/.exec(lines[0]);
    let yy = y + 10, rest = lines;
    if (vs) {
      const a = teamByName(vs[1]), b = teamByName(vs[2]), bw = 150, bh = 92, cy = y + 60;
      teamBlock(g, a, x + w / 2 - 70 - bw, cy - bh / 2, bw, bh, 46);
      teamBlock(g, b, x + w / 2 + 70, cy - bh / 2, bw, bh, 46);
      caps(g, 'V', x + w / 2, cy, 34, C.text3, { align: 'center' });
      fit(g, `${a.name}${/\(you\)/.test(lines[0]) ? ' (you)' : ''}`, x + w / 2 - 70 - bw / 2, cy + 70, 300, 700, 26, 18, C.text2, 'center', N);
      fit(g, b.name, x + w / 2 + 70 + bw / 2, cy + 70, 300, 700, 26, 18, C.text2, 'center', N);
      yy = cy + 116; rest = lines.slice(1);
    }
    const r = fitText(g, rest.join('\n'), { maxW: w - 40, maxH: y + h - yy, size: 32, min: 18, weight: 600, wrap: true });
    if (!r.fits) reportOverflow(N, rest.join(' / '), r.width, w - 40);
    g.fillStyle = C.text; g.textAlign = 'center'; g.textBaseline = 'middle';
    const th = r.size + (r.lines.length - 1) * r.lh, top = yy + (y + h - yy - th) / 2;
    r.lines.forEach((ln, i) => g.fillText(ln, x + w / 2, top + r.size / 2 + i * r.lh));
    return;
  }
  const card = inn.card, team = teamByName(card.team || inn.label);
  const lw = Math.round(w * 0.6), rx = x + lw + 20, rw = w - lw - 20;
  // Batting card.
  const bats = card.battedList();
  const ex = card.extrasTotal();
  const rowsN = bats.length + 2;
  const rh = Math.max(30, Math.min(40, (h - 46) / rowsN)), fs = Math.round(Math.min(28, rh * 0.72));
  teamBlock(g, team, x, y, 66, 34, 20);
  caps(g, 'BATTING', x + 80, y + 17, 20, C.accent);
  caps(g, 'R', x + lw - 70, y + 17, 18, C.text3, { align: 'right' });
  caps(g, 'B', x + lw - 8, y + 17, 18, C.text3, { align: 'right' });
  let yy = y + 44;
  bats.forEach((b, i) => {
    if (i % 2 === 0) { g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(x, yy, lw, rh); }
    const cy = yy + rh / 2, atCrease = !b.out;
    g.font = font(700, fs);
    const nameW = Math.min(g.measureText(b.name).width, lw * 0.42);
    fit(g, b.name, x + 10, cy, lw * 0.42, 700, fs, 16, atCrease ? C.text : C.text2, 'left', N);
    fit(g, brief(b.out) || 'not out', x + 22 + nameW, cy + 1, lw - 160 - nameW - 22, 500, Math.round(fs * 0.78), 14, atCrease ? C.primaryHi : C.text3, 'left', N);
    fit(g, `${b.runs}${atCrease ? '*' : ''}`, x + lw - 70, cy, 70, 900, fs, 16, atCrease ? C.accentHi : C.text, 'right', N);
    fit(g, String(b.balls), x + lw - 8, cy, 50, 600, Math.round(fs * 0.86), 14, C.text3, 'right', N);
    yy += rh;
  });
  fit(g, `Extras  (${card.extrasList()})`, x + 10, yy + rh / 2, lw - 100, 500, Math.round(fs * 0.82), 14, C.text3, 'left', N);
  fit(g, String(ex), x + lw - 70, yy + rh / 2, 70, 800, Math.round(fs * 0.9), 14, C.text2, 'right', N);
  yy += rh;
  g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(x, yy + 2, lw, 2);
  runs(g, [['TOTAL', 900, 20, C.text3, 1], [`${inn.runs}/${inn.wickets}`, 900, fs + 4, C.text], [`(${inn.overs} ov)`, 600, Math.round(fs * 0.8), C.text3, 1]], x + 10, yy + rh / 2 + 6, lw - 20);
  // The wagon wheel, under the total where the batting card leaves room (a short innings); else in the
  // right column under the balls, below.
  const shots = wagonShots(inn.log);
  let wheelDone = !shots.length;
  const wTop = yy + rh + 12, wFree = y + h - wTop;
  if (!wheelDone && wFree >= WHEEL_MIN) { drawWheelBlock(g, x + 6, wTop, lw - 12, wFree, shots, inn.left); wheelDone = true; }
  // Bowling figures.
  let ry = y;
  caps(g, 'BOWLING', rx, ry + 17, 20, C.accent);
  const cols = [['O', 128], ['R', 62], ['W', 12]];
  for (const [t, off] of cols) caps(g, t, rx + rw - off, ry + 17, 18, C.text3, { align: 'right' });
  ry += 44;
  const bowl = card.bowlers.filter((b) => b.balls > 0 || b.runs > 0).slice(0, 5);
  const bfs = Math.min(fs, 26);
  for (const b of bowl) {
    fit(g, b.name, rx + 4, ry + 16, rw - 190, 700, bfs, 14, C.text, 'left', N);
    fit(g, oversOf(b.balls), rx + rw - 128, ry + 16, 60, 600, bfs, 14, C.text2, 'right', N);
    fit(g, String(b.runs), rx + rw - 62, ry + 16, 56, 600, bfs, 14, C.text2, 'right', N);
    fit(g, String(b.wickets), rx + rw - 12, ry + 16, 40, 900, bfs, 14, b.wickets ? C.accentHi : C.text, 'right', N);
    ry += Math.max(34, bfs + 10);
  }
  // Fall of wickets.
  if (card.fow.length) {
    ry += 10;
    caps(g, 'FALL OF WICKETS', rx, ry + 12, 18, C.accent);
    ry += 34;
    const t = card.fow.map((f) => `${f.wicket}-${f.score.split('/')[0] || '?'} ${f.name.split(' ').pop()}${f.overs ? ` (${f.overs})` : ''}`).join(' · ');
    const r = fitText(g, t, { maxW: rw - 4, maxH: Math.max(24, y + h - ry - 64), size: 22, min: 16, weight: 500, wrap: true, lineHeight: 1.25 });
    if (!r.fits) reportOverflow(N, t, r.width, rw);
    g.fillStyle = C.text2; g.textAlign = 'left'; g.textBaseline = 'middle';
    r.lines.forEach((ln, i) => g.fillText(ln, rx + 4, ry + r.size / 2 + i * r.lh));
    ry += r.size + (r.lines.length - 1) * r.lh + 14;
  }
  // The balls (the last up to 12).
  const balls = inn.log.slice(-12).map((l) => l.sym);
  if (balls.length && ry < y + h - 50) {
    caps(g, inn.log.length > 12 ? 'LAST 12 BALLS' : 'BALL BY BALL', rx, ry + 12, 18, C.accent);
    ry += 40;
    const rD = 15;
    let cx = rx + 4;
    for (const s of balls) {
      const wd = String(s).length > 1 ? rD * (2.2 + String(s).length * 0.84) : 2 * rD;
      if (cx + wd > rx + rw) { cx = rx + 4; ry += 2 * rD + 8; if (ry > y + h - rD) break; }
      ballDot(g, cx + wd / 2, ry, rD, s); cx += wd + 6;
    }
    ry += rD + 14;
  }
  if (!wheelDone && y + h - ry >= WHEEL_MIN_STACKED) drawWheelBlock(g, rx, ry, rw, y + h - ry, shots, inn.left, true);
}

// ---------------------------------------------------------------- the wagon wheel
const WHEEL_MIN = 112;           // px of card height it needs beside its key (a wheel under 50 px across is not worth reading)
const WHEEL_MIN_STACKED = 142;   // (in the narrow column, its key under it)
// A wheel and its key in a box (x, y, w, h): the ground from above, the bowler's end at the top, a line from the
// striker's end to where each scoring shot went (to the rope for a boundary; 1-3 runs part of the way, longer for
// more), coloured as the ball dots are. stacked: the key under the wheel (a narrow column), else beside it.
function drawWheelBlock(g, x, y, w, h, shots, left, stacked = false) {
  const keyH = stacked ? 30 : 0;
  const R = Math.max(50, Math.min(stacked ? (w - 8) / 2 : 118, (h - keyH - 8) / 2));
  const cx = stacked ? x + w / 2 : x + R + 4, cy = y + R + 2;
  drawWheel(g, cx, cy, R, shots, left);
  const n = (f) => shots.filter(f).length;
  const sixes = n((s) => s.boundary === 6), fours = n((s) => s.boundary === 4), rest = shots.length - sixes - fours;
  // (only the kinds there were: a '0 × 6' row read as a fault, REVIEW16 D4; none at all says so)
  const items = [[C.four, fours, `${fours} × 4`], [C.six, sixes, `${sixes} × 6`], ['#e9eef5', rest, `${rest} × 1-3`]]
    .filter((it) => it[1] > 0).map(([col, , t]) => [col, t]);
  if (!items.length) items.push(['rgba(233,238,245,0.35)', 'no scoring shots']);
  if (stacked) {
    let kx = x + 4; const ky = cy + R + 18;
    for (const [col, t] of items) { g.fillStyle = col; g.fillRect(kx, ky - 5, 12, 10); kx += 18; g.fillStyle = C.text2; g.font = font(600, 17); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(t, kx, ky); kx += g.measureText(t).width + 14; }
    return;
  }
  // (beside it: the title, then the key spread over the wheel's height; the runs line only if there is room)
  const kx = cx + R + 26, top = cy - R, more = 2 * R >= 150, rows = more ? 4 : 3;
  const step = Math.min(30, (2 * R - 30) / rows), fsz = Math.round(Math.max(16, Math.min(21, step * 0.75)));
  caps(g, 'WAGON WHEEL', kx, top + 10, 18, C.accent);
  items.forEach(([col, t], i) => {
    const ky = top + 30 + step * (i + 0.5);
    g.fillStyle = col; g.fillRect(kx, ky - 5, 20, 10);
    g.fillStyle = C.text2; g.font = font(600, fsz); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(t, kx + 30, ky);
  });
  if (more) {
    const runsAll = shots.reduce((a, q) => a + q.runs, 0);
    g.fillStyle = C.text3; g.font = font(500, 18); g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(`${runsAll} off the bat · bowler's end at the top`, kx, top + 30 + step * 3.5);
  }
}

// The striker's end on it, and the point of the rope a shot at bearing a (scoring.js shotAngle) goes to: |S + t D| = R.
const strikerAt = (cy, R) => cy + R * 0.15 - 2;
export function wheelRim(cx, cy, R, a, left = false) {
  const dx = left ? -Math.sin(a) : Math.sin(a), dy = -Math.cos(a), oy = strikerAt(cy, R) - cy, b = oy * dy, t = -b + Math.sqrt(Math.max(0, b * b - (oy * oy - R * R)));
  return { x: cx + dx * t, y: cy + oy + dy * t, t, dx, dy };
}
// left: the innings of left-handed batters (game/hands.js), whose off side is on the left from behind them.
// spokes: the ground in eight (game/matchCharts.js PARTS); lit: the one that is lit (-1: none).
export function drawWheel(g, cx, cy, R, shots, left = false, { spokes = false, lit = -1 } = {}) {
  g.save();
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2);
  g.fillStyle = 'rgba(70,150,90,0.22)'; g.fill();
  g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,0.35)'; g.stroke();
  g.setLineDash([4, 5]); g.beginPath(); g.arc(cx, cy, R * 0.45, 0, Math.PI * 2); g.strokeStyle = 'rgba(255,255,255,0.18)'; g.stroke(); g.setLineDash([]);
  const pl = R * 0.3, pw = Math.max(4, R * 0.07);
  g.fillStyle = 'rgba(214,190,140,0.55)'; g.fillRect(cx - pw / 2, cy - pl / 2, pw, pl);
  const sx = cx, sy = strikerAt(cy, R);
  if (spokes) {
    const at = (k) => wheelRim(cx, cy, R, k * Math.PI / 4, left);
    if (lit >= 0) { g.beginPath(); g.moveTo(sx, sy); for (let k = -0.5; k <= 0.501; k += 0.125) { const p = at(lit + k); g.lineTo(p.x, p.y); } g.closePath(); g.fillStyle = 'rgba(255,201,60,0.2)'; g.fill(); }
    g.strokeStyle = 'rgba(255,255,255,0.13)'; g.lineWidth = 2; g.beginPath(); for (let k = 0; k < 8; k++) { const p = at(k + 0.5); g.moveTo(sx, sy); g.lineTo(p.x, p.y); } g.stroke();
  }
  // (fours and sixes over the rest)
  const order = shots.slice().sort((a, b) => (a.boundary || 0) - (b.boundary || 0));
  for (const s of order) {
    const { t, dx, dy } = wheelRim(cx, cy, R, s.a, left), f = s.boundary ? 1 : Math.min(0.85, 0.3 + 0.16 * s.runs);
    const ex = sx + dx * t * f, ey = sy + dy * t * f;
    const col = s.boundary === 6 ? C.six : s.boundary === 4 ? C.four : 'rgba(233,238,245,0.85)';
    g.strokeStyle = col; g.lineWidth = s.boundary ? 3 : 2; g.lineCap = 'round';
    g.beginPath(); g.moveTo(sx, sy); g.lineTo(ex, ey); g.stroke();
    g.fillStyle = col; g.beginPath(); g.arc(ex, ey, s.boundary ? 4 : 3, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}
