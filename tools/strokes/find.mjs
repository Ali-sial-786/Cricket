// Finds deliveries that bring out each stroke: node tools/strokes/find.mjs > tools/strokes/cases.json
import { load, start } from './lib.mjs';
const M = await load(), got = {}, N = 4;
const J = (a, b, k) => a + (b - a) * ((k * 0.61803398875) % 1);
for (let k = 1; k < 5000; k++) {
  const spin = k % 6 === 0;
  const c = { pace: Math.round(spin ? J(76, 92, k * 3) : J(118, 146, k * 3)), len: +J(1.7, 11.5, k * 7).toFixed(2), line: +J(-0.45, 0.6, k * 11).toFixed(2), aggr: +J(0.2, 0.95, k * 13).toFixed(2), seed: k, charge: spin ? 1 : 0 };
  const s = start(M, c), p = s.plan(), n = M.strokeName({ ...p, leaveKind: M.leaveKind(p) });
  const L = got[n] ||= [];
  if (L.length >= N || (p.ex && p.ex.kind)) continue;
  if (p.away || p.pre) continue;
  L.push(c);
}
console.log('{\n' + Object.entries(got).map(([n, L]) => `  "${n}": [\n` + L.map((c) => '    ' + JSON.stringify(c)).join(',\n') + '\n  ]').join(',\n') + '\n}');
