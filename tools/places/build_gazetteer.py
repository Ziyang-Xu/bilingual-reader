#!/usr/bin/env python3
"""The table of places (places.tsv), made from Wikidata (CC0) through QLever's public SPARQL endpoint.

    python3 -I build_gazetteer.py <raw folder> <places.tsv> [--offline]

A few large queries, some seconds apart, nothing sent but the query itself; what comes back is kept in the raw folder and used
again, so the table can be rebuilt without asking (--offline: never ask). Places are those with many articles about them
(sitelinks), each kind with a threshold of its own, and a short list of small places that books are fond of.
"""
import hashlib
import os
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request

ENDPOINT = "https://qlever.dev/api/wikidata"
AGENT = "study-assets-fetch/1.0"
PAUSE = 4
LIMIT = 2_500_000                      # bytes of the table
# asked for with the thresholds above, then thinned here (so that the names need not be asked for again)
THIN = {"town": 70, "region": 58, "river": 30}

PREFIX = """PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX wikibase: <http://wikiba.se/ontology#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
"""
# kind -> (classes, sitelinks at least). The order is the order of preference when a place is of several kinds.
KINDS = [
    ("continent", ["Q5107"], 40),
    ("country", ["Q6256", "Q3624078", "Q3024240", "Q417175", "Q48349"], 35),
    ("sea", ["Q165", "Q9430"], 35),
    ("desert", ["Q8514"], 30),
    ("strait", ["Q37901", "Q39594", "Q1322134"], 30),
    ("range", ["Q46831"], 30),
    ("mountain", ["Q8502"], 35),
    ("lake", ["Q23397"], 30),
    ("river", ["Q4022"], 28),
    ("island", ["Q23442", "Q33837", "Q34763"], 40),
    ("city", ["Q515", "Q3957", "Q532", "Q486972"], 45),
    ("town", ["Q15284"], 62),
    ("region", ["Q1620908", "Q10864048", "Q3502482", "Q34876"], 50),
]
# cities that were states once: cities to a reader
CITIES = {"Q641", "Q1055", "Q24879", "Q2028", "Q490", "Q2683", "Q13378"}
# small places that novels and memoirs go to, below the thresholds (looked up by their name)
FOND = ["Davos", "Lübeck", "Weimar", "Mariánské Lázně", "Karlovy Vary", "Bad Ischl", "Bad Kissingen", "Baden-Baden", "Travemünde",
        "Cabourg", "Illiers-Combray", "Trouville-sur-Mer", "Deauville", "Fontainebleau", "Chantilly",
        "Meudon", "Passy", "Auteuil", "Montmartre", "Saint-Cloud", "Saint-Germain-en-Laye", "Sils im Engadin", "St. Moritz",
        "Marienbad", "Teplice", "Bad Gastein", "Gmunden", "Ostend", "Scheveningen", "Menton", "Grasse", "Bayeux", "Caen",
        "Honfleur", "Étretat", "Vevey", "Montreux", "Interlaken", "Zermatt", "Chamonix", "Meran", "Arco", "Abbazia",
        "Opatija", "Sorrento", "Amalfi", "Capri", "Fiesole", "Rapallo", "Stresa", "Bellagio", "Cadenabbia", "Lido di Venezia",
        "Semmering", "Wiesbaden", "Bad Homburg", "Spa", "Vichy", "Aix-les-Bains", "Plombières-les-Bains", "Evian-les-Bains",
        "Zandvoort", "Norderney", "Heringsdorf", "Binz", "Rothenburg ob der Tauber", "Eisenach", "Jena", "Husum",
        "Kufstein", "Tölz", "Partenkirchen", "Oberammergau", "Ems", "Bad Ems", "Karlsbad", "Franzensbad", "Ragusa"]
