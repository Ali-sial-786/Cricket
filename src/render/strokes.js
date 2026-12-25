// The AI striker's strokes, authored from footage of real batters (DECISIONS.md, "Strokes from footage").
//
// A stroke is two short tables keyed by the time from contact (s):
//   body   which way hips and chest face, how the trunk leans, where the weight is
//   bat    where the hands are FROM HIS OWN SHOULDERS and which way the toe points
// so the bat is always where those arms can hold it, outside his body. Around
// contact the bat is the physics' own, exactly, and the trunk is put where the
// arms reach it. Everything is a function of the plan and the time: nothing is
// carried from frame to frame, so any frame rate and any replay shows the same.
//
// Directions are [off, up, bowler]: +X, +Y, -Z for the right-hander.
// Facing (deg): 0 side-on (chest to the off side), 90 chest on to the bowler.
import * as THREE from 'three';
import { clamp, mix, sstep, hyp, angDiff, SIDES, nm } from './anim.js';
import { liftPole, PAD_KNEE } from './legs.js';
import { curve } from '../physics/math.js';

const RAD = Math.PI / 180, HALF = Math.PI / 2;
// The trunk (m), from the hips joint, which is behind it: up to the middle of the shoulders, and how far these are in
// front of it (with the hips' turn, with the chest's).
const TRUNK = 0.473, FRONT_HIPS = 0.057, FRONT_CHEST = 0.026;
// How he stands (actors.js): with the bat up as the ball is bowled, and on guard.
const READY_BODY = [-5, -32, 21, -3, 0.5, 0.875, 0], STANCE_BODY = [5, 24, 21, 2, 0.5, 0.87, 4];
const HANDS_UP = 1.4;                       // his hands go no higher than about this with a cross bat (m)
// When a stroke is drawn at its contact (m: AIBatter's plan.seen), and how far on the physics' swing is by then (s).
const MISS_FAR = 0.07, MISS_BY = 0.045;     // a swing out by more than this is drawn out by this
const drawnAt = (m) => m.hit ?? (m.miss != null && Math.abs(m.Tc - m.miss) > MISS_FAR ? m.miss + Math.sign(m.Tc - m.miss) * MISS_BY : m.Tc);
const lagOf = (m) => (m.hit == null ? 0 : m.hit - m.Tc);

// body rows: [d, hips, chest, the trunk's lean to off (deg), to the bowler (deg), weight on the front foot, pelvis height (m), the
// front shoulder up (deg; -: dipped at the ball)]
// hands at contact from the shoulders: `reach`; the row at d = 0 leans on top of what reaching the ball needs
// bat rows:  [d, hands [off, up, bowler] from the shoulders, toe [off, up, bowler], roll about the handle (deg)]
// before contact, the same without d: `top` the top of the backlift, `slot` coming down past the back leg, `mid` nearly there; `by`
// (a sweep) on the way round his front knee.
// A + roll turns the face toward the inside edge (closed), a - one opens it, each on top of those nearer the ball's.
// `lead`: the front foot goes no further down the pitch than this in front of his shoulders, so that his head gets over it, but at
// least that far from guard (m); `clear`: and lands this far to leg of the bat (m); `tilt`: a block's handle this much further
// forward, over the ball, than the physics has it (deg)
export const STROKES = {
  // Tendulkar / Kohli side-on: a long stride, head over the front knee, the hands drive through high beside the
  // face with the front elbow up, the blade still pointing out after the ball. The back heel comes up; he stays side-on.
  straight_drive: { foot: 'front', lead: [0.04, 0.22], clear: 0.15, reach: [0.14, -0.32, 0.39], elbow: 1, heel: 0.75, turn: 0.55,
    body: [[-0.34, 0, -20, 18, 1, 0.36, 0.825, 0], [-0.17, 14, -6, 21, 14, 0.52, 0.79, -6], [0, 31, 43, 31, 13, 0.7, 0.775, 7], [0.12, 42, 62, 28, 15, 0.8, 0.786, 14], [0.32, 46, 62, 25, 19, 0.88, 0.815, 12], [0.75, 42, 54, 17, 12, 0.88, 0.825, 10]],
    slot: [[0.25, -0.39, 0.01], [0.12, -0.1, -1], -39], drag: 0.2,
    top: [[0.26, -0.2, -0.33], [0.16, 0.73, -0.62], -14],
    bat: [[0.1, [0.21, -0.06, 0.47], [0.24, -0.86, 0.34], -31], [0.24, [0.24, 0.1, 0.41], [0.4, -0.77, 0.41], -27], [0.42, [0.24, 0.1, 0.38], [0.45, -0.8, 0.33], -13], [0.72, [0.29, 0.02, 0.38], [0.39, -0.84, 0.2], -3]] },
  cover_drive: { foot: 'front', lead: [0.04, 0.22], clear: 0.15, reach: [0.22, -0.37, 0.34], elbow: 1, heel: 0.8, turn: 0.55,
    body: [[-0.34, -2, -24, 18, 1, 0.36, 0.825, 0], [-0.17, 8, -14, 17, 8, 0.54, 0.785, -2], [0, 25, 40, 32, 9, 0.72, 0.771, 19], [0.12, 35, 50, 30, 12, 0.8, 0.78, 18], [0.32, 40, 48, 27, 18, 0.88, 0.81, 15], [0.75, 36, 44, 18, 9, 0.88, 0.82, 10]],
    slot: [[0.33, -0.33, 0], [0.23, 0.04, -0.95], -33], drag: 0.24,
    top: [[0.26, -0.17, -0.27], [0.17, 0.82, -0.53], -15],
    bat: [[0.1, [0.27, -0.06, 0.47], [0.4, -0.82, 0.35], -19], [0.24, [0.25, 0.1, 0.42], [0.57, -0.65, 0.37], -15], [0.42, [0.25, 0.12, 0.36], [0.56, -0.74, 0.26], -12], [0.72, [0.29, 0.04, 0.38], [0.48, -0.77, 0.21], 0]] },
  // Over the top: the same stride, then a full free swing, hips through, the bat round over the front shoulder.
  lofted_drive: { foot: 'front', lead: [0.1, 0.12], clear: 0.17, reach: [0.07, -0.35, 0.37], elbow: 0.8, heel: 1, turn: 0.4, least: 9,
    body: [[-0.34, -2, -26, 18, 1, 0.35, 0.825, 0], [-0.17, 14, -17, 19, 8, 0.52, 0.785, -1], [0, 36, 50, 30, 12, 0.71, 0.77, 19], [0.12, 54, 77, 17, 7, 0.8, 0.79, 14], [0.32, 74, 87, -3, -3, 0.88, 0.85, -1], [0.75, 74, 85, -7, -3, 0.88, 0.86, -7]],
    slot: [[0.32, -0.36, 0], [0.19, 0.03, -0.98], -25], drag: 0.26,
    top: [[0.27, -0.1, -0.31], [0.12, 0.9, -0.4], -12],
    bat: [[0.095, [0.09, -0.18, 0.54], [0.46, 0.03, 0.61], 39], [0.19, [0, 0.05, 0.53], [0.03, 0.87, 0.46], 22], [0.32, [-0.13, 0.13, 0.32], [-0.32, 0.82, -0.5], 11], [0.52, [-0.15, 0.16, 0.26], [-0.41, 0.66, -0.62], 3], [0.78, [-0.15, 0.11, 0.28], [-0.44, 0.73, -0.5], 3]] },
  // Clipped off the pads: the front foot straight down the pitch, the wrists turn the bat over in front of him,
  // arms out, the blade finishing up in front of the front shoulder.
  flick: { foot: 'front', knee: 112, lead: [0.08, 0.29], clear: 0.19, near: 0.02, reach: [0.14, -0.31, 0.42], elbow: 0.7, heel: 0.8, turn: 0.35,
    body: [[-0.34, 2, -20, 18, 1, 0.38, 0.825, 0], [-0.17, 18, -3, 24, 18, 0.54, 0.77, -8], [0, 41, 45, 19, 14, 0.72, 0.756, 10], [0.12, 53, 63, 21, 18, 0.8, 0.75, 19], [0.32, 57, 66, 8, 26, 0.82, 0.774, -2], [0.75, 56, 72, 3, 18, 0.82, 0.79, -6]],
    slot: [[0.32, -0.37, 0.05], [0.27, -0.47, -0.84], -49], mid: [[0.29, -0.36, 0.3], [0.24, -0.94, -0.28], -15], drag: 0.14,
    top: [[0.29, -0.2, -0.34], [0.15, 0.73, -0.61], -14],
    bat: [[0.095, [0.15, -0.28, 0.45], [-0.46, -0.57, 0.48], -61], [0.2, [0.06, -0.17, 0.49], [-0.7, 0.31, 0.66], -44], [0.34, [0.07, -0.04, 0.52], [-0.32, 0.9, 0.37], -14], [0.72, [0.11, -0.04, 0.36], [-0.26, 0.92, 0.3], -4]] },
  // The long stride, head over the ball, the bat angled down beside the front pad and held there.
  forward_defence: { foot: 'front', clear: 0.17, tilt: 14, lead: [0.06, 0.2], high: 1.04, reach: [0.16, -0.28, 0.42], elbow: 1, heel: 0.5, turn: 0.5, hold: 0.5,
    body: [[-0.34, 0, -20, 18, 1, 0.38, 0.825, 0], [-0.17, 12, 5, 23, 16, 0.58, 0.745, -5], [0, 26, 39, 31, 18, 0.72, 0.704, 8], [0.12, 29, 42, 24, 18, 0.72, 0.715, 11], [0.5, 29, 42, 25, 19, 0.71, 0.717, 11], [0.75, 23, 29, 17, 19, 0.66, 0.74, 5]],
    top: [[0.28, -0.29, -0.21], [0.16, 0.4, -0.89], -11], slot: [[0.27, -0.36, 0.14], [0.1, -0.65, -0.78], -19],
    bat: [] },
  back_defence: { foot: 'back', clear: 0.29, tilt: 12, reach: [0.1, -0.25, 0.43], elbow: 1, heel: 0.1, turn: 0.25, hold: 0.5, feet: { R: [0.04, -0.2], L: [0.02, 0.2] },
    body: [[-0.34, 0, -20, 18, 1, 0.42, 0.825, 0], [-0.17, 5, -7, 14, 7, 0.4, 0.833, 0], [0, 25, 41, 4, 6, 0.52, 0.799, 11], [0.12, 18, 54, 11, 4, 0.54, 0.87, 13], [0.5, 19, 46, 8, 1, 0.54, 0.857, 12], [0.75, 13, 29, 7, 4, 0.48, 0.829, 5]],
    top: [[0.33, -0.2, -0.14], [0.2, 0.52, -0.84], -23], slot: [[0.4, -0.36, 0.16], [0.25, -0.7, -0.65], -50],
    bat: [] },
  // Rohit / Smith: back and across, the front leg opens out to leg, arms at full stretch in front of the chest,
  // which ends facing the bowler, no further; the bat up over the front shoulder.
  pull: { foot: 'back', cross: true, reach: [0.25, -0.35, 0.46], elbow: 0.1, heel: 0.3, turn: 0.55, feet: { R: [0.14, -0.27], L: [-0.1, 0.3] },
    body: [[-0.34, 0, -24, 18, 1, 0.44, 0.825, 0], [-0.17, 22, -3, 10, 1, 0.36, 0.806, 6], [0, 42, 53, 4, -11, 0.44, 0.809, 5], [0.1, 61, 87, -8, 4, 0.5, 0.82, -7], [0.3, 71, 92, -11, -1, 0.6, 0.84, -10], [0.75, 71, 92, -4, -5, 0.6, 0.84, -6]],
    top: [[0.41, -0.05, -0.12], [0.04, 0.88, -0.47], 8],
    bat: [[0.06, [0.12, -0.22, 0.54], [-0.1, 0.51, 0.84], 43], [0.115, [-0.12, -0.1, 0.46], [-0.74, 0.5, 0.38], 19], [0.18, [-0.17, 0.02, 0.35], [-0.71, 0.63, -0.19], 10], [0.29, [-0.16, 0.08, 0.3], [-0.42, 0.79, -0.44], 4], [0.5, [-0.11, 0.04, 0.33], [-0.29, 0.88, -0.27], -2], [0.78, [-0.05, -0.04, 0.37], [-0.24, 0.95, 0.05], 0]] },
  hook: { foot: 'back', cross: true, reach: [0.29, -0.07, 0.51], elbow: 0.1, heel: 0.45, turn: 0.6, feet: { R: [0.14, -0.27], L: [-0.1, 0.28] },
    body: [[-0.34, 0, -26, 13, 1, 0.42, 0.825, 0], [-0.17, 19, -6, 5, -6, 0.34, 0.821, 3], [0, 48, 68, 3, -17, 0.42, 0.834, 14], [0.1, 62, 89, -6, -3, 0.5, 0.845, -4], [0.3, 71, 92, -9, -7, 0.6, 0.86, -10], [0.75, 71, 92, -4, -10, 0.6, 0.86, -5]],
    top: [[0.39, -0.02, -0.16], [0.01, 0.93, -0.38], 12],
    bat: [[0.06, [0.13, -0.09, 0.57], [-0.16, 0.59, 0.82], 37], [0.115, [-0.11, 0, 0.47], [-0.74, 0.62, 0.34], 22], [0.18, [-0.17, 0.08, 0.35], [-0.72, 0.69, -0.25], 11], [0.29, [-0.15, 0.09, 0.31], [-0.44, 0.78, -0.47], 5], [0.5, [-0.1, 0.07, 0.33], [-0.29, 0.89, -0.31], -1], [0.78, [-0.06, -0.02, 0.37], [-0.25, 0.97, 0.01], -2]] },
  // Back and across, chest to point, arms thrown out at the ball, the bat finishing high over the front shoulder.
  square_cut: { foot: 'back', cross: true, reach: [0.47, -0.3, 0.14], elbow: 0.2, heel: 0.3, turn: 0.1, feet: { R: [0.06, -0.27], L: [0.0, 0.3] },
    body: [[-0.34, -3, -28, 18, 1, 0.42, 0.825, 0], [-0.17, -4, -31, 19, -5, 0.36, 0.785, 2], [0, 13, 20, 23, -3, 0.4, 0.775, 8], [0.1, 13, 28, 17, 0, 0.46, 0.785, 2], [0.3, 22, 44, 8, 6, 0.54, 0.82, -2], [0.75, 22, 39, 5, 3, 0.54, 0.82, -1]],
    top: [[0.37, -0.03, -0.24], [0.1, 0.93, -0.39], -3],
    bat: [[0.085, [0.47, -0.23, 0.23], [0.83, 0.44, 0.27], 16], [0.17, [0.36, -0.05, 0.34], [0.37, 0.76, 0.52], 6], [0.3, [0.22, 0.07, 0.34], [-0.23, 0.96, 0.22], 0], [0.5, [0.19, 0.09, 0.29], [-0.32, 0.97, -0.12], -1], [0.78, [0.21, 0, 0.3], [-0.19, 0.97, 0.14], -3]] },
  // Let come on, run down with soft hands; the blade follows the ball round to third man and stops.
  late_cut: { foot: 'back', cross: true, reach: [0.49, -0.28, 0.13], elbow: 0.2, heel: 0.2, turn: 0.05, feet: { R: [0.06, -0.26], L: [0.0, 0.28] },
    body: [[-0.34, -3, -26, 18, 1, 0.44, 0.825, 0], [-0.17, -5, -25, 16, -3, 0.4, 0.765, 4], [0, 8, 20, 26, 5, 0.42, 0.749, 10], [0.1, -2, 13, 24, -5, 0.42, 0.75, 2], [0.35, 0, 14, 20, -3, 0.44, 0.765, 0], [0.75, 2, 18, 15, -8, 0.46, 0.78, 10]],
    top: [[0.37, -0.08, -0.26], [0.16, 0.88, -0.46], -8],
    bat: [[0.09, [0.43, -0.38, 0.15], [0.89, -0.05, 0.06], 51], [0.22, [0.41, -0.43, 0.19], [0.86, 0.05, 0.29], 4], [0.5, [0.39, -0.41, 0.19], [0.84, 0.07, 0.3], -2], [0.78, [0.33, -0.43, 0.21], [0.69, -0.56, 0], -82]] },
};
// Not played at (times from the ball passing him). Shoulders arms: a short press across, the hands high in front of the
// chest, the blade up out of the way. `late`: half forward to it, then pulled up. Sway: head and shoulders back out of its
// line, the hands dropped. Duck: right down over his knees, eyes on the ball, the bat low across the off side.
STROKES.leave = { foot: 'none', reach: null, elbow: 0.6, heel: 0.1, turn: 0.35, step: { L: [0.05, 0.22], R: [0.07, 0.02] },
  body: [[-0.3, 3, -24, 18, 2, 0.46, 0.825, 0], [-0.12, 6, -12, 14, 2, 0.52, 0.825, 1], [0.05, 8, -1, 12, 4, 0.54, 0.83, -1], [0.5, 8, -4, 11, 3, 0.54, 0.835, 0], [0.75, 7, -13, 13, 1, 0.52, 0.84, 1]],
  bat: [[-0.13, [0.34, -0.11, -0.03], [0.11, 0.9, -0.42], -8], [0.02, [0.37, 0.04, -0.01], [-0.06, 0.96, -0.26], -7], [0.4, [0.37, 0.07, 0.02], [-0.09, 0.96, -0.25], -3], [0.7, [0.36, -0.04, -0.05], [0.04, 0.91, -0.4], 1]] };
