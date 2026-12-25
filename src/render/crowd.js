// Spectators. One card per fan (2 triangles, merged into a few meshes by
// sector so the ones behind you are culled), drawn from a mask atlas of 15
// body types x 8 poses plus a column of specials (flags, photographers,
// stewards). The atlas holds no colours: R = form shading, and G/B pick one
// of four per-fan colours (hair-and-trousers, shirt, skin, accent: caps,
// hats, scarves, jersey trim, flags), stored premultiplied so the mips stay
// clean at 90 m. Everything that moves happens in the vertex shader:
//
//   idle life  sway, people standing up, clapping, leaning, waving a flag,
//              each on their own slow cycle
//   reactions  react(kind) sets one event (start time, where it started,
//              how fast it spreads, per-team mode and share of people) and
//              the cards work out their own part from it, so a boundary
//              sends a wave of jumping, arms-up fans round from where the
//              ball went, a wicket lifts one set of fans and puts the
//              other's hands on their heads, a dot gets a ripple of claps
//   uCheer     (game.cheer) the ground rising as the ball flies
//   uWave      the Mexican wave
//
// No per-frame buffer writes: per frame only a handful of uniforms change.
import * as THREE from 'three';
import { TEAMS } from '../game/teams.js';
import { SUN_BLOCKERS } from './stadium.js';     // (a cycle: read only at build time, both modules loaded by then)
import { houseLight, spillLight } from './lighting.js';
import { flipAreas } from './mirror.js';

const CW = 64, CH = 128, COLS = 16, ROWS = 12;
const PPM = CH / 1.7;                         // cell = 0.85 m x 1.7 m (75 px/m)
export const CARD = { w: 0.85, h: 1.7, stand: 0.4 };   // a standing card starts 0.4 m up (shins hidden by the row in front)
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// Body types (columns 0-14). sw: half shoulder width (m).
const PEOPLE = [
  { sw: 0.2, hair: 'short', sleeve: 'short', stripes: true },
  { sw: 0.23, hair: 'short', hat: 'cap', sleeve: 'short', belly: 0.03, shorts: true },
  { sw: 0.165, hair: 'long', sleeve: 'short', female: true, print: true },
  { sw: 0.22, hair: 'bald', sleeve: 'long', jersey: true },
  { sw: 0.17, hair: 'bun', sleeve: 'long', female: true, glasses: true },
  { sw: 0.2, hair: 'short', hat: 'sunhat', sleeve: 'long', collar: true },
  { sw: 0.19, hair: 'afro', sleeve: 'short', jersey: true },
  { sw: 0.175, hair: 'long', hat: 'sunhat', sleeve: 'short', female: true },
  { sw: 0.2, hair: 'short', hat: 'cap', sleeve: 'short', child: true, jersey: true, shorts: true },
  { sw: 0.18, hair: 'pigtails', sleeve: 'short', child: true, female: true },
  { sw: 0.24, hair: 'short', hat: 'bucket', sleeve: 'short', belly: 0.06, shorts: true, print: true },
  { sw: 0.17, hair: 'bob', hat: 'cap', sleeve: 'short', female: true, jersey: true },
  { sw: 0.21, hair: 'short', sleeve: 'long', scarf: true, glasses: true },
  { sw: 0.21, hair: 'short', hat: 'flat', sleeve: 'long', collar: true },
  { sw: 0.23, hair: 'short', sleeve: 'long', hood: true },
];
export const NPEOPLE = PEOPLE.length;
// Poses (rows). 0-4 seated, 5-7 standing, 8-11 seated (the idle life between balls: turned to talk to
// the next seat, head down over a phone, looking up and round at the big screen, arms folded).
const P = { SIT: 0, SIT2: 1, CLAPA: 2, CLAPB: 3, HEAD: 4, STAND: 5, UP: 6, CLAPS: 7, TALK: 8, PHONE: 9, LOOK: 10, FOLD: 11 };
// Specials (column 15), by row.
const SPECIAL = { FLAG_A: 0, FLAG_B: 1, PHOTO: 2, STEWARD: 3, POLE_A: 4, POLE_B: 5, PHONE: 6, BANNER: 7 };
// The banners' cards (rows 7-11 of the specials: a long sheet, the 6 and 4 cards, a placard, a bedsheet):
// half width and height (m); the card's foot is 1.4 m above the seat, the shader sizes each by these.
const BANNERS = [[0.75, 1.0], [0.3, 0.8], [0.3, 0.8], [0.42, 0.95], [0.85, 1.1]];
export const NBANNERS = BANNERS.length;
export const KIND = { FAN: 0, FLAG: 1, POLEFLAG: 2, PHOTO: 3, STEWARD: 4 };
export const TEAM = { NEUTRAL: 0, HOME: 1, AWAY: 2 };
// Reaction modes (uMode: per team, mode + share of people joining in).
const MODE = { NONE: 0, APPLAUD: 1, CELEBRATE: 2, GROAN: 3, OOH: 4, OVATION: 5, RISE: 6 };

