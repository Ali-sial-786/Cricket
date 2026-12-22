// What the AI striker does once he has played his shot: node tools/strokes/after.mjs [run|off|dot] [name,...]
//   run  he sets off for a run, off  he is out and walks off, dot  no run: back on guard, standing up between balls, and
//   into his stance again for the next one (lib.mjs, after())
// Per case, from contact on: how far the bat goes into his body at most (cm, where, when), how far it is from his right
// hand (cm: 7-10 is a hold), the fastest joint, the bat (deg a frame), his head (cm a frame), and his hips: the furthest
// round from side-on and the fastest turn (deg a frame).
import fs from 'node:fs';
import { load, play, after, depths, facing } from './lib.mjs';
const how = ['run', 'off', 'dot'].includes(process.argv[2]) ? process.argv[2] : 'run', names = (process.argv[3] || '').split(',').filter(Boolean);
const all = JSON.parse(fs.readFileSync(new URL('cases.json', import.meta.url)));
const M = await load(), V = () => new M.THREE.Vector3(), deg = (a, b) => a.angleTo(b) * 180 / Math.PI, f1 = (x) => x.toFixed(1).padStart(5);
const top = (w, v, ...at) => { if (v > w[0]) w.splice(0, 3, v, ...at); };
console.log(`${how}: stroke        deep cm  part     at | bat-hand cm  at | joint deg/frame     at | bat deg  at | head cm  at | hips face  deg/frame  at`);
let worst = -99;
for (const [n, L] of Object.entries(all)) {
  if (names.length && !names.includes(n)) continue;
  L.forEach((c, k) => {
    const W = { deep: [-99, 0, ''], hold: [0, 0], joint: [0, 0, ''], bat: [0, 0], head: [0, 0], turn: [0, 0] };
    let prev = null, face = 0;
    play(M, c, ({ d, h, bat, ai }) => {
      if (d < 0.02) return;
      for (const [part, g] of Object.entries(depths(M, h, bat, ai.geom))) top(W.deep, g * 100, d, part);
      top(W.hold, h.worldPos('handR', V()).distanceTo(bat.position) * 100, d);
      const f = { q: h.boneList.map((b) => (b.name === 'hips' ? b.getWorldQuaternion(new M.THREE.Quaternion()) : b.quaternion.clone())), b: bat.quaternion.clone(), hd: h.worldPos('head', V()), hips: facing(M, h, 'hips') };
      if (Math.abs(f.hips) > Math.abs(face)) face = f.hips;
      if (prev) {
        f.q.forEach((q, i) => top(W.joint, deg(q, prev.q[i]), d, h.boneList[i].name));
        top(W.bat, deg(f.b, prev.b), d); top(W.head, f.hd.distanceTo(prev.hd) * 100, d); top(W.turn, Math.abs(((f.hips - prev.hips + 540) % 360) - 180), d);
      }
      prev = f;
    }, { tEnd: { run: 1.4, off: 2.6, dot: 5 }[how], before: after(M, how) });
    worst = Math.max(worst, W.deep[0]);
    const s = (w) => `${f1(w[0])}${w.length > 2 ? ' ' + String(w[2]).padEnd(9) : ''} ${w[1].toFixed(2).padStart(5)}`;
    console.log(`${(n + ' ' + k).padEnd(18)} ${s(W.deep)} | ${s(W.hold)} | ${s(W.joint)} | ${s(W.bat)} | ${s(W.head)} | ${f1(face)} ${s(W.turn)}`);
  });
}
console.log('deepest', worst.toFixed(1), 'cm');
