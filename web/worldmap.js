// 19th-Century Copperplate Historical World Map (§7.3)
// Dual-surface architecture:
//   1. Renders an antique hand-tinted copperplate map onto an offscreen canvas uploaded to the 3D
//      left wall (chamber.setMapTexture) whenever the year or annotations change.
//   2. When zoomed into the left wall (view === 'hearth'), activates a synchronized full-resolution
//      interactive 2D Canvas atlas overlay with pan/zoom, brass timeline ruler (1648..Today + exact
//      post-1886 dates), layer toggles, Winkel Tripel / Mercator / Albers Conic projections,
//      bilingual polity search, hover gold outlines, archival Country Info Card, Country Mode with
//      two-year border comparison (dashed overlay or split-screen), and full persistent Marker Studio
//      (pins, arrowed routes, watercolor polygons, calligraphic notes, freehand ink, eraser, undo,
//      export, year-scoped visibility, and bidirectional book/sentence links via /api/map).

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const PHI1 = Math.acos(2 / Math.PI); // Winkel Tripel standard parallel (~50.467°)

// ------------------------------------------------------------------ Pure Cartographic Projections (Node-testable)
export function projectWinkel(lonDeg, latDeg) {
  const lam = Math.max(-180, Math.min(180, lonDeg)) * RAD;
  const phi = Math.max(-89.5, Math.min(89.5, latDeg)) * RAD;
  const alpha = Math.acos(Math.max(-1, Math.min(1, Math.cos(phi) * Math.cos(lam / 2))));
  const sinc = alpha < 1e-6 ? 1 : Math.sin(alpha) / alpha;
  const x = 0.5 * (lam * Math.cos(PHI1) + (2 * Math.cos(phi) * Math.sin(lam / 2)) / sinc);
  const y = 0.5 * (phi + Math.sin(phi) / sinc);
  return [x / 1.65, -y / 1.65]; // true 1.64:1 Winkel Tripel proportions (~[-1.56..1.56, -0.95..0.95])
}

export function projectMercator(lonDeg, latDeg) {
  const lam = Math.max(-180, Math.min(180, lonDeg)) * RAD;
  const phi = Math.max(-80, Math.min(80, latDeg)) * RAD;
  const x = lam / 2.1;
  const y = Math.log(Math.tan(Math.PI / 4 + phi / 2)) / 2.1;
  return [x, -y];
}

function mapBaseScale(W, H, countryMode) {
  return countryMode ? Math.min(W, H) * 0.72 : Math.min(W * 0.295, H * 0.455);
}

// Albers Equal-Area Conic centered on (lon0, lat0) for Country Mode (§7.3)
export function projectConic(lonDeg, latDeg, lon0 = 16.37, lat0 = 48.2) {
  let dLon = ((lonDeg - lon0 + 540) % 360) - 180;
  const phi = Math.max(-85, Math.min(85, latDeg)) * RAD;
  const p0 = Math.max(-75, Math.min(75, lat0)) * RAD;
  const p1 = Math.max(-80, Math.min(80, lat0 - 12)) * RAD;
  const p2 = Math.max(-80, Math.min(80, lat0 + 12)) * RAD;
  const n = 0.5 * (Math.sin(p1) + Math.sin(p2));
  if (Math.abs(n) < 0.08) {
    // Near equator: fall back cleanly to equal-area cylindrical centered at (lon0, lat0)
    return [dLon * RAD * Math.cos(p0), -(Math.sin(phi) - Math.sin(p0))];
  }
  const C = Math.cos(p1) ** 2 + 2 * n * Math.sin(p1);
  const rho0 = Math.sqrt(Math.max(0, C - 2 * n * Math.sin(p0))) / n;
  const rho = Math.sqrt(Math.max(0, C - 2 * n * Math.sin(phi))) / n;
  const th = n * dLon * RAD;
  return [rho * Math.sin(th), -(rho0 - rho * Math.cos(th))];
}

// Numerical inverse projection (Newton / grid search) for placing pins/drawings cleanly in lon/lat
export function unproject(nx, ny, projFn) {
  let bestLon = 0, bestLat = 0, bestD = Infinity;
  for (let lat = -76; lat <= 80; lat += 12) {
    for (let lon = -180; lon <= 180; lon += 15) {
      const [x, y] = projFn(lon, lat);
      const d = (x - nx) ** 2 + (y - ny) ** 2;
      if (d < bestD) { bestD = d; bestLon = lon; bestLat = lat; }
    }
  }
  let step = 7;
  for (let k = 0; k < 10; k++) {
    for (const [dl, dp] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const lo = Math.max(-180, Math.min(180, bestLon + dl * step));
      const la = Math.max(-82, Math.min(84, bestLat + dp * step));
      const [x, y] = projFn(lo, la);
      const d = (x - nx) ** 2 + (y - ny) ** 2;
      if (d < bestD) { bestD = d; bestLon = lo; bestLat = la; }
    }
    step *= 0.52;
  }
  return [bestLon, bestLat];
}

// ------------------------------------------------------------------ Historical Milestones, Gazetteer & Layers
export const MILESTONES = [
  { year: 1648, label: '1648', snap: 1650, note: '威斯特伐利亚和约' },
  { year: 1714, label: '1714', snap: 1715, note: '乌得勒支和约' },
  { year: 1763, label: '1763', snap: 1783, note: '七年战争结束' },
  { year: 1783, label: '1783', snap: 1783, note: '巴黎和约' },
  { year: 1789, label: '1789', snap: 1783, note: '法国大革命前夜' },
  { year: 1815, label: '1815', snap: 1815, note: '维也纳会议' },
  { year: 1848, label: '1848', snap: 1815, note: '民族之春' },
  { year: 1871, label: '1871', snap: 1880, note: '德意志统一' },
  { year: 1914, label: '1914', snap: 1914, note: '大战前夕' },
  { year: 1920, label: '1920', snap: 1920, note: '凡尔赛与特里亚农' },
  { year: 1938, label: '1938', snap: 1938, note: '慕尼黑协定' },
  { year: 1945, label: '1945', snap: 1945, note: '二战结束' },
  { year: 1989, label: '1989', snap: 1994, note: '冷战终结' },
  { year: 2026, label: '今天', snap: 2010, note: '当代疆界' },
];

const SNAP_YEARS = [1650, 1715, 1783, 1800, 1815, 1880, 1914, 1920, 1938, 1945, 1994, 2010];
export function nearestSnapshot(year) {
  const m = MILESTONES.find((x) => x.year === year);
  if (m) return m.snap;
  let best = SNAP_YEARS[0], bd = Infinity;
  for (const s of SNAP_YEARS) { const d = Math.abs(s - year); if (d < bd) { bd = d; best = s; } }
  return best;
}

