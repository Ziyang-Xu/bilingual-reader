// Sentence-aligned bilingual reader. Data: data/books.json + data/<book>/pNNN.json (see build.py).
//
// Original pages: PDF = page image, EPUB = the fixed-layout page in an iframe, with an
// invisible rectangle per sentence line. Translation: "layout" mode = the same page with
// its text removed and the Chinese placed where the paragraphs are (same scale, so the
// panes scroll 1:1); "list" mode = paragraphs as a list.
// Views: single page, spread left|right (original spread | translated spread), spread
// top/bottom (original spread above the translated one). Sentence ids are "page:sN".

const PREFS = Object.assign({ layout: 'single', fit: 'width', mode: 'layout', theme: 'light', shift: false, barPin: false, bookAnim: true,
  headScale: 1.3, headWeight: 4, hant: false, bookSize: 'real' },
  JSON.parse(localStorage.getItem('readerPrefs') || '{}'));
// those of them a page's own picture depends on, and nothing else (the bar pinned or not, the page turned or not, took every picture again)
const pageLook = () => { const { barPin, bookAnim, bookSize, shift, tissue, ...look } = PREFS; return look; };
const S = {
  books: [], book: null, units: [], ui: 0, hover: null, pinned: null,
  sel: [],            // selected sentence fids (click = one, shift-click = range); S.pinned = sel[0]
  sent: new Map(),    // fid -> sentence {id, en, zh, ...} of the pages on screen
  rot: new Map(),     // fid -> {cx, cy, w, h, deg}: sentence on a rotated line (diagram labels)
  order: [],          // fids in reading order (for shift-click ranges)
  rects: new Map(),   // fid -> [rect elements on original pages]
  zh: new Map(),      // fid -> [translation spans]
  boxes: new Map(),   // fid -> [{x,y,w,h}] in page units, one per printed line
  sheets: new Map(),  // page -> original sheet element
  words: new Map(),   // fid -> [{k,x,y,w,h}] in page units: a novel's words (tools/novel), each pointed at
  word: null,         // the word pointed at: {f, k, g: [its groups], words: [theirs]}
  looked: null,       // ... and the one looked up (dict.js): ringed while its card is open
  placed: [], k: 1, token: 0, scrollLock: null,
  // the turn in hand, and where it is (turnState): idle -> preparing -> flying -> landing -> idle. dir, n (pages), from, to (units), id; armed: the next
  // openUnit is this turn's; pend: the rows frozen for it, not yet gone; faces, gutter, deadline: what its leaf is made from (turnTo)
  turn: { state: 'idle', dir: 0, n: 0, from: 0, to: 0, id: 0, armed: false, pend: new Set(), faces: null, gutter: null, deadline: 0 },
};
const $ = (id) => document.getElementById(id);
// Face mode: this page opened by the server's headless Chrome (faces.py) to photograph sheets for
// the page turn: ?face=<pane width>,<pane height> of the reader that asked, so the pages come out
// the same size; nothing is saved, nothing read ahead.
const FACE = (() => { const m = /[?&]face=([\d.]+),([\d.]+)/.exec(location.search); return m ? { w: +m[1], h: +m[2] } : null; })();
const fid = (p, id) => `${p}:${id}`;
const savePrefs = () => localStorage.setItem('readerPrefs', JSON.stringify(PREFS));
// An EPUB page's sentences: areas over its lines (the marks on them are drawn on the sheet, marks.js;
// a noted one keeps its green line here), in a layer blended with "multiply" so the text stays crisp.
const FRAME_CSS = `#hl-layer { position:absolute; left:0; top:0; width:100%; height:100%; z-index:100000; pointer-events:none; mix-blend-mode:multiply; }
#hl-layer .hlrect { position:absolute; pointer-events:auto; cursor:pointer; border-radius:4px; }
#hl-layer .hlrect.noted { box-shadow:inset 0 -5px 0 #bfe6cb; }`;

// ---------------------------------------------------------------- startup
async function init() {
  S.books = await (await fetch('data/books.json', { cache: 'no-cache' })).json();
  // (the books' names in Chinese, where the library has them: shown where books are chosen)
  fetch('api/titles').then((r) => r.json()).then((t) => { S.titles = t || {}; document.dispatchEvent(new Event('titles')); }).catch(() => {});
  setupFonts();
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('mode')) PREFS.mode = h.get('mode') === 'list' ? 'list' : 'layout';
  if (h.get('layout')) PREFS.layout = h.get('layout');
  if (h.get('theme')) PREFS.theme = h.get('theme');
  if (h.get('fit')) PREFS.fit = h.get('fit');
  if (h.get('hant')) PREFS.hant = h.get('hant') === '1';
  if (PREFS.hant) await loadHant().catch(() => { PREFS.hant = false; });
  document.documentElement.lang = PREFS.hant ? 'zh-HK' : 'zh-CN';
  applyChrome();

  // (the look changed inside the transition: the window held as it was before it, steady)
  seg('layoutSeg', 'layout', (pre) => rebuild(pre));
  seg('fitSeg', 'fit', (pre) => rerender(pre));
  seg('sizeSeg', 'bookSize', (pre) => resize_(pre));
  $('btnFill').onclick = (e) => { e.currentTarget.blur(); toggleFill(); };
  seg('modeSeg', 'mode', (pre) => rerender(pre));
  seg('themeSeg', 'theme', (pre) => pre());
  $('hant').onclick = () => setHant(!PREFS.hant);
  $('shift').onclick = () => { PREFS.shift = !PREFS.shift; savePrefs(); rebuild(applyChrome); };
  // 版式: the page's looks in one card (heading look: live preview while dragging)
  $('viewBtn').onclick = (e) => { e.stopPropagation(); fontStep(true); const open = $('viewPop').hidden; closePops(); $('viewPop').hidden = !open; };
  $('viewPop').onclick = (e) => e.stopPropagation();
  document.addEventListener('click', () => { $('viewPop').hidden = true; });
  const showHead = () => {
    $('headScale').value = PREFS.headScale; $('headScaleV').textContent = `${PREFS.headScale.toFixed(2)}×`;
    $('headWeight').value = PREFS.headWeight; $('headWeightV').textContent = ['常规', '中等', '粗', '特粗', '特粗+描边'][PREFS.headWeight - 1];
  };
  showHead();
  $('headScale').oninput = (e) => { PREFS.headScale = +e.target.value; savePrefs(); showHead(); fitAll(); Marks.draw(); };
  $('headWeight').oninput = (e) => { PREFS.headWeight = +e.target.value; savePrefs(); showHead(); applyChrome(); Marks.draw(); };
  $('headReset').onclick = () => { PREFS.headScale = 1.3; PREFS.headWeight = 4; savePrefs(); showHead(); applyChrome(); fitAll(); Marks.draw(); };
  // (the desk moved down to make room for the bar, as for the drawer: not two books faded over each other)
  $('barPin').onclick = () => { PREFS.barPin = !PREFS.barPin; savePrefs(); resize_(applyChrome); };
  $('bookAnim').onclick = () => { PREFS.bookAnim = !PREFS.bookAnim; savePrefs(); applyChrome(); };
  $('btnShelf').onclick = (e) => { e.currentTarget.blur(); openShelfView(); };
  $('full').onclick = toggleFull;
  document.addEventListener('fullscreenchange', () => {
    $('full').querySelector('use').setAttribute('href', document.fullscreenElement ? '#i-exitfull' : '#i-full');
    $('full').title = document.fullscreenElement ? '退出全屏（F / Esc）' : '全屏（F）';
  });
  setupAutoHide();
  $('page').onchange = () => turnTo(+$('page').value);   // (the leaves between turned over together)
  $('prev').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  $('showEn').onchange = (e) => document.body.classList.toggle('show-en', e.target.checked);
  $('help').onclick = (e) => { e.stopPropagation(); const open = $('helpPop').hidden; closePops(); $('helpPop').hidden = !open; };
  document.addEventListener('click', (e) => { if (!$('helpPop').contains(e.target)) $('helpPop').hidden = true; });
  document.addEventListener('keydown', onKey);
  // (the window resized: the pages laid out for it a moment after, and taken at once — faded across,
  // the book at its two sizes lay over itself. Till then the desk behind is kept as drawn; the new
  // one is drawn before the window shows again: book.js)
  const resizing = (on) => { S.resizing = on; if (on) S.relResize ||= Sched.hold('resize'); else { S.relResize?.(); S.relResize = null; } };
  window.addEventListener('resize', () => {
    resizing(true);
    clearTimeout(S.rt);
    S.rt = setTimeout(() => {
      steady(async () => {
        await openUnit(S.ui, S.pinned, true);
        resizing(false);
        await window.BookAnim?.deskAnew?.();
      }, 'resize').finally(() => resizing(false));
    }, 160);
  });
  window.addEventListener('hashchange', onHash);
  hitTrans($('trans')); hitTrans($('pagebox'));          // (pagebox: the translation below, layout tb)
  linkScroll($('left'), $('right'));
  linkScroll($('right'), $('left'));
  if (FACE) document.body.classList.add('face');
  else setInterval(pollBooks, 60000);

  const book = S.books.find((b) => b.id === h.get('book')) || S.books[0];
  // (the first time: those read before already on the desk — there when it is first seen, not put
  // down on it after the book is open)
  if (!FACE && Desk.fresh) {
    const seed = F.ready.then(() => Desk.seed(Object.entries(F.state.progress || {}).reverse()
      .filter(([id, p]) => p > 1 && id !== book.id && S.books.find((b) => b.id === id)?.pages.length).map(([id]) => id))).catch(() => {});
    await Promise.race([seed, new Promise((r) => setTimeout(r, 800))]);
  }
  await openBook(book.id, +h.get('page') || null, h.get('sid'));
}

// Segmented control bound to PREFS[key].
function seg(id, key, onChange) {
  for (const b of $(id).querySelectorAll('button')) {
    b.onclick = () => {
      if (PREFS[key] === b.dataset.v) return;
      PREFS[key] = b.dataset.v; savePrefs(); onChange(applyChrome);
    };
  }
}

function applyChrome() {
  for (const [id, key] of [['layoutSeg', 'layout'], ['fitSeg', 'fit'], ['modeSeg', 'mode'], ['themeSeg', 'theme'], ['sizeSeg', 'bookSize']])
    for (const b of $(id).querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === PREFS[key]);
  $('shift').classList.toggle('on', PREFS.shift);
  $('btnFill').classList.toggle('on', PREFS.bookSize === 'fill');
  $('hant').classList.toggle('on', PREFS.hant);
  $('barPin').classList.toggle('on', PREFS.barPin);
  $('bookAnim').classList.toggle('on', PREFS.bookAnim);
  if (S.book) updatePlate();
  const c = document.body.classList;
  c.toggle('bar-pinned', PREFS.barPin);
  c.toggle('fit-width', PREFS.fit === 'width');
  // heading weight: 5 steps; the last one adds a stroke (Chinese serif fonts stop at "bold")
  const [w, stroke] = [[500, 0], [600, 0], [700, 0], [900, 0], [900, 0.035]][PREFS.headWeight - 1] || [900, 0];
  document.body.style.setProperty('--head-weight', w);
  document.body.style.setProperty('--head-stroke', stroke + 'em');
  document.body.style.setProperty('--bar-h', $('bar').offsetHeight + 'px');
  // (to or from the inverted page at once: half way between, a page and its letters are the same grey)
  if (c.contains('theme-invert') !== (PREFS.theme === 'invert')) {
    c.add('snap'); requestAnimationFrame(() => requestAnimationFrame(() => c.remove('snap')));
  }
  for (const t of ['light', 'dim', 'invert']) c.toggle('theme-' + t, PREFS.theme === t);
  document.querySelectorAll('.leaf-under').forEach(underPaint);
  c.toggle('mode-list', modeNow() === 'list');
  c.toggle('spread', layoutNow() !== 'single');
  c.toggle('layout-tb', layoutNow() === 'tb' && modeNow() === 'layout');
  c.toggle('book', isBook());
  c.toggle('deck', isDeck());
  c.toggle('native', isNative());
  window.Tissue?.chrome();
  c.remove('unlaid');
}
// The book's shadow on the table: one, under the whole book, that stays put while its pages turn
// (a shadow of each page piled up with the one beneath while a page turned, and flickered)
function bookShadow(l, r) {
  const main = $('main');
  let sh = $('bookShadow');
  if (!sh) { sh = document.createElement('div'); sh.id = 'bookShadow'; main.prepend(sh); }
  if (!l || !r) { sh.hidden = true; bookMark(null); bookCase(null); bookWarp(null, null); window.Lamp?.placed(); return; }
  const m = Zoom.rect(main), a = Zoom.rect(l), b = Zoom.rect(r);
  const page = Zoom.rect(l.querySelector('.sheet'));
  Object.assign(sh.style, { left: `${a.left - m.left}px`, width: `${b.right - a.left}px`,
    top: `${page.top - m.top + main.scrollTop}px`, height: `${page.height}px` });
  sh.hidden = false;
  bookCase(r);
  // (round the case, as the scene lays it: the boards larger than the pages)
  const recto = r.querySelector('.sheet.recto:not(.blank)'), k = recto && $('bookCase') && !$('bookCase').hidden && window.BookAnim?.caseLook?.();
  if (k) {
    const p = Zoom.rect(recto);
    Object.assign(sh.style, { left: `${p.left - m.left + k.x}px`, width: `${k.w}px`, top: `${p.top - m.top + main.scrollTop + k.y}px`, height: `${k.h}px` });
  }
  bookMark(r);
  bookWarp(l, r);
  window.Lamp?.placed();                              // (the book's shadow from the lamp, as it lies now)
}
// The pages by the gutter bent down into it, as the open book's top leaves are (book.js, bendLook):
// each page seen there drawn from a little further out on it, by an SVG displacement over that strip
// alone (the rest of the page untouched, sharp). Each row has a filter of its own: the pages of a
// turn lie at places of their own, and one filter for both moved the old page's gutter as the new
// page was laid. The map has one sample to a device pixel and lies on the window's pixels, each
// shift whole: Chrome takes just the pixel meant (and the turn's leaf, pagecurl.js, the same one)
let warpId = 0;
const warpMaps = new Map();                          // the maps' pictures, decoded: [url] -> Image
const warpUrls = new Map();                          // cached dataURL per displacement profile
function warpProfileKey(dir, dpr, S_, m) {
  let h = 0x811c9dc5;
  for (let i = 0; i < m.length; i++) {
    const v = Math.round((.5 + dir * m[i] / dpr / S_) * 255);
    h = Math.imul(h ^ (v & 255), 0x01000193) >>> 0;
  }
  return `${dir}|${m.length}|${h}`;
}
function bookWarp(l, r) {
  if (FACE) return;                                   // (the server's pictures of the pages: flat, alone)
  const k = window.BookAnim?.bendLook?.(), dpr = devicePixelRatio || 1;
  let svg = $('bkWarp');
  if (!svg) {
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.id = 'bkWarp';
    svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.style.position = 'absolute';
    document.body.append(svg);
  }
  for (const f of [...svg.children]) if (!f.row.isConnected) f.remove();
  for (const [row, sideK, dir] of [[l, 'l', -1], [r, 'r', 1]]) {
    const sheet = row?.querySelector(dir > 0 ? '.sheet.recto:not(.blank)' : '.sheet.verso:not(.blank)');
    if (!k || !sheet) { if (row) row.style.filter = ''; continue; }
    const { S: S_, dev } = k[sideK], m = dev(dpr), N = m.length;
    const rr = Zoom.rect(row), sr = Zoom.rect(sheet);
    const spine = Math.round((dir > 0 ? sr.left : sr.right) * dpr) / dpr - rr.left;
    const pk = warpProfileKey(dir, dpr, S_, m);
    let url = warpUrls.get(pk);
    if (!url) {
      const c = document.createElement('canvas'); c.width = N; c.height = 1;
      const x = c.getContext('2d', { willReadFrequently: true }), im = x.createImageData(N, 1), d = im.data;
      for (let i = 0; i < N; i++) {
        const u = dir > 0 ? i : N - 1 - i;                    // (the map runs left to right across the strip)
        const off = i * 4;
        d[off] = Math.round((.5 + dir * m[u] / dpr / S_) * 255); d[off + 1] = 128; d[off + 2] = 128; d[off + 3] = 255;
      }
      x.putImageData(im, 0, 0);
      url = c.toDataURL();
      warpUrls.set(pk, url);
      if (warpUrls.size > 40) warpUrls.delete(warpUrls.keys().next().value);
    }
    const W = N / dpr, x0 = dir > 0 ? spine : spine - W, H = rr.height;
    if (!warpMaps.has(url)) {                               // (held, so that a filter finds it ready)
      const img = new Image(); img.src = url; img.decode?.().catch(() => {});
      warpMaps.set(url, img);
      if (warpMaps.size > 40) warpMaps.delete(warpMaps.keys().next().value);
    }
    let f = row.warp;
    if (!f?.isConnected) {
      f = row.warp = document.createElementNS('http://www.w3.org/2000/svg', 'filter');
      f.id = `bkWarp${++warpId}`; f.row = row; svg.append(f);
    }
    const key = [url, x0, rr.width, H, S_].join();
    if (f.key !== key) {                                   // (written afresh only when it changes)
      f.key = key;
      f.setAttribute('filterUnits', 'userSpaceOnUse'); f.setAttribute('primitiveUnits', 'userSpaceOnUse');
      f.setAttribute('color-interpolation-filters', 'sRGB');
      for (const [a, v] of [['x', 0], ['y', 0], ['width', rr.width], ['height', H]]) f.setAttribute(a, v);
      f.innerHTML = `<feImage href="${url}" x="${x0}" y="0" width="${W}" height="${H}" preserveAspectRatio="none" result="m"/>`
        + `<feDisplacementMap in="SourceGraphic" in2="m" scale="${S_}" xChannelSelector="R" yChannelSelector="G" x="${x0}" y="0" width="${W}" height="${H}" result="d"/>`
        + '<feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="d"/></feMerge>';
    }
    row.style.filter = `url(#${f.id})`;
  }
}
// The case round the pages: the boards' insides showing past the leaves (their squares) and, at the
// head and foot of the spine, its round and the headbands (book.js, caseLook: as the book seen from
// straight above, the same to the pixel). Under the pages and the bookmark.
function bookCase(r) {
  if (FACE) return;                                   // (the server's pictures of the pages: flat, alone)
  const main = $('main');
  let el = $('bookCase');
  if (!el) { el = document.createElement('div'); el.id = 'bookCase'; $('bookShadow').after(el); }
  const recto = r?.querySelector('.sheet.recto:not(.blank)');
  const k = recto && window.BookAnim?.caseLook?.();
  if (!k) { el.hidden = true; return; }
  const m = Zoom.rect(main), p = Zoom.rect(recto);
  Object.assign(el.style, { left: `${p.left - m.left + k.x}px`, top: `${p.top - m.top + main.scrollTop + k.y}px`, width: `${k.w}px`, height: `${k.h}px` });
  if (el.firstChild !== k.c) el.replaceChildren(k.c);
  el.hidden = false;
}
// (book.js has a new picture of the spine's ends: taken as the book was laid open)
document.addEventListener('bookcase', () => bookCase(document.querySelector('#trans > .row:not(.turning)')));
// (the main part scrolled, fit to width: the book moves under the lamp, its shadow with it anew)
$('main').addEventListener('scroll', () => requestAnimationFrame(() => window.Lamp?.placed()), { passive: true });
// The bookmark, laid beside the book (book.js lays it there as the book is opened and takes it up
// from there as it is shut, markLook). Under the pages.
function bookMark(r) {
  if (FACE) return;                                   // (the server's pictures of the pages: flat, alone)
  const main = $('main');
  let el = $('bookMark');
  if (!el) { el = document.createElement('div'); el.id = 'bookMark'; ($('bookCase') || $('bookShadow')).after(el); }
  const recto = r?.querySelector('.sheet.recto:not(.blank)');
  const k = recto && window.BookAnim?.markLook?.();
  if (!k) { el.hidden = true; return; }
  const m = Zoom.rect(main), p = Zoom.rect(recto);
  Object.assign(el.style, { left: `${p.left - m.left + k.x - k.w / 2}px`, top: `${p.top - m.top + main.scrollTop + k.y - k.h / 2}px`,
    width: `${k.w}px`, height: `${k.h}px`, transform: `rotate(${k.a.toFixed(5)}rad)` });
  if (el.firstChild !== k.c) el.replaceChildren(k.c);
  el.hidden = false;
}

