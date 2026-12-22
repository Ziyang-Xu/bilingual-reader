#!/usr/bin/env python3
"""Find the sentences of the built books whose translation went wrong, and translate them again.

    python3 tools/translation/check.py              扫描全部书页，写报告（只读）
    python3 tools/translation/check.py fix          用本地模型重译有问题的句子，写修正提案（不改书库）
    python3 tools/translation/check.py apply        备份后把提案写进书页和译文缓存
    python3 tools/translation/check.py undo DIR     撤销一次 apply（DIR 是它打印的备份目录）

    --book ID    只看一本书（可重复）          --limit N   fix 时最多处理 N 句
    --level high|medium|low   fix 处理到哪一级（默认 high）

Report: cache/translation-report.md (and .json). Proposals: cache/translation-fixes.jsonl, one a
line; delete a line (or set "accept": false) to keep the old translation. Backups: cache/backup/.
"""
import argparse
import collections
import datetime
import glob
import json
import os
import re
import shutil
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
import build  # noqa: E402  (the translator, the glossary and the rules it already applies)

REPORT = os.path.join(build.CACHE_DIR, "translation-report")
FIXES = os.path.join(build.CACHE_DIR, "translation-fixes.jsonl")
BACKUPS = os.path.join(build.CACHE_DIR, "backup")

# ---------------------------------------------------------------- what can be wrong
KINDS = {                       # kind: (level, what it means, shown in the report)
    "empty":     ("high",   "没有译文"),
    "lost":      ("high",   "译文只剩一小截（大半句没了）"),
    "script":    ("high",   "混进了别的文字或乱码（泰米尔文、天城文、韩文、假名……）"),
    "untrans":   ("high",   "整句没翻译"),
    "leftover":  ("high",   "译文里夹着原文单词"),
    "repeat":    ("high",   "同一段话反复出现"),
    "note":      ("high",   "模型把自己的解释或备选译法写进了正文"),
    "runaway":   ("high",   "译文长得离谱（多半是编出来的内容）"),
    "year":      ("high",   "凭空添了年份（原文只有月日）"),
    "bleed":     ("high",   "把上一句的译文又抄了一遍，或两句不同的原文给了同一句译文"),
    "short":     ("medium", "译文短得可疑（可能漏译了后半句）"),
    "number":    ("medium", "数字对不上（丢了或凭空多出来）"),
    "punct":     ("low",    "标点残渣（开头多出标点、叠标点、标题带句号）"),
    "bracket":   ("low",    "括号或引号不成对"),
    "glossary":  ("low",    "术语表里的词没有按表翻"),
}
WEIGHT = {"high": 100, "medium": 10, "low": 1}
ORDER = ["high", "medium", "low"]

# scripts that have no business in a Chinese translation unless the original has them too
SCRIPTS = [
    ("el", "Greek", "Ͱ-Ͽ"), ("ru", "Russian", "Ѐ-ԯ"), ("he", "Hebrew", "֐-׿"),
    ("ar", "Arabic", "؀-ۿݐ-ݿ"), ("hi", "Hindi", "ऀ-ॿ"),
    ("bn", "Bengali", "ঀ-৿"), ("pa", "Punjabi", "਀-੿"), ("gu", "Gujarati", "઀-૿"),
    ("or", "Odia", "଀-୿"), ("ta", "Tamil", "஀-௿"), ("te", "Telugu", "ఀ-౿"),
    ("kn", "Kannada", "ಀ-೿"), ("ml", "Malayalam", "ഀ-ൿ"), ("si", "Sinhala", "඀-෿"),
    ("th", "Thai", "฀-๿"), ("lo", "Lao", "຀-໿"), ("my", "Burmese", "က-႟"),
    ("ka", "Georgian", "Ⴀ-ჿ"), ("am", "Amharic", "ሀ-፿"), ("km", "Khmer", "ក-៿"),
    ("ko", "Korean", "ᄀ-ᇿ㄰-㆏가-힯"), ("ja", "Japanese", "ぁ-ゟァ-ヺ"),
    ("vi", "Vietnamese", "Ạ-ỹƠơƯư"),
]
FOREIGN = re.compile("[%s\ufffd]" % "".join(r for _, _, r in SCRIPTS))
SYMBOLS = re.compile(r"(?<![\u0370-\u03ff])[αβγδλμπρσφωΔΣΩ](?![\u0370-\u03ff])")        # β-胡萝卜素: a symbol, not Greek text
CJK = re.compile(r"[㐀-䶿一-鿿豈-﫿]")
LATIN_WORD = r"[A-Za-zÀ-ÖØ-öø-ÿœŒ]+"
UNITS = set("kg g mg ml cl dl l km cm mm m ha cwt lb oz ppm kcal kj ph max min env ca etc".split())
PARTICLES = set("de del der den van von la le du des et al da di y".split())      # inside people's names
# words that stay as they are in good Chinese text: trade names, units and the like written small
KEEP = set("quinoa tofu ghee kefir sisal neem moringa leucaena sorghum dhal chapati http https www html "
           "agromisa agrodok".split())
