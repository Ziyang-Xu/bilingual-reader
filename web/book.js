// The book as a thing on the table, drawn with WebGL (three.js): taken up shut, laid down, opened
// at its bookmark, the bookmark taken out and laid beside the book, and the camera comes down onto
// the open book until it is the reader's own spread, to the pixel; put away the same way backwards.
// One scene draws all of it: the table, the two blocks of pages with their thickness, the case
// (boards and spine), the bookmark, their shadows.
//
// The reader's page and the scene's are the same picture. The server's Chrome lays the spread out
// as the reader does and photographs it (faces.py): each page, and what lies under each page (the
// stack of pages at its side, seen from above as a bevel of paper edges, and the pages beneath it,
// where its worn edge is chipped). A block of pages here is made of these: its top the page, its
// sloping sides cut along the bevel's outline as the reader draws it (read from its SVG), painted
// with the picture of what lies under it. At the end the camera is square over the book and its
// projection orthographic, so that every point of the block is where the reader's page puts it:
// the scene is laid over the reader's pages, or they over it, and nothing moves.
//
// The table is the window's own background, made again in a shader (its gradient and its three
// tiled pictures), so that it can be seen from further off: the camera rises to show the table
// round the book while the book comes and goes and the bookmark is laid aside.
//
// The bookmark is a stiff card, one rigid body carried by an unseen hand along a path; its shadow
// cast along the light onto what lies beneath it.
import * as THREE from './vendor/three.module.js';
import { deskLamp } from './desklamp.js?v=1797100000';
import { ROOM_GLSL, LEATHER, woodCanvas } from './room.js?v=1797100000';
import { makeShelf, library, entries, signature, nameOf, codeOf, roman, SHELF_LIGHT } from './shelf.js?v=1797100000';
import { viewReady } from './outdoor.js?v=1797100000';
import { galleryReady } from './chamber.js?v=1797100000';
import { ROOM } from './chamber.js?v=1797100000';
import { phase, phaseMoving, roomLight, windowLight, along, skyMode, setSkyMode } from './daytime.js?v=1797100000';

THREE.ColorManagement.enabled = false;              // colours as they are: the pictures pass through

// The lamp's light (lamp.js), shared by every material: its numbers, and the book's two sides as it
// has them now (rectangles: what they hide of the bulb). camK: the camera's k, 1 square over the
// book, where the light is taken as on the reader (flat at the pages' plane)
const LU = {
  lampS: { value: new THREE.Vector4() }, lampD: { value: new THREE.Vector3() }, lampU: { value: new THREE.Vector3() },
  lampK: { value: new THREE.Vector4(1, 1, 1, 1) }, lampTint: { value: new THREE.Vector3(1, 1, 1) },
  roomTint: { value: new THREE.Vector3(1, 1, 1) }, lampR: { value: 1 }, camK: { value: 1 }, tableZ: { value: 0 },
  camPos: { value: new THREE.Vector3(0, 0, 1e5) }, camOrtho: { value: 1 },     // (the eye: for what is mirrored)
  mouth: { value: new THREE.Vector3(1, 1, 1) },     // (the shade's mouth: out along its axis, its half axes)
  // (the bookcases, shelf.js: the world in a case's mm; its inside there, x0 x1 and from its front to
  // its back; its shelves' floors and ceilings; and how the eye has taken to the room's dimness, expo)
  shelfInv: { value: new THREE.Matrix4() },
  shelfBox: { value: new THREE.Vector4() }, shelfRows: { value: Array.from({ length: 16 }, () => new THREE.Vector2()) },
  shelfN: { value: 0 }, shelfFold: { value: new THREE.Vector2() }, expo: { value: 1 }, caseU: { value: 0 },
  // (the study at its hour, daytime.js, all as at the reader's while it is looked at: the room's own
  // light; the window as polished things mirror it; what it gives the room's walls; the fire's)
  studyTint: { value: new THREE.Vector3(1, 1, 1) }, envSky: { value: new THREE.Vector3() },
  winLight: { value: new THREE.Vector3() }, fireLight: { value: new THREE.Vector3() },
  q0o: { value: new THREE.Vector3() }, q0a: { value: new THREE.Vector3() }, q0b: { value: new THREE.Vector3() },
  q1o: { value: new THREE.Vector3() }, q1a: { value: new THREE.Vector3() }, q1b: { value: new THREE.Vector3() },
};
const lampGLSL = () => `${window.Lamp?.GLSL || 'uniform vec4 lampS; uniform vec3 lampD, lampU, lampTint; float lampAt(vec3 p, vec3 n) { return 0.0; } vec3 lampLight(vec3 p, vec3 n, float s) { return vec3(1.0); } vec3 lampTable(vec3 p, float s) { return vec3(1.0); } float lampQuad(vec3 p, vec3 o, vec3 a, vec3 b) { return 0.0; }'}
uniform vec3 q0o, q0a, q0b, q1o, q1a, q1b;
uniform float camK, tableZ, expo, caseU;`;
// the shade inside a bookcase where a point is (world; taken into the case's mm): under the board
// above (the light from above and in front of it), away into it, and close over its shelf
const SHELF_GLSL = `
uniform mat4 shelfInv; uniform vec4 shelfBox; uniform vec2 shelfRows[16], shelfFold; uniform float shelfN;
float shelfShade(vec3 world) {
  if (shelfN < 0.5) return 1.0;
  vec3 w = (shelfInv * vec4(world, 1.0)).xyz;
  if (shelfFold.x > 0.0) {                                   // (a run of cases alike, one every x of it)
    float c = 0.5 * (shelfBox.x + shelfBox.y);
    w.x = mod(w.x - c + 0.5 * shelfFold.x, shelfFold.x) - 0.5 * shelfFold.x + c;
  }
  if (w.x < shelfBox.x - 0.2 || w.x > shelfBox.y + 0.2 || w.y <= shelfBox.z || w.y > shelfBox.w + 3.6) return 1.0;
  float d = w.y - shelfBox.z, depth = shelfBox.w - shelfBox.z;
  for (int i = 0; i < 16; i++) {
    if (float(i) >= shelfN) break;
    vec2 r = shelfRows[i];
    if (w.z > r.x - 0.5 && w.z < r.y + 0.5) {
      float pen = 0.22 * d + 1.2, lid = smoothstep(-pen, pen, 0.7 * d - (r.y - w.z));
      float deep = smoothstep(0.0, 0.9 * depth, d);
      float foot = exp(-max(0.0, w.z - r.x) / 4.8) * smoothstep(0.0, 7.0, d);
      return (1.0 - 0.46 * lid) * (1.0 - 0.36 * deep) * (1.0 - 0.2 * foot);
    }
  }
  return 1.0;
}`;
function lampUniforms(sc) {
  const L = window.Lamp;
  if (!L) { LU.lampS.value.w = 0; return; }
  for (const [k, v] of Object.entries(L.vals())) { if (typeof v === 'number') LU[k].value = v; else LU[k].value.set(...v); }
  const sh = L.shade();
  LU.mouth.value.set(sh.open, sh.ru, sh.rv);
  LU.camK.value = cam.k;
  LU.tableZ.value = sc ? sc.zt : TABLE_Z;
  const q = sc ? casters(sc) : null;
  for (const [i, n] of [[0, 'q0'], [1, 'q1']]) for (const part of ['o', 'a', 'b']) LU[n + part].value.set(...(q ? q[i][part] : [0, 0, 0]));
}
// the book's two sides as rectangles at their pages' level (window px: x right, y down, z up)
const sideQuad = (x0, x1, y0, y1, z, to = (p) => p) => {
  const [o, a, b] = [[x0, y0], [x1, y0], [x0, y1]].map(([x, y]) => to([x, y, z]));
  return { o, a: a.map((v, i) => v - o[i]), b: b.map((v, i) => v - o[i]) };
};
function casters(sc) {
  const cs = sc.cs;
  return [[sc.right, 0, cs.XO], [sc.left, -cs.XO, 0]].map(([b, x0, x1]) => sideQuad(x0, x1, cs.Y0, cs.Y1, -.4 * b.Tz,
    ([x, y, z]) => { const q = new THREE.Vector3(x, -y, z).applyMatrix4(b.grp.matrixWorld); return [q.x, -q.y, q.z]; }));
}
const TABLE_Z = -12;                                 // (the table's, with no book on it)

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let B = 3.5;                                         // a board's thickness, px (boardOf: for the page's size)
// The book as made: its boards about 2 mm thick, its leaves a tenth of a mm (a page, half of
// that), its page as high as its file says (openUnit, S.mmH; else taken as 240 mm). Its two stacks
// as thick as the pages either side of the one it is open at. (The bookcase makes it to the same
// measures, shelf.js)
const pageHigh = (book) => S.mmH?.[book?.id] || 240;
const boardOf = (H, book) => Math.min(9, Math.max(4, H * 2 / pageHigh(book)));
function thickOf(H, book, p) {
  // (its pages as printed: one read as printed has two to each of the reader's)
  const N = Math.max(2, printedPages(book)), T = Math.max(6, N * .05 * H / pageHigh(book)), f = clamp01((printedFrom(book, p) - 1) / N);
  return { l: Math.max(2, T * f), r: Math.max(2, T * (1 - f)) };
}
const CURL = .13;                                    // how far from the spine the leaves stand up out of the gutter (x the page's width)
const ROWS = 6;                                      // a block's sides in rows across its depth (bent leaf by leaf by the spine)
// A leaf by the spine (see block()): from where it is sewn on the spine's curve, square to it, round
// to lie flat at its depth d, XB out (bendReach). Shared with the reader (bendLook), which shows the
// page bent the same way
const bendReach = (W, Tz) => Math.min(W * CURL, 40 + 3 * Tz);
function leafBend(sp, d, XB) {
  const [qx, qz, nx0, nz0] = sp.at(d), fz = -d;
  // (never setting off towards the facing page: the leaf there holds it; up, or out to its own side.
  // Else it rose over the gutter and turned back, its text a mirrored sliver seen from aside)
  const nl = Math.hypot(Math.max(0, nx0), nz0) || 1, nx = Math.max(0, nx0) / nl, nz = nz0 / nl;
  const dx = XB - qx, dz = fz - qz;
  // (its way out of the spine as long as the way there, near square to it; turned up out of the
  // spine, only as long as the rise: else it went up over the page and down again, a hump)
  const l0 = Math.max(1, Math.abs(nx) * Math.hypot(dx, dz) + Math.abs(nz) * Math.abs(dz) * 1.6), l1 = dx;
  return { qx, qz, m0x: nx * l0, m0z: nz * l0, m1x: l1, fz };
}
function leafAt(b, t, XB) {
  const t2 = t * t, t3 = t2 * t, h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
  return [h00 * b.qx + h10 * b.m0x + h01 * XB + h11 * b.m1x, h00 * b.qz + h10 * b.m0z + h01 * b.fz];
}
// The leaf laid along that curve as paper is: it does not stretch. A point of the page dd from the
// spine on the flat page lies as far along the leaf from where it leaves the bend's flat end, back
// towards the spine (the leaf's flat part where the page lies flat, unmoved); what is nearer the spine
// than the leaf is long goes down into the gutter, the page's inner margin taken in by the binding.
// Seen from above every part of it is narrower than flat (cos of its slope), none wider
const ARCN = 64;
function leafArc(b, XB) {
  const P = [], C = [0];
  for (let i = 0; i <= ARCN; i++) {
    P.push(leafAt(b, i / ARCN, XB));
    if (i) C.push(C[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  }
  return { P, C, D: C[ARCN] - XB };                  // (D: how much longer the leaf is than the way out to XB)
}
function leafPoint(A, dd) {
  const s = dd + A.D;
  if (s <= 0) return A.P[0];
  if (s >= A.C[ARCN]) return A.P[ARCN];
  let lo = 0, hi = ARCN;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (A.C[m] < s) lo = m; else hi = m; }
  const f = (s - A.C[lo]) / ((A.C[hi] - A.C[lo]) || 1);
  return [A.P[lo][0] + (A.P[hi][0] - A.P[lo][0]) * f, A.P[lo][1] + (A.P[hi][1] - A.P[lo][1]) * f];
}
// The case: the two boards and the spine, a little larger than the leaves all round but the spine
// (its squares, about 2.5 mm a page 240 mm high), the same size both sides. x from the spine, y
// down the page: the boards reach XO out, from Y0 (above the page's head) to Y1 (below the stack's
// foot as the reader draws it)
function caseOf(g) {
  const SQ = Math.max(3, g.H / 96), xs = [g.W, -(g.vx || -g.W)], ys = [g.H];
  for (const o of [g.rl, g.vl]) if (o) for (const [x, y] of o) { xs.push(Math.abs(x)); ys.push(y); }
  return { SQ, XO: Math.max(...xs) + SQ, Y0: -SQ, Y1: Math.max(...ys) + SQ };
}
// a circle's arc on chord ch, sagitta sg
function arcLen(ch, sg) {
  if (sg < 1e-3) return ch;
  const Rr = (ch * ch / 4 + sg * sg) / (2 * sg), h = Math.asin(Math.min(1, ch / (2 * Rr)));
  return 2 * Rr * (sg > ch / 2 ? Math.PI - h : h);
}
// The outer spine (leather over card, stiff): shut, rounded out on the book's thickness and its two
// boards. Opened flat, both boards lie on the table, in one plane, and the spine between them, as
// long as it was, can no longer round out under the book (the table is there): it is pushed in, a low
// arch up into the hollow under the leaves' back, its ends (the boards' joints, Js out from the
// gutter either side) on the table. Its rise opened: a little under half its round shut, and less
// than a board's thickness (it stays under the leaves' back)
function shellOf(L, b) {
  const c0 = L + 2 * b, s0 = .17 * c0, Ls = arcLen(c0, s0), rise = Math.min(.45 * s0, .8 * b);
  let lo = .3 * Ls, hi = Ls;
  for (let it = 0; it < 30; it++) { const m = (lo + hi) / 2; if (arcLen(m, rise) > Ls) hi = m; else lo = m; }
  return { c0, s0, Ls, Js: lo / 2, rise };
}
// the inside of a board round the pages, seen past them (its squares): its leather turned in over
// the edges, rounded there (x 0 at the spine, w its outer edge)
function turnIn(w, h, title) {
  const [c, x] = canvas(w, h, Math.min(2, devicePixelRatio || 1));
  leather(x, w, h, leatherOf(title).map((v) => v * .92), rng(hash(title + 'turn')));
  grain(x, w, h, 20);
  const e = Math.max(2.5, h / 300);
  const band = (x0, y0, x1, y1) => {
    const g = x.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(0,0,0,.45)'); g.addColorStop(.4, 'rgba(255,236,210,.12)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    return g;
  };
  x.fillStyle = band(0, 0, 0, e); x.fillRect(0, 0, w, e);
  x.fillStyle = band(0, h, 0, h - e); x.fillRect(0, h - e, w, e);
  x.fillStyle = band(w, 0, w - e, 0); x.fillRect(w - e, 0, e, h);
  return c;
}
const ZOOM = 1.55;                                   // the camera risen this much off the book (x its height)
const ease = (t) => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
// a hand's motion, from rest to rest: of minimum jerk (as people reach: its speed and its
// acceleration both nothing at either end)
const inout = (t) => t * t * t * (10 + t * (6 * t - 15));
const outC = (t) => 1 - (1 - t) ** 3;
const clamp01 = (t) => Math.min(1, Math.max(0, t));
const smooth = (a, b, x) => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k); };
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
function rng(seed) { let h = seed || 1; return () => { h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; h ^= h + Math.imul(h ^ (h >>> 7), 61); return ((h ^ (h >>> 14)) >>> 0) / 4294967296; }; }
const LEATHERS = [[122, 34, 30], [38, 84, 58], [36, 54, 104], [128, 74, 36], [92, 36, 64], [70, 52, 34]];

