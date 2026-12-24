// The reading diary (阅读日记, docs/features-plan.md 2): a pocket diary of about 1890 on the writing table (a Letts, a Viennese
// Taschenkalender), 96 x 150 x 15 mm, dark green morocco, its three edges gilt, a strap with a brass clasp. Shut, it lies left of the
// open book; clicked, it is taken up, laid before one over the book, unclasped and opened at this week: the week on the left page, the
// month and three lines of summing up on the right. Its pages are turned (a leaf that bends), a day's book opens where it was left.
// What it says comes from the server (diary.py, GET api/diary); window.__diaryTest stands in for it in tests.
import { openBook, part } from './openbook.js?v=1798115315';

// ------------------------------------------------------------------ the pure part: dates, lines, lengths
export const LEAST = 30;                     // seconds: less than this in a day was not reading
const pad = (n) => String(n).padStart(2, '0');
const utc = (d) => { const [y, m, a] = d.split('-').map(Number); return Date.UTC(y, m - 1, a); };
const iso = (t) => { const x = new Date(t); return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`; };
export const addDays = (d, n) => iso(utc(d) + n * 864e5);
export const weekday = (d) => (new Date(utc(d)).getUTCDay() + 6) % 7;          // (Monday 0)
export const weekStart = (d) => addDays(d, -weekday(d));
// today as the server counts it (a night's reading till four is the evening before's)
export const today = (now = new Date()) => { const t = new Date(now.getTime() - 4 * 36e5); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
// the ISO week's number
export const weekNo = (monday) => { const th = addDays(monday, 3), jan = th.slice(0, 4) + '-01-01'; return 1 + Math.floor((utc(th) - utc(jan)) / 864e5 / 7); };

export function duration(s) {
  const m = Math.max(1, Math.round(s / 60)), h = Math.floor(m / 60);
  return !h ? `${m} 分` : m % 60 ? `${h} 小时 ${m % 60} 分` : `${h} 小时`;
}
export const pageRange = (from, to) => (from == null ? '' : from === to ? `第 ${from} 页` : `第 ${from}—${to} 页`);
export const dayTotal = (books) => Object.values(books || {}).reduce((a, e) => a + (e.s || 0), 0);
export const read = (days, d) => dayTotal(days[d]) >= LEAST;
// a day's books in the order they were taken up
export const dayBooks = (books) => Object.entries(books || {}).filter(([, e]) => e.s >= LEAST)
  .sort(([a, x], [b, y]) => (x.from || '').localeCompare(y.from || '') || a.localeCompare(b));
const COUNT = ['零', '一', '两', '三', '四', '五', '六', '七', '八', '九', '十'];
// a day's lines: one a book, at most `most`, the last then saying how many more there are. `say(id, entry)`: { name, range, page }
export function dayLines(books, say, most = 3) {
  const all = dayBooks(books), shown = all.length > most ? all.slice(0, most - 1) : all;
  const out = shown.map(([id, e]) => ({ id, ...say(id, e), time: duration(e.s) }));
  if (all.length > shown.length) { const n = all.length - shown.length; out.push({ more: `另有${COUNT[n] || n}本` }); }
  return out;
}
export const weekRows = (days, monday, say, most = 3) => Array.from({ length: 7 }, (_, i) => { const date = addDays(monday, i); return { date, day: +date.slice(8), month: +date.slice(5, 7), lines: dayLines(days[date], say, most) }; });
// the month ('2026-12'): its days, each with its seconds and its line's length, a part of the longest day's
export function monthDays(days, ym) {
  const first = `${ym}-01`, out = [];
  for (let d = first; d.startsWith(ym); d = addDays(d, 1)) out.push({ date: d, day: +d.slice(8), s: read(days, d) ? dayTotal(days[d]) : 0 });
  const max = Math.max(0, ...out.map((x) => x.s));
  for (const x of out) x.frac = max ? x.s / max : 0;
  return { lead: weekday(first), days: out };
}
export function sumOf(days, dates) {
  let n = 0, s = 0;
  for (const d of dates) if (read(days, d)) { n++; s += dayTotal(days[d]); }
  return { n, s };
}
// how many days running, up to `day`; a day not yet read does not break the run that ended the day before
export function streak(days, day) {
  let d = read(days, day) ? day : addDays(day, -1), n = 0;
  while (read(days, d)) { n++; d = addDays(d, -1); }
  return n;
}
// the month a week's page shows: this month for this week, else the month its Thursday is in
export const monthOf = (monday, now) => (monday === weekStart(now) ? now : addDays(monday, 3)).slice(0, 7);
export function summary(days, monday, now) {
  const this_ = monday === weekStart(now), ym = monthOf(monday, now);
  const w = sumOf(days, Array.from({ length: 7 }, (_, i) => addDays(monday, i)));
  const m = sumOf(days, monthDays(days, ym).days.map((x) => x.date));
  const k = streak(days, this_ ? now : addDays(monday, 6));
  const tail = (x) => (x.n ? `，共 ${duration(x.s)}` : '');
  return [`${this_ ? '本周' : '这一周'} ${w.n} 天${tail(w)}`, `${ym === now.slice(0, 7) ? '本月' : `${+ym.slice(5)} 月`} ${m.n} 天${tail(m)}`,
    k ? `${this_ ? '' : '到周日'}连着读了 ${k} 天` : this_ ? '还没有连着读' : '周日没有读'];
}
export const tipText = (days, now) => `阅读日记 · ${read(days, now) ? `今天读了 ${duration(dayTotal(days[now])).replace(/分$/, '分钟')}` : '今天还没读'}`;
export const earliest = (days) => Object.keys(days).filter((d) => read(days, d)).sort()[0] || null;
export const canTurn = (days, monday, now, dir) => (dir > 0 ? monday < weekStart(now) : !!earliest(days) && monday > weekStart(earliest(days)));
export function roman(n) {
  return [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
    .reduce((o, [v, r]) => { while (n >= v) { o += r; n -= v; } return o; }, '');
}

// ------------------------------------------------------------------ the thing
const W = 96, H = 150, T = 15, BOARD = 2.2, HX = -W / 2;       // (shut: its middle at 0, 0; the spine at x = HX)
const PW = 93, PH = 145, CUT = T / 2, R_ = 6;                  // (a page; the height the leaves part at; the corners)
const PX = 14;                                                // (canvas px a mm of a page)
const OPEN_S = 1.4, TURN_S = .6, LIFT_S = .5, HIGH = 125;
const DE = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'], ZH = '一二三四五六日';
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MONTH_ZH = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
const PRINT = '"KingHwa_OldSong", "Songti SC", serif', LATIN = 'Baskerville, "Libre Baskerville", "Songti SC", Georgia, serif';
const HAND = '"Xingkai SC", "HanziPen SC", "Kaiti SC", "STKaiti", "Bradley Hand", "Snell Roundhand", cursive';   // (the note sheets', notepaper.js)
const INK = '#140c06', PRINTED = '#170d05', RULE = 'rgba(70,52,32,.7)';
const dip = (s) => 2.2 * Math.exp(-s / 4.5);                   // (the pages going down into the gutter)

// the book's short name: the Chinese one (app.js titleBoth), without what stands after it
export function nameOf(id) {
  const b = typeof S !== 'undefined' ? S.books?.find((x) => x.id === id) : null;
  const t = (b?.title || '').replace(/\s*\((PDF|EPUB)\)$/i, '');
  const zh = (typeof titleBoth === 'function' && b ? titleBoth(b.title, b.source || id).zh.replace(/ · (PDF|EPUB)$/, '') : '')
    || window.BookNames?.read(t, id)?.name || t || id.replace(/-[0-9a-f]{6}(-print)?$/, '');
  return zh.split(/[：:（(]/)[0].trim() || zh;
}
// what a day's line says of a book: its name, its pages as printed (a book read as printed shows two to one of the reader's), the last
function say(id, e) {
  const b = typeof S !== 'undefined' ? S.books?.find((x) => x.id === id) : null, ps = e.p || [];
  const two = b?.native && !b.deck, lo = ps.length ? Math.min(...ps) : null, hi = ps.length ? Math.max(...ps) : null;
  const from = lo == null ? null : two ? Math.max(1, 2 * lo - 2) : lo, to = hi == null ? null : two ? Math.min(2 * hi - 1, b.real || 2 * hi - 1) : hi;
  return { name: nameOf(id), range: pageRange(from, to), page: hi };
}

// ---------------- the pages, painted
function paper(x, w, h, left) {
  const g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#f5e9cc'); g.addColorStop(.6, '#f0e1bf'); g.addColorStop(1, '#e8d5ab');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.fillStyle = 'rgba(130,104,64,.05)';
  for (let y = 3; y < PH; y += 1.6) x.fillRect(0, y * PX, w, PX * .18);
  // (darker toward the spine: the left page's right side, the right page's left)
  const s = x.createLinearGradient(left ? w : 0, 0, left ? w - 16 * PX : 16 * PX, 0);
  s.addColorStop(0, 'rgba(70,45,18,.42)'); s.addColorStop(.25, 'rgba(80,54,24,.16)'); s.addColorStop(1, 'rgba(80,54,24,0)');
  x.fillStyle = s; x.fillRect(0, 0, w, h);
}
const font = (x, mm, face, weight = face === HAND ? '' : '600') => { x.font = `${weight} ${(mm * PX).toFixed(1)}px ${face}`; };
const text = (x, t, mmX, mmY, align = 'left') => { x.textAlign = align; x.fillText(t, mmX * PX, mmY * PX); };
const line = (x, x0, y0, x1, y1, width = .16, color = RULE) => { x.strokeStyle = color; x.lineWidth = width * PX; x.beginPath(); x.moveTo(x0 * PX, y0 * PX); x.lineTo(x1 * PX, y1 * PX); x.stroke(); };

export function paintWeek(x, days, monday, now, sayer = say) {
  const w = x.canvas.width, h = x.canvas.height, hits = [];
  x.setTransform(1, 0, 0, 1, 0, 0); paper(x, w, h, true);
  x.textBaseline = 'alphabetic';
  x.fillStyle = PRINTED; font(x, 3.3, PRINT);
  text(x, `${monday.slice(0, 4)} 年 · 第 ${weekNo(monday)} 周 · Woche ${weekNo(monday)}`, 46, 8.4, 'center');
  const top = 11.5, rh = (PH - top - 3.5) / 7;
  weekRows(days, monday, sayer).forEach((row, i) => {
    const y = top + i * rh;
    line(x, 5, y, 87, y, i ? .14 : .3);
    x.fillStyle = PRINTED; font(x, 2.9, LATIN);
    text(x, `周${ZH[i]}  ${DE[i]}`, 5.5, y + 4.1);
    font(x, 4.4, LATIN); text(x, `${row.month} 月 ${row.day} 日`, 86.5, y + 4.6, 'right');
    if (row.date === now) line(x, 5.5, y + 5.1, 24, y + 5.1, .22, 'rgba(139,48,34,.7)');
    x.fillStyle = INK;
    row.lines.forEach((l, j) => {
      const by = y + 8.7 + j * 4.25;
      font(x, 3.9, HAND);
      if (l.more) { text(x, l.more, 7, by); return; }
      const rest = [l.range, l.time].filter(Boolean).join('  ');
      // (the day it was read to its end: a small paper seal at the line's end, seal.js)
      const done = typeof window !== 'undefined' && window.Sealed?.get(l.id)?.at.slice(0, 10) === row.date && window.Sealed.image('mark'), end = done ? 81.6 : 86.5;
      if (done) x.drawImage(done, 82.4 * PX, (by - 3.4) * PX, 4.3 * PX, 4.3 * PX);
      text(x, rest, end, by, 'right');
      const room = (end - 7 - 2.5) * PX - x.measureText(rest).width;
      let name = `《${l.name}》`;
      if (x.measureText(name).width > room) {
        let n = l.name;
        while (n.length > 1 && x.measureText(`《${n}…》`).width > room) n = n.slice(0, -1).trimEnd();
        name = `《${n}…》`;
      }
      text(x, name, 7, by);
      hits.push({ x0: 6, x1: 87.5, y0: by - 3.5, y1: by + .8, id: l.id, page: l.page, name: l.name });
    });
  });
  line(x, 5, top + 7 * rh, 87, top + 7 * rh, .3);
  return hits;
}

export function paintMonth(x, days, monday, now) {
  const w = x.canvas.width, h = x.canvas.height, ym = monthOf(monday, now), m = +ym.slice(5), mo = monthDays(days, ym);
  x.setTransform(1, 0, 0, 1, 0, 0); paper(x, w, h, false);
  x.textBaseline = 'alphabetic';
  x.fillStyle = PRINTED; font(x, 4.6, LATIN);
  text(x, `${MONTH_ZH[m - 1]}月 · ${MONTHS[m - 1]} ${ym.slice(0, 4)}`, 48, 9.6, 'center');
  const x0 = 7, cw = 82 / 7, y0 = 18.5, ch = 11;
  font(x, 2.7, PRINT);
  for (let i = 0; i < 7; i++) text(x, ZH[i], x0 + cw * (i + .5), 16.2, 'center');
  const rows = Math.ceil((mo.lead + mo.days.length) / 7);
  for (let r = 0; r <= rows; r++) line(x, x0, y0 + r * ch, x0 + 7 * cw, y0 + r * ch, r && r < rows ? .12 : .28);
  for (let c = 0; c <= 7; c++) line(x, x0 + c * cw, y0, x0 + c * cw, y0 + rows * ch, .1);
  mo.days.forEach((d, i) => {
    const k = mo.lead + i, cx = x0 + (k % 7) * cw, cy = y0 + Math.floor(k / 7) * ch;
    x.fillStyle = PRINTED; font(x, 2.8, LATIN); text(x, String(d.day), cx + 1, cy + 3.3);
    if (d.date === now) { x.strokeStyle = 'rgba(139,48,34,.75)'; x.lineWidth = .25 * PX; x.beginPath(); x.ellipse((cx + 1 + (d.day > 9 ? 1.4 : .7)) * PX, (cy + 2.35) * PX, 2.3 * PX, 1.9 * PX, -.15, 0, 7); x.stroke(); }
    if (!d.s) return;
    // (a stroke of ink, as long as the day's time against the longest day's: a shade heavier where the pen was put down)
    const len = Math.max(.8, d.frac * (cw - 2.4)), yy = cy + 7.6, wob = ((d.day * 37) % 11 - 5) * .06;
    x.strokeStyle = INK; x.lineCap = 'round'; x.lineWidth = 1.05 * PX;
    x.beginPath(); x.moveTo((cx + 1.4) * PX, yy * PX); x.quadraticCurveTo((cx + 1.4 + len / 2) * PX, (yy + wob) * PX, (cx + 1.4 + len) * PX, (yy - wob * .5) * PX); x.stroke();
    x.lineCap = 'butt';
  });
  summary(days, monday, now).forEach((t, i) => {
    const y = 101 + i * 13;
    x.fillStyle = INK; font(x, 4.9, HAND); text(x, t, 10, y);
    line(x, 8, y + 2.6, 88, y + 2.6);
  });
}

// ------------------------------------------------------------------ the thing
// kit: as openbook.js says
export function makeDiary(kit) {
  const { THREE, mat, T: tex, canvas, gold, grain, once, pbrCanvas, oldBrass, host } = kit;
  const MORROCO = [27, 43, 34];
  // (morocco: the leather scan, dyed dark green; the scan's grain finer than a board's)
  const leatherSheet = () => once('diaryLeather', () => {
    let c = pbrCanvas('leather', { w: 768, h: 768, tone: MORROCO, contrast: 1.5 });
    if (!c) { const [cc, x] = canvas(256, 256, 1); x.fillStyle = `rgb(${MORROCO})`; x.fillRect(0, 0, 256, 256); grain(x, 256, 256, 30); c = cc; }
    return c;
  });
  const LEATHER = { gloss: .7, rough: .46, f0: .035, k: .55, lo: .34, solid: true };
  const leather = once('diaryLeatherM', () => { const m = mat(tex(leatherSheet(), { repeat: true }), LEATHER); m.uniforms.most.value = .95; return m; });
  const goldEdge = once('diaryEdge', () => {
    const [c, x] = canvas(64, 64, 2);
    x.fillStyle = gold(x, 0, 0, 64, 8); x.fillRect(0, 0, 64, 64);
    for (let y = 1; y < 64; y += 3.2) { x.fillStyle = 'rgba(70,44,10,.34)'; x.fillRect(0, y, 64, .8); }
    grain(x, 64, 64, 14);
    return mat(tex(c, { repeat: true }), { gloss: 1, rough: .34, metal: .55, k: .4, lo: .68, solid: true });
  });
  const brass = once('diaryBrass', () => {
    let c = oldBrass(128);
    if (!c) { const [cc, x] = canvas(32, 32, 1); x.fillStyle = 'rgb(176,136,70)'; x.fillRect(0, 0, 32, 32); c = cc; }
    return mat(tex(c, { repeat: true }), { k: .5, lo: .4, gloss: 1, rough: .26, metal: 1, solid: true });
  });
  // the front board's face: the leather, a gilt fillet, the year
  const coverArt = () => once('diaryCover' + new Date().getFullYear(), () => {
    const k = 8, [c, x] = canvas(W * k, H * k, 1);
    x.drawImage(leatherSheet(), 0, 0, 768 * W / H, 768, 0, 0, W * k, H * k);
    const gg = gold(x, 0, 0, W * k, H * k);
    const fillet = (at, width, style) => { x.strokeStyle = style; x.lineWidth = width * k; x.beginPath(); x.roundRect(at * k, at * k, (W - 2 * at) * k, (H - 2 * at) * k, Math.max(1, R_ - at * .5) * k); x.stroke(); };
    fillet(5.3, .5, 'rgba(0,0,0,.55)'); fillet(5, .5, gg);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `600 ${8 * k}px Baskerville, Georgia, serif`;
    if ('letterSpacing' in x) x.letterSpacing = `${1.2 * k}px`;
    const year = roman(+today().slice(0, 4));
    x.fillStyle = 'rgba(0,0,0,.6)'; x.fillText(year, W * k / 2 + 2, H * k * .4 + 3);
    x.fillStyle = gg; x.fillText(year, W * k / 2, H * k * .4);
    return tex(c);
  });


  // ---- its own parts on the boards and leaves openbook.js makes: the gilt edges, the year on the cover, the strap and its clasp
  const strap = new THREE.Group(), strapB = new THREE.Group();
  function build({ mesh, body, front, board, spine, edges, sheet, CUT }) {
  board(body, 0, leather); spine(body, true, leather);
  edges(body, () => BOARD, (s) => CUT - dip(s), goldEdge);
  board(front, T - BOARD, leather, -HX, -CUT); spine(front, false, leather, -HX, -CUT);
  edges(front, (s) => CUT + dip(s), () => T - BOARD, goldEdge, -HX, -CUT);
  sheet(front, T + .03 - CUT, mat(coverArt(), { ...LEATHER, gild: 1 }), -HX);
  // (the strap: from the back board's fore edge up and over onto the front; open, it lies flat beyond the back board)
  strap.position.set(W / 2 + .2, 0, .2); body.add(strap);
  mesh(strap, new THREE.BoxGeometry(1.5, 14, T + .9).translate(.75, 0, (T + .9) / 2), leather);
  strapB.position.set(0, 0, T + .9); strap.add(strapB);
  mesh(strapB, new THREE.BoxGeometry(17, 14, 1.5).translate(-7, 0, -.1), leather);
  mesh(strapB, new THREE.BoxGeometry(7, 11, 1).translate(-13, 0, 1), brass);
  mesh(strapB, new THREE.CylinderGeometry(2, 2.6, 1.6, 20).rotateX(Math.PI / 2).translate(-13.5, 0, 2.1), brass);
  const stud = mesh(front, new THREE.CylinderGeometry(1.8, 2.2, 1.4, 16).rotateX(Math.PI / 2).translate(W - 14, 0, T + .6 - CUT), brass);
  stud.name = 'stud';
  }

  let data = { today: today(), days: {} };
  async function load() {
    let d = window.__diaryTest;
    if (!d) {
      try { const r = await fetch('api/diary?from=2000-01-01&to=2999-12-31', { cache: 'no-store' }); if (r.ok) d = await r.json(); } catch { /* the server away: what was had */ }
    }
    if (!d?.days) return null;
    await window.Sealed?.picture?.('mark');
    const next = { today: d.today || today(), days: d.days, seals: Object.entries(window.Sealed?.all?.() || {}).map(([id, s]) => `${id} ${s.at}`).join() }, changed = JSON.stringify(next) !== JSON.stringify(data);
    data = next;
    return { changed };
  }

  return openBook(kit, {
    name: 'diary', W, H, T, BOARD, R: R_, PW, PH, PX, bulge: 2.4, out: 2, lieY: -135, dip, openS: OPEN_S, turnS: TURN_S, liftS: LIFT_S, high: HIGH, reach: 42, lift: 9,
    build, load,
    pose(p) {
      const s = part(p, 0, .17);
      strap.rotation.y = Math.PI / 2 * s; strapB.rotation.y = Math.PI / 2 * s; strap.position.z = .2 + 1.6 * s;
    },
    // (opened of itself at this week)
    home: () => weekStart(data.today),
    paint(pg, i, mon) {
      if (i === 0) pg.hits = paintWeek(pg.x, data.days, mon, data.today);
      else paintMonth(pg.x, data.days, mon, data.today);
    },
    next: (mon, dir) => (canTurn(data.days, mon, data.today, dir) ? addDays(mon, 7 * dir) : null),
    tip: () => `${tipText(data.days, data.today)}（点一下翻开 · 按住拖动）`,
    state: () => data,
    adopt: (d) => { data = d; },
    probe: (week) => ({ week, data }),
    what(x, y, pages) {
      const u = x < 0 ? x + PW : x, vv = PH / 2 - y;
      if (x < 0 && pages) {
        const h = pages[0].hits.find((b) => u >= b.x0 && u <= b.x1 && vv >= b.y0 && vv <= b.y1);
        if (h) return { over: true, book: h.id, page: h.page, tip: `打开《${h.name}》${h.page ? `第 ${h.page} 页` : ''}` };
      }
      if (x < -PW * 2 / 3) return { over: true, turn: -1, tip: '上一周（←）' };
      if (x > PW * 2 / 3) return { over: true, turn: 1, tip: '下一周（→）' };
      return {};
    },
    act(w, it) { if (w.book) it.close(() => host.openAt(w.book, w.page)); },
  });
}
