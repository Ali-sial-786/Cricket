// The field map: a panel low beside the pitch, under the score panel, between balls. The ground as you face it (the end
// you look at is at the top, so a man to your right is on the right), the thirty-yard circle, the eleven where they
// stand for the next ball -- a man who has just been moved with the way he came -- and where the last hit went.
//
// It is one quad with one texture, drawn again only when the field changes or a ball has been played (panel.js: on
// the GPU, a step a frame), and it is away while a delivery is on, as the score panel is.
import { CanvasPanel } from './panel.js';
import { C, font, rr, caps, chip } from './theme.js';
import { reportOverflow } from './panel.js';
import { RING_R, isOut } from '../game/fields.js';
import { PITCH } from '../physics/pitch.js';
import { CONFIG } from '../config.js';
import { MIRROR, onMirror } from '../game/hands.js';

const W = 464, H = 556, PPM = 430;       // (a pixel here is as large to your eye as one of the score panel's: broadcast.js HUD_MIN)
const R = 204, CX = W / 2, CY = 78 + R;  // the rope on it
const K = R / CONFIG.field.boundaryRadius;
const SHOT = { 4: C.four, 6: C.six, out: C.wicket, 0: 'rgba(233,238,245,0.75)' };

export class FieldMap {
  constructor(scene) {
    this.panel = new CanvasPanel({ width: W / PPM, height: H / PPM, ppm: PPM, name: 'fieldMap', bg: null, interactive: false });
    this.panel.mesh.visible = false;
    scene.add(this.panel.mesh);
    this.d = null;                 // what is on it: { men, label, powerplay, note, team, you }
    this.last = null;              // the last hit: { x, z, runs, out }
    this.on = false;
    onMirror(() => this.draw());
  }

  // The field for the next ball. men: [{ x, z, keeper, bowler, from: { x, z } | null }] (from: where he stood till now);
  // label: what it is called; team: { c1, c2 } the fielding side's colours; you: 'bat' | 'bowl'; note: a line under it.
  // gate: { x, z, r, half, off } instead of men, where a challenge's next ball is to go (challenges.js); chip: what is in the corner.
  set(d) { this.d = d; this.on = !!d; this.draw(); }
  // Where the last ball went ({ x, z } on the ground, runs, out: caught, color: its own), or null (it was not hit).
  shot(s) { if (!s && !this.last) return; this.last = s; this.draw(); }
  hide() { this.on = false; this.last = null; this.panel.mesh.visible = false; }

  // Batting: under the score panel (ui.js setHudPose), leaning back so that it faces you; on a monitor, where the
  // helmet's bars stay put in front of it, up on the other side of the bowler. Bowling: up on that side too, over the
  // delivery card (the calls and the control cards are under the score panel there). oz: the bowling run-up offset.
  // desk: { p, q, s } instead, on a monitor that looks from anywhere but your own eyes (ui.js deskPlace).
  place(end, oz = 0, desk = null) { this.end = end; this.oz = oz; this.desk = desk; this.set3d(); }
  set3d() {
    const m = this.panel.mesh, xr = this.xr;
    this.away = this.end === 'mr';
    if (this.desk && !xr) { m.position.copy(this.desk.p); m.quaternion.copy(this.desk.q); m.scale.setScalar(this.desk.s); return; }
    m.scale.setScalar(1);
    if (this.end === 'bowling') { m.position.set(2.05, 2.55, -16.95 + this.oz); m.lookAt(0.6, 1.62, -19.9 + this.oz); }
    else if (xr) { m.position.set(1.02, 0.78, -4.02); m.lookAt(-0.4, 1.62, -1.05); }
    else { m.position.set(-1.72, 2.36, -4.02); m.lookAt(-0.42, 1.62, -0.85); }
  }
  update(visible, alpha, xr = false) {
    const m = this.panel.mesh;
    if (xr !== this.xr) { this.xr = xr; if (this.end) this.set3d(); }
    m.visible = !!(visible && this.on && this.d && !this.away);
    if (m.visible) m.material.opacity = alpha;
    this.panel.update();
  }

  draw() {
    const d = this.d, s = this.last;
    if (d) this.panel.set([{ type: 'custom', draw: (g) => drawMap(g, d, s) }], '');
  }
}

