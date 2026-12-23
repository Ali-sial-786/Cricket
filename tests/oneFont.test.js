// Canvas text shaped at one size a weight (src/ui/oneFont.js): the browser never meets a second size.
import test from 'node:test';
import assert from 'node:assert/strict';
import { oneFont, SHAPE_PX } from '../src/ui/oneFont.js';

// A stand-in for the browser's 2D context: widths linear in the size, every font it is given remembered,
// what is drawn kept with the transform it was drawn through.
class Ctx {
  constructor() { this._ = { font: '10px sans-serif', ls: '0px', m: [1, 0, 0, 1, 0, 0] }; this.stack = []; this.met = new Set(); this.measured = 0; this.drawn = []; }
  get font() { return this._.font; }
  set font(v) { this._.font = v; this.met.add(v); }
  get letterSpacing() { return this._.ls; }
  set letterSpacing(v) { this._.ls = v; }
  save() { this.stack.push({ ...this._, m: [...this._.m] }); }
  restore() { if (this.stack.length) this._ = this.stack.pop(); }
  transform(a, b, c, d, e, f) {
    const m = this._.m;
    this._.m = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]];
  }
  measureText(t) { this.measured++; const px = parseFloat(/([\d.]+)px/.exec(this._.font)[1]); return { width: t.length * (px * 0.5 + parseFloat(this._.ls)) }; }
  fillText(t, x, y, w) { const m = this._.m; this.drawn.push({ t, px: parseFloat(/([\d.]+)px/.exec(this._.font)[1]) * m[0], x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5], ls: parseFloat(this._.ls) * m[0], w: w === undefined ? undefined : w * m[0] }); }
}
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);

test('every size of a weight is that weight at one size to the browser', () => {
  const g = oneFont(new Ctx());
  for (let px = 13; px < 90; px++) { g.font = `800 ${px}px system-ui`; near(g.measureText('LAST BALL').width, 9 * px * 0.5); }
  assert.deepEqual([...g.met], [`800 ${SHAPE_PX}px system-ui`]);
  assert.equal(g.measured, 1, 'one width measured, whatever sizes are tried');
  assert.equal(g.font, '800 89px system-ui', 'the font reads back as it was set');
});

test('the text lands where, and as big as, it was asked for', () => {
  const g = oneFont(new Ctx());
  g.font = '900 38px system-ui';
  g.fillText('OUT', 120, 44);
  g.fillText('OUT', 120, 44, 50);
  g.save(); g.transform(1, 0, -0.12, 1, 10, 5); g.fillText('OUT', 0, 0); g.restore();
  const [a, b, c] = g.drawn;
  near(a.px, 38); near(a.x, 120); near(a.y, 44); assert.equal(a.w, undefined);
  near(b.w, 50);
  near(c.x, 10); near(c.y, 5); near(c.px, 38);
  assert.deepEqual(g._.m, [1, 0, 0, 1, 0, 0], 'the transform is left as it was');
});

test('letter spacing keeps its size in canvas pixels, and is the caller\'s again after restore()', () => {
  const g = oneFont(new Ctx());
  g.font = '800 40px system-ui';
  g.save();
  g.letterSpacing = '3.2px';
  near(g.measureText('NEED').width, 4 * (20 + 3.2), 1e-3);
  g.fillText('NEED', 0, 0);
  near(g.drawn[0].ls, 3.2, 1e-3);
  g.font = '600 20px system-ui';
  near(g.measureText('NEED').width, 4 * (10 + 3.2), 1e-3);
  g.restore();
  assert.equal(g.font, '800 40px system-ui');
  near(g.measureText('NEED').width, 4 * 20);
  g.fillText('NEED', 0, 0);
  near(g.drawn[1].ls, 0); near(g.drawn[1].px, 40);
});

test('a stand-in canvas without a real context is left alone', () => {
  const plain = { measureText: () => ({ width: 1 }) };
  assert.equal(oneFont(plain), plain);
  assert.equal(oneFont(null), null);
  const g = new Ctx();
  assert.equal(oneFont(oneFont(g)), g);
});