// ------------------------------------------------------------------ atlas
// Slots by (G, B): dark (hair / trousers / shoes), shirt, skin, accent.
const SLOT = { dark: [0, 0], shirt: [255, 0], skin: [0, 255], accent: [255, 255] };
function crowdAtlasData() {
  const W = CW * COLS, H = CH * ROWS;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  let ox = 0, oy = 0, base = 0, outline = false;
  const X = (x) => ox + CW / 2 + x * PPM, Y = (y) => oy + CH - (y + base) * PPM;
  // (the outline: a soft dark edge of the hair-and-trousers colour, not a black cartoon line)
  const col = (slot, s) => (outline ? 'rgb(74,0,0)' : `rgb(${Math.round(clamp01(s) * 255)},${SLOT[slot][0]},${SLOT[slot][1]})`);
  // A part is round: shaded across it as a cylinder lit from the left (the shader mirrors a fan whose
  // sun is on his right), the highlight a third of the way in, the far edge in its own shade, the near
  // edge rolling off a little; plus the old fall from the top-left corner (s0 to s1) along the part.
  const shade = (slot, x0, y0, x1, y1, s0 = 1, s1 = 0.66) => {
    if (outline) return col(slot, 0);
    const xa = Math.min(x0, x1), xb = Math.max(x0, x1), w = Math.max(xb - xa, 0.06), xm = (xa + xb) / 2;
    const gr = g.createLinearGradient(X(xm - w / 2), 0, X(xm + w / 2), 0), mid = (s0 + s1) / 2;
    gr.addColorStop(0, col(slot, mid * 0.86)); gr.addColorStop(0.32, col(slot, s0)); gr.addColorStop(0.7, col(slot, mid * 0.9)); gr.addColorStop(1, col(slot, s1 * 0.74));
    return gr;
  };
  const OL = 1.5;                          // outline width (px)
  const fillPath = (style) => { g.fillStyle = style; g.fill(); if (outline) { g.lineWidth = OL; g.strokeStyle = style; g.stroke(); } };
  const ellipse = (x, y, rx, ry, style, a0 = 0, a1 = Math.PI * 2) => { g.beginPath(); g.ellipse(X(x), Y(y), rx * PPM, ry * PPM, 0, a0, a1); fillPath(style); };
  const poly = (pts, style) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.closePath(); fillPath(style); };
  const limb = (x0, y0, x1, y1, w, style) => {
    g.lineCap = 'round'; g.strokeStyle = style; g.lineWidth = w * PPM + (outline ? OL : 0);
    g.beginPath(); g.moveTo(X(x0), Y(y0)); g.lineTo(X(x1), Y(y1)); g.stroke();
  };
  const rrect = (x0, y0, x1, y1, r, style) => {        // y0 bottom, y1 top (m)
    const L = X(x0), R = X(x1), T = Y(y1), B = Y(y0), rr = Math.min(r * PPM, (R - L) / 2, (B - T) / 2);
    g.beginPath(); g.moveTo(L + rr, T); g.arcTo(R, T, R, B, rr); g.arcTo(R, B, L, B, rr); g.arcTo(L, B, L, T, rr); g.arcTo(L, T, R, T, rr); g.closePath(); fillPath(style);
  };

  // Light that a flat cut-out lacks, laid over a part already drawn in one colour slot: black in R
  // over it, in that slot's G and B, at an alpha of 1 - k, so R (the shading) is scaled by k and the
  // slot is kept. Clipped to the part's own outline; a vertical ramp of stops [[y (m), k], ...] or one k.
  const dim = (clipPath, stops, slot) => {
    if (outline) return;
    const [G, B] = SLOT[slot], c = (kk) => `rgba(0,${G},${B},${Math.max(0, Math.min(1, 1 - kk)).toFixed(3)})`;
    g.save(); clipPath(); g.clip();
    if (typeof stops === 'number') g.fillStyle = c(stops);
    else {
      const ys = stops.map((q) => q[0]), lo = Math.min(...ys), hi = Math.max(...ys), gr = g.createLinearGradient(0, Y(hi), 0, Y(lo));
      for (const [y, kk] of stops) gr.addColorStop((hi - y) / (hi - lo || 1), c(kk));
      g.fillStyle = gr;
    }
    g.fillRect(ox, oy, CW, CH); g.restore();
  };
  const ellPath = (x, y, rx, ry) => () => { g.beginPath(); g.ellipse(X(x), Y(y), rx * PPM, ry * PPM, 0, 0, Math.PI * 2); };

  function person(sp, pose, variant) {
    const k = sp.child ? 0.7 : 1, standing = pose >= P.STAND && pose <= P.CLAPS;
    base = standing ? -CARD.stand : 0;
    const lean = pose === P.SIT2 && variant % 3 === 1;
    const drink = pose === P.SIT2 && variant % 3 === 2;
    // The head: turned to the side (+1: to the fan's left as you see him, toward the next seat), down
    // over a phone, or up and round at the screen; the face's features move with it, the back of the
    // head's hair shows on the far side.
    const turn = pose === P.TALK ? 1 : pose === P.LOOK ? -0.75 : 0, down = pose === P.PHONE ? 1 : 0, up = pose === P.LOOK ? 1 : 0;
    const hipY = standing ? 0.93 * k : 0.5;
    let shY = hipY + 0.52 * k;
    if (lean) shY -= 0.09;
    const sw = sp.sw * (sp.child ? 0.74 : 1), waist = sw * 0.8 + (sp.belly || 0);
    const headR = 0.102 * (sp.child ? 0.9 : 1), headY = shY + 0.075 * k + headR + (lean ? -0.02 : 0) - down * 0.035 + up * 0.01;
    const legSlot = sp.shorts ? 'skin' : 'dark';
    // Long hair behind the shoulders, the hood behind the neck.
    if (sp.hair === 'long') rrect(-headR * 1.05, shY - 0.12, headR * 1.05, headY, 0.05, shade('dark', -0.1, headY, 0.1, shY - 0.1, 0.8, 0.5));
    if (sp.hood) ellipse(0, shY + 0.02, sw * 0.7, 0.08, shade('shirt', -0.2, shY + 0.1, 0.2, shY - 0.06, 0.8, 0.55));
    // Legs.
    if (standing) {
      for (const sx of [-1, 1]) {
        limb(sx * 0.085 * k, hipY - 0.02, sx * 0.095 * k, 0.12 * k, 0.12 * k, shade(sp.shorts ? 'dark' : legSlot, -0.1, hipY, 0.1, 0, 0.75, 0.5));
        if (sp.shorts) limb(sx * 0.093 * k, hipY * 0.55, sx * 0.095 * k, 0.1 * k, 0.085 * k, shade('skin', -0.1, hipY * 0.5, 0.1, 0, 0.9, 0.65));
        ellipse(sx * 0.1 * k, 0.04, 0.06 * k, 0.04, col('dark', 0.25));
      }
    } else {
      // Seated: the thighs come toward you, so all that shows of them is the knees, end on, a little
      // apart, their tops catching the sky; under them the shins, short and in the knees' own shade,
      // angled in or out, the feet back under the seat. (A straight leg to the floor read as standing.)
      const spread = 0.115 + (variant % 3) * 0.012;
      for (const sx of [-1, 1]) {
        limb(sx * spread * k, hipY - 0.08, sx * (spread - 0.02 + (variant % 2) * 0.035) * k, 0.1, 0.082 * k, shade(legSlot, -0.1, hipY, 0.1, 0, 0.55, 0.32));
        ellipse(sx * (spread - 0.01 + (variant % 2) * 0.035) * k, 0.06, 0.052 * k, 0.032, col('dark', 0.16));
      }
      for (const sx of [-1, 1]) {
        const kx = sx * spread * k, kr = 0.088 * k;
        ellipse(kx, hipY - 0.055, kr, 0.07, shade('dark', kx - kr, hipY + 0.02, kx + kr, hipY - 0.12, 0.95, 0.6));
        dim(ellPath(kx, hipY - 0.055, kr, 0.07), [[hipY - 0.0, 1], [hipY - 0.04, 0.85], [hipY - 0.125, 0.45]], 'dark');
      }
    }
    // Torso: a person's outline, not a box: the neck's base, the slope of the shoulders down to a
    // rounded shoulder point, the chest to a narrower waist (wider with a belly, a little hip on a
    // woman). The outline is what reads from a fielder's spot 15-20 m off, where a fan is 40-60 px.
    const hip = waist + (sp.female ? 0.02 : 0);
    const torso = [[-hip, hipY - 0.03], [-waist * 0.99, hipY + 0.12], [-sw * 0.94, shY - 0.16], [-sw, shY - 0.075], [-sw * 0.97, shY - 0.03], [-sw * 0.88, shY + 0.0],
      [-sw * 0.62, shY + 0.03], [-0.065 * k, shY + 0.06]];
    const torsoPts = torso.concat(torso.slice().reverse().map(([x, y]) => [-x, y]));
    poly(torsoPts, shade('shirt', -sw, shY, sw, hipY - 0.05, 1, 0.62));
    // Lit from above: the tops of the shoulders catch the sky, the chest falls off below them and the
    // stomach and lap are in the shade of the body (and, seated, of the row in front).
    const torsoPath = () => { g.beginPath(); torsoPts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.closePath(); };
    dim(torsoPath, [[shY + 0.06, 1], [shY - 0.08, 1], [shY - 0.22, 0.88], [hipY + 0.08, 0.7], [hipY - 0.04, 0.58]], 'shirt');
    if (sp.stripes && !outline) {                        // a striped top (the accent: pale or dark bands)
      g.save(); g.beginPath(); torsoPts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.closePath(); g.clip();
      for (let y = hipY; y < shY + 0.06; y += 0.075) poly([[-sw, y], [sw, y], [sw, y + 0.032], [-sw, y + 0.032]], shade('accent', -sw, y + 0.03, sw, y, 0.95, 0.7));
      g.restore();
    }
    if (sp.print && !outline) ellipse(0, shY - 0.14, 0.055, 0.045, shade('accent', -0.06, shY - 0.1, 0.06, shY - 0.18, 0.95, 0.7));   // a print on the chest
    if (sp.jersey) {
      // Team kit: contrasting shoulder panels (raglan), a V collar and a side panel each side, as replica
      // shirts are cut; no band round the middle (it read as a costume).
      for (const sx of [-1, 1]) {
        poly([[sx * sw * 0.97, shY - 0.03], [sx * sw * 0.88, shY + 0.0], [sx * sw * 0.62, shY + 0.03], [sx * 0.09, shY + 0.055], [sx * sw * 0.7, shY - 0.03], [sx * sw * 0.96, shY - 0.09]],
          shade('accent', sx < 0 ? -sw : 0, shY, sx < 0 ? 0 : sw, shY - 0.06, sx < 0 ? 0.95 : 0.85, sx < 0 ? 0.75 : 0.65));
        poly([[sx * sw * 0.94, shY - 0.16], [sx * sw * 0.82, shY - 0.16], [sx * waist * 0.86, hipY - 0.03], [sx * hip, hipY - 0.03]], shade('accent', sx * waist, shY, sx * sw, hipY, 0.8, 0.55));
      }
      if (!outline) poly([[-0.075, shY + 0.055], [0, shY - 0.07], [0.075, shY + 0.055], [0.045, shY + 0.055], [0, shY - 0.025], [-0.045, shY + 0.055]], col('accent', 0.85));
    }
    if (sp.collar) poly([[-0.06, shY + 0.03], [0.06, shY + 0.03], [0, shY - 0.07]], col('skin', 0.95));
    if (sp.scarf) { rrect(-0.08, shY - 0.02, 0.08, shY + 0.05, 0.03, shade('accent', -0.08, shY, 0.08, shY, 1, 0.7)); rrect(0.02, shY - 0.3, 0.09, shY, 0.02, shade('accent', 0, shY, 0.1, shY - 0.3, 0.95, 0.6)); }
    // Arms: [elbow, hand] relative to each shoulder, x outward.
    const S = (sx) => [sx * (sw - 0.035), shY - 0.05];
    const arms = {
      [P.SIT]: [[0.03, -0.28], [-0.08 - sw * 0.2, -0.46]],
      [P.SIT2]: lean ? [[-0.01, -0.36], [-sw + 0.05, -0.12]] : drink ? null : [[0.025, -0.27], [-sw - 0.09, -0.2]],
      [P.CLAPA]: [[0.07, -0.25], [-sw + 0.08, -0.13]],
      [P.CLAPB]: [[0.06, -0.26], [-sw + 0.01, -0.12]],
      [P.HEAD]: [[0.14, 0.12], [-sw + 0.08, headY - shY + headR * 0.7]],
      [P.STAND]: variant % 2 ? [[0.035, -0.29], [0.015, -0.55]] : [[0.05, -0.27], [-0.02, -0.46]],
      [P.UP]: [[0.12, 0.24], [0.19, 0.5]],
      [P.CLAPS]: [[0.13, -0.18], [-sw + 0.01, -0.06]],
      [P.TALK]: [[0.03, -0.28], [-0.08 - sw * 0.2, -0.46]],
      [P.PHONE]: [[0.04, -0.27], [-sw + 0.05, -0.33]],
      [P.LOOK]: [[0.03, -0.28], [-0.06 - sw * 0.25, -0.45]],
      [P.FOLD]: [[0.05, -0.22], [-sw * 1.75, -0.16]],
    }[pose];
    const forearm = sp.sleeve === 'long' ? 'shirt' : 'skin';
    const drawArm = (sx, el, ha, cup) => {
      const [x0, y0] = S(sx);
      const ex = x0 + sx * el[0] * k, ey = y0 + el[1] * k, hx = x0 + sx * ha[0] * k, hy = y0 + ha[1] * k;
      // (a darker contour first, a little wider: a sleeve the shirt's own colour has an edge against
      // the body, so the arm reads as an arm, not as more torso)
      if (!outline) { limb(x0, y0, ex, ey, 0.104 * k, col('shirt', 0.42)); limb(ex, ey, hx, hy, 0.086 * k, col(forearm, 0.42)); }
      limb(x0, y0, ex, ey, 0.088 * k, shade('shirt', x0 - 0.05, y0, x0 + 0.05, ey, 0.92, 0.6));
      limb(ex, ey, hx, hy, 0.072 * k, shade(forearm, ex - 0.05, ey, ex + 0.05, hy, 0.95, 0.65));
      ellipse(hx, hy, 0.042 * k, 0.045 * k, shade('skin', hx - 0.04, hy + 0.04, hx + 0.04, hy - 0.04, 1, 0.7));
      if (cup) rrect(hx - 0.03, hy - 0.02, hx + 0.035, hy + 0.09, 0.01, shade('accent', hx - 0.03, hy, hx + 0.03, hy, 1, 0.7));
    };
    // A few more silhouettes than arms in laps: two seated builds raise a drink (a toast to the shot),
    // standing ones now and then hold a cup up or a phone out at arm's length.
    const toast = pose === P.SIT && (variant === 3 || variant === 13), cupUp = pose === P.STAND && variant % 4 === 3, film = pose === P.UP && variant % 4 === 1;
    if (drink) { drawArm(-1, [0.03, -0.28], [-0.08 - sw * 0.2, -0.46]); drawArm(1, [0.06, -0.25], [-0.1, 0.02], true); }
    else if (toast) { drawArm(-1, arms[0], arms[1]); drawArm(1, [0.13, 0.08], [0.1, 0.33], true); }
    else if (cupUp) { drawArm(-1, arms[0], arms[1]); drawArm(1, [0.1, -0.2], [-0.02, 0.03], true); }
    else if (film) {
      drawArm(-1, [0.06, -0.27], [-0.02, -0.46]); drawArm(1, [0.14, 0.2], [0.12, 0.47]);
      const [x0, y0] = S(1), px = x0 + 0.12 * k, py = y0 + 0.47 * k;
      rrect(px - 0.04, py + 0.02, px + 0.04, py + 0.15, 0.012, col('dark', outline ? 0 : 0.12));   // the phone, back on
    }
    else if (pose === P.TALK) { drawArm(1, arms[0], arms[1]); drawArm(-1, [0.11, -0.2], [0.03, -0.02]); }     // a hand up, making a point
    else if (pose === P.FOLD) { drawArm(-1, arms[0], arms[1]); drawArm(1, [0.05, -0.2], [-sw * 1.75, -0.12]); }
    else for (const sx of [-1, 1]) drawArm(sx, arms[0], arms[1]);
    if (pose === P.PHONE) rrect(-0.045, shY - 0.36, 0.045, shY - 0.26, 0.01, col('dark', outline ? 0 : 0.14));     // the phone, held in the lap
    // The shade under the chin on the shirt.
    if (!outline) ellipse(0, shY - 0.005, 0.075 * k, 0.035, col('shirt', 0.42));
    // Neck, head, face.
    rrect(-0.045 * k, shY - 0.01, 0.045 * k, shY + 0.09 * k, 0.02, col('skin', 0.72));
    if (sp.hair === 'afro') ellipse(0, headY + headR * 0.25, headR * 1.38, headR * 1.25, shade('dark', -0.1, headY + 0.1, 0.1, headY - 0.05, 0.85, 0.5));
    if (sp.hair === 'pigtails') for (const sx of [-1, 1]) ellipse(sx * headR * 1.25, headY - headR * 0.1, headR * 0.38, headR * 0.5, col('dark', 0.7));
    // Ears (they break the head's oval into a head's outline), then the head: a little narrower at the jaw.
    if (!down) for (const sx of [-1, 1]) ellipse(sx * headR * (0.84 - 0.25 * Math.abs(turn)) - turn * headR * 0.1, headY - headR * 0.08, headR * 0.17, headR * 0.27, col('skin', sx < 0 ? 0.85 : 0.62));
    ellipse(0, headY, headR * 0.86, headR, shade('skin', -headR, headY + headR, headR, headY - headR, 1, 0.62));
    if (!outline) ellipse(0, headY - headR * 0.62, headR * 0.55, headR * 0.36, shade('skin', -headR, headY - headR * 0.4, headR, headY - headR, 0.9, 0.58));
    // The face lit from above: a lit brow, the eyes' band in the brow's shade, the lower face falling off
    // to a dark jaw line over the neck.
    dim(ellPath(0, headY, headR * 0.86, headR), [[headY + headR, 1], [headY + headR * 0.2, 1], [headY - headR * 0.1, 0.84], [headY - headR * 0.3, 0.95], [headY - headR * 0.75, 0.8], [headY - headR, 0.62]], 'skin');
    // The brim's shadow on the face (a sun hat's over the whole upper face, a cap's over the eyes).
    const brim = { cap: 0.3, flat: 0.4, sunhat: 0.38, bucket: 0.15 }[sp.hat];
    if (brim != null) {
      const drop = sp.hat === 'sunhat' ? 0.75 : sp.hat === 'bucket' ? 0.55 : 0.45;
      g.save(); g.beginPath(); g.ellipse(X(0), Y(headY), headR * 0.86 * PPM, headR * PPM, 0, 0, Math.PI * 2); g.clip();
      dim(() => { g.beginPath(); g.rect(ox, Y(headY + headR * brim), CW, drop * headR * PPM); }, sp.hat === 'sunhat' ? 0.62 : 0.68, 'skin');
      g.restore();
    }
    const fx = -turn * headR * 0.36, fy = (up * 0.18 - down * 0.3) * headR, fw = 1 - 0.4 * Math.abs(turn);
    if (!outline) {
      ellipse(fx, headY - headR * 0.25 + fy, headR * 0.16, headR * 0.3, col('skin', 0.74));                       // the nose's shade
      if (!down || sp.glasses) ellipse(fx, headY - headR * 0.05 + fy, headR * 0.58 * fw, headR * 0.11, col('skin', sp.glasses ? 0.18 : 0.7));   // eyes / sunglasses
      ellipse(fx, headY - headR * 0.58 + fy * 0.6, headR * 0.26 * fw, headR * 0.055, col('skin', 0.6));         // mouth
    }
    // Hair.
    const hairS = shade('dark', -headR, headY + headR, headR, headY, 0.95, 0.55);
    if (sp.hair === 'short' || sp.hair === 'bob' || sp.hair === 'long' || sp.hair === 'bun' || sp.hair === 'pigtails') {
      ellipse(0, headY + headR * 0.35, headR * 0.92, headR * 0.7, hairS, Math.PI, Math.PI * 2);
      if (sp.hair === 'bob' || sp.hair === 'long') for (const sx of [-1, 1]) rrect(sx > 0 ? headR * 0.55 : -headR * 0.95, headY - headR * (sp.hair === 'long' ? 1.1 : 0.6), sx > 0 ? headR * 0.95 : -headR * 0.55, headY + headR * 0.4, 0.02, hairS);
      if (sp.hair === 'bun') ellipse(0, headY + headR * 1.05, headR * 0.42, headR * 0.34, hairS);
      // the hair comes down the sides to the ears (a face framed, not an oval with a cap on it)
      if (!turn && !down && sp.hair !== 'bob' && sp.hair !== 'long') for (const sx of [-1, 1]) ellipse(sx * headR * 0.74, headY + headR * 0.22, headR * 0.17, headR * 0.36, hairS);
    }
    if (sp.hair === 'afro') ellipse(0, headY + headR * 0.55, headR * 1.15, headR * 0.6, hairS, Math.PI, Math.PI * 2);
    if (sp.hair !== 'bald' && turn) ellipse(turn * headR * 0.5, headY + headR * 0.12, headR * 0.5, headR * 0.82, hairS);     // the back of the head
    if (sp.hair !== 'bald' && down) ellipse(0, headY + headR * 0.3, headR * 0.9, headR * 0.62, hairS);                        // the crown, seen from above
    if (sp.hair === 'bald' && !outline) ellipse(-headR * 0.25, headY + headR * 0.55, headR * 0.35, headR * 0.2, col('skin', 1));
    // Headwear (accent).
    const hatS = shade('accent', -headR, headY + headR, headR, headY, 1, 0.65);
    if (sp.hat === 'cap') { ellipse(0, headY + headR * 0.38, headR * 0.96, headR * 0.72, hatS, Math.PI, Math.PI * 2); ellipse(0, headY + headR * 0.32, headR * 1.08, headR * 0.16, col('accent', 0.55)); }
    if (sp.hat === 'flat') { ellipse(0, headY + headR * 0.45, headR * 1.0, headR * 0.5, hatS, Math.PI, Math.PI * 2); ellipse(0, headY + headR * 0.42, headR * 1.08, headR * 0.12, col('accent', 0.5)); }
    if (sp.hat === 'sunhat') { ellipse(0, headY + headR * 0.4, headR * 1.85, headR * 0.3, col('accent', outline ? 0 : 0.8)); ellipse(0, headY + headR * 0.45, headR * 0.85, headR * 0.75, hatS, Math.PI, Math.PI * 2); }
    if (sp.hat === 'bucket') { poly([[-headR * 1.35, headY + headR * 0.15], [-headR * 0.75, headY + headR * 1.05], [headR * 0.75, headY + headR * 1.05], [headR * 1.35, headY + headR * 0.15]], hatS); }
  }

  function special(row) {
    base = 0;
    if (row === SPECIAL.FLAG_A || row === SPECIAL.FLAG_B) {
      // A hand-held flag: the pole up the left edge, the cloth at the top.
      if (!outline) {
        limb(-0.37, 0.12, -0.37, 1.66, 0.035, col('dark', 0.55));
        const x0 = -0.36, x1 = 0.4, y0 = 1.1, y1 = 1.64;
        for (let i = 0; i < 6; i++) {                        // folds: shading stripes along the cloth
          const a = x0 + ((x1 - x0) * i) / 6, b = x0 + ((x1 - x0) * (i + 1)) / 6, s = i % 2 ? 0.78 : 1;
          if (row === SPECIAL.FLAG_A) {
            poly([[a, y0], [b, y0], [b, y0 + 0.18], [a, y0 + 0.18]], col('shirt', s));
            poly([[a, y0 + 0.18], [b, y0 + 0.18], [b, y0 + 0.36], [a, y0 + 0.36]], col('accent', s));
            poly([[a, y0 + 0.36], [b, y0 + 0.36], [b, y1], [a, y1]], col('shirt', s));
          } else {
            const f = (x) => y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
            poly([[a, y0], [b, y0], [b, f(b)], [a, f(a)]], col('shirt', s));
            poly([[a, f(a)], [b, f(b)], [b, y1], [a, y1]], col('accent', s));
          }
        }
        if (row === SPECIAL.FLAG_B) ellipse(0.02, (y0 + y1) / 2, 0.09, 0.09, col('skin', 0.95));
      }
      return;
    }
    if (row === SPECIAL.POLE_A || row === SPECIAL.POLE_B) {
      // Cloth only, filling the cell (the card is stretched to flag shape).
      if (outline) return;
      const x0 = -0.425, x1 = 0.425, y0 = 0, y1 = 1.7;
      for (let i = 0; i < 8; i++) {
        const a = x0 + ((x1 - x0) * i) / 8, b = x0 + ((x1 - x0) * (i + 1)) / 8, s = 0.75 + 0.25 * Math.abs(Math.sin(i * 1.3));
        if (row === SPECIAL.POLE_A) {
          poly([[a, y0], [b, y0], [b, 0.57], [a, 0.57]], col('shirt', s));
          poly([[a, 0.57], [b, 0.57], [b, 1.13], [a, 1.13]], col('skin', s));
          poly([[a, 1.13], [b, 1.13], [b, y1], [a, y1]], col('accent', s));
        } else {
          poly([[a, y0], [b, y0], [b, y1], [a, y1]], col('shirt', s));
          if (i < 3) poly([[a, y0], [b, y0], [b, y1], [a, y1]], col('accent', s));
        }
      }
      if (row === SPECIAL.POLE_B) ellipse(0.1, 0.85, 0.16, 0.32, col('skin', 0.95));
      return;
    }
    if (row === SPECIAL.PHOTO) {
      // A photographer crouched on a stool behind a long lens.
      const sp = { sw: 0.2, sleeve: 'long' };
      ellipse(0, 0.32, 0.16, 0.1, col('dark', 0.35));
      poly([[-0.2, 0.86], [0.2, 0.86], [0.16, 0.4], [-0.16, 0.4]], shade('shirt', -0.2, 0.86, 0.2, 0.4));
      limb(-0.18, 0.84, -0.12, 0.62, 0.08, shade('shirt', -0.2, 0.8, 0, 0.6));
      limb(0.18, 0.84, 0.1, 0.66, 0.08, shade('shirt', 0, 0.8, 0.2, 0.6));
      ellipse(0, 1.01, 0.088, 0.1, shade('skin', -0.09, 1.1, 0.09, 0.9));
      ellipse(0, 1.07, 0.09, 0.06, col('dark', 0.7), Math.PI, Math.PI * 2);
      rrect(-0.09, 0.84, 0.09, 0.98, 0.02, col('dark', 0.3));                 // camera body
      ellipse(0, 0.9, 0.075, 0.075, shade('accent', -0.07, 0.97, 0.07, 0.83, 1, 0.6));   // the lens, end-on
      if (!outline) ellipse(0, 0.9, 0.04, 0.04, col('dark', 0.15));
      void sp;
      return;
    }
    if (row === SPECIAL.PHONE) {
      // A fan up on their feet with a phone held high to film the moment (anyone's colours).
      base = -CARD.stand;
      for (const sx of [-1, 1]) limb(sx * 0.085, 0.9, sx * 0.095, 0.12, 0.12, shade('dark', -0.1, 0.9, 0.1, 0, 0.75, 0.5));
      poly([[-0.2, 1.43], [0.2, 1.43], [0.17, 0.9], [-0.17, 0.9]], shade('shirt', -0.2, 1.43, 0.2, 0.9, 1, 0.62));
      for (const sx of [-1, 1]) {
        limb(sx * 0.18, 1.4, sx * 0.17, 1.62, 0.085, shade('shirt', -0.2, 1.6, 0.2, 1.4, 0.9, 0.6));
        limb(sx * 0.17, 1.62, sx * 0.045, 1.8, 0.07, shade('skin', -0.2, 1.8, 0.2, 1.6, 0.95, 0.65));
      }
      rrect(-0.04, 1.42, 0.04, 1.5, 0.02, col('skin', 0.72));
      ellipse(0, 1.6, 0.088, 0.102, shade('skin', -0.09, 1.7, 0.09, 1.5, 1, 0.66));
      ellipse(0, 1.64, 0.082, 0.07, shade('dark', -0.09, 1.7, 0.09, 1.6, 0.95, 0.55), Math.PI, Math.PI * 2);
      rrect(-0.05, 1.74, 0.05, 1.88, 0.012, col('dark', outline ? 0 : 0.12));      // the phone, back on
      if (!outline) rrect(-0.032, 1.84, -0.012, 1.865, 0.004, col('dark', 0.45));   // its lens
      return;
    }
    if (row >= SPECIAL.BANNER) {
      // Home-made banners and cards held up over the heads (rows 7-11: five designs, each drawn in its
      // own card's metres, BANNERS[b] the card's half width and height, so the shader's card shows it
      // unstretched). Slots: dark the sticks, skin the sheet, shirt the lettering, accent the trim.
      if (outline) return;
      const b = row - SPECIAL.BANNER, [bw, bh] = BANNERS[b];
      const cX = (x) => ox + CW / 2 + (x / bw) * (CW / 2), cY = (y) => oy + CH - (y / bh) * CH;
      const box = (x0, y0, x1, y1, style) => { g.fillStyle = style; g.fillRect(cX(x0), cY(y1), cX(x1) - cX(x0), cY(y0) - cY(y1)); };
      const stick = (x, y0, y1) => box(x - 0.016, y0, x + 0.016, y1, col('dark', 0.55));
      const text = (str, x, y, size, maxW, style, font = '900') => {
        g.save(); g.translate(cX(x), cY(y)); g.scale(((CW / 2) / bw) * size / 100, (CH / bh) * size / 100);
        g.font = `${font} 100px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = style;
        g.fillText(str, 0, 0, (maxW / size) * 100); g.restore();
      };
      const sheet = (x0, y0, x1, y1, sag) => {           // a sheet, sagging a little between its sticks, with folds
        g.beginPath(); g.moveTo(cX(x0), cY(y1)); g.quadraticCurveTo(cX(0), cY(y1 - sag), cX(x1), cY(y1));
        g.lineTo(cX(x1), cY(y0)); g.quadraticCurveTo(cX(0), cY(y0 - sag), cX(x0), cY(y0)); g.closePath();
        const gr = g.createLinearGradient(cX(x0), 0, cX(x1), 0);
        for (let i = 0; i <= 6; i++) gr.addColorStop(i / 6, col('skin', i % 2 ? 0.84 : 1));
        g.fillStyle = gr; g.fill();
      };
      if (b === 0) {                                     // a long sheet on two poles: two lines of lettering
        for (const sx of [-1, 1]) stick(sx * 0.7, 0, 1.0);
        sheet(-0.7, 0.4, 0.7, 0.98, 0.04);
        box(-0.68, 0.93, 0.68, 0.96, col('accent', 0.9)); box(-0.68, 0.43, 0.68, 0.46, col('accent', 0.9));
        text('BRING ON', 0, 0.8, 0.19, 1.25, col('shirt', 0.95)); text('THE SIXES', 0, 0.58, 0.21, 1.3, col('shirt', 0.95));
      } else if (b === 1 || b === 2) {                   // the 4 and 6 cards fans wave at a boundary
        box(-0.27, 0.2, 0.27, 0.78, col('skin', 1)); box(-0.27, 0.2, 0.27, 0.26, col('skin', 0.82));
        text(b === 1 ? '6' : '4', 0.0, 0.52, 0.5, 0.5, col('shirt', 0.95));
        box(-0.05, 0.0, 0.05, 0.21, col('dark', 0.5));    // the handle
      } else if (b === 3) {                              // a placard on one stick: a heart and a line
        stick(0, 0, 0.6);
        box(-0.4, 0.42, 0.4, 0.92, col('skin', 1));
        g.save(); g.translate(cX(-0.25), cY(0.7)); g.scale(((CW / 2) / bw) * 0.0021, (CH / bh) * 0.0021);
        g.beginPath(); g.moveTo(0, 30); g.bezierCurveTo(-60, -10, -30, -55, 0, -25); g.bezierCurveTo(30, -55, 60, -10, 0, 30); g.fillStyle = col('accent', 0.95); g.fill(); g.restore();
        text('HI MUM', 0.1, 0.72, 0.17, 0.55, col('shirt', 0.95)); text('& DAD!', 0.0, 0.52, 0.14, 0.62, col('shirt', 0.85));
      } else {                                           // a painted bedsheet, slanting lettering
        for (const sx of [-1, 1]) stick(sx * 0.8, 0, 1.1);
        sheet(-0.8, 0.35, 0.8, 1.08, 0.06);
        text('HOWZAT?!', 0, 0.82, 0.27, 1.45, col('shirt', 0.92), 'italic 900');
        text('ALL DAY!', 0, 0.53, 0.15, 1.2, col('accent', 0.9), '900');
      }
      return;
    }
    if (row === SPECIAL.STEWARD) {
      // A steward facing the crowd: you see a hi-vis back.
      base = -CARD.stand;
      for (const sx of [-1, 1]) limb(sx * 0.09, 0.9, sx * 0.095, 0.12, 0.12, shade('dark', -0.1, 0.9, 0.1, 0, 0.6, 0.4));
      poly([[-0.21, 1.42], [0.21, 1.42], [0.17, 0.9], [-0.17, 0.9]], shade('accent', -0.21, 1.42, 0.21, 0.9, 1, 0.75));
      if (!outline) rrect(-0.17, 1.12, 0.17, 1.16, 0.005, col('skin', 0.95));       // reflective band
      for (const sx of [-1, 1]) limb(sx * 0.2, 1.4, sx * 0.23, 0.98, 0.08, shade('shirt', -0.2, 1.4, 0.2, 1.0, 0.7, 0.5));
      rrect(-0.04, 1.42, 0.04, 1.5, 0.02, col('skin', 0.6));
      ellipse(0, 1.6, 0.088, 0.1, shade('dark', -0.09, 1.7, 0.09, 1.5, 0.7, 0.45));
    }
  }

  for (let pass = 0; pass < 2; pass++) {
    outline = pass === 0;
    for (let row = 0; row < ROWS; row++) for (let colI = 0; colI < COLS; colI++) {
      ox = colI * CW; oy = row * CH;
      g.save(); g.beginPath(); g.rect(ox + 1, oy + 1, CW - 2, CH - 2); g.clip();    // keep a clear border: no bleeding between cells
      if (colI < NPEOPLE) person(PEOPLE[colI], row, colI); else special(row);
      g.restore();
    }
  }
  // Uploaded premultiplied (as the canvas holds it: no read-back, and the
  // mips average only what is there); the shader divides it out.
  // Each body type's mean (seated, the usual pose far off): per colour slot, its share of the figure
  // times its mean form shading, so a far fan's flat colour is the average of what he is made of.
  const mean = new Float32Array(64), px = g.getImageData(0, 0, CW * COLS, CH).data;
  for (let b = 0; b < COLS; b++) {
    const w = [0, 0, 0, 0];
    let tot = 0;
    for (let y = 0; y < CH; y++) for (let x = b * CW; x < (b + 1) * CW; x++) {
      const i = (y * CW * COLS + x) * 4, a = px[i + 3] / 255;
      if (a < 0.02) continue;
      w[(px[i + 1] > 127 ? 1 : 0) + (px[i + 2] > 127 ? 2 : 0)] += a * (px[i] / 255);
      tot += a;
    }
    for (let k = 0; k < 4; k++) mean[b * 4 + k] = tot ? w[k] / tot : 0.25;
  }
  const t = new THREE.CanvasTexture(c);
  flipAreas(t, BANNERS.map((_, b) => [NPEOPLE * CW, (SPECIAL.BANNER + b) * CH, CW, CH]));     // (what is written on them, in a left-hander's game: mirror.js)
  t.userData.mean = mean;
  t.premultiplyAlpha = true;
  t.flipY = false;                                 // cell rows counted from the top, as drawn
  t.colorSpace = THREE.NoColorSpace;               // a data mask, not colours
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 2;
  return t;
}

// ------------------------------------------------------------------ shader
const VERT = /* glsl */`
  #include <common>
  #include <fog_pars_vertex>
  uniform float uTime, uCheer, uWave, uWaveOn;
  uniform float uAnim;    // 0: no idle life or sway (quality.js, a low level); they still react to play
  uniform float uOcc;     // share of the fans in today (setOccupancy: 1 a match, ~0.1 a training day in the nets)
  uniform vec4 uEvt;      // start time, origin angle, spread (rad/s), duration
  uniform vec4 uMode;     // home, away, neutral: mode + share joining in (fraction); w: unused
  uniform vec2 uHeat;     // how worked up the ground is: level at a time (react() raises it), decaying
  uniform vec2 uWind;     // flag direction (xz, unit)
  uniform vec4 uMeanW[16];   // per atlas column: the mean share x shading of each colour slot
  uniform vec3 uSunDir;   // toward the sun (world)
  uniform float uHouse;   // what is left of the stands' light (nightShow.js)
  attribute vec4 aFace;   // facing (xz, toward the pitch), card scale, angle round the ground
  attribute vec4 aInfo;   // body type, team, kind, rnd           (bytes)
  attribute vec4 aLight;  // baked light (rgb / 1.6), rnd2        (bytes)
  attribute vec4 aC0; attribute vec4 aC1; attribute vec4 aC2; attribute vec4 aC3;   // dark, shirt, skin, accent (sRGB) + in alpha: sun seen, idle, phase, open front
  varying vec2 vUv; varying vec3 vC0; varying vec3 vC1; varying vec3 vC2; varying vec3 vC3; varying vec3 vLight; varying float vCy; varying vec3 vMean;
  varying vec4 vSide;     // the sun across the card (right, facing, up); w: card x
  varying vec3 vSun;      // the sun's light on this fan (its colour x how much of it reaches the seat)
  uniform vec3 uSunCol;
  float h1(float n) { return fract(sin(n) * 43758.5453); }
  void main() {
    int corner = gl_VertexID & 3;
    float cx = float(corner & 1) * 2.0 - 1.0, cy = float(corner >> 1);
    float body = floor(aInfo.x * 255.0 + 0.5), team = floor(aInfo.y * 255.0 + 0.5), kind = floor(aInfo.z * 255.0 + 0.5);
    float rnd = aInfo.w, rnd2 = aLight.w, idle = floor(aC1.a * 255.0 + 0.5), ph = aC2.a * 6.2832;
    float stander = mod(idle, 2.0), idlePose = floor(idle / 2.0);
    float scale = aFace.z, ang = aFace.w;
    float t = uTime;
    // Not in today: a fan (and his flag, which shares his rnd) is dropped; stewards, photographers and
    // pole flags stay. (On top of the governor's density, which draws whole quarters.)
    if (kind < 1.5 && rnd >= uOcc) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vUv = vec2(0.0); vC0 = vec3(0.0); vC1 = vC0; vC2 = vC0; vC3 = vC0; vLight = vC0; vMean = vC0; vCy = 1.0; vSide = vec4(0.0); return; }
    float quiet = step(0.5, uOcc);    // a sparse crowd neither rises with the ball nor does the wave

    // ---- what this fan is doing
    float pose = stander > 0.5 ? 5.0 : idlePose, lift = 0.0, flagUp = 0.0, fwd = 0.0;
    float h3 = h1(rnd * 51.3 + rnd2 * 7.7);         // (a third per-fan number: rhythm, keenness)
    float clap = step(0.5, fract(t * (2.9 + 0.8 * h3) + ph));
    // How worked up the ground is (a big hit, a wicket, a run of near things; it settles over a couple
    // of minutes): the more, the more fans stay on their feet between balls, each getting up and later
    // sitting down at their own point, and the keen ones sit forward.
    float heat = uHeat.x * exp((uHeat.y - t) / 120.0) * quiet;
    if (pose < 4.5 && h3 < heat * 0.3) pose = 5.0;
    if (h3 > 1.0 - heat * 0.4) fwd = 1.0;
    if (uAnim > 0.5) {
    // Between balls, a seated fan's slower life (own period, 40-100 s): for a while turned to talk to
    // the next seat, head down over a phone, looking round at the big screen, or arms folded.
    if (pose < 1.5) {
      float per2 = 40.0 + rnd2 * 60.0, cyc2 = t / per2 + rnd * 7.0, a2 = h1(floor(cyc2) * 7.31 + rnd2 * 19.7);
      if (fract(cyc2) < 0.6) pose = a2 < 0.24 ? 9.0 : a2 < 0.34 ? 10.0 : a2 < 0.42 ? 11.0 : a2 < 0.55 ? 12.0 : pose;
    }
    // Idle life: now and then (own period) stand up, clap, change position, wave.
    float per = 15.0 + rnd * 28.0, cyc = t / per + rnd2 * 9.0, ci = floor(cyc);
    float act = h1(ci * 12.9898 + rnd * 78.233);
    if (fract(cyc) < 0.06 + 0.07 * act) {
      if (act < 0.2) pose = 5.0;
      else if (act < 0.45) pose = pose > 4.5 && pose < 8.5 ? 7.0 - 2.0 * clap : 2.0 + clap;
      else if (act < 0.72) pose = pose > 4.5 && pose < 8.5 ? 5.0 : 1.0 - idlePose;
      else if (act < 0.8) { pose = 6.0; flagUp = 1.0; }
      else if (act < 0.86) flagUp = 1.0;
      else if (act < 0.89 && rnd2 < 0.35) pose = 8.0;          // a photo of the ground
    }
    }
    // The event: each team its own mode; it reaches you after travelling round from where it started.
    float m = team < 0.5 ? uMode.z : (team < 1.5 ? uMode.x : uMode.y);
    float mode = floor(m), share = fract(m) * 1.02;
    float da = abs(mod(ang - uEvt.y + PI, PI2) - PI);
    // Each in their own time: a group of friends (the seat's bearing) together, each a little apart,
    // the keen ones first; up to ~1.5 s behind the front as it travels round the ground.
    float grp = h1(floor(ang * 38.2) * 3.17 + team * 1.9);
    float te = t - uEvt.x - da / max(uEvt.z, 0.05) - mix(grp, rnd2, 0.5) * (0.25 + 1.25 * h3);
    float on = step(0.0, te) * step(te, uEvt.w * (0.55 + 0.45 * rnd)) * step(rnd, share);
    if (on > 0.5) {
      float jf = fract(te * (1.35 + 0.8 * h3) + ph);     // his own jumping rhythm, from when he got up
      if (mode == 1.0) pose = pose > 4.5 && pose < 8.5 ? 7.0 - 2.0 * clap : 2.0 + clap;
      else if (mode == 2.0) {
        // A few jumps (more for some), then on their feet: arms up, or clapping.
        float jumps = 1.0 - smoothstep(1.0 + 2.2 * rnd, 1.6 + 3.0 * rnd, te);
        pose = jumps > 0.5 ? (jf < 0.75 ? 6.0 : 7.0) : (h3 < 0.55 ? 7.0 - 2.0 * clap : 6.0);
        lift = 0.14 * max(0.0, sin(jf * PI2)) * (0.5 + rnd) * jumps; flagUp = 1.0;
        if (rnd2 < 0.09) { pose = 8.0; lift = 0.0; }
      }
      else if (mode == 3.0) pose = te < uEvt.w * 0.45 ? 4.0 : 0.0;
      else if (mode == 4.0) { pose = te < 1.6 ? 4.0 : pose; fwd = 1.0; }
      else if (mode == 5.0) { pose = rnd2 < 0.08 ? 8.0 : 7.0 - 2.0 * clap; flagUp = 1.0; }
      else if (mode == 6.0) { pose = h3 < 0.7 ? 5.0 : pose; fwd = 1.0; }
    }
    // The ground rising with a big hit, and the Mexican wave.
    if (team != 2.0 && rnd < uCheer * quiet * 1.15 - 0.08) { pose = 6.0 + step(0.8, fract(t * 1.9 + ph)); lift = uCheer * 0.15 * abs(sin(t * (5.0 + 2.0 * h3) + ph)); flagUp = 1.0; }
    float dw = mod(ang - uWave + PI, PI2) - PI;
    float wave = uWaveOn * quiet * exp(-dw * dw * 30.0);
    if (wave > 0.3) { pose = 6.0; lift = wave * 0.28; flagUp = 1.0; }
    float standing = step(4.5, pose) * step(pose, 8.5);

    // ---- the card: faces the pitch, turned part of the way toward the eye
    vec4 seat = modelMatrix * vec4(position, 1.0);
    vec2 n = aFace.xy;
    vec2 toEye = cameraPosition.xz - seat.xz;
    toEye /= max(length(toEye), 1e-3);
    vec2 n2 = normalize(n + toEye * max(dot(n, toEye), 0.0) * 0.8);
    vec3 right = vec3(n2.y, 0.0, -n2.x);
    float col = body, row = pose;
    if (pose > 7.5 && pose < 8.5) { col = 15.0; row = 6.0; }               // the phone held up (a standing card of its own)
    if (pose > 8.5) row = pose - 1.0;                                    // (the seated idle rows, 8-11)
    // The atlas is drawn lit from the upper left (the card's -right): a fan with the sun on his right
    // is drawn mirrored (by his seat's facing, so it never flips as you move), so his own shading
    // agrees with the sun; talkers turn to the seat beside them,
    // neighbours alternately, so pairs face each other.
    float sR = dot(right.xz, uSunDir.xz), sF = dot(n2, uSunDir.xz);
    float mir = kind < 0.5 ? (dot(vec2(n.y, -n.x), uSunDir.xz) > 0.0 ? -1.0 : 1.0) * (pose == 9.0 && mod(floor(ang * 180.0), 2.0) > 0.5 ? -1.0 : 1.0) : 1.0;
    vSide = vec4(sR, sF, uSunDir.y, kind < 0.5 ? cx : 0.0);
    // (standing, a fan rises out of the row in front's shade: the lap band slides down off the card, so
    // a section on its feet turns visibly lighter and more colourful from across the ground)
    // (and in a row with no seats in front, the first or the one behind a gangway, the band starts
    // lower: the lap is in the open, only the shins under it in the knees' shade)
    vCy = kind < 0.5 ? cy + standing * 0.3 + aC3.a * 0.25 : 1.0;
    vec3 p = seat.xyz;
    float sway = uAnim * (sin(t * 0.8 + ph) * 0.018 + sin(t * 2.3 + ph * 3.0) * 0.006);
    float far = smoothstep(45.0, 100.0, length(cameraPosition - seat.xyz));
    if (kind < 0.5) {
      // Each fan leans a little their own way (a few degrees off upright), and a seated one leans back
      // into the seat: the card's top sits ~20 cm behind its foot, so a stand seen close up has depth
      // within each figure in stereo, not only between the rows. (Standing: nearly upright.)
      // Builds: broad and slight (the card's width), and some sit lower in the seat. On the edge of
      // the seat for a near thing (fwd): the top of the card comes forward instead of back.
      float lean = (rnd2 - 0.5) * 0.14, back = mix(mix(0.2, -0.1, fwd), 0.06, standing);
      float build = 0.9 + 0.22 * h1(rnd2 * 91.7 + rnd * 3.3), slump = 1.0 - 0.07 * h1(rnd * 17.1 + rnd2 * 41.3) * (1.0 - standing);
      p += right * (cx * 0.425 * build * (1.0 + 0.12 * far) + sway + cy * lean) * scale;
      p.xz -= n2 * (cy * back * scale);
      p.y += (cy * 1.7 * slump + standing * 0.4) * scale + lift + 0.006 * sin(t * 1.3 + ph);
    } else if (kind < 1.5) {
      // A flag held up beside its owner: swings about the hands, the free corner flaps.
      col = 15.0; row = body < 1.5 ? body : body + 5.0;
      float banner = step(1.5, body), bt = body - 2.0;
      vec2 bs = bt < 0.5 ? vec2(${BANNERS[0]}) : bt < 2.5 ? vec2(${BANNERS[1]}) : bt < 3.5 ? vec2(${BANNERS[3]}) : vec2(${BANNERS[4]});
      float card = step(0.5, bt) * step(bt, 2.5);    // the 4 / 6 cards are waved, not held still
      // A banner stays up, held flat over the owner's head, bobbing a little; a flag swings about the hands.
      float sw = (sin(t * 2.4 + ph) * 0.5 + sin(t * 1.1 + ph * 2.0) * 0.25) * (1.0 - banner * (0.92 - 0.5 * card * flagUp));
      vec2 q = banner > 0.5 ? vec2(cx * bs.x, cy * bs.y + 0.35 + (0.03 + 0.06 * card * flagUp) * sin(t * (1.7 + 4.0 * card) + ph)) : vec2(cx * 0.425 + 0.37, cy * 1.7 - 0.45);
      q += vec2(0.0, (cx * 0.5 + 0.5) * cy * 0.09 * (1.0 - banner) * sin(t * 9.0 + ph));
      float c = cos(sw), s = sin(sw);
      q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
      p += (right * (q.x + 0.18 * (1.0 - banner)) + vec3(0.0, q.y + 1.05 + lift / max(scale, 0.1), 0.0)) * scale * max(flagUp, banner);
    } else if (kind < 2.5) {
      // A flag on a pole round the top of the stands: streams with the wind.
      col = 15.0; row = 4.0 + mod(body, 2.0);
      float u = cx * 0.5 + 0.5;
      vec3 along = vec3(uWind.x, 0.0, uWind.y), side = vec3(-uWind.y, 0.0, uWind.x);
      float fl = sin(t * 5.5 + ph - u * 2.5) * u;
      p += (along * u * 1.9 + side * fl * 0.25 + vec3(0.0, (cy - 1.0) * 1.15 + fl * 0.12, 0.0)) * scale;
      right = along;
    } else {
      col = 15.0; row = kind < 3.5 ? 2.0 : 3.0;
      p += right * cx * 0.425 * scale;
      p.y += (cy * 1.7 + (kind > 3.5 ? 0.4 : 0.0)) * scale;
    }
    vUv = vec2((col + 0.5 + cx * mir * 0.492) / 16.0, (row + 1.0 - cy * 0.996 - 0.002) / ${ROWS}.0);
    vC0 = pow(aC0.rgb, vec3(2.2)); vC1 = pow(aC1.rgb, vec3(2.2)); vC2 = pow(aC2.rgb, vec3(2.2)); vC3 = pow(aC3.rgb, vec3(2.2));
    vLight = aLight.rgb * (1.6 * uHouse);
    vSun = kind < 0.5 ? uSunCol * aC0.a : vec3(0.0);
    // The figure's mean colour (each slot's usual share of a figure, the form shading's mean): far off
    // the texels fade toward it (uFarContrast), the fan's own colour kept, the strokes inside him gone.
    vec4 mw = uMeanW[int(col)];     // (dark, shirt, skin, accent) shares x shading, the cell's column
    vMean = (vC0 * mw.x + vC1 * mw.y + vC2 * mw.z + vC3 * mw.w) * vLight;
    vec4 mvPosition = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const FRAG = /* glsl */`
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2D map;
  uniform float uFarContrast;   // the contrast left inside a far figure (1: all of it)
  varying vec2 vUv; varying vec3 vC0; varying vec3 vC1; varying vec3 vC2; varying vec3 vC3; varying vec3 vLight; varying float vCy; varying vec3 vMean;
  varying vec4 vSide; varying vec3 vSun;
  void main() {
    vec4 tx = texture2D(map, vUv);
    vec3 m = tx.rgb / max(tx.a, 0.004);
    float texels = max(fwidth(vUv.x) * 1024.0, fwidth(vUv.y) * 1024.0);
    // A fan is round, not a sheet: across the card the sun's share follows a cylinder's normal (the
    // figure ~0.27 m either side of its middle), so the side toward the sun is lit and the far side in
    // its own shade, against the flat card's share baked in vLight. Only where a fan is big enough to
    // show it (a few pixels wide, it would be detail the eye buffer cannot hold steady).
    float u = clamp(vSide.w * 1.6, -1.0, 1.0);
    float ln = max(0.78 * (u * vSide.x + sqrt(1.0 - u * u) * vSide.y) + 0.62 * vSide.z, 0.0);
    float lf = max(0.78 * vSide.y + 0.62 * vSide.z, 0.0);
    float nearK = 1.0 - smoothstep(2.0, 5.0, texels);
    vec3 lit = max(vLight + vSun * (ln - lf) * (1.35 * nearK), vLight * 0.35);
    lit *= 1.0 - 0.3 * nearK * (1.0 - sqrt(1.0 - u * u));          // (the sky's light, too, falls off round the sides)
    vec3 c = mix(mix(vC0, vC2, m.b), mix(vC1, vC3, m.b), m.g) * (m.r * lit);
    // Far off (a figure a few pixels wide) the detail inside it is below what the eye buffer can hold
    // steady: it fades toward the figure's mean, which keeps the silhouette and the fan's colours.
    c = mix(vMean, c, mix(1.0, uFarContrast, smoothstep(2.0, 5.0, texels)));
    // Rows: each fan's chest, lap and legs sit in the shade of the row in front (its bodies take the
    // sky and the low sun off them), so every row darkens down into the next row's heads: a seated
    // fan's visible strip (shoulders and the top of the chest, ~0.9 m up) shades from lit shoulders to a
    // dark chest. Far off that is what reads as tiers of people.
    c *= 0.34 + 0.66 * smoothstep(0.28, 0.66, vCy);
    float th = mix(0.32, 0.2, smoothstep(1.5, 6.0, texels));    // far: mips average a figure with its holes
    // The edge. Near (a fan tens of pixels tall), one pixel's worth of alpha: crisp. Far, a fixed band
    // of the mip-filtered alpha instead: fwidth of a filtered alpha differs from one 2x2 pixel quad to
    // the next, so a one-pixel edge built from it re-cuts every silhouette as the head moves (the
    // stand crawl, REVIEW13 #4: measured 1.33x -> 1.06x the resampling floor in the lower stand).
    float farK = smoothstep(1.5, 4.0, texels);
    float a = smoothstep(th - 0.16 * farK, th + mix(max(fwidth(tx.a), 0.02), 0.16, farK), tx.a);
    if (a < 0.01) discard;
    gl_FragColor = vec4(c, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

// ------------------------------------------------------------------ palettes
const HEX = new Map();
const hex = (h) => { let v = HEX.get(h); if (!v) HEX.set(h, (v = [(h >> 16) & 255, (h >> 8) & 255, h & 255])); return v; };
// What each side's supporters wear (game/teams.js fans: a this season's shirt, b its trim, alt the training top, an old
// shirt, the change kit, a polo, tee a plain top in the colours). The crowd is built once, for the first two sides; a
// colour that is a side's own is remembered by its place in these lists (KIT_AT: 1 .. 15, 0: his own clothes), so
// when two others play the same people are there in their colours (userData.setTeams).
const KIT = { home: TEAMS.HK.fans, away: TEAMS.SS.fans };
const KIT_AT = { a: 1, b: 5, alt: 8, tee: 12, ab: 1 };
const kitList = (f) => [0, ...f.a, ...f.b, ...f.alt, ...f.tee];
// A day out: weighted as a real crowd dresses (whites, blacks, navies and greys most; a few brights).
const CASUAL = [0xf2f0ea, 0xffffff, 0xf4f1ea, 0xe8e6e0, 0x1a1c20, 0x22252b, 0x2b2f3a, 0x1c2230, 0x23304a, 0x3c4a63, 0x7d8a99, 0x9aa0a8,
  0xb8bec6, 0x4f6e95, 0x9bb7d4, 0xd8cdb4, 0x6b6a45, 0x4e5d3a, 0x8a2f35, 0x5d2a3a, 0xcf7f8a, 0x2f6b6a, 0xe9d58a, 0xc8513a, 0x3a3a3a];
const SKINS = [0xf6d7bd, 0xefc6a3, 0xe3b48c, 0xd09c70, 0xb8825a, 0x9a6844, 0x7c5034, 0x5e3a26];
const HAIRS = [0x16110d, 0x241912, 0x3a2a1d, 0x56402c, 0x7a5a3a, 0xa98252, 0xcfae70, 0x8f8f8f, 0xc9c6c0, 0x5c2a18];
const TROUSERS = [0x2a3446, 0x1d2430, 0x3b4f6e, 0x4a4a4a, 0x8c7a5a, 0x22252a, 0x52606e];
const HATS = [0xf4f1e8, 0xe7dcc0, 0xd9c58f, 0x2b3550, 0xffffff, 0x9a3b30, 0x3f5a3a, 0x1c1c1c];

// Under a roof the sky (and the field's bounce) reaches a fan only through the gap between the roof
// lip and the tier in front: the deeper under the cantilever, the darker, so the covered rows read as
// a shaded band from across the ground (the direct sun is the stand's own test: spot.sun).
function roofShade(x, y, z) {
  const R = SUN_BLOCKERS.roof, r = Math.hypot(x, z);
  if (r < R.rF - 0.5 || y > R.yB || !SUN_BLOCKERS.roofed((Math.atan2(x, z) * 180) / Math.PI)) return 1;
  const el = Math.atan2(R.yF - y, Math.max(0.1, r - R.rF));          // how much sky shows under the lip
  return 0.35 + 0.65 * Math.pow(Math.sin(Math.min(Math.PI / 2, Math.max(0, el))), 2.2);
}

// The light on a person there, by L (lighting.js): in the sun, the sky's and the field's light; under the lamps, their spill.
function crowdLight(L) {
  const sky = L.sky, ground = L.ground, B = L.T.bounce, a = L.sunDir, b = L.fillDir, A = L.sun, F = L.fill, k = 0.42 / 0.15;
  return (x, y, z, nx, ny, nz, sunVis, skyVis, out) => {
    if (L.lamps) { out[0] = out[1] = out[2] = 0.012; spillLight(x, z, nx, ny, nz, skyVis, L, out); }
    else {
      const h = ny * 0.5 + 0.5, ca = Math.max(0, nx * a.x + ny * a.y + nz * a.z) * sunVis, cb = Math.max(0, nx * b.x + ny * b.y + nz * b.z) * (0.5 + 0.5 * skyVis);
      // (the last: bounce off the sunlit field, as the stands have it)
      out[0] = ((ground.r + (sky.r - ground.r) * h) * skyVis + A.r * ca + F.r * cb + B[0] * k * skyVis) / Math.PI;
      out[1] = ((ground.g + (sky.g - ground.g) * h) * skyVis + A.g * ca + F.g * cb + B[1] * k * skyVis) / Math.PI;
      out[2] = ((ground.b + (sky.b - ground.b) * h) * skyVis + A.b * ca + F.b * cb + B[2] * k * skyVis) / Math.PI;
    }
    houseLight(x, y, z, ny, L, out);
    return out;
  };
}

// Two numbers per party of friends (~4 seats, 2.1 m along a row): which side they are on, how keen.
export function groupHash(s, seed = 0) {
  const a = Math.atan2(s.x, s.z), r = Math.hypot(s.x, s.z), k = Math.floor((a * r) / 2.1), row = s.row || 0;
  const v = Math.sin(k * 12.9898 + row * 78.233 + (s.block ?? 0) * 3.71 + seed) * 43758.5453, w = Math.sin(k * 7.13 + row * 19.31 + seed * 1.7) * 24634.6345;
  return [v - Math.floor(v), w - Math.floor(w)];
}
// A fan's side: most of a party share theirs (the party's draw against the seat's shares), a few came
// with friends from the other side or none. 1 home, 2 away, 0 neutral.
export function teamOf(home, away, g, r1, r2) {
  const v = r1 < 0.72 ? g : r2;
  return v < home ? 1 : v < home + away ? 2 : 0;
}
// What a team's fan wears: 'kit' (this season's shirt), 'alt' (an older or change shirt), 'tee' (a plain
// top in the colours), or 'casual' (just a cap or a scarf, if that). p: the block's share in a shirt;
// g: how keen the party is (a keen party is mostly in shirts, a casual one mostly not).
export function kitWear(p, g, r1, r2) {
  const q = Math.min(0.95, Math.max(0.05, p + (g - 0.5) * 0.5));
  if (r1 < q) return r2 < 0.78 ? 'kit' : 'alt';
  return r2 < 0.4 ? 'tee' : 'casual';
}

// spots: [{ x, y, z (relative to the pitch centre), nx, nz (facing), sun, sky (0..1 visibility),
//           block (seat block id), row, tier, kind: KIND.*, type: 'seat'|'stand'|'grass'|'members', team? }]
// blocks: Map block id -> { home, away, occ, ultras }  (shares of each team, occupancy)
// L: the light (lighting.js); sunSeen(L): is the sun seen from a place in the stands (stadium.js sunVisibility).
export function buildCrowd(spots, { blocks, light, sunSeen, maxCount = 26000, sectors = 8, seed = 11, wind = [0.8, -0.6] } = {}) {
  const rand = mulberry(seed);
  const atlas = crowdAtlasData();
  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    map: { value: atlas }, uMeanW: { value: Array.from({ length: 16 }, (_, b) => new THREE.Vector4().fromArray(atlas.userData.mean, b * 4)) },
    uTime: { value: 0 }, uCheer: { value: 0 }, uWave: { value: 0 }, uWaveOn: { value: 0 }, uAnim: { value: 1 }, uHouse: { value: 1 }, uOcc: { value: 1 }, uFarContrast: { value: 0.5 }, uHeat: { value: new THREE.Vector2(0, 0) },
    uEvt: { value: new THREE.Vector4(-100, 0, 1, 0) }, uMode: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWind: { value: new THREE.Vector2(wind[0], wind[1]).normalize() },
    // the key light (the sun), as the baked light has it: its colour x intensity / pi, and its direction
    uSunCol: { value: new THREE.Vector3() }, uSunDir: { value: new THREE.Vector3() },
  };
  const key = (L) => { uniforms.uSunCol.value.set(L.sun.r, L.sun.g, L.sun.b).multiplyScalar(L.lamps ? 0 : 1 / Math.PI); uniforms.uSunDir.value.copy(L.sunDir); };
  key(light);
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, fog: true, alphaToCoverage: true });

  // Who sits where. A block has its own fill and mix of shirts; empty seats
  // come in small clusters (a family gone for food), not as single holes.
  const fans = [];
  const holeSeed = rand() * 100;
  const hole = (b, row, i) => { const v = Math.sin(b * 12.7 + row * 3.1 + Math.floor(i / 5) * 1.71 + holeSeed) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    if (s.kind !== undefined && s.kind !== KIND.FAN) { fans.push(s); continue; }
    const B = blocks.get(s.block) || { home: 0.4, away: 0.1, occ: 0.85 };
    if (s.type === 'seat') {
      // Empty seats come in patches of ~3 rows x 12 seats (20-40 seats: a coach party that never
      // came, a block held for members), so the seat colour shows through at 80 m where a fan is
      // 1-2 px; more toward the back of each tier and in the corners of the ground, fewer behind the
      // bowler's arm and square of the wicket. Plus a few single empty seats.
      const a = Math.atan2(s.x, s.z), r = Math.hypot(s.x, s.z), row = s.row || 0;
      const u = Math.floor((a * r) / 6), v = Math.floor(row / 3);
      const hv = Math.sin(s.block * 12.7 + u * 3.1 + v * 7.91 + holeSeed) * 43758.5453, h = hv - Math.floor(hv);
      const dc = Math.abs(((((a * 180) / Math.PI + 360) % 90) + 90) % 90 - 45) / 45;   // 0 at a corner (45, 135, ...), 1 square / straight
      const pPatch = (1 - B.occ) * 0.75 + 0.1 * Math.min(1, row / 14) + 0.1 * (1 - dc) * (1 - dc) - 0.03;
      if (h < pPatch) continue;
      if (rand() < 0.03) continue;
    } else if (hole(s.block, s.row || 0, s.i || i) > B.occ + (rand() - 0.5) * 0.12) continue;
    fans.push(s);
  }
  const B_ULTRA = new Set(); for (const [id, B] of blocks) if (B.ultras) B_ULTRA.add(id);
  const stride = Math.max(1, fans.length / maxCount);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  let ref = 0;                                                         // (pickKit's: the place in the side's lists of what it picked)
  const pickKit = (kit, key) => { const L = kit[key], i = Math.floor(rand() * L.length); ref = KIT_AT[key] + i; return L[i]; };
  const kitRef = (kit, c) => (c === kit.a[0] ? KIT_AT.a : c === kit.a[3] ? KIT_AT.a + 3 : c === kit.b[0] ? KIT_AT.b : 0);      // (a flag's or a banner's)
  const N = Math.floor(fans.length / stride);
  const bySector = Array.from({ length: sectors }, () => []);
  for (let f = 0; f < N; f++) {
    const s = fans[Math.floor(f * stride)];
    const a = Math.atan2(s.x, s.z);
    bySector[Math.floor(((a + Math.PI) / (Math.PI * 2)) * sectors) % sectors].push(s);
    if (s.kind === undefined || s.kind === KIND.FAN) {
      // A few fans in each team block carry a flag: an extra card that shares their timing.
      const B = blocks.get(s.block);
      if (B && (B.ultras ? rand() < 0.05 : rand() < 0.012) && s.type !== 'members') s.flag = true;
    }
  }
  const group = new THREE.Group();
  group.name = 'crowd';
  let total = 0;
  for (const list of bySector) {
    const cards = [];
    for (const s of list) { cards.push(s); if (s.flag) cards.push({ ...s, kind: KIND.FLAG, owner: s }); }
    const n = cards.length, nv = n * 4;
    if (!n) continue;
    const pos = new Float32Array(nv * 3), face = new Float32Array(nv * 4);
    const info = new Uint8Array(nv * 4), lit = new Uint8Array(nv * 4);
    const cA = [new Uint8Array(nv * 4), new Uint8Array(nv * 4), new Uint8Array(nv * 4), new Uint8Array(nv * 4)];
    const index = new Uint32Array(n * 6);
    const at = new Float32Array(n * 2);                               // (per card: how high it is tested for the sun, -1 always in it; what of the sky it sees)
    const kitAt = new Uint8Array(n * 5);                              // (per card: whose colours, 1 home 2 away, then each of its four colours' place in them)
    // Density (quality.js): the cards go into the index in four quarters, each
    // spread through the whole sector (a hash of the seat; a flag with its
    // owner; everyone who is not a fan in the first) and in seat order inside it, so drawing the first 1-3 quarters
    // thins the crowd evenly instead of emptying a block.
    const quarter = new Uint8Array(n), qn = [0, 0, 0, 0];
    cards.forEach((s, ci) => {
      const v = Math.sin(s.x * 12.9898 + s.z * 78.233 + s.y * 37.719) * 43758.5453;
      const k = s.kind ?? KIND.FAN;     // (pole flags, photographers and stewards always stay)
      quarter[ci] = k === KIND.FLAG ? quarter[ci - 1] : k !== KIND.FAN ? 0 : Math.floor((v - Math.floor(v)) * 4);
      qn[quarter[ci]]++;
    });
    const qAt = [0, qn[0], qn[0] + qn[1], qn[0] + qn[1] + qn[2]], slot = qAt.slice();
    let prev = null;
    cards.forEach((s, ci) => {
      const kind = s.kind ?? KIND.FAN;
      let body, team, cols, scale, idle, rnd, rnd2, ph, side = 0, r1 = 0, r2 = 0, r3 = 0;
      if (kind === KIND.FLAG) {
        // Same timing bytes as its owner, so it goes up when they do.
        ({ team, rnd, rnd2, ph, idle } = prev.d);
        scale = prev.d.scale;
        const kit = team === 2 ? KIT.away : KIT.home; side = team === 2 ? 2 : 1;
        // A flag (0, 1), or one of the banners and cards (2-6), mostly in the ultras' block.
        if (rand() < (B_ULTRA.has(prev.s.block) ? 0.34 : 0.15)) {
          body = 2 + Math.floor(rand() * NBANNERS);
          const sheet = body === 3 || body === 4 ? pick([0xffffff, 0xf4d12a, 0xffffff, 0x58c4e8]) : pick([0xf4f1e8, 0xffffff, 0xf2e7c4, kit.b[0]]);
          const ink = pick(sheet === kit.b[0] ? [kit.a[0], kit.a[3]] : [kit.a[0], kit.a[3], 0x1a1a1a, team === 2 ? 0x1a1a1a : 0xb3221c]);
          const pole = pick([0x6b5a45, 0x3a3a3a, 0x8a7a62]);
          const edge = pick([kit.b[0] === sheet ? kit.a[0] : kit.b[0], 0xd23a3a]);
          cols = [hex(pole), hex(ink), hex(sheet), hex(edge)];
          r1 = kitRef(kit, ink); r2 = kitRef(kit, sheet); r3 = kitRef(kit, edge);
        } else {
          body = rand() < 0.5 ? 0 : 1;
          cols = [hex(0x3a3a3a), hex(kit.a[0]), hex(0xffffff), hex(kit.b[0])]; r1 = KIT_AT.a; r3 = KIT_AT.b;
        }
      } else if (kind === KIND.POLEFLAG) {
        team = 0; rnd = rand(); rnd2 = rand(); ph = rand(); idle = 0; body = s.design ?? 0; scale = s.scale ?? 1.25;
        cols = s.cols.map(hex);
        if (s.side) { side = s.side; r1 = KIT_AT.a; r3 = KIT_AT.b; }     // (a side's own flag)
      } else if (kind === KIND.PHOTO || kind === KIND.STEWARD) {
        team = 0; rnd = rand(); rnd2 = rand(); ph = rand(); idle = 0; body = 0; scale = 1;
        cols = kind === KIND.PHOTO ? [hex(0x15171a), hex(pick([0x2b2f3a, 0x1c2230, 0x6b6a45, 0x3a3a3a])), hex(pick(SKINS)), hex(pick([0xe8e8e2, 0x2a2a2a]))]
          : [hex(0x1d2430), hex(0x1d2430), hex(pick(SKINS)), hex(0xd8f23a)];
      } else {
        const B = blocks.get(s.block) || { home: 0.4, away: 0.1 };
        const sh = s.home ?? B.home, sa = s.away ?? B.away;      // (a seat near a block's edge has a blended mix)
        // Friends sit together: a party of ~4 seats along the row shares a side and, mostly, how they
        // dress for it, so the colours come in clumps, not an even speckle.
        const grp = groupHash(s, holeSeed);
        team = s.team ?? teamOf(sh, sa, grp[0], rand(), rand());
        const kid = s.type !== 'members' && rand() < (s.row != null && s.row < 4 ? 0.12 : 0.05);
        body = kid ? (rand() < 0.5 ? 8 : 9) : pick([0, 1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14]);
        if (s.type === 'members') body = pick([5, 13, 12, 3, 7, 0, 5, 13]);
        const sp = PEOPLE[body];
        const kit = team === 1 ? KIT.home : team === 2 ? KIT.away : null;
        // Team fans: the replica shirt (this season's, or an older or change one), a plain top in the
        // colours, or just a cap or scarf; everyone else dresses for a day out.
        const wear = kit ? kitWear(B.ultras ? 0.82 : 0.42 + 0.22 * (s.end ?? (B.strong ? 1 : 0)), grp[1], rand(), rand()) : 'casual';
        const inKit = wear === 'kit' || wear === 'alt';
        ref = 0; side = team;
        const shirt = wear === 'kit' ? pickKit(kit, 'a') : wear === 'alt' ? pickKit(kit, 'alt') : wear === 'tee' ? pickKit(kit, 'tee')
          : s.type === 'members' ? pick([0xf2efe6, 0x2b3550, 0xe8e2d0, 0x1f2a44, 0x9bb7d4, 0xffffff]) : pick(CASUAL);
        r1 = ref; ref = 0;
        let accent;
        if (sp.jersey) accent = inKit ? (shirt === 0xf2c12e || shirt === 0xf4f4f4 ? (ref = KIT_AT.a, kit.a[0]) : pickKit(kit, 'b')) : pick(CASUAL);
        else if (sp.stripes && kit && wear !== 'casual') { accent = shirt; ref = r1; }   // (no stripes on a team top)
        else if (sp.print && inKit) { accent = shirt; ref = r1; }                        // (nor a print)
        else if (sp.scarf || sp.hat === 'cap') accent = kit ? (rand() < 0.7 ? pickKit({ ab: kit.a.concat(kit.b) }, 'ab') : pick(HATS)) : pick(HATS.concat(CASUAL));
        else accent = s.type === 'members' && sp.hat === 'sunhat' ? 0xe8dcb0 : pick(HATS);
        r3 = ref;
        const hairC = rand() < 0.1 && s.type === 'members' ? 0xbdb9b2 : pick(HAIRS);
        // The dark slot is hair and trousers: a cool dark for most, the hair colour itself for some.
        const dark = rand() < 0.55 ? pick(TROUSERS) : hairC;
        cols = [hex(dark), hex(shirt), hex(pick(SKINS)), hex(accent)];
        scale = (kid ? 1 : 0.93 + rand() * 0.13);
        rnd = rand(); rnd2 = rand(); ph = rand();
        const stander = s.type === 'stand' || (B.ultras && rand() < 0.2) || (s.type === 'grass' ? false : rand() < 0.025);
        const idlePose = rand() < 0.7 ? 0 : 1;
        idle = idlePose * 2 + (stander ? 1 : 0);
      }
      at[ci * 2] = s.up ?? -1; at[ci * 2 + 1] = (s.sky ?? 1) * roofShade(s.x, s.y, s.z);
      const ang = (Math.atan2(s.x, s.z) + Math.PI * 2) % (Math.PI * 2);
      const d = { team, rnd, rnd2, ph, idle, scale };
      if (kind !== KIND.FLAG) prev = { d, s };
      for (let c = 0; c < 4; c++) {
        const v = ci * 4 + c;
        pos[v * 3] = s.x; pos[v * 3 + 1] = s.y; pos[v * 3 + 2] = s.z;
        face[v * 4] = s.nx; face[v * 4 + 1] = s.nz; face[v * 4 + 2] = scale; face[v * 4 + 3] = ang;
        info[v * 4] = body; info[v * 4 + 1] = team; info[v * 4 + 2] = kind; info[v * 4 + 3] = Math.round(rnd * 255);
        lit[v * 4 + 3] = Math.round(rnd2 * 255);
        for (let k = 0; k < 4; k++) { cA[k][v * 4] = cols[k][0]; cA[k][v * 4 + 1] = cols[k][1]; cA[k][v * 4 + 2] = cols[k][2]; }
        cA[1][v * 4 + 3] = idle; cA[2][v * 4 + 3] = Math.round(ph * 255); cA[3][v * 4 + 3] = s.open ? 255 : 0;
      }
      if (side && (r1 || r2 || r3)) kitAt.set([side, 0, r1, r2, r3], ci * 5);
      const i6 = slot[quarter[ci]]++ * 6, i4 = ci * 4;
      index[i6] = i4; index[i6 + 1] = i4 + 1; index[i6 + 2] = i4 + 2; index[i6 + 3] = i4 + 2; index[i6 + 4] = i4 + 1; index[i6 + 5] = i4 + 3;
    });
    total += list.length;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aFace', new THREE.BufferAttribute(face, 4));
    geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 4, true));
    geo.setAttribute('aLight', new THREE.BufferAttribute(lit, 4, true));
    cA.forEach((arr, k) => geo.setAttribute('aC' + k, new THREE.BufferAttribute(arr, 4, true)));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.computeBoundingSphere();
    geo.boundingSphere.radius += 6;               // cards rise, flags fly
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'crowd-sector';
    mesh.renderOrder = -1;          // (before the stands: the seats behind a fan are then never shaded; ground.js)
    mesh.userData.quarters = [qAt[1] * 6, qAt[2] * 6, qAt[3] * 6, n * 6];   // index counts drawing 1..4 quarters
    mesh.userData.kitAt = kitAt;
    mesh.userData.at = at; mesh.userData.sun = new Uint8Array(n);
    for (const _ of bake(mesh, light, sunSeen));
    sunOn(mesh);
    group.add(mesh);
  }
  group.userData.uniforms = uniforms;
  group.userData.count = total;
  group.userData.react = (kind, strength = 1, angle = null) => uniforms.uOcc.value >= 0.5 && react(uniforms, kind, strength, angle, rand);
  group.userData.still = () => { uniforms.uEvt.value.set(-100, 0, 1, 0); uniforms.uMode.value.set(0, 0, 0, 0); uniforms.uHeat.value.set(0, 0); uniforms.uCheer.value = uniforms.uWaveOn.value = 0; };     // (everybody in his seat)
  // Two other sides are playing (game/teams.js): their colours on everyone who wears a side's. A sector of the ground a
  // frame (dress(), while it returns true): some 3000 people's colours written and sent, nothing the frame notices.
  const worn = [KIT.home, KIT.away], todo = [];
  group.userData.setTeams = (home, away) => {
    if (worn[0] === home && worn[1] === away) return false;
    worn[0] = home; worn[1] = away; todo.length = 0; todo.push(...group.children);
    return true;
  };
  group.userData.dress = () => {
    const mesh = todo.pop();
    if (!mesh) return false;
    dressCards(mesh.geometry, mesh.userData.kitAt, worn);
    return todo.length > 0;
  };
  // A training day (the nets): a share of the fans in, scattered, no reactions; 1 = a match crowd.
  group.userData.setOccupancy = (k = 1) => { if (uniforms.uOcc.value !== k) uniforms.uOcc.value = k; };
  // Another light (env.js): worked out some two hundred people at a time, out of sight; then shown.
  group.userData.prepare = function* (L) { for (const m of group.children) { yield* bake(m, L, sunSeen); yield; } };
  group.userData.show = (L) => {
    key(L);
    for (const m of group.children) { sunOn(m); m.geometry.attributes.aLight.needsUpdate = true; m.geometry.attributes.aC0.needsUpdate = true; }
  };
  // Quality hook (render/quality.js): share of the crowd drawn (whole quarters) and whether it moves.
  group.userData.setQuality = (density = 1, anim = true) => {
    const q = Math.max(1, Math.min(4, Math.round(density * 4)));
    for (const m of group.children) if (m.userData.quarters) m.geometry.setDrawRange(0, q === 4 ? Infinity : m.userData.quarters[q - 1]);
    uniforms.uAnim.value = anim ? 1 : 0;
  };
  return group;
}

// A sector's people lit by L: a person is roughly a cylinder facing the pitch, lit from above too. (Whether each has the
// sun on him kept apart, since his colours, which it is sent with, may be sent again before this light is shown: sunOn.)
function* bake(mesh, L, sunSeen) {
  const { at, sun } = mesh.userData, G = mesh.geometry.attributes, p = G.position.array, f = G.aFace.array, info = G.aInfo.array, out = G.aLight.array;
  const lit = crowdLight(L), seen = sunSeen(L), O = [0, 0, 0], u8 = (v) => Math.round(clamp01(v / 1.6) * 255);
  for (let i = 0; i < sun.length; i++) {
    if (i % 192 === 191) yield;
    const x = p[i * 12], y = p[i * 12 + 1], z = p[i * 12 + 2], s = at[i * 2] < 0 ? 1 : seen(x, y + at[i * 2] + 0.03, z);
    lit(x, y, z, f[i * 16] * 0.78, 0.62, f[i * 16 + 1] * 0.78, s, at[i * 2 + 1], O);
    sun[i] = info[i * 16 + 2] === KIND.FAN ? s * 255 : 0;
    const r = u8(O[0]), g = u8(O[1]), b = u8(O[2]);
    for (let c = 0, k = i * 16; c < 4; c++, k += 4) { out[k] = r; out[k + 1] = g; out[k + 2] = b; }
  }
}
function sunOn(mesh) { const { sun } = mesh.userData, c = mesh.geometry.attributes.aC0.array; for (let i = 0; i < sun.length; i++) c[i * 16 + 3] = c[i * 16 + 7] = c[i * 16 + 11] = c[i * 16 + 15] = sun[i]; }

// The cards' colours for the two sides `worn` (fans lists): only what is a side's own is written.
export function dressCards(geo, kitAt, worn) {
  const L = [null, kitList(worn[0]), kitList(worn[1])], n = kitAt.length / 5;
  for (let k = 1; k < 4; k++) {
    const A = geo.attributes['aC' + k], c = A.array;
    for (let i = 0; i < n; i++) {
      const side = kitAt[i * 5], at = kitAt[i * 5 + 1 + k];
      if (!side || !at) continue;
      const h = L[side][at], r = (h >> 16) & 255, g = (h >> 8) & 255, b = h & 255;
      for (let v = i * 16; v < i * 16 + 16; v += 4) { c[v] = r; c[v + 1] = g; c[v + 2] = b; }
    }
    A.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ reactions
// What each kind of moment does to each set of fans: [home, away, neutral]
// as [mode, share], how long it lasts and how fast it spreads (rad/s round
// the ground; a boundary starts where the ball went, the rest anywhere), and
// how much it lifts the ground's mood (uHeat: more fans on their feet between balls).
const M = MODE;
const REACT = {
  four: { h: [M.CELEBRATE, 0.7], a: [M.APPLAUD, 0.25], n: [M.CELEBRATE, 0.45], dur: 4.5, spread: 1.5, fromBall: true, heat: 0.25 },
  six: { h: [M.CELEBRATE, 0.92], a: [M.APPLAUD, 0.35], n: [M.CELEBRATE, 0.7], dur: 6, spread: 1.3, fromBall: true, heat: 0.4 },
  boundaryAgainst: { h: [M.APPLAUD, 0.3], a: [M.CELEBRATE, 0.85], n: [M.APPLAUD, 0.35], dur: 4.5, spread: 1.5, fromBall: true, heat: 0.2 },
  wicketFor: { h: [M.CELEBRATE, 0.95], a: [M.GROAN, 0.8], n: [M.CELEBRATE, 0.6], dur: 6, spread: 3, heat: 0.45 },
  wicketAgainst: { h: [M.GROAN, 0.85], a: [M.CELEBRATE, 0.95], n: [M.APPLAUD, 0.4], dur: 5, spread: 3, heat: 0.35 },
  milestone: { h: [M.OVATION, 0.9], a: [M.APPLAUD, 0.5], n: [M.OVATION, 0.7], dur: 6, spread: 2, heat: 0.35 },
  dot: { h: [M.APPLAUD, 0.22], a: [M.APPLAUD, 0.12], n: [M.APPLAUD, 0.15], dur: 2.4, spread: 0.9 },
  beaten: { h: [M.OOH, 0.45], a: [M.OOH, 0.35], n: [M.OOH, 0.35], dur: 2.2, spread: 6 },
  edge: { h: [M.OOH, 0.55], a: [M.OOH, 0.5], n: [M.OOH, 0.45], dur: 2.2, spread: 6, heat: 0.06 },
  close: { h: [M.RISE, 0.4], a: [M.RISE, 0.4], n: [M.RISE, 0.3], dur: 2.5, spread: 6, heat: 0.1 },
  appeal: { h: [M.RISE, 0.3], a: [M.RISE, 0.3], n: [M.RISE, 0.2], dur: 2.5, spread: 6, heat: 0.1 },
  skied: { h: [M.RISE, 0.55], a: [M.RISE, 0.55], n: [M.RISE, 0.45], dur: 3, spread: 6, heat: 0.12 },
  dropped: { h: [M.GROAN, 0.7], a: [M.CELEBRATE, 0.5], n: [M.OOH, 0.5], dur: 3.5, spread: 4, heat: 0.2 },
  miss: { h: [M.OOH, 0.3], a: [M.APPLAUD, 0.2], n: [M.OOH, 0.25], dur: 2, spread: 6 },
};
function react(u, kind, strength, angle, rand) {
  const R = REACT[kind];
  if (!R) return false;
  const s = Math.max(0.2, Math.min(1.2, strength ?? 1));
  const enc = ([mode, share]) => mode + Math.min(0.98, share * s);
  u.uMode.value.set(enc(R.h), enc(R.a), enc(R.n), 0);
  const a = R.fromBall && angle != null ? angle : rand() * Math.PI * 2;
  u.uEvt.value.set(u.uTime.value, a, R.spread, R.dur);
  // The ground's mood: what is left of it (the shader's decay), plus this moment's share.
  const H = u.uHeat.value, now = u.uTime.value;
  H.set(Math.min(1, H.x * Math.exp((H.y - now) / 120) + (R.heat ?? 0) * s), now);
  return true;
}
