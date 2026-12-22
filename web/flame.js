// A candle's flame, and how it moves. The flame is drawn on a card that always faces the eye about its
// own upright, rooted at the foot of the wick (so the wick stands inside it, never under it): a round
// foot, blue and faint, the white-gold body, a point drawn up, a soft glow about it. In still air it
// stands nearly steady, breathing a little; now and then a draught takes it and it leans, stretches
// and quivers, and what it lights goes up and down with it.
import * as THREE from './vendor/three.module.js';

// smooth noise in one dimension, -1 to 1
const hash = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
const noise = (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash(i) + (hash(i + 1) - hash(i)) * u; };

// the flame of candle `seed` at t seconds: its height (1: as it stands), how far its point leans
// (mm), its light (1: as it burns), the draught on it (0 to 1)
// (held still where less motion is asked for, and by tests: window.__flameStill)
const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)');
export function flicker(t, seed = 0) {
  if (window.__flameStill || calm?.matches) return { h: 1, lean: 0, light: 1, gust: 0, t: 0 };
  const s = seed * 37.7, a = noise(t * .43 + s), gust = Math.max(0, Math.min(1, (a - .12) / .5));
  const quiver = gust * noise(t * 13 + s + 5);
  return {
    h: 1 + .055 * noise(t * 2.3 + s + 1) + .03 * noise(t * 6.1 + s + 2) + .13 * quiver,
    lean: .7 * noise(t * 1.1 + s + 3) + gust * (2.6 * noise(t * 3.3 + s + 4) + .9 * quiver),
    light: 1 + .05 * noise(t * 3.1 + s + 6) + .035 * noise(t * 8.3 + s + 7) + .09 * quiver - .05 * gust,
    gust, t,
  };
}

const VS = `
uniform vec3 foot; uniform float tall, lean;
varying vec2 vMm;
void main() {
  // (position: x across the card, y up it, mm; the flame's body stretched with its height, leaning
  // as it goes up)
  float y = position.y > 0.0 ? position.y * tall : position.y, up01 = clamp(y / (34.0 * tall), 0.0, 1.6);
  vMm = position.xy;
  float unit = length(modelMatrix[0].xyz);
  vec3 right = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
  vec3 up = normalize(modelMatrix[2].xyz);
  // (a little nearer than the wick, which is seen through it; still behind the wax's near rim)
  vec3 near = normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])) * 1.8;
  vec3 w = (modelMatrix * vec4(foot, 1.0)).xyz + (right * (position.x + lean * up01 * up01) + up * y + near) * unit;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const FS = `
uniform float k, t, gust;
varying vec2 vMm;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  const float H = 34.0, W = 5.6;
  float s = vMm.y / H;
  // the hot gas going up it ripples its upper part, more in a draught
  float x = vMm.x + (vn(vec2(vMm.y * 0.16 - t * 7.0, t * 0.7)) - 0.5) * (0.5 + 2.6 * gust) * clamp(s * s, 0.0, 1.0);
  float half_ = s < 0.27 ? W * sqrt(max(0.0, 1.0 - pow((0.27 - s) / 0.31, 2.0))) : W * pow(clamp((1.0 - s) / 0.73, 0.0, 1.0), 0.92);
  float d = abs(x) / max(half_, 0.001);
  float body = (1.0 - smoothstep(0.62, 1.22, d)) * smoothstep(-0.045, 0.03, s) * (1.0 - smoothstep(0.86, 1.04, s));
  // blue at its foot, then white-gold at the heart and amber at the skin and the point
  float heart = (1.0 - smoothstep(0.1, 0.85, d)) * smoothstep(0.1, 0.34, s) * (1.0 - smoothstep(0.52, 0.86, s));
  vec3 col = mix(vec3(1.0, 0.6, 0.17), vec3(1.0, 0.83, 0.43), 1.0 - smoothstep(0.35, 0.9, s));
  col = mix(col, vec3(1.18, 1.12, 0.9), heart);
  float blue = (1.0 - smoothstep(0.03, 0.24, s)) * smoothstep(0.2, 0.9, d + 0.28);
  col = mix(col, vec3(0.28, 0.42, 0.95), blue);
  // (about the wick, the cooler dark of unburnt vapour, only a little)
  float dark = (1.0 - smoothstep(0.2, 0.75, d)) * smoothstep(0.0, 0.07, s) * (1.0 - smoothstep(0.1, 0.26, s));
  float a = body * (1.0 - 0.45 * blue) * (1.0 - 0.28 * dark);
  // its glow in the eye and the air
  float r = length(vec2(vMm.x, (vMm.y - 11.0) * 0.72));
  vec3 glow = vec3(1.0, 0.6, 0.22) * (0.2 * exp(-r * r / 110.0) + 0.075 * exp(-r * r / 700.0)) * (1.0 - smoothstep(30.0, 40.0, r));
  gl_FragColor = vec4((col * a + glow) * k * 1.16, a * k * 0.34 * smoothstep(0.1, 0.4, s));
}`;

// the flame of a wick whose foot is at `foot` (mm, in the mesh's own measures, z up)
export function makeFlame(foot) {
  const geo = new THREE.PlaneGeometry(84, 100, 1, 10).translate(0, 18, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { foot: { value: new THREE.Vector3(...foot) }, k: { value: 0 }, t: { value: 0 }, gust: { value: 0 }, tall: { value: 1 }, lean: { value: 0 } },
    vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  // lit as much as k, moving as f = flicker(...) has it
  const burn = (k, f) => {
    const u = mat.uniforms;
    u.k.value = k * (.55 + .45 * f.light); u.t.value = f.t % 600; u.gust.value = f.gust; u.tall.value = f.h; u.lean.value = f.lean;
  };
  return { mesh, mat, burn };
}
