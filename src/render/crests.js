// The eight sides' badges (teams.js), drawn with canvas paths: on the shirts (playerLook.js paints them into the
// figures' texture) and on the menus and the big screen. Pure canvas 2D. Each fills a 256 x 256 box round its middle.
const shieldPath = (g, w = 92, top = -104, side = 10, low = 78, tip = 116) => {
  g.beginPath(); g.moveTo(-w, top); g.lineTo(w, top); g.lineTo(w, side);
  g.quadraticCurveTo(w - 4, low, 0, tip); g.quadraticCurveTo(-w + 4, low, -w, side); g.closePath();
};
// A shield with a rim (rim, field: colours).
function shield(g, rim, field) {
  shieldPath(g); g.fillStyle = rim; g.fill();
  g.save(); g.scale(0.86, 0.86); g.translate(0, -4); shieldPath(g); g.fillStyle = field; g.fill(); g.restore();
}
// A roundel: rings from the outside in ([radius, colour]).
function roundel(g, ...rings) { for (const [r, c] of rings) { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fillStyle = c; g.fill(); } }
const poly = (g, pts, color) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fillStyle = color; g.fill(); };
const mirror = (g, fn) => { fn(); g.save(); g.scale(-1, 1); fn(); g.restore(); };
const letters = (g, text, y, px, color = '#ffffff') => { g.fillStyle = color; g.font = `900 ${px}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 0, y); };

const DRAW = {
  // Harbour Kings: a gold-rimmed navy shield, a gold crown over waves.
  HK(g) {
  const shield = () => { g.beginPath(); g.moveTo(-92, -104); g.lineTo(92, -104); g.lineTo(92, 10); g.quadraticCurveTo(88, 78, 0, 116); g.quadraticCurveTo(-88, 78, -92, 10); g.closePath(); };
  shield(); g.fillStyle = '#f3c331'; g.fill();
  g.save(); g.scale(0.86, 0.86); g.translate(0, -4); shield(); g.fillStyle = '#10275e'; g.fill(); g.restore();
  // waves
  g.strokeStyle = '#3a78d6'; g.lineWidth = 9; g.lineCap = 'round';
  for (const yy of [44, 66]) { g.beginPath(); for (let k = -66; k <= 66; k += 4) g.lineTo(k, yy + 7 * Math.sin(k * 0.09)); g.stroke(); }
  // the crown: a band, five points with jewels, an arch of gold
  g.fillStyle = '#f3c331';
  g.beginPath(); g.moveTo(-58, 18); g.lineTo(58, 18); g.lineTo(54, -2); g.lineTo(-54, -2); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(-54, -2);
  const pts = [[-62, -50], [-31, -16], [0, -62], [31, -16], [62, -50]];
  g.lineTo(-62, -50); g.lineTo(-31, -16); g.lineTo(0, -62); g.lineTo(31, -16); g.lineTo(62, -50); g.lineTo(54, -2); g.closePath(); g.fill();
  for (const [px, py] of pts.filter((_, i) => i % 2 === 0)) { g.beginPath(); g.arc(px, py - 6, 7, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#c0392b'; for (const px of [-30, 0, 30]) { g.beginPath(); g.arc(px, 8, 5, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#ffffff'; g.font = '900 30px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('HK', 0, -84);
  },
  // Summit Stars: a white roundel with a gold rim, a crimson mountain peak, a gold star over it.
  SS(g) {
  g.beginPath(); g.arc(0, 0, 112, 0, Math.PI * 2); g.fillStyle = '#e9c45a'; g.fill();
  g.beginPath(); g.arc(0, 0, 100, 0, Math.PI * 2); g.fillStyle = '#9e1b16'; g.fill();
  g.beginPath(); g.arc(0, 0, 86, 0, Math.PI * 2); g.fillStyle = '#f6f3ea'; g.fill();
  // the peaks: a big one and a smaller one behind, snow on the summit
  g.fillStyle = '#c2271f';
  g.beginPath(); g.moveTo(-74, 46); g.lineTo(-30, -14); g.lineTo(-8, 12); g.lineTo(18, -38); g.lineTo(76, 46); g.closePath(); g.fill();
  g.fillStyle = '#f6f3ea';
  g.beginPath(); g.moveTo(18, -38); g.lineTo(32, -12); g.lineTo(22, -18); g.lineTo(12, -8); g.lineTo(6, -16); g.closePath(); g.fill();
  // the star
  g.fillStyle = '#e9b52f';
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 9 : 22; g.lineTo(-30 + Math.cos(a) * r, -50 + Math.sin(a) * r); }
  g.closePath(); g.fill();
  // SS on a crimson band under the peaks
  g.fillStyle = '#9e1b16'; g.fillRect(-70, 46, 140, 26);
  g.fillStyle = '#ffffff'; g.font = '900 24px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('SS', 0, 60);
  },
  // Desert Foxes: a fox's face on a cream roundel, brown rim.
  DF(g) {
    roundel(g, [112, '#f0b46a'], [102, '#4a2210'], [86, '#fbe9cb']);
    mirror(g, () => {
      poly(g, [[0, -34], [-22, -42], [-66, -84], [-70, -20], [-60, 8], [0, 70]], '#d9601a');         // ear, cheek, muzzle
      poly(g, [[-30, -46], [-60, -72], [-62, -32]], '#4a2210');                                        // the inside of the ear
      poly(g, [[-62, 4], [-34, 14], [0, 70], [-26, 48]], '#fff6e6');                                  // the white of the cheek
      poly(g, [[-46, -12], [-18, 0], [-22, 8], [-40, 4]], '#2a140a');                                  // the eye, narrowed
      poly(g, [[0, -34], [-10, -8], [-7, 44], [0, 52]], '#f08a3c');                                     // the bridge of the nose
    });
    g.fillStyle = '#2a140a'; g.beginPath(); g.ellipse(0, 60, 11, 9, 0, 0, Math.PI * 2); g.fill();
    letters(g, 'DF', -68, 26, '#4a2210');
  },
  // Coral Bay Sharks: a fin cutting the swell on a teal shield.
  CS(g) {
    shield(g, '#ffffff', '#0b2a3c');
    g.save(); g.scale(0.86, 0.86); g.translate(0, -4); shieldPath(g); g.clip();
    g.fillStyle = '#ff7f6a'; g.beginPath(); g.arc(30, -14, 40, 0, Math.PI * 2); g.fill();               // the sun going down
    g.beginPath(); g.moveTo(-64, 36); g.quadraticCurveTo(-30, -14, 26, -66); g.quadraticCurveTo(12, -10, 50, 36); g.closePath(); g.fillStyle = '#c9d6dc'; g.fill();
    g.beginPath(); g.moveTo(-64, 36); g.quadraticCurveTo(-30, -14, 26, -66); g.quadraticCurveTo(-8, -18, -16, 36); g.closePath(); g.fillStyle = '#ffffff'; g.fill();
    for (const [yy, c] of [[34, '#27c9bd'], [58, '#12908a'], [84, '#0c6d74']]) {
      g.beginPath(); g.moveTo(-110, yy); for (let k = -110; k <= 110; k += 4) g.lineTo(k, yy + 8 * Math.sin(k * 0.085 + yy)); g.lineTo(110, 130); g.lineTo(-110, 130); g.closePath(); g.fillStyle = c; g.fill();
    }
    g.restore();
    letters(g, 'CS', -78, 30);
  },
  // Greenvale Rangers: a pine and its lesser fellows on a green roundel, gold rim.
  GR(g) {
    roundel(g, [112, '#ffe36b'], [102, '#123d20'], [88, '#eaf6e3']);
    g.save(); g.beginPath(); g.arc(0, 0, 88, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#9ed6a6'; g.beginPath(); g.arc(0, 128, 96, 0, Math.PI * 2); g.fill();
    const pine = (x, y, k, c) => { g.save(); g.translate(x, y); g.scale(k, k); g.fillStyle = '#6b4a2a'; g.fillRect(-7, 40, 14, 26);
      for (const [t, w, h] of [[-62, 26, 44], [-34, 38, 48], [-4, 50, 50]]) poly(g, [[0, t], [w, t + h], [-w, t + h]], c); g.restore(); };
    pine(-48, 18, 0.62, '#3fa256'); pine(48, 18, 0.62, '#3fa256'); pine(0, -2, 1, '#1f6f35');
    g.restore();
    g.fillStyle = '#123d20'; g.fillRect(-60, 62, 120, 26); letters(g, 'GR', 76, 24, '#ffe36b');
  },
  // Midnight Panthers: two eyes under a new moon on black, a pink rim.
  MP(g) {
    shield(g, '#f04fa8', '#14121c');
    g.fillStyle = '#f6e9ff'; g.beginPath(); g.arc(0, -42, 26, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#14121c'; g.beginPath(); g.arc(12, -48, 23, 0, Math.PI * 2); g.fill();
    mirror(g, () => {
      poly(g, [[-70, -4], [-52, -34], [-34, 0], [-6, 10], [-6, 78], [-34, 58], [-64, 28]], '#2f2a40');   // the head, half of it
      g.beginPath(); g.moveTo(-54, 14); g.quadraticCurveTo(-34, 8, -14, 32); g.quadraticCurveTo(-38, 36, -54, 14); g.closePath(); g.fillStyle = '#d8f23a'; g.fill();
      g.fillStyle = '#14121c'; g.beginPath(); g.ellipse(-33, 23, 4, 9, 0.3, 0, Math.PI * 2); g.fill();
    });
    poly(g, [[-13, 56], [13, 56], [0, 70]], '#f04fa8');
    letters(g, 'MP', -86, 24);
  },
  // Prairie Lions: a lion's face in his mane on a dark green roundel.
  PL(g) {
    roundel(g, [112, '#14432a'], [102, '#f0bd1e'], [90, '#0f3320']);
    const ring = (n, r0, r1, c) => { g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = i * Math.PI / n, r = i % 2 ? r0 : r1; g.lineTo(Math.sin(a) * r, 4 - Math.cos(a) * r); } g.closePath(); g.fillStyle = c; g.fill(); };
    ring(15, 62, 84, '#b8741a'); ring(13, 50, 70, '#8a4d10');
    g.fillStyle = '#f0bd1e'; g.beginPath(); g.ellipse(0, 4, 44, 50, 0, 0, Math.PI * 2); g.fill();
    mirror(g, () => {
      g.fillStyle = '#f0bd1e'; g.beginPath(); g.arc(-36, -36, 13, 0, Math.PI * 2); g.fill();
      poly(g, [[-34, -12], [-12, -4], [-16, 4], [-30, 0]], '#1b2410');
      g.fillStyle = '#fff3c9'; g.beginPath(); g.ellipse(-12, 32, 15, 12, 0, 0, Math.PI * 2); g.fill();
    });
    poly(g, [[-14, 12], [14, 12], [0, 28]], '#1b2410');
    g.strokeStyle = '#1b2410'; g.lineWidth = 4; g.beginPath(); g.moveTo(0, 26); g.lineTo(0, 36); g.moveTo(-15, 40); g.quadraticCurveTo(-4, 44, 0, 36); g.quadraticCurveTo(4, 44, 15, 40); g.stroke();
  },
  // Citadel Knights: a tower with its gate on a purple shield, silver rim.
  CK(g) {
    shield(g, '#d5dae6', '#3a1f73');
    g.fillStyle = '#e6e9f2';
    g.beginPath(); g.moveTo(-46, 66); g.lineTo(-38, -22); g.lineTo(-52, -22); g.lineTo(-52, -56);
    for (const x of [-52, -20, 12]) { g.lineTo(x, -56); g.lineTo(x + 20, -56); g.lineTo(x + 20, -42); g.lineTo(x + 32, -42); g.lineTo(x + 32, -56); }
    g.lineTo(52, -56); g.lineTo(52, -22); g.lineTo(38, -22); g.lineTo(46, 66); g.closePath(); g.fill();
    g.fillStyle = '#3a1f73'; g.fillRect(24 + 8, -58, 12, 16);
    g.fillStyle = '#2a1656'; g.beginPath(); g.moveTo(-18, 67); g.lineTo(-18, 30); g.arc(0, 30, 18, Math.PI, 0); g.lineTo(18, 67); g.closePath(); g.fill();
    g.fillRect(-5, -14, 10, 24);
    g.strokeStyle = '#b3bacb'; g.lineWidth = 3; for (const yy of [-2, 14, 44]) { g.beginPath(); g.moveTo(-34, yy); g.lineTo(-22, yy); g.moveTo(22, yy + 6); g.lineTo(34, yy + 6); g.stroke(); }
    letters(g, 'CK', -80, 28);
  },
};

// Side `id`'s badge in the box x, y, w, h.
export function drawCrest(g, id, x, y, w, h = w) {
  const f = DRAW[id];
  if (!f) return;
  g.save(); g.translate(x + w / 2, y + h / 2); g.scale(w / 256, h / 256);
  g.lineCap = 'butt'; g.lineJoin = 'miter';
  f(g);
  g.restore();
}
