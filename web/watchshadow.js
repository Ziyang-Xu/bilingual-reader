// The shadows inside the watch (watch.js): the hands' on the enamel, and under the glass back those of the
// balance, its hairspring and bridge, the wheels, the three-quarter plate's edge and what stands on it; the
// case's wall round both. Each is worked out where each point is, from the outline of what casts it: a ray
// from the point toward the light (the day's window, or the lamp) is taken up to the caster's height, and
// the distance there to its outline gives how much of the light is cut off — sharp where the caster is near,
// softer the higher it is, and never a jagged edge. Drawn as a darkening laid over the receiving surfaces,
// its own geometry again.
//
// The room's screen-space shade (post.js) is made for furniture: about a hand half a millimetre over the dial
// it laid a broad dim halo, on every side alike. Inside the case the depth is therefore laid flat again after
// the parts are drawn (colour untouched), and the shade there is these shadows alone.
//
// Lengths are the model's mm (the case's own, before watch.js brings it to the pocket's size).
import * as THREE from './vendor/three.module.js';

const K = 19.25 / 31.5;                          // (build_watch.py)
const HAND_PTS = 72, N_CIRCLES = 24;
const v2 = (x, y) => new THREE.Vector2(x * K, y * K);

// ---------------------------------------------------------------- what stands where (build_watch.py)
// the balance bridge's outline, and the three-quarter plate's (its rim coarsely: only its inner edge is seen to cast)
const COCK = [[23, 9.6], [21.6, 13.4], [19.4, 16.2], [16.6, 15.4], [13.6, 12.6], [11.2, 12.2], [8, 12.5], [5.6, 10.8],
  [4.9, 8.3], [6, 5.8], [8.6, 4.8], [11.4, 5.6], [13.8, 7.4], [17, 7.8], [20.4, 7.4], [23.2, 6.6]].map(([x, y]) => v2(x, y));
const PLATE = (() => {
  const R = 26, a0 = 102 * Math.PI / 180, a1 = 370 * Math.PI / 180;
  const rim = Array.from({ length: 17 }, (_, i) => { const a = a0 + (a1 - a0) * i / 16; return v2(R * Math.cos(a), R * Math.sin(a)); });
  return [...rim, ...[[R * .62, -.6], [12.5, -2.9], [6.5, -3.6], [1.8, -1.6], [-1.4, 2.6], [-3, 7.6], [-3.8, 12.2], [-4.4, 18], [-5.2, R * .9]].map(([x, y]) => v2(x, y))];
})();
// round things standing on the plate: (x, y, radius, how high)
const CIRCLES = (() => {
  const out = [], put = (x, y, r, h) => out.push(new THREE.Vector4(x * K, y * K, r * K, h * K));
  for (const [x, y, r] of [[-13.8, -4.2, 2.5], [-6.4, -9.8, 2.85], [2.4, -11.8, 2.4], [10.4, -8.2, 2.2]]) {
    put(x, y, r, .4);
    for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3 + .45; put(x + Math.cos(a) * (r + .9), y + Math.sin(a) * (r + .9), .78, .36); }
  }
  for (const [x, y] of [[-17.6, 14], [-21.4, -7], [-13, -18.8], [8, -21.4], [20.8, -9], [-1.8, -3.9]]) put(x, y, 1.25, .38);
  put(-11.6, 6.8, 6.8, .45);
  put(-9.6, 17.6, 4.2, .36);
  return out;
})();

// ---------------------------------------------------------------- the shaders
const VS = `
uniform vec4 uXf;                                  // (the receiver's turn about z and its place, in the case)
uniform float uZ;
varying vec3 vP;
void main() {
  vP = vec3(uXf.x * position.x - uXf.y * position.y + uXf.z, uXf.y * position.x + uXf.x * position.y + uXf.w, position.z + uZ);
  gl_Position = projectionMatrix * viewMatrix * (modelMatrix * vec4(position, 1.0));
}`;

