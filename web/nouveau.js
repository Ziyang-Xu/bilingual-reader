// The study's Art Nouveau, from photographs of the real things (tools/study_assets/build_nouveau.py): Hector Guimard's
// cast-iron balcony grille before the window. (The tulip frieze over the wallpaper is a plain texture, pbr "frieze": chamber.js.)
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
  const t = new THREE.TextureLoader().load('assets/iron/guimard.png', done, undefined, () => {});
  t.premultiplyAlpha = true; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
