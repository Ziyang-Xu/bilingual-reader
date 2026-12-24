"""The places a book speaks of (地名), for the globe: which, and on which page in which sentence.

    Places(places.tsv, cache_dir, load_pages).of(book_id) -> {"places": [{"id", "name", "zh", "kind", "lat", "lon", "n",
                                                                "at": [[page, sid, as written], ...]}, ...]}, or None: no such book

load_pages(book_id) -> None (no such book) or (stamp, read): stamp changes when the text does, read() gives (page, paragraphs of
{"id", "en": the sentence as printed, "zh": its translation or ""}) in the book's order.

The names are looked up in a table made from Wikidata (build_gazetteer.py). The hard part is that Essen is also a meal, Nancy also a
woman and Reading also what one does. What tells them apart is data, not a list kept by hand: the translation of the sentence names
the place; the book also writes the word without a capital, or (German) with an article before it, or with "Herr" before it; the
dictionary and the registers of people's names know it too (the table's last column). A name under such suspicion is taken only on
evidence. The answer is kept in cache_dir until the book or the table changes.
"""
import itertools
import json
import math
import os
import re
import tempfile
import threading
import unicodedata
from collections import Counter

from flights import Flights

VERSION = 4                  # of the rules here: raise it and every book is read again
IDLE = 120                   # s without a book to read: the table is let go
SKIP = 20000                 # characters of front matter passed over before the language is judged

WORD = re.compile(r"[^\W\d_]+(?:[-'’][^\W\d_]+)*")
ELIDED = re.compile(r"^(?:l|d|j|n|s|c|m|qu|jusqu|lorsqu|puisqu|dell|nell|all|dall|sull)['’]", re.I)
HAN = re.compile(r"[㐀-鿿]")
BROKEN = re.compile(r"(?<=[^\W\d_])[-¬]\s+(?!(?:und|oder|and|or|et|ou|u\.)\b)(?=[a-zà-öø-ÿ])")      # a word broken at a line's end
INVISIBLE = re.compile("[\u00ad\u200b\u2060\ufeff]")
ABBREVIATED = {"st", "ste", "mt", "sankt"}

STOP = {"de": "der die und nicht das ist mit ein den von zu sich auf".split(), "fr": "les des est une dans que pas pour qui sur avec".split(),
        "en": "the and of to that was with is his for".split(), "xx": "och att det som il che di non per och się nie jest el que los".split()}
# words before a name that say it is a place
PREP = {"de": {"in", "nach", "aus", "bei", "von", "über", "gen", "bis"}, "fr": {"à", "en", "de", "d", "vers", "pour", "près"},
        "en": {"in", "at", "to", "from", "near", "of"}, "xx": set()}
ARTICLE = set("der die das dem den des ein eine einen einem einer eines kein keine keinen mein meine dein deine sein seine seinem seinen "
              "ihr ihre ihrem ihren unser unsere dieser diese dieses diesem diesen jede jeder jedes welche im am zum zur beim vom ins ans aufs".split())
# those of them that say it of a person's name too ("les vers de Racine", "von Bismarck"): no evidence for a name under suspicion
OF = {"of", "de", "d", "von", "über"}
STREET = {"rue", "avenue", "boulevard", "quai", "passage", "hôtel", "hotel", "café", "église", "cathédrale", "abbaye", "chapelle", "porte", "bois", "camp", "bastille", "faubourg"}
STREET_AFTER = {"rock", "street", "road", "avenue", "square", "hotel", "straße", "strasse", "gasse", "platz"}
SAINT = re.compile(r"^(?:saint|sainte|st|sankt|san|santa)[ -]")
EN_WORDS = set("and or the a an is was are were in on at to of for with from by as it he she they we i you but so if when where which who that this "
               "had has have been be will would can could may might must shall should not no nor also then than there here very more most all one".split())
# before a name that make it a person's: always, and only when the place is little known (there is a King of Italy)
HONORIFIC = set("herr herrn frau fräulein dr doktor professor konsul konsulin mr mrs miss sir lady m mme mlle madame monsieur mademoiselle "
                "tante onkel aunt uncle tonton".split())