const COMMON = `
uniform vec2 uSlope;                               // (toward the light: mm aside for each mm up from the face)
uniform float uSoft, uDark, uFace;                 // (the light's breadth; the shadow's strength; 1 the dial, -1 the back)
varying vec3 vP;
float px;
// the light cut off at a point d mm outside the outline (inside: negative), of something t mm away up the ray
float cut(float d, float t) {
  float w = max(uSoft * t, px);
  return 1.0 - smoothstep(-w, w, d);
}
float along(float h) { return h * sqrt(1.0 + dot(uSlope, uSlope)); }
float segment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
// the case's wall round the face, of radius R, standing to z
float wall(vec2 p, float R, float z) {
  float h = (z - vP.z) * uFace;
  return h > 0.0 ? 0.75 * cut(R - length(p + uSlope * h), along(h)) : 0.0;
}
void shade(float c) {
  float a = c * uDark;
  if (a < 0.002) discard;
  gl_FragColor = vec4(a * vec3(0.95, 1.0, 1.04), 0.0);
}`;

const DIAL_FS = `${COMMON}
uniform vec2 uPt[${3 * HAND_PTS}];
uniform int uN[3];
uniform vec4 uHand[3];                             // (cos and sin of its turn, its pivot's y, its height over the case's middle)
uniform float uLen[3];
uniform vec4 uCap[2];                              // (the caps on the two pivots: x, y, radius, height)
float hand(vec2 p, int first, int n) {
  float d = 1e9, s = 1.0;
  for (int i = 0, j = n - 1; i < n; j = i, i++) {
    vec2 a = uPt[first + i], e = uPt[first + j] - a, w = p - a;
    vec2 b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-9), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= a.y, p.y < a.y + e.y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s = -s;
  }
  return s * sqrt(d);
}
void main() {
  px = 0.7 * length(fwidth(vP.xy));
  vec2 P = vP.xy;
  float c = wall(P, 16.4, 4.6);
  for (int k = 0; k < 3; k++) {
    float h = uHand[k].w - vP.z;
    if (h <= 0.02) continue;
    vec2 q = P + uSlope * h - vec2(0.0, uHand[k].z);
    q = vec2(uHand[k].x * q.x + uHand[k].y * q.y, -uHand[k].y * q.x + uHand[k].x * q.y);
    float t = along(h);
    if (length(q) > uLen[k] + 0.6) continue;
    c = max(c, cut(hand(q, k * ${HAND_PTS}, uN[k]), t));
  }
  for (int k = 0; k < 2; k++) {
    float h = uCap[k].w - vP.z;
    if (h > 0.02) c = max(c, cut(segment(uCap[k].xy, P, P + uSlope * h) - uCap[k].z, along(h * 0.6)));
  }
  shade(c);
}`;