NOTE = re.compile(r"根据(上下文|语境)|(可以?|也可|或可)译(为|作)|译文[:：]|以下是(翻译|译文)|翻译(如下|结果)|直译|意译|备选译|"
                  r"（注[:：]|\(注[:：]|以下翻译|由于原文|需要翻译的|请注意以下内容|请提供(更?完整|更多(上下文|信息)|需要|您要|原文|具体的?(文本|内容))|^请稍[等候][。.]?$|^请(详细说明|仔细观察)[。.]?$|抱歉(?=[，,](我|您))|我无法|无法(为您)?翻译|请您?(提供|将)[^。]{0,12}(文本|内容|给我)|作为(一[个名])?(AI|人工智能)|"
                  r"(?i:here is|here's|translation:|please note|i cannot|i can't|as an ai\b)")
WEBISH = re.compile(r"(?i)(?:https?://|www\.)[!-~]*|[A-Za-z0-9_.+-]+@[A-Za-z0-9_.-]+|\b[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?:org|com|net|nl|fr|uk|edu|int)\b[!-~]*")
NUM_WORDS = re.compile(r"(?i)\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|"
                       r"fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|"
                       r"eighty|ninety|hundred|thousand|million|billion|dozen|half|quarter|century|centuries|"
                       r"un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|quinze|vingt|trente|"
                       r"quarante|cinquante|soixante|cent|mille|millions?|milliards?|douzaine|moitié|siècles?)\b")
ZH_NUM = "零一二三四五六七八九十"
# a reading given in pinyin after a word ("木质素 (mùzhí sù)"): only the model does that. The marks
# French never uses tell it from a French word in brackets (one quoted from the original is spared)
PINYIN = re.compile(r"[（(]\s*[A-Za-zÀ-ɏǍ-ǜ' ]*[āǎēěīǐōǒūǔǖǘǚǜíìóòúù][A-Za-zÀ-ɏǍ-ǜ' ]*\s*[)）]")

# Precompiled regexes & combined word set for fast per-sentence scanning
LATIN_WORD_RE = re.compile(LATIN_WORD)
LETTER_RE = re.compile(r"[^\W\d_]")
UPPER_RE = re.compile(r"[A-Z]")
LATIN_END_RE = re.compile(r"(?:a|um|us|is|ii|ae|ensis|oides|i|or|ens|on|es)$")
STAYS_ADDR_RE = re.compile(r"https?:|www\.|@|\bISBN\b|\bP\.?O\.? Box\b|\bBP \d|\.(?:org|com|net|nl|fr)\b")
CODE_WORD_RE = re.compile(r"\W*\w*\d\w*\W*")
INIT_YEAR_COMMA_RE = re.compile(r"\b[A-Z]\.|\b(?:1[89]|20)\d\d\b|,")
BRACKET_TERM_RE = re.compile(r"[（(《“\"「][^（()）《》“”\"「」]*[）)》”\"」]")
LOWER3_RE = re.compile(r"(?<![A-Za-zÀ-ÿ-])[a-zà-öø-ÿœ]{3,}(?![A-Za-zÀ-ÿ-])")
BEFORE_WORD_RE = re.compile(r"([A-Za-zÀ-ÿ]+)(?:\.\s*|\s+)$")
THOU_SEP_RE = re.compile(r"(?<=\d)[ \u00a0\u202f,](?=\d{3}(?!\d))")
DEC_COMMA_RE = re.compile(r"(?<=\d),(?=\d)")
FRAC_RE = re.compile(r"\d+\s*[/⁄]\s*\d+|[¼½¾⅓⅔⅛]")
NUM_RE = re.compile(r"\d+(?:\.\d+)?")
DIGIT_RE = re.compile(r"\d")
SCALED_RE = re.compile(r"(?i)million|billion|milliard|thousand|\bmille\b|century|siècle|\b[12]\d\d0'?s\b|\bannées\b|%|[IVX]{2,}e\b")
REP_CJK_RE = re.compile(r"([一-鿿，、]{4,}?)\1{2,}")
ZH_CLAUSE_RE = re.compile(r"[，。；！？,;]")
EN_CLAUSE_RE = re.compile(r"[.,;:!?]")
NON_WORD_RE = re.compile(r"\W")
TRANSLAT_NOTE_RE = re.compile(r"(?i)translat|traduc|\bnote\b|\bremarque\b|context|contexte")
ZH_YEAR_RE = re.compile(r"(?<!\d)(?:19|20)\d\d(?=\s*年)")
EN_YEAR_RE = re.compile(r"(?:19|20)\d\d")
EN_DECADE_RE = re.compile(r"\d0'?s\b|'\d\d\b|\bannées\b")
OWN_BRACKET_RE = re.compile(r"[（(][^（()）\u4e00-\u9fff]*[）)]")
LEAD_PUNCT_RE = re.compile(r"[?？.。,，、;；:：!！)）]")
DOUBLE_PUNCT_RE = re.compile(r"。。|，，|、、|(?<![.。])\.\.(?![.。])|[，、；：]。")
HEAD_END_ZH_RE = re.compile(r"[.。:：,，;；]$")
HEAD_END_EN_RE = re.compile(r"[.:,;]\W*$")
TIDY_CJK_SP_RE = re.compile(r"(?<=[一-鿿])[ \t]+(?=[一-鿿，。、；：！？（）])")
TIDY_MULTI_SP_RE = re.compile(r"[ \t]{2,}")
TIDY_TRANSLAT_RE = re.compile(r"(?i)translat|traduc")
TIDY_LEAD_PUNCT_RE = re.compile(r"^[?？.。,，、;；:：!！\s]+")
TIDY_DUP_PERIOD_RE = re.compile(r"。{2,}")
TIDY_DUP_COMMA_RE = re.compile(r"，{2,}")
TIDY_DUP_DUN_RE = re.compile(r"、{2,}")
TIDY_DOT2_RE = re.compile(r"(?<![.。])\.\.(?![.。])")
TIDY_PRE_PERIOD_RE = re.compile(r"[，、；：](?=。)")
EN_FR = build.Translator.EN | build.Translator.FR