FAMILY = {"famille", "familie", "family", "maison", "house"}                   # ("la famille de Bouillon": not of little places)
NOBLE = set("graf gräfin baron baronin fürst fürstin prinz prinzessin lord duc duchesse prince princesse comte comtesse marquis marquise "
            "count countess duke duchess sire sieur seigneur maître frère soeur sœur roi reine king queen".split())
BETWEEN = {"de", "d", "von", "van", "zu"}                                  # "M. de Guermantes"
THING = "(?:大衣|外套|香水|奶酪|干酪|芝士|干红|葡萄酒|啤酒|香肠|地毯|花边|瓷器|犬|狗|猫|马(?!赛|德|拉)|蓝)"
NEW_WORLD = {"america", "amerika", "amérique"}
FEATURES = {"river", "lake", "sea", "mountain", "range", "desert", "island", "strait", "region", "country", "continent"}      # these take an article
ZH_TAIL = re.compile(r"(?<=..)(?:市|州|省|县|郡|城|镇)$")       # (not of rivers or islands: "圣诞" is Christmas, not the island)

ZH_KIND = re.compile(r"(?<=...)(?:沙漠|山脉|王国|王朝|大区|地区)$")


class Table:
    """The table in memory: the lines as they are (parsed when a name is met), and the names that lead to them."""

    def __init__(self, path):
        with open(path, encoding="utf-8") as f:
            self.lines = f.read().split("\n")[1:]
        self.latin, self.han, self.longest, self.hanlen = {}, {}, {}, {}
        for i, line in enumerate(self.lines):
            c = line.split("\t")
            if len(c) < 10:
                continue
            for name in dict.fromkeys([c[5], c[6], c[7], c[8], *c[9].split("|")]):
                if not name:
                    continue
                if HAN.match(name):
                    self.han.setdefault(name, []).append(i)
                    self.hanlen.setdefault(name[:2], set()).add(len(name))
                    continue
                ws = [name.lower()] if name.isalpha() else [w.lower() for w in words(name)]
                if ws:
                    key = " ".join(ws)
                    had = self.latin.get(key)
                    self.latin[key] = i if had is None else (had if isinstance(had, list) else [had]) + [i]
                    if len(ws) > 1:
                        self.longest[ws[0]] = max(len(ws), self.longest.get(ws[0], 1))
        self.parsed = {}

    def get(self, key):
        v = self.latin.get(key)
        return () if v is None else v if isinstance(v, list) else (v,)

    def entry(self, i):
        e = self.parsed.get(i)
        if e is None:
            c = self.lines[i].split("\t")
            flags = {}
            for x in c[10].split("|") if len(c) > 10 and c[10] else ():
                t, _, n = x.partition(":")
                flags.setdefault(" ".join(w.lower() for w in words(n)), set()).add(t)
            names = [c[5], *c[9].split("|")]
            zh = [n for n in names if n and HAN.match(n)]
            if int(c[4]) >= 80:                          # (not of little towns: 核桃市 is Walnut, 核桃 a walnut)
                zh += [t for t in (ZH_TAIL.sub("", n) for n in zh) if t not in zh]
                zh += [t for t in (ZH_KIND.sub("", n) for n in zh) if t not in zh]
            e = self.parsed[i] = {"id": c[0], "kind": c[1], "lat": float(c[2]), "lon": float(c[3]), "sl": int(c[4]), "zh": c[5], "zhs": zh,
                                  "de": c[6], "fr": c[7], "en": c[8], "flags": flags,
                                  "primary": {l: " ".join(w.lower() for w in words(c[k])) for l, k in (("de", 6), ("fr", 7), ("en", 8))}}
        return e


def words(s):
    """The words of a text or a name, the French and Italian elided article left off (l'Italie -> Italie)."""
    out = []
    for w in WORD.findall(s):
        w = ELIDED.sub("", w)
        if w.endswith(("'s", "’s")):
            w = w[:-2]
        if w:
            out.append(w)
    return out


