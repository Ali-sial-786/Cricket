// How the arms hold the bat, through every stroke: node tools/strokes/arms.mjs [name,...] [-v]
//   ai:NAME (cases.json)  track:NAME (tests/battingTracks.js)  mouse:NAME  button:NAME  coach:NAME (own.mjs); no name: all of them
// For the top (L) and the bottom (R) hand, at the times given (s from the ball being met; AT=... to choose them):
//   up     how far the elbow is above its wrist (deg the forearm slopes down onto the handle; < 0: the elbow hangs under the hand)
//   sh     how far the elbow is above its shoulder (cm)
//   ext    the wrist bent back (+) or folded (-), rad: to the thumb's side (+) or the little finger's (-), deg from the forearm's line
//   tw     the forearm turned from "thumb up" (deg; a real one goes about 80 either way)
//   out    how much of its length the arm is stretched out (1: straight)
//   turn   which way from the handle the wrist lies (deg; 0 the outside edge, 90 the spine): given the bat's own quaternion
// and after them the worst wrist bend and forearm turn anywhere in it. GAME_ROOT=<tree>: another version of the game.
import fs from 'node:fs';
import { load, play } from './lib.mjs';
import { buttonTrack, coachTracks, mouseTrack, movedTrack, MOUSE } from './own.mjs';
import { SHOTS, shotTrack } from '../../tests/battingTracks.js';

const DEG = 180 / Math.PI;
const CASES = JSON.parse(fs.readFileSync(new URL('cases.json', import.meta.url)));
// One arm of figure h as it holds the bat: see above; tw: hinge of the elbow to the hand's own way round.
export function armOf(THREE, h, side, batQ = null) {
  const V = () => new THREE.Vector3(), S = h.worldPos('shoulder' + side, V()), E = h.worldPos('elbow' + side, V()), W = h.worldPos('hand' + side, V());
  const q = h.bones['hand' + side].getWorldQuaternion(new THREE.Quaternion()), inv = q.clone().invert(), sx = side === 'L' ? 1 : -1;
  const u = E.clone().sub(S), l = W.clone().sub(E), Lu = u.length(), Ll = l.length(); u.divideScalar(Lu); l.divideScalar(Ll);
  const f = l.clone().negate().applyQuaternion(inv);      // wrist to elbow, in the hand's frame (+Y: straight)
  const fold = l.clone().addScaledVector(u, -l.dot(u)), hx = u.clone().negate().cross(fold).normalize(), y = l.clone().negate();
  const x = V().set(1, 0, 0).applyQuaternion(q), turn = batQ && Math.atan2(-x.dot(V().set(1, 0, 0).applyQuaternion(batQ)), x.dot(V().set(0, 0, 1).applyQuaternion(batQ))) * DEG;
  x.addScaledVector(y, -x.dot(y)).normalize();
  return { S, E, W, turn, up: Math.asin(-l.y) * DEG, sh: (E.y - S.y) * 100, ext: Math.atan2(sx * f.x, f.y) * DEG, rad: Math.atan2(f.z, Math.hypot(f.x, f.y)) * DEG,
    bend: Math.acos(Math.min(1, Math.max(-1, f.y))) * DEG, tw: sx * Math.atan2(hx.clone().cross(x).dot(y), hx.dot(x)) * DEG, out: S.distanceTo(W) / (Lu + Ll), len: Lu + Ll };
}

