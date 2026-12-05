// The bookcase behind the desk (docs/design.md §3.2): the library in it. The books whose translation
// has begun or is done stand bound on its upper shelves, in the library's order; those still to come
// lie below them in tied stacks of loose sheets, and as each is translated it is bound and slides in
// among the others. Built in the scene's world (the window's px, y up the screen, z up off the table)
// from each book's real size: S px a mm, the case on the wall behind the desk, above the lamp.
//
// A bound book here is the shut book of the scene (book.js) made to the same measures (its boards and
// their squares, its rounded spine with the raised bands, its leaves' edges, headbands, the bookmark
// standing out of its head), so that one can be taken off the shelf and the other put in its place.
//
// Everything is built in its own mm: x across it (the case: from its inner left side; a book: its
// thickness, the back board at 0), y into it from the front, z up.
import * as THREE from './vendor/three.module.js';
import { woodCanvas, LEATHER } from './room.js?v=1796700020';
import { deskProps } from './props.js?v=1796700020';

const SIDE = 22, BOARD = 18, PLINTH = 46, CROWN = 40;           // the case's wood, mm
const CLEAR = 30, GAP = .6, GROUPGAP = 10, MARGIN = 10;         // room above the books; between them
const STACK = 12, STACKGAP = 14;                                // loose sheets: bundles to a stack
const BANDH = .85;                                              // how far a raised band stands up, mm
const FEET = 12;                                                // the case stands on turned feet on the desk
const PED = 50;                                                 // its pediment and finials, above its crown
const BAYGAP = 30;                                              // between two cases of a run, mm
const PEEK = 58;                                                // how much of the next case shows at a side, css px
const PILE_Y = 24;                                              // the desk's books: their spines along this line
const SPACE = 285;                                              // (world y), their two stacks' middles this apart, mm
// the room's light on the case (world, y into it): from above, in front of it, a little from the left
export const SHELF_LIGHT = () => new THREE.Vector3(-.35, -.75, .56).normalize();
// (what lies on the desk casts its shadows from the same window, a broad one: taken higher, its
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
// the study on the window: what is kept clear above the case (the heading) and below it (the desk
// before it, the books lying there)
export const studyRoom = (Wv, Hv) => ({ top: 66, band: clamp(Hv * .2, 140, 220) });
// the cases for the window: one, as large on it as the books can be shown with all of it in sight;
// too many books for that, a run of cases of one make side by side along the wall, on a rail: each
// with as many shelves as the window's height takes at a size to read the spines at, as wide as
// leaves the next showing at a side, one at a time in the middle. lamp(s): where it shows with s px
// to the mm
function fitWindow(es, Wv, Hv, positions, lamp) {
  const minW = Math.max(300, ...es.map((e) => (bound(e) ? bookMm(e).T : bundleMm(e).w + 6) + 2 * MARGIN));
  const { top, band } = studyRoom(Wv, Hv), room = Hv - top - band;
  // (the room across it: the window but a margin, and right of the lamp)
  const across = (s) => Math.min(Wv * .9, Wv - 14 - Math.max(Wv * .05, lamp ? lamp(s).right + 14 : 0));
  let best = null;
  for (let W = minW; W <= 1500; W += 15) {
    const L = layout(es, W, positions), h = room / (L.Ht + FEET + PED);
    let s = Math.min(Wv * .9 / (W + 2 * SIDE + 30), h);
    s = Math.min(s, across(s) / (W + 2 * SIDE + 30));
    if (!best || s > best.s + 1e-3) best = { L, s };
  }
  if (best.s >= .92) return { cases: [best.L], s: Math.min(best.s, 2.6) };
  // (as libraries shelve them: the shelves for books of the common height, the bottom one of every
  // case tall enough for the largest, the folios kept there)
  const hs = es.filter(bound).map((e) => bookMm(e).H).sort((a, b) => a - b);
  const rh = Math.ceil(Math.max(240, (hs[Math.floor((hs.length - 1) * .85)] || 0) + CLEAR));
  const rb = Math.ceil(Math.max(rh, (hs[hs.length - 1] || 0) + CLEAR));
  const tall = (n) => PLINTH + (n - 1) * (rh + BOARD) + rb + CROWN + FEET + PED;
  let n = 1;
  // (two shelves even in a low window, half as many cases; more only where the spines stay as large
  // as on a case alone)
  while (n < 6 && room / tall(n + 1) >= (n > 1 ? 1.05 : .74)) n++;
  let s = Math.min(1.35, room / tall(n));
  if (lamp) while (s > .92 && lamp(s).foot < 8) s -= .01;
  const W = Math.round(clamp((across(s) - 2 * PEEK) / s - 2 * SIDE, minW, 1150));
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

// ------------------------------------------------------------------ mouldings
// the planks they are cut from, each grown once (room.js) and kept
const planks = new Map();
const plankOf = (w, h, base, seed, vertical) => {
  const key = [w, h, base, seed, vertical].join('|');
  if (!planks.has(key)) planks.set(key, woodCanvas(w, h, base, seed, { along: vertical ? 'h' : 'w' }));
  return planks.get(key);
};
// a moulding's profile, [out, up] mm: its points, a 0 marking an arris (the light turning sharp at
// the point before it) and curves between: round (an ovolo's quarter), hollow (a cavetto's), ogee
// (an S, level at both ends), bead (a half round standing out r), hump (standing up r)
const curve = (a, b, f, n = 8) => Array.from({ length: n }, (_, i) => f(a, b, (i + 1) / n));
const round = (a, b) => curve(a, b, (a, b, t) => [a[0] + (b[0] - a[0]) * Math.sin(t * Math.PI / 2), a[1] + (b[1] - a[1]) * (1 - Math.cos(t * Math.PI / 2))]);
const hollow = (a, b) => curve(a, b, (a, b, t) => [a[0] + (b[0] - a[0]) * (1 - Math.cos(t * Math.PI / 2)), a[1] + (b[1] - a[1]) * Math.sin(t * Math.PI / 2)]);
const ogee = (a, b) => curve(a, b, (a, b, t) => [a[0] + (b[0] - a[0]) * (0.5 - 0.5 * Math.cos(t * Math.PI)), a[1] + (b[1] - a[1]) * t], 12);
const bead = (a, b, r) => curve(a, b, (a, b, t) => [a[0] + r * Math.sin(t * Math.PI), a[1] + (b[1] - a[1]) * (0.5 - 0.5 * Math.cos(t * Math.PI))], 10);
const hump = (a, b, r) => curve(a, b, (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + r * Math.sin(t * Math.PI)], 10);   // (a bead standing up)
function profile(...parts) {
  const out = [];
  for (const p of parts) {
    if (p === 0) out.push(out[out.length - 1]);
    else if (typeof p[0] === 'number') out.push(p);
    else out.push(...p);
  }
  return out;
}
const arcsOf = (pr) => pr.reduce((a, p, i) => (a.push(i ? a[i - 1] + Math.hypot(p[0] - pr[i - 1][0], p[1] - pr[i - 1][1]) : 0), a), []);
// the profile swept along a path in a plane, mitred at its corners, out to the path's right as walked;
// at(x, y, out, up, m): where a point of it is (m: the mitre there). u along it, v across it once
function moulding(path, pr, at, { closed = false, uvL = 600 } = {}) {
  const N = path.length, arcs = arcsOf(pr), total = arcs[arcs.length - 1] || 1;
  const side = (i) => { const [ax, ay] = path[i], [bx, by] = path[(i + 1) % N], l = Math.hypot(bx - ax, by - ay) || 1; return [(by - ay) / l, -(bx - ax) / l]; };
  const mitre = (i) => {
    const a = closed || i > 0 ? side((i - 1 + N) % N) : null, b = closed || i < N - 1 ? side(i) : null;
    if (!a || !b) return a || b;
    const k = 1 + a[0] * b[0] + a[1] * b[1];
    return [(a[0] + b[0]) / k, (a[1] + b[1]) / k];
  };
  const P = [], U = [], I = [];
  let along = 0;
  for (let s = 0; s < (closed ? N : N - 1); s++) {
    const a = path[s], b = path[(s + 1) % N], ma = mitre(s), mb = mitre((s + 1) % N), len = Math.hypot(b[0] - a[0], b[1] - a[1]), base = P.length / 3;
    pr.forEach(([o, h], k) => { P.push(...at(a[0], a[1], o, h, ma), ...at(b[0], b[1], o, h, mb)); U.push(along / uvL, arcs[k] / total, (along + len) / uvL, arcs[k] / total); });
    for (let k = 0; k < pr.length - 1; k++) {
      if (arcs[k + 1] === arcs[k]) continue;
      const q = base + 2 * k;
      I.push(q, q + 1, q + 3, q, q + 3, q + 2);
    }
    along += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I); g.computeVertexNormals();
  return g;
}
// round a case's front and sides, its profile standing out of them
const planAt = (x, y, o, h, m) => [x + o * m[0], y + o * m[1], h];
// a picture of what a moulding is cut from, darkened in its hollows (where the room's light does not
// reach round), laid along v as the profile runs
function hollowed(src, pr, deep = 0.2) {
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d'); x.drawImage(src, 0, 0);
  const arcs = arcsOf(pr), total = arcs[arcs.length - 1] || 1;
  const at = (s) => { s = clamp(s, 0, total); let i = 1; while (i < arcs.length - 1 && arcs[i] < s) i++; const t = arcs[i] > arcs[i - 1] ? (s - arcs[i - 1]) / (arcs[i] - arcs[i - 1]) : 0; return [0, 1].map((k) => pr[i - 1][k] + (pr[i][k] - pr[i - 1][k]) * t); };
  for (let j = 0; j < c.height; j++) {
    const s = (j + 0.5) / c.height * total, o = at(s)[0], dk = clamp((Math.max(at(s - 2)[0], at(s - 4)[0]) + Math.max(at(s + 2)[0], at(s + 4)[0])) / 2 - o, 0, 3) * deep;
    if (dk > 0.01) { x.fillStyle = `rgba(8,3,1,${Math.min(0.62, dk)})`; x.fillRect(0, j, c.width, 1); }
  }
  return c;
}

// ------------------------------------------------------------------ geometry
// quads gathered into one geometry (a face each: its corners round it, and where they are on its
// picture)
function Quads() {
  const P = [], U = [], I = [];
  return {
    add(p, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const n = P.length / 3;
      for (let i = 0; i < 4; i++) { P.push(...p[i]); U.push(...uv[i]); }
      I.push(n, n + 1, n + 2, n, n + 2, n + 3);
      return this;
    },
    // a box x0..x1, y0..y1, z0..z1; faces picked by name: x0 x1 y0 y1 z0 z1; uv(face) -> its corners'
    box([x0, x1], [y0, y1], [z0, z1], faces = ['x0', 'x1', 'y0', 'y1', 'z0', 'z1'], uv) {
      const F = {
        x0: [[x0, y1, z1], [x0, y0, z1], [x0, y0, z0], [x0, y1, z0]],
        x1: [[x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0]],
        y0: [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]],
        y1: [[x1, y1, z1], [x0, y1, z1], [x0, y1, z0], [x1, y1, z0]],
        z0: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]],
        z1: [[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]],
      };
      for (const f of faces) this.add(F[f], uv?.(f, F[f]));
      return this;
    },
    grid(nu, nv, at) {                                   // at(i, j) -> [p, uv], (nu + 1) x (nv + 1)
      const n = P.length / 3;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const [p, uv] = at(i, j); P.push(...p); U.push(...uv); }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const a = n + j * (nu + 1) + i, b = a + nu + 1;
        I.push(a, a + 1, b + 1, a, b + 1, b);
      }
      return this;
    },
    geo() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      g.setIndex(I); g.computeVertexNormals();
      return g;
    },
  };
}