def tidy(s):
    s = s.replace("\u2010", "-").replace("\u2011", "-")
    if not s.isascii():
        s = INVISIBLE.sub("", s)
    return BROKEN.sub("", s) if "-" in s or "¬" in s else s


def language(sample):
    """de, fr, en, zh or xx (another): of a few thousand characters."""
    if len(HAN.findall(sample)) > .3 * max(1, len(sample)):
        return "zh"
    n = Counter(w.lower() for w in WORD.findall(sample))
    best = max(STOP, key=lambda l: sum(n[w] for w in STOP[l]) / len(STOP[l]))
    return best


def tokens(text):
    """[(word as written, start, end)], elisions and possessive 's taken off."""
    out = []
    for m in WORD.finditer(text):
        w, a = m[0], m.start()
        if "'" not in w and "’" not in w:
            out.append((w, a, m.end()))
            continue
        cut = ELIDED.match(w)
        if cut:
            out.append((w[:cut.end() - 1], a, a + cut.end() - 1))
            w, a = w[cut.end():], a + cut.end()
        if w.endswith(("'s", "’s")):
            w = w[:-2]
        if w:
            out.append((w, a, a + len(w)))
    return out


def plain(s):
    """Without accents."""
    return s if s.isascii() else "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c))


def stems(w, lang):
    """What a word not in the table may be a form of: [(stem, how)], "gen" a genitive, "adj" German's -er of a town (die Wiener Oper)."""
    out = []
    low = w.lower()
    if lang in ("de", "en") and len(low) > 3 and low.endswith("s"):
        out.append((low[:-1], "gen"))
        if lang == "de" and low.endswith("es") and len(low) > 4:
            out.append((low[:-2], "gen"))
    if lang == "de" and len(low) > 4 and low.endswith("er"):
        out += [(low[:-2], "adj"), (low[:-2] + "en", "adj"), (low[:-3] + "en", "adj")]
    return out


def find_latin(T, text, lang):
    """The names standing in a sentence, the longest first: [{key, as written, how, before: the two words before, ...}]."""
    tk = tokens(text)
    out, i = [], 0
    while i < len(tk):
        w, a, b = tk[i]
        if not w[0].isupper():
            i += 1
            continue
        first, hit = w.lower(), None
        if first not in T.longest and first not in T.latin and "-" not in w and not (lang in ("de", "en") and (first[-1] == "s" or first[-2:] == "er")):
            i += 1                                       # (most words: no name begins so)
            continue
        for n in range(min(T.longest.get(first, 1), len(tk) - i), 0, -1):
            part = tk[i:i + n]
            if n > 1:
                gaps = [text[part[j][2]:part[j + 1][1]] for j in range(n - 1)]
                if not all(g in (" ", "-", "'", "’", "  ", "") or (g == ". " and part[j][0].lower() in ABBREVIATED) for j, g in enumerate(gaps)):
                    continue
                if not part[-1][0][0].isupper():
                    continue
            key = " ".join(p[0].lower() for p in part)
            if T.get(key) and not (n == 1 and lang == "de" and key.endswith("er") and outshone(T, key)):
                hit = (key, n, "name")
                break
            for stem, how in stems(part[-1][0], lang):
                if how == "adj" and n > 1:
                    continue
                k = " ".join([p[0].lower() for p in part[:-1]] + [stem])
                if T.get(k):
                    hit = (k, n, how)
                    break
            if hit:
                break
        if not hit and "-" in w:
            parts = w.split("-")
            if len(parts) == 2 and all(p[:1].isupper() and T.get(p.lower()) for p in parts):      # "Berlin-Hamburg"
                for p in parts:
                    out.append(occurrence(T, text, tk, i, 1, p.lower(), "name", p))
                i += 1
                continue
        if not hit:
            i += 1
            continue
        key, n, how = hit
        out.append(occurrence(T, text, tk, i, n, key, how, text[a:tk[i + n - 1][2]]))
        i += n
    return out