// ------------------------------------------------------------------ textures drawn here
function canvas(w, h, s) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
  const x = c.getContext('2d'); x.scale(s, s);
  return [c, x];
}
const leatherOf = (title) => LEATHERS[hash(title) % LEATHERS.length];
function leather(x, w, h, rgb, r) {
  x.fillStyle = `rgb(${rgb})`; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) {
    const cx = r() * w, cy = r() * h, rr = (0.05 + r() * 0.25) * Math.max(w, h), d = r() < .5;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, rr);
    g.addColorStop(0, d ? 'rgba(0,0,0,.10)' : 'rgba(255,230,200,.05)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  }
  const v = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * .3, w / 2, h / 2, Math.hypot(w, h) * .55);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(10,4,0,.35)');
  x.fillStyle = v; x.fillRect(0, 0, w, h);
}
let tile = null;
function grain(x, w, h, amt) {
  if (!tile) {
    tile = document.createElement('canvas'); tile.width = tile.height = 96;
    const t = tile.getContext('2d'), im = t.createImageData(96, 96), d = im.data;
    let q = 12345;
    for (let i = 0; i < d.length; i += 4) {
      q = Math.imul(q ^ (q >>> 13), 0x5bd1e995) >>> 0;
      const v = q & 255; d[i] = d[i + 1] = d[i + 2] = v > 127 ? 255 : 0; d[i + 3] = Math.abs(v - 127) * 2 * amt / 255;
    }
    t.putImageData(im, 0, 0);
  }
  x.fillStyle = x.createPattern(tile, 'repeat'); x.fillRect(0, 0, w, h);
}
const made = new Map();
const once = (k, f) => { if (!made.has(k)) { made.set(k, f()); while (made.size > 6) made.delete(made.keys().next().value); } return made.get(k); };
function gold(x, x0, y0, x1, y1) {
  const g = x.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, '#8a6a2a'); g.addColorStop(.3, '#e3c477'); g.addColorStop(.55, '#b08a3e');
  g.addColorStop(.8, '#efd58e'); g.addColorStop(1, '#8a6a2a');
  return g;
}
function cornerPiece(x, s) {
  x.beginPath();
  x.moveTo(0, s); x.quadraticCurveTo(0, 0, s, 0);
  x.moveTo(s * .15, s * .8); x.bezierCurveTo(s * .2, s * .35, s * .35, s * .2, s * .8, s * .15);
  x.moveTo(s * .3, s * .3); x.bezierCurveTo(s * .55, s * .35, s * .62, s * .55, s * .48, s * .62);
  x.bezierCurveTo(s * .38, s * .66, s * .32, s * .55, s * .42, s * .48);
  x.moveTo(s * .3, s * .3); x.bezierCurveTo(s * .35, s * .55, s * .55, s * .62, s * .62, s * .48);
  x.stroke();
  x.beginPath(); x.arc(s * .3, s * .3, s * .06, 0, Math.PI * 2); x.fill();
  for (const [a, b] of [[.95, .12], [.12, .95]]) { x.beginPath(); x.ellipse(s * a, s * b, s * .07, s * .035, a > b ? 0 : Math.PI / 2, 0, Math.PI * 2); x.fill(); }
}
// The cover: leather, a gold border and corner pieces, the title as a title page sets it: (PDF),
// (EPUB) left off, the author out of his brackets at the foot, a subtitle smaller under the title.
// (scale: texels a px of the same drawing: the bookcase's smaller)
function cover(w, h, title, scale) {
  const s = scale || Math.min(2, devicePixelRatio || 1), [c, x] = canvas(w, h, s), r = rng(hash(title + 'cover'));
  const rgb = leatherOf(title);
  leather(x, w, h, rgb, r);
  grain(x, w, h, 26);
  boardRound(x, w, h);
  const G = gold(x, 0, 0, w, h);
  const m = Math.round(w * .055), m2 = Math.round(w * .075);
  x.strokeStyle = 'rgba(0,0,0,.45)'; x.lineWidth = 2.2;
  x.strokeRect(m + .8, m + .8, w - 2 * m, h - 2 * m);
  x.strokeStyle = G; x.lineWidth = 2.2; x.strokeRect(m, m, w - 2 * m, h - 2 * m);
  x.lineWidth = .9; x.strokeRect(m2, m2, w - 2 * m2, h - 2 * m2);
  const cs = w * .14;
  x.strokeStyle = G; x.fillStyle = G; x.lineWidth = 1.3;
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    x.save(); x.translate(sx > 0 ? m2 + 3 : w - m2 - 3, sy > 0 ? m2 + 3 : h - m2 - 3); x.scale(sx, sy);
    cornerPiece(x, cs); x.restore();
  }
  const parens = [...title.matchAll(/[(（]([^)）]*)[)）]/g)].map((mm) => mm[1].trim());
  const author = parens.find((a) => a && !/^(pdf|epub|mobi|azw3?|djvu|txt|scan(ned)?)$/i.test(a)) || '';
  let main = title.replace(/\s*[(（][^)）]*[)）]/g, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || title, subt = '';
  const cut = /\s*[:：]\s*|\s+[—–-]\s+/.exec(main) || /\s(?=The\s)/.exec(main.slice(8));
  if (cut) {
    const at = cut.index + (cut.input === main ? 0 : 8);
    [main, subt] = [main.slice(0, at).trim(), main.slice(at + cut[0].length).trim()];
  }
  const latin = !/[㐀-鿿]/.test(main);
  const face = latin ? 'Baskerville, "Libre Baskerville", Georgia, serif' : '"KingHwa_OldSong", "Songti SC", serif';
  const maxW = w - 2 * m2 - w * .2;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  function setLines(text, size, most, style = '', spacing = .05) {
    let fs = size, lines;
    for (;;) {
      x.font = `${style}${fs}px ${face}`;
      x.letterSpacing = latin ? `${(fs * spacing).toFixed(1)}px` : '0px';
      lines = []; let cur = '';
      for (const t of latin ? text.split(/\s+/) : [...text]) {
        const nxt = cur ? (latin ? cur + ' ' + t : cur + t) : t;
        if (x.measureText(nxt).width > maxW && cur) { lines.push(cur); cur = t; } else cur = nxt;
      }
      if (cur) lines.push(cur);
      if ((lines.length <= most && lines.every((l) => x.measureText(l).width <= maxW)) || fs < 9) break;
      fs *= .92;
    }
    return { lines, fs, font: x.font, ls: x.letterSpacing };
  }
  const T = setLines(latin ? main.toUpperCase() : main, w * .075, 3);
  const Sb = subt ? setLines(subt, T.fs * .62, 3, 'italic ', .01) : null;
  const lhT = T.fs * 1.3, lhS = Sb ? Sb.fs * 1.35 : 0;
  const gap = Sb ? T.fs * .9 : 0;
  const blockH = T.lines.length * lhT + gap + (Sb ? Sb.lines.length * lhS : 0);
  const top = h * .3 - blockH / 2;
  const pressed = (l, X, Y, f) => {
    x.fillStyle = 'rgba(0,0,0,.55)'; x.fillText(l, X + .7, Y + 1);
    x.fillStyle = gold(x, 0, Y - f / 2, 0, Y + f / 2); x.fillText(l, X, Y);
  };
  x.font = T.font; x.letterSpacing = T.ls;
  T.lines.forEach((l, i) => pressed(l, w / 2, top + lhT * (i + .5), T.fs));
  if (Sb) {
    const ry = top + T.lines.length * lhT + gap / 2;
    x.strokeStyle = G; x.lineWidth = .8;
    x.beginPath(); x.moveTo(w / 2 - w * .09, ry); x.lineTo(w / 2 + w * .09, ry); x.stroke();
    x.font = Sb.font; x.letterSpacing = Sb.ls;
    Sb.lines.forEach((l, i) => pressed(l, w / 2, ry + gap / 2 + lhS * (i + .5), Sb.fs));
  }
  const pw = Math.min(w - 2 * m2 - w * .08, maxW + w * .06), ph = blockH + T.fs * 1.6;
  x.strokeStyle = G; x.lineWidth = .9;
  x.strokeRect(w / 2 - pw / 2, top - T.fs * .8, pw, ph);
  x.strokeRect(w / 2 - pw / 2 + 3, top - T.fs * .8 + 3, pw - 6, ph - 6);
  if (author) {
    const fa = Math.min(w * .036, T.fs * .7);
    x.font = `${fa}px ${face}`; x.letterSpacing = latin ? `${(fa * .22).toFixed(1)}px` : '2px';
    pressed(latin ? author.toUpperCase() : author, w / 2, h - m2 - h * .07, fa);
  }
  x.letterSpacing = '0px';
  const oy = top - T.fs * .8 + ph + h * .06, os = w * .05;
  x.fillStyle = G; x.strokeStyle = G; x.lineWidth = 1.1;
  x.beginPath(); x.moveTo(w / 2, oy - os * .6); x.lineTo(w / 2 + os * .45, oy); x.lineTo(w / 2, oy + os * .6); x.lineTo(w / 2 - os * .45, oy); x.closePath(); x.fill();
  for (const d of [-1, 1]) {
    x.beginPath(); x.moveTo(w / 2 + d * os * .6, oy);
    x.bezierCurveTo(w / 2 + d * os * 1.4, oy - os * .5, w / 2 + d * os * 2.2, oy + os * .4, w / 2 + d * os * 3, oy); x.stroke();
    x.beginPath(); x.arc(w / 2 + d * os * 3.1, oy, os * .1, 0, Math.PI * 2); x.fill();
  }
  x.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 260; i++) {
    x.fillStyle = `rgba(${rgb},${.25 + r() * .5})`;
    x.beginPath(); x.arc(r() * w, r() * h, .4 + r() * 1.6, 0, Math.PI * 2); x.fill();
  }
  x.globalCompositeOperation = 'source-over';
  return c;
}
// a board's edges rounded off, and the groove of its joint along the spine: leather drawn over
// a thick board (light catching the round of the edge, dark where it turns away)
function boardRound(x, w, h) {
  const e = Math.max(3, w * .012);
  const band = (x0, y0, x1, y1, a0, a1) => {
    const g = x.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, `rgba(0,0,0,${a0})`); g.addColorStop(.35, 'rgba(255,236,210,.10)'); g.addColorStop(1, `rgba(0,0,0,${a1})`);
    return g;
  };
  x.fillStyle = band(0, 0, 0, e, .5, 0); x.fillRect(0, 0, w, e);
  x.fillStyle = band(0, h, 0, h - e, .55, 0); x.fillRect(0, h - e, w, e);
  x.fillStyle = band(w, 0, w - e, 0, .5, 0); x.fillRect(w - e, 0, e, h);
  // the joint: a groove a little in from the spine, a light ridge beside it
  const j = w * .045, gw = Math.max(2, w * .008);
  const g = x.createLinearGradient(j - gw * 2, 0, j + gw * 2, 0);
  g.addColorStop(0, 'rgba(255,236,210,0)'); g.addColorStop(.3, 'rgba(255,236,210,.10)'); g.addColorStop(.5, 'rgba(0,0,0,.42)');
  g.addColorStop(.7, 'rgba(255,236,210,.08)'); g.addColorStop(1, 'rgba(255,236,210,0)');
  x.fillStyle = g; x.fillRect(j - gw * 2, 0, gw * 4, h);
  x.fillStyle = band(0, 0, e, 0, .35, 0); x.fillRect(0, 0, e, h);
}
// the back board's outer side: the same leather, its joint, a double rule gilt round it. One drawing
// to a leather, the book on the desk and on the bookcase alike
function backCover(title, scale) {
  const rgb = leatherOf(title), w = 160, h = 230, [c, x] = canvas(w, h, scale);
  leather(x, w, h, rgb, rng(hash(rgb.join() + 'side'))); grain(x, w, h, 20); boardRound(x, w, h);
  x.strokeStyle = gold(x, 0, 0, w, h); x.lineWidth = 1.2; x.strokeRect(11, 11, w - 22, h - 22);
  x.lineWidth = .5; x.strokeRect(15, 15, w - 30, h - 30);
  return c;
}
// the spine's raised bands (along it, head to foot: a pair near each end, the title between them),
// and half their width
const BANDS = [.12, .188, .782, .85], BANDW = .012;
// The spine's leather, tooled: gilt rules by its bands, a darker label with the title down it (read
// from the head, as an English binder letters it), the series number at its foot, and, while the
// translation is not done, a fine gold thread up it as far as it has got. w across its round (the
// back board's side at the left), h from head to foot, css px
function spineArt(w, h, title, o = {}) {
  const s = o.s || Math.min(2, devicePixelRatio || 1), [c, x] = canvas(w, h, s), r = rng(hash(title + 'spine'));
  leather(x, w, h, leatherOf(title).map((v) => v * .85), r);
  grain(x, w, h, 16);
  const g = x.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(0,0,0,.42)'); g.addColorStop(.46, 'rgba(255,240,220,.08)'); g.addColorStop(1, 'rgba(0,0,0,.42)');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  const G = gold(x, 0, 0, w, 0), rule = Math.max(.7, h * .0024);
  x.fillStyle = G;
  for (const f of BANDS) for (const d of [-1.3, 1.3]) x.fillRect(0, h * (f + d * BANDW) - rule / 2, w, rule);
  for (const f of [.045, .955]) { x.fillRect(0, h * f - rule / 2, w, rule); x.fillRect(0, h * (f < .5 ? f + .014 : f - .014), w, rule * .6); }
  // the label
  const lx = w * .09, lw = w * .82, ly = h * .222, lh = h * .525;
  x.fillStyle = 'rgba(22,5,3,.4)'; x.fillRect(lx, ly, lw, lh);
  x.strokeStyle = G; x.lineWidth = Math.max(.6, w * .028);
  x.strokeRect(lx + x.lineWidth, ly + x.lineWidth, lw - 2 * x.lineWidth, lh - 2 * x.lineWidth);
  // the title: without the file's kind and the author in brackets; the subtitle left off
  let main = title.replace(/\s*[(（][^)）]*[)）]/g, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || title;
  main = main.split(/\s*[:：]\s*|\s+[—–-]\s+/)[0];
  const latin = !/[㐀-鿿]/.test(main);
  const face = latin ? 'Baskerville, "Libre Baskerville", Georgia, serif' : '"KingHwa_OldSong", "Songti SC", serif';
  const room = lh - w * .35, most = lw * .62;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const pressed = (t, X, Y, fs) => {
    x.fillStyle = 'rgba(0,0,0,.6)'; x.fillText(t, X + .5, Y + .7);
    x.fillStyle = gold(x, X, Y - fs / 2, X, Y + fs / 2); x.fillText(t, X, Y);
  };
  if (latin) {
    x.save(); x.translate(w / 2, ly + lh / 2); x.rotate(Math.PI / 2);
    const words = main.split(' ');
    const width = (t, fs) => { x.font = `${fs}px ${face}`; return x.measureText(t).width; };
    let fs = most, lines = [main];
    if (width(main, fs) > room) fs = fs * room / width(main, fs);
    if (fs < lw * .46 && words.length > 1) {             // (long: on two lines, if the spine is wide enough to take them)
      let best = null;
      for (let k = 1; k < words.length; k++) {
        const two = [words.slice(0, k).join(' '), words.slice(k).join(' ')], f2 = Math.min(lw * .4, lw * .4 * room / Math.max(width(two[0], lw * .4), width(two[1], lw * .4)));
        if (!best || f2 > best.f) best = { f: f2, two };
      }
      if (best.f > fs * 1.05) { fs = best.f; lines = best.two; }
    }
    fs = Math.max(fs, Math.min(4.2, lw * .8));
    x.font = `${fs}px ${face}`;
    lines.forEach((l, i) => {
      let t = l;
      while (t.length > 3 && x.measureText(t).width > room * 1.02) t = t.slice(0, -2).trimEnd() + '…';
      pressed(t, 0, (i - (lines.length - 1) / 2) * fs * 1.12, fs);
    });
    x.restore();
  } else {
    const chars = [...main].slice(0, 14), fs = Math.min(most, room / chars.length / 1.08);
    x.font = `${fs}px ${face}`;
    chars.forEach((ch, i) => pressed(ch, w / 2, ly + lh / 2 + (i - (chars.length - 1) / 2) * fs * 1.1, fs));
  }
  // the foot: the number, or a lozenge
  const fy = h * .902;
  if (o.code) {
    let fs = Math.min(w * .46, h * .032);
    x.font = `${fs}px Baskerville, Georgia, serif`;
    if (x.measureText(o.code).width > w * .9) { fs *= w * .9 / x.measureText(o.code).width; x.font = `${fs}px Baskerville, Georgia, serif`; }
    pressed(o.code, w / 2, fy, fs);
  } else {
    const d = Math.min(w * .22, h * .02);
    x.fillStyle = G; x.beginPath(); x.moveTo(w / 2, fy - d); x.lineTo(w / 2 + d * .7, fy); x.lineTo(w / 2, fy + d); x.lineTo(w / 2 - d * .7, fy); x.closePath(); x.fill();
  }
  // the head: a small flourish
  { const d = Math.min(w * .12, h * .01), y = h * .083;
    x.fillStyle = G; for (const dx of [-w * .22, 0, w * .22]) { x.beginPath(); x.arc(w / 2 + dx, y, dx ? d * .5 : d, 0, 7); x.fill(); } }
  if (o.progress != null && o.progress < 1) {            // (as far as translated, a thread of gold from the foot)
    const px = w * .91, y1 = h * .975, y0 = y1 - h * .95 * Math.max(.01, o.progress);
    x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(px - 1.1, y1 - h * .95, 1.6, h * .95);
    x.fillStyle = '#f0d487'; x.fillRect(px - .9, y0, 1.2, y1 - y0);
    x.beginPath(); x.arc(px - .3, y0, 1.5, 0, 7); x.fill();
  }
  return c;
}
// the edge of a block of pages seen square (its head): a line a leaf, each its own paper
function pageEdge(len, T, leaves) {
  const s = Math.min(2, devicePixelRatio || 1), [c, x] = canvas(len, Math.max(1, T), s);
  const rgbs = leaves.map((q) => S.leafCols?.[q - 1]?.rgb).filter(Boolean), n = Math.max(1, rgbs.length);
  x.fillStyle = 'rgb(214,196,158)'; x.fillRect(0, 0, len, T);
  const step = Math.max(1 / s, T / n);
  for (let i = 0, y = 0; y < T; i++, y += step) {
    const rgb = rgbs[Math.min(n - 1, Math.floor(i * step / T * n))] || [214, 196, 158];
    const k = .78 + .12 * Math.sin(i * 2.7);
    x.fillStyle = `rgb(${rgb.map((v) => Math.round(v * k)).join(',')})`; x.fillRect(0, y, len, step);
    x.fillStyle = 'rgba(60,40,15,.25)'; x.fillRect(0, y + step * .82, len, step * .18);
  }
  return c;
}
// the edges of the leaves of a block, seen square on its sides: a line a leaf, each a little
// lighter or darker, a deeper line between the sections they are sewn in, a leaf here and there
// standing out (v across the block, 1 a texel a leaf; u along it). Repeated.
let leafTile = null;
// The leaves' edges side by side, as the stack's sides show them: a texel row a leaf (3 a px of the
// stack's depth), each its own paper a shade lighter or darker, its edge not quite straight; between
// the sections a slightly darker seam, at uneven intervals; the edges a little dusty in places along
// their length. (Seen far off, the mipmaps make it the paper's even tone, as a real edge is)
function leafEdgeTex() {
  if (leafTile) return leafTile;
  const W = 256, Hh = 512, [c, x] = canvas(W, Hh, 1), r = rng(77), base = paperOf();
  const im = x.createImageData(W, Hh), d = im.data;
  const dust = Array.from({ length: W }, (_, i) => .97 + .03 * Math.sin(i / W * Math.PI * 6 + 1.3) + .02 * Math.sin(i / W * Math.PI * 22));
  let seam = 10 + Math.floor(r() * 14);
  for (let y = 0; y < Hh; y++) {
    let k = .9 + r() * .08;                                   // (this leaf's own paper)
    if (--seam <= 0) { k *= .8; seam = 10 + Math.floor(r() * 20); }
    else if (r() < .08) k *= .92;                             // (a leaf a little in from the others: its edge in shadow)
    const w0 = r() * Math.PI * 2, wa = r() * .04;
    for (let i = 0; i < W; i++) {
      const kk = k * dust[i] * (1 + wa * Math.sin(i / W * Math.PI * 4 + w0)) * (.985 + r() * .03);
      const o = (y * W + i) * 4;
      for (let ch = 0; ch < 3; ch++) d[o + ch] = Math.min(255, Math.round(base[ch] * kk));
      d[o + 3] = 255;
    }
  }
  x.putImageData(im, 0, 0);
  leafTile = texOf(c, { repeat: true }); leafTile.keep = true;
  return leafTile;
}
function paperOf() {
  const near = (S.leafCols || []).slice(0, 20).map((q) => q.rgb);
  return near.length ? [0, 1, 2].map((i) => Math.round(near.reduce((a, b) => a + b[i], 0) / near.length)) : [226, 210, 176];
}
// the headbands' silk (and the bookmark's leather): a colour the book's own
const ribbonHue = (title) => [[150, 26, 38], [28, 70, 52], [40, 52, 110], [170, 120, 40]][hash(title + 'rib') % 4];
// The bookmark: a stiff Victorian card, leather over board, a pointed arch at its head and a
// notch cut in its foot, tooled in gold. Lying in the book it stands out of the head of the leaves;
// taken out as the book is opened and laid on the table beside it (where the reader shows it too).
// x from the spine, y down the page (as the scene's)
// (all of it in proportion to the page: the reader draws the book smaller or larger with the drawer,
// and the bookmark, a thing on the table beside it, with it: its size, its shadow, its distance from
// the book. And it stays on the side it was laid on: markSides, as the book was opened)
const markSides = new Map();
function markOf(g, cs, title) {
  const bw = g.H * .1, bl = g.H * .46, th = Math.max(.8, g.H / 900), sh = g.H * .012;
  const stick = bl * .12;
  const inBook = { x: g.W * .64, y: -stick + bl / 2, a: 0 };
  // beside the book, where the window has room: right of it, else left, else above it
  const pad = g.H * .031;
  let side = title && markSides.get(title);
  if (!side) {
    const right = innerWidth - g.X - cs.XO, left = g.X - cs.XO, above = g.Y + cs.Y0, room = bw + 2 * pad + sh;
    side = right >= room || (left < room && above < room) ? 'r' : left >= room ? 'l' : 't';
  }
  const aside = side === 'r' ? { x: cs.XO + pad + bw / 2, y: g.H * .42, a: -.05 }
    : side === 'l' ? { x: -cs.XO - pad - bw / 2, y: g.H * .42, a: .05 }
    : { x: g.W * .45, y: cs.Y0 - pad - bw / 2, a: Math.PI / 2 - .04 };
  return { bw, bl, th, inBook, aside, sh, side };
}
// its outline (y down from its head, x from its left edge)
function markPath(p, bw, bl) {
  const a = bw * .62, n = bw * .42;
  p.moveTo(0, bl); p.lineTo(0, a);
  p.quadraticCurveTo(0, a * .3, bw / 2, 0); p.quadraticCurveTo(bw, a * .3, bw, a);
  p.lineTo(bw, bl); p.lineTo(bw / 2, bl - n); p.lineTo(0, bl);
}
function markTex(bw, bl, title) {
  const s = Math.min(3, (devicePixelRatio || 1) * 1.5), [c, x] = canvas(bw, bl, s);
  x.save(); x.beginPath(); markPath(x, bw, bl); x.closePath(); x.clip();
  leather(x, bw, bl, ribbonHue(title).map((v) => v * .7), rng(hash(title + 'mark')));
  grain(x, bw, bl, 16);
  // tooled: two gold rules round it, inside its edge
  const rule = (k, lw) => {
    x.save(); x.translate(k, k); x.scale((bw - 2 * k) / bw, (bl - 2 * k) / bl);
    x.beginPath(); markPath(x, bw, bl); x.closePath(); x.restore();
    x.strokeStyle = gold(x, 0, 0, bw, bl); x.lineWidth = lw; x.stroke();
  };
  rule(bw * .07, Math.max(.8, bw * .025)); rule(bw * .13, Math.max(.5, bw * .012));
  // a spray of lilies up its middle: a stem, leaves in pairs, a flower at the top, a diamond below
  const cx = bw / 2, y0 = bl * .2, y1 = bl * .74;
  x.strokeStyle = gold(x, cx - 4, y0, cx + 4, y1); x.fillStyle = gold(x, cx - bw * .3, y0, cx + bw * .3, y1);
  x.lineWidth = Math.max(.7, bw * .02);
  x.beginPath(); x.moveTo(cx, y1); x.bezierCurveTo(cx - bw * .06, (y0 + y1) * .6, cx + bw * .06, (y0 + y1) * .4, cx, y0 + bw * .2); x.stroke();
  for (let k = 0; k < 4; k++) {
    const y = y1 - (y1 - y0) * (.16 + k * .19), l = bw * (.24 - k * .03);
    for (const d of [-1, 1]) {
      x.beginPath(); x.moveTo(cx, y);
      x.quadraticCurveTo(cx + d * l * .7, y - l * .55, cx + d * l, y - l * .2);
      x.quadraticCurveTo(cx + d * l * .55, y - l * .05, cx, y); x.fill();
    }
  }
  const fy = y0 + bw * .12, fr = bw * .16;
  for (const d of [-1, 0, 1]) {
    x.beginPath(); x.moveTo(cx, fy + fr * .6);
    x.quadraticCurveTo(cx + d * fr * 1.1 - fr * .35, fy - fr * .2, cx + d * fr * .7, fy - fr * (d ? .9 : 1.3));
    x.quadraticCurveTo(cx + d * fr * 1.1 + fr * .35, fy - fr * .2, cx, fy + fr * .6); x.fill();
  }
  const dy = bl * .84, ds = bw * .07;
  x.beginPath(); x.moveTo(cx, dy - ds * 1.4); x.lineTo(cx + ds, dy); x.lineTo(cx, dy + ds * 1.4); x.lineTo(cx - ds, dy); x.closePath(); x.fill();
  // its edges a little rounded and worn: lighter where the light catches them
  x.lineWidth = Math.max(1, bw * .04); x.strokeStyle = 'rgba(255,236,210,.10)';
  x.beginPath(); markPath(x, bw, bl); x.closePath(); x.stroke();
  x.restore();
  return c;
}
// its shadow lying on the table (pad sh round it)
function markShadow(bw, bl, sh) {
  const s = Math.min(2, devicePixelRatio || 1), [c, x] = canvas(bw + 2 * sh, bl + 2 * sh, s);
  x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = sh * .4 * s; x.shadowOffsetX = 10000 * s; x.shadowOffsetY = sh * .12 * s;
  x.translate(sh - 10000, sh); x.beginPath(); markPath(x, bw, bl); x.closePath(); x.fillStyle = '#000'; x.fill();
  return c;
}
// The book's shadow on the table in the room's light (the lamp's is worked out in the table's and
// the pages' own shaders): what its two boards cast down it onto the table. Lying open,
// exactly the shadow the reader lays under it (#bookShadow: two CSS box shadows, each a Gaussian of
// half its blur radius, the one 16 px down, wide, the other 4 px, close); lifted off the table, or
// its cover in the air, that part's shadow further off down the light, softer and wider the higher
// it is (the light not a point), and the close dark of the contact gone. Shut, the cover on top
// casts the whole book's thickness. (A parallelogram each, and its height across it, worked out in
// JS every frame, castShadow; drawn by a shader on a plane on the table)
const SHADOW_VS = `
varying vec2 vP;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xy;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const SHADOW_FS = `
uniform vec2 o0, a0, b0, o1, a1, b1;                 // (a parallelogram: its corner, its two sides)
uniform vec3 h0, h1;                                  // (its height at the corner, and more along each side)
uniform float over;                                   // (0: the two beside each other; 1: one over the other)
uniform float fade;                                   // (a book lifted far off the table: its shadow gone)
varying vec2 vP;
float erf_(float x) {
  float a = abs(x), t = 1.0 + a * (0.278393 + a * (0.230389 + a * (0.000972 + a * 0.078108)));
  t *= t; t *= t;
  return sign(x) * (1.0 - 1.0 / t);
}
float below(float x) { return 0.5 + 0.5 * erf_(x * 0.70710678); }
// a parallelogram's shadow where we are, blurred by a Gaussian (of half the blur, wider the higher),
// oy further down the window; and the height of what casts it there
vec2 shade(vec2 o, vec2 a, vec2 b, vec3 h, float oy, float blur) {
  vec2 q = vP + vec2(0.0, oy) - o;
  float det = a.x * b.y - a.y * b.x;
  if (abs(det) < 1.0) return vec2(0.0);               // (edge on to the table: nothing under it)
  float u = (q.x * b.y - q.y * b.x) / det, v = (a.x * q.y - a.y * q.x) / det;
  float z = max(0.0, h.x + h.y * clamp(u, 0.0, 1.0) + h.z * clamp(v, 0.0, 1.0));
  float s = 0.5 * blur + 0.22 * z, la = length(a), lb = length(b);
  return vec2((below(u * la / s) - below((u - 1.0) * la / s)) * (below(v * lb / s) - below((v - 1.0) * lb / s)), z);
}
float both(float x, float y) { return mix(min(1.0, x + y), max(x, y), over); }
void main() {
  vec2 p = shade(o0, a0, b0, h0, 16.0, 36.0), q = shade(o1, a1, b1, h1, 16.0, 36.0);
  vec2 c = shade(o0, a0, b0, h0, 4.0, 10.0), d = shade(o1, a1, b1, h1, 4.0, 10.0);
  float wide = 0.6 * both(p.x, q.x), close = 0.45 * both(c.x * exp(-c.y / 18.0), d.x * exp(-d.y / 18.0));
  float al = 1.0 - (1.0 - wide) * (1.0 - close);
  al *= fade;
  if (al < 0.002) discard;
  gl_FragColor = vec4(0.0, 0.0, 0.0, al);
}`;
function shadowMesh() {
  const v2 = () => ({ value: new THREE.Vector2() }), v3 = () => ({ value: new THREE.Vector3() });
  const mat = new THREE.ShaderMaterial({
    uniforms: { o0: v2(), a0: v2(), b0: v2(), o1: v2(), a1: v2(), b1: v2(), h0: v3(), h1: v3(), over: { value: 0 }, fade: { value: 1 } },
    vertexShader: SHADOW_VS, fragmentShader: SHADOW_FS, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  m.renderOrder = -5; m.frustumCulled = false;
  return m;
}
// where each board's shadow falls on the table now (world: the window's px, y up)
function castShadow(sc) {
  const m = sc.shadow, u = m.material.uniforms, L = sc.L || light();
  sc.root.updateMatrixWorld(true);
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  let low = Infinity;
  const down = (v) => {                              // a point down the room's light onto the table
    const h = Math.max(0, v.z - sc.zt);
    low = Math.min(low, h);
    return [v.x - h * L.x / L.z, v.y - h * L.y / L.z, h];
  };
  [sc.right, sc.left].forEach((b, i) => {
    const x = (i ? -1 : 1) * sc.cs.XO;
    const [o, a, c, d] = [[0, sc.cs.Y0], [x, sc.cs.Y0], [0, sc.cs.Y1], [x, sc.cs.Y1]]
      .map(([px, py]) => down(new THREE.Vector3(px, -py, -b.Tz - B).applyMatrix4(b.grp.matrixWorld)));
    u[`o${i}`].value.set(o[0], o[1]);
    u[`a${i}`].value.set(a[0] - o[0], a[1] - o[1]);
    u[`b${i}`].value.set(c[0] - o[0], c[1] - o[1]);
    u[`h${i}`].value.set(o[2], a[2] - o[2], c[2] - o[2]);
    for (const [px, py, h] of [o, a, c, d]) {
      const r = 80 + .7 * h;
      box[0] = Math.min(box[0], px - r); box[1] = Math.min(box[1], py - r);
      box[2] = Math.max(box[2], px + r); box[3] = Math.max(box[3], py + r);
    }
  });
  u.over.value = smooth(0, Math.PI / 2, sc.phi);
  u.fade.value = 1 - smooth(sc.H * .15, sc.H * .6, low);
  m.visible = u.fade.value > .002;
  m.position.set((box[0] + box[2]) / 2, (box[1] + box[3]) / 2, sc.zt + .1);
  m.scale.set(box[2] - box[0], box[3] - box[1], 1);
}

// ------------------------------------------------------------------ materials
// Pictures pass through as they are (premultiplied, unconverted); a face tilted from where it lies
// in the reader darkens as it turns from the light: by how much less it is lit than it was there
// (so that it is its picture exactly where it lies in the reader). With the lamp lit, its light on
// each point where it is (by how it faces it, and past the open cover, occ: hidden by the one side
// or the other); and as the camera comes square over the book (camK) the light the reader has
// there: on its pages' plane, flat, a face turned off it shaded as above
const LIT_VS = `
attribute vec3 rest;
varying vec2 vUv; varying vec3 vN; varying vec3 vN0; varying vec3 vP;
#ifdef RELIEF
attribute vec3 across, out_; varying vec3 vAcross, vOut;
#endif
void main() {
  vUv = uv;
  vN = normalize(mat3(modelMatrix) * normal);
#ifdef RELIEF
  vAcross = normalize(mat3(modelMatrix) * across); vOut = normalize(mat3(modelMatrix) * out_);
#endif
  vN0 = rest;                            // (its normal as the reader's picture has it lit: lying flat)
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = vec3(w.x, -w.y, w.z);              // (the window's px, as the lamp has it)
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const litFS = () => `
uniform sampler2D map; uniform vec3 L; uniform float opacity, relative, k, lo, bias; uniform vec3 tint;
uniform vec2 occ;
uniform float gloss, rough, metal, gild, bump, glassy; uniform vec3 f0;
varying vec2 vUv; varying vec3 vN; varying vec3 vN0; varying vec3 vP;
#ifdef RELIEF
uniform sampler2D relief; varying vec3 vAcross, vOut;
#endif
${lampGLSL()}
${SHELF_GLSL}
${ROOM_GLSL}
float lit(vec3 n) { return 1.0 - max(0.0, 1.0 - dot(n, L) / L.z) * k; }
// the surface where its picture is tx, turned as n, as rough as rr
vec4 surfaceAt(vec4 tx, vec3 n, float rr) {
  vec4 c = tx;
  float s = lit(n);
  if (relative > 0.5) s /= max(0.05, lit(normalize(vN0)));
  s = clamp(s, lo, 1.15);
  if (lampS.w > 0.5) {
    vec3 nw = vec3(n.x, -n.y, n.z), up = vec3(0.0, 0.0, 1.0), flatP = vec3(vP.xy, vP.z * (1.0 - camK));
    float seen = 1.0 - max(occ.x * lampQuad(vP, q0o, q0a, q0b), occ.y * lampQuad(vP, q1o, q1a, q1b));
    vec3 reader = lampLight(flatP, up, 1.0);
    vec3 here = relative > 0.5
      ? reader * lampLight(vP, nw, seen) / max(lampLight(vP, normalize(vec3(vN0.x, -vN0.y, vN0.z)), 1.0), vec3(0.05))
      : lampLight(vP, nw, seen);
    // (up at the bookcase, the lamp far below it: the room's own dim light is what shows it, and that
    // comes from one side as by day, so its faces keep their form; none of this on the desk)
    here = max(here + lampRoom() * (mix(1.0, s, caseU) - 1.0), vec3(0.0));
    c.rgb *= mix(min(here, vec3(1.15)), reader * s, camK) * tint;
  } else c.rgb *= s * tint * studyTint;
  vec3 wp = vec3(vP.x, -vP.y, vP.z);
  float shade_ = shelfShade(wp);
  c.rgb = min(c.rgb * shade_ * expo, vec3(c.a));
  // (what its polish adds as it is looked at from aside: the room mirrored in leather, gilding, varnish
  // and brass; none of it square over the book, where the reader shows none)
  if (gloss > 0.0 && camK < 0.999) {
    vec3 base = tx.rgb / max(tx.a, 0.01), nn = normalize(n);
    float luma = dot(base, vec3(0.3, 0.6, 0.1));
    if (bump > 0.0) nn = raised(wp, nn, luma * bump);
    float gold = gild * smoothstep(0.3, 0.55, luma) * smoothstep(0.08, 0.22, base.r - base.b), m = max(metal, gold), away = 1.0 - camK;
    vec3 add = polish(wp, nn, mix(f0, min(base * 1.35, vec3(1.0)), m), mix(rr, 0.3, gold)) * gloss * shade_ * shade_ * away;
    c.rgb *= 1.0 - 0.4 * m * away;
    // (glass: what it mirrors added to what shows through it)
    c.rgb += min(add * expo, vec3(1.0)) * (glassy > 0.5 ? vec3(1.0) : max(vec3(c.a) - c.rgb, vec3(0.0)));
  }
  return c;
}
void main() {
#ifdef RELIEF
  // (a moulding's fine turnings, a pixel or less across: taken at four points of each pixel (a
  // turned square), or its thin lights waxed and waned as the head moved)
  vec2 dx = dFdx(vUv), dy = dFdy(vUv);
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 o = i == 0 ? vec2(-0.375, -0.125) : i == 1 ? vec2(0.125, -0.375) : i == 2 ? vec2(0.375, 0.125) : vec2(-0.125, 0.375);
    vec2 uv = vUv + dx * o.x + dy * o.y;
    vec2 p = textureGrad(relief, vec2(0.5, uv.y), dx * 0.5, dy * 0.5).rg * 2.0 - 1.0;   // (the section's normal, across and out)
    float l = clamp(length(p), 0.05, 1.0);                                            // (shorter where many turnings fall together)
    sum += surfaceAt(textureGrad(map, uv, dx * 0.5, dy * 0.5), normalize(vAcross * p.x + vOut * p.y), min(1.0, sqrt(rough * rough + 0.6 * (1.0 - l) / l)));
  }
  gl_FragColor = sum * 0.25 * opacity;
#else
  vec4 c = texture2D(map, vUv, bias);
  if (c.a < 0.004) discard;
  gl_FragColor = surfaceAt(c, gl_FrontFacing ? vN : -vN, rough) * opacity;
#endif
}`;
function litMat(tex, o = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, L: { value: new THREE.Vector3(0, 0, 1) }, opacity: { value: 1 },
      relative: { value: o.relative ? 1 : 0 }, k: { value: o.k ?? .55 }, lo: { value: o.lo ?? .3 },
      tint: { value: new THREE.Vector3(1, 1, 1) }, bias: { value: o.bias ?? 0 },
      occ: { value: new THREE.Vector2(...(o.occ || [0, 0])) },
      gloss: { value: o.gloss || 0 }, rough: { value: o.rough ?? .4 }, metal: { value: o.metal || 0 }, gild: { value: o.gild || 0 },
      bump: { value: o.bump || 0 }, glassy: { value: o.glass ? 1 : 0 }, f0: { value: new THREE.Vector3(...(Array.isArray(o.f0) ? o.f0 : [1, 1, 1].map(() => o.f0 ?? .04))) },
      relief: { value: o.relief || null }, ...LU },
    defines: o.relief ? { RELIEF: 1 } : {},
    vertexShader: LIT_VS, fragmentShader: litFS(),
    transparent: true, depthWrite: true, depthTest: true, side: o.side ?? THREE.FrontSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    polygonOffset: !!o.behind, polygonOffsetFactor: o.behind ? 1 : 0, polygonOffsetUnits: o.behind ? 2 : 0,
  });
}
function texOf(src, o = {}) {
  const t = new THREE.Texture(src);
  t.flipY = false;
  t.premultiplyAlpha = !(src instanceof ImageBitmap);          // (the faces' bitmaps are premultiplied)
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = o.mip !== false;
  t.minFilter = o.mip === false ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  if (o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;                                  // (more blurs the text where it is drawn 1:1, at the handoff)
  t.needsUpdate = true;
  return t;
}
// a board's edge across its thickness: round, lit along its middle
function edgeTex(rgb) {
  const [c, x] = canvas(4, 16, 1), g = x.createLinearGradient(0, 0, 0, 16);
  const at = (k) => `rgb(${rgb.map((v) => Math.round(v * k)).join(',')})`;
  g.addColorStop(0, at(.45)); g.addColorStop(.4, at(.85)); g.addColorStop(.6, at(.8)); g.addColorStop(1, at(.38));
  x.fillStyle = g; x.fillRect(0, 0, 4, 16);
  return texOf(c, { mip: false });
}
const solidTex = (rgb) => { const [c, x] = canvas(4, 4, 1); x.fillStyle = `rgb(${rgb.map(Math.round)})`; x.fillRect(0, 0, 4, 4); return texOf(c, { mip: false }); };

// the table: the window's background (style.css, body), made again: its gradient, worked out here,
// under its three pictures, each repeated from the window's corner as the browser repeats it
const TABLE_VS = `
varying vec2 vP;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = vec2(w.x, -w.y);                           // (the window's px: y down)
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const tableFS = () => `
uniform sampler2D t0, t1, t2; uniform vec2 s0, s1, s2, vp; uniform float opacity;
uniform sampler2D deskWood; uniform vec4 inset; uniform float unit; uniform vec3 keyL, mouth;
varying vec2 vP;
${lampGLSL()}
${ROOM_GLSL}
// the lamp itself in the desk's varnish: the lit mouth of its shade mirrored (an oval, hottest about
// the bulb), its rim as soft as the varnish is rough
float lampImage(vec3 p, vec3 n, float rough) {
  vec3 r = reflect(-toEye(p), n), q = vec3(p.x, -p.y, p.z), d = vec3(r.x, -r.y, r.z), M = lampS.xyz + lampD * mouth.x;
  float den = dot(d, lampD), t = dot(M - q, lampD) / min(den, -1e-3);
  if (den > -0.02 || t <= 0.0) return 0.0;
  vec3 h = q + d * t - M;
  float e = length(vec2(dot(h, lampU) / mouth.y, dot(h, cross(lampD, lampU)) / mouth.z)), s = clamp(rough * t / mouth.y, 0.04, 0.8);
  return (1.0 - smoothstep(1.0 - s, 1.0 + s, e)) * (0.5 + 0.9 * exp(-4.0 * e * e)) * smoothstep(0.02, 0.2, -den);
}
vec4 over(vec4 a, vec4 b) { return a + b * (1.0 - a.a); }
// the desk's moulding round the velvet let into it: its height, d (of 36) out from the velvet's edge:
// a lip up from it, a broad torus, a quirk, a bead, down onto the desk's top
float mould(float d) {
  return 7.0 * smoothstep(0.0, 3.0, d) + 6.0 * sin(clamp((d - 3.5) / 15.0, 0.0, 1.0) * 3.14159)
    - 4.0 * smoothstep(18.0, 20.0, d) * (1.0 - smoothstep(21.0, 23.0, d)) + 4.0 * sin(clamp((d - 23.0) / 8.0, 0.0, 1.0) * 3.14159)
    - 7.0 * smoothstep(30.5, 36.0, d);
}
float between(float a, float b, float x) { return smoothstep(a - 0.4, a + 0.4, x) * (1.0 - smoothstep(b - 0.4, b + 0.4, x)); }
void main() {
  vec2 q = vec2(max(inset.x - vP.x, vP.x - inset.z), max(inset.y - vP.y, vP.y - inset.w));
  float d = max(q.x, q.y), dd = d / (2.0 * unit);
  vec3 at = vec3(vP, tableZ);
  float seen = lampS.w > 0.5 ? 1.0 - max(lampQuad(at, q0o, q0a, q0b), lampQuad(at, q1o, q1a, q1b)) : 1.0;
  if (d <= 0.0) {                                      // (the velvet: the window's own background)
    vec2 e = (vP - vec2(vp.x * 0.5, 0.0)) / vec2(1.2 * vp.x, 0.8 * vp.y);
    float t = clamp(length(e), 0.0, 1.0);
    vec4 c = vec4(mix(vec3(60.0, 28.0, 35.0), vec3(36.0, 18.0, 22.0), t) / 255.0, 1.0);
    c = over(texture2D(t2, vP / s2), c);
    c = over(texture2D(t1, vP / s1), c);
    c = over(texture2D(t0, vP / s0), c);
    c.rgb *= 1.0 - 0.45 * exp(dd / 3.0);                // (down into the shadow of the moulding)
    // (the lamp on the table, and the book's shadow from it: as the reader's, flat, square over it)
    if (lampS.w > 0.5) c.rgb *= lampTable(vec3(vP, tableZ * (1.0 - camK)), seen);
    else c.rgb *= studyTint;
    gl_FragColor = vec4(min(c.rgb * expo, vec3(1.0)), c.a) * opacity;
    return;
  }
  // the walnut desk about it: the grain along each side of the moulding, mitred at its corners;
  // beyond it the top's boards run across
  bool side = q.x > q.y, frame = dd < 38.0;
  vec2 g = frame ? vec2(side ? vP.y : vP.x, d) : vec2(vP.x, vP.y + 137.0 * unit);
  vec3 base = texture2D(deskWood, g / (vec2(2200.0, 550.0) * unit)).rgb;
  vec2 outw = side ? vec2(vP.x < inset.x ? -1.0 : 1.0, 0.0) : vec2(0.0, vP.y < inset.y ? 1.0 : -1.0);
  float slope = (mould(dd + 0.35) - mould(dd - 0.35)) / 0.7;
  vec3 wp = vec3(vP.x, -vP.y, tableZ), n = normalize(vec3(-slope * outw, 1.0));
  float ao = 1.0 - 0.45 * between(18.5, 22.5, dd) - 0.35 * exp(-dd / 1.2) - 0.28 * between(35.5, 41.0, dd);
  float brass = between(42.5, 44.5, dd);
  vec3 col = mix(base, vec3(0.34, 0.25, 0.12), brass) * ao;   // (a metal: dark but for what it mirrors)
  float s = clamp(1.0 - max(0.0, 1.0 - dot(n, keyL) / keyL.z) * 0.65, 0.3, 1.25);
  if (lampS.w > 0.5) {
    vec3 here = lampLight(at, vec3(n.x, -n.y, n.z), seen);
    col *= min(max(here + lampRoom() * (mix(1.0, s, caseU) - 1.0), vec3(0.0)), vec3(1.2));
  } else col *= s * studyTint;
  col = min(col * expo, vec3(1.0));
  vec3 F, add;
  add = sheen(wp, n, mix(vec3(0.05), vec3(0.74, 0.56, 0.3), brass), mix(0.2, 0.34, brass), F);
  // (its grain showing in the lamp's image: the wood under the varnish a little uneven)
  if (lampS.w > 0.5) add += F * lampTint * vec3(6.6, 5.6, 4.2) * (1.0 - 0.7 * brass) * lampImage(wp, n, mix(0.07, 0.25, brass)) * clamp(1.0 + 2.5 * (dot(base, vec3(0.3, 0.6, 0.1)) - 0.2), 0.65, 1.3) * seen;
  add *= (1.0 - camK) * ao;
  col += min(add * expo, vec3(1.0)) * (1.0 - col);
  gl_FragColor = vec4(col, 1.0) * opacity;
}`;
let tableJob = null;
function tableTiles() {
  if (tableJob) return tableJob;
  const css = getComputedStyle(document.body);
  const urls = [...css.backgroundImage.matchAll(/url\("((?:[^"\\]|\\.)*)"\)/g)].map((m) => m[1].replace(/\\(.)/g, '$1'));
  const sizes = css.backgroundSize.split(',').map((s) => s.trim().split(' ').map(parseFloat));   // (the pictures' layers come first)
  const dpr = devicePixelRatio || 1;
  tableJob = Promise.all(urls.slice(0, 3).map((u, i) => new Promise((res) => {
    const im = new Image();
    im.onload = () => {
      // (a picture given a size, the felt, is stretched to it: kept at its own, it has nothing fine in it)
      const given = sizes[i]?.length === 2 && sizes[i].every((v) => v > 0);
      const [w, h] = given ? sizes[i] : [im.naturalWidth || 160, im.naturalHeight || 160];
      const c = document.createElement('canvas');
      c.width = given ? im.naturalWidth : Math.round(w * dpr); c.height = given ? im.naturalHeight : Math.round(h * dpr);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      res({ tex: texOf(c, { repeat: true }), size: new THREE.Vector2(w, h) });
    };
    im.onerror = () => res(null);
    im.src = u;
  }))).then((ts) => (ts.length === 3 && ts.every(Boolean) ? ts : null));
  return tableJob;
}

// ------------------------------------------------------------------ the camera
// Square over the window, at the reader's own scale, everything where the reader has it: an
// orthographic projection of the window's px (k = 1). Risen off the table (zoom > 1) it sees in
// perspective from a point above the book (eye), the table and the book smaller towards it. In
// between, the two projections mixed: both put the table's plane where the reader has it.
const EYE = { x: 0, y: 0 };
function project(cam, zoom, k, eye = [EYE.x, EYE.y], D = innerHeight * 2.6) {
  const Wv = innerWidth, Hv = innerHeight, zr = 6000;
  const ax = 2 * eye[0] / Wv - 1, ay = 1 - 2 * eye[1] / Hv;
  const P = [
    2 / Wv, 0, -ax / D, ax * zoom - (ax + 1),
    0, 2 / Hv, -ay / D, ay * zoom + (1 - ay),
    0, 0, -1 / zr, 0,
    0, 0, -1 / D, zoom];
  const O = [2 / Wv, 0, 0, -1, 0, 2 / Hv, 0, 1, 0, 0, -1 / zr, 0, 0, 0, 0, 1];
  const M = P.map((p, i) => p * (1 - k) + O[i] * k);
  cam.projectionMatrix.set(...M);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
}

// the study's light as the eye takes it: gathered a little left of the middle, falling off into the
// room's corners (cam.u: none of it over the reader)
function vignette() {
  const m = new THREE.ShaderMaterial({
    uniforms: { k: { value: 0 }, view: { value: new THREE.Vector2(1, 1) } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform float k; uniform vec2 view;
      void main() {
        vec2 q = gl_FragCoord.xy / view, e = (q - vec2(0.44, 0.53)) / vec2(0.74, 0.7);
        vec3 v = mix(vec3(1.0, 0.99, 0.965), vec3(0.47, 0.42, 0.41), smoothstep(0.32, 1.14, length(e)));
        float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;   // (dithered)
        gl_FragColor = vec4(mix(vec3(1.0), v, k) * (1.0 + n * 0.025 * k), 1.0);
      }`,
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending,
    blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
  q.frustumCulled = false; q.renderOrder = 1000; q.visible = false;
  return q;
}

