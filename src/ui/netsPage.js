// The nets on the menu: who bowls at you there. A tab each: the machine and how it is set, a real bowler and what you ask him
// for (game/netBowler.js), and the batting lessons (lessonsPage.js). The green button at the foot goes in, or back in.
import { C } from './theme.js';
import { fillFit } from './panel.js';
import { LENGTH_PRESETS, LINE_PRESETS } from '../physics/bowlingMachine.js';
import { spinName, BOWLER_TYPES } from '../game/aiBowler.js';
import { NET_BOWLERS, NET_PACE, FROM_SAID, netsOf, ballOf, ballsOf, ballSaid, whoBowls, bandOf } from '../game/netBowler.js';
import { SQUADS } from '../game/squad.js';
import { TEAMS } from '../game/teams.js';

const fmt1 = (v) => v.toFixed(1), signed = (v, d = 2) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
// (~: near it, not on it)
const nearest = (list, key, v) => { const p = list.reduce((a, q) => (Math.abs(q[key] - v) < Math.abs(a[key] - v) ? q : a)); return Math.abs(p[key] - v) < 0.02 ? p.name : `${p.name}~`; };
export const NET_TABS = [['machine', 'Bowling machine', 'machine'], ['netbowler', 'A bowler', 'ball'], ['lessons', 'Lessons', 'bat']];
// The page of the one who bowls there now.
export const netsPageOf = (s) => (netsOf(s.nets).by === 'machine' ? 'machine' : 'netbowler');
// ... and he in a few words, for the card on the main page.
export function netsLine(s) {
  const n = netsOf(s.nets);
  return n.by === 'machine' ? `Machine, ${Math.round(s.machine.paceKmh)} km/h` : n.by === 'attack' ? 'Their whole attack' : BOWLER_TYPES[n.by].label;
}

// The head of the page: its tabs. (y of what comes under them)
export function netsHead(ui, h, page) {
  const { M, CW, btn, header } = h, w = (CW - (NET_TABS.length - 1) * 12) / NET_TABS.length;
  header('Nets: Batting', 'bat', () => ui.go('main'));
  NET_TABS.forEach(([id, text, icon], i) => btn(`nt-${id}`, { x: M + i * (w + 12), y: 108, w, h: 54 }, text, () => ui.go(id), { variant: 'tab', icon, active: id === page, size: 24 }));
  return 174;
}
// The foot: bowl on by itself or not, and in. by: who bowls if you go in from here.
function foot(ui, h, by, y) {
  const { M, CW, btn, tog } = h, g = ui.game, s = g.settings, cw = (CW - 16) / 2, ses = g.session && g.session.kind === 'nets' ? g.session : null;
  const same = ses && (by === 'machine' ? !ses.aiBowler : !!ses.aiBowler && ses.aiBowler.same({ ...s.nets, by }));
  tog('auto', { x: M, y, w: cw, h: 70 }, 'Next ball by itself', s.autoFeed, () => g.actions.toggle('autoFeed'), { icon: 'refresh' });
  btn('go', { x: M + cw + 16, y, w: cw, h: 70 }, same ? 'Resume' : 'Into the nets', () => (same ? ui.closeMenu() : g.actions.nets(by)), { active: true, variant: 'primary', icon: 'play', size: 30 });
}

export function machinePage(ui, h) {
  const { M, CW, step, hint } = h, g = ui.game, m = g.settings.machine, A = g.actions, top = netsHead(ui, h, 'machine');
  const cw = (CW - 16) / 2, rh = 54, gap = 8;
  const R = (c, r) => ({ x: M + c * (cw + 16), y: top + r * (rh + gap), w: cw, h: rh });
  step('pace', R(0, 0), 'Pace', `${Math.round(m.paceKmh)} km/h`, () => A.machine('paceKmh', -5), () => A.machine('paceKmh', 5));
  step('length', R(1, 0), 'Length', `${nearest(LENGTH_PRESETS, 'length', m.length)} ${fmt1(m.length)}m`, () => A.machinePreset('length', -1), () => A.machinePreset('length', 1), { vw: 190 });
  step('line', R(0, 1), 'Line', nearest(LINE_PRESETS, 'line', m.line), () => A.machinePreset('line', -1), () => A.machinePreset('line', 1), { vw: 200 });
  step('fine', R(1, 1), 'Line fine', `${signed(m.line)} m`, () => A.machine('line', -0.02), () => A.machine('line', 0.02));
  step('swing', R(0, 2), 'Swing', m.swing === 0 ? 'none' : `${m.swing > 0 ? 'out' : 'in'} ${Math.abs(m.swing).toFixed(2)}`, () => A.machine('swing', -0.25), () => A.machine('swing', 0.25));
  step('seam', R(1, 2), 'Seam', m.seam === 0 ? 'none' : `${m.seam > 0 ? 'away' : 'back'} ${Math.abs(m.seam).toFixed(2)}`, () => A.machine('seam', -0.25), () => A.machine('seam', 0.25));
  step('spin', R(0, 3), 'Spin', m.spinType === 'none' ? 'none' : `${spinName(m.spinType)}-spin`, () => A.machineSpin(-1), () => A.machineSpin(1));
  step('spinAmt', R(1, 3), 'Spin amount', `${Math.round(m.spinAmount * 100)}%`, () => A.machine('spinAmount', -0.1), () => A.machine('spinAmount', 0.1));
  step('rel', R(0, 4), 'Release', m.release === 'over' ? 'over wkt' : 'around', () => A.machineRelease(), () => A.machineRelease());
  step('var', R(1, 4), 'Variation', `${Math.round(m.variation * 100)}%`, () => A.machine('variation', -0.1), () => A.machine('variation', 0.1));
  foot(ui, h, 'machine', top + 5 * (rh + gap) + 8);
  hint('− / + step each setting · point at a row and pull the trigger to step it up');
}

