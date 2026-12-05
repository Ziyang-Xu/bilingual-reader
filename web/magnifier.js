// The reading glass. Pinched over the open book, the page is not drawn larger all over: the glass
// off the desk is taken up over that spot and follows the pointer, and what lies under it is seen
// through it. Pinch on to magnify more; pinch back, press Esc or click the table to lay it down (M
// takes it up or lays it down). ⌥ held, or 版式 → 捏合: 整页, draws the whole page larger as before;
// so does a pinch beside the book, and the glass is not taken up while the page is zoomed.
//
// Through the glass: a plano-convex lens, magnifying more toward its rim, the last tenth of it
// bending hard, red and blue bent a little apart there and the focus soft; on its curved face the
// room's window mirrored (room.js). The page under it is drawn from a picture of it taken at more
// than twice the screen's pixels (faces.py; the reader's own picture till that comes), over the
// stacks of paper, the case, the bookmark and the table, the sentence pointed at marked as on the
// page, in the lamp's light. Held a little above the page, the glass casts the shadow of its rim and
// handle away from the light, and gathers the light under it into a brighter middle.
import * as THREE from './vendor/three.module.js';
import { ROOM_GLSL } from './room.js?v=1797100000';

const KEY = 'pinchWith';                              // 'glass' (as it comes) or 'page'
const TAKE = 1.7, MIN = 1.4, PUT = 1.22, MAX = 3.2;
const HANDLE = 38 * Math.PI / 180;                    // the handle: down to the right, this far below level
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const $ = (id) => document.getElementById(id);
const setting = () => (localStorage.getItem(KEY) === 'page' ? 'page' : 'glass');
const radius = () => clamp(innerHeight * .17, 104, 180);

// ------------------------------------------------------------------ the shaders
const lampGLSL = () => window.Lamp?.GLSL || `uniform vec4 lampS, lampK; uniform vec3 lampD, lampU, lampTint, roomTint;
float lampAt(vec3 p, vec3 n) { return 0.0; } vec3 lampLight(vec3 p, vec3 n, float s) { return vec3(1.0); }`;
// the glass's shadow on the page at q (window px): x, how dark; y, how much light is gathered there
const SHADOW_GLSL = `
uniform vec2 uC; uniform float uR, uH; uniform vec3 uToL;
float capsule(vec2 p, vec2 a, vec2 b, float r) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - r; }
vec2 glassShadow(vec2 q) {
  vec2 s = q + uToL.xy / uToL.z * uH;                 // (the point of the glass between q and the light)
  float soft = 1.5 + uH * 0.13, d = length(s - uC), k = uR / 140.0;
  vec2 hd = vec2(cos(HANDLE), sin(HANDLE));
  float rim = 1.0 - smoothstep(-soft, soft, abs(d - (uR + 5.0 * k)) - 5.6 * k);
  float neck = 1.0 - smoothstep(-soft, soft, capsule(s, uC + hd * (uR + 9.0 * k), uC + hd * (uR + 38.0 * k), 7.5 * k));
  float grip = 1.0 - smoothstep(-soft, soft, capsule(s, uC + hd * (uR + 50.0 * k), uC + hd * (uR + 170.0 * k), 11.0 * k));
  float in_ = 1.0 - smoothstep(uR - soft, uR + soft, d);
  float dim = in_ * smoothstep(0.45 * uR, 0.96 * uR, d) * 0.16, spot = in_ * exp(-pow(d / (uR * 0.36), 2.0));
  return vec2(clamp(max(rim * 0.34, max(neck, grip) * 0.4) + dim, 0.0, 0.56), spot);
}`.replace(/HANDLE/g, HANDLE.toFixed(5));

