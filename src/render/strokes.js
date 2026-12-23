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
import { clamp, mix, sstep, hyp, SIDES, nm } from './anim.js';

const RAD = Math.PI / 180, HALF = Math.PI / 2;
// The trunk (m), from the hips joint, which is behind it: up to the middle of the shoulders, and how far these are in
// front of it (with the hips' turn, with the chest's).
const TRUNK = 0.473, FRONT_HIPS = 0.057, FRONT_CHEST = 0.026;
const STANCE_BODY = [6, -6, 6, 3, 0.5, 0.80];
const HANDS_UP = 1.4;                       // his hands go no higher than about this with a cross bat (m)
// When a stroke is drawn at its contact (m: AIBatter's plan.seen), and how far on the physics' swing is by then (s).
const MISS_FAR = 0.07, MISS_BY = 0.045;     // a swing out by more than this is drawn out by this
const drawnAt = (m) => m.hit ?? (m.miss != null && Math.abs(m.Tc - m.miss) > MISS_FAR ? m.miss + Math.sign(m.Tc - m.miss) * MISS_BY : m.Tc);
const lagOf = (m) => (m.hit == null ? 0 : m.hit - m.Tc);

// body rows: [d, hips, chest, the trunk's lean to off (deg), to the bowler (deg), weight on the front foot, pelvis height (m)]
// hands at contact from the shoulders: `reach`; the row at d = 0 leans on top of what reaching the ball needs
// bat rows:  [d, hands [off, up, bowler] from the shoulders, toe [off, up, bowler], roll about the handle (deg)]
export const STROKES = {
  // Tendulkar / Kohli side-on: a long stride, head over the front knee, the hands drive through high beside the
  // face with the front elbow up, the blade still pointing out after the ball. The back heel comes up; he stays side-on.
  straight_drive: { foot: 'front', clear: 0.15, reach: [0.2, -0.46, 0.2], elbow: 1, heel: 0.75, turn: 0.55,
    body: [[-0.34, 6, -14, 7, 4, 0.36, 0.81], [-0.17, 14, -10, 11, 10, 0.52, 0.79], [0, 32, 16, 11, 20, 0.7, 0.775], [0.12, 41, 31, 11, 26, 0.8, 0.785], [0.32, 45, 37, 8, 27, 0.88, 0.815], [0.75, 43, 34, 6, 21, 0.88, 0.825]],
    slot: [[0.24, -0.35, 0.02], [0.1, 0.06, -1]], drag: 0.2,
    top: [[0.2, -0.17, -0.27], [0.16, 0.8, -0.55]],
    bat: [[0.1, [0.18, -0.2, 0.46], [0.02, -0.56, 0.83], 0], [0.24, [0.2, 0.06, 0.41], [0.05, -0.5, 0.86], 0], [0.42, [0.21, 0.1, 0.35], [0.06, -0.72, 0.68], 0], [0.72, [0.21, 0.06, 0.35], [0.07, -0.8, 0.6], 0]] },
  cover_drive: { foot: 'front', clear: 0.15, reach: [0.24, -0.44, 0.17], elbow: 1, heel: 0.8, turn: 0.55,
    body: [[-0.34, 2, -18, 9, 4, 0.36, 0.81], [-0.17, 8, -16, 13, 11, 0.54, 0.785], [0, 22, 6, 16, 19, 0.72, 0.77], [0.12, 31, 21, 15, 24, 0.8, 0.78], [0.32, 37, 29, 12, 25, 0.88, 0.81], [0.75, 35, 26, 9, 19, 0.88, 0.82]],
    slot: [[0.28, -0.33, 0.0], [0.18, 0.08, -0.98]], drag: 0.24,
    top: [[0.2, -0.16, -0.27], [0.14, 0.82, -0.55]],
    bat: [[0.1, [0.32, -0.18, 0.38], [0.36, -0.52, 0.77], 0], [0.24, [0.28, 0.1, 0.36], [0.46, -0.42, 0.78], 0], [0.42, [0.24, 0.17, 0.32], [0.42, -0.66, 0.62], 0], [0.72, [0.24, 0.12, 0.32], [0.38, -0.76, 0.52], 0]] },
  // Over the top: the same stride, then a full free swing, hips through, the bat round over the front shoulder.
  lofted_drive: { foot: 'front', clear: 0.17, reach: [0.2, -0.46, 0.22], elbow: 0.8, heel: 1, turn: 0.4, least: 9,
    body: [[-0.34, 4, -22, 6, 3, 0.35, 0.81], [-0.17, 14, -16, 10, 10, 0.52, 0.785], [0, 36, 20, 10, 17, 0.71, 0.77], [0.12, 54, 46, 7, 11, 0.8, 0.79], [0.32, 74, 78, 1, -5, 0.88, 0.85], [0.75, 74, 80, 1, -7, 0.88, 0.86]],
    slot: [[0.24, -0.33, 0.0], [0.12, 0.1, -1]], drag: 0.26,
    top: [[0.18, -0.08, -0.3], [0.1, 0.9, -0.4]],
    bat: [[0.095, [0.1, -0.13, 0.5], [0.05, -0.02, 1], 0], [0.19, [0.0, 0.13, 0.46], [-0.1, 0.8, 0.6], 0], [0.32, [-0.15, 0.13, 0.29], [-0.42, 0.72, -0.55], 0], [0.52, [-0.18, 0.09, 0.25], [-0.45, 0.42, -0.79], 0], [0.78, [-0.17, 0.04, 0.28], [-0.45, 0.6, -0.65], 0]] },
  // Clipped off the pads: the front foot straight down the pitch, the wrists turn the bat over in front of him,
  // arms out, the blade finishing up in front of the front shoulder.
  flick: { foot: 'front', knee: 112, clear: 0.19, near: 0.02, reach: [0.3, -0.46, 0.34], elbow: 0.35, heel: 0.8, turn: 0.35,
    body: [[-0.34, 6, -14, 7, 5, 0.38, 0.80], [-0.17, 18, -4, 11, 11, 0.54, 0.77], [0, 42, 32, 12, 20, 0.72, 0.745], [0.12, 52, 50, 11, 23, 0.8, 0.75], [0.32, 58, 62, 8, 22, 0.82, 0.775], [0.75, 56, 58, 6, 16, 0.82, 0.79]],
    slot: [[0.28, -0.36, 0.05], [0.24, -0.4, -0.88]], mid: [[0.31, -0.38, 0.22], [0.27, -0.95, -0.12]], drag: 0.14,
    top: [[0.2, -0.17, -0.27], [0.16, 0.8, -0.55]],
    bat: [[0.095, [0.12, -0.27, 0.45], [-0.32, -0.3, 0.9], -25], [0.2, [0.04, -0.13, 0.5], [-0.56, 0.42, 0.7], -35], [0.34, [-0.02, -0.07, 0.5], [-0.38, 0.88, 0.28], -10], [0.72, [-0.01, -0.1, 0.48], [-0.34, 0.92, 0.2], 0]] },
  // The long stride, head over the ball, the bat angled down beside the front pad and held there.
  forward_defence: { foot: 'front', clear: 0.17, high: 1.04, reach: [0.2, -0.36, 0.15], elbow: 1, heel: 0.5, turn: 0.5, hold: 0.5,
    body: [[-0.34, 4, -14, 9, 5, 0.38, 0.80], [-0.17, 12, -8, 15, 15, 0.58, 0.745], [0, 24, 10, 20, 27, 0.72, 0.70], [0.12, 25, 12, 20, 27, 0.72, 0.70], [0.5, 25, 12, 18, 25, 0.71, 0.71], [0.75, 22, 8, 15, 19, 0.66, 0.74]],
    top: [[0.22, -0.24, -0.16], [0.18, 0.42, -0.88]], slot: [[0.24, -0.34, 0.1], [0.16, -0.62, -0.77]],
    bat: [] },
  back_defence: { foot: 'back', clear: 0.2, reach: [0.27, -0.2, 0.22], elbow: 1, heel: 0.1, turn: 0.25, hold: 0.5, feet: { R: [0.04, -0.2], L: [0.02, 0.2] },
    body: [[-0.34, 2, -14, 6, 2, 0.42, 0.81], [-0.17, 4, -12, 7, 2, 0.34, 0.83], [0, 10, 6, 8, 6, 0.38, 0.845], [0.12, 11, 8, 8, 6, 0.4, 0.845], [0.5, 11, 8, 8, 5, 0.4, 0.84], [0.75, 10, 4, 7, 4, 0.44, 0.83]],
    top: [[0.24, -0.14, -0.18], [0.18, 0.5, -0.85]], slot: [[0.29, -0.24, 0.06], [0.18, -0.6, -0.78]],
    bat: [] },
  // Rohit / Smith: back and across, the front leg opens out to leg, arms at full stretch in front of the chest,
  // which ends facing the bowler, no further; the bat up over the front shoulder.
  pull: { foot: 'back', cross: true, reach: [0.32, -0.26, 0.32], elbow: 0.1, heel: 0.3, turn: 0.55, feet: { R: [0.14, -0.27], L: [-0.1, 0.3] },
    body: [[-0.34, 4, -18, 5, 2, 0.44, 0.80], [-0.17, 16, -10, 3, -2, 0.36, 0.80], [0, 46, 42, 4, -1, 0.44, 0.81], [0.1, 60, 66, 4, -4, 0.52, 0.82], [0.3, 70, 86, 2, -9, 0.62, 0.84], [0.75, 70, 84, 2, -8, 0.62, 0.84]],
    top: [[0.24, -0.04, -0.22], [0.08, 0.92, -0.38]],
    bat: [[0.075, [0.03, -0.16, 0.5], [-0.8, 0.05, 0.6], 0], [0.15, [-0.12, -0.02, 0.44], [-0.94, 0.34, 0.0], 0], [0.28, [-0.18, 0.09, 0.32], [-0.52, 0.68, -0.52], 0], [0.5, [-0.16, 0.04, 0.32], [-0.32, 0.86, -0.4], 0], [0.78, [-0.1, -0.08, 0.36], [-0.3, 0.94, -0.1], 0]] },
  hook: { foot: 'back', cross: true, reach: [0.3, 0.02, 0.4], elbow: 0.1, heel: 0.45, turn: 0.6, feet: { R: [0.14, -0.27], L: [-0.1, 0.28] },
    body: [[-0.34, 4, -20, 3, 0, 0.42, 0.81], [-0.17, 18, -10, -1, -5, 0.34, 0.82], [0, 50, 48, 0, -10, 0.42, 0.835], [0.1, 64, 72, 0, -12, 0.5, 0.845], [0.3, 74, 90, 0, -14, 0.6, 0.86], [0.75, 74, 88, 1, -12, 0.6, 0.86]],
    top: [[0.24, 0.02, -0.2], [0.06, 0.94, -0.33]],
    bat: [[0.075, [0.03, 0.12, 0.47], [-0.8, 0.12, 0.59], 0], [0.15, [-0.13, 0.17, 0.4], [-0.92, 0.4, 0.0], 0], [0.28, [-0.19, 0.17, 0.3], [-0.52, 0.64, -0.57], 0], [0.5, [-0.17, 0.1, 0.32], [-0.36, 0.8, -0.48], 0], [0.78, [-0.1, -0.04, 0.36], [-0.3, 0.94, -0.12], 0]] },
  // Back and across, chest to point, arms thrown out at the ball, the bat finishing high over the front shoulder.
  square_cut: { foot: 'back', cross: true, reach: [0.42, -0.26, 0.17], elbow: 0.2, heel: 0.3, turn: 0.1, feet: { R: [0.06, -0.27], L: [0.0, 0.3] },
    body: [[-0.34, 0, -22, 8, 1, 0.42, 0.80], [-0.17, -4, -30, 14, -1, 0.36, 0.785], [0, 6, 2, 20, -1, 0.4, 0.775], [0.1, 14, 20, 17, -1, 0.46, 0.785], [0.3, 22, 36, 8, -1, 0.54, 0.82], [0.75, 22, 36, 7, -1, 0.54, 0.82]],
    top: [[0.24, 0.02, -0.22], [0.1, 0.88, -0.46]],
    bat: [[0.085, [0.48, -0.12, 0.2], [0.86, 0.08, 0.5], 0], [0.17, [0.36, 0.08, 0.36], [0.4, 0.55, 0.73], 0], [0.3, [0.2, 0.17, 0.4], [-0.25, 0.92, 0.28], 0], [0.5, [0.17, 0.14, 0.38], [-0.38, 0.9, -0.12], 0], [0.78, [0.2, 0.0, 0.38], [-0.25, 0.95, 0.1], 0]] },
  // Let come on, run down with soft hands; the blade follows the ball round to third man and stops.
  late_cut: { foot: 'back', cross: true, reach: [0.4, -0.3, 0.16], elbow: 0.2, heel: 0.2, turn: 0.05, feet: { R: [0.06, -0.26], L: [0.0, 0.28] },
    body: [[-0.34, 0, -20, 9, 1, 0.44, 0.79], [-0.17, -6, -28, 16, 0, 0.4, 0.765], [0, -4, -12, 22, -1, 0.42, 0.75], [0.1, -2, -6, 22, -2, 0.42, 0.75], [0.35, 0, -2, 18, -1, 0.44, 0.765], [0.75, 2, -2, 12, 0, 0.46, 0.78]],
    top: [[0.25, -0.04, -0.2], [0.12, 0.84, -0.53]],
    bat: [[0.09, [0.45, -0.28, 0.18], [0.72, -0.35, 0.05], 0], [0.22, [0.42, -0.26, 0.24], [0.8, -0.3, 0.35], 0], [0.5, [0.4, -0.27, 0.26], [0.78, -0.38, 0.38], 0], [0.78, [0.36, -0.32, 0.24], [0.5, -0.75, 0.25], 0]] },
};
// Not played at (times from the ball passing him). Shoulders arms: a short press across, the hands high in front of the
// chest, the blade up out of the way. `late`: half forward to it, then pulled up. Sway: head and shoulders back out of its
// line, the hands dropped. Duck: right down over his knees, eyes on the ball, the bat low across the off side.
STROKES.leave = { foot: 'none', reach: null, elbow: 0.6, heel: 0.1, turn: 0.35, step: { L: [0.05, 0.22], R: [0.07, 0.02] },
  body: [[-0.3, 4, -14, 6, 4, 0.46, 0.80], [-0.12, 6, -14, 4, 6, 0.52, 0.80], [0.05, 8, -10, 2, 5, 0.54, 0.805], [0.5, 8, -10, 2, 4, 0.54, 0.81], [0.75, 7, -10, 3, 4, 0.52, 0.81]],
  bat: [[-0.13, [0.24, -0.06, -0.12], [0.1, 0.84, -0.52], 0], [0.02, [0.22, 0.08, -0.1], [-0.02, 0.93, -0.36], 0], [0.4, [0.22, 0.1, -0.09], [-0.04, 0.94, -0.33], 0], [0.7, [0.23, 0.0, -0.1], [0.06, 0.88, -0.46], 0]] };
