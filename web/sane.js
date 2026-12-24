// The translation as it is shown. A small model given two letters off a map, an abbreviation or a web address does not translate them: it
// answers ("很抱歉，您提供的文本只有“Gra”……请提供完整的英文文本"), makes up a page of its own ("Les": 438 characters on competitiveness), or
// goes round and round (a dotted line of 32,000 dots, which left its paragraph 2 px high). Some 850 sentences of the library are such. None of it
// is set in a book: the original stands there instead, and a line gone round is shown once. Nothing is written: the pages' files stay as
// they are (tools/translation/check.py translates them again, when the reader wants it).
const Sane = (() => {
  // the plain words among them, by hand; a chapter's heading was given the sentence after it
  const WORDS = {
    'Pois chiche': '鹰嘴豆', 'Pois chiche soja': '鹰嘴豆 大豆', 'Starch (g)': '淀粉 (克)', Source: '来源', 'For example:': '例如：', 'Exemples :': '例如：',
    English: '英语', Quand: '当', Digues: '堤坝', Dindes: '火鸡', 'Joug :': '轭：', Froe: '劈板刀', 'Negative output:': '负面产出：', 'O comburant': 'O 助燃',
    'Compostage dans des fosses': '坑式堆肥', 'cross between male horse and female donkey.': '公马与母驴的杂交后代。',
    'CHAPTER ONE': '第一章', 'CHAPTER TWO': '第二章', 'CHAPTER THREE': '第三章', 'CHAPTER FOUR': '第四章', 'CHAPTER FIVE': '第五章', 'CHAPTER SIX': '第六章', 'CHAPTER SEVEN': '第七章',
    'CHAPTER EIGHT': '第八章', 'CHAPTER NINE': '第九章', 'CHAPTER TEN': '第十章', 'CHAPTER ELEVEN': '第十一章', 'CHAPTER TWELVE': '第十二章',
  };
  // the model speaking to whoever asked it, in either language; where the book itself speaks of texts or of giving, only the plainest
  const ASKS = /请(您)?提供(您)?(需要|想要)?翻译的|请翻译以下|[Pp]lease provide the (English|French|German) text/;
  const TALK = /请(您)?(检查并)?提供[^。]{0,24}(文本|原文|上下文|单词|词语|短语)|请(您)?提供[^。，]{0,6}(完整|清晰|更多)[^。，]{0,8}(信息|内容|句子|段落)|(您|所)?提供的[^。]{0,14}(文本|输入|文字|原文|英文|法语)|(无法|不能|难以|未能)[^。，]{0,12}(翻译|理解您|识别文本)|为您(提供|翻译)[^。]{0,14}(翻译|中文)|[Tt]he provided (text|link)/;
  const ABOUT = /translat|tradu|übersetz|provide|fourni|text|注/i;
  // (a π, a μ, a γ on its own was sent to it too, and the answer set in the formula: "0.5 × 请提供需要翻译的希腊语文本 × 半径²". Put back, from the
  // original's own letter or its name; or the word it was the beginning of)
  const GREEK = /请(您)?提供(您)?(需要|想要)?翻译的希腊语文本([a-z]*)/g;
  const NAMES = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', lambda: 'λ', mu: 'μ', pi: 'π' };
  function greek(z, en) {
    let own = en.match(/[\u0370-\u03ff\u00b5]/g);
    if (!own) own = (en.match(/\b(alpha|beta|gamma|delta|lambda|mu|pi)\b/g) || []).map((n) => NAMES[n]).filter((g) => !z.includes(g));
    let i = 0;
    const out = z.replace(GREEK, (m, a, b, c, rest) => {
      const w = rest.length > 3 && (en.match(new RegExp(`[A-Za-z]+${rest}\\b`)) || [])[0];
      return w || (own.length ? own[Math.min(i++, own.length - 1)] : '') + rest;
    });
    return own.length || out.replace(PINYIN, '').length > 5 ? out : '';
  }
  const HERE = /^(好的[。，]?|请注意[，：:]?)?以下(是)?[^：:。]{0,14}(翻译|译文)[^：:。]{0,6}[。：:]\s*/;            // ("以下是翻译：")
  const NOTE = /\s*[（(]\**\s*(Please (note|provide)|Note:)[^]*$/;
  const PINYIN = /\s*[（(][^（()）]*[āēīōūǎěǐǒǔǖǘǚǜ][^（()）]*[)）]/g;                                          // 仙人掌属 (xiān rén zhǎng shǔ)
  const LOOP = /([^]{2,40}?)\1{4,}/g, DOTS = /(?:[.．。·…_—*-]\s?){12,}/g;
  const longest = (t, re) => Math.max(0, ...(t.match(re) || []).map((m) => m.length));
  const talk = (z, en) => ASKS.test(z) || (TALK.test(z) && !ABOUT.test(en));
  function text(zh, en) {
    if (!zh) return zh;
    const w = WORDS[en.replace(/\s+/g, ' ').trim()];
    if (w) return w;
    let z = zh;
    const head = z.replace(NOTE, '').replace(HERE, '');
    if (head !== z && head.length < 2 && /^\s*[（(]\**\s*Note:/.test(z)) return '';
    if (head.length > 1) z = head;
    if (z.search(GREEK) >= 0) z = greek(z, en);
    if (talk(z, en)) return '';
    const dots = longest(z, DOTS);
    if (dots > 30) {
      const n = Math.max(12, longest(en, DOTS));
      if (dots > n + 8) z = z.replace(DOTS, (m) => m.slice(0, n));
    }
    if (z.length > 40 && !longest(en, LOOP)) z = z.replace(LOOP, (m, a) => (m.length > 40 && m.replace(DOTS, '').length > 12 ? a : m));
    if (z.length > 30 && z.length > 3 * en.length) return '';
    if (/[āēīōūǎěǐǒǔǖǘǚǜ]/.test(z)) z = z.replace(PINYIN, (m, i) => (i && !en.includes(m.trim()) ? '' : m));
    return z;
  }
  // The arrow-head before an item of a list comes out of the booklets' text as "?" (app.js isBullet), and where the item above ends in a full
  // stop it was taken for the end of that ("She is in poor condition. ?"): the list ran on as one paragraph, 1800 times over. It is
  // the last of that sentence's boxes, small and in the margin, and stands before the next sentence, which is given it
  function bullets(para) {
    for (let i = para.length - 1; i >= 0; i--) {
      const s = para[i], next = para[i + 1], b = s.rects?.at(-1), a = next?.rects?.[0];
      if (/^\?\s+\S/.test(s.en) && s.zh && !s.cell) {                       // (or it opens the sentence itself)
        // (in the line's own box as a rule: the text begins a little in from it, as far as the lines under it do)
        const r = s.rects?.[0], own = r && r[2] < 0.04 && s.rects.length > 1, d = s.rects?.[1]?.[0] - r?.[0], dx = d > 0.015 && d < 0.04 ? d : 0.0271;
        const mark = own ? [r] : r && r[2] > 2 * dx ? [[r[0], r[1], 0.016, r[3]]] : [];
        para.splice(i, 0, { id: `${s.id}a`, en: '?', zh: '', rects: mark });
        if (own) s.rects = s.rects.slice(1);
        else if (mark.length) s.rects = [[r[0] + dx, r[1], r[2] - dx, r[3]], ...s.rects.slice(1)];
        delete s.nl;                                                        // (the arrow-head begins the line, not the words after it)
        s.en = s.en.replace(/^(\?\s+)+/, ''); s.zh = s.zh.replace(/^\s*([?？*\u27a2]\s*)+/, '');
      }
      if (!next || !/[.:;!?]\s+\?$/.test(s.en) || next.en === '?' || s.rects.length < 2 || !a || !b || b[2] > 0.04 || Math.abs(b[1] - a[1]) > b[3] || b[0] > a[0]) continue;
      s.en = s.en.replace(/\s+\?$/, '');
      s.rects = s.rects.slice(0, -1);
      if (/[.:;]$/.test(s.en) && s.zh) s.zh = s.zh.replace(/\s*[?？]$/, (m, at) => (/[\p{P}]/u.test(s.zh[at - 1] || '') ? '' : s.en.endsWith(':') ? '：' : '。'));
      delete next.nl;
      para.splice(i + 1, 0, { id: `${s.id}b`, en: '?', zh: '', rects: [b] });
    }
  }
  // ... and a list that is all one sentence ("Materials: ? 2 l molasses ? half a bag of Bokashi"): its items in the translation, marked by the
  // model with "?" as in the original or with stars of its own, or only with a semicolon or a full stop between them where there are just as many of these
  // as items, each on a line, with the arrow-head (app.js sentSpan)
  function items(z, en) {
    if (en.includes('*') || /\?\s+\?/.test(en)) return z;
    const n = en.replace(/^(\?\s+)+|\s+\?$/g, '').split(/\s\?\s+(?=\S)/).length, cut = (re) => z.split(re).map((t) => t.trim()).filter(Boolean);
    const stars = cut(/\s*(?:^|(?<=[\p{L}\p{N}\p{P}]))(?:\*+|[·•])\s+(?=\S)/u), asks = z.replace(/\s*[?？]\s*$/, '').split(/\s*[?？]\s*/);
    // (one more in the translation: the last item and what follows the list were put apart by it too)
    if (n > 2 && asks.length === n + 1 && asks.slice(0, n).every((t) => t.length < 26)) asks.splice(n - 1, 2, `${asks[n - 1]}。${asks[n]}`);
    let list = stars.length > (n > 1 ? 1 : 2) ? stars.map((t) => t.replace(/\s*[?？]$/, '')) : n > 1 && asks.length === n ? asks : null;
    if (!list && n > 1 && !/[?？]/.test(z)) {
      const lead = z.match(/^[^；;。]{2,60}?：(?=.)/)?.[0] || '', rest = (re) => (lead ? [lead, ...z.slice(lead.length).split(re)] : [z]).map((t) => t.trim()).filter(Boolean);
      const semi = /(?<=[；;])/, stop = /(?<=[；;。])/;
      list = [cut(semi), rest(semi), cut(stop), rest(stop)].find((q) => q.length === n) || null;
    }
    if (list) return list.map((t, i) => (i ? `\n\u27a2 ${t}` : t)).join('').trim();
    return z.replace(/^\s*(?:\*+|[·•])\s+/, '').replace(/([。；：！？])\s*\*+\s+/g, '$1');
  }
  // a page as the server sends it (one translated by a person, or by the novels' way, is left as it is)
  function page(d) {
    if (!d || d.native || d.external || d.novel) return d;
    for (const para of d.paras || []) {
      bullets(para);
      for (const s of para) {
        if (!s.zh) continue;
        const z = items(text(s.zh, s.en || ''), s.en || '');
        if (z !== s.zh) { s.zh = z; delete s.g; delete s.em; }                // (their places in the text are no longer so)
      }
    }
    return typeof Tables === 'undefined' ? d : Tables.page(d);              // (its tables: a cell a sentence, tables.js)
  }
  return { text, items, talk, page };
})();
if (typeof window !== 'undefined') window.Sane = Sane;
