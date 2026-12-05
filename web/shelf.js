// The study's bookcases (docs/design.md §3.2): the library in them, fixed against the wall to the
// right of the desk, a run of them as the library grows, a cupboard under each down to the floor.
// The books whose translation has begun or is done stand bound on their upper shelves, in the
// library's order; those still to come lie below them in tied stacks of loose sheets, and as each is
// translated it is bound and slides in among the others. The books lying on the desk, the writing
// things on it and where one looks about the room are kept here too; the rest of the room is
// chamber.js's.
//
// A bound book here is the shut book of the scene (book.js) made to the same measures (its boards and
// their squares, its rounded spine with the raised bands, its leaves' edges, headbands, the bookmark
// standing out of its head), so that one can be taken off the shelf and the other put in its place.
//
// A case is built in its own mm: x across it (from its inner left side as you face it; a book: its
// thickness, the back board at 0), y into it from its front, z up from the desk's level. The room is
// in mm too (chamber.js): X across (0 the window's middle), Y toward the window, Z up off the desk;
// S world px a mm, the desk's top at tableZ.
import * as THREE from './vendor/three.module.js';
import { LEATHER } from './room.js?v=1797100000';
import { deskProps } from './props.js?v=1797100000';
import { Quads, plankOf, profile, round, hollow, ogee, bead, moulding, planAt, hollowed } from './geom.js?v=1797100000';
import { makeChamber, ROOM } from './chamber.js?v=1797100000';
import { makeCrystals } from './crystal.js?v=1797100000';

const SIDE = 22, BOARD = 18, PLINTH = 46, CROWN = 40;           // the case's wood, mm
const CLEAR = 30, GAP = .6, GROUPGAP = 10, MARGIN = 10;         // room above the books; between them
const STACK = 12, STACKGAP = 14;                                // loose sheets: bundles to a stack
const BANDH = .85;                                              // how far a raised band stands up, mm
const PED = 8;                                                  // the room kept above its crown
const BAYGAP = 30;                                              // between two cases of a run, mm
const PEEK = 58;                                                // how much of the next case shows at a side, css px
const CASE_X = 1150, CASE_LEFT = 1236;                          // the cases' front (X); their left end at most (Y)
const PILE_X = 150, PILE_Y = 145;                               // the desk's books: their middle; their spines' line (Y)
const SPACE = 285;                                              // their two stacks' middles this far apart
const EYE_Z = 520;                                              // the eye over the desk, as one stands at it
// the lens of the study's looks, in the window's px; and the eye looking across the desk to the window (mm)
const lensOf = (Wv, Hv) => Math.min(Hv * 1.2, Wv * .82);
const deskEye = (Wv, Hv) => [0, -EYE_Z * lensOf(Wv, Hv) / (.54 * Hv), EYE_Z];
// the room's soft light, from above and behind the reader, a little left: on the desk and what lies
// on it. On the cases, facing across the room: the same, turned to them
export const SHELF_LIGHT = () => new THREE.Vector3(-.35, -.75, .56).normalize();
export const CASE_LIGHT = () => new THREE.Vector3(-.75, .35, .56).normalize();
// (what lies on the desk casts its shadows from a broad window behind the reader: taken higher, its
// shadows shorter)
const DESK_LIGHT = () => new THREE.Vector3(-.4, -.52, .76).normalize();

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

// ------------------------------------------------------------------ the library
// The library as the server lists it (serve.py /api/library), in the order the drawer shows it: a
// folder's own books first, then its folders, each by name; the translated books whose files have
// gone at the end.
export async function library() {
  const r = await fetch('api/library', { cache: 'no-store' });
  if (!r.ok) throw new Error('library ' + r.status);
  return r.json();
}
const junk = (t) => !t || t.length <= 3 || /^(untitled|microsoft)/i.test(t);
// a book's title as it is registered (its leather and tooling are chosen by it, as the scene chooses
// them), else as its file says
const titleOf = (b) => b.title || (!junk(b.meta) ? b.meta : '') || b.path.split('/').pop().replace(/\.(pdf|epub)$/i, '');
export const nameOf = (title) => title.replace(/\s*\((PDF|EPUB)\)$/i, '');
// the series number its file is named by (AD36), tooled at the foot of its spine
export const codeOf = (path) => {
  const m = /^([A-Za-z]{1,4})[ _-]?(\d{1,3})\.(pdf|epub)$/i.exec((path || '').split('/').pop());
  return m ? (m[1] + m[2]).toUpperCase() : null;
};
export function entries(lib) {
  const root = { dirs: new Map(), books: [] };
  for (const b of lib.books || []) {
    const parts = b.path.split('/');
    let node = root;
    for (const p of parts.slice(0, -1)) {
      if (!node.dirs.has(p)) node.dirs.set(p, { dirs: new Map(), books: [] });
      node = node.dirs.get(p);
    }
    node.books.push(b);
  }
  const out = [];
  const walk = (node, path) => {
    for (const b of [...node.books].sort((x, y) => natural(x.path, y.path))) {
      out.push({ key: b.path, id: b.id, title: titleOf(b), code: codeOf(b.path), state: b.state, done: b.done || 0,
        total: b.total || b.done || 0, pages: b.total || b.done || 80, mm: b.mm || [148, 210], native: !!b.native,
        group: path.slice(-2).join(' · ') || '书库' });
    }
    for (const [name, sub] of [...node.dirs].sort((a, b) => natural(a[0], b[0]))) walk(sub, [...path, name]);
  };
  walk(root, []);
  for (const b of lib.elsewhere || []) {
    if (!b.done) continue;
    out.push({ key: 'else:' + b.id, id: b.id, title: titleOf({ ...b, path: b.source || b.id }), code: codeOf(b.source), state: 'done',
      done: b.done, total: b.total || b.done, pages: b.total || b.done, mm: [148, 210], group: '其他' });
  }
  return out;
}
// what the case shows of them: anything of this changed, it is made again
export const signature = (es) => es.map((e) => `${e.key}|${e.id}|${e.state}|${e.done}|${e.total}`).join('\n');
// where reading stopped in each, as printed pages (a book read as printed: two to each of the reader's)
const printedAt = (es, ps) => {
  const nat = new Set(es.filter((e) => e.native).map((e) => e.id));
  return Object.fromEntries(Object.entries(ps).map(([id, p]) => [id, nat.has(id) && p ? Math.max(1, 2 * p - 2) : p]));
};
const bound = (e) => !!(e.id && e.done > 0);

// ------------------------------------------------------------------ measures
// a bound book, mm: as the scene makes the shut book (thickOf, boardOf, caseOf, shellOf); pos: the
// page it is open at (its boards past the pages as far as the thicker side's stack shows)
function bookMm(e, pos = 1) {
  const [w, h] = e.mm, paper = Math.max(2.4, e.pages * .05), B = 2, T = paper + 2 * B;
  const SQ = h / 96, XO = w + Math.max(pos - 1, e.pages - pos) * .0275 + SQ, bulge = .17 * T;
  return { w, h, paper, B, T, SQ, XO, bulge, H: h + 2 * SQ, D: XO + bulge };
}
// a bundle of its loose sheets, lying: its page's width across, its height back into the shelf
function bundleMm(e) {
  const [w, h] = e.mm;
  return { w, h, t: clamp(e.pages * .05 * 1.15 + .8, 3, 30), D: h };
}

