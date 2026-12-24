// The sounds are made while the page loads and asleep until somebody clicks (src/audio/sfx.js make, init; samples.js preload):
// the click only wakes them, and before it nothing is played, counted or asked for. No Web Audio here: a stand-in context.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sfx } from '../src/audio/sfx.js';
import { Samples } from '../src/audio/samples.js';
import { onMirror, setMirror } from '../src/game/hands.js';

const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
const node = (extra = {}) => new Proxy({ connect: (to) => to, disconnect() {}, start() {}, stop() {}, ...extra }, { get: (o, k) => (k in o ? o[k] : (o[k] = param())), set: (o, k, v) => { o[k] = v; return true; } });
let made = [];
function context() {
  const c = { state: 'running', currentTime: 0, sampleRate: 4000, destination: node(), listener: node(), calls: [], started: 0 };
  c.suspend = () => { c.calls.push('suspend'); c.state = 'suspended'; return Promise.resolve(); };
  c.resume = () => { c.calls.push('resume'); c.state = 'running'; return Promise.resolve(); };
  c.createBuffer = (n, len, sr) => { const d = Array.from({ length: n }, () => new Float32Array(len)); return { length: len, duration: len / sr, sampleRate: sr, numberOfChannels: n, getChannelData: (i) => d[i] }; };
  made.push(c);
  return new Proxy(c, { get: (o, k) => (k in o ? o[k] : /^create/.test(String(k)) ? () => node({ start() { o.started++; } }) : undefined), set: (o, k, v) => { o[k] = v; return true; } });
}
function withContext(f) { made = []; globalThis.AudioContext = context; try { return f(); } finally { delete globalThis.AudioContext; } }

test('made while loading: everything there, asleep; the click makes nothing and wakes it', () => withContext(() => {
  const s = new Sfx();
  s.make();
  assert.equal(made.length, 1); const c = made[0];
  assert.ok(s.ctx && s.bus && s.noiseBuf && s.pinkBuf && s.near && s.far, 'all there');
  assert.equal(c.state, 'suspended'); assert.ok(!s.awake && !s.ok, 'and no sound yet');
  const before = c.started; s.ui('click'); s.batCrack(0.9, 20); assert.equal(c.started, before, 'nothing is played before the click');
  const bus = s.bus, noise = s.noiseBuf;
  s.init();
  assert.equal(made.length, 1); assert.equal(s.bus, bus); assert.equal(s.noiseBuf, noise);
  assert.ok(s.awake && s.ok); assert.deepEqual(c.calls, ['suspend', 'resume']);
  s.ui('click'); assert.ok(c.started > before, 'now it plays');
  s.init(); assert.deepEqual(c.calls, ['suspend', 'resume'], 'later clicks: nothing to do');
}));

test('with the sound switched off it stays asleep through the click, and is woken when it is switched on', () => withContext(() => {
  const s = new Sfx(); s.setEnabled(false); s.make();
  const c = made[0];
  s.setEnabled(true); s.setEnabled(false); assert.deepEqual(c.calls, ['suspend'], 'the setting wakes nothing before the click');
  s.init(); assert.equal(c.state, 'suspended'); assert.ok(s.awake && !s.ok);
  s.setEnabled(true); assert.equal(c.state, 'running'); assert.ok(s.ok);
  s.setEnabled(false); assert.equal(c.state, 'suspended');
}));

test('no browser sound: nothing to make, nothing fails', () => {
  const s = new Sfx(); s.make(); s.init(); s.setEnabled(true); s.ui('click');
  assert.ok(!s.ctx && !s.awake && !s.ok);
});

test('the files come a few at a time, and none is played before the click', async () => {
  const s = withContext(() => { const x = new Sfx(); x.make(); return x; }), S = new Samples(s);
  let now = 0, most = 0, all = 0;
  S._load = async (n) => { now++; most = Math.max(most, now); all++; await new Promise((r) => setTimeout(r, 1)); now--; const b = s.ctx.createBuffer(1, 400, 4000); S.buffers.set(n, b); return b; };
  const names = Object.keys(S.files).filter((n) => n !== 'crowd_bed'), n = await S.preload(names);
  assert.equal(n, names.length); assert.ok(all >= names.length); assert.ok(most <= 3, `${most} at once`);
  assert.equal(S.play('bat_sweet'), false, 'before the click: no');
  s.init(); assert.notEqual(S.play('bat_sweet'), false, 'after it: yes');
});

test('whoever listens for the change of hands can stop listening', () => {
  const heard = [], off = onMirror((on) => heard.push(on));
  setMirror(true); setMirror(false); off(); off(); setMirror(true); setMirror(false);
  assert.deepEqual(heard, [true, false]);
});
