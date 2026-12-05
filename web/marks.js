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
  function paragraph(f) {
    const p = parseInt(f, 10), d = S.lastDatas?.datas[S.units[S.ui]?.indexOf(p)];
    const para = d?.paras.find((q) => q.some((s) => fid(p, s.id) === f));
    return para ? para.map((s) => fid(p, s.id)) : [f];
  }

  // each line with its column's extent (c0, c1): that of the paragraph's lines above and below it
  const inColumn = (ls, para) => ls.map((l) => {
    const col = [l, ...para.filter((q) => q.x < l.x + l.w && q.x + q.w > l.x)];
    return { ...l, c0: Math.min(...col.map((q) => q.x)), c1: Math.max(...col.map((q) => q.x + q.w)) };
  });

  // where sentence f lies: on its original page and in the translation (a book read as printed: on
  // one of its two pages), each { host, lines, rot } in host px
  function places(f) {
    const out = [], rot = S.rot.get(f), para = paragraph(f);
    const turned = ([kx, ky]) => rot && { cx: rot.cx * kx, cy: rot.cy * ky, w: rot.w * kx, h: rot.h * ky, deg: rot.deg };
    const el = S.rects.get(f)?.find((e) => e.isConnected), sheet = el && sheetOf(el);
    if (sheet && !sheet.closest('.row.turning')) {
      const k = scaleOf(sheet, f, el), of = (g) => scaled(S.boxes.get(g) || [], k);
      out.push({ host: sheet, lines: inColumn(lines(of(f)), lines(para.flatMap(of))), rot: turned(k) });
    }
    const spans = (S.zh.get(f) || []).filter((s) => s.isConnected && !s.closest('.row.turning'));
    if (spans.length) {
      const host = spans[0].closest('.sheet') || $('trans');
      const of = (g) => (S.zh.get(g) || []).filter((s) => host.contains(s)).flatMap((s) => textLines(s, host));
      out.push({ host, lines: inColumn(lines(of(f)), lines(para.flatMap(of))), rot: host !== $('trans') && turned([S.k, S.k]) });
    }
    return out;
  }

  // all the print on host, as lines (what the rule keeps outside of, and the hand clear of)
  function printOn(host) {
    const spans = host.querySelectorAll(host === $('trans') ? '.sent' : '.pagelayer .sent');
    if (spans.length || host === $('trans')) return [...spans].flatMap((s) => textLines(s, host));
    const out = [];
    for (const [f, els] of S.rects) if (els[0]?.isConnected && sheetOf(els[0]) === host)
      out.push(...scaled(S.boxes.get(f) || [], scaleOf(host, f, els[0])));
    return out;
  }

  // is the page's picture bare paper in box b (sheet px)? A PDF page is its picture; an EPUB page's
  // art is its pictures (a full-page background among them)
  const probe = Object.assign(document.createElement('canvas'), { width: 24, height: 24 });
  function bare(host, b) {
    const pics = [...host.querySelectorAll(':scope > img')].map((im) => [im, 0, 0, host.offsetWidth, host.offsetHeight]);
    for (const im of host.querySelector(':scope > iframe')?.contentDocument?.images || []) {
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
    const d = x.getImageData(0, 0, N, N).data, L = [];
    for (let i = 0; i < d.length; i += 4) L.push(.299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2]);
    const mid = L.slice().sort((a, c) => a - c)[L.length >> 1];
    return mid > 170 && L.filter((v) => Math.abs(v - mid) > 28).length < L.length * .03;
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
  function margin(g, host, ls, u) {
    const list = host === $('trans'), print = printOn(host);
    // the side away from the spine: left of a left-hand page (the original; the first of a spread),
    // right of a right-hand one; of the list, the right
    const row = host.closest('.row'), sheets = row ? [...row.querySelectorAll(':scope > .sheet')] : [];
    const left = !list && (sheets.length > 1 ? sheets.indexOf(host) === 0
      : !host.matches('.recto') && !host.querySelector(':scope > .pagelayer'));
    const base = list && host.getBoundingClientRect();
    const W = host.offsetWidth, far = list ? ($('right').getBoundingClientRect().right - base.left) / (base.width / W || 1) : W;
    const cols = [];
    for (const l of ls) {
      let c = cols.find((c) => Math.min(c.c1, l.c1) - Math.max(c.c0, l.c0) > .5 * Math.min(c.c1 - c.c0, l.c1 - l.c0));
      if (!c) cols.push(c = { c0: l.c0, c1: l.c1, ls: [] });
      c.c0 = Math.min(c.c0, l.c0); c.c1 = Math.max(c.c1, l.c1); c.ls.push(l);
    }
    cols.forEach((c, i) => {
      const top = Math.min(...c.ls.map((l) => l.y)), bot = Math.max(...c.ls.map((l) => l.y + l.h));
      const rows = print.filter((q) => q.y + q.h > top + 2 && q.y < bot - 2);
      // the next print on that side on the same lines (another column, a caption): the rule keeps
      // to the gap between
      const next = left ? rows.filter((q) => q.x + q.w <= c.c0 + 2 * u).map((q) => q.x + q.w)
        : rows.filter((q) => q.x >= c.c1 - 2 * u).map((q) => q.x);
      let x;
      if (left) {
        const n = next.length ? Math.max(...next) : null;
        x = Math.max(c.c0 - 7 * u, n === null ? 9 * u : (n + c.c0) / 2);
        if (x > c.c0 - 2 * u) return;
      } else {
        const n = next.length ? Math.min(...next) : null;
        x = Math.min(c.c1 + 7 * u, n === null ? far - 9 * u : (n + c.c1) / 2);
        if (x < c.c1 + 2 * u) return;
      }
      const out = left ? -1 : 1;
      path(g, 'rule', `M${x.toFixed(1)} ${(top + 1).toFixed(1)} Q${(x + out * .9 * u).toFixed(1)} ${((top + bot) / 2).toFixed(1)} ${x.toFixed(1)} ${(bot - 1).toFixed(1)}`, 1.5 * u, .85);
      if (!i) hand(g, host, c.ls.reduce((a, b) => (b.y < a.y ? b : a)), x, left, far, u, print);
    });
  }

  // a printer's hand beyond the rule at x, by the line l: as large as there is room for, none where
  // the place is not bare
  function hand(g, host, l, x, left, far, u, print) {
    const list = host === $('trans'), cy = l.y + l.h / 2;
    const t = document.createElementNS(NS, 'text');
    for (const [a, v] of [['y', cy], ['text-anchor', left ? 'end' : 'start'], ['dominant-baseline', 'central'],
      ['x', left ? x - 5 * u : x + 5 * u]]) t.setAttribute(a, v);
    t.textContent = left ? '☞︎' : '☜︎';         // (as type, not the emoji)
    g.append(t);
    const size = list ? 21 : clamp(host.offsetWidth * .042, 14, 27);
    for (const s of [size, size * .86, size * .73]) {
      t.setAttribute('font-size', s.toFixed(1));
      const w = t.getComputedTextLength(), box = { x: left ? x - 5 * u - w : x + 5 * u, y: cy - s * .36, w, h: s * .72 };
      if (box.x >= 6 * u && box.x + w <= far - 6 * u
        && !print.some((q) => q.x < box.x + box.w && q.x + q.w > box.x && q.y < box.y + box.h && q.y + q.h > box.y)
        && (list || bare(host, box))) return;
    }
    t.remove();
  }

  function layer(host, marked) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'marks'); svg.setAttribute('aria-hidden', 'true');
    host.append(svg);
    const u = host === $('trans') ? 1 : clamp(host.offsetWidth / 560, .8, 1.6);
    for (const kind of ['pencil', 'ink']) {
      const here = marked[kind];
      if (!here.length) continue;
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', kind);
      if (kind === 'pencil') g.setAttribute('opacity', '.85');   // (pointed at: a lighter hand)
      svg.append(g);
      for (const { f, lines: ls, rot } of here) {
        const rnd = random(`${f}:${host.closest('#pagebox') ? 'o' : 't'}`);
        if (rot) {                                           // a slanted label: along it, no margin
          const part = document.createElementNS(NS, 'g');
          part.setAttribute('transform', `rotate(${rot.deg} ${rot.cx} ${rot.cy})`);
          g.append(part);
          underline(part, 'line', rot.cx - rot.w / 2, rot.cx + rot.w / 2, rot.cy + rot.h / 2, u, rnd);
        } else for (const l of ls) underline(g, 'line', l.x, l.x + l.w, l.y + l.h - 1.2 * u, u, rnd);
      }
      const beside = here.flatMap((m) => (m.rot ? [] : m.lines));
      if (beside.length) margin(g, host, beside, u);
    }
  }

  // the marks of what is pointed at (S.hover) and picked out (S.sel), made anew
  function draw() {
    for (const s of document.querySelectorAll('.row:not(.turning) > .sheet > svg.marks, #trans > svg.marks')) s.remove();
    if (FACE || !S.book) return;                      // (the server's pictures of the pages: unmarked)
    const picked = S.sel.length ? S.sel : S.pinned ? [S.pinned] : [];
    const hosts = new Map();
    const add = (f, kind) => {
      for (const p of places(f)) {
        if (!hosts.has(p.host)) hosts.set(p.host, { pencil: [], ink: [] });
        hosts.get(p.host)[kind].push({ f, ...p });
      }
    };
    for (const f of picked) add(f, 'ink');
    if (S.hover && !picked.includes(S.hover)) add(S.hover, 'pencil');
    for (const [host, marked] of hosts) layer(host, marked);
    document.dispatchEvent(new Event('marks'));      // (the reading glass draws them anew)
  }

  return { draw };
})();