STROKES.leave_late = { ...STROKES.leave, step: { L: [0.09, 0.34], R: [0.07, 0.02] },
  body: [[-0.3, 3, -24, 18, 3, 0.46, 0.82, 0], [-0.12, 9, -4, 16, 5, 0.6, 0.794, 4], [0.05, 11, 4, 15, 7, 0.56, 0.814, 1], [0.5, 8, -3, 11, 3, 0.54, 0.835, 0], [0.75, 7, -14, 13, 1, 0.52, 0.84, 1]],
  bat: [[-0.14, [0.27, -0.35, -0.08], [0.22, 0.04, -0.95], -12], [0.02, [0.37, -0.07, 0.08], [0.09, 0.86, -0.47], -11], [0.2, [0.36, 0.06, 0.05], [-0.07, 0.96, -0.27], -5], [0.45, [0.36, 0.07, 0.04], [-0.08, 0.95, -0.27], -3], [0.7, [0.36, -0.05, -0.04], [0.04, 0.91, -0.39], -2]] };
STROKES.sway = { foot: 'none', reach: null, elbow: 0, heel: 0, turn: 0.1, step: { L: [0.0, 0.04], R: [-0.06, -0.08] },
  body: [[-0.3, 3, -24, 16, -1, 0.42, 0.83, 0], [-0.1, 4, -11, -5, -17, 0.26, 0.82, 0], [0.02, 6, -6, -15, -23, 0.2, 0.81, -1], [0.25, 6, -7, -13, -22, 0.2, 0.81, -3], [0.7, 6, -13, 9, -7, 0.42, 0.835, 2]],
  bat: [[-0.12, [0.31, -0.4, -0.04], [0.3, 0.05, -0.95], -2], [0.03, [0.41, -0.41, 0.07], [0.47, -0.41, -0.8], -2], [0.35, [0.39, -0.44, 0.06], [0.48, -0.38, -0.79], -1], [0.75, [0.27, -0.34, -0.08], [0.24, 0.32, -0.91], -1]] };
STROKES.duck = { foot: 'none', reach: null, elbow: 0, heel: 0.7, turn: 0.3, step: { L: [0.02, 0.1], R: [0.02, -0.04] },
  body: [[-0.3, 4, -20, 19, 3, 0.48, 0.79, 0], [-0.1, 8, -3, 35, 7, 0.5, 0.61, 1], [0.02, 10, 5, 42, 9, 0.52, 0.53, 1], [0.28, 10, 5, 42, 8, 0.52, 0.53, 3], [0.75, 6, -12, 20, 2, 0.5, 0.77, 2]],
  bat: [[-0.12, [0.31, -0.32, -0.04], [0.41, 0.28, -0.86], -9], [0.03, [0.31, -0.32, -0.01], [0.54, 0.2, -0.78], -6], [0.32, [0.31, -0.31, -0.02], [0.54, 0.18, -0.79], -2], [0.75, [0.27, -0.32, -0.09], [0.29, 0.42, -0.84], 0]] };
STROKES.push = { ...STROKES.forward_defence, hold: 0, reach: [0.13, -0.28, 0.39],
  body: [[-0.34, 0, -20, 18, 1, 0.38, 0.825, 0], [-0.17, 12, 5, 22, 17, 0.58, 0.745, -9], [0, 26, 42, 27, 19, 0.72, 0.712, 9], [0.12, 30, 57, 28, 20, 0.72, 0.7, 12], [0.5, 30, 55, 27, 16, 0.71, 0.711, 10], [0.75, 22, 30, 19, 16, 0.66, 0.739, 4]],
  top: [[0.27, -0.3, -0.21], [0.17, 0.42, -0.91], -12], slot: [[0.26, -0.36, 0.15], [0.13, -0.64, -0.76], -32],
  bat: [[0.12, [0.17, -0.22, 0.48], [-0.03, -0.96, 0.21], -27], [0.3, [0.2, -0.21, 0.47], [0.07, -0.95, 0.24], -15], [0.6, [0.24, -0.24, 0.45], [0.03, -0.97, 0.16], -10]] };
STROKES.charge = { ...STROKES.lofted_drive };

// Only you play this one (the AI striker does not): the body for your own figure, your hands have the bat (playerBody.js).
// Off the back foot, standing tall: a straight drive without the stride.
STROKES.back_foot_punch = { foot: 'back', elbow: 0.8, heel: 0.3, turn: 0.25,
  body: [[-0.34, 2, -16, 6, 2, 0.42, 0.82, 0], [-0.17, 6, -14, 7, 1, 0.34, 0.84, 0], [0, 16, 8, 8, 4, 0.4, 0.86, 0], [0.12, 22, 20, 7, 3, 0.44, 0.86, 0], [0.32, 26, 30, 5, 1, 0.48, 0.86, 0], [0.75, 24, 28, 5, 1, 0.48, 0.86, 0]] };
