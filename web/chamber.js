// The study itself, about the desk. Its walls in three, as a Victorian room's were: walnut panelling
// to the chair rail, a quiet field of olive paper with a sprig a tone lighter, a stone-coloured frieze
// above; in the wall before the desk a great window of one pane (outdoor.js), the one bright and
// distant thing, framed in walnut; on either side of it a Habsburg portrait under a gilt crest
// (crest.js) and a candle sconce, lit at dusk; a small portrait on an easel on the desk, a fern on the
// sill; a large painting on the left wall (the world map in its place only when switched on:
// localStorage studyMap = '1', worldmap.js). The bookcase stands against the wall to the right
// (shelf.js).
//
// (The rules it is made by: proportion and structure before ornament, and no ornament that is not
// useful or beautiful (Wharton & Codman, The Decoration of Houses, 1897; Morris, The Beauty of Life,
// 1880); few colours, the large masses broken tones and the strong ones small, a pattern on a dark
// ground only a tone lighter, things from nature drawn conventionally (Owen Jones, The Grammar of
// Ornament, 1856, propositions 13, 16, 22, 34).)
//
// Made in mm: X across (0 the middle of the book as one reads), Y away from the reader toward the
// window, Z up off the desk; set in the scene's world S px to a mm.
import * as THREE from './vendor/three.module.js';
import { ROOM_GLSL } from './room.js?v=1798106019';
import { pbrCanvas, pbrHas, pbrTextures } from './pbr.js?v=1798106019';
import { forever } from './letgo.js?v=1798106019';
import { roseFace, coveRelief } from './mounts.js?v=1798106019';
import { furnish } from './furnish.js?v=1798106019';
import { GRILLE, grilleImage, grilleMaterial, grilleDepth, grilleTexture } from './ironwork.js?v=1798106019';
import { makeOutdoor, crown } from './outdoor.js?v=1798106019';
import { Quads, moulding, profile, round, ogee, hump, bead, hollowed, plankOf, clamp, plainer, normalsOf } from './geom.js?v=1798106019';
import { along, windowLight } from './daytime.js?v=1798106019';
import { loadGLB } from './glb.js?v=1798106019';
import { makeCrest } from './crest.js?v=1798106019';
import { hasBinding, band as bindBand, rosette, bindingFrame } from './binding.js?v=1798106019';
import { makeFlame, flicker } from './flame.js?v=1798106019';
import { hasFrame, frameReady, frameGeo, railMm, FRAME_TEX, FRAME_NOR } from './frame.js';
import { makePbrMat, loadPbrTex } from './pbr_mat.js?v=1798106019';

// the paintings on its walls (web/assets/paintings, tools/study_assets); without them, its own
let gallery = null;
async function loadGallery() {
  try {
    const r = await fetch('assets/paintings/paintings.json', { cache: 'no-cache' });
    if (!r.ok) return null;
    const got = {};
    await Promise.all(Object.keys(await r.json()).map(async (k) => {
      const f = await fetch(`assets/paintings/${k}.jpg`);
      if (f.ok) got[k] = await createImageBitmap(await f.blob());
    }));
    gallery = got;
  } catch (e) { console.warn('paintings', e); }
  return gallery;
}
// (hung, they are on the card as textures of their own: the pictures let go of, their sizes kept)
export function galleryLetGo() { for (const k in gallery || {}) { const b = gallery[k]; if (b.close) { gallery[k] = { width: b.width, height: b.height }; b.close(); } } }
export const galleryReady = /[?&]face=/.test(location.search) ? Promise.resolve([]) : Promise.all([loadGallery(), frameReady]);   // (the pages' photographer, faces.py, has no study)

// The world map on the left wall: off unless asked for (localStorage studyMap = '1'). It is to become a
// plug-in of its own (ISSUE-08); until then a park landscape hangs there.
export const MAP_ON = (() => { try { return localStorage.getItem('studyMap') === '1'; } catch { return false; } })();

// a candle: radius r0 at its foot (h0) to r1 under its rim (h1), mm; its rim uneven, the pool sunk
// inside it, and runs of wax down its side from the lowest points of the rim, fattening to a drop
function waxTaper(r0, r1, h0, h1, seed) {
  const SEG = 44, rows = [];
  const runs = [[seed + 0.3, 40, 1.3], [seed + 2.5, 22, 1.1], [seed + 4.4, 56, 1.0]];   // (angle, length, standing out)
  const rim = (a) => h1 - 1.0 + 0.6 * Math.sin(a * 2 + seed * 3) + 0.2 * Math.sin(a * 5 + seed) - runs.reduce((s, [b]) => s + 0.9 * Math.exp(-((Math.atan2(Math.sin(a - b), Math.cos(a - b)) / 0.22) ** 2)), 0);
  const out = (a, z, top) => runs.reduce((s, [b, len, k]) => {
    const d = Math.atan2(Math.sin(a - b), Math.cos(a - b)), down = top - z;
    if (down < -0.5 || down > len + 4) return s;
    const drop = Math.exp(-(((down - len) / 2.6) ** 2)), along = down <= len ? 0.45 + 0.55 * down / len : 0;
    return s + k * Math.exp(-((d / (0.24 + 0.1 * drop)) ** 2)) * Math.max(along, drop * 1.35);
  }, 0);
  const ZS = 56;
  for (let j = 0; j <= ZS; j++) rows.push((a) => { const top = rim(a), z = h0 + (top - h0) * (1 - (1 - j / ZS) ** 1.5), r = r0 + (r1 - r0) * (z - h0) / (h1 - h0) + out(a, z, top); return [r, z, 1 - (z - h0) / (h1 - h0)]; });
  // (over the rim, rounded, and down into the pool)
  for (const [f, dz, v] of [[0.97, 0.9, 0.004], [0.86, 0.9, 0], [0.74, -0.8, 0], [0.5, -2.6, 0.01], [0, -3, 0.02]]) rows.push((a) => [(r1 + out(a, rim(a), rim(a)) * 0.5) * f, rim(a) + dz, v]);
  const P = [], U = [], I = [];
  rows.forEach((row) => { for (let i = 0; i <= SEG; i++) { const a = i / SEG * Math.PI * 2, [r, z, v] = row(a); P.push(Math.cos(a) * r, Math.sin(a) * r, z); U.push(i / SEG, v); } });
  const N = SEG + 1;
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < SEG; i++) { const a = j * N + i, b = a + 1, c = a + N + 1, d = a + N; I.push(a, b, c, a, c, d); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  geo.setIndex(I);
  geo.computeVertexNormals();
  // (where the wall closes on itself the two edges are one: each had a normal of its own half, a line down the candle)
  const n = geo.attributes.normal, v = new THREE.Vector3(), w = new THREE.Vector3();
  for (let j = 0; j < rows.length; j++) {
    const a = j * N, b = a + SEG;
    v.fromBufferAttribute(n, a).add(w.fromBufferAttribute(n, b)).normalize();
    n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z);
  }
  return geo;
}

export const ROSE = [0, -1750];                          // (the ceiling's rose, X, Y)
export const ROOM = {
  wall: 1300,                                   // the window wall, Y
  left: -1420,                                  // the wall to the left, X (full wall for the historical world map)
  floor: -750, ceil: 1920,
  desk: { x0: -920, x1: 920, y0: -520, y1: 480 },
  win: { x0: -690, x1: 690, z0: -728, z1: 1740, spring: 1050 },  // a French window down to the floor under a round arch, its crown just below the cornice
  deep: 185,                                    // the window's reveal
  balcony: { deep: 1300, half: 1591 },          // before it: how far out, how wide to either side; the view out of the window from FAR beyond the pane (post.js)
  hearth: 420,                                  // center Y of the left-wall world map
  map: { y0: -480, y1: 1180, z0: 170, z1: 1170 },
  sconces: [-796, 796],                         // wall candle sconces flanking the window (§7.5)
};

// ------------------------------------------------------------------ surfaces of the room
// walls, floor, curtains: their picture lit by the room (its own soft light, from front-above-left),
// by what comes in at the window, by the lamp when lit and by the fire
const VS = `
attribute vec3 flatN;                              // (joinery: the way its wall faces)
varying vec2 vUv; varying vec3 vN, vP, vF;
void main() {
  vUv = uv;
  vF = mat3(modelMatrix) * flatN;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FS = (lampGLSL) => `