// How the books go on the shelves: Wsh mm inside. The bound ones in rows, a gap between folders;
// then the bundles in stacks (a folder's together), the stacks in rows below
function layout(es, Wsh, positions = {}) {
  const rows = [], books = es.filter(bound), stacks = stacksOf(es);
  while (books.length) { const r = blankRow(0); shelveBooks(r, books, Wsh, positions); rows.push(r); }
  while (stacks.length) { const r = blankRow(0); shelveStacks(r, stacks, Wsh); rows.push(r); }
  for (const r of rows) {
    r.h = r.kind === 'books' ? Math.max(...r.items.map((it) => it.m.H)) + CLEAR
      : Math.max(96, Math.max(...r.stacks.map((s) => s.z)) + CLEAR * 1.5);
  }
  if (!rows.length) rows.push(blankRow(240));
  return { rows, Wsh, Ht: stand(rows), depth: depthOf(rows) };
}
// the loose sheets still to be translated, in stacks (rh: none higher than a shelf that high)
function stacksOf(es, rh = 0) {
  const stacks = [];
  for (const e of es.filter((e) => !bound(e))) {
    let s = stacks[stacks.length - 1];
    const t = bundleMm(e).t + .25;
    if (!s || s.group !== e.group || s.list.length >= STACK || (rh && s.z + t > rh - CLEAR)) stacks.push(s = { n: stacks.length, group: e.group, list: [], z: 0 });
    s.list.push(e); s.z += t;
  }
  return stacks;
}
// books onto a shelf from the head of a queue while they fit: a gap between folders, a plate where
// one begins (as: one plate over them all, whatever their folders)
function shelveBooks(row, queue, Wsh, positions, as = null) {
  while (queue.length) {
    const e = queue[0], m = bookMm(e, positions[e.id] || 1), first = !row.items.length, group = as || e.group;
    const x = first ? MARGIN : row.end + (group !== row.group ? GROUPGAP : GAP);
    if (!first && x + m.T > Wsh - MARGIN) break;
    if (first || group !== row.group) row.labels.push({ x, text: group });
    row.items.push({ e, m, x, type: 'book' });
    row.group = group; row.end = x + m.T;
    queue.shift();
  }
}
// stacks of loose sheets onto a shelf (the first in the translator's queue on top of each: the one
// it takes next, lifted off first)
function shelveStacks(row, queue, Wsh) {
  row.kind = 'bundles';
  while (queue.length) {
    const s = queue[0], ms = s.list.map(bundleMm), w = Math.max(...ms.map((m) => m.w)) + 6, first = !row.stacks.length;
    const x = first ? MARGIN : row.end + STACKGAP;
    if (!first && x + w > Wsh - MARGIN) break;
    if (first || s.group !== row.group) row.labels.push({ x, text: `${s.group} · 待译` });
    let z = 0;
    for (let i = s.list.length - 1; i >= 0; i--) {
      const m = ms[i];
      row.items.push({ e: s.list[i], m, x: x + (w - m.w) / 2, z, type: 'bundle', level: i, stack: s.n });
      z += m.t + .25;
    }
    row.stacks.push({ x, w, z });
    row.group = s.group; row.end = x + w;
    queue.shift();
  }
}
const blankRow = (h) => ({ kind: 'books', items: [], labels: [], stacks: [], h, group: null, end: 0 });
// each row's floor, from the bottom of its case (the first row at the top); how high the case is
function stand(rows) {
  let z = PLINTH;
  for (let i = rows.length - 1; i >= 0; i--) { rows[i].floor = z; z += rows[i].h + BOARD; }
  return z + CROWN - BOARD;
}
const depthOf = (rows) => Math.max(200, ...rows.flatMap((r) => r.items.map((it) => it.m.D))) + 14;
// the study on the window, looking at a case: what is kept clear above it and below it (its
// cupboard seen, the study's controls)
export const caseRoom = (Wv, Hv) => ({ top: 66, band: clamp(Hv * .11, 76, 130) });
// the cases for the window: one, as large on it as the books can be shown with all of it in sight;
// too many books for that, a run of cases of one make side by side along the wall: each with as many
// shelves as the window's height takes at a size to read the spines at, as wide as leaves the next
// showing at a side, one at a time before you
function fitWindow(es, Wv, Hv, positions) {
  const minW = Math.max(Math.min(620, Wv * .55), ...es.map((e) => (bound(e) ? bookMm(e).T : bundleMm(e).w + 6) + 2 * MARGIN));
  const { top, band } = caseRoom(Wv, Hv), room = Hv - top - band, across = Wv * .9;
  let best = null;
  for (let W = Math.ceil(minW); W <= 1500; W += 15) {
    const L = layout(es, W, positions), s = Math.min(across / (W + 2 * SIDE + 30), room / (L.Ht + PED));
    if (!best || s > best.s + 1e-3) best = { L, s };
  }
  if (best.s >= .92) return { cases: [best.L], s: Math.min(best.s, 1.7) };
  // (as libraries shelve them: the shelves for books of the common height, the bottom one of every
  // case tall enough for the largest, the folios kept there)
  const hs = es.filter(bound).map((e) => bookMm(e).H).sort((a, b) => a - b);
  const rh = Math.ceil(Math.max(240, (hs[Math.floor((hs.length - 1) * .85)] || 0) + CLEAR));
  const rb = Math.ceil(Math.max(rh, (hs[hs.length - 1] || 0) + CLEAR));
  const tall = (n) => PLINTH + (n - 1) * (rh + BOARD) + rb + CROWN + PED;
  let n = 1;
  // (two shelves even in a low window, half as many cases; more only where the spines stay as large
  // as on a case alone)
  while (n < 6 && room / tall(n + 1) >= (n > 1 ? 1.05 : .76)) n++;
  const s = Math.min(1.35, room / tall(n));
  const W = Math.round(clamp((across - 2 * PEEK) / s - 2 * SIDE, minW, 1150));
  // (case by case, shelf by shelf: the folios on the bottom shelves, the rest of those filled with
  // the others; then the loose sheets. An empty shelf: room for what comes)
  const folio = (e) => bookMm(e).H + CLEAR > rh;
  const books = es.filter((e) => bound(e) && !folio(e)), folios = es.filter((e) => bound(e) && folio(e)), stacks = stacksOf(es, rh);
  const cases = [];
  while (books.length || folios.length || stacks.length || !cases.length) {
    const rows = [];
    for (let k = 0; k < n; k++) {
      const bottom = k === n - 1, r = blankRow(bottom ? rb : rh);
      if (bottom) shelveBooks(r, folios, W, positions, '大开本');
      if (!folios.length || !bottom) shelveBooks(r, books, W, positions);
      if (!r.items.length) shelveStacks(r, stacks, W);
      rows.push(r);
    }
    cases.push({ rows, Wsh: W, Ht: stand(rows) });
  }
  const depth = depthOf(cases.flatMap((c) => c.rows));
  return { cases: cases.map((c) => ({ ...c, depth })), s };
}
// I, II, III ...: the cases of a run numbered
export const roman = (n) => [[100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
  .reduce((o, [v, r]) => { while (n >= v) { o += r; n -= v; } return o; }, '');

// ------------------------------------------------------------------ the shelf
export function makeShelf(kit, es, win) {
  const { litMat, texOf, canvas, grain, gold, leatherOf, ribbonHue, hash, rng, spineArt, cover, backCover, pageH,
    edgeTex, solidTex, leafEdgeTex, markPath, markTex, BANDS, BANDW, S, tableZ, desk, LU } = kit;
  const positions = printedAt(es, kit.positions);
  const { Wv, Hv } = win;
  const { cases, s: scale } = fitWindow(es, Wv, Hv, positions);
  const L = cases[0], multi = cases.length > 1;          // (L: any of them: all alike but their books)
  const W = L.Wsh, D = L.depth, Ht = L.Ht;
  const Ls = CASE_LIGHT(), Ld = SHELF_LIGHT();
  const textures = new Set(), materials = new Set();
  let owner = null;                                     // (a book's own, let go with it: make, below)
  const T = (src, o) => { const t = texOf(src, o); textures.add(t); owner?.tex.push(t); return t; };
  const mat = (tex, o = {}) => { const m = litMat(tex, { k: .55, lo: .3, side: THREE.DoubleSide, ...o }); m.uniforms.L.value.copy(Ls); materials.add(m); owner?.mat.push(m); return m; };
  const dmat = (tex, o) => { const m = mat(tex, o); m.uniforms.L.value.copy(Ld); return m; };   // (on the desk, in the room)
  const shared = new Map();
  const once = (k, f) => { if (!shared.has(k)) { const was = owner; owner = null; shared.set(k, f()); owner = was; } return shared.get(k); };

  // where they stand: along the wall to the right, facing across the room, the first of a run by the
  // window; their left ends (as you face them) at yLeft
  const mm = (X, Y, Z) => new THREE.Vector3(Wv / 2 + X * S, -Hv / 2 + Y * S, tableZ + Z * S);
  const yLeft = Math.min(CASE_LEFT, 760 + W / 2 + SIDE), zb = tableZ;
  const caseM = new THREE.Matrix4().makeTranslation(...mm(CASE_X, yLeft, 0).toArray())
    .multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2)).multiply(new THREE.Matrix4().makeScale(S, S, S));
  const pitchMm = W + 2 * SIDE + BAYGAP, pitch = pitchMm * S;
  const bayM = (k) => new THREE.Matrix4().makeTranslation(0, -k * pitch, 0);   // (case k of the run, from the first)
  // (the cases and what is on their shelves; what lies on the desk. furn: a case's own wood and
  // brass, made once, one of it to each case of a run)
  const grp = new THREE.Group(), caseG = new THREE.Group(), deskG = new THREE.Group(), furn = new THREE.Group();
  grp.add(caseG, deskG);
  const world = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(caseM);
  const add = (geo, m, order = 2, parent = furn, matrix = caseM) => {
    const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = order;
    o.matrixAutoUpdate = false; o.matrix.copy(matrix); o.matrixWorldNeedsUpdate = true;
    parent.add(o); return o;
  };

  // ---------------------------------------------------------------- wood and brass
  const WOOD = [78, 52, 35];                           // (walnut)
  const wood = once('wood', () => T(plankOf(1024, 256, WOOD, 5, false), { repeat: true }));
  const woodV = once('woodV', () => T(plankOf(256, 1024, WOOD.map((v) => v * .94 | 0), 9, true), { repeat: true }));
  const woodBack = once('woodBack', () => T(plankOf(192, 768, WOOD.map((v) => v * .5 | 0), 13, true), { repeat: true }));
  const woodLip = once('woodLip', () => T(plankOf(768, 64, [98, 68, 46], 21, false), { repeat: true }));
  const VARNISH = { gloss: 1, rough: .3, f0: .045 };     // (french polished)
  const polished = (tex, o = {}) => mat(tex, { ...VARNISH, ...o });
  // a moulding of the case: its own plank, darkened in its hollows
  const mouldM = (key, pr, o = {}) => once('mould|' + key, () => polished(T(hollowed(plankOf(768, 96, [92, 63, 43], 27, false), pr), { repeat: true }), { k: .6, lo: .32, rough: .24, ...o }));
  // (the grain repeated every 600 mm along it, 150 across)
  const uvLong = (f, p) => p.map(([x, y, z]) => (f === 'z0' || f === 'z1' ? [x / 600, y / 150] : f[0] === 'y' ? [x / 600, z / 150] : [y / 600, z / 150]));
  const uvTall = (f, p) => p.map(([x, y, z]) => (f[0] === 'x' ? [y / 150, z / 600] : f[0] === 'y' ? [x / 150, z / 600] : [x / 150, y / 600]));
  const sides = Quads(), shelves = Quads(), back = Quads();
  sides.box([-SIDE, 0], [-4, D], [0, Ht - CROWN], undefined, uvTall);
  sides.box([W, W + SIDE], [-4, D], [0, Ht - CROWN], undefined, uvTall);
  back.box([0, W], [D - 6, D], [PLINTH - BOARD, Ht - CROWN], ['y0'], uvTall);
  for (const r of L.rows) {
    shelves.box([0, W], [0, D - 6], [r.floor - BOARD, r.floor], ['y0', 'z1', 'z0'], uvLong);
    // (its front edge a bead between two fillets)
    const f = r.floor, lip = profile([0, f - BOARD], [1.4, f - BOARD], 0, [1.4, f - 16.2], 0, bead([1.4, f - 16.2], [1.4, f - 2.8], 3.2), 0, [1.4, f - 1.4], 0, [0, f - 1.4]);
    add(moulding([[0, 0], [W, 0]], lip, planAt), mouldM('lip', profile([0, 0], [1.4, 0], 0, [1.4, 1.8], 0, bead([1.4, 1.8], [1.4, 15.2], 3.2), 0, [1.4, 16.6], 0, [0, 16.6]), { rough: .26 }));
  }
  // the crown and the plinth: their mouldings run round the front and sides, mitred at the corners
  const top = Ht - CROWN, round3 = [[-SIDE, D], [-SIDE, -4], [W + SIDE, -4], [W + SIDE, D]];
  shelves.box([-SIDE, W + SIDE], [-6, D], [top, top + 14], undefined, uvLong);   // (the frieze)
  const recess = Quads().box([-SIDE, W + SIDE], [-8, D], [top + 14, top + 25], undefined, uvLong);   // (behind the dentils)
  // (a fillet, an ovolo, the dentils' bed, the corona and its drip, the cyma over it)
  const cornice = (z) => profile([2, z + 13.2], [4, z + 13.2], 0, [4, z + 14.8], 0, round([4, z + 14.8], [9, z + 18.8]), 0, [9, z + 19.4], 0, [4, z + 19.4], 0, [4, z + 25], 0, [15, z + 25], 0, [15, z + 31.4], 0, [16.4, z + 31.4], 0, [16.4, z + 32.8], 0, ogee([16.4, z + 32.8], [22.6, z + 38.4]), 0, [22.6, z + CROWN], 0, [0, z + CROWN]);
  add(moulding(round3, cornice(top), planAt), mouldM('cornice', cornice(0)));
  // (a plinth block, a torus, a fillet, a cyma reversa to the case)
  const plinth = profile([9, 0], [9, 11], 0, [7.6, 11], 0, [7.6, 12.4], 0, bead([7.6, 12.4], [7.6, 18.4], 3), 0, [6, 18.4], 0, [6, 19.8], 0, ogee([6, 19.8], [1.4, 26]), 0, [1.4, PLINTH - BOARD], 0, [0, PLINTH - BOARD]);
  add(moulding(round3, plinth, planAt), mouldM('plinth', plinth));
  shelves.box([-SIDE, W + SIDE], [-4, D], [0, PLINTH - BOARD], ['y0', 'x0', 'x1', 'z1'], uvLong);
  add(sides.geo(), polished(woodV, { k: .5, bump: .5 }));
  add(shelves.geo(), polished(wood, { k: .5, bump: .5 }));
  add(back.geo(), mat(woodBack, { k: .5, gloss: .4, rough: .42 }));
  const gilt = once('gilt', () => { const [c, x] = canvas(64, 64, 2); x.fillStyle = gold(x, 0, 0, 64, 64); x.fillRect(0, 0, 64, 64); grain(x, 64, 64, 12); return T(c, { repeat: true }); });
  const brass = mat(gilt, { k: .42, lo: .5, gloss: 1, rough: .3, metal: 1 });
  // the cupboard it stands on, down to the floor: a moulded ledge at the desk's height, doors of
  // raised panels with brass knobs, a skirting
  {
    const floor = ROOM.floor, round4 = [[-SIDE - 2, D], [-SIDE - 2, -18], [W + SIDE + 2, -18], [W + SIDE + 2, D]];
    const ledge = profile([0, -26], [7, -24], 0, bead([7, -24], [7, -13], 5), 0, [9, -11], 0, ogee([9, -11], [17, -2]), 0, [17, 0], 0, [0, 0]);
    add(moulding(round4, ledge, planAt), mouldM('ledge', ledge), -12);
    add(Quads().box([-SIDE - 2, W + SIDE + 2], [-18, D], [-26, -.4], ['z1'], uvLong).geo(), polished(wood, { k: .5 }), -12);
    add(Quads().box([-SIDE - 2, W + SIDE + 2], [-18, D], [floor + 64, -26], ['y0', 'x0', 'x1'], uvTall).geo(), polished(woodV, { k: .5, bump: .4 }), -12);
    const skirt = profile([11, floor], [11, floor + 40], 0, [9, floor + 40], 0, ogee([9, floor + 40], [2, floor + 62]), 0, [0, floor + 64]);
    add(moulding(round4, skirt, planAt), mouldM('skirt', skirt), -12);
    const x0 = -SIDE + 12, x1 = W + SIDE - 12, z0 = floor + 78, z1 = -40, n = Math.max(2, Math.round((x1 - x0) / 400)), dw = (x1 - x0) / n;
    const doorT = once('door', () => T(plankOf(256, 1024, [84, 56, 38], 17, true), { repeat: true }));
    const bolt = profile([0, 0], [0, 2.4], 0, round([0, 2.4], [4, 5.4]), ogee([4, 5.4], [13, 2]), 0, [15, 2], 0, [15, 0]);
    const doors = Quads(), panels = Quads(), uvD = (a, b, c_, d) => [[a / 300, d / 1200], [b / 300, d / 1200], [b / 300, c_ / 1200], [a / 300, c_ / 1200]];
    for (let i = 0; i < n; i++) {
      const a = x0 + i * dw + 3, b = x0 + (i + 1) * dw - 3;
      doors.add([[a, -21, z1], [b, -21, z1], [b, -21, z0], [a, -21, z0]], uvD(a, b, -z1, -z0));
      const ia = a + 40, ib = b - 40, za = z0 + 52, zz = z1 - 52;
      const rect = [[ia, za], [ia, zz], [ib, zz], [ib, za]];
      add(moulding(rect, bolt, (x, z, o, h, m) => [x + o * m[0], -21 - h, z + o * m[1]], { closed: true, uvL: 300 }), mouldM('bolt', bolt, { rough: .3 }), -12);
      panels.add([[ia + 34, -23.4, zz - 34], [ib - 34, -23.4, zz - 34], [ib - 34, -23.4, za + 34], [ia + 34, -23.4, za + 34]], uvD(ia, ib, -zz, -za));
      const kx = i % 2 ? a + 20 : b - 20, kz = z1 - (z1 - z0) * .42;
      add(new THREE.SphereGeometry(8.5, 20, 14).translate(kx, -30, kz), brass, -12);
      add(new THREE.CylinderGeometry(3.4, 5.5, 9, 16).translate(kx, -25, kz), brass, -12);
    }
    add(doors.geo(), polished(doorT, { k: .52, bump: .4 }), -12);
    add(panels.geo(), polished(once('doorPanel', () => T(plankOf(256, 1024, [96, 66, 46], 23, true), { repeat: true })), { k: .55, rough: .3 }), -12);
  }
  add(recess.geo(), mat(woodBack, { k: .45, gloss: .5, rough: .35 }));
  // ---------------------------------------------------------------- the carver's and the brass founder's
  // work, only what the structure asks: dentils under the cornice, the case's number on its frieze,
  // fluted pilasters with their bases and capitals; the books themselves its ornament
  let friezeOf = null;
  {
    const carved = polished(woodLip, { k: .62, lo: .3 });
    const turned = (prof, x, y, z, m, seg = 24) => {
      const g = new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), seg);
      g.rotateX(Math.PI / 2).translate(x, y, z); add(g, m);
    };
    const disc = (x, y, z, r, m) => {                      // a rosette facing out: a dished disc and its boss
      const g = new THREE.LatheGeometry([[0, 0], [r, 0], [r * .96, .7], [r * .62, .9], [r * .55, .5], [r * .3, .8], [r * .22, 1.9], [0, 2.2]].map(([a, b]) => new THREE.Vector2(a, b)), 20);
      g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1)));
      g.translate(x, y, z); add(g, m, 3);
    };
    // dentils
    const dent = Quads();
    for (let x = -SIDE - 2; x < W + SIDE - 3; x += 9.2) dent.box([x, x + 5.2], [-13.6, -8], [top + 19.5, top + 24.9], ['y0', 'x0', 'x1', 'z0', 'z1'], uvLong);
    add(dent.geo(), carved);
    // the frieze: an inlaid running scroll between two lines, a cartouche in the middle (its words:
    // frieze, below, each case's own)
    friezeOf = (words, into) => {
    const fw = W + 2 * SIDE, fk = Math.min(4, 8000 / fw);
    const [fc, fx] = canvas(fw, 12, fk);
    fx.fillStyle = 'rgb(62,41,27)'; fx.fillRect(0, 0, fw, 12);
    fx.strokeStyle = gold(fx, 0, 0, 0, 12); fx.fillStyle = fx.strokeStyle;
    fx.lineWidth = .45; for (const y of [1.2, 10.8]) { fx.beginPath(); fx.moveTo(0, y); fx.lineTo(fw, y); fx.stroke(); }
    const cart = Math.min(150, fw * .4);
    fx.lineWidth = .7;
    fx.beginPath(); fx.roundRect(fw / 2 - cart / 2, 1.9, cart, 8.2, 1.2); fx.fillStyle = 'rgb(38,22,12)'; fx.fill(); fx.stroke();
    fx.fillStyle = gold(fx, 0, 2, 0, 10); fx.font = '6.4px Baskerville, "Songti SC", serif'; fx.textAlign = 'center'; fx.textBaseline = 'middle';
    if ('letterSpacing' in fx) fx.letterSpacing = '1.6px';
    fx.fillText(words, fw / 2, 6.3, cart - 14);
    for (const x of [fw / 2 - cart / 2 + 5, fw / 2 + cart / 2 - 5]) { fx.beginPath(); fx.arc(x, 6, 1.1, 0, 7); fx.fill(); }
    grain(fx, fw, 12, 10);
    add(Quads().add([[-SIDE, -6.3, top + 13], [W + SIDE, -6.3, top + 13], [W + SIDE, -6.3, top + 1], [-SIDE, -6.3, top + 1]]).geo(), mat(T(fc), { k: .4, lo: .45, gild: 1, gloss: .8, rough: .34 }), 3, into);
    };
    // pilasters on the fronts of the sides: fluted shafts, bases, capitals; rosettes on blocks above
    const flute = once('flute', () => {
      const [c, x] = canvas(18, 64, 6);
      x.fillStyle = 'rgb(82,56,38)'; x.fillRect(0, 0, 18, 64);
      for (const cx of [4, 9, 14]) {
        const g = x.createLinearGradient(cx - 2, 0, cx + 2, 0);
        g.addColorStop(0, 'rgba(15,6,2,.85)'); g.addColorStop(.45, 'rgba(40,20,10,.55)'); g.addColorStop(.8, 'rgba(210,150,100,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g; x.fillRect(cx - 2, 0, 4, 64);
      }
      grain(x, 18, 64, 12);
      return T(c, { repeat: true });
    });
    const shaft = Quads(), trim = Quads();
    const z0 = PLINTH - BOARD;
    const base = (z) => profile([4.2, z], [4.2, z + 5.8], 0, [3, z + 5.8], 0, bead([3, z + 5.8], [3, z + 9.4], 1.7), 0, [1.8, z + 9.4], 0, [1.8, z + 10.6], 0, hollow([1.8, z + 10.6], [0.2, z + 13]), 0, [0, z + 13]);
    const capital = (z) => profile([0, z - 16], [1.3, z - 16], 0, [1.3, z - 14.8], 0, bead([1.3, z - 14.8], [1.3, z - 12.4], 1.2), 0, [0.3, z - 12.4], 0, [0.3, z - 9.8], 0, round([0.3, z - 9.8], [4, z - 5.8]), 0, [5.2, z - 5.8], 0, [5.2, z - 0.2], 0, [0, z - 0.2]);
    const baseM = mouldM('base', base(0)), capM = mouldM('capital', capital(0));
    for (const [a, b] of [[-SIDE, 0], [W, W + SIDE]]) {
      const l = a + 2, r = b - 2, h = (top - 16) - (z0 + 13);
      shaft.add([[l, -5.4, top - 16], [r, -5.4, top - 16], [r, -5.4, z0 + 13], [l, -5.4, z0 + 13]], [[0, h / 64], [1, h / 64], [1, 0], [0, 0]]);
      shaft.box([l, r], [-5.4, -4], [z0 + 13, top - 16], ['x0', 'x1'], uvTall);
      const round_ = [[a + .6, -3], [a + .6, -5.4], [b - .6, -5.4], [b - .6, -3]];
      add(moulding(round_, base(z0), planAt), baseM);
      add(moulding(round_, capital(top), planAt), capM);
      trim.box([a - 1, b + 1], [-13.8, -6.2], [top - .2, top + 19.2], ['y0', 'x0', 'x1', 'z1'], uvTall);      // (the block in the frieze)
      const xc = (a + b) / 2;
      disc(xc, -13.9, top + 9, 4.6, brass);
      add(Quads().box([a + 1, b - 1], [-6.7, -6.2], [top - 12.2, top - 11.2]).geo(), brass, 3);
    }
    add(shaft.geo(), polished(flute, { k: .55, lo: .3, rough: .28 }));
    add(trim.geo(), carved);
    // a line of brass along the plinth
    add(Quads().box([-SIDE - 8, W + SIDE + 8], [-13.6, -13], [5, 6.4], ['y0', 'z0', 'z1']).geo(), brass, 3);
    // the top of the crown, behind its polished edge: a dust board, never finished (and out of the
    // desk lamp's reach)
    const topQuad = (x0, x1, y0, y1, z, uv) => Quads().add([[x0, y1, z], [x1, y1, z], [x1, y0, z], [x0, y0, z]], uv);
    add(topQuad(-SIDE - 20.4, W + SIDE + 20.4, -24.4, D, Ht + .15, [[0, D / 150], [(W + 2 * SIDE) / 600, D / 150], [(W + 2 * SIDE) / 600, 0], [0, 0]]).geo(), mat(once('dust', () => T(plankOf(512, 128, WOOD.map((v) => v * .5 | 0), 41, false), { repeat: true })), { k: .5, gloss: .25, rough: .55 }), 3);
  }
  // the cases of the run, side by side along the wall, each its own books' plates and its number
  const bays = cases.map((c, k) => {
    const g = new THREE.Group(); g.matrixAutoUpdate = false; g.matrix.copy(bayM(k)); g.matrixWorldNeedsUpdate = true;
    g.add(k ? furn.clone() : furn);
    caseG.add(g);
    return g;
  });
  cases.forEach((c, k) => friezeOf(multi ? `BIBLIOTHECA · ${roman(k + 1)}` : 'BIBLIOTHECA', bays[k]));
  // brass plates on the shelves' edges, naming the folders their books come from
  cases.forEach((c, k) => { for (const r of c.rows) {
    let taken = 0;
    for (const l of r.labels) {
      const text = l.text, wmm = clamp(text.length * 3.4 + 14, 30, 110), hmm = 11, x0 = Math.max(taken, clamp(l.x - 2, 2, W - wmm - 2));
      if (x0 + wmm > W - 1) continue;                  // (no room left for another)
      taken = x0 + wmm + 3;
      const [c, x] = canvas(wmm, hmm, 6);
      x.fillStyle = gold(x, 0, 0, wmm, hmm); x.fillRect(0, 0, wmm, hmm);
      x.strokeStyle = 'rgba(40,24,6,.75)'; x.lineWidth = .5; x.strokeRect(1, 1, wmm - 2, hmm - 2);
      x.fillStyle = 'rgba(32,18,4,.92)'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = '6.2px Baskerville, "Songti SC", serif'; x.fillText(text.toUpperCase(), wmm / 2, hmm / 2 + .3, wmm - 6);
      for (const sx of [3, wmm - 3]) { x.beginPath(); x.arc(sx, hmm / 2, .8, 0, 7); x.fillStyle = 'rgba(60,40,10,.8)'; x.fill(); }
      const z0 = r.floor - BOARD + 3.5;
      add(Quads().add([[x0, -5.2, z0 + hmm], [x0 + wmm, -5.2, z0 + hmm], [x0 + wmm, -5.2, z0], [x0, -5.2, z0]]).geo(), mat(T(c), { k: .3, lo: .5, metal: .7, gloss: .8, rough: .36 }), 3, bays[k]);
    }
  } });
  // soft dark where the cases meet the wall and the floor (neither sees all the room's light there)
  const runX1 = (cases.length - 1) * pitchMm + W + SIDE;
  {
    const shade = (uniforms, frag) => { const m = new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vP; ${frag}` }); materials.add(m); return m; };
    const wallAO = shade({ r: { value: new THREE.Vector4(-SIDE - 8, runX1 + 8, ROOM.floor, Ht + 8) } }, `
      uniform vec4 r;
      void main() {
        vec2 q = max(vec2(max(r.x - vP.x, vP.x - r.y), max(r.z - vP.z, vP.z - r.w)), 0.0);
        gl_FragColor = vec4(0.0, 0.0, 0.0, 0.5 * exp(-length(q) / 55.0));
      }`);
    const a = -260, b = runX1 + 260, hi = Ht + 280;
    add(Quads().add([[a, D + 1.5, hi], [b, D + 1.5, hi], [b, D + 1.5, ROOM.floor], [a, D + 1.5, ROOM.floor]]).geo(), wallAO, -13, caseG);
    const floorAO = shade({ r: { value: new THREE.Vector2(-SIDE - 10, runX1 + 10) } }, `
      uniform vec2 r;
      void main() {
        float q = length(max(vec2(max(r.x - vP.x, vP.x - r.y), -24.0 - vP.y), 0.0));
        gl_FragColor = vec4(0.0, 0.0, 0.0, 0.55 * exp(-q / 60.0));
      }`);
    const zf = ROOM.floor + 6;
    add(Quads().add([[a, D, zf], [b, D, zf], [b, -330, zf], [a, -330, zf]]).geo(), floorAO, -16, caseG);
  }
  // ---------------------------------------------------------------- the room about them (chamber.js)
  const chamber = makeChamber({ mat: dmat, T, own: (m) => { materials.add(m); return m; }, canvas, grain, gold, rng, once, LU, S, tableZ, Wv, Hv, eye0: deskEye(Wv, Hv),
    right: CASE_X + D + 3, back: Math.min(-2600, yLeft - runX1 - 300) });
  grp.add(chamber.grp);

  // ---------------------------------------------------------------- the bound books
  // (their pictures shared, their materials each book's own: lit as it stands, on a case or the desk)
  const sideTex = (title) => once('side|' + leatherOf(title), () => T(backCover(title, 2)));
  const sideMat = (title) => mat(sideTex(title), LEATHER);
  const edgeT = (title) => once('edgeT|' + leatherOf(title), () => { const t = edgeTex(leatherOf(title)); textures.add(t); return t; });
  const edgeMat = (title) => mat(edgeT(title), { k: .6, ...LEATHER });
  const leafMat = () => mat(leafEdgeTex(), { k: .5, lo: .4 });
  const hbT = (title) => once('hbT|' + ribbonHue(title), () => {
    const [c, x] = canvas(32, 4, 1), [r0, g0, b0] = ribbonHue(title);
    for (let i = 0; i < 32; i++) { x.fillStyle = i % 4 < 2 ? `rgb(${r0},${g0},${b0})` : 'rgb(222,206,170)'; x.fillRect(i, 0, 1, 4); }
    return T(c, { repeat: true, mip: false });
  });
  const hbMat = (title) => mat(hbT(title), { k: .6 });
  const cardT = (title) => once('cardT|' + ribbonHue(title), () => { const t = solidTex(ribbonHue(title).map((v) => v * .45)); textures.add(t); return t; });
  const cardEdge = (title) => mat(cardT(title), { k: .6 });
  // (drawn in the reader's px for a page of its height, as the desk's book is, at the case's scale)
  const readerPx = (m) => pageH / m.h;                 // a mm of it, in the reader's px
  function spineCanvas(e, m) {
    const k = readerPx(m), arc = Math.max(8, m.T * k * 1.09);      // (the leather round its rounded back)
    return spineArt(arc, m.H * k, e.title, { s: S / k, code: e.code, progress: e.total && e.done < e.total ? e.done / e.total : null });
  }
  // across a book, where its bookmark lies: between the leaves read and those still to read
  const cardX = (e, m, pos) => m.B + m.paper * (1 - clamp((pos - 1) / Math.max(2, e.pages), 0, 1));
  // one bound book, in its own mm (the back board at x 0, the spine's outermost at y 0, its foot at 0)
  function bookParts(e, m) {
    const g = new THREE.Group(), { T: t, B, XO, bulge, H, h, SQ, paper, w, D: Dp } = m;
    const spineQ = Quads();
    // the spine: its outer round (as shellOf: sag .17 of the chord across the boards), its raised bands
    const R = (t * t / 4 + bulge * bulge) / (2 * bulge), a = Math.asin(Math.min(1, t / 2 / R));
    const Y = new Set(); for (let j = 0; j <= 8; j++) Y.add(j / 8);
    for (const f of BANDS) for (let j = -4; j <= 4; j++) Y.add(f + j * BANDW / 4);
    const Ys = [...Y].filter((f) => f >= 0 && f <= 1).sort((p, q) => p - q), NS = 12;
    const arcAt = (f, out) => { const th = -a + 2 * a * f; return [t / 2 + (R + out) * Math.sin(th), R - (R + out) * Math.cos(th)]; };
    spineQ.grid(NS, Ys.length - 1, (i, j) => {
      const f = i / NS, v = Ys[j]; let u = 0;
      for (const fb of BANDS) { const d = Math.abs(v - fb) / BANDW; if (d < 1) u = Math.max(u, Math.cos(d * Math.PI / 2) ** 2); }
      const [x, y] = arcAt(f, BANDH * u * Math.sin(Math.PI * f) ** .6);
      return [[x, y, H * (1 - v)], [f, v]];
    });
    const spineT = T(spineCanvas(e, m));
    const spineM = mat(spineT, LEATHER);
    g.add(new THREE.Mesh(spineQ.geo(), spineM));
    // the boards: the back one (left of the spine as it stands), the front one (right)
    const sides_ = Quads(), covers = Quads(), edges = Quads();
    const uvSide = (f, p) => p.map(([, y, z]) => [(y - bulge) / XO, 1 - z / H]);
    sides_.box([0, B], [bulge, Dp], [0, H], ['x0'], uvSide);
    sides_.box([0, B], [bulge, Dp], [0, H], ['x1'], uvSide);
    sides_.box([t - B, t], [bulge, Dp], [0, H], ['x0'], uvSide);
    covers.box([t - B, t], [bulge, Dp], [0, H], ['x1'], uvSide);
    for (const x of [[0, B], [t - B, t]]) edges.box(x, [bulge, Dp], [0, H], ['y1', 'z0', 'z1'], (f, p) => p.map((_, i) => [i / 4, i < 2 ? .5 : .55]));
    const coverM = mat(sideTex(e.title), LEATHER);
    g.add(new THREE.Mesh(sides_.geo(), sideMat(e.title)), new THREE.Mesh(covers.geo(), coverM), new THREE.Mesh(edges.geo(), edgeMat(e.title)));
    // the leaves: their head, foot and fore-edge, their backs curved in the spine's round
    const leaves = Quads(), y1 = bulge + w;
    const inner = (x) => { const f = clamp((x - B) / (t - 2 * B), 0, 1), th = -a + 2 * a * f; return Math.max(.4, R - (R - .8) * Math.cos(th)); };
    const lv = (x) => x * S * 3 / 512;                      // (a leaf a texel row of leafEdgeTex)
    for (const z of [SQ, SQ + h]) leaves.grid(8, 1, (i, j) => {
      const x = B + (t - 2 * B) * i / 8, y = j ? y1 : inner(x);
      return [[x, y, z], [y * S / 240, lv(x)]];
    });
    leaves.add([[t - B, y1, SQ + h], [B, y1, SQ + h], [B, y1, SQ], [t - B, y1, SQ]], [[0, lv(t - B)], [0, lv(B)], [h * S / 240, lv(B)], [h * S / 240, lv(t - B)]]);
    g.add(new THREE.Mesh(leaves.geo(), leafMat()));
    // the headbands, a round of striped silk along the leaves' back at head and foot
    const hbs = Quads(), rr = 1;
    for (const [zc, dir] of [[SQ + h + .55, 1], [SQ - .55, -1]]) {
      hbs.grid(10, 4, (i, k) => {
        const f = .06 + .88 * i / 10, x = B * .4 + (t - .8 * B) * f, th = k / 4 * Math.PI;
        return [[x, inner(x) + .2 + rr - rr * Math.cos(th), zc + dir * (Math.sin(th) * rr - .5)], [i / 10 * t * S / 12, k / 4]];
      });
    }
    g.add(new THREE.Mesh(hbs.geo(), hbMat(e.title)));
    // the bookmark standing out of its head, at the page where reading stopped (a book read)
    const pos = where[e.id];
    let card = null;
    if (pos) {
      const bw = h * .1, bl = h * .46, th = .8;
      const shape = new THREE.Shape();
      markPath({ moveTo: (px, py) => shape.moveTo(px - bw / 2, bl / 2 - py), lineTo: (px, py) => shape.lineTo(px - bw / 2, bl / 2 - py),
        quadraticCurveTo: (c, d, px, py) => shape.quadraticCurveTo(c - bw / 2, bl / 2 - d, px - bw / 2, bl / 2 - py) }, bw, bl);
      const eg = new THREE.ExtrudeGeometry(shape, { depth: th, bevelEnabled: false, curveSegments: 8 });
      const uv = eg.attributes.uv, p = eg.attributes.position;
      for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + bw / 2) / bw, (bl / 2 - p.getY(i)) / bl);
      // (the card's face across the book, its width back into it, its head up)
      eg.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
      eg.translate(cardX(e, m, pos) - th / 2, bulge + w * .64, SQ + h + bl * .12 - bl / 2);
      const face = mat(T(markTex(bw * S * .6, bl * S * .6, e.title)), { k: .6 });
      card = new THREE.Mesh(eg, [face, cardEdge(e.title)]);
      card.userData.x = cardX(e, m, pos);
      g.add(card);
    }
    g.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.renderOrder = 4; } });
    return { g, spineM, spineT, coverM, card };
  }
  // a bundle of loose sheets: its gatherings not quite square on one another, their edges toned and
  // ragged, a title sheet on top with a corner lifting, tied round with twine and knotted, its number
  // on a slip at the front
  const twineT = () => once('twineT', () => { const [c, x] = canvas(8, 8, 1); x.fillStyle = 'rgb(112,84,52)'; x.fillRect(0, 0, 8, 8); x.fillStyle = 'rgb(170,138,94)'; for (let i = 0; i < 8; i += 2) x.fillRect(i, (i * 3) % 8, 3, 2); return T(c, { repeat: true }); });
  const BANDS_ = 8;
  const sheetT = () => once('sheetT', () => {
    const [c, x] = canvas(512, 16 * BANDS_, 1), r = rng(4242);
    for (let band = 0; band < BANDS_; band++) {
      const age = r(), base = [180 - age * 34, 160 - age * 38, 126 - age * 42];
      for (let y = 0; y < 16; y++) {
        const k = y % 2 ? .8 + r() * .14 : .95 + r() * .1;
        x.fillStyle = `rgb(${base.map((v) => Math.round(v * k))})`; x.fillRect(0, band * 16 + y, 512, 1);
        for (let i = 0; i < 6; i++) { x.fillStyle = r() < .5 ? 'rgba(90,62,30,.28)' : 'rgba(250,240,214,.35)'; x.fillRect(r() * 512, band * 16 + y, 4 + r() * 40, 1); }
      }
      x.fillStyle = 'rgba(70,45,20,.35)'; x.fillRect(0, band * 16, 512, 1);
    }
    grain(x, 512, 16 * BANDS_, 14);
    return T(c, { repeat: true, mip: true });
  });
  function sheetTex(e, m) {
    const w = m.w, h = m.h, [c, x] = canvas(w, h, 2.4), r = rng(hash(e.title + 'sheet'));
    const base = [172, 144, 106].map((v) => Math.round(v * (.94 + r() * .09)));
    x.fillStyle = `rgb(${base})`; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(140,108,58,${r() * .055})`; x.beginPath(); x.ellipse(r() * w, r() * h, 3 + r() * 22, 2 + r() * 14, r() * 3, 0, 7); x.fill(); }
    for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(122,76,32,${.1 + r() * .35})`; x.beginPath(); x.arc(r() * w, r() * h, .15 + r() ** 3 * 1.4, 0, 7); x.fill(); }   // (foxed)
    const v = x.createRadialGradient(w / 2, h / 2, w * .35, w / 2, h / 2, h * .72);
    v.addColorStop(0, 'rgba(120,84,36,0)'); v.addColorStop(1, 'rgba(112,74,28,.38)'); x.fillStyle = v; x.fillRect(0, 0, w, h);
    x.strokeStyle = 'rgba(52,34,16,.55)'; x.lineWidth = .5; x.strokeRect(w * .09, w * .09, w * .82, h - w * .18); x.lineWidth = .22; x.strokeRect(w * .105, w * .105, w * .79, h - w * .21);
    x.fillStyle = 'rgba(46,32,16,.9)'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `600 ${w * .085}px Baskerville, "Songti SC", serif`;
    const words = nameOf(e.title).split(/\s+/), lines = [''];
    for (const wd of words) { const nxt = (lines[lines.length - 1] + ' ' + wd).trim(); if (x.measureText(nxt).width > w * .72 && lines[lines.length - 1]) lines.push(wd); else lines[lines.length - 1] = nxt; }
    lines.slice(0, 5).forEach((l, i) => x.fillText(l, w / 2, h * .26 + i * w * .1, w * .76));
    // (a printer's flower, its rules, the series' number)
    x.fillStyle = 'rgba(46,32,16,.62)'; x.fillRect(w * .3, h * .6, w * .4, .45);
    x.save(); x.translate(w / 2, h * .645); for (let k = 0; k < 6; k++) { x.rotate(Math.PI / 3); x.beginPath(); x.ellipse(0, -w * .035, w * .012, w * .03, 0, 0, 7); x.fill(); } x.beginPath(); x.arc(0, 0, w * .012, 0, 7); x.fill(); x.restore();
    x.font = `${w * .065}px Baskerville, serif`; x.fillText(e.code || '', w / 2, h * .73);
    for (let y = h * .8; y < h * .87; y += 4.2) { const l = w * (.28 + r() * .16); x.fillStyle = 'rgba(60,45,25,.26)'; x.fillRect(w / 2 - l / 2, y, l, 1.1); }
    grain(x, w, h, 12);
    return T(c);
  }
  function bundleParts(e, m) {
    const g = new THREE.Group(), { w, h, t } = m, r = rng(hash(e.title + 'bundle'));
    const twine = mat(twineT(), { k: .5, lo: .45 });
    const leaves = Quads(), n = clamp(Math.round(t / 1.9), 3, 11);
    let z = 0, dx = 0, dy = 0, top = null;
    for (let i = 0; i < n; i++) {
      const dz = t / n;
      dx = clamp(dx * .4 + (r() - .5) * 2.6, -2.2, 2.2); dy = clamp(dy * .4 + (r() - .5) * 2.8, -2.4, 2.4);
      const x = [dx, w + dx], y = [dy, h + dy], zz = [z, z + dz - .14], band = Math.floor(r() * BANDS_), u0 = r();
      leaves.box(x, y, zz, ['x0', 'x1', 'y0', 'y1', 'z0'].concat(i < n - 1 ? ['z1'] : []),
        (f, p) => p.map(([px, py, pz]) => [u0 + (f[0] === 'x' ? py : px) * S / 700, (band + (f[0] === 'z' ? .3 : .08 + .84 * (pz - zz[0]) / (zz[1] - zz[0]))) / BANDS_]));
      z += dz;
      top = { x, y, z: zz[1] };
    }
    // the title sheet, its corner a little lifted
    const corner = Math.floor(r() * 4), lift = .6 + r() * 3.2, topQ = Quads();
    topQ.grid(8, 8, (i, j) => {
      const u = i / 8, v = j / 8, cu = corner & 1 ? u : 1 - u, cv = corner & 2 ? v : 1 - v;
      const k = Math.max(0, cu - .6) / .4 * Math.max(0, cv - .6) / .4;
      return [[top.x[0] + (top.x[1] - top.x[0]) * u, top.y[1] + (top.y[0] - top.y[1]) * v, top.z + .06 + lift * k * k], [u, v]];
    });
    const sheet = mat(sheetTex(e, m), { k: .45, lo: .45 });
    g.add(new THREE.Mesh(leaves.geo(), mat(sheetT(), { k: .55, lo: .35 })), new THREE.Mesh(topQ.geo(), sheet));
    // (twine: twice round across it, once along it, knotted where they cross)
    const cord = (pts) => { const path = new THREE.CurvePath(); for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(new THREE.Vector3(...pts[i - 1]), new THREE.Vector3(...pts[i]))); g.add(new THREE.Mesh(new THREE.TubeGeometry(path, 64, .5, 5), twine)); };
    const e_ = .55, zt_ = t + .35;
    for (const yb of [h * .27, h * .73]) {
      const j = (r() - .5) * 1.6;
      cord([[-2.5, yb, .2], [-2.5, yb, t - .3], [-1.6, yb, zt_], [w * .5, yb + j, zt_ + .1], [w + 1.6, yb, zt_], [w + 2.5, yb, t - .3], [w + 2.5, yb, .2]]);
    }
    cord([[w / 2, -2.7, .2], [w / 2, -2.7, t - .3], [w / 2, -1.8, zt_ + .35], [w / 2 + (r() - .5), h * .5, zt_ + .45], [w / 2, h + 1.8, zt_ + .35], [w / 2, h + 2.7, t - .3]]);
    {
      const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(.95, .42, 48, 6, 2, 3), twine); knot.position.set(w / 2, h * .27, zt_ + .9); g.add(knot);
      for (const s_ of [-1, 1]) cord([[w / 2, h * .27, zt_ + .9], [w / 2 + s_ * 5, h * .27 - 3 - r() * 3, zt_ + .5], [w / 2 + s_ * (8 + r() * 4), h * .27 - 9 - r() * 4, zt_ + .2]]);
    }
    if (e.code) {
      const lw = 22, lh = Math.max(3.4, Math.min(6, t - .4)), [c, x] = canvas(lw, lh, 8);
      x.fillStyle = 'rgb(196,175,136)'; x.fillRect(0, 0, lw, lh);
      x.strokeStyle = 'rgba(120,80,30,.5)'; x.lineWidth = .35; x.strokeRect(.5, .5, lw - 1, lh - 1);
      x.fillStyle = 'rgb(52,34,16)'; x.font = `600 ${lh * .8}px Baskerville, serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(e.code, lw / 2, lh / 2 + .15, lw - 2);
      const x0 = w * (.18 + r() * .08) - lw / 2, zc = t / 2 + (r() - .5) * .6, tip = (r() - .5) * .9;
      g.add(new THREE.Mesh(Quads().add([[x0, -3, zc + lh / 2 + tip], [x0 + lw, -3, zc + lh / 2 - tip], [x0 + lw, -3, zc - lh / 2 - tip], [x0, -3, zc - lh / 2 + tip]]).geo(), mat(T(c), { k: .3, lo: .55 })));
    }
    g.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.renderOrder = 4; } });
    return { g, sheet };
  }

  // ---------------------------------------------------------------- the books set out
  const where = { ...positions };                        // (where reading stopped in each)
  const items = [];
  cases.forEach((c, k) => c.rows.forEach((r, ri) => {
    const rb = rng(hash('row' + (k ? k + '.' : '') + ri));
    // a row partly filled: its last book leaning on the one before, resting on its lower corner
    const books = r.items.filter((it) => it.type === 'book');
    let lean = null;
    if (books.length > 2) {
      const last = books[books.length - 1], prev = books[books.length - 2];
      const free = W - MARGIN - (last.x + last.m.T), d = Math.min(26, free - 4);
      if (d > 8 && last.e.group === prev.e.group) {
        const gap = d, ang = prev.m.H >= last.m.H * Math.cos(Math.asin(gap / last.m.H)) ? Math.asin(gap / last.m.H) : Math.atan(gap / prev.m.H);
        lean = { it: last, ang };
        last.x = prev.x + prev.m.T + gap;
      }
    }
    for (const it of r.items) {
      const front = 5 + (it.type === 'book' ? (rb() - .5) * 3.2 : (rb() - .5) * 6);
      const floor = r.floor + (it.type === 'bundle' ? it.z : 0);
      const local = new THREE.Matrix4().makeTranslation(it.x, front, floor);
      if (lean?.it === it) local.multiply(new THREE.Matrix4().makeRotationY(-lean.ang));
      const base = caseM.clone().multiply(local);          // (as its case stands in the middle)
      const g = new THREE.Group();
      g.matrixAutoUpdate = false; g.matrix.copy(base); g.matrixWorldNeedsUpdate = true;
      bays[k].add(g);
      const size = it.type === 'book' ? [it.m.T, it.m.D, it.m.H] : [it.m.w, it.m.h, it.m.t];
      const box = new THREE.Box3();
      for (let j = 0; j < 8; j++) box.expandByPoint(new THREE.Vector3((j & 1) * size[0], ((j >> 1) & 1) * size[1], (j >> 2) * size[2]).applyMatrix4(base));
      items.push({ ...it, bay: k, row: ri, base, local, g, parts: null, size, box, card: it.type === 'book' && !!where[it.e.id], pull: 0, want: 0, out: 0 });
    }
  }));
  const byId = new Map(items.filter((it) => it.e.id).map((it) => [it.e.id, it]));
  const byKey = new Map(items.map((it) => [it.e.key, it]));
  // a book's models made when its case is come to (those of a long run are not all made at once, and
  // those far off are let go), or when it is on the desk
  function make(it) {
    if (it.parts) return false;
    const own = { tex: [], mat: [] };
    owner = own;
    try { it.parts = it.type === 'book' ? bookParts(it.e, it.m) : bundleParts(it.e, it.m); } finally { owner = null; }
    it.own = own; it.dressed = 0; it.g.add(it.parts.g);
    it.lit = own.mat; it.k = -1; light(it);
    return true;
  }
  function unmake(it) {
    if (!it.parts || it.desk || it.way || it.anim || it.gone || it.stand || it === hovered || it.pull || it.out || it.slide) return;
    it.g.remove(it.parts.g);
    it.parts.g.traverse((o) => o.isMesh && o.geometry.dispose());
    for (const t of it.own.tex) { t.dispose(); textures.delete(t); }
    for (const m of it.own.mat) { m.dispose(); materials.delete(m); }
    it.parts = it.own = it.lit = null; it.dressed = 0;
  }

  // ---------------------------------------------------------------- the run of cases, where one looks
  // The cases stand; the camera moved along before them, one at a time before you (shown: where it is
  // now, in cases; goal: the one asked for)
  let goal = clamp(byId.get(kit.focus)?.bay ?? 0, 0, cases.length - 1), shown = goal, vel = 0, dead = false;
  const inSight = multi ? (Wv / 2 + (W / 2 + SIDE) * scale) / (pitchMm * scale) + .1 : 1;
  // 'desk': across the desk to the window; 'case': at a case of the run; 'hearth': across to the fire.
  // vt: how far the turn from where one looked before has gone
  let view = 'desk', vfrom = null, vt = 1;
  const settled = () => shown === goal && vt >= 1;
  function inView(k) {
    if (!multi) return true;
    if (vt < 1) return k <= Math.max(shown, goal) + inSight;      // (turning: those the look passes)
    return view === 'case' ? Math.abs(k - shown) < inSight : k < inSight;
  }
  function placeBays() { bays.forEach((g, k) => { g.visible = inView(k); }); }
  // the books of the cases about one made (and the desk's); those made now, to be put on the card
  function stock(k, reach = 0) {
    const made = [];
    for (const it of items) if (!it.parts && (it.desk || Math.abs(it.bay - k) <= reach)) { make(it); place(it); made.push(it.g); }
    return made;
  }
  const idle = (f) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 2500 }) : setTimeout(f, 250));
  let waiting = false;
  function neighboursSoon() {                            // (at rest: those either side made, a few at a
    if (!multi || waiting) return;                       // time between frames; those far off let go,
    waiting = true;                                      // all but the first, seen from the desk)
    idle(() => {
      waiting = false;
      if (dead || !settled()) return;
      const made = [], t0 = performance.now();
      for (const it of items) {
        if (it.parts || (Math.abs(it.bay - goal) > 1 && it.bay)) continue;
        make(it); place(it); made.push(it.g);
        if (performance.now() - t0 > 5) break;
      }
      if (made.length) { kit.prime?.(made); neighboursSoon(); return; }
      for (const it of items) if (Math.abs(it.bay - goal) > 2 && it.bay) unmake(it);
    });
  }
  // case k brought before you: moved along to (instant: set there, as when not looked at); from far
  // off, set a case short of it and moved the last of the way
  function slideTo(k, instant = false) {
    if (!multi) return false;
    k = clamp(Math.round(k), 0, cases.length - 1);
    if (view !== 'case' && vt >= 1) instant = true;
    if (k === goal && !(instant && shown !== k)) return false;
    if (hovered && !hovered.desk && hovered.bay !== k) { hovered.want = 0; hovered = null; }
    goal = k;
    if (instant) { shown = k; vel = 0; }
    else if (Math.abs(k - shown) > 1.5) { shown = k - Math.sign(k - shown); vel = 0; }
    const made = stock(goal, 0).concat(instant ? [] : stock(Math.round(shown), 0));
    if (made.length) kit.prime?.(made);
    placeBays();
    if (instant) neighboursSoon();
    return true;
  }
  // looked elsewhere (instant: at once, as when not looking at it: the camera down on the reader)
  function go(v, instant = false) {
    if (v === view && (vt >= 1 || !instant)) return false;
    const from = instant ? null : camera();
    if (hovered && v !== view) { hovered.want = 0; hovered = null; }
    view = v; vfrom = from; vt = instant ? 1 : 0;
    if (v === 'case') { const made = stock(goal, 0); if (made.length) kit.prime?.(made); }
    placeBays();
    return true;
  }

  // ---------------------------------------------------------------- the books lying on the desk
  // Beyond the book one reads, right of the middle (the lamp stands left): flat, their spines toward
  // the reader along one line, their heads to the left, each a little askew; in two stacks when there
  // may be many. The same models as stand on the shelves (it.desk: where it lies; its place on the
  // case kept for it)
  const midX = mm(PILE_X, 0, 0).x, yPile = mm(0, PILE_Y, 0).y;
  // a shut book of m (mm) laid flat, spine toward the reader, head to the left, turned by yaw about
  // its middle, its spine's line at y0, its back board at z0
  const _B = new THREE.Matrix4(), _R = new THREE.Matrix4(), _S3 = new THREE.Matrix4().makeScale(S, S, S);
  function flat(m, cx, y0, z0, yaw) {
    _B.set(0, 0, -1, m.H / 2, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1);
    return new THREE.Matrix4().makeTranslation(cx, y0 + m.D * S / 2, z0)
      .multiply(_R.makeRotationZ(yaw)).multiply(_R.makeTranslation(0, -m.D * S / 2, 0)).multiply(_S3).multiply(_B);
  }
  const boxOf = (size, M) => {
    const box = new THREE.Box3();
    for (let k = 0; k < 8; k++) box.expandByPoint(new THREE.Vector3((k & 1) * size[0], ((k >> 1) & 1) * size[1], (k >> 2) * size[2]).applyMatrix4(M));
    return box;
  };
  // where each of the desk's books (list: {id, s}, the latest first) lies
  function deskLayout(list) {
    const at = new Map(), tops = [0, 0];                 // (mm over the table)
    const split = desk.stacks() > 1;
    const known = list.filter((b) => byId.get(b.id)?.type === 'book');
    for (let i = known.length - 1; i >= 0; i--) {        // (the one put down longest ago at the bottom)
      const it = byId.get(known[i].id), s = split && known[i].s ? 1 : 0, r = rng(hash(it.e.id + 'desk'));
      const yaw = (r() - .5) * 8 * Math.PI / 180, dx = (r() - .5) * 12, dy = r() * 7;
      const cx = midX + (split ? (s ? .5 : -.5) * SPACE * S : 0) + dx * S;
      const base = flat(it.m, cx, yPile + dy * S, tableZ + .3 + tops[s] * S, yaw);
      at.set(it.e.id, { s, level: tops[s], base, box: boxOf(it.size, base), yaw, cx });
      tops[s] += it.m.T + .35;
    }
    return { at, tops };
  }
  // the desk as list says it: each book where it lies, the others in their places on the case; with
  // animate, those that move slid or carried there (keep: one left as it is; fall: those let down by
  // one taken from under them, once it is out)
  function setDesk(list, { animate = false, keep = null, fall = false } = {}) {
    const { at } = deskLayout(list);
    const leaving = items.some((it) => it.desk && it.e.id !== keep && !at.has(it.e.id));
    for (const it of items) {
      if (it.type !== 'book' || it.e.id === keep) continue;
      const next = at.get(it.e.id) || null, was = it.desk;
      if (!next && !was) continue;
      if (next && was && next.base.equals(was.base)) continue;
      const from = worldOf(it);
      unstand(it);
      it.desk = next; it.pull = it.want = it.out = 0; it.slide = null;
      if (next) { make(it); dress(it, .62); }
      it.anim = it.way = null;
      if (animate && !it.gone) {
        const drop = fall && next && was && next.s === was.s && next.level < was.level;
        if (next && was) it.anim = { from, t: drop && leaving ? -1.3 : 0, dur: drop ? .34 : .7, fall: drop, lift: next.s !== was.s ? (next.level + 60) * S : 0 };
        // (between the desk and its place on its case, wherever that case stands along the wall)
        else { make(it); it.way = { at: way(it, from, next ? next.base : inRoom(it), !was, !next), t: 0, dur: 1.35, toDesk: !!next }; }
      }
      home(it); place(it);
    }
    deskShade();
  }
  // a book's models held where they belong: with those on the desk (or on its way), else on its case
  function home(it) { const g = it.desk || it.way ? deskG : bays[it.bay]; if (it.g.parent !== g) g.add(it.g); }
  // its place on its case; where it is now
  const inRoom = (it) => bayM(it.bay).multiply(it.base);
  const worldOf = (it) => (it.g.parent === deskG ? it.g.matrix.clone() : bayM(it.bay).multiply(it.g.matrix));
  // a book on the desk slid out toward the reader by d mm, lifted up mm
  function slide(it, d, up = 0) { it.slide = d || up ? [d, up] : null; place(it); deskShade(); }
  // a stand-in (the scene's own model of a book just put down, lying where it lies) taken away:
  // the case's model shown there again
  function standIn(it, sc) { it.stand = sc; it.gone = true; it.g.visible = false; deskShade(); }
  function unstand(it) {
    if (!it.stand) return;
    it.stand.drop(); it.stand = null; it.gone = false; it.g.visible = true;
  }

  // a way between two places of a book (matrices of its own mm), for one of them its place on the
  // case: drawn out of that straight toward the room (or slid into it so), and out from among those
  // on the desk toward the reader the same way before it is lifted (or let in among them so);
  // carried between
  const OUT = new THREE.Vector3(-1, 0, 0), NEAR = new THREE.Vector3(0, -1, 0);   // (out of a case; toward the reader)
  const midOf = (it) => new THREE.Vector3(it.m.T / 2, it.m.D / 2, it.m.H / 2);
  function poseOf(it, M) {
    const c = midOf(it).applyMatrix4(M), p = new THREE.Vector3(), q = new THREE.Quaternion(), sv = new THREE.Vector3();
    M.decompose(p, q, sv);
    return { c, q, s: sv.x };
  }
  function matrixOf(it, c, q, s) {
    return new THREE.Matrix4().compose(c, q, new THREE.Vector3(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(...midOf(it).negate().toArray()));
  }
  function way(it, A, B, slotA, slotB) {
    if (slotB && !slotA) { const back = way(it, B, A, true, false); return (u) => back(1 - u); }
    const a = poseOf(it, A), b = poseOf(it, B), H = it.m.H * S;
    const toward = (M, d) => poseOf(it, M.clone().multiply(new THREE.Matrix4().makeTranslation(0, -d, 0)));
    const out = slotA ? toward(A, it.m.D + 18) : a, inn = slotB ? b : toward(B, it.m.D + 8);
    const path = new THREE.CurvePath();
    if (slotA) path.add(new THREE.LineCurve3(a.c, out.c));
    const rise = Math.max(.45 * H, Math.abs(out.c.z - inn.c.z) * .12);
    const nA = slotA ? OUT : NEAR, nB = slotB ? OUT : NEAR;
    path.add(new THREE.CubicBezierCurve3(out.c,
      out.c.clone().addScaledVector(nA, slotA ? .7 * H : .2 * H).add(new THREE.Vector3(0, 0, slotA ? -.1 * H : rise)),
      inn.c.clone().addScaledVector(nB, .25 * H).add(new THREE.Vector3(0, 0, rise * .55)), inn.c));
    path.add(new THREE.LineCurve3(inn.c, b.c));
    const lens = path.getCurveLengths(), total = lens[lens.length - 1];
    const j0 = slotA ? lens[0] / total : 0, j1 = lens[lens.length - 2] / total;
    return (u) => {
      const k = clamp(u, 0, 1), w = clamp((k - j0) / (j1 - j0), 0, 1), e = w * w * (3 - 2 * w);
      return matrixOf(it, path.getPointAt(k), a.q.clone().slerp(b.q, e), a.s + (b.s - a.s) * e);
    };
  }

  // their shadows on the desk: dark where they touch it, and cast from the lamp (or the room's light
  // from above and left) as far as they are high
  const shades = [0, 1].map(() => {
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
      uniforms: { c: { value: new THREE.Vector2() }, he: { value: new THREE.Vector2() }, rot: { value: 0 }, h: { value: 0 }, zt: { value: tableZ }, lampS: LU.lampS },
      vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec3 vW; uniform vec2 c, he; uniform float rot, h, zt; uniform vec4 lampS;
        float rbox(vec2 p, vec2 b) { vec2 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
        void main() {
          float cs = cos(rot), sn = sin(rot);
          mat2 R = mat2(cs, -sn, sn, cs);
          float contact = 0.56 * (1.0 - smoothstep(-4.0, 4.0 + 0.06 * h, rbox(R * (vW.xy - c), he)));
          vec2 o = vec2(0.5, 0.66) * h; float k = 0.32;       // (DESK_LIGHT: cast back and to the right)
          if (lampS.w > 0.5) {
            vec3 l = vec3(lampS.x, -lampS.y, lampS.z - zt);
            o = (c - l.xy) * h / max(l.z - h, h);
            o *= min(1.0, 1.5 * h / max(length(o), 1e-3)); k = 0.46;
          }
          float soft = 5.0 + 0.4 * h;
          float cast_ = k * (1.0 - smoothstep(-soft, soft, rbox(R * (vW.xy - c - o * 0.5), he + abs(R * o) * 0.5)));
          float a = 1.0 - (1.0 - contact) * (1.0 - cast_);
          if (a < 0.004) discard;
          gl_FragColor = vec4(0.0, 0.0, 0.0, a);
        }` });
    materials.add(m);
    const q = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    q.renderOrder = -6; q.frustumCulled = false; q.visible = false;
    deskG.add(q);
    return q;
  });
  const _c = new THREE.Vector3();
  function deskShade() {
    shades.forEach((q, k) => {
      const on = items.filter((it) => it.desk && it.desk.s === k && !it.way && !it.slide && (!it.gone || it.stand));
      q.visible = !!on.length;
      if (!on.length) return;
      const low = on.reduce((a, b) => (a.desk.level < b.desk.level ? a : b));
      const h = Math.max(...on.map((it) => it.desk.level + it.m.T)) * S;
      const w = Math.max(...on.map((it) => it.m.H)) * S, d = Math.max(...on.map((it) => it.m.D)) * S;
      _c.set(low.m.T / 2, low.m.D / 2, low.m.H / 2).applyMatrix4(low.desk.base);
      const u = q.material.uniforms;
      u.c.value.set(_c.x, _c.y); u.he.value.set(w / 2 - 2, d / 2 - 2); u.rot.value = low.desk.yaw; u.h.value = h;
      const mg = 2 * h + 40;
      q.position.set(_c.x, _c.y, tableZ + .15); q.scale.set(w + 2 * mg, d + 2 * mg, 1); q.updateMatrixWorld();
    });
  }
  // the order the keys go through them: the desk's first, then case by case, shelf by shelf from the
  // top, left to right (a stack from its top down)
  const rowOf = (it) => (it.desk ? -1 : it.row);
  const bayOf = (it) => (it.desk ? -1 : it.bay);
  const _off = new THREE.Vector3(), _cc = new THREE.Vector3();
  const boxAt = (it) => it.desk?.box || (it.bay ? it.box.clone().translate(_off.set(0, -it.bay * pitch, 0)) : it.box);
  // (how far along its shelf, or across the desk)
  const along = (it) => (it.desk ? boxAt(it).getCenter(_cc).x : it.x + (it.type === 'book' ? it.m.T : it.m.w) / 2);
  const order = () => items.filter((it) => !it.gone || !it.desk).sort((a, b) => bayOf(a) - bayOf(b) || rowOf(a) - rowOf(b)
    || (a.desk ? a.desk.s - b.desk.s || b.desk.level - a.desk.level : a.x - b.x || (b.z || 0) - (a.z || 0)));

  // ---------------------------------------------------------------- shade in the case
  // (every case of a run alike: one box and its shelves in a case's mm, repeated along the run, fold)
  const uniforms = { box: [0, W, 0, D - 6], rows: L.rows.map((r) => [r.floor, r.floor + r.h]), inv: caseM.clone().invert() };

  // ---------------------------------------------------------------- where one looks from
  // A lens somewhat wide (F css px), at the eye's height standing at the desk, held level; shifted so
  // that what is looked at stands upright on the window
  const F = lensOf(Wv, Hv);
  const { top: TOP, band: BAND } = caseRoom(Wv, Hv);
  const caseCss = (Ht + PED) * scale, footY = Math.min(Hv - BAND, (TOP + Hv - BAND + caseCss) / 2);
  const caseCy = footY - caseCss / 2 - (EYE_Z - (Ht + PED) / 2) * scale;
  const hearthS = Math.min(Wv * .9 / 1600, (Hv - 60) / 1750);
  function poseFor(v, k) {
    if (v === 'case') return { eye: mm(CASE_X - F / scale, yLeft - k * pitchMm - W / 2, EYE_Z), h: Math.PI / 2, c: [Wv / 2, caseCy], f: F };
    if (v === 'hearth') return { eye: mm(ROOM.breast + F / hearthS, ROOM.hearth, EYE_Z), h: -Math.PI / 2, c: [Wv / 2, Hv * .485 - (EYE_Z - 110) * hearthS], f: F };
    // (the window across the desk; the book lying open on it near the window's foot, clear of the
    // places named along it)
    return { eye: mm(...deskEye(Wv, Hv)), h: 0, c: [Wv / 2, Math.min(Hv * .34, Hv - 58 - F * .505)], f: F };
  }
  // As one sits looking across the desk, the head goes a few centimetres after the pointer, the lens
  // shifted so that the desk and the book on it stay where they are: what lies beyond moves against the
  // window, the view out of it most, as it would (brought about without a jerk, critically damped)
  const head = { x: 0, z: 0, vx: 0, vz: 0, tx: 0, tz: 0 }, HEAD = [55, 34];      // (mm, across and up)
  function lean(nx, ny) { head.tx = clamp(nx, -1, 1) * HEAD[0]; head.tz = clamp(-ny, -1, 1) * HEAD[1]; }
  function leaned(p) {
    if (Math.abs(head.x) < .01 && Math.abs(head.z) < .01) return p;
    const eye = p.eye.clone(), r = [Math.cos(p.h), -Math.sin(p.h)], f = [Math.sin(p.h), Math.cos(p.h)], pivot = mm(0, 0, 20);
    const seen = (e) => { const d = pivot.clone().sub(e), along = d.x * f[0] + d.y * f[1]; return [(d.x * r[0] + d.y * r[1]) / along, -d.z / along]; };
    const was = seen(eye);
    eye.x += r[0] * head.x * S; eye.y += r[1] * head.x * S; eye.z += head.z * S;
    const now = seen(eye);
    return { ...p, eye, c: [p.c[0] + p.f * (was[0] - now[0]), p.c[1] + p.f * (was[1] - now[1])] };
  }
  function headStep(dt) {
    const gx = view === 'desk' ? head.tx : 0, gz = view === 'desk' ? head.tz : 0, w = 5;
    if (Math.abs(gx - head.x) < .05 && Math.abs(gz - head.z) < .05 && Math.abs(head.vx) + Math.abs(head.vz) < .5) {
      head.x = gx; head.z = gz; head.vx = head.vz = 0; return false;
    }
    for (let left = dt; left > 0; left -= .008) {           // (in short steps: steady however long the frame)
      const h = Math.min(.008, left);
      head.vx += (w * w * (gx - head.x) - 2 * w * head.vx) * h; head.x += head.vx * h;
      head.vz += (w * w * (gz - head.z) - 2 * w * head.vz) * h; head.z += head.vz * h;
    }
    return true;
  }
  // where one looks now: { eye, h (the heading, from the window's way round to the right), c (the
  // lens's middle on the window), f }
  function camera() {
    const to = view === 'desk' ? leaned(poseFor(view, shown)) : poseFor(view, shown);
    if (vt >= 1 || !vfrom) return to;
    const e = easeIO(vt), mix = (a, b) => a + (b - a) * e;
    return { eye: vfrom.eye.clone().lerp(to.eye, e), h: mix(vfrom.h, to.h), c: [mix(vfrom.c[0], to.c[0]), mix(vfrom.c[1], to.c[1])], f: Math.exp(mix(Math.log(vfrom.f), Math.log(to.f))) };
  }
  // the crystals: on the desk beyond the lamp, and on the sill (crystal.js)
  const crystals = makeCrystals({ mat: dmat, T, canvas, grain, gold, once, own: (m) => { materials.add(m); return m; }, LU, S, tableZ, Wv, Hv });
  deskG.add(crystals.grp);
  // the writing things on the wood beside the velvet (book.js: the velvet let into the desk)
  {
    const made = deskProps({ mat: dmat, T, canvas, grain, gold, rng, once, LU, own: (m) => { materials.add(m); return m; } });
    // (their shadows cast from the broad window behind, or the lamp where it stands)
    const bulb = window.Lamp?.vals().lampS;
    const lay = (thing, X, Y, yaw) => {
      const g = thing(), p = mm(X, Y, 0);
      g.matrixAutoUpdate = false;
      g.matrix.makeTranslation(p.x, p.y, p.z).multiply(new THREE.Matrix4().makeRotationZ(yaw)).multiply(new THREE.Matrix4().makeScale(S, S, S));
      g.matrixWorldNeedsUpdate = true;
      const back = g.matrix.clone().invert();
      made.shadows(g, DESK_LIGHT().transformDirection(back), bulb && new THREE.Vector3(bulb[0], -bulb[1], bulb[2]).applyMatrix4(back));
      deskG.add(g);
    };
    lay(made.letter, 650, 105, -.3);
    lay(made.inkwell, -615, 255, .35);
    lay(made.lens, -345, -85, .75);
    lay(made.teacup, ...ROOM.cup, -.62);
    for (const s of crystals.stands) lay(() => s.g, s.X, s.Y, 0);
  }

  // ---------------------------------------------------------------- an item's place, hover
  const _m = new THREE.Matrix4(), _p = new THREE.Matrix4(), _L = new THREE.Vector3();
  const ease = (t) => 1 - (1 - t) ** 3, easeIO = (t) => t * t * t * (10 + t * (6 * t - 15));   // (carried: of minimum jerk)
  function place(it) {
    const u = it.pull, target = it.desk ? it.desk.base : it.base;
    if (it.way) _m.copy(it.way.at(easeIO(clamp(it.way.t, 0, 1))));   // (carried between desk and case)
    else if (it.anim) {                                     // (sliding to where it lies or stands now)
      const t = clamp(it.anim.t, 0, 1), e = it.anim.fall ? t * t : ease(t), a = it.anim.from.elements, b = target.elements;
      _m.fromArray(a.map((v, i) => v + (b[i] - v) * e));
      if (it.anim.lift) _m.premultiply(_p.makeTranslation(0, 0, it.anim.lift * Math.sin(Math.PI * e)));
    } else _m.copy(target);
    if (it.slide) _m.multiply(_p.makeTranslation(0, -it.slide[0], 0)).premultiply(_p.makeTranslation(0, 0, it.slide[1] * S));
    if (it.out) _m.multiply(_p.makeTranslation(0, -it.out, 0));
    if (it.bob) _m.premultiply(_p.makeTranslation(0, 0, it.bob * S));
    if (it.shake > 0) _m.multiply(_p.makeTranslation(Math.sin(it.shake * 52) * 2.2 * Math.exp(-(.45 - it.shake) * 9), 0, 0));
    if (u > 0) {
      // (on the desk: slid a little toward the reader; on its shelf: drawn out by its head, tipped
      // forward on its front lower edge, then slid out)
      if (it.desk) _m.multiply(_p.makeTranslation(0, -9 * u, 0)).premultiply(_p.makeTranslation(0, 0, 1.4 * u * S));
      else if (it.type === 'book') _m.multiply(_p.makeTranslation(0, -22 * u, 0)).multiply(_p.makeRotationX(.1 * u));
      else _m.multiply(_p.makeTranslation(0, -34 * u, .6 * u));
    }
    it.g.matrix.copy(_m); it.g.matrixWorldNeedsUpdate = true;
    light(it);
    if (it.parts?.spineM) it.parts.spineM.uniforms.tint.value.setScalar(1 + .24 * Math.min(1, u));
    if (it.parts?.sheet) it.parts.sheet.uniforms.tint.value.setScalar(1 + .12 * Math.min(1, u));
  }
  // lit as it stands: on its case, by the cases' light; on the desk, the desk's; carried between,
  // turned from the one to the other
  function light(it) {
    if (!it.lit) return;
    let k = it.desk ? 0 : 1;
    if (it.way) { const e = easeIO(clamp(it.way.t, 0, 1)); k = it.way.toDesk ? 1 - e : e; }
    if (it.k === k) return;
    it.k = k;
    _L.copy(Ld).lerp(Ls, k).normalize();
    for (const m of it.lit) m.uniforms.L.value.copy(_L);
  }
  // (its front board its own, shown when it is drawn out or lies on the desk: made when first wanted)
  function dress(it, res = .4) {
    if (it.type !== 'book') return;
    make(it);
    if ((it.dressed || 0) >= res) return;
    it.dressed = res;
    const k = readerPx(it.m), c = cover(it.m.w * k, it.m.h * k, it.e.title, res * S / k);
    owner = it.own;
    try { it.parts.coverM.uniforms.map.value = T(c); } finally { owner = null; }
  }
  let hovered = null, last = 0;
  function hover(it) {
    if (hovered === it) return;
    if (hovered) hovered.want = 0;
    hovered = it;
    if (it && !it.gone) { it.want = 1; dress(it); }
  }
  // moves what is moving toward where it is wanted; true while anything still is
  function step(now) {
    const dt = Math.min(.05, Math.max(0, (now - (last || now - 16)) / 1000)); last = now;
    let busy = false, deskMoved = false;
    if (vt < 1) {                                         // (turning to look elsewhere)
      vt = Math.min(1, vt + dt / 1.05);
      if (vt >= 1) { vfrom = null; neighboursSoon(); } else busy = true;
      placeBays();
    }
    if (multi && shown !== goal) {
      // (moved along the cases: under way and brought up again without a jerk, critically damped)
      const w = 10.5;
      vel += (w * w * (goal - shown) - 2 * w * vel) * dt; shown += vel * dt;
      if (Math.abs(goal - shown) < 5e-4 && Math.abs(vel) < 6e-3) { shown = goal; vel = 0; neighboursSoon(); }
      else busy = true;
      placeBays();
    }
    if (headStep(dt)) busy = true;
    if (crystals.step(dt)) busy = true;
    for (const it of items) {
      let moved = false;
      if (it.way) { it.way.t += dt / it.way.dur; moved = deskMoved = true; if (it.way.t >= 1) { it.way = null; home(it); } busy = busy || !!it.way; }
      if (it.anim) { it.anim.t += dt / (it.anim.dur || .8); moved = true; deskMoved ||= !!it.desk; if (it.anim.t >= 1) it.anim = null; busy = busy || !!it.anim; }
      if (it.shake > 0) { it.shake = Math.max(0, it.shake - dt); moved = true; busy = busy || it.shake > 0; }
      if (Math.abs(it.want - it.pull) >= 1e-3) { it.pull += (it.want - it.pull) * (1 - Math.exp(-dt / .07)); moved = true; busy = true; }
      else if (it.pull !== it.want) { it.pull = it.want; moved = true; }
      if (moved) place(it);
    }
    if (deskMoved) deskShade();
    if (!busy) last = 0;
    return busy;
  }
  // ---------------------------------------------------------------- what is pointed at
  const _ray = new THREE.Ray(), _hit = new THREE.Vector3(), _box = new THREE.Box3();
  // the book whose box a line of sight meets first (not one being carried; on the cases, those of
  // the one before you)
  function pick(origin, dir) {
    _ray.set(origin, dir);
    let best = null, bd = Infinity;
    for (const it of items) {
      if (it.way || (!it.desk && !(view === 'case' && settled() && it.bay === goal)) || !_ray.intersectBox(boxAt(it), _hit)) continue;
      const d = _hit.distanceTo(origin);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }
  const bayBox = (k) => _box.set(_off.set(-SIDE - 24, -24, ROOM.floor), _cc.set(W + SIDE + 24, D, Ht + PED)).applyMatrix4(caseM).translate(_off.set(0, -k * pitch, 0));
  // another case of the run pointed at (one showing at a side): which
  function pickBay(origin, dir) {
    if (!multi || view !== 'case' || !settled()) return null;
    _ray.set(origin, dir);
    for (const k of [goal - 1, goal + 1]) if (k >= 0 && k < cases.length && _ray.intersectsBox(bayBox(k))) return k;
    return null;
  }
  // what of the room is pointed at: a case (which), the window, the chimney piece
  function whereAt(origin, dir) {
    const crystal = view === 'desk' ? crystals.hit(origin, dir) : null;
    if (crystal !== null) return { at: 'crystal', i: crystal };
    _ray.set(origin, dir);
    let desk_ = Infinity;                                 // (the desk's top in the way)
    if (dir.z < -1e-6) {
      const t = (tableZ - origin.z) / dir.z, p = origin.clone().addScaledVector(dir, t), D_ = ROOM.desk;
      const X = (p.x - Wv / 2) / S, Y = (p.y + Hv / 2) / S;
      if (t > 0 && X > D_.x0 && X < D_.x1 && Y > D_.y0 && Y < D_.y1) desk_ = t;
    }
    let best = null, bd = desk_;
    cases.forEach((c, k) => { if (inView(k) && _ray.intersectBox(bayBox(k), _hit)) { const d = _hit.distanceTo(origin); if (d < bd) { bd = d; best = k; } } });
    if (best !== null) return { at: 'case', bay: best };
    const w = chamber.hit(origin, dir);
    return w && desk_ === Infinity ? { at: w } : null;
  }
  const stackOf = (it) => items.filter((o) => o.type === 'bundle' && o.bay === it.bay && o.row === it.row && o.stack === it.stack);
  // how high it reaches: a stack's top, of the sheets or of the desk's books
  const topOf = (it) => (it.desk ? Math.max(...items.filter((o) => o.desk && o.desk.s === it.desk.s).map((o) => o.desk.box.max.z))
    : it.type === 'bundle' ? Math.max(...stackOf(it).map((o) => o.box.max.z)) : it.box.max.z);
  // where a book is spoken of: over it (over the whole of its stack) and under it, on its face
  function anchor(it) {
    const b = boxAt(it);
    const x = it.desk ? (b.min.x + b.max.x) / 2 : b.min.x, y = it.desk ? b.min.y : (b.min.y + b.max.y) / 2;
    return [new THREE.Vector3(x, y, topOf(it)), new THREE.Vector3(x, y, b.min.z)];
  }
  // the book next to it as the keys go: along (null at either end), or up and down (on its shelf's
  // case, or its stack)
  function neighbour(it, key) {
    const o = order();
    if (!it) return (view === 'case' ? o.find((x) => x.bay === goal && !x.desk) : view === 'desk' ? o.find((x) => x.desk) : null) || null;
    if (key === 'ArrowLeft' || key === 'ArrowRight') return o[o.indexOf(it) + (key === 'ArrowRight' ? 1 : -1)] || null;
    const dir = key === 'ArrowDown' ? 1 : -1;
    // (within a stack, up and down it first)
    if (it.type === 'bundle' || it.desk) {
      const s = it.desk ? o.filter((x) => x.desk && x.desk.s === it.desk.s) : stackOf(it).sort((a, b) => b.z - a.z);
      const k = s.indexOf(it) + dir;
      if (k >= 0 && k < s.length) return s[k];
    }
    if (it.desk) return it;
    for (let r = rowOf(it) + dir; r >= 0 && r < L.rows.length; r += dir) {
      const c = o.filter((x) => !x.desk && x.bay === it.bay && rowOf(x) === r && !x.gone);
      if (!c.length) continue;
      const zz = (x) => x.z || 0;
      return c.sort((a, b) => Math.abs(along(a) - along(it)) - Math.abs(along(b) - along(it)) || (dir > 0 ? zz(b) - zz(a) : zz(a) - zz(b)))[0];
    }
    return it;
  }
  function dispose() {
    dead = true;
    crystals.dispose();
    for (const it of items) unstand(it);
    grp.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    for (const m of materials) m.dispose();
    for (const t of textures) if (!t.keep) t.dispose();
  }
  setDesk(desk.list());
  stock(goal, 1);
  if (goal > 1) stock(0, 0);
  placeBays();
  const api = {
    grp, items, byId, byKey, uniforms, scale, pick, pickBay, whereAt, hover, step, neighbour, topOf, anchor, dispose, boxAt,
    get hovered() { return hovered; },
    // where one looks, and looking elsewhere ('desk', 'case', 'hearth'); the head gone after the
    // pointer (nx, ny: -1..1 from the window's middle)
    camera, view: () => view, go, lean, head: () => ({ ...head }),
    // (a case's front faces: the way out of it; its books' light)
    out: OUT, light: () => Ls.clone(),
    // the hour out of the window (daytime.js's phase), the time (s)
    hours(p, t) { chamber.update(p, t); crystals.light(p, t); },
    crystals,
    // the cases of the run: how many, which is before you (or on its way there), moved along
    bays: cases.length, bay: () => goal, settled, slideTo, roll: (d) => slideTo(goal + d),
    fold: () => [multi ? pitchMm : 0, 0],                  // (their shade repeated along the run)
    // what is on each (their folders), for their names
    bayName: (k) => [...new Set(cases[k].rows.flatMap((r) => r.items.map((it) => it.e.group)))].join(' · '),
    lead: () => items.find((it) => it.bay === goal && !it.desk)?.e.key,
    worldOf,
    // the cases and the room shown, or only the desk (the camera down over it: nothing of them in sight)
    showCase(on) { caseG.visible = on; chamber.grp.visible = on; },
    deskLayout, setDesk, slide, standIn, unstand(it) { unstand(it); deskShade(); }, unstandAll() { items.forEach(unstand); deskShade(); },
    midX, way, poseOf, matrixOf,
    // a book brought into view: its case before you (the desk's: looking across the desk); true if
    // the look moves
    show(it, instant = false) {
      if (it.desk || it.way?.toDesk) return go('desk', instant);
      const a = slideTo(it.bay, instant || view !== 'case');
      return go('case', instant) || a;
    },
    // a book taken away from its place (on the desk, in the hand), or back in it
    hide(id, on = true) {
      const it = byId.get(id);
      if (it) { unstand(it); it.gone = on; it.g.visible = !on; it.pull = it.want = it.out = 0; it.slide = null; place(it); if (hovered === it) hovered = null; deskShade(); }
      return it;
    },
    // a book being taken: no longer the pointer's; drawn out of its place by out mm
    release(it) { dress(it); if (hovered === it) hovered = null; it.want = it.pull; },
    drawOut(it, pull, out) { make(it); it.pull = it.want = pull; it.out = out; place(it); },
    bob(it, h) { it.bob = h; place(it); },                  // (held in the air, mm)
    // (nothing to read in it yet: it moves a little and stays)
    nudge(it) { it.shake = .45; },
    // where reading stopped in each: the bookmarks moved there
    positions(ps) {
      const at = printedAt(es, ps);
      Object.assign(where, at);
      for (const it of items) {
        const c = it.parts?.card, p = at[it.e.id];
        if (c && p) c.position.x = cardX(it.e, it.m, p) - c.userData.x;
      }
    },
    // made again while looked at: looking the same way, at the same case, each of its books from
    // where it was in the one before (a new one slid in from in front, at the side)
    from(old) {
      view = old.view(); vt = 1; vfrom = null;
      Object.assign(head, old.head());
      const lead = byKey.get(old.lead());
      goal = shown = multi ? clamp(lead ? lead.bay : old.bay(), 0, cases.length - 1) : 0; vel = 0;
      stock(goal, 0);
      for (const it of items) {
        if (!it.desk && it.bay !== goal) continue;
        const was = old.byKey.get(it.e.key), target = it.desk ? it.desk.base : it.base;
        if (was?.gone && was.type === it.type) { it.gone = true; it.g.visible = false; continue; }
        const from = was && was.type === it.type ? old.worldOf(was) : null;
        if (from && !it.desk) from.premultiply(new THREE.Matrix4().makeTranslation(0, it.bay * pitch, 0));
        const f = from || target.clone().multiply(new THREE.Matrix4().makeTranslation(170, -150, 0));
        if (!f.equals(target)) { make(it); it.anim = { from: f.clone(), t: 0 }; place(it); }
      }
      placeBays();
    },
  };
  return api;
}