const QUAD_VS = `
varying vec2 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = vec2(w.x, -w.y);                               // (window px, y down)
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
// outside the glass: its shadow on the page about it
const SHADOW_FS = `
uniform float uFade;
varying vec2 vW;
${SHADOW_GLSL}
void main() {
  vec2 s = glassShadow(vW);
  gl_FragColor = vec4(vec3(0.085, 0.075, 0.05) * s.y * (1.0 - s.x), s.x) * uFade;
}`;
const lensFS = () => `
uniform sampler2D tBg, tA, tB; uniform vec4 rBg, rA, rB; uniform float hasA, hasB, uM, uFade;
uniform sampler2D tM; uniform vec4 rM; uniform float hasM, invM;
varying vec2 vW;
${lampGLSL()}
${ROOM_GLSL}
${SHADOW_GLSL}
float inside(vec2 uv) { vec2 s = step(vec2(0.0), uv) * step(uv, vec2(1.0)); return s.x * s.y; }
// the lamp mirrored on the glass's curved face, from p (window coords) of normal n: its shade's
// mouth seen in it, brightest toward the bulb
uniform vec3 mouth;                                   // (how far ahead of the bulb, half-width across and along)
float lampMouth(vec3 p, vec3 n) {
  vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
  float den = dot(r, lampD);
  if (den > -0.05) return 0.0;
  vec3 M = lampS.xyz + lampD * mouth.x;
  float t = dot(M - p, lampD) / den;
  if (t <= 0.0) return 0.0;
  vec3 h = p + r * t - M;
  float d = length(vec2(dot(h, lampU) / mouth.y, dot(h, cross(lampD, lampU)) / mouth.z));
  return (1.0 - smoothstep(0.88, 1.1, d)) * (0.5 + exp(-d * d * 6.0));
}
// the window under the glass, as it lies there, at q
vec3 under(vec2 q, float bias) {
  vec3 c = texture2D(tBg, (q - rBg.xy) / rBg.zw, bias).rgb;
  vec2 a = (q - rA.xy) / rA.zw, b = (q - rB.xy) / rB.zw;
  vec4 ta = texture2D(tA, a, bias), tb = texture2D(tB, b, bias);
  c = mix(c, ta.rgb + c * (1.0 - ta.a), inside(a) * hasA);
  c = mix(c, tb.rgb + c * (1.0 - tb.a), inside(b) * hasB);
  return c;
}
void main() {
  vec2 d = (vW - uC) / uR;
  float r = length(d);
  float aa = 1.0 - smoothstep(1.0 - 1.4 / uR, 1.0, r);
  if (aa <= 0.0) discard;
  vec2 u = r > 1e-4 ? d / r : vec2(0.0);
  float edge = smoothstep(0.84, 1.0, r);
  vec3 c = vec3(0.0);
  vec2 qg = uC;
  for (int i = 0; i < 3; i++) {
    float k = float(i) - 1.0;                         // (red bent least)
    float s = r * (1.0 - 0.12 * r * r) / uM * (1.0 + k * 0.0062 * r * r * (1.0 + 3.0 * edge)) + 0.3 * edge * edge * (r - 0.84);
    vec2 q = uC + u * s * uR;
    c[i] = under(q, edge * 2.8 - 0.35)[i];
    if (i == 1) qg = q;
  }
  // the reader's marks on the pages: multiplied into them; laid over, on inverted ones
  vec2 qm = (qg - rM.xy) / rM.zw;
  vec4 mk = texture2D(tM, qm) * (inside(qm) * hasM);
  c = invM > 0.5 ? c * (1.0 - mk.a) + mk.rgb : c * (1.0 - mk.a + mk.rgb);
  float on = step(0.5, lampS.w);
  if (on > 0.5) c *= lampLight(vec3(qg, 0.0), vec3(0.0, 0.0, 1.0), 1.0);
  vec2 sh = glassShadow(qg);
  c = c * (1.0 - sh.x * 0.85) + vec3(0.07, 0.062, 0.042) * sh.y;
  // the glass itself: a faint green in it, darker toward the rim, a bright ring where the light is
  // turned back within it; the window mirrored on its curved face
  c *= vec3(0.975, 0.996, 0.985) * (1.0 - 0.22 * smoothstep(0.76, 1.0, r));
  c += vec3(0.17, 0.19, 0.17) * exp(-pow((r - 0.948) / 0.011, 2.0)) * mix(1.0, 0.7, on);
  c *= 1.0 - 0.3 * exp(-pow((r - 0.984) / 0.01, 2.0));
  vec2 t = d * 0.62;
  float nz = sqrt(max(0.0, 1.0 - dot(t, t)));
  vec3 F;
  c += sheen(vec3(vW.x, -vW.y, uH), vec3(t.x, -t.y, nz), vec3(0.045), 0.03, F) * mix(1.15, 0.7, on);
  if (on > 0.5) c += F * lampTint * vec3(6.5, 5.9, 4.7) * lampMouth(vec3(vW, uH), vec3(t, nz));
  gl_FragColor = vec4(min(c, vec3(1.0)), 1.0) * (aa * uFade);
}`;
// its brass rim and the brass and ebony of its handle
const SOLID_VS = `
varying vec3 vN, vP;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const solidFS = () => `
uniform vec3 col; uniform float rough, metal, uFade;
varying vec3 vN, vP;
${lampGLSL()}
${ROOM_GLSL}
void main() {
  vec3 n = normalize(vN), key = normalize(vec3(-0.45, 0.55, 0.7));
  float nl = max(dot(n, key), 0.0), on = step(0.5, lampS.w);
  vec3 room = mix(vec3(1.0), vec3(0.62), on), f0 = mix(vec3(0.05), col, metal);
  vec3 c = col * (0.2 + 0.8 * nl) * mix(1.0, 0.2, metal) * room;
  c += polish(vP, n, f0, rough) * mix(1.2, 0.85, on);
  c += f0 * pow(max(dot(reflect(vec3(0.0, 0.0, -1.0), n), key), 0.0), mix(90.0, 14.0, rough)) * 0.75 * room;
  if (on > 0.5) c += col * lampTint * lampAt(vec3(vP.x, -vP.y, vP.z), vec3(n.x, -n.y, n.z)) * mix(0.8, 0.35, metal);
  gl_FragColor = vec4(min(c, vec3(1.0)), 1.0) * uFade;
}`;