def outshone(T, key):
    """Is a word ending in -er rather the adjective of a far better known town (Wiener) than the place of that name?"""
    mine = max(T.entry(i)["sl"] for i in T.get(key))
    return any(T.entry(i)["sl"] > max(2 * mine, 100) for stem, how in stems(key, "de") if how == "adj" for i in T.get(stem))


def occurrence(T, text, tk, i, n, key, how, written):
    def before(k):
        if i - k < 0:
            return ""
        gap = text[tk[i - k][2]:tk[i - k + 1][1]]
        return tk[i - k][0] if not gap.strip(" '’") or (gap.strip() == "." and len(tk[i - k][0]) <= 3) else ""
    nxt = ""
    if i + n < len(tk) and not text[tk[i + n - 1][2]:tk[i + n][1]].strip():
        nxt = tk[i + n][0]
    return {"key": key, "as": written, "how": how, "prev": before(1), "prev2": before(2) if before(1) else "", "prev3": before(3) if before(1) and before(2) else "", "next": nxt, "start": i == 0 or not before(1)}


def find_han(T, text):
    text = re.sub(r"(?<=[^\x00-\xff])\s+(?=[^\x00-\xff])", "", text)
    out, i = [], 0
    while i < len(text) - 1:
        for n in sorted(T.hanlen.get(text[i:i + 2], ()), reverse=True):
            name = text[i:i + n]
            if name in T.han:
                out.append({"key": name, "as": name, "how": "name", "prev": "", "prev2": "", "prev3": "", "next": "", "after": text[i + n:i + n + 1], "start": False})
                i += n - 1
                break
        i += 1
    return out


def initials(short, name):
    """Are the characters of the short form in the name, in order?"""
    it = iter(name)
    return all(c in it for c in short)


def person_before(o, lang, sl, main=True):
    """Is the word before it one that makes it a person here?"""
    p, q = o["prev"].lower().rstrip("."), o["prev2"].lower().rstrip(".")
    if p in BETWEEN:
        p = q
        if o["prev3"].lower().rstrip(".") in ("maître", "frère", "sire", "messire"):      # ("maître Pierre de Versailles")
            return True
    if p in FAMILY and sl < 100:
        return True
    return p in HONORIFIC or (p in NOBLE and (sl < 100 or not main))


def candidates(T, o, lang):
    """The places the name may be: [(weight, table line, entry, is it a name of its own (not another name) of it)], the likeliest first."""
    out = []
    head = o["key"].split(" ")[0]
    for i in (T.han.get(o["key"], ()) if lang == "zh" else T.get(o["key"])):
        e = T.entry(i)
        if o["how"] == "adj" and not (e["kind"] in ("city", "region", "country") and e["sl"] >= 60):
            continue
        if o["how"] == "gen" and e["sl"] < 60:
            continue
        own = lang in e["primary"] and plain(e["primary"][lang]) == plain(o["key"])     # ("Rhone" is Rhône)
        main = own or o["key"] in e["primary"].values()
        if not main and " " in o["key"] and (head in ARTICLE or head in ("the", "le", "la", "les")):     # ("Die Stadt" for New York)
            continue
        if not main and len(o["key"]) <= 3 and lang != "zh":
            continue
        if o["how"] != "name" and not own:
            continue
        # (America, of a voyage or a letter from there: the United States, unless the translation says the continent)
        w = 3.0 if e["id"] == "Q30" and o["key"] in NEW_WORLD else 2.0 if own else 1.3 if main else .6
        out.append((e["sl"] * w, i, e, main or w == 3.0))
    out.sort(key=lambda c: (-c[0], c[1]))
    return out


def km(a, b):
    return 111 * math.hypot(a["lat"] - b["lat"], (a["lon"] - b["lon"]) * math.cos(math.radians((a["lat"] + b["lat"]) / 2)))