// Down on the back knee, head over the front one, chest opening to midwicket behind the bat and no further. (`own`: your own
// figure's body rows, lower and side-on for longer: your eyes and hands are where you hold them.)
STROKES.sweep = { foot: 'kneel', reach: [0.08, -0.43, 0.45], elbow: 0.1, heel: 1, turn: 0.35,
  own: [[-0.34, 6, -14, 9, 6, 0.44, 0.74, 0], [-0.17, 10, -12, 15, 14, 0.54, 0.58, 0], [0, 28, 28, 25, 24, 0.6, 0.44, 0], [0.12, 44, 58, 22, 27, 0.62, 0.42, 0], [0.32, 60, 88, 10, 22, 0.62, 0.42, 0], [0.75, 60, 88, 9, 20, 0.62, 0.43, 0]],
  body: [[-0.34, 6, -14, 9, 6, 0.44, 0.76, 0], [-0.17, 14, 0, 10, 6, 0.54, 0.627, 2], [0, 49, 72, 36, 25, 0.6, 0.537, 1], [0.12, 55, 77, 15, 33, 0.62, 0.519, -5], [0.32, 62, 91, 2, 27, 0.62, 0.52, -5], [0.75, 60, 89, 4, 21, 0.62, 0.53, -1]],
  top: [[0.43, -0.1, -0.11], [0.31, 0.76, -0.52], 12],
  by: [[0.33, -0.22, 0.28], [0.91, 0.33, -0.05], 1],
  bat: [[0.07, [-0.02, -0.32, 0.45], [-0.16, 0.23, 0.96], 46], [0.15, [-0.13, -0.22, 0.43], [-0.69, 0.47, 0.67], 18], [0.26, [-0.19, -0.09, 0.4], [-0.66, 0.74, 0.23], 6], [0.45, [-0.13, -0.02, 0.38], [-0.29, 0.94, 0.09], 1], [0.78, [-0.06, -0.03, 0.34], [-0.15, 0.95, 0.14], 1]] };
// The same knee down, a full swing up and over midwicket: the chest comes up as he goes through with it.
STROKES.slog_sweep = { foot: 'kneel', reach: [0.11, -0.29, 0.48], elbow: 0.1, heel: 1, turn: 0.35,
  own: [[-0.34, 6, -18, 8, 4, 0.44, 0.75, 0], [-0.17, 14, -16, 13, 9, 0.52, 0.6, 0], [0, 38, 38, 20, 18, 0.6, 0.46, 0], [0.12, 54, 66, 14, 17, 0.62, 0.45, 0], [0.32, 68, 92, 4, 14, 0.62, 0.46, 0], [0.75, 68, 92, 3, 13, 0.62, 0.47, 0]],
  body: [[-0.34, 6, -18, 8, 4, 0.44, 0.77, 0], [-0.17, 23, 6, 2, 4, 0.52, 0.652, 3], [0, 48, 70, 42, 24, 0.6, 0.553, 4], [0.12, 52, 92, 18, 18, 0.62, 0.526, 0], [0.32, 68, 97, -4, 18, 0.62, 0.55, -3], [0.75, 66, 94, -2, 14, 0.62, 0.55, -2]],
  top: [[0.43, -0.08, -0.09], [0.27, 0.86, -0.43], -9],
  bat: [[0.07, [0, -0.24, 0.51], [-0.01, 0.32, 0.98], 64], [0.15, [-0.12, -0.07, 0.44], [-0.56, 0.81, 0.4], 28], [0.26, [-0.15, 0.05, 0.37], [-0.47, 0.92, -0.16], 19], [0.45, [-0.15, 0.11, 0.31], [-0.27, 0.88, -0.4], 13], [0.78, [-0.09, 0.05, 0.32], [-0.17, 0.95, -0.16], 4]] };
// The other way round: he opens up to the bowler as the bat goes back over the front leg, and it takes his chest back to point.
STROKES.reverse_sweep = { foot: 'kneel', elbow: 0, heel: 1, turn: 0.3,
  body: [[-0.34, 10, 0, 8, 6, 0.46, 0.74, 0], [-0.17, 40, 58, 14, 18, 0.56, 0.58, 0], [0, 34, 44, 20, 28, 0.62, 0.44, 0], [0.12, 26, 24, 24, 27, 0.62, 0.42, 0], [0.32, 18, 6, 27, 20, 0.6, 0.42, 0], [0.75, 18, 6, 26, 19, 0.6, 0.43, 0]] };

// Where your own figure's feet go in a stroke, from where they were: the front foot [off, forward], the back foot
// [off, forward] (m), and how far the front one opens on top of what the hips turn it (rad).
const OWN_FEET = {
  forward_defence: [0.05, 0.35, 0, 0, 0.25], back_defence: [0, -0.14, 0.05, -0.18, 0.1], straight_drive: [0.02, 0.33, 0, 0, 0.2], cover_drive: [0.1, 0.32, 0, 0, 0.2],
  lofted_drive: [0.04, 0.32, 0, 0, 0.15], back_foot_punch: [0, -0.1, 0.05, -0.17, 0.1], flick: [-0.1, 0.2, 0, 0, 0.2], square_cut: [0, 0, 0.08, -0.16, 0.05], late_cut: [0, 0, 0.08, -0.16, 0],
  pull: [-0.14, 0.04, 0.08, -0.14, 0.35], hook: [-0.14, 0.02, 0.08, -0.14, 0.35], sweep: [0.05, 0.35, 0, 0, 0.2], slog_sweep: [-0.05, 0.35, 0, 0, 0.25], reverse_sweep: [0.08, 0.35, 0, 0, 0.1],
};
export const ownFeet = (name) => OWN_FEET[name];
// The body at d (s from contact) for your own figure: [ , hips, chest, lean off, lean to the bowler (deg), weight on the front
// foot, pelvis height (m), the back heel up (rad), how far the knees go with the ball (0..1), which way that is for the front one
// (deg), the front shoulder up (deg)].
export const ROW = 11;
export function strokeRow(name, d, out) {
  const D = STROKES[name], front = D.foot === 'front';
  curve(D.own || D.body, d, out); out[10] = out[7];
  out[7] = (0.25 * Math.min(1, D.heel / 0.3) * sstep(-0.16, 0, d) + 0.75 * D.heel * sstep(-0.05, 0.28, d)) * (front ? 1 : 0.8);      // (a back-foot block: off a flat foot)
  out[8] = front ? sstep(-0.3, -0.06, d) : 0; out[9] = D.knee || 98;
  return out;
}
// Which way round each elbow is (arms.js: hint), in degrees. On guard, with the bat up or down; and through a stroke, at these times
// from contact: the smoothest way that is easy for the arm all along, from guard and back there, worked out from the tables above
// by tools/strokes/elbows.mjs (run it again when they change).
const GUARD_WAY = { L: 58, R: -38 };
export const GUARD_WAYS = { L: GUARD_WAY.L * RAD, R: GUARD_WAY.R * RAD };
export const ELBOW_AT = [-0.44, -0.36, -0.3, -0.25, -0.21, -0.18, -0.15, -0.12, -0.09, -0.06, -0.03, 0, 0.03, 0.06, 0.09, 0.12, 0.15, 0.18, 0.22, 0.26, 0.3, 0.35, 0.42, 0.5, 0.6, 0.7, 0.8, 0.88, 0.96, 1.04, 1.12, 1.2, 1.28, 1.36];
export const ELBOWS = {
  leave: { L: [57, 47, 51, 52, 42, 35, 32, 32, 32, 33, 38, 40, 41, 41, 39, 39, 38, 38, 36, 36, 36, 36, 36, 36, 35, 33, 35, 38, 38, 38, 38, 42, 54, 58],
    R: [-40, -55, -61, -61, -59, -58, -58, -58, -58, -57, -52, -48, -47, -47, -48, -50, -51, -53, -54, -56, -57, -57, -57, -51, -49, -49, -39, -33, -33, -36, -36, -34, -31, -37] },
  leave_late: { L: [57, 48, 57, 61, 57, 58, 61, 61, 59, 54, 48, 44, 39, 38, 38, 38, 38, 38, 38, 37, 36, 33, 31, 30, 27, 24, 32, 37, 38, 35, 36, 41, 54, 58],
    R: [-43, -73, -75, -68, -57, -47, -38, -38, -42, -45, -49, -54, -58, -60, -60, -60, -58, -56, -55, -55, -57, -58, -58, -57, -51, -49, -38, -32, -31, -35, -36, -35, -32, -37] },
  sway: { L: [57, 42, 45, 46, 49, 53, 57, 62, 66, 69, 71, 72, 74, 74, 74, 73, 72, 71, 69, 66, 63, 60, 55, 50, 44, 39, 38, 38, 36, 36, 39, 51, 55, 58],
    R: [-37, -31, -31, -30, -25, -22, -18, -15, -13, -12, -11, -10, -10, -12, -13, -15, -16, -17, -19, -21, -22, -22, -21, -21, -22, -24, -27, -30, -32, -33, -33, -32, -30, -37] },
  pull: { L: [61, 103, 93, 72, 57, 47, 38, 30, 29, 33, 41, 66, 83, 57, 40, 27, 26, 28, 29, 27, 26, 26, 29, 33, 32, 33, 48, 65, 72, 61, 59, 59, 96, 62],
    R: [-37, -32, -48, -40, -27, -25, -30, -39, -46, -46, -43, -48, -46, -41, -52, -73, -79, -79, -79, -76, -75, -72, -68, -63, -66, -65, -45, -28, -22, -27, -31, -44, -42, -39] },
  duck: { L: [58, 53, 58, 51, 50, 50, 50, 51, 53, 55, 57, 57, 55, 52, 51, 51, 51, 51, 52, 54, 54, 54, 51, 45, 40, 39, 42, 42, 42, 39, 39, 46, 55, 58],
    R: [-36, -21, -14, -21, -28, -32, -33, -33, -31, -29, -26, -24, -24, -24, -24, -24, -22, -22, -22, -22, -22, -23, -25, -29, -34, -39, -32, -30, -30, -32, -33, -33, -30, -37] },
  flick: { L: [57, 47, 53, 70, 83, 93, 110, 129, 146, 157, 160, 163, 171, 177, 179, 172, 183, 213, 254, 276, 326, 351, 350, 354, 368, 392, 411, 413, 404, 395, 394, 398, 443, 420],
    R: [323, 331, 342, 359, 368, 368, 366, 364, 358, 347, 314, 278, 243, 233, 237, 242, 245, 249, 255, 262, 269, 278, 285, 282, 282, 293, 313, 323, 311, 300, 302, 312, 321, 322] },
  square_cut: { L: [63, 90, 81, 64, 45, 41, 45, 58, 73, 82, 77, 65, 58, 59, 53, 45, 39, 36, 36, 37, 33, 29, 29, 30, 27, 26, 36, 36, 24, 20, 29, 32, 80, 61],
    R: [-37, -31, -24, -21, -24, -30, -32, -29, -26, -23, -22, -20, -12, -14, -22, -34, -43, -51, -54, -57, -64, -71, -72, -69, -71, -72, -65, -67, -88, -93, -81, -58, -40, -39] },
  forward_defence: { L: [58, 59, 78, 93, 90, 98, 113, 131, 152, 167, 164, 158, 158, 162, 166, 168, 168, 168, 168, 168, 168, 168, 168, 170, 183, 199, 204, 207, 206, 201, 191, 175, 138, 62],
    R: [323, 330, 338, 349, 353, 350, 344, 337, 312, 274, 237, 215, 208, 213, 216, 216, 216, 216, 216, 217, 219, 219, 219, 217, 215, 215, 215, 214, 213, 209, 209, 294, 323, 321] },
  push: { L: [57, 47, 62, 70, 84, 100, 114, 129, 147, 160, 161, 160, 164, 170, 172, 168, 148, 136, 131, 128, 127, 126, 126, 129, 135, 143, 158, 165, 167, 179, 174, 172, 138, 62],
    R: [323, 330, 336, 344, 347, 345, 339, 332, 306, 267, 233, 216, 208, 212, 215, 216, 214, 212, 212, 212, 211, 210, 209, 210, 207, 201, 209, 213, 213, 203, 202, 275, 321, 321] },
  hook: { L: [57, 36, 33, 48, 59, 56, 42, 32, 37, 51, 73, 102, 115, 85, 53, 34, 29, 30, 29, 29, 27, 27, 31, 35, 32, 31, 47, 69, 75, 66, 63, 58, 94, 60],
    R: [-37, -38, -50, -32, -17, -22, -35, -49, -50, -39, -26, -26, -29, -36, -44, -64, -72, -75, -75, -72, -69, -68, -63, -60, -62, -64, -46, -30, -21, -27, -31, -40, -42, -39] },
  cover_drive: { L: [58, 61, 89, 96, 82, 75, 77, 94, 116, 136, 153, 175, 184, 187, 189, 184, 180, 182, 184, 186, 189, 189, 189, 186, 180, 180, 188, 198, 194, 194, 185, 170, 128, 60],
    R: [-37, -33, -25, -8, -5, -7, -11, -12, -15, -21, -32, -43, -43, -37, -30, -22, -18, -21, -27, -36, -43, -49, -50, -40, -30, -33, -28, -17, -9, 1, -12, -27, -39, -39] },
  lofted_drive: { L: [58, 54, 65, 83, 80, 80, 83, 97, 123, 154, 170, 173, 160, 143, 120, 93, 73, 65, 63, 59, 54, 51, 50, 55, 53, 47, 50, 55, 56, 46, 39, 39, 89, 60],
    R: [-37, -36, -36, -25, -8, -2, -6, -9, -12, -19, -36, -57, -52, -41, -32, -30, -34, -37, -40, -47, -59, -75, -82, -77, -78, -81, -73, -56, -48, -57, -70, -57, -40, -38] },
  straight_drive: { L: [61, 83, 80, 81, 84, 86, 98, 117, 142, 164, 168, 171, 180, 184, 182, 169, 153, 150, 151, 152, 152, 151, 150, 152, 153, 155, 170, 183, 182, 188, 186, 171, 128, 60],
    R: [-36, -30, -24, -8, 1, 0, -6, -12, -18, -29, -52, -68, -64, -51, -44, -39, -37, -37, -39, -40, -42, -43, -43, -39, -36, -34, -18, -3, 8, 9, -9, -26, -36, -38] },
  charge: { L: [61, 78, 75, 79, 78, 75, 78, 99, 129, 156, 165, 170, 157, 141, 121, 92, 62, 44, 39, 37, 33, 27, 28, 35, 30, 20, 32, 50, 57, 54, 53, 50, 94, 60],
    R: [-37, -13, -3, -1, -4, -9, -14, -11, -7, -16, -38, -62, -63, -54, -48, -44, -48, -52, -53, -57, -69, -85, -91, -87, -89, -93, -82, -57, -45, -50, -60, -48, -29, -38] },
  back_defence: { L: [61, 94, 84, 64, 66, 72, 82, 104, 135, 159, 164, 170, 175, 178, 174, 162, 150, 144, 142, 141, 139, 138, 137, 140, 149, 155, 177, 207, 185, 204, 186, 153, 139, 63],
    R: [324, 328, 318, 330, 336, 331, 319, 306, 277, 244, 232, 227, 224, 222, 218, 215, 215, 215, 215, 215, 215, 213, 213, 216, 225, 219, 212, 210, 210, 280, 335, 333, 323, 321] },
  late_cut: { L: [59, 67, 70, 63, 52, 46, 52, 69, 88, 101, 91, 73, 53, 62, 61, 52, 50, 47, 45, 45, 45, 45, 45, 47, 52, 73, 138, 161, 183, 189, 183, 171, 135, 62],
    R: [-37, -28, -18, -12, -13, -16, -16, -11, -8, -6, -13, -11, -16, -22, -20, -20, -24, -27, -30, -33, -34, -34, -34, -30, -30, -37, -33, -29, -27, -27, -27, -33, -39, -39] },
  sweep: { L: [57, 54, 54, 52, 47, 40, 32, 34, 42, 57, 62, 63, 59, 40, 27, 20, 15, 12, 12, 14, 15, 18, 24, 26, 26, 30, 48, 57, 57, 54, 54, 66, 100, 62],
    R: [325, 352, 357, 356, 349, 340, 328, 326, 323, 303, 286, 266, 247, 266, 279, 273, 266, 263, 263, 264, 268, 272, 279, 281, 279, 281, 300, 326, 338, 334, 315, 314, 320, 321] },
  slog_sweep: { L: [57, 44, 47, 54, 61, 68, 78, 91, 105, 115, 124, 151, 156, 113, 76, 47, 36, 33, 33, 31, 29, 25, 25, 30, 26, 24, 36, 49, 54, 51, 47, 51, 91, 60],
    R: [-36, -21, -18, -14, -14, -19, -29, -42, -55, -57, -50, -55, -64, -55, -43, -48, -57, -61, -60, -60, -64, -72, -76, -73, -73, -73, -57, -36, -21, -28, -37, -39, -39, -39] },
};
const _way = [0, 0, 0], wayRows = {};
export function elbowWays(name, d, out, own = false) {
  const W = ELBOWS[name]; if (!W || (own && STROKES[name].own)) return null;
  curve(wayRows[name] ||= ELBOW_AT.map((t, i) => [t, W.L[i], W.R[i]]), d, _way);
  out.L = _way[1] * RAD; out.R = _way[2] * RAD;
  return out;
}
// A stroke's phase (shotSense.js: 0 stance, 1 top of the backlift, 2 contact, 3 finish) as d.
const PHASE = [-0.34, -0.17, 0, 0.32];
export function phaseTime(p) { const i = clamp(Math.floor(p), 0, 2); return mix(PHASE[i], PHASE[i + 1], clamp(p - i, 0, 1)); }

