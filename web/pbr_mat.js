// True physically-based Metallic-Roughness + Tangent-Space Normal + AO + Feather-Sheen + Wax-SSS shader
// for hero 3D study props (Lange 1815 watch, Green-Cheeked Conure, Poly Haven scanned candleholder & frame).
// Matches desklamp.js's authentic burnished metal contrast (0% chalky diffuse on metals, deep dark reflection
// troughs beside crisp window/lamp specular glints) while sharing book.js's exact LU study lighting uniforms!
import * as THREE from './vendor/three.module.js';
import { letGo } from './letgo.js?v=1798098930';
import { ROOM_GLSL } from './room.js?v=1798098930';

const PBR_VS = `
varying vec3 vN, vP;
varying vec2 vUv;
#ifdef USE_VCOL
attribute vec4 acol;
varying vec3 vC;
#endif
#ifdef USE_PLUME
attribute vec2 auv2;
attribute vec3 adir;
varying vec2 vUv2;
varying vec3 vT;
#endif
void main() {
  vUv = uv;
#ifdef USE_VCOL
  vC = acol.rgb;
#endif
#ifdef USE_PLUME
  vUv2 = auv2;
  vT = mat3(modelMatrix) * adir;
#endif
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const buildPbrFS = () => `
uniform sampler2D map;
uniform sampler2D norMap;
uniform sampler2D armMap;
uniform sampler2D roughMap;
uniform sampler2D alphaMap;
uniform vec3 tint;
uniform float uMetal, uRough, aoStr, norStr, norY, uSheen, uSss, alphaCut, opacity, bias, isGlass, premul, uBox;
varying vec3 vN, vP;
varying vec2 vUv;
#ifdef USE_VCOL
varying vec3 vC;
#endif
#ifdef USE_PLUME
// (feathers: featherMap R shade (half = 1), G pale margin, B dark bar, A outline, laid by auv2)
uniform sampler2D featherMap;
uniform vec3 uMargin;
uniform float uMarginK, uBar, uSilk, uUnder;
varying vec2 vUv2;
varying vec3 vT;
#endif
${window.Lamp.GLSL}
${ROOM_GLSL}

// Derivative cotangent frame (Mikkelsen / Schuler) for true tangent-space normal mapping without vertex tangents
vec3 perturbNormal(vec3 N, vec3 pos, vec2 uv, vec3 mapN) {
  vec3 dp1 = dFdx(pos), dp2 = dFdy(pos);
  vec2 duv1 = dFdx(uv), duv2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, N), dp1perp = cross(N, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
  float invmax = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-8);
  return normalize(mat3(T * invmax, B * invmax, N) * mapN);
}