// The stack of pages under a side of the open book, seen from above: each page beneath sticks out a
// little further outwards and downwards, and all of them run into the spine at the bottom, so the
// block shows a bevelled edge (wide at the outer side, tapering to nothing at the spine), as a thick
// dictionary does when open. `t` its thickness in px; W, H the page.
function pageEdges(side, t, W, H) {
  const sp = document.createElement('div'), dpr = window.devicePixelRatio || 1;
  sp.className = `edges ${side}`;
  t = Math.max(1, Math.round(t * dpr)) / dpr;      // (whole device px: the pages beside lie on pixels)
  sp.style.width = `${t.toFixed(3)}px`;
  fillEdges(sp, side, t, W, H);
  return sp;
}
function fillEdges(sp, side, t, W, H) {
  sp.replaceChildren(edgeSvg(side, t, W, H), ...pagesUnder(side, t, W, H));
}
// Each line of the stack is the edge of a page: its colour (its parchment's worn edge, from the
// hash of its text, as the page itself is painted) and its own uneven, frayed course. Pages beneath
// lie a little further out at the side (seen from straight above: the head and foot square).
// Drawn so that a turn leaves it as it was: one line per device pixel, each standing for a fixed
// run of the book's pages (g of them: as many as share a pixel), at whole pixels from the page. A
// turn adds a page to the top run on one side and takes one from the other's; only when a run
// fills or empties does the stack grow or shrink by a line. (Drawn afresh at sub-pixel places,
// every line moved a little at every turn and the whole stack shimmered.)
function edgeSvg(side, t, W, H) {
  // (seen from straight above: each page beneath lies further out at the side only, drawn in towards
  // the spine as the book is opened, the upper ones more; its head and foot square, under the page.
  // Drawn further down too, the stack was a slanted block, askew in its case)
  const dy = 0, ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  const N = total(S.book), p = S.units[S.ui][0], isL = side === 'l';
  const count = isL ? Math.max(0, p - 1) : Math.max(0, N - p);
  const firstP = isL ? p - 1 : p + 1, lastP = isL ? 1 : N;      // nearest the page first
  const dev = 1 / (window.devicePixelRatio || 1);
  const perPage = (S.leafPx || 1) * (isNative() && !isDeck() ? 1 : .5);      // px of stack a page (half a leaf; printed: a leaf) takes
  const g = Math.max(1, Math.round(dev / perPage));             // pages to a line
  const step = Math.max(1, Math.round(perPage * g / dev)) * dev; // a line's width: whole device pixels
  const G = (q) => Math.floor((q - 1) / g);
  const runs = count ? Math.abs(G(lastP) - G(firstP)) + 1 : 0;
  const T = runs * step;                                        // the stack as drawn
  const L = Math.max(t, T);
  const SW = L + 4 + W, SH = H + L * dy + 4;
  svg.setAttribute('width', SW); svg.setAttribute('height', SH);
  svg.style.left = isL ? `${t - L - 4}px` : `${-W}px`;
  const X = (x) => (isL ? x + 4 : W + t - x + (L - t));         // page at x = L, outwards to 0
  if (!count) return svg;
  const cols = S.leafCols;
  // (the stack's paper as a whole: base from nearest 40 pages, mean from nearest 60)
  let r40 = 0, g40 = 0, b40 = 0, n40 = 0, r60 = 0, g60 = 0, b60 = 0, n60 = 0;
  if (cols) {
    const lim = count < 60 ? count : 60;
    for (let i = 0; i < lim; i++) {
      const q = isL ? p - 1 - i : p + 1 + i;
      const c = cols[q - 1]?.rgb;
      if (!c) continue;
      r60 += c[0]; g60 += c[1]; b60 += c[2]; n60++;
      if (i < 40) { r40 += c[0]; g40 += c[1]; b40 += c[2]; n40++; }
    }
  }
  const base0 = n40 ? r40 / n40 * .82 : 170, base1 = n40 ? g40 / n40 * .82 : 148, base2 = n40 ? b40 / n40 * .82 : 112;
  const mean0 = n60 ? r60 / n60 : 204, mean1 = n60 ? g60 / n60 : 182, mean2 = n60 ? b60 / n60 : 140;
  const parts = [];
  // beneath all of them, the block of paper: no line of the stack is quite straight (nor the page's
  // worn edge), and between them you see paper further down, not the table
  {
    const o = T, fill = `rgb(${Math.round(base0)},${Math.round(base1)},${Math.round(base2)})`;
    // around the page: the stack's bevel; and under the page itself (.under: hidden under a leaf as
    // it rises, for the new page shows there)
    const pt = (x, y) => `${X(x).toFixed(2)},${y.toFixed(2)}`;
    const around = `${pt(L, 0)} ${pt(L - o + 1.2, o * dy + 1.5)} ${pt(L - o + 1, H + o * dy - 2)} ${pt(L - o * .7 + W * .04, H + o * dy * .96)} ${pt(L + W * .5, H + o * dy * .5)} ${pt(L + W, H)} ${pt(L, H)}`;
    const under = `${pt(L, 0)} ${pt(L + W, 0)} ${pt(L + W, H)} ${pt(L, H)}`;
    parts.push(`<polygon points="${around}" fill="${fill}"></polygon>`);
    parts.push(`<polygon points="${under}" fill="${fill}" class="under"></polygon>`);
  }
  const top = G(firstP), seamDiv = 16 * g, sw = (step * 1.15).toFixed(3), denom = Math.max(1, runs);
  const endPt = `${X(L + W).toFixed(2)},${H.toFixed(2)}`;
  const h1 = (H / 6).toFixed(2), h2 = (H * 2 / 6).toFixed(2), h3 = (H * 3 / 6).toFixed(2), h4 = (H * 4 / 6).toFixed(2), h5 = (H * 5 / 6).toFixed(2);
  for (let k = runs - 1; k >= 0; k--) {                         // the deepest first, the top one last
    const run = isL ? top - k : top + k;
    const pg = run * g + 1;                                     // the run's own page: its colour, its course
    let r = 204, gr = 182, bl = 140, wear = .4;
    const col = cols?.[pg - 1];
    if (col) { r = col.rgb[0]; gr = col.rgb[1]; bl = col.rgb[2]; wear = col.wear; }
    let h = Parchment.hash(`edge${pg}`);
    const rnd = () => { h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; return (h & 0xffff) / 0xffff - .5; };
    // (its tone: the stack's, a little its own; a shade lighter or darker; now and then the seam
    // between two sections; deeper down, nearer the board, in the stack's shade)
    const seam = (pg % seamDiv < g) && (Parchment.hash(`seam${Math.floor(pg / seamDiv)}`) % 5 === 0);
    const kk = (1 + rnd() * .07) * (seam ? .84 : 1) * (1 - .14 * (k + .5) / denom);
    const rr = Math.round((mean0 * .72 + r * .28) * kk);
    const gg = Math.round((mean1 * .72 + gr * .28) * kk);
    const bb = Math.round((mean2 * .72 + bl * .28) * kk);
    const amp = .25 + 1.1 * wear, o = (k + .5) * step;
    // its outer edge, top to bottom (a little in at the top: corners are rubbed round) ...
    const p0 = `${X(L - o + amp).toFixed(2)},${(amp * 2).toFixed(2)}`;
    const p1 = `${X(L - o + rnd() * amp).toFixed(2)},${h1}`;
    const p2 = `${X(L - o + rnd() * amp).toFixed(2)},${h2}`;
    const p3 = `${X(L - o + rnd() * amp).toFixed(2)},${h3}`;
    const p4 = `${X(L - o + rnd() * amp).toFixed(2)},${h4}`;
    const p5 = `${X(L - o + rnd() * amp).toFixed(2)},${h5}`;
    // ... round its bottom corner, and along the bottom into the spine
    const p6 = `${X(L - o + amp * .8).toFixed(2)},${(H - amp * .5).toFixed(2)}`;
    const p7 = `${X(L - o * .7 + W * .04).toFixed(2)},${(H - 1 + rnd() * amp * .3).toFixed(2)}`;
    const p8 = `${X(L + W * .5).toFixed(2)},${(H - 1 + rnd() * amp * .3).toFixed(2)}`;
    parts.push(`<polyline points="${p0} ${p1} ${p2} ${p3} ${p4} ${p5} ${p6} ${p7} ${p8} ${endPt}" fill="none" stroke-linejoin="round" stroke="rgb(${rr},${gg},${bb})" stroke-width="${sw}"></polyline>`);
  }
  svg.innerHTML = parts.join('');
  return svg;
}
// The next pages down, under the page itself: where its worn edge is chipped or rubbed round, you
// see them, each its own parchment and outline, lying exactly where the page does. Under the verso
// lie the earlier originals, under the recto the later translations (a leaf: translation in front,
// next original behind). Two of them: the chips of all three seldom meet. The page you turn to was
// lying there all along: the same parchment, the same outline, so nothing changes in a chip.
function pagesUnder(side, t, W, H) {
  if (!S.leafHash) return [];
  const N = total(S.book), p = S.units[S.ui][0];
  const pages = side === 'l' ? range(Math.max(1, p - 2), p - 1).reverse() : range(p + 1, Math.min(N, p + 2));
  const spine = side === 'l' ? 'r' : 'l', a = S.aspect || H / W;
  return pages.reverse().map((q) => {                          // the deeper one first
    const seed = leafSeed(side === 'l' ? q - 1 : q);           // its original / its translation
    const el = document.createElement('div');
    el.className = 'leaf-under under';
    Object.assign(el.style, { left: side === 'l' ? `${t}px` : `${-W}px`, width: `${W}px`, height: `${H}px` });
    el._u = { seed, a, spine, W, H };
    underPaint(el);
    return el;
  }).filter(Boolean);
}
// (drawn as one picture: its paper, parchment and fibres, its inner shade, cut to its worn outline.
// Laid as the sheet is, a mask over a white page with two layers multiplied over it, each of these
// was a surface of its own the browser drew again at every zoom: pinched in, it ran out of room for
// them and left parts of the window blank, flickering. A picture is drawn once, at any zoom)
const PAPER = Object.assign(new Image(), { src: 'img/paper.svg' });
function underPaint(el) {
  const u = el._u, rich = document.body.classList.contains('theme-light') || document.body.classList.contains('theme-dim');
  const key = `${rich}|${PAPER.complete && PAPER.naturalWidth > 0}|${devicePixelRatio}`;
  if (!u || el._key === key) return;
  el._key = key;
  const dpr = devicePixelRatio || 1, cw = Math.round(u.W * dpr), ch = Math.round(u.H * dpr);
  const cv = el.querySelector('canvas') || el.appendChild(document.createElement('canvas'));
  cv.width = cw; cv.height = ch;
  const x = cv.getContext('2d'), rim = Math.round(40 * dpr);
  // (all but a rim of it lies under the page above, its edge worn nowhere deeper: only the rim
  // painted; the whole sheet, at twice the pixels, held up a new book's animation)
  x.save(); x.beginPath(); x.rect(0, 0, cw, ch); x.rect(rim, rim, cw - 2 * rim, ch - 2 * rim); x.clip('evenodd');
  x.fillStyle = '#fff'; x.fillRect(0, 0, cw, ch);
  if (rich) {
    x.globalCompositeOperation = 'multiply';
    x.drawImage(Parchment.prepare(u.seed, u.a, u.spine), 0, 0, cw, ch);
    if (PAPER.complete && PAPER.naturalWidth > 0) {
      const ts = 320 * dpr, th = ts * PAPER.naturalHeight / PAPER.naturalWidth;
      const rx1 = cw - rim, ry1 = ch - rim;
      for (let ty = 0; ty < ch; ty += th) {
        const yIn = ty >= rim && ty + th <= ry1;
        for (let tx = 0; tx < cw; tx += ts) {
          if (yIn && tx >= rim && tx + ts <= rx1) continue;
          x.drawImage(PAPER, tx, ty, ts, th);
        }
      }
    }
    // (its inner shade: inset 0 0 3px rgba(80,48,12,.5), as the sheet's)
    x.globalCompositeOperation = 'source-over';
    x.save(); x.beginPath(); x.rect(-50, -50, cw + 100, ch + 100); x.rect(0, 0, cw, ch);
    x.shadowColor = 'rgba(80,48,12,.5)'; x.shadowBlur = 3 * dpr; x.fillStyle = '#000';
    x.clip(new Path2D(`M0 0H${cw}V${ch}H0Z`)); x.fill('evenodd'); x.restore();
  }
  x.globalCompositeOperation = 'destination-in';
  x.drawImage(Parchment.maskPic(u.seed, u.a, u.spine), 0, 0, cw, ch);
  x.globalCompositeOperation = 'source-over';
  x.restore();
}
PAPER.addEventListener('load', () => document.querySelectorAll('.leaf-under').forEach(underPaint));
const range = (a, b) => (b < a ? [] : Array.from({ length: b - a + 1 }, (_, i) => a + i));
// the colour and wear of every page's edge in the book (both its sides), once per book
function loadLeaves() {
  const id = S.book.id;
  if (S.leafBook === id) return S.leafJob;
  S.leafBook = id; S.leafCols = S.leafHash = null;
  return (S.leafJob = (async () => {
    const hs = await fetch(`api/leaves?book=${encodeURIComponent(id)}`).then((r) => r.json()).catch(() => null);
    if (!hs || S.book.id !== id) return;
    S.leafHash = hs;
    S.leafCols = hs.map((h, i) => Parchment.edgeColor(leafSeed(i + 1)));   // page q's line: its leaf's edge
  })());
}
// The open book's leaves: the translation of page p and the original of page p+1 are the two faces
// of one sheet (turned, the one is on the back of the other). It is aged once, from the text of
// both pages, and its back painted as its front seen from behind (parchment.js: bound on the
// right = flipped). Facing pages are two sheets. Out of the book, each page its own sheet.
function leafSeed(k) {
  const H = (q) => S.leafHash?.[q - 1] ?? Parchment.hash(String(q));
  const seed = (Math.imul(H(k), 0x9e3779b1) ^ H(k + 1) ^ 0x5bd1e995) >>> 0;
  // its place in the book: the stains are the book's, through runs of leaves (parchment.js)
  if (S.book) Parchment.leaf(seed, S.book.id, k);
  return seed;
}
// variant 0 the original (verso: the back of leaf p-1), 1 the translation (recto: leaf p)
// unit: the pages laid out with it. [the seed its paper is grown from, the side its spine is on: no worn edge there]
function paperOf(d, p, variant, unit) {
  if (isBook()) return [leafSeed(variant ? p : p - 1), variant ? 'l' : 'r'];
  // (two pages side by side: leaves that follow one another in the book, so of like paper — each grown from its own text, one was grey, the other yellow.
  // The translation's spread is of leaves far from these)
  if (unit.length > 1 && !isDeck()) return [leafSeed(p - 1 + (variant ? 500 : 0)), p === unit[0] ? 'r' : 'l'];
  return [Parchment.seedOf(d, p, variant), null];
}

// one page of each side by side: an open book, original on the left (verso), translation on the
// right (recto), meeting at the spine; turning a page turns the recto over onto the verso
// what scrolls the pages: the window's main area in the book (both pages in one, so a leaf can turn
// over the spine), else the original's pane (the translation's follows it)
function scroller() { return isBook() ? $('main') : $('left'); }
function isBook() { return modeNow() === 'layout' && layoutNow() === 'single' && !isDeck(); }
// A book needing no translation (a Chinese one: serve.py, native.py) is read as printed, two of its
// pages to a spread: its page p in the reader is that spread (printed pages 2p-2 and 2p-1, the first
// page alone on the right, as a title page is), always shown as an open book
const isNative = (b = S.book) => !!b?.native;
// A deck (a PDF of slides, read as printed too: native.py marks it) is not a book: one slide to a page of the
// reader, laid on the desk as a loose landscape sheet with the read ones in a pile beside it (deck.js), no spine
// and no second page, no model of a book behind it
const isDeck = (b = S.book) => !!b?.deck;
// the decks seen, kept (ids): a deck's notes are numbered by its slides also when the book list has the other edition of it (features.js, notepaper.js)
const DECKS = (() => { try { return new Set(JSON.parse(localStorage.getItem('deckIds') || '[]')); } catch { return new Set(); } })();
window.isDeckBook = (id) => {
  const b = S.books?.find((x) => x.id === id);
  if (!b) return DECKS.has(id);
  if (b.deck && !DECKS.has(id)) { DECKS.add(id); try { localStorage.setItem('deckIds', JSON.stringify([...DECKS])); } catch { /* (no storage: only this visit) */ } }
  return !!b.deck;
};
function modeNow() { return isNative() ? 'layout' : PREFS.mode; }
function layoutNow() { return isNative() ? 'single' : PREFS.layout; }
const printedPages = (b) => (b.native ? b.real : total(b));            // (pages as printed)
const printedFrom = (b, p) => (b?.native && !b.deck ? Math.max(1, 2 * p - 2) : p);  // (the first of those p shows)
function pageLabel(b, p) {                                             // (p's printed numbers, as said)
  if (!b?.native || b.deck) return String(p);
  return [2 * p - 2, 2 * p - 1].filter((q) => q >= 1 && q <= b.real).join('–');
}
// The stack of pages at either side, as thick as the paper really is: a leaf (two pages) of book
// paper is about 0.1 mm, thinner in a long book (Paper.leaf, paper.js: the same caliper the open
// book's model and the bookcase are made with); the page's size in mm (a PDF page in points; a
// fixed-layout EPUB page in CSS px, at 96 per inch, or 192 for pages laid out at twice that) gives
// the screen's px per mm.
// Seen from above the open book, a stack shows OUT of its thickness outwards (and about half that
// downwards, pageEdges).
const EDGE_OUT = .55;
const leafMm = () => Paper.leaf(printedPages(S.book));
function pageMm(d) {
  let inch = d.kind === 'pdf' ? d.width / 72 : d.width / 96;
  if (d.kind !== 'pdf' && inch > 12) inch = d.width / 192;
  return inch * 25.4;
}
// how much of a page's width the whole book's thickness would show, all of it on one side
const edgeShare = (d) => (printedPages(S.book) / 2) * leafMm() * EDGE_OUT / pageMm(d);
function edgeWidths(d, W) {
  const N = total(S.book), p = S.units[S.ui][0], k = isNative() && !isDeck() ? 2 : 1;   // (printed pages to p)
  const px = W / pageMm(d) * leafMm() * EDGE_OUT;         // one leaf, in px
  S.leafPx = px;
  return [Math.max(1, (p - 1) * k / 2 * px), Math.max(1, (N - p) * k / 2 * px)];
}

// the popovers under the toolbar, all shut
function closePops() {
  let any = false;
  for (const id of ['helpPop', 'viewPop', 'lampPop']) if ($(id) && !$(id).hidden) { $(id).hidden = true; any = true; }
  return any;
}
function onKey(e) {
  if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); if (window.BookAnim?.shelfOpen()) openCatalog(); else openDrawer('search'); return; }
  if (/^(SELECT|INPUT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  // (the glass in hand is laid down before anything else: that key goes no further, the study stays)
  if ((e.key === 'Escape' || e.key === '0') && window.Glass?.out() && window.Glass.key(e)) { e.preventDefault(); return; }
  if (window.BookAnim?.shelfKey(e)) { e.preventDefault(); return; }   // the bookcase looked at (book.js)
  if (window.Glass?.key(e)) { e.preventDefault(); return; }          // the reading glass (magnifier.js)
  if (e.key === 's' || e.key === 'S') { openShelfView(); return; }
  if (featureKey(e)) return;                       // search / notes / contents / bookmarks (features.js)
  if (e.key === 'ArrowLeft') step(-1);
  else if (e.key === 'ArrowRight') step(1);
  else if (e.key === 'Escape') { if (window.Postcard?.open()) Postcard.away(); else if (window.Cards?.open()) Cards.away(); else if (!window.Dict?.close() && !closePops() && !closePanels() && !window.Phonograph?.stop() && !Zoom.reset(true)) pin(null); }
  else if (e.key === '0') Zoom.reset(true);
  else if (e.key === 'd' || e.key === 'D') {
    const order = ['light', 'dim', 'invert'];
    PREFS.theme = order[(order.indexOf(PREFS.theme) + 1) % 3]; savePrefs(); applyChrome();
  } else if (e.key === 'f' || e.key === 'F') toggleFull();
  else if ((e.key === 'z' || e.key === 'Z') && (isBook() || isDeck())) toggleFill();
  else if (e.key === 'v' || e.key === 'V') window.Tissue?.toggle();
  else if (e.key === 'h' || e.key === 'H') window.Hourglass?.key();
  else if (e.key === 'g' || e.key === 'G') window.BookAnim?.globe?.();   // (the globe, and where this page is on it: atlas.js)
  else if (e.key === 'e' || e.key === 'E') window.Sealed?.key();   // (the wax seal of a book read to its end, seal.js)
  else if (e.key === 'l' || e.key === 'L') window.Phonograph?.key();
  else if (e.key === '?') { $('helpPop').hidden = !$('helpPop').hidden; showBar(); }
}

// ---------------------------------------------------------------- full screen + auto-hiding toolbar
function toggleFull() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
}

// The toolbar floats over the book and slides away; it comes back when the mouse
// touches the top edge (#hot strip, which also works above iframes) and stays while
// it is hovered, a menu in it is open, or the help panel is shown.
function setupAutoHide() {
  const bar = $('bar');
  const busy = () => bar.matches(':hover') || bar.contains(document.activeElement) && document.activeElement.tagName === 'SELECT'
    || !$('helpPop').hidden || $('helpPop').matches(':hover') || !$('viewPop').hidden || !$('lampPop')?.hidden;
  window.showBar = (ms = 1500) => {
    document.body.classList.add('bar-shown');
    clearTimeout(S.barT);
    const later = () => { S.barT = setTimeout(() => (busy() ? later() : document.body.classList.remove('bar-shown')), ms); };
    later();
  };
  $('hot').addEventListener('mouseenter', () => showBar());
  document.addEventListener('mousemove', (e) => { if (e.clientY < 10) showBar(); });
  bar.addEventListener('mouseleave', () => showBar(700));
  for (const sel of bar.querySelectorAll('select')) sel.addEventListener('change', () => { sel.blur(); showBar(900); });
  showBar(2500);                                           // show it once so it can be found
}

// The study (book.js, shelf.js): the camera lifted from the open book to the bookcase on the wall,
// the drawer shut and the popovers closed first. Where it cannot be had (no WebGL), the catalogue
async function openShelfView() {
  await window.BookAnimReady;
  if (FACE || window.BookAnim?.busy() || S.opening || S.turn.state !== 'idle') return;
  closePops(); window.Cards?.away(); window.Postcard?.away(); window.Sealed?.settle();
  if (window.BookAnim?.shelfOpen()) return;
  await Zoom.reset(true);
  await shutDrawer();
  if (S.turn.state !== 'idle' || S.opening || window.BookAnim?.busy()) return;       // (a turn or a book taken up while the drawer was shutting)
  pin(null);
  if (!window.BookAnim || !(await BookAnim.openShelf())) { if (!window.BookAnim?.shelfOpen()) openCatalog(); }
}
// a book taken from the bookcase (book.js): the library read again if it is new to the page
window.takeBook = async (id) => {
  if (!S.books.find((b) => b.id === id) || S.books.find((b) => b.id === id).pages.length === 0) {
    try {
      S.books = await (await fetch('data/books.json', { cache: 'no-cache' })).json();
    } catch (e) { return; }
  }
  if (!S.books.find((b) => b.id === id)) return;
  await openBook(id);
};