const NAMES = { defend: 'forward_defence', backdef: 'back_defence', flick: 'flick' };
// How he leaves a ball: swaying out of a short one's way, a late withdrawal from one close to off stump (now and then), or
// shouldering arms. null: he plays at it, or ducks. (Over the top of the stumps at the height of his ribs his lifted arms would
// be in its way: he sways from it. The hands drawn back late stay low: only over a ball below them.)
export function leaveKind(p) {
  const I = p.info, s = p.shot, now = (k) => (p.t0 * k) % 1;
  if (s.type !== 'leave' || !I) return null;
  if (s.duck) return I.yb < 1.7 && I.xb > -0.22 && now(5.17) < 0.5 ? 'sway' : null;      // (swaying his head goes to leg: only from a ball outside it)
  return I.yb > (I.xb < 0.06 ? 0.8 : I.xb < 0.3 ? 0.98 : 1.15) ? 'sway' : I.yb < 0.8 && I.xb > 0.05 && I.xb < 0.42 && now(7.31) < 0.6 ? 'late' : 'shoulder';
}
// The stroke a plan is played with.
export function strokeName(p) {
  const s = p.shot;
  if (s.type === 'leave') return p.leaveKind === 'sway' ? 'sway' : s.duck ? 'duck' : p.leaveKind === 'late' ? 'leave_late' : 'leave';
  if (s.type === 'drive') return p.adv > 0 ? (s.loft > 0.14 ? 'charge' : 'straight_drive') : s.loft > 0.22 ? 'lofted_drive' : s.ang > 0.2 ? 'cover_drive' : 'straight_drive';
  if (s.type === 'pull') return p.C && p.C.y > 1.27 ? 'hook' : 'pull';
  if (s.type === 'cut') return s.ang > 1.3 ? 'late_cut' : 'square_cut';
  if (s.type === 'sweep') return s.slog ? 'slog_sweep' : 'sweep';
  if (s.push) return 'push';
  return NAMES[s.type] || null;
}

const _row = [];
const LAND = { front: -0.075, kneel: -0.12 };       // when the foot that goes to the ball is down (s from contact); any other: -0.1

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const _a = V(), _b = V(), _c = V(), _d = V(), _q = Q(), _q2 = Q(), UP = new THREE.Vector3(0, 1, 0), ZERO = [0, 0, 0];
const dir = (v, out) => out.set(v[0], v[1], -v[2]);
const upY = (q) => 1 - 2 * (q.x * q.x + q.z * q.z);       // how upright the handle is
// How far the lowest corner of the blade is above the turf.
const toeClear = (p, q) => p.y - 0.85 * upY(q) - 0.075 * Math.abs(2 * (q.x * q.y + q.z * q.w)) - 0.028 * Math.abs(2 * (q.y * q.z - q.x * q.w));
// The toe kept out of the turf: the bat slid up along its handle.
export function offTurf(p, q) {
  const low = 0.008 - toeClear(p, q), u = upY(q);
  if (low <= 0 || u < 0.3) return;
  const k = low / u;
  p.x += 2 * (q.x * q.y - q.z * q.w) * k; p.y += low; p.z += 2 * (q.y * q.z + q.x * q.w) * k;
}
const facingYaw = (deg) => HALF + deg * RAD;
// How much of the trunk's lean each part of it takes.
export const TILT = { hips: 0.5, spine: 1.2, chest: 1.35 };
// A part of the trunk facing f (deg), tilted with the trunk's line A: `share` of its lean, all of it leaning back.
const _tx = V(), _tq = Q();
export function trunkQuat(A, f, share, out, up = 0) {
  const l = hyp(A.x, A.z), a = l > 1e-6 ? Math.acos(clamp(A.y, -1, 1)) / l : 0, c = Math.cos(f * RAD), s = -Math.sin(f * RAD);
  const back = Math.min(0, A.x * c + A.z * s) * (1 - share), x = A.x * share + c * back, z = A.z * share + s * back, n = hyp(x, z);
  if (n > 1e-6) out.setFromAxisAngle(_tx.set(z / n, 0, -x / n), n * a); else out.identity();
  out.multiply(_tq.setFromAxisAngle(UP, facingYaw(f)));
  return up ? out.multiply(_tq.set(0, 0, Math.sin(up * RAD / 2), Math.cos(up * RAD / 2))) : out;
}
const THIGH = 0.427, SHIN = 0.42, ANKLE = 0.071, TOES = 0.218;                  // the batter's leg (m)
const FLAT = 0.885, TIPTOE = 0.97;                      // how high his hips are at most over flat feet, and up on his toes (m)
const SHOULDER = 0.182, GRIPS = 0.105, ARM = 0.6;       // half his shoulders, his hands' spacing on the handle, a shoulder to the bat in that hand
// (the downswing's detour round the back leg, StrokeSolver.guard: worked out at these times, at most this far (m))
const WIDE_AT = [-0.17, -0.13, -0.1, -0.08, -0.062, -0.046, -0.03, -0.014, 0], WIDEST = [0, 0.22, 0.22, 0.22, 0.19, 0.15, 0.1, 0.05, 0], _w = [];
const GUARD = 1.38, RECOVERED = 2.25, _ph = [];      // the tables' last row: on guard again; when that is, from contact (s)
const _h = V(), _k = V(), _f = V(), _u = V(), _p = V(), _o = { p: V(), q: Q() }, _now = [];

