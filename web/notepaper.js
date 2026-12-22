// Physical laid-paper note stationery stack & global search desk spread-out (§7.7).
// - Beside the open book (DOM reading view, right margin): shows the current book's notes written on
//   real cream Viennese laid stationery, paginating cleanly into a physical stack (3 notes / sheet)
//   with subtle wet-to-dry iron-gall ink reveal when a new note is recorded.
// - In the 3D study (shelf.js): renders a matching physical stack of stationery sheets on the walnut
//   desk whose top sheet mirrors the current book's latest note entries.
// - Global search spread-out ("摊开在桌上"): matching note sheets, chronologically, laid on the desk.
//   In the study the eye leans over the desk and they are dealt out of the pile onto it at their true
//   size (a projective transform of each, from the study's camera); in the reader, over the book, flat
//   as it lies. Hovering previews the book's page and marks the sentence; clicking opens it.
import * as THREE from './vendor/three.module.js';

const FACE = /[?&]face=/.test(location.search);
const PER_SHEET = 3;

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const shortDate = (n) => (n.updated || n.created || '').slice(0, 10) || '—';
const noteQuote = (n) => {
  const zh = (n.anchors || []).map((a) => a.zh || '').join('').trim();
  const en = (n.anchors || []).map((a) => a.en || '').join(' ').trim();
  const txt = zh || en;
  return txt.length > 72 ? txt.slice(0, 70) + '…' : txt;
};
const pageNoOf = (n) => {
  const sid = n.anchors?.[0]?.sid;
  if (typeof S !== 'undefined' && window.isDeckBook?.(n.book)) return n.page;     // (a deck's pages are its slides)
  return sid?.[0] === 'l' ? 2 * n.page - 2 : sid?.[0] === 'r' ? 2 * n.page - 1 : n.page;
};
const bookNameOf = (id) => {
  const b = (typeof S !== 'undefined' && S.books?.find((x) => x.id === id));
  const raw = b?.title || id || '';
  return (typeof titleBoth === 'function' ? titleBoth(raw).zh : '') || raw.replace(/\s*\((PDF|EPUB)\)$/i, '');
};

// Render a miniature stationery sheet onto a 2D canvas (for the 3D desk stack texture)
function paintSheetCanvas(notes, title) {
  const c = document.createElement('canvas');
  c.width = 360; c.height = 480;
  const x = c.getContext('2d');
  // Warm antique cream laid stationery paper
  const bg = x.createLinearGradient(0, 0, 360, 480);
  bg.addColorStop(0, '#f8ebcb'); bg.addColorStop(0.6, '#efddb4'); bg.addColorStop(1, '#e2cb98');
  x.fillStyle = bg; x.fillRect(0, 0, 360, 480);
  // Subtle laid horizontal paper watermark ribs
  x.strokeStyle = 'rgba(130,104,64,0.065)'; x.lineWidth = 1;
  for (let y = 12; y < 480; y += 6) { x.beginPath(); x.moveTo(0, y); x.lineTo(360, y); x.stroke(); }
  // Double fine sepia border + marginalia rule
  x.strokeStyle = 'rgba(132,98,54,0.38)'; x.lineWidth = 1.2;
  x.strokeRect(18, 18, 324, 444);
  x.strokeStyle = 'rgba(156,64,46,0.22)'; x.lineWidth = 1;
  x.beginPath(); x.moveTo(46, 18); x.lineTo(46, 462); x.stroke();
  // Ruled writing lines
  x.strokeStyle = 'rgba(120,92,60,0.3)';
  for (let y = 78; y < 444; y += 22) { x.beginPath(); x.moveTo(28, y); x.lineTo(332, y); x.stroke(); }
  // Header
  x.fillStyle = '#4e371c';
  x.font = '600 13px Baskerville, "Songti SC", serif';
  x.textAlign = 'center';
  x.fillText((title || '读书札记').slice(0, 22), 180, 46);
  x.fillStyle = 'rgba(120,86,44,0.65)';
  x.fillRect(105, 56, 150, 1);

  x.textAlign = 'left';
  let y = 84;
  const list = (notes || []).slice(-3);
  if (!list.length) {
    x.fillStyle = 'rgba(92,70,44,0.45)';
    x.font = 'italic 12px Baskerville, "Songti SC", serif';
    x.fillText('翻阅批注，札记自成一笺…', 56, 120);
  } else {
    for (const n of list) {
      x.fillStyle = '#8b3022';
      x.font = '600 10.5px Baskerville, Georgia, serif';
      x.fillText(`p.${pageNoOf(n)} · ${shortDate(n)}`, 56, y);
      y += 18;
      const q = noteQuote(n);
      if (q) {
        x.fillStyle = 'rgba(66,52,36,0.78)';
        x.font = 'italic 12px "Kaiti SC", "STKaiti", "Apple Chancery", cursive';
        y = wrapCanvas(x, `「${q}」`, 56, y, 270, 18, 2);
      }
      if (n.text) {
        x.fillStyle = '#241910';
        x.font = '14px "Xingkai SC", "HanziPen SC", "Kaiti SC", "STKaiti", "Bradley Hand", "Snell Roundhand", cursive';
        y = wrapCanvas(x, n.text, 56, y + 4, 270, 20, 3);
      }
      y += 14;
      if (y > 425) break;
    }
  }
  return c;
}

