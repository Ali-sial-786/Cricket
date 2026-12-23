// NOT USED: every stroke of the AI striker, this one too, is drawn by strokes.js now (DECISIONS.md, "Strokes from footage").
// Right-handed AI cover drive. World +X is off, -Z is down the pitch.
// Keep the capture's trunk rotation but separate the stride, transfer and
// swing clocks. Mapping the entire stride to the short, rapid step in the
// source clip made longer steps jump across the crease in a few frames.
import * as THREE from 'three';
import { clamp, mix, sstep, hyp, SIDES } from './anim.js';
import { poseShot, SHOT_TRUNK } from './shots.js';

const up = new THREE.Vector3(0, 1, 0);
const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3();
const q = new THREE.Quaternion(), tilt = new THREE.Quaternion(), mat = new THREE.Matrix4();
const anchor = new THREE.Vector3(), gaze = new THREE.Vector3(), hip = new THREE.Vector3();
const left = new THREE.Vector3(), right = new THREE.Vector3();
const poleL = new THREE.Vector3(), poleR = new THREE.Vector3();

// +Y along the handle, +Z out of the face. All scratch storage is shared
// across frames. Keep the physics bat's face plane through contact.
function blade(ax, ay, az, fx, fy, fz) {
  y.set(ax, ay, az).normalize();
  x.crossVectors(y, z.set(fx, fy, fz)).normalize();
  z.crossVectors(x, y);
  return q.setFromRotationMatrix(mat.makeBasis(x, y, z));
}

export function coverDriveBat(bat, p, t, geom) {
  const d = t - p.Tc;
  const gather = sstep(p.t0, p.tCommit, t);
  const release = sstep(0.59, 1.015, d);
  const recover = sstep(0.69, 1.45, d);
  const pos = bat.position, rot = bat.quaternion;
  const line = clamp(p.Hc.x, 0, 0.55);
  if (d < -0.012) {
    // Lift towards the slips. Feed the hands forward first, then release
    // the wrists as the blade comes down outside the front pad.
    const lead = sstep(-p.Td, -0.018, d);
    const uncock = sstep(-0.16, -0.022, d);
    const w = gather * (1 - uncock);
    anchor.set(0.065 + line * 0.49, 1.115, -1.105).lerp(p.Hc, lead);
    anchor.x += 0.09 * lead;
    pos.lerp(anchor, w);
    rot.slerp(blade(-0.24, -0.83 + 0.91 * lead, -0.48 - 0.48 * lead,
      0.98 - 0.46 * lead, -0.25 - 0.58 * lead, -0.1), w);
    // The physics swing extrapolates the impact plane back through the
    // thigh. Bring the blade down outside the pads before joining it.
    const slot = sstep(-0.155, -0.09, d) * (1 - sstep(-0.044, -0.012, d));
    if (slot > 0) {
      pos.x += 0.072 * slot;
      y.copy(up).applyQuaternion(rot);
      x.copy(y).setX(-0.045).normalize();
      rot.premultiply(tilt.identity().slerp(q.setFromUnitVectors(y, x), slot));
    }
  } else if (d > 0.024) {
    // Drive out along the line before folding the arms over the shoulder.
    // The hands stay forward of the grille even as the blade wraps behind.
    const wide = sstep(0.22, 0.47, p.feet.L[0]);
    const reach = sstep(0.024, 0.125, d);
    const fold = sstep(0.075, 0.365, d);
    const settle = sstep(0.32, 0.67, d);
    const height = mix(clamp(p.Hc.y + 0.21, 1.02, 1.3), 1.46 - 0.08 * line - 0.02 * wide, fold);
    anchor.set(line + 0.14 - (0.185 + 0.18 * line) * fold, height - 0.055 * settle,
      -2.235 + 0.27 * fold + 0.025 * settle + 0.076 * wide);
    anchor.lerp(x.set(0.025, 0.8, -1.25), recover);
    pos.lerp(anchor, reach);
    rot.slerp(blade(0.58, -0.54 + 0.23 * settle, -0.69, 0.51, 0.82, 0.12), sstep(0.1, 0.415, d));
    // Unwind in front, passing through horizontal before the toe goes down.
    rot.slerp(blade(-0.46, 0.04, 0.89, 0.08, 1, 0), release);
    rot.slerp(blade(-0.07, 0.93, -0.35, 0, 0, -1), sstep(0.32, 1, recover));
  }

  // The AI aims its sweet spot at even the lowest half-volley. With the
  // longer VR blade that can bury the toe. Raise the hands along the bat
  // so the ball meets it lower on the same face, clear of the turf. Ease
  // into the correction before impact so the wrists never snap upwards.
  const lift = 0.01 - (p.Hc.y + geom.toeY);
  if (lift > 0 && d > -0.135 && d < 0.12) {
    const w = sstep(-0.135, -0.02, d) * (1 - sstep(0.02, 0.12, d));
    pos.addScaledVector(y.copy(up).applyQuaternion(rot), lift * w);
  }
}

