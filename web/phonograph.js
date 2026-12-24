// The page read aloud (朗读): what the gramophone in the study plays (gramophone.js).
//
// L reads from the sentence picked out, or from the head of the page; L again holds the record and lets it go. It reads sentence by sentence,
// a line of blue pencil under the one being read, turns the page at its end and reads on; in the study too, with the book shut, and the book is
// then opened at the place. After a sentence its translation can be read as well.
// The voice is the Mac's own (speak.py: /api/speak), the next two sentences always had before they are wanted.
window.Phonograph = (() => {
  const RATES = [[.8, '慢'], [1, '常'], [1.2, '快']];
  const KEY = 'readAloud';                               // { rate, both }
  const REST = .22, PARA = .62;                          // seconds of quiet after a sentence, after a paragraph
  const HOLD = .34;                                      // seconds the record takes to stand still, and to run again

  // ---- pure: which language a text is in; what of a page is read
  const WORDS = {
    de: 'der die das und ist nicht ich ein eine einen einem einer zu den dem des mit sich auf er sie es von daß dass wie im am war hatte aber auch als bei nach noch nur oder so um wenn wir aus',
    fr: 'le la les et est une dans que qui pas des du il elle ne se pour sur vous nous je ce cette avec mais au aux son sa ses leur plus par on en un de',
    en: 'the and of to a is was that it he his with for as you not had in on at be by she her him they we this but from or an have which were are',
    it: 'il di che e la un per non è sono della del gli le una si con come ma lo i da al',
    es: 'el la de que y en los se no un por con las una su para es al lo como más pero del',
  };
  const LISTS = Object.entries(WORDS).map(([k, v]) => [k, new Set(v.split(' '))]);
  function votes(text) {
    const words = String(text).toLowerCase().match(/[\p{L}]+/gu) || [], out = {};
    for (const [k, list] of LISTS) out[k] = words.filter((w) => list.has(w)).length;
    out.de += (text.match(/[äöüßÄÖÜ]/g) || []).length * .5;
    out.fr += (text.match(/[éèêàçœùâîô]/g) || []).length * .4;
    return out;
  }
  const HAN = /[\u3400-\u9fff\uf900-\ufaff]/g;
  function script(text) {
    const n = (re) => (text.match(re) || []).length, letters = n(/\p{L}/gu) || 1;
    if (n(/[\u3040-\u30ff]/g) > .1 * letters) return 'ja';
    if (n(HAN) > .4 * letters) return 'zh';
    if (n(/[\u0400-\u04ff]/g) > .5 * letters) return 'ru';
    if (n(/[\u0370-\u03ff\u1f00-\u1fff]/g) > .5 * letters) return 'el';
    return null;
  }
  // the language of a text, or null (home: the page's, kept unless the sentence is plainly in another: a French saying in an English book)
  function langOf(text, home = null) {
    const s = script(String(text));
    if (s) return s;
    const v = votes(String(text)), best = Object.keys(v).reduce((a, b) => (v[b] > v[a] ? b : a));
    if (home) return best !== home && v[best] >= 3 && v[best] >= 2 * (v[home] || 0) + 1 ? best : home;
    return v[best] >= 1 ? best : null;
  }
  const sayable = (t) => /[\p{L}\p{N}]/u.test(t || '');
  // the sentences of a page in order, each with the quiet after it
  function listOf(paras, name = (id) => id) {
    const out = [];
    for (const para of paras || []) {
      const mine = para.filter((s) => sayable(s.en)).map((s) => ({ f: name(s.id), text: s.en, zh: sayable(s.zh) ? s.zh : '', rest: REST }));
      if (mine.length) mine.at(-1).rest = PARA;
      out.push(...mine);
    }
    return out;
  }

  // ---- what is being read
  const $ = (id) => document.getElementById(id);
  const kept = () => { try { return { rate: 1, both: false, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { rate: 1, both: false }; } };
  let pref = null, state = 'off', at = null, run = 0, loop = 0, turning = false, speed = 0, sounding = false;
  let ctx = null, out = null, src = null, over = null, holdT = 0;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch {} };
  const say = (t) => (typeof sayLine === 'function' ? sayLine(t) : null);
  const inStudy = () => !!window.BookAnim?.shelfOpen?.();

  // the horn: less of the deep and the high than the voice has, a little of its own in the middle
  function sound() {
    if (ctx) return;
    ctx = new AudioContext();
    const low = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 150, Q: .6 }), mid = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 1250, Q: .8, gain: 3.5 });
    const high = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 6200, Q: .5 });
    out = low; low.connect(mid).connect(high).connect(ctx.destination);
  }
  const had = new Map();                                 // what was asked of the server last: "lang rate text" -> its sound
  function voice(text, lang) {
    const key = `${lang} ${pref.rate} ${text}`;
    if (!had.has(key)) {
      had.set(key, fetch('api/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, lang, rate: pref.rate }) })
        .then(async (r) => (r.ok ? ctx.decodeAudioData(await r.arrayBuffer()) : { error: (await r.json().catch(() => ({}))).error || 'failed' }))
        .catch(() => ({ error: 'failed' })));
      while (had.size > 12) had.delete(had.keys().next().value);
    }
    return had.get(key);
  }
  // what is said for a sentence: itself, and its translation after it if that is wanted
  const parts = (it) => [[it.text, langOf(it.text, at.lang)], ...(pref.both && it.zh ? [[it.zh, 'zh']] : [])];

  // one sound to its end (cut short: over() ends the waiting)
  function play(buf) {
    return new Promise((done) => {
      over = done;
      src = new AudioBufferSourceNode(ctx, { buffer: buf });
      src.connect(out); src.onended = done; src.start();
    }).finally(() => { src = over = null; });
  }
  const quiet = (s) => play(new AudioBuffer({ length: Math.max(1, Math.round(s * ctx.sampleRate)), sampleRate: ctx.sampleRate }));
  function cut() {
    const s = src, o = over;
    if (s) { s.onended = null; try { s.stop(); } catch {} s.disconnect(); }
    o?.();
  }

  // a page of the book as it stands in the reader (taken from what was fetched ahead for the turn, and left there)
  async function pageOf(p) {
    const pre = S.prefetched?.get(`${S.book.id}/${p}`);
    const d = pre && await pre;
    if (d) return d;
    const r = await fetch(`data/${S.book.id}/p${String(p).padStart(3, '0')}.json`).catch(() => null);
    if (!r?.ok) return null;
    await Tables.ready;
    return Sane.page(await r.json());
  }
  async function load(ui) {
    const have = new Set(S.book.pages), list = [];
    for (const p of S.units[ui] || []) if (have.has(p)) list.push(...listOf((await pageOf(p))?.paras, (id) => fid(p, id)));
    return list;
  }
  const home = (list) => langOf(list.map((q) => q.text).join(' ')) || at?.lang || 'en';

  function mark(f) {
    if (S.said === f) return;
    S.said = f; paint();
    if (f && !inStudy() && !S.sel.length) seen(f);
  }
  // (a page longer than the window: the sentence brought into sight)
  function seen(f) {
    const b = S.boxes.get(f), sh = S.sheets.get(parseInt(f, 10)), pane = scroller();
    if (!b?.length || !sh || !pane || pane.scrollHeight <= pane.clientHeight + 4) return;
    const y = sh.offsetTop + b[0].y * S.k - pane.scrollTop, end = sh.offsetTop + (b.at(-1).y + b.at(-1).h) * S.k - pane.scrollTop;
    if (y < 40 || end > pane.clientHeight - 60) scrollPageTo(f);
  }

  // the page being read is the one lying open; in the study the book is shut, and is brought there when one is back
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function follow(token) {
    for (let n = 0; n < 60 && token === run && !inStudy(); n++) {
      if (S.ui === at.ui && S.turn.state === 'idle') return;
      if (S.ui !== at.ui && S.turn.state === 'idle' && !S.opening) {
        turning = true;
        try { await turnTo(at.ui); } finally { turning = false; }
        if (S.ui === at.ui) continue;
      }
      await wait(200);
    }
  }
  async function next(token) {
    for (let ui = at.ui + 1, n = 0; ui < S.units.length && n < 4; ui++, n++) {
      const list = at.ahead?.ui === ui ? await at.ahead.list : await load(ui);
      if (token !== run) return false;
      if (list.length) { Object.assign(at, { ui, list, i: 0, lang: home(list), ahead: null }); return true; }
    }
    return false;
  }
  // the two after this one, over the page's end too
  async function ahead() {
    const mine = at, want = at.list.slice(at.i + 1, at.i + 3);
    if (want.length < 2 && at.ui + 1 < S.units.length) {
      at.ahead ||= { ui: at.ui + 1, list: load(at.ui + 1).catch(() => []) };
      want.push(...(await at.ahead?.list || []).slice(0, 2 - want.length));
    }
    if (mine === at && state !== 'off') for (const it of want) for (const [t, l] of parts(it)) await voice(t, l);
  }

  async function read() {
    const token = loop = ++run;
    let missed = 0;
    cut();
    while (token === run) {
      if (S.book?.id !== at.book) return stop();
      const it = at.list[at.i];
      if (!it) {
        if (await next(token)) continue;
        if (token === run) { stop(); say('读到这里没有了'); }
        return;
      }
      await follow(token);
      if (token !== run) return;
      mark(it.f);
      const first = parts(it).map(([t, l]) => voice(t, l));
      ahead();
      for (const p of first) {
        const buf = await p;
        if (token !== run) return;
        if (buf.error) {
          had.clear();
          if (++missed < 3 && buf.error === 'failed') continue;
          stop();
          return say(buf.error === 'no voice' ? '这台 Mac 没有这种语言的语音，可在 系统设置 → 辅助功能 → 朗读内容 里下载' : '朗读的声音要不来，重新打开阅读器再试');
        }
        missed = 0; sounding = true; bar();
        await play(buf);
        if (token !== run) return;
      }
      await quiet(it.rest / pref.rate);
      if (token === run) at.i++;
    }
  }

  // the record set going, held, let go, taken off
  function turnTable(to) {
    speed = to;
    if (src) {
      const r = src.playbackRate, t = ctx.currentTime;
      r.cancelScheduledValues(t); r.setValueAtTime(Math.max(.05, r.value), t); r.linearRampToValueAtTime(Math.max(.05, to), t + HOLD);
    }
  }
  async function begin(f) {
    if (!S.book) return say('先从书架上取一本书');
    pref ||= kept();
    sound();
    clearTimeout(holdT); ctx.resume();
    const ui = S.ui, list = await load(ui);
    if (!list.length) { stop(); return say('这一页没有可以读的字'); }
    // (from the top of what is seen, where the page is longer than the window)
    const i = f ? Math.max(0, list.findIndex((q) => q.f === f)) : at?.book === S.book.id && at.ui === ui && at.left ? at.i : 0;
    cut(); run++;
    at = { book: S.book.id, ui, list, i, ahead: null };
    at.lang = home(list);
    state = 'on'; sounding = false; turnTable(1); bar(); told();
    read();
  }
  function hold() {
    if (state !== 'on') return;
    state = 'held'; turnTable(0); bar(); told();
    clearTimeout(holdT); holdT = setTimeout(() => ctx.suspend(), HOLD * 1000);
  }
  function go() {
    if (state !== 'held') return;
    clearTimeout(holdT);
    state = 'on'; ctx.resume(); turnTable(1); bar(); told();
    if (loop !== run) read();                              // (what it was at was cut short while it was held: another page, another pace)
  }
  function stop() {
    if (state === 'off') return false;
    state = 'off'; speed = 0; run++; cut(); sounding = false;
    if (at) { at.left = true; at.ahead = null; }           // (L again on this page: on from here)
    clearTimeout(holdT); ctx?.suspend();
    mark(null); bar(); told();
    return true;
  }
  // begun anew where it now is
  function again() {
    run++; cut();
    if (state === 'held') go(); else read();
  }
  // a sentence on or back (back from its middle: its own beginning first)
  function jump(d) {
    if (state === 'off') return;
    at.i = Math.max(0, at.i + d);
    again();
  }
  const told = () => document.dispatchEvent(new CustomEvent('phonograph', { detail: { state } }));

  // L, or the bar of a picked sentence: from that one; else held and let go
  function key() {
    const f = !inStudy() && S.sel[0];
    if (f) { pin(null); begin(f); } else if (state === 'on') hold(); else if (state === 'held') go(); else begin();
  }

  // ---- the small bar at the foot of the window while it reads
  let el = null, idleT = 0;
  function bar() {
    if (typeof document === 'undefined') return;
    if (state === 'off') { if (el) el.hidden = true; return; }
    if (!el) {
      el = Object.assign(document.createElement('div'), { id: 'phonoBar' });
      el.setAttribute('role', 'toolbar'); el.setAttribute('aria-label', '朗读');
      const ic = (n) => `<svg><use href="#i-${n}"/></svg>`;
      el.innerHTML = `<button data-a="back" class="icon" title="上一句">${ic('prev')}</button><button data-a="hold" class="icon primary"></button>`
        + `<button data-a="on" class="icon" title="下一句">${ic('next')}</button><span class="seg small">${RATES.map(([r, t]) => `<button data-r="${r}" title="${t === '常' ? '平常的快慢' : t === '慢' ? '慢一些' : '快一些'}">${t}</button>`).join('')}</span>`
        + `<span class="seg small"><button data-a="both" title="每句读完再读它的译文">译</button></span><button data-a="stop" class="icon" title="不读了（Esc）">${ic('x')}</button>`;
      el.onclick = (e) => {
        const b = e.target.closest('button'), a = b?.dataset.a;
        if (!b) return;
        b.blur();
        if (b.dataset.r) { pref.rate = +b.dataset.r; save(); bar(); again(); }
        else if (a === 'both') { pref.both = !pref.both; save(); bar(); }
        else if (a === 'hold') { if (state === 'on') hold(); else go(); }
        else if (a === 'stop') stop(); else jump(a === 'on' ? 1 : -1);
      };
      document.body.append(el);
      // (out of the way while the mouse is still)
      const show = () => { el.classList.remove('away'); clearTimeout(idleT); idleT = setTimeout(() => { if (state === 'on' && !el.matches(':hover')) el.classList.add('away'); }, 3500); };
      addEventListener('pointermove', show, { passive: true });
      el.show = show;
    }
    el.hidden = false; el.show();
    const b = el.querySelector('[data-a=hold]'), held = state === 'held';
    b.innerHTML = `<svg><use href="#i-${held ? 'play' : 'pause'}"/></svg>`;
    b.title = held ? '接着读（L）' : '停一停（L）';
    el.classList.toggle('waiting', !sounding);
    for (const q of el.querySelectorAll('[data-r]')) q.classList.toggle('on', +q.dataset.r === pref.rate);
    el.querySelector('[data-a=both]').classList.toggle('on', pref.both);
  }

  if (typeof document !== 'undefined' && !/[?&]face=/.test(location.search)) {
    $('npSay') && ($('npSay').onclick = (e) => { e.currentTarget.blur(); key(); });
    // the page turned by hand: it reads on from the head of the one turned to
    addEventListener('turn:idle', async () => {
      if (state === 'off' || turning || !at || S.ui === at.ui || S.book?.id !== at.book) return;
      const token = ++run, ui = S.ui;
      cut(); mark(null);
      const list = await load(ui);
      if (token !== run || state === 'off') return;
      Object.assign(at, { ui, list, i: 0, ahead: null }); if (list.length) at.lang = home(list);
      if (state === 'on') read();
    });
  }
  return { key, begin, hold, go, stop, jump, bar, state: () => ({ state, speed, sounding, ui: at?.ui, i: at?.i, f: at?.list[at.i]?.f, n: at?.list.length }),
    reading: () => state === 'on', langOf, listOf, sayable, RATES };
})();
