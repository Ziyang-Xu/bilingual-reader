// The desk's polish: the room and what stands on the wood mirrored in it.
// The scene is drawn once more as the eye's image under the desk sees it, small and with mipmaps; the desk's
// shader (book.js, tableFS) reads it where the varnish mirrors. The one environment all the polished things share
// (room.js, studyEnv) is a window infinitely far away: in a flat top as wide as the picture no lamp stood on its
// own image and the true window was nowhere to be seen.
//
// The image's camera: seen by V from the eye, a point p of the image is seen at V M p (M: z turned over about the
// desk's plane). That turns every triangle's winding round; turned once more across the picture (F: x to -x) it is
// right again, and the picture is read with its x reversed.
import * as THREE from './vendor/three.module.js';
import { outOf } from './cull.js?v=1798040272';

export const mirUniforms = { mirT: { value: null }, mirM: { value: new THREE.Matrix4() }, mirK: { value: 0 }, mirPx: { value: new THREE.Vector2(1, 1) } };

const SCALE = .42;                                      // (of the window's device px: the varnish is not glass)
const F = new THREE.Matrix4().makeScale(-1, 1, 1), M = new THREE.Matrix4(), T = new THREE.Matrix4();
const cam = new THREE.Camera();
cam.matrixAutoUpdate = false; cam.matrixWorldAutoUpdate = false;
const plane = new THREE.Vector4(), q = new THREE.Vector4(), size = new THREE.Vector2(), clearWas = new THREE.Color();
let rt = null;

// gl, scene, eye (the view's camera as it is about to draw), z the desk's plane (world), camPos (the uniform: where
// the eye is), hide: the objects not to be mirrored; part: where the desk is on the window (x0 y0 x1 y1, 0..1), the only part of the
// picture that is read: no more of it is drawn, and nothing that is not in it
export function drawMirror(gl, scene, eye, z, camPos, hide, part) {
  gl.getDrawingBufferSize(size);
  const w = Math.max(2, Math.round(size.x * SCALE)), h = Math.max(2, Math.round(size.y * SCALE));
  if (!rt || rt.width !== w || rt.height !== h) {
    rt?.dispose();
    rt = new THREE.WebGLRenderTarget(w, h, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
    mirUniforms.mirT.value = rt.texture; mirUniforms.mirPx.value.set(1 / w, 1 / h);
  }
  M.set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 2 * z, 0, 0, 0, 1);
  cam.matrixWorldInverse.copy(F).multiply(eye.matrixWorldInverse).multiply(M);
  cam.matrixWorld.copy(cam.matrixWorldInverse).invert();
  const P = cam.projectionMatrix.copy(F).multiply(eye.projectionMatrix).multiply(F);
  // (nothing under the desk's top is in it: the near plane laid along the top, its depths still in order)
  plane.set(0, 0, 1, -z).applyMatrix4(T.copy(cam.matrixWorld).transpose());
  cam.projectionMatrixInverse.copy(P).invert();
  q.set(Math.sign(plane.x), Math.sign(plane.y), 1, 1).applyMatrix4(cam.projectionMatrixInverse);
  const e = P.elements, w4 = e[3] * q.x + e[7] * q.y + e[11] * q.z + e[15] * q.w, c = Math.abs(w4 / Math.max(1e-6, plane.dot(q)));
  e[2] = c * plane.x - e[3]; e[6] = c * plane.y - e[7]; e[10] = c * plane.z - e[11]; e[14] = c * plane.w - e[15];
  // (that part, x reversed, in whole pixels and as many about it as a blur reaches)
  const PAD = 24, at = (v, n, by) => Math.max(0, Math.min(n, Math.round(v * n + by)));
  const x0 = at(1 - part[2], w, -PAD), x1 = Math.max(x0 + 1, at(1 - part[0], w, PAD)), y0 = at(part[1], h, -PAD), y1 = Math.max(y0 + 1, at(part[3], h, PAD));
  const sx = w / (x1 - x0), sy = h / (y1 - y0);
  P.premultiply(T.set(sx, 0, 0, (w - x0 - x1) / (x1 - x0), 0, sy, 0, (h - y0 - y1) / (y1 - y0), 0, 0, 1, 0, 0, 0, 0, 1));
  rt.viewport.set(x0, y0, x1 - x0, y1 - y0); rt.scissor.copy(rt.viewport); rt.scissorTest = true;
  cam.projectionMatrixInverse.copy(P).invert();
  const was = hide.filter((o) => o?.visible), zEye = camPos.z, alpha = gl.getClearAlpha(), target = gl.getRenderTarget();
  for (const o of was) o.visible = false;
  for (const o of outOf(scene, T.multiplyMatrices(P, cam.matrixWorldInverse))) { o.visible = false; was.push(o); }
  gl.getClearColor(clearWas);
  camPos.z = 2 * z - zEye;
  gl.setRenderTarget(rt); gl.setClearColor(0x0a0705, 1); gl.clear();
  gl.render(scene, cam);
  gl.setRenderTarget(target); gl.setClearColor(clearWas, alpha);
  camPos.z = zEye;
  for (const o of was) o.visible = true;
  // (where a point of the desk is in it: as the eye sees it, x reversed)
  mirUniforms.mirM.value.set(-.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, 1, 0, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
}

export const MIRROR_GLSL = `
uniform sampler2D mirT; uniform mat4 mirM; uniform float mirK; uniform vec2 mirPx;
// the mirrored room at p (world), as blurred as the varnish is rough: longer along the sight than across it, as a
// lamp's image is drawn out on a table (lod: how rough)
vec3 mirrorAt(vec3 p, vec2 off, float lod) {
  vec4 h = mirM * vec4(p, 1.0);
  vec2 uv = h.xy / h.w + off, s = vec2(0.0, mirPx.y * exp2(lod) * 0.9);
  vec3 c = textureLod(mirT, uv, lod).rgb * 0.28;
  c += (textureLod(mirT, uv + s, lod).rgb + textureLod(mirT, uv - s, lod).rgb) * 0.21;
  c += (textureLod(mirT, uv + s * 2.2, lod + 0.5).rgb + textureLod(mirT, uv - s * 2.2, lod + 0.5).rgb) * 0.15;
  return c;
}
`;
