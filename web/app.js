// Sentence-aligned bilingual reader. Data: data/books.json + data/<book>/pNNN.json (see build.py).
//
// Original pages: PDF = page image, EPUB = the fixed-layout page in an iframe, with an
// invisible rectangle per sentence line. Translation: "layout" mode = the same page with
// its text removed and the Chinese placed where the paragraphs are (same scale, so the
// panes scroll 1:1); "list" mode = paragraphs as a list.
// Views: single page, spread left|right (original spread | translated spread), spread
// top/bottom (original spread above the translated one). Sentence ids are "page:sN".

const PREFS = Object.assign({ layout: 'single', fit: 'width', mode: 'layout', theme: 'light', shift: false, barPin: false, bookAnim: true,
  headScale: 1.3, headWeight: 4, hant: false },
  JSON.parse(localStorage.getItem('readerPrefs') || '{}'));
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
  placed: [], k: 1, token: 0, scrollLock: null,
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
  S.books = await (await fetch('data/books.json', { cache: 'no-store' })).json();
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
  seg('modeSeg', 'mode', (pre) => rerender(pre));
  seg('themeSeg', 'theme', (pre) => pre());
  $('hant').onclick = () => setHant(!PREFS.hant);
  $('shift').onclick = () => { PREFS.shift = !PREFS.shift; savePrefs(); rebuild(applyChrome); };
  // 版式: the page's looks in one card (heading look: live preview while dragging)
  $('viewBtn').onclick = (e) => { e.stopPropagation(); const open = $('viewPop').hidden; closePops(); $('viewPop').hidden = !open; };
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
  $('barPin').onclick = () => { PREFS.barPin = !PREFS.barPin; savePrefs(); rerender(applyChrome); };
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
  window.addEventListener('resize', () => { clearTimeout(S.rt); S.rt = setTimeout(rerender, 200); });
  window.addEventListener('hashchange', onHash);
  hitTrans($('trans')); hitTrans($('pagebox'));          // (pagebox: the translation below, layout tb)
  linkScroll($('left'), $('right'));
  linkScroll($('right'), $('left'));
  if (FACE) document.body.classList.add('face');
  else setInterval(pollBooks, 60000);

  const book = S.books.find((b) => b.id === h.get('book')) || S.books[0];
  await openBook(book.id, +h.get('page') || null, h.get('sid'));
  // (the first time: those read before already on the desk)
  if (!FACE && Desk.fresh) F.ready.then(() => Desk.seed(Object.entries(F.state.progress || {}).reverse()
    .filter(([id, p]) => p > 1 && id !== S.book.id && S.books.find((b) => b.id === id)?.pages.length).map(([id]) => id))).catch(() => {});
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
  for (const [id, key] of [['layoutSeg', 'layout'], ['fitSeg', 'fit'], ['modeSeg', 'mode'], ['themeSeg', 'theme']])
    for (const b of $(id).querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === PREFS[key]);
  $('shift').classList.toggle('on', PREFS.shift);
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
  for (const t of ['light', 'dim', 'invert']) c.toggle('theme-' + t, PREFS.theme === t);
  document.querySelectorAll('.leaf-under').forEach(underPaint);
  c.toggle('mode-list', modeNow() === 'list');
  c.toggle('spread', layoutNow() !== 'single');
  c.toggle('layout-tb', layoutNow() === 'tb' && modeNow() === 'layout');
  c.toggle('book', isBook());
  c.toggle('native', isNative());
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
    const c = document.createElement('canvas'); c.width = N; c.height = 1;
    const x = c.getContext('2d', { willReadFrequently: true }), im = x.createImageData(N, 1);
    for (let i = 0; i < N; i++) {
      const u = dir > 0 ? i : N - 1 - i;                    // (the map runs left to right across the strip)
      im.data.set([Math.round((.5 + dir * m[u] / dpr / S_) * 255), 128, 128, 255], i * 4);
    }
    x.putImageData(im, 0, 0);
    const url = c.toDataURL(), W = N / dpr, x0 = dir > 0 ? spine : spine - W, H = rr.height;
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
  const N = total(S.book), p = S.units[S.ui][0];
  const pages = side === 'l' ? range(1, p - 1).reverse() : range(p + 1, N);   // nearest the page first
  const dev = 1 / (window.devicePixelRatio || 1);
  const perPage = (S.leafPx || 1) * (isNative() ? 1 : .5);      // px of stack a page (half a leaf; printed: a leaf) takes
  const g = Math.max(1, Math.round(dev / perPage));             // pages to a line
  const step = Math.max(1, Math.round(perPage * g / dev)) * dev; // a line's width: whole device pixels
  const G = (q) => Math.floor((q - 1) / g);
  const runs = pages.length ? Math.abs(G(pages[pages.length - 1]) - G(pages[0])) + 1 : 0;
  const T = runs * step;                                        // the stack as drawn
  const SW = Math.max(t, T) + 4 + W, SH = H + Math.max(t, T) * dy + 4;
  svg.setAttribute('width', SW); svg.setAttribute('height', SH);
  svg.style.left = side === 'l' ? `${t - Math.max(t, T) - 4}px` : `${-W}px`;
  const L = Math.max(t, T);
  const X = (x) => (side === 'l' ? x + 4 : W + t - x + (L - t));  // page at x = L, outwards to 0
  if (!pages.length) return svg;
  const cols = S.leafCols;
  // beneath all of them, the block of paper: no line of the stack is quite straight (nor the page's
  // worn edge), and between them you see paper further down, not the table
  {
    const near = pages.slice(0, 40).map((q) => cols?.[q - 1]?.rgb).filter(Boolean);
    const base = near.length ? [0, 1, 2].map((i) => near.reduce((a, c) => a + c[i], 0) / near.length * .82) : [170, 148, 112];
    const o = T, fill = `rgb(${base.map(Math.round).join(',')})`;
    // around the page: the stack's bevel; and under the page itself (.under: hidden under a leaf as
    // it rises, for the new page shows there)
    const around = [[L, 0], [L - o + 1.2, o * dy + 1.5], [L - o + 1, H + o * dy - 2], [L - o * .7 + W * .04, H + o * dy * .96], [L + W * .5, H + o * dy * .5], [L + W, H], [L, H]];
    const under = [[L, 0], [L + W, 0], [L + W, H], [L, H]];
    for (const [pts, cls] of [[around, ''], [under, 'under']]) {
      const pg = document.createElementNS(ns, 'polygon');
      pg.setAttribute('points', pts.map(([x, y]) => `${X(x).toFixed(2)},${y.toFixed(2)}`).join(' '));
      pg.setAttribute('fill', fill);
      if (cls) pg.setAttribute('class', cls);
      svg.append(pg);
    }
  }
  const top = G(pages[0]);
  // (the stack's paper as a whole: every edge mostly that, a little its own page's. Seen at a book's
  // fore-edge the leaves are one tone with fine lines in it, not stripes of each page's colour)
  const near = pages.slice(0, 60).map((q) => cols?.[q - 1]?.rgb).filter(Boolean);
  const mean = near.length ? [0, 1, 2].map((i) => near.reduce((a, c) => a + c[i], 0) / near.length) : [204, 182, 140];
  for (let k = runs - 1; k >= 0; k--) {                         // the deepest first, the top one last
    const run = side === 'l' ? top - k : top + k;
    const pg = run * g + 1;                                     // the run's own page: its colour, its course
    let rgb = [204, 182, 140], wear = .4;
    if (cols && cols[pg - 1]) ({ rgb, wear } = cols[pg - 1]);
    let h = Parchment.hash(`edge${pg}`);
    const rnd = () => { h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; return (h & 0xffff) / 0xffff - .5; };
    // (its tone: the stack's, a little its own; a shade lighter or darker; now and then the seam
    // between two sections; deeper down, nearer the board, in the stack's shade)
    const seam = (Parchment.hash(`seam${Math.floor(pg / (16 * g)) }`) % 5 === 0) && pg % (16 * g) < g;
    const kk = (1 + rnd() * .07) * (seam ? .84 : 1) * (1 - .14 * (k + .5) / Math.max(1, runs));
    rgb = rgb.map((v, i) => (mean[i] * .72 + v * .28) * kk);
    const amp = .25 + 1.1 * wear, o = (k + .5) * step;
    const pts = [];
    // its outer edge, top to bottom (a little in at the top: corners are rubbed round) ...
    pts.push([L - o + amp, o * dy + amp * 2]);
    for (let j = 1; j <= 5; j++) pts.push([L - o + rnd() * amp, (H * j) / 6 + o * dy]);
    // ... round its bottom corner, and along the bottom into the spine
    pts.push([L - o + amp * .8, H + o * dy - amp * .5]);
    pts.push([L - o * .7 + W * .04, H + o * dy * .96 - 1 + rnd() * amp * .3]);
    pts.push([L + W * .5, H + o * dy * .5 - 1 + rnd() * amp * .3]);
    pts.push([L + W, H]);
    const pl = document.createElementNS(ns, 'polyline');
    pl.setAttribute('points', pts.map(([x, y]) => `${X(x).toFixed(2)},${y.toFixed(2)}`).join(' '));
    pl.setAttribute('fill', 'none');
    pl.setAttribute('stroke-linejoin', 'round');
    pl.setAttribute('stroke', `rgb(${rgb.map(Math.round).join(',')})`);
    pl.setAttribute('stroke-width', (step * 1.15).toFixed(3));
    svg.append(pl);
  }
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
      for (let ty = 0; ty < ch; ty += th) for (let tx = 0; tx < cw; tx += ts) x.drawImage(PAPER, tx, ty, ts, th);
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
  // (the sheets under the open ones painted one a task: all at once, a tenth of a second and more,
  // they held up a book's animation)
  const N = total(S.book), p = S.units[S.ui]?.[0], a = S.aspect;
  for (const [q, spine] of [[p - 1, 'r'], [p - 2, 'r'], [p + 1, 'l'], [p + 2, 'l']]) {
    if (!a || !(q >= 1 && q <= N)) continue;
    const seed = leafSeed(spine === 'r' ? q - 1 : q);
    Parchment.prepare(seed, a, spine); Parchment.maskPic(seed, a, spine);
    await new Promise((r) => setTimeout(r, 18));
    if (S.book.id !== id) return;
  }
  // the stacks now on screen, drawn again with them
  for (const e of document.querySelectorAll('.row:not(.turning) > .edges')) {
    const sh = e.parentElement.querySelector('.sheet');
    if (sh) fillEdges(e, e.classList.contains('l') ? 'l' : 'r', parseFloat(e.style.width), sh.offsetWidth, sh.offsetHeight);
  }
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
const seedFor = (d, p, variant, book) => (book ? leafSeed(variant ? p : p - 1) : Parchment.seedOf(d, p, variant));

