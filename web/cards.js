// Words written on cards (生词卡), in the reader; the box they are kept in, and where they are asked again, stands in the study (cardbox.js).
//
// A catalogue card of the 1880s: ruled, a red line under its head, a hole at the foot for the rod of its drawer. On it the word as it is looked
// up, what it is in the sentence read, the sentence with the word underlined, its translation, and the page. Two ways to one: from the
// dictionary's card (dict.js: 记成卡片), all filled in; or from a sentence picked out, in any book (W, or the bar's card): one presses the word in
// the sentence and writes what it means. It comes up from the desk's edge, and goes down to the box when it is written.
// Kept by the server (wordcards.py: /api/cards), a word once.
window.Cards = (() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const face = /[?&]face=/.test(location.search);
  let list = null, today = '', card = null, now = null, timer = 0;   // (now: what the card on the desk says, and its id once it is kept)
  const ask = async (path, method, body) => { const r = await fetch(`api/${path}`, body ? { method, body: JSON.stringify(body) } : { method: method || 'GET' }); if (!r.ok) throw new Error(`${path}: ${r.status}`); return r.json(); };
  const load = async () => { const d = await ask('cards'); list = d.cards; today = d.today; return list; };
  const due = () => (list || []).filter((c) => c.due <= today);
  const changed = () => document.dispatchEvent(new CustomEvent('cardschange'));

  // ---- pure: a sentence's words, as pressed one by one; the days till a card is asked, in words
  const LETTER = /[\p{L}\p{M}]+(?:['’\-‐][\p{L}\p{M}]+)*['’]?/gu;
  function wordsOf(text) {                              // -> [{ t, word: is it one }], together the text
    const out = []; let at = 0;
    for (const m of text.matchAll(LETTER)) { if (m.index > at) out.push({ t: text.slice(at, m.index) }); out.push({ t: m[0], word: true }); at = m.index + m[0].length; }
    if (at < text.length) out.push({ t: text.slice(at) });
    return out;
  }
  // (an article, a preposition run together with its noun by an apostrophe: l'eau, d’une: the noun is what one learns)
  const bare = (w) => w.replace(/^(?:[cdjlmnst]|qu|jusqu|lorsqu|puisqu|quoiqu)['’](?=\p{L})/iu, '').replace(/['’]$/, '');
  // (a long sentence cut short about the word it is kept for, from the start of a clause where there is one near)
  function excerpt(text, w, max = 185) {
    const at = w ? text.indexOf(w) : -1;
    if (text.length <= max || at < 0 || at + w.length <= max - 20) return text;
    const from = Math.max(0, at - Math.round(max * .45)), cut = text.slice(from, at).search(/(?<=[,;:.!?–—»«„“”] )\S/u);
    const start = cut >= 0 ? from + cut : from + Math.max(0, text.slice(from, at).search(/(?<= )\S/u));
    return `… ${text.slice(start)}`;
  }
  function when(day, from) {
    const n = Math.round((Date.parse(day) - Date.parse(from)) / 864e5);
    return n <= 0 ? '今天' : n === 1 ? '明天' : n === 2 ? '后天' : n < 60 ? `${n} 天后` : `${Math.round(n / 30)} 个月后`;
  }

  // ---- the card
  function build() {
    card = el('aside'); card.id = 'wordCard'; card.hidden = true;
    card.innerHTML = `<div class="wc-head"><span class="wc-word" lang="de"></span><span class="wc-as"></span></div>
      <input class="wc-zh" maxlength="200" placeholder="什么意思" autocomplete="off" spellcheck="false">
      <p class="wc-de"></p><p class="wc-tr"></p>
      <div class="wc-foot"><span class="wc-src"></span><span class="wc-say"></span></div>
      <div class="wc-btns"><button data-a="drop">扔掉</button><button data-a="keep">放进匣子</button></div><i class="wc-hole"></i>`;
    document.body.append(card);
    card.querySelector('[data-a=drop]').onclick = drop;
    card.querySelector('[data-a=keep]').onclick = keep;
    card.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); if (now?.id) away(); else drop(); } else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); keep(); }
    });
    card.addEventListener('pointerenter', () => clearTimeout(timer));
    card.addEventListener('pointerleave', () => { if (now?.id && !card.contains(document.activeElement)) leaveIn(1600); });
  }
  const part = (c) => card.querySelector(`.wc-${c}`);
  function fill() {
    part('word').textContent = now.lemma || '';
    part('word').classList.toggle('none', !now.lemma);
    if (!now.lemma) part('word').textContent = '点句子里的一个词';
    part('as').textContent = now.w && now.lemma && now.w.toLowerCase() !== now.lemma.toLowerCase() ? `原文作 ${now.w}` : '';
    part('zh').value = now.zh || '';
    part('tr').textContent = now.tr || '';
    part('src').textContent = [now.name, now.page && `第 ${now.page} 页`].filter(Boolean).join(' · ');
    part('say').textContent = now.say || '';
    const p = part('de');
    p.replaceChildren(...wordsOf(now.id ? excerpt(now.de || '', now.w) : now.de || '').map((x) => {
      if (!x.word) return document.createTextNode(x.t);
      const b = el(now.id ? 'span' : 'button', 'wc-w', x.t);
      if (now.at === x || (!now.at && now.w && x.t === now.w)) b.classList.add('on');
      if (!now.id) b.onclick = () => { for (const o of p.querySelectorAll('.on')) o.classList.remove('on'); b.classList.add('on'); pick(x.t); };
      return b;
    }));
    card.classList.toggle('kept', !!now.id);
  }
  // (its lemma, where the book knows it: tools/novel)
  function pick(t) {
    const w = now.words?.find((x) => x.t === t) || now.words?.find((x) => x.t === bare(t));
    now.w = bare(t); now.lemma = w?.l || now.w;
    part('word').textContent = now.lemma; part('word').classList.remove('none');
    part('as').textContent = now.w.toLowerCase() !== now.lemma.toLowerCase() ? `原文作 ${now.w}` : '';
    const old = (list || []).find((c) => c.lemma.toLowerCase() === now.lemma.toLowerCase());
    part('say').textContent = old ? `已有这张，在第 ${old.box} 格` : '';
    part('zh').focus();
  }
  // where it covers none of what is read: on the desk right of the book, or over it, or under it; with room nowhere, at the window's foot
  function place() {
    const W = 392, H = 240, rs = [...document.querySelectorAll('#main .sheet:not(.blank)')].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.bottom > 0 && r.top < innerHeight);
    const end = document.body.classList.contains('drawer-open') ? $('drawer')?.getBoundingClientRect().left || innerWidth : innerWidth;
    const right = Math.max(0, ...rs.map((r) => r.right)), top = Math.min(innerHeight, ...rs.map((r) => r.top)), foot = Math.max(0, ...rs.map((r) => r.bottom));
    const over = top + .05 * (rs[0]?.height || 0) >= H + 22, x = end - right >= W + 34 ? (right + end - W) / 2 : Math.min(end - W - 22, right - W + 10);
    const y = end - right >= W + 34 ? innerHeight - H - 60 : over ? Math.max(8, (top - H) / 2 - 12) : innerHeight - foot >= H + 60 ? foot + 24 : innerHeight - H - 42;
    card.classList.toggle('top', y < innerHeight / 2 - H / 2);
    Object.assign(card.style, { left: `${Math.max(12, x)}px`, top: `${y}px` });
  }
  // up onto the desk
  function show() {
    if (!card) build();
    clearTimeout(timer);
    fill();
    if (card.hidden || card.classList.contains('away')) place();
    if (card.hidden) { card.hidden = false; card.classList.remove('away'); card.classList.add('below'); card.getBoundingClientRect(); requestAnimationFrame(() => card.classList.remove('below')); }
    else card.classList.remove('away');
  }
  function away() {
    clearTimeout(timer);
    if (!card || card.hidden) return;
    if (card.contains(document.activeElement)) document.activeElement.blur();
    now = null;
    card.classList.add('away');
    timer = setTimeout(() => { if (card.classList.contains('away')) { card.hidden = true; card.classList.remove('away'); } }, 520);
  }
  const leaveIn = (ms) => { clearTimeout(timer); timer = setTimeout(away, ms); };
  const tell = (c, fresh) => (fresh ? `${when(c.due, today)}问 · 匣里 ${list.length} 张` : c.box > 5 ? '已有这张，记熟了' : `已有这张，在第 ${c.box} 格，${when(c.due, today)}问`);

  async function send() {
    if (!list) await load();
    const { w, lemma, zh, de, tr, book, page, sid } = now;
    const { card: c, new: fresh } = await ask('cards', 'POST', { w, lemma, zh, de, tr, book, page, sid });
    if (fresh) list.push(c);
    return [c, fresh];
  }
  // from the dictionary (d: the 'wordlookup' of app.js): kept at once, and shown as it is kept
  async function word(d) {
    now = { w: d.word, lemma: d.lemma || d.word, zh: d.zh.join('…'), de: d.sentence.de, tr: d.sentence.zh, book: d.book, page: d.page, sid: d.sid, name: nameOf(d.book) };
    const mine = now;
    try {
      const [c, fresh] = await send();
      if (now !== mine) return;
      Object.assign(now, fresh ? { id: c.id } : { ...c, name: nameOf(c.book) }, { say: tell(c, fresh) });
      show(); leaveIn(4200); if (fresh) changed();
    } catch (e) { if (now === mine) { now.say = '没有写成：服务器没有应'; show(); leaveIn(4200); } }
  }
  // from a sentence picked out: which word, one says
  async function sentence(f = S.sel[0]) {
    const s = f && S.sent.get(f);
    if (!s?.en) return false;
    now = { de: s.en, tr: zhOut(s.zh || ''), book: S.book.id, page: parseInt(f, 10), sid: String(s.id), name: nameOf(S.book.id), words: s.w };
    show();
    if (!list) load().catch(() => {});
    return true;
  }
  async function keep() {
    if (!now) return;
    const zh = part('zh').value.trim();
    if (now.id) {                                        // (written on again)
      const c = list.find((x) => x.id === now.id);
      if (c && zh !== c.zh) { Object.assign(c, await ask(`cards/${now.id}`, 'PUT', { zh }).catch(() => c)); changed(); }
      away(); return;
    }
    if (!now.lemma) { card.classList.remove('which'); card.getBoundingClientRect(); card.classList.add('which'); return; }   // (the sentence's words shown to be pressed)
    now.zh = zh;
    const mine = now;
    try {
      const [c, fresh] = await send();
      if (now !== mine) return;
      Object.assign(now, { id: c.id, say: tell(c, fresh) }); if (!fresh) now.zh = c.zh || zh;
      fill(); part('zh').blur(); leaveIn(1500); if (fresh) changed();
    } catch (e) { part('say').textContent = '没有写成：服务器没有应'; }
  }
  async function drop() {
    const id = now?.id;
    away();
    if (id) await dropped(id);
  }
  // (a card taken out for good; -> was it)
  async function dropped(id) {
    const done = await ask(`cards/${id}`, 'DELETE').then(() => true, () => false);
    if (done) { list = (list || []).filter((c) => c.id !== id); changed(); }
    return done;
  }
  const nameOf = (id) => { const b = S.books?.find((x) => x.id === id); return b ? ((typeof titleBoth === 'function' && titleBoth(b.title).zh) || b.title).replace(/\s*[·(]\s*(EPUB|PDF)\)?$/i, '') : ''; };
  if (!face) {
    const bar = $('npCard');
    if (bar) bar.onclick = () => sentence();
  }
  return { word, sentence, away, load, due, list: () => list, today: () => today, wordsOf, bare, when, excerpt, nameOf, drop: dropped, open: () => !!card && !card.hidden && !card.classList.contains('away'),
    answer: async (id, ok) => { const c = await ask(`cards/${id}`, 'PUT', { ok }), i = list.findIndex((x) => x.id === id); if (i >= 0) list[i] = c; changed(); return c; } };
})();
