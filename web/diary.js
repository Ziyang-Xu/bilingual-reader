// The reading diary (阅读日记, docs/features-plan.md 2): a pocket diary of about 1890 on the writing table (a Letts, a Viennese
// Taschenkalender), 96 x 150 x 15 mm, dark green morocco, its three edges gilt, a strap with a brass clasp. Shut, it lies left of the
// open book; clicked, it is taken up, laid before one over the book, unclasped and opened at this week: the week on the left page, the
// month and three lines of summing up on the right. Its pages are turned (a leaf that bends), a day's book opens where it was left.
// What it says comes from the server (diary.py, GET api/diary); window.__diaryTest stands in for it in tests.
import { lampShare } from './pbr_mat.js?v=1798100997';
import { hold, letGoOf } from './held.js?v=1798100997';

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
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const smooth = (t) => t * t * t * (10 + t * (6 * t - 15));    // (of minimum jerk: under way and to rest evenly)
const part = (p, a, b) => smooth(clamp01((p - a) / (b - a)));
const dip = (s) => 2.2 * Math.exp(-s / 4.5);                   // (the pages going down into the gutter)

// the book's short name: the Chinese one (app.js titleBoth), without what stands after it
function nameOf(id) {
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
      text(x, rest, 86.5, by, 'right');
      const room = (86.5 - 7 - 2.5) * PX - x.measureText(rest).width;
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

// ---------------- geometry
function quadGeo(THREE, nx, ny) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array((nx + 1) * (ny + 1) * 3), uv = new Float32Array((nx + 1) * (ny + 1) * 2), idx = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, b, d, a, d, c); }
  g.setIndex(idx);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
// a surface given by f(s, t) -> [x, y, z, u, v], s and t 0..1
function surface(g, nx, ny, f) {
  const p = g.attributes.position.array, uv = g.attributes.uv.array;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const k = j * (nx + 1) + i, q = f(i / nx, j / ny);
    p[3 * k] = q[0]; p[3 * k + 1] = q[1]; p[3 * k + 2] = q[2]; uv[2 * k] = q[3]; uv[2 * k + 1] = q[4];
  }
  g.attributes.position.needsUpdate = g.attributes.uv.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
// how far in from the fore edge the outline is at y (its corners round)
const inset = (y, half, r) => { const d = Math.abs(y) - (half - r); return d > 0 ? r - Math.sqrt(Math.max(0, r * r - d * d)) : 0; };
// rows across a page: close at the head and foot, where the corners turn
const rowY = (t, half) => -half * Math.cos(Math.PI * t);