// a book looked at on the bookcase (book.js): the pictures of where it would open asked for ahead
window.prefetchBook = async (id) => {
  const nb = S.books.find((b) => b.id === id);
  if (!nb || nb.deck || !nb.pages.length || id === S.book?.id || !PREFS.bookAnim || FACE || !isBook() || S.opening) return;   // (a deck is no model: no pictures of its pages to ask for)
  const page = await savedPage(id);
  await wantFaces(nb, page && nb.pages.includes(page) ? page : nb.pages[0]);
};
// The four sheets of a book not open yet, asked for as they will lie here: their size on the desk is its own page's, not that of the book
// open now (asked for at that, the pictures were of no use, and the book taken stood waiting at the shelf while they were made again: 5 s)
async function wantFaces(nb, p, urgent = false) {
  const d = await fetch(`data/${nb.id}/p${String(p).padStart(3, '0')}.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!d || nb.id === S.book?.id) return;
  const pane = paneOf(nb, d);
  if (pane) for (const sd of ['recto', 'verso', 'rbase', 'vbase']) Faces.want(p, sd, nb.id, urgent, pane);
}

function onHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  const b = q.get('book') || S.book.id, pg = +q.get('page') || null;
  if (b !== S.book.id) openBook(b, pg, q.get('sid'));
  else if (pg && !S.units[S.ui].includes(pg)) openUnit(unitIndexOf(pg), q.get('sid'));
}

// Background translation keeps adding pages: refresh the page list now and then.
async function pollBooks() {
  try {
    const books = await (await fetch('data/books.json', { cache: 'no-cache' })).json();
    const nb = books.find((b) => b.id === S.book.id);
    if (!nb || nb.pages.length === S.book.pages.length) return;
    const cur = S.units[S.ui];
    S.books = books; S.book = nb;
    S.units = buildUnits();
    fillPageSelect();
    S.ui = Math.max(0, S.units.findIndex((u) => u[0] === cur[0] && u[1] === cur[1]));
    $('page').value = S.ui;
  } catch (e) { /* server busy / file being replaced: try again later */ }
}

// ---------------------------------------------------------------- units (page or spread)
const total = (b) => b.total || Math.max(...b.pages);

function buildUnits() {
  const pages = S.book.pages;
  if (layoutNow() === 'single') return pages.map((p) => [p]);
  const off = PREFS.shift ? 1 : 0, spreads = new Map();
  for (const p of pages) {
    const left = (p - off) % 2 === 0 ? p : p - 1;       // default: even pages on the left
    spreads.set(left, [left, left + 1]);
  }
  return [...spreads.values()].sort((a, b) => a[0] - b[0]);
}

function unitIndexOf(p) {
  const us = S.units, n = us.length;
  if (!n) return 0;
  // Fast O(1) check for dense 1-based single-page units, then binary search over ascending units
  if (p >= 1 && p <= n && us[p - 1].length === 1 && us[p - 1][0] === p) return p - 1;
  let lo = 0, hi = n - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, u = us[mid];
    const uMin = u[0], uMax = u[u.length - 1];
    if (p < uMin) { ans = mid; hi = mid - 1; }
    else if (p > uMax) { lo = mid + 1; }
    else { return u.includes(p) ? mid : mid; }
  }
  return ans < 0 ? n - 1 : ans;
}

// a book's name in Chinese (notes/titles.json, by its title without the edition's tag; else as its file's name is
// read, booknames.js), in the script the reader shows
function titleZh(title, file) {
  const t = S.titles?.[(title || '').replace(/\s*\((PDF|EPUB)\)$/i, '')] || BookNames.read(title, file)?.name;
  return t ? zhOut(t) : '';
}
// what is said of it under that: its own title, or what else its file's name tells
function titleOrig(title, file) {
  const t = (title || '').replace(/\s*\((PDF|EPUB)\)$/i, ''), read = S.titles?.[t] ? null : BookNames.read(t, file);
  return read ? zhOut(read.note) : t;
}

function fillPageSelect() {
  const sel = $('page'), n = total(S.book), nat = isNative();
  const frag = document.createDocumentFragment();
  for (let i = 0; i < S.units.length; i++) {
    const u = S.units[i];
    let label;
    if (nat) label = `${pageLabel(S.book, u[0])} / ${S.book.real}`;
    else {
      const a = u[0], b = u[u.length - 1];
      if (u.length === 1) label = `${a} / ${n}`;
      else {
        const real = u.filter((p) => p >= 1 && p <= n);
        label = real.length > 1 ? `${real[0]}–${real[1]} / ${n}` : `${real[0]} / ${n}`;
      }
    }
    const opt = document.createElement('option');
    opt.value = i; opt.textContent = label;
    frag.appendChild(opt);
  }
  sel.replaceChildren(frag);
  updatePlate();
}

// the brass plate at the left of the toolbar: the book open, its name in Chinese above its own, and
// a thin line of how much of it is translated
function titleBoth(title, file) {
  const zh = titleZh(title, file), tag = /\((PDF|EPUB)\)$/i.exec(title || '')?.[1];
  return { zh: zh ? zh + (tag ? ` · ${tag.toUpperCase()}` : '') : '', orig: titleOrig(title, file) };
}
function updatePlate() {
  if (!S.book) return;
  const { zh, orig } = titleBoth(S.book.title, S.book.id), n = total(S.book), done = S.book.pages.length;
  $('bookZh').textContent = zh || orig;
  $('bookEn').textContent = zh ? orig : '';
  $('bookPct').style.width = `${Math.min(100, 100 * done / n)}%`;
  const pages = isNative() ? `原版 · ${S.book.real} 页` : `已译 ${done} / ${n} 页`;
  $('btnShelf').title = `${zh ? `${zh}\n` : ''}${orig}\n${pages}\n\n书房：到书架前挑书、换书（S）`;
}
document.addEventListener('titles', updatePlate);

// one book opened at a time: another asked for while one is on its way waits for it (only the
// latest), the one on its way hurried; one not yet begun to be put away gives place to it at once
let opening = null, asked = null;
const titleOfId = (id) => { const b = S.books.find((x) => x.id === id); if (!b) return ''; const { zh, orig } = titleBoth(b.title, id); return zh.replace(/ · (PDF|EPUB)$/, '') || orig; };
function openBook(id, page, sid) {
  asked = { id, page, sid };
  if (opening) window.BookAnim?.rush(true);
  opening ||= (async () => {
    await null;                                       // (opening set before any of it runs)
    try {
      while (asked) {
        const q = asked; asked = null; window.BookAnim?.rush(false);
        if (q.id === S.book?.id && !q.page && !q.sid) continue;       // (open already)
        // (a book in the cloud fetched first, the open one read meanwhile)
        if (!FACE && !(await CloudBook.ready(q.id, titleOfId(q.id), () => !!asked && asked.id !== q.id))) {
          if (S.book || asked) continue;
        }
        S.opening = true;
        const release = Sched.hold('open');
        try { await openNow(q.id, q.page, q.sid, () => !!asked && asked.id !== q.id); } finally { S.opening = false; release(); }
      }
    } finally { opening = null; window.BookAnim?.rush(false); }
  })();
  return opening;
}
async function openNow(id, page, sid, stale) {
  if (!S.books.find((b) => b.id === id)) return;   // not in the list (a note of the other edition, a stale #hash)
  // the book as a thing (book.js): the one open put away, this one taken up and opened at its bookmark
  await window.BookAnimReady;                       // (book.js, a module, comes after this script)
  if (S.book?.id !== id && S.turn.state !== 'idle') turnAbort();     // (a turn in the air is put down: its leaf is the old book's)
  await Zoom.reset(true);
  const anim = !!window.BookAnim && PREFS.bookAnim && S.book?.id !== id;
  if (window.BookAnim?.busy()) BookAnim.skip();
  // (the drawer shut first: the book on the table is the one in the full window, its pictures had)
  if (anim && S.book) await shutDrawer();
  // (the bookcase looked at, and no book on a table to be put back: it goes first)
  // (a slide deck, read or its sheets on the desk there: put away in its volume, book.js leaveDeck)
  const sheets = anim && !!S.book && !!BookAnim.fromSheets?.();
  if (window.BookAnim?.shelfOpen() && !(anim && (BookAnim.ok() || sheets))) await BookAnim.closeShelfNow();
  if (!page) page = await savedPage(id);            // resume where reading stopped
  if (stale()) return;
  // (the desk's books: the one open now to lie on them, the new one taken from among them, if there)
  const plan = !FACE && S.book && S.book.id !== id ? Desk.plan(S.book.id, id, !!S.book.pages.length) : null;
  if (plan) Desk.commit(plan);
  // the new book's pictures asked for now, while the one open is put away (the server's Chrome
  // takes them up one after another; the translation's again once it is fitted here)
  const nb = S.books.find((b) => b.id === id);
  if (anim && isBook() && !FACE && nb && !nb.deck && S.book && S.pane) {
    wantFaces(nb, page && nb.pages.includes(page) ? page : nb.pages[0], true);   // (ahead of the pages read ahead)
  }
  // (put away first: it is still the book in S while it goes, its pictures waited for if need be;
  // back to its place on the bookcase, the new one taken from there)
  const away = anim && S.book && (BookAnim.ok() || sheets) ? await BookAnim.close(id, plan, stale) : false;
  if (away === 'stale') { if (plan) Desk.revert(plan); return; }
  const prev = S.book;
  if (prev && prev !== nb) Sched.drop(`book:${prev.id}`);           // (what was to be read ahead of it is not wanted now)
  S.book = nb;
  window.isDeckBook(nb.id);                         // (a deck noted, for its notes' numbers)
  if (!FACE) Desk.take(id);                         // (read now: not lying there)
  Desk.open ||= () => S.book?.id || null;
  Desk.sync();                                      // (the open book is kept on this machine, with the desk's)
  // (reached for while its pages are set: after the heavy building of them, not in the middle of it)
  S.built = away === 'shelf' || away === 'pile' ? () => { S.built = null; BookAnim.reach(id, away); } : null;
  S.units = buildUnits();
  fillPageSelect();
  const model = anim && (isBook() || isDeck()) && !FACE;
  if (model) document.body.classList.add('bk-hide');   // (the new pages set while the table is empty)
  // (not shown as a book or a deck: the new one's pages come in over the old ones, as a setting changes them)
  const set = () => openUnit(page ? unitIndexOf(page) : 0, sid);
  if (prev && !model) await steady(set); else await set();
  S.built?.(); S.built = null;
  bookChanged();
  if (anim) await BookAnim.open(away);
}

// (pre: the setting's own change to the window, made once the window as it was is held)
function rebuild(pre) {                  // layout / pairing changed: regroup pages
  return steady(() => {
    pre?.();
    const first = S.units[S.ui].find((p) => S.book.pages.includes(p));
    S.units = buildUnits();
    fillPageSelect();
    return openUnit(unitIndexOf(first), S.pinned);
  }, 'layout');
}

function rerender(pre, kind) { return steady(() => { pre?.(); return openUnit(S.ui, S.pinned, true); }, kind); }
// the book as large as it really is on the desk, or as large as the window lets it (deskplan.js):
// moved there as the drawer moves it, the desk seen from nearer or further with it
function resize_(pre) { return steady(() => { pre?.(); return openUnit(S.ui, S.pinned, true); }, 'drawer-open'); }
function toggleFill() { PREFS.bookSize = PREFS.bookSize === 'fill' ? 'real' : 'fill'; savePrefs(); return resize_(applyChrome); }
// where the open book lies and what lies beside it, for a page of this size
function deskPlanFor(ref) {
  const c = document.body.classList, w = pageMm(ref);
  const kept = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch { return {}; } };
  const watch = kept('studyWatch'), moved = kept('studyStars');
  return window.DeskPlan.plan({
    W: $('main').clientWidth, H: innerHeight, across: innerWidth,
    top: c.contains('bar-pinned') || c.contains('drawer-open') ? $('bar').offsetHeight + 3 : 0, rest: c.contains('bar-pinned') ? $('bar').offsetHeight + 3 : 0,
    page: { w, h: w * ref.height / ref.width, edge: edgeShare(ref), deep: isDeck() ? undefined : window.BookAnim?.deskDepth?.(S.book), deck: isDeck() }, fill: PREFS.bookSize === 'fill',
    watch: { side: watch.side === 'right' ? 'right' : 'left', at: Array.isArray(watch.at) ? watch.at : null }, moved,
  });
}
// The same pages set again (a setting changed), or the drawer come or gone: the browser holds the
// picture of the window as it was (a view transition) while the new pages are laid out and drawn
// beneath, and then passes from it to them: the pages themselves moved and scaled from where they
// were to where they are, the rest crossfaded. (Moved into a layer of their own to be held there,
// the old pages had to be drawn again in it, and the window showed them a frame without their
// picture or their type: a flash at every button. Taken away first, it showed the empty table.)
// kind: 'steady', 'drawer-open', 'drawer-close' (style.css: its pace)
let vtNow = null;
// (only when the drawer draws the book smaller or larger: then the book is moved whole, its pages,
// shadow, case and bookmark each a picture of its own, all on one clock. Any other change is one picture of the window
// fading into the next: the book does not move, the lamp's light over it is the same in both)
function nameBook(on) {
  on = on && /^drawer/.test(document.documentElement.dataset.vt || '');
  for (const [pane, n] of [['pagebox', 'vt-l'], ['trans', 'vt-r']]) {
    const rows = [...$(pane).children].filter((r) => r.classList.contains('row') && !r.classList.contains('turning'));
    for (const r of $(pane).children) r.style.viewTransitionName = '';
    if (on && rows.length === 1) rows[0].style.viewTransitionName = n;
  }
  // (a slide's others about it, deck.js: the pile and the stack go with it. In the window's picture they stood there at their new size at once)
  for (const [k, n] of [['deck-pile', 'vt-pile'], ['deck-stack', 'vt-stack']]) for (const el of $('pagebox').getElementsByClassName(k)) el.style.viewTransitionName = on && isDeck() ? n : '';
  for (const [id, n] of [['bookShadow', 'vt-shadow'], ['bookCase', 'vt-case'], ['bookMark', 'vt-ribbon']]) {
    const el = $(id);
    if (el) el.style.viewTransitionName = on && !el.hidden && isBook() ? n : '';
  }
  const watch = document.querySelector('.watch-read');
  if (watch) watch.style.viewTransitionName = on && !watch.hidden && (isBook() || isDeck()) ? 'vt-watch' : '';
}
// (for tests, tools/bookcheck: localStorage.bkProbe = '1'. As the drawer draws the book smaller or
// larger, each part of it as it is before and after (where, its transition's name, a small picture of
// what it shows), and how each part's transition is timed: the book moves as one thing only if every
// part is held apart from the window's picture, maps by the same scale and shift, on the same clock,
// and looks the same at its new size)
const VT_PROBE = (() => { try { return localStorage.getItem('bkProbe') === '1'; } catch { return false; } })();
function bookParts() {
  if (!isBook()) return [];
  const els = [...document.querySelectorAll('#pagebox > .row:not(.turning), #trans > .row:not(.turning)'), $('bookShadow'), $('bookCase'), $('bookMark'), document.querySelector('.watch-read')];
  return els.filter((el) => el && !el.hidden && el.getClientRects().length).map((el) => {
    const r = el.getBoundingClientRect(), c = el.querySelector(':scope > canvas');
    let look = null;
    if (c && c.width && c.height) {               // (a 32×32 grey picture of what it shows, stretched)
      const x = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      x.canvas.width = x.canvas.height = 32; x.drawImage(c, 0, 0, 32, 32);
      const d = x.getImageData(0, 0, 32, 32).data;
      look = Array.from({ length: 1024 }, (_, i) => Math.round((d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3 * d[i * 4 + 3] / 255));
    }
    return { id: el.id || (el.matches('.watch-read') ? 'watch' : `${el.parentElement.id}-row`), name: el.style.viewTransitionName || getComputedStyle(el).viewTransitionName,
      r: [r.left, r.top, r.width, r.height].map((v) => +v.toFixed(2)), look };
  });
}
function vtAnims() {
  return document.getAnimations().filter((a) => /^::view-transition-group\(/.test(a.effect?.pseudoElement || '')).map((a) => {
    // (a CSS animation's curve is on its keyframes)
    const t = a.effect.getComputedTiming(), k = a.effect.getKeyframes();
    return { name: a.effect.pseudoElement.slice(24, -1), dur: t.duration, delay: t.delay, easing: k[0]?.easing || t.easing };
  });
}
// a book on its way (carried in, opened, put away) hurried to its end before the window is changed
// under it (the drawer, a setting): the scene was placed for the window as it was
async function bookStill() {
  const A = window.BookAnim;
  if (!A?.busy() || A.shelfOpen()) return;
  A.rush(true);
  for (let i = 0; i < 600 && A.busy() && !A.shelfOpen(); i++) await new Promise((r) => setTimeout(r, 30));
  A.rush(false);
}
async function steady(render, kind = 'steady') {
  await bookStill();
  const main = $('main');
  Zoom.reset(false);                                   // (the page laid out anew: unzoomed)
  const shown = async () => {
    await render();
    // (a new picture is decoded off the page's thread: shown before, it is blank a frame or more,
    // one part of the page after another)
    await Promise.all([...main.querySelectorAll('#pagebox img, #trans img')].map((i) => i.decode().catch(() => {})));
  };
  if (!document.startViewTransition || FACE || matchMedia('(prefers-reduced-motion: reduce)').matches
    || S.turn.state !== 'idle') return shown();
  vtNow?.skipTransition();
  document.documentElement.dataset.vt = kind;
  nameBook(true);
  const rec = VT_PROBE && /^drawer/.test(kind) ? { kind, t: Date.now() / 1000, before: bookParts() } : null;
  // (the open book laid out otherwise, or come back to from a layout with no model of it: it came as the reader's flat pages, and stood up into a book
  // a moment later. Its pictures had first, the window held as it was a moment longer)
  const stood = () => (!/^(drawer|resize|lost)/.test(kind) && isBook() ? window.BookAnim?.trueReady?.(900) : null);
  // (nothing in the background till it is over: the next pages read ahead fell due 700 ms after the click, in the middle of it, and it stood still
  // for a second)
  const rest = Sched.hold('look', 6000);
  const vt = vtNow = document.startViewTransition(async () => {
    await Promise.race([shown().then(stood), new Promise((r) => setTimeout(r, 2500))]);
    window.DeskWatch?.refresh?.();                     // (drawn where it lies now, for the new picture)
    nameBook(true);
    // (the true book is the desk's own picture, live and not yet moved: nothing of the window as it was to be faded over it, twice there; and
    // so is the desk a slide lies on)
    if (/^drawer/.test(kind) && (document.body.classList.contains('bk-true') || (isDeck() && document.documentElement.dataset.desk))) document.documentElement.dataset.vtlive = '1';
    if (rec) rec.after = bookParts();
  });
  if (rec) vt.ready.then(() => { rec.anims = vtAnims(); (window.__vtLog ||= []).push(rec); }, () => {});
  // (the desk behind: the camera moved as the book is, on the same clock)
  const move = () => window.BookAnim?.deskMove?.(700, document.getAnimations().find((x) => x.effect?.pseudoElement === '::view-transition-group(vt-l)') || null);
  vt.ready.then(move, () => window.BookAnim?.deskMove?.(0));
  try { await vt.updateCallbackDone; } catch (e) { /* (skipped: a newer one) */ }
  vt.finished.catch(() => {}).finally(() => {
    rest();
    if (vtNow !== vt) return;
    vtNow = null; delete document.documentElement.dataset.vt; delete document.documentElement.dataset.vtlive; nameBook(false);
  });
}

// the translator (serve.py -> model service) pauses while a page turns: the turn has the GPU
function holdModel(s) { fetch('api/hold', { method: 'POST', body: JSON.stringify({ s }) }).catch(() => {}); }
function step(d) { turnTo(S.ui + d); }
// ---------------------------------------------------------------- the turn's lifecycle
// One record, S.turn, and one way to change it, turnState(next): idle -> preparing -> flying -> landing -> idle.
//   preparing  asked for: the pictures of the leaf's faces had, the new pages laid out, the leaf not yet moving
//   flying     the leaf moving (the model's, book.js trueTurn; or the canvas curl, pagecurl.js, where there is no WebGL)
//   landing    the leaf down and the turned rows gone; what is left is put in order (the pictures let go of, the frame drawn)
// Each change is announced on window as 'turn:<state>' with a copy of the record (sched.js, book.js, magnifier.js and the tests listen; none polls);
// the turn holds Sched's 'turn' from preparing to idle, and entering idle is the landing time Sched counts its 1.2 s from.
// One watchdog for the whole of it, keyed by the turn's id: when it goes off it puts down its own turn's leaf and ends its own turn, never the
// next one's (each turn used to guard itself with a timer left running after it landed, and that one folded up the leaf in the air a few turns later).
// `.row.turning` stays a class for the CSS; the rows frozen for the turn are S.turn.pend.
const TURN_WATCH = { preparing: 30000, flying: 8000, landing: 5000 };
let turnId = 0, turnTimer = 0, turnRel = null, turnFins = [], turnWait = [];
function turnState(next, patch) {
  const t = S.turn;
  Object.assign(t, patch);
  t.state = next;
  clearTimeout(turnTimer);
  if (next === 'idle') { t.armed = false; t.pend.clear(); turnFins = []; }
  else {
    const id = t.id, slow = next === 'flying' ? (window.BookAnim?.leafSlow || 1) : 1;
    turnTimer = setTimeout(() => turnWatchdog(id), (next === 'flying' && t.limit ? t.limit : TURN_WATCH[next]) * slow);
    // (its hold lasts as long as the watchdogs do, the leaf's slowed one too: a hold run out before them let the background in over a turn)
    turnRel ||= Sched.hold('turn', TURN_WATCH.preparing + TURN_WATCH.flying * (window.BookAnim?.leafSlow || 1) + TURN_WATCH.landing + 5000);
  }
  // (taken off before the event goes out, let go of after it: a listener that begins the next turn takes a hold of its own, which is not this one's to release)
  const rel = next === 'idle' ? turnRel : null;
  if (rel) turnRel = null;
  const { pend, ...rec } = t;
  window.dispatchEvent(new CustomEvent('turn:' + next, { detail: rec }));
  if (next === 'landing' || next === 'idle') for (const w of turnWait.splice(0)) w();
  rel?.();
}
// a turn begun (preparing); its id
function turnBegin(info) { turnState('preparing', { ...info, id: ++turnId, armed: false, limit: 0, faces: null, gutter: null }); return S.turn.id; }
// fin: what puts a leaf of this turn down at once (the watchdog calls them all)
function turnArm(id, fin) { if (S.turn.id === id && fin) turnFins.push(fin); }
// the leaf is moving (limit: how long it may take, ms, where it is not the model's turn, whose own is 8 s)
function turnFly(id, limit) { if (S.turn.id === id && S.turn.state === 'preparing') turnState('flying', { limit: limit || 0 }); }
// the leaf is down and its rows gone
function turnLand(id) { if (S.turn.id === id && (S.turn.state === 'preparing' || S.turn.state === 'flying')) { S.turn.pend.clear(); turnState('landing'); } }
function turnEnd(id) { if (S.turn.id === id && S.turn.state !== 'idle') { if (S.turn.state !== 'landing') turnLand(id); turnState('idle'); } }
function turnWatchdog(id) {
  if (S.turn.id !== id || S.turn.state === 'idle') return;
  console.warn(`turn ${id}: ${S.turn.state} for too long, put down`);
  for (const f of turnFins.splice(0)) { try { f(); } catch (e) { console.warn('turn fin', e); } }
  for (const r of S.turn.pend) r.remove();
  turnEnd(id);
}
// a turn in hand put down at once, whatever it waits on (another book to be taken up): as its watchdog would, without the warning
function turnAbort() {
  const id = S.turn.id;
  if (S.turn.state === 'idle') return;
  for (const f of turnFins.splice(0)) { try { f(); } catch (e) { console.warn('turn fin', e); } }
  for (const r of S.turn.pend) r.remove();
  turnEnd(id);
}
// a frozen row gone (list mode, the canvas curl): the turn has landed when the last is
function rowGone(r, id) {
  r.remove();
  if (S.turn.id === id && S.turn.pend.delete(r) && !S.turn.pend.size) turnLand(id);
}
// resolves when the turn has landed (or been ended)
const turnLanded = (id) => new Promise((res) => {
  const check = () => (S.turn.id !== id || S.turn.state === 'landing' || S.turn.state === 'idle' ? res() : turnWait.push(check));
  check();
});

// A turn, one leaf or several together (the page list): always played, and one at a time. The leaf
// does not move till what it is drawn from is had (the pictures of its two faces, made by the
// server's Chrome; the new pages decoded): meanwhile the page stays as it is. A turn asked for while
// one is in hand, waiting or under way (a key pressed again, held down), or while the book is being
// opened or shut, is not taken: the page stays where the turn in hand takes it.
// (S.turnLog, for tests: each turn asked for, taken or not, and when it started and ended)
const FACE_WAIT = 1500, FACE_WAIT_JUMP = 2500;
async function turnTo(i) {
  const log = VT_PROBE ? (window.__turnLog ||= []) : null, t0 = Date.now() / 1000;
  if (window.BookAnim?.busy() || S.opening || S.turn.state !== 'idle' || S.drawingBack || i === S.ui || i < 0 || i >= S.units.length) {
    log?.push({ ask: i, from: S.ui, t: t0, taken: false });
    $('page').value = S.ui;
    return;
  }
  window.Postcard?.away(); window.Sealed?.settle();
  // zoomed in (zoom.js): drawn back to the whole page, the leaf turned, and in again after, at the
  // head of the new page if turned on (a page laid out zoomed kept its picture at that size)
  const view = Zoom.view();
  if (view) {
    S.drawingBack = true;
    try {
      await Zoom.reset(true);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));   // (drawn at its size)
    } finally { S.drawingBack = false; }
  }
  const from = S.ui, dir = Math.sign(i - from), book = isBook(), bid = S.book.id;
  const pf = S.units[from][0], pt = S.units[i][0];
  // (and the stacks' widths before and after: a turn takes its leaves from one to the other)
  const stacks = () => ['pagebox', 'trans'].map((id) => +($(id).querySelector(':scope > .row:not(.turning) > .edges')?.style.width.replace('px', '') || 0));
  const rect = (sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r ? [r.left, r.top, r.right, r.bottom].map((v) => +v.toFixed(1)) : null; };
  const e = log ? { ask: i, from, t: t0, taken: true, n: Math.abs(pt - pf), dir, book, edges0: stacks(), perPage: (S.leafPx || 0) / 2,
    pages: [rect('#pagebox > .row:not(.turning) .sheet.verso:not(.blank)'), rect('#trans > .row:not(.turning) .sheet.recto:not(.blank)')] } : null;
  if (e) log.push(e);
  const id = turnBegin({ dir, n: Math.abs(pt - pf) || 1, from, to: i });
  let faces = null;                                // (the two pictures held for this turn: let go of by it, whatever became of the record)
  const warmed = book && Math.abs(pt - pf) > 1 ? warmJump(i, bid).catch(() => {}) : null;
  if (log) domWatch();
  $('page').value = S.ui;                        // (the list says where the book is open: here, till it is turned)
  try {
    if (book && curls()) {
      const sf = dir > 0 ? 'recto' : 'verso', sb = dir > 0 ? 'verso' : 'recto';
      // (the pictures are made by the server's Chrome, one at a time, and the GPU may be taken by another job: a page
      // that stood still for ten seconds, a key pressed and nothing, was a reader's "stuck". Waited for FACE_WAIT, no
      // longer: then the leaf turns whole about the spine (the flat turn, pagecurl.js book) and the pictures are had
      // for the next)
      // (a jump, asked for from the list or a search, is waited for longer: its page is seldom had, and the flat turn instead
      // was the one seen most under a busy GPU; a key's turn keeps the short wait)
      const wait = Math.abs(pt - pf) > 1 ? FACE_WAIT_JUMP : FACE_WAIT;
      S.turn.deadline = performance.now() + wait;
      const [a, b] = await Promise.all([Faces.need(pf, wait, [sf], undefined, () => S.book.id === bid),
        Faces.need(pt, wait, [sb], undefined, () => S.book.id === bid)]);
      if (S.book.id !== bid || S.ui !== from) return;
      faces = S.turn.faces = { front: a[sf], back: b[sb] };
      Faces.hold(a[sf], b[sb]);
      if (e) e.ready = Date.now() / 1000;
    }
    // (the leaf lies bent into the gutter at both ends of its turn as the pages do, pagecurl.js: the
    // page it leaves bent as it lies now, the one it comes to as it will)
    if (book) {
      const bf = window.BookAnim?.bendLook?.(pf), bb = window.BookAnim?.bendLook?.(pt);
      S.turn.gutter = bf && bb ? { front: bf[dir > 0 ? 'r' : 'l'], back: bb[dir > 0 ? 'l' : 'r'] } : null;
    }
    // the translator pauses a moment (serve.py -> model service): the turn has the GPU to itself
    if (book) holdModel(1.5);
    // (the true book, book.js: the leaf is not in the model yet, the pages' own are seen for the turn)
    // (the pictures late, with the model on the desk: no leaf at all, the book simply open at the new page. The flat leaf turned here
    // instead let the page under it show through, two pages' lines one over the other for a second)
    let leaf = true;
    if (book && !(await window.BookAnim?.trueTurnOk?.(pt, Math.abs(pt - pf) || 1))) {
      if (window.BookAnim?.trueAhead?.() && document.body.classList.contains('bk-true')) leaf = false;
      else await window.BookAnim?.trueRelease?.();
    }
    // (a page that never comes, its frame lost: the turn given up after a while, not held for ever)
    await warmed;
    // (the book put away or another page asked for while it all was waited for — a hit of the search, the contents list, another book: this turn is not played,
    // least of all on the pages of the book that came instead)
    if (S.book.id !== bid || S.ui !== from || S.opening || S.turn.id !== id) return;
    S.turn.armed = leaf;
    await Promise.race([openUnit(i, undefined, false, id), new Promise((r) => setTimeout(r, 20000))]);
    // (held till the leaf is down and its rows gone; no row frozen — a list, no motion wanted — nothing to wait for)
    if (!S.turn.pend.size) turnLand(id);
    else { await turnLanded(id); await new Promise((r) => requestAnimationFrame(r)); }
  } finally {
    if (faces) Faces.release(faces.front, faces.back);
    if (S.turn.id === id) { S.turn.faces = null; S.turn.gutter = null; }
    if (!window.BookAnim?.leafBusy?.()) document.body.classList.remove('bk-leaf');
    turnEnd(id);
    if (view && S.book.id === bid && !Zoom.zoomed()) Zoom.restore(view, S.ui > from);
    if (e) { e.end = Date.now() / 1000; e.to = S.ui; e.edges1 = stacks(); }
  }
}
// (for tests: what is on the page at every frame while a turn is in hand: window.__domLog)
function domWatch() {
  const out = (window.__domLog ||= []);
  const snap = () => {
    const c = document.querySelector('.leaf-gl');
    out.push({ t: Date.now() / 1000, cv: c && { on: c.isConnected, vis: c.style.visibility, op: c.style.opacity, x: c.style.left, w: c.style.width },
      rows: [...document.querySelectorAll('#pagebox > .row, #trans > .row')].map((r) => ({ p: r.parentElement.id[0], c: r.className, v: r.style.visibility,
        s: [...r.querySelectorAll('.sheet')].map((x) => x.style.visibility || '').join('/'),
        e: [...r.querySelectorAll(':scope > .edges')].map((e) => `${e.className}|${e.style.width}|${e.style.clipPath}|${e.style.visibility}`).join(';') })),
      panes: [...document.querySelectorAll('.pane')].map((p) => p.className).join(',') });
  };
  const loop = () => { snap(); if (S.turn.state !== 'idle') requestAnimationFrame(loop); else snap(); };
  requestAnimationFrame(loop);
}
// a turn is the WebGL curl, from the pictures of the leaf's faces (else the leaf turns flat, CSS)
const curls = () => !!window.WebGLRenderingContext && !matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- page turn
// The old pages are not cloned (EPUB pages are iframes: a copy or a move would reload them):
// their rows stay where they are, taken out of the flow and laid over the new ones. When the new
// pages are ready, the old sheets turn over around the spine (left edge forwards, right edge
// backwards), darkening as they rise, showing the blank back of the leaf past 90°.
const UNTURN = new Set();                      // finish() of pages being laid back (turning backwards)
// pagecurl.js, the curl on a canvas: the plain reader's page turn, and the book's when the model's leaf is not played (trueTurn off, a card that
// cannot, a page whose pictures are not there). Not loaded unless a turn asks for it: the first of them waits for the file, once
let curlLoad = null, curlPlanned = false;
const curlLoaded = () => typeof PageCurl !== 'undefined';
const curlNeeded = () => !isDeck() && (!isBook() || !window.BookAnim?.trueAhead?.());   // (a deck's sheets slide: deck.js)
function loadCurl() {
  if (curlLoaded()) return Promise.resolve();
  return (curlLoad ||= new Promise((res, rej) => {
    const el = document.createElement('script');
    el.src = 'pagecurl.js?v=1798115315';
    el.onload = () => res();
    el.onerror = () => { curlLoad = null; el.remove(); rej(new Error('pagecurl.js not loaded')); };
    document.head.append(el);
  }));
}
// f when pagecurl.js is there (at once if it is). Not played if the turn is over by then (its watchdog) or the file is lost: the pages just change
function curlThen(rows, f) {
  if (curlLoaded()) return f();
  const id = S.turn.id;
  loadCurl().then(() => { if (S.turn.id === id && S.turn.state !== 'idle') f(); }, () => { for (const r of rows) rowGone(r, id); });
}
function freezeForTurn(dir, newScroll) {
  for (const f of UNTURN) f();                 // a page still coming back is put down at once
  UNTURN.clear();
  if (!dir || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const el of document.querySelectorAll('.row.turning')) el.remove();
    const waited = S.turn.pend.size > 0;
    S.turn.pend.clear();
    // (rows a turn waited on, gone with a layout made anew over it: it has nothing left to wait for. Taken for landed at once, not left to its watchdog)
    if (waited && S.turn.state !== 'idle') {
      for (const f of turnFins.splice(0)) { try { f(); } catch (e) { console.warn('turn fin', e); } }
      turnLand(S.turn.id);
    }
    return [];
  }
  // turning again quickly: a leaf already curling finishes its curl on top; a page held for a
  // turn that has not started is still the one you see, and turns once the newest page is ready
  // (the pages in between were never shown: they are dropped)
  const held = [...document.querySelectorAll('.row.turning:not(.curling)')];
  if (held.length) { for (const r of held) S.turn.pend.add(r); return held; }
  const out = [];
  for (const box of [$('pagebox'), $('trans')]) {
    const pane = box.parentElement, br = Zoom.rect(box);
    for (const r of [...box.children]) {
      if (!r.classList.contains('row') || !r.querySelector('.sheet:not(.blank)')) continue;
      const rr = Zoom.rect(r);
      Object.assign(r.style, { position: 'absolute', margin: '0', width: `${rr.width}px`,
        left: `${rr.left - br.left}px`, top: `${rr.top - br.top - (isBook() ? $('main') : pane).scrollTop + newScroll}px` });
      r.classList.add('turning');            // (.turning: its own GPU layers, see style.css)
      out.push(r);
      S.turn.pend.add(r);
    }
  }
  return out;
}
function playTurn(rows, dir, n = 1) {
  if (!rows.length) return;
  // start once the new pages are drawn: their images decoded, their frames (read ahead off screen,
  // where the browser does not draw them) drawn in place; and after their first paint, so the turn
  // never shares a frame with their raster work. Else the curl uncovered a page not drawn yet.
  const fresh = [...document.querySelectorAll('#pagebox > .row:not(.turning), #trans > .row:not(.turning)')];
  const ready = [];
  for (const r of fresh) {
    for (const im of r.querySelectorAll('img')) ready.push(im.decode().catch(() => {}));
    for (const fr of r.querySelectorAll('iframe')) {
      const w = fr.contentWindow;
      if (w) ready.push(new Promise((res) => w.requestAnimationFrame(() => w.requestAnimationFrame(res))));
    }
  }
  const token = S.token;                       // turned again meanwhile: that turn plays these rows
  const go = () => requestAnimationFrame(() => requestAnimationFrame(() => { if (token === S.token) startTurn(rows, dir, n); }));
  // (waited for as long as they take: the turn is not played over a page not drawn yet)
  Promise.race([Promise.all(ready), new Promise((res) => setTimeout(res, 4000))]).then(go);   // (a frame that is never drawn: not waited for for ever)
}
function startTurn(rows, dir, n = 1) {
  if (isDeck()) { window.Deck.turn(rows, dir); return; }
  if (!isBook() || !rows.some((r) => r.parentElement?.id === 'trans')) showEdges();
  for (const r of document.querySelectorAll('.row.curling:not(.beneath)')) r.style.zIndex = 22;   // older leaves stay on top
  if (isBook() && bookTurn(rows, dir, n)) return;
  curlThen(rows, () => curlRows(rows, dir));
}
// the plain reader's pages, curled off (pagecurl.js)
function curlRows(rows, dir) {
  if (dir < 0) return layBack(rows);
  const id = S.turn.id;
  for (const r of rows) {
    if (!r.isConnected) { rowGone(r, id); continue; }
    if (r.classList.contains('curling')) continue;
    r.classList.add('curling');
    // a spread turns its right leaf over the spine, and what is printed on that leaf's back is the next
    // spread's left page; a single page curls off the same way, its back bare (pagecurl.js)
    const sheets = [...r.querySelectorAll('.sheet:not(.blank)')], leaf = sheets[sheets.length - 1];
    if (!leaf) { rowGone(r, id); continue; }
    const back = r.classList.contains('pair') ? leftOf(r.parentElement.querySelector(':scope > .row:not(.turning)')) : null;
    const finish = PageCurl.turn(r, leaf, 1, () => { UNTURN.delete(finish); rowGone(r, id); }, false, { back });
    // (that page is in the air: turned on meanwhile, it is put down first, so that the next leaf finds it in its place)
    if (back) UNTURN.add(finish);
    turnArm(id, finish);
  }
  turnFly(id, 3000);
}
// a spread's left page, if there is one (row: its pages, or one and a blank)
function leftOf(row) {
  const s = row?.classList.contains('pair') ? row.querySelector('.sheet') : null;
  return s && !s.classList.contains('blank') ? s : null;
}
// the new pages' stacks, held back while old pages lay over them (openUnit), drawn
function showEdges() { for (const e of document.querySelectorAll('.edges.wait')) e.classList.remove('wait'); }
// The open book: forwards the recto (this translation) turns over the spine onto the verso, its
// back the next original; the next translation lies beneath it. Backwards the verso turns over onto
// the recto, its back the translation before. The back is that page itself, moved onto the leaf
// for the turn (a moved frame stays loaded) and home again when the leaf lies down.
function bookTurn(rows, dir, n = 1) {
  const side = (id) => rows.find((r) => r.parentElement?.id === id);
  const fresh = (id) => $(id).querySelector(':scope > .row:not(.turning)');
  const leafRow = side(dir > 0 ? 'trans' : 'pagebox'), coverRow = side(dir > 0 ? 'pagebox' : 'trans');
  const leaf = leafRow?.querySelector('.sheet:not(.blank)');
  const back = fresh(dir > 0 ? 'pagebox' : 'trans')?.querySelector('.sheet:not(.blank)');
  if (!leaf || !back || rows.some((r) => !r.isConnected || r.classList.contains('curling'))) { showEdges(); return false; }
  for (const r of rows) r.classList.add('curling');
  // the stacks beside the pages: the old ones (under the leaves, held in the rows turning) and the new ones (the rows laid out for the page it
  // comes to); each side's, as the leaves leave it and come to it, below
  const stackOf = (row) => row?.querySelector(':scope > .edges');
  const offS = { old: stackOf(leafRow), neu: stackOf(fresh(dir > 0 ? 'trans' : 'pagebox')) };
  const onS = { old: stackOf(coverRow), neu: stackOf(fresh(dir > 0 ? 'pagebox' : 'trans')) };
  const wOf = (el) => +(el?.style.width.replace('px', '') || 0);
  // (the true book, book.js: the leaf turns in the model itself, simulated, not on a canvas of its own; a jump's leaves, some of them, one after
  // another. For tests, the stacks' widths as the model shows them: the side the leaves left new from the start, the side they come to old till they land)
  const id = S.turn.id;
  if (window.BookAnim?.trueTurn) {
    const slog = VT_PROBE && n > 1 ? (window.__stripLog ||= []) : null;
    const fin = window.BookAnim.trueTurn(dir, () => {
      UNTURN.delete(fin);
      showEdges();
      for (const r of rows) r.remove();
      document.dispatchEvent(new Event('deskchange'));
      turnLand(id);                                // (the model reports its landing here; the lifecycle is ours)
    }, n, slog ? (ct, landed, drawn) => slog.push({ t: Date.now() / 1000, ct: +ct.toFixed(4), off: drawn ? drawn.off : wOf(offS.neu), on: drawn ? drawn.on : wOf(landed ? onS.neu : onS.old), n, drawn: !!drawn }) : null,
    () => turnFly(id));
    if (fin) { UNTURN.add(fin); turnArm(id, fin); return true; }
  }
  // (the leaf on the curl's canvas: pagecurl.js, loaded if it is not yet)
  const curlBook = () => {
    coverRow?.classList.add('beneath');          // the page the leaf comes down on: under the leaf's back
    // the stacks stay as they are while the leaf is in the air, and change for the new ones as it
    // lies down, in the same frame as the old pages go: drawn on whole pixels by fixed runs of
    // pages, they are the same but where a run filled or emptied. (Faded one into the other, the
    // two copies, each half there, let the table show through: the stack dimmed every turn.)
    const pane = $(dir > 0 ? 'left' : 'right');  // the back crosses the spine: its side above the other
    pane.classList.add('lifted');
    // (the pictures the turn waited for, turnTo; else what there is)
    const faces = { front: S.turn.faces?.front || Faces.get(leaf.dataset.p, dir > 0 ? 'recto' : 'verso'),
      back: S.turn.faces?.back || Faces.get(back.dataset.p, dir > 0 ? 'verso' : 'recto') };
    // several leaves turned together (the page list): they lift off the stack on the side they leave
    // as one, so that side's stack is the new one as soon as they are off it (their own edges are in
    // the air with them); they come down on the other as they land. Each its own paper and edge
    // (parchment.js, from its seed); the first leaf's front and the last's back are the pages.
    const pf = +leaf.dataset.p, pt = +back.dataset.p;
    const q = (k) => (dir > 0 ? pf + k : pf - 1 - k);       // the k-th leaf from the top of those turning
    // (tau: what a turn takes from one stack to the other, as the stacks are drawn, edgeSvg: half a
    // leaf's width of edge, which shows EDGE_OUT of its thickness)
    // The stacks beside the pages follow the leaves: the side they leave narrows as they lift off it
    // (their edges were its innermost lines), as far as they are off; the side they come to widens as
    // they come down onto it and close up (their spacing gone), as far as they are down. Between, each
    // side is as thick as what lies on it. Drawn as the wider of its two stacks, old and new, cut to
    // the width it has now (one over the other: the old row's above the new one's)
    const cut = (el, w) => {                        // (the stack el shown w wide from its page outwards)
      if (!el) return;
      const k = wOf(el) - w, side = el.classList.contains('l') ? 'l' : 'r';
      // (the stack itself only, from the page's edge out: what it draws under the page stays as it is,
      // under it; cut wider, it came over the page a frame as the leaves landed)
      el.style.clipPath = k <= .01 ? '' : side === 'l' ? `inset(-40px 0 -40px ${k.toFixed(2)}px)` : `inset(-40px ${k.toFixed(2)}px -40px 0)`;
    };
    const slog = VT_PROBE && n > 1 ? (window.__stripLog ||= []) : null;
    const opts = { n, tau: (S.leafPx || 0) / 2 / EDGE_OUT, gutter: S.turn.gutter,
      tone: (k) => ({ paper: Parchment.paper(leafSeed(q(k))), edge: Parchment.edgeColor(leafSeed(q(k))).rgb }),
      frame: n > 1 ? (t, off, on) => {
        // the side left: the old stack, over the new one, cut from its width to the new one's
        offS.neu?.classList.remove('wait');
        const wo = wOf(offS.old) + (wOf(offS.neu) - wOf(offS.old)) * off;
        cut(offS.old, Math.max(wo, wOf(offS.neu)));
        // the side come to: the new stack, under the old one, shown out as far as it is down
        if (on > 0) onS.neu?.classList.remove('wait');
        const wn = wOf(onS.old) + (wOf(onS.neu) - wOf(onS.old)) * on;
        cut(onS.neu, on > 0 ? wn : 0);
        slog?.push({ t: Date.now() / 1000, ct: +t.toFixed(4), off: +wo.toFixed(2), on: +wn.toFixed(2), n });
      } : null };
    holdModel(1.5 + n * .02);                    // from now as long as the leaf moves, and its landing
    const finish = PageCurl.book(leaf, back, dir, () => {
      UNTURN.delete(finish);
      if (n > 1) for (const el of [offS.neu, onS.neu]) if (el) el.style.clipPath = '';
      showEdges();
      pane.classList.remove('lifted');
      for (const r of rows) r.remove();
      document.dispatchEvent(new Event('deskchange'));   // (the light on the pages as they now lie: book.js)
      turnLand(id);
    }, faces, opts);
    UNTURN.add(finish);
    turnArm(id, finish);
    turnFly(id, PageCurl.duration(n) + 3000);
  };
  curlThen(rows, curlBook);
  return true;
}

// Turning backwards, as in a book: the page before comes back over the spine and is laid down on
// the one you were reading (the forward turn of that page, played backwards). The old page waits
// beneath it until it is covered.
function layBack(rows) {
  const id = S.turn.id;
  for (const old of rows) {
    if (!old.isConnected) { rowGone(old, id); continue; }
    if (old.classList.contains('curling')) continue;
    const box = old.parentElement;
    const now = [...box.children].find((c) => c.classList.contains('row') && !c.classList.contains('turning'));
    const sheets = now ? [...now.querySelectorAll('.sheet:not(.blank)')] : [];
    const leaf = sheets[sheets.length - 1];
    if (!leaf) { rowGone(old, id); continue; }
    old.classList.add('curling', 'beneath');
    // (a spread's leaf coming back shows its back first: the left page that was being read)
    const back = now.classList.contains('pair') ? leftOf(old) : null;
    const finish = PageCurl.turn(now, leaf, 1, () => { UNTURN.delete(finish); rowGone(old, id); }, true, { back });
    UNTURN.add(finish);
    turnArm(id, finish);
  }
  turnFly(id, 3000);
}

// ---------------------------------------------------------------- render a unit
async function fetchPage(p) {
  const key = `${S.book.id}/${p}`, pre = S.prefetched?.get(key);
  if (pre) { S.prefetched.delete(key); const d = await pre; if (d) return d; }
  // no-cache = revalidate: pages are rebuilt in the background (new paragraphing, translations)
  // (not to be had at all, patient.js having asked again: a page not there. Thrown from here it left a book half way to the desk)
  const r = await fetch(`data/${S.book.id}/p${String(p).padStart(3, '0')}.json`, { cache: 'no-cache' }).catch(() => null);
  if (!r?.ok) return null;
  await Tables.ready;                                    // (the glossary its tables are read with)
  return Sane.page(await r.json());
}

// ---------------------------------------------------------------- reading signal
// The background translation yields the GPU while you read: a heartbeat every 10 s while the
// reader is in front of you, and at once on input (turning, scrolling: it then holds new work).
(function readingSignal() {
  if (FACE) return;
  let lastInput = 0, lastSent = 0;
  const send = (input) => {
    const now = Date.now();
    if (now - lastSent < (input ? 2000 : 9000)) return;
    lastSent = now;
    // (and what lies open, for the reading diary: diary.py. In the study, or another book on its way, nothing)
    // (read aloud, it is read wherever one is: the page the voice is at)
    const aloud = window.Phonograph?.reading() ? Phonograph.state().ui : null;
    const at = S.book && !S.opening && (aloud != null || !window.BookAnim?.shelfOpen?.()) ? { book: S.book.id, page: S.units[aloud ?? S.ui]?.[0] } : {};
    fetch('api/reading', { method: 'POST', body: JSON.stringify({ input, ...at }), keepalive: true }).catch(() => {});
  };
  for (const ev of ['pointerdown', 'keydown', 'wheel']) {
    addEventListener(ev, () => { lastInput = Date.now(); send(true); }, { passive: true, capture: true });
  }
  setInterval(() => {
    if (window.Phonograph?.reading() || document.visibilityState === 'visible' && document.hasFocus() && Date.now() - lastInput < 180000) send(false);
  }, 10000);
})();

// ---------------------------------------------------------------- read ahead
// When the browser is idle after a turn: the next unit's page data, its image (decoded), an EPUB
// page loaded and laid out in its frames (off screen), and its parchment, painted.
// Turning then waits for none of it.
// (the work that holds the main thread a few tens of ms at a time — a sheet's parchment painted, an outline cut, a page's frames laid out, a picture
// put on the card — is put off till the desk is quiet, Sched.later (sched.js): done at once it fell in the frames of a turn, of the landing and of the half
// second after it, frames of 70-100 ms where the page settles. A reader's next turn does not wait for it: it takes what is there, the rest at its own start)
// What a page's coming up costs the thread, in pieces: its parchments, its worn outlines and those of the
// pages under it (the book's thick stack, as openUnit lays them). The read-ahead does them one an idle
// moment; a jump, which has not had that, ahead of its leaf (turnTo)
function unitJobs(i, d, p) {
  if (isDeck()) return [];                  // (a slide has nothing grown or cut for it)
  const aspect = d.height / d.width, bk = isBook() && S.units[i].length === 1, jobs = [];
  const grow = (variant) => { const [seed, spine] = paperOf(d, p, variant, S.units[i]); Parchment.prepare(seed, aspect, spine); };
  jobs.push(() => grow(0));
  if (modeNow() === 'layout') jobs.push(() => grow(1));
  // the book's worn outlines: this page's two sheets and the two pages under each (a PNG
  // each, encoded: 30 ms and more, and the turn to it waited)
  if (bk && S.leafHash) {
    const outl = [[leafSeed(p - 1), 'r'], [leafSeed(p), 'l']];
    for (const q of [p - 2, p - 1]) if (q >= 1) outl.push([leafSeed(q - 1), 'r', 1]);
    for (const q of [p + 1, p + 2]) if (q <= total(S.book)) outl.push([leafSeed(q), 'l', 1]);
    for (const [seed, spine, under] of outl) {
      jobs.push(() => Parchment.mask(seed, aspect, spine));
      if (under) {
        jobs.push(() => Parchment.prepare(seed, S.aspect || aspect, spine));
        // (and the outline as a canvas, for the sheets under the pages: the turn to this page laid them out in its own task, 3-4 ms each, a
        // cache the read-ahead had never filled)
        jobs.push(() => Parchment.maskPic(seed, S.aspect || aspect, spine));
      }
    }
  }
  return jobs;
}
// ... for a jump (the pages between are not read ahead): its destination's pieces one a task, while the
// pictures of the leaves are had and the riffle drawn, not the whole in one when the book is opened there
function hasPage(bk, p) {
  if (!bk?.pages) return false;
  if (bk._pageLen !== bk.pages.length) {
    bk._pageSet = new Set(bk.pages);
    bk._pageLen = bk.pages.length;
  }
  return bk._pageSet.has(p);
}
async function warmJump(i, bid) {
  const unit = S.units[i], p = unit[0];
  if (!isBook() || unit.length !== 1 || !hasPage(S.book, p)) return;
  const d = await fetchPage(p).catch(() => null);
  if (!d || S.book.id !== bid) return;
  await loadLeaves();
  for (const f of unitJobs(i, d, p)) {
    if (S.book.id !== bid || S.ui === i) return;
    f();
    await new Promise((r) => setTimeout(r));
  }
}
function prefetchNext(dir) {
  const i = S.ui + (dir < 0 ? -1 : 1), book = S.book.id;
  if (i < 0 || i >= S.units.length) return;
  S.prefetched = S.prefetched || new Map();
  if (S.prefetched.size > 8) S.prefetched.clear();
  const group = `book:${book}`;
  Sched.soon(() => {
    if (S.book.id !== book || !S.units[i]) return;       // (another book since, or the pages grouped otherwise: a unit that is not there)
    for (const p of S.units[i]) {
      const key = `${book}/${p}`;
      if (!hasPage(S.book, p) || S.prefetched.has(key)) continue;
      const job = fetch(`data/${book}/p${String(p).padStart(3, '0')}.json`, { cache: 'no-cache' })
        .then((r) => (r.ok ? r.json() : null)).then(Sane.page).catch(() => null);
      S.prefetched.set(key, job);
      job.then((d) => {
        if (!d || S.book.id !== book || !S.units[i]) return;
        // (one job each: a parchment, an outline, the picture to decode; the desk quiet for each)
        unitJobs(i, d, p).forEach((f, n) => Sched.later(() => { if (S.book.id === book) f(); }, { key: `unit:${book}:${p}:${n}`, prio: 2, group }));
        Sched.later(() => {
          if (S.book.id !== book) return;
          if (d.kind === 'pdf') for (const [q, bg] of d.native ? d.spread.filter(Boolean).map((q) => [q, false])
            : (modeNow() === 'layout' ? [false, true] : [false]).map((bg) => [p, bg])) {
            const im = new Image(); im.src = pageSrc(d, q, bg); im.decode?.().catch(() => {});
          }
          if (d.xhtml) { preloadFrame(d, false); if (modeNow() === 'layout') preloadFrame(d, true); }
        }, { key: `pics:${book}:${p}`, prio: 2, group });
      });
    }
  }, { key: `prefetch:${book}:${i}`, group });
}

// ---------------------------------------------------------------- the faces of the leaves
// The page turn bends a picture of the leaf (pagecurl.js, WebGL). The pictures come from the
// server (faces.py: a headless Chrome lays the pages out as here and photographs each sheet).
// Read ahead after each turn: this unit's two sheets (the leaf of either turn) and the sheets that
// come up as their backs: the next original, the translation before.
const Faces = (() => {
  // (failed: the server has no such page, when it said so: not asked again for 10 s. later: it could
  // not make it just then (its Chrome starting, busy), asked again from then)
  const ready = new Map(), asked = new Map(), failed = new Map(), later = new Map(), held = new Map();   // (held: picture -> how many hold it)
  // one at a time (the server renders one at a time), in a queue: what a book being opened or put
  // away waits for goes to its head, before the pages read ahead (they were in line first, and the
  // book waited for all of them: ten, twenty seconds)
  const q = [], pend = new Map();
  let running = false;
  async function pump() {
    if (running) return;
    running = true;
    while (q.length) {
      const e = q.shift();
      e.started = true;
      try { await e.go(); } catch (_) { /* (the next) */ }
      if (e.k) pend.delete(e.k);
      e.done?.();
    }
    running = false;
  }
  const enqueue = (e, urgent) => { (urgent ? q.unshift(e) : q.push(e)); pump(); };
  // (v: this code's version: new code paints the pages anew, and the server's Chrome takes it up)
  const ver = document.querySelector('script[src*="app.js"]')?.src.split('v=')[1] || '';
  const cfg = (pane = S.pane) => JSON.stringify({ pw: pane[0], ph: pane[1], dpr: devicePixelRatio, prefs: pageLook(), font: localStorage.getItem('zhFont'), v: ver, ...(S.anew ? { anew: S.anew } : {}) });
  // the translation as this browser set it (fitAll): fitted again by the server's Chrome, another
  // version, it came out a hair different and the type moved as the turn began and as it ended
  const fit = (p, side) => {
    if (side !== 'recto') return '';
    const fk = `${S.book.id}|${unitIndexOf(p)}`;
    const cached = S.fitJson?.get(fk);
    if (cached !== undefined) return cached;
    const f = S.fitOf?.get(fk);
    const j = f ? JSON.stringify(f) : '';
    return j.length < 40000 ? j : '';
  };
  // (book: another than the one open: its pictures asked for ahead of opening it, book.js)
  const key = (p, side, book) => `${cfg()}|${book || S.book.id}|${p}|${side}|${book && book !== S.book.id ? '' : fit(p, side)}`;
  // (pane: the size it will have, of a book not open yet: paneOf)
  function want(p, side, book, urgent, pane) {
    const bk = book ? S.books.find((b) => b.id === book) : S.book;
    if (p == null || !hasPage(bk, p)) return;
    const c = cfg(pane), f = book && book !== S.book.id ? '' : fit(p, side);
    const k = `${c}|${bk.id}|${p}|${side}|${f}`;
    if (performance.now() - (failed.get(k) ?? -Infinity) < 10000 || performance.now() < (later.get(k) ?? 0)) return;
    if (asked.has(k)) {
      const e = pend.get(k);
      if (urgent && e && !e.started && q[0] !== e) { q.splice(q.indexOf(e), 1); q.unshift(e); }
      return;
    }
    const url = `api/face?${new URLSearchParams({ book: bk.id, p, side, cfg: c, ...(f ? { fit: f } : {}) })}`;
    const e = { k };
    const job = new Promise((res) => { e.done = res; });
    const lost = (gone) => { if (asked.get(k) === job) { asked.delete(k); if (gone) failed.set(k, performance.now()); else later.set(k, performance.now() + 1000); } };
    e.go = () => fetch(url)
      .then((r) => (r.ok ? r.blob() : (lost(r.status === 404), null)))
      .then((b) => b && createImageBitmap(b, { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' }))
      .then((bm) => {
        if (!bm) return;
        if (asked.get(k) !== job) { bm.close(); return; }
        ready.set(k, bm);
      })
      .catch(() => lost(false));
    asked.set(k, job); pend.set(k, e);
    enqueue(e, urgent);
    for (const old of [...asked.keys()]) {      // the oldest go (not those a turn in hand holds)
      if (asked.size <= 24) break;
      const bm = ready.get(old);
      if (bm && held.has(bm)) continue;
      asked.delete(old); bm?.close(); ready.delete(old);
    }
  }
  function ahead(i) {
    if (!window.WebGLRenderingContext || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const p = (j) => S.units[j]?.[0], token = S.token;
    // after the turn now playing (the pictures are taken on this Mac too: not while a page moves; and at once after it, Sched.soon: the next turn may come within the second)
    Sched.soon(() => {
      if (token !== S.token) return;
      const fw = S.lastDir !== -1;               // the way you are going first
      // (and what lies under this spread's pages: the book as a thing is made of them, book.js; the
      // server takes them in the same pass as this spread's pages)
      const jobs = [[p(i), 'recto'], [p(i + 1), 'verso'], [p(i), 'verso'], [p(i - 1), 'recto']];
      want(p(i), 'vbase'); want(p(i), 'rbase');
      for (const [q, side] of fw ? jobs : [jobs[2], jobs[3], jobs[0], jobs[1]]) want(q, side);
      // (the true book's turn plays in a model of the spread it comes to, all four of its sheets: had before the turn, the card has them laid on it
      // as it is read; the server takes the four in one pass)
      if (window.BookAnim?.trueAhead?.()) for (const j of fw ? [i + 1, i - 1] : [i - 1, i + 1]) for (const sd of ['verso', 'recto', 'vbase', 'rbase']) want(p(j), sd);
      for (const j of fw ? [i + 1, i - 1] : [i - 1, i + 1]) sizes(j);
    }, { key: 'faces:ahead', group: `book:${S.book.id}` });
  }
  // the type sizes of a unit's translation, as the server's Chrome set them for its pictures (the
  // same browser at the same pixel ratio: what fitAll would come to), so that turning to it
  // takes them instead of fitting the page (a tenth of a second and more, the turn waited)
  function sizes(j) {
    const p = S.units[j]?.[0];
    if (p == null || !hasPage(S.book, p) || modeNow() !== 'layout' || isNative()) return;
    const book = S.book.id, c = cfg(), prefs = JSON.stringify(pageLook()), font = localStorage.getItem('zhFont');
    enqueue({ go: () => fetch(`api/fit?${new URLSearchParams({ book, p, cfg: c })}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((f) => {
        if (!f || f.ui !== j || S.book.id !== book || cfg() !== c) return;
        const key = [book, j, f.k.toFixed(4), prefs, font, f.lens].join('|');
        if (!FITS.has(key)) FITS.set(key, f.fit);
      })
      .catch(() => {}) });
  }
  // (a page not read yet is asked for without its sizes, and has them by the time it turns: that
  // picture, set by the server's Chrome alike, is the one)
  const get = (p, side, book) => ready.get(key(+p, side, book)) || ready.get(`${cfg()}|${book || S.book.id}|${+p}|${side}|`) || null;
  // both faces of a spread, now, for the book being opened at it (book.js): null where not had in time
  // (alive: still wanted; given up at once when not, its pages no longer asked for)
  async function need(p, ms, sides = ['verso', 'recto'], book, alive = () => true) {
    for (const sd of sides) want(p, sd, book, true);
    // (or till the server has said it cannot make one)
    const t0 = performance.now(), end = t0 + ms, all = () => sides.every((sd) => get(p, sd, book) || (failed.get(key(p, sd, book)) ?? -Infinity) >= t0 - 10000);
    // (wake immediately when in-flight jobs finish, bounded by 50 ms so a fit update or retry is picked up promptly)
    while (performance.now() < end && !all() && alive()) {
      const waitMs = Math.min(50, Math.max(1, end - performance.now()));
      const jobs = sides.map((sd) => asked.get(key(p, sd, book))).filter(Boolean);
      const tick = new Promise((r) => setTimeout(r, waitMs));
      await (jobs.length ? Promise.race([Promise.all(jobs), tick]) : tick);
      if (all() || !alive()) break;
      for (const sd of sides) want(p, sd, book, true);
    }
    return Object.fromEntries(sides.map((sd) => [sd, get(p, sd, book)]));
  }
  // (pictures held by what is made of them: a turn's two while it waits and plays, a model of the book — book.js — while it stands: not closed as the
  // oldest however many are asked for meanwhile, or a texture of a closed picture was put on the card. Held by each as many times as it asks)
  const hold = (...bms) => { for (const b of bms) if (b) held.set(b, (held.get(b) || 0) + 1); };
  const release = (...bms) => { for (const b of bms) if (b) { const n = (held.get(b) || 0) - 1; if (n > 0) held.set(b, n); else held.delete(b); } };
  // a sheet at hr times the screen's pixels, for the reading glass (magnifier.js): asked for at the
  // head of the line; null till had (done: called then). A few kept, all let go once it is laid down
  const sharp = new Map();                             // key -> { bm }
  function hi(p, side, hr, done, ask) {
    if (!hasPage(S.book, +p)) return null;
    const k = `${key(+p, side)}|${hr}`;
    let e = sharp.get(k);
    if (e) { sharp.delete(k); sharp.set(k, e); return e.bm; }
    if (!ask) return null;
    e = { bm: null };
    sharp.set(k, e);
    const f = fit(+p, side);
    const url = `api/face?${new URLSearchParams({ book: S.book.id, p, side, cfg: cfg(), hr, ...(f ? { fit: f } : {}) })}`;
    const lost = () => setTimeout(() => { if (sharp.get(k) === e) sharp.delete(k); done?.(); }, 4000);
    enqueue({ go: () => (sharp.get(k) !== e ? null : fetch(url)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => b && createImageBitmap(b, { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' }))
      .then((bm) => { if (!bm) lost(); else if (sharp.get(k) === e) { e.bm = bm; done?.(); } else bm.close(); })
      .catch(lost)) }, true);
    for (const [kk, o] of [...sharp]) {
      if (sharp.size <= 3) break;
      sharp.delete(kk); o.bm?.close();
    }
    return null;
  }
  const dropSharp = () => { for (const o of sharp.values()) o.bm?.close(); sharp.clear(); };
  return { ahead, get, need, want, hold, release, hi, dropSharp };
})();