def cjk(z):
    return len(CJK.findall(z))


def words(t):
    return LATIN_WORD_RE.findall(t)


def skip_source(en):
    """Not a sentence to translate: page furniture, codes, OCR noise, Chinese already."""
    if not build.Translator.wanted(en):
        return True
    letters = len(LETTER_RE.findall(en))
    return letters < .4 * len(en.replace(" ", "")) or cjk(en) > .3 * letters


def prose(en, _words=None):
    """Running text (it has the small words of a sentence), not a list of names."""
    ws = words(en) if _words is None else _words
    return sum(x.lower() in EN_FR for x in ws) >= 2


def latin_names(en, _words=None, _is_prose=None):
    """Species and the like ("Gnetum gnemon", "C. borensis", "= Catla catla = Cyprinus carpio")."""
    if _is_prose if _is_prose is not None else prose(en, _words):
        return False
    if not UPPER_RE.search(en):
        return False
    ws = words(en) if _words is None else _words
    ew = build.english_words()
    return all(w not in ew and LATIN_END_RE.search(w) for w in ws if w.islower() and len(w) > 2 and w != "spp")


def stays_foreign(en, _words=None, _is_prose=None):
    """A line that is right to leave as it is: an address, a URL, a reference, names and titles."""
    if STAYS_ADDR_RE.search(en):
        return True
    ws = words(en) if _words is None else _words
    w = [x for x in ws if len(x) > 2]
    if not w or latin_names(en, ws, _is_prose) or CODE_WORD_RE.fullmatch(en):
        return True
    capital = sum(x[0].isupper() for x in w)
    return capital >= .75 * len(w) and (len(w) <= 6 or bool(INIT_YEAR_COMMA_RE.search(en)))


def latin_left(en, zh, _words=None, _is_prose=None):
    """Words of the original (or plain English words) left standing in the Chinese."""
    if not LOWER3_RE.search(zh):
        return []
    bare = WEBISH.sub(" ", zh)
    if any(c in bare for c in "（(《“\"「"):
        bare = BRACKET_TERM_RE.sub(" ", bare)          # a term given in brackets is fine
    if not LOWER3_RE.search(bare):
        return []
    out = []
    ws = words(en) if _words is None else _words
    src = {w.lower() for w in ws}
    is_p = prose(en, ws) if _is_prose is None else _is_prose
    ew = None
    for m in LOWER3_RE.finditer(bare):
        w = m.group(0)
        if w in UNITS or w in KEEP:
            continue
        before = BEFORE_WORD_RE.search(bare, 0, m.start())
        if before and (before.group(1)[0].isupper() or before.group(1) in PARTICLES):   # "Brassica oleracea", "Ad de veld"
            continue
        if is_p and w in src:
            out.append(w)
        elif len(w) >= 4:
            if ew is None:
                ew = build.english_words()
            if w in ew:
                out.append(w)
    return out


def numbers(t):
    """The numbers a text states, written one way: 1 000 / 1,000 -> 1000, 1,5 -> 1.5."""
    if not DIGIT_RE.search(t):
        return []
    t = THOU_SEP_RE.sub("", t)
    t = DEC_COMMA_RE.sub(".", t)
    t = FRAC_RE.sub(" ", t)                            # fractions: often written out
    return [x.rstrip(".").lstrip("0") or "0" for x in NUM_RE.findall(t)]


def number_trouble(en, zh, _zh_nums=None):
    if not DIGIT_RE.search(en) and not DIGIT_RE.search(zh):
        return []
    a = collections.Counter(numbers(en))
    b = collections.Counter(numbers(zh) if _zh_nums is None else _zh_nums)
    if not a and not b:
        return []
    if SCALED_RE.search(en):
        return []
    flat = DEC_COMMA_RE.sub(".", en).strip()

    def spare(n):                       # a figure a good translation may leave out
        e = re.escape(n)
        return bool(re.search(r"(^|\s)%s\W*$" % e, flat) or re.match(r"%s\b(?!\s*(kg|g|cm|m|km|l|ml|%%))" % e, flat)  # a page number swept in
                    or re.search(r"(?<![\d.])%s(?![\d.])[^()\d]{0,16}\(\s*(about\s+)?\d" % e, flat))        # "15 in (40 cm)"

    lost = [n for n in a if n not in b and (len(n) > 1) and not (n.isdigit() and int(n) <= 12) and not spare(n)]
    made = []
    if a and not NUM_WORDS.search(en):
        joined_a = "".join(a)
        made = [n for n in b if n not in a and len(n) > 1 and n not in joined_a]
    return ["丢了 " + n for n in lost] + ["多了 " + n for n in made]


