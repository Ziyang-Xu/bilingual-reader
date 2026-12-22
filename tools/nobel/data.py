# -*- coding: utf-8 -*-
"""Curated scholarly metadata for all 123 Nobel Prize in Literature laureates (1901-2026).

Keyed by official Nobel Prize API v2.1 laureate ID.
Each work tuple:
    (orig_title, title_zh, title_en, lang_iso, genre, first_pub_year, publisher_series)
"""

from . import EU_CN_PD_DEATH_YEAR, US_PD_PUB_YEAR

# Language code -> (display_zh, script_and_dir)
LANG_META = {
    "fr": ("法语", "Latin (LTR)"),
    "de": ("德语", "Latin (LTR)"),
    "nb": ("挪威语（书面语）", "Latin (LTR)"),
    "nn": ("挪威语（新挪威语）", "Latin (LTR)"),
    "no": ("挪威语", "Latin (LTR)"),
    "oc": ("普罗旺斯语/奥克语", "Latin (LTR)"),
    "es": ("西班牙语", "Latin (LTR)"),
    "pl": ("波兰语", "Latin (LTR)"),
    "it": ("意大利语", "Latin (LTR)"),
    "en": ("英语", "Latin (LTR)"),
    "sv": ("瑞典语", "Latin (LTR)"),
    "bn": ("孟加拉语", "Bengali (LTR)"),
    "da": ("丹麦语", "Latin (LTR)"),
    "ru": ("俄语", "Cyrillic (LTR)"),
    "fi": ("芬兰语", "Latin (LTR)"),
    "is": ("冰岛语", "Latin (LTR)"),
    "sh": ("塞尔维亚-克罗地亚语", "Latin/Cyrillic (LTR)"),
    "el": ("希腊语", "Greek (LTR)"),
    "he": ("希伯来语", "Hebrew (RTL)"),
    "ja": ("日语", "CJK (LTR)"),
    "yi": ("意第绪语", "Hebrew (RTL)"),
    "cs": ("捷克语", "Latin (LTR)"),
    "ar": ("阿拉伯语", "Arabic (RTL)"),
    "pt": ("葡萄牙语", "Latin (LTR)"),
    "zh": ("中文", "CJK (LTR)"),
    "hu": ("匈牙利语", "Latin (LTR)"),
    "tr": ("土耳其语", "Latin (LTR)"),
    "ko": ("韩语", "Hangul (LTR)"),
    "la": ("拉丁语", "Latin (LTR)"),
}

