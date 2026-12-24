// The mouse's pull and cut (CROSS in src/xr/input.js), from the computer batter's own: node tools/strokes/cross.mjs [--write]
// His bat through one of his pulls and one of his cuts (cases.json), by how far its toe has come round (rad along its way, 0 as
// the ball is met) and not by time: the pointer says when. Run it again when his strokes change (strokes.js).
import fs from 'node:fs';
import { load, play } from './lib.mjs';

const FROM = { pull: ['pull', 3], cut: ['square_cut', 0] };
const SWEET = 0.62, OUT = 0.06;      // m down the bat from where the hands are, and out from there to the middle of a ball on its face (physics/bat.js)
// the pointer's swing (rad; 0: at the ball) -> how far round his bat is: a little quicker than the pointer, as arms at full stretch are
const ROUND = { pull: [[-2.15, -2.5], [-1.75, -2.1], [-1.4, -1.68], [-1.05, -1.25], [-0.7, -0.82], [-0.35, -0.4], [0, 0], [0.35, 0.4], [0.7, 0.83], [1.05, 1.3], [1.4, 1.8], [1.75, 2.35], [2.15, 2.95]],
  cut: [[-2.15, -2.0], [-1.75, -1.75], [-1.4, -1.5], [-1.05, -1.18], [-0.7, -0.8], [-0.35, -0.4], [0, 0], [0.35, 0.4], [0.7, 0.83], [1.05, 1.3], [1.4, 1.8], [1.75, 2.35], [2.15, 2.95]] };

export async function crossWays(M) {
  const { THREE } = M, CASES = JSON.parse(fs.readFileSync(new URL('cases.json', import.meta.url))), V = () => new THREE.Vector3(), out = {};
  for (const [kind, [name, n]] of Object.entries(FROM)) {
    const F = [], Q = new THREE.Quaternion(), p = V();
    play(M, CASES[name][n], ({ d, bat }) => { if (d > -0.35 && d < 0.75) F.push({ d, toe: V().set(0, -1, 0).applyQuaternion(bat.quaternion), q: bat.quaternion.clone(), p: bat.position.clone(), s: 0 }); }, { tEnd: 0.8, hz: 576 });
    const c = F.findIndex((f) => f.d >= -1e-6), ball = F[c].p.clone().addScaledVector(F[c].toe, SWEET).addScaledVector(V().set(0, 0, 1).applyQuaternion(F[c].q), OUT);
    for (let i = c + 1; i < F.length; i++) F[i].s = F[i - 1].s + F[i].toe.angleTo(F[i - 1].toe);
    for (let i = c - 1; i >= 0; i--) F[i].s = F[i + 1].s - F[i].toe.angleTo(F[i + 1].toe);
    let was = null;
    out[kind] = ROUND[kind].map(([a, s]) => {
      let i = 0; while (i < F.length - 2 && F[i + 1].s < s) i++;
      const A = F[i], B = F[i + 1], u = Math.min(1, Math.max(0, (s - A.s) / Math.max(1e-9, B.s - A.s)));
      p.lerpVectors(A.p, B.p, u).sub(ball); Q.slerpQuaternions(A.q, B.q, u); if (was && was.dot(Q) < 0) Q.set(-Q.x, -Q.y, -Q.z, -Q.w); was = Q.clone();
      return [a, p.x, p.y, p.z, Q.x, Q.y, Q.z, Q.w].map((v, k) => +v.toFixed(k ? 3 : 2));
    });
  }
  return out;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const out = await crossWays(await load());
  for (const [kind, rows] of Object.entries(out)) console.log(`${kind}: ${JSON.stringify(rows)}`);
  if (process.argv.includes('--write')) {
    const file = new URL('../../src/xr/input.js', import.meta.url); let src = fs.readFileSync(file, 'utf8');
    for (const [kind, rows] of Object.entries(out)) {
      const at = src.indexOf('export const CROSS'), k = src.indexOf(`  ${kind}Way: [`, at), end = src.indexOf(']],', k);
      if (at < 0 || k < 0 || end < 0) throw new Error(`no CROSS.${kind}Way in input.js`);
      src = `${src.slice(0, k)}  ${kind}Way: [${rows.map((r) => `[${r.join(', ')}]`).join(', ')}],${src.slice(end + 3)}`;
    }
    fs.writeFileSync(file, src); console.log('written to src/xr/input.js');
  }
}