// one page of each side by side: an open book, original on the left (verso), translation on the
// right (recto), meeting at the spine; turning a page turns the recto over onto the verso
// what scrolls the pages: the window's main area in the book (both pages in one, so a leaf can turn
// over the spine), else the original's pane (the translation's follows it)
function scroller() { return isBook() ? $('main') : $('left'); }
function isBook() { return modeNow() === 'layout' && layoutNow() === 'single'; }
// A book needing no translation (a Chinese one: serve.py, native.py) is read as printed, two of its
// pages to a spread: its page p in the reader is that spread (printed pages 2p-2 and 2p-1, the first
// page alone on the right, as a title page is), always shown as an open book
const isNative = (b = S.book) => !!b?.native;
function modeNow() { return isNative() ? 'layout' : PREFS.mode; }
function layoutNow() { return isNative() ? 'single' : PREFS.layout; }
const printedPages = (b) => (b.native ? b.real : total(b));            // (pages as printed)
const printedFrom = (b, p) => (b?.native ? Math.max(1, 2 * p - 2) : p);  // (the first of those p shows)
function pageLabel(b, p) {                                             // (p's printed numbers, as said)
  if (!b?.native) return String(p);
  return [2 * p - 2, 2 * p - 1].filter((q) => q >= 1 && q <= b.real).join('–');
}
// The stack of pages at either side, as thick as the paper really is: a leaf (two pages) of book
// paper is about 0.1 mm; the page's size in mm (a PDF page in points; a fixed-layout EPUB page in CSS
// px, at 96 per inch, or 192 for pages laid out at twice that) gives the screen's px per mm.
// Seen from above the open book, a stack shows OUT of its thickness outwards (and about half that
// downwards, pageEdges).
const LEAF_MM = 0.1, EDGE_OUT = .55;
function pageMm(d) {
  let inch = d.kind === 'pdf' ? d.width / 72 : d.width / 96;
  if (d.kind !== 'pdf' && inch > 12) inch = d.width / 192;
  return inch * 25.4;
}
// how much of a page's width the whole book's thickness would show, all of it on one side
const edgeShare = (d) => (printedPages(S.book) / 2) * LEAF_MM * EDGE_OUT / pageMm(d);
function edgeWidths(d, W) {
  const N = total(S.book), p = S.units[S.ui][0], k = isNative() ? 2 : 1;   // (printed pages to p)
  const px = W / pageMm(d) * LEAF_MM * EDGE_OUT;          // one leaf, in px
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
  if (window.BookAnim?.shelfKey(e)) { e.preventDefault(); return; }   // the bookcase looked at (book.js)
  if (window.Glass?.key(e)) { e.preventDefault(); return; }          // the reading glass (magnifier.js)
  if (e.key === 's' || e.key === 'S') { openShelfView(); return; }
  if (featureKey(e)) return;                       // search / notes / contents / bookmarks (features.js)
  if (e.key === 'ArrowLeft') step(-1);
  else if (e.key === 'ArrowRight') step(1);
  else if (e.key === 'Escape') { if (!closePops() && !closePanels() && !Zoom.reset(true)) pin(null); }
  else if (e.key === '0') Zoom.reset(true);
  else if (e.key === 'd' || e.key === 'D') {
    const order = ['light', 'dim', 'invert'];
    PREFS.theme = order[(order.indexOf(PREFS.theme) + 1) % 3]; savePrefs(); applyChrome();
  } else if (e.key === 'f' || e.key === 'F') toggleFull();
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
  if (FACE || window.BookAnim?.busy() || S.opening || document.querySelector('.row.turning')) return;
  closePops();
  if (window.BookAnim?.shelfOpen()) return;
  await Zoom.reset(true);
  await shutDrawer();
  pin(null);
  if (!window.BookAnim || !(await BookAnim.openShelf())) { if (!window.BookAnim?.shelfOpen()) openCatalog(); }
}
// a book taken from the bookcase (book.js): the library read again if it is new to the page
window.takeBook = async (id) => {
  if (!S.books.find((b) => b.id === id) || S.books.find((b) => b.id === id).pages.length === 0) {
    try {
      S.books = await (await fetch('data/books.json', { cache: 'no-store' })).json();
    } catch (e) { return; }
  }
  if (!S.books.find((b) => b.id === id)) return;
  await openBook(id);
};

// a book looked at on the bookcase (book.js): the pictures of where it would open asked for ahead
window.prefetchBook = async (id) => {
  const nb = S.books.find((b) => b.id === id);
  if (!nb || !nb.pages.length || id === S.book?.id || !PREFS.bookAnim || FACE || !isBook() || S.opening) return;
  const page = await savedPage(id), p0 = page && nb.pages.includes(page) ? page : nb.pages[0];
  for (const sd of ['recto', 'verso', 'rbase', 'vbase']) Faces.want(p0, sd, id);
};

function onHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  const b = q.get('book') || S.book.id, pg = +q.get('page') || null;
  if (b !== S.book.id) openBook(b, pg, q.get('sid'));
  else if (pg && !S.units[S.ui].includes(pg)) openUnit(unitIndexOf(pg), q.get('sid'));
}