function wrapCanvas(ctx, text, x, y, maxW, lh, maxLines) {
  let line = '', lines = 0;
  for (const ch of String(text)) {
    const nxt = line + ch;
    if (ctx.measureText(nxt).width > maxW && line) {
      ctx.fillText(line, x, y);
      y += lh; lines++; line = ch;
      if (lines >= maxLines) return y;
    } else line = nxt;
  }
  if (line && lines < maxLines) { ctx.fillText(line, x, y); y += lh; }
  return y;
}

// ------------------------------------------------------------------ 3D Study Desk Stationery Stack
export function make3DNoteStack(kit) {
  const { mat, T, canvas, once } = kit;
  const g = new THREE.Group();
  const sw = 132, sh = 176;
  const edgeMat = once('notePaperEdge', () => {
    const [c, x] = canvas(16, 32, 1);
    x.fillStyle = '#e2cfa0'; x.fillRect(0, 0, 16, 32);
    for (let y = 0; y < 32; y += 3) { x.fillStyle = 'rgba(90,68,36,0.22)'; x.fillRect(0, y, 16, 1); }
    return mat(T(c, { repeat: true }), { k: .48, lo: .48, sheet: .72 });
  });
  // Lower 4 gently skewed stationery sheets in the stack
  const layers = [
    { dz: 0.4, yaw: -0.055, dx: -1.5, dy: 1.2 },
    { dz: 1.4, yaw: 0.032, dx: 1.2, dy: -0.8 },
    { dz: 2.4, yaw: -0.022, dx: -0.6, dy: 0.6 },
    { dz: 3.4, yaw: 0.015, dx: 0.4, dy: -0.3 },
  ];
  for (const L of layers) {
    const geo = new THREE.BoxGeometry(sw, sh, 0.85);
    geo.rotateZ(L.yaw);
    geo.translate(L.dx, L.dy, L.dz);
    const m = new THREE.Mesh(geo, edgeMat);
    m.frustumCulled = false; m.renderOrder = 3;
    g.add(m);
  }
  // Top sheet with live rendered notes of the current book
  const curId = typeof S !== 'undefined' ? S.book?.id : null;
  const curNotes = (typeof F !== 'undefined' ? F.notes : []).filter((n) => !curId || n.book === curId);
  const topCv = paintSheetCanvas(curNotes, curId ? bookNameOf(curId) : '读书札记');
  const topTex = new THREE.CanvasTexture(topCv);
  topTex.anisotropy = 8;
  topTex.needsUpdate = true;
  const topMat = mat(topTex, { k: .38, lo: .56, sheet: .72, gloss: .14, rough: .65 });
  const topGeo = new THREE.PlaneGeometry(sw, sh);
  topGeo.translate(0, 0, 4.35);
  const tm = new THREE.Mesh(topGeo, topMat);
  tm.frustumCulled = false; tm.renderOrder = 4;
  g.add(tm);

  g.userData.refreshNotes = () => {
    const id = typeof S !== 'undefined' ? S.book?.id : null;
    const ns = (typeof F !== 'undefined' ? F.notes : []).filter((n) => !id || n.book === id);
    const next = paintSheetCanvas(ns, id ? bookNameOf(id) : '读书札记');
    const ctx = topCv.getContext('2d');
    ctx.drawImage(next, 0, 0);
    topTex.needsUpdate = true;
  };
  return g;
}