// ------------------------------------------------------------------ the renderer
let R = null;
function renderer() {
  if (R && !R.gl.getContext().isContextLost()) return R;
  const c = document.createElement('canvas');
  c.className = 'bk-scene';
  let gl;
  try {
    gl = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  } catch (e) { console.warn('book: WebGL', e); return null; }
  gl.outputColorSpace = THREE.LinearSRGBColorSpace;
  gl.setClearColor(0x000000, 0);
  gl.sortObjects = true;
  gl.debug.checkShaderErrors = PROBE;              // (checked, every new shader is waited for)
  const cam = new THREE.Camera();
  cam.matrixAutoUpdate = false; cam.matrixWorldAutoUpdate = false;
  const scene = new THREE.Scene();
  R = { gl, c, cam, scene, table: null, vig: vignette() };
  scene.add(R.vig);
  return R;
}
function sizeTo() {
  R.gl.setPixelRatio(devicePixelRatio || 1);
  R.gl.setSize(innerWidth, innerHeight, true);
}

// ------------------------------------------------------------------ the scene: what the reader shows
// The spread as the reader has laid it out (its pages hidden under the scene or not yet shown):
// where the pages are, where their stacks are and their outlines.
function spread() {
  const vs = document.querySelector('#pagebox > .row:not(.turning) .sheet.verso:not(.blank)');
  const rs = document.querySelector('#trans > .row:not(.turning) .sheet.recto:not(.blank)');
  if (!vs || !rs) return null;
  const a = Zoom.rect(vs), b = Zoom.rect(rs);       // (as laid out, whatever the zoom)
  if (b.width < 50) return null;
  const dpr = devicePixelRatio || 1, snap = (v) => Math.round(v * dpr) / dpr;
  const X = snap(b.left), Y = snap(b.top);
  const outline = (sheet) => {
    const svg = sheet.closest('.row')?.querySelector(':scope > .edges > svg');
    const pg = svg && [...svg.querySelectorAll('polygon')].find((p) => !p.classList.contains('under'));
    if (!pg) return null;
    const r = Zoom.rect(svg);
    const pts = pg.getAttribute('points').trim().split(/\s+/).map((s) => s.split(',').map(Number)).map(([x, y]) => [r.left + x - X, r.top + y - Y]);
    return pts.length === 7 ? pts : null;
  };
  const local = (r) => r && { x: r.x - X, y: r.y - Y, w: r.w, h: r.h };
  const paper = (sheet) => {
    const f = sheet.closest('.row')?.querySelector(':scope > .edges > svg polygon.under')?.getAttribute('fill');
    const m = f && /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(f);
    return m ? [+m[1], +m[2], +m[3]] : null;
  };
  return { X, Y, W: b.width, H: b.height, vx: snap(a.left) - X, vl: outline(vs), rl: outline(rs),
    vb: local(window.baseRect?.('l')), rb: local(window.baseRect?.('r')), vp: paper(vs), rp: paper(rs) };
}