// Background translation keeps adding pages: refresh the page list now and then.
async function pollBooks() {
  try {
    const books = await (await fetch('data/books.json', { cache: 'no-store' })).json();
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
  let i = S.units.findIndex((u) => u.includes(p));
  if (i < 0) i = S.units.findIndex((u) => Math.max(...u) >= p);   // not built yet: next page that is
  return i < 0 ? S.units.length - 1 : i;
}

// a book's name in Chinese (notes/titles.json, by its title without the edition's tag), in the
// script the reader shows
function titleZh(title) {
  const t = S.titles?.[(title || '').replace(/\s*\((PDF|EPUB)\)$/i, '')];
  return t ? zhOut(t) : '';
}

function fillPageSelect() {
  const sel = $('page'), n = total(S.book);
  sel.innerHTML = '';
  S.units.forEach((u, i) => {
    const real = u.filter((p) => p >= 1 && p <= n);
    sel.add(new Option(isNative() ? `${pageLabel(S.book, u[0])} / ${S.book.real}`
      : real.length > 1 ? `${real[0]}–${real[1]} / ${n}` : `${real[0]} / ${n}`, i));
  });
  updatePlate();
}

// the brass plate at the left of the toolbar: the book open, its name in Chinese above its own, and
// a thin line of how much of it is translated
function titleBoth(title) {
  const zh = titleZh(title), tag = /\((PDF|EPUB)\)$/i.exec(title || '')?.[1];
  return { zh: zh ? zh + (tag ? ` · ${tag.toUpperCase()}` : '') : '', orig: (title || '').replace(/\s*\((PDF|EPUB)\)$/i, '') };
}
function updatePlate() {
  if (!S.book) return;
  const { zh, orig } = titleBoth(S.book.title), n = total(S.book), done = S.book.pages.length;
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
function openBook(id, page, sid) {
  asked = { id, page, sid };
  if (opening) window.BookAnim?.rush(true);
  opening ||= (async () => {
    await null;                                       // (opening set before any of it runs)
    try {
      while (asked) {
        const q = asked; asked = null; window.BookAnim?.rush(false);
        if (q.id === S.book?.id && !q.page && !q.sid) continue;       // (open already)
        S.opening = true;
        try { await openNow(q.id, q.page, q.sid, () => !!asked && asked.id !== q.id); } finally { S.opening = false; }
      }
    } finally { opening = null; window.BookAnim?.rush(false); }
  })();
  return opening;
}
async function openNow(id, page, sid, stale) {
  // the book as a thing (book.js): the one open put away, this one taken up and opened at its bookmark
  await window.BookAnimReady;                       // (book.js, a module, comes after this script)
  await Zoom.reset(true);
  const anim = !!window.BookAnim && PREFS.bookAnim && S.book?.id !== id;
  if (window.BookAnim?.busy()) BookAnim.skip();
  // (the drawer shut first: the book on the table is the one in the full window, its pictures had)
  if (anim && S.book) await shutDrawer();
  // (the bookcase looked at, and no book on a table to be put back: it goes first)
  if (window.BookAnim?.shelfOpen() && !(anim && BookAnim.ok())) await BookAnim.closeShelfNow();
  if (!page) page = await savedPage(id);            // resume where reading stopped
  if (stale()) return;
  // (the desk's books: the one open now to lie on them, the new one taken from among them, if there)
  const plan = !FACE && S.book && S.book.id !== id ? Desk.plan(S.book.id, id, !!S.book.pages.length) : null;
  if (plan) Desk.commit(plan);
  // the new book's pictures asked for now, while the one open is put away (the server's Chrome
  // takes them up one after another; the translation's again once it is fitted here)
  const nb = S.books.find((b) => b.id === id);
  if (anim && isBook() && !FACE && nb && S.book && S.pane) {
    const p0 = page && nb.pages.includes(page) ? page : nb.pages[0];
    for (const sd of ['recto', 'verso', 'rbase', 'vbase']) Faces.want(p0, sd, id, true);   // (ahead of the pages read ahead)
  }
  // (put away first: it is still the book in S while it goes, its pictures waited for if need be;
  // back to its place on the bookcase, the new one taken from there)
  const away = anim && S.book && BookAnim.ok() ? await BookAnim.close(id, plan, stale) : false;
  if (away === 'stale') { if (plan) Desk.revert(plan); return; }
  const prev = S.book;
  S.book = nb;
  if (!FACE) Desk.take(id);                         // (read now: not lying there)
  // (reached for while its pages are set: after the heavy building of them, not in the middle of it)
  S.built = away === 'shelf' || away === 'pile' ? () => { S.built = null; BookAnim.reach(id, away); } : null;
  S.units = buildUnits();
  fillPageSelect();
  if (anim && isBook() && !FACE) document.body.classList.add('bk-hide');   // (the new pages set while the table is empty)
  // (not shown as a book: the new one's pages come in over the old ones, as a setting changes them)
  const set = () => openUnit(page ? unitIndexOf(page) : 0, sid);
  if (prev && !(anim && isBook() && !FACE)) await steady(set); else await set();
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
  });
}