// Works a plan's stroke out at any time. One per figure: all storage is its own.
export class StrokeSolver {
  constructor() {
    this.S = V(); this.P = V(); this.A = V(); this.H = V(); this.S0 = V(); this.q0 = Q(); this.lean = [0, 0]; this.shift = V();
    this.fL = V(); this.fR = V(); this.fF = { L: [0, 0], R: [0, 0] }; this.hj = { L: V(), R: V() };
    this.keys = []; this.nk = 0; this.body = []; this.read = V(); this.pivot = [0, 0]; this.was = [];
    this.bat = { p: V(), q: Q() };
    this.wide = WIDE_AT.map((d) => [d, 0]);
    this.tip = 0; this.way = 0; this.home = V(); this.steps = 2; this.tail = [[-1, -1], [0, 0], [0, 0], [0, 0], [0, 0]];
  }

  // plan: the AI's (aiBatter.js); poseAt(t, out): the physics' bat, `pose` an `out` for it; stance: the stance's feet;
  // t: now; advNow: how far down the pitch he is (m)
  begin(plan, poseAt, pose, stance, t = Infinity, advNow = plan.adv || 0) {
    this.plan = plan; this.poseAt = poseAt; this.out = pose; this.st = stance;
    this.name = strokeName(plan); this.def = STROKES[this.name];
    const D = this.def; if (!D) return false;
    const adv = plan.adv || 0;
    this.adv = adv; this.leave = D.foot === 'none';
    // (how much of the way home from down the pitch he has done)
    this.way = adv > 0 && t > plan.tBack ? clamp(1 - advNow / adv, 0, 1) : 0;
    // Contact. Drawn at Tc: when the ball will meet the bat -- or, a swing that misses by a long way (the bat coming down
    // after the stumps are hit), just early or late. Tp: the time that is on the physics' bat. `inside` 1: the ball goes past
    // the inside edge (at xPass) -- the pad where it finds it, the bat outside it. What the bounce changes comes in over a moment.
    // `read`: where he still has the ball wrong, before he corrects it (AIBatter.adjust).
    const M = this.leave ? null : plan.seen, W = M && M.was, aim = plan.TcTo ?? plan.Tc, beaten = (m) => (m.x != null && (m.was || (plan.ex && plan.ex.kind)) ? 1 : 0);
    const k = W ? sstep(M.t, M.t + clamp(drawnAt(M) - M.t - 0.05, 0.02, 0.2), t) : 1, blend = (f) => (W ? mix(f(W), f(M), k) : f(M));
    this.Tc = this.leave ? plan.tPass : M ? blend(drawnAt) : aim; this.Tp = this.leave ? this.Tc : M ? aim + blend(lagOf) : aim;
    this.recover();
    this.inside = M ? blend(beaten) : 0; this.xPass = M ? M.x ?? (W ? W.x : null) : null; this.read.set(0, 0, 0);
    if (!this.leave && plan.blendStart >= 0) {
      const a = plan.blendStart, b = a + plan.blendDur, k = sstep(a, b, t) - sstep(a, b, this.Tp), F = plan.Cfrom, C = plan.Cto;
      this.read.set((C.x - F.x) * k, (C.y - F.y) * k, (C.z - F.z) * k);
    }
    // (worked out again only when something in it changes)
    const now = _now, was = this.was; let same = true;
    now[0] = plan.t0; now[1] = this.Tc; now[2] = this.Tp; now[3] = this.inside; now[4] = adv; now[5] = plan.blendStart; now[6] = this.read.x; now[7] = this.read.y; now[8] = this.name;
    for (let i = 0; i < 9; i++) if (now[i] !== was[i]) { same = false; was[i] = now[i]; }
    if (same) return true;
    this.slide = this.off = this.turn = this.tilt = this.aside = this.tip = 0;
    if (this.leave) {
      this.lean[0] = this.lean[1] = 0; this.shift.set(0, 0, 0); this.ready = plan.tCommit - this.Tc;
      for (const s of SIDES) { this.fF[s][0] = stance[s][0] + D.step[s][0]; this.fF[s][1] = stance[s][1] - D.step[s][1]; }
      this.bake();
      return true;
    }
    // the hands as the ball is met
    // (drawn slid along its own handle where the hands could not be there: up off the turf for a ball at his toes, down for
    // one at his chest, met high on the blade. The face stays in the physics' own plane, so the ball still meets it.)
    let low = 9;
    for (let d = -0.02; d < 0.021; d += 0.01) { poseAt(this.Tp + d, pose); const u = upY(pose.q); if (u > 0.3) low = Math.min(low, toeClear(pose.p, pose.q) / u); }
    poseAt(this.Tp, pose);
    const uy = upY(pose.q), top = D.high || 1.3;
    if (low < 0.012) this.slide = 0.012 - low;
    else if (uy > 0.6 && pose.p.y > top) this.slide = -Math.min(0.32, (pose.p.y - top) / uy);
    // (a cross bat at a ball above his shoulders: the drawn bat turned in the plane of its face, about where it meets the
    // ball, so that his hands are up by his shoulders and not over his head: the blade goes up to the ball)
    const on = M && M.on; this.pivot[0] = on ? clamp(on.x, -0.08, 0.08) : 0; this.pivot[1] = on ? clamp(on.y, -0.85, -0.2) : -0.62;
    this.tilt = (D.tilt || 0) * RAD;
    if (D.cross) {
      const q = _q.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w); _a.set(-this.pivot[0], -this.pivot[1], 0).applyQuaternion(q);
      const n = _b.set(0, 0, 1).applyQuaternion(q), ty = n.z * _a.x - n.x * _a.z, A = hyp(_a.y, ty), ball = pose.p.y - _a.y, up = HANDS_UP + 0.35 * (ball - HANDS_UP);
      if (pose.p.y > up && A > 0.05) { const f = Math.atan2(ty, _a.y); this.turn = f - Math.sign(f) * Math.acos(clamp((up - ball) / A, -1, 1)); }
    }
    this.at(0); this.H.copy(this.out.p); this.q0.set(this.out.q.x, this.out.q.y, this.out.q.z, this.out.q.w);
    this.a0 = D.slot ? -0.001 : -0.042; this.a1 = D.slot ? 0.001 : 0.02;
    // the shoulders where those arms meet the bat, and both hands within an arm's reach while the bat is the physics' own
    const R = D.reach, S0 = this.S0.set(this.H.x - R[0], this.H.y - R[1], this.H.z + R[2]);
    for (let i = 0; i < 5; i++) {
      this.plant(S0);
      let e = 0, n = D.slot ? 1 : 3, ux = 0, uz = 0;
      for (let k = 0; k < n; k++) {
        const d = D.slot || k === 0 ? 0 : k === 1 ? this.a0 : this.a1;
        this.bodyAt(d); this.at(d); const o = this.over(this.out.p, this.out.q); if (o > e) { e = o; ux = _u.x; uz = _u.z; }
      }
      if (e < 0.004) break;
      const l = hyp(ux, uz), k = Math.min(0.25, e / Math.max(0.35, l)) / Math.max(1e-3, l); S0.x += ux * k; S0.z += uz * k;
    }
    this.goHome(); this.bake();
    // (late on it, the bat would come through his back thigh as he meets the ball: he stays to leg of it)
    if (D.slot) for (let i = 0; i < 2; i++) {
      let e = 0; for (let d = 0; d < 0.03; d += 0.007) e = Math.max(e, this.legRoom(d));
      if (e < 0.01) break;
      e = Math.min(e + 0.01, 0.16); this.aside += e; S0.x -= e; this.plant(S0); this.goHome(); this.bake();
    }
    return true;
  }

  // The stroke's tables run in real time through the finish; then he gets up out of it in his own time. Down the pitch he
  // turns for home at plan.tBack (having hit it: held till then; beaten: as soon as the bat has gone through) and is back in
  // his stance as he gets there. tail: [s from contact, where that is in the tables].
  recover() {
    const T = this.tail, p = this.plan, a = p.tBack - this.Tc, on = 0.6;
    let from = on, out = on + 0.4, at = 0.8, end = RECOVERED;
    if (this.adv > 0) {
      end = a + p.backT;
      if (a > on) { out = a; at = 0.76; } else { from = Math.min(Math.max(a, 0.2), 0.3); out = mix(from, end, 0.3); at = 0.7; }
    }
    T[2][0] = T[2][1] = from; T[3][0] = out; T[3][1] = at; T[4][0] = end; T[4][1] = GUARD;
  }
  phase(d) { return d <= this.tail[2][0] ? d : curve(this.tail, d, _ph)[1]; }
  // Back on guard at d.
  done(d) { return d >= this.tail[4][0]; }
  // The way home from down the pitch: where it takes him, and how many steps of the front foot that is (one less of the back one).
  goHome() {
    const S = this.st, F = this.fF;
    if (!(this.adv > 0)) return;
    this.home.set((S.L[0] + S.R[0] - F.L[0] - F.R[0]) / 2, 0, (S.L[1] + S.R[1] - F.L[1] - F.R[1]) / 2);
    this.steps = Math.max(2, Math.round((S.L[1] - F.L[1]) / 0.6));
  }

  // The feet and the body for shoulders at S0 as the ball is met.
  plant(S0) {
    const D = this.def, plan = this.plan, adv = this.adv, Q0 = this.q0;
    const r = curve(D.body, 0, _row), base = [r[3], r[4], r[6], r[5]], fh = r[1], fc = r[2]; let sx = S0.x;
    if (D.foot !== 'back') {
      for (const s of SIDES) { this.fF[s][0] = plan.feet[s][0] - this.aside; this.fF[s][1] = plan.feet[s][1] - adv; }
      if (D.foot === 'front') {
      // the front foot lands inside the line of the bat, which comes through beside the pad
      // (a ball that beats the inside edge finds the pad where the AI has it: there the bat goes outside it)
      const x = this.H.x - this.off + 0.55 * 2 * (Q0.z * Q0.w - Q0.x * Q0.y);
      const past = this.xPass != null && this.xPass < x ? this.inside : 0, over = Math.max(0, this.fF.L[0] - (x - D.clear - (D.near ? 0 : 0.3 * Math.max(0, -(plan.shot.ang || 0)))));
      this.fF.L[0] -= over * (1 - past); this.fF.L[1] += (D.near || 0) * (1 - past);
      // (and no further down the pitch than his head can be over it with his arms out to the ball, but a stride from where it was)
      if (D.lead) this.fF.L[1] = Math.max(this.fF.L[1], Math.min(S0.z - D.lead[0], this.st.L[1] - adv - D.lead[1]));
      const off = Math.min(0.2, over * past); this.H.x += off - this.off; S0.x += off - this.off; sx = S0.x; this.off = off;
      // (no longer a stride than he can stand up out of: the back foot comes up after it)
      }
      const L = this.fF.L, B = this.fF.R, dx = B[0] - L[0], dz = B[1] - L[1], l = hyp(dx, dz), most = D.foot === 'kneel' ? 0.95 : D.hold || !D.drag ? 0.88 : 0.74;
      if (l > most) { B[0] = L[0] + dx * most / l; B[1] = L[1] + dz * most / l; }
      for (let pass = 0; ; pass++) {
        this.pelvisAt(1, base[3], base[2], this.P);
        // the shoulders where the arms meet the bat: his hips go part of the way (they go back as he leans out over the ball) ..
        this.shoulders(this.P, base[0], base[1], fh, fc, _c);
        const hx = clamp(0.6 * (S0.x - _c.x), -0.14, 0.05), hz = clamp(0.6 * (S0.z - _c.z), -0.1, 0.14);
        this.P.x += hx; this.P.z += hz;
        // .. and he leans the rest
        this.shoulders(this.P, 0, 0, fh, fc, _b).sub(this.P); _b.set(S0.x - this.P.x - _b.x, S0.y - this.P.y, S0.z - this.P.z - _b.z);
        const up = Math.max(0.2, _b.y);
        this.lean[0] = clamp(Math.atan2(_b.x, up) / RAD - base[0], -22, 26);
        this.lean[1] = clamp(Math.atan2(-_b.z, up) / RAD - base[1], Math.max(-24, (D.least ?? -90) - base[1]), 26);
        // (what a lean cannot reach, the hips go to: a little)
        this.shoulders(this.P, base[0] + this.lean[0], base[1] + this.lean[1], fh, fc, _c);
        this.shift.subVectors(S0, _c); this.shift.y = clamp(this.shift.y, -0.1, 0.05);
        const m = hyp(this.shift.x, this.shift.z), k = m > 0.1 ? 0.1 / m : 1, left = this.shift.z * (1 - k), far = this.shift.z + hz + 0.06; this.shift.x = this.shift.x * k + hx; this.shift.z = this.shift.z * k + hz;
        // (hands too near for a stride that long -- a yorker at his feet, or met late in the swing: he stays back on the crease;
        // the ball met well in front of him: he goes further out to it, not down over his front foot)
        if (pass || (left < 0.02 && far > -0.02)) break;
        if (far < 0) { const more = Math.max(-0.3, far); L[1] += more; B[1] += more; }
        else { L[1] += Math.min(0.45, left / base[3]); B[1] = Math.max(B[1], Math.min(-0.62, B[1] + left * 0.5)); }
      }
    } else {
      // back foot: he gets his whole body to where the arms reach; the feet go under it
      this.shoulders(_b.set(0, 0, 0), base[0], base[1], fh, fc, _c);
      this.lean[0] = D.cross ? -16 * sstep(1.38, 1.58, this.H.y) : 0; this.lean[1] = 0;      // (over his head: his head goes away from it)
      this.shoulders(_b, base[0] + this.lean[0], base[1], fh, fc, _c);
      const px = clamp(sx - _c.x, -0.8, 0.27), pz = clamp(S0.z - _c.z, -1.45, -0.78);
      const sy = S0.y - _c.y;                    // (the pelvis height that would put the hands right)
      this.shift.set(0, clamp(sy - base[2], -0.12, TIPTOE - base[2]), 0);
      // (up on his toes for a ball that gets up; blocking, that much of what it would take)
      this.tip = Math.asin(clamp((D.hold ? 0.3 * (sy - FLAT) : base[2] + this.shift.y - FLAT) / TOES, 0, 0.42));
      const F = D.feet, w = base[3];
      const cx = px + 0.055 - (F.R[0] * (1 - w) + F.L[0] * w), cz = pz + (F.R[1] * (1 - w) + F.L[1] * w);
      for (const s of SIDES) { this.fF[s][0] = cx + F[s][0]; this.fF[s][1] = cz - F[s][1]; }
      if (D.clear) this.fF.L[0] = Math.min(this.fF.L[0], this.H.x + 0.55 * 2 * (Q0.z * Q0.w - Q0.x * Q0.y) - D.clear);
      if (this.fF.R[1] > -0.5) { const o = this.fF.R[1] + 0.5; this.fF.R[1] -= o; this.fF.L[1] -= o; }   // (off his stumps)
    }
  }
  // How far (m) the further hand is out of its arm's reach with the bat at p, q, the body as bodyAt left it; _u: from that
  // shoulder to that hand (a unit vector).
  over(p, q) {
    trunkQuat(this.A, this.body[2], TILT.chest, _q2, this.body[7]); _h.set(SHOULDER, 0, 0).applyQuaternion(_q2);
    const yx = 2 * (q.x * q.y - q.z * q.w), yy = upY(q), yz = 2 * (q.y * q.z + q.x * q.w), S = this.S;
    _k.set(p.x - S.x + _h.x, p.y - S.y + _h.y, p.z - S.z + _h.z);                                                  // the bottom hand from the back shoulder
    _u.set(p.x + yx * GRIPS - S.x - _h.x, p.y + yy * GRIPS - S.y - _h.y, p.z + yz * GRIPS - S.z - _h.z);           // the top hand from the front one
    const a = _k.length(), b = _u.length();
    if (a > b) _u.copy(_k).divideScalar(a); else _u.divideScalar(Math.max(b, 1e-6));
    return Math.max(a, b) - ARM;
  }

  // The middle of the shoulders, the hips at P, the trunk leaning off / bow, hips and chest facing fh, fc (deg). A: its line.
  shoulders(P, off, bow, fh, fc, out) {
    const x = Math.tan(off * RAD), z = -Math.tan(bow * RAD), n = 1 / Math.sqrt(1 + x * x + z * z), A = this.A.set(x * n, n, z * n), m = (fh + fc) / 2;
    const fx = FRONT_HIPS * Math.cos(fh * RAD) + FRONT_CHEST * Math.cos(m * RAD), fz = -FRONT_HIPS * Math.sin(fh * RAD) - FRONT_CHEST * Math.sin(m * RAD);
    const k = fx * A.x + fz * A.z;               // (square to its line)
    return out.set(P.x + A.x * (TRUNK - k) + fx, P.y + A.y * (TRUNK - k), P.z + A.z * (TRUNK - k) + fz);
  }
  // The pelvis over the feet as they are at step k (0 stance, 1 planted).
  pelvisAt(k, w, y, out) {
    const st = this.st, F = this.fF;
    const lx = mix(st.L[0], F.L[0], k), lz = mix(st.L[1], F.L[1], k), rx = mix(st.R[0], F.R[0], k), rz = mix(st.R[1], F.R[1], k);
    return out.set(mix(rx, lx, w) - 0.055, y, mix(rz, lz, w) - 0.01);
  }
  // How far the stride has gone at d (s from contact): 0 stance .. 1 planted, and back.
  stride(d) {
    const p = this.plan, t0 = p.t0 - this.Tc, front = this.def.foot !== 'back', land = LAND[this.def.foot] ?? -0.1;
    const a = this.adv > 0 ? t0 + 0.05 : Math.max(t0 + 0.06, land - (front ? 0.33 : 0.3));
    return sstep(a, land, d);
  }
  back(d) { return sstep(0.78, 1.32, d); }
  // Down on the back knee (a sweep): 0 on his feet .. 1 right down.
  down(d) { return this.def.foot === 'kneel' ? sstep(-0.34, -0.12, d) * (1 - sstep(0.84, 1.26, d)) : 0; }

  // Body row at d into this.body, pelvis into P, middle of the shoulders into S.
  bodyAt(d) {
    const r = curve(this.def.body, d, this.body), back = this.back(d), pre = sstep(this.plan.t0 - this.Tc, -0.3, d);
    const home = this.leave ? READY_BODY : STANCE_BODY;                // (having left it he still has the bat up)
    for (let c = 1; c <= 7; c++) { r[c] = mix(READY_BODY[c - 1], r[c], pre); r[c] = mix(r[c], home[c - 1], back); }
    const u = this.need(d);
    r[3] += this.lean[0] * u; r[4] += this.lean[1] * u;
    this.pelvisAt(this.stride(d) * (this.adv > 0 ? 1 : 1 - back), r[5], r[6], this.P).addScaledVector(this.shift, u);
    this.shoulders(this.P, r[3], r[4], r[1], r[2], this.S);
    // (as low as his legs' reach makes him sit)
    trunkQuat(this.A, r[1], TILT.hips, _q2);
    const most = (THIGH + SHIN) * 0.992; let y = 0;
    for (const s of SIDES) {
      _h.set(s === 'L' ? 0.11 : -0.11, 0.003, 0.065).applyQuaternion(_q2).add(this.P); this.hj[s].copy(_h);
      legAt(this, s, d, ANKLE, TOES, _f, _k);
      if (this.way > 0) _h.addScaledVector(this.home, this.way);
      const dx = _h.x - _f.x, dz = _h.z - _f.z; y = Math.min(y, _f.y + Math.sqrt(Math.max(0.09, most * most - dx * dx - dz * dz)) - _h.y);
    }
    this.P.y += y; this.S.y += y;
    return r;
  }
  // How much there is at d of what meeting the ball asks on top of the tables.
  need(d) { return (d < 0 ? sstep(-0.24, -0.02, d) : 1 - 0.7 * sstep(0.1, 0.45, d) * (this.def.hold ? 0 : 1)) * (1 - this.back(d)); }

  key(d, p = null, q = null) {
    const k = this.keys[this.nk] || (this.keys[this.nk] = { row: [0, 0, 0, 0, 0, 0, 0, 0], q: Q() });
    this.nk++; k.row[0] = d;
    if (p) { k.row[1] = p.x; k.row[2] = p.y; k.row[3] = p.z; }
    if (q) k.q.set(q.x, q.y, q.z, q.w);
    return k;
  }
  // The physics' bat at d, slid along its handle: into this.out.
  at(d) {
    const o = this.out; this.poseAt(this.Tp + d, o);
    const w = sstep(-0.3, -0.06, d) * (1 - sstep(0.75, 1.3, d)), k = this.slide * w, r = this.read;
    if (this.turn) {
      const [x, y] = this.pivot, a = this.turn * w, c = Math.cos(a), s = Math.sin(a); _q.set(o.q.x, o.q.y, o.q.z, o.q.w);
      _d.set(x - (x * c - y * s), y - (x * s + y * c), 0).applyQuaternion(_q); o.p.x += _d.x; o.p.y += _d.y; o.p.z += _d.z;
      _q.multiply(_q2.set(0, 0, Math.sin(a / 2), Math.cos(a / 2))); o.q.x = _q.x; o.q.y = _q.y; o.q.z = _q.z; o.q.w = _q.w;
    }
    if (this.tilt) {
      const y = this.pivot[1], a = this.tilt * w, c = Math.cos(a), s = Math.sin(a); _q.set(o.q.x, o.q.y, o.q.z, o.q.w);
      _d.set(0, y - y * c, -y * s).applyQuaternion(_q); o.p.x += _d.x; o.p.y += _d.y; o.p.z += _d.z;
      _q.multiply(_q2.set(Math.sin(a / 2), 0, 0, Math.cos(a / 2))); o.q.x = _q.x; o.q.y = _q.y; o.q.z = _q.z; o.q.w = _q.w;
    }
    if (k) { _d.set(0, k, 0).applyQuaternion(_q.set(o.q.x, o.q.y, o.q.z, o.q.w)); o.p.x += _d.x; o.p.y += _d.y; o.p.z += _d.z; }
    o.p.x += (this.off + r.x) * w; o.p.y += r.y * w; o.p.z += r.z * w;
    offTurf(o.p, o.q);
    return o;
  }
  phys(d) { this.at(d); return this.key(d, this.out.p, this.out.q); }
  // Going down the pitch he carries the bat with him: how far (m) his hips have gone at d.
  carry(d) { if (!(this.adv > 0)) return 0; this.pelvisAt(this.stride(d), 0.5, 0, _d); const z = _d.z; this.pelvisAt(0, 0.5, 0, _d); return z - _d.z; }
  // The orientation of key k: `from` turned the short way until the toe points along v, then rolled.
  aim(k, from, v, roll) {
    _a.set(0, -1, 0).applyQuaternion(from); dir(v, _b).normalize();
    k.q.setFromUnitVectors(_a, _b).multiply(from);
    if (roll) k.q.multiply(_q.setFromAxisAngle(UP, roll * RAD));
  }

  // The key at d with the hands at h from his shoulders and the toe along v (`from`: the orientation it is turned out of).
  hold(k, h, from, v, roll) {
    this.bodyAt(k.row[0]);
    const S = this.S; k.row[1] = S.x + h[0]; k.row[2] = S.y + h[1]; k.row[3] = S.z - h[2];
    this.aim(k, from, v, roll);
    // (drawn in if one arm would not reach that far)
    _p.set(k.row[1], k.row[2], k.row[3]); const e = this.over(_p, k.q) + 0.01;
    if (e > 0) { k.row[1] -= _u.x * e; k.row[2] -= _u.y * e; k.row[3] -= _u.z * e; }
    return k;
  }

  // The bat's keys: ready, top of the backlift, the physics' own through contact, the follow-through, the stance.
  bake() {
    const D = this.def, p = this.plan, turn = clamp(p.shot.ang || 0, -0.6, 0.9);
    this.nk = 0;
    if (this.leave) {
      this.a0 = 9; this.a1 = -9;
      let from = this.phys(this.ready).q;
      for (const [d, h, v, roll] of D.bat) if (d >= this.ready + 0.06) from = this.hold(this.key(d), h, from, v, roll).q;
      this.phys(GUARD); this.seal();
      return;
    }
    const ready = Math.min(p.tCommit - this.Tc, -0.24);
    this.ready = ready;
    this.phys(ready).row[3] += this.carry(ready);
    const top = this.key(Math.min(-0.15, Math.max(-0.19, ready + 0.08)));
    // (the physics' arc through a ball hit square would come down from behind his back: down outside the pad instead)
    const slot = D.slot ? this.key(-0.068) : null, mid = D.mid ? this.key(-0.034) : null, by = D.by ? this.key(-0.08) : null;
    const i0 = this.nk; if (!slot) { this.phys(this.a0); this.phys(this.a0 / 2); }
    this.phys(0);
    if (!slot) this.phys(this.a1);
    const hit = this.keys[i0].q;
    if (mid) this.hold(mid, D.mid[0], hit, D.mid[1], D.mid[2] || 0);
    if (by) this.hold(by, D.by[0], hit, D.by[1], D.by[2] || 0);
    if (slot) {
      this.hold(slot, D.slot[0], hit, D.slot[1], D.slot[2] || 0);
      // (blocking a ball that has got up, the hands ride up with it, not all at once at the last moment)
      if (D.hold) slot.row[2] += 0.75 * Math.max(0, this.keys[i0].row[2] - this.S.y);
    }
    this.hold(top, D.top[0], slot ? slot.q : by ? by.q : hit, D.top[1], D.top[2] || 0);
    // the follow-through, turned part of the way after the ball (the cover drive's table already goes to the off side)
    const swing = D.foot === 'front' && !D.hold ? turn * 0.5 - (this.name === 'cover_drive' ? 0.175 : 0) : 0, c = Math.cos(swing), s = Math.sin(swing);
    const spun = (v, o) => { o[0] = v[0] * c + v[2] * s; o[1] = v[1]; o[2] = v[2] * c - v[0] * s; return o; };
    let from = this.keys[this.nk - 1].q;
    // (a block: the hands give with the ball a little and stop there)
    if (D.hold) for (const [d, back] of GIVE) { const k = this.keys[i0]; offTurf(_p.set(k.row[1], k.row[2] - 0.2 * back, k.row[3] + back), k.q); this.key(d * D.hold, _p, k.q); }
    for (const [d, h, v, roll] of D.bat) if (d >= this.a1 + 0.03) from = this.hold(this.key(d), spun(h, _sp), from, spun(v, _sv), roll).q;
    // back to guard: the bat comes down in front of him
    const up = D.bat.length > 0 && D.bat[D.bat.length - 1][2][1] > 0;
    for (const [d, h, v, roll] of up ? HOME.up : HOME.down) from = this.hold(this.key(d), h, from, v, roll).q;
    this.poseAt(this.Tp + 9, this.out); offTurf(this.out.p, this.out.q); const g = this.key(GUARD, this.out.p, this.out.q);
    if (this.adv > 0) { g.row[1] -= this.home.x; g.row[3] -= this.home.z; }        // (down the pitch: his path is worked out on the spot, and goes home with him)
    this.seal();
    this.guard();
  }
  seal() {
    // one hemisphere, so the components can be run smoothly through
    for (let i = 0; i < this.nk; i++) {
      const k = this.keys[i], q = k.q;
      if (i && q.dot(this.keys[i - 1].q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      k.row[4] = q.x; k.row[5] = q.y; k.row[6] = q.z; k.row[7] = q.w;
    }
  }
  // The downswing goes outside the back leg: how far to the off side (m) it is moved, by d.
  guard() {
    const W = this.wide, n = W.length; let any = 0;
    for (const w of W) w[1] = 0;
    this.nw = 0;                                  // (measured against the path as it is without)
    if (!this.def.slot) return;
    for (let i = 0; i <= 26; i++) {
      const d = -0.13 + i * 0.005; if (d <= this.ready) continue;
      const e = this.legRoom(d); if (e <= 0) continue;
      for (let j = 1; j < n - 1; j++) if (d > W[j - 1][0] && d < W[j + 1][0]) { W[j][1] = Math.max(W[j][1], e); any = 1; }
    }
    if (any) for (let j = n - 2; j > 0; j--) W[j][1] = Math.min(WIDEST[j], Math.max(W[j][1], 0.6 * W[j + 1][1]));      // (into it and out of it without a jerk)
    this.nw = any;
  }
  // How far the bat at d has to move to the off side to be clear of the back leg.
  legRoom(d) {
    const f = this.bodyAt(d)[1], a = THIGH, b = SHIN, H = _h;
    trunkQuat(this.A, f, TILT.hips, _q2); legAt(this, 'R', d, ANKLE, TOES, _f, _k);
    H.set(-0.11, 0.003, 0.065).applyQuaternion(_q2).add(this.P);
    const D = Math.max(0.3, H.distanceTo(_f));
    _u.subVectors(_f, H).divideScalar(D); _k.sub(H); _k.addScaledVector(_u, -_k.dot(_u)).normalize();
    const ca = clamp((a * a + D * D - b * b) / (2 * a * D), -1, 1); _k.multiplyScalar(a * Math.sqrt(1 - ca * ca)).addScaledVector(_u, a * ca).add(H);
    const o = this.batAt(d, _o), q = o.q, p = o.p;
    const yx = 2 * (q.x * q.y - q.z * q.w), yy = upY(q), yz = 2 * (q.y * q.z + q.x * q.w);
    const ex = 0.095 + 0.075 * Math.abs(1 - 2 * (q.y * q.y + q.z * q.z)) + 0.028 * Math.abs(2 * (q.x * q.z + q.y * q.w));
    const ez = 1.1 * (0.09 + 0.075 * Math.abs(2 * (q.x * q.z - q.y * q.w)) + 0.028 * Math.abs(1 - 2 * (q.x * q.x + q.y * q.y)));
    let e = 0;
    for (let l = -0.18; l > -0.86; l -= 0.11) {
      const x = p.x + yx * l, y = p.y + yy * l, z = p.z + yz * l, hi = y > _k.y, A = hi ? _k : _f, B = hi ? H : _k, t = clamp((y - A.y) / Math.max(0.05, B.y - A.y), 0, 1);
      const g = (z - mix(A.z, B.z, t)) / ez; if (g <= -1 || g >= 1) continue;
      const m = Math.sqrt(1 - g * g), go = mix(A.x, B.x, t) + ex * m - x;
      if (go > 0) e = Math.max(e, go * (1 - g * g * g * g));
    }
    return Math.min(0.22, e);
  }

  // The bat drawn at d (in the tables' time: phase).
  batAt(d, out = this.bat) {
    if (d <= this.ready || (this.leave && d >= GUARD) || (d >= this.a0 && d <= this.a1)) {
      this.at(d);
      out.p.set(this.out.p.x, this.out.p.y, this.out.p.z + (d <= this.ready ? this.carry(d) : 0)); out.q.set(this.out.q.x, this.out.q.y, this.out.q.z, this.out.q.w);
      return out;
    }
    const R = this._rows || (this._rows = []); R.length = this.nk;
    for (let i = 0; i < this.nk; i++) R[i] = this.keys[i].row;
    const r = spline(R, d);
    out.p.set(r[1], r[2], r[3]); out.q.set(r[4], r[5], r[6], r[7]).normalize();
    if (this.nw && d < 0) out.p.x += curve(this.wide, d, _w)[1];
    if (this.way > 0) out.p.addScaledVector(this.home, this.way);
    offTurf(out.p, out.q);
    return out;
  }
}
const _sp = [0, 0, 0], _sv = [0, 0, 0], _sr = [];
const GIVE = [[0.1, 0.03], [0.4, 0.045], [1, 0.045]];
// The way back to guard (bat rows), from a finish with the blade up and from one with it down: down in front of him, round his front knee.
export const HOME = {
  up: [[1, [0.19, -0.36, 0.41], [0.42, -0.15, 0.89], 3], [1.19, [0.22, -0.52, 0.18], [0.54, -0.63, 0.2], 0]],
  down: [[1, [0.38, -0.41, 0.26], [0.1, -0.96, -0.02], -6], [1.19, [0.31, -0.46, 0.2], [0.14, -0.94, -0.15], 0]],
};
// Non-uniform Catmull-Rom (the bat keeps its speed through a key).
function spline(rows, t) {
  const n = rows.length; let i = 0;
  if (t >= rows[n - 1][0]) return rows[n - 1];
  while (i < n - 2 && t > rows[i + 1][0]) i++;
  const A = rows[i], B = rows[i + 1], P = rows[i - 1], N = rows[i + 2], h = B[0] - A[0], u = clamp((t - A[0]) / h, 0, 1), u2 = u * u, u3 = u2 * u;
  for (let c = 1; c < 8; c++) {
    const s = (B[c] - A[c]) / h;
    let m0 = 0, m1 = 0;
    if (P) { const g = A[0] - P[0], sp = (A[c] - P[c]) / g; m0 = (sp * h + s * g) / (g + h); }
    if (N) { const g = N[0] - B[0], sn = (N[c] - B[c]) / g; m1 = (s * g + sn * h) / (g + h); }
    _sr[c] = (2 * u3 - 3 * u2 + 1) * A[c] + (u3 - 2 * u2 + u) * h * m0 + (3 * u2 - 2 * u3) * B[c] + (u3 - u2) * h * m1;
  }
  return _sr;
}

// ------------------------------------------------------------------ the figure
const hip = V(), sh = V(), poleL = V(), poleR = V(), footL = V(), footR = V(), want = V(), have = V(), gaze = V(), ax = V();

// Down the pitch (or home from there) side-on, s of the way: the front foot, then the back one up to it, turn about, n steps of
// the front one and one less of the back one. How far foot `side` has gone (0..1); _up: how high it is in its step (0..1).
let _up = 0;
function tread(side, s, n) {
  const M = 2 * n - 1, w = s * M, O = 0.25; let g = 0, k = 0; _up = 0;
  for (let i = side === 'L' ? 0 : 1; i < M; i += 2, k++) {
    const a = i ? i - O : 0, b = i < M - 1 ? i + 1 + O : M, u = clamp((w - a) / (b - a), 0, 1);
    g += u * u * (3 - 2 * u); _up = Math.max(_up, Math.sin(Math.PI * u));
  }
  return g / k;
}
// Where a foot is at d: its spot, its lift, its yaw and how far the heel is off the ground.
function footAt(so, side, d, out) {
  const D = so.def, p = so.plan, st = so.st[side], F = so.fF[side], front = D.foot === 'front' || D.foot === 'kneel', lead = (side === 'L') === front;
  const t0 = p.t0 - so.Tc, land = LAND[D.foot] ?? -0.1, back = so.back(d);
  let k, lift = 0, x, z;
  const far = hyp(F[0] - st[0], F[1] - st[1]);
  if (so.adv > 0) {
    // down the pitch on his feet, the last step the stride into the shot; and home again
    k = tread(side, so.stride(d), so.steps); lift = 0.09 * _up;
    x = mix(st[0], F[0], k); z = mix(st[1], F[1], k);
  } else {
    if (lead) k = so.stride(d);
    else if (front) k = sstep(Math.max(t0, land - 0.42), land - 0.2, d);
    else k = sstep(Math.max(t0 + 0.1, land - 0.2), -0.03, d);
    k *= 1 - (lead ? back : sstep(1.0, 1.4, d));
    x = mix(st[0], F[0], k); z = mix(st[1], F[1], k);
    lift = Math.min(1, far / 0.3) * (lead ? 0.085 : 0.05) * Math.sin(Math.PI * k);
  }
  // the back toe drags up after the weight as it goes through
  if (D.drag && side === 'R') { const g = D.drag * sstep(0.02, 0.36, d) * (so.adv > 0 ? 1 : 1 - sstep(1.0, 1.4, d)); x += (so.fF.L[0] - F[0]) * g; z += (so.fF.L[1] - F[1]) * g; lift += 0.02 * Math.sin(Math.PI * sstep(0.02, 0.36, d)); }
  let rec = 1 - back;
  if (so.adv > 0) {
    const g = tread(side, so.way, so.steps);
    x = mix(x, st[0], g); z = mix(z, st[1], g); lift = Math.max(lift, 0.09 * _up);
    k *= 1 - g;
    rec = 1 - sstep(0, 1, so.way * (2 * so.steps - 1));       // (its heel comes down as he goes back onto it)
  }
  const open = sstep(-0.2, 0.25, d) * rec;
  let roll = 0, yaw;
  if (side === 'L') yaw = facingYaw(24) + k * D.turn * 0.95 * (front ? 1 : 0.9);
  else {
    // the back foot: up on its toe and turning with the hips as the weight goes through
    yaw = facingYaw(-3) + 0.55 * D.heel * open;
    roll = (0.25 * sstep(-0.16, 0, d) + 0.75 * D.heel * sstep(-0.05, 0.28, d)) * rec;
    if (!front) roll *= 0.8;
  }
  if (so.tip) roll = Math.max(roll, so.tip * so.need(d));
  out.x = x; out.y = lift; out.z = z; out.yaw = yaw; out.roll = roll;
  return out;
}
const fo = { x: 0, y: 0, z: 0, yaw: 0, roll: 0 };
const KNEEL_TOE = 1.2;        // the back heel up when he is down on that knee (rad)
// Leg `s` at d: where its ankle goes (F; F.yaw, F.roll: the foot's) and which way its knee bends (P, a point).
// ank, toe: the ankle's height off the sole and its distance to the toes (m).
function legAt(so, s, d, ank, toe, F, P) {
  const f = footAt(so, s, d, fo), D = so.def, back = toe * (1 - Math.cos(f.roll)) + ank * Math.sin(f.roll);
  F.set(f.x + Math.sin(f.yaw) * back, f.y + ank * Math.cos(f.roll) + toe * Math.sin(f.roll), f.z + Math.cos(f.yaw) * back);
  // (the front knee goes down the pitch over the ball, clear of the bat coming down beside it)
  const kw = D.foot === 'front' ? mix(f.yaw, facingYaw(s === 'L' ? D.knee || 98 : 70), (s === 'L' ? 0.85 : 0.7) * sstep(-0.3, -0.06, d) * (1 - so.back(d))) : f.yaw;
  P.set(F.x + Math.sin(kw) * 0.6, F.y + 0.42, F.z + Math.cos(kw) * 0.6);
  F.yaw = f.yaw; F.roll = f.roll;
  // (a sweep: down on the back knee, a little to the off side of its hip, that foot round on its toe to point at the front one, the
  // heel right up; the front knee up over its foot)
  const kn = so.down(d), J = so.hj[s];
  if (kn <= 0) return;
  if (s === 'R') {
    const L = so.fF.L, y = f.yaw + clamp(angDiff(f.yaw, Math.atan2(L[0] - f.x, L[1] - f.z)), -2, 2) * kn, r = mix(f.roll, KNEEL_TOE, kn), b = toe * Math.cos(r) - ank * Math.sin(r);
    F.set(f.x + Math.sin(f.yaw) * toe - Math.sin(y) * b, f.y + ank * Math.cos(r) + toe * Math.sin(r), f.z + Math.cos(f.yaw) * toe - Math.cos(y) * b);
    F.yaw = y; F.roll = r;
    P.lerp(_kp.set(J.x + 0.12, -0.6, J.z), kn);
  } else {
    const o = 0.7 * (1 - sstep(0.1, 0.35, hyp(J.x - F.x, J.z - F.z)));
    P.lerp(_kp.set(F.x + Math.sin(f.yaw) * o, F.y + 1, F.z + Math.cos(f.yaw) * o), kn);
  }
}
const _kp = V();

// Poses actor `a` (BatterActor) in stroke `so` at time t, the bat already placed. mid: the middle of the stance.
export function poseStroke(a, so, t, mid) {
  const h = a.h, sc = h.root.scale.x, d = so.phase(t - so.Tc), D = so.def, r = so.bodyAt(d);
  hip.copy(so.P); sh.copy(so.S);
  if (so.way > 0) { hip.addScaledVector(so.home, so.way); sh.addScaledVector(so.home, so.way); }
  a.mode = 'bat'; a.heading = HALF; a.pos.set(mid[0], 0, mid[1]);
  h.reset(); a.apply(); h.update();
  // the trunk: each part turned its own way, tilted its share of the lean
  const place = () => { h.bones.hips.parent.worldToLocal(h.bones.hips.position.copy(hip)); h.update(); };
  for (const b in TILT) {
    const f = b === 'hips' ? r[1] : b === 'chest' ? r[2] : (r[1] + r[2]) / 2;
    h.setWorldQuat(b, trunkQuat(so.A, f, TILT[b], _q, b === 'hips' ? 0 : b === 'chest' ? r[7] : r[7] / 2));
    h.bones[b].updateMatrixWorld(true);
  }
  place();
  // the legs' reach sets how low he sits
  const leg = (h.bones.kneeL.position.length() + h.bones.ankleL.position.length()) * sc * 0.992, ank = h.ankleHeight * sc, toe = h.toeLength * sc;
  const y0 = hip.y;
  for (const s of SIDES) {
    const F = s === 'L' ? footL : footR; legAt(so, s, d, ank, toe, F, s === 'L' ? poleL : poleR);
    const j = h.worldPos(nm('hip', s), _a), dx = j.x - F.x, dz = j.z - F.z;
    hip.y = Math.min(hip.y, F.y + Math.sqrt(Math.max(0.09, leg * leg - dx * dx - dz * dz)) - (j.y - y0));
  }
  place();
  const kn = so.down(d);
  for (const s of SIDES) {
    const F = s === 'L' ? footL : footR;
    if (kn > 0 && s === 'R') liftPole(h, s, F, poleR, PAD_KNEE * sc * kn);      // (the pad on the turf, not through it)
    h.ikLeg(s, F, s === 'L' ? poleL : poleR);
    h.setWorldQuat(nm('ankle', s), _q.setFromAxisAngle(UP, F.yaw).multiply(_q2.setFromAxisAngle(ax.set(1, 0, 0), F.roll)));
  }
  a.footL.set(footL.x, 0, footL.z); a.footR.set(footR.x, 0, footR.z);
  // the spine: the shoulders exactly where the bat's path was worked out from
  h.update();
  const sp = h.worldPos('spine', _a);
  have.addVectors(h.worldPos('shoulderL', _b), h.worldPos('shoulderR', _c)).multiplyScalar(0.5).sub(sp).normalize();
  want.copy(sh).sub(sp).normalize();
  h.bones.spine.getWorldQuaternion(_q);
  h.setWorldQuat('spine', _q.premultiply(_q2.setFromUnitVectors(have, want)));
  h.update();
  h.clearFoot('L', poleL); h.clearFoot('R', poleR, kn > 0);
  a.pos.set(hip.x, 0, hip.z);
  a._elbowUp = D.elbow * sstep(-0.2, -0.03, d) * (1 - sstep(0.75, 1.1, d));
  a._ways = elbowWays(so.name, d, a._ways || { L: 0, R: 0 });
}

// The eyes: down on the ball through contact, then after it.
export function strokeGaze(a, so, t, ball) {
  const d = t - so.Tc;
  if (ball) gaze.copy(ball); else gaze.set(0.4, 1.9, -18.8);
  if (so.plan.C && !so.leave) gaze.lerp(have.set(so.plan.C.x, so.plan.C.y, so.plan.C.z), sstep(-0.09, 0, d) * (1 - sstep(0.07, 0.28, d)));
  a.h.lookAt(gaze, 1, 1.5);
}
