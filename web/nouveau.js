// The study's Art Nouveau, from photographs of the real things (tools/study_assets/build_nouveau.py): Hector Guimard's
// cast-iron balcony grille before the window, a Favrile glass vase by Tiffany on its sill. (The tulip frieze over the wallpaper is a plain texture, pbr "frieze": chamber.js.)
import * as THREE from './vendor/three.module.js';

export const GRILLE = { ratio: 2048 / 1204 };             // (width to height)

// The photograph as iron out of doors: its own light and casting kept, tinted by the hour. phase: 0 night, .5 dusk, 1 day;
// back: a layer behind the face, in its shade, which gives the casting its thickness seen from the side
export function grilleMaterial(tex, back) {
  return new THREE.ShaderMaterial({
    uniforms: { phase: { value: 1 }, map: { value: tex }, k: { value: back ? .3 : 1 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    vertexShader: 'varying vec2 vU; void main() { vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform float phase, k; varying vec2 vU;
      void main() {
        vec4 t = texture2D(map, vU);
        if (t.a < 0.004) discard;
        vec3 day = t.rgb * vec3(0.55, 0.58, 0.6), dusk = t.rgb * vec3(0.45, 0.35, 0.31), night = t.rgb * vec3(0.26, 0.25, 0.3);
        gl_FragColor = vec4((phase > 0.5 ? mix(dusk, day, phase * 2.0 - 1.0) : mix(night, dusk, phase * 2.0)) * k, t.a);
      }`,
  });
}
export function grilleTexture(done) {
  const t = new THREE.TextureLoader().load('assets/nouveau/guimard.png', done, undefined, () => {});
  t.premultiplyAlpha = true; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// The vase (Metropolitan Museum of Art 96.17.21): a body of revolution on the outline measured in its photograph, the
// photograph laid over its front and, mirrored, over its back. h mm high, its foot's middle at the origin, z up, its front to -y
const TIFFANY = [[0.0936,1.0],[0.0809,0.9667],[0.0704,0.9333],[0.0666,0.9],[0.0643,0.8667],[0.0652,0.8333],[0.0664,0.8],[0.069,0.7667],[0.0712,0.7333],[0.0979,0.7],[0.1447,0.6667],[0.1857,0.6333],[0.2148,0.6],[0.2407,0.5667],[0.2643,0.5333],[0.2839,0.5],[0.2994,0.4667],[0.3117,0.4333],[0.3205,0.4],[0.3288,0.3667],[0.3329,0.3333],[0.3317,0.3],[0.3317,0.2667],[0.3268,0.2333],[0.3185,0.2],[0.3059,0.1667],[0.2899,0.1333],[0.2656,0.1],[0.247,0.08],[0.2379,0.07],[0.2284,0.06],[0.217,0.05],[0.2042,0.04],[0.1919,0.03],[0.1775,0.02],[0.1628,0.01],[0.1503,0.0]];
// (and the fern's pot, a Grueby vase in leaves: 1982.49)
const POT = [[0.1769,1.0],[0.1736,0.9667],[0.1728,0.9333],[0.1779,0.9],[0.1894,0.8667],[0.1973,0.8333],[0.2059,0.8],[0.2155,0.7667],[0.2251,0.7333],[0.231,0.7],[0.235,0.6667],[0.2365,0.6333],[0.2368,0.6],[0.2359,0.5667],[0.2339,0.5333],[0.2319,0.5],[0.2294,0.4667],[0.2254,0.4333],[0.2216,0.4],[0.2155,0.3667],[0.2096,0.3333],[0.205,0.3],[0.199,0.2667],[0.1921,0.2333],[0.1863,0.2],[0.1783,0.1667],[0.169,0.1333],[0.1602,0.1],[0.1535,0.08],[0.1501,0.07],[0.1473,0.06],[0.1451,0.05],[0.1437,0.04],[0.1423,0.03],[0.1378,0.02],[0.1255,0.01],[0.1114,0.0]];
export function vaseGeometry(h, VASE = TIFFANY) {
  const inner = [[VASE[0][0] - .012, .992], [VASE[3][0] - .014, .9]];        // (down into its neck)
  const pr = [[0, 0], ...[...VASE].reverse(), ...inner];
  const g = new THREE.LatheGeometry(pr.map(([r, z]) => new THREE.Vector2(r * h, z * h)), 64).rotateX(Math.PI / 2);
  const P = g.attributes.position, U = g.attributes.uv;
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), r = Math.hypot(x, y) || 1; U.setXY(i, .5 + .5 * x / r, 1 - P.getZ(i) / h); }
  return g;
}
export const potGeometry = (h) => vaseGeometry(h, POT);
export function vaseTexture(done, name = 'vase') {
  const t = new THREE.TextureLoader().load(`assets/nouveau/${name}.jpg`, done, undefined, () => {});
  t.flipY = false; t.anisotropy = 8;
  return t;
}