// How large pages of this size lie in the window, n of them side by side (the book in S.book): the scale, where on the desk, and the pane that
// the server's pictures of them are asked for at. The desk's room about them is set as it goes (main's padding), as the measure needs it
function fitPage(ref, n) {
  const tb = layoutNow() === 'tb' && modeNow() === 'layout';
  // scale: n pages side by side in a pane (tb: the whole window width)
  const pair = n > 1 && !isDeck();                          // (two pages of a book side by side: a spread, meeting at its spine)
  const gap = pair ? 0 : 6, pad = 12 + 2;                  // .pane padding 2×6 px (+2 against rounding)
  const sb = PREFS.fit === 'page' ? 0 : 10;                 // room for a thin scrollbar
  const book = isBook() && n === 1, deck = isDeck() && n === 1;
  // the open book on the desk: how large, where in the window, and what lies beside it
  const desk = !FACE && (book || deck) && !tb ? deskPlanFor(ref) : null;
  document.body.classList.toggle('desk-laid', !!desk);
  $('main').style.padding = desk ? `${desk.pad.top}px ${desk.pad.right}px ${desk.pad.bottom}px ${desk.pad.left}px` : '';
  const paneW = FACE ? FACE.w : tb ? $('main').clientWidth - pad - sb
    : book ? Math.min($('left').clientWidth, $('right').clientWidth) - 6 - sb / 2   // (its outer padding)
    : isDeck() ? $('left').clientWidth                         // (a slide: no padding about it, no scroll bar, style.css)
    : $('left').clientWidth - pad - sb;
  const paneH = FACE ? FACE.h : $('left').clientHeight - pad;
  // the book: room on each side for the stack of pages, as if all of them lay on that side
  const scale = (w) => {
    const k = (w - gap * (n - 1)) / (n * ref.width * (book ? 1 + edgeShare(ref) : 1));
    return PREFS.fit === 'page' ? Math.min(k, (tb ? (paneH - 6) / 2 : paneH) / ref.height) : k;
  };
  let k = scale(paneW);
  if (desk) k = Math.min(k, desk.s * pageMm(ref) / ref.width);
  // the book's pages a whole number of px wide: the spine and the stacks lie on whole pixels, the
  // same in a row laid out and in one frozen for a turn (else a stack shifted a fraction as a turn began)
  if (book || deck) k = Math.floor(ref.width * k) / ref.width;
  // and their heads on a whole pixel, as the 3D book behind them is set (else the pages, resampled
  // half a pixel off it, shifted as the camera rose)
  if (desk) {
    const dpr = devicePixelRatio || 1, half = ref.height * k / 2, off = 2 * (Math.round((desk.cy - half) * dpr) / dpr + half - desk.cy);
    if (off > 0) desk.pad.top += off; else desk.pad.bottom -= off;
    desk.cy += off / 2;
    $('main').style.padding = `${desk.pad.top}px ${desk.pad.right}px ${desk.pad.bottom}px ${desk.pad.left}px`;
  }
  // (laid out by the desk's plan: the server's pictures of the pages asked for at a pane that gives just this size)
  const pane = desk && book ? [(ref.width * k + .5) * (1 + edgeShare(ref)), Math.max(paneH, Math.ceil(ref.height * k) + 2)] : [paneW, paneH];
  return { tb, pair, book, deck, desk, k, pane };
}
// the pane another book's page (d, its data) will have once that book is open: laid out for a moment in its place, all as it was before
// anything is drawn
function paneOf(b, d) {
  const was = S.book, m = $('main'), padding = m.style.padding, laid = document.body.classList.contains('desk-laid');
  S.book = b;
  try { return isBook() ? fitPage(d, 1).pane : null; }
  finally { S.book = was; m.style.padding = padding; document.body.classList.toggle('desk-laid', laid); }
}
// turn: the id of the turn this is the openUnit of (turnTo): only that one takes the turn's frozen rows and its direction; a layout asked for again
// (a resize, the drawer, Z) while a turn waits is only that, and leaves the turn to its own
let nextLayout = null;                                // (told when the pages are laid out again)
async function openUnit(i, sid, keepScroll, turn = 0) {
  const token = ++S.token;
  // (laid out again before this layout is done, the drawer opened or the window's size changed while the pages load: it takes the frames of this one
  // out of the page, and a frame taken out never says it is loaded. Waited for, it held a turn for its watchdog's 5 s, no key taken, with the leaf long down)
  nextLayout?.();
  const again = new Promise((res) => { nextLayout = res; });
  const scroll = keepScroll ? scroller().scrollTop : 0;
  S.ui = i; $('page').value = i;
  S.hover = S.pinned = null; S.sel = [];
  S.rects = new Map(); S.zh = new Map(); S.boxes = new Map(); S.sheets = new Map(); S.placed = [];
  S.sent = new Map(); S.order = []; S.rot = new Map(); S.words = new Map(); S.word = null;
  window.Dict?.close();
  const unit = S.units[i], avail = new Set(S.book.pages);
  // laid out again where it is (the drawer, a new size): the pages as they are, not asked for again
  // (that took a moment, in which the old pages stood squeezed into their new room)
  const dkey = `${S.book.id}|${unit.join(',')}`;
  const leavesJob = isBook() || unit.length > 1 ? loadLeaves() : null;        // fetch leaf hashes concurrently with page JSON
  const datas = keepScroll && S.lastDatas?.key === dkey ? S.lastDatas.datas
    : await Promise.all(unit.map((p) => (avail.has(p) ? fetchPage(p) : null)));
  S.lastDatas = { key: dkey, datas };
  if (token !== S.token) return;
  if (leavesJob) { await leavesJob; if (token !== S.token) return; }   // the leaves' seeds (leafSeed)
  const ref = datas.find(Boolean);
  if (!ref) return;
  (S.mmH ||= {})[S.book.id] = pageMm(ref) * ref.height / ref.width;   // the page's height (book.js: how thick the book)
  unit.forEach((p, j) => { for (const para of datas[j]?.paras || []) for (const s of para) { S.sent.set(fid(p, s.id), s); S.order.push(fid(p, s.id)); } });
  applyChrome();
  const { tb, pair, book, deck, desk, k, pane } = fitPage(ref, unit.length);
  S.desk = desk;
  if (desk) desk.page = { w: pageMm(ref), h: pageMm(ref) * ref.height / ref.width };
  S.deskRef = desk ? ref : null;                              // (the desk set out anew: 桌面复位)
  S.k = k; S.aspect = ref.height / ref.width; S.pane = pane;

  const pagebox = $('pagebox'), trans = $('trans');
  const armed = !!turn && turn === S.turn.id && S.turn.armed;      // (the turn's own openUnit, not a layout asked for again)
  if (armed) S.turn.armed = false;
  const dir = armed ? S.turn.dir : 0, nLeaves = armed ? S.turn.n : 1, turning = freezeForTurn(dir, scroll);
  // (a deck's pile and stack stay as they were while a sheet is in the air, till it lands: deck.js; with any other layout they are gone)
  const keepDeck = deck && turning.length > 0;
  for (const b of [pagebox, trans]) for (const c of [...b.children]) if (!c.classList.contains('turning') && !(keepDeck && (c.classList.contains('deck-pile') || c.classList.contains('deck-stack')))) c.remove();
  const origRow = row(pagebox);
  const transRow = modeNow() === 'layout' && !deck ? row(tb ? pagebox : trans) : null;
  if (pair) for (const r of [origRow, transRow]) r?.classList.add('pair');

  const origJobs = [], transSheets = [];
  unit.forEach((p, j) => {
    const d = datas[j];
    const so = sheet(origRow, ref, d ? null : p);
    const st = transRow ? sheet(transRow, ref, d ? null : p) : null;
    so.dataset.p = p; if (st) { st.dataset.p = p; window.Tissue?.leaf(st); }
    if (!d) return;
    // parchment grown from the page's own text (parchment.js); the translation gets its facing sheet (a deck's slide is its picture, nothing grown under it)
    if (pair) for (const e of [so, st]) e?.classList.add(j ? 'spine-l' : 'spine-r');
    const grow = (el, variant) => { const [seed, spine] = paperOf(d, p, variant, unit); Parchment.apply(el, seed, ref.height / ref.width, spine); };
    if (!deck) grow(so, 0);
    if (st) grow(st, 1);
    S.sheets.set(p, so);
    origJobs.push(d.kind === 'pdf' ? renderPdf(so, d, p) : renderEpub(so, d, p, token));
    // Start loading the hidden-text translation EPUB iframe concurrently with the original iframe
    if (st) {
      const transFrame = !d.native && d.kind !== 'pdf' ? pageFrame(st, d, true) : null;
      transSheets.push([st, d, p, transFrame]);
    }
  });
  if (book) {
    for (const sh of origRow.querySelectorAll('.sheet')) sh.classList.add('verso');
    for (const sh of transRow?.querySelectorAll('.sheet') || []) sh.classList.add('recto');
    // worn outlines (parchment.js, mask): each sheet its own, the spine edge straight
    unit.forEach((p, j) => {
      const d = datas[j]; if (!d) return;
      const a = ref.height / ref.width, sv = origRow.querySelectorAll('.sheet')[j], sr = transRow?.querySelectorAll('.sheet')[j];
      if (sv) origJobs.push(Parchment.mask(leafSeed(p - 1), a, 'r').then((u) => { sv.style.maskImage = `url(${u})`; }));
      if (sr) origJobs.push(Parchment.mask(leafSeed(p), a, 'l').then((u) => { sr.style.maskImage = `url(${u})`; }));
    });
    const W = ref.width * k, H = ref.height * k, [el, er] = edgeWidths(ref, W);
    origRow.prepend(pageEdges('l', el, W, H));
    transRow?.append(pageEdges('r', er, W, H));
    // while the old pages lie over these, their stacks are not drawn: the same lines twice, one
    // over the other, made the soft edge of each a little denser (a flicker as a turn began).
    // They come in as the old ones go (bookTurn).
    if (turning.length) for (const e of [origRow, transRow]) e?.querySelector(':scope > .edges')?.classList.add('wait');
  }
  if (deck) { origRow.classList.add('deck-row'); window.BookAnim?.deckLit?.(); }   // (the room's light on the sheet from the first, placed in its own row)
  S.built?.();
  await Promise.race([Promise.all(origJobs), again]);
  if (token !== S.token) return;
  if (transRow) {
    await Promise.race([Promise.all(transSheets.map(([st, d, p, tf]) => renderLayout(st, d, p, token, tf))), again]);
    if (token !== S.token) return;
    fitAll();
  } else if (!deck) {
    renderList(trans, unit, datas);
  }
  $('left').scrollTop = scroll; $('right').scrollTop = scroll; if (isBook()) $('main').scrollTop = scroll;
  if (book) {
    window.BookAnim?.deskSeen?.();                     // (how the reader looks at the desk now)
    bookShadow(origRow, transRow);
    document.dispatchEvent(new Event('deskchange'));   // (the desk behind the pages: book.js)
  }
  if (deck && !FACE) {
    bookShadow(null, null);                            // (no book's shadow, case or ribbon: the sheet has its own)
    window.Deck.lay(origRow, ref, unit[0], !!turning.length);
    window.BookAnim?.deskSeen?.();                     // (how the reader looks at the desk now)
    document.dispatchEvent(new Event('deskchange'));   // (the desk behind the sheet: book.js)
  }
  if (sid && (S.zh.has(sid) || S.rects.has(sid))) pin(sid, 'both');
  setHash();
  afterRender(unit);                                 // note marks, progress, action bar (features.js)
  if (dir) S.lastDir = dir;
  if (FACE) return;
  // (pagecurl.js, for the turns the model's leaf does not play: laid in when the desk is quiet if the leaf is not to be the model's, else when a turn asks for it)
  if (!curlPlanned) { curlPlanned = true; Sched.later(() => { if (curlNeeded()) loadCurl().catch(() => {}); }, { key: 'pc:load', prio: 7, delay: 3000 }); }
  prefetchNext(S.lastDir || 1); prefetchNext(-(S.lastDir || 1));   // both neighbours, the way you go first
  if (book) Faces.ahead(i);
  playTurn(turning, dir, nLeaves);
}