def repeated(en, zh):
    if REP_CJK_RE.search(zh):
        return True
    clauses = [c for c in ZH_CLAUSE_RE.split(zh) if cjk(c) >= 6]
    if len(clauses) < 2:
        return False
    top = collections.Counter(clauses).most_common(1)
    if not top or top[0][1] < 2:
        return False
    src = [c.strip().lower() for c in EN_CLAUSE_RE.split(en) if len(c.split()) >= 3]
    return len(src) == len(set(src))                          # the original does not repeat itself


def unbalanced(en, zh):
    """A bracket or quote left open, where the original has none left open (a sentence cut across
    two pages or columns often does)."""
    if any(en.count(a) != en.count(b) for a, b in (("(", ")"), ("“", "”"), ("«", "»"))) or en.count('"') % 2:
        return False
    return zh.count("（") + zh.count("(") != zh.count("）") + zh.count(")") \
        or any(zh.count(a) != zh.count(b) for a, b in (("《", "》"), ("“", "”")))


def scrap(en, _words=None):
    """Not words to translate: the tail of a word broken across lines ("truire.", "Gar-"), or a
    bare web address. Right as it stands."""
    t = en.strip()
    if WEBISH.search(t) and len(LETTER_RE.findall(WEBISH.sub("", t))) < 4:
        return True
    w = words(t) if _words is None else _words
    if w and len(w) <= 6 and all(len(x) <= 2 and x.lower() not in EN_FR for x in w):
        return True                                    # (codes out of a table: "SU OP", "N T,N, Xn")
    if t.endswith("-") and len(w) <= 2:
        return True
    tokens = t.split()
    if len(tokens) >= 6 and sum(len(NON_WORD_RE.sub("", x)) <= 2 for x in tokens) > .6 * len(tokens):
        return True                                    # (a table's cells run together: "P Oi Ab U 3 3 1 ...")
    if len(w) != 1:
        return False
    lw0 = w[0].lower()
    if lw0 in EN_FR:
        return True
    return (t.endswith("-") or w[0][0].islower()) and lw0 not in build.english_words()


def sentence(en):
    """A sentence, whatever addresses it carries: never to be left as printed."""
    w = [x.lower() for x in words(WEBISH.sub(" ", en))]
    return len(w) > 6 and sum(x in EN_FR for x in w) >= .22 * len(w)


def problems(en, zh, glossary=True):
    """[(kind, detail)] for one sentence and its translation."""
    zh = (zh or "").strip()
    if skip_source(en):
        return []
    en_w = words(en)
    if (not zh or zh == en.strip()) and scrap(en, en_w):
        return []
    is_p = prose(en, en_w)
    if not zh:
        return [] if stays_foreign(en, en_w, is_p) else [("empty", "")]
    out = []
    if FOREIGN.search(zh):
        odd = [c for c in FOREIGN.findall(SYMBOLS.sub("", zh)) if c not in en]
        if odd:
            out.append(("script", "".join(odd[:12])))
    zh_cjk = cjk(zh)
    if not zh_cjk:
        real = [w for w in en_w if len(w) > 2]
        small = [w for w in real if w.islower()]
        joined = NON_WORD_RE.sub("", en.lower())
        new = [w for w in words(zh) if len(w) > 2 and w.lower() not in joined]
        if new or (small and not stays_foreign(en, en_w, is_p) and (len(real) > 1 or len(real[0]) > 3)):
            out.append(("untrans", "不是原文也不是中文" if new else ""))
        return out
    left = latin_left(en, zh, en_w, is_p)
    if left:
        out.append(("leftover", " ".join(left[:6])))
    if zh_cjk >= 12 and repeated(en, zh):
        out.append(("repeat", ""))
    m = NOTE.search(zh)
    if m and not TRANSLAT_NOTE_RE.search(en):
        out.append(("note", m.group(0)))
    elif "(" in zh or "（" in zh:
        m = PINYIN.search(zh)
        if m and m.group(0)[1:-1].strip() not in en:
            out.append(("note", m.group(0)))
    if "年" in zh:
        zh_years = set(ZH_YEAR_RE.findall(zh))
        if zh_years:
            years = {y for y in zh_years - set(EN_YEAR_RE.findall(en))
                     if not re.search(r"(?<!\d)%s(?!\d)" % y[2:], en)}             # ("20/7/97", "June 05")
            if years and not NUM_WORDS.search(en) and not EN_DECADE_RE.search(en):
                out.append(("year", " ".join(sorted(years)[:4])))
    n = len(en_w)
    own = WEBISH.sub("", zh)
    if "(" in own or "（" in own:
        own = OWN_BRACKET_RE.sub("", own)                                          # without addresses and bracketed names
    if len(own) > max(48, 3.4 * n + 24) and len(own) > 1.3 * len(en):
        out.append(("runaway", "%d 字 / %d 词" % (len(own), n)))
    zh_nums = numbers(zh)
    if n >= 10 and is_p and not stays_foreign(en, en_w, is_p):
        carried = zh_cjk + len(words(zh)) + len(zh_nums)
        if carried < .36 * n:
            out.append(("lost", "%d 字 / %d 词" % (zh_cjk, n)))
        elif carried < .62 * n - 1.5:
            out.append(("short", "%d 字 / %d 词" % (zh_cjk, n)))
    nums = number_trouble(en, zh, zh_nums)
    if nums:
        out.append(("number", "，".join(nums[:4])))
    if (LEAD_PUNCT_RE.match(zh) and not NON_WORD_RE.match(en)) or DOUBLE_PUNCT_RE.search(zh):
        out.append(("punct", ""))
    elif HEAD_END_ZH_RE.search(zh) and build.heading_like(en) and not HEAD_END_EN_RE.search(en):
        out.append(("punct", "标题带句末标点"))
    if unbalanced(en, zh):
        out.append(("bracket", ""))
    if glossary:
        missing = ["%s→%s" % (e, z) for e, z in build.GLOSS.matches(en) if z not in zh]
        if missing:
            out.append(("glossary", "，".join(missing[:3])))
    return out