// Frame of a foot rolling over a stationary toe. Offsetting the ankle by
// the rotated sole vector keeps the pivot on the turf as the heel rises.
function foot(h, target, pole, yaw, pitch, bend) {
  const sc = h.root.scale.x, toe = h.toeLength * sc, sole = h.ankleHeight * sc;
  const shift = toe * (1 - Math.cos(pitch)) + sole * Math.sin(pitch);
  target.x += Math.sin(yaw) * shift;
  target.y += sole * Math.cos(pitch) + toe * Math.sin(pitch);
  target.z += Math.cos(yaw) * shift;
  pole.copy(target);
  pole.x += Math.sin(bend) * 0.65;
  pole.z += Math.cos(bend) * 0.65;
  pole.y += 0.42 * sc;
}

// One constrained pose per frame. The rendered bat and both gloves use the
// same transform. Physics, shot selection and the user's tracked bat are
// independent of this pass.
export function coverDriveBody(a, opts, shot, stance, mid) {
  const { plan: p, t } = opts, h = a.h, sc = h.root.scale.x;
  const d = t - p.Tc, age = t - p.t0;
  const start = clamp(p.Tc - 0.34, p.t0 + 0.105, p.tCommit + 0.19);
  const plant = sstep(start, p.Tc - 0.055, t);
  const gather = sstep(0, Math.min(0.19, p.tCommit - p.t0), age);
  const transfer = sstep(start - 0.025, p.Tc + 0.022, t);
  const through = sstep(-0.065, 0.22, d);
  const finish = sstep(0.01, 0.47, d);
  const recover = sstep(0.69, 1.45, d);
  const back = sstep(0.91, 1.34, d);

  a.mode = 'bat';
  // Back-and-across trigger, then one lifted stride. Land before the
  // downswing completes. The front boot stays fixed through the finish.
  const trigger = sstep(p.t0, Math.min(start, p.tCommit), t) * (1 - sstep(1.36, 1.61, d));
  const step = plant * (1 - back);
  const L = p.feet.L, R = p.feet.R;
  const across = 0.175 * sstep(0.13, 0.45, L[0]);
  const lift = Math.min(1, hyp(L[0] - stance.footL[0], L[1] - stance.footL[1]) / 0.4);
  const leftY = (0.095 - 0.025 * back) * lift * Math.sin(Math.PI * step);
  left.set(mix(stance.footL[0], L[0], step), leftY, mix(stance.footL[1], L[1], step));
  right.set(mix(stance.footR[0], R[0] + across, trigger), (0.035 + across * 0.2) * Math.sin(Math.PI * trigger), mix(stance.footR[1], R[1], trigger));
  a.footL.copy(left); a.footR.copy(right);
  const yawL = Math.PI / 2 + 0.42 + 0.77 * step, yawR = Math.PI / 2 - 0.04 + 0.4 * trigger;
  const heel = (0.52 * transfer + 0.35 * through) * (1 - recover);
  const toes = 0.12 * (1 - gather);
  foot(h, left, poleL, yawL, toes, yawL + 0.30 * step);
  foot(h, right, poleR, yawR, heel + toes, yawR + 0.32 * transfer * (1 - recover));

  // The hips lead the shoulders. Reuse the measured coil and opening of
  // this stroke, without importing its leg motion or a noisy end-of-take.
  const ev = shot.events;
  const u = clamp(ev.contact + d, ev.stance, ev.finish);
  const load = gather * (1 - transfer);
  const weight = 0.5 - 0.06 * load + (0.14 * transfer + 0.035 * through) * (1 - recover);
  const advance = transfer * (1 - recover);
  hip.set(mix(a.footR.x, a.footL.x, weight) - 0.062 - 0.035 * load,
    (0.854 - 0.041 * load - 0.085 * advance + 0.045 * finish * (1 - recover)) * sc,
    mix(a.footR.z, a.footL.z, weight) - 0.025);
  a.heading = Math.PI / 2;
  a.pos.set(mid[0], 0, mid[1]);
  h.reset();
  a.apply();
  poseShot(h, shot, u, SHOT_TRUNK);
  const amount = gather * (1 - recover);
  h.bones.hips.quaternion.slerp(tilt.identity(), 1 - amount);
  h.bones.spine.quaternion.slerp(tilt, 1 - amount);
  h.bones.chest.quaternion.slerp(tilt, 1 - amount);
  h.bones.hips.position.set((mid[1] - hip.z) / sc, hip.y / sc, (hip.x - mid[0]) / sc);
  h.update();

  // Limit pelvis height by the available reach of each leg. The back
  // knee stays soft and the toe never has to chase the moving pelvis.
  const leg = (h.bones.kneeL.position.length() + h.bones.ankleL.position.length()) * sc * 0.992;
  const restY = hip.y;
  for (const side of SIDES) {
    const ankle = side === 'L' ? left : right;
    const joint = h.worldPos(side === 'L' ? 'hipL' : 'hipR', x);
    const dx = joint.x - ankle.x, dz = joint.z - ankle.z;
    const top = Math.sqrt(Math.max(0.1, leg * leg - dx * dx - dz * dz));
    hip.y = Math.min(hip.y, ankle.y + top - (joint.y - restY));
  }
  h.bones.hips.position.y = hip.y / sc;
  h.update();
  h.ikLeg('L', left, poleL);
  h.ikLeg('R', right, poleR);
  h.setWorldQuat('ankleL', q.setFromAxisAngle(up, yawL));
  h.setWorldQuat('ankleR', q.setFromAxisAngle(up, yawR));
  h.addRot('ankleL', toes, 0, 0);
  h.addRot('ankleR', heel + toes, 0, 0);

  // Keep the head over the front knee through contact. Correct the spine
  // in world space, leaving the capture's shoulder turn intact.
  const hold = advance * (1 - 0.55 * finish);
  const sp = h.worldPos('spine', x);
  const from = h.worldPos('head', y).sub(sp).normalize();
  const to = z.set(mix(hip.x + 0.31, p.Cp.x - 0.07, hold), hip.y + 0.56 - 0.095 * hold,
    mix(hip.z + 0.018, L[1] - 0.055, hold)).sub(sp).normalize();
  tilt.setFromUnitVectors(from, to);
  h.bones.spine.getWorldQuaternion(q);
  h.setWorldQuat('spine', q.premultiply(tilt));
  h.update();
  h.clearFoot('L', poleL); h.clearFoot('R', poleR);

  a.pos.copy(hip).setY(0);
  a._elbowUp = sstep(-0.265, -0.035, d) * (1 - sstep(0.04, 0.33, d));
}

// Solve once on the final blended shoulders. Passing the bat's edge as the
// grip frame keeps both elbows outside the turning ribcage.
export function finishCoverDrive(a, opts) {
  const { plan: p, t, ball } = opts;
  const d = t - p.Tc;
  a.gripBat(a.bat.position, a.bat.quaternion, a._elbowUp, x.set(1, 0, 0).applyQuaternion(a.bat.quaternion));
  // Stay down on the contact point before following the outgoing ball.
  if (ball) gaze.copy(ball); else gaze.set(0.4, 1.9, -18.8);
  const focus = sstep(-0.1, -0.012, d) * (1 - sstep(0.065, 0.3, d));
  gaze.lerp(p.C, focus);
  gaze.z -= 0.45 * focus;  // eyes track the last part of the drop
  a.h.lookAt(gaze, 1, 1.7);
}