function setHash() {
  const first = S.units[S.ui].find((p) => S.book.pages.includes(p));
  const q = new URLSearchParams({ book: S.book.id, page: first });
  if (S.pinned) q.set('sid', S.pinned);
  history.replaceState(null, '', '#' + q);
}

function row(parent) {
  const el = document.createElement('div');
  el.className = 'row';
  parent.append(el);
  return el;
}

// Page-sized box; `missing` = page number shown as a placeholder instead.
function sheet(parent, d, missing) {
  const el = document.createElement('div');
  el.className = 'sheet' + (missing != null ? ' blank' : '');
  el.style.width = `${d.width * S.k}px`;
  el.style.height = `${d.height * S.k}px`;
  if (missing != null && missing >= 1 && missing <= total(S.book)) {
    el.classList.add('todo');
    el.textContent = `第 ${missing} 页尚未翻译`;
  }
  parent.append(el);
  return el;
}

function pageLayer(sh, d) {
  const el = document.createElement('div');
  el.className = 'pagelayer';
  el.style.width = `${d.width}px`; el.style.height = `${d.height}px`;
  el.style.transform = `scale(${S.k})`;
  if (sh) sh.append(el);
  return el;
}

function pageFrame(sh, d, hideText) {
  // read ahead: the frame may be loaded and laid out already, waiting off screen (preloadFrame)
  // (scaled by CSS zoom, not transform: scale — transform on an iframe whose fixed-layout spans
  // live in huge pre-scale coordinates made Chromium drop raster tiles on pinch-zoom)
  const key = `${hideText ? 1 : 0}|${d.xhtml}`, pre = FRAMES.get(key);
  if (pre) {
    FRAMES.delete(key);
    return pre.then(({ fr, doc }) => {
      if (!doc || !fr.isConnected) return pageFrame(sh, d, hideText);
      fr.style.zoom = S.k;
      try { sh.moveBefore(fr, null); } catch { fr.remove(); return pageFrame(sh, d, hideText); }
      return doc;
    });
  }
  const fr = frameFor(d);
  fr.style.zoom = S.k;
  sh.append(fr);
  return loadFrame(fr, d, hideText);
}
function frameFor(d) {
  const fr = document.createElement('iframe');
  fr.setAttribute('scrolling', 'no');
  fr.width = Math.ceil(d.width); fr.height = Math.ceil(d.height);
  return fr;
}
function loadFrame(fr, d, hideText) {
  return new Promise((res) => {
    fr.onload = async () => {
      const doc = fr.contentDocument;
      if (!doc) { res(); return; }                     // (taken out of the page meanwhile: nothing to set)
      // Inject style before awaiting fonts: fallback for unpacked EPUBs; skip fonts.ready when no fonts exist
      const st = doc.createElement('style');
      st.textContent = hideText ? '[id^="TextContainer"]{display:none!important}' : FRAME_CSS;
      doc.head.append(st);
      if (doc.fonts && (!hideText || doc.fonts.size)) await doc.fonts.ready;
      doc.addEventListener('keydown', onKey);
      doc.addEventListener('click', () => closePops());
      Zoom.watch(fr);                                   // (its pinch, the reading glass over it)
      doc.body?.getBoundingClientRect();                  // lay it out now, not when it is shown
      res(doc);
    };
    fr.src = hideText && d.xhtml && !d.xhtml.includes('?') && d.xhtml.startsWith('data/') ? `${d.xhtml}?notext=1` : d.xhtml;
  });
}
// Frames of the next EPUB page, loaded off screen and moved into place when it is opened
// (moveBefore keeps a frame loaded where a plain move would reload it).
const FRAMES = new Map();
function preloadFrame(d, hideText) {
  if (!Element.prototype.moveBefore || !d.xhtml) return;
  const key = `${hideText ? 1 : 0}|${d.xhtml}`;
  if (FRAMES.has(key)) return;
  let pool = $('framePool');
  if (!pool) {
    pool = document.createElement('div'); pool.id = 'framePool';
    Object.assign(pool.style, { position: 'fixed', left: '-20000px', top: '0', width: '1px', height: '1px', overflow: 'hidden', pointerEvents: 'none' });
    document.body.append(pool);
  }
  while (FRAMES.size >= 6) {                                // keep a few: drop the oldest
    const [k, job] = FRAMES.entries().next().value;
    FRAMES.delete(k); job.then(({ fr }) => fr.remove());
  }
  const fr = frameFor(d);
  pool.append(fr);
  FRAMES.set(key, loadFrame(fr, d, hideText).then((doc) => {
    if (!hideText) {                                       // bold faces: measured now, not on the turn
      const cont = doc.querySelector('[id^="TextContainer"]');
      try { markBold(doc, cont ? Array.from(cont.children) : [], d); d.boldDone = true; } catch { /* on the turn then */ }
    }
    return { fr, doc };
  }));
}

// ---------------------------------------------------------------- original pages
function addRect(parent, f, l, t, w, h) {
  const el = parent.ownerDocument.createElement('div');
  el.className = 'hlrect';
  Object.assign(el.style, { left: l, top: t, width: w, height: h });   // (pointed at by region: hitPage)
  parent.append(el);
  if (!S.rects.has(f)) S.rects.set(f, []);
  S.rects.get(f).push(el);
}

// ---------------------------------------------------------------- pointing by region
// A sentence is pointed at anywhere in its area: on its lines and in the leading between them
// (each line reaches 0.6 of its height up and down, a little to the sides; where two reach over
// each other the nearer has it). Pointed at line by line, the highlight went out between two
// lines of one sentence and came back on the next: it flickered.
function nearestLine(lines, x, y) {
  let best = null, bd = Infinity;
  for (const [f, l, t, r, b] of lines) {
    const h = b - t, ey = h * .6, ex = h * .35;
    if (x < l - ex || x > r + ex || y < t - ey || y > b + ey) continue;
    const dx = Math.max(l - x, 0, x - r), dy = Math.max(t - y, 0, y - b), d = dx * dx + 4 * dy * dy;
    if (d < bd) { bd = d; best = f; }
  }
  return best;
}
const pointAt = (f, from) => { if (f !== S.hover) hover(f, from); };
// within the sentence pointed at, the word (a novel: tools/novel): a German word of the page, or a
// stretch of the translation, lights with what renders it. sel: {k} the word's number, {g} the
// stretch's group, or nothing
function pointWord(f, sel) {
  const q = (f && sel && S.sent.get(f)?.g) || [];
  // (a word may serve two others: "ist" of two verbs lights with both)
  const g = sel?.g !== undefined ? [sel.g] : q.flatMap((x, i) => (x.w.includes(sel?.k) ? [i] : []));
  const words = g.length ? [...new Set(g.flatMap((i) => q[i].w))] : [sel?.k];
  const word = !f || !sel ? null : { f, g, k: sel.k ?? words[0], words };
  const key = (w) => w && `${w.f}/${w.g.join() || `k${w.k}`}`;
  if (key(word) === key(S.word)) { if (word) S.word.k = word.k; return; }
  S.word = word;
  Marks.words();
}
// the word of sentence f under page point (x, y), if any
function wordUnder(f, x, y) {
  let best = null, bd = Infinity;
  for (const b of S.words.get(f) || []) {
    const dx = Math.max(b.x - x, 0, x - b.x - b.w), dy = Math.max(b.y - y, 0, y - b.y - b.h);
    if (dx < 9 && dy < b.h * .2 && dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; best = { k: b.k }; }
  }
  return best;
}
// The word pointed at and all that is known of it, sent as 'wordlookup' to what does something with
// it (dict.js: the dictionary card; a word list might). rect: where it lies in the window
function lookUp(rect) {
  const { f, k, g, words } = S.word, s = S.sent.get(f);
  const one = (i) => ({ word: s.w[i].t, lemma: s.w[i].l || s.w[i].t });
  const zh = zhOut(s.zh), spans = g.flatMap((i) => s.g[i].z).sort((a, b) => a[0] - b[0]);
  S.looked = { ...S.word };
  document.dispatchEvent(new CustomEvent('wordlookup', { detail: {
    book: S.book.id, page: parseInt(f, 10), sid: s.id, ...one(k), words: words.map(one), rect: wordRect(f, k) || rect,
    zh: spans.map(([a, b]) => zh.slice(a, b)), sentence: { de: s.en, zh }, ...around(f),
  } }));
  Marks.words();
}
function unlook() { if (S.looked) { S.looked = null; Marks.words(); } }
// from page units of the page sentence f is on to window px
function onWindow(f) {
  const doc = S.rects.get(f)?.find((e) => e.isConnected)?.ownerDocument, fr = doc?.defaultView.frameElement;
  if (!fr) return null;
  const r = fr.getBoundingClientRect(), z = r.width / doc.documentElement.clientWidth;
  return (b) => ({ left: r.left + b.x * z, top: r.top + b.y * z, right: r.left + (b.x + b.w) * z, bottom: r.top + (b.y + b.h) * z });
}
function wordRect(f, k) {
  const to = onWindow(f), b = S.words.get(f)?.find((b) => b.k === k);
  return to && b ? to(b) : null;
}
// what a card should not cover: sentence f in both languages (keep), and the print of the two pages
// (it begins at `left` and ends at `right`: beyond are margins and the desk)
function around(f) {
  const p = parseInt(f, 10), to = onWindow(f);
  const de = to ? (S.boxes.get(f) || []).map(to) : [];
  const spans = (g) => (S.zh.get(g) || []).flatMap((s) => (s.isConnected ? [...s.getClientRects()] : []));
  const print = to ? [...S.boxes].filter(([g]) => parseInt(g, 10) === p).flatMap(([, bs]) => bs.map(to)) : [];
  return { keep: { de, zh: spans(f) },
    left: Math.min(...print.map((r) => r.left), innerWidth), right: Math.max(0, ...[...S.zh.keys()].flatMap(spans).map((r) => r.right)) };
}
// a word clicked on the page: looked up and its sentence picked out; clicked again, both put away
function look(f, w) {
  pointWord(f, w);
  if (window.Dict.open() && S.looked?.f === f && S.looked.k === S.word.k) {
    window.Dict.close();
    if (S.pinned === f) pin(null);
    return;
  }
  if (S.pinned !== f || S.sel.length !== 1) pin(f, 'trans');
  lookUp();
}
// an original page: `target` gets its pointer events, `toPage(e)` gives the point in page units
// (the units of S.boxes), `cursor` the element whose cursor shows it; keep: which of p's sentences
// are on it
function hitPage(target, p, toPage, cursor, keep) {
  let lines = null, of = null, n = -1;
  const ensure = () => {
    if (of !== S.boxes || n !== S.boxes.size) {             // the page's line boxes, once drawn
      of = S.boxes; n = S.boxes.size; lines = [];
      for (const [f, bs] of S.boxes) if (parseInt(f, 10) === p && (!keep || keep(f))) for (const b of bs) lines.push([f, b.x, b.y, b.x + b.w, b.y + b.h]);
    }
  };
  target.addEventListener('mousemove', (e) => {
    e.hitDone = true;                                         // (not the translation's: hitTrans)
    ensure();
    const [x, y] = toPage(e);
    const f = nearestLine(lines, x, y);
    cursor.style.cursor = f ? 'pointer' : '';
    pointAt(f, 'page');
    pointWord(f, f && wordUnder(f, x, y));
  });
  target.addEventListener('mouseleave', () => pointAt(null));
  target.addEventListener('click', (e) => {
    e.hitDone = true;
    ensure();
    const [x, y] = toPage(e);
    const f = nearestLine(lines, x, y);
    // (a novel's word: looked up; with ⌥ or ⇧, the sentence picked out only, as in other books)
    const w = f && !e.altKey && !e.shiftKey && wordUnder(f, x, y);
    if (w) return look(f, w);
    window.Dict?.close();
    if (f) clickSent(f, e, 'trans');
  });
}
// the translation (laid out on its page, or the list): the sentences of the block pointed into
function hitTrans(box) {
  let lastBlk = null, lastKey = '', relLines = null;
  const at = (e) => {
    const blk = e.target.closest('.tbox') || e.target.closest('.sent')?.parentElement || (e.target.tagName === 'P' ? e.target : null);
    if (!blk || !box.contains(blk)) return null;
    const br = blk.getBoundingClientRect();
    const key = `${S.token}|${Zoom.scale()}|${PREFS.headScale}|${PREFS.headWeight}|${PREFS.hant}|${localStorage.getItem('zhFont') || ''}|${br.width.toFixed(1)}|${br.height.toFixed(1)}`;
    if (blk !== lastBlk || key !== lastKey) {
      lastBlk = blk; lastKey = key; relLines = [];
      for (const sp of blk.querySelectorAll('.sent')) {
        const sid = sp.dataset.sid;
        for (const r of sp.getClientRects()) relLines.push([sid, r.left - br.left, r.top - br.top, r.right - br.left, r.bottom - br.top]);
      }
    }
    return nearestLine(relLines, e.clientX - br.left, e.clientY - br.top);
  };
  box.addEventListener('mousemove', (e) => {
    if (e.hitDone) return;
    e.hitDone = true;
    const f = at(e), w = f && e.target.closest('.w');
    pointAt(f, 'trans');
    pointWord(f, w && w.closest('.sent').dataset.sid === f ? { g: +w.dataset.g } : null);
  });
  box.addEventListener('mouseleave', () => pointAt(null));
  box.addEventListener('click', (e) => {
    if (e.hitDone) return;
    const f = at(e);
    if (e.altKey && S.word?.f === f) lookUp({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY });
    else if (f) clickSent(f, e, 'page');
  });
}

function addBox(f, x, y, w, h) {
  if (!S.boxes.has(f)) S.boxes.set(f, []);
  S.boxes.get(f).push({ x, y, w, h });
}

