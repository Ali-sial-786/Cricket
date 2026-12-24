// A left-hander's game on the screen (game/hands.js): the same ground, players and shaders, drawn left to right the other
// way round, so that the right-hander the game has is a left-hander. Off, nothing here does anything; on, it costs nothing.
//
//   the view      the projection's x changes sign -- the monitor's, and in the headset each eye's, whose pose in your room is
//                 reflected first (what you do to your right is on the right). The cameras themselves stay ordinary ones: what
//                 works out a camera's place, an up vector, a quad in view space or a normal from screen derivatives is as it was.
//   triangles     seen in a mirror a triangle's corners go round the other way, so the side that is drawn is told round too
//                 (only for the ground: vision correction's flat passes over the finished picture are not in the mirror).
//   lettering     is turned back where it is: a panel's plane by its texture coordinates (flipPlane), what is painted into a
//                 texture by flipping that part of the picture about its own middle (flipAreas). Pixels are only moved.
import * as THREE from 'three';
import { MIRROR, onMirror, mirrorMatrix } from '../game/hands.js';

const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4();
// A camera's picture the other way round (on), or as it is taken (off): x changes sign, nothing else.
function facing(c, on) {
  const e = c.projectionMatrix.elements, x = Math.abs(e[0]) * (on ? -1 : 1);
  if (e[0] === x) return;
  e[0] = x; c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
}

export function mirrorView(renderer, scene, camera) {
  // ---- a monitor
  const project = camera.updateProjectionMatrix;
  camera.updateProjectionMatrix = function () { project.call(this); if (MIRROR.on) facing(this, true); };
  // ---- the headset: three.js puts each eye where your room has it; there it is reflected, in the space the rig carries.
  const xr = renderer.xr, place = xr.updateCamera;
  xr.updateCamera = (cam) => {
    const X = xr.getCamera();
    for (const c of X.cameras) facing(c, false);               // (as the headset gave them: the view of both is worked out from these)
    place(cam);
    if (!MIRROR.on || !X.cameras.length) return;
    const P = cam.parent.matrixWorld;
    const reflect = (c, local) => {
      mirrorMatrix(local.elements);
      c.matrixWorld.multiplyMatrices(P, local); c.matrixWorldInverse.copy(c.matrixWorld).invert();
      facing(c, true);
    };
    for (const c of X.cameras) reflect(c, _m.copy(c.matrix));
    reflect(X, _m.copy(_inv.copy(P).invert()).multiply(X.matrixWorld));
    _m.decompose(cam.position, cam.quaternion, cam.scale); cam.matrix.copy(_m);
    cam.updateMatrixWorld(true);
    cam.projectionMatrix.copy(X.projectionMatrix); cam.projectionMatrixInverse.copy(X.projectionMatrixInverse);
  };
  // ---- which side of a triangle is its front
  let ground = false;                                           // (the ground is being drawn, in the mirror)
  const before = scene.onBeforeRender, after = scene.onAfterRender;
  scene.onBeforeRender = function (...a) {
    before.apply(this, a);
    ground = MIRROR.on;
    if (waiting) waiting = turnPicture();
    const S = renderer.state;                                   // (a new one after a lost context)
    if (ground && !S.mirrored) { const set = S.setMaterial; S.setMaterial = (m, cw) => set(m, ground ? !cw : cw); S.mirrored = true; }
  };
  scene.onAfterRender = function (...a) { ground = false; after.apply(this, a); };
  onMirror(() => { if (!xr.isPresenting) camera.updateProjectionMatrix(); });
}

// ---- lettering
// A plane whose picture has a right way round (a panel, a sign): its texture coordinates change over, left for right. A
// pointer's hit on it is still where it looks.
function turn(geo) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); uv.needsUpdate = true; }
export function flipPlane(geo) { onMirror(() => turn(geo)); return geo; }

// Parts of a texture painted on a canvas, [x, y, w, h] in its pixels: each flipped about its own middle, where it is.
let _spare = null;
export function flipParts(canvas, parts) {
  const g = canvas && canvas.getContext && canvas.getContext('2d');
  if (!g || !g.drawImage || typeof document === 'undefined') return;
  const s = _spare || (_spare = document.createElement('canvas')), sg = s.getContext('2d');
  for (const [x, y, w, h] of parts) {
    s.width = w; s.height = h;                                  // (emptied)
    sg.drawImage(canvas, x, y, w, h, 0, 0, w, h);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.imageSmoothingEnabled = false;
    g.clearRect(x, y, w, h); g.translate(x + w, y); g.scale(-1, 1); g.drawImage(s, 0, 0);
    g.restore();
  }
}
// A texture some parts of which have lettering on them: turned as soon as it is painted if the game is a left-hander's by
// then; when the hands change in the middle of a game, one texture a frame (each is uploaded again: all seven at once were
// some 40 ms, and a dropped frame or five), in the dark the view comes in from (game.js changeHands).
const PICTURES = [];
let waiting = false;
export function flipAreas(tex, parts) {
  const P = { tex, parts, on: false };
  PICTURES.push(P);
  if (MIRROR.on) turnOver(P);
  return tex;
}
function turnOver(P) { flipParts(P.tex.image, P.parts); P.tex.needsUpdate = true; P.on = MIRROR.on; }
// The next one that is not the way round it should be; false if there was none.
export function turnPicture() { const P = PICTURES.find((p) => p.on !== MIRROR.on); if (P) turnOver(P); return !!P; }
// How many are not: so many frames until everything reads the right way round.
export const picturesToTurn = () => PICTURES.reduce((n, p) => n + (p.on !== MIRROR.on), 0);
// Is what is painted in that texture turned over at the moment? (what is painted anew into it has to be too)
export const turnedOver = (tex) => { const P = PICTURES.find((p) => p.tex === tex); return !!P && P.on; };
onMirror(() => { waiting = true; });