# names no place on the ground answers to: inventions of novels, which Wikidata gives as other names of real ones
TITLES = {"duke", "duchess", "duc", "duchesse", "herzog", "herzogin", "graf", "count", "comte", "prince", "prinz", "king", "könig", "roi"}
# names Wikidata gives to one place only that books give to another as well (places.py weighs which)
ALSO = {"Q30": ["America"]}
MADE_UP = {"Combray", "Balbec", "巴尔贝克", "贡布雷", "大中国"}
# (languages whose names and other names are taken; other languages' only the name, for the old and foreign spellings)
FULL = ["mul", "de", "fr", "en", "zh", "zh-hans", "zh-cn", "zh-hant", "zh-tw", "zh-hk"]
NAMES = ["it", "es", "la", "nl", "pl", "cs", "hu", "da", "sv", "pt", "tr", "ru"]


def ask(raw, name, query, offline):
    path = os.path.join(raw, "%s-%s.tsv" % (name, hashlib.sha1(query.encode()).hexdigest()[:8]))      # (another query, another file)
    if not os.path.exists(path):
        if offline:
            raise SystemExit("not there: " + path)
        req = urllib.request.Request(ENDPOINT, data=urllib.parse.urlencode({"query": PREFIX + query}).encode(),
                                     headers={"User-Agent": AGENT, "Accept": "text/tab-separated-values"})
        with urllib.request.urlopen(req, timeout=180) as r:       # (refused: the error stops the build, nothing is tried again)
            data = r.read()
        with open(path + ".part", "wb") as f:
            f.write(data)
        os.replace(path + ".part", path)
        print(name, len(data), "bytes", file=sys.stderr)
        time.sleep(PAUSE)
    with open(path, encoding="utf-8") as f:
        return [line.rstrip("\n").split("\t") for line in f.readlines()[1:]]


def qid(v):
    m = re.search(r"entity/(Q\d+)>", v)
    return m[1] if m else None


def num(v):
    m = re.match(r'"?(-?\d+)', v)
    return int(m[1]) if m else 0


def point(v):
    m = re.search(r"POINT\((-?[\d.]+) (-?[\d.]+)\)", v, re.I)
    return (float(m[2]), float(m[1])) if m else None


def lit(v):
    m = re.match(r'"(.*)"@([\w-]+)$', v, re.S)
    return (m[1].replace('\\"', '"').replace("\\\\", "\\"), m[2]) if m else None


def gather(raw, offline):
    found = {}                                        # qid -> {kind, sl, pos}
    for kind, classes, least in KINDS:
        rows = ask(raw, "kind-" + kind, """SELECT ?i (SAMPLE(?s) AS ?sl) (SAMPLE(?c) AS ?pos) (SAMPLE(?k) AS ?cap) WHERE {
  VALUES ?cls { %s }
  ?i wdt:P31/wdt:P279* ?cls ; wikibase:sitelinks ?s .
  FILTER (?s >= %d)
  OPTIONAL { ?i wdt:P625 ?c }
  OPTIONAL { ?i wdt:P36/wdt:P625 ?k }
} GROUP BY ?i""" % (" ".join("wd:" + c for c in classes), least), offline)
        for r in rows:
            r += [""] * (4 - len(r))
            q, pos = qid(r[0]), point(r[2]) or point(r[3])
            if q and pos and q not in found:
                found[q] = {"kind": "city" if kind == "town" or q in CITIES else kind, "from": kind, "sl": num(r[1]), "pos": pos}
    rows = ask(raw, "fond", """SELECT ?i (SAMPLE(?s) AS ?sl) (SAMPLE(?c) AS ?pos) WHERE {
  VALUES ?n { %s }
  VALUES ?cls { wd:Q486972 wd:Q56061 wd:Q15284 }
  ?i rdfs:label ?n ; wdt:P625 ?c ; wikibase:sitelinks ?s ; wdt:P31/wdt:P279* ?cls .
  FILTER (?s >= 12)
} GROUP BY ?i""" % " ".join('"%s"@%s' % (n, lang) for n in FOND for lang in ("en", "de", "fr", "mul")), offline)
    for r in rows:
        q, pos = qid(r[0]), point(r[2])
        if q and pos:
            found.setdefault(q, {"kind": "city", "sl": num(r[1]), "pos": pos})
    return found