def score(found):
    return sum(WEIGHT[KINDS[k][0]] for k, _ in found)


def level(found):
    return min((KINDS[k][0] for k, _ in found), key=ORDER.index) if found else None


# "请注意：以下为翻译结果……请见以下翻译：" put before a translation that is then fine
DISCLAIMER = re.compile(r"^(?:(?:请注意[:：，,]\s*)?(?:以下[^。：:\n]{0,30}翻译[^。：:\n]{0,30}|请见以下翻译)[。：:]\s*)+")


def tidy(en, zh):
    """What needs no model: stray punctuation, a pinyin reading the model added."""
    z = zh.strip()
    if scrap(en) and WEBISH.search(en):
        return en.strip()                              # a bare address: as printed
    bare = PINYIN.sub(lambda m: m.group(0) if m.group(0)[1:-1].strip() in en else "", z).strip()
    if bare != z:                                      # (the gaps it leaves closed up)
        z = TIDY_CJK_SP_RE.sub("", TIDY_MULTI_SP_RE.sub(" ", bare))
    if not TIDY_TRANSLAT_RE.search(en):
        z = DISCLAIMER.sub("", z) or z
    if not NON_WORD_RE.match(en):
        z = TIDY_LEAD_PUNCT_RE.sub("", z)
    z = TIDY_DUP_PERIOD_RE.sub("。", TIDY_DUP_COMMA_RE.sub("，", TIDY_DUP_DUN_RE.sub("、", z)))
    z = TIDY_DOT2_RE.sub("。", z)
    z = TIDY_PRE_PERIOD_RE.sub("", z)
    if build.heading_like(en) and not HEAD_END_EN_RE.search(en):
        z = build.clean_heading_zh(z)
    return z or zh


def echoes(a, b):
    """Does the original itself say most of a again in b (a heading, then a sentence using it)?"""
    x = [w.lower() for w in words(a) if len(w) > 3]
    y = {w.lower() for w in words(b)}
    return bool(x) and sum(w in y for w in x) >= .6 * len(x)


# ---------------------------------------------------------------- the books
def page_files(books=None):
    files = sorted(glob.glob(os.path.join(build.WEB, "data", "*", "p[0-9][0-9][0-9].json")))
    # (whole novels are translated and reviewed by tools/novel, not by the local model)
    novels = {b["id"] for b in build.read_json(build.BOOKS, []) if b.get("novel")}
    files = [f for f in files if os.path.basename(os.path.dirname(f)) not in novels]
    return [f for f in files if not books or os.path.basename(os.path.dirname(f)) in books]


def _scan_one_page(f):
    book, page = os.path.basename(os.path.dirname(f)), int(os.path.basename(f)[1:4])
    d = build.read_json(f, {})
    if d.get("external"):                                   # (brought in by tools/align)
        return None
    hits, total = [], 0
    prev, seen = None, {}
    for para in d.get("paras", ()):
        for s in para:
            en, zh = s.get("en", ""), (s.get("zh") or "").strip()
            total += 1
            found = problems(en, zh)
            # across sentences: the line before copied in, or one translation given to two
            zc = cjk(zh)
            if zc >= 8 and not skip_source(en):
                other = seen.get(zh)
                twin = other and other.lower()[:24] != en.lower()[:24] and abs(len(other) - len(en)) > .3 * len(en) \
                    and not echoes(other, en)
                copied = prev and prev[0] != en and prev[2] >= 8 and zh.startswith(prev[1]) \
                    and len(zh) > len(prev[1]) + 4 and len(en) < 2.5 * len(prev[0]) and not echoes(prev[0], en)
                if twin or copied:
                    found.append(("bleed", ""))
                seen[zh] = en
            prev = (en, zh, zc)
            if found:
                hits.append((en, zh, found))
    return book, page, total, hits