// kit: { THREE, mat, T, canvas, gold, grain, once, own, LU, pbrCanvas, rec: () => the desk's record,
//        S, tableZ, mm, view: () => the shelf's view, go: (v), lookAt: (y, z, s), host: book.js's { wake, ray, el, bookBox, upload, browsing, leave, openAt } }
export function makeDiary(kit) {
  const { THREE, mat, T: tex, canvas, gold, grain, once, pbrCanvas, host } = kit;
  const g = new THREE.Group(), body = new THREE.Group(), front = new THREE.Group(), strap = new THREE.Group(), strapB = new THREE.Group();
  body.matrixAutoUpdate = false;
  g.add(body);
  g.userData.ownShadow = true;
  const mesh = (parent, geo, m, order = 4) => { const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = order; parent.add(o); return o; };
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
    let c = pbrCanvas('brass', { w: 128, h: 128, tint: [226, 184, 110], tintAlpha: .42, contrast: 1.04 });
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

  // a board: its outline with round corners, from z0, BOARD thick (x from HX to the fore edge)
  const outline = () => {
    const s = new THREE.Shape(), x0 = HX, x1 = W / 2, y = H / 2;
    s.moveTo(x0, -y); s.lineTo(x1 - R_, -y); s.quadraticCurveTo(x1, -y, x1, -y + R_); s.lineTo(x1, y - R_); s.quadraticCurveTo(x1, y, x1 - R_, y); s.lineTo(x0, y); s.lineTo(x0, -y);
    return s;
  };
  const board = (parent, z0, dx = 0, dz = 0) => {
    const geo = new THREE.ExtrudeGeometry(outline(), { depth: BOARD - .8, bevelEnabled: true, bevelThickness: .4, bevelSize: .4, bevelOffset: -.4, bevelSegments: 2, curveSegments: 8 });
    geo.translate(0, 0, z0 + .4);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 190, uv.getY(i) / 190);
    geo.translate(dx, 0, dz);
    mesh(parent, geo, leather);
  };
  // half a spine: a quarter round from the board's outer face to the cut
  const spine = (parent, lower, dx = 0, dz = 0) => {
    const at = (a) => [HX - 2.4 * Math.cos(a), lower ? CUT * (1 - Math.sin(a)) : CUT * (1 + Math.sin(a))];
    const geo = surface(quadGeo(THREE, 10, 1), 10, 1, (s, t) => {
      const [px, pz] = at((lower ? s : 1 - s) * Math.PI / 2);
      return [px + dx, (t - .5) * H, pz + dz, s * .05, t * H / 190];
    });
    mesh(parent, geo, leather);
    for (const end of [-1, 1]) {
      const cap = surface(quadGeo(THREE, 10, 1), 10, 1, (s, t) => {
        const [px, pz] = at((end < 0 === lower ? s : 1 - s) * Math.PI / 2);
        return [(t ? HX : px) + dx, end * H / 2, (t ? CUT : pz) + dz, s * .05, t * .05];
      });
      mesh(parent, cap, leather);
    }
  };
  // the leaves of one half: the gilt edges round them, from the board to the pages' face
  const pageX = (s, y) => HX + s * (PW - inset(y, PH / 2, R_ - 1.5));
  const edges = (parent, z0, z1, dx = 0, dz = 0) => {
    // (round the outline: the foot out from the spine, the fore edge, the head back)
    const pts = [];
    for (let i = 0; i <= 12; i++) pts.push([(i / 12) * (PW - (R_ - 1.5)), -PH / 2]);
    for (let i = 1; i <= 24; i++) { const y = rowY(i / 24, PH / 2); if (i < 24) pts.push([PW - inset(y, PH / 2, R_ - 1.5), y]); }
    for (let i = 12; i >= 0; i--) pts.push([(i / 12) * (PW - (R_ - 1.5)), PH / 2]);
    let run = 0;
    const at = pts.map((p, i) => (run += i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0));
    const n = pts.length - 1;
    const geo = surface(quadGeo(THREE, n, 1), n, 1, (s, t) => {
      const i = Math.round(s * n), [px, py] = pts[i], za = z0(px), zb = z1(px), z = za + (zb - za) * t;
      return [HX + px + dx, py, z + dz, at[i] / 90, (z - (t ? zb : za)) / 9 + t * (zb - za) / 9];
    });
    mesh(parent, geo, goldEdge);
  };

  // ---- the shut book: the back board and its leaves, the front half (hinged at the spine, at the cut), the strap. Made
  // when the study is first gone into (need), not with a desk that is only behind the reader
  let face = null, made = false;
  function build() {
  if (made) return false;
  made = true;
  board(body, 0); spine(body, true);
  edges(body, () => BOARD, (s) => CUT - dip(s));
  front.position.set(HX, 0, CUT); body.add(front);
  board(front, T - BOARD, -HX, -CUT); spine(front, false, -HX, -CUT);
  edges(front, (s) => CUT + dip(s), () => T - BOARD, -HX, -CUT);
  face = mesh(front, (() => {
    const geo = new THREE.ShapeGeometry(outline(), 8);
    const p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - HX) / W, (H / 2 - p.getY(i)) / H);
    return geo.translate(-HX, 0, T + .03 - CUT);
  })(), mat(coverArt(), { ...LEATHER, gild: 1 }));
  // (the strap: from the back board's fore edge up and over onto the front; open, it lies flat beyond the back board)
  strap.position.set(W / 2 + .2, 0, .2); body.add(strap);
  mesh(strap, new THREE.BoxGeometry(1.5, 14, T + .9).translate(.75, 0, (T + .9) / 2), leather);
  strapB.position.set(0, 0, T + .9); strap.add(strapB);
  mesh(strapB, new THREE.BoxGeometry(17, 14, 1.5).translate(-7, 0, -.1), leather);
  mesh(strapB, new THREE.BoxGeometry(7, 11, 1).translate(-13, 0, 1), brass);
  mesh(strapB, new THREE.CylinderGeometry(2, 2.6, 1.6, 20).rotateX(Math.PI / 2).translate(-13.5, 0, 2.1), brass);
  const stud = mesh(front, new THREE.CylinderGeometry(1.8, 2.2, 1.4, 16).rotateX(Math.PI / 2).translate(W - 14, 0, T + .6 - CUT), brass);
  stud.name = 'stud';
  setPose();
  return true;
  }

  // ---- its shadow: its two halves and the cover as it swings, thrown along the light onto the desk, and onto the open book under it
  const light = { room: new THREE.Vector3(0, 0, 1), lamp: null };
  const shadowOf = () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const Q = () => ({ value: Array.from({ length: 4 }, () => new THREE.Vector2()) });
    const uniforms = { ...kit.LU, qa: Q(), qb: Q(), qc: Q(), la: Q(), lb: Q(), lc: Q(), soft: { value: new THREE.Vector3(1, 1, 1) }, dark: { value: new THREE.Vector3() } };
    const m = kit.own(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms,
      vertexShader: 'varying vec2 vL; varying vec3 vW; void main() { vL = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform vec2 qa[4], qb[4], qc[4], la[4], lb[4], lc[4]; uniform vec3 soft, dark; varying vec2 vL; varying vec3 vW;
        ${lampShare()}
        float poly(vec2 p, vec2 v[4]) {
          float d = dot(p - v[0], p - v[0]), s = 1.0;
          for (int i = 0, j = 3; i < 4; j = i, i++) {
            vec2 e = v[j] - v[i], w = p - v[i], b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-4), 0.0, 1.0);
            d = min(d, dot(b, b));
            bvec3 c = bvec3(p.y >= v[i].y, p.y < v[j].y, e.x * w.y > e.y * w.x);
            if (all(c) || all(not(c))) s = -s;
          }
          return s * sqrt(d);
        }
        float one(vec2 a[4], vec2 b[4], vec2 c[4]) {
          return max(max(dark.x * (1.0 - smoothstep(-soft.x, soft.x, poly(vL, a))), dark.y * (1.0 - smoothstep(-soft.y, soft.y, poly(vL, b)))),
            dark.z * (1.0 - smoothstep(-soft.z, soft.z, poly(vL, c))));
        }
        void main() {
          float k = lampShare(vW);
          float d = 1.0 - (1.0 - one(la, lb, lc) * k) * (1.0 - one(qa, qb, qc) * 0.8 * (1.0 - k));
          if (d < 0.004) discard;
          gl_FragColor = vec4(0.0, 0.0, 0.0, d);
        }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    const o = mesh(g, geo, m, 3);
    o.userData.isShadow = true;
    o.visible = false;
    return o;
  };
  const shade = shadowOf(), onBook = shadowOf();
  shade.renderOrder = -6; onBook.renderOrder = 7; onBook.visible = false;

  // ---- where it is: p 0 shut at its place, 1 open before one
  let p = 0, v = 0, want = 0, at = null, book = null, disposed = false;
  let pages = null, turning = null, lifting = null, prep = null, then = null, data = { today: today(), days: {} }, shownMon = null, version = 0, painted = '';
  const rec = () => kit.rec();
  const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Matrix4();

  function reckon() {                                     // (the place it goes to: over the book's lower half, its spine in the middle)
    book = host.bookBox?.() || null;
    at = { x: -HX, y: -135, z: (book ? book.z : 0) + 1.2 };
  }
  // the pose now, in desk mm and turned by yaw
  function pose() {
    // (first up, clear of what stands on the desk on the way, the small crystal star above all; then across; then down)
    const r = rec(), e = part(p, .16, .64);
    const z = at ? HIGH * part(p, .08, .3) - (HIGH - at.z) * part(p, .44, .66) : 0;
    return { x: r.X + ((at?.x ?? r.X) - r.X) * e, y: r.Y + ((at?.y ?? r.Y) - r.Y) * e, z, yaw: r.yaw * (1 - e) };
  }
  // (desk mm into the thing's own, as it stands on the desk)
  const local = (X, Y) => { const r = rec(), c = Math.cos(r.yaw), s = Math.sin(r.yaw), dx = X - r.X, dy = Y - r.Y; return [c * dx + s * dy, -s * dx + c * dy]; };
  function setPose() {
    const r = rec();
    if (!r) return;
    const q = pose(), [lx, ly] = local(q.x, q.y);
    body.matrix.makeTranslation(lx, ly, q.z).multiply(_m.makeRotationZ(q.yaw - r.yaw));
    body.matrixWorldNeedsUpdate = true;
    const open = part(p, .6, 1);
    front.rotation.y = -Math.PI * open;
    const s = part(p, 0, .17);
    strap.rotation.y = Math.PI / 2 * s; strapB.rotation.y = Math.PI / 2 * s; strap.position.z = .2 + 1.6 * s;
    if (pages) for (const o of pages.still) o.visible = p > .3;
    if (made) cast(q, open);
  }
  function cast(q, open) {
    const th = Math.PI * open, c = Math.cos(th), s = Math.sin(th);
    const quad = (pts) => pts.map(([x, y, z]) => _v.set(x, y, z).applyMatrix4(body.matrix).clone());
    const rect = (x0, x1, z) => [[x0, -H / 2, z], [x1, -H / 2, z], [x1, H / 2, z], [x0, H / 2, z]];
    // (the back half where it touches and at its height; the front half's middle plane, wherever it has swung to)
    const sets = [quad(rect(HX - 2, W / 2, 0)), quad(rect(HX - 2, W / 2, CUT)),
      quad([[0, -H / 2], [W, -H / 2], [W, H / 2], [0, H / 2]].map(([d, y]) => [HX + d * c - (CUT / 2) * s, y, CUT + d * s + (CUT / 2) * c]))];
    const lamp = light.lamp;
    const put = (mshade, plane, clip) => {
      const u = mshade.material.uniforms, out = [];
      const project = (names, throwIt) => sets.forEach((set, i) => set.forEach((pt, j) => {
        const h = Math.max(0, pt.z - plane), [x, y] = throwIt(pt, h);
        u[names[i]].value[j].set(x, y); out.push([x, y]);
      }));
      project(['qa', 'qb', 'qc'], (pt, h) => [pt.x - light.room.x / light.room.z * h, pt.y - light.room.y / light.room.z * h]);
      project(['la', 'lb', 'lc'], (pt, h) => {
        if (!lamp || lamp.z < plane + 20) return [pt.x - light.room.x / light.room.z * h, pt.y - light.room.y / light.room.z * h];
        const k = (lamp.z - plane) / (lamp.z - plane - Math.min(h, (lamp.z - plane) * .62));
        return [lamp.x + (pt.x - lamp.x) * k, lamp.y + (pt.y - lamp.y) * k];
      });
      const high = sets.map((set) => Math.max(0, set.reduce((a, pt) => a + pt.z, 0) / 4 - plane));
      const sof = high.map((h) => 1.4 + .11 * h), dk = [high[0] < 4 ? .7 : .55, .5, .45].map((k, i) => k / (1 + high[i] / 260));
      u.soft.value.set(...sof); u.dark.value.set(...dk);
      // (a book above the plane only: nothing shaded from below)
      if (clip && sets[0][0].z < plane - 2) { mshade.visible = false; return; }
      const xs = out.map((a) => a[0]), ys = out.map((a) => a[1]), m = Math.max(...sof) + 2;
      let box = [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m];
      let four = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]];
      if (clip) four = clip;                              // (the open book's own rectangle)
      const a = mshade.geometry.attributes.position.array;
      four.forEach(([x, y], i) => { a[3 * i] = x; a[3 * i + 1] = y; a[3 * i + 2] = plane + .15; });
      mshade.geometry.attributes.position.needsUpdate = true;
      mshade.visible = true;
    };
    put(shade, 0);
    if (book && p > 0) put(onBook, book.z + .2, [[book.x0, book.y0], [book.x1, book.y0], [book.x1, book.y1], [book.x0, book.y1]].map(([X, Y]) => local(X, Y)));
    else onBook.visible = false;
  }
  g.userData.setLight = (room, lamp) => { light.room.copy(room); light.lamp = lamp ? lamp.clone() : null; if (rec()) setPose(); };

  // ---- the open book's pages (made when first wanted, between frames)
  const sheetOf = (s, y) => pageX(s, y) - HX;            // (distance from the spine)
  // the study's eye mixes a still view's frames (post.js), and knows a thing has moved only by its place: a leaf bent, a page painted
  // anew, is told it by moving it a thousandth of a mm (else it is seen through itself)
  let told = 0;
  function tell() {
    if (!pages) return;
    told = (told + 1) % 97;
    for (const o of [...pages.still, ...pages.leaf]) o.position.z = told * .001;
  }
  function makePages() {
    build();
    const set = () => ['l', 'r'].map((side) => {
      const [c, x] = canvas(PW * PX, PH * PX, 1);
      const t = tex(c); t.anisotropy = 8;
      return { c, x, t, side, hits: [] };
    });
    const sets = [set(), set()];
    const paperM = (t, o = {}) => { const m = mat(t, { k: .38, lo: .56, sheet: .72, gloss: .1, rough: .66, solid: true, ...o }); m.uniforms.bias.value = -.5; m.uniforms.most.value = 1.04; return m; };   // (lit no more than its paper's own white: brighter, its print came out tan)
    const NX = 24, NY = 28;
    // left: in the front half, facing down while shut (x from the spine outward; read from the fore edge in once it lies open)
    const left = mesh(front, surface(quadGeo(THREE, NX, NY), NX, NY, (s, t) => {
      const y = rowY(1 - t, PH / 2), d = sheetOf(s, y);
      return [d, y, dip(d), 1 - d / PW, (PH / 2 - y) / PH];
    }), paperM(sets[0][0].t, { side: THREE.DoubleSide }));
    const right = mesh(body, surface(quadGeo(THREE, NX, NY), NX, NY, (s, t) => {
      const y = rowY(t, PH / 2), d = sheetOf(s, y);
      return [HX + d, y, CUT - dip(d), d / PW, (PH / 2 - y) / PH];
    }), paperM(sets[0][1].t, { side: THREE.DoubleSide }));
    const LN = 40;
    const leafGeo = [quadGeo(THREE, LN, NY), quadGeo(THREE, LN, NY)];
    // (its back wound the other way about, its normals then its own: a BackSide material was lit from the wrong side)
    leafGeo[1].setIndex([...leafGeo[1].index.array].reverse());
    const leaf = [mesh(body, leafGeo[0], paperM(sets[0][1].t, { side: THREE.FrontSide }), 5), mesh(body, leafGeo[1], paperM(sets[1][0].t, { side: THREE.FrontSide }), 5)];
    for (const o of leaf) o.visible = false;
    return { sets, cur: 0, left, right, leaf, leafGeo, LN, NY, still: [left, right] };
  }
  function paint(k, i, mon) {                             // (set k, page i: the week of mon)
    const pg = pages.sets[k][i];
    if (i === 0) pg.hits = paintWeek(pg.x, data.days, mon, data.today);
    else paintMonth(pg.x, data.days, mon, data.today);
    pg.t.needsUpdate = true;
    host.upload?.(pg.t);
    if (k === pages.cur && !turning) tell();
  }
  // (put back: its four pages, some fifty megabytes on the graphics card, let go of; painted again as it is next opened)
  let was = false;
  function rest() { was = false; letGoOf(api); painted = ''; for (const pg of pages?.sets.flat() || []) pg.t.dispose(); }
  // everything an opening needs, a step at a time (none of them a long one)
  function* ready() {
    if (!pages) { pages = makePages(); setPose(); yield; }
    const mon = shownMon || weekStart(data.today), stamp = `${mon}|${version}`;
    if (painted !== stamp && !turning) {
      paint(pages.cur, 0, mon); yield;
      paint(pages.cur, 1, mon); yield;
      show(); painted = stamp;
    }
  }
  function show() {
    pages.left.material.uniforms.map.value = pages.sets[pages.cur][0].t;
    pages.right.material.uniforms.map.value = pages.sets[pages.cur][1].t;
    tell();
  }
  function prepare() {
    if (disposed || !made) return;
    const job = ready();
    const go = () => { if (!disposed && !job.next().done) window.Sched?.later(go, { key: 'diary:prep', prio: 7 }); };
    window.Sched?.later(go, { key: 'diary:prep', prio: 7 });
  }

  // ---- what is read
  async function load() {
    let d = window.__diaryTest;
    if (!d) {
      try { const r = await fetch('api/diary?from=2000-01-01&to=2999-12-31', { cache: 'no-store' }); if (r.ok) d = await r.json(); } catch { /* the server away: what was had */ }
    }
    if (disposed || !d?.days) return;
    const next = { today: d.today || today(), days: d.days }, changed = JSON.stringify(next) !== JSON.stringify(data);
    data = next;
    if (rec()) rec().tip = `${tipText(data.days, data.today)}（点一下翻开 · 按住拖动）`;
    if (changed) { version++; if (p > 0 || want) prep = ready(); else if (pages) prepare(); host.wake?.(); }
  }

  // ---- opening, shutting
  function open() {
    if (want === 1) return;
    reckon();
    build();
    want = 1; then = null; was = true; hold(api);
    if (p === 0) shownMon = null;                         // (opened anew: at this week)
    load();
    prep = ready();
    look();
    host.wake?.();
  }
  function look(instant = false) {
    if (!at) return;
    const s = Math.max(2, Math.min(9, (innerWidth * .86) / (2 * PW + 14), (innerHeight - 150) / (H + 4)));
    kit.look({ X: 0, Y: at.y, Z: at.z + CUT, yaw: 0, up: 1, s, cy: .48 }, instant);
  }
  // (after: done once it is shut and lies in its place)
  function close(after) {
    if (p === 0 && !want) { after?.(); return; }
    want = 0; then = after || null;
    endTurn();
    if (kit.view() === 'held') kit.go('desk');
    if (host.el()) host.el().title = '';
    host.wake?.();
  }
  const isOpen = () => want === 1;

  // ---- turning
  function turn(dir) {
    if (want !== 1 || p < 1 || turning || !pages || prep) return false;
    const now = data.today;
    if (!canTurn(data.days, shownMon || weekStart(now), now, dir)) { lifting = { t: 0, dir }; host.wake?.(); return false; }
    const from = shownMon || weekStart(now), to = addDays(from, 7 * dir), a = pages.cur, b = 1 - a;
    paint(b, 0, to); paint(b, 1, to);
    // forward: the right page lifts, this week's month on its face, next week's days on its back; back: the same leaf the other way
    const [leafFace, leafBack] = dir > 0 ? [pages.sets[a][1], pages.sets[b][0]] : [pages.sets[b][1], pages.sets[a][0]];
    pages.leaf[0].material.uniforms.map.value = leafFace.t;
    pages.leaf[1].material.uniforms.map.value = leafBack.t;
    pages.left.material.uniforms.map.value = pages.sets[dir > 0 ? a : b][0].t;
    pages.right.material.uniforms.map.value = pages.sets[dir > 0 ? b : a][1].t;
    turning = { t: 0, dir, to, b };
    bend(dir > 0 ? 0 : 1);
    for (const o of pages.leaf) o.visible = true;
    host.wake?.();
    return true;
  }
  // the leaf at e (0 lying on the right, 1 on the left): its length kept, its angle more the nearer the spine, so that it bends over
  function bend(e) {
    const { LN, NY, leafGeo } = pages, air = Math.sin(Math.PI * e);
    const xs = new Float32Array(LN + 1), zs = new Float32Array(LN + 1);
    const step = PW / LN;
    for (let i = 1; i <= LN; i++) {
      const s = (i - .5) / LN, a = Math.PI * e + (e < .5 ? 1 : 1) * (.55 - 1.25 * s) * air;
      const th = Math.max(0, Math.min(Math.PI, a));
      xs[i] = xs[i - 1] + Math.cos(th) * step; zs[i] = zs[i - 1] + Math.sin(th) * step;
    }
    leafGeo.forEach((geo, side) => surface(geo, LN, NY, (s, t) => {
      const y = rowY(t, PH / 2), d = sheetOf(s, y), f = d / step, i = Math.min(LN - 1, Math.floor(f)), k = f - i;
      const x = xs[i] + (xs[i + 1] - xs[i]) * k, z = zs[i] + (zs[i + 1] - zs[i]) * k;
      return [HX + x, y, CUT - dip(d) * (1 - air) + z + .25, side ? 1 - d / PW : d / PW, (PH / 2 - y) / PH];
    }));
    tell();
  }
  function endTurn() {
    if (!turning) return;
    pages.cur = turning.b; shownMon = turning.to; turning = null;
    for (const o of pages.leaf) o.visible = false;
    show();
  }
  // nothing that way: the corner lifted a little and let down
  function corner(dir, h) {
    const mesh_ = dir > 0 ? pages.right : pages.left, a = mesh_.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) {
      const x = a.getX(i), y = a.getY(i), d = dir > 0 ? x - HX : x;
      const near = Math.max(0, 1 - Math.hypot(PW - d, y + PH / 2) / 42), up = h * near * near;
      a.setZ(i, dir > 0 ? CUT - dip(d) + up : dip(d) - up);
    }
    a.needsUpdate = true;
    mesh_.geometry.computeVertexNormals();
    tell();
  }

  // ---- the clock: true while something moves
  function step(dt) {
    if (disposed) return false;
    if (want === 1 && kit.view() !== 'held') { want = 0; endTurn(); }
    let busy = false;
    if (prep) { if (prep.next().done) prep = null; busy = true; }
    const waiting = want === 1 && p === 0 && !!prep;      // (not under way till its pages are there)
    if (!waiting && (p !== want || v)) {
      // (the pace brought up and down, not set at once: turned back half way, it slows and goes back)
      const dir = want > p ? 1 : want < p ? -1 : 0, top = 1 / OPEN_S;
      v += Math.max(-dt * top / .16, Math.min(dt * top / .16, dir * top - v));
      p += v * dt;
      if ((p >= 1 && want === 1) || (p <= 0 && want === 0)) { p = want; v = 0; }
      p = clamp01(p);
      setPose();
      busy = true;
    }
    if (turning) {
      turning.t = Math.min(1, turning.t + dt / TURN_S);
      const e = smooth(turning.t);
      bend(turning.dir > 0 ? e : 1 - e);
      if (turning.t >= 1) endTurn();
      busy = true;
    }
    if (lifting) {
      lifting.t = Math.min(1, lifting.t + dt / LIFT_S);
      corner(lifting.dir, 9 * Math.sin(Math.PI * lifting.t) ** 2);
      if (lifting.t >= 1) lifting = null;
      busy = true;
    }
    if (p === 0 && want === 0 && was) rest();
    if (p === 0 && want === 0 && then) { const f = then; then = null; setTimeout(f, 0); }
    return busy || (p !== want);
  }

  // ---- the pointer: the window's point on the open pages, in mm from the spine (x) and from the middle (y)
  function onPages(cx, cy) {
    const [o, d] = host.ray(cx, cy);
    if (d.z >= -1e-6) return null;
    const planeZ = kit.tableZ + (at.z + CUT) * kit.S, t = (planeZ - o.z) / d.z, hit = o.clone().addScaledVector(d, t);
    const zero = kit.mm(0, 0, 0);
    const x = (hit.x - zero.x) / kit.S - (at.x + HX), y = (hit.y - zero.y) / kit.S - at.y;
    return Math.abs(x) <= PW + 2 && Math.abs(y) <= H / 2 ? { x, y } : null;
  }
  function what(cx, cy) {
    const q = onPages(cx, cy);
    if (!q) return { out: true };
    const u = q.x < 0 ? q.x + PW : q.x, vv = PH / 2 - q.y;
    if (q.x < 0 && pages) {
      const h = pages.sets[pages.cur][0].hits.find((b) => u >= b.x0 && u <= b.x1 && vv >= b.y0 && vv <= b.y1);
      if (h) return { over: true, book: h.id, page: h.page, tip: `打开《${h.name}》${h.page ? `第 ${h.page} 页` : ''}` };
    }
    if (q.x < -PW * 2 / 3) return { over: true, turn: -1, tip: '上一周（←）' };
    if (q.x > PW * 2 / 3) return { over: true, turn: 1, tip: '下一周（→）' };
    return {};
  }
  function click(cx, cy) {
    if (p < 1) { close(); return; }                       // (clicked again on its way: back)
    const w = what(cx, cy);
    if (w.out) close();
    else if (w.book) close(() => host.openAt(w.book, w.page));
    else if (w.turn) turn(w.turn);
  }
  let swipe = { t: -1e9, sum: 0, done: false };
  function wheel(e) {
    if (e.timeStamp - swipe.t > 180) swipe = { sum: 0, done: false };
    swipe.t = e.timeStamp;
    if (swipe.done || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    swipe.sum += e.deltaX * (e.deltaMode ? 30 : 1);
    if (Math.abs(swipe.sum) >= 40) { swipe.done = true; turn(Math.sign(swipe.sum)); }
  }
  function key(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || ['Shift', 'Tab'].includes(e.key)) return false;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') turn(e.key === 'ArrowRight' ? 1 : -1);
    else if (e.key === 'Escape') close();
    else if (e.key === 's' || e.key === 'S') close(() => host.leave());
    return true;
  }

  const api = {
    g, need: build, step, open, close, isOpen, turn, click, wheel, key, prepare, load,
    hover: (cx, cy) => (p < 1 ? {} : what(cx, cy)),
    active: () => (want === 1 || p > 0) && !disposed,
    wanted: () => want === 1,
    settle() { setPose(); },
    // (made again while open, the window changed: open again at once, at the same week)
    state: () => (want === 1 ? { week: turning?.to || shownMon, data } : null),
    restore(st) {
      data = st.data; shownMon = st.week; reckon(); want = 1; p = 1; v = 0; was = true; hold(api);
      prep = null; for (const k of ready()) void k;
      setPose(); look(true); load();
    },
    // (for tests)
    seek(x) { p = x; setPose(); g.updateMatrixWorld(true); return body; },
    probe: () => ({ p, want, week: shownMon, turning: !!turning, lifting: !!lifting, ready: !!painted && !prep, at, data, book }),
    dispose() { disposed = true; letGoOf(api); rest(); },
  };
  return api;
}