// a PDF page, rendered by the server from the book at the width this screen shows it in device
// pixels (in steps of 200 px, so a page is rendered once for a given layout); bg: its text painted over
// (r: bump when the server paints pages differently — the browser keeps page pictures for a week)
function pageSrc(d, p, bg) {
  const w = Math.min(4000, Math.ceil(d.width * S.k * (window.devicePixelRatio || 1) / 200) * 200);
  return `api/page?book=${encodeURIComponent(S.book.id)}&p=${p}&w=${w}${bg ? `&bg=1&r=2${d.rev ? `&v=${d.rev}` : ''}` : ''}`;
}
// a page whose picture cannot be had (the book in the cloud, and Google Drive not running): said on the page itself, not left
// blank, and asked for again now and then; once it is there the pages are laid out anew, and photographed anew (Faces cfg)
document.addEventListener('error', ({ target: im }) => {
  const sh = im.tagName === 'IMG' && /^api\/page/.test(im.getAttribute('src') || '') && im.closest('.sheet');
  if (!sh || sh.querySelector('.no-page') || /&bg=1/.test(im.src)) return;      // (bg: the translation's paper, its words are there)
  const note = document.createElement('div');
  note.className = 'no-page';
  note.append('原书的这一页没有取到', document.createElement('br'), '书在云端，取到后会自己出现');
  im.hidden = true; sh.append(note);
  if (!FACE && !S.lostT) S.lostT = setInterval(() => {
    const lost = document.querySelector('.sheet .no-page')?.closest('.sheet').querySelector('img[src^="api/page"]');
    if (!lost) { clearInterval(S.lostT); S.lostT = 0; return; }
    if (document.hidden || S.lostTry || S.opening || S.turn.state !== 'idle' || window.BookAnim?.busy()) return;
    const id = S.book.id;
    S.lostTry = new Image();
    S.lostTry.onload = () => {
      S.lostTry = null;
      if (S.book.id !== id) return;
      S.anew = Date.now();
      steady(async () => { await openUnit(S.ui, S.pinned, true); await window.BookAnim?.deskAnew?.(); }, 'lost');
    };
    S.lostTry.onerror = () => { S.lostTry = null; };
    S.lostTry.src = `${lost.getAttribute('src')}&t=${Date.now()}`;
  }, 6000);
}, true);
// zoomed in and at rest (zoom.js): the pages' pictures asked for at the size they now show at, and
// taken in once decoded; back at the whole page, the ones it was laid out with (those the page turn
// and the book's animations are pictured with)
document.addEventListener('zoomrest', ({ detail: z }) => {
  for (const img of document.querySelectorAll('#pagebox > .row:not(.turning) img, #trans > .row:not(.turning) img')) {
    const base = img.dataset.base || img.getAttribute('src'), m = /^(api\/page\?.*&w=)(\d+)(.*)$/.exec(base || '');
    if (!m) continue;
    const want = z === 1 ? +m[2] : Math.max(+m[2], Math.min(4000, Math.ceil(img.offsetWidth * z * devicePixelRatio / 200) * 200));
    const url = `${m[1]}${want}${m[3]}`;
    img.dataset.base = base; img.dataset.want = url;
    if (img.getAttribute('src') === url) continue;
    const hi = new Image();
    hi.src = url;
    hi.decode().then(() => { if (img.isConnected && img.dataset.want === url) { img.decoding = 'sync'; img.src = url; } }).catch(() => {});
  }
});
// a page of a book read as printed, side 0 the left of the spread, 1 the right: its picture, its
// sentences pointed at on it (a null page: the blank leaf before the first, or after the last)
function renderSide(sh, d, p, side) {
  const q = d.spread[side];
  if (!q) return;
  const img = new Image(); img.src = pageSrc(d, q, false); img.alt = '';
  sh.append(img);
  const layer = document.createElement('div');
  layer.className = 'hl-layer';
  const frag = document.createDocumentFragment();
  const pad = 0.002;
  for (const para of d.paras) for (const s of para) if (d.deck || s.side === side) for (const [x, y, w, h] of s.rects) {
    addRect(frag, fid(p, s.id), pct(x - pad), pct(y - pad), pct(w + 2 * pad), pct(h + 2 * pad));
    addBox(fid(p, s.id), x * d.width, y * d.height, w * d.width, h * d.height);
  }
  layer.append(frag);
  sh.append(layer);
  hitPage(sh, p, (e) => { const r = sh.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * d.width, (e.clientY - r.top) / r.height * d.height]; },
    sh, (f) => d.deck || S.sent.get(f)?.side === side);
}
function renderPdf(sh, d, p) {
  if (d.native) return renderSide(sh, d, p, 0);
  const img = new Image();
  img.src = pageSrc(d, p, false); img.alt = '';
  sh.append(img);
  const layer = document.createElement('div');
  layer.className = 'hl-layer';
  const frag = document.createDocumentFragment();
  const pad = 0.002;
  for (const para of d.paras) for (const s of para) for (const [x, y, w, h] of s.rects) {
    addRect(frag, fid(p, s.id), pct(x - pad), pct(y - pad), pct(w + 2 * pad), pct(h + 2 * pad));
    addBox(fid(p, s.id), x * d.width, y * d.height, w * d.width, h * d.height);
  }
  layer.append(frag);
  sh.append(layer);
  hitPage(sh, p, (e) => { const r = sh.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * d.width, (e.clientY - r.top) / r.height * d.height]; }, sh);
}
const pct = (v) => (v * 100).toFixed(3) + '%';

async function renderEpub(sh, d, p, token) {
  const doc = await pageFrame(sh, d, false);
  if (token !== S.token) return;
  // Build hl-layer detached so measurement reads (getClientRects / getComputedStyle / offsetWidth)
  // never trigger interleaved style/layout invalidations inside the loop.
  const layer = doc.createElement('div'); layer.id = 'hl-layer';
  const cont = doc.querySelector('[id^="TextContainer"]');
  const lines = cont ? Array.from(cont.children) : [];
  const win = doc.defaultView;
  const range = doc.createRange();
  const lineInfo = new Array(lines.length);
  const getLineInfo = (li) => {
    let info = lineInfo[li];
    if (info !== undefined) return info;
    const el = lines[li];
    if (!el) return (lineInfo[li] = null);
    const fc = el.firstChild;
    if (fc && fc === el.lastChild && fc.nodeType === 3) {
      return (lineInfo[li] = { nodes: [fc], starts: [0], ends: [fc.data.length] });
    }
    const w = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = [], starts = [], ends = [];
    let pos = 0, n;
    while ((n = w.nextNode())) {
      const L = n.data.length;
      nodes.push(n); starts.push(pos); pos += L; ends.push(pos);
    }
    return (lineInfo[li] = { nodes, starts, ends });
  };
  const setLineRange = (li, start, end) => {
    const info = getLineInfo(li);
    if (!info) return false;
    const { nodes, starts, ends } = info;
    const len = nodes.length;
    let started = false;
    for (let i = 0; i < len; i++) {
      if (!started && start < ends[i]) { range.setStart(nodes[i], start - starts[i]); started = true; }
      if (started && end <= ends[i]) { range.setEnd(nodes[i], end - starts[i]); return true; }
    }
    if (!started) return false;
    range.setEndAfter(lines[li]);
    return true;
  };
  const matOf = (node) => {
    const t = win.getComputedStyle(node).transform;
    if (!t || t === 'none') return null;
    return t.slice(t.indexOf('(') + 1, -1).split(',').map(Number);
  };
  let contScale = -1;
  const rotCache = new Array(lines.length);
  const rotOf = (li) => {
    let cached = rotCache[li];
    if (cached !== undefined) return cached;
    const el = lines[li], m = el && matOf(el);
    if (!m) return (rotCache[li] = null);
    const deg = Math.atan2(m[1], m[0]) * 180 / Math.PI;
    if (Math.abs(deg) < 2) return (rotCache[li] = null);
    if (contScale < 0) {
      const cm = cont && matOf(cont);
      contScale = cm ? Math.hypot(cm[0], cm[1]) : 1;
    }
    const s = Math.hypot(m[0], m[1]) * contScale;
    return (rotCache[li] = { deg, w: el.offsetWidth * s, h: el.offsetHeight * s });
  };
  const pad = 3;
  for (const para of d.paras) for (const s of para) {
    const f = fid(p, s.id);
    for (const [li, a, b] of s.segs) {
      if (!setLineRange(li, a, b)) continue;
      const rects = range.getClientRects();
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < rects.length; i++) {
        const c = rects[i];
        if (c.width <= 0 || c.height <= 0) continue;
        if (c.left < x0) x0 = c.left;
        if (c.top < y0) y0 = c.top;
        if (c.right > x1) x1 = c.right;
        if (c.bottom > y1) y1 = c.bottom;
      }
      if (x0 === Infinity) continue;
      addRect(layer, f, `${x0 - pad}px`, `${y0 - pad}px`, `${x1 - x0 + 2 * pad}px`, `${y1 - y0 + 2 * pad}px`);
      addBox(f, x0, y0, x1 - x0, y1 - y0);
      const rot = rotOf(li);
      if (rot) {
        // a slanted label stored in pieces ("Trench " + "Four", "T" + "rench Thr" + "ee"): one label
        // over all of them, centred on their union, as long as the pieces together
        const q = S.rot.get(f);
        const ux0 = q ? Math.min(q.x0, x0) : x0, uy0 = q ? Math.min(q.y0, y0) : y0;
        const ux1 = q ? Math.max(q.x1, x1) : x1, uy1 = q ? Math.max(q.y1, y1) : y1;
        S.rot.set(f, { ...rot, x0: ux0, y0: uy0, x1: ux1, y1: uy1, cx: (ux0 + ux1) / 2, cy: (uy0 + uy1) / 2,
          w: (q ? q.w : 0) + rot.w, h: Math.max(q ? q.h : 0, rot.h) });
      }
    }
  }
  for (const para of d.paras) for (const s of para) {
    const ws = s.w;
    if (!ws || !ws.length) continue;
    const f = fid(p, s.id);
    let out = S.words.get(f);
    for (let k = 0; k < ws.length; k++) {   // (a novel's words)
      const segs = ws[k].s;
      for (let j = 0; j < segs.length; j++) {
        const seg = segs[j];
        if (!setLineRange(seg[0], seg[1], seg[2])) continue;
        const rects = range.getClientRects();
        for (let i = 0; i < rects.length; i++) {
          const c = rects[i];
          if (c.width <= 0 || c.height <= 0) continue;
          if (!out) { out = []; S.words.set(f, out); }
          out.push({ k, x: c.left, y: c.top, w: c.width, h: c.height });
        }
      }
    }
  }
  if (!d.boldDone) markBold(doc, lines, d);
  doc.body.append(layer);
  hitPage(doc.documentElement, p, (e) => [e.clientX, e.clientY], doc.documentElement);   // (the frame's px are page units)
}

// Range over characters [start, end) of el.textContent.
function rangeFor(doc, el, start, end) {
  const w = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const r = doc.createRange();
  let pos = 0, started = false, n;
  while ((n = w.nextNode())) {
    const L = n.data.length;
    if (!started && start < pos + L) { r.setStart(n, start - pos); started = true; }
    if (started && end <= pos + L) { r.setEnd(n, end - pos); return r; }
    pos += L;
  }
  if (!started) return null;
  r.setEndAfter(el);
  return r;
}

// EPUB fonts are anonymised per-page subsets (no names, no weight), so measure them:
// draw each font's own text on a canvas and take the median horizontal stroke width.
// Fonts clearly heavier than the page's body font are bold.
function markBold(doc, lines, d) {
  const fams = new Map();
  const famOf = lines.map((el) => {
    const f = doc.defaultView.getComputedStyle(el).fontFamily;
    const g = fams.get(f) || { chars: 0, text: '' };
    const t = el.textContent.replace(/\s+/g, ' ').trim();
    g.chars += t.length;
    if (g.text.length < 80) g.text += t + ' ';
    fams.set(f, g);
    return f;
  });
  if (!fams.size) return;
  const body = [...fams].sort((a, b) => b[1].chars - a[1].chars)[0][0];
  // a face's stroke width is the face's own: measured once per book
  const known = (S.stemCache ||= new Map());
  const stem = new Map([...fams].map(([f, g]) => {
    const k = `${S.book.id}|${f}`;
    if (known.get(k) == null) known.set(k, stemWidth(doc, f, g.text.trim()));
    return [f, known.get(k)];
  }));
  const base = stem.get(body);
  if (!base) return;
  // ... and heavy in itself: next to a very light body face (stem 0.047 of the size) a regular
  // caption face (0.078) is 1.6x heavier but not bold; bold faces measure 0.17 and more
  const bold = new Set([...stem].filter(([, w]) => w && w > base * 1.3 && w > 0.12).map(([f]) => f));
  for (const para of d.paras) for (const s of para) {
    let tot = 0, b = 0;
    for (const [li, a, e] of s.segs) { tot += e - a; if (bold.has(famOf[li])) b += e - a; }
    if (tot && b / tot > 0.5) s.b = 1;
  }
}

function stemWidth(doc, family, text) {
  if (!text) return null;
  // (read back: a canvas in memory, not on the GPU, where reading it stalled a frame of a turn)
  const size = 64;
  const c = doc._stemCanvas || (doc._stemCanvas = doc.createElement('canvas'));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.font = `${size}px ${family}`;
  const w = Math.min(4000, Math.ceil(ctx.measureText(text).width) + 8);
  if (w < 20) return null;
  const h = size * 1.5;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  else ctx.clearRect(0, 0, w, h);
  ctx.font = `${size}px ${family}`;              // (a resize resets the context)
  ctx.fillText(text, 4, size * 1.1);
  const W = c.width, H = c.height, px = ctx.getImageData(0, 0, W, H).data;
  const hist = new Int32Array(W + 1);
  let total = 0;
  for (let y = 0; y < H; y++) {
    let run = 0, idx = y * W * 4 + 3;
    for (let x = 0; x < W; x++, idx += 4) {
      if (px[idx] > 127) run++;
      else if (run) { hist[run]++; total++; run = 0; }
    }
    if (run) { hist[run]++; total++; }
  }
  if (total < 20) return null;
  const target = total >> 1;
  let cum = 0;
  for (let r = 1; r <= W; r++) {
    cum += hist[r];
    if (cum > target) return r / size;
  }
  return null;
}

// ---------------------------------------------------------------- translation
const isBullet = (s) => s.en === '?' && !s.zh;
// (and several such items run together as one sentence: "? plaques rondes ? les plaques ...",
// "Materials: ? Bridelia ... ? Water". Only where it opens so, or a colon is followed by one, and
// no "?" of it closes it as a question; one character for one, so what is marked or picked out in
// it stays where it is)
const listed = (s) => /(^|[:;]\s)\?\s+\S/.test(s.en) && !/\?(?!\s)/.test(s.en);
// What lies on the characters of a novel's translation (tools/novel): words the original stresses,
// dotted under as Chinese prints emphasis, and the stretches that render its words (.w, data-g:
// pointed at, they light with them)
function dress(el, stressed = [], groups = []) {
  const t = el.textContent;
  const marks = [...stressed.map(([a, b]) => ({ a, b })), ...groups.flatMap((q, g) => q.z.map(([a, b]) => ({ a, b, g })))];
  const cuts = [...new Set([0, t.length, ...marks.flatMap((m) => [m.a, m.b])])].filter((c) => c >= 0 && c <= t.length).sort((a, b) => a - b);
  el.textContent = '';
  cuts.slice(1).forEach((b, i) => {
    const a = cuts[i], on = marks.filter((m) => m.a <= a && m.b >= b), word = on.find((m) => m.g !== undefined);
    let node = document.createTextNode(t.slice(a, b));
    if (on.some((m) => m.g === undefined)) { const em = document.createElement('em'); em.append(node); node = em; }
    if (word) { const w = document.createElement('span'); w.className = 'w'; w.dataset.g = word.g; w.append(node); node = w; }
    el.append(node);
  });
}
// (a line of Chinese never begins with the dot between a foreigner's names: a word joiner before it, drawn by the style sheet, so that the
// text itself, which the marks and the word pairs count along, is as it was)
function dotted(zh) {
  const it = document.createTreeWalker(zh, NodeFilter.SHOW_TEXT), at = [];
  for (let n; (n = it.nextNode());) for (let i = n.data.lastIndexOf('·'); i >= 0; i = i ? n.data.lastIndexOf('·', i - 1) : -1) at.push([n, i]);
  for (const [n, i] of at) {
    const j = document.createElement('span'); j.className = 'wj';
    if (i) n.splitText(i).before(j); else n.before(j);
  }
}
// a sentence that is a list (sane.js items): each item a block of its own, set in as the page sets its items (--in: renderLayout)
const hasItems = (s) => !!s.zh && s.zh.includes('\n\u27a2');
function itemLines(zh) {
  const parts = zh.textContent.split('\n');
  zh.textContent = parts[0].trim();
  for (const t of parts.slice(1)) {
    const it = document.createElement('span'), m = document.createElement('span');
    it.className = 'item'; m.className = 'mark'; m.textContent = '\u27a2\u00a0';
    it.append(m, t.replace(/^\u27a2\s*/, ''));
    zh.append(it);
  }
}
function sentSpan(s, p) {
  const f = fid(p, s.id);
  const span = document.createElement('span');
  span.className = 'sent' + (s.b ? ' b' : '') + (s.i ? ' i' : '') + (s.tn ? ' tnoted' : '');
  span.dataset.sid = f;
  // (the arrow-head bullet of the Agrodok booklets comes out of the PDF's text as a lone "?": the
  // font that draws it maps it to nothing. Shown as the page prints it, in both languages)
  const bullet = isBullet(s);
  if (bullet) span.classList.add('blt');
  const zh = document.createElement('span'); zh.className = 'zh'; zh.textContent = bullet ? '\u27a2\u00a0' : listed(s) ? zhOut(s.zh || s.en).replace(/[?？]/g, '\u27a2') : zhOut(s.zh || s.en);
  if ((s.em || s.g) && s.zh) dress(zh, s.em, s.g);
  if (hasItems(s)) itemLines(zh);
  if (zh.textContent.includes('·')) dotted(zh);
  const en = document.createElement('span'); en.className = 'en'; en.textContent = bullet ? '\u27a2\u00a0' : listed(s) ? s.en.replace(/\?/g, '\u27a2') : s.en;
  span.append(zh, en);                                // (pointed at by region: hitTrans)
  if (!S.zh.has(f)) S.zh.set(f, []);
  S.zh.get(f).push(span);
  return span;
}

function renderList(box, unit, datas) {
  const frag = document.createDocumentFragment();
  let any = false;
  unit.forEach((p, j) => {
    const d = datas[j];
    if (!d) return;
    if (unit.length > 1) { const h = document.createElement('h4'); h.textContent = `第 ${p} 页`; frag.append(h); }
    for (const para of d.paras) {
      const el = document.createElement('p');
      for (const s of para) {
        if ((s.nl || isBullet(s)) && el.childNodes.length) el.append(document.createElement('br'));
        else if (s.box && el.childNodes.length) el.append('\u3000');           // (the next cell of a table's row)
        el.append(sentSpan(s, p));
      }
      frag.append(el);
      any = true;
    }
  });
  if (any) box.append(frag);
  else box.innerHTML = '<p class="empty">（没有可选中的文字）</p>';
}

// Group a paragraph's line boxes into regions (one per column / block) and give each
// sentence to the region holding most of its text.
function regionsOf(para, p) {
  const lines = [];
  // (a bullet stands out in the margin: left out of the lines' extent, or it drew the whole block's
  // left edge out to itself and left the lines ragged; it goes with the line that follows it)
  const words = para.some((s) => !isBullet(s));
  let marks = [];
  for (const s of para) {
    if (words && isBullet(s)) { marks.push({ id: s.id, w: 0 }); continue; }
    for (const b of S.boxes.get(fid(p, s.id)) || []) {
      const L = lines[lines.length - 1];
      const cy = b.y + b.h / 2;
      if (L && Math.abs(cy - (L.y + L.h / 2)) < 0.5 * Math.min(b.h, L.h) && b.x >= L.x - b.h) {
        const x1 = Math.max(L.x + L.w, b.x + b.w), y1 = Math.max(L.y + L.h, b.y + b.h);
        L.x = Math.min(L.x, b.x); L.y = Math.min(L.y, b.y); L.w = x1 - L.x; L.h = y1 - L.y;
        L.parts.push(...marks, { id: s.id, w: b.w });
        if (b.w > L.most.w) L.most = b;
      } else lines.push({ ...b, most: b, parts: [...marks, { id: s.id, w: b.w }] });
      marks = [];
    }
  }
  const regs = [];
  for (const L of lines) {
    const R = regs[regs.length - 1];
    // (a list that is one sentence, and the words after it, a line lower: the one block the sentence is set in)
    const list = R && L.parts.some((q) => R.lines.at(-1).parts.some((r) => r.id === q.id) && hasItems(para.find((s) => s.id === q.id)));
    const below = R && L.y >= R.y1 - 0.6 * L.h && L.y - R.y1 < (list ? 2.6 : 1.3) * L.h;
    const overlapX = R && L.x < R.x1 && L.x + L.w > R.x0;
    // text wrapped around a picture: narrow lines beside it, full lines below -> two boxes,
    // otherwise one box would span (and cover) the picture
    const lastX = R && R.lines[R.lines.length - 1].x;
    const wrapShift = R && Math.abs(L.x - lastX) > 2.5 * L.h;
    if (below && overlapX && !wrapShift) {
      R.x0 = Math.min(R.x0, L.x); R.x1 = Math.max(R.x1, L.x + L.w); R.y1 = Math.max(R.y1, L.y + L.h);
      R.lines.push(L);
    } else regs.push({ x0: L.x, y0: L.y, x1: L.x + L.w, y1: L.y + L.h, lines: [L] });
  }
  // (a sentence that goes on under a gap of a line or three, the entries of a glossary or of the contents taken for one: the blocks it is in are one. Set in the
  // largest of them, it was type of 5 px there and the rest of its column white; further off there may be a picture between)
  for (let k = regs.length - 1; k > 0; k--) {
    const A = regs[k - 1], B = regs[k], lh = B.lines[0].h;
    if (B.y0 < A.y1 - 0.6 * lh || B.y0 - A.y1 > 4.2 * lh || Math.abs(A.x0 - B.x0) > 2.5 * lh || !A.lines.at(-1).parts.some((q) => B.lines[0].parts.some((r) => r.id === q.id))) continue;
    regs.splice(k - 1, 2, { x0: Math.min(A.x0, B.x0), y0: A.y0, x1: Math.max(A.x1, B.x1), y1: B.y1, lines: [...A.lines, ...B.lines] });
  }
  for (const R of regs) {
    R.weight = new Map();
    for (const L of R.lines) for (const q of L.parts) R.weight.set(q.id, (R.weight.get(q.id) || 0) + q.w);
    // (a line with a step's big number in it is as high as the words in it, not as the number: a sentence of two lines came out twice the size,
    // over the text under it)
    R.lh = median(R.lines.map((l) => (l.h > 1.6 * l.most.h ? l.most.h : l.h)));
    R.sents = [];
  }
  const of = para.map((s) => {
    let best = null;
    for (const R of regs) if (R.weight.has(s.id) && (!best || R.weight.get(s.id) > best.weight.get(s.id))) best = R;
    return best || regs[regs.length - 1];
  });
  for (let i = para.length - 2; i >= 0; i--) if (isBullet(para[i])) of[i] = of[i + 1];      // (a bullet goes where its words go)
  para.forEach((s, i) => of[i]?.sents.push(s));
  const out = regs.filter((R) => R.sents.length);
  out.forEach((R, i) => { R.first = i === 0; });            // false: continues from another column
  return out;
}

// Book pages separate paragraphs by indents only. Consecutive paragraphs that follow each
// other in the same column are typeset in one box: one font size for the whole column, and
// each paragraph starts on a new line with a first-line indent.
function flowsOf(paras, p) {
  const flows = [];
  const setIn = (d, lh) => d > 0.4 * lh && d < 3.2 * lh, many = (F) => F.parts.some((P) => P.lines.length > 1);
  for (const para of paras) for (const R of regionsOf(para, p)) {
    const F = flows[flows.length - 1];
    R.head = R.sents.every((s) => s.h);                     // headings get their own box
    // a list (one item per line, "8 磅 盐 / 2 磅 糖") gets its own box too: its short lines are
    // ragged, not text wrapped around a picture, and it is not indented like a paragraph
    R.list = R.sents.length > 1 && R.sents.slice(1).every((s) => s.nl);
    // centred text (a quotation): lines of different lengths around one centre line; the next
    // paragraph is part of it if it is centred on the same line
    const centredWith = F && centred(F.parts.flatMap((P) => P.lines), F.lh)
      && Math.abs((R.x0 + R.x1) / 2 - (F.x0 + F.x1) / 2) < 0.6 * F.lh;
    // (talk: a paragraph of one line, ending short, is of the same column all the same, where it is set in as paragraphs are; each such
    // line had a box and a size of its own, 34 px between 37 and 40, and the pages of a novel full of them were all set small)
    const talk = F && many(F) && setIn(R.lines[0].x - F.x0, F.lh) && R.x0 >= F.x0 - 0.3 * F.lh && R.x1 <= F.x1 + 0.5 * F.lh;
    const same = F && !R.head && !F.head && !R.list && !F.list && Math.abs(R.lh - F.lh) < 0.15 * F.lh
      && (centredWith || talk || (Math.abs(R.x0 - F.x0) < 1.5 * F.lh && Math.abs(R.x1 - F.x1) < 3 * F.lh))
      && R.y0 >= F.y1 - 0.6 * F.lh && R.y0 - F.y1 < 1.6 * F.lh;
    if (same) {
      F.x0 = Math.min(F.x0, R.x0); F.x1 = Math.max(F.x1, R.x1); F.y1 = Math.max(F.y1, R.y1);
      F.parts.push(R);
    } else flows.push({ x0: R.x0, y0: R.y0, x1: R.x1, y1: R.y1, lh: R.lh, parts: [R], head: R.head, list: R.list });
  }
  // (and the lines over the first longer paragraph: talk, or the end of what the page before broke off)
  for (let k = flows.length - 2; k >= 0; k--) {
    const A = flows[k], B = flows[k + 1], lh = B.lh, x = B.parts[0].lines[0].x;
    if (A.head || B.head || A.list || B.list || many(A) || !many(B) || Math.abs(A.lh - lh) >= 0.15 * lh) continue;
    if (B.y0 < A.y1 - 0.6 * lh || B.y0 - A.y1 >= 1.6 * lh || A.x1 > B.x1 + 0.5 * lh || !setIn(x - B.x0, lh)) continue;
    if (Math.abs(A.x0 - x) > 0.35 * lh && Math.abs(A.x0 - B.x0) > 0.3 * lh) continue;
    flows.splice(k, 2, { ...B, x0: Math.min(A.x0, B.x0), y0: A.y0, parts: [...A.parts, ...B.parts] });
  }
  for (const F of flows) F.centred = !F.head && !F.list && centred(F.parts.flatMap((P) => P.lines), F.lh);
  return flows;
}
// 3+ lines whose left edges differ (by more than a first-line indent) but whose centres agree
function centred(lines, lh) {
  if (lines.length < 5) return false;
  // (both edges ragged: text set beside a big step number has its left edge shifted but a
  // straight right edge)
  const xs = lines.map((l) => l.x), xe = lines.map((l) => l.x + l.w), cs = lines.map((l) => l.x + l.w / 2);
  const range = (a) => Math.max(...a) - Math.min(...a);
  return range(xs) > 1.5 * lh && range(xe) > 1.5 * lh && range(cs) < 0.8 * lh;
}
const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] || 10;