// ------------------------------------------------------------------ Reading View Stationery Stack + Spread-Out
let stackEl = null, spreadEl = null;
let curSheetIdx = 0;
let lastNewestId = null;
let hoverTimer = null;

function bookNotes() {
  if (typeof F === 'undefined' || typeof S === 'undefined' || !S.book?.id) return [];
  return (F.notes || [])
    .filter((n) => n.book === S.book.id)
    .sort((a, b) => (a.created || '').localeCompare(b.created || ''));
}

function paginate(list) {
  const pages = [];
  for (let i = 0; i < list.length; i += PER_SHEET) pages.push(list.slice(i, i + PER_SHEET));
  return pages;
}

function positionStack() {
  if (!stackEl) return;
  const list = bookNotes();
  const show = !FACE && list.length > 0 && !document.body.classList.contains('shelf')
    && document.body.classList.contains('book') && !document.body.classList.contains('drawer-open')
    && (!spreadEl || spreadEl.hidden);
  const sheets = [...document.querySelectorAll('.sheet:not(.blank)')].map((s) => s.getBoundingClientRect());
  if (!show || !sheets.length) { stackEl.hidden = true; return; }
  const rightEdge = Math.max(...sheets.map((r) => r.right));
  const avail = innerWidth - rightEdge - 14;
  if (avail < 138) { stackEl.hidden = true; return; }
  const w = Math.min(206, Math.max(134, avail - 8));
  stackEl.hidden = false;
  stackEl.style.width = `${Math.round(w)}px`;
  stackEl.style.left = `${Math.round(rightEdge + Math.max(10, (avail - w) * 0.45))}px`;
  stackEl.style.top = `${Math.round(Math.max(70, innerHeight * 0.16))}px`;
}

export function renderStack(newNoteId = null) {
  if (FACE) return;
  if (newNoteId) lastNewestId = newNoteId;
  if (!stackEl) {
    stackEl = document.createElement('aside');
    stackEl.id = 'noteStack';
    stackEl.hidden = true;
    document.body.append(stackEl);
  }
  const list = bookNotes();
  const sheets = paginate(list);
  if (!sheets.length) { stackEl.hidden = true; return; }
  if (newNoteId) curSheetIdx = sheets.length - 1;
  curSheetIdx = Math.max(0, Math.min(sheets.length - 1, curSheetIdx));
  const active = sheets[curSheetIdx];
  const underCount = Math.min(3, sheets.length - 1);
  const underHtml = Array.from({ length: underCount }, (_, i) => `<div class="ns-under u${i + 1}"></div>`).join('');

  stackEl.innerHTML = `${underHtml}
    <div class="ns-sheet">
      <div class="ns-head">
        <span class="ns-title">札记 · 第 ${curSheetIdx + 1}/${sheets.length} 笺</span>
        <button class="ns-fan" title="把全部笔记纸摊开在桌上查看">摊开</button>
      </div>
      <div class="ns-entries">
        ${active.map((n) => `
          <div class="ns-entry${n.id === lastNewestId ? ' fresh-ink' : ''}" data-nid="${esc(n.id)}" title="点击跳到第 ${pageNoOf(n)} 页并标出原句">
            <div class="ns-meta"><span>p.${pageNoOf(n)}</span><span>${esc(shortDate(n))}</span></div>
            ${noteQuote(n) ? `<div class="ns-quote">「${esc(noteQuote(n))}」</div>` : ''}
            ${n.text ? `<div class="ns-body">${esc(n.text)}</div>` : ''}
          </div>`).join('')}
      </div>
      ${sheets.length > 1 ? `
        <div class="ns-nav">
          <button data-nav="-1"${curSheetIdx === 0 ? ' disabled' : ''}>‹ 上一笺</button>
          <button data-nav="1"${curSheetIdx >= sheets.length - 1 ? ' disabled' : ''}>下一笺 ›</button>
        </div>` : ''}
    </div>`;

  stackEl.querySelector('.ns-fan').onclick = (e) => { e.stopPropagation(); openSpread(''); };
  for (const b of stackEl.querySelectorAll('.ns-nav button')) {
    b.onclick = (e) => { e.stopPropagation(); curSheetIdx += +b.dataset.nav; lastNewestId = null; renderStack(); };
  }
  for (const item of stackEl.querySelectorAll('.ns-entry')) {
    const note = active.find((x) => x.id === item.dataset.nid);
    if (!note) continue;
    item.onclick = (e) => { e.stopPropagation(); if (typeof goNote === 'function') goNote(note); };
  }
  positionStack();
  if (newNoteId) setTimeout(() => { lastNewestId = null; }, 1400);
}