void main() {
  vec4 tx = texture2D(map, vUv, bias);
  float al = tx.a * opacity;
#ifdef USE_ALPHA_MAP
  al *= texture2D(alphaMap, vUv, bias).r;
#endif
#ifndef SOLID
  if (alphaCut > 0.0 && al < alphaCut) discard;
  if (al < 0.004) discard;
#endif

  vec3 base = (premul > 0.5 ? (tx.rgb / max(tx.a, 0.01)) : tx.rgb) * tint;
#ifdef USE_VCOL
  base *= vC;
#endif
  vec3 n = normalize(gl_FrontFacing ? vN : -vN);
#ifdef USE_PLUME
  vec4 fe = texture2D(featherMap, vUv2, -0.4);
  // (coverage from the outline, sharpened to about a pixel, so that no edge crawls as the head moves)
  al = clamp((fe.a - 0.45) / max(fwidth(fe.a), 0.03) + 0.5, 0.0, 1.0);
  if (al < 0.03) discard;
  base *= fe.r * 2.0;
  base = mix(base, uMargin, fe.g * uMarginK);
  base *= 1.0 - fe.b * uBar;
  n = normalize(vN);   // (a feather is lit as the body under it, from either side)
  if (!gl_FrontFacing) base *= uUnder;   // (a long one's underside duller, a tail's)
#endif
#ifdef USE_NOR_MAP
  vec3 mapN = texture2D(norMap, vUv).xyz * 2.0 - 1.0;
  mapN.xy *= vec2(norStr, norStr * norY);
  n = perturbNormal(n, vP, vUv, normalize(mapN));
#endif

  float ao = 1.0;
  float ro = uRough;
  float met = uMetal;
#ifdef USE_ARM_MAP
  vec3 arm = texture2D(armMap, vUv).rgb;
  ao = mix(1.0, arm.r, aoStr);
  ro = clamp(uRough * arm.g, 0.04, 1.0);
  met = clamp(uMetal * arm.b, 0.0, 1.0);
#endif
#ifdef USE_ROUGH_MAP
  ro = clamp(uRough * texture2D(roughMap, vUv).g, 0.04, 1.0);
#endif
  vec3 v = toEye(vP);
  float nv = max(dot(n, v), 0.001);
  float on = lampS.w;
  vec3 Lkey = normalize(vec3(-0.35, -0.75, 0.56));
  float nl = max(dot(n, Lkey), 0.0);

  // Room ambient + directional window light (strictly matching desklamp.js:42-47 day/night balance!)
  vec3 room = mix(studyTint, lampK.w * roomTint * 0.58 + 0.42 * mix(vec3(1.0), studyTint, 0.72), on);
  vec3 diffLight = (0.30 + 0.70 * nl) * room;
  // Direct astronomical sunlight + desk candle + wall sconces + banker's lamp cone (early-out inactive lights!)
  if (baked()) diffLight = room * irrRel(vP, n) * (0.82 + 0.3 * nl) + irrNight(vP, n) + lampFill(vP, n);
  else {
    diffLight = diffLight * roomHigh(vP) + skyLight(vP, n) * 2.2 + floorBounce(n) + lampFill(vP, n);
    if (studyNight.x > 0.004) diffLight += sconceLight(vP, n);
    if (studyNight.y > 0.004) diffLight += shelfLight(vP, n);
  }
  if (sunDir.w > 0.004) diffLight += sunLight(vP, n);
  if (candlePos.w > 0.004) diffLight += deskCandleLight(vP, n);
  if (on > 0.5) {
    vec3 pw = vec3(vP.x, -vP.y, vP.z), lw = normalize(lampS.xyz - pw), l = vec3(lw.x, -lw.y, lw.z);
    float lnl = max(dot(n, l), 0.0);
    diffLight += lampTint * (lnl * lampAt(pw, lw) * 1.45 + 0.18 * max(0.0, dot(n, normalize(vec3(0.75, 0.20, -0.65)))));
  }

  // TRUE PBR energy conservation: metals have ZERO chalky diffuse and 100% colored specular reflection!
  vec3 c = base * diffLight * (1.0 - met) * ao;

#ifdef USE_PLUME
  // the silken gloss of plumage: a highlight drawn out across each feather's barbs (Kajiya-Kay)
  if (dot(vT, vT) > 1e-6) {
    vec3 T = normalize(vT - n * dot(vT, n));
    T = normalize(T + n * 0.24);
    float th = dot(T, normalize(Lkey + v));
    vec3 glint = pow(max(0.0, 1.0 - th * th), 16.0) * smoothstep(-0.1, 0.8, dot(n, Lkey)) * room;
    if (on > 0.5) {
      vec3 pw = vec3(vP.x, -vP.y, vP.z), lw = normalize(lampS.xyz - pw), l = vec3(lw.x, -lw.y, lw.z);
      float tl = dot(T, normalize(l + v));
      glint += lampTint * lampAt(pw, lw) * pow(max(0.0, 1.0 - tl * tl), 16.0) * smoothstep(-0.1, 0.8, dot(n, l)) * 1.3;
    }
    c += mix(vec3(1.0), base * 2.4, 0.6) * glint * uSilk;
  }
#endif

  // Subsurface scattering for beeswax candles (warm orange-amber glow near flame, zero metal bleed!)
  if (uSss > 0.01) {
    float wrap = max(0.0, (dot(n, Lkey) + 0.55) / 1.55);
    c += base * vec3(1.22, 0.66, 0.24) * uSss * (1.0 - met) * (0.20 * wrap + deskCandleLight(vP, -n) * 0.95) * ao;
  }

  // Velvet/anisotropic feather rim sheen for real avian plumage (soft downy edge glow!)
  if (uSheen > 0.01) {
    float rim = pow(1.0 - nv, 2.6);
    c += mix(base, vec3(0.96, 0.92, 0.84), 0.30) * uSheen * rim * (0.40 + 0.60 * nl) * room * ao;
  }

  // Full metallic & dielectric environment reflection + razor GGX key & lamp specular glints!
  vec3 f0 = mix(vec3(0.042), base, met);
  vec3 envRefl = polish(vP, n, f0, ro) * mix(1.0, 1.32, met) * ao;
  // (a thing held up to be looked at closely, a watch's metal: a broad soft light high on the left
  // mirrored in it, so that flat gold and silver are not left brown)
  if (uBox > 0.001) envRefl += f0 * uBox * (0.30 + 0.70 * smoothstep(0.30, 0.96, dot(reflect(-v, n), vec3(-0.42, 0.40, 0.81)))) * room * ao;
  // Key directional specular (matches desklamp.js crisp burnished highlights!)
  vec3 hKey = normalize(Lkey + v);
  float nh = max(dot(n, hKey), 0.0);
  float a2 = max(ro * ro, 0.025); a2 *= a2;
  float denom = nh * nh * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159 * denom * denom);
  vec3 Fk = f0 + (1.0 - f0) * pow(1.0 - max(dot(hKey, v), 0.0), 5.0);
  vec3 keySpec = Fk * min(D * 0.22 / max(nv, 0.25), 9.0) * nl * room * (0.75 + 0.65 * met) * ao;
  // Subtle dark-bronze ambient bounce inside shadow troughs of solid metal (just like desklamp.js:50)
  vec3 metBounce = met * base * (0.08 + 0.11 * nl) * room * ao;

  if (isGlass > 0.5) {
    c = base * al + envRefl * 0.85 + keySpec * 0.7;
    gl_FragColor = vec4(studyTone(c), clamp(al + length(envRefl) * 0.32, 0.0, 0.92));
    return;
  }

  c += envRefl + keySpec + metBounce;
  // (a candle lights the metal it stands in: with no diffuse of its own the stick stayed black under
  // its flame)
  if (uBox > 0.001 && candlePos.w > 0.004) c += f0 * met * deskCandleLight(vP, n) * 0.42 * ao;
  c = studyTone(c);