// ------------------------------------------------------------------ the scene
let R = null;                                         // the glass's own canvas, renderer and meshes
const LU = {
  lampS: { value: new THREE.Vector4() }, lampD: { value: new THREE.Vector3(0, 0, -1) }, lampU: { value: new THREE.Vector3(1, 0, 0) },
  lampK: { value: new THREE.Vector4(1, 1, 1, 1) }, lampTint: { value: new THREE.Vector3(1, 1, 1) }, roomTint: { value: new THREE.Vector3(1, 1, 1) },
  lampR: { value: 1 }, camPos: { value: new THREE.Vector3(0, 0, 1e5) }, camOrtho: { value: 1 }, mouth: { value: new THREE.Vector3(1, 1, 1) },
  studyTint: { value: new THREE.Vector3(1, 1, 1) }, envSky: { value: new THREE.Vector3() },   // (over the reader: no day or night)
};
const U = {
  uC: { value: new THREE.Vector2() }, uR: { value: 150 }, uH: { value: 60 }, uM: { value: 2 }, uFade: { value: 1 },
  uToL: { value: new THREE.Vector3(-0.42, -0.52, 0.74) },
  tBg: { value: null }, tA: { value: null }, tB: { value: null },
  rBg: { value: new THREE.Vector4(0, 0, 1, 1) }, rA: { value: new THREE.Vector4(0, 0, 1, 1) }, rB: { value: new THREE.Vector4(0, 0, 1, 1) },
  hasA: { value: 0 }, hasB: { value: 0 },
  tM: { value: null }, rM: { value: new THREE.Vector4(0, 0, 1, 1) }, hasM: { value: 0 }, invM: { value: 0 },
};