const text = (c, t, x, y, size, color, { weight = 600, align = 'left', maxW = 400, min = 22 } = {}) => { c.fillStyle = color; c.textAlign = align; c.textBaseline = 'middle'; fillFit(c, t, x, y, maxW, weight, size, Math.min(min, size), 'menu'); };

export function netBowlerPage(ui, h) {
  const { M, CW, btn, step, custom, hint, P } = h, g = ui.game, s = g.settings, A = g.actions, top = netsHead(ui, h, 'netbowler');
  const n = netsOf(s.nets), by = n.by === 'machine' ? ui.netPick || 'fast' : n.by, playing = g.session && g.session.kind === 'nets' && g.session.aiBowler;
  const own = TEAMS[s.team] || SQUADS.home.team, foe = TEAMS[g.season.rival(s.team, s.rival)] || SQUADS.away.team;
  const G = 12, w = (CW - 3 * G) / 4, ch = 100;
  NET_BOWLERS.forEach((type, i) => {
    const r = { x: M + (i % 4) * (w + G), y: top + Math.floor(i / 4) * (ch + 10), w, h: ch }, on = type === by, id = `nb-${type}`;
    btn(id, r, '', () => { ui.netPick = type; A.netsWho(type); });
    custom((c) => {
      const lit = P.hover && P.hover.startsWith(`${id}:`), all = type === 'attack', who = all ? null : whoBowls(type, foe, own);
      if (on && !lit) { c.strokeStyle = C.accent; c.lineWidth = 4; c.beginPath(); c.roundRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, 18); c.stroke(); }
      const tx = r.x + 16, mw = r.w - 32;
      text(c, all ? 'All five of them' : KIND[type], tx, r.y + 27, 26, on && !lit ? C.accentHi : '#ffffff', { weight: 900, maxW: mw });
      if (playing && playing.type === type) { c.fillStyle = C.primaryHi; c.beginPath(); c.arc(r.x + r.w - 18, r.y + 20, 6, 0, Math.PI * 2); c.fill(); }      // (the one bowling at you)
      const [lo, hi] = all ? [] : bandOf(type, s.difficulty, n.pace, who.side);
      text(c, all ? foe.name : who.name, tx, r.y + 55, 22, lit ? '#ffffff' : C.text2, { weight: 600, maxW: mw });
      text(c, all ? 'an over each' : `${lo}–${hi} km/h`, tx, r.y + 80, 22, lit ? '#ffffff' : C.text3, { weight: 600, maxW: mw });
    });
  });
  const y1 = top + 2 * (ch + 10) + 4, rh = 54, cw = (CW - 16) / 2, all = by === 'attack', list = ballsOf(by), ball = ballOf({ ...n, by });
  step('nball', { x: M, y: y1, w: CW, h: rh }, all ? 'They bowl' : 'He bowls', all ? 'everything they have' : ballSaid(ball), () => A.netsBall(by, -1), () => A.netsBall(by, 1), { vw: 420, sub: '' });
  step('npace', { x: M, y: y1 + rh + 8, w: cw, h: rh }, 'Pace', Math.abs(n.pace - 1) < 0.01 ? 'as he is' : `${Math.round(n.pace * 100)}%`, () => A.netsPace(-NET_PACE.step), () => A.netsPace(NET_PACE.step), { vw: 170 });
  step('nfrom', { x: M + cw + 16, y: y1 + rh + 8, w: cw, h: rh }, 'From', FROM_SAID[n.from], () => A.netsFrom(-1), () => A.netsFrom(1), { vw: 230 });
  foot(ui, h, by, y1 + 2 * (rh + 8) + 2);
  hint(list.length > 1 && ball !== 'mix' ? 'That ball every time, as well as he can bowl it' : g.input.xr ? 'A ball you want again: press A after it' : 'A ball you want again: press Z after it');
}
// (their names, short enough for a card)
const KIND = { fast: 'Fast', swing: 'Swing', leftfast: 'Left-arm fast', seam: 'Medium pace', offspin: 'Off-spin', legspin: 'Leg-spin', leftspin: 'Left-arm spin' };