// ------------------------------------------------------------------ Global Search Spread-Out Across Desk
function ensureSpread() {
  if (spreadEl) return;
  spreadEl = document.createElement('div');
  spreadEl.id = 'noteSpread';
  spreadEl.hidden = true;
  spreadEl.innerHTML = `
    <div class="nsp-bar">
      <span class="nsp-brand">桌面札记摊开</span>
      <input class="nsp-q" type="search" placeholder="筛选书名、原句、笔记或 #标签…">
      <span class="nsp-cnt"></span>
      <span class="nsp-pages" hidden><button data-p="-1" title="上一批稿纸">‹</button><i></i><button data-p="1" title="下一批稿纸">›</button></span>
      <button class="nsp-close">收回桌面 <kbd>Esc</kbd></button>
    </div>
    <div class="nsp-grid"></div>`;
  document.body.append(spreadEl);
  const qEl = spreadEl.querySelector('.nsp-q');
  qEl.addEventListener('input', () => { sheetPage = 0; fillSpread(qEl.value); });
  for (const b of spreadEl.querySelectorAll('.nsp-pages button')) b.onclick = () => { sheetPage += +b.dataset.p; fillSpread(qEl.value, true); };
  addEventListener('resize', () => { if (desk && !spreadEl.hidden) fillSpread(qEl.value); });
  spreadEl.querySelector('.nsp-close').onclick = closeSpread;
  spreadEl.querySelector('.nsp-grid').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeSpread(); });
  document.addEventListener('keydown', (e) => {
    if (spreadEl && !spreadEl.hidden && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSpread(); }
  }, true);
}