// Steps your own figure through a track; each({ t, d, i, h, bat, body }) (d: s from the ball being met, at tc s into the track).
export async function ownPlayer(M, root = new URL('../../', import.meta.url).href) {
  const { THREE } = M, { PlayerBodyView } = await import(root + 'src/render/playerBody.js');
  const body = new PlayerBodyView(new THREE.Scene()), h = body.actor.h, bat = new THREE.Object3D();
  return (trk, tc, each, eye = 1.62) => {
    h.root.scale.setScalar(h.baseScale * eye / (body.actor.headRestY * h.baseScale + 0.11)); body.reset();
    trk.forEach((e, i) => {
      bat.position.set(e.bp.x, e.bp.y, e.bp.z); bat.quaternion.set(e.bq.x, e.bq.y, e.bq.z, e.bq.w);
      body.update(e.dt, e.t, bat.position, bat.quaternion, null, e.head, e.extra, e.off, e.turn || 0, e.drop == null ? null : { t: e.t, dt: e.dt, drop: e.drop });
      h.update(); each({ t: e.t - trk[0].t, d: e.t - trk[0].t - tc, i, h, bat, body });
    });
  };
}
// The computer's batter as a player in the headset: his own eyes, where he looks and his bat as tracks for your figure, which has
// to come out as he is. name, n: a stroke and case (cases.json). -> { trk, tc (s: the ball met), J: his real joints, frame by frame }
export function aiTrack(M, name, n = 0, { hz = 72, t0 = 40, tEnd = 1.6 } = {}) {
  const { THREE } = M, V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), F = [];
  play(M, CASES[name][n], ({ t, d, h, bat }) => {
    const f = V().set(0, 0, 1).applyQuaternion(h.bones.head.getWorldQuaternion(Q())), look = Q().setFromEuler(new THREE.Euler(Math.asin(Math.max(-1, Math.min(1, f.y))), Math.atan2(-f.x, -f.z), 0, 'YXZ'));
    const eyes = V().set(0, 0.11, -0.1).applyQuaternion(look).add(h.worldPos('head', V())), J = {};
    for (const j of ['head', 'hips', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'handL', 'handR', 'ankleL', 'ankleR']) J[j] = h.worldPos(j, V());
    F.push({ t, d, eyes, look, bp: bat.position.clone(), bq: bat.quaternion.clone(), J });
  }, { hz, tEnd });
  const tc = F.find((f) => f.d >= -1e-6).t - F[0].t, xyz = ({ x, y, z }) => ({ x, y, z });
  const trk = F.map((f) => {
    const t = f.t - F[0].t;
    return { t: t0 + t, dt: 1 / hz, bp: xyz(f.bp), bq: { ...xyz(f.bq), w: f.bq.w }, head: { p: xyz(f.eyes), q: { ...xyz(f.look), w: f.look.w } }, off: null,
      extra: { sweep: null, hit: t >= tc ? { t: t0 + tc } : null, crease: null, live: t < tc + 0.02 } };
  });
  return { trk, tc, J: F.map((f) => f.J) };
}
// [track, when the ball is met (s into it), eye height] of a name with its kind.
let coach = null;
export function ownTrack(full) {
  const [n, how] = full.split('+'), [kind, name] = n.split(':'), T = () => (coach ||= coachTracks())[name];
  let trk = kind === 'coach' ? T().trk : kind === 'mouse' ? mouseTrack(name, { how }) : kind === 'button' ? buttonTrack(name) : shotTrack(name);
  const tc = kind === 'coach' ? T().contact - trk[0].t : kind === 'mouse' ? 1 : kind === 'button' ? 1.4 : { sweep: 1.4, forward_defence: 1.42, wild_slog: 1.1, advance_drive: 1.92, deep_back: 1.25 }[name] ?? 1.2;
  if (how && kind !== 'mouse') trk = movedTrack(trk, how, tc);
  return [trk, tc, kind === 'coach' ? T().eye : 1.62];
}
export const TRACKS = [...Object.keys(SHOTS).filter((n) => !SHOTS[n].idle).map((n) => 'track:' + n), ...Object.keys(MOUSE).filter((n) => n !== 'reverse').map((n) => 'mouse:' + n), 'mouse:straight_short', 'mouse:leg_short', 'mouse:off_short', 'mouse:block_short',
  'mouse:leg_sweep', 'mouse:reverse_sweep', 'button:sweep', 'button:slog_sweep', 'button:reverse_sweep'];

if (import.meta.url === 'file://' + process.argv[1]) {
  const root = process.env.GAME_ROOT ? 'file://' + process.env.GAME_ROOT + '/' : undefined, M = await load(root), V = process.argv.includes('-v');
  let want = process.argv.slice(2).filter((a) => !a.startsWith('-')).join(',').split(',').filter(Boolean);
  if (!want.length) want = [...Object.keys(CASES).map((n) => 'ai:' + n), ...TRACKS];
  const AT = process.env.AT ? process.env.AT.split(',').map(Number) : [-9, -0.2, -0.1, 0, 0.06, 0.14, 0.3, 0.7], own = await ownPlayer(M, root);
  const p = (x, n = 4) => x.toFixed(0).padStart(n);
  console.log(''.padEnd(24), 'top hand: up  sh ext rad  tw  out | bottom: up  sh ext rad  tw  out |  hands: y, ahead of / below the shoulders (cm)');
  for (const n of want) {
    const rows = [], worst = { L: [0, 0, 0, 0], R: [0, 0, 0, 0] }; let k = 0;
    const see = ({ d, h }) => {
      const A = { L: armOf(M.THREE, h, 'L'), R: armOf(M.THREE, h, 'R') };
      if (d > -0.6 && d < 1.2) for (const s of 'LR') { const w = worst[s], a = A[s]; if (a.bend > w[0]) { w[0] = a.bend; w[1] = d; } if (Math.abs(a.tw) > Math.abs(w[2])) { w[2] = a.tw; w[3] = d; } }
      if (k < AT.length && (AT[k] === -9 ? d >= -0.62 : d >= AT[k] - 0.004)) {
        const m = A.L.S.clone().add(A.R.S).multiplyScalar(0.5), g = A.L.W.clone().add(A.R.W).multiplyScalar(0.5);
        rows.push(`   ${(AT[k] === -9 ? 'guard' : d.toFixed(2)).padStart(6)}` + 'LR'.split('').map((s) => ` ${s} ${p(A[s].up)}${p(A[s].sh)}${p(A[s].ext)}${p(A[s].rad)}${p(A[s].tw)} ${A[s].out.toFixed(2)}`).join('  |') + `  | ${p(g.y * 100)} ${p((m.z - g.z) * 100)} ${p((m.y - g.y) * 100)}`); k++;
      }
    };
    if (n.startsWith('ai:')) play(M, CASES[n.slice(3)][0], ({ d, h }) => see({ d, h })); else { const [trk, tc, eye] = ownTrack(n); own(trk, tc, see, eye); }
    console.log(`${n.padEnd(24)} worst bend: top ${p(worst.L[0])} at ${worst.L[1].toFixed(2)}, bottom ${p(worst.R[0])} at ${worst.R[1].toFixed(2)}; turn: top ${p(worst.L[2])} at ${worst.L[3].toFixed(2)}, bottom ${p(worst.R[2])} at ${worst.R[3].toFixed(2)}`);
    if (V || want.length <= 8) for (const r of rows) console.log(r);
  }
}
