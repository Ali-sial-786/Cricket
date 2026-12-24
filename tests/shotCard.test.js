// The shot card's place on the board (src/ui/shotCard.js), with a stand-in for the canvas that only measures and notes
// what is written where: nothing under the board's edge, nothing cut off, what matters most first when there is little room.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawShot, cardRows, CARD_ROW } from '../src/ui/shotCard.js';
import { UI_OVERFLOW } from '../src/ui/panel.js';
import { FIX, TIPS, tipOf, words } from '../src/game/timing.js';

const F = 38, W = 728;
function board() {
  const out = [], S = { font: '500 38px x', textAlign: 'left', textBaseline: 'middle' }, px = () => +/([\d.]+)px/.exec(S.font)[1];
  const c = new Proxy(S, {
    get(t, k) {
      if (k === 'measureText') return (s) => ({ width: String(s).length * px() * 0.5 });
      if (k === 'fillText') return (s, x, y) => out.push({ s: String(s), x: S.textAlign === 'right' ? x - s.length * px() * 0.5 : x, y, px: px(), w: String(s).length * px() * 0.5 });
      if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
      return k in t ? t[k] : () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return { c, out };
}
const draw = (d, room = 320) => { const { c, out } = board(); drawShot(c, d, { x: 26, y: 100, w: W, floor: 100 + room, F }); return { out, says: out.map((o) => o.s).join('|'), room }; };
const hit = (o = {}) => ({ hit: true, across: 0, along: 0, spot: 'middle', when: 'late', late: 0.05, share: 0.6, v: 9, ...o });
const NUM = ['125 km/h · extra cover · 42° up · 81 m', '125 km/h · extra cover · 42° · 81 m', '125 km/h · extra cover · 81 m', '125 km/h · 81 m'];
const nets = { sub: 'Machine: 130 km/h · good · middle', last: '130 km/h · good (6.5 m) · middle', detail: '', footer: 'Mouse: bat · Space: next ball · Shift step out · S sweep · Esc menu' };
const shot = (read = hit(), lines = [FIX.late, NUM], tip) => ({ read, what: words(read).what, lines, tip });

test('all of it in the nets: the bar, the words, what to do, the numbers, the controls; not the ball the machine was set to', () => {
  const { out, says } = draw({ ...nets, shot: shot() });
  for (const t of ['early', 'late', 'Out of the middle, late', FIX.late, 'Mouse: bat']) assert.ok(says.includes(t), t);
  assert.ok(NUM.some((n) => says.includes(n)));
  assert.ok(!says.includes('good (6.5 m)'), 'the machine line says it');
  assert.ok(draw({ ...nets, last: '122 km/h · full (4.1 m) · off stump', shot: shot() }).says.includes('full (4.1 m) · off stump'), 'another ball than it was set to: told');
  for (const o of out) assert.ok(o.px >= F, `${o.s} at ${o.px}`);
});

test('whatever the room: inside the board, no two lines on each other, and what happened is always there', () => {
  for (const room of [92, 130, 150, 176, 200, 240, 280, 320, 360]) for (const tip of ['', TIPS.early]) for (const detail of ['', 'New batter in: R. Tanaka']) for (const s of [shot(hit(), [FIX.late, NUM], tip), shot(hit({ when: 'push' }), [NUM], tip), shot({ hit: false, when: 'late', late: 0.09, gap: 0.03, side: '', v: 9 }, [FIX.late], tip)]) {
    const { out, says } = draw({ ...nets, detail, last: '86 km/h · off-break · good (5.1 m) · outside off', shot: s }, room), at = `room ${room} ${says}`;
    assert.ok(says.includes(s.what), at);
    for (const o of out) { assert.ok(o.y - o.px * 0.45 >= 100 - 2 && o.y + o.px * 0.45 <= 100 + room + 2, `${o.s}: ${at}`); assert.ok(o.x >= 25 && o.x + o.w <= 26 + W + 1, `${o.s} runs over: ${at}`); }
    const ys = [...new Set(out.map((o) => Math.round(o.y)))].sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= F - 1, `lines ${ys[i - 1]} and ${ys[i]}: ${at}`);
  }
});

test('with little room the coach comes before the controls, and a new batter before the ball', () => {
  const t = draw({ ...nets, shot: shot(hit(), [FIX.late, NUM], TIPS.early) }).says;
  assert.ok(t.includes('You are through') && !t.includes('Mouse: bat'));
  const n = draw({ ...nets, sub: '', last: '86 km/h · off-break · good (5.1 m) · outside off', detail: 'New batter in: R. Tanaka', shot: shot(hit(), [NUM]) }, 200).says;
  assert.ok(n.includes('New batter in') && !n.includes('off-break'));
});

test('every word it can say fits its line', () => {
  UI_OVERFLOW.length = 0;
  for (const f of Object.values(FIX)) draw({ ...nets, shot: shot(hit(), [f, NUM]) });
  for (const k of Object.keys(TIPS)) for (const xr of [true, false]) { assert.ok(!/[{}]/.test(tipOf(k, xr))); draw({ ...nets, shot: shot(hit(), [FIX.late, NUM], tipOf(k, xr)) }); }
  for (const spot of ['middle', 'edge', 'high', 'low']) for (const when of ['late', 'early', 'time', 'push']) for (const e of ['outside', 'inside', 'top', 'bottom', 'glove', 'toe']) draw({ ...nets, shot: { read: hit({ spot, when }), what: words(hit({ spot, when }), e).what, lines: [NUM] } });
  assert.deepEqual(UI_OVERFLOW.map((o) => o.text), []);
  assert.equal(cardRows(shot()), 4); assert.ok(CARD_ROW >= F + 4);
});
