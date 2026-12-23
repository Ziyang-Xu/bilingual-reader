// The study's door, closed as the page opens and pushed open when all behind it is ready: the passage's wall, the two leaves in it,
// its floor. Its picture (tools/study_assets/build_door.py) is the page's first (index.html); here it is thrown from the same eye onto
// the same things in three dimensions, so that the one passes into the other to the pixel, and the leaves then turn on their hinges
// with what is painted on them.
import * as THREE from './vendor/three.module.js';

const el = document.getElementById('door');
const AT = 'assets/door/', DOOR_X = 330;                 // (where in the room's back wall, mm: before the place one looks at the whole room from)
let picture = null, shape = null;
const got = !el ? Promise.resolve(false) : (async () => {
  try {
    const r = await fetch(AT + 'door.json'); if (!r.ok) throw new Error('door.json');
    const im = fetch(AT + 'door.webp').then((q) => { if (!q.ok) throw new Error('door.webp'); return q.blob(); });      // (from a blob it is decoded off the main thread, from an <img> on it)
    [shape, picture] = await Promise.all([r.json(), im.then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))]);
    return true;
  } catch (e) { console.warn('door', e.message); gone(0); return false; }
})();

// the page's own picture of it: still before one, or taken away
export const doorStill = () => !!el?.isConnected && !el.classList.contains('gone');
export const doorReady = got;
export const inside = () => document.body.classList.remove('at-door');   // (come in: the reader's own bar may show)
export function gone(ms = 420, on = false) {              // (on: the same door goes on under it)
  if (!on) inside();
  if (!el?.isConnected) return;
  if (!ms) { el.remove(); return; }
  el.style.transitionDuration = ms + 'ms'; el.classList.add('gone');
  setTimeout(() => el.remove(), ms + 60);
}
window.doorGone = gone;                                  // (app.js: what is opened first being no book on the desk)
export const quiet = () => el?.classList.add('ready');    // (the light under it no longer breathing: it is about to open)

