// The study's bookcases (docs/design.md §3.2): the library in them, fixed against the wall to the
// right of the desk, a run of them as the library grows, a cupboard under each down to the floor.
// The books whose translation has begun or is done stand bound on the shelves, in the library's
// order, folder after folder; those still to come lie after their category's books in tied stacks of
// loose sheets, and as each is translated it is bound and slides in among the others. The books lying on
// the desk, the writing things on it and where one looks about the room are kept here too; the rest of the room is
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
import { lockPlate, lockPlateGeo } from './mounts.js?v=1798115315';
import { folderTitle, folderWord, letters } from './shelfnames.js?v=1798115315';
import { settle } from './shelfstand.js?v=1798115315';
import * as THREE from './vendor/three.module.js';
import { LEATHER } from './room.js?v=1798115315';
import { deskProps } from './props.js?v=1798115315';
import { thin, Quads, plankOf, profile, round, hollow, ogee, bead, moulding, planAt, hollowed } from './geom.js?v=1798115315';
import { makeChamber, ROOM } from './chamber.js?v=1798115315';
import { flicker } from './flame.js?v=1798115315';
import { makeCrystals } from './crystal.js?v=1798115315';
import { pbrCanvas, oldBrass } from './pbr.js?v=1798115315';
import { letGo, forever } from './letgo.js?v=1798115315';
import { make3DNoteStack } from './notepaper.js?v=1798115315';
import { makeBookSlide, SLIDE, restLayout, leanOf } from './bookslide.js?v=1798115315';
import { noteCovers } from './binding.js?v=1798115315';
import { makeParrot } from './parrot.js?v=1798115315';
import { makeCardBox } from './cardbox.js?v=1798115315';
import { makeHourglass } from './hourglass.js?v=1798115315';
import { makeDiary } from './diary.js?v=1798115315';
import { makeSealSet } from './seal3d.js?v=1798115315';
import { makeCommonplace } from './commonplace.js?v=1798115315';
import { makeAtlas } from './atlas.js?v=1798115315';
import { listen as holdListen } from './held.js?v=1798115315';
import { applySavedDeskLayout, resolveDeskPos, persistDeskLayout, resetDeskLayout, clearOf } from './deskarrange.js?v=1798115315';