// A note pointed at: the lines of the book it was made from, slipped out beside its sheet, the
// sentence underlined in red where it stands (§7.7). The reader and the book on the desk are not
// turned: the sheets lie over the book.
let slip = null;
const slipPages = new Map();
function dropSlip() { clearTimeout(hoverTimer); slip?.remove(); slip = null; }
function showSlip(n, item) {
  dropSlip();
  hoverTimer = setTimeout(async () => {
    const p = n.anchors?.[0]?.page || n.page, url = `data/${n.book}/p${String(p).padStart(3, '0')}.json`;
    let d = slipPages.get(url);
    if (!d) {
      try { d = await (await fetch(url, { cache: 'no-cache' })).json(); } catch { return; }
      slipPages.set(url, d);
    }
    if (!item.isConnected || !item.matches(':hover') || spreadEl.hidden) return;
    // (found by their numbers, or by their words where the page has been made again since)
    const all = (d.paras || []).flat();
    const hits = (n.anchors || []).filter((a) => (a.page || n.page) === p)
      .map((a) => all.find((x) => x.id === a.sid && (!a.en || x.en === a.en)) || all.find((x) => a.en && x.en === a.en) || all.find((x) => x.id === a.sid))
      .filter(Boolean);
    if (!hits.length) return;
    // (a book read as printed: the page on the first sentence's side of its spread)
    const side = hits[0].side, sheetNo = d.native ? d.spread?.[d.deck ? 0 : side] : p;
    if (!sheetNo) return;
    const mine = hits.filter((x) => !d.native || x.side === side);
    // (the column the sentence's paragraph is set in, so that no part of its neighbour is shown)
    const column = (d.paras || []).filter((q) => q.some((x) => mine.includes(x))).flat().filter((x) => !d.native || x.side === side);
    const el = document.createElement('figure');
    el.className = 'nsp-slip';
    el.style.visibility = 'hidden';
    el.innerHTML = `<div class="nsp-slip-win"><div class="nsp-slip-page"></div></div><figcaption>第 ${pageNoOf(n)} 页 · 点一下翻过去</figcaption>`;
    const win = el.querySelector('.nsp-slip-win'), page = el.querySelector('.nsp-slip-page');
    const picture = d.kind === 'epub' && d.xhtml ? document.createElement('iframe') : new Image();
    page.append(picture);
    // laid out once the sentence's places on the page are known (as parts of the page: x, y, w, h)
    const lay = (rects, around) => {
      if (slip !== el || !rects.length) return;
      const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
      const x0 = Math.min(...around.map((r) => r[0])) * d.width, x1 = Math.max(...around.map((r) => r[0] + r[2])) * d.width;
      const y0 = Math.min(...rects.map((r) => r[1])) * d.height, y1 = Math.max(...rects.map((r) => r[1] + r[3])) * d.height;
      const W = Math.min(420, innerWidth - 40), cw = Math.min(d.width, Math.max(d.width * 0.34, x1 - x0 + d.width * 0.04)), k = W / cw;
      const H = Math.round(clamp((y1 - y0) * k + 120, 170, Math.min(340, innerHeight - 140)));
      const left = clamp((x0 + x1) / 2 - cw / 2, 0, d.width - cw);
      const top = clamp(y1 - y0 > H / k - 20 ? y0 - 10 : (y0 + y1) / 2 - H / k / 2, 0, Math.max(0, d.height - H / k));
      win.style.cssText = `width:${W}px;height:${H}px`;
      page.style.cssText = `width:${d.width * k}px;height:${d.height * k}px;left:${-left * k}px;top:${-top * k}px`;
      if (picture.tagName === 'IMG') picture.src = `api/page?book=${encodeURIComponent(n.book)}&p=${sheetNo}&w=${Math.min(4000, Math.ceil(d.width * k * (devicePixelRatio || 1) / 200) * 200)}`;
      else picture.style.zoom = k;
      for (const [x, y, w, h] of rects) {
        const line = document.createElement('i');
        line.style.cssText = `left:${x * d.width * k}px;top:${(y + h) * d.height * k - 1}px;width:${w * d.width * k}px`;
        page.append(line);
      }
      // (beside the sheet, on whichever side there is room)
      const sheet = (item.closest('.nsp-sheet') || item).getBoundingClientRect(), at = item.getBoundingClientRect();
      const sw = el.offsetWidth, sh = el.offsetHeight;
      el.style.left = `${sheet.right + 14 + sw < innerWidth ? sheet.right + 14 : Math.max(8, sheet.left - 14 - sw)}px`;
      el.style.top = `${clamp(at.top + at.height / 2 - sh / 2, 64, Math.max(64, innerHeight - sh - 12))}px`;
      el.style.visibility = '';
    };
    document.body.append(el);
    slip = el;
    if (picture.tagName === 'IMG') {
      picture.alt = '';
      const of = (list) => list.flatMap((x) => x.rects || []);
      lay(of(mine), of(column));
      return;
    }
    // (a fixed-layout EPUB: its sentences are runs of the page's own lines, measured once it is in)
    picture.tabIndex = -1;
    picture.setAttribute('scrolling', 'no');
    picture.style.cssText = `width:${d.width}px;height:${d.height}px`;
    picture.onload = async () => {
      const doc = picture.contentDocument;
      if (!doc || slip !== el || typeof rangeFor !== 'function') return;
      await doc.fonts?.ready;
      const lines = [...(doc.querySelector('[id^="TextContainer"]')?.children || [])];
      const of = (list) => list.flatMap((x) => (x.segs || []).flatMap(([li, a, b]) => {
        const range = lines[li] && rangeFor(doc, lines[li], a, b);
        const rs = range ? [...range.getClientRects()].filter((q) => q.width > 0 && q.height > 0) : [];
        if (!rs.length) return [];
        const rx0 = Math.min(...rs.map((q) => q.left)), ry0 = Math.min(...rs.map((q) => q.top));
        const rx1 = Math.max(...rs.map((q) => q.right)), ry1 = Math.max(...rs.map((q) => q.bottom));
        return [[rx0 / d.width, ry0 / d.height, (rx1 - rx0) / d.width, (ry1 - ry0) / d.height]];
      }));
      lay(of(mine), of(column));
    };
    picture.src = d.xhtml;
  }, 260);
}

