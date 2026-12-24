// Search, notes, table of contents, bookmarks and reading progress.
// Loaded before app.js; everything here runs only when called from app.js / the UI.
// Data lives on the server (serve.py): /api/search, /api/notes, /api/toc, /api/state.
//
// Notes are anchored by page + sentence text (not only the sentence id): pages get rebuilt
// with different sentence numbering, the text stays the same.

const F = {
  notes: [], state: { progress: {}, bookmarks: [] },
  noteByFid: new Map(),     // fid on screen -> [notes]
  toc: [], tocBook: null, tab: 'search', unit: [],
  editing: null,            // note being edited, or 'new'
  pendingNote: null,        // note to select after the next render (jump from the notes list)
  saveT: null,
};
F.ready = (async () => {
  try {
    const [n, st] = await Promise.all([api('notes'), api('state')]);
    F.notes = n; F.state = Object.assign({ progress: {}, bookmarks: [] }, st);
  } catch (e) { console.warn('notes/state not available', e); }
})();

async function api(path, method = 'GET', body) {
  const r = await fetch('/api/' + path, {
    method, cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`${method} /api/${path}: ${r.status}`);
  return r.json();
}

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
// The two editions of a book: its translation `foo` and its printed edition `foo-print` (the list has the one the reader
// chose; a note, bookmark or hit made in the other still names its own). listedBook: the book of the list `id` is one of.
const PRINT_ID = '-print';
const otherEdition = (id) => (id.endsWith(PRINT_ID) ? id.slice(0, -PRINT_ID.length) : id + PRINT_ID);
let _booksRef = null, _booksMap = null;
function bookById(id) {
  const list = S.books;
  if (_booksRef !== list) {
    _booksRef = list;
    _booksMap = new Map();
    if (list) for (let i = 0; i < list.length; i++) _booksMap.set(list[i].id, list[i]);
  }
  return _booksMap.get(id);
}
const listedBook = (id) => bookById(id) || bookById(otherEdition(id));
const inOtherEdition = (id) => !bookById(id) && !!bookById(otherEdition(id));
// the page of the listed edition `to` that is the page `page` of the book `from`, the other edition (a PDF's pages are the same
// pages in both: the translation counts them one by one, the printed edition two to a spread, a deck's slides one to a page);
// null if it cannot be told (the other way round a deck's slide and a spread's left page look alike; an EPUB is set anew)
function pageInEdition(from, page, to) {
  if (!page || to.kind !== 'pdf' || /\.epub$/i.test(to.origin || '')) return null;
  if (!to.native || from.endsWith(PRINT_ID)) return null;
  return Math.min(to.deck ? page : (page >> 1) + 1, Math.max(...to.pages));
}
// a line said for a few seconds at the foot of the window (the reader has no other place for one)
function sayLine(text) {
  let el = document.getElementById('sayLine');
  if (!el) {
    el = document.createElement('div');
    el.id = 'sayLine';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  el.textContent = text;
  el.style.opacity = '1';
  clearTimeout(sayLine.t);
  sayLine.t = setTimeout(() => { el.style.opacity = '0'; }, 6000);
}
const bookTitle = (id) => { const t = listedBook(id)?.title || id; return titleBoth(t, id).zh || t; };
const bookFull = (id) => { const b = titleBoth(listedBook(id)?.title || id, id); return b.zh ? `《${b.zh}》${b.orig && ` ${b.orig}`}` : b.orig; };
const tagsOf = (text) => [...new Set((text.match(/#[\p{L}\p{N}_\-]+/gu) || []).map((t) => t.slice(1)))];
// the printed page a sentence stands on: in a book read as printed (its sentences "l…" / "r…" by the
// side of the spread) not the page the reader counts
const printedNo = (p, sid, book) => (window.isDeckBook?.(book || S.book?.id) ? p : sid?.[0] === 'l' ? 2 * p - 2 : sid?.[0] === 'r' ? 2 * p - 1 : p);
const today = () => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------- hooks called by app.js
async function savedPage(id) {
  await F.ready;
  return F.state.progress[id] || null;
}

function bookChanged() {
  loadToc();
  if (F.tab === 'notes') renderNotes();
  document.dispatchEvent(new CustomEvent('noteschange'));
}

function afterRender(unit) {
  F.unit = unit;
  markNotes();
  // progress: remember the first page of what is on screen
  const first = unit.find((p) => S.book.pages.includes(p));
  if (first && F.state.progress[S.book.id] !== first) { F.state.progress[S.book.id] = first; saveState(); }
  updateMarkButton();
  highlightToc();
  if (F.pendingNote) {
    const fids = [...F.noteByFid].filter(([, ns]) => ns.some((n) => n.id === F.pendingNote)).map(([f]) => f);
    F.pendingNote = null;
    if (fids.length) { S.sel = sortFids(fids); S.pinned = S.sel[0]; paint(); scrollToSel(); }
  }
  selectionChanged();
}

function clickSent(f, e, scrollTo) {
  if (e.shiftKey && S.sel.length) {                 // extend the selection to a range
    const a = S.order.indexOf(S.sel[0]), b = S.order.indexOf(f);
    if (a >= 0 && b >= 0) {
      S.sel = S.order.slice(Math.min(a, b), Math.max(a, b) + 1);
      S.pinned = S.sel[0];
      paint(); setHash(); selectionChanged();
      return;
    }
  }
  if (S.sel.length === 1 && S.sel[0] === f) pin(null);
  else pin(f, scrollTo);
}

function featureKey(e) {
  const k = e.key;
  if (/^[nNtTbBwWkK/]$/.test(k)) e.preventDefault();     // don't let the key land in the box we focus
  if (k === '/') { openDrawer('search'); return true; }
  if (k === 'n' || k === 'N') { if (S.sel.length) openEditor('new'); else openDrawer('notes'); return true; }
  if (k === 't' || k === 'T') { toggleDrawer('toc'); return true; }
  if (k === 'b' || k === 'B') { toggleBookmark(); return true; }
  if (k === 'w' || k === 'W') { window.Postcard?.away(); window.Cards?.sentence(); return true; }
  if (k === 'k' || k === 'K') { window.Postcard?.sentence(); return true; }
  return false;
}

function closePanels() {                             // Esc: editor, then drawer, then selection
  if (F.editing) { closeEditor(); return true; }
  if (drawerOpen()) { closeDrawer(); return true; }
  return false;
}

// The drawer takes a column on the right: re-layout the pages for the new width.
// It slides in and out, and the pages go smaller or larger with it, slowly: the browser holds the
// window as it was, lays the pages out again for the new width and draws them, and then moves
// and scales the pages as they were into the pages as they are (app.js, steady).
const drawerOpen = () => !!F.drawerWant;            // (as asked: the layout follows when it is drawn)
function setDrawer(open) {
  if (drawerOpen() === open) return;
  const d = $('drawer');
  F.drawerWant = open;
  // the drawer slides in (or out) and the pages, laid out again beside it, move and shrink (or
  // grow) from where they were to where they are now (app.js, steady: a view transition)
  if (!document.startViewTransition) {
    d.hidden = !open; document.body.classList.toggle('drawer-open', open); return rerender();
  }
  return steady(() => {
    d.hidden = !open;
    document.body.classList.toggle('drawer-open', open);
    return openUnit(S.ui, S.pinned, true);
  }, open ? 'drawer-open' : 'drawer-close');
}
function closeDrawer() { return setDrawer(false); }
// the drawer shut, and the window come to rest without it (before the book is moved)
async function shutDrawer() {
  if (!drawerOpen()) return;
  await closeDrawer();
  await vtNow?.finished.catch(() => {});
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}

// ---------------------------------------------------------------- notes on the page
function anchorFid(a, unitSet, normCache) {
  if (unitSet ? !unitSet.has(a.page) : !F.unit.includes(a.page)) return null;
  const direct = fid(a.page, a.sid), dSent = S.sent.get(direct);
  const want = norm(a.en);
  if (dSent && norm(dSent.en) === want) return direct;
  let byPage = normCache?.get(a.page);
  if (!byPage) {
    byPage = [];
    for (const f of S.order) {
      if (parseInt(f, 10) !== a.page) continue;
      byPage.push([f, norm(S.sent.get(f)?.en)]);
    }
    normCache?.set(a.page, byPage);
  }
  const pre = want.slice(0, 40);
  let loose = null;
  for (let i = 0; i < byPage.length; i++) {
    const [f, en] = byPage[i];
    if (en === want) return f;
    if (!loose && pre.length > 12 && (en.startsWith(pre) || want.startsWith(en.slice(0, 40)))) loose = f;
  }
  return loose;
}

function markNotes() {
  F.noteByFid = new Map();
  const bid = S.book?.id;
  if (bid && F.notes.length) {
    const unitSet = new Set(F.unit);
    const normCache = new Map();
    for (const n of F.notes) {
      if (n.book !== bid) continue;
      for (const a of n.anchors || []) {
        const f = anchorFid(a, unitSet, normCache);
        if (!f) continue;
        let list = F.noteByFid.get(f);
        if (!list) { list = []; F.noteByFid.set(f, list); }
        if (!list.includes(n)) list.push(n);
      }
    }
  }
  S.noted = new Set(F.noteByFid.keys());
  paint();
}

const sortFids = (fids) => fids.slice().sort((a, b) => S.order.indexOf(a) - S.order.indexOf(b));

function scrollToSel() {
  const f = S.sel[0];
  if (!f) return;
  if (modeNow() === 'list') S.zh.get(f)?.[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
  scrollPageTo(f);
}

// Bottom panel: what is selected, its notes, the editor.
function selectionChanged() {
  const pop = $('notePop');
  if (!S.sel.length && !F.editing) { pop.hidden = true; return; }
  pop.hidden = false;
  const notes = [...new Set(S.sel.flatMap((f) => F.noteByFid.get(f) || []))];
  $('npInfo').textContent = S.sel.length ? `${S.sel.length} 句` : '';
  $('npInfo').title = S.sel.length === 1 ? 'Shift+点击另一句可选一段' : '';
  $('npAdd').hidden = !S.sel.length || !!F.editing;
  $('npCopy').hidden = !S.sel.length;
  $('npCard').hidden = S.sel.length !== 1 || !S.sent.get(S.sel[0])?.en || !!F.editing;
  $('npPost').hidden = $('npCard').hidden;
  $('npSay').hidden = !S.sel.length || !S.sent.get(S.sel[0])?.en || !!F.editing;
  $('npNotes').innerHTML = '';
  for (const n of notes) $('npNotes').append(noteCard(n, { compact: true }));
  // the translator's own notes (a translation brought in by tools/align), under the reader's
  const theirs = selectionQuote().flatMap((s) => s.tn || []);
  for (const n of theirs) $('npNotes').append(translatorCard(n));
  if (theirs.length && S.book?.credit) {
    $('npNotes').append(Object.assign(document.createElement('div'), { className: 'tcredit', textContent: `译文与译注：${S.book.credit}` }));
  }
  $('npEditor').hidden = !F.editing;
  besideBook(pop, !!(theirs.length || notes.length || F.editing));
}

// Notes to read or one to write: the bar goes beside the book, on the desk, where there is room for it, and not over the lines it is
// about and those after them
function besideBook(pop, wanted) {
  pop.classList.remove('beside');
  pop.style.left = pop.style.width = '';
  // (the translation as a list takes the other half of the window: nothing beside to go to)
  const sheets = wanted && modeNow() !== 'list' ? [...document.querySelectorAll('#main .sheet')].map((e) => e.getBoundingClientRect()).filter((r) => r.width) : [];
  if (!sheets.length) return;
  const left = Math.min(...sheets.map((r) => r.left)), right = Math.max(...sheets.map((r) => r.right));
  const drawer = $('drawer'), end = drawer.hidden ? innerWidth : drawer.getBoundingClientRect().left;
  const room = left >= end - right ? left : end - right, w = Math.min(480, room - 28);
  if (w < 300) return;
  pop.classList.add('beside');
  pop.style.width = `${w}px`;
  pop.style.left = `${room === left ? left - 14 - w : right + 14}px`;
}
addEventListener('resize', () => { if (!$('notePop').hidden && S.sel.length) selectionChanged(); });

// q: the words of the translation the note is on; k: its kinds; t: the note
function translatorCard(n) {
  const el = document.createElement('div');
  el.className = 'ncard compact tcard';
  el.innerHTML = `<div class="nmeta">译注${n.k?.length ? ` · ${esc(n.k.join('、'))}` : ''}</div>`
    + `<div class="ntext">${n.q ? `<b>${esc(zhOut(n.q))}</b>　` : ''}${esc(zhOut(n.t))}</div>`;
  return el;
}

function selectionQuote() {
  return S.sel.map((f) => S.sent.get(f)).filter(Boolean);
}

function openEditor(note) {
  if (note === 'new' && !S.sel.length) return;
  F.editing = note;
  const sents = note === 'new' ? selectionQuote() : (note.anchors || []);
  $('neQuote').innerHTML = `<div class="q-en">${esc(sents.map((s) => s.en).join(' '))}</div>`
    + `<div class="q-zh">${esc(zhOut(sents.map((s) => s.zh).join('')))}</div>`;
  $('neText').value = note === 'new' ? '' : note.text;
  selectionChanged();
  $('neText').focus();
}

function closeEditor() {
  F.editing = null;
  selectionChanged();
}

async function saveEditor() {
  const text = $('neText').value.trim();
  const tags = tagsOf(text);
  let newId = null;
  if (F.editing === 'new') {
    if (!text && !confirm('笔记内容为空，仍然保存为摘录吗？')) return;
    const anchors = S.sel.map((f) => { const s = S.sent.get(f); return { page: parseInt(f, 10), sid: s.id, en: s.en, zh: s.zh }; });
    const n = await api('notes', 'POST', { book: S.book.id, page: anchors[0].page, anchors, text, tags });
    F.notes.push(n);
    newId = n.id;
  } else {
    const n = await api('notes/' + F.editing.id, 'PUT', { text, tags });
    Object.assign(F.editing, n);
  }
  F.editing = null;
  markNotes();
  selectionChanged();
  if (F.tab === 'notes' && drawerOpen()) renderNotes();
  document.dispatchEvent(new CustomEvent('noteschange', { detail: { newId } }));
}

async function deleteNote(n) {
  if (!confirm('删除这条笔记？')) return;
  await api('notes/' + n.id, 'DELETE');
  F.notes = F.notes.filter((x) => x.id !== n.id);
  markNotes();
  selectionChanged();
  if (drawerOpen() && F.tab === 'notes') renderNotes();
  document.dispatchEvent(new CustomEvent('noteschange'));
}

function noteCard(n, { compact = false, query = '' } = {}) {
  const el = document.createElement('div');
  el.className = 'ncard' + (compact ? ' compact' : '');
  const en = (n.anchors || []).map((a) => a.en).join(' '), zh = (n.anchors || []).map((a) => a.zh).join('');
  el.innerHTML = `
    <div class="nmeta">${compact ? '' : `<span class="nbook">${esc(bookTitle(n.book))}</span>${inOtherEdition(n.book) ? ' <span class="muted" title="这条笔记是在另一个版本（译文 / 原版）里做的">（另一版本）</span>' : ''} · `}p.${printedNo(n.page, n.anchors?.[0]?.sid, n.book)} · ${esc((n.updated || n.created || '').slice(0, 10))}
      <span class="nact"><button data-a="go" class="icon" title="跳到原文"><svg class="ic"><use href="#i-go"/></svg></button><button data-a="edit" class="icon" title="编辑"><svg class="ic"><use href="#i-edit"/></svg></button><button data-a="del" class="icon" title="删除"><svg class="ic"><use href="#i-del"/></svg></button></span></div>
    ${compact ? '' : `<div class="q-zh">${mark(zh, query)}</div><div class="q-en">${mark(en, query)}</div>`}
    ${n.text ? `<div class="ntext">${linkTags(mark(n.text, query))}</div>` : ''}`;
  el.querySelector('[data-a=go]').onclick = () => goNote(n);
  el.querySelector('[data-a=edit]').onclick = () => { if (!compact) goNote(n); openEditor(n); };
  el.querySelector('[data-a=del]').onclick = () => deleteNote(n);
  for (const t of el.querySelectorAll('.tag')) t.onclick = () => { F.tagFilter = t.dataset.tag; openDrawer('notes'); };
  if (compact) el.querySelector('[data-a=go]').hidden = true;
  return el;
}

const linkTags = (html) => html.replace(/#([\p{L}\p{N}_\-]+)/gu, (m, t) => `<span class="tag" data-tag="${t}">#${t}</span>`);

function goNote(n) {
  F.pendingNote = n.id;
  go(n.book, n.page, null);
}

async function go(book, page, sid) {
  if (!S.books.find((b) => b.id === book)) {          // translated since the page was loaded
    S.books = await (await fetch('data/books.json', { cache: 'no-cache' })).json();
  }
  if (!S.books.find((b) => b.id === book)) {
    // made in the other edition of the book (its translation, or its printed edition: the list has the one
    // the reader chose): that one opened, at the same page if that can be told, and said so; not a book that is not there
    const there = S.books.find((b) => b.id === otherEdition(book));
    if (!there) { sayLine('这本书已不在书目里。'); return; }
    page = pageInEdition(book, page, there);
    sayLine(`这条记录是在${there.native ? '译文' : '原版'}里做的，书目里现在是${there.native ? '原版' : '译文'}：已打开现在的版本` + (page ? '，翻到对应的页。' : '，页码对不上，在你上次读到的地方。'));
    book = there.id; sid = null; F.pendingNote = null;
  }
  if (book !== S.book.id) openBook(book, page, sid);
  else if (!page || unitIndexOf(page) === S.ui) { if (sid) pin(sid, 'both'); }   // (here already: not set again)
  else steady(() => openUnit(unitIndexOf(page), sid));   // (the window held till the pages are drawn)
}

function copySelection() {
  const s = selectionQuote();
  const en = s.map((x) => x.en).join(isNative() ? '' : ' ');
  const text = [en, zhOut(s.map((x) => x.zh).join(''))].filter(Boolean).join('\n')
    + `\n— ${bookFull(S.book.id)}，第 ${printedNo(parseInt(S.sel[0], 10), s[0]?.id)} 页`;
  navigator.clipboard?.writeText(text);
  const use = $('npCopy').querySelector('use');
  use.setAttribute('href', '#i-done'); $('npCopy').classList.add('on');
  setTimeout(() => { use.setAttribute('href', '#i-copy'); $('npCopy').classList.remove('on'); }, 1200);
}

// ---------------------------------------------------------------- drawer
function openDrawer(tab) {
  F.tab = F.lastTab = tab;
  closeCatalog();
  setDrawer(true);
  for (const b of $('dtabs').querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === tab);
  $('dTitle').textContent = $('dtabs').querySelector(`[data-v=${tab}]`)?.title || '';
  for (const sec of $('drawer').querySelectorAll('[data-pane]')) sec.hidden = sec.dataset.pane !== tab;
  if (tab === 'search') { $('q').focus(); $('q').select(); }
  if (tab === 'notes') renderNotes();
  if (tab === 'toc') renderToc();
  if (tab === 'marks') renderMarks();
}

function toggleDrawer(tab) {
  if (drawerOpen() && F.tab === tab) closePanels();
  else openDrawer(tab);
}

// ---------------------------------------------------------------- search
function markRe(q) {
  const terms = String(q || '').split(/\s+/).filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return terms.length ? new RegExp(`(${terms.map(esc).join('|')})`, 'gi') : null;
}
function mark(text, q) {
  const h = esc(text);
  const re = q instanceof RegExp ? q : markRe(q);
  return re ? h.replace(re, '<mark>$1</mark>') : h;
}

const HITS = 8;                                         // (of any one book, searching all of them: the rest on asking)
async function runSearch() {
  const q = $('q').value.trim(), scope = F.qScope || 'all';
  const box = $('qResults'), info = $('qInfo');
  if (!q) { box.innerHTML = ''; info.textContent = '输入中文或英文，多个词用空格分开（同时包含）'; return; }
  const token = (F.qToken = (F.qToken || 0) + 1);
  const url = `search?q=${encodeURIComponent(q)}&limit=300` + (scope === 'book' ? `&book=${encodeURIComponent(S.book.id)}` : `&first=${encodeURIComponent(S.book?.id || '')}&per=${HITS}`);
  // (the first search after the server starts reads the whole library through: say that it is at it)
  const slow = setTimeout(() => { if (token === F.qToken) info.textContent = '查找中…（第一次搜索要读一遍整个书库）'; }, 250);
  const res = await api(url);
  clearTimeout(slow);
  if (token !== F.qToken) return;
  const re = markRe(q);
  // notes matching the query
  const ql = q.toLowerCase().split(/\s+/);
  const notes = F.notes.filter((n) => (scope === 'all' || n.book === S.book.id)
    && ql.every((t) => (n.text + ' ' + (n.anchors || []).map((a) => a.en + a.zh).join(' ')).toLowerCase().includes(t)));
  info.textContent = `原文、译文 ${res.total.toLocaleString()} 处，笔记 ${notes.length} 条`;
  box.innerHTML = '';
  const frag = document.createDocumentFragment();
  if (notes.length) {
    const h = document.createElement('h5'); h.textContent = `笔记 · ${notes.length}`; frag.append(h);
    for (const n of notes) frag.append(noteCard(n, { query: re }));
  }
  const hitEl = (hit) => {
    // (the model's own talk is not in the book: sane.js. What is found only there is not listed, else the original stands alone)
    const talk = Sane.talk(hit.zh || '', hit.en || '');
    if (talk && !ql.every((t) => (hit.en || '').toLowerCase().includes(t))) return null;
    const el = document.createElement('div');
    el.className = 'hit';
    el.innerHTML = `<span class="pg">${printedNo(hit.page, hit.sid, hit.book)}</span><div><div class="q-zh">${talk ? '' : mark(zhOut(hit.zh), re)}</div><div class="q-en">${mark(hit.en, re)}</div></div>`;
    el.onclick = () => go(hit.book, hit.page, fid(hit.page, hit.sid));
    return el;
  };
  const groups = new Map();
  for (const hit of res.hits) groups.set(hit.book, [...(groups.get(hit.book) || []), hit]);
  for (const [book, hits] of groups) {
    const h = document.createElement('h5'), all = res.per_book[book], group = document.createElement('div');
    h.textContent = `${bookTitle(book)} · ${all}`;
    group.append(...hits.map(hitEl).filter(Boolean));
    frag.append(h, group);
    if (all <= hits.length) continue;
    const more = document.createElement('button');
    more.className = 'more'; more.textContent = `这本书里的其余 ${all - hits.length} 处`;
    more.onclick = async () => {
      more.disabled = true;
      const one = await api(`search?q=${encodeURIComponent(q)}&limit=1000&book=${encodeURIComponent(book)}`);
      if (token !== F.qToken) return;
      group.replaceChildren(...one.hits.map(hitEl).filter(Boolean)); more.remove();
    };
    frag.append(more);
  }
  if (!res.total && !notes.length) box.innerHTML = '<p class="empty">没有找到</p>';
  else box.append(frag);
}

// ---------------------------------------------------------------- notes list + export
function filteredNotes() {
  const q = $('nq').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const scopeAll = (F.nScope || 'all') === 'all', bid = S.book?.id, tag = F.tagFilter;
  const out = [];
  for (const n of F.notes) {
    if (!scopeAll && n.book !== bid) continue;
    if (tag && !(n.tags || []).includes(tag)) continue;
    if (q.length) {
      let hay = (n.text || '') + ' ' + (n.tags || []).join(' ');
      const anc = n.anchors || [];
      for (let i = 0; i < anc.length; i++) hay += ' ' + (anc[i].en || '') + (anc[i].zh || '');
      hay = hay.toLowerCase();
      let ok = true;
      for (let i = 0; i < q.length; i++) if (!hay.includes(q[i])) { ok = false; break; }
      if (!ok) continue;
    }
    out.push(n);
  }
  const titles = new Map();
  const titleOf = (id) => {
    let t = titles.get(id);
    if (t === undefined) { t = bookTitle(id); titles.set(id, t); }
    return t;
  };
  return out.sort((a, b) => (a.book === b.book ? a.page - b.page : titleOf(a.book).localeCompare(titleOf(b.book))));
}

function renderNotes() {
  const tags = new Map();
  for (const n of F.notes) for (const t of n.tags || []) tags.set(t, (tags.get(t) || 0) + 1);
  const tb = $('nTags'), tFrag = document.createDocumentFragment();
  tb.innerHTML = '';
  for (const [t, c] of [...tags].sort((a, b) => b[1] - a[1])) {
    const b = document.createElement('button');
    b.className = 'chip' + (F.tagFilter === t ? ' on' : '');
    b.textContent = `#${t} ${c}`;
    b.onclick = () => { F.tagFilter = F.tagFilter === t ? null : t; renderNotes(); };
    tFrag.append(b);
  }
  tb.append(tFrag);
  const list = $('nList'), notes = filteredNotes(), nFrag = document.createDocumentFragment();
  list.innerHTML = '';
  $('nInfo').textContent = `${notes.length} 条` + (F.tagFilter ? ` · #${F.tagFilter}` : '');
  let lastBook = null;
  const qRe = markRe($('nq').value.trim());
  for (const n of notes) {
    if (n.book !== lastBook) {
      lastBook = n.book;
      const h = document.createElement('h5'); h.textContent = bookTitle(n.book); nFrag.append(h);
    }
    nFrag.append(noteCard(n, { query: qRe }));
  }
  if (!F.notes.length) list.innerHTML = '<p class="empty">还没有笔记。点击一句话（Shift+点击选一段），再点「添加笔记」或按 N。</p>';
  else list.append(nFrag);
}

function exportNotes() {
  const notes = filteredNotes();
  const base = location.origin + location.pathname;
  let md = `# 读书笔记\n\n导出于 ${today()} · ${notes.length} 条` + (F.tagFilter ? ` · #${F.tagFilter}` : '') + '\n';
  let lastBook = null;
  for (const n of notes) {
    if (n.book !== lastBook) { lastBook = n.book; md += `\n## ${bookFull(n.book)}\n`; }
    const a0 = (n.anchors || [])[0];
    const link = `${base}#book=${encodeURIComponent(n.book)}&page=${n.page}` + (a0 ? `&sid=${encodeURIComponent(fid(a0.page, a0.sid))}` : '');
    md += `\n### 第 ${printedNo(n.page, a0?.sid, n.book)} 页` + ((n.tags || []).length ? ' · ' + n.tags.map((t) => '#' + t).join(' ') : '') + '\n\n';
    const zh = (n.anchors || []).map((a) => a.zh).join('');
    const native = S.books.find((b) => b.id === n.book)?.native;
    md += `> ${(n.anchors || []).map((a) => a.en).join(native ? '' : ' ')}\n` + (zh ? `>\n> ${zh}\n` : '') + '\n';
    if (n.text) md += n.text + '\n\n';
    md += `[打开原书](${link}) · ${(n.created || '').slice(0, 10)}\n`;
  }
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `读书笔记-${today()}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------------------------------------------------------------- table of contents
async function loadToc() {
  const id = S.book.id;
  if (F.tocBook === id) return;
  F.tocBook = id; F.toc = [];
  try { F.toc = await api('toc?book=' + encodeURIComponent(id)); } catch (e) { F.toc = []; }
  if (F.tocBook !== id) return;
  if (drawerOpen() && F.tab === 'toc') renderToc();
  highlightToc();
}

function currentPage() {
  return F.unit.find((p) => S.book.pages.includes(p)) || F.unit[0];
}

function tocTitleAt(p) {
  let t = null;
  for (const e of F.toc) if (e.page <= p) t = e.title;
  return t;
}

function renderToc() {
  const box = $('tocList');
  box.innerHTML = '';
  if (!F.toc.length) { box.innerHTML = '<p class="empty">这本书没有目录信息（PDF 未带书签）。</p>'; return; }
  const built = new Set(S.book.pages), frag = document.createDocumentFragment();
  for (const e of F.toc) {
    const el = document.createElement('div');
    el.className = 'toc' + (built.has(e.page) ? '' : ' todo');
    el.style.paddingLeft = `${10 + e.level * 16}px`;
    el.dataset.page = e.page;
    el.innerHTML = `<span>${esc(e.title)}</span><span class="pg">${e.label ?? e.page}</span>`;
    el.title = built.has(e.page) ? '' : '这一页还没有翻译，会跳到之后最近的已译页';
    el.onclick = () => go(S.book.id, e.page, null);
    frag.append(el);
  }
  box.append(frag);
  highlightToc();
}

function highlightToc() {
  const list = $('tocList');
  if (!list || !list.childElementCount) return;
  const p = currentPage();
  let cur = null;
  for (const el of list.querySelectorAll('.toc')) { el.classList.remove('cur'); if (+el.dataset.page <= p) cur = el; }
  if (cur) { cur.classList.add('cur'); if (drawerOpen() && F.tab === 'toc') cur.scrollIntoView({ block: 'nearest' }); }
}

// ---------------------------------------------------------------- bookmarks + progress
function saveState() {
  if (typeof FACE !== 'undefined' && FACE) return;          // the turn's photographer (faces.py) keeps nothing
  clearTimeout(F.saveT);
  F.saveT = setTimeout(() => api('state', 'PUT', F.state).catch((e) => console.warn(e)), 1200);
}

function markAt(p) {
  return F.state.bookmarks.find((m) => m.book === S.book.id && F.unit.includes(m.page) && (p == null || m.page === p));
}

function updateMarkButton() {
  $('btnMark').classList.toggle('on', !!markAt());
}

function toggleBookmark() {
  const m = markAt();
  if (m) F.state.bookmarks = F.state.bookmarks.filter((x) => x !== m);
  else {
    const p = currentPage();
    const first = S.order.filter((f) => parseInt(f, 10) === p).map((f) => (isNative() ? S.sent.get(f)?.en : S.sent.get(f)?.zh)).find(Boolean) || '';
    F.state.bookmarks.push({ book: S.book.id, page: p, title: tocTitleAt(p) || first.slice(0, 30), created: today() });
  }
  saveState();
  updateMarkButton();
  if (drawerOpen() && F.tab === 'marks') renderMarks();
}

function renderMarks() {
  const box = $('markList');
  box.innerHTML = '';
  // current book first, then the others; pages in order
  const marks = F.state.bookmarks.slice().sort((a, b) => (a.book === b.book ? a.page - b.page
    : (b.book === S.book.id) - (a.book === S.book.id) || bookTitle(a.book).localeCompare(bookTitle(b.book))));
  if (!marks.length) { box.innerHTML = '<p class="empty">还没有书签。按 B 或点工具栏的书签按钮，给当前页加书签。</p>'; return; }
  let lastBook = null;
  const frag = document.createDocumentFragment();
  for (const m of marks) {
    if (m.book !== lastBook) { lastBook = m.book; const h = document.createElement('h5'); h.textContent = bookTitle(m.book); frag.append(h); }
    const el = document.createElement('div');
    el.className = 'toc';
    el.innerHTML = `<span>${esc(m.title || '书签')}</span><span class="pg">${pageLabel(S.books.find((b) => b.id === m.book), m.page)}</span><button class="x" title="删除书签">×</button>`;
    el.onclick = (e) => {
      if (e.target.classList.contains('x')) {
        F.state.bookmarks = F.state.bookmarks.filter((x) => x !== m); saveState(); renderMarks(); updateMarkButton(); return;
      }
      go(m.book, m.page, null);
    };
    frag.append(el);
  }
  box.append(frag);
}

// ---------------------------------------------------------------- wiring (after app.js defined $, S ...)
document.addEventListener('DOMContentLoaded', function wire() {
  $('btnToc').onclick = () => (drawerOpen() ? closePanels() : openDrawer(F.lastTab || 'toc'));   // 索引
  $('btnMark').onclick = () => toggleBookmark();
  $('dClose').onclick = () => closeDrawer();
  for (const b of $('dtabs').querySelectorAll('button')) b.onclick = () => openDrawer(b.dataset.v);
  let t;
  $('q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(runSearch, 220); });
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') runSearch(); if (e.key === 'Escape') closePanels(); });
  for (const b of $('qScope').querySelectorAll('button')) b.onclick = () => {
    F.qScope = b.dataset.v;
    for (const x of $('qScope').querySelectorAll('button')) x.classList.toggle('on', x === b);
    runSearch();
  };
  for (const b of $('nScope').querySelectorAll('button')) b.onclick = () => {
    F.nScope = b.dataset.v;
    for (const x of $('nScope').querySelectorAll('button')) x.classList.toggle('on', x === b);
    renderNotes();
  };
  let tn = 0;
  $('nq').addEventListener('input', () => { clearTimeout(tn); tn = setTimeout(renderNotes, 120); });
  $('nq').addEventListener('keydown', (e) => { if (e.key === 'Escape') closePanels(); });
  $('nExport').onclick = exportNotes;
  const nSpread = $('nSpread');
  if (nSpread) nSpread.onclick = () => window.NotePaper?.spread?.($('nq')?.value || '');
  const qSpread = $('qSpread');
  if (qSpread) qSpread.onclick = () => window.NotePaper?.spread?.($('q')?.value || '');
  for (const b of $('libFilter').querySelectorAll('button')) b.onclick = () => {
    F.libFilter = b.dataset.v;
    for (const x of $('libFilter').querySelectorAll('button')) x.classList.toggle('on', x === b);
    if (F.libData) drawLibrary(); else renderLibrary();
  };
  // the one switch for translating at all (config.json "translate", off to start with): above the filter row
  const sw = document.createElement('div');
  sw.className = 'drow';
  sw.innerHTML = `<label class="swrow" id="libTranslateRow" title="翻译总开关：关着时一本也不翻译、不加载模型。只翻译在书目里选了「改为翻译」的书"><svg><use href="#i-en"/></svg><span>翻译<span class="muted" id="libTranslateNote"></span></span><input type="checkbox" id="libTranslate"><i class="sw"></i></label>`;
  $('libFilter').closest('.drow').before(sw);
  $('libTranslate').onchange = async (ev) => {
    const on = ev.target.checked;
    try { await api('translate', 'PUT', { on }); F.translate = on; } catch (err) { console.warn(err); ev.target.checked = !on; }
    renderLibrary();
  };
  $('catClose').onclick = () => closeCatalog();
  let tl;
  $('libQ').addEventListener('input', () => { clearTimeout(tl); tl = setTimeout(() => (F.libData ? drawLibrary() : renderLibrary()), 150); });
  $('libQ').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeCatalog(); }
    if (e.key === 'Enter') $('libTree').querySelector('.lbook.open')?.click();
  });
  $('libTree').addEventListener('click', onLibTreeClick);
  $('libTree').addEventListener('toggle', (ev) => {
    const det = ev.target;
    if (!det || det.tagName !== 'DETAILS' || !det.dataset.cat) return;
    const key = 'cat:' + det.dataset.cat;
    det.open ? F.libOpen.add(key) : F.libOpen.delete(key);
    localStorage.setItem('libOpen', JSON.stringify([...F.libOpen]));
  }, true);
  $('npAdd').onclick = () => openEditor('new');
  const npMap = $('npMap');
  if (npMap && localStorage.getItem('studyMap') !== '1') npMap.remove();   // (the map is off unless asked for)
  else if (npMap) npMap.onclick = () => {
    const q = selectionQuote().map((s) => `${s.zh || ''} ${s.en || ''}`).join(' ').trim();
    const hit = /(奥匈|奥地利|哈布斯堡|维也纳|法国|法兰西|巴黎|英国|伦敦|德国|普鲁士|柏林|俄国|俄罗斯|莫斯科|奥斯曼|君士坦丁堡|意大利|罗马|西班牙|荷兰|瑞典|波兰|中国|大清|北京|日本|东京|美国|华盛顿|巴西|里约|印度|波斯|埃及|Austria|Habsburg|Vienna|France|Paris|Britain|London|Germany|Prussia|Berlin|Russia|Ottoman|Italy|Rome|Spain|China|Japan|America|Brazil)/i.exec(q);
    window.BookAnim?.openMap?.(hit ? hit[1] : q.slice(0, 16));
  };
  $('npCopy').onclick = copySelection;
  $('npClose').onclick = () => { if (F.editing) closeEditor(); pin(null); };
  $('neSave').onclick = () => saveEditor().catch((e) => alert('保存失败：' + e.message));
  $('neCancel').onclick = () => closeEditor();
  $('neText').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('neSave').click(); }
    if (e.key === 'Escape') { e.stopPropagation(); closeEditor(); }
  });
});

// ---------------------------------------------------------------- library: folders, books, progress
// the catalogue (书目): a card of every book, in the study; found by its name in either language
const catalogOpen = () => !$('catalog').hidden;
function openCatalog() {
  closeDrawer(); closePops();
  $('catalog').hidden = false;
  renderLibrary();
  $('libQ').focus({ preventScroll: true });
}
function closeCatalog() {
  if (!catalogOpen()) return false;
  $('catalog').hidden = true; clearTimeout(F.libT); $('libQ').blur();
  return true;
}
window.openCatalog = openCatalog; window.closeCatalog = closeCatalog;
document.addEventListener('titles', () => { if (catalogOpen()) renderLibrary(); });
F.libFilter = 'all';
F.libOpen = new Set(JSON.parse(localStorage.getItem('libOpen') || '[]'));
F.shelves = { overrides: {}, merges: {}, names: {}, colors: {} };
const CAT_PALETTE = ['#7b2632', '#2c5442', '#294866', '#8d6424', '#5b3964', '#2a5f63', '#7a4424', '#4d5830'];
function catColorOf(catKey) {
  if (F.shelves?.colors?.[catKey]) return F.shelves.colors[catKey];
  if (catKey === '未分类' || catKey === '其他') return '#5c5243';
  let h = 2166136261;
  for (let i = 0; i < catKey.length; i++) h = Math.imul(h ^ catKey.charCodeAt(i), 16777619);
  return CAT_PALETTE[(h >>> 0) % CAT_PALETTE.length];
}
// the library's folder as one speaks of it: the last of its path, and the cloud drive it is on
function rootSaid(root) {
  const m = /\/CloudStorage\/GoogleDrive-[^/]+\/[^/]+\/(.+?)\/?$/.exec(root || '');
  return m ? `Google 云端硬盘 / ${m[1].replace(/\//g, ' / ')}` : root || '—';
}
function catOfPath(path) {
  const parts = String(path || '').split('/').filter(Boolean);
  const raw = parts.length > 1 ? parts[0] : '未分类';
  const dirs = parts.slice(1, -1), sub = dirs.length ? window.folderTitle?.(dirs) || dirs[0] : '';
  let cat = (F.shelves?.overrides?.[path] || raw).trim() || '未分类';
  const seen = new Set();
  while (F.shelves?.merges?.[cat] && !seen.has(cat)) { seen.add(cat); cat = F.shelves.merges[cat]; }
  const word = (s) => (s && window.folderWord?.(s)) || s;       // (as on the shelves' plates; the folders keep their names)
  return { key: cat, name: (F.shelves?.names?.[cat] || '').trim() || word(cat), sub, color: catColorOf(cat) };
}
async function saveShelves() {
  try {
    F.shelves = await api('shelves', 'PUT', F.shelves);
    document.dispatchEvent(new Event('shelveschange'));
  } catch (err) {
    console.warn('saveShelves', err);
  }
}

const libPct = (a, b) => (b ? Math.floor((100 * a) / b) : 0);
const bookName = (b) => (b.title || (b.meta && b.meta.length > 3 && !/^(untitled|microsoft)/i.test(b.meta) ? b.meta : '')
  || b.path.split('/').pop()).replace(/\s*\((PDF|EPUB)\)$/, '');
const _natCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const natural = (a, b) => _natCollator.compare(a, b);

async function renderLibrary() {
  clearTimeout(F.libT);
  try {
    const [lib, sh] = await Promise.all([api('library'), api('shelves').catch(() => F.shelves)]);
    F.libData = lib;
    if (sh && typeof sh === 'object') F.shelves = Object.assign({ overrides: {}, merges: {}, names: {}, colors: {} }, sh);
  } catch (e) {
    $('libSummary').innerHTML = '<span class="muted" title="书库信息暂时读不到（服务器忙），稍后自动重试">…</span>';
    F.libT = setTimeout(() => catalogOpen() && renderLibrary(), 10000);
    return;
  }
  drawLibrary();
  F.libT = setTimeout(() => catalogOpen() && renderLibrary(), 10000);
}

const LIB_ST_ICON = {
  current: '<svg class="ic"><use href="#i-run"/></svg>',
  done: '<svg class="ic"><use href="#i-done"/></svg>',
  queued: '<svg class="ic"><use href="#i-todo"/></svg>',
  skipped: '<svg class="ic"><use href="#i-x"/></svg>',
  native: '<svg class="ic"><use href="#i-done"/></svg>',
  preparing: '<svg class="ic"><use href="#i-run"/></svg>',
};

function drawLibrary() {
  const d = F.libData;
  if (!d) return;
  const t = d.totals, j = d.job, m = d.model;
  F.translate = !!d.translate;
  $('libTranslate').checked = F.translate;
  let wanted = 0;
  for (let i = 0; i < d.books.length; i++) {
    const b = d.books[i];
    if (b.want && (b.state === 'queued' || b.state === 'partial' || b.state === 'current')) wanted++;
  }
  $('libTranslateNote').textContent = wanted ? ` · 已选 ${wanted} 本` : '';
  // few words: icons + numbers; the long forms are in the tooltips
  const name = esc((j.book || '').replace(/\s*\((PDF|EPUB)\)$/, ''));
  const now = j.running
    ? `<span class="dot on"></span><span title="正在翻译">${name} · ${j.page}/${j.pages}</span>`
      + (j.state === 'blocked' || j.state === 'waiting' ? ` <span title="等待翻译服务"><svg class="ic"><use href="#i-run"/></svg></span>` : '')
    : !d.translate ? `<span class="dot"></span><span title="翻译开关关着：不翻译，也不加载模型（上方「翻译」打开）">不翻译</span>`
    : j.state === 'idle' && wanted ? `<span class="dot"></span><span title="翻译开着，已选的书马上开始翻译">即将开始翻译</span>`
    : j.state === 'idle' ? `<span class="dot"></span><span title="翻译开着，但没有选定要翻译的书（在书目里点「改为翻译」）">没有选定要翻译的书</span>`
    : j.state === 'finished' ? `<svg class="ic"><use href="#i-done"/></svg><span title="选定的书已全部翻译完">全部完成</span>`
    : `<span class="dot"></span><span title="翻译已暂停（在菜单栏「双语阅读器」里继续）">已暂停</span>`;
  const model = !m ? `<span title="本机模型由其他程序提供">外部模型</span>`
    : m.loading ? `<span title="本机模型加载中"><svg class="ic"><use href="#i-run"/></svg>加载中</span>`
    : m.loaded ? (m.active ? `<span title="本机模型工作中，并发句数">模型 ×${m.active}</span>`
      : `<span title="本机模型空闲，到时释放内存">模型空闲 · ${Math.max(0, m.idle_unload_min - Math.floor(m.idle_s / 60))}′</span>`)
    : `<span title="本机模型未加载（需要时自动加载）">模型未加载</span>`;
  // (nothing translated, nothing chosen: the books read as printed are what there is to count)
  $('libSummary').innerHTML = `
    <div><span class="big">${t.pages ? libPct(t.pages_done, t.pages) + '%' : t.native}</span>
      <span class="muted" title="${t.pages ? '已译页数 · 已完成的书' : '按原书阅读的书（不翻译）'}">${t.pages ? `${t.pages_done.toLocaleString()} / ${t.pages.toLocaleString()} · <svg class="ic"><use href="#i-done"/></svg>${t.books_done} / ${t.books}` : '本按原书阅读'}${t.skipped ? ` · <svg class="ic"><use href="#i-x"/></svg>${t.skipped}` : ''}</span></div>
    <div class="bar"><i style="width:${t.pages ? libPct(t.pages_done, t.pages) : 100}%"></i></div>
    <div class="now">${now}<br>${model}<br><span title="书库文件夹：${esc(d.root || '—')}"><svg class="ic"><use href="#i-lib"/></svg>${esc(rootSaid(d.root))}</span></div>`;

  const q = $('libQ').value.trim().toLowerCase();
  const filt = F.libFilter;
  // Cache bookName / lowercased fields & natural-sorted path order once per libData + titles reference
  const titlesRef = typeof S !== 'undefined' ? S.titles : null;
  if (d._metaTitles !== titlesRef || !d._meta) {
    d._metaTitles = titlesRef;
    d._meta = d.books.map((b) => {
      const bn = bookName(b), zh = titleZh(bn, b.path), file = b.path.split('/').pop();
      return { bn, zh, file, pathLow: b.path.toLowerCase(), bnLow: bn.toLowerCase(), zhLow: zh ? zh.toLowerCase() : '' };
    });
  }
  if (!d._pathOrder) {
    d._pathOrder = d.books.map((_, i) => i).sort((x, y) => natural(d.books[x].path, d.books[y].path));
  }
  const metaList = d._meta, order = d._pathOrder;
  // Group books by effective shelf category in pre-sorted natural(path) order
  const catGroups = new Map();
  const catInfoOf = new Array(d.books.length);
  for (let k = 0; k < order.length; k++) {
    const i = order[k], b = d.books[i];
    const c = catOfPath(b.path);
    catInfoOf[i] = c;
    let grp = catGroups.get(c.key);
    if (!grp) { grp = { ...c, items: [] }; catGroups.set(c.key, grp); }
    grp.items.push(i);
  }
  const allCatKeys = [...catGroups.keys()].sort((a, b) => (a === '未分类' ? 1 : b === '未分类' ? -1 : natural(catGroups.get(a).name, catGroups.get(b).name)));
  const box = $('libTree');
  const scroll = box.scrollTop;
  const here = typeof S !== 'undefined' && S.book?.id;
  const renderedBooks = [];
  const parts = [];
  const multiCat = allCatKeys.length > 1;
  for (let ci = 0; ci < allCatKeys.length; ci++) {
    const cKey = allCatKeys[ci];
    const grp = catGroups.get(cKey);
    const shown = [];
    let done = 0, total = 0, doneBooks = 0, hasHere = false;
    for (let j = 0; j < grp.items.length; j++) {
      const bi = grp.items[j], b = d.books[bi];
      done += b.done; total += (b.total || 0);
      if (b.state === 'done' || b.state === 'native') doneBooks++;
      if (b.state === 'current' || (here && b.id === here)) hasHere = true;
      if (filt !== 'all') {
        if (filt === 'active' && b.state !== 'current' && b.state !== 'partial' && b.state !== 'preparing') continue;
        if (filt === 'done' && b.state !== 'done' && b.state !== 'native') continue;
        if (filt === 'todo' && b.state !== 'queued' && b.state !== 'skipped') continue;
        if (filt === 'read' && !window.Sealed?.has(b.id)) continue;
      }
      if (q) {
        const m0 = metaList[bi], c = catInfoOf[bi];
        if (!m0.bnLow.includes(q) && !m0.zhLow.includes(q) && !m0.pathLow.includes(q)
            && !c.name.toLowerCase().includes(q) && !c.sub.toLowerCase().includes(q)) continue;
      }
      shown.push(bi);
    }
    if (!shown.length) continue;
    const key = 'cat:' + cKey;
    const isOpen = F.libOpen.has(key) || hasHere || allCatKeys.length === 1 || filt !== 'all' || !!q;
    parts.push(`<details class="dir cat-dir" data-cat="${esc(cKey)}"${isOpen ? ' open' : ''}>`
      + `<summary><span class="cat-label"><i class="cat-dot" style="background:${grp.color}"></i>${esc(grp.name)}</span>`
      + `<span class="cat-acts"><button class="cact" data-act="rename" title="修改此分类显示名">改名</button>`
      + (multiCat ? `<button class="cact" data-act="merge" title="合并到另一个分类">合并</button>` : '')
      + `</span><span class="cnt"><svg class="ic"><use href="#i-done"/></svg>${doneBooks}/${grp.items.length} · ${libPct(done, total)}%</span></summary><div class="kids">`);
    for (let j = 0; j < shown.length; j++) {
      const bi = shown[j], b = d.books[bi], c = catInfoOf[bi], m0 = metaList[bi];
      const idx = renderedBooks.length;
      renderedBooks.push({ b, c, bn: m0.bn, zh: m0.zh });
      parts.push(libBookHtml(b, idx, c, m0.bn, m0.zh, m0.file, here));
    }
    parts.push('</div></details>');
  }
  const gone = filt === 'read' ? d.elsewhere.filter((b) => window.Sealed?.has(b.id)) : d.elsewhere;
  if (gone.length && filt !== 'todo') {
    parts.push('<h5>不在书库文件夹里的书（文件已移走或删除，译文仍可阅读）</h5>');
    for (let i = 0; i < gone.length; i++) {
      const eb = { ...gone[i], path: gone[i].source || gone[i].id, state: 'done', kind: '' };
      const c = catOfPath(eb.path), bn = bookName(eb), zh = titleZh(bn, eb.path), file = eb.path.split('/').pop();
      const idx = renderedBooks.length;
      renderedBooks.push({ b: eb, c, bn, zh });
      parts.push(libBookHtml(eb, idx, c, bn, zh, file, here));
    }
  }
  F._libCtx = { books: renderedBooks, catGroups, allCatKeys };
  box.innerHTML = parts.length ? parts.join('') : '<p class="empty">这里没有书</p>';
  box.scrollTop = scroll;
}

function libBookHtml(b, idx, cInfo, name, zh, file, here) {
  const open = b.id && b.done > 0;
  const cls = `lbook ${b.state}${open ? ' open' : ''}${b.id && here && b.id === here ? ' reading' : ''}`;
  let st = '';
  if (b.state === 'current') st = `${LIB_ST_ICON.current}${b.done}/${b.total || '?'}`;
  else if (b.state === 'partial') st = `${b.done}/${b.total || '?'}`;
  else if (b.state === 'done') st = `${LIB_ST_ICON.done}${b.total || b.done}`;
  else if (b.state === 'queued') st = `${LIB_ST_ICON.queued}${b.total || ''}`;
  else if (b.state === 'skipped') st = LIB_ST_ICON.skipped;
  else if (b.state === 'native') st = `${LIB_ST_ICON.native}${b.total || ''}`;
  else if (b.state === 'preparing') st = `${LIB_ST_ICON.preparing}${b.total || ''}`;
  const read = b.id && window.Sealed?.get(b.id);                 // (read to its end and sealed, seal.js)
  if (read) st = `读完 · ${Sealed.dateLabel(read.at)}`;
  const done = b.translated?.done || 0, partial = b.translated && b.translated.done < (b.translated.total || b.translated.done);
  let chooseHtml = '';
  if (b.kind && b.state !== 'current' && b.state !== 'preparing') {
    if (b.native) {
      chooseHtml = `<button class="lread" data-native="0" title="${done ? '改回译文：译好的页还在' : '交给翻译（打开书目上方的「翻译」后才会翻译）'}">${done ? '改读译文' : '改为翻译'}</button>`;
    } else {
      chooseHtml = `<button class="lread" data-native="1" title="${done ? '读原书：按原书左右两页对开来读（译文留着，随时改回）' : '不翻译：按原书左右两页对开来读'}">原版阅读</button>`
        + (partial && !b.want ? '<button class="lread" data-native="0" title="译完剩下的页（打开书目上方的「翻译」后才会翻译）">继续翻译</button>' : '');
    }
  }
  // (its folder, less what its name says already)
  const sub = cInfo.sub.split(' · ').filter((w) => !zh.includes(w) && !(w === '王储丛书' && zh.startsWith('奥匈君主国图文志'))).join(' · ');
  const orig = titleOrig(name, b.path), subRow = zh ? (orig ? `<div class="orig">${esc(orig)}</div>` : '')
    : (name !== file.replace(/\.(pdf|epub)$/i, '') && name !== file && BookNames.source(file) ? `<div class="file">${esc(BookNames.source(file))}</div>` : '');
  return `<div class="${cls}" data-idx="${idx}"${b.id ? ` data-id="${esc(b.id)}"` : ''}>`
    + `<div class="row1"><span class="name" title="${esc(b.path)}">${esc(zh || name)}</span>`
    + (sub ? `<span class="tag-sub">${esc(sub)}</span>` : '')
    + (b.native ? `<span class="tag-kind native" title="${b.deck ? '不翻译：幻灯片，一页一张' : '不翻译：按原书左右两页对开来读'}">原版</span>` : '')
    + (b.deck ? '<span class="tag-kind" title="幻灯片式 PDF：一页一张">幻灯</span>' : '')
    + (b.kind ? `<span class="tag-kind">${b.kind.toUpperCase()}</span>` : '')
    + `<span class="st">${st}</span></div>`
    + `<span class="lacts"><button class="lcat" title="更改此书所在书架分类（不动硬盘文件）">改类</button>${chooseHtml}</span>`
    + subRow
    + (b.state === 'skipped' ? `<div class="file">${esc(b.reason || '')}</div>` : '')
    + (b.state === 'preparing' || (b.preparing && !b.reason) ? '<div class="file">正在整理成书…</div>' : '')
    + (b.preparing && b.reason ? `<div class="file">原版整理不了：${esc(b.reason)}</div>` : '')
    + (b.want && (b.state === 'queued' || b.state === 'partial') ? `<div class="file">已选为翻译${F.translate ? '，排队中' : '，翻译开关没开'}</div>` : '')
    + (b.done && !b.native && b.done < (b.total || b.done) ? `<div class="bar small"><i style="width:${libPct(b.done, b.total || b.done)}%"></i></div>` : '')
    + '</div>';
}

async function onLibTreeClick(ev) {
  const ctx = F._libCtx;
  if (!ctx) return;
  const actBtn = ev.target.closest('.cact');
  if (actBtn) {
    ev.preventDefault(); ev.stopPropagation();
    const det = actBtn.closest('details.cat-dir');
    const cKey = det?.dataset.cat, grp = cKey && ctx.catGroups.get(cKey);
    if (!grp) return;
    if (actBtn.dataset.act === 'rename') {
      const next = prompt(`修改分类「${grp.name}」的显示名（不动硬盘文件夹）：`, grp.name);
      if (next === null) return;
      const trimmed = next.trim();
      if (!trimmed || trimmed === cKey) delete F.shelves.names[cKey]; else F.shelves.names[cKey] = trimmed;
      await saveShelves(); drawLibrary();
    } else if (actBtn.dataset.act === 'merge') {
      const others = ctx.allCatKeys.filter((k) => k !== cKey).map((k) => ctx.catGroups.get(k).name).join(' / ');
      const dst = prompt(`将「${grp.name}」合并到哪个分类？（已有：${others}，或输入新分类名）`, '');
      if (!dst || !dst.trim()) return;
      const targetName = dst.trim();
      const matchKey = ctx.allCatKeys.find((k) => k === targetName || ctx.catGroups.get(k).name === targetName) || targetName;
      if (matchKey === cKey) return;
      F.shelves.merges[cKey] = matchKey;
      await saveShelves(); drawLibrary();
    }
    return;
  }
  const bookEl = ev.target.closest('.lbook');
  if (!bookEl) return;
  const item = ctx.books[+bookEl.dataset.idx];
  if (!item) return;
  const { b, c: cInfo, bn: name, zh } = item;
  const catBtn = ev.target.closest('.lcat');
  if (catBtn) {
    ev.stopPropagation();
    const list = ctx.allCatKeys.map((k) => ctx.catGroups.get(k)?.name || k).join(' / ');
    const ans = prompt(`为《${zh || name}》指定书架分类（留空恢复文件夹默认；现有：${list}）：`, cInfo.name);
    if (ans === null) return;
    const t = ans.trim();
    if (!t) delete F.shelves.overrides[b.path];
    else {
      const matchKey = ctx.allCatKeys.find((k) => k === t || ctx.catGroups.get(k)?.name === t) || t;
      F.shelves.overrides[b.path] = matchKey;
    }
    await saveShelves(); drawLibrary();
    return;
  }
  const readBtn = ev.target.closest('.lread');
  if (readBtn) {
    ev.stopPropagation(); readBtn.disabled = true;
    try { await api('native', 'PUT', { path: b.path, native: readBtn.dataset.native === '1' }); } catch (err) { console.warn(err); }
    setTimeout(() => catalogOpen() && renderLibrary(), 300);
    return;
  }
  if (bookEl.classList.contains('open') && b.id) {
    closeCatalog();
    if (window.BookAnim?.choose?.(b.id)) return;
    go(b.id, (await savedPage(b.id)) || null, null);
  }
}
