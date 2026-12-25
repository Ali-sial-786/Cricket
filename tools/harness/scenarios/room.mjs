// The room round the emulated headset (IWER has a floor without walls and no Meta button): the play area the browser tells
// the page of, where you stand in it, and the headset's own reset. For other scenarios, after `import { room } from './room.mjs'`:
//
//   await room(page, { poly });                before the headset is entered: poly [[x, z], …], the boundary on the floor (m), or null for none
//   window.__room.stand(x, z, yaw, dy)         in the page: your head there in the room, level, turned yaw rad to the left; your
//                                              controllers with you
//   window.__room.walk(x, z, yaw, dy)          there on foot, as fast as people go (frames are stepped meanwhile)
//   window.__room.lose(dx, dz, turn)           tracking lost and found again: all poses jump by so much, nobody has asked for it
//   window.__room.reset({ lag, event })        the Meta button held: the page is told (event: false -- some browsers do not), and `lag`
//                                              frames later the poses come in the new space, with you at its origin, facing -Z
//   window.__room.tick()                       before every frame that is stepped while a reset is on its way
//   window.__room.crease()                     where the crease is in the room just now: { x, z, yaw } of your place at the end you
//                                              are at, and the way the pitch goes from it (rad to the left of the room's own -Z)
//   window.__room.edge(x, z)                   m from a point of the room to its nearest edge (negative: outside)
export async function room(page, { poly = [[-1.3, -1.5], [1.3, -1.5], [1.3, 1.5], [-1.3, 1.5]] } = {}) {
  await page.evaluate(async (poly) => {
    const { MIRROR } = await import(new URL('src/game/hands.js', document.baseURI).href);       // (a left-hander's game: the ground's mirror)
    const d = window.__xrDevice, S = window.XRSession.prototype, ask = S.requestReferenceSpace;
    const inner = (sp) => { for (const k of Object.getOwnPropertySymbols(sp)) if (sp[k] && sp[k].offsetMatrix) return sp[k]; return null; };
    const R = window.__room = { poly, local: null, bounded: null, due: -1, next: null, told: 0 };
    S.requestReferenceSpace = async function (type) {
      const sp = await ask.call(this, type);
      if (type === 'local-floor') R.local = sp;
      if (type === 'bounded-floor') {
        if (!R.poly) throw new DOMException('no play area', 'NotSupportedError');
        R.bounded = sp;
        Object.defineProperty(sp, 'boundsGeometry', { get: () => R.poly.map(([x, z]) => new DOMPointReadOnly(x, 0, z, 1)) });
      }
      return sp;
    };
    const yawOf = (q) => { const x = -2 * (q.x * q.z + q.w * q.y), z = -(1 - 2 * (q.x * q.x + q.y * q.y)); return Math.atan2(-x, -z); };
    R.stand = (x, z, yaw = 0, dy = 0, pitch = 0) => {
      const h = 1.62 + dy, c = Math.cos(yaw), s = Math.sin(yaw), q = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], p = [Math.sin(pitch / 2), 0, 0, Math.cos(pitch / 2)];
      d.position.set(x, h, z);
      d.quaternion.set(q[3] * p[0], q[1] * p[3], -q[1] * p[0], q[3] * p[3]);
      for (const [k, ox] of [['left', -0.2], ['right', 0.2]]) { const o = d.controllers[k]; o.position.set(x + ox * c - 0.3 * s, h - 0.5, z - ox * s - 0.3 * c); o.quaternion.set(q[0], q[1], q[2], q[3]); }
    };
    R.walk = (x, z, yaw = 0, dy = 0, pitch = 0) => {
      const a = R.head(), h0 = d.position.y - 1.62, p0 = R.pitch || 0; let t = yaw - a.yaw; t -= 2 * Math.PI * Math.round(t / (2 * Math.PI));
      const n = Math.ceil(72 * Math.max(0.25, 1.6 * Math.hypot(x - a.x, z - a.z) / 1.4, 1.6 * Math.abs(t) / 3.5));
      for (let i = 1; i <= n; i++) { const u = i / n, k = u * u * (3 - 2 * u); R.stand(a.x + (x - a.x) * k, a.z + (z - a.z) * k, a.yaw + t * k, h0 + (dy - h0) * k, p0 + (pitch - p0) * k); R.step(1); }
      R.pitch = pitch;
    };
    R.lose = (dx, dz, turn) => { const m = inner(R.local).offsetMatrix, a = Math.atan2(m[8], m[0]) + turn, c = Math.cos(a), s = Math.sin(a); m[0] = c; m[2] = -s; m[8] = s; m[10] = c; m[12] += dx; m[14] += dz; };
    R.head = () => ({ x: d.position.x, z: d.position.z, yaw: yawOf(d.quaternion) });
    const jump = () => {
      const m = inner(R.local).offsetMatrix, h = R.next, c = Math.cos(h.yaw), s = Math.sin(h.yaw);
      m[0] = c; m[2] = -s; m[8] = s; m[10] = c; m[12] = h.x; m[14] = h.z;
      R.due = -1;
    };
    R.reset = ({ lag = 0, event = true } = {}) => {
      R.next = R.head();
      if (event) { R.told++; R.local.dispatchEvent(new Event('reset')); }
      if (lag > 0) R.due = lag; else jump();
    };
    R.tick = () => { if (R.due > 0 && --R.due === 0) jump(); };
    R.step = (n) => { for (let i = 0; i < n; i++) { R.tick(); window.__step(1); } };
    // the room -> the page's own floor space -> the ground
    R.toWorld = (x, z) => {
      const m = inner(R.local).offsetMatrix, dx = x - m[12], dz = z - m[14], lx = (m[0] * dx + m[2] * dz) * (MIRROR.on ? -1 : 1), lz = m[8] * dx + m[10] * dz;
      const g = window.__game, a = g.rig.rotation.y, c = Math.cos(a), s = Math.sin(a);
      return { x: g.rig.position.x + lx * c + lz * s, z: g.rig.position.z - lx * s + lz * c };
    };
    R.crease = () => {
      const g = window.__game, o = R.toWorld(0, 0), e = R.toWorld(1, 0), f = R.toWorld(0, 1), bowl = g.end === 'bowling';
      const tx = bowl ? 0.75 : g.settings.guardX - 0.35, tz = bowl ? -19.6 : -1.05, wx = tx - o.x, wz = tz - o.z;
      const ex = e.x - o.x, ez = e.z - o.z, fx = f.x - o.x, fz = f.z - o.z, D = bowl ? 1 : -1;      // (the ground's own way down the pitch)
      return { x: wx * ex + wz * ez, z: wx * fx + wz * fz, yaw: Math.atan2(-(D * ez), -(D * fz)) };
    };
    R.edge = (x, z) => {
      let best = Infinity, inside = false; const P = R.poly;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const [ax, az] = P[j], [bx, bz] = P[i], ex = bx - ax, ez = bz - az, u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
        best = Math.min(best, Math.hypot(x - ax - u * ex, z - az - u * ez));
        if ((az > z) !== (bz > z) && x < ax + (z - az) / (bz - az) * ex) inside = !inside;
      }
      return inside ? best : -best;
    };
  }, poly);
}
