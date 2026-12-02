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
const bookTitle = (id) => (S.books.find((b) => b.id === id)?.title || id).replace(/\s*\((PDF|EPUB)\)$/, (m) => m);
const tagsOf = (text) => [...new Set((text.match(/#[\p{L}\p{N}_\-]+/gu) || []).map((t) => t.slice(1)))];
const today = () => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------- hooks called by app.js
async function savedPage(id) {
  await F.ready;
  return F.state.progress[id] || null;
}

function bookChanged() {
  loadToc();
  if (F.tab === 'notes') renderNotes();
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
  if (/^[nNtTbB/]$/.test(k)) e.preventDefault();     // don't let the key land in the box we focus
  if (k === '/') { openDrawer('search'); return true; }
  if (k === 'n' || k === 'N') { if (S.sel.length) openEditor('new'); else openDrawer('notes'); return true; }
  if (k === 't' || k === 'T') { toggleDrawer('toc'); return true; }
  if (k === 'b' || k === 'B') { toggleBookmark(); return true; }
  return false;
}

function closePanels() {                             // Esc: editor, then drawer, then selection
  if (F.editing) { closeEditor(); return true; }
  if (!$('drawer').hidden) { closeDrawer(); return true; }
  return false;
}

// The drawer takes a column on the right: re-layout the pages for the new width.
function setDrawer(open) {
  if ($('drawer').hidden === !open) return;
  $('drawer').hidden = !open;
  document.body.classList.toggle('drawer-open', open);
  rerender();
}
function closeDrawer() { setDrawer(false); }

// ---------------------------------------------------------------- notes on the page
function anchorFid(a) {
  if (!F.unit.includes(a.page)) return null;
  const direct = fid(a.page, a.sid);
  if (norm(S.sent.get(direct)?.en) === norm(a.en)) return direct;
  const want = norm(a.en), pre = want.slice(0, 40);
  let loose = null;
  for (const f of S.order) {
    if (parseInt(f, 10) !== a.page) continue;
    const en = norm(S.sent.get(f)?.en);
    if (en === want) return f;
    if (!loose && pre.length > 12 && (en.startsWith(pre) || want.startsWith(en.slice(0, 40)))) loose = f;
  }
  return loose;
}

function markNotes() {
  F.noteByFid = new Map();
  for (const n of F.notes) {
    if (n.book !== S.book?.id) continue;
    for (const a of n.anchors || []) {
      const f = anchorFid(a);
      if (!f) continue;
      if (!F.noteByFid.has(f)) F.noteByFid.set(f, []);
      if (!F.noteByFid.get(f).includes(n)) F.noteByFid.get(f).push(n);
    }
  }
  S.noted = new Set(F.noteByFid.keys());
  paint();
}

const sortFids = (fids) => fids.slice().sort((a, b) => S.order.indexOf(a) - S.order.indexOf(b));

function scrollToSel() {
  const f = S.sel[0];
  if (!f) return;
  if (PREFS.mode === 'list') S.zh.get(f)?.[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
  scrollPageTo(f);
}

// Bottom panel: what is selected, its notes, the editor.
function selectionChanged() {
  const pop = $('notePop');
  if (!S.sel.length && !F.editing) { pop.hidden = true; return; }
  pop.hidden = false;
  const notes = [...new Set(S.sel.flatMap((f) => F.noteByFid.get(f) || []))];
  $('npInfo').textContent = S.sel.length ? `已选 ${S.sel.length} 句` + (S.sel.length === 1 ? '（Shift+点击另一句可选一段）' : '') : '';
  $('npAdd').hidden = !S.sel.length || !!F.editing;
  $('npCopy').hidden = !S.sel.length;
  $('npNotes').innerHTML = '';
  for (const n of notes) $('npNotes').append(noteCard(n, { compact: true }));
  $('npEditor').hidden = !F.editing;
}

function selectionQuote() {
  return S.sel.map((f) => S.sent.get(f)).filter(Boolean);
}

function openEditor(note) {
  if (note === 'new' && !S.sel.length) return;
  F.editing = note;
  const sents = note === 'new' ? selectionQuote() : (note.anchors || []);
  $('neQuote').innerHTML = `<div class="q-en">${esc(sents.map((s) => s.en).join(' '))}</div>`
    + `<div class="q-zh">${esc(sents.map((s) => s.zh).join(''))}</div>`;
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
  if (F.editing === 'new') {
    if (!text && !confirm('笔记内容为空，仍然保存为摘录吗？')) return;
    const anchors = S.sel.map((f) => { const s = S.sent.get(f); return { page: parseInt(f, 10), sid: s.id, en: s.en, zh: s.zh }; });
    const n = await api('notes', 'POST', { book: S.book.id, page: anchors[0].page, anchors, text, tags });
    F.notes.push(n);
  } else {
    const n = await api('notes/' + F.editing.id, 'PUT', { text, tags });
    Object.assign(F.editing, n);
  }
  F.editing = null;
  markNotes();
  selectionChanged();
  if (F.tab === 'notes' && !$('drawer').hidden) renderNotes();
}

async function deleteNote(n) {
  if (!confirm('删除这条笔记？')) return;
  await api('notes/' + n.id, 'DELETE');
  F.notes = F.notes.filter((x) => x.id !== n.id);
  markNotes();
  selectionChanged();
  if (!$('drawer').hidden && F.tab === 'notes') renderNotes();
}

function noteCard(n, { compact = false, query = '' } = {}) {
  const el = document.createElement('div');
  el.className = 'ncard' + (compact ? ' compact' : '');
  const en = (n.anchors || []).map((a) => a.en).join(' '), zh = (n.anchors || []).map((a) => a.zh).join('');
  el.innerHTML = `
    <div class="nmeta">${compact ? '' : `<span class="nbook">${esc(bookTitle(n.book))}</span> · `}第 ${n.page} 页 · ${esc((n.updated || n.created || '').slice(0, 10))}
      <span class="nact"><button data-a="go" title="跳到原文">跳转</button><button data-a="edit">编辑</button><button data-a="del">删除</button></span></div>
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

function go(book, page, sid) {
  if (book !== S.book.id) { $('book').value = book; openBook(book, page, sid); }
  else openUnit(unitIndexOf(page), sid);
}

function copySelection() {
  const s = selectionQuote();
  const text = s.map((x) => x.en).join(' ') + '\n' + s.map((x) => x.zh).join('')
    + `\n— ${bookTitle(S.book.id)}，第 ${parseInt(S.sel[0], 10)} 页`;
  navigator.clipboard?.writeText(text);
  $('npCopy').textContent = '已复制';
  setTimeout(() => { $('npCopy').textContent = '复制'; }, 1200);
}

// ---------------------------------------------------------------- drawer
function openDrawer(tab) {
  F.tab = tab;
  setDrawer(true);
  for (const b of $('dtabs').querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === tab);
  for (const sec of $('drawer').querySelectorAll('[data-pane]')) sec.hidden = sec.dataset.pane !== tab;
  if (tab === 'search') { $('q').focus(); $('q').select(); }
  if (tab === 'notes') renderNotes();
  if (tab === 'toc') renderToc();
  if (tab === 'marks') renderMarks();
}

function toggleDrawer(tab) {
  if (!$('drawer').hidden && F.tab === tab) closePanels();
  else openDrawer(tab);
}

// ---------------------------------------------------------------- search
function mark(text, q) {
  let h = esc(text);
  const terms = String(q || '').split(/\s+/).filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (terms.length) h = h.replace(new RegExp(`(${terms.map(esc).join('|')})`, 'gi'), '<mark>$1</mark>');
  return h;
}

async function runSearch() {
  const q = $('q').value.trim(), scope = F.qScope || 'all';
  const box = $('qResults'), info = $('qInfo');
  if (!q) { box.innerHTML = ''; info.textContent = '输入中文或英文，多个词用空格分开（同时包含）'; return; }
  const token = (F.qToken = (F.qToken || 0) + 1);
  const url = `search?q=${encodeURIComponent(q)}&limit=300` + (scope === 'book' ? `&book=${encodeURIComponent(S.book.id)}` : '');
  const res = await api(url);
  if (token !== F.qToken) return;
  // notes matching the query
  const ql = q.toLowerCase().split(/\s+/);
  const notes = F.notes.filter((n) => (scope === 'all' || n.book === S.book.id)
    && ql.every((t) => (n.text + ' ' + (n.anchors || []).map((a) => a.en + a.zh).join(' ')).toLowerCase().includes(t)));
  info.textContent = `原文/译文 ${res.total} 处` + (res.total > res.hits.length ? `（显示前 ${res.hits.length}）` : '') + ` · 笔记 ${notes.length} 条`;
  box.innerHTML = '';
  if (notes.length) {
    const h = document.createElement('h5'); h.textContent = `笔记 · ${notes.length}`; box.append(h);
    for (const n of notes) box.append(noteCard(n, { query: q }));
  }
  let lastBook = null;
  for (const hit of res.hits) {
    if (hit.book !== lastBook) {
      lastBook = hit.book;
      const h = document.createElement('h5');
      h.textContent = `${bookTitle(hit.book)} · ${res.per_book[hit.book]}`;
      box.append(h);
    }
    const el = document.createElement('div');
    el.className = 'hit';
    el.innerHTML = `<span class="pg">${hit.page}</span><div><div class="q-zh">${mark(hit.zh, q)}</div><div class="q-en">${mark(hit.en, q)}</div></div>`;
    el.onclick = () => go(hit.book, hit.page, fid(hit.page, hit.sid));
    box.append(el);
  }
  if (!res.total && !notes.length) box.innerHTML = '<p class="empty">没有找到</p>';
}

// ---------------------------------------------------------------- notes list + export
function filteredNotes() {
  const q = $('nq').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return F.notes
    .filter((n) => (F.nScope || 'all') === 'all' || n.book === S.book.id)
    .filter((n) => !F.tagFilter || (n.tags || []).includes(F.tagFilter))
    .filter((n) => q.every((t) => (n.text + ' ' + (n.tags || []).join(' ') + ' '
      + (n.anchors || []).map((a) => a.en + a.zh).join(' ')).toLowerCase().includes(t)))
    .sort((a, b) => (a.book === b.book ? a.page - b.page : bookTitle(a.book).localeCompare(bookTitle(b.book))));
}

function renderNotes() {
  const tags = new Map();
  for (const n of F.notes) for (const t of n.tags || []) tags.set(t, (tags.get(t) || 0) + 1);
  const tb = $('nTags');
  tb.innerHTML = '';
  for (const [t, c] of [...tags].sort((a, b) => b[1] - a[1])) {
    const b = document.createElement('button');
    b.className = 'chip' + (F.tagFilter === t ? ' on' : '');
    b.textContent = `#${t} ${c}`;
    b.onclick = () => { F.tagFilter = F.tagFilter === t ? null : t; renderNotes(); };
    tb.append(b);
  }
  const list = $('nList'), notes = filteredNotes();
  list.innerHTML = '';
  $('nInfo').textContent = `${notes.length} 条` + (F.tagFilter ? ` · #${F.tagFilter}` : '');
  let lastBook = null;
  for (const n of notes) {
    if (n.book !== lastBook) {
      lastBook = n.book;
      const h = document.createElement('h5'); h.textContent = bookTitle(n.book); list.append(h);
    }
    list.append(noteCard(n, { query: $('nq').value.trim() }));
  }
  if (!F.notes.length) list.innerHTML = '<p class="empty">还没有笔记。点击一句话（Shift+点击选一段），再点「添加笔记」或按 N。</p>';
}

function exportNotes() {
  const notes = filteredNotes();
  const base = location.origin + location.pathname;
  let md = `# 读书笔记\n\n导出于 ${today()} · ${notes.length} 条` + (F.tagFilter ? ` · #${F.tagFilter}` : '') + '\n';
  let lastBook = null;
  for (const n of notes) {
    if (n.book !== lastBook) { lastBook = n.book; md += `\n## ${bookTitle(n.book)}\n`; }
    const a0 = (n.anchors || [])[0];
    const link = `${base}#book=${encodeURIComponent(n.book)}&page=${n.page}` + (a0 ? `&sid=${encodeURIComponent(fid(a0.page, a0.sid))}` : '');
    md += `\n### 第 ${n.page} 页` + ((n.tags || []).length ? ' · ' + n.tags.map((t) => '#' + t).join(' ') : '') + '\n\n';
    md += `> ${(n.anchors || []).map((a) => a.en).join(' ')}\n>\n> ${(n.anchors || []).map((a) => a.zh).join('')}\n\n`;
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
  if (!$('drawer').hidden && F.tab === 'toc') renderToc();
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
  const built = new Set(S.book.pages);
  for (const e of F.toc) {
    const el = document.createElement('div');
    el.className = 'toc' + (built.has(e.page) ? '' : ' todo');
    el.style.paddingLeft = `${10 + e.level * 16}px`;
    el.dataset.page = e.page;
    el.innerHTML = `<span>${esc(e.title)}</span><span class="pg">${e.page}</span>`;
    el.title = built.has(e.page) ? '' : '这一页还没有翻译，会跳到之后最近的已译页';
    el.onclick = () => go(S.book.id, e.page, null);
    box.append(el);
  }
  highlightToc();
}

function highlightToc() {
  const p = currentPage();
  let cur = null;
  for (const el of $('tocList').querySelectorAll('.toc')) { el.classList.remove('cur'); if (+el.dataset.page <= p) cur = el; }
  if (cur) { cur.classList.add('cur'); if (!$('drawer').hidden && F.tab === 'toc') cur.scrollIntoView({ block: 'nearest' }); }
}

// ---------------------------------------------------------------- bookmarks + progress
function saveState() {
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
    const firstZh = S.order.filter((f) => parseInt(f, 10) === p).map((f) => S.sent.get(f)?.zh).find(Boolean) || '';
    F.state.bookmarks.push({ book: S.book.id, page: p, title: tocTitleAt(p) || firstZh.slice(0, 30), created: today() });
  }
  saveState();
  updateMarkButton();
  if (!$('drawer').hidden && F.tab === 'marks') renderMarks();
}

function renderMarks() {
  const box = $('markList');
  box.innerHTML = '';
  // current book first, then the others; pages in order
  const marks = F.state.bookmarks.slice().sort((a, b) => (a.book === b.book ? a.page - b.page
    : (b.book === S.book.id) - (a.book === S.book.id) || bookTitle(a.book).localeCompare(bookTitle(b.book))));
  if (!marks.length) { box.innerHTML = '<p class="empty">还没有书签。按 B 或点工具栏的书签按钮，给当前页加书签。</p>'; return; }
  let lastBook = null;
  for (const m of marks) {
    if (m.book !== lastBook) { lastBook = m.book; const h = document.createElement('h5'); h.textContent = bookTitle(m.book); box.append(h); }
    const el = document.createElement('div');
    el.className = 'toc';
    el.innerHTML = `<span>${esc(m.title || '书签')}</span><span class="pg">${m.page}</span><button class="x" title="删除书签">×</button>`;
    el.onclick = (e) => {
      if (e.target.classList.contains('x')) {
        F.state.bookmarks = F.state.bookmarks.filter((x) => x !== m); saveState(); renderMarks(); updateMarkButton(); return;
      }
      go(m.book, m.page, null);
    };
    box.append(el);
  }
}

// ---------------------------------------------------------------- wiring (after app.js defined $, S ...)
document.addEventListener('DOMContentLoaded', function wire() {
  $('btnSearch').onclick = () => toggleDrawer('search');
  $('btnNotes').onclick = () => toggleDrawer('notes');
  $('btnToc').onclick = () => toggleDrawer('toc');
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
  $('nq').addEventListener('input', () => renderNotes());
  $('nq').addEventListener('keydown', (e) => { if (e.key === 'Escape') closePanels(); });
  $('nExport').onclick = exportNotes;
  $('npAdd').onclick = () => openEditor('new');
  $('npCopy').onclick = copySelection;
  $('npClose').onclick = () => { if (F.editing) closeEditor(); pin(null); };
  $('neSave').onclick = () => saveEditor().catch((e) => alert('保存失败：' + e.message));
  $('neCancel').onclick = () => closeEditor();
  $('neText').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('neSave').click(); }
    if (e.key === 'Escape') { e.stopPropagation(); closeEditor(); }
  });
});
