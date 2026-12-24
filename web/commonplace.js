// The commonplace book (摘抄本, docs/features-plan.md 6): an octavo of the 1860s, 150 x 205 x 22 mm, half bound (a brown calf back and
// corners, marbled paper on the boards, a scanned sheet: assets/marbled), its edges red, EXCERPTA on the back. Into it go
// the reader's notes and the sentences marked, in the order they were made, each under its subjects written in the margin; at its head
// an index of the subjects after Locke (1706) and one of the books. It only reads: a note is changed or struck out where it was made.
// It is taken up and leafed as the diary is (openbook.js). window.__notesTest stands in for the server's notes in tests.
import { openBook } from './openbook.js?v=1798107616';
import { nameOf } from './diary.js?v=1798107616';

// ------------------------------------------------------------------ the pure part: subjects, lines, pages
export const LINES = 24;                                     // (ruled lines a page takes writing on)
export const MEASURE = 102;                                  // (mm: the writing's width)
export const NOTE_IN = 5;                                    // (the reader's own words set in, behind a rule)
export const UNSORTED = '未分';
const CJK = /[⺀-鿿豈-﫿＀-｠]/;
const NO_HEAD = /^[，。、；：！？”’）】」』》〉…—,.;:!?)\]}]/, NO_TAIL = /[“‘（【「『《〈([{]$/;

// the order of an index: what is written in letters first, A to Z, then the Chinese by their pinyin; the unsorted last
const zhOrder = new Intl.Collator('zh-Hans-u-co-pinyin'), abc = new Intl.Collator('de');
export function order(a, b) {
  if (a === UNSORTED || b === UNSORTED) return (a === UNSORTED) - (b === UNSORTED);
  const x = CJK.test(a[0]), y = CJK.test(b[0]);
  return x !== y ? x - y : (x ? zhOrder : abc).compare(a, b);
}
export const topicCount = (notes) => new Set(notes.flatMap((n) => n.tags || [])).size;
export const tipText = (notes) => `摘抄本 · ${notes.length} 条，${topicCount(notes)} 个题目`;
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
export const dated = (s) => { const [y, m, d] = String(s || '').slice(0, 10).split('-').map(Number); return y ? `${d}. ${ROMAN[m - 1]}. ${y}` : ''; };
// page numbers as an index gives them: runs drawn together
export function ranges(ns) {
  const a = [...new Set(ns)].sort((x, y) => x - y), out = [];
  for (let i = 0, j = 0; i < a.length; i = j) {
    for (j = i + 1; j < a.length && a[j] === a[j - 1] + 1; j++);
    out.push({ page: a[i], text: j - i > 2 ? `${a[i]}–${a[j - 1]}` : String(a[i]) });
    if (j - i === 2) out.push({ page: a[i + 1], text: String(a[i + 1]) });
  }
  return out;
}
// text into lines no wider than `max`: words kept whole, Chinese broken anywhere but before a stop or after an opening mark.
// width(text) in mm
export function wrap(text, max, width) {
  const out = [];
  for (const para of String(text || '').split(/\n+/)) {
    const toks = para.match(/\s+|[⺀-鿿豈-﫿　-〿＀-￯“”‘’…—]|[^\s⺀-鿿豈-﫿　-〿＀-￯“”‘’…—]+/g) || [];
    let line = '';
    for (const t of toks) {
      if (/^\s+$/.test(t)) { if (line) line += ' '; continue; }
      if (!line || width((line + t).trimEnd()) <= max) line += t;
      else if (NO_HEAD.test(t) && !/\s$/.test(line) && line.length > 1) {                        // (the stop takes the last sign down with it)
        const last = line.slice(-1);
        if (CJK.test(last)) { out.push(line.slice(0, -1)); line = last + t; } else line += t;
      } else if (NO_TAIL.test(line) && line.length > 1) { out.push(line.slice(0, -1).trimEnd()); line = line.slice(-1) + t; }
      else { out.push(line.trimEnd()); line = t; }
      // (a word longer than the line: cut)
      while (line.length > 1 && width(line.trimEnd()) > max) {
        let k = line.length - 1;
        while (k > 1 && width(line.slice(0, k)) > max) k--;
        out.push(line.slice(0, k)); line = line.slice(k);
      }
    }
    if (line.trim()) out.push(line.trimEnd());
  }
  return out;
}
// one entry's lines: the original, the translation, the reader's words, and where it is from
export function entryLines(n, meta, width) {
  const all = n.anchors || [];
  const src = all.map((a) => a.en || '').filter(Boolean), en = src.join(CJK.test(src[0] || '') ? '' : ' '), zh = all.map((a) => a.zh || '').join('');
  const lines = [];
  const put = (kind, text, max = MEASURE) => { for (const t of wrap(text, max, (s) => width(s, kind))) lines.push({ kind, t }); };
  const own = CJK.test(en);
  put(own ? 'own' : 'en', en);
  if (zh && zh !== en) put('zh', zh);
  put('note', String(n.text || '').trim(), MEASURE - NOTE_IN);
  lines.push({ kind: 'foot', t: `《${meta.name}》第 ${meta.page} 页 · ${dated(n.created || n.updated)}` });
  return lines;
}
// The whole book laid out. notes as the server gives them; meta(note) -> { name, page } (the book's short name, the page as printed);
// width(text, kind) in mm. -> { pages: [...], front (index pages, an even number), home (the opening it comes to), starts }
export function layout(notes, meta, width) {
  const sorted = [...notes].sort((a, b) => String(a.created || a.updated || '').localeCompare(String(b.created || b.updated || '')));
  if (!sorted.length) return { pages: [{ kind: 'empty' }, { kind: 'blank' }], front: 0, home: 0, starts: [] };
  const body = [], starts = [];
  let page = null, row = 0;
  const leaf = () => { page = { kind: 'body', no: body.length + 1, rows: [], topics: [], spans: [] }; body.push(page); row = 0; };
  leaf();
  sorted.forEach((n, i) => {
    const m = meta(n), lines = entryLines(n, m, width);
    if (row) row++;                                       // (a line left free between two)
    if (LINES - row < Math.min(3, lines.length)) leaf();
    starts.push(page.no);
    // (the subjects beside it in the margin, one under the other: as many as it has lines)
    const tags = [];
    for (const t of n.tags || []) tags.push(...wrap(t, 23, (s) => width(s, 'topic')));
    for (let k = 0; k < lines.length;) {
      let take = Math.min(LINES - row, lines.length - k);
      if (lines.length - k - take === 1 && take > 1) take--;          // (where it is from not left alone overleaf)
      const k0 = row;
      for (let j = 0; j < take; j++) page.rows.push({ k: row++, ...lines[k + j], n: i });
      page.spans.push({ k0, k1: row - 1, n: i, book: n.book, page: n.page, sid: n.anchors?.[0]?.sid || null, name: m.name, shown: m.page });
      if (!k) tags.slice(0, take).forEach((t, j) => page.topics.push({ k: k0 + j, t }));
      k += take;
      if (k < lines.length) leaf();
    }
  });
  // the index: the subjects and the pages they are on, then the books
  const front = [];
  let sheet = null;
  const head = (title) => { sheet = { kind: 'index', title, rows: [] }; front.push(sheet); row = 2; };
  const entry = (title, name, more, nums, nameW) => {
    // (the numbers after the name's column, run on to a further line when they are many)
    const lines = [[]];
    let x = nameW;
    for (const r of nums) {
      const w = width(r.text + ', ', 'num');
      if (x + w > MEASURE && x > nameW) { lines.push([]); x = nameW; }
      lines[lines.length - 1].push({ ...r, x, w }); x += w;
    }
    if (row + lines.length > LINES) head(title);
    lines.forEach((l, i) => sheet.rows.push({ k: row++, name: i ? '' : name, more: i ? '' : more, nums: l, first: nums[0].page }));
  };
  const clip = (s, max, kind) => { let t = s; while (t.length > 1 && width(t === s ? t : `${t}…`, kind) > max) t = t.slice(0, -1); return t === s ? s : `${t.trimEnd()}…`; };
  const pagesOf = (list) => ranges(list.flatMap((i) => body.filter((b) => b.spans.some((s) => s.n === i)).map((b) => b.no)));
  const subjects = new Map(), books = new Map();
  sorted.forEach((n, i) => {
    for (const t of n.tags?.length ? n.tags : [UNSORTED]) (subjects.get(t) || subjects.set(t, []).get(t)).push(i);
    (books.get(n.book) || books.set(n.book, { name: meta(n).name, list: [] }).get(n.book)).list.push(i);
  });
  head('题目');
  for (const [t, list] of [...subjects].sort(([a], [b]) => order(a, b))) entry('题目', clip(t, 42, 'name'), '', pagesOf(list), 46);
  head('书目');
  for (const b of [...books.values()].sort((a, b) => order(a.name, b.name))) entry('书目', clip(`《${b.name}》`, 46, 'name'), `${b.list.length} 条`, pagesOf(b.list), 64);
  if (front.length % 2) front.push({ kind: 'blank' });
  const pages = [...front, ...body];
  if (pages.length % 2) pages.push({ kind: 'blank' });
  return { pages, front: front.length, home: Math.floor((front.length + starts[starts.length - 1] - 1) / 2), starts };
}
// the opening a page of the body lies in
export const spreadOf = (book, no) => Math.floor((book.front + no - 1) / 2);

// ------------------------------------------------------------------ the pages
const W = 150, H = 205, T = 22, BOARD = 2.6, HX = -W / 2, BULGE = 5;
const PW = 145, PH = 198, PX = 10;                            // (a page, mm; canvas px a mm)
const dip = (s) => 3.4 * Math.exp(-s / 7);                // (the pages going down into the gutter)
const MARGIN = 30, TOP = 22, STEP = 7;                        // (the red line from the outer edge; the first line's foot; the ruling)
const PRINT = '"KingHwa_OldSong", "Songti SC", serif', LATIN = 'Baskerville, "Libre Baskerville", "Songti SC", Georgia, serif';
const HAND = '"Xingkai SC", "HanziPen SC", "Kaiti SC", "STKaiti", "Bradley Hand", "Snell Roundhand", cursive';   // (the diary's)
const KAI = '"Kaiti SC", "STKaiti", "KaiTi", "Songti SC", serif';
const INK = '#140c06', PRINTED = '#170d05';
// (each kind of writing: its font at PX, and its ink)
const KINDS = {
  en: [`italic 600 ${4.7 * PX}px ${LATIN}`, INK], own: [`${4.6 * PX}px ${HAND}`, INK], zh: [`600 ${4.1 * PX}px ${KAI}`, '#1d1006'],
  note: [`${4.5 * PX}px ${HAND}`, '#06102a'], foot: [`600 ${3.4 * PX}px ${KAI}`, '#1f1206'], topic: [`${4 * PX}px ${HAND}`, '#3e0602'],
  name: [`${4.6 * PX}px ${HAND}`, INK], num: [`600 ${4.2 * PX}px ${LATIN}`, INK], more: [`600 ${3.4 * PX}px ${KAI}`, '#1f1206'],
};
const EMPTY = '读书时选中一句，按 N 写下来，就抄在这里。';
const left = (side) => (side === 0 ? MARGIN + 4 : 9);        // (the writing's left edge on the left page, on the right)
const foot = (k) => TOP + k * STEP;

export function paintPage(x, pg, side) {
  const w = x.canvas.width, h = x.canvas.height;
  x.setTransform(1, 0, 0, 1, 0, 0);
  const g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#f4e5bd'); g.addColorStop(.6, '#efdcae'); g.addColorStop(1, '#e5cd97');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  const line = (x0, y0, x1, y1, width, color) => { x.strokeStyle = color; x.lineWidth = width * PX; x.beginPath(); x.moveTo(x0 * PX, y0 * PX); x.lineTo(x1 * PX, y1 * PX); x.stroke(); };
  for (let k = 0; k < LINES; k++) line(0, foot(k) + 1.6, PW, foot(k) + 1.6, .2, 'rgba(62,98,150,.34)');
  const red = side === 0 ? MARGIN : PW - MARGIN;
  line(red, 0, red, PH, .3, 'rgba(146,38,26,.6)');
  // (darker toward the spine: the left page's right side, the right page's left)
  const s = x.createLinearGradient(side === 0 ? w : 0, 0, side === 0 ? w - 20 * PX : 20 * PX, 0);
  s.addColorStop(0, 'rgba(70,45,18,.42)'); s.addColorStop(.25, 'rgba(80,54,24,.16)'); s.addColorStop(1, 'rgba(80,54,24,0)');
  x.fillStyle = s; x.fillRect(0, 0, w, h);
  // (the head of a page lies toward the window and the lamp: toned there, or the first lines were bleached)
  const hd = x.createLinearGradient(0, 0, 0, h * .5);
  hd.addColorStop(0, 'rgba(96,66,26,.17)'); hd.addColorStop(1, 'rgba(96,66,26,0)');
  x.fillStyle = hd; x.fillRect(0, 0, w, h * .5);
  x.textBaseline = 'alphabetic';
  // (the hand's strokes are fine ones: gone over with a pen's width, or the lamp washed them out)
  const put = (kind, t, u, v, align = 'left') => { x.font = KINDS[kind][0]; x.fillStyle = x.strokeStyle = KINDS[kind][1]; x.textAlign = align; x.fillText(t, u * PX, v * PX); if (kind !== 'en' && kind !== 'num') { x.lineWidth = .17 * PX; x.strokeText(t, u * PX, v * PX); } };
  const u0 = left(side), u1 = u0 + MEASURE;
  if (pg.kind === 'empty') {
    // (pencil: grey, not the ink's brown)
    x.font = `600 ${4.4 * PX}px ${KAI}`; x.fillStyle = x.strokeStyle = '#2b2a2e'; x.textAlign = 'left'; x.lineWidth = .14 * PX;
    x.fillText(EMPTY, u0 * PX, foot(0) * PX, MEASURE * PX); x.strokeText(EMPTY, u0 * PX, foot(0) * PX, MEASURE * PX);
  } else if (pg.kind === 'index') {
    x.font = `600 ${5.4 * PX}px ${PRINT}`; x.fillStyle = PRINTED; x.textAlign = 'center';
    x.fillText(pg.title === '题目' ? '题目索引 · Index' : '书目 · Libri', (u0 + MEASURE / 2) * PX, 13 * PX);
    for (const r of pg.rows) {
      const v = foot(r.k);
      if (r.name) {
        put('name', r.name, u0, v);
        if (r.more) put('more', r.more, u0 + 61, v, 'right');
      }
      r.nums.forEach((n, i) => put('num', n.text + (i < r.nums.length - 1 ? ',' : ''), u0 + n.x, v));
    }
  } else if (pg.kind === 'body') {
    x.font = `600 ${4 * PX}px ${LATIN}`; x.fillStyle = PRINTED; x.textAlign = side === 0 ? 'left' : 'right';
    x.fillText(String(pg.no), (side === 0 ? 7 : PW - 7) * PX, 11 * PX);
    for (const t of pg.topics) put('topic', t.t, side === 0 ? 4 : PW - MARGIN + 3, foot(t.k));
    for (const r of pg.rows) {
      const v = foot(r.k);
      if (r.kind === 'foot') put('foot', r.t, u1, v, 'right');
      else if (r.kind === 'note') { line(u0 + 1.6, v - 5.2, u0 + 1.6, v + 1.8, .35, 'rgba(13,24,51,.6)'); put('note', r.t, u0 + NOTE_IN, v); }
      else put(r.kind, r.t, u0, v);
    }
  }
}
// what is at a point of a page (u from its left edge, v from its head)
export function hitPage(pg, side, u, v) {
  const u0 = left(side), k = Math.round((v - TOP + 2) / STEP);
  if (pg?.kind === 'body') { const s = pg.spans.find((s) => k >= s.k0 && k <= s.k1); return s && u >= u0 - 2 && u <= u0 + MEASURE + 2 ? { entry: s } : null; }
  if (pg?.kind === 'index') {
    const r = pg.rows.find((r) => r.k === k);
    if (!r || u < u0 - 2 || u > u0 + MEASURE + 2) return null;
    const n = r.nums.find((n) => u >= u0 + n.x - 1 && u < u0 + n.x + n.w);
    return { to: n ? n.page : r.first };
  }
  return null;
}

// ------------------------------------------------------------------ the thing
// kit: as openbook.js says
export function makeCommonplace(kit) {
  const { THREE, mat, T: tex, canvas, gold, grain, once, pbrCanvas, host } = kit;
  const CALF = [88, 50, 29];
  const leatherSheet = () => once('cpLeather', () => {
    let c = pbrCanvas('leather', { w: 768, h: 768, tone: CALF, contrast: 1.4 });
    if (!c) { const [cc, x] = canvas(256, 256, 1); x.fillStyle = `rgb(${CALF})`; x.fillRect(0, 0, 256, 256); grain(x, 256, 256, 30); c = cc; }
    return c;
  });
  const LEATHER = { gloss: .7, rough: .46, f0: .035, k: .55, lo: .34, solid: true };

  // ---- what is bound in marbled paper: painted over plain brown till the scan has come, then once more
  let data = [], laid = null, marbled = false, painting = [];
  const scan = (() => {
    let img = null;
    return () => {
      if (img) return img;
      img = new Image();
      img.onload = () => { marbled = true; for (const f of painting) f(); host.wake?.(); };
      img.src = 'assets/marbled/board.jpg';
      return img;
    };
  })();
  const art = (w, h, paint) => {
    const [c, x] = canvas(w, h, 1), t = tex(c);
    t.anisotropy = 8;
    const again = () => { x.setTransform(1, 0, 0, 1, 0, 0); paint(x, w, h); t.needsUpdate = true; if (marbled) host.upload?.(t); };
    painting.push(again);
    paint(x, w, h);
    return t;
  };
  const paperOf = (x, w, h) => {
    if (marbled) {
      x.drawImage(scan(), 0, 0, w, h);
      // (a board long handled: its varnish gone brown; without this the lamp bleached it to a pale pink)
      x.save(); x.globalCompositeOperation = 'multiply'; x.fillStyle = 'rgb(142,129,120)'; x.fillRect(0, 0, w, h);
      x.globalCompositeOperation = 'saturation'; x.globalAlpha = .38; x.fillStyle = '#777'; x.fillRect(0, 0, w, h); x.restore();
    }
    else { x.fillStyle = 'rgb(104,74,50)'; x.fillRect(0, 0, w, h); }
  };
  // the front board's face: marbled paper, the calf of the back come over it, the two corners
  const K = 6;
  const coverArt = () => art(W * K, H * K, (x, w, h) => {
    paperOf(x, w, h);
    const corner = 32 * K, back = 27 * K;
    const calf = (path) => {
      x.save(); x.beginPath(); path(); x.clip();
      x.drawImage(leatherSheet(), 0, 0, 768 * W / H, 768, 0, 0, w, h);
      x.restore();
      x.beginPath(); path(); x.strokeStyle = 'rgba(20,9,4,.55)'; x.lineWidth = .7 * K; x.stroke();
    };
    calf(() => { x.rect(-K, -K, back + K, h + 2 * K); });
    calf(() => { x.moveTo(w - corner, -K); x.lineTo(w + K, -K); x.lineTo(w + K, corner); x.closePath(); });
    calf(() => { x.moveTo(w - corner, h + K); x.lineTo(w + K, h + K); x.lineTo(w + K, h - corner); x.closePath(); });
    // (the joint: the board bending from the back)
    const g = x.createLinearGradient(0, 0, 9 * K, 0);
    g.addColorStop(.3, 'rgba(0,0,0,0)'); g.addColorStop(.65, 'rgba(0,0,0,.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 9 * K, h);
  });
  // the back: calf, two fine gilt lines, the word. (along: from the head, at the left, to the foot; up: from the back board to the front)
  const ARC = 2 * (Math.PI / 4) * (BULGE + T / 2);
  const backArt = () => art(H * K, Math.round(ARC * K), (x, w, h) => {
    x.drawImage(leatherSheet(), 0, 0, 768, 768 * ARC / H, 0, 0, w, h);
    // (painted, more than mirrored: the back never faces the window, and what it would mirror is dark)
    const leaf = (y0, y1) => { const g = x.createLinearGradient(0, y0, 0, y1); for (const [t, c] of [[0, '#cda552'], [.3, '#ffe9ab'], [.55, '#dcb865'], [.8, '#ffebb4'], [1, '#caa04c']]) g.addColorStop(t, c); return g; }, G = leaf(0, h);
    for (const at of [.13, .87]) { x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(w * at - .4 * K + 2, 0, .8 * K, h); x.fillStyle = G; x.fillRect(w * at - .4 * K, 0, .8 * K, h); }
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `600 ${8.4 * K}px Baskerville, "Libre Baskerville", Georgia, serif`;
    if ('letterSpacing' in x) x.letterSpacing = `${2.2 * K}px`;
    x.fillStyle = 'rgba(0,0,0,.65)'; x.fillText('EXCERPTA', w / 2 + 2, h / 2 + 3);
    x.fillStyle = leaf(h / 2 - 4 * K, h / 2 + 4 * K); x.fillText('EXCERPTA', w / 2, h / 2);
  });

  function build({ mesh, body, front, board, spine, edges, sheet, CUT }) {
    scan();
    const leather = once('cpLeatherM', () => { const m = mat(tex(leatherSheet(), { repeat: true }), LEATHER); m.uniforms.most.value = .84; return m; });
    const red = once('cpEdge', () => {
      // (the edges of the leaves, brushed red: the leaves' lines through it, the colour taken unevenly)
      const [c, x] = canvas(1024, 128, 1);
      x.fillStyle = '#9a2a1b'; x.fillRect(0, 0, 1024, 128);
      for (let y = 2; y < 128; y += 4) { x.fillStyle = 'rgba(40,8,4,.42)'; x.fillRect(0, y, 1024, 1); x.fillStyle = 'rgba(236,190,150,.2)'; x.fillRect(0, y + 1, 1024, 1); }
      grain(x, 1024, 128, 18);
      const m = mat(tex(c, { repeat: true }), { gloss: .3, rough: .5, k: .45, lo: .6, solid: true });
      m.uniforms.most.value = 1;
      return m;
    });
    // (the back is turned from the window: held up a little, or its gilding was not to be seen)
    const lettered = mat(backArt(), { ...LEATHER, gild: .2, k: .6, lo: .66, side: THREE.DoubleSide });
    const lining = mat(art(PW * 4, PH * 4, paperOf), { gloss: .35, rough: .55, k: .45, lo: .45, solid: true, side: THREE.DoubleSide });
    const along = (up, t) => [1 - t, 1 - up];                // (a canvas's head is v 0 here)
    board(body, 0, leather); spine(body, true, lettered, 0, 0, along, leather);
    board(front, T - BOARD, leather, -HX, -CUT); spine(front, false, lettered, -HX, -CUT, along, leather);
    edges(body, () => BOARD, (s) => CUT - dip(s), red);
    edges(front, (s) => CUT + dip(s), () => T - BOARD, red, -HX, -CUT);
    const cover = mat(coverArt(), { ...LEATHER, gloss: .3, rough: .55, k: .4, lo: .3 });
    cover.uniforms.most.value = .74;
    sheet(front, T + .04 - CUT, cover, -HX);
    // (the pastedowns: what shows of the boards round the leaves once it lies open)
    mesh(body, new THREE.PlaneGeometry(W - 2.4, H - 2.4).translate(.4, 0, BOARD + .05), lining);
    mesh(front, new THREE.PlaneGeometry(W - 2.4, H - 2.4).translate(.4 - HX, 0, T - BOARD - .05 - CUT), lining);
  }

  // ---- what is written
  const meta = (n) => {
    const sid = n.anchors?.[0]?.sid;
    return { name: nameOf(n.book), page: typeof printedNo === 'function' ? printedNo(n.page, sid, n.book) : n.page };
  };
  let ruler = null;
  const widths = new Map();
  function width(t, kind) {
    const key = kind + '\n' + t;
    let w = widths.get(key);
    if (w === undefined) {
      if (!ruler) ruler = canvas(8, 8, 1)[1];
      ruler.font = KINDS[kind][0];
      w = ruler.measureText(t).width / PX;
      if (widths.size > 40000) widths.clear();
      widths.set(key, w);
    }
    return w;
  }
  let ms = 0, paintMs = 0;                                  // (how long the last laying out and the longest page took: for tests)
  const book = () => {
    if (!laid) { const t0 = performance.now(); laid = layout(data, meta, width); ms = performance.now() - t0; }
    return laid;
  };
  // the measuring is the long of it (a face first asked for, some tens of milliseconds): done a few notes a frame, before
  // the laying out, which then finds it all known
  function* warm() {
    if (laid) return;
    let t0 = performance.now();
    for (const n of data) {
      entryLines(n, meta(n), width);
      for (const t of n.tags || []) wrap(t, 23, (s) => width(s, 'topic'));
      if (performance.now() - t0 > 5) { yield; t0 = performance.now(); }
    }
  }
  const last = () => book().pages.length / 2 - 1;
  const read = () => (typeof zhOut === 'function' ? data.map((n) => ({ ...n, anchors: (n.anchors || []).map((a) => ({ ...a, zh: zhOut(a.zh || '') })) })) : data);
  let raw = '';
  async function load() {
    let d = window.__notesTest;
    if (!d) {
      try { const r = await fetch('api/notes', { cache: 'no-store' }); if (r.ok) d = await r.json(); } catch { /* the server away: what was had */ }
    }
    if (!Array.isArray(d)) return null;
    // (the script the reader shows the translation in counts too)
    const next = JSON.stringify(d) + (typeof zhOut === 'function' ? zhOut('书') : ''), changed = next !== raw;
    if (changed) { raw = next; data = d; data = read(); laid = null; }
    return { changed };
  }

  const at = (s) => Math.max(0, Math.min(last(), s));
  const api = openBook(kit, {
    name: 'commonplace', W, H, T, BOARD, R: 2, PW, PH, PX, bulge: BULGE, out: BULGE - .4, lieY: -112, dip,
    openS: 1.5, turnS: .65, liftS: .5, high: 135, reach: 55, lift: 11, stepTurn: true,
    build, load, warm,
    // (opened where the latest entry was written)
    home: () => book().home,
    paint(pg, side, s) { const b = book(), t0 = performance.now(); paintPage(pg.x, b.pages[at(s) * 2 + side], side); paintMs = Math.max(paintMs, performance.now() - t0); },
    next: (s, dir) => (s + dir >= 0 && s + dir <= last() ? s + dir : null),
    tip: () => `${tipText(data)}（点一下翻开 · 按住拖动可挪动）`,
    state: () => ({ data, raw }),
    adopt: (d) => { data = d.data; raw = d.raw; laid = null; },
    probe: (s) => ({ spread: laid ? at(s ?? laid.home) : null, spreads: laid ? last() + 1 : null, front: laid?.front, notes: data.length, marbled, layoutMs: +ms.toFixed(1), paintMs: +paintMs.toFixed(1) }),
    what(x, y) {
      const side = x < 0 ? 0 : 1, u = x < 0 ? x + PW : x, v = PH / 2 - y;
      if (side === 0 ? u < MARGIN : u > PW - MARGIN) return { over: true, turn: side ? 1 : -1, tip: side ? '后一页（→）' : '前一页（←）' };
      const b = book(), s = at(api.shown()), hit = hitPage(b.pages[s * 2 + side], side, u, v);
      if (hit?.entry) return { over: true, entry: hit.entry, tip: `打开《${hit.entry.name}》第 ${hit.entry.shown} 页` };
      if (hit?.to) return { over: true, to: spreadOf(b, hit.to), tip: `翻到第 ${hit.to} 页` };
      return {};
    },
    act(w, it) {
      if (w.entry) { const { book: id, page, sid } = w.entry; it.close(() => host.openAt(id, page, sid ? `${page}:${sid}` : null)); }
      else if (w.to !== undefined && w.to !== api.shown()) it.turnTo(w.to, w.to > api.shown() ? 1 : -1);
    },
    keys(e, it) {
      if (e.key === 'Home' && api.shown() > 0) it.turnTo(0, -1);
    },
  });
  // (a note made, changed or struck out while the study stands)
  const changed = () => { if (host.browsing()) api.load(); };      // (else read as the study is next gone into)
  document.addEventListener('noteschange', changed);
  const dispose = api.dispose;
  api.dispose = () => { document.removeEventListener('noteschange', changed); painting = []; dispose(); };
  return api;
}