STROKES.leave_late = { ...STROKES.leave, step: { L: [0.09, 0.34], R: [0.07, 0.02] },
  body: [[-0.3, 4, -14, 7, 5, 0.46, 0.80], [-0.12, 12, -6, 11, 13, 0.6, 0.775], [0.05, 10, -8, 4, 8, 0.56, 0.795], [0.5, 8, -10, 2, 4, 0.54, 0.81], [0.75, 7, -10, 3, 4, 0.52, 0.81]],
  bat: [[-0.14, [0.26, -0.3, 0.02], [0.14, -0.05, -0.98], 0], [0.02, [0.25, -0.02, -0.02], [0.06, 0.8, -0.58], 0], [0.2, [0.22, 0.09, -0.08], [-0.03, 0.94, -0.34], 0], [0.45, [0.22, 0.1, -0.09], [-0.04, 0.94, -0.33], 0], [0.7, [0.23, 0.0, -0.1], [0.06, 0.88, -0.46], 0]] };
STROKES.sway = { foot: 'none', reach: null, elbow: 0, heel: 0, turn: 0.1, step: { L: [0.0, 0.04], R: [-0.06, -0.08] },
  body: [[-0.3, 4, -14, 4, 0, 0.42, 0.81], [-0.1, 4, -10, -10, -16, 0.26, 0.80], [0.02, 6, -6, -19, -25, 0.2, 0.795], [0.25, 6, -6, -18, -23, 0.2, 0.795], [0.7, 6, -10, -2, -5, 0.42, 0.81]],
  bat: [[-0.12, [0.26, -0.38, 0.02], [0.3, 0.05, -0.95], 0], [0.03, [0.31, -0.42, 0.06], [0.5, -0.4, -0.78], 0], [0.35, [0.31, -0.42, 0.06], [0.5, -0.4, -0.78], 0], [0.75, [0.25, -0.34, -0.02], [0.2, 0.3, -0.93], 0]] };