const BACK_FS = `${COMMON}
#define K ${K.toFixed(6)}
uniform vec2 uCock[${COCK.length}], uPlate[${PLATE.length}];
uniform vec4 uCirc[${N_CIRCLES}];
uniform vec3 uBal;                                 // (the balance's cos and sin, as it swings; 0 spare)
#define POLY(name, v, n) float name(vec2 p) { float d = 1e9, s = 1.0; \\
  for (int i = 0, j = n - 1; i < n; j = i, i++) { vec2 a = v[i], e = v[j] - a, w = p - a; \\
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0); d = min(d, dot(b, b)); \\
    bvec3 c = bvec3(p.y >= a.y, p.y < a.y + e.y, e.x * w.y > e.y * w.x); if (all(c) || all(not(c))) s = -s; } \\
  return s * sqrt(d); }
POLY(cockD, uCock, ${COCK.length})
POLY(plateD, uPlate, ${PLATE.length})
// a wheel: its rim (a wire of radius tube), n arms turned by at, its hub
float wheel(vec2 p, float R, float tube, float n, float at, float arm, float hub) {
  float r = length(p), step_ = 6.2831853 / n;
  float a = mod(atan(p.y, p.x) - at + 0.5 * step_, step_) - 0.5 * step_;
  vec2 q = r * vec2(cos(a), sin(a));
  float d = min(abs(r - R) - tube, r - hub);
  return min(d, segment(q, vec2(0.0), vec2(R, 0.0)) - arm);
}
void main() {
  px = 0.7 * length(fwidth(vP.xy));
  vec2 P = vP.xy;
  float c = wall(P, 16.05, -4.75);
  float h;
  // the balance: rim, two arms, ten screws, hub, swung as it is now
  h = vP.z + 2.047;
  if (h > 0.05) {
    vec2 q = P + uSlope * h - vec2(8.6 * K);
    q = vec2(uBal.x * q.x + uBal.y * q.y, -uBal.y * q.x + uBal.x * q.y);
    if (length(q) < 6.6) {
      float d = wheel(q, 8.2 * K, 0.62 * K, 2.0, 0.5, 0.46 * K, 1.1 * K);
      float step_ = 6.2831853 / 10.0, a = mod(atan(q.y, q.x) - 0.18 + 0.5 * step_, step_) - 0.5 * step_;
      d = min(d, length(length(q) * vec2(cos(a), sin(a)) - vec2(7.45 * K, 0.0)) - 0.44 * K);
      c = max(c, cut(d, along(h)));
    }
  }
  // the hairspring: eight coils of a fine wire (soft beyond its own spacing, the even dimness of them all)
  h = vP.z + 2.44;
  if (h > 0.05) {
    vec2 q = P + uSlope * h - vec2(8.6 * K);
    float r = length(q), r0 = 1.3 * K, pitch = 3.9 * K / 8.0, wire = 0.1 * K;
    if (r > r0 - 0.4 && r < 5.2 * K + 0.4) {
      float f = (r - r0) / pitch - fract(atan(q.y, q.x) / 6.2831853);
      float w = max(uSoft * along(h), px);
      float one = cut(abs(f - floor(f + 0.5)) * pitch - wire, along(h)) * min(1.0, wire / w + 0.4);
      float even_ = 2.0 * wire / pitch * smoothstep(r0 - w, r0 + w, r) * (1.0 - smoothstep(5.2 * K - w, 5.2 * K + w, r));
      c = max(c, 0.8 * mix(one, even_, smoothstep(0.3, 0.75, w / pitch)));
    }
  }
  // the going train, under the balance
  for (int k = 0; k < 3; k++) {
    vec4 g = k == 0 ? vec4(2.6, 18.6, 4.9, 2.6) : k == 1 ? vec4(16.8, 3.4, 4.4, 2.5) : vec4(2.2, 8.0, 2.8, 2.7);
    h = vP.z + g.w * K;
    if (h <= 0.05) continue;
    vec2 q = P + uSlope * h - g.xy * K;
    if (length(q) < g.z * K + 0.8) c = max(c, cut(wheel(q, g.z * K, 0.42 * K, k == 0 ? 4.0 : k == 1 ? 5.0 : 6.0, 0.3, 0.28 * K, 0.9 * K), along(h)));
  }
  // the balance bridge, a slab: swept from its under face to its outer one
  h = vP.z + 2.72;
  if (h > -0.3 && P.x > 0.5 && P.x < 16.0 && P.y > 0.5 && P.y < 12.0) {      // (its reach: the sums only there)
    float h1 = vP.z + 3.15, h0 = max(h, 0.05);
    if (h1 > 0.05) {
      float d = min(min(cockD(P + uSlope * h0), cockD(P + uSlope * (h0 + h1) * 0.5)), cockD(P + uSlope * h1));
      c = max(c, cut(d, along((h0 + h1) * 0.5)));
    }
  }
  // the three-quarter plate's edge, over the works in its opening
  if (vP.z > -2.3) {
    if (P.x > -6.0 && P.y > -5.0) {                // (the opening's quarter)
    float h0 = max(vP.z + 1.44, 0.05), h1 = vP.z + 2.51;
    float d = min(min(plateD(P + uSlope * h0), plateD(P + uSlope * (h0 + h1) * 0.5)), plateD(P + uSlope * h1));
    c = max(c, cut(d, along((h0 + h1) * 0.5)));
    }
  } else {
    // settings, screws and wheels standing on the plate: their shadows, and the dark in the corner where they meet it
    for (int k = 0; k < ${N_CIRCLES}; k++) {
      vec4 o = uCirc[k];
      float top = o.w - (-2.51 - vP.z);
      if (top <= 0.02 || distance(P, o.xy) > o.z + 1.0) continue;
      float d = segment(o.xy, P, P + uSlope * top) - o.z;
      c = max(c, cut(d, along(top * 0.6)));
      c = max(c, 0.55 * (1.0 - smoothstep(0.0, 0.35, distance(P, o.xy) - o.z)));
    }
  }
  // (in the works the metal's shine is most of what is seen: the same light cut off shows less than on the enamel)
  shade(min(1.0, c * 1.25));
}`;