def scan(books=None):
    """Every wrong sentence: {en: {"zh", "found", "at": [[book, page], ...]}}, and the totals."""
    files = page_files(books)
    build.GLOSS.load()
    build.english_words()
    if len(files) >= 64:
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=4) as ex:
            results = list(ex.map(_scan_one_page, files))
    else:
        results = [_scan_one_page(f) for f in files]
    bad, total, pages = {}, 0, 0
    for res in results:
        if res is None:
            continue
        book, page, ptot, hits = res
        pages += 1
        total += ptot
        for en, zh, found in hits:
            r = bad.setdefault(en, {"zh": zh, "found": found, "at": []})
            r["at"].append([book, page])
    return bad, {"sentences": total, "pages": pages}


def write_report(bad, totals):
    titles = {b["id"]: b.get("title", b["id"]) for b in build.read_json(build.BOOKS, [])}
    by_kind = collections.defaultdict(list)
    by_book = collections.Counter()
    for en, r in bad.items():
        for k, d in r["found"]:
            by_kind[k].append((en, r, d))
        if level(r["found"]) != "low":
            for b, _ in r["at"]:
                by_book[b] += 1
    lv = collections.Counter(level(r["found"]) for r in bad.values())
    lines = ["# 译文检查报告", "",
             "%s · %d 页 · %d 句。有问题的不同句子：确定有错 %d，可疑 %d，仅小瑕疵 %d。"
             % (datetime.datetime.now().strftime("%Y-%m-%d %H:%M"), totals["pages"], totals["sentences"],
                lv["high"], lv["medium"], lv["low"]), "",
             "| 级别 | 问题 | 句数 |", "|---|---|---|"]
    for k, (l, what) in KINDS.items():
        if by_kind[k]:
            lines.append("| %s | %s（%s） | %d |" % ({"high": "错", "medium": "疑", "low": "小"}[l], what, k, len(by_kind[k])))
    lines += ["", "## 问题最多的书（不含小瑕疵）", ""]
    lines += ["- %s：%d 处" % (titles.get(b, b), n) for b, n in by_book.most_common(10)]
    for k, (l, what) in KINDS.items():
        items = by_kind[k]
        if not items:
            continue
        lines += ["", "## %s（%s，%d 句）" % (what, k, len(items)), ""]
        for en, r, d in items[:25]:
            b, p = r["at"][0]
            lines.append("- %s 第 %d 页%s%s" % (titles.get(b, b), p,
                                              "（共 %d 处）" % len(r["at"]) if len(r["at"]) > 1 else "",
                                              " · " + d if d else ""))
            lines.append("  - 原文：%s" % en[:300])
            lines.append("  - 译文：%s" % (r["zh"][:300] or "（空）"))
        if len(items) > 25:
            lines.append("- ……其余 %d 句见 %s.json" % (len(items) - 25, os.path.basename(REPORT)))
    os.makedirs(build.CACHE_DIR, exist_ok=True)
    with open(REPORT + ".md", "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    build.write_json_atomic(REPORT + ".json", {"totals": totals, "sentences": [
        {"en": en, "zh": r["zh"], "found": r["found"], "level": level(r["found"]), "at": r["at"]}
        for en, r in bad.items()]})
    return lines


# ---------------------------------------------------------------- translating again
def ask(tr, text, temperature=0):
    """One line from the model, no longer than its original could need (a model caught in a loop
    writes on to its limit)."""
    for wait in (5, 20, 60, 180, None):
        try:
            out = tr._complete(text, max_tokens=min(512, 32 + len(text)), temperature=temperature)
            return build.clean_local(text, re.sub(r"\s*\n\s*", "", out))
        except Exception as e:
            if wait is None:
                raise
            print("  模型没有回应（%s），%d 秒后再试" % (str(e)[:80], wait), flush=True)
            time.sleep(wait)
