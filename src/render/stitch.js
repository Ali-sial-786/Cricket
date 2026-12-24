// A figure's cloth without hairline cracks. The source cut the shirt along its painted panels (the number's place on the back,
// the yoke), and its simplifier then left one long edge on one side of a cut and two or three short ones on the other. Flat they
// close; as soon as the cloth bends a corner in the middle of a long edge leaves it by a hair, and the bright ground behind
// shows through: dotted boxes round the numbers. Here (at load, before the figure is shaped) the triangle with the long edge is
// cut at those corners, so both sides have the same ones, with the same bones and weights. Nothing is moved.
import * as THREE from 'three';

const NEAR = 2e-4;                     // m: a corner this close to an open edge lies on it
const SAME2 = 9e-10;                   // m^2: (0.03 mm) and this close to its end is that end
const keyOf = (P, v) => `${Math.round(P.getX(v) * 1e5)},${Math.round(P.getY(v) * 1e5)},${Math.round(P.getZ(v) * 1e5)}`;

// Edges with a triangle on one side only: [{ t (its triangle's first index), k (which edge of it), a, b (places) }], and each vertex's place.
export function openEdges(g) {
  const P = g.attributes.position, I = g.index.array, ids = new Map(), at = new Int32Array(P.count), E = new Map();
  for (let v = 0; v < P.count; v++) { const k = keyOf(P, v); let i = ids.get(k); if (i === undefined) ids.set(k, i = ids.size); at[v] = i; }
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = at[I[t + k]], b = at[I[t + (k + 1) % 3]];
    if (a === b) continue;
    const e = a < b ? a * 1048576 + b : b * 1048576 + a;
    E.set(e, E.has(e) ? null : { t, k, a, b });
  }
  return { edges: [...E.values()].filter(Boolean), at };
}

// Where a corner lies in the middle of an open edge: [{ t, k, on: [vertex, ...] in order along it }].
export function looseCorners(g, near = NEAR) {
  const { edges, at } = openEdges(g), P = g.attributes.position, I = g.index.array;
  // (one vertex for each place that open edges meet in, in a grid of 2 cm cells)
  const cell = 0.02, grid = new Map(), seen = new Set(), c = (x) => Math.floor(x / cell);
  for (const e of edges) for (const j of [0, 1]) {
    const v = I[e.t + (e.k + j) % 3];
    if (seen.has(at[v])) continue;
    seen.add(at[v]);
    const k = `${c(P.getX(v))},${c(P.getY(v))},${c(P.getZ(v))}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(v);
  }
  const out = [];
  for (const e of edges) {
    const A = I[e.t + e.k], B = I[e.t + (e.k + 1) % 3];
    const ax = P.getX(A), ay = P.getY(A), az = P.getZ(A), dx = P.getX(B) - ax, dy = P.getY(B) - ay, dz = P.getZ(B) - az, L2 = dx * dx + dy * dy + dz * dz;
    const on = [];
    const lo = [Math.min(0, dx) + ax, Math.min(0, dy) + ay, Math.min(0, dz) + az], hi = [Math.max(0, dx) + ax, Math.max(0, dy) + ay, Math.max(0, dz) + az];
    for (let i = c(lo[0] - near); i <= c(hi[0] + near); i++) for (let j = c(lo[1] - near); j <= c(hi[1] + near); j++) for (let k = c(lo[2] - near); k <= c(hi[2] + near); k++) {
      for (const v of grid.get(`${i},${j},${k}`) || []) {
        if (at[v] === e.a || at[v] === e.b) continue;
        const x = P.getX(v) - ax, y = P.getY(v) - ay, z = P.getZ(v) - az, u = (x * dx + y * dy + z * dz) / L2;
        if (u * u * L2 < SAME2 || (1 - u) * (1 - u) * L2 < SAME2 || u < 0 || u > 1) continue;      // (the edge's own end, but for rounding)
        const ox = x - u * dx, oy = y - u * dy, oz = z - u * dz;
        if (ox * ox + oy * oy + oz * oz < near * near) on.push({ v, u });
      }
    }
    if (on.length) out.push({ t: e.t, k: e.k, on: on.sort((p, q) => p.u - q.u) });
  }
  return out;
}

// Cut every such triangle at those corners. The new corners have the place, normal, bones and weights of the ones they meet (so
// whatever moves the one moves the other); the colour is what the edge has there, the kit's slot its own. Returns how many
// triangles there are more.
export function stitch(g, near = NEAR) {
  const before = g.index.count;
  for (let pass = 0; pass < 4; pass++) {                          // (three edges a triangle, and one to be sure)
    const loose = looseCorners(g, near);
    if (!loose.length) break;
    const cut = new Map();                                        // (one edge of a triangle a pass: the others in the next)
    for (const l of loose) if (!cut.has(l.t)) cut.set(l.t, l);
    const I = g.index.array, add = [], idx = [];
    const n0 = g.attributes.position.count;
    for (let t = 0; t < I.length; t += 3) {
      const l = cut.get(t);
      if (!l) { idx.push(I[t], I[t + 1], I[t + 2]); continue; }
      const A = I[t + l.k], B = I[t + (l.k + 1) % 3], C = I[t + (l.k + 2) % 3];
      let last = A;
      for (const { v, u } of l.on) { const n = n0 + add.length; add.push({ v, u, A, B }); idx.push(last, n, C); last = n; }
      idx.push(last, B, C);
    }
    for (const [name, a] of Object.entries(g.attributes)) {
      const S = a.itemSize, arr = new a.array.constructor((n0 + add.length) * S); arr.set(a.array);
      add.forEach(({ v, u, A, B }, i) => {
        const o = (n0 + i) * S, same = name === 'position' || name === 'normal' || name === 'skinIndex' || name === 'skinWeight';
        for (let k = 0; k < S; k++) arr[o + k] = same ? a.array[v * S + k] : name === 'kit' && k === 0 ? a.array[A * S] : a.array[A * S + k] * (1 - u) + a.array[B * S + k] * u;
      });
      g.setAttribute(name, new THREE.BufferAttribute(arr, S, a.normalized));
    }
    g.setIndex(new THREE.BufferAttribute(new (n0 + add.length > 65535 ? Uint32Array : Uint16Array)(idx), 1));
  }
  return (g.index.count - before) / 3;
}
