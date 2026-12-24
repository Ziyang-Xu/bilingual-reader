// Sixty made-up notes, for the commonplace book (window.__notesTest in stress.mjs; test_unit.mjs): nine books, German, French, English, Chinese; long and short; half with words of one's own; a dozen subjects
const BOOKS = [['der-zauberberg-0be246', 'de'], ['buddenbrooks-1a2b3c', 'de'], ['die-verwandlung-77aa10', 'de'], ['du-cote-de-chez-swann-4c4c4c', 'fr'],
  ['madame-bovary-9d0e11', 'fr'], ['middlemarch-5f6a7b', 'en'], ['walden-22bb33', 'en'], ['论语-0a0b0c', 'zh'], ['陶庵梦忆-d4e5f6', 'zh']];
const S = {
  de: ['Die Zeit hat in Wirklichkeit keine Einschnitte.', 'Ein einfacher junger Mensch reiste im Hochsommer von Hamburg, seiner Vaterstadt, nach Davos-Platz im Graubündischen.',
    'Er fuhr auf Besuch für drei Wochen, und die Reise schien ihm länger, als er gedacht hatte, denn zwei Reisetage entfernen den Menschen seiner Alltagswelt.'],
  fr: ['Longtemps, je me suis couché de bonne heure.', 'Mais, quand d’un passé ancien rien ne subsiste, après la mort des êtres, après la destruction des choses, seules l’odeur et la saveur restent encore longtemps.',
    'La conversation de Charles était plate comme un trottoir de rue, et les idées de tout le monde y défilaient dans leur costume ordinaire.'],
  en: ['Simplify, simplify.', 'If we had a keen vision and feeling of all ordinary human life, it would be like hearing the grass grow and the squirrel’s heart beat, and we should die of that roar which lies on the other side of silence.',
    'I went to the woods because I wished to live deliberately, to front only the essential facts of life.'],
  zh: ['学而不思则罔，思而不学则殆。', '崇祯五年十二月，余住西湖。大雪三日，湖中人鸟声俱绝。是日更定矣，余拏一小舟，拥毳衣炉火，独往湖心亭看雪。', '逝者如斯夫，不舍昼夜。'],
};
const ZH = ['时间其实没有刻度。', '一个普通的年轻人在盛夏从故乡汉堡出发，去格劳宾登的达沃斯。', '去的人去了，东西也毁了，从前的事什么都不剩，只有气味和滋味还久久地留着，等着，盼着，在别的一切的废墟上。'];
const TAGS = ['时间', '记忆', '疾病', '死亡', '爱情', '自然', '读书', 'Zeit', 'mémoire', 'silence', '雪'];
const WORDS = ['这一句要再读。', '和开头那段雪景对得上：同样是把时间说成一件看得见的东西。', '想起去年冬天。', 'Vergleiche Kapitel VII.', '译得太直，但原文的节奏在。'];
export const notes = Array.from({ length: 60 }, (_, i) => {
  const [book, lang] = BOOKS[(i * 5 + (i >> 3)) % BOOKS.length], a = S[lang][(i * 7) % 3];
  // (some long: two or three sentences run together, to 110 words and past a page's foot)
  const times = i % 13 === 5 ? 3 : i % 7 === 3 ? 2 : 1;
  const page = 3 + (i * 17) % 240, at = new Date(Date.UTC(2026, 0, 3, 9) + i * 5.9 * 864e5).toISOString().slice(0, 19);
  return { id: `n${i}`, book, page, anchors: Array.from({ length: times }, (_, k) => ({ page, sid: `s${k + 1}`, en: S[lang][(i * 7 + k) % 3], zh: lang === 'zh' ? S[lang][(i * 7 + k) % 3] : ZH[(i + k) % 3] })),
    text: i % 2 ? WORDS[(i >> 1) % WORDS.length] : '', tags: i % 6 === 4 ? [] : i % 4 === 1 ? [TAGS[i % 11], TAGS[(i + 3) % 11]] : [TAGS[(i * 3) % 11]], created: at, updated: at };
});
