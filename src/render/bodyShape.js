// A batter's capsules for the ball (game/bodyHit.js), off the figure as it is posed: where on the model each of them ends
// (bind pose, m: x to his left, y up, z the way he faces), the bone that carries each end, how thick it is.
import * as THREE from 'three';
import { athleteRig } from './humanoid.js';

const BOTH = [
  // (his pads and boots, as he stands on them: a pad goes with the shin, by the knee's bone)
  ['pad', 'kneeL', [0.187, 0.215, 0.052], 'kneeL', [0.153, 0.525, 0.082], 0.113],
  ['boot', 'ankleL', [0.203, 0.055, -0.045], 'ankleL', [0.203, 0.05, 0.178], 0.055],
  ['body', 'hips', [0.05, 0.98, 0.033], 'chest', [0.05, 1.37, 0.041], 0.135],
  ['thigh', 'hipL', [0.105, 0.86, 0.033], 'hipL', [0.15, 0.56, 0.036], 0.108],
  ['arm', 'shoulderL', null, 'elbowL', null, 0.062],
  ['arm', 'elbowL', null, 'handL', null, 0.05],
];
// (shell, peak and grille: the peak itself, 5 cm further out, is left out)
const HEAD = ['helmet', 'head', [0, 1.665, 0.045], 'head', [0, 1.62, 0.085], 0.13];

let LIST = null;
function list(rig) {
  const end = (bone, p) => ({ bone, at: (p ? new THREE.Vector3(...p) : rig.J[bone].clone()).applyMatrix4(rig.inverses[rig.index[bone]]) });
  const other = (n) => n.replace(/L$/, 'R'), out = [{ part: HEAD[0], a: end(HEAD[1], HEAD[2]), b: end(HEAD[3], HEAD[4]), r: HEAD[5] }];
  for (const [part, A, p, B, q, r] of BOTH) {
    out.push({ part, a: end(A, p), b: end(B, q), r });
    out.push({ part, a: end(other(A), p && [-p[0], p[1], p[2]]), b: end(other(B), q && [-q[0], q[1], q[2]]), r });
  }
  return out;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3();
// h: a Humanoid; out: a BodyShape, filled.
export function shapeOf(h, out) {
  LIST ||= list(athleteRig());
  h.update();
  out.clear();
  const s = h.root.scale.x;
  for (let i = 0; i < LIST.length; i++) {
    const c = LIST[i];
    _a.copy(c.a.at).applyMatrix4(h.bones[c.a.bone].matrixWorld); _b.copy(c.b.at).applyMatrix4(h.bones[c.b.bone].matrixWorld);
    out.add(c.part, _a.x, _a.y, _a.z, _b.x, _b.y, _b.z, c.r * s);
  }
  return out;
}
