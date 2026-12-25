// The figures' saved states (what your own figure is worked out from again for a replay), copied. Plain JS (no three.js).
//
// Not structuredClone: a list it makes holds each of its numbers as an object of its own, and lists of the two kinds must not
// meet. Where one function is given both (three's Vector3.fromArray: a knee's last direction here, a column of a matrix there),
// the browser's compiler turns every list that comes by into the kind with objects: after a replay all the matrices of all the
// figures could be such lists, and every number written into one an object made and thrown away: 250 kB a frame, not 60. For
// the same reason there are no lists of lists, or of objects, in these states (tests/copyState.test.js).

// Plain data (objects, arrays, numbers, strings, booleans, null) copied into dst, reusing dst's objects and
// arrays where they are there to reuse: what structuredClone(src) gives, without making new ones each time.
const own = Object.prototype.hasOwnProperty;
const isObj = (v) => v !== null && typeof v === 'object';
// (what a copy held where src now has nothing - a null, a shorter array - kept for when src has one
// there again, so that it is filled in place, not made anew: dst -> { key: object } / [object])
const SPARE = new WeakMap();
function spare(o, k, v) { let sp = SPARE.get(o); if (!sp) SPARE.set(o, (sp = Array.isArray(o) ? [] : {})); sp[k] = v; }
function unspare(o, k) { const sp = SPARE.get(o), v = sp ? sp[k] : undefined; if (!v) return null; sp[k] = null; return v; }
export function copyInto(dst, src) {
  if (!isObj(src)) return src;
  if (Array.isArray(src)) {
    // (a new one is src.slice(), so that its numbers are held unboxed as src's are; its own objects and arrays made anew)
    if (!Array.isArray(dst)) { const n = src.slice(); for (let i = 0; i < n.length; i++) if (isObj(n[i])) n[i] = copyInto(null, n[i]); return n; }
    for (let i = src.length; i < dst.length; i++) if (isObj(dst[i])) spare(dst, i, dst[i]);
    if (dst.length !== src.length) dst.length = src.length;
    for (let i = 0; i < src.length; i++) {
      const sv = src[i], dv = dst[i];
      if (isObj(sv)) dst[i] = copyInto(isObj(dv) ? dv : unspare(dst, i), sv);
      else { if (isObj(dv)) spare(dst, i, dv); dst[i] = sv; }
    }
    return dst;
  }
  const o = isObj(dst) && !Array.isArray(dst) ? dst : null;
  if (!o) {
    // (a new one is a copy of src's own shape, {...src}, so its numbers are held as src's are: a {} filled
    // key by key goes over to a dictionary past a dozen keys, and every number put in it later is a new
    // object kept as long as the copy is; its own objects and arrays made anew)
    const n = { ...src };
    for (const k in n) { const v = n[k]; if (isObj(v)) n[k] = copyInto(null, v); }
    return n;
  }
  for (const k in o) if (!own.call(src, k)) { if (isObj(o[k])) spare(o, k, o[k]); delete o[k]; }
  for (const k in src) {
    if (!own.call(src, k)) continue;
    const sv = src[k], dv = o[k];
    if (isObj(sv)) o[k] = copyInto(isObj(dv) ? dv : unspare(o, k), sv);
    else { if (isObj(dv)) spare(o, k, dv); o[k] = sv; }
  }
  return o;
}
export const copyOf = (src) => copyInto(null, src);