// Bilingual Chinese <-> Original/English historical polity gazetteer & archival facts
const POLITY_DB = [
  { match: /austria|habsburg|austro/i, zh: (y) => (y >= 1867 && y <= 1918 ? '奥匈帝国' : y >= 1804 && y < 1867 ? '奥地利帝国' : y < 1804 ? '哈布斯堡君主国' : '奥地利共和国'),
    orig: (y) => (y >= 1867 && y <= 1918 ? 'Österreich-Ungarn' : y >= 1804 && y < 1867 ? 'Kaisertum Österreich' : y < 1804 ? 'Habsburgermonarchie' : 'Republik Österreich'),
    capital: '维也纳 (Wien)', regime: (y) => (y <= 1918 ? '二元/世袭君主制' : '议会共和制'),
    ruler: (y) => (y <= 1740 ? '查理六世 / 斐迪南三世' : y <= 1780 ? '玛丽亚·特蕾莎' : y <= 1790 ? '约瑟夫二世' : y <= 1835 ? '弗朗茨一世' : y <= 1848 ? '斐迪南一世' : y <= 1916 ? '弗朗茨·约瑟夫一世' : y <= 1918 ? '卡尔一世 (Karl I.)' : '联邦总统'),
    area: (y) => (y <= 1918 ? '约 67.6 万 km²' : '8.39 万 km²'), color: '#d8b66c', kw: ['austria', 'habsburg', 'vienna', '奥地利', '哈布斯堡', '维也纳'] },
  { match: /holy roman/i, zh: () => '神圣罗马帝国', orig: () => 'Heiliges Römisches Reich', capital: '维也纳 / 雷根斯堡', regime: () => '选举帝国邦联', ruler: (y) => (y <= 1705 ? '利奥波德一世' : y <= 1780 ? '弗朗茨一世 / 约瑟夫二世' : '弗朗茨二世'), area: () => '约 68 万 km²', color: '#d6bc78', kw: ['hre', 'roman', '神圣罗马'] },
  { match: /prussia|german|weimar/i, zh: (y) => (y < 1871 ? '普鲁士王国' : y <= 1918 ? '德意志帝国' : y <= 1933 ? '魏玛共和国' : y <= 1945 ? '德意志国' : '德意志联邦共和国'),
    orig: (y) => (y < 1871 ? 'Königreich Preußen' : y <= 1918 ? 'Deutsches Kaiserreich' : 'Deutschland'), capital: '柏林 (Berlin)', regime: (y) => (y <= 1918 ? '君主立宪联邦帝国' : '共和制'),
    ruler: (y) => (y <= 1786 ? '腓特烈大帝' : y <= 1840 ? '腓特烈·威廉三世' : y <= 1888 ? '威廉一世 / 俾斯麦' : y <= 1918 ? '威廉二世' : '总理/总统'), area: (y) => (y <= 1918 ? '54.1 万 km²' : '35.7 万 km²'), color: '#8ea0ab', kw: ['germany', 'prussia', 'berlin', '德国', '普鲁士', '德意志'] },
  { match: /france|french/i, zh: (y) => (y < 1792 ? '法兰西王国' : y <= 1815 ? '法兰西第一帝国' : y <= 1848 ? '法兰西王国' : y <= 1870 ? '法兰西第二帝国' : '法兰西共和国'),
    orig: (y) => (y < 1792 ? 'Royaume de France' : y <= 1815 ? 'Empire Français' : 'République Française'), capital: '巴黎 (Paris)', regime: (y) => (y < 1792 || (y >= 1804 && y <= 1870 && y !== 1848) ? '君主制 / 帝制' : '共和制'),
    ruler: (y) => (y <= 1715 ? '路易十四' : y <= 1774 ? '路易十五' : y <= 1792 ? '路易十六' : y <= 1815 ? '拿破仑一世' : y <= 1848 ? '路易-菲利普' : y <= 1870 ? '拿破仑三世' : '共和国总统'), area: () => '55.1 万 km²（本土）', color: '#84a2c0', kw: ['france', 'french', 'paris', '法国', '法兰西', '拿破仑'] },
  { match: /ottoman|turkey/i, zh: (y) => (y <= 1922 ? '奥斯曼帝国' : '土耳其共和国'), orig: (y) => (y <= 1922 ? 'Devlet-i Aliyye-i Osmâniyye' : 'Türkiye Cumhuriyeti'),
    capital: (y) => (y <= 1922 ? '君士坦丁堡' : '安卡拉'), regime: (y) => (y <= 1922 ? '苏丹哈里发帝国' : '共和制'), ruler: (y) => (y <= 1922 ? '奥斯曼苏丹' : '穆斯塔法·凯末尔 / 总统'), area: (y) => (y <= 1850 ? '约 340 万 km²' : '78.3 万 km²'), color: '#a5ba8e', kw: ['ottoman', 'turkey', '奥斯曼', '土耳其'] },
  { match: /russia|soviet|ussr/i, zh: (y) => (y < 1721 ? '俄罗斯沙皇国' : y <= 1917 ? '俄罗斯帝国' : y <= 1991 ? '苏维埃社会主义共和国联盟' : '俄罗斯联邦'),
    orig: (y) => (y <= 1917 ? 'Российская империя' : y <= 1991 ? 'СССР' : 'Российская Федерация'), capital: (y) => (y >= 1712 && y <= 1918 ? '圣彼得堡' : '莫斯科'), regime: (y) => (y <= 1917 ? '沙皇专制帝国' : y <= 1991 ? '联邦苏维埃制' : '联邦共和制'),
    ruler: (y) => (y <= 1725 ? '彼得大帝' : y <= 1796 ? '叶卡捷琳娜二世' : y <= 1825 ? '亚历山大一世' : y <= 1855 ? '尼古拉一世' : y <= 1917 ? '尼古拉二世' : '最高领导人'), area: () => '约 2,200 万 km²', color: '#9ab492', kw: ['russia', 'soviet', '俄国', '俄罗斯', '苏联'] },
  { match: /british east india/i, zh: () => '英属东印度公司', orig: () => 'British East India Company', capital: '加尔各答', regime: () => '特许贸易公司领地', ruler: () => '印度总督', area: () => '约 250 万 km²', color: '#d6a498', kw: ['india', 'east india', '印度', '东印度公司'] },
  { match: /british raj|india|mughal|maratha/i, zh: (y) => (y < 1858 ? '莫卧儿 / 印度诸邦' : y < 1947 ? '英属印度' : '印度共和国'), orig: () => 'India / Hindustan', capital: '德里 / 加尔各答', regime: () => '帝国 / 总督制 / 共和制', ruler: () => '莫卧儿皇帝 / 印度总督', area: () => '328.7 万 km²', color: '#d6a498', kw: ['india', '印度'] },
  { match: /argentina|r[ií]o de la plata/i, zh: (y) => (y < 1831 ? '拉普拉塔联合省' : '阿根廷'), orig: () => 'Argentina', capital: '布宜诺斯艾利斯', regime: () => '联邦共和制', ruler: () => '总统', area: () => '278 万 km²', color: '#9ab4c8', kw: ['argentina', '阿根廷', '拉普拉塔'] },
  { match: /united kingdom|great britain|^british$|england/i, zh: (y) => (y <= 1945 ? '大不列颠及爱尔兰联合王国' : '英国'), orig: () => 'United Kingdom', capital: '伦敦 (London)', regime: () => '君主立宪议会制',
    ruler: (y) => (y <= 1820 ? '乔治三世' : y <= 1901 ? '维多利亚女王' : y <= 1936 ? '乔治五世' : '温莎王朝君主'), area: (y) => (y <= 1922 ? '本土 31.5 万 / 帝国约 3,550 万 km²' : '24.4 万 km²'), color: '#d49a96', kw: ['britain', 'england', 'uk', 'london', '英国', '大英', '不列颠'] },
  { match: /qing|manchu|china|ming|chinese/i, zh: (y) => (y < 1644 ? '大明' : y <= 1911 ? '大清帝国' : y <= 1949 ? '中华民国' : '中华人民共和国'), orig: (y) => (y <= 1911 ? '大清 / Qing Empire' : '中国 / China'),
    capital: (y) => (y >= 1928 && y <= 1949 ? '南京' : '北京'), regime: (y) => (y <= 1911 ? '中央集权帝制' : '共和制'), ruler: (y) => (y <= 1722 ? '康熙帝' : y <= 1796 ? '乾隆帝' : y <= 1820 ? '嘉庆帝' : y <= 1908 ? '光绪帝 / 慈禧' : '国家元首'), area: (y) => (y <= 1840 ? '约 1,316 万 km²' : '约 960 万 km²'), color: '#dfb872', kw: ['china', 'qing', 'manchu', '中国', '大清', '清朝'] },
  { match: /spain|spanish/i, zh: (y) => (y <= 1825 ? '西班牙帝国' : '西班牙王国'), orig: () => 'España', capital: '马德里 (Madrid)', regime: () => '君主制', ruler: () => '波旁 / 哈布斯堡王朝', area: () => '50.6 万 km²（本土）', color: '#dfc684', kw: ['spain', '西班牙'] },
  { match: /portugal|portuguese/i, zh: () => '葡萄牙', orig: () => 'Portugal', capital: '里斯本 (Lisboa)', regime: (y) => (y <= 1910 ? '君主制' : '共和制'), ruler: () => '布拉干萨王朝 / 总统', area: () => '9.2 万 km²', color: '#8fb49e', kw: ['portugal', '葡萄牙'] },
  { match: /netherlands|dutch/i, zh: (y) => (y < 1795 ? '尼德兰联省共和国' : '荷兰王国'), orig: () => 'Nederland', capital: '阿姆斯特丹 / 海牙', regime: () => '联省共和 / 君主立宪', ruler: () => '奥兰治家族', area: () => '4.15 万 km²', color: '#d8a674', kw: ['dutch', 'netherlands', '荷兰'] },
  { match: /sweden|swedish/i, zh: () => '瑞典王国', orig: () => 'Sverige', capital: '斯德哥尔摩', regime: () => '君主立宪制', ruler: () => '瓦萨 / 贝尔纳多特王朝', area: () => '45.0 万 km²', color: '#8ca9c4', kw: ['sweden', '瑞典'] },
  { match: /poland|lithuania|polish/i, zh: (y) => (y < 1795 ? '波兰—立陶宛联邦' : '波兰'), orig: () => 'Rzeczpospolita / Polska', capital: '华沙 (Warszawa)', regime: (y) => (y < 1795 ? '贵族共和制' : '共和制'), ruler: () => '选王 / 总统', area: (y) => (y < 1795 ? '约 99 万 km²' : '31.3 万 km²'), color: '#cfa0ad', kw: ['poland', '波兰'] },
  { match: /italy|piedmont|sardinia|papal|venice|sicil/i, zh: (y) => (y >= 1861 && y <= 1946 ? '意大利王国' : y > 1946 ? '意大利共和国' : '意大利诸邦'), orig: () => 'Italia', capital: '罗马 (Roma)', regime: (y) => (y <= 1946 ? '君主立宪制' : '共和制'), ruler: () => '萨伏依王朝 / 总统', area: () => '30.1 万 km²', color: '#9ab98f', kw: ['italy', 'rome', '意大利', '罗马'] },
  { match: /united states|usa|america/i, zh: () => '美利坚合众国', orig: () => 'United States of America', capital: (y) => (y < 1800 ? '费城' : '华盛顿'), regime: () => '联邦总统共和制', ruler: (y) => (y <= 1797 ? '乔治·华盛顿' : y <= 1865 ? '林肯等历任总统' : '美国总统'), area: () => '937 万 km²', color: '#96aec2', kw: ['america', 'usa', 'united states', '美国'] },
  { match: /japan|tokugawa/i, zh: (y) => (y < 1868 ? '江户幕府（日本）' : y <= 1945 ? '大日本帝国' : '日本国'), orig: () => '日本 / Nippon', capital: (y) => (y < 1868 ? '江户 / 京都' : '东京'), regime: (y) => (y < 1868 ? '幕藩体制' : '君主立宪制'), ruler: (y) => (y < 1868 ? '德川将军' : '明治/大正/昭和天皇'), area: () => '37.8 万 km²', color: '#d89b96', kw: ['japan', '日本'] },
  { match: /brazil|brasil/i, zh: (y) => (y >= 1822 && y <= 1889 ? '巴西帝国' : '巴西'), orig: () => 'Brasil', capital: (y) => (y < 1960 ? '里约热内卢' : '巴西利亚'), regime: (y) => (y >= 1822 && y <= 1889 ? '立宪帝制' : '联邦共和制'), ruler: (y) => (y >= 1822 && y <= 1889 ? '佩德罗一世 / 二世' : '总统'), area: () => '851 万 km²', color: '#96ba8c', kw: ['brazil', '巴西'] },
  { match: /persia|iran|safavid|qajar/i, zh: (y) => (y < 1935 ? '波斯' : '伊朗'), orig: () => 'Persia / Iran', capital: '德黑兰 / 伊斯法罕', regime: () => '沙阿王朝 / 共和制', ruler: () => '波斯沙阿', area: () => '164.8 万 km²', color: '#c4a6bc', kw: ['persia', 'iran', '波斯', '伊朗'] },
  { match: /switzerland|swiss/i, zh: () => '瑞士联邦', orig: () => 'Confoederatio Helvetica', capital: '伯尔尼', regime: () => '邦联 / 联邦共和制', ruler: () => '联邦委员会', area: () => '4.13 万 km²', color: '#cc9898', kw: ['swiss', 'switzerland', '瑞士'] },
  { match: /egypt|mamluk/i, zh: () => '埃及', orig: () => 'Misr / Egypt', capital: '开罗', regime: () => '总督 / 王国 / 共和制', ruler: () => '穆罕默德·阿里王朝', area: () => '100 万 km²', color: '#d8be84', kw: ['egypt', '埃及'] },
  { match: /mexico|new spain/i, zh: (y) => (y < 1821 ? '新西班牙总督区' : '墨西哥'), orig: () => 'México', capital: '墨西哥城', regime: () => '总督区 / 联邦共和制', ruler: () => '总督 / 总统', area: () => '196 万 km²', color: '#a8ba90', kw: ['mexico', '墨西哥'] },
  { match: /canada|new france/i, zh: () => '加拿大', orig: () => 'Canada', capital: '渥太华', regime: () => '自治领 / 联邦制', ruler: () => '总督 / 总理', area: () => '998 万 km²', color: '#d4a69c', kw: ['canada', '加拿大'] },
  { match: /australia/i, zh: () => '澳大利亚', orig: () => 'Australia', capital: '堪培拉 / 墨尔本', regime: () => '英属殖民地 / 联邦制', ruler: () => '总督 / 总理', area: () => '769 万 km²', color: '#d8b288', kw: ['australia', '澳大利亚'] },
  { match: /hungary/i, zh: () => '匈牙利王国', orig: () => 'Magyarország', capital: '布达佩斯', regime: () => '王国 / 共和制', ruler: () => '哈布斯堡国王 / 摄政', area: () => '9.3 万 km²', color: '#d8aa78', kw: ['hungary', '匈牙利'] },
  { match: /czechoslovakia|czech|bohemia/i, zh: (y) => (y >= 1918 && y <= 1992 ? '捷克斯洛伐克' : '波希米亚 / 捷克'), orig: () => 'Česko', capital: '布拉格 (Praha)', regime: () => '王国 / 共和制', ruler: () => '总统', area: () => '7.89 万 km²', kw: ['czech', 'bohemia', 'prague', '捷克', '布拉格'] },
  { match: /sweden.?norway/i, zh: () => '瑞典—挪威联合', orig: () => 'Sverige–Norge', capital: '斯德哥尔摩', regime: () => '共主邦联', ruler: () => '贝尔纳多特王朝', area: () => '77.4 万 km²', color: '#8ca9c4', kw: ['sweden', 'norway', '瑞典', '挪威'] },
  { match: /norway/i, zh: () => '挪威', orig: () => 'Norge', capital: '奥斯陆', regime: () => '君主立宪制', ruler: () => '挪威国王', area: () => '38.5 万 km²', color: '#8ea8c2', kw: ['norway', '挪威'] },
  { match: /denmark/i, zh: () => '丹麦王国', orig: () => 'Danmark', capital: '哥本哈根', regime: () => '君主立宪制', ruler: () => '丹麦国王', area: () => '4.3 万 km²', color: '#c89896', kw: ['denmark', '丹麦'] },
  { match: /belgian congo|congo|zaire/i, zh: (y) => (y >= 1885 && y <= 1960 ? '比属刚果' : '刚果'), orig: () => 'Congo', capital: '利奥波德维尔 / 金沙萨', regime: () => '殖民地 / 共和制', ruler: () => '总督 / 总统', area: () => '234.5 万 km²', color: '#c8b288', kw: ['congo', '刚果'] },
  { match: /belgium/i, zh: () => '比利时', orig: () => 'Belgique / België', capital: '布鲁塞尔', regime: () => '君主立宪制', ruler: () => '比利时国王', area: () => '3.05 万 km²', color: '#d4b87c', kw: ['belgium', '比利时'] },
  { match: /new granada|colombia/i, zh: (y) => (y < 1820 ? '新格拉纳达总督区' : '哥伦比亚'), orig: () => 'Colombia', capital: '波哥大', regime: () => '总督区 / 共和制', ruler: () => '总督 / 总统', area: () => '114 万 km²', color: '#d8be80', kw: ['colombia', 'granada', '哥伦比亚'] },
  { match: /viceroyalty of peru|^peru$/i, zh: (y) => (y < 1821 ? '秘鲁总督区' : '秘鲁'), orig: () => 'Perú', capital: '利马', regime: () => '总督区 / 共和制', ruler: () => '总督 / 总统', area: () => '128.5 万 km²', color: '#cfa68e', kw: ['peru', '秘鲁'] },
  { match: /bolivia/i, zh: () => '玻利维亚', orig: () => 'Bolivia', capital: '苏克雷 / 拉巴斯', regime: () => '共和制', ruler: () => '总统', area: () => '109.9 万 km²', color: '#b4ba90', kw: ['bolivia', '玻利维亚'] },
  { match: /chile/i, zh: () => '智利', orig: () => 'Chile', capital: '圣地亚哥', regime: () => '共和制', ruler: () => '总统', area: () => '75.6 万 km²', color: '#c69e94', kw: ['chile', '智利'] },
  { match: /venezuela/i, zh: () => '委内瑞拉', orig: () => 'Venezuela', capital: '加拉加斯', regime: () => '共和制', ruler: () => '总统', area: () => '91.6 万 km²', color: '#c4b888', kw: ['venezuela', '委内瑞拉'] },
  { match: /new south wales/i, zh: () => '新南威尔士', orig: () => 'New South Wales', capital: '悉尼', regime: () => '英属殖民地', ruler: () => '英国总督', area: () => '约 310 万 km²', color: '#d8b288', kw: ['australia', 'sydney', '澳大利亚', '新南威尔士'] },
  { match: /new zealand/i, zh: () => '新西兰', orig: () => 'New Zealand', capital: '惠灵顿', regime: () => '自治领 / 君主立宪', ruler: () => '总督 / 总理', area: () => '26.8 万 km²', color: '#9eb8a8', kw: ['new zealand', '新西兰'] },
  { match: /rattanakosin|siam|thailand/i, zh: (y) => (y < 1939 ? '暹罗王国' : '泰国'), orig: () => 'Siam / Thailand', capital: '曼谷', regime: () => '王国', ruler: () => '却克里王朝', area: () => '51.3 万 km²', color: '#c8a8be', kw: ['siam', 'thailand', '暹罗', '泰国'] },
  { match: /burma|myanmar/i, zh: () => '缅甸', orig: () => 'Burma', capital: '曼德勒 / 仰光', regime: () => '王国 / 殖民地', ruler: () => '贡榜王朝', area: () => '67.6 万 km²', color: '#b8b48e', kw: ['burma', '缅甸'] },
  { match: /french indochina|annam|cochin china|vietnam/i, zh: (y) => (y >= 1887 && y <= 1954 ? '法属印度支那' : y < 1887 ? '安南（越南）' : '越南'), orig: () => 'Indochine / Việt Nam', capital: '顺化 / 河内', regime: () => '王朝 / 总督府', ruler: () => '阮朝 / 法国总督', area: () => '74 万 km²', color: '#96aec0', kw: ['vietnam', 'indochina', '越南', '安南'] },
  { match: /korea/i, zh: (y) => (y < 1897 ? '朝鲜王朝' : y <= 1910 ? '大韩帝国' : '朝鲜 / 韩国'), orig: () => '조선 / Korea', capital: '汉城 / 首尔', regime: () => '王国 / 共和制', ruler: () => '李氏朝鲜', area: () => '22.0 万 km²', color: '#a8b6c4', kw: ['korea', '朝鲜', '韩国'] },
  { match: /dutch east indies|netherlands indies|indonesia/i, zh: (y) => (y < 1945 ? '荷属东印度' : '印度尼西亚'), orig: () => 'Nederlands-Indië / Indonesia', capital: '巴达维亚 / 雅加达', regime: () => '殖民地 / 共和制', ruler: () => '荷兰总督 / 总统', area: () => '190.5 万 km²', color: '#d8aa7c', kw: ['indonesia', 'dutch east indies', '印尼', '东印度'] },
  { match: /philippines/i, zh: () => '菲律宾', orig: () => 'Filipinas', capital: '马尼拉', regime: () => '殖民地 / 共和制', ruler: () => '总督 / 总统', area: () => '30.0 万 km²', color: '#cfa890', kw: ['philippines', '菲律宾'] },
  { match: /afghanistan/i, zh: () => '阿富汗', orig: () => 'Afghanistan', capital: '喀布尔', regime: () => '酋长国 / 王国', ruler: () => '杜兰尼 / 巴拉克扎伊王朝', area: () => '65.2 万 km²', color: '#c4b094', kw: ['afghanistan', '阿富汗'] },
  { match: /central asian khanates|turan/i, zh: () => '中亚诸汗国', orig: () => 'Central Asian Khanates', capital: '布哈拉 / 希瓦 / 浩罕', regime: () => '汗国', ruler: () => '诸汗', area: () => '—', color: '#c8ba94', kw: ['central asia', '中亚'] },
  { match: /kazakhstan/i, zh: () => '哈萨克斯坦', orig: () => 'Kazakhstan', capital: '阿斯塔纳', regime: () => '共和制', ruler: () => '总统', area: () => '272.5 万 km²', color: '#a8bea4', kw: ['kazakhstan', '哈萨克斯坦'] },
  { match: /mongolia/i, zh: () => '蒙古', orig: () => 'Mongolia', capital: '库伦 / 乌兰巴托', regime: () => '汗国 / 共和制', ruler: () => '博克多汗 / 总统', area: () => '156.4 万 km²', color: '#d4be86', kw: ['mongolia', '蒙古'] },
  { match: /^tibet$/i, zh: () => '西藏', orig: () => 'Tibet', capital: '拉萨', regime: () => '地方政教体系', ruler: () => '—', area: () => '122 万 km²', color: '#dab880', kw: ['tibet', '西藏'] },
  { match: /^xinjiang$/i, zh: () => '新疆', orig: () => 'Xinjiang', capital: '迪化 / 乌鲁木齐', regime: () => '行省', ruler: () => '—', area: () => '166 万 km²', color: '#d8bc82', kw: ['xinjiang', '新疆'] },
  { match: /abyssinia|ethiopia/i, zh: (y) => (y < 1941 ? '阿比西尼亚帝国' : '埃塞俄比亚'), orig: () => 'Ethiopia', capital: '亚的斯亚贝巴', regime: () => '帝国 / 共和制', ruler: () => '所罗门王朝', area: () => '110.4 万 km²', color: '#b4be96', kw: ['ethiopia', 'abyssinia', '埃塞俄比亚', '阿比西尼亚'] },
  { match: /algeria|algiers/i, zh: (y) => (y < 1830 ? '阿尔及尔摄政区' : y < 1962 ? '法属阿尔及利亚' : '阿尔及利亚'), orig: () => 'Algérie', capital: '阿尔及尔', regime: () => '总督府 / 共和制', ruler: () => '—', area: () => '238.2 万 km²', color: '#9ab0c4', kw: ['algeria', '阿尔及利亚'] },
  { match: /morocco/i, zh: () => '摩洛哥', orig: () => 'Maroc', capital: '非斯 / 拉巴特', regime: () => '苏丹国 / 王国', ruler: () => '阿拉维王朝', area: () => '44.7 万 km²', color: '#c8a69a', kw: ['morocco', '摩洛哥'] },
  { match: /libya|tripolitania|cyrenaica/i, zh: (y) => (y < 1911 ? '的黎波里（奥斯曼）' : '利比亚'), orig: () => 'Libya', capital: '的黎波里', regime: () => '行省 / 共和制', ruler: () => '—', area: () => '176.0 万 km²', color: '#a8be9a', kw: ['libya', '利比亚'] },
  { match: /sudan/i, zh: (y) => (y >= 1899 && y <= 1955 ? '英埃苏丹' : '苏丹'), orig: () => 'Sudan', capital: '喀土穆', regime: () => '共管区 / 共和制', ruler: () => '—', area: () => '250 万 km²', color: '#d2a898', kw: ['sudan', '苏丹'] },
  { match: /french west africa/i, zh: () => '法属西非', orig: () => 'Afrique-Occidentale française', capital: '达喀尔', regime: () => '殖民联邦', ruler: () => '法国总督', area: () => '468 万 km²', color: '#94aec4', kw: ['west africa', '法属西非'] },
  { match: /french equatorial africa/i, zh: () => '法属赤道非洲', orig: () => 'Afrique-Équatoriale française', capital: '布拉柴维尔', regime: () => '殖民联邦', ruler: () => '法国总督', area: () => '251 万 km²', color: '#98b2c6', kw: ['equatorial africa', '法属赤道非洲'] },
  { match: /german e\. africa|tanganyika|tanzania/i, zh: (y) => (y <= 1918 ? '德属东非' : '坦桑尼亚'), orig: () => 'Deutsch-Ostafrika', capital: '达累斯萨拉姆', regime: () => '殖民地 / 共和制', ruler: () => '—', area: () => '99.5 万 km²', color: '#98a6b0', kw: ['tanganyika', 'tanzania', '德属东非'] },
  { match: /german south-west africa|namibia/i, zh: (y) => (y <= 1918 ? '德属西南非' : '纳米比亚'), orig: () => 'Deutsch-Südwestafrika', capital: '温得和克', regime: () => '殖民地 / 共和制', ruler: () => '—', area: () => '83.5 万 km²', color: '#9aa8b2', kw: ['namibia', '德属西南非'] },
  { match: /british east africa|kenya/i, zh: (y) => (y < 1963 ? '英属东非' : '肯尼亚'), orig: () => 'Kenya', capital: '内罗毕', regime: () => '保护国 / 共和制', ruler: () => '—', area: () => '58.0 万 km²', color: '#d4a29a', kw: ['kenya', '肯尼亚', '英属东非'] },
  { match: /south africa|cape colony/i, zh: (y) => (y < 1910 ? '开普殖民地' : '南非'), orig: () => 'South Africa', capital: '开普敦 / 比勒陀利亚', regime: () => '自治领 / 共和制', ruler: () => '—', area: () => '122.1 万 km²', color: '#d4a498', kw: ['south africa', 'cape', '南非'] },
  { match: /rhodesia|zimbabwe/i, zh: (y) => (y < 1980 ? '罗得西亚' : '津巴布韦'), orig: () => 'Rhodesia / Zimbabwe', capital: '索尔兹伯里 / 哈拉雷', regime: () => '殖民地 / 共和制', ruler: () => '—', area: () => '39.1 万 km²', color: '#d2a49c', kw: ['rhodesia', 'zimbabwe', '罗得西亚'] },
  { match: /mozambique|portuguese east africa/i, zh: (y) => (y < 1975 ? '葡属东非' : '莫桑比克'), orig: () => 'Moçambique', capital: '马普托', regime: () => '殖民地 / 共和制', ruler: () => '—', area: () => '80.1 万 km²', color: '#96b4a2', kw: ['mozambique', '莫桑比克'] },
  { match: /angola/i, zh: () => '安哥拉', orig: () => 'Angola', capital: '罗安达', regime: () => '葡属殖民地 / 共和制', ruler: () => '—', area: () => '124.7 万 km²', color: '#9ab6a4', kw: ['angola', '安哥拉'] },
  { match: /nigeria/i, zh: () => '尼日利亚', orig: () => 'Nigeria', capital: '拉各斯 / 阿布贾', regime: () => '殖民地 / 共和制', ruler: () => '—', area: () => '92.4 万 km²', color: '#d0a29a', kw: ['nigeria', '尼日利亚'] },
  { match: /madagascar|merina/i, zh: () => '马达加斯加', orig: () => 'Madagascar', capital: '塔那那利佛', regime: () => '王国 / 殖民地', ruler: () => '—', area: () => '58.7 万 km²', color: '#98aec2', kw: ['madagascar', '马达加斯加'] },
  { match: /arabia|nejd|saudi/i, zh: (y) => (y < 1932 ? '内志（阿拉伯）' : '沙特阿拉伯'), orig: () => 'Arabia', capital: '利雅得', regime: () => '酋长国 / 王国', ruler: () => '沙特家族', area: () => '215 万 km²', color: '#d6be8e', kw: ['arabia', 'saudi', '阿拉伯', '沙特'] },
  { match: /greece/i, zh: () => '希腊', orig: () => 'Ελλάδα', capital: '雅典', regime: () => '王国 / 共和制', ruler: () => '—', area: () => '13.2 万 km²', color: '#98b2c6', kw: ['greece', '希腊'] },
  { match: /romania/i, zh: () => '罗马尼亚', orig: () => 'România', capital: '布加勒斯特', regime: () => '王国 / 共和制', ruler: () => '—', area: () => '23.8 万 km²', color: '#ccb888', kw: ['romania', '罗马尼亚'] },
  { match: /bulgaria/i, zh: () => '保加利亚', orig: () => 'България', capital: '索非亚', regime: () => '王国 / 共和制', ruler: () => '—', area: () => '11.1 万 km²', color: '#a8bc96', kw: ['bulgaria', '保加利亚'] },
  { match: /serbia/i, zh: () => '塞尔维亚', orig: () => 'Србија', capital: '贝尔格莱德', regime: () => '公国 / 王国 / 共和制', ruler: () => '—', area: () => '8.8 万 km²', color: '#b6a8be', kw: ['serbia', '塞尔维亚'] },
  { match: /finland/i, zh: (y) => (y < 1917 ? '芬兰大公国' : '芬兰'), orig: () => 'Suomi', capital: '赫尔辛基', regime: () => '大公国 / 共和制', ruler: () => '—', area: () => '33.8 万 km²', color: '#9eb8c4', kw: ['finland', '芬兰'] },
  { match: /ukraine/i, zh: () => '乌克兰', orig: () => 'Україна', capital: '基辅', regime: () => '共和制', ruler: () => '—', area: () => '60.3 万 km²', color: '#c8be8c', kw: ['ukraine', '乌克兰'] },
  { match: /greenland/i, zh: () => '格陵兰', orig: () => 'Grønland', capital: '努克', regime: () => '丹麦自治领', ruler: () => '—', area: () => '216.6 万 km²', color: '#d0ccc0', kw: ['greenland', '格陵兰'] },
  { match: /iceland/i, zh: () => '冰岛', orig: () => 'Ísland', capital: '雷克雅未克', regime: () => '自治领 / 共和制', ruler: () => '—', area: () => '10.3 万 km²', color: '#b8c4cc', kw: ['iceland', '冰岛'] },
  { match: /papua/i, zh: () => '新几内亚', orig: () => 'New Guinea', capital: '莫尔兹比港', regime: () => '领地', ruler: () => '—', area: () => '78.6 万 km²', color: '#b4ba96', kw: ['papua', '新几内亚'] },
  { match: /pampas|patagon|mapuche/i, zh: () => '巴塔哥尼亚', orig: () => 'Patagonia / Pampas', capital: '—', regime: () => '原住民部族区', ruler: () => '—', area: () => '—', color: '#c8bea0', kw: ['pampas', 'patagonia', '巴塔哥尼亚'] },
  { match: /australian aboriginal/i, zh: () => '澳大利亚内陆', orig: () => 'Australian Interior', capital: '—', regime: () => '原住民部族区', ruler: () => '—', area: () => '—', color: '#d4be96', kw: ['australia', '澳大利亚'] },
  { match: /fulani/i, zh: () => '富拉尼帝国', orig: () => 'Sokoto Caliphate', capital: '索科托', regime: () => '哈里发国', ruler: () => '—', area: () => '—', color: '#c6b48c', kw: ['fulani', '富拉尼'] },
  { match: /kanem/i, zh: () => '博尔努帝国', orig: () => 'Kanem–Bornu', capital: '库卡瓦', regime: () => '苏丹国', ruler: () => '—', area: () => '—', color: '#c2b08e', kw: ['bornu', '博尔努'] },
  { match: /bavaria/i, zh: () => '巴伐利亚王国', orig: () => 'Königreich Bayern', capital: '慕尼黑', regime: () => '王国', ruler: () => '维特尔斯巴赫王朝', area: () => '7.6 万 km²', color: '#9ab4c8', kw: ['bavaria', '巴伐利亚'] },
  { match: /pakistan/i, zh: () => '巴基斯坦', orig: () => 'Pakistan', capital: '伊斯兰堡', regime: () => '共和制', ruler: () => '—', area: () => '88.1 万 km²', color: '#a8bc9c', kw: ['pakistan', '巴基斯坦'] },
  { match: /iraq/i, zh: () => '伊拉克', orig: () => 'Iraq', capital: '巴格达', regime: () => '共和制', ruler: () => '—', area: () => '43.8 万 km²', color: '#c4b492', kw: ['iraq', '伊拉克'] },
  { match: /syria/i, zh: () => '叙利亚', orig: () => 'Syria', capital: '大马士革', regime: () => '共和制', ruler: () => '—', area: () => '18.5 万 km²', color: '#c6b096', kw: ['syria', '叙利亚'] },
  { match: /cuba/i, zh: () => '古巴', orig: () => 'Cuba', capital: '哈瓦那', regime: () => '殖民地 / 共和制', ruler: () => '—', area: () => '11.0 万 km²', color: '#c8a894', kw: ['cuba', '古巴'] },
  { match: /paraguay/i, zh: () => '巴拉圭', orig: () => 'Paraguay', capital: '亚松森', regime: () => '共和制', ruler: () => '—', area: () => '40.7 万 km²', color: '#b4ba94', kw: ['paraguay', '巴拉圭'] },
  { match: /uruguay/i, zh: () => '乌拉圭', orig: () => 'Uruguay', capital: '蒙得维的亚', regime: () => '共和制', ruler: () => '—', area: () => '17.6 万 km²', color: '#9eb6c4', kw: ['uruguay', '乌拉圭'] },
  { match: /ecuador/i, zh: () => '厄瓜多尔', orig: () => 'Ecuador', capital: '基多', regime: () => '共和制', ruler: () => '—', area: () => '28.3 万 km²', color: '#c8ba8c', kw: ['ecuador', '厄瓜多尔'] },
];

