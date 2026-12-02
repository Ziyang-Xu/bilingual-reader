// Sentence-aligned bilingual reader. Data: data/books.json + data/<book>/pNNN.json (see build.py).
//
// Original pages: PDF = page image, EPUB = the fixed-layout page in an iframe, with an
// invisible rectangle per sentence line. Translation: "layout" mode = the same page with
// its text removed and the Chinese placed where the paragraphs are (same scale, so the
// panes scroll 1:1); "list" mode = paragraphs as a list.
// Views: single page, spread left|right (original spread | translated spread), spread
// top/bottom (original spread above the translated one). Sentence ids are "page:sN".

const PREFS = Object.assign({ layout: 'single', fit: 'width', mode: 'layout', theme: 'light', shift: false, barPin: false,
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
const fid = (p, id) => `${p}:${id}`;
const savePrefs = () => localStorage.setItem('readerPrefs', JSON.stringify(PREFS));
// Highlights: opaque colours in a layer blended with "multiply" -> overlapping line boxes
// merge into one even shape (no darker bands, no outlines) and the text stays crisp.
const FRAME_CSS = `#hl-layer { position:absolute; left:0; top:0; width:100%; height:100%; z-index:100000; pointer-events:none; mix-blend-mode:multiply; }
#hl-layer .hlrect { position:absolute; pointer-events:auto; cursor:pointer; border-radius:4px; }
#hl-layer .hlrect.hover { background:#fff0b8; }
#hl-layer .hlrect.pin { background:#ffd98a; }
#hl-layer .hlrect.noted { box-shadow:inset 0 -5px 0 #bfe6cb; }`;

// ---------------------------------------------------------------- startup
async function init() {
  S.books = await (await fetch('data/books.json', { cache: 'no-store' })).json();
  for (const b of S.books) $('book').add(new Option(b.title, b.id));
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

  seg('layoutSeg', 'layout', () => rebuild());
  seg('fitSeg', 'fit', () => rerender());
  seg('modeSeg', 'mode', () => rerender());
  seg('themeSeg', 'theme', () => {});
  $('hant').onclick = () => setHant(!PREFS.hant);
  $('shift').onclick = () => { PREFS.shift = !PREFS.shift; savePrefs(); applyChrome(); rebuild(); };
  // heading look: live preview while dragging
  $('headBtn').onclick = (e) => { e.stopPropagation(); $('headPop').hidden = !$('headPop').hidden; };
  $('headPop').onclick = (e) => e.stopPropagation();
  document.addEventListener('click', () => { $('headPop').hidden = true; });
  const showHead = () => {
    $('headScale').value = PREFS.headScale; $('headScaleV').textContent = `${PREFS.headScale.toFixed(2)}×`;
    $('headWeight').value = PREFS.headWeight; $('headWeightV').textContent = ['常规', '中等', '粗', '特粗', '特粗+描边'][PREFS.headWeight - 1];
  };
  showHead();
  $('headScale').oninput = (e) => { PREFS.headScale = +e.target.value; savePrefs(); showHead(); fitAll(); };
  $('headWeight').oninput = (e) => { PREFS.headWeight = +e.target.value; savePrefs(); showHead(); applyChrome(); };
  $('headReset').onclick = () => { PREFS.headScale = 1.3; PREFS.headWeight = 4; savePrefs(); showHead(); applyChrome(); fitAll(); };
  $('barPin').onclick = () => { PREFS.barPin = !PREFS.barPin; savePrefs(); applyChrome(); rerender(); };
  $('full').onclick = toggleFull;
  document.addEventListener('fullscreenchange', () => {
    $('full').querySelector('use').setAttribute('href', document.fullscreenElement ? '#i-exitfull' : '#i-full');
    $('full').title = document.fullscreenElement ? '退出全屏（F / Esc）' : '全屏（F）';
  });
  setupAutoHide();
  $('book').onchange = () => openBook($('book').value);
  $('page').onchange = () => openUnit(+$('page').value);
  $('prev').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  $('showEn').onchange = (e) => document.body.classList.toggle('show-en', e.target.checked);
  $('help').onclick = (e) => { e.stopPropagation(); $('helpPop').hidden = !$('helpPop').hidden; };
  document.addEventListener('click', (e) => { if (!$('helpPop').contains(e.target)) $('helpPop').hidden = true; });
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', () => { clearTimeout(S.rt); S.rt = setTimeout(rerender, 200); });
  window.addEventListener('hashchange', onHash);
  linkScroll($('left'), $('right'));
  linkScroll($('right'), $('left'));
  setInterval(pollBooks, 60000);

  const book = S.books.find((b) => b.id === h.get('book')) || S.books[0];
  $('book').value = book.id;
  await openBook(book.id, +h.get('page') || null, h.get('sid'));
}

// Segmented control bound to PREFS[key].
function seg(id, key, onChange) {
  for (const b of $(id).querySelectorAll('button')) {
    b.onclick = () => {
      if (PREFS[key] === b.dataset.v) return;
      PREFS[key] = b.dataset.v; savePrefs(); applyChrome(); onChange();
    };
  }
}

function applyChrome() {
  for (const [id, key] of [['layoutSeg', 'layout'], ['fitSeg', 'fit'], ['modeSeg', 'mode'], ['themeSeg', 'theme']])
    for (const b of $(id).querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === PREFS[key]);
  $('shift').classList.toggle('on', PREFS.shift);
  $('hant').classList.toggle('on', PREFS.hant);
  $('barPin').classList.toggle('on', PREFS.barPin);
  const c = document.body.classList;
  c.toggle('bar-pinned', PREFS.barPin);
  c.toggle('fit-width', PREFS.fit === 'width');
  // heading weight: 5 steps; the last one adds a stroke (Chinese serif fonts stop at "bold")
  const [w, stroke] = [[500, 0], [600, 0], [700, 0], [900, 0], [900, 0.035]][PREFS.headWeight - 1] || [900, 0];
  document.body.style.setProperty('--head-weight', w);
  document.body.style.setProperty('--head-stroke', stroke + 'em');
  document.body.style.setProperty('--bar-h', $('bar').offsetHeight + 'px');
  for (const t of ['light', 'dim', 'invert']) c.toggle('theme-' + t, PREFS.theme === t);
  c.toggle('mode-list', PREFS.mode === 'list');
  c.toggle('spread', PREFS.layout !== 'single');
  c.toggle('layout-tb', PREFS.layout === 'tb' && PREFS.mode === 'layout');
}

function onKey(e) {
  if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); openDrawer('search'); return; }
  if (/^(SELECT|INPUT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (featureKey(e)) return;                       // search / notes / contents / bookmarks (features.js)
  if (e.key === 'ArrowLeft') step(-1);
  else if (e.key === 'ArrowRight') step(1);
  else if (e.key === 'Escape') { if (!closePanels()) pin(null); $('helpPop').hidden = true; }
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
    || !$('helpPop').hidden || $('helpPop').matches(':hover') || !$('headPop').hidden;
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

function onHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  const b = q.get('book') || S.book.id, pg = +q.get('page') || null;
  if (b !== S.book.id) { $('book').value = b; openBook(b, pg, q.get('sid')); }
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
  if (PREFS.layout === 'single') return pages.map((p) => [p]);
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

function fillPageSelect() {
  const sel = $('page'), n = total(S.book);
  sel.innerHTML = '';
  S.units.forEach((u, i) => {
    const real = u.filter((p) => p >= 1 && p <= n);
    sel.add(new Option(real.length > 1 ? `${real[0]}–${real[1]} / ${n}` : `${real[0]} / ${n}`, i));
  });
  $('progressN').textContent = `${S.book.pages.length}/${n}`;
}

async function openBook(id, page, sid) {
  S.book = S.books.find((b) => b.id === id);
  S.units = buildUnits();
  fillPageSelect();
  if (!page) page = await savedPage(id);            // resume where reading stopped
  await openUnit(page ? unitIndexOf(page) : 0, sid);
  bookChanged();
}

function rebuild() {                     // layout / pairing changed: regroup pages
  const first = S.units[S.ui].find((p) => S.book.pages.includes(p));
  S.units = buildUnits();
  fillPageSelect();
  openUnit(unitIndexOf(first), S.pinned);
}

function rerender() { openUnit(S.ui, S.pinned, true); }

function step(d) {
  const i = S.ui + d;
  if (i >= 0 && i < S.units.length) { S.turnDir = Math.sign(d); openUnit(i); }
}

// ---------------------------------------------------------------- page turn
// The old pages are not cloned (EPUB pages are iframes: a copy or a move would reload them):
// their rows stay where they are, taken out of the flow and laid over the new ones. When the new
// pages are ready, the old sheets turn over around the spine (left edge forwards, right edge
// backwards), darkening as they rise, showing the blank back of the leaf past 90°.
function freezeForTurn(dir, newScroll) {
  for (const el of document.querySelectorAll('.row.turning')) el.remove();
  if (!dir || matchMedia('(prefers-reduced-motion: reduce)').matches) return [];
  const out = [];
  for (const box of [$('pagebox'), $('trans')]) {
    const pane = box.parentElement, br = box.getBoundingClientRect();
    for (const r of [...box.children]) {
      if (!r.classList.contains('row') || !r.querySelector('.sheet:not(.blank)')) continue;
      const rr = r.getBoundingClientRect();
      Object.assign(r.style, { position: 'absolute', margin: '0', width: `${rr.width}px`,
        left: `${rr.left - br.left}px`, top: `${rr.top - br.top - pane.scrollTop + newScroll}px` });
      r.classList.add('turning');            // (.turning: its own GPU layers, see style.css)
      out.push(r);
    }
  }
  return out;
}
function playTurn(rows, dir) {
  if (!rows.length) return;
  // start after the new pages' first paint, so the turn never shares a frame with their raster work
  requestAnimationFrame(() => requestAnimationFrame(() => startTurn(rows, dir)));
}
function startTurn(rows, dir) {
  for (const r of rows) {
    // a spread turns its outer leaf over the spine; a single page curls off the same way (pagecurl.js)
    const sheets = [...r.querySelectorAll('.sheet:not(.blank)')];
    const leaf = sheets.length > 1 ? sheets[dir > 0 ? sheets.length - 1 : 0] : sheets[0];
    if (!leaf) { r.remove(); continue; }
    PageCurl.turn(r, leaf, dir, () => r.remove());
    setTimeout(() => r.remove(), 3000);
  }
}

// ---------------------------------------------------------------- render a unit
async function fetchPage(p) {
  // no-cache = revalidate: pages are rebuilt in the background (new paragraphing, translations)
  const r = await fetch(`data/${S.book.id}/p${String(p).padStart(3, '0')}.json`, { cache: 'no-cache' });
  return r.ok ? r.json() : null;
}

async function openUnit(i, sid, keepScroll) {
  const token = ++S.token;
  const scroll = keepScroll ? $('left').scrollTop : 0;
  S.ui = i; $('page').value = i;
  S.hover = S.pinned = null; S.sel = [];
  S.rects = new Map(); S.zh = new Map(); S.boxes = new Map(); S.sheets = new Map(); S.placed = [];
  S.sent = new Map(); S.order = []; S.rot = new Map();
  const unit = S.units[i], avail = new Set(S.book.pages);
  const datas = await Promise.all(unit.map((p) => (avail.has(p) ? fetchPage(p) : null)));
  if (token !== S.token) return;
  const ref = datas.find(Boolean);
  if (!ref) return;
  unit.forEach((p, j) => { for (const para of datas[j]?.paras || []) for (const s of para) { S.sent.set(fid(p, s.id), s); S.order.push(fid(p, s.id)); } });
  applyChrome();
  const tb = PREFS.layout === 'tb' && PREFS.mode === 'layout';

  // scale: n pages side by side in a pane (tb: the whole window width)
  const n = unit.length, gap = 6, pad = 12 + 2;            // .pane padding 2×6 px (+2 against rounding)
  const sb = PREFS.fit === 'page' ? 0 : 10;                 // room for a thin scrollbar
  const paneW = (tb ? $('main').clientWidth : $('left').clientWidth) - pad - sb;
  const paneH = $('left').clientHeight - pad;
  let k = (paneW - gap * (n - 1)) / (n * ref.width);
  if (PREFS.fit === 'page') k = Math.min(k, (tb ? (paneH - gap) / 2 : paneH) / ref.height);
  S.k = k;

  const pagebox = $('pagebox'), trans = $('trans');
  const turning = freezeForTurn(S.turnDir, scroll), dir = S.turnDir;
  S.turnDir = 0;
  for (const b of [pagebox, trans]) for (const c of [...b.children]) if (!c.classList.contains('turning')) c.remove();
  const origRow = row(pagebox);
  const transRow = PREFS.mode === 'layout' ? row(tb ? pagebox : trans) : null;

  const origJobs = [], transSheets = [];
  unit.forEach((p, j) => {
    const d = datas[j];
    const so = sheet(origRow, ref, d ? null : p);
    const st = transRow ? sheet(transRow, ref, d ? null : p) : null;
    if (!d) return;
    // parchment grown from the page's own text (parchment.js); the translation gets its facing sheet
    Parchment.apply(so, Parchment.seedOf(d, p, 0), ref.height / ref.width);
    if (st) Parchment.apply(st, Parchment.seedOf(d, p, 1), ref.height / ref.width);
    S.sheets.set(p, so);
    origJobs.push(d.kind === 'pdf' ? renderPdf(so, d, p) : renderEpub(so, d, p, token));
    if (st) transSheets.push([st, d, p]);
  });
  await Promise.all(origJobs);
  if (token !== S.token) return;
  if (transRow) {
    await Promise.all(transSheets.map(([st, d, p]) => renderLayout(st, d, p, token)));
    if (token !== S.token) return;
    fitAll();
  } else {
    renderList(trans, unit, datas);
  }
  $('left').scrollTop = scroll; $('right').scrollTop = scroll;
  if (sid && S.zh.has(sid)) pin(sid, 'both');
  setHash();
  afterRender(unit);                                 // note marks, progress, action bar (features.js)
  playTurn(turning, dir);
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
  const fr = document.createElement('iframe');
  fr.setAttribute('scrolling', 'no');
  fr.width = Math.ceil(d.width); fr.height = Math.ceil(d.height);
  fr.style.transform = `scale(${S.k})`;
  sh.append(fr);
  return new Promise((res) => {
    fr.onload = async () => {
      const doc = fr.contentDocument;
      if (doc.fonts) await doc.fonts.ready;
      const st = doc.createElement('style');
      st.textContent = hideText ? '[id^="TextContainer"]{display:none!important}' : FRAME_CSS;
      doc.head.append(st);
      doc.addEventListener('keydown', onKey);
      doc.addEventListener('click', () => { $('headPop').hidden = true; $('helpPop').hidden = true; });
      res(doc);
    };
    fr.src = d.xhtml;
  });
}

// ---------------------------------------------------------------- original pages
function addRect(parent, f, l, t, w, h) {
  const el = parent.ownerDocument.createElement('div');
  el.className = 'hlrect';
  Object.assign(el.style, { left: l, top: t, width: w, height: h });
  el.addEventListener('mouseenter', () => hover(f, 'page'));
  el.addEventListener('mouseleave', () => hover(null));
  el.addEventListener('click', (e) => clickSent(f, e, 'trans'));
  parent.append(el);
  if (!S.rects.has(f)) S.rects.set(f, []);
  S.rects.get(f).push(el);
}

function addBox(f, x, y, w, h) {
  if (!S.boxes.has(f)) S.boxes.set(f, []);
  S.boxes.get(f).push({ x, y, w, h });
}

function renderPdf(sh, d, p) {
  const img = new Image();
  img.src = d.image; img.alt = '';
  sh.append(img);
  const layer = document.createElement('div');
  layer.className = 'hl-layer';
  sh.append(layer);
  const pad = 0.002;
  for (const para of d.paras) for (const s of para) for (const [x, y, w, h] of s.rects) {
    addRect(layer, fid(p, s.id), pct(x - pad), pct(y - pad), pct(w + 2 * pad), pct(h + 2 * pad));
    addBox(fid(p, s.id), x * d.width, y * d.height, w * d.width, h * d.height);
  }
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
  markBold(doc, lines, d);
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
  const stem = new Map([...fams].map(([f, g]) => [f, stemWidth(doc, f, g.text.trim())]));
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
  const size = 64, c = doc.createElement('canvas'), ctx = c.getContext('2d');
  ctx.font = `${size}px ${family}`;
  const w = Math.min(4000, Math.ceil(ctx.measureText(text).width) + 8);
  if (w < 20) return null;
  c.width = w; c.height = size * 1.5;
  ctx.font = `${size}px ${family}`;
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
  span.append(zh, en);
  span.addEventListener('mouseenter', () => hover(f, 'trans'));
  span.addEventListener('mouseleave', () => hover(null));
  span.addEventListener('click', (e) => clickSent(f, e, 'page'));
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
  if (d.kind === 'pdf') {
    const img = new Image(); img.src = d.background || d.image; img.alt = '';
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
function fitAll() {
  // captions and labels (a few lines) are never set larger than the original type: Chinese is
  // shorter, and a 4-line English label would come out as 2 lines of huge characters. Columns
  // of body text fill their column; headings fill their box (and are enlarged below).
  // A heading is not set larger than its own line either: "HARVESTING FROM / COMPOST" is two
  // lines in English and one in Chinese, and would come out twice the size of the headings
  // beside it (real headings are brought up to the body size below)
  for (const q of S.placed) fitBox(q.el, q.lh, q.head ? 1.1 : q.nlines && q.nlines <= 6 ? 0.95 : 2.5);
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
  for (let i = 0; i < 16; i++) {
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
  PREFS.hant = on; savePrefs(); applyChrome();
  document.documentElement.lang = on ? 'zh-HK' : 'zh-CN';
  if (S.book) rerender();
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
    fitAll();
  };
  sel.onchange = apply;
  apply();
}

// ---------------------------------------------------------------- highlight + scrolling
function hover(f, from) {
  S.hover = f;
  paint();
  if (f && from === 'page' && PREFS.mode === 'list') S.zh.get(f)?.[0].scrollIntoView({ block: 'nearest' });
}

function pin(f, scrollTo) {
  S.pinned = f;
  S.sel = f ? [f] : [];
  paint();
  selectionChanged();
  setHash();
  if (!f || PREFS.mode === 'layout') return;        // layout mode: both sides already aligned
  if (scrollTo === 'trans' || scrollTo === 'both') S.zh.get(f)?.[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
  if (scrollTo === 'page' || scrollTo === 'both') scrollPageTo(f);
}

function paint() {
  for (const m of [S.rects, S.zh]) for (const [f, els] of m) for (const el of els) {
    el.classList.toggle('hover', f === S.hover);
    el.classList.toggle('pin', f === S.pinned || S.sel.includes(f));
    el.classList.toggle('noted', S.noted?.has(f) || false);
  }
}

function scrollPageTo(f) {
  const b = S.boxes.get(f)?.[0], sh = S.sheets.get(parseInt(f, 10));
  if (!b || !sh) return;
  const pane = $('left');
  pane.scrollTo({ top: Math.max(0, sh.offsetTop + b.y * S.k - pane.clientHeight / 3), behavior: 'smooth' });
}

// Mirror scroll position (identical in layout mode, proportional in list mode).
function linkScroll(a, b) {
  a.addEventListener('scroll', () => {
    if (S.scrollLock === b) return;
    S.scrollLock = a;
    const ra = a.scrollHeight - a.clientHeight, rb = b.scrollHeight - b.clientHeight;
    b.scrollTop = PREFS.mode === 'layout' ? a.scrollTop : (ra > 0 ? a.scrollTop / ra * rb : 0);
    b.scrollLeft = a.scrollLeft;
    clearTimeout(S.lockTimer);
    S.lockTimer = setTimeout(() => { S.scrollLock = null; }, 80);
  }, { passive: true });
}

init();