// ------------------------------------------------------------------ laid out on the study's desk
// a sheet as drawn (css px) and as it is (mm); how many are laid out at once, in two rows
const SHEET = { w: 340, h: 450 }, MM = { w: 156, h: 206.5 }, LAID = 8;
let desk = null;                       // { items, raf, last, start, closing } while they lie there
let sheetPage = 0;

const inStudy = () => document.body.classList.contains('shelf') && !!window.BookAnim?.notesDesk?.();
const ease = (t) => t * t * t * (10 + t * (6 * t - 15));
const wobble = (i, k) => (((i * 73 + k * 29 + 11) % 37) / 36 - 0.5);

// where each of n sheets lies, and how near the eye comes (the window's px to a mm)
function layout(n, y) {
  const rows = n <= 4 ? 1 : 2, cols = rows === 1 ? n : Math.ceil(n / 2), step = MM.w + 16;
  const s = Math.max(0.9, Math.min(rows === 1 ? 2.2 : 1.72, (innerWidth - 90) / (cols * step), (innerHeight - 180) / (rows === 1 ? 232 : 425)));
  const at = Array.from({ length: n }, (_, i) => {
    const row = i < cols ? 0 : 1, inRow = row ? n - cols : cols, col = i - row * cols;
    return { X: (col - (inRow - 1) / 2) * step + wobble(i, 1) * 9, Y: y + (rows === 1 ? 26 : row ? -82 : 130) + wobble(i, 2) * 8,
      Z: 40 + i * 0.4, yaw: wobble(i, 0) * 0.07, k: 1 };
  });
  return { s, at };
}

// the transform that lays a sheet's own px on the desk as the camera sees it
function laid(seen, { X, Y, Z, yaw, k }) {
  const c = Math.cos(yaw), s = Math.sin(yaw), hw = MM.w * k / 2, hh = MM.h * k / 2;
  const corner = (u, v) => seen(X + c * u - s * v, Y + s * u + c * v, Z);
  const o = corner(-hw, hh), r = corner(hw, hh), d = corner(-hw, -hh);
  const A = r.map((q, i) => (q - o[i]) / SHEET.w), B = d.map((q, i) => (q - o[i]) / SHEET.h), n = o[2];
  return `matrix3d(${A[0] / n},${A[1] / n},0,${A[2] / n},${B[0] / n},${B[1] / n},0,${B[2] / n},0,0,1,0,${o[0] / n},${o[1] / n},0,1)`;
}

function deskTick(now) {
  if (!desk) return;
  const look = window.BookAnim?.notesDesk?.();
  if (!look || (!desk.closing && look.view !== 'notes')) { endDesk(); return; }
  const dt = Math.min(34, desk.last ? now - desk.last : 16);
  desk.last = now;
  desk.start ??= now;
  const pile = look.pile || { X: 560, Y: 65, yaw: -0.12 };
  for (const it of desk.items) {
    // (dealt from the pile one after another, and gathered back into it)
    if (desk.closing) it.t = Math.max(0, it.t - dt / 380);
    else if (now - desk.start >= it.delay) it.t = Math.min(1, it.t + dt / 620);
    it.up += ((it.over && !desk.closing ? 1 : 0) - it.up) * Math.min(1, dt / 90);
    const e = ease(it.t), mix = (a, b) => a + (b - a) * e, to = it.to;
    it.el.style.transform = laid(look.seen, {
      X: mix(pile.X, to.X), Y: mix(pile.Y, to.Y), Z: mix(6, to.Z) + 70 * Math.sin(Math.PI * e) + 22 * it.up,
      yaw: mix(pile.yaw, to.yaw) * (1 - it.up), k: mix(0.846, 1) * (1 + 0.035 * it.up),
    });
    it.el.style.visibility = it.t > 0 ? 'visible' : 'hidden';
    it.el.style.zIndex = it.over ? 40 : '';
  }
  if (desk.closing && desk.items.every((it) => it.t <= 0)) { endDesk(); return; }
  desk.raf = requestAnimationFrame(deskTick);
}