function build() {
  const canvas = document.createElement('canvas'); canvas.className = 'glass'; canvas.hidden = true;
  document.body.append(canvas);
  let gl;
  try { gl = new THREE.WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: true }); } catch (e) { canvas.remove(); return null; }
  gl.outputColorSpace = THREE.LinearSRGBColorSpace;
  gl.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(0, 1, 0, -1, 1, 4000);
  cam.position.z = 2000;
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); blank.needsUpdate = true;
  U.tBg.value = U.tA.value = U.tB.value = U.tM.value = blank;
  const over = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
  const quad = (fs, uniforms, order) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD_VS, fragmentShader: fs, depthTest: false, depthWrite: false, ...over }));
    m.renderOrder = order; m.frustumCulled = false; scene.add(m); return m;
  };
  const shadow = quad(SHADOW_FS, { ...U }, 0);
  const lens = quad(lensFS(), { ...U, ...LU }, 1);
  const grp = new THREE.Group(); scene.add(grp);
  const FS = solidFS();
  const solid = (col, rough, metal) => new THREE.ShaderMaterial({ uniforms: { ...LU, col: { value: new THREE.Vector3(...col) }, rough: { value: rough }, metal: { value: metal }, uFade: U.uFade }, vertexShader: SOLID_VS, fragmentShader: FS, ...over });
  const brass = solid([.8, .6, .31], .24, 1), dim = solid([.55, .41, .2], .38, 1), ebony = solid([.1, .065, .045], .12, 0);
  return (R = { canvas, gl, scene, cam, shadow, lens, grp, brass, dim, ebony, rim: 0, size: 0, tex: new Map(), bg: null, bgKey: '' });
}
// the rim and handle, for a glass of radius r
function mount(r) {
  if (R.rim === r) return;
  R.rim = r;
  for (const m of [...R.grp.children]) { R.grp.remove(m); m.geometry.dispose(); }
  const add = (geo, m) => { const x = new THREE.Mesh(geo, m); x.renderOrder = 2; x.frustumCulled = false; R.grp.add(x); };
  const k = r / 140;
  add(new THREE.TorusGeometry(r + 5 * k, 5.6 * k, 24, 220), R.brass);
  add(new THREE.TorusGeometry(r - .4 * k, 1.5 * k, 12, 220).translate(0, 0, 3.4 * k), R.dim);
  add(new THREE.TorusGeometry(r + 11 * k, 1.3 * k, 12, 220).translate(0, 0, -1.5 * k), R.dim);
  // a collar on the rim, the handle's ferrule, its ebony grip swelling and drawn in, a brass cap
  const o = r / k;
  const along = (profile, m) => {
    const g = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x * k, (o + y) * k)), 40);
    g.rotateZ(-Math.PI / 2 - HANDLE);                  // (its length down to the right: y up here)
    add(g, m);
  };
  along([[0, 7], [7.5, 8], [8.6, 11], [6.2, 13.5], [0, 13.5]], R.brass);
  along([[0, 12], [6.6, 13], [6.6, 17], [9.6, 19], [9.2, 33], [10.8, 35], [10.2, 39], [0, 39]], R.brass);
  along([[0, 38], [8.8, 39], [9.4, 56], [12.4, 92], [13.2, 122], [11.4, 150], [9.2, 164], [0, 164]], R.ebony);
  along([[0, 163], [10.2, 163], [10.6, 168], [8.4, 171], [9, 174], [5.4, 180], [0, 181]], R.brass);
}

// ------------------------------------------------------------------ what lies under it
function texOf(bm) {
  let t = R.tex.get(bm);
  if (!t) {
    t = new THREE.Texture(bm); t.flipY = false; t.colorSpace = THREE.NoColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
    R.tex.set(bm, t);
    Faces.hold(bm);                                   // (not let go while it is on the card)
  }
  return t;
}
function dropTextures(keep) {
  if (!R) return;
  for (const [bm, t] of [...R.tex]) {
    if (keep.has(bm)) continue;
    t.dispose(); R.tex.delete(bm); Faces.release(bm);
  }
}
const pages = () => [['verso', document.querySelector('#pagebox > .row:not(.turning) .sheet.verso:not(.blank)')],
  ['recto', document.querySelector('#trans > .row:not(.turning) .sheet.recto:not(.blank)')]];