STROKES.duck = { foot: 'none', reach: null, elbow: 0, heel: 0.7, turn: 0.3, step: { L: [0.02, 0.1], R: [0.02, -0.04] },
  body: [[-0.3, 4, -14, 9, 4, 0.48, 0.78], [-0.1, 8, -6, 31, 9, 0.5, 0.6], [0.02, 10, 0, 38, 11, 0.52, 0.52], [0.28, 10, 0, 38, 11, 0.52, 0.52], [0.75, 6, -10, 11, 4, 0.5, 0.76]],
  bat: [[-0.12, [0.27, -0.27, 0.02], [0.4, 0.2, -0.9], 0], [0.03, [0.27, -0.27, 0.03], [0.5, 0.06, -0.87], 0], [0.32, [0.27, -0.27, 0.03], [0.5, 0.06, -0.87], 0], [0.75, [0.25, -0.33, -0.04], [0.25, 0.4, -0.88], 0]] };
STROKES.push = { ...STROKES.forward_defence, hold: 0,
  bat: [[0.12, [0.21, -0.33, 0.36], [0.03, -0.9, 0.36], 0], [0.3, [0.21, -0.3, 0.38], [0.03, -0.88, 0.45], 0], [0.6, [0.21, -0.32, 0.34], [0.03, -0.93, 0.35], 0]] };
