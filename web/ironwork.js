// The balcony before the window: a French grille of wrought iron, about 1700 (Cooper Hewitt 18159287): C-scrolls about an
// oval, sprigs of acanthus. Its photograph, off its ground and its bow drawn straight (tools/study_assets/build_ironwork.py).
import * as THREE from './vendor/three.module.js';

export const GRILLE = { ratio: 2048 / 901 };             // (width to height)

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
        // (its edge a pixel wide and no more: the photograph's soft one, six layers of it one on another, was a grey haze about the iron,
        // and in its small openings, too thin for a depth of its own: it went with the city as the head moved, ISSUE-60)
        float a = clamp((t.a - 0.5) / max(fwidth(t.a), 0.02) + 0.5, 0.0, 1.0);
        if (a < 0.004) discard;
        t = vec4(t.rgb / max(t.a, 0.02) * a, a);
        vec3 day = t.rgb * vec3(0.74, 0.76, 0.8), dusk = t.rgb * vec3(0.6, 0.47, 0.42), night = t.rgb * vec3(0.34, 0.32, 0.33);
        gl_FragColor = vec4((phase > 0.5 ? mix(dusk, day, phase * 2.0 - 1.0) : mix(night, dusk, phase * 2.0)) * k, t.a);
      }`,
  });
}
// where it stands, for what goes by depth: moved as the eye moves by its own place, not by that of the city behind it (post.js), it is not smeared
export const grilleDepth = (tex) => new THREE.ShaderMaterial({
  uniforms: { map: { value: tex } }, colorWrite: false, transparent: true, depthWrite: true, side: THREE.DoubleSide,   // (among what is seen through: after the city)
  vertexShader: 'varying vec2 vU; void main() { vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform sampler2D map; varying vec2 vU; void main() { float a = texture2D(map, vU).a; if (a < 0.5 - 0.35 * max(fwidth(a), 0.02)) discard; gl_FragColor = vec4(1.0); }',
});
// (the photograph itself, for a length of its bar)
export function grilleImage(then) { const i = new Image(); i.onload = () => then(i); i.src = 'assets/iron/balcony.png'; }
export function grilleTexture(done) {
  const t = new THREE.TextureLoader().load('assets/iron/balcony.png', done, undefined, () => {});
  t.premultiplyAlpha = true; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