// Historical world capitals & great cities (shown cleanly by era & zoom level)
const CITIES = [
  { zh: '维也纳', orig: 'Wien', lon: 16.37, lat: 48.21, minZ: 0.8, imp: 3 },
  { zh: '巴黎', orig: 'Paris', lon: 2.35, lat: 48.86, minZ: 0.8, imp: 3 },
  { zh: '伦敦', orig: 'London', lon: -0.13, lat: 51.51, minZ: 0.8, imp: 3 },
  { zh: '柏林', orig: 'Berlin', lon: 13.40, lat: 52.52, minZ: 1.0, imp: 2 },
  { zh: '君士坦丁堡', orig: 'Constantinople', zhAfter: [1930, '伊斯坦布尔'], lon: 28.98, lat: 41.01, minZ: 0.8, imp: 3 },
  { zh: '圣彼得堡', orig: 'St. Petersburg', lon: 30.34, lat: 59.93, minZ: 0.9, imp: 2, from: 1703 },
  { zh: '莫斯科', orig: 'Moskva', lon: 37.62, lat: 55.76, minZ: 0.8, imp: 3 },
  { zh: '罗马', orig: 'Roma', lon: 12.50, lat: 41.90, minZ: 1.0, imp: 2 },
  { zh: '马德里', orig: 'Madrid', lon: -3.70, lat: 40.42, minZ: 1.1, imp: 2 },
  { zh: '布达佩斯', orig: 'Budapest', lon: 19.04, lat: 47.50, minZ: 1.5, imp: 2 },
  { zh: '布拉格', orig: 'Praha', lon: 14.44, lat: 50.08, minZ: 1.5, imp: 2 },
  { zh: '阿姆斯特丹', orig: 'Amsterdam', lon: 4.90, lat: 52.37, minZ: 1.6, imp: 1 },
  { zh: '华沙', orig: 'Warszawa', lon: 21.01, lat: 52.23, minZ: 1.5, imp: 1 },
  { zh: '斯德哥尔摩', orig: 'Stockholm', lon: 18.07, lat: 59.33, minZ: 1.5, imp: 1 },
  { zh: '北京', orig: 'Peking', lon: 116.41, lat: 39.90, minZ: 0.8, imp: 3 },
  { zh: '上海', orig: 'Shanghai', lon: 121.47, lat: 31.23, minZ: 1.3, imp: 2 },
  { zh: '江户', orig: 'Edo', zhAfter: [1868, '东京'], lon: 139.69, lat: 35.69, minZ: 0.8, imp: 3 },
  { zh: '加尔各答', orig: 'Calcutta', lon: 88.36, lat: 22.57, minZ: 1.0, imp: 2 },
  { zh: '德里', orig: 'Delhi', lon: 77.21, lat: 28.61, minZ: 1.1, imp: 2 },
  { zh: '开罗', orig: 'Cairo', lon: 31.24, lat: 30.04, minZ: 0.9, imp: 2 },
  { zh: '德黑兰', orig: 'Tehran', lon: 51.39, lat: 35.69, minZ: 1.3, imp: 2 },
  { zh: '华盛顿', orig: 'Washington', lon: -77.04, lat: 38.91, minZ: 0.9, imp: 3, from: 1790 },
  { zh: '纽约', orig: 'New York', lon: -74.01, lat: 40.71, minZ: 1.0, imp: 2 },
  { zh: '里约热内卢', orig: 'Rio de Janeiro', lon: -43.17, lat: -22.91, minZ: 0.9, imp: 2 },
  { zh: '布宜诺斯艾利斯', orig: 'Buenos Aires', lon: -58.38, lat: -34.60, minZ: 1.1, imp: 2 },
  { zh: '墨西哥城', orig: 'México', lon: -99.13, lat: 19.43, minZ: 1.0, imp: 2 },
  { zh: '悉尼', orig: 'Sydney', lon: 151.21, lat: -33.87, minZ: 1.1, imp: 2, from: 1788 },
  { zh: '开普敦', orig: 'Cape Town', lon: 18.42, lat: -33.92, minZ: 1.2, imp: 1, from: 1652 },
];