STROKES.charge = { ...STROKES.lofted_drive };

// Strokes only you play (the AI striker has none of them): the body for your own figure, your hands have the bat (playerBody.js).
// Off the back foot, standing tall: a straight drive without the stride.
STROKES.back_foot_punch = { foot: 'back', elbow: 0.8, heel: 0.3, turn: 0.25,
  body: [[-0.34, 2, -16, 6, 2, 0.42, 0.82], [-0.17, 6, -14, 7, 1, 0.34, 0.84], [0, 16, 8, 8, 4, 0.4, 0.86], [0.12, 22, 20, 7, 3, 0.44, 0.86], [0.32, 26, 30, 5, 1, 0.48, 0.86], [0.75, 24, 28, 5, 1, 0.48, 0.86]] };
// Down on the back knee, head over the front one, chest opening to midwicket behind the bat and no further.
STROKES.sweep = { foot: 'kneel', elbow: 0.1, heel: 1, turn: 0.35,
  body: [[-0.34, 6, -14, 9, 6, 0.44, 0.74], [-0.17, 10, -12, 15, 14, 0.54, 0.58], [0, 28, 28, 25, 24, 0.6, 0.44], [0.12, 44, 58, 22, 27, 0.62, 0.42], [0.32, 60, 88, 10, 22, 0.62, 0.42], [0.75, 60, 88, 9, 20, 0.62, 0.43]] };