function drawMap(g, d, shot) {
  g.clearRect(0, 0, W, H);
  rr(g, 2, 2, W - 4, H - 4, 26); g.fillStyle = 'rgba(9,15,27,0.92)'; g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.14)'; g.lineWidth = 2; g.stroke();
  // what it is called, and how many are out (gold: the powerplay's two at the most)
  const out = d.men.filter((m) => !m.keeper && !m.bowler && isOut(m.x, m.z)).length;
  const cw = chip(g, d.chip || `${out} OUT`, W - 20, 18, 46, { align: 'right', px: 32, pad: 13, bg: d.powerplay ? C.accent : '#22324f', fg: d.powerplay ? '#1a1406' : C.text });
  caps(g, d.label.toUpperCase(), 22, 42, 38, C.text, { weight: 900, track: 0.02, maxW: W - 22 - 20 - cw - 12 });

  const f = d.you === 'bowl' ? -1 : 1, CZ = PITCH.centerZ;
  const fx = MIRROR.on ? -f : f, X = (x) => CX + fx * x * K, Y = (z) => CY + f * (z - CZ) * K;       // (a left-hander sees the ground in a mirror: game/hands.js)
  // the turf, mown in bands; the rope; the circle; the pitch
  g.save();
  g.beginPath(); g.arc(CX, CY, R, 0, Math.PI * 2); g.fillStyle = '#2f7d45'; g.fill(); g.clip();
  g.fillStyle = 'rgba(255,255,255,0.055)';
  for (let i = -8; i <= 8; i += 2) g.fillRect(CX + i * 26, CY - R, 26, 2 * R);
  const rk = RING_R * K, y0 = Y(PITCH.battingStumpsZ), y1 = Y(PITCH.bowlingStumpsZ), hi = Math.min(y0, y1), lo = Math.max(y0, y1);
  g.beginPath(); g.arc(CX, hi, rk, Math.PI, 0); g.lineTo(CX + rk, lo); g.arc(CX, lo, rk, 0, Math.PI); g.closePath();
  g.fillStyle = 'rgba(255,255,255,0.075)'; g.fill();
  g.setLineDash([9, 8]); g.lineWidth = 2.5; g.strokeStyle = 'rgba(255,255,255,0.6)'; g.stroke(); g.setLineDash([]);
  g.fillStyle = '#d9bf8a'; g.fillRect(CX - 5.5, hi - 5, 11, lo - hi + 10);
  g.restore();
  g.beginPath(); g.arc(CX, CY, R, 0, Math.PI * 2); g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,0.85)'; g.stroke();

  // a challenge's gate: the way to it, and the gate itself
  if (d.gate) {
    const G = d.gate, sx = X(G.x), sy = Y(G.z), at = (a, r) => [X(G.x + Math.sin(a) * r), Y(G.z - Math.cos(a) * r)], a0 = (G.off - G.half) * Math.PI / 180, a1 = (G.off + G.half) * Math.PI / 180, N = 8;
    const p = []; for (let i = 0; i <= N; i++) p.push(at(a0 + (a1 - a0) * i / N, G.r));
    g.beginPath(); g.moveTo(sx, sy); for (const q of p) g.lineTo(q[0], q[1]); g.closePath(); g.fillStyle = 'rgba(255,211,77,0.38)'; g.fill();
    g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.lineWidth = 9; g.lineCap = 'round'; g.strokeStyle = C.accent; g.stroke();
  }
  // the last hit: from the bat to where it was fielded, caught, or went over the rope
  if (shot) {
    const sx = X(0), sy = Y(-1), ex = X(shot.x), ey = Y(shot.z), col = shot.color || (shot.out ? SHOT.out : SHOT[shot.runs] || '#ffffff');
    g.strokeStyle = col; g.lineWidth = shot.runs >= 4 || shot.out ? 6 : 4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(sx, sy); g.lineTo(ex, ey); g.stroke();
    if (shot.out) { g.lineWidth = 5; g.beginPath(); g.moveTo(ex - 11, ey - 11); g.lineTo(ex + 11, ey + 11); g.moveTo(ex + 11, ey - 11); g.lineTo(ex - 11, ey + 11); g.stroke(); }
    else { g.fillStyle = col; g.beginPath(); g.arc(ex, ey, shot.runs >= 4 ? 8 : 6, 0, Math.PI * 2); g.fill(); }
  }
  // who has moved: the way he came
  g.setLineDash([6, 6]); g.lineWidth = 3; g.strokeStyle = 'rgba(255,214,90,0.9)';
  for (const m of d.men) if (m.from) { g.beginPath(); g.moveTo(X(m.from.x), Y(m.from.z)); g.lineTo(X(m.x), Y(m.z)); g.stroke(); }
  g.setLineDash([]);
  // the men: the side's colour; the keeper and the bowler white; one who has moved with a gold ring
  for (const m of d.men) {
    const x = X(m.x), y = Y(m.z), own = m.keeper || m.bowler;
    g.beginPath(); g.arc(x, y, own ? 7 : 10, 0, Math.PI * 2);
    g.fillStyle = own ? '#ffffff' : d.team.c2; g.fill();
    g.lineWidth = own ? 2.5 : 3; g.strokeStyle = own ? d.team.c1 : m.from ? C.accent : '#ffffff'; g.stroke();
  }
  // the man on strike
  g.save(); g.translate(X(-0.5), Y(-1.2)); if (f < 0) g.rotate(Math.PI);
  g.beginPath(); g.moveTo(0, -11); g.lineTo(8, 6); g.lineTo(-8, 6); g.closePath();
  g.fillStyle = C.accent; g.fill(); g.lineWidth = 2; g.strokeStyle = '#1a1406'; g.stroke(); g.restore();
  // under it: the powerplay, and why he has set this one -- or, your own field, the button that changes it
  const y = H - 33, parts = [];
  if (d.powerplay) parts.push(['POWERPLAY', 900, C.accent]);
  if (d.button) parts.push([d.button, 900, '#1a1a1a', true], ['change', 700, C.text]);
  else if (d.note) parts.push([d.note, 600, C.text2]);
  if (!parts.length) return;
  g.textBaseline = 'middle'; g.textAlign = 'left';
  const gap = 14, wOf = (p, px) => { g.font = font(p[1], px); return g.measureText(p[0]).width + (p[3] ? 26 : 0); };
  let px = 36, w;
  for (;; px--) { w = parts.reduce((t, p) => t + wOf(p, px) + gap, -gap); if (w <= W - 36 || px <= 28) break; }
  if (w > W - 30) reportOverflow('fieldMap', parts.map((p) => p[0]).join(' '), w, W - 36);
  let x = CX - w / 2;
  for (const p of parts) {
    const pw = wOf(p, px);
    if (p[3]) { rr(g, x, y - 22, pw, 44, 12); g.fillStyle = C.accent; g.fill(); }
    g.fillStyle = p[2]; g.fillText(p[0], x + (p[3] ? 13 : 0), y + 1);
    x += pw + gap;
  }
}