def candidates(tr, en, zh):
    """Other translations of one sentence, cheapest first: the tidied old one, the sentence alone,
    a few samples at a low temperature, the sentence in clauses, foreign words put into Chinese."""
    num = build.LIST_NUM.match(en)
    num, plain = (num.group(1), num.group(2)) if num else (None, en)
    q = None if num else build.QTY_PREFIX.match(plain)
    if q:
        plain = plain[q.end():]
    if build.is_caps(plain):
        plain = plain[:1] + plain[1:].lower()

    def whole(z):                              # the number or quantity back in front, as build.py does
        z = z.strip()
        if num:
            z = "%s. %s" % (num, re.sub(r"^\s*\d{1,2}\s*[.、:：)]?\s*", "", z))
        if q:
            z = build.qty_zh(q) + re.sub(r"^[\s*•·]+", "", z)
        return tidy(en, z)

    if scrap(en):
        yield en.strip()
        return
    if zh:
        yield tidy(en, zh)
    yield whole(ask(tr, plain))
    yield whole(ask(tr, plain, .4))
    parts = [x for x in re.split(r"(?<=[:;.])\s+|\s+[—–]\s+", plain) if x.strip()]
    if len(parts) > 1:
        yield whole("".join(ask(tr, x) for x in parts))
    # an address inside a sentence sets the model inventing what is on the page there: the address
    # taken out while it translates, and put back
    webs = [m.group(0).rstrip(".,;:)") for m in WEBISH.finditer(plain)]
    if webs:
        masked = plain
        for i, u in enumerate(webs):
            masked = masked.replace(u, "[%d]" % (i + 1), 1)
        z = ask(tr, masked)
        marks = ["[%d]" % (i + 1) for i in range(len(webs))]
        if all(re.search(r"[\[［]\s*%d\s*[\]］]" % (i + 1), z) for i in range(len(webs))):
            for i, u in enumerate(webs):
                z = re.sub(r"[\[［]\s*%d\s*[\]］]" % (i + 1), lambda _: " %s " % u, z, count=1)
            yield whole(z)
    # names, addresses, titles the model could only make things up about: as they are printed
    if stays_foreign(en) and not sentence(en) and {k for k, _ in problems(en, zh)} & {"note", "repeat", "runaway"}:
        yield en.strip()


def patch_foreign(tr, en, z):
    """The model writes the same foreign word whatever the temperature ("春 வெங்க"): translate the
    whole phrase of the original around it again is no help, so translate that word from its own
    language and put the Chinese in its place."""
    for code, name, rng in SCRIPTS:
        tr.LANGS.setdefault(code, name)
        for run in sorted(set(re.findall(r"[%s]+(?:[\s-]+[%s]+)*" % (rng, rng), z)), key=len, reverse=True):
            if len(run) < 2 or all(c in en for c in run.replace(" ", "")):
                continue
            new = re.sub(r"\s*\n\s*", "", tr._complete(run, max_tokens=64, sl=code)).strip().rstrip("。.")
            if new and len(new) <= 8 + 2 * len(run) and not FOREIGN.search(new) and not re.search("翻译|文本", new):
                z = re.sub(r"\s*" + re.escape(run) + r"\s*", new, z)
    return z


def better(tr, en, zh):
    """The best translation found and what is still wrong with it."""
    # the rules on terms are advice: they never make one answer count as worse than another
    judge = lambda z: score(problems(en, z, glossary=False))
    best, mark = zh, judge(zh) + (0 if zh else WEIGHT["high"])
    original = mark
    for z in candidates(tr, en, zh):
        if not z:
            continue
        s = judge(z)
        if s < mark:
            best, mark = z, s
        if mark == 0:
            break
    if mark and FOREIGN.search(best):
        z = patch_foreign(tr, en, best)
        if judge(z) < mark:
            best, mark = z, judge(z)
    return best, problems(en, best, glossary=False), mark < original


def fix(books, levels, limit):
    bad, _ = scan(books)
    todo = [(en, r) for en, r in bad.items() if level(r["found"]) in levels]
    todo.sort(key=lambda x: (-score(x[1]["found"]), x[1]["at"][0]))
    done = set()
    if os.path.exists(FIXES):
        with open(FIXES, encoding="utf-8") as f:
            done = {json.loads(line)["en"] for line in f if line.strip()}
    todo = [x for x in todo if x[0] not in done][:limit or None]
    # only a stray mark or a pinyin reading to remove: no model needed
    def by_hand(en, r):
        kinds = {k for k, _ in r["found"]}
        if kinds <= {"punct", "bracket", "glossary"}:
            return True
        after = tidy(en, r["zh"])
        return after != r["zh"] and level(problems(en, after, glossary=False)) in (None, "low")
    plain = [(en, r) for en, r in todo if by_hand(en, r)]
    hard = [x for x in todo if x not in plain]
    print("%d 句要处理（其中 %d 句清掉标点或拼音即可，不用模型）" % (len(todo), len(plain)), flush=True)
    out = open(FIXES, "a", encoding="utf-8")

    def propose(en, r, new, after):
        # (better but still plainly wrong: written down, not taken unless someone says so)
        out.write(json.dumps({"en": en, "old": r["zh"], "new": new, "was": [k for k, _ in r["found"]],
                              "still": [k for k, _ in after], "accept": level(after) != "high", "at": r["at"]},
                             ensure_ascii=False) + "\n")
        out.flush()

    n = 0
    for en, r in plain:
        new = tidy(en, r["zh"])
        if new != r["zh"]:
            propose(en, r, new, problems(en, new, glossary=False))
            n += 1
    if hard:
        build.ensure_mlx_server()
        tr = build.Translator(engine="mlx", pace=0)
        from concurrent.futures import ThreadPoolExecutor, as_completed
        t0 = time.time()
        # (three at once: the model's server batches them; the menu-bar app's service lets through
        # only as many as leave the Mac usable, none while pages are being turned)
        with ThreadPoolExecutor(3) as ex:
            jobs = {ex.submit(better, tr, en, r["zh"]): (en, r) for en, r in hard}
            for i, job in enumerate(as_completed(jobs), 1):
                en, r = jobs[job]
                new, after, ok = job.result()
                if ok and new != r["zh"]:
                    propose(en, r, new, after)
                    n += 1
                if i % 10 == 0 or i == len(hard):
                    print("  %d/%d，已有 %d 条提案，用时 %d 分" % (i, len(hard), n, (time.time() - t0) / 60), flush=True)
    out.close()
    print("提案 %d 条 → %s（看过后执行 apply）" % (n, os.path.relpath(FIXES, ROOT)))


