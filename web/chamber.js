// The study itself, about the desk. Its walls in three, as a Victorian room's were: walnut panelling
// to the chair rail, a quiet field of olive paper with a sprig a tone lighter, a stone-coloured frieze
// above; in the wall before the desk a great sash window (outdoor.js), the one bright and distant thing,
// framed by walnut and by plain green curtains hung by rings from a brass pole; a few large paintings in
// old gilt, fastened flat to the wall; on the wall to the left the chimney piece of dark marble, its fire
// lit when the evening comes, a clock on its mantel keeping the time; a globe by the window. The
// bookcases stand against the wall to the right (shelf.js).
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
import { ROOM_GLSL } from './room.js?v=1797100000';
import { makeOutdoor, crown } from './outdoor.js?v=1797100000';
import { Quads, moulding, profile, round, ogee, hump, bead, hollowed, plankOf, clamp, plainer, normalsOf } from './geom.js?v=1797100000';
import { along, windowLight } from './daytime.js?v=1797100000';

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
export const galleryReady = loadGallery();

export const ROOM = {
  wall: 1300,                                   // the window wall, Y
  left: -1500,                                  // the wall to the left, X; the chimney breast before it
  breast: -1300,
  floor: -750, ceil: 1900,
  desk: { x0: -900, x1: 900, y0: -520, y1: 480 },
  win: { x0: -620, x1: 620, z0: 110, z1: 1100 },
  deep: 190,                                    // (the window's reveal)
  hearth: 760,                                  // (the chimney piece's middle, Y)
  cup: [430, -92],                              // (the teacup on the desk: props.js, its steam here)
};

// ------------------------------------------------------------------ surfaces of the room
// walls, floor, curtains: their picture lit by the room (its own soft light, from front-above-left),
// by what comes in at the window, by the lamp when lit and by the fire
const VS = `
varying vec2 vUv; varying vec3 vN, vP;
void main() {
  vUv = uv;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FS = (lampGLSL) => `