const VS = `attribute vec3 rest; varying vec3 vRest; varying vec3 vN;
void main() { vRest = rest; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// (at its place when shut: what the picture has there. sway: how far the leaf is open, its face turned from the passage's lamps;
// spill: the room's light over the floor and the reveal as the leaves part)
const FS = `uniform sampler2D map; uniform vec2 eye, seen; uniform float aspect, sway, leaf; uniform vec3 spill; varying vec3 vRest; varying vec3 vN;
void main() {
  float s = -eye.x / (vRest.y - eye.x), tall = seen.y - seen.x;
  vec2 uv = vec2(vRest.x * s / (tall * aspect) + 0.5, (eye.y + (vRest.z - eye.y) * s - seen.x) / tall);
  vec3 c = texture2D(map, uv).rgb;
  c *= mix(1.0, 0.5, sway);
  c += c * spill * (vRest.z < 1.0 ? smoothstep(-1500.0, 160.0, vRest.y) * smoothstep(900.0, 420.0, abs(vRest.x)) * 1.6
    : vRest.y > 1.0 ? 1.0 : 0.0) * (1.0 - leaf) + c * spill * sway * 0.35;
  gl_FragColor = vec4(c, 1.0);
}`;

// Stood in the room whose back wall is at `back` (mm), mm(X, Y, Z) its places in the world, S a mm there
export function makeDoor({ mm, S, back, foot }) {
  const { leaf: L, tall: T, set, thick, wall: D, eye, seen, aspect } = shape;
  const grp = new THREE.Group(), org = mm(DOOR_X, back - D, 0);
  grp.matrixAutoUpdate = false;
  grp.matrix.makeTranslation(org.x, org.y, org.z + foot * S).multiply(new THREE.Matrix4().makeScale(S, S, S));
  const map = new THREE.Texture(picture);
  Object.assign(map, { colorSpace: THREE.NoColorSpace, flipY: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true });
  const spill = { value: new THREE.Vector3() }, mats = [];
  const mat = (leaf) => {
    const m = new THREE.ShaderMaterial({ uniforms: { map: { value: map }, eye: { value: new THREE.Vector2(...eye) }, seen: { value: new THREE.Vector2(...seen) }, aspect: { value: aspect }, sway: { value: 0 }, leaf: { value: leaf }, spill },
      vertexShader: VS, fragmentShader: FS.replace('texture2D(map, uv)', 'texture2D(map, vec2(uv.x, 1.0 - uv.y), -0.6)'), side: THREE.DoubleSide });
    mats.push(m); return m;
  };
  // (quads: four corners each, and where the picture has them)
  const geo = (list) => {
    const P = [], R = [], I = [];
    for (const [p, r = p] of list) { const b = P.length / 3; P.push(...p.flat()); R.push(...r.flat()); I.push(b, b + 1, b + 2, b, b + 2, b + 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('rest', new THREE.Float32BufferAttribute(R, 3)); g.setIndex(I); g.computeVertexNormals();
    return g;
  };
  const put = (g, m, to = grp) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = -30; to.add(o); return o; };   // (first: what is behind it is not shaded)
  const up = (x0, x1, z0, z1, y) => [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]];
  const W = 12000, H = 6000, near = (p) => p.map(([x, y, z]) => [x, Math.min(y, set - 42), z]);   // (the reveal past the leaves' face as before it, clear of their hinges)
  const jamb = (x) => [[x, 0, T], [x, D, T], [x, D, 0], [x, 0, 0]];
  const fixed = [[up(-W, -L, 0, H, 0)], [up(L, W, 0, H, 0)], [up(-L, L, T, H, 0)],
    ...[-L, L].map((x) => [jamb(x), near(jamb(x))])];
  const head = [[-L, 0, T], [L, 0, T], [L, D, T], [-L, D, T]];
  const wall = put(geo([...fixed, [head, near(head)]]), mat(0));
  // (the floor, no nearer than the eye the picture was taken from)
  const reach = eye[0] + 40;
  for (const [y0, y1] of [[0, D], [reach, 0]]) { const q = [[-W, y1, 0], [W, y1, 0], [W, y0, 0], [-W, y0, 0]]; put(geo([[q, near(q)]]), wall.material); }
  const leaves = [-1, 1].map((s) => {
    const hinge = new THREE.Group(); hinge.position.set(s * L, set + thick, 0);
    const m = mat(1), at = ([x, y, z]) => [x - s * L, y - set - thick, z], a = Math.min(0, s * L), b = Math.max(0, s * L);
    const face = up(a, b, 0, T, set), rear = up(a, b, 0, T, set + thick), edge = [[0, set, T], [0, set + thick, T], [0, set + thick, 0], [0, set, 0]];
    const rim = edge.map(([, , z]) => [s * 22, set, z]);
    put(geo([[face.map(at), face], [rear.map(at), face], [edge.map(at), rim]]), m, hinge);
    grp.add(hinge);
    return { hinge, m, s };
  });
  return {
    grp,
    // one's eye before it, as its picture was taken (shelf.js: poseFor)
    pose: (Hv, Wv) => ({ eye: mm(DOOR_X, back - D + eye[0], foot + eye[1]), h: 0, c: [Wv / 2, Hv * (seen[1] - eye[1]) / (seen[1] - seen[0])], f: Hv * -eye[0] / (seen[1] - seen[0]) }),
    // (each leaf so far open, 0 to 1; the room's light, as it comes through)
    open(right, left, light) {
      for (const { hinge, m, s } of leaves) { const t = s > 0 ? right : left; hinge.rotation.z = -s * t * 1.72; m.uniforms.sway.value = Math.sin(Math.min(1, t * 1.1) * Math.PI / 2); }
      spill.value.set(...light).multiplyScalar(Math.sin(Math.min(1, Math.max(right, left)) * Math.PI / 2));
    },
    dispose() { grp.removeFromParent(); grp.traverse((o) => o.geometry?.dispose()); mats.forEach((m) => m.dispose()); map.dispose(); picture?.close?.(); picture = null; },
  };
}
