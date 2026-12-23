// Measures every stroke in cases.json: node tools/strokes/audit.mjs [name,...] [-v]
//   deep    the furthest the bat goes into his body (cm), where and when (s from contact)
//   chest   which way the chest faces at the top / contact / its most turned (deg, 0 side-on, 90 chest on to the bowler)
//   hips    the same for the hips; jump: the fastest any joint turns (deg a frame at 72 Hz); bat: the bat (deg a frame)
//   grip    glove off the handle at most (cm); foot: skating of a planted foot at most (cm a frame); head: the furthest it goes in a frame
import fs from 'node:fs';
import { load, play, depths, facing } from './lib.mjs';
const names = (process.argv[2] || '').startsWith('-') ? [] : (process.argv[2] || '').split(',').filter(Boolean), verbose = process.argv.includes('-v');
const all = JSON.parse(fs.readFileSync(new URL('cases.json', import.meta.url)));
const M = await load(process.env.GAME_ROOT ? 'file://' + process.env.GAME_ROOT + '/' : undefined), V = () => new M.THREE.Vector3();
const f0 = (x) => x.toFixed(0).padStart(4), f1 = (x) => x.toFixed(1).padStart(5);
console.log('stroke             deep cm  part   at     >1cm | chest top/hit/max/min | hips hit/max | jump deg joint at | bat | grip | foot | head cm at   | head y hit');
for (const [n, L] of Object.entries(all)) {
  if (names.length && !names.includes(n)) continue;
  L.forEach((c, ci) => {
    let deep = [-1, '', 0], n1 = 0, prev = null, jump = [0, '', 0], batJ = 0, grip = 0, foot = 0, head = [0, 0], ch = [-999, 999], hp = -999, at = {}, headY = 0, over = {};
    const r = play(M, c, ({ d, i, h, bat, view, ai }) => {
      const D = depths(M, h, bat, ai.geom);
      for (const k in D) { if (D[k] > deep[0]) deep = [D[k], k, d]; if (D[k] > 0.01) (over[k] ||= []).push(+d.toFixed(2)); }
      if (Math.max(...Object.values(D)) > 0.01) n1++;
      const C = facing(M, h, 'chest'), H = facing(M, h, 'hips');
      if (i >= 0) { ch = [Math.max(ch[0], C), Math.min(ch[1], C)]; hp = Math.max(hp, H); }
      if (d <= -0.15) at.top = C; if (d <= 0.007) { at.hit = C; at.hh = H; headY = h.worldPos('head', V()).y; }
      const f = { q: h.boneList.map((b) => b.quaternion.clone()), b: bat.quaternion.clone(), L: h.worldPos('ankleL', V()), R: h.worldPos('ankleR', V()), hd: h.worldPos('head', V()) };
      if (prev) {
        f.q.forEach((q, k) => { const a = q.angleTo(prev.q[k]) * 180 / Math.PI; if (a > jump[0]) jump = [a, h.boneList[k].name, d]; });
        const hs = f.hd.distanceTo(prev.hd); if (hs > head[0] && i > 0) head = [hs, d];
        batJ = Math.max(batJ, f.b.angleTo(prev.b) * 180 / Math.PI);
        for (const s of ['L', 'R']) if (f[s].y < h.ankleHeight * h.root.scale.x + 0.012 && prev[s].y < h.ankleHeight * h.root.scale.x + 0.012) foot = Math.max(foot, Math.hypot(f[s].x - prev[s].x, f[s].z - prev[s].z));
      }
      grip = Math.max(grip, view.actor.gripErr || 0); prev = f;
    });
    console.log(`${(n + ' ' + ci).padEnd(18)} ${f1(deep[0] * 100)}  ${deep[1].padEnd(6)} ${deep[2].toFixed(2).padStart(5)} ${f0(n1)}  | ${f0(at.top ?? 0)}${f0(at.hit ?? 0)}${f0(ch[0])}${f0(ch[1])} | ${f0(at.hh ?? 0)}${f0(hp)} | ${f0(jump[0])} ${jump[1].padEnd(9)}${jump[2].toFixed(2).padStart(5)} | ${f0(batJ)} | ${f1(grip * 100)} | ${f1(foot * 100)} | ${f1(head[0] * 100)} ${head[1].toFixed(2).padStart(5)} | ${headY.toFixed(2)} ${r.hit ? r.hit.part : 'miss'}`);
    if (verbose) for (const k in over) console.log('      ', k, over[k].join(' '));
  });
}