def decide(T, occs, lang, lower):
    """occs: every name met, in the book's order -> [(occurrence, entry)] of those that are places."""
    groups = {}
    for o in occs:
        o["c"] = candidates(T, o, lang)
        if o["c"]:
            groups.setdefault((o["key"], o["how"]), []).append(o)
    taken = []
    for (key, how), group in groups.items():
        c = group[0]["c"]
        top = c[0][2]
        famous = max(x[2]["sl"] for x in c)
        flags = set().union(*(x[2]["flags"].get(key, ()) for x in c[:3]))
        main = any(x[3] for x in c[:2])
        after = Counter(o["next"].rstrip("s") for o in group if o["next"].islower() and o["next"] not in EN_WORDS)
        terms = {w for w, k in after.items() if k >= 2 and k >= .4 * len(group)}
        own = any(lang in x[2]["primary"] and plain(x[2]["primary"][lang]) == plain(key) for x in c[:2])
        saint = bool(SAINT.match(key)) and famous < 250
        for o in group:
            # (only a namesake of some standing is confirmed: "帕里斯" is not to make a Trojan a town in Texas)
            # (nor is what is only called after a place: "Ulster", the coat, 阿尔斯特大衣)
            o["thing"] = lang != "zh" and any(re.search(re.escape(z) + THING, o["zh"]) for x in c for z in x[2]["zhs"]) if o["zh"] else False
            said = [x for x in c if x[2]["sl"] >= .3 * famous and any(z in o["zh"] for z in x[2]["zhs"])] if o["zh"] and lang != "zh" else []
            o["said"] = said
            o["person"] = person_before(o, lang, top["sl"], c[0][3])
            p, q = o["prev"], o["next"]
            if not o["person"] and lang in ("en", "fr") and ("p" in flags or "f" in flags):
                if p[:1].isupper() and not o["start"] and p.lower() not in PREP[lang] and p.lower() not in ("the", "le", "la", "les", "i") and len(p) > 2:
                    o["person"] = not T.get(p.lower())                     # (a first name: "George Florence")
                if q[:1].isupper() and len(q) > 2 and not T.get(q.lower()) and q.lower() not in STREET_AFTER:
                    o["person"] = True                                    # (a first name itself: "Maurice Barrès")
        if lang == "zh":
            # (two characters: the name itself or a country's; another name only as its short form, "中国" of 中华人民共和国, not "先商")
            short_of = key == top["zh"] or top["kind"] == "country" and initials(key, top["zh"])
            if len(key) > 2 or short_of and (top["kind"] == "country" or top["sl"] >= 90):
                taken += [(o, top) for o in group if not (len(key) == 2 and key[1] == "国" and o["after"] in ("家", "际", "内", "外", "民", "情", "籍"))
                          and not (key == "阿拉伯" and o["after"] == "数")]
            continue
        n = len(group)
        translated = [o for o in group if o["zh"]]
        ratio = sum(1 for o in translated if o["said"]) / len(translated) if translated else None
        single = " " not in key
        meta = lower[key] if single else 0
        article = sum(1 for o in group if o["prev"].lower() in ARTICLE) / n if lang == "de" and single and how != "adj" and top["kind"] not in FEATURES else 0
        titled = sum(1 for o in group if o["person"]) / n
        word = single and lang in flags
        common = word or meta > max(0, .1 * n) or article > .15
        # (a famous person's name: the translation writes him as it writes the town, so it proves nothing)
        namesake = single and "f" in flags and famous < 200 or saint
        personal = titled > .08 and famous < 150 or ("p" in flags and famous < 120 and single)
        weak = not main and single and (famous < 100 or len(key) <= 4)
        short = single and (len(key) <= 3 or famous < 50)
        # (what the book itself shows: the name is met after "in", "nach", "à"; after "of" or "von" too, if nothing speaks against it)
        placed = sum(1 for o in group if o["prev"].lower() in PREP[lang])
        located = sum(1 for o in group if o["prev"].lower() in PREP[lang] - OF)
        for o in group:
            if o["thing"] or o["person"] and not (o["said"] and titled <= .08):
                continue
            # (another language's name for it, and the translation speaks of no such place: "Manche gewöhnen sich nie")
            if not own and how == "name" and o["zh"] and not o["said"] and not (ratio or 0) >= .5:
                continue
            if how == "adj" and not (o["next"][:1].isupper()):          # (ein Wiener: a man, not the town)
                continue
            if o["prev"] == "of" and o["prev2"] == "Isle" or o["prev"].lower() in STREET or o["prev"].lower() in BETWEEN and o["prev2"].lower() in STREET or o["next"].lower() in STREET_AFTER or (lang == "fr" and o["prev"] in ("La", "Le") and not o["start"]):
                continue                                                 # (rue La Pérouse, Oxford Street)
            prep = o["prev"].lower() in PREP[lang] - OF
            art = lang == "de" and how != "adj" and o["prev"].lower() in ARTICLE and top["kind"] not in FEATURES
            # (a word of some language, or a person's name, that is only another name of the place: "Christmas", "Miss")
            # (an English term made with the name, over and over: "Jerusalem artichokes")
            if lang == "en" and o["next"].rstrip("s") in terms:
                continue
            # (another name only, or another language's: not if it is a person's or a word here: "Miss", "im Gange", "studiert Jura")
            if not own and single and (not main and ("p" in flags or "f" in flags or flags) or common and not o["said"] or lang == "de" and how != "adj" and o["prev"].lower() in ARTICLE):
                continue
            if lang == "fr" and SAINT.match(key) and (o["prev"] == "la" or top["kind"] in ("river", "lake") and o["prev"] not in ("le", "du", "au", "fleuve", "lac")):
                continue                                                 # ("à la Saint-Martin": the feast; "ceux de Saint-Laurent": a fort)
            if saint and not main or o["how"] == "name" and o["key"] in ("san", "sankt", "saint") and o["next"][:1].isupper():
                continue
            if how == "gen" and (len(key) <= 4 and famous < 100 or lang == "de" and key != top["primary"].get("de")):
                continue
            if namesake:
                if prep and located >= max(1, .3 * n) and titled <= .08 and famous >= 45:
                    taken.append((o, o["said"][0][2] if o["said"] else top))
                continue
            if o["said"] and not (common and art):
                taken.append((o, o["said"][0][2]))
                continue
            ok = None
            if o["zh"] and ratio is not None:
                if common or personal or weak:
                    ok = ratio >= .75 and len(translated) >= 4 and not (common and art)
                elif short or (len(translated) >= 3 and ratio == 0 and famous < 90):
                    ok = False
                else:
                    ok = True
            elif ratio is not None and ratio >= .75 and len(translated) >= 4:
                ok = not art
            elif common:
                ok = prep and not art and titled == 0 and famous >= 90 and article <= .15 and meta <= .5 * n
            elif weak:
                ok = prep and not art and titled == 0 and famous >= 60
            elif personal:
                ok = prep and titled == 0 and famous >= 60
            elif short:
                ok = famous >= 50 and located > 0
            else:
                ok = famous >= 75 or placed > 0 or not single
            if ok:
                taken.append((o, top))
    # namesakes of nearly equal standing: the one nearer to the other places of its page
    pages = {}
    for o, e in taken:
        pages.setdefault(o["page"], []).append(e)
    out = []
    for o, e in taken:
        if not o["said"] and len(o["c"]) > 1 and o["c"][1][0] > .6 * o["c"][0][0]:
            near = [x for x in pages[o["page"]] if x["id"] not in {y[2]["id"] for y in o["c"]}]
            if near:
                close = [y for y in o["c"] if y[0] > .6 * o["c"][0][0]]
                e = min(close, key=lambda y: min(km(y[2], x) for x in near))[2]
        out.append((o, e))
    return out