// One block of pages: its top the page's picture, its sides cut along the stack's outline as the
// reader draws it and painted with the picture of what lies under the page; under it a board.
// side 1: the recto's (to the right of the spine), -1: the verso's. Local coordinates: x from the
// spine, y down the page (the window's px), z up; built in three's y-up as (x, -y, z).
const V = (x, y, z) => new THREE.Vector3(x, -y, z);
function block(g, side, pics, o) {
  const grp = new THREE.Group();
  const W = g.W, H = g.H, dpr = devicePixelRatio || 1;
  const base = side > 0 ? g.rb : g.vb, face = side > 0 ? pics.recto : pics.verso, under = side > 0 ? pics.rbase : pics.vbase;
  // (no pages on this side, the stack not drawn: an outline of no thickness, round the page)
  const e = side > 0 ? g.W : g.vx;
  const out = (side > 0 ? g.rl : g.vl) || [[e, 0], [e, 0], [e, H], [e, H], [e / 2, H], [0, H], [e, H]];
  const x0 = side > 0 ? 0 : g.vx;                            // the page's near-spine... its left edge
  // the page: pixel for pixel from its corner (its picture is whole device pixels)
  const pw = face.width / dpr, ph = face.height / dpr;
  const left = side > 0 ? 0 : g.vx;
  const uvOf = (x, y, r) => [(x - r.x) / r.w, (y - r.y) / r.h];
  // (in columns, close together near the spine: there the leaves stand up out of the gutter, bend())
  const RC = W * CURL, nearSpine = Array.from({ length: 41 }, (_, i) => side * RC * (i / 40) ** 1.4);
  const strip = (xa, xb, y0, y1, uv, mat) => {
    const xs = new Set();
    for (let i = 0; i <= 8; i++) xs.add(xa + (xb - xa) * i / 8);
    for (const x of nearSpine) if (x > Math.min(xa, xb) && x < Math.max(xa, xb)) xs.add(x);
    // (and past the page's inner edge, the leaf's binding margin: down in the gutter to where it is
    // sewn, leafPoint; its paper the page's own edge's, the picture clamped there)
    const e0 = side > 0 ? Math.min(xa, xb) : Math.max(xa, xb);
    if (Math.abs(e0) < 1.5) for (const f of [.05, .12, .2, .3, .42, .56, .72, .86, 1]) xs.add(-side * HID * f);
    const X = [...xs].sort((a, b) => a - b), P = [], U = [], I = [];
    X.forEach((x, i) => {
      P.push(x, -y0, 0, x, -y1, 0); U.push(...uv(x, y0), ...uv(x, y1));
      if (i) { const a = 2 * i - 2; I.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    geo.setIndex(I); geo.computeVertexNormals();
    shapes.push([geo, Float32Array.from(P), null]);
    const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; return m;
  };
  const shapes = [];                                      // [geometry, as the reader draws it, square (or the same)]
  // (the binding margin drawn, the most a leaf takes into the gutter: from where it lies down to
  // where it is sewn, as deep as the thicker side, the book lying open with both its boards on the
  // table, the thinner side's pages the lower; past that the leaf is at its sewing, leafPoint)
  const HID = 16 + 2.5 * Math.max(o.Tz, o.To || 0);
  // (its text as sharp seen aslant as the reader's: a finer mipmap than the GPU would pick, the
  // text a smear of grey, too bold, otherwise. Drawn 1:1 the same)
  const top = strip(left, left + pw, 0, ph, (x, y) => [(x - left) / pw, y / ph], litMat(o.texs.face, { relative: true, bias: -.7 }));
  top.renderOrder = o.order + 3;
  // what lies under the page (the pages beneath, seen where its edge is chipped): flat, behind it
  const ux0 = base ? base.x : left, uy0 = base ? base.y : 0, uw = base ? base.w : pw, uh = base ? base.h : ph;
  const und = strip(left, left + pw, 0, H, (x, y) => uvOf(x, y, { x: ux0, y: uy0, w: uw, h: uh }),
    litMat(o.texs.under, { relative: true, behind: true }));
  und.renderOrder = o.order + 1;
  // under them both, the paper of the leaves beneath: what shows through the page's worn edge where
  // the picture of the pages beneath shows nothing either, as the reader lays its stack's paper
  // under the page (its .under polygon, in its colour). No pages that side (the first page's left):
  // none, and the board shows through, as in the reader
  grp.add(und, top);
  if (o.paper) {
    const pap = strip(left, left + (side > 0 ? W : -g.vx), 0, H, () => [.5, .5],
      litMat(solidTex(o.paper), { relative: true, behind: true }));
    pap.material.polygonOffsetFactor = 2; pap.material.polygonOffsetUnits = 4;
    pap.renderOrder = o.order + .8;
    grp.add(pap);
  }
  // its stack: the bevel the reader draws, as the sloping sides of the block. The outline's points:
  // 0 the page's outer top corner, 1 the stack's outer top, 2 its outer bottom, 3 its foot's outer
  // end, 4 the foot's middle, 5 the spine's foot, 6 the page's outer bottom corner.
  let Tz = 1.5, leafy = null;
  const morphs = shapes, boardEdges = [];             // (boardEdges: the board's vertices at the spine, moved out to J)
  if (out && base) {
    const o_ = Math.abs(out[1][0] - out[0][0]);
    // (deeper than the slope the reader draws: seen square from above when it lies open, its depth
    // shows only in the turn, and there the block looked thin, a few sheets of card)
    Tz = o.Tz ?? Math.max(2, o_ / .32);
    const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const along = (pts, t) => {                              // a point a fraction of the way along a polyline
      const ls = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
      let d = t * ls.reduce((a, b) => a + b, 0), i = 0;
      while (i < ls.length - 1 && d > ls[i]) d -= ls[i++];
      return lerp(pts[i], pts[i + 1], ls[i] ? d / ls[i] : 0);
    };
    const runs = [[[out[0], out[6]], [out[1], out[2]], 32], [[out[6], out[6]], [out[2], out[3]], 4], [[out[6], out[5]], [out[3], out[4], out[5]], 32]];
    // (in rows across its depth, a leaf a row: by the spine each leaf bends its own way, bend())
    const P = [], U = [], I = [], SQ = [];
    for (const [tp, bt, n] of runs) {
      const s0 = P.length / 3;
      for (let i = 0; i <= n; i++) {
        const t = i / n, a = along(tp, t), b = along(bt, t);
        for (let k = 0; k <= ROWS; k++) {
          const f = k / ROWS, pt = lerp(a, b, f);
          P.push(pt[0], -pt[1], -Tz * f); U.push(...uvOf(pt[0], pt[1], base));
          SQ.push(a[0], -a[1], -Tz * f);                      // (shut: its sides square, under the page's edge)
        }
        if (i) for (let k = 0; k < ROWS; k++) {
          const v = (ii, kk) => s0 + ii * (ROWS + 1) + kk;
          I.push(v(i - 1, k), v(i - 1, k + 1), v(i, k), v(i - 1, k + 1), v(i, k + 1), v(i, k));
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    // facing out of the block, upwards: the winding as the side requires
    geo.setIndex(side < 0 ? I : I.map((v, i) => (i % 3 === 1 ? I[i + 1] : i % 3 === 2 ? I[i - 1] : v)));
    geo.computeVertexNormals();
    morphs.push([geo, Float32Array.from(P), Float32Array.from(SQ)]);
    const bev = new THREE.Mesh(geo, litMat(o.texs.under, { relative: true })); bev.frustumCulled = false;
    bev.renderOrder = o.order;
    grp.add(bev);
    // the same sides with the leaves' edges on them, over the reader's picture of them while the
    // block stands square (not pressed): faded off as it is pressed flat (leafy.uniforms.opacity)
    const edgeUV = [];
    for (const [tp, , n] of runs) for (let i = 0; i <= n; i++) { const a = along(tp, i / n); for (let k = 0; k <= ROWS; k++) edgeUV.push((a[0] + a[1]) / 240, Tz * k / ROWS * 3 / 512); }
    leafy = { geo, uv: new THREE.Float32BufferAttribute(edgeUV, 2), order: o.order, fore: runs[0][2] * ROWS * 6 };
    // under it all, its board: the case's, a rectangle larger than the leaves all round but the
    // spine (caseOf), the same both sides
    const cs = o.cs, foot = [[0, cs.Y0], [side * cs.XO, cs.Y0], [side * cs.XO, cs.Y1], [0, cs.Y1]];
    // (as the corners go round, the face they make is up or down by which side of the spine it is)
    const up = side < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    const xs = foot.map((p) => p[0]), ys = foot.map((p) => p[1]);
    const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
    const slab = (z, tex, flip) => {
      const g2 = new THREE.BufferGeometry();
      g2.setAttribute('position', new THREE.Float32BufferAttribute(foot.flatMap(([x, y]) => [x, -y, z]), 3));
      // the cover is read when the book is shut (this side turned over): its picture across the board
      g2.setAttribute('uv', new THREE.Float32BufferAttribute(foot.flatMap(([x, y]) => [side > 0 ? (x - bx0) / (bx1 - bx0) : (bx1 - x) / (bx1 - bx0), (y - by0) / (by1 - by0)]), 2));
      g2.setIndex(flip ? [up[0], up[2], up[1], up[3], up[5], up[4]] : up);
      g2.computeVertexNormals();
      const m = new THREE.Mesh(g2, litMat(tex, { k: .7, lo: .25, ...(flip ? LEATHER : {}) })); m.frustumCulled = false; return m;
    };
    const boardBottom = slab(-Tz - B, o.texs.board, true); boardBottom.renderOrder = o.order;
    // its inside, seen round the leaves (its squares): drawn as the reader draws it (caseLook)
    const boardTop = slab(-Tz - .05, o.texs.turn, false); boardTop.renderOrder = o.order - .5;
    const spineIdx = (geo) => { const p = geo.attributes.position.array, r = []; for (let i = 0; i < p.length / 3; i++) if (Math.abs(p[i * 3]) < 3) r.push(i); return r; };
    boardEdges.push([boardBottom.geometry, spineIdx(boardBottom.geometry)], [boardTop.geometry, spineIdx(boardTop.geometry)]);
    grp.add(boardBottom, boardTop);
    // the board's edge, round it
    const E = [], EU = [], EI = [];
    foot.forEach(([x, y], i) => { E.push(x, -y, -Tz, x, -y, -Tz - B); EU.push(i / 4, 0, i / 4, 1); });
    for (let i = 0; i < foot.length; i++) {
      const a = 2 * i, b = 2 * ((i + 1) % foot.length);
      EI.push(...(side > 0 ? [a, b, a + 1, b, b + 1, a + 1] : [a, a + 1, b, b, a + 1, b + 1]));
    }
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.Float32BufferAttribute(E, 3));
    eg.setAttribute('uv', new THREE.Float32BufferAttribute(EU, 2));
    eg.setIndex(EI); eg.computeVertexNormals();
    const em = new THREE.Mesh(eg, litMat(o.texs.boardEdge, { k: .7, lo: .25, side: THREE.DoubleSide, ...LEATHER })); em.frustumCulled = false;
    em.renderOrder = o.order;
    grp.add(em);
    boardEdges.push([eg, spineIdx(eg)]);
    // its head: the pages' edges seen square (hidden in the reader: it slopes in under the block)
    // (in columns: its top edge follows the page down into the gutter)
    const HP = [], HQ = [], HU = [], HI = [];
    const fs = [...nearSpine.map((x) => Math.abs(x) / Math.abs(out[0][0])).filter((f) => f < 1),
      ...Array.from({ length: 9 }, (_, j) => (RC + (Math.abs(out[0][0]) - RC) * j / 8) / Math.abs(out[0][0]))]
      .filter((f, i, a) => f <= 1 && (i === 0 || f > a[i - 1] + 1e-6));
    for (let i = 0; i < fs.length; i++) {
      const f = fs[i];
      for (let k = 0; k <= ROWS; k++) {
        const r = k / ROWS;
        HP.push(out[0][0] * f + (out[1][0] - out[0][0]) * f * r, out[1][1] * f * r * -1, -Tz * r);
        HQ.push(out[0][0] * f, 0, -Tz * r);
        HU.push(f, r);
      }
      if (i) for (let k = 0; k < ROWS; k++) {
        const v = (ii, kk) => ii * (ROWS + 1) + kk;
        HI.push(v(i - 1, k), v(i, k), v(i - 1, k + 1), v(i - 1, k + 1), v(i, k), v(i, k + 1));
      }
    }
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.Float32BufferAttribute(HP, 3));
    hg.setAttribute('uv', new THREE.Float32BufferAttribute(HU, 2));
    hg.setIndex(HI); hg.computeVertexNormals();
    morphs.push([hg, Float32Array.from(HP), Float32Array.from(HQ)]);
    const head = new THREE.Mesh(hg, litMat(o.texs.head, { k: .6, lo: .3, side: THREE.DoubleSide }));
    head.frustumCulled = false; head.renderOrder = o.order;
    grp.add(head);
  }
  // (how far the stack's foot reaches out beyond the page)
  const foot = out && base ? Math.max(H, out[3][1], out[4][1], out[5][1]) : H;
  // The leaves by the spine. Every leaf is sewn in at the spine: the leaf at depth d (0 the page on
  // top, Tz the one on the board) leaves the spine's curve at its own point there, square to it, and
  // bends round to lie flat at its depth a little way out (XB). Where the spine's curve is, and which
  // way it faces, comes from the book as a whole: setSpine(). Pressed flat (w = 0), or the curve a
  // straight line down the spine with the leaves square off it, they lie as the reader draws them.
  // sp: { at(d) -> [qx, qz, nx, nz] in this block's own terms (x out from the spine), w, J }
  const XB = bendReach(W, Tz);
  const bendAt = (sp, d) => leafBend(sp, d, XB);
  const herm = (b, t) => leafAt(b, t, XB);
  let tab = null, arcs = null;                             // (a leaf's bend for depths 0..Tz, in DN steps; its length along it)
  const DN = 24;
  const bendAll = (p, w) => {
    for (let i = 0; i < p.length; i += 3) {
      const dd = side * p[i];
      if (dd >= XB) continue;
      const d = Math.min(Tz, Math.max(0, -p[i + 2])), q = d / Tz * DN, j = Math.min(DN - 1, Math.floor(q)), f = q - j;
      const a = leafPoint(arcs[j], dd), b = leafPoint(arcs[j + 1], dd);
      const x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f + (p[i + 2] + d);
      p[i] = side * (dd + (x - dd) * w); p[i + 2] += (z - p[i + 2]) * w;
    }
  };
  // the board's edge at the spine: where the spine's leather turns round it (J out from the spine)
  let msp = null;
  const shape = (u, sp) => {
    const w = sp ? sp.w : 0;
    msp = sp;
    tab = w > 1e-4 ? Array.from({ length: DN + 1 }, (_, j) => bendAt(sp, Tz * j / DN)) : null;
    arcs = tab ? tab.map((b) => leafArc(b, XB)) : null;
    for (const [geo, a, b] of morphs) {
      const p = geo.attributes.position.array;
      for (let i = 0; i < p.length; i++) p[i] = b ? a[i] + (b[i] - a[i]) * u : a[i];
      // (lit as the reader's picture is where it lies as drawn; bent, lit by how it turns from that)
      geo.computeVertexNormals();
      const n = geo.attributes.normal.array;
      if (!geo.attributes.rest) geo.setAttribute('rest', new THREE.Float32BufferAttribute(n.length, 3));
      geo.attributes.rest.array.set(n); geo.attributes.rest.needsUpdate = true;
      if (tab) {
        bendAll(p, w); geo.computeVertexNormals();
        // (the page's face, and what lies under it: lit as the reader's picture is, bent or not: the
        // reader shows it bent too, its picture's own shading by the gutter on it)
        if (!b) geo.attributes.rest.array.set(geo.attributes.normal.array);
      }
      geo.attributes.position.needsUpdate = true;
    }
    const J = sp ? sp.J : 0;
    for (const [geo, idx] of boardEdges) {
      const p = geo.attributes.position.array;
      for (const i of idx) p[i * 3] = side * J;
      geo.attributes.position.needsUpdate = true; geo.computeVertexNormals();
    }
    if (leafMat) leafMat.uniforms.opacity.value = u;
    return true;
  };
  let leafMat = null;
  // the height of the page's face at x: its top leaf, bent
  const lift = (x) => {
    if (!tab) return 0;
    const d = side * x;
    if (d >= XB) return 0;
    let lo = 0, hi = 1;
    for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (herm(tab[0], m)[0] < d) lo = m; else hi = m; }
    return herm(tab[0], lo)[1] * msp.w;
  };
  shape(1, null);
  if (leafy) {                                             // (its geometry the sides': made now, the sides' attributes all there)
    const lg = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'rest']) lg.setAttribute(k, leafy.geo.attributes[k]);
    lg.setAttribute('uv', leafy.uv); lg.setIndex(leafy.geo.index);
    // (two parts: the fore-edge, over the reader's picture of it while the block is square, given over
    // to that picture as it opens, for seen from above the reader draws it so; the foot, which seen
    // from above has no breadth, its leaves' edges always)
    lg.addGroup(0, leafy.fore, 0); lg.addGroup(leafy.fore, leafy.geo.index.count - leafy.fore, 1);
    leafMat = litMat(leafEdgeTex(), { relative: true });
    const footMat = litMat(leafEdgeTex(), { relative: true });
    const lm = new THREE.Mesh(lg, [leafMat, footMat]); lm.frustumCulled = false; lm.renderOrder = leafy.order + .5;
    grp.add(lm);
    leafMat.uniforms.opacity.value = 1;
  }
  // (the right side: the lamp hidden from it by the front cover standing between, LU's q1)
  if (side > 0) grp.traverse((m) => { for (const mt of [].concat(m.material || [])) mt.uniforms?.occ?.value.set(0, 1); });
  return { grp, top, Tz, x0, foot: H, shape, lift, edges: boardEdges };
}

// the scene for a spread: the two blocks, the case, the bookmark, the shadows
function build(g, pics, book, p) {
  const s = R.scene;
  const W = g.W, H = g.H, title = book.title;
  const N = total(book);
  const texs = (face, under) => ({
    face: texOf(face), under: texOf(under),
    board: null, boardEdge: edgeTex(leatherOf(title)),
    head: texOf(pageEdge(W, 12, []), { mip: false }), turn: turnTex,
  });
  const cs = caseOf(g);
  const turnTex = texOf(once(`t|${title}|${cs.XO.toFixed(1)}|${(cs.Y1 - cs.Y0).toFixed(1)}`, () => turnIn(cs.XO, cs.Y1 - cs.Y0, title)));
  const root = new THREE.Group();                            // the book where it lies: its spine's head
  const coverTex = texOf(once(`c|${title}|${Math.round(W)}|${Math.round(H)}`, () => cover(W, H, title)));
  const backTex = texOf(once(`b|${leatherOf(title).join()}`, () => backCover(title, 4)));
  const rT = texs(pics.recto, pics.rbase); rT.board = backTex;
  const vT = texs(pics.verso, pics.vbase); vT.board = coverTex;
  B = boardOf(H, book);
  const th = thickOf(H, book, p);
  const right = block(g, 1, pics, { texs: rT, order: 10, Tz: th.r, To: th.l, cs, paper: g.rp });
  const left = block(g, -1, pics, { texs: vT, order: 30, Tz: th.l, To: th.r, cs, paper: g.vp });
  // the pages before the bookmark and the front board, turned over about the middle of the shut
  // book's thickness (spineOf, pz): shut, they lie on the others; open, their board lies on the
  // table beside the back board, in one plane with it (their pages as high as they are thick)
  const hinge = new THREE.Group(), pz = (left.Tz - right.Tz) / 2;
  hinge.position.z = pz; left.grp.position.z = pz;
  hinge.add(left.grp);
  root.add(right.grp, hinge);
  // the table under both boards (the back board's underside, as low as the front one's open), and
  // the book's shadow on it (a thing of the table's: it stays there when the book is lifted)
  const zt = -right.Tz - B - .3;
  const shadow = shadowMesh();
  s.add(shadow);
  // the spine: round, from the back board's edge at the spine to the front board's, wherever that is
  // (across it NS, along it the rows Y: close together over its raised bands, the cords it is sewn
  // on under the leather, BANDS)
  const NS = 26, Y = new Set();
  for (let j = 0; j <= 24; j++) Y.add(j / 24);
  for (const f of BANDS) for (let j = -5; j <= 5; j++) Y.add(f + j * BANDW / 5);
  const Ys = [...Y].filter((f) => f >= 0 && f <= 1).sort((p_, q) => p_ - q), NY = Ys.length - 1;
  const spineGeo = new THREE.BufferGeometry();
  spineGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((NS + 1) * (NY + 1) * 3), 3));
  spineGeo.setAttribute('uv', new THREE.Float32BufferAttribute(Ys.flatMap((f) => Array.from({ length: NS + 1 }, (_, i) => [i / NS, f])).flat(), 2));
  { const I = [];
    for (let j = 0; j < NY; j++) for (let i = 0; i < NS; i++) { const a = j * (NS + 1) + i, b = a + NS + 1; I.push(a, a + 1, b, b, a + 1, b + 1); }
    spineGeo.setIndex(I); }
  spineGeo.userData = { NS, Ys };
  // the headbands: a round of striped silk at the head and the foot of the leaves, inside the spine
  const hbTex = (() => { const [cv, x] = canvas(32, 4, 1), [r0, g0, b0] = ribbonHue(title);
    for (let i = 0; i < 32; i++) { x.fillStyle = i % 4 < 2 ? `rgb(${r0},${g0},${b0})` : 'rgb(222,206,170)'; x.fillRect(i, 0, 1, 4); }
    return texOf(cv, { repeat: true, mip: false }); })();
  // (its threads a turn of each colour about every 1.5 px, along the spine's round)
  const hbLen = (right.Tz + left.Tz + 2 * B) * 1.1;
  const heads = [0, 1].map(() => {
    const hg = new THREE.BufferGeometry(), NR = 8;
    hg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((NS + 1) * (NR + 1) * 3), 3));
    hg.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: NR + 1 }, (_, k) => Array.from({ length: NS + 1 }, (_, i) => [i / NS * hbLen / 12, k / NR])).flat(2), 2));
    const I = [];
    for (let k = 0; k < NR; k++) for (let i = 0; i < NS; i++) { const a = k * (NS + 1) + i, b = a + NS + 1; I.push(a, a + 1, b, b, a + 1, b + 1); }
    hg.setIndex(I); hg.userData = { NR, NS };
    const m = new THREE.Mesh(hg, litMat(hbTex, { k: .6, lo: .3, side: THREE.DoubleSide })); m.frustumCulled = false; m.renderOrder = 6;
    root.add(m); return m;
  });
  const half = book.pages?.length && book.total && book.pages.length < book.total ? book.pages.length / book.total : null;
  const spineMesh = new THREE.Mesh(spineGeo, litMat(texOf(spineArt(Math.max(8, (right.Tz + left.Tz + 2 * B) * 1.09), cs.Y1 - cs.Y0, title,
    { code: codeOf(book.origin || book.source), progress: half })), { k: .7, lo: .25, side: THREE.DoubleSide, ...LEATHER }));
  spineMesh.frustumCulled = false; spineMesh.renderOrder = 5;
  root.add(spineMesh);
  // the shadow of the pages turning, on the page they uncover
  const castMat = new THREE.ShaderMaterial({
    uniforms: { a: { value: 0 }, reach: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float a, reach; varying vec2 vUv;
      void main() { float x = vUv.x / max(reach, 0.001); float s = x < 0.45 ? mix(1.0, 0.4, x / 0.45) : mix(0.4, 0.0, clamp((x - 0.45) / 0.55, 0.0, 1.0));
        float al = a * s; gl_FragColor = vec4(25.0, 14.0, 4.0, 255.0) / 255.0 * al; }`,
    transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const cast = new THREE.Mesh(new THREE.PlaneGeometry(W, H), castMat);
  cast.position.set(W / 2, -H / 2, .05); cast.renderOrder = 14; cast.frustumCulled = false;
  root.add(cast);
  const mark = bookmark(g, book, cs, zt);
  root.add(mark.grp);
  s.add(root);
  const sc = { g, root, hinge, right, left, spineMesh, heads, cast, mark, zt, W, H, book, p, N, shadow, cs,
    mats: [], phi: 0, pr: 0, place: { dx: 0, dy: 0, dz: 0, rz: 0 }, B };
  root.traverse((m) => { if (m.material?.uniforms?.L) sc.mats.push(m.material); });
  // (under the bookmark: the right page where it lies, the cover shut, else the table)
  mark.setUnder((x, y) => (y > cs.Y0 && y < cs.Y1 && x > -cs.XO && x < cs.XO
    ? (sc.phi > Math.PI / 2 ? Math.max(0, left.Tz + B) : x < 0 ? 2 * pz : 0) : zt));
  root.updateMatrixWorld(true);
  lampUniforms(sc);
  return sc;
}
function dispose(sc) {
  if (!sc) return;
  R.scene.remove(sc.root, sc.shadow);
  sc.shadow.geometry.dispose(); sc.shadow.material.dispose();
  sc.root.traverse((m) => {
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const mat of [].concat(m.material)) {
      for (const v of Object.values(mat.uniforms || {})) if (v.value?.isTexture && !v.value.keep) v.value.dispose();
      if (mat.map && !mat.map.keep) mat.map.dispose();
      mat.dispose();
    }
  });
}

// the room's light: from above, a little from the top left (world: y up). The lamp's own is on top
// of it (LU), where each point is
const light = () => new THREE.Vector3(-.35, .45, 1).normalize();

// ------------------------------------------------------------------ the bookmark
// One rigid body: where it is (x, y as the scene's, z its underside), its turn in the table's plane
// (a, clockwise as seen from above), tipped about its length (tip); its shadow under it on what is
// beneath (the page or the table), further off and fainter the higher it is.
function bookmark(g, book, cs, zt) {
  const m = markOf(g, cs), { bw, bl, th, sh } = m;
  markSides.set(book.title, m.side);
  const tex = texOf(once(`m|${book.title}|${bw.toFixed(1)}|${bl.toFixed(1)}`, () => markTex(bw, bl, book.title)));
  const shape = new THREE.Shape();
  markPath({ moveTo: (x, y) => shape.moveTo(x - bw / 2, bl / 2 - y), lineTo: (x, y) => shape.lineTo(x - bw / 2, bl / 2 - y),
    quadraticCurveTo: (a, b, x, y) => shape.quadraticCurveTo(a - bw / 2, bl / 2 - b, x - bw / 2, bl / 2 - y) }, bw, bl);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: th, bevelEnabled: false, curveSegments: 10 });
  { const p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + bw / 2) / bw, (bl / 2 - p.getY(i)) / bl);
    uv.needsUpdate = true; }
  const edge = solidTex(ribbonHue(book.title).map((v) => v * .45));
  const card = new THREE.Mesh(geo, [litMat(tex, { k: .6, lo: .3, side: THREE.DoubleSide }), litMat(edge, { k: .6, lo: .3 })]);
  card.frustumCulled = false; card.renderOrder = 20;
  const sc_ = markShadow(bw, bl, sh), stex = texOf(sc_, { mip: false });
  stex.flipY = true;                                                // (a plane's v runs up: its head at the top, as the card's)
  const smat = new THREE.MeshBasicMaterial({ map: stex, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(bw + 2 * sh, bl + 2 * sh), smat);
  shadow.frustumCulled = false; shadow.renderOrder = 12;
  const grp = new THREE.Group(); grp.add(shadow, card);
  const Lw = new THREE.Vector3(0, 0, 1);
  // (what lies under it: the open book's pages, the shut book's cover, else the table)
  let under = () => 0;
  function pose({ x, y, z, a, tip = 0 }) {
    card.position.set(x, -y, z); card.rotation.set(0, 0, 0);
    card.rotateZ(-a); card.rotateY(tip);
    const zs = under(x, y), h = Math.max(0, z - zs), lp = LU.lampS.value;
    if (lp.w > .5) {                                      // (cast from the bulb, as far as it stands off)
      const q = h / Math.max(1, lp.z - z);
      shadow.position.set(x + (x - (lp.x - g.X)) * q, -(y + (y - (lp.y - g.Y)) * q), zs + .08);
    } else shadow.position.set(x - Lw.x / Lw.z * h, -(y + Lw.y / Lw.z * h), zs + .08);
    shadow.rotation.set(0, 0, -a);
    shadow.material.opacity = Math.exp(-h / 70);
    shadow.visible = z >= zs - .01;                                  // (in the shut book: none on its cover)
    const k = 1 + h / 90; shadow.scale.set(k, k, 1);
  }
  const at = (where) => ({ ...m[where], z: where === 'inBook' ? .4 : zt + .02 });
  return { grp, card, shadow, shadowPic: sc_, m, pose, at, setLight: (L) => { Lw.copy(L); for (const mt of card.material) mt.uniforms.L.value.copy(L); },
    setUnder: (f) => { under = f; } };
}
// the hand taking it out of the book and laying it beside it (u 0..1; back: 1..0): drawn up off the
// page by its head and lifted clear of the book, carried over it at that height (turned to lie as it
// will, tipped a little in the hand), and only then let down flat, straight down, beside it: never
// lower than the book while it is over it
function markMove(sc, u) {
  sc.markU = u;
  const k = sc.mark, A = k.at('inBook'), Bp = k.at('aside');
  if (sc.inside) A.y += k.m.bl * .12;                  // (a book not read yet: it lies wholly within it)
  const up = smooth(0, .3, u), across = smooth(.2, .74, u), down = smooth(.76, 1, u);
  const Zc = Math.max(A.z, 0) + 36 + k.m.bw * .35;                   // (clear of the book, tipped)
  const z = u < .5 ? A.z + (Zc - A.z) * up : Bp.z + (Zc - Bp.z) * (1 - down);
  const pull = Math.sin(Math.PI * smooth(0, .45, u)) * k.m.bl * .08;
  k.pose({ x: A.x + (Bp.x - A.x) * across, y: A.y + (Bp.y - A.y) * across - pull, z,
    a: A.a + (Bp.a - A.a) * across, tip: .22 * Math.sin(Math.PI * across) });
}

// ------------------------------------------------------------------ poses
// The spine: the curve the leaves are sewn along, from the back board's edge at the spine (its
// joint, J out from the gutter) to the front board's, as long as the book is thick. It leaves each
// board square to it (the leaf on the board lies flat on it): so shut it is the straight back of the
// block, rounded out behind (a rounded spine); opened, the boards' edges come apart and it arches up
// in under the gutter, round (its centre outside the book: the reverse of the rounded back), the
// leaves standing up out of it into the gutter; pressed flat (w = 0) it is let go of: the leaves lie
// as drawn. A cubic from joint to joint, its two handles as long as makes it the book's thickness.
// (x, z in the book's terms: the back board's block; phi the front's turn about the gutter)
function spineOf(sc) {
  const phi = sc.phi, pr = sc.pr, key = phi + '|' + pr;
  if (sc.sp?.key === key) return sc.sp;
  const Tr = sc.right.Tz, Tl = sc.left.Tz, L = Tr + Tl;
  const w = 1 - smooth(0, 1, pr), open = 1 - smooth(0, Math.PI, phi);
  const c = Math.cos(phi), s = Math.sin(phi);
  // (the front block's own terms to the book's and back: turned phi about the middle of the shut
  // book's thickness, pz over the back block's top; directions only turned)
  const pz = (Tl - Tr) / 2;
  const rotG = (x, z) => [x * c + z * s, -x * s + z * c], rotL = (x, z) => [x * c - z * s, x * s + z * c];
  const toG = (x, z) => { const q = rotG(x, z + pz); return [q[0], q[1] + pz]; };
  const toL = (x, z) => { const q = rotL(x, z - pz); return [q[0], q[1] - pz]; };
  // The outer spine: the leather over its stiffening, from the one board's outer edge round to the
  // other's. Stiff: rounded out as it is made, shut, and keeping its length opened; only a little
  // flatter where the book lies open on it. Its two ends are the joints (Js out from the gutter),
  // where the boards turn.
  const lt = Math.max(.8, B * .3);
  const { c0, s0, Ls, Js: JsOpen } = shellOf(L, B);
  const Js = JsOpen * open;
  // the leaves' back, inside it: soft, glued to it shut; opened it lets go of it and arches up
  // under the gutter (its own joints, J, inside the boards' ones: the space between the hollow)
  const J = .36 * L * open;
  const P0 = [J, -Tr], P3 = toG(-J, -Tl), u0 = [0, 1], u3 = rotG(0, 1);
  const ch = [P3[0] - P0[0], P3[1] - P0[1]], cl = Math.hypot(ch[0], ch[1]) || 1, o = [ch[1] / cl, -ch[0] / cl];
  const b = Math.max(0, s0 - lt) / .75 * smooth(Math.PI * .45, Math.PI, phi);   // (shut: rounded out, against the outer spine)
  const M = 48;
  const curve = (k) => {
    const P1 = [P0[0] + k * u0[0] - b * o[0], P0[1] + k * u0[1] - b * o[1]], P2 = [P3[0] + k * u3[0] - b * o[0], P3[1] + k * u3[1] - b * o[1]];
    const pts = [];
    for (let i = 0; i <= M; i++) {
      const t = i / M, a = (1 - t) ** 3, b_ = 3 * t * (1 - t) ** 2, c_ = 3 * t * t * (1 - t), d = t ** 3;
      pts.push([a * P0[0] + b_ * P1[0] + c_ * P2[0] + d * P3[0], a * P0[1] + b_ * P1[1] + c_ * P2[1] + d * P3[1]]);
    }
    const cum = [0];
    for (let i = 1; i <= M; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { pts, cum, len: cum[M] };
  };
  let k = L / 3, cv = curve(k);
  if (cv.len < L) {
    let lo = L / 3, hi = 3 * L;
    for (let it = 0; it < 22; it++) { k = (lo + hi) / 2; cv = curve(k); if (cv.len < L) lo = k; else hi = k; }
  }
  const { pts, cum, len } = cv;
  // the point a fraction f of the way along it from the back board's joint, and the way the leaves
  // leave it there (square to it, into the book)
  const along = (f) => {
    const d = Math.min(1, Math.max(0, f)) * len;
    let i = 1;
    while (i < M && cum[i] < d) i++;
    const t = (d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1), a = pts[i - 1], q = pts[i];
    const tx = q[0] - a[0], tz = q[1] - a[1], tl = Math.hypot(tx, tz) || 1;
    return [a[0] + tx * t, a[1] + tz * t, tz / tl, -tx / tl];
  };
  // (the gutter where the two top leaves meet, at the spine's line: the halves of unlike thickness,
  // the back arched up off its middle, all of it moved across by as much as that is off it. Where
  // the reader's two pages meet, so the leaves do)
  const m0 = along(Tr / L)[0] * open;
  // (its ends the boards' edges at the spine, where they are once the gutter is moved across by m0:
  // the back board along the table, the front in its own turned terms; shifted back by m0 below)
  const A_ = [Js, -Tr - B], B_ = toG(-Js - m0, -Tl - B); B_[0] += m0;
  const sch = [B_[0] - A_[0], B_[1] - A_[1]], scl = Math.hypot(sch[0], sch[1]) || 1;
  let sOut = [-sch[1] / scl, sch[0] / scl];                            // (out of the book, square to the chord)
  let sg = 0;
  if (scl < Ls) { let lo = 0, hi = Ls; for (let it = 0; it < 30; it++) { const m = (lo + hi) / 2; if (arcLen(scl, m) > Ls) hi = m; else lo = m; } sg = lo; }
  // (rounded out while the book is shut and opening; as it comes down open on the table, pushed in
  // through flat to arch up into the book: the table stops it rounding out under it)
  const inward = 1 - smooth(0, Math.PI * .4, phi), sgn = 1 - 2 * smooth(.25, .75, inward);
  sg *= Math.abs(sgn);
  const flip = sgn < 0;
  if (flip) sOut = [-sOut[0], -sOut[1]];
  const shellAt = (f) => {                                             // [x, z, out x, out z], f from the back board
      if (sg < 1e-3) return [A_[0] + sch[0] * f, A_[1] + sch[1] * f, flip ? -sOut[0] : sOut[0], flip ? -sOut[1] : sOut[1]];
    const Rr = (scl * scl / 4 + sg * sg) / (2 * sg), mid = [(A_[0] + B_[0]) / 2, (A_[1] + B_[1]) / 2];
    const ctr = [mid[0] + sOut[0] * (sg - Rr), mid[1] + sOut[1] * (sg - Rr)];
    const a0 = Math.atan2(A_[1] - ctr[1], A_[0] - ctr[0]), a1 = Math.atan2(B_[1] - ctr[1], B_[0] - ctr[0]);
    const am = Math.atan2(mid[1] + sOut[1] * sg - ctr[1], mid[0] + sOut[0] * sg - ctr[0]);
    let d = a1 - a0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    let dm = am - a0; while (dm > Math.PI) dm -= 2 * Math.PI; while (dm < -Math.PI) dm += 2 * Math.PI;
    if (Math.sign(dm) !== Math.sign(d) || Math.abs(dm) > Math.abs(d)) d = d > 0 ? d - 2 * Math.PI : d + 2 * Math.PI;
    const a = a0 + d * f, ux = Math.cos(a), uz = Math.sin(a);
    // (its outside: away from the centre, or towards it where it arches into the book)
    return flip ? [ctr[0] + Rr * ux, ctr[1] + Rr * uz, -ux, -uz] : [ctr[0] + Rr * ux, ctr[1] + Rr * uz, ux, uz];
  };
  const alongM = (f) => { const r = along(f); r[0] -= m0; return r; };
  const shellM = (f) => { const r = shellAt(f); r[0] -= m0; return r; };
  const right = { w, J: Js - m0, at: (d) => alongM((Tr - d) / L) };
  const left = { w, J: Js + m0, at: (d) => {
    const [x, z, nx, nz] = alongM((Tr + d) / L), q = toL(x, z), n = rotL(nx, nz);
    return [-q[0], q[1], -n[0], n[1]];
  } };
  sc.sp = { key, w, J, Js, m0, L, along: alongM, shellAt: shellM, right, left, toG, Tr, Tl, open };
  return sc.sp;
}
// the front block turned over about the spine: 0 open (lying to the left), PI shut on the other
function setPhi(sc, phi, L) {
  sc.phi = phi;
  sc.hinge.rotation.y = phi;
  sc.L = L;
  shapeOf(sc);
  // its shadow on the page it uncovers, while it stands over it
  const s = Math.sin(phi), co = Math.cos(phi);
  const al = .42 * Math.max(0, s) ** 1.3 * (phi > Math.PI / 2 ? 1 : Math.max(0, 1 - (Math.PI / 2 - phi) / (Math.PI / 2) * 1.3));
  sc.cast.material.uniforms.a.value = al;
  sc.cast.material.uniforms.reach.value = Math.max(0, -co) * .9 + .12;
  for (const m of sc.mats) m.uniforms.L.value.copy(L);
  sc.mark.setLight(L);
}
// the open book pressed flat (u = 1) or let be (0). Pressed at its spine, the leaves standing up out
// of the gutter on both sides go down flat to it, and the stacks of pages spread out to the slope of
// paper edges the reader draws at its sides; let be, they gather up and stand again
function press(sc, u) { sc.pr = u; shapeOf(sc); }
// (its leaves stand up out of the gutter as it falls open, and lie down again as it is shut)
function shapeOf(sc) {
  // (its stacks square shut; opened, every leaf sewn round the back arched up under the gutter is
  // drawn in towards the spine by as much as its way round the arch takes, the upper ones more: the
  // stack's sides slope out to its foot, as the reader draws them)
  const sp = spineOf(sc), sq = 1 - smooth(.15, 1, sp.open);
  if (sc.shaped === sp.key) return;
  sc.shaped = sp.key;
  sc.right.shape(sq, sp.w > 1e-4 ? sp.right : null); sc.left.shape(sq, sp.w > 1e-4 ? sp.left : null);
  spineSkin(sc, sp);
}
// the spine's leather over the curve the leaves are sewn along, round the boards' edges at the
// joints, its raised bands standing out of it; and the headbands inside it at the head and the foot
function spineSkin(sc, sp) {
  const pa = sc.spineMesh.geometry.attributes.position, { NS, Ys } = sc.spineMesh.geometry.userData;
  const w = sp.w, colAt = (i) => { const f = i / NS; return [...sp.shellAt(f), Math.sin(Math.PI * f) ** .6]; };
  const hb = Math.min(3.2, B * .45);                                  // (how far the bands stand up off it)
  for (let i = 0; i <= NS; i++) {
    const [x, z, ox, oz, e] = colAt(i);
    Ys.forEach((f, j) => {
      let u = 0;
      for (const fb of BANDS) { const d = Math.abs(f - fb) / BANDW; if (d < 1) u = Math.max(u, Math.cos(d * Math.PI / 2) ** 2); }
      const h = hb * u * e;
      pa.setXYZ(j * (NS + 1) + i, x + ox * h, -(sc.cs.Y0 + (sc.cs.Y1 - sc.cs.Y0) * f), z + oz * h);
    });
  }
  pa.needsUpdate = true; sc.spineMesh.geometry.computeVertexNormals();
  // the headbands: a round of silk about 2 mm thick (a page 240 mm high) along the leaves' back, just
  // inside it, just past the leaves' head and foot (seen from straight above: past the page, between
  // the boards' squares, as the reader draws it too: caseLook)
  const rr = Math.max(1.2, sc.H / 240);
  sc.heads.forEach((m, k) => {
    const ha = m.geometry.attributes.position, { NR } = m.geometry.userData, n_ = m.geometry.userData.NS, dn = rr * .85, y0 = k ? -sc.H - dn : dn;
    for (let i = 0; i <= n_; i++) {
      const [x, z, nx, nz] = sp.along(.04 + .92 * i / n_);
      for (let r_ = 0; r_ <= NR; r_++) {
        const a = r_ / NR * Math.PI * 2, o = rr + .3 + Math.cos(a) * rr;
        ha.setXYZ(r_ * (n_ + 1) + i, x + nx * o, y0 + Math.sin(a) * rr, z + nz * o);
      }
    }
    ha.needsUpdate = true; m.geometry.computeVertexNormals();
  });
}
// where the book is: moved by (dx, dy, dz) off its place, turned rz about the table's normal and
// tipped rx (its foot raised, as it is held carrying it), both about the middle of the book
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4();
function setPlace(sc, { dx = 0, dy = 0, dz = 0, rz = 0, rx = 0 } = {}) {
  sc.place = { dx, dy, dz, rz, rx };
  const cy = -sc.H / 2;
  _m.makeTranslation(sc.g.X + dx, -(sc.g.Y + dy), dz).multiply(_r.makeTranslation(0, cy, 0))
    .multiply(_r.makeRotationZ(rz * Math.PI / 180)).multiply(_r.makeRotationX(rx * Math.PI / 180))
    .multiply(_r.makeTranslation(0, -cy, 0));
  _m.decompose(sc.root.position, sc.root.quaternion, sc.root.scale);
}
// a board past upright, let go of: it falls of its own weight about its hinge, θ'' = (3g / 2L) sin θ
// from upright (L its width, 150 mm: faster and faster), until the air it has to push out from under
// it, thinner and thinner, takes up its speed, and it comes down softly. Worked out once: its angle
// from upright every 2 ms
const FALL = (() => {
  const a = 3 * 9810 / (2 * 150), dt = .0005, th = [];
  let x = .04 * Math.PI, w = 0, i = 0;
  while (Math.PI / 2 - x > .006 && i < 3000) {
    const gap = Math.PI / 2 - x;
    w = Math.max(0, w + (a * Math.sin(x) - .02 * w * w / (gap * gap)) * dt);
    x += Math.min(w * dt, gap * .5);
    if (i++ % 4 === 0) th.push(x);
  }
  return { th, ms: i * dt * 1000 };
})();
// a board turned over (f: 0 where it starts, 1 where it lies; t: of D ms): lifted by the hand until
// it is a little past upright, let go of, and landing with the least rebound
function fall(t, D) {
  const T = t * D, lift = D - FALL.ms - 150;
  if (T < lift) return .54 * inout(Math.max(0, T) / lift);
  const s = T - lift;
  if (s < FALL.ms) return .5 + FALL.th[Math.min(FALL.th.length - 1, Math.floor(s / 2))] / Math.PI;
  const r = Math.min(1, (s - FALL.ms) / 90), end = .5 + FALL.th[FALL.th.length - 1] / Math.PI;
  return end + (1 - end) * r - .006 * Math.sin(Math.PI * r);
}

// ------------------------------------------------------------------ playing it
const cam = { zoom: 1, k: 1, u: 0, p: 0 };           // (u: lifted from the desk to the study, shelf.js;
                                                     // p: glancing from the book to those beside it)
const TILT = 28 * Math.PI / 180;                     // risen off the table, it looks at the book as you
                                                     // sit at it: tilted, the far side further off
const _v = new THREE.Matrix4(), _t = new THREE.Matrix4();
let cur = null, mounted = false, tableMesh = null;
let waiting = false, rushed = false;               // (a book to be put away awaiting its pictures; hurried)
function frame() {
  if (!R) return;
  if (scene) scene.root.updateMatrixWorld(true);
  const now = performance.now(), u = cam.u, study = !!shelf?.grp.parent;
  // (the study at its hour as the camera lifts to it; over the book, as the reader has it)
  const ph = phase(now), lampOn = window.Lamp?.on?.();
  if (study && u > 1e-3) crystalViews(ph, lampOn, now);
  studyLights(u, ph, lampOn, now);
  if (scene) { castShadow(scene); scene.cast.visible = LU.lampS.value.w < .5; }   // (its own, worked out by the lamp)
  ensureLamp();
  const view = pose();
  project(R.cam, view.zoom, cam.k, view.eye, view.D);
  closer();
  R.cam.matrixWorldInverse.copy(_v);
  // (where the eye is: the point the projection's rays meet at; square over the book, none)
  LU.camPos.value.set(view.eye[0], -view.eye[1], view.zoom * view.D).applyMatrix4(_t.copy(_v).invert());
  LU.camOrtho.value = cam.k;
  if (tableMesh) {                                    // (a desk in a room now: what is nearer than it in front)
    const m = tableMesh.material, deep = study && u > 1e-3;
    if (m.depthTest !== deep) m.depthTest = m.depthWrite = deep;
  }
  R.vig.visible = cam.u > 1e-3;
  R.vig.material.uniforms.k.value = smooth(0, 1, cam.u);
  R.gl.getDrawingBufferSize(R.vig.material.uniforms.view.value);
  if (study && u > 1e-3) shelf.crystals.caustics(R.gl);
  R.gl.render(R.scene, R.cam);
  if (study) shelf.crystals.glare(R.gl, R.cam, smooth(.8, 1, u));   // (their flashes, spread by the eye)
  if (PROBE) probe();
}
// the room's light for a frame at u of the way up to the study, at the hour ph
function studyLights(u, ph, lampOn, now) {
  const study = !!shelf?.grp.parent;
  LU.studyTint.value.set(...roomLight(ph)).multiplyScalar(u).addScalar(1 - u);
  LU.envSky.value.set(...windowLight(ph)).multiplyScalar(u);
  // (the eye taking to the room's dimness: more at night, most under the lamp)
  LU.expo.value = 1 + u * (lampOn ? along(ph, .8, .62, .34) : along(ph, .5, .36, .2));
  LU.caseU.value = u;
  if (study) { shelf.showCase(u > 1e-3); if (u > 1e-3) shelf.hours(ph, now / 1000); }
  LU.shelfFold.value.set(...(study ? shelf.fold() : [0, 0]));
  lampUniforms(scene);
  if (lampOn && u > 0) {                              // (by day the window fills the room, lamp or no)
    LU.roomTint.value.multiply(LU.studyTint.value);
    const k = LU.lampK.value;
    k.w += (Math.max(k.w, .8) - k.w) * u * along(ph, 0, .3, 1);
  }
}
// what the crystals (crystal.js) see about them, taken again when the room has changed: as the study
// has it, looked at from where each stands
function crystalViews(ph, lampOn, now) {
  const todo = shelf.crystals.pending(ph);
  if (!todo) return;
  ensureLamp();
  studyLights(1, ph, lampOn, now);
  const m = tableMesh?.material, was = m && [m.depthTest, m.depthWrite], vig = R.vig.visible;
  if (m) m.depthTest = m.depthWrite = true;
  R.vig.visible = false;
  LU.camOrtho.value = 0; LU.camK.value = 0;
  shelf.crystals.capture(R.gl, R.scene, todo, LU.camPos.value);
  if (m) [m.depthTest, m.depthWrite] = was;
  R.vig.visible = vig;
}
// where the camera is: over the desk (about the middle of the book on the table: where it is, it
// stays; risen, tilted, and moved over a little, the table to the left of it in sight, where the
// lamp stands), or lifted from there to look about the study (cam.u): the eye carried, turned and
// its lens changed, from the one to the other, the horizon level all the way
const _h = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qx = new THREE.Quaternion(), X_AXIS = new THREE.Vector3(1, 0, 0);
// the turn of a level look heading h (0 at the window, a quarter turn right to the cases)
const level = (h) => _h.set(Math.cos(h), -Math.sin(h), 0, 0, 0, 0, 1, 0, -Math.sin(h), -Math.cos(h), 0, 0, 0, 0, 0, 1);
function pose() {
  const up = clamp01((cam.zoom - 1) / (ZOOM - 1));
  const th = -TILT * up * (1 - cam.k * .6);
  // (as far as the room right of the book allows, in a narrow window)
  const px = Math.min(innerHeight * .2, innerWidth * .15) * up * (1 - cam.k), py = innerHeight * .08 * up * (1 - cam.k);
  // (the window's middle: one pivot whatever book is on the table, so that nothing about it jumps as
  // one is put down and the next taken up)
  const cx = innerWidth / 2, cy = -innerHeight / 2, D = innerHeight * 2.6;
  const zoom = cam.zoom, eye = [EYE.x, EYE.y], piv = [cx, cy, 0];
  let at = [cx + px, cy - py];
  if (cam.p > 0 && shelf?.grp.parent) {                // (toward those on the desk beside it)
    const sx = EYE.x + (shelf.midX - EYE.x + px) / zoom;
    const gx = Math.max(-innerWidth * .1, Math.min(innerWidth * .26, (sx - innerWidth * .56) * .75));
    at = [at[0] - cam.p * gx * zoom, at[1] - cam.p * innerHeight * .16 * zoom];
  }
  const st = cam.u > 0 && shelf?.grp.parent ? shelf.camera() : null;
  if (!st) {
    _v.makeTranslation(at[0], at[1], 0).multiply(_t.makeRotationX(th)).multiply(_t.makeTranslation(-piv[0], -piv[1], -piv[2]));
    return { zoom, eye, D };
  }
  const u = cam.u, mix = (a, b) => a + (b - a) * u;
  // (as one sits at the desk: where the eye is, looking down so far)
  const E0 = new THREE.Vector3(eye[0] - at[0], -eye[1] - at[1], zoom * D).applyQuaternion(_qx.setFromAxisAngle(X_AXIS, -th)).add(new THREE.Vector3(...piv));
  const down = mix(Math.PI / 2 + th, 0);                // (how far below level it looks)
  _q.setFromAxisAngle(X_AXIS, down).multiply(_qx.setFromRotationMatrix(level(st.h * u)));
  const E = E0.lerp(st.eye, u), c = [mix(eye[0], st.c[0]), mix(eye[1], st.c[1])];
  const f = Math.exp(mix(Math.log(D), Math.log(st.f))), z = Math.exp(mix(Math.log(zoom), 0));
  _v.makeTranslation(c[0], -c[1], z * f).multiply(_t.makeRotationFromQuaternion(_q)).multiply(_t.makeTranslation(-E.x, -E.y, -E.z));
  return { zoom: z, eye: c, D: f };
}
function tween(ms, f, run) {
  return new Promise((res) => {
    const slow = window.__bkSlow || +localStorage.getItem('bkSlow') || 1;
    // (timed from its first frame drawn, not from when it was asked for; and a frame late (the GPU
    // taking in a new book's pictures) moves it on by two frames at most, not by all the time lost:
    // the book carried on smoothly after a hitch, never across the table at a jump)
    // (hurried, three times as fast: another book has been asked for)
    let el = null, last = 0;
    const tick = (now) => {
      if (cur !== run) return res();
      el = el === null ? 0 : el + Math.min(now - last, 34) * (rushed ? 3 : 1);
      last = now;
      const t = run.skip ? 1 : clamp01(el / (ms * slow));
      if (shelf?.grp.parent) shelf.step(now);
      f(t, now); frame();
      if (t < 1) requestAnimationFrame(tick); else res();
    };
    requestAnimationFrame(tick);
  });
}
const wait = (ms, run) => tween(ms, () => {}, run);
// the desk lamp on the table (desklamp.js), made anew when it or the table moves
function ensureLamp() {
  const L = window.Lamp;
  if (!L || !R) return;
  const rig = L.rig(), zt = scene ? scene.zt : TABLE_Z, key = `${rig.key}|${zt.toFixed(1)}`;
  if (R.lamp?.key !== key) {
    if (R.lamp) { R.scene.remove(R.lamp.grp); R.lamp.dispose(); }
    R.lamp = Object.assign(deskLamp(LU, rig, L.shade(), zt), { key });
    R.scene.add(R.lamp.grp);
  }
  R.lamp.glow.visible = LU.lampS.value.w > .5;
}
document.addEventListener('lampchange', () => { if (mounted && R) frame(); });
// the desk's walnut, grown once
let deskTex = null;
function deskWood() {
  if (!deskTex) { deskTex = texOf(woodCanvas(1024, 256, [76, 49, 33], 61, { figure: 0.75, rings: 26 }), { repeat: true }); deskTex.keep = true; deskTex.anisotropy = 8; }
  return deskTex;
}
async function makeTable() {
  if (tableMesh) return tableMesh;
  const tiles = await tableTiles();
  const mat = tiles ? new THREE.ShaderMaterial({
    uniforms: { t0: { value: tiles[0].tex }, t1: { value: tiles[1].tex }, t2: { value: tiles[2].tex },
      s0: { value: tiles[0].size }, s1: { value: tiles[1].size }, s2: { value: tiles[2].size },
      vp: { value: new THREE.Vector2(innerWidth, innerHeight) }, opacity: { value: 1 },
      deskWood: { value: deskWood() }, inset: { value: new THREE.Vector4() }, unit: { value: 1 }, keyL: { value: SHELF_LIGHT() }, ...LU },
    vertexShader: TABLE_VS, fragmentShader: tableFS(), depthWrite: false, depthTest: false,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4,
  }) : new THREE.MeshBasicMaterial({ color: 0x241216, depthWrite: false, depthTest: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 });
  for (const t of tiles || []) t.tex.keep = true;
  // (far wider than the window: the camera rises off it; z 0: where the reader's window is)
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  m.frustumCulled = false; m.renderOrder = -10;
  tableMesh = m;
  return m;
}
function fitTable() {
  const Wv = innerWidth, Hv = innerHeight, zt = scene ? scene.zt : TABLE_Z;
  if (shelf?.grp.parent) {                           // (the desk's top, as the study has it: chamber.js)
    const S_ = worldMm(), d = ROOM.desk;
    tableMesh.scale.set((d.x1 - d.x0) * S_, (d.y1 - d.y0) * S_, 1);
    tableMesh.position.set(Wv / 2 + (d.x0 + d.x1) / 2 * S_, -Hv / 2 + (d.y0 + d.y1) / 2 * S_, zt);
  } else {
    tableMesh.scale.set(Wv * 4, Hv * 4, 1);
    tableMesh.position.set(Wv / 2, -Hv / 2, zt);
  }
  const u = tableMesh.material.uniforms;
  if (!u) return;
  u.vp.value.set(Wv, Hv);
  // (the velvet let into the desk: the window with room about it, more to the right where the desk's
  // books lie; the lamp on the wood to its left)
  u.inset.value.set(-.13 * Hv, -.9 * Hv, Wv + .75 * Hv, 1.3 * Hv);
  u.unit.value = Hv / 950;
}
// The scene in front of the reader: shown over it, the same to the pixel where it is still; at
// once, or eased in over what it covers
async function mount(run, fade = 140, keep = false) {
  if (!renderer()) return false;
  const m = await makeTable();
  sizeTo();
  if (!m.parent) R.scene.add(m);
  fitTable();
  // the table, made again in a shader, is put at the plane of the window under orthography: where
  // it is drawn, it is where the window's background is
  if (!mounted) {
    if (!keep) { cam.zoom = 1; cam.k = 1; cam.u = 0; }
    frame();
    R.c.style.transition = 'none'; R.c.style.opacity = '0';
    document.body.append(R.c);
    R.c.onclick = (e) => { e.stopPropagation(); if (cur) cur.skip = true; };
    mounted = true;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    R.c.style.transition = `opacity ${fade}ms linear`; R.c.style.opacity = '1';
    await new Promise((r) => setTimeout(r, fade + 20));
  }
  return true;
}
async function unmount(fade = 220) {
  if (!mounted) return;
  R.c.style.transition = `opacity ${fade}ms linear`; R.c.style.opacity = '0';
  await new Promise((r) => setTimeout(r, fade + 30));
  if (R.c.style.opacity === '0') { R.c.remove(); mounted = false; }
}
const hide = (on) => document.body.classList.toggle('bk-hide', on);
let scene = null;

function ok() { return !FACE && !reduce() && isBook() && S.units[S.ui]?.length === 1 && !!window.WebGL2RenderingContext; }
const SIDES = ['verso', 'recto', 'vbase', 'rbase'];
const have = (f) => SIDES.every((s) => f?.[s]);
// the pictures fit the spread as laid out here
function fits(g, f) {
  const dpr = devicePixelRatio || 1, near = (a, b) => Math.abs(a - b) <= 2.5;
  return have(f) && g.vb && g.rb && near(f.recto.width, g.W * dpr) && near(f.verso.width, g.W * dpr)
    && near(f.vbase.width, g.vb.w * dpr) && near(f.rbase.width, g.rb.w * dpr);
}

// the book now open in front of you, put away: the camera up off it, the bookmark put back in,
// shut, and laid on the others on the desk (plan, desk.js; those that then have no room carried back
// to the case); where the desk keeps none, back to its place on the case; where neither is to be had,
// taken off the table. next: the one to be taken then. What it returns tells open() where that one
// is: 'pile' (among those on the desk), 'shelf' (the camera gone up to the case for it), true (the
// table left for it), false (nothing done)
async function close(next, plan, stale) {
  // (the camera on its way to the case or back, the book on the table: the move ended first)
  if (cur?.shelf && scene && mounted) { cur.skip = true; for (let i = 0; i < 90 && cur?.shelf; i++) await new Promise((r) => requestAnimationFrame(r)); }
  // (a book being brought that is not on the table yet, its pictures still awaited: not brought.
  // The table stays as it is, empty, for the next one)
  if (cur && !scene) { const was = cur; cur = null; return was.shelf && shelf?.grp.parent ? 'shelf' : mounted; }
  const fromShelf = browsing;
  if (browsing) stopBrowsing(true);
  if (fromShelf && !scene) return 'shelf';
  if (!fromShelf && (!ok() || !S.book)) return false;
  const g = fromShelf ? null : spread(); if (!fromShelf && !g) return false;
  const p = S.units[S.ui][0];
  // (waited for as long as they take: the book is put away as a book, not faded off. Given up only
  // when the server's Chrome does not answer at all)
  const sh = ensureShelf(true, plan?.before || null).catch((e) => { console.warn('shelf', e); return null; });
  waiting = true;
  const hint = setTimeout(() => document.body.classList.add('bk-wait'), 350);   // (the plate glints while waiting)
  let pics = null, shelves = null;
  try {
    pics = fromShelf ? null : await Faces.need(p, 30000, SIDES, undefined, () => !stale?.());
    shelves = await sh;
  } finally { waiting = false; clearTimeout(hint); document.body.classList.remove('bk-wait'); }
  if (!fromShelf && stale?.()) return 'stale';     // (another asked for before this one was put away)
  const run = cur = { skip: false };
  if (!fromShelf && !fits(g, pics)) {
    // without its pictures it is not made: the open book fades off the table (the table over it)
    dispose(scene); scene = null;
    const ok_ = await mount(run, 320);
    if (ok_) hide(true);
    if (cur === run) cur = null;
    return ok_;
  }
  holdModel(6);
  if (!renderer()) return false;
  const bookId = S.book.id;
  let sc = scene;
  if (!fromShelf) {
    dispose(scene);
    EYE.x = g.X; EYE.y = innerHeight * .6;
    sc = scene = build(g, pics, S.book, p);
  }
  const L = light();
  const it = shelves?.byId.get(bookId), nx = next ? shelves?.byId.get(next) : null;
  const toDesk = !!(it && plan?.put);                                  // laid on those on the desk
  const fromDesk = !!(nx && plan?.fromPile && nx.desk);                // the next from among them
  const fromCase = !!(nx && !fromDesk && nx.type === 'book' && nx.e.done > 0);   // or from the case
  const away = fromDesk ? 'pile' : fromCase ? 'shelf' : true;
  if (!fromShelf) {
    setPlace(sc); setPhi(sc, 0, L); markMove(sc, 1);                  // (as the reader lays it)
    cam.zoom = 1; cam.k = 1; cam.u = 0; cam.p = 0;
    if (!(await mount(run))) { dispose(scene); scene = null; return false; }
    frame();
    // over the reader's pages, the same: they go from under it
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    hide(true);
    if (shelves) { attachShelf(); present(bookId); }
    stg(run, 'c-rise');
    await tween(900, (t) => { const e = inout(t); cam.zoom = 1 + (ZOOM - 1) * e; cam.k = 1 - smooth(0, .55, t); }, run);
  } else {
    // down from the study to the book lying open on the desk
    present(bookId);
    stg(run, 's-down');
    await tween(950, (t) => { cam.u = 1 - inout(t); }, run);
  }
  cam.zoom = ZOOM; cam.k = 0; cam.u = 0;
  // the bookmark taken up from beside it and put back in, then the book shut on it
  stg(run, 'c-mark');
  await tween(1350, (t) => markMove(sc, 1 - t), run);
  stg(run, 'c-shut');
  await tween(1100, (t) => setPhi(sc, Math.PI * fall(t, 1100), L), run);
  if (toDesk) {
    attachShelf();
    await putDown(sc, plan, run, fromCase);
    if (cur === run) cur = null;
    return away;
  }
  if (it && (fromCase || fromShelf)) {
    // back to its place on the case, the camera going up with it
    stg(run, 's-put');
    attachShelf();
    shelf.hide(bookId);
    shelf.show(shelf.byId.get(bookId), true);          // (its case in the middle: the camera down, unseen)
    const way = flight(sc, shelf.byId.get(bookId));
    await tween(1750, (t) => { way.at(inout(clamp01(t / .96))); cam.u = inout(clamp01((t - .06) / .78)); }, run);
    way.at(1); cam.u = 1; frame();
    if (cur !== run) return 'shelf';
    shelved = sc; scene = null;                       // (it stands in its place)
    cur = null;
    return 'shelf';
  }
  const dy = innerHeight * ZOOM - sc.g.Y + 80;
  stg(run, 'c-carry');
  await tween(700, (t) => { const e = inout(t); setPlace(sc, { dx: innerWidth * .04 * e, dy: dy * e, dz: 60 * smooth(0, .35, t), rz: -3 * e, rx: -7 * smooth(0, .4, t) }); }, run);
  dispose(scene); scene = null;
  if (!fromDesk) detachShelf();
  frame();
  stg(run, 'c-gone');
  if (cur === run) cur = null;                      // (the table stays, for the next book)
  return fromDesk ? 'pile' : true;
}

// the way of a shut book between lying before the reader (u 0) and a place on the desk beside it
// (u 1: to, a pose as slotPose's): lifted clear, carried across and turned, laid down
function deskFlight(sc, to) {
  setPlace(sc);
  const c0 = to.mid.clone().applyMatrix4(new THREE.Matrix4().compose(sc.root.position, sc.root.quaternion, sc.root.scale));
  const rise = Math.max(.3 * sc.H, to.c.z - c0.z + .24 * sc.H);
  const path = new THREE.CubicBezierCurve3(c0, c0.clone().add(new THREE.Vector3(0, 0, rise)), to.c.clone().add(new THREE.Vector3(0, 0, rise * .85)), to.c);
  const q0 = new THREE.Quaternion(), L = light();
  return {
    at(u) {
      const k = clamp01(u), w = smooth(.06, .9, k);
      setPose(sc, to.mid, path.getPoint(k), q0.clone().slerp(to.q, w), 1 + (to.s - 1) * w);
      setPhi(sc, Math.PI, L);
    },
  };
}
// the shut book before the reader (sc) laid on those on the desk, the camera glancing there; those
// that then have no room (plan.over) carried back to their places on the case; up: the next one to
// come from the case, the camera going up there after them
async function putDown(sc, plan, run, up) {
  const it = shelf.byId.get(sc.book.id);
  // (as the desk will be, with it on top: those then to go back still there)
  const mine = plan.after.find((b) => b.id === plan.prev) || { id: plan.prev, s: 0 };
  const lay = [mine, ...plan.before.filter((b) => b.id !== plan.prev)];
  const spot = shelf.deskLayout(lay).at.get(it.e.id);
  const way = deskFlight(sc, slotPose(sc, it, 0, spot.base));
  stg(run, 'p-put');
  await tween(1150, (t) => { way.at(inout(clamp01(t / .95))); cam.p = smooth(0, .55, t); }, run);
  way.at(1);
  sc.shadow.visible = sc.cast.visible = false;
  scene = null;
  shelf.setDesk(lay, { keep: plan.fromPile ? plan.next : null });
  shelf.standIn(it, { drop: () => dispose(sc) });          // (lying there: this one, till it must move)
  frame();
  if (cur !== run) { cam.u = up ? 1 : cam.u; cam.p = 0; return; }
  const back = plan.over.length > 0;
  if (up) { const nx = shelf.byId.get(plan.next); if (nx) shelf.show(nx, true); }   // (the camera down: unseen)
  if (back) shelf.setDesk(plan.after, { animate: true, fall: true, keep: plan.fromPile ? plan.next : null });
  if (up) {
    stg(run, 'p-up');
    await tween(back ? 1500 : 950, (t) => { cam.u = inout(clamp01(t / .92)); cam.p = 1 - smooth(0, .45, t); }, run);
    cam.u = 1;
  } else if (plan.fromPile && !back) {
    return;                                            // (the camera stays with them: the next from among them)
  } else {
    stg(run, 'p-rest');
    await tween(back ? 1100 : 380, (t) => { cam.p = 1 - smooth(.2, 1, t); }, run);
  }
  cam.p = 0; frame();
}

// the book now set in the reader (openUnit done, hidden: bk-hide): taken up and laid on the table,
// opened at its bookmark, the bookmark laid aside, the camera down onto it until it is the reader's.
// from 'shelf': taken from its place on the bookcase
async function open(from) {
  if (from === 'shelf') {
    if (ok() && spread() && shelf?.grp.parent && mounted && shelf.byId.get(S.book?.id)) { await openFromShelf(); return; }
    await closeShelfNow(true);
  }
  if (from === 'pile') {
    if (ok() && spread() && shelf?.grp.parent && mounted && shelf.byId.get(S.book?.id)?.desk) { await openFromDesk(); return; }
    await closeShelfNow(true);
  }
  if (!ok()) { await done(); return; }
  const g = spread(); if (!g) { await done(); return; }
  const p = S.units[S.ui][0];
  const run = cur = { skip: false };
  holdModel(8);
  // (everything ready before the book is brought: its pictures, decoded and on the card; it does
  // not come blank and get its pages after)
  const pics = Faces.need(p, 90000, SIDES, undefined, () => cur === run);
  // (and the desk beside it, with the books on it, there before the camera comes to look)
  const desk = ensureShelf(true, window.Desk.list()).catch((e) => { console.warn('shelf', e); return null; });
  await Promise.race([desk, new Promise((r) => setTimeout(r, 1200))]);
  if (cur !== run) return;
  stg(run, 'mount');
  if (!(await mount(run))) { await done(); return; }
  if (shelf) { attachShelf(); present(S.book.id); frame(); }
  stg(run, 'pics');
  EYE.x = g.X; EYE.y = innerHeight * .6;
  cam.u = 0; cam.p = 0;
  // the camera off the table (when it is not already: the book put away a moment ago)
  const rise = cam.zoom < ZOOM - .01 ? tween(700, (t) => { const e = inout(t); cam.zoom = 1 + (ZOOM - 1) * e; cam.k = 1 - smooth(0, .55, t); }, run) : null;
  // the pictures of this spread, waited for as long as they take (the table empty meanwhile): the
  // book is brought only when it can be opened, never faded in in its place
  const got = await pics;
  stg(run, 'rise');
  await rise;
  stg(run, 'build');
  if (cur !== run) return;
  if (!fits(g, got)) {
    // (the server's Chrome not answering at all: the reader's pages faded in over the table)
    hide(false);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await unmount(450);
    if (!mounted) { dispose(scene); scene = null; cam.zoom = 1; cam.k = 1; }
    if (cur === run) cur = null;
    return;
  }
  holdModel(10);                                     // (again: the wait may have outlasted the first)
  const sc = sceneFor(g, got, p);
  const L = light();
  setPhi(sc, Math.PI, L); markMove(sc, 0);
  const dy = innerHeight * ZOOM - g.Y + 80;
  setPlace(sc, { dx: innerWidth * .04, dy, rz: 4 });
  stg(run, 'carry');
  // (carried in held up off the table, its foot tipped up; set down flat)
  await tween(950, (t) => {
    const e = outC(t), down = smooth(.55, .92, t);
    setPlace(sc, { dx: innerWidth * .04 * (1 - e), dy: dy * (1 - e), dz: 60 * (1 - down),
      rz: 4 * (1 - e), rx: -7 * (1 - smooth(.35, .9, t)) });
  }, run);
  await laid(sc, run, L);
}
// the scene made for a spread, everything of it on the card before it is shown
function sceneFor(g, pics, p) {
  dispose(scene); scene = null;
  const sc = scene = build(g, pics, S.book, p);
  fitTable();
  sc.root.traverse((m) => { for (const mt of [].concat(m.material || [])) { const t = mt.uniforms?.map?.value || mt.map; if (t) R.gl.initTexture(t); } });
  R.gl.compile(R.scene, R.cam);
  return sc;
}
// the same, while a book is held in the air: its pictures put on the card a few a frame (all at
// once, a tenth of a second and more with nothing moving), left unseen for the caller to place
async function sceneSoon(g, pics, p, run) {
  const sc = build(g, pics, S.book, p);
  sc.root.visible = sc.shadow.visible = false;
  const texs = [];
  sc.root.traverse((m) => { for (const mt of [].concat(m.material || [])) { const t = mt.uniforms?.map?.value || mt.map; if (t) texs.push(t); } });
  let t0 = performance.now();
  for (const t of texs) {
    R.gl.initTexture(t);
    if (performance.now() - t0 > 7) { await new Promise((r) => requestAnimationFrame(r)); t0 = performance.now(); if (cur !== run) { dispose(sc); return null; } }
  }
  if (R.gl.compileAsync) await R.gl.compileAsync(R.scene, R.cam).catch(() => {});
  else R.gl.compile(R.scene, R.cam);
  if (cur !== run) { dispose(sc); return null; }
  return sc;
}
// (the scene made soon put in its place, seen)
function sceneIn(sc) {
  dispose(scene); scene = sc;
  sc.root.visible = sc.shadow.visible = true;
  fitTable();
  return sc;
}
// the pictures of a spread and the scene made of them, as one wait
const readied = (pics, g, p, run) => pics.then(async (got) => ({ got, sc: cur === run && fits(g, got) ? await sceneSoon(g, got, p, run) : null }));
// a shut book just laid on the desk: opened, the bookmark laid aside, the camera down onto it, handed
// over to the reader
async function laid(sc, run, L) {
  setPlace(sc);
  await wait(120, run);
  stg(run, 'cover');
  await tween(1400, (t) => setPhi(sc, Math.PI * (1 - fall(t, 1400)), L), run);
  setPhi(sc, 0, L);
  await wait(100, run);
  // the bookmark taken out and laid beside it
  stg(run, 'mark');
  await tween(1450, (t) => markMove(sc, t), run);
  sc.inside = false; markMove(sc, 1);
  stg(run, 'zoom');
  // the camera down onto it (the leaves by the gutter as they lie, the stacks' slopes there from
  // its opening: nothing pressed, nothing straightened; the reader shows them so too)
  await tween(1100, (t) => { const e = inout(t); cam.zoom = ZOOM + (1 - ZOOM) * e; cam.k = smooth(.45, 1, t); }, run);
  cam.zoom = 1; cam.k = 1; frame();
  if (cur !== run) return;
  shoot(sc);
  stg(run, 'handoff');
  await done();
}
// the reader's pages shown under the scene, drawn; then the scene gone from over them
async function done() {
  hide(false);
  const ready = [];
  for (const im of document.querySelectorAll('#pagebox img, #trans img')) ready.push(im.decode().catch(() => {}));
  for (const fr of document.querySelectorAll('#pagebox iframe, #trans iframe')) {
    const w = fr.contentWindow;
    if (w) ready.push(new Promise((res) => w.requestAnimationFrame(() => w.requestAnimationFrame(res))));
  }
  await Promise.race([Promise.all(ready), new Promise((r) => setTimeout(r, 800))]);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  // (for tests: the scene's last picture held a moment, for a recording to have it; frames the
  // recorder could not keep up with made the last one it had an earlier one)
  if (PROBE) { await new Promise((r) => setTimeout(r, 150)); frame(); await new Promise((r) => setTimeout(r, 150)); }
  probeEv('unmount');
  await unmount(220);
  probeEv('gone');
  if (!mounted) { dispose(scene); scene = null; detachShelf(); cam.u = 0; }
  document.body.classList.remove('shelf-going');
  cur = null;
}

// ------------------------------------------------------------------ the bookcase (shelf.js)
// Behind the desk, on the wall above the lamp: the camera lifts from the desk to look square at it
// (cam.u), a book is drawn out of it and brought down to the desk, and put back. While it is looked
// at (browsing), nothing moves but what the pointer or the keys move, and it is drawn only then.
let shelf = null, shelfMade = '', browsing = false, shelved = null, raf = 0, poll = 0;
const worldMm = () => innerHeight * .88 / 240;       // world px to a mm of the case and its books
// how tall a page is on the window as the reader sets it (the case's books tooled as the desk's are)
const pageH = () => (isBook() && spread()?.H) || innerHeight * .95;
async function ensureShelf(slide = true, deskList = null) {
  let lib = null;
  try { lib = await library(); } catch (e) { console.warn('shelf: library', e); }
  if (!lib) return shelf;                             // (the one made before, if any)
  const es = entries(lib);
  if (!es.length) return null;
  await F.ready.catch(() => {});
  await document.fonts.ready;
  await Promise.all([viewReady, galleryReady]);       // (the photograph out of the window, the paintings)
  const positions = { ...(F.state?.progress || {}) };
  // (made again when the library, the window or the lamp's place changes; where reading stopped only
  // moves a card)
  const key = [signature(es), innerWidth, innerHeight, devicePixelRatio, es.filter((e) => positions[e.id]).map((e) => e.id).join(),
    window.Lamp?.vals().lampS.slice(0, 3).map(Math.round).join()].join('#');   // (the lamp's height: its shadows)
  if (shelf && shelfMade === key) { shelf.positions(positions); if (deskList) shelf.setDesk(deskList); return shelf; }
  if (!renderer()) return null;
  const next = makeShelf({ litMat, texOf, canvas, grain, gold, leatherOf, ribbonHue, hash, rng, spineArt, cover, backCover, pageH: pageH(),
    edgeTex, solidTex, leafEdgeTex, markPath, markTex, BANDS, BANDW, S: worldMm(), tableZ: TABLE_Z, positions, desk: window.Desk, LU,
    focus: S.book?.id, prime: primeSome }, es, { Wv: innerWidth, Hv: innerHeight });
  if (deskList) next.setDesk(deskList);
  const old = shelf;
  if (old?.grp.parent) {                              // (looked at as it changes: the books slide to their new places)
    R.scene.remove(old.grp);
    if (slide) next.from(old);
    else {
      const lead = next.byKey.get(old.lead());
      if (lead) next.slideTo(lead.bay, true);
      next.go(old.view(), true);
    }
    shelf = next; attachShelf();
  } else shelf = next;
  old?.dispose();
  shelfMade = key;
  return shelf;
}
// the book on the table in front of the reader gone from the study (its place on the case, and on the
// desk, left empty); every other there
function present(id) {
  if (!shelf) return;
  for (const it of shelf.items) if (it.gone && !it.stand && it.e.id !== id) shelf.hide(it.e.id, false);
  if (id) shelf.hide(id);
}
// (the books of a case just made, put on the card before it is come to)
const upload = (g) => g.traverse((m) => { for (const mt of [].concat(m.material || [])) for (const u of Object.values(mt.uniforms || {})) if (u.value?.isTexture) R.gl.initTexture(u.value); });
function primeSome(groups) {
  if (R) for (const g of groups) upload(g);
}
// (all of it uploaded before it is first seen moving; and the room as the crystals see it taken now,
// while nothing moves yet, with what they cast: a tenth of a second not to be had as the camera lifts)
function primeShelf() {
  shelf.showCase(true);
  upload(shelf.grp);
  R.gl.compile(R.scene, R.cam);
  const now = performance.now();
  crystalViews(phase(now), window.Lamp?.on?.(), now);
  shelf.crystals.caustics(R.gl);
}
function attachShelf() {
  if (!shelf || !R) return;
  const first = !shelf.grp.parent;
  if (first) R.scene.add(shelf.grp);
  const u = shelf.uniforms;
  LU.shelfInv.value.copy(u.inv);
  LU.shelfBox.value.set(...u.box);
  u.rows.slice(0, 16).forEach((r, i) => LU.shelfRows.value[i].set(...r));
  LU.shelfN.value = Math.min(16, u.rows.length);
  if (tableMesh) fitTable();
  if (first) primeShelf();
}
function detachShelf() {
  if (shelved) {                                       // (the one put back: the case's own book again)
    const id = shelved.book.id;
    dispose(shelved); shelved = null;
    shelf?.hide(id, false);
  }
  shelf?.unstandAll();                                 // (and those just laid on the desk)
  if (!shelf?.grp.parent) return;
  R.scene.remove(shelf.grp);
  LU.shelfN.value = 0;
  if (tableMesh) fitTable();
}

// A shut book's model (build) against a book on the case (shelf.js): where in the world it is, its
// middle, turned and sized as the case's book it stands for (drawn out of its place by out mm)
function slotPose(sc, it, out = 0, base = it.base) {
  const cs = sc.cs, bulge = .17 * (sc.right.Tz + sc.left.Tz + 2 * sc.B), k = it.m.H / (cs.Y1 - cs.Y0);
  // (the model's x from the spine, y up toward its head, z up off the desk -> the case's book's
  // thickness, depth into the shelf, height)
  const M = new THREE.Matrix4().set(0, 0, k, k * (sc.right.Tz + sc.B), k, 0, 0, k * bulge, 0, k, 0, k * cs.Y1, 0, 0, 0, 1);
  const W = base.clone().multiply(new THREE.Matrix4().makeTranslation(0, -out, 0)).multiply(M);
  const mid = new THREE.Vector3((cs.XO - bulge) / 2, -(cs.Y0 + cs.Y1) / 2, (sc.left.Tz - sc.right.Tz) / 2);
  const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sv = new THREE.Vector3();
  W.decompose(pos, q, sv);
  return { mid, c: mid.clone().applyMatrix4(W), q, s: sv.x };
}
function setPose(sc, mid, c, q, s) {
  sc.root.quaternion.copy(q); sc.root.scale.setScalar(s);
  sc.root.position.copy(c).sub(mid.clone().multiplyScalar(s).applyQuaternion(q));
}
// The way between a shut book lying on the desk and its place on the case: lifted up off the desk
// clear of the lamp, carried across, and slid into its place straight from in front of it (u 0: on
// the desk, 1: in its place), turned upright and its light the case's on the way
function flight(sc, it) {
  const slot = slotPose(sc, it), drawn = slotPose(sc, it, it.m.D + 16);
  setPlace(sc);
  const c0 = slot.mid.clone().applyMatrix4(new THREE.Matrix4().compose(sc.root.position, sc.root.quaternion, sc.root.scale));
  const H = sc.H, path = new THREE.CurvePath();
  path.add(new THREE.CubicBezierCurve3(c0, c0.clone().add(new THREE.Vector3(0, -.05 * H, .95 * H)),
    drawn.c.clone().addScaledVector(shelf.out, .8 * H).add(new THREE.Vector3(0, 0, -.12 * H)), drawn.c));
  path.add(new THREE.LineCurve3(drawn.c, slot.c));
  const lens = path.getCurveLengths(), join = lens[0] / lens[1];
  const q0 = new THREE.Quaternion(), L0 = light(), L1 = shelf.light();
  return {
    join,
    at(u) {
      const w = smooth(.08, .9, Math.min(1, u / join));
      setPose(sc, slot.mid, path.getPointAt(clamp01(u)), q0.clone().slerp(slot.q, w), 1 + (slot.s - 1) * w);
      setPhi(sc, Math.PI, L0.clone().lerp(L1, w).normalize());
    },
  };
}

// the book now set in the reader taken from the case: drawn out of its place, brought down to the desk
// pictures awaited with a book held in the air: after a moment it is lifted a little and let down,
// until they are there (let down at the bottom of a lift: no jump)
async function floating(p, run, bob) {
  let got, done = false;
  const q = p.then((v) => { got = v; done = true; }, () => { done = true; });
  await Promise.race([q, new Promise((r) => setTimeout(r, 120))]);
  if (done) return got;
  await new Promise((res) => {
    let s = 0, last = null;
    const tick = (now) => {
      s += last === null ? 0 : Math.min(now - last, 34) / 1000; last = now;
      const w = Math.sin(s * 3.3);
      if (cur !== run || (done && Math.abs(w) < .12)) { bob(0); if (cur === run) frame(); return res(); }
      bob(1.7 * Math.abs(w)); frame();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await q;
  return got;
}
// the next book reached for while its pages are still being set (app.js): drawn out of its place on
// the case, or from among those on the desk; open() carries on from there
let reached = null;
function reach(id, from) {
  reached = null;
  if (!ok() || !mounted || !shelf?.grp.parent) return;
  const it = shelf.byId.get(id);
  if (!it || (from === 'shelf') === !!it.desk) return;
  const run = cur = { skip: false, shelf: from === 'shelf' };
  reached = { run, it, done: from === 'shelf' ? drawFromCase(it, run) : drawFromPile(it, run) };
}
const reachedFor = (it) => { const r = reached; reached = null; return r && r.it === it && cur === r.run ? r : null; };
// a book's case rolled along into the middle, where it can be taken from (at once, seen from the desk)
async function rollTo(it, run) {
  if (!shelf.show(it, cam.u < .02 || run.skip)) return;
  stg(run, 's-roll');
  for (let i = 0; i < 40 && cur === run && !shelf.settled(); i++) await tween(60, () => {}, run);
}
// out of its place on the case by its head, clear of the others
async function drawFromCase(it, run) {
  await rollTo(it, run);
  if (cur !== run) return;
  stg(run, 's-take');
  const out = it.m.D + 16, pulled = it.pull;
  shelf.release(it);
  await tween(620, (t) => { const e = inout(t); shelf.drawOut(it, pulled * (1 - e), out * e); }, run);
  if (cur !== run) return;
  shelf.drawOut(it, 0, out); frame();
}
async function openFromShelf() {
  const g = spread(), it = shelf.byId.get(S.book.id);
  const p = S.units[S.ui][0];
  const r = reachedFor(it);
  const run = r ? r.run : (cur = { skip: false, shelf: true });
  holdModel(10);
  const pics = Faces.need(p, 90000, SIDES, undefined, () => cur === run);
  await (r ? r.done : drawFromCase(it, run));
  const made = await floating(readied(pics, g, p, run), run, (h) => shelf?.bob(it, h));
  if (cur !== run) { if (made?.sc) dispose(made.sc); shelf?.drawOut(it, 0, 0); return; }   // (another asked for meanwhile: pushed back)
  if (!made?.sc) { cur = null; await closeShelfNow(true); await done(); return; }
  holdModel(10);
  const had = it.card;
  const sc = sceneIn(made.sc);
  sc.inside = !had;
  markMove(sc, 0);
  const way = flight(sc, it);
  way.at(way.join);
  shelf.hide(S.book.id);                              // (the same book, now this one)
  EYE.x = g.X; EYE.y = innerHeight * .6;
  cam.zoom = ZOOM; cam.k = 0; cam.u = 1; cam.p = 0;
  frame();
  // down to the desk, the camera coming down with it
  stg(run, 's-bring');
  await tween(1700, (t) => { way.at(way.join * (1 - inout(clamp01(t / .94)))); cam.u = 1 - inout(clamp01((t - .12) / .86)); }, run);
  way.at(0); cam.u = 0;
  if (cur !== run) return;
  shelf.drawOut(it, 0, 0);
  const L = light();
  setPhi(sc, Math.PI, L);
  run.shelf = false;
  await laid(sc, run, L);
}

// the book now set in the reader taken from among those on the desk: drawn out toward the reader
// from between them (those on it lifted a little while it goes, then let down), carried over to the
// middle and turned as it lies to be opened
async function openFromDesk() {
  const g = spread(), it = shelf.byId.get(S.book.id);
  const p = S.units[S.ui][0];
  const r = reachedFor(it);
  const run = r ? r.run : (cur = { skip: false });
  holdModel(10);
  const pics = Faces.need(p, 90000, SIDES, undefined, () => cur === run);
  await (r ? r.done : drawFromPile(it, run));
  const made = await floating(readied(pics, g, p, run), run, (h) => shelf?.bob(it, h));
  if (cur !== run) { if (made?.sc) dispose(made.sc); shelf?.slide(it, 0, 0); return; }
  if (!made?.sc) { cur = null; await closeShelfNow(true); await done(); return; }
  holdModel(10);
  const sc = sceneIn(made.sc);
  sc.inside = !it.card;
  markMove(sc, 0);
  // (from where it is: the case's model of it, now this one)
  const way = deskFlight(sc, slotPose(sc, it, 0, it.g.matrix.clone()));
  way.at(1);
  shelf.hide(S.book.id);
  shelf.slide(it, 0, 0);
  EYE.x = g.X; EYE.y = innerHeight * .6;
  frame();
  stg(run, 'p-bring');
  await tween(1100, (t) => { way.at(1 - inout(clamp01(t / .95))); cam.p = 1 - smooth(.15, .85, t); }, run);
  way.at(0); cam.p = 0;
  if (cur !== run) return;
  await laid(sc, run, light());
}
async function drawFromPile(it, run) {
  const above = shelf.items.filter((o) => o !== it && o.desk && o.desk.s === it.desk.s && o.desk.level > it.desk.level);
  above.forEach((o) => shelf.unstand(o));
  shelf.release(it);
  const rest = window.Desk.list().filter((b) => b.id !== S.book.id);
  const out = it.m.D + 12;
  let down = false;
  cam.zoom = ZOOM; cam.k = 0; cam.u = 0;
  const p0 = cam.p;
  stg(run, 'p-pull');
  await tween(880, (t) => {
    const lift = 3.2 * smooth(0, .14, t);
    if (!down) for (const o of above) shelf.slide(o, 0, lift);
    shelf.slide(it, out * inout(clamp01((t - .1) / .72)), lift);
    if (!down && t >= .7) { down = true; shelf.setDesk(rest, { animate: true, fall: true, keep: it.e.id }); }
    cam.p = p0 + (1 - p0) * smooth(0, .6, t);
  }, run);
}

// the case looked at, from reading: the book left open on the desk, the camera lifted from it to
// the case; or, where there is no open book to leave (not laid out as one, its pictures not to be
// had), the case faded in over the reader
async function openShelf() {
  if (cur || browsing) return false;
  const run = cur = { skip: false, shelf: true };
  cancelAnimationFrame(lookT); lookT = 0; look.z = 1; look.x = look.y = 0;
  const got = await ensureShelf(true, window.Desk.list()).catch((e) => { console.warn('shelf', e); return null; });
  if (cur !== run) return false;
  if (!got || !renderer()) { cur = null; return false; }
  got.go('desk', true);                               // (up from the book to the window before the desk)
  const g = ok() ? spread() : null, p = g ? S.units[S.ui][0] : 0;
  const pics = g ? await Faces.need(p, 12000, SIDES, undefined, () => cur === run) : null;
  if (cur !== run) return false;
  if (g && fits(g, pics)) {
    holdModel(6);
    EYE.x = g.X; EYE.y = innerHeight * .6;
    dispose(scene); scene = null;
    const sc = scene = build(g, pics, S.book, p);
    const L = light();
    setPlace(sc); setPhi(sc, 0, L); markMove(sc, 1);                  // (as the reader lays it)
    cam.zoom = 1; cam.k = 1; cam.u = 0; cam.p = 0;
    if (!(await mount(run))) { dispose(scene); scene = null; cur = null; return false; }
    attachShelf(); present(S.book.id);                               // (its place empty: it is on the desk)
    frame();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    hide(true);
    document.body.classList.add('shelf-going');       // (the toolbar slid away as the camera lifts)
    stg(run, 's-up');
    await tween(1750, (t) => {
      const r = inout(clamp01(t / .55));
      cam.zoom = 1 + (ZOOM - 1) * r; cam.k = 1 - smooth(0, .3, t); cam.u = inout(clamp01((t - .2) / .8));
    }, run);
  } else {
    dispose(scene); scene = null;
    cam.zoom = ZOOM; cam.k = 0; cam.u = 1; cam.p = 0;
    await makeTable();
    attachShelf(); present(null);
    document.body.classList.add('shelf-going');
    if (!(await mount(run, 420, true))) { detachShelf(); cur = null; document.body.classList.remove('shelf-going'); return false; }
    hide(true);
  }
  cam.zoom = ZOOM; cam.k = 0; cam.u = 1; frame();
  if (cur !== run) return false;
  cur = null;
  startBrowsing();
  return true;
}
// from the case back to reading: down to the open book on the desk and onto it, handed over to the
// reader (or faded off, where there was none)
async function leaveShelf() {
  if (!browsing) return;
  stopBrowsing();
  const run = cur = { skip: false, shelf: true };
  if (scene) {
    const sc = scene;
    stg(run, 's-back');
    await tween(1900, (t) => {
      cam.u = 1 - inout(clamp01(t / .62));
      const e = inout(clamp01((t - .42) / .58));
      cam.zoom = ZOOM + (1 - ZOOM) * e; cam.k = smooth(.62, 1, t);
    }, run);
    cam.u = 0; cam.zoom = 1; cam.k = 1; frame();
    if (cur !== run) return;
    shoot(sc);
    stg(run, 'handoff');
    run.shelf = false;
    await done();
  } else {
    hide(false);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await unmount(420);
    detachShelf(); cam.u = 0; cam.zoom = 1; cam.k = 1;
    document.body.classList.remove('shelf-going');
    if (cur === run) cur = null;
  }
}
// the case gone at once (the window changed under it, or a book to be shown that is not a book on
// the table): the reader as it is, the scene faded off it; or (keep) the table left for open()
async function closeShelfNow(keep) {
  if (browsing) stopBrowsing();
  if (cur) { cur.skip = true; cur = null; }
  document.body.classList.remove('shelf-going');
  if (!mounted) { detachShelf(); cam.u = 0; return; }
  if (!keep) {
    hide(false);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await unmount(200);
    dispose(scene); scene = null; cam.zoom = 1; cam.k = 1;
  }
  detachShelf(); cam.u = 0; cam.p = 0;
  if (keep) { dispose(scene); scene = null; cam.zoom = ZOOM; cam.k = 0; frame(); }
}

// ---------------------------------------------------------------- looking at it
// the study looked at closer: two fingers' pinch (zoom.js) enlarges its picture about their point,
// the camera where it is (so nothing moves against anything else), and two fingers moved then slide
// it about; the camera leaving the study draws back out with it
const look = { z: 1, x: 0, y: 0 }, _look = new THREE.Matrix4();
let lookT = 0;
function keepLook() { look.x = Math.max(innerWidth * (1 - look.z), Math.min(0, look.x)); look.y = Math.max(innerHeight * (1 - look.z), Math.min(0, look.y)); }
function shelfZoom(f, cx, cy) {
  if (!browsing) return;
  cancelAnimationFrame(lookT); lookT = 0;
  let z = Math.max(1, Math.min(2.4, look.z * f));
  if (f < 1 && z < 1.03) z = 1;
  look.x = cx - (cx - look.x) * z / look.z; look.y = cy - (cy - look.y) * z / look.z; look.z = z;
  if (look.z > 1) shelf?.lean(0, 0);                  // (looked at closer: the head still)
  keepLook(); point(null); wake();
}
function easeLook() {                                  // back to the whole study, in a quarter second
  const s = { ...look }, t0 = performance.now();
  cancelAnimationFrame(lookT);
  const step = (now) => {
    const t = Math.min(1, (now - t0) / 260), e = t * t * t * (10 + t * (6 * t - 15));
    look.z = s.z ** (1 - e);
    const k = (look.z - 1) / (s.z - 1 || 1);
    look.x = s.x * k; look.y = s.y * k; wake();
    lookT = t < 1 ? requestAnimationFrame(step) : 0;
  };
  lookT = requestAnimationFrame(step);
}
function closer() {                                    // (its picture's own enlargement, as far as the camera is up)
  if (look.z <= 1 || cam.u <= 0) return;
  const u = cam.u, z = 1 + (look.z - 1) * u;
  R.cam.projectionMatrix.premultiply(_look.set(z, 0, 0, z - 1 + 2 * look.x * u / innerWidth, 0, z, 0, 1 - z - 2 * look.y * u / innerHeight, 0, 0, 1, 0, 0, 0, 0, 1));
  R.cam.projectionMatrixInverse.copy(R.cam.projectionMatrix).invert();
}
function startBrowsing() {
  browsing = true;
  probeEv('browse');
  document.body.classList.add('shelf');
  hud(true);
  R.c.classList.add('shelf');
  R.c.onclick = (e) => {
    e.stopPropagation(); if (window.closeCatalog?.()) return;
    const it = itemAt(e.clientX, e.clientY);
    if (it) { point(it); take(it); return; }
    roomAt(e.clientX, e.clientY)?.go();
  };
  // (two fingers' press, or the right button: a book moved between its case and the desk)
  R.c.oncontextmenu = (e) => { e.preventDefault(); const it = itemAt(e.clientX, e.clientY); if (it) { point(it); shift(it); } };
  R.c.onpointermove = (e) => {
    // (the head after the pointer; held still while the picture is looked at closer, or motion reduced)
    if (shelf && e.pointerType !== 'touch') {
      if (look.z > 1 || reduce()) shelf.lean(0, 0); else shelf.lean(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1);
      wake();
    }
    const it = itemAt(e.clientX, e.clientY);
    point(it);
    const there = it ? null : roomAt(e.clientX, e.clientY);
    if (there) R.c.classList.add('over');
    R.c.title = there?.tip || '';
  };
  // (gone out of the window altogether: sat back)
  R.c.onpointerleave = (e) => { if (!e.relatedTarget) shelf?.lean(0, 0); wake(); point(null); };
  R.c.onwheel = (e) => {
    if (e.ctrlKey) return;                              // (a pinch: zoom.js, to shelfZoom)
    e.preventDefault();
    const k = e.deltaMode ? 30 : 1;
    if (look.z > 1) {                                   // (looked at closer: slid about)
      look.x -= e.deltaX * k; look.y -= e.deltaY * k; keepLook(); wake();
      return;
    }
    page((Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * k, e.timeStamp);
  };
  clearInterval(poll); poll = setInterval(refreshShelf, 10000);
  frame(); wake(); ambient();
}
function stopBrowsing(keep) {
  browsing = false; clearInterval(poll); clearTimeout(ambT);
  shelf?.lean(0, 0);                                   // (sat back as the camera leaves)
  window.closeCatalog?.();
  document.body.classList.remove('shelf');
  hud(false);
  if (R) {
    R.c.classList.remove('shelf', 'over'); R.c.title = '';
    R.c.onpointermove = R.c.onpointerleave = R.c.onwheel = R.c.oncontextmenu = null;
    R.c.onclick = (e) => { e.stopPropagation(); if (cur) cur.skip = true; };
  }
  if (!keep) shelf?.hover(null);
}
function wake() { if (!raf) raf = requestAnimationFrame(tick); }
// while the study is looked at, what moves in it of itself drawn now and then: the clouds in the
// window, the fire, the clock; as often as it shows (not when the page is hidden, nor with motion
// reduced)
let ambT = 0;
function ambient() {
  clearTimeout(ambT);
  if (!browsing || document.hidden || reduce() || !shelf?.grp.parent) return;
  const v = shelf.view(), ph = phase(performance.now());
  const every = v === 'hearth' ? (ph < .75 ? 55 : 220) : v === 'desk' ? 90 : 1000;
  ambT = setTimeout(() => { if (browsing && !raf && !cur) frame(); ambient(); }, every);
}
document.addEventListener('visibilitychange', () => { if (browsing && !document.hidden) { wake(); ambient(); } });
// the places one looks to, left to right: the fire, the window across the desk, the cases
const placeNow = () => ({ hearth: 0, desk: 1 })[shelf.view()] ?? 2 + shelf.bay();
const placeName = (i) => (i === 0 ? '壁炉' : i === 1 ? '书桌' : shelf.bays > 1 ? `书架 ${roman(i - 1)}` : '书架');
function turnTo(i) {
  if (!browsing || !shelf) return;
  i = Math.max(0, Math.min(1 + shelf.bays, i));
  point(null);
  let moved;
  if (i < 2) moved = shelf.go(i ? 'desk' : 'hearth');
  else { moved = shelf.slideTo(i - 2); moved = shelf.go('case') || moved; }
  if (moved) { hudWhere(); wake(); ambient(); }
}
const turn = (d) => { if (shelf) turnTo(placeNow() + d); };
// the book lying open on the desk under a point of the window (its case's outline, at its pages)
function openAt(x, y) {
  if (!scene?.cs || !scene.root.visible) return false;
  const [a, d] = ray(x, y), inv = scene.root.matrixWorld.clone().invert();
  const p = a.clone().applyMatrix4(inv), q = a.clone().add(d).applyMatrix4(inv), r = q.sub(p);
  if (r.z > -1e-6) return false;
  p.addScaledVector(r, -p.z / r.z);
  return Math.abs(p.x) <= scene.cs.XO && -p.y >= scene.cs.Y0 && -p.y <= scene.cs.Y1;
}
// where on the window it lies (tests, tools/bookcheck)
const openSpot = () => (scene?.cs ? scr(new THREE.Vector3(scene.cs.XO * .45, -(scene.cs.Y0 + scene.cs.Y1) / 2, 0).applyMatrix4(scene.root.matrixWorld)) : null);
// what a click on the room itself does there (not on a book of the shelves or the desk): back to the
// book lying open, the cases come to, the fire turned to, the hour out of the window changed
function roomAt(x, y) {
  if (!shelf?.grp.parent) return null;
  if (openAt(x, y)) return { go: leaveShelf, tip: '回到阅读（Esc）' };
  const [a, d] = ray(x, y), v = shelf.view();
  if (v === 'case') {
    const k = shelf.pickBay(a, d);
    return k === null ? null : { go: () => turnTo(2 + k), tip: placeName(2 + k) };
  }
  const w = shelf.whereAt(a, d);
  if (v === 'desk') {
    if (w?.at === 'crystal') return { go: () => { shelf.crystals.spin(w.i); wake(); }, tip: '水晶星（点一下，让它转起来）' };
    if (w?.at === 'case') return { go: () => turnTo(2 + w.bay), tip: placeName(2 + w.bay) };
    if (w?.at === 'hearth') return { go: () => turnTo(0), tip: '壁炉' };
    if (w?.at === 'window') return { go: nextSky, tip: '换窗外的时辰（现在：' + SKY_NAMES[skyMode()] + '）' };
  } else if (w?.at === 'window') return { go: () => turnTo(1), tip: '书桌' };
  return null;
}
const SKY_NAMES = { auto: '随时', day: '昼', dusk: '暮', night: '夜' };
function sky(m) {
  setSkyMode(m);
  for (const b of hudEl?.querySelectorAll('.sh-sky button') || []) b.classList.toggle('on', b.dataset.sky === skyMode());
  wake(); ambient();
}
const nextSky = () => sky(skyMode() === 'day' ? 'dusk' : skyMode() === 'dusk' ? 'night' : 'day');
// two fingers' stroke or the wheel: one place a stroke (what the fingers' momentum carries on after
// it not taken; a new, stronger stroke is)
let stroke = { t: -1e9, sum: 0, done: false, avg: 0, at: 0 };
function page(d, now) {
  const a = Math.abs(d);
  if (now - stroke.t > 180 || (stroke.done && now - stroke.at > 320 && a > 12 && a > 2.6 * stroke.avg)) stroke = { sum: 0, done: false, avg: a, at: 0 };
  stroke.t = now; stroke.avg = stroke.avg * .7 + a * .3;
  if (stroke.done) return;
  stroke.sum += d;
  if (Math.abs(stroke.sum) >= 40) { stroke.done = true; stroke.at = now; turn(Math.sign(stroke.sum)); }
}
function tick(now) {
  raf = 0;
  if (!browsing || !shelf?.grp.parent) return;
  const moving = shelf.step(now) || phaseMoving();
  frame(); tip();
  if (moving || shelf.crystals.busy()) wake();        // (their view of the room taken a way a frame)
}
// the line of sight through a point of the window: from where, which way (two depths near the pivot:
// the camera's clip depth runs only to a little past it, project)
function ray(x, y) {
  const inv = new THREE.Matrix4().multiplyMatrices(R.cam.projectionMatrix, R.cam.matrixWorldInverse).invert();
  const at = (z) => { const v = new THREE.Vector4(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2, z, 1).applyMatrix4(inv); return new THREE.Vector3(v.x / v.w, v.y / v.w, v.z / v.w); };
  const a = at(-.02), b = at(.02);
  return [a, b.sub(a).normalize()];
}
function itemAt(x, y) { return shelf?.grp.parent ? shelf.pick(...ray(x, y)) : null; }
let preT = 0;
function point(it) {
  if (!browsing) return;
  shelf.hover(it);
  // (looked at a moment: its pages' pictures asked for, in case it is taken)
  clearTimeout(preT);
  if (it && !it.gone && it.e.id && it.e.done > 0) preT = setTimeout(() => window.prefetchBook?.(it.e.id), 300);
  R.c.classList.toggle('over', !!it && (it.gone || !!(it.e.id && it.e.done > 0)));
  wake(); tip();
}
// a book taken: the one on the desk, back to reading; one bound, opened by the reader (openBook puts
// the open one back first, close(), and takes this one, open()); an unbound one, nothing to read yet
function take(it) {
  if (!browsing || !it) return;
  if (it.gone || it.e.id === S.book?.id) { leaveShelf(); return; }
  if (!(it.e.id && it.e.done > 0)) { shelf.nudge(it); wake(); return; }
  window.takeBook(it.e.id);
}
// a book chosen in the catalogue: brought into view on the case, looked at a moment, then taken
function choose(id) {
  if (!browsing) return false;
  const it = shelf.byId.get(id);
  if (!it) return false;
  if (shelf.show(it)) { hudWhere(); wake(); ambient(); }
  const come = () => {                                 // (come to it first)
    if (!browsing || shelf.byId.get(id) !== it) return;
    if (!shelf.settled()) { wake(); setTimeout(come, 60); return; }
    point(it);
    setTimeout(() => { if (browsing && shelf.byId.get(id) === it) take(it); }, 560);
  };
  come();
  return true;
}
// a book moved between its place on the case and the desk, looked on (one not read yet, or the one
// open: nothing to move)
function shift(it) {
  if (!browsing || !it) return;
  if (it.gone || it.type !== 'book' || !(it.e.id && it.e.done > 0) || it.way || (!it.desk && !window.Desk.max())) { shelf.nudge(it); wake(); return; }
  if (it.desk) window.Desk.take(it.e.id); else window.Desk.put(it.e.id);
  shelf.hover(null);
  arrange();
}
// the desk as it should be now, its books moved there
function arrange() {
  shelf.setDesk(window.Desk.list().filter((b) => b.id !== (scene && S.book?.id)), { animate: true, fall: true });
  deskControl();
  wake(); tip();
}
function shelfKey(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  if (!browsing) {
    if (!cur?.shelf) return false;
    if (e.key === 'Escape' || e.key === 'Enter' || e.key.startsWith('Arrow') || e.key === ' ') { cur.skip = true; return true; }
    return !/^[fF]$/.test(e.key);                     // (nothing else while the camera moves)
  }
  const k = e.key;
  if (k === 'Escape' && window.closeCatalog?.()) return true;
  if ((k === 'Escape' || k === '0') && look.z > 1) { easeLook(); return true; }
  if (k === 'c' || k === 'C' || k === '/') window.openCatalog?.();
  else if (k === 'Escape' || k === 's' || k === 'S') leaveShelf();
  else if (k === 'PageDown' || k === 'PageUp') turn(k === 'PageDown' ? 1 : -1);
  else if (k.startsWith('Arrow')) {
    // (along the books; past the last, or with none there, to the next place that way)
    const sideways = k === 'ArrowLeft' || k === 'ArrowRight', own = S.book && shelf.byId.get(S.book.id);
    const from = shelf.hovered || (shelf.view() === 'case' && own && !own.desk && own.bay === shelf.bay() ? own : null);
    const it = shelf.view() === 'hearth' ? null : shelf.neighbour(from, k);
    if (!it) { if (sideways) turn(k === 'ArrowRight' ? 1 : -1); }
    else { point(it); if (shelf.show(it)) { hudWhere(); wake(); ambient(); } }
  } else if (k === 'Enter' || k === ' ') take(shelf.hovered);
  else if (/^[pP]$/.test(k) || k === 'Delete' || k === 'Backspace') shift(shelf.hovered);
  else if (/^[fF]$/.test(k)) return false;
  return true;
}
// the library asked again while the case is looked at: what changed, the books slid to where they
// stand now (a book just bound slid in from the side)
async function refreshShelf() {
  if (!browsing) return;
  const was = shelf;
  await ensureShelf().catch((e) => console.warn('shelf', e));
  if (!browsing || shelf === was) return;
  if (scene) shelf.hide(S.book.id);
  hud(true); wake();
}
// the window changed: the case made again for it, and the book on the desk with it
let reT = 0;
window.addEventListener('resize', () => {
  if (!browsing) return;
  sizeTo(); fitTable(); frame();
  clearTimeout(reT);
  reT = setTimeout(async () => {
    if (!browsing) return;
    await ensureShelf(false).catch((e) => console.warn('shelf', e));
    const g = ok() ? spread() : null, p = g ? S.units[S.ui][0] : 0;
    const pics = g && scene ? await Faces.need(p, 15000, SIDES) : null;
    if (!browsing) return;
    if (scene) {
      if (g && fits(g, pics)) { EYE.x = g.X; EYE.y = innerHeight * .6; const sc = sceneFor(g, pics, p); setPlace(sc); setPhi(sc, 0, light()); markMove(sc, 1); shelf.hide(S.book.id); }
      else { dispose(scene); scene = null; shelf.hide(S.book.id, false); }
    }
    sizeTo(); fitTable(); frame(); wake();
  }, 700);
});
// ---------------------------------------------------------------- what is said about it
let hudEl = null;
function hud(on) {
  if (!hudEl) {
    if (!on) return;
    hudEl = document.createElement('div'); hudEl.id = 'shelfHud';
    hudEl.innerHTML = '<div class="sh-head"><span class="sh-title">书房</span><span class="sh-count"></span></div>'
      + '<div class="sh-top"><div class="sh-desk"><span>桌上留书</span><span class="sh-seg" role="group">'
      + window.Desk.SIZES.map((v) => `<button data-v="${v}" title="${v ? `最近读过的书在桌上最多留 ${v} 本` : '读完的书直接放回书架'}">${v || '不留'}</button>`).join('')
      + '</span></div><button class="sh-cat" title="书目：按书名找书，看翻译进度（C）">书目 <kbd>C</kbd></button><button class="sh-back" title="回到书桌上翻开的书（Esc）">回到阅读 <kbd>Esc</kbd></button></div>'
      + '<div class="sh-tip" hidden><div class="sh-name"></div><div class="sh-orig"></div><div class="sh-sub"></div></div>'
      + '<button class="sh-turn left" data-d="-1"><i>‹</i><span></span></button><button class="sh-turn right" data-d="1"><span></span><i>›</i></button>'
      + '<div class="sh-places" role="group" aria-label="看向"></div>'
      + '<div class="sh-sky" title="窗外的时辰：按现在的钟点，或停在白天、黄昏、夜里"><span>窗外</span><span class="sh-seg" role="group">'
      + Object.entries(SKY_NAMES).map(([m, n]) => `<button data-sky="${m}"${m === skyMode() ? ' class="on"' : ''}>${n}</button>`).join('')
      + '</span></div>'
      + '<div class="sh-hint">点书取阅 · 右键或 <kbd>P</kbd> 在书架与书桌间挪动 · <kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd><kbd>Enter</kbd> · 左右滑动转身 · 双指缩放细看</div>';
    document.body.append(hudEl);
    hudEl.querySelector('.sh-back').onclick = () => leaveShelf();
    hudEl.querySelector('.sh-cat').onclick = (e) => { e.currentTarget.blur(); if (!window.closeCatalog?.()) window.openCatalog?.(); };
    for (const btn of hudEl.querySelectorAll('.sh-desk button')) btn.onclick = (e) => { e.currentTarget.blur(); window.Desk.setMax(+btn.dataset.v); arrange(); };
    for (const btn of hudEl.querySelectorAll('.sh-sky button')) btn.onclick = (e) => { e.currentTarget.blur(); sky(btn.dataset.sky); };
    for (const btn of hudEl.querySelectorAll('.sh-turn')) btn.onclick = (e) => { e.currentTarget.blur(); turn(+btn.dataset.d); };
    hudEl.querySelector('.sh-places').onclick = (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      btn.blur();
      if (btn.dataset.d) turn(+btn.dataset.d); else turnTo(+btn.dataset.i);
    };
  }
  if (on && shelf) {
    const b = shelf.items.filter((it) => it.type === 'book').length, n = shelf.items.length - b;
    hudEl.querySelector('.sh-count').textContent = `${b} 本可读${n ? ` · ${n} 本待译` : ''}`;
    deskControl();
    hudWhere();
  }
  hudEl.classList.toggle('on', on);
  if (!on) hudEl.querySelector('.sh-tip').hidden = true;
}
// where one looks, in brass along the foot: the fire, the desk, the cases of the run by their numbers
// (very many: the one before you of how many); at the window's sides, what is next that way
function hudWhere() {
  if (!hudEl || !shelf?.grp.parent) return;
  const n = shelf.bays, at = placeNow(), el = hudEl.querySelector('.sh-places');
  const tab = (i, text, title) => `<button data-i="${i}"${i === at ? ' class="on"' : ''}${title ? ` title="${title.replace(/"/g, '”')}"` : ''}>${text}</button>`;
  const cases = n < 2 ? tab(2, '书架') : n <= 12
    ? '<span>书架</span>' + Array.from({ length: n }, (_, k) => tab(2 + k, roman(k + 1), shelf.bayName(k) || '空着')).join('')
    : `<span>书架</span><button data-d="-1" class="step">‹</button>${tab(2 + shelf.bay(), `${roman(shelf.bay() + 1)} / ${roman(n)}`)}<button data-d="1" class="step">›</button>`;
  el.innerHTML = tab(0, '壁炉') + tab(1, '书桌') + cases;
  for (const btn of hudEl.querySelectorAll('.sh-turn')) {
    const i = at + +btn.dataset.d;
    btn.hidden = i < 0 || i > 1 + n;
    if (!btn.hidden) { btn.querySelector('span').textContent = placeName(i); btn.title = `转向${placeName(i)}（PageUp / PageDown，或左右滑动）`; }
  }
}
function deskControl() {
  for (const btn of hudEl?.querySelectorAll('.sh-desk button') || []) btn.classList.toggle('on', +btn.dataset.v === window.Desk.max());
}
function about(it) {
  const e = it.e;
  if (it.gone) return '正翻开着 · 点击回到阅读';
  if (e.state === 'skipped' && !e.done) return e.native ? '无法整理成书' : '无法翻译';
  if (e.state === 'preparing') return '不需要翻译 · 正在整理成书';
  if (!e.done) return `尚未翻译${e.total ? ` · ${e.total} 页` : ''}`;
  const pages = e.state === 'native' ? `${e.total || e.done} 页 · 原版` : e.state === 'done' ? `${e.total || e.done} 页`
    : `${e.state === 'current' ? '正在翻译' : '译到'} ${e.done} / ${e.total || '?'} 页`;
  const read = F.state?.progress?.[e.id], on = read && e.native ? Math.max(1, 2 * read - 2) : read;
  const at = on > 1 ? ` · 读到第 ${on} 页` : '';
  if (it.desk) return `${pages}${at} · 在书桌上，点击取阅，右键放回书架`;
  return `${pages}${at} · 点击取阅${window.Desk.max() ? '，右键放到桌上' : ''}`;
}
function tip() {
  const el = hudEl?.querySelector('.sh-tip'), it = shelf?.hovered;
  if (!el) return;
  el.hidden = !(browsing && it && shelf.settled());
  if (el.hidden) return;
  // (its name in Chinese first, as the library has it; as the book itself is titled, below)
  const zh = window.titleZh?.(it.e.title), orig = nameOf(it.e.title);
  el.querySelector('.sh-name').textContent = zh || orig;
  el.querySelector('.sh-orig').textContent = zh ? orig : '';
  el.querySelector('.sh-sub').textContent = about(it);
  // (above it; above the whole of its stack, a bundle's or the desk's: the others in it left seen)
  const [top, foot] = shelf.anchor(it).map(scr);
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, top[0] - w / 2))}px`;
  el.style.top = `${top[1] - h - 14 > 56 ? top[1] - h - 14 : foot[1] + 14}px`;
}

// ------------------------------------------------------------------ for the reader
// The case round the pages as the reader shows it (app.js, #bookCase): the boards' insides past the
// leaves (their squares), and at the spine's head and foot, between the boards, the outer spine's
// round and the headbands, as the scene has them seen from straight above. Those two, a picture of
// the scene's own (shoot(): taken as it hands over to the reader); until there is one, drawn plain.
let shots = null;
function shoot(sc) {
  const off = [sc.mark.grp, sc.shadow, sc.cast, tableMesh, R.lamp?.grp, shelf?.grp, R.vig].filter((m) => m && m.visible);
  off.forEach((m) => { m.visible = false; });
  const lit = LU.lampS.value.w;
  LU.lampS.value.w = 0;                                // (without the lamp: the reader lays its light on)
  R.gl.render(R.scene, R.cam);
  const dpr = devicePixelRatio || 1, sp = spineOf(sc), cs = sc.cs, g = sc.g;
  const fl = (v) => Math.floor(v * dpr) / dpr, cl = (v) => Math.ceil(v * dpr) / dpr;
  const x0 = fl(g.X - sp.left.J - 3), x1 = cl(g.X + sp.right.J + 3);
  const grab = (y0, y1) => {
    y0 = fl(y0); y1 = cl(y1);
    const c = document.createElement('canvas');
    c.width = Math.round((x1 - x0) * dpr); c.height = Math.round((y1 - y0) * dpr);
    c.getContext('2d').drawImage(R.c, Math.round(x0 * dpr), Math.round(y0 * dpr), c.width, c.height, 0, 0, c.width, c.height);
    return { c, x: x0 - g.X, y: y0 - g.Y, w: x1 - x0, h: y1 - y0 };
  };
  shots = { W: g.W, H: g.H, title: sc.book.title, Js: sp.Js, n: (shots?.n || 0) + 1,
    head: grab(g.Y + cs.Y0 - 2, g.Y + 1), foot: grab(g.Y + sc.H - 1, g.Y + cs.Y1 + 2) };
  off.forEach((m) => { m.visible = true; });
  LU.lampS.value.w = lit;
  frame();
  document.dispatchEvent(new Event('bookcase'));
}
let caseMemo = null;
function caseLook() {
  const g = spread();
  if (!g || !S.book) return null;
  const p = S.units[S.ui]?.[0] ?? 1, title = S.book.title;
  const b = boardOf(g.H, S.book), th = thickOf(g.H, S.book, p), cs = caseOf(g), B0 = B;
  B = b;
  const sp = spineOf({ phi: 0, pr: 0, right: { Tz: th.r }, left: { Tz: th.l } }), Jr = sp.right.J, Jl = sp.left.J, Js = (Jr + Jl) / 2;
  B = B0;
  // (the book drawn smaller or larger with the drawer: the same picture, scaled with it. Drawn plain
  // instead, the spine's ends changed as the book changed size)
  const shot = shots && shots.title === title && Math.abs(shots.W / shots.H - g.W / g.H) < .004 ? shots : null, ss = shot ? g.H / shot.H : 1;
  const key = [g.W, g.H, title, cs.XO.toFixed(2), cs.Y1.toFixed(2), Jr.toFixed(1), Jl.toFixed(1), shot ? `${shot.n}|${ss.toFixed(4)}` : 0].join('|');
  if (caseMemo?.key === key) return caseMemo;
  const dpr = devicePixelRatio || 1, w = 2 * cs.XO, h = cs.Y1 - cs.Y0;
  const [c, x] = canvas(w, h, dpr);
  const turn = once(`t|${title}|${cs.XO.toFixed(1)}|${h.toFixed(1)}`, () => turnIn(cs.XO, h, title));
  // (each board's inside from its joint out: as the scene maps it, stretched from the spine to Js)
  x.drawImage(turn, cs.XO + Jr, 0, cs.XO - Jr, h);
  x.save(); x.translate(cs.XO - Jl, 0); x.scale(-1, 1); x.drawImage(turn, 0, 0, cs.XO - Jl, h); x.restore();
  if (shot) {
    for (const s_ of [shot.head, shot.foot]) x.drawImage(s_.c, s_.x * ss + cs.XO, s_.y * ss - cs.Y0, s_.w * ss, s_.h * ss);
  } else {
    // (no picture yet: the spine's round, dark down between the boards, and the headbands)
    const rgb = leatherOf(title), at = (k) => `rgb(${rgb.map((v) => Math.round(v * k)).join(',')})`;
    const gr = x.createLinearGradient(cs.XO - Jl, 0, cs.XO + Jr, 0);
    gr.addColorStop(0, at(.55)); gr.addColorStop(.5, at(.3)); gr.addColorStop(1, at(.55));
    x.fillStyle = gr; x.fillRect(cs.XO - Jl, 0, Jl + Jr, -cs.Y0); x.fillRect(cs.XO - Jl, g.H - cs.Y0, Jl + Jr, cs.Y1 - g.H);
    const rr = Math.max(1.2, g.H / 240), [r0, g0, b0] = ribbonHue(title), J = .36 * (th.r + th.l);
    for (const yc of [-cs.Y0 - rr * .85, g.H - cs.Y0 + rr * .85]) {
      for (let xi = -J; xi < J; xi += 1.5) {
        x.fillStyle = Math.round((xi + J) / 1.5) % 2 ? 'rgb(222,206,170)' : `rgb(${r0},${g0},${b0})`;
        x.fillRect(cs.XO + xi, yc - rr, .75, 2 * rr);
      }
    }
  }
  caseMemo = { key, c, x: -cs.XO, y: cs.Y0, w, h };
  return caseMemo;
}
// The pages by the gutter as the reader shows them: bent as the open book's top leaves are, seen
// from straight above (app.js, bookWarp). For each side: the leaf's reach XB, and where on the page
// (its distance from the spine) each point it shows there comes from: src(u), u 0..XB
function bendLook(p = S.units?.[S.ui]?.[0] ?? 1) {
  const g = spread();
  if (!g || !S.book) return null;
  const th = thickOf(g.H, S.book, p), B0 = B;
  B = boardOf(g.H, S.book);
  const sp = spineOf({ phi: 0, pr: 0, right: { Tz: th.r }, left: { Tz: th.l } });
  B = B0;
  const side = (sd, Tz, dir) => {
    const XB = bendReach(g.W, Tz), A = leafArc(leafBend(sd, 0, XB), XB), xs = A.P.map((q) => q[0]);
    // (where it is seen, u, from where it is on the page: along the leaf as far as it is from the flat
    // end: nearer the spine than the page is, the page's own edge, its margin)
    const src = (u) => {
      if (u >= XB) return u;
      if (u <= xs[0]) return 0;
      let i = 1;
      while (i < ARCN && xs[i] < u) i++;
      const f = (u - xs[i - 1]) / ((xs[i] - xs[i - 1]) || 1);
      return Math.max(0, A.C[i - 1] + (A.C[i] - A.C[i - 1]) * f - A.D);
    };
    // the reader's displacement of it (app.js, bookWarp; the page turn bends the leaf by the same,
    // pagecurl.js): for each device pixel out from the spine, from how many whole device pixels
    // further out the page's point shown in it comes; S: a scale for it, in CSS px
    const S_ = 2 * Math.max(1, ...Array.from({ length: Math.ceil(XB) + 1 }, (_, u) => Math.abs(src(Math.min(u, XB)) - Math.min(u, XB)))) + 2;
    const dev = (dpr) => Int16Array.from({ length: Math.ceil(XB * dpr) + 1 }, (_, c) => {
      const u = (c + .5) / dpr;
      return u < XB ? Math.round((src(u) - u) * dpr) : 0;
    });
    return { XB, src, dir, S: S_, dev };
  };
  return { r: side(sp.right, th.r, 1), l: side(sp.left, th.l, -1) };
}
// the bookmark as the reader shows it, beside the book (app.js, #bookMark): its shadow and the card,
// the same pictures the scene lays there. Its middle (x, y from the recto's top left), its turn
let markMemo = null;
function markLook() {
  const g = spread();
  if (!g || !S.book) return null;
  const title = S.book.title, cs = caseOf(g), m = markOf(g, cs, title), { bw, bl, sh } = m;
  const key = [bw, bl, title, m.aside.x.toFixed(2), m.aside.y.toFixed(2), m.aside.a].join('|');
  if (markMemo?.key === key) return markMemo;
  const dpr = devicePixelRatio || 1, [c, x] = canvas(bw + 2 * sh, bl + 2 * sh, dpr);
  x.drawImage(markShadow(bw, bl, sh), 0, 0, bw + 2 * sh, bl + 2 * sh);
  x.drawImage(once(`m|${title}|${bw.toFixed(1)}|${bl.toFixed(1)}`, () => markTex(bw, bl, title)), sh, sh, bw, bl);
  markMemo = { key, c, x: m.aside.x, y: m.aside.y, w: bw + 2 * sh, h: bl + 2 * sh, a: m.aside.a };
  return markMemo;
}
// ------------------------------------------------------------------ for tests (tools/bookcheck)
// localStorage.bkProbe = '1': every frame drawn is measured for what a reader would see is wrong in
// it, from the scene itself, into window.__bkLog: the bookmark inside the book or under the table,
// a page's face folded over or squeezed by the gutter, the two top leaves crossing, parts jumping
// between frames, NaN; and when each step of the play began (stg)
const PROBE = (() => { try { return localStorage.getItem('bkProbe') === '1'; } catch { return false; } })();
const probeLog = PROBE ? (window.__bkLog = []) : null;
function probeEv(name) { if (PROBE) probeLog.push({ ev: name, t: Date.now() / 1000 }); }
function stg(run, name) { run.stage = name; probeEv(name); if (name === 'carry') probePrev = null; }
const _ray = new THREE.Raycaster(), _pv = new THREE.Vector3(), _down = new THREE.Vector3(0, 0, -1);
let probePrev = null;
function scr(v) {                                    // a world point on the window, css px (tests, the case's tip)
  _pv.copy(v).applyMatrix4(R.cam.matrixWorldInverse).applyMatrix4(R.cam.projectionMatrix);
  return [(_pv.x + 1) / 2 * innerWidth, (1 - _pv.y) / 2 * innerHeight];
}
function probe() {
  const sc = scene, r = { t: Date.now() / 1000, st: cur?.stage || null, zoom: +cam.zoom.toFixed(4), k: +cam.k.toFixed(4) };
  probeLog.push(r);
  if (!sc) { probePrev = null; return; }
  if (probePrev && probePrev.sc !== sc) probePrev = null;
  r.phi = +sc.phi.toFixed(4); r.mu = sc.markU;
  sc.root.updateMatrixWorld(true);
  const W_ = (m, i) => new THREE.Vector3().fromBufferAttribute(m.geometry.attributes.position, i).applyMatrix4(m.matrixWorld);
  const bad = [];
  sc.root.traverse((m) => { const a = m.geometry?.attributes?.position?.array; if (a && a.some((v) => !Number.isFinite(v))) bad.push(m.renderOrder); });
  if (bad.length) r.nan = bad;
  // where the book is on the window: its spine, its case's corners
  const L2W = (x, y, z) => new THREE.Vector3(x, -y, z).applyMatrix4(sc.root.matrixWorld);
  r.spine = [scr(L2W(0, 0, 0)), scr(L2W(0, sc.H, 0))].map((q) => q.map((v) => +v.toFixed(1)));
  const cs = sc.cs, bb = [[-cs.XO, cs.Y0], [cs.XO, cs.Y0], [cs.XO, cs.Y1], [-cs.XO, cs.Y1]].map(([x, y]) => scr(L2W(x, y, 0)));
  r.box = [Math.min(...bb.map((q) => q[0])), Math.min(...bb.map((q) => q[1])), Math.max(...bb.map((q) => q[0])), Math.max(...bb.map((q) => q[1]))].map((v) => +v.toFixed(1));
  // (the camera turned away from it, in the study: part of it behind the eye, or all off the window)
  const behind = [[-cs.XO, cs.Y0], [cs.XO, cs.Y0], [cs.XO, cs.Y1], [-cs.XO, cs.Y1]].some(([x, y]) => {
    const v = new THREE.Vector4().copy(L2W(x, y, 0)).setComponent(3, 1).applyMatrix4(R.cam.matrixWorldInverse).applyMatrix4(R.cam.projectionMatrix);
    return v.w < .15;
  });
  if (behind || r.box[1] > innerHeight || r.box[3] < 0 || r.box[0] > innerWidth || r.box[2] < 0) r.away = true;
  // the bookmark: none of it inside the book (below the book's top where it is over it), nor under the table
  const card = sc.mark.card, mu = sc.markU;
  if (mu > 0) {
    const solids = [];
    sc.root.traverse((m) => {
      if (!m.isMesh || !m.visible || m === sc.cast) return;
      for (let o = m; o; o = o.parent) if (o === sc.mark.grp) return;
      m.geometry.computeBoundingSphere(); m.geometry.computeBoundingBox(); solids.push(m);
    });
    const pa = card.geometry.attributes.position, seen = new Set(), pts = [];
    for (let i = 0; i < pa.count; i++) { const key = pa.getX(i).toFixed(1) + ',' + pa.getY(i).toFixed(1) + ',' + pa.getZ(i).toFixed(2); if (!seen.has(key)) { seen.add(key); pts.push(i); } }
    // (and a grid over its faces: the book's edge may come up through its middle)
    const box = card.geometry.boundingBox || (card.geometry.computeBoundingBox(), card.geometry.boundingBox);
    const grid = [];
    for (let a = 1; a < 6; a++) for (let b = 1; b < 12; b++) for (const z of [box.min.z, box.max.z])
      grid.push(new THREE.Vector3(box.min.x + (box.max.x - box.min.x) * a / 6, box.min.y + (box.max.y - box.min.y) * b / 12, z).applyMatrix4(card.matrixWorld));
    const P = pts.map((i) => W_(card, i)).concat(grid);
    const tableZ = new THREE.Vector3(0, 0, sc.zt).applyMatrix4(sc.root.matrixWorld).z;
    let pen = 0, at = null, under = 0;
    for (const v of P) {
      under = Math.max(under, tableZ - v.z);
      _ray.set(new THREE.Vector3(v.x, v.y, v.z + 3000), _down);
      const h = _ray.intersectObjects(solids, false)[0];
      if (h && h.point.z - v.z > pen) { pen = h.point.z - v.z; at = [h.object.renderOrder, ...scr(v).map(Math.round)]; }
    }
    r.markPen = +pen.toFixed(2); if (at) r.markAt = at; r.markUnder = +under.toFixed(2);
  }
  // the bookmark's shadow the card's own shape (lying still, where its shadow is right under it):
  // points over and round the card, each inside the card or not, against how dark the shadow's
  // picture is where it lands on the shadow, as the texture lays it there
  if (mu === 1 || mu === 0) {
    const k = sc.mark, { bw, bl, sh } = k.m, pic = k.shadowPic, tx = k.shadow.material.map;
    const px = pic.getContext('2d').getImageData(0, 0, pic.width, pic.height).data;
    const path = new Path2D(); markPath(path, bw, bl); path.closePath();
    const ctx = document.createElement('canvas').getContext('2d');
    k.shadow.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(k.shadow.matrixWorld).invert();
    let bad = 0, n = 0;
    for (let i = -2; i <= 14; i++) for (let j = -2; j <= 26; j++) {
      const x = bw * i / 12, y = bl * j / 24;
      const inside = ctx.isPointInPath(path, x, y);
      const w = new THREE.Vector3(x - bw / 2, bl / 2 - y, 0).applyMatrix4(card.matrixWorld).applyMatrix4(inv);
      const u = w.x / (bw + 2 * sh) + .5, v = w.y / (bl + 2 * sh) + .5;          // (the plane's uv: v up)
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;
      const row = tx.flipY ? 1 - v : v;                                         // (the picture's rows, from its top)
      const a = px[(Math.min(pic.height - 1, Math.floor(row * pic.height)) * pic.width + Math.min(pic.width - 1, Math.floor(u * pic.width))) * 4 + 3] / 255;
      // (its soft edge, a few px either side of the outline, not counted)
      const d = Math.min(...[[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].map(([dx, dy]) => +ctx.isPointInPath(path, x + dx, y + dy)));
      const e = Math.max(...[[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].map(([dx, dy]) => +ctx.isPointInPath(path, x + dx, y + dy)));
      if (d !== e) continue;
      n++;
      if (inside ? a < .35 : a > .35) bad++;
    }
    r.markShade = n ? +(bad / n).toFixed(3) : null;
  }
  // each page's face: its columns in order across it (from the spine out): folded back over itself
  // (in the book: a leaf turning back on itself) or, on the window, squeezed or turned over
  const prof = {};
  for (const [nm, b] of [['R', sc.right], ['L', sc.left]]) {
    const m = b.top, pa = m.geometry.attributes.position, n = pa.count / 2, side = nm === 'R' ? 1 : -1;
    const cols = [];
    for (let i = 0; i < n; i++) cols.push([W_(m, 2 * i), W_(m, 2 * i + 1)]);
    // (in the book's own terms: x from the spine, z up)
    const inv = new THREE.Matrix4().copy(sc.root.matrixWorld).invert();
    const loc = cols.map((c) => c[0].clone().applyMatrix4(inv));
    const order = side > 0 ? loc.map((_, i) => i) : loc.map((_, i) => n - 1 - i);    // from the spine out
    const pl = order.map((i) => [loc[i].x * side, loc[i].z]);
    prof[nm] = order.map((i) => [loc[i].x, loc[i].z]);
    if (probeLog['last' + nm] !== r.st) { probeLog['last' + nm] = r.st; r['prof' + nm] = prof[nm].slice(0, 30).map((q) => q.map((v) => +v.toFixed(2))); }
    let fold = 0;
    for (let j = 1; j < pl.length; j++) fold = Math.max(fold, pl[j - 1][0] - pl[j][0]);
    r['fold' + nm] = +fold.toFixed(2);
    // on the window: the width of each column against the page's own across its flat part
    const sx = order.map((i) => cols[i].map(scr));
    const ws = [], tw = [], dus = [], uv_ = (j) => (m.geometry.attributes.uv.getX(2 * order[j + 1]) - m.geometry.attributes.uv.getX(2 * order[j])) * sc.W;
    for (let j = 1; j < sx.length; j++) {
      const uv = m.geometry.attributes.uv;                // (how far apart on the page itself: its picture's)
      const du = Math.abs(uv.getX(2 * order[j]) - uv.getX(2 * order[j - 1])) * sc.W || 1e-6;
      const d0 = (sx[j][0][0] - sx[j - 1][0][0]) * side, d1 = (sx[j][1][0] - sx[j - 1][1][0]) * side;
      const ua = uv.getX(2 * order[j]), ub = uv.getX(2 * order[j - 1]);
      if (Math.min(ua, ub) < -1e-3 || Math.max(ua, ub) > 1 + 1e-3) { ws.push(null); tw.push(null); dus.push(0); continue; }   // (the binding margin, in the gutter: no page there)
      ws.push(Math.min(d0, d1) / du); tw.push(Math.abs(pl[j][0]) > bendReach(sc.W, b.Tz) + 1 ? Math.min(d0, d1) / du : null); dus.push(du / sc.W);
    }
    const flat = tw.filter((v) => v != null).sort((a, b) => a - b), med = flat[flat.length >> 1] || 1;
    if (med > .05 && !r.away) {
      r['sq' + nm] = +Math.min(...ws.filter((v) => v != null).map((v) => v / med)).toFixed(3);
      r['sqw' + nm] = +ws.reduce((a, v, j) => a + (v != null && v / med < .12 ? dus[j] : 0), 0).toFixed(4);   // (how much of the page's width)
      // (and the widest: paper does not stretch, so seen from straight above none is wider than flat)
      r['wide' + nm] = +Math.max(...ws.filter((v, j) => v != null && tw[j] == null && Math.abs(uv_(j)) > .3).map((v) => v / med), 0).toFixed(3);
    }
  }
  // the two top leaves, across the book at its head: crossing anywhere but where they meet
  if (sc.phi < Math.PI / 2) {
    const A = prof.R, Bq = prof.L;
    const X = (p1, p2, p3, p4) => {
      const d = (p2[0] - p1[0]) * (p4[1] - p3[1]) - (p2[1] - p1[1]) * (p4[0] - p3[0]);
      if (Math.abs(d) < 1e-9) return false;
      const t = ((p3[0] - p1[0]) * (p4[1] - p3[1]) - (p3[1] - p1[1]) * (p4[0] - p3[0])) / d;
      const u = ((p3[0] - p1[0]) * (p2[1] - p1[1]) - (p3[1] - p1[1]) * (p2[0] - p1[0])) / d;
      return t > 0 && t < 1 && u > 0 && u < 1 ? [p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t] : false;
    };
    let cross = 0;
    for (let i = 1; i < A.length; i++) for (let j = 1; j < Bq.length; j++) { const c = X(A[i - 1], A[i], Bq[j - 1], Bq[j]); if (c && Math.hypot(c[0] - A[0][0], c[1] - A[0][1]) > 1) { cross++; r.crossAt = [i, j, ...c.map((v) => +v.toFixed(2))]; } }
    r.cross = cross;
    r.gap = +Math.hypot(A[0][0] - Bq[0][0], A[0][1] - Bq[0][1]).toFixed(2);   // (where they leave the spine)
  }
  // the book lying open: both boards flat on the table, in one plane; the spine's leather not
  // through the table (in the book's own terms, over the table: zt)
  if (sc.phi < 1e-4) {
    const inv = new THREE.Matrix4().copy(sc.root.matrixWorld).invert();
    const zOf = (b, x) => new THREE.Vector3(x, -sc.H / 2, -b.Tz - B).applyMatrix4(b.grp.matrixWorld).applyMatrix4(inv).z - sc.zt;
    const sp = spineOf(sc);
    let sh = Infinity;
    for (let i = 0; i <= 40; i++) sh = Math.min(sh, sp.shellAt(i / 40)[1] - sc.zt);
    r.boards = [zOf(sc.right, sc.W * .5), zOf(sc.right, sc.W), zOf(sc.left, -sc.W * .5), zOf(sc.left, -sc.W), sh].map((v) => +v.toFixed(2));
  }
  // the case in one piece: each board's edge at the spine where the spine's leather ends (its
  // outer face, the board's underside: the leather's end column against the board's corner there)
  {
    const pa = sc.spineMesh.geometry.attributes.position, { NS, Ys } = sc.spineMesh.geometry.userData, joint = [];
    for (const [b, col] of [[sc.right, 0], [sc.left, NS]]) {
      const [geo, idx] = b.edges[0], gp = geo.attributes.position;
      let d = 0;
      for (const i of idx) {
        const v = new THREE.Vector3().fromBufferAttribute(gp, i).applyMatrix4(b.grp.matrixWorld);
        let best = Infinity;
        for (let j = 0; j < Ys.length; j++) best = Math.min(best, new THREE.Vector3().fromBufferAttribute(pa, j * (NS + 1) + col).applyMatrix4(sc.spineMesh.matrixWorld).distanceTo(v));
        d = Math.max(d, best);
      }
      joint.push(+(d / sc.root.matrixWorld.getMaxScaleOnAxis()).toFixed(2));
    }
    r.joint = joint;
  }
  // what moved how far on the window since the last frame: the pages, the stacks, the spine, the bookmark
  const parts = { pageR: sc.right.top, pageL: sc.left.top, spine: sc.spineMesh, mark: card };
  const now = {}, jump = {};
  for (const [k, m] of Object.entries(parts)) {
    const pa = m.geometry.attributes.position, step = Math.max(1, Math.floor(pa.count / 60)), q = [];
    for (let i = 0; i < pa.count; i += step) q.push(scr(W_(m, i)));
    now[k] = q;
    const p0 = probePrev?.[k];
    if (p0 && p0.length === q.length) jump[k] = +Math.max(...q.map((v, i) => Math.hypot(v[0] - p0[i][0], v[1] - p0[i][1]))).toFixed(2);
  }
  r.jump = r.away ? {} : jump; now.sc = sc; probePrev = r.away ? null : now;
  // (handing over: where each page's corners are on the window, against the reader's pages)
  if (r.st === 'handoff' || r.st === 'zoom') {
    for (const [nm, b, sel] of [['R', sc.right, '#trans > .row:not(.turning) .sheet.recto:not(.blank)'], ['L', sc.left, '#pagebox > .row:not(.turning) .sheet.verso:not(.blank)']]) {
      const m = b.top, uv = m.geometry.attributes.uv, pa = m.geometry.attributes.position;
      let lo = null, hi = null;
      for (let i = 0; i < pa.count; i++) { const u = uv.getX(i); if (Math.abs(u) < 1e-3 && !lo) lo = i; if (Math.abs(u - 1) < 1e-3) hi = i; }
      const d = document.querySelector(sel)?.getBoundingClientRect();
      if (lo != null && hi != null && d) r['corn' + nm] = [...scr(W_(m, lo)), ...scr(W_(m, hi)), d.left, d.top, d.right, d.bottom].map((v) => +v.toFixed(2));
    }
  }
}
const busy = () => !!cur || browsing || waiting;
function skip() { if (cur) cur.skip = true; }
function rush(on) { rushed = !!on; }

// the book as the lamp sees it from the reader (lamp.js, its shadow on the table): the case's
// outline, the table under it, the two sides as rectangles at their pages' level
function lampLook() {
  const g = spread();
  if (!g || !S.book) return null;
  const th = thickOf(g.H, S.book, S.units[S.ui]?.[0] ?? 1), cs = caseOf(g);
  const side = (x0, x1, z) => sideQuad(g.X + x0, g.X + x1, g.Y + cs.Y0, g.Y + cs.Y1, z);
  return { rect: [g.X - cs.XO, g.Y + cs.Y0, g.X + cs.XO, g.Y + cs.Y1], zt: -th.r - boardOf(g.H, S.book) - .3,
    quads: [side(0, cs.XO, -.4 * th.r), side(-cs.XO, 0, th.l - th.r - .4 * th.l)] };
}
window.BookAnim = { open, close, reach, ok, markLook, caseLook, bendLook, lampLook, busy, skip, rush,
  openShelf, leaveShelf, closeShelfNow, shelfKey, shelfZoom, choose, shelfOpen: () => browsing || !!cur?.shelf };
// (for tests: where the scene is)
window.__bkState = () => ({ busy: !!cur, browsing, u: cam.u, shelf: !!shelf?.grp.parent, stage: cur?.stage, mounted, scene: !!scene, phi: scene?.phi, pr: scene?.pr, place: scene?.place,
  pos: scene?.root.position.toArray(), nan: scene && (() => { const o = []; scene.root.traverse((m) => { const a = m.geometry?.attributes?.position?.array; if (a && a.some((v) => !Number.isFinite(v))) o.push(m.renderOrder + ':' + a.length); }); return o; })(), quat: scene?.root.quaternion.toArray(), cam: { ...cam }, Tz: scene && [scene.left.Tz, scene.right.Tz], B });
// (for tests: the study's measures, the lamp's)
window.__studyLook = () => (shelf?.grp.parent ? { cam: (({ eye, h, c, f }) => ({ eye: eye.toArray(), h, c, f }))(shelf.camera()), view: shelf.view(), bay: shelf.bay(), bays: shelf.bays,
  settled: shelf.settled(), S: worldMm(), scale: shelf.scale, midX: shelf.midX, zt: scene ? scene.zt : TABLE_Z, phase: phase(),
  rig: window.Lamp ? (({ S: s, A, u, size }) => ({ S: s, A, u, size }))(window.Lamp.rig()) : null, open: openSpot() } : null);
// (for tests: the books of the case, where each is on the window)
window.__shelfItems = () => (shelf?.grp.parent ? shelf.items.map((it) => {
  const b = shelf.boxAt(it), [p, q] = shelf.anchor(it), c = scr(new THREE.Vector3(p.x, p.y, (b.min.z + b.max.z) / 2));
  return { key: it.e.key, id: it.e.id, type: it.type, done: it.e.done, gone: !!it.gone, desk: it.desk ? it.desk.s : -1, level: it.desk?.level, bay: it.bay, x: c[0], y: c[1] };
}) : null);
window.__bookAnimReady?.();
// the study made ready while nothing is going on, so that the desk is there when first looked at
if (!FACE) setTimeout(() => (window.requestIdleCallback || setTimeout)(() => { if (!cur && !browsing && isBook()) ensureShelf().catch(() => {}); }, { timeout: 10000 }), 4000);