# Curated 123 laureates keyed by Nobel API laureate_id
LAUREATES_CURATED = {
    "569": {
        "zh": "苏利·普吕多姆", "native": "Sully Prudhomme", "lang_iso": "fr", "script": "Latin (LTR)",
        "works": [
            ("Stances et poèmes", "长短句与诗集", "Stanzas and Poems", "fr", "诗集", 1865, "Gallimard / Lemerre"),
            ("Les Solitudes", "孤独集", "Solitudes", "fr", "诗集", 1869, "Lemerre"),
            ("La Justice", "正义", "Justice", "fr", "诗集", 1878, "Lemerre"),
        ],
    },
    "571": {
        "zh": "特奥多尔·蒙森", "native": "Theodor Mommsen", "lang_iso": "de", "script": "Latin (LTR)",
        "works": [
            ("Römische Geschichte", "罗马史", "History of Rome", "de", "史学与哲学", 1854, "dtv / Weidmann"),
            ("Römisches Staatsrecht", "罗马国家法", "Roman Constitutional Law", "de", "史学与哲学", 1871, "S. Hirzel"),
            ("Römisches Strafrecht", "罗马刑法", "Roman Criminal Law", "de", "史学与哲学", 1899, "Duncker & Humblot"),
        ],
    },
    "572": {
        "zh": "比约恩斯彻纳·比昂松", "native": "Bjørnstjerne Bjørnson", "lang_iso": "nb", "script": "Latin (LTR)",
        "works": [
            ("Synnøve Solbakken", "阳光山坡上的叙诺薇", "Synnøve Solbakken", "nb", "长篇小说", 1857, "Gyldendal"),
            ("Arne", "阿尔纳", "Arne", "nb", "长篇小说", 1859, "Gyldendal"),
            ("En fallit", "破产", "The Bankrupt", "nb", "戏剧", 1875, "Gyldendal"),
        ],
    },
    "573": {
        "zh": "弗雷德里克·米斯特拉尔", "native": "Frederi Mistral", "lang_iso": "oc", "script": "Latin (LTR)",
        "works": [
            ("Mirèio", "米瑞尔", "Mireille", "oc", "诗集", 1859, "Gallimard – Poésie / Fasquelle"),
            ("Calendau", "卡朗多", "Calendau", "oc", "诗集", 1867, "Lemerre"),
            ("Lou Pouèmo dóu Rose", "罗讷河之歌", "The Poem of the Rhône", "oc", "诗集", 1897, "Lemerre"),
        ],
    },
    "574": {
        "zh": "何塞·埃切加赖", "native": "José Echegaray y Eizaguirre", "lang_iso": "es", "script": "Latin (LTR)",
        "works": [
            ("El gran Galeoto", "伟大的牵线人", "The Great Galeoto", "es", "戏剧", 1881, "Cátedra"),
            ("O locura o santidad", "疯癫还是圣洁", "Madman or Saint", "es", "戏剧", 1877, "Castalia / Cátedra"),
            ("Mancha que limpia", "洗涤的污点", "The Stain That Cleanses", "es", "戏剧", 1895, "Biblioteca Virtual Cervantes"),
        ],
    },
    "575": {
        "zh": "亨利克·显克微支", "native": "Henryk Sienkiewicz", "lang_iso": "pl", "script": "Latin (LTR)",
        "works": [
            ("Quo vadis", "你往何处去", "Quo Vadis", "pl", "长篇小说", 1896, "PIW / Ossolineum"),
            ("Ogniem i mieczem", "火与剑", "With Fire and Sword", "pl", "长篇小说", 1884, "PIW"),
            ("Krzyżacy", "十字军骑士", "The Knights of the Cross", "pl", "长篇小说", 1900, "PIW"),
        ],
    },
    "576": {
        "zh": "焦苏埃·卡尔杜奇", "native": "Giosuè Carducci", "lang_iso": "it", "script": "Latin (LTR)",
        "works": [
            ("Odi barbare", "蛮族颂歌", "Barbarian Odes", "it", "诗集", 1877, "Mondadori / Zanichelli"),
            ("Rime nuove", "新韵集", "New Rhymes", "it", "诗集", 1887, "Mondadori / Zanichelli"),
            ("Giambi ed epodi", "抑扬格与讽刺诗", "Iambs and Epodes", "it", "诗集", 1882, "Zanichelli"),
        ],
    },
    "577": {
        "zh": "鲁德亚德·吉卜林", "native": "Rudyard Kipling", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("Kim", "吉姆", "Kim", "en", "长篇小说", 1901, "Oxford World's Classics / Penguin Classics"),
            ("The Jungle Book", "丛林之书", "The Jungle Book", "en", "中短篇小说集", 1894, "Oxford World's Classics / Penguin Classics"),
            ("Just So Stories", "原来如此的故事", "Just So Stories", "en", "中短篇小说集", 1902, "Oxford World's Classics"),
        ],
    },
    "578": {
        "zh": "鲁道夫·奥伊肯（倭铿）", "native": "Rudolf Christoph Eucken", "lang_iso": "de", "script": "Latin (LTR)",
        "works": [
            ("Die Lebensanschauungen der großen Denker", "大思想家的人生观", "The Problem of Human Life", "de", "史学与哲学", 1890, "Veit & Comp. / De Gruyter"),
            ("Der Sinn und Wert des Lebens", "生活的意义与价值", "The Meaning and Value of Life", "de", "史学与哲学", 1908, "Quelle & Meyer"),
            ("Der Kampf um einen geistigen Lebensinhalt", "为精神生活内容而斗争", "The Struggle for a Spiritual Content of Life", "de", "史学与哲学", 1896, "Veit & Comp."),
        ],
    },
    "579": {
        "zh": "塞尔玛·拉格洛夫", "native": "Selma Lagerlöf", "lang_iso": "sv", "script": "Latin (LTR)",
        "works": [
            ("Gösta Berlings saga", "约斯塔·贝林的故事", "The Saga of Gösta Berling", "sv", "长篇小说", 1891, "Albert Bonniers Förlag"),
            ("Nils Holgerssons underbara resa genom Sverige", "尼尔斯骑鹅旅行记", "The Wonderful Adventures of Nils", "sv", "长篇小说", 1906, "Albert Bonniers Förlag"),
            ("Jerusalem", "耶路撒冷", "Jerusalem", "sv", "长篇小说", 1901, "Albert Bonniers Förlag"),
        ],
    },
    "580": {
        "zh": "保罗·海泽", "native": "Paul Heyse", "lang_iso": "de", "script": "Latin (LTR)",
        "works": [
            ("L'Arrabbiata", "倔姑娘", "L'Arrabbiata", "de", "中短篇小说集", 1855, "Reclam"),
            ("Kinder der Welt", "尘世之子", "Children of the World", "de", "长篇小说", 1873, "Cotta"),
            ("Im Paradiese", "在天堂里", "In Paradise", "de", "长篇小说", 1875, "Cotta"),
        ],
    },
    "581": {
        "zh": "莫里斯·梅特林克", "native": "Maurice Maeterlinck", "lang_iso": "fr", "script": "Latin (LTR)",
        "works": [
            ("L'Oiseau bleu", "青鸟", "The Blue Bird", "fr", "戏剧", 1908, "Gallimard / Fasquelle"),
            ("Pelléas et Mélisande", "佩利亚斯与梅丽桑德", "Pelléas and Mélisande", "fr", "戏剧", 1892, "Labor / Gallimard"),
            ("La Vie des abeilles", "蜜蜂的生活", "The Life of the Bee", "fr", "散文与随笔", 1901, "Fasquelle"),
        ],
    },
    "582": {
        "zh": "格哈特·霍普特曼", "native": "Gerhart Hauptmann", "lang_iso": "de", "script": "Latin (LTR)",
        "works": [
            ("Die Weber", "织工", "The Weavers", "de", "戏剧", 1892, "Propyläen / Reclam"),
            ("Vor Sonnenaufgang", "日出之前", "Before Dawn", "de", "戏剧", 1889, "Reclam / Ullstein"),
            ("Der Biberpelz", "海狸皮大衣", "The Beaver Coat", "de", "戏剧", 1893, "Reclam"),
        ],
    },
    "583": {
        "zh": "罗宾德拉纳特·泰戈尔", "native": "রবীন্দ্রনাথ ঠাকুর", "lang_iso": "bn; en", "script": "Bengali (LTR)",
        "works": [
            ("গীতাঞ্জলি (Gitanjali)", "吉檀迦利", "Gitanjali", "bn", "诗集", 1910, "Visva-Bharati / Macmillan"),
            ("ঘরে বাইরে (Ghare-Baire)", "家庭与世界", "The Home and the World", "bn", "长篇小说", 1916, "Visva-Bharati / Penguin"),
            ("গোরা (Gora)", "戈拉", "Gora", "bn", "长篇小说", 1910, "Visva-Bharati"),
        ],
    },
    "584": {
        "zh": "罗曼·罗兰", "native": "Romain Rolland", "lang_iso": "fr", "script": "Latin (LTR)",
        "note_extra": "1915年奖项延后至1916年公布",
        "works": [
            ("Jean-Christophe", "约翰·克利斯朵夫", "Jean-Christophe", "fr", "长篇小说", 1904, "Albin Michel"),
            ("Colas Breugnon", "哥拉·布勒尼翁", "Colas Breugnon", "fr", "长篇小说", 1919, "Albin Michel"),
            ("Vie de Beethoven", "贝多芬传", "Beethoven", "fr", "回忆录与纪实", 1903, "Hachette"),
        ],
    },
    "585": {
        "zh": "维尔纳·冯·海登斯坦", "native": "Verner von Heidenstam", "lang_iso": "sv", "script": "Latin (LTR)",
        "works": [
            ("Karolinerna", "查理十二世的士兵", "The Charles Men", "sv", "中短篇小说集", 1897, "Albert Bonniers Förlag"),
            ("Vallfart och vandringsår", "朝圣与漫游岁月", "Pilgrimage and Wander-Years", "sv", "诗集", 1888, "Albert Bonniers Förlag"),
            ("Nya dikter", "新诗集", "New Poems", "sv", "诗集", 1915, "Albert Bonniers Förlag"),
        ],
    },
    "586": {
        "zh": "卡尔·阿道夫·盖勒鲁普", "native": "Karl Adolph Gjellerup", "lang_iso": "da; de", "script": "Latin (LTR)",
        "works": [
            ("Germanernes Lærling", "日耳曼人的学徒", "The Disciple of the Teutons", "da", "长篇小说", 1882, "Gyldendal"),
            ("Møllen", "磨坊", "The Mill", "da", "长篇小说", 1896, "Gyldendal"),
            ("Der Pilger Kamanita", "朝圣者卡曼尼塔", "The Pilgrim Kamanita", "de", "长篇小说", 1906, "Rütten & Loening"),
        ],
    },
    "587": {
        "zh": "亨利克·蓬托皮丹", "native": "Henrik Pontoppidan", "lang_iso": "da", "script": "Latin (LTR)",
        "works": [
            ("Lykke-Per", "幸运的佩尔", "Lucky Per", "da", "长篇小说", 1898, "Gyldendal / DSL"),
            ("Det forjættede Land", "应许之地", "The Promised Land", "da", "长篇小说", 1891, "Gyldendal"),
            ("De Dødes Rige", "死者的王国", "The Realm of the Dead", "da", "长篇小说", 1912, "Gyldendal"),
        ],
    },
    "588": {
        "zh": "卡尔·施皮特勒", "native": "Carl Spitteler", "lang_iso": "de", "script": "Latin (LTR)",
        "note_extra": "1919年奖项延后至1920年公布",
        "works": [
            ("Olympischer Frühling", "奥林匹亚的春天", "Olympian Spring", "de", "诗集", 1900, "Eugen Diederichs / Artemis"),
            ("Prometheus und Epimetheus", "普罗米修斯与埃庇米修斯", "Prometheus and Epimetheus", "de", "诗集", 1881, "Artemis"),
            ("Imago", "意象", "Imago", "de", "长篇小说", 1906, "Eugen Diederichs"),
        ],
    },
    "589": {
        "zh": "克努特·汉姆生", "native": "Knut Hamsun", "lang_iso": "nb", "script": "Latin (LTR)",
        "works": [
            ("Sult", "饥饿", "Hunger", "nb", "长篇小说", 1890, "Gyldendal"),
            ("Markens Grøde", "大地的成长", "Growth of the Soil", "nb", "长篇小说", 1917, "Gyldendal"),
            ("Pan", "牧羊神", "Pan", "nb", "长篇小说", 1894, "Gyldendal"),
        ],
    },
    "590": {
        "zh": "阿纳托尔·法朗士", "native": "Anatole France", "lang_iso": "fr", "script": "Latin (LTR)",
        "works": [
            ("Le Crime de Sylvestre Bonnard", "西尔韦斯特·波纳尔之罪", "The Crime of Sylvestre Bonnard", "fr", "长篇小说", 1881, "Gallimard – Pléiade"),
            ("L'Île des Pingouins", "企鹅岛", "Penguin Island", "fr", "长篇小说", 1908, "Gallimard – Pléiade"),
            ("Les Dieux ont soif", "诸神渴了", "The Gods Are Athirst", "fr", "长篇小说", 1912, "Gallimard – Pléiade"),
        ],
    },
    "592": {
        "zh": "哈辛托·贝纳文特", "native": "Jacinto Benavente", "lang_iso": "es", "script": "Latin (LTR)",
        "works": [
            ("Los intereses creados", "既得利益", "The Bonds of Interest", "es", "戏剧", 1907, "Cátedra"),
            ("La malquerida", "不受宠爱的女人", "The Passion Flower", "es", "戏剧", 1913, "Cátedra"),
            ("Señora Ama", "女主妇", "Señora Ama", "es", "戏剧", 1908, "Espasa-Calpe"),
        ],
    },
    "593": {
        "zh": "威廉·巴特勒·叶芝", "native": "William Butler Yeats", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("The Tower", "塔", "The Tower", "en", "诗集", 1928, "Macmillan / Penguin"),
            ("The Wild Swans at Coole", "库尔的野天鹅", "The Wild Swans at Coole", "en", "诗集", 1919, "Macmillan"),
            ("The Winding Stair and Other Poems", "螺旋楼梯及其他诗作", "The Winding Stair", "en", "诗集", 1933, "Macmillan"),
        ],
    },
    "594": {
        "zh": "瓦迪斯瓦夫·雷蒙特", "native": "Władysław Stanisław Reymont", "lang_iso": "pl", "script": "Latin (LTR)",
        "works": [
            ("Chłopi", "农民", "The Peasants", "pl", "长篇小说", 1904, "PIW / Ossolineum"),
            ("Ziemia obiecana", "福地", "The Promised Land", "pl", "长篇小说", 1899, "PIW"),
            ("Komediantka", "女伶", "The Comedienne", "pl", "长篇小说", 1896, "PIW"),
        ],
    },
    "596": {
        "zh": "乔治·伯纳·萧（萧伯纳）", "native": "George Bernard Shaw", "lang_iso": "en", "script": "Latin (LTR)",
        "note_extra": "1925年奖项延后至1926年公布",
        "works": [
            ("Pygmalion", "卖花女（皮格马利翁）", "Pygmalion", "en", "戏剧", 1913, "Penguin Classics"),
            ("Saint Joan", "圣女贞德", "Saint Joan", "en", "戏剧", 1923, "Penguin Classics"),
            ("Man and Superman", "人与超人", "Man and Superman", "en", "戏剧", 1903, "Penguin Classics"),
        ],
    },
    "597": {
        "zh": "格拉齐亚·黛莱达", "native": "Grazia Deledda", "lang_iso": "it", "script": "Latin (LTR)",
        "note_extra": "1926年奖项延后至1927年公布",
        "works": [
            ("Canne al vento", "风中的芦苇", "Reeds in the Wind", "it", "长篇小说", 1913, "Mondadori – I Meridiani"),
            ("Elias Portolu", "埃利亚斯·波托卢", "Elias Portolu", "it", "长篇小说", 1903, "Mondadori"),
            ("La madre", "母亲", "The Mother", "it", "长篇小说", 1920, "Mondadori"),
        ],
    },
    "600": {
        "zh": "亨利·柏格森", "native": "Henri Bergson", "lang_iso": "fr", "script": "Latin (LTR)",
        "note_extra": "1927年奖项延后至1928年公布",
        "works": [
            ("L'Évolution créatrice", "创造进化论", "Creative Evolution", "fr", "史学与哲学", 1907, "PUF – Quadrige"),
            ("Essai sur les données immédiates de la conscience", "时间与自由意志", "Time and Free Will", "fr", "史学与哲学", 1889, "PUF – Quadrige"),
            ("Matière et mémoire", "物质与记忆", "Matter and Memory", "fr", "史学与哲学", 1896, "PUF – Quadrige"),
        ],
    },
    "601": {
        "zh": "西格丽德·温塞特", "native": "Sigrid Undset", "lang_iso": "nb", "script": "Latin (LTR)",
        "works": [
            ("Kristin Lavransdatter", "克里斯汀的一生", "Kristin Lavransdatter", "nb", "长篇小说", 1920, "Aschehoug"),
            ("Olav Audunssøn", "奥拉夫·奥顿森", "The Master of Hestviken", "nb", "长篇小说", 1925, "Aschehoug"),
            ("Jenny", "珍妮", "Jenny", "nb", "长篇小说", 1911, "Aschehoug"),
        ],
    },
    "602": {
        "zh": "托马斯·曼", "native": "Thomas Mann", "lang_iso": "de", "script": "Latin (LTR)",
        "works": [
            ("Buddenbrooks", "布登勃洛克一家", "Buddenbrooks", "de", "长篇小说", 1901, "S. Fischer (GKFA)"),
            ("Der Zauberberg", "魔山", "The Magic Mountain", "de", "长篇小说", 1924, "S. Fischer (GKFA)"),
            ("Der Tod in Venedig", "威尼斯之死", "Death in Venice", "de", "中短篇小说集", 1912, "S. Fischer"),
        ],
    },
    "603": {
        "zh": "辛克莱·刘易斯", "native": "Sinclair Lewis", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("Main Street", "大街", "Main Street", "en", "长篇小说", 1920, "Library of America"),
            ("Babbitt", "巴比特", "Babbitt", "en", "长篇小说", 1922, "Library of America"),
            ("Arrowsmith", "阿罗史密斯", "Arrowsmith", "en", "长篇小说", 1925, "Library of America"),
        ],
    },
    "604": {
        "zh": "埃里克·阿克塞尔·卡尔费尔特", "native": "Erik Axel Karlfeldt", "lang_iso": "sv", "script": "Latin (LTR)",
        "note_extra": "1931年追授（诺贝尔文学奖历史上唯一一次死后追授）",
        "works": [
            ("Fridolins visor", "弗里多林之歌", "Fridolin's Songs", "sv", "诗集", 1898, "Wahlström & Widstrand"),
            ("Flora och Pomona", "芙罗拉与波莫娜", "Flora and Pomona", "sv", "诗集", 1906, "Wahlström & Widstrand"),
            ("Hösthorn", "秋之号角", "Autumn Horn", "sv", "诗集", 1927, "Wahlström & Widstrand"),
        ],
    },
    "605": {
        "zh": "约翰·高尔斯华绥", "native": "John Galsworthy", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("The Forsyte Saga", "福尔赛世家", "The Forsyte Saga", "en", "长篇小说", 1922, "Oxford World's Classics / Penguin"),
            ("Strife", "斗争", "Strife", "en", "戏剧", 1909, "Duckworth"),
            ("Justice", "正义", "Justice", "en", "戏剧", 1910, "Duckworth"),
        ],
    },
    "606": {
        "zh": "伊凡·蒲宁", "native": "Иван Алексеевич Бунин", "lang_iso": "ru", "script": "Cyrillic (LTR)",
        "works": [
            ("Жизнь Арсеньева", "阿尔谢尼耶夫的一生", "The Life of Arseniev", "ru", "长篇小说", 1930, "Наука / Азбука"),
            ("Тёмные аллеи", "幽暗的林荫小道", "Dark Avenues", "ru", "中短篇小说集", 1943, "Наука / Азбука"),
            ("Деревня", "乡村", "The Village", "ru", "长篇小说", 1910, "Азбука"),
        ],
    },
    "607": {
        "zh": "路伊吉·皮兰德娄", "native": "Luigi Pirandello", "lang_iso": "it", "script": "Latin (LTR)",
        "works": [
            ("Sei personaggi in cerca d'autore", "六个寻找剧作家的剧中人", "Six Characters in Search of an Author", "it", "戏剧", 1921, "Mondadori – I Meridiani"),
            ("Il fu Mattia Pascal", "已故的马蒂亚·帕斯卡尔", "The Late Mattia Pascal", "it", "长篇小说", 1904, "Mondadori"),
            ("Uno, nessuno e centomila", "一个，没有，十万个", "One, No One and One Hundred Thousand", "it", "长篇小说", 1926, "Mondadori"),
        ],
    },
    "608": {
        "zh": "尤金·奥尼尔", "native": "Eugene O'Neill", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("Long Day's Journey into Night", "长夜漫漫路迢迢", "Long Day's Journey into Night", "en", "戏剧", 1956, "Library of America / Yale UP"),
            ("Mourning Becomes Electra", "悲悼", "Mourning Becomes Electra", "en", "戏剧", 1931, "Library of America"),
            ("The Iceman Cometh", "送冰的人来了", "The Iceman Cometh", "en", "戏剧", 1946, "Library of America"),
        ],
    },
    "609": {
        "zh": "罗杰·马丁·杜·加尔", "native": "Roger Martin du Gard", "lang_iso": "fr", "script": "Latin (LTR)",
        "works": [
            ("Les Thibault", "蒂博一家", "The Thibaults", "fr", "长篇小说", 1922, "Gallimard – Pléiade"),
            ("Jean Barois", "让·巴鲁瓦", "Jean Barois", "fr", "长篇小说", 1913, "Gallimard – Pléiade"),
            ("Vieille France", "古老的法兰西", "Old France", "fr", "中短篇小说集", 1933, "Gallimard"),
        ],
    },
    "610": {
        "zh": "赛珍珠", "native": "Pearl S. Buck", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("The Good Earth", "大地", "The Good Earth", "en", "长篇小说", 1931, "John Day / Simon & Schuster"),
            ("Sons", "儿子们", "Sons", "en", "长篇小说", 1932, "John Day"),
            ("A House Divided", "分家", "A House Divided", "en", "长篇小说", 1935, "John Day"),
        ],
    },
    "613": {
        "zh": "弗兰斯·埃米尔·西兰帕", "native": "Frans Eemil Sillanpää", "lang_iso": "fi", "script": "Latin (LTR)",
        "works": [
            ("Hurskas kurjuus", "神圣的贫困", "Meek Heritage", "fi", "长篇小说", 1919, "Otava"),
            ("Nuorena nukkunut", "少女西丽亚（早逝）", "The Maid Silja", "fi", "长篇小说", 1931, "Otava"),
            ("Ihmiset suviyössä", "夏夜的人们", "People in the Summer Night", "fi", "长篇小说", 1934, "Otava"),
        ],
    },
    "614": {
        "zh": "约翰内斯·威廉·延森", "native": "Johannes Vilhelm Jensen", "lang_iso": "da", "script": "Latin (LTR)",
        "works": [
            ("Kongens Fald", "国王的陨落", "The Fall of the King", "da", "长篇小说", 1900, "Gyldendal"),
            ("Den lange Rejse", "漫长的旅行", "The Long Journey", "da", "长篇小说", 1908, "Gyldendal"),
            ("Himmerlandshistorier", "希默兰故事集", "Himmerland Stories", "da", "中短篇小说集", 1898, "Gyldendal"),
        ],
    },
    "615": {
        "zh": "加夫列拉·米斯特拉尔", "native": "Gabriela Mistral", "lang_iso": "es", "script": "Latin (LTR)",
        "works": [
            ("Desolación", "绝望", "Desolation", "es", "诗集", 1922, "Cátedra / Editorial Andrés Bello"),
            ("Ternura", "温情", "Tenderness", "es", "诗集", 1924, "Espasa-Calpe"),
            ("Tala", "砍伐", "Felling", "es", "诗集", 1938, "Sur / Cátedra"),
        ],
    },
    "617": {
        "zh": "赫尔曼·黑塞", "native": "Hermann Hesse", "lang_iso": "de", "script": "Latin (LTR)",
        "works": [
            ("Siddhartha", "悉达多", "Siddhartha", "de", "长篇小说", 1922, "Suhrkamp"),
            ("Der Steppenwolf", "荒原狼", "Steppenwolf", "de", "长篇小说", 1927, "Suhrkamp"),
            ("Das Glasperlenspiel", "玻璃球游戏", "The Glass Bead Game", "de", "长篇小说", 1943, "Suhrkamp"),
        ],
    },
    "618": {
        "zh": "安德烈·纪德", "native": "André Gide", "lang_iso": "fr", "script": "Latin (LTR)",
        "works": [
            ("Les Faux-Monnayeurs", "伪币制造者", "The Counterfeiters", "fr", "长篇小说", 1925, "Gallimard – Pléiade"),
            ("L'Immoraliste", "背德者", "The Immoralist", "fr", "长篇小说", 1902, "Gallimard – Pléiade"),
            ("La Porte étroite", "窄门", "Strait Is the Gate", "fr", "长篇小说", 1909, "Gallimard – Pléiade"),
        ],
    },
    "619": {
        "zh": "T·S·艾略特", "native": "T. S. Eliot", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("The Waste Land", "荒原", "The Waste Land", "en", "诗集", 1922, "Faber & Faber"),
            ("Four Quartets", "四个四重奏", "Four Quartets", "en", "诗集", 1943, "Faber & Faber"),
            ("Prufrock and Other Observations", "普鲁弗洛克及其他观察", "Prufrock and Other Observations", "en", "诗集", 1917, "Faber & Faber"),
        ],
    },
    "620": {
        "zh": "威廉·福克纳", "native": "William Faulkner", "lang_iso": "en", "script": "Latin (LTR)",
        "note_extra": "1949年奖项延后至1950年公布",
        "works": [
            ("The Sound and the Fury", "喧哗与骚动", "The Sound and the Fury", "en", "长篇小说", 1929, "Library of America"),
            ("As I Lay Dying", "我弥留之际", "As I Lay Dying", "en", "长篇小说", 1930, "Library of America"),
            ("Absalom, Absalom!", "押沙龙，押沙龙！", "Absalom, Absalom!", "en", "长篇小说", 1936, "Library of America"),
        ],
    },
    "621": {
        "zh": "伯特兰·罗素", "native": "Bertrand Russell", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("A History of Western Philosophy", "西方哲学史", "A History of Western Philosophy", "en", "史学与哲学", 1945, "Routledge / George Allen & Unwin"),
            ("The Problems of Philosophy", "哲学问题", "The Problems of Philosophy", "en", "史学与哲学", 1912, "Oxford University Press"),
            ("In Praise of Idleness and Other Essays", "赞美闲散", "In Praise of Idleness", "en", "散文与随笔", 1935, "Routledge"),
        ],
    },
    "622": {
        "zh": "佩尔·拉格奎斯特", "native": "Pär Lagerkvist", "lang_iso": "sv", "script": "Latin (LTR)",
        "works": [
            ("Barabbas", "巴拉巴", "Barabbas", "sv", "长篇小说", 1950, "Albert Bonniers Förlag"),
            ("Dvärgen", "侏儒", "The Dwarf", "sv", "长篇小说", 1944, "Albert Bonniers Förlag"),
            ("Sibyllan", "女预言家", "The Sibyl", "sv", "长篇小说", 1956, "Albert Bonniers Förlag"),
        ],
    },
    "623": {
        "zh": "弗朗索瓦·莫里亚克", "native": "François Mauriac", "lang_iso": "fr", "script": "Latin (LTR)",
        "works": [
            ("Thérèse Desqueyroux", "苔蕾丝·德斯盖鲁", "Thérèse Desqueyroux", "fr", "长篇小说", 1927, "Gallimard – Pléiade / Grasset"),
            ("Le Nœud de vipères", "毒蛇结", "Vipers' Tangle", "fr", "长篇小说", 1932, "Gallimard – Pléiade / Grasset"),
            ("Le Désert de l'amour", "爱的荒漠", "The Desert of Love", "fr", "长篇小说", 1925, "Gallimard – Pléiade"),
        ],
    },
    "624": {
        "zh": "温斯顿·丘吉尔", "native": "Winston Churchill", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("The Second World War", "第二次世界大战回忆录", "The Second World War", "en", "回忆录与纪实", 1948, "Cassell / Penguin"),
            ("A History of the English-Speaking Peoples", "英语民族史", "A History of the English-Speaking Peoples", "en", "史学与哲学", 1956, "Cassell"),
            ("My Early Life", "我的早年生活", "My Early Life", "en", "回忆录与纪实", 1930, "Thornton Butterworth / Eland"),
        ],
    },
    "625": {
        "zh": "欧内斯特·海明威", "native": "Ernest Hemingway", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("The Old Man and the Sea", "老人与海", "The Old Man and the Sea", "en", "长篇小说", 1952, "Scribner"),
            ("The Sun Also Rises", "太阳照常升起", "The Sun Also Rises", "en", "长篇小说", 1926, "Scribner"),
            ("A Farewell to Arms", "永别了，武器", "A Farewell to Arms", "en", "长篇小说", 1929, "Scribner"),
        ],
    },
    "626": {
        "zh": "哈尔多尔·拉克斯内斯", "native": "Halldór Kiljan Laxness", "lang_iso": "is", "script": "Latin (LTR)",
        "works": [
            ("Sjálfstætt fólk", "独立的人们", "Independent People", "is", "长篇小说", 1934, "Vaka-Helgafell / Forlagið"),
            ("Íslandsklukkan", "冰岛之钟", "Iceland's Bell", "is", "长篇小说", 1943, "Vaka-Helgafell"),
            ("Salka Valka", "萨尔卡·瓦尔卡", "Salka Valka", "is", "长篇小说", 1931, "Vaka-Helgafell"),
        ],
    },
    "627": {
        "zh": "胡安·拉蒙·希梅内斯", "native": "Juan Ramón Jiménez", "lang_iso": "es", "script": "Latin (LTR)",
        "works": [
            ("Platero y yo", "小银与我", "Platero and I", "es", "散文与随笔", 1914, "Cátedra"),
            ("Diario de un poeta recién casado", "新婚诗人日记", "Diary of a Newlywed Poet", "es", "诗集", 1917, "Cátedra"),
            ("Eternidades", "永恒", "Eternities", "es", "诗集", 1918, "Taurus / Cátedra"),
        ],
    },
    "628": {
        "zh": "阿尔贝·加缪", "native": "Albert Camus", "lang_iso": "fr", "script": "Latin (LTR)",
        "works": [
            ("L'Étranger", "局外人", "The Stranger", "fr", "长篇小说", 1942, "Gallimard – Pléiade"),
            ("La Peste", "鼠疫", "The Plague", "fr", "长篇小说", 1947, "Gallimard – Pléiade"),
            ("Le Mythe de Sisyphe", "西西弗神话", "The Myth of Sisyphus", "fr", "散文与随笔", 1942, "Gallimard – Pléiade"),
        ],
    },
    "629": {
        "zh": "鲍里斯·帕斯捷尔纳克", "native": "Борис Леонидович Пастернак", "lang_iso": "ru", "script": "Cyrillic (LTR)",
        "note_extra": "在苏联当局政治压力下被迫拒绝领奖",
        "works": [
            ("Доктор Живаго", "日瓦戈医生", "Doctor Zhivago", "ru", "长篇小说", 1957, "Азбука / Слово"),
            ("Сестра моя — жизнь", "生活——我的姐妹", "My Sister, Life", "ru", "诗集", 1922, "Наука / Азбука"),
            ("Охранная грамота", "安全保护证", "Safe Conduct", "ru", "回忆录与纪实", 1931, "Азбука"),
        ],
    },
    "630": {
        "zh": "萨瓦多尔·夸西莫多", "native": "Salvatore Quasimodo", "lang_iso": "it", "script": "Latin (LTR)",
        "works": [
            ("Acque e terre", "水与土", "Waters and Lands", "it", "诗集", 1930, "Mondadori"),
            ("Ed è subito sera", "转瞬即逝的黄昏", "And Suddenly It's Evening", "it", "诗集", 1942, "Mondadori"),
            ("Giorno dopo giorno", "日复一日", "Day After Day", "it", "诗集", 1947, "Mondadori"),
        ],
    },
    "631": {
        "zh": "圣琼·佩斯", "native": "Saint-John Perse", "lang_iso": "fr", "script": "Latin (LTR)",
        "works": [
            ("Anabase", "远征", "Anabasis", "fr", "诗集", 1924, "Gallimard – Pléiade"),
            ("Amers", "海标", "Seamarks", "fr", "诗集", 1957, "Gallimard – Pléiade"),
            ("Exil", "流放", "Exile", "fr", "诗集", 1942, "Gallimard – Pléiade"),
        ],
    },
    "633": {
        "zh": "伊沃·安德里奇", "native": "Ivo Andrić", "lang_iso": "sh", "script": "Latin/Cyrillic (LTR)",
        "works": [
            ("Na Drini ćuprija", "德里纳河上的桥", "The Bridge on the Drina", "sh", "长篇小说", 1945, "Laguna / Prosveta"),
            ("Travnička hronika", "特拉夫尼克纪事", "Bosnian Chronicle", "sh", "长篇小说", 1945, "Laguna / Prosveta"),
            ("Prokleta avlija", "被诅咒的院子", "The Damned Yard", "sh", "长篇小说", 1954, "Laguna / Prosveta"),
        ],
    },
    "634": {
        "zh": "约翰·斯坦贝克", "native": "John Steinbeck", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("The Grapes of Wrath", "愤怒的葡萄", "The Grapes of Wrath", "en", "长篇小说", 1939, "Library of America / Penguin"),
            ("East of Eden", "伊甸之东", "East of Eden", "en", "长篇小说", 1952, "Penguin Classics"),
            ("Of Mice and Men", "人鼠之间", "Of Mice and Men", "en", "长篇小说", 1937, "Library of America / Penguin"),
        ],
    },
    "635": {
        "zh": "乔治·塞菲里斯", "native": "Γιώργος Σεφέρης", "lang_iso": "el", "script": "Greek (LTR)",
        "works": [
            ("Μυθιστόρημα", "神话与历史", "Mythistorema", "el", "诗集", 1935, "Ikaros"),
            ("Στροφή", "转折点", "Turning Point", "el", "诗集", 1931, "Ikaros"),
            ("Ημερολόγιο Καταστρώματος", "航海日志", "Logbook", "el", "诗集", 1940, "Ikaros"),
        ],
    },
    "637": {
        "zh": "让-保罗·萨特", "native": "Jean-Paul Sartre", "lang_iso": "fr", "script": "Latin (LTR)",
        "note_extra": "主动拒绝领奖",
        "works": [
            ("La Nausée", "恶心", "Nausea", "fr", "长篇小说", 1938, "Gallimard – Pléiade"),
            ("Huis clos", "禁闭", "No Exit", "fr", "戏剧", 1944, "Gallimard – Pléiade"),
            ("Les Mots", "词语", "The Words", "fr", "回忆录与纪实", 1964, "Gallimard – Pléiade"),
        ],
    },
    "638": {
        "zh": "米哈伊尔·肖洛霍夫", "native": "Михаил Александрович Шолохов", "lang_iso": "ru", "script": "Cyrillic (LTR)",
        "works": [
            ("Тихий Дон", "静静的顿河", "And Quiet Flows the Don", "ru", "长篇小说", 1928, "Наука / Азбука"),
            ("Поднятая целина", "被开垦的处女地", "Virgin Soil Upturned", "ru", "长篇小说", 1932, "Азбука"),
            ("Судьба человека", "一个人的遭遇", "Fate of a Man", "ru", "中短篇小说集", 1956, "Азбука"),
        ],
    },
    "639": {
        "zh": "萨缪尔·约瑟夫·阿格农", "native": "שמואל יוסף עגנון", "lang_iso": "he", "script": "Hebrew (RTL)",
        "works": [
            ("הכנסת כלה", "嫁女记", "The Bridal Canopy", "he", "长篇小说", 1931, "Schocken Publishing House"),
            ("אורח נטה ללון", "过夜的客人", "A Guest for the Night", "he", "长篇小说", 1939, "Schocken Publishing House"),
            ("תמול שלשום", "前天", "Only Yesterday", "he", "长篇小说", 1945, "Schocken Publishing House"),
        ],
    },
    "640": {
        "zh": "内莉·萨克斯", "native": "Nelly Sachs", "lang_iso": "de", "script": "Latin (LTR)",
        "works": [
            ("In den Wohnungen des Todes", "在死亡的寓所中", "In the Habitations of Death", "de", "诗集", 1947, "Suhrkamp"),
            ("Sternverdunkelung", "星辰的黯淡", "Eclipse of the Stars", "de", "诗集", 1949, "Suhrkamp"),
            ("Eli: Ein Mysterienspiel vom Leiden Israels", "以利：以色列苦难神秘剧", "Eli", "de", "戏剧", 1951, "Suhrkamp"),
        ],
    },
    "641": {
        "zh": "米格尔·安赫尔·阿斯图里亚斯", "native": "Miguel Ángel Asturias", "lang_iso": "es", "script": "Latin (LTR)",
        "works": [
            ("El Señor Presidente", "总统先生", "The President", "es", "长篇小说", 1946, "Cátedra / ALLCA XX"),
            ("Hombres de maíz", "玉米人", "Men of Maize", "es", "长篇小说", 1949, "Cátedra / ALLCA XX"),
            ("Leyendas de Guatemala", "危地马拉传说", "Legends of Guatemala", "es", "中短篇小说集", 1930, "Cátedra"),
        ],
    },
    "642": {
        "zh": "川端康成", "native": "川端康成", "lang_iso": "ja", "script": "CJK (LTR)",
        "works": [
            ("雪国", "雪国", "Snow Country", "ja", "长篇小说", 1937, "新潮社 / 岩波書店"),
            ("千羽鶴", "千只鹤", "Thousand Cranes", "ja", "长篇小说", 1952, "新潮社"),
            ("古都", "古都", "The Old Capital", "ja", "长篇小说", 1962, "新潮社"),
        ],
    },
    "643": {
        "zh": "萨缪尔·贝克特", "native": "Samuel Beckett", "lang_iso": "fr; en", "script": "Latin (LTR)",
        "works": [
            ("En attendant Godot", "等待戈多", "Waiting for Godot", "fr", "戏剧", 1952, "Les Éditions de Minuit"),
            ("Molloy", "莫洛伊", "Molloy", "fr", "长篇小说", 1951, "Les Éditions de Minuit"),
            ("Murphy", "墨菲", "Murphy", "en", "长篇小说", 1938, "Faber & Faber / Grove Press"),
        ],
    },
    "644": {
        "zh": "亚历山大·索尔仁尼琴", "native": "Александр Исаевич Солженицын", "lang_iso": "ru", "script": "Cyrillic (LTR)",
        "note_extra": "1970年因政治原因未能赴斯德哥尔摩领奖，1974年被驱逐后补领",
        "works": [
            ("Один день Ивана Денисовича", "伊万·杰尼索维奇的一天", "One Day in the Life of Ivan Denisovich", "ru", "长篇小说", 1962, "Время / YMCA-Press"),
            ("Раковый корпус", "癌病房", "Cancer Ward", "ru", "长篇小说", 1968, "Время / YMCA-Press"),
            ("Архипелаг ГУЛАГ", "古拉格群岛", "The Gulag Archipelago", "ru", "回忆录与纪实", 1973, "Время / YMCA-Press"),
        ],
    },
    "645": {
        "zh": "巴勃罗·聂鲁达", "native": "Pablo Neruda", "lang_iso": "es", "script": "Latin (LTR)",
        "works": [
            ("Veinte poemas de amor y una canción desesperada", "二十首情诗和一首绝望的歌", "Twenty Love Poems and a Song of Despair", "es", "诗集", 1924, "Cátedra / Seix Barral"),
            ("Residencia en la tierra", "大地上的居所", "Residence on Earth", "es", "诗集", 1933, "Cátedra"),
            ("Canto general", "漫歌", "Canto General", "es", "诗集", 1950, "Cátedra / Seix Barral"),
        ],
    },
    "647": {
        "zh": "海因里希·伯尔", "native": "Heinrich Böll", "lang_iso": "de", "script": "Latin (LTR)",
        "works": [
            ("Ansichten eines Clowns", "一个小丑的意见", "The Clown", "de", "长篇小说", 1963, "Kiepenheuer & Witsch"),
            ("Billard um halbzehn", "九点半钟的台球", "Billiards at Half-Past Nine", "de", "长篇小说", 1959, "Kiepenheuer & Witsch"),
            ("Gruppenbild mit Dame", "女士及众生相", "Group Portrait with Lady", "de", "长篇小说", 1971, "Kiepenheuer & Witsch"),
        ],
    },
    "648": {
        "zh": "帕特里克·怀特", "native": "Patrick White", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("Voss", "沃斯", "Voss", "en", "长篇小说", 1957, "Penguin / Vintage"),
            ("The Tree of Man", "人之树", "The Tree of Man", "en", "长篇小说", 1955, "Penguin / Vintage"),
            ("Riders in the Chariot", "乘战车的人", "Riders in the Chariot", "en", "长篇小说", 1961, "Penguin / Vintage"),
        ],
    },
    "649": {
        "zh": "埃温德·约翰逊", "native": "Eyvind Johnson", "lang_iso": "sv", "script": "Latin (LTR)",
        "works": [
            ("Strändernas svall", "海滨浪涌（重返伊萨卡）", "Return to Ithaca", "sv", "长篇小说", 1946, "Albert Bonniers Förlag"),
            ("Romanen om Olof", "奥洛夫的故事", "The Novel about Olof", "sv", "长篇小说", 1934, "Albert Bonniers Förlag"),
            ("Hans nådes tid", "阁下的时代", "The Days of His Grace", "sv", "长篇小说", 1960, "Albert Bonniers Förlag"),
        ],
    },
    "650": {
        "zh": "哈里·马丁松", "native": "Harry Martinson", "lang_iso": "sv", "script": "Latin (LTR)",
        "works": [
            ("Aniara", "阿尼阿拉号", "Aniara", "sv", "诗集", 1956, "Albert Bonniers Förlag"),
            ("Nässlorna blomma", "荨麻开花", "Flowering Nettle", "sv", "长篇小说", 1935, "Albert Bonniers Förlag"),
            ("Vägen till Klockrike", "通往钟王国之路", "The Road", "sv", "长篇小说", 1948, "Albert Bonniers Förlag"),
        ],
    },
    "651": {
        "zh": "埃乌杰尼奥·蒙塔莱", "native": "Eugenio Montale", "lang_iso": "it", "script": "Latin (LTR)",
        "works": [
            ("Ossi di seppia", "乌贼骨", "Cuttlefish Bones", "it", "诗集", 1925, "Mondadori – I Meridiani"),
            ("Le occasioni", "机缘", "The Occasions", "it", "诗集", 1939, "Mondadori – I Meridiani"),
            ("La bufera e altro", "风暴及其他", "The Storm and Other Things", "it", "诗集", 1956, "Mondadori – I Meridiani"),
        ],
    },
    "652": {
        "zh": "索尔·贝娄", "native": "Saul Bellow", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("Herzog", "赫索格", "Herzog", "en", "长篇小说", 1964, "Library of America / Penguin"),
            ("The Adventures of Augie March", "奥吉·马奇历险记", "The Adventures of Augie March", "en", "长篇小说", 1953, "Library of America / Penguin"),
            ("Humboldt's Gift", "洪堡的礼物", "Humboldt's Gift", "en", "长篇小说", 1975, "Library of America / Penguin"),
        ],
    },
    "653": {
        "zh": "维森特·阿莱克桑德雷", "native": "Vicente Aleixandre", "lang_iso": "es", "script": "Latin (LTR)",
        "works": [
            ("La destrucción o el amor", "毁灭或爱情", "Destruction or Love", "es", "诗集", 1935, "Cátedra"),
            ("Sombra del paraíso", "天堂的影子", "Shadow of Paradise", "es", "诗集", 1944, "Cátedra"),
            ("Espadas como labios", "唇如利剑", "Swords Like Lips", "es", "诗集", 1932, "Castalia / Cátedra"),
        ],
    },
    "654": {
        "zh": "艾萨克·巴什维斯·辛格", "native": "יצחק באַשעוויס זינגער", "lang_iso": "yi", "script": "Hebrew (RTL)",
        "works": [
            ("דער שׂטן אין גאָריי", "戈雷的撒旦", "Satan in Goray", "yi", "长篇小说", 1935, "Yiddish Book Center / Farrar Straus"),
            ("גימפּל תּם", "傻瓜吉姆佩尔", "Gimpel the Fool", "yi", "中短篇小说集", 1945, "Yiddish Book Center / Farrar Straus"),
            ("די פֿאַמיליע מושקאַט", "莫斯卡特一家", "The Family Moskat", "yi", "长篇小说", 1950, "Yiddish Book Center"),
        ],
    },
    "655": {
        "zh": "奥季塞乌斯·埃利蒂斯", "native": "Οδυσσέας Ελύτης", "lang_iso": "el", "script": "Greek (LTR)",
        "works": [
            ("Το Άξιον Εστί", "英雄挽歌（神圣颂）", "The Axion Esti", "el", "诗集", 1959, "Ikaros"),
            ("Προσανατολισμοί", "方向", "Orientations", "el", "诗集", 1940, "Ikaros"),
            ("Ήλιος ο Πρώτος", "太阳第一", "Sun the First", "el", "诗集", 1943, "Ikaros"),
        ],
    },
    "657": {
        "zh": "切斯瓦夫·米沃什", "native": "Czesław Miłosz", "lang_iso": "pl; en", "script": "Latin (LTR)",
        "works": [
            ("Zniewolony umysł", "被禁锢的头脑", "The Captive Mind", "pl", "散文与随笔", 1953, "Wydawnictwo Literackie"),
            ("Dolina Issy", "伊萨谷", "The Issa Valley", "pl", "长篇小说", 1955, "Wydawnictwo Literackie"),
            ("Ocalenie", "拯救", "Rescue", "pl", "诗集", 1945, "Wydawnictwo Literackie"),
        ],
    },
    "658": {
        "zh": "埃利亚斯·卡内蒂", "native": "Elias Canetti", "lang_iso": "de", "script": "Latin (LTR)",
        "works": [
            ("Die Blendung", "迷惘", "Auto-da-Fé", "de", "长篇小说", 1935, "Carl Hanser / Fischer"),
            ("Masse und Macht", "群众与权力", "Crowds and Power", "de", "史学与哲学", 1960, "Carl Hanser / Fischer"),
            ("Die gerettete Zunge", "获救的舌头", "The Tongue Set Free", "de", "回忆录与纪实", 1977, "Carl Hanser / Fischer"),
        ],
    },
    "659": {
        "zh": "加夫列尔·加西亚·马尔克斯", "native": "Gabriel García Márquez", "lang_iso": "es", "script": "Latin (LTR)",
        "works": [
            ("Cien años de soledad", "百年孤独", "One Hundred Years of Solitude", "es", "长篇小说", 1967, "Cátedra / Penguin Random House"),
            ("El amor en los tiempos del cólera", "霍乱时期的爱情", "Love in the Time of Cholera", "es", "长篇小说", 1985, "Penguin Random House"),
            ("El otoño del patriarca", "族长的秋天", "The Autumn of the Patriarch", "es", "长篇小说", 1975, "Penguin Random House"),
        ],
    },
    "660": {
        "zh": "威廉·戈尔丁", "native": "William Golding", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("Lord of the Flies", "蝇王", "Lord of the Flies", "en", "长篇小说", 1954, "Faber & Faber"),
            ("The Inheritors", "继承者", "The Inheritors", "en", "长篇小说", 1955, "Faber & Faber"),
            ("The Spire", "尖塔", "The Spire", "en", "长篇小说", 1964, "Faber & Faber"),
        ],
    },
    "661": {
        "zh": "雅罗斯拉夫·塞弗尔特", "native": "Jaroslav Seifert", "lang_iso": "cs", "script": "Latin (LTR)",
        "works": [
            ("Morový sloup", "黑死病纪念柱", "The Plague Column", "cs", "诗集", 1977, "Akropolis / Československý spisovatel"),
            ("Maminka", "母亲", "Mother", "cs", "诗集", 1954, "Akropolis"),
            ("Všecky krásy světa", "世界之美", "All the Beauties of the World", "cs", "回忆录与纪实", 1981, "Akropolis"),
        ],
    },
    "662": {
        "zh": "克洛德·西蒙", "native": "Claude Simon", "lang_iso": "fr", "script": "Latin (LTR)",
        "works": [
            ("La Route des Flandres", "弗兰德公路", "The Flanders Road", "fr", "长篇小说", 1960, "Gallimard – Pléiade / Minuit"),
            ("Les Géorgiques", "农事诗", "The Georgics", "fr", "长篇小说", 1981, "Gallimard – Pléiade / Minuit"),
            ("Le Vent", "风", "The Wind", "fr", "长篇小说", 1957, "Les Éditions de Minuit"),
        ],
    },
    "663": {
        "zh": "沃莱·索因卡", "native": "Wole Soyinka", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("Death and the King's Horseman", "死亡与国王的侍从", "Death and the King's Horseman", "en", "戏剧", 1975, "Methuen / Norton"),
            ("A Dance of the Forests", "森林之舞", "A Dance of the Forests", "en", "戏剧", 1963, "Oxford University Press"),
            ("Aké: The Years of Childhood", "阿凯：童年岁月", "Aké: The Years of Childhood", "en", "回忆录与纪实", 1981, "Vintage / Methuen"),
        ],
    },
    "664": {
        "zh": "约瑟夫·布罗茨基", "native": "Иосиф Александрович Бродский", "lang_iso": "ru; en", "script": "Cyrillic (LTR)",
        "works": [
            ("Часть речи", "词类", "A Part of Speech", "ru", "诗集", 1977, "Ardis / Азбука"),
            ("Less Than One", "小于一", "Less Than One", "en", "散文与随笔", 1986, "Farrar, Straus and Giroux"),
            ("Watermark", "水印", "Watermark", "en", "散文与随笔", 1992, "Farrar, Straus and Giroux"),
        ],
    },
    "665": {
        "zh": "纳吉布·马哈福兹", "native": "نجيب محفوظ", "lang_iso": "ar", "script": "Arabic (RTL)",
        "works": [
            ("بين القصرين", "宫间街（开罗三部曲之一）", "Palace Walk", "ar", "长篇小说", 1956, "Dar El Shorouk"),
            ("أولاد حارتنا", "我们街区的孩子们", "Children of Gebelawi", "ar", "长篇小说", 1959, "Dar Al-Adab / Dar El Shorouk"),
            ("زقاق المدق", "梅达格胡同", "Midaq Alley", "ar", "长篇小说", 1947, "Dar El Shorouk"),
        ],
    },
    "666": {
        "zh": "卡米洛·何塞·塞拉", "native": "Camilo José Cela", "lang_iso": "es", "script": "Latin (LTR)",
        "works": [
            ("La familia de Pascual Duarte", "帕斯夸尔·杜阿尔特一家", "The Family of Pascual Duarte", "es", "长篇小说", 1942, "Destino / Austral"),
            ("La colmena", "蜂巢", "The Hive", "es", "长篇小说", 1951, "Cátedra"),
            ("Viaje a la Alcarria", "阿尔卡里亚之旅", "Journey to the Alcarria", "es", "散文与随笔", 1948, "Espasa / Austral"),
        ],
    },
    "667": {
        "zh": "奥克塔维奥·帕斯", "native": "Octavio Paz", "lang_iso": "es", "script": "Latin (LTR)",
        "works": [
            ("El laberinto de la soledad", "孤独的迷宫", "The Labyrinth of Solitude", "es", "散文与随笔", 1950, "Fondo de Cultura Económica / Cátedra"),
            ("Piedra de sol", "太阳石", "Sunstone", "es", "诗集", 1957, "Fondo de Cultura Económica"),
            ("Libertad bajo palabra", "假释的自由", "Freedom Under Parole", "es", "诗集", 1949, "Cátedra"),
        ],
    },
    "668": {
        "zh": "内丁·戈迪默", "native": "Nadine Gordimer", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("The Conservationist", "自然资源保护论者", "The Conservationist", "en", "长篇小说", 1974, "Bloomsbury / Penguin"),
            ("Burger's Daughter", "伯格的女儿", "Burger's Daughter", "en", "长篇小说", 1979, "Bloomsbury / Penguin"),
            ("July's People", "七月的人民", "July's People", "en", "长篇小说", 1981, "Bloomsbury / Penguin"),
        ],
    },
    "669": {
        "zh": "德里克·沃尔科特", "native": "Derek Walcott", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("Omeros", "奥梅罗斯", "Omeros", "en", "诗集", 1990, "Farrar, Straus and Giroux / Faber"),
            ("In a Green Night", "在绿夜里", "In a Green Night", "en", "诗集", 1962, "Jonathan Cape"),
            ("Dream on Monkey Mountain", "猴山之梦", "Dream on Monkey Mountain", "en", "戏剧", 1970, "Farrar, Straus and Giroux"),
        ],
    },
    "670": {
        "zh": "托妮·莫里森", "native": "Toni Morrison", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("Beloved", "宠儿", "Beloved", "en", "长篇小说", 1987, "Alfred A. Knopf / Vintage"),
            ("Song of Solomon", "所罗门之歌", "Song of Solomon", "en", "长篇小说", 1977, "Alfred A. Knopf / Vintage"),
            ("The Bluest Eye", "最蓝的眼睛", "The Bluest Eye", "en", "长篇小说", 1970, "Vintage"),
        ],
    },
    "671": {
        "zh": "大江健三郎", "native": "大江健三郎", "lang_iso": "ja", "script": "CJK (LTR)",
        "works": [
            ("個人的な体験", "个人的体验", "A Personal Matter", "ja", "长篇小说", 1964, "新潮社"),
            ("万延元年のフットボール", "万延元年的足球队", "The Silent Cry", "ja", "长篇小说", 1967, "講談社"),
            ("飼育", "饲育", "Prize Stock", "ja", "中短篇小说集", 1958, "新潮社"),
        ],
    },
    "672": {
        "zh": "谢默斯·希尼", "native": "Seamus Heaney", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("Death of a Naturalist", "自然主义者之死", "Death of a Naturalist", "en", "诗集", 1966, "Faber & Faber"),
            ("North", "北方", "North", "en", "诗集", 1975, "Faber & Faber"),
            ("Field Work", "田野作业", "Field Work", "en", "诗集", 1979, "Faber & Faber"),
        ],
    },
    "673": {
        "zh": "维斯瓦娃·辛波丝卡", "native": "Wisława Szymborska", "lang_iso": "pl", "script": "Latin (LTR)",
        "works": [
            ("Sto pociech", "一百个乐趣", "No End of Fun", "pl", "诗集", 1967, "PIW / Znak"),
            ("Ludzie na moście", "桥上的人们", "People on a Bridge", "pl", "诗集", 1986, "Znak / a5"),
            ("Koniec i początek", "结束与开始", "The End and the Beginning", "pl", "诗集", 1993, "Wydawnictwo a5"),
        ],
    },
    "674": {
        "zh": "达里奥·福", "native": "Dario Fo", "lang_iso": "it", "script": "Latin (LTR)",
        "works": [
            ("Mistero buffo", "滑稽神秘剧", "Mistero Buffo", "it", "戏剧", 1969, "Einaudi"),
            ("Morte accidentale di un anarchico", "一个无政府主义者的意外死亡", "Accidental Death of an Anarchist", "it", "戏剧", 1970, "Einaudi"),
            ("Non si paga! Non si paga!", "不付钱，不付钱！", "Can't Pay? Won't Pay!", "it", "戏剧", 1974, "Einaudi"),
        ],
    },
    "675": {
        "zh": "若泽·萨拉马戈", "native": "José Saramago", "lang_iso": "pt", "script": "Latin (LTR)",
        "works": [
            ("Ensaio sobre a Cegueira", "失明症漫记", "Blindness", "pt", "长篇小说", 1995, "Porto Editora / Caminho"),
            ("Memorial do Convento", "修道院纪事", "Baltasar and Blimunda", "pt", "长篇小说", 1982, "Porto Editora / Caminho"),
            ("O Evangelho Segundo Jesus Cristo", "耶稣基督福音", "The Gospel According to Jesus Christ", "pt", "长篇小说", 1991, "Porto Editora"),
        ],
    },
    "676": {
        "zh": "君特·格拉斯", "native": "Günter Grass", "lang_iso": "de", "script": "Latin (LTR)",
        "works": [
            ("Die Blechtrommel", "铁皮鼓", "The Tin Drum", "de", "长篇小说", 1959, "Steidl"),
            ("Katz und Maus", "猫与鼠", "Cat and Mouse", "de", "长篇小说", 1961, "Steidl"),
            ("Hundejahre", "狗年月", "Dog Years", "de", "长篇小说", 1963, "Steidl"),
        ],
    },
    "734": {
        "zh": "高行健", "native": "高行健", "lang_iso": "zh; fr", "script": "CJK (LTR)",
        "works": [
            ("靈山", "灵山", "Soul Mountain", "zh", "长篇小说", 1990, "聯經出版"),
            ("一個人的聖經", "一个人的圣经", "One Man's Bible", "zh", "长篇小说", 1999, "聯經出版"),
            ("車站", "车站", "Bus Stop", "zh", "戏剧", 1983, "聯經出版 / Lansman"),
        ],
    },
    "747": {
        "zh": "V·S·奈保尔", "native": "V. S. Naipaul", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("A House for Mr Biswas", "毕斯瓦斯先生的房子", "A House for Mr Biswas", "en", "长篇小说", 1961, "Picador / Vintage"),
            ("A Bend in the River", "大河湾", "A Bend in the River", "en", "长篇小说", 1979, "Picador / Vintage"),
            ("The Enigma of Arrival", "抵达之谜", "The Enigma of Arrival", "en", "长篇小说", 1987, "Picador / Vintage"),
        ],
    },
    "761": {
        "zh": "凯尔泰斯·伊姆雷", "native": "Kertész Imre", "lang_iso": "hu", "script": "Latin (LTR)",
        "works": [
            ("Sorstalanság", "无命运的人生", "Fatelessness", "hu", "长篇小说", 1975, "Magvető"),
            ("A kudarc", "惨败", "Fiasco", "hu", "长篇小说", 1988, "Magvető"),
            ("Kaddis a meg nem született gyermekért", "为未出生的孩子祈祷", "Kaddish for an Unborn Child", "hu", "长篇小说", 1990, "Magvető"),
        ],
    },
    "763": {
        "zh": "J·M·库切", "native": "J. M. Coetzee", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("Disgrace", "耻", "Disgrace", "en", "长篇小说", 1999, "Vintage / Secker & Warburg"),
            ("Waiting for the Barbarians", "等待野蛮人", "Waiting for the Barbarians", "en", "长篇小说", 1980, "Vintage"),
            ("Life & Times of Michael K", "迈克尔·K的生活和时代", "Life & Times of Michael K", "en", "长篇小说", 1983, "Vintage"),
        ],
    },
    "782": {
        "zh": "埃尔弗里德·耶利内克", "native": "Elfriede Jelinek", "lang_iso": "de", "script": "Latin (LTR)",
        "works": [
            ("Die Klavierspielerin", "钢琴教师", "The Piano Teacher", "de", "长篇小说", 1983, "Rowohlt"),
            ("Die Liebhaberinnen", "女情人们", "Women as Lovers", "de", "长篇小说", 1975, "Rowohlt"),
            ("Die Kinder der Toten", "死者的孩子们", "The Children of the Dead", "de", "长篇小说", 1995, "Rowohlt"),
        ],
    },
    "801": {
        "zh": "哈罗德·品特", "native": "Harold Pinter", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("The Birthday Party", "生日派对", "The Birthday Party", "en", "戏剧", 1957, "Faber & Faber"),
            ("The Caretaker", "看管人", "The Caretaker", "en", "戏剧", 1960, "Faber & Faber"),
            ("The Homecoming", "回家", "The Homecoming", "en", "戏剧", 1965, "Faber & Faber"),
        ],
    },
    "808": {
        "zh": "奥尔汗·帕穆克", "native": "Orhan Pamuk", "lang_iso": "tr", "script": "Latin (LTR)",
        "works": [
            ("Benim Adım Kırmızı", "我的名字叫红", "My Name Is Red", "tr", "长篇小说", 1998, "Yapı Kredi Yayınları"),
            ("Kar", "雪", "Snow", "tr", "长篇小说", 2002, "Yapı Kredi Yayınları"),
            ("İstanbul: Hatıralar ve Şehir", "伊斯坦布尔：一座城市的记忆", "Istanbul: Memories and the City", "tr", "回忆录与纪实", 2003, "Yapı Kredi Yayınları"),
        ],
    },
    "817": {
        "zh": "多丽丝·莱辛", "native": "Doris Lessing", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("The Golden Notebook", "金色笔记", "The Golden Notebook", "en", "长篇小说", 1962, "HarperPerennial / Fourth Estate"),
            ("The Grass Is Singing", "野草在歌唱", "The Grass Is Singing", "en", "长篇小说", 1950, "Fourth Estate"),
            ("The Fifth Child", "第五个孩子", "The Fifth Child", "en", "长篇小说", 1988, "Jonathan Cape / Vintage"),
        ],
    },
    "832": {
        "zh": "让-马里·古斯塔夫·勒克莱齐奥", "native": "J. M. G. Le Clézio", "lang_iso": "fr", "script": "Latin (LTR)",
        "works": [
            ("Désert", "沙漠", "Desert", "fr", "长篇小说", 1980, "Gallimard"),
            ("Le Procès-Verbal", "诉讼笔录", "The Interrogation", "fr", "长篇小说", 1963, "Gallimard"),
            ("Le Chercheur d'or", "寻金者", "The Prospector", "fr", "长篇小说", 1985, "Gallimard"),
        ],
    },
    "844": {
        "zh": "赫塔·米勒", "native": "Herta Müller", "lang_iso": "de", "script": "Latin (LTR)",
        "works": [
            ("Atemschaukel", "呼吸秋千", "The Hunger Angel", "de", "长篇小说", 2009, "Carl Hanser"),
            ("Herztier", "心兽", "The Land of Green Plums", "de", "长篇小说", 1994, "Rowohlt / Carl Hanser"),
            ("Niederungen", "低地", "Nadirs", "de", "中短篇小说集", 1982, "Carl Hanser"),
        ],
    },
    "854": {
        "zh": "马里奥·巴尔加斯·略萨", "native": "Mario Vargas Llosa", "lang_iso": "es", "script": "Latin (LTR)",
        "works": [
            ("La ciudad y los perros", "城市与狗", "The Time of the Hero", "es", "长篇小说", 1963, "Alfaguara"),
            ("Conversación en La Catedral", "酒吧长谈", "Conversation in the Cathedral", "es", "长篇小说", 1969, "Alfaguara"),
            ("La fiesta del Chivo", "公羊的节日", "The Feast of the Goat", "es", "长篇小说", 2000, "Alfaguara"),
        ],
    },
    "868": {
        "zh": "托马斯·特兰斯特勒默", "native": "Tomas Tranströmer", "lang_iso": "sv", "script": "Latin (LTR)",
        "works": [
            ("17 dikter", "十七首诗", "17 Poems", "sv", "诗集", 1954, "Albert Bonniers Förlag"),
            ("Östersjöar", "波罗的海", "Baltics", "sv", "诗集", 1974, "Albert Bonniers Förlag"),
            ("Sorgegondolen", "悲哀贡多拉", "The Sorrow Gondola", "sv", "诗集", 1996, "Albert Bonniers Förlag"),
        ],
    },
    "880": {
        "zh": "莫言", "native": "莫言", "lang_iso": "zh", "script": "CJK (LTR)",
        "works": [
            ("红高粱家族", "红高粱家族", "Red Sorghum", "zh", "长篇小说", 1987, "浙江文艺出版社 / 人民文学出版社"),
            ("丰乳肥臀", "丰乳肥臀", "Big Breasts and Wide Hips", "zh", "长篇小说", 1995, "浙江文艺出版社"),
            ("生死疲劳", "生死疲劳", "Life and Death Are Wearing Me Out", "zh", "长篇小说", 2006, "作家出版社 / 浙江文艺出版社"),
        ],
    },
    "892": {
        "zh": "艾丽丝·门罗", "native": "Alice Munro", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("Runaway", "逃离", "Runaway", "en", "中短篇小说集", 2004, "McClelland & Stewart / Vintage"),
            ("Dear Life", "亲爱的生活", "Dear Life", "en", "中短篇小说集", 2012, "McClelland & Stewart / Vintage"),
            ("Lives of Girls and Women", "女孩和女人们的生活", "Lives of Girls and Women", "en", "长篇小说", 1971, "Penguin / Vintage"),
        ],
    },
    "912": {
        "zh": "帕特里克·莫迪亚诺", "native": "Patrick Modiano", "lang_iso": "fr", "script": "Latin (LTR)",
        "works": [
            ("Rue des Boutiques Obscures", "暗店街", "Missing Person", "fr", "长篇小说", 1978, "Gallimard"),
            ("Dora Bruder", "多拉·布吕代", "Dora Bruder", "fr", "回忆录与纪实", 1997, "Gallimard"),
            ("La Place de l'Étoile", "星形广场", "La Place de l'Étoile", "fr", "长篇小说", 1968, "Gallimard"),
        ],
    },
    "924": {
        "zh": "斯韦特兰娜·阿列克谢耶维奇", "native": "Светлана Александровна Алексиевич", "lang_iso": "ru", "script": "Cyrillic (LTR)",
        "works": [
            ("У войны не женское лицо", "战争中没有女性", "The Unwomanly Face of War", "ru", "回忆录与纪实", 1985, "Время"),
            ("Чернобыльская молитва", "切尔诺贝利的祭祷", "Voices from Chernobyl", "ru", "回忆录与纪实", 1997, "Время"),
            ("Время секонд хэнд", "二手时间", "Secondhand Time", "ru", "回忆录与纪实", 2013, "Время"),
        ],
    },
    "937": {
        "zh": "鲍勃·迪伦", "native": "Bob Dylan", "lang_iso": "en", "script": "Latin (LTR)",
        "note_extra": "缺席2016年颁奖礼，2017年补领奖章并提交Nobel Lecture",
        "works": [
            ("The Lyrics: 1961–2012", "歌词全集（1961–2012）", "The Lyrics: 1961–2012", "en", "歌词与文集", 2014, "Simon & Schuster"),
            ("Chronicles: Volume One", "编年史（第一卷）", "Chronicles: Volume One", "en", "回忆录与纪实", 2004, "Simon & Schuster"),
            ("Tarantula", "狼蛛", "Tarantula", "en", "散文与随笔", 1971, "Scribner"),
        ],
    },
    "947": {
        "zh": "石黑一雄", "native": "Kazuo Ishiguro", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("The Remains of the Day", "长日将尽", "The Remains of the Day", "en", "长篇小说", 1989, "Faber & Faber"),
            ("Never Let Me Go", "莫失莫忘", "Never Let Me Go", "en", "长篇小说", 2005, "Faber & Faber"),
            ("An Artist of the Floating World", "浮世画家", "An Artist of the Floating World", "en", "长篇小说", 1986, "Faber & Faber"),
        ],
    },
    "979": {
        "zh": "奥尔加·托卡尔丘克", "native": "Olga Tokarczuk", "lang_iso": "pl", "script": "Latin (LTR)",
        "note_extra": "2018年奖项延后至2019年公布",
        "works": [
            ("Bieguni", "云游", "Flights", "pl", "长篇小说", 2007, "Wydawnictwo Literackie"),
            ("Księgi Jakubowe", "雅各布之书", "The Books of Jacob", "pl", "长篇小说", 2014, "Wydawnictwo Literackie"),
            ("Prowadź swój pług przez kości umarłych", "用你的犁头碾过死者的白骨", "Drive Your Plow Over the Bones of the Dead", "pl", "长篇小说", 2009, "Wydawnictwo Literackie"),
        ],
    },
    "980": {
        "zh": "彼得·汉德克", "native": "Peter Handke", "lang_iso": "de", "script": "Latin (LTR)",
        "works": [
            ("Publikumsbeschimpfung", "骂观众", "Offending the Audience", "de", "戏剧", 1966, "Suhrkamp"),
            ("Wunschloses Unglück", "无欲的悲歌", "A Sorrow Beyond Dreams", "de", "长篇小说", 1972, "Suhrkamp"),
            ("Die Angst des Tormanns beim Elfmeter", "守门员面对罚点球时的焦虑", "The Goalie's Anxiety at the Penalty Kick", "de", "长篇小说", 1970, "Suhrkamp"),
        ],
    },
    "993": {
        "zh": "路易丝·格吕克", "native": "Louise Glück", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("The Wild Iris", "野鸢尾", "The Wild Iris", "en", "诗集", 1992, "Ecco / Farrar, Straus and Giroux"),
            ("Averno", "阿弗尔诺", "Averno", "en", "诗集", 2006, "Farrar, Straus and Giroux"),
            ("Poems 1962–2012", "诗集（1962–2012）", "Poems 1962–2012", "en", "诗集", 2012, "Farrar, Straus and Giroux"),
        ],
    },
    "1004": {
        "zh": "阿卜杜勒-拉扎克·古尔纳", "native": "Abdulrazak Gurnah", "lang_iso": "en", "script": "Latin (LTR)",
        "works": [
            ("Paradise", "天堂", "Paradise", "en", "长篇小说", 1994, "Bloomsbury"),
            ("By the Sea", "海边", "By the Sea", "en", "长篇小说", 2001, "Bloomsbury"),
            ("Afterlives", "来世", "Afterlives", "en", "长篇小说", 2020, "Bloomsbury"),
        ],
    },
    "1017": {
        "zh": "安妮·埃尔诺", "native": "Annie Ernaux", "lang_iso": "fr", "script": "Latin (LTR)",
        "works": [
            ("Les Années", "悠悠岁月", "The Years", "fr", "回忆录与纪实", 2008, "Gallimard"),
            ("La Place", "位置", "A Man's Place", "fr", "回忆录与纪实", 1983, "Gallimard"),
            ("L'Événement", "正发生", "Happening", "fr", "回忆录与纪实", 2000, "Gallimard"),
        ],
    },
    "1032": {
        "zh": "约恩·福瑟", "native": "Jon Fosse", "lang_iso": "nn", "script": "Latin (LTR)",
        "works": [
            ("Septologien", "七部曲", "Septology", "nn", "长篇小说", 2019, "Samlaget"),
            ("Trilogien", "三部曲", "Trilogy", "nn", "长篇小说", 2014, "Samlaget"),
            ("Nokon kjem til å komme", "有人将至", "Someone Is Going to Come", "nn", "戏剧", 1996, "Samlaget"),
        ],
    },
    "1042": {
        "zh": "韩江", "native": "한강", "lang_iso": "ko", "script": "Hangul (LTR)",
        "works": [
            ("채식주의자", "素食者", "The Vegetarian", "ko", "长篇小说", 2007, "창비 (Changbi)"),
            ("소년이 온다", "少年来了", "Human Acts", "ko", "长篇小说", 2014, "창비 (Changbi)"),
            ("작별하지 않는다", "不做告别", "We Do Not Part", "ko", "长篇小说", 2021, "문학동네 (Munhakdongne)"),
        ],
    },
    "1056": {
        "zh": "克拉斯诺霍尔卡伊·拉斯洛", "native": "Krasznahorkai László", "lang_iso": "hu", "script": "Latin (LTR)",
        "works": [
            ("Sátántangó", "撒旦探戈", "Satantango", "hu", "长篇小说", 1985, "Magvető"),
            ("Az ellenállás melankóliája", "反抗的忧郁", "The Melancholy of Resistance", "hu", "长篇小说", 1989, "Magvető"),
            ("Háború és háború", "战争与战争", "War and War", "hu", "长篇小说", 1999, "Magvető"),
        ],
    },
    "1067": {
        "zh": "安妮·卡森", "native": "Anne Carson", "lang_iso": "en", "script": "Latin (LTR)",
        "note_extra": "2026年得主；官网持续更新",
        "works": [
            ("Autobiography of Red", "红的自传", "Autobiography of Red", "en", "诗集", 1998, "Alfred A. Knopf / Vintage"),
            ("Eros the Bittersweet", "苦乐参半的爱欲", "Eros the Bittersweet", "en", "散文与随笔", 1986, "Princeton UP / Dalkey Archive"),
            ("Nox", "夜", "Nox", "en", "散文与随笔", 2010, "New Directions"),
        ],
    },
}