#define FLATS
uniform float painted;
uniform sampler2D map; uniform float opacity, amb, velvet, gloss, rough, unit, expo, glowing, winK, cut, lacquer;
uniform vec3 tint, winAt, winLight, fireAt, fireLight;
varying vec2 vUv; varying vec3 vN, vP, vF;
${lampGLSL}
${ROOM_GLSL}
#ifdef RELIEF
// ornament in plaster (mounts.js, coveRelief): a picture of it of one half of a period, turned over for the other; r, g its relief, b the
// lights and darks of its photograph. How much more or less than the plain cove a point of it has, turned as it is, of the light that is
// in the air before it, by day and by night
uniform sampler2D relief;
float moulded(vec3 n) {
  float over = mod(floor(vUv.x), 2.0);
  vec3 q = texture2D(relief, vUv).xyz; vec2 h = (q.xy * 2.0 - 1.0) * vec2(1.0 - 2.0 * over, -1.0);
  vec3 px = dFdx(vP), py = dFdy(vP), a = cross(py, n), b = cross(n, px); vec2 ux = dFdx(vUv), uy = dFdy(vUv);
  vec3 T = a * ux.x + b * uy.x, B = a * ux.y + b * uy.y;
  vec3 m = normalize(normalize(T) * h.x + normalize(B) * h.y + n * sqrt(max(0.05, 1.0 - dot(h, h))));
  float r = 1.0;
  if (baked()) {
    vec3 at = irrAt(offCove(irrMm(vP)), n);
    vec4 day = texture(irrT5, at) * irrMix.x + texture(irrT1, at) * irrMix.z * envSky.g, night = texture(irrT3, at) * studyNight.x + texture(irrT4, at) * studyNight.y;
    vec4 l = mix(day / max(day.x, 1e-5), night / max(night.x, 1e-5), min(1.0, studyNight.x));
    r = irrEval(l, m) / max(irrEval(l, n), 0.05);
  }
  return mix(1.0, clamp(r, 0.4, 1.7) * (0.38 + q.z), 0.78);   // (many coats of paint on it)
}
#endif
void main() {
  vec4 c = texture2D(map, vUv);
#ifndef SOLID
  if (c.a < cut || (painted > 0.5 && irrFlOn > 0.5 && baked())) discard;   // (a painted shadow, where the traced one is there)
#endif
  vec3 own = c.rgb;
  vec3 n = normalize(gl_FrontFacing ? vN : -vN);
  vec3 key = normalize(vec3(-0.35, -0.75, 0.56));
  float s = clamp(1.0 - max(0.0, 1.0 - dot(n, key) / key.z) * amb, 0.35, 1.12);
  vec3 w = (winAt - vP) / unit;
  float d = length(w), face = clamp(dot(n, w / d) * 0.72 + 0.28, 0.0, 1.0);
  vec3 day = winLight * face / (1.0 + d * d * 0.75);
  bool bk = baked();
  vec3 rel = bk ? irrRel(vP, n) : vec3(s);
#ifdef RELIEF
  float carved = moulded(n);
#endif
  vec3 light = studyTint * rel;
  if (lampS.w > 0.5) {
    vec3 q = vec3(vP.x, -vP.y, vP.z);
    light = max(lampLight(q, vec3(n.x, -n.y, n.z), 1.0) + lampRoom() * (rel - 1.0), vec3(0.0));
  }
  // (what stands out of joinery: lighter where it turns to the light, darker where it turns away)
  if (lacquer > 0.5 && dot(vF, vF) > 0.0) light *= clamp(1.0 + (bk && irrFlOn > 0.5 ? 0.3 : 0.62) * dot(n - normalize(vF), key), 0.5, 1.4);
  // (the window's own light by day replaces some of the even fill; winK: how much of it falls here)
  if (bk) light += irrNight(vP, n) + lampFill(vP, n);
  else {
    light *= 1.0 - 0.1 * min(1.0, envSky.g) * (1.0 - roomOff);
    light += skyLight(vP, n) * 2.6 * winK + floorBounce(n) + lampFill(vP, n) + sconceLight(vP, n) + shelfLight(vP, n) * 0.65;
  }
  light += sunLight(vP, n) * (0.4 + 0.6 * winK);      // (direct astronomical sunlight patch through window, §7.5)
  light += deskCandleLight(vP, n);                    // (movable desk candle breathing glow, §7.5)
  vec3 fw = (fireAt - vP) / unit;
  float fd = length(fw), ff = clamp(dot(n, fw / fd) * 0.65 + 0.35, 0.0, 1.0);
  light += fireLight * ff / (1.0 + fd * fd * 3.0);
  // (held to 1.65 by its brightest channel: channel by channel, the wall about a candle turned from gold to a greenish white)
#ifdef RELIEF
  light *= carved;
#endif
  c.rgb *= light * min(1.0, 1.65 / max(max(light.r, light.g), max(light.b, 1e-3))) * tint * (bk ? 1.0 : roomCornerAO(vP) * roomHigh(vP));
  vec3 v = toEye(vP);
  if (velvet > 0.5) {
    // (velvet: its pile catching the light at a glance, most where the window's falls along it)
    float rim = pow(1.0 - abs(dot(n, v)), 2.4);
    c.rgb += own * rim * (studyTint * 0.55 + day * 1.5 + fireLight * 0.4) * 1.5;
  }
  if (gloss > 0.0) {
    vec3 F, add_ = lacquer > 0.5 ? polish(vP, n, vec3(0.045), rough) : sheen(vP, n, vec3(0.045), rough, F);
    c.rgb += min(add_ * (bk ? gloss * niche(irrMm(vP)) : gloss), vec3(1.0)) * c.a;   // (in the window's reveal little of the room is mirrored)
  }
  c.rgb = mix(c.rgb * expo, c.rgb, glowing);
  gl_FragColor = vec4(studyTone(c.rgb) * c.a, c.a) * opacity;
}`;
// glass of the window: the room faintly in it, the lamp's bulb mirrored in it at night
// what stands on the balcony, in the open shade of the house (the sun is behind it, on the garden): the sky's light, more on what
// looks up; at dusk warmer and less; by night what comes out at the window and a little of the moon's
// (nor, arm: a thing of several stuffs with its relief, and how rough and how much metal each point is)
const openMaterial = (tex, { cut = 0, tint = [1, 1, 1], gloss = 0, nor = null, arm = null } = {}) => new THREE.ShaderMaterial({
  defines: nor ? { RELIEF: 1 } : {},
  uniforms: { ...(nor ? { nor: { value: nor }, arm: { value: arm } } : {}), map: { value: tex }, phase: { value: 1 }, cut: { value: cut }, tint: { value: new THREE.Vector3(...tint) }, gloss: { value: gloss } }, side: THREE.DoubleSide,
  vertexShader: 'varying vec2 vU; varying vec3 vN, vE; void main() { vU = uv; vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.0); vE = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `uniform sampler2D map; uniform float phase, cut, gloss; uniform vec3 tint; varying vec2 vU; varying vec3 vN, vE;
    #ifdef RELIEF
    uniform sampler2D nor, arm;
    #endif
    void main() {
      vec4 t = texture2D(map, vU); if (t.a < cut) discard;
      vec3 n = normalize(vN), e = normalize(vE); if (dot(n, e) < 0.0) n = -n;
      #ifdef RELIEF
      vec3 px = dFdx(vE), py = dFdy(vE), a = cross(py, n), b = cross(n, px); vec2 ux = dFdx(vU), uy = dFdy(vU);
      vec3 T = a * ux.x + b * uy.x, B = a * ux.y + b * uy.y; float s = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
      vec3 h = texture2D(nor, vU).xyz * 2.0 - 1.0; n = normalize(-T * s * h.x + B * s * h.y + n * h.z);
      vec3 stuff = texture2D(arm, vU).rgb;
      #endif
      vec3 c = pow(t.rgb, vec3(1.0)) * tint;
      float up = 0.5 + 0.5 * n.z, out_ = 0.5 + 0.5 * n.y;
      vec3 day = vec3(0.86, 0.9, 0.96) * (0.42 + 0.5 * up + 0.14 * out_);
      vec3 dusk = vec3(0.62, 0.46, 0.42) * (0.4 + 0.5 * up + 0.2 * out_);
      vec3 night = vec3(0.1, 0.13, 0.2) * (0.5 + 0.5 * up) + vec3(0.42, 0.27, 0.14) * (0.25 + 0.75 * (1.0 - out_)) * 0.7;
      vec3 l = phase > 0.5 ? mix(dusk, day, phase * 2.0 - 1.0) : mix(night, dusk, phase * 2.0);
      float sheen = gloss * pow(1.0 - max(dot(n, e), 0.0), 3.0);
      #ifdef RELIEF
      // (the sky mirrored in it: bright above, the garden dark below, the edge between them the softer the rougher it is)
      vec3 r = reflect(-e, n); float w = 0.08 + stuff.g * 0.9, sky = smoothstep(-w, w, r.z + 0.04);
      vec3 f0 = mix(vec3(0.045), c * 1.3, stuff.b), F = f0 + (1.0 - f0) * pow(1.0 - max(dot(n, e), 0.0), 5.0) * (1.0 - stuff.g * 0.8);
      vec3 all_ = l / max(0.42 + 0.5 * up, 0.3);
      gl_FragColor = vec4(c * l * stuff.r * (1.0 - stuff.b * 0.85) + F * mix(all_ * 0.14, all_ * 1.15, sky) * stuff.r, 1.0);
      return;
      #endif
      gl_FragColor = vec4(c * l + l * sheen * 0.5, 1.0);
    }`,
});
const GLASS_FS = (lampGLSL) => `
uniform float opacity, unit, dayK;
varying vec2 vUv; varying vec3 vN, vP;
${lampGLSL}
uniform vec3 camPos;
void main() {
  vec3 d = normalize(vP - camPos);
  vec3 r = vec3(d.x, -d.y, d.z);
  vec3 add_ = vec3(0.0);
  float a = 0.0;
  // (broad soft gleams across the panes)
  float s = smoothstep(0.1, 0.0, abs(fract(vUv.x * 1.3 + vUv.y * 0.62) - 0.5) - 0.08);
  float s2 = smoothstep(0.05, 0.0, abs(fract(vUv.x * 1.3 + vUv.y * 0.62) - 0.66) - 0.015);
  add_ += vec3(0.9, 0.95, 1.0) * (s * 0.025 + s2 * 0.03) * (0.4 + 0.6 * dayK);
  if (lampS.w > 0.5) {
    vec3 bulb = vec3(lampS.x, -lampS.y, lampS.z);
    vec3 l = bulb - vP;
    float t = dot(l, r), d2 = max(dot(l, l) - t * t, 0.0) / (unit * unit);
    // (only where the glass looks into the shade's mouth: from behind it there is no bulb to see,
    // and a bare ball of light hung out in the garden)
    float into = smoothstep(0.0, 0.45, dot(normalize(vec3(-l.x, l.y, -l.z)), lampD));
    add_ += lampTint * (exp(-d2 / 0.0007) * 0.7 + exp(-d2 / 0.012) * 0.07) * step(0.0, t) * (1.0 - 0.92 * dayK) * into;
  }
  gl_FragColor = vec4(add_, 0.0) * opacity;
}`;
const VS_UV = `
varying vec2 vUv; varying vec3 vN, vP;
void main() { vUv = uv; vN = vec3(0.0); vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

// ------------------------------------------------------------------ painted things
// the field of the wall: olive paper, a flower of four petals and four small leaves set on a diamond
// ground a tone lighter, drawn as a pattern draws a plant, so faint that from across the room it is one
// colour (a picture hung on it stands against that)
function wallpaperCanvas(canvas, grain) {
  const tw = 96, th = 128, [c, x] = canvas(tw, th, 3);
  x.fillStyle = 'rgb(98,99,78)'; x.fillRect(0, 0, tw, th);
  const tint = (a) => `rgba(196,196,150,${a})`;
  const petal = (px, py, a, l, w) => { x.save(); x.translate(px, py); x.rotate(a); x.beginPath(); x.moveTo(1.5, 0); x.bezierCurveTo(l * .3, -w, l * .85, -w * .85, l, 0); x.bezierCurveTo(l * .85, w * .85, l * .3, w, 1.5, 0); x.fill(); x.restore(); };
  const flower = (cx, cy) => {
    x.fillStyle = tint(.12); for (let k = 0; k < 4; k++) petal(cx, cy, k * Math.PI / 2, 13, 6.4);
    x.fillStyle = tint(.085); for (let k = 0; k < 4; k++) petal(cx, cy, Math.PI / 4 + k * Math.PI / 2, 19, 3.4);
    x.fillStyle = 'rgba(40,40,26,.16)'; x.beginPath(); x.arc(cx, cy, 2.6, 0, 7); x.fill();
    x.fillStyle = tint(.18); x.beginPath(); x.arc(cx, cy, 1.1, 0, 7); x.fill();
  };
  for (const [cx, cy] of [[tw / 2, th / 2], [0, 0], [tw, 0], [0, th], [tw, th]]) flower(cx, cy);
  x.strokeStyle = tint(.05); x.lineWidth = .8;
  for (const [a, b] of [[[0, th / 2], [tw / 2, 0]], [[tw / 2, 0], [tw, th / 2]], [[tw, th / 2], [tw / 2, th]], [[tw / 2, th], [0, th / 2]]]) { x.beginPath(); x.moveTo(...a); x.lineTo(...b); x.stroke(); }
  x.fillStyle = tint(.1); for (const [px, py] of [[tw / 2, 0], [tw / 2, th], [0, th / 2], [tw, th / 2]]) { x.beginPath(); x.arc(px, py, 2.1, 0, 7); x.fill(); }
  grain(x, tw, th, 9);
  return c;
}
// a Persian carpet: a deep red field with its medallion, borders of blue and ivory knots
function rugCanvas(canvas, grain, rng) {
  const w = 480, h = 360, [c, x] = canvas(w, h, 2), r = rng(515);
  const red = 'rgb(92,40,34)', navy = 'rgb(34,42,56)', ivory = 'rgb(150,136,110)', gold_ = 'rgb(128,106,70)';
  x.fillStyle = red; x.fillRect(0, 0, w, h);
  const band = (i, t, col) => { x.strokeStyle = col; x.lineWidth = t; x.strokeRect(i + t / 2, i + t / 2, w - 2 * i - t, h - 2 * i - t); };
  band(0, 6, ivory); band(6, 26, navy); band(32, 4, gold_); band(36, 10, ivory); band(46, 3, navy);
  for (let i = 0; i < 160; i++) {
    const t = i / 160, per = 2 * (w - 38 + h - 38);
    let d = t * per, px, py;
    if (d < w - 38) { px = 19 + d; py = 19; } else if ((d -= w - 38) < h - 38) { px = w - 19; py = 19 + d; } else if ((d -= h - 38) < w - 38) { px = w - 19 - d; py = h - 19; } else { d -= w - 38; px = 19; py = h - 19 - d; }
    x.fillStyle = i % 2 ? gold_ : ivory; x.save(); x.translate(px, py); x.rotate(Math.PI / 4); x.fillRect(-4, -4, 8, 8); x.restore();
    x.fillStyle = red; x.beginPath(); x.arc(px, py, 2, 0, 7); x.fill();
  }
  const medallion = (cx, cy, rx, ry, cols) => cols.forEach((col, i) => { const k = 1 - i * .2; x.fillStyle = col; x.beginPath(); for (let a = 0; a <= 32; a++) { const t = a / 32 * Math.PI * 2, q = 1 + .12 * Math.cos(t * 8); const px = cx + Math.cos(t) * rx * k * q, py = cy + Math.sin(t) * ry * k * q; a ? x.lineTo(px, py) : x.moveTo(px, py); } x.closePath(); x.fill(); });
  medallion(w / 2, h / 2, 96, 72, [navy, ivory, red, gold_, navy]);
  for (const [cx, cy] of [[70, 70], [w - 70, 70], [70, h - 70], [w - 70, h - 70]]) medallion(cx, cy, 30, 24, [navy, ivory, red]);
  for (let i = 0; i < 230; i++) {
    const px = 56 + r() * (w - 112), py = 56 + r() * (h - 112);
    if (((px - w / 2) / 110) ** 2 + ((py - h / 2) / 86) ** 2 < 1) continue;
    x.fillStyle = [navy, ivory, gold_, 'rgb(70,90,60)'][r() * 4 | 0];
    x.save(); x.translate(px, py); x.rotate(Math.PI / 4); x.fillRect(-2.2, -2.2, 4.4, 4.4); x.restore();
  }
  for (let i = 0; i < 9000; i++) { x.fillStyle = r() < .5 ? 'rgba(255,230,200,.07)' : 'rgba(0,0,0,.1)'; x.fillRect(r() * w, r() * h, 1.5, .8); }
  grain(x, w, h, 22);
  return c;
}
// an old oil painting (placeholders till there are pictures chosen): 'park' a river valley at
// evening, 'peaks' a mountain lake, 'sea' a ship on a running sea
function paintingCanvas(canvas, grain, rng, kind, w, h) {
  const k = 1.6, [c, x] = canvas(w, h, k), r = rng(kind.charCodeAt(0) * 131 + kind.length);
  const dab = (px, py, rx, ry, col, a = 1, rot = 0) => { x.globalAlpha = a; x.fillStyle = col; x.beginPath(); x.ellipse(px, py, rx, ry, rot, 0, 7); x.fill(); x.globalAlpha = 1; };
  const sky = (stops) => { const g = x.createLinearGradient(0, 0, 0, h * .7); stops.forEach(([t, col]) => g.addColorStop(t, col)); x.fillStyle = g; x.fillRect(0, 0, w, h); };
  const clouds = (cols, n, y0, y1) => { for (let i = 0; i < n; i++) { const cx = r() * w, cy = y0 + r() * (y1 - y0), s = 8 + r() * 26; for (let j = 0; j < 14; j++) dab(cx + (r() - .5) * s * 3, cy + (r() - .5) * s * .8, s * (.5 + r() * .7), s * (.18 + r() * .22), cols[r() * cols.length | 0], .12 + r() * .2); } };
  const range = (base, amp, col, seed, rough = 1) => { const q = rng(seed); x.fillStyle = col; x.beginPath(); x.moveTo(0, h); let y = base; const pts = []; for (let i = 0; i <= 24; i++) { const peak = Math.sin(i * .5 + seed) * amp * .55; y = base + peak + (q() - .5) * amp * rough; pts.push([i / 24 * w, y]); } x.lineTo(0, pts[0][1]); pts.forEach(([px, py], i) => { const [nx, ny] = pts[i + 1] || [w, py]; x.lineTo(px, py); x.quadraticCurveTo((px + nx) / 2 + (q() - .5) * 8, (py + ny) / 2 - q() * amp * .15, nx, ny); }); x.lineTo(w, h); x.closePath(); x.fill(); };
  const strokes = (y0, y1, cols, n, len = 16, th = 1.6) => { for (let i = 0; i < n; i++) dab(r() * w, y0 + r() * (y1 - y0), len * (.4 + r()), th * (.5 + r() * .8), cols[r() * cols.length | 0], .2 + r() * .45); };
  const tree = (bx, by, s, pal) => {
    x.strokeStyle = 'rgb(44,30,18)'; x.lineCap = 'round'; x.lineWidth = s * .09; x.beginPath(); x.moveTo(bx, by); x.quadraticCurveTo(bx - s * .05, by - s * .45, bx + s * .06, by - s * .72); x.stroke();
    x.lineWidth = s * .035; for (const [dx, dy] of [[-.32, -.7], [.34, -.62], [.02, -1.0]]) { x.beginPath(); x.moveTo(bx, by - s * .45); x.quadraticCurveTo(bx + dx * s * .4, by + dy * s * .8, bx + dx * s, by + dy * s); x.stroke(); }
    for (const [dx, dy, rx, ry] of [[-.28, -.66, .3, .2], [.3, -.62, .3, .21], [0, -.88, .38, .24], [-.1, -.55, .24, .16], [.14, -1.03, .24, .17]]) crown({ x, ppm: 1, at: (mx, mz) => [mx, -mz] }, bx + dx * s, -(by + dy * s), rx * s, ry * s, pal, r, { clumps: 22, leaf: s * .018 });
  };
  const gold_ = [[40, 40, 22], [96, 84, 40], [186, 150, 74]];
  if (kind === 'park') {
    sky([[0, 'rgb(86,104,128)'], [.45, 'rgb(164,152,132)'], [.75, 'rgb(236,196,128)'], [1, 'rgb(240,206,140)']]);
    clouds(['rgb(242,214,170)', 'rgb(190,158,140)', 'rgb(120,116,128)', 'rgb(252,232,196)'], 24, 0, h * .42);
    dab(w * .56, h * .43, w * .2, h * .14, 'rgb(255,232,178)', .45); dab(w * .56, h * .45, w * .05, h * .035, 'rgb(255,244,212)', .9);
    range(h * .47, h * .08, 'rgb(120,116,120)', 3); range(h * .53, h * .07, 'rgb(104,96,78)', 8);
    x.fillStyle = 'rgb(92,86,50)'; x.fillRect(0, h * .57, w, h * .43);
    strokes(h * .57, h * .72, ['rgb(142,124,64)', 'rgb(112,102,52)', 'rgb(170,146,80)', 'rgb(74,70,40)'], 500, 9, 1.4);
    // (the river winding down to the foreground, the sky in it)
    x.beginPath(); x.moveTo(w * .54, h * .555); x.bezierCurveTo(w * .5, h * .62, w * .72, h * .66, w * .56, h * .72); x.bezierCurveTo(w * .42, h * .78, w * .3, h * .86, w * .36, h);
    x.lineTo(w * .78, h); x.bezierCurveTo(w * .6, h * .86, w * .62, h * .78, w * .72, h * .73); x.bezierCurveTo(w * .86, h * .66, w * .56, h * .61, w * .57, h * .555); x.closePath();
    const g = x.createLinearGradient(0, h * .55, 0, h); g.addColorStop(0, 'rgb(240,210,148)'); g.addColorStop(.5, 'rgb(150,146,126)'); g.addColorStop(1, 'rgb(62,70,66)'); x.fillStyle = g; x.fill();
    x.save(); x.clip(); strokes(h * .56, h, ['rgb(255,236,190)', 'rgb(110,118,110)', 'rgb(56,60,52)'], 260, 12, .8); x.restore();
    x.fillStyle = 'rgb(52,48,28)'; x.beginPath(); x.moveTo(0, h * .74); x.quadraticCurveTo(w * .2, h * .72, w * .36, h); x.lineTo(0, h); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(w, h * .7); x.quadraticCurveTo(w * .82, h * .76, w * .76, h); x.lineTo(w, h); x.closePath(); x.fill();
    strokes(h * .8, h, ['rgb(88,76,36)', 'rgb(40,36,20)', 'rgb(126,98,44)'], 340, 6, 1.5);
    tree(w * .14, h * .83, h * .62, [[22, 24, 12], [56, 54, 24], [128, 108, 46]]);
    tree(w * .91, h * .79, h * .46, [[24, 26, 14], [60, 58, 26], [140, 116, 50]]);
    for (let i = 0; i < 5; i++) tree(w * (.26 + r() * .5), h * (.6 + r() * .03), h * (.07 + r() * .05), gold_);
    // (a church far off, cattle by the water)
    x.fillStyle = 'rgb(96,82,70)'; x.fillRect(w * .39, h * .515, 6, h * .035); x.beginPath(); x.moveTo(w * .39 - 1, h * .516); x.lineTo(w * .39 + 3, h * .48); x.lineTo(w * .39 + 7, h * .516); x.fill();
    for (const [cx, cy, s] of [[.3, .86, 1], [.25, .885, .8], [.66, .69, .55]]) { x.fillStyle = 'rgb(88,52,32)'; x.beginPath(); x.ellipse(w * cx, h * cy, 11 * s, 6 * s, 0, 0, 7); x.fill(); x.beginPath(); x.ellipse(w * cx + 11 * s, h * cy - 3 * s, 4 * s, 3.4 * s, 0, 0, 7); x.fill(); x.fillRect(w * cx - 7 * s, h * cy + 3 * s, 2 * s, 8 * s); x.fillRect(w * cx + 5 * s, h * cy + 3 * s, 2 * s, 8 * s); dab(w * cx - 2 * s, h * cy - 1, 6 * s, 3 * s, 'rgb(214,196,160)', .8); }
  } else if (kind === 'peaks') {
    sky([[0, 'rgb(62,88,124)'], [.5, 'rgb(128,150,170)'], [1, 'rgb(222,206,178)']]);
    clouds(['rgb(238,230,214)', 'rgb(160,166,180)', 'rgb(250,240,220)'], 18, h * .02, h * .36);
    range(h * .38, h * .22, 'rgb(122,130,148)', 5, 1.3);
    for (let i = 0; i < 90; i++) dab(r() * w, h * (.26 + r() * .18), 2 + r() * 7, 1 + r() * 4, 'rgb(238,236,232)', .5 + r() * .4, .5);
    range(h * .5, h * .14, 'rgb(78,84,86)', 12, 1.2); range(h * .575, h * .07, 'rgb(46,60,46)', 19);
    const g = x.createLinearGradient(0, h * .6, 0, h * .82); g.addColorStop(0, 'rgb(94,112,122)'); g.addColorStop(.5, 'rgb(166,170,164)'); g.addColorStop(1, 'rgb(56,72,74)'); x.fillStyle = g; x.fillRect(0, h * .61, w, h * .39);
    strokes(h * .62, h * .83, ['rgb(222,214,192)', 'rgb(96,110,118)', 'rgb(46,60,56)'], 300, 14, .9);
    x.fillStyle = 'rgb(56,50,30)'; x.beginPath(); x.moveTo(0, h * .8); x.bezierCurveTo(w * .3, h * .76, w * .5, h * .9, w, h * .82); x.lineTo(w, h); x.lineTo(0, h); x.closePath(); x.fill();
    strokes(h * .83, h, ['rgb(112,96,48)', 'rgb(44,40,22)', 'rgb(146,102,46)', 'rgb(64,70,34)'], 420, 5, 1.6);
    for (let i = 0; i < 34; i++) { const px = (i < 20 ? r() * w * .32 : w * (.78 + r() * .22)), py = h * (.82 + r() * .12), s = h * (.1 + r() * .17); x.fillStyle = 'rgb(20,32,22)'; for (let j = 0; j < 9; j++) { const t = j / 9; x.beginPath(); x.moveTo(px - s * .22 * (1 - t), py - s * t); x.lineTo(px, py - s * (t + .22)); x.lineTo(px + s * .22 * (1 - t), py - s * t); x.fill(); } }
    for (let i = 0; i < 60; i++) dab(w * (.42 + r() * .14), h * (.865 + r() * .05), 2 + r() * 5, 1.5 + r() * 3, ['rgb(122,110,96)', 'rgb(170,158,136)', 'rgb(84,74,62)'][r() * 3 | 0], .9);
  } else {
    sky([[0, 'rgb(66,80,100)'], [.55, 'rgb(140,142,142)'], [1, 'rgb(214,192,160)']]);
    clouds(['rgb(226,214,194)', 'rgb(96,98,112)', 'rgb(176,164,152)'], 30, 0, h * .55);
    const g = x.createLinearGradient(0, h * .62, 0, h); g.addColorStop(0, 'rgb(112,124,112)'); g.addColorStop(1, 'rgb(22,40,40)'); x.fillStyle = g; x.fillRect(0, h * .62, w, h * .38);
    strokes(h * .62, h, ['rgb(146,160,142)', 'rgb(40,62,62)', 'rgb(214,222,206)', 'rgb(24,44,48)'], 700, 13, 1.7);
    const bx = w * .52, by = h * .72;
    x.fillStyle = 'rgb(48,30,20)'; x.beginPath(); x.moveTo(bx - w * .19, by - h * .035); x.quadraticCurveTo(bx, by + h * .07, bx + w * .2, by - h * .05); x.lineTo(bx + w * .15, by - h * .005); x.quadraticCurveTo(bx, by + h * .015, bx - w * .14, by - h * .015); x.closePath(); x.fill();
    x.strokeStyle = 'rgb(52,36,24)'; x.lineWidth = 2.2;
    for (const [dx, ht] of [[-.09, .42], [.03, .52], [.13, .36]]) {
      x.beginPath(); x.moveTo(bx + dx * w, by); x.lineTo(bx + dx * w, by - ht * h); x.stroke();
      for (let j = 0; j < 3; j++) { const y = by - ht * h * (.28 + j * .26), s = w * (.085 - j * .018); const sg = x.createLinearGradient(bx + dx * w - s, 0, bx + dx * w + s, 0); sg.addColorStop(0, 'rgb(238,226,198)'); sg.addColorStop(1, 'rgb(158,142,116)'); x.fillStyle = sg; x.beginPath(); x.moveTo(bx + dx * w - s * .8, y - h * .095); x.quadraticCurveTo(bx + dx * w, y - h * .115, bx + dx * w + s * .8, y - h * .095); x.quadraticCurveTo(bx + dx * w + s * 1.25, y - h * .04, bx + dx * w + s, y); x.quadraticCurveTo(bx + dx * w, y - h * .022, bx + dx * w - s, y); x.quadraticCurveTo(bx + dx * w - s * .6, y - h * .05, bx + dx * w - s * .8, y - h * .095); x.fill(); }
    }
    for (let i = 0; i < 130; i++) dab(bx - w * .24 + r() * w * .48, by + h * .015 + r() * h * .035, 3 + r() * 9, 1 + r() * 2.4, 'rgb(232,236,222)', .4 + r() * .5);
  }
  // (old varnish: warmed and darkened to the edges, brush texture, a craze of fine cracks)
  const v = x.createRadialGradient(w * .5, h * .45, Math.min(w, h) * .25, w * .5, h * .5, Math.hypot(w, h) * .6);
  v.addColorStop(0, 'rgba(130,86,24,.07)'); v.addColorStop(1, 'rgba(40,22,4,.5)'); x.fillStyle = v; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 1400; i++) dab(r() * w, r() * h, 1 + r() * 5, .4 + r() * .9, r() < .5 ? 'rgb(255,240,200)' : 'rgb(20,12,4)', .04 + r() * .05, r() * 3);
  x.strokeStyle = 'rgba(30,18,6,.14)'; x.lineWidth = .35;
  for (let i = 0; i < 260; i++) { let px = r() * w, py = r() * h; x.beginPath(); x.moveTo(px, py); for (let j = 0; j < 4; j++) { px += (r() - .5) * 11; py += (r() - .5) * 11; x.lineTo(px, py); } x.stroke(); }
  grain(x, w, h, 16);
  return c;
}
const painted = new Map();
const keep = (key, f) => painted.get(key) || (painted.set(key, f()), painted.get(key));