def names(raw, ids, offline):
    """qid -> {"l": {lang: label}, "a": [(alias, lang)]}."""
    out = {q: {"l": {}, "a": []} for q in ids}
    size = 2000
    for i in range(0, len(ids), size):
        values = " ".join("wd:" + q for q in ids[i:i + size])
        for tag, pred, langs in (("label", "rdfs:label", FULL + NAMES), ("alt", "skos:altLabel", FULL)):
            rows = ask(raw, "%s-%02d" % (tag, i // size), """SELECT ?i ?n WHERE { VALUES ?i { %s } ?i %s ?n . FILTER (LANG(?n) IN (%s)) }"""
                       % (values, pred, ", ".join('"%s"' % l for l in langs)), offline)
            for r in rows:
                q, v = qid(r[0]), lit(r[1]) if len(r) > 1 else None
                if q in out and v:
                    if tag == "label":
                        out[q]["l"][v[1]] = v[0]
                    else:
                        out[q]["a"].append(v)
    return out


HAN = re.compile(r"[㐀-鿿]")


def tidy(name, lang):
    """A name fit to be searched for in running text, or None."""
    n = unicodedata.normalize("NFC", name).replace("’", "'").strip()
    n = re.sub(r"\s*[\(（][^\)）]*[\)）]", "", n)            # "Halle (Saale)"
    n = n.split(",")[0].split("，")[0].strip()
    if lang.startswith("zh"):
        return n if 2 <= len(n) <= 12 and HAN.search(n) and re.fullmatch(r"[㐀-鿿·・\-]+", n) else None
    if len(n) < 3 or len(n) > 40 or not n[0].isupper():
        return None
    letters = [c for c in n if c.isalpha()]
    if not letters or any(c.isdigit() for c in n) or any(c in ":;/|&+=_\"[]{}<>!?" for c in n):
        return None
    if all(c.isupper() for c in letters) and len(letters) <= 6:            # abbreviations: USA, DDR
        return None
    if re.fullmatch(r"[A-Z]{1,3}[-.][A-Z0-9.\-]+", n) or re.search(r"\b[A-Z]\.[A-Z]\.", n):
        return None
    if len(n.split()) > 5:
        return None
    if not all(c.isalpha() and ord(c) < 0x250 or c in " -'.’ʿʾ" or 0x1e00 <= ord(c) < 0x1f00 for c in n):
        return None
    return n


def rows_of(found, got):
    out = []
    for q, e in found.items():
        if e["sl"] < THIN.get(e.get("from"), 0):
            continue
        l, a = got[q]["l"], got[q]["a"]
        zh = next((tidy(l[k], k) for k in ("zh-cn", "zh-hans", "zh", "zh-tw", "zh-hk", "zh-hant") if k in l and tidy(l[k], k)), "")
        de, fr, en = (tidy(l.get(k) or l.get("mul", ""), k) or "" for k in ("de", "fr", "en"))
        if not (de or fr or en):
            continue
        seen = {zh, de, fr, en, ""}
        others = [n for n in ALSO.get(q, ()) if n not in seen]; seen.update(others)
        # most useful first: they are cut from the end if the table grows too large
        for group in ([(v, k) for v, k in a if k in ("de", "fr", "en", "mul")], [(l[k], k) for k in FULL[4:] if k in l],
                      [(v, k) for v, k in a if k.startswith("zh")], [(l[k], k) for k in NAMES if k in l]):
            for v, k in group:
                n = tidy(v, k)
                if n and n not in seen and n not in MADE_UP:
                    seen.add(n)
                    others.append(n)
        out.append((q, e["kind"], e["pos"][0], e["pos"][1], e["sl"], zh, de, fr, en, others))
    out.sort(key=lambda r: (-r[4], int(r[0][1:])))
    return out


# names that are also words of a language (its lexemes, proper nouns left out) or people's names: places.py trusts them less
def words_of(raw, rows, offline):
    """name -> {"de", "fr", "en"}: a word of that language; "p": a family or given name; "f": the name someone famous goes by."""
    single = sorted({n for r in rows for n in (r[6], r[7], r[8], *r[9]) if n and " " not in n and not HAN.search(n)})
    out = {}
    for lang in ("de", "fr", "en"):
        forms = {}                                    # form asked -> names
        for n in single:
            for f in (n, n.lower()):
                forms.setdefault(f, set()).add(n)
        asked = sorted(forms)
        size = 16000
        for i in range(0, len(asked), size):
            values = " ".join('"%s"@%s' % (f.replace("\\", "").replace('"', ""), lang) for f in asked[i:i + size])
            for r in ask(raw, "word-%s-%02d" % (lang, i // size), """PREFIX ontolex: <http://www.w3.org/ns/lemon/ontolex#>
SELECT DISTINCT ?f WHERE { VALUES ?f { %s } ?l ontolex:lexicalForm/ontolex:representation ?f ; wikibase:lexicalCategory ?cat .
  FILTER (?cat != wd:Q147276) }""" % values, offline):
                v = lit(r[0])
                for n in forms.get(v[0], ()) if v else ():
                    out.setdefault(n, set()).add(lang)
    mine = set(single)
    for name, cls in (("family", "wd:Q101352"), ("given", "wd:Q202444")):
        rows_ = ask(raw, "name-" + name, """SELECT DISTINCT ?n WHERE { VALUES ?t { %s } ?i wdt:P31/wdt:P279* ?t ; wikibase:sitelinks ?s . FILTER (?s >= 4)
  ?i rdfs:label ?n . FILTER (LANG(?n) IN ("mul", "en", "de", "fr")) }""" % cls, offline)
        for r in rows_:
            v = lit(r[0])
            if v and v[0] in mine:
                out.setdefault(v[0], set()).add("p")
    rows_ = ask(raw, "name-famous", """SELECT DISTINCT ?n WHERE { ?h wdt:P31 wd:Q5 ; wikibase:sitelinks ?s . FILTER (?s >= 60)
  ?h rdfs:label ?n . FILTER (LANG(?n) IN ("mul", "en", "de", "fr")) }""", offline)
    for r in rows_:
        v = lit(r[0])
        ws = v[0].replace("’", "'").split() if v else []
        # (the last word: what such a one is called by; not the town he is "de" or "of": Chrétien de Troyes)
        n = ws[-1] if ws else ""
        before = ws[-2].lower() if len(ws) > 1 else ""
        titled = any(w.lower().strip(",") in TITLES for w in ws)
        if n in mine and before not in ("de", "of", "di") and not (before == "von" and titled):
            out.setdefault(n, set()).add("f")
    return out


def write(rows, path, words):
    most = 40
    while True:
        lines = ["qid\tkind\tlat\tlon\tsitelinks\tzh\tde\tfr\ten\taliases\twords"]
        lines += ["\t".join([q, kind, "%.2f" % lat, "%.2f" % lon, str(sl), zh, de, fr, en, "|".join(al[:most]),
                             "|".join("%s:%s" % (t, n) for n in dict.fromkeys((de, fr, en, *al[:most])) if n for t in sorted(words.get(n, ())))])
                  for q, kind, lat, lon, sl, zh, de, fr, en, al in rows]
        data = ("\n".join(lines) + "\n").encode("utf-8")
        if len(data) <= LIMIT:
            break
        most -= 1
    with open(path, "wb") as f:
        f.write(data)
    print("%d places, %d bytes, at most %d other names each" % (len(rows), len(data), most), file=sys.stderr)


def main():
    args = [a for a in sys.argv[1:] if a != "--offline"]
    raw, table = args
    offline = "--offline" in sys.argv
    os.makedirs(raw, exist_ok=True)
    found = gather(raw, offline)
    ids = sorted(found, key=lambda q: int(q[1:]))
    print(len(ids), "places found", file=sys.stderr)
    rows = rows_of(found, names(raw, ids, offline))
    write(rows, table, words_of(raw, rows, offline))


if __name__ == "__main__":
    main()
