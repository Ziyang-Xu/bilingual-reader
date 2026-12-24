/* A book whose only title is its file's name, read as the book it is: "20159.点校本二十四史精装版.宋史.一四.卷一八七至一九八.志
   [元]脱脱等撰.中华书局2013" is 宋史 第十四册, and 卷一八七至一九八，志，[元] 脱脱等撰，中华书局 2013 said of it. Shown and
   quoted (a note's source) so; the file, its folder and its binding keep the name it has. */
const BookNames = (() => {
  const DIGITS = '〇一二三四五六七八九';
  // 一四 → 十四, 二〇 → 二十, 一〇二 → 一百零二 (as a volume is spoken of; 十四 stays)
  const spoken = (s) => {
    if (![...s].every((c) => DIGITS.includes(c))) return s;
    const d = [...s].map((c) => DIGITS.indexOf(c)), n = d.reduce((a, b) => a * 10 + b, 0);
    if (n < 10 || n > 999) return s;
    const [h, t, u] = [n / 100 | 0, (n / 10 | 0) % 10, n % 10];
    return (h ? DIGITS[h] + '百' : '') + (t ? (h || t > 1 ? DIGITS[t] : '') + '十' : h && u ? '零' : '') + (u ? DIGITS[u] : '');
  };
  // the standard histories in Zhonghua's edition: number.edition.history.(volume.)chapters(.kind)[dynasty]by whom.publisher, year
  function history(t) {
    const m = /^\d{5}\.点校本二十四史精装版\.([^.]+)\.(?:([〇一二三四五六七八九十]+)\.)?(卷[〇一二三四五六七八九十百]+[上中下]?(?:至卷?[〇一二三四五六七八九十百]+[上中下]?)?)\.?([^[]*)(\[.+)\.中华书局(\d{4})\d*$/.exec(t);
    if (!m) return null;
    const kind = m[4].replace(/\.(?=[一二三四五]?$)/, '').replace(/\./g, '、');
    const by = m[5].replace(/撰\./g, '撰，').replace(/\./g, '、').replace(/(?!^)\[/g, '，[').replace(/\]/g, '] ');
    return { name: m[1] + (m[2] ? ` 第${spoken(m[2])}册` : ''), note: [m[3].replace('至卷', '至'), kind, by, `中华书局 ${m[6]}`].filter(Boolean).join('，'),
      board: [m[1], [m[2] ? `第${spoken(m[2])}册` : '', m[3].replace('至卷', '至')].filter(Boolean).join('　'), by] };
  }
  // the Cambridge history of China: its running number is its volume's; what its file says after that is cut short in half of them
  function cambridge(t) {
    const m = /^(\d\d)(剑桥中[^A-Za-z]+?)英文版/.exec(t);
    if (!m) return null;
    const name = m[2].replace('剑桥中国中华', '剑桥中华').replace(/\((.+?)\)史/, '史（$1）').replace(/第([一二])部分$/, '（$1）');
    const note = +m[1] ? `英文版，第 ${+m[1]} 卷` : '英文版';
    return { name, note, board: [name, note, ''] };
  }
  // the Crown Prince's work, 24 volumes: some of its files are called by the whole work's name alone, and their volume is in the file's
  const LANDS = ['维也纳', '总论上，自然', '总论下，历史', '下奥地利', '匈牙利一', '上奥地利与萨尔茨堡', '施泰尔马克', '克恩滕与克赖因', '匈牙利二', '滨海地区', '达尔马提亚', '匈牙利三',
    '蒂罗尔与福拉尔贝格', '波希米亚一', '波希米亚二', '匈牙利四', '摩拉维亚与西里西亚', '匈牙利五上', '加利西亚', '布科维纳', '匈牙利五下', '波斯尼亚与黑塞哥维那', '匈牙利六', '克罗地亚与斯拉沃尼亚'];
  function monarchy(t, file) {
    if (!t.startsWith('Die Österreichisch-ungarische Monarchie in Wort und Bild')) return null;
    const own = /— Band (\d+): (.+)$/.exec(t), n = +(own?.[1] || /band[-_](\d+)/i.exec(file || '')?.[1] || 0);
    if (!LANDS[n - 1]) return { name: '奥匈君主国图文志', note: t };
    return { name: `奥匈君主国图文志 第${spoken(String(n).replace(/\d/g, (c) => DIGITS[c]))}卷：${LANDS[n - 1]}`, note: own ? `Band ${n}: ${own[2]}` : `${t}, Band ${n}` };
  }
  function proust(t) {
    const m = /^[ÀA] la recherche du temps perdu(?:, Vol\. (\d)| (IV|I{1,3})| — Tome (IV|I{1,3}))\b/.exec(t);
    if (!m) return null;
    const n = +m[1] || ['I', 'II', 'III', 'IV'].indexOf(m[2] || m[3]) + 1;
    return { name: `追忆似水年华（第${DIGITS[n]}卷）`, note: `À la recherche du temps perdu, tome ${m[2] || m[3] || 'I'}, Marcel Proust` };
  }
  // title: as it is registered; file: its path or its id, where there is one. board: what a binder blocks on its front, where that is
  // known better than the title tells (its name, what is under it, by whom): book.js titleParts
  const read = (title, file) => {
    const t = String(title || '').replace(/\s*\((PDF|EPUB)\)$/i, '');
    if (!/[㐀-鿿]/.test(t)) return monarchy(t, file) || proust(t);
    return history(t) || cambridge(t) || (/[㐀-鿿]\s*\.?pdf$/i.test(t) ? { name: t.replace(/\s*\.?pdf$/i, ''), note: '', board: [t.replace(/\s*\.?pdf$/i, ''), '', ''] } : null);
  };
  // where a file is from, when that is all its name has to add
  const source = (file) => {
    const m = /_pg(\d+)(?:_images)?\.epub$/i.exec(file);
    if (m) return `古登堡计划，第 ${m[1]} 号`;
    if (/_wl\.epub$/i.test(file)) return 'Wolne Lektury';
    if (/_ws\.epub$/i.test(file)) return '维基文库';
    if (/^\d{4}_/.test(file)) return '';                    // (its laureate and its title again)
    return file.replace(/\s*\((?:z-library|1lib|z-lib)[^)]*\)/i, '');
  };
  return { read, source };
})();
if (typeof window !== 'undefined') window.BookNames = BookNames;