const SIDE = 36, BOARD = 20, PLINTH = 48, CROWN = 66;           // the case's wood, mm (full-wall Austrian bookcase)
const WALL_HT = 1620;                                           // floor-to-ceiling upper cornice height over desk (meets room frieze)
const CLEAR = 26, GAP = .6, MARGIN = 12;                        // room above the books; between them
// the gaps, mm: where a category ends, a wide one; the books of two folders of a category stand shoulder to
// shoulder (a hair's breadth between them, a little more between two of three books or more: less than any
// book is thick, so that there is no comb of single books and gaps); before stacks of loose sheets or books
// lying flat, after books, another; and between those, a narrow one. No shelf has more than one of the wide ones
const CATGAP = 20, SETGAP = 5, FOLDERGAP = 1.2, STACKGAP = 14, NEXTGAP = 2, NARROW = 6;
const STACK = 10;                                               // loose sheets: bundles to a stack
const BANDH = .85;                                              // how far a raised band stands up, mm
const PED = 14;                                                 // clearance above the grand cornice
const CORNER = 74;                                              // the room's corner beyond the last case: its crown's return, and a finger
const BAYGAP = 10;                                              // slim architectural joint between full-wall bays
const CASE_X = 1320, CASE_LEFT = 1270;                          // the cases' front (X, leaves front wall room for Empress Zita); their left end (Y)
const PILE_X = 150;                                             // the desk's books: their middle (X)
const EYE_Z = 520;                                              // eye over desk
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
// (the opening asks for it more than once before the first answer is in: those share one request)
let libraryAsked = null;
export function library() {
  return libraryAsked || (libraryAsked = (async () => {
    const r = await fetch('api/library', { cache: 'no-store' });
    if (!r.ok) throw new Error('library ' + r.status);
    return r.json();
  })().finally(() => { libraryAsked = null; }));
}
// category overrides, merges and display names (serve.py /api/shelves -> notes/shelves.json)
const EMPTY_SHELVES = { overrides: {}, merges: {}, names: {}, colors: {} };
export async function fetchShelves() {
  try {
    const r = await fetch('api/shelves', { cache: 'no-store' });
    if (!r.ok) return { ...EMPTY_SHELVES };
    const d = await r.json();
    return {
      overrides: d?.overrides || {}, merges: d?.merges || {},
      names: d?.names || {}, colors: d?.colors || {},
    };
  } catch {
    return { ...EMPTY_SHELVES };
  }
}
const CAT_PALETTE = ['#7b2632', '#2c5442', '#294866', '#8d6424', '#5b3964', '#2a5f63', '#7a4424', '#4d5830'];
export function categoryColor(catKey, cfg = null) {
  if (cfg?.colors?.[catKey]) return cfg.colors[catKey];
  if (catKey === '未分类' || catKey === '其他') return '#5c5243';
  let h = 2166136261;
  for (let i = 0; i < catKey.length; i++) h = Math.imul(h ^ catKey.charCodeAt(i), 16777619);
  return CAT_PALETTE[(h >>> 0) % CAT_PALETTE.length];
}
export function resolveCategory(path, cfg = null) {
  const parts = String(path || '').split('/').filter(Boolean);
  const rawCat = parts.length > 1 ? parts[0] : '未分类';
  const subtag = parts.length > 2 ? parts[1] : '';
  let cat = (cfg?.overrides?.[path] || rawCat).trim() || '未分类';
  const seen = new Set();
  while (cfg?.merges?.[cat] && !seen.has(cat)) { seen.add(cat); cat = cfg.merges[cat]; }
  const catName = (cfg?.names?.[cat] || cat).trim() || cat;
  return { catKey: cat, catName, subtag, catColor: categoryColor(cat, cfg) };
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
export function entries(lib, cfg = null) {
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
  const walk = (node) => {
    for (const b of [...node.books].sort((x, y) => natural(x.path, y.path))) {
      const c = resolveCategory(b.path, cfg);
      out.push({ key: b.path, id: b.id, title: titleOf(b), code: codeOf(b.path), state: b.state, done: b.done || 0, cover: b.cover || null, fp: b.fp || null,
        total: b.total || b.done || 0, pages: b.total || b.done || 80, mm: b.mm || [148, 210], native: !!b.native, deck: !!b.deck,
        catKey: c.catKey, catName: c.catName, subtag: c.subtag, catColor: c.catColor,
        group: [c.catName, ...b.path.split('/').slice(1, -1)].join(' · '),
        said: folderTitle(b.path.split('/').slice(0, -1), cfg?.overrides?.[b.path] ? null : c.catName), catSaid: folderWord(c.catName) });
    }
    for (const [, sub] of [...node.dirs].sort((a, b) => natural(a[0], b[0]))) walk(sub);
  };
  walk(root);
  for (const b of lib.elsewhere || []) {
    if (!b.done) continue;
    const p = 'else:' + b.id;
    const c = resolveCategory(cfg?.overrides?.[p] ? p : '', cfg);
    const catKey = cfg?.overrides?.[p] ? c.catKey : '其他';
    const catName = (cfg?.names?.[catKey] || catKey);
    out.push({ key: p, id: b.id, title: titleOf({ ...b, path: b.source || b.id }), code: codeOf(b.source), state: 'done',
      done: b.done, total: b.total || b.done, pages: b.total || b.done, mm: [148, 210],
      catKey, catName, subtag: '', catColor: categoryColor(catKey, cfg), group: catName, said: catName, catSaid: catName });
  }
  // Group entries cleanly by category (keeping natural order within each category, '未分类'/'其他' last)
  const rank = (k) => (k === '未分类' ? 1 : k === '其他' ? 2 : 0);
  out.sort((a, b) => rank(a.catKey) - rank(b.catKey) || natural(a.catName, b.catName));
  noteCovers(out);                                     // (the books' own covers, where they have them: binding.js)
  return out;
}
// what the case shows of them: anything of this changed, it is made again
export const signature = (es) => es.map((e) => `${e.key}|${e.id}|${e.state}|${e.done}|${e.total}|${e.catKey}|${e.catName}|${e.catColor}`).join('\n');
// where reading stopped in each, as printed pages (a book read as printed: two to each of the reader's)
const printedAt = (es, ps) => {
  const nat = new Set(es.filter((e) => e.native && !e.deck).map((e) => e.id));   // (a deck's pages are its slides: one to a page)
  return Object.fromEntries(Object.entries(ps).map(([id, p]) => [id, nat.has(id) && p ? Math.max(1, 2 * p - 2) : p]));
};
const bound = (e) => !!(e.id && e.done > 0);

// ------------------------------------------------------------------ measures
// a bound book, mm: as the scene makes the shut book (thickOf, boardOf, caseOf, shellOf): its
// boards a square past its leaves, whatever page it was left at
function bookMm(e) {
  const [w, h] = e.mm, paper = Math.max(2.4, Paper.block(e.pages)), B = 2, T = paper + 2 * B;
  const SQ = h / 96, XO = w + SQ, bulge = .17 * T;
  return { w, h, paper, B, T, SQ, XO, bulge, H: h + 2 * SQ, D: XO + bulge };
}
// a bundle of its loose sheets, lying: its page's width across, its height back into the shelf
function bundleMm(e) {
  const [w, h] = e.mm;
  return { w, h, t: clamp(Paper.block(e.pages) * 1.15 + .8, 3, 30), D: h };
}

// the loose sheets still to be translated, in stacks (rh: none higher than a shelf that high); those of
// one category, whatever their folders, are tied together, in the order of the drawer
function stacksOf(es, rh = 0) {
  const stacks = [];
  for (const e of es.filter((e) => !bound(e))) {
    let s = stacks[stacks.length - 1];
    const t = bundleMm(e).t + .25;
    if (!s || s.cat !== e.catKey || s.list.length >= STACK || (rh && s.z + t > rh - CLEAR)) stacks.push(s = { n: stacks.length, cat: e.catKey, list: [], z: 0 });
    s.list.push(e); s.z += t;
  }
  // (named on the shelf's edge: by its folder if all its sheets are of one, else by its category)
  for (const s of stacks) s.name = s.list.every((e) => e.group === s.list[0].group) ? s.list[0].said : s.list[0].catSaid;
  return stacks;
}
const blankRow = (h) => ({ items: [], labels: [], h });
// each row's floor, from the bottom of its case (the first row at the top); how high the case is
function stand(rows) {
  let z = PLINTH;
  for (let i = rows.length - 1; i >= 0; i--) { rows[i].floor = z; z += rows[i].h + BOARD; }
  return z + CROWN - BOARD;
}
const depthOf = (rows) => Math.max(210, ...rows.flatMap((r) => r.items.map((it) => it.m.D))) + 14;
// the study on the window, looking at a case: what is kept clear above it and below it (its
// cupboard seen, the study's controls)
export const caseRoom = (Wv, Hv) => ({ top: 66, band: clamp(Hv * .11, 78, 128) });
// The wall's bookcase, floor to ceiling, 2160 mm across: a breakfront's three bays, the middle one
// wide, uprights between. The library is one sequence, in the drawer's order, folder after folder
// (a folder's bound books; after the last folder of a category, that category's loose sheets still to
// come, tied in stacks of up to ten, which may be of several folders), and it fills the bays in
// reading order: left to right along a shelf, the shelves from the top down, case after case. Nothing
// stands there that is not yours.
//   How many. The cases are all alike, one set of shelves made once and repeated, and all of one width: as wide as
// the library asks of so many cases (in steps of 60 mm, so that a few books more leave the room as it is), three bays to a
// case or, narrower, two. (The last was once narrower alone: a single bay in the corner, its view that of the case before.)
// A library for less than a case may have one of fewer bays.
// n shelves to a case, 3 to 7; each shelf's height is the tallest thing that stands on it, in any case,
// and the clearance over it, and what is left of the wall's height is shared out evenly among the shelves,
// so that a case is filled from the crown to the plinth. The fewest cases that hold the library win, and
// of those the one whose bays come fullest (to 90 % and over), then the one with the least height left over to
// a shelf (the shelves closest to their books).
//   How full. The sequence is shared out over all the bays of all the cases in proportion to their
// widths, by running totals: a bay takes things while what has been put away stays within its share
// (what the bays so far could hold, times how full they are all to be), never past its own width; then
// the cuts between the bays are chosen over again, all together, to bring every bay as near that mean as
// whole things allow (a stack is a third of a side bay). So every bay ends about as full as the next, its
// slack at the right-hand end (how the books stand in it: shelfstand.js), and the last case is as full as
// the first. A library that does not come to 60 % of the smallest case is not spread thin over it: its
// bays are filled one after the other, to 95 %, and the bays after them stand bare.
//   The gaps. Books stand shoulder to shoulder in the order of the drawer: between two folders of a category a
// hair's breadth (a little more between two of three books or more), never as wide as a book is thick, so that
// folders of a book or two (each Nobel laureate's) do not make a comb of books and gaps. A wide gap (CATGAP) is
// where a category ends, or before its loose sheets or a book lying flat, and a shelf has no more than one of
// them (wideGaps counts them; the layout reports the most to any shelf).
//   The tall. A book taller than 1.3 times the median shelf's tallest book (an atlas) lies flat, the
// others of its folder on it, at the right-hand end of its bay, rather than make that shelf, in every
// case, taller; if the shelves still do not fit the wall, this is done for ever lower books (never for
// more than 6 % of them).
const UPRIGHT = 22, WALL_W = 2160, MIDDLE_W = 962;
const SIDE_W = (WALL_W - 2 * UPRIGHT - MIDDLE_W) / 2;
// a set of bays side by side: each its left end across the case, its width, what stands across it (mm)
const baysOf = (ws) => {
  const cols = [];
  let x = 0;
  for (const w of ws) { cols.push({ x0: x, w, cap: w - 2 * MARGIN }); x += w + UPRIGHT; }
  return { cols, W: x - UPRIGHT, cap: cols.reduce((a, c) => a + c.cap, 0) };
};
const FULL = baysOf([SIDE_W, MIDDLE_W, SIDE_W]);
// (cases of a run, all of one width, the least first)
const RUN = [];
for (let w = 1140; w < WALL_W; w += 60) {
  const m = Math.round((w - 2 * UPRIGHT) * MIDDLE_W / (WALL_W - 2 * UPRIGHT)), a = (w - 2 * UPRIGHT - m) / 2;
  RUN.push(w < 1500 ? baysOf([(w - UPRIGHT) / 2, (w - UPRIGHT) / 2]) : baysOf([a, m, a]));
}
RUN.push(FULL);
// (those a case alone may have, the least first)
const SETS = [baysOf([SIDE_W]), baysOf([MIDDLE_W]), baysOf([SIDE_W, SIDE_W]), baysOf([SIDE_W, MIDDLE_W]), FULL];
const ROW_CAP = FULL.cap;
// which bay (of cols) a point x along a case is in
const colIn = (cols, x) => { for (let i = cols.length - 1; i > 0; i--) if (x >= cols[i].x0 - 1) return i; return 0; };
const SHELVES = [3, 7];                                              // shelves to a case: from, to
const FILL = .97;                                                    // the fullest the bays are counted on to be, to count the cases
const SPARSE = .95;                                                  // how full the bays of a library for less than a case are filled, one by one
const EVEN = 1.2;                                                    // the highest shelf no higher than this times the lowest, if it can be made so
const LOOSE = 200;                                                   // a shelf this much higher than its books (mm) is too roomy, if another does
const GOOD = .9;                                                     // as full as the bays are to come, if the cases can be made to fit
const FLAT_BY = [1.3, 1.2, 1.1, 1, .9, .8, .7];                      // lies flat if taller than this times the median shelf's tallest
const FLAT_FEW = .06, FLAT_PILE = 110;                               // (never more than this part of the books; a pile of them no higher)
const STACK_TALL = 200;                                              // no stack of loose sheets higher

// the folders as the drawer shows them, their things measured once: the bound books; and, after the last
// folder of each category, that category's loose sheets (all its folders') in their stacks, as one more
// folder of its own
function foldersOf(es) {
  const groups = new Map(), loose = new Map();
  for (const e of es) {
    if (!groups.has(e.group)) groups.set(e.group, { key: e.group, catKey: e.catKey, list: [] });
    groups.get(e.group).list.push(e);
    if (!bound(e)) loose.set(e.catKey, [...(loose.get(e.catKey) || []), e]);
  }
  const all = [...groups.values()], out = [];
  all.forEach((g, i) => {
    const books = g.list.filter(bound).map((e) => ({ e, m: bookMm(e) }));
    out.push({ key: g.key, cat: g.catKey, big: books.length >= 3, books, stacks: [] });
    if (loose.has(g.catKey) && all[i + 1]?.catKey !== g.catKey) {
      const stacks = stacksOf(loose.get(g.catKey), STACK_TALL + CLEAR).map((s) => { s.ms = s.list.map(bundleMm); s.w = Math.max(...s.ms.map((m) => m.w)) + 4; return s; });
      loose.delete(g.catKey);
      out.push({ key: g.catKey + '\u0001待译', cat: g.catKey, big: false, books: [], stacks });
    }
  });
  return out;
}
// everything to be stood in a bay, in order: w across the shelf, h up, pre the gap before it (none at the
// start of a bay), rank how much that gap matters (2 a category's end, 1 before sheets or one lying flat).
// A book taller than flatH lies flat (kind 'flat': its height across, its thickness up, the next tall one of
// its folder on it)
function sequenceOf(folders, flatH) {
  const seq = [];
  let pile = 0, prev = null;
  for (const f of folders) {
    let first = true, last = null;
    const push = (it, gap) => {
      it.group = f.key; it.cat = f.cat; it.big = f.big;
      it.pre = first ? (!prev ? 0 : prev.cat !== f.cat ? CATGAP : prev.big && f.big ? SETGAP : FOLDERGAP) : gap;
      it.rank = first && prev && prev.cat !== f.cat ? 2 : 0;
      if (it.kind !== 'book') { it.pre = prev?.kind === it.kind ? NEXTGAP : Math.max(it.pre, STACKGAP); it.rank = Math.max(it.rank, 1); }
      first = false; seq.push(prev = last = it);
    };
    for (const b of f.books) {
      if (b.m.H <= flatH) { push({ kind: 'book', ...b, w: b.m.T, h: b.m.H }, GAP); continue; }
      if (last?.kind === 'flat' && last.list.length < 5 && last.h + b.m.T + .3 <= FLAT_PILE) {
        last.list.push(b); last.w = Math.max(last.w, b.m.H); last.h += b.m.T + .3; continue;
      }
      push({ kind: 'flat', list: [b], w: b.m.H, h: b.m.T, pile: pile++ }, STACKGAP);
    }
    for (const s of f.stacks) push({ kind: 'stack', s, w: s.w, h: s.z, pile: pile++ }, STACKGAP);
  }
  return seq;
}
// The sequence over K cases of n shelves, each with the bays `last`: the bays (in reading order), each with what it takes, or null if it does not go. sparse: the library
// is less than most of a case, and the bays are filled one after the other, to SPARSE, as many as it takes
function share(seq, n, K, sparse, last) {
  const bays = [];
  for (let k = 0; k < K; k++) for (let r = 0; r < n; r++) for (const [c, col] of last.cols.entries()) bays.push({ k, r, c, x0: col.x0, cap: col.cap, items: [], used: 0 });
  const live = bays, cum = [];
  let all = 0;
  for (const b of live) cum.push(all += b.cap);
  const f = sparse ? SPARSE : Math.min(1, seq.reduce((a, it) => a + it.w + it.pre, 0) / all);   // how full they are all to be
  let i = 0, total = 0;
  for (const it of seq) {
    for (;;) {
      const b = live[i], w = (b.items.length || it.kind === 'flat' ? it.pre : 0) + it.w;
      if (b.used + w <= b.cap && (i === live.length - 1 || !b.items.length || total + w <= f * cum[i] + 1e-6)) { b.items.push(it); b.used += w; total += w; break; }
      if (i === live.length - 1) return null;
      i++;
    }
  }
  // (then the cuts between bays chosen again, all together, so that every bay comes as near the mean as
  // whole things allow: a stack is a third of a side bay, and the running totals alone leave one bay
  // short for the lump that did not fit, and the next over)
  if (!sparse && seq.length >= live.length) {
    const cuts = evenCuts(seq, live, f);
    if (cuts) live.forEach((b, j) => { b.items = seq.slice(cuts[j], cuts[j + 1]); b.used = usedOf(seq, cuts[j], cuts[j + 1]); });
  }
  return { bays, live, f, mean: seq.reduce((a, it) => a + it.w + it.pre, 0) / all };
}
// what the things a..b-1 of seq take across a bay: their widths and the gaps between (none before the first,
// unless it lies flat, which is counted for the gap it will have, being set at the end of the bay)
const usedOf = (seq, a, b) => {
  let w = 0;
  for (let i = a; i < b; i++) w += seq[i].w + (i > a || seq[i].kind === 'flat' ? seq[i].pre : 0);
  return w;
};
// The cut points (indexes into seq, one more than the bays, the first 0, the last seq.length) that bring the
// bays as near to being filled to f as can be, each at least one thing and none past its width, each within
// BAND things of where the running totals cut (a dynamic programme: the least of the squares of how far
// each bay is from f)
const BAND = 40;
function evenCuts(seq, live, f) {
  // (P: the running total; E: what a bay does not count of the first thing in it, the gap before it. Tried some two hundred thousand times for each
  // way of laying the library out, of which there are many: numbers in a row, not looked up in the things themselves)
  const N = seq.length, J = live.length, P = new Float64Array(N + 1), E = new Float64Array(N), g = [0];
  for (let i = 0; i < N; i++) { P[i + 1] = P[i] + seq[i].w + seq[i].pre; E[i] = seq[i].kind === 'flat' ? 0 : seq[i].pre; }
  for (const b of live) g.push(g[g.length - 1] + b.items.length);
  let was = new Float64Array(N + 1).fill(Infinity);
  was[0] = 0;
  const back = [];
  for (let j = 0; j < J; j++) {
    const now = new Float64Array(N + 1).fill(Infinity), from = new Int32Array(N + 1).fill(-1), cap = live[j].cap;
    const i0 = Math.max(j + 1, g[j + 1] - BAND), i1 = Math.min(N - (J - 1 - j), g[j + 1] + BAND), a0 = Math.max(j, g[j] - BAND);
    for (let i = i0; i <= i1; i++) {
      for (let a = i - 1; a >= a0; a--) {
        const u = P[i] - P[a] - E[a];
        if (u > cap) break;
        if (was[a] === Infinity) continue;
        const d = u / cap - f, c = was[a] + d * d;
        if (c < now[i]) { now[i] = c; from[i] = a; }
      }
    }
    back.push(from); was = now;
  }
  if (was[N] === Infinity) return null;
  const cuts = [N];
  for (let j = J - 1, i = N; j >= 0; j--) cuts.unshift(i = back[j][i]);
  return cuts;
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s[s.length >> 1] + s[(s.length - 1) >> 1]) / 2 : 0; };
// One way of laying the library out: n shelves, K cases, books lying flat that are taller
// than factor times the median shelf's height (a few rounds: what lies flat changes what the median is).
// why not if the shelves, as high as the books on them, do not go into the wall's inner height intH
// ('tall'), too many lie flat ('flats') or the bays are not room enough ('room') (unless force: then
// the shelves are pressed to fit)
function tryPlan(folders, n, K, last, sparse, factor, intH, few, force = false) {
  const heights = folders.flatMap((f) => f.books.map((b) => b.m.H));
  const countOver = (h) => heights.filter((v) => v > h).length;
  let flatH = Infinity, seq, got, need;
  for (let pass = 0; pass < 3; pass++) {
    seq = sequenceOf(folders, flatH);
    got = share(seq, n, K, sparse, last);
    if (!got) return 'room';
    // (each shelf: the tallest thing on it in any case)
    need = Array(n).fill(0);
    for (const b of got.live) for (const it of b.items) need[b.r] = Math.max(need[b.r], it.kind === 'book' ? it.m.H : it.h);
    // (the median shelf: of the shelves with books on them, or, with fewer than three, of the bays)
    const used = need.filter((h) => h > 0);
    const mid = median(used.length >= 3 ? used : got.live.map((b) => Math.max(0, ...b.items.map((it) => (it.kind === 'book' ? it.m.H : 0)))).filter((h) => h > 0));
    const next = mid ? factor * mid : Infinity;
    if (pass === 2 || countOver(next) === countOver(flatH)) break;
    flatH = next;
  }
  const flats = seq.reduce((a, it) => a + (it.kind === 'flat' ? it.list.length : 0), 0);
  if (flats > few && !force) return 'flats';
  // (and the clearance over it; a shelf with nothing on it as high as a book of the median height)
  const typical = median(heights) || 214;
  const base = need.map((h) => (h || typical) + CLEAR);
  const left = intH - (n - 1) * BOARD - base.reduce((a, h) => a + h, 0);
  if (left < 0 && !force) return 'tall';
  const press = left < 0 ? (intH - (n - 1) * BOARD) / (intH - (n - 1) * BOARD - left) : 1;
  const extra = left < 0 ? 0 : left / n;
  const rows = base.map((h) => h * press + extra);
  return { n, K, last, sparse, factor, forced: force, seq, ...got, flatH, flats, base, extra, rows, left: Math.max(0, left), spread: Math.max(...rows) / Math.min(...rows) };
}
// the layout wanted: the fewest cases; of those the shelves not roomier than LOOSE over their books; of those
// the bays fullest (when they come to GOOD or over, no matter how much over, the shelves nearest their books)
const K0 = (n, need) => Math.max(1, Math.ceil(need / (n * ROW_CAP * FILL)));
// (some two hundred ways tried, a third of a second: which it was is kept, and the same library's is made again by that one way alone)
const PLAN_KEY = 'shelfPlan';
function bestPlan(folders, intH) {
  let key = '';
  try {
    let h = 0x811c9dc5; const mix = (v) => { h = Math.imul(h ^ Math.round(v * 100), 16777619) >>> 0; };
    mix(intH);
    for (const f of folders) { mix(f.books.length); mix(f.stacks.length); mix(f.big ? 1 : 0); mix(folders.findIndex((o) => o.cat === f.cat)); for (const b of f.books) { mix(b.m.T); mix(b.m.H); } for (const s of f.stacks) { mix(s.w); mix(s.z); } }
    key = `${import.meta.url.split('?')[1] || ''}:${h.toString(16)}`;
    const was = JSON.parse(localStorage.getItem(PLAN_KEY) || 'null');
    if (was?.key === key) {
      const set = (was.K > 1 ? RUN : SETS)[was.set], few = Math.max(2, Math.ceil(folders.reduce((a, f) => a + f.books.length, 0) * FLAT_FEW));
      const p = set && tryPlan(folders, was.n, was.K, set, was.sparse, was.factor, intH, few);
      if (p && typeof p === 'object') return p;
    }
  } catch { /* no storage: found anew */ }
  const p = bestOf(folders, intH);
  try { const set = (p.K > 1 ? RUN : SETS).indexOf(p.last); if (key && !p.forced && set >= 0) localStorage.setItem(PLAN_KEY, JSON.stringify({ key, n: p.n, K: p.K, set, sparse: p.sparse, factor: p.factor })); } catch { /* as above */ }
  return p;
}
function bestOf(folders, intH) {
  const need = sequenceOf(folders, Infinity).reduce((a, it) => a + it.w + it.pre, 0);
  const few = Math.max(2, Math.ceil(folders.reduce((a, f) => a + f.books.length, 0) * FLAT_FEW));
  const found = [];
  let most = Infinity;                                  // (the fewest cases found so far: no more than that is worth trying)
  for (let n = SHELVES[0]; n <= SHELVES[1]; n++) {
    // (K cases with the bays of one of the sets, the least first: those with room enough only)
    for (let K = K0(n, need); K <= Math.min(K0(n, need) + 2, most); K++) {
      let wantRoom = false, ok = false;                 // (wantRoom: not for want of height, so one more case might do)
      for (const set of K > 1 ? RUN : SETS) {
        const room = n * K * set.cap;
        if (room * FILL < need) continue;
        // (a library for less than most of the least case is not spread thin over it: the bays are filled one by one)
        const sparse = K === 1 && set === SETS[0] && need < .6 * room;
        // (the highest bar at which the shelves go in the wall; but if one shelf then stands much higher than
        // another, for a few tall books, a lower bar, laying those flat, that evens them)
        let pick = null;
        for (const factor of FLAT_BY) {
          const p = tryPlan(folders, n, K, set, sparse, factor, intH, few);
          if (p === 'room') { wantRoom ||= factor === FLAT_BY[0]; break; }   // (lower ones lay more flat, and take more room still)
          if (typeof p === 'string') continue;
          pick ||= p;
          if (p.spread <= EVEN) { pick = p; break; }
        }
        if (pick) { found.push(pick); most = Math.min(most, K); ok = true; break; }
      }
      if (ok || !wantRoom) break;
    }
  }
  const good = (p) => p.sparse || p.mean >= GOOD;       // (a library for less than a bay's shelves has bays that cannot be full)
  const loose = (p) => !p.sparse && p.left / p.n > LOOSE;
  found.sort((a, b) => a.K - b.K || loose(a) - loose(b) || good(b) - good(a)
    || (good(a) ? a.left / a.n - b.left / b.n || a.n - b.n : b.mean - a.mean || a.left / a.n - b.left / b.n));
  if (found.length) return found[0];
  // (nothing fits: the lowest shelves, the most laid flat, and pressed into the wall)
  const K = Math.max(1, Math.ceil(need / (SHELVES[0] * ROW_CAP * FILL)));
  return tryPlan(folders, SHELVES[0], K, FULL, false, FLAT_BY[FLAT_BY.length - 1], intH, few, true);
}
// The cases of a plan: each its n shelves of the heights found, what stands in every bay set out from
// its left end, its folders' names on the shelf's edge where one begins (and where a bay is taken up
// again), a plate at the head of each bay column
function casesOf(plan) {
  const cases = Array.from({ length: plan.K }, (_, k) => {
    const set = plan.last;
    return { rows: plan.rows.map(blankRow), Wsh: set.W, cols: set.cols, sections: [] };
  });
  // (the tall ones, lying flat, at the end of the bay)
  for (const b of plan.live) b.order = [...b.items.filter((it) => it.kind !== 'flat'), ...b.items.filter((it) => it.kind === 'flat')];
  // (no shelf with more than one gap wider than a book is thick: that which matters most keeps its width,
  // the others are drawn in to a narrow one)
  const along = new Map();
  for (const b of plan.live) along.set(b.k + ':' + b.r, [...(along.get(b.k + ':' + b.r) || []), ...b.order.slice(1)]);
  for (const list of along.values()) {
    list.filter((it) => it.pre > NARROW).sort((a, c) => c.rank - a.rank).forEach((it, i) => { it.gap = i ? Math.min(it.pre, NEXTGAP) : it.pre; });
    for (const it of list) it.gap ??= it.pre;
  }
  for (const b of plan.live) {
    const row = cases[b.k].rows[b.r];
    const order = b.order;
    let x = b.x0 + MARGIN, prev = null;
    for (const it of order) {
      if (prev) x += it.gap;
      const label = (text, e) => row.labels.push({ x, text, catKey: e.catKey, catColor: e.catColor });
      const begins = !prev || prev.group !== it.group;
      if (it.kind === 'book') {
        if (begins) label(it.e.said, it.e);
        row.items.push({ e: it.e, m: it.m, x, type: 'book', catKey: it.e.catKey, wid: it.m.T, hgt: it.m.H });
      } else if (it.kind === 'stack') {
        if (begins || prev.kind !== 'stack') label(`${it.s.name} · 待译`, it.s.list[0]);
        let z = 0;
        for (let i = it.s.list.length - 1; i >= 0; i--) {
          const m = it.s.ms[i];
          row.items.push({ e: it.s.list[i], m, x: x + (it.w - m.w) / 2, z, type: 'bundle', level: i, stack: it.pile, catKey: it.s.list[i].catKey, wid: m.w, hgt: m.t });
          z += m.t + .25;
        }
      } else {
        if (begins) label(it.list[0].e.said, it.list[0].e);
        let z = 0;
        it.list.forEach(({ e, m }, level) => {
          row.items.push({ e, m, x: x + (it.w - m.H) / 2, z, type: 'book', flat: true, level, stack: it.pile, catKey: e.catKey, wid: m.H, hgt: m.T });
          z += m.T + .3;
        });
      }
      x += it.w; prev = it;
    }
    b.span = x - b.x0 - MARGIN;                           // (what it comes to, the gaps drawn in)
  }
  for (const c of cases) {
    c.Ht = stand(c.rows);
    // (a plate at the head of each bay for what stands in it: its folders' categories, from the first to the last)
    for (let col = 0; col < c.cols.length; col++) {
      const here = c.rows.flatMap((r) => r.items).filter((it) => colIn(c.cols, it.x) === col);
      if (!here.length) continue;
      const cats = [...new Set(here.map((it) => it.e.catSaid))];
      const first = here[0].e;
      c.sections.push({ col, catKey: first.catKey, catName: cats.length > 2 ? `${cats[0]} … ${cats[cats.length - 1]}` : cats.join(' · '), catColor: first.catColor, x0: c.cols[col].x0, w: c.cols[col].w, count: here.length });
    }
  }
  return cases;
}
// The gaps along the shelves wider than a book is thick (the thinner of those beside it; sheets and books lying
// flat count as the thinnest book there is), within a bay and not counting what is left at its right-hand end:
// the most to any one shelf (not more than one: no comb of single books and gaps), how many shelves have more,
// the widest
function wideGaps(cases) {
  let most = 0, rows = 0, widest = 0;
  for (const c of cases) for (const r of c.rows) {
    const units = new Map();
    for (const it of r.items) {
      const key = it.stack !== undefined ? 's' + it.stack : it, u = units.get(key);
      if (u) { u.x0 = Math.min(u.x0, it.x); u.x1 = Math.max(u.x1, it.x + it.wid); continue; }
      units.set(key, { x0: it.x, x1: it.x + it.wid, t: it.stack === undefined && it.type === 'book' ? it.m.T : 6.4, col: colIn(c.cols, it.x) });
    }
    const list = [...units.values()].sort((a, b) => a.x0 - b.x0);
    let n = 0;
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i], g = b.x0 - a.x1;
      if (a.col !== b.col) continue;
      widest = Math.max(widest, g);
      if (g > Math.min(a.t, b.t) + .01) n++;
    }
    most = Math.max(most, n); if (n > 1) rows++;
  }
  return { most, rows, widest };
}
function fitWindow(es, Wv, Hv) {
  const t0 = performance.now();
  const { top, band } = caseRoom(Wv, Hv), room = Hv - top - band;
  const plan = bestPlan(foldersOf(es), WALL_HT - CROWN - PLINTH);
  const cases = casesOf(plan), s = Math.min(1.05, (Wv * .94) / (cases[0].Wsh + 2 * SIDE), room / (WALL_HT + 180)), depth = depthOf(cases.flatMap((c) => c.rows));
  // (what was decided, to be looked at: the shelves' heights, how full the bays are)
  const fills = plan.live.map((b) => b.span / b.cap);
  const layout = { cases: plan.K, bays: cases.map((c) => c.cols.length), widths: cases.map((c) => c.Wsh), shelves: plan.n, heights: plan.rows, need: plan.base.map((h) => h - CLEAR),
    extra: plan.extra, left: plan.left, flats: plan.flats, flatFrom: plan.flatH, stacks: plan.seq.filter((it) => it.kind === 'stack').length, mean: plan.mean,
    fills, slack: Math.max(0, ...plan.live.map((b) => b.cap - b.span)), wide: wideGaps(cases), ms: performance.now() - t0 };
  return { cases: cases.map((c) => ({ ...c, depth })), s, layout };
}
// I, II, III ...: the cases of a run numbered
export const roman = (n) => [[100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
  .reduce((o, [v, r]) => { while (n >= v) { o += r; n -= v; } return o; }, '');

// ------------------------------------------------------------------ the shelf
let holdsMade = false;                                    // (what is taken up on the desk made: the study has been gone into)
export function makeShelf(kit, es, win) {
  const { litMat, texOf, canvas, grain, gold, leatherOf, ribbonHue, hash, rng, spineArt, cover, backCover, pageH,
    edgeTex, solidTex, leafEdgeTex, markPath, markTex, markSilk, MARK_EDGE, BANDS, BANDW, S, tableZ, desk, LU, wake } = kit;
  const positions = printedAt(es, kit.positions);
  const { Wv, Hv } = win;
  const { cases, s: scale, layout } = fitWindow(es, Wv, Hv);
  settle(cases, rng, hash);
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
  let zonesMade = null;                                 // (made again when books move to or from the desk)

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
  const grp = new THREE.Group(), caseG = new THREE.Group(), deskG = new THREE.Group();
  let furn = null;                                      // (the one being made: furnish, below)
  grp.add(caseG, deskG);
  const world = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(caseM);
  const add = (geo, m, order = 2, parent = furn, matrix = caseM) => {
    const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = order;
    o.matrixAutoUpdate = false; o.matrix.copy(matrix); o.matrixWorldNeedsUpdate = true;
    parent.add(o); return o;
  };

  // ---------------------------------------------------------------- wood and brass
  const WOOD = [78, 52, 35];                           // (walnut)
  const wood = once('wood', () => forever('wood', () => T(pbrCanvas('walnut', { w: 1024, h: 512, band: [.05, .25], tone: WOOD, contrast: 1 }) || plankOf(1024, 256, WOOD, 5, false), { repeat: true })));
  const woodV = once('woodV', () => forever('woodV', () => T(pbrCanvas('walnut', { w: 512, h: 1024, band: [.35, .25], tone: WOOD.map((v) => v * .94), contrast: 1, rotate: true }) || plankOf(256, 1024, WOOD.map((v) => v * .94 | 0), 9, true), { repeat: true })));
  const woodBack = once('woodBack', () => forever('woodBack', () => T(pbrCanvas('walnut', { w: 512, h: 1024, band: [.65, .25], tone: WOOD.map((v) => v * .70), contrast: 1, rotate: true }) || plankOf(192, 768, WOOD.map((v) => v * .70 | 0), 13, true), { repeat: true })));
  const woodLip = once('woodLip', () => forever('woodLip', () => T(pbrCanvas('walnut', { w: 1024, h: 96, band: [.2, .05], tone: [96, 62, 41], contrast: 1 }) || plankOf(768, 64, [98, 68, 46], 21, false), { repeat: true })));
  const VARNISH = { gloss: 1, rough: .3, f0: .045 };     // (french polished)
  const polished = (tex, o = {}) => mat(tex, { ...VARNISH, solid: true, ...o });
  // a moulding of the case: its own plank, darkened in its hollows
  const mouldM = (key, pr, o = {}) => once('mould|' + key, () => polished(forever('mould|' + key, () => T(hollowed(pbrCanvas('walnut', { w: 1024, h: 96, band: [.55, .06], tone: [92, 60, 40], contrast: 1 }) || plankOf(768, 96, [92, 63, 43], 27, false), pr), { repeat: true })), { k: .6, lo: .32, rough: .24, ...o }));
  // (the grain repeated every 600 mm along it, 150 across)
  const uvLong = (f, p) => p.map(([x, y, z]) => (f === 'z0' || f === 'z1' ? [x / 600, y / 150] : f[0] === 'y' ? [x / 600, z / 150] : [y / 600, z / 150]));
  const uvTall = (f, p) => p.map(([x, y, z]) => (f[0] === 'x' ? [y / 150, z / 600] : f[0] === 'y' ? [x / 150, z / 600] : [x / 150, y / 600]));
  const gilt = once('gilt', () => { const [c, x] = canvas(64, 64, 2); x.fillStyle = gold(x, 0, 0, 64, 64); x.fillRect(0, 0, 64, 64); grain(x, 64, 64, 12); return T(c, { repeat: true }); });
  const brass = mat(gilt, { k: .42, lo: .5, gloss: 1, rough: .26, metal: 1, solid: true });
  const top = Ht - CROWN;                                // (where the crown begins)
  // A case's own wood and brass, W wide with the bays cols (as baysOf makes them): its sides, shelves, crown,
  // plinth, cupboard, frieze and uprights, as a group, made once for each width there is (one of it to each
  // case of that width), and the frieze's cartouche to be lettered for each
  const furnish = (W, cols) => {
    furn = new THREE.Group();
    let friezeOf = null;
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
    // the crown and the plinth: Austrian Prunksaal grand stepped cornice & gilt frieze reaching the room cove
    const round3 = [[-SIDE, D], [-SIDE, -4], [W + SIDE, -4], [W + SIDE, D]];
    shelves.box([-SIDE, W + SIDE], [-6, D], [top, top + 24], undefined, uvLong);   // (tall frieze band)
    const recess = Quads().box([-SIDE, W + SIDE], [-9, D], [top + 24, top + 38], undefined, uvLong);   // (behind the dentils)
    const cornice = (z) => profile([2, z + 23], [5, z + 23], 0, [5, z + 25.5], 0, round([5, z + 25.5], [11, z + 30.5]), 0, [11, z + 31.5], 0, [5, z + 31.5], 0, [5, z + 38.5], 0, [18, z + 38.5], 0, [18, z + 47.5], 0, [20, z + 47.5], 0, [20, z + 49.5], 0, ogee([20, z + 49.5], [29, z + 61]), 0, [29, z + CROWN], 0, [0, z + CROWN]);
    add(moulding(round3, cornice(top), planAt), mouldM('cornice', cornice(0)));
    // (a plinth block, a torus, a fillet, a cyma reversa to the case)
    const plinth = profile([9, 0], [9, 11], 0, [7.6, 11], 0, [7.6, 12.4], 0, bead([7.6, 12.4], [7.6, 18.4], 3), 0, [6, 18.4], 0, [6, 19.8], 0, ogee([6, 19.8], [1.4, 26]), 0, [1.4, PLINTH - BOARD], 0, [0, PLINTH - BOARD]);
    add(moulding(round3, plinth, planAt), mouldM('plinth', plinth));
    shelves.box([-SIDE, W + SIDE], [-4, D], [0, PLINTH - BOARD], ['y0', 'x0', 'x1', 'z1'], uvLong);
    add(sides.geo(), polished(woodV, { k: .5, lo: .36, bump: .5 }));
    add(shelves.geo(), polished(wood, { k: .5, lo: .38, bump: .5 }));
    add(back.geo(), mat(woodBack, { k: .46, lo: .44, gloss: .35, rough: .44, solid: true, caseBack: true }));
    // fine gilt cornice bead along the grand crown
    add(Quads().box([-SIDE - 18, W + SIDE + 18], [-20.8, -19.6], [top + 47.6, top + 49.6], ['y0', 'z0', 'z1']).geo(), brass, 3);
    // the cupboard it stands on, down to the floor: a moulded ledge at the desk's height, doors of
    // raised panels with gilt lock plates (mounts.js), a skirting
    {
      const floor = ROOM.floor, round4 = [[-SIDE - 2, D], [-SIDE - 2, -18], [W + SIDE + 2, -18], [W + SIDE + 2, D]];
      const ledge = profile([0, -26], [7, -24], 0, bead([7, -24], [7, -13], 5), 0, [9, -11], 0, ogee([9, -11], [17, -2]), 0, [17, 0], 0, [0, 0]);
      add(moulding(round4, ledge, planAt), mouldM('ledge', ledge), -12);
      add(Quads().box([-SIDE - 2, W + SIDE + 2], [-18, D], [-26, -.4], ['z1'], uvLong).geo(), polished(wood, { k: .5 }), -12);
      add(Quads().box([-SIDE - 2, W + SIDE + 2], [-18, D], [floor + 64, -26], ['y0', 'x0', 'x1'], uvTall).geo(), polished(woodV, { k: .5, bump: .4 }), -12);
      const skirt = profile([11, floor], [11, floor + 40], 0, [9, floor + 40], 0, ogee([9, floor + 40], [2, floor + 62]), 0, [0, floor + 64]);
      add(moulding(round4, skirt, planAt), mouldM('skirt', skirt), -12);
      // (a door under each side bay, a pair under the middle one)
      const z0 = floor + 78, z1 = -40;
      // (a door under a side bay, a pair under the middle one: the others' ends at the uprights' middles)
      const ends = [-SIDE + 12, ...cols.slice(1).map((c) => c.x0 - UPRIGHT / 2), W + SIDE - 12];
      const spans = cols.flatMap((c, i) => (c.w > SIDE_W + 1 ? [[ends[i], (ends[i] + ends[i + 1]) / 2], [(ends[i] + ends[i + 1]) / 2, ends[i + 1]]] : [[ends[i], ends[i + 1]]]));
      const doorT = once('door', () => forever('door', () => T(pbrCanvas('walnut', { w: 512, h: 1024, band: [.1, .3], tone: [82, 52, 34], contrast: 1, rotate: true }) || plankOf(256, 1024, [84, 56, 38], 17, true), { repeat: true })));
      const bolt = profile([0, 0], [0, 2.4], 0, round([0, 2.4], [4, 5.4]), ogee([4, 5.4], [13, 2]), 0, [15, 2], 0, [15, 0]);
      const plate = lockPlate(), STILE = plate ? 88 : 40;
      const plateGold = plate && once('lockPlate', () => { const m = mat(T(plate.face), { k: .3, lo: .7, gloss: .8, rough: .3, metal: .4, lift: .1 }); m.uniforms.tint.value.set(1.5, 1.45, 1.35); return m; });
      const plateShade = plate && once('lockShade', () => mat(T(plate.shadow), { k: 0, lo: 1 }));
      const doors = Quads(), panels = Quads(), uvD = (a, b, c_, d) => [[a / 300, d / 1200], [b / 300, d / 1200], [b / 300, c_ / 1200], [a / 300, c_ / 1200]];
      for (const [i, [s0, s1]] of spans.entries()) {
        const a = s0 + 3, b = s1 - 3;
        doors.add([[a, -21, z1], [b, -21, z1], [b, -21, z0], [a, -21, z0]], uvD(a, b, -z1, -z0));
        const ia = a + STILE, ib = b - STILE, za = z0 + 58, zz = z1 - 58;
        const rect = [[ia, za], [ia, zz], [ib, zz], [ib, za]];
        add(moulding(rect, bolt, (x, z, o, h, m) => [x + o * m[0], -21 - h, z + o * m[1]], { closed: true, uvL: 300 }), mouldM('bolt', bolt, { rough: .3 }), -12);
        panels.add([[ia + 34, -23.4, zz - 34], [ib - 34, -23.4, zz - 34], [ib - 34, -23.4, za + 34], [ia + 34, -23.4, za + 34]], uvD(ia, ib, -zz, -za));
        const kx = i < spans.length / 2 ? b - STILE / 2 : a + STILE / 2, kz = z1 - (z1 - z0) * .4;
        if (plate) {
          const { face, shadow } = lockPlateGeo(plate, STILE - 6, kx, -21, kz);
          add(shadow, plateShade, -12); add(face, plateGold, -11);
          continue;
        }
        add(new THREE.SphereGeometry(8.5, 20, 14).translate(kx, -30, kz), brass, -12);
        add(new THREE.CylinderGeometry(3.4, 5.5, 9, 16).translate(kx, -25, kz), brass, -12);
      }
      add(doors.geo(), polished(doorT, { k: .52, bump: .4 }), -12);
      add(panels.geo(), polished(once('doorPanel', () => forever('doorPanel', () => T(pbrCanvas('walnut_fine', { w: 1024, h: 1024, band: [.02, .3], tone: [96, 61, 40], contrast: 1, rotate: true }) || plankOf(256, 1024, [96, 66, 46], 23, true), { repeat: true }))), { k: .55, rough: .3 }), -12);
    }
    add(recess.geo(), mat(woodBack, { k: .45, gloss: .5, rough: .35, solid: true }));
    // ---------------------------------------------------------------- the carver's and the brass founder's
    // work, only what the structure asks: dentils under the cornice, the case's number on its frieze,
    // fluted pilasters with their bases and capitals; the books themselves its ornament
    {
      const carved = polished(woodLip, { k: .62, lo: .3 });
      const disc = (x, y, z, r, m) => {                      // a rosette facing out: a dished disc and its boss
        const g = new THREE.LatheGeometry([[0, 0], [r, 0], [r * .96, .7], [r * .62, .9], [r * .55, .5], [r * .3, .8], [r * .22, 1.9], [0, 2.2]].map(([a, b]) => new THREE.Vector2(a, b)), 20);
        g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1)));
        g.translate(x, y, z); add(g, m, 3);
      };
      // dentils under the grand cornice
      const dent = Quads();
      for (let x = -SIDE - 2; x < W + SIDE - 3; x += 11) dent.box([x, x + 6], [-16.2, -9], [top + 31.6, top + 38.4], ['y0', 'x0', 'x1', 'z0', 'z1'], uvLong);
      add(dent.geo(), carved);
      // the frieze: Austrian dark-walnut band inlaid with double gilt rules & central imperial cartouche
      friezeOf = (words, into) => {
      const fw = W + 2 * SIDE, fk = Math.min(3.5, 6400 / fw);
      const [fc, fx] = canvas(fw, 22, fk);
      fx.fillStyle = 'rgb(52,33,21)'; fx.fillRect(0, 0, fw, 22);
      fx.strokeStyle = gold(fx, 0, 0, 0, 22); fx.fillStyle = fx.strokeStyle;
      fx.lineWidth = .65; for (const y of [1.8, 20.2]) { fx.beginPath(); fx.moveTo(0, y); fx.lineTo(fw, y); fx.stroke(); }
      fx.lineWidth = .35; for (const y of [3.3, 18.7]) { fx.beginPath(); fx.moveTo(0, y); fx.lineTo(fw, y); fx.stroke(); }
      const cart = Math.min(220, fw * .34);
      fx.lineWidth = 1;
      fx.beginPath(); fx.roundRect(fw / 2 - cart / 2, 3.2, cart, 15.6, 2.2); fx.fillStyle = 'rgb(34,18,10)'; fx.fill(); fx.stroke();
      fx.fillStyle = gold(fx, 0, 4, 0, 18); fx.font = '600 10.6px Baskerville, "Songti SC", serif'; fx.textAlign = 'center'; fx.textBaseline = 'middle';
      if ('letterSpacing' in fx) fx.letterSpacing = '2.4px';
      fx.fillText(words, fw / 2, 11.4, cart - 20);
      for (const x of [fw / 2 - cart / 2 + 8, fw / 2 + cart / 2 - 8]) { fx.beginPath(); fx.arc(x, 11, 1.8, 0, 7); fx.fill(); }
      grain(fx, fw, 22, 10);
      add(Quads().add([[-SIDE, -6.3, top + 23], [W + SIDE, -6.3, top + 23], [W + SIDE, -6.3, top + 1], [-SIDE, -6.3, top + 1]]).geo(), mat(T(fc), { k: .4, lo: .45, gild: 1, gloss: .8, rough: .32 }), 3, into);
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
        trim.box([a - 1, b + 1], [-15.8, -6.2], [top - .2, top + 30.8], ['y0', 'x0', 'x1', 'z1'], uvTall);      // (the block in the frieze)
        const xc = (a + b) / 2;
        disc(xc, -15.9, top + 14.5, 6.4, brass);
        add(Quads().box([a + 1, b - 1], [-6.8, -6.2], [top - 12.2, top - 11.0]).geo(), brass, 3);
      }
      add(shaft.geo(), polished(flute, { k: .55, lo: .3, rough: .28 }));
      add(trim.geo(), carved);
      // a line of brass along the plinth
      add(Quads().box([-SIDE - 8, W + SIDE + 8], [-13.6, -13], [5, 6.6], ['y0', 'z0', 'z1']).geo(), brass, 3);
      // the top of the crown, behind its polished edge: a dust board, never finished (and out of the
      // desk lamp's reach)
      const topQuad = (x0, x1, y0, y1, z, uv) => Quads().add([[x0, y1, z], [x1, y1, z], [x1, y0, z], [x0, y0, z]], uv);
      add(topQuad(-SIDE - 28, W + SIDE + 28, -30, D, Ht + .15, [[0, D / 150], [(W + 2 * SIDE) / 600, D / 150], [(W + 2 * SIDE) / 600, 0], [0, 0]]).geo(), mat(once('dust', () => T(plankOf(512, 128, WOOD.map((v) => v * .5 | 0), 41, false), { repeat: true })), { k: .5, gloss: .25, rough: .55 }), 3);
    }
    // the uprights between the wall's bays
    {
      const uprights = Quads();
      for (const c of cols.slice(1)) uprights.box([c.x0 - UPRIGHT, c.x0], [-2, D - 6], [PLINTH - BOARD, top], undefined, uvTall);
      add(uprights.geo(), polished(woodV, { k: .52, bump: .4 }));
    }
    fuse(furn, { cull: true });
    return { furn, friezeOf };
  };
  // Still pieces that are drawn alike (the same shaders, pictures, light and matrix) made one mesh each: a case's wood and
  // brass came to some three hundred draws for the run, one a box, a moulding, a knob; the room about them and the book
  // slide's ends the same. Only the lit kinds nothing changes after (litMat, chamber.js's surf, not what blends it). (A
  // case's first piece stays first, with its matrix: irradiance.js, irrKey, reads where the case stands from it)
  const ids = new WeakMap();
  let idN = 0;
  const idOf = (v) => ids.get(v) || ids.set(v, ++idN).get(v);
  const still = (o) => { const m = o.material; return o.isMesh && !o.children.length && !o.name && o.visible && !Array.isArray(m) && m.uniforms?.map && (m.uniforms.L || (m.uniforms.velvet && !m.transparent)); };
  const alike = (o) => {
    const m = o.material;
    const vals = Object.entries(m.uniforms).map(([n, { value: v }]) => [n, v === null || typeof v !== 'object' ? v : v.isTexture ? v.uuid : v.isVector2 || v.isVector3 || v.isVector4 || v.isColor ? v.toArray() : idOf(v)]);
    return JSON.stringify([vals, shaderOf(m.vertexShader), shaderOf(m.fragmentShader), m.side, m.transparent, m.depthWrite, m.depthTest, m.blending, m.polygonOffset, m.polygonOffsetFactor, m.forceSinglePass, m.defines,
      o.renderOrder, o.frustumCulled, o.matrix.elements, Object.keys(o.geometry.attributes).sort()]);
  };
  const shaderIds = new Map(), shaderOf = (src) => shaderIds.get(src) || shaderIds.set(src, shaderIds.size + 1).get(src);
  // (geometries of the same attributes run together, indexed)
  const joinGeos = (geos) => {
    const g = new THREE.BufferGeometry();
    let nv = 0, ni = 0;
    for (const s_ of geos) { nv += s_.attributes.position.count; ni += s_.index ? s_.index.count : s_.attributes.position.count; }
    const I = new Uint32Array(ni);
    for (const name of Object.keys(geos[0].attributes)) {
      const n = geos[0].attributes[name].itemSize, a = new Float32Array(nv * n);
      let at = 0;
      for (const s_ of geos) { const v = s_.attributes[name]; a.set(v.array.subarray(0, v.count * n), at); at += v.count * n; }
      g.setAttribute(name, new THREE.BufferAttribute(a, n));
    }
    let base = 0, at = 0;
    for (const s_ of geos) {
      const c = s_.attributes.position.count, ix = s_.index;
      if (ix) for (let i = 0; i < ix.count; i++) I[at++] = base + ix.array[i];
      else for (let i = 0; i < c; i++) I[at++] = base + i;
      base += c;
    }
    g.setIndex(new THREE.BufferAttribute(I, 1));
    return g;
  };
  function fuse(group, { cull = false, apart = () => 0 } = {}) {   // (apart: what else keeps two from being one)
    const sets = new Map();
    for (const o of group.children) {
      if (!still(o)) continue;
      const k = alike(o) + apart(o);
      if (!sets.has(k)) sets.set(k, []);
      sets.get(k).push(o);
    }
    for (const list of sets.values()) {
      if (list.length < 2) continue;
      const geo = joinGeos(list.map((o) => o.geometry));
      for (const o of list) o.geometry.dispose();
      list[0].geometry = geo; if (cull) list[0].frustumCulled = true; geo.computeBoundingSphere();
      for (const o of list.slice(1)) group.remove(o);
    }
  }
  // (a thing that moves as one, its pieces in groups of their own: brought into its frame first)
  function fuseWhole(thing) {
    thing.updateMatrixWorld(true);
    const inv = thing.matrixWorld.clone().invert(), list = [];
    thing.traverse((o) => { if (o.isMesh) list.push(o); });
    for (const o of list) {
      o.geometry = o.geometry.clone().applyMatrix4(o.matrixWorld.clone().premultiply(inv));
      o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1); o.updateMatrix(); thing.add(o);
    }
    for (const o of [...thing.children]) if (!o.isMesh) thing.remove(o);
    fuse(thing);
  }
  // ---------------------------------------------------------------- pictures shared on pages
  // Many small pictures drawn by one material must be one texture: pages of them, each picture at its own size with its
  // edge run on 8 px round it (the smaller mipmaps of a neighbour stay out of it)
  const PAD = 8, up8 = (v) => Math.ceil(v / 8) * 8;
  function pager(W, H, o) {
    const pages = [];
    let pg = null, x = 0, y = 0, row = 0;
    const open = (h) => {
      const c = document.createElement('canvas'); c.width = W; c.height = h;
      const was = owner; owner = null; pg = { c, x: c.getContext('2d'), tex: T(c, o), W, H: h }; owner = was;
      pages.push(pg); x = y = row = 0;
    };
    // (rows left to right; sizes: of all that are to come, so that a page is made only as high as is used)
    const place = (w, h) => {
      const cw = up8(w + 2 * PAD), ch = up8(h + 2 * PAD);
      if (x + cw > W) { x = 0; y += row; row = 0; }
      const at = { x: x + PAD, y: y + PAD, w, h, full: y + ch };
      x += cw; row = Math.max(row, ch);
      return at;
    };
    return {
      pages,
      // the pictures' places worked out, their pages made (sizes: [w, h] each); paint(cell, picture) after
      lay(sizes) {
        const cells = [], high = [];
        x = y = row = 0;
        let p = 0;
        for (const [w, h] of sizes) {
          let at = place(w, h);
          if (at.full > H) { p++; x = y = row = 0; at = place(w, h); }
          high[p] = Math.max(high[p] || 0, at.full);
          cells.push({ ...at, p });
        }
        const made = high.map((h) => { open(h); return pg; });
        pg = null;
        return cells.map((c) => ({ ...c, page: made[c.p] }));
      },
      // one more, on the page being filled (pages of the full height)
      add(src) {
        if (!pg) open(H);
        let at = place(src.width, src.height);
        if (at.full > H) { open(H); at = place(src.width, src.height); }
        const cell = { ...at, page: pg };
        paint(cell, src);
        return cell;
      },
    };
  }
  function paint({ page, x: X, y: Y, w, h }, src) {
    const x = page.x, sw = src.width, sh = src.height;
    x.drawImage(src, X, Y);
    x.drawImage(src, 0, 0, 1, sh, X - PAD, Y, PAD, sh); x.drawImage(src, sw - 1, 0, 1, sh, X + w, Y, PAD, sh);
    x.drawImage(src, 0, 0, sw, 1, X, Y - PAD, sw, PAD); x.drawImage(src, 0, sh - 1, sw, 1, X, Y + h, sw, PAD);
    for (const [u, v, dx, dy] of [[0, 0, -PAD, -PAD], [sw - 1, 0, w, -PAD], [0, sh - 1, -PAD, h], [sw - 1, sh - 1, w, h]]) x.drawImage(src, u, v, 1, 1, X + dx, Y + dy, PAD, PAD);
    page.tex.needsUpdate = true;
  }
  // one spine pictured anew where it lies on a page (its book sealed, or unsealed): the page's canvas let go of, only that piece laid on the card
  function repaintCell(c, src) {
    if (c.page.c.width) { paint(c, src); return; }
    const piece = document.createElement('canvas'); piece.width = c.w + 2 * PAD; piece.height = c.h + 2 * PAD;
    paint({ page: { x: piece.getContext('2d'), tex: {} }, x: PAD, y: PAD, w: c.w, h: c.h }, src);
    const t = texOf(piece, { mip: false });
    kit.copy(t, c.page.tex, new THREE.Vector2(c.x - PAD, c.y - PAD));
    t.dispose();
  }
  // a book's spine as it is now, wherever it is drawn
  function reseal(id) {
    const it = byId.get(id);
    if (!it || it.type !== 'book') return false;
    const own = !!it.parts;
    if (own) drop(it);
    if (jobs[it.bay]) build(it.bay);
    for (const cells of [merged[it.bay]?.cells, close?.cells]) { const c = cells?.get(it); if (c) repaintCell(c, spineCanvas(it.e, it.m, c.w / Math.max(8, it.m.T * readerPx(it.m) * 1.09) * readerPx(it.m))); }
    if (own) { make(it); place(it); }
    return true;
  }
  // a geometry's 0..1 pictured into its cell
  function inCell(geo, c) {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (c.x + uv.getX(i) * c.w) / c.page.W, (c.y + uv.getY(i) * c.h) / c.page.H);
    return geo;
  }
  // the cases of the run, side by side along the wall, each its own books' plates and its number
  // (the furniture of the whole ones made once and repeated; the last, if narrower, has its own)
  const builds = new Map();
  const bays = cases.map((c, k) => {
    const g = new THREE.Group(); g.matrixAutoUpdate = false; g.matrix.copy(bayM(k)); g.matrixWorldNeedsUpdate = true;
    let b = builds.get(c.Wsh);
    if (!b) builds.set(c.Wsh, b = { ...furnish(c.Wsh, c.cols), used: 0 });
    g.add(b.used++ ? b.furn.clone() : b.furn);
    caseG.add(g);
    return g;
  });
  furn = null;
  cases.forEach((c, k) => builds.get(c.Wsh).friezeOf(multi ? `BIBLIOTHECA · ${roman(k + 1)}` : 'BIBLIOTHECA', bays[k]));

  // a brass plate at the head of each bay for what stands in it (their pictures on shared pages, so that those alike are one draw)
  const plaques = [], plates = pager(2048, 512);
  const plate = (pc, geo, o, order, k) => { const c = plates.add(pc); add(inCell(geo, c), mat(c.page.tex, o), order, bays[k]); };
  // (lacquered brass, a little dull: with the window mirrored in it bright, its letters could not be read)
  const plaqueLook = { k: .36, lo: .5, metal: .6, gloss: .42, rough: .46 }, labelLook = { k: .38, lo: .48, metal: .6, gloss: .36, rough: .5 };
  cases.forEach((c, k) => {
    c.plaques = [];
    for (const sec of c.sections) {
      const label = `${sec.catName} · ${sec.count}`;
      const wmm = clamp(letters(label) * 6.2 + 34, 92, 260), hmm = 16;
      const [pc, px] = canvas(wmm, hmm, 5);
      px.fillStyle = gold(px, 0, 0, wmm, hmm); px.fillRect(0, 0, wmm, hmm);
      px.strokeStyle = 'rgba(38,22,5,.82)'; px.lineWidth = .75; px.strokeRect(1.2, 1.2, wmm - 2.4, hmm - 2.4);
      px.fillStyle = sec.catColor; px.beginPath(); px.arc(8.5, hmm / 2, 3.2, 0, 7); px.fill();
      px.strokeStyle = 'rgba(255,240,196,.65)'; px.lineWidth = .5; px.stroke();
      px.fillStyle = 'rgba(30,16,3,.95)'; px.textAlign = 'center'; px.textBaseline = 'middle';
      px.font = '700 8.2px Baskerville, "Songti SC", serif';
      px.fillText(label.toUpperCase(), wmm / 2 + 3, hmm / 2 + .4, wmm - 24);
      px.beginPath(); px.arc(wmm - 6, hmm / 2, 1.1, 0, 7); px.fillStyle = 'rgba(55,34,8,.82)'; px.fill();
      const zc = top - hmm / 2 - 2, cx = sec.x0 + sec.w / 2;
      const pGeo = Quads().add([[cx - wmm / 2, -6.6, zc + hmm / 2], [cx + wmm / 2, -6.6, zc + hmm / 2], [cx + wmm / 2, -6.6, zc - hmm / 2], [cx - wmm / 2, -6.6, zc - hmm / 2]]).geo();
      plate(pc, pGeo, plaqueLook, 5, k);
      const info = { bay: k, col: sec.col, wmm, hmm, zc, cx, catKey: sec.catKey, name: sec.catName };
      c.plaques.push(info);
      plaques.push(info);
    }
  });

  // brass plates on the shelves' edges, naming the folders (and their stacks of loose sheets) where they begin
  // (each within its own bay, and by the books it names: one that would have to stand more than 40 mm
  // from them, for the plate before it, is left out; the chips along the foot name every folder)
  cases.forEach((c, k) => { for (const r of c.rows) {
    let taken = 0, bay = -1;
    for (const l of r.labels) {
      const text = l.text, wmm = clamp(letters(text) * 4.1 + 16, 36, 126), hmm = 11.5, col = colIn(c.cols, l.x), { x0: bx, w: bw } = c.cols[col];
      if (col !== bay) { bay = col; taken = 0; }
      const x0 = Math.max(taken, clamp(l.x - 2, bx + 4, bx + bw - wmm - 4));
      if (x0 - (l.x - 2) > 40 || x0 + wmm > bx + bw - 2) continue;
      taken = x0 + wmm + 4;
      const [cc, x] = canvas(wmm, hmm, 5);
      x.fillStyle = gold(x, 0, 0, wmm, hmm); x.fillRect(0, 0, wmm, hmm);
      x.strokeStyle = 'rgba(40,24,6,.75)'; x.lineWidth = .5; x.strokeRect(1, 1, wmm - 2, hmm - 2);
      if (l.catColor) { x.fillStyle = l.catColor; x.fillRect(2.6, 2.6, 2.2, hmm - 5.2); }
      x.fillStyle = 'rgba(20,10,2,.98)'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = '700 7.2px Baskerville, "Songti SC", serif'; x.fillText(text.toUpperCase(), wmm / 2 + 1, hmm / 2 + .3, wmm - 10);
      for (const sx of [wmm - 3]) { x.beginPath(); x.arc(sx, hmm / 2, .8, 0, 7); x.fillStyle = 'rgba(60,40,10,.8)'; x.fill(); }
      const z0 = r.floor - BOARD + 4.2;
      plate(cc, Quads().add([[x0, -5.2, z0 + hmm], [x0 + wmm, -5.2, z0 + hmm], [x0 + wmm, -5.2, z0], [x0, -5.2, z0]]).geo(), labelLook, 3, k);
    }
  } });
  for (const g of bays) fuse(g, { cull: true });

  // Austrian brass cornice gallery picture-lights mounted atop each bookcase bay for warm night illumination (ISSUE-09)
  // (Rolling ladder removed per user feedback ISSUE-10: replaced by direct category zoom-focus camera buttons!)
  const runX1 = (cases.length - 1) * pitchMm + cases[cases.length - 1].Wsh + SIDE;     // (the run's far end)
  const shelfLampGlows = [];
  {
    const lampZ = Ht - 34;
    const bulbMat = new THREE.ShaderMaterial({
      uniforms: { k: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float k; varying vec2 vUv; void main() { float e = sin(vUv.x * 3.14159); gl_FragColor = vec4(vec3(1.0, 0.82, 0.48) * (0.12 + k * 1.15) * (0.6 + 0.4 * e), 0.2 + k * 0.8); }',
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    materials.add(bulbMat);
    shelfLampGlows.push(bulbMat);
    // (the hoods' brass: what a drawn half tube mirrors runs in lines along it, dark case below, the
    // room's horizon, the pale ceiling above; the gilt's flat gold made them rolls of mustard card.
    // Round the section from the front lip, u 0.21 facing the room, 0.66 straight up)
    const hoodTex = once('hoodBrass', () => {
      const [c, x] = canvas(256, 64, 2), g = x.createLinearGradient(0, 0, 256, 0);
      for (const [u, l] of [[0, .62], [.012, .95], [.03, .3], [.10, .2], [.19, .34], [.245, .2], [.275, .26], [.315, .92], [.345, 1.25], [.385, .84], [.46, .52], [.58, .4], [.7, .3], [1, .16]]) {
        g.addColorStop(u, `rgb(${[176, 134, 70].map((v) => Math.min(255, Math.round(v * l + Math.max(0, l - .8) * 60))).join()})`);
      }
      x.fillStyle = g; x.fillRect(0, 0, 256, 64);
      for (let i = 0, r = 7; i < 260; i++) {                 // (drawn: hair lines along it; and the bloom of age)
        r = (r * 16807) % 2147483647; const u = r / 2147483647 * 256;
        r = (r * 16807) % 2147483647; const d = r % 2 === 0;
        x.fillStyle = d ? 'rgba(40,24,8,.07)' : 'rgba(255,232,180,.05)'; x.fillRect(u, 0, .7, 64);
      }
      return T(c);
    });
    const agedBrass = mat(hoodTex, { k: .8, lo: .3, gloss: .55, rough: .3, metal: 1 });
    for (let k = 0; k < cases.length; k++) {
      for (const col of cases[k].cols) {
        const lx = k * pitchMm + col.x0 + col.w / 2;
        // a library picture lamp: a brass hood, half round, its ends closed and banded, hung out over
        // the books on two swan-necked arms from rosettes on the cornice. (A slim tube between two
        // balls, it read as a rail for towels)
        const hy = -150, hz = lampZ - 16, R = 30, from = -Math.PI * .74, arc = Math.PI * 1.12;   // (open down and back)
        const hood = (x, r, long) => {
          const g = new THREE.CylinderGeometry(r, r, long, 28, 1, false, from, arc);
          g.rotateZ(Math.PI / 2); g.translate(x, hy, hz);
          add(g, agedBrass, 5, caseG);
        };
        hood(lx, R, 262);
        for (const s of [-131, -104, 104, 131]) hood(lx + s, R + 1.8, Math.abs(s) > 110 ? 7 : 3);
        for (const s of [-131, 131]) add(new THREE.SphereGeometry(6, 12, 10).translate(lx + s + Math.sign(s) * 7, hy, hz), brass, 5, caseG);
        for (const s of [-72, 72]) {
          add(new THREE.CylinderGeometry(10, 12, 6, 18).translate(lx + s, -18, lampZ + 6), brass, 5, caseG);
          const arm = new THREE.CatmullRomCurve3([
            new THREE.Vector3(lx + s, -20, lampZ + 6),
            new THREE.Vector3(lx + s, -52, lampZ + 30),
            new THREE.Vector3(lx + s, -104, lampZ + 36),
            new THREE.Vector3(lx + s, hy + 4, hz + R - 1),
          ]);
          add(new THREE.TubeGeometry(arm, 28, 3.2, 10), brass, 5, caseG);
        }
        const glowBar = new THREE.PlaneGeometry(250, 30);
        glowBar.rotateX(Math.PI - .5); glowBar.translate(lx, hy + 8, hz - 8);
        add(glowBar, bulbMat, 6, caseG);
      }
    }
  }
  {
    const shade = (uniforms, frag) => { const m = new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vP; ${frag}` }); materials.add(m); return m; };
    fuse(caseG);                                        // (the picture lamps' brass)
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
    right: CASE_X + D + 3, back: Math.min(-2600, yLeft - runX1 - CORNER) });
  grp.add(chamber.grp);
  // (the room's still pieces one mesh a kind; what stands on the desk apart from what does not, tools/bake/export.mjs
  // telling them by where each mesh lies)
  chamber.grp.updateMatrixWorld(true);
  const onDesk = (o) => { o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld), a = mm(ROOM.desk.x0, ROOM.desk.y0, 0), z = mm(ROOM.desk.x1, ROOM.desk.y1, 0); return +(b.min.x > a.x && b.max.x < z.x && b.min.y > a.y && b.max.y < z.y && b.min.z > tableZ - 5 * S); };
  const groups = [];
  chamber.grp.traverse((o) => { if (!o.isMesh && o.children.length) groups.push(o); });
  for (const g of groups) fuse(g, { apart: onDesk });

  // ---------------------------------------------------------------- the bound books
  // (their pictures shared, their materials each book's own: lit as it stands, on a case or the desk)
  const sideTex = (title) => once('side|' + leatherOf(title), () => T(backCover(title, 2)));
  const sideMat = (title) => mat(sideTex(title), { ...LEATHER, solid: true });
  const edgeT = (title) => once('edgeT|' + leatherOf(title), () => { const t = edgeTex(leatherOf(title)); textures.add(t); return t; });
  const edgeMat = (title) => mat(edgeT(title), { k: .6, ...LEATHER, solid: true });
  const leafMat = () => mat(leafEdgeTex(), { k: .5, lo: .4, solid: true });
  const hbT = (title) => once('hbT|' + ribbonHue(title), () => {
    const [c, x] = canvas(32, 4, 1), [r0, g0, b0] = ribbonHue(title);
    for (let i = 0; i < 32; i++) { x.fillStyle = i % 4 < 2 ? `rgb(${r0},${g0},${b0})` : 'rgb(222,206,170)'; x.fillRect(i, 0, 1, 4); }
    return T(c, { repeat: true, mip: false });
  });
  const hbMat = (title) => mat(hbT(title), { k: .6, solid: true });
  const cardT = (title) => once('cardT|' + ribbonHue(title), () => { const t = solidTex(markSilk() ? MARK_EDGE : ribbonHue(title).map((v) => v * .45)); textures.add(t); return t; });
  const cardEdge = (title) => mat(cardT(title), { k: .6 });
  // (drawn in the reader's px for a page of its height, as the desk's book is, at the case's scale)
  const readerPx = (m) => pageH / m.h;                 // a mm of it, in the reader's px
  // (res: its px to a mm; as the whole case is seen, or finer, closer)
  function spineCanvas(e, m, res = S) {
    const k = readerPx(m), arc = Math.max(8, m.T * k * 1.09);      // (the leather round its rounded back)
    return spineArt(arc, m.H * k, e.title, { s: res / k, code: e.code, catColor: e.catColor, progress: e.total && e.done < e.total ? e.done / e.total : null, sealed: window.Sealed?.has(e.id) ? k : 0 });
  }
  // across a book, where its bookmark lies: between the leaves read and those still to read
  const cardX = (e, m, pos) => m.B + m.paper * (1 - clamp((pos - 1) / Math.max(2, e.pages), 0, 1));
  // a book's bookmark: a card standing out of its head, at page pos (its face across the book, its width back into it)
  function bookCard(e, m, pos) {
    const { B, bulge, h, SQ, w } = m;
    const silk = markSilk(), bw = h * .1, bl = silk ? bw * silk.ribbon.height / silk.ribbon.width : h * .46, th = .9;
    const shape = new THREE.Shape();
    markPath({ moveTo: (px, py) => shape.moveTo(px - bw / 2, bl / 2 - py), lineTo: (px, py) => shape.lineTo(px - bw / 2, bl / 2 - py),
      quadraticCurveTo: (c, d, px, py) => shape.quadraticCurveTo(c - bw / 2, bl / 2 - d, px - bw / 2, bl / 2 - py) }, bw, bl);
    const eg = new THREE.ExtrudeGeometry(shape, { depth: th, bevelEnabled: false, curveSegments: 8 });
    const uv = eg.attributes.uv, p = eg.attributes.position;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + bw / 2) / bw, (bl / 2 - p.getY(i)) / bl);
    eg.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
    eg.translate(cardX(e, m, pos) - th / 2, bulge + w * .64, SQ + h + bl * .12 - bl / 2);
    const face = mat(T(markTex(bw * S * .6, bl * S * .6, e.title)), { k: .6 });
    const card = new THREE.Mesh(eg, [face, cardEdge(e.title)]);
    card.userData.x = cardX(e, m, pos);
    return card;
  }
  // one bound book, in its own mm (the back board at x 0, the spine's outermost at y 0, its foot at 0)
  // (far: as it stands among those of a case, none of them near: its round and its bands at a sixth of the triangles, by the
  // same normals, so that it looks the same. A case's spines were 300,000 of them, a room's over a million, each smaller than a pixel)
  function bookGeos(m, far = false) {
    const { T: t, B, XO, bulge, H, h, SQ, w, D: Dp } = m;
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
    const spine = spineQ.geo();
    if (far) thin(spine, NS + 1, [0, 3, 6, 9, 12], Ys.flatMap((f, j) => (f === 0 || f === 1 || BANDS.some((b) => { const d = (f - b) / BANDW * 2; return Math.abs(d) < 2.01 && Math.abs(d - Math.round(d)) < .01; }) ? [j] : [])));
    // the boards: the back one (left of the spine as it stands), the front one (right)
    const sides_ = Quads(), covers = Quads(), edges = Quads();
    const uvSide = (f, p) => p.map(([, y, z]) => [(y - bulge) / XO, 1 - z / H]);
    sides_.box([0, B], [bulge, Dp], [0, H], ['x0'], uvSide);
    sides_.box([0, B], [bulge, Dp], [0, H], ['x1'], uvSide);
    sides_.box([t - B, t], [bulge, Dp], [0, H], ['x0'], uvSide);
    covers.box([t - B, t], [bulge, Dp], [0, H], ['x1'], uvSide);
    for (const x of [[0, B], [t - B, t]]) edges.box(x, [bulge, Dp], [0, H], ['y1', 'z0', 'z1'], (f, p) => p.map((_, i) => [i / 4, i < 2 ? .5 : .55]));
    // the leaves: their head, foot and fore-edge, their backs curved in the spine's round
    const leaves = Quads(), y1 = bulge + w;
    const inner = (x) => { const f = clamp((x - B) / (t - 2 * B), 0, 1), th = -a + 2 * a * f; return Math.max(.4, R - (R - .8) * Math.cos(th)); };
    const lv = (x) => x * S * 3 / 512;                      // (a leaf a texel row of leafEdgeTex)
    for (const z of [SQ, SQ + h]) leaves.grid(8, 1, (i, j) => {
      const x = B + (t - 2 * B) * i / 8, y = j ? y1 : inner(x);
      return [[x, y, z], [y * S / 240, lv(x)]];
    });
    // (concave fore-edge of a rounded-back book: middle signatures pulled slightly inward)
    const conc = Math.min(2.6, (t - 2 * B) * .1);
    leaves.grid(1, 8, (i, j) => {
      const f = j / 8, x = B + (t - 2 * B) * (1 - f), z = i ? SQ : SQ + h;
      const y = y1 - conc * Math.sin(Math.PI * f);
      return [[x, y, z], [i * h * S / 240, lv(x)]];
    });
    // the headbands, a round of striped silk along the leaves' back at head and foot
    const hbs = Quads(), rr = 1;
    for (const [zc, dir] of [[SQ + h + .55, 1], [SQ - .55, -1]]) {
      const nu = far ? 5 : 10, nv = far ? 2 : 4;
      hbs.grid(nu, nv, (i, k) => {
        const f = .06 + .88 * i / nu, x = B * .4 + (t - .8 * B) * f, th = k / nv * Math.PI;
        return [[x, inner(x) + .2 + rr - rr * Math.cos(th), zc + dir * (Math.sin(th) * rr - .5)], [i / nu * t * S / 12, k / nv]];
      });
    }
    return { spine, sides: sides_.geo(), covers: covers.geo(), edges: edges.geo(), leaves: leaves.geo(), hbs: hbs.geo() };
  }
  // (on: the cell its spine already has on its bay's page: then sampled just as at rest, not a shade sharper or softer)
  function bookParts(e, m, on) {
    const g = new THREE.Group(), geo = bookGeos(m);
    if (on) inCell(geo.spine, on);
    const spineT = on ? on.page.tex : T(spineCanvas(e, m));
    const spineM = mat(spineT, { ...LEATHER, solid: true }), coverM = mat(sideTex(e.title), { ...LEATHER, solid: true });
    g.add(new THREE.Mesh(geo.spine, spineM), new THREE.Mesh(geo.sides, sideMat(e.title)), new THREE.Mesh(geo.covers, coverM),
      new THREE.Mesh(geo.edges, edgeMat(e.title)), new THREE.Mesh(geo.leaves, leafMat()), new THREE.Mesh(geo.hbs, hbMat(e.title)));
    // the bookmark standing out of its head, at the page where reading stopped (a book read)
    const card = where[e.id] ? bookCard(e, m, where[e.id]) : null;
    if (card) g.add(card);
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
    for (const it of r.items) {
      const front = 5 + (it.type === 'book' ? (rb() - .5) * 3.2 : (rb() - .5) * 6);
      const floor = r.floor + (it.z || 0);
      // (one laid flat, as a book is on a shelf: spine to the room, its head to the left (the title reads
      // along it), its front board up; its height comes to lie along the shelf and its thickness up)
      const local = new THREE.Matrix4().makeTranslation(it.x + (it.flat ? it.m.H : 0), front, floor);
      if (it.flat) local.multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
      if (it.lean) {                                       // (on its lower corner on the side it leans to)
        const foot = it.lean > 0 ? it.m.T : 0;
        local.multiply(new THREE.Matrix4().makeTranslation(foot, 0, 0)).multiply(new THREE.Matrix4().makeRotationY(it.lean)).multiply(new THREE.Matrix4().makeTranslation(-foot, 0, 0));
      }
      const base = caseM.clone().multiply(local);          // (as its case stands in the middle)
      const g = new THREE.Group();
      g.matrixAutoUpdate = false; g.matrix.copy(base); g.matrixWorldNeedsUpdate = true;
      bays[k].add(g);
      const size = it.type === 'book' ? [it.m.T, it.m.D, it.m.H] : [it.m.w, it.m.h, it.m.t];
      const box = new THREE.Box3();
      for (let j = 0; j < 8; j++) box.expandByPoint(new THREE.Vector3((j & 1) * size[0], ((j >> 1) & 1) * size[1], (j >> 2) * size[2]).applyMatrix4(base));
      items.push({ ...it, bay: k, row: ri, front, base, local, g, parts: null, size, box, card: it.type === 'book' && !!where[it.e.id], pull: 0, want: 0, out: 0 });
    }
  }));
  const byId = new Map(items.filter((it) => it.e.id).map((it) => [it.e.id, it]));
  const byKey = new Map(items.map((it) => [it.e.key, it]));
  // a book's models made when its case is come to (those of a long run are not all made at once, and
  // those far off are let go), or when it is on the desk
  function make(it, alone = false) {                    // (alone: with pictures of its own, not its bay's pages)
    if (it.parts) return false;
    const own = { tex: [], mat: [] };
    owner = own;
    try { it.parts = it.type === 'book' ? bookParts(it.e, it.m, alone ? null : close?.cells.get(it) || merged[it.bay]?.cells.get(it)) : bundleParts(it.e, it.m); } finally { owner = null; }
    it.own = own; it.dressed = 0; it.g.add(it.parts.g);
    it.lit = own.mat; it.k = -1; light(it); tint(it);
    if (it.dressRes) dress(it, it.dressRes);             // (its front board as it was, made again)
    return true;
  }
  function tint(it) {                                      // (lifted toward the light as it is drawn out)
    if (it.parts?.spineM) it.parts.spineM.uniforms.tint.value.setScalar(1 + .24 * Math.min(1, it.pull));
    if (it.parts?.sheet) it.parts.sheet.uniforms.tint.value.setScalar(1 + .12 * Math.min(1, it.pull));
  }
  function drop(it) {
    it.g.remove(it.parts.g);
    it.parts.g.traverse((o) => o.isMesh && o.geometry.dispose());
    for (const t of it.own.tex) { t.dispose(); textures.delete(t); }
    for (const m of it.own.mat) { m.dispose(); materials.delete(m); }
    it.parts = it.own = it.lit = null; it.dressed = 0;
  }

  // ---------------------------------------------------------------- the books at rest, a bay drawn at once
  // Every book standing in its place is part of its bay's merged meshes (the spines, boards, edges, leaves, headbands and
  // bookmarks: a mesh each, the spines a page of them each). One that is pointed at, drawn out, carried, lying on the desk
  // or taken is drawn by its own meshes (bookParts, made when it leaves its rest and let go when it is back), its triangles
  // in the merged ones folded to nothing meanwhile. Which is which is settled just before each picture drawn
  // (grp.updateMatrixWorld, below), from the books' state, so that neither two nor none of a book is ever seen
  const merged = new Array(cases.length).fill(null), jobs = new Array(cases.length).fill(null);
  const sidePages = pager(1024, 2048), edgePages = pager(128, 128, { mip: false }), cardPages = pager(512, 512);
  // the headbands' silks, one above another, each the whole width (it repeats along the headband)
  const hbRows = new Map();
  let hbPage = null;
  const hbRow = (title) => {
    if (!hbPage) {
      const c = document.createElement('canvas'); c.width = 32; c.height = 64;
      const was = owner; owner = null; hbPage = { x: c.getContext('2d'), H: 64, tex: T(c, { repeat: true, mip: false }) }; owner = was;
    }
    const key = String(ribbonHue(title));
    if (!hbRows.has(key)) { const y = hbRows.size * 4; hbRows.set(key, y); hbPage.x.drawImage(hbT(title).image, 0, y); hbPage.tex.needsUpdate = true; }
    return hbRows.get(key);
  };
  const cellOf = new Map(), cell = (pages, key, src) => cellOf.get(key) || cellOf.set(key, pages.add(src())).get(key);
  const spineSize = (it, res = S) => {                     // (as spineArt makes its canvas)
    const k = readerPx(it.m), s_ = res / k;
    return [Math.max(1, Math.round(Math.max(8, it.m.T * k * 1.09) * s_)), Math.max(1, Math.round(it.m.H * k * s_))];
  };
  // a book's bookmark into the bay's mesh of them (its face and its edges' cloth on a page)
  function cardGeo(it) {
    const card = bookCard(it.e, it.m, where[it.e.id]), geo = card.geometry, [face, edge] = card.material;
    const fc = cell(cardPages, 'face|' + it.e.title, () => face.uniforms.map.value.image), ec = cell(cardPages, 'edge|' + ribbonHue(it.e.title), () => edge.uniforms.map.value.image);
    face.uniforms.map.value.dispose(); textures.delete(face.uniforms.map.value);
    for (const m of [face, edge]) { m.dispose(); materials.delete(m); }
    const uv = geo.attributes.uv;
    for (const gr of geo.groups) for (let i = gr.start; i < gr.start + gr.count; i++) {
      const c = gr.materialIndex ? ec : fc, u = gr.materialIndex ? .5 : uv.getX(i), v = gr.materialIndex ? .5 : uv.getY(i);
      uv.setXY(i, (c.x + u * c.w) / c.page.W, (c.y + v * c.h) / c.page.H);
    }
    geo.clearGroups(); geo.applyMatrix4(it.base);
    return { geo, page: fc.page };
  }
  const LOOKS = { spine: LEATHER, side: LEATHER, edge: { k: .6, ...LEATHER }, leaf: { k: .5, lo: .4 }, hb: { k: .6 }, card: { k: .6 } };
  // one mesh of a kind on a page: its books' geometries end to end (in the first case's frame, as the books' groups are),
  // where each lies in the index, to be folded away
  function mergedMesh(kind, tex, list) {
    const geo = joinGeos(list.map((x) => x[1])), at = new Map();
    let n = 0;
    for (const [it, g_] of list) {
      const count = g_.index ? g_.index.count : g_.attributes.position.count;
      if (!at.has(it)) at.set(it, []);
      at.get(it).push([n, count]); n += count; g_.dispose();
    }
    const mesh = new THREE.Mesh(geo, mat(tex, { ...LOOKS[kind], solid: kind !== 'card' }));
    mesh.renderOrder = 4; mesh.matrixAutoUpdate = false; mesh.userData = { books: true, kind };
    geo.computeBoundingSphere();
    return { mesh, at, full: geo.index.array.slice() };
  }
  function fold(part, it, off) {
    const spans = part.at.get(it);
    if (!spans) return;
    const ix = part.mesh.geometry.index;
    for (const [at, n] of spans) {
      if (off) ix.array.fill(part.full[at], at, at + n); else ix.array.set(part.full.subarray(at, at + n), at);
      ix.addUpdateRange(at, n);
    }
    ix.needsUpdate = true;
  }
  // a bay's meshes made, a book at a time (a generator: all at once when it must be seen now, else between frames)
  function* building(k) {
    const books = items.filter((it) => it.type === 'book' && it.bay === k);
    const spinePages = pager(4096, 2048);
    const order_ = [...books].sort((a, b) => b.m.H - a.m.H);
    const cells = spinePages.lay(order_.map((it) => spineSize(it)));
    const lists = new Map();                               // (kind and page -> [[book, geometry]])
    const put = (kind, page, it, geo) => {
      const key = kind + '|' + page.tex.uuid;
      if (!lists.has(key)) lists.set(key, { kind, tex: page.tex, list: [] });
      lists.get(key).list.push([it, geo]);
    };
    const leafPage = { tex: leafEdgeTex() };
    for (let i = 0; i < order_.length; i++) {
      const it = order_[i], { title } = it.e, geo = bookGeos(it.m, true);
      for (const g_ of Object.values(geo)) g_.applyMatrix4(it.base);
      paint(cells[i], spineCanvas(it.e, it.m));
      put('spine', cells[i].page, it, inCell(geo.spine, cells[i]));
      const sd = cell(sidePages, 'side|' + leatherOf(title), () => sideTex(title).image);
      put('side', sd.page, it, inCell(geo.sides, sd)); put('side', sd.page, it, inCell(geo.covers, sd));
      const ed = cell(edgePages, 'edge|' + leatherOf(title), () => edgeT(title).image);
      put('edge', ed.page, it, inCell(geo.edges, ed));
      put('leaf', leafPage, it, geo.leaves);
      const y = hbRow(title), huv = geo.hbs.attributes.uv;   // (sampled along the row's middle)
      for (let j = 0; j < huv.count; j++) huv.setY(j, (y + 2) / hbPage.H);
      put('hb', hbPage, it, geo.hbs);
      yield;
    }
    for (const pg_ of spinePages.pages) letGo(pg_.tex);      // (all its spines painted: 30 MB of canvas a page)
    const parts = [], cardsOf = books.filter((it) => where[it.e.id]);
    for (const { kind, tex, list } of lists.values()) { parts.push(mergedMesh(kind, tex, list)); yield; }
    bays[k].add(...parts.map((p) => p.mesh));                // (all at once, and at once folded where a book is out)
    merged[k] = { parts, books, off: new Set(), cards: [], cells: new Map(order_.map((it, i) => [it, cells[i]])) };
    jobs[k] = null;
    cardsIn(k, cardsOf);
  }
  function cardsIn(k, books = merged[k].books.filter((it) => where[it.e.id])) {
    const b = merged[k], was = b.cards;
    for (const p of was) { bays[k].remove(p.mesh); p.mesh.geometry.dispose(); p.mesh.material.dispose(); materials.delete(p.mesh.material); }
    const lists = new Map();
    for (const it of books) {
      const { geo, page } = cardGeo(it);
      if (!lists.has(page)) lists.set(page, []);
      lists.get(page).push([it, geo]);
    }
    b.cards = [...lists].map(([page, list]) => mergedMesh('card', page.tex, list));
    for (const p of b.cards) bays[k].add(p.mesh);
    for (const it of b.off) for (const p of b.cards) fold(p, it, true);
  }
  // bay k's meshes there now; those made
  function build(k) {
    if (merged[k]) return [];
    const job = jobs[k] || (jobs[k] = building(k));
    while (!job.next().done);
    return [...merged[k].parts, ...merged[k].cards].map((p) => p.mesh);
  }
  // a book at rest has no meshes of its own; its front board its own once seen (dress), if it shows where it stands
  const exposed = (it) => { const n = it.next; return it.flat || !n || (it.lean || 0) !== (n.lean || 0) || n.x - (it.x + it.m.T) > 3 || !!(n.gone || n.desk || n.way || n.pull); };
  const stirs = (it) => !!(it.desk || it.way || it.anim || it === hovered || it.pull || it.want || it.out || it.slide || it.bob || it.shake > 0 || (it.dressRes && exposed(it)));
  function sync() {
    for (const it of items) {
      if (it.type !== 'book') continue;
      const own = !it.gone && stirs(it), b = merged[it.bay];
      if (own && !it.parts) make(it);
      else if (!own && it.parts && b && !it.stand) drop(it);
      if (!b) continue;
      const off = own || !!it.gone;                      // (a boolean: gone unset compared unequal to has(), and every book was copied back every picture)
      if (off === b.off.has(it)) continue;
      if (off) b.off.add(it); else b.off.delete(it);
      const fine = close?.cells.has(it);                 // (its spine drawn finer, below: that one folded away and back, the bay's own away all along)
      for (const p of b.parts) fold(p, it, off || (fine && p.mesh.userData.kind === 'spine'));
      for (const p of b.cards) fold(p, it, off);
      if (fine) for (const p of close.parts) fold(p, it, off);
    }
  }
  for (const it of items) if (it.type === 'book') {
    for (const o of items) if (o.type === 'book' && o.bay === it.bay && o.row === it.row && o.x > it.x && !(it.next && it.next.x <= o.x)) it.next = o;
  }
  grp.updateMatrixWorld = function (force) { if (!dead) sync(); THREE.Object3D.prototype.updateMatrixWorld.call(this, force); };
  // a bay let go: its meshes and its spines' pages (not while one of its books is out)
  function unbuild(k) {
    const b = merged[k];
    if (jobs[k]) jobs[k] = null;
    if (!b || close?.bay === k || b.books.some((it) => it.parts)) return;
    for (const p of [...b.parts, ...b.cards]) {
      bays[k].remove(p.mesh); p.mesh.geometry.dispose(); p.mesh.material.dispose(); materials.delete(p.mesh.material);
      const t = p.mesh.material.uniforms.map.value;
      if (p.mesh.userData.kind === 'spine') { t.dispose(); textures.delete(t); }
    }
    merged[k] = null;
  }

  // ---------------------------------------------------------------- the books looked at closely
  // A bay's spines are drawn as fine as they are seen with the whole case in the picture. A folder brought near (framing) had them
  // enlarged, twice over at the most, their titles soft. So those in the picture then have their spines drawn once more, as fine as
  // they are seen, on pages of their own, and these stand for theirs on the bay's until one looks elsewhere
  let close = null, closing = null;                      // ({ id, bay, parts, cells }; the one being drawn: { id, job })
  function* closer(id) {
    const z = zoneOf(id), k = z?.bay;
    if (!z || !merged[k]) return null;
    const [cx, cz, s] = framing(k), hx = Wv / 2 / s + 60, hz = Hv / 2 / s + 60;
    const books = merged[k].books.filter((it) => { const [x0, x1, f0, f1] = spanOf(it); return x0 < cx + hx && x1 > cx - hx && f0 < cz + hz && f1 > cz - hz; }).sort((a, b) => b.m.H - a.m.H);
    if (!books.length) return null;
    // (no finer than a page 4096 square holds them all with a third of it to spare, the tallest upright on it)
    const area = books.reduce((n, it) => { const [w, h] = spineSize(it, 4); return n + (w / 4 + 5) * (h / 4 + 5); }, 0);
    const fine = Math.min(s * Math.min(2, devicePixelRatio || 1), 4000 / books[0].m.H, Math.sqrt(1.1e7 / area));
    if (fine < S * 1.12) return null;
    const pages = pager(4096, 4096), lists = new Map();
    let done = false;
    try {
      const cells = pages.lay(books.map((it) => spineSize(it, fine)));
      for (let i = 0; i < books.length; i++) {
        const it = books[i], c = cells[i];
        paint(c, spineCanvas(it.e, it.m, fine));
        if (!lists.has(c.page.tex)) lists.set(c.page.tex, []);
        lists.get(c.page.tex).push([it, inCell(bookGeos(it.m).spine, c).applyMatrix4(it.base)]);
        yield;
      }
      for (const pg_ of pages.pages) letGo(pg_.tex);
      done = true;
      return { id, bay: k, parts: [...lists].map(([tex, list]) => mergedMesh('spine', tex, list)), cells: new Map(books.map((it, i) => [it, cells[i]])) };
    } finally { if (!done) for (const pg_ of pages.pages) { pg_.tex.dispose(); textures.delete(pg_.tex); } }
  }
  // (its own spine, of a book pointed at or drawn out, pictured from the one page as from the other)
  function recell(it, a, b) {
    const m = it.parts?.spineM;
    if (!m || m.uniforms.map.value !== a.page.tex) return;
    const mesh = it.parts.g.children.find((o) => o.material === m), uv = mesh.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (b.x + (uv.getX(i) * a.page.W - a.x) / a.w * b.w) / b.page.W, (b.y + (uv.getY(i) * a.page.H - a.y) / a.h * b.h) / b.page.H);
    uv.needsUpdate = true; m.uniforms.map.value = it.parts.spineT = b.page.tex;
  }
  function closeUp(c) {                                   // (c: those drawn finer, or null: the bay's own again)
    const was = close;
    close = c;
    for (const o of [was, c]) if (o) {
      const b = merged[o.bay];
      for (const [it, cell_] of o.cells) {
        const own = b.cells.get(it), now = c?.cells.get(it);
        if (o === was) recell(it, cell_, now || own); else recell(it, own, cell_);
        for (const p of b.parts) if (p.mesh.userData.kind === 'spine') fold(p, it, !!now || b.off.has(it));
        if (now && o === c && b.off.has(it)) for (const p of c.parts) fold(p, it, true);
      }
    }
    if (c) bays[c.bay].add(...c.parts.map((p) => p.mesh));
    if (was) for (const p of was.parts) {
      bays[was.bay].remove(p.mesh); p.mesh.geometry.dispose(); p.mesh.material.dispose(); materials.delete(p.mesh.material);
      const t = p.mesh.material.uniforms.map.value; t.dispose(); textures.delete(t);
    }
    wake?.();
  }
  // (what is looked at now: its spines drawn a few at a time while the camera goes there; let go once it has gone from there)
  function attend() {
    const id = view === 'case' ? focus : null;
    if (closing && closing.id !== id) { closing.job.return(); closing = null; }
    if (!id) { if (close && vt >= 1) closeUp(null); return; }
    if (closing || close?.id === id) return;
    const mine = closing = { id, job: closer(id) };
    const on = () => {
      if (dead || closing !== mine) return;
      const t0 = performance.now(); let r;
      do r = mine.job.next(); while (!r.done && performance.now() - t0 < 4);
      if (!r.done) { idle(on); return; }
      closing = null;
      if (r.value) { kit.prime?.(r.value.parts.map((p) => p.mesh)); closeUp(r.value); } else if (close && vt >= 1) closeUp(null);
    };
    idle(on);
  }

  // ---------------------------------------------------------------- the run of cases, where one looks
  // The cases stand; the camera moved along before them, one at a time before you (shown: where it is
  // now, in cases; goal: the one asked for)
  let goal = clamp(byId.get(kit.focus)?.bay ?? 0, 0, cases.length - 1), shown = goal, vel = 0, dead = false;
  // 'desk': across the desk to the window; 'case': at a case of the run; 'hearth': across to the fire.
  // vt: how far the turn from where one looked before has gone
  let view = 'desk', left = null, vfrom = null, vt = 1, hung = false;   // (left: where one looked before)
  const lifting = () => view === 'glass' || (left === 'glass' && vt < 1);
  const settled = () => shown === goal && vt >= 1;
  const nearly = () => Math.abs(shown - goal) < .04 && vt >= 1;
  function inView(k) {
    if (!multi || view === 'room') return true;
    // (by where the lens is over the run; a hand's breadth more, for what the crown and the lamps stand out)
    const reach = Wv / 2 / scale + W / 2 + SIDE + 160, off = k * pitchMm + W / 2;
    if (vt < 1) return off <= Math.max(alongRun(shown)[0], alongRun(goal)[0], W / 2) + reach;      // (turning: those the look passes)
    return Math.abs(off - (view === 'case' ? alongRun(shown)[0] : W / 2)) < reach;
  }
  // (a box in the picture as one looks from p: not wholly to one side of it, nor behind)
  const _v = new THREE.Vector3();
  function inSight(p, b, more = 0) {
    const s = Math.sin(p.h), c = Math.cos(p.h), sp = Math.sin(p.p || 0), cp = Math.cos(p.p || 0), out_ = [1, 1, 1, 1, 1];
    for (let i = 0; i < 8; i++) {
      _v.set(i & 1 ? b.max.x + more : b.min.x - more, i & 2 ? b.max.y + more : b.min.y - more, i & 4 ? b.max.z + more : b.min.z - more).sub(p.eye);
      const on = _v.x * s + _v.y * c, x = (_v.x * c - _v.y * s) * p.f, y = -(on * sp + _v.z * cp) * p.f, d = on * cp - _v.z * sp;
      if (d > 0) out_[0] = 0;
      if (x > -p.c[0] * d) out_[1] = 0;
      if (x < (Wv - p.c[0]) * d) out_[2] = 0;
      if (y > -p.c[1] * d) out_[3] = 0;
      if (y < (Hv - p.c[1]) * d) out_[4] = 0;
    }
    return !out_.some(Boolean);
  }
  // (a case is there as long as any of it is seen: going from the room to the first, the last was gone at the first step, bare wall in its
  // place. And the clock, where one stands before the middle case, put aside and set back while it is out of the picture)
  const clockBox = chamber.clockAt && new THREE.Box3().setFromPoints(chamber.clockAt.map((q) => mm(...q)));
  function placeBays() {
    const p = camera();
    bays.forEach((g, k) => { g.visible = inView(k) || (multi && inSight(p, bayBox(k), 170 * S)); });
    if (!clockBox) return;
    const near = (g) => p.eye.x < clockBox.max.x + Math.min(g, 90) * S && p.eye.y > clockBox.min.y - g * S && p.eye.y < clockBox.max.y + g * S;
    if (near(60) || (near(480) && !inSight(p, clockBox))) chamber.aside(true);
    else if (!near(480)) chamber.aside(false);
  }
  // the books of the cases about one made (and the desk's); what was made now, to be put on the card
  function stock(k, reach = 0) {
    const made = [];
    for (let j = 0; j < cases.length; j++) if (Math.abs(j - k) <= reach) made.push(...build(j));
    for (const it of items) if (!it.parts && !it.gone && (it.desk || (it.type !== 'book' && Math.abs(it.bay - k) <= reach))) { make(it); place(it); made.push(it.g); }
    return made;
  }
  const idle = (f) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 80 }) : setTimeout(f, 80));   // (the study draws every frame and leaves hardly an idle moment: at 2.5 s a slice, the case beside stood empty)
  let waiting = false;
  function neighboursSoon() {                            // (at rest: those either side made, a few at a
    if (!multi || waiting) return;                       // time between frames; those far off let go,
    waiting = true;                                      // all but the first, seen from the desk)
    idle(() => {
      waiting = false;
      if (dead || !settled()) return;
      const made = [], t0 = performance.now(), near = (k) => cases.length <= 5 || Math.abs(k - goal) <= 1 || !k || (goal === cases.length - 1 && k === goal - 2);
      for (let k = 0; k < cases.length && performance.now() - t0 < 5; k++) {
        if (merged[k] || !near(k)) continue;
        const job = jobs[k] || (jobs[k] = building(k));
        while (performance.now() - t0 < 5 && !job.next().done);
        if (!merged[k]) { neighboursSoon(); return; }
        made.push(...[...merged[k].parts, ...merged[k].cards].map((p) => p.mesh));
      }
      for (const it of items) {
        if (it.parts || it.type === 'book' || !near(it.bay)) continue;
        make(it); place(it); made.push(it.g);
        if (performance.now() - t0 > 5) break;
      }
      // (a page of spines put on the card at a time: all at once they held a frame back)
      if (made.length) { const next = () => { if (dead || !made.length) return neighboursSoon(); kit.prime?.([made.shift()]); idle(next); }; next(); return; }
      if (view === 'desk') chamber.furnish();            // (what stands behind one, ready before one steps back: loaded as the camera flew, it was put on the card in the flight)
      for (let k = 1; k < cases.length; k++) if (Math.abs(k - goal) > 2) unbuild(k);
      for (const it of items) if (it.type !== 'book' && it.parts && Math.abs(it.bay - goal) > 2 && it.bay && !stirs(it)) drop(it);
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
    else if (Math.abs(k - shown) > 2.5) {                 // (a long run of cases: the middle of it passed over)
      shown = k - Math.sign(k - shown); vel = 0; }
    const made = stock(goal, 0).concat(instant ? [] : stock(Math.round(shown), 0));
    if (made.length) kit.prime?.(made);
    placeBays();
    if (instant) neighboursSoon();
    return true;
  }
  // looked elsewhere (instant: at once, as when not looking at it: the camera down on the reader)
  function go(v, instant = false) {
    if (v === view && (vt >= 1 || !instant)) return false;
    if (vt < 1 && !instant && v === left && lifting()) {   // (the field glass put down again on its way up, or the other way about)
      left = view; vfrom = poseFor(view, shown); view = v; vt = 1 - vt;
      return true;
    }
    const from = instant ? null : camera();
    if (hovered && v !== view) { hovered.want = 0; hovered = null; }
    left = view; view = v; vfrom = from; vt = instant ? 1 : 0;
    if (v !== 'case') focus = null;
    if (v === 'room') { chamber.furnish(); const made = cases.flatMap((_, j) => stock(j, 0)); if (made.length) kit.prime?.(made); }
    if (v === 'case') { const made = stock(goal, 0); if (made.length) kit.prime?.(made); }
    if (instant) attend();
    placeBays();
    return true;
  }

  // ---------------------------------------------------------------- the books lying on the desk
  // Beyond the book one reads, right of the middle (the lamp stands left): flat, their spines toward
  // the reader along one line, their heads to the left, each a little askew; in two stacks when there
  // may be many. The same models as stand on the shelves (it.desk: where it lies; its place on the
  // case kept for it)
  const midX = mm(PILE_X, 0, 0).x;
  const boxOf = (size, M) => {
    const box = new THREE.Box3();
    for (let k = 0; k < 8; k++) box.expandByPoint(new THREE.Vector3((k & 1) * size[0], ((k >> 1) & 1) * size[1], (k >> 2) * size[2]).applyMatrix4(M));
    return box;
  };
  // what of the desk the books lying on it cover (desk mm: [x0, y0, x1, y1] each)
  function pileRects() {
    const o = mm(0, 0, 0);
    return items.filter((it) => it.desk && !it.desk.rack && !it.gone).map(({ desk: { box } }) => [(box.min.x - o.x) / S, (box.min.y - o.y) / S, (box.max.x - o.x) / S, (box.max.y - o.y) / S]);
  }
  // ---------------------------------------------------------------- the books standing in the slide
  // Each stands at x along the slide, its foot on the base, spine toward the reader; the last leans on its neighbour only when the
  // slide is too short to close on it (bookslide.js: restLayout, leanOf). Their places are worked out from the slide as it is (its
  // matrix, its length) at each step, so that a move of the slide, or of its length, takes them along.
  // The order of what moves (setRack): a book leaving slides out clear of the others first; then those left close up and the
  // right-hand end follows them; a book coming waits till the gap is open. Every moving thing goes by one ease from a layout where
  // nothing overlaps to another, so nothing can overlap between them (a convex mixture of two clear layouts is clear).
  const rk = { tl: null, res: [] };                      // (the move under way; the books standing in it, left to right)
  const _rt = new THREE.Matrix4(), _rr = new THREE.Matrix4(), _rv = new THREE.Vector3();
  function rackBase(out, x, lean) {
    out.copy(deskThings.get('rack').g.matrix).multiply(_rt.makeTranslation(x, SLIDE.BOOK_Y, SLIDE.TOP));
    return lean ? out.multiply(_rr.makeRotationY(-lean)) : out;     // (the head over toward the neighbour: -x)
  }
  function boxInto(box, size, M) {
    box.makeEmpty();
    for (let k = 0; k < 8; k++) box.expandByPoint(_rv.set((k & 1) * size[0], ((k >> 1) & 1) * size[1], (k >> 2) * size[2]).applyMatrix4(M));
    return box;
  }
  // a book's place in the slide as it is now (its x, and so how far it leans)
  function rackPlace(it, x, lean) {
    const rec = deskThings.get('rack'), d = it.desk || (it.desk = { s: 0, level: 0, cx: 0, rack: true, yaw: rec.yaw, base: new THREE.Matrix4(), box: new THREE.Box3() });
    d.x = x; d.lean = lean; d.rack = true; d.yaw = rec.yaw;
    boxInto(d.box, it.size, rackBase(d.base, x, lean));
    return d;
  }
  // where something left of x still is that is not standing there: a book not yet slid out clear, one on its way to its place
  // and the gap held for one (its right-hand edge): the last book must not tip into it (null: nothing of the kind)
  function rackGhost(x) {
    let edge = null;
    const at = (gx, T) => { if (gx < x && !(edge >= gx + T)) edge = gx + T; };
    for (const o of items) {
      const w = o.way;
      if (!w) continue;
      if (w.ghost) { if (w.t * w.dur < w.clear) at(w.ghost, o.m.T); }
      else if (w.toDesk && o.desk?.rack && !rk.res.includes(o)) at(o.desk.x, o.m.T);
    }
    if (rk.hold) at(rk.hold.x, rk.hold.T);
    return edge;
  }
  // the books standing in it put where they stand (x each, the last leaning as it must; with dt it leans over no faster than
  // that of a book let fall gently, so a gap just opened does not take it at once)
  function rackSync(dt) {
    const res = rk.res;
    rk.leaning = false;
    for (let i = 0; i < res.length; i++) {
      const it = res[i];
      let lean = 0;
      if (i === res.length - 1) {
        const g = rackGhost(it.desk.x), nb = Math.max(i ? res[i - 1].desk.x + res[i - 1].m.T : SLIDE.FACE, g ?? 0);
        lean = leanOf(it.m.H, it.desk.x - nb);
        const max = (it.desk.lean || 0) + .25 * (dt ?? Infinity);
        if (lean > max + 1e-4) { lean = max; rk.leaning = true; }
        if (g !== null) rk.leaning = true;               // (kept watched till that is out of the way)
      }
      rackPlace(it, it.desk.x, lean);
      place(it);
    }
  }
  // who stands in it, of a list ({id, ...}, the latest first): those that fit, in order; those that do not, no room for them
  function rackFit(list) {
    const occ = [], over = [];
    let span = SLIDE.FROM;
    for (const b of list) {
      const it = byId.get(b.id);
      if (it?.type !== 'book') continue;
      if (over.length || span + it.m.T > SLIDE.MAX - SLIDE.FROM) { over.push(b.id); continue; }
      occ.push(it); span += it.m.T + SLIDE.GAP;
    }
    return { occ, over };
  }
  // where each of the desk's books (list: {id, s}, the latest first) lies
  // (on the book slide, if there is one: upright, the latest at its left end, spines toward the reader;
  // those there is no room for are not on it)
  function deskLayout(list) {
    const rack = deskThings.get('rack');
    if (rack) {
      const at = new Map(), { occ } = rackFit(list), lay = restLayout(occ.map((it) => it.m.T), occ.map((it) => it.m.H));
      occ.forEach((it, i) => {
        const base = rackBase(new THREE.Matrix4(), lay.xs[i], i === occ.length - 1 ? lay.lean : 0);
        at.set(it.e.id, { s: 0, level: 0, base, box: boxOf(it.size, base), yaw: rack.yaw, cx: 0, rack: true, x: lay.xs[i] });
      });
      return { at, tops: [0, 0], len: lay.len };
    }
  }
  // seconds into a carry of dur, its ease easeIO's, when it has gone the fraction u of its way
  function when(u, dur) {
    let a = 0, b = 1;
    for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (easeIO(m) < u) a = m; else b = m; }
    return a * dur;
  }
  // a book sent off to, or brought from, its place on the case: the way, the time it comes to the slide's edge (enter: from its start, if
  // it comes; clear: the time it has slid out clear of those it stood among, if it goes)
  function carry(it, from, to, goes, delay = 0) {
    const f = way(it, from, to, !goes, goes), dur = 1.35, rev = f.back || f;   // (way: the arrival; its reverse for a going)
    const t = { at: f, t: -delay / dur, dur, toDesk: !goes };
    if (goes) t.clear = delay + when(Math.max(0, 1 - (rev.enter + 6 / rev.total)), dur);
    else t.enter = when(f.enter, dur);
    return t;
  }
  // the slide's books to be those of list: the rest sent back to their cases, new ones brought; with animate, by the order above.
  // reserve: one the gap is made for, not brought now (put down by the caller, who lays it there after). keep: one the caller moves
  // itself (drawn out of the slide): it stands as it is while it has not slid clear, those about it closing up once it has.
  // Returns when the gap is open (s from now).
  function setRack(list, { animate = false, keep = null, reserve = null } = {}) {
    const rec = deskThings.get('rack'), { occ, over } = rackFit(list);
    for (const id of over) desk.take(id);                // (no room for it)
    // (the one the caller draws out, not clear of the others yet: it stays standing where it is, in the layout)
    const kept = keep && byId.get(keep);
    if (kept?.desk?.rack && !occ.includes(kept) && rk.res.includes(kept) && !kept.gone && !(kept.slide && kept.slide[0] >= kept.m.D + 1)) {
      let at = 0;
      occ.forEach((o, i) => { if (!rk.res.includes(o) || o.desk.x < kept.desk.x) at = i + 1; });
      occ.splice(at, 0, kept);
    }
    const lay = restLayout(occ.map((it) => it.m.T), occ.map((it) => it.m.H));
    // (one drawn out by the caller and open before the reader since: it stands there no more. Its place kept in mind, a volume put away
    // elsewhere was shown standing there, beside the slide's end)
    for (const it of items) if (it.desk?.rack && it.gone && !it.stand && it !== kept && !occ.includes(it) && !rk.res.includes(it)) { it.desk = null; it.slide = null; home(it); place(it); }
    const was = new Set(rk.res), live = (it) => it.desk?.rack && !it.way;
    const going = [...rk.res, ...items.filter((it) => it.desk?.rack && it.way?.toDesk)].filter((it) => !occ.includes(it) && it !== kept);
    const L0 = rec.g.userData.len;
    // (those that go, in the order they leave: from the right)
    going.sort((a, b) => (b.desk.x ?? 0) - (a.desk.x ?? 0));
    let t = 0, wait = 0;
    const rows = [];                                     // (the books that stay: [it, from x, to x])
    occ.forEach((it, i) => { if (was.has(it) && live(it)) rows.push([it, it.desk.x, lay.xs[i]]); });
    const unstandMoved = () => { for (const [it, x0, x1] of rows) if (animate ? Math.abs(x1 - x0) > .01 || it === occ[occ.length - 1] : true) unstand(it); };
    zonesMade = null;
    const r = occ.findIndex((it) => it.e.id === reserve);
    rk.hold = r < 0 ? null : { x: lay.xs[r], T: occ[r].m.T };
    if (!animate) {
      rk.tl = null;
      for (const it of going) {
        unstand(it);
        it.desk = null; it.pull = it.want = it.out = 0; it.slide = null; it.anim = it.way = null;
        home(it); place(it);
      }
      unstandMoved();
      rk.res = [];
      occ.forEach((it, i) => {
        if (it.e.id === reserve) return;
        if (!was.has(it)) { unstand(it); it.anim = it.way = null; it.pull = it.want = it.out = 0; it.slide = null; make(it); dress(it, .62); }
        rackPlace(it, lay.xs[i], 0); it.desk.x = lay.xs[i];
        rk.res.push(it); home(it);
      });
      rk.hold = null;
      rec.g.userData.setLen(lay.len);
      rackSync();
      clearPile(); deskShade();
      return 0;
    }
    // (leaving: out of the slide's footprint first; far enough apart in time that two do not meet on their way to the cases)
    going.forEach((it, i) => {
      const from = worldOf(it), delay = i * .22, x = it.desk?.x ?? null;
      unstand(it);
      it.desk = null; it.pull = it.want = it.out = 0; it.slide = null; it.anim = it.way = null;
      if (it.gone) { home(it); place(it); return; }
      make(it);
      it.way = carry(it, from, inRoom(it), true, delay);
      it.way.ghost = x;
      t = Math.max(t, it.way.clear); home(it); place(it);
    });
    // (one already on its way out, not yet clear)
    for (const it of items) if (it.way && !it.way.toDesk && !it.way.hand && it.way.clear > it.way.t * it.way.dur) t = Math.max(t, it.way.clear - it.way.t * it.way.dur);
    rk.res = rk.res.filter((it) => occ.includes(it));     // (the kept one, clear, no longer stands in it)
    // (the move: the books that stay, and the right-hand end)
    const L1 = lay.len, shift = Math.max(Math.abs(L1 - L0), ...rows.map(([, a, b]) => Math.abs(b - a))), moving = shift > .05;
    const dur = Math.min(.7, .36 + .0012 * shift), lag = .07, ts = t > 0 ? t + .04 : 0;
    let open = ts;                                       // (when the gap is open: the books, and the end, at their places)
    if (moving) {
      const grow = L1 > L0;
      rk.tl = { t: 0, ts, dur, L0, L1, from: rows.map(([it, a]) => [it, a]), to: rows.map(([, , b]) => b), bs: ts + (grow ? lag : 0), es: ts + (grow ? 0 : lag) };
      open = ts + dur + lag;
    } else rk.tl = null;
    unstandMoved();
    // (coming: not before the gap is open)
    occ.forEach((it, i) => {
      if (was.has(it) && live(it)) return;
      if (it.e.id === reserve) return;
      const from = worldOf(it), x = lay.xs[i], lean = i === occ.length - 1 ? lay.lean : 0;
      unstand(it);
      it.pull = it.want = it.out = 0; it.slide = null; it.anim = it.way = null;
      make(it); dress(it, .62);
      rackPlace(it, x, lean);
      if (animate && !it.gone) {
        const arrive = carry(it, from, it.desk.base, false);
        arrive.t = -Math.max(0, open + .4 - arrive.enter) / arrive.dur;     // (and after one leaving has gone its way)
        it.way = arrive;
      }
      home(it); place(it);
    });
    // (the slide's books kept in order as they will stand; a coming one joins them as it arrives)
    rk.res = occ.filter((it) => rk.res.includes(it)).sort((a, b) => a.desk.x - b.desk.x);
    if (!rk.tl) rackSync(0);
    deskShade();
    wake?.();
    return open;
  }
  // a book come to the slide stands in it with the rest
  function rackJoin(it) {
    if (!rk.res.includes(it)) rk.res.push(it);
    rk.res.sort((a, b) => a.desk.x - b.desk.x);
    rackSync(0); deskShade();
  }
  // the slide's move under way carried on by dt
  function rackStep(dt) {
    const tl = rk.tl;
    if (!tl) { if (rk.leaning) { rackSync(dt); if (!rk.leaning) deskShade(); } return !!rk.leaning; }
    tl.t += dt;
    const e = (s) => easeIO(clamp((tl.t - s) / tl.dur, 0, 1)), eb = e(tl.bs), ee = e(tl.es);
    tl.from.forEach(([it, a], i) => { it.desk.x = a + (tl.to[i] - a) * eb; });
    const L = tl.L0 + (tl.L1 - tl.L0) * ee;
    deskThings.get('rack').g.userData.setLen(L);
    const done = tl.t >= Math.max(tl.bs, tl.es) + tl.dur;
    if (done) { rk.tl = null; tl.from.forEach(([it], i) => { it.desk.x = tl.to[i]; }); deskThings.get('rack').g.userData.setLen(tl.L1); }
    rackSync(dt);
    if (done) deskShade();
    return !done || rk.leaning;
  }
  // the desk as list says it: each book where it lies, the others in their places on the case; with
  // animate, those that move slid or carried there (keep: one left as it is; fall: those let down by
  // one taken from under them, once it is out; reserve: for the slide, a gap made for it, not brought)
  function setDesk(list, { animate = false, keep = null, fall = false, reserve = null } = {}) {
    return setRack(list, { animate, keep, reserve });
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
  function way(it, A, B, slotA, slotB, pull = 1, lift = 5) {     // (pull, lift: how far the desk end keeps to the front of the slide, how high, before it turns away)
    if (slotB && !slotA) { const back = way(it, B, A, true, false, pull, lift), f = (u) => back(1 - u); f.back = back; return f; }
    const a = poseOf(it, A), b = poseOf(it, B), H = it.m.H * S;
    const toward = (M, d) => poseOf(it, M.clone().multiply(new THREE.Matrix4().makeTranslation(0, -d, 0)));
    const out = slotA ? toward(A, it.m.D + 18) : a, inn = slotB ? b : toward(B, it.m.D + 8);
    const path = new THREE.CurvePath();
    if (slotA) path.add(new THREE.LineCurve3(a.c, out.c));
    const rise = Math.max(.45 * H, Math.abs(out.c.z - inn.c.z) * .12);
    // (high at both ends: over the candle, the framed photograph and the other things on the desk, and over the slide's ends)
    const nA = slotA ? OUT : NEAR, nB = slotB ? OUT : NEAR;
    path.add(new THREE.CubicBezierCurve3(out.c,
      out.c.clone().addScaledVector(nA, slotA ? .7 * H : .2 * H).add(new THREE.Vector3(0, 0, slotA ? H : rise)),
      inn.c.clone().addScaledVector(nB, (slotB ? .25 : pull) * H).add(new THREE.Vector3(0, 0, rise * .55 * lift)), inn.c));
    path.add(new THREE.LineCurve3(inn.c, b.c));
    const lens = path.getCurveLengths(), total = lens[lens.length - 1];
    const j0 = slotA ? lens[0] / total : 0, j1 = lens[lens.length - 2] / total;
    const f = (u) => {
      const k = clamp(u, 0, 1), w = clamp((k - j0) / (j1 - j0), 0, 1), e = w * w * (3 - 2 * w);
      return matrixOf(it, path.getPointAt(k), a.q.clone().slerp(b.q, e), a.s + (b.s - a.s) * e);
    };
    f.enter = j1; f.total = total;                      // (the fraction of the way where its last straight run in begins; the way's length)
    return f;
  }

  let deskStamp = 0;                                  // (counted up as what is on the desk comes to rest)
  function deskShade() {
    // (not at each frame of a move: the light on the pages was then taken anew at every one of them)
    if (!items.some((it) => it.desk && (it.way || it.anim))) deskStamp++;
  }
  // the order the keys go through them: the desk's first, then case by case, shelf by shelf from the
  // top, left to right (a stack from its top down)
  const rowOf = (it) => (it.desk ? -1 : it.row);
  const bayOf = (it) => (it.desk ? -1 : it.bay);
  const _off = new THREE.Vector3(), _cc = new THREE.Vector3();
  const boxAt = (it) => it.desk?.box || (it.bay ? it.box.clone().translate(_off.set(0, -it.bay * pitch, 0)) : it.box);
  // (how far along its shelf, or across the desk)
  const along = (it) => (it.desk ? boxAt(it).getCenter(_cc).x : it.x + it.wid / 2);
  const order = () => items.filter((it) => !it.gone || !it.desk).sort((a, b) => bayOf(a) - bayOf(b) || rowOf(a) - rowOf(b)
    || (a.desk ? a.desk.s - b.desk.s || b.desk.level - a.desk.level : a.x - b.x || (b.z || 0) - (a.z || 0)));

  // ---------------------------------------------------------------- shade in the case
  // (every case of a run alike: one box and its shelves in a case's mm, repeated along the run, fold; as wide as
  // the widest, the last may be narrower: nothing that is lit stands in what is left over)
  const uniforms = { box: [0, Math.max(...cases.map((c) => c.Wsh)), 0, D - 6], rows: L.rows.map((r) => [r.floor, r.floor + r.h]), inv: caseM.clone().invert() };

  // ---------------------------------------------------------------- where one looks from
  // A lens somewhat wide (F css px), at the eye's height standing at the desk, held level; shifted so
  // that what is looked at stands upright on the window
  const F = lensOf(Wv, Hv);
  const { top: TOP, band: BAND } = caseRoom(Wv, Hv);
  const caseCy = TOP + (Hv - TOP - BAND) * .51;
  const hearthS = Math.min(Wv * .88 / 1720, (Hv - 90) / 1120);
  // (leant over the desk to its notes: high and near, as far back as high, through a long lens, so that
  // sheets laid there are read nearly square on; notesS: the window's px to a mm at their middle)
  const NOTES_Y = 0;
  // (leant over a thing taken up where it stands, held.js: square before it, up times as far over it as back from it, s the window's px to a
  // mm there, the middle of its foot at cy of the window's height)
  let heldAt = { X: 0, Y: 0, Z: 0, yaw: 0, up: 1, s: 3, cy: .6 };
  const heldPose = () => { const { X, Y, Z, yaw, up, s, cy } = heldAt, f = F * 3, B = f / s; return { eye: mm(X + Math.sin(yaw) * B, Y - Math.cos(yaw) * B, Z + up * B), h: -yaw, c: [Wv / 2, Hv * cy - f * up], f }; };
  // -> the eye as the thing has it: mm from its foot, y away from the eye
  function lookAtHeld(rec, q, instant) {
    const next = { X: rec.X, Y: rec.Y, Z: 0, yaw: rec.yaw, ...q };
    if (view === 'held' && !instant && JSON.stringify(next) !== JSON.stringify(heldAt)) { vfrom = camera(); vt = 0; }
    heldAt = next;
    go('held', instant);
    const { f, c } = heldPose(), B = f / heldAt.s;
    return { y: -B, z: heldAt.Z + heldAt.up * B, f, c };
  }
  const holds = [];                                      // (what can be taken up: opened, looked at near, put back)
  let notesS = 2;
  function notesScale(s) {
    if (Math.abs(s - notesS) < .01) return false;
    if (view === 'notes') { vfrom = camera(); vt = 0; }
    notesS = s;
    return true;
  }
  // where a point of the desk (mm) is seen now, in the window's px, homogeneous: [x w, y w, w]
  function seen(X, Y, Z, cam = camera()) {
    const p = mm(X, Y, Z), dx = p.x - cam.eye.x, dy = p.y - cam.eye.y, dz = p.z - cam.eye.z;
    const right = dx * Math.cos(cam.h) - dy * Math.sin(cam.h), ahead = dx * Math.sin(cam.h) + dy * Math.cos(cam.h);
    return [cam.c[0] * ahead + cam.f * right, cam.c[1] * ahead - cam.f * dz, ahead];
  }
  const GLASS = 6;                                       // (times the field glass brings it nearer)
  function poseFor(v, k) {
    if (v === 'notes') {
      const f = F * 3, back = f / notesS;
      return { eye: mm(0, NOTES_Y - back, back), h: 0, c: [Wv / 2, Hv * .56 - f], f };
    }
    if (v === 'held') return heldPose();
    // (gone up to the globe: looked down on, so that Europe lies before one. p: how far below level the look goes)
    if (v === 'globe') {
      const g = chamber.globe, f = F * 1.6, wide = Wv > 900, r = Math.min(Hv * .4, Wv * (wide ? .27 : .42)), down = 38 * Math.PI / 180;
      return { eye: g.eye(g.round * f / r, 38), h: -g.yaw, p: down, c: [Wv * (wide ? .38 : .5), Hv * (wide ? .47 : .38)], f };
    }
    if (v === 'case') {
      const [x, z, sc] = alongRun(clamp(k, 0, cases.length - 1));
      return { eye: mm(CASE_X - F / sc, yLeft - x, z), h: Math.PI / 2, c: [Wv / 2, caseCy], f: F };
    }
    // (stood back against the far wall: the whole of the room, the desk before its window)
    if (v === 'room') return { eye: mm(330, chamber.back + 210, 960), h: -.03, c: [Wv / 2, Hv * .47], f: Math.min(F, Hv * .82) };
    if (v === 'hearth') return { eye: mm(ROOM.left + F / hearthS, (ROOM.map.y0 + ROOM.map.y1) / 2, (ROOM.map.z0 + ROOM.map.z1) / 2), h: -Math.PI / 2, c: [Wv / 2, Hv * .5], f: F };
    // (out on the balcony, sat by its table: looking round after the pointer; toward the window's foot one gets up and leans over the rail)
    if (v === 'balcony') {
      const up = Math.max(0, -gaze.v), down = Math.max(0, gaze.v), lean_ = down * down * (3 - 2 * down), y0 = ROOM.wall + ROOM.deep;
      const h = gaze.h * .58, tilt = up * .55 - lean_ * 1.05;
      return { eye: mm(-120 + 380 * gaze.h * lean_, y0 + 200 + (ROOM.balcony.deep + 30 - 200) * lean_, ROOM.floor + 1200 + 370 * lean_), h, c: [Wv / 2, Hv * .43 + F * tilt], f: F };
    }
    // (the field glass at one's eyes there: six times as large, over the palace and its gardens as the pointer goes)
    if (v === 'glass') {
      // (looked up, further than down: to the moon and the stars)
      const f = F * GLASS, u = Math.max(0, -gaze.v), tilt = -.042 - Math.max(0, gaze.v) * .066 + u * .1 + u * u * u * .2;
      return { eye: mm(-120, ROOM.wall + ROOM.deep + 200, ROOM.floor + 1200), h: gaze.h * .34, c: [Wv / 2, Hv * .5 + f * tilt], f };
    }
    // (the window across the desk; the book lying open on it near the window's foot, clear of the
    // places named along it)
    return { eye: mm(...deskEye(Wv, Hv)), h: 0, c: [Wv / 2, Math.min(Hv * .34, Hv - 58 - F * .505)], f: F };
  }
  // As one sits looking across the desk, the head goes a few centimetres after the pointer, the lens
  // shifted so that the desk and the book on it stay where they are: what lies beyond moves against the
  // window, the view out of it most, as it would (brought about without a jerk, critically damped)
  const head = { x: 0, z: 0, vx: 0, vz: 0, tx: 0, tz: 0 }, HEAD = [55, 34];      // (mm, across and up)
  // (on the balcony the same turns one's look instead: h round, v up (-) and down)
  const gaze = { h: 0, v: 0, vh: 0, vv: 0, th: 0, tv: 0 };
  function lean(nx, ny) {
    const past = (q, a) => Math.sign(q) * Math.max(0, (Math.abs(q) - a) / (1 - a));
    gaze.th = past(clamp(nx, -1, 1), .12); gaze.tv = past(clamp(ny, -1, 1), .14); leanHead(nx, ny);
  }
  function gazeStep(dt) {
    const out_ = view === 'balcony' || view === 'glass', gh = out_ ? gaze.th : 0, gv = out_ ? gaze.tv : 0, w = 2.6;
    if (Math.abs(gh - gaze.h) < 5e-4 && Math.abs(gv - gaze.v) < 5e-4 && Math.abs(gaze.vh) + Math.abs(gaze.vv) < 4e-3) { gaze.h = gh; gaze.v = gv; gaze.vh = gaze.vv = 0; return false; }
    for (let left = dt; left > 0; left -= .008) {
      const q = Math.min(.008, left);
      gaze.vh += (w * w * (gh - gaze.h) - 2 * w * gaze.vh) * q; gaze.h += gaze.vh * q;
      gaze.vv += (w * w * (gv - gaze.v) - 2 * w * gaze.vv) * q; gaze.v += gaze.vv * q;
    }
    return true;
  }
  function leanHead(nx, ny) { head.tx = clamp(nx, -1, 1) * HEAD[0]; head.tz = clamp(-ny, -1, 1) * HEAD[1]; }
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
    if (lifting()) return vt < .5 ? vfrom : to;           // (changed in the dark, the cups at the eyes)
    const e = easeIO(vt), mix = (a, b) => a + (b - a) * e;
    const eye = vfrom.eye.clone().lerp(to.eye, e), h = mix(vfrom.h, to.h), f = Math.exp(mix(Math.log(vfrom.f), Math.log(to.f)));
    let c = [mix(vfrom.c[0], to.c[0]), mix(vfrom.c[1], to.c[1])];
    const p = mix(vfrom.p || 0, to.p || 0);
    // (to a thing taken up and back, through a lens three times as long: the lens's middle and its length each mixed for itself, the look swept
    // down over the bare desk and lost what it went to; its place is taken from where it was on the window to where it will be)
    if (view === 'held' || left === 'held' || view === 'globe' || left === 'globe') {
      const P = view === 'globe' || left === 'globe' ? mm(...chamber.globe.middle) : mm(heldAt.X, heldAt.Y, heldAt.Z), at = (q) => {
        const dx = P.x - q.eye.x, dy = P.y - q.eye.y, ahead = dx * Math.sin(q.h) + dy * Math.cos(q.h);
        const up = P.z - q.eye.z, sp = Math.sin(q.p || 0), cp = Math.cos(q.p || 0), deep = ahead * cp - up * sp;
        return [(dx * Math.cos(q.h) - dy * Math.sin(q.h)) / deep, -(ahead * sp + up * cp) / deep];
      };
      const a = at(vfrom), b = at(to), n = at({ eye, h, p });
      c = [0, 1].map((i) => mix(vfrom.c[i] + vfrom.f * a[i], to.c[i] + to.f * b[i]) - f * n[i]);
    }
    return { eye, h, p, c, f };
  }
  // the crystals: on the desk beyond the lamp, and on the sill (crystal.js)
  const crystals = makeCrystals({ mat: dmat, T, canvas, grain, gold, once, own: (m) => { materials.add(m); return m; }, LU, S, tableZ, Wv, Hv });
  deskG.add(crystals.grp);
  // the writing things on the wood beside the velvet (book.js: the velvet let into the desk)
  const deskThings = new Map();
  let deskCandle = null;
  {
    const made = deskProps({ mat: dmat, T, canvas, grain, gold, rng, once, LU, own: (m) => { materials.add(m); return m; } });
    // (their shadows cast from the broad window behind, or the lamp where it stands)
    const bulb = window.Lamp?.worldVals().lampS;
    const lay = (id, thing, X, Y, yaw, radius = 60, tip = '') => {
      const rec = { id, g: null, X, Y, yaw, radius, tip, defX: X, defY: Y };
      const apply = () => {
        const p = mm(rec.X, rec.Y, 0), g = rec.g;
        g.matrixAutoUpdate = false;
        g.matrix.makeTranslation(p.x, p.y, p.z).multiply(new THREE.Matrix4().makeRotationZ(rec.yaw)).multiply(new THREE.Matrix4().makeScale(S, S, S));
        g.matrixWorldNeedsUpdate = true;
        rec.relight?.();
      };
      // (made, or made again in place of what it was; the book slide is made once, its shadow worked out from the light as it stands)
      rec.remake = (make) => {
        if (rec.g) { deskG.remove(rec.g); rec.g.traverse((o) => o.geometry?.dispose()); }
        const g = rec.g = make();
        rec.relight = null;
        apply();
        const light = () => { const back = g.matrix.clone().invert(); return [DESK_LIGHT().transformDirection(back), bulb && new THREE.Vector3(bulb[0], -bulb[1], bulb[2]).applyMatrix4(back)]; };
        if (g.userData.ownShadow) { rec.relight = () => g.userData.setLight(...light()); rec.relight(); }
        else made.shadows(g, ...light());
        deskG.add(g);
      };
      rec.setPos = (nx, ny) => { rec.X = nx; rec.Y = ny; apply(); if (id === 'rack') setDesk(desk.list()); };   // (its books with it)
      rec.remake(thing);
      if (id) deskThings.set(id, rec);
      return rec;
    };
    // Useful & cherished desk objects (§7.1, §7.5, §7.6, §7.7, §7.8, §7.11 right-handed defaults):
    // lamp front-left, lens right-hand side, notes right of book, candle & crystal & conure specimen on
    // the back/sides (all draggable with non-overlapping bounds!). The watch is not one of these: it has
    // its place beside the open book as the reader has it too (deskwatch.js, put into the scene there)
    lay('lens', made.lens, 365, -135, -.65, 58, '放大镜（点击拿起 · 按住拖动可挪动）');
    // (the candlestick past the books' right-hand stack, whatever their size; its foot 40 mm)
    deskCandle = lay('candle', made.candle, 505, 345, -.32, 66, '黄铜桌烛（按住拖动可挪动）');
    deskCandle.foot = 40;
    const noteRec = lay('notes', () => make3DNoteStack({ mat: dmat, T, canvas, once }), 600, 130, -.1, 82, '笔记信笺（点击在桌面上摊开 · 按住拖动）');
    { const sl = makeBookSlide({ mat: dmat, T, canvas, grain, gold, rng, once, own: (m) => { materials.add(m); return m; }, LU }); lay('rack', () => {
      const g = sl.make(SLIDE.MIN);
      // (its two ends, turned brass, panels and rosettes, some thirty pieces each, and each end all one thing)
      for (const pivot of g.children) if (pivot.isGroup && pivot.children[0]?.isGroup) fuseWhole(pivot.children[0]);
      return g;
    }, -110, 345, 0, 150, '书立：近来读过的书（按住拖动可挪动）'); }
    lay('parrot', () => makeParrot({ mat: dmat, T, canvas, grain, gold, rng, once, LU }), -685, 295, -0.58, 62, '绿颊锥尾鹦鹉标本（小太阳 · 肉桂色型）Pyrrhura molinae · 按住拖动');
    // what is taken up and looked at near
    { const kitOf = (id) => ({ THREE, mat: dmat, T, canvas, gold, grain, once, own: (m) => { materials.add(m); return m; }, LU, pbrCanvas, oldBrass, S, tableZ, mm,
      host: kit.host, rec: () => deskThings.get(id), view: () => view, go: (v) => go(v), look: (q, instant) => lookAtHeld(deskThings.get(id), q, instant) });
      const box = makeCardBox(kitOf('cards')), diary = makeDiary(kitOf('diary')); box.id = 'cards'; diary.id = 'diary'; const glasses = makeHourglass(kitOf('glasses')); glasses.id = 'glasses'; holds.push(box, diary, glasses);
      const excerpts = makeCommonplace(kitOf('commonplace')); excerpts.id = 'commonplace'; holds.push(excerpts);
      holds.push(makeAtlas(kitOf('globe'), chamber.globe));
      // (the brass seal stood on its face, the stick of wax by it, seal3d.js: pressed, one goes back to the page and seals it)
      const wax = makeSealSet({ ...kitOf('seal'), redraw: () => { kit.host.wake(); kit.wake?.(); } });
      holds.push({ id: 'seal', g: wax.g, need: wax.need, wanted: () => false, step: () => false, close() {}, dispose() {}, state: () => null, restore() {},
        tip: () => '火漆印（读完一本书，按 E 盖在翻开的这一页）', open: () => window.Sealed?.fromDesk(kit.host.leave) });
      lay('seal', () => wax.g, 445, 215, 0, 46, '火漆印（读完一本书，按 E 盖在翻开的这一页）'); { const r = deskThings.get('seal'); r.foot = 40; r.stands = wax.stands(); }       // (the brass stands tall: pressed where it is seen)
      lay('diary', () => diary.g, -445, -40, .21, 86, '阅读日记（点一下翻开 · 按住拖动可挪动）'); deskThings.get('diary').foot = 80;
      lay('cards', () => box.g, -640, -25, .16, 108, '生词卡片匣（点一下打开 · 按住拖动可挪动）'); deskThings.get('cards').foot = 96;
      { const r = lay('glasses', () => glasses.g, 258, 345, -.14, 100, '沙漏（点一下翻过来 · 按住拖动可挪动）'); r.foot = 62; r.stands = glasses.stands(); }
      // (lying across, its back to the reader: upright it reached into the note sheets or off the window's foot)
      lay('commonplace', () => excerpts.g, 532, -46, 1.45, 100, '摘抄本（点一下翻开 · 按住拖动可挪动）'); deskThings.get('commonplace').foot = 112;
      if (holdsMade) for (const it of holds) it.need(); }   // (a desk made again has them at once)
    holdListen({ ...kit.host, things: () => holds });
    for (const s of crystals.stands) crystals.bind(s.at, lay(null, () => s.g, s.X, s.Y, 0, 40));
    deskThings.get('notes').refresh = () => noteRec.g.userData.refreshNotes?.();
    // Restore any user-saved custom desk object positions safely inside desk bounds
    applySavedDeskLayout(deskThings, ROOM.desk);
  }
  // (the stars, put where the reader's window has room for them: deskplan.js)
  const starsNow = () => crystals.where().map((c, i) => ({ id: `crystal${i}`, X: c.X, Y: c.Y, radius: c.R * .8 }));
  // (extra: what else lies on the desk and is not to be covered: [{ X, Y, radius }], the watch)
  function moveDeskThing(id, wantX, wantY, extra = []) {
    const rec = deskThings.get(id);
    if (!rec) return false;
    const [rx, ry] = resolveDeskPos(id, wantX, wantY, rec.radius, [...deskThings.values(), ...starsNow(), ...extra], ROOM.desk);
    rec.setPos(...clearOf(rx, ry, footOf(rec), pileRects(), ROOM.desk));
    return true;
  }
  const footOf = (rec) => rec.foot || rec.radius * .7;
  // nothing left standing in a book: those under where one now lies (or set there before the books
  // came to it) stood beside it
  function clearPile() {
    const rects = pileRects();
    for (const rec of deskThings.values()) {
      const [x, y] = clearOf(rec.X, rec.Y, footOf(rec), rects, ROOM.desk);
      if (x !== rec.X || y !== rec.Y) rec.setPos(x, y);
    }
  }
  function saveDeskThings() { persistDeskLayout(deskThings); }
  function resetDeskThings() { resetDeskLayout(deskThings); }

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
      else if (it.flat) _m.multiply(_p.makeTranslation(0, -22 * u, 0));         // (a book laid flat only slid out)
      else if (it.type === 'book') _m.multiply(_p.makeTranslation(0, -22 * u, 0)).multiply(_p.makeRotationX(.1 * u));
      else _m.multiply(_p.makeTranslation(0, -34 * u, .6 * u));
    }
    it.g.matrix.copy(_m); it.g.matrixWorldNeedsUpdate = true;
    light(it); tint(it);
  }
  // lit as it stands: on its case, by the cases' light; on the desk, the desk's; carried between,
  // turned from the one to the other
  function light(it) {
    if (!it.lit) return;
    let k = it.desk ? 0 : 1;
    if (it.way?.hand) k = it.way.k;
    else if (it.way) { const e = easeIO(clamp(it.way.t, 0, 1)); k = it.way.toDesk ? 1 - e : e; }
    if (it.k === k) return;
    it.k = k;
    _L.copy(Ld).lerp(Ls, k).normalize();
    for (const m of it.lit) m.uniforms.L.value.copy(_L);
  }
  // (its front board its own, shown when it is drawn out or lies on the desk: made when first wanted)
  function dress(it, res = .4) {
    if (it.type !== 'book') return;
    it.dressRes = Math.max(it.dressRes || 0, res);
    make(it);
    if ((it.dressed || 0) >= res) return;
    it.dressed = res;
    const k = readerPx(it.m), c = cover(it.m.w * k, it.m.h * k, it.e.title, res * S / k);
    owner = it.own;
    try { it.parts.coverM.uniforms.map.value = T(c); } finally { owner = null; }
  }
  // Places on the case to go close to (the study's buttons along its foot): each folder's books
  // (box: [left, right, foot, head], the case's mm)
  const spanOf = (it) => {
    const f = cases[it.bay].rows[it.row].floor;
    return [it.x, it.x + it.wid, f, f + (it.z || 0) + it.hgt];
  };
  const joined = (a, b) => (a ? [Math.min(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[3], b[3])] : b);
  function focusZones() {
    if (zonesMade) return zonesMade;
    const zones = new Map();
    for (const it of items) {
      if (it.desk) continue;
      const id = `group:${it.bay}:${it.e.group}`;
      let z = zones.get(id);
      if (!z) zones.set(id, z = { id, catKey: it.e.catKey, name: it.e.said, color: it.e.catColor, bay: it.bay, count: 0, box: null });
      z.count++;
      z.box = joined(z.box, spanOf(it));
    }
    return (zonesMade = [...zones.values()]);
  }
  // a folder's shelves ('group:…'), or what stands in one bay ('col:case:bay', its plate)
  function zoneOf(id) {
    if (!id || id === 'wall') return null;
    if (!id.startsWith('col:')) return focusZones().find((z) => z.id === id) || null;
    const [bay, col] = id.slice(4).split(':').map(Number);
    let box = null;
    for (const it of items) if (!it.desk && it.bay === bay && colIn(cases[bay].cols, it.x) === col) box = joined(box, spanOf(it));
    return box && { id, bay, box };
  }
  // how a case is looked at: [middle across (its mm), middle up, the lens's px a mm]. The whole of it,
  // or close to a folder's shelves, as asked
  let focus = null;                                       // null (the whole wall) or a zone's id
  function framing(k) {
    const Wk = cases[k]?.Wsh ?? W, room = Hv - TOP - BAND, half0 = Wv / 2 / scale;
    // (the last case kept to the right of the picture, the room's corner at its edge)
    const wall = [k > 0 && k === cases.length - 1 ? Math.min(Wk / 2, Wk + SIDE + CORNER + 60 - half0) : Wk / 2, (PLINTH + Ht) / 2, scale];
    const found = focus && cases[k] ? zoneOf(focus) : null, zone = found?.bay === k ? found : null;
    if (!zone) return wall;
    const box = zone.box;
    const wmm = Math.max(box[1] - box[0] + 90, 360), hmm = Math.max(box[3] - box[2] + 100, 340);
    // (not nearer than the room allows: the eye stays this side of the wall across)
    const s = clamp(Math.min(Wv * .9 / wmm, room / hmm), Math.max(scale, F / (CASE_X - ROOM.left - 120)), 2.6);
    // (kept within the case, so that the wall beside it is not looked at instead)
    const half = Wv / 2 / s, cx = half * 2 >= Wk + 2 * SIDE ? Wk / 2 : clamp((box[0] + box[1]) / 2, half - SIDE - 60, Wk + SIDE + 60 - half);
    return [cx, (box[2] + box[3]) / 2, s];
  }
  // where the lens is over the run at k, which may be on its way between two cases: [along it from the first case's left end, up, px a mm]
  // (each case's own place, and between them drawn from one to the other: taken from the nearer alone, the look
  // leapt a case's width as it passed the half way, and the room's end wall came at one and went back)
  function alongRun(k) {
    const a = Math.floor(k), b = Math.min(cases.length - 1, a + 1), t = k - a, A = framing(a);
    if (t < 1e-6 || a === b) return [a * pitchMm + A[0], A[1], A[2]];
    const B = framing(b), m = (x, y) => x + (y - x) * t;
    return [m(a * pitchMm + A[0], b * pitchMm + B[0]), m(A[1], B[1]), Math.exp(m(Math.log(A[2]), Math.log(B[2])))];
  }
  // looked at closer or further off: the camera taken there (id: a zone's; 'wall' or null: all of it)
  function focusOn(id) {
    if (id === 'wall') id = null;
    if (focus === id) return false;
    const from = view === 'case' ? camera() : null;
    const zone = zoneOf(id);
    focus = id;
    if (zone && zone.bay !== goal) slideTo(zone.bay);
    if (view !== 'case') go('case');
    else if (from) { vfrom = from; vt = 0; }
    attend();
    return true;
  }

  let hovered = null, last = 0, ajar = 0;
  function hover(it) {
    if (hovered === it) return;
    if (hovered) hovered.want = 0;
    hovered = it;
    if (it && !it.gone) { it.want = 1; dress(it); }
  }
  // moves what is moving toward where it is wanted; true while anything still is
  function step(now) {
    // Cap per-frame step so a brief render hitch carries camera turns smoothly instead of leaping across the room
    const dt = Math.min(.028, Math.max(0, (now - (last || now - 16)) / 1000)); last = now;
    let busy = false, deskMoved = false;
    if (vt < 1) {                                         // (turning to look elsewhere)
      vt = Math.min(1, vt + dt / (lifting() ? 1.55 : 1.18));
      if (vt >= 1) { vfrom = left = null; attend(); neighboursSoon(); if (view === 'globe') holds.find((it) => it.id === 'globe')?.settled(); } else busy = true;
      placeBays();
    }
    // (what else furnishes the room: from the desk none of it is seen, so there once the desk is reached, or on the way to anywhere else)
    if (!hung && (view !== 'desk' || vt >= 1)) { hung = true; chamber.hang?.(true); }
    if (multi && shown !== goal) {
      // (moved along the cases: under way and brought up again without a jerk, critically damped)
      const w = 10.5;
      vel += (w * w * (goal - shown) - 2 * w * vel) * dt; shown += vel * dt;
      if (Math.abs(goal - shown) < 5e-4 && Math.abs(vel) < 6e-3) { shown = goal; vel = 0; neighboursSoon(); }
      else busy = true;
      placeBays();
    }
    if (headStep(dt)) busy = true;
    if (gazeStep(dt)) busy = true;
    // (the window's leaves thrown open as one goes to it, drawn to again behind one)
    const open_ = view === 'balcony' || view === 'glass' ? 1 : vt < .45 ? ajar : 0;
    if (open_ !== ajar) { ajar = open_ > ajar ? Math.min(1, ajar + dt / .8) : Math.max(0, ajar - dt / .7); chamber.doors?.(easeIO(ajar)); busy = true; }
    lens();
    if (crystals.step(dt)) busy = true;
    if (rackStep(dt)) busy = true;
    for (const it of holds) if (it.step(dt)) busy = true;
    for (const it of items) {
      let moved = false;
      if (it.way) { it.way.t += dt / it.way.dur; moved = deskMoved = true; if (it.way.t >= 1) { it.way = null; home(it); if (it.desk?.rack) rackJoin(it); } busy = busy || !!it.way; }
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
  // the field glass on the balcony: how far it has been taken up (0 on its table, .5 at the eyes, 1 looked through)
  const lifted = () => (view === 'glass' ? vt : left === 'glass' ? 1 - vt : 0);
  let lensAt = '';
  function lens(away = false) {                        // (away: the study left, its picture let go of)
    const near = !away && (view === 'balcony' || view === 'glass'), g = lifted(), key = `${near}|${g}`;
    if (key !== lensAt) { lensAt = key; chamber.lens?.(near, g); }
  }
  // ---------------------------------------------------------------- what is pointed at
  const lensHit = (origin, dir) => { const b = chamber.fieldGlass?.box; return view === 'balcony' && !!b && !b.isEmpty() && _ray.set(origin, dir).intersectBox(b, _hit) !== null; };
  const _ray = new THREE.Ray(), _hit = new THREE.Vector3(), _box = new THREE.Box3();
  // the book whose box a line of sight meets first (not one being carried; on the cases, those of
  // the one before you)
  function pick(origin, dir) {
    _ray.set(origin, dir);
    let best = null, bd = Infinity;
    for (const it of items) {
      if (it.way || view === 'room' || (!it.desk && !(view === 'case' && settled() && it.bay === goal)) || !_ray.intersectBox(boxAt(it), _hit)) continue;
      const d = _hit.distanceTo(origin);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }
  // clickable brass category header plaque hit test (in active bay)
  function pickPlaque(origin, dir) {
    if (view !== 'case' || !settled()) return null;
    _ray.set(origin, dir);
    const c = cases[goal];
    if (!c?.plaques?.length) return null;
    for (const pl of c.plaques) {
      const hw = pl.wmm / 2 + 8, hh = pl.hmm / 2 + 6;
      const b = _box.set(_off.set(pl.cx - hw, -18, pl.zc - hh), _cc.set(pl.cx + hw, 4, pl.zc + hh))
        .applyMatrix4(caseM).translate(_off.set(0, -goal * pitch, 0));
      if (_ray.intersectsBox(b)) return pl;
    }
    return null;
  }
  const bayBox = (k) => _box.set(_off.set(-SIDE - 24, -24, ROOM.floor), _cc.set(cases[k].Wsh + SIDE + 24, D, Ht + PED)).applyMatrix4(caseM).translate(_off.set(0, -k * pitch, 0));
  // another case of the run pointed at (one showing at a side): which
  function pickBay(origin, dir) {
    if (!multi || view !== 'case' || !settled()) return null;
    _ray.set(origin, dir);
    for (const k of [goal - 1, goal + 1]) if (k >= 0 && k < cases.length && _ray.intersectsBox(bayBox(k))) return k;
    return null;
  }
  // what of the room is pointed at: a case (which), the window, the chimney piece
  const _own = new THREE.Ray(), _inv = new THREE.Matrix4(), _tall = new THREE.Box3();
  const standsAt = (rec) => { _own.copy(_ray.ray || _ray).applyMatrix4(_inv.copy(rec.g.matrix).invert()); return _own.intersectsBox(_tall.set(...rec.stands)); };
  function whereAt(origin, dir) {
    const crystal = view === 'desk' ? crystals.hit(origin, dir) : null;
    if (crystal !== null) return { at: 'crystal', i: crystal };
    _ray.set(origin, dir);
    // (what stands tall on the desk is pressed where it is seen, not only at its foot)
    if (view === 'desk') for (const rec of deskThings.values()) if (rec.stands && standsAt(rec)) return { at: 'deskThing', id: rec.id, rec };
    let desk_ = Infinity;                                 // (the desk's top in the way)
    if (dir.z < -1e-6) {
      const t = (tableZ - origin.z) / dir.z, p = origin.clone().addScaledVector(dir, t), D_ = ROOM.desk;
      const X = (p.x - Wv / 2) / S, Y = (p.y + Hv / 2) / S;
      if (t > 0 && X > D_.x0 && X < D_.x1 && Y > D_.y0 && Y < D_.y1) {
        desk_ = t;
        if (view === 'desk') {
          for (const rec of deskThings.values()) {
            if (Math.hypot(X - rec.X, Y - rec.Y) <= rec.radius) return { at: 'deskThing', id: rec.id, rec };
          }
        }
      }
    }
    // (the gramophone in the corner, where neither the desk nor Otto's picture on it is before it)
    const gram = view === 'desk' ? chamber.gramophone.hit(_ray) : Infinity;
    if (view === 'desk' && chamber.globe.hit(_ray) < desk_) return { at: 'globe' };
    let best = null, bd = Math.min(desk_, gram);
    cases.forEach((c, k) => { if (inView(k) && _ray.intersectBox(bayBox(k), _hit)) { const d = _hit.distanceTo(origin); if (d < bd) { bd = d; best = k; } } });
    if (best !== null) return { at: 'case', bay: best };
    if (gram < desk_) return { at: 'gramophone' };
    const w = chamber.hit(origin, dir);
    return w && desk_ === Infinity ? { at: w } : null;
  }
  const stackOf = (it) => items.filter((o) => o.stack === it.stack && o.bay === it.bay && o.row === it.row);
  // how high it reaches: a stack's top, of the sheets or of the desk's books
  const topOf = (it) => (it.desk ? Math.max(...items.filter((o) => o.desk && o.desk.s === it.desk.s).map((o) => o.desk.box.max.z))
    : it.stack !== undefined ? Math.max(...stackOf(it).map((o) => o.box.max.z)) : it.box.max.z);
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
    if (it.stack !== undefined || it.desk) {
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
    for (const it of holds) it.dispose();
    for (const it of items) unstand(it);
    grp.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    for (const m of materials) m.dispose();
    for (const t of textures) if (!t.keep) t.dispose();
  }
  setDesk(desk.list());
  // The opening shows the desk's corner, the book stand and the book in hand, not the cases: only the desk's books are made
  // here (reach -1: no bay). The cases' books are made between frames once the reader is at rest (fillStep, sched.js), or all
  // at once the moment a case is to be seen before that (fill: showCase, and book.js before the camera moves)
  stock(goal, -1);
  // (the board of the book in hand painted now, its cloth's colour kept by binding.js: left to the bays, it was first painted
  // as that book was brought, a long frame in the camera's rise)
  const inHand = byId.get(kit.focus);
  if (inHand?.type === 'book') sideTex(inHand.e.title);
  let unfilled = true;
  const filled = () => { unfilled = false; crystals.retake?.(); };   // (the stars' picture of the room was of empty shelves)
  // (desk: gone up from the page to the desk, only the first case, all that is seen from there; the rest as soon as the camera is up, or at once where one goes to them)
  const makeHolds = () => { holdsMade = true; const made = holds.filter((it) => it.need()).map((it) => it.g); if (made.length) kit.prime?.(made); };   // (what is taken up on the desk is made as the study is first gone into)
  function fill(desk = false) {
    if (dead) return;
    makeHolds();
    if (!unfilled) return;
    const made = desk && multi ? stock(0, 0) : stock(goal, 1).concat(goal > 1 ? stock(0, 0) : []);
    if (made.length) kit.prime?.(made);
    filled();
    setTimeout(() => { if (!dead) neighboursSoon(); }, 2400);   // (the cases further on, once the camera has risen: seen beside the next one gone to)
  }
  // all of it, every case and what stands about the room: seen from the door as one comes in (a case at a time, the page not held longer)
  async function fillAll() {
    if (!dead) makeHolds();
    for (let k = 0; k < cases.length && !dead; k++) {
      const made = stock(k, 0); if (made.length) kit.prime?.(made);
      await new Promise((r) => setTimeout(r));
    }
    if (dead) return;
    filled(); await chamber.furnish();
  }
  const primes = [];                                     // (made in the background, still to be put on the card)
  function fillStep() {
    if (dead || (!unfilled && !primes.length)) return;
    const t0 = performance.now();
    // (one piece of work at least, another only while little of the slice is gone: a book's is 2-5 ms)
    if (primes.length) kit.prime?.([primes.shift()]);    // (a page of spines a slice: its upload is the long part)
    else do {
      const k = [goal, goal - 1, goal + 1, 0, ...(goal === cases.length - 1 ? [goal - 2] : []), ...(cases.length <= 5 ? cases.keys() : [])].find((j) => j >= 0 && j < cases.length && !merged[j]);
      if (k !== undefined) {
        const job = jobs[k] || (jobs[k] = building(k));
        if (job.next().done) primes.push(...[...merged[k].parts, ...merged[k].cards].map((p) => p.mesh));
        continue;
      }
      const it = items.find((x) => x.type !== 'book' && !x.parts && !x.gone && (!x.bay || Math.abs(x.bay - goal) <= 1));
      if (!it) { filled(); break; }
      make(it); place(it); primes.push(it.g);
    } while (performance.now() - t0 < 3);
    fillSoon();
  }
  const fillSoon = () => window.Sched?.later(fillStep, { key: 'shelf:fill', prio: 8 });
  fillSoon();
  placeBays();
  const api = {
    reseal, holds, nearly, grp, items, byId, byKey, uniforms, scale, pick, pickBay, pickPlaque, whereAt, hover, step, neighbour, topOf, anchor, dispose, boxAt,
    focusZones, focusOn, focused: () => focus,
    get hovered() { return hovered; },
    // where one looks, and looking elsewhere ('desk', 'case', 'hearth'); the head gone after the
    // pointer (nx, ny: -1..1 from the window's middle)
    camera, deskPose: () => poseFor('desk', shown), view: () => view, go, lean, head: () => ({ ...head }), notesScale, seen, NOTES_Y,
    setHead: (x, z) => { head.x = head.tx = x; head.z = head.tz = z; head.vx = head.vz = 0; },   // (for tests)
    // (a case's front faces: the way out of it; its books' light)
    out: OUT, light: () => Ls.clone(),
    // the hour out of the window (daytime.js's phase), the time (s)
    hours(p, t) {
      chamber.update(p, t); crystals.light(p, t);
      if (deskCandle?.g.userData.flame) {
        const dusk = clamp((.68 - p) / .32, 0, 1), f = flicker(t, 2), k = dusk * f.light;
        deskCandle.g.userData.flame.burn(dusk, f);
        if (deskCandle.g.userData.waxGlowMat) deskCandle.g.userData.waxGlowMat.uniforms.k.value = k;
        LU.candlePos.value.set(deskCandle.X, deskCandle.Y, deskCandle.g.userData.flameZ || 152, k * .89);
        for (const sg of shelfLampGlows) sg.uniforms.k.value = dusk;
      }
    },
    lens, lifted, lensHit,
    crystals, deskThings, moveDeskThing, saveDeskThings, resetDeskThings, chamber, mm, deskG, S, tableZ, pileRects,
    // the cases of the run: how many, which is before you (or on its way there), moved along
    bays: cases.length, layout, bay: () => goal, settled, slideTo, roll: (d) => slideTo(goal + d),
    fold: () => [multi ? pitchMm : 0, 0],                  // (their shade repeated along the run)
    // what is on each (their folders), for their names
    bayName: (k) => [...new Set(cases[k].rows.flatMap((r) => r.items.map((it) => it.e.catSaid)))].join(' · '),
    lead: () => items.find((it) => it.bay === goal && !it.desk)?.e.key,
    worldOf, inRoom,
    // the cases and the room shown, or only the desk (the camera down over it: nothing of them in sight)
    // (priming: shown only for their shaders and pictures to be made ready, nothing seen: the books are not waited for)
    fillAll, showCase(on, priming = false) { if (on && !priming) fill(); caseG.visible = on; chamber.grp.visible = on; },
    fill, filled: () => !unfilled && !primes.length,   // (filled: for tests)
    deskLayout, setDesk, slide, standIn, deskStamp: () => deskStamp, unstand(it) { unstand(it); deskShade(); }, unstandAll() { items.forEach(unstand); deskShade(); },
    midX, way, poseOf, matrixOf,
    // every book's own meshes made (tools/bake/export.mjs takes their colours; a picture drawn lets them go again)
    full() { for (const it of items) make(it, true); },
    // (for tests: what of a book is drawn, [in its bay's merged meshes, by meshes of its own])
    drawn(it) {
      const b = merged[it.bay];
      const inBay = !!b && b.parts.some((p) => (p.at.get(it) || []).some(([at, n]) => { const a_ = p.mesh.geometry.index.array; for (let i = at; i < at + n; i++) if (a_[i] !== a_[at]) return true; return false; }));
      return [+inBay, +(!!it.parts && it.g.visible && !!it.g.parent)];
    },
    // a book brought into view: its case before you (the desk's: looking across the desk); true if
    // the look moves
    show(it, instant = false) {
      if (it.desk || it.way?.toDesk) return go('desk', instant);
      const z = view === 'case' ? zoneOf(focus) : null;
      if (z) {
        const [x0, x1, f0, f1] = spanOf(it);
        if (it.bay !== z.bay || x0 < z.box[0] - 1 || x1 > z.box[1] + 1 || f0 < z.box[2] - 1 || f1 > z.box[3] + 1) return focusOn(`group:${it.bay}:${it.e.group}`);
      }
      const a = slideTo(it.bay, instant || view !== 'case');
      return go('case', instant) || a;
    },
    // a book taken away from its place (on the desk, in the hand), or back in it
    hide(id, on = true) {
      const it = byId.get(id);
      if (it) { unstand(it); if (it.way?.hand) { it.way = null; home(it); } it.gone = on; it.g.visible = !on; it.pull = it.want = it.out = 0; it.slide = null; place(it); if (hovered === it) hovered = null; deskShade(); }
      return it;
    },
    // a book being taken: no longer the pointer's; drawn out of its place by out mm
    release(it) { dress(it); if (hovered === it) hovered = null; it.want = it.pull; },
    // (one to be held before the eye: its front board as fine as the reader's own model of it has it)
    fine(it) { dress(it, Math.min(2, devicePixelRatio || 1) * readerPx(it.m) / S); },
    drawOut(it, pull, out) { make(it); it.pull = it.want = pull; it.out = out; place(it); },
    bob(it, h) { it.bob = h; place(it); },                  // (held in the air, mm)
    // carried by the caller's hand, not by the shelf's clock: laid at M (a pose in the desk's frame, as matrixOf makes one) with k of
    // the case's light on it (1) against the desk's (0); the hand opened again by unhold or by hide
    hold(it, M, k = 0) {
      make(it);
      if (!it.way?.hand) {
        it.slide = null; it.out = it.bob = it.pull = it.want = 0; it.anim = null; it.shake = 0;
        it.way = { hand: true, M: null, at() { return this.M; }, t: 0, dur: Infinity, toDesk: false, k };
        home(it);
      }
      it.way.M = M; it.way.k = k;
      place(it);
    },
    unhold(it) { if (it.way?.hand) { it.way = null; home(it); place(it); deskShade(); } },
    // (nothing to read in it yet: it moves a little and stays)
    nudge(it) { it.shake = .45; },
    // where reading stopped in each: the bookmarks moved there
    // (one read for the first time gets its bookmark there and then, made in place: nothing else is made again)
    positions(ps) {
      const at = printedAt(es, ps);
      Object.assign(where, at);
      for (let k = 0; k < cases.length; k++) if (merged[k]) cardsIn(k);
      for (const it of items) {
        const p = at[it.e.id];
        if (!p || it.type !== 'book') continue;
        it.card = true;
        const c = it.parts?.card;
        if (c) c.position.x = cardX(it.e, it.m, p) - c.userData.x;
        else if (it.parts) {
          owner = it.own;
          try { const card = bookCard(it.e, it.m, p); card.frustumCulled = false; card.renderOrder = 4; it.parts.g.add(card); it.parts.card = card; } finally { owner = null; }
          it.k = -1; light(it);
        }
      }
    },
    // made again while looked at: looking the same way, at the same case, each of its books from
    // where it was in the one before (a new one slid in from in front, at the side)
    from(old) {
      view = old.view(); vt = 1; vfrom = left = null;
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
    // what was open as all this was made again (the window changed) open still, and looked at as before
    keepHeld(old) {
      for (const it of holds) { const was = old.holds.find((o) => o.id === it.id)?.state(); if (was) it.restore(was); }
      if (view === 'held' && !holds.some((it) => it.wanted())) go('desk', true);
    },
  };
  return api;
}