// Historic trunk railway lines (appear organically by year opened!)
const RAILWAYS = [
  { name: '东方快车 (Orient Express)', from: 1883, pts: [[2.35, 48.86], [7.75, 48.58], [11.58, 48.14], [16.37, 48.21], [19.04, 47.50], [20.46, 44.82], [23.32, 42.70], [28.98, 41.01]] },
  { name: '中欧干线', from: 1850, pts: [[-0.13, 51.51], [2.35, 48.86], [4.35, 50.85], [13.40, 52.52], [14.44, 50.08], [16.37, 48.21], [13.78, 45.65]] },
  { name: '西伯利亚大铁路', from: 1901, pts: [[37.62, 55.76], [56.25, 58.01], [60.61, 56.84], [73.37, 54.99], [82.93, 55.01], [104.29, 52.29], [113.50, 52.03], [131.89, 43.12]] },
  { name: '美洲横贯铁路', from: 1869, pts: [[-74.01, 40.71], [-87.63, 41.88], [-95.93, 41.26], [-104.82, 41.14], [-111.89, 40.76], [-122.42, 37.77]] },
  { name: '京汉 / 津浦干线', from: 1906, pts: [[116.41, 39.90], [117.20, 39.13], [118.79, 32.06], [121.47, 31.23]] },
  { name: '印度大干线', from: 1865, pts: [[72.88, 19.08], [77.21, 28.61], [81.85, 25.44], [88.36, 22.57]] },
];

// 12 muted 19th-century copperplate hand-tinted watercolor pigments
const WATERCOLOR = [
  '#d8b67c', '#b7c7a2', '#cf9c9a', '#a3b6c6', '#c8b0c4', '#d8c290',
  '#a5bfb2', '#cfa98c', '#b8b4c8', '#c6bc8c', '#ba9fa4', '#9eb8b8',
];

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function polityInfo(rawName, year) {
  const n = String(rawName || '未命名领地').trim();
  const hit = POLITY_DB.find((p) => p.match.test(n));
  if (hit) {
    return {
      raw: n,
      zh: hit.zh(year),
      orig: hit.orig(year),
      capital: typeof hit.capital === 'function' ? hit.capital(year) : hit.capital,
      regime: hit.regime(year),
      ruler: hit.ruler(year),
      area: typeof hit.area === 'function' ? hit.area(year) : hit.area,
      color: hit.color,
      kw: hit.kw,
    };
  }
  return {
    raw: n,
    zh: n,
    orig: n,
    capital: '—',
    regime: year < 1900 ? '历史政权 / 领地' : '国家 / 地区',
    ruler: '—',
    area: '—',
    color: WATERCOLOR[hashStr(n) % WATERCOLOR.length],
    kw: [n.toLowerCase()],
  };
}

// ------------------------------------------------------------------ Interactive Atlas Controller (Browser Only)
const IS_BROWSER = typeof window !== 'undefined' && typeof document !== 'undefined';
const FACE = IS_BROWSER && /[?&]face=/.test(location.search);

const snapCache = new Map();
let riversData = null;
let mapMeta = null;

async function fetchSnapshot(snapYear) {
  if (snapCache.has(snapYear)) return snapCache.get(snapYear);
  const p = (async () => {
    try {
      const r = await fetch(`assets/map/y${snapYear}.json`, { cache: 'force-cache' });
      if (!r.ok) return { f: [] };
      const d = await r.json();
      // Precompute bounding boxes & rough centroid for fast hit-testing and copperplate labels
      const feats = (d.f || []).map((f, idx) => {
        const rings = f.t === 'MP' ? f.c.flat(1) : f.c;
        let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90, bestRing = rings[0] || [], bestArea = 0;
        for (const ring of rings) {
          let rMinX = 180, rMaxX = -180, rMinY = 90, rMaxY = -90;
          for (const [lo, la] of ring) {
            if (lo < minLon) minLon = lo; if (lo > maxLon) maxLon = lo;
            if (la < minLat) minLat = la; if (la > maxLat) maxLat = la;
            if (lo < rMinX) rMinX = lo; if (lo > rMaxX) rMaxX = lo;
            if (la < rMinY) rMinY = la; if (la > rMaxY) rMaxY = la;
          }
          const span = (rMaxX - rMinX) * (rMaxY - rMinY);
          if (span > bestArea) { bestArea = span; bestRing = ring; }
        }
        let cx = 0, cy = 0;
        for (const [lo, la] of bestRing) { cx += lo; cy += la; }
        if (bestRing.length) { cx /= bestRing.length; cy /= bestRing.length; }
        return { id: `${snapYear}_${idx}`, name: f.n || '', rings, minLon, maxLon, minLat, maxLat, area: bestArea, cx, cy };
      });
      return { f: feats };
    } catch (e) {
      console.warn('map snapshot', snapYear, e);
      return { f: [] };
    }
  })();
  snapCache.set(snapYear, p);
  return p;
}