// the sheets just made for the grid laid out on the desk (dealt: from the pile; else where they lie)
function layOnDesk(els, deal) {
  const look = window.BookAnim?.notesDesk?.();
  if (!look) return;
  const { s, at } = layout(els.length, look.y);
  window.BookAnim.notesView(true, s);
  cancelAnimationFrame(desk?.raf);
  desk = { closing: false, last: 0, start: null, items: els.map((el, i) => {
    const it = { el, to: at[i], t: deal ? 0 : 1, delay: 260 + i * 80, up: 0, over: false };
    el.style.visibility = 'hidden';
    el.addEventListener('pointerenter', () => { it.over = true; });
    el.addEventListener('pointerleave', () => { it.over = false; });
    return it;
  }) };
  desk.raf = requestAnimationFrame(deskTick);
}

function endDesk() {
  if (!desk) return;
  cancelAnimationFrame(desk.raf);
  dropSlip();
  desk = null;
  document.body.classList.remove('notes-on');
  spreadEl.hidden = true;
  positionStack();
}

function fillSpread(query = '', turned = false) {
  if (!spreadEl) return;
  const onDesk = spreadEl.classList.contains('on-desk'), deal = onDesk && (!desk || turned);
  const q = String(query || '').trim().toLowerCase();
  const all = (typeof F !== 'undefined' ? F.notes : []) || [];
  const hits = all
    .filter((n) => {
      if (!q) return true;
      const hay = [bookNameOf(n.book), n.text || '', ...(n.tags || []).map((t) => '#' + t),
        ...(n.anchors || []).flatMap((a) => [a.en || '', a.zh || ''])].join(' ').toLowerCase();
      return q.split(/\s+/).every((term) => hay.includes(term));
    })
    .sort((a, b) => (a.created || a.updated || '').localeCompare(b.created || b.updated || ''));

  dropSlip();
  const grid = spreadEl.querySelector('.nsp-grid');
  grid.innerHTML = '';
  if (!hits.length) {
    spreadEl.querySelector('.nsp-cnt').textContent = '共 0 条 · 桌面空白稿纸';
    const blank = document.createElement('article');
    blank.className = 'nsp-sheet';
    blank.style.setProperty('--tilt', '-1.4deg');
    blank.innerHTML = `
      <div class="nsp-shead"><span class="nsp-sbook">案头札记</span><span class="nsp-snum">第 1 笺</span></div>
      <div class="nsp-empty-sheet">桌上尚未记下符合条件的札记。<br><br>在书页中点击选中句子并按 N 记下一笔，稿纸便会逐条记下、并可随时直接摊开在书桌案头翻阅。</div>`;
    grid.append(blank);
    spreadEl.querySelector('.nsp-pages').hidden = true;
    if (onDesk) layOnDesk([blank], deal);
    return;
  }
  // chronologically onto sheets of the same book: four to a sheet in the reader (which grows as it
  // must); on the desk, where a sheet is its own size, as many as its page holds
  const entry = (n) => {
    const quote = noteQuote(n);
    const tags = (n.tags || []).map((t) => `<span class="nsp-tag">#${esc(t)}</span>`).join('');
    const el = document.createElement('div');
    el.className = 'nsp-item';
    el.innerHTML = `<div class="nsp-idate">p.${pageNoOf(n)} · ${esc(shortDate(n))}</div>
      ${quote ? `<blockquote class="nsp-iquote">「${esc(quote)}」</blockquote>` : ''}
      ${n.text ? `<div class="nsp-ibody">${esc(n.text)}</div>` : ''}
      ${tags ? `<div class="nsp-itags">${tags}</div>` : ''}`;
    el.onmouseenter = () => showSlip(n, el);
    el.onmouseleave = dropSlip;
    el.onclick = (e) => {
      e.stopPropagation();
      const study = document.body.classList.contains('shelf');
      closeSpread(true);
      if (study) window.BookAnim?.leaveShelf?.();
      if (typeof goNote === 'function') setTimeout(() => goNote(n), study ? 380 : 0);
    };
    return el;
  };
  const sheets = [];
  let last = null;
  const blankSheet = (book) => {
    const sheet = document.createElement('article');
    sheet.className = 'nsp-sheet';
    const idx = sheets.length;
    sheet.style.setProperty('--tilt', `${((((idx * 73 + 11) % 37) / 36 - 0.5) * 4.2).toFixed(2)}deg`);
    sheet.style.animationDelay = `${Math.min(260, idx * 42)}ms`;
    sheet.innerHTML = `<div class="nsp-shead"><span class="nsp-sbook">${esc(bookNameOf(book))}</span><span class="nsp-snum">第 ${idx + 1} 笺</span></div><div class="nsp-items"></div>`;
    grid.append(sheet);
    last = { book, el: sheet, items: sheet.querySelector('.nsp-items'), n: 0 };
    sheets.push(sheet);
  };
  spreadEl.hidden = false;                                  // (to be measured)
  for (const n of hits) {
    const el = entry(n);
    if (!last || last.book !== n.book || (!onDesk && last.n >= 4)) blankSheet(n.book);
    last.items.append(el);
    // (past the foot of the page: onto the next)
    if (onDesk && last.n && last.items.offsetTop + last.items.offsetHeight > SHEET.h - 18) { el.remove(); blankSheet(n.book); last.items.append(el); }
    last.n++;
  }
  spreadEl.querySelector('.nsp-cnt').textContent = `共 ${hits.length} 条札记 · ${sheets.length} 张稿纸摊开在桌`;
  // (on the desk, so many at a time)
  const pages = onDesk ? Math.ceil(sheets.length / LAID) : 1;
  sheetPage = Math.max(0, Math.min(pages - 1, sheetPage));
  const nav = spreadEl.querySelector('.nsp-pages');
  nav.hidden = pages < 2;
  nav.querySelector('i').textContent = `${sheetPage + 1} / ${pages}`;
  if (onDesk) {
    sheets.forEach((el, i) => { if (Math.floor(i / LAID) !== sheetPage) el.remove(); });
    layOnDesk([...grid.children], deal);
  }
}

