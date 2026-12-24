// The reader's marks on a sentence (docs/design.md 7.9), made as a reader with a pencil and a bottle
// of red ink makes them, not a screen's highlighter:
//   pointed at: a pencil line under each of its lines;
//   picked out (a click; shift-click for a run of them): the line in red ink;
//   either way a short vermilion rule down the side of its column away from the spine (left of a
//   left-hand page's, right of a right-hand one's), and beyond the rule, where there is bare paper
//   for it (the page's outer margin, mostly), a printer's hand (manicule) by the first line,
//   pointing in. Where the place is taken (a picture, the next column's print) the rule alone.
// On a layer of its own over each page (and over the translation as a list) that takes no pointer
// events, multiplied into the paper, under the page's own filter (dim, inverted). The lines waver as
// by hand, seeded by sentence and line: a sentence's mark is the same every time.
const Marks = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function random(seed) {                           // (mulberry32, seeded by a string)
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
    return () => {
      h = (h + 0x6d2b79f5) | 0;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // boxes of one printed line made one (a line stored in pieces: italics, a change of face), kept
  // in reading order
  function lines(boxes) {
    const out = [];
    for (const b of boxes) {
      const q = out.find((q) => Math.min(q.y + q.h, b.y + b.h) - Math.max(q.y, b.y) > .6 * Math.min(q.h, b.h)
        && Math.max(b.x - q.x - q.w, q.x - b.x - b.w) < 1.2 * Math.min(q.h, b.h));
      if (!q) { out.push({ ...b }); continue; }
      const x1 = Math.max(q.x + q.w, b.x + b.w), y1 = Math.max(q.y + q.h, b.y + b.h);
      q.x = Math.min(q.x, b.x); q.y = Math.min(q.y, b.y); q.w = x1 - q.x; q.h = y1 - q.y;
    }
    return out;
  }

  // the sheet an original page's rectangle lies on (an EPUB page's are in its frame)
  const sheetOf = (el) => (el.ownerDocument === document ? el : el.ownerDocument.defaultView?.frameElement)?.closest('.sheet');
  // page units to sheet px: a PDF page's picture fills its sheet; an EPUB page's frame is zoomed by S.k
  function scaleOf(sheet, f, el) {
    const d = S.lastDatas?.datas[S.units[S.ui]?.indexOf(parseInt(f, 10))];
    return el.ownerDocument !== document || !d ? [S.k, S.k] : [sheet.offsetWidth / d.width, sheet.offsetHeight / d.height];
  }
  const scaled = (boxes, [kx, ky]) => boxes.map((b) => ({ x: b.x * kx, y: b.y * ky, w: b.w * kx, h: b.h * ky }));

  // the lines of text in el, in host's own px (host: a sheet, or the translation's list)
  function textLines(el, host) {
    const base = host.getBoundingClientRect(), z = base.width / host.offsetWidth || 1;
    const range = document.createRange(), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = [];
    for (let n; (n = walk.nextNode());) {
      range.selectNodeContents(n);
      for (const c of range.getClientRects()) if (c.width > .5 && c.height > .5)
        out.push({ x: (c.left - base.left) / z, y: (c.top - base.top) / z, w: c.width / z, h: c.height / z });
    }
    return out;
  }

  // the sentences of f's paragraph (it lies in one column, or runs from one into the next)
  let paraTok = -1, paraMap = null;
  function paragraph(f) {
    if (paraTok !== S.token) {
      paraTok = S.token;
      paraMap = new Map();
      const units = S.units[S.ui] || [], datas = S.lastDatas?.datas || [];
      for (let j = 0; j < units.length; j++) {
        const p = units[j], d = datas[j];
        if (!d) continue;
        for (const q of d.paras || []) {
          const fids = q.map((s) => fid(p, s.id));
          for (const g of fids) paraMap.set(g, fids);
        }
      }
    }
    return paraMap.get(f) || [f];
  }

  // cache key for layout-dependent measurements on host (invalidated on unit, scale, resize, font or heading changes)
  const layoutKey = (host, hw, hh) => `${S.token}|${S.k}|${hw ?? host.offsetWidth}|${hh ?? host.offsetHeight}|${PREFS.headScale}|${PREFS.headWeight}|${PREFS.hant}|${localStorage.getItem('zhFont') || ''}`;
  const spanLinesCache = new WeakMap();
  function cachedTextLines(el, host, key) {
    let entry = spanLinesCache.get(el);
    if (entry && entry.host === host && entry.key === key) return entry.lines;
    const ls = textLines(el, host);
    spanLinesCache.set(el, { host, key, lines: ls });
    return ls;
  }

  // each line with its column's extent (c0, c1): that of the paragraph's lines above and below it
  const inColumn = (ls, para) => ls.map((l) => {
    let c0 = l.x, c1 = l.x + l.w;
    for (let i = 0; i < para.length; i++) {
      const q = para[i];
      if (q.x < l.x + l.w && q.x + q.w > l.x) {
        if (q.x < c0) c0 = q.x;
        if (q.x + q.w > c1) c1 = q.x + q.w;
      }
    }
    return { ...l, c0, c1 };
  });

  // where sentence f lies: on its original page and in the translation (a book read as printed: on
  // one of its two pages), each { host, lines, rot } in host px
  let placesState = '', placesCache = new Map();
  function places(f) {
    const st = `${S.token}|${S.rects.size}|${S.zh.size}`;
    if (placesState !== st) { placesState = st; placesCache.clear(); }
    const hit = placesCache.get(f);
    if (hit && hit.every((p) => p.host.isConnected && !p.host.closest('.row.turning') && p.lk === layoutKey(p.host))) {
      return hit;
    }
    const out = [], rot = S.rot.get(f), para = paragraph(f);
    const turned = ([kx, ky]) => rot && { cx: rot.cx * kx, cy: rot.cy * ky, w: rot.w * kx, h: rot.h * ky, deg: rot.deg };
    const el = S.rects.get(f)?.find((e) => e.isConnected), sheet = el && sheetOf(el);
    if (sheet && !sheet.closest('.row.turning')) {
      const hw = sheet.offsetWidth, hh = sheet.offsetHeight, lk = layoutKey(sheet, hw, hh);
      const d = S.lastDatas?.datas[S.units[S.ui]?.indexOf(parseInt(f, 10))];
      const k = el.ownerDocument !== document || !d ? [S.k, S.k] : [hw / d.width, hh / d.height];
      const of = (g) => scaled(S.boxes.get(g) || [], k);
      out.push({ host: sheet, lk, lines: inColumn(lines(of(f)), lines(para.flatMap(of))), rot: turned(k) });
    }
    const spans = (S.zh.get(f) || []).filter((s) => s.isConnected && !s.closest('.row.turning'));
    if (spans.length) {
      const host = spans[0].closest('.sheet') || $('trans'), lk = layoutKey(host);
      const of = (g) => (S.zh.get(g) || []).filter((s) => host.contains(s)).flatMap((s) => cachedTextLines(s, host, lk));
      out.push({ host, lk, lines: inColumn(lines(of(f)), lines(para.flatMap(of))), rot: host !== $('trans') && turned([S.k, S.k]) });
    }
    placesCache.set(f, out);
    return out;
  }

  // all the print on host, as lines (what the rule keeps outside of, and the hand clear of)
  const printCache = new WeakMap();
  function printOn(host, hw, hh) {
    const key = layoutKey(host, hw, hh);
    const hit = printCache.get(host);
    if (hit && hit.key === key) return hit.lines;
    const spans = host.querySelectorAll(host === $('trans') ? '.sent' : '.pagelayer .sent');
    let out;
    if (spans.length || host === $('trans')) {
      out = [];
      for (const s of spans) {
        const ls = cachedTextLines(s, host, key);
        for (let i = 0; i < ls.length; i++) out.push(ls[i]);
      }
    } else {
      out = [];
      for (const [f, els] of S.rects) if (els[0]?.isConnected && sheetOf(els[0]) === host)
        out.push(...scaled(S.boxes.get(f) || [], scaleOf(host, f, els[0])));
    }
    printCache.set(host, { key, lines: out });
    return out;
  }

  // is the page's picture bare paper in box b (sheet px)? A PDF page is its picture; an EPUB page's
  // art is its pictures (a full-page background among them)
  const probe = Object.assign(document.createElement('canvas'), { width: 24, height: 24 });
  const bareCache = new WeakMap();
  function bare(host, b, hw, hh) {
    const imgs = [];
    let imgSrcs = '';
    for (let c = host.firstElementChild; c; c = c.nextElementSibling) {
      if (c.tagName === 'IMG') { imgs.push(c); imgSrcs += (c.getAttribute('src') || '') + ','; }
    }
    const W = hw ?? host.offsetWidth, H = hh ?? host.offsetHeight;
    const bkey = `${S.token}|${W}|${H}|${imgSrcs}`;
    let bc = bareCache.get(host);
    if (!bc || bc.key !== bkey) { bc = { key: bkey, m: new Map() }; bareCache.set(host, bc); }
    const qk = `${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.w)},${Math.round(b.h)}`;
    if (bc.m.has(qk)) return bc.m.get(qk);
    const pics = imgs.map((im) => [im, 0, 0, W, H]);
    let iframe = null;
    for (let c = host.firstElementChild; c; c = c.nextElementSibling) if (c.tagName === 'IFRAME') { iframe = c; break; }
    for (const im of iframe?.contentDocument?.images || []) {
      const r = im.getBoundingClientRect();
      pics.push([im, r.left * S.k, r.top * S.k, r.width * S.k, r.height * S.k]);
    }
    const x = probe.getContext('2d', { willReadFrequently: true }), N = probe.width;
    x.fillStyle = '#fff'; x.fillRect(0, 0, N, N);
    for (const [im, l, t, w, h] of pics) {
      if (!im.complete || !im.naturalWidth) { im.addEventListener('load', draw, { once: true }); return false; }
      const x0 = Math.max(b.x, l), y0 = Math.max(b.y, t), x1 = Math.min(b.x + b.w, l + w), y1 = Math.min(b.y + b.h, t + h);
      if (x1 <= x0 || y1 <= y0) continue;
      const nx = im.naturalWidth / w, ny = im.naturalHeight / h, cx = N / b.w, cy = N / b.h;
      x.drawImage(im, (x0 - l) * nx, (y0 - t) * ny, (x1 - x0) * nx, (y1 - y0) * ny,
        (x0 - b.x) * cx, (y0 - b.y) * cy, (x1 - x0) * cx, (y1 - y0) * cy);
    }
    const d = x.getImageData(0, 0, N, N).data, L = new Float32Array(d.length >> 2);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) L[j] = .299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2];
    L.sort();
    const mid = L[L.length >> 1];
    let diff = 0;
    for (let i = 0; i < L.length; i++) if (Math.abs(L[i] - mid) > 28) diff++;
    const ok = mid > 170 && diff < L.length * .03;
    bc.m.set(qk, ok);
    return ok;
  }

  function path(g, cls, d, width, opacity) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('class', cls); p.setAttribute('d', d);
    p.setAttribute('stroke-width', width.toFixed(2)); p.setAttribute('opacity', opacity);
    g.append(p);
  }

  // a line drawn by hand under a line of print, from x0 to x1 at y: a main stroke and a faint
  // second one beside it, both wavering a little
  function underline(g, cls, x0, x1, y, u, rnd) {
    const stroke = (a, b, y0) => {
      let d = `M${a.toFixed(1)} ${(y0 + (rnd() - .5) * u).toFixed(2)}`;
      for (let x = a; x < b - .5;) {
        const nx = Math.min(b, x + 26 * u * (.7 + .6 * rnd()));
        d += ` Q${((x + nx) / 2).toFixed(1)} ${(y0 + (rnd() - .5) * 1.8 * u).toFixed(2)} ${nx.toFixed(1)} ${(y0 + (rnd() - .5) * .8 * u).toFixed(2)}`;
        x = nx;
      }
      return d;
    };
    path(g, cls, stroke(x0, x1, y), 1.25 * u, .8);
    if (x1 - x0 > 12 * u) path(g, cls, stroke(x0 + 3 * u, x1 - 4 * u, y + .6 * u), .7 * u, .35);
  }

  // the rules beside the lines ls (one to each column they lie in), and the hand by the first of
  // them if the margin there is the page's own and bare
  function margin(g, host, ls, u, info) {
    const { list, W, H, far, left, print } = info;
    const cols = [];
    for (const l of ls) {
      let c = cols.find((c) => Math.min(c.c1, l.c1) - Math.max(c.c0, l.c0) > .5 * Math.min(c.c1 - c.c0, l.c1 - l.c0));
      if (!c) cols.push(c = { c0: l.c0, c1: l.c1, ls: [] });
      c.c0 = Math.min(c.c0, l.c0); c.c1 = Math.max(c.c1, l.c1); c.ls.push(l);
    }
    cols.forEach((c, i) => {
      let top = Infinity, bot = -Infinity, firstL = c.ls[0];
      for (let k = 0; k < c.ls.length; k++) {
        const l = c.ls[k];
        if (l.y < top) top = l.y;
        if (l.y + l.h > bot) bot = l.y + l.h;
        if (l.y < firstL.y) firstL = l;
      }
      let nextN = null;
      if (left) {
        for (let k = 0; k < print.length; k++) {
          const q = print[k];
          if (q.y + q.h > top + 2 && q.y < bot - 2 && q.x + q.w <= c.c0 + 2 * u) {
            const v = q.x + q.w;
            if (nextN === null || v > nextN) nextN = v;
          }
        }
      } else {
        for (let k = 0; k < print.length; k++) {
          const q = print[k];
          if (q.y + q.h > top + 2 && q.y < bot - 2 && q.x >= c.c1 - 2 * u) {
            if (nextN === null || q.x < nextN) nextN = q.x;
          }
        }
      }
      let x;
      if (left) {
        x = Math.max(c.c0 - 7 * u, nextN === null ? 9 * u : (nextN + c.c0) / 2);
        if (x > c.c0 - 2 * u) return;
      } else {
        x = Math.min(c.c1 + 7 * u, nextN === null ? far - 9 * u : (nextN + c.c1) / 2);
        if (x < c.c1 + 2 * u) return;
      }
      const out = left ? -1 : 1;
      path(g, 'rule', `M${x.toFixed(1)} ${(top + 1).toFixed(1)} Q${(x + out * .9 * u).toFixed(1)} ${((top + bot) / 2).toFixed(1)} ${x.toFixed(1)} ${(bot - 1).toFixed(1)}`, 1.5 * u, .85);
      if (!i) hand(g, host, firstL, x, left, far, u, print, W, H, list);
    });
  }

  // a printer's hand beyond the rule at x, by the line l: as large as there is room for, none where
  // the place is not bare
  const handWidthCache = new Map();
  function hand(g, host, l, x, left, far, u, print, W, H, list) {
    const cy = l.y + l.h / 2;
    const ch = left ? '☞︎' : '☜︎';
    const size = list ? 21 : clamp(W * .042, 14, 27);
    const sizes = [size, size * .86, size * .73];
    let t = null;
    for (let i = 0; i < 3; i++) {
      const s = sizes[i], sf = s.toFixed(1), wk = `${ch}|${sf}`;
      let w = handWidthCache.get(wk);
      if (w == null) {
        if (!t) {
          t = document.createElementNS(NS, 'text');
          t.setAttribute('y', cy); t.setAttribute('text-anchor', left ? 'end' : 'start');
          t.setAttribute('dominant-baseline', 'central'); t.setAttribute('x', left ? x - 5 * u : x + 5 * u);
          t.textContent = ch;
        }
        t.setAttribute('font-size', sf);
        // Attach transiently only on first-ever width miss so getComputedTextLength resolves CSS font metrics
        const svg = marksOn(host);
        if (!t.isConnected) svg.append(t);
        w = t.getComputedTextLength();
        t.remove();
        if (w > 0) handWidthCache.set(wk, w);
      }
      const box = { x: left ? x - 5 * u - w : x + 5 * u, y: cy - s * .36, w, h: s * .72 };
      if (box.x >= 6 * u && box.x + w <= far - 6 * u
        && !print.some((q) => q.x < box.x + box.w && q.x + q.w > box.x && q.y < box.y + box.h && q.y + q.h > box.y)
        && (list || bare(host, box, W, H))) {
        if (!t) {
          t = document.createElementNS(NS, 'text');
          t.setAttribute('y', cy); t.setAttribute('text-anchor', left ? 'end' : 'start');
          t.setAttribute('dominant-baseline', 'central'); t.setAttribute('x', left ? x - 5 * u : x + 5 * u);
          t.textContent = ch;
        }
        t.setAttribute('font-size', sf);
        g.append(t);
        return;
      }
    }
  }

  function hostInfo(host) {
    const list = host === $('trans');
    const W = host.offsetWidth, H = host.offsetHeight;
    const row = host.closest('.row');
    let sheetCount = 0, firstSheet = null;
    if (row && !list) {
      for (let c = row.firstElementChild; c; c = c.nextElementSibling) {
        if (c.classList.contains('sheet')) { if (!firstSheet) firstSheet = c; sheetCount++; }
      }
    }
    let hasPageLayer = false;
    if (!list && sheetCount <= 1 && !host.classList.contains('recto')) {
      for (let c = host.firstElementChild; c; c = c.nextElementSibling) if (c.classList.contains('pagelayer')) { hasPageLayer = true; break; }
    }
    const left = !list && (sheetCount > 1 ? firstSheet === host : !host.classList.contains('recto') && !hasPageLayer);
    const base = list && host.getBoundingClientRect();
    const far = list ? ($('right').getBoundingClientRect().right - base.left) / (base.width / W || 1) : W;
    return { list, W, H, far, left, u: list ? 1 : clamp(W / 560, .8, 1.6), orig: !!host.closest('#pagebox'), print: printOn(host, W, H) };
  }

  function buildGroups(host, marked, info) {
    const groups = [], u = info.u, sideTag = info.orig ? 'o' : 't';
    for (const kind of ['pencil', 'blue', 'ink']) {
      const here = marked[kind];
      if (!here.length) continue;
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', kind);
      if (kind === 'pencil') g.setAttribute('opacity', '.85');   // (pointed at: a lighter hand)
      for (const { f, lines: ls, rot } of here) {
        const rnd = random(`${f}:${sideTag}`);
        if (rot) {                                           // a slanted label: along it, no margin
          const part = document.createElementNS(NS, 'g');
          part.setAttribute('transform', `rotate(${rot.deg} ${rot.cx} ${rot.cy})`);
          g.append(part);
          underline(part, 'line', rot.cx - rot.w / 2, rot.cx + rot.w / 2, rot.cy + rot.h / 2, u, rnd);
        } else for (const l of ls) underline(g, 'line', l.x, l.x + l.w, l.y + l.h - 1.2 * u, u, rnd);
      }
      const beside = here.flatMap((m) => (m.rot ? [] : m.lines));
      if (beside.length && kind !== 'blue') margin(g, host, beside, u, info);
      groups.push(g);
    }
    return groups;
  }

  // a loop drawn round a word by hand, from the upper left, not quite closing where it began
  function ring(g, b, u, rnd) {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = b.w / 2 + 3.5 * u, ry = b.h / 2 - .3 * u;
    const from = -2.6 + .5 * rnd(), n = 26, pts = [];
    for (let i = 0; i <= n; i++) {
      const t = from + (2 * Math.PI + .5) * i / n, c = Math.cos(t), s = Math.sin(t);   // (a rounded box, not an ellipse: the word's ends stay inside)
      pts.push([cx + rx * Math.sign(c) * Math.sqrt(Math.abs(c)) + (rnd() - .5) * u,
        cy + ry * Math.sign(s) * Math.sqrt(Math.abs(s)) + (rnd() - .5) * u + (i / n - .5) * 1.8 * u]);
    }
    let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(2)}`;
    for (let i = 1; i < n; i++) d += ` Q${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(2)} ${((pts[i][0] + pts[i + 1][0]) / 2).toFixed(1)} ${((pts[i][1] + pts[i + 1][1]) / 2).toFixed(2)}`;
    path(g, 'ring', d, 1.2 * u, .85);
  }

  // boxes that touch made one (words that follow each other: "der Zug" in one loop)
  function joined(boxes, near) {
    const out = [];
    for (const b of boxes.slice().sort((a, c) => a.y - c.y || a.x - c.x)) {
      const q = out.find((q) => Math.abs(q.y + q.h / 2 - b.y - b.h / 2) < .5 * b.h && b.x - q.x - q.w < near(q, b) && b.x >= q.x);
      if (!q) { out.push({ ...b }); continue; }
      q.w = Math.max(q.x + q.w, b.x + b.w) - q.x; q.k = b.k;
    }
    return out;
  }

  // where the pointed word S.word and what renders it lie, each { host, boxes } in host px
  function wordPlaces({ f, g, words }) {
    const out = [];
    const el = S.rects.get(f)?.find((e) => e.isConnected), sheet = el && sheetOf(el);
    if (sheet && !sheet.closest('.row.turning')) {
      const mine = (S.words.get(f) || []).filter((b) => words.includes(b.k));
      const one = joined(mine, (q, b) => (b.k === q.k + 1 ? b.h : 0));
      if (one.length) out.push({ host: sheet, boxes: scaled(one, scaleOf(sheet, f, el)) });
    }
    const spans = (S.zh.get(f) || []).filter((s) => s.isConnected && !s.closest('.row.turning'));
    if (g.length && spans.length) {
      const host = spans[0].closest('.sheet') || $('trans'), mine = g.map((i) => `.zh .w[data-g="${i}"]`).join();
      const boxes = spans.filter((s) => host.contains(s))
        .flatMap((s) => [...s.querySelectorAll(mine)].flatMap((w) => textLines(w, host)));
      if (boxes.length) out.push({ host, boxes: joined(boxes, () => 2) });
    }
    return out;
  }

  const unit = (host) => (host === $('trans') ? 1 : clamp(host.offsetWidth / 560, .8, 1.6));
  const activeSvgs = new Set();
  let hasWordGroups = false;
  function marksOn(host) {
    for (let c = host.lastElementChild; c; c = c.previousElementSibling) {
      if (c.tagName === 'svg' && c.classList.contains('marks')) return c;
    }
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'marks'); svg.setAttribute('aria-hidden', 'true');
    host.append(svg);
    activeSvgs.add(svg);
    return svg;
  }

  // the words pointed at (S.word) and looked up (S.looked) and what renders them (a novel:
  // tools/novel), ringed in red ink as a reader rings a word to look up
  const activeWordGroups = [];
  function words() {
    // Read phase: compute all word geometry and build detached <g> before mutating live DOM
    const toAppend = [];
    if (!FACE && (S.looked || S.word)) {
      const done = new Set();
      for (const q of [S.looked, S.word]) {          // (the one looked up stays ringed)
        const key = q && `${q.f}/${q.words.join()}`;
        if (!q || done.has(key)) continue;
        done.add(key);
        for (const { host, boxes } of wordPlaces(q)) {
          const u = unit(host);
          const g = document.createElementNS(NS, 'g');
          g.setAttribute('class', 'word');
          boxes.forEach((b, i) => ring(g, b, u, random(`${key}:${i}`)));
          toAppend.push([host, g]);
        }
      }
    }
    // Write phase: remove previous word groups and attach new ones in one batch
    if (activeWordGroups.length) {
      for (let i = 0; i < activeWordGroups.length; i++) activeWordGroups[i].remove();
      activeWordGroups.length = 0;
    }
    if (toAppend.length) {
      for (let i = 0; i < toAppend.length; i++) {
        const [host, g] = toAppend[i];
        marksOn(host).append(g);
        activeWordGroups.push(g);
      }
      hasWordGroups = true;
    } else {
      hasWordGroups = false;
    }
    document.dispatchEvent(new Event('marks'));      // (the reading glass draws them anew)
  }

  // the marks of what is pointed at (S.hover) and picked out (S.sel), made anew
  function draw() {
    if (FACE || !S.book || S.book.deck) {
      for (const s of activeSvgs) { if (s.isConnected && !s.closest('.row.turning')) s.remove(); }
      activeSvgs.clear();
      activeWordGroups.length = 0;
      hasWordGroups = false;
      if (S.book?.deck && !FACE) { seals(); document.dispatchEvent(new Event('marks')); }
      return;
    }
    // Read phase: compute all layout geometry & detached SVG groups BEFORE mutating live DOM
    const picked = S.sel.length ? S.sel : S.pinned ? [S.pinned] : [];
    const hosts = new Map();
    const add = (f, kind) => {
      for (const p of places(f)) {
        if (!hosts.has(p.host)) hosts.set(p.host, { pencil: [], blue: [], ink: [] });
        hosts.get(p.host)[kind].push({ f, ...p });
      }
    };
    for (const f of picked) add(f, 'ink');
    if (S.said && !picked.includes(S.said)) add(S.said, 'blue');         // (being read aloud, phonograph.js)
    if (S.hover && !picked.includes(S.hover) && S.hover !== S.said) add(S.hover, 'pencil');
    // (the wax seal of a book read to its end lies on its page, seal.js)
    for (const host of window.Sealed?.hosts() || []) if (!hosts.has(host)) hosts.set(host, { pencil: [], blue: [], ink: [] });
    const built = [];
    for (const [host, marked] of hosts) {
      const info = hostInfo(host);
      built.push([host, buildGroups(host, marked, info)]);
    }
    // Write phase: reuse existing svg.marks on active hosts, remove stale ones
    for (const s of [...activeSvgs]) {
      if (!s.isConnected) { activeSvgs.delete(s); continue; }
      if (s.closest('.row.turning')) { activeSvgs.delete(s); continue; }
      if (!hosts.has(s.parentElement)) { s.remove(); activeSvgs.delete(s); }
    }
    for (const [host, groups] of built) {
      const svg = marksOn(host);
      svg.replaceChildren(...groups);
      const seal = window.Sealed?.group(host);
      if (seal) svg.prepend(seal);
    }
    words();
  }

  // (a slide: no pencil, no red ink, but its seal if it has one)
  function seals() {
    for (const host of window.Sealed?.hosts() || []) {
      const seal = window.Sealed.group(host);
      if (seal) marksOn(host).replaceChildren(seal);
    }
  }

  return { draw, words };
})();
