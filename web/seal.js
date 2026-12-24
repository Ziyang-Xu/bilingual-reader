// The books read to their end (读毕): a wax seal pressed on the page where one finished (E), and a paper seal on the book's spine.
//
// What is stored is on the server (finished.py, api/finished: {page, side, x, y, at}; side 0 the page, 1 its translation; x, y the middle
// of the seal, of the page's width and height); window.__finishedTest stands in for it in tests. The impression is part of the page: a
// group on the sheet's own layer of marks (marks.js, multiplied into the paper), which the true book draws too (book.js, trueInk). Its
// coming and going is seen in the book's scene where there is one (seal3d.js); else it is simply pressed down, or taken away.
window.Sealed = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const MM = 46;                                  // (mm across the picture of the impression, wax.webp)
  const ARM = 6000, REMIND = 4000;                // (ms: a second E takes the seal off; on the last page so long, it is said)
  const FONT = '"Snell Roundhand", "Xingkai SC", "HanziPen SC", cursive';
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---- pure: the date as written and as said, the words beside it, where on the page it goes, when the last page speaks of it
  const ymd = (at) => String(at).slice(0, 10).split('-').map(Number);
  const dateLabel = (at) => { const [y, m, d] = ymd(at); return `${d}. ${ROMAN[m - 1]}. ${y}`; };
  const dateSaid = (at) => { const [y, m, d] = ymd(at); return `${y} 年 ${m} 月 ${d} 日`; };
  const isChinese = (text) => { const han = (String(text).match(/[\u3400-\u9fff]/g) || []).length, latin = (String(text).match(/[a-zA-Z\u00c0-\u024f]/g) || []).length; return han > 0 && han * 3 > latin; };
  const words = (at, chinese) => [chinese ? '读毕' : 'Ausgelesen,', dateLabel(at)];
  // inked(x0, y0, x1, y1): what share of that box of the page has print or a picture on it. A square of side `size` (and, where there is room,
  // tw more on its side toward the gutter for the words) as near as can be to the page's outer lower corner; side: 0 a left page, 1 a right.
  // -> { x, y (its middle), blank, ink }. A page with no room: low on the foot, into the margin below, where it lies over the least
  function findSpot({ W, H, size, tw = 0, side = 1, inked, most = .004 }) {
    const m = Math.min(size * .08, W * .02), h = size / 2, outer = side ? 1 : -1;
    const x0 = outer > 0 ? W - m - h : m + h, x1 = outer > 0 ? m + h : W - m - h, y0 = H - m - h, y1 = m + h, step = Math.max(2, size / 10);
    const all = [];
    for (let y = y0; y >= Math.max(y1, H * .12); y -= step) for (let k = 0, x = x0; outer > 0 ? x >= x1 : x <= x1; k++, x = x0 - outer * k * step) all.push([x, y, (y0 - y) + .7 * Math.abs(x - x0)]);
    all.sort((a, b) => a[2] - b[2]);
    for (const wide of tw ? [tw, 0] : [0]) {
      for (const [x, y] of all) {
        const a = x - h - (outer > 0 ? wide : 0), b = x + h + (outer < 0 ? wide : 0);
        if (a < 0 || b > W) continue;
        if (inked(x - h, y - h, x + h, y + h) <= most && (!wide || inked(a, y - h * .45, b, y + h * .45) <= most)) return { x, y, blank: true };
      }
    }
    // (no room: its wax down to the page's edge, and along the foot the place that hides the least, the outer corner if it is all one)
    const low = H - size * .47, n = 24;
    let best = null;
    for (let k = 0; k <= n; k++) {
      const x = x0 + (x1 - x0) * k / n, ink = inked(x - h * .85, low - h * .9, x + h * .85, low + h * .9), worth = ink + .012 * k / n;
      if (!best || worth < best.worth) best = { x, y: low, blank: false, ink, worth };
    }
    delete best.worth;
    return best;
  }
  // where the words go beside a seal at (x, y): toward the gutter if the page is clear there, else over it, else under; -> { x (of their start
  // or end), y (of the first line's middle), end (they end there) }
  function placeWords({ W, H, x, y, size, tw, th, inked = () => 0 }) {
    const h = size / 2, left = x > W / 2;
    const beside = { x: left ? x - h - size * .02 : x + h + size * .02, y: clamp(y - th * .5, th, H - th * 1.6), end: left };
    const cx = clamp(x - tw / 2, 2, W - tw - 2);
    const tries = [beside, { x: cx, y: y - h - th * 1.9, end: false }, { x: cx, y: y + h + th * .2, end: false }];
    const clear = (p) => { const a = p.end ? p.x - tw : p.x, t = p.y - th * .6, b = t + th * 2.2; return a >= 0 && a + tw <= W && t >= 0 && b <= H && inked(a, t, a + tw, b) <= .01; };
    return tries.find(clear) || beside;
  }
  // the last page: said once for a book while it is open, after it has lain there so long. st: { book, since, said } kept by the caller
  function remind(st, { book, last, sealed, seen }, now) {
    if (st.book !== book) Object.assign(st, { book, since: null, said: false });
    if (!last || !seen || sealed) { st.since = null; return false; }
    if (st.since === null) st.since = now;
    if (st.said || now - st.since < REMIND) return false;
    return (st.said = true);
  }
  // E on a book already sealed: the first says when, another within ARM of it takes the seal off
  function again(st, book, now) {
    if (st.book === book && now - st.at < ARM) { st.book = null; return 'lift'; }
    st.book = book; st.at = now;
    return 'say';
  }
  const pure = { MM, ARM, REMIND, dateLabel, dateSaid, isChinese, words, findSpot, placeWords, remind, again };
  if (typeof document === 'undefined') return pure;

  // ---------------------------------------------------------------- the records
  let had = null, asked = null;
  const table = () => window.__finishedTest?.books || had || {};
  const get = (id) => table()[id] || null;
  async function load() {
    if (!window.__finishedTest) {
      try { const r = await fetch('api/finished', { cache: 'no-store' }); if (r.ok) had = (await r.json()).books || {}; } catch { /* the server away, or an older one: none */ }
    }
    if (Object.keys(table()).length) { await Promise.all([picture('mark'), picture('wax')]); repaint(); for (const id of Object.keys(table())) window.BookAnim?.seal?.spine(id); }   // (spines painted before this was known: painted again)
    return table();
  }
  function store(id, rec) {
    const t = window.__finishedTest ? (window.__finishedTest.books ||= {}) : (had ||= {});
    if (rec) t[id] = rec; else delete t[id];
    if (window.__finishedTest) return;
    const lost = () => window.sayLine?.('没有存上：阅读器的服务没有回应');
    const sent = rec ? fetch('api/finished', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ book: id, page: rec.page, side: rec.side, x: rec.x, y: rec.y }) })
      : fetch(`api/finished/${encodeURIComponent(id)}`, { method: 'DELETE' });
    sent.then((r) => { if (!r.ok) lost(); }, lost);
  }
  const stampAt = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  // ---- the pictures, when first wanted
  const pics = {}, waits = {};
  function picture(name) {
    waits[name] ||= (async () => { const i = new Image(); i.src = `assets/seal/${name}.webp`; try { await i.decode(); pics[name] = i; } catch { waits[name] = null; } return pics[name] || null; })();
    return waits[name];
  }
  const image = (name = 'wax') => pics[name] || null;

  // ---------------------------------------------------------------- the sheets and what is on them
  const sheets = () => [...document.querySelectorAll('#pagebox > .row:not(.turning) > .sheet, #trans > .row:not(.turning) > .sheet')].filter((s) => s.dataset.p && !s.classList.contains('blank'));
  const sideOf = (s) => {
    if (s.classList.contains('verso')) return 0;
    if (s.classList.contains('recto') || s.closest('#trans')) return 1;
    return s.closest('#pagebox') && s.parentElement.previousElementSibling?.matches('.row:not(.turning)') ? 1 : 0;   // (the translation under its page)
  };
  // (on two pages: its own side or none, for while a leaf is over the other side's row is not to be had yet; on one column, whichever shows the page)
  const sheetFor = (rec) => { const at = sheets().filter((s) => +s.dataset.p === rec.page); return at.find((s) => sideOf(s) === rec.side) || (modeNow() === 'layout' && !S.book.deck ? null : at[0] || null); };
  function pageData(sheet) {
    const unit = S.units[S.ui] || [];
    return S.lastDatas?.datas[unit.indexOf(+sheet.dataset.p)] || S.lastDatas?.datas.find(Boolean);
  }
  // the seal's side in the sheet's px: its real size on a page of this size, no larger than leaves the page a page
  function sizeOn(sheet) {
    const d = pageData(sheet), W = sheet.offsetWidth, H = sheet.offsetHeight;
    const k = d ? W / (S.desk?.page?.w || pageMm(d)) : W / 150;
    return Math.min(MM * k, W * .42, H * .3);
  }
  // what of the sheet has print or a picture on it: a small map of it, and the share of any box of that map (sheet px)
  function occupancy(sheet) {
    const W = sheet.offsetWidth, H = sheet.offsetHeight, k = 260 / W, w = 260, h = Math.max(1, Math.round(H * k));
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
    const base = sheet.getBoundingClientRect(), z = base.width / W || 1;
    const frame = sheet.querySelector(':scope > iframe'), doc = frame?.contentDocument;
    const fb = frame?.getBoundingClientRect(), fz = doc ? fb.width / doc.documentElement.clientWidth || 1 : 1;
    const own = (r) => [(r.left - base.left) / z, (r.top - base.top) / z, r.width / z, r.height / z];
    const inner = (r) => [(fb.left + r.left * fz - base.left) / z, (fb.top + r.top * fz - base.top) / z, r.width * fz / z, r.height * fz / z];
    const images = [...[...sheet.querySelectorAll(':scope > img, :scope > canvas:not(.parch)')].map((im) => [im, own(im.getBoundingClientRect())]),
      ...[...(doc?.images || [])].map((im) => [im, inner(im.getBoundingClientRect())])];
    for (const [im, [l, t, iw, ih]] of images) if ((im.naturalWidth || im.width) && iw > 0) { try { x.drawImage(im, l * k, t * k, iw * k, ih * k); } catch { /* not there yet */ } }
    const d = x.getImageData(0, 0, w, h).data, lum = new Uint8Array(w * h), hist = new Uint32Array(256);
    for (let i = 0; i < lum.length; i++) { lum[i] = (d[4 * i] * 77 + d[4 * i + 1] * 150 + d[4 * i + 2] * 29) >> 8; hist[lum[i]]++; }
    let mid = 0; for (let n = 0; mid < 255 && (n += hist[mid]) < lum.length / 2; mid++);
    const on = new Uint8Array(w * h);
    for (let i = 0; i < lum.length; i++) on[i] = Math.abs(lum[i] - mid) > 30 ? 1 : 0;
    const mark = ([l, t, rw, rh]) => {
      if (rw < .5 || rh < .5) return;
      const a = clamp(Math.floor(l * k) - 1, 0, w), b = clamp(Math.ceil((l + rw) * k) + 1, 0, w);
      for (let j = clamp(Math.floor(t * k) - 1, 0, h); j < clamp(Math.ceil((t + rh) * k) + 1, 0, h); j++) on.fill(1, j * w + a, j * w + b);
    };
    const text = (root, map) => {
      if (!root) return;
      const walk = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT), range = root.ownerDocument.createRange();
      for (let n; (n = walk.nextNode());) {
        if (!n.data.trim() || n.parentElement.closest('svg, style, script')) continue;
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) mark(map(r));
      }
    };
    text(sheet, own); text(doc?.body, inner);
    const sum = new Int32Array((w + 1) * (h + 1));
    for (let j = 0; j < h; j++) for (let i = 0, row = 0; i < w; i++) { row += on[j * w + i]; sum[(j + 1) * (w + 1) + i + 1] = sum[j * (w + 1) + i + 1] + row; }
    return (x0, y0, x1, y1) => {
      const a = clamp(Math.floor(x0 * k), 0, w), b = clamp(Math.ceil(x1 * k), 0, w), t = clamp(Math.floor(y0 * k), 0, h), u = clamp(Math.ceil(y1 * k), 0, h), n = (b - a) * (u - t);
      return n ? (sum[u * (w + 1) + b] - sum[t * (w + 1) + b] - sum[u * (w + 1) + a] + sum[t * (w + 1) + a]) / n : 0;
    };
  }
  const chineseBook = () => isChinese([...(S.sent?.values() || [])].map((s) => s.en || '').join(' ').slice(0, 2000) || S.book?.title || '');
  // the words beside the seal on this sheet: { lines: [[text, x, y]], size (font px), end }
  let measure = null;
  const laid = new WeakMap();
  function wordsOn(sheet, rec, size) {
    const key = `${S.token}|${rec.at}|${rec.x}|${rec.y}|${size}|${sheet.offsetWidth}`;
    const hit = laid.get(sheet);
    if (hit?.key === key) return hit.w;
    const W = sheet.offsetWidth, H = sheet.offsetHeight, lines = words(rec.at, chineseBook()), fs = size * .112;
    measure ||= document.createElement('canvas').getContext('2d'); measure.font = `${fs}px ${FONT}`;
    const tw = Math.max(...lines.map((t) => measure.measureText(t).width)), th = fs * 1.2;
    const p = placeWords({ W, H, x: rec.x * W, y: rec.y * H, size, tw, th, inked: occupancy(sheet) });
    // (each by its left end, so that what is written of it stands still as the rest follows)
    const w = { lines: lines.map((t, i) => [t, p.end ? p.x - measure.measureText(t).width : p.x, p.y + i * th]), size: fs, font: FONT, box: [p.end ? p.x - tw : p.x, p.y - th * .7, tw, th * 2.3] };
    laid.set(sheet, { key, w });
    return w;
  }
  // where the record's seal lies on a sheet, its own px
  function placed(sheet, rec) {
    const size = sizeOn(sheet);
    return { sheet, side: sideOf(sheet), x: rec.x * sheet.offsetWidth, y: rec.y * sheet.offsetHeight, size, W: sheet.offsetWidth, H: sheet.offsetHeight, words: wordsOn(sheet, rec, size) };
  }

  // ---- the impression on the page, as a part of its marks (marks.js asks)
  let hidden = null, shown = null;                // (hidden: the book whose seal is in the air; shown: how much of the words is written, 0..1)
  let gone = null;                                    // ({ id, rec } while one is being taken off: its words still to go)
  const recOf = (id) => get(id) || (gone?.id === id ? gone.rec : null);
  function hosts() {
    const rec = S.book && recOf(S.book.id);
    if (!rec || (hidden === S.book.id && shown === null)) return [];
    const sheet = sheetFor(rec);
    if (!sheet) return [];
    if (!pics.wax) { picture('wax').then((p) => p && repaint()); return []; }
    return [sheet];
  }
  function group(sheet) {
    if (!hosts().includes(sheet)) return null;
    const rec = recOf(S.book.id), q = placed(sheet, rec), g = document.createElementNS(NS, 'g');
    g.setAttribute('class', 'seal');
    if (hidden !== S.book.id) {
      const im = document.createElementNS(NS, 'image');
      for (const [k, v] of Object.entries({ href: pics.wax.getAttribute('src'), x: q.x - q.size / 2, y: q.y - q.size / 2, width: q.size, height: q.size })) im.setAttribute(k, v);
      g.append(im);
    }
    let n = hidden === S.book.id ? Math.round((shown || 0) * q.words.lines.reduce((a, [t]) => a + [...t].length, 0)) : Infinity;
    for (const [t, x, y] of q.words.lines) {
      const part = [...t].slice(0, Math.max(0, n)).join(''); n -= [...t].length;
      if (!part) continue;
      const e = document.createElementNS(NS, 'text');
      e.setAttribute('x', x); e.setAttribute('y', y); e.setAttribute('font-size', q.words.size.toFixed(2)); e.setAttribute('dominant-baseline', 'central');
      e.setAttribute('text-anchor', 'start');
      e.textContent = part;
      g.append(e);
    }
    return g;
  }
  function repaint() {
    if (typeof Marks !== 'undefined') Marks.draw();
    document.dispatchEvent(new Event('marks'));      // (the true book and the reading glass draw them anew)
  }

  // ---------------------------------------------------------------- pressing it, and taking it off
  let busy = null;                                   // ({ book, skip() } while one is seen coming or going)
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const reading = () => S.book && !S.opening && !window.BookAnim?.shelfOpen() && S.turn?.state === 'idle' && !window.BookAnim?.busy();
  const scene = () => (window.BookAnim?.seal?.can() ? window.BookAnim.seal : null);
  const ready = () => { picture('wax'); picture('mark'); return window.BookAnim?.seal?.load(); };
  // the sheet the seal goes on: of those open, the first with room, a translation before its original
  function choose() {
    const all = sheets().sort((a, b) => sideOf(b) - sideOf(a));
    if (!all.length) return null;
    const tries = all.map((sheet) => {
      const W = sheet.offsetWidth, H = sheet.offsetHeight, size = sizeOn(sheet);
      const spot = findSpot({ W, H, size, tw: size * .55, side: all.length > 1 || sheet.classList.contains('recto') ? sideOf(sheet) : 1, inked: occupancy(sheet) });
      return { sheet, spot, W, H };
    });
    return tries.find((t) => t.spot.blank) || tries.reduce((a, b) => (b.spot.ink < a.spot.ink - .01 ? b : a));
  }
  async function stamp() {
    if (busy || !reading()) return;
    const id = S.book.id;
    if (get(id)) { say(id); return; }
    const turn = S.token, job = busy = { book: id, skip: () => {} };
    let skipped = false;
    job.skip = () => { skipped = true; };
    ready();
    // (the book still coming to rest on the desk, or its pages still made: a moment for it)
    await Promise.all([picture('wax'), !reduce() && !scene() && window.BookAnim?.trueReady?.(2500)]);
    if (turn !== S.token || S.book.id !== id || !pics.wax) { busy = null; return; }
    const at = choose();
    if (!at) { busy = null; return; }
    const rec = { page: +at.sheet.dataset.p, side: sideOf(at.sheet), x: +(at.spot.x / at.W).toFixed(4), y: +(at.spot.y / at.H).toFixed(4), at: stampAt() };
    const animate = scene() && !reduce() && !skipped;
    if (animate) hidden = id;
    store(id, rec);
    try {
      if (animate) {
        const total = words(rec.at, chineseBook()).join('').length;
        const run = scene().play(placed(at.sheet, rec), { write: (p) => { if (Math.round(p * total) !== Math.round((shown || 0) * total)) { shown = p; repaint(); } }, land: () => { hidden = null; shown = null; repaint(); } });
        job.skip = run.skip;
        await run.done;
      }
    } catch (e) { console.warn('seal:', e); } finally {
      hidden = null; shown = null;
      if (busy === job) busy = null;
      repaint();
      if (!animate && !reduce()) pressFlat(at.sheet);
      spine(id);
    }
  }
  // (where there is no book's scene: pressed down on the page)
  function pressFlat(sheet) {
    const g = sheet.querySelector(':scope > svg.marks g.seal image');
    g?.animate?.([{ transform: 'scale(1.04)' }, { transform: 'scale(1)' }], { duration: 250, easing: 'cubic-bezier(.3,.7,.4,1)' });
  }
  async function lift() {
    const id = S.book.id, rec = get(id);
    if (!rec || busy) return;
    const sheet = sheetFor(rec), job = busy = { book: id, skip: () => {} };
    let flat = null, run = null;
    if (sheet && pics.wax) {
      const q = placed(sheet, rec);
      if (scene() && !reduce()) run = scene().peel(q);
      else if (!reduce()) flat = taken(q);
    }
    store(id, null);
    // (what was written by it taken up again letter by letter, as it was set down)
    gone = { id, rec }; hidden = id; shown = 1;
    const written = words(rec.at, chineseBook()).join('').length;
    let stop = false;
    const t0 = performance.now(), unwrite = () => {
      if (stop || !gone) return;
      const p = reduce() ? 0 : Math.max(0, 1 - (performance.now() - t0) / 600);
      if (Math.round(p * written) !== Math.round(shown * written)) { shown = p; repaint(); }
      if (p > 0) requestAnimationFrame(unwrite);
    };
    let skip = () => {};
    job.skip = () => { stop = true; shown = 0; skip(); repaint(); };
    if (run) { skip = run.skip; run.up.then(() => { repaint(); unwrite(); }); } else { repaint(); unwrite(); }
    try { await (run?.done || flat); await new Promise((r) => setTimeout(r, Math.max(0, 620 - (performance.now() - t0)))); }
    finally { stop = true; gone = null; hidden = null; shown = null; if (busy === job) busy = null; repaint(); spine(id); }
  }
  // (a piece of wax taken up off a flat page and away past the window's foot)
  function taken(q) {
    const r = q.sheet.getBoundingClientRect(), z = r.width / q.W, s = q.size * z;
    const im = pics.wax.cloneNode();
    Object.assign(im.style, { position: 'fixed', left: `${r.left + (q.x - q.size / 2) * z}px`, top: `${r.top + (q.y - q.size / 2) * z}px`, width: `${s}px`, height: `${s}px`, zIndex: 30, pointerEvents: 'none' });
    im.id = 'sealTaken';
    document.body.append(im);
    const down = innerHeight - parseFloat(im.style.top) + s;
    const a = im.animate([{ transform: 'none' }, { transform: 'translate(0, -6px) rotate(-7deg) scale(1.05)', offset: .18 }, { transform: `translate(${s * .4}px, ${down}px) rotate(14deg) scale(1.1)` }], { duration: 750, easing: 'cubic-bezier(.45,0,.7,.6)', fill: 'forwards' });
    return a.finished.catch(() => {}).then(() => im.remove());
  }
  function say(id) {
    const rec = get(id);
    if (!rec) return;
    const there = sheets().some((s) => +s.dataset.p === rec.page);
    window.sayLine?.(`这本书 ${dateSaid(rec.at)}读完${there ? '' : `，印在第 ${rec.page} 页`}。再按一次 E 揭掉`);
  }
  const armed = { book: null, at: 0 };
  function key() {
    if (busy) { busy.skip(); return; }
    if (!reading()) return;
    const id = S.book.id;
    if (!get(id)) { stamp(); return; }
    if (again(armed, id, performance.now()) === 'say') say(id); else lift();
  }
  // (the seal on the writing table pressed: back to reading, and there as E does; sealed already, only said)
  async function fromDesk(leave) {
    leave();
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (reading() && (scene() || !document.body.classList.contains('book'))) break;
    }
    stamp();
  }
  // (a turn, the study: what is in the air is put where it was going)
  function settle() { busy?.skip(); }
  // any press or key while it is in the air: there at once
  for (const type of ['pointerdown', 'keydown']) {
    addEventListener(type, (e) => {
      if (!busy || (type === 'keydown' && (e.metaKey || e.ctrlKey || ['Shift', 'Alt', 'Meta', 'Control'].includes(e.key)))) return;
      e.preventDefault(); e.stopImmediatePropagation();
      busy.skip();
      if (type === 'pointerdown') addEventListener('click', (c) => c.stopImmediatePropagation(), { capture: true, once: true });
    }, true);
  }

  // ---- the spine
  function spine(id) {
    Promise.resolve(get(id) ? picture('mark') : null).then(() => window.BookAnim?.seal?.spine(id));
  }
  // the paper seal on a spine w x h px, `mm` px to a millimetre of the book: 6 mm over its foot, 15 mm across, less on a narrow back, none on one under 9 mm
  function spineMark(x, w, h, mm) {
    const back = w / 1.09 / mm, m = pics.mark;
    if (back < 9) return false;
    if (!m) { picture('mark'); return false; }
    const d = Math.min(15, back * .86) * mm, cy = h - 5 * mm - d / 2;
    x.save();
    x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = .5 * mm; x.shadowOffsetY = .25 * mm;
    x.drawImage(m, w / 2 - d / 2, cy - d / 2, d, d);
    x.restore();
    // (the round of the back over it, as over all of the spine)
    const g = x.createLinearGradient(w / 2 - d / 2, 0, w / 2 + d / 2, 0);
    g.addColorStop(0, 'rgba(0,0,0,.28)'); g.addColorStop(.38, 'rgba(255,240,220,.05)'); g.addColorStop(.6, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.34)');
    x.save(); x.beginPath(); x.arc(w / 2, cy, d / 2 - .4 * mm, 0, 7); x.clip(); x.fillStyle = g; x.fillRect(w / 2 - d / 2, cy - d / 2, d, d); x.restore();
    return true;
  }

  // ---- the last page
  const st = { book: null, since: null, said: false };
  if (!/[?&]face=/.test(location.search)) {
    setInterval(() => {
      if (typeof S === 'undefined' || !S.book || !S.units?.[S.ui] || busy) return;
      const last = S.units[S.ui].includes(total(S.book));
      if (remind(st, { book: S.book.id, last, sealed: !!get(S.book.id), seen: !document.hidden && reading() }, performance.now())) {
        window.sayLine?.('最后一页了。读完的话，按 E 盖一枚火漆印');
        ready();
      }
    }, 500);
    // (turned to: drawn again once both sides of the new pages are there)
    addEventListener('turn:idle', () => setTimeout(() => { if (S.book && get(S.book.id)) repaint(); }, 0));
    load();
  }

  return { ...pure, repaint, get, has: (id) => !!get(id), all: table, load, key, stamp, fromDesk, lift, settle, busy: () => !!busy, hosts, group, image, picture, spine, spineMark, sheets, sideOf, choose, placed };
})();