// (the sharp picture: about 2600 px across, more than the screen shows of it at most magnifications)
const sharpness = (w) => Math.round(clamp(2600 / (w * (devicePixelRatio || 1)), 1.5, 2.8) * 10) / 10;
// the pages' pictures, as sharp as had; true while one that must be had is still to come
function pictures(cx, cy, r) {
  let waiting = false;
  const keep = new Set();
  for (const [side, el] of pages()) {
    const [t, rect, has] = side === 'verso' ? [U.tA, U.rA, U.hasA] : [U.tB, U.rB, U.hasB];
    if (!el) { has.value = 0; continue; }
    const p = +el.dataset.p, b = Zoom.rect(el);
    rect.value.set(b.left, b.top, b.width, b.height);
    const near = cx + r > b.left && cx - r < b.right && cy + r > b.top && cy - r < b.bottom;
    let bm = Faces.hi(p, side, sharpness(b.width), draw, near && out);
    if (!bm) {
      bm = Faces.get(p, side);
      if (!bm && near) { Faces.want(p, side, undefined, true); waiting = true; }
    }
    if (!bm) { has.value = 0; continue; }
    keep.add(bm); t.value = texOf(bm); has.value = 1;
  }
  dropTextures(keep);
  return waiting;
}
// the rest of the window under the glass: the table, the book's shadow, the case, the bookmark, the
// stacks of paper at the sides; drawn into one picture, afresh when the glass is taken up or the
// pages change. True while something of it is still to come
const tiles = new Map();
const tile = (u) => {
  if (!tiles.has(u)) { const im = new Image(); im.onload = () => draw(); im.src = u; tiles.set(u, im); }
  return tiles.get(u);
};
function ground() {
  const dpr = Math.min(devicePixelRatio || 1, 2), W = innerWidth, H = innerHeight;
  const sheets = pages().map(([, e]) => e);
  if (!sheets[0] && !sheets[1]) return false;
  const bases = ['l', 'r'].map((s) => window.baseRect?.(s) || null);
  const stacks = sheets.map((e, i) => (e ? Faces.get(+e.dataset.p, i ? 'rbase' : 'vbase') : null));
  let waiting = false;
  sheets.forEach((e, i) => { if (e && !stacks[i]) { Faces.want(+e.dataset.p, i ? 'rbase' : 'vbase', undefined, true); waiting = true; } });
  const urls = [...getComputedStyle(document.body).backgroundImage.matchAll(/url\("((?:[^"\\]|\\.)*)"\)/g)].map((q) => q[1].replace(/\\(.)/g, '$1')).slice(0, 3);
  const ims = urls.map(tile);
  const sh = $('bookShadow'), shr = sh && !sh.hidden ? sh.getBoundingClientRect() : null;
  const key = [W, H, dpr, JSON.stringify(bases), sheets.map((e) => e?.dataset.p), stacks.map((b) => !!b), ims.map((im) => im.complete),
    shr && [shr.left, shr.top, shr.width, shr.height]].join('|');
  if (R.bgKey === key) return waiting;
  const c = R.bgCanvas || (R.bgCanvas = document.createElement('canvas'));
  c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
  const x = c.getContext('2d');
  x.scale(dpr, dpr);
  // (the table as style.css lays it: a gradient under three pictures repeated)
  x.save(); x.translate(W / 2, 0); x.scale(1.2 * W, .8 * H);
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, '#3c1c23'); g.addColorStop(1, '#241216');
  x.fillStyle = g; x.fillRect(-1, -.01, 2, 2.6); x.restore();
  for (const im of [...ims].reverse()) {
    if (!im.complete || !im.naturalWidth) continue;
    x.fillStyle = x.createPattern(im, 'repeat'); x.fillRect(0, 0, W, H);
  }
  // (the book's shadow, as #bookShadow casts it, and the lamp's of the book)
  if (shr) {
    for (const [dy, blur, a] of [[16, 36, .6], [4, 10, .45]]) {
      x.save(); x.shadowColor = `rgba(0,0,0,${a})`; x.shadowBlur = blur * dpr; x.shadowOffsetX = 1e4 * dpr; x.shadowOffsetY = dy * dpr;
      x.fillStyle = '#000'; x.fillRect(shr.left - 1e4, shr.top, shr.width, shr.height); x.restore();
    }
    for (const cv of sh.querySelectorAll('canvas.lampcast')) {
      const b = cv.getBoundingClientRect();
      if (cv.width && b.width) x.drawImage(cv, b.left, b.top, b.width, b.height);
    }
  }
  for (const id of ['bookCase', 'bookMark']) {
    const el = $(id), cv = el && !el.hidden && el.firstElementChild;
    if (!cv?.width) continue;
    const w = parseFloat(el.style.width), h = parseFloat(el.style.height), b = el.getBoundingClientRect();
    const a = parseFloat(/rotate\(([-\d.]+)rad\)/.exec(el.style.transform)?.[1] || 0);
    x.save(); x.translate(b.left + b.width / 2, b.top + b.height / 2); x.rotate(a); x.drawImage(cv, -w / 2, -h / 2, w, h); x.restore();
  }
  stacks.forEach((bm, i) => { const r = bases[i]; if (bm && r) x.drawImage(bm, r.x, r.y, r.w, r.h); });
  R.bg?.dispose();
  R.bg = new THREE.CanvasTexture(c); R.bg.flipY = false; R.bg.colorSpace = THREE.NoColorSpace;
  R.bg.minFilter = THREE.LinearMipmapLinearFilter; R.bg.anisotropy = 4;
  R.bgKey = key;
  U.tBg.value = R.bg; U.rBg.value.set(0, 0, W, H);
  return waiting;
}
// the reader's marks on the pages (marks.js: pencil, red ink, the rule and the hand in the margin),
// drawn again into a picture of their own where they lie on the window, when they change
function marks() {
  const svgs = [...document.querySelectorAll('.row:not(.turning) > .sheet > svg.marks')].filter((s) => s.firstChild);
  const invert = document.body.classList.contains('theme-invert');
  const key = svgs.map((s) => { const r = s.parentElement.getBoundingClientRect(); return `${r.left},${r.top},${r.width}:${s.innerHTML}`; }).join('|') + invert;
  if (key === R.mkKey) return;
  R.mkKey = key; U.hasM.value = 0;
  R.mk?.dispose(); R.mk = null;
  if (!svgs.length) return;
  const parts = svgs.map((s) => {
    const sheet = s.parentElement, r = sheet.getBoundingClientRect(), z = r.width / sheet.offsetWidth, q = s.getBBox();
    return { s, sheet, r, z, box: [r.left + q.x * z - 4, r.top + q.y * z - 4, r.left + (q.x + q.width) * z + 4, r.top + (q.y + q.height) * z + 4] };
  });
  const x0 = Math.min(...parts.map((p) => p.box[0])), y0 = Math.min(...parts.map((p) => p.box[1]));
  const w = Math.max(...parts.map((p) => p.box[2])) - x0, h = Math.max(...parts.map((p) => p.box[3])) - y0;
  const sc = Math.min(2 * (devicePixelRatio || 1), 4096 / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.ceil(w * sc); c.height = Math.ceil(h * sc);
  const g = c.getContext('2d');
  for (const { s, sheet, r, z } of parts) {
    g.setTransform(sc * z, 0, 0, sc * z, (r.left - x0) * sc, (r.top - y0) * sc);
    g.filter = invert ? getComputedStyle(sheet).filter : 'none';
    for (const el of s.querySelectorAll('path, text')) {
      g.save();
      let alpha = 1;
      for (let e = el; e !== s; e = e.parentElement) alpha *= +(e.getAttribute('opacity') ?? 1);
      const turn = /rotate\(([-\d.]+) ([-\d.]+) ([-\d.]+)\)/.exec(el.closest('g[transform]')?.getAttribute('transform') || '');
      if (turn) { g.translate(+turn[2], +turn[3]); g.rotate(turn[1] * Math.PI / 180); g.translate(-turn[2], -turn[3]); }
      g.globalAlpha = alpha;
      const look = getComputedStyle(el);
      if (el.tagName === 'path') {
        g.strokeStyle = look.stroke; g.lineWidth = +el.getAttribute('stroke-width'); g.lineCap = 'round';
        g.stroke(new Path2D(el.getAttribute('d')));
      } else {
        g.fillStyle = look.fill; g.font = `${el.getAttribute('font-size')}px ${look.fontFamily}`;
        g.textAlign = el.getAttribute('text-anchor') === 'end' ? 'right' : 'left'; g.textBaseline = 'middle';
        g.fillText(el.textContent, +el.getAttribute('x'), +el.getAttribute('y'));
      }
      g.restore();
    }
  }
  R.mk = new THREE.CanvasTexture(c);
  Object.assign(R.mk, { flipY: false, colorSpace: THREE.NoColorSpace, premultiplyAlpha: true, generateMipmaps: false, minFilter: THREE.LinearFilter });
  U.tM.value = R.mk; U.rM.value.set(x0, y0, w, h); U.hasM.value = 1; U.invM.value = invert ? 1 : 0;
}
document.addEventListener('marks', () => { if (out) draw(); });

// ------------------------------------------------------------------ in the hand
let out = false, M = TAKE, m = MIN, up = 0, at = [0, 0], to = [0, 0], from = [0, 0], pointer = null;
let req = 0, last = 0, later = 0, forget = 0, lift = 1, liftAt = 0;
const ease = (t) => t * t * (3 - 2 * t);
const possible = () => {
  const c = document.body.classList;
  return c.contains('book') && !['shelf', 'face', 'mode-list'].some((k) => c.contains(k)) && !window.BookAnim?.busy?.() && !window.BookAnim?.shelfOpen?.();
};
const turning = () => !!document.querySelector('.row.turning') || S.turnBusy;
const overPages = (x, y) => pages().some(([, e]) => { if (!e) return false; const r = e.getBoundingClientRect(); return x > r.left - 30 && x < r.right + 30 && y > r.top - 20 && y < r.bottom + 20; });
// (where it comes from and goes back to: the desk, off to the lower left)
const aside = (y) => [-radius() * 2.2, Math.min(innerHeight - 40, y + radius() * 1.6)];

function take(x, y, mag = TAKE) {
  if (!possible() || (!R && !build())) return false;
  if (!out && up <= 0) { from = aside(y); at = [...from]; m = MIN; }
  out = true; M = clamp(mag, MIN, MAX); to = [x, y];
  R.bgKey = '';
  held(true);
  draw();
  return true;
}
function put() {
  if (!out) return false;
  out = false; lift = 1;
  from = aside(at[1]);
  held(false);
  draw();
  return true;
}
// (gone at once: the book is shut, or the study looked at)
function drop() {
  out = false; up = 0; lift = 1;
  held(false);
  if (R) { R.canvas.hidden = true; dropTextures(new Set()); }
}
// in hand, no pointer is drawn over the pages; laid down, its sharp pictures are let go in a while
const CURSOR = 'html.glassing, html.glassing * { cursor: none !important; }';
function held(on) {
  document.body.classList.toggle('glassing', on);
  for (const fr of document.querySelectorAll('#main iframe')) fr.contentDocument?.documentElement.classList.toggle('glassing', on);
  clearTimeout(forget);
  if (!on) forget = setTimeout(() => { dropTextures(new Set()); Faces.dropSharp(); }, 30000);
}
function frameDoc(doc) {
  const st = doc.createElement('style'); st.textContent = CURSOR;
  doc.head?.append(st);
  doc.documentElement.classList.toggle('glassing', out);
}
function draw() { if (R && !req) req = requestAnimationFrame(step); }
function step(now) {
  req = 0;
  const dt = now - last > 100 ? .016 : Math.max(0, now - last) / 1000;
  last = now;
  if (!possible() && (out || up > 0)) { drop(); return; }
  const want = out ? 1 : 0;
  up = want > up ? Math.min(want, up + dt / .32) : Math.max(want, up - dt / .24);
  if (up <= 0 && !out) { R.canvas.hidden = true; return; }
  // (the pages turning under it: held aside till they lie)
  const turn = turning();
  R.canvas.style.visibility = turn ? 'hidden' : '';
  if (turn) { R.bgKey = ''; clearTimeout(later); later = setTimeout(draw, 80); return; }
  const f = 1 - Math.pow(1e-12, dt);                  // (follows the hand: all but there in a few frames)
  at = [at[0] + (to[0] - at[0]) * f, at[1] + (to[1] - at[1]) * f];
  const mWant = clamp(M, MIN, MAX);
  m += (mWant - m) * (1 - Math.pow(1e-6, dt));
  const k = ease(up), r = radius();
  const cx = from[0] + (at[0] - from[0]) * k, cy = from[1] + (at[1] - from[1]) * k;
  const size = Math.ceil(r * 4.8), ox = Math.round(cx - r * 1.6), oy = Math.round(cy - r * 1.6);
  mount(Math.round(r));
  if (R.size !== size) { R.size = size; R.gl.setSize(size, size, false); R.canvas.style.width = R.canvas.style.height = `${size}px`; }
  R.canvas.style.transform = `translate(${ox}px, ${oy}px)`;
  R.cam.left = ox; R.cam.right = ox + size; R.cam.top = -oy; R.cam.bottom = -(oy + size); R.cam.updateProjectionMatrix();
  const grow = .72 + .28 * k;                          // (nearer the eye as it comes up)
  U.uC.value.set(cx, cy); U.uR.value = r * grow; U.uM.value = 1 + (m - 1) * k;
  U.uH.value = 6 + r * .34 * k; U.uFade.value = Math.min(1, up * 2.5);
  R.grp.position.set(cx, -cy, U.uH.value); R.grp.scale.setScalar(grow);
  R.shadow.scale.set(size, size, 1); R.shadow.position.set(ox + size / 2, -(oy + size / 2), 0);
  R.lens.scale.set(r * grow * 2 + 4, r * grow * 2 + 4, 1); R.lens.position.set(cx, -cy, 0);
  // the light on it: the lamp's, or the room's from up and to the left
  if (window.Lamp) {
    for (const [name, v] of Object.entries(window.Lamp.vals())) {
      if (!LU[name]) continue;
      if (typeof v === 'number') LU[name].value = v; else LU[name].value.set(...v);
    }
    const sh = window.Lamp.shade();
    LU.mouth.value.set(sh.open, sh.ru, sh.rv);
  } else LU.lampS.value.w = 0;
  const L = LU.lampS.value;
  if (L.w > .5) U.uToL.value.set(L.x - cx, L.y - cy, Math.max(200, L.z)).normalize();
  else U.uToL.value.set(-.42, -.52, .74).normalize();
  const wait = [ground(), pictures(cx, cy, r)].some(Boolean);
  marks();
  R.canvas.hidden = false;
  R.gl.render(R.scene, R.cam);
  if (Math.abs(to[0] - at[0]) + Math.abs(to[1] - at[1]) > .3 || Math.abs(mWant - m) > .004 || up !== want) draw();
  else if (wait && out) { clearTimeout(later); later = setTimeout(draw, 150); }
}

// ------------------------------------------------------------------ the hand
// zoom.js: should a pinch here take (or work) the glass?
function takes(e, f) {
  if (setting() !== 'glass' || e.altKey || !possible() || window.Zoom?.zoomed()) return false;
  return out || (f > 1 && overPages(e.clientX, e.clientY));
}
function pinch(f, x, y) {
  if (!out) {
    // (a pinch meant, not two fingers settling: a little way before it is taken up)
    lift = performance.now() - liftAt > 400 ? f : lift * f;
    liftAt = performance.now();
    if (lift > 1.045) { lift = 1; take(x, y, TAKE); }
    return;
  }
  M = Math.min(MAX, M * f);
  if (M < PUT) { put(); return; }
  to = [x, y]; draw();
}
function move(x, y, target) {
  if (target?.closest?.('#bar, #hot, .pop, #drawer, #catalog, #zoomBadge, #lampKnob')) return;
  pointer = [x, y];
  if (out) { to = [x, y]; draw(); }
}
// app.js's keys (an EPUB frame's too): M takes the glass up or lays it down; Esc and 0 lay it down
function key(e) {
  if (out && (e.key === 'Escape' || e.key === '0')) return put();
  if (e.key !== 'm' && e.key !== 'M') return false;
  if (out) return put();
  const [x, y] = pointer && overPages(...pointer) ? pointer : [innerWidth * .36, innerHeight * .46];
  return take(x, y, 2);
}

addEventListener('pointermove', (e) => move(e.clientX, e.clientY, e.target), { passive: true });
// clicked on the table (off the pages and every control): laid down
addEventListener('pointerdown', (e) => {
  if (out && !e.target.closest?.('.sheet, #bar, #hot, .pop, #drawer, #catalog, #lampKnob, button, input, select, a')) put();
}, { capture: true });
addEventListener('resize', () => { if (R) R.bgKey = ''; draw(); });
document.addEventListener('lampchange', () => { if (R) R.bgKey = ''; draw(); });
new MutationObserver(() => { if (out || up > 0) draw(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
// the pages set anew (turned, or a setting changed) or the sentence pointed at: drawn from them
new MutationObserver((list) => {
  if (!out) return;
  if (list.some((q) => q.type === 'childList' && [...q.addedNodes].some((n) => n.nodeType === 1 && (n.classList.contains('row') || n.classList.contains('sheet'))))) R.bgKey = '';
  draw();
}).observe($('main'), { childList: true, attributes: true, attributeFilter: ['class'], subtree: true });

// 版式 → 捏合
const showSetting = () => { for (const b of document.querySelectorAll('#pinchSeg button')) b.classList.toggle('on', b.dataset.v === setting()); };
for (const b of document.querySelectorAll('#pinchSeg button')) b.onclick = () => { localStorage.setItem(KEY, b.dataset.v); if (setting() === 'page') put(); showSetting(); };
showSetting();
for (const fr of document.querySelectorAll('#main iframe')) if (fr.contentDocument?.head) frameDoc(fr.contentDocument);

window.Glass = {
  takes, pinch, key, move, frameDoc, put, drop, take, out: () => out, setting,
  state: () => ({ out, up, m, M, at: [...at], r: radius(), tex: R ? [...R.tex.keys()].map((b) => [b.width, b.height]) : [] }),
};