uniform sampler2D map; uniform float opacity, amb, velvet, gloss, rough, unit, expo, glowing, winK, cut;
uniform vec3 tint, winAt, winLight, fireAt, fireLight;
varying vec2 vUv; varying vec3 vN, vP;
${lampGLSL}
${ROOM_GLSL}
void main() {
  vec4 c = texture2D(map, vUv);
  if (c.a < cut) discard;
  vec3 own = c.rgb;
  vec3 n = normalize(gl_FrontFacing ? vN : -vN);
  vec3 key = normalize(vec3(-0.35, -0.75, 0.56));
  float s = clamp(1.0 - max(0.0, 1.0 - dot(n, key) / key.z) * amb, 0.35, 1.12);
  vec3 w = (winAt - vP) / unit;
  float d = length(w), face = clamp(dot(n, w / d) * 0.72 + 0.28, 0.0, 1.0);
  vec3 day = winLight * face / (1.0 + d * d * 0.75);
  vec3 light = studyTint * s;
  if (lampS.w > 0.5) {
    vec3 q = vec3(vP.x, -vP.y, vP.z);
    light = max(lampLight(q, vec3(n.x, -n.y, n.z), 1.0) + lampRoom() * (s - 1.0), vec3(0.0));
  }
  light += day * 0.85 * winK;                         // (winK: how much of it falls here)
  vec3 fw = (fireAt - vP) / unit;
  float fd = length(fw), ff = clamp(dot(n, fw / fd) * 0.65 + 0.35, 0.0, 1.0);
  light += fireLight * ff / (1.0 + fd * fd * 3.0);
  c.rgb *= min(light, vec3(1.35)) * tint;
  vec3 v = toEye(vP);
  if (velvet > 0.5) {
    // (velvet: its pile catching the light at a glance, most where the window's falls along it)
    float rim = pow(1.0 - abs(dot(n, v)), 2.4);
    c.rgb += own * rim * (studyTint * 0.55 + day * 1.5 + fireLight * 0.4) * 1.5;
  }
  if (gloss > 0.0) {
    vec3 F, add_ = sheen(vP, n, vec3(0.045), rough, F);
    c.rgb += min(add_ * gloss, vec3(1.0)) * c.a;
  }
  c.rgb = mix(c.rgb * expo, c.rgb, glowing);
  gl_FragColor = vec4(min(c.rgb, vec3(c.a)), c.a) * opacity;
}`;
// glass of the window: the room faintly in it, the lamp's bulb mirrored in it at night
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
    add_ += lampTint * (exp(-d2 / 0.0007) * 0.9 + exp(-d2 / 0.012) * 0.18) * step(0.0, t) * (1.0 - 0.92 * dayK);
  }
  gl_FragColor = vec4(add_, 0.0) * opacity;
}`;
// flames: tongues of noise rising, hot at their foot
const FIRE_FS = `
uniform float time, k, seed;
varying vec2 vUv; varying vec3 vN, vP;
float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 p = vUv;
  float x = p.x - 0.5;
  float w = n(vec2(p.x * 5.0 + seed, p.y * 3.0 - time * 2.6)) * 0.65 + n(vec2(p.x * 11.0 + seed * 3.0, p.y * 7.0 - time * 4.4)) * 0.35;
  float body = 1.0 - smoothstep(0.1, 0.52, abs(x) * (1.0 + p.y * 0.9) + p.y * 0.52 - w * 0.55);
  float f = body * smoothstep(0.0, 0.08, p.y) * (1.0 - smoothstep(0.55, 1.0, p.y));
  vec3 c = mix(vec3(0.75, 0.12, 0.02), vec3(1.0, 0.55, 0.08), smoothstep(0.15, 0.7, f));
  c = mix(c, vec3(1.0, 0.9, 0.55), smoothstep(0.7, 1.0, f) * (1.0 - p.y));
  gl_FragColor = vec4(c * f * k, f * k * 0.35);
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
// a bay of the wainscot, 420 mm wide, from the floor to the chair rail (860): skirting, a raised
// panel in its moulded frame, the rail; walnut, oiled rather than varnished
function wainscotCanvas(canvas, grain) {
  const w = 420, h = 860, k = 1.2, [c, x] = canvas(w, h, k);
  x.drawImage(plankOf(256, 1024, [80, 55, 38], 71, true), 0, 0, w, h);
  const bevel = (x0, y0, x1, y1, t, out) => {
    const lit = 'rgba(244,214,178,.17)', dark = 'rgba(0,0,0,.34)';
    x.fillStyle = out ? lit : dark; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y0); x.lineTo(x1 - t, y0 + t); x.lineTo(x0 + t, y0 + t); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(x0, y0); x.lineTo(x0 + t, y0 + t); x.lineTo(x0 + t, y1 - t); x.lineTo(x0, y1); x.closePath(); x.fill();
    x.fillStyle = out ? dark : lit; x.beginPath(); x.moveTo(x0, y1); x.lineTo(x0 + t, y1 - t); x.lineTo(x1 - t, y1 - t); x.lineTo(x1, y1); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(x1, y0); x.lineTo(x1, y1); x.lineTo(x1 - t, y1 - t); x.lineTo(x1 - t, y0 + t); x.closePath(); x.fill();
  };
  bevel(36, 92, w - 36, 716, 16, false);
  x.drawImage(plankOf(256, 1024, [90, 63, 44], 73, true), 20, 100, 120, 600, 64, 120, w - 128, 568);
  bevel(64, 120, w - 64, 688, 12, true);
  // (the rail at the head, the skirting)
  for (const [y0, y1] of [[0, 46], [772, 860]]) { x.drawImage(plankOf(1024, 64, [74, 50, 34], 79, false), 0, y0, w, y1 - y0); }
  const line = (y, a) => { x.fillStyle = `rgba(0,0,0,${a})`; x.fillRect(0, y, w, 3); x.fillStyle = 'rgba(244,214,178,.18)'; x.fillRect(0, y + 3, w, 2); };
  line(4, .25); line(24, .35); line(44, .42); line(776, .4); line(790, .22);
  x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, 0, 3, h); x.fillRect(w - 3, 0, 3, h);
  grain(x, w, h, 10);
  return c;
}
// herringbone parquet, 600 mm of it each way, its blocks near one another in tone
function parquetCanvas(canvas, grain, rng) {
  const n = 600, [c, x] = canvas(n, n, 1), r = rng(808), woods = [plankOf(512, 64, [96, 68, 46], 83, false), plankOf(512, 64, [88, 62, 42], 89, false)];
  x.fillStyle = 'rgb(66,46,31)'; x.fillRect(0, 0, n, n);
  const L = 150, w = 37.5;
  for (let row = -4; row < 24; row++) {
    for (let col = -2; col < 6; col++) {
      const x0 = col * L * 1.0 + (row % 2) * 0, y0 = row * w * 2;
      for (const s of [0, 1]) {
        x.save(); x.translate(x0 + s * L / Math.SQRT2, y0 + s * 0); x.rotate((s ? -1 : 1) * Math.PI / 4);
        x.drawImage(woods[r() < .5 ? 0 : 1], r() * 300, 0, 200, 64, 0, 0, L - 1, w - 1);
        x.fillStyle = `rgba(${r() < .5 ? '240,214,180' : '0,0,0'},${r() * .055})`; x.fillRect(0, 0, L - 1, w - 1);
        x.restore();
      }
    }
  }
  grain(x, n, n, 10);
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
// velvet for a curtain, deep bottle green, its folds across u: lit on their crests, deep in their hollows
function velvetCanvas(canvas, grain, rng, folds) {
  const w = 512, h = 512, [c, x] = canvas(w, h, 1), r = rng(626);
  x.fillStyle = 'rgb(46,60,43)'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < w; i++) {
    const k = Math.sin((i / w) * Math.PI * 2 * folds);
    x.fillStyle = k > 0 ? `rgba(176,194,134,${.075 * k * k})` : `rgba(0,0,0,${.42 * k * k})`;
    x.fillRect(i, 0, 1, h);
  }
  for (let i = 0; i < 2600; i++) { x.fillStyle = r() < .5 ? `rgba(180,200,140,${r() * .045})` : `rgba(4,10,2,${r() * .12})`; x.beginPath(); x.ellipse(r() * w, r() * h, .8 + r() * 2, 3 + r() * 16, 0, 0, 7); x.fill(); }
  grain(x, w, h, 13);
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
// a cast-iron register's face (w x h mm, its arch hw half-wide, springing at spr above the foot,
// rising r): black iron, a beaded border, scrolls in the spandrels and a shell over the arch, each
// lit along its upper edge as relief is
function registerCanvas(canvas, grain, rng, w, h, hw, spr, rise) {
  const [c, x] = canvas(w, h, 1.4), r = rng(611);
  x.fillStyle = 'rgb(30,27,26)'; x.fillRect(0, 0, w, h);
  const cx = w / 2, Y = (z) => h - z;                // (z up from the foot)
  const relief = (path, width) => {
    for (const [dx, dy, col] of [[1.3, 1.8, 'rgba(0,0,0,.8)'], [-1, -1.3, 'rgba(204,188,170,.75)'], [0, 0, 'rgb(94,85,77)']]) {
      x.save(); x.translate(dx, dy); x.strokeStyle = col; x.lineWidth = width; x.lineCap = 'round'; x.beginPath(); path(); x.stroke(); x.restore();
    }
  };
  const curl = (px, py, s, dir) => relief(() => { for (let i = 0; i <= 44; i++) { const t = i / 44, a = t * Math.PI * 3.1, q = s * (1 - t * .86); const X = px + dir * Math.cos(a) * q, Z = py + Math.sin(a) * q * .9; i ? x.lineTo(X, Y(Z)) : x.moveTo(X, Y(Z)); } }, 3.2);
  for (const s of [-1, 1]) {
    const ax = cx + s * (hw - 42);
    curl(ax - s * 8, spr + rise + 42, 30, s); curl(ax + s * 30, spr + rise - 6, 20, -s); curl(ax - s * 60, spr + rise + 74, 22, -s);
    relief(() => { x.moveTo(ax + s * 22, Y(spr + rise + 20)); x.quadraticCurveTo(cx + s * 70, Y(spr + rise + 100), cx + s * 24, Y(spr + rise + 62)); }, 3);
    for (let k = 0; k < 3; k++) relief(() => { const px = cx + s * (hw + 22), pz = 70 + k * 120; x.moveTo(px, Y(pz)); x.bezierCurveTo(px + s * 16, Y(pz + 30), px - s * 16, Y(pz + 60), px, Y(pz + 96)); }, 2.6);
  }
  // (the shell over the crown of the arch)
  for (let i = -5; i <= 5; i++) relief(() => { x.moveTo(cx, Y(spr + rise + 30)); x.quadraticCurveTo(cx + i * 7, Y(spr + rise + 58), cx + i * 9, Y(spr + rise + 78 - i * i * 1.1)); }, 3);
  relief(() => { x.arc(cx, Y(spr + rise + 30), 9, 0, 7); }, 4);
  // (beading along its edges and over the arch)
  const bead_ = (px, pz, q = 3) => { x.fillStyle = 'rgba(0,0,0,.7)'; x.beginPath(); x.arc(px + 1, Y(pz) + 1.2, q, 0, 7); x.fill(); x.fillStyle = 'rgb(84,75,68)'; x.beginPath(); x.arc(px, Y(pz), q, 0, 7); x.fill(); x.fillStyle = 'rgba(214,196,176,.55)'; x.beginPath(); x.arc(px - .9, Y(pz) - .9, q * .35, 0, 7); x.fill(); };
  for (let pz = 8; pz < h - 6; pz += 11) { bead_(10, pz); bead_(w - 10, pz); }
  for (let px = 10; px < w - 6; px += 11) bead_(px, h - 10);
  for (let i = 0; i <= 52; i++) { const a = Math.PI * (1 - i / 52); bead_(cx + Math.cos(a) * (hw + 21), spr + Math.sin(a) * (rise + 21), 3.4); }
  for (let i = 0; i < 380; i++) { x.fillStyle = r() < .5 ? `rgba(0,0,0,${.08 + r() * .2})` : `rgba(150,130,112,${.03 + r() * .1})`; x.beginPath(); x.ellipse(r() * w, r() * h, 1 + r() * 7, .6 + r() * 3, r() * 3, 0, 7); x.fill(); }
  grain(x, w, h, 12);
  return c;
}
// the globe's gores: seas toned old, lands in their washes, the graticule over them
function globeCanvas(canvas, grain, rng) {
  const w = 720, h = 360, [c, x] = canvas(w, h, 1.4), r = rng(919);
  x.fillStyle = 'rgb(150,150,122)'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 500; i++) { x.fillStyle = r() < .5 ? 'rgba(70,92,88,.1)' : 'rgba(196,184,142,.1)'; x.beginPath(); x.ellipse(r() * w, r() * h, 6 + r() * 30, 4 + r() * 18, r() * 3, 0, 7); x.fill(); }
  const washes = ['rgb(196,164,106)', 'rgb(168,138,92)', 'rgb(182,150,118)', 'rgb(150,142,92)', 'rgb(190,128,92)'];
  const land = (cx, cy, rx, ry, col) => {
    const pts = [];
    let q = 1;
    for (let a = 0; a < 40; a++) { const t = a / 40 * Math.PI * 2; q = clamp(q + (r() - .5) * .38, .55, 1.35); pts.push([cx + Math.cos(t) * rx * q, cy + Math.sin(t) * ry * q]); }
    x.beginPath(); pts.forEach(([px, py], i) => { const [nx, ny] = pts[(i + 1) % pts.length]; i || x.moveTo(px, py); x.quadraticCurveTo(px + (r() - .5) * rx * .12, py + (r() - .5) * ry * .12, (px + nx) / 2, (py + ny) / 2); }); x.closePath();
    x.fillStyle = col; x.fill(); x.strokeStyle = 'rgba(70,48,24,.7)'; x.lineWidth = .8; x.stroke();
    for (let i = 0; i < 24; i++) { x.fillStyle = 'rgba(80,56,28,.35)'; x.beginPath(); x.ellipse(cx + (r() - .5) * rx * 1.3, cy + (r() - .5) * ry * 1.3, .8 + r() * 2, .5 + r(), r() * 3, 0, 7); x.fill(); }
  };
  [[110, 96, 70, 44], [158, 148, 24, 22], [196, 222, 34, 58], [372, 100, 50, 28], [386, 190, 46, 62], [498, 96, 118, 52], [534, 168, 30, 24], [606, 250, 40, 26], [296, 40, 26, 18], [360, 352, 150, 14], [80, 40, 40, 14]].forEach(([cx, cy, rx, ry], i) => land(cx, cy, rx, ry, washes[i % washes.length]));
  x.strokeStyle = 'rgba(80,60,32,.4)'; x.lineWidth = .6;
  for (let i = 1; i < 12; i++) { x.beginPath(); x.moveTo(i * w / 12, 0); x.lineTo(i * w / 12, h); x.stroke(); }
  for (let j = 1; j < 6; j++) { x.beginPath(); x.moveTo(0, j * h / 6); x.lineTo(w, j * h / 6); x.stroke(); }
  x.strokeStyle = 'rgba(110,40,24,.55)'; x.lineWidth = 1.1; x.beginPath(); x.moveTo(0, h / 2); x.lineTo(w, h / 2); x.stroke();
  x.fillStyle = 'rgba(52,34,16,.8)'; x.font = 'italic 11px Baskerville, serif'; x.textAlign = 'center';
  x.fillText('OCEANUS ATLANTICUS', 270, 132); x.fillText('MARE PACIFICUM', 664, 120); x.fillText('Oceanus Indicus', 484, 226);
  grain(x, w, h, 14);
  return c;
}
// the mantel clock's face: enamel, Roman numerals, a ring of minutes
function dialCanvas(canvas) {
  const n = 128, [c, x] = canvas(n, n, 2);
  const g = x.createRadialGradient(n * .42, n * .38, 4, n / 2, n / 2, n * .55); g.addColorStop(0, '#f6efdc'); g.addColorStop(1, '#d8cba8'); x.fillStyle = g; x.beginPath(); x.arc(n / 2, n / 2, n / 2, 0, 7); x.fill();
  x.strokeStyle = '#2a1c10'; x.lineWidth = .8; for (const rr of [60, 52]) { x.beginPath(); x.arc(n / 2, n / 2, rr, 0, 7); x.stroke(); }
  for (let i = 0; i < 60; i++) { const a = i / 60 * Math.PI * 2; x.beginPath(); x.moveTo(n / 2 + Math.sin(a) * 56, n / 2 - Math.cos(a) * 56); x.lineTo(n / 2 + Math.sin(a) * (i % 5 ? 58 : 60), n / 2 - Math.cos(a) * (i % 5 ? 58 : 60)); x.stroke(); }
  x.fillStyle = '#22160c'; x.font = '600 11px Baskerville, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((t, i) => { const a = i / 12 * Math.PI * 2; x.save(); x.translate(n / 2 + Math.sin(a) * 43, n / 2 - Math.cos(a) * 43); x.rotate(a); x.fillText(t, 0, 0); x.restore(); });
  x.font = 'italic 7px Baskerville, serif'; x.fillText('Dent · London', n / 2, n * .66);
  return c;
}
function marbleCanvas(canvas, grain, rng, base, vein) {
  const w = 512, h = 512, [c, x] = canvas(w, h, 1), r = rng(base[0] * 7 + 3);
  x.fillStyle = `rgb(${base})`; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) { x.fillStyle = r() < .5 ? `rgba(${base.map((v) => v * .82 | 0)},.16)` : `rgba(${base.map((v) => Math.min(255, v * 1.12 | 0))},.2)`; x.beginPath(); x.ellipse(r() * w, r() * h, 6 + r() * 40, 4 + r() * 20, r() * 3, 0, 7); x.fill(); }
  for (let i = 0; i < 34; i++) {
    let px = r() * w, py = r() * h, a = r() * 6.28;
    x.strokeStyle = `rgba(${vein},${.12 + r() * .5})`; x.lineWidth = .4 + r() ** 3 * 3.2; x.beginPath(); x.moveTo(px, py);
    for (let j = 0; j < 26; j++) { a += (r() - .5) * 1.1; px += Math.cos(a) * 11; py += Math.sin(a) * 11; x.lineTo(px, py); }
    x.stroke();
  }
  grain(x, w, h, 10);
  return c;
}
function brickCanvas(canvas, grain, rng) {
  const w = 256, h = 192, [c, x] = canvas(w, h, 1), r = rng(131);
  x.fillStyle = 'rgb(26,18,14)'; x.fillRect(0, 0, w, h);
  for (let j = 0; j < 8; j++) for (let i = -1; i < 5; i++) { const px = i * 64 + (j % 2) * 32, py = j * 24; x.fillStyle = `rgb(${52 + r() * 26 | 0},${30 + r() * 14 | 0},${22 + r() * 10 | 0})`; x.fillRect(px + 2, py + 2, 60, 20); }
  const g = x.createRadialGradient(w / 2, h, 20, w / 2, h, w * .7); g.addColorStop(0, 'rgba(0,0,0,.1)'); g.addColorStop(.6, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,.8)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  grain(x, w, h, 20);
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
  const add = (geo, m, order = 0, matrix = toW, parent = grp) => {
    const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = order;
    o.matrixAutoUpdate = false; o.matrix.copy(matrix); o.matrixWorldNeedsUpdate = true;
    parent.add(o); return o;
  };
  const quad = (p, uv) => Quads().add(p, uv).geo();
  const lamp = window.Lamp?.GLSL || 'uniform vec4 lampS; uniform vec3 lampTint; vec3 lampLight(vec3 p, vec3 n, float s) { return vec3(1.0); } vec3 lampRoom() { return vec3(1.0); }';
  const winAt = W(0, ROOM.wall + 40, 620), fireAt = W(ROOM.breast - 60, ROOM.hearth, -430);
  const shared = { unit: { value: S * 1000 }, winLight: LU.winLight, fireLight: LU.fireLight, winAt: { value: winAt }, fireAt: { value: fireAt } };
  // a surface of the room (not a polished thing): matt, or velvet
  const surf = (tex, o = {}) => own(new THREE.ShaderMaterial({
    uniforms: { ...LU, ...shared, map: { value: tex }, opacity: { value: 1 }, amb: { value: o.amb ?? .4 }, velvet: { value: o.velvet ? 1 : 0 },
      gloss: { value: o.gloss || 0 }, rough: { value: o.rough ?? .45 }, glowing: { value: o.glowing || 0 }, winK: { value: o.winK ?? 1 }, cut: { value: o.cut ?? .004 }, tint: { value: new THREE.Vector3(...(o.tint || [1, 1, 1])) } },
    vertexShader: VS, fragmentShader: FS(lamp),
    side: o.side ?? THREE.DoubleSide, transparent: true, depthWrite: o.depthWrite ?? true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  }));
  const flatTex = (key, rgb) => once('chflat|' + key, () => T(keep('flat|' + key, () => { const [c, x] = canvas(8, 8, 1); x.fillStyle = `rgb(${rgb})`; x.fillRect(0, 0, 8, 8); grain(x, 8, 8, 8); return c; }), { repeat: true }));
  const goldTex = once('roomGold', () => { const [c, x] = canvas(192, 64, 2); x.fillStyle = gold(x, 0, 0, 192, 64); x.fillRect(0, 0, 192, 64); const r = rng(77); for (let i = 0; i < 500; i++) { x.fillStyle = r() < .6 ? `rgba(92,58,18,${.08 + r() * .22})` : `rgba(255,236,178,${.08 + r() * .2})`; x.beginPath(); x.ellipse(r() * 192, r() * 64, .4 + r() * 2.4, .3 + r() * .9, r() * 3, 0, 7); x.fill(); } grain(x, 192, 64, 14); return T(c, { repeat: true }); });
  const brass = mat(goldTex, { k: .42, lo: .45, gloss: 1, rough: .28, metal: 1 });
  const mahogTex = once('roomWalnut', () => T(plankOf(768, 96, [82, 54, 36], 37, false), { repeat: true }));
  const mahog = mat(mahogTex, { k: .55, lo: .3, gloss: .7, rough: .36, f0: .04 });   // (walnut: oiled)
  const uvLong = (f, p) => p.map(([x, y, z]) => (f === 'z0' || f === 'z1' ? [x / 600, y / 150] : f[0] === 'y' ? [x / 600, z / 150] : [y / 600, z / 150]));
  const box = (xs, ys, zs, m, order = 0, faces) => add(Quads().box(xs, ys, zs, faces, uvLong).geo(), m, order);

  // ---------------------------------------------------------------- walls, floor, ceiling
  const paper = once('paper', () => T(keep('paper', () => wallpaperCanvas(canvas, grain)), { repeat: true }));
  const wains = once('wainscot', () => T(keep('wainscot', () => wainscotCanvas(canvas, grain)), { repeat: true }));
  const paperM = surf(paper), wainsM = surf(wains, { gloss: .16, rough: .55 });
  const frieze = flatTex('frieze', '122,112,90');
  const friezeM = surf(frieze);
  const RAIL = 100, FRIEZE = 1225;
  // a stretch of wall in the plane of two of X, Y, Z: its corners (mm), its u along (mm)
  const wallPiece = (a, b, z0, z1, m, uAt, order) => {
    const p = [[a[0], a[1], z1], [b[0], b[1], z1], [b[0], b[1], z0], [a[0], a[1], z0]];
    const uv = m === paperM ? p.map((q) => [uAt(q) / 96, -q[2] / 128]) : p.map((q) => [uAt(q) / 420, (RAIL - q[2]) / 860]);
    add(quad(p, uv), m, order);
  };
  // (the papered field from z0 up, and the frieze over it)
  const upper = (a, b, z0, uAt, order) => { wallPiece(a, b, z0, FRIEZE, paperM, uAt, order); wallPiece(a, b, FRIEZE, ROOM.ceil, friezeM, uAt, order); };
  const { wall: Yw, left: Xl, breast: Xb, floor: Zf, ceil: Zc, win } = ROOM;
  const Xr = kit.right, Yb = kit.back;                                   // (the wall behind the cases, the one behind you)
  const ux = (q) => q[0], uy = (q) => q[1];
  // (the window wall: left and right of the opening, over it and under it)
  for (const [x0, x1] of [[Xl, win.x0], [win.x1, Xr]]) {
    upper([x0, Yw], [x1, Yw], RAIL, ux, -14);
    wallPiece([x0, Yw], [x1, Yw], Zf, RAIL, wainsM, ux, -14);
  }
  upper([win.x0, Yw], [win.x1, Yw], win.z1, ux, -14);
  wallPiece([win.x0, Yw], [win.x1, Yw], Zf, win.z0 - 20, wainsM, ux, -14);
  // (the side walls, and behind the reader)
  for (const X of [Xl, Xr]) {
    upper([X, Yb], [X, Yw], RAIL, uy, -15);
    wallPiece([X, Yb], [X, Yw], Zf, RAIL, wainsM, uy, -15);
  }
  upper([Xl, Yb], [Xr, Yb], RAIL, ux, -15);
  wallPiece([Xl, Yb], [Xr, Yb], Zf, RAIL, wainsM, ux, -15);
  // (the chair rail run round, moulded)
  const rail = profile([0, RAIL - 28], [10, RAIL - 24], 0, bead([10, RAIL - 24], [10, RAIL - 8], 6), 0, [4, RAIL - 6], [6, RAIL], [0, RAIL + 2]);
  const railRun = (pts) => add(moulding(pts, rail, (x, y, o, h, m) => [x + o * m[0], y + o * m[1], h]), mahog, -13);
  railRun([[Xl, -1500], [Xl, ROOM.hearth - 380]]);
  railRun([[Xl, ROOM.hearth + 380], [Xl, Yw], [win.x0 - 62, Yw]]);
  railRun([[win.x1 + 62, Yw], [Xr, Yw]]);
  // (the frieze's foot: a walnut moulding, a bead of brass along it)
  const fmould = profile([0, FRIEZE - 14], [7, FRIEZE - 12], 0, bead([7, FRIEZE - 12], [7, FRIEZE - 2], 4.5), 0, [3, FRIEZE], [0, FRIEZE + 2]);
  const fbead = profile([8.6, FRIEZE - 10], bead([8.6, FRIEZE - 10], [8.6, FRIEZE - 6.4], 1.6), [8.6, FRIEZE - 6.4]);
  for (const run of [[[Xl, -1500], [Xl, ROOM.hearth - 380]], [[Xl, ROOM.hearth + 380], [Xl, Yw], [Xr, Yw], [Xr, Yb]]]) {
    add(moulding(run, fmould, (x, y, o, h, m) => [x + o * m[0], y + o * m[1], h]), mahog, -13);
    add(moulding(run, fbead, (x, y, o, h, m) => [x + o * m[0], y + o * m[1], h]), brass, -12);
  }
  // (floor and ceiling)
  const parquet = once('parquet', () => T(keep('parquet', () => parquetCanvas(canvas, grain, rng)), { repeat: true }));
  const fl = (x0, x1, a, b, z, tex, tile, order, o) => add(quad([[x0, b, z], [x1, b, z], [x1, a, z], [x0, a, z]], [[x0 / tile[0], b / tile[1]], [x1 / tile[0], b / tile[1]], [x1 / tile[0], a / tile[1]], [x0 / tile[0], a / tile[1]]]), surf(tex, o), order);
  fl(Xl, Xr, Yb, Yw, Zf, parquet, [600, 600], -18, { gloss: .24, rough: .44 });
  const rug = once('rug', () => T(keep('rug', () => rugCanvas(canvas, grain, rng))));
  add(quad([[-1150, 900, Zf + 4], [1000, 900, Zf + 4], [1000, -900, Zf + 4], [-1150, -900, Zf + 4]]), surf(rug), -17);
  fl(Xl, Xr, Yb, Yw, Zc, flatTex('ceil', '172,160,136'), [8, 8], -18, { tint: [.6, .6, .6] });

  // ---------------------------------------------------------------- the desk's edge and legs
  {
    const D = ROOM.desk;
    const apron = Quads();
    apron.box([D.x0, D.x1], [D.y0, D.y1], [-46, -1], ['x0', 'x1', 'y0', 'y1'], uvLong);
    apron.box([D.x0 + 30, D.x1 - 30], [D.y0 + 30, D.y1 - 30], [-130, -46], ['x0', 'x1', 'y0', 'y1', 'z0'], uvLong);
    add(apron.geo(), mahog, -12);
    const leg = [[0, 0], [22, 0], [30, 8], [26, 20], [18, 30], [24, 60], [34, 140], [38, 380], [30, 520], [24, 560], [36, 580], [36, 620], [0, 620]];
    for (const lx of [D.x0 + 75, D.x1 - 75]) for (const ly of [D.y0 + 75, D.y1 - 75]) {
      const g = new THREE.LatheGeometry(leg.map(([r, h]) => new THREE.Vector2(r, h)), 28);
      g.rotateX(Math.PI / 2).translate(lx, ly, Zf);
      add(g, mahog, -12);
    }
  }

  // ---------------------------------------------------------------- the window
  const out = makeOutdoor({ texOf: (src, o) => T(src, o), camPos: LU.camPos, org: W(0, 0, 0), unitM: S * 1000 },
    [[-1600, Yw + ROOM.deep, 1900], [1600, Yw + ROOM.deep, 1900], [1600, Yw + ROOM.deep, -300], [-1600, Yw + ROOM.deep, -300]].map((p) => W(...p).toArray()),
    { eye0: kit.eye0.map((v) => v / 1000), yw: Yw / 1000, win: [win.x0, win.x1, win.z0, win.z1].map((v) => v / 1000) });
  grp.add(out.mesh); own(out.material);
  {
    const { x0, x1, z0, z1 } = win, back = Yw + ROOM.deep;
    // (the reveal panelled in walnut, as the shutters folded into it would be)
    const jamb = once('jamb', () => T(plankOf(128, 1024, [86, 58, 40], 57, true), { repeat: true }));
    const jambM = surf(jamb, { amb: .45, gloss: .2, rough: .5, winK: .8 });
    // (the sashes against the sky: their faces toward the room in its shade, the day behind them)
    const sashM = surf(jamb, { amb: .55, gloss: .22, rough: .46, winK: .05, tint: [.82, .8, .78] });
    const reveal = Quads(), uvJ = [[0, 0], [1.4, 0], [1.4, 1], [0, 1]];
    reveal.add([[x0, Yw, z1], [x0, back, z1], [x0, back, z0], [x0, Yw, z0]], uvJ);
    reveal.add([[x1, back, z1], [x1, Yw, z1], [x1, Yw, z0], [x1, back, z0]], uvJ);
    reveal.add([[x0, Yw, z1], [x1, Yw, z1], [x1, back, z1], [x0, back, z1]], [[0, 0], [0, 5], [1, 5], [1, 0]]);
    add(reveal.geo(), jambM, -13);
    const sill = profile([0, z0 - 22], [14, z0 - 20], 0, bead([14, z0 - 20], [14, z0 - 4], 7), 0, [10, z0 - 2], 0, [0, z0]);
    box([x0 - 60, x1 + 60], [Yw - 38, back], [z0 - 22, z0], mahog, -12);
    add(moulding([[x0 - 60, Yw - 38], [x1 + 60, Yw - 38]], sill, (x, y, o, h, m) => [x - o * m[0], y - o * m[1], h]), mahog, -12);
    // (three sashes under their meeting rails, the transom's lights over them: large panes of plate
    // glass, thin walnut between, the view whole)
    const fy = [back - 62, back - 26], frames = Quads(), MULL = 300, MEET = 520, TRAN = 850;
    const bar = (xa, xb, za, zb, ya = fy[0]) => frames.box([xa, xb], [ya, fy[1]], [za, zb], ['x0', 'x1', 'y0', 'z0', 'z1'], (f, p) => p.map(([px, , pz]) => [px / 300, pz / 900]));
    bar(x0, x0 + 36, z0, z1); bar(x1 - 36, x1, z0, z1); bar(x0, x1, z1 - 34, z1); bar(x0, x1, z0, z0 + 44);
    for (const mx of [-MULL, MULL]) bar(mx - 17, mx + 17, z0, z1, fy[0] - 8);
    bar(x0, x1, TRAN - 15, TRAN + 15, fy[0] - 12);
    bar(x0 + 36, x1 - 36, MEET - 11, MEET + 11, fy[0] + 6);
    add(frames.geo(), sashM, -12);
    // (brass fasteners at the meeting rails)
    for (const mx of [-460, 0, 460]) box([mx - 13, mx + 13], [fy[0] - 4, fy[0] + 6], [MEET - 6, MEET + 6], brass, -12);
    // (the glass)
    const glass = own(new THREE.ShaderMaterial({ uniforms: { ...LU, unit: shared.unit, opacity: { value: 1 }, dayK: { value: 1 } },
      vertexShader: VS, fragmentShader: GLASS_FS(lamp), transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }));
    add(quad([[x0, fy[1] - 4, z1], [x1, fy[1] - 4, z1], [x1, fy[1] - 4, z0], [x0, fy[1] - 4, z0]]), glass, -11);
    out.glass = glass;
    // (the architrave about the opening, mahogany)
    const arch = profile([0, 0], [0, 12], 0, bead([4, 12], [14, 12], 6), 0, [20, 8], ogee([20, 8], [48, 20]), 0, [56, 18], [62, 0]);
    add(moulding([[x0, z0], [x0, z1], [x1, z1], [x1, z0]], arch, (x, z, o, h, m) => [x + o * m[0] * -1, Yw - h, z + o * m[1] * -1]), mahog, -12);
  }
  // ---------------------------------------------------------------- the curtains on their pole
  // (honestly hung: rings on a plain brass pole, no pelmet or fringe; held back low on each side)
  {
    const FOLDS = 5;
    const velvet = surf(once('velvet', () => T(keep('velvet', () => velvetCanvas(canvas, grain, rng, FOLDS)), { repeat: true })), { velvet: 1, amb: .5 });
    const lerp_ = (a, b, t) => a + (b - a) * t, es = (t) => t * t * (3 - 2 * t);
    const POLE = 1168, Yp = Yw - 74, TOP = POLE - 24, BOT = Zf + 8, TIE = 300, vt = (TOP - TIE) / (TOP - BOT);
    const pole = new THREE.CylinderGeometry(10, 10, 1900, 24); pole.rotateZ(Math.PI / 2); pole.translate(0, Yp, POLE);
    add(pole, brass, -9);
    for (const s of [-1, 1]) {
      // (its ends turned: a collar and a ball; a bracket to the wall)
      const end = new THREE.LatheGeometry([[0, 0], [13, 0], [13, 8], [8, 10], [15, 18], [18, 28], [15, 38], [7, 44], [0, 45]].map(([r, h]) => new THREE.Vector2(r, h)), 24);
      end.rotateZ(-s * Math.PI / 2).translate(s * 950, Yp, POLE);
      add(end, brass, -9);
      box([s * 905 - 7, s * 905 + 7], [Yp, Yw], [POLE - 17, POLE - 9], brass, -9);
      add(new THREE.CylinderGeometry(24, 24, 6, 24).translate(s * 905, Yw - 3, POLE - 13), brass, -9);
      const inner = (v) => (v < vt ? lerp_(566, 716, Math.pow(v / vt, 1.6)) : lerp_(716, 646, es(Math.min(1, (v - vt) / (1 - vt) * 1.6))));
      const outer = (v) => (v < vt ? lerp_(884, 858, es(v / vt)) : lerp_(858, 896, es(Math.min(1, (v - vt) / (1 - vt) * 1.8))));
      const g = Quads().grid(60, 64, (i, j) => {
        const u = i / 60, v = j / 64, A = v < vt ? lerp_(26, 14, es(v / vt)) : lerp_(14, 36, es(Math.min(1, (v - vt) * 3)));
        const swell = Math.exp(-(((v - vt) / .06) ** 2));
        const X = s * lerp_(outer(v), inner(v), u);
        const Y = Yp + 4 - A * Math.sin(u * Math.PI * 2 * FOLDS) - 16 * swell * Math.sin(u * Math.PI) - (v < vt ? 22 * Math.sin(Math.PI * v / vt) * u : 0);
        const Z = lerp_(TOP, BOT, v) + (v < vt ? -40 * u * u * Math.sin(Math.PI * v / vt) : 0);
        return [[X, Y, Z], [u, v * 2]];
      }).geo();
      add(g, velvet, -10);
      // (a ring about the pole at each fold's back, a little eye under it to the cloth)
      for (let k = 0; k < FOLDS; k++) {
        const u = (k + .75) / FOLDS, X = s * lerp_(outer(0), inner(0), u);
        add(new THREE.TorusGeometry(14, 2.6, 8, 28).rotateY(Math.PI / 2).translate(X, Yp, POLE - 2), brass, -9);
        add(new THREE.TorusGeometry(4, 1.1, 6, 14).rotateY(Math.PI / 2).translate(X, Yp + 4, POLE - 19), brass, -9);
      }
      // (held back by a band of the same velvet to a brass hook on the wall)
      const cx = s * (inner(vt) + outer(vt)) / 2, rx = (outer(vt) - inner(vt)) / 2 + 9;
      const band = new THREE.TorusGeometry(1, .12, 8, 48); band.scale(rx, 40, 150); band.rotateY(s * .12); band.translate(cx, Yw - 66, TIE - 4);
      add(band, velvet, -10);
      add(new THREE.SphereGeometry(13, 18, 12).translate(s * (outer(vt) + 22), Yw - 22, TIE + 6), brass, -10);
    }
  }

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
  // a picture fastened flat to the wall: its middle (mm); the painting (key, or the study's own kind
  // where the key's is not there) and its largest size within the frame; facing 'front' (on the window
  // wall) or 'east' (on the side wall or the chimney breast, facing into the room); s: how bold the frame
  function picture(at, key, kind, iw, ih, facing = 'front', s = 3) {
    const bmp = gallery?.[key], i = 17.8 * s;
    let pw = iw, ph = ih;
    if (bmp) { const a = bmp.width / bmp.height; if (a > iw / ih) ph = iw / a; else pw = ih * a; }
    const w = pw + 2 * i, h = ph + 2 * i;
    const M = toW.clone().multiply(new THREE.Matrix4().makeTranslation(...at)).multiply(new THREE.Matrix4().makeRotationZ(facing === 'east' ? Math.PI / 2 : 0));
    const L = new THREE.Vector3(...(facing === 'east' ? [.55, .45, .7] : [-.35, -.75, .56])).normalize();
    const lit = (tex, o) => { const m = mat(tex, o); m.uniforms.L.value.copy(L); return m; };
    // (its shadow, cast down and to the right of the light)
    add(quad([[-w * .62 + 14, -1, h * .62 - 20], [w * .62 + 14, -1, h * .62 - 20], [w * .62 + 14, -1, -h * .62 - 20], [-w * .62 + 14, -1, -h * .62 - 20]]), surf(shadowTex, { depthWrite: false }), -9, M);
    const rect = [[-w / 2, -h / 2], [-w / 2, h / 2], [w / 2, h / 2], [w / 2, -h / 2]];
    const wallAt = (x, z, o, hh, m) => [x + o * s * m[0], -2 - hh * s, z + o * s * m[1]];
    add(moulding(rect, goldBody.pr, wallAt, { closed: true, uvL: 300, v: goldBody.v, frame: true }), lit(frameTex, { k: .55, lo: .34, gloss: .7, rough: .4, metal: .85, relief: goldRelief }), -7, M);
    add(moulding(rect, slipBody.pr, wallAt, { closed: true, uvL: 200, v: slipBody.v, frame: true }), lit(ebon, { k: .5, gloss: .8, rough: .3, f0: .045, relief: slipRelief }), -7, M);
    const tex = bmp ? once('painting|' + key, () => { const t = T(rebated(bmp, bmp.width / pw)); t.anisotropy = 8; return t; })
      : once('picture|' + kind, () => T(rebated(keep(`picture|${kind}|${pw | 0}|${ph | 0}`, () => paintingCanvas(canvas, grain, rng, kind, Math.round(pw / 1.6), Math.round(ph / 1.6))), Math.round(pw / 1.6) / pw)));
    add(quad([[-pw / 2, -2 - 2.4 * s, ph / 2], [pw / 2, -2 - 2.4 * s, ph / 2], [pw / 2, -2 - 2.4 * s, -ph / 2], [-pw / 2, -2 - 2.4 * s, -ph / 2]]), lit(tex, { k: .34, lo: .55, gloss: .35, rough: .3, f0: .035 }), -6, M);
  }
  // (few and large: on the window wall the Wanderer above the sea of fog, over the chimney piece the
  // park at Wivenhoe, on the wall beside it the moonlit Tyne)
  picture([-1180, Yw, 600], 'wanderer', 'peaks', 430, 560, 'front', 2.7);
  picture([ROOM.breast, ROOM.hearth, 806], 'wivenhoe', 'park', 640, 360, 'east', 3);
  picture([Xl, ROOM.hearth - 720, 640], 'keelmen', 'sea', 560, 420, 'east', 2.6);

  // ---------------------------------------------------------------- the chimney piece
  const flames = [], candles = [], steams = [];
  let hands = null;
  {
    const Y = ROOM.hearth;
    // (the breast standing out of the wall, papered; its frieze with the wall's)
    upper([Xb, Y - 380], [Xb, Y + 380], 260, uy, -13);
    for (const s of [-1, 1]) upper([Xl, Y + s * 380], [Xb, Y + s * 380], Zf, ux, -13);
    add(moulding([[Xl, Y - 380], [Xb, Y - 380], [Xb, Y + 380], [Xl, Y + 380]], fmould, (x, y, o, h, m) => [x + o * m[0], y + o * m[1], h]), mahog, -12);
    // (a mantel of black slate, its panels of green marble)
    const marble = once('slate', () => T(keep('slate', () => marbleCanvas(canvas, grain, rng, [50, 47, 45], '150,140,126')), { repeat: true }));
    const dmarble = once('verde', () => T(keep('verde', () => marbleCanvas(canvas, grain, rng, [44, 62, 50], '178,190,168')), { repeat: true }));
    const mm = mat(marble, { k: .5, lo: .35, gloss: .85, rough: .18, f0: .05 }), gm = mat(dmarble, { k: .5, lo: .35, gloss: .9, rough: .14, f0: .05 });
    for (const m of [mm, gm]) m.uniforms.L.value.set(.55, .45, .7).normalize();
    const uvM = (f, p) => p.map(([x, y, z]) => (f[0] === 'x' ? [y / 600, z / 600] : f[0] === 'y' ? [x / 600, z / 600] : [x / 600, y / 600]));
    const stone = (xs, ys, zs, m = mm, order = -12) => add(Quads().box(xs, ys, zs, undefined, uvM).geo(), m, order);
    for (const s of [-1, 1]) {
      const ya = Y + s * 245, yb = Y + s * 350;
      stone([Xb, Xb + 34], [Math.min(ya, yb), Math.max(ya, yb)], [Zf, 160]);
      stone([Xb + 34, Xb + 46], [Math.min(ya, yb) + 20, Math.max(ya, yb) - 20], [Zf + 90, 100], gm);
      stone([Xb, Xb + 48], [Math.min(ya, yb) - 6, Math.max(ya, yb) + 6], [Zf, Zf + 84]);
      stone([Xb, Xb + 62], [Y + s * 320 - 26, Y + s * 320 + 26], [160, 262]);      // (the corbels)
    }
    stone([Xb, Xb + 30], [Y - 245, Y + 245], [150, 262]);
    stone([Xb + 30, Xb + 40], [Y - 180, Y + 180], [178, 234], gm);
    add(new THREE.LatheGeometry([[0, 0], [34, 0], [31, 5], [26, 8], [18, 7], [14, 10], [11, 10], [7, 15], [0, 16]].map(([r, h]) => new THREE.Vector2(r, h)), 40).rotateZ(-Math.PI / 2).translate(Xb + 40, Y, 206), brass, -11);
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; add(new THREE.SphereGeometry(4.2, 10, 8).translate(Xb + 44, Y + Math.cos(a) * 41, 206 + Math.sin(a) * 41), brass, -11); }
    stone([Xb - 20, Xb + 90], [Y - 385, Y + 385], [262, 300]);                        // (the shelf)
    stone([Xb - 20, Xb + 104], [Y - 398, Y + 398], [300, 316]);
    stone([Xb, Xb + 250], [Y - 385, Y + 385], [Zf, Zf + 26], gm, -16);                // (the hearth)
    // the firebox
    const brick = once('brick', () => T(keep('brick', () => brickCanvas(canvas, grain, rng))));
    const soot = surf(brick, { amb: .2, tint: [.56, .48, .44] });
    const bx = Xb - 150, fb = Quads();
    fb.add([[bx, Y - 200, 150], [bx, Y + 200, 150], [bx, Y + 200, Zf], [bx, Y - 200, Zf]]);
    fb.add([[Xb, Y - 245, 150], [bx, Y - 200, 150], [bx, Y - 200, Zf], [Xb, Y - 245, Zf]]);
    fb.add([[bx, Y + 200, 150], [Xb, Y + 245, 150], [Xb, Y + 245, Zf], [bx, Y + 200, Zf]]);
    fb.add([[Xb, Y - 245, 150], [Xb, Y + 245, 150], [bx, Y + 200, 150], [bx, Y - 200, 150]]);
    add(fb.geo(), soot, -13);
    // (its floor, ash lying on it)
    const ash = once('ash', () => T(keep('ash', () => { const [cc, x] = canvas(128, 128, 1), r = rng(88); x.fillStyle = 'rgb(46,40,37)'; x.fillRect(0, 0, 128, 128); for (let i = 0; i < 700; i++) { x.fillStyle = r() < .55 ? `rgba(150,140,130,${.05 + r() * .2})` : `rgba(10,8,6,${.2 + r() * .4})`; x.beginPath(); x.ellipse(r() * 128, r() * 128, .6 + r() * 4, .5 + r() * 2, r() * 3, 0, 7); x.fill(); } grain(x, 128, 128, 16); return cc; }), { repeat: true }));
    add(quad([[bx, Y - 202, Zf + 27], [bx, Y + 202, Zf + 27], [Xb + 2, Y + 247, Zf + 27], [Xb + 2, Y - 247, Zf + 27]], [[0, 0], [2.6, 0], [2.6, 1], [0, 1]]), surf(ash, { amb: .2 }), -14);
    const iron = mat(flatTex('iron', '30,26,24'), { k: .6, lo: .25, gloss: 1, rough: .35, metal: .6 });
    {
      // (the register: cast iron filling the opening over an arch, scrolls cast in its spandrels)
      const HW = 200, SPRING = -360, RISE = 132, FOOT = Zf + 26, TOP = 150;
      const plate = new THREE.Shape([new THREE.Vector2(-246, Zf), new THREE.Vector2(246, Zf), new THREE.Vector2(246, TOP), new THREE.Vector2(-246, TOP)]);
      const arch = [];
      for (let i = 0; i <= 40; i++) { const a = Math.PI * (1 - i / 40); arch.push(new THREE.Vector2(Math.cos(a) * HW, SPRING + Math.sin(a) * RISE)); }
      plate.holes.push(new THREE.Path([new THREE.Vector2(-HW, FOOT), ...arch, new THREE.Vector2(HW, FOOT)]));
      const g = new THREE.ShapeGeometry(plate), uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + 246) / 492, (TOP - uv.getY(i)) / (TOP - Zf));   // (v down the picture)
      const M = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)).setPosition(Xb - 4, Y, 0);
      g.applyMatrix4(M);
      const cast = once('register', () => T(keep('register', () => registerCanvas(canvas, grain, rng, 492, TOP - Zf, HW, SPRING - Zf, RISE))));
      add(g, mat(cast, { k: .55, lo: .3, gloss: 1, rough: .38, metal: .55 }), -12);
      // (a bead of brass about the arch and down its jambs)
      const run = [new THREE.Vector3(Xb - 2, Y - HW - 7, FOOT), ...arch.map((p) => new THREE.Vector3(Xb - 2, Y + p.x * (1 + 7 / HW), p.y + 7 * Math.max(0, (p.y - SPRING) / RISE))), new THREE.Vector3(Xb - 2, Y + HW + 7, FOOT)];
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(run, false, 'catmullrom', .05), 160, 4.5, 8), brass, -11);
      for (const s of [-1, 1]) add(new THREE.LatheGeometry([[0, 0], [15, 0], [13, 3], [8, 3.5], [6, 6.5], [0, 8]].map(([r, h]) => new THREE.Vector2(r, h)), 28).rotateZ(-Math.PI / 2).translate(Xb - 4, Y + s * 186, -236), brass, -11);
    }
    {
      // (the fender about the hearth: a pierced brass rail between turned posts)
      const fx = Xb + 222, fy0 = Y - 352, fy1 = Y + 352, z0 = Zf + 26;
      const bar = (a, b, r) => { const d = new THREE.Vector3().subVectors(b, a), g = new THREE.CylinderGeometry(r, r, d.length(), 10); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); add(g, brass, -10); };
      const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
      const sides = [[V3(Xb + 46, fy0, z0), V3(fx, fy0, z0)], [V3(fx, fy0, z0), V3(fx, fy1, z0)], [V3(fx, fy1, z0), V3(Xb + 46, fy1, z0)]];
      for (const [a, b] of sides) {
        for (const dz of [8, 62]) bar(V3(a.x, a.y, a.z + dz), V3(b.x, b.y, b.z + dz), dz > 20 ? 6.5 : 8);
        const n = Math.max(1, Math.round(a.distanceTo(b) / 34));
        for (let i = 1; i < n; i++) { const p = a.clone().lerp(b, i / n); bar(V3(p.x, p.y, z0 + 8), V3(p.x, p.y, z0 + 62), 2.4); add(new THREE.SphereGeometry(4.6, 10, 8).translate(p.x, p.y, z0 + 35), brass, -10); }
      }
      for (const [x, y] of [[Xb + 46, fy0], [fx, fy0], [fx, fy1], [Xb + 46, fy1]]) {
        add(new THREE.LatheGeometry([[0, 0], [17, 0], [15, 7], [9, 12], [11, 40], [8, 66], [14, 72], [12, 78], [6, 82], [13, 92], [10, 102], [0, 106]].map(([r, h]) => new THREE.Vector2(r, h)), 24).rotateX(Math.PI / 2).translate(x, y, z0), brass, -10);
      }
      // (the fire irons in their stand beside it: poker, tongs and shovel, brass-knobbed)
      const bx_ = Xb + 120, by_ = Y + 292, top = z0 + 470;
      bar(V3(bx_, by_, z0), V3(bx_, by_, top - 40), 6);
      add(new THREE.LatheGeometry([[0, 0], [62, 0], [58, 8], [30, 14], [12, 26], [0, 28]].map(([r, h]) => new THREE.Vector2(r, h)), 28).rotateX(Math.PI / 2).translate(bx_, by_, z0), brass, -10);
      bar(V3(bx_, by_ - 44, top - 60), V3(bx_, by_ + 44, top - 60), 5);
      for (const [dy, lean] of [[-40, -10], [0, 4], [40, 12]]) {
        const a = V3(bx_ + 14, by_ + dy + lean, z0 + 36), b = V3(bx_ + 10, by_ + dy, top + 4);
        bar(a, b, 4);
        add(new THREE.SphereGeometry(11, 16, 12).translate(b.x, b.y, b.z + 8), brass, -10);
      }
      add(Quads().box([bx_ + 8, bx_ + 22], [by_ + 20, by_ + 84], [z0 + 24, z0 + 100], undefined, uvLong).geo(), iron, -10);
      add(new THREE.SphereGeometry(10, 12, 10).translate(bx_ + 14, by_ - 50, z0 + 32), iron, -10);
    }
    // (the iron basket on its legs, the logs in it)
    const ib = Quads(), gx = Xb - 60;
    for (let i = 0; i <= 8; i++) { const yy = Y - 168 + i * 42; ib.box([gx - 6, gx + 6], [yy - 5, yy + 5], [-440, -318], undefined, uvLong); }
    ib.box([gx - 8, gx + 8], [Y - 180, Y + 180], [-446, -436], undefined, uvLong).box([gx - 9, gx + 9], [Y - 180, Y + 180], [-322, -312], undefined, uvLong);
    for (const s of [-1, 1]) ib.box([gx - 10, gx + 10], [Y + s * 175 - 9, Y + s * 175 + 9], [Zf + 26, -300], undefined, uvLong);
    add(ib.geo(), iron, -12);
    for (const s of [-1, 1]) add(new THREE.SphereGeometry(18, 20, 14).translate(gx, Y + s * 175, -288), brass, -12);
    const bark = once('bark', () => { const [c, x] = canvas(128, 64, 1), r = rng(41); x.fillStyle = 'rgb(66,46,30)'; x.fillRect(0, 0, 128, 64); for (let i = 0; i < 240; i++) { x.fillStyle = r() < .6 ? `rgba(20,12,6,${.3 + r() * .5})` : `rgba(140,106,70,${.15 + r() * .3})`; x.fillRect(r() * 128, r() * 64, 4 + r() * 22, .8 + r() * 2.4); } grain(x, 128, 64, 22); return T(c, { repeat: true }); });
    const logM = surf(bark, { amb: .35 });
    for (const [dx, dz, len, ang] of [[-96, -404, 300, .08], [-136, -398, 270, -.12], [-112, -356, 250, .2]]) {
      const g = new THREE.CylinderGeometry(27, 31, len, 14); g.rotateZ(ang * .4); g.rotateX(ang); g.translate(Xb + dx, Y + ang * 80, dz);
      add(g, logM, -12);
    }
    const ember = own(new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, k: { value: 0 } }, vertexShader: VS_UV, transparent: true, depthWrite: false,
      fragmentShader: `uniform float time, k; varying vec2 vUv;
        float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() { float v = n(vUv * vec2(26.0, 7.0) + vec2(0.0, time * 0.35)); float g = smoothstep(0.52, 0.85, v) * (1.0 - smoothstep(0.25, 0.5, length((vUv - 0.5) * vec2(1.0, 1.6))));
          gl_FragColor = vec4(vec3(1.0, 0.36, 0.06) * g * k, g * k * 0.5); }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    add(quad([[Xb - 40, Y - 190, -360], [Xb - 40, Y + 190, -360], [Xb - 40, Y + 190, -450], [Xb - 40, Y - 190, -450]]), ember, -11);
    flames.push(ember);
    for (const [dx, wd, ht, seed] of [[-74, 360, 330, 1], [-120, 300, 400, 5.3], [-50, 250, 240, 9.1]]) {
      const m = own(new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, k: { value: 0 }, seed: { value: seed } }, vertexShader: VS_UV, fragmentShader: FIRE_FS,
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
      const z = -420;
      add(quad([[Xb + dx, Y - wd / 2, z + ht], [Xb + dx, Y + wd / 2, z + ht], [Xb + dx, Y + wd / 2, z], [Xb + dx, Y - wd / 2, z]], [[0, 1], [1, 1], [1, 0], [0, 0]]), m, -10);
      flames.push(m);
    }
    // the clock on the mantel, keeping the time
    {
      const zc = 316, cx = Xb + 36, case_ = mat(once('clockwood', () => T(plankOf(256, 256, [70, 30, 18], 61, true), { repeat: true })), { k: .5, lo: .32, gloss: 1, rough: .2, f0: .045 });
      case_.uniforms.L.value.set(.55, .45, .7).normalize();
      stone([cx - 48, cx + 42], [Y - 112, Y + 112], [zc, zc + 22], gm, -9);
      add(Quads().box([cx - 40, cx + 34], [Y - 92, Y + 92], [zc + 22, zc + 158], undefined, uvLong).geo(), case_, -9);
      const arch = new THREE.CylinderGeometry(92, 92, 74, 40, 1, false, -Math.PI / 2, Math.PI);
      arch.rotateZ(Math.PI / 2); arch.rotateX(Math.PI / 2); arch.translate(cx - 3, Y, zc + 158);
      add(arch, case_, -9);
      for (const s of [-1, 1]) add(new THREE.LatheGeometry([[0, 0], [9, 0], [11, 8], [5, 14], [8, 22], [2, 34], [0, 34]].map(([r, h]) => new THREE.Vector2(r, h)), 16).rotateX(Math.PI / 2).translate(cx + 12, Y + s * 80, zc + 158), brass, -9);
      add(new THREE.LatheGeometry([[0, 0], [14, 0], [6, 10], [11, 20], [3, 34], [0, 34]].map(([r, h]) => new THREE.Vector2(r, h)), 16).rotateX(Math.PI / 2).translate(cx - 3, Y, zc + 248), brass, -9);
      const face = mat(once('dial', () => T(keep('dial', () => dialCanvas(canvas)))), { k: .2, lo: .6, gloss: .8, rough: .12 });
      face.uniforms.L.value.set(.55, .45, .7).normalize();
      const dz = zc + 128, fx = cx + 35.5, R = 66;
      add(quad([[fx, Y - R, dz + R], [fx, Y + R, dz + R], [fx, Y + R, dz - R], [fx, Y - R, dz - R]]), face, -8);
      add(new THREE.TorusGeometry(R + 3, 5, 10, 48).rotateY(Math.PI / 2).translate(fx, Y, dz), brass, -8);
      const handM = mat(flatTex('hand', '18,12,8'), { k: .3, lo: .5 });
      const hand = (len, wd, off) => {
        const g = new THREE.Group(); g.matrixAutoUpdate = false;
        add(Quads().box([0, 1.5], [-wd / 2, wd / 2], [-9, len], undefined, uvLong).geo(), handM, -7, new THREE.Matrix4(), g);
        g.userData = { base: toW.clone().multiply(new THREE.Matrix4().makeTranslation(fx + off, Y, dz)) };
        grp.add(g); return g;
      };
      hands = [hand(34, 7, 2), hand(52, 4.5, 4)];
      add(new THREE.SphereGeometry(6, 16, 12).translate(fx + 6, Y, dz), brass, -6);
    }
    // candlesticks at the mantel's ends, and a pair of blue-and-white vases
    const wax = mat(flatTex('wax', '226,214,186'), { k: .5, lo: .45, gloss: .4, rough: .4 });
    const glowTex = once('flameGlow', () => { const [c, x] = canvas(64, 96, 1); const g = x.createRadialGradient(32, 58, 2, 32, 52, 34); g.addColorStop(0, 'rgba(255,236,190,1)'); g.addColorStop(.18, 'rgba(255,196,96,.75)'); g.addColorStop(1, 'rgba(255,140,40,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 96); x.fillStyle = 'rgba(255,250,224,1)'; x.beginPath(); x.moveTo(32, 36); x.quadraticCurveTo(39, 56, 32, 64); x.quadraticCurveTo(25, 56, 32, 36); x.fill(); return T(c); });
    for (const s of [-1, 1]) {
      const cy = Y + s * 305, cx = Xb + 38;
      add(new THREE.LatheGeometry([[0, 0], [38, 0], [40, 8], [18, 16], [10, 30], [15, 44], [8, 56], [7, 112], [14, 122], [9, 132], [19, 144], [20, 150], [0, 150]].map(([r, h]) => new THREE.Vector2(r, h)), 24).rotateX(Math.PI / 2).translate(cx, cy, 316), brass, -9);
      add(new THREE.CylinderGeometry(10, 10.5, 110, 20).rotateX(Math.PI / 2).translate(cx, cy, 316 + 205), wax, -9);
      const glow = own(new THREE.ShaderMaterial({ uniforms: { map: { value: glowTex }, k: { value: 0 } }, vertexShader: VS_UV, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        fragmentShader: 'uniform sampler2D map; uniform float k; varying vec2 vUv; void main() { vec4 c = texture2D(map, vUv); gl_FragColor = vec4(c.rgb * k, c.a * k * 0.3); }',
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
      add(quad([[cx + 2, cy - 40, 666], [cx + 2, cy + 40, 666], [cx + 2, cy + 40, 546], [cx + 2, cy - 40, 546]], [[0, 0], [1, 0], [1, 1], [0, 1]]), glow, -5);
      candles.push(glow);
    }
    const china = once('china', () => { const [c, x] = canvas(256, 128, 1), r = rng(71); x.fillStyle = 'rgb(224,228,226)'; x.fillRect(0, 0, 256, 128); x.strokeStyle = 'rgb(38,62,130)'; x.fillStyle = 'rgba(38,62,130,.85)'; x.lineWidth = 2; for (const y of [8, 16, 104, 118]) { x.beginPath(); x.moveTo(0, y); x.lineTo(256, y); x.stroke(); } for (let i = 0; i < 26; i++) { const px = r() * 256, py = 30 + r() * 62; x.beginPath(); for (let k = 0; k < 5; k++) { x.ellipse(px + Math.cos(k * 1.26) * 6, py + Math.sin(k * 1.26) * 6, 5, 2.6, k * 1.26, 0, 7); } x.fill(); x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + 14, py - 10 * r(), px + 24, py + (r() - .5) * 20); x.stroke(); } return T(c, { repeat: true }); });
    const chinaM = mat(china, { k: .5, lo: .4, gloss: 1, rough: .08, f0: .05 });
    chinaM.uniforms.L.value.set(.55, .45, .7).normalize();
    for (const s of [-1, 1]) add(new THREE.LatheGeometry([[0, 0], [24, 0], [22, 8], [40, 34], [46, 62], [36, 96], [16, 116], [14, 132], [24, 144], [20, 146], [0, 140]].map(([r, h]) => new THREE.Vector2(r, h)), 32).rotateX(Math.PI / 2).translate(Xb + 34, Y + s * 190, 316), chinaM, -9);
  }

  // ---------------------------------------------------------------- the globe by the window
  {
    const gx = 880, gy = 1040, gz = -80, R = 135;
    const wood = mahog;
    const reach = gz - R - 52 - (Zf + 60);              // (its stem as long as from its feet to under it)
    const foot = [[0, 0], [46, 0], [52, 10], [30, 22], [18, 40], [22, 70], [15, 130], [20, .56 * reach], [14, .86 * reach], [26, .92 * reach], [20, .95 * reach], [28, .98 * reach], [0, reach]];
    add(new THREE.LatheGeometry(foot.map(([r, h]) => new THREE.Vector2(r, h)), 28).rotateX(Math.PI / 2).translate(gx, gy, Zf + 60), wood, -9);
    for (let k = 0; k < 3; k++) {
      const a = k * Math.PI * 2 / 3 + .5, p = (r_, z) => new THREE.Vector3(gx + Math.cos(a) * r_, gy + Math.sin(a) * r_, z);
      add(new THREE.TubeGeometry(new THREE.CubicBezierCurve3(p(12, Zf + 180), p(100, Zf + 170), p(90, Zf + 40), p(170, Zf + 18)), 24, 15, 10), wood, -9);
      add(new THREE.SphereGeometry(21, 14, 10).translate(...p(170, Zf + 18).toArray()), brass, -9);
    }
    const tilt = new THREE.Matrix4().makeTranslation(gx, gy, gz).multiply(new THREE.Matrix4().makeRotationY(.41));
    const map = once('globe', () => T(keep('globe', () => globeCanvas(canvas, grain, rng)), { repeat: true }));
    const gm = mat(map, { k: .62, lo: .3, gloss: .8, rough: .2, f0: .045 });
    const sphere = new THREE.SphereGeometry(R, 48, 32); sphere.rotateX(Math.PI / 2); sphere.rotateZ(2.6);
    { const uv = sphere.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); }
    sphere.applyMatrix4(tilt);
    add(sphere, gm, -8);
    const meridian = new THREE.TorusGeometry(R + 9, 5, 10, 72); meridian.rotateX(Math.PI / 2); meridian.applyMatrix4(tilt);
    add(meridian, brass, -8);
    add(new THREE.CylinderGeometry(4, 4, 2 * R + 46, 10).rotateX(Math.PI / 2).applyMatrix4(tilt), brass, -8);
    const horizon = new THREE.TorusGeometry(R + 22, 11, 6, 72); horizon.scale(1, 1, .45); horizon.translate(gx, gy, gz - 8);
    add(horizon, wood, -8);
    for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3 + .5; add(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(gx, gy, gz - R - 30), new THREE.Vector3(gx + Math.cos(a) * 150, gy + Math.sin(a) * 150, gz - R), new THREE.Vector3(gx + Math.cos(a) * (R + 20), gy + Math.sin(a) * (R + 20), gz - 12)), 20, 9, 8), wood, -8); }
    add(new THREE.CylinderGeometry(10, 13, 40, 14).rotateX(Math.PI / 2).translate(gx, gy, gz - R - 34), wood, -8);
  }

  // ---------------------------------------------------------------- a fern on the sill, in its pot
  {
    const [px, py, pz] = [430, Yw + 52, win.z0];
    // (its pot glazed dark green, a lighter band about it)
    const clay = surf(once('glaze', () => T(keep('glaze', () => { const [cc, x] = canvas(256, 128, 1), r = rng(63); x.fillStyle = 'rgb(38,66,56)'; x.fillRect(0, 0, 256, 128); for (let i = 0; i < 500; i++) { x.fillStyle = r() < .5 ? `rgba(8,24,18,${.08 + r() * .2})` : `rgba(130,170,140,${.04 + r() * .12})`; x.beginPath(); x.ellipse(r() * 256, r() * 128, 1 + r() * 7, 1 + r() * 4, r() * 3, 0, 7); x.fill(); } x.fillStyle = 'rgba(206,176,112,.75)'; x.fillRect(0, 22, 256, 2.4); x.fillRect(0, 30, 256, 1.2); grain(x, 256, 128, 9); return cc; }), { repeat: true })), { amb: .6, gloss: .8, rough: .14, winK: .45 });
    const pot = new THREE.LatheGeometry([[0, 0], [40, 0], [43, 4], [56, 72], [62, 73], [63, 86], [57, 87], [55, 80], [0, 80]].map(([r, h]) => new THREE.Vector2(r, h)), 36);
    add(pot.rotateX(Math.PI / 2).translate(px, py, pz), clay, -10);
    add(new THREE.LatheGeometry([[0, 0], [58, 0], [66, 9], [63, 10], [54, 4], [0, 4]].map(([r, h]) => new THREE.Vector2(r, h)), 36).rotateX(Math.PI / 2).translate(px, py, pz - 1), clay, -10);
    add(new THREE.CircleGeometry(54, 32).translate(px, py, pz + 81), surf(flatTex('soil', '44,30,20'), { amb: .5 }), -10);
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
    const leafM = surf(frond, { amb: .55, gloss: .18, rough: .45, winK: .5, cut: .45 });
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
  }
  // the tea's steam, rising and curling
  {
    const [X, Y] = ROOM.cup;
    const steam = own(new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, studyTint: LU.studyTint }, vertexShader: VS_UV, side: THREE.DoubleSide, transparent: true, depthWrite: false,
      fragmentShader: `uniform float time; uniform vec3 studyTint; varying vec2 vUv;
        float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          float up = 1.0 - vUv.y;
          float sway = (n(vec2(up * 2.6 - time * 0.33, 3.1)) - 0.5) * 0.62 * up + (n(vec2(up * 6.0 - time * 0.7, 9.4)) - 0.5) * 0.18 * up;
          float x = vUv.x - 0.5 - sway, wide = 0.07 + 0.2 * up;
          float body = 1.0 - smoothstep(wide * 0.2, wide, abs(x));
          float w = n(vec2((vUv.x - sway) * 7.0, up * 6.0 - time * 0.9)) * 0.65 + n(vec2((vUv.x - sway) * 15.0 + 5.0, up * 13.0 - time * 1.7)) * 0.35;
          float a = body * smoothstep(0.38, 0.78, w) * smoothstep(0.0, 0.14, up) * (1.0 - smoothstep(0.4, 1.0, up)) * 0.3;
          gl_FragColor = vec4(vec3(0.9, 0.88, 0.84) * mix(vec3(1.0), studyTint, 0.75) * a, a);
        }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    for (const a of [0, 1.15]) {
      const dx = Math.cos(a) * 40, dy = Math.sin(a) * 40;
      add(quad([[X - dx, Y - dy, 222], [X + dx, Y + dy, 222], [X + dx, Y + dy, 66], [X - dx, Y - dy, 66]], [[0, 0], [1, 0], [1, 1], [0, 1]]), steam, 8);
    }
    steams.push(steam);
  }

  // ---------------------------------------------------------------- what moves with the hours
  const winBox = new THREE.Box3().setFromPoints([W(win.x0, Yw, win.z0), W(win.x1, Yw + 40, win.z1)]);
  const hearthBox = new THREE.Box3().setFromPoints([W(Xl, ROOM.hearth - 400, Zf), W(Xb + 100, ROOM.hearth + 400, 960)]);
  const _ray = new THREE.Ray(), _hit = new THREE.Vector3();
  return {
    grp,
    // what the line of sight meets of the room: the window, the chimney piece
    hit(origin, dir) {
      _ray.set(origin, dir);
      if (_ray.intersectBox(hearthBox, _hit)) return 'hearth';
      if (_ray.intersectBox(winBox, _hit)) return 'window';
      return null;
    },
    // set to the hour: p the sky's phase (daytime.js), t seconds (for what moves), date for the clock
    update(p, t, date = new Date()) {
      out.set(p, t);
      out.glass.uniforms.dayK.value = along(p, 0, .5, 1);
      const w = windowLight(p), fire = along(p, 1, .8, 0), lick = 1 + .09 * Math.sin(t * 7.3) * Math.sin(t * 3.1) + .06 * Math.sin(t * 13.7 + 2);
      LU.winLight.value.set(...w).multiplyScalar(.9);
      LU.fireLight.value.set(1.35, .6, .2).multiplyScalar(.18 + fire * lick);
      flames.forEach((m, i) => { m.uniforms.time.value = t; m.uniforms.k.value = i ? clamp(fire * 1.1 - .1, 0, 1) * (.9 + .1 * lick) : .35 + .65 * fire; });
      steams.forEach((m) => { m.uniforms.time.value = t; });
      const dusk = clamp((.62 - p) / .25, 0, 1);
      candles.forEach((m, i) => { m.uniforms.k.value = dusk * (.9 + .1 * Math.sin(t * 11 + i * 3) * Math.sin(t * 4.3 + i)); });
      if (hands) {
        const h = date.getHours() % 12 + date.getMinutes() / 60, mi = date.getMinutes() + date.getSeconds() / 60;
        [h / 12, mi / 60].forEach((f, i) => { const g = hands[i]; g.matrix.copy(g.userData.base).multiply(new THREE.Matrix4().makeRotationX(-f * Math.PI * 2)); g.matrixWorldNeedsUpdate = true; });
      }
    },
    textures: out.textures,
  };
}