async function renderLayout(sh, d, p, token, frameJob = null) {
  if (d.native) return renderSide(sh, d, p, 1);        // (printed: the right page where the translation goes)
  if (d.kind === 'pdf') {
    const img = new Image(); img.src = pageSrc(d, p, true); img.alt = '';
    img.onerror = () => { img.hidden = true; };         // (the book in the cloud: its paper goes without the page's pictures, not with a broken one's sign)
    sh.append(img);
  } else {
    await (frameJob || pageFrame(sh, d, true));
    if (token !== S.token) return;
  }
  const layer = pageLayer(null, d);
  const own = (s) => s.cell || S.rot.has(fid(p, s.id));      // placed one by one, not flowed
  const cols = tableColumns(d.paras, p);
  for (const para of d.paras) for (const s of para) if (s.box) placeCell(layer, s, p, d); else if (own(s)) placeOwn(layer, s, p, cols.get(s));
  const flowParas = d.paras.map((para) => para.filter((s) => !own(s))).filter((para) => para.length);
  // big step numbers ("1" two lines tall): the text beside them wraps around, as in the book
  const drops = flowParas.filter((para) => para.length === 1 && /^\d{1,2}$/.test(para[0].en))
    .flatMap((para) => S.boxes.get(fid(p, para[0].id)) || []);
  for (const F of flowsOf(flowParas, p)) {
    const el = document.createElement('div');
    el.className = 'tbox' + (F.head ? ' head' : '');
    const padX = F.lh * 0.15;
    // (room in the margin for a bullet to hang in)
    const hang = F.parts.some((R) => R.sents.some(isBullet)) ? F.lh * 1.6 : 0;
    Object.assign(el.style, {
      left: `${F.x0 - padX - hang}px`, top: `${F.y0}px`, paddingLeft: hang ? `${hang}px` : '',
      width: `${F.x1 - F.x0 + 2 * padX + hang}px`, height: `${F.y1 - F.y0 + F.lh * 0.25}px`,
    });
    if (F.parts.some((R) => R.sents.some(hasItems))) {     // (as far in as the items of the list that are paragraphs, or as these booklets set them)
      const inn = F.parts.filter((R) => setInAs(R, F)).map((R) => R.x0 - F.x0);
      el.style.setProperty('--in', `${(inn.length ? median(inn) : 0.0271 * d.width).toFixed(2)}px`);
    }
    let dropped = false;
    for (const b of drops) {
      // a number at the flow's top-left corner, taller than one of its lines
      if (b.h > 1.5 * F.lh && b.x <= F.x0 + F.lh && b.x + b.w > F.x0 && b.y < F.y0 + F.lh && b.y + b.h > F.y0) {
        const f = document.createElement('div');
        f.className = 'shape';
        Object.assign(f.style, { float: 'left', width: `${b.x + b.w - F.x0 + padX + 0.2 * F.lh}px`,
          height: `${b.y + b.h - F.y0}px` });
        el.append(f);
        dropped = true;
      }
    }
    if (dropped) F.centred = false;                       // a step's text beside its number
    if (F.centred) el.style.textAlign = 'center';
    else if (!F.head && !F.list) contour(el, F, padX, dropped);
    F.parts.forEach((R, i) => {
      // indent a paragraph's first line, except a lone block (heading, caption) and the first paragraph
      // of a column, unless the book itself sets that in from its other lines
      const own0 = R.lines[0].x - F.x0 > 0.4 * F.lh && R.lines[0].x - F.x0 < 3.2 * F.lh && F.parts.some((P) => P.lines.length > 1 && P.lines.slice(1).every((l) => l.x - F.x0 < 0.3 * F.lh));
      let tp = document.createElement('div');
      tp.className = 'tp' + (R.first && (i > 0 || own0) && !F.head && !F.centred ? ' indent' : '');
      for (const s of R.sents) {
        // (a bulleted item: its own paragraph, the bullet hung out in the margin as the page prints it)
        if (isBullet(s) && !F.centred) {
          if (tp.childNodes.length) { el.append(tp); tp = document.createElement('div'); }
          tp.className = 'tp hang';
          // (as far in as its own words begin, whether the item is a paragraph or follows its list's opening words in theirs)
          const its = R.sents[R.sents.indexOf(s) + 1], x = its && S.boxes.get(fid(p, its.id))?.[0]?.x - F.x0;
          const inn = x > 0.3 * F.lh && x < 4 * F.lh ? x : setInAs(R, F) ? R.x0 - F.x0 : 0;
          if (inn) tp.style.paddingLeft = `${inn}px`;
        } else if (s.nl && tp.childNodes.length) tp.append(document.createElement('br'));   // list item
        const span = sentSpan(s, p), run = runIn(R, s, p);
        if (run === 'line') { tp.classList.remove('indent'); if (i) tp.classList.add('headed'); span.classList.add('over'); }
        else if (run) span.classList.add('runin');
        tp.append(span);
      }
      el.append(tp);
    });
    layer.append(el);
    S.placed.push({ el, lh: F.lh, em: typeOf(F.parts.flatMap((R) => R.sents), p), head: F.head, x0: F.x0, y0: F.y0, x1: F.x1, y1: F.y1, p,
      nlines: F.parts.reduce((n, R) => n + R.lines.length, 0) });
  }
  sh.append(layer);
}

// A paragraph's first words in bold or italics, its heading: on a line of their own as the book has them ('line'), or before the text on the
// same one, with nothing between them but the change of type ('run': a space is left there). Set straight on, the two were one sentence
function runIn(R, s, p) {
  const next = R.sents[1];
  if (s !== R.sents[0] || !R.first || R.head || !next || !(s.b || s.i) || next.b || next.i || isBullet(s) || s.nl || next.nl || !s.zh || /^\s*[\p{P}]/u.test(next.zh)) return '';
  const a = (S.boxes.get(fid(p, s.id)) || []).at(-1), b = S.boxes.get(fid(p, next.id))?.[0];
  if (!a || !b) return '';
  if (Math.abs(b.y - a.y) < 0.6 * a.h) return /[\p{P}\s]$/u.test(s.zh) ? '' : 'run';
  // (a line it does not fill, the text beginning at the left again)
  const right = Math.max(...R.lines.map((l) => l.x + l.w));
  return b.y > a.y && a.x + a.w < right - 1.5 * a.h && b.x < a.x + a.w && b.x - R.x0 < 1.5 * a.h ? 'line' : '';
}

// (a bulleted item set in from the column it is in: by its own margin, all its lines alike. By the outline of the original's lines, below, its first
// lines, the Chinese being shorter and so higher up, stood out to the left and the rest were set in)
const setInAs = (R, F) => !F.centred && R.sents.some(isBullet) && R.x0 - F.x0 > 0.3 * F.lh;

// Text set around a picture: the original lines start/end at different x on different
// heights (a diagonal edge, an inset corner). Two invisible floats shaped like the original's
// left and right margins (CSS shape-outside) make the Chinese follow the same outline.
// Normal ragged lines are ignored: each line's margin is the smallest of itself and its
// neighbours (so a first-line indent or a short last line doesn't carve a notch), and
// insets under ~1 line height count as none.
function contour(el, F, padX, skipLeft = false) {
  const lines = F.parts.flatMap((R) => R.lines).sort((a, b) => a.y - b.y);
  if (lines.length < 3) return;
  const W = F.x1 - F.x0, H = F.y1 - F.y0 + F.lh * 0.25, min = F.lh * 1.1;
  const band = (i, f) => Math.min(...[i - 1, i, i + 1].filter((j) => j >= 0 && j < lines.length).map((j) => f(lines[j])));
  const own = new Map(F.parts.filter((R) => setInAs(R, F)).flatMap((R) => R.lines.map((l) => [l, R.x0])));
  // (a list: the last line of an item ends where its words do, and says nothing of a picture beside it. Taken for one, "固定（尤其为磷元素）"
  // was set four characters wide. It has the margin of the nearest lines that go on, above it and below; none where there are none)
  const sent = new Map(F.parts.flatMap((R) => R.sents).map((s) => [s.id, s]));
  const listed = [...sent.values()].some((s) => isBullet(s) || hasItems(s) || /\S\s\?\s+\S/.test(s.en)), many = (l) => { const s = sent.get(l.parts[0].id); return !!s && (hasItems(s) || /\S\s\?\s+\S/.test(s.en)); };
  const starts = (l) => !l || isBullet(sent.get(l.parts[0].id) || { en: '?' }) || (many(l) && l.x - F.x0 < 0.6 * F.lh);
  const right = lines.map((l) => F.x1 - (l.x + l.w));
  if (listed) {
    const goes = lines.map((_, i) => !starts(lines[i + 1])), raw = right.slice();
    const near = (i, d) => { for (let j = i + d; j >= 0 && j < lines.length; j += d) if (goes[j]) return raw[j]; return Infinity; };
    goes.forEach((g, i) => { if (!g) { const m = Math.min(near(i, -1), near(i, 1)); right[i] = m === Infinity ? 0 : Math.min(raw[i], m); } });
  }
  const at = new Map(lines.map((l, i) => [l, right[i]]));
  const L = lines.map((_, i) => band(i, (l) => ((listed || many(l)) && l.x - F.x0 < 2 * F.lh ? 0 : l.x - (own.get(l) ?? F.x0))));
  const R = lines.map((_, i) => band(i, (l) => at.get(l)));
  for (const [side, inset] of [['left', L], ['right', R]]) {
    if (side === 'left' && skipLeft) continue;             // a big step number already shapes it
    const ins = inset.map((v) => (v > min ? v : 0));
    const max = Math.max(...ins);
    if (max <= 0) continue;
    // staircase polygon in the float's own box (width = deepest inset); a band reaches from
    // halfway to the previous line to halfway to the next one
    const pts = [];
    lines.forEach((l, i) => {
      const top = i ? (lines[i - 1].y + lines[i - 1].h + l.y) / 2 - F.y0 : 0;
      const bot = i < lines.length - 1 ? (l.y + l.h + lines[i + 1].y) / 2 - F.y0 : H;
      const x = side === 'left' ? (ins[i] ? ins[i] + padX : 0) : max - ins[i];
      pts.push([x, top], [x, bot]);
    });
    const edge = side === 'left' ? 0 : max;
    const poly = [[edge, 0], ...pts, [edge, H]].map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',');
    const f = document.createElement('div');
    f.className = 'shape';
    Object.assign(f.style, { float: side, width: `${max + padX}px`, height: `${H}px`, shapeOutside: `polygon(${poly})` });
    el.append(f);
  }
}

// Table cells: each paragraph of cells is one column, consecutive ones one table. A cell's box
// is as wide as its column (up to the next column), not just its own English text: "5 roots" is
// narrow, "5. 根类作物" would shrink to fit it. Returns sentence -> { table, x0, x1 }.
function tableColumns(paras, p) {
  const out = new Map();
  let table = 0, prevCell = false;
  const cols = [];
  for (const para of paras) {
    const cells = para.filter((s) => s.cell && !s.box);
    if (!cells.length) { if (prevCell) table++; prevCell = false; continue; }
    prevCell = true;
    const bs = cells.flatMap((s) => S.boxes.get(fid(p, s.id)) || []);
    if (!bs.length) continue;
    const c = { table: `${p}:${table}`, x0: Math.min(...bs.map((b) => b.x)), x1: Math.max(...bs.map((b) => b.x + b.w)),
      lh: median(bs.map((b) => b.h)), cells };
    cols.push(c);
  }
  // the last column may reach the right edge of the text column it sits in (the median right
  // end of prose lines that span it)
  const prose = paras.flat().filter((s) => !s.cell).flatMap((s) => S.boxes.get(fid(p, s.id)) || []);
  for (const c of cols) {
    const right = cols.filter((o) => o.table === c.table && o.x0 > c.x0 + c.lh).map((o) => o.x0 - 1.0 * c.lh);
    const spans = prose.filter((b) => b.x <= c.x0 + c.lh && b.x + b.w >= c.x1 && b.x + b.w - c.x1 < 20 * c.lh);
    const edge = spans.length ? median(spans.map((b) => b.x + b.w)) : c.x1;
    const col = { table: c.table, x0: c.x0, x1: right.length ? Math.max(c.x1, Math.min(...right)) : Math.max(c.x1, edge) };
    for (const s of c.cells) out.set(s, col);
  }
  return out;
}

// A cell of a table found again (tables.js): where the original's stands, with the room it has there; all of a table are set together (fitGrids)
function placeCell(layer, s, p, d) {
  const boxes = S.boxes.get(fid(p, s.id));
  if (!boxes?.length) return;
  const el = document.createElement('div'), lh = median(boxes.map((b) => b.h)), [x, y, w, h] = [s.box[0] * d.width, s.box[1] * d.height, s.box[2] * d.width, s.box[3] * d.height];
  el.className = 'tbox own grid' + (s.h && !s.b ? ' gb' : '');
  // (figures that share their right edge, or their middle: held there)
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)), out = 0.8 * lh, [left, width] = s.al === 'r' ? [x - 2 * out, x1 - x + 2 * out] : s.al === 'c' ? [x - out, x1 - x + 2 * out] : [x, w];
  Object.assign(el.style, { left: `${left}px`, top: `${y}px`, width: `${width}px`, textAlign: { r: 'right', c: 'center' }[s.al] || 'left' });
  el.append(sentSpan(s, p));
  layer.append(el);
  S.placed.push({ el, lh, own: true, grid: `${p}:${s.tb}`, W: width, H: h, y, mid: boxes[0].y + boxes[0].h / 2, em: typeOf([s], p) });
}
// The size of the type a text is set in, by how wide its lines are for the letters in them. (The height of its boxes says little: that is each cut's own,
// the italics' a fifth more than the roman's of the same size, and by it a paragraph of one page was taken for larger type than the next)
function typeOf(sents, p) {
  let w = 0, t = 0;
  for (const s of sents) {
    const bs = S.boxes.get(fid(p, s.id));
    if (!bs?.length || isBullet(s) || !s.en) continue;
    w += bs.reduce((a, b) => a + b.w, 0); t += Tables.wide(s.en) - 278 * (bs.length - 1);
  }
  return t > 2000 ? 1000 * w / t : 0;
}

// A table cell or a rotated label: one box exactly where the original sits.
function placeOwn(layer, s, p, col) {
  const f = fid(p, s.id), boxes = S.boxes.get(f);
  if (!boxes || !boxes.length) return;
  const el = document.createElement('div');
  el.className = 'tbox own' + (s.h ? ' head' : '') + (col ? ' cell' : '');
  const r = S.rot.get(f);
  let lh;
  if (r) {                                                   // same size, same angle, same centre
    lh = r.h;
    Object.assign(el.style, { left: `${r.cx - r.w / 2}px`, top: `${r.cy - r.h * 0.6}px`, width: `${r.w}px`,
      height: `${r.h * 1.2}px`, transform: `rotate(${r.deg}deg)`, transformOrigin: '50% 50%', textAlign: 'center' });
  } else {
    let x0 = Math.min(...boxes.map((b) => b.x)), x1 = Math.max(...boxes.map((b) => b.x + b.w));
    // height from the text itself: the raised, smaller numerator of "1⁄2" would reach into the row above
    const hmax = Math.max(...boxes.map((b) => b.h)), main = boxes.filter((b) => b.h >= 0.8 * hmax);
    const y0 = Math.min(...main.map((b) => b.y)), y1 = Math.max(...main.map((b) => b.y + b.h));
    if (col) { x0 = Math.min(x0, col.x0); x1 = Math.max(x1, col.x1); }
    lh = median(main.map((b) => b.h));
    const padX = lh * 0.1;
    Object.assign(el.style, { left: `${x0 - padX}px`, top: `${y0}px`, width: `${x1 - x0 + 2 * padX}px`,
      height: `${y1 - y0 + lh * 0.25}px`, textAlign: 'left' });
  }
  el.append(sentSpan(s, p));
  layer.append(el);
  S.placed.push({ el, lh, own: true, table: col && col.table });
}

// Fill each box from the paragraph's first to its last line: the largest font that
// fits, then spread the remaining height over the line spacing.
// The fitted sizes of a unit, kept for the session: turning back to a page (or forth again)
// puts them back without measuring. Keyed by the unit, its scale, the settings and its text.
const FITS = new Map();
function fitKey() {
  return [S.book.id, S.ui, S.k.toFixed(4), JSON.stringify(pageLook()), localStorage.getItem('zhFont'), S.placed.map((q) => q.el.textContent.length).join(',')].join('|');
}
function fitAll() {
  if (!S.book || !S.placed.length) { fitAllNow(); return setByHand(); }
  const key = fitKey(), hit = FITS.get(key);
  let fitData;
  if (hit && hit.length === S.placed.length) {
    S.placed.forEach((q, i) => { q.el.style.cssText = hit[i][0]; q.el.className = hit[i][1]; });
    fitData = hit;
  } else {
    fitAllNow();
    setByHand();
    fitData = S.placed.map((q) => [q.el.style.cssText, q.el.className]);
    FITS.set(key, fitData);
    if (FITS.size > 60) FITS.delete(FITS.keys().next().value);
  }
  // the picture of this page for the turn is set in these sizes, not fitted again (faces.py)
  const fk = `${S.book.id}|${S.ui}`;
  S.fitOf = S.fitOf || new Map();
  S.fitJson = S.fitJson || new Map();
  S.fitOf.set(fk, fitData);
  const fj = JSON.stringify(fitData);
  S.fitJson.set(fk, fj.length < 40000 ? fj : '');
  if (S.fitOf.size > 20) {
    const oldK = S.fitOf.keys().next().value;
    S.fitOf.delete(oldK); S.fitJson.delete(oldK);
  }
}
// Type set by hand, not by machine: each block of the translation sits a hair off true, a
// fraction of a degree and of a pixel, as composed lines on an old page do (the same every time
// for the same block). Too little to notice while reading.
function setByHand() {
  if (!isBook() || !S.placed.length) return;
  const longs = S.placed.map((q) => q.el.offsetWidth > 120);        // read all widths before style writes
  for (let i = 0; i < S.placed.length; i++) {
    const q = S.placed[i];
    const h = Parchment.hash(`${S.ui}:${i}:${q.el.textContent.slice(0, 24)}`);
    const u = (k) => (((h >>> k) & 255) / 255 - .5) * 2;          // -1 .. 1
    // (a table's rows are ruled: hardly at all there)
    const less = q.grid ? .3 : 1;
    q.el.style.rotate = `${(u(0) * less * (longs[i] ? .22 : .5)).toFixed(3)}deg`;
    q.el.style.translate = `${(u(8) * less * .5).toFixed(2)}px ${(u(16) * less * .45).toFixed(2)}px`;
  }
}

// How large the translation is set, of the type of the original: a Chinese page holds the same words in a third of the letters, and fills a page of
// ordinary leading at about this. No larger where there is more room, so that all pages of a book are in one size: only the lines are wider apart
const SET = 1.2, LEAD = 1.62;
function fitAllNow() {
  // Columns of body text fill their column, up to SET; captions and small print by their own type; headings fill their box (and are enlarged below).
  // A heading is not set larger than its own line either: "HARVESTING FROM / COMPOST" is two
  // lines in English and one in Chinese, and would come out twice the size of the headings
  // beside it (real headings are brought up to the body size below)
  if (!S.placed.length) return;
  for (const q of S.placed) q._tlen = q.el.textContent.length;
  // the page's body type: what most of its words are set in
  const flows = S.placed.filter((q) => !q.head && !q.own);
  const most = (f) => { const v = flows.filter(f).sort((a, b) => f(a) - f(b)), all = v.reduce((n, q) => n + q._tlen, 0); let n = 0; for (const q of v) if ((n += q._tlen) >= all / 2) return f(q); return 0; };
  const bodyLh = most((q) => q.lh), bodyEm = most((q) => q.em), ofBody = (q) => !q.head && !q.own && !q.table && (q.em && bodyEm ? Math.abs(q.em - bodyEm) < (q._tlen > 90 ? 0.1 : 0.16) * bodyEm : Math.abs(q.lh - bodyLh) < 0.15 * bodyLh);
  const phase1 = [];
  for (const q of S.placed) {
    if (q.grid) continue;                                   // (a table's cells: fitGrids)
    if (!q.own) { q.el.style.height = `${q.y1 - q.y0 + q.lh * 0.25}px`; q.el.style.top = `${q.y0}px`; }   // (headRoom may have cut it, roomBelow grown it, apart moved it)
    // (a heading is one line, unless it is too long for that and had more in the original)
    if (q.head) q.el.classList.toggle('wrap', q.nlines > 1 && zhWide(q.el) * 0.9 * q.lh > q.el.clientWidth);
    phase1.push({ el: q.el, lh: q.lh, maxScale: q.head ? 1.1 : q.own ? 2.5 : (ofBody(q) && bodyEm ? bodyEm : q.em || 0.8 * q.lh) * SET / q.lh, n: q._tlen });
  }
  fitBoxes(phase1);
  // headings: bold and at least 15% larger than the page's body text (their own line box is
  // often smaller than the body's, e.g. small caps), allowed to spill out of their box
  const bodies = flows.filter((q) => q._tlen > 40);
  const body = most((q) => (q._tlen > 40 && ofBody(q) ? parseFloat(q.el.style.fontSize) : 0)) || median(bodies.map((q) => parseFloat(q.el.style.fontSize)));
  // the paragraphs in the body type: one that found room for more is held to the size most are in, one in a tight place grows into the white under it
  if (bodies.length) {
    const toSpread = [], toGrow = [];
    for (const q of S.placed) {
      const f = parseFloat(q.el.style.fontSize);
      if (!ofBody(q)) continue;
      if (f > 1.01 * body) toSpread.push({ el: q.el, f: body });
      else if (f < 0.97 * body) toGrow.push(q);
    }
    const growH = toGrow.length ? toGrow.map((q) => q.el.offsetHeight + roomBelow(q)) : null;
    if (toSpread.length) {
      for (const s of toSpread) s.el.style.fontSize = `${s.f}px`;
      spreadBoxes(toSpread);
    }
    if (toGrow.length) {
      const items = new Array(toGrow.length);
      for (let i = 0; i < toGrow.length; i++) {
        const q = toGrow[i];
        q.el.style.height = `${growH[i]}px`;
        items[i] = { el: q.el, lh: q.lh, maxScale: body / q.lh, n: q._tlen };
      }
      fitBoxes(items);
    }
    // ... and then all of them in one size, as a page is composed: the smallest, where that takes no more than a seventh off the others
    // (a block in a tighter place than that keeps its own); the lines of each spread over its box, but no block half as open again as another
    const same = S.placed.filter(ofBody);
    const sizeOf = (q) => parseFloat(q.el.style.fontSize), top = Math.max(...same.map(sizeOf));
    const even = same.filter((q) => sizeOf(q) >= 0.86 * top);
    if (even.length > 1) {
      const f = Math.min(...even.map(sizeOf));
      for (const q of even) q.el.style.fontSize = `${f}px`;
      spreadBoxes(even.map((q) => ({ el: q.el, f })));
      const leads = even.map((q) => (q.el.style.lineHeight.endsWith('px') ? parseFloat(q.el.style.lineHeight) : 0)), least = Math.min(...leads.filter(Boolean));
      even.forEach((q, i) => { if (leads[i] > 1.12 * least) q.el.style.lineHeight = `${1.12 * least}px`; });
    }
  }
  // a table is set in one size: its smallest fitted cell, and no larger than the body text
  // (a short cell such as "2. 土豆" would otherwise grow to fill its line box)
  const tables = new Map();
  for (const q of S.placed) if (q.table) (tables.get(q.table) || tables.set(q.table, []).get(q.table)).push(q);
  for (const qs of tables.values()) {
    let f = Math.min(...qs.map((q) => parseFloat(q.el.style.fontSize)));
    if (bodies.length) f = Math.min(f, body);          // (median() of nothing is a 10px default)
    for (const q of qs) { q.el.style.fontSize = `${f}px`; q.el.style.lineHeight = '1.3'; }
  }
  // a real heading heads a text column: body text starts right below it, same left edge
  // (diagram labels and captions don't, and stay as they are)
  const heads = (q) => bodies.some((b) => b.p === q.p && Math.abs(b.x0 - q.x0) < 1.5 * b.lh
    && b.y0 >= q.y1 - 0.5 * b.lh && b.y0 - q.y1 < 3.5 * Math.max(q.lh, b.lh));
  const headQs = [];
  for (const q of S.placed) {
    if (q.head && q.lh >= 0.88 * bodyLh && !q.el.classList.contains('wrap') && heads(q)) {
      const f = parseFloat(q.el.style.fontSize);
      if (body && f < body * PREFS.headScale) {
        q.el.style.fontSize = `${body * PREFS.headScale}px`;
        q.el.style.lineHeight = '1.25';
        q.el.classList.add('overflow');
      }
    }
    if (q.head && !q.own) headQs.push(q);
  }
  if (headQs.length) headRooms(headQs, body);
  fitGrids(bodies.length ? body : Infinity);
  setApart();
}

// how wide a block's translation is on one line, in its own size
function zhWide(el) { let n = 0; for (const z of el.querySelectorAll('.zh')) for (const c of z.textContent) n += c > '\u2e80' ? 1 : 0.52; return n; }

// The tables found again (tables.js), each in one size: as large as its type is in the original, beside the body's, or a little less where that is what
// its cells have room for; a cell too long for its line goes on under it as far as the next one, and only what will not do so is set smaller by itself.
// The first line of each on the original's, so that the rows are rows.
function fitGrids(body) {
  const G = new Map();
  for (const q of S.placed) if (q.grid) (G.get(q.grid) || G.set(q.grid, []).get(q.grid)).push(q);
  const lead = 1.2;
  for (const qs of G.values()) {
    const em = median(qs.map((q) => q.em).filter(Boolean)) || 0.8 * median(qs.map((q) => q.lh)), full = Math.min(body, SET * em);
    const set = (list, f) => {
      for (const q of list) { q.f = f; q.el.style.fontSize = `${f}px`; q.el.classList.remove('wrap'); }
      const long = list.filter((q) => q.el.scrollWidth > q.W + 1);
      for (const q of long) q.el.classList.add('wrap');
      return long.filter((q) => q.el.offsetHeight > q.y + q.H - (q.mid - lead * f / 2) + 0.15 * f || q.el.scrollWidth > q.W + 1);
    };
    let f = full, bad = qs;
    for (const k of [1, 0.94, 0.88, 0.82]) { f = full * k; bad = set(qs, f); if (bad.length <= 0.05 * qs.length) break; }
    for (let k = 0.92; bad.length && k > 0.6; k -= 0.08) bad = set(bad, f * k);
    for (const q of qs) q.el.style.top = `${q.mid - lead * q.f / 2}px`;
    // (a cell gone on under its line, over the words of another that has come out longer than its original: the first in less height, or both smaller)
    for (let turn = 0; turn < 3; turn++) {
      const B = qs.map((q) => { const w = q.el.classList.contains('wrap') ? q.W : q.el.firstElementChild.offsetWidth, x = q.el.offsetLeft + (q.el.style.textAlign === 'right' ? q.W - w : q.el.style.textAlign === 'center' ? (q.W - w) / 2 : 0), y = q.mid - lead * q.f / 2; return { q, x, y, r: x + w, b: y + q.el.offsetHeight }; });
      const over = new Set();
      for (const a of B) for (const b of B) if (a !== b && a.x < b.r - 1 && b.x < a.r - 1 && a.y < b.y - 1 && a.b > b.y + 0.25 * b.q.f) { over.add(a.q); if (b.x < a.x) over.add(b.q); }
      if (!over.size) break;
      for (const q of over) { q.f *= 0.88; q.el.style.fontSize = `${q.f}px`; q.el.style.top = `${q.mid - lead * q.f / 2}px`; }
    }
  }
}

