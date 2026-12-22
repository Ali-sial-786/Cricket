// The coaching video's batter as a player in the headset: head and hands from his tracked ears and wrists
// (tools/video_shots/takes.json), as entries for PlayerBodyView.update. Pure JS (no three.js).
import fs from 'node:fs';
import { batQuat } from '../../tests/battingTracks.js';
import { coachingFrames } from '../harness_scenarios/vrshots.mjs';

// label (spaces as _) -> { trk, contact (s, on the track's clock), eye (m, standing), ev }
export function coachTracks({ hz = 72, t0 = 40, tail = 1.2 } = {}) {
  const { fps, takes } = JSON.parse(fs.readFileSync(new URL('../video_shots/takes.json', import.meta.url))), out = {};
  for (const take of takes) {
    const F = coachingFrames(take), ev = take.events, trk = [], end = (F.length - 1) / fps, sweepy = /sweep/.test(take.label);
    const eye = F.slice(0, 5).reduce((s, f) => s + f.head[1], 0) / 5 + 0.08;
    for (let i = 0; i / hz <= end + tail; i++) {
      const t = i / hz, x = Math.min(F.length - 1.001, t * fps), j = Math.floor(x), k = x - j, L = (n) => F[j][n].map((v, a) => v + (F[j + 1][n][a] - v) * k);
      const head = L('head'), hand = L('hand'), ax = L('ax'), l = Math.hypot(...ax); for (let a = 0; a < 3; a++) ax[a] /= l;
      const s = sweepy ? Math.min(1, Math.max(0, (t - ev.top + 0.35) / 0.2)) * (1 - Math.min(1, Math.max(0, (t - ev.finish - 0.5) / 0.3))) : 0;
      const sweep = s > 0.01 ? { k: s * s * (3 - 2 * s), slog: /slog/.test(take.label), reverse: /reverse/.test(take.label) } : null;
      trk.push({ t: t0 + t, dt: 1 / hz, bp: { x: hand[0], y: hand[1], z: hand[2] }, bq: batQuat([-ax[0], -ax[1], -ax[2]], Math.abs(ax[2]) > 0.98 ? [1, 0, 0] : [0, 0, -1]),
        head: { p: { x: head[0], y: head[1], z: head[2] }, q: { x: 0, y: 0, z: 0, w: 1 } }, off: null, extra: { sweep, hit: t >= ev.contact ? { t: t0 + ev.contact } : null, crease: null, live: t < ev.contact + 0.02 } });
    }
    out[take.label.replace(/ /g, '_')] = { trk, contact: t0 + ev.contact, eye, ev };
  }
  return out;
}
