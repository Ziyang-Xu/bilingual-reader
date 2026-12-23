// What of a scene lies wholly outside a view. three.js leaves out what is out of sight by itself, but only where a mesh allows it, and here
// none does (frustumCulled: a sway in a shader, a case turned from sight and back, once cost a book its cover): so all of the room was
// drawn whichever way one looked, and again for the desk's polish. This looks for itself, and leaves alone whatever it cannot be sure of:
// a shape that changes, or one its shader puts elsewhere than its matrices say.
import * as THREE from './vendor/three.module.js';

const placed = new WeakMap();                           // (a material: whether its vertex shader puts the geometry where the matrices say)
const plain = (m) => {
  let ok = placed.get(m);
  if (ok === undefined) {
    ok = !m.isShaderMaterial || (/(modelMatrix|modelViewMatrix)\s*\*\s*vec4\(\s*position/.test(m.vertexShader) && !/\bfoot\b/.test(m.vertexShader));
    placed.set(m, ok);
  }
  return ok;
};
const box = new THREE.Frustum(), ball = new THREE.Sphere();
// VP: the view (its projection by its matrix); the meshes of `scene` now shown that are nowhere in it, added to `out`
export function outOf(scene, VP, out = []) {
  box.setFromProjectionMatrix(VP);
  scene.traverseVisible((o) => {
    if (!o.isMesh || o.frustumCulled || o.isInstancedMesh || o.isSkinnedMesh || o.children.length) return;
    const g = o.geometry, at = g.attributes.position;
    if (!at || at.version > 0 || g.morphAttributes.position || !(Array.isArray(o.material) ? o.material.every(plain) : plain(o.material))) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    ball.copy(g.boundingSphere).applyMatrix4(o.matrixWorld);
    ball.radius = ball.radius * 1.1 + 20;               // (some sway a little)
    if (!box.intersectsSphere(ball)) out.push(o);
  });
  return out;
}