async function fetchRivers() {
  if (riversData) return riversData;
  try {
    const r = await fetch('assets/map/rivers.json', { cache: 'force-cache' });
    if (!r.ok) return [];
    const d = await r.json();
    riversData = (d.f || []).map((f) => ({ name: f.n || '', lines: f.t === 'ML' ? f.c : [f.c] }));
  } catch { riversData = []; }
  return riversData;
}

async function loadUserMap() {
  try {
    const r = await fetch('/api/map', { cache: 'no-store' });
    if (!r.ok) return { markers: [], drawings: [], prefs: {} };
    const d = await r.json();
    return { markers: d.markers || [], drawings: d.drawings || [], prefs: d.prefs || {} };
  } catch { return { markers: [], drawings: [], prefs: {} }; }
}

async function saveUserMap(data) {
  try {
    await fetch('/api/map', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  } catch (e) { console.warn('save map', e); }
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-9) + xi)) inside = !inside;
  }
  return inside;
}

function hexAlpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// Shared high-craft 19th-century copperplate map renderer
function paintCopperplate(ctx, W, H, opts) {
  const {
    year, features, prevFeatures = null, crossfade = 1, rivers = [],
    projName = 'winkel', cam = { cx: 0, cy: 0, zoom: 1 },
    layers = { political: true, relief: true, rivers: true, cities: true, railways: true, markers: true },
    hovered = null, selected = null, highlight = null,
    countryMode = null, compareFeatures = null, compareYear = null,
    user = { markers: [], drawings: [] }, bookFilter = '', draft = null,
    isWallTex = false,
  } = opts;

  const projFn = countryMode
    ? (lo, la) => projectConic(lo, la, countryMode.cx, countryMode.cy)
    : projName === 'mercator' ? projectMercator : projectWinkel;
  const baseScale = mapBaseScale(W, H, countryMode);
  const toXY = (lo, la) => {
    const [nx, ny] = projFn(lo, la);
    return [W * 0.5 + (nx - cam.cx) * baseScale * cam.zoom, H * 0.5 + (ny - cam.cy) * baseScale * cam.zoom];
  };

  ctx.save();
  // 1. Aged linen parchment ocean ground with subtle bathymetric depth gradient
  const seaG = ctx.createRadialGradient(W * 0.5, H * 0.48, Math.min(W, H) * 0.12, W * 0.5, H * 0.5, Math.hypot(W, H) * 0.58);
  seaG.addColorStop(0, layers.relief ? '#eae0c6' : '#eee5cd');
  seaG.addColorStop(0.68, layers.relief ? '#ddd0b1' : '#e2d6b9');
  seaG.addColorStop(1, '#c7b590');
  ctx.fillStyle = seaG;
  ctx.fillRect(0, 0, W, H);

  // Subtle horizontal copperplate engraving lines across the ocean
  ctx.strokeStyle = 'rgba(104,84,54,0.045)';
  ctx.lineWidth = 1;
  for (let y = 16; y < H; y += 8) { ctx.beginPath(); ctx.moveTo(14, y); ctx.lineTo(W - 14, y); ctx.stroke(); }

  // 2. Graticule (curved latitude / longitude copperplate hairlines)
  ctx.save();
  ctx.strokeStyle = 'rgba(92,70,42,0.20)';
  ctx.lineWidth = 0.85;
  for (let lon = -180; lon <= 180; lon += 30) {
    ctx.beginPath();
    for (let lat = -78; lat <= 80; lat += 6) {
      const [x, y] = toXY(lon, lat);
      lat === -78 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (let lat = -60; lat <= 75; lat += 15) {
    ctx.beginPath();
    ctx.strokeStyle = lat === 0 ? 'rgba(130,52,32,0.34)' : 'rgba(92,70,42,0.20)';
    ctx.setLineDash(lat === 23.5 || lat === -23.5 ? [4, 4] : []);
    for (let lon = -180; lon <= 180; lon += 6) {
      const [x, y] = toXY(lon, lat);
      lon === -180 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();

  // Helper to draw a feature set's polygons
  const drawSet = (feats, alpha = 1) => {
    if (!feats?.length) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    for (const f of feats) {
      const info = polityInfo(f.name, year);
      const isFocus = countryMode && countryMode.name === f.name;
      const isHover = hovered && hovered.id === f.id;
      const isSel = (selected && selected.name === f.name) || (highlight && highlight === f.name);
      const muted = countryMode && !isFocus;

      ctx.beginPath();
      for (const ring of f.rings) {
        if (ring.length < 3) continue;
        let prevX = null;
        for (let i = 0; i < ring.length; i++) {
          const [x, y] = toXY(ring[i][0], ring[i][1]);
          // Guard against antimeridian wrap jumps
          if (i === 0 || (prevX !== null && Math.abs(x - prevX) > W * 0.45)) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
          prevX = x;
        }
        ctx.closePath();
      }
      if (layers.political) {
        ctx.fillStyle = muted ? 'rgba(222,208,178,0.72)' : hexAlpha(info.color, isSel || isHover ? 0.82 : 0.62);
        ctx.fill();
      } else {
        // Pure relief parchment land fill
        ctx.fillStyle = muted ? 'rgba(224,212,186,0.75)' : 'rgba(214,199,166,0.82)';
        ctx.fill();
      }
      // Subtle copperplate hand-tinted inner border wash (watercolor edge bleed!)
      if (!muted && layers.political) {
        ctx.strokeStyle = hexAlpha(info.color, 0.55);
        ctx.lineWidth = Math.max(1.4, Math.min(4.2, 2.2 * Math.sqrt(cam.zoom)));
        ctx.stroke();
      }
      // Engraved sepia political border
      ctx.strokeStyle = isHover || isSel ? '#d6a43c' : muted ? 'rgba(104,84,54,0.28)' : 'rgba(66,46,24,0.68)';
      ctx.lineWidth = isHover || isSel ? 2.4 : 0.9;
      ctx.stroke();
    }
    ctx.restore();
  };

  if (prevFeatures && crossfade < 0.99) drawSet(prevFeatures, 1 - crossfade);
  drawSet(features, crossfade);

  // 3. Subtle hypsometric relief mountain hachures (Alps, Carpathians, Himalayas, Andes, Rockies)
  if (layers.relief) {
    ctx.save();
    ctx.strokeStyle = 'rgba(92,68,40,0.24)';
    ctx.lineWidth = 1.1;
    const ranges = [
      [[6, 45], [10, 46.5], [14, 47], [17, 48]],             // Alps
      [[19, 49], [23, 48.5], [26, 46], [24, 45]],            // Carpathians
      [[74, 35], [82, 29.5], [90, 28], [97, 29]],            // Himalayas
      [[-77, -10], [-70, -18], [-69, -32], [-72, -46]],      // Andes
      [[-122, 54], [-114, 46], [-107, 40], [-106, 34]],      // Rockies
      [[59, 64], [59.5, 58], [58, 52]],                      // Urals
    ];
    for (const rg of ranges) {
      for (let i = 1; i < rg.length; i++) {
        const [x0, y0] = toXY(rg[i - 1][0], rg[i - 1][1]);
        const [x1, y1] = toXY(rg[i][0], rg[i][1]);
        const segs = Math.max(4, Math.round(Math.hypot(x1 - x0, y1 - y0) / 8));
        const nx = -(y1 - y0), ny = x1 - x0, nl = Math.hypot(nx, ny) || 1;
        for (let k = 0; k <= segs; k++) {
          const t = k / segs, mx = x0 + (x1 - x0) * t, my = y0 + (y1 - y0) * t;
          const h = 4.2 * Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.1));
          ctx.beginPath();
          ctx.moveTo(mx - nx / nl * h, my - ny / nl * h);
          ctx.lineTo(mx + nx / nl * h, my + ny / nl * h);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  // 4. Two-year dashed historical border comparison overlay (in Country Mode, §7.3)
  if (compareFeatures?.length) {
    ctx.save();
    ctx.strokeStyle = '#9e2618';
    ctx.lineWidth = 2.0;
    ctx.setLineDash([7, 5]);
    for (const f of compareFeatures) {
      ctx.beginPath();
      for (const ring of f.rings) {
        let prevX = null;
        for (let i = 0; i < ring.length; i++) {
          const [x, y] = toXY(ring[i][0], ring[i][1]);
          if (i === 0 || (prevX !== null && Math.abs(x - prevX) > W * 0.45)) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
          prevX = x;
        }
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 5. Real Natural Earth Rivers
  if (layers.rivers && rivers.length) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56,96,122,0.52)';
    ctx.lineWidth = Math.max(0.75, Math.min(1.9, 0.9 * Math.sqrt(cam.zoom)));
    for (const rv of rivers) {
      for (const line of rv.lines) {
        ctx.beginPath();
        for (let i = 0; i < line.length; i++) {
          const [x, y] = toXY(line[i][0], line[i][1]);
          i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 6. Historical Railways (shown for years after each trunk line opened)
  if (layers.railways && year >= 1840) {
    ctx.save();
    ctx.strokeStyle = 'rgba(42,32,22,0.68)';
    ctx.lineWidth = 1.4;
    for (const rw of RAILWAYS) {
      if (year < rw.from) continue;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      rw.pts.forEach(([lo, la], i) => {
        const [x, y] = toXY(lo, la);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Shared 2D label collision tracker (reserve title cartouche & compass rose boxes first)
  const padBox = isWallTex ? 24 : 16;
  const placedBoxes = [
    // Reserve compass rose lower-left
    [padBox + 18, H - padBox - 118, 96, 96],
  ];
  if (isWallTex || !countryMode) {
    const cw = isWallTex ? 344 : 268, ch = isWallTex ? 78 : 64;
    const cy = padBox + (isWallTex ? 52 : 40);
    placedBoxes.push([W / 2 - cw / 2, cy - ch / 2, cw, ch]);
  }
  const fitsBox = (bx, by, bw, bh) => {
    if (bx < padBox + 8 || by < padBox + 8 || bx + bw > W - padBox - 8 || by + bh > H - padBox - 8) return false;
    for (const [ox, oy, ow, oh] of placedBoxes) {
      if (bx < ox + ow && bx + bw > ox && by < oy + oh && by + bh > oy) return false;
    }
    return true;
  };

  // 7. Copperplate Italic Polity Labels (priority-sorted + non-overlapping!)
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const labeled = new Set();
  const sortedFeats = [...(features || [])].sort((a, b) => {
    const af = countryMode && countryMode.name === a.name ? 1 : 0;
    const bf = countryMode && countryMode.name === b.name ? 1 : 0;
    if (af !== bf) return bf - af;
    return (b.area || 0) - (a.area || 0);
  });
  for (const f of sortedFeats) {
    const nmTrim = (f.name || '').trim();
    if (!nmTrim || labeled.has(nmTrim)) continue;
    const minArea = Math.max(4, 150 / (cam.zoom * cam.zoom));
    const isFocus = !!(countryMode && countryMode.name === f.name);
    if (f.area < minArea && !isFocus) continue;
    const info = polityInfo(nmTrim, year);
    if (labeled.has(info.zh)) continue;
    const [x, y] = toXY(f.cx, f.cy);
    if (x < 28 || x > W - 28 || y < 28 || y > H - 28) continue;
    const sz = Math.max(10, Math.min(18.5, (9.5 + Math.log10(Math.max(10, f.area)) * 2.15) * (isWallTex ? 1.12 : 1)));
    ctx.font = `italic 600 ${sz}px "Songti SC", Baskerville, Georgia, serif`;
    const tw = ctx.measureText(info.zh).width;
    const bx = x - tw / 2 - 4, by = y - sz / 2 - 3, bw = tw + 8, bh = sz + 6;
    if (!isFocus && !fitsBox(bx, by, bw, bh)) continue;
    labeled.add(nmTrim);
    labeled.add(info.zh);
    placedBoxes.push([bx, by, bw, bh]);
    ctx.fillStyle = 'rgba(246,238,218,0.78)';
    ctx.fillText(info.zh, x + 0.9, y + 0.9);
    ctx.fillStyle = countryMode && !isFocus ? 'rgba(84,64,38,0.48)' : 'rgba(40,24,10,0.92)';
    ctx.fillText(info.zh, x, y);
  }
  ctx.restore();

  // 8. Historical Capitals & Great Cities (with collision-avoidant label placement)
  if (layers.cities) {
    ctx.save();
    for (const c of CITIES) {
      if (c.from && year < c.from) continue;
      if (!countryMode && cam.zoom < c.minZ && c.imp < 3) continue;
      const [x, y] = toXY(c.lon, c.lat);
      if (x < 24 || x > W - 24 || y < 24 || y > H - 24) continue;
      const nm = c.zhAfter && year >= c.zhAfter[0] ? c.zhAfter[1] : c.zh;
      ctx.fillStyle = '#8b2416';
      ctx.beginPath(); ctx.arc(x, y, c.imp >= 3 ? 3.2 : 2.3, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#f5ebd4'; ctx.lineWidth = 1; ctx.stroke();
      const csz = c.imp >= 3 ? 11.5 : 10;
      ctx.font = `italic ${csz}px "Songti SC", Baskerville, serif`;
      const tw = ctx.measureText(nm).width;
      const offsets = [
        [6, -csz - 1, 'left'],
        [6, 3, 'left'],
        [-tw - 6, -csz - 1, 'left'],
        [-tw - 6, 3, 'left'],
      ];
      for (const [ox, oy] of offsets) {
        const bx = x + ox - 2, by = y + oy - 1, bw = tw + 4, bh = csz + 3;
        if (fitsBox(bx, by, bw, bh)) {
          placedBoxes.push([bx, by, bw, bh]);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillStyle = 'rgba(248,240,220,0.82)'; ctx.fillText(nm, x + ox + 0.7, y + oy + 0.7);
          ctx.fillStyle = '#2d1c0c'; ctx.fillText(nm, x + ox, y + oy);
          break;
        }
      }
    }
    ctx.restore();
  }

  // 9. User Markers & Drawings (filtered by year range and optional book filter!)
  if (layers.markers) {
    const visible = (item) => {
      if (bookFilter && item.book && item.book !== bookFilter) return false;
      if (item.y0 != null && year < item.y0) return false;
      if (item.y1 != null && year > item.y1) return false;
      return true;
    };
    // Polygons (regions)
    for (const m of (user.markers || []).filter((x) => x.kind === 'region' && visible(x))) {
      if (!m.pts?.length) continue;
      ctx.save();
      ctx.beginPath();
      m.pts.forEach(([lo, la], i) => { const [x, y] = toXY(lo, la); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); });
      ctx.closePath();
      ctx.fillStyle = hexAlpha(m.color || '#9e3628', 0.24); ctx.fill();
      ctx.strokeStyle = hexAlpha(m.color || '#9e3628', 0.78); ctx.lineWidth = 1.8; ctx.setLineDash([5, 3]); ctx.stroke();
      ctx.setLineDash([]);
      if (m.title) {
        const cx = m.pts.reduce((a, p) => a + p[0], 0) / m.pts.length;
        const cy = m.pts.reduce((a, p) => a + p[1], 0) / m.pts.length;
        const [tx, ty] = toXY(cx, cy);
        ctx.font = 'italic 600 12px "Songti SC", Baskerville, serif';
        ctx.fillStyle = '#6c1f14'; ctx.textAlign = 'center'; ctx.fillText(m.title, tx, ty);
      }
      ctx.restore();
    }
    // Arrowed Routes (marches / voyages / migrations)
    for (const m of (user.markers || []).filter((x) => x.kind === 'route' && visible(x))) {
      if (!m.pts || m.pts.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = m.color || '#8c2618'; ctx.lineWidth = 2.2; ctx.setLineDash([8, 5]);
      ctx.beginPath();
      const spts = m.pts.map(([lo, la]) => toXY(lo, la));
      spts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke(); ctx.setLineDash([]);
      // Arrowhead at end
      const a = spts[spts.length - 2], b = spts[spts.length - 1];
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      ctx.fillStyle = m.color || '#8c2618';
      ctx.beginPath();
      ctx.moveTo(b[0], b[1]);
      ctx.lineTo(b[0] - 11 * Math.cos(ang - 0.42), b[1] - 11 * Math.sin(ang - 0.42));
      ctx.lineTo(b[0] - 11 * Math.cos(ang + 0.42), b[1] - 11 * Math.sin(ang + 0.42));
      ctx.closePath(); ctx.fill();
      if (m.title) {
        const mid = spts[spts.length >> 1];
        ctx.font = 'italic 600 11.5px "Songti SC", Baskerville, serif';
        ctx.fillStyle = '#5c180e'; ctx.fillText(m.title + (m.date ? ` (${m.date})` : ''), mid[0] + 6, mid[1] - 6);
      }
      ctx.restore();
    }
    // Freehand ink brush strokes
    for (const dr of (user.drawings || []).filter(visible)) {
      if (!dr.pts || dr.pts.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = dr.color || '#4a2614'; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      dr.pts.forEach(([lo, la], i) => { const [x, y] = toXY(lo, la); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); });
      ctx.stroke();
      ctx.restore();
    }
    // Calligraphic text annotations
    for (const m of (user.markers || []).filter((x) => x.kind === 'text' && visible(x))) {
      const [x, y] = toXY(m.lon, m.lat);
      ctx.save();
      ctx.font = 'italic 600 14px "Kaiti SC", "Songti SC", Baskerville, serif';
      ctx.fillStyle = 'rgba(248,240,220,0.72)'; ctx.fillText(m.title || '', x + 1, y + 1);
      ctx.fillStyle = '#5a1e12'; ctx.fillText(m.title || '', x, y);
      ctx.restore();
    }
    // Brass Pins with Paper Flags
    for (const m of (user.markers || []).filter((x) => x.kind === 'pin' && visible(x))) {
      const [x, y] = toXY(m.lon, m.lat);
      ctx.save();
      // Pin shadow
      ctx.fillStyle = 'rgba(0,0,0,0.32)'; ctx.beginPath(); ctx.ellipse(x + 2, y + 2, 5, 2.5, 0, 0, Math.PI * 2); ctx.fill();
      // Paper flag
      const label = m.title || '标记';
      ctx.font = '600 11.5px "Songti SC", Baskerville, serif';
      const fw = Math.max(46, Math.min(160, ctx.measureText(label).width + 16)), fh = 20;
      ctx.fillStyle = '#f8f0dc'; ctx.strokeStyle = '#8b6830'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.roundRect(x + 4, y - fh - 12, fw, fh, 3); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#321e0a'; ctx.textBaseline = 'middle';
      ctx.fillText(label, x + 11, y - fh / 2 - 11, fw - 12);
      // Brass pin needle & gleaming spherical head
      ctx.strokeStyle = '#6c501e'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 4, y - 16); ctx.stroke();
      const pg = ctx.createRadialGradient(x + 3, y - 18, 1, x + 4, y - 17, 5.5);
      pg.addColorStop(0, '#fff2c4'); pg.addColorStop(0.55, '#c99b44'); pg.addColorStop(1, '#684812');
      ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(x + 4, y - 17, 5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  // Active in-progress draft stroke / route / polygon preview
  if (draft?.pts?.length) {
    ctx.save();
    ctx.strokeStyle = '#a82818'; ctx.lineWidth = 2.2; ctx.setLineDash([5, 4]);
    ctx.beginPath();
    draft.pts.forEach(([lo, la], i) => { const [x, y] = toXY(lo, la); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); });
    ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();
  }

  // 10. Ornate 19th-Century Copperplate Map Border, Compass Rose & Baroque Year Cartouche
  ctx.save();
  const pad = isWallTex ? 24 : 16;
  ctx.strokeStyle = 'rgba(56,38,16,0.78)'; ctx.lineWidth = 3;
  ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
  ctx.lineWidth = 1;
  ctx.strokeRect(pad + 6, pad + 6, W - (pad + 6) * 2, H - (pad + 6) * 2);
  // Alternating black-and-cream degree border segments
  const seg = 36;
  for (let x = pad; x < W - pad - seg; x += seg * 2) {
    ctx.fillStyle = 'rgba(56,38,16,0.68)';
    ctx.fillRect(x, pad, seg, 6); ctx.fillRect(x, H - pad - 6, seg, 6);
  }
  // Ornate 16-point Copperplate Compass Rose in lower-left ocean
  drawCompassRose(ctx, pad + 64, H - pad - 68, isWallTex ? 40 : 32);
  // Baroque Year Title Cartouche at top center (on wall texture & global view)
  if (isWallTex || !countryMode) {
    const cw = isWallTex ? 330 : 254, ch = isWallTex ? 66 : 52;
    const cx = W / 2, cy = pad + (isWallTex ? 52 : 40);
    ctx.fillStyle = 'rgba(246,238,218,0.92)';
    ctx.strokeStyle = '#6c4f20'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(cx - cw / 2, cy - ch / 2, cw, ch, 8); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(168,130,62,0.75)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(cx - cw / 2 + 5, cy - ch / 2 + 5, cw - 10, ch - 10, 5); ctx.stroke();
    ctx.fillStyle = '#34220c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `600 ${isWallTex ? 20 : 15}px Baskerville, Georgia, serif`;
    ctx.fillText(`ORBIS TERRARUM · ${year >= 2020 ? 'MMXXVI' : year}`, cx, cy - (isWallTex ? 10 : 8));
    const ms = MILESTONES.find((m) => m.year === year);
    ctx.font = `italic ${isWallTex ? 13 : 11.5}px "Songti SC", Baskerville, serif`;
    ctx.fillStyle = '#6a4a1c';
    ctx.fillText(`世界舆图 · ${year >= 2020 ? '当代' : `${year}年`}${ms ? `（${ms.note}）` : ''}${compareYear ? ` · 对照 ${compareYear}年` : ''}`, cx, cy + (isWallTex ? 13 : 10));
  }
  ctx.restore();
  ctx.restore();
}

function drawCompassRose(ctx, cx, cy, r) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(72,50,22,0.58)'; ctx.lineWidth = 1.1;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const len = i % 2 === 0 ? r * 0.95 : r * 0.62;
    const w = i % 2 === 0 ? r * 0.16 : r * 0.11;
    ctx.save(); ctx.rotate(a);
    ctx.fillStyle = '#4c3214';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.lineTo(len * 0.24, -w); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d4b472';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.lineTo(len * 0.24, w); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#5a3b14'; ctx.font = `600 ${r * 0.34}px Baskerville, serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('N', 0, -r * 1.16);
  ctx.restore();
}

// ------------------------------------------------------------------ Singleton Interactive Controller
export function createWorldMap() {
  if (!IS_BROWSER || FACE) return null;
  const st = {
    year: 1815,
    exactDate: '',
    features: [],
    prevFeatures: null,
    crossfade: 1,
    rivers: [],
    proj: 'winkel',
    cam: { cx: 0, cy: 0, zoom: 1.05 },
    layers: { political: true, relief: true, rivers: true, cities: true, railways: true, markers: true },
    hovered: null,
    selected: null,
    highlight: null,
    countryMode: null, // { name, zh, cx, cy }
    compareYear: null,
    compareMode: 'none', // 'none' | 'overlay' | 'split'
    compareFeatures: null,
    tool: 'pan', // 'pan' | 'pin' | 'route' | 'region' | 'text' | 'brush' | 'erase'
    draft: null,
    bookFilter: '',
    user: { markers: [], drawings: [], prefs: {} },
    undoStack: [],
    active: false,
    onWallTexture: null,
  };

  let uiEl = null, cv = null, ctx = null, cvB = null, ctxB = null, cardEl = null, tipEl = null;
  let wallCanvas = null, wallTex = null, animT = 0;

  async function initData() {
    const [snap, riv, umap] = await Promise.all([fetchSnapshot(nearestSnapshot(st.year)), fetchRivers(), loadUserMap()]);
    st.features = snap.f;
    st.rivers = riv;
    st.user = umap;
    if (umap.prefs?.year) {
      st.year = umap.prefs.year;
      st.features = (await fetchSnapshot(nearestSnapshot(st.year))).f;
    }
    renderWallTexture();
    if (st.active) drawUI();
  }

  function renderWallTexture() {
    if (!wallCanvas) {
      wallCanvas = document.createElement('canvas');
      wallCanvas.width = 1600; wallCanvas.height = 960;
    }
    const wx = wallCanvas.getContext('2d');
    paintCopperplate(wx, wallCanvas.width, wallCanvas.height, {
      year: st.year, features: st.features, rivers: st.rivers, projName: st.proj,
      cam: { cx: 0, cy: 0, zoom: 1.02 }, layers: st.layers, user: st.user, isWallTex: true,
    });
    if (st.onWallTexture) st.onWallTexture(wallCanvas);
  }

  async function setYear(nextYear) {
    const y = Math.max(1648, Math.min(2026, Math.round(nextYear)));
    const prevSnap = nearestSnapshot(st.year);
    const nextSnap = nearestSnapshot(y);
    st.year = y;
    if (prevSnap !== nextSnap) {
      st.prevFeatures = st.features;
      st.crossfade = 0;
      const snap = await fetchSnapshot(nextSnap);
      st.features = snap.f;
      const t0 = performance.now();
      const fade = (now) => {
        st.crossfade = Math.min(1, (now - t0) / 420);
        drawUI();
        if (st.crossfade < 1) requestAnimationFrame(fade);
        else { st.prevFeatures = null; renderWallTexture(); }
      };
      requestAnimationFrame(fade);
    } else {
      drawUI();
      renderWallTexture();
    }
    syncChrome();
    if (st.selected) openCountryCard(st.selected);
  }

  async function setCompare(year, mode) {
    st.compareYear = year ? +year : null;
    st.compareMode = st.compareYear ? (mode || 'overlay') : 'none';
    st.compareFeatures = st.compareYear ? (await fetchSnapshot(nearestSnapshot(st.compareYear))).f : null;
    syncChrome();
    if (st.selected && cardEl && !cardEl.hidden) openCountryCard(st.selected);
    drawUI();
  }

  function pushUndo() {
    st.undoStack.push(JSON.stringify({ markers: st.user.markers, drawings: st.user.drawings }));
    if (st.undoStack.length > 30) st.undoStack.shift();
  }
  function undo() {
    const prev = st.undoStack.pop();
    if (!prev) return;
    const p = JSON.parse(prev);
    st.user.markers = p.markers; st.user.drawings = p.drawings;
    saveUserMap(st.user); renderWallTexture(); drawUI();
  }

  function currentProj() {
    return st.countryMode ? (lo, la) => projectConic(lo, la, st.countryMode.cx, st.countryMode.cy)
      : st.proj === 'mercator' ? projectMercator : projectWinkel;
  }

  function screenToLonLat(px, py, targetCv = cv) {
    if (!targetCv) return [0, 0];
    const r = targetCv.getBoundingClientRect();
    const W = r.width, H = r.height;
    const baseScale = mapBaseScale(W, H, st.countryMode);
    const nx = st.cam.cx + (px - r.left - W * 0.5) / (baseScale * st.cam.zoom);
    const ny = st.cam.cy + (py - r.top - H * 0.5) / (baseScale * st.cam.zoom);
    return unproject(nx, ny, currentProj());
  }

  function hitFeature(lon, lat) {
    // Check smallest-area matching polygon first so microstates/enclaves win cleanly
    let best = null;
    for (const f of st.features) {
      if (lon < f.minLon || lon > f.maxLon || lat < f.minLat || lat > f.maxLat) continue;
      if (f.rings.some((ring) => pointInRing(lon, lat, ring))) {
        if (!best || f.area < best.area) best = f;
      }
    }
    return best;
  }

  function hitUserMarker(lon, lat) {
    const tol = 5.5 / st.cam.zoom;
    for (let i = st.user.markers.length - 1; i >= 0; i--) {
      const m = st.user.markers[i];
      if (m.lon != null && Math.hypot(m.lon - lon, m.lat - lat) < tol) return { list: 'markers', idx: i, item: m };
      if (m.pts?.some(([lo, la]) => Math.hypot(lo - lon, la - lat) < tol)) return { list: 'markers', idx: i, item: m };
    }
    for (let i = st.user.drawings.length - 1; i >= 0; i--) {
      const dr = st.user.drawings[i];
      if (dr.pts?.some(([lo, la]) => Math.hypot(lo - lon, la - lat) < tol)) return { list: 'drawings', idx: i, item: dr };
    }
    return null;
  }

  function flyTo(lon, lat, targetZoom = 2.6, highlightName = null) {
    const [tx, ty] = currentProj()(lon, lat);
    const s0 = { ...st.cam }, t0 = performance.now();
    st.highlight = highlightName;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / 560), e = 1 - (1 - t) ** 3;
      st.cam.cx = s0.cx + (tx - s0.cx) * e;
      st.cam.cy = s0.cy + (ty - s0.cy) * e;
      st.cam.zoom = s0.zoom + (targetZoom - s0.zoom) * e;
      drawUI();
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function enterCountryMode(f) {
    const info = polityInfo(f.name, st.year);
    st.countryMode = { name: f.name, zh: info.zh, cx: f.cx, cy: f.cy };
    const span = Math.max(8, Math.max(f.maxLon - f.minLon, (f.maxLat - f.minLat) * 1.4));
    st.cam = { cx: 0, cy: 0, zoom: Math.max(0.85, Math.min(4.8, 36 / span)) };
    st.selected = f;
    syncChrome();
    openCountryCard(f);
    drawUI();
  }

  function exitCountryMode() {
    st.countryMode = null;
    st.compareYear = null; st.compareMode = 'none'; st.compareFeatures = null;
    st.cam = { cx: 0, cy: 0, zoom: 1.05 };
    syncChrome();
    drawUI();
  }

  function searchPlace(query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return false;
    // 1. Search historical cities
    for (const c of CITIES) {
      if ([c.zh, c.orig, c.zhAfter?.[1] || ''].some((s) => s.toLowerCase().includes(q))) {
        if (st.countryMode) exitCountryMode();
        flyTo(c.lon, c.lat, 3.4, null);
        return true;
      }
    }
    // 2. Search polities (Chinese or original name)
    for (const f of st.features) {
      const info = polityInfo(f.name, st.year);
      if ([f.name, info.zh, info.orig, ...(info.kw || [])].some((s) => s.toLowerCase().includes(q))) {
        if (st.countryMode) exitCountryMode();
        st.selected = f;
        flyTo(f.cx, f.cy, Math.max(1.8, Math.min(4.2, 70 / Math.max(12, f.maxLon - f.minLon))), f.name);
        openCountryCard(f);
        return true;
      }
    }
    return false;
  }

  function openCountryCard(f) {
    if (!cardEl || !f) return;
    const info = polityInfo(f.name, st.year);
    const kws = [...new Set([info.zh, info.raw, info.orig, ...(info.kw || [])].map((s) => s.toLowerCase()).filter((s) => s.length >= 2))];
    // Find matching notes & books mentioning this polity
    const allNotes = (typeof F !== 'undefined' ? F.notes : []) || [];
    const matchNotes = allNotes.filter((n) => {
      const hay = [n.text || '', ...(n.tags || []), ...(n.anchors || []).flatMap((a) => [a.en || '', a.zh || ''])].join(' ').toLowerCase();
      return kws.some((k) => hay.includes(k));
    }).slice(0, 4);
    const allBooks = (typeof S !== 'undefined' ? S.books : []) || [];
    const matchBooks = allBooks.filter((b) => {
      const hay = [b.title || '', window.titleZh?.(b.title) || ''].join(' ').toLowerCase();
      return kws.some((k) => hay.includes(k));
    }).slice(0, 4);

    cardEl.innerHTML = `
      <div class="wmc-head">
        <div>
          <div class="wmc-zh">${info.zh}</div>
          <div class="wmc-orig">${info.orig} · ${st.year >= 2020 ? '当代' : `${st.year}年`}</div>
        </div>
        <button class="wmc-x" title="关闭">×</button>
      </div>
      <dl class="wmc-facts">
        <dt>政体</dt><dd>${info.regime}</dd>
        <dt>君主 / 元首</dt><dd>${info.ruler}</dd>
        <dt>首都</dt><dd>${info.capital}</dd>
        <dt>疆域面积</dt><dd>${info.area}</dd>
      </dl>
      <div class="wmc-acts">
        ${st.countryMode?.name === f.name
          ? `<button data-act="exit">返回世界舆图</button>`
          : `<button data-act="country" class="primary">只看这一国（等积投影）</button>`}
      </div>
      ${st.countryMode?.name === f.name ? `
        <div class="wmc-cmp">
          <span>疆界对照：</span>
          <select id="wmcCmpYear">
            <option value="">不对照</option>
            ${MILESTONES.filter((m) => m.year !== st.year).map((m) => `<option value="${m.year}"${st.compareYear === m.year ? ' selected' : ''}>${m.label}年</option>`).join('')}
          </select>
          <button data-cmp="overlay" class="${st.compareMode === 'overlay' ? 'on' : ''}">虚线叠图</button>
          <button data-cmp="split" class="${st.compareMode === 'split' ? 'on' : ''}">左右对开</button>
        </div>` : ''}
      ${matchBooks.length ? `<div class="wmc-sec"><h5>书库相关书目</h5>${matchBooks.map((b) => `<button class="wmc-link" data-book="${b.id}">《${window.titleZh?.(b.title) || b.title}》</button>`).join('')}</div>` : ''}
      ${matchNotes.length ? `<div class="wmc-sec"><h5>相关读书笔记</h5>${matchNotes.map((n) => `<button class="wmc-link" data-note="${n.id}">p.${n.page} · ${(n.text || n.anchors?.[0]?.zh || '').slice(0, 34)}</button>`).join('')}</div>` : ''}`;

    cardEl.hidden = false;
    cardEl.querySelector('.wmc-x').onclick = () => { cardEl.hidden = true; st.selected = null; drawUI(); };
    const cBtn = cardEl.querySelector('[data-act="country"]');
    if (cBtn) cBtn.onclick = () => enterCountryMode(f);
    const eBtn = cardEl.querySelector('[data-act="exit"]');
    if (eBtn) eBtn.onclick = exitCountryMode;
    const cmpSel = cardEl.querySelector('#wmcCmpYear');
    if (cmpSel) cmpSel.onchange = () => setCompare(cmpSel.value, st.compareMode === 'none' ? 'overlay' : st.compareMode);
    for (const b of cardEl.querySelectorAll('[data-cmp]')) {
      b.onclick = () => {
        const y = cmpSel?.value || (st.year === 1815 ? 1789 : 1815);
        setCompare(y, b.dataset.cmp);
      };
    }
    for (const b of cardEl.querySelectorAll('[data-book]')) {
      b.onclick = () => { hideUI(); window.BookAnim?.leaveShelf?.(); window.takeBook?.(b.dataset.book); };
    }
    for (const b of cardEl.querySelectorAll('[data-note]')) {
      const note = matchNotes.find((x) => x.id === b.dataset.note);
      if (note) b.onclick = () => { hideUI(); window.BookAnim?.leaveShelf?.(); setTimeout(() => window.goNote?.(note), 400); };
    }
  }

  function ensureUI() {
    if (uiEl) return;
    uiEl = document.createElement('div');
    uiEl.id = 'worldMapUI';
    uiEl.hidden = true;
    uiEl.innerHTML = `
      <div class="wm-top">
        <div class="wm-crumb"><button id="wmHome">世界舆图</button><span id="wmSub"></span></div>
        <div class="wm-search"><input id="wmQ" type="search" placeholder="查找国名或城市（中文 / 原文）…"><button id="wmGo">寻访</button></div>
        <div class="wm-layers" role="group" aria-label="图层">
          <button data-l="political" class="on">政区</button>
          <button data-l="relief" class="on">地形</button>
          <button data-l="rivers" class="on">河流</button>
          <button data-l="cities" class="on">都城</button>
          <button data-l="railways" class="on">铁路</button>
          <button data-l="markers" class="on">标记</button>
        </div>
        <div class="wm-proj" role="group" aria-label="投影">
          <button data-p="winkel" class="on" title="温克尔三重投影（默认）">温克尔</button>
          <button data-p="mercator" title="墨卡托投影">墨卡托</button>
        </div>
      </div>
      <div class="wm-tools" role="toolbar" aria-label="地图标记工具">
        <button data-t="pan" class="on" title="浏览与点选国家">浏览</button>
        <button data-t="pin" title="插黄铜图钉与纸旗">图钉</button>
        <button data-t="route" title="逐点绘制带箭头虚线路线（双击结束）">路线</button>
        <button data-t="region" title="绘制手绘淡彩多边形区域（双击结束）">区域</button>
        <button data-t="text" title="在图上直接写花体批注">批注</button>
        <button data-t="brush" title="自由墨水画笔">画笔</button>
        <button data-t="erase" title="点击擦除标记">橡皮</button>
        <button id="wmUndo" title="撤销上一步">撤销</button>
        <button id="wmExport" title="导出标记 JSON">导出</button>
      </div>
      <div class="wm-stage">
        <canvas id="wmCanvas"></canvas>
        <canvas id="wmCanvasB" hidden></canvas>
      </div>
      <div class="wm-hover" hidden></div>
      <div class="wm-card" hidden></div>
      <div class="wm-ruler">
        <div class="wm-miles">${MILESTONES.map((m) => `<button data-y="${m.year}" title="${m.note}">${m.label}</button>`).join('')}</div>
        <label class="wm-date" title="1886年后可指定任意年月日"><span>精准日期</span><input id="wmDate" type="date" min="1886-01-01" max="2026-12-31"></label>
      </div>`;
    document.body.append(uiEl);

    cv = uiEl.querySelector('#wmCanvas');
    ctx = cv.getContext('2d');
    cvB = uiEl.querySelector('#wmCanvasB');
    ctxB = cvB.getContext('2d');
    cardEl = uiEl.querySelector('.wm-card');
    tipEl = uiEl.querySelector('.wm-hover');

    // Top controls wiring
    uiEl.querySelector('#wmHome').onclick = () => { if (st.countryMode) exitCountryMode(); else { st.cam = { cx: 0, cy: 0, zoom: 1.05 }; drawUI(); } };
    const qEl = uiEl.querySelector('#wmQ');
    uiEl.querySelector('#wmGo').onclick = () => searchPlace(qEl.value);
    qEl.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') searchPlace(qEl.value); });
    for (const b of uiEl.querySelectorAll('.wm-layers button')) {
      b.onclick = () => { st.layers[b.dataset.l] = !st.layers[b.dataset.l]; b.classList.toggle('on', st.layers[b.dataset.l]); renderWallTexture(); drawUI(); };
    }
    for (const b of uiEl.querySelectorAll('.wm-proj button')) {
      b.onclick = () => { st.proj = b.dataset.p; syncChrome(); renderWallTexture(); drawUI(); };
    }
    for (const b of uiEl.querySelectorAll('.wm-tools button[data-t]')) {
      b.onclick = () => { st.tool = b.dataset.t; st.draft = null; syncChrome(); drawUI(); };
    }
    uiEl.querySelector('#wmUndo').onclick = undo;
    uiEl.querySelector('#wmExport').onclick = () => {
      const blob = new Blob([JSON.stringify(st.user, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'worldmap-notes.json'; a.click();
    };
    for (const b of uiEl.querySelectorAll('.wm-miles button')) {
      b.onclick = () => setYear(+b.dataset.y);
    }
    const dateIn = uiEl.querySelector('#wmDate');
    dateIn.onchange = () => {
      if (!dateIn.value) return;
      st.exactDate = dateIn.value;
      const y = parseInt(dateIn.value.slice(0, 4), 10);
      if (Number.isFinite(y)) setYear(y);
    };

    // Canvas pan / zoom / hover / click / double-click / marker drawing
    let drag = null;
    cv.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const [lon, lat] = screenToLonLat(e.clientX, e.clientY);
      if (st.tool === 'brush') {
        st.draft = { kind: 'brush', pts: [[lon, lat]] };
        cv.setPointerCapture(e.pointerId);
        return;
      }
      if (st.tool === 'pan') {
        drag = { sx: e.clientX, sy: e.clientY, cx0: st.cam.cx, cy0: st.cam.cy, moved: false };
        cv.setPointerCapture(e.pointerId);
      }
    });
    cv.addEventListener('pointermove', (e) => {
      if (st.tool === 'brush' && st.draft) {
        const [lon, lat] = screenToLonLat(e.clientX, e.clientY);
        st.draft.pts.push([lon, lat]);
        drawUI();
        return;
      }
      if (drag) {
        const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
        if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true;
        if (drag.moved) {
          const r = cv.getBoundingClientRect();
          const baseScale = mapBaseScale(r.width, r.height, st.countryMode);
          st.cam.cx = Math.max(-1.6, Math.min(1.6, drag.cx0 - dx / (baseScale * st.cam.zoom)));
          st.cam.cy = Math.max(-1.1, Math.min(1.1, drag.cy0 - dy / (baseScale * st.cam.zoom)));
          drawUI();
        }
        return;
      }
      // Hover polity gold border + bilingual tag
      const [lon, lat] = screenToLonLat(e.clientX, e.clientY);
      const hit = hitFeature(lon, lat);
      if (hit?.id !== st.hovered?.id) { st.hovered = hit; drawUI(); }
      if (hit && st.tool === 'pan') {
        const info = polityInfo(hit.name, st.year);
        tipEl.textContent = info.zh === info.orig ? info.zh : `${info.zh} · ${info.orig}`;
        tipEl.hidden = false;
        tipEl.style.left = `${Math.min(innerWidth - 220, e.clientX + 14)}px`;
        tipEl.style.top = `${Math.max(66, e.clientY - 28)}px`;
      } else tipEl.hidden = true;
    });
    cv.addEventListener('pointerup', () => {
      if (st.tool === 'brush' && st.draft) {
        if (st.draft.pts.length > 2) {
          pushUndo();
          st.user.drawings.push({ id: 'd' + Date.now(), pts: st.draft.pts, color: '#582214', y0: null, y1: null });
          saveUserMap(st.user); renderWallTexture();
        }
        st.draft = null; drawUI(); return;
      }
      if (drag) { const m = drag.moved; drag = null; if (m) return; }
    });
    cv.addEventListener('click', (e) => {
      const [lon, lat] = screenToLonLat(e.clientX, e.clientY);
      if (st.tool === 'erase') {
        const h = hitUserMarker(lon, lat);
        if (h) {
          pushUndo();
          st.user[h.list].splice(h.idx, 1);
          saveUserMap(st.user); renderWallTexture(); drawUI();
        }
        return;
      }
      if (st.tool === 'pin' || st.tool === 'text') {
        const title = prompt(st.tool === 'pin' ? '图钉纸旗名称：' : '地图花体批注：', '');
        if (!title || !title.trim()) return;
        const note = st.tool === 'pin' ? (prompt('补充说明（可留空）：', '') || '') : '';
        const yr = prompt('仅在哪些年份显示？（例如 1789-1815，留空则始终显示）', '');
        const ym = /(\d{4})\s*[-–~]\s*(\d{4})/.exec(yr || '');
        const singleY = !ym && /(\d{4})/.exec(yr || '');
        pushUndo();
        st.user.markers.push({
          id: 'm' + Date.now(), kind: st.tool, lon, lat, title: title.trim(), note,
          y0: ym ? +ym[1] : singleY ? +singleY[1] : null,
          y1: ym ? +ym[2] : singleY ? +singleY[1] : null,
          book: typeof S !== 'undefined' ? S.book?.id || null : null,
          page: typeof S !== 'undefined' ? S.units?.[S.ui]?.[0] || null : null,
        });
        saveUserMap(st.user); renderWallTexture(); drawUI(); return;
      }
      if (st.tool === 'route' || st.tool === 'region') {
        if (!st.draft) st.draft = { kind: st.tool, pts: [] };
        st.draft.pts.push([lon, lat]);
        drawUI(); return;
      }
      // Check clickable book-linked pin first
      const mh = hitUserMarker(lon, lat);
      if (mh?.item?.book && mh?.item?.page && confirm(`标记「${mh.item.title}」\n${mh.item.note || ''}\n\n是否跳到关联书页（第 ${mh.item.page} 页）？`)) {
        hideUI(); window.BookAnim?.leaveShelf?.();
        setTimeout(() => window.go?.(mh.item.book, mh.item.page, null), 420);
        return;
      }
      const f = hitFeature(lon, lat);
      if (f) { st.selected = f; openCountryCard(f); drawUI(); }
    });
    cv.addEventListener('dblclick', (e) => {
      if ((st.tool === 'route' || st.tool === 'region') && st.draft && st.draft.pts.length >= 2) {
        const title = prompt(st.tool === 'route' ? '路线名称（如：拿破仑东征）：' : '区域名称（如：势力范围）：', '') || '';
        const date = st.tool === 'route' ? (prompt('日期标注（可留空，如 1805）：', '') || '') : '';
        pushUndo();
        st.user.markers.push({ id: 'm' + Date.now(), kind: st.tool, pts: st.draft.pts, title: title.trim(), date: date.trim(), color: st.tool === 'route' ? '#8c2416' : '#8a5228' });
        st.draft = null; saveUserMap(st.user); renderWallTexture(); drawUI(); return;
      }
      const [lon, lat] = screenToLonLat(e.clientX, e.clientY);
      const f = hitFeature(lon, lat);
      if (f) enterCountryMode(f);
    });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault(); e.stopPropagation();
      const factor = Math.exp(-(e.deltaMode ? e.deltaY * 18 : e.deltaY) * 0.0022);
      st.cam.zoom = Math.max(0.85, Math.min(12, st.cam.zoom * factor));
      drawUI();
    }, { passive: false });

    addEventListener('resize', () => { if (st.active) drawUI(); });
    document.addEventListener('keydown', (e) => {
      if (!st.active || e.target.tagName === 'INPUT') return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault(); e.stopPropagation();
        const idx = MILESTONES.findIndex((m) => m.year >= st.year);
        const curIdx = idx < 0 ? MILESTONES.length - 1 : idx;
        const nxt = Math.max(0, Math.min(MILESTONES.length - 1, curIdx + (e.key === 'ArrowRight' ? 1 : -1)));
        setYear(MILESTONES[nxt].year);
      }
    }, true);
  }

  function syncChrome() {
    if (!uiEl) return;
    const sub = uiEl.querySelector('#wmSub');
    if (sub) sub.textContent = st.countryMode ? ` › ${st.countryMode.zh}` : '';
    for (const b of uiEl.querySelectorAll('.wm-proj button')) b.classList.toggle('on', b.dataset.p === st.proj);
    for (const b of uiEl.querySelectorAll('.wm-tools button[data-t]')) b.classList.toggle('on', b.dataset.t === st.tool);
    for (const b of uiEl.querySelectorAll('.wm-miles button')) b.classList.toggle('on', +b.dataset.y === st.year);
    const split = st.compareMode === 'split' && !!st.compareFeatures;
    cvB.hidden = !split;
    uiEl.querySelector('.wm-stage').classList.toggle('split', split);
  }

  function drawUI() {
    if (!st.active || !cv) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const split = st.compareMode === 'split' && !!st.compareFeatures;
    const stage = uiEl.querySelector('.wm-stage').getBoundingClientRect();
    const cw = Math.max(200, Math.floor((split ? stage.width / 2 - 4 : stage.width)));
    const ch = Math.max(200, Math.floor(stage.height));
    const sizeCv = (el) => {
      if (el.width !== Math.round(cw * dpr) || el.height !== Math.round(ch * dpr)) {
        el.width = Math.round(cw * dpr); el.height = Math.round(ch * dpr);
        el.style.width = `${cw}px`; el.style.height = `${ch}px`;
      }
    };
    sizeCv(cv);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintCopperplate(ctx, cw, ch, {
      year: st.year, features: st.features, prevFeatures: st.prevFeatures, crossfade: st.crossfade,
      rivers: st.rivers, projName: st.proj, cam: st.cam, layers: st.layers,
      hovered: st.hovered, selected: st.selected, highlight: st.highlight,
      countryMode: st.countryMode,
      compareFeatures: st.compareMode === 'overlay' ? st.compareFeatures : null,
      compareYear: st.compareMode === 'overlay' ? st.compareYear : null,
      user: st.user, bookFilter: st.bookFilter, draft: st.draft, isWallTex: false,
    });
    if (split) {
      sizeCv(cvB);
      ctxB.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintCopperplate(ctxB, cw, ch, {
        year: st.compareYear, features: st.compareFeatures, rivers: st.rivers,
        projName: st.proj, cam: st.cam, layers: st.layers,
        countryMode: st.countryMode, user: st.user, bookFilter: st.bookFilter, isWallTex: false,
      });
    }
  }

  function showUI(initialQuery = null) {
    ensureUI();
    st.active = true;
    uiEl.hidden = false;
    syncChrome();
    drawUI();
    if (initialQuery) {
      const qEl = uiEl.querySelector('#wmQ');
      if (qEl) qEl.value = initialQuery;
      searchPlace(initialQuery);
    }
  }

  function hideUI() {
    st.active = false;
    if (uiEl) uiEl.hidden = true;
    if (tipEl) tipEl.hidden = true;
  }

  initData();
  const api = {
    bindWall(cb) { st.onWallTexture = cb; if (wallCanvas) cb(wallCanvas); },
    show: showUI,
    hide: hideUI,
    setYear,
    search: searchPlace,
    enterCountryByName: (q) => {
      const lq = String(q || '').toLowerCase();
      const f = st.features.find((x) => {
        const info = polityInfo(x.name, st.year);
        return [x.name, info.zh, info.orig, ...(info.kw || [])].some((s) => s.toLowerCase().includes(lq));
      });
      if (f) { enterCountryMode(f); return true; }
      return false;
    },
    setCompare,
    isOpen: () => st.active,
    state: () => ({ year: st.year, proj: st.proj, countryMode: st.countryMode, features: st.features.length, markers: st.user.markers.length }),
  };
  window.WorldMap = api;
  return api;
}