// The same knee down, a full swing up and over midwicket: the chest comes up as he goes through with it.
STROKES.slog_sweep = { foot: 'kneel', elbow: 0.1, heel: 1, turn: 0.35,
  body: [[-0.34, 6, -18, 8, 4, 0.44, 0.75], [-0.17, 14, -16, 13, 9, 0.52, 0.6], [0, 38, 38, 20, 18, 0.6, 0.46], [0.12, 54, 66, 14, 16, 0.62, 0.45], [0.32, 68, 92, 3, 6, 0.62, 0.46], [0.75, 68, 92, 2, 5, 0.62, 0.47]] };
// The other way round: he opens up to the bowler as the bat goes back over the front leg, and it takes his chest back to point.
STROKES.reverse_sweep = { foot: 'kneel', elbow: 0, heel: 1, turn: 0.3,
  body: [[-0.34, 10, 0, 8, 6, 0.46, 0.74], [-0.17, 40, 58, 14, 18, 0.56, 0.58], [0, 34, 44, 20, 28, 0.62, 0.44], [0.12, 26, 24, 24, 27, 0.62, 0.42], [0.32, 18, 6, 27, 20, 0.6, 0.42], [0.75, 18, 6, 26, 19, 0.6, 0.43]] };

// Where your own figure's feet go in a stroke, from where they were: the front foot [off, forward], the back foot
// [off, forward] (m), and how far the front one opens on top of what the hips turn it (rad).
const OWN_FEET = {
  forward_defence: [0.05, 0.35, 0, 0, 0.25], back_defence: [0, -0.14, 0.05, -0.18, 0.1], straight_drive: [0.02, 0.33, 0, 0, 0.2], cover_drive: [0.1, 0.32, 0, 0, 0.2],
  lofted_drive: [0.04, 0.32, 0, 0, 0.15], back_foot_punch: [0, -0.1, 0.05, -0.17, 0.1], flick: [-0.1, 0.2, 0, 0, 0.2], square_cut: [0, 0, 0.08, -0.16, 0.05], late_cut: [0, 0, 0.08, -0.16, 0],
  pull: [-0.14, 0.04, 0.08, -0.14, 0.35], hook: [-0.14, 0.02, 0.08, -0.14, 0.35], sweep: [0.05, 0.35, 0, 0, 0.2], slog_sweep: [-0.05, 0.35, 0, 0, 0.25], reverse_sweep: [0.08, 0.35, 0, 0, 0.1],
};
export const ownFeet = (name) => OWN_FEET[name];
// The body at d (s from contact) for your own figure: [ , hips, chest, lean off, lean to the bowler (deg), weight on the front
// foot, pelvis height (m), the back heel up (rad), how far the knees go with the ball (0..1), which way that is for the front one (deg)].
export const ROW = 10;
export function strokeRow(name, d, out) {
  const D = STROKES[name], front = D.foot === 'front';
  curve(D.body, d, out);
  out[7] = (0.25 * sstep(-0.16, 0, d) + 0.75 * D.heel * sstep(-0.05, 0.28, d)) * (front ? 1 : 0.8);
  out[8] = front ? sstep(-0.3, -0.06, d) : 0; out[9] = D.knee || 98;
  return out;
}
// A stroke's phase (shotSense.js: 0 stance, 1 top of the backlift, 2 contact, 3 finish) as d.
const PHASE = [-0.34, -0.17, 0, 0.32];
export function phaseTime(p) { const i = clamp(Math.floor(p), 0, 2); return mix(PHASE[i], PHASE[i + 1], clamp(p - i, 0, 1)); }

