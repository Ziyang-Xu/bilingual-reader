// Tables of the scanned and printed booklets. The text layer gives a table as it was come upon: a column a paragraph, a row, or a dozen cells of two
// columns one "sentence", translated as one ("比例 41.3 3.9 15.1 31.4"), and set as prose it ran on over the rows, a number broken at the line's end ("14 / 4.7").
// Here each cell is found again: every line of a sentence has its place on the page, which words stand in which is told by how wide they are, and the
// translation is shared out among them, the figures always the original's own. Where it cannot be told which word is whose, the original's stand.
// Pure: a page's data in, the same data out, its tables' sentences one a cell ({ cell, tb, box }), nothing written (test_unit.mjs)
const Tables = (() => {
  // widths of letters in a sans of the kind these tables are set in, thousandths of the type's size
  const WD = {}; const put = (s, w) => { for (const c of s) WD[c] = w; };
  put("ijl|'’", 222); put('I.,:;!/\\ ft', 278); put('r()-‐*“”"', 333); put('ckvxyszJ', 500); put('abdeghnopquL0123456789?_$€#', 556); put('+<>=~≤≥×±−–', 584);
  put('FTZ', 611); put('ABEKPSVXY&', 667); put('CDHNRUw', 722); put('GOQ', 778); put('Mm', 833); put('W', 944); put('%', 889); put('@—', 1000);
  const wide = (t) => { let w = 0; for (const c of t.normalize('NFD').replace(/[\u0300-\u036f]/g, '')) w += WD[c] ?? (c > '\u2e80' ? 1000 : 556); return w; };
  const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] || 0;
  const NUM = /^[\d.,%‰±~–\-−<>≤≥=/×x*+()°′″'’:½¼¾⅓⅔∆†‡\s]+$/, UNIT = /^(?:cm|mm|m|km|µm|kg|g|gr|mg|µg|t|l|dl|ml|ha|h|min|s|kcal|kj|mj|w|kw|v|ppm|ph|nil|c|°c|m2|m3|cm2|cm3|ha2|m²|m³|cm²|cm³|per|\/|\d+)+$/i;
  const num = (t) => NUM.test(t), unit = (t) => t.replace(/[()]/g, ' ').split(/[\s/]+/).every((w) => !w || num(w) || UNIT.test(w));

  // which words of the sentence stand in which of its boxes: the parting whose widths are nearest the boxes' own
  // (\u0000 after a part of a word: no space there. The hyphen of a word parted at a line's end is not in the text: where whole words will not
  // do, they are parted anywhere, at a price)
  function pieces(s) {
    if (s.rects.length === 1) return [s.en.trim()];
    const words = s.en.trim().split(/\s+/).flatMap((w) => (/[A-Za-z]-[A-Za-z]/.test(w) ? w.split(/(?<=-)/).map((x, i, a) => (i < a.length - 1 ? `${x}\u0000` : x)) : [w]));
    return part(s.rects, words) || part(s.rects, words.flatMap((w) => (w.length > 6 && !w.endsWith('\u0000') ? w.match(/.{1,3}(?=.{2})|.+$/g).map((x, i, a) => (i < a.length - 1 ? `${x}\u0001` : x)) : [w])));
  }
  function part(R, words) {
    const n = R.length, m = words.length;
    if (m < n || m * n > 260000) return null;
    const glued = (w) => w.endsWith('\u0000') || w.endsWith('\u0001');
    const W = words.map((w) => wide(w.replace(/[\u0000\u0001]/, ''))), sp = words.map((w) => (glued(w) ? 0 : 278));
    const pre = [0]; W.forEach((w, i) => pre.push(pre[i] + w + sp[i]));
    const len = (i, j) => pre[j] - pre[i] - sp[j - 1];                       // words i .. j-1
    const all = R.reduce((a, r) => a + r[2], 0), k = all / (pre[m] - 278 * n);
    const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(1e9)), from = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
    best[0][0] = 0;
    for (let j = 1; j <= n; j++) for (let b = j; b <= m - (n - j); b++) for (let a = b - 1; a >= j - 1; a--) {
      const w = len(a, b) * k;
      if (w > 2.2 * R[j - 1][2] + 0.03) break;
      if (best[j - 1][a] >= 1e9) continue;
      const c = best[j - 1][a] + ((w - R[j - 1][2]) / (R[j - 1][2] + 0.01)) ** 2 + (b < m && words[b - 1].endsWith('\u0001') ? 0.05 : 0);
      if (c < best[j][b]) { best[j][b] = c; from[j][b] = a; }
    }
    if (best[n][m] >= 1e9 || Math.sqrt(best[n][m] / n) > 0.3) return null;
    const out = []; for (let j = n, b = m; j > 0; j--) { const a = from[j][b]; out.unshift(words.slice(a, b).join(' ').replace(/\u0001$/, '\u0000').replace(/[\u0000\u0001] /g, '')); b = a; }
    return out;
  }

  // The translation shared out among its cells. A cell's own end in it is where the next begins: a figure (the original's), a word the library has
  // the same translation of elsewhere (glossary.json), the same letters; or a space, a comma, a colon; each about as long as its original, with the same
  // figures and brackets in it. Whether a line goes on in the next box or that is another cell is settled with it (join[k]: what it costs to take box k
  // for more of the one before, or not to). What the model left out stands in the original's words.
  // -> { cells: [[first box, last box, words]], kept: how many are the original's, cost }, or null where it does not come out
  const point = (t) => t.replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2'), key = (t) => t.toLowerCase().replace(/\s+/g, ' ').replace(/^[ .:;,*]+|[ .:;,*]+$/g, '');
  const SEP = /[\s；;、，,。：:*]/;
  const count = (t, re) => (t.match(re) || []).length, digits = (t) => point(t).match(/\d+(?:\.\d+)?/g) || [];
  let WORDS = {};
  const known = (t) => WORDS[key(t)] || [];
  const glue = (ps) => ps.join(' ').replace(/\u0000 ?/g, '').replace(/([a-z])- (?=[a-z])/g, '$1');
  function share(zh, ps, join) {
    const T = point(zh).trim(), L = T.length, n = ps.length, low = T.toLowerCase();
    // (a long one in halves, at two figures one after the other that stand so only once in either)
    if (n > 40) {
      const fig = ps.map((t) => (num(t) && /\d/.test(t) ? point(t).trim() : '')), pair = (i) => (fig[i] && fig[i + 1] ? `${fig[i]} ${fig[i + 1]}` : ''), all = ps.map((_, i) => pair(i)), text = ` ${T.replace(/([\u4e00-\u9fff）)])(?=\d)|(\d)(?=[\u4e00-\u9fff（])/g, '$1$2 ').replace(/\s+/g, ' ')} `;
      const mid = [...all.keys()].filter((i) => i > 8 && i < n - 9 && all[i]).sort((a, b) => Math.abs(a - n / 2) - Math.abs(b - n / 2)).slice(0, 24);
      for (const i of mid) {
        if (all.filter((x) => x === all[i]).length > 1) continue;
        const k = text.indexOf(` ${all[i]} `); if (k < 0 || text.indexOf(` ${all[i]} `, k + 1) >= 0) continue;
        const at = k + 1 + fig[i].length, A = share(text.slice(0, at), ps.slice(0, i + 1), join.slice(0, i + 1)), B = A && share(text.slice(at), ps.slice(i + 1), [[9, 0], ...join.slice(i + 2)]);
        return A && B ? { cells: [...A.cells, ...B.cells.map(([a, b, t]) => [a + i + 1, b + i + 1, t])], kept: A.kept + B.kept, cost: A.cost + B.cost } : null;
      }
    }
    if (L * n > 24000) return null;
    // (how many of these there are before each place)
    const sums = (f) => { const a = new Float32Array(L + 1); for (let i = 0; i < L; i++) a[i + 1] = a[i] + f(T[i]); return a; }, is = (re) => sums((c) => (re.test(c) ? 1 : 0));
    const wd = sums((c) => (/\s/.test(c) ? 0 : c > '\u2e80' ? 1 : 0.38)), op = is(/[（(]/), cl = is(/[)）]/), hard = is(/[。；;：:]/), soft = is(/[、，,]/), gaps = is(/\s/), pct = is(/[%％]/), opct = new Float32Array(L + 1);
    for (let i = 0; i < L; i++) opct[i + 1] = opct[i] + (/^[（(][%％]/.test(T.slice(i, i + 2)) ? 1 : 0);
    const dg = is(/\d/);
    const cell = new Map(), space = Uint8Array.from(T, (c) => (/\s/.test(c) ? 1 : 0)), sep = Uint8Array.from(T, (c) => (SEP.test(c) ? 1 : 0)), wide_ = Uint8Array.from(T, (c) => (c > '\u2e80' ? 1 : 0));
    const of = (i, j) => { const k = i * 512 + j; let c = cell.get(k); if (!c) { const en = glue(ps.slice(i, j + 1)), f = num(en);
      cell.set(k, c = { en, f, d: digits(en), hard: count(en, /[.;:]/g), soft: count(en, /[,;:&\/]| (?:and|or|et|ou|y|with|avec|for|pour) /g) + Math.floor(en.length / 45), gaps: count(en, /\s/g), pct: count(en, /%/g), par: count(en, /\(/g) - count(en, /\(%/g), want: 0.33 * en.length + 1, alts: (f ? [point(en).trim()] : [...known(en).filter(Boolean), point(en).trim()]).sort((a, b) => b.length - a.length).map((t) => ({ t: t.toLowerCase().replace(/\s/g, ''), end: /\d$/.test(t) })) });
      // (known but for what is in brackets after it, or its unit: "Crude protein %")
      const bare = f ? en : en.replace(/(?:\s*(?:\([^()]*\)|%))+\s*$/, ''); c.bare = bare !== en ? known(bare).filter(Boolean) : []; } return c; };
    // (a cell's words as they stand at a place, the spaces in them not counted) -> where they end, or -1
    const at = (a, p) => { let q = p; for (const c of a.t) { while (q > p && space[q]) q++; if (low[q] !== c) return -1; q++; } return a.end && /^(?:\d|\.\d)/.test(T.slice(q, q + 2)) ? -1 : q; };
    const skip = (p) => { while (sep[p]) p++; return p; };
    const hit = (c, p) => { for (const a of c.alts) if (a.t && a.t[0] === low[p]) { const q = at(a, p); if (q > p) return q; } return -1; };
    // (the places a cell may end at: a space, a stop; and before the words the next is known by)
    const stops = []; for (let e = 1; e <= L; e++) if (e === L || sep[e] || sep[e - 1] || (wide_[e] && /[)）%]/.test(T[e - 1]))) stops.push(e);
    const ends = new Array(n + 1), endsAt = (i) => {
      if (ends[i]) return ends[i];
      if (i >= n) return (ends[i] = stops);
      const out = new Set(stops); for (let e = 1; e < L; e++) if ((wide_[e] || wide_[e - 1]) && (hit(of(i, i), e) > 0 || (i + 1 < n && join[i + 1][0] < 9 && hit(of(i, i + 1), e) > 0))) out.add(e);
      return (ends[i] = [...out].sort((x, y) => x - y));
    };
    const from_ = (v, x) => { let a = 0, b = v.length; while (a < b) { const m = (a + b) >> 1; if (v[m] < x) a = m + 1; else b = m; } return a; };
    // (a cell's words are to be found about as far on in the translation as in the original)
    const far = [0]; ps.forEach((t) => far.push(far.at(-1) + t.length + 1)); far.forEach((v, i) => { far[i] = v / far[n] * L; });
    const band = 26 + 0.16 * L;
    const memo = new Map();
    function go(i, p0) {
      const p = skip(p0);
      if (i === n) return { c: (L - p) * 0.25, a: null };
      const k = i * (L + 1) + p; if (memo.has(k)) return memo.get(k);
      let best = { c: 1e9, a: null }, pre = i ? join[i][1] : 0;
      for (let j = i; j < n && j < i + 9; j++) {
        if (j > i) { if (join[j][0] >= 9) break; pre += join[j][0]; if (pre >= best.c) break; }
        const c = of(i, j), q = hit(c, p), put = (cost, t, e) => { if (cost + pre >= best.c) return; const r = go(j + 1, e), all = r.c + cost + pre; if (all < best.c) best = { c: all, a: [i, j, t, r] }; };
        put(c.f ? 0.5 : c.en.length < 3 ? 0.6 : 2.2, null, p);                                                 // (left out)
        if (q > 0) put(0, T.slice(p, q), q);
        if (c.f || p >= L) continue;
        const max = Math.min(L, p + Math.ceil(0.9 * c.en.length) + 6, far[j + 1] + band), min = Math.max(p + 1, Math.ceil(far[j + 1] - band));
        const E = endsAt(j + 1), open = (/[（(]/.test(T[p]) && !/^\s*[（(]/.test(c.en) ? 0.5 : 0) + (c.bare.length ? (c.bare.some((t) => T.startsWith(t, p)) ? -0.25 : 0.15) : 0);
        for (let x = from_(E, min), e; x < E.length && (e = E[x]) <= max; x++) {
          const h = wd[e] - wd[p]; if (!h) continue;
          const off = Math.log((h + 0.7) / (c.want + 0.7)) * 0.7;
          if (best.c < pre + 0.15 + off) break;                                                                 // (longer and longer: no better)
          let cost = pre + open + (sep[e] || sep[e - 1] || e === L ? 0.15 : /[)）%]/.test(T[e - 1]) ? 0.2 : 0.35) + Math.abs(off) + 0.9 * Math.abs(op[e] - op[p] - cl[e] + cl[p]) + 0.45 * Math.max(0, hard[e - 1] - hard[p] - c.hard) + 0.3 * Math.max(0, soft[e - 1] - soft[p] - c.soft) + 0.25 * Math.max(0, gaps[e - 1] - gaps[p] - c.gaps)
            + 0.4 * Math.abs(pct[e] - pct[p] - c.pct) + 0.3 * Math.abs(op[e] - op[p] - opct[e] + opct[p] - c.par);
          if (cost >= best.c) continue;
          if (c.d.length || dg[e] > dg[p]) { const dz = digits(T.slice(p, e)); cost += 0.8 * (c.d.filter((x) => !dz.includes(x)).length + dz.filter((x) => !c.d.includes(x)).length); }
          if (cost >= best.c) continue;
          const r = go(j + 1, e); if (r.c + cost < best.c) best = { c: r.c + cost, a: [i, j, T.slice(p, e).trim(), r] };
        }
      }
      memo.set(k, best); return best;
    }
    const r = go(0, 0), cells = []; let kept = 0;
    if (r.c >= 1e9) return null;
    for (let x = r; x.a; x = x.a[3]) {
      const [i, j, t] = x.a, c = of(i, j);
      if (c.f) cells.push([i, j, point(c.en)]);
      else if (t) cells.push([i, j, t.replace(/^\s*\u27a2\s*|\s*\u27a2\s*$/g, '').replace(/^[（(]([^（()）]*)$/, '$1').replace(/^[.。，、；;]\s*|(?:[，、；。：:;,]+| -)$/g, '')]);
      else { const g = known(c.en)[0]; if (!g && !unit(c.en)) kept++; cells.push([i, j, g || point(c.en)]); }
    }
    return r.c / cells.length > 0.5 ? null : { cells, kept, cost: r.c };
  }

  // (figures after the words of a cell that has none: the next column's, translated with it)
  const tail = (z, en) => (/\d/.test(en) ? z : z.replace(/(\s+\d[\d.,%]*){2,}\s*$/, ''));

  // (lines one under another, in one column)
  const flat = (R, h) => R.every((r, k) => !k || (r[1] > R[k - 1][1] + 0.5 * h && r[0] < R[k - 1][0] + R[k - 1][2] && r[0] + r[2] > R[k - 1][0]));

  function page(d) {
    if (!d || d.native || d.external || d.novel || d.kind !== 'pdf' || !d.paras?.length) return d;
    const A = d.height / d.width, mark = (s) => s.en.trim() === '?';
    // the body's type: the height most of the page's width is set in
    const by = new Map();
    for (const para of d.paras) for (const s of para) if (!s.cell) for (const r of s.rects || []) { const h = Math.round(r[3] * 1000); by.set(h, (by.get(h) || 0) + r[2]); }
    if (!by.size || d.paras.reduce((n, q) => n + q.reduce((m, s) => m + (s.rects?.length || 0), 0), 0) > 450) return d;                     // (a map: hundreds of names)
    const body = [...by].sort((a, b) => b[1] - a[1])[0][0] / 1000;
    // a paragraph that may be of a table: each sentence begins a line, or stands in several places of one
    const P = d.paras.map((para, i) => {
      const ss = para.filter((s) => s.rects?.length && !mark(s));
      if (!ss.length || para.some((s) => s.cell) || para.some(mark)) return null;
      const rs = ss.flatMap((s) => s.rects), h = median(rs.map((r) => r[3])), em = h * A;
      const x0 = Math.min(...rs.map((r) => r[0])), x1 = Math.max(...rs.map((r) => r[0] + r[2])), y0 = Math.min(...rs.map((r) => r[1])), y1 = Math.max(...rs.map((r) => r[1] + r[3]));
      const lines = new Set(rs.map((r) => Math.round((r[1] + r[3] / 2) / h * 1.5))).size;
      let split = false;
      for (const s of ss) for (let k = 1; k < s.rects.length; k++) { const a = s.rects[k - 1], b = s.rects[k]; if (Math.abs(a[1] - b[1]) < 0.4 * h && (b[0] - a[0] - a[2] > 1.2 * em || a[0] - b[0] - b[2] > 1.2 * em)) split = true; }
      const fresh = ss.every((s, k) => { if (!k) return true; const a = ss[k - 1].rects.at(-1), b = s.rects[0]; return b[1] > a[1] + 0.5 * h || Math.abs(b[0] - a[0] - a[2]) > 1.2 * em; });
      const chars = ss.reduce((n, s) => n + s.en.length, 0), prose = !fresh || (lines >= 2 && !split && chars / lines > 60) || (lines === 1 && ss.length === 1 && x1 - x0 > 0.5 && !split);
      return { i, ss, rs, h, em, x0, x1, y0, y1, lines, split, prose };
    });
    const C = P.filter((q) => q && !q.prose && q.h < 1.12 * body), used = new Set(), zones = [];
    const beside = (a, b) => (a.x1 < b.x0 || b.x1 < a.x0) && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.3 * Math.min(a.y1 - a.y0, b.y1 - b.y0);
    for (const q of C) {
      if (used.has(q)) continue;
      if (!q.split && !C.some((o) => o !== q && beside(q, o) && Math.abs(o.h - q.h) < 0.12 * q.h)) continue;
      const Z = [q]; used.add(q);
      for (let k = 0; k < Z.length; k++) for (const o of C) {
        if (used.has(o) || Math.abs(o.h - Z[k].h) >= 0.12 * Z[k].h) continue;
        const z = Z[k], gap = Math.max(o.y0 - z.y1, z.y0 - o.y1), over = Math.min(o.x1, z.x1) - Math.max(o.x0, z.x0);
        if (beside(z, o) || (over > 0 && gap < 2.2 * z.h) || (gap < 0.5 * z.h)) { Z.push(o); used.add(o); }
      }
      zones.push(Z);
    }
    d.tables = [];
    for (const Z of zones) {
      const rs = Z.flatMap((q) => q.rs), h = median(rs.map((r) => r[3])), em = h * A, row = (r) => rs.filter((o) => o !== r && Math.abs(o[1] + o[3] / 2 - r[1] - r[3] / 2) < 0.35 * h && (o[0] - r[0] - r[2] > 0.6 * em || r[0] - o[0] - o[2] > 0.6 * em));
      const paired = rs.filter((r) => row(r).length), rows = new Set(paired.map((r) => Math.round((r[1] + r[3] / 2) / h * 1.2))).size;
      if (rows < 3 || paired.length < 0.5 * rs.length) continue;
      // (columns: most of them begin, end or have their middle where others do. The names on a map do not)
      const lined = (f) => { const v = rs.map(f).sort((a, b) => a - b); return (x) => { let n = 0; for (const y of v) if (Math.abs(x - y) < 0.3 * em) n++; return n > 2; }; };
      const L0 = lined((r) => r[0]), L1 = lined((r) => r[0] + r[2] / 2), L2 = lined((r) => r[0] + r[2]);
      if (rs.filter((r) => L0(r[0]) || L1(r[0] + r[2] / 2) || L2(r[0] + r[2])).length < 0.7 * rs.length) { d.tables.push({ no: 'edges' }); continue; }
      const mid = (r) => r[1] + r[3] / 2;
      if (paired.filter((r) => row(r).some((o) => Math.abs(mid(o) - mid(r)) < 0.08 * h)).length < 0.6 * paired.length) { d.tables.push({ no: 'lines' }); continue; }
      const parts = new Map(); let whole = true;
      for (const q of Z) for (const s of q.ss) { const ps = pieces(s); parts.set(s, ps); if (!ps && !flat(s.rects, h)) { whole = false; break; } }
      if (!whole) { d.tables.push({ no: 'pieces' }); continue; }
      const right = Math.max(...P.filter(Boolean).map((q) => q.x1), ...rs.map((r) => r[0] + r[2]));
      // the cells: lines of one sentence, one under another in one column, are one cell where the next line's first word had no room on the one above
      const side = (c) => new Set(c.filter((a) => c.some((o) => o !== a && Math.abs(o.y0 - a.y0) < 0.35 * h && (o.x0 > a.x1 || o.x1 < a.x0))).map((a) => Math.round(a.y0 / h * 1.2))).size;
      const cells = []; let words = 0, kept = 0, loose = 0;
      // (how near one line of a cell stands to the next: the closest two of the table do)
      let pitch = 2.1 * h; for (const a of rs) for (const b of rs) if (b[1] - a[1] > 0.9 * h && b[1] - a[1] < pitch && Math.min(a[0] + a[2], b[0] + b[2]) > Math.max(a[0], b[0])) pitch = b[1] - a[1];
      const how = new Map(), first = [];
      for (const q of Z) for (const s of q.ss) {
        const ps = parts.get(s), n = s.rects.length;
        const lim = (r) => { let x = right; for (const o of rs) if (o[0] >= r[0] + r[2] + 0.3 * em && o[0] < x) x = o[0] - 0.6 * em; return x; };
        const under = (a, b) => b[1] > a[1] + 0.5 * h && b[1] - a[1] < 2.1 * h && Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]) > 0;
        const em1 = ps ? median(s.rects.map((r, k) => r[2] / Math.max(1, wide(ps[k].replace('\u0000', ''))))) : 0;
        // (the next line's first word had no room on the one above: more of the same cell)
        const join = s.rects.map((b, k) => { const a = s.rects[k - 1]; if (!k || !ps || !under(a, b)) return [9, 0];
          const full = a[0] + a[2] + (278 + wide(ps[k].split(' ')[0].replace('\u0000', ''))) * em1 > lim(a) - 0.2 * em;
          return ps[k - 1].endsWith('\u0000') ? [0, 1.5] : num(ps[k]) || num(ps[k - 1]) || ps[k] === ps[k - 1] || b[1] - a[1] > 1.15 * pitch ? [0.9, 0] : !full ? [0.5, 0] : /^\p{Lu}/u.test(ps[k]) ? [0.4, 0.1] : [0, 0.35]; });
        const plain = () => { const g = []; for (let k = 0; k < n; k++) if (k && join[k][0] < join[k][1]) g.at(-1)[1] = k; else g.push([k, k]); return g; };
        const p0 = plain(); how.set(s, { join, p0 });
        for (const [i, j] of p0) { const r = s.rects.slice(i, j + 1); first.push({ x0: Math.min(...r.map((t) => t[0])), x1: Math.max(...r.map((t) => t[0] + t[2])), y0: r[0][1] }); }
      }
      if (side(first) < 3) { d.tables.push({ no: 'rows' }); continue; }
      for (const q of Z) for (const s of q.ss) {
        const ps = parts.get(s), n = s.rects.length, { join, p0 } = how.get(s);
        const one = flat(s.rects, h);
        let g = null;
        if (n > 1 && ps) {
          const same = s.zh && (!/[\u4e00-\u9fff]/.test(s.zh) || ps.every((t) => /^[\p{Lu}\d\s\p{P}]+$/u.test(t) && !/\p{Lu}{3}/u.test(t)));     // (nothing in it to translate: codes, addresses)
          const got = same ? null : share(s.zh || '', ps, join);
          if (same) g = p0.map(([i, j]) => [i, j, point(glue(ps.slice(i, j + 1)))]);
          else if (got) { g = got.cells; kept += got.kept; }
          else if (!one) g = p0.map(([i, j]) => { const t = glue(ps.slice(i, j + 1)), w = known(t)[0]; if (!w && !unit(t)) kept++; return [i, j, w || point(t)]; });          // (the original's words)
        }
        if (!g) { g = [[0, n - 1, s.zh || s.en]]; if (n > 1 && !(ps && p0.length === 1)) loose++; }
        words += g.length;
        g.forEach(([i, j, zh], k) => { const r = s.rects.slice(i, j + 1); cells.push({ q, s, k, en: ps && g.length > 1 ? glue(ps.slice(i, j + 1)) : s.en, zh: tail(zh, s.en), rects: r, x0: Math.min(...r.map((t) => t[0])), x1: Math.max(...r.map((t) => t[0] + t[2])), y0: r[0][1], y1: Math.max(...r.map((t) => t[1] + t[3])) }); });
      }
      // (two whose boxes lie over one another in the text layer itself: which words are whose cannot be told, they are one cell)
      for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) {
        const a = cells[i], b = cells[j];
        if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) < 0.3 * Math.min(a.x1 - a.x0, b.x1 - b.x0) || Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) < 0.5 * h) continue;
        a.zh = `${a.zh} ${b.zh}`; a.en = `${a.en} ${b.en}`; a.rects = [...a.rects, ...b.rects]; a.x0 = Math.min(a.x0, b.x0); a.x1 = Math.max(a.x1, b.x1); a.y0 = Math.min(a.y0, b.y0); a.y1 = Math.max(a.y1, b.y1);
        cells.splice(j, 1); j = i;
      }
      // (rows of cells side by side, or it is no table: the captions of two pictures)
      const pairs = side(cells);
      if (kept > 0.34 * words || pairs < 3) { d.tables.push({ no: pairs < 3 ? 'rows' : 'kept', kept, words }); continue; }
      const t = d.tables.length; d.tables.push({ kept, words, loose, rows, y0: Math.min(...rs.map((r) => r[1])), y1: Math.max(...rs.map((r) => r[1] + r[3])) });
      // the room of each: to the right as far as the next cell in its own lines, down as far as the next under it
      const bottom = Math.min(1, ...P.filter((q) => q && !Z.includes(q) && q.y0 > d.tables[t].y1 - 0.3 * h).map((q) => q.y0));
      const others = P.filter((q) => q && !Z.includes(q)).flatMap((q) => q.rs.map((r) => ({ x0: r[0], x1: r[0] + r[2], y0: r[1], y1: r[1] + r[3] }))), all = [...cells, ...others];
      for (const c of cells) {
        let x = right, y = Math.min(bottom, d.tables[t].y1 + 1.2 * h);
        for (const o of all) if (o !== c) {
          if (o.x0 >= c.x1 - 0.2 * em && o.y0 < c.y1 - 0.2 * h && o.y1 > c.y0 + 0.2 * h) x = Math.min(x, o.x0 - 0.5 * em);
        }
        for (const o of all) if (o !== c && o.y0 >= c.y1 - 0.4 * h && o.x0 < Math.max(c.x1, x) && o.x1 > c.x0) y = Math.min(y, o.y0);
        c.box = [c.x0, c.y0, Math.max(x, c.x1) - c.x0, Math.max(y, c.y1) - c.y0];
        // figures under one another keep their right edge, or their middle, where that is what they share
        if (num(c.en)) {
          const near = cells.filter((o) => num(o.en) && o.x0 < c.x1 && o.x1 > c.x0), sp = (f) => { const v = near.map(f); return Math.max(...v) - Math.min(...v); };
          if (near.length > 2) { const l = sp((o) => o.x0), m = sp((o) => (o.x0 + o.x1) / 2), r = sp((o) => o.x1); if (r < 0.3 * em && r < l - 0.2 * em) c.al = 'r'; else if (m < 0.4 * em && m < l - 0.2 * em) c.al = 'c'; }
        }
      }
      for (const q of Z) {
        const out = [];
        for (const c of cells) if (c.q === q) {
          const s = { ...c.s, id: c.k ? `${c.s.id}x${c.k}` : c.s.id, en: c.en, zh: c.zh, rects: c.rects, cell: 1, tb: t, box: c.box };
          if (c.al) s.al = c.al;
          if (c.zh !== c.s.zh) { delete s.g; delete s.em; }
          delete s.nl;
          if (out.length && Math.abs(out.at(-1).rects.at(-1)[1] - c.y0) > 0.4 * h) s.nl = 1;                    // (as a list, app.js renderList: a row on a line)
          out.push(s);
        }
        d.paras[q.i] = out;
      }
    }
    return d;
  }
  return { page, pieces, share, wide, words(g) { WORDS = g || {}; }, ready: null };
})();
if (typeof window !== 'undefined') {
  window.Tables = Tables;
  Tables.ready = fetch('data/glossary.json').then((r) => (r.ok ? r.json() : {})).then(Tables.words, () => {});
}
