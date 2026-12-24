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
import { deskLamp } from './desklamp.js?v=1798115315';
import { ROOM_GLSL, LEATHER, woodCanvas } from './room.js?v=1798115315';
import { irrUniforms, irrKey, loadIrradiance } from './irradiance.js?v=1798115315';
import { makeShelf, library, fetchShelves, entries, signature, nameOf, codeOf, roman, SHELF_LIGHT } from './shelf.js?v=1798115315';
import { viewReady } from './outdoor.js?v=1798115315';
import { mountsReady } from './mounts.js?v=1798115315';
import { galleryReady, galleryLetGo } from './chamber.js?v=1798115315';
import { ROOM, MAP_ON } from './chamber.js?v=1798115315';
import { phase, phaseMoving, roomLight, windowLight, along, skyMode, setSkyMode } from './daytime.js?v=1798115315';
import { drawMirror, mirUniforms, MIRROR_GLSL } from './mirror.js?v=1798115315';
import { outOf } from './cull.js?v=1798115315';
import { letGo } from './letgo.js?v=1798115315';
import { pbrReady, pbrCanvas, pbrLetGo } from './pbr.js?v=1798115315';
import { bindingReady, hasBinding, markReady, markSilk, drawBoard, drawCloth, band as bindBand, cartouche, medallion, rosette, PANEL, coverFor, coverPicture, coverAlias, clothOf, setOf } from './binding.js?v=1798115315';
await Promise.race([Promise.all([bindingReady, markReady]), new Promise((r) => setTimeout(r, 1500))]);   // (the binding's blocking, before any cover is drawn)
import { sunInRoom, getSolarPrefs, setSolarPrefs } from './solar.js?v=1798115315';
import { lerpAt, leafCap, leafPlan, sheetOf, leafU, leafBias, pickColumns, leafStacks, leafSection, paintLeaf as leafPoints, curvature } from './leaf.js?v=1798115315';
import { deskWatch } from './deskwatch.js?v=1798115315';
import { makePost } from './post.js?v=1798115315';
import { makeTissue, TISSUE_GLSL } from './tissue3d.js?v=1798115315';
import { makeSeal3d } from './seal3d.js?v=1798115315';
import { SAND_GLSL } from './hourglass.js?v=1798115315';
import { makeDoor, doorStill, doorReady, gone as doorGone, inside as doorIn, quiet as doorQuiet } from './door.js?v=1798115315';

THREE.ColorManagement.enabled = false;              // colours as they are: the pictures pass through

// The lamp's light (lamp.js), shared by every material: its numbers, and the book's two sides as it
// has them now (rectangles: what they hide of the bulb). camK: the camera's k, 1 square over the
// book, where the light is taken as on the reader (flat at the pages' plane)
const LU = {
  lampS: { value: new THREE.Vector4() }, lampD: { value: new THREE.Vector3() }, lampU: { value: new THREE.Vector3() },
  lampK: { value: new THREE.Vector4(1, 1, 1, 1) }, lampTint: { value: new THREE.Vector3(1, 1, 1) },
  roomTint: { value: new THREE.Vector3(1, 1, 1) }, lampR: { value: 1 }, camK: { value: 1 }, tableZ: { value: 0 },
  camPos: { value: new THREE.Vector3(0, 0, 1e5) }, camOrtho: { value: 1 },     // (the eye: for what is mirrored)
  // (the book drawn square where the view is in perspective, LIT_VS: how far, the eye's px on the window, 1 / (its distance × zoom))
  flatK: { value: 0 }, flatE: { value: new THREE.Vector2() }, flatZ: { value: 0 },
  roomOff: { value: 0 },                            // (1: the room's light switched off, 书房光照)
  mouth: { value: new THREE.Vector3(1, 1, 1) },     // (the shade's mouth: out along its axis, its half axes)
  // (the bookcases, shelf.js: the world in a case's mm; its inside there, x0 x1 and from its front to
  // its back; its shelves' floors and ceilings; and how the eye has taken to the room's dimness, expo)
  shelfInv: { value: new THREE.Matrix4() },
  shelfBox: { value: new THREE.Vector4() }, shelfRows: { value: new Float32Array(32) },   // (arrays as the card takes them: of vectors, each was laid flat again for every material of every picture)
  shelfN: { value: 0 }, shelfFold: { value: new THREE.Vector2() }, expo: { value: 1 }, caseU: { value: 0 },
  // (the study at its hour, daytime.js, all as at the reader's while it is looked at: the room's own
  // light; the window as polished things mirror it; what it gives the room's walls; the fire's)
  studyTint: { value: new THREE.Vector3(1, 1, 1) }, envSky: { value: new THREE.Vector3() },
  winLight: { value: new THREE.Vector3() }, fireLight: { value: new THREE.Vector3() },
  roomOrg: { value: new THREE.Vector4(0, 0, 0, 0) }, ...irrUniforms,      // (the light traced through the room, irradiance.js)
  sunDir: { value: new THREE.Vector4(0, -1, -0.5, 0) },
  sunCol: { value: new THREE.Vector3(1, 0.94, 0.82) },
  winRect: { value: new THREE.Vector4(ROOM.win.x0, ROOM.win.x1, ROOM.win.z0, ROOM.win.z1) },
  winY: { value: ROOM.wall },
  candlePos: { value: new THREE.Vector4(420, 335, 152, 0) },
  studyNight: { value: new THREE.Vector4(0, 0, 1, 1460) },
  q0o: { value: new THREE.Vector3() }, q0a: { value: new THREE.Vector3() }, q0b: { value: new THREE.Vector3() },
  q1o: { value: new THREE.Vector3() }, q1a: { value: new THREE.Vector3() }, q1b: { value: new THREE.Vector3() },
  // (the leaf in the air, as rectangles at its section's chords, for the shadow it casts on the pages: leafQuads)
  lqO: { value: new Float32Array(24) }, lqA: { value: new Float32Array(24) },
  lqB: { value: new Float32Array(24) }, lqN: { value: 0 },
};
// The study's light is the room's, not the camera's: the sun, the sky in the window, the flames, the
// lamp, the glints and what the crystals throw lie where they lie whether one sits back in the study
// or reads square over the page. Switched off (书房光照), the desk and the pages are shown flat as
// printed while one is over the book, and the room's light comes up only with the camera
const roomLit = () => !FACE && getSolarPrefs().pageSun !== false;
const leafMats = [], leafDepth = [];                  // (the turning leaf's two materials, and their depth's, kept from turn to turn: trueTurn)
let lying = null;                                    // (the book under the reader's pages: lyingShow)
// The true book (ISSUE-41; the default: localStorage.trueBook = '0' for the old one): the page one reads is the model's own, the
// photograph of the sheet (Faces) on the bent paper, lit and seen by the one camera of the desk; the
// reader's HTML pages over it stay as the layer that is clicked, selected and measured, drawn
// invisibly. Off, the pages are the HTML and the model under them is blank paper (lyingShow).
const TB = (() => { try { return !FACE && localStorage.getItem('trueBook') !== '0'; } catch { return !FACE; } })();   // (on unless set to '0')
// (the lens, set so that the page nearer the eye — the one on the thicker stack — is the window's own scale to the
// pixel: its picture is then laid on the screen texel for texel, as sharp as the reader's own type. Seen from over
// the book's middle the eye is where it is; this is a change of focal length, the desk and the room in the picture
// with it by the few per cent that the book's thicker side is higher or lower than the window's plane)
let tbLens = 1;
const bmId = (() => { const ids = new WeakMap(); let n = 0; return (b) => (b ? ids.get(b) || (ids.set(b, ++n), n) : 0); })();
// the colour of blank paper, and the least of it the room's light leaves: never so dark that print
// cannot be read
const PAPER = [201, 187, 164], DIMMEST = .42;
const lampGLSL = () => `${window.Lamp?.GLSL || 'uniform vec4 lampS; uniform vec3 lampD, lampU, lampTint; float lampAt(vec3 p, vec3 n) { return 0.0; } vec3 lampLight(vec3 p, vec3 n, float s) { return vec3(1.0); } vec3 lampTable(vec3 p, float s) { return vec3(1.0); } float lampQuad(vec3 p, vec3 o, vec3 a, vec3 b) { return 0.0; }'}
uniform vec3 q0o, q0a, q0b, q1o, q1a, q1b;
uniform float camK, tableZ, expo, caseU;`;
// the shade inside a bookcase where a point is (world; taken into the case's mm): under the board
// above (the light from above and in front of it), away into it, and close over its shelf
const SHELF_GLSL = `
uniform mat4 shelfInv; uniform vec4 shelfBox; uniform vec2 shelfRows[16], shelfFold; uniform float shelfN;
// (up: how far a face is turned up. A book's top sees out only by the gap between it and the shelf over it, less and less the
// further in: with a whole room's light on them the page tops shone out of the lowest shelf)
float shelfShade(vec3 world, float up) {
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
      float gap = max(r.y - w.z, 0.5), out_ = 0.18 + 0.82 * (1.0 - d / sqrt(d * d + gap * gap));
      return (1.0 - 0.46 * lid) * (1.0 - 0.36 * deep) * (1.0 - 0.2 * foot) * mix(1.0, out_, up);
    }
  }
  return 1.0;
}`;
function lampUniforms(sc, reader = false) {
  const L = window.Lamp;
  if (!L) { LU.lampS.value.w = 0; return; }
  for (const [k, v] of Object.entries(reader ? L.vals() : L.worldVals())) { if (typeof v === 'number') LU[k].value = v; else LU[k].value.set(...v); }
  const sh = L.shade();
  LU.mouth.value.set(sh.open, sh.ru, sh.rv);
  LU.camK.value = LU.roomOff.value = roomLit() ? 0 : cam.k;
  LU.tableZ.value = TABLE_Z;
  const q = lying?.fr.visible ? casters(lying) : sc ? casters(sc) : null;
  for (const [i, n] of [[0, 'q0'], [1, 'q1']]) for (const part of ['o', 'a', 'b']) LU[n + part].value.set(...(q ? q[i][part] : [0, 0, 0]));
}
// the book's two sides as rectangles at their pages' level (window px: x right, y down, z up)
const sideQuad = (x0, x1, y0, y1, z, to = (p) => p) => {
  const [o, a, b] = [[x0, y0], [x1, y0], [x0, y1]].map(([x, y]) => to([x, y, z]));
  return { o, a: a.map((v, i) => v - o[i]), b: b.map((v, i) => v - o[i]) };
};
function casters(sc) {
  const { XL, XR, Y1 } = sc.box;
  return [[sc.right, 0, XR], [sc.left, -XL, 0]].map(([b, x0, x1]) => sideQuad(x0, x1, sc.cs.Y0, Y1, -.4 * b.Tz,
    ([x, y, z]) => { const q = new THREE.Vector3(x, -y, z).applyMatrix4(b.grp.matrixWorld); return [q.x, -q.y, q.z]; }));
}
// (the desk's top in the world: one for all on it. The open book, made in the reader's px with its
// own table at its zt there, is set into the world so that it rests on this one: rvMatrix)
const TABLE_Z = -12;

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let B = 3.5;                                         // a board's thickness, px (boardOf: for the page's size)
// The book as made: its boards about 2 mm thick, its leaves a tenth of a mm (a page, half of
// that) or, in a long book, thinner (Paper.leaf, paper.js: the reader's page edges and the bookcase
// are made with the same), its page as high as its file says (openUnit, S.mmH; else taken as
// 240 mm). Its two stacks as thick as the pages either side of the one it is open at. (The bookcase
// makes it to the same measures, shelf.js)
const pageHigh = (book) => S.mmH?.[book?.id] || 240;
const boardOf = (H, book) => Math.min(9, Math.max(4, H * 2 / pageHigh(book)));
function thickOf(H, book, p) {
  // (its pages as printed: one read as printed has two to each of the reader's)
  const N = Math.max(2, printedPages(book)), T = Math.max(6, Paper.block(N) * H / pageHigh(book)), f = clamp01((printedFrom(book, p) - 1) / N);
  return { l: Math.max(2, T * f), r: Math.max(2, T * (1 - f)) };
}
const CURL = .13;                                    // how far from the spine the leaves stand up out of the gutter (x the page's width)
// how far under the page the table lies while it is read, mm: the whole book's leaves and a board
const deskDepth = (book) => Math.max(1.5, Paper.block(printedPages(book))) + 2;
const ROWS = 6;                                      // a block's sides in rows across its depth (bent leaf by leaf by the spine)
const MARGIN = [.05, .12, .2, .3, .42, .56, .72, .86, 1];   // (columns down the binding margin, x HID, block())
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
// What is drawn of the page, X out from the spine, where the leaf's length alone would have only the
// binding margin there, past the page's picture: never less than this, a ramp from the page's inner
// edge at the spine to the page as it lies at XB (as steep as it there). Else the edge's one column
// of pixels lay stretched across a thick book's gutter, a flat brown band with a hard edge
const gutterRamp = (X, XB) => { const t = X / XB; return t <= 0 ? 0 : t >= 1 ? X : XB * t * (.22 + t * (1.56 - .78 * t)); };
// The case: the two boards and the spine, a little larger than the leaves all round but the spine
// (its squares, about 2.5 mm a page 240 mm high). x from the spine, y down the page, from Y0 (above
// the page's head). Open, each board reaches as far as its own side's stack of pages shows (XL, XR;
// down to Y1, below the stacks' feet): the gutter lies off the middle of the case, towards the side
// with the fewer pages, as in a real book. Shut, the stacks stand square and both boards reach XS
// out, down to YS. (Both as wide as the thicker stack, a thick book showed a broad strip of endpaper
// beside its thin side, and shut its boards stood out far past its leaves.) XO: the wider side, for
// what must be clear of the book whatever page it is at (it stays where it lies as pages turn)
function caseOf(g) {
  const SQ = Math.max(3, g.H / 96);
  const out = (o, w) => Math.max(w, ...(o || []).map(([x]) => Math.abs(x))) + SQ;
  const XL = out(g.vl, -(g.vx || -g.W)), XR = out(g.rl, g.W);
  const Y1 = Math.max(g.H, ...[g.rl, g.vl].flatMap((o) => (o || []).map(([, y]) => y))) + SQ;
  return { SQ, XL, XR, XO: Math.max(XL, XR), XS: g.W + SQ, Y0: -SQ, Y1, YS: g.H + SQ };
}
// the boards as the stacks now stand (sq 1: square, the book shut; 0: sloped out, open: shapeOf)
const caseNow = (cs, sq) => ({ XL: cs.XL + (cs.XS - cs.XL) * sq, XR: cs.XR + (cs.XS - cs.XR) * sq, Y1: cs.Y1 + (cs.YS - cs.Y1) * sq });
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
// the inside of a board round the pages, seen past them (its squares): leather turned in over the
// edges with a gilt inner dentelle fillet framing traditional combed marbled endpaper (x 0 at the
// spine, w its outer edge). Shared by the 3D scene and DOM caseLook() so handoff matches pixel for pixel.
function turnIn(w, h, title) {
  const [c, x] = canvas(w, h, Math.min(2, devicePixelRatio || 1));
  const rgb = leatherOf(title), r = rng(hash(title + 'turn'));
  leather(x, w, h, rgb.map((v) => v * .92), r);
  grain(x, w, h, 20);
  // (combed marbled endpaper pasted inside the leather turn-in border; drawn strictly in normalized
  // coordinates so resizing the book with the drawer keeps the identical pattern pixel-for-pixel)
  const m = Math.min(w * .045, h * .022);
  if (w > m * 2.5 && h > m * 2.5) {
    const innerW = w - m, innerH = h - 2 * m;
    x.save();
    x.beginPath(); x.rect(0, m, innerW, innerH); x.clip();
    x.fillStyle = '#ddd2b8'; x.fillRect(0, m, innerW, innerH);
    const cols = [
      `rgba(${rgb.map((v) => Math.round(v * .85)).join(',')},.55)`,
      'rgba(46,66,78,.48)', 'rgba(164,126,58,.44)', 'rgba(92,52,44,.42)', 'rgba(228,216,188,.55)',
    ];
    for (let k = 0; k < 44; k++) {
      const y0 = m + (k / 44) * innerH;
      const amp = (.0048 + r() * .0105) * h, freq = 14 + r() * 16, ph = r() * 6.28;
      x.strokeStyle = cols[k % cols.length]; x.lineWidth = (.0028 + r() * .0054) * h;
      x.beginPath();
      for (let s = 0; s <= 48; s++) {
        const u = s / 48, px = u * innerW;
        const py = y0 + Math.sin(u * freq + ph) * amp + Math.cos(u * 42 + k) * (.003 * h);
        s ? x.lineTo(px, py) : x.moveTo(px, py);
      }
      x.stroke();
    }
    x.restore();
    // (gilt dentelle fillet along the leather turn-in seam)
    const lw = Math.max(.6, h / 950);
    x.strokeStyle = 'rgba(202,168,94,.52)'; x.lineWidth = lw;
    x.strokeRect(lw * .5, m, innerW - lw, innerH);
  }
  const e = h / 280;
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
const LEATHERS = [[100, 27, 28], [84, 26, 34], [30, 66, 46], [30, 44, 78], [86, 54, 32], [56, 60, 44]];   // (book cloths: red, claret, bottle green, navy, brown, olive)

// ------------------------------------------------------------------ textures drawn here
function canvas(w, h, s) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
  const x = c.getContext('2d'); x.scale(s, s);
  return [c, x];
}
// (a set bound alike: the title without its volume's number — Band 3, Vol. II, 第十二册, 卷三, 1954 — picks the cloth)
const seriesOf = (title) => String(title).replace(/\s*[(（][^)）]*[)）]/g, '')
  .replace(/(band|bd\.?|vol(ume)?\.?|tome|teil|part|no\.?|nr\.?)\s*[\divxlc]+/gi, '')
  .replace(/第?[\d一二三四五六七八九十百零〇]+[册卷冊部集篇回]?/g, '').replace(/[\d_.\-–—\s]+/g, ' ').trim().toLowerCase() || String(title);
const leatherOf = (title) => {
  const c = coverFor(title);                                       // (a book with its own cover: cloth of its colour)
  const set = setOf(title), base = LEATHERS[hash(set || seriesOf(title)) % LEATHERS.length];
  const own = !set && c && (c.kind === 'binding' ? c.rgb : c.dom);
  if (!own) return base;
  // (a grey or washed-out cover gives no colour of its own: the series' leather; otherwise the period
  // cloth nearest its hue, a little toward the cover's own, so the shelves keep a binder's palette)
  const mx = Math.max(...own), mn = Math.min(...own);
  if (mx - mn < 34) return base;
  const cl = clothOf(own), hue = (q) => Math.atan2(Math.sqrt(3) * (q[1] - q[2]), 2 * q[0] - q[1] - q[2]);
  const d = (q) => { const a = Math.abs(hue(q) - hue(cl)); return Math.min(a, 2 * Math.PI - a); };
  const near = LEATHERS.reduce((m, q) => (d(q) < d(m) ? q : m));
  return near.map((v, i) => Math.round(v * .6 + cl[i] * .4));
};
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
// The cover: the book's own where it has one (serve.py /api/cover): a binding's scan laid over the board
// whole; a modern cover's picture made a plate on a cloth binding (realCover). Until its picture has
// come, and for a book without one, the binding drawn here (coverMade); the canvas drawn again when it comes
function cover(w, h, title, scale) {
  const info = coverFor(title), s = scale || Math.min(2, devicePixelRatio || 1);
  const img = info && coverPicture(info);
  if (img) { const [c, x] = canvas(w, h, s); realCover(x, w, h, title, info, img); return c; }
  const c = coverMade(w, h, title, scale);
  if (info) coverPicture(info, () => {
    const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height); x.scale(s, s);
    realCover(x, w, h, title, info, coverPicture(info));
    const t = texOfCanvas.get(c); if (t) t.needsUpdate = true;
    window.dispatchEvent(new CustomEvent('bookcover', { detail: c }));
    wake();
  });
  return c;
}
function realCover(x, w, h, title, info, img) {
  const G = gold(x, 0, 0, w, h);
  if (info.kind === 'binding') {                                // (its own board, as scanned: fitted over the board, its edges trimmed)
    const a = img.width / img.height, b = w / h;
    const sw = a > b ? img.height * b : img.width, sh = a > b ? img.height : img.width / b;
    x.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, w, h);
    grain(x, w, h, 10); boardRound(x, w, h);
    return;
  }
  // a cover of our day, as a Victorian publisher would have put it on cloth: the picture a plate pasted in
  // a sunk panel, toned as old paper, ruled in gold; the band of rosettes round the board; the title gilt under
  const rgb = leatherOf(title);
  if (hasBinding()) drawCloth(x, w, h, rgb); else { x.fillStyle = `rgb(${rgb})`; x.fillRect(0, 0, w, h); grain(x, w, h, 24); }
  boardRound(x, w, h);
  const m = w * .055;
  x.strokeStyle = G; x.lineWidth = Math.max(1, w * .006); x.strokeRect(m, m, w - 2 * m, h - 2 * m);
  if (hasBinding()) {
    const bh = w * .034;
    for (const [tx, ty, rot, len] of [[m + w * .012, m + w * .012, 0, w - 2 * m - w * .024], [w - m - w * .012, m + w * .012, Math.PI / 2, h - 2 * m - w * .024],
      [w - m - w * .012, h - m - w * .012, Math.PI, w - 2 * m - w * .024], [m + w * .012, h - m - w * .012, -Math.PI / 2, h - 2 * m - w * .024]]) {
      x.save(); x.translate(tx, ty); x.rotate(rot); x.fillStyle = G; x.fillRect(0, bh * .12, len, bh * .76);
      for (let u = 0; u < len; u += bh * 6) bindBand(x, u, 0, Math.min(bh * 6, len - u), bh);
      x.restore();
    }
    for (const [cx, cy] of [[m, m], [w - m, m], [w - m, h - m], [m, h - m]]) rosette(x, cx + (cx < w / 2 ? 1 : -1) * w * .03, cy + (cy < h / 2 ? 1 : -1) * w * .03, w * .03, G);
  }
  // the plate
  const pw = w * .64, ph = Math.min(h * .52, pw * img.height / img.width), py = h * .13, px = (w - pw) / 2;
  const fw = pw * img.height / img.width > ph ? ph * img.width / img.height : pw, fx = (w - fw) / 2;
  x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(fx - w * .02 + 1.5, py - w * .02 + 2.5, fw + w * .04, ph + w * .04);
  x.fillStyle = '#120c09'; x.fillRect(fx - w * .02, py - w * .02, fw + w * .04, ph + w * .04);
  x.save(); x.filter = 'sepia(.32) saturate(.72) contrast(.94) brightness(.96)';
  x.drawImage(img, fx, py, fw, ph); x.restore();
  const v = x.createRadialGradient(w / 2, py + ph / 2, Math.min(fw, ph) * .3, w / 2, py + ph / 2, Math.hypot(fw, ph) * .62);
  v.addColorStop(0, 'rgba(60,40,10,0)'); v.addColorStop(1, 'rgba(60,40,10,.32)');
  x.fillStyle = v; x.fillRect(fx, py, fw, ph);
  x.strokeStyle = G; x.lineWidth = Math.max(.8, w * .006); x.strokeRect(fx - w * .008, py - w * .008, fw + w * .016, ph + w * .016);
  // the title under it, gilt
  const parts = titleParts(title), face = parts.latin ? 'Baskerville, "Libre Baskerville", Georgia, serif' : '"KingHwa_OldSong", "Songti SC", serif';
  const top = py + ph + w * .09, room = h - m - w * .06 - top, maxW = w * .7;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const text = parts.latin ? parts.main.toUpperCase() : parts.main;
  let fs = Math.min(w * .062, room * .4), lines = [];
  for (;;) {
    x.font = `${fs}px ${face}`; x.letterSpacing = parts.latin ? `${(fs * .05).toFixed(1)}px` : '0px';
    lines = linesOf(x, text, parts.latin, maxW);
    if ((lines.length <= 2 && lines.every((l) => x.measureText(l).width <= maxW)) || fs < 7) break;
    fs *= .92;
  }
  const press = (l, X, Y, f) => { const d = Math.max(.5, f * .045);
    x.fillStyle = 'rgba(0,0,0,.7)'; x.fillText(l, X + d * 1.1, Y + d * 1.6); x.fillStyle = '#5c4014'; x.fillText(l, X + d * .45, Y + d * .65);
    x.fillStyle = gold(x, 0, Y - f / 2, 0, Y + f / 2); x.fillText(l, X, Y); };
  lines.slice(0, 2).forEach((l, i) => press(l, w / 2, top + i * fs * 1.25, fs));
  if (parts.author) {
    const fa = Math.min(w * .032, fs * .62); x.font = `${fa}px ${face}`; x.letterSpacing = parts.latin ? `${(fa * .2).toFixed(1)}px` : '2px';
    press(parts.latin ? parts.author.toUpperCase() : parts.author, w / 2, h - m - w * .07, fa);
  }
  x.letterSpacing = '0px';
}
function coverMade(w, h, title, scale) {
  const s = scale || Math.min(2, devicePixelRatio || 1), [c, x] = canvas(w, h, s), r = rng(hash(title + 'cover'));
  const rgb = leatherOf(title), kpw = hasBinding();
  if (kpw) drawBoard(x, w, h, rgb);
  else { leather(x, w, h, rgb, r); grain(x, w, h, 26); }
  boardRound(x, w, h);
  const G = gold(x, 0, 0, w, h);
  const m = Math.round(w * .055), m2 = Math.round(w * .075);
  if (kpw) return coverTitle(c, x, w, h, title, G);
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
  const { main, subt, author, latin } = titleParts(title);
  const face = latin ? 'Baskerville, "Libre Baskerville", Georgia, serif' : '"KingHwa_OldSong", "Songti SC", serif';
  const maxW = w - 2 * m2 - w * .2;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  function setLines(text, size, most, style = '', spacing = .05) {
    let fs = size, lines;
    for (;;) {
      x.font = `${style}${fs}px ${face}`;
      x.letterSpacing = latin ? `${(fs * spacing).toFixed(1)}px` : '0px';
      lines = linesOf(x, text, latin, maxW);
      if ((lines.length <= most && lines.every((l) => x.measureText(l).width <= maxW)) || fs < 9) break;
      fs *= .92;
    }
    return { lines, fs, font: x.font, ls: x.letterSpacing };
  }
  const T = setLines(latin ? main.toUpperCase() : main, w * .075, 3);
  const Sb = subt ? setLines(subt, T.fs * .62, 3, latin ? 'italic ' : '', .01) : null;
  const lhT = T.fs * 1.3, lhS = Sb ? Sb.fs * 1.35 : 0;
  const gap = Sb ? T.fs * .9 : 0;
  const blockH = T.lines.length * lhT + gap + (Sb ? Sb.lines.length * lhS : 0);
  const top = h * .3 - blockH / 2;
  // 3D stamped/embossed gold leaf relief (§7.10): blind-tooled depression + bronze bevel + burnished gold + top specular catchlight
  const pressed = (l, X, Y, f) => {
    const d = Math.max(.55, f * .045);
    x.fillStyle = 'rgba(0,0,0,.68)'; x.fillText(l, X + d * 1.1, Y + d * 1.6);
    x.fillStyle = '#5c4014'; x.fillText(l, X + d * .45, Y + d * .65);
    x.fillStyle = gold(x, 0, Y - f / 2, 0, Y + f / 2); x.fillText(l, X, Y);
    x.fillStyle = 'rgba(255,248,224,.34)'; x.fillText(l, X - d * .32, Y - d * .38);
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
// a title in lines no wider than maxW, in the font x has set: between words, or between Chinese characters, a word or a figure among them
// whole, no line begun by a stop; and as even as they come, not a last character on a line of its own
const ATOMS = /[\p{Script=Latin}\d][\p{Script=Latin}\d.'’&\/-]*[，。、；：！？）》」』]*|\s+|.[，。、；：！？）》」』]*/gu;
function linesOf(x, text, latin, maxW) {
  const atoms = latin ? text.split(/\s+/).map((t, i) => (i ? ' ' : '') + t) : text.match(ATOMS) || [''], wide = (t) => x.measureText(t.trim()).width;
  const set = (max) => {
    const out = []; let cur = '';
    for (const t of atoms) { if (cur && wide(cur + t) > max) { out.push(cur.trim()); cur = t; } else cur += t; }
    if (cur.trim()) out.push(cur.trim());
    return out;
  };
  let lines = set(maxW);
  const n = lines.length, most = Math.max(maxW, ...lines.map(wide));   // (a word wider than all: as wide as it is)
  for (let m = maxW * .97; n > 1 && m > maxW * .4; m -= maxW * .03) { const l = set(m); if (l.length > n || Math.max(...l.map(wide)) > most) break; lines = l; }
  return lines;
}
// the title of a cloth binding (binding.js): gilt in the black cartouche across the acanthus, the
// subtitle under it on the cloth, a medallion with its initial below, the author at the panel's foot
function titleParts(title) {
  const read = window.BookNames?.read(title)?.board;           // (a file's name read as the book it is: 宋史, its volume and its editors)
  if (read) return { main: read[0], subt: read[1], author: read[2], latin: !/[㐀-鿿]/.test(read[0]) };
  const parens = [...title.matchAll(/[(（]([^)）]*)[)）]/g)].map((mm) => mm[1].trim());
  const author = parens.find((a) => a && !/^(pdf|epub|mobi|azw3?|djvu|txt|cbz|scan(ned)?)$/i.test(a)) || '';
  let main = title.replace(/\s*[(（][^)）]*[)）]/g, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || title, subt = '';
  const cut = /\s*[:：]\s*|\s+[—–-]\s+/.exec(main) || /\s(?=The\s)/.exec(main.slice(8));
  if (cut) {
    const at = cut.index + (cut.input === main ? 0 : 8);
    [main, subt] = [main.slice(0, at).trim(), main.slice(at + cut[0].length).trim()];
  }
  return { main, subt, author, latin: !/[㐀-鿿]/.test(main) };
}
function coverTitle(c, x, w, h, title, G) {
  const { main, subt, author, latin } = titleParts(title);
  const face = latin ? 'Baskerville, "Libre Baskerville", Georgia, serif' : '"KingHwa_OldSong", "Songti SC", serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const fit = (text, size, most, maxW, style = '', spacing = .05) => {
    let fs = size, lines;
    for (;;) {
      x.font = `${style}${fs}px ${face}`;
      x.letterSpacing = latin ? `${(fs * spacing).toFixed(1)}px` : '0px';
      lines = linesOf(x, text, latin, maxW);
      if ((lines.length <= most && lines.every((l) => x.measureText(l).width <= maxW)) || fs < 8) break;
      fs *= .92;
    }
    return { lines, fs, font: x.font, ls: x.letterSpacing, wide: Math.max(...lines.map((l) => x.measureText(l).width)) };
  };
  const pressed = (l, X, Y, f) => {
    const d = Math.max(.5, f * .045);
    x.fillStyle = 'rgba(0,0,0,.7)'; x.fillText(l, X + d * 1.1, Y + d * 1.6);
    x.fillStyle = '#5c4014'; x.fillText(l, X + d * .45, Y + d * .65);
    x.fillStyle = gold(x, 0, Y - f / 2, 0, Y + f / 2); x.fillText(l, X, Y);
    x.fillStyle = 'rgba(255,248,224,.34)'; x.fillText(l, X - d * .32, Y - d * .38);
  };
  const cx = w / 2, pw = (PANEL.x1 - PANEL.x0) * w;
  // the title in the cartouche (across the panel and the acanthus's tops: up to 3 lines)
  const T = fit(latin ? main.toUpperCase() : main, w * .07, 3, w * .49);
  const lh = T.fs * 1.22, ch = T.lines.length * lh + T.fs * 1.05, cw = w * .66;   // (its ribbon's ends over the acanthus's tops, to the border)
  const cy = h * PANEL.y0 + ch * .32;
  cartouche(x, cx, cy, cw, ch, G, w * .085);
  x.font = T.font; x.letterSpacing = T.ls;
  T.lines.forEach((l, i) => pressed(l, cx, cy + (i - (T.lines.length - 1) / 2) * lh, T.fs));
  let y = cy + ch / 2 + h * .035;
  // the subtitle, smaller, on the cloth of the panel
  if (subt) {
    const Sb = fit(subt, T.fs * .55, 4, pw * .86, latin ? 'italic ' : '', .01), ls = Sb.fs * 1.32;
    x.font = Sb.font; x.letterSpacing = Sb.ls;
    Sb.lines.forEach((l, i) => pressed(l, cx, y + ls * (i + .5), Sb.fs));
    y += Sb.lines.length * ls + h * .02;
  }
  // the author at the panel's foot; a medallion between, if there is room for it
  const ay = h * (PANEL.y1 - .03);
  const ms = Math.min(pw * .2, (ay - y - h * .04) / 2.1);
  if (ms > w * .045) {
    const letter = ([...(latin ? main.replace(/^(the|a|an|der|die|das|le|la|les|il|lo)\s+/i, '') : main)].find((ch2) => /[\p{L}\p{N}]/u.test(ch2)) || '').toUpperCase();
    medallion(x, cx, (y + ay - h * .03) / 2, ms, letter, face, G);
  }
  if (author) {
    const A = fit(latin ? author.toUpperCase() : author, Math.min(w * .034, T.fs * .62), 1, pw * .92, '', .2);
    x.font = A.font; x.letterSpacing = A.ls;
    pressed(A.lines[0], cx, ay, A.fs);
  }
  x.letterSpacing = '0px';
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
  if (hasBinding()) { drawCloth(x, w, h, rgb); boardRound(x, w, h); x.globalAlpha = .9; bindBand(x, 9, 9, w - 18, 7); bindBand(x, 9, h - 16, w - 18, 7); x.globalAlpha = 1; }
  else { leather(x, w, h, rgb, rng(hash(rgb.join() + 'side'))); grain(x, w, h, 20); boardRound(x, w, h); }
  x.strokeStyle = gold(x, 0, 0, w, h); x.lineWidth = 1.2; x.strokeRect(11, 11, w - 22, h - 22);
  x.lineWidth = .5; x.strokeRect(15, 15, w - 30, h - 30);
  return c;
}
// the spine's raised bands (along it, head to foot: a pair near each end, the title between them),
// and half their width
const BANDS = [.12, .188, .782, .85], BANDW = .012;
// What a binder letters on the spine of it: the title without the file's kind, brackets or subtitle; a volume of a set, its
// own name and number (NNNNN.<edition>.<name>.<volume>.<chapters>…: the whole set of 242 read alike, cut off before its name)
export function letteringOf(title) {
  const vol = /^\d{4,6}[.．]\s*[^.．]*(?:版|本|丛书|全集)[.．]\s*([^.．\d]{1,12})[.．]\s*([〇零一二三四五六七八九十百]{1,4})[.．]/.exec(title || '');
  if (vol) return `${vol[1].trim()}·${vol[2]}`;
  const t = (title || '').replace(/\s*[(（][^)）]*[)）]/g, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || title;
  const main = t.split(/\s*[:：]\s*|\s+[—–-]\s+/)[0];
  const cut = main.replace(/^\d{1,3}[\s.．、-]*(?=[㐀-鿿])/, '').replace(/(?:英文|中文|精装|平装)版.*$/, '').replace(/([㐀-鿿])\s*\.?(?:pdf|epub)$/i, '$1').trim();   // (a file's running number, its edition, its kind)
  return cut.length > 1 ? cut : main;
}
// The spine's leather, tooled: gilt rules by its bands, a darker label with the title down it (read
// from the head, as an English binder letters it), the series number at its foot, and, while the
// translation is not done, a fine gold thread up it as far as it has got. w across its round (the
// back board's side at the left), h from head to foot, css px
// A set is bound alike, and bindings differ as a binder's work did: five of them (BIND), by the set or
// the title. Its colour with a label is a skiver of the category's colour, deep and dull (a strip
// of enamel across every book made the cases look painted)
const BIND = ['bands', 'cloth', 'twin', 'blocked', 'panel'];
const skiver = (css) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(css || ''); if (!m) return [26, 13, 10];
  const n = parseInt(m[1], 16), c = [n >> 16, n >> 8 & 255, n & 255], g = c[0] * .3 + c[1] * .59 + c[2] * .11;
  return c.map((v) => Math.round((g + (v - g) * .7) * .27 + 6));
};
function spineArt(w, h, title, o = {}) {
  const s = o.s || Math.min(2, devicePixelRatio || 1), [c, x] = canvas(w, h, s), r = rng(hash(title + 'spine'));
  const kpw = hasBinding(), set = setOf(title) || seriesOf(title), kind = BIND[hash(set + '|binding') % BIND.length];
  const own = o.leather || leatherOf(title), grey = own[0] * .3 + own[1] * .59 + own[2] * .11;
  const rgb = own.map((v) => grey + (v - grey) * .84), wear = r() * .12;               // (no two of a set worn quite alike)
  if (kpw && kind !== 'bands') drawCloth(x, w, h, rgb.map((v) => Math.round(v * .74)));   // (its tile kept by its colour: the wear laid over it)
  else { leather(x, w, h, rgb.map((v) => v * .64), r); grain(x, w, h, 14); }
  x.fillStyle = `rgba(8,5,3,${wear})`; x.fillRect(0, 0, w, h);
  const G = gold(x, 0, 0, w, 0), hair = Math.max(.6, h * .0022), dark = 'rgba(14,9,7,.86)';
  const rule = (f, t = 1) => { x.fillStyle = G; x.fillRect(0, h * f - hair * t / 2, w, hair * t); };
  const rosettes = (f, k = .021) => { if (kpw) bindBand(x, 0, h * f, w, Math.min(w * .36, h * k)); else { rule(f); rule(f + .012); } };
  const fleuron = (cy, sz) => {                          // (a small tool, blind under the gold)
    const drawD = (ox, oy) => {
      x.beginPath(); x.moveTo(ox, oy - sz); x.quadraticCurveTo(ox + sz * .55, oy, ox, oy + sz);
      x.quadraticCurveTo(ox - sz * .55, oy, ox, oy - sz); x.fill();
      x.beginPath(); x.moveTo(ox - sz * .85, oy); x.quadraticCurveTo(ox, oy - sz * .38, ox + sz * .85, oy);
      x.quadraticCurveTo(ox, oy + sz * .38, ox - sz * .85, oy); x.fill();
    };
    x.fillStyle = 'rgba(0,0,0,.5)'; drawD(w / 2 + .5, h * cy + .7); x.fillStyle = G; drawD(w / 2, h * cy);
  };
  const tool = Math.min(w * .22, h * .017);
  if (kpw && kind === 'blocked') { x.fillStyle = dark; for (const [a0, a1] of [[BANDS[0], BANDS[1]], [BANDS[2], BANDS[3]]]) x.fillRect(0, h * (a0 + BANDW), w, h * (a1 - a0 - 2 * BANDW)); }
  // the raised bands (where the spine is modelled raised, BANDS): caught by the light above, dark under;
  // of the leather's own colour: of white, they shone like plated pipes
  const strong = kind === 'bands' || kind === 'panel';
  for (const f of BANDS) {
    const b = h * BANDW * (strong ? 1.15 : .8), g = x.createLinearGradient(0, h * f - b, 0, h * f + b * 1.7), k = strong ? 1 : .45;
    const lit = rgb.map((v) => Math.min(255, v * 1.2 + 26)).join();
    g.addColorStop(0, `rgba(${lit},0)`); g.addColorStop(.25, `rgba(${lit},${.34 * k})`); g.addColorStop(.5, 'rgba(0,0,0,0)');
    g.addColorStop(.72, `rgba(0,0,0,${.42 * k})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, h * f - b, w, b * 2.7);
  }
  // where the title goes, how much of it a label, and the gilding of each
  const at = { bands: [.205, .765], cloth: [.2, .77], twin: [.205, .62], blocked: [.215, .755], panel: [.205, .765] }[kind];
  if (kind === 'bands') { for (const f of BANDS) { rule(f - BANDW * 1.45); rule(f + BANDW * 1.45); } rule(.03, 1.4); rule(.97, 1.4); if (w > 11) { fleuron(.074, tool); fleuron(.154, tool); fleuron(.816, tool); } }
  else if (kind === 'cloth') { rosettes(.045, .024); rosettes(.93, .024); rule(.118, 1.5); rule(.13, .7); rule(.84, .7); rule(.852, 1.5); if (w > 11) fleuron(.16, tool * .9); }
  else if (kind === 'twin') { for (const f of [.035, .965]) { rule(f); rule(f + (f < .5 ? .011 : -.011), .6); } for (const f of BANDS) rule(f, .8); if (w > 11) { fleuron(.075, tool); fleuron(.9, tool * .9); } }
  else if (kind === 'blocked') { rosettes(.07); rosettes(.905); for (const f of BANDS) { rule(f - BANDW * 1.2); rule(f + BANDW * 1.2); } rule(.03); rule(.97); }
  else {
    x.strokeStyle = G; x.lineWidth = hair;
    for (const [a, b] of [[.03, BANDS[0]], [BANDS[0], BANDS[1]], [BANDS[1], BANDS[2]], [BANDS[2], BANDS[3]], [BANDS[3], .97]]) {
      const m = Math.min(w * .1, h * .006), y0 = h * (a + BANDW * 1.4), y1 = h * (b - BANDW * 1.4);
      if (y1 - y0 > m * 3) x.strokeRect(m, y0, w - 2 * m, y1 - y0);
    }
    if (w > 11) { fleuron(.075, tool); fleuron(.154, tool * .8); fleuron(.816, tool * .8); }
  }

  // the title: without the file's kind and the author in brackets; the subtitle left off
  const main = letteringOf(title);
  const latin = !/[㐀-鿿]/.test(main);
  const face = latin ? 'Baskerville, "Libre Baskerville", Georgia, serif' : '"KingHwa_OldSong", "Songti SC", serif';
  const lw = w * .84, lh0 = h * (at[1] - at[0]), room = lh0 - w * .4;
  const width = (t, fs) => { x.font = `${fs}px ${face}`; return x.measureText(t).width; };
  x.textAlign = 'center'; x.textBaseline = 'middle';
  let fs, lines = [main], len;
  if (latin) {
    const words = main.split(' '), most = Math.min(lw * .6, h * .062);
    fs = most; { const f = width(main, fs); if (f > room) fs = fs * room / f; }
    if (fs < lw * .42 && words.length > 1) {             // (long: on two lines, if the spine is wide enough to take them)
      let best = null;
      const f0 = Math.min(lw * .4, h * .05);
      for (let k = 1; k < words.length; k++) {
        const two = [words.slice(0, k).join(' '), words.slice(k).join(' ')], f2 = Math.min(f0, f0 * room / Math.max(width(two[0], f0), width(two[1], f0)));
        if (!best || f2 > best.f) best = { f: f2, two };
      }
      if (best.f > fs * 1.05) { fs = best.f; lines = best.two; }
    }
    fs = Math.max(fs, Math.min(4.2, lw * .8));
    x.font = `${fs}px ${face}`;
    lines = lines.map((l) => { let t = l; while (t.length > 3 && x.measureText(t).width > room * 1.02) t = t.slice(0, -2).trimEnd() + '…'; return t; });
    len = Math.max(...lines.map((l) => x.measureText(l).width));
  } else {
    lines = [...main].slice(0, 14); fs = Math.min(lw * .62, h * .062, room / lines.length / 1.08); len = lines.length * fs * 1.1;
  }
  // (the label as long as its title needs, set a little above the middle as a binder sets it)
  const lh = Math.min(lh0, Math.max(len + Math.min(w * .9, h * .07), lh0 * .3)), ly = h * at[0] + (lh0 - lh) * .4, lx = (w - lw) / 2;
  const label = (X, Y, W, H) => {
    x.fillStyle = kind === 'blocked' ? dark : `rgba(${skiver(o.catColor)},.94)`; x.fillRect(X, Y, W, H);
    x.strokeStyle = G; x.lineWidth = Math.max(.55, Math.min(w * .024, h * .004)); const i = x.lineWidth * 1.4;
    x.strokeRect(X + i, Y + i, W - 2 * i, H - 2 * i);
  };
  if (kind !== 'cloth') label(lx, ly, lw, lh);
  else if (o.catColor && w > 9) { x.fillStyle = `rgba(${skiver(o.catColor)},.9)`; x.fillRect(0, h * .86, w, h * .028); rule(.86, .7); rule(.888, .7); }
  // the round of the back: from the light in front of it to the dark at its joints
  const g = x.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(0,0,0,.5)'); g.addColorStop(.2, 'rgba(0,0,0,.14)'); g.addColorStop(.42, 'rgba(255,240,220,.09)'); g.addColorStop(.75, 'rgba(0,0,0,.16)'); g.addColorStop(1, 'rgba(0,0,0,.55)');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  const pressed = (t, X, Y, f) => {
    const d = Math.max(.35, f * .04);
    x.fillStyle = 'rgba(0,0,0,.6)'; x.fillText(t, X + d, Y + d * 1.3);
    x.fillStyle = gold(x, X, Y - f / 2, X, Y + f / 2); x.fillText(t, X, Y);
  };
  x.font = `${fs}px ${face}`;
  if (latin) {
    x.save(); x.translate(w / 2, ly + lh / 2); x.rotate(Math.PI / 2);
    lines.forEach((l, i) => pressed(l, 0, (i - (lines.length - 1) / 2) * fs * 1.12, fs));
    x.restore();
  } else lines.forEach((ch, i) => pressed(ch, w / 2, ly + lh / 2 + (i - (lines.length - 1) / 2) * fs * 1.1, fs));
  // the number: on a second label under the title's, or at the foot
  if (o.code) {
    const twin = kind === 'twin', fy = twin ? h * .7 : h * .9;
    let f = Math.min(w * .46, h * .032);
    x.font = `${f}px Baskerville, Georgia, serif`;
    const cw = x.measureText(o.code).width; if (cw > w * .74) { f *= w * .74 / cw; x.font = `${f}px Baskerville, Georgia, serif`; }
    if (twin) label(lx, fy - h * .03, lw, h * .06);
    x.font = `${f}px Baskerville, Georgia, serif`;
    if (kind !== 'blocked' && kind !== 'cloth') pressed(o.code, w / 2, fy, f); else pressed(o.code, w / 2, h * (kind === 'cloth' ? .805 : .816), f);
  } else if (w > 11 && kind !== 'twin' && kind !== 'blocked' && kind !== 'cloth') fleuron(.9, tool);
  if (o.progress != null && o.progress < 1) {            // (as far as translated, a thread of gold from the foot)
    const px = w * .91, y1 = h * .975, y0 = y1 - h * .95 * Math.max(.01, o.progress);
    x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(px - 1.1, y1 - h * .95, 1.6, h * .95);
    x.fillStyle = '#f0d487'; x.fillRect(px - .9, y0, 1.2, y1 - y0);
    x.beginPath(); x.arc(px - .3, y0, 1.5, 0, 7); x.fill();
  }
  if (o.sealed) window.Sealed?.spineMark(x, w, h, o.sealed);   // (read to its end: a paper seal at its foot, seal.js; sealed: canvas units to a mm)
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
  const cols = (S.leafCols || []).map((q) => q?.rgb).filter(Boolean);
  const key = cols.length ? `${cols.length}|${cols[0]}|${cols[cols.length >> 1]}` : 'default';
  if (leafTile && leafTile._key === key) return leafTile;
  const W = 256, Hh = 512, [c, x] = canvas(W, Hh, 1), r = rng(77), fallback = paperOf();
  const im = x.createImageData(W, Hh), d = im.data;
  const dust = Array.from({ length: W }, (_, i) => .97 + .03 * Math.sin(i / W * Math.PI * 6 + 1.3) + .02 * Math.sin(i / W * Math.PI * 22));
  let seam = 10 + Math.floor(r() * 14);
  for (let y = 0; y < Hh; y++) {
    const base = cols.length ? cols[Math.floor(y / Hh * cols.length)] : fallback;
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
  if (leafTile) { leafTile.keep = false; leafTile.dispose(); }
  leafTile = texOf(c, { repeat: true }); leafTile.keep = true; leafTile._key = key;
  return leafTile;
}
function paperOf() {
  const near = (S.leafCols || []).slice(0, 20).map((q) => q.rgb);
  return near.length ? [0, 1, 2].map((i) => Math.round(near.reduce((a, b) => a + b[i], 0) / near.length)) : [226, 210, 176];
}
// the headbands' silk (and the bookmark's leather): a colour the book's own
const ribbonHue = (title) => [[150, 26, 38], [28, 70, 52], [40, 52, 110], [170, 120, 40]][hash(title + 'rib') % 4];
// The bookmark: a silk ribbon woven in colours, as Thomas Stevens's of Coventry were (binding.js: a real one's picture), mounted
// on a card, pointed at its foot, a gold tassel on the point. Without its picture (this machine only) a plainer one:
// a stiff Victorian card, leather over board, a pointed arch at its head and a
// notch cut in its foot, tooled in gold. Lying in the book it stands out of the head of the leaves;
// taken out as the book is opened and laid on the table beside it (where the reader shows it too).
// x from the spine, y down the page (as the scene's)
// (all of it in proportion to the page: the reader draws the book smaller or larger with the drawer,
// and the bookmark, a thing on the table beside it, with it: its size, its shadow, its distance from
// the book. And it stays on the side it was laid on: markSides, as the book was opened)
const markSides = new Map();
function markOf(g, cs, title) {
  const silk = markSilk(), bw = g.H * .1, bl = silk ? bw * silk.ribbon.height / silk.ribbon.width : g.H * .46;
  const th = silk ? Math.max(1.6, g.H / 330) : Math.max(.8, g.H / 900), sh = g.H * .012;
  const tl = silk ? bw * silk.tassel.height / silk.tassel.width : 0;      // (its tassel, from just within the point on)
  const stick = bl * .12;
  const inBook = { x: g.W * .64, y: -stick + bl / 2, a: 0 };
  // beside the book, where the window has room: right of it, else left, else above it. (Never on the
  // side the watch lies beside it, deskwatch.js: laid close against the case, it lay under the watch)
  const pad = g.H * .031, kept = window.DeskWatch?.reserve?.(), taken = kept ? kept.side[0] : '';
  const right = innerWidth - g.X - cs.XO, left = g.X - cs.XO;
  // (above it only a book small enough for the card to lie short of the books on the desk beyond it
  // (shelf.js's PILE_Y): by a larger one it lay in them, and is better partly past the window's edge)
  const short = (S.desk?.page?.h || 0) <= 215;
  const above = g.Y + cs.Y0, room = bw + 2 * pad + sh, has = { r: taken !== 'r' && right >= room, l: taken !== 'l' && left >= room, t: short && above >= room };
  // (where it was last laid, if there is still room there: chosen afresh at every layout, it leapt
  // from over the book to beside it as the drawer drew the book smaller, and back)
  let side = title && markSides.get(title);
  if (!side || !has[side]) side = has.r ? 'r' : has.l ? 'l' : has.t ? 't' : taken === 'r' ? 'l' : 'r';
  const aside = side === 'r' ? { x: cs.XO + pad + bw / 2, y: g.H * .42, a: -.05 }
    : side === 'l' ? { x: -cs.XO - pad - bw / 2, y: g.H * .42, a: .05 }
    : { x: g.W * .45, y: cs.Y0 - pad - bw / 2, a: Math.PI / 2 - .04 };
  return { bw, bl, th, tl, pv: sh + tl, inBook, aside, sh, side };
}
// its outline (y down from its head, x from its left edge)
const MARK_UP = .0174;                                 // (the tassel's picture begins so much of its width above the point)
function markPath(p, bw, bl) {
  if (markSilk()) { const y = bl * .892; p.moveTo(0, 0); p.lineTo(bw, 0); p.lineTo(bw, y); p.lineTo(bw * .5, bl); p.lineTo(0, y); p.lineTo(0, 0); return; }
  const a = bw * .62, n = bw * .42;
  p.moveTo(0, bl); p.lineTo(0, a);
  p.quadraticCurveTo(0, a * .3, bw / 2, 0); p.quadraticCurveTo(bw, a * .3, bw, a);
  p.lineTo(bw, bl); p.lineTo(bw / 2, bl - n); p.lineTo(0, bl);
}
function markTex(bw, bl, title) {
  const silk = markSilk();
  const s = Math.min(silk ? 4 : 3, (devicePixelRatio || 1) * 1.5), [c, x] = canvas(bw, bl, s);
  if (silk) {
    x.save(); x.beginPath(); markPath(x, bw, bl); x.closePath(); x.clip();
    x.imageSmoothingQuality = 'high'; x.drawImage(silk.ribbon, 0, 0, bw, bl);
    // (the card's edge under it, turned over a little: light on the side of the light, dark on the other)
    const e = Math.max(.7, bw * .018);
    for (const [dx, dy, col] of [[e, e, 'rgba(255,250,232,.5)'], [-e, -e, 'rgba(40,24,10,.5)']]) {
      x.save(); x.beginPath(); x.rect(-bw, -bw, bw * 3, bl + 2 * bw); x.translate(dx, dy); markPath(x, bw, bl); x.closePath(); x.translate(-dx, -dy);
      x.shadowColor = col; x.shadowBlur = e * s; x.fillStyle = col; x.fill('evenodd'); x.restore();
    }
    x.restore();
    return c;
  }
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
const MARK_EDGE = [176, 146, 92];                      // (the card's own edge, gilt long ago)
function markTassel(bw, tl) {
  const s = Math.min(4, (devicePixelRatio || 1) * 1.5), [c, x] = canvas(bw, tl, s);
  x.imageSmoothingQuality = 'high'; x.drawImage(markSilk().tassel, 0, 0, bw, tl);
  return c;
}
// its shadow lying on the table (pad sh round it, and as much over its head as the tassel is long below its point: its middle the card's)
function markShadow(bw, bl, sh, pv = sh) {
  const s = Math.min(2, devicePixelRatio || 1), [c, x] = canvas(bw + 2 * sh, bl + 2 * pv, s), silk = markSilk();
  if (silk) {
    x.save(); x.filter = `brightness(0) blur(${(sh * .16 * s).toFixed(2)}px) opacity(.62)`;
    x.drawImage(silk.tassel, sh + sh * .1, pv + bl - bw * MARK_UP + sh * .16, bw, pv - sh); x.restore();
  }
  x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = sh * .4 * s; x.shadowOffsetX = 10000 * s; x.shadowOffsetY = sh * .12 * s;
  x.translate(sh - 10000, pv); x.beginPath(); markPath(x, bw, bl); x.closePath(); x.fillStyle = '#000'; x.fill();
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
    const h = Math.max(0, v.z - TABLE_Z);
    low = Math.min(low, h);
    return [v.x - h * L.x / L.z, v.y - h * L.y / L.z, h];
  };
  [sc.right, sc.left].forEach((b, i) => {
    const x = i ? -sc.box.XL : sc.box.XR;
    const [o, a, c, d] = [[0, sc.cs.Y0], [x, sc.cs.Y0], [0, sc.box.Y1], [x, sc.box.Y1]]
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
  u.fade.value = 1 - smooth(sc.H * .15, sc.H * .6, low * sc.rv.m);
  m.visible = u.fade.value > .002;
  m.position.set((box[0] + box[2]) / 2, (box[1] + box[3]) / 2, TABLE_Z + .1);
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
uniform float flatK, flatZ; uniform vec2 flatE;
varying vec2 vUv; varying vec3 vN; varying vec3 vN0; varying vec3 vP;
#ifdef RELIEF
attribute vec3 across, out_; varying vec3 vAcross, vOut;
#endif
#ifdef SAND
attribute vec3 aO; attribute float aB; varying vec3 vO; varying float vB;
#endif
void main() {
  vUv = uv;
#ifdef SAND
  vO = aO; vB = aB;
#endif
  vN = normalize(mat3(modelMatrix) * normal);
#ifdef RELIEF
  vAcross = normalize(mat3(modelMatrix) * across); vOut = normalize(mat3(modelMatrix) * out_);
#endif
  vN0 = rest;                            // (its normal as the reader's picture has it lit: lying flat)
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = vec3(w.x, -w.y, w.z);              // (the window's px, as the lamp has it)
  // (square: what the perspective makes of a height z over the table's plane, a scale about the eye of
  // 1 / (1 - z / D), undone; flatK 1 the whole of it. Seen in ortho, nothing)
  vec4 q = modelViewMatrix * vec4(position, 1.0);
  q.xy = flatE + (q.xy - flatE) * mix(1.0, 1.0 - q.z * flatZ, flatK);
  gl_Position = projectionMatrix * q;
}`;
const litFS = () => `
uniform sampler2D map; uniform vec3 L; uniform float opacity, relative, k, lo, bias, most; uniform vec3 tint;
#ifdef INK
uniform sampler2D ink;
#endif
uniform vec2 occ;
uniform vec3 lqO[8], lqA[8], lqB[8]; uniform float lqN, lqSelf, trans, amb;
uniform float gloss, rough, metal, gild, bump, glassy, lift, sheet, sunK; uniform vec3 f0;
varying vec2 vUv; varying vec3 vN; varying vec3 vN0; varying vec3 vP;
#ifdef RELIEF
uniform sampler2D relief; varying vec3 vAcross, vOut;
#endif
${TISSUE_GLSL}
${lampGLSL()}
${SHELF_GLSL}
${ROOM_GLSL}
${SAND_GLSL}
float lit(vec3 n) { return 1.0 - max(0.0, 1.0 - dot(n, L) / L.z) * k; }
// the leaf in the air (rectangles, window px): how much of the lamp it hides from p, and how much of the day's light (along d)
// (the rectangles' soft edges added, not the greater taken: where two meet the one falls away as the other comes on, to a whole between them; as the
// greater, half of the lamp came through at each joint, a thin bright line in the leaf's shadow that ran about as the leaf turned, the one by the spine most)
float leafHidLamp(vec3 p) {
  float h = 0.0;
  for (int i = 0; i < 8; i++) { if (float(i) >= lqN) break; h = min(1.0, h + lampQuad(p, lqO[i], lqA[i], lqB[i])); }
  return h;
}
float leafHidDir(vec3 p, vec3 d) {
  float h = 0.0;
  for (int i = 0; i < 8; i++) {
    if (float(i) >= lqN) break;
    vec3 n = cross(lqA[i], lqB[i]); float den = dot(n, d);
    if (abs(den) < 1e-4) continue;
    float t = dot(n, lqO[i] - p) / den;
    if (t <= 0.002) continue;
    vec3 q = p + d * t - lqO[i];
    float la = length(lqA[i]), lb = length(lqB[i]), u = dot(q, lqA[i]) / la, v = dot(q, lqB[i]) / lb, w = max(0.07 * t, 0.75);
    h = min(1.0, h + smoothstep(-w, w, u) * smoothstep(-w, w, la - u) * smoothstep(-w, w, v) * smoothstep(-w, w, lb - v));
  }
  return h;
}
// the surface where its picture is tx, turned as n, as rough as rr
vec4 surfaceAt(vec4 tx, vec3 n, float rr) {
  vec4 c = tx;
  // (dyed leather lying face up under the window: its colour multiplied by all the sky and the sun
  // that fall on the desk, a deep red came out pink and a tan orange; it takes about what the felt
  // beside it takes. Only up in the study, and only what faces up: shelved spines as before)
  float hide = step(0.5, gild) * smoothstep(0.5, 0.9, n.z) * (1.0 - camK);
  // (a thing in the room, not the book's own faces, which are lit as the reader's pages: by the light traced
  // through it; bkK none of it, square over the book)
  vec3 wp = vec3(vP.x, -vP.y, vP.z);
  bool bk = relative < 0.5 && camK < 0.999 && baked();
  float bkK = bk ? 1.0 - camK : 0.0;
  vec3 rel = bk ? irrRel(wp, n) : vec3(1.0);
  // (and standing up on the desk, by the window or under the lamps of the cases, too: a bottle green board there came out mint beside its own dark spine.
  // Not in the cases)
  float byWin = bk && gild > 0.5 ? bkK * (1.0 - smoothstep(900.0, 1250.0, irrMm(wp).x)) : 0.0;
  if (byWin > 0.0) {
    float m = max(rel.r, max(rel.g, rel.b)), q = max(0.0, m - 1.1);
    rel *= mix(1.0, (m - q + 0.25 * q / (1.0 + q)) / max(m, 0.01), byWin); hide = max(hide, smoothstep(1.1, 1.7, m) * byWin);
    byWin *= 1.0 - smoothstep(0.3, 0.7, n.z);
  }
  float s = lit(n);
  if (relative > 0.5) s /= max(0.05, lit(normalize(vN0)));
  s = clamp(s, lo, 1.15);
  float leafH = lqN > 0.5 && lqSelf > 0.5 ? (lampS.w > 0.5 ? leafHidLamp(vP) : leafHidDir(vP, normalize(vec3(L.x, -L.y, L.z)))) : 0.0;
  if (lampS.w < 0.5) s *= 1.0 - 0.5 * leafH;
  // (paper lets some of the light through: a leaf standing against the light, its back to it, is not black)
  if (trans > 0.0 && lampS.w < 0.5) s = max(s, trans * clamp(lit(-n) / max(0.05, lit(normalize(vN0))), lo, 1.15));
  // (amb: a leaf in the air takes the room's light — what the walls, the desk and its own other face give back — however it is turned: as dark as a
  // board turned from the lamp, half the page's light and grey, it was another thing from the page it lands as)
  if (amb > 0.0 && lampS.w < 0.5) s = max(s, amb);
  if (lampS.w > 0.5) {
    vec3 nw = vec3(n.x, -n.y, n.z), up = vec3(0.0, 0.0, 1.0), flatP = vec3(vP.xy, vP.z * (1.0 - camK));
    float seen = 1.0 - max(max(occ.x * lampQuad(vP, q0o, q0a, q0b), occ.y * lampQuad(vP, q1o, q1a, q1b)), leafH);
    vec3 reader = lampLight(flatP, up, 1.0);
    vec3 here = relative > 0.5
      ? reader * lampLight(vP, nw, seen) / max(lampLight(vP, normalize(vec3(vN0.x, -vN0.y, vN0.z)), 1.0), vec3(0.05))
      : lampLight(vP, nw, seen);
    // (up at the bookcase, the lamp far below it: the room's own dim light is what shows it, and that
    // comes from one side as by day, so its faces keep their form; none of this on the desk)
    if (trans > 0.0) here = max(here, trans * reader * lampLight(vP, -nw, 1.0) / max(lampLight(vP, normalize(vec3(vN0.x, -vN0.y, vN0.z)), 1.0), vec3(0.05)));
    here = max(here + lampRoom() * (mix(vec3(mix(1.0, s, caseU)), rel, bkK) - 1.0), vec3(0.0));
    if (amb > 0.0) here = max(here, reader * amb);
    c.rgb *= (mix(min(here, vec3(1.15)), reader * s, camK) + lampPool(vP, nw, seen) * (relative > 0.5 ? 0.45 : 1.0)) * tint;
  } else c.rgb *= mix(vec3(s), rel * (0.45 + 0.55 * s), bkK) * tint * studyTint * (1.0 - 0.22 * hide);
  // (its case's own shade is in the traced light)
  float upK = smoothstep(0.5, 0.9, n.z) * (1.0 - camK), shade_ = shelfShade(wp, upK);
#ifdef CASEBACK
  shade_ = mix(shade_, 1.0, bkK);
#else
  shade_ = mix(shade_, 1.0, bkK * 0.65 * (1.0 - upK));
#endif
  // (what is already pale, paper above all, takes little of a sunbeam or of the eye's taking to the
  // dimness: with all of both the open page on the desk burnt to white and its print with it)
  // (the book's own faces are paper all over, ink and foxing too: lit as one, as the reader's pages
  // are under the same light, #roomLight)
  float pale = max(smoothstep(0.42, 0.76, dot(c.rgb, vec3(0.3, 0.6, 0.1)) / max(c.a, 0.01)), step(0.5, relative));
  // (sheet: a sheet of writing paper, taken for paper as a whole, ink and all, however dim it lies)
  pale = max(pale, sheet);
  if (camK < 0.999) {
    vec3 day = (sunLight(wp, n) * sunK + (bk ? vec3(0.0) : skyLight(wp, n) * 2.6)) * (1.0 - 0.85 * hide);
    vec3 night = bk ? irrNight(wp, n) * (1.0 - 0.5 * byWin) * (1.0 - 0.72 * hide) : sconceLight(wp, n) * (1.0 - 0.6 * hide) + shelfLight(wp, n);
    // (in the cases: the top row stands a hand's breadth under the shelf lamps, and red cloth there shone twice as bright as all the rest)
    if (bk && gild > 0.5 && byWin < 0.5) { float m = max(night.r, max(night.g, night.b)), q = max(0.0, m - 1.0); night *= (m - q + 0.35 * q / (0.35 + q)) / max(m, 0.01); }
    vec3 directAdd = (day + deskCandleLight(wp, n) * (1.0 - 0.6 * hide) + night) * (1.0 - camK);
    c.rgb += tx.rgb * directAdd * shade_ * (relative > 0.5 ? 0.1 : mix(1.0, 0.1, pale));   // (relative: the book's own faces)
  }
  // (dyed leather face up, as paper, takes little of the eye's taking to the dimness: all of it and
  // the tan binding glowed orange under the lamp)
  vec3 shown = c.rgb * shade_ * mix(expo, 1.0 + (expo - 1.0) * 0.34, max(pale, 0.85 * hide));
  // (the book's paper, ink and all: the light's doing taken on blank paper's colour and laid over all
  // of it in proportion, as #roomLight and #roomShine lay it over the reader's pages. Bent by the
  // tone curve colour by colour, print came out paler here than there and the paper darker)
  if (relative > 0.5 && roomOff < 0.5) {
    const vec3 blank = vec3(${PAPER.map((v) => (v / 255).toFixed(5)).join(', ')});
    // (as dim as it gets, in the colour of what light there is where the lamp's does not reach: a plain grey there was a cold blue beside the lit page)
    vec3 least = lampS.w > 0.5 ? mix(roomTint / max(dot(roomTint, vec3(0.299, 0.587, 0.114)), 0.01), vec3(1.0), camK) : vec3(1.0);
    // (most: a slide has its paper's white already, and the reader's light only takes from it, deckLit: 1 square over it)
    shown = tx.rgb * clamp(studyTone(blank * shown / max(tx.rgb, vec3(0.002))) / blank, ${DIMMEST.toFixed(3)} * least, vec3(most));
  } else {
    // (metal keeps its colour as it brightens: toned channel by channel, and its glints laid most on the channels with
    // room left, gilding under a candle turned from gold to a pale green)
    float most = max(shown.r, max(shown.g, shown.b));
    shown = mix(studyTone(shown), shown * (studyTone(vec3(most)).r / max(most, 1e-3)), 0.5 * metal);
  }
  // (lift: polished metal by a lit wall mirrors it from underneath, warm while the candles burn,
  // where a lamp's or a flame's light does not reach: without it the wall candles' drip pans were
  // black discs under them)
  if (lift > 0.0) shown += tx.rgb * lift * clamp(0.55 - n.z, 0.0, 1.0) * (vec3(0.5) + vec3(1.0, 0.66, 0.34) * studyNight.x) * (1.0 - camK);
  c.rgb = shown * c.a;
  // (what its polish adds as it is looked at from aside: the room mirrored in leather, gilding, varnish
  // and brass; none of it square over the book, where the reader shows none)
  if (gloss > 0.0 && camK < 0.999) {
    vec3 base = tx.rgb / max(tx.a, 0.01), nn = normalize(n);
    float luma = dot(base, vec3(0.3, 0.6, 0.1));
    if (bump > 0.0) nn = raised(wp, nn, luma * bump);
    float gold = gild * smoothstep(0.3, 0.55, luma) * smoothstep(0.08, 0.22, base.r - base.b), m = max(metal, gold), away = 1.0 - camK;
    // (a metal's own colour in what it mirrors, held to 1 by its brightest channel: channel by channel gold went to a greenish white)
    vec3 own = base * 1.35; own /= max(1.0, max(own.r, max(own.g, own.b)));
    vec3 add = polish(wp, nn, mix(f0, own, m), mix(rr, 0.3, gold)) * gloss * shade_ * shade_ * away;
    c.rgb *= 1.0 - 0.4 * m * away;
    // (glass: what it mirrors added to what shows through it)
    c.rgb += min(add * expo, vec3(1.0)) * (glassy > 0.5 ? vec3(1.0) : max(vec3(c.a) - mix(c.rgb, vec3(max(c.r, max(c.g, c.b))), 0.9 * m), vec3(0.0)));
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
#ifndef SOLID
  if (c.a < 0.004) discard;
#endif
#ifdef TISSUE
  c = tissued(c, vUv);
#endif
#ifdef INK
  // (what the reader has marked on the page — pencil, red ink, a noted line, the selection — laid on its paper as
  // it is on the sheet: multiplied)
  vec4 mk = texture2D(ink, vUv);
  c.rgb *= (1.0 - mk.a) + mk.rgb;
#endif
#ifdef BLOWN
  // (blown glass: seen along its wall at its sides, there is more of it)
  { float e = 1.0 - abs(dot(normalize(vN), toEye(vec3(vP.x, -vP.y, vP.z)))); c *= 1.0 + 9.0 * e * e * e * e; }
#endif
#ifdef SAND
  vec3 sn = vN;
  sandy(c, sn, toEye(vec3(vP.x, -vP.y, vP.z)));
  gl_FragColor = surfaceAt(c, sn, rough) * opacity;
  // (lying open under the flames, its red at its brightest and the rest still rising, it went to a greenish yellow)
  gl_FragColor.gb = min(gl_FragColor.gb, gl_FragColor.r * vec2(0.85, 0.66));
#else
  gl_FragColor = surfaceAt(c, gl_FrontFacing ? vN : -vN, rough) * opacity;
#endif
#endif
}`;
// (solid: its picture has nothing clear in it. Not mixed with what is behind, nothing of it left out: only then does the graphics card shade
// each pixel once, for the nearest thing there, and not every board and spine hidden behind it too: a third of a frame of the study)
function litMat(tex, o = {}) {
  const opaque = !!o.opaque || !!o.solid;
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, L: { value: new THREE.Vector3(0, 0, 1) }, opacity: { value: 1 },
      relative: { value: o.relative ? 1 : 0 }, most: { value: 9 }, k: { value: o.k ?? .55 }, lo: { value: o.lo ?? .3 },
      tint: { value: new THREE.Vector3(1, 1, 1) }, bias: { value: o.bias ?? 0 },
      occ: { value: new THREE.Vector2(...(o.occ || [0, 0])) },
      gloss: { value: o.gloss || 0 }, rough: { value: o.rough ?? .4 }, metal: { value: o.metal || 0 }, gild: { value: o.gild || 0 }, lift: { value: o.lift || 0 }, sheet: { value: o.sheet || 0 }, sunK: { value: o.sunK ?? 1 },
      lqSelf: { value: o.relative ? 1 : 0 }, trans: { value: o.trans || 0 }, amb: { value: o.amb || 0 }, bump: { value: o.bump || 0 }, glassy: { value: o.glass ? 1 : 0 }, f0: { value: new THREE.Vector3(...(Array.isArray(o.f0) ? o.f0 : [1, 1, 1].map(() => o.f0 ?? .04))) },
      relief: { value: o.relief || null }, ink: { value: o.ink || null }, ...(o.tissue ? { ...tissue.TI, ...o.tissue } : {}), ...(o.sand || {}), ...LU },
    defines: { ...(o.relief ? { RELIEF: 1 } : {}), ...(o.ink ? { INK: 1 } : {}), ...(o.tissue ? { TISSUE: 1 } : {}), ...(o.sand ? { SAND: 1 } : {}), ...(o.blown ? { BLOWN: 1 } : {}), ...(o.solid ? { SOLID: 1 } : {}), ...(o.caseBack ? { CASEBACK: 1 } : {}) },
    vertexShader: LIT_VS, fragmentShader: litFS(),
    transparent: !opaque, depthWrite: true, depthTest: true, side: o.side ?? THREE.FrontSide,
    ...(opaque ? { blending: THREE.NoBlending } : {
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    }),
    polygonOffset: !!o.behind, polygonOffsetFactor: o.behind ? 1 : 0, polygonOffsetUnits: o.behind ? 2 : 0,
  });
}
// Only the depth of a face, no colour (its alpha tested, as its picture's worn edge is not there): laid down before the leaves of a jump are drawn, so that
// the lit shader, dear (the lamp's light, the room's, the shelf's), is run once for each pixel the leaves show and not for each of them over another
function depthMat(tex) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, flatK: LU.flatK, flatZ: LU.flatZ, flatE: LU.flatE },
    vertexShader: `uniform float flatK, flatZ; uniform vec2 flatE; varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 q = modelViewMatrix * vec4(position, 1.0);
        q.xy = flatE + (q.xy - flatE) * mix(1.0, 1.0 - q.z * flatZ, flatK);
        gl_Position = projectionMatrix * q;
      }`,
    fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main() { if (texture2D(map, vUv).a < 0.5) discard; gl_FragColor = vec4(0.0); }',
    transparent: true, blending: THREE.NoBlending, colorWrite: false, depthWrite: true, depthTest: true, side: THREE.FrontSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,      // (a little less than the lit leaf's, which is thus never behind its own depth)
  });
}
// (share: the texture of this picture, the same one each time it is asked for, so as to be laid on the card before it is wanted (warmAhead): the true
// book's faces. keep: not let go of with the model that has it, for those of one book that its models share, a few of them: the cover, the back, the turn-in)
const shared = new WeakMap(), kept = [];
const texOfCanvas = new WeakMap();                    // (a canvas drawn again later, a book's own cover come: its texture told)
function texOf(src, o = {}) {
  const hit = o.share && shared.get(src);
  if (hit) return hit;
  const t = new THREE.Texture(src);
  if (src instanceof HTMLCanvasElement) texOfCanvas.set(src, t);
  t.flipY = false;
  t.premultiplyAlpha = !(src instanceof ImageBitmap);          // (the faces' bitmaps are premultiplied)
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = o.mip !== false;
  t.minFilter = o.mip === false ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  if (o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;                                  // (more blurs the text where it is drawn 1:1, at the handoff)
  t.needsUpdate = true;
  if (o.share) {
    shared.set(src, t);
    if (o.keep) {
      t.keep = true; kept.push(t);
      while (kept.length > 12) { const d = kept.shift(); d.keep = false; shared.delete(d.image); d.dispose(); }
    }
  }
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
uniform sampler2D deskWood, deskLeaf; uniform vec4 inset, topAt; uniform float unit, mm, leafMm; uniform vec3 keyL, mouth;
varying vec2 vP;
${lampGLSL()}
${ROOM_GLSL}
${MIRROR_GLSL}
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
// Analytical box-filter coverage for thin inlaid strips over screen-space footprint fw (eliminates far-edge shimmer, ISSUE-07)
float bandAA(float a, float b, float x, float fw) {
  float h = max(0.45, fw * 0.72);
  return clamp((min(x + h, b) - max(x - h, a)) / (2.0 * h), 0.0, 1.0);
}
vec3 velvetAt(vec3 at, float dd, float seen) {
  vec2 e = (vP - vec2(vp.x * 0.5, 0.0)) / vec2(1.2 * vp.x, 0.8 * vp.y);
  float t = clamp(length(e), 0.0, 1.0);
  vec4 c = vec4(mix(vec3(64.0, 28.0, 38.0), vec3(46.0, 22.0, 29.0), t) / 255.0, 1.0);   // (style.css, body)
  c = over(texture2D(t2, vP / s2), c);
  c = over(texture2D(t1, vP / s1), c);
  c = over(texture2D(t0, vP / s0), c);
  c.rgb *= 1.0 - 0.45 * exp(min(dd, 0.0) / 3.0);
  c.rgb *= mix(vec3(0.84, 0.82, 0.81), vec3(1.0), camK);   // (the study's own light is full on it)
  vec3 wpT = vec3(vP.x, -vP.y, tableZ), upT = vec3(0.0, 0.0, 1.0);
  bool bk = camK < 0.999 && baked();
  vec3 rel = bk ? mix(vec3(1.0), irrRel(wpT, upT), 1.0 - camK) : vec3(1.0);
  if (lampS.w > 0.5) c.rgb *= lampTable(vec3(vP, tableZ * (1.0 - camK)), seen) + lampRoom() * (rel - 1.0) + lampPool(vec3(vP, tableZ), upT, seen);
  else c.rgb *= studyTint * rel;
  if (camK < 0.999) {
    vec3 wpV = vec3(vP.x, -vP.y, tableZ);
    c.rgb += c.rgb * (sunLight(wpV, vec3(0.0, 0.0, 1.0)) * 0.55 + deskCandleLight(wpV, vec3(0.0, 0.0, 1.0)) * 0.75 + (bk ? irrNight(wpV, upT) * 0.6 : sconceLight(wpV, upT) * 0.25 + skyLight(wpV, upT) * 1.15)) * (1.0 - camK);
  }
  return studyTone(c.rgb * expo);
}
void main() {
  vec2 q = vec2(max(inset.x - vP.x, vP.x - inset.z), max(inset.y - vP.y, vP.y - inset.w));
  float d = max(q.x, q.y), dd = d / (2.0 * unit);
  float fw = max(0.35, fwidth(dd));
  vec3 at = vec3(vP, tableZ);
  float seen = lampS.w > 0.5 ? 1.0 - max(lampQuad(at, q0o, q0a, q0b), lampQuad(at, q1o, q1a, q1b)) : 1.0;
  // Pure velvet interior (zero cost & pixel-exact in orthographic reading view camK = 1)
  if (dd <= -fw * 0.75 || (camK > 0.99 && d <= 0.0)) {
    gl_FragColor = vec4(velvetAt(at, dd, seen), 1.0) * opacity;
    return;
  }
  // the walnut desk about it: the grain along each side of the moulding, mitred at its corners
  bool side = q.x > q.y, frame = dd < 38.0;
  // beyond it the top as a cabinet maker of the time veneered it: leaves cut one after another from one log, laid front to back and each turned
  // over against the last (their figure matched, as the pages of an open book); about them a band with its grain square to the edge, and a
  // line of box let in between. All at their own size: 1 m of the sheet's length
  vec2 rim = vec2(min(vP.x - topAt.x, topAt.z - vP.x), min(vP.y - topAt.y, topAt.w - vP.y)) / mm;
  bool rimX = rim.x < rim.y;
  float re = min(rim.x, rim.y), rw = max(0.2, fwidth(re));
  float band = 1.0 - smoothstep(-0.7, 0.7, (re - 48.0) / rw);
  vec2 g = frame ? vec2(side ? vP.y : vP.x, max(d, 0.0) + 640.0 * mm) / mm : vec2(re + 210.0, rimX ? vP.y / mm : vP.x / mm);
  vec3 base = texture2D(deskWood, g / 1000.0).rgb;
  if (!frame) {
    vec3 leaf = texture2D(deskLeaf, vec2((vP.y - topAt.y) / (1000.0 * mm), abs(vP.x - vp.x * 0.5) / (leafMm * mm))).rgb;
    base = mix(leaf, base, band);
    base = mix(base, vec3(0.05, 0.03, 0.018), max(bandAA(47.3, 48.0, re, rw), bandAA(50.6, 51.3, re, rw)));
    base = mix(base, vec3(0.36, 0.25, 0.13), bandAA(48.0, 50.6, re, rw));
  }
  vec2 outw = side ? vec2(vP.x < inset.x ? -1.0 : 1.0, 0.0) : vec2(0.0, vP.y < inset.y ? 1.0 : -1.0);
  // Derivative-filtered moulding slope & brass inlay so grazing far edges stay silky-smooth (ISSUE-07)
  float ddCl = max(dd, 0.0);
  float stepD = clamp(fw * 0.72, 0.35, 3.2);
  float slope = (mould(ddCl + stepD) - mould(max(0.0, ddCl - stepD))) / (stepD + min(ddCl, stepD) + 1e-4);
  slope *= 1.0 - smoothstep(1.2, 5.2, fw) * 0.52;
  vec3 wp = vec3(vP.x, -vP.y, tableZ), n = normalize(vec3(-slope * outw, 1.0));
  float ao = 1.0 - 0.42 * bandAA(18.5, 22.5, ddCl, fw) - 0.35 * exp(-ddCl / max(1.2, fw * 0.7)) - 0.25 * bandAA(35.5, 41.0, ddCl, fw);
  float brass = bandAA(42.5, 44.5, ddCl, fw);
  vec3 col = mix(base, vec3(0.34, 0.25, 0.12), brass) * ao;   // (a metal: dark but for what it mirrors)
  float s = clamp(1.0 - max(0.0, 1.0 - dot(n, keyL) / keyL.z) * 0.65, 0.3, 1.25);
  bool bk = camK < 0.999 && baked();
  vec3 rel = bk ? irrRel(wp, n) : vec3(1.0);
  if (lampS.w > 0.5) {
    vec3 here = lampLight(at, vec3(n.x, -n.y, n.z), seen);
    col *= min(max(here + lampRoom() * ((bk ? rel : vec3(mix(1.0, s, caseU))) - 1.0), vec3(0.0)), vec3(1.4)) + lampPool(at, vec3(n.x, -n.y, n.z), seen);
  } else col *= (bk ? rel * (0.45 + 0.55 * s) : vec3(s)) * studyTint;
  col += mix(base, vec3(0.42, 0.32, 0.16), brass) * ao * (sunLight(wp, n) + deskCandleLight(wp, n) + (bk ? irrNight(wp, n) * 0.8 : sconceLight(wp, n) * 0.28 + skyLight(wp, n) * 2.0)) * (1.0 - camK);
  col = studyTone(col * expo);
  vec3 F, add;
  float farRough = smoothstep(0.65, 3.8, fw) * 0.36;
  add = sheen(wp, n, mix(vec3(0.05), vec3(0.74, 0.56, 0.3), brass), min(0.88, mix(0.22, 0.38, brass) + farRough), F);
  // (the room itself in it, where the top is flat; the brass and the moulding's turns keep the common one)
  float mk = mirK * (1.0 - brass) * (1.0 - smoothstep(0.04, 0.3, abs(slope)));
  if (mk > 0.0) {
    float grainy = dot(base, vec3(0.3, 0.6, 0.1)) - 0.16;
    add = mix(add, F * 1.8 * mirrorAt(wp, vec2(0.0, grainy * 0.012), 1.2), mk);
  }
  // (its grain showing in the lamp's image: the wood under the varnish a little uneven)
  if (lampS.w > 0.5) add += F * lampTint * vec3(6.6, 5.6, 4.2) * (1.0 - 0.7 * brass) * lampImage(wp, n, min(0.6, mix(0.07, 0.25, brass) + farRough * 0.5)) * clamp(1.0 + 2.5 * (dot(base, vec3(0.3, 0.6, 0.1)) - 0.2), 0.65, 1.3) * seen;
  add *= (1.0 - camK) * ao;
  col += min(add * expo, vec3(1.0)) * (1.0 - col);
  // Smooth anti-aliased edge blend right along the velvet/moulding seam (eliminates far-edge stairstep shimmer!)
  if (dd < fw * 0.75) {
    float edgeT = smoothstep(-fw * 0.65, fw * 0.65, dd);
    col = mix(velvetAt(at, dd, seen), col, edgeT);
  }
  gl_FragColor = vec4(col, 1.0) * opacity;
}`;
// the room in the desk's polish, drawn before the frame that shows it (mirror.js). Not the bookcases (behind the eye's
// side and thousands of draws), nor what lies flat on the velvet, nor the shadows laid on the desk itself
// (whether any of a flat thing is in the picture: standing before the bookcases, no desk is)
const _seen = new THREE.Matrix4();
const _part = [0, 0, 1, 1], _all = new THREE.Matrix4();              // (_part: where on the window it is, x0 y0 x1 y1, 0..1)
function inSight(mesh) {
  mesh.updateWorldMatrix(true, false);
  _seen.multiplyMatrices(R.cam.projectionMatrix, R.cam.matrixWorldInverse).multiply(mesh.matrixWorld);
  let p = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].map(([x, y]) => new THREE.Vector4(x, y, 0, 1).applyMatrix4(_seen));
  // (what is left of it cut by each side of the picture in turn)
  for (const d of [(v) => v.w - 1e-3, (v) => v.w - v.x, (v) => v.w + v.x, (v) => v.w - v.y, (v) => v.w + v.y]) {
    p = p.flatMap((v, i) => { const n = p[(i + 1) % p.length], a = d(v), b = d(n), cut = a * b < 0 ? [v.clone().lerp(n, a / (a - b))] : []; return a >= 0 ? [v, ...cut] : cut; });
    if (!p.length) return false;
  }
  const xs = p.map((v) => v.x / v.w * .5 + .5), ys = p.map((v) => v.y / v.w * .5 + .5);
  _part[0] = Math.min(...xs); _part[1] = Math.min(...ys); _part[2] = Math.max(...xs); _part[3] = Math.max(...ys);
  return true;
}
let mirFrame = 0, mirAt = -9, idling = false;
const mirSeen = new THREE.Matrix4();
function mirrorDesk(study, u) {
  const k = study && tableMesh ? smooth(.4, .9, u) : 0;
  mirUniforms.mirK.value = 0;                          // (its own desk is not in it)
  mirFrame++;
  if (k < 1e-3 || !inSight(tableMesh)) return;
  // (up in the study every other frame: read by where the desk was seen then, it is right but for a hair of parallax)
  // (and nothing moving but the clouds, or the flames: ambient, those frames come 11 or 20 a second, and what the polish shows changes far more slowly)
  const skip = !idling || !mirSeen.equals(R.cam.matrixWorld) ? 1 : phase(performance.now()) < .68 ? 3 : 8;
  if (browsing && u > .999 && mirFrame - mirAt <= skip) { mirUniforms.mirK.value = k; return; }
  const hide = [tableMesh, R.vig, scene?.root, scene?.cast, shelf.grp.children[0], shelf.crystals?.grp, watch?.group?.(), ...['lens', 'notes'].map((id) => shelf.deskThings?.get(id)?.g)];
  for (const top of R.scene.children) {
    if (hide.includes(top)) continue;
    for (const g of top === shelf.grp ? top.children : [top]) if (!hide.includes(g)) g.traverse((o) => { if (o.userData.isShadow) hide.push(o); });
  }
  drawMirror(R.gl, R.scene, R.cam, tableMesh.position.z, LU.camPos.value, hide, _part);
  mirAt = mirFrame; mirSeen.copy(R.cam.matrixWorld);
  mirUniforms.mirK.value = k;
}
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
// between (k) it is no mixture of the two: the two matrices, blended element by element, are one
// pinhole again, the eye D / (1 - k) over the window's plane and the lens zoom (1 - k) + k (a dolly
// zoom: the window's plane keeps its scale, only its depth is seen more or less), and that is how it
// is written here (pinhole). k = 1: the eye at infinity, nothing of depth.
const EYE = { x: 0, y: 0 };
// where one looks from, risen over what is read: over its middle. At once while that is not seen (square over the page, or standing before
// the window or the cases), else gone over to with the next moves (tween): a deck lies further right than a book, and the desk started
// aside as the one was taken up after the other
let eyeWay = null;
function eyeOver(g) {
  EYE.y = innerHeight * .6;
  eyeWay = EYE.x && mounted && cam.k < 1 && cam.u < 1 && Math.abs(g.X - EYE.x) > .5 ? { from: EYE.x, to: g.X, ms: 0 } : null;
  if (!eyeWay) EYE.x = g.X;
}
function eyeStep(dt) {
  if (!eyeWay) return;
  const t = Math.min(1, (eyeWay.ms += dt) / 900);
  EYE.x = eyeWay.from + (eyeWay.to - eyeWay.from) * inout(t);
  if (t === 1) eyeWay = null;
}
// the pinhole of a view (zoom, k, D): 1 / its distance from the window's plane (0: orthographic), its lens
const pinhole = (zoom, k, D) => ({ invD: (1 - k) / D, z: (1 - k) * zoom + k });
function project(cam, zoom, k, eye = [EYE.x, EYE.y], D = innerHeight * 2.6) {
  const Wv = innerWidth, Hv = innerHeight, zr = 6000;
  const ax = 2 * eye[0] / Wv - 1, ay = 1 - 2 * eye[1] / Hv, { invD, z } = pinhole(zoom, k, D);
  cam.projectionMatrix.set(
    2 / Wv, 0, -ax * invD, ax * z - (ax + 1),
    0, 2 / Hv, -ay * invD, ay * z + (1 - ay),
    0, 0, -1 / zr, 0,
    0, 0, -invD, z);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
}

// the study's light as the eye takes it: gathered a little left of the middle, falling off into the
// room's corners (cam.u: none of it over the reader)
function vignette() {
  const m = new THREE.ShaderMaterial({
    uniforms: { k: { value: 0 }, view: { value: new THREE.Vector2(1, 1) }, off: { value: new THREE.Vector2() } },   // (off: drawn is a part of the view)
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform float k; uniform vec2 view, off;
      void main() {
        vec2 at = gl_FragCoord.xy + off, q = at / view, e = (q - vec2(0.44, 0.53)) / vec2(0.74, 0.7);
        vec3 v = mix(vec3(1.0, 0.99, 0.965), vec3(0.47, 0.42, 0.41), smoothstep(0.32, 1.14, length(e)));
        float n = fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;   // (dithered)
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
// (the scene can draw no desk behind the reader — no WebGL, no library: deskwatch.js then draws its watch over the pages itself; else never)
let deskGone = false;
// (the card lost, all that was on it with it, and most of the pictures it was made from let go of: the page loaded anew, where it was;
// not again and again if the card is lost again at once)
function anew() {
  try { const t = +sessionStorage.getItem('cardLost') || 0; if (Date.now() - t < 60000) return; sessionStorage.setItem('cardLost', Date.now()); location.reload(); } catch { /* (as it is) */ }
}
function renderer() {
  if (R && !R.gl.getContext().isContextLost()) return R;
  if (R) anew();
  const c = document.createElement('canvas');
  c.className = 'bk-scene';
  let gl;
  try {
    // (no samples of the window's own: the scene is drawn into post.js's targets, which have theirs, and laid on the window as one picture; four a pixel
    // for that were 170 MB on a dense screen)
    gl = new THREE.WebGLRenderer({ canvas: c, antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  } catch (e) { console.warn('book: WebGL', e); deskGone = true; window.DeskWatch?.wake(); return null; }
  c.addEventListener('webglcontextrestored', anew);
  gl.outputColorSpace = THREE.LinearSRGBColorSpace;
  gl.setClearColor(0x000000, 0);
  gl.sortObjects = true;
  gl.debug.checkShaderErrors = PROBE;              // (checked, every new shader is waited for)
  const cam = new THREE.Camera();
  cam.matrixAutoUpdate = false; cam.matrixWorldAutoUpdate = false;
  const scene = new THREE.Scene();
  R = { gl, c, cam, scene, table: null, vig: vignette() };
  // (by the pixels of what is drawn into: while the view moves fast the scene is a smaller picture (post.js, LOW), and by the window's
  // size the vignette lay off its middle there, and the light on an open book stepped as the camera came to rest)
  R.vig.onBeforeRender = (gl) => {
    if (R.vig.userData.part) return;
    const t = gl.getRenderTarget(), v = R.vig.material.uniforms.view.value;
    if (t) v.set(t.width, t.height); else gl.getDrawingBufferSize(v);
  };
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
// (blank: a side with no page counted too, the first or last of a book)
// a sheet's rect as laid out: Zoom.rect, and the true book's map of it onto the model's page (trueApply) undone
function lrect(el) {
  const r = Zoom.rect(el), t = el._tb;
  return t ? new DOMRect(r.left - t.tx, r.top - t.ty, r.width / t.s, r.height / t.s) : r;
}
// a deck's top sheet as laid out: where its middle and its head are, and how high it is (the desk's middle is the sheet's, as a book's is its spine's)
function deckGeom() {
  const sh = document.querySelector('#pagebox > .row:not(.turning) .sheet:not(.blank)');
  if (!sh) return null;
  const r = lrect(sh), dpr = devicePixelRatio || 1, snap = (v) => Math.round(v * dpr) / dpr;
  return { X: snap(r.left + r.width / 2), Y: snap(r.top), W: r.width, H: r.height };
}
// a side's page and its stack's box on whole device pixels (app.js baseRect), the page as laid out (lrect: the true book's map undone).
// Taken from the page where the map has moved it, the box came out a few pixels too big, settling over the length of a move: the
// model was made anew as often as the box was measured, with the map and without it, and each time shaders and all (the fill's)
function baseOf(side) {
  const row = document.querySelector(side === 'l' ? '#pagebox > .row:not(.turning)' : '#trans > .row:not(.turning)');
  const sh = row?.querySelector(side === 'l' ? '.sheet.verso:not(.blank)' : '.sheet.recto:not(.blank)');
  if (!sh) return null;
  const rs = [lrect(sh)];
  const svg = row.querySelector(':scope > .edges > svg');
  if (svg) rs.push(Zoom.rect(svg));
  const dpr = devicePixelRatio, lo = (v) => Math.floor(v * dpr + 1e-6) / dpr, hi = (v) => Math.ceil(v * dpr - 1e-6) / dpr;
  const x0 = lo(Math.min(...rs.map((r) => r.left))), y0 = lo(Math.min(...rs.map((r) => r.top)));
  const x1 = hi(Math.max(...rs.map((r) => r.right))), y1 = hi(Math.max(...rs.map((r) => r.bottom)));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
function spread(blank = false) {
  const not = blank ? '' : ':not(.blank)';
  const vs = document.querySelector(`#pagebox > .row:not(.turning) .sheet.verso${not}`);
  const rs = document.querySelector(`#trans > .row:not(.turning) .sheet.recto${not}`);
  if (!vs || !rs) return null;
  const a = lrect(vs), b = lrect(rs);               // (as laid out, whatever the zoom and the true book's map)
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
    vb: local(baseOf('l')), rb: local(baseOf('r')), vp: paper(vs), rp: paper(rs) };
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
    if (Math.abs(e0) < 1.5) for (const f of MARGIN) xs.add(-side * HID * f);
    const X = [...xs].sort((a, b) => a - b), P = [], U = [], I = [];
    X.forEach((x, i) => {
      P.push(x, -y0, 0, x, -y1, 0); U.push(...uv(x, y0), ...uv(x, y1));
      if (i) { const a = 2 * i - 2; I.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    geo.setIndex(I); geo.computeVertexNormals();
    shapes.push([geo, Float32Array.from(P), null, uv]);
    const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; return m;
  };
  const shapes = [];                                      // [geometry, as the reader draws it, square (or the same)]
  // (the binding margin drawn, the most a leaf takes into the gutter: from where it lies down to
  // where it is sewn, as deep as the thicker side, the book lying open with both its boards on the
  // table, the thinner side's pages the lower; past that the leaf is at its sewing, leafPoint)
  const HID = 16 + 2.5 * Math.max(o.Tz, o.To || 0);
  // (its text as sharp seen aslant as the reader's: a finer mipmap than the GPU would pick, the
  // text a smear of grey, too bold, otherwise. Drawn 1:1 the same)
  const top = strip(left, left + pw, 0, ph, (x, y) => [(x - left) / pw, y / ph], litMat(o.texs.face, { relative: true, bias: -.7, ink: o.texs.ink, tissue: o.texs.tissue }));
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
      litMat(solidTex(o.paper), { relative: true, behind: true, opaque: true }));
    pap.material.polygonOffsetFactor = 2; pap.material.polygonOffsetUnits = 4;
    pap.renderOrder = o.order + .8;
    grp.add(pap);
  }
  // its stack: the bevel the reader draws, as the sloping sides of the block. The outline's points:
  // 0 the page's outer top corner, 1 the stack's outer top, 2 its outer bottom, 3 its foot's outer
  // end, 4 the foot's middle, 5 the spine's foot, 6 the page's outer bottom corner.
  let Tz = 1.5, leafy = null, wall = null;
  const morphs = shapes, boardEdges = [];             // (boardEdges: the board's vertices at the spine, moved out to J)
  const boardRims = [];                               // (and those at its fore-edge and its foot, which close in shut)
  const rimOf = (geo) => {
    const p = geo.attributes.position.array, n = p.length / 3, all = Array.from({ length: n }, (_, i) => i);
    return [geo, all.filter((i) => Math.abs(p[i * 3]) > 3), all.filter((i) => Math.abs(p[i * 3 + 1] + o.cs.Y1) < .01)];
  };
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
    // (the foot goes on past the spine's line, as the leaves do: down into the gutter to where each
    // is sewn, bendAll. Stopped at the line, the block stood hollow there seen aslant: into the
    // spine's leather, the headband a loose hoop over the hole)
    const cols = runs.map(([tp, bt, n], ri) => [...Array.from({ length: n + 1 }, (_, i) => [along(tp, i / n), along(bt, i / n)]),
      ...(ri === 2 ? MARGIN.map((f) => { const m = [-side * HID * f, out[5][1]]; return [m, m]; }) : [])]);
    const P = [], U = [], I = [], SQ = [], margin = [];
    for (const [ri, col] of cols.entries()) {
      const s0 = P.length / 3;
      const concave = ri === 0 ? Math.min(4.2, Tz * .15) : 0;   // (rounded-back book: fore-edge curves gently inward when shut)
      for (const [i, [a, b]] of col.entries()) {
        if (side * a[0] < 0) margin.push(...Array.from({ length: ROWS + 1 }, (_, k) => P.length / 3 + k));
        for (let k = 0; k <= ROWS; k++) {
          const f = k / ROWS, pt = lerp(a, b, f);
          P.push(pt[0], -pt[1], -Tz * f); U.push(...uvOf(pt[0], pt[1], base));
          SQ.push(a[0] - side * concave * Math.sin(Math.PI * f), -a[1], -Tz * f);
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
    geo.userData.margin = margin;
    morphs.push([geo, Float32Array.from(P), Float32Array.from(SQ)]);
    const bev = new THREE.Mesh(geo, litMat(o.texs.under, { relative: true })); bev.frustumCulled = false;
    bev.renderOrder = o.order;
    grp.add(bev);
    wall = bev;
    // the same sides with the leaves' edges on them, over the reader's picture of them while the
    // block stands square (not pressed): faded off as it is pressed flat (leafy.uniforms.opacity)
    const edgeUV = [];
    for (const col of cols) for (const [a] of col) for (let k = 0; k <= ROWS; k++) edgeUV.push((a[0] + a[1]) / 240, Tz * k / ROWS * 3 / 512);
    leafy = { geo, uv: new THREE.Float32BufferAttribute(edgeUV, 2), order: o.order, fore: runs[0][2] * ROWS * 6 };
    // under it all, its board: the case's, a rectangle larger than the leaves all round but the
    // spine (caseOf), made as it lies open
    const cs = o.cs, Xo = side > 0 ? cs.XR : cs.XL, foot = [[0, cs.Y0], [side * Xo, cs.Y0], [side * Xo, cs.Y1], [0, cs.Y1]];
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
      const m = new THREE.Mesh(g2, litMat(tex, { k: .7, lo: .25, opaque: true, ...(flip ? LEATHER : {}) })); m.frustumCulled = false; return m;
    };
    const boardBottom = slab(-Tz - B, o.texs.board, true); boardBottom.renderOrder = o.order;
    // its inside, seen round the leaves (its squares): drawn as the reader draws it (caseLook)
    const boardTop = slab(-Tz - .05, o.texs.turn, false); boardTop.renderOrder = o.order - .5;
    const spineIdx = (geo) => { const p = geo.attributes.position.array, r = []; for (let i = 0; i < p.length / 3; i++) if (Math.abs(p[i * 3]) < 3) r.push(i); return r; };
    boardEdges.push([boardBottom.geometry, spineIdx(boardBottom.geometry)], [boardTop.geometry, spineIdx(boardTop.geometry)]);
    boardRims.push(rimOf(boardBottom.geometry), rimOf(boardTop.geometry));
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
    const em = new THREE.Mesh(eg, litMat(o.texs.boardEdge, { k: .7, lo: .25, side: THREE.DoubleSide, opaque: true, ...LEATHER })); em.frustumCulled = false;
    em.renderOrder = o.order;
    grp.add(em);
    boardEdges.push([eg, spineIdx(eg)]);
    boardRims.push(rimOf(eg));
    // its head: the pages' edges seen square (hidden in the reader: it slopes in under the block)
    // (in columns: its top edge follows the page down into the gutter)
    const HP = [], HQ = [], HU = [], HI = [];
    const fs = [...nearSpine.map((x) => Math.abs(x) / Math.abs(out[0][0])).filter((f) => f < 1),
      ...Array.from({ length: 9 }, (_, j) => (RC + (Math.abs(out[0][0]) - RC) * j / 8) / Math.abs(out[0][0]))]
      .filter((f, i, a) => f <= 1 && (i === 0 || f > a[i - 1] + 1e-6));
    // (negative: in the binding margin, down to where each leaf is sewn, as the foot)
    fs.unshift(...[...MARGIN].reverse().map((f) => -f * HID / Math.abs(out[0][0])));
    const hm = [];
    for (let i = 0; i < fs.length; i++) {
      const f = fs[i];
      for (let k = 0; k <= ROWS; k++) {
        const r = k / ROWS, g_ = Math.max(0, f);
        if (f < 0) hm.push(HP.length / 3);
        HP.push(out[0][0] * f + (out[1][0] - out[0][0]) * g_ * r, out[1][1] * g_ * r * -1, -Tz * r);
        HQ.push(out[0][0] * f, 0, -Tz * r);
        HU.push(Math.abs(f), r);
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
    hg.userData.margin = hm;
    morphs.push([hg, Float32Array.from(HP), Float32Array.from(HQ)]);
    const head = new THREE.Mesh(hg, litMat(o.texs.head, { k: .6, lo: .3, side: THREE.DoubleSide, opaque: true }));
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
  // The head and foot (and the fore-edge's ends) stop at the leaves' back: under its arch is the
  // hollow. A thick book open near an end arches further out from the spine than its deepest leaves
  // take to lie flat, and their flat parts ran in under the back, closing the hollow with paper
  // (only as the book comes down open: shut or half turned, the back is no arch under the leaves)
  const overBack = (p, sp, w0) => {
    const w = w0 * smooth(.7, 1, sp.open);
    if (w < 1e-3) return;
    const q = Array.from({ length: DN + 1 }, (_, j) => sp.at(Tz * j / DN)).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < p.length; i += 3) {
      const x = side * p[i];
      if (x <= q[0][0] || x >= q[DN][0]) continue;
      let j = 1;
      while (j < DN && q[j][0] < x) j++;
      const a = q[j - 1], c = q[j], z = a[1] + (c[1] - a[1]) * (x - a[0]) / ((c[0] - a[0]) || 1);
      if (z > p[i + 2]) p[i + 2] += (z - p[i + 2]) * w;
    }
  };
  // the board's edge at the spine: where the spine's leather turns round it (J out from the spine)
  let msp = null;
  const shape = (u, sp, box) => {
    const w = sp ? sp.w : 0;
    msp = sp;
    tab = w > 1e-4 ? Array.from({ length: DN + 1 }, (_, j) => bendAt(sp, Tz * j / DN)) : null;
    arcs = tab ? tab.map((b) => leafArc(b, XB)) : null;
    for (const [geo, a, b, uvf] of morphs) {
      const p = geo.attributes.position.array;
      for (let i = 0; i < p.length; i++) p[i] = b ? a[i] + (b[i] - a[i]) * u : a[i];
      // (not bent at all, a block's side stops at the spine's line)
      if (!tab) for (const i of geo.userData.margin || []) p[i * 3] = 0;
      // (lit as the reader's picture is where it lies as drawn; bent, lit by how it turns from that)
      geo.computeVertexNormals();
      const n = geo.attributes.normal.array;
      if (!geo.attributes.rest) geo.setAttribute('rest', new THREE.Float32BufferAttribute(n.length, 3));
      geo.attributes.rest.array.set(n); geo.attributes.rest.needsUpdate = true;
      if (tab) {
        bendAll(p, w);
        if (b) overBack(p, sp, w);
        geo.computeVertexNormals();
        // (the page's face, and what lies under it: lit as the reader's picture is, bent or not: the
        // reader shows it bent too, its picture's own shading by the gutter on it)
        if (!b) geo.attributes.rest.array.set(geo.attributes.normal.array);
      }
      // (the page's picture on it as the reader draws it, gutterRamp; flat, as it was laid on)
      if (uvf) {
        const t = geo.attributes.uv.array;
        for (let i = 0, k = 0; i < p.length; i += 3, k += 2) {
          const dd = side * a[i], seen = tab ? Math.max(dd, gutterRamp(side * p[i], XB)) : dd;
          t[k] = uvf(side * seen, -a[i + 1])[0];
        }
        geo.attributes.uv.needsUpdate = true;
      }
      geo.attributes.position.needsUpdate = true;
    }
    const J = sp ? sp.J : 0;
    if (box) for (const [geo, fore, foot] of boardRims) {
      const p = geo.attributes.position.array;
      for (const i of fore) p[i * 3] = side * (side > 0 ? box.XR : box.XL);
      for (const i of foot) p[i * 3 + 1] = -box.Y1;
    }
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
  return { grp, top, Tz, x0, foot: H, shape, lift, edges: boardEdges, wall };
}

// the true book's layer for what the reader marks on a page, one for a page's size: given from model to model (a picture of the page's size, each
// a quarter of a hundred MB on the card, as the new spread's model is made for the turn to it, before the old one is let go of)
const inkPool = [];
function inkNew(pw, ph) {                            // (pw, ph: a face's pixels)
  const dpr = devicePixelRatio || 1, [c, x] = canvas(pw / dpr, ph / dpr, dpr), tex = texOf(c, { mip: false });
  tex.keep = true;
  return { c, x, tex, drew: false };
}
function takeInk(pw, ph) {
  const i = inkPool.findIndex((e) => e.c.width === Math.max(1, Math.round(pw)) && e.c.height === Math.max(1, Math.round(ph)));
  return i >= 0 ? inkPool.splice(i, 1)[0] : inkNew(pw, ph);
}
function giveInk(e) {
  inkPool.push(e);
  while (inkPool.length > 6) { const d = inkPool.shift(); d.tex.keep = false; d.tex.dispose(); }
}

// (of the open book's spine: its number, its category's band, how far it is translated, its paper seal if it is read to its end)
const spineLook = (book, H, half) => ({ code: codeOf(book.origin || book.source), catColor: shelf?.byId.get(book.id)?.e.catColor, progress: half, sealed: window.Sealed?.has(book.id) ? H / pageHigh(book) : 0 });
// a book sealed, or its seal taken off: its spine painted again, on the book lying open and on the one in its place in the study
function sealSpine(id) {
  const sc = lying;
  if (sc?.book.id === id && R) {
    const half = sc.book.pages?.length && sc.book.total && sc.book.pages.length < sc.book.total ? sc.book.pages.length / sc.book.total : null;
    const u = sc.spineMesh.material.uniforms.map, was = u.value;
    u.value = texOf(spineArt(Math.max(8, (sc.right.Tz + sc.left.Tz + 2 * B) * 1.09), sc.cs.YS - sc.cs.Y0, sc.book.title, spineLook(sc.book, sc.H, half)));
    was.dispose();
  }
  shelf?.reseal(id);
  if (browsing) { deskFrame(true); wake(); ambient(); } else if (deskUp) redesk();
}
// ---- the wax seal coming to the page and going from it (seal3d.js the things, seal.js when and where)
let seal3d = null;
function seal3dMade() {
  return (seal3d ||= makeSeal3d({ litMat, texOf, canvas, LU, draw: () => deskFrame(true),
    page: (side) => {
      const sc = lying;
      if (!(sc?.live && !sc.held && !mounted && deskUp && !leafUp() && !cur && !browsing && document.body.classList.contains('bk-true'))) return null;
      const b = side ? sc.right : sc.left;
      return { grp: b.grp, top: b.top, W: sc.W, H: sc.H, X: side ? 0 : sc.g.vx, pic: sc.pics?.[side ? 'recto' : 'verso'] };
    },
    light: () => { const l = LU.lampS.value; return { room: new THREE.Vector3(-.4, -.52, .76).normalize(), lamp: l.w ? new THREE.Vector3(l.x, -l.y, l.z) : null }; },
    // (where all the sight lines meet: this camera's middle is in its projection, not at its place)
    eye: () => { const m = R.cam.projectionMatrix.clone().multiply(R.cam.matrixWorldInverse).invert(), e = m.elements; return new THREE.Vector3(e[8] / e[11], e[9] / e[11], e[10] / e[11]); },
    window_: (v) => scr(v),
    desk: () => {
      const rec = shelf?.grp.parent && shelf.deskThings.get('seal');
      return rec ? { where: () => (rec.g.visible || rec.away ? shelf.mm(rec.X, rec.Y, 0) : null), away: (on) => { rec.away = on; rec.g.visible = !on; } } : null;
    },
    // (its shaders made and its pictures on the card, before the first of it is seen)
    compile: async (grp) => {
      try {
        grp.traverse((o) => { for (const m of [].concat(o.material || [])) for (const v of Object.values(m.uniforms || {})) if (v.value?.isTexture && v.value.image?.width) toCard(v.value); });
        eyes().compile(R.gl, grp, R.cam, R.scene);
      } catch { /* (found as they are drawn) */ }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    } }));
}
const sealScene = {
  can: () => !!(TB && R && lying?.live && !lying.held && !mounted && deskUp && !leafUp() && !cur && !browsing && document.body.classList.contains('bk-true')),
  load: () => (TB && R ? seal3dMade().load().catch((e) => console.warn('seal:', e)) : null),
  play: (q, on) => {
    const land = () => { on.land(); if (lying?.live && document.body.classList.contains('bk-true')) trueInk(lying); };   // (the page's own seal, in the same frame as the one in the air goes)
    return seal3dMade().play(q, { write: (p) => { on.write(p); }, land });
  },
  peel: (q) => seal3dMade().peel(q),
  spine: sealSpine,
  last: () => seal3d?.last,
};

// the scene for a spread: the two blocks, the case, the bookmark, the shadows
function build(g, pics, book, p) {
  const s = R.scene;
  const W = g.W, H = g.H, title = book.title;
  coverAlias(title, book.id);                         // (its own cover, known by its id where its title is the reader's)
  const N = total(book);
  const texs = (face, under) => ({
    face: texOf(face, { share: TB }), under: texOf(under, { share: TB }),
    board: null, boardEdge: edgeTex(leatherOf(title)),
    head: texOf(pageEdge(W, 12, []), { mip: false }), turn: turnTex,
  });
  const cs = caseOf(g);
  const turnTex = texOf(once(`t|${title}|${cs.XO.toFixed(1)}|${(cs.Y1 - cs.Y0).toFixed(1)}`, () => turnIn(cs.XO, cs.Y1 - cs.Y0, title)), { share: TB, keep: TB });
  const root = new THREE.Group();                            // the book where it lies: its spine's head
  const coverTex = texOf(once(`c|${title}|${Math.round(W)}|${Math.round(H)}`, () => cover(W, H, title)), { share: TB, keep: TB });
  const backTex = texOf(once(`b|${leatherOf(title).join()}`, () => backCover(title, 4)), { share: TB, keep: TB });
  const rT = texs(pics.recto, pics.rbase); rT.board = backTex;
  const vT = texs(pics.verso, pics.vbase); vT.board = coverTex;
  // (the true book: a layer for each page of what the reader marks on it, drawn from the reader's sheets: trueInk)
  const ink = TB ? [[vT, pics.verso], [rT, pics.recto]].map(([T, f]) => {
    const e = takeInk(f.width, f.height);
    T.ink = e.tex;
    return e;
  }) : null;
  // (... and the tissue over the translation, tissue3d.js: whether this page has any, and where it is pressed down)
  if (TB) { vT.tissue = tissue.own(); rT.tissue = tissue.own(); rT.tissue.tisOn.value = book.native || book.deck ? 0 : 1; }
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
  // (made in the reader's px; set on the desk at its true size, at its middle)
  const rv = rvOf(g, book), fr = new THREE.Group();
  fr.position.set(innerWidth / 2 - rv.x / rv.m, -innerHeight / 2 + rv.y / rv.m, TABLE_Z - zt / rv.m);
  fr.scale.setScalar(1 / rv.m);
  fr.updateMatrix(); fr.matrixAutoUpdate = false;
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
    for (let i = 0; i < 32; i++) { x.fillStyle = i % 4 < 2 ? `rgb(${r0},${g0},${b0})` : 'rgb(184,166,132)'; x.fillRect(i, 0, 1, 4); }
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
    const m = new THREE.Mesh(hg, litMat(hbTex, { k: .55, lo: .3, side: THREE.DoubleSide, opaque: true })); m.frustumCulled = false; m.renderOrder = 6;
    root.add(m); return m;
  });
  const half = book.pages?.length && book.total && book.pages.length < book.total ? book.pages.length / book.total : null;
  const spineMesh = new THREE.Mesh(spineGeo, litMat(texOf(spineArt(Math.max(8, (right.Tz + left.Tz + 2 * B) * 1.09), cs.YS - cs.Y0, title,
    // (the shelf's own spine, its category's band with it: put down on the desk and handed over to
    // the case's model, the band came out of nowhere)
    spineLook(book, H, half))), { k: .7, lo: .25, side: THREE.DoubleSide, opaque: true, ...LEATHER }));
  // linen sewing stitches tucked down inside the centre fold of the open gutter (visible when looking
  // at the open book from an angle, hidden below the crease from straight above so handoff stays exact)
  {
    const linen = litMat(solidTex([224, 212, 186]), { k: .45, lo: .48, opaque: true });
    const gSt = new THREE.BufferGeometry(), sp = [], su = [], si = [];
    for (const fy of [.19, .38, .62, .81]) {
      const y0 = -H * fy, len = Math.max(8, H * .022), r = .65, base = sp.length / 3;
      sp.push(-r, y0 + len / 2, -2.4, r, y0 + len / 2, -2.4, r, y0 - len / 2, -2.4, -r, y0 - len / 2, -2.4);
      su.push(0, 0, 1, 0, 1, 1, 0, 1);
      si.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    gSt.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    gSt.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
    gSt.setIndex(si); gSt.computeVertexNormals();
    const stitches = new THREE.Mesh(gSt, linen); stitches.frustumCulled = false; stitches.renderOrder = 32;
    root.add(stitches);
  }
  spineMesh.frustumCulled = false; spineMesh.renderOrder = 5;
  root.add(spineMesh);
  // inside it, the leather turned in and the lining under it, in the shade: seen up the hollow at the
  // head and the foot of a book lying open (else the cover's gilt showed there, from behind)
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((NS + 1) * (NY + 1) * 3), 3));
  lineGeo.setAttribute('uv', spineGeo.attributes.uv);
  lineGeo.setIndex(spineGeo.index);
  const liner = new THREE.Mesh(lineGeo, litMat(solidTex(leatherOf(title).map((v) => Math.round(v * .6))), { k: .3, lo: .22, side: THREE.DoubleSide, opaque: true }));
  liner.frustumCulled = false; liner.renderOrder = 5;
  root.add(liner);
  // the shadow of the pages turning, on the page they uncover
  const castMat = new THREE.ShaderMaterial({
    uniforms: { a: { value: 0 }, reach: { value: 1 }, flatK: LU.flatK, flatE: LU.flatE, flatZ: LU.flatZ },
    vertexShader: 'uniform float flatK, flatZ; uniform vec2 flatE; varying vec2 vUv; void main() { vUv = uv; vec4 q = modelViewMatrix * vec4(position, 1.0); q.xy = flatE + (q.xy - flatE) * mix(1.0, 1.0 - q.z * flatZ, flatK); gl_Position = projectionMatrix * q; }',
    fragmentShader: `uniform float a, reach; varying vec2 vUv;
      void main() { float x = vUv.x / max(reach, 0.001); float s = x < 0.45 ? mix(1.0, 0.4, x / 0.45) : mix(0.4, 0.0, clamp((x - 0.45) / 0.55, 0.0, 1.0));
        float al = a * s; gl_FragColor = vec4(25.0, 14.0, 4.0, 255.0) / 255.0 * al; }`,
    transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const cast = new THREE.Mesh(new THREE.PlaneGeometry(W, H), castMat);
  cast.position.set(W / 2, -H / 2, .05); cast.renderOrder = 14; cast.frustumCulled = false;
  root.add(cast);
  const mark = bookmark(g, book, cs, zt, rv);
  root.add(mark.grp);
  fr.add(root);
  s.add(fr);
  const sc = { g, rv, fr, root, hinge, right, left, spineMesh, liner, heads, cast, mark, zt, W, H, book, p, N, shadow, cs, box: caseNow(cs, 0), ink, press: null, pressed: rT.tissue, pics: { ...pics },
    mats: [], phi: 0, pr: 0, place: { dx: 0, dy: 0, dz: 0, rz: 0 }, B };
  Faces.hold(...Object.values(sc.pics));                // (the pictures its textures are made of stay open as long as it stands: dispose)
  root.traverse((m) => { if (m.material?.uniforms?.L) sc.mats.push(m.material); });
  // (under the bookmark: the right page where it lies, the cover shut, else the table)
  mark.setUnder((x, y) => (y > cs.Y0 && y < sc.box.Y1 && x > -sc.box.XL && x < sc.box.XR
    ? (sc.phi > Math.PI / 2 ? Math.max(0, left.Tz + B) : x < 0 ? 2 * pz : 0) : zt));
  fr.updateMatrixWorld(true);
  lampUniforms(sc);
  return sc;
}
// (spare: textures the model made to take its place has too, shared ones: not let go of, the picture put on the card over again for nothing)
function dispose(sc, spare = null) {
  if (!sc) return;
  Faces.release(...Object.values(sc.pics || {}));
  if (sc.ink) { for (const e of sc.ink) giveInk(e); sc.ink = null; }
  tissue?.gone(sc);
  R.scene.remove(sc.fr, sc.shadow);
  sc.shadow.geometry.dispose(); sc.shadow.material.dispose();
  sc.root.traverse((m) => {
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const mat of [].concat(m.material)) {
      for (const v of Object.values(mat.uniforms || {})) if (v.value?.isTexture && !v.value.keep && !spare?.has(v.value)) v.value.dispose();
      if (mat.map && !mat.map.keep && !spare?.has(mat.map)) mat.map.dispose();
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
function bookmark(g, book, cs, zt, rv) {
  const m = markOf(g, cs, book.title), { bw, bl, th, sh, tl, pv } = m, silk = markSilk();
  markSides.set(book.title, m.side);
  const tex = texOf(once(`m|${book.title}|${bw.toFixed(1)}|${bl.toFixed(1)}`, () => markTex(bw, bl, book.title)));
  if (silk) tex.anisotropy = 8;
  const shape = new THREE.Shape();
  markPath({ moveTo: (x, y) => shape.moveTo(x - bw / 2, bl / 2 - y), lineTo: (x, y) => shape.lineTo(x - bw / 2, bl / 2 - y),
    quadraticCurveTo: (a, b, x, y) => shape.quadraticCurveTo(a - bw / 2, bl / 2 - b, x - bw / 2, bl / 2 - y) }, bw, bl);
  const bv = th * .3;                                          // (its edges rounded over, within its outline)
  const geo = new THREE.ExtrudeGeometry(shape, silk ? { depth: th - 2 * bv, bevelEnabled: true, bevelThickness: bv, bevelSize: bv, bevelOffset: -bv, bevelSegments: 3, curveSegments: 10 } : { depth: th, bevelEnabled: false, curveSegments: 10 });
  if (silk) geo.translate(0, 0, bv);
  { const p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + bw / 2) / bw, (bl / 2 - p.getY(i)) / bl);
    uv.needsUpdate = true; }
  const edge = solidTex(silk ? MARK_EDGE : ribbonHue(book.title).map((v) => v * .45));
  // (occ: in the shade of the front board as it stands up between it and the lamp, as the page under it is; sheet: pale as a whole however dim it
  // lies, or in that shade it was given all the room's candles and shone there of itself)
  const card = new THREE.Mesh(geo, [litMat(tex, { k: .6, lo: .3, side: THREE.DoubleSide, occ: [0, 1], sheet: .72 }), litMat(edge, { k: .6, lo: .3, opaque: true, occ: [0, 1] })]);
  // (the tassel: its picture laid up in sheets, one over another, as deep as its threads lie: from above it is the picture, from aside it has a thickness)
  if (silk) {
    const n = 6, P = [], U = [], I = [], y0 = -bl / 2 + bw * MARK_UP, y1 = y0 - tl;
    for (let i = 0; i < n; i++) { const z = th * (.12 + 1.25 * i / (n - 1)), b = P.length / 3; P.push(-bw / 2, y0, z, bw / 2, y0, z, bw / 2, y1, z, -bw / 2, y1, z); U.push(0, 0, 1, 0, 1, 1, 0, 1); I.push(b, b + 2, b + 1, b, b + 3, b + 2); }
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); tg.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); tg.setIndex(I); tg.computeVertexNormals();
    const tm = litMat(texOf(once(`mt|${bw.toFixed(1)}`, () => markTassel(bw, tl))), { k: .6, lo: .3, occ: [0, 1], sheet: .72 }); tm.depthWrite = false;
    const ta = new THREE.Mesh(tg, tm); ta.frustumCulled = false; ta.renderOrder = 21; card.add(ta); card.userData.more = tm;
  }
  card.frustumCulled = false; card.renderOrder = 20;
  const sc_ = markShadow(bw, bl, sh, pv), stex = texOf(sc_, { mip: false });
  stex.flipY = true;                                                // (a plane's v runs up: its head at the top, as the card's)
  const smat = new THREE.MeshBasicMaterial({ map: stex, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(bw + 2 * sh, bl + 2 * pv), smat);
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
      // (the bulb, where the book has it: from the desk's terms to the book's)
      const lx = rv.x + rv.m * (lp.x - innerWidth / 2), ly = rv.y + rv.m * (lp.y - innerHeight / 2), lz = zt + rv.m * (lp.z - zt);
      const q = h / Math.max(1, lz - z);
      shadow.position.set(x + (x - (lx - g.X)) * q, -(y + (y - (ly - g.Y)) * q), zs + .08);
    } else shadow.position.set(x - Lw.x / Lw.z * h, -(y + Lw.y / Lw.z * h), zs + .08);
    shadow.rotation.set(0, 0, -a);
    shadow.material.opacity = Math.exp(-h / 70);
    shadow.visible = z >= zs - .01;                                  // (in the shut book: none on its cover)
    const k = 1 + h / 90; shadow.scale.set(k, k, 1);
  }
  const at = (where) => ({ ...m[where], z: where === 'inBook' ? .4 : zt + .02 });
  return { grp, card, shadow, shadowPic: sc_, m, pose, at, setLight: (L) => { Lw.copy(L); for (const mt of [...card.material, card.userData.more]) mt?.uniforms.L.value.copy(L); },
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
  const right = { w, open, J: Js - m0, at: (d) => alongM((Tr - d) / L) };
  const left = { w, open, J: Js + m0, at: (d) => {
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
  sc.box = caseNow(sc.cs, sq);
  sc.right.shape(sq, sp.w > 1e-4 ? sp.right : null, sc.box); sc.left.shape(sq, sp.w > 1e-4 ? sp.left : null, sc.box);
  spineSkin(sc, sp);
}
// the spine's leather over the curve the leaves are sewn along, round the boards' edges at the
// joints, its raised bands standing out of it; and the headbands inside it at the head and the foot
function spineSkin(sc, sp) {
  const pa = sc.spineMesh.geometry.attributes.position, { NS, Ys } = sc.spineMesh.geometry.userData;
  const la = sc.liner.geometry.attributes.position;
  const w = sp.w, colAt = (i) => { const f = i / NS; return [...sp.shellAt(f), Math.sin(Math.PI * f) ** .6]; };
  const hb = Math.min(3.2, B * .45);                                  // (how far the bands stand up off it)
  for (let i = 0; i <= NS; i++) {
    const [x, z, ox, oz, e] = colAt(i);
    Ys.forEach((f, j) => {
      let u = 0;
      for (const fb of BANDS) { const d = Math.abs(f - fb) / BANDW; if (d < 1) u = Math.max(u, Math.cos(d * Math.PI / 2) ** 2); }
      const h = hb * u * e, y = -(sc.cs.Y0 + (sc.box.Y1 - sc.cs.Y0) * f);
      pa.setXYZ(j * (NS + 1) + i, x + ox * h, y, z + oz * h);
      la.setXYZ(j * (NS + 1) + i, x - ox * .7, y, z - oz * .7);          // (the lining, just within)
    });
  }
  pa.needsUpdate = true; sc.spineMesh.geometry.computeVertexNormals();
  la.needsUpdate = true; sc.liner.geometry.computeVertexNormals();
  // the headbands: a round of silk about 1.4 mm thick (a page 240 mm high) along the leaves' back, just
  // inside it, hardly past the leaves' head and foot (seen from straight above: a thin edge past the
  // page, between the boards' squares, as the reader draws it too: caseLook)
  const rr = Math.max(1.2, sc.H / 270);
  sc.heads.forEach((m, k) => {
    const ha = m.geometry.attributes.position, { NR } = m.geometry.userData, n_ = m.geometry.userData.NS, dn = rr * .15, y0 = k ? -sc.H - dn : dn;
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

// ------------------------------------------------------------------ the desk as the reader sees it
// The study's desk is one: the open book lies at its middle, as large as it really is, and the reader
// looks square down at it from where it fills its place in the window. A px of the reader (v, x right,
// y down, z up) is the desk's point mid + (v - on) / m: on the open book's middle as laid out, mid the
// window's (the desk's middle, as the study has it), m the reader's px a mm over the scene's
// (worldMm). The book is made in the reader's px and set into the world so (its frame, build), and
// the camera looks through the same (pose): over the book everything is where the reader has it,
// and from further off it is a book on a desk.
const RV = { m: 1, x: 0, y: 0, H: 0, set: false };    // as the reader is laid out (H: a page's height, px)
let movedTill = 0;                                    // (the desk moved with the drawer, its book as it was made till then at most: lyingMade)
let rvFrom = null, rvT0 = 0, rvMs = 0, rvNext = null, rvClock = null;
const bez = (x1, y1, x2, y2) => (t) => {
  let lo = 0, hi = 1;
  for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (3 * (1 - m) * (1 - m) * m * x1 + 3 * (1 - m) * m * m * x2 + m * m * m < t) lo = m; else hi = m; }
  const m = (lo + hi) / 2;
  return 3 * (1 - m) * (1 - m) * m * y1 + 3 * (1 - m) * m * m * y2 + m * m * m;
};
const EASE_VIEW = bez(.45, .05, .25, 1);              // (as the drawer moves the book, style.css)
const rvPlain = () => ({ m: 1, x: innerWidth / 2, y: innerHeight / 2 });
const rvOf = (g, book) => ({ m: g.H / pageHigh(book) / worldMm(), x: g.X, y: g.Y + g.H / 2, H: g.H });
// the camera's, now (on its way from one layout's to the next's)
function rvNow() {
  const to = RV.set ? RV : rvPlain();
  if (!rvFrom) return to;
  const t = clamp01((rvClock ? rvClock.currentTime ?? 0 : performance.now() - rvT0) / rvMs);
  if (t >= 1 || rvClock?.playState === 'idle') { rvFrom = rvClock = null; return to; }
  const e = EASE_VIEW(t), mix = (a, b) => a + (b - a) * e;
  return { m: mix(rvFrom.m, to.m), x: mix(rvFrom.x, to.x), y: mix(rvFrom.y, to.y), H: rvFrom.H > 0 && to.H > 0 ? mix(rvFrom.H, to.H) : to.H };
}
function rvSet(next, ms = 0) {
  if (RV.set && Math.abs(next.m - RV.m) < 1e-4 && Math.abs(next.x - RV.x) < .05 && Math.abs(next.y - RV.y) < .05) return false;
  rvFrom = ms && RV.set ? { ...rvNow() } : null; rvT0 = performance.now(); rvMs = ms; rvClock = null;   // (a copy: RV is written over)
  Object.assign(RV, { m: next.m, x: next.x, y: next.y, H: next.H || 0, set: true });
  return true;
}
// (the pages just laid out, before the case, shadow and lamp are put round them: app.js. With the
// drawer the camera goes with the pages as they are moved, deskMove)
function deskSeen() {
  const g = deckUp() ? deckGeom() : spread();
  if (!g || !S.book) return;
  // (a deck's sheet lies on the table with the others, a few mm of paper under it; a book on its boards)
  const next = { ...rvOf(g, S.book), zt: deckUp() ? -2 : -thickOf(g.H, S.book, S.units[S.ui]?.[0] ?? 1).r - boardOf(g.H, S.book) - .3 };
  const moving = /^drawer/.test(document.documentElement.dataset.vt || '') && RV.set;
  movedTill = moving ? performance.now() + 8000 : 0;
  if (moving) { rvNext = next; return; }
  rvNext = null;
  RV.zt = next.zt;
  if (rvSet(next, mounted ? 650 : 0)) starsPlace(mounted ? 650 : 0);
  else starsPlace(0);
  if (!mounted) redesk();                               // (the light on the pages where they now lie)
}
// (by: the pages' own animation, kept time with. The pages are moved by the browser's compositor on a
// clock of its own and the desk is drawn here: left to run, the desk fell frames behind and the book
// under the pages showed past their edge. So the transition's animations are held and set on from
// here, each time the desk is drawn: pages and desk go to the screen together)
let moveRun = 0;
function deskMove(ms = 700, by = null) {
  if (!rvNext) return;
  const next = rvNext;
  rvNext = null; RV.zt = next.zt;
  rvSet(next, ms);
  let held = [];
  if (rvFrom && by) {
    rvClock = by;
    if (deskUp && !mounted) held = document.getAnimations().filter((a) => a.effect?.pseudoElement?.startsWith('::view-transition'));
    for (const a of held) a.pause();
  }
  starsPlace(ms);
  const run = ++moveRun;
  let t0 = 0;
  const tick = (now) => {
    if (run !== moveRun) return;
    if (held.length) {
      t0 ||= now;
      const t = now - t0, gone = by.playState === 'idle';   // (skipped: a newer change of the view)
      if (!gone) for (const a of held) a.currentTime = Math.min(t, a.effect.getComputedTiming().endTime);
      if (gone || t >= ms) { if (!gone) for (const a of held) a.finish(); held = []; }
    }
    if (deskUp && !mounted) deskFrame(true);
    if (rvFrom || held.length) requestAnimationFrame(tick);
  };
  if (held.length) requestAnimationFrame(tick); else tick(performance.now());
}
// how the reader looks at the desk, as laid out (null before it has been)
const readerView = () => { const v = rvNext || (RV.set ? RV : null); return v && { m: v.m, x: v.x, y: v.y, zt: v.zt ?? TABLE_Z, base: TABLE_Z }; };
const readerSeen = () => { const v = readerView() || rvPlain(); return { x: v.x, y: v.y, s: v.m * worldMm() }; };
// the camera as it is now, set again (its picture was drawn flat or into a part of the window)
function lookAgain() {
  const view = pose();
  project(R.cam, view.zoom, projK(), view.eye, view.D); closer();
  R.cam.matrixWorldInverse.copy(_v);
}
// where a point of the desk is on the window as the camera over the book sees it: X, Y mm from the open
// book's middle (right, up), h mm above the table → [x, y px, px a mm there]. The reader's pages lie in
// one plane and what is drawn on the window for them (px a mm: readerSeen); what stands higher on the
// desk is seen from over the book's middle slantwise, farther out and larger the higher it is
const _pc = new THREE.PerspectiveCamera(), _pw = new THREE.Vector3(), _pw2 = new THREE.Vector3();
function deskPoint(X, Y, h = 0) {
  const view = pose(), S_ = worldMm();
  project(_pc, view.zoom, projK(), view.eye, view.D);
  const at = (x, y) => { _pw.set(innerWidth / 2 + x * S_, -innerHeight / 2 + y * S_, TABLE_Z + h * S_).applyMatrix4(_v).applyMatrix4(_pc.projectionMatrix); return [(_pw.x + 1) / 2 * innerWidth, (1 - _pw.y) / 2 * innerHeight]; };
  const o = at(X, Y), e = at(X + 1, Y);
  return [o[0], o[1], Math.hypot(e[0] - o[0], e[1] - o[1])];
}
// the point of the table (X, Y mm) that the window's px (x, y) shows, the reverse of deskPoint at h 0
function deskAt(x, y) {
  const view = pose(), S_ = worldMm();
  project(_pc, view.zoom, projK(), view.eye, view.D);
  _pc.projectionMatrixInverse.copy(_pc.projectionMatrix).invert();
  const inv = _t.copy(_v).invert();
  const a = _pw.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2, -1).applyMatrix4(_pc.projectionMatrixInverse).applyMatrix4(inv).clone();
  const b = _pw2.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2, 1).applyMatrix4(_pc.projectionMatrixInverse).applyMatrix4(inv);
  const t = (TABLE_Z - a.z) / (b.z - a.z);
  return [(a.x + (b.x - a.x) * t - innerWidth / 2) / S_, (a.y + (b.y - a.y) * t + innerHeight / 2) / S_];
}
// the stars where the layout puts them (moved there, as long as ms)
let starsAnim = 0;
// where a star wanted at `want` (desk mm) may lie, in the study as when reading: clear of the open
// book, the watch, the other star and what else is on the desk, part of it at least in the reader's
// window (deskplan.js)
function starPlace(i, want, other) {
  const k = S.desk?.keep, D = window.DeskPlan;
  if (!k || !D || !shelf?.crystals) return want;
  const stars = shelf.crystals.where();
  const discs = [...shelf.deskThings.values()].filter((t) => t.g.visible).map((t) => [t.X, t.Y, t.radius * .7]);
  if (other) discs.push([other[0], other[1], stars[1 - i].R * .9]);
  return D.settled(want, stars[i].R, { win: k.wins?.[i] || k.win, rects: [...k.rects, ...shelf.pileRects()], discs }) || want;
}
// the ways the two go to their new places, at(t, i) for t from 0 to 1: straight, unless the book or
// the watch is in the way (then round it on its far side). Across to the book's other side they go
// round below its foot, where nothing lies (past its head lie the desk's books, which they went
// through). Never through one another: of a few ways of going (the small one a little after the
// great, or the great after it, or one of them further out), the first on which they stay clear,
// else that on which they come least near
let watchLay = null;                                 // (where the watch lay, to be gone round too)
function starWays(from, to) {
  const [book, , watchAt] = S.desk?.keep?.rects || [];
  const clear = from[0].R + from[1].R;
  const through = (b, i) => {
    if (!b) return false;
    const r = from[i].R * .8;
    for (let k = 1; k < 24; k++) {
      const x = from[i].X + (to[i][0] - from[i].X) * k / 24, y = from[i].Y + (to[i][1] - from[i].Y) * k / 24;
      if (x > b[0] - r && x < b[2] + r && y > b[1] - r && y < b[3] + r) return true;
    }
    return false;
  };
  const aside = (i, out) => {                         // (out: swung wide, away from the book)
    const { X, Y, R: r } = from[i], [tx, ty] = to[i], w = [book, watchAt, watchLay].find((b) => through(b, i));
    const swing = out ? Math.sign(X + tx || 1) * clear : 0;
    let c1 = X + (tx - X) / 3, c2 = tx - (tx - X) / 3, d1 = Y + (ty - Y) / 3, d2 = ty - (ty - Y) / 3;
    if (w) {
      const side = (w === book ? tx < 0 : w[0] + w[2] < 0) ? Math.min(w[0] - r - 8, X, tx) : Math.max(w[2] + r + 8, X, tx);
      c1 = side + (side - X) / 3; c2 = side + (side - tx) / 3; d1 = Y; d2 = ty;
    }
    return (e) => {
      const a = (1 - e) ** 3, b = 3 * (1 - e) ** 2 * e, c = 3 * (1 - e) * e ** 2, d = e ** 3;
      return [a * X + b * c1 + c * c2 + d * tx + swing * Math.sin(Math.PI * e), a * Y + b * d1 + c * d2 + d * ty];
    };
  };
  const below = (i, further) => {                     // down, across under the book, and up
    const { X, Y } = from[i], [tx, ty] = to[i];       // (further: on a lane outside the other's)
    const low = book[1] - from[0].R - 14 - (further ? clear + 10 : 0);
    const swing = (e) => (further ? clear * Math.sign((e < .5 ? X : tx) || 1) * Math.abs(Math.sin(2 * Math.PI * e)) : 0);
    return (e) => [X + (tx - X) * smooth(.26, .74, e) + swing(e),
      e < .5 ? Y + (low - Y) * smooth(0, .34, e) : low + (ty - low) * smooth(.66, 1, e)];
  };
  const across = [0, 1].map((i) => from[i].X * to[i][0] < 0 && through(book, i)), far = across[0] || across[1];
  // [which goes further out (-1 neither), which sets off after the other (-1 neither)]
  const tries = far ? [[1, -1], [0, -1], [1, 1], [0, 0], [1, 0], [0, 1]] : [[-1, 1], [-1, 0], [-1, -1], [0, 1], [1, 0], [0, -1], [1, -1]];
  let best = null;
  for (const [out, late] of tries) {
    const ways = [0, 1].map((i) => (across[i] ? below : aside)(i, i === out));
    const at = (t, i) => ways[i](EASE_VIEW(late < 0 ? t : clamp01((t - (i === late ? .22 : 0)) / .78)));
    let near = Infinity;
    for (let k = 0; k <= 40; k++) {
      const p = at(k / 40, 0), q = at(k / 40, 1);
      near = Math.min(near, Math.hypot(p[0] - q[0], p[1] - q[1]));
    }
    if (!best || near > best.near + .5) best = { at, near, far };
    if (near >= clear * 1.05) break;
  }
  return best;
}
function starsPlace(ms = 0) {
  const to = S.desk?.stars;
  if (!to || !shelf?.crystals) return;
  cancelAnimationFrame(starsAnim); starsAnim = 0;
  const first = starPlace(0, to.crystal0, null), want = [first, starPlace(1, to.crystal1, first)], from = shelf.crystals.where(), who = shelf;
  if (!ms || want.every(([x, y], i) => Math.abs(x - from[i].X) < 1 && Math.abs(y - from[i].Y) < 1)) {
    want.forEach(([x, y], i) => shelf.crystals.moveTo(i, x, y));
    watchLay = S.desk?.keep?.rects?.[2] || null;
    return;
  }
  const { at, far } = starWays(from, want), long = far ? Math.max(ms, 1100) : ms;     // (the long way round)
  const t0 = performance.now();
  const step = (now) => {
    if (shelf !== who) { starsAnim = 0; return; }
    const t = clamp01((now - t0) / long);
    want.forEach((_, i) => shelf.crystals.moveTo(i, ...at(t, i), t >= 1));
    // (the camera on its way with the drawer draws the desk at each frame itself, deskMove: drawn twice, the whole desk, every frame of the fill)
    if (deskUp && !mounted && (!rvFrom || t >= 1)) deskFrame(true);
    starsAnim = t < 1 ? requestAnimationFrame(step) : 0;
    if (t >= 1) watchLay = S.desk?.keep?.rects?.[2] || null;
  };
  starsAnim = requestAnimationFrame(step);
}

// world <-> the reader's px, as the scene has them (y up)
const rvMatrix = (v, zt) => new THREE.Matrix4().makeTranslation(v.x - v.m * innerWidth / 2, -v.y + v.m * innerHeight / 2, zt - v.m * TABLE_Z)
  .multiply(new THREE.Matrix4().makeScale(v.m, v.m, v.m));
const rvWorld = (v, zt, p) => p.set(innerWidth / 2 + (p.x - v.x) / v.m, -innerHeight / 2 + (p.y + v.y) / v.m, TABLE_Z + (p.z - zt) / v.m);

// ------------------------------------------------------------------ playing it
const cam = { zoom: 1, k: 1, u: 0, p: 0 };           // (u: lifted from the desk to the study, shelf.js;
                                                     // p: glancing from the book to those beside it)
const READ_DIST = TB ? 2.1 : 3;                     // (the eye over the reader's book: page heights up, as the leaf's: pagecurl.js. The true book: about 50 cm over a page of 24 cm)
const TILT = 28 * Math.PI / 180;                     // risen off the table, it looks at the book as you
                                                     // sit at it: tilted, the far side further off
const _v = new THREE.Matrix4(), _t = new THREE.Matrix4();
let cur = null, mounted = false, tableMesh = null;
let watch = null, watchRelay = false;              // (the watch on the desk, deskwatch.js)
let waiting = false, rushed = false;               // (a book to be put away awaiting its pictures; hurried)
// ---------------------------------------------------------------- the eye in the study (post.js)
// (where it looks: the pointer, followed; else the book lying open, or the middle of the picture)
let post = null, postGl = null, gaze = null, gazeAt = 0;
let dofOn = (() => { try { return localStorage.getItem('studyDof') !== '0'; } catch { return true; } })();
function eyes() {
  if (!post || postGl !== R.gl) { post?.dispose(); post = makePost(); postGl = R.gl; }
  return post;
}
// (the head or the look goes after the pointer only at the desk and on the balcony; stood before the cases or back in the room nothing in the
// picture does: the eye rests on its middle there, and a pointer passing over it asks for no picture)
const follows = () => ['desk', 'balcony', 'glass'].includes(shelf?.view());
function lookedAt() {
  if (shelf?.view() === 'held') return [.5, .5];         // (the thing before one)
  if (shelf?.view() === 'globe') return shelf.camera().c.map((v, i) => v / (i ? innerHeight : innerWidth));
  let p = gaze && !reduce() && (follows() || look.z > 1) ? gaze : null;
  if (!p && shelf?.view() === 'desk') p = openSpot();
  if (!p || p[0] < 0 || p[1] < 0 || p[0] > innerWidth || p[1] > innerHeight) p = [innerWidth / 2, innerHeight / 2];
  return [p[0] / innerWidth, 1 - p[1] / innerHeight];
}
// Square over the book the camera sees in perspective from over its middle (pose); the reader's pages are
// laid over what the desk draws behind them, and the light taken for them from the desk's picture
// (roomTake) is taken from one drawn flat, as the pages lie, not from over their middle: the stacks
// and the case under them lie lower, and from the middle seen slantwise they come out a few px off
// where the reader draws them
let flatView = false;
// The book itself is drawn square, as the reader lays its pages, while the camera is over it (flatK, the
// vertex shader of its materials, LIT_VS): its stacks lie at heights of their own, the left from the right,
// and seen in perspective from over its middle the left page comes out a few px smaller than the reader's,
// the right larger: the text of the scene and of the reader's pages, doubled for the length of the
// hand-over. Everything else on the desk (the stars, the watch, the books of the pile) is seen in
// perspective all the way: the camera arrives over the book as it rests, with nothing to ease in after.
const projK = () => (TRUE_CAM || flatView ? cam.k : 0);
// (crop: not the window but its square at x, y of side css px, into targets of n × n, deskCrop)
const _crop = new THREE.Matrix4();
function frame(region = null, crop = null) {
  if (!R) return;
  if (!region && !crop) deskStill = '';                // (the desk's whole picture no longer the last drawn)
  if (scene) scene.root.updateMatrixWorld(true);
  if (sheets) for (const m of sheets.mats) m.uniforms.most.value = roomLit() ? 1 : 9;   // (no lighter than its own paper, as in the reader)
  tissue?.look();
  const now = performance.now(), u = cam.u, study = !!shelf?.grp.parent;
  const ph = phase(now), lampOn = window.Lamp?.on?.(), lit = study && roomLit();
  const lights = study && (lit || u > 1e-3);
  if (lights) crystalViews(ph, lampOn, now);
  studyLights(u, ph, lampOn, now);
  // (its own, worked out by the lamp. Not for a book put out of the picture: castShadow shows the
  // shadow again, and the desk drawn behind the reader's pages as the scene came up had two shadows
  // about the book, a dark ring for a moment)
  if (scene?.root.visible) { castShadow(scene); scene.cast.visible = LU.lampS.value.w < .5; }
  ensureLamp();
  const view = pose();
  project(R.cam, view.zoom, projK(), view.eye, view.D);
  closer();
  if (crop) {
    const cw = crop.w ?? crop.side, chh = crop.h ?? crop.side;
    const sx = innerWidth / cw, sy = innerHeight / chh;
    const mx = (crop.x + cw / 2) / innerWidth * 2 - 1, my = 1 - (crop.y + chh / 2) / innerHeight * 2;
    R.cam.projectionMatrix.premultiply(_crop.set(sx, 0, 0, -mx * sx, 0, sy, 0, -my * sy, 0, 0, 1, 0, 0, 0, 0, 1));
    R.cam.projectionMatrixInverse.copy(R.cam.projectionMatrix).invert();
  }
  R.cam.matrixWorldInverse.copy(_v);
  // (where the eye is: the point the projection's rays meet at; square over the book, none)
  if (TRUE_CAM) {                                      // (the one camera, every part of the scene seen by it: the pinhole's eye, none at k = 1)
    const pin = pinhole(view.zoom, projK(), view.D), far = pin.invD < 1e-6;
    LU.camPos.value.set(view.eye[0], -view.eye[1], far ? 1e6 : pin.z / pin.invD).applyMatrix4(_t.copy(_v).invert());
    LU.camOrtho.value = far ? 1 : 0;
    LU.flatK.value = 0;
  } else {
    LU.camPos.value.set(view.eye[0], -view.eye[1], view.zoom * view.D).applyMatrix4(_t.copy(_v).invert());
    LU.camOrtho.value = projK();
    // (the book square over the book, the rest of the desk in perspective; the true book: all of it in the one camera)
    LU.flatK.value = flatView || TB ? 0 : clamp01(cam.k);
  }
  LU.flatE.value.set(view.eye[0], -view.eye[1]);
  LU.flatZ.value = 1 / (view.D * view.zoom);
  shelf?.crystals?.studyLook?.(1 - clamp01(cam.k));      // (the stars' colour on the pages, given more from the study)
  if (tableMesh) {                                    // (a desk in a room now: what is nearer than it in front)
    const m = tableMesh.material, deep = lights;
    if (m.depthTest !== deep) m.depthTest = m.depthWrite = deep;
  }
  // (the watch lies where the reader has it: over the book it is the reader's own, gone from sight with
  // the reader's only where the reader has none; the camera up, it stays on the desk)
  watch?.inScene(R.scene, watch.inReader() || cam.u > 1e-3);
  if (crop?.alone) {                                  // (one thing of the desk, on nothing: deskAlone)
    const seen = R.scene.children.map((o) => [o, o.visible]), clear = R.gl.getClearColor(new THREE.Color()), al = R.gl.getClearAlpha();
    for (const o of R.scene.children) if (!o.isLight) o.visible = o === crop.alone;
    R.gl.setRenderTarget(crop.rt); R.gl.setClearColor(0x000000, 0); R.gl.clear();
    R.gl.render(R.scene, R.cam);
    R.gl.setRenderTarget(null); R.gl.setClearColor(clear, al);
    for (const [o, v] of seen) o.visible = v;
    project(R.cam, view.zoom, projK(), view.eye, view.D); closer();
    return;
  }
  R.vig.visible = lit || cam.u > 1e-3;
  R.vig.material.uniforms.k.value = (lit ? VIGNETTE : smooth(0, 1, cam.u)) * (coming ? coming.k : 1);
  const vu = R.vig.material.uniforms;
  R.vig.userData.part = !!crop;
  if (crop) {
    const d = crop.n / crop.side;
    vu.view.value.set(innerWidth * d, innerHeight * d); vu.off.value.set(crop.x * d, (innerHeight - crop.y - crop.side) * d);
  } else vu.off.value.set(0, 0);                        // (view: the target's own size, as it is drawn: vig.onBeforeRender)
  if (study) pagesLit();
  // (where everything is, worked out once for all this frame draws: by each drawing for itself, the whole study was gone through four times over)
  if (study) { R.scene.updateMatrixWorld(); R.scene.matrixWorldAutoUpdate = false; }
  if (!crop && !region) mirrorDesk(study, u);
  // (the stars' facets at all their sights a pixel as the study's view lies still, half of them while it
  // moves or a book does, and over the book)
  shelf?.crystals?.sights?.(study && !crop && !cur && !!post?.rested?.());
  if (lights) shelf.crystals.caustics(R.gl);
  // (the eye's own: the shade where things meet and what the window casts, wherever the camera is;
  // what is out of focus only as one sits back from the page)
  const pk = !study ? 0 : (lit ? 1 : smooth(.35, 1, u)) * (coming ? Math.max(.002, coming.k) : 1);   // (before the door, none of it: its picture has its own)
  if (crop) {
    eyes().enlarge(R.gl, R.scene, R.cam, crop.fine, crop.out,
      [crop.x / innerWidth, 1 - (crop.y + crop.side) / innerHeight, crop.side / innerWidth, crop.side / innerHeight], pk > 0);
  } else if (pk > 0) {
    // (what is out of sight not drawn; over the book, drawn square by its shader, nothing is taken to be)
    if (study) R.scene.updateMatrixWorld();             // (where things are now, not where they were a frame ago)
    const past = study && !LU.flatK.value ? outOf(R.scene, _all.multiplyMatrices(R.cam.projectionMatrix, R.cam.matrixWorldInverse)) : [];
    for (const o of past) o.visible = false;
    eyes().render(R.gl, R.scene, R.cam, { k: pk, unit: 1 / LU.roomOrg.value.w, roomOrg: LU.roomOrg.value, outY: ROOM.wall + ROOM.deep, slope: study ? shelf.chamber.slope(LU.camPos.value) : null,
      win: ROOM.win, winY: ROOM.wall, dofK: smooth(.35, 1, u) * (coming ? coming.k : 1), steady: u > .999, region, low: coming ? 2 : mounted || browsing, astir: !!cur && cam.k < 1,
      at: lookedAt(), dof: dofOn && shelf?.view() !== 'glass', night: along(ph, 1, .35, 0), glass: shelf?.crystals?.glass?.(), reach: shelf?.crystals?.reach?.(), pages: ['q0o', 'q0a', 'q0b', 'q1o', 'q1a', 'q1b'].map((k) => LU[k].value) });
    for (const o of past) o.visible = true;
  } else R.gl.render(R.scene, R.cam);
  R.scene.matrixWorldAutoUpdate = true;
  if (study) shelf.crystals.glare(R.gl, R.cam, lit ? 1 : smooth(.8, 1, u), crop?.out, crop ? innerWidth / crop.side : 1);   // (their flashes, spread by the eye)
  if (crop) { project(R.cam, view.zoom, projK(), view.eye, view.D); closer(); }
  else { if (PROBE) probe(); if (TRACE) trace(view); }
}
// (for tests: parts of a frame left out to time the rest, window.__bkDbg.knob: noPost, noGlare, noStars)
const DAY_EYE = .36;                                 // (irrEye by day, wherever one looks)
const VIGNETTE = .7;                                  // (the light gathered a little off the middle)
// the room's light for a frame at u of the way up to the study, at the hour ph (the room lit: all of
// it wherever the camera is)
const _warm = new THREE.Vector3();
function studyLights(u, ph, lampOn, now, glimpse = false) {   // (glimpse: the stars' look about them, the cases' books not waited for)
  const L = roomLit() ? 1 : u;
  const study = !!shelf?.grp.parent;
  const S_ = worldMm();
  LU.roomOrg.value.set(innerWidth / 2, -innerHeight / 2, TABLE_Z, S_ > 0 ? 1 / S_ : 0);
  const sun = sunInRoom(skyMode(), ph);
  LU.sunDir.value.set(sun.dir[0], sun.dir[1], sun.dir[2], sun.intensity * L);
  LU.sunCol.value.set(...sun.color);
  LU.studyTint.value.set(...roomLight(ph)).multiplyScalar(L).addScalar(1 - L);
  LU.envSky.value.set(...windowLight(ph)).multiplyScalar(L);
  // (the eye taking to the room's dimness: more at night, most under the lamp)
  LU.expo.value = 1 + L * (lampOn ? along(ph, .8, .62, .34) : along(ph, .5, .36, .2));
  LU.caseU.value = L;
  irrUniforms.irrUp.value = u;
  // (the eye taken to the room's dimness: by day a part of it everywhere, or the room looked like dusk about its bright
  // window; all of it turned to the cases, away from the window)
  const cased = smooth(.45, 1.2, Math.abs(shelf?.camera().h ?? 0)), base = along(ph, 0, .1, DAY_EYE);
  irrUniforms.irrEye.value = study ? u * (base + (along(ph, .15, .3, .6) - base) * cased) : 0;
  window.NotePaper?.setStudyBlend?.(u);
  // (the room too while the camera is turned aside to those on the desk: past the desk's far edge
  // there was nothing, and the window's own flat ground showed in a band)
  if (study) { shelf.showCase(u > 1e-3 || cam.p > 1e-3, glimpse); if (L > 1e-3) shelf.hours(ph, now / 1000); }
  // (the room's flames and the cases' lamps, as the sun does)
  const up = study && L > 1e-3 ? smooth(0, 1, L) : 0;
  LU.candlePos.value.w *= up; LU.studyNight.value.x *= up; LU.studyNight.value.y *= up;
  LU.shelfFold.value.set(...(study ? shelf.fold() : [0, 0]));
  lampUniforms(scene);
  if (lampOn && L > 0) {                              // (by day the window fills the room, lamp or no)
    // (by night all that lights the room burns, candles, shaded lamps, and is warm: what the desk lamp does not reach is a dim brown,
    // not the cool grey that the light of a window makes beside a lamp's)
    const rt = LU.roomTint.value.multiply(LU.studyTint.value), lum = rt.x * .299 + rt.y * .587 + rt.z * .114, n = L * along(ph, 1, .35, 0) * .85;
    rt.lerp(_warm.set(1.13 * lum, .99 * lum, .76 * lum), n);
    const k = LU.lampK.value;
    k.w += (Math.max(k.w, .8) - k.w) * L * along(ph, 0, .3, 1);
  }
}
// what the crystals (crystal.js) see about them, taken again when the room has changed: as the study
// has it, looked at from where each stands
function crystalViews(ph, lampOn, now) {
  const todo = shelf.crystals.pending(ph);
  if (!todo) return;
  ensureLamp();
  studyLights(1, ph, lampOn, now, true);
  const m = tableMesh?.material, was = m && [m.depthTest, m.depthWrite], vig = R.vig.visible;
  if (m) m.depthTest = m.depthWrite = true;
  R.vig.visible = false;
  LU.camOrtho.value = 0; LU.camK.value = 0; LU.roomOff.value = 0;
  const fk = LU.flatK.value; LU.flatK.value = 0;          // (the room as it is, not as the window's camera squares the book)
  shelf.crystals.capture(R.gl, R.scene, todo, LU.camPos.value);
  LU.flatK.value = fk;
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
  // The eye: over the reader's book, READ_DIST page heights up (what it sees of the desk is then as one
  // sees from there, in perspective: the crystals, the watch and the other books at the book's side
  // seen slantwise, not flat from above); as the camera rises it goes on to the study's own, about the
  // window's top left corner 2.6 window heights up (cam.k: 1 over the book, 0 risen)
  const rv = rvNow(), kk = clamp01(cam.k), D0 = innerHeight * 2.6;
  const D = D0 + ((rv.H > 0 ? rv.H * (deckUp() ? window.DeskPlan.EYE : READ_DIST) : D0) - D0) * kk;
  const cx = innerWidth / 2, cy = -innerHeight / 2;
  // (the true book's lens is the last book's: a deck has no model to square)
  const zoom = cam.zoom * (1 + (TB && !deckUp() ? (tbLens - 1) * kk : 0)), eye = [EYE.x + (rv.x - EYE.x) * kk, EYE.y + (rv.y - EYE.y) * kk], piv = [cx, cy, 0];
  let at = [cx + px, cy - py];
  if (cam.p > 0 && shelf?.grp.parent) {                // (toward those on the desk beside it)
    const sx = EYE.x + (shelf.midX - EYE.x + px) / zoom;
    const gx = Math.max(-innerWidth * .1, Math.min(innerWidth * .26, (sx - innerWidth * .56) * .75));
    at = [at[0] - cam.p * gx * zoom, at[1] - cam.p * innerHeight * .16 * zoom];
  }
  // (all of that in the reader's px: looked at through the reader's view of the desk)
  // (the table: under the page as far as the pages and board beneath it reach. Read, as far as the
  // whole book is thick, whatever page it is open at: that depth changing leaf by leaf, all on the
  // desk crept with it. Risen, it comes to where this opening has it (kk). The watch lies so as to
  // be seen beside the case: deskplan.js)
  const zb = scene ? scene.zt : RV.zt ?? TABLE_Z;
  const zt = zb + (S.book && rv.H > 0 && !deckUp() ? -deskDepth(S.book) * rv.H / pageHigh(S.book) - zb : 0) * kk;
  let st = cam.u > 0 && shelf?.grp.parent ? coming?.pose || shelf.camera() : null;
  if (st && window.__eyeAt) st = window.__eyeAt(st, LU.roomOrg.value);     // (tests: looked at from elsewhere in the room)
  if (!st) {
    _v.makeTranslation(at[0], at[1], 0).multiply(_t.makeRotationX(th)).multiply(_t.makeTranslation(-piv[0], -piv[1], -piv[2])).multiply(rvMatrix(rv, zt));
    return { zoom, eye, D };
  }
  const u = cam.u, mix = (a, b) => a + (b - a) * u;
  // (to or from what stands to one side, the cases or the chimney piece: by way of the seat at the
  // desk. Risen from the page as ever, and turned only then; back, turned to the desk and then bent
  // to the page. Gone straight from the one to the other, half way the look swept over the floor and
  // the panelling of the room's corner)
  if (u < 1 && Math.abs(st.h) > 1e-3) {
    const home = shelf.deskPose(), t = smooth(.34, 1, u), go = (a, b) => a + (b - a) * t;
    st = { eye: home.eye.clone().lerp(st.eye, t), h: go(home.h, st.h), p: go(0, st.p || 0), c: [go(home.c[0], st.c[0]), go(home.c[1], st.c[1])], f: Math.exp(go(Math.log(home.f), Math.log(st.f))) };
  }
  // (as one sits at the desk: where the eye is, looking down so far)
  const E0 = new THREE.Vector3(eye[0] - at[0], -eye[1] - at[1], zoom * D).applyQuaternion(_qx.setFromAxisAngle(X_AXIS, -th)).add(new THREE.Vector3(...piv));
  const down = mix(Math.PI / 2 + th, st.p || 0);                // (how far below level it looks)
  _q.setFromAxisAngle(X_AXIS, down).multiply(_qx.setFromRotationMatrix(level(st.h * u)));
  const E = rvWorld(rv, zt, E0).lerp(st.eye, u), c = [mix(eye[0], st.c[0]), mix(eye[1], st.c[1])];
  const f = Math.exp(mix(Math.log(D), Math.log(st.f))), z = Math.exp(mix(Math.log(zoom), 0)), k = Math.pow(rv.m, 1 - u);
  _v.makeTranslation(c[0], -c[1], z * f).multiply(_t.makeRotationFromQuaternion(_q)).multiply(_t.makeScale(k, k, k)).multiply(_t.makeTranslation(-E.x, -E.y, -E.z));
  return { zoom: z, eye: c, D: f };
}
let tickAt = 0;                                       // (when a tween last drew)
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
      const dt = el === null ? 0 : Math.min(now - last, 34) * (rushed ? 3 : 1);
      el = (el ?? 0) + dt; eyeStep(run.skip ? 1e6 : dt);
      last = tickAt = now;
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
  const rig = L.worldRig(), key = `${rig.key}|${TABLE_Z}`;
  if (R.lamp?.key !== key) {
    if (R.lamp) { R.scene.remove(R.lamp.grp); R.lamp.dispose(); }
    R.lamp = Object.assign(deskLamp(LU, rig, L.shade(), TABLE_Z), { key });
    R.scene.add(R.lamp.grp);
  }
  R.lamp.glow.visible = LU.lampS.value.w > .5;
}
document.addEventListener('lampchange', () => { if (mounted && R) frame(); });
// the desk's walnut, grown once
let deskTex = null, leafTex = null;
const LEAF_MM = 310;                                 // (a leaf of the top's veneer across: build_walnut.py, walnut_top)
function deskLeaf() {
  const scanned = pbrCanvas('walnut_top', { w: 2048, h: 640, tone: [47, 27, 17], contrast: 1.15 });
  if (!leafTex || (scanned && !leafTex._pbr)) {
    leafTex = texOf(scanned || woodCanvas(1024, 256, [80, 51, 34], 67, { figure: .9, rings: 18 }), { repeat: true });
    leafTex.wrapT = THREE.MirroredRepeatWrapping;
    letGo(leafTex); leafTex.keep = true; leafTex.anisotropy = 8; leafTex._pbr = !!scanned;
  }
  return leafTex;
}
function deskWood() {
  const scanned = pbrCanvas('walnut_fine', { w: 2048, h: 2048, tone: [47, 27, 17], contrast: .95 });
  if (!deskTex || (scanned && !deskTex._pbr)) {
    deskTex = texOf(scanned || woodCanvas(1024, 256, [76, 49, 33], 61, { figure: 0.75, rings: 26 }), { repeat: true });
    letGo(deskTex); deskTex.keep = true; deskTex.anisotropy = 8; deskTex._pbr = !!scanned;
  }
  return deskTex;
}
pbrReady.then(() => {
  if (tableMesh?.material?.uniforms?.deskWood) {
    tableMesh.material.uniforms.deskWood.value = deskWood();
    tableMesh.material.uniforms.deskLeaf.value = deskLeaf();
    if (mounted && R) frame();
  }
});
async function makeTable() {
  if (tableMesh) return tableMesh;
  const tiles = await tableTiles();
  const mat = tiles ? new THREE.ShaderMaterial({
    uniforms: { t0: { value: tiles[0].tex }, t1: { value: tiles[1].tex }, t2: { value: tiles[2].tex },
      s0: { value: tiles[0].size }, s1: { value: tiles[1].size }, s2: { value: tiles[2].size },
      vp: { value: new THREE.Vector2(innerWidth, innerHeight) }, opacity: { value: 1 },
      deskWood: { value: deskWood() }, deskLeaf: { value: deskLeaf() }, topAt: { value: new THREE.Vector4() }, mm: { value: 1 }, leafMm: { value: LEAF_MM }, inset: { value: new THREE.Vector4() }, unit: { value: 1 }, keyL: { value: SHELF_LIGHT() }, ...mirUniforms, ...LU },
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
  const Wv = innerWidth, Hv = innerHeight, zt = TABLE_Z;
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
  // (the top itself, for its veneer: the same whether the study is up or not, the wood does not change as the camera rises)
  const S_ = worldMm(), D = ROOM.desk;
  u.mm.value = S_; u.topAt.value.set(Wv / 2 + D.x0 * S_, Hv / 2 - D.y1 * S_, Wv / 2 + D.x1 * S_, Hv / 2 - D.y0 * S_);
  // (the velvet let into the desk: the window with room about it, more to the right where the desk's
  // books lie; the lamp on the wood to its left)
  u.inset.value.set(-.5 * Hv, -.9 * Hv, Wv + .75 * Hv, 1.3 * Hv);
  u.unit.value = Hv / 950;
}
// The scene in front of the reader: shown over it, the same to the pixel where it is still; at
// once, or eased in over what it covers. (One canvas for it and for the desk behind the reader's
// pages: a still of the picture to come, or of the one going, is faded in or out over the reader.)
const still = () => {
  const c = document.createElement('canvas');
  c.className = 'bk-still'; c.width = R.c.width; c.height = R.c.height;
  c.getContext('2d').drawImage(R.c, 0, 0);          // (in the same task as it was drawn)
  return c;
};
const twoFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
async function faded(c, from, to, ms) {
  c.style.opacity = from;
  if (!c.isConnected) document.body.append(c);
  await twoFrames();
  c.style.transition = `opacity ${ms}ms linear`; c.style.opacity = to;
  await new Promise((r) => setTimeout(r, ms + 25));
}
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
    mounted = true;
    frame();
    const s = still();
    // (the canvas, still behind, left the desk — the book lying under the pages and all: drawn as
    // with the scene up already, its case, shadow and marker went out from about the pages until the
    // picture had faded in over them, a blink at every change from reading to the desk)
    deskFrame(true, null, true);
    await faded(s, '0', '1', fade);
    deskUp = false;
    starHits([]);
    pageDark(); roomDark();
    R.c.classList.remove('desk'); R.c.style.opacity = R.c.style.transition = R.c.style.transform = R.c.style.willChange = '';
    document.body.append(R.c);
    R.c.onclick = (e) => { e.stopPropagation(); if (cur) cur.skip = true; };
    frame();
    s.remove();
  }
  return true;
}
let leaving = 0;
async function unmount(fade = 220) {
  if (!mounted) return;
  const run = ++leaving;
  eyes().settle();
  frame();
  const s = still();
  document.body.append(s);
  sheetsDrop();                                       // (in the picture that fades: under it is the reader's own)
  mounted = false;
  if (!deskTake()) R.c.remove();                      // (the desk behind the reader again, or no scene)
  await faded(s, '1', '0', fade);
  s.remove();
  if (run === leaving && deskUp) redesk();
}

// ---------------------------------------------------------------- the desk behind the reader
// While a book is read, the same scene as the study's lies behind its pages: the table, what lies on
// it, the watch, seen square from above (the window's px, as the reader has the book); the camera
// rising from the book finds everything where it was. Drawn when something of it changes.
let deskUp = false, deskRaf = 0, deskJob = null, primed = null;
// (a slide deck is read: one loose sheet on the desk, app.js, deck.js. The desk is behind it as behind a book; the book's own parts are not made)
const deckUp = () => document.body.classList.contains('deck');
// ---------------------------------------------------------------- a slide deck, lying on the desk
// The reader's slide, the pile read and the edges of those to come, as sheets of the desk's own while the camera goes between
// the reader and the study (else the slide went out as the camera lifted, and came back on a bare desk at its end). Their
// pictures are the reader's, taken from its page as it stands, and lit as a book's pages are (relative): square over them they are
// the reader's to the pixel. Made as the camera leaves or comes back, gone with the scene (unmount) or as a book is taken up.
let sheets = null;
const fibres = Object.assign(new Image(), { src: 'img/paper.svg' });
// (in the window's px as the reader has the desk, at the height a sheet lies)
function sheetRoot() {
  const rv = { ...RV }, zt = RV.zt ?? -2, root = new THREE.Group();
  root.position.set(innerWidth / 2 - rv.x / rv.m, -innerHeight / 2 + rv.y / rv.m, TABLE_Z - zt / rv.m);
  root.scale.setScalar(1 / rv.m);
  return root;
}
function sheetMesh(tex, w, h, order) {
  const geo = new THREE.PlaneGeometry(w, h), uv = geo.attributes.uv, n = uv.count;
  for (let i = 0; i < n; i++) uv.setY(i, 1 - uv.getY(i));            // (the pictures' first row is their head)
  geo.setAttribute('rest', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [0, 0, 1]).flat(), 3));
  const mat = litMat(tex, { relative: true });
  // (a fraction of a px over each other and the table: which is over which is told by their order, not by depth from across the room)
  mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -4 * order;
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false; m.renderOrder = 1001 + order * .1;         // (after the vignette: it is not on the reader's slide, which these are square over)
  return m;
}
// a deck's sheet as the reader shows it, its theme with it: w × h, d px to a css px (img: its picture, or a finer one: the reading glass, magnifier.js)
function sheetFace(img, el, w, h, d) {
  const [c, x] = canvas(w, h, d), f = getComputedStyle(el).filter;
  if (f && f !== 'none') x.filter = f;
  x.fillStyle = getComputedStyle(el).backgroundColor; x.fillRect(0, 0, w, h);
  if (img?.complete && img.naturalWidth) x.drawImage(img, 0, 0, w, h);
  // (the paper's own fibres over it, as the page has them: style.css, .sheet::before. Without them the slide went a shade whiter as the camera left it)
  if (fibres.naturalWidth && /paper\.svg/.test(getComputedStyle(el, '::before').backgroundImage)) {
    x.globalCompositeOperation = 'multiply';
    for (let gy = 0; gy < h; gy += 320) for (let gx = 0; gx < w; gx += 320) x.drawImage(fibres, gx, gy, 320, 320);
    x.globalCompositeOperation = 'source-over';
  }
  x.filter = 'none';
  // (its picture not to be had, its book in the cloud: what is said on it instead, app.js, where it stands)
  for (const note of el.querySelectorAll(':scope > .no-page')) {
    const at = el.getBoundingClientRect(), k = w / at.width, css = getComputedStyle(note), r = document.createRange();
    x.font = `${css.fontSize} ${css.fontFamily}`; x.letterSpacing = css.letterSpacing; x.fillStyle = css.color;
    for (const q of note.childNodes) {
      if (q.nodeType !== 3) continue;
      r.selectNodeContents(q); const b = r.getBoundingClientRect();
      x.fillText(q.data, (b.left - at.left) * k, (b.top - at.top) * k + x.measureText(q.data).fontBoundingBoxAscent);
    }
  }
  x.strokeStyle = 'rgba(70,45,15,.55)'; x.lineWidth = 1; x.strokeRect(.5, .5, w - 1, h - 1);
  return c;
}
function sheetsMade() {
  sheetsDrop();
  const g = deckUp() && R ? deckGeom() : null, box = document.getElementById('pagebox');
  const top = box?.querySelector(':scope > .row:not(.turning) .sheet:not(.blank)'), im = top?.querySelector('img');
  if (!g || !(im?.complete && im.naturalWidth) && !top?.querySelector('.no-page')) return null;          // (no picture of it yet: the desk without it, as before)
  const dpr = devicePixelRatio || 1, root = sheetRoot(), mats = [];
  const lay = (tex, w, h, { x = 0, y = 0, a = 0, z = 0 }, order) => {
    const m = sheetMesh(tex, w, h, order);
    m.position.set(g.X + x, -(g.Y + g.H / 2 + y), z); m.rotation.z = -a * Math.PI / 180;
    m.userData.at = { x, y, a, X: m.position.x, Y: m.position.y };
    mats.push(m.material); root.add(m);
  };
  const paint = (img, el) => texOf(sheetFace(img, el, g.W, g.H, dpr));
  const soft = () => {                                               // (the shade about a sheet: style.css .pile-sheet's)
    const pad = 30, [c, x] = canvas(g.W + 2 * pad, g.H + 2 * pad, .5);
    x.filter = 'blur(3.5px)'; x.fillStyle = 'rgba(0,0,0,.5)'; x.fillRect(pad, pad + 6, g.W, g.H);
    return [texOf(c, { mip: false }), g.W + 2 * pad, g.H + 2 * pad];
  };
  let o = 1;
  lay(...soft(), { z: -1.5 }, o++);
  for (const [i, el] of [...box.querySelectorAll(':scope > .deck-stack > .stack-sheet')].entries()) {
    const t = new DOMMatrix(getComputedStyle(el).transform);
    lay(paint(null, el), g.W, g.H, { x: t.e, y: t.f, z: -1.3 + i * .05 }, o++);
  }
  for (const [i, el] of [...box.querySelectorAll(':scope > .deck-pile > .pile-sheet')].entries()) {
    const t = new DOMMatrix(getComputedStyle(el).transform), at = { x: t.e, y: t.f, a: Math.atan2(t.b, t.a) * 180 / Math.PI };
    lay(...soft(), { ...at, z: -1 + i * .1 }, o++);
    lay(paint(el.querySelector('img'), el), g.W, g.H, { ...at, z: -.95 + i * .1 }, o++);
  }
  lay(...soft(), { z: -.1 }, o++);
  lay(paint(im, top), g.W, g.H, {}, o++);
  R.scene.add(root); root.updateMatrixWorld(true);
  // (e 0..1: the sheets about the top one fanned out from under it to where they lie, a volume set down on them covering all of them)
  const spread = (e) => {
    for (const m of root.children) {
      const t = m.userData.at;
      m.position.x = t.X - t.x * (1 - e); m.position.y = t.Y + t.y * (1 - e); m.rotation.z = -t.a * e * Math.PI / 180;
    }
  };
  return sheets = { root, mats, spread };
}
function sheetsDrop() { sheetsGone(sheets); sheets = null; }
function sheetsGone(q) {
  if (!q) return;
  R?.scene.remove(q.root);
  for (const m of q.root.children) { m.geometry.dispose(); m.material.uniforms.map.value.dispose(); m.material.dispose(); }
}
// The room's light on a deck's sheets in the reader, as on a book's pages (roomTake): a white sheet as large as the window laid where
// the slide lies, for the frame its light is taken from alone, and that picture kept. Each sheet carries
// it as it falls where it lies, a picture over it that multiplies (deckLit; style.css .sheet-light): laid over the window, as a
// book's, it stayed behind as a sheet was taken up. Before, the lamp's own sheet lay over all of the window, the desk with it,
// which is lit in its own scene: twice as dark by night; and the slide, on its way to the study, went white
let blank = null, deckSheet = null, deckAt = null, deckOver = null;   // (deckAt: where the slide lay as it was taken)
function blankShow(on) {
  sheetsGone(blank); blank = null;
  if (!on) return;
  blank = { root: sheetRoot() };
  const [c, x] = canvas(4, 4, 1);
  x.fillStyle = '#fff'; x.fillRect(0, 0, 4, 4);         // (white, as a slide is: the picture of it is then what the light does to it)
  const m = sheetMesh(texOf(c, { mip: false }), innerWidth * 1.1, innerHeight * 1.1, 1);
  m.position.set(innerWidth / 2, -innerHeight / 2, 0);
  blank.root.add(m); R.scene.add(blank.root); blank.root.updateMatrixWorld(true);
}
function deckLightTake() {
  const d = Math.min(R.c.width / innerWidth, 1), [seen, s] = canvas(innerWidth, innerHeight, d);
  s.drawImage(R.c, 0, 0, innerWidth, innerHeight);
  deckSheet = seen;
  const g = deckGeom(); deckAt = { x: g.X - g.W / 2, y: g.Y, w: g.W, W: innerWidth, H: innerHeight };
  document.documentElement.dataset.room = '1';           // (the lamp's own sheet over the window not needed)
  deckLit();
}
// the light laid on the sheets as they lie now: the slide's, the pile's and the stack's (app.js as a slide is laid out, deck.js as its pile is)
function deckLit() {
  deckOver = null;
  if (!deckSheet || !deckUp()) return;
  const box = document.getElementById('pagebox'), d = deckSheet.width / deckAt.W, g0 = deckGeom();
  // (the slide moved or made larger since, the drawer opened or its size changed: the light goes with it till it is taken anew. Left where it was on
  // the window, the watch and the crystals lying beside the slide before were seen on it)
  const k = g0 ? g0.W / deckAt.w : 1, ox = g0 ? g0.X - g0.W / 2 - deckAt.x * k : 0, oy = g0 ? g0.Y - deckAt.y * k : 0;
  const on = (parent, rects, at) => {                    // (rects: the sheets, each [x, y, w, h, angle] on the window; at: their box on it, and in its parent)
    let c = parent.querySelector(':scope > .sheet-light');
    if (!c) { c = document.createElement('canvas'); c.className = 'sheet-light'; }
    if (parent.lastChild !== c) parent.append(c);
    const [x0, y0, w, h, left, top] = at;
    c.width = Math.ceil(w * d); c.height = Math.ceil(h * d);
    Object.assign(c.style, { left: `${left}px`, top: `${top}px`, width: `${c.width / d}px`, height: `${c.height / d}px` });
    const g = c.getContext('2d');
    g.scale(d, d); g.beginPath();
    for (const [x, y, sw, sh, a] of rects) {
      const s = Math.sin(a), c_ = Math.cos(a), cx = x + sw / 2 - x0, cy = y + sh / 2 - y0;
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([i, j], n) => g[n ? 'lineTo' : 'moveTo'](cx + (i * sw * c_ - j * sh * s) / 2, cy + (i * sw * s + j * sh * c_) / 2));
      g.closePath();
    }
    g.clip();
    g.drawImage(deckSheet, ox - x0, oy - y0, deckAt.W * k, deckAt.H * k);
  };
  const row = box?.querySelector(':scope > .row:not(.turning)'), top = row?.querySelector(':scope > .sheet:not(.blank)');
  if (top) { const r = lrect(top); on(row, [[r.left, r.top, r.width, r.height, 0]], [r.left, r.top, r.width, r.height, top.offsetLeft, top.offsetTop]); }
  for (const pile of box?.querySelectorAll(':scope > :is(.deck-pile, .deck-stack)') || []) {
    const r = Zoom.rect(pile), pad = 24, reach = Math.ceil(r.width * .09) + pad;
    const rects = [...pile.querySelectorAll(':scope > :is(.pile-sheet, .stack-sheet)')].map((el) => { const t = new DOMMatrix(getComputedStyle(el).transform); return [r.left + t.e, r.top + t.f, r.width, r.height, Math.atan2(t.b, t.a)]; });
    on(pile, rects, [r.left - reach, r.top - pad, r.width + reach + pad, r.height + 2 * pad, -reach, -pad]);
  }
}
// the same as one picture over the window, white where no sheet lies: for the reading glass
function deckLight() {
  if (!deckSheet || !deckUp()) return null;
  if (!deckOver) {
    const d = deckSheet.width / deckAt.W, [c, x] = canvas(innerWidth, innerHeight, d);
    x.fillStyle = '#fff'; x.fillRect(0, 0, innerWidth, innerHeight);
    for (const l of document.querySelectorAll('#pagebox .sheet-light')) { const r = Zoom.rect(l); x.drawImage(l, r.left, r.top, r.width, r.height); }
    Object.assign(c.style, { left: '0px', top: '0px', width: `${innerWidth}px`, height: `${innerHeight}px` });
    deckOver = c;
  }
  return deckOver;
}
function deckDark() {
  if (!deckSheet) return;
  deckSheet = deckOver = deckAt = null;
  for (const c of document.querySelectorAll('#pagebox .sheet-light')) c.remove();
}
const deskWanted = () => {
  const c = document.body.classList;
  return !FACE && !!window.WebGL2RenderingContext && (c.contains('book') || c.contains('deck'))
    && !['face', 'mode-list', 'layout-tb', 'unlaid'].some((k) => c.contains(k));
};
function deskTake() {
  if (!deskWanted() || !shelf || !R) { deskUp = false; return false; }
  R.c.classList.remove('shelf', 'over'); R.c.classList.add('desk');
  R.c.style.opacity = R.c.style.transition = '';
  R.c.onclick = R.c.onpointerdown = R.c.onpointerup = R.c.onpointermove = R.c.onwheel = null;
  R.c.title = '';
  if (!R.c.isConnected) document.body.prepend(R.c);
  deskUp = true;
  document.documentElement.dataset.desk = '1';
  window.Lamp?.placed();                               // (its light on the book alone now)
  deskAttach();
  starsPlace(0);
  deskFrame(true);
  return true;
}
// (the study's things in the scene without what only the study needs of them)
function deskAttach() {
  if (!shelf.grp.parent) { R.scene.add(shelf.grp); LU.shelfN.value = 0; if (tableMesh) fitTable(); }
}
// the picture of the desk alone: no open book (the reader has it), the camera square over it. only:
// where on the window something moved (the watch's dial): by day and nothing else changed, only that
// is drawn again
let deskStill = '';
function deskKey() {
  const lamp = window.Lamp, d = new THREE.Vector2();
  R.gl.getDrawingBufferSize(d);
  return JSON.stringify([Math.round(phase(performance.now()) * 200), lamp?.on?.() ? lamp.rig().key : 0, skyMode(), getSolarPrefs(), d.x, d.y,
    shelf.crystals.lightKey(), shelf.crystals.where().map((c) => [c.X, c.Y]), pagesAt(), pagesHidden(), S.desk?.watch, readerView(), window.DeskWatch?.state?.()?.at, window.DeskWatch?.state?.()?.side]);
}
// f run with the scene as the desk behind the reader has it: no open book (the reader has it), the
// camera square over it. f(m): whether the scene was up in front
let askDepth = 0;                                    // (in asDesk: a picture of the desk taken for the light, never shown: not measured, probe)
function asDesk(f) {
  askDepth++;
  const was = [cam.zoom, cam.k, cam.u, cam.p], sc = scene;
  cam.zoom = 1; cam.k = 1; cam.u = 0; cam.p = 0;
  const seen = sc && [sc.root.visible, sc.shadow.visible];
  if (sc) sc.root.visible = sc.shadow.visible = false;
  const m = mounted; mounted = false;
  try { return f(m); } finally {
    askDepth--;
    mounted = m;
    if (sc) [sc.root.visible, sc.shadow.visible] = seen;
    [cam.zoom, cam.k, cam.u, cam.p] = was;
  }
}
// a piece of the desk's picture drawn finer, for the reading glass (magnifier.js): the window's square
// at x, y of side css px into n × n px — the same scene, camera, light and shade as behind the pages.
// Its pixels, the bottom row first
let fine = null;
function deskCrop(x, y, side, n) {
  if (!R || !deskUp || mounted || cur || !shelf?.grp.parent) return null;
  if (fine?.n !== n) {
    deskCropDone();
    fine = { n, fine: new THREE.WebGLRenderTarget(n, n, { samples: 4 }), out: new THREE.WebGLRenderTarget(n, n, { depthBuffer: false }), data: new Uint8Array(n * n * 4) };
  }
  asDesk(() => {
    pagesLit();
    lyingShow(roomLit());
    frame(null, { x, y, side, n, fine: fine.fine, out: fine.out });
    lyingShow(false);
  });
  R.gl.readRenderTargetPixels(fine.out, 0, 0, n, n, fine.data);
  return fine.data;
}
function deskCropDone() { fine?.fine.dispose(); fine?.out.dispose(); fine = null; }
// a thing of the desk drawn alone, as the desk has it (the same camera and light), for the reader to
// carry over its pages: its picture of the window's rectangle x, y, w, h (css px), or null
function deskAlone(thing, x, y, w, h) {
  if (!R || !deskUp || mounted || cur || !shelf?.grp.parent) return null;
  const dpr = devicePixelRatio || 1, pw = Math.max(1, Math.round(w * dpr)), ph = Math.max(1, Math.round(h * dpr));
  const rt = new THREE.WebGLRenderTarget(pw, ph, { samples: 4 }), data = new Uint8Array(pw * ph * 4);
  asDesk(() => { thing.visible = true; frame(null, { alone: thing, rt, x, y, w: pw / dpr, h: ph / dpr }); });
  R.gl.readRenderTargetPixels(rt, 0, 0, pw, ph, data);
  rt.dispose();
  const [c, g] = canvas(pw, ph, 1), img = g.createImageData(pw, ph);
  for (let row = 0; row < ph; row++) {                 // (bottom row first; its colours times its cover)
    for (let i = 0, from = (ph - 1 - row) * pw * 4, to = row * pw * 4; i < pw * 4; i += 4) {
      const a = data[from + i + 3];
      for (let k = 0; k < 3; k++) img.data[to + i + k] = a ? Math.min(255, data[from + i + k] * 255 / a) : 0;
      img.data[to + i + 3] = a;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}
// (the desk drawn whole is a frame of the card's whole, 4x multisampled at rest: a page turn's start asked for it five, six times
// in 30 ms — the body's classes, the lamp, the watch's wake, each its own — and the card, so far behind, drew the leaf's first
// frames as 70-100 ms ones. Asked for without force, a draw is Sched.redraw's: one in the next animation frame for every ask of a frame, none
// within 12 ms of the last, and while a turn is being got ready — its pictures, the page laid out — one in 70 ms: its own first frame, forced, draws it all)
const deskSkip = () => !R || mounted || !deskUp || cur || (S.resizing && deskUp && !mounted) || !shelf?.grp.parent;
function deskFrame(force = false, only = null, under = false) {
  if (!R || (!force && (mounted || !deskUp || cur)) || (S.resizing && deskUp && !mounted)) return;
  if (!shelf?.grp.parent) return;
  const draw = (o, u) => asDesk((m) => deskDraw(m && !u, o));         // (under: the reader's pages still before it)
  if (force || tl) Sched.redraw(() => draw(only, under), true, { key: 'desk' });
  else Sched.redraw(() => { if (!deskSkip()) draw(null, false); }, false, { key: 'desk', gap: S.turn.state !== 'idle' ? 70 : 12 });   // (looked at again when it is drawn: the desk may have gone)
}
let viewsRaf = 0;
function paceViews() {
  if (viewsRaf || !shelf?.crystals) return;
  viewsRaf = requestAnimationFrame(() => {
    viewsRaf = 0;
    if (!deskUp || mounted || !shelf?.grp.parent) return;      // (gone: the next draw takes them)
    const ph = phase(performance.now()), on = window.Lamp?.on?.();
    asDesk(() => crystalViews(ph, on, performance.now()));
    if (shelf.crystals.busy()) paceViews(); else deskFrame();
  });
}
function deskDraw(m, only) {
  const stars = starsSeen();
  if (stars.length) {                                  // (their fires as the hour has the room)
    const ph = phase(performance.now()), on = window.Lamp?.on?.();
    // (what they see of the room: all of it first time; after, a face is some 15 ms, and a move of the stars needs twelve — all taken in one frame
    // it was the 300 ms hitch at the end of the fill's move. One now, the rest a frame each, the desk drawn again when they are all in)
    if (shelf.crystals.busy()) { crystalViews(ph, on, performance.now()); paceViews(); }
    shelf.crystals.light(ph, performance.now() / 1000);
  }
  pagesLit();
  if (!roomLit()) shelf.crystals.caustics(R.gl);        // (their light on the desk, the room's light or no)
  // (the true book: its pages are the picture's own, lit here: no light to be taken for the HTML's)
  const live = TB && !m && trueShow();
  lyingShow(live || (!m && roomLit() && !pagesHidden()));
  const take = !m && !live && roomWanted();             // (the light on the pages to be taken anew)
  // (by night the flames waver over all of it: all drawn again)
  const key = !m && roomLit() && deskKey(), size = key && R.gl.getDrawingBufferSize(new THREE.Vector2());
  // (a part drawn again: the watch's hand, by night; and the leaf in the air, in the true book, whose pictures are the same all round it: the
  // rest of the desk — the stars, the shelf — as the last whole frame left it. Else every frame drew all the desk, the stars ray traced to
  // the pixel, and a turn took the frames of a game)
  const part = only && !take && key && key === deskStill && (phase(performance.now()) > .68 || (live && tl)) && !starsAnim && !rvFrom && !rvNext && post?.holds(size.x, size.y) ? only : null;
  if (take) shelf.crystals.quiet(true);                // (the room's light alone is taken: theirs is laid by pageGlow)
  const own = !m && sheets;                            // (a deck's sheets made for the way: not in the desk under the reader's own, nor in the light taken for those)
  if (own) own.root.visible = false;
  if (deckUp()) blankShow(take);
  flatView = take;                                     // (drawn square over the book, as its pages lie: see flatView)
  frame(part);
  flatView = false;
  if (deckUp()) blankShow(false);
  if (take) { roomTake(); shelf.crystals.quiet(false); lookAgain(); }
  const glow = !m && !live && pageGlow();
  if (take || glow) frame();
  if (own) own.root.visible = true;
  // (not while the desk is on its way with the drawer: the pages lie where they will be, and are measured there)
  if (live && lying?.live && !lying.held && !tl && !rvFrom && !rvNext && !document.body.classList.contains('bk-leaf')) trueApply(lying);
  lyingShow(false);
  if (key && !m) deskStill = rvFrom || rvNext ? '' : key;
  if (m) return;
  starHits(stars);
  // (the reading glass, if over it: what of the desk was drawn, and whether the light on the pages is new)
  document.dispatchEvent(new CustomEvent('deskpaint', { detail: { part, lit: take || glow } }));
}
// the open book lying at the desk's middle, if one does: its pages take the stars' light
function pagesLit() {
  const p = S.desk?.page, v = readerView();
  const lies = sheets?.root.visible && sheets.mats[0].uniforms.opacity.value > .99;
  const open = mounted ? (scene ? scene.phi < .02 : lies) : true;     // (read, it lies open; else as its model has it, or a deck's sheets)
  shelf.crystals.pages(p && v && open ? { w: p.w, h: p.h, deck: deckUp(), z: TABLE_Z - v.zt / v.m + .8 * worldMm() } : null);
}
// ---------------------------------------------------------------- the room's light on the reader's pages
// The reader's pages are the window's own (HTML), over the desk's picture. Under them lies the open
// book itself, the very model that rises with the camera, its pages blank paper: its case, spine,
// headbands, bookmark and shadow are seen about the reader's pages (in place of the reader's own
// drawing of them), and its paper takes the light that falls there — the sun, the sky in the window,
// the flames, the lamp, the shade of the gutter and of what stands near —, which is then laid over the
// reader's pages (#roomLight: what darkens them multiplied, #roomShine: what brightens them dodged).
// Taken again only when it changes
let litBox = null, litKey = '', lyingKey = '', lyingRest = '', sheetsDrawn = 0;
// on the window: each side's page with its stack, [x, y, w, h] (left, right)
function pagesAt() {
  if (deckUp()) return deckGeom() ? [[0, 0, innerWidth, innerHeight]] : null;   // (a deck's sheets, wherever they lie: deckLit)
  if (document.getElementById('bookShadow')?.hidden !== false) return null;
  const out = ['pagebox', 'trans'].map((id) => {
    const parts = [...document.querySelectorAll(`#${id} > .row:not(.turning) > :is(.sheet:not(.blank), .edges)`)]
      .map((e) => window.Zoom.rect(e)).filter((r) => r.width > 1 && r.height > 1);
    if (!parts.length) return null;
    const x0 = Math.min(...parts.map((r) => r.x)), y0 = Math.min(...parts.map((r) => r.y));
    return [x0, y0, Math.max(...parts.map((r) => r.right)) - x0, Math.max(...parts.map((r) => r.bottom)) - y0];
  });
  return out.some(Boolean) ? out : null;
}
// where the reader draws paper on the window, outlines of points: its pages and their stacks
function paperAt() {
  const out = [];
  for (const row of document.querySelectorAll('#pagebox > .row:not(.turning), #trans > .row:not(.turning)')) {
    for (const e of row.querySelectorAll(':scope > .sheet:not(.blank)')) {
      const r = window.Zoom.rect(e);
      if (r.width > 1) out.push([[r.left + .5, r.top + .5], [r.right - .5, r.top + .5], [r.right - .5, r.bottom - .5], [r.left + .5, r.bottom - .5]]);
    }
    const svg = row.querySelector(':scope > .edges > svg');
    if (!svg) continue;
    const r = window.Zoom.rect(svg);
    for (const pg of svg.querySelectorAll('polygon')) {
      out.push(pg.getAttribute('points').trim().split(/\s+/).map((q) => q.split(',').map(Number)).map(([x, y]) => [r.left + x, r.top + y]));
    }
  }
  return out;
}
// (the reader's pages not shown — a book on its way: nothing to lie under them. Drawn then, a blank
// book lay on the desk before the one carried to it came)
const pagesHidden = () => document.body.classList.contains('bk-hide');
// (a leaf in the air: the light on the pages stays as taken, and the book under them as made. Taken
// anew as a turn began — for stacks a leaf thicker or thinner — it held the first frames up; and a
// frame drawn before the new pages were laid out, by night at every flicker of the candles, took the
// light off the pages altogether for a moment. Taken again as the leaf lies down: app.js 'deskchange')
const leafUp = () => S.turn.pend.size > 0;                     // (the reader's rows frozen for a turn and not yet gone: app.js)
// the book lying there, made anew when it or its layout changes
function lyingState() {
  const g = spread(true), p = S.units[S.ui]?.[0];
  if (!g || !S.book || p === undefined) return null;
  const th = thickOf(g.H, S.book, p), dpr = devicePixelRatio || 1;
  const sheets = ['#pagebox > .row:not(.turning) .sheet.verso', '#trans > .row:not(.turning) .sheet.recto'].map((q) => !document.querySelector(q).classList.contains('blank'));
  // (the layout's numbers to a hundredth of a pixel: while the window moves — the fill's — the layout it measures came out a ten-thousandth
  // of a pixel one way or the other from frame to frame, and each time the model was made anew, shaders and all, ~100 ms the frame drawn then)
  const rest = JSON.stringify([S.book.id, S.book.title, g, sheets, Math.round(th.r * 2), Math.round(th.l * 2), dpr, innerWidth, innerHeight],
    (k, v) => typeof v === 'number' ? Math.round(v * 100) / 100 : v);
  // (the true book: the pictures of the sheets, as they are had now; none of them yet, or not for this
  // layout: the blank paper, and the reader's pages as they are)
  const pics = tbWants() ? trueFaces(g, p) : null;
  const key = rest + (pics ? SIDES.map((s) => bmId(pics[s])).join() : '0');
  return { g, p, sheets, pics, key, rest, dpr, what: [S.book.id, p, sheets].join() };
}
function lyingMade() {
  if (lying && lying.fr.parent !== R.scene) lying = null;
  // (nor while a turn is in hand: the new pages laid out before the leaf is up — a jump's, its stacks changed — were the model made anew
  // for a frame or two, the spread it goes to seen before the leaf that uncovers it)
  if (lying && (leafUp() || (TT && S.turn.state !== 'idle'))) return lying;
  // (nor while the desk is moved aside for the drawer: the book goes with the desk as it lies there, lit; made anew in the new size its pictures were
  // not there yet, and the reader's bare pages stood in for it half a second, white, no lamp on them)
  if (lying?.live && (rvFrom || rvNext)) return lying;
  // (no pages laid out to go under: the one made before. A move still under way does not hold it
  // back: drawn when the scene has just gone from over a book newly set, the last book's lay there)
  const st = lyingState();
  if (!st) return lying;
  const { g, p, sheets, pics, key, rest, dpr, what } = st;
  // (as it was made for: also when the desk came back before the pictures for its other size were there)
  if (lying && key === lyingKey) { lying.held = false; return lying; }
  // (the desk moved and the book drawn larger or smaller with it: till its pictures are there in the new size it is seen as it was made, as much
  // larger or smaller by the camera. Taken away for the reader's flat pages and put back a second later, it was two books by turns)
  if (lying?.live && !pics && lying.what === what && performance.now() < movedTill) { lying.held = true; lying.maps = null; return lying; }
  // (the model as it was, but a sheet's picture come anew — the translation as the reader's page has set its type, asked for once the page is
  // laid out — put on it in place: not the model made again, shaders and all, a tenth of a second the frame drawn then)
  if (lying?.live && pics && rest === lyingRest && retex(lying, pics)) { lyingKey = key; lying.held = false; return lying; }
  // (the model it replaces let go of after the new one is made, not before: its shaders still held, the new one's are found in three's cache and
  // not linked over again, ~100 ms the frame drawn then, as often as the layout measured differed by a half pixel — a fill's move)
  const old = lying;
  lying = null; lyingKey = ''; lyingRest = '';
  const sheet = (w, h, colour = PAPER) => {
    const [c, x] = canvas(Math.max(1, w), Math.max(1, h), 1);
    if (colour) { x.fillStyle = `rgb(${colour.join(',')})`; x.fillRect(0, 0, c.width, c.height); }
    return c;
  };
  // (a side with no page: nothing there but its board)
  const face = (has) => sheet(Math.round(g.W * dpr), Math.round(g.H * dpr), has ? PAPER : null);
  lying = pics ? build(g, pics, S.book, p)
    : build({ ...g, vp: g.vp && PAPER, rp: g.rp && PAPER },
      { verso: face(sheets[0]), recto: face(sheets[1]), vbase: sheet(4, 4), rbase: sheet(4, 4) }, S.book, p);
  lying.live = !!pics; lying.what = what;
  if (pics) { trueInk(lying); tissue.pressNow(lying, pressedOn()); warmSoon(1500); }
  setPlace(lying); setPhi(lying, 0, light()); markMove(lying, 1);
  // (a program is let go of with the last material that has it, and taken up by a material as the program is found for it: the old
  // model's gone only after the new one's shaders are got, for the scene's own target)
  if (old && R) {
    try { eyes().compile(R.gl, lying.fr, R.cam, R.scene); eyes().compile(R.gl, lying.shadow, R.cam, R.scene); } catch { /* (found as it is drawn) */ }
    const spare = new Set();
    lying.root.traverse((m) => { if (m.isMesh) for (const mat of [].concat(m.material)) { if (mat.map) spare.add(mat.map); for (const v of Object.values(mat.uniforms || {})) if (v.value?.isTexture) spare.add(v.value); } });
    dispose(old, spare);
  }
  lying.fr.visible = lying.shadow.visible = false;
  lyingKey = key; lyingRest = rest;
  return lying;
}
// the pictures of a model's sheets changed for others of the same size: its textures made of them, the card given them before they are put on
function retex(sc, pics) {
  if (!sc.pics || !R) return false;
  const swaps = [];
  for (const sd of SIDES) {
    const was = sc.pics[sd], now = pics[sd];
    if (was === now) continue;
    const t0 = shared.get(was);
    if (!t0 || !now || was.width !== now.width || was.height !== now.height) return false;
    swaps.push([sd, was, t0, now]);
  }
  for (const [sd, was, t0, now] of swaps) {
    const t1 = texOf(now, { share: true });
    if (!toCard(t1)) return false;
    sc.root.traverse((m) => { for (const mt of [].concat(m.material || [])) for (const u of Object.values(mt.uniforms || {})) if (u.value === t0) u.value = t1; });
    shared.delete(was); t0.dispose();
    Faces.hold(now); Faces.release(was);
    sc.pics[sd] = now;
  }
  return true;
}
// (seen only while the desk's picture behind the reader is drawn)
function lyingShow(on) {
  if (deckUp()) { if (lying) lyingDrop(); return; }          // (a deck lies on the desk as a sheet, the reader's: no model of a book under it)
  const sc = on ? lyingMade() : lying;
  if (!sc) return;
  sc.fr.visible = sc.shadow.visible = on;
  if (on) { castShadow(sc); sc.cast.visible = false; }
}
function lyingDrop() { if (lying && R) dispose(lying); lying = null; lyingKey = ''; lyingRest = ''; }
// ---- the true book
// the sheets' pictures for the layout as it is, all four, or null (Faces: asked for on the way, and the
// desk drawn again when they come)
let facesAsk = '', tbHeld = false;
function trueFaces(g, p) {
  const f = Object.fromEntries(SIDES.map((s) => [s, Faces.get(p, s)]));
  if (fits(g, f)) return f;
  const ask = `${S.book.id}|${p}|${g.W}|${g.H}|${devicePixelRatio}`;
  if (facesAsk !== ask && !pagesHidden()) {
    facesAsk = ask;
    Faces.need(p, 20000, SIDES, undefined, () => facesAsk === ask && ok()).then(() => { if (facesAsk === ask) { facesAsk = ''; redesk(); } });
  }
  return null;
}
// the pictures of the page laid out now had (ms: waited for as long as that), and the desk drawn with them: so that what comes next into sight
// is the book, not its flat pages first (app.js, steady)
async function trueReady(ms) {
  const p = S.units[S.ui]?.[0];
  if (!TB || !R || p === undefined || deckUp() || !deskWanted()) return;
  const f = await Faces.need(p, ms, SIDES);
  // (not there in that time, its letters changed: the book as it was till they are, and then they are put on it, lyingMade)
  if (!have(f)) movedTill = performance.now() + 8000;
  cancelAnimationFrame(deskRaf);
  await deskNow(true);
}
// the model of the book as the reader has it laid out, made of the pictures: seen in place of the
// reader's pages (put out of sight, but still there to be clicked: bk-true), or not yet / not now (a
// leaf turning: the pages' own) and then they are what is seen
// (not while a leaf is turning, and not till the turn in hand is over: then drawn again)
function tbWants() {
  if (tbHeld && !leafUp() && S.turn.state === 'idle') tbHeld = false;      // (else drawn again when the turn is over: 'turn:idle', below)
  // (the reading glass, taken up: its picture is made from the reader's pages and the light laid over them, magnifier.js,
  // till it is made of the model: ISSUE-41, step 5)
  return TB && !deckUp() && !tbHeld && !document.body.classList.contains('glassing');
}
addEventListener('turn:idle', () => { if (tbHeld) redesk(); });
function trueShow() {
  const sc = tbWants() && !pagesHidden() && deskWanted() ? lyingMade() : null;
  const on = !!sc?.live && (!leafUp() || document.body.classList.contains('bk-leaf'));
  trueSet(on);
  if (on) document.documentElement.dataset.room = '1';       // (the case, shadow and ribbon: the model's; kept so whatever put the legacy light away)
  return on;
}
function trueSet(on) {
  const c = document.body.classList;
  if (c.contains('bk-true') === on) return;
  c.toggle('bk-true', on);
  if (!on) trueFlat();
  if (on) {
    roomDark(); pageDark();                                  // (the light laid over the reader's pages: the model's own now)
    document.documentElement.dataset.room = '1';             // (the case, shadow and ribbon: the model's)
  } else if (!deckSheet && (!litBox || litBox.hidden)) delete document.documentElement.dataset.room;
  document.dispatchEvent(new CustomEvent('truebook', { detail: { on } }));
}
// Where the model's page of each side is on the window: the reader's page, laid out flat at the window's
// scale, is mapped onto it — a scale and a shift (the eye is square over the book, so the page's plane,
// seen from it, only grows or shrinks about the eye by how high it lies: the right page, the top of the
// thicker stack, is the window's plane itself, the left one lower) — fitted to the page's flat part, and
// off from it only where the leaf bends down into the gutter
function trueMap(sc) {
  const g = sc.g, out = [];
  sc.fr.updateMatrixWorld(true);
  for (const [b, sel, xs] of [[sc.left, '#pagebox > .row:not(.turning) .sheet.verso', [g.vx, -bendReach(g.W, sc.left.Tz) - 3]],
    [sc.right, '#trans > .row:not(.turning) .sheet.recto', [bendReach(g.W, sc.right.Tz) + 3, g.W]]]) {
    const P = [], Q = [];
    for (const x of xs) for (const y of [0, g.H]) { P.push([g.X + x, g.Y + y]); Q.push(scr(b.grp.localToWorld(V(x, y, 0)))); }
    const mean = (A, i) => A.reduce((a, q) => a + q[i], 0) / A.length, px = mean(P, 0), py = mean(P, 1), qx = mean(Q, 0), qy = mean(Q, 1);
    let num = 0, den = 0;
    P.forEach((p_, i) => { num += (p_[0] - px) * (Q[i][0] - qx) + (p_[1] - py) * (Q[i][1] - qy); den += (p_[0] - px) ** 2 + (p_[1] - py) ** 2; });
    const s = num / den, tx = qx - s * px, ty = qy - s * py;
    out.push({ sel, s, tx, ty, err: Math.max(...P.map((p_, i) => Math.hypot(s * p_[0] + tx - Q[i][0], s * p_[1] + ty - Q[i][1]))) });
  }
  return out;
}
// the reader's two pages put where the model's are (translate and scale from the window's corner of the sheet's
// own layout position), each a map of its own: a page that is as it is laid out is not touched
function trueApply(sc) {
  const maps = trueMap(sc);
  if (maps.some((m) => !(m.s > .5 && m.s < 2))) return;                  // (no camera yet)
  const near = Math.max(maps[0].s, maps[1].s);
  if (Math.abs(near - 1) > 2e-5 && !trueApply.again) {                      // (the nearer page's plane to the window's scale exactly)
    tbLens *= near; trueApply.again = true;
    try { frame(); } finally { trueApply.again = false; }
    return trueApply(sc);
  }
  sc.maps = maps;
  for (const m of maps) {
    const el = document.querySelector(m.sel);
    if (!el) continue;
    const L = lrect(el), same = Math.abs(m.s - 1) < 1e-4 && Math.abs(m.tx) < .01 && Math.abs(m.ty) < .01;
    const tr = { s: same ? 1 : m.s, tx: same ? 0 : (m.s - 1) * L.left + m.tx, ty: same ? 0 : (m.s - 1) * L.top + m.ty };
    if (same) { if (el._tb) { delete el._tb; el.style.transform = el.style.transformOrigin = ''; } continue; }
    if (el._tb && Math.abs(el._tb.s - tr.s) < 1e-5 && Math.abs(el._tb.tx - tr.tx) < .01 && Math.abs(el._tb.ty - tr.ty) < .01) continue;
    el._tb = tr;
    el.style.transformOrigin = '0 0';
    el.style.transform = `translate(${tr.tx}px, ${tr.ty}px) scale(${tr.s})`;
  }
}
// What the reader has marked on the pages — pencil, red ink, the printer's hand, rings (marks.js: svg on each
// sheet), the green line under a sentence with a note, what is selected — drawn on the model's pages' own layer
// (sc.ink: multiplied on the paper in the shader), from the sheets as they are: laid again as soon as any of it
// changes
const HOSTS = ['#pagebox > .row:not(.turning) .sheet.verso', '#trans > .row:not(.turning) .sheet.recto'];
function inkSvg(x, node, alpha) {
  for (const e of node.children) {
    const op = +(e.getAttribute('opacity') ?? 1) * alpha;
    if (e.tagName === 'g') {
      x.save();
      const m = /rotate\(([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\)/.exec(e.getAttribute('transform') || '');
      if (m) { x.translate(+m[2], +m[3]); x.rotate(+m[1] * Math.PI / 180); x.translate(-m[2], -m[3]); }
      inkSvg(x, e, op);
      x.restore();
    } else if (e.tagName === 'path') {
      x.globalAlpha = op; x.strokeStyle = getComputedStyle(e).stroke; x.lineWidth = +e.getAttribute('stroke-width') || 1; x.lineCap = 'round'; x.lineJoin = 'round';
      x.stroke(new Path2D(e.getAttribute('d')));
    } else if (e.tagName === 'image') {                     // (the wax seal, seal.js: its own colours in every theme)
      const im = window.Sealed?.image();
      if (im) { x.save(); x.globalAlpha = op; if (document.body.classList.contains('theme-invert')) x.filter = 'none'; x.drawImage(im, +e.getAttribute('x'), +e.getAttribute('y'), +e.getAttribute('width'), +e.getAttribute('height')); x.restore(); }
    } else if (e.tagName === 'text') {
      if (!op) continue;
      const cs = getComputedStyle(e);
      x.globalAlpha = op; x.fillStyle = cs.fill; x.font = `${e.getAttribute('font-size')}px ${cs.fontFamily}`;
      x.textAlign = e.getAttribute('text-anchor') === 'end' ? 'right' : 'left'; x.textBaseline = 'middle';
      x.fillText(e.textContent, +e.getAttribute('x'), +e.getAttribute('y'));
    }
  }
}
function trueInk(sc, sides = [0, 1]) {
  if (!sc?.ink || sc.held) return;                         // (held: the pages it is drawn from are of another size than it, lyingMade)
  const dpr = devicePixelRatio || 1, sel = getSelection();
  for (const i of sides) {
    const host = document.querySelector(HOSTS[i]), ink = sc.ink[i];
    if (!ink) continue;
    const { c, x } = ink;
    let drew = false;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.globalAlpha = 1; x.filter = 'none';
    x.clearRect(0, 0, c.width, c.height);
    if (host) {
      const f = getComputedStyle(host).filter;                // (under the page's own filter: dim, inverted)
      x.filter = f && f !== 'none' ? f : 'none';
      const base = host.getBoundingClientRect(), z = base.width / host.offsetWidth || 1;
      const to = (r, o = base, k = z) => ({ x: (r.left - base.left) / z, y: (r.top - base.top) / z, w: r.width / z, h: r.height / z });
      // a line under a sentence with a note
      x.fillStyle = 'rgba(46,160,90,.30)';
      for (const el of host.querySelectorAll('.sent.noted')) {
        const em = parseFloat(getComputedStyle(el).fontSize) * .28;
        for (const r of el.getClientRects()) { const b = to(r); x.fillRect(b.x, b.y + b.h - em, b.w, em); drew = true; }
      }
      x.fillStyle = '#bfe6cb';
      for (const el of host.querySelectorAll('.hlrect.noted')) { const b = to(el.getBoundingClientRect()); x.fillRect(b.x, b.y + b.h - 4, b.w, 4); drew = true; }
      const fr = host.querySelector(':scope > iframe'), doc = fr?.contentDocument;
      if (doc) {
        const fz = fr.getBoundingClientRect().width / doc.documentElement.clientWidth || 1, fb = fr.getBoundingClientRect();
        const inFrame = (r) => ({ x: (fb.left + r.left * fz - base.left) / z, y: (fb.top + r.top * fz - base.top) / z, w: r.width * fz / z, h: r.height * fz / z });
        for (const el of doc.querySelectorAll('#hl-layer .hlrect.noted')) { const b = inFrame(el.getBoundingClientRect()); x.fillRect(b.x, b.y + b.h - 5 * fz / z, b.w, 5 * fz / z); drew = true; }
        // (selected in the page's frame)
        const fs = fr.contentWindow.getSelection();
        x.fillStyle = 'rgba(120,170,255,.55)';
        if (fs && !fs.isCollapsed) for (let k = 0; k < fs.rangeCount; k++) for (const r of fs.getRangeAt(k).getClientRects()) { const b = inFrame(r); x.fillRect(b.x, b.y, b.w, b.h); drew = true; }
      }
      // (selected here)
      x.fillStyle = 'rgba(120,170,255,.55)';
      if (sel && !sel.isCollapsed) for (let k = 0; k < sel.rangeCount; k++) for (const r of sel.getRangeAt(k).getClientRects()) {
        const b = to(r);
        if (b.x + b.w > 0 && b.x < host.offsetWidth && b.y + b.h > 0 && b.y < host.offsetHeight) { x.fillRect(b.x, b.y, b.w, b.h); drew = true; }
      }
      const svg = host.querySelector(':scope > svg.marks');
      if (svg && svg.querySelector('path, text, image')) { inkSvg(x, svg, 1); drew = true; }
    }
    x.globalAlpha = 1; x.filter = 'none';
    // (bare, and bare before: what is on the card is that, not sent again, a picture of the page's size)
    if (drew || ink.drew) ink.tex.needsUpdate = true;
    ink.drew = drew;
  }
}
// ---- the tissue over the translation (tissue3d.js the sheet, tissue.js when it is there and what is pressed down)
const tissue = !TB ? null : makeTissue({ THREE, litMat, texOf, canvas, draw: () => deskFrame(true),
  page: () => { const sc = lying; return sc?.live && !sc.held && !mounted && deskUp && !leafUp() && document.body.classList.contains('bk-true') ? { root: sc.root, W: sc.W, H: sc.H, top: sc.right.top, reach: innerWidth - sc.g.X + 60 } : null; } });
// the sentences pressed down, and where on the page each stands
function pressedOn() {
  const want = new Map(), host = document.querySelector(HOSTS[1]);
  if (!host || !tissue.on() || !window.Tissue?.on()) return want;
  const base = host.getBoundingClientRect(), z = base.width / host.offsetWidth || 1;
  for (const f of window.Tissue.held()) {
    const rects = [];
    for (const el of S.zh.get(f) || []) if (host.contains(el)) for (const r of el.getClientRects()) if (r.width > .5) rects.push([(r.left - base.left) / z, (r.top - base.top) / z, r.width / z, r.height / z]);
    if (rects.length) want.set(f, rects);
  }
  return want;
}
const tissuePress = () => { if (tissue && lying?.live && !lying.held) tissue.press(lying, pressedOn()); };
// (seen: its coming or going shown, where the page is)
const tissueLay = (on, seen) => tissue?.move(on, seen).then(() => { if (!on && lying) tissue.pressNow(lying, new Map()); });
let inkRaf = 0;
function inkSoon() {
  if (!TB || inkRaf) return;
  inkRaf = requestAnimationFrame(() => {
    inkRaf = 0;
    // (not while a leaf is over: the sheets in the page are the new ones by then and the model still the old, its ink the leaf's)
    if (!lying?.live || !document.body.classList.contains('bk-true') || (S.turn && S.turn.state !== 'idle')) return;
    trueInk(lying);
    deskFrame();
  });
}
if (TB) for (const e of ['marks']) document.addEventListener(e, inkSoon);
if (TB) document.addEventListener('selectionchange', inkSoon);
// the lens for the reading pose, as this model has it (before the camera comes down onto it: no jump as it lands)
function trueLens(sc) {
  const was = [cam.zoom, cam.k, cam.u, cam.p, sc.phi];
  cam.zoom = 1; cam.k = 1; cam.u = 0; cam.p = 0;
  askDepth++;                                        // (measuring draws, never shown: not measured by the probe)
  try {
    for (let i = 0; i < 2; i++) {
      frame();
      const m = trueMap(sc);
      if (m.some((q) => !(q.s > .5 && q.s < 2))) break;
      const near = Math.max(m[0].s, m[1].s);
      if (Math.abs(near - 1) < 2e-5) break;
      tbLens *= near;
    }
  } finally { askDepth--; [cam.zoom, cam.k, cam.u, cam.p] = was; }
  frame();                                           // (drawn again as the camera is: the canvas is shown after this, not the reading pose measured)
}
// Where the model's page lies under a point of the window, as the reader's own page has it (window px, as laid
// out): the ray through the point meets the bent leaf, its picture's coordinates there say where on the sheet it
// is. The reader's page is only a flat map of it (trueMap), true but where the leaf goes down into the gutter
// (a few px at the first line of type by it in a thick book, a score at the page's very edge), so what is
// pointed at there is moved to where the reader's page has it (trueRemap)
const _rc = new THREE.Raycaster(), _ra = new THREE.Vector3(), _rb = new THREE.Vector3();
function trueHit(cx, cy) {
  const sc = lying;
  if (!sc?.live || !R) return null;
  const cm = R.cam, dpr = devicePixelRatio || 1, nx = cx / innerWidth * 2 - 1, ny = 1 - cy / innerHeight * 2;
  sc.fr.updateMatrixWorld(true);
  cm.matrixWorld.copy(cm.matrixWorldInverse).invert();
  // (two points of the ray, both in front of the eye: this projection's far plane (ndc z = 1) lies behind it)
  _ra.set(nx, ny, -1).applyMatrix4(cm.projectionMatrixInverse).applyMatrix4(cm.matrixWorld);
  _rb.set(nx, ny, 0).applyMatrix4(cm.projectionMatrixInverse).applyMatrix4(cm.matrixWorld);
  _rc.ray.origin.copy(_ra); _rc.ray.direction.copy(_rb).sub(_ra).normalize();
  for (const [i, b] of [[0, sc.left], [1, sc.right]]) {
    const hit = _rc.intersectObject(b.top, false)[0];
    if (!hit?.uv) continue;
    const im = b.top.material.uniforms.map.value.image;
    return { side: i, x: sc.g.X + (i ? 0 : sc.g.vx) + hit.uv.x * im.width / dpr, y: sc.g.Y + hit.uv.y * im.height / dpr };
  }
  return null;
}
let remapping = false;
function trueRemap(e) {
  if (remapping || !lying?.live || !document.body.classList.contains('bk-true') || !e.target.closest?.('.sheet, #trans')) return;
  const h = trueHit(e.clientX, e.clientY);
  if (!h) return;
  // (the sheet's own map onto the window, trueMap: where the reader's page has the point that the model has here)
  const m = lying.maps?.[h.side];
  if (!m) return;
  const wx = m.s * h.x + m.tx, wy = m.s * h.y + m.ty;
  if (Math.hypot(wx - e.clientX, wy - e.clientY) < 1.5) return;
  e.stopImmediatePropagation();
  const at = document.elementFromPoint(wx, wy);
  if (!at) return;
  remapping = true;
  try {
    at.dispatchEvent(new MouseEvent(e.type, { bubbles: true, cancelable: true, composed: true, view: window, clientX: wx, clientY: wy,
      screenX: e.screenX, screenY: e.screenY, button: e.button, buttons: e.buttons, detail: e.detail, altKey: e.altKey, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey }));
  } finally { remapping = false; }
}
if (TB) for (const ev of ['mousemove', 'click']) document.addEventListener(ev, trueRemap, true);
function trueFlat() {
  for (const el of document.querySelectorAll('.sheet')) if (el._tb) { delete el._tb; el.style.transform = el.style.transformOrigin = ''; }
}
// a turn about to begin with the old (flat) leaf: the reader's pages and the light laid over them are
// what is seen for its length (until the leaf is in the model: ISSUE-41, step 3)
async function trueRelease() {
  if (!TB) return;
  tbHeld = true;
  if (!document.body.classList.contains('bk-true')) return;
  trueSet(false);
  deskFrame(true);
  await twoFrames();
}
// ---- the leaf turning (ISSUE-41, step 3; the leaf's own geometry in leaf.js)
// The leaf is a sheet of particles in the study's own scene: its first face the page it lifts, its back the page it comes
// to (their pictures as the model's own pages have them, ink and all), under the same light. The new spread's page the
// leaf uncovers is the new model's, shown in place of the old; at the landing the new model is the one shown. Behind
// on by default (localStorage.trueTurn = '0', or trueBook = '0': off): else the leaf is the old flat one, on a canvas of its own.
const TT = TB && (() => { try { return localStorage.getItem('trueTurn') !== '0'; } catch { return true; } })();   // (on unless set to '0')
let tl = null;
const TTS = (() => { try { return Math.max(1, +localStorage.getItem('trueTurnSlow') || 1); } catch { return 1; } })();   // (for tests: the turn slowed n times)
// the page's columns from the spine out, as its top strip has them: [{ x, z (the model's), d (how far across the page
// the picture is, 0 at the spine, 1 at the fore-edge), xp (out from the spine, + along the page) }]
function leafCols(sc, b, side) {
  sc.fr.updateMatrixWorld(true);
  const pos = b.top.geometry.attributes.position, uv = b.top.geometry.attributes.uv, rs = b.top.geometry.attributes.rest, n = pos.count / 2, out = [];
  for (let k = 0; k < n; k++) {
    const w = b.grp.localToWorld(new THREE.Vector3(pos.getX(2 * k), pos.getY(2 * k), pos.getZ(2 * k)));
    sc.root.worldToLocal(w);
    const u = uv.getX(2 * k);
    out.push({ x: w.x, z: w.z, d: Math.min(1, Math.max(0, side > 0 ? u : 1 - u)), xp: side * w.x, r: [rs.getX(2 * k), rs.getY(2 * k), rs.getZ(2 * k)] });
  }
  if (side < 0) out.reverse();
  return out;
}
// ---- the middle leaves of a jump
// A jump plays up to LEAF_MAX leaves, the first lifting the page read, the last landing the page come to; those between are sheets of the book
// that no picture is made of (the server sets a page in a Chrome of its own, a quarter of a second and the card's, ten of them were the jump's
// delay). Their faces are drawn here, small, from the pages' own text — the original's lines on the face that is its, the translation's on the
// other — set as a page is, on paper of the tone of the faces had (400 px across and blurred, as a page is going by at this speed). A page whose
// text is not to be had, bars of the same measure: not the page come to, over again. The k-th leaf is the sheet s_k of the n turned: the first
// sheet the page read, the last the one before the page come to, the rest between them evenly.
const RIFFLE_W = 400;
let riffle = null;                                   // { key, front: [canvas|null], back: [canvas|null] } for the jump about to be played
const soft = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };
function toneOf(bm, was) {
  if (!bm) return was;
  const [c, x] = soft(16, 16);                         // (a canvas of the CPU's: read back from the card's, it waited 20 ms on it)
  x.drawImage(bm, 0, 0, 16, 16);
  const d = x.getImageData(0, 0, 16, 16).data, px = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 240) px.push([d[i], d[i + 1], d[i + 2], d[i] + d[i + 1] + d[i + 2]]);
  if (px.length < 16) return was;
  px.sort((a, b) => b[3] - a[3]);
  const top = px.slice(0, Math.ceil(px.length / 2));                 // (the paper, not its ink)
  return [0, 1, 2].map((k) => Math.round(top.reduce((a, q) => a + q[k], 0) / top.length));
}
// a page drawn small: its sentences set in lines, a heading larger; (zh: the translation, else the original). d: the page's data, or null
function riffleDraw(d, zh, tone, seed) {
  const W = RIFFLE_W, H = Math.round(W * (lying?.g ? lying.g.H / lying.g.W : 1.41)), [c, x] = soft(W, H), r = rng(seed * 7919 + 13);
  x.save(); x.beginPath(); x.roundRect(0, 0, W, H, W * .012); x.clip();
  x.fillStyle = `rgb(${tone.join(',')})`; x.fillRect(0, 0, W, H);
  const mx = W * .1, mt = H * .07, mb = H * .07, lh = H / (zh ? 43 : 50), fs = lh * (zh ? .86 : .76), tw = W - 2 * mx;
  const ink = tone.map((v) => Math.round(v * .2));
  x.fillStyle = `rgba(${ink.join(',')},.86)`; x.textBaseline = 'alphabetic';
  let y = mt + lh;
  const serif = zh ? '"Songti SC", "STSong", "PingFang SC", serif' : '"Iowan Old Style", "Palatino", Georgia, serif';
  const blocks = [];
  for (const para of d?.paras || []) {
    const sent = para.filter((q) => q && (zh ? q.zh || q.en : q.en || q.zh));
    if (!sent.length) continue;
    const head = sent.every((q) => q.h) || (sent.length === 1 && q_b(sent[0]));
    blocks.push({ head, text: sent.map((q) => (zh ? q.zh || q.en : q.en || q.zh)).join(zh ? '' : ' ') });
  }
  if (!blocks.length) {                              // (no text to hand: lines of a page's measure)
    for (let k = 0; k < 6; k++) blocks.push({ head: false, bars: 3 + Math.floor(r() * 7) });
  }
  const wrap = (text, w, first) => {
    const lines = []; let line = '', lw = first;
    if (zh) {
      for (const ch of text) { if (x.measureText(line + ch).width > w - lw && line) { lines.push(line); line = ''; lw = 0; } line += ch; }
    } else {
      for (const word of text.split(/\s+/)) { const t = line ? line + ' ' + word : word; if (x.measureText(t).width > w - lw && line) { lines.push(line); line = word; lw = 0; } else line = t; }
    }
    if (line) lines.push(line);
    return lines;
  };
  for (const b of blocks) {
    if (y > H - mb) break;
    if (b.bars) {
      for (let k = 0; k < b.bars && y < H - mb; k++, y += lh) {
        const w = tw * (k === b.bars - 1 ? .3 + r() * .5 : .96 + r() * .04), x0 = mx + (k ? 0 : fs * 2);
        x.globalAlpha = .5; x.fillRect(x0, y - fs * .62, Math.min(tw - (k ? 0 : fs * 2), w), fs * .5); x.globalAlpha = 1;
      }
      y += lh * .5; continue;
    }
    x.font = b.head ? `bold ${fs * 1.55}px ${serif}` : `${fs}px ${serif}`;
    const lines = wrap(b.text, tw, b.head ? 0 : fs * 1.6);
    if (b.head) y += lh * .6;
    for (let k = 0; k < lines.length && y < H - mb; k++, y += b.head ? lh * 1.5 : lh) x.fillText(lines[k], mx + (k || b.head ? 0 : fs * 1.6), y);
    y += b.head ? lh * .4 : lh * .45;
  }
  x.restore();
  return c;
}
const q_b = (q) => !!(q.b || q.h);
// the faces of the middle leaves of a jump of n pages from pf (dir: the way), ready before the turn: the page data fetched, each page drawn in a task
// of its own. null: no jump, or not to be had
async function riffleFaces(pf, n, dir) {
  const K = Math.min(leafCap(turnMs), n), key = `${S.book.id}|${pf}|${n}|${dir}|${K}`;
  if (K < 2) { riffle = null; return; }
  if (riffle?.key === key) return;
  const pg = (j, back) => {                          // the page whose text the leaf j's face shows
    const sh = sheetOf(j, K, n);
    return dir > 0 ? (back ? pf + sh + 1 : pf + sh) : (back ? pf - sh - 1 : pf - sh);
  };
  const tones = [lying?.pics?.verso, lying?.pics?.recto].map((b) => toneOf(b, PAPER));
  // (the face's kind: forwards the front is the translation — the recto — and the back the original; backwards the other way)
  const zhFront = dir > 0, out = { key, K, front: [], back: [] }, want = new Map();
  for (let j = 0; j < K; j++) {
    if (j > 0) want.set(pg(j, false), null);
    if (j < K - 1) want.set(pg(j, true), null);
  }
  const have = new Set(S.book.pages);
  await Promise.all([...want.keys()].map(async (p) => {
    if (!have.has(p)) return;
    try {
      const r = await fetch(`data/${S.book.id}/p${String(p).padStart(3, '0')}.json`);
      if (r.ok) want.set(p, window.Sane.page(await r.json()));
    } catch { /* (bars instead) */ }
  }));
  for (let j = 0; j < K; j++) {
    if (j > 0) { const p = pg(j, false); out.front[j] = riffleDraw(want.get(p), zhFront, tones[zhFront ? 1 : 0], p); await new Promise((r) => setTimeout(r)); }
    if (j < K - 1) { const p = pg(j, true); out.back[j] = riffleDraw(want.get(p), !zhFront, tones[zhFront ? 0 : 1], p); await new Promise((r) => setTimeout(r)); }
  }
  riffle = out;
}
let blankInk = null;                                 // (the layer of marks a middle leaf has: bare, the shader as the page's own)
// can the turn be played in the model: the pictures of the new page in hand, and the model there to play it in
async function trueTurnOk(pt, n) {
  // (a jump of several pages too: the leaf on top goes over, the stacks change under it; played on the curl's canvas instead, a frame of
  // the reader's flat pages was seen between the model and the canvas)
  if (!TT || tl || !lying?.live || lying.held || !document.body.classList.contains('bk-true')) return false;
  // (waited for no longer than the turn waits for its pictures, app.js turnTo, and a little for the sheets the server has just made
  // and sends: not for ever; lacking any of them, trueTurn lets the old leaf turn)
  const left = Math.max(600, (S.turn.deadline || 0) + 600 - performance.now());
  const pf = S.units[S.ui]?.[0];
  try {
    const [had] = await Promise.all([Faces.need(pt, left, SIDES, undefined, () => !!S.book),
      n > 1 && pf !== undefined ? riffleFaces(pf, n, Math.sign(pt - pf) || 1).catch(() => { riffle = null; }) : (riffle = null)]);
    if (!had || SIDES.some((k) => !had[k])) return false;     // (late: app.js turnTo opens the book there without a leaf)
  } catch { return false; }
  document.body.classList.add('bk-leaf');
  return true;
}
function trueTurnFallback() {
  document.body.classList.remove('bk-leaf');
  tbHeld = true;
  trueSet(false);
  deskFrame(true);
}
// (the frame time of the last turn's middle, ms: a card that cannot draw the leaves in time gets fewer of them, leaf.js leafCap)
let turnMs = 0;
function trueTurn(dir, done, n = 1, probe = null, flying = null) {
  const old = lying;
  if (!TT || tl || !old?.live || !R || !document.body.classList.contains('bk-leaf')) return null;
  const st = lyingState();
  if (!st?.pics) { trueTurnFallback(); return null; }
  const t00 = performance.now(), prof = PROBE ? (window.__ttProf ||= {}) : null, lap = (k) => { if (prof) prof[k] = +(performance.now() - t00).toFixed(1); };
  const side = dir > 0 ? 1 : -1, g0 = old.g, H = g0.H, ny = 8, nxc = 120;   // (columns as close as the page's own by the gutter: a coarser leaf, its chords under the page's curve there, let the page under it show through in a flicker)
  const plan = leafPlan(n, leafCap(turnMs)), K = plan.K;                  // (the leaves played: one for a turn, up to LEAF_MAX for a jump)
  const A = side > 0 ? old.right : old.left, Ao = side > 0 ? old.left : old.right;
  // the new spread's model, its block on the side the leaf leaves put where the old one's is (hidden, but its page: the page it uncovers)
  const nw = build(st.g, st.pics, S.book, st.p);
  lap('build');
  if (window.Sealed?.has(S.book.id)) window.Sealed.repaint();   // (the seal on the pages coming: its mark set on them before their ink is laid)
  nw.live = true; trueInk(nw);
  lap('ink');
  setPlace(nw); setPhi(nw, 0, light()); markMove(nw, 1);
  nw.fr.visible = nw.shadow.visible = false;
  lap('place');
  // (its shaders held by it from the start: else, as the old model is let go of at the landing, a shader only the old one held is
  // deleted and the new one must be made again, the frame there waiting on it for a tenth of a second)
  eyes().compile(R.gl, nw.fr, R.cam, R.scene); eyes().compile(R.gl, nw.shadow, R.cam, R.scene);
  lap('compile');
  const Bn = side > 0 ? nw.left : nw.right, An = side > 0 ? nw.right : nw.left;     // (An: the block the leaf leaves, new; Bn: the one it comes to, new)
  // (the new spread's block in the old one's frame: the two stand as high as their stacks are thick, the table being one, so a jump, the stacks
  // a few pages thicker or thinner, has the new model's pages a few tenths of a mm lower or higher: the old frame's z is this much over the new's)
  const dz = nw.right.Tz - old.right.Tz;
  // (the new model's blocks seen in the old: the leaf's side from the new, the other side the old one's, the case the old one's)
  const grpOf = (b, sc) => (b === sc.left ? sc.hinge : b.grp);
  const hid = grpOf(A, old), shown = grpOf(An, nw), z0 = shown.position.z;
  // the columns: where the leaf starts (its own page's top strip), and where it will lie (the new model's page on the other side)
  const cs0 = leafCols(old, A, side), csN = leafCols(nw, An, side);                  // (the stack the leaves leave: as it is, and as it will be)
  const ceO = leafCols(old, Ao, -side), ce = leafCols(nw, Bn, -side);                // (the one they come to, from the spine: as it is, and as it will be)
  const pick = pickColumns(cs0, nxc);
  const nxs = pick.length - 1;
  // The leaves of a jump are one leaf each, the same paper going over at its own time: the first leaves a stack of the old height, the next each a
  // few pages lower, the last the one the new spread has; each lands on a stack so much thicker than the one before it (leaf.js leafStacks). The section
  // of each, across the spine, as paper goes over: leaf.js leafSection
  const { startOf, endOf } = leafStacks(cs0, csN, ceO, ce, dz);
  const shapeOf = (cs, cE) => leafSection(pick, cs, cE);
  const sh0 = shapeOf(startOf(0), endOf(1 / K));
  const tot = sh0.tot, rs = sh0.rs;
  const sim = null, T1 = 0, REL = 1;
  // the mesh: a face each way, sharing the particles' positions (the leaf's first face the old page's picture, its back the new page's)
  const cols = sh0.cols;
  const N = (nxs + 1) * (ny + 1);
  const uvF = new Float32Array(N * 2), uvB = new Float32Array(N * 2), rest = new Float32Array(N * 3), restB = new Float32Array(N * 3), idx = [], idxB = [];
  // (each face lit as its page is, by how it turns from the way the page lies: the page it is, as it is laid, in its own rest; the back the page it comes to)
  const restAt = (c, d) => [0, 1, 2].map((q) => lerpAt(c.map((e) => ({ d: e.d, v: e.r[q] })), 'd', d, 'v'));
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nxs; i++) {
    const a = j * (nxs + 1) + i, u = side > 0 ? cols[i].d : 1 - cols[i].d;
    uvF[a * 2] = u; uvF[a * 2 + 1] = j / ny; uvB[a * 2] = 1 - u; uvB[a * 2 + 1] = j / ny;
    rest.set(cols[i].r, a * 3); restB.set(restAt(ce, cols[i].d), a * 3);
    if (i < nxs && j < ny) {
      const b = a + 1, c = a + nxs + 1, d = c + 1;
      if (side > 0) { idx.push(a, c, b, b, c, d); idxB.push(a, b, c, b, d, c); } else { idx.push(a, b, c, b, d, c); idxB.push(a, c, b, b, c, d); }
    }
  }
  const texOfTop = (b) => b.top.material.uniforms.map.value, inkOf = (sc, i) => sc.ink?.[i]?.tex || null;
  const frontI = side > 0 ? 1 : 0, backI = side > 0 ? 0 : 1;
  // (its two faces' materials made once and kept, put to the pictures of each turn: let go of at its landing, the shaders only they used
  // went with them, and the next turn made them again, a tenth of a second the frame there waited on it)
  const mk = (geo, tex, ink, sd, like, slot, order) => {
    let m = leafMats[slot];
    if (m && !!m.uniforms.ink.value === !!ink && m.side === sd) { m.uniforms.map.value = tex; m.uniforms.ink.value = ink; }
    else m = leafMats[slot] = litMat(tex, { relative: true, bias: -.7, ink, side: sd, trans: .5, k: .3, amb: .78, tissue: tissue.own() });   // (k, amb: a leaf a little turned from the light darkens as a page in a room does, not as a board under one lamp)
    // (all else the page's own, shared: the light, the lamp's, its occlusion by the cover: the leaf is lit as its page is)
    for (const k of Object.keys(m.uniforms)) if (!['map', 'ink', 'relief', 'lqSelf', 'trans', 'amb', 'k', 'bias'].includes(k) && like.uniforms[k]) m.uniforms[k] = like.uniforms[k];
    m.uniforms.lqSelf.value = 0;                          // (the leaf takes no shadow of its own chords)
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const me = new THREE.Mesh(geo, m); me.frustumCulled = false; me.renderOrder = 40 + order;
    return me;
  };
  // one leaf: its own points, its two faces (the back its own geometry, wound the other way round with the normals turned: a face of the model
  // seen from its front, lit as the page it is). The first leaf's first face the page it lifts, the others' (a page not to hand: the new spread's, as
  // it lies under them) the page it uncovers; the backs all the page it lands on.
  const leaf = (j) => {
    const sh = j ? shapeOf(startOf(j / K), endOf((j + 1) / K)) : sh0;
    const posA = new THREE.BufferAttribute(new Float32Array(N * 3), 3), nrmA = new THREE.BufferAttribute(new Float32Array(N * 3), 3), nrmB = new THREE.BufferAttribute(new Float32Array(N * 3), 3);
    const geoOf = (uv, nrm, ix, rs_) => {
      const gm = new THREE.BufferGeometry();
      gm.setAttribute('position', posA); gm.setAttribute('normal', nrm); gm.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      gm.setAttribute('rest', new THREE.BufferAttribute(rs_, 3)); gm.setIndex(ix);
      return gm;
    };
    const gF = geoOf(uvF, nrmA, idx, rest), gB = geoOf(uvB, nrmB, idxB, restB);
    const first = j === 0;
    // (a jump's middle leaves: the sheets between, their own pages drawn small (riffleFaces), no marks; the first leaf's front the page read, the last leaf's
    // back the page come to)
    const own = (back) => { const t = texOf(riffleOf(j, back)); synth.push(t); return t; };
    const mF = mk(gF, K > 1 && j > 0 ? own(false) : texOfTop(first ? A : An), K > 1 && j > 0 ? bareInk() : inkOf(first ? old : nw, frontI), THREE.FrontSide, (first ? A : An).top.material, 2 * j, 2 * j);
    const mBk = mk(gB, K > 1 && j < K - 1 ? own(true) : texOfTop(Bn), K > 1 && j < K - 1 ? bareInk() : inkOf(nw, backI), THREE.FrontSide, Bn.top.material, 2 * j + 1, 2 * j);
    // (a jump's leaves lie over one another, and each pixel of them the lit shader is dear to run: their depth first)
    const dp = K > 1 ? [[gF, mF], [gB, mBk]].map(([gm, lit]) => {
      const d = leafDepth[gm === gF ? 2 * j : 2 * j + 1] ||= depthMat(null);
      d.uniforms.map.value = lit.material.uniforms.map.value;
      const dm = new THREE.Mesh(gm, d); dm.frustumCulled = false; dm.renderOrder = 39;
      return dm;
    }) : [];
    return { j, sh, posA, nrmA, nrmB, gF, gB, mF, mBk, dp, u: 0 };
  };
  const synth = [];
  const rf = riffle && riffle.K === K && riffle.key.startsWith(`${S.book.id}|`) ? riffle : null;
  riffle = null;
  const riffleOf = (j, back) => rf?.[back ? 'back' : 'front'][j] || riffleDraw(null, dir > 0 ? !back : !!back, PAPER, j * 2 + (back ? 1 : 0) + st.p);
  const bareInk = () => (blankInk ||= texOf(canvas(4, 4, 1)[0], { mip: false }));
  const lv = Array.from({ length: K }, (_, j) => leaf(j));
  lap('leaves');
  // (put in place, and seen, once all its pictures are on the card: a few at a time, the first frames of the turn, the leaf not yet moving: all at once
  // they held the frame a tenth of a second)
  const warm = [];
  const want = (o) => o.traverse((m) => { for (const mt of [].concat(m.material || [])) for (const u of Object.values(mt.uniforms || {})) if (u.value?.isTexture && !warm.includes(u.value)) warm.push(u.value); });
  want(nw.root); want(nw.shadow);
  for (const L of lv) { want(L.mF); want(L.mBk); }
  for (const m of [lv[0].mF, lv[0].mBk, ...lv[0].dp]) eyes().compile(R.gl, m, R.cam, R.scene);
  lap('compile2');
  // (the small ones at once; the pictures of the pages, if warmAhead has not laid them on the card, in the frames after)
  const big = (t) => (t.image?.width || 0) * (t.image?.height || 0) > 3e5;
  for (const t of warm) if (!big(t) && !onCard(t)) toCard(t);
  const late = warm.filter((t) => big(t) && !onCard(t));
  lap('textures');
  const start = () => {
    tl.probe?.(-1, false, stackNow(tl, 'pre'));
    old.root.add(shown); shown.position.z = z0 + dz;
    hid.visible = false;
    shown.traverse((o) => { if (o.material?.uniforms?.L) old.mats.push(o.material); });
    for (const L of lv) { for (const m of [L.mF, L.mBk]) { old.mats.push(m.material); old.root.add(m); } for (const m of L.dp) old.root.add(m); }
    trueLeafPaint();
  };
  // How long it takes: each leaf goes over in Dl, the one after it stag later, all of them in about the time a single leaf takes
  const { stag, Dl, D } = plan;
  // the landing: the leaf's last shape, the new page's (by where on the page each particle is)
  const L0 = lv[0];
  tl = { old, nw, sim, K, lv, plan, stag, Dl, nxs, ny, side, cols, ce, nxc, An, Bn, posA: L0.posA, nrmA: L0.nrmA, gF: L0.gF, gB: L0.gB, mF: L0.mF, mBk: L0.mBk, A, Ao, hid, shown, z0, dz, tx: sh0.tx, tz: sh0.tz, Ls: sh0.Ls, LB: sh0.LB, thA: sh0.thA, thB: sh0.thB, rs, tot,
    u: 0, D, t: 0, last: performance.now(), rel: false, blend: -1, done, flying, T1, REL, st, quiet: 0, H, warm: late.length ? late : null, start, settle: 0, probe, tprof: prof, synth };
  // (app.js puts a watchdog on each turn, eight seconds, and leaves it there when the turn lands: it must end its own turn only, not the one that is in the
  // air when it goes off, folded up in the middle of its way)
  const mine = tl, fin = () => { if (tl === mine) trueTurnEnd(); };
  tl.fin = fin;
  // (for tests: the turn logged as the curl's are, pagecurl.js: started, ended landed; N the pages it turns, M the leaves played; the leaf's own length is the physics', not a set one)
  if (PROBE) { tl.t0 = performance.now(); (window.__curlLog ||= []).push({ ev: 'start', t: Date.now() / 1000, N: Math.max(1, Math.round(n) || 1), M: K, dur: D * 1000 * TTS, tau: 0, riffle: K > 1, sim: true }); }
  if (!tl.warm) { try { tl.start(); } catch (e) { console.warn('the leaf could not start:', e); trueTurnEnd(); return fin; } }
  document.body.classList.add('bk-leaf');
  lap('end');
  requestAnimationFrame(trueTurnTick);
  return fin;
}
// (for tests: how wide the two stacks beside the pages are on the window as they are drawn, not as they were written down: the strip of each stack's
// fore-edge wall between the page's outer edge and the stack's foot, at the page's middle, css px. 'pre': before the leaves move (the old model's both);
// 'air': the side the leaves leave the new model's, the side they come to the old one's; 'landed': the new model's both, as the next frame draws them)
function wallPx(b, root) {
  const w = b?.wall;
  if (!w || !R) return 0;
  root.updateMatrixWorld(true);
  const pa = w.geometry.attributes.position, mid = 16 * (ROWS + 1), v = new THREE.Vector3();
  const at = (k) => scr(v.fromBufferAttribute(pa, mid + k).applyMatrix4(w.matrixWorld))[0];
  return Math.abs(at(0) - at(ROWS));
}
function stackNow(T, when) {
  try {
    const { old, nw } = T;
    return { off: +(when === 'pre' ? wallPx(T.A, old.root) : wallPx(T.An, old.root)).toFixed(2), on: +(when === 'landed' ? wallPx(T.Bn, nw.root) : wallPx(T.Ao, old.root)).toFixed(2) };
  } catch { return null; }
}
// the leaf as eight rectangles (the section's chords, carried along the spine), for the shadow it casts: window px. A jump's, the one in the air that
// has gone furthest (the first to go)
const _lq = new THREE.Vector3();
function leafQuads() {
  const { nxs, ny, old } = tl, L = tl.lv.find((l) => l.u > .02 && l.u < .98) || tl.lv[0], P = L.posA.array;   // (the mesh's own points, as drawn)
  old.root.updateMatrixWorld(true);
  const pt = (i, y) => { const a = ((y ? ny : 0) * (nxs + 1) + i) * 3; _lq.set(P[a], P[a + 1], P[a + 2]).applyMatrix4(old.root.matrixWorld); return [_lq.x, -_lq.y, _lq.z]; };
  const n = Math.min(8, nxs);
  for (let k = 0; k < n; k++) {
    const i0 = Math.round(k * nxs / n), i1 = Math.round((k + 1) * nxs / n), o = pt(i0, 0), a = pt(i1, 0), b = pt(i0, 1);
    LU.lqO.value.set(o, k * 3); LU.lqA.value.set([a[0] - o[0], a[1] - o[1], a[2] - o[2]], k * 3); LU.lqB.value.set([b[0] - o[0], b[1] - o[1], b[2] - o[2]], k * 3);
  }
  LU.lqN.value = n;
}
// where on the window the leaf in the air can change the picture: the book's case and what lies about it (its shadow), and the leaf's own
// points as the camera has them (a leaf standing up is taller than the page is wide), a margin all round, css px
function leafRegion() {
  const { nxs, ny, old } = tl;
  old.root.updateMatrixWorld(true);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const add = (v, c = 0) => { const q = scr(v); x0 = Math.min(x0, q[0] - c); y0 = Math.min(y0, q[1] - c); x1 = Math.max(x1, q[0] + c); y1 = Math.max(y1, q[1] + c); };
  const cs = old.cs, { XL, XR, Y1 } = old.box, w = new THREE.Vector3();
  for (const [x, y] of [[-XL, cs.Y0], [XR, cs.Y0], [XR, Y1], [-XL, Y1]]) add(w.set(x, -y, 0).applyMatrix4(old.root.matrixWorld), 70);
  for (const L of tl.lv) {
    if (!L.mF.visible) continue;
    const P = L.posA.array;
    for (let j = 0; j <= ny; j += ny) for (let i = 0; i <= nxs; i += 2) { const p = (j * (nxs + 1) + i) * 3; add(w.set(P[p], P[p + 1], P[p + 2]).applyMatrix4(old.root.matrixWorld), 40); }
  }
  const x = Math.max(0, Math.floor(x0)), y = Math.max(0, Math.floor(y0));
  return { x, y, w: Math.min(innerWidth, Math.ceil(x1)) - x, h: Math.min(innerHeight, Math.ceil(y1)) - y };
}
// one leaf drawn at its u (leaf.js paintLeaf, the geometry; here the mesh's own points, its lighting and normals): returns how far the page under it lifted it
function paintLeaf(L) {
  const { nxs, ny, side, rs, H, eye } = tl, u = L.u;
  const lift = leafPoints(L.sh, u, L.j, L.posA.array, { nxs, ny, side, rs, H, eye });
  L.mF.material.uniforms.bias.value = L.mBk.material.uniforms.bias.value = leafBias(u);
  L.posA.needsUpdate = true;
  L.gF.computeVertexNormals();
  const nb = L.gB.attributes.normal, nf = L.gF.attributes.normal.array;
  for (let k = 0; k < nf.length; k++) nb.array[k] = -nf[k];
  nb.needsUpdate = true;
  return lift;
}
function trueLeafPaint() {
  const { lv } = tl;
  let lift = 0;
  tl.eye = null;
  try {
    tl.old.root.updateMatrixWorld(true);
    const e = tl.old.root.worldToLocal(LU.camPos.value.clone());
    if (Number.isFinite(e.x + e.y + e.z) && e.z > 10) tl.eye = e;
  } catch {}
  for (const L of lv) lift = Math.max(lift, paintLeaf(L));
  tl.lift = lift;
  // (leaves not to be seen: one still lying under the one before it, not yet lifted; one lying under the next that has landed on it)
  lv.forEach((L, j) => {
    const on = (j === 0 || lv[j - 1].u > 0 || L.u > 0) && !(j < lv.length - 1 && lv[j + 1].u >= 1);
    L.mF.visible = L.mBk.visible = on;
    for (const m of L.dp) m.visible = on;
  });
  leafQuads();
}
function trueTurnTick(now) {
  if (!tl) return;
  if (tl.warm) {
    // (the pictures on the card, as many as a few ms hold, the rest in the frames after; then a frame for the shaders made meanwhile to be ready)
    tl.last = now;
    // (one a frame: each is 5 MB the command buffer takes in, and the fourth in a row, the card behind with the three before it, waited on it 70 ms)
    while (tl.warm.length && !((tl.warm[0].image?.width || 0) > 0)) tl.warm.shift();       // (a picture closed meanwhile has nothing to put on the card)
    if (tl.warm.length) toCard(tl.warm.shift());
    if (tl.warm.length || tl.settle++ < 1) { requestAnimationFrame(trueTurnTick); return; }
    tl.warm = null;
    try { tl.start(); } catch (e) { console.warn('the leaf could not start:', e); trueTurnEnd(); return; }        // (a throw here would end the frames: the turn put down at once, not at the watchdog)
  }
  const dt = Math.min(0.05, (now - tl.last) / 1000) / TTS;
  if (tl.t > 0) (tl.ft ||= []).push(now - tl.last);                // (the frames' own lengths, ms, while the leaves are on the move: for leafCap)
  tl.last = now;
  if (tl.t <= 0 && dt > 0 && tl.flying) { const f = tl.flying; tl.flying = null; f(); }       // (the leaf moves from here: app.js turnState)
  tl.t += dt;
  // (each leaf's time eased: the hand takes it up gently, it goes over quickest, and it comes to rest; a test may hold the turn at a time of its own,
  // as far along as that part of all the leaves' time)
  const hold = PROBE ? window.__leafHold : undefined, { lv, K } = tl;
  for (const L of lv) L.u = leafU(tl.t, L.j, tl.plan, hold);
  tl.u = lv[K - 1].u;                                        // (the last to land: the turn)
  tl.rel = tl.u > 0.55;
  tl.blend = tl.u >= 1 ? 1 : -1;
  trueLeafPaint();
  if (PROBE && tl.t > 0) probeLeaf(now);
  deskFrame(true, tl.t > 0 ? leafRegion() : null);
  tl.probe?.(Math.min(1, tl.t / tl.D), tl.blend >= 1, stackNow(tl, tl.blend >= 1 ? 'landed' : 'air'));
  if (tl.u >= 1 && typeof hold !== 'number') { trueTurnEnd(); return; }
  requestAnimationFrame(trueTurnTick);
}
function trueTurnEnd() {
  if (!tl) return;
  const T = tl; tl = null;
  if (PROBE) (window.__curlLog ||= []).push({ ev: 'end', t: Date.now() / 1000, landed: T.blend >= 1, ran: performance.now() - T.t0 });
  if (T.ft?.length > 8) { const q = T.ft.slice(2).sort((a, b) => a - b), m = q[q.length >> 1]; turnMs = turnMs ? (turnMs + m) / 2 : m; }
  const te = performance.now(), mark = (k) => { if (T.tprof) T.tprof['e_' + k] = +(performance.now() - te).toFixed(1); };
  T.probe?.(1, true, stackNow(T, 'landed'));
  LU.lqN.value = 0;
  const { old, nw, shown, done } = T;
  for (const L of T.lv) {
    old.root.remove(L.mF, L.mBk, ...L.dp);
    for (const m of [L.mF, L.mBk]) old.mats = old.mats.filter((x) => x !== m.material);
    L.gF.dispose(); L.gB.dispose();
  }
  for (const t of T.synth || []) t.dispose();         // (the middle leaves' pages)
  // the new model is the one shown from here: its block back in it (and at its own height), the old one gone
  old.root.remove(shown); shown.position.z = T.z0; nw.root.add(shown);
  mark('swap');
  lying = nw; nw.what = T.st.what; lyingKey = T.st.key; lyingRest = T.st.rest; lyingDrop_(old);
  mark('drop');
  // (the reader's turned rows gone first, then the frame: with a `.row.turning` still in the layer the model is put away for that frame — trueShow —
  // and the legacy light taken, a flash at every landing and a stop of a tenth of a second and more with the lamp lit)
  done?.();
  mark('done');
  document.body.classList.remove('bk-leaf');
  preLens(nw);
  deskFrame(true);
  landedFrame = performance.now();
  mark('frame');
  warmSoon(800);
}
// (the landing's own redraws that came after its whole frame, at once, five whole frames a few ms apart, a card that takes the one in 15-25 ms
// had the next ones' frames 80-100 ms: what asked for them — the class change, the 'deskchange' of the leaf's row gone, the watch's tick — was
// asked before that frame, and it has what they ask for. And the lens: the stacks' heights as they now are move the nearer page's scale a hair
// off the window's, which the frame found out after it was drawn, and drew again; taken before it)
let landedFrame = -1e9;
const justLanded = () => performance.now() - landedFrame < 60;
function preLens(sc) {
  try {
    const m = trueMap(sc);
    if (m.some((q) => !(q.s > .5 && q.s < 2))) return;
    const near = Math.max(m[0].s, m[1].s);
    if (Math.abs(near - 1) > 2e-5) tbLens *= near;
  } catch { /* (no camera yet: the frame's own check) */ }
}
function lyingDrop_(sc) { if (sc && R) dispose(sc); }
// The pictures of the pages the next turns come to, laid on the card while the reader reads (one a tenth of a second and more, each a stop of the
// main thread as the card takes it, a frame or two late if one is drawn then): else the turn to them does it as it begins, a score of ms a picture
const onCard = (t) => R.gl.properties.get(t).__version === t.version;
// a texture put on the card: not when its picture has been closed (the bitmap's width is 0 then: texSubImage2D 'detached', glTexStorage2D 'size <= 0', no mipmap),
// not when the card refuses it; whether it is there
function toCard(t) {
  const im = t.image;
  if (im && typeof im.width === 'number' && !(im.width > 0)) return false;
  try { R.gl.initTexture(t); return true; } catch { return false; }
}
// (one step a Sched job, when the desk is quiet — no turn, no book on the move, no hand on the keys, no landing in the last 1.2 s: sched.js)
let depthWarm = false;
function warmSoon(ms = 400) { if (TT) Sched.later(warmStep, { key: 'warm', prio: 3, delay: ms }); }
warmSoon(2500);                                       // (the chain of steps never ends once begun: a launch, or a book taken from the shelf — trueDone — had none begun, and its first turn laid the pictures on the card as it started)
function warmWork() {
  const out = [];
  if (!R || !lying?.live || !S.book) return out;
  for (const dir of S.lastDir === -1 ? [-1, 1] : [1, -1]) {
    const p = S.units[S.ui + dir]?.[0];
    if (p === undefined) continue;
    const f = SIDES.map((sd) => Faces.get(p, sd));
    if (!f.every((b) => b && b.width > 0 && b.height > 0)) continue;           // (a picture let go of — closed, no size — by a book put away is not laid on the card)
    for (const b of f) out.push(texOf(b, { share: true }));
    // (two layers for the marks, bare, in the pool, for the model of that spread)
    const same = (e) => e.c.width === Math.round(f[0].width) && e.c.height === Math.round(f[0].height);
    while (inkPool.filter(same).length < 2) giveInk(inkNew(f[0].width, f[0].height));
    for (const e of inkPool.filter(same)) out.push(e.tex);
  }
  return out;
}
function warmStep() {
  if (!TT) return;
  if (document.hidden) return warmSoon(2000);                                        // (a tab nobody looks at: no pictures put on its card, looked at again)
  if (!R || !lying?.live) return warmSoon(1500);                                    // (the book not laid yet, or being put away: looked at again, else a launch had it never warm)
  if (!document.body.classList.contains('bk-true')) return warmSoon(600);          // (a picture put on the card is a stop of 50 ms and more: Sched runs this when the desk is quiet)
  if (!depthWarm) {                                // (the depth-only program a jump's leaves use, made once here, while the reader reads: else the jump that comes first makes it as it begins)
    depthWarm = true;
    try { eyes().compile(R.gl, new THREE.Mesh(new THREE.PlaneGeometry(1, 1), leafDepth[0] ||= depthMat(null)), R.cam, R.scene); } catch { /* (the card lost, the program made when it is wanted) */ }
    return warmSoon(80);
  }
  const todo = warmWork().find((t) => !onCard(t) && (t.image?.width || 0) > 0);
  if (!todo) return warmSoon(1500);
  toCard(todo);
  warmSoon(80);
}
// the book come to lie before the reader (laid()): the model it is, kept; the camera and the canvas as
// the desk has them, the reader's pages — the layer to be clicked — shown over it, invisibly. Nothing
// is swapped: the next frame is the last one's
async function trueDone(sc) {
  // (the reader's pages come back at the same moment as the model they are invisible over: not one frame of them shown)
  const will = !!lyingState()?.pics && deskWanted() && !!shelf && !cur?.skip;
  if (will) trueSet(true);
  hide(false);
  await twoFrames();
  const st = lyingState();
  if (!st?.pics || !deskWanted() || !shelf || cur?.skip) { trueSet(false); await done(); return; }
  frame();
  const was = TRACE ? still() : null;                // (for tests: the last picture of the scene and the first of the desk, compared)
  const dbg = TRACE ? { lens0: tbLens, map0: trueMap(sc).map((m) => m.s), pose0: { ...pose() }, zt: sc.zt } : null;
  lyingDrop();
  lying = sc; sc.live = true; sc.what = st.what; lyingKey = st.key; lyingRest = st.rest; scene = null;
  trueInk(sc);
  sc.fr.visible = sc.shadow.visible = false;
  mounted = false;
  probeEv('unmount');
  const bk = document.body.classList;
  bk.add('bk-reveal');
  setTimeout(() => bk.remove('bk-reveal'), 400);
  if (!deskTake()) { mounted = true; scene = sc; lying = null; sc.live = false; trueSet(false); await done(); return; }
  if (was) {
    const now = still(), a = was.getContext('2d').getImageData(0, 0, was.width, was.height).data, b = now.getContext('2d').getImageData(0, 0, now.width, now.height).data;
    let sum = 0, max = 0, over = 0;
    for (let i = 0; i < a.length; i += 4) { const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); sum += d; if (d > max) max = d; if (d > 8) over++; }
    window.__tbArrive = { mean: sum / (a.length / 4), max, over8: over, px: a.length / 4 };
    window.__tbPics = [was.toDataURL('image/png'), now.toDataURL('image/png')];
    dbg.lens1 = tbLens; dbg.map1 = trueMap(lying).map((m) => m.s); dbg.pose1 = { ...pose() }; dbg.zt1 = lying.zt; dbg.cam = { ...cam }; window.__tbDbg = dbg;
  }
  document.body.classList.remove('shelf-going');
  cur = null;
  probeEv('gone');
}
// the pages' box on the window, [x, y, w, h]
function litSpan(sides) {
  const x0 = Math.floor(Math.min(...sides.map((a) => a[0]))), y0 = Math.floor(Math.min(...sides.map((a) => a[1])));
  return [x0, y0, Math.ceil(Math.max(...sides.map((a) => a[0] + a[2]))) - x0, Math.ceil(Math.max(...sides.map((a) => a[1] + a[3]))) - y0];
}
// whether the light on the pages is to be taken (none to be had, or the same as laid: no)
function roomWanted() {
  if (!deskUp || !shelf?.crystals || !roomLit() || pagesHidden()) { roomDark(); return false; }
  const laid = deckUp() ? !!deckSheet : litBox && !litBox.hidden;
  if (leafUp() && laid) return false;
  const at = pagesAt();
  if (!at) { roomDark(); return false; }
  // (the camera on its way with the drawer, or the pages laid out ahead of it: the desk's picture is
  // not where the pages are. The light taken before goes with the pages, and is taken again after)
  const eye = rvNow();
  if (rvFrom || rvNext) {
    if (litBox && !litBox.hidden) {
      const [x, y, w, h] = litSpan(at.filter(Boolean));
      for (const c of [litBox.firstChild, litBox.shine.firstChild]) Object.assign(c.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    }
    litKey = '';
    return false;
  }
  const lamp = window.Lamp, now = performance.now();
  const key = JSON.stringify([Math.round(phase(now) * 50), lamp?.on?.() ? lamp.rig().key : 0, skyMode(), getSolarPrefs(), at.map((a) => a?.map((v) => Math.round(v * 2) / 2)),
    innerWidth, innerHeight, shelf.crystals.where().map((c) => [Math.round(c.X), Math.round(c.Y)]), S.desk?.watch, [eye.m, eye.x, eye.y].map((v) => Math.round(v * 100)), lyingKey,
    shelf.deskStamp()]);                                  // (a book put down on the desk shades the pages)
  if (key === litKey && laid) return false;
  litKey = key;
  return true;
}
function roomTake() {
  const at = pagesAt();
  if (!at) return;
  if (deckUp()) { if (litBox) litBox.hidden = litBox.shine.hidden = true; deckLightTake(); return; }
  deckDark();
  if (!litBox) {
    litBox = document.createElement('div'); litBox.id = 'roomLight';
    litBox.append(document.createElement('canvas'));
    const over = document.createElement('div'); over.id = 'roomShine';
    over.append(document.createElement('canvas'));
    document.body.prepend(litBox, over);
    litBox.shine = over;
  }
  litBox.hidden = litBox.shine.hidden = false;
  litBox.firstChild.dataset.v = litBox.shine.firstChild.dataset.v = ++sheetsDrawn;   // (the turning leaf takes them anew)
  document.documentElement.dataset.room = '1';           // (the lamp's own sheet over the pages not needed)
  const sides = at.filter(Boolean), [x0, y0, w, h] = litSpan(sides);
  // the desk's picture where the reader has paper (the rest taken as paper as it is: unchanged).
  // Device pixel for device pixel: taken at half that, and a px in from the pages' edges, a bright
  // rim stood about the pages and their stacks that the book risen did not have. Cut a device px in
  // from the edges, clear of the case beside them, and carried that px out again
  const paper = `rgb(${PAPER.join(',')})`, d = R.c.width / innerWidth;
  const [inner, i_] = canvas(w, h, d);
  for (const pts of paperAt()) {
    i_.save(); i_.beginPath();
    for (const [x, y] of pts) i_.lineTo(x - x0, y - y0);
    i_.clip();
    i_.drawImage(R.c, x0 * d, y0 * d, w * d, h * d, 0, 0, w, h);
    i_.restore();
  }
  const [seen, s_] = canvas(w, h, d), W = seen.width, H = seen.height;
  s_.setTransform(1, 0, 0, 1, 0, 0);
  s_.fillStyle = paper; s_.fillRect(0, 0, W, H);
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0, 0]]) s_.drawImage(inner, x, y);
  // g, what the light does to paper (1 unchanged): under 1 to multiply by; over it to dodge by
  // 1 - 1/g (the dodge then gives just g times)
  const step = (g, op, fill) => { g.globalCompositeOperation = op; if (typeof fill === 'string') { g.fillStyle = fill; g.fillRect(0, 0, W, H); } else g.drawImage(fill, 0, 0); };
  const sheet = (box) => {
    const c = box.firstChild, g = c.getContext('2d');
    c.width = W; c.height = H;
    Object.assign(c.style, { left: `${x0}px`, top: `${y0}px`, width: `${w}px`, height: `${h}px` });
    g.drawImage(seen, 0, 0);
    return g;
  };
  const less = `rgb(${PAPER.map((v) => 255 - v).join(',')})`;
  step(sheet(litBox), 'color-dodge', less);                           // (g, no more than 1)
  const over = sheet(litBox.shine);
  step(over, 'lighten', paper);                                       // (the paper as lit, if brighter: M)
  const dark = canvas(W, H, 1)[0], k = dark.getContext('2d');
  k.drawImage(over.canvas, 0, 0);
  step(k, 'difference', '#fff');                                      // (1 - M)
  step(over, 'difference', paper);                                    // (M - paper)
  step(over, 'color-dodge', dark);                                    // ((M - paper) / M = 1 - 1/g)
}
function roomDark() {
  if (litBox) litBox.hidden = litBox.shine.hidden = true;
  deckDark();
  if (!document.body.classList.contains('bk-true')) delete document.documentElement.dataset.room;   // (the true book's model has the case)
  litKey = '';
}
// the same over the reader's own pages: what the crystals send on to them, drawn alone and copied
// onto two sheets over them — #starShade multiplies away what the light's colour leaves behind,
// #starLight dodges the paper up by what it adds —, again only when a star, the light or the layout
// changes
let lightBox = null, shadeBox = null, lightKey_ = '';
function pageGlow() {
  const cr = shelf?.crystals;
  const sheets = deskUp && cr && !pagesHidden() ? [...document.querySelectorAll('#pagebox > .row:not(.turning) .sheet:not(.blank), #trans > .row:not(.turning) .sheet:not(.blank)')] : [];
  if (!sheets.length && leafUp() && cr?.pageLight.visible) return false;
  if (!sheets.length || !cr.pageLight.visible || rvFrom || rvNext) { pageDark(); return false; }
  const rs = sheets.map((e) => window.Zoom.rect(e));
  const key = `${cr.lightKey()}|${cr.where().map((c) => `${Math.round(c.X)},${Math.round(c.Y)}`).join()}|${rs.map((r) => `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}`).join()}|${innerWidth}x${innerHeight}`;
  if (!lightBox) {
    [shadeBox, lightBox] = ['starShade', 'starLight'].map((id) => {
      const box = document.createElement('div'); box.id = id;
      box.append(document.createElement('canvas'));
      document.body.append(box);
      return box;
    });
  }
  shadeBox.hidden = lightBox.hidden = false;
  if (key === lightKey_) return false;
  lightKey_ = key;
  const x0 = Math.min(...rs.map((r) => r.x)), y0 = Math.min(...rs.map((r) => r.y));
  const w = Math.round(Math.max(...rs.map((r) => r.right)) - x0), h = Math.round(Math.max(...rs.map((r) => r.bottom)) - y0);
  const d = R.c.width / innerWidth;
  for (const [box, what] of [[shadeBox, 'cut'], [lightBox, 'gain']]) {
    const c = box.firstChild;
    c.width = w; c.height = h;
    c.dataset.v = ++sheetsDrawn;
    Object.assign(c.style, { left: `${x0}px`, top: `${y0}px`, width: `${w}px`, height: `${h}px` });
    const ctx = c.getContext('2d');
    cr.alone(what);
    R.gl.render(cr.pageLight, R.cam);
    if (what === 'gain') cr.glare(R.gl, R.cam, roomLit() ? 1 : 0);   // (and their flashes, where they spread over a page)
    for (const r of rs) ctx.drawImage(R.c, r.x * d, r.y * d, r.width * d, r.height * d, r.x - x0, r.y - y0, r.width, r.height);
  }
  cr.alone(false);
  return true;                                         // (the canvas has the light alone: draw the desk again)
}
function pageDark() { if (lightBox) shadeBox.hidden = lightBox.hidden = true; lightKey_ = ''; }
// the stars the reader's window has in sight: where (px) and how big
function starsSeen() {
  if (!shelf?.crystals || !(document.body.classList.contains('book') || deckUp())) return [];
  // (their middles seen from over the book: not where the page's plane would put them)
  return shelf.crystals.where().map((c, i) => { const [x, y, s] = deskPoint(c.X, c.Y, c.Z); return { i, x, y, r: c.R * s }; })
    .filter((c) => c.x + c.r > 0 && c.x - c.r < innerWidth && c.y + c.r > 0 && c.y - c.r < innerHeight);
}
// over each in sight, what is taken hold of: clicked, it turns; dragged, it is set elsewhere
const hits = [];
function starHits(stars) {
  for (let i = 0; i < 2; i++) {
    const c = stars.find((x) => x.i === i);
    let el = hits[i];
    if (!c || !deskUp) { if (el) el.hidden = true; continue; }
    if (!el) {
      el = hits[i] = document.createElement('div');
      el.className = 'star-hit'; el.title = '水晶星体（点一下让它转；按住拖动可挪到别处）';
      let held = null;
      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId);
        const at = shelf.crystals.where()[i];
        held = { x: e.clientX, y: e.clientY, X: at.X, Y: at.Y, from: deskAt(e.clientX, e.clientY), moved: false };
      });
      el.addEventListener('pointermove', (e) => {
        if (!held || !shelf) return;
        if (!held.moved && Math.hypot(e.clientX - held.x, e.clientY - held.y) < 6) return;
        held.moved = true;
        const o = shelf.crystals.where()[1 - i], q = deskAt(e.clientX, e.clientY);
        shelf.crystals.moveTo(i, ...starPlace(i, [held.X + q[0] - held.from[0], held.Y + q[1] - held.from[1]], [o.X, o.Y]), false);
        deskFrame();
      });
      const up = () => {
        if (!held || !shelf) return;
        const h = held; held = null;
        if (!h.moved) { shelf.crystals.spin(i); deskSpin(); return; }
        const at = shelf.crystals.where()[i];
        shelf.crystals.moveTo(i, at.X, at.Y);
        starKept(i, at.X, at.Y);
        deskFrame();
      };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      document.body.append(el);
    }
    el.hidden = false;
    const r = c.r * .8;
    Object.assign(el.style, { left: `${c.x - r}px`, top: `${c.y - r}px`, width: `${2 * r}px`, height: `${2 * r}px` });
  }
}
// (a star set down by hand stays there: deskplan.js leaves it)
function starKept(i, X, Y) {
  try {
    const m = JSON.parse(localStorage.getItem('studyStars') || '{}') || {};
    m[`crystal${i}`] = [Math.round(X), Math.round(Y)];
    localStorage.setItem('studyStars', JSON.stringify(m));
  } catch { /* private window */ }
  if (S.desk?.stars) S.desk.stars[`crystal${i}`] = [Math.round(X), Math.round(Y)];
}
// turned in front of the reader: drawn until it comes to rest
let spinning = 0;
function deskSpin() {
  if (spinning) return;
  let last = performance.now();
  const tick = (now) => {
    spinning = 0;
    if (!deskUp || mounted || cur || !shelf) return;
    const busy = shelf.crystals.step(Math.min(.05, Math.max(0, (now - last) / 1000)));
    last = now;
    deskFrame();
    if (busy) spinning = requestAnimationFrame(tick);
  };
  spinning = requestAnimationFrame(tick);
}
// the desk's picture and the light taken from it
const deskLayers = () => [R?.c, litBox, litBox?.shine, shadeBox, lightBox].filter(Boolean);
// the desk drawn for the window as it now is: done, not left to a coming frame (app.js, a resize)
async function deskAnew() {
  for (const e of deskLayers()) e.style.translate = '';
  cancelAnimationFrame(deskRaf); deskRaf = 0;
  await deskNow();
}
// (the watch's model had before the desk is shown, waited for a little)
const withWatch = () => (watch && renderer() ? Promise.race([watch.prime(R.scene), new Promise((r) => setTimeout(r, 1500))]) : null);
// drawn again at the next frame; made first if it is not there yet
function redesk() {
  if (FACE) return;
  if (!deskRaf) deskRaf = requestAnimationFrame(deskNow);
}
// (at: true where it is drawn for a window not seen yet, held behind a picture of the last: there at once, it does not come up out of nothing)
async function deskNow(at) {
  deskRaf = 0;
  if (mounted || cur || (S.resizing && deskUp)) return;
  if (!deskWanted()) { trueSet(false); if (deskUp) {   // (pages side by side or one above the other: the reader's own are seen)
    deskUp = false; R?.c.remove(); starHits([]); pageDark(); roomDark(); } delete document.documentElement.dataset.desk; window.Lamp?.placed(); return; }
  const fresh = shelf && shelfFor === `${innerWidth}x${innerHeight}`;
  if (!fresh || !tableMesh) {
    if (!deskJob) {
      deskJob = (async () => {
        if (!renderer()) return;
        const m = await makeTable();
        if (!m.parent) R.scene.add(m);
        sizeTo();
        await ensureShelf(false, window.Desk.list());
        if (shelf) { present(S.book?.id); fitTable(); }
        await withWatch();
      })().catch((e) => console.warn('desk:', e)).finally(() => { deskJob = null; });
    }
    await deskJob;
    if (mounted || cur || !deskWanted() || !shelf || !tableMesh) return;
  }
  // (nothing laid out yet, the camera has nowhere to be: drawn then, at the opening, the desk and
  // all on it were three times their size for a moment)
  if (!deskUp && !readerView()) return;
  if (!tableMesh.parent) R.scene.add(tableMesh);
  shelf.setDesk(window.Desk.list());
  present(S.book?.id);
  if (!starsAnim && !rvNext) starsPlace(0);          // (a move of the view to come: they go with it)
  if (R.c.width !== Math.round(innerWidth * (devicePixelRatio || 1)) || R.c.height !== Math.round(innerHeight * (devicePixelRatio || 1))) { sizeTo(); fitTable(); }
  if (!deskUp) {
    deskTake();
    if (deskUp && at !== true) R.c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
  } else if (!justLanded()) deskFrame();
}
if (!FACE) {
  new MutationObserver(redesk).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // (the window being resized: the pages are laid out for it a moment later (app.js), kept in its
  // middle meanwhile — the desk's picture goes along with them as it is. Drawn at once for the new
  // window, the book under the pages was of another size than they)
  addEventListener('resize', () => {
    if (!deskUp || mounted) { redesk(); return; }
    starHits([]);
    const dx = (innerWidth - parseFloat(R.c.style.width || innerWidth)) / 2, dy = (innerHeight - parseFloat(R.c.style.height || innerHeight)) / 2;
    for (const e of deskLayers()) e.style.translate = `${dx}px ${dy}px`;
  });
  for (const e of ['lampchange', 'watchchange', 'deskchange']) document.addEventListener(e, redesk);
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
  if (cur && !scene) { const was = cur; handBack(); cur = null; return was.shelf && shelf?.grp.parent ? 'shelf' : mounted; }
  const fromShelf = browsing;
  if (browsing) stopBrowsing(true);
  if (fromShelf ? !scene : deckOk() && deskUp) return !fromShelf || sheets ? leaveDeck(next, plan, stale, fromShelf) : 'shelf';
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
  shelves?.fill();                                 // (the camera may go to the cases: their books there before anything moves)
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
    eyeOver(g);
    sc = scene = build(g, pics, S.book, p);
    trueInk(sc);
  }
  const L = light();
  const it = shelves?.byId.get(bookId), nx = next ? shelves?.byId.get(next) : null;
  const toDesk = !!(it && plan?.put);                                  // laid on those on the desk
  const fromDesk = !!(nx && plan?.fromPile && nx.desk);                // the next from among them
  const fromCase = !!(nx && !fromDesk && nx.type === 'book' && nx.e.done > 0);   // or from the case
  const away = fromDesk ? 'pile' : fromCase ? 'shelf' : true;
  // (chosen standing before the cases: taken along, one way down to the desk)
  if (fromShelf && fromCase && toDesk && !S.books.find((b) => b.id === next)?.deck) return bringAlong(sc, it, nx, plan, run, L);
  if (!fromShelf) {
    setPlace(sc); setPhi(sc, 0, L); markMove(sc, 1);                  // (as the reader lays it)
    cam.zoom = 1; cam.k = 1; cam.u = 0; cam.p = 0;
    if (!(await mount(run))) { dispose(scene); scene = null; return false; }
    frame();
    // over the reader's pages, the same: they go from under it
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    hide(true);
    if (shelves) { attachShelf(); present(bookId); }
    // (the bookmark taken up while the camera still rises, the book let fall shut as it goes in)
    stg(run, 'c-rise');
    await tween(1500, (t) => {
      const ms = t * 1500, e = inout(clamp01(ms / 900)); cam.zoom = 1 + (ZOOM - 1) * e; cam.k = 1 - smooth(0, .55, ms / 900);
      if (ms >= 300) { if (run.stage === 'c-rise') stg(run, 'c-mark'); markMove(sc, 1 - clamp01((ms - 300) / 1200)); }
    }, run);
  } else {
    // down from the study to the book lying open on the desk
    present(bookId);
    stg(run, 's-down');
    await tween(1350, (t) => { cam.u = 1 - inout(t); }, run);
  }
  cam.zoom = ZOOM; cam.k = 0; cam.u = 0;
  // the bookmark taken up from beside it and put back in, then the book shut on it
  if (fromShelf) { stg(run, 'c-mark'); await tween(1350, (t) => markMove(sc, 1 - t), run); }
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
// (u 1: to, a pose as slotPose's): lifted clear, carried across and turned, laid down. inn: a pose in front of to (a place in the
// book slide): brought there first, then slid straight in between its neighbours
function deskFlight(sc, to, inn = null) {
  setPlace(sc);
  const c0 = to.mid.clone().applyMatrix4(new THREE.Matrix4().compose(sc.root.position, sc.root.quaternion, sc.root.scale));
  const end = inn || to, rise = Math.max(.3 * sc.H, end.c.z - c0.z + .24 * sc.H);
  const near = end.c.clone().add(new THREE.Vector3(0, 0, rise * .85));
  if (inn) near.add(inn.c.clone().sub(to.c).multiplyScalar(.6));
  const curve = new THREE.CubicBezierCurve3(c0, c0.clone().add(new THREE.Vector3(0, 0, rise)), near, end.c);
  const path = new THREE.CurvePath();
  path.add(curve);
  if (inn) path.add(new THREE.LineCurve3(inn.c, to.c));
  const lens = path.getCurveLengths(), j = inn ? lens[0] / lens[1] : 1;
  const q0 = new THREE.Quaternion(), L = light();
  return {
    at(u) {
      const k = clamp01(u), w = smooth(.06 * j, .9 * j, k);
      setPose(sc, to.mid, inn ? path.getPointAt(k) : curve.getPoint(k), q0.clone().slerp(to.q, w), 1 + (to.s - 1) * w);
      setPhi(sc, Math.PI, L);
    },
  };
}
// the shut book before the reader (sc) laid on those on the desk, the camera glancing there; those
// that then have no room (plan.over) carried back to their places on the case; up: the next one to
// come from the case, the camera going up there after them
// by: { ms, at(ms) }: the next one, in the hand already, laid down before the reader meanwhile (bringAlong)
async function putDown(sc, plan, run, up, by = null) {
  const it = shelf.byId.get(sc.book.id);
  // (as the desk will be, with it on top: those then to go back still there)
  const mine = plan.after.find((b) => b.id === plan.prev) || { id: plan.prev, s: 0 };
  const lay = [mine, ...plan.before.filter((b) => b.id !== plan.prev)];
  const spot = shelf.deskLayout(lay).at.get(it.e.id);
  const way = deskFlight(sc, slotPose(sc, it, 0, spot.base), spot.rack ? slotPose(sc, it, it.m.D + 10, spot.base) : null);
  // (in the book slide the books close up and the end draws out for it first; open: s till the gap is there)
  const open = spot.rack ? shelf.setDesk(lay, { animate: true, reserve: plan.prev }) : 0;
  stg(run, 'p-put');
  const ms = Math.max(1150, (open + .25) * 1400);
  await tween(ms, (t) => { way.at(inout(clamp01(t / .95))); cam.p = smooth(0, .55, t); by?.at(t * ms); }, run);
  way.at(1);
  sc.shadow.visible = sc.cast.visible = false;
  scene = null;
  shelf.setDesk(lay, { keep: plan.fromPile ? plan.next : null });
  shelf.standIn(it, { drop: () => dispose(sc) });          // (lying there: this one, till it must move)
  frame();
  if (cur !== run) { cam.u = up ? 1 : cam.u; cam.p = 0; return; }
  await putBy(plan, run, up, by, ms);
}
// one just laid among those on the desk: those that then have no room go back to the case, and the camera goes on to where the next one is
// (by, ms: as putDown's)
async function putBy(plan, run, up, by = null, ms = 0) {
  const back = plan.over.length > 0;
  if (up) { const nx = shelf.byId.get(plan.next); if (nx) shelf.show(nx, true); }   // (the camera down: unseen)
  if (back) shelf.setDesk(plan.after, { animate: true, fall: true, keep: plan.fromPile ? plan.next : null });
  if (up) {
    stg(run, 'p-up');
    await tween(back ? 1700 : 1550, (t) => { cam.u = inout(clamp01(t / .95)); cam.p = 1 - smooth(0, .48, t); }, run);
    cam.u = 1;
  } else if (plan.fromPile && !back) {
    return;                                            // (the camera stays with them: the next from among them)
  } else {
    stg(run, 'p-rest');
    const rest = Math.max(back ? 1100 : 380, by ? by.ms - ms : 0);
    await tween(rest, (t) => { cam.p = 1 - (by ? smooth(0, .75, t) : smooth(.2, 1, t)); by?.at(ms + t * rest); }, run);
  }
  cam.p = 0; frame();
}

// The next book chosen standing before the cases: drawn out of its place and taken along down to the desk; the open one has its bookmark put
// back and falls shut as one comes to it, and is put among those on the desk while the new one, in the hand till then, is laid down before the
// reader. There it lies shut while its pages are set (app.js openNow), and open('hand') opens it. One way from the case to the desk: before,
// the camera went down to put the one away, up again for the other, and down with it, sixteen seconds of it.
// it, nx: the two books on the shelf (its own models: the new one goes by its, as the desk's pile does)
let inHand = null;                                    // ({ it, run }: the one lying there, not the reader's yet)
function handBack() {
  if (!inHand) return;
  const { it, run } = inHand; inHand = null;
  shelf?.unhold(it); shelf?.drawOut(it, 0, 0);
  if (cur === run) cur = null;
}
// where the shelf's model of a book has to be to be just where the shut book's own (sc) lies on the desk: slotPose undone
function restBase(sc, it) {
  const cs = sc.cs, bulge = .17 * (sc.right.Tz + sc.left.Tz + 2 * sc.B), k = it.m.H / (cs.YS - cs.Y0);
  const M = new THREE.Matrix4().set(0, 0, k, k * (sc.right.Tz + sc.B), k, 0, 0, k * bulge, 0, k, 0, k * cs.YS, 0, 0, 0, 1);
  const was = sc.place, W = (setPlace(sc), new THREE.Matrix4().compose(sc.root.position, sc.root.quaternion, sc.root.scale));
  setPlace(sc, was);
  return sc.fr.matrix.clone().multiply(W).multiply(M.invert());
}
// something held before the eye, as the camera is now: where in the world it is seen at x, y of the window with px window px to one of the
// world's, turned as the camera is; and how many px to one there are at a point as the camera is, risen over the desk
function handAt(x, y, px) {
  const at = pose(), M = _v.clone(), Wv = innerWidth, Hv = innerHeight, e = M.elements;
  const w = Math.hypot(e[0], e[1], e[2]) / px, ax = 2 * at.eye[0] / Wv - 1, ay = 1 - 2 * at.eye[1] / Hv;      // (project's own, undone)
  const c = new THREE.Vector3(Wv / 2 * ((2 * x / Wv - 1 - ax) * w + ax + 1), Hv / 2 * ((1 - 2 * y / Hv - ay) * w - 1 + ay), (at.zoom - w) * at.D).applyMatrix4(M.invert());
  const q = new THREE.Quaternion(); M.decompose(new THREE.Vector3(), q, new THREE.Vector3());
  return { c, q };
}
function seenAs(p) {
  const was = { ...cam }; Object.assign(cam, { zoom: ZOOM, k: 0, u: 0, p: 0 });
  const at = pose(), e = _v.elements, z = p.clone().applyMatrix4(_v).z;
  Object.assign(cam, was);
  return Math.hypot(e[0], e[1], e[2]) / (at.zoom - z / at.D);
}
// something of `tall` px of the world's on its way through the air, as the camera is now: where it would go out of the window at a side, kept in it.
// k: how much of that (none as it sets out and as it comes to rest: there it is where it is). base: what p and tall are given in
function inWindow(p, tall, k, base) {
  if (!(k > 0)) return p;
  const at = pose(), M = _v.clone().multiply(base), e = M.elements, v = p.clone().applyMatrix4(M), w = at.zoom - v.z / at.D;
  if (w < .05) return p;                              // (beside the eye or behind it: no side of the window to speak of)
  const Wv = innerWidth, Hv = innerHeight, ax = 2 * at.eye[0] / Wv - 1, ay = 1 - 2 * at.eye[1] / Hv, big = .6 * tall * Math.hypot(e[0], e[1], e[2]) / w;
  const past = (px, size) => {                        // (how many px it has to be moved: none in the middle, softly more toward the edge)
    const half = Math.max(size * .1, size / 2 - big), d = px - size / 2, free = .6 * half, over = Math.abs(d) - free;
    return over > 0 ? size / 2 + Math.sign(d) * (free + (half - free) * Math.tanh(over / (half - free))) - px : 0;
  };
  v.x += k * w * past(((v.x * 2 / Wv - ax - 1) / w + ax + 1) * Wv / 2, Wv);
  v.y -= k * w * past((1 - ay - (v.y * 2 / Hv + 1 - ay) / w) * Hv / 2, Hv);
  return v.applyMatrix4(M.invert());
}
async function bringAlong(sc, it, nx, plan, run, L) {
  present(it.e.id);
  shelf.fine(nx);                                     // (before anything moves)
  await drawFromCase(nx, run);
  if (cur !== run) { shelf.drawOut(nx, 0, 0); return 'shelf'; }
  // (where it will lie: as the one there now does, its spine where that one's is; where exactly, once its pages are laid out: openFromHand)
  const lies = shelf.poseOf(it, restBase(sc, it)), from = shelf.poseOf(nx, shelf.worldOf(nx)), S_ = lies.s, H = nx.m.H * S_;
  const end = { c: lies.c.clone().add(new THREE.Vector3((nx.m.D - it.m.D) * S_ / 2, 0, (nx.m.T - it.m.T) * S_ / 2)), q: lies.q, s: S_ };
  // (in the right hand meanwhile, going with the eye: seen low at the window's right all the way, a little larger than it will lie, and
  // drawn aside as the open book is come to, clear of its cover as it falls)
  const px = 1.2 * seenAs(end.c), tip = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.1, -.12, -.1)).multiply(end.q);
  const held = (away) => { const h = handAt(innerWidth * (.86 + .13 * away), innerHeight * (.7 + .05 * away), px); h.q.multiply(tip); return h; };
  const v = (x, y, z) => new THREE.Vector3(x, y, z), C = new THREE.CubicBezierCurve3();
  // (from a to b, u of the way, by way of what is given off each)
  const go = (a, off, b, over, u, k) => {
    C.v0.copy(a.c); C.v1.copy(a.c).add(off); C.v2.copy(b.c).add(over); C.v3.copy(b.c);
    const w = smooth(.06, .94, u); shelf.hold(nx, shelf.matrixOf(nx, C.getPoint(u), a.q.clone().slerp(b.q, w), a.s + (b.s - a.s) * w), k);
  };
  stg(run, 's-down');
  const MS = 2850;
  await tween(MS, (t) => {
    const ms = t * MS, f = inout(clamp01(ms / 1000));
    cam.u = 1 - inout(clamp01((ms - 120) / 1780)); cam.zoom = ZOOM; cam.k = 0; cam.p = 0;
    go(from, shelf.out.clone().multiplyScalar(.7 * H), { ...held(smooth(1350, 2250, ms)), s: S_ }, v(0, 0, -.15 * H), f, 1 - f);
    if (ms >= 850) { if (run.stage === 's-down') stg(run, 'c-mark'); markMove(sc, 1 - clamp01((ms - 850) / 1050)); }
    if (ms >= 1800) { if (run.stage === 'c-mark') stg(run, 'c-shut'); setPhi(sc, Math.PI * fall(clamp01((ms - 1800) / 1050), 1050), L); }
  }, run);
  const back = () => { shelf.unhold(nx); shelf.drawOut(nx, 0, 0); return 'shelf'; };
  if (cur !== run) return back();
  attachShelf();
  const LAY = 1250, WAIT = 420;
  await putDown(sc, plan, run, false, { ms: WAIT + LAY, at: (ms) => go({ ...held(1), s: S_ }, v(-.2 * H, 0, .05 * H), end, v(.06 * H, 0, .4 * H), inout(clamp01((ms - WAIT) / LAY)), 0) });
  if (cur !== run) return back();
  run.shelf = true;
  inHand = { it: nx, run };                           // (cur stays this one: its pages are being set, it is on its way still)
  return 'hand';
}
// the book now set in the reader lies there shut, as the shelf's model of it: its own put in its place as soon as its pages' pictures are had,
// and opened
async function openFromHand() {
  const { it, run } = inHand, g = spread(), p = S.units[S.ui][0];
  holdModel(10);
  eyeOver(g);
  starsPlace(700);                                    // (to their places beside this one)
  const hint = setTimeout(() => document.body.classList.add('bk-wait'), 350);
  let made = null;
  try { made = await readied(Faces.need(p, 90000, SIDES, undefined, () => cur === run), g, p, run); } finally { clearTimeout(hint); document.body.classList.remove('bk-wait'); }
  if (cur !== run) { if (made?.sc) dispose(made.sc); handBack(); return; }
  if (!made?.sc) { handBack(); await closeShelfNow(true); await done(); return; }
  holdModel(10);
  // (moved the hair's breadth to where the reader has its page, and as thick as its own model is there: the shelf's, thicker by the hollow
  // of its spine, had its front board a millimetre and more higher, and it went down with a start as the one took the other's place)
  const sc = made.sc, a = shelf.poseOf(it, it.way.M), b = shelf.poseOf(it, restBase(sc, it)), c = new THREE.Vector3();
  const thick = (sc.right.Tz + sc.left.Tz + 2 * sc.B) * it.m.H / (sc.cs.YS - sc.cs.Y0) / it.m.T, thin = new THREE.Matrix4();
  stg(run, 'h-set');
  await tween(260, (t) => {
    const e = inout(t);
    shelf.hold(it, shelf.matrixOf(it, c.lerpVectors(a.c, b.c, e), a.q.clone().slerp(b.q, e), a.s + (b.s - a.s) * e).multiply(thin.makeScale(1 + (thick - 1) * e, 1, 1)), 0);
  }, run);
  if (cur !== run) { dispose(sc); handBack(); return; }
  const L = light();
  sceneIn(sc);
  sc.inside = !it.card;
  markMove(sc, 0); setPhi(sc, Math.PI, L); setPlace(sc);
  inHand = null;
  shelf.hide(S.book.id);                              // (the same book, now this one)
  shelf.drawOut(it, 0, 0);
  cam.zoom = ZOOM; cam.k = 0; cam.u = 0; cam.p = 0;
  run.shelf = false;
  frame();
  await laid(sc, run, L);
}

// the book now set in the reader (openUnit done, hidden: bk-hide): taken up and laid on the table,
// opened at its bookmark, the bookmark laid aside, the camera down onto it until it is the reader's.
// from 'shelf': taken from its place on the bookcase
async function open(from) {
  watchRelay = false;                                  // (its pages just laid out, with its room)
  if (deckUp()) { await (from === 'shelf' || from === 'pile' ? openDeck(from) : done()); return; }
  if (from === 'hand') {
    if (ok() && spread() && shelf?.grp.parent && mounted && inHand && cur === inHand.run && shelf.byId.get(S.book?.id) === inHand.it && inHand.it.way?.hand) { await openFromHand(); return; }
    handBack(); from = 'shelf';                         // (the shelf made anew meanwhile, or not a book after all)
  }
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
  const enter = !from && !mounted && doorStill() && await doorReady;   // (the page just opened: one stands before the study's door)
  if (cur !== run) return;
  holdModel(8);
  // (everything ready before the book is brought: its pictures, decoded and on the card; it does
  // not come blank and get its pages after)
  const pics = Faces.need(p, 90000, SIDES, undefined, () => cur === run);
  // (and the desk beside it, with the books on it, there before the camera comes to look)
  const desk = ensureShelf(true, window.Desk.list()).catch((e) => { console.warn('shelf', e); return null; });
  // (the watch's model is got and parsed while the shelf is made; waited for after it, whole: its shadow baked inside the first frames
  // of the camera's sweep was a long frame there, and the watch came in a moment after the rest)
  const wp = watch && renderer() ? watch.prime(R.scene) : null;
  await Promise.race([desk, new Promise((r) => setTimeout(r, 1500))]);
  if (wp) await Promise.race([wp, new Promise((r) => setTimeout(r, 1500))]);
  if (cur !== run) return;
  stg(run, 'mount');
  // (the desk's things on it as the table is first seen: put there after, the stars and the books
  // beside came a moment later than the table under them)
  if (shelf && renderer()) {
    const m = await makeTable();
    if (cur !== run) return;
    if (!m.parent) R.scene.add(m);
    sizeTo(); attachShelf(); present(S.book.id); starsPlace(0);
  }
  if (!(await mount(run, enter ? 0 : 140))) { await done(); return; }
  if (shelf) { attachShelf(); present(S.book.id); frame(); }
  stg(run, 'pics');
  eyeOver(g);
  cam.u = 0; cam.p = 0;
  if (enter && shelf) {
    const sc = await comeIn(run, g, p, pics);
    if (cur !== run) return;
    if (sc) { await laid(sc, run, light()); window.showBar?.(2500); return; }   // (the bar shown once, so that it can be found)
  }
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
  // (its pictures put on the card a few a frame and its shaders made off the main thread, unseen; then put in its place)
  const soon = await sceneSoon(g, got, p, run);
  if (!soon || cur !== run) return;
  const sc = sceneIn(soon);
  const L = light();
  setPhi(sc, Math.PI, L); markMove(sc, 0);
  const dy = innerHeight * ZOOM - g.Y + 80;
  setPlace(sc, { dx: innerWidth * .04, dy, rz: 4 });
  stg(run, 'carry');
  // (the crystals to their places beside this one as it comes, not at the end of it all: each book
  // its own size, set out when the scene had gone they leapt)
  starsPlace(900);
  // (carried in held up off the table, its foot tipped up; set down flat)
  await tween(950, (t) => {
    const e = outC(t), down = smooth(.55, .92, t);
    setPlace(sc, { dx: innerWidth * .04 * (1 - e), dy: dy * (1 - e), dz: 60 * (1 - down),
      rz: 4 * (1 - e), rx: -7 * (1 - smooth(.35, .9, t)) });
  }, run);
  await laid(sc, run, L);
}
// ------------------------------------------------------------------ in at the door
// The page opened: one stands in the passage before the study's door, shut (index.html has its picture up before any of this is
// read), and all of the study is got ready behind it: every case, what stands about, the light traced through it, the book on the
// desk, each drawn once unseen, so that nothing of it is made while one moves. Then the door is pushed open, and one walks in, across
// the room and up to the desk, and bends over the book. The scene of the book lying shut there, or null: its pictures not had
// (the opening as without a door goes on from there)
let coming = null;                                   // ({ pose, k }: where one is on the way in; k 0 before the door .. 1, the eye's own effects)
async function comeIn(run, g, p, pics) {
  stg(run, 'door');
  const within = (q, ms) => Promise.race([q, new Promise((r) => setTimeout(r, ms))]).catch((e) => console.warn('door', e));
  const [got] = await Promise.all([pics, within(shelf.fillAll(), 9000), within(irrGot, 4000)]);
  if (cur !== run) return null;
  const sc_ = fits(g, got) ? await sceneSoon(g, got, p, run) : null;
  if (cur !== run) return null;
  if (!sc_) { doorGone(); return null; }
  const sc = sceneIn(sc_), room = shelf.chamber, S_ = worldMm();
  setPhi(sc, Math.PI, light()); markMove(sc, 0); setPlace(sc);
  starsPlace(0);
  const door = makeDoor({ mm: shelf.mm, S: S_, back: room.back, foot: ROOM.floor });
  const from = door.pose(innerHeight, innerWidth), to = shelf.deskPose();
  room.behind.visible = false;
  R.scene.add(door.grp);
  const mix = (a, b, t) => a + (b - a) * t;
  // (w: how far one has walked; b: how far bent over the book)
  const at = (w, b) => {
    // (straight in at the door, then to the chair's side; the lens as wide as the room's by the time one is through)
    const y = mix(from.eye.y, to.eye.y, w), e = smooth(.12, 1, w);
    coming.pose = { eye: new THREE.Vector3(mix(from.eye.x, to.eye.x, e), y, mix(from.eye.z, to.eye.z, e)), h: 0,
      c: [mix(from.c[0], to.c[0], e), mix(from.c[1], to.c[1], e)], f: Math.exp(mix(Math.log(from.f), Math.log(to.f), e)) };
    coming.k = smooth(.04, .5, w);
    cam.u = 1 - b; cam.zoom = ZOOM; cam.k = 0;
  };
  const glow = roomLight(phase(performance.now())).map((v) => v * .55);
  coming = { pose: from, k: 0 };
  try {
    // (once each from the way's own places, under the page's picture of the door: all of it on the card, its shaders made)
    door.open(1, 1, glow);
    for (const [w, b] of [[.3, 0], [.75, 0], [1, .5], [1, 1]]) { at(w, b); shelf.step(performance.now()); frame(); await new Promise((r) => requestAnimationFrame(r)); if (cur !== run) return null; }
    door.open(0, 0, glow); at(0, 0); frame();
    doorQuiet();
    await new Promise((r) => setTimeout(r, 240));      // (the light under it steady again)
    if (cur !== run) return null;
    frame();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    doorGone(180, true);                             // (as sharp as the page has it, passing into as sharp as the card has it)
    if (cur !== run) return null;
    stg(run, 'enter');
    holdModel(9);                                      // (nothing read ahead while one walks)
    const MS = 4300;
    // (the right leaf first, the left after it, each swung freely once pushed; one sets off as they part)
    const swing = (t) => { const x = clamp01(t); return x < .22 ? 1.9 * x * x : 1 - (1 - 1.9 * .0484) * Math.pow(1 - (x - .22) / .78, 2.6); };
    await tween(MS, (t) => {
      const ms = t * MS;
      door.open(swing(ms / 1500), swing((ms - 130) / 1560), glow);
      at(inout(clamp01((ms - 420) / 3150)), inout(clamp01((ms - 2650) / 1650)));
      if (door.grp.parent && ms > 420 + 3150 * .75) door.grp.removeFromParent();
    }, run);
    if (cur !== run) return null;
    cam.u = 0;
  } finally {
    coming = null; room.behind.visible = true; door.dispose(); doorGone(); doorIn();
    if (cur === run) frame();
  }
  return sc;
}
// the scene made for a spread, everything of it on the card before it is shown
function sceneFor(g, pics, p) {
  dispose(scene); scene = null;
  const sc = scene = build(g, pics, S.book, p);
  fitTable();
  sc.root.traverse((m) => { for (const mt of [].concat(m.material || [])) { const t = mt.uniforms?.map?.value || mt.map; if (t) toCard(t); } });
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
    toCard(t);
    if (performance.now() - t0 > 7) { await new Promise((r) => requestAnimationFrame(r)); t0 = performance.now(); if (cur !== run) { dispose(sc); return null; } }
  }
  await eyes().compileSoon(R.gl, R.scene, R.cam);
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
  trueInk(sc);                                       // (what is marked on these pages, there as it is opened)
  setPlace(sc);
  await wait(60, run);
  stg(run, 'cover');
  await tween(1400, (t) => setPhi(sc, Math.PI * (1 - fall(t, 1400)), L), run);
  setPhi(sc, 0, L);
  if (TB) trueLens(sc);                                // (as it lies open and nothing moves: a few frames' work)
  await wait(60, run);
  // the bookmark taken out and laid beside it, and the camera, as it is let down, on its way down onto the page
  // (the leaves by the gutter as they lie, the stacks' slopes there from
  // its opening: nothing pressed, nothing straightened; the reader shows them so too)
  stg(run, 'mark');
  const MS = 1700, MARK = 1300, DOWN = 1100;
  await tween(MS, (t) => {
    const ms = t * MS; markMove(sc, clamp01(ms / MARK));
    if (ms >= MS - DOWN) {
      if (run.stage === 'mark') stg(run, 'zoom');
      const k = clamp01((ms - MS + DOWN) / DOWN), e = inout(k); cam.zoom = ZOOM + (1 - ZOOM) * e; cam.k = smooth(.45, 1, k);
    }
  }, run);
  sc.inside = false; markMove(sc, 1);
  cam.zoom = 1; cam.k = 1; frame();
  if (cur !== run) return;
  shoot(sc);
  stg(run, 'handoff');
  if (TB) await trueDone(sc); else await done();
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
let shelf = null, shelfMade = '', shelfFor = '', browsing = false, shelved = null, raf = 0, poll = 0;
const worldMm = () => innerHeight * .88 / 240;       // world px to a mm of the case and its books
// how tall a page is on the window as the reader sets it (the case's books tooled as the desk's are)
const pageH = () => (isBook() && spread()?.H) || innerHeight * .95;
async function ensureShelf(slide = true, deskList = null) {
  let got = null;
  try { got = await ensureShelfNow(slide, deskList); } finally {
    const gone = !(got || shelf);
    if (gone !== deskGone) { deskGone = gone; window.DeskWatch?.wake(); }
  }
  return got;
}
let irrGot = null;
async function ensureShelfNow(slide, deskList) {
  let lib = null, shelvesCfg = null;
  try { [lib, shelvesCfg] = await Promise.all([library(), fetchShelves()]); } catch (e) { console.warn('shelf: library', e); }
  if (!lib) return shelf;                             // (the one made before, if any)
  const es = entries(lib, shelvesCfg);
  if (!es.length) return null;
  await F.ready.catch(() => {});
  await document.fonts.ready;
  await Promise.all([viewReady, galleryReady, mountsReady, pbrReady]); // (outdoor view, paintings, scanned PBR materials)
  const positions = { ...(F.state?.progress || {}) };
  // (made again when the library, the window or the lamp's place changes; where reading stopped only
  // moves a card, or puts one into a book read for the first time: positions(), in place)
  const key = [signature(es), innerWidth, innerHeight, devicePixelRatio,
    window.Lamp?.worldVals().lampS.slice(0, 3).map(Math.round).join()].join('#');   // (the lamp's height: its shadows)
  if (shelf && shelfMade === key) { shelf.positions(positions); if (deskList) shelf.setDesk(deskList); return shelf; }
  if (!renderer()) return null;
  const next = makeShelf({ litMat, texOf, canvas, grain, gold, leatherOf, ribbonHue, hash, rng, spineArt, cover, backCover, pageH: pageH(),
    edgeTex, solidTex, leafEdgeTex, markPath, markTex, markSilk, MARK_EDGE, BANDS, BANDW, S: worldMm(), tableZ: TABLE_Z, positions, desk: window.Desk, LU,
    focus: S.book?.id, prime: primeSome, wake: wakeDesk, host: holdHost, copy: (from, to, at) => R.gl.copyTextureToTexture(from, to, null, at) }, es, { Wv: innerWidth, Hv: innerHeight });
  galleryLetGo(); pbrLetGo();                          // (all that is painted from them is painted)
  if (worldMap) {
    worldMap.bindWall((mapCv) => {
      if (!next?.chamber) return;
      if (!wallMapTex) { wallMapTex = new THREE.CanvasTexture(mapCv); wallMapTex.anisotropy = 8; wallMapTex.keep = true; }
      else wallMapTex.image = mapCv;
      wallMapTex.needsUpdate = true;
      next.chamber.setMapTexture(wallMapTex);
      if (mounted && R) frame();
    });
  }
  if (deskList) next.setDesk(deskList);
  irrGot = loadIrradiance(irrKey(next, ROOM)).then((ok) => { if (ok && mounted && R) frame(); });   // (the bake of another room: the analytic light)
  const old = shelf;
  // (made again — another book begun, the lamp raised — the crystals stay where they lie, in the
  // study as when reading: a new one stands them far off at the mat's left)
  old?.crystals?.where().forEach((c, i) => next.crystals.moveTo(i, c.X, c.Y));
  if (old?.grp.parent && !browsing && !cur) {         // (only the desk behind the reader: simply changed)
    R.scene.remove(old.grp);
    shelf = next; deskAttach();
  } else if (old?.grp.parent) {                       // (looked at as it changes: the books slide to their new places)
    R.scene.remove(old.grp);
    if (slide) next.from(old);
    else {
      const lead = next.byKey.get(old.lead());
      if (lead) next.slideTo(lead.bay, true);
      next.go(old.view(), true);
    }
    next.keepHeld(old);
    shelf = next; attachShelf();
  } else shelf = next;
  old?.dispose();
  shelfMade = key;
  shelfFor = `${innerWidth}x${innerHeight}`;
  if (!old || starsAnim) starsPlace(0);                // (the first one made; or they were on their way)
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
const upload = (g) => g.traverse((m) => { for (const mt of [].concat(m.material || [])) for (const u of Object.values(mt.uniforms || {})) if (u.value?.isTexture) toCard(u.value); });
function primeSome(groups) {
  if (R) for (const g of groups) upload(g);
}
// (all of it uploaded before it is first seen moving; and the room as the crystals see it taken now,
// while nothing moves yet, with what they cast: a tenth of a second not to be had as the camera lifts)
function primeShelf() {
  shelf.showCase(true, true);
  upload(shelf.grp);
  R.gl.compile(R.scene, R.cam);
  const now = performance.now();
  crystalViews(phase(now), window.Lamp?.on?.(), now);
  shelf.crystals.caustics(R.gl);
}
function attachShelf() {
  if (!shelf || !R) return;
  if (!shelf.grp.parent) R.scene.add(shelf.grp);
  const first = primed !== shelf;                    // (on the desk behind the reader it is not primed)
  const u = shelf.uniforms;
  LU.shelfInv.value.copy(u.inv);
  LU.shelfBox.value.set(...u.box);
  u.rows.slice(0, 16).forEach((r, i) => LU.shelfRows.value.set(r, i * 2));
  LU.shelfN.value = Math.min(16, u.rows.length);
  if (tableMesh) fitTable();
  if (first) {
    const size = R.gl.getDrawingBufferSize(new THREE.Vector2());
    eyes().warm(R.gl, size.x, size.y, devicePixelRatio || 1);
    primeShelf();
    primed = shelf;
  }
}
function detachShelf() {
  going?.end();
  handBack();
  if (shelved) {                                       // (the one put back: the case's own book again)
    const id = shelved.book.id;
    dispose(shelved); shelved = null;
    shelf?.hide(id, false);
  }
  shelf?.unstandAll();                                 // (and those just laid on the desk)
  if (!shelf?.grp.parent) return;
  post?.idle();
  LU.shelfN.value = 0;
  if (!deskWanted()) R.scene.remove(shelf.grp);        // (else it stays: the desk behind the reader)
  if (tableMesh) fitTable();
  redesk();
}

// A shut book's model (build) against a book on the case (shelf.js): where in the world it is, its
// middle, turned and sized as the case's book it stands for (drawn out of its place by out mm)
function slotPose(sc, it, out, base) {
  const cs = sc.cs, bulge = .17 * (sc.right.Tz + sc.left.Tz + 2 * sc.B), k = it.m.H / (cs.YS - cs.Y0);
  // (the model's x from the spine, y up toward its head, z up off the desk -> the case's book's
  // thickness, depth into the shelf, height)
  const M = new THREE.Matrix4().set(0, 0, k, k * (sc.right.Tz + sc.B), k, 0, 0, k * bulge, 0, k, 0, k * cs.YS, 0, 0, 0, 1);
  const W = sc.fr.matrix.clone().invert().multiply(base).multiply(new THREE.Matrix4().makeTranslation(0, -out, 0)).multiply(M);
  const mid = new THREE.Vector3((cs.XS - bulge) / 2, -(cs.Y0 + cs.YS) / 2, (sc.left.Tz - sc.right.Tz) / 2);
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
  // (where it stands in its own case: taken as if it were in the first, a book of the second or the third leapt a case or two along the wall
  // as it was drawn out, and flew down from there)
  const at = shelf.inRoom(it), slot = slotPose(sc, it, 0, at), drawn = slotPose(sc, it, it.m.D + 16, at);
  setPlace(sc);
  const c0 = slot.mid.clone().applyMatrix4(new THREE.Matrix4().compose(sc.root.position, sc.root.quaternion, sc.root.scale));
  const H = sc.H, path = new THREE.CurvePath();
  path.add(new THREE.CubicBezierCurve3(c0, c0.clone().add(new THREE.Vector3(0, -.05 * H, .95 * H)),
    drawn.c.clone().addScaledVector(shelf.out, .8 * H).add(new THREE.Vector3(0, 0, -.12 * H)), drawn.c));
  path.add(new THREE.LineCurve3(drawn.c, slot.c));
  const lens = path.getCurveLengths(), join = lens[0] / lens[1];
  const q0 = new THREE.Quaternion(), L0 = light(), L1 = shelf.light();
  return {
    join, mid: slot.mid,
    // (kept: in the window, inWindow)
    at(u, kept = 0) {
      const w = smooth(.08, .9, Math.min(1, u / join));
      setPose(sc, slot.mid, inWindow(path.getPointAt(clamp01(u)), H * (1 + (slot.s - 1) * w), kept, sc.fr.matrix), q0.clone().slerp(slot.q, w), 1 + (slot.s - 1) * w);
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
  if (!(ok() || deckOk()) || !mounted || !shelf?.grp.parent) return;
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
  // (this model where the shelf's own is, drawn out: the one shown for the other)
  const off = shelf.poseOf(it, shelf.worldOf(it)).c.distanceTo(sc.root.localToWorld(way.mid.clone()));
  if (off > .1 * sc.H) console.error(`the book taken from its case leapt ${Math.round(off)} px`);
  shelf.hide(S.book.id);                              // (the same book, now this one)
  eyeOver(g);
  cam.zoom = ZOOM; cam.k = 0; cam.u = 1; cam.p = 0;
  frame();
  // down to the desk, the camera coming down with it
  stg(run, 's-bring');
  starsPlace(1500);                                    // (to their places beside this one, on the way)
  // (from a case to one side the look turns to the desk sooner than the book gets there: it went out of the window and came in again)
  await tween(2000, (t) => {
    cam.u = 1 - inout(clamp01((t - .12) / .86));
    way.at(way.join * (1 - inout(clamp01(t / .94))), smooth(0, .3, t) * (1 - smooth(.7, .95, t)));
  }, run);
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
  eyeOver(g);
  frame();
  stg(run, 'p-bring');
  starsPlace(900);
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

// ---------------------------------------------------------------- a slide deck taken from the study
// The deck's slide is laid out in the reader (app.js openNow), hidden under the scene. Its volume is drawn out of the pile or the case as a
// book is (reach), carried to where the slide is to lie, turned and set down there: it is as large as a slide, turned a quarter, and covers
// the sheets, which are under it from that moment. Then it is slid off toward you and away over the desk's edge as the camera comes down
// onto the sheets, and the reader's slide takes over as in leaveShelf (done). The sheets are what is left on the desk, nothing faded or popped.
const deckOk = () => !FACE && !reduce() && !!window.WebGL2RenderingContext && deckUp();
const DECK_OFF = 360;                                  // (mm a volume is slid off by: clear of the window, whatever the camera)
// where the volume lies over its sheets: its cover the slide's size and its spine to the left, its middle over the sheet's, its back board a
// half mm over the top sheet. Its flat pose on the pile (the same models as the case's) turned about its middle
function deckLid(it, g) {
  const P = shelf.poseOf(it, shelf.deskLayout([{ id: it.e.id, s: 0 }]).at.get(it.e.id).base);
  // (its front board up, its head away, its spine at the left: its own x is through its thickness, y from the spine to the fore-edge, z up it.
  // Turned from how it stands on the desk, as when the books lay there, it stood on the sheets and went off them standing)
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)));
  const c = rvWorld(RV, RV.zt ?? -2, new THREE.Vector3(g.X, -(g.Y + g.H / 2), 0));
  c.z += (.5 + it.m.T / 2) * shelf.S;
  return { c, q, s: P.s };
}
// the volume's way from where it is (drawn out) to over its sheets, u 0..1: from a case it goes out into the room first and comes down on
// them from above; from the pile it is lifted clear, carried across, tipped flat and set down
function deckFlight(it, to, fromCase) {
  const from = shelf.poseOf(it, shelf.worldOf(it)), H = it.m.H * shelf.S;
  const rise = Math.max(.3 * H, to.c.z - from.c.z + .2 * H);
  const path = fromCase
    ? new THREE.CubicBezierCurve3(from.c, from.c.clone().addScaledVector(shelf.out, .8 * H).add(new THREE.Vector3(0, 0, -.12 * H)), to.c.clone().add(new THREE.Vector3(0, -.05 * H, .95 * H)), to.c)
    : new THREE.CubicBezierCurve3(from.c, from.c.clone().add(new THREE.Vector3(0, 0, rise)), to.c.clone().add(new THREE.Vector3(0, 0, rise * .85)), to.c);
  return (u) => {
    const k = clamp01(u), w = smooth(.06, .9, k);
    shelf.hold(it, shelf.matrixOf(it, path.getPoint(k), from.q.clone().slerp(to.q, w), from.s + (to.s - from.s) * w), fromCase ? 1 - w : 0);
  };
}
// the slide's picture, loaded (the sheets are made of it), or known not to be had, and said so on it
const slideNoted = () => !!document.querySelector('#pagebox > .row:not(.turning) .sheet:not(.blank) .no-page');
const slideLoaded = () => {
  const im = document.querySelector('#pagebox > .row:not(.turning) .sheet:not(.blank) img');
  return !im ? Promise.resolve(false) : im.complete && im.naturalWidth ? Promise.resolve(true) : Promise.race([im.decode().then(() => true, () => new Promise((r) => setTimeout(() => r(slideNoted()), 30))), new Promise((r) => setTimeout(() => r(slideNoted()), 4000))]);
};
// A deck put away for something else to be read: as it was taken, backward. Its volume comes in again over the desk's edge at your side and is
// slid over the sheets, those about the top one drawn in under it; they are in it from then on, and it is lifted, stood up and put into the
// book slide (lay: as those there are to be, null where none are kept there: off over the edge again, as it went when it was opened). On a clock of its own, so that it goes on while the next
// one is already on its way from the case. Before, the sheets faded where they lay, or were gone at once, and the volume flew out of the case
const COVER = 640, CARRY = 1150;                       // (ms: slid over the sheets; carried to its place)
let going = null;                                      // (the one under way: { covered, done } promises, end(): at its end at once)
function volumeAway(it, g, { lay, delay = 0, keep = null, after = null, home = false, run = null }) {
  going?.end();
  const own = shelf, q = sheets, to = deckLid(it, g), off = new THREE.Vector3(), T = (d) => new THREE.Matrix4().makeTranslation(0, -d, 0);
  const lid = (e) => own.hold(it, own.matrixOf(it, off.set(to.c.x, to.c.y - DECK_OFF * own.S * e, to.c.z + 28 * own.S * smooth(0, .4, e)), to.q, to.s), 0);
  const drop = () => { if (sheets === q) sheetsDrop(); };
  let carry = null, stage = 0, el = null, last = 0, ends = [];
  own.hide(it.e.id, false); own.fine(it);
  lid(1);
  // (from over the sheets to its place: lifted, carried across, stood up in front of it and slid straight in)
  const setOut = () => {
    const base = own.deskLayout(lay).at.get(it.e.id).base;
    own.setDesk(lay, { animate: true, reserve: it.e.id });
    const inn = own.poseOf(it, base), out = own.poseOf(it, base.clone().multiply(T(it.m.D + 12))), H = it.m.H * own.S;
    const rise = Math.max(.3 * H, out.c.z - to.c.z + .24 * H), up = (z) => new THREE.Vector3(0, 0, z), path = new THREE.CurvePath();
    path.add(new THREE.CubicBezierCurve3(to.c, to.c.clone().add(up(rise)), out.c.clone().add(up(rise * .85)).add(out.c.clone().sub(inn.c).multiplyScalar(.6)), out.c));
    path.add(new THREE.LineCurve3(out.c, inn.c));
    const lens = path.getCurveLengths(), j = lens[0] / lens[1];
    carry = (u) => {
      const w = smooth(.06 * j, .9 * j, u);
      own.hold(it, own.matrixOf(it, path.getPointAt(u), to.q.clone().slerp(inn.q, w), to.s + (inn.s - to.s) * w), 0);
    };
  };
  const at = (ms) => {
    const a = clamp01(ms / COVER);
    if (!stage) {
      lid(1 - inout(a)); q.spread(1 - inout(clamp01((a - .2) / .8)));
      if (a < 1) return;
      drop(); stage = 1; ends[0]();
      if (lay) setOut(); else carry = (u) => lid(inout(u));
    }
    const u = clamp01((ms - COVER - 60) / CARRY);
    carry(inout(u));
    if (u < 1) return;
    stage = 2;
    own.unhold(it);
    if (lay) { own.setDesk(lay, { keep }); if (after) own.setDesk(after, { animate: true, fall: true, keep }); }
    else own.hide(it.e.id, !home);                     // (home: in its place on the case again, not looked at now; else when it is not: present)
  };
  const me = going = { it, end() { if (stage < 2 && shelf === own) at(1e6); if (going === me) going = null; ends.forEach((f) => f()); } };
  me.covered = new Promise((r) => ends.push(r)); me.done = new Promise((r) => ends.push(r));
  const step = (now) => {
    if (going !== me) return;
    if (shelf !== own || !own.grp.parent) { drop(); going = null; ends.forEach((f) => f()); return; }
    el = el === null ? 0 : el + Math.min(now - last, 34) * (rushed ? 3 : 1) / (window.__bkSlow || +localStorage.getItem('bkSlow') || 1);
    if (run?.skip) el = 1e6;
    if (el >= delay) at(el - delay);
    if (tickAt < last) { own.step(now); frame(); }      // (nothing else drew the last frame: the next book's pages being set)
    last = now;
    if (stage < 2) requestAnimationFrame(step); else me.end();
  };
  requestAnimationFrame(step);
  return me;
}
// the deck read (or lying there, the study looked at: fromShelf) put away for the next one: what it returns is what close() does
async function leaveDeck(next, plan, stale, fromShelf) {
  const id = S.book.id, run = cur = { skip: false, shelf: fromShelf };
  const sh = await ensureShelf(true, plan?.before || null).catch((e) => { console.warn('shelf', e); return null; });
  if (cur !== run) return fromShelf ? 'shelf' : mounted;
  if (stale?.()) { cur = null; return 'stale'; }
  const it = sh?.byId.get(id), nx = next ? sh?.byId.get(next) : null, g = deckGeom();
  const fromDesk = !!(nx && plan?.fromPile && nx.desk), fromCase = !!(nx && !fromDesk && nx.type === 'book' && nx.e.done > 0);
  if (!it || it.type !== 'book' || !g || !plan) { cur = null; sheetsDrop(); return fromShelf ? 'shelf' : false; }
  if (!fromShelf) {
    dispose(scene); scene = null;
    cam.zoom = 1; cam.k = 1; cam.u = 0; cam.p = 0;
    if (!renderer()) { cur = null; return false; }
    await makeTable();
    attachShelf(); present(id); eyeOver(g);
    if (!sheetsMade() || !(await mount(run, 200, true))) { sheetsDrop(); if (!mounted) detachShelf(); if (cur === run) cur = null; return mounted; }
    if (cur !== run) return mounted;
    hide(true);
  }
  const lay = plan.put ? [plan.after.find((b) => b.id === id) || { id, s: 0 }, ...plan.before.filter((b) => b.id !== id)] : null;
  const keep = fromDesk ? next : null, over = plan.over.length > 0;
  sh.fill();
  // (the next one from the case, looked at now: this one put away by itself meanwhile)
  if (fromShelf && !fromDesk) {
    volumeAway(it, g, { lay, after: over ? plan.after : null });
    cur = null;
    return 'shelf';
  }
  const away = volumeAway(it, g, { lay, keep, run, home: true, delay: fromShelf ? 560 : 190 });
  if (fromShelf) {
    stg(run, 's-down');
    cam.zoom = ZOOM; cam.k = 0;
    await tween(1350, (t) => { cam.u = 1 - inout(t); }, run);
  } else {
    stg(run, 'd-rise');
    await tween(1080, (t) => { cam.zoom = 1 + (ZOOM - 1) * inout(t); cam.k = 1 - smooth(0, .55, t); }, run);
  }
  if (cur !== run) return fromDesk ? 'pile' : mounted;
  cam.zoom = ZOOM; cam.k = 0; cam.u = 0;
  stg(run, 'd-put');
  const rest = COVER + CARRY + 60 + (fromShelf ? 560 - 1350 : 190 - 1080);
  await tween(lay ? rest : rest * .7, (t) => { if (lay) cam.p = smooth(0, .6, t); }, run);
  if (lay) await away.done;
  if (cur !== run) { cam.u = fromCase ? 1 : cam.u; cam.p = 0; return fromDesk ? 'pile' : fromCase ? 'shelf' : mounted; }
  if (lay) await putBy(plan, run, fromCase);
  else if (fromCase) {
    away.end();
    stg(run, 'p-up'); sh.show(nx, true);               // (the camera down: unseen)
    await tween(1550, (t) => { cam.u = inout(clamp01(t / .95)); }, run);
    cam.u = 1;
  }
  if (cur === run) cur = null;
  return fromDesk ? 'pile' : fromCase ? 'shelf' : true;
}
async function openDeck(from) {
  const id = S.book.id, it = shelf?.byId.get(id), fromCase = from === 'shelf';
  // (nothing to bring: the reader's slide faded in over the study, as it was)
  if (!deckOk() || !mounted || !shelf?.grp.parent || !it || it.type !== 'book') { await closeShelfNow(true); await done(); return; }
  const r = reachedFor(it);
  const run = r ? r.run : (cur = { skip: false, shelf: fromCase });
  // (put back where it came from: another thing asked for meanwhile)
  const back = () => { sheetsDrop(); shelf?.unhold(it); if (fromCase) shelf?.drawOut(it, 0, 0); else shelf?.slide(it, 0, 0); };
  await (r ? r.done : fromCase ? drawFromCase(it, run) : drawFromPile(it, run));
  const loaded = await floating(Promise.all([slideLoaded(), going?.covered]).then(([l]) => l), run, (h) => shelf?.bob(it, h));   // (the sheets of another deck there before: under its volume first)
  if (cur !== run) { back(); return; }
  const g = deckGeom(), made = loaded && g ? sheetsMade() : null;
  // (its slide's picture not come yet: the old way, the reader's slide faded in over the study)
  if (!made) { shelf.hide(id); cur = null; await closeShelfNow(true); await done(); return; }
  eyeOver(g);
  made.root.visible = false;                            // (under the volume from the moment it lies there; the pictures on the card before)
  for (const m of made.mats) toCard(m.uniforms.map.value);
  made.spread(0);                                       // (the read ones and the unread, which reach out beyond the top one, under it)
  const to = deckLid(it, g), fly = deckFlight(it, to, fromCase), off = new THREE.Vector3();
  const lid = (e) => shelf.hold(it, shelf.matrixOf(it, off.set(to.c.x, to.c.y - DECK_OFF * shelf.S * e, to.c.z + 28 * shelf.S * smooth(0, .4, e)), to.q, to.s), 0);
  const p0 = cam.p, u0 = cam.u, land = fromCase ? .6 : .5;
  starsPlace(fromCase ? 1500 : 900);                    // (to their places beside the slide, on the way)
  stg(run, fromCase ? 'd-bring' : 'd-lay');
  let seen = -1;
  await tween(fromCase ? 2000 : 1750, (t) => {
    const f = inout(clamp01(t / land));
    fly(f);
    if (seen < 0 && f > .985) { seen = t; made.root.visible = true; }
    const op = t >= 1 ? 1 : seen < 0 ? 0 : clamp01((t - seen) / .06);
    for (const m of made.mats) m.uniforms.opacity.value = op;
    if (f >= 1) lid(inout(clamp01((t - land - .03) / .36)));
    made.spread(inout(clamp01((t - land - .06) / .3)));
    cam.u = u0 * (1 - inout(clamp01(t / .9))); cam.p = p0 * (1 - smooth(0, .45, t));
    const L = clamp01((t - .38) / .62);
    cam.zoom = ZOOM + (1 - ZOOM) * inout(L); cam.k = smooth(.45, 1, L);
  }, run);
  if (cur !== run) { back(); return; }
  cam.u = 0; cam.p = 0; cam.zoom = 1; cam.k = 1;
  shelf.hide(id);                                       // (slid off the desk: not on it, nor in its place on the case, while it is read)
  frame();
  run.shelf = false;
  stg(run, 'handoff');
  await done();
}


// the case looked at, from reading: the book left open on the desk, the camera lifted from it to
// the case; or, where there is no open book to leave (not laid out as one, its pictures not to be
// had), the case faded in over the reader
async function openShelf() {
  if (cur || browsing) return false;
  const run = cur = { skip: false, shelf: true };
  let tweened = false;                                // (the camera's last frame drawn by the tween itself)
  cancelAnimationFrame(lookT); lookT = 0; look.z = 1; look.x = look.y = 0;
  const got = await ensureShelf(true, window.Desk.list()).catch((e) => { console.warn('shelf', e); return null; });
  if (cur !== run) return false;
  if (!got || !renderer()) { cur = null; return false; }
  got.fill(true);                                     // (the cases' books seen from the desk, if not made yet: before the camera moves)
  got.go('desk', true);                               // (up from the book to the window before the desk)
  const g = ok() ? spread() : null, p = g ? S.units[S.ui][0] : 0;
  const pics = g ? await Faces.need(p, 12000, SIDES, undefined, () => cur === run) : null;
  if (cur !== run) return false;
  if (g && fits(g, pics)) {
    holdModel(6);
    eyeOver(g);
    dispose(scene); scene = null;
    const sc = scene = build(g, pics, S.book, p);
    trueInk(sc);                                                     // (with all that is marked on it: pencil, notes, its seal)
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
    tweened = cur === run;
  } else {
    // (a slide deck: no book to lift from, but the desk it lies on is the one the camera rises from: shown as the reader shows
    // it, then lifted; else the case faded in over the reader)
    const deck = deckUp(), at = deck && deckGeom();
    dispose(scene); scene = null;
    if (at) eyeOver(at);
    cam.zoom = deck ? 1 : ZOOM; cam.k = deck ? 1 : 0; cam.u = deck ? 0 : 1; cam.p = 0;
    await makeTable();
    attachShelf(); present(deck && sheetsMade() ? S.book.id : null);  // (the deck's own place among the books empty: it is on the desk)
    document.body.classList.add('shelf-going');
    if (!(await mount(run, deck ? 200 : 420, true))) { sheetsDrop(); detachShelf(); cur = null; document.body.classList.remove('shelf-going'); return false; }
    hide(true);
    if (deck && cur === run) {
      stg(run, 's-up');
      await tween(1750, (t) => {
        const r = inout(clamp01(t / .55));
        cam.zoom = 1 + (ZOOM - 1) * r; cam.k = 1 - smooth(0, .3, t); cam.u = inout(clamp01((t - .2) / .8));
      }, run);
      tweened = cur === run;
    }
  }
  // (the tween's last frame was this view already: drawn twice more at its end, with startBrowsing's, it was the stop's 70 ms hitch)
  cam.zoom = ZOOM; cam.k = 0; cam.u = 1; if (!tweened) frame();
  if (cur !== run) return false;
  cur = null;
  startBrowsing(tweened);
  return true;
}
// from the case back to reading: down to the open book on the desk and onto it, handed over to the
// reader (or faded off, where there was none)
async function leaveShelf() {
  if (!browsing) return;
  stopBrowsing();
  const run = cur = { skip: false, shelf: true };
  if (scene) {
    const slide = watchRelay ? await relayBook(run) : 0;
    if (cur !== run) return;
    const sc = scene;
    stg(run, 's-back');
    await tween(1900, (t) => {
      cam.u = 1 - inout(clamp01(t / .62));
      const e = inout(clamp01((t - .42) / .58));
      cam.zoom = ZOOM + (1 - ZOOM) * e; cam.k = smooth(.62, 1, t);
      if (slide) setPlace(sc, { dx: slide * (1 - inout(clamp01(t / .6))) });
    }, run);
    // (the tween's last frame was this view: drawn again, and then by shoot, the same picture three times)
    const tweened = cur === run && !slide;
    if (slide) setPlace(sc);
    cam.u = 0; cam.zoom = 1; cam.k = 1; if (!tweened) frame();
    if (cur !== run) return;
    shoot(sc);
    stg(run, 'handoff');
    run.shelf = false;
    await done();
  } else {
    // (a slide deck: the camera down to the desk it lies on first, then the reader's sheet over it; else the case faded off)
    if (deckUp()) {
      sheetsMade();                                      // (anew: the window may have changed, its slide laid out again)
      stg(run, 's-back');
      await tween(1900, (t) => {
        cam.u = 1 - inout(clamp01(t / .62));
        const e = inout(clamp01((t - .42) / .58));
        cam.zoom = ZOOM + (1 - ZOOM) * e; cam.k = smooth(.62, 1, t);
      }, run);
      if (cur !== run) return;
      cam.u = 0; cam.zoom = 1; cam.k = 1;
    }
    hide(false);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await unmount(deckUp() ? 200 : 420);
    detachShelf(); cam.u = 0; cam.zoom = 1; cam.k = 1;
    document.body.classList.remove('shelf-going');
    if (cur === run) cur = null;
  }
}
// the case gone at once (the window changed under it, or a book to be shown that is not a book on
// the table): the reader as it is, the scene faded off it; or (keep) the table left for open()
async function closeShelfNow(keep) {
  if (watchRelay) { watchRelay = false; if (!keep && S.book) setTimeout(() => window.rerender?.(), 250); }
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
function easeLook() {                                  // the pinched enlargement let go again
  const s = { ...look }, t0 = performance.now();
  cancelAnimationFrame(lookT);
  const step = (now) => {
    const t = Math.min(1, (now - t0) / 340), e = t * t * t * (10 + t * (6 * t - 15));
    look.z = Math.pow(s.z, 1 - e); look.x = s.x * (1 - e); look.y = s.y * (1 - e);
    keepLook(); wake();
    lookT = t < 1 ? requestAnimationFrame(step) : 0;
  };
  lookT = requestAnimationFrame(step);
}
// the camera taken close to a folder's shelves; the same again, 'wall' or null: back off to the whole
// wall (ISSUE-10)
function focusShelfZone(id) {
  if (!shelf || !browsing) return;
  if (look.z > 1.01) easeLook();
  shelf.lean(0, 0);
  if (shelf.focusOn(shelf.focused() === id ? null : id)) { hudWhere(); wake(); ambient(); }
}
function closer() {                                    // (its picture's own enlargement, as far as the camera is up)
  if (look.z <= 1 || cam.u <= 0) return;
  const u = cam.u, z = 1 + (look.z - 1) * u;
  R.cam.projectionMatrix.premultiply(_look.set(z, 0, 0, z - 1 + 2 * look.x * u / innerWidth, 0, z, 0, 1 - z - 2 * look.y * u / innerHeight, 0, 0, 1, 0, 0, 0, 0, 1));
  R.cam.projectionMatrixInverse.copy(R.cam.projectionMatrix).invert();
}
function startBrowsing(drawn = false) {
  browsing = true;
  probeEv('browse');
  document.body.classList.add('shelf');
  hud(true);
  R.c.classList.add('shelf');
  let deskDrag = null, skipClick = false;
  const deskMmAt = (cx, cy) => {
    if (!shelf?.grp.parent) return null;
    const [o, d] = ray(cx, cy);
    if (d.z >= -1e-6) return null;
    const t = (shelf.tableZ - o.z) / d.z;
    if (t <= 0) return null;
    const p = o.clone().addScaledVector(d, t);
    return [(p.x - innerWidth / 2) / shelf.S, (p.y + innerHeight / 2) / shelf.S];
  };
  R.c.onpointerdown = (e) => {
    if (e.button !== 0 || !shelf || shelf.view() !== 'desk' || !shelf.settled()) return;
    const [o, d] = ray(e.clientX, e.clientY);
    const onWatch = watch?.hit(o, d);
    const star = onWatch ? null : shelf.crystals.hit(o, d);
    const w = onWatch ? { id: 'watch', rec: { X: 0, Y: 0 } } : star !== null ? { id: 'star', i: star, rec: shelf.crystals.where()[star] } : shelf.whereAt(o, d);
    if (!onWatch && star === null && (w?.at !== 'deskThing' || !w.id)) return;
    const pt = deskMmAt(e.clientX, e.clientY);
    if (!pt) return;
    deskDrag = { id: w.id, i: w.i, sx: e.clientX, sy: e.clientY, dx: w.rec.X - pt[0], dy: w.rec.Y - pt[1], moved: false };
    R.c.setPointerCapture?.(e.pointerId);
  };
  R.c.onpointerup = (e) => {
    if (!deskDrag) return;
    const wasMoved = deskDrag.moved, id = deskDrag.id, i = deskDrag.i;
    deskDrag = null;
    if (wasMoved) {
      if (id === 'watch') watch.drop();
      else if (id === 'star') { const at = shelf.crystals.where()[i]; shelf.crystals.moveTo(i, at.X, at.Y); starKept(i, at.X, at.Y); watchRelay = true; wake(); }
      else shelf.saveDeskThings?.();
      skipClick = true;
      setTimeout(() => { skipClick = false; }, 60);
    }
  };
  R.c.onclick = (e) => {
    e.stopPropagation(); if (skipClick || window.closeCatalog?.()) return;
    const it = itemAt(e.clientX, e.clientY);
    if (it) { point(it); take(it); return; }
    roomAt(e.clientX, e.clientY)?.go();
  };
  // (two fingers' press, or the right button: a book moved between its case and the desk)
  R.c.oncontextmenu = (e) => { e.preventDefault(); const it = itemAt(e.clientX, e.clientY); if (it) { point(it); shift(it); } };
  R.c.onpointermove = (e) => {
    if (deskDrag && shelf) {
      if (!deskDrag.moved && Math.hypot(e.clientX - deskDrag.sx, e.clientY - deskDrag.sy) > 6) deskDrag.moved = true;
      if (deskDrag.moved) {
        const pt = deskMmAt(e.clientX, e.clientY);
        // (the watch's place is told in the reader's px: the point of the table under the pointer)
        if (pt && deskDrag.id === 'watch') { watch.carry(innerWidth / 2 + pt[0] * shelf.S, innerHeight / 2 - pt[1] * shelf.S); frame(); wake(); }
        else if (pt && deskDrag.id === 'star') {
          const o = shelf.crystals.where()[1 - deskDrag.i];
          shelf.crystals.moveTo(deskDrag.i, ...starPlace(deskDrag.i, [pt[0] + deskDrag.dx, pt[1] + deskDrag.dy], [o.X, o.Y]), false); frame(); wake();
        }
        else if (pt) { shelf.moveDeskThing?.(deskDrag.id, pt[0] + deskDrag.dx, pt[1] + deskDrag.dy, watch?.keep() || []); frame(); wake(); }
        return;
      }
    }
    // (the head after the pointer; held still while the picture is looked at closer, or motion reduced)
    if (shelf && e.pointerType !== 'touch') {
      gaze = [e.clientX, e.clientY];
      if (look.z > 1 || reduce()) shelf.lean(0, 0); else shelf.lean(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1);
      if (follows() || look.z > 1) { gazeAt = performance.now(); wake(); }
    }
    const it = itemAt(e.clientX, e.clientY);
    point(it);
    const there = it ? null : roomAt(e.clientX, e.clientY);
    if (there) R.c.classList.add('over');
    R.c.title = there?.tip || '';
  };
  // (gone out of the window altogether: sat back)
  R.c.onpointerleave = (e) => { if (!e.relatedTarget) shelf?.lean(0, 0); gaze = null; gazeAt = performance.now(); wake(); point(null); };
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
  for (const it of shelf.holds) { it.load?.(); it.prepare?.(); }   // (what they say asked for, their pages made ready between frames)
  clearInterval(poll); poll = setInterval(refreshShelf, 10000);
  if (!drawn) frame();
  wake(); ambient();
}
function stopBrowsing(keep) {
  browsing = false; clearInterval(poll); clearTimeout(ambT);
  worldMap?.hide?.();
  for (const it of shelf?.holds || []) it.close();       // (what was taken up put back as one goes)
  shelf?.lean(0, 0);                                   // (sat back as the camera leaves)
  shelf?.lens?.(true);
  gaze = null;
  window.closeCatalog?.();
  document.body.classList.remove('shelf');
  hud(false);
  if (R) {
    R.c.classList.remove('shelf', 'over'); R.c.title = '';
    R.c.onpointerdown = R.c.onpointerup = R.c.onpointermove = R.c.onpointerleave = R.c.onwheel = R.c.oncontextmenu = null;
    R.c.onclick = (e) => { e.stopPropagation(); if (cur) cur.skip = true; };
  }
  if (!keep) shelf?.hover(null);
}
function wake() { if (!raf) raf = requestAnimationFrame(tick); }
// what moves on the desk drawn till it comes to rest, whoever moved it (the shelf asks: setDesk with animate): in the study its own loop (wake);
// with the desk only behind the reader, a loop of its own here (a tween under way, or the reader's, draws it as it is)
let deskStepRaf = 0;
function wakeDesk() {
  if (browsing) { wake(); return; }
  if (deskStepRaf || cur || mounted || !deskUp) return;
  const go = (now) => {
    deskStepRaf = 0;
    if (!shelf?.grp.parent || cur || mounted || !deskUp) return;
    const busy = shelf.step(now);
    deskFrame();
    if (busy) deskStepRaf = requestAnimationFrame(go);
  };
  deskStepRaf = requestAnimationFrame(go);
}
// while the study is looked at, what moves in it of itself drawn now and then: the clouds in the
// window, the fire, the clock; as often as it shows (not when the page is hidden, nor with motion
// reduced)
let ambT = 0;
function ambient() {
  clearTimeout(ambT);
  if (!browsing || document.hidden || reduce() || !shelf?.grp.parent) return;
  const v = shelf.view(), ph = phase(performance.now());
  const every = v === 'hearth' ? (ph < .75 ? 55 : 220) : v === 'desk' || v === 'room' || v === 'balcony' || v === 'glass' || v === 'globe' ? (ph < .68 ? 50 : 90) : 1000;   // (candles lit: their flames)
  ambT = setTimeout(() => { if (browsing && !raf && !cur) { idling = true; try { frame(); } finally { idling = false; } } ambient(); }, every);
}
document.addEventListener('visibilitychange', () => { if (browsing && !document.hidden) { wake(); ambient(); } });
// the places one looks to, left to right: the fire, the window across the desk, the cases
// (-1: stood back, the whole room)
const placeNow = () => ({ glass: -3, balcony: -2, room: -1, hearth: 0, desk: 1, notes: 1, held: 1, globe: 1 })[shelf.view()] ?? 2 + shelf.bay();
// what a thing taken up on the desk (held.js) needs of the study
const holdHost = {
  wake: () => { wake(); ambient(); }, el: () => R?.c, browsing: () => browsing, upload: (t) => R?.gl.initTexture(t), leave: () => lowered(leaveShelf),
  day: () => along(phase(performance.now()), 0, .35, 1),   // (1 by day, 0 by night)
  ray: (x, y) => ray(x, y),
  // (where the open book lies on the desk and how high it comes, mm: the diary is laid over it)
  bookBox: () => {
    if (!scene?.root.visible) return null;
    const b = new THREE.Box3(), S_ = worldMm();
    for (const side of [scene.left, scene.right]) { side.grp.updateMatrixWorld(true); b.expandByObject(side.grp); }
    if (b.isEmpty()) return null;
    return { x0: (b.min.x - innerWidth / 2) / S_, x1: (b.max.x - innerWidth / 2) / S_, y0: (b.min.y + innerHeight / 2) / S_, y1: (b.max.y + innerHeight / 2) / S_, z: (b.max.z - TABLE_Z) / S_ };
  },
  // (a book opened at a page of it; the one open gone back to first)
  openAt: async (id, page, sid = null) => { if (id === S.book?.id) await leaveShelf(); window.go?.(id, page, sid); },
};
// the study's eye leant over the desk to its notes (notepaper.js; s: the window's px to a mm of a
// sheet), or back up (on false); what it sees of the desk; and where the pile of note sheets lies
function notesView(on, s) {
  if (!browsing || !shelf?.grp.parent) return false;
  const moved = on ? shelf.notesScale(s) : false;
  if (shelf.go(on ? 'notes' : 'desk')) { point(null); if (look.z > 1.01) easeLook(); hudWhere(); }
  else if (!moved) return true;
  wake(); ambient();
  return true;
}
function notesDesk() {
  if (!browsing || !shelf?.grp.parent) return null;
  const cam_ = shelf.camera(), pile = shelf.deskThings.get('notes');
  return { view: shelf.view(), y: shelf.NOTES_Y, pile: pile && { X: pile.X, Y: pile.Y, yaw: pile.yaw }, seen: (X, Y, Z) => shelf.seen(X, Y, Z, cam_) };
}
const placeName = (i) => (i === -3 ? '望远镜' : i === -2 ? '阳台' : i < 0 ? '书房全景' : i === 0 ? '世界地图' : i === 1 ? '书桌' : shelf.bays > 1 ? `书架 ${roman(i - 1)}` : '书架');
function turnTo(i) {
  if (!browsing || !shelf) return;
  if (shelf.view() === 'glass' && i !== -2) { if (i !== -3) lowered(() => turnTo(i)); return; }   // (put down first)
  if (i > -1 || i < -3) i = Math.max(worldMap ? 0 : 1, Math.min(1 + shelf.bays, i));
  point(null);
  if (look.z > 1.01) easeLook();
  if (i !== 0) worldMap?.hide?.();
  let moved;
  if (i < 2) moved = shelf.go(i === -3 ? 'glass' : i === -2 ? 'balcony' : i < 0 ? 'room' : i ? 'desk' : 'hearth');
  else { moved = shelf.slideTo(i - 2); moved = shelf.go('case') || moved; }
  if (moved) { hudWhere(); wake(); ambient(); }
}
// the field glass on the balcony put down, then what one was about to do
function lowered(then) {
  if (shelf?.view() !== 'glass' && !shelf?.lifted?.()) { then(); return; }
  const was = shelf;
  if (shelf.view() === 'glass') turnTo(-2);
  const wait = () => { if (!browsing || shelf !== was && !shelf) return; if (shelf.lifted?.()) { wake(); setTimeout(wait, 40); } else then(); };
  setTimeout(wait, 40);
}
// what one sees past its cups: black but for the round of its field, closing as it comes to the eyes, opening on the palace
function cups() {
  const el = hudEl?.querySelector('.sh-cups'); if (!el) return;
  const g = shelf?.lifted?.() || 0, field = .47 * Math.min(innerWidth, innerHeight), all = Math.hypot(innerWidth, innerHeight) * .5 + 60;
  const r = g < .22 ? -1 : g < .5 ? all * (1 - inout(clamp01((g - .22) / .24))) : field * inout(clamp01((g - .53) / .42)), key = r < 0 ? '' : r.toFixed(1);
  if (el.dataset.r === key) return;
  el.dataset.r = key; el.hidden = r < 0; el.style.setProperty('--r', `${key || 0}px`);
  hudEl.classList.toggle('glass', g >= .22);
}
// (what is next that way: left of the desk the map where there is one, then a step back)
const beside = (d) => { if (placeNow() <= -2) return 1; const i = placeNow() + d; return i === 0 && !worldMap ? d < 0 ? -1 : 1 : i < -1 || i > 1 + shelf.bays ? null : i; };
const turn = (d) => { const i = shelf ? beside(d) : null; if (i !== null) turnTo(i); };
// the book lying open on the desk under a point of the window (its case's outline, at its pages)
function openAt(x, y) {
  if (!scene?.cs || !scene.root.visible) return false;
  const [a, d] = ray(x, y), inv = scene.root.matrixWorld.clone().invert();
  const p = a.clone().applyMatrix4(inv), q = a.clone().add(d).applyMatrix4(inv), r = q.sub(p);
  if (r.z > -1e-6) return false;
  p.addScaledVector(r, -p.z / r.z);
  return p.x >= -scene.box.XL && p.x <= scene.box.XR && -p.y >= scene.cs.Y0 && -p.y <= scene.box.Y1;
}
// where on the window it lies (tests, tools/bookcheck)
const openSpot = () => (scene?.cs ? scr(new THREE.Vector3(scene.cs.XO * .45, -(scene.cs.Y0 + scene.cs.Y1) / 2, 0).applyMatrix4(scene.root.matrixWorld)) : null);
// what a click on the room itself does there (not on a book of the shelves or the desk): back to the
// book lying open, the cases come to, the fire turned to, the hour out of the window changed
function roomAt(x, y) {
  if (!shelf?.grp.parent) return null;
  if (openAt(x, y)) return { go: leaveShelf, tip: '回到阅读（Esc）' };
  const [a, d] = ray(x, y), v = shelf.view();
  if (v === 'glass') return { go: () => turnTo(-2), tip: '放下望远镜（Esc）' };
  if (v === 'balcony') return shelf.lensHit(a, d) ? { go: () => turnTo(-3), tip: '望远镜（点一下，拿起来看）' } : { go: () => turnTo(1), tip: '回到书桌（Esc）' };
  if (v === 'case') {
    const pl = shelf.pickPlaque?.(a, d);
    if (pl) return { go: () => { focusShelfZone(`col:${pl.bay}:${pl.col}`); }, tip: `${pl.name}（点一下走近，再点一下退回）` };
    const k = shelf.pickBay(a, d);
    return k === null ? null : { go: () => turnTo(2 + k), tip: placeName(2 + k) };
  }
  if (v === 'desk' && watch?.hit(a, d)) return { go: () => { flipDeskWatch(); }, tip: '朗格怀表（点一下翻过来看机芯 · 按住可挪动）' };
  if (v === 'desk' && lampHit(a, d)) return { go: () => { window.Lamp.set({ on: !window.Lamp.get().on }); wake(); }, tip: window.Lamp.get().on ? '台灯（点一下关灯）' : '台灯（点一下开灯）' };
  const w = shelf.whereAt(a, d);
  if (v === 'desk') {
    if (w?.at === 'crystal') return { go: () => { shelf.crystals.spin(w.i); wake(); }, tip: '水晶星（点一下，让它转起来）' };
    if (w?.at === 'deskThing') {
      if (w.id === 'notes') return { go: () => window.NotePaper?.spread?.(''), tip: w.rec.tip };
      if (w.id === 'parrot') return { go: () => {}, tip: w.rec.tip };
      const held_ = shelf.holds.find((it) => it.id === w.id);
      if (held_) return { go: () => { held_.open(); wake(); }, tip: held_.tip?.() || w.rec.tip };
      if (w.id === 'lens') return { go: () => window.Magnifier?.toggle?.(), tip: w.rec.tip };
      return { go: () => {}, tip: w.rec.tip };
    }
    if (w?.at === 'case') return { go: () => turnTo(2 + w.bay), tip: placeName(2 + w.bay) };
    if (w?.at === 'gramophone') return { go: () => { window.Phonograph?.key(); wake(); }, tip: shelf.chamber.gramophone.tip() };
    if (w?.at === 'globe') { const it = shelf.holds.find((o) => o.id === 'globe'); return { go: () => { it.open(); wake(); }, tip: it.tip() }; }
    if (w?.at === 'hearth') return { go: () => turnTo(0), tip: '世界地图' };
    if (w?.at === 'window') return { go: () => turnTo(-2), tip: '到阳台上去' };
  } else if (v === 'room') { if (w?.at === 'case') return { go: () => turnTo(2 + w.bay), tip: placeName(2 + w.bay) }; return { go: () => turnTo(1), tip: '书桌' }; }
  else if (w?.at === 'window') return { go: () => turnTo(1), tip: '书桌' };
  return null;
}
// (its own meshes asked, its light's glow in the air not)
const _lampBox = new THREE.Box3();
function lampHit(a, d) {
  const l = R?.lamp; if (!l || !window.Lamp) return false;
  if (l.box !== l.key) { l.box = l.key; l.bounds = new THREE.Box3(); l.grp.updateMatrixWorld(true); l.solid = l.grp.children.filter((m) => m !== l.glow && m.isMesh && !m.material.transparent); for (const m of l.solid) l.bounds.union(_lampBox.setFromObject(m)); }
  _rc.set(a, _ra.copy(d).normalize()); _rc.near = 0; _rc.far = Infinity;
  return !!_rc.ray.intersectBox(l.bounds, _rb) && _rc.intersectObjects(l.solid, true).length > 0;
}
const SKY_NAMES = { auto: '随时', day: '昼', dusk: '暮', night: '夜' };
function sky(m) {
  setSkyMode(m);
  for (const b of hudEl?.querySelectorAll('.sh-sky button[data-sky]') || []) b.classList.toggle('on', b.dataset.sky === skyMode());
  wake(); ambient();
}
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
  cups(); frame(); tip();
  if (worldMap) {
    const wantMap = shelf.view() === 'hearth' && shelf.settled() && cam.u > 0.98;
    if (wantMap && !worldMap.isOpen()) { worldMap.show(pendingMapQuery); pendingMapQuery = null; }
    else if (!wantMap && worldMap.isOpen()) worldMap.hide();
  }
  // (their view of the room taken a way a frame; the eye still coming to what it looks at)
  if (moving || shelf.crystals.busy() || watch?.turning() || (dofOn && now - gazeAt < 700) || post?.converging()) wake();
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
  const was = shelf.hovered;
  shelf.hover(it);
  // (looked at a moment: its pages' pictures asked for, in case it is taken)
  clearTimeout(preT);
  if (it && !it.gone && it.e.id && it.e.done > 0) preT = setTimeout(() => window.prefetchBook?.(it.e.id), 300);
  R.c.classList.toggle('over', !!it && (it.gone || !!(it.e.id && it.e.done > 0)));
  if (shelf.hovered !== was) wake();
  tip();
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
    if (!shelf.nearly()) { wake(); setTimeout(come, 60); return; }        // (the last inches of the way while it is pointed out)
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
// the globe gone up to, from the desk or straight from the page (G)
async function globeUp() {
  if (!browsing && !(await openShelf())) return;
  if (shelf.view() !== 'desk') turnTo(1);
  shelf.holds.find((it) => it.id === 'globe')?.open(); wake();
}
function shelfKey(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  if (!browsing) {
    if (!cur?.shelf) return false;
    if (e.key === 'Escape' || e.key === 'Enter' || e.key.startsWith('Arrow') || e.key === ' ') { cur.skip = true; return true; }
    return !/^[fF]$/.test(e.key);                     // (nothing else while the camera moves)
  }
  const k = e.key;
  if (window.NotePaper?.isSpreadOpen?.()) { if (k === 'Escape') window.NotePaper.closeSpread(); return true; }
  if (k === 'Escape' && window.closeCatalog?.()) return true;
  if ((k === 'Escape' || k === '0') && look.z > 1) { easeLook(); return true; }
  if ((k === 'Escape' || k === '0') && shelf.view() === 'case' && shelf.focused()) { focusShelfZone(null); return true; }
  if (shelf.view() === 'glass') { if (/^(Escape|Enter| |s|S)$/.test(k)) { turnTo(-2); return true; } }
  else if (shelf.view() === 'balcony') { if (k === 'Escape') { turnTo(1); return true; } if (k === 'Enter' || k === ' ') { turnTo(-3); return true; } }
  if (/^[gG]$/.test(k)) { globeUp(); return true; }
  if (k === 'c' || k === 'C' || k === '/') window.openCatalog?.();
  else if (k === 'Escape' || k === 's' || k === 'S') lowered(leaveShelf);
  else if (k === 'PageDown' || k === 'PageUp') turn(k === 'PageDown' ? 1 : -1);
  else if (k.startsWith('Arrow')) {
    // (along the books; past the last, or with none there, to the next place that way)
    const sideways = k === 'ArrowLeft' || k === 'ArrowRight', own = S.book && shelf.byId.get(S.book.id);
    const from = shelf.hovered || (shelf.view() === 'case' && own && !own.desk && own.bay === shelf.bay() ? own : null);
    const it = ['hearth', 'balcony', 'glass'].includes(shelf.view()) ? null : shelf.neighbour(from, k);
    if (!it) { if (sideways) turn(k === 'ArrowRight' ? 1 : -1); }
    else { point(it); if (shelf.show(it)) { hudWhere(); wake(); ambient(); } }
  } else if (k === 'Enter' || k === ' ') take(shelf.hovered);
  else if (/^[pP]$/.test(k) || k === 'Delete' || k === 'Backspace') shift(shelf.hovered);
  else if (k === 'm' || k === 'M') { window.Magnifier?.toggle?.(); return true; }
  else if (/^[fFlL]$/.test(k)) return false;                // (the window's own, and the gramophone: app.js)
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
document.addEventListener('shelveschange', () => { shelfMade = ''; if (browsing) refreshShelf(); });
// (something in the scene has changed, a picture come: drawn at the next frame, however many came, and not at all where the study's own loop draws it anyway.
// Drawn at once for each, the ten pictures of the furniture were ten frames in the middle of a flight)
let againT = 0;
function sceneAgain() {
  if (againT || !mounted || !R) return;
  againT = requestAnimationFrame(() => { againT = 0; if (mounted && R && !raf) frame(); });
}
document.addEventListener('noteschange', () => { shelf?.deskThings?.get('notes')?.refresh?.(); sceneAgain(); });
document.addEventListener('parrotchange', sceneAgain);
document.addEventListener('watchchange', sceneAgain);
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
      if (g && fits(g, pics)) { eyeOver(g); const sc = sceneFor(g, pics, p); setPlace(sc); setPhi(sc, 0, light()); markMove(sc, 1); shelf.hide(S.book.id); }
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
    hudEl.innerHTML = '<div class="sh-cups" hidden></div><div class="sh-head"><span class="sh-title">书房</span><span class="sh-count"></span></div>'
      + '<div class="sh-top"><div class="sh-desk"><span>书立</span><span class="sh-seg" role="group">'
      + window.Desk.SIZES.map((v) => `<button data-v="${v}" title="${v ? `最近读过的书在书立上最多留 ${v} 本，最早放上的先回书架` : '读完的书直接放回书架'}">${v || '不留'}</button>`).join('')
      + '</span><span class="sh-seg" role="group"><button class="sh-clear" title="书立上的书一齐放回书架">清空</button></span></div><button class="sh-reset-desk" title="把桌上摆件一键恢复右手默认摆放位置">桌面复位</button><button class="sh-cat" title="书目：按书名找书，看翻译进度（C）">书目 <kbd>C</kbd></button><button class="sh-back" title="回到书桌上翻开的书（Esc）">回到阅读 <kbd>Esc</kbd></button></div>'
      + '<div class="sh-tip" hidden><div class="sh-name"></div><div class="sh-orig"></div><div class="sh-sub"></div></div>'
      + '<button class="sh-turn left" data-d="-1"><i>‹</i><span></span></button><button class="sh-turn right" data-d="1"><span></span><i>›</i></button>'
      + '<div class="sh-cats" role="group" aria-label="书架分类" hidden></div>'
      + '<div class="sh-places" role="group" aria-label="看向"></div>'
      + '<div class="sh-sky" title="窗外的时辰：按现在的钟点，或停在白天、黄昏、夜里"><span>窗外</span><span class="sh-seg" role="group">'
      + Object.entries(SKY_NAMES).map(([m, n]) => `<button data-sky="${m}"${m === skyMode() ? ' class="on"' : ''}>${n}</button>`).join('')
      + '</span><span class="sh-seg" role="group"><button class="sh-dof" title="景深：看着的地方清楚，远近之处柔和（跟着指针）">景深</button></span></div>'
      + '<div class="sh-hint">点书取阅 · 右键或 <kbd>P</kbd> 在书架与书桌间挪动 · <kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd><kbd>Enter</kbd> · 左右滑动转身 · 双指缩放细看</div>';
    document.body.append(hudEl);
    hudEl.querySelector('.sh-back').onclick = () => lowered(leaveShelf);
    hudEl.querySelector('.sh-reset-desk').onclick = (e) => {
      e.currentTarget.blur(); shelf?.resetDeskThings?.(); watch?.reset();
      try { localStorage.removeItem('studyStars'); } catch { /* private window */ }
      if (S.deskRef) { S.desk = window.deskPlanFor(S.deskRef); starsPlace(650); watchRelay = true; }   // (the stars too)
      frame(); wake();
    };
    hudEl.querySelector('.sh-cat').onclick = (e) => { e.currentTarget.blur(); if (!window.closeCatalog?.()) window.openCatalog?.(); };
    hudEl.querySelector('.sh-clear').onclick = (e) => { e.currentTarget.blur(); window.Desk.clear(); arrange(); };
    for (const btn of hudEl.querySelectorAll('.sh-desk button[data-v]')) btn.onclick = (e) => { e.currentTarget.blur(); window.Desk.setMax(+btn.dataset.v); arrange(); };
    for (const btn of hudEl.querySelectorAll('.sh-sky button[data-sky]')) btn.onclick = (e) => { e.currentTarget.blur(); sky(btn.dataset.sky); };
    const dofBtn = hudEl.querySelector('.sh-dof');
    dofBtn.classList.toggle('on', dofOn);
    dofBtn.setAttribute('aria-pressed', dofOn);
    dofBtn.onclick = () => {
      dofBtn.blur();
      dofOn = !dofOn;
      try { localStorage.setItem('studyDof', dofOn ? '1' : '0'); } catch { /* private window */ }
      dofBtn.classList.toggle('on', dofOn);
      dofBtn.setAttribute('aria-pressed', dofOn);
      frame(); wake();
    };
    for (const btn of hudEl.querySelectorAll('.sh-turn')) btn.onclick = (e) => { e.currentTarget.blur(); turn(+btn.dataset.d); };
    hudEl.querySelector('.sh-cats').onclick = (e) => {
      const btn = e.target.closest('button[data-zone]');
      if (!btn || !shelf) return;
      btn.blur();
      focusShelfZone(btn.dataset.zone);
    };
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
  el.innerHTML = tab(-1, '全景', '退后几步，看整间书房') + (worldMap ? tab(0, '世界地图') : '') + tab(1, '书桌') + tab(-2, '阳台', '推开落地窗，到阳台上坐一会儿：指针往两边看四周，往下探身看花园') + (at <= -2 ? tab(-3, '望远镜', '拿起桌上的双筒望远镜看美泉宫（Enter；再按一下或 Esc 放下）') : '') + cases;
  const catEl = hudEl.querySelector('.sh-cats');
  if (catEl) {
    const zones = shelf.focusZones?.() || [];
    const showCats = shelf.view() === 'case' && zones.length > 0;
    catEl.hidden = !showCats;
    if (showCats) {
      const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      const chip = (id, title, inner) => `<button data-zone="${esc(id)}"${(shelf.focused() || 'wall') === id ? ' class="on"' : ''} title="${esc(title)}">${inner}</button>`;
      catEl.innerHTML = chip('wall', '看整面书架（Esc）', '<span>全景</span>')
        + zones.map((z) => chip(z.id, `走近「${z.name}」（再点一下或按 Esc 回到全景）`, `<i style="background:${z.color}"></i><span>${esc(z.name)}</span><em>${z.count}</em>`)).join('');
      // (the row of folders is longer than the window: brought along to the folder gone up to, or to the first that begins in the case before you)
      const k = shelf.bay(), to = `${shelf.focused() || ''}|${k}`;
      if (catEl.dataset.to !== to) {
        const shown = !!catEl.dataset.to, i = zones.findIndex((z) => (shelf.focused() ? z.id === shelf.focused() : z.bay === k));
        const btn = i < 0 || (!shelf.focused() && k === 0) ? catEl.firstElementChild : catEl.children[i + 1];
        const x = btn.offsetLeft - (btn === catEl.firstElementChild ? 1e4 : shelf.focused() ? (catEl.clientWidth - btn.offsetWidth) / 2 : catEl.firstElementChild.offsetWidth + 18);
        catEl.dataset.to = to;
        catEl.scrollTo({ left: Math.max(0, x), behavior: shown ? 'smooth' : 'instant' });
      }
    } else delete catEl.dataset.to;
  }
  for (const btn of hudEl.querySelectorAll('.sh-turn')) {
    const i = beside(+btn.dataset.d);
    btn.hidden = i === null;
    if (!btn.hidden) { btn.querySelector('span').textContent = placeName(i); btn.title = `转向${placeName(i)}（PageUp / PageDown，或左右滑动）`; }
  }
}
function deskControl() {
  for (const btn of hudEl?.querySelectorAll('.sh-desk button[data-v]') || []) btn.classList.toggle('on', +btn.dataset.v === window.Desk.max());
}
function about(it) {
  const e = it.e;
  if (it.gone) return '正翻开着 · 点击回到阅读';
  if (e.state === 'skipped' && !e.done) return e.native ? '无法整理成书' : '无法翻译';
  if (e.state === 'preparing') return '不需要翻译 · 正在整理成书';
  if (!e.done) return `尚未翻译${e.total ? ` · ${e.total} 页` : ''}`;
  const pages = e.state === 'native' ? `${e.total || e.done} 页 · 原版` : e.state === 'done' ? `${e.total || e.done} 页`
    : `${e.state === 'current' ? '正在翻译' : '译到'} ${e.done} / ${e.total || '?'} 页`;
  const read = F.state?.progress?.[e.id], on = read && e.native && !e.deck ? Math.max(1, 2 * read - 2) : read;
  const at = on > 1 ? ` · 读到第 ${on} 页` : '';
  if (it.desk) return `${pages}${at} · 在书立上，点击取阅，右键放回书架`;
  return `${pages}${at} · 点击取阅${window.Desk.max() ? '，右键放到桌上' : ''}`;
}
function tip() {
  const el = hudEl?.querySelector('.sh-tip'), it = shelf?.hovered;
  if (!el) return;
  el.hidden = !(browsing && it && shelf.settled());
  if (el.hidden) return;
  // (its name in Chinese first, as the library has it; as the book itself is titled, below)
  const zh = window.titleZh?.(it.e.title, it.e.key), orig = window.titleOrig?.(it.e.title, it.e.key) ?? nameOf(it.e.title);
  // (written and measured only when what it says changes: measuring it every frame forced a layout)
  const said = `${zh || orig}\n${zh ? orig : ''}\n${about(it)}`;
  if (el.dataset.said !== said) {
    el.dataset.said = said; delete el.dataset.size;
    el.querySelector('.sh-name').textContent = zh || orig;
    el.querySelector('.sh-orig').textContent = zh ? orig : '';
    el.querySelector('.sh-sub').textContent = about(it);
  }
  // (above it; above the whole of its stack, a bundle's or the desk's: the others in it left seen)
  const [top, foot] = shelf.anchor(it).map(scr);
  el.dataset.size ||= `${el.offsetWidth},${el.offsetHeight}`;
  const [w, h] = el.dataset.size.split(',').map(Number);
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
  const off = [sc.mark.grp, sc.shadow, sc.cast, tableMesh, R.lamp?.grp, shelf?.grp, R.vig, watch?.group()].filter((m) => m && m.visible);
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
  const key = [g.W, g.H, title, cs.XL.toFixed(2), cs.XR.toFixed(2), cs.Y1.toFixed(2), Jr.toFixed(1), Jl.toFixed(1), shot ? `${shot.n}|${ss.toFixed(4)}` : 0].join('|');
  if (caseMemo?.key === key) return caseMemo;
  const dpr = devicePixelRatio || 1, XL = cs.XL, w = XL + cs.XR, h = cs.Y1 - cs.Y0;
  const [c, x] = canvas(w, h, dpr);
  const turn = once(`t|${title}|${cs.XO.toFixed(1)}|${h.toFixed(1)}`, () => turnIn(cs.XO, h, title));
  // (each board's inside from its joint out: as the scene maps it, stretched from the spine to Js)
  x.drawImage(turn, XL + Jr, 0, cs.XR - Jr, h);
  x.save(); x.translate(XL - Jl, 0); x.scale(-1, 1); x.drawImage(turn, 0, 0, XL - Jl, h); x.restore();
  if (shot) {
    for (const s_ of [shot.head, shot.foot]) x.drawImage(s_.c, s_.x * ss + XL, s_.y * ss - cs.Y0, s_.w * ss, s_.h * ss);
  } else {
    // (no picture yet: the spine's round, dark down between the boards, and the headbands)
    const rgb = leatherOf(title), at = (k) => `rgb(${rgb.map((v) => Math.round(v * k)).join(',')})`;
    const gr = x.createLinearGradient(XL - Jl, 0, XL + Jr, 0);
    gr.addColorStop(0, at(.55)); gr.addColorStop(.5, at(.3)); gr.addColorStop(1, at(.55));
    x.fillStyle = gr; x.fillRect(XL - Jl, 0, Jl + Jr, -cs.Y0); x.fillRect(XL - Jl, g.H - cs.Y0, Jl + Jr, cs.Y1 - g.H);
    const rr = Math.max(1.2, g.H / 270), [r0, g0, b0] = ribbonHue(title), J = .36 * (th.r + th.l);
    for (const yc of [-cs.Y0 - rr * .15, g.H - cs.Y0 + rr * .15]) {
      for (let xi = -J; xi < J; xi += 1.5) {
        x.fillStyle = Math.round((xi + J) / 1.5) % 2 ? 'rgb(184,166,132)' : `rgb(${r0},${g0},${b0})`;
        x.fillRect(XL + xi, yc - rr, .75, 2 * rr);
      }
    }
  }
  caseMemo = { key, c, x: -XL, y: cs.Y0, w, h };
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
    // end: nearer the spine than the page is, its margin, shaded on down into the gutter, gutterRamp)
    const src = (u) => {
      if (u >= XB) return u;
      const ramp = gutterRamp(u, XB);
      if (u <= xs[0]) return ramp;
      let i = 1;
      while (i < ARCN && xs[i] < u) i++;
      const f = (u - xs[i - 1]) / ((xs[i] - xs[i - 1]) || 1);
      return Math.max(ramp, A.C[i - 1] + (A.C[i] - A.C[i - 1]) * f - A.D);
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
  const title = S.book.title, cs = caseOf(g), m = markOf(g, cs, title), { bw, bl, sh, tl, pv } = m;
  const key = [bw, bl, title, m.aside.x.toFixed(2), m.aside.y.toFixed(2), m.aside.a].join('|');
  if (markMemo?.key === key) return markMemo;
  const dpr = devicePixelRatio || 1, [c, x] = canvas(bw + 2 * sh, bl + 2 * pv, dpr);
  x.drawImage(markShadow(bw, bl, sh, pv), 0, 0, bw + 2 * sh, bl + 2 * pv);
  x.drawImage(once(`m|${title}|${bw.toFixed(1)}|${bl.toFixed(1)}`, () => markTex(bw, bl, title)), sh, pv, bw, bl);
  if (tl) x.drawImage(once(`mt|${bw.toFixed(1)}`, () => markTassel(bw, tl)), sh, pv + bl - bw * MARK_UP, bw, tl);
  markMemo = { key, c, x: m.aside.x, y: m.aside.y, w: bw + 2 * sh, h: bl + 2 * pv, a: m.aside.a };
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
// localStorage.bkTrace = '1' (tools/dev/consistency.mjs, docs/physics.md step 0): every frame drawn, the
// camera as it is and where known points of the scene land on the window by it → window.__bkTrace.
// The rays of the camera's own matrices all meet at one point (a pinhole, or a blend of two projections:
// they do not); that point against the one the crystals trace from (camPos); the book's page corners as
// drawn (flatK: its perspective undone) against as the camera alone would put them and against the
// reader's own pages; the crystals' centres
// localStorage.trueCam = '1', FOR MEASURING ONLY (docs/physics.md §5): the one camera for the whole scene
// (see pinhole): over the book it is orthographic, as the reader's pages are, and it rises by a dolly
// zoom; no part of the scene is drawn square (flatK) while the rest is seen in perspective. Its numbers
// are what the plan's step 1 asks for, but reading in orthography is the look problem 35 rejected (10.11):
// the reader's desk is seen in perspective, so this is not the default
const TRUE_CAM = (() => { try { return localStorage.getItem('trueCam') === '1'; } catch { return false; } })();
const TRACE = (() => { try { return localStorage.getItem('bkTrace') === '1'; } catch { return false; } })();
const traceLog = TRACE ? (window.__bkTrace = []) : null;
const _tr = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
function trace(view) {
  if (!R || traceLog.length > 6000) return;
  const cm = R.cam, W = innerWidth, H = innerHeight, inv = new THREE.Matrix4().copy(cm.matrixWorldInverse).invert();
  const E = LU.camPos.value, unp = (nx, ny, nz) => _tr[2].set(nx, ny, nz).applyMatrix4(cm.projectionMatrixInverse).applyMatrix4(inv).clone();
  // (the distance of the eye from the ray through each of a grid of pixels: 0 for a pinhole whose eye it is)
  let rayErr = 0;
  for (const nx of [-.9, 0, .9]) for (const ny of [-.9, 0, .9]) {
    const a = unp(nx, ny, -1), b = unp(nx, ny, 1), d = b.clone().sub(a).normalize();
    rayErr = Math.max(rayErr, E.clone().sub(a).cross(d).length());
  }
  const r = { t: performance.now(), st: cur?.stage || null, zoom: cam.zoom, k: cam.k, u: cam.u, p: cam.p, flatK: LU.flatK.value, camOrtho: LU.camOrtho.value,
    flatView, D: view.D, vz: view.zoom, e: view.eye.slice(), eyeW: E.toArray(), rayErr, deskUp, mounted, rvm: rvNow().m,
    P: Array.from(cm.projectionMatrix.elements), V: Array.from(cm.matrixWorldInverse.elements), win: [W, H] };
  const to = (v, book) => scr(v, book).map((q) => +q.toFixed(2));
  const sc = scene || (TB && lying?.live && lying.fr.visible ? lying : null);          // (the true book at rest: the lying model, when it is drawn)
  if (sc?.root.visible) {
    sc.root.updateMatrixWorld(true);
    r.book = {};
    for (const [nm, b, sel] of [['R', sc.right, '#trans > .row:not(.turning) .sheet.recto:not(.blank)'], ['L', sc.left, '#pagebox > .row:not(.turning) .sheet.verso:not(.blank)']]) {
      const m = b.top, pa = m.geometry.attributes.position, n = pa.count / 2, w = (i) => new THREE.Vector3().fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld);
      const pts = [w(0), w(1), w(2 * n - 2), w(2 * n - 1)];
      const d = document.querySelector(sel)?.getBoundingClientRect();
      r.book[nm] = { flat: pts.map((v) => to(v, true)), true: pts.map((v) => to(v, false)), z: pts.map((v) => +v.z.toFixed(2)), dom: d ? [d.left, d.top, d.right, d.bottom].map((v) => +v.toFixed(2)) : null };
    }
  }
  const cr = shelf?.crystals;
  if (cr && shelf.grp.parent) r.stars = cr.spots().map((s) => to(shelf.mm(...s.mid), false));
  traceLog.push(r);
}
const _ray = new THREE.Raycaster(), _pv = new THREE.Vector3(), _down = new THREE.Vector3(0, 0, -1);
let probePrev = null;
function scr(v, book = false) {                      // a world point on the window, css px (tests, the case's tip);
  // (book: a point of the book, drawn square over the table's plane as it is: LIT_VS, flatK)
  _pv.copy(v).applyMatrix4(R.cam.matrixWorldInverse);
  if (book && LU.flatK.value) {
    const g = 1 - LU.flatK.value * _pv.z * LU.flatZ.value, e = LU.flatE.value;
    _pv.x = e.x + (_pv.x - e.x) * g; _pv.y = e.y + (_pv.y - e.y) * g;
  }
  _pv.applyMatrix4(R.cam.projectionMatrix);
  return [(_pv.x + 1) / 2 * innerWidth, (1 - _pv.y) / 2 * innerHeight];
}
function probe() {
  if (askDepth || flatView) return;                   // (light-taking frames: drawn square, with the camera of the desk behind the reader, never shown)
  // (the true book at rest is the lying model, not the scene: what the reader sees is that, the pages over it invisible; it is measured as the scene is)
  const sc = scene || (TB && lying?.live && lying.fr.visible ? lying : null), r = { t: Date.now() / 1000, at: +(document.timeline.currentTime ?? performance.now()).toFixed(1), st: cur?.stage || null, zoom: +cam.zoom.toFixed(4), k: +cam.k.toFixed(4) };
  probeLog.push(r);
  const hv = shelf?.items.find((i) => i.way?.hand);   // (a volume carried in the hand: where it is on the window and how deep, to see it is never out of sight on its way)
  if (hv) { const w = hv.g.localToWorld(new THREE.Vector3()); r.held = [...scr(w).map(Math.round), +w.clone().applyMatrix4(R.cam.matrixWorldInverse).z.toFixed(0)]; }
  if (sheets?.root.visible) {                          // (a slide deck's top sheet: its corners on the window against the reader's own slide)
    const top = sheets.root.children[sheets.root.children.length - 1], g = deckGeom(), { width: w, height: h } = top.geometry.parameters;
    top.updateMatrixWorld(true);
    r.deck = [[-w / 2, h / 2], [w / 2, h / 2], [w / 2, -h / 2], [-w / 2, -h / 2]].map(([x, y]) => scr(new THREE.Vector3(x, y, 0).applyMatrix4(top.matrixWorld)).map((v) => +v.toFixed(2)));
    if (g) r.deckDom = [g.X - g.W / 2, g.Y, g.X + g.W / 2, g.Y + g.H].map((v) => +v.toFixed(2));
  }
  if (!sc) { probePrev = null; return; }
  const bk = sc === scene;                           // (the scene's book is drawn square over the table, flatK; the true book is in perspective: not undone)
  if (probePrev && probePrev.sc !== sc) probePrev = null;
  r.phi = +sc.phi.toFixed(4); r.mu = sc.markU;
  sc.root.updateMatrixWorld(true);
  const W_ = (m, i) => new THREE.Vector3().fromBufferAttribute(m.geometry.attributes.position, i).applyMatrix4(m.matrixWorld);
  const bad = [];
  sc.root.traverse((m) => { const a = m.geometry?.attributes?.position?.array; if (a && a.some((v) => !Number.isFinite(v))) bad.push(m.renderOrder); });
  if (bad.length) r.nan = bad;
  // where the book is on the window: its spine, its case's corners
  const L2W = (x, y, z) => new THREE.Vector3(x, -y, z).applyMatrix4(sc.root.matrixWorld);
  r.spine = [scr(L2W(0, 0, 0), bk), scr(L2W(0, sc.H, 0), bk)].map((q) => q.map((v) => +v.toFixed(1)));
  const cs = sc.cs, { XL, XR, Y1 } = sc.box, corners = [[-XL, cs.Y0], [XR, cs.Y0], [XR, Y1], [-XL, Y1]];
  const bb = corners.map(([x, y]) => scr(L2W(x, y, 0), bk));
  r.box = [Math.min(...bb.map((q) => q[0])), Math.min(...bb.map((q) => q[1])), Math.max(...bb.map((q) => q[0])), Math.max(...bb.map((q) => q[1]))].map((v) => +v.toFixed(1));
  // (the camera turned away from it, in the study: part of it behind the eye, or all off the window)
  const behind = corners.some(([x, y]) => {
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
      if (h && h.point.z - v.z > pen) { pen = h.point.z - v.z; at = [h.object.renderOrder, ...scr(v, bk).map(Math.round)]; }
    }
    r.markPen = +pen.toFixed(2); if (at) r.markAt = at; r.markUnder = +under.toFixed(2);
  }
  // the bookmark's shadow the card's own shape (lying still, where its shadow is right under it):
  // points over and round the card, each inside the card or not, against how dark the shadow's
  // picture is where it lands on the shadow, as the texture lays it there
  if (mu === 1 || mu === 0) {
    const k = sc.mark, { bw, bl, sh, tl, pv } = k.m, pic = k.shadowPic, tx = k.shadow.material.map;
    const px = pic.getContext('2d').getImageData(0, 0, pic.width, pic.height).data;
    const path = new Path2D(); markPath(path, bw, bl); path.closePath();
    const ctx = document.createElement('canvas').getContext('2d');
    k.shadow.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(k.shadow.matrixWorld).invert();
    let bad = 0, n = 0;
    for (let i = -2; i <= 14; i++) for (let j = -2; j <= 26; j++) {
      const x = bw * i / 12, y = bl * j / 24;
      if (tl && y > bl * .98) continue;                                         // (the tassel's own shade)
      const inside = ctx.isPointInPath(path, x, y);
      const w = new THREE.Vector3(x - bw / 2, bl / 2 - y, 0).applyMatrix4(card.matrixWorld).applyMatrix4(inv);
      const u = w.x / (bw + 2 * sh) + .5, v = w.y / (bl + 2 * pv) + .5;          // (the plane's uv: v up)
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
      // (and the widest: paper does not stretch, so seen from straight above none is wider than flat.
      // The innermost 3% of the page, blank in every layout here, is left out: it is what gutterRamp
      // draws on down into the binding margin)
      const from = (j) => { const u = m.geometry.attributes.uv.getX(2 * order[j]); return side > 0 ? u : 1 - u; };
      r['wide' + nm] = +Math.max(...ws.filter((v, j) => v != null && tw[j] == null && Math.abs(uv_(j)) > .3 && Math.max(from(j), from(j + 1)) > .03).map((v) => v / med), 0).toFixed(3);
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
    for (let i = 0; i < pa.count; i += step) q.push(scr(W_(m, i), bk));
    now[k] = q;
    const p0 = probePrev?.bk === bk ? probePrev?.[k] : null;       // (not across the scene's square drawing and the true book's perspective)
    if (p0 && p0.length === q.length) jump[k] = +Math.max(...q.map((v, i) => Math.hypot(v[0] - p0[i][0], v[1] - p0[i][1]))).toFixed(2);
  }
  r.jump = r.away ? {} : jump; now.sc = sc; now.bk = bk; probePrev = r.away ? null : now;
  // (handing over: where each page's corners are on the window, against the reader's pages)
  if (r.st === 'handoff' || r.st === 'zoom') {
    for (const [nm, b, sel] of [['R', sc.right, '#trans > .row:not(.turning) .sheet.recto:not(.blank)'], ['L', sc.left, '#pagebox > .row:not(.turning) .sheet.verso:not(.blank)']]) {
      const m = b.top, uv = m.geometry.attributes.uv, pa = m.geometry.attributes.position;
      let lo = null, hi = null;
      for (let i = 0; i < pa.count; i++) { const u = uv.getX(i); if (Math.abs(u) < 1e-3 && !lo) lo = i; if (Math.abs(u - 1) < 1e-3) hi = i; }
      const d = document.querySelector(sel)?.getBoundingClientRect();
      if (lo != null && hi != null && d) r['corn' + nm] = [...scr(W_(m, lo), bk), ...scr(W_(m, hi), bk), d.left, d.top, d.right, d.bottom].map((v) => +v.toFixed(2));
    }
  }
}
const busy = () => !!cur || browsing || waiting;
Sched.guard(busy);                                 // (a book on the move, the shelf browsed: no background work, sched.js)
function skip() { if (cur) cur.skip = true; }
function rush(on) { rushed = !!on; }

// the book as the lamp sees it from the reader (lamp.js, its shadow on the table): the case's
// outline, the table under it, the two sides as rectangles at their pages' level
function lampLook() {
  const g = spread();
  if (!g || !S.book) return null;
  const th = thickOf(g.H, S.book, S.units[S.ui]?.[0] ?? 1), cs = caseOf(g);
  const side = (x0, x1, z) => sideQuad(g.X + x0, g.X + x1, g.Y + cs.Y0, g.Y + cs.Y1, z);
  return { rect: [g.X - cs.XL, g.Y + cs.Y0, g.X + cs.XR, g.Y + cs.Y1], zt: -th.r - boardOf(g.H, S.book) - .3,
    quads: [side(0, cs.XR, -.4 * th.r), side(-cs.XL, 0, th.l - th.r - .4 * th.l)] };
}
let wallMapTex = null, pendingMapQuery = null;
const worldMap = FACE || !MAP_ON ? null : (await import('./worldmap.js?v=1798115315')).createWorldMap();
if (!worldMap) document.getElementById('npMap')?.remove();   // (its button in the notes, with it)
async function openMap(query = null) {
  if (!worldMap) return false;
  pendingMapQuery = query || null;
  if (!browsing) {
    const ok_ = await openShelf();
    if (!ok_) return false;
  }
  turnTo(0);
  if (shelf?.view() === 'hearth' && shelf?.settled()) {
    worldMap?.show?.(pendingMapQuery);
    pendingMapQuery = null;
  }
  return true;
}
function flipDeskWatch() {
  if (!watch) return false;
  watch.flip();
  if (browsing) wake();
  return true;
}
// the watch (deskwatch.js): one on one desk, the reader's and the study's the same, at its true size.
// Over the reader it is lit as the reader's own things are: the study's lights all at their u = 0
function readerLights() {
  const zt = scene ? scene.zt : lampLook()?.zt ?? TABLE_Z, v = readerSeen();
  LU.roomOrg.value.set(v.x, -v.y, zt, v.s > 0 ? 1 / v.s : 0);
  LU.sunDir.value.w = 0; LU.studyTint.value.set(1, 1, 1); LU.envSky.value.set(0, 0, 0);
  LU.expo.value = 1; LU.caseU.value = 0; LU.shelfN.value = 0; LU.candlePos.value.w = 0; LU.studyNight.value.x = LU.studyNight.value.y = 0;
  LU.camOrtho.value = 1; LU.camPos.value.set(innerWidth / 2, -innerHeight / 2, 1e5);
  lampUniforms(scene, true);
  LU.camK.value = LU.roomOff.value = 1; LU.tableZ.value = zt;
}
// (moved while the study is looked at: the reader laid out again for it as the camera goes back down)
watch = FACE ? null : deskWatch({
  kit: { T: texOf, canvas, LU }, mm: worldMm, view: readerSeen, px: deskPoint, plan: () => S.desk, laid: () => !!readerView(),
  desk: () => deskUp, bound: () => deskWanted() && !deskGone, repaint: (only) => { if (!justLanded()) deskFrame(false, only); }, alone: deskAlone,
  zt: () => (scene ? scene.zt : lampLook()?.zt ?? TABLE_Z), deskZ: TABLE_Z,
  light: readerLights,
  relayout: () => { if (browsing || cur?.shelf) watchRelay = true; else if (S.book) window.rerender?.(null, 'drawer-open'); },
});
window.DeskWatch = watch;
// the reader laid out again under the scene (the watch given its room elsewhere, or none), and the
// book on the desk made again for it: how far it must still go to where it lies now (px), slid there
// as the camera comes down
async function relayBook(run) {
  const was = scene.g.X;
  watchRelay = false;
  await window.openUnit?.(S.ui, S.pinned, true);
  const g = ok() ? spread() : null, p = g ? S.units[S.ui][0] : 0;
  const pics = g ? await Faces.need(p, 15000, SIDES, undefined, () => cur === run) : null;
  if (cur !== run || !g || !fits(g, pics)) return 0;
  eyeOver(g);
  const sc = sceneFor(g, pics, p);
  setPlace(sc, { dx: was - g.X }); setPhi(sc, 0, light()); markMove(sc, 1);
  shelf?.hide(S.book.id);
  frame();
  return was - g.X;
}
function lensScreenPos() {
  const rec = shelf?.deskThings?.get('lens');
  if (!rec || !shelf?.grp.parent || !R) return null;
  return scr(shelf.mm(rec.X, rec.Y, 8));
}
function setDeskLensHeld(held) {
  const rec = shelf?.deskThings?.get('lens');
  if (!rec || rec.g.visible === !held) return;
  rec.g.visible = !held;
  if (mounted && R) frame(); else if (deskUp) redesk();
}
window.BookAnim = { globe: globeUp, seal: sealScene, tissue: tissue && { press: tissuePress, lay: tissueLay, moving: () => tissue.moving() }, hour: () => phase(performance.now()), trueReady, deskSeen, deskMove, deskDepth, readerView, open, close, reach, ok, markLook, caseLook, bendLook, lampLook, busy, skip, rush,
  openShelf, leaveShelf, closeShelfNow, shelfKey, shelfZoom, choose, openMap, notesView, notesDesk,
  flipDeskWatch, lensScreenPos, setDeskLensHeld, deskCrop, deskCropDone, deskAnew, trueRelease, trueTurnOk, trueTurn, trueAhead: () => TT, leafBusy: () => !!tl, leafSlow: TTS,
  deckLit, deckLight, sheetFace,
  shelfOpen: () => browsing || !!cur?.shelf, fromSheets: () => (browsing ? !!sheets : deckOk() && deskUp) };
// (for tests: where the scene is)
window.__bkState = () => ({ busy: !!cur, browsing, sheets: !!sheets, u: cam.u, shelf: !!shelf?.grp.parent, stage: cur?.stage, mounted, scene: !!scene, phi: scene?.phi, pr: scene?.pr, place: scene?.place,
  pos: scene?.root.position.toArray(), nan: scene && (() => { const o = []; scene.root.traverse((m) => { const a = m.geometry?.attributes?.position?.array; if (a && a.some((v) => !Number.isFinite(v))) o.push(m.renderOrder + ':' + a.length); }); return o; })(), quat: scene?.root.quaternion.toArray(), cam: { ...cam }, Tz: scene && [scene.left.Tz, scene.right.Tz], B });
// (for tests: the leaf turning, simulated, as it is now; the scene's renderer and a frame drawn on demand, for timing the parts of one)
window.__bkDbg = { tissue, stage: () => cur?.stage || "", R: () => R, THREE, wst: () => ({ tl: !!tl, tb: S.turn.state, cur: !!cur, browsing, quiet: Sched.quiet(), TT, live: !!lying?.live, held: !!lying?.held, bk: document.body.classList.contains('bk-true') }), warm: () => warmWork().map((t) => [t.image?.width, t.image?.height, onCard(t)]), frame: () => frame(), cups: () => cups(), deskFrame: (f = true) => deskFrame(f), post: () => post, shelf: () => shelf, ensureShelf: () => ensureShelf(), scene: () => scene, lying: () => lying, tl: () => tl, cover: (w, h, t, s) => cover(w, h, t, s), spine: (w, h, t, o) => spineArt(w, h, t, o) };
window.__tbLeaf = () => {
  if (!tl) return null;
  // (every leaf of the turn, a jump's six as the one: how far each is under the page it is over — the one it left or the one it comes to —, how far its rows are
  // stretched from the longer of the two pages' own (the leaf's own length, or the new page's at the end), its points' speed, its section's angles; and between
  // each leaf and the one behind it: the least distance in the section's plane, and whether the two sections cross; the window's box all the leaves cover)
  const { nxs, ny, side, lv, old } = tl, now = performance.now(), prev = tl.probePrev, nowA = [];
  old.root.updateMatrixWorld(true);
  let pen = 0, st = 0, stAbs = 0, stRow = 0, vmax = 0, Kc = 0, bx = [1e9, 1e9, -1e9, -1e9], jmp = 0;
  const pts = [], polys = [];
  const w = new THREE.Vector3(), rows = [0, ny >> 1, ny];
  lv.forEach((L, j) => {
    const a = L.posA.array, { cols, cE, tx, tz, Ls } = L.sh;
    for (let i = 0; i <= nxs; i++) { const x = side * a[i * 3], z = a[i * 3 + 2]; pen = Math.max(pen, lerpAt(x >= 0 ? cols : cE, 'xp', Math.abs(x), 'z') - z); }
    // (a segment against its own length, and in px: a segment by the spine, in the gutter's wall, is a third of a px long, and the page's floor, a fifth of a px
    // over the page, may take a hundredth of a px off it, which is 3%; and a whole row against its own: paper has its length)
    for (let r = 0; r <= ny; r++) {
      let sum = 0, want = 0;
      for (let i = 0; i < nxs; i++) {
        const p = (r * (nxs + 1) + i) * 3, l = Math.hypot(a[p + 3] - a[p], a[p + 5] - a[p + 2]), m = Math.max(Ls[i], Math.hypot(tx[i + 1] - tx[i], tz[i + 1] - tz[i]), 1e-6);
        st = Math.max(st, l / m - 1); stAbs = Math.max(stAbs, l - m); sum += l; want += m;
      }
      stRow = Math.max(stRow, sum / want - 1);
    }
    const q = prev?.a[j];
    if (q && now > prev.t) for (let k = 0; k < a.length; k += 3) vmax = Math.max(vmax, Math.hypot(a[k] - q[k], a[k + 1] - q[k + 1], a[k + 2] - q[k + 2]) / ((now - prev.t) / 1000));
    nowA.push(Float32Array.from(a));
    Kc = Math.max(Kc, curvature({ nx: nxs, ny, P: a, idx: (i, r) => r * (nxs + 1) + i }));
    // (where its points are on the window, a leaf not hidden: the box all of them cover, and how far each moved since the frame before)
    const sp = L.mF.visible ? [] : null;
    if (sp) for (const r of [0, ny]) for (let i = 0; i <= nxs; i += 3) {
      const p = (r * (nxs + 1) + i) * 3, q2 = scr(w.set(a[p], a[p + 1], a[p + 2]).applyMatrix4(old.root.matrixWorld));
      sp.push(q2[0], q2[1]);
      bx = [Math.min(bx[0], q2[0]), Math.min(bx[1], q2[1]), Math.max(bx[2], q2[0]), Math.max(bx[3], q2[1])];
    }
    pts.push(sp);
    // (its outline on the window, for what it covers: the head's points out along the section to the fore-edge, down the fore-edge, back along the foot)
    if (sp) {
      const P = (r, i) => { const p = (r * (nxs + 1) + i) * 3, q2 = scr(w.set(a[p], a[p + 1], a[p + 2]).applyMatrix4(old.root.matrixWorld)); bx = [Math.min(bx[0], q2[0]), Math.min(bx[1], q2[1]), Math.max(bx[2], q2[0]), Math.max(bx[3], q2[1])]; return [+q2[0].toFixed(1), +q2[1].toFixed(1)]; };
      const ci = []; for (let i = 0; i < nxs; i += 3) ci.push(i); ci.push(nxs);
      const o2 = [];
      for (const i of ci) o2.push(...P(0, i));
      for (let r = 1; r < ny; r++) o2.push(...P(r, nxs));
      for (let k = ci.length - 1; k >= 0; k--) o2.push(...P(ny, ci[k]));
      polys.push(o2);
    }
    const sq = prev?.s[j];
    if (sp && sq && sq.length === sp.length) for (let k = 0; k < sp.length; k += 2) jmp = Math.max(jmp, Math.hypot(sp[k] - sq[k], sp[k + 1] - sq[k + 1]));
  });
  // (two leaves, one behind the other, never nearer than a hair nor through each other: the sections of a row, as polylines in x and z, crossing — a crossing is
  // a distance of nothing —, and else each point's distance to the other's chords)
  let gap = Infinity, cross = 0;
  const seg = (a, b, c, d) => { const o = (p, q, r2) => Math.sign((q[0] - p[0]) * (r2[1] - p[1]) - (q[1] - p[1]) * (r2[0] - p[0])); return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b); };
  const pd = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz); };
  for (let j = 0; j + 1 < lv.length; j++) {
    if (!lv[j].mF.visible || !lv[j + 1].mF.visible) continue;
    for (const r of rows) {
      const line = (L) => { const a = L.posA.array, o = []; for (let i = 0; i <= nxs; i += 3) o.push([a[(r * (nxs + 1) + i) * 3], a[(r * (nxs + 1) + i) * 3 + 2]]); return o; };
      // (where the leaf is sewn, at the spine, the leaves of a jump all start from one point and there they touch: the first chord of each is left out of the crossings,
      // and the first twelve columns, a score of px of the leaf, of the distances, which grow from nothing there: 0.05 - 0.15 px at 8 - 22 px from the spine, the gutter's depth)
      const P = line(lv[j]).slice(1), Q = line(lv[j + 1]).slice(1), P4 = P.slice(3), Q4 = Q.slice(3);
      for (let i = 0; i + 1 < P.length; i++) for (let k = 0; k + 1 < Q.length; k++) if (seg(P[i], P[i + 1], Q[k], Q[k + 1])) { cross++; gap = 0; }
      for (let i = 0; i < P4.length; i++) for (let k = 0; k + 1 < Q.length; k++) gap = Math.min(gap, pd(P4[i], Q[k], Q[k + 1]));
      for (let k = 0; k < Q4.length; k++) for (let i = 0; i + 1 < P.length; i++) gap = Math.min(gap, pd(Q4[k], P[i], P[i + 1]));
    }
  }
  tl.probePrev = { t: now, a: nowA, s: pts };
  const a = tl.posA.array, ang = (i) => { const v = Math.atan2(a[i * 3 + 2] - a[2], side * (a[i * 3] - a[0])) * 180 / Math.PI; return v < -90 ? v + 360 : v; };
  return { t: tl.t, u: tl.u, blend: tl.blend, rel: tl.rel, stretch: st, stAbs, stRow, pen, ke: 0, vmax, K: Kc, lift: tl.lift || 0, st, chord: ang(nxs), mid: ang(nxs >> 1), q1: ang(nxs >> 2),
    gap: Number.isFinite(gap) ? gap : null, cross, jmp, polys, box: bx[2] > bx[0] ? bx.map((v) => +v.toFixed(1)) : null };
};
// (for tests: one row of the probe's log for the leaf in the air, as it is painted — the desk's frames are drawn inside asDesk, where probe() does not run)
function probeLeaf(now) {
  const lf = window.__tbLeaf?.();
  if (!lf) return;
  const r = { t: Date.now() / 1000, at: +now.toFixed(1), st: 'leaf', leaf: { t: +lf.t.toFixed(3), blend: +lf.blend.toFixed(3), stretch: lf.stretch, stAbs: +lf.stAbs.toFixed(4), stRow: lf.stRow, pen: +lf.pen.toFixed(2), lift: +lf.lift.toFixed(2), K: lf.K, vmax: +lf.vmax.toFixed(0), chord: +lf.chord.toFixed(1), gap: lf.gap == null ? null : +lf.gap.toFixed(3), cross: lf.cross, box: lf.box, polys: lf.polys, nl: tl.K }, jump: lf.jmp > 0 ? { leaf: +lf.jmp.toFixed(2) } : {} };
  if (tl.lv.some((L) => L.posA.array.some((v) => !Number.isFinite(v)))) r.nan = ['leaf'];
  probeLog.push(r);
}
// (for tests: the true book's map of each page onto the window, and the model's pages on it)
window.__tb = { leaf: () => window.__tbLeaf(), hit: (x, y) => trueHit(x, y), g: () => (lying ? { g: lying.g, key: lyingKey, st: (() => { const t = lyingState(); return t && { g: t.g, pics: !!t.pics }; })() } : null), lens: () => tbLens, bend: () => {
    if (!lying?.live) return null;
    const sc = lying, g = sc.g, maps = trueMap(sc), dpr = devicePixelRatio || 1, out = [];
    sc.fr.updateMatrixWorld(true);
    for (const [i, b, face] of [[0, sc.left, sc.left.top], [1, sc.right, sc.right.top]]) {
      const m = maps[i], geo = face.geometry, pos = geo.attributes.position, uv = geo.attributes.uv, pw = face.material.uniforms.map.value.image.width / dpr, ph = face.material.uniforms.map.value.image.height / dpr;
      const left = i ? 0 : g.vx, rows = {};
      for (let k = 0; k < pos.count; k++) {
        const y = uv.getY(k) * ph, u = uv.getX(k) * pw + left;
        const w = b.grp.localToWorld(new THREE.Vector3(pos.getX(k), pos.getY(k), pos.getZ(k))), q = scr(w);
        const lx = g.X + u, ly = g.Y + y, px = m.s * lx + m.tx, py = m.s * ly + m.ty;
        const key = (Math.round(Math.abs(u) / 4) * 4) + '|' + (y < 5 ? 'top' : y > ph - 5 ? 'bot' : y > ph / 2 - 3 && y < ph / 2 + 3 ? 'mid' : '');
        if (!key.endsWith('|')) rows[key] = [+(q[0] - px).toFixed(2), +(q[1] - py).toFixed(2), +w.z.toFixed(1)];
      }
      out.push(rows);
    }
    return out;
  },
  on: TB, map: () => (lying?.live ? trueMap(lying) : null), live: () => !!lying?.live, scr: (x, y, z, side) => { const b = side < 0 ? lying.left : lying.right; return scr(b.grp.localToWorld(V(x, y, z))); } };
// (for tests: the study's measures, the lamp's)
// (for tests: the head put where wanted and a frame drawn at once, to be read back in the same task)
window.__studyPose = (x, z) => { if (!shelf?.grp.parent) return null; shelf.setHead(x, z); frame(); return R.gl.getContext(); };
window.__studyLook = () => (shelf?.grp.parent ? { cam: (({ eye, h, c, f }) => ({ eye: eye.toArray(), h, c, f }))(shelf.camera()), view: shelf.view(), lifted: shelf.lifted(), bay: shelf.bay(), bays: shelf.bays,
  settled: shelf.settled(), S: worldMm(), scale: shelf.scale, midX: shelf.midX, zt: TABLE_Z, phase: phase(),
  rig: window.Lamp ? (({ S: s, A, u, size }) => ({ S: s, A, u, size }))(window.Lamp.rig()) : null, open: openSpot(),
  watch: watch?.group()?.visible ? ((p) => scr(new THREE.Vector3(p.x, -p.y, TABLE_Z + 6 * p.s)))(watch.state().pose) : null } : null);
// (for tests: the books of the case, where each is on the window)
window.__shelfItems = () => (shelf?.grp.parent ? shelf.items.map((it) => {
  const b = shelf.boxAt(it), [p, q] = shelf.anchor(it), c = scr(new THREE.Vector3(p.x, p.y, (b.min.z + b.max.z) / 2));
  return { key: it.e.key, id: it.e.id, type: it.type, done: it.e.done, gone: !!it.gone, desk: it.desk ? it.desk.s : -1, level: it.desk?.level, bay: it.bay, x: c[0], y: c[1] };
}) : null);
// (for tests: the crystals' light on the pages, where it lies and whether it is drawn)
window.__bkQuiet = (on) => shelf?.crystals?.quiet(on);
window.__bkRV = () => ({ ...rvNow(), set: RV.set, from: !!rvFrom, next: !!rvNext, vt: document.documentElement.dataset.vt || '' });
window.__bkLight = () => { const cr = shelf?.crystals; return cr ? { visible: cr.pageLight.visible, pos: cr.pageLight.position.toArray(), scale: cr.pageLight.scale.toArray(), key: cr.lightKey(), page: S.desk?.page, phi: scene?.phi, stars: cr.where().map((c) => [Math.round(c.X), Math.round(c.Y)]), zt: scene?.zt ?? RV.zt, sceneVis: scene?.root.visible, mounted, rv: readerView() } : null; };
window.__bookAnimReady?.();
// The light of the study as one reads (书房光照) and the sun's settings (§7.5): where the window
// faces and where in the world it is
if (!FACE) {
  function wireSolarUI() {
    const sel = document.getElementById('solarLat'), seg = document.getElementById('winAzSeg'), btn = document.getElementById('pageSunBtn');
    const sync = () => {
      const p = getSolarPrefs();
      if (sel) {
        const target = `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;
        if ([...sel.options].some((o) => o.value === target)) sel.value = target;
      }
      for (const b of seg?.querySelectorAll('button') || []) b.classList.toggle('on', Math.abs(+b.dataset.v - p.winAz) < 12);
      if (btn) btn.classList.toggle('on', !!p.pageSun);
      if (!p.pageSun) roomDark();
      if (mounted && R) frame(); else redesk();
    };
    if (sel) sel.onchange = () => { const [lat, lon] = sel.value.split(',').map(Number); setSolarPrefs({ lat, lon }); sync(); };
    for (const b of seg?.querySelectorAll('button') || []) b.onclick = () => { setSolarPrefs({ winAz: +b.dataset.v }); sync(); };
    if (btn) btn.onclick = () => { setSolarPrefs({ pageSun: !getSolarPrefs().pageSun }); sync(); };
    document.addEventListener('solarchange', redesk);
    sync();
    // (the hour going by)
    setInterval(() => { if (deskUp && !mounted && roomLit()) redesk(); }, 60000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireSolarUI); else wireSolarUI();
}
// the study made ready while nothing is going on, so that the desk is there when first looked at
if (!FACE) Sched.later(() => { if (!cur && !browsing && isBook()) return ensureShelf().catch(() => {}); }, { key: 'shelf:ensure', prio: 9, delay: 4000 });