def compute_author_pd(death_year):
    """Return author-level EU/CN 70-year public domain status as of 2026."""
    if not death_year:
        return "版权期内（在世）"
    y = int(death_year)
    if y <= EU_CN_PD_DEATH_YEAR:
        return f"公版（欧盟/中国70年，{y}年逝世）"
    return f"版权期内（{y}年逝世，{y + 71}年欧盟/中国公版）"


def compute_work_pd(death_year, first_pub_year):
    """Return (status_label, is_eu_cn_pd, is_us_pd)."""
    eu_pd = bool(death_year and int(death_year) <= EU_CN_PD_DEATH_YEAR)
    us_pd = bool(first_pub_year and int(first_pub_year) <= US_PD_PUB_YEAR)
    if eu_pd and us_pd:
        return "公版（欧盟/中国70年+美国）", True, True
    if eu_pd:
        return "公版（欧盟/中国70年）", True, False
    if us_pd:
        return "仅美国公版（1930年前首版）", False, True
    return "版权期内", False, False


# Expanded Publishers & Legal Public Domain Repositories (34 entries)
PUBLISHERS_EXPANDED = [
    ("官方档案", "全部语言", "NobelPrize.org – Literature", "官方得主页面、授奖理由、生平、演讲及影音资料", "https://www.nobelprize.org/prizes/literature/"),
    ("官方数据", "全部语言", "Nobel Prize API v2.1", "可检索得主、奖项年份、官方授奖理由等结构化数据（本工具同步数据源）", "https://nobelprize.readme.io/reference/getting-started"),
    ("原文书目索引", "多语言", "Nobel Library", "瑞典学院诺贝尔图书馆书目，用于发现获奖者原文作品及权威版本线索", "https://nobellibrary.org/"),
    ("实体档案", "多语言", "Les Prix Nobel / The Nobel Prizes", "诺贝尔基金会年度出版物，适合收藏演讲及年度材料", "https://www.nobelprize.org/"),
    ("公共领域电子书", "多语言", "Project Gutenberg", "老牌公版电子书库（支持 OPDS/EPUB3 自动检索），适合1930年前首版或公版作家", "https://www.gutenberg.org/"),
    ("公共领域电子书", "英语", "Standard Ebooks", "排版与校勘极精美的公版英文 EPUB，适合直接导入阅读器", "https://standardebooks.org/"),
    ("公共领域电子书", "多语言", "Wikisource（多语种维基文库）", "覆盖法/德/意/西/俄/波/瑞/挪/希/孟加拉等语种，支持 ws-export 一键导出 EPUB", "https://wikisource.org/"),
    ("公共领域电子书", "北欧多语", "Projekt Runeberg", "瑞典/挪威/丹麦/芬兰/冰岛语文学公版宝库（覆盖拉格洛夫、比昂松、汉姆生等）", "https://runeberg.org/"),
    ("公共领域电子书", "法语", "Gallica (BnF)", "法国国家图书馆数字馆藏，大量法语原文高精 PDF/EPUB", "https://gallica.bnf.fr/"),
    ("公共领域电子书", "波兰语", "Wolne Lektury", "波兰官方资助公版文学库（含显克微支、雷蒙特等完整精排 EPUB/PDF 及开放 API）", "https://wolnelektury.pl/"),
    ("公共领域电子书", "意大利语", "Liber Liber", "意大利语公版经典电子书库（含卡尔杜奇、黛莱达、皮兰德娄等）", "https://www.liberliber.it/"),
    ("公共领域电子书", "西班牙语", "Biblioteca Virtual Miguel de Cervantes", "西语经典文学权威公版数字图书馆（含埃切加赖、贝纳文特等）", "https://www.cervantesvirtual.com/"),
    ("公共领域电子书", "德语", "Projekt Gutenberg-DE / Zeno.org", "德语公版文学大型文本库（含蒙森、海泽、霍普特曼、施皮特勒等）", "https://www.projekt-gutenberg.org/"),
    ("公共领域电子书", "意第绪语", "Yiddish Book Center Digital Library", "免费合法的意第绪语数字图书馆（覆盖辛格等意第绪语经典）", "https://www.yiddishbookcenter.org/collections/digital-yiddish-library"),
    ("法语", "法语", "Gallimard – Bibliothèque de la Pléiade", "七星文库：权威校勘、注释、全集（加缪、纪德、萨特、马丁·杜·加尔、西蒙等）", "https://www.gallimard.fr/"),
    ("法语", "法语", "Les Éditions de Minuit", "午夜出版社（贝克特法语原版、克洛德·西蒙等新小说派）", "https://www.leseditionsdeminuit.fr/"),
    ("英语", "英语", "Oxford World's Classics", "带导读、注释的英语经典文本", "https://global.oup.com/academic/content/series/o/oxford-worlds-classics-owc/"),
    ("英语", "英语", "Penguin Classics / Faber & Faber", "英语经典及现代英国/爱尔兰得主核心出版方（艾略特、戈尔丁、品特、希尼、石黑一雄）", "https://www.penguin.co.uk/"),
    ("英语", "英语", "Library of America", "美国作家权威合集与校勘本（刘易斯、奥尼尔、福克纳、斯坦贝克、贝娄等）", "https://www.loa.org/"),
    ("德语", "德语", "Deutscher Klassiker Verlag / S. Fischer", "德语文学批判版与托马斯·曼法兰克福全集版（GKFA）", "https://www.fischerverlage.de/"),
    ("德语", "德语", "Suhrkamp / Insel / Carl Hanser", "德语现当代文学重镇（黑塞、萨克斯、汉德克、卡内蒂、米勒等）", "https://www.suhrkamp.de/"),
    ("意大利语", "意大利语", "Mondadori – I Meridiani", "意大利版“七星文库”（皮兰德娄、蒙塔莱、夸西莫多、黛莱达等）", "https://www.mondadori.it/"),
    ("西班牙语", "西班牙语", "Cátedra / Alfaguara", "西语学术注释版与拉美/西班牙现当代文学原版（马尔克斯、略萨、帕斯、聂鲁达）", "https://www.catedra.com/"),
    ("北欧语系", "瑞典语", "Albert Bonniers Förlag", "瑞典语诺奖得主主要原版社（拉格洛夫、拉格奎斯特、马丁松、特兰斯特勒默等）", "https://www.albertbonniersforlag.se/"),
    ("北欧语系", "挪威语/丹麦语", "Gyldendal / Aschehoug / Samlaget", "挪威语（书面语与新挪威语）与丹麦语权威原版社（汉姆生、温塞特、延森、福瑟）", "https://www.gyldendal.no/"),
    ("日语", "日语", "岩波書店 / 新潮社", "日语经典学术校订本与川端康成、大江健三郎全集", "https://www.iwanami.co.jp/"),
    ("韩语", "韩语", "창비 (Changbi) / 문학동네", "韩江代表作原版出版社", "https://www.changbi.com/"),
    ("波兰语", "波兰语", "PIW / Wydawnictwo Literackie", "波兰经典与米沃什、辛波丝卡、托卡尔丘克权威原版社", "https://www.wydawnictwoliterackie.pl/"),
    ("俄语", "俄语", "Наука / Азбука / Время", "俄语学术版与大众经典版（蒲宁、帕斯捷尔纳克、肖洛霍夫、阿列克谢耶维奇）", "https://www.azbooka.ru/"),
    ("匈牙利语", "匈牙利语", "Magvető", "凯尔泰斯·伊姆雷与克拉斯诺霍尔卡伊·拉斯洛原版出版社", "https://magveto.hu/"),
    ("希腊语", "希腊语", "Ikaros Publishing", "塞菲里斯与埃利蒂斯希腊语原版诗集出版方", "https://ikarosbooks.gr/"),
    ("阿拉伯语/希伯来语", "RTL 语种", "Dar El Shorouk / Schocken", "马哈福兹阿拉伯语原版与阿格农希伯来语原版出版社", "https://www.shorouk.com/"),
    ("图书馆目录", "多语言", "WorldCat", "全球联合目录，查找实体馆藏、版本与 ISBN", "https://www.worldcat.org/"),
    ("法国图书馆", "多语言", "BnF Catalogue général", "法国国家图书馆总目录，精确检索欧洲原版书目与 ISBN", "https://catalogue.bnf.fr/"),
]

