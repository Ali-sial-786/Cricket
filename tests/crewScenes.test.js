// The four batters' figures when a scene takes the stage (src/render/crew.js gone, pair; ceremony.js: the change of innings, the
// result): whoever was still walking off is off, and no figure is asked to walk by two at once. (The last wicket of an innings sent
// a man off, the change of innings then borrowed him for the pair walking out, and his way off failed in every frame of it.)
// Needs three.js (npm install); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';

let THREE = null;
try { THREE = await import('three'); } catch { THREE = null; }
const skip = THREE ? false : 'three.js is not installed (npm install)';

const figure = (name) => ({ name, visible: true, pos: { x: 0.3, z: -0.4 }, heading: 0, speed: 0, task: null, turnToward() {}, h: { replayVisible: true, fade: 1, setFade(k) { this.fade = k; }, setTeam() {} } });
async function crew() {
  const { BatterCrew } = await import('../src/render/crew.js');
  const [a, b, c, d] = ['striker', 'non-striker', 'spare 1', 'spare 2'].map(figure);
  const g = { batterView: { actor: a, shown: true, blend: null }, nonStrikerView: { actor: b, visible: true }, umpires: { list: [] } };
  // (its own four figures need a page to be made in: these stand for them)
  const C = Object.create(BatterCrew.prototype);
  Object.assign(C, { g, spares: [c, d], all: [a, b, c, d], leaving: [], pending: null, team: 'home', obs: [], obsPool: [], obstacles: () => [] });
  c.visible = d.visible = false;
  const off = (f) => { f.task = { kind: 'off', to: { x: 40, z: 5 }, speed: 2, tol: 0.3, face: null, age: 0 }; f.visible = true; C.leaving.push(f); };
  return { C, g, a, b, c, d, off };
}

test('walking off when a scene begins: gone, and nobody walks him any further', { skip }, async () => {
  const { C, c, off } = await crew();
  off(c); C.advanceLeaving(0.05); assert.ok(c.pos.x !== 0.3 || c.pos.z !== -0.4 || c.speed > 0, 'he is on his way');
  C.gone();
  assert.ok(!c.visible && !c.h.replayVisible && c.task === null && c.h.fade === 1); assert.equal(C.leaving.length, 0);
  C.advanceLeaving(0.05);
});

test('the last man out has no one to come in for him: he stays the figure at the crease', { skip }, async () => {
  const { C, a, off } = await crew();
  off(a); C.gone();
  assert.ok(a.visible, 'for the scene to use or hide'); assert.ok(a.task === null && a.h.fade === 1);
});

test('the pair for a scene is the two who are not at the crease, whoever that is by now, free of their way off', { skip }, async () => {
  const { C, g, a, b, c, d, off } = await crew();
  assert.deepEqual(C.pair().map((f) => f.name), ['spare 1', 'spare 2']);
  // a wicket: the new man is one of the spares, and the one who is out walks off
  g.batterView.actor = c; off(a);
  const p = C.pair();
  assert.deepEqual(p.map((f) => f.name), ['striker', 'spare 2']); assert.equal(C.leaving.length, 0);
  for (const f of p) f.task = null;                        // (what the scene does with them)
  for (let i = 0; i < 5; i++) C.advanceLeaving(0.05);      // (and the crew goes on)
  assert.ok(![b, c].some((f) => p.includes(f)));
  void d;
});

test('the scenes ask the crew for them', async () => {
  const src = await (await import('node:fs/promises')).readFile(new URL('../src/game/ceremony.js', import.meta.url), 'utf8');
  const fn = (name) => { const i = src.search(new RegExp(`\\n  ${name}\\(`)), j = src.indexOf('\n  }\n', i); return src.slice(i, j); };
  assert.ok(/cr\.pair\(\)/.test(fn('guard')) && !/spares/.test(fn('guard')), 'the change of innings');
  for (const f of ['clearForMenu', 'resultScene']) assert.ok(/crew\.gone\(\)/.test(fn(f)), f);
});