// ------------------------------------------------------------------ the room
// kit: { mat (a polished or matt litMat of a texture, kept by the caller), T (a texture of a canvas),
// own (a material of its own, kept by the caller), canvas, grain, gold, rng, once, LU, S, tableZ,
// Wv, Hv, lampGLSL, gilt (a gold texture), Ls (the case's light) }
export function makeChamber(kit) {
  const { mat, T, own, canvas, grain, gold, rng, once, LU, S, tableZ, Wv, Hv } = kit;
  const grp = new THREE.Group();
  const y0 = -Hv / 2;
  const toW = new THREE.Matrix4().makeTranslation(Wv / 2, y0, tableZ).scale(new THREE.Vector3(S, S, S));   // (mm -> world)
  const W = (X, Y, Z) => new THREE.Vector3(X, Y, Z).applyMatrix4(toW);
  // (behind: the wall behind one, taken away while one comes in through it, door.js)
  const behind = new THREE.Group(); grp.add(behind);
  let into = grp;
  const add = (geo, m, order = 0, matrix = toW, parent = into) => {
    const o = new THREE.Mesh(geo, m); o.frustumCulled = m.vertexShader === VS || m.vertexShader === VS_UV; o.renderOrder = order;
    o.matrixAutoUpdate = false; o.matrix.copy(matrix); o.matrixWorldNeedsUpdate = true;
    parent.add(o); return o;
  };
  const quad = (p, uv) => Quads().add(p, uv).geo();
  const lamp = window.Lamp?.GLSL || 'uniform vec4 lampS; uniform vec3 lampTint, lampD; vec3 lampLight(vec3 p, vec3 n, float s) { return vec3(1.0); } vec3 lampRoom() { return vec3(1.0); }';
  const winAt = W(0, ROOM.wall + 40, 650), fireAt = W(0, ROOM.wall - 60, 740);
  const shared = { unit: { value: S * 1000 }, winLight: LU.winLight, fireLight: LU.fireLight, winAt: { value: winAt }, fireAt: { value: fireAt } };
  // a surface of the room (not a polished thing): matt, or velvet
  const surf = (tex, o = {}) => {
    const opaque = o.depthWrite !== false && o.cut == null && !o.transparent;
    return own(new THREE.ShaderMaterial({
      defines: { ...(opaque && o.solid && !o.painted ? { SOLID: 1 } : {}), ...(o.relief ? { RELIEF: 1 } : {}) },      // (book.js, litMat)
      uniforms: { ...LU, ...(o.relief ? { relief: { value: o.relief } } : {}), ...shared, map: { value: tex }, opacity: { value: 1 }, amb: { value: o.amb ?? .4 }, velvet: { value: o.velvet ? 1 : 0 },
        gloss: { value: o.gloss || 0 }, rough: { value: o.rough ?? .45 }, lacquer: { value: o.lacquer || 0 }, glowing: { value: o.glowing || 0 }, painted: { value: o.painted ? 1 : 0 }, winK: { value: o.winK ?? 1 }, cut: { value: o.cut ?? .004 }, tint: { value: new THREE.Vector3(...(o.tint || [1, 1, 1])) } },
      vertexShader: VS, fragmentShader: FS(lamp),
      side: o.side ?? THREE.DoubleSide, transparent: !opaque, depthWrite: o.depthWrite ?? true,
      ...(opaque ? { blending: THREE.NoBlending } : {
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      }),
    }));
  };
  // (one even colour: eight pixels of grain drawn out over a cornice were clouds a hand wide)
  const flatTex = (key, rgb) => once('chflat|' + key, () => T(keep('even|' + key, () => { const [c, x] = canvas(8, 8, 1); x.fillStyle = `rgb(${rgb})`; x.fillRect(0, 0, 8, 8); return c; }), { repeat: true }));
  const goldTex = once('roomGold', () => { const [c, x] = canvas(192, 64, 2); x.fillStyle = gold(x, 0, 0, 192, 64); x.fillRect(0, 0, 192, 64); const r = rng(77); for (let i = 0; i < 500; i++) { x.fillStyle = r() < .6 ? `rgba(92,58,18,${.08 + r() * .22})` : `rgba(255,236,178,${.08 + r() * .2})`; x.beginPath(); x.ellipse(r() * 192, r() * 64, .4 + r() * 2.4, .3 + r() * .9, r() * 3, 0, 7); x.fill(); } grain(x, 192, 64, 14); return T(c, { repeat: true }); });
  const brass = mat(goldTex, { solid: true, k: .42, lo: .45, gloss: 1, rough: .28, metal: 1, opaque: true });
  const mahogTex = forever('roomWalnut', () => T(pbrCanvas('walnut', { w: 1024, h: 256, band: [.1, .15], tone: [80, 50, 32], contrast: 1 }) || plankOf(768, 96, [82, 54, 36], 37, false), { repeat: true }));
  const mahog = mat(mahogTex, { solid: true, k: .55, lo: .3, gloss: .7, rough: .36, f0: .04, opaque: true });   // (walnut: oiled)
  const uvLong = (f, p) => p.map(([x, y, z]) => (f === 'z0' || f === 'z1' ? [x / 600, y / 150] : f[0] === 'y' ? [x / 600, z / 150] : [y / 600, z / 150]));
  const box = (xs, ys, zs, m, order = 0, faces) => add(Quads().box(xs, ys, zs, faces, uvLong).geo(), m, order);

  // ---------------------------------------------------------------- the wainscot
  // Walnut, polished: a moulded skirting; stiles and rails (their grain running their own length)
  // framing a row of panels; round each a bolection moulding; within it the panel raised and fielded,
  // its flat of two leaves of one flitch laid open. Each bay is cut from another part of the board, a
  // shade warmer or paler than its neighbours. Each run: from a to b (mm, the room on the right hand
  // going from a to b... seen from the room, a at the left), up to `top`, its end stiles' widths.
  // (o, for a run: base, its foot; z0, z1, its panels' foot and head; n, how many; drawers: [[z0, z1] ...] in each bay in
  // the panel's stead, each with its brass handles; around, false: no skirting run round the room)
  function wainscot(runs, { around = true, skirts = [], more = null, veneer = 1 } = {}) {
    const r = rng(1907), WOOD = [84, 53, 34];
    // (figured: its dark veins half as dark, or each panel was a striped patch let into plain wood)
    const board = (key, w, h, tone, upright, seed, figured) => forever('wain|' + key, () => T(pbrCanvas(figured ? 'walnut_fine' : 'walnut', { w, h, tone, contrast: figured ? .55 : 1, rotate: upright }) || plankOf(w, h, tone, seed, upright), { repeat: true }));
    const stileT = board('stile', 1024, 1024, WOOD, true, 31), railT = board('rail', 1024, 1024, WOOD.map((v) => v * 1.02), false, 37);
    const fieldT = board('field', 2048, 2048, [98, 62, 40], true, 41, true);
    let strip_ = null;
    const strip = () => (strip_ ||= pbrCanvas('walnut', { w: 2048, h: 96, band: [.4, .05], tone: WOOD, contrast: 1 }) || plankOf(1024, 64, WOOD, 43, false));
    // profiles: [how far in from the opening's edge, how far out of the wall] (mm)
    const bolection = profile([0, 14], 0, [1.5, 18], [4, 20.5], [7.5, 21], [10.5, 19.5], [12.5, 16], 0, [14, 15], 0, [15, 13], [19, 9.5], [23, 7], [27, 5.6], 0, [31, 5]);
    const cock = profile([0, 14], 0, [.4, 22], [2.4, 23.4], [4.6, 22], 0, [5, 17], 0, [7, 19]);
    const bevel = profile([0, 5], 0, [31, 13.4], 0, [34, 13.6], 0, [34.5, 15.2]);
    // (a skirting's: [out of the wall, up from the floor])
    const skirt = profile([0, 0], [24, 0], 0, [24, 82], 0, bead([24, 82], [24, 98], 5), 0, [18, 100], 0, ogee([18, 100], [11, 122]), 0, [14, 124], [14, 132], 0, [6, 134], [0, 138]);
    const shaded = (key, pr, deep) => forever('wain|' + key, () => T(hollowed(strip(), pr, deep), { repeat: true }));
    const swap = (pr) => pr.map(([o, h]) => [h, o]);
    const finish = { gloss: .42, rough: .3, lacquer: 1, winK: .9 };
    const tints = [[1, 1, 1], [1.07, 1.04, 1.01], [.92, .91, .9]];
    const wood = (key, tex, k = 1) => tints.map((tint) => surf(tex, { ...finish, tint: tint.map((v) => v * k), solid: true }));
    const M = { stile: wood('stile', stileT), rail: wood('rail', railT), field: wood('field', fieldT, veneer), bol: wood('bol', shaded('bol', swap(bolection), .14)),
      bev: wood('bev', shaded('bev', swap(bevel), .1)), skirt: surf(shaded('skirt', skirt, .12), { ...finish, solid: true }) };
    const bins = new Map(), put = (m, g, face) => { if (!bins.has(m)) bins.set(m, []); bins.get(m).push([g, face]); };
    const SK = 136, LOW = 82, HEAD = 62;                   // skirting, bottom rail, top rail under the chair rail
    const pulls = [];
    for (const [a, b, top, [s0, s1], o = {}] of runs) {
      const foot = o.base ?? Zf + SK - 6;
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, ty = (b[1] - a[1]) / L, nx = ty, ny = -tx;
      const P = (u, z, d) => [a[0] + tx * u + nx * d, a[1] + ty * u + ny * d, z];
      const n = o.n ?? Math.max(1, Math.round((L - s0 - s1 + 92) / 440)), pw = (L - s0 - s1 - (n - 1) * 92) / n;
      const face = [nx, ny, 0];
      const flat = (m, u0, u1, z0, z1, d, uv) => put(m, Quads().add([P(u0, z1, d), P(u1, z1, d), P(u1, z0, d), P(u0, z0, d)], [uv(u0, z1), uv(u1, z1), uv(u1, z0), uv(u0, z0)]).geo(), face);
      const z0 = o.z0 ?? Zf + SK + LOW, z1 = o.z1 ?? Math.min(top, RAIL - 28) - HEAD;
      // (stiles, grain upright)
      for (let i = 0, u = 0; i <= n; i++) {
        const w = i === 0 ? s0 : i === n ? s1 : 92, k = (r() * 3) | 0, du = r(), dz = r();
        flat(M.stile[k], u, u + w, foot, top, 14, (x, z) => [du + (x - u) / 1000, dz + z / 1000]);
        u += w + pw;
      }
      for (let i = 0; i < n; i++) {
        const u0 = s0 + i * (pw + 92), u1 = u0 + pw, k = (r() * 3) | 0, du = r(), dz = r(), mid = (u0 + u1) / 2;
        // (rails, grain level)
        for (const [y0, y1] of o.drawers ? [[foot, top]] : [[foot, z0], [z1, top]]) { const ox = r(), oy = r(); flat(M.rail[k], u0, u1, y0, y1, 14, (x, z) => [ox + x / 1000, oy + z / 1000]); }
        if (o.drawers) {
          // (a drawer's front: a cocked bead about it, a flat field of matched veneer proud of the rails)
          for (const [d0, d1] of o.drawers) {
            const at = (x, z, off, h, m) => P(x + off * m[0], z + off * m[1], h), dw = u1 - u0 > 420 ? 2 : 1, ou = r(), oz = r();
            put(M.bol[k], moulding([[u0, d0], [u0, d1], [u1, d1], [u1, d0]], cock, at, { closed: true, uvL: 1000 }), face);
            const uvD = (x, z) => [ou + Math.abs(x - mid) / 1000, oz + z / 1000];
            flat(M.field[k], u0 + 7, mid, d0 + 7, d1 - 7, 19, uvD); flat(M.field[k], mid, u1 - 7, d0 + 7, d1 - 7, 19, uvD);
            for (let q = 0; q < dw; q++) pulls.push([P(dw === 1 ? mid : u0 + (u1 - u0) * (q ? .76 : .24), (d0 + d1) / 2, 19), face]);
          }
          continue;
        }
        const round_ = [[u0, z0], [u0, z1], [u1, z1], [u1, z0]];
        const at = (x, z, o, h, m) => P(x + o * m[0], z + o * m[1], h);
        put(M.bol[k], moulding(round_, bolection, at, { closed: true, uvL: 1000 }), face);
        const i0 = 31, inner = [[u0 + i0, z0 + i0], [u0 + i0, z1 - i0], [u1 - i0, z1 - i0], [u1 - i0, z0 + i0]];
        put(M.bev[k], moulding(inner, bevel, at, { closed: true, uvL: 1000 }), face);
        // (the fielded flat: two leaves laid open about its middle)
        const f = i0 + 34.5, uvF = (x, z) => [du + Math.abs(x - mid) / 1000, dz + z / 1000];
        flat(M.field[k], u0 + f, mid, z0 + f, z1 - f, 15.2, uvF);
        flat(M.field[k], mid, u1 - f, z0 + f, z1 - f, 15.2, uvF);
      }
    }
    // (the skirting run round)
    if (around) put(M.skirt, moulding([[Xl, Yb], [Xl, Yw], [Xr, Yw], [Xr, Yb]], skirt, (x, y, o, h, m) => [x + o * m[0], y + o * m[1], Zf + h], { uvL: 1000 }));
    for (const [path, pr] of skirts) put(M.skirt, moulding(path, pr, (x, y, o, h, m) => [x + o * m[0], y + o * m[1], h], { closed: true, uvL: 1000 }));
    if (more) more({ put, M, cock });
    for (const [m, list] of bins) add(joined(list), m, -14);
    return pulls;
  }
  // several geometries of the same stuff made one (their places, pictures and normals, and the way
  // each one's wall faces, or what gives it for a place)
  function joined(list) {
    const P = [], U = [], N = [], F = [], I = [];
    for (const [g, face = [0, 0, 0]] of list) {
      if (!g.attributes.normal) g.computeVertexNormals();
      const base = P.length / 3;
      for (let i = 0, p = g.attributes.position; i < p.count; i++) F.push(...(typeof face === 'function' ? face(p.getX(i), p.getY(i), p.getZ(i)) : face));
      for (const [out, name] of [[P, 'position'], [U, 'uv'], [N, 'normal']]) for (const v of g.attributes[name].array) out.push(v);
      for (const i of g.index.array) I.push(base + i);
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    out.setAttribute('flatN', new THREE.Float32BufferAttribute(F, 3));
    out.setIndex(I);
    return out;
  }

  // ---------------------------------------------------------------- walls, floor, ceiling
  // (the Kronprinzenwerk's strapwork endpaper as a wallpaper, tools/study_assets/build_wallpaper.py; without it, a sprig)
  const printed = pbrHas('wallpaper'), PAPER = printed ? [330, 330] : [96, 128];
  const paper = forever('paper', () => T(pbrCanvas('wallpaper', { w: 1536, h: 1536, contrast: 1 }) || wallpaperCanvas(canvas, grain), { repeat: true }));
  const paperM = surf(paper, { solid: true });
  const frieze = flatTex('frieze', '122,112,90');
  const RAIL = 100, FRIEZE = 1225;
  // (the deep frieze over the paper: plain stucco)
  const friezeM = surf(frieze, { solid: true }), uvF = (u, z) => [u / 2, -z / 2];   // (so fine that only its mean colour is seen: smooth stucco)
  // a stretch of wall in the plane of two of X, Y, Z: its corners (mm), its u along (mm)
  const wallPiece = (a, b, z0, z1, m, uAt, order) => {
    const p = [[a[0], a[1], z1], [b[0], b[1], z1], [b[0], b[1], z0], [a[0], a[1], z0]];
    const uv = m === paperM ? p.map((q) => [uAt(q) / PAPER[0], -q[2] / PAPER[1]]) : p.map((q) => uvF(uAt(q), q[2]));
    add(quad(p, uv), m, order);
  };
  // (the papered field from z0 up, and the frieze over it)
  const upper = (a, b, z0, uAt, order) => { wallPiece(a, b, z0, FRIEZE, paperM, uAt, order); wallPiece(a, b, FRIEZE, ROOM.ceil, friezeM, uAt, order); };
  const { wall: Yw, left: Xl, floor: Zf, ceil: Zc, win } = ROOM;
  const Xr = kit.right, Yb = kit.back;                                   // (the wall behind the cases, the one behind you)
  const ux = (q) => q[0], uy = (q) => q[1];
  // (the window wall: left and right of the opening, over it and under it)
  for (const [x0, x1] of [[Xl, win.x0], [win.x1, Xr]]) {
    upper([x0, Yw], [x1, Yw], RAIL, ux, -14);
  }
  // (the arch: its points from the left springing over the crown to the right one, where it crosses the
  // paper's edge among them; the wall over it cut to it)
  const archR = (win.x1 - win.x0) / 2, archX = (win.x0 + win.x1) / 2, ARCH = 128;
  const archAt = (a, r = archR) => [archX - r * Math.cos(a), win.spring + r * Math.sin(a)];
  const archPts = Array.from({ length: ARCH + 1 }, (_, i) => archAt(i / ARCH * Math.PI));
  {
    const cut = Math.asin((FRIEZE - win.spring) / archR), as = [cut, Math.PI - cut, ...archPts.map((_, i) => i / ARCH * Math.PI)].sort((a, b) => a - b);
    const pap = Quads(), fri = Quads();
    for (let i = 0; i < as.length - 1; i++) {
      if (as[i + 1] - as[i] < 1e-6) continue;
      const [xa, za] = archAt(as[i]), [xb, zb] = archAt(as[i + 1]);
      const strip = (Q, ta, tb, top, uv) => { const p = [[xa, Yw, top], [xb, Yw, top], [xb, Yw, tb], [xa, Yw, ta]]; Q.add(p, p.map(uv)); };
      if (Math.min(za, zb) < FRIEZE - .01) strip(pap, za, zb, FRIEZE, (q) => [q[0] / PAPER[0], -q[2] / PAPER[1]]);
      strip(fri, Math.max(za, FRIEZE), Math.max(zb, FRIEZE), ROOM.ceil, (q) => uvF(q[0], q[2]));
    }
    add(pap.geo(), paperM, -14); add(fri.geo(), friezeM, -14);
  }
  // (the side walls, and behind the reader)
  for (const X of [Xl, Xr]) {
    upper([X, Yb], [X, Yw], RAIL, uy, -15);
  }
  // the wainscot under the chair rail, joined as a joiner makes it (wainscot, below)
  wainscot([
    [[Xl, Yw], [win.x0, Yw], RAIL, [90, 46]], [[win.x1, Yw], [Xr, Yw], RAIL, [46, 90]],
    [[Xl, Yb], [Xl, Yw], RAIL, [90, 90]], [[Xr, Yw], [Xr, Yb], RAIL, [90, 90]],
  ]);
  into = behind;
  upper([Xl, Yb], [Xr, Yb], RAIL, ux, -15);
  wainscot([[[Xr, Yb], [Xl, Yb], RAIL, [90, 90]]], { around: false });
  into = grp;
  // (the chair rail run round, moulded — continuous along the entire left map wall)
  const rail = profile([0, RAIL - 28], [10, RAIL - 24], 0, bead([10, RAIL - 24], [10, RAIL - 8], 6), 0, [4, RAIL - 6], [6, RAIL], [0, RAIL + 2]);
  const railRun = (pts) => add(moulding(pts, rail, (x, y, o, h, m) => [x + o * m[0], y + o * m[1], h]), mahog, -13);
  railRun([[Xl, Yb], [Xl, Yw], [win.x0 - 38, Yw]]);
  railRun([[win.x1 + 38, Yw], [Xr, Yw]]);
  // (the frieze's foot: an Austrian-profiled walnut cornice moulding with satin-aged antique bronze
  // bead — satin roughness prevents grazing-angle shimmer during head lean, ISSUE-07)
  const fmould = profile([0, FRIEZE - 20], [9, FRIEZE - 18], 0, bead([9, FRIEZE - 18], [9, FRIEZE - 4], 5.5), 0, ogee([9, FRIEZE - 4], [15, FRIEZE + 4]), [0, FRIEZE + 6]);
  const satinBrass = mat(flatTex('satinBrass', '156,124,68'), { solid: true, k: .48, lo: .42, gloss: .36, rough: .52, metal: .7, opaque: true });
  const fbead = profile([11.5, FRIEZE - 13.5], bead([11.5, FRIEZE - 13.5], [11.5, FRIEZE - 7.5], 2.8), [11.5, FRIEZE - 7.5]);
  // (it dies against the window's architrave on either side)
  const xf = Math.sqrt((archR + 28) ** 2 - (FRIEZE - win.spring) ** 2);
  for (const run of [[[Xl, Yb], [Xl, Yw], [archX - xf, Yw]], [[archX + xf, Yw], [Xr, Yw], [Xr, Yb]]]) {
    add(moulding(run, fmould, (x, y, o, h, m) => [x + o * m[0], y + o * m[1], h]), mahog, -13);
    add(moulding(run, fbead, (x, y, o, h, m) => [x + o * m[0], y + o * m[1], h]), satinBrass, -12);
  }
  // (the ceiling's cornice, run in plaster: a cove between two fillets, a bead at its foot)
  const plaster = surf(flatTex('plaster', '170,160,136'), { amb: .5, solid: true });
  const coveArc = [0, .2, .4, .6, .8, 1].map((t) => [12 + 62 * (1 - Math.cos(t * Math.PI / 2)), Zc - 80 + 58 * Math.sin(t * Math.PI / 2)]);
  const about_ = [[Xl, Yb], [Xl, Yw], [Xr, Yw], [Xr, Yb]], outOf = (x, y, o, h, m) => [x + o * m[0], y + o * m[1], h], scrolls = coveRelief();
  const coveFoot = [[0, Zc - 104], [7, Zc - 102], 0, bead([7, Zc - 102], [7, Zc - 90], 5), 0, [12, Zc - 88], [12, Zc - 80]], coveHead = [[82, Zc - 22], [82, Zc - 10], 0, [90, Zc - 8], [90, Zc]];
  if (scrolls) {
    // (scrolls and flowers along the cove, a whole number of their periods to each wall, so that at each corner they are cut where they are turned over)
    for (const p of [coveFoot, [coveArc[5], ...coveHead]]) add(moulding(about_, profile(...p), outOf), plaster, -13);
    const tex = once('coveRelief', () => { const t = T(scrolls); t.wrapS = THREE.MirroredRepeatWrapping; t.anisotropy = 8; return t; }), g = moulding(about_, profile(...coveArc), outOf), P = g.attributes.position, U = g.attributes.uv;
    const each = P.count / 3;
    about_.slice(1).forEach(([bx, by], s) => {
      const [ax, ay] = about_[s], len = Math.hypot(bx - ax, by - ay), half = len / (2 * Math.round(len / 800));
      for (let i = s * each; i < (s + 1) * each; i++) U.setXY(i, ((P.getX(i) - ax) * (bx - ax) + (P.getY(i) - ay) * (by - ay)) / len / half, 1 - U.getY(i));
    });
    add(g, surf(flatTex('plaster', '170,160,136'), { amb: .5, solid: true, relief: tex }), -13);
  } else add(moulding(about_, profile(...coveFoot, 0, ...coveArc, 0, ...coveHead), outOf), plaster, -13);
  // (floor and ceiling)
  // (oak laid herringbone, 3.4 m of a scanned floor; without it, plain boards)
  const scanned = pbrTextures('parquet')?.diff, parquet = scanned || once('floorboards', () => T(plankOf(1024, 128, [92, 60, 36], 83, false), { repeat: true }));
  const fl = (x0, x1, a, b, z, tex, tile, order, o) => add(quad([[x0, b, z], [x1, b, z], [x1, a, z], [x0, a, z]], [[x0 / tile[0], b / tile[1]], [x1 / tile[0], b / tile[1]], [x1 / tile[0], a / tile[1]], [x0 / tile[0], a / tile[1]]]), surf(tex, o), order);
  fl(Xl, Xr, Yb, Yw, Zf, parquet, scanned ? [3400, 3400] : [2400, 300], -18, { gloss: .24, rough: .44, solid: true });
  // (the Emperor's Carpet, once the Habsburgs' own, down the length of the room, its fringe a fingerbreadth of bare warp;
  // without its picture, one drawn)
  const woven = pbrHas('carpet');
  if (woven) {
    const [cx0, cx1, cy0, cy1] = [-1010, 1010, -3560, 960], t = forever('carpet', () => { const c = T(pbrCanvas('carpet', { w: 3584, h: 1600, contrast: 1 })); c.anisotropy = 16; return c; });
    add(quad([[cx0, cy1, Zf + 5], [cx1, cy1, Zf + 5], [cx1, cy0, Zf + 5], [cx0, cy0, Zf + 5]], [[1, 0], [1, 1], [0, 1], [0, 0]]), surf(t, { amb: .4, velvet: 1, tint: [.74, .71, .7], solid: true }), -17);
    const fringe = once('carpetFringe', () => { const [c, x] = canvas(512, 24, 2), q = rng(61); for (let i = 0; i < 300; i++) { x.strokeStyle = `rgba(${150 + q() * 40 | 0},${132 + q() * 36 | 0},${98 + q() * 30 | 0},.95)`; x.lineWidth = .9 + q() * .6; x.beginPath(); const a = i / 300 * 512; x.moveTo(a, 0); x.quadraticCurveTo(a + (q() - .5) * 3, 12, a + (q() - .5) * 5, 17 + q() * 7); x.stroke(); } return T(c, { repeat: true }); });
    const fm = surf(fringe, { cut: .4 });
    for (const [y, d] of [[cy1, 1], [cy0, -1]]) add(quad([[cx0, y, Zf + 4], [cx1, y, Zf + 4], [cx1, y + d * 46, Zf + 3], [cx0, y + d * 46, Zf + 3]], [[0, 0], [4, 0], [4, 1], [0, 1]]), fm, -17);
  } else {
    const rug = once('rug', () => T(keep('rug', () => rugCanvas(canvas, grain, rng))));
    add(quad([[-1150, 900, Zf + 4], [1000, 900, Zf + 4], [1000, -900, Zf + 4], [-1150, -900, Zf + 4]]), surf(rug), -17);
  }
  fl(Xl, Xr, Yb, Yw, Zc, flatTex('ceil', '172,160,136'), [8, 8], -18, { tint: [.6, .6, .6], solid: true });

  // (the ceiling's compartments: a broad border and three fields run in plaster, a rose in the middle one where the
  // chandelier hangs, furnish.js)
  {
    const rib = profile([0, Zc], [0, Zc - 9], 0, bead([4, Zc - 9], [14, Zc - 9], 0), ogee([14, Zc - 9], [22, Zc - 20]), 0, [40, Zc - 22], 0, ogee([40, Zc - 20], [50, Zc - 9]), 0, [62, Zc - 8], [62, Zc]);
    const xa = Xl + 330, xb = Xr - 330, ya = Yb + 330, yb = Yw - 330, mid = 740, list = [];
    // (the middle one about the rose, 170 between it and those before and behind)
    for (const [y, len] of [[ya, ROSE[1] - mid - 170 - ya], [ROSE[1] - mid, 2 * mid], [ROSE[1] + mid + 170, yb - ROSE[1] - mid - 170]]) list.push([moulding([[xa, y], [xa, y + len], [xb, y + len], [xb, y]], rib, (x, q, o, h, m) => [x + o * m[0], q + o * m[1], h], { closed: true })]);
    const face = roseFace();
    if (face) {
      // (as one sees it, looking up with the window before one: its head toward one, its light from above on the left —
      // lit from below it looked cut into the ceiling)
      const r = 390, z = Zc - 2, at = (u, v) => { const c = Math.SQRT1_2, x = (u * c - v * c) * r, y = (u * c + v * c) * r; return [ROSE[0] + x, ROSE[1] + y, z]; };
      const t = once('roseFace', () => { const p = T(face); p.anisotropy = 8; return p; }), k = 1.1;
      add(quad([at(-k, -k), at(k, -k), at(k, k), at(-k, k)], [[0, 0], [1, 0], [1, 1], [0, 1]]), surf(t, { tint: [.6, .6, .6] }), -13);
    } else {
    const rose = new THREE.LatheGeometry([[300, 0], [296, 7], [286, 11], [276, 8], [270, 3], [214, 3], [208, 10], [196, 14], [184, 10], [180, 4], [92, 4], [86, 14], [70, 20], [50, 22], [0, 24]].map(([a, h]) => new THREE.Vector2(a, h)), 64);
    list.push([rose.rotateX(-Math.PI / 2).translate(ROSE[0], ROSE[1], Zc)]);
    // (its leaves: twelve, broad, raised from the inner ring to the outer)
    for (let i = 0; i < 12; i++) {
      const leafG = Quads();
      leafG.grid(6, 10, (u, v) => { const t = v / 10, s = u / 3 - 1, w = 23 * Math.sin(Math.PI * Math.min(1, .12 + t * .88)) + 1, rr = 96 + t * 84, a = i / 12 * Math.PI * 2, h = 5 + 13 * Math.sin(Math.PI * t) * (1 - s * s) + 4 * (1 - Math.min(1, Math.abs(s) * 5));
        return [[ROSE[0] + Math.cos(a) * rr - Math.sin(a) * s * w, ROSE[1] + Math.sin(a) * rr + Math.cos(a) * s * w, Zc - h], [s, t]]; });
      list.push([leafG.geo()]);
    }
    }
    add(joined(list), plaster, -13);
  }

  // ---------------------------------------------------------------- the desk's edge and legs
  {
    // A partners' desk: two pedestals of drawers on their plinths, a frieze of three over the kneehole, the same on the
    // side to the window but panelled; its top's edge moulded
    const D = ROOM.desk, E = 26, x0 = D.x0 + E, x1 = D.x1 - E, y0 = D.y0 + E, y1 = D.y1 - E, PW = 470, FR = -148, base = Zf + 78;
    const about = (a0, a1) => [[a0, y0], [a1, y0], [a1, y1], [a0, y1]];
    const edge = profile([-30, -40], 0, [-8, -40], ogee([-8, -40], [2, -28]), 0, [4, -27], round([4, -27], [9, -16]), [9, -10], [6, -3], [0, -1]);
    add(moulding(about(D.x0, D.x1).map(([x, y]) => [x, y === y0 ? D.y0 : D.y1]), edge, (x, y, o, h, m) => [x + o * m[0], y + o * m[1], h], { closed: true }), mahog, -12);
    const plinth = profile([0, Zf], [30, Zf], 0, [30, Zf + 52], 0, ogee([30, Zf + 52], [18, Zf + 70]), 0, [15, Zf + 72], [14, Zf + 82]);
    const neck = profile([13, FR - 4], 0, [18, FR - 2], bead([18, FR - 2], [18, FR + 8], 5), 0, [13, FR + 10]);
    const runs = [], skirts = [];
    const round4 = (a0, a1, top, f) => { const c = about(a0, a1); c.forEach((p, i) => runs.push([p, c[(i + 1) % 4], top, ...f(i)])); };
    // (the frieze, all round)
    round4(x0, x1, -38, (i) => [i % 2 ? [40, 40] : [40, 40], { base: FR, z0: FR + 22, z1: -56, n: i % 2 ? 2 : 3, ...(i === 0 ? { drawers: [[FR + 16, -52]] } : {}) }]);
    skirts.push([about(x0, x1), neck]);
    for (const [a0, a1] of [[x0, x0 + PW], [x1 - PW, x1]]) {
      const lo = base + 20, hi = FR - 16, H = hi - lo - 2 * 16, cuts = [.40, .33, .27]; let z = lo;
      const dr = cuts.map((c) => { const q = [z, z + H * c]; z += H * c + 16; return q; });
      round4(a0, a1, FR + 4, (i) => [[44, 44], { base: base - 4, z0: lo + 30, z1: hi - 26, n: i % 2 ? 2 : 1, ...(i === 0 ? { drawers: dr } : {}) }]);
      skirts.push([about(a0, a1), plinth]);
    }
    const pulls = wainscot(runs, { around: false, skirts });
    add(Quads().box([x0, x1], [y0, y1], [FR - 1, FR], ['z0'], uvLong).geo(), mahog, -12);      // (over the knees)
    // (a drop handle: two roses and the bail hung between them)
    const hung = [];
    for (const [[px, py, pz], [nx, ny]] of pulls) {
      const M = new THREE.Matrix4().makeBasis(new THREE.Vector3(-ny, nx, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(nx, ny, 0)).setPosition(px, py, pz);
      for (const sx of [-34, 34]) hung.push([new THREE.LatheGeometry([[0, 9], [4, 8.6], [5, 5], [12, 3.4], [15, 1.6], [16, 0]].map(([q, h]) => new THREE.Vector2(q, h)), 18).rotateX(Math.PI / 2).translate(sx, 4, 0).applyMatrix4(M)]);
      const bail = new THREE.CatmullRomCurve3([[-34, 4, 8], [-35, -8, 11], [-28, -19, 12], [-10, -20, 12.5], [0, -22, 13], [10, -20, 12.5], [28, -19, 12], [35, -8, 11], [34, 4, 8]].map((q) => new THREE.Vector3(...q)));
      hung.push([new THREE.TubeGeometry(bail, 36, 2.5, 8).applyMatrix4(M)]);
    }
    if (hung.length) add(joined(hung), brass, -11);
  }

  // ---------------------------------------------------------------- the window
  const out = makeOutdoor({ texOf: (src, o) => T(src, o), camPos: LU.camPos, org: W(0, 0, 0), unitM: S * 1000 },
    // (all about the balcony, a box open toward the house: only the way one looks at it counts)
    ((X, y0, y1, z0, z1) => [[[-X, y1, z1], [X, y1, z1], [X, y1, z0], [-X, y1, z0]], [[-X, y0, z1], [-X, y1, z1], [-X, y1, z0], [-X, y0, z0]], [[X, y1, z1], [X, y0, z1], [X, y0, z0], [X, y1, z0]],
      [[-X, y1, z0], [X, y1, z0], [X, y0, z0], [-X, y0, z0]], [[-X, y0, z1], [X, y0, z1], [X, y1, z1], [-X, y1, z1]]])(3600, Yw + ROOM.deep + 30, Yw + ROOM.deep + ROOM.balcony.deep + 160, -3600, 3400)
      .map((q) => q.map((p) => W(...p).toArray())),
    { eye0: kit.eye0.map((v) => v / 1000), yw: Yw / 1000, win: [win.x0, win.x1, win.z0, win.z1].map((v) => v / 1000) });
  grp.add(out.mesh); own(out.material);
  {
    const { x0, x1, z0, z1 } = win, back = Yw + ROOM.deep;
    // (the reveal panelled in walnut, as the shutters folded into it would be)
    const jamb = forever('jamb', () => T(pbrCanvas('walnut', { w: 512, h: 1024, band: [.7, .25], tone: [84, 53, 34], contrast: 1, rotate: true }) || plankOf(128, 1024, [86, 58, 40], 57, true), { repeat: true }));
    const jambM = surf(jamb, { solid: true, amb: .45, gloss: .2, rough: .5, winK: .8 });
    // (the sashes against the sky: their faces toward the room in its shade, the day behind them)
    const sashM = surf(jamb, { solid: true, amb: .55, gloss: .22, rough: .46, winK: .05, tint: [.82, .8, .78] });
    const reveal = Quads(), uvJ = [[0, 0], [1.4, 0], [1.4, 1], [0, 1]];
    const { spring } = win;
    reveal.add([[x0, Yw, spring], [x0, back, spring], [x0, back, z0], [x0, Yw, z0]], uvJ);
    reveal.add([[x1, back, spring], [x1, Yw, spring], [x1, Yw, z0], [x1, back, z0]], uvJ);
    for (let i = 0; i < ARCH; i++) { const [[xa, za], [xb, zb]] = [archPts[i], archPts[i + 1]], u = i / ARCH * 7, v = (i + 1) / ARCH * 7;
      reveal.add([[xa, Yw, za], [xb, Yw, zb], [xb, back, zb], [xa, back, za]], [[0, u], [0, v], [1, v], [1, u]]); }
    add(reveal.geo(), jambM, -13);
    // (each side a tall panel within its bead, as the shutters folded into it would show; its veneer a darker one than the room's: with the whole sky on
    // it, the paler came out blond in walnut frames, and orange at dusk)
    const inTo = back - 46;
    wainscot([[[x0, Yw], [x0, inTo], spring, [24, 24], { base: z0, n: 1, drawers: [[z0 + 44, z0 + 330], [z0 + 366, spring - 44]] }],
      [[x1, inTo], [x1, Yw], spring, [24, 24], { base: z0, n: 1, drawers: [[z0 + 44, z0 + 330], [z0 + 366, spring - 44]] }]], { around: false, veneer: .74, more: ({ put, M, cock }) => {
      // (and the lining goes on round the arch: stiles, a rail at each foot, one long panel bent to it within its bead, two leaves of
      // veneer matched down its middle; its edge toward the room closed, along the jambs too)
      const D = 14, R = archR - D, ya = Yw + 24, yb = inTo - 24, ym = (ya + yb) / 2, a0 = 44 / R, N = 96, whole = [0, Math.PI], field = [a0, Math.PI - a0];
      const on = (a, y, up) => { const [x, z] = archAt(a, archR - up); return [x, y, z]; };
      const inward = (x, y, z) => { const dx = archX - x, dz = Math.min(0, spring - z), l = Math.hypot(dx, dz) || 1; return [dx / l, 0, dz / l]; };
      const bent = (m, y0, y1, [p, q], up, uv, n = N) => { const g = Quads();
        for (let i = 0; i < n; i++) { const c = [[p + (q - p) * i / n, y0], [p + (q - p) * (i + 1) / n, y0], [p + (q - p) * (i + 1) / n, y1], [p + (q - p) * i / n, y1]]; g.add(c.map(([a, y]) => on(a, y, up)), c.map(([a, y]) => uv(y, a * R))); }
        put(m, g.geo(), inward); };
      const long = (o) => (y, l) => [o + (y - Yw) / 1000, l / 1000], cross = (y, l) => [.4 + y / 1000, .2 + l / 1000];
      bent(M.stile[0], Yw, ya, whole, D, long(.13)); bent(M.stile[2], yb, inTo, whole, D, long(.57));
      for (const f of [[0, a0], [Math.PI - a0, Math.PI]]) bent(M.rail[0], ya, yb, f, D, cross, 6);
      const leaf = (y, l) => [.31 + Math.abs(y - ym) / 1000, l / 1000], [f0, f1] = field, e = 7 / R;
      bent(M.field[0], ya + 7, ym, [f0 + e, f1 - e], 19, leaf); bent(M.field[0], ym, yb - 7, [f0 + e, f1 - e], 19, leaf);
      const loop = [ya, yb].flatMap((y, k) => Array.from({ length: N + 1 }, (_, i) => [y, (f0 + (f1 - f0) * (k ? N - i : i) / N) * R]));
      put(M.bol[0], moulding(loop, cock, (y, l, o, h, m) => on((l + o * m[1]) / R, y + o * m[0], h), { closed: true, uvL: 1000 }), inward);
      const edge = Quads(), eu = (x, l) => [x / 1000, l / 1000];
      for (let i = 0; i < N; i++) { const [a, b] = [i / N * Math.PI, (i + 1) / N * Math.PI]; edge.add([on(a, Yw, 0), on(b, Yw, 0), on(b, Yw, D), on(a, Yw, D)], [eu(0, a * R), eu(0, b * R), eu(D, b * R), eu(D, a * R)]); }
      edge.add([[x0, Yw, spring], [x0 + D, Yw, spring], [x0 + D, Yw, z0], [x0, Yw, z0]], [eu(0, spring), eu(D, spring), eu(D, z0), eu(0, z0)]);
      edge.add([[x1 - D, Yw, spring], [x1, Yw, spring], [x1, Yw, z0], [x1 - D, Yw, z0]], [eu(D, spring), eu(0, spring), eu(0, z0), eu(D, z0)]);
      put(M.stile[0], edge.geo(), [0, -1, 0]);
      // (an impost where the arch springs, along each jamb from its edge to the frame, its section seen from the room)
      const impost = profile([14, spring - 34], [18, spring - 32], 0, bead([18, spring - 32], [18, spring - 24], 3.5), 0, ogee([18, spring - 24], [29, spring - 8]), 0, [29, spring - 1], 0, [14, spring + 2]);
      for (const [x, k, path] of [[x0, 1, [[x0, Yw], [x0, inTo]]], [x1, -1, [[x1, inTo], [x1, Yw]]]]) {
        put(M.bol[2], moulding(path, impost, (_, y, o, h) => [x + k * o, y, h], { uvL: 1000 }), [k, 0, 0]);
        const end = Quads(); impost.slice(1).forEach((q, i) => { const p = impost[i], c = [[14, q[1]], q, p, [14, p[1]]]; if (q[1] > p[1]) end.add((k > 0 ? c : [c[1], c[0], c[3], c[2]]).map(([o, h]) => [x + k * o, Yw, h]), c.map(([o, h]) => [o / 1000, h / 1000])); });
        put(M.stile[2], end.geo(), [0, -1, 0]);
      }
    } });
    // (down to the floor, a French window: over a low threshold of oak one steps out on to the balcony, ISSUE-61)
    box([x0, x1], [Yw - 6, back + 40], [Zf, z0], mahog, -12);
    // Two leaves, each one sheet of plate glass in a slim walnut frame round its outer side and its half of the arch, the glass
    // of the two meeting bare in the middle: no mullions, transom, meeting rails or curtains (§7.1). Opened outward, back to the wall
    const fy = [back - 46, back - 18];
    const round_ = (pts, pr, y) => moulding(pts, pr, (x, z, o, h, m) => [x - o * m[0], y - h, z - o * m[1]]);
    // (quiet chamfered satin-bronze glazing rebate, 6.5 mm wide with high roughness so it never shimmers
    // at sub-pixel width during head lean, ISSUE-07)
    const glazeFillet = mat(flatTex('glazeBronze', '118,92,54'), { solid: true, k: .45, lo: .44, gloss: .22, rough: .58, metal: .45, opaque: true });
    const glass = own(new THREE.ShaderMaterial({ uniforms: { ...LU, unit: shared.unit, opacity: { value: 1 }, dayK: { value: 1 } },
      vertexShader: VS, fragmentShader: GLASS_FS(lamp), transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }));
    // (its grain along it, as the straight of it has)
    const along = (g, w) => { const U = g.attributes.uv; for (let i = 0; i < U.count; i++) U.setXY(i, U.getY(i) * w / 300, U.getX(i) * 600 / 900); return g; };
    const mid = (x0 + x1) / 2, inv = toW.clone().invert(), leaves = [];
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.matrixAutoUpdate = false; grp.add(g); into = g;
      const jx = s < 0 ? x0 : x1, side = (d, w) => (s < 0 ? [jx + d, jx + d + w] : [jx - d - w, jx - d]), half = s < 0 ? [x0, mid] : [mid, x1];
      const pts = s < 0 ? archPts.slice(0, ARCH / 2 + 1) : archPts.slice(ARCH / 2), bars = Quads();
      const bar = (xs, zs) => bars.box(xs, fy, zs, ['x0', 'x1', 'y0', 'y1', 'z0', 'z1'], (f, p) => p.map(([px, py, pz]) => [(px + py) / 300, pz / 900]));
      bar(side(0, 20), [z0, spring]); bar(half, [z0, z0 + 24]);
      add(bars.geo(), sashM, -12);
      // (what runs round the arch: a section standing toward the room from the plane y, o out from the opening's edge)
      add(along(round_(pts, profile([-20, fy[0] - fy[1]], 0, [-20, 0], 0, [0, 0]), fy[0]), 48), sashM, -12);
      box(side(18, 6.5), [fy[0] - 1, fy[0] + 4], [z0 + 22, spring], glazeFillet, -12);
      add(round_(pts, profile([-24.5, -4], 0, [-24.5, 1], 0, [-18, 1]), fy[0]), glazeFillet, -12);
      box([Math.max(half[0], x0 + 18), Math.min(half[1], x1 - 18)], [fy[0] - 1, fy[0] + 4], [z0 + 22, z0 + 28.5], glazeFillet, -12);
      // (where they meet, a lever of cast brass to each: a rose on the glass, a neck, the handle swelling to the hand and turned over at its end)
      {
        const hx = mid + s * 27, hz = z0 + 1005, gy = fy[1] - 5, turned = (prof) => new THREE.LatheGeometry(prof.map(([q, h]) => new THREE.Vector2(q, h)), 28).rotateX(Math.PI).translate(hx, gy, hz);
        const way = new THREE.CatmullRomCurve3([[0, -20, 0], [0, -34, 0], [6, -42, 0], [22, -44, 1], [48, -44, 3.5], [74, -43, 2], [90, -41, -3], [96, -38, -9], [91, -36.5, -13]].map(([x, y, z]) => new THREE.Vector3(hx + s * x, gy + y, hz + z)), false, 'centripetal');
        const N = 60, R = 14, tube = new THREE.TubeGeometry(way, N, 1, R), P = tube.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
        const thick = (t) => 5.2 + 3 * Math.exp(-(((t - .58) / .17) ** 2)) - 1.7 * Math.exp(-(((t - .3) / .06) ** 2)) - 2.2 * clamp((t - .8) / .14, 0, 1) + 2.4 * clamp((t - .95) / .05, 0, 1);
        for (let i = 0; i <= N; i++) { way.getPointAt(i / N, c); for (let k = 0; k <= R; k++) { const q = i * (R + 1) + k; v.fromBufferAttribute(P, q).sub(c).multiplyScalar(thick(i / N)).add(c); P.setXYZ(q, v.x, v.y, v.z); } }
        tube.computeVertexNormals();
        add(joined([[turned([[0, 0], [21, 0], [21, 2], [19.5, 4], [17, 4.6], [15, 3.6], [13.5, 4.2], [12, 7], [8.5, 9], [7, 14], [6.4, 24], [0, 24]])], [tube],
          [new THREE.SphereGeometry(4.6, 16, 12).translate(hx + s * 90.5, gy - 36.5, hz - 13)]]), brass, -12);
      }
      const gx = [Math.max(half[0], x0 + 20), Math.min(half[1], x1 - 20)], u = (x) => (x - x0) / (x1 - x0);
      add(quad([[gx[0], fy[1] - 4, z1 - 20], [gx[1], fy[1] - 4, z1 - 20], [gx[1], fy[1] - 4, z0 + 24], [gx[0], fy[1] - 4, z0 + 24]], [[u(gx[0]), 1], [u(gx[1]), 1], [u(gx[1]), 0], [u(gx[0]), 0]]), glass, -11);
      leaves.push([g, s, jx]);
    }
    into = grp;
    out.glass = glass;
    // k: 0 shut, 1 stood open against the wall outside
    let ajar = -1;
    out.doors = (k) => {
      if (k === ajar) return; ajar = k;
      for (const [g, s, jx] of leaves) {
        g.matrix.copy(toW).multiply(new THREE.Matrix4().makeTranslation(jx, fy[1], 0)).multiply(new THREE.Matrix4().makeRotationZ(-s * k * 3.05))
          .multiply(new THREE.Matrix4().makeTranslation(-jx, -fy[1], 0)).multiply(inv);
        g.matrixWorldNeedsUpdate = true;
      }
      glass.uniforms.opacity.value = 1 - Math.min(1, k * 4);
    };
    out.doors(0);
    // (slim refined walnut architrave with a delicate brass outer bead)
    const arch = profile([0, 0], [0, 10], 0, hump([3, 10], [11, 10], 4), 0, [14, 7], ogee([14, 7], [30, 14]), 0, [34, 12], [38, 0]);
    add(moulding([[x0, z0], ...archPts, [x1, z0]], arch, (x, z, o, h, m) => [x + o * m[0] * -1, Yw - h, z + o * m[1] * -1]), mahog, -12);
  }

  // ---------------------------------------------------------------- the balcony before it
  // Out of doors, so none of the room's light on it: paved, a grille of wrought iron round it (ironwork.js), each side of it a few
  // layers deep; a small round table with the fern on it. (Its own group: the light bake leaves it out, tools/bake/export.mjs)
  const railM = [], openM = [], terraceG = new THREE.Group(); terraceG.userData.outside = true; grp.add(terraceG);
  const openAir = (tex, o = {}) => { const m = own(openMaterial(tex, o)); openM.push(m); return m; };
  {
    into = terraceG;
    const B = ROOM.balcony, back = Yw + ROOM.deep, Y = back + B.deep, X = B.half, W = X, H = W / GRILLE.ratio, Z = Zf + 120;
    const tex = own(grilleTexture(() => document.dispatchEvent(new Event('parrotchange'))));
    const sides = [];
    // (a whole one before one, half of one on either hand: nothing standing up in the middle of the view)
    for (const [a, b, ua, ub] of [[-X, -X / 2, .5, 1], [-X / 2, X / 2, 0, 1], [X / 2, X, 0, .5]]) sides.push([[a, Y], [b, Y], [0, 1], ua, ub]);
    const u1 = (B.deep - 40) / W;
    sides.push([[-X, back + 40], [-X, Y], [-1, 0], 0, u1], [[X, Y], [X, back + 40], [1, 0], 1 - u1, 1]);
    for (let l = 5; l >= 0; l--) {                       // (from the back to the face)
      const m = own(grilleMaterial(tex, l > 0)), Q = Quads(); railM.push(m);
      for (const [a, b, n, ua, ub] of sides) { const p = ([x, y], z) => [x + n[0] * l * 3, y + n[1] * l * 3, z]; Q.add([p(a, Z + H), p(b, Z + H), p(b, Z), p(a, Z)], [[ua, 1], [ub, 1], [ub, 0], [ua, 0]]); }
      add(Q.geo(), m, -11.2 + (5 - l) * .01);
      // (every layer's depth, not the face's alone: the ones behind it, taken for the city seen through them, went with the city as the head moved)
      add(Q.geo(), own(grilleDepth(tex)), -11.1);
    }
    // (its hand rail, foot rail and posts: of the same iron as the grille, a length of its own upper bar; the hand rail rounded over, the sky along its back)
    const one = (...c) => { const t = own(new THREE.DataTexture(new Uint8Array([...c, 255]), 1, 1)); t.needsUpdate = true; return t; };
    const bar = once('railBar', () => { const [c, x] = canvas(1024, 16, 1), t = T(c, { repeat: true }); x.fillStyle = 'rgb(70,60,54)'; x.fillRect(0, 0, 1024, 16); t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.anisotropy = 8;
      grilleImage((img) => { x.drawImage(img, 60, 8, 1400, 14, 0, 0, 1024, 16); t.needsUpdate = true; }); return t; });
    const iron = openAir(bar, { tint: [1.05, 1.05, 1.05], nor: one(128, 128, 255), arm: one(255, 178, 80) });
    const course = (prof, order) => {                    // (a moulding run round the three sides, mitred at the corners; prof: [out, up] mm)
      const P = [[-X, back + 4], [-X, Y + 6], [X, Y + 6], [X, back + 4]], O = [[-1, 0], [-1, 1], [1, 1], [1, 0]], Q = Quads(); let s0 = 0;
      const lens = prof.map((p, i) => (i ? Math.hypot(p[0] - prof[i - 1][0], p[1] - prof[i - 1][1]) : 0)).map((d, i, a) => a.slice(0, i + 1).reduce((q, e) => q + e, 0));
      for (let i = 0; i < 3; i++) {
        const L = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]);
        Q.grid(prof.length - 1, 1, (u, v) => { const [o, z] = prof[u], [px, py] = P[i + v], [ox, oy] = O[i + v]; return [[px + ox * o, py + oy * o, z], [(s0 + v * L) / 1088, lens[u] / 10.9]]; });
        s0 += L;
      }
      add(Q.geo(), iron, order);
    };
    const over = Array.from({ length: 13 }, (_, i) => { const t = Math.PI * i / 12; return [-Math.cos(t) * 24 * (1 - .12 * Math.sin(t) ** 8), Z + H + 7 + Math.sin(t) ** .7 * 19]; });
    course([[-19, Z + H], [-24, Z + H + 2], ...over, [24, Z + H + 2], [19, Z + H], [-19, Z + H]], -11.3);
    course([[-12, Z - 16], [-12, Z], [12, Z], [12, Z - 16], [-12, Z - 16]], -11.3);
    for (const x of [-X, -X / 2, X / 2, X]) box([x - 13, x + 13], [Y - 5, Y + 21], [Zf - 20, Z + H], iron, -11.3);
    // (the paving, its stone edge past the rail, nothing under it but the garden far below)
    const stone = openAir(pbrHas('terrace') ? forever('terrace', () => { const t = T(pbrCanvas('terrace', { w: 2048, h: 2048, contrast: 1 }), { repeat: true }); t.anisotropy = 16; return t; }) : flatTex('terraceFlat', '158,149,132'), {});
    const E = 70, zf = Zf - 20;
    add(quad([[-X - E, Y + E, zf], [X + E, Y + E, zf], [X + E, back - 20, zf], [-X - E, back - 20, zf]], [[(-X - E) / 2000, (Y + E) / 2000], [(X + E) / 2000, (Y + E) / 2000], [(X + E) / 2000, back / 2000], [(-X - E) / 2000, back / 2000]]), stone, -11.4);
  }
  into = grp;

  // ---------------------------------------------------------------- pictures in gilt frames
  const frameGold = profile([0, 0], [0, 9], 0, [1.2, 10.4], 0, hump([1.2, 10.4], [3.6, 10.4], 1.5), 0, [4, 9.4], 0, ogee([4, 9.4], [7.4, 13.8]), ogee([7.4, 13.8], [11.2, 6.8]), 0, [11.8, 6.8], 0, hump([11.8, 6.8], [13, 6.8], .9), 0, [13, 4.4]);
  const slip = profile([13, 4.4], [16.2, 4.4], 0, [16.2, 4.4], [16.2, 5.2], round([16.2, 5.2], [17.6, 3.6]), 0, [17.8, 2.6]);
  // (old gilding: duller than new, the red bole showing through where it has worn)
  const frameTex = once('frameOld', () => { const [c, x] = canvas(192, 64, 2); const g = x.createLinearGradient(0, 0, 192, 0); g.addColorStop(0, 'rgb(150,116,66)'); g.addColorStop(.5, 'rgb(168,134,80)'); g.addColorStop(1, 'rgb(146,112,64)'); x.fillStyle = g; x.fillRect(0, 0, 192, 64); const r = rng(77); for (let i = 0; i < 700; i++) { const k = r(); x.fillStyle = k < .45 ? `rgba(70,44,18,${.1 + r() * .22})` : k < .6 ? `rgba(122,52,30,${.12 + r() * .2})` : `rgba(240,214,150,${.07 + r() * .16})`; x.beginPath(); x.ellipse(r() * 192, r() * 64, .4 + r() * 2.4, .3 + r() * .9, r() * 3, 0, 7); x.fill(); } grain(x, 192, 64, 14); return T(hollowed(c, frameGold, .36), { repeat: true }); });
  const ebon = once('ebon', () => T(plankOf(256, 32, [34, 18, 11], 53, false), { repeat: true }));
  // (drawn on plainer sections, their turnings' light from their normals: they glinted on and off)
  const goldBody = plainer(frameGold, [[0, 0], [0, 9], [2.4, 11.6], [4, 9.4], [7.4, 13.8], [11.2, 6.8], [13, 6.8], [13, 4.4]]);
  const slipBody = plainer(slip, [[13, 4.4], [16.2, 4.4], [17, 4.9], [17.8, 2.6]]);
  const goldRelief = once('frameRelief', () => T(normalsOf(frameGold))), slipRelief = once('slipRelief', () => T(normalsOf(slip)));
  // (the frame's ogee carved with acanthus: the scroll and flower from the foot of the Kronprinzenwerk's
  // board (binding.js), it and its mirror end to end along the frame, raised out of a sunk ground; its
  // light baked in from the top left, as the room's falls on the wall)
  const frameAcanthus = hasBinding() && once('frameKpw', () => {
    const W = 1024, H = 256, [c, x] = canvas(W, H, 1);
    x.drawImage(frameTex.image, 0, 0, W, H);
    const src = bindingFrame(), sw = src.width, sh = src.height;
    const sx = Math.round(sw * .115), sy = Math.round(sh * .826), cw = Math.round(sw * .22), ch = Math.round(sh * .06);
    const v0 = goldBody.v[3], v1 = goldBody.v[5], y0 = Math.round(v0 * H), bh = Math.round((v1 - v0) * H);
    const pw = Math.round(cw * bh / ch), n = Math.max(2, Math.round(W / pw / 2) * 2), uw = W / n;
    const [pc, px] = canvas(W, bh, 1);
    for (let i = 0; i < n; i++) {
      px.save(); px.translate(i * uw + (i % 2 ? uw : 0), 0); px.scale(i % 2 ? -1 : 1, 1);
      px.drawImage(src, sx, sy, cw, ch, 0, 0, uw, bh); px.restore();
    }
    const pd = px.getImageData(0, 0, W, bh).data, hgt = new Float32Array(W * bh);
    for (let i = 0; i < W * bh; i++) {                          // (raised where the leaf is: gold over its black)
      const a = pd[i * 4 + 3] / 255, l = (pd[i * 4] + pd[i * 4 + 1] + pd[i * 4 + 2]) / 765;
      hgt[i] = a * Math.min(1, Math.max(0, (l - .18) / .4));
    }
    const base = x.getImageData(0, y0, W, bh), d = base.data;
    for (let yy = 0; yy < bh; yy++) for (let xx = 0; xx < W; xx++) {
      const i = yy * W + xx, h = hgt[i];
      const g = (hgt[Math.max(0, yy - 1) * W + Math.max(0, xx - 1)] - hgt[Math.min(bh - 1, yy + 1) * W + Math.min(W - 1, xx + 1)]);
      const edge = Math.min(1, Math.min(yy, bh - 1 - yy) / 6);
      const k = (1 - edge) + edge * ((.36 + .9 * h) * (1 + 1.8 * g));   // (the ground sunk and darker; the leaf lit on its upper sides)
      for (let q = 0; q < 3; q++) d[i * 4 + q] = Math.max(0, Math.min(255, d[i * 4 + q] * k + (g > .1 ? 70 * g : 0) + 26 * h * [1, .86, .55][q]));
    }
    x.putImageData(base, 0, y0);
    return T(c, { repeat: true });
  });
  const shadowTex = once('frameShadow', () => { const [c, x] = canvas(64, 80, 1); x.filter = 'blur(4px)'; x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(6, 6, 52, 68); return T(c); });
  // the shade the slip's rebate casts onto the canvas about its edge, deepest under the top and the
  // left (the light from above and the left): the canvas met the slip in a hard bright line, which
  // crept pixel by pixel as the head moved (k: the picture's px to a mm)
  function rebated(src, k) {
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const x = c.getContext('2d'); x.drawImage(src, 0, 0);
    const W = c.width, H = c.height;
    for (const [x0, y0, x1, y1, mm, a] of [[0, 0, 0, 1, 9, .9], [0, 0, 1, 0, 7, .85], [0, 1, 0, 0, 4, .75], [1, 0, 0, 0, 4, .75]]) {
      const d = mm * k, g = x.createLinearGradient(x0 * W, y0 * H, x0 * W + (x1 - x0) * d, y0 * H + (y1 - y0) * d);
      for (const [t, f] of [[0, 1], [.25, .7], [.55, .3], [1, 0]]) g.addColorStop(t, `rgba(10,6,3,${a * f})`);
      x.fillStyle = g; x.fillRect(0, 0, W, H);
    }
    return c;
  }
  // the painting inside a black fillet blocked in gold as the Kronprinzenwerk's boards are (binding.js): a
  // gold rule, the band of rosettes on black, a gold rule, a rosette at each corner; then a fine gold
  // fillet at the canvas's edge. k: canvas px a mm. The painting cropped a little to keep its shape
  function banded(src, k) {
    const W = src.width, H = src.height, c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'), b = Math.round(19 * k), r = Math.max(1, Math.round(1.1 * k));
    const G = x.createLinearGradient(0, 0, W, H);
    for (const [t, col] of [[0, '#8a6a2a'], [.3, '#e3c477'], [.55, '#b08a3e'], [.8, '#efd58e'], [1, '#8a6a2a']]) G.addColorStop(t, col);
    x.fillStyle = '#0e0a08'; x.fillRect(0, 0, W, H);
    const bw = b - 2 * r, bh = Math.round(bw * .62), y0 = r + (bw - bh) / 2;          // (the band, a little narrower than the fillet)
    // the band along each side (drawn along the top, turned for the others)
    for (const [tx, ty, rot, len] of [[0, 0, 0, W], [W, 0, Math.PI / 2, H], [W, H, Math.PI, W], [0, H, -Math.PI / 2, H]]) {
      x.save(); x.translate(tx, ty); x.rotate(rot);
      x.fillStyle = G; x.fillRect(b, y0 + bh * .12, len - 2 * b, bh * .76);            // (the leaf under it: the scan's band is its blocking alone)
      for (let u = b; u < len - b; u += bh * 3.2) bindBand(x, u, y0, Math.min(bh * 3.2, len - b - u), bh);
      x.restore();
    }
    x.strokeStyle = G; x.lineWidth = r;
    x.strokeRect(r / 2, r / 2, W - r, H - r);
    x.strokeRect(b - r / 2, b - r / 2, W - 2 * b + r, H - 2 * b + r);
    for (const [cx, cy] of [[b / 2, b / 2], [W - b / 2, b / 2], [W - b / 2, H - b / 2], [b / 2, H - b / 2]]) rosette(x, cx, cy, bw * .42, G);
    // the painting within, cropped to the opening's shape
    const iw = W - 2 * b, ih = H - 2 * b, a = Math.max(iw / W, ih / H), sw = iw / a, sh = ih / a;
    x.drawImage(src, (W - sw) / 2, (H - sh) / 2, sw, sh, b, b, iw, ih);
    x.strokeStyle = G; x.lineWidth = Math.max(1, .7 * k); x.strokeRect(b + .5, b + .5, iw - 1, ih - 1);
    return c;
  }
  // a picture fastened flat to the wall: its middle (mm); the painting (key, or the study's own kind
  // where the key's is not there) and its largest size within the frame; facing 'front' (on the window
  // wall) or 'east' (on the side wall or the chimney breast, facing into the room); s: how bold the frame
  function picture(at, key, kind, iw, ih, facing = 'front', s = 3) {
    const carved = facing === 'east' && hasFrame();                // (the landscapes in the carved frame, frame.js)
    const bmp = gallery?.[key], i = carved ? railMm() : 17.8 * s;
    let pw = iw, ph = ih;
    if (bmp) { const a = bmp.width / bmp.height; if (a > iw / ih) ph = iw / a; else pw = ih * a; }
    const w = pw + 2 * i, h = ph + 2 * i;
    const M = toW.clone().multiply(new THREE.Matrix4().makeTranslation(...at)).multiply(new THREE.Matrix4().makeRotationZ(facing === 'east' ? Math.PI / 2 : 0));
    // (on the window wall, lit from the window's side of it: the day's light and the sconce's)
    const side = facing === 'front' && at[0] < 0 ? -1 : 1;
    const L = new THREE.Vector3(...(facing === 'east' ? [.55, .45, .7] : [-.35 * side, -.75, .56])).normalize();
    const lit = (tex, o) => { const m = mat(tex, { opaque: true, ...o }); m.uniforms.L.value.copy(L); return m; };
    // (its shadow, cast down and away from that light)
    add(quad([[-w * .62 + 14 * side, -1, h * .62 - 20], [w * .62 + 14 * side, -1, h * .62 - 20], [w * .62 + 14 * side, -1, -h * .62 - 20], [-w * .62 + 14 * side, -1, -h * .62 - 20]]), surf(shadowTex, { depthWrite: false, painted: 1 }), -9, M);
    const rect = [[-w / 2, -h / 2], [-w / 2, h / 2], [w / 2, h / 2], [w / 2, -h / 2]];
    const wallAt = (x, z, o, hh, m) => [x + o * s * m[0], -2 - hh * s, z + o * s * m[1]];
    const got = () => document.dispatchEvent(new Event('parrotchange'));
    if (carved) add(frameGeo(pw, ph).translate(0, -1, 0), once('carvedGilt', () => own(makePbrMat(LU, loadPbrTex(FRAME_TEX, { straight: true, onLoad: got }), {
      norMap: loadPbrTex(FRAME_NOR, { normal: true, onLoad: got }), norGL: true, norStr: .9, tint: [1.04, .96, .81], metal: .5, rough: .42, alphaCut: .05 }))), -7, M);
    else add(moulding(rect, goldBody.pr, wallAt, { closed: true, uvL: 300, v: goldBody.v, frame: true }), lit(frameAcanthus || frameTex, { k: .55, lo: .34, gloss: .7, rough: .4, metal: .85, relief: goldRelief }), -7, M);
    if (!carved) add(moulding(rect, slipBody.pr, wallAt, { closed: true, uvL: 200, v: slipBody.v, frame: true }), lit(ebon, { k: .5, gloss: .8, rough: .3, f0: .045, relief: slipRelief }), -7, M);
    // (sunK: the low sun full on it, its painted sky was a white patch)
    const tex = bmp ? forever('painting|' + key, () => { const t = T(rebated(hasBinding() && !carved ? banded(bmp, bmp.width / pw) : bmp, bmp.width / pw)); t.anisotropy = 8; return t; })
      : once('picture|' + kind, () => T(rebated(keep(`picture|${kind}|${pw | 0}|${ph | 0}`, () => paintingCanvas(canvas, grain, rng, kind, Math.round(pw / 1.6), Math.round(ph / 1.6))), Math.round(pw / 1.6) / pw)));
    add(quad([[-pw / 2, -2 - 2.4 * s, ph / 2], [pw / 2, -2 - 2.4 * s, ph / 2], [pw / 2, -2 - 2.4 * s, -ph / 2], [-pw / 2, -2 - 2.4 * s, -ph / 2]]), lit(tex, { k: .34, lo: .55, gloss: .35, rough: .3, f0: .035, sunK: .3 }), -6, M);
    return h;                                                   // (its frame's height)
  }
  // (Austrian Habsburg companion portraits flanking the grand window: Emperor Karl I on the left,
  // Empress Zita on the right, both 1917 oil portraits by Theodor Mayerhofer, §7.1)
  // over each, on the head of its frame, a carved and gilt crest (crest.js) and its shadow on the wall
  function portraitCrest(at, fh) {
    const cr = makeCrest(rng(41));
    const M = toW.clone().multiply(new THREE.Matrix4().makeTranslation(at[0], at[1], at[2] + fh / 2));
    const [x0, x1] = cr.x, [z0, z1] = cr.z, off = at[0] < 0 ? -12 : 12;
    add(quad([[x0 + off, -1, z1 - 15], [x1 + off, -1, z1 - 15], [x1 + off, -1, z0 - 15], [x0 + off, -1, z0 - 15]]), surf(once('crestShadow', () => T(cr.shadow)), { depthWrite: false, painted: 1 }), -8, M);
    const m = mat(once('crestGilt', () => { const t = T(cr.map); t.anisotropy = 8; return t; }), { k: .56, lo: .34, gloss: .72, rough: .36, metal: .86 });
    m.uniforms.L.value.set(-.35, -.75, .56).normalize();
    add(cr.geo.translate(0, -27, 0), m, -6, M);
  }
  // (clear of the candles beside them, seen from the desk)
  for (const [x, key, kind] of [[-1058, 'karl', 'peaks'], [1058, 'zita', 'park']]) {
    const at = [x, Yw, 650];
    portraitCrest(at, picture(at, key, kind, 324, 424, 'front', 2.3));
  }

  // ---------------------------------------------------------------- wall candle sconces flanking the window (ISSUE-09)
  // Refined Austrian Baroque cartouche brass sconces with bevelled reflector shield, scrolled acanthus arm,
  // scalloped drip bobeche, cupped beeswax taper with melted wax drips, dark curved wick, warm wax-top glow,
  // and layered teardrop flame — paired with analytical sconceLight() in ROOM_GLSL illuminating Karl & Zita.
  const candles = [];
  const wicks = [];
  const waxGlows = [];
  {
    // (wax: warm ivory, a little darker and yellower low down, paler where the light comes through at the top)
    const wax = mat(once('waxTex', () => T(keep('waxTaper', () => {
      const [c, x] = canvas(64, 256, 1), g = x.createLinearGradient(0, 0, 0, 256);
      for (const [t, col] of [[0, 'rgb(243,226,180)'], [.14, 'rgb(232,210,160)'], [.6, 'rgb(220,193,138)'], [1, 'rgb(204,173,116)']]) g.addColorStop(t, col);
      x.fillStyle = g; x.fillRect(0, 0, 64, 256);
      const r = rng(5); for (let i = 0; i < 260; i++) { x.fillStyle = r() < .5 ? `rgba(150,112,60,${.03 + r() * .07})` : `rgba(255,246,214,${.04 + r() * .08})`; x.beginPath(); x.ellipse(r() * 64, r() * 256, .5 + r() * 2, 2 + r() * 12, 0, 0, 7); x.fill(); }
      return c;
    }))), { k: .5, lo: .46, gloss: .32, rough: .46, opaque: true });
    const wickMat = () => own(new THREE.ShaderMaterial({
      uniforms: { k: { value: 0 } }, vertexShader: VS_UV,
      fragmentShader: `uniform float k; varying vec2 vUv; void main() {
        // (unlit, a charred thread; burning, it glows through its whole length — a wick left black at the foot of
        // the flame read as a dark spot there)
        vec3 dark = mix(vec3(0.16, 0.11, 0.07), vec3(0.07, 0.045, 0.03), smoothstep(0.25, 0.7, vUv.x));
        vec3 lit = mix(vec3(0.62, 0.36, 0.14), vec3(1.0, 0.62, 0.22), smoothstep(0.2, 0.9, vUv.x));
        gl_FragColor = vec4(mix(dark, lit, clamp(k * 1.25, 0.0, 1.0)), 1.0); }`,
    }));
    const brassMap = once('sconceBrassTex', () => {
      // (the scan's own mean is a dull brown, 61 50 28: under a candle the whole sconce, the drip pan
      // most, came out as a black patch. Its grain kept, its colour that of polished brass)
      const scanned = pbrCanvas('brass', { w: 256, h: 256, tone: [184, 132, 70], contrast: .55 });
      return T(scanned || keep('sconceBrassFallback', () => { const [c, x] = canvas(64, 64, 1); x.fillStyle = '#c09852'; x.fillRect(0, 0, 64, 64); grain(x, 64, 64, 12); return c; }), { repeat: true });
    });
    const sconceBrass = mat(brassMap, { solid: true, k: .52, lo: .38, gloss: .88, rough: .30, metal: .92, lift: .08, opaque: true });
    const panBrass = mat(brassMap, { solid: true, k: .52, lo: .5, gloss: 1, rough: .26, metal: .92, lift: .4, opaque: true });
    const mirrorBrass = mat(flatTex('sconceMirror2', '178,136,70'), { solid: true, k: .42, lo: .46, gloss: 1.1, rough: .22, metal: .96, opaque: true });
    for (const sx of ROOM.sconces) {
      const sz = 620, sy = Yw - 10, out = 56;      // (the candle's stand out from the wall: farther, it stood
      // over the portrait beside it, seen from across the room)
      // Stepped Austrian Baroque oval cartouche backplate + bevelled reflector + crown crest + drop finial
      // (their faces to the room: a cylinder's axis already runs along y)
      const bpOuter = new THREE.CylinderGeometry(34, 28, 7, 40); bpOuter.scale(.76, 1, 1.65); bpOuter.translate(sx, sy + 5, sz);
      add(bpOuter, sconceBrass, -9);
      const bpRim = new THREE.TorusGeometry(28, 3.6, 10, 40); bpRim.scale(.76, 1.62, .7); bpRim.rotateX(Math.PI / 2); bpRim.translate(sx, sy + 1, sz);
      add(bpRim, sconceBrass, -9);
      // (the reflector: a shallow dish of polished brass, its middle sunk, a bead round it)
      const bpReflect = new THREE.SphereGeometry(23, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2); bpReflect.scale(.72, .2, 1.54); bpReflect.rotateX(Math.PI); bpReflect.translate(sx, sy + 1.5, sz);
      add(bpReflect, mirrorBrass, -9);
      const bpBead = new THREE.TorusGeometry(20, 1.4, 8, 40); bpBead.scale(.74, 1.56, 1); bpBead.rotateX(Math.PI / 2); bpBead.translate(sx, sy - 1, sz);
      add(bpBead, sconceBrass, -9);
      // Top finial crown & bottom urn pendant
      add(new THREE.LatheGeometry([[0, 0], [11, 2], [14, 9], [8, 16], [11, 23], [6, 30], [0, 34]].map(([r, h]) => new THREE.Vector2(r, h)), 18).rotateX(Math.PI / 2).translate(sx, sy + 1, sz + 48), sconceBrass, -9);
      add(new THREE.LatheGeometry([[0, 0], [5, 5], [9, 13], [6, 22], [9, 27], [0, 29]].map(([r, h]) => new THREE.Vector2(r, h)), 18).rotateX(-Math.PI / 2).translate(sx, sy + 1, sz - 48), sconceBrass, -9);
      // Curved Baroque S-scroll arm with decorative collar & lower scroll brace
      const arm = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, sy + 1, sz - 12),
        new THREE.Vector3(sx, sy - out * .38, sz - 36),
        new THREE.Vector3(sx, sy - out * .83, sz - 22),
        new THREE.Vector3(sx, sy - out, sz + 2),
        new THREE.Vector3(sx, sy - out, sz + 18),
      ]);
      add(new THREE.TubeGeometry(arm, 36, 4.4, 12), sconceBrass, -9);
      const brace = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, sy, sz - 32),
        new THREE.Vector3(sx, sy - out * .3, sz - 44),
        new THREE.Vector3(sx, sy - out * .6, sz - 28),
      ]);
      add(new THREE.TubeGeometry(brace, 18, 2.6, 8), sconceBrass, -9);
      add(new THREE.SphereGeometry(8.5, 16, 12).translate(sx, sy - 2, sz - 12), sconceBrass, -9);
      // Wide turned & fluted drip pan (bobeche) + candle socket
      const bobeche = [[0, 0], [7, 0], [9, 6], [24, 9], [30, 14], [28, 16], [20, 13], [13.5, 15], [14, 30], [16.5, 33], [14.5, 35], [11, 33], [0, 24]];
      add(new THREE.LatheGeometry(bobeche.map(([r, h]) => new THREE.Vector2(r, h)), 32).rotateX(Math.PI / 2).translate(sx, sy - out, sz + 6), panBrass, -9);
      // a beeswax taper of one piece: its rim burnt down unevenly about a sunk pool, what has run
      // over it standing on its sides in a few thickening streaks (waxTaper)
      const cy = sy - out;
      add(waxTaper(10.2, 8.9, 26, 130, sx > 0 ? 2.1 : 0.4).translate(sx, cy, sz + 10), wax, -9);
      // the wick, curling over: charred, the flame's light on its foot, its end aglow while it burns
      const wickC = new THREE.CatmullRomCurve3([new THREE.Vector3(sx, cy, sz + 132), new THREE.Vector3(sx + .7, cy - .4, sz + 139), new THREE.Vector3(sx + 2, cy - 1, sz + 143)]);
      const wickM = wickMat();
      add(new THREE.TubeGeometry(wickC, 8, .75, 6), wickM, -8);
      wicks.push(wickM);
      // Subtle translucent warm subsurface glow on the upper 24 mm of wax when lit
      const wGlow = own(new THREE.ShaderMaterial({
        uniforms: { k: { value: 0 } },
        // (depth test off: the runs of wax stand out 2–2.7 mm, through the shell, and came out as dark streaks down the lit
        // candle; nothing stands between it and the eye that is drawn before it)
        vertexShader: VS_UV, transparent: true, depthWrite: false, depthTest: false,
        fragmentShader: 'uniform float k; varying vec2 vUv; void main() { float g = smoothstep(0.0, 1.0, vUv.y); gl_FragColor = vec4(vec3(1.0, 0.56, 0.16) * g * k * 0.65, g * k * 0.25); }',
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      }));
      // (the glow as far down as the wax the flame warms, a long fade: it stopped 28 mm under the rim, and under that
      // the wax, unlit at night, showed as a dark band across the candle; to the rim's top, its teeth were dark too)
      add(new THREE.CylinderGeometry(9.8, 10.8, 79.5, 22, 1, true).rotateX(Math.PI / 2).translate(sx, cy, sz + 99.75), wGlow, -8);
      waxGlows.push(wGlow);
      const flame = makeFlame([sx, cy, sz + 139]);
      own(flame.mat);
      add(flame.mesh.geometry, flame.mat, -5);
      candles.push(flame);
    }
  }

  // ---------------------------------------------------------------- left wall: mounted 19th-century historical world map (§7.3)
  // Full-wall copperplate map between turned walnut rollers with brass finials; upgraded with live
  // high-res interactive historical GeoJSON canvas in web/worldmap.js (mapCanvasTex hook).
  let mapMat = null;
  if (!MAP_ON) {
    picture([Xl, ROOM.hearth, 700], 'wivenhoe', 'park', 1150, 622, 'east', 3);
    // (Bellotto's Vienna from the Belvedere, over the bust)
    if (gallery?.bellotto) picture([Xl, -1920, 884], 'bellotto', 'park', 700, 441, 'east', 2.8);
  } else {
    const M = ROOM.map, mx = Xl + 14, mw = M.y1 - M.y0, mh = M.z1 - M.z0;
    const initMapTex = once('wallMapBase', () => {
      const [c, x] = canvas(1024, 600, 1);
      // Warm antique copperplate parchment base until worldmap.js paints the live map
      const g = x.createRadialGradient(512, 300, 60, 512, 300, 560);
      g.addColorStop(0, '#eadec1'); g.addColorStop(1, '#cbb68c');
      x.fillStyle = g; x.fillRect(0, 0, 1024, 600);
      x.strokeStyle = 'rgba(72,50,24,.55)'; x.lineWidth = 4; x.strokeRect(18, 18, 988, 564);
      x.lineWidth = 1.5; x.strokeRect(28, 28, 968, 544);
      x.strokeStyle = 'rgba(92,70,40,.2)'; x.lineWidth = .8;
      for (let i = 1; i < 12; i++) { x.beginPath(); x.moveTo(28 + i * 968 / 12, 28); x.lineTo(28 + i * 968 / 12, 572); x.stroke(); }
      for (let j = 1; j < 6; j++) { x.beginPath(); x.moveTo(28, 28 + j * 544 / 6); x.lineTo(996, 28 + j * 544 / 6); x.stroke(); }
      x.fillStyle = 'rgba(54,36,18,.8)'; x.font = '600 28px Baskerville, Georgia, serif'; x.textAlign = 'center';
      x.fillText('ORBIS TERRARUM · 1815', 512, 74);
      grain(x, 1024, 600, 12);
      const t = T(c); t.anisotropy = 8; return t;
    });
    // Wall shadow behind the hanging map
    add(quad([[Xl + 2, M.y0 - 20, M.z1 + 14], [Xl + 2, M.y1 + 20, M.z1 + 14], [Xl + 2, M.y1 + 20, M.z0 - 28], [Xl + 2, M.y0 - 20, M.z0 - 28]]),
      surf(shadowTex, { depthWrite: false }), -12);
    mapMat = surf(initMapTex, { amb: .36, gloss: .14, rough: .62, winK: .7 });
    add(quad([[mx, M.y0, M.z1], [mx, M.y1, M.z1], [mx, M.y1, M.z0], [mx, M.y0, M.z0]], [[0, 0], [1, 0], [1, 1], [0, 1]]), mapMat, -9);
    // Turned walnut rollers top & bottom + brass finials + hanging brass rod
    for (const rz of [M.z1 + 14, M.z0 - 14]) {
      const rod = new THREE.CylinderGeometry(16, 16, mw + 60, 24);
      rod.translate(mx + 6, (M.y0 + M.y1) / 2, rz);
      add(rod, mahog, -8);
      for (const [ry, dir] of [[M.y0 - 30, -1], [M.y1 + 30, 1]]) {
        const fin = new THREE.LatheGeometry([[0, 0], [17, 0], [18, 8], [12, 12], [20, 22], [22, 32], [16, 42], [6, 50], [0, 54]].map(([r, h]) => new THREE.Vector2(r, h)), 20);
        if (dir < 0) fin.rotateX(Math.PI);
        fin.translate(mx + 6, ry, rz);
        add(fin, brass, -8);
      }
    }
    // Brass hanging cord & finial hook above map center
    const cy = (M.y0 + M.y1) / 2;
    for (const sy of [M.y0 + 180, M.y1 - 180]) {
      const cord = new THREE.CatmullRomCurve3([new THREE.Vector3(mx + 6, sy, M.z1 + 14), new THREE.Vector3(mx + 2, cy, M.z1 + 110)]);
      add(new THREE.TubeGeometry(cord, 12, 2.2, 6), brass, -9);
    }
    add(new THREE.SphereGeometry(12, 14, 10).translate(mx + 2, cy, M.z1 + 112), brass, -8);
  }

  // ---------------------------------------------------------------- scanned Baroque gilded Habsburg easel portrait of Otto von Habsburg (ISSUE-06)
  // Real Poly Haven CC0 photogrammetry carved Baroque picture frame (fancy_picture_frame_02: 1K gilded
  // acanthus & fleuron relief + OpenGL tangent normal + roughness map) mounted with our archival
  // silver-gelatin Otto portrait inside a bevel-cut cotton rag passe-partout, specular glass pane,
  // burgundy velvet backing, and burnished brass easel strut!
  {
    const fx = 742, fy = 300, fw = 136, fh = 160, yaw = -.38;
    const fM = toW.clone().multiply(new THREE.Matrix4().makeTranslation(fx, fy, 0)).multiply(new THREE.Matrix4().makeRotationZ(yaw));
    const notify = () => document.dispatchEvent(new Event('parrotchange'));

    // Archival silver-gelatin portrait set inside a bevel-cut ivory museum passe-partout mat
    const ottoBmp = gallery?.otto;
    const ottoTex = forever('painting|ottoFramedV3', () => {
      const Wp = 440, Hp = 560;
      const [c, x] = canvas(Wp, Hp, 1);
      // Warm museum cotton rag passe-partout mat
      x.fillStyle = '#e7dec9'; x.fillRect(0, 0, Wp, Hp);
      grain(x, Wp, Hp, 7);
      const mx = Math.round(Wp * .11), my = Math.round(Hp * .10);
      const pw = Wp - 2 * mx, ph = Hp - 2 * my;
      // Delicate inner gilt fillet around mat window
      x.strokeStyle = 'rgba(156,120,56,.82)'; x.lineWidth = 2.4;
      x.strokeRect(mx - 8, my - 8, pw + 16, ph + 16);
      // 45° cream bevel cut edge + crisp cast shadow onto portrait
      x.fillStyle = '#f6f0e2'; x.fillRect(mx - 3, my - 3, pw + 6, ph + 6);
      x.fillStyle = 'rgba(54,40,22,.45)'; x.fillRect(mx, my, pw, 4); x.fillRect(mx, my, 3.5, ph);
      if (ottoBmp) {
        const ar = ottoBmp.width / ottoBmp.height, tr = pw / ph;
        let sx = 0, sy = 0, sw = ottoBmp.width, sh = ottoBmp.height;
        if (ar > tr) { sw = sh * tr; sx = (ottoBmp.width - sw) / 2; }
        else { sh = sw / tr; sy = (ottoBmp.height - sh) * .24; }
        x.save(); x.beginPath(); x.rect(mx, my, pw, ph); x.clip();
        x.drawImage(ottoBmp, sx, sy, sw, sh, mx, my, pw, ph);
        x.globalCompositeOperation = 'multiply';
        x.fillStyle = 'rgb(236,225,204)'; x.fillRect(mx, my, pw, ph);
        x.globalCompositeOperation = 'source-over';
        const gT = x.createLinearGradient(0, my, 0, my + 14); gT.addColorStop(0, 'rgba(18,12,6,.48)'); gT.addColorStop(1, 'rgba(18,12,6,0)');
        x.fillStyle = gT; x.fillRect(mx, my, pw, 14);
        const gL = x.createLinearGradient(mx, 0, mx + 12, 0); gL.addColorStop(0, 'rgba(18,12,6,.36)'); gL.addColorStop(1, 'rgba(18,12,6,0)');
        x.fillStyle = gL; x.fillRect(mx, my, 12, ph);
        x.restore();
      } else {
        x.fillStyle = '#383028'; x.fillRect(mx, my, pw, ph);
      }
      const t = T(c); t.anisotropy = 8; return t;
    });

    const frameBaroqueMat = once('ottoBaroquePBR', () => {
      const diff = loadPbrTex('assets/polyhaven/fancy_picture_frame_02/textures/fancy_picture_frame_02_diff_1k.jpg', { onLoad: notify });
      const nor = loadPbrTex('assets/polyhaven/fancy_picture_frame_02/textures/fancy_picture_frame_02_nor_gl_1k.jpg', { normal: true, onLoad: notify });
      const rough = loadPbrTex('assets/polyhaven/fancy_picture_frame_02/textures/fancy_picture_frame_02_rough_1k.jpg', { onLoad: notify });
      return own(makePbrMat(LU, diff, {
        norMap: nor, norGL: true, roughMap: rough,
        tint: [1.08, 0.96, 0.78],
        metal: 0.78, rough: 0.65, norStr: 1.25,
      }));
    });
    const portraitMat = own(makePbrMat(LU, ottoTex, { rough: 0.62, metal: 0.0 }));
    const frameGlassMat = once('ottoGlassPBR', () => {
      const [c, x] = canvas(4, 4, 1); x.fillStyle = 'rgba(180,196,192,.06)'; x.fillRect(0, 0, 4, 4);
      return own(makePbrMat(LU, T(c), { rough: 0.04, glass: true, opacity: 0.16 }));
    });
    const velvetBackMat = own(makePbrMat(LU, flatTex('ottoBack', '58,22,26'), { rough: 0.85, sheen: 0.25 }));
    const easelBrassMat = own(makePbrMat(LU, flatTex('ottoEasel', '196,154,84'), { metal: 0.95, rough: 0.26 }));

    const frameGrp = new THREE.Group();
    frameGrp.matrixAutoUpdate = false;
    frameGrp.matrix.copy(fM);
    frameGrp.matrixWorldNeedsUpdate = true;
    grp.add(frameGrp);

    loadGLB('assets/models/frame_scanned.glb?v=4').then(({ parts }) => {
      for (const { name, geo } of parts) {
        let m = frameBaroqueMat, ord = 4;
        if (name === 'frame_portrait') { m = portraitMat; ord = 4; }
        else if (name === 'frame_glass') { m = frameGlassMat; ord = 5; }
        else if (name === 'frame_velvet') { m = velvetBackMat; ord = 3; }
        else if (name === 'frame_easel') { m = easelBrassMat; ord = 3; }
        const o = new THREE.Mesh(geo, m);
        o.frustumCulled = true;
        o.renderOrder = ord;
        frameGrp.add(o);
      }
      notify();
    }).catch((err) => console.warn('frame_scanned.glb load failed:', err));

    // Crisp contact + easel shadow on the walnut desk
    add(quad([[-fw * .56, 54, .4], [fw * .56, 54, .4], [fw * .56, -14, .4], [-fw * .56, -14, .4]]),
      surf(shadowTex, { depthWrite: false }), -5, fM);
  }

  // ---------------------------------------------------------------- a fern on the sill, in its pot
  {
    const [px, py, pz] = [1090 + 95, Yw + ROOM.deep + 720 + 90, Zf - 20 + 543];     // (on the balcony's table, back from the field glass)
    into = terraceG;
    // (its pot glazed dark green, a lighter band about it)
    const clay = openAir(once('glaze', () => T(keep('glaze', () => { const [cc, x] = canvas(256, 128, 1), r = rng(63); x.fillStyle = 'rgb(38,66,56)'; x.fillRect(0, 0, 256, 128); for (let i = 0; i < 500; i++) { x.fillStyle = r() < .5 ? `rgba(8,24,18,${.08 + r() * .2})` : `rgba(130,170,140,${.04 + r() * .12})`; x.beginPath(); x.ellipse(r() * 256, r() * 128, 1 + r() * 7, 1 + r() * 4, r() * 3, 0, 7); x.fill(); } x.fillStyle = 'rgba(206,176,112,.75)'; x.fillRect(0, 22, 256, 2.4); x.fillRect(0, 30, 256, 1.2); grain(x, 256, 128, 9); return cc; }), { repeat: true })), { gloss: .3 });
    const pot = new THREE.LatheGeometry([[0, 0], [40, 0], [43, 4], [56, 72], [62, 73], [63, 86], [57, 87], [55, 80], [0, 80]].map(([r, h]) => new THREE.Vector2(r, h)), 36);
    add(pot.rotateX(Math.PI / 2).translate(px, py, pz), clay, -10);
    add(new THREE.LatheGeometry([[0, 0], [58, 0], [66, 9], [63, 10], [54, 4], [0, 4]].map(([r, h]) => new THREE.Vector2(r, h)), 36).rotateX(Math.PI / 2).translate(px, py, pz - 1), clay, -10);
    add(new THREE.CircleGeometry(54, 32).translate(px, py, pz + 81), openAir(flatTex('soil', '44,30,20')), -10);
    // (its fronds: each a spray of leaflets, painted, arched out of the pot and hanging)
    const frond = once('frond', () => T(keep('frond', () => {
      const [cc, x] = canvas(96, 320, 2), r = rng(97);
      for (let i = 0; i < 26; i++) {
        const t = i / 26, y = 8 + t * 306, len = 46 * Math.sin(Math.PI * Math.min(1, .16 + t * .82)) * (.86 + r() * .2);
        for (const s of [-1, 1]) {
          const g = 64 + r() * 36;
          x.save(); x.translate(48, y + (s > 0 ? 5 : 0)); x.rotate(s * (.32 + t * .2) + (r() - .5) * .14);
          x.fillStyle = `rgb(${g * .62 | 0},${g + 22 | 0},${g * .42 | 0})`;
          x.beginPath(); x.moveTo(0, -3.4);
          for (let k = 1; k <= 7; k++) { const q = k / 7; x.lineTo(s * len * q, -5.2 * Math.sin(Math.PI * Math.min(1, q * .9 + .08)) + (k % 2 ? 1.3 : -.4) + q * 7); }
          for (let k = 6; k >= 0; k--) { const q = k / 7; x.lineTo(s * len * q, 5.4 * Math.sin(Math.PI * Math.min(1, q * .9 + .08)) + (k % 2 ? -1.2 : .5) + q * 7); }
          x.fill();
          x.strokeStyle = 'rgba(176,204,112,.55)'; x.lineWidth = .8; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(s * len * .5, 1, s * len * .9, 6); x.stroke();
          x.restore();
        }
      }
      x.strokeStyle = 'rgb(96,110,50)'; x.lineWidth = 2.6; x.beginPath(); x.moveTo(48, 0); x.lineTo(48, 316); x.stroke();
      return cc;
    })), {});
    const leafM = openAir(frond, { cut: .45 });
    const r = rng(205), sprays = Quads();
    for (let i = 0; i < 17; i++) {
      const a = i / 17 * Math.PI * 2 + r() * .5, L = 120 + r() * 105, up = .5 + r() * .5, back = Math.sin(a);
      const reach = L * (back > 0 ? .62 : 1);                             // (those toward the glass held in)
      const P0 = new THREE.Vector3(px + Math.cos(a) * 14, py + Math.sin(a) * 14, pz + 82);
      const P1 = new THREE.Vector3(px + Math.cos(a) * reach * .34, py + Math.sin(a) * reach * .34, pz + 82 + L * up);
      const P2 = new THREE.Vector3(px + Math.cos(a) * reach * (.92 - up * .2), py + Math.sin(a) * reach * (.92 - up * .2), pz + 82 + L * (up * 1.05 - .62 - r() * .22));
      const at = (t) => P0.clone().multiplyScalar((1 - t) ** 2).addScaledVector(P1, 2 * t * (1 - t)).addScaledVector(P2, t * t);
      const side = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0), W2 = L * .17, twist = (r() - .5) * .7;
      sprays.grid(4, 14, (u, v) => {
        const t = v / 14, s = u / 2 - 1, p = at(t).addScaledVector(side, s * W2);
        p.z += -Math.abs(s) * W2 * .22 + s * twist * W2 * .5;
        return [[p.x, p.y, Math.max(p.z, pz + 2)], [u / 4, t]];
      });
    }
    add(sprays.geo(), leafM, -9);
    into = grp;
  }
  // ---------------------------------------------------------------- what stands about the room (furnish.js)
  const floorShade = once('floorShade', () => { const [c, x] = canvas(64, 64, 1), g = x.createRadialGradient(32, 32, 4, 32, 32, 31); g.addColorStop(0, 'rgba(0,0,0,.72)'); g.addColorStop(.55, 'rgba(0,0,0,.42)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return T(c); });
  const things = furnish({ LU, own, toW, ROOM, ROSE,
    shade: (xa, ya, xb, yb, z = Zf + 8) => add(quad([[xa, yb, z], [xb, yb, z], [xb, ya, z], [xa, ya, z]]), surf(floorShade, { depthWrite: false, painted: 1 }), -16) });
  grp.add(things.grp);
  things.sill(); things.gramophone.stand().catch((e) => console.warn('gramophone', e)); things.terrace(terraceG, openAir); things.lens(terraceG, openAir);
  // ---------------------------------------------------------------- what moves with the hours
  const winBox = new THREE.Box3().setFromPoints([W(win.x0, Yw, win.z0), W(win.x1, Yw + 40, win.z1)]);
  const mapBox = new THREE.Box3().setFromPoints([W(Xl, ROOM.map.y0, ROOM.map.z0), W(Xl + 60, ROOM.map.y1, ROOM.map.z1)]);
  const _ray = new THREE.Ray(), _hit = new THREE.Vector3();
  return {
    grp,
    furnish: things.load, hang: things.hang, aside: things.aside, clockAt: things.clockAt, back: Yb, behind, doors: out.doors, fieldGlass: things.fieldGlass, gramophone: things.gramophone,
    // (the field glass on the balcony: near, one is out there with it; g: 0 on its table .. .5 at the eyes .. 1 looked through)
    lens(near, g) { out.lens(near, g >= .5); things.fieldGlass.raise(1 - Math.pow(1 - clamp(g * 2, 0, 1), 2.4)); },
    // swap the left-wall world map texture whenever historical year / annotations update (§7.3)
    setMapTexture(tex) {
      if (mapMat && tex) { mapMat.uniforms.map.value = tex; mapMat.needsUpdate = true; }
    },
    // what the line of sight meets of the room: the window, the world map on the left wall
    hit(origin, dir) {
      _ray.set(origin, dir);
      if (MAP_ON && _ray.intersectBox(mapBox, _hit)) return 'hearth';
      if (_ray.intersectBox(winBox, _hit)) return 'window';
      return null;
    },
    // set to the hour: p the sky's phase (daytime.js), t seconds (for the candles' flames)
    update(p, t) {
      out.set(p, t); for (const m of railM) m.uniforms.phase.value = p; for (const m of openM) m.uniforms.phase.value = p; things.tick(); things.gramophone.tick();
      out.glass.uniforms.dayK.value = along(p, 0, .5, 1);
      const w = windowLight(p), dusk = clamp((.68 - p) / .32, 0, 1);
      // each flame in its own air (flame.js), the light it throws going up and down with it
      const f = candles.map((_, i) => flicker(t, i)), lit = f.reduce((a, c) => a + c.light, 0) / f.length;
      LU.winLight.value.set(...w).multiplyScalar(.96);
      LU.fireLight.value.set(1.25, .64, .26).multiplyScalar(.04 + dusk * .32 * lit);
      // Drive real analytical sconce candlelight on Karl/Zita portraits AND warm bookcase gallery wash (ISSUE-09)
      LU.studyNight.value.set(dusk * 1.15 * lit, dusk * 0.98, lit, Xr);
      candles.forEach((m, i) => m.burn(dusk, f[i])); things.burn(dusk);
      wicks.forEach((m, i) => { m.uniforms.k.value = dusk * f[i].light; });
      waxGlows.forEach((m, i) => { m.uniforms.k.value = dusk * f[i].light; });
    },
    slope: out.slope, textures: out.textures,
  };
}