export function openSpread(initialQuery = '') {
  if (FACE) return;
  ensureSpread();
  if (typeof closeDrawer === 'function') closeDrawer();
  const qEl = spreadEl.querySelector('.nsp-q');
  qEl.value = initialQuery || '';
  const onDesk = inStudy();
  spreadEl.classList.toggle('on-desk', onDesk);
  document.body.classList.toggle('notes-on', onDesk);
  spreadEl.hidden = false;
  sheetPage = 0;
  fillSpread(qEl.value, true);
  if (stackEl) stackEl.hidden = true;
  qEl.focus({ preventScroll: true });
}

// (at once: they are gone; else, on the desk, gathered back into the pile as the eye comes up)
export function closeSpread(atOnce) {
  if (!spreadEl) return;
  dropSlip();
  if (desk) {
    window.BookAnim?.notesView?.(false);
    if (atOnce === true) endDesk();
    else desk.closing = true;
    return;
  }
  spreadEl.hidden = true;
  positionStack();
}

function initNotePaper() {
  if (FACE) return;
  const refresh = () => { renderStack(); };
  document.addEventListener('noteschange', (e) => renderStack(e.detail?.newId || null));
  addEventListener('resize', positionStack);
  new MutationObserver(positionStack).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // Poll initially until F.ready & S.book are loaded
  const boot = () => {
    if (typeof F !== 'undefined' && F.ready) F.ready.then(() => setTimeout(refresh, 300));
    else setTimeout(boot, 250);
  };
  boot();
  setInterval(positionStack, 2000);
}

if (!FACE) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initNotePaper);
  else initNotePaper();
}

export const NotePaper = {
  render: renderStack,
  spread: openSpread,
  closeSpread,
  setStudyBlend(u) {
    if (!stackEl) return;
    const op = Math.max(0, 1 - u * 4);
    stackEl.style.opacity = op < 0.01 ? '0' : String(op);
    stackEl.style.pointerEvents = op < 0.05 ? 'none' : 'auto';
  },
  isSpreadOpen: () => !!(spreadEl && !spreadEl.hidden),
};
window.NotePaper = NotePaper;