# Verified legal public-domain ebook recipes (EU/CN 70y PD authors: death_year <= 1955)
# Every ID / slug below has been verified live against its official open repository.
VERIFIED_PD_RECIPES = {
    "1905-sienkiewicz-01": {
        "laureate_id": "575",
        "source": "wolnelektury",
        "slug": "quo-vadis",
        "title": "Quo vadis",
        "title_zh": "你往何处去",
        "filename": "1905_Henryk_Sienkiewicz_Quo_vadis.epub",
    },
    "1907-kipling-01": {
        "laureate_id": "577",
        "source": "gutenberg",
        "pg_id": 2226,
        "title": "Kim",
        "title_zh": "吉姆",
        "filename": "1907_Rudyard_Kipling_Kim.epub",
    },
    "1909-lagerlof-01": {
        "laureate_id": "579",
        "source": "wikisource",
        "ws_lang": "sv",
        "ws_page": "Gösta Berlings saga",
        "title": "Gösta Berlings saga",
        "title_zh": "约斯塔·贝林的故事",
        "filename": "1909_Selma_Lagerlof_Gosta_Berlings_saga.epub",
    },
    "1910-heyse-01": {
        "laureate_id": "580",
        "source": "gutenberg",
        "pg_id": 7858,
        "title": "L'Arrabbiata",
        "title_zh": "倔姑娘",
        "filename": "1910_Paul_Heyse_L_Arrabbiata.epub",
    },
    "1911-maeterlinck-03": {
        "laureate_id": "581",
        "source": "gutenberg",
        "pg_id": 38527,
        "title": "La Vie des abeilles",
        "title_zh": "蜜蜂的生活",
        "filename": "1911_Maurice_Maeterlinck_La_Vie_des_abeilles.epub",
    },
    "1921-france-03": {
        "laureate_id": "590",
        "source": "gutenberg",
        "pg_id": 36477,
        "title": "Les Dieux ont soif",
        "title_zh": "诸神渴了",
        "filename": "1921_Anatole_France_Les_Dieux_ont_soif.epub",
    },
    "1924-reymont-01": {
        "laureate_id": "594",
        "source": "wolnelektury",
        "slug": "chlopi-czesc-pierwsza-jesien",
        "title": "Chłopi",
        "title_zh": "农民（第一部·秋）",
        "filename": "1924_Wladyslaw_Reymont_Chlopi_Jesien.epub",
    },
    "1925-shaw-01": {
        "laureate_id": "596",
        "source": "gutenberg",
        "pg_id": 3825,
        "title": "Pygmalion",
        "title_zh": "卖花女（皮格马利翁）",
        "filename": "1925_George_Bernard_Shaw_Pygmalion.epub",
    },
    "1929-mann-01": {
        "laureate_id": "602",
        "source": "gutenberg",
        "pg_id": 34811,
        "title": "Buddenbrooks",
        "title_zh": "布登勃洛克一家",
        "filename": "1929_Thomas_Mann_Buddenbrooks.epub",
    },
    "1929-mann-03": {
        "laureate_id": "602",
        "source": "gutenberg",
        "pg_id": 12108,
        "title": "Der Tod in Venedig",
        "title_zh": "威尼斯之死",
        "filename": "1929_Thomas_Mann_Der_Tod_in_Venedig.epub",
    },
    "1930-lewis-01": {
        "laureate_id": "603",
        "source": "gutenberg",
        "pg_id": 543,
        "title": "Main Street",
        "title_zh": "大街",
        "filename": "1930_Sinclair_Lewis_Main_Street.epub",
    },
    "1934-pirandello-02": {
        "laureate_id": "607",
        "source": "wikisource",
        "ws_lang": "it",
        "ws_page": "Il fu Mattia Pascal",
        "title": "Il fu Mattia Pascal",
        "title_zh": "已故的马蒂亚·帕斯卡尔",
        "filename": "1934_Luigi_Pirandello_Il_fu_Mattia_Pascal.epub",
    },
}