const NAMES = { defend: 'forward_defence', backdef: 'back_defence', flick: 'flick' };
// The stroke a plan is played with.
export function strokeName(p) {
  const s = p.shot;
  if (s.type === 'leave') return p.leaveKind === 'sway' ? 'sway' : s.duck ? 'duck' : p.leaveKind === 'late' ? 'leave_late' : 'leave';
  if (s.type === 'drive') return p.adv > 0 ? (s.loft > 0.14 ? 'charge' : 'straight_drive') : s.loft > 0.22 ? 'lofted_drive' : s.ang > 0.2 ? 'cover_drive' : 'straight_drive';
  if (s.type === 'pull') return p.C && p.C.y > 1.27 ? 'hook' : 'pull';
  if (s.type === 'cut') return s.ang > 1.3 ? 'late_cut' : 'square_cut';
  if (s.push) return 'push';
  return NAMES[s.type] || null;
}

// A smooth curve through rows [t, a, b, ...]: comes to rest at a turning point, never overshoots.
const _row = [];
function curve(rows, t, out = _row, from = 1) {
  const n = rows.length, last = rows[n - 1], m = last.length;
  if (t <= rows[0][0]) { for (let c = from; c < m; c++) out[c] = rows[0][c]; return out; }
  if (t >= last[0]) { for (let c = from; c < m; c++) out[c] = last[c]; return out; }
  let i = 0; while (t > rows[i + 1][0]) i++;
  const A = rows[i], B = rows[i + 1], P = rows[i - 1], N = rows[i + 2], h = B[0] - A[0], u = (t - A[0]) / h, u2 = u * u, u3 = u2 * u;
  for (let c = from; c < m; c++) {
    const s = (B[c] - A[c]) / h, sp = P ? (A[c] - P[c]) / (A[0] - P[0]) : 0, sn = N ? (N[c] - B[c]) / (N[0] - B[0]) : 0;
    const m0 = P && sp * s > 0 ? 2 * sp * s / (sp + s) : 0, m1 = N && sn * s > 0 ? 2 * sn * s / (sn + s) : 0;
    out[c] = (2 * u3 - 3 * u2 + 1) * A[c] + (u3 - 2 * u2 + u) * h * m0 + (3 * u2 - 2 * u3) * B[c] + (u3 - u2) * h * m1;
  }
  return out;
}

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
export function trunkQuat(A, f, share, out) {
  const l = hyp(A.x, A.z), a = l > 1e-6 ? Math.acos(clamp(A.y, -1, 1)) / l : 0, c = Math.cos(f * RAD), s = -Math.sin(f * RAD);
  const back = Math.min(0, A.x * c + A.z * s) * (1 - share), x = A.x * share + c * back, z = A.z * share + s * back, n = hyp(x, z);
  if (n > 1e-6) out.setFromAxisAngle(_tx.set(z / n, 0, -x / n), n * a); else out.identity();
  return out.multiply(_tq.setFromAxisAngle(UP, facingYaw(f)));
}
const THIGH = 0.427, SHIN = 0.42, ANKLE = 0.071, TOES = 0.218;                  // the batter's leg (m)
const SHOULDER = 0.182, GRIPS = 0.105, ARM = 0.6;       // half his shoulders, his hands' spacing on the handle, a shoulder to the bat in that hand
// (the downswing's detour round the back leg, StrokeSolver.guard: worked out at these times, at most this far (m))
const WIDE_AT = [-0.17, -0.13, -0.1, -0.08, -0.062, -0.046, -0.03, -0.014, 0], WIDEST = [0, 0.22, 0.22, 0.22, 0.19, 0.15, 0.1, 0.05, 0], _w = [];
const GUARD = 1.38, RECOVERED = 2.25, _ph = [];      // the tables' last row: on guard again; when that is, from contact (s)
const _h = V(), _k = V(), _f = V(), _u = V(), _p = V(), _o = { p: V(), q: Q() }, _now = [];

