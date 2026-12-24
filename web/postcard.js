// A sentence written on a Correspondenz-Karte (通信卡), and saved as a picture.
//
// The first postcard of all, the Austro-Hungarian post's of 1869: buff card, 122 x 85 mm; the address on its face, the other side to write on.
// From a sentence picked out (K, or the bar's card): it slides up from the desk's edge over the book, its written side up; a press on it turns
// it over to the face. There a name may be written (kept on this card only: not stored, not sent).
// The face is a scan of a real card, posted at Linz in 1870 and stamped again at Vienna; the address written on it then is taken off (assets/postcard/,
// tools/study_assets/build_postcard.py: nothing drawn), and the back is of its paper.
// What is on the screen and what is saved are one: both painted by paintFront and paintBack, laid out in the card's own units.
window.Postcard = (() => {
  const CW = 1464, CH = 1020;                           // the card at 12 px a millimetre: the units of all below
  const GAP = 24;                                        // between face and back in the saved picture
  const INK = 'rgba(48, 30, 18, .94)';
  const LATIN = '"Snell Roundhand", "Xingkai SC", "HanziPen SC", cursive', HAN = '"Xingkai SC", "HanziPen SC", "Kaiti SC", cursive';
  const BOX = { x: 96, y: 168, w: CW - 192, h: 690 };    // where the sentence goes, on the back
  const TO = { x: 262, y: 470, w: 1030, size: 72 };      // the name, on the face: on the line after "An"

  // ---- pure: the date as written, a file's name, lines broken, the size chosen
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const dateLabel = (d) => `${d.getDate()}. ${ROMAN[d.getMonth()]}. ${d.getFullYear()}`;
  function cleanName(s) {
    const t = String(s || '').replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '');
    return [...t].slice(0, 80).join('').trim() || '通信卡';
  }
  const fileName = (name, page) => `${cleanName(name)}-第${page}页.png`;
  const isHan = (s) => /[\u3400-\u9fff\uf900-\ufaff]/.test(s);
  // (what may not be parted: a character of Chinese is a word by itself; a mark that closes stays with what is before it, one that opens with what follows)
  const CLOSING = /^[,.;:!?%…、，。．；：？！”’」』）》】〉»“\]})—–-]+$/u, OPENING = /[“‘「『（《【〈«„(\[{]$/u;
  function atoms(text) {
    const raw = [];
    for (const m of String(text).matchAll(/(\s*)([\u2e80-\u2fff\u3040-\u9fff\uf900-\ufaff]|[，。！？；：、（）《》「」『』【】〈〉]|[“”‘’…—]+|[^\s\u2e80-\u9fff\uf900-\ufaff\uff00-\uff60“”‘’…—]+|[\uff00-\uff60]|\S)/gu)) raw.push({ t: m[2], sp: !!m[1] });
    const han = isHan(text), out = [];
    let pre = null;
    for (const a of raw) {
      // (a quote of either kind: by what stands about it; „so“ closes with the German “, the Chinese one opens with it)
      const opens = a.t !== '“' ? OPENING.test(a.t) : han || a.sp || !out.length;
      if (pre) { pre.t += (a.sp ? ' ' : '') + a.t; if (opens) continue; out.push(pre); pre = null; continue; }
      if (opens) { pre = { ...a }; continue; }
      const last = out[out.length - 1];
      if (last && CLOSING.test(a.t) && (!a.sp || /^[»!?;:—–]+$/u.test(a.t))) { last.t += (a.sp ? '\u00a0' : '') + a.t; continue; }
      out.push({ ...a });
    }
    if (pre) out.push(pre);
    return out;
  }
  // -> lines no wider than max, by measure(string); a word wider than a line is cut
  function breakLines(text, max, measure) {
    const lines = [];
    let line = '';
    for (const a of atoms(text)) {
      const next = line ? line + (a.sp ? ' ' : '') + a.t : a.t;
      if (measure(next) <= max) { line = next; continue; }
      if (line) lines.push(line);
      line = a.t;
      while (measure(line) > max && [...line].length > 1) {
        const c = [...line]; let n = c.length - 1;
        while (n > 1 && measure(`${c.slice(0, n).join('')}-`) > max) n--;
        lines.push(`${c.slice(0, n).join('')}-`); line = c.slice(n).join('');
      }
    }
    if (line) lines.push(line);
    return lines;
  }
  const style = (text) => (isHan(text) ? { family: HAN, k: 1, lead: 1.42 } : { family: `${LATIN}`, k: 1.08, lead: 1.2, weight: 'bold ' });
  const fontOf = (s, size) => `${s.weight || ''}${Math.round(size * s.k)}px ${s.family}`;
  // The largest size at which these texts fit the box, from max down to min (measure(string, font) -> width); null: at none
  function fit(texts, box, measure, max = 76, min = 36) {
    for (let size = max; size >= min; size -= 2) {
      const parts = texts.map((t) => {
        const s = style(t), font = fontOf(s, size);
        return { font, step: size * s.k * s.lead, lines: breakLines(t, box.w, (x) => measure(x, font)) };
      });
      const gap = size * .55, h = parts.reduce((n, p) => n + p.lines.length * p.step, 0) + gap * (parts.length - 1);
      if (h <= box.h) return { size, parts, gap, h };
    }
    return null;
  }
  // -> the back laid out: { fits: {both, en, zh}, mode, cut, texts: [{ t, x, y, font, align }] }
  function layout(d, want, measure) {
    const all = { both: [d.en, d.zh], en: [d.en], zh: [d.zh] }, got = {}, fits = {};
    for (const m of ['both', 'en', 'zh']) {
      got[m] = all[m].every(Boolean) ? fit(all[m], BOX, measure, 76, m === 'both' ? 36 : 30) : null;
      fits[m] = !!got[m];
    }
    const mode = want && all[want].every(Boolean) && (want !== 'both' || fits.both) ? want : fits.both ? 'both' : fits.en || !d.zh ? 'en' : fits.zh ? 'zh' : 'en';
    let f = got[mode], cut = false;
    if (!f) {                                            // (too long even alone: as much as goes, and said so)
      const words = atoms(all[mode][0]);
      for (let n = words.length - 1; n > 0 && !f; n -= Math.max(1, words.length >> 6)) f = fit([`${words.slice(0, n).map((a, i) => (i && a.sp ? ' ' : '') + a.t).join('')}……`], BOX, measure, 30, 30);
      cut = true;
    }
    const texts = [{ t: dateLabel(d.date), x: BOX.x, y: 128, font: fontOf(style('a'), 46), align: 'left' }];
    let y = BOX.y + Math.max(0, (BOX.h - f.h) * .4);
    for (const p of f.parts) {
      for (const t of p.lines) { texts.push({ t, x: BOX.x, y: y + p.step * .74, font: p.font, align: 'left' }); y += p.step; }
      y += f.gap;
    }
    const sign = (n) => `——《${n}》第 ${d.page} 页`, font = `46px ${HAN}`;
    let name = [...String(d.name || '').replace(/^《|》$/g, '')];
    while (name.length > 4 && measure(sign(name.join('')), font) > BOX.w) name = [...name.slice(0, -2), '…'];
    texts.push({ t: sign(name.join('')), x: CW - BOX.x, y: CH - 68, font, align: 'right' });
    return { fits, mode, cut, texts };
  }

  // ---- the painting: the same for the screen and the picture (scale: canvas px to a unit of the card)
  const art = { paper: null, front: null };
  function ground(ctx, img) {
    if (img) ctx.drawImage(img, 0, 0, CW, CH); else { ctx.fillStyle = '#e6c9a4'; ctx.fillRect(0, 0, CW, CH); }
  }
  function paintBack(ctx, scale, lay) {
    ctx.save(); ctx.scale(scale, scale);
    ground(ctx, art.paper);
    ctx.globalCompositeOperation = 'multiply';           // (the paper's grain through the ink)
    ctx.fillStyle = INK; ctx.textBaseline = 'alphabetic';
    for (const t of lay.texts) { ctx.font = t.font; ctx.textAlign = t.align; ctx.fillText(t.t, t.x, t.y); }
    ctx.restore();
  }
  function paintFront(ctx, scale, d) {
    ctx.save(); ctx.scale(scale, scale);
    ground(ctx, art.front || art.paper);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = INK; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    if (d.to) {
      const s = style(d.to);
      let size = TO.size;
      do ctx.font = fontOf(s, size); while (ctx.measureText(d.to).width > TO.w && (size -= 2) > 24);
      ctx.fillText(d.to, TO.x, TO.y, TO.w);
    }
    ctx.restore();
  }

  // ---- the card on the screen
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let card = null, now = null, lay = null, timer = 0, gen = 0, side = 0, angle = 0, turning = 0, meter = null;
  const measure = (t, font) => { meter ||= document.createElement('canvas').getContext('2d'); meter.font = font; return meter.measureText(t).width; };
  const part = (c) => card.querySelector(`.pc-${c}`);

  // (the pictures, and the hands, only when a card is first asked for)
  async function load() {
    const img = async (name) => { if (art[name]) return; const i = new Image(); i.src = `assets/postcard/${name}.jpg`; try { await i.decode(); art[name] = i; } catch { /* the face left blank */ } };
    await Promise.all([img('paper'), img('front'), ...['bold 60px "Snell Roundhand"', '60px "Xingkai SC"'].map((f) => document.fonts.load(f).catch(() => {}))]);
  }
  function build() {
    card = el('aside'); card.id = 'postCard'; card.hidden = true;
    card.innerHTML = `<i class="pc-shadow"></i>
      <div class="pc-turn"><i class="pc-edge l"></i><i class="pc-edge r"></i>
        <div class="pc-face back" title="翻到正面"><canvas></canvas></div>
        <div class="pc-face front" title="翻到背面"><canvas></canvas><input class="pc-to" maxlength="40" placeholder="收信人" autocomplete="off" spellcheck="false" aria-label="收信人"></div>
      </div>
      <div class="pc-under"><div class="pc-modes pc-btns"><button data-m="en">原文</button><button data-m="zh">译文</button><button data-m="both">两者</button></div>
        <span class="pc-say"></span><div class="pc-btns"><button data-a="save">存成图片</button><button data-a="copy">拷贝</button><button data-a="away">收起</button></div></div>`;
    document.body.append(card);
    for (const f of card.querySelectorAll('.pc-face canvas')) f.onclick = turn;
    for (const b of card.querySelectorAll('[data-m]')) b.onclick = () => { lay = layout(now, b.dataset.m, measure); paint(); };
    card.querySelector('[data-a=save]').onclick = save;
    card.querySelector('[data-a=copy]').onclick = copy;
    card.querySelector('[data-a=away]').onclick = away;
    const to = part('to');
    to.addEventListener('input', () => { now.to = to.value; paintSide(1); });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); away(); } else if (e.target === to) { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing) to.blur(); }
    });
    document.addEventListener('pointerdown', (e) => { if (open() && !card.contains(e.target)) away(); }, true);
    addEventListener('resize', () => { if (open()) { place(); paint(); } });
  }
  function paintSide(n) {
    const c = card.querySelectorAll('.pc-face canvas')[n], w = Math.round(card.offsetWidth * devicePixelRatio), h = Math.round(w * CH / CW);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    if (n) paintFront(c.getContext('2d'), w / CW, now); else paintBack(c.getContext('2d'), w / CW, lay);
  }
  function paint() {
    paintSide(0); paintSide(1);
    for (const b of card.querySelectorAll('[data-m]')) {
      const m = b.dataset.m;
      b.disabled = m === 'both' ? !lay.fits.both : !now[m];
      b.title = m === 'both' && !lay.fits.both && now.zh ? '太长，两样写不下' : '';
      b.classList.toggle('on', m === lay.mode);
    }
    part('say').textContent = lay.cut ? '太长，只写得下前面一段' : '';
  }
  // over the middle of the book; smaller in a small window; its buttons clear of the sentence's bar at the foot
  function place() {
    const bar = $('notePop'), br = bar && !bar.hidden && !bar.classList.contains('beside') ? bar.getBoundingClientRect() : null;
    const foot = br && br.height && br.top > innerHeight / 2 ? br.top - 4 : innerHeight;
    const W = Math.round(Math.max(280, Math.min(560, innerWidth - 40, (foot - 66) * CW / CH))), H = Math.round(W * CH / CW);
    const rs = [...document.querySelectorAll('#main .sheet:not(.blank)')].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.bottom > 0 && r.top < innerHeight);
    const cx = rs.length ? (Math.min(...rs.map((r) => r.left)) + Math.max(...rs.map((r) => r.right))) / 2 : innerWidth / 2;
    const cy = rs.length ? (Math.max(0, Math.min(...rs.map((r) => r.top))) + Math.min(innerHeight, Math.max(...rs.map((r) => r.bottom)))) / 2 : innerHeight / 2;
    const x = Math.round(Math.max(12, Math.min(innerWidth - W - 12, cx - W / 2))), y = Math.round(Math.max(10, Math.min(foot - H - 46, cy - H / 2 - 20)));
    Object.assign(card.style, { left: `${x}px`, top: `${y}px`, width: `${W}px`, height: `${H}px` });
    card.style.setProperty('--drop', `${innerHeight - y + 70}px`);
    card.style.setProperty('--u', `${W / CW}px`);        // (a unit of the card, for the name's box)
    const to = part('to');
    Object.assign(to.style, { left: `${TO.x * W / CW}px`, top: `${(TO.y - TO.size) * W / CW}px`, width: `${TO.w * W / CW}px`, height: `${TO.size * 1.3 * W / CW}px`, fontSize: `${TO.size * W / CW}px` });
  }

  // turned over about its own middle: lifted as it goes, its shadow narrowing with it
  function pose(a) {
    angle = a;
    const t = a / 180, lift = Math.sin(Math.PI * t), cos = Math.abs(Math.cos(Math.PI * t));
    part('turn').style.transform = `translateZ(${90 * lift}px) rotateY(${a}deg)`;
    part('shadow').style.transform = `translate(${10 * lift}px, ${26 * lift}px) scale(${Math.max(.03, cos) * (1 + .04 * lift)}, ${1 + .05 * lift})`;
    part('shadow').style.opacity = String(1 - .3 * lift);
  }
  function turn() {
    if (!open()) return;
    side ^= 1;
    card.classList.toggle('faced', !!side);
    if (!side && card.contains(document.activeElement)) document.activeElement.blur();
    cancelAnimationFrame(turning);
    const from = angle, to = side * 180, T = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 780 * Math.abs(to - from) / 180, t0 = performance.now();
    const step = (t) => {
      const k = T ? Math.min(1, Math.max(0, (t - t0) / T)) : 1, e = k < .5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2;
      pose(from + (to - from) * e);
      if (k < 1) turning = requestAnimationFrame(step);
    };
    turning = requestAnimationFrame(step);
  }

  const open = () => !!card && !card.hidden && !card.classList.contains('away');
  // up from the desk's edge
  async function show(d) {
    const mine = ++gen;
    if (!card) build();
    await load();
    if (mine !== gen) return;
    if (open()) {
      if (now.fid === d.fid && now.book === d.book) return;
      away(); gen = mine; await sleep(440);              // (the one lying there goes down first)
      if (mine !== gen) return;
    }
    const again = !card.hidden && now?.fid === d.fid && now?.book === d.book;   // (called back on its way down)
    clearTimeout(timer);
    if (!again) {
      now = d; side = 0; card.classList.remove('faced'); cancelAnimationFrame(turning);
      part('to').value = '';
      card.hidden = false; card.classList.add('below'); card.classList.remove('away');
    }
    card.hidden = false;
    place();
    if (!again) { lay = layout(now, '', measure); pose(0); }
    paint();
    card.getBoundingClientRect();
    requestAnimationFrame(() => requestAnimationFrame(() => card.classList.remove('below', 'away')));
  }
  function away() {
    gen++;
    if (!open()) return;
    if (card.contains(document.activeElement)) document.activeElement.blur();
    card.classList.add('away');
    clearTimeout(timer);
    timer = setTimeout(() => { if (card.classList.contains('away')) { card.hidden = true; card.classList.remove('away', 'below'); } }, 620);
  }
  // from a sentence picked out
  function sentence(f = S.sel[0]) {
    const s = f && S.sent.get(f);
    if (!s?.en) return false;
    window.Cards?.away(); window.Dict?.close();
    show({ fid: f, book: S.book.id, en: s.en, zh: zhOut(s.zh || ''), name: window.Cards?.nameOf(S.book.id) || '', page: parseInt(f, 10), date: new Date(), to: '' });
    return true;
  }

  // ---- the picture: the face above, the written side below
  function picture() {
    const c = el('canvas'); c.width = CW; c.height = CH * 2 + GAP;
    const ctx = c.getContext('2d');
    paintFront(ctx, 1, now);
    ctx.translate(0, CH + GAP);
    paintBack(ctx, 1, lay);
    return c;
  }
  const blob = () => new Promise((ok, no) => picture().toBlob((b) => (b ? ok(b) : no(new Error('toBlob'))), 'image/png'));
  async function save() {
    const name = fileName(now.name, now.page);
    try {
      const a = el('a'); a.href = URL.createObjectURL(await blob()); a.download = name;
      card.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      part('say').textContent = '已存到下载';
    } catch { part('say').textContent = '没有存成'; }
  }
  async function copy() {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob() })]);   // (the promise itself: asked while the press still counts)
      part('say').textContent = '已拷贝';
    } catch { part('say').textContent = '拷贝不了，请用“存成图片”'; }
  }
  if (typeof document !== 'undefined' && !/[?&]face=/.test(location.search) && $('npPost')) $('npPost').onclick = () => sentence();
  return { sentence, away, open, turn, dateLabel, cleanName, fileName, atoms, breakLines, fit, layout, paintBack, paintFront, picture: () => now && picture(), state: () => ({ side, angle, lay, now }) };
})();