#ifdef USE_PLUME
  gl_FragColor = vec4(c, al);      // (alpha is the samples covered; the picture's own alpha is kept)
#else
  gl_FragColor = vec4(c * al, al);
#endif
}`;

let cachedFS = null;
const texCache = new Map();

function placeholderCanvas(isNormal) {
  const c = document.createElement('canvas');
  c.width = 2; c.height = 2;
  const x = c.getContext('2d');
  x.fillStyle = isNormal ? 'rgb(128,128,255)' : 'rgb(255,255,255)';
  x.fillRect(0, 0, 2, 2);
  return c;
}

// Loads a real scanned/photographic PBR map (diffuse, normal, ARM, rough, or RGBA cutout)
// synchronously returning a valid placeholder texture (zero null-sampler warnings or shader recompile)
// and swapping in the decoded ImageBitmap with glTF UV convention (flipY=false, straight alpha).
export function loadPbrTex(url, { repeat = false, normal = false, straight = false, onLoad = null } = {}) {
  const key = `${url}|${repeat ? 1 : 0}`;
  let entry = texCache.get(key);
  if (entry) {
    if (onLoad) {
      if (entry.done) onLoad(entry.tex);
      else entry.cbs.push(onLoad);
    }
    return entry.tex;
  }
  const tex = new THREE.Texture(placeholderCanvas(normal));
  tex.userData.solid = /\.jpe?g(\?|$)/.test(url);
  tex.flipY = false;
  tex.premultiplyAlpha = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  tex.keep = true;
  entry = { tex, done: false, cbs: onLoad ? [onLoad] : [] };
  texCache.set(key, entry);
  fetch(url, { cache: 'force-cache' })
    .then((r) => (r.ok ? r.blob() : null))
    // (straight: data in the colours beside an alpha, not to be multiplied by it)
    .then((b) => (b ? createImageBitmap(b, straight ? { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } : {}) : null))
    .then((bmp) => {
      if (!bmp) return;
      tex.image = bmp;
      letGo(tex);
      // (drawn already with the placeholder, its place on the card is 2 × 2 and cannot grow: let go,
      // to be made anew. Without this the picture, if late, never showed: the parrot stayed grey)
      tex.dispose();
      tex.needsUpdate = true;
      entry.done = true;
      for (const cb of entry.cbs) cb(tex);
      entry.cbs.length = 0;
    })
    .catch((err) => console.warn('loadPbrTex failed:', url, err));
  return tex;
}

// How much of the light on the desk at wp (world) is the lamp's, 0..1: what stands in the lamp's way takes that part of it and leaves
// the rest (the window's by day, the candles' and the chandelier's by night): the same sum the desk itself is lit by (book.js, the table)
export const lampShare = () => `${window.Lamp.GLSL}
${ROOM_GLSL}
float lampShare(vec3 wp) {
  if (lampS.w < 0.5) return 0.0;
  vec3 up = vec3(0.0, 0.0, 1.0), lu = vec3(0.299, 0.587, 0.114);
  float lamp = dot((1.0 - lampK.w) * lampTint * lampAt(vec3(wp.x, -wp.y, wp.z), up), lu);
  vec3 rest = lampRoom() * (baked() ? irrRel(wp, up) : vec3(1.0));
  if (baked()) rest += irrNight(wp, up) * 0.6;
  if (sunDir.w > 0.004) rest += sunLight(wp, up) * 0.55;
  if (candlePos.w > 0.004) rest += deskCandleLight(wp, up) * 0.75;
  return lamp / max(lamp + dot(rest, lu), 1e-3);
}`;

// Cut crystal: dishes of thick glass, fluted, about upright axes (cup: each point's place from its dish's axis, m, and up from its foot,
// 0..1). It shows what it mirrors, what it bends through it, most at its edge, where one looks along the glass; k: the lamp in it alight
export const cutGlass = (LU, flutes = 18) => new THREE.ShaderMaterial({
  uniforms: { opacity: { value: 1 }, k: { value: 0 }, ...LU },
  vertexShader: `attribute vec3 cup; varying vec3 vN, vP, vT, vQ;
    void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vQ = cup;
      vN = mat3(modelMatrix) * normal; vT = mat3(modelMatrix) * vec3(-cup.y, 0.0, cup.x); gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform float opacity, k; varying vec3 vN, vP, vT, vQ;
    ${window.Lamp.GLSL}
    ${ROOM_GLSL}
    void main() {
      vec3 v = toEye(vP), n = normalize(gl_FrontFacing ? vN : -vN);
      // (the flutes: each a shallow hollow, meeting its neighbours in an edge; none at the foot; one colour where they are finer than the picture)
      float a = atan(vQ.y, vQ.x) * ${flutes.toFixed(1)} / 6.2831853, f = fract(a) * 2.0 - 1.0, fine = 1.0 - smoothstep(0.25, 0.7, fwidth(vQ.x) + fwidth(vQ.y) > 0.0 ? length(fwidth(vQ.xy)) / max(length(vQ.xy), 1e-4) * ${(flutes / 6.2831853).toFixed(3)} : 1.0);
      n = normalize(n + normalize(vT) * f * 0.55 * fine * smoothstep(0.05, 0.3, vQ.z));
      float g = 1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), F = 0.045 + 0.955 * pow(g, 5.0), edge = smoothstep(0.3, 1.0, g);
      vec3 c = studyEnv(reflect(-v, n), 0.05) * F * 1.5 + studyEnv(refract(-v, n, 0.66), 0.1) * (0.10 + 0.5 * edge);
      // (alight: the bulb over it shines down into the glass, which carries the light to its rim and its cut edges)
      c += vec3(1.0, 0.70, 0.36) * k * (0.05 + 0.4 * edge + 0.18 * abs(f) * abs(f) * fine) * (0.35 + 0.65 * vQ.z);
      gl_FragColor = vec4(studyTone(c), clamp(0.05 + F + 0.42 * edge, 0.0, 0.85)) * opacity;
    }`,
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
});

export function makePbrMat(LU, tex, opts = {}) {
  if (!cachedFS) cachedFS = buildPbrFS();
  const defines = {};
  if (opts.norMap) defines.USE_NOR_MAP = 1;
  if (opts.armMap) defines.USE_ARM_MAP = 1;
  if (opts.roughMap) defines.USE_ROUGH_MAP = 1;
  if (opts.alphaMap) defines.USE_ALPHA_MAP = 1;
  if (opts.vcol) defines.USE_VCOL = 1;
  if (opts.plume) defines.USE_PLUME = 1;
  const solid = !!(opts.solid ?? tex?.userData.solid) && !opts.alphaMap && !opts.alphaCut && !opts.glass && !opts.plume && !opts.transparent && (opts.opacity ?? 1) >= .99;
  if (solid) defines.SOLID = 1;

  const m = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: tex },
      norMap: { value: opts.norMap || null },
      armMap: { value: opts.armMap || null },
      roughMap: { value: opts.roughMap || null },
      alphaMap: { value: opts.alphaMap || null },
      tint: { value: new THREE.Vector3(...(opts.tint || [1, 1, 1])) },
      uMetal: { value: opts.metal ?? 0 },
      uRough: { value: opts.rough ?? 0.45 },
      aoStr: { value: opts.aoStr ?? 0.85 },
      norStr: { value: opts.norStr ?? 1.0 },
      // (the maps' green up the picture, as OpenGL's and Poly Haven's: here v runs down it, so turned
      // over; else, as watch.js draws its own, along v)
      norY: { value: opts.norGL ? -1 : 1 },
      uSheen: { value: opts.sheen ?? 0 },
      uSss: { value: opts.sss ?? 0 },
      alphaCut: { value: opts.alphaCut ?? 0 },
      opacity: { value: opts.opacity ?? 1 },
      bias: { value: opts.bias ?? 0 },
      isGlass: { value: opts.glass ? 1 : 0 },
      uBox: { value: opts.box ?? 0 },
      featherMap: { value: opts.plume?.atlas || null },
      uMargin: { value: new THREE.Vector3(...(opts.plume?.margin || [0, 0, 0])) },
      uMarginK: { value: opts.plume?.marginK ?? 0 },
      uBar: { value: opts.plume?.bar ?? 0 },
      uSilk: { value: opts.plume?.silk ?? 0 },
      uUnder: { value: opts.plume?.under ?? 1 },
      premul: { value: opts.premul !== undefined ? (opts.premul ? 1 : 0) : (tex?.premultiplyAlpha ? 1 : 0) },
      ...LU,
    },
    defines,
    vertexShader: PBR_VS,
    fragmentShader: cachedFS,
    transparent: !opts.alphaCut && (!!opts.glass || (opts.opacity ?? 1) < 0.99 || !!opts.transparent),
    depthWrite: opts.depthWrite ?? !opts.glass,
    depthTest: true,
    side: opts.side ?? THREE.FrontSide,
    // (nothing clear in its picture: each pixel shaded once, for the nearest thing there; see litMat, book.js)
    blending: opts.glass ? THREE.NormalBlending : solid ? THREE.NoBlending : THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  if (opts.plume) {
    // (soft feather edges without sorting: coverage by alpha, over what is drawn, its alpha kept)
    m.side = THREE.DoubleSide;
    m.transparent = false;
    m.alphaToCoverage = true;
    m.blendSrc = THREE.OneFactor;
    m.blendDst = THREE.ZeroFactor;
    m.blendSrcAlpha = THREE.ZeroFactor;
    m.blendDstAlpha = THREE.OneFactor;
  }
  return m;
}