function rerender(pre) { return steady(() => { pre?.(); return openUnit(S.ui, S.pinned, true); }); }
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
  for (const [id, n] of [['bookShadow', 'vt-shadow'], ['bookCase', 'vt-case'], ['bookMark', 'vt-ribbon']]) {
    const el = $(id);
    if (el) el.style.viewTransitionName = on && !el.hidden && isBook() ? n : '';
  }
}
// (for tests, tools/bookcheck: localStorage.bkProbe = '1'. As the drawer draws the book smaller or
// larger, each part of it as it is before and after (where, its transition's name, a small picture of
// what it shows), and how each part's transition is timed: the book moves as one thing only if every
// part is held apart from the window's picture, maps by the same scale and shift, on the same clock,
// and looks the same at its new size)
const VT_PROBE = (() => { try { return localStorage.getItem('bkProbe') === '1'; } catch { return false; } })();
function bookParts() {
  if (!isBook()) return [];
  const els = [...document.querySelectorAll('#pagebox > .row:not(.turning), #trans > .row:not(.turning)'), $('bookShadow'), $('bookCase'), $('bookMark')];
  return els.filter((el) => el && !el.hidden && el.getClientRects().length).map((el) => {
    const r = el.getBoundingClientRect(), c = el.querySelector(':scope > canvas');
    let look = null;
    if (c && c.width && c.height) {               // (a 32×32 grey picture of what it shows, stretched)
      const x = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      x.canvas.width = x.canvas.height = 32; x.drawImage(c, 0, 0, 32, 32);
      const d = x.getImageData(0, 0, 32, 32).data;
      look = Array.from({ length: 1024 }, (_, i) => Math.round((d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3 * d[i * 4 + 3] / 255));
    }
    return { id: el.id || `${el.parentElement.id}-row`, name: el.style.viewTransitionName || getComputedStyle(el).viewTransitionName,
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
    || document.querySelector('.row.turning')) return shown();
  vtNow?.skipTransition();
  document.documentElement.dataset.vt = kind;
  nameBook(true);
  const rec = VT_PROBE && /^drawer/.test(kind) ? { kind, t: Date.now() / 1000, before: bookParts() } : null;
  const vt = vtNow = document.startViewTransition(async () => {
    await Promise.race([shown(), new Promise((r) => setTimeout(r, 2500))]);
    nameBook(true);
    if (rec) rec.after = bookParts();
  });
  if (rec) vt.ready.then(() => { rec.anims = vtAnims(); (window.__vtLog ||= []).push(rec); }, () => {});
  try { await vt.updateCallbackDone; } catch (e) { /* (skipped: a newer one) */ }
  vt.finished.catch(() => {}).finally(() => {
    if (vtNow !== vt) return;
    vtNow = null; delete document.documentElement.dataset.vt; nameBook(false);
  });
}

// the translator (serve.py -> model service) pauses while a page turns: the turn has the GPU
function holdModel(s) { fetch('api/hold', { method: 'POST', body: JSON.stringify({ s }) }).catch(() => {}); }
function step(d) { turnTo(S.ui + d); }
// A turn, one leaf or several together (the page list): always played, and one at a time. The leaf
// does not move till what it is drawn from is had (the pictures of its two faces, made by the
// server's Chrome; the new pages decoded): meanwhile the page stays as it is. A turn asked for while
// one is in hand, waiting or under way (a key pressed again, held down), or while the book is being
// opened or shut, is not taken: the page stays where the turn in hand takes it.
// (S.turnLog, for tests: each turn asked for, taken or not, and when it started and ended)
async function turnTo(i) {
  const log = VT_PROBE ? (window.__turnLog ||= []) : null, t0 = Date.now() / 1000;
  if (window.BookAnim?.busy() || S.opening || S.turnBusy || S.drawingBack || i === S.ui || i < 0 || i >= S.units.length) {
    log?.push({ ask: i, from: S.ui, t: t0, taken: false });
    $('page').value = S.ui;
    return;
  }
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
  S.turnBusy = true;
  if (log) domWatch();
  $('page').value = S.ui;                        // (the list says where the book is open: here, till it is turned)
  try {
    if (book && curls()) {
      const sf = dir > 0 ? 'recto' : 'verso', sb = dir > 0 ? 'verso' : 'recto';
      const [a, b] = await Promise.all([Faces.need(pf, 60000, [sf], undefined, () => S.book.id === bid),
        Faces.need(pt, 60000, [sb], undefined, () => S.book.id === bid)]);
      if (S.book.id !== bid || S.ui !== from) return;
      S.turnFaces = { front: a[sf], back: b[sb] };
      Faces.hold(a[sf], b[sb]);
      if (e) e.ready = Date.now() / 1000;
    }
    // (the leaf lies bent into the gutter at both ends of its turn as the pages do, pagecurl.js: the
    // page it leaves bent as it lies now, the one it comes to as it will)
    if (book) {
      const bf = window.BookAnim?.bendLook?.(pf), bb = window.BookAnim?.bendLook?.(pt);
      S.turnGutter = bf && bb ? { front: bf[dir > 0 ? 'r' : 'l'], back: bb[dir > 0 ? 'l' : 'r'] } : null;
    }
    // the translator pauses a moment (serve.py -> model service): the turn has the GPU to itself
    if (book) holdModel(1.5);
    S.turnDir = dir; S.turnN = Math.abs(pt - pf) || 1;
    // (a page that never comes, its frame lost: the turn given up after a while, not held for ever)
    await Promise.race([openUnit(i), new Promise((r) => setTimeout(r, 20000))]);
    // (held till the leaf is down and its row gone)
    const end = performance.now() + 20000;
    while (document.querySelector('.row.turning') && performance.now() < end) await new Promise((r) => requestAnimationFrame(r));
  } finally {
    if (S.turnFaces) { Faces.release(S.turnFaces.front, S.turnFaces.back); S.turnFaces = null; }
    S.turnGutter = null;
    S.turnBusy = false;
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
  const loop = () => { snap(); if (S.turnBusy || document.querySelector('.row.turning')) requestAnimationFrame(loop); else snap(); };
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
function freezeForTurn(dir, newScroll) {
  for (const f of UNTURN) f();                 // a page still coming back is put down at once
  UNTURN.clear();
  if (!dir || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const el of document.querySelectorAll('.row.turning')) el.remove();
    return [];
  }
  // turning again quickly: a leaf already curling finishes its curl on top; a page held for a
  // turn that has not started is still the one you see, and turns once the newest page is ready
  // (the pages in between were never shown: they are dropped)
  const held = [...document.querySelectorAll('.row.turning:not(.curling)')];
  if (held.length) return held;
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
  Promise.race([Promise.all(ready), new Promise((res) => setTimeout(res, 15000))]).then(go);
}
function startTurn(rows, dir, n = 1) {
  if (!isBook() || !rows.some((r) => r.parentElement?.id === 'trans')) showEdges();
  for (const r of document.querySelectorAll('.row.curling:not(.beneath)')) r.style.zIndex = 22;   // older leaves stay on top
  if (isBook() && bookTurn(rows, dir, n)) return;
  if (dir < 0) return layBack(rows);
  for (const r of rows) {
    if (!r.isConnected || r.classList.contains('curling')) continue;
    r.classList.add('curling');
    // a spread turns its outer leaf over the spine; a single page curls off the same way (pagecurl.js)
    const sheets = [...r.querySelectorAll('.sheet:not(.blank)')];
    const leaf = sheets.length > 1 ? sheets[dir > 0 ? sheets.length - 1 : 0] : sheets[0];
    if (!leaf) { r.remove(); continue; }
    PageCurl.turn(r, leaf, dir, () => r.remove());
    setTimeout(() => r.remove(), 3000);
  }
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
  coverRow?.classList.add('beneath');          // the page the leaf comes down on: under the leaf's back
  // the stacks stay as they are while the leaf is in the air, and change for the new ones as it
  // lies down, in the same frame as the old pages go: drawn on whole pixels by fixed runs of
  // pages, they are the same but where a run filled or emptied. (Faded one into the other, the
  // two copies, each half there, let the table show through: the stack dimmed every turn.)
  const pane = $(dir > 0 ? 'left' : 'right');  // the back crosses the spine: its side above the other
  pane.classList.add('lifted');
  // (the pictures the turn waited for, turnTo; else what there is)
  const faces = { front: S.turnFaces?.front || Faces.get(leaf.dataset.p, dir > 0 ? 'recto' : 'verso'),
    back: S.turnFaces?.back || Faces.get(back.dataset.p, dir > 0 ? 'verso' : 'recto') };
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
  const stackOf = (row) => row?.querySelector(':scope > .edges');
  const offS = { old: stackOf(leafRow), neu: stackOf(fresh(dir > 0 ? 'trans' : 'pagebox')) };
  const onS = { old: stackOf(coverRow), neu: stackOf(fresh(dir > 0 ? 'pagebox' : 'trans')) };
  const wOf = (el) => +(el?.style.width.replace('px', '') || 0);
  const cut = (el, w) => {                        // (the stack el shown w wide from its page outwards)
    if (!el) return;
    const k = wOf(el) - w, side = el.classList.contains('l') ? 'l' : 'r';
    // (the stack itself only, from the page's edge out: what it draws under the page stays as it is,
    // under it; cut wider, it came over the page a frame as the leaves landed)
    el.style.clipPath = k <= .01 ? '' : side === 'l' ? `inset(-40px 0 -40px ${k.toFixed(2)}px)` : `inset(-40px ${k.toFixed(2)}px -40px 0)`;
  };
  const slog = VT_PROBE && n > 1 ? (window.__stripLog ||= []) : null;
  const opts = { n, tau: (S.leafPx || 0) / 2 / EDGE_OUT, gutter: S.turnGutter,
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
  }, faces, opts);
  UNTURN.add(finish);
  setTimeout(finish, PageCurl.duration(n) + 3000);
  return true;
}

// Turning backwards, as in a book: the page before comes back over the spine and is laid down on
// the one you were reading (the forward turn of that page, played backwards). The old page waits
// beneath it until it is covered.
function layBack(rows) {
  for (const old of rows) {
    if (!old.isConnected || old.classList.contains('curling')) continue;
    const box = old.parentElement;
    const now = [...box.children].find((c) => c.classList.contains('row') && !c.classList.contains('turning'));
    const sheets = now ? [...now.querySelectorAll('.sheet:not(.blank)')] : [];
    const leaf = sheets[sheets.length - 1];
    if (!leaf) { old.remove(); continue; }
    old.classList.add('curling', 'beneath');
    const finish = PageCurl.turn(now, leaf, 1, () => { UNTURN.delete(finish); old.remove(); }, true);
    UNTURN.add(finish);
    setTimeout(finish, 3000);
  }
}

// ---------------------------------------------------------------- render a unit
async function fetchPage(p) {
  const key = `${S.book.id}/${p}`, pre = S.prefetched?.get(key);
  if (pre) { S.prefetched.delete(key); const d = await pre; if (d) return d; }
  // no-cache = revalidate: pages are rebuilt in the background (new paragraphing, translations)
  const r = await fetch(`data/${S.book.id}/p${String(p).padStart(3, '0')}.json`, { cache: 'no-cache' });
  return r.ok ? r.json() : null;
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
    fetch('api/reading', { method: 'POST', body: JSON.stringify({ input }), keepalive: true }).catch(() => {});
  };
  for (const ev of ['pointerdown', 'keydown', 'wheel']) {
    addEventListener(ev, () => { lastInput = Date.now(); send(true); }, { passive: true, capture: true });
  }
  setInterval(() => {
    if (document.visibilityState === 'visible' && document.hasFocus() && Date.now() - lastInput < 180000) send(false);
  }, 10000);
})();

// ---------------------------------------------------------------- read ahead
// When the browser is idle after a turn: the next unit's page data, its image (decoded), an EPUB
// page loaded and laid out in its frames (off screen), and its parchment, painted.
// Turning then waits for none of it.
// work put off while a page turns (idle moments come between its frames too, and a task there
// made a frame late)
function afterTurn(f) {
  const go = () => (document.querySelector('.row.turning') ? setTimeout(go, 200) : f());
  setTimeout(go, 50);
}
function prefetchNext(dir) {
  const i = S.ui + (dir < 0 ? -1 : 1), book = S.book.id, avail = new Set(S.book.pages);
  if (i < 0 || i >= S.units.length) return;
  S.prefetched = S.prefetched || new Map();
  if (S.prefetched.size > 8) S.prefetched.clear();
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
  afterTurn(() => idle(() => {
    if (S.book.id !== book) return;
    for (const p of S.units[i]) {
      const key = `${book}/${p}`;
      if (!avail.has(p) || S.prefetched.has(key)) continue;
      const job = fetch(`data/${book}/p${String(p).padStart(3, '0')}.json`, { cache: 'no-cache' })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null);
      S.prefetched.set(key, job);
      job.then((d) => {
        if (!d) return;
        idle(() => {
          const aspect = d.height / d.width;
          const bk = isBook() && S.units[i].length === 1;
          Parchment.prepare(seedFor(d, p, 0, bk), aspect, bk ? 'r' : null);
          if (modeNow() === 'layout') Parchment.prepare(seedFor(d, p, 1, bk), aspect, bk ? 'l' : null);
        });
        // the book's worn outlines: this page's two sheets and the two pages under each (a PNG
        // each, encoded: 30 ms and more, and the turn to it waited)
        if (isBook() && S.units[i].length === 1 && S.leafHash) {
          const aspect = d.height / d.width;
          const outl = [[leafSeed(p - 1), 'r'], [leafSeed(p), 'l']];
          for (const q of [p - 2, p - 1]) if (q >= 1) outl.push([leafSeed(q - 1), 'r', 1]);
          for (const q of [p + 1, p + 2]) if (q <= total(S.book)) outl.push([leafSeed(q), 'l', 1]);
          for (const [seed, spine, under] of outl) idle(() => {
            if (S.book.id !== book) return;
            Parchment.mask(seed, aspect, spine);
            if (under) Parchment.prepare(seed, aspect, spine);
          });
        }
        if (d.kind === 'pdf') for (const [q, bg] of d.native ? d.spread.filter(Boolean).map((q) => [q, false])
          : (modeNow() === 'layout' ? [false, true] : [false]).map((bg) => [p, bg])) {
          const im = new Image(); im.src = pageSrc(d, q, bg); im.decode?.().catch(() => {});
        }
        if (d.xhtml) { preloadFrame(d, false); if (modeNow() === 'layout') preloadFrame(d, true); }
      });
    }
  }));
}