# ---------------------------------------------------------------- writing them in
def apply_fixes(books):
    if not os.path.exists(FIXES):
        sys.exit("没有提案：先运行 fix")
    with open(FIXES, encoding="utf-8") as f:
        fixes = {r["en"]: r for r in (json.loads(line) for line in f if line.strip()) if r.get("accept", True)}
    if not fixes:
        sys.exit("提案里没有接受的条目")
    build.take_lock()                      # not while the translator is writing the same files
    try:
        back = os.path.join(BACKUPS, "translation-" + datetime.datetime.now().strftime("%Y%m%d-%H%M%S"))
        os.makedirs(back)
        tr = build.Translator(engine="mlx", pace=0)
        old_cache = [{"k": tr.key(en), "v": tr.cache.get(tr.key(en)), "e": tr.origin.get(tr.key(en), "mlx")}
                     for en in fixes if tr.cache.get(tr.key(en)) is not None]
        with open(os.path.join(back, "cache-old.jsonl"), "w", encoding="utf-8") as f:
            f.writelines(json.dumps(dict(r, fixed=build.REPAIR_VERSION), ensure_ascii=False) + "\n" for r in old_cache)
        pages = sentences = 0
        used = set()
        for path in page_files(books):
            d = build.read_json(path, {})
            if d.get("external"):
                continue
            changed = 0
            for para in d.get("paras", []):
                for s in para:
                    r = fixes.get(s.get("en"))
                    if r and (s.get("zh") or "").strip() == r["old"]:
                        s["zh"] = r["new"]
                        changed += 1
                        used.add(r["en"])
            if changed:
                dst = os.path.join(back, "data", os.path.basename(os.path.dirname(path)))
                os.makedirs(dst, exist_ok=True)
                shutil.copy2(path, dst)
                build.write_json_atomic(path, d)
                pages += 1
                sentences += changed
        tr.repaired.update(used)
        tr._store([(en, fixes[en]["new"]) for en in used])
        # the proposals just used move into the backup: a later run starts clean
        with open(FIXES, encoding="utf-8") as f:
            rows = [line for line in f if line.strip()]
        with open(os.path.join(back, "applied.jsonl"), "w", encoding="utf-8") as f:
            f.writelines(r for r in rows if json.loads(r)["en"] in used)
        with open(FIXES, "w", encoding="utf-8") as f:
            f.writelines(r for r in rows if json.loads(r)["en"] not in used)
        print("改了 %d 页里的 %d 处。备份：%s（撤销：check.py undo %s）"
              % (pages, sentences, os.path.relpath(back, ROOT), os.path.relpath(back, ROOT)))
    finally:
        if os.path.exists(build.LOCK):
            os.remove(build.LOCK)


def undo(back):
    back = os.path.abspath(back)
    if not os.path.isdir(os.path.join(back, "data")):
        sys.exit("不是一个备份目录：" + back)
    build.take_lock()
    try:
        n = 0
        for path in glob.glob(os.path.join(back, "data", "*", "p*.json")):
            shutil.copy2(path, os.path.join(build.WEB, "data", os.path.basename(os.path.dirname(path)),
                                            os.path.basename(path)))
            n += 1
        old = os.path.join(back, "cache-old.jsonl")
        if os.path.exists(old):
            with open(old, encoding="utf-8") as f, open(build.CACHE, "a", encoding="utf-8") as out:
                out.write(f.read())
        print("已恢复 %d 页" % n)
    finally:
        if os.path.exists(build.LOCK):
            os.remove(build.LOCK)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", nargs="?", default="scan", choices=["scan", "fix", "apply", "undo"])
    ap.add_argument("path", nargs="?", help="undo: the backup directory")
    ap.add_argument("--book", action="append", help="only this book id (repeatable)")
    ap.add_argument("--level", default="high", choices=ORDER)
    ap.add_argument("--limit", type=int)
    args = ap.parse_args()
    if args.what == "scan":
        bad, totals = scan(args.book)
        lines = write_report(bad, totals)
        print("\n".join(lines[2:lines.index("## 问题最多的书（不含小瑕疵）")]))
        print("报告：%s.md" % os.path.relpath(REPORT, ROOT))
    elif args.what == "fix":
        fix(args.book, ORDER[:ORDER.index(args.level) + 1], args.limit)
    elif args.what == "apply":
        apply_fixes(args.book)
    else:
        undo(args.path or sys.exit("用法：check.py undo cache/backup/translation-…"))


if __name__ == "__main__":
    main()
