// What the library's folders are called where they are read: on the shelves' brass plates, in the row of
// the shelves' parts and in the study's places. The folders keep their names on the disk, and the shelves
// are ordered and bound by those; only what is shown is put into words (Chinese, short, no file jargon).
const WORDS = {
  agriculture: '农业', atlas: '地图集', history: '历史', literature: '文学', 'österreich': '奥地利', patent: '专利', nobel: '诺贝尔文学奖',
  en: '英文', fr: '法文', de: '德文', it: '意大利文', es: '西班牙文', la: '拉丁文', zh: '中文', dk: 'DK', agrodok: 'Agrodok',
  'cambridge history of china': '剑桥中国史', 'à la recherche du temps perdu': '追忆似水年华', ocr_clean: '重排本',
  kronprinzenwerk: '王储丛书', kronprinzenwerk_pdf: '王储丛书 · 扫描本', '2021新专利法讲解课件': '新专利法讲解', '各种法律法规以及模版': '法规与模板',
};
// the laureates of the Nobel prize in literature, by their folder (tools/nobel), as they are
// spoken of in Chinese: the surname, but where the whole name is the usual one
const LAUREATES = {
  '1901-Sully-Prudhomme': '普吕多姆', '1902-Theodor-Mommsen': '蒙森', '1903-Bjrnstjerne-Bjrnson': '比昂松',
  '1904-Frederic-Mistral': '米斯特拉尔', '1904-Jose-Echegaray': '埃切加赖', '1905-Henryk-Sienkiewicz': '显克微支',
  '1906-Giosue-Carducci': '卡尔杜奇', '1907-Rudyard-Kipling': '吉卜林', '1908-Rudolf-Eucken': '奥伊肯', '1909-Selma-Lagerlof': '拉格洛夫',
  '1910-Paul-Heyse': '海泽', '1911-Maurice-Maeterlinck': '梅特林克', '1912-Gerhart-Hauptmann': '霍普特曼', '1913-Rabindranath-Tagore': '泰戈尔',
  '1915-Romain-Rolland': '罗曼·罗兰', '1916-Verner-von-Heidenstam': '海登斯坦', '1917-Karl-Gjellerup': '盖勒鲁普',
  '1917-Henrik-Pontoppidan': '蓬托皮丹', '1919-Carl-Spitteler': '施皮特勒', '1920-Knut-Hamsun': '汉姆生', '1921-Anatole-France': '法朗士',
  '1922-Jacinto-Benavente': '贝纳文特', '1923-William-Butler-Yeats': '叶芝', '1924-Wadysaw-Reymont': '雷蒙特',
  '1925-George-Bernard-Shaw': '萧伯纳', '1926-Grazia-Deledda': '黛莱达', '1927-Henri-Bergson': '柏格森', '1928-Sigrid-Undset': '温塞特',
  '1929-Thomas-Mann': '托马斯·曼', '1930-Sinclair-Lewis': '刘易斯', '1931-Erik-Axel-Karlfeldt': '卡尔费尔特', '1932-John-Galsworthy': '高尔斯华绥',
  '1933-Ivan-Bunin': '蒲宁', '1934-Luigi-Pirandello': '皮兰德娄', '1936-Eugene-O-Neill': '奥尼尔', '1937-Roger-Martin-du-Gard': '马丁·杜·加尔',
  '1938-Pearl-Buck': '赛珍珠', '1939-Frans-Eemil-Sillanpaa': '西兰帕', '1944-Johannes-V-Jensen': '延森',
  '1945-Gabriela-Mistral': '米斯特拉尔', '1946-Hermann-Hesse': '黑塞', '1947-Andre-Gide': '纪德', '1948-T-S-Eliot': '艾略特',
  '1949-William-Faulkner': '福克纳', '1950-Bertrand-Russell': '罗素', '1951-Par-Lagerkvist': '拉格奎斯特', '1952-Francois-Mauriac': '莫里亚克',
  '1953-Winston-Churchill': '丘吉尔', '1954-Ernest-Hemingway': '海明威', '1955-Halldor-Laxness': '拉克斯内斯',
  '1956-Juan-Ramon-Jimenez': '希梅内斯', '1957-Albert-Camus': '加缪', '1958-Boris-Pasternak': '帕斯捷尔纳克',
  '1959-Salvatore-Quasimodo': '夸西莫多', '1960-Saint-John-Perse': '圣琼·佩斯', '1961-Ivo-Andric': '安德里奇', '1962-John-Steinbeck': '斯坦贝克',
  '1963-Giorgos-Seferis': '塞菲里斯', '1964-Jean-Paul-Sartre': '萨特', '1965-Mikhail-Sholokhov': '肖洛霍夫', '1966-Shmuel-Agnon': '阿格农',
  '1966-Nelly-Sachs': '萨克斯', '1967-Miguel-Angel-Asturias': '阿斯图里亚斯', '1968-Yasunari-Kawabata': '川端康成', '1969-Samuel-Beckett': '贝克特',
  '1970-Aleksandr-Solzhenitsyn': '索尔仁尼琴', '1971-Pablo-Neruda': '聂鲁达', '1972-Heinrich-Boll': '伯尔', '1973-Patrick-White': '怀特',
  '1974-Eyvind-Johnson': '约翰逊', '1974-Harry-Martinson': '马丁松', '1975-Eugenio-Montale': '蒙塔莱', '1976-Saul-Bellow': '贝娄',
  '1977-Vicente-Aleixandre': '阿莱克桑德雷', '1978-Isaac-Bashevis-Singer': '辛格', '1979-Odysseus-Elytis': '埃利蒂斯',
  '1980-Czesaw-Miosz': '米沃什', '1981-Elias-Canetti': '卡内蒂', '1982-Gabriel-Garcia-Marquez': '加西亚·马尔克斯',
  '1983-William-Golding': '戈尔丁', '1984-Jaroslav-Seifert': '塞弗尔特', '1985-Claude-Simon': '西蒙', '1986-Wole-Soyinka': '索因卡',
  '1987-Joseph-Brodsky': '布罗茨基', '1988-Naguib-Mahfouz': '马哈福兹', '1989-Camilo-Jose-Cela': '塞拉', '1990-Octavio-Paz': '帕斯',
  '1991-Nadine-Gordimer': '戈迪默', '1992-Derek-Walcott': '沃尔科特', '1993-Toni-Morrison': '莫里森', '1994-Kenzaburo-Oe': '大江健三郎',
  '1995-Seamus-Heaney': '希尼', '1996-Wisawa-Szymborska': '辛波丝卡', '1997-Dario-Fo': '达里奥·福', '1998-Jose-Saramago': '萨拉马戈',
  '1999-Gunter-Grass': '格拉斯', '2000-Gao-Xingjian': '高行健', '2001-V-S-Naipaul': '奈保尔', '2002-Imre-Kertesz': '凯尔泰斯·伊姆雷',
  '2003-J-M-Coetzee': '库切', '2004-Elfriede-Jelinek': '耶利内克', '2005-Harold-Pinter': '品特', '2006-Orhan-Pamuk': '帕穆克',
  '2007-Doris-Lessing': '莱辛', '2008-Jean-Marie-Gustave-Le-Clezio': '勒克莱齐奥', '2009-Herta-Muller': '米勒',
  '2010-Mario-Vargas-Llosa': '巴尔加斯·略萨', '2011-Tomas-Transtromer': '特兰斯特勒默', '2012-Mo-Yan': '莫言', '2013-Alice-Munro': '门罗',
  '2014-Patrick-Modiano': '莫迪亚诺', '2015-Svetlana-Alexievich': '阿列克谢耶维奇', '2016-Bob-Dylan': '迪伦', '2017-Kazuo-Ishiguro': '石黑一雄',
  '2018-Olga-Tokarczuk': '托卡尔丘克', '2019-Peter-Handke': '汉德克', '2020-Louise-Gluck': '格吕克', '2021-Abdulrazak-Gurnah': '古尔纳',
  '2022-Annie-Ernaux': '埃尔诺', '2023-Jon-Fosse': '福瑟', '2024-Han-Kang': '韩江', '2025-Laszlo-Krasznahorkai': '克拉斯诺霍尔卡伊·拉斯洛',
  '2026-Anne-Carson': '卡森',
};
// one folder's name in words
export function folderWord(seg) {
  const s = String(seg).normalize('NFC');
  const own = WORDS[s.toLowerCase()];
  if (own) return own;
  let m = /^(\d{4})-(.+)$/.exec(s);
  if (m) return `${LAUREATES[s] || m[2].replace(/-/g, ' ')} ${m[1]}`;
  m = /^\d+[.、．]\s*(.+?)(?:[.．][一二三四五六七八九十百]+册)?(?:PDF|EPUB)?$/i.exec(s);      // (01.史记.十册PDF)
  if (m) return m[1];
  return s.replace(/_/g, ' ').replace(/[ -]*(PDF|EPUB)$/i, '') || s;
}
// a book's folder in words, cat: its category as it is named by the reader (its first folder else). What the last
// folder says alone is not said twice: a laureate, a dynasty's history or a title is enough; a language is not
export function folderTitle(dirs, cat = null) {
  if (!dirs.length) return cat || '';
  const w = dirs.map((d, i) => (i === 0 && cat && cat !== dirs[0] ? cat : folderWord(d)));
  const last = w.length - 1, slim = (s) => /^(英文|法文|德文|意大利文|西班牙文|拉丁文|中文|重排本|DK)$/.test(s);
  return last > 0 && slim(w[last]) ? `${w[last - 1]} · ${w[last]}` : w[last];
}
if (typeof window !== 'undefined') Object.assign(window, { folderWord, folderTitle });         // (the catalogue's rows: features.js)
// how wide it stands, in Latin letters (a Chinese character is about two)
export const letters = (t) => [...String(t)].reduce((n, c) => n + (c.codePointAt(0) > 0x2e7f ? 1.9 : 1), 0);
