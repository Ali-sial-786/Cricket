// Which hand you bat with (Settings -> Batting) and which arm you bowl with (Settings -> Bowling). Pure JS.
//
// The game underneath is always a right-hander's: the bat is in the right hand, the off side is +X, the ball comes out of
// the right arm. A left-hander plays that same game in a mirror. What you see is flipped left to right (render/mirror.js),
// your head, hands, sticks and buttons are flipped on their way in (xr/input.js) and the sound on its way out
// (audio/sfx.js), so the bat in your left hand is the game's in its right one, and a cover drive goes where a
// left-hander's does. What has a right way round is turned back: the lettering in the ground and on the boards, and the
// names of hands, sticks and buttons (said, below). Nothing else in the game knows about it.
//
// Batting and bowling have each their own (many people bat left and bowl right), so it can change with the innings.
export const MIRROR = { on: false };
const told = [];
// fn(on) from now on, each time it changes; at once if it is on already. Returns off(): no longer.
export function onMirror(fn) { told.push(fn); if (MIRROR.on) fn(true); return () => { const i = told.indexOf(fn); if (i >= 0) told.splice(i, 1); }; }
export function setMirror(on) {
  on = !!on;
  if (on === MIRROR.on) return false;
  MIRROR.on = on;
  for (const fn of told) fn(on);
  return true;
}
// Is it a mirror's game at that end, with those settings?
export const mirroredAt = (s, end) => (end === 'bowling' ? s.bowlArm : s.batHand) === 'left';

// ---- the way in: a pose in your room, as the game sees it. x changes sign; of a turn (a quaternion, or an angular
// velocity) what is about x stays and what is about y and z goes the other way round.
export function mirrorPose(p, q) { p.x = -p.x; q.y = -q.y; q.z = -q.z; }
export function mirrorSpin(w) { w.y = -w.y; w.z = -w.z; }
// The same of a 4 x 4 (column by column): M E M, M the mirror.
export function mirrorMatrix(e) { for (const i of [1, 2, 4, 8, 12]) e[i] = -e[i]; return e; }

// ---- the words
const SWAP = { left: 'right', Left: 'Right', LEFT: 'RIGHT', L: 'R', A: 'X', B: 'Y' };
for (const k of Object.keys(SWAP)) SWAP[SWAP[k]] = k;
// The other hand's name, or the button in its place on the other controller, while the game is mirrored (left: or for a
// page about an end you are not at, the left-hander's or not).
export const other = (w, left = MIRROR.on) => (left ? SWAP[w] || w : w);
// What is written for a right-hander's controllers, for yours: the hands, L and R, and the letters on the buttons. (A
// single capital A, B, X, Y, L or R in it is always a button or a hand: no sentence here may begin with the article.)
export const said = (text, left = MIRROR.on) => (left && text ? String(text).replace(/\b(?:left|right|Left|Right|LEFT|RIGHT|[ABXYLR])\b/g, (w) => SWAP[w]) : text);