// No words lie on others. In a scanned book the boxes of two paragraphs often reach into each other (a line's box as high as its tallest
// letter, a step's number in it), and the last line of one was set over the first of the next: that one goes down as far as its own box and
// a little white under it allow, the first goes up, and only what is left is taken off their size. A heading on one line, too long for its
// column, ends before the words of the next column.
function setApart() {
  const B = [], page = new Map();
  for (const q of S.placed) {
    const a = q.el.querySelector('.tp'), z = lastTpOf(q.el);
    if (!a || !z) continue;
    const f = parseFloat(q.el.style.fontSize), l = q.el.style.lineHeight, lead = l.endsWith('px') ? parseFloat(l) : f * (parseFloat(l) || 1.32), blank = (lead - f) / 2;
    const top = q.el.offsetTop, x0 = q.x0 ?? q.el.offsetLeft, x1 = Math.max(q.x1 ?? 0, x0 + (q.head ? q.el.scrollWidth : q.own ? q.el.offsetWidth : 0));
    B.push({ q, f, lead, x0, x1, y0: top + a.offsetTop + blank, y1: top + z.offsetTop + z.offsetHeight - blank, end: q.y1 ?? 0, layer: q.el.parentNode, dy: 0, k: 1 });
  }
  for (const b of B) (page.get(b.layer) || page.set(b.layer, []).get(b.layer)).push(b);
  const gap = (a, b) => 0.12 * Math.min(a.f, b.f), across = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 4;
  for (const qs of page.values()) {
    qs.sort((a, b) => a.y0 - b.y0);
    for (const a of qs) {                                  // a heading that runs on into the next column
      if (!a.q.head || a.x1 <= a.q.x1 + 2) continue;
      let to = Infinity;
      for (const b of qs) if (b !== a && b.x0 > a.x0 + 0.5 * (a.q.x1 - a.x0) && b.y0 < a.y1 && b.y1 > a.y0) to = Math.min(to, b.x0 - 0.4 * a.f);
      if (a.x1 > to) { a.k = Math.max(0.75, (to - a.x0) / (a.x1 - a.x0)); a.x1 = a.x0 + (a.x1 - a.x0) * a.k; a.y0 = a.y1 - (a.y1 - a.y0) * a.k; }
    }
    for (let i = 0; i < qs.length; i++) for (let j = i + 1; j < qs.length; j++) {
      const a = qs[i], b = qs[j];
      if (a.q.own || b.q.own || !across(a, b) || b.y0 + b.y1 <= a.y0 + a.y1) continue;
      let over = a.y1 + gap(a, b) - b.y0;
      if (over <= 0 || over > 0.6 * (a.y1 - a.y0) + a.lead) continue;
      let down = Math.max(0, b.end - b.y1) + 0.6 * b.lead, up = 0.6 * a.lead;
      for (const c of qs) {
        if (c !== b && c !== a && c.y0 > b.y0 && across(b, c)) down = Math.min(down, c.y0 - b.y1 - gap(b, c));
        if (c !== a && c !== b && c.y0 < a.y0 && across(a, c)) up = Math.min(up, a.y0 - c.y1 - gap(a, c));
      }
      down = Math.max(0, Math.min(over, down)); over -= down; b.dy += down; b.y0 += down; b.y1 += down;
      up = Math.max(0, Math.min(over, up)); over -= up; a.dy -= up; a.y0 -= up; a.y1 -= up;
      if (over > 0.5) {
        const m = a.q.head ? b : a, h = m.y1 - m.y0, k = Math.max(0.82, 1 - over / h);
        if (m === a) m.y1 = m.y0 + h * k; else { m.dy += h * (1 - k); m.y0 = m.y1 - h * k; }
        m.k *= k;
      }
    }
  }
  for (const { q, f, lead, dy, k } of B) {
    if (k < 1) { q.el.style.fontSize = `${f * k}px`; if (q.el.style.lineHeight.endsWith('px')) q.el.style.lineHeight = `${lead * k}px`; }
    if (dy) q.el.style.top = `${q.y0 + dy}px`;
  }
}

// The white under a block of the translation, up to a line of it: as far as the next block in its
// column, never further (what is under a block may be a picture, which has no box here).
function roomBelow(q) {
  if (q.y0 === undefined) return 0;
  let free = q.lh;
  for (const o of S.placed) {
    if (o === q || o.el.parentNode !== q.el.parentNode) continue;
    const a = o.x0 ?? o.el.offsetLeft, c = o.x1 ?? a + o.el.offsetWidth, b = o.y0 ?? o.el.offsetTop;
    if (a >= q.x1 || c <= q.x0 || b <= q.y0 + 0.5 * q.lh) continue;
    free = Math.min(free, b - (q.y0 + q.el.offsetHeight) - 0.15 * q.lh);
  }
  return Math.max(0, free);
}

// A heading's line box often reaches into the text it heads (it is larger than its original line,
// or enlarged, growing upward from a quarter line below its box: CSS .head.overflow): its bottom no
// lower than the next block's top then, set upward, and smaller if the block above leaves no room.
function headRoomPlan(q, body) {
  const el = q.el, size = parseFloat(el.style.fontSize);
  const textH = () => {
    let h = 0;
    for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (c.classList.contains('tp')) h += c.offsetHeight;
    return h;
  };
  const box = (o) => (o.y0 === undefined
    ? [o.el.offsetLeft, o.el.offsetTop, o.el.offsetLeft + o.el.offsetWidth, o.el.offsetTop + o.el.offsetHeight]
    : [o.x0, o.y0, o.x1, o.y1]);
  const x1 = Math.max(q.x1, q.x0 + el.scrollWidth);
  let above = -Infinity, below = Infinity;
  for (const o of S.placed) {
    if (o === q || o.el.parentNode !== el.parentNode) continue;
    const [a, b, c, d] = box(o);
    if (a >= x1 || c <= q.x0) continue;                     // another column
    if (b > q.y0 + 0.5 * q.lh) below = Math.min(below, b);
    else if (d < q.y0 + 0.5 * q.lh) above = Math.max(above, d);
  }
  const up = el.classList.contains('overflow');
  let h = -1;
  if (below === Infinity || (up ? q.y1 + 0.25 * q.lh : q.y0 + (h = textH())) <= below + 0.5) return null;
  const bottom = Math.min(q.y1 + 0.25 * q.lh, below);
  if (h < 0) h = textH();
  const nextFs = h > bottom - above ? `${Math.max(Math.min(body || size, size), size * (bottom - above) / h)}px` : null;
  return { el, nextFs, height: `${bottom - q.y0}px` };
}
function headRooms(qs, body) {
  const plans = [];
  for (const q of qs) { const p = headRoomPlan(q, body); if (p) plans.push(p); }
  for (const p of plans) {
    if (p.nextFs) p.el.style.fontSize = p.nextFs;
    p.el.classList.add('overflow');
    p.el.style.height = p.height;
  }
}

function lastTpOf(el) {
  for (let c = el.lastElementChild; c; c = c.previousElementSibling) if (c.classList.contains('tp')) return c;
  return null;
}

// Batched parallel bisection over independent absolutely-positioned .tbox elements:
// mathematically identical per-box steps as serial fitBox(), but reduces forced reflows from O(N*10) to ~10.
function fitBoxes(items) {
  if (!items.length) return;
  for (let i = 0; i < items.length; i++) {
    const el = items[i].el;
    el.classList.remove('overflow');
    el.style.lineHeight = '1.3';
  }
  const states = new Array(items.length), estList = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i], el = it.el;
    const H = el.clientHeight, W = el.clientWidth;
    const lo = it.lh * 0.2, hi = it.lh * (it.maxScale ?? 2.5);
    const n = it.n !== undefined ? it.n : el.textContent.length;
    const st = { el, H, W, lo, hi, est: 0, ok1: false, probe2: 0, mid: 0 };
    if (n && H && W) {
      st.est = Math.min(hi, Math.max(lo, Math.sqrt((W * H) / (n * 1.3))));
      estList.push(st);
    }
    states[i] = st;
  }
  if (estList.length) {
    for (let i = 0; i < estList.length; i++) estList[i].el.style.fontSize = `${estList[i].est}px`;
    for (let i = 0; i < estList.length; i++) {
      const st = estList[i];
      st.ok1 = st.el.scrollHeight <= st.H + 1.5 && st.el.scrollWidth <= st.W + 1.5;
      if (st.ok1) { st.lo = st.est; st.probe2 = Math.min(st.hi, st.est * 1.25); }
      else { st.hi = st.est; st.probe2 = st.est * 0.8; }
    }
    for (let i = 0; i < estList.length; i++) estList[i].el.style.fontSize = `${estList[i].probe2}px`;
    for (let i = 0; i < estList.length; i++) {
      const st = estList[i];
      const ok2 = st.el.scrollHeight <= st.H + 1.5 && st.el.scrollWidth <= st.W + 1.5;
      if (st.ok1) { if (!ok2) st.hi = st.probe2; else st.lo = st.probe2; }
      else { if (ok2) st.lo = st.probe2; else st.hi = st.probe2; }
    }
  }
  let active = [];
  for (let i = 0; i < states.length; i++) if (states[i].hi - states[i].lo > 0.1) active.push(states[i]);
  while (active.length) {
    for (let i = 0; i < active.length; i++) {
      const st = active[i];
      st.mid = (st.lo + st.hi) / 2;
      st.el.style.fontSize = `${st.mid}px`;
    }
    const next = [];
    for (let i = 0; i < active.length; i++) {
      const st = active[i];
      if (st.el.scrollHeight <= st.H + 1.5 && st.el.scrollWidth <= st.W + 1.5) st.lo = st.mid;
      else st.hi = st.mid;
      if (st.hi - st.lo > 0.1) next.push(st);
    }
    active = next;
  }
  for (let i = 0; i < states.length; i++) states[i].el.style.fontSize = `${states[i].lo}px`;
  // Final fit check + spread calculation in the same read pass (lineHeight is already '1.3')
  const overflowed = [], expanded = [];
  for (let i = 0; i < states.length; i++) {
    const st = states[i], el = st.el;
    if (el.scrollHeight > st.H + 1.5 || el.scrollWidth > st.W + 1.5) { overflowed.push(el); continue; }
    const last = lastTpOf(el);
    const textH = last ? last.offsetTop + last.offsetHeight : el.scrollHeight;
    const lines = Math.round(textH / (st.lo * 1.3));
    if (lines > 1) expanded.push({ el, H: st.H, W: st.W, lh: Math.min(st.H / lines, st.lo * LEAD) });
  }
  for (let i = 0; i < overflowed.length; i++) overflowed[i].classList.add('overflow');
  if (expanded.length) {
    for (let i = 0; i < expanded.length; i++) expanded[i].el.style.lineHeight = `${expanded[i].lh}px`;
    const revert = [];
    for (let i = 0; i < expanded.length; i++) {
      const e = expanded[i];
      if (e.el.scrollHeight > e.H + 1.5 || e.el.scrollWidth > e.W + 1.5) revert.push(e.el);
    }
    for (let i = 0; i < revert.length; i++) revert[i].style.lineHeight = '1.3';
  }
}


// Spread the lines of fitted boxes over their height (up to double spacing).
function spreadBoxes(list) {
  if (!list.length) return;
  for (let i = 0; i < list.length; i++) list[i].el.style.lineHeight = '1.3';
  const expanded = [];
  for (let i = 0; i < list.length; i++) {
    const el = list[i].el, f = list[i].f;
    const H = el.clientHeight, W = el.clientWidth;
    // the text's own height: the shape floats (contour, drop numbers) are as tall as the box
    const last = lastTpOf(el);
    const textH = last ? last.offsetTop + last.offsetHeight : el.scrollHeight;
    const lines = Math.round(textH / (f * 1.3));
    if (lines > 1) expanded.push({ el, H, W, lh: Math.min(H / lines, f * LEAD) });
  }
  if (!expanded.length) return;
  for (let i = 0; i < expanded.length; i++) expanded[i].el.style.lineHeight = `${expanded[i].lh}px`;
  const revert = [];
  for (let i = 0; i < expanded.length; i++) {
    const e = expanded[i];
    if (e.el.scrollHeight > e.H + 1.5 || e.el.scrollWidth > e.W + 1.5) revert.push(e.el);
  }
  for (let i = 0; i < revert.length; i++) revert[i].style.lineHeight = '1.3';
}

// ---------------------------------------------------------------- 简 / 繁
// The model translates into Simplified Chinese (it was trained on far more of it); the reader
// can show Traditional Chinese in Hong Kong forms instead (OpenCC cn -> hk: 裏, 着, 麪 ...).
// The converter (1 MB) is loaded the first time it is needed. It keeps every character in
// place (one character for one), so highlights and selections still line up.
let toHant = null;
function loadHant() {
  if (toHant) return Promise.resolve();
  return new Promise((ok, fail) => {
    const sc = document.createElement('script');
    sc.src = 'vendor/opencc-cn2t.js';
    sc.onload = () => { toHant = OpenCC.Converter({ from: 'cn', to: 'hk' }); ok(); };
    sc.onerror = fail;
    document.head.append(sc);
  });
}
function zhOut(t) {
  if (!PREFS.hant || !toHant || !t) return t;
  const h = toHant(t);
  return h.length === t.length ? h : t;      // never shift the text under its highlights
}
async function setHant(on) {
  if (on) {
    $('hant').disabled = true;
    try { await loadHant(); } catch (e) { $('hant').disabled = false; return; }
    $('hant').disabled = false;
  }
  PREFS.hant = on; savePrefs();
  const look = () => { applyChrome(); document.documentElement.lang = on ? 'zh-HK' : 'zh-CN'; };
  if (S.book) rerender(look); else look();
}

// ---------------------------------------------------------------- Chinese font
const FONTS = [
  ['京华老宋体', '"KingHwaOldSong", "京華老宋体", "Songti SC", serif', true],   // regular only
  ['宋体', '"Songti SC", "STSong", serif'],
  ['楷体', '"Kaiti SC", "STKaiti", serif'],
  ['仿宋', '"STFangsong", "FangSong", serif'],
  ['苹方', '"PingFang SC", sans-serif'],
  ['黑体', '"Heiti SC", "STHeiti", sans-serif'],
  ['冬青黑体', '"Hiragino Sans GB", sans-serif'],
  ['圆体', '"Yuanti SC", sans-serif'],
  ['兰亭黑', '"Lantinghei SC", sans-serif'],
  ['翩翩体', '"HanziPen SC", cursive'],
];

let _fontProbeCtx = null, _fontProbeBase = null;
function installed(stack) {          // is the first family installed?
  const first = stack.split(',')[0];
  const probe = '自给自足的意义永和Aa';
  if (!_fontProbeCtx) {
    _fontProbeCtx = document.createElement('canvas').getContext('2d');
    _fontProbeBase = ['monospace', 'serif'].map((fb) => {
      _fontProbeCtx.font = `40px ${fb}`;
      return [fb, _fontProbeCtx.measureText(probe).width];
    });
  }
  for (let i = 0; i < _fontProbeBase.length; i++) {
    const [fb, a] = _fontProbeBase[i];
    _fontProbeCtx.font = `40px ${first}, ${fb}`;
    if (_fontProbeCtx.measureText(probe).width !== a) return true;
  }
  return false;
}

// (probing a font loads it: some 250 ms for all of them at the opening. The one in use is found at once; the list is
// filled when the layout card is opened, or a font a time in quiet moments after)
let fontsAt = 0;
function fontStep(all) {
  const sel = $('font');
  while (fontsAt < FONTS.length) {
    const [name, stack] = FONTS[fontsAt], k = fontsAt++;
    if ([...sel.options].some((o) => o.value === stack) || !installed(stack)) { if (all) continue; break; }
    // (in FONTS' order, the one put in first kept where it belongs)
    const after = [...sel.options].find((o) => FONTS.findIndex((f) => f[1] === o.value) > k);
    const was = sel.value;
    sel.add(new Option(name, stack), after || null);
    sel.value = was;
    if (!all) break;
  }
}
const fontsLater = () => { if (fontsAt < FONTS.length) window.Sched.later(() => { fontStep(false); fontsLater(); }, { key: 'fonts', prio: 9, delay: 300 }); };
function setupFonts() {
  const sel = $('font');
  // 京华老宋体 became the default: a choice saved before that is set aside once
  if (localStorage.getItem('zhFontDefault') !== 'kinghwa') {
    localStorage.removeItem('zhFont');
    localStorage.setItem('zhFontDefault', 'kinghwa');
  }
  const saved = localStorage.getItem('zhFont');
  const first = FONTS.find(([, stack]) => stack === saved && installed(stack)) || FONTS.find(([, stack]) => installed(stack));
  if (first) sel.add(new Option(first[0], first[1]));
  if (!FACE) fontsLater();
  const apply = () => {
    document.documentElement.style.setProperty('--zh-font', sel.value);
    // a font with one weight only: headings and bold text get a stroke instead (no bold face
    // to switch to, and the browser does not always make one up)
    const single = FONTS.some(([, stack, one]) => one && stack === sel.value);
    document.documentElement.style.setProperty('--bold-stroke', single ? '0.03em' : '0em');
    localStorage.setItem('zhFont', sel.value);
    fitAll(); Marks.draw();
  };
  sel.onchange = apply;
  apply();
}

// ---------------------------------------------------------------- highlight + scrolling
function hover(f, from) {
  S.hover = f; S.hoverFrom = f ? from : null;
  if (S.word && S.word.f !== f) S.word = null;
  paint();
  if (f && from === 'page' && modeNow() === 'list') bring(f, 'trans', true);
}

function pin(f, scrollTo) {
  S.pinned = f;
  S.sel = f ? [f] : [];
  paint();
  selectionChanged();
  setHash();
  if (!f || modeNow() === 'layout') return;         // layout mode: both sides already aligned
  if (scrollTo === 'both') {
    const at = listAt(f), L = $('left');
    if (!at) return scrollPageTo(f);
    const y = Math.max(0, Math.min(L.scrollHeight - L.clientHeight, at[0] - L.clientHeight / 3));
    lead('both');
    L.scrollTo({ top: y, behavior: 'smooth' }); $('right').scrollTo({ top: at[1] - (at[0] - y), behavior: 'smooth' });
  } else if (scrollTo) bring(f, scrollTo);
}
// the list: a sentence picked out on one side stays where it is, and its other side is brought level with it (side: the one that moves; seen: only if
// it is not in sight). Both moved before, each drawing the other along, and the one clicked went out of the window
function bring(f, side, seen) {
  const at = listAt(f), L = $('left'), R = $('right'), [go, stay, i, j] = side === 'page' ? [L, R, 0, 1] : [R, L, 1, 0];
  if (!at) return;
  const y = at[i] - go.scrollTop, h = go.clientHeight;
  if (y > 40 && y < h - 60 && (seen || Math.abs(y - (at[j] - stay.scrollTop)) < 24)) return;
  lead(stay.id);
  go.scrollTo({ top: Math.max(0, at[i] - Math.max(60, Math.min(h - 120, at[j] - stay.scrollTop))), behavior: seen ? 'auto' : 'smooth' });
}
// this side leads for as long as the other is being brought to it: its own scrolling does not move the one that leads (both: neither moves the other)
function lead(id, ms = 700) {
  S.scrollLock = id === 'both' ? id : $(id);
  clearTimeout(S.lockTimer);
  S.lockTimer = setTimeout(() => { S.scrollLock = null; }, ms);
}
// where sentence f begins, in the original's pane and in the list's (px from their contents' tops)
function listAt(f, tl, tr) {
  const b = S.boxes.get(f)?.[0], sh = S.sheets.get(parseInt(f, 10)), z = S.zh.get(f)?.[0], L = $('left'), R = $('right');
  if (!b || !sh || !z?.isConnected) return null;
  return [Zoom.rect(sh).top - (tl ?? Zoom.rect(L).top) + L.scrollTop + b.y * S.k, Zoom.rect(z).top - (tr ?? Zoom.rect(R).top) + R.scrollTop];
}
// the two sides of the list beside the page: where in the one stands what stands at y in the other. (By shares of their lengths before, and the list
// ends in an empty stretch: a few lines down the page, its translation was gone out at the top)
let listMap = null;
function acrossAt(y, from) {
  const L = $('left'), R = $('right'), key = `${S.token}|${S.k}|${S.zh.size}|${S.boxes.size}|${L.scrollHeight}|${R.scrollHeight}|${R.clientWidth}`;
  if (listMap?.key !== key) {
    const tl = Zoom.rect(L).top, tr = Zoom.rect(R).top, at = [[0, 0]];
    let end = 0;
    for (const f of S.zh.keys()) {
      const p = listAt(f, tl, tr), q = at.at(-1);
      if (p && p[0] > q[0] + 1 && p[1] > q[1] + 1) at.push(p);
      if (p) end = Math.max(end, Zoom.rect(S.zh.get(f).at(-1)).bottom - tr + R.scrollTop);
    }
    const q = at.at(-1);
    const rest = Math.max(1, L.scrollHeight - q[0]);         // (below the last sentence level still, unless its translation is the longer)
    at.push([q[0] + rest, Math.max(q[1] + rest, end + 64)]);
    listMap = { key, at };
  }
  const at = listMap.at, i = from === L ? 0 : 1, j = 1 - i;
  let k = 1;
  while (k < at.length - 1 && at[k][i] < y) k++;
  const a = at[k - 1], b = at[k];
  return a[j] + (b[j] - a[j]) * Math.max(0, Math.min(1, (y - a[i]) / (b[i] - a[i])));
}

const _painted = { token: -1, n: -1, hover: null, said: null, pin: new Set(), noted: new Set() };
function _setCls(f, cls, on) {
  if (!f) return;
  const r = S.rects.get(f); if (r) for (let i = 0; i < r.length; i++) r[i].classList.toggle(cls, on);
  const z = S.zh.get(f); if (z) for (let i = 0; i < z.length; i++) z[i].classList.toggle(cls, on);
}
function paint() {
  const n = S.rects.size + S.zh.size;
  const nextPin = new Set(S.sel);
  if (S.pinned) nextPin.add(S.pinned);
  const nextNoted = S.noted || new Set();
  if (_painted.token !== S.token || _painted.n !== n) {
    _painted.token = S.token; _painted.n = n;
    _painted.hover = S.hover; _painted.pin = nextPin; _painted.noted = new Set(nextNoted);
    for (const m of [S.rects, S.zh]) for (const [f, els] of m) {
      const hv = f === S.hover, pn = nextPin.has(f), nt = nextNoted.has(f);
      for (let i = 0; i < els.length; i++) {
        const cl = els[i].classList;
        cl.toggle('hover', hv); cl.toggle('pin', pn); cl.toggle('noted', nt);
      }
    }
  } else {
    if (_painted.hover !== S.hover) {
      _setCls(_painted.hover, 'hover', false);
      _setCls(S.hover, 'hover', true);
      _painted.hover = S.hover;
    }
    for (const f of _painted.pin) if (!nextPin.has(f)) _setCls(f, 'pin', false);
    for (const f of nextPin) if (!_painted.pin.has(f)) _setCls(f, 'pin', true);
    _painted.pin = nextPin;
    for (const f of _painted.noted) if (!nextNoted.has(f)) _setCls(f, 'noted', false);
    for (const f of nextNoted) if (!_painted.noted.has(f)) _setCls(f, 'noted', true);
    _painted.noted = new Set(nextNoted);
  }
  if (S.book?.deck && (S.said || _painted.said)) {      // (read aloud: on a page of a book the blue pencil says which, marks.js)
    _setCls(_painted.said, 'said', false); _setCls(S.said, 'said', true);
    _painted.said = S.said;
  }
  window.Tissue?.paint();                              // (what is pressed down under the tissue, tissue.js)
  Marks.draw();                                        // (the reader's pencil and red ink, marks.js)
}

function scrollPageTo(f) {
  const b = S.boxes.get(f)?.[0], sh = S.sheets.get(parseInt(f, 10));
  if (!b || !sh) return;
  const pane = scroller();
  pane.scrollTo({ top: Math.max(0, sh.offsetTop + b.y * S.k - pane.clientHeight / 3), behavior: 'smooth' });
}

// Mirror scroll position (identical in layout mode; the list by its sentences: what stands level with what. The line they are level on goes down the
// window as the page does, so that both begin and end together)
function linkScroll(a, b) {
  a.addEventListener('scroll', () => {
    if (S.scrollLock === b || S.scrollLock === 'both') return;
    S.scrollLock = a;
    if (modeNow() === 'layout') b.scrollTop = a.scrollTop;
    else if ($('left').scrollHeight > $('left').clientHeight + 1) {   // (a page wholly in sight stays, whatever part of the list is read)
      const t = a.scrollTop / Math.max(1, a.scrollHeight - a.clientHeight);
      b.scrollTop = acrossAt(a.scrollTop + t * a.clientHeight, a) - t * b.clientHeight;
    }
    b.scrollLeft = a.scrollLeft;
    clearTimeout(S.lockTimer);
    S.lockTimer = setTimeout(() => { S.scrollLock = null; }, 80);
  }, { passive: true });
}

// face mode (faces.py): lay out the unit of `page` and say where its two sheets are
window.faceRender = async (book, page, fit) => {
  if (S.book?.id !== book) await openBook(book, page); else await openUnit(unitIndexOf(page));
  // the reader's own sizes for the translation, as they are
  if (fit && fit.length === S.placed.length) S.placed.forEach((q, i) => { q.el.style.cssText = fit[i][0]; q.el.className = fit[i][1]; });
  await document.fonts.ready;
  const wait = [];
  for (const im of document.querySelectorAll('.sheet img')) wait.push(im.decode().catch(() => {}));
  for (const fr of document.querySelectorAll('.sheet iframe')) {
    const w = fr.contentWindow;
    if (w) wait.push(w.document.fonts.ready.then(() => new Promise((res) => w.requestAnimationFrame(() => w.requestAnimationFrame(res)))));
  }
  await Promise.all(wait);
  await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
  const at = (sel) => {
    const e = document.querySelector(sel); if (!e) return null;
    const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height };
  };
  return { verso: at('#pagebox > .row .sheet.verso:not(.blank)'), recto: at('#trans > .row .sheet.recto:not(.blank)') };
};

// ... and what lies under each of the two pages: the stack of pages at its side (seen from above,
// a bevel of paper edges) and the pages beneath it, showing where its worn edge is chipped, without
// the page itself: the book as a thing (book.js) is made of these, the page laid over them
window.faceBases = async () => {
  document.body.classList.add('face-base');
  await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
  return { vbase: baseRect('l'), rbase: baseRect('r') };
};
window.faceBasesDone = () => { document.body.classList.remove('face-base'); return 1; };
// the reading glass's picture (magnifier.js): a PDF page's pictures asked for at hr times their
// width; an EPUB page is type, drawn by the browser at the size photographed
window.faceSharpen = async (hr) => {
  await Promise.all([...document.querySelectorAll('.sheet img')].map(async (img) => {
    const m = /^(api\/page\?.*&w=)(\d+)(.*)$/.exec(img.getAttribute('src') || '');
    const want = m && Math.min(4000, Math.ceil(img.offsetWidth * hr * devicePixelRatio / 200) * 200);
    if (!m || want <= +m[2]) return;
    img.src = `${m[1]}${want}${m[3]}`;
    await img.decode().catch(() => {});
  }));
  await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
  return 1;
};
// the box round a side's page and its stack, on whole device pixels (as the reader works it out too)
function baseRect(side) {
  const row = document.querySelector(side === 'l' ? '#pagebox > .row:not(.turning)' : '#trans > .row:not(.turning)');
  const sh = row?.querySelector(side === 'l' ? '.sheet.verso:not(.blank)' : '.sheet.recto:not(.blank)');
  if (!sh) return null;
  const rs = [Zoom.rect(sh)];
  const svg = row.querySelector(':scope > .edges > svg');
  if (svg) rs.push(Zoom.rect(svg));
  const dpr = devicePixelRatio, lo = (v) => Math.floor(v * dpr) / dpr, hi = (v) => Math.ceil(v * dpr) / dpr;
  const x0 = lo(Math.min(...rs.map((r) => r.left))), y0 = lo(Math.min(...rs.map((r) => r.top)));
  const x1 = hi(Math.max(...rs.map((r) => r.right))), y1 = hi(Math.max(...rs.map((r) => r.bottom)));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
window.baseRect = baseRect;

// ... and the sizes its translation was set in, for the reader to take (faces.py, FACES.fit)
window.faceFits = () => ({ pages: S.units[S.ui], ui: S.ui, k: S.k, lens: S.placed.map((q) => q.el.textContent.length).join(','),
  fit: S.placed.map((q) => [q.el.style.cssText, q.el.className]) });

init().then(() => { window.faceReady = true; }).finally(() => window.doorGone?.());
