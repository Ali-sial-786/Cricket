// Text on the canvases redrawn in play, shaped at one size a weight and scaled where it is drawn.
//
// The first time a browser meets a font size it builds that size's metrics: 0.4-6 ms here, several times
// that on the headset, in the frame that wanted it. The panels fit their text by trying one size after
// another and used some 200 of them (weights and sizes together); a list of them was met at load, but it
// never held them all ("DEFENDED" across the big screen tried five new ones), and the browser forgets the
// sizes it has not used lately, so a match kept meeting new ones at a wicket, a four, a result.
//
// oneFont(g) gives a 2D context its own `font`, `letterSpacing`, `measureText` and `fillText` in front of
// the browser's. Callers use them as ever ('800 38px ...'); underneath, the browser only ever sees that
// weight and family at SHAPE_PX, a width is the width there times size / SHAPE_PX (measured once, whatever
// sizes are tried), and the text is drawn through a scale. The letters themselves are still drawn at their
// real size (the scale is part of the canvas transform), so they are as sharp as before.
export const SHAPE_PX = 100;

const SIZE = /(\d+(?:\.\d+)?)px/;
const MEMO = 4000;           // (remembered widths a canvas; past it they are measured afresh)

export function oneFont(g) {
  const P = g && Object.getPrototypeOf(g);
  const F = P && Object.getOwnPropertyDescriptor(P, 'font');
  if (!F || !F.set || g.isOneFont) return g;            // (a stand-in for a canvas, or done already)
  const L = Object.getOwnPropertyDescriptor(P, 'letterSpacing');
  const save = P.save, restore = P.restore, transform = P.transform, fill = P.fillText, measure = P.measureText;
  const looks = new Map(), widths = new Map(), sizes = new Map();
  const look = (font) => {
    let l = looks.get(font);
    if (!l) {
      const m = SIZE.exec(font), px = m ? +m[1] : SHAPE_PX;
      l = { font, native: m ? font.replace(SIZE, `${SHAPE_PX}px`) : font, k: px > 0 ? px / SHAPE_PX : 1 };
      looks.set(font, l);
    }
    return l;
  };
  // What the caller has set (now, ls: the letter spacing in px at the caller's size) and what the browser
  // holds (nFont, nLs), both kept through save() / restore().
  let now = look(F.get.call(g)), ls = 0, nFont = null, nLs = '0px';
  const stack = [];
  const spacing = () => (ls ? `${+(ls / now.k).toFixed(3)}px` : '0px');
  const ready = () => {
    if (nFont !== now.native) { F.set.call(g, now.native); nFont = now.native; }
    if (L) { const s = spacing(); if (s !== nLs) { L.set.call(g, s); nLs = s; } }
  };
  Object.defineProperty(g, 'font', { configurable: true, get: () => now.font, set: (v) => { if (v !== now.font) now = look(v); } });
  if (L) Object.defineProperty(g, 'letterSpacing', { configurable: true, get: () => `${ls}px`, set: (v) => { ls = parseFloat(v) || 0; } });
  g.save = () => { stack.push(now, ls, nFont, nLs); save.call(g); };
  g.restore = () => {
    if (stack.length) { nLs = stack.pop(); nFont = stack.pop(); ls = stack.pop(); now = stack.pop(); }
    restore.call(g);
  };
  g.measureText = (text) => {
    const key = `${now.font}|${ls}|${text}`;
    let m = sizes.get(key);
    if (m === undefined) {
      const wk = `${now.native}|${spacing()}|${text}`;
      let w = widths.get(wk);
      if (w === undefined) {
        ready();
        w = measure.call(g, text).width;
        if (widths.size > MEMO) widths.clear();
        widths.set(wk, w);
      }
      m = { width: w * now.k };
      if (sizes.size > MEMO) sizes.clear();
      sizes.set(key, m);
    }
    return m;
  };
  g.fillText = (text, x, y, maxWidth) => {
    ready();
    save.call(g);
    transform.call(g, now.k, 0, 0, now.k, x, y);
    if (maxWidth === undefined) fill.call(g, text, 0, 0); else fill.call(g, text, 0, 0, maxWidth / now.k);
    restore.call(g);
  };
  g.isOneFont = true;
  return g;
}
