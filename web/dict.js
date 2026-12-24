// A word of a novel clicked on the page (tools/novel), looked up: 德语助手's own small dictionary page
// (the one its browser extension shows) in a card beside the book. It comes from www.godic.net when
// a word is clicked, so that word goes there (nothing else does: no sentence, no book, no referrer).
// Its full entry and conjugation pages refuse to be framed: they open in a tab of their own.
window.Dict = (() => {
  const BASE = 'https://www.godic.net/dicts';
  let card = null, frame = null, now = null, loads = 0;

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };

  function build() {
    card = el('div', 'pop'); card.id = 'dictCard'; card.hidden = true;
    const head = el('div', 'dict-head');
    const bar = el('div', 'dict-bar');
    const link = (label, tip, url) => {
      const a = el('a', 'dict-link', label);
      a.title = tip; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.dataset.url = url;
      return a;
    };
    const back = el('button', 'dict-back', '返回'), shut = el('button', 'dict-shut', '×');
    back.title = '回到这个词'; back.onclick = () => load(now.asked);
    shut.title = '收起（Esc）'; shut.onclick = () => close();
    const note = el('button', 'dict-note', '记成卡片');
    note.title = '写一张生词卡，放进书房的卡片匣，明天起隔些日子再问'; note.onclick = () => window.Cards?.word(now.d);
    bar.append(back, note, link('变位', '动词变位（新标签页）', 'cg'), link('完整词条', '德语助手网页版（新标签页）', 'de'), shut);
    head.append(el('div', 'dict-word'), el('button', 'dict-form'), el('div', 'dict-here'), bar);
    head.querySelector('.dict-form').onclick = () => load(now.asked === now.lemma ? now.word : now.lemma);
    card.append(head);
    document.body.append(card);
  }

  // (a new frame each time: no history of its own to go back through, and a clean count of loads)
  function load(word) {
    now.asked = word; loads = 0;
    const f = el('iframe', 'dict-page');
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms');
    f.setAttribute('referrerpolicy', 'no-referrer');
    f.title = `德语助手：${word}`;
    // a second load: a link was followed inside (another word's card): 返回 goes back to this one
    f.onload = () => { if (f === frame && ++loads > 1) card.classList.add('gone'); };
    f.src = `${BASE}/MiniDictSearch2?word=${encodeURIComponent(word)}`;
    if (frame) frame.replaceWith(f); else card.append(f);
    frame = f;
    card.classList.remove('gone');
    card.querySelector('.dict-word').textContent = word;
    const form = card.querySelector('.dict-form');
    form.hidden = now.word === now.lemma;
    form.textContent = word === now.lemma ? `按原文“${now.word}”查` : `按原形“${now.lemma}”查`;
    for (const a of card.querySelectorAll('.dict-link')) a.href = a.dataset.url === 'cg'
      ? `${BASE}/cg/${encodeURIComponent(word)}?forcecg=true` : `${BASE}/de/${encodeURIComponent(word)}`;
  }

  // where it covers none of what is being read: on the desk or the margin left of the print, or
  // right of it; with no room there, under or over the sentence, on the translation's side first
  function room({ rect, keep, left, right }) {
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const W = 400, H = Math.min(660, innerHeight - 72), y = clamp((rect?.top ?? innerHeight / 3) - 150, 56, innerHeight - H - 12);
    if (left - 20 >= 300) { const w = Math.min(W, left - 20); return { x: left - 10 - w, y, w, h: H }; }
    if (innerWidth - right - 20 >= 300) { const w = Math.min(W, innerWidth - right - 20); return { x: right + 10, y, w, h: H }; }
    const w = Math.min(W, innerWidth - 16);
    // (what of it is in the window: laid one above the other, the translation of a line read at the top is far below it)
    for (const set of [keep.zh, keep.de].map((s) => s.filter((r) => r.bottom > 56 && r.top < innerHeight - 20))) {
      if (!set.length) continue;
      const l = Math.min(...set.map((r) => r.left)), r = Math.max(...set.map((r) => r.right));
      const t = Math.min(...set.map((r) => r.top)), b = Math.max(...set.map((r) => r.bottom));
      const x = clamp((l + r) / 2 - w / 2, 8, innerWidth - w - 8), under = innerHeight - b - 88, over = t - 68;   // (under: above the bar of the picked sentence)
      if (under >= 300) return { x, y: b + 12, w, h: Math.min(H, under) };
      if (over >= 300) return { x, y: t - 12 - Math.min(H, over), w, h: Math.min(H, over) };
    }
    return { x: innerWidth - w - 8, y: 56, w, h: H };
  }

  // does the card lie on any of these?
  function covers(rects) {
    const c = card.getBoundingClientRect();
    return rects.some((r) => r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top);
  }

  function show(d) {
    const { word, lemma, zh, keep } = d;
    if (!card) build();
    now = { word, lemma: lemma || word, d };
    card.querySelector('.dict-here').textContent = zh.length ? `这一句里译作：${zh.join('…')}` : '';
    // (open and clear of the new sentence: it stays where it lies, the word changes)
    if (card.hidden || covers([...keep.de, ...keep.zh])) {
      const q = room(d);
      Object.assign(card.style, { left: `${q.x}px`, top: `${q.y}px`, width: `${q.w}px`, height: `${q.h}px` });
    }
    card.hidden = false;
    load(now.lemma);
  }

  function close() {
    if (!card || card.hidden) return false;
    card.hidden = true;
    frame?.remove(); frame = null;                   // (nothing left playing or loading)
    unlook();                                        // (app.js: the ring of the word looked up)
    return true;
  }

  document.addEventListener('wordlookup', (e) => show(e.detail));
  // pressed anywhere else of the reader (the pages' own frames tell app.js instead)
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('#dictCard, #wordCard')) close(); }, true);
  addEventListener('resize', () => close());
  return { close, open: () => !!card && !card.hidden };
})();