// Works a plan's stroke out at any time. One per figure: all storage is its own.
export class StrokeSolver {
  constructor() {
    this.S = V(); this.P = V(); this.A = V(); this.H = V(); this.S0 = V(); this.q0 = Q(); this.lean = [0, 0]; this.shift = V();
    this.fL = V(); this.fR = V(); this.fF = { L: [0, 0], R: [0, 0] };
    this.keys = []; this.nk = 0; this.body = []; this.read = V(); this.pivot = [0, 0]; this.was = [];
    this.bat = { p: V(), q: Q() };
    this.wide = WIDE_AT.map((d) => [d, 0]);
    this.way = 0; this.home = V(); this.steps = 2; this.tail = [[-1, -1], [0, 0], [0, 0], [0, 0], [0, 0]];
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
    this.slide = this.off = this.turn = this.aside = 0;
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
      let e = 0, n = D.hold ? 4 : D.slot ? 1 : 3, ux = 0, uz = 0;
      for (let k = 0; k < n; k++) {
        const d = D.hold ? k * D.hold / 3 : D.slot ? 0 : k === 0 ? 0 : k === 1 ? this.a0 : this.a1;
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
    const r = curve(D.body, 0), base = [r[3], r[4], r[6], r[5]], fh = r[1], fc = r[2]; let sx = S0.x;
    if (D.foot === 'front') {
      for (const s of SIDES) { this.fF[s][0] = plan.feet[s][0] - this.aside; this.fF[s][1] = plan.feet[s][1] - adv; }
      // the front foot lands inside the line of the bat, which comes through beside the pad
      // (a ball that beats the inside edge finds the pad where the AI has it: there the bat goes outside it)
      const x = this.H.x - this.off + 0.55 * 2 * (Q0.z * Q0.w - Q0.x * Q0.y);
      const past = this.xPass != null && this.xPass < x ? this.inside : 0, over = Math.max(0, this.fF.L[0] - (x - D.clear - (D.near ? 0 : 0.3 * Math.max(0, -(plan.shot.ang || 0)))));
      this.fF.L[0] -= over * (1 - past); this.fF.L[1] += (D.near || 0) * (1 - past);
      const off = Math.min(0.2, over * past); this.H.x += off - this.off; S0.x += off - this.off; sx = S0.x; this.off = off;
      // (no longer a stride than he can stand up out of: the back foot comes up after it)
      const L = this.fF.L, B = this.fF.R, dx = B[0] - L[0], dz = B[1] - L[1], l = hyp(dx, dz), most = D.hold || !D.drag ? 0.88 : 0.74;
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
      this.shift.set(0, clamp(sy - base[2], -0.12, 0.93 - base[2]), 0);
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
    trunkQuat(this.A, this.body[2], TILT.chest, _q2); _h.set(SHOULDER, 0, 0).applyQuaternion(_q2);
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
    const p = this.plan, t0 = p.t0 - this.Tc, front = this.def.foot === 'front', land = front ? -0.075 : -0.1;
    const a = this.adv > 0 ? t0 + 0.05 : Math.max(t0 + 0.06, land - (front ? 0.33 : 0.3));
    return sstep(a, land, d);
  }
  back(d) { return sstep(0.78, 1.32, d); }

  // Body row at d into this.body, pelvis into P, middle of the shoulders into S.
  bodyAt(d) {
    const r = curve(this.def.body, d, this.body), back = this.back(d), pre = sstep(this.plan.t0 - this.Tc, -0.3, d);
    for (let c = 1; c <= 6; c++) { r[c] = mix(STANCE_BODY[c - 1], r[c], pre); r[c] = mix(r[c], STANCE_BODY[c - 1], back); }
    const g = d < 0 ? sstep(-0.24, -0.02, d) : 1 - 0.7 * sstep(0.1, 0.45, d) * (this.def.hold ? 0 : 1);
    const u = g * (1 - back);
    r[3] += this.lean[0] * u; r[4] += this.lean[1] * u;
    this.pelvisAt(this.stride(d) * (this.adv > 0 ? 1 : 1 - back), r[5], r[6], this.P).addScaledVector(this.shift, u);
    this.shoulders(this.P, r[3], r[4], r[1], r[2], this.S);
    return r;
  }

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
    const slot = D.slot ? this.key(-0.068) : null, mid = D.mid ? this.key(-0.034) : null;
    const i0 = this.nk; if (!slot) { this.phys(this.a0); this.phys(this.a0 / 2); }
    this.phys(0);
    if (!slot) this.phys(this.a1);
    const hit = this.keys[i0].q;
    if (mid) this.hold(mid, D.mid[0], hit, D.mid[1], 0);
    if (slot) {
      this.hold(slot, D.slot[0], hit, D.slot[1], 0);
      // (blocking a ball that has got up, the hands ride up with it, not all at once at the last moment)
      if (D.hold) slot.row[2] += 0.75 * Math.max(0, this.keys[i0].row[2] - this.S.y);
    }
    this.hold(top, D.top[0], slot ? slot.q : hit, D.top[1], 0);
    // the follow-through, turned part of the way after the ball (the cover drive's table already goes to the off side)
    const swing = D.foot === 'front' && !D.hold ? turn * 0.5 - (this.name === 'cover_drive' ? 0.175 : 0) : 0, c = Math.cos(swing), s = Math.sin(swing);
    const spun = (v, o) => { o[0] = v[0] * c + v[2] * s; o[1] = v[1]; o[2] = v[2] * c - v[0] * s; return o; };
    let from = this.keys[this.nk - 1].q;
    if (D.hold) { this.phys(0.04); this.phys(D.hold * 0.4); from = this.phys(D.hold).q; }      // (stopped there: not swung on up)
    for (const [d, h, v, roll] of D.bat) if (d >= this.a1 + 0.03) from = this.hold(this.key(d), spun(h, _sp), from, spun(v, _sv), roll).q;
    // back to guard: the bat comes down in front of him
    const up = D.bat.length > 0 && D.bat[D.bat.length - 1][2][1] > 0;
    from = this.hold(this.key(1.0), up ? BACK_UP : BACK_DOWN, from, up ? BACK_UP_TOE : BACK_DOWN_TOE, 0).q;
    this.hold(this.key(1.19), up ? BACK_MID : BACK_LOW, from, up ? BACK_MID_TOE : BACK_LOW_TOE, 0);          // (round his front knee)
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
    const f = this.bodyAt(d)[1], a = THIGH, b = SHIN, H = _h, most = (a + b) * 0.992;
    trunkQuat(this.A, f, TILT.hips, _q2);
    let y = 0;                                    // (as low as his legs' reach makes him sit)
    for (const s of SIDES) {
      legAt(this, s, d, ANKLE, TOES, _f, _k);
      H.set(s === 'L' ? 0.11 : -0.11, 0.003, 0.065).applyQuaternion(_q2).add(this.P);
      const dx = H.x - _f.x, dz = H.z - _f.z; y = Math.min(y, _f.y + Math.sqrt(Math.max(0.09, most * most - dx * dx - dz * dz)) - H.y);
    }
    H.y += y;                                     // (H, _f, _k: the back leg's now)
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
const BACK_MID = [0.34, -0.36, 0.24], BACK_MID_TOE = [0.5, -0.8, 0.2];
const BACK_UP = [0.26, -0.28, 0.3], BACK_UP_TOE = [0.4, -0.2, 0.9], BACK_DOWN = [0.32, -0.36, 0.18], BACK_DOWN_TOE = [0.14, -0.95, 0.12];
const BACK_LOW = [0.33, -0.4, 0.13], BACK_LOW_TOE = [0.12, -0.97, -0.06];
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
  const D = so.def, p = so.plan, st = so.st[side], F = so.fF[side], front = D.foot === 'front', lead = (side === 'L') === front;
  const t0 = p.t0 - so.Tc, land = front ? -0.075 : -0.1, back = so.back(d);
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
  out.x = x; out.y = lift; out.z = z; out.yaw = yaw; out.roll = roll;
  return out;
}
const fo = { x: 0, y: 0, z: 0, yaw: 0, roll: 0 };
// Leg `s` at d: where its ankle goes (F; F.yaw, F.roll: the foot's) and which way its knee bends (P, a point).
// ank, toe: the ankle's height off the sole and its distance to the toes (m).
function legAt(so, s, d, ank, toe, F, P) {
  const f = footAt(so, s, d, fo), D = so.def, back = toe * (1 - Math.cos(f.roll)) + ank * Math.sin(f.roll);
  F.set(f.x + Math.sin(f.yaw) * back, f.y + ank * Math.cos(f.roll) + toe * Math.sin(f.roll), f.z + Math.cos(f.yaw) * back);
  // (the front knee goes down the pitch over the ball, clear of the bat coming down beside it)
  const kw = D.foot === 'front' ? mix(f.yaw, facingYaw(s === 'L' ? D.knee || 98 : 70), (s === 'L' ? 0.85 : 0.7) * sstep(-0.3, -0.06, d) * (1 - so.back(d))) : f.yaw;
  P.set(F.x + Math.sin(kw) * 0.6, F.y + 0.42, F.z + Math.cos(kw) * 0.6);
  F.yaw = f.yaw; F.roll = f.roll;
}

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
    h.setWorldQuat(b, trunkQuat(so.A, f, TILT[b], _q));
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
  for (const s of SIDES) {
    const F = s === 'L' ? footL : footR;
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
  h.clearFoot('L', poleL); h.clearFoot('R', poleR);
  a.pos.set(hip.x, 0, hip.z);
  a._elbowUp = D.elbow * sstep(-0.2, -0.03, d) * (1 - sstep(0.75, 1.1, d));
}

// The eyes: down on the ball through contact, then after it.
export function strokeGaze(a, so, t, ball) {
  const d = t - so.Tc;
  if (ball) gaze.copy(ball); else gaze.set(0.4, 1.9, -18.8);
  if (so.plan.C && !so.leave) gaze.lerp(have.set(so.plan.C.x, so.plan.C.y, so.plan.C.z), sstep(-0.09, 0, d) * (1 - sstep(0.07, 0.28, d)));
  a.h.lookAt(gaze, 1, 1.5);
}