// ------------------------------------------------------------------ the shelf
export function makeShelf(kit, es, view) {
  const { litMat, texOf, canvas, grain, gold, leatherOf, ribbonHue, hash, rng, spineArt, cover, backCover, pageH,
    edgeTex, solidTex, leafEdgeTex, markPath, markTex, BANDS, BANDW, S, tableZ, desk, LU, D: camD } = kit;
  const positions = printedAt(es, kit.positions);
  const { Wv, Hv } = view;
  const yFront = -Hv / 2 + 430 * S;
  // the desk lamp stands where it stands, left of the case (lamp.js): the case set to the right of
  // its shade, as far as the window has room, and a little smaller if need be
  const lamp = window.Lamp?.extent?.();
  const lampShows = lamp && ((s) => {
    const x = (X, Y) => Wv / 2 + (X - Wv / 2) / (S / s + (Y - yFront) / camD);
    return { foot: x(lamp.left, lamp.footY), right: x(lamp.right, lamp.y) };
  });
  const { cases, s: fit } = fitWindow(es, Wv, Hv, positions, lampShows);
  const L = cases[0], multi = cases.length > 1;          // (L: any of them: all alike but their books)
  let scale = fit, shift = 0;
  if (lamp && multi) shift = Math.max(0, (lampShows(scale).right + 14 + Wv - 14) / 2 - Wv / 2);   // (midway right of it)
  else if (lamp) {
    const half = L.Wsh / 2 + SIDE + 14;
    for (;;) {
      const need = lampShows(scale).right + 14 - (Wv / 2 - half * scale), room = Wv / 2 - 14 - half * scale;
      shift = clamp(need, 0, Math.max(0, room));
      if (need <= room + 1 || scale < fit * .87) break;
      scale *= .985;
    }
  }
  const Ls = SHELF_LIGHT();
  const textures = new Set(), materials = new Set();
  let owner = null;                                     // (a book's own, let go with it: make, below)
  const T = (src, o) => { const t = texOf(src, o); textures.add(t); owner?.tex.push(t); return t; };
  const mat = (tex, o = {}) => { const m = litMat(tex, { k: .55, lo: .3, side: THREE.DoubleSide, ...o }); m.uniforms.L.value.copy(Ls); materials.add(m); owner?.mat.push(m); return m; };
  const shared = new Map();
  const once = (k, f) => { if (!shared.has(k)) { const was = owner; owner = null; shared.set(k, f()); owner = was; } return shared.get(k); };

  // where it stands: on the desk behind the open book, against the wall, in the middle of the window,
  // on its feet
  const X0 = Wv / 2 - L.Wsh * S / 2 + shift * S / scale, zb = tableZ + FEET * S;
  const yWall = yFront + L.depth * S + 2;
  // (the case and what is on its shelves; what lies on the desk, shown there as well when the camera
  // is down over it. furn: a case's own wood and brass and shadows, made once, one of it to each
  // case of a run)
  const grp = new THREE.Group(), caseG = new THREE.Group(), deskG = new THREE.Group(), furn = new THREE.Group();
  grp.add(caseG, deskG);
  const caseM = new THREE.Matrix4().makeTranslation(X0, yFront, zb).scale(new THREE.Vector3(S, S, S));
  const world = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(caseM);
  const add = (geo, m, order = 2, parent = furn, matrix = caseM) => {
    const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = order;
    o.matrixAutoUpdate = false; o.matrix.copy(matrix); o.matrixWorldNeedsUpdate = true;
    parent.add(o); return o;
  };

  // ---------------------------------------------------------------- wood, wall, brass
  // a plate out of a botany (w x h mm): an engraving in sepia on toned paper, its name under it
  const botanyPlate = (kind, w, h) => {
    const [c, x] = canvas(w, h, 4), r = rng(kind.length * 977 + kind.charCodeAt(0));
    x.fillStyle = 'rgb(203,187,152)'; x.fillRect(0, 0, w, h);
    const m = Math.min(w, h) * .075;
    x.strokeStyle = 'rgba(90,64,34,.7)'; x.lineWidth = .45; x.strokeRect(m, m, w - 2 * m, h - 2 * m); x.lineWidth = .2; x.strokeRect(m + 1.4, m + 1.4, w - 2 * m - 2.8, h - 2 * m - 2.8);
    const ink = 'rgba(70,46,24,.85)', wash = (a) => `rgba(120,96,50,${a})`;
    x.strokeStyle = ink; x.lineCap = 'round';
    const capH = h * .13, H0 = h - m - capH, W0 = w - 2 * m;
    const leaf = (px, py, a, l, wd, fill) => {
      x.save(); x.translate(px, py); x.rotate(a);
      x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(l * .3, -wd, l * .75, -wd * .7, l, 0); x.bezierCurveTo(l * .75, wd * .7, l * .3, wd, 0, 0);
      x.fillStyle = fill; x.fill(); x.lineWidth = .22; x.stroke();
      x.beginPath(); x.moveTo(0, 0); x.lineTo(l * .86, 0); x.stroke();
      for (let t = .2; t < .75; t += .14) for (const s of [-1, 1]) { x.beginPath(); x.moveTo(l * t, 0); x.lineTo(l * (t + .13), s * wd * .52 * Math.sin(Math.PI * (t + .13))); x.stroke(); }
      x.restore();
    };
    if (kind === 'wheat') {
      for (let k = 0; k < 5; k++) {
        const base = [w / 2 + (k - 2) * 1.4, H0], tip = [w / 2 + (k - 2) * W0 * .17 + (r() - .5) * 4, m + h * .08 + Math.abs(k - 2) * h * .05];
        const ctl = [w / 2 + (k - 2) * W0 * .02, h * .46];
        const at = (t) => [0, 1].map((i) => (1 - t) ** 2 * base[i] + 2 * t * (1 - t) * ctl[i] + t * t * tip[i]);
        x.lineWidth = .55; x.beginPath(); x.moveTo(...base); x.quadraticCurveTo(...ctl, ...tip); x.stroke();
        const [ax, ay] = at(.86), [bx, by] = at(1), ang = Math.atan2(by - ay, bx - ax);
        for (let j = 0; j < 9; j++) {
          const t = .68 + j * .036, p = at(t), s = j % 2 ? 1 : -1;
          x.save(); x.translate(...p); x.rotate(ang + s * .45); x.beginPath(); x.ellipse(2.4, 0, 2.6, 1.05, 0, 0, 7); x.fillStyle = wash(.35); x.fill(); x.lineWidth = .22; x.stroke();
          x.beginPath(); x.moveTo(4.8, 0); x.quadraticCurveTo(9, -s * 1, 13 + r() * 3, -s * (2 + r() * 2)); x.stroke(); x.restore();
        }
        if (k !== 2) { const p = at(.3 + r() * .12); leaf(...p, ang + (k < 2 ? -1 : 1) * (.55 + r() * .3), h * .24, 1.9, wash(.2)); }
      }
      x.lineWidth = .8; for (let i = 0; i < 3; i++) { x.beginPath(); x.ellipse(w / 2, H0 - h * .08 - i * 1.2, 7, 1.6, .06 * i, 0, 7); x.stroke(); }
    } else if (kind === 'fern') {
      for (const [bx, len, lean] of [[w / 2, H0 - m - h * .05, .03], [w / 2 - W0 * .08, H0 * .5, -.42], [w / 2 + W0 * .08, H0 * .46, .46]]) {
        const at = (t) => [bx + Math.sin(lean * (1 + t)) * len * t, H0 - Math.cos(lean * (1 + t)) * len * t];
        x.lineWidth = .6; x.beginPath(); for (let i = 0; i <= 30; i++) { const p = at(i / 30); i ? x.lineTo(...p) : x.moveTo(...p); } x.stroke();
        for (let i = 3; i < 24; i++) {
          const t = i / 25, p = at(t), q = at(t + .02), a = Math.atan2(q[1] - p[1], q[0] - p[0]), L2 = W0 * .26 * Math.sin(Math.PI * Math.min(1, t * .92 + .08)) * (len / (H0 * .9));
          for (const s of [-1, 1]) leaf(...p, a + s * 1.15, L2, L2 * .13, wash(.22));
        }
      }
    } else {                                              // an oak spray: lobed leaves, acorns
      x.lineWidth = .8; x.beginPath(); x.moveTo(m + 4, H0 - 3); x.quadraticCurveTo(w * .4, H0 * .45, w - m - 6, h * .3); x.stroke();
      const oak = (px, py, a, l) => {
        x.save(); x.translate(px, py); x.rotate(a); x.beginPath(); x.moveTo(0, 0);
        for (const s of [-1, 1]) { const pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24, wd = l * .27 * Math.sin(Math.PI * t) * (1 + .34 * Math.sin(t * 22)); pts.push([l * t, s * wd]); } if (s > 0) pts.reverse(); for (const p of pts) x.lineTo(...p); }
        x.closePath(); x.fillStyle = wash(.26); x.fill(); x.lineWidth = .24; x.stroke(); x.beginPath(); x.moveTo(0, 0); x.lineTo(l * .9, 0); x.stroke(); x.restore();
      };
      const at = (t) => [(1 - t) ** 2 * (m + 4) + 2 * t * (1 - t) * w * .4 + t * t * (w - m - 6), (1 - t) ** 2 * (H0 - 3) + 2 * t * (1 - t) * H0 * .45 + t * t * h * .3];
      [[.22, -1.9], [.38, .35], [.52, -1.5], [.66, .55], [.8, -1.2], [.98, -.3]].forEach(([t, a]) => oak(...at(t), a, h * .3));
      for (const t of [.45, .72]) { const p = at(t); x.beginPath(); x.moveTo(...p); x.lineTo(p[0] + 4, p[1] + 7); x.stroke(); x.beginPath(); x.ellipse(p[0] + 5, p[1] + 11, 2.6, 4, -.3, 0, 7); x.fillStyle = wash(.55); x.fill(); x.stroke(); x.beginPath(); x.ellipse(p[0] + 4.2, p[1] + 8, 3.2, 1.9, -.3, 0, 7); x.fillStyle = wash(.8); x.fill(); x.stroke(); }
    }
    x.fillStyle = 'rgba(62,40,20,.9)'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `italic ${Math.min(capH * .42, w * .075)}px Baskerville, "Songti SC", serif`;
    x.fillText({ wheat: 'Triticum aestivum', fern: 'Dryopteris filix-mas', oak: 'Quercus robur' }[kind], w / 2, h - m - capH * .46, W0 - 4);
    const v = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * .3, w / 2, h / 2, Math.max(w, h) * .75);
    v.addColorStop(0, 'rgba(120,80,30,0)'); v.addColorStop(1, 'rgba(100,64,24,.35)'); x.fillStyle = v; x.fillRect(0, 0, w, h);
    grain(x, w, h, 16);
    return c;
  };
  const WOOD = [84, 40, 22];                           // (a red mahogany)
  const wood = once('wood', () => T(plankOf(1024, 256, WOOD, 5, false), { repeat: true }));
  const woodV = once('woodV', () => T(plankOf(256, 1024, WOOD.map((v) => v * .94 | 0), 9, true), { repeat: true }));
  const woodBack = once('woodBack', () => T(plankOf(192, 768, WOOD.map((v) => v * .5 | 0), 13, true), { repeat: true }));
  const woodLip = once('woodLip', () => T(plankOf(768, 64, [108, 55, 30], 21, false), { repeat: true }));
  const VARNISH = { gloss: 1, rough: .3, f0: .045 };     // (french polished)
  const polished = (tex, o = {}) => mat(tex, { ...VARNISH, ...o });
  // a moulding of the case: its own plank, darkened in its hollows
  const mouldM = (key, pr, o = {}) => once('mould|' + key, () => polished(T(hollowed(plankOf(768, 96, [104, 50, 28], 27, false), pr), { repeat: true }), { k: .6, lo: .32, rough: .24, ...o }));
  // (the grain repeated every 600 mm along it, 150 across)
  const uvLong = (f, p) => p.map(([x, y, z]) => (f === 'z0' || f === 'z1' ? [x / 600, y / 150] : f[0] === 'y' ? [x / 600, z / 150] : [y / 600, z / 150]));
  const uvTall = (f, p) => p.map(([x, y, z]) => (f[0] === 'x' ? [y / 150, z / 600] : f[0] === 'y' ? [x / 150, z / 600] : [x / 150, y / 600]));
  const W = L.Wsh, D = L.depth, Ht = L.Ht;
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
  // its feet, turned buns under its corners; of a run, brass wheels in forks of mahogany on a brass
  // rail along the desk's back, the cases rolled along it
  if (!multi) {
    const bun = [[0, 0], [11, 0], [14.5, 2.2], [15, 5.5], [13, 8.6], [8.5, 10], [8.5, 11], [10, 11.4], [10, FEET], [0, FEET]];
    const m = polished(woodLip, { k: .6, lo: .3 });
    for (const x of [-SIDE + 10, W + SIDE - 10]) for (const y of [8, D - 22]) {
      const g = new THREE.LatheGeometry(bun.map(([r, h]) => new THREE.Vector2(r, h)), 24);
      g.rotateX(Math.PI / 2).translate(x, y, -FEET);
      add(g, m);
    }
  } else {
    const gilt_ = once('gilt', () => { const [c, x] = canvas(64, 64, 2); x.fillStyle = gold(x, 0, 0, 64, 64); x.fillRect(0, 0, 64, 64); grain(x, 64, 64, 12); return T(c, { repeat: true }); });
    const wheel = mat(gilt_, { k: .42, lo: .45, gloss: 1, rough: .26, metal: 1 }), fork = polished(woodLip, { k: .6, lo: .3 });
    const R_ = 5.2, zr = -FEET + 1.8;
    for (const x of [-SIDE + 13, W + SIDE - 13]) {
      add(new THREE.CylinderGeometry(R_, R_, 3.2, 32).translate(x, 1.2, zr + R_), wheel, 3);
      add(new THREE.TorusGeometry(R_ - .5, .45, 8, 32).rotateX(Math.PI / 2).translate(x, -.45, zr + R_), wheel, 3);
      add(new THREE.CylinderGeometry(1.3, 1.3, 7.2, 16).translate(x, 1.2, zr + R_), wheel, 3);
      add(Quads().box([x - 2.4, x + 2.4], [-2.4, -1.2], [zr + R_ - 1.8, -2.4], undefined, uvLong).box([x - 2.4, x + 2.4], [3.6, 4.8], [zr + R_ - 1.8, -2.4], undefined, uvLong).box([x - 8, x + 8], [-3.4, 7], [-2.4, 0], undefined, uvLong).geo(), fork);
    }
    // (the rail: a bar of brass laid along, past the window either side, its top rounded)
    const bar = new THREE.CylinderGeometry(1.15, 1.15, 6 * Wv / S, 20).rotateZ(Math.PI / 2).translate(W / 2, 1.2, -FEET + .65);
    add(bar, wheel, 2, caseG);
    add(Quads().box([W / 2 - 3 * Wv / S, W / 2 + 3 * Wv / S], [-1.4, 3.8], [-FEET - .2, -FEET + .2], ['z1', 'y0'], uvLong).geo(), mat(gilt_, { k: .35, lo: .35, gloss: .7, rough: .4, metal: .8 }), 2, caseG);
  }
  add(recess.geo(), mat(woodBack, { k: .45, gloss: .5, rough: .35 }));
  // ---------------------------------------------------------------- the carver's and the brass founder's
  // work: dentils under the cornice, a gilt-inlaid frieze, fluted pilasters with capitals and brass
  // rosettes, a broken pediment with its volutes and an urn, turned finials at the corners
  let friezeOf = null;
  {
    const gilt = once('gilt', () => { const [c, x] = canvas(64, 64, 2); x.fillStyle = gold(x, 0, 0, 64, 64); x.fillRect(0, 0, 64, 64); grain(x, 64, 64, 12); return T(c, { repeat: true }); });
    const brass = mat(gilt, { k: .42, lo: .5, gloss: 1, rough: .3, metal: 1 }), carved = polished(woodLip, { k: .62, lo: .3 });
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
    fx.fillStyle = 'rgb(52,28,15)'; fx.fillRect(0, 0, fw, 12);
    fx.strokeStyle = gold(fx, 0, 0, 0, 12); fx.fillStyle = fx.strokeStyle;
    fx.lineWidth = .45; for (const y of [1.2, 10.8]) { fx.beginPath(); fx.moveTo(0, y); fx.lineTo(fw, y); fx.stroke(); }
    const cart = Math.min(150, fw * .4);
    fx.lineWidth = .55;
    for (const [a, b, d] of [[8, fw / 2 - cart / 2 - 4, 1], [fw - 8, fw / 2 + cart / 2 + 4, -1]]) {
      for (let x = a; d * (b - x) > 14; x += 15 * d) {      // volutes and leaves, running toward the middle
        fx.beginPath(); fx.moveTo(x, 6); fx.bezierCurveTo(x + 3 * d, 1.6, x + 10 * d, 2.2, x + 9.5 * d, 5.6); fx.bezierCurveTo(x + 9.2 * d, 7.8, x + 6.4 * d, 7.6, x + 6.8 * d, 5.8); fx.stroke();
        fx.beginPath(); fx.moveTo(x + 6 * d, 6.4); fx.bezierCurveTo(x + 9 * d, 10.6, x + 13 * d, 10, x + 15 * d, 6); fx.stroke();
        fx.beginPath(); fx.ellipse(x + 12.2 * d, 4, 1.9, .8, -.6 * d, 0, 7); fx.fill();
      }
    }
    fx.lineWidth = .7;
    fx.beginPath(); fx.ellipse(fw / 2, 6, cart / 2, 4.6, 0, 0, 7); fx.fillStyle = 'rgb(38,20,10)'; fx.fill(); fx.stroke();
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
      x.fillStyle = 'rgb(88,50,29)'; x.fillRect(0, 0, 18, 64);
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
      disc(xc, -13.9, top + 9, 6, brass);
      disc(xc, -9.6, top - 7.8, 2.4, brass);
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
    // the pediment: two swan necks rising to their volutes, an urn between them on its pedestal; a
    // rounded moulding along the rise, the tympanum of mahogany with a gilt arabesque, and its
    // shadow on the top behind it
    const pw = Math.min(W * .66, 430), mid = W / 2, hv = 29, zk = 1.3;     // (zk: how tall it stands)
    const mahogany = polished(once('mahogany', () => T(plankOf(768, 192, [104, 42, 22], 31, false), { repeat: true })), { k: .5, lo: .35, rough: .26 });
    const bez = (pts, n) => new THREE.CubicBezierCurve(...pts.map(([x, z]) => new THREE.Vector2(x, z))).getPoints(n);
    const rise = (d) => [...bez([[d * pw / 2, 0], [d * pw * .38, 1], [d * pw * .33, 10], [d * pw * .26, 17]], 20),
      ...bez([[d * pw * .26, 17], [d * pw * .19, 25], [d * pw * .14, hv + 7], [d * 20, hv + 6]], 20).slice(1),
      ...Array.from({ length: 40 }, (_, i) => { const t = (i + 1) / 40, a = Math.PI / 2 + t * Math.PI * 2.1, r = 6 - 3.8 * t; return new THREE.Vector2(d * (20 + r * Math.cos(a)), hv + r * Math.sin(a)); })];
    for (const d of [-1, 1]) {
      const s = new THREE.Shape();
      s.moveTo(d * pw / 2, 0);
      s.bezierCurveTo(d * pw * .38, 1, d * pw * .33, 10, d * pw * .26, 17);
      s.bezierCurveTo(d * pw * .19, 25, d * pw * .14, hv + 7, d * 20, hv + 6);
      s.absarc(d * 20, hv, 6, Math.PI / 2, d > 0 ? Math.PI * 1.5 : -Math.PI / 2, d < 0);
      s.bezierCurveTo(d * pw * .12, hv - 7, d * pw * .17, 8, d * pw * .2, 6);
      s.bezierCurveTo(d * pw * .22, 4.5, d * pw * .26, 0, d * pw * .3, 0);
      s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 7, bevelEnabled: true, bevelThickness: 1.1, bevelSize: .9, bevelSegments: 2, curveSegments: 20 });
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 600, uv.getY(i) / 150);
      g.rotateX(Math.PI / 2).scale(1, 1, zk).translate(mid, -12, Ht);
      add(g, mahogany);
      const along = (dz, y) => new THREE.CatmullRomCurve3(rise(d).map((p) => new THREE.Vector3(mid + p.x, y, Ht + p.y * zk + dz)), false, 'centripetal');
      add(new THREE.TubeGeometry(along(.6, -17.5), 140, 2.3, 10), carved);
      add(new THREE.TubeGeometry(along(-2.4, -20.5), 140, .55, 6), brass, 3);
      disc(mid + d * 20, -20.4, Ht + hv * zk, 4.2, brass);
    }
    add(Quads().box([mid - pw * .3, mid + pw * .3], [-20.6, -20], [Ht + .4, Ht + 1.4], ['y0', 'z0', 'z1']).geo(), brass, 3);
    {                                                       // the arabesque, painted in gold on both necks
      const qh = hv + 8, k = 5, [c, x] = canvas(pw, qh, k);
      x.strokeStyle = gold(x, 0, 0, 0, qh); x.fillStyle = x.strokeStyle; x.lineCap = 'round';
      const leaf = (px, pz, a, l) => { x.save(); x.translate(px, pz); x.rotate(a); x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(l * .45, -l * .42, l, -l * .08); x.quadraticCurveTo(l * .5, l * .12, 0, 0); x.fill(); x.restore(); };
      for (const d of [-1, 1]) {
        const P = (px, pz) => [pw / 2 + d * px, qh - pz];
        const stem = new THREE.CubicBezierCurve(...[[pw * .37, 2.6], [pw * .24, 5], [pw * .2, 22], [pw * .075, hv - .5]].map(([a, b]) => new THREE.Vector2(a, b)));
        x.lineWidth = .8; x.beginPath(); stem.getPoints(30).forEach((p, i) => { const q = P(p.x, p.y); i ? x.lineTo(...q) : x.moveTo(...q); }); x.stroke();
        for (let i = 0; i < 6; i++) {
          const t = .1 + i * .14, p = stem.getPoint(t), tg = stem.getTangent(t), q = P(p.x, p.y), dir = Math.atan2(-tg.y, d * tg.x);
          leaf(q[0], q[1], dir + (i % 2 ? 1 : -1) * d * .85, 7.5 - i * .6);
        }
        const e = stem.getPoint(1), q = P(e.x, e.y);
        x.lineWidth = .6; x.beginPath(); for (let i = 0; i <= 30; i++) { const t = i / 30, a = t * 4.4, r = 4.2 * (1 - t * .8); const px = q[0] - d * (r * Math.sin(a)), py = q[1] + (4.2 - r * Math.cos(a)); i ? x.lineTo(px, py) : x.moveTo(px, py); } x.stroke();
        const s0 = stem.getPoint(0), q0 = P(s0.x, s0.y); x.beginPath(); x.arc(q0[0], q0[1], 1.1, 0, 7); x.fill();
      }
      add(Quads().add([[mid - pw / 2, -20.25, Ht + qh * zk], [mid + pw / 2, -20.25, Ht + qh * zk], [mid + pw / 2, -20.25, Ht], [mid - pw / 2, -20.25, Ht]]).geo(), mat(T(c), { k: .4, lo: .45, gild: 1, gloss: .9, rough: .3 }), 3);
    }
    {                                                       // its shadow, as the room's light casts it back onto the top
      const Ls_ = SHELF_LIGHT(), sx = -Ls_.x / Ls_.z, sy = -Ls_.y / Ls_.z;
      const x0 = -pw / 2 - 8, x1 = pw / 2 + 36, deep = 58, k = 3, [c, x] = canvas(x1 - x0, deep, k);
      const P = (px, pz) => [px + sx * pz * zk - x0, deep - sy * pz * zk];
      x.filter = 'blur(' + 2 * k + 'px)'; x.fillStyle = 'rgba(8,4,2,.62)';
      for (const d of [-1, 1]) {
        x.beginPath(); rise(d).forEach((p, i) => { const q = P(p.x, p.y); i ? x.lineTo(...q) : x.moveTo(...q); });
        x.lineTo(...P(d * pw * .2, 6)); x.lineTo(...P(d * pw * .3, 0)); x.closePath(); x.fill();
      }
      x.beginPath(); for (const [px, pz] of [[-11, 0], [-8, 14], [-9, 22], [-2, 30], [0, 43], [2, 30], [9, 22], [8, 14], [11, 0]]) x.lineTo(...P(px, pz)); x.fill();
      add(topQuad(mid + x0, mid + x1, -14, -14 + deep, Ht + .4).geo(), mat(T(c), { k: 0, lo: 1 }), 4);
    }
    add(Quads().box([mid - 11, mid + 11], [-21, -9], [Ht, Ht + 7], undefined, uvLong).box([mid - 7.5, mid + 7.5], [-19, -11], [Ht + 7, Ht + 14], undefined, uvLong).geo(), carved);
    turned([[0, 0], [6.5, 0], [5.6, 1.6], [2.4, 3], [2.2, 5.5], [5.5, 7], [8.2, 11], [8, 14], [5, 17], [2.6, 18.6], [3.6, 20], [3.4, 21], [1.5, 22.4], [2.6, 25], [2.2, 27], [.9, 29], [1.5, 31], [0, 33]], mid, -15, Ht + 14, brass, 28);
    // the corners: turned finials on their blocks
    for (const x of [-SIDE, W + SIDE]) {
      add(Quads().box([x - 9, x + 9], [-25, -7], [Ht, Ht + 6], undefined, uvLong).geo(), carved);
      turned([[0, 0], [7, 0], [5, 2], [2.8, 3], [3, 5], [6.5, 8], [6.8, 11], [4.2, 14], [1.8, 15], [2.8, 17], [1.2, 19.5], [0, 22]], x, -16, Ht + 6, carved);
      turned([[0, 0], [2.4, .4], [2.9, 2.4], [1.6, 4.4], [0, 5]], x, -16, Ht + 27, brass, 16);
    }
  }
  // the cases of the run, side by side along the wall, each its own books' plates and its number
  const bays = cases.map((c, k) => {
    const g = new THREE.Group(); g.matrixAutoUpdate = false;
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
  // the wall behind it: papered, a Victorian damask, its ogee lattice and palmettes picked out in
  // a gold that catches the light only a little
  const paper = once('wallpaper', () => {
    const tw = 120, th = 168, [c, x] = canvas(tw, th, 3);
    x.fillStyle = 'rgb(30,41,39)'; x.fillRect(0, 0, tw, th);
    for (let i = 0; i < tw; i += 4) { x.fillStyle = i % 8 ? 'rgba(0,0,0,.06)' : 'rgba(140,180,160,.035)'; x.fillRect(i, 0, 1.6, th); }
    const gilt = 'rgba(196,164,98,.30)', faint = 'rgba(196,164,98,.16)', green = 'rgba(118,150,132,.20)';
    const lattice = (cx, cy) => {                       // one ogee: two S curves meeting top and bottom
      x.strokeStyle = faint; x.lineWidth = 1.1;
      for (const d of [-1, 1]) { x.beginPath(); x.moveTo(cx, cy - th / 2); x.bezierCurveTo(cx, cy - th * .3, cx + d * tw / 2, cy - th * .2, cx + d * tw / 2, cy); x.bezierCurveTo(cx + d * tw / 2, cy + th * .2, cx, cy + th * .3, cx, cy + th / 2); x.stroke(); }
      x.lineWidth = .45; x.strokeStyle = gilt;
      for (const d of [-1, 1]) { x.beginPath(); x.moveTo(cx, cy - th / 2 + 6); x.bezierCurveTo(cx, cy - th * .26, cx + d * (tw / 2 - 5), cy - th * .17, cx + d * (tw / 2 - 5), cy); x.bezierCurveTo(cx + d * (tw / 2 - 5), cy + th * .17, cx, cy + th * .26, cx, cy + th / 2 - 6); x.stroke(); }
    };
    const palm = (cx, cy) => {
      x.save(); x.translate(cx, cy);
      for (const d of [-1, 1]) {
        x.save(); x.scale(d, 1);
        x.fillStyle = green; x.beginPath(); x.moveTo(0, -30); x.bezierCurveTo(14, -27, 18, -11, 6, -5); x.bezierCurveTo(24, -7, 27, 11, 11, 16);
        x.bezierCurveTo(18, 4, 7, 2, 0, 11); x.closePath(); x.fill();
        x.beginPath(); x.moveTo(0, 15); x.bezierCurveTo(9, 20, 21, 20, 25, 31); x.bezierCurveTo(14, 27, 7, 31, 0, 40); x.closePath(); x.fill();
        x.strokeStyle = gilt; x.lineWidth = .7;
        x.beginPath(); x.moveTo(1, -24); x.bezierCurveTo(8, -20, 9, -12, 3, -7); x.stroke();
        x.beginPath(); x.moveTo(2, -36); x.bezierCurveTo(20, -47, 33, -29, 27, -16); x.bezierCurveTo(24, -10, 17, -13, 19, -18); x.stroke();
        x.beginPath(); x.moveTo(2, 9); x.bezierCurveTo(12, 1, 22, 8, 19, 14); x.stroke();
        for (const [px, py, a, l] of [[10, -33, -.7, 7], [22, -28, .2, 7], [13, 24, .5, 8]]) { x.save(); x.translate(px, py); x.rotate(a); x.fillStyle = faint; x.beginPath(); x.ellipse(l / 2, 0, l / 2, 1.7, 0, 0, 7); x.fill(); x.restore(); }
        x.restore();
      }
      x.fillStyle = gilt; x.beginPath(); x.ellipse(0, -39, 2.4, 5.4, 0, 0, 7); x.fill();
      x.beginPath(); x.ellipse(0, -2, 1.5, 4, 0, 0, 7); x.fill();
      x.beginPath(); x.arc(0, 45, 2.2, 0, 7); x.fill();
      x.restore();
    };
    const dot = (cx, cy) => { x.fillStyle = gilt; for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; x.beginPath(); x.ellipse(cx + Math.cos(a) * 4, cy + Math.sin(a) * 4, 2.2, .9, a, 0, 7); x.fill(); } x.beginPath(); x.arc(cx, cy, 1.6, 0, 7); x.fill(); };
    for (const [cx, cy] of [[tw / 2, th / 2], [0, 0], [tw, 0], [0, th], [tw, th]]) { lattice(cx, cy); palm(cx, cy); }
    for (const [cx, cy] of [[tw / 2, 0], [tw / 2, th], [0, th / 2], [tw, th / 2]]) dot(cx, cy);
    grain(x, tw, th, 13);
    return T(c, { repeat: true });
  });
  {
    const x0 = Wv / 2 - 3 * Wv, x1 = Wv / 2 + 3 * Wv, z0 = tableZ - 60, z1 = zb + Ht * S + 3 * Hv, tw = 120 * S, th = 168 * S;
    const q = Quads().add([[x0, yWall, z1], [x1, yWall, z1], [x1, yWall, z0], [x0, yWall, z0]],
      [[x0 / tw, -z1 / th], [x1 / tw, -z1 / th], [x1 / tw, -z0 / th], [x0 / tw, -z0 / th]]);
    add(q.geo(), mat(paper, { k: .35, lo: .5 }), -9, caseG, new THREE.Matrix4());
  }
  // the shadows that stand it in the room: the case's on the paper behind it, down and to the right
  // (the light from above, in front, a little left: SHELF_LIGHT), as far as it stands off the wall,
  // and the corner where the wall meets the desk, a little darker both ways (neither sees all the
  // room's light there). Each case of a run carries its own with it; the corners stay
  {
    const sx = -Ls.x / -Ls.y, sz = -Ls.z / -Ls.y, deep = (D + 14) * S;     // (a step off the wall: how far across, down)
    const cx0 = X0 - (SIDE + 12) * S, cx1 = X0 + (W + SIDE + 12) * S, cz0 = zb, cz1 = zb + Ht * S;
    const rect = [cx0 + sx * deep, cx1 + sx * deep, cz0 + sz * deep, cz1 + sz * deep];
    const soft = deep * .42;
    // (vP: where it is on its case, as the case stands in the middle; vW: in the room)
    const shade = (uniforms, frag) => { const m = new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec3 vW; varying vec3 vP; void main() { vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec3 vW; varying vec3 vP; ${frag}` }); materials.add(m); return m; };
    const onWall = shade({ r: { value: new THREE.Vector4(...rect) }, c: { value: new THREE.Vector4(cx0, cx1, cz0, cz1) }, soft: { value: soft } }, `
      uniform vec4 r, c; uniform float soft;
      float box(vec2 p, vec4 b, float s) { vec2 a = smoothstep(vec2(b.x, b.z) - s, vec2(b.x, b.z) + s, p), d = 1.0 - smoothstep(vec2(b.y, b.w) - s, vec2(b.y, b.w) + s, p); return a.x * a.y * d.x * d.y; }
      void main() {
        vec2 p = vP.xz;
        float cast_ = 0.42 * box(p, r, soft), near = 0.26 * box(p, c, soft * 0.45);
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - (1.0 - cast_) * (1.0 - near));
      }`);
    const corner = shade({ zt: { value: tableZ }, k: { value: 45 * S } }, `
      uniform float zt, k;
      void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.38 * exp(-max(0.0, vW.z - zt) / k)); }`);
    const x0 = Wv / 2 - 3 * Wv, x1 = Wv / 2 + 3 * Wv, yw = yWall - .6, z0 = tableZ - 2, z1 = zb + Ht * S + Hv;
    const wallQ = (a, b, c_, d) => Quads().add([[a, yw, d], [b, yw, d], [b, yw, c_], [a, yw, c_]]).geo();
    add(wallQ(Math.min(cx0, rect[0]) - 2 * soft, Math.max(cx1, rect[1]) + 2 * soft, z0, Math.max(cz1, rect[3]) + 2 * soft), onWall, -8, furn, new THREE.Matrix4());
    add(wallQ(x0, x1, z0, z1), corner, -8, caseG, new THREE.Matrix4());
    // (the desk: darker into its corner with the wall, and under the cases standing on it)
    const edgeOn = shade({ yw: { value: yWall }, k: { value: 32 * S } }, `
      uniform float yw, k;
      void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.42 * exp(-max(0.0, yw - vW.y) / k)); }`);
    const u = new THREE.Vector4(X0 - (SIDE + 9) * S, X0 + (W + SIDE + 9) * S, yFront - 12 * S, yWall), f = 6 * S;
    const under = shade({ u: { value: u }, f: { value: f } }, `
      uniform float f; uniform vec4 u;
      void main() {
        vec2 q = max(vec2(max(u.x - vP.x, vP.x - u.y), max(u.z - vP.y, vP.y - u.w)), 0.0);
        gl_FragColor = vec4(0.0, 0.0, 0.0, 0.58 * exp(-length(q) / f));
      }`);
    const zd = tableZ + .4;
    const deskQ = (a, b, ya) => Quads().add([[a, yWall, zd], [b, yWall, zd], [b, ya, zd], [a, ya, zd]]).geo();
    add(deskQ(x0, x1, yFront - 60 * S), edgeOn, -8, caseG, new THREE.Matrix4());
    add(deskQ(u.x - 7 * f, u.y + 7 * f, u.z - 7 * f), under, -8, furn, new THREE.Matrix4());
    // pictures on the paper either side of the case, in gilt frames: plates out of a botany, for a
    // library of husbandry; each with its shadow on the wall
    // (a gilded frame: an astragal at its edge, a great ogee to a crest and down, a bead; inside it an
    // ebonised slip with a gilt fillet; the plate under its glass)
    const frameGold = profile([0, 0], [0, 9], 0, [1.2, 10.4], 0, hump([1.2, 10.4], [3.6, 10.4], 1.5), 0, [4, 9.4], 0, ogee([4, 9.4], [7.4, 13.8]), ogee([7.4, 13.8], [11.2, 6.8]), 0, [11.8, 6.8], 0, hump([11.8, 6.8], [13, 6.8], .9), 0, [13, 4.4]);
    const slip = profile([13, 4.4], [16.2, 4.4], 0, [16.2, 4.4], [16.2, 5.2], round([16.2, 5.2], [17.6, 3.6]), 0, [17.8, 2.6]);
    const goldM = once('frameGilt', () => { const [c, x] = canvas(192, 64, 2); x.fillStyle = gold(x, 0, 0, 192, 64); x.fillRect(0, 0, 192, 64); const r = rng(77); for (let i = 0; i < 500; i++) { x.fillStyle = r() < .6 ? `rgba(92,58,18,${.08 + r() * .22})` : `rgba(255,236,178,${.08 + r() * .2})`; x.beginPath(); x.ellipse(r() * 192, r() * 64, .4 + r() * 2.4, .3 + r() * .9, r() * 3, 0, 7); x.fill(); } grain(x, 192, 64, 14); return mat(T(hollowed(c, frameGold, .28), { repeat: true }), { k: .5, lo: .4, gloss: 1, rough: .32, metal: 1 }); });
    const slipM = once('frameSlip', () => polished(T(plankOf(256, 32, [34, 18, 11], 53, false), { repeat: true }), { k: .5, gloss: .8 }));
    const glass = (tex) => mat(tex, { k: .35, lo: .5, gloss: 1, rough: .05, f0: .05 });
    const frameAt = (cx, cz, w, h, plate) => {
      const y0f = yWall - 6 * S;
      const dx = -Ls.x / -Ls.y * 16 * S, dz = -Ls.z / -Ls.y * 16 * S;      // (it stands 16 mm off the paper)
      const sw = w * 64 / 52 / 2, sh = h * 80 / 68 / 2, ox = cx + dx, oz = cz + dz;
      add(Quads().add([[ox - sw, yWall - 1, oz + sh], [ox + sw, yWall - 1, oz + sh], [ox + sw, yWall - 1, oz - sh], [ox - sw, yWall - 1, oz - sh]]).geo(),
        mat(once('frameShadow', () => { const [c, x] = canvas(64, 80, 1); x.filter = 'blur(4px)'; x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(6, 6, 52, 68); return T(c); }), { k: 0, lo: 1 }), -7, caseG, new THREE.Matrix4());
      const x0f = cx - w / 2, x1f = cx + w / 2, z0f = cz - h / 2, z1f = cz + h / 2, rect = [[x0f, z0f], [x0f, z1f], [x1f, z1f], [x1f, z0f]];
      const wallAt = (x, z, o, h_, m) => [x + o * S * m[0], y0f - h_ * S, z + o * S * m[1]];
      add(moulding(rect, frameGold, wallAt, { closed: true, uvL: 300 * S }), goldM, 1, caseG, new THREE.Matrix4());
      add(moulding(rect, slip, wallAt, { closed: true, uvL: 200 * S }), slipM, 1, caseG, new THREE.Matrix4());
      // a rosette carved at each corner
      for (const [px, pz] of [[x0f + 6.5 * S, z0f + 6.5 * S], [x1f - 6.5 * S, z0f + 6.5 * S], [x0f + 6.5 * S, z1f - 6.5 * S], [x1f - 6.5 * S, z1f - 6.5 * S]]) {
        const g = new THREE.LatheGeometry([[0, 0], [6.4, 0], [6, 1], [4.4, 1.6], [3.4, 1], [2.6, 1.8], [1.6, 3.2], [0, 3.6]].map(([a, b]) => new THREE.Vector2(a * S, b * S)), 16);
        g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1)));
        g.translate(px, y0f - 10 * S, pz); add(g, goldM, 2, caseG, new THREE.Matrix4());
      }
      const i = 17.8 * S;
      const q = Quads().add([[x0f + i, y0f - 2.4 * S, z1f - i], [x1f - i, y0f - 2.4 * S, z1f - i], [x1f - i, y0f - 2.4 * S, z0f + i], [x0f + i, y0f - 2.4 * S, z0f + i]]);
      add(q.geo(), glass(plate), 1, caseG, new THREE.Matrix4());
    };
    const den = S / scale + (yWall - yFront) / (Hv * 2.6);
    const edge = Wv / 2 * (1 - den), caseL = X0 - (SIDE + 14) * S, caseR = X0 + (W + SIDE + 14) * S;
    const free = Math.min(caseL - edge, Wv - edge - caseR), pw_ = Math.min(free * .62, 190 * S), ph_ = pw_ * 1.28;
    if (!multi && pw_ / den >= 110) {                   // (only where there is wall enough to hang them)
      const cz = zb + Ht * S * .74;
      frameAt((caseL + edge) / 2 - 6, cz, pw_, ph_, once('plateWheat', () => T(botanyPlate('wheat', pw_ / S, ph_ / S))));
      frameAt((caseR + Wv - edge) / 2 + 6, cz, pw_, ph_, once('plateFern', () => T(botanyPlate('fern', pw_ / S, ph_ / S))));
      frameAt((caseR + Wv - edge) / 2 + 6, cz - ph_ - 26 * S, pw_ * .8, pw_ * .64, once('plateLeaf', () => T(botanyPlate('oak', pw_ * .8 / S, pw_ * .64 / S))));
    }
  }

  // ---------------------------------------------------------------- the bound books
  const sideTex = (title) => once('side|' + leatherOf(title), () => T(backCover(title, 2)));
  const sideMat = (title) => once('sm|' + leatherOf(title), () => mat(sideTex(title), LEATHER));
  const edgeMat = (title) => once('em|' + leatherOf(title), () => { const t = edgeTex(leatherOf(title)); textures.add(t); return mat(t, { k: .6, ...LEATHER }); });
  const leafMat = once('leaf', () => mat(leafEdgeTex(), { k: .5, lo: .4 }));
  const hbMat = (title) => once('hb|' + ribbonHue(title), () => {
    const [c, x] = canvas(32, 4, 1), [r0, g0, b0] = ribbonHue(title);
    for (let i = 0; i < 32; i++) { x.fillStyle = i % 4 < 2 ? `rgb(${r0},${g0},${b0})` : 'rgb(222,206,170)'; x.fillRect(i, 0, 1, 4); }
    return mat(T(c, { repeat: true, mip: false }), { k: .6 });
  });
  const cardEdge = (title) => once('ce|' + ribbonHue(title), () => { const t = solidTex(ribbonHue(title).map((v) => v * .45)); textures.add(t); return mat(t, { k: .6 }); });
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
    g.add(new THREE.Mesh(leaves.geo(), leafMat));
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
  const twine = once('twine', () => { const [c, x] = canvas(8, 8, 1); x.fillStyle = 'rgb(112,84,52)'; x.fillRect(0, 0, 8, 8); x.fillStyle = 'rgb(170,138,94)'; for (let i = 0; i < 8; i += 2) x.fillRect(i, (i * 3) % 8, 3, 2); return mat(T(c, { repeat: true }), { k: .5, lo: .45 }); });
  const BANDS_ = 8;
  const sheetEdges = once('sheetEdges', () => {
    const [c, x] = canvas(512, 16 * BANDS_, 1), r = rng(4242);
    for (let band = 0; band < BANDS_; band++) {
      const age = r(), base = [206 - age * 36, 190 - age * 44, 156 - age * 52];
      for (let y = 0; y < 16; y++) {
        const k = y % 2 ? .8 + r() * .14 : .95 + r() * .1;
        x.fillStyle = `rgb(${base.map((v) => Math.round(v * k))})`; x.fillRect(0, band * 16 + y, 512, 1);
        for (let i = 0; i < 6; i++) { x.fillStyle = r() < .5 ? 'rgba(90,62,30,.28)' : 'rgba(250,240,214,.35)'; x.fillRect(r() * 512, band * 16 + y, 4 + r() * 40, 1); }
      }
      x.fillStyle = 'rgba(70,45,20,.35)'; x.fillRect(0, band * 16, 512, 1);
    }
    grain(x, 512, 16 * BANDS_, 14);
    return mat(T(c, { repeat: true, mip: true }), { k: .55, lo: .35 });
  });
  function sheetTex(e, m) {
    const w = m.w, h = m.h, [c, x] = canvas(w, h, 2.4), r = rng(hash(e.title + 'sheet'));
    const base = [202, 185, 150].map((v) => Math.round(v * (.94 + r() * .09)));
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
    g.add(new THREE.Mesh(leaves.geo(), sheetEdges), new THREE.Mesh(topQ.geo(), sheet));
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
      x.fillStyle = 'rgb(226,213,181)'; x.fillRect(0, 0, lw, lh);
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
    return true;
  }
  function unmake(it) {
    if (!it.parts || it.desk || it.way || it.anim || it.gone || it.stand || it === hovered || it.pull || it.out || it.slide) return;
    it.g.remove(it.parts.g);
    it.parts.g.traverse((o) => o.isMesh && o.geometry.dispose());
    for (const t of it.own.tex) { t.dispose(); textures.delete(t); }
    for (const m of it.own.mat) { m.dispose(); materials.delete(m); }
    it.parts = it.own = null; it.dressed = 0;
  }

  // ---------------------------------------------------------------- the run of cases
  // Rolled along their rail, one at a time brought to the middle (shown: where it is now, in cases;
  // goal: the one asked for)
  const pitch = multi ? (L.Wsh + 2 * SIDE + BAYGAP) * S : 0;
  let goal = clamp(byId.get(kit.focus)?.bay ?? 0, 0, cases.length - 1), shown = goal, vel = 0, dead = false;
  const offset = (k) => (k - shown) * pitch;
  const inSight = multi ? (Wv / 2 + (L.Wsh / 2 + SIDE) * scale + Math.abs(shift)) / ((L.Wsh + 2 * SIDE + BAYGAP) * scale) + .1 : 1;
  const settled = () => shown === goal;
  function placeBays() {
    bays.forEach((g, k) => { g.matrix.makeTranslation(offset(k), 0, 0); g.matrixWorldNeedsUpdate = true; g.visible = !multi || Math.abs(k - shown) < inSight; });
    for (const it of items) if (it.way?.bay != null) place(it);
  }
  // the books of the cases about one made (and the desk's); those made now, to be put on the card
  function stock(k, reach = 0) {
    const made = [];
    for (const it of items) if (!it.parts && (it.desk || Math.abs(it.bay - k) <= reach)) { make(it); place(it); made.push(it.g); }
    return made;
  }
  const idle = (f) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 2500 }) : setTimeout(f, 250));
  let waiting = false;
  function neighboursSoon() {                            // (at rest: those either side made, a few at a
    if (!multi || waiting) return;                       // time between frames; those far off let go)
    waiting = true;
    idle(() => {
      waiting = false;
      if (dead || !settled()) return;
      const made = [], t0 = performance.now();
      for (const it of items) {
        if (it.parts || Math.abs(it.bay - goal) > 1) continue;
        make(it); place(it); made.push(it.g);
        if (performance.now() - t0 > 5) break;
      }
      if (made.length) { kit.prime?.(made); neighboursSoon(); return; }
      for (const it of items) if (Math.abs(it.bay - goal) > 2) unmake(it);
    });
  }
  // case k brought to the middle: rolled there (instant: set there, the camera elsewhere); from far
  // off, set a case short of it and rolled the last of the way
  function slideTo(k, instant = false) {
    if (!multi) return false;
    k = clamp(Math.round(k), 0, cases.length - 1);
    const moved = k !== goal || (instant && shown !== k);
    if (!moved) return false;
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

  // ---------------------------------------------------------------- the books lying on the desk
  // Before the case, right of the middle (the lamp stands left): flat, their spines toward the reader
  // along one line, their heads to the left, each a little askew; in two stacks when there may be
  // many. The same models as stand on the shelves (it.desk: where it lies; its place on the case
  // kept for it)
  const Zs = S / scale;                                  // world px to a css px of the window, at its front
  const Zm = Zs - (yFront - (PILE_Y + 80 * S)) / camD;   // the same at the middle of the stacks
  const cpm = S / Zm;                                    // css px to a mm of them
  const room2 = Wv / 2 - 20 - (SPACE / 2 + 140) * cpm, room1 = Wv / 2 - 20 - 150 * cpm;
  const two = room2 >= -60;                              // (room for two stacks on this window)
  const off = clamp(two ? room2 : room1, -60, 100);      // their middle, css px right of the window's
  const midX = Wv / 2 + off * Zm;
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
    const split = two && desk.stacks() > 1;
    const known = list.filter((b) => byId.get(b.id)?.type === 'book');
    for (let i = known.length - 1; i >= 0; i--) {        // (the one put down longest ago at the bottom)
      const it = byId.get(known[i].id), s = split && known[i].s ? 1 : 0, r = rng(hash(it.e.id + 'desk'));
      const yaw = (r() - .5) * 8 * Math.PI / 180, dx = (r() - .5) * 12, dy = r() * 7;
      const cx = midX + (split ? (s ? .5 : -.5) * SPACE * S : 0) + dx * S;
      const base = flat(it.m, cx, PILE_Y + dy * S, tableZ + .3 + tops[s] * S, yaw);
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
        // (between the desk and its place on its case, wherever that case stands on the rail now)
        else { make(it); it.way = { at: way(it, from, next ? next.base : inRoom(it), !was, !next), t: 0, dur: 1.35, bay: it.bay, off: offset(it.bay), toDesk: !!next }; }
      }
      home(it); place(it);
    }
    deskShade();
  }
  // a book's models held where they belong: with those on the desk (or on its way), else on its case
  function home(it) { const g = it.desk || it.way ? deskG : bays[it.bay]; if (it.g.parent !== g) g.add(it.g); }
  // its place on its case as that stands now; where it is now
  const inRoom = (it) => new THREE.Matrix4().makeTranslation(offset(it.bay), 0, 0).multiply(it.base);
  const worldOf = (it) => (it.g.parent === deskG ? it.g.matrix.clone() : new THREE.Matrix4().makeTranslation(offset(it.bay), 0, 0).multiply(it.g.matrix));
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
  // case: drawn out of that straight toward the reader (or slid into it so), and out from among
  // those on the desk the same way before it is lifted (or let in among them so); carried between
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
    path.add(new THREE.CubicBezierCurve3(out.c,
      out.c.clone().add(new THREE.Vector3(0, slotA ? -.7 * H : -.2 * H, slotA ? -.1 * H : rise)),
      inn.c.clone().add(new THREE.Vector3(0, -.25 * H, rise * .55)), inn.c));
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
  // the order the keys go through them: shelf by shelf from the top, left to right (a stack from
  // its top down), the desk's after them
  // (case by case, each shelf by shelf from the top, then the desk's)
  const rowOf = (it) => (it.desk ? L.rows.length : it.row);
  const bayOf = (it) => (it.desk ? cases.length : it.bay);
  const _box = new THREE.Box3(), _off = new THREE.Vector3();
  const boxAt = (it) => it.desk?.box || (multi ? it.box.clone().translate(_off.set(offset(it.bay), 0, 0)) : it.box);
  const midAt = (it) => (boxAt(it).min.x + boxAt(it).max.x) / 2;
  const order = () => items.filter((it) => !it.gone || !it.desk).sort((a, b) => bayOf(a) - bayOf(b) || rowOf(a) - rowOf(b)
    || (a.desk ? a.desk.s - b.desk.s || b.desk.level - a.desk.level : a.x - b.x || (b.z || 0) - (a.z || 0)));

  // ---------------------------------------------------------------- shade in the case
  // (every case of a run alike: one box and its shelves, repeated along the rail, fold)
  const uniforms = {
    box: [X0, X0 + W * S, yFront, yFront + (D - 6) * S],
    rows: L.rows.map((r) => [zb + r.floor * S, zb + (r.floor + r.h) * S]),
  };

  // ---------------------------------------------------------------- the camera before it
  // The study: looked at straight on, from high enough to see the desk before the case, the lens
  // shifted so that the case stands upright on the window: its foot a band over the window's foot,
  // the books on the desk along it
  const { top: TOP, band: BAND } = studyRoom(Wv, Hv);
  const caseCss = (L.Ht + PED) * scale;
  const footY = Math.min(Hv - BAND, (TOP + Hv - BAND + caseCss) / 2);
  const toY = footY - caseCss / 2;
  const yTab = footY + FEET * scale, Zp = Zs - (yFront - PILE_Y) / camD, yPile = footY + BAND - 22;
  const eyeY = clamp((yPile - yTab * Zs / Zp) / (1 - Zs / Zp), -Hv * 1.2, Hv * .4);
  const zc = zb + (L.Ht + PED) * S / 2;
  const station = () => ({ pivot: [Wv / 2, yFront, zc], zoom: Zs, screen: [Wv / 2, toY], eye: [Wv / 2, eyeY] });
  // the writing things on the wood beside the velvet (book.js: the velvet let into the desk, its
  // right edge .75 of the window's height past the window), where there is room in sight for them
  {
    const made = deskProps({ mat, T, canvas, grain, gold, rng, once, LU, own: (m) => { materials.add(m); return m; } });
    // (their shadows cast from the room's window, or the lamp where it stands)
    const bulb = window.Lamp?.vals().lampS;
    const at = (X, Y) => {                              // the desk's point that shows at (X, Y) of the study
      const den = ((toY - eyeY) * Zs - (tableZ - zc)) / (Y - eyeY);
      return [Wv / 2 + (X - Wv / 2) * den, yFront + (den - Zs) * camD, den];
    };
    const lay = (thing, X, Y, yaw) => {
      const [x, y] = at(X, Y), g = thing();
      g.matrixAutoUpdate = false;
      g.matrix.makeTranslation(x, y, tableZ).multiply(new THREE.Matrix4().makeRotationZ(yaw)).multiply(new THREE.Matrix4().makeScale(S, S, S));
      g.matrixWorldNeedsUpdate = true;
      const back = g.matrix.clone().invert();
      made.shadows(g, DESK_LIGHT().transformDirection(back), bulb && new THREE.Vector3(bulb[0], -bulb[1], bulb[2]).applyMatrix4(back));
      deskG.add(g);
    };
    const k = Hv / 950, edgeR = (Y) => Wv / 2 + (Wv + .75 * Hv - Wv / 2) / at(Wv / 2, Y)[2], right = Wv / 2 + shift + (W / 2 + SIDE + 14) * scale;
    const yL = Math.min(Hv - 62 * k, footY + 128 * k), x0 = Math.max(edgeR(yL) - 24 * k, right - 30 * k);
    if (Wv - x0 > 170 * k) lay(made.letter, (x0 + Wv) / 2 - 8 * k, yL - 12 * k, -.3);
    const yC = footY + 30 * k, xc = Math.max(edgeR(yC), right) + 12 * k;
    if (Wv - xc > 90 * k) lay(made.compass, xc + 34 * k, yC, .25);
    if (Wv - xc > 210 * k) lay(made.dividers, Math.min(xc + 112 * k, Wv - 148 * k), yC - 2 * k, .72);   // (all of it in sight)
    const left = Wv / 2 + shift - (W / 2 + SIDE + 14) * scale;
    if (left > 270 * k) { lay(made.inkwell, 58 * k, footY + 62 * k, .35); lay(made.lens, left - 48 * k, footY + 44 * k, .75); }
  }

  // ---------------------------------------------------------------- an item's place, hover
  const _m = new THREE.Matrix4(), _p = new THREE.Matrix4();
  const ease = (t) => 1 - (1 - t) ** 3, easeIO = (t) => t * t * t * (10 + t * (6 * t - 15));   // (carried: of minimum jerk)
  function place(it) {
    const u = it.pull, target = it.desk ? it.desk.base : it.base;
    if (it.way) {                                         // (carried between desk and case)
      const e = easeIO(clamp(it.way.t, 0, 1)), d = offset(it.way.bay) - it.way.off;
      _m.copy(it.way.at(e));
      if (d) _m.premultiply(_p.makeTranslation(d * (it.way.toDesk ? 1 - e : e), 0, 0));   // (its case rolled meanwhile)
    } else if (it.anim) {                                   // (sliding to where it lies or stands now)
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
    if (it.parts?.spineM) it.parts.spineM.uniforms.tint.value.setScalar(1 + .24 * Math.min(1, u));
    if (it.parts?.sheet) it.parts.sheet.uniforms.tint.value.setScalar(1 + .12 * Math.min(1, u));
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
    if (multi && !settled()) {
      // (a heavy case on its rail: under way and brought up again without a jerk, critically damped)
      const w = 10.5;
      vel += (w * w * (goal - shown) - 2 * w * vel) * dt; shown += vel * dt;
      if (Math.abs(goal - shown) < 5e-4 && Math.abs(vel) < 6e-3) { shown = goal; vel = 0; neighboursSoon(); }
      else busy = true;
      placeBays();
    }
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
  // the item whose box a ray meets first (not one being carried, nor one on a case not in the middle)
  const _ray = new THREE.Ray(), _hit = new THREE.Vector3();
  function pick(origin, dir) {
    _ray.set(origin, dir);
    let best = null, bd = Infinity;
    for (const it of items) {
      if (it.way || (multi && !it.desk && !(settled() && it.bay === goal)) || !_ray.intersectBox(boxAt(it), _hit)) continue;
      const d = _hit.distanceTo(origin);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }
  // another case of the run pointed at (one showing at a side): which
  function pickBay(origin, dir) {
    if (!multi || !settled()) return null;
    _ray.set(origin, dir);
    for (const k of [goal - 1, goal + 1]) {
      if (k < 0 || k >= cases.length) continue;
      _box.min.set(X0 - SIDE * S + offset(k), yFront - 6 * S, zb); _box.max.set(X0 + (W + SIDE) * S + offset(k), yWall, zb + Ht * S);
      if (_ray.intersectsBox(_box)) return k;
    }
    return null;
  }
  const stackOf = (it) => items.filter((o) => o.type === 'bundle' && o.bay === it.bay && o.row === it.row && o.stack === it.stack);
  // how high it reaches: a stack's top, of the sheets or of the desk's books
  const topOf = (it) => (it.desk ? Math.max(...items.filter((o) => o.desk && o.desk.s === it.desk.s).map((o) => o.desk.box.max.z))
    : it.type === 'bundle' ? Math.max(...stackOf(it).map((o) => o.box.max.z)) : it.box.max.z);
  function neighbour(it, key) {
    const o = order();
    if (!it) return o.find((x) => x.bay === goal && !x.desk) || o[0] || null;
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const i = o.indexOf(it), n = o.length;
      return o[(i + (key === 'ArrowRight' ? 1 : n - 1)) % n];
    }
    const dir = key === 'ArrowDown' ? 1 : -1;
    // (within a stack, up and down it first)
    if (it.type === 'bundle' || it.desk) {
      const s = it.desk ? o.filter((x) => x.desk && x.desk.s === it.desk.s) : stackOf(it).sort((a, b) => b.z - a.z);
      const k = s.indexOf(it) + dir;
      if (k >= 0 && k < s.length) return s[k];
    }
    const bay = it.desk ? goal : it.bay;
    for (let r = rowOf(it) + dir; r >= 0 && r <= L.rows.length; r += dir) {
      const c = o.filter((x) => rowOf(x) === r && (x.desk || x.bay === bay) && !x.gone);
      if (!c.length) continue;
      const zz = (x) => (x.desk ? x.desk.level : x.z || 0);
      return c.sort((a, b) => Math.abs(midAt(a) - midAt(it)) - Math.abs(midAt(b) - midAt(it)) || (dir > 0 ? zz(b) - zz(a) : zz(a) - zz(b)))[0];
    }
    return it;
  }
  function dispose() {
    dead = true;
    for (const it of items) unstand(it);
    grp.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    for (const m of materials) m.dispose();
    for (const t of textures) if (!t.keep) t.dispose();
  }
  setDesk(desk.list());
  stock(goal, 1); placeBays();
  const api = {
    grp, items, byId, byKey, uniforms, yWall, yFront, scale, station, pick, pickBay, hover, step, neighbour, topOf, dispose, boxAt,
    caseLeft: Wv / 2 + shift - (W / 2 + SIDE + 14) * scale,   // (on the window, looked at)
    get hovered() { return hovered; },
    // the cases of the run: how many, which is in the middle (or on its way there), rolled there
    bays: cases.length, bay: () => goal, settled, slideTo, roll: (d) => slideTo(goal + d),
    fold: () => [pitch, -shown * pitch],                     // (their shade repeated along the rail)
    // what is on each (their folders), for their names
    bayName: (k) => [...new Set(cases[k].rows.flatMap((r) => r.items.map((it) => it.e.group)))].join(' · '),
    lead: () => items.find((it) => it.bay === goal && !it.desk)?.e.key,
    worldOf,
    // the case shown, or only the desk (the camera down over it: nothing of the case in sight)
    showCase(on) { caseG.visible = on; },
    deskLayout, setDesk, slide, standIn, unstand(it) { unstand(it); deskShade(); }, unstandAll() { items.forEach(unstand); deskShade(); },
    midX, way, poseOf, matrixOf,
    // an item's case brought to the middle (the desk's are always there)
    show(it, instant = false) { return it.desk ? false : slideTo(it.bay, instant); },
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
    // made again while looked at: the same case in the middle, each of its books from where it was in
    // the one before (a new one slid in from in front, at the side)
    from(old) {
      const lead = byKey.get(old.lead());
      slideTo(lead ? lead.bay : Math.min(old.bay(), cases.length - 1), true);
      for (const it of items) {
        if (!it.desk && it.bay !== goal) continue;
        const was = old.byKey.get(it.e.key), target = it.desk ? it.desk.base : it.base;
        if (was?.gone && was.type === it.type) { it.gone = true; it.g.visible = false; continue; }
        const from = was && was.type === it.type ? old.worldOf(was) : null;
        if (from && !it.desk) from.premultiply(new THREE.Matrix4().makeTranslation(-offset(it.bay), 0, 0));
        const f = from || target.clone().multiply(new THREE.Matrix4().makeTranslation(170, -150, 0));
        if (!f.equals(target)) { make(it); it.anim = { from: f.clone(), t: 0 }; place(it); }
      }
    },
  };
  return api;
}