def drain(items):
    """A list's items in order, each let go once given."""
    items.reverse()
    while items:
        yield items.pop()


def scan(T, pages):
    """(page, paragraphs) of a book -> the places' list."""
    # (the language is judged past the front matter; the pages are not all held at once)
    pages, head, size = iter(pages), [], 0
    for page, paras in pages:
        head.append((page, paras))
        size += sum(len(s.get("en") or "") for para in paras for s in para)
        if size > SKIP + 6000:
            break
    sample, seen = [], 0
    for _, paras in head:
        for para in paras:
            for s in para:
                seen += len(s.get("en") or "")
                if seen > min(SKIP, size // 4):
                    sample.append(s.get("en") or "")
    lang = language(" ".join(sample))
    occs, lower, order = [], Counter(), 0
    for page, paras in itertools.chain(drain(head), pages):
        for para in paras:
            for s in para:
                text = tidy(s.get("en") or "")
                if lang == "zh":
                    found = find_han(T, text)
                else:
                    found = find_latin(T, text, lang)
                    lower.update([w for w in WORD.findall(text) if w[0].islower()])
                for o in found:
                    o.update(page=page, sid=s.get("id"), zh=s.get("zh") or "", order=order)
                    order += 1
                occs += found
    got, called = {}, {}
    for o, e in sorted(decide(T, occs, lang, lower), key=lambda x: x[0]["order"]):
        p = got.get(e["id"])
        if p is None:
            name = e["zh"] if lang == "zh" else e.get(lang if lang != "xx" else "en") or e["en"] or e["de"] or e["fr"]
            p = got[e["id"]] = {"id": e["id"], "name": name or o["as"], "zh": e["zh"], "kind": e["kind"], "lat": e["lat"], "lon": e["lon"], "n": 0, "at": []}
            called[e["id"]] = Counter(), Counter()
        # (as the book itself mostly calls it, and its translation: Danzig, 但泽, not Gdańsk)
        if o["how"] == "name" and not o["as"].isupper():
            called[e["id"]][0][o["as"]] += 1
        z = max((z for z in e["zhs"] if z in o["zh"]), key=len, default=None)
        if z:
            called[e["id"]][1][z] += 1
        p["n"] += 1
        p["at"].append([o["page"], o["sid"], o["as"]])
    for q, p in got.items():
        for k, names in zip(("name", "zh"), called[q]):
            if names:
                p[k] = names.most_common(1)[0][0]
    return sorted(got.values(), key=lambda p: -p["n"])


class Places:
    def __init__(self, table_path, cache_dir, load_pages):
        self.table_path, self.cache_dir, self.load_pages = table_path, cache_dir, load_pages
        self.flights = Flights()
        self.lock = threading.Lock()
        self._table, self._busy, self._timer = None, 0, None

    def _version(self):
        try:
            st = os.stat(self.table_path)
        except OSError:
            return None
        return "%d.%d.%d" % (VERSION, st.st_size, st.st_mtime_ns)

    def of(self, book_id):
        got = self.load_pages(book_id)
        if got is None:
            return None
        stamp, read = got
        version = self._version()
        if version is None:
            return {"places": []}
        key = [version, stamp]
        path = os.path.join(self.cache_dir, os.path.basename(book_id) + ".json")
        kept = self._kept(path, key)
        if kept is not None:
            return kept
        return self.flights.run((book_id, version, stamp), lambda: self._make(path, key, read))

    def _kept(self, path, key):
        try:
            with open(path, encoding="utf-8") as f:
                d = json.load(f)
            return {"places": d["places"]} if d["key"] == key else None
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def _make(self, path, key, read):
        kept = self._kept(path, key)
        if kept is not None:
            return kept
        with self.lock:
            self._busy += 1
            if self._timer:
                self._timer.cancel()
            T = self._table
        try:
            if T is None or T.version != key[0]:
                with self.lock:
                    T = self._table
                    if T is None or T.version != key[0]:
                        T = Table(self.table_path)
                        T.version = key[0]
                        self._table = T
            found = scan(T, read())
        finally:
            with self.lock:
                self._busy -= 1
                if not self._busy:
                    self._timer = threading.Timer(IDLE, self.release)
                    self._timer.daemon = True
                    self._timer.start()
        try:
            os.makedirs(self.cache_dir, exist_ok=True)
            fd, tmp = tempfile.mkstemp(suffix=".tmp", dir=self.cache_dir)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump({"key": key, "places": found}, f, ensure_ascii=False, separators=(",", ":"))
            os.replace(tmp, path)
        except OSError:
            pass                                   # (not kept: read again next time)
        return {"places": found}

    def release(self):
        """The table let go (it is read again when a book is)."""
        with self.lock:
            if not self._busy:
                self._table = None