// ---------------------------------------------------------------- put into the case
// core: the case's group the model's parts are in; meshes: those parts by name; hands: [hour, minute, second],
// each with its outline (geometry.userData.outline) and its length
export function watchShadows(core, meshes, hands) {
  const light = { uSlope: { value: new THREE.Vector2() }, uSoft: { value: 0.16 }, uDark: { value: 0.45 } };
  const pts = Array.from({ length: 3 * HAND_PTS }, () => new THREE.Vector2()), n = [0, 0, 0], len = [0, 0, 0];
  const H = hands.map(() => new THREE.Vector4(1, 0, 0, 0));
  hands.forEach((m, k) => {
    const o = m.geometry.userData.outline.slice(0, HAND_PTS);
    o.forEach((p, i) => pts[k * HAND_PTS + i].copy(p));
    n[k] = o.length; len[k] = Math.max(...o.map((p) => p.length()));
    H[k].z = m.position.y; H[k].w = m.position.z + 0.06;
  });
  const sec = hands[2].position.y;
  const dial = { uPt: { value: pts }, uN: { value: n }, uHand: { value: H }, uLen: { value: len }, uFace: { value: 1 },
    uCap: { value: [new THREE.Vector4(0, 0, 1.05 * K, 5.75 * K), new THREE.Vector4(0, sec, 0.58 * K, 4.6 * K)] } };
  const bal = new THREE.Vector3(1, 0, 0);
  const back = { uCock: { value: COCK }, uPlate: { value: PLATE }, uCirc: { value: CIRCLES }, uBal: { value: bal }, uFace: { value: -1 } };

  const overlay = (on, fs, own) => {
    const xf = { value: new THREE.Vector4(1, 0, on.position.x, on.position.y) };
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...light, ...own, uXf: xf, uZ: { value: on.position.z } },
      vertexShader: VS, fragmentShader: fs,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    const m = new THREE.Mesh(on.geometry, mat);
    m.renderOrder = 4.5;                             // (after the parts, before the hands)
    on.add(m);                                       // (moved as what it lies on is moved)
    return { mesh: m, xf };
  };
  // the depth laid flat at z inside the case (where what is drawn stands nearer): see the head of this file
  const flat = (z, R) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(R, 72), new THREE.MeshBasicMaterial({
      colorWrite: false, depthFunc: THREE.GreaterDepth, side: THREE.DoubleSide }));
    m.position.z = z; m.renderOrder = 5.5;
    core.add(m);
    return m;
  };
  const front = [overlay(meshes.dial_plate, DIAL_FS, dial).mesh, flat(2.04, 16.0)];
  const balOv = overlay(meshes.mov_balance_wheel, BACK_FS, back);
  const rear = [balOv.mesh, ...['mov_mainplate', 'mov_34plate', 'mov_train'].map((k) => overlay(meshes[k], BACK_FS, back).mesh), flat(-1.26, 15.8)];

  const L = new THREE.Vector3();
  // theta: how far the head is turned over (rad, about its 12-6 line); toLight: unit, the watch's group's axes;
  // lamp: whether the desk lamp is the light
  function update(theta, toLight, lamp) {
    const up = theta < Math.PI / 2, c = Math.cos(theta), s = Math.sin(theta);
    for (const m of front) m.visible = up;
    for (const m of rear) m.visible = !up;
    L.set(c * toLight[0] - s * toLight[2], toLight[1], s * toLight[0] + c * toLight[2]);
    const z = Math.max(0.3, up ? L.z : -L.z);
    light.uSlope.value.set(L.x / z, L.y / z);
    light.uSoft.value = lamp ? 0.11 : 0.18;          // (a lamp's shade is small beside a window)
    light.uDark.value = lamp ? 0.58 : 0.48;
    hands.forEach((m, k) => { H[k].x = Math.cos(m.rotation.z); H[k].y = Math.sin(m.rotation.z); });
    const b = meshes.mov_balance_wheel.rotation.z;
    bal.set(Math.cos(b), Math.sin(b), 0);
    balOv.xf.value.x = bal.x; balOv.xf.value.y = bal.y;
  }
  return { update };
}