// ---------------------------------------------------------------- the faces of the leaves
// The page turn bends a picture of the leaf (pagecurl.js, WebGL). The pictures come from the
// server (faces.py: a headless Chrome lays the pages out as here and photographs each sheet).
// Read ahead after each turn: this unit's two sheets (the leaf of either turn) and the sheets that
// come up as their backs: the next original, the translation before.
const Faces = (() => {
  // (failed: the server has no such page, when it said so: not asked again for 10 s. later: it could
  // not make it just then (its Chrome starting, busy), asked again from then)
  const ready = new Map(), asked = new Map(), failed = new Map(), later = new Map(), held = new Set();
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
  const cfg = () => JSON.stringify({ pw: S.pane[0], ph: S.pane[1], dpr: devicePixelRatio, prefs: PREFS, font: localStorage.getItem('zhFont'), v: ver });
  // the translation as this browser set it (fitAll): fitted again by the server's Chrome, another
  // version, it came out a hair different and the type moved as the turn began and as it ended
  const fit = (p, side) => {
    const f = side === 'recto' && S.fitOf?.get(`${S.book.id}|${unitIndexOf(p)}`);
    const j = f ? JSON.stringify(f) : '';
    return j.length < 40000 ? j : '';
  };
  // (book: another than the one open: its pictures asked for ahead of opening it, book.js)
  const key = (p, side, book) => `${cfg()}|${book || S.book.id}|${p}|${side}|${book && book !== S.book.id ? '' : fit(p, side)}`;
  function want(p, side, book, urgent) {
    const bk = book ? S.books.find((b) => b.id === book) : S.book;
    if (p == null || !bk?.pages.includes(p)) return;
    const k = key(p, side, book);
    if (performance.now() - (failed.get(k) ?? -Infinity) < 10000 || performance.now() < (later.get(k) ?? 0)) return;
    if (asked.has(k)) {
      const e = pend.get(k);
      if (urgent && e && !e.started && q[0] !== e) { q.splice(q.indexOf(e), 1); q.unshift(e); }
      return;
    }
    const f = book && book !== S.book.id ? '' : fit(p, side);
    const url = `api/face?${new URLSearchParams({ book: bk.id, p, side, cfg: cfg(), ...(f ? { fit: f } : {}) })}`;
    const e = { k };
    const job = new Promise((res) => { e.done = res; });
    const lost = (gone) => { if (asked.get(k) === job) { asked.delete(k); if (gone) failed.set(k, performance.now()); else later.set(k, performance.now() + 1000); } };
    e.go = () => fetch(url)
      .then((r) => (r.ok ? r.blob() : (lost(r.status === 404), null)))
      .then((b) => b && createImageBitmap(b, { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' }))
      .then((bm) => {
        if (!bm || asked.get(k) !== job) return;
        ready.set(k, bm);
        if ((side === 'verso' || side === 'recto') && bk.id === S.book.id)   // on the GPU before the turn needs it
          afterTurn(() => still(() => idle(() => { if (bk.id === S.book.id) PageCurl.warm(bm, $('trans').querySelector(':scope > .row:not(.turning) .sheet.recto')); })));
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
  const idle = (f) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 2000 }) : setTimeout(f, 200));
  // (not while a book is moving: a picture put on the card holds the frame a tenth of a second)
  const still = (f) => (window.BookAnim?.busy() || S.opening ? setTimeout(() => still(f), 500) : f());
  function ahead(i) {
    if (!window.WebGLRenderingContext || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const p = (j) => S.units[j]?.[0], token = S.token;
    // after the turn now playing (the pictures are taken on this Mac too: not while a page moves)
    afterTurn(() => idle(() => {
      if (token !== S.token) return;
      const fw = S.lastDir !== -1;               // the way you are going first
      // (and what lies under this spread's pages: the book as a thing is made of them, book.js; the
      // server takes them in the same pass as this spread's pages)
      const jobs = [[p(i), 'recto'], [p(i + 1), 'verso'], [p(i), 'verso'], [p(i - 1), 'recto']];
      want(p(i), 'vbase'); want(p(i), 'rbase');
      for (const [q, side] of fw ? jobs : [jobs[2], jobs[3], jobs[0], jobs[1]]) want(q, side);
      for (const j of fw ? [i + 1, i - 1] : [i - 1, i + 1]) sizes(j);
    }));
  }
  // the type sizes of a unit's translation, as the server's Chrome set them for its pictures (the
  // same browser at the same pixel ratio: what fitAll would come to), so that turning to it
  // takes them instead of fitting the page (a tenth of a second and more, the turn waited)
  function sizes(j) {
    const p = S.units[j]?.[0];
    if (p == null || !S.book.pages.includes(p) || modeNow() !== 'layout' || isNative()) return;
    const book = S.book.id, c = cfg(), prefs = JSON.stringify(PREFS), font = localStorage.getItem('zhFont');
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
    // (asked again as it goes: the translation fitted meanwhile, its picture is another)
    while (performance.now() < end && !all() && alive()) { await new Promise((r) => setTimeout(r, 50)); for (const sd of sides) want(p, sd, book, true); }
    return Object.fromEntries(sides.map((sd) => [sd, get(p, sd, book)]));
  }
  // (a turn's two pictures, held for it: not let go while it waits and plays, however many are asked for meanwhile)
  const hold = (...bms) => { for (const b of bms) if (b) held.add(b); };
  const release = (...bms) => { for (const b of bms) held.delete(b); };
  // a sheet at hr times the screen's pixels, for the reading glass (magnifier.js): asked for at the
  // head of the line; null till had (done: called then). A few kept, all let go once it is laid down
  const sharp = new Map();                             // key -> { bm }
  function hi(p, side, hr, done, ask) {
    if (!S.book?.pages.includes(+p)) return null;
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

async function openUnit(i, sid, keepScroll) {
  const token = ++S.token;
  const scroll = keepScroll ? scroller().scrollTop : 0;
  S.ui = i; $('page').value = i;
  S.hover = S.pinned = null; S.sel = [];
  S.rects = new Map(); S.zh = new Map(); S.boxes = new Map(); S.sheets = new Map(); S.placed = [];
  S.sent = new Map(); S.order = []; S.rot = new Map();
  const unit = S.units[i], avail = new Set(S.book.pages);
  // laid out again where it is (the drawer, a new size): the pages as they are, not asked for again
  // (that took a moment, in which the old pages stood squeezed into their new room)
  const dkey = `${S.book.id}|${unit.join(',')}`;
  const datas = keepScroll && S.lastDatas?.key === dkey ? S.lastDatas.datas
    : await Promise.all(unit.map((p) => (avail.has(p) ? fetchPage(p) : null)));
  S.lastDatas = { key: dkey, datas };
  if (token !== S.token) return;
  if (isBook()) { await loadLeaves(); if (token !== S.token) return; }   // the leaves' seeds (leafSeed)
  const ref = datas.find(Boolean);
  if (!ref) return;
  (S.mmH ||= {})[S.book.id] = pageMm(ref) * ref.height / ref.width;   // the page's height (book.js: how thick the book)
  unit.forEach((p, j) => { for (const para of datas[j]?.paras || []) for (const s of para) { S.sent.set(fid(p, s.id), s); S.order.push(fid(p, s.id)); } });
  applyChrome();
  const tb = layoutNow() === 'tb' && modeNow() === 'layout';

  // scale: n pages side by side in a pane (tb: the whole window width)
  const n = unit.length, gap = 6, pad = 12 + 2;            // .pane padding 2×6 px (+2 against rounding)
  const sb = PREFS.fit === 'page' ? 0 : 10;                 // room for a thin scrollbar
  const book = isBook() && n === 1;
  const paneW = FACE ? FACE.w : tb ? $('main').clientWidth - pad - sb
    : book ? Math.min($('left').clientWidth, $('right').clientWidth) - 6 - sb / 2   // (outer padding)
    : $('left').clientWidth - pad - sb;
  const paneH = FACE ? FACE.h : $('left').clientHeight - pad;
  S.pane = [paneW, paneH];
  // the book: room on each side for the stack of pages, as if all of them lay on that side
  let k = (paneW - gap * (n - 1)) / (n * ref.width * (book ? 1 + edgeShare(ref) : 1));
  if (PREFS.fit === 'page') k = Math.min(k, (tb ? (paneH - gap) / 2 : paneH) / ref.height);
  // the book's pages a whole number of px wide: the spine and the stacks lie on whole pixels, the
  // same in a row laid out and in one frozen for a turn (else a stack shifted a fraction as a turn began)
  if (book) k = Math.floor(ref.width * k) / ref.width;
  S.k = k; S.aspect = ref.height / ref.width;

  const pagebox = $('pagebox'), trans = $('trans');
  const turning = freezeForTurn(S.turnDir, scroll), dir = S.turnDir, nLeaves = S.turnN || 1;
  S.turnDir = 0; S.turnN = 0;
  for (const b of [pagebox, trans]) for (const c of [...b.children]) if (!c.classList.contains('turning')) c.remove();
  const origRow = row(pagebox);
  const transRow = modeNow() === 'layout' ? row(tb ? pagebox : trans) : null;

  const origJobs = [], transSheets = [];
  unit.forEach((p, j) => {
    const d = datas[j];
    const so = sheet(origRow, ref, d ? null : p);
    const st = transRow ? sheet(transRow, ref, d ? null : p) : null;
    so.dataset.p = p; if (st) st.dataset.p = p;
    if (!d) return;
    // parchment grown from the page's own text (parchment.js); the translation gets its facing sheet
    Parchment.apply(so, seedFor(d, p, 0, book), ref.height / ref.width, book ? 'r' : null);
    if (st) Parchment.apply(st, seedFor(d, p, 1, book), ref.height / ref.width, book ? 'l' : null);
    S.sheets.set(p, so);
    origJobs.push(d.kind === 'pdf' ? renderPdf(so, d, p) : renderEpub(so, d, p, token));
    if (st) transSheets.push([st, d, p]);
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
    loadLeaves();
    const W = ref.width * k, H = ref.height * k, [el, er] = edgeWidths(ref, W);
    origRow.prepend(pageEdges('l', el, W, H));
    transRow?.append(pageEdges('r', er, W, H));
    // while the old pages lie over these, their stacks are not drawn: the same lines twice, one
    // over the other, made the soft edge of each a little denser (a flicker as a turn began).
    // They come in as the old ones go (bookTurn).
    if (turning.length) for (const e of [origRow, transRow]) e?.querySelector(':scope > .edges')?.classList.add('wait');
  }
  S.built?.();
  await Promise.all(origJobs);
  if (token !== S.token) return;
  if (transRow) {
    await Promise.all(transSheets.map(([st, d, p]) => renderLayout(st, d, p, token)));
    if (token !== S.token) return;
    fitAll();
  } else {
    renderList(trans, unit, datas);
  }
  $('left').scrollTop = scroll; $('right').scrollTop = scroll; if (isBook()) $('main').scrollTop = scroll;
  if (book) {
    bookShadow(origRow, transRow);
    const W = ref.width * k, H = ref.height * k;       // both turns from here, reckoned ahead
    const flat = !!document.querySelector('#pagebox iframe');
    (window.requestIdleCallback || setTimeout)(() => { for (const d of [1, -1]) PageCurl.bookFrames(W, H, d, flat); });
  }
  if (sid && (S.zh.has(sid) || S.rects.has(sid))) pin(sid, 'both');
  setHash();
  afterRender(unit);                                 // note marks, progress, action bar (features.js)
  if (dir) S.lastDir = dir;
  if (FACE) return;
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
  sh.append(el);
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
      if (doc.fonts) await doc.fonts.ready;
      const st = doc.createElement('style');
      st.textContent = hideText ? '[id^="TextContainer"]{display:none!important}' : FRAME_CSS;
      doc.head.append(st);
      doc.addEventListener('keydown', onKey);
      doc.addEventListener('click', () => closePops());
      Zoom.watch(fr);                                   // (its pinch, the reading glass over it)
      doc.body?.getBoundingClientRect();                  // lay it out now, not when it is shown
      res(doc);
    };
    fr.src = d.xhtml;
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
// an original page: `target` gets its pointer events, `toPage(e)` gives the point in page units
// (the units of S.boxes), `cursor` the element whose cursor shows it; keep: which of p's sentences
// are on it
function hitPage(target, p, toPage, cursor, keep) {
  let lines = null, of = null, n = -1;
  const at = (e) => {
    if (of !== S.boxes || n !== S.boxes.size) {             // the page's line boxes, once drawn
      of = S.boxes; n = S.boxes.size; lines = [];
      for (const [f, bs] of S.boxes) if (parseInt(f, 10) === p && (!keep || keep(f))) for (const b of bs) lines.push([f, b.x, b.y, b.x + b.w, b.y + b.h]);
    }
    const [x, y] = toPage(e);
    return nearestLine(lines, x, y);
  };
  target.addEventListener('mousemove', (e) => {
    e.hitDone = true;                                         // (not the translation's: hitTrans)
    const f = at(e);
    cursor.style.cursor = f ? 'pointer' : '';
    pointAt(f, 'page');
  });
  target.addEventListener('mouseleave', () => pointAt(null));
  target.addEventListener('click', (e) => { e.hitDone = true; const f = at(e); if (f) clickSent(f, e, 'trans'); });
}
// the translation (laid out on its page, or the list): the sentences of the block pointed into
function hitTrans(box) {
  const at = (e) => {
    const blk = e.target.closest('.tbox') || e.target.closest('.sent')?.parentElement || (e.target.tagName === 'P' ? e.target : null);
    if (!blk || !box.contains(blk)) return null;
    const lines = [];
    for (const sp of blk.querySelectorAll('.sent')) for (const r of sp.getClientRects()) lines.push([sp.dataset.sid, r.left, r.top, r.right, r.bottom]);
    return nearestLine(lines, e.clientX, e.clientY);
  };
  box.addEventListener('mousemove', (e) => { if (!e.hitDone) { e.hitDone = true; pointAt(at(e), 'trans'); } });
  box.addEventListener('mouseleave', () => pointAt(null));
  box.addEventListener('click', (e) => { if (!e.hitDone) { const f = at(e); if (f) clickSent(f, e, 'page'); } });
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
  return `api/page?book=${encodeURIComponent(S.book.id)}&p=${p}&w=${w}${bg ? '&bg=1&r=2' : ''}`;
}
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
  sh.append(layer);
  const pad = 0.002;
  for (const para of d.paras) for (const s of para) if (s.side === side) for (const [x, y, w, h] of s.rects) {
    addRect(layer, fid(p, s.id), pct(x - pad), pct(y - pad), pct(w + 2 * pad), pct(h + 2 * pad));
    addBox(fid(p, s.id), x * d.width, y * d.height, w * d.width, h * d.height);
  }
  hitPage(sh, p, (e) => { const r = sh.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * d.width, (e.clientY - r.top) / r.height * d.height]; },
    sh, (f) => S.sent.get(f)?.side === side);
}
function renderPdf(sh, d, p) {
  if (d.native) return renderSide(sh, d, p, 0);
  const img = new Image();
  img.src = pageSrc(d, p, false); img.alt = '';
  sh.append(img);
  const layer = document.createElement('div');
  layer.className = 'hl-layer';
  sh.append(layer);
  const pad = 0.002;
  for (const para of d.paras) for (const s of para) for (const [x, y, w, h] of s.rects) {
    addRect(layer, fid(p, s.id), pct(x - pad), pct(y - pad), pct(w + 2 * pad), pct(h + 2 * pad));
    addBox(fid(p, s.id), x * d.width, y * d.height, w * d.width, h * d.height);
  }
  hitPage(sh, p, (e) => { const r = sh.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * d.width, (e.clientY - r.top) / r.height * d.height]; }, sh);
}
const pct = (v) => (v * 100).toFixed(3) + '%';

async function renderEpub(sh, d, p, token) {
  const doc = await pageFrame(sh, d, false);
  if (token !== S.token) return;
  const layer = doc.createElement('div'); layer.id = 'hl-layer'; doc.body.append(layer);
  const cont = doc.querySelector('[id^="TextContainer"]');
  const lines = cont ? Array.from(cont.children) : [];
  const pad = 3;
  for (const para of d.paras) for (const s of para) for (const [li, a, b] of s.segs) {
    const el = lines[li];
    const r = el && rangeFor(doc, el, a, b);
    if (!r) continue;
    const rs = Array.from(r.getClientRects()).filter((x) => x.width > 0 && x.height > 0);
    if (!rs.length) continue;
    const x0 = Math.min(...rs.map((x) => x.left)), y0 = Math.min(...rs.map((x) => x.top));
    const x1 = Math.max(...rs.map((x) => x.right)), y1 = Math.max(...rs.map((x) => x.bottom));
    addRect(layer, fid(p, s.id), `${x0 - pad}px`, `${y0 - pad}px`, `${x1 - x0 + 2 * pad}px`, `${y1 - y0 + 2 * pad}px`);
    addBox(fid(p, s.id), x0, y0, x1 - x0, y1 - y0);
    const rot = rotationOf(doc, el, cont);
    if (rot) {
      // a slanted label stored in pieces ("Trench " + "Four", "T" + "rench Thr" + "ee"): one label
      // over all of them, centred on their union, as long as the pieces together
      const f = fid(p, s.id), q = S.rot.get(f);
      const u = q ? { x0: Math.min(q.x0, x0), y0: Math.min(q.y0, y0), x1: Math.max(q.x1, x1), y1: Math.max(q.y1, y1) }
        : { x0, y0, x1, y1 };
      S.rot.set(f, { ...rot, ...u, cx: (u.x0 + u.x1) / 2, cy: (u.y0 + u.y1) / 2,
        w: (q ? q.w : 0) + rot.w, h: Math.max(q ? q.h : 0, rot.h) });
    }
  }
  hitPage(doc.documentElement, p, (e) => [e.clientX, e.clientY], doc.documentElement);   // (the frame's px are page units)
  if (!d.boldDone) markBold(doc, lines, d);
}

// Range over characters [start, end) of el.textContent.
// A line drawn at an angle (diagram labels like "Trench One"): its angle and its own (unrotated)
// width / height in page units, so the translation can be drawn the same way.
function rotationOf(doc, el, cont) {
  const m = (node) => {
    const t = doc.defaultView.getComputedStyle(node).transform;
    if (!t || t === 'none') return [1, 0, 0, 1];
    return t.slice(t.indexOf('(') + 1, -1).split(',').map(Number);
  };
  const [a, b] = m(el);
  const deg = Math.atan2(b, a) * 180 / Math.PI;
  if (Math.abs(deg) < 2) return null;
  const s = Math.hypot(a, b) * (cont ? Math.hypot(...m(cont).slice(0, 2)) : 1);
  return { deg, w: el.offsetWidth * s, h: el.offsetHeight * s };
}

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
  const size = 64, c = doc.createElement('canvas'), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.font = `${size}px ${family}`;
  const w = Math.min(4000, Math.ceil(ctx.measureText(text).width) + 8);
  if (w < 20) return null;
  c.width = w; c.height = size * 1.5;
  ctx.font = `${size}px ${family}`;              // (a resize resets the context)
  ctx.fillText(text, 4, size * 1.1);
  const px = ctx.getImageData(0, 0, c.width, c.height).data, runs = [];
  for (let y = 0; y < c.height; y++) {
    let run = 0;
    for (let x = 0; x < c.width; x++) {
      if (px[(y * c.width + x) * 4 + 3] > 127) run++;
      else if (run) { runs.push(run); run = 0; }
    }
    if (run) runs.push(run);
  }
  if (runs.length < 20) return null;
  runs.sort((a, b) => a - b);
  return runs[runs.length >> 1] / size;
}

// ---------------------------------------------------------------- translation
function sentSpan(s, p) {
  const f = fid(p, s.id);
  const span = document.createElement('span');
  span.className = 'sent' + (s.b ? ' b' : '') + (s.i ? ' i' : '');
  span.dataset.sid = f;
  const zh = document.createElement('span'); zh.className = 'zh'; zh.textContent = zhOut(s.zh || s.en);
  const en = document.createElement('span'); en.className = 'en'; en.textContent = s.en;
  span.append(zh, en);                                // (pointed at by region: hitTrans)
  if (!S.zh.has(f)) S.zh.set(f, []);
  S.zh.get(f).push(span);
  return span;
}

function renderList(box, unit, datas) {
  let any = false;
  unit.forEach((p, j) => {
    const d = datas[j];
    if (!d) return;
    if (unit.length > 1) { const h = document.createElement('h4'); h.textContent = `第 ${p} 页`; box.append(h); }
    for (const para of d.paras) {
      const el = document.createElement('p');
      for (const s of para) {
        if (s.nl && el.childNodes.length) el.append(document.createElement('br'));
        el.append(sentSpan(s, p));
      }
      box.append(el);
      any = true;
    }
  });
  if (!any) box.innerHTML = '<p class="empty">（没有可选中的文字）</p>';
}

// Group a paragraph's line boxes into regions (one per column / block) and give each
// sentence to the region holding most of its text.
function regionsOf(para, p) {
  const lines = [];
  for (const s of para) for (const b of S.boxes.get(fid(p, s.id)) || []) {
    const L = lines[lines.length - 1];
    const cy = b.y + b.h / 2;
    if (L && Math.abs(cy - (L.y + L.h / 2)) < 0.5 * Math.min(b.h, L.h) && b.x >= L.x - b.h) {
      const x1 = Math.max(L.x + L.w, b.x + b.w), y1 = Math.max(L.y + L.h, b.y + b.h);
      L.x = Math.min(L.x, b.x); L.y = Math.min(L.y, b.y); L.w = x1 - L.x; L.h = y1 - L.y;
      L.parts.push({ id: s.id, w: b.w });
    } else lines.push({ ...b, parts: [{ id: s.id, w: b.w }] });
  }
  const regs = [];
  for (const L of lines) {
    const R = regs[regs.length - 1];
    const below = R && L.y >= R.y1 - 0.6 * L.h && L.y - R.y1 < 1.3 * L.h;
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
  for (const R of regs) {
    R.weight = new Map();
    for (const L of R.lines) for (const q of L.parts) R.weight.set(q.id, (R.weight.get(q.id) || 0) + q.w);
    R.lh = median(R.lines.map((l) => l.h));
    R.sents = [];
  }
  for (const s of para) {
    let best = null;
    for (const R of regs) if (R.weight.has(s.id) && (!best || R.weight.get(s.id) > best.weight.get(s.id))) best = R;
    (best || regs[regs.length - 1])?.sents.push(s);
  }
  const out = regs.filter((R) => R.sents.length);
  out.forEach((R, i) => { R.first = i === 0; });            // false: continues from another column
  return out;
}

// Book pages separate paragraphs by indents only. Consecutive paragraphs that follow each
// other in the same column are typeset in one box: one font size for the whole column, and
// each paragraph starts on a new line with a first-line indent.
function flowsOf(paras, p) {
  const flows = [];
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
    const same = F && !R.head && !F.head && !R.list && !F.list && Math.abs(R.lh - F.lh) < 0.15 * F.lh
      && (centredWith || (Math.abs(R.x0 - F.x0) < 1.5 * F.lh && Math.abs(R.x1 - F.x1) < 3 * F.lh))
      && R.y0 >= F.y1 - 0.6 * F.lh && R.y0 - F.y1 < 1.6 * F.lh;
    if (same) {
      F.x0 = Math.min(F.x0, R.x0); F.x1 = Math.max(F.x1, R.x1); F.y1 = Math.max(F.y1, R.y1);
      F.parts.push(R);
    } else flows.push({ x0: R.x0, y0: R.y0, x1: R.x1, y1: R.y1, lh: R.lh, parts: [R], head: R.head, list: R.list });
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

async function renderLayout(sh, d, p, token) {
  if (d.native) return renderSide(sh, d, p, 1);        // (printed: the right page where the translation goes)
  if (d.kind === 'pdf') {
    const img = new Image(); img.src = pageSrc(d, p, true); img.alt = '';
    sh.append(img);
  } else {
    await pageFrame(sh, d, true);
    if (token !== S.token) return;
  }
  const layer = pageLayer(sh, d);
  const own = (s) => s.cell || S.rot.has(fid(p, s.id));      // placed one by one, not flowed
  const cols = tableColumns(d.paras, p);
  for (const para of d.paras) for (const s of para) if (own(s)) placeOwn(layer, s, p, cols.get(s));
  const flowParas = d.paras.map((para) => para.filter((s) => !own(s))).filter((para) => para.length);
  // big step numbers ("1" two lines tall): the text beside them wraps around, as in the book
  const drops = flowParas.filter((para) => para.length === 1 && /^\d{1,2}$/.test(para[0].en))
    .flatMap((para) => S.boxes.get(fid(p, para[0].id)) || []);
  for (const F of flowsOf(flowParas, p)) {
    const el = document.createElement('div');
    el.className = 'tbox' + (F.head ? ' head' : '');
    const padX = F.lh * 0.15;
    Object.assign(el.style, {
      left: `${F.x0 - padX}px`, top: `${F.y0}px`,
      width: `${F.x1 - F.x0 + 2 * padX}px`, height: `${F.y1 - F.y0 + F.lh * 0.25}px`,
    });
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
      const tp = document.createElement('div');
      // indent a paragraph's first line, except a lone block (heading, caption) and the
      // first paragraph of a column (books don't indent those either)
      tp.className = 'tp' + (R.first && i > 0 && !F.centred ? ' indent' : '');
      for (const s of R.sents) {
        if (s.nl && tp.childNodes.length) tp.append(document.createElement('br'));   // list item
        tp.append(sentSpan(s, p));
      }
      el.append(tp);
    });
    layer.append(el);
    S.placed.push({ el, lh: F.lh, head: F.head, x0: F.x0, y0: F.y0, x1: F.x1, y1: F.y1, p,
      nlines: F.parts.reduce((n, R) => n + R.lines.length, 0) });
  }
}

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
  const L = lines.map((_, i) => band(i, (l) => l.x - F.x0));
  const R = lines.map((_, i) => band(i, (l) => F.x1 - (l.x + l.w)));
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
    const cells = para.filter((s) => s.cell);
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
  return [S.book.id, S.ui, S.k.toFixed(4), JSON.stringify(PREFS), localStorage.getItem('zhFont'), S.placed.map((q) => q.el.textContent.length).join(',')].join('|');
}
function fitAll() {
  if (!S.book || !S.placed.length) { fitAllNow(); return setByHand(); }
  const key = fitKey(), hit = FITS.get(key);
  if (hit && hit.length === S.placed.length) {
    S.placed.forEach((q, i) => { q.el.style.cssText = hit[i][0]; q.el.className = hit[i][1]; });
  } else {
    fitAllNow();
    setByHand();
    FITS.set(key, S.placed.map((q) => [q.el.style.cssText, q.el.className]));
    if (FITS.size > 60) FITS.delete(FITS.keys().next().value);
  }
  // the picture of this page for the turn is set in these sizes, not fitted again (faces.py)
  S.fitOf = S.fitOf || new Map();
  S.fitOf.set(`${S.book.id}|${S.ui}`, S.placed.map((q) => [q.el.style.cssText, q.el.className]));
  if (S.fitOf.size > 20) S.fitOf.delete(S.fitOf.keys().next().value);
}
// Type set by hand, not by machine: each block of the translation sits a hair off true, a
// fraction of a degree and of a pixel, as composed lines on an old page do (the same every time
// for the same block). Too little to notice while reading.
function setByHand() {
  if (!isBook()) return;
  S.placed.forEach((q, i) => {
    const h = Parchment.hash(`${S.ui}:${i}:${q.el.textContent.slice(0, 24)}`);
    const u = (k) => (((h >>> k) & 255) / 255 - .5) * 2;          // -1 .. 1
    const long = q.el.offsetWidth > 120;                           // long lines tilt less
    q.el.style.rotate = `${(u(0) * (long ? .22 : .5)).toFixed(3)}deg`;
    q.el.style.translate = `${(u(8) * .5).toFixed(2)}px ${(u(16) * .45).toFixed(2)}px`;
  });
}

function fitAllNow() {
  // captions and labels (a few lines) are never set larger than the original type: Chinese is
  // shorter, and a 4-line English label would come out as 2 lines of huge characters. Columns
  // of body text fill their column; headings fill their box (and are enlarged below).
  // A heading is not set larger than its own line either: "HARVESTING FROM / COMPOST" is two
  // lines in English and one in Chinese, and would come out twice the size of the headings
  // beside it (real headings are brought up to the body size below)
  for (const q of S.placed) {
    if (q.head && !q.own) q.el.style.height = `${q.y1 - q.y0 + q.lh * 0.25}px`;   // (headRoom may have cut it)
    fitBox(q.el, q.lh, q.head ? 1.1 : q.nlines && q.nlines <= 6 ? 0.95 : 2.5);
  }
  // headings: bold and at least 15% larger than the page's body text (their own line box is
  // often smaller than the body's, e.g. small caps), allowed to spill out of their box
  const bodies = S.placed.filter((q) => !q.head && q.el.textContent.length > 40);
  const body = median(bodies.map((q) => parseFloat(q.el.style.fontSize)));
  const bodyLh = median(bodies.map((q) => q.lh));
  // a paragraph set in the body type in the original stays at the body size in Chinese, even if
  // its box would take larger characters (Chinese is shorter: a 7-line paragraph would otherwise
  // come out in big type next to the normal-sized columns)
  // ... and a short paragraph in the body type (capped above as a caption) comes up to the body
  // size when it fits, so the paragraphs of one column don't differ in size
  if (bodies.length) for (const q of S.placed) {
    const f = parseFloat(q.el.style.fontSize);
    if (q.head || q.table || q.own || Math.abs(q.lh - bodyLh) >= 0.15 * bodyLh) continue;
    if (f > 1.12 * body) {
      q.el.style.fontSize = `${body}px`;
      spread(q.el, body);                  // fill the box with line spacing, not empty space below
    } else if (f < 0.97 * body) {
      q.el.style.fontSize = `${body}px`;
      q.el.style.lineHeight = '1.3';
      if (q.el.scrollHeight <= q.el.clientHeight + 1.5 && q.el.scrollWidth <= q.el.clientWidth + 1.5) spread(q.el, body);
      else { q.el.style.fontSize = `${f}px`; spread(q.el, f); }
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
  for (const q of S.placed) if (q.head && q.lh >= 0.88 * bodyLh && heads(q)) {
    const f = parseFloat(q.el.style.fontSize);
    if (body && f < body * PREFS.headScale) {
      q.el.style.fontSize = `${body * PREFS.headScale}px`;
      q.el.style.lineHeight = '1.25';
      q.el.classList.add('overflow');
    }
  }
  for (const q of S.placed) if (q.head && !q.own) headRoom(q, body);
}

// A heading's line box often reaches into the text it heads (it is larger than its original line,
// or enlarged, growing upward from a quarter line below its box: CSS .head.overflow): its bottom no
// lower than the next block's top then, set upward, and smaller if the block above leaves no room.
function headRoom(q, body) {
  const el = q.el, size = parseFloat(el.style.fontSize);
  const text = () => [...el.querySelectorAll(':scope > .tp')].reduce((h, t) => h + t.offsetHeight, 0);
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
  if (below === Infinity || (up ? q.y1 + 0.25 * q.lh : q.y0 + text()) <= below + 0.5) return;
  const bottom = Math.min(q.y1 + 0.25 * q.lh, below), h = text();
  if (h > bottom - above) el.style.fontSize = `${Math.max(Math.min(body || size, size), size * (bottom - above) / h)}px`;
  el.classList.add('overflow');
  el.style.height = `${bottom - q.y0}px`;
}

function fitBox(el, lh, maxScale = 2.5) {
  el.classList.remove('overflow');
  el.style.lineHeight = '1.3';
  const H = el.clientHeight, W = el.clientWidth;
  // clientWidth/Height are rounded to whole pixels (302.5 -> 302) while scrollWidth may round
  // up (303): a 0.5 px tolerance made the fit flicker between sizes and the binary search land
  // on a far too small one
  const fits = () => el.scrollHeight <= H + 1.5 && el.scrollWidth <= W + 1.5;
  let lo = lh * 0.2, hi = lh * maxScale;
  // start near the size the text would take if it filled the box (area of its glyphs), then
  // bisect until the step is under 0.1 px: 6-9 layouts, not 16
  const n = el.textContent.length;
  if (n && H && W) {
    const est = Math.min(hi, Math.max(lo, Math.sqrt((W * H) / (n * 1.3))));
    el.style.fontSize = `${est}px`;
    if (fits()) { lo = est; el.style.fontSize = `${Math.min(hi, est * 1.25)}px`; if (!fits()) hi = Math.min(hi, est * 1.25); else lo = Math.min(hi, est * 1.25); }
    else { hi = est; el.style.fontSize = `${est * 0.8}px`; if (fits()) lo = est * 0.8; else hi = est * 0.8; }
  }
  while (hi - lo > 0.1) {
    const mid = (lo + hi) / 2;
    el.style.fontSize = `${mid}px`;
    if (fits()) lo = mid; else hi = mid;
  }
  el.style.fontSize = `${lo}px`;
  if (!fits()) { el.classList.add('overflow'); return; }
  spread(el, lo);
}

// Spread the lines of a fitted box over its height (up to double spacing).
function spread(el, f) {
  el.style.lineHeight = '1.3';
  const H = el.clientHeight, W = el.clientWidth;
  // the text's own height: the shape floats (contour, drop numbers) are as tall as the box
  const tps = el.querySelectorAll(':scope > .tp');
  const last = tps[tps.length - 1];
  const textH = last ? last.offsetTop + last.offsetHeight : el.scrollHeight;
  const lines = Math.round(textH / (f * 1.3));
  if (lines > 1) {
    el.style.lineHeight = `${Math.min(H / lines, f * 2.0)}px`;
    if (el.scrollHeight > H + 1.5 || el.scrollWidth > W + 1.5) el.style.lineHeight = '1.3';
  }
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

function installed(stack) {          // is the first family installed?
  const first = stack.split(',')[0];
  const ctx = document.createElement('canvas').getContext('2d');
  const probe = '自给自足的意义永和Aa';
  return ['monospace', 'serif'].some((fb) => {
    ctx.font = `40px ${fb}`; const a = ctx.measureText(probe).width;
    ctx.font = `40px ${first}, ${fb}`; return ctx.measureText(probe).width !== a;
  });
}

function setupFonts() {
  const sel = $('font');
  for (const [name, stack] of FONTS) if (installed(stack)) sel.add(new Option(name, stack));
  // 京华老宋体 became the default: a choice saved before that is set aside once
  if (localStorage.getItem('zhFontDefault') !== 'kinghwa') {
    localStorage.removeItem('zhFont');
    localStorage.setItem('zhFontDefault', 'kinghwa');
  }
  const saved = localStorage.getItem('zhFont');
  if (saved && [...sel.options].some((o) => o.value === saved)) sel.value = saved;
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
  S.hover = f;
  paint();
  if (f && from === 'page' && modeNow() === 'list') S.zh.get(f)?.[0].scrollIntoView({ block: 'nearest' });
}

function pin(f, scrollTo) {
  S.pinned = f;
  S.sel = f ? [f] : [];
  paint();
  selectionChanged();
  setHash();
  if (!f || modeNow() === 'layout') return;         // layout mode: both sides already aligned
  if (scrollTo === 'trans' || scrollTo === 'both') S.zh.get(f)?.[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
  if (scrollTo === 'page' || scrollTo === 'both') scrollPageTo(f);
}

function paint() {
  for (const m of [S.rects, S.zh]) for (const [f, els] of m) for (const el of els) {
    el.classList.toggle('hover', f === S.hover);
    el.classList.toggle('pin', f === S.pinned || S.sel.includes(f));
    el.classList.toggle('noted', S.noted?.has(f) || false);
  }
  Marks.draw();                                        // (the reader's pencil and red ink, marks.js)
}

function scrollPageTo(f) {
  const b = S.boxes.get(f)?.[0], sh = S.sheets.get(parseInt(f, 10));
  if (!b || !sh) return;
  const pane = scroller();
  pane.scrollTo({ top: Math.max(0, sh.offsetTop + b.y * S.k - pane.clientHeight / 3), behavior: 'smooth' });
}

// Mirror scroll position (identical in layout mode, proportional in list mode).
function linkScroll(a, b) {
  a.addEventListener('scroll', () => {
    if (S.scrollLock === b) return;
    S.scrollLock = a;
    const ra = a.scrollHeight - a.clientHeight, rb = b.scrollHeight - b.clientHeight;
    b.scrollTop = modeNow() === 'layout' ? a.scrollTop : (ra > 0 ? a.scrollTop / ra * rb : 0);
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

init().then(() => { window.faceReady = true; });
