"""Books read as printed (no translation): made ready for the reader, by the server (serve.py).

Every book is read as printed unless the reader asked for its translation (build.native_flag): shown
as printed, two of its pages to a spread, as an open book shows them. For the reader each spread is a
page: web/data/<id>/pNNN.json has the numbers of its two printed pages ("spread": [left, right]; null:
a blank leaf, as before a title page) and their sentences with where they stand (to point at, mark,
search), from the PDF's own text; a scan's is read by macOS Vision afterwards, a few pages at a time.
An EPUB is first set as a PDF by a headless Chrome (cache/native/): a reflowable one its chapters one
after another on pages of A5, numbered; a fixed-layout one its pages as they are.

A PDF of slides (landscape pages, few words to a page: is_deck) is a deck: one slide to a page of the
reader ("spread": [slide], "deck": true, "aspect": width / height), not two to a spread.

A book translated before has its own id; the printed edition of it gets that id with PRINT after it,
its own pages and notes (a book is one or the other in the reader's list: books() of serve.py, as
build.native_flag says, the other's data stays where it is, to be switched back to).

web/data/native.json lists them, as books.json does the translated books; only the server writes
it (the translator writes books.json)."""
import base64
import glob
import html
import os
import posixpath
import re
import shutil
import subprocess
import tempfile
import threading
import time
import unicodedata
from collections import OrderedDict
from urllib.parse import quote

import cloud
from flights import Flights

SCHEMA = 2              # bump when what is made here changes: the books are made ready anew
PRINT = "-print"         # what follows the id of a book, for its printed edition
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
# (the end of a sentence in Chinese: its stop, and what closes after it)
END_ZH = re.compile(r"(?:[。！？；!?]|……|…)+[”’」』）\)】》〉\"'\]]*")
LINE_END = re.compile(r"[。！？!?…:：][”’」』）\)】》〉\"']*$")

# (the end of a sentence in a Latin script: its stop, the quotes and brackets of every language
# that close after it, then a space; what the next one begins with is looked at in split_latin)
# (French sets its closing » a space off: "« Il est parti. »")
LATIN_STOP = re.compile(r"(?P<stop>[.!?…]+)(?P<close>(?:[ \u00a0\u202f][»›](?=\s|$|[,.;:!?]))*[\"'”“’‘»«›‹)\]}]*)(?=\s|$)")
LATIN_OPEN = set("„“”‚‘’\"'«»‹›([{¿¡—–-•*")
# (words that end in a full stop and do not end a sentence: titles, "cf.", "Abb."; English, German, French)
ABBR_LATIN = set("""mr mrs ms dr prof st ste mt jr sr fig figs cf vs approx ca inc ltd corp var spp sp op cit viz ibid ed eds al
    sect pt pts jan feb mar apr jun jul aug sep sept oct nov dec
    abb bzw bsp evtl ggf hr hrn hrsg inkl jh jhd geb gest bd bde aufl anm anh frl hl ebd mio mrd resp str tel vgl nr
    mme mlle mmes mlles mgr cie sté av env éd""".split())
# (these only before a number: "p. 12", "No. 5", "Nr. 3", "Vol. IV")
ABBR_NUM = set("p pp ss no nos nr fig figs abb tab taf vol vols bd bde tom ch cap kap art abs par sec sect para pl col cols ex ill".split())
MONTHS_DE = {"januar", "februar", "märz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember"}
# (words that begin a sentence and are no name or noun: a stop before one ends a sentence, where it might
# be an initial's ("Plan B. Then ..."), a number's in German ("Es waren 12. Alle kamen.") or an ellipsis's
# ("Oui… Elle sortit."); not "i" or "a", which are initials too, nor "le" or "la", which are in names)
STARTERS = set("""the he she it we they you this that these those there then but and however so if in on at as my his her our their
    what when who where how why now yes no
    er sie es wir ihr dann der die das und aber doch nun dies diese dieser alle man ich da so wenn als wo wie was wer
    il elle ils elles nous vous puis alors mais ce cette ces on je tu et""".split())
GERMAN = set("""und der die das nicht ist ein eine mit von auf für auch sich ich sie dem den zu wird hatte war sind nach bei aus
    über noch nur wie wir als aber er es im""".split())


ABBR_ALL = ABBR_NUM | ABBR_LATIN
WORDS_RE = re.compile(r"[^\W\d_]+")
NEXTW_RE = re.compile(r"\W*([^\W\d_]+)")
BEFORE_RE = re.compile(r"(\S+)$")
MULTI_ABBR_RE = re.compile(r"(?:[^\W\d_]{1,3}\.-?)+[^\W\d_]{1,3}")
NUM_ROMAN_RE = re.compile(r"\d{1,3}|[IVXLCDM]+")
WHAT_RE = re.compile(r"(\S+)\s+$")
ELLIPSIS_RE = re.compile(r"\.{2,}|…+")
PARA_END_RE = re.compile(r"[.!?…:;。！？][\"'”’»)\]]*$")
PAGE_XML_RE = re.compile(r'<page width="([\d.]+)" height="([\d.]+)">(.*?)</page>', re.S)


def german(t):
    words = WORDS_RE.findall(t.lower())
    n = sum(w in GERMAN for w in words)
    return n >= 3 and n >= .12 * len(words)


def split_latin(t):
    """(start, end) of each sentence of a text in a Latin script (English, German, French ...): a
    stop (. ! ? …, with the quotes and brackets that close after it) and a space, then a capital,
    a digit or an opening quote; not after an initial ("J. Seymour"), an abbreviation ("Dr.", "z. B.",
    "S. 12", "(e.g.)"), nor, in German, an ordinal ("am 3. Mai"); and not after an ellipsis that goes on
    with a name ("I thought... Mary left."). Where a sentence begins with a word that is no name (He, Then,
    Alle ...) the stop before it ends one all the same ("It was I. He left."; "Es waren 12. Alle kamen.").
    A small letter after it goes on ("?“ fragte er")."""
    spans, start, is_de = [], 0, None
    tlen = len(t)
    for m in LATIN_STOP.finditer(t):
        end = m.end()
        nxt = end
        while nxt < tlen and t[nxt].isspace():
            nxt += 1
        if nxt >= tlen:
            break
        c = t[nxt]
        if not (c.isupper() or c.isdigit() or c in LATIN_OPEN):
            continue
        stop, closed = m.group("stop"), bool(m.group("close"))
        nextw = NEXTW_RE.match(t, nxt)
        starts = bool(nextw) and nextw.group(1).lower() in STARTERS
        if stop == ".":
            before = BEFORE_RE.search(t, start, m.start())
            w = before.group(1).lstrip("„“”‚‘’\"'«»‹›([{") if before else ""
            lw = w.lower()
            if "." in w and MULTI_ABBR_RE.fullmatch(w):    # "e.g.", "z.B.", "J.-C." (not a domain or an address)
                continue
            if lw in ABBR_LATIN:
                continue
            if not closed:                                              # (closed: "“It is I.” He ...": the quote ends it)
                if len(w) == 1 and w.isalpha() and not starts:          # an initial: "J. Seymour"
                    continue
                if lw in ABBR_NUM and c.isdigit():
                    continue
                if NUM_ROMAN_RE.fullmatch(w) and (c.isupper() or c.isdigit()):
                    what = WHAT_RE.search(t, start, before.start(1)) if before else None      # ("Abb. 3." is a number, not an ordinal)
                    said = what and what.group(1).lower().rstrip(".") in ABBR_ALL
                    if not said and not starts:
                        if nextw and nextw.group(1).lower() in MONTHS_DE:
                            continue                                      # a German ordinal: "am 3. Mai"
                        if is_de is None:
                            is_de = german(t)
                        if is_de:
                            continue
        elif not closed and c.isupper() and not starts and ELLIPSIS_RE.fullmatch(stop):
            continue                                                    # an ellipsis that goes on with a name
        spans.append((start, end))
        start = nxt
    if t[start:].strip():
        spans.append((start, tlen))
    return spans


def wide(c):
    return c >= "\u1100" and unicodedata.east_asian_width(c) in "WF"


def spaced(a, b):
    """Two runs of text joined: with a space between, unless either side is Chinese."""
    return not (wide(a) or wide(b))


# ------------------------------------------------------------------ the text of a page
def paragraphs(b, page_xml, W, H):
    """[[{"text", "rects"}]]: a page's paragraphs of sentences, each with a rectangle (as shares of
    the page) round it on each line it is on; from pdftotext's layout (or Vision's, in its shape)."""
    lines = []
    for _, block, _, h, words in b.pdf_lines(page_xml):
        tparts, boxes = [], []                    # a character, a box (None: a space put in)
        last_ch = ""
        lx0 = ly0 = 1e30
        lx1 = ly1 = -1e30
        for t, x0, y0, x1, y1 in words:
            if x0 < lx0:
                lx0 = x0
            if y0 < ly0:
                ly0 = y0
            if x1 > lx1:
                lx1 = x1
            if y1 > ly1:
                ly1 = y1
            if not t:
                continue
            if last_ch and spaced(last_ch, t[0]):
                tparts.append(" ")
                boxes.append(None)
            tparts.append(t)
            last_ch = t[-1]
            lt = len(t)
            if max(t) < "\u1100":                 # fast path: Latin/ASCII runs have uniform character weight
                dx = (x1 - x0) / lt
                x = x0
                for _ in range(lt):
                    nx = x + dx
                    boxes.append((x, y0, nx, y1))
                    x = nx
            else:
                share = [1.0 if wide(c) else .55 for c in t]
                x, scale = x0, (x1 - x0) / sum(share)
                for k in share:
                    nx = x + scale * k
                    boxes.append((x, y0, nx, y1))
                    x = nx
        text = "".join(tparts)
        if text.strip():
            lines.append((block, h, text, boxes, (lx0, ly0, lx1, ly1)))

    def alike(h, k):
        return abs(h - k) <= .22 * (h if h > k else k)
    line_bounds = [(k, r[0], r[2]) for _, k, _, _, r in lines]
    edge_cache = {}
    paras = []
    for i, (block, h, text, boxes, (x0, y0, x1, y1)) in enumerate(lines):
        q = paras[-1] if paras else None
        # (the edge its column's lines run to: those like it, beginning about where it does)
        ekey = (h, x0)
        edge = edge_cache.get(ekey)
        if edge is None:
            lim = 3.0 * h
            edge = max(rx1 for k, rx0, rx1 in line_bounds if alike(h, k) and abs(rx0 - x0) < lim)
            edge_cache[ekey] = edge
        new = q is None or not alike(h, q["h"])
        if not new:
            inset = x0 > q["left"] + 1.3 * h                       # (set in: a new one)
            if block == q["block"]:
                new = inset and bool(LINE_END.search(q["text"]))
            else:
                # (pdftotext parts lines set well apart into blocks of their own, as Chinese is: a line
                # that ran to its column's edge goes on in the one close under it)
                gx0, gy0, gx1, gy1 = q["last"]
                full = gx1 >= q["edge"] - 2.2 * h
                new = inset or not (full and -.5 * h < y0 - gy1 < 1.3 * h and x0 < gx1 and x1 > gx0)
        if new:
            q = {"h": h, "left": x0, "text": "", "chars": []}
            paras.append(q)
        else:
            if x0 < q["left"]:
                q["left"] = x0
            qt = q["text"]
            if qt.endswith("-") and qt[-2:-1].isalpha() and text[:1].islower():
                q["text"], q["chars"] = qt[:-1], q["chars"][:-1]              # a word broken over lines
            elif qt and spaced(qt[-1], text[0]):
                q["text"] = qt + " "
                q["chars"].append(None)
        q["block"], q["h"], q["edge"], q["last"] = block, h, edge, (x0, y0, x1, y1)
        q["text"] += text
        q["chars"].extend((i, box) if box else None for box in boxes)
    # (a sentence that runs on from the foot of one column to the head of the next: one paragraph, for
    # text in a Latin script: the first ran to its column's edge with no stop and the next begins with
    # a small letter; not a list or an index, whose lines end short)
    joined = []
    for q in paras:
        p = joined[-1] if joined else None
        if p and alike(p["h"], q["h"]) and q["text"][:1].islower() and not wide(q["text"][0]) \
                and p["last"][2] >= p["edge"] - 6 * p["h"] and len(p["text"]) > 30 \
                and p["text"] and not PARA_END_RE.search(p["text"]) and not wide(p["text"][-1]):
            p["text"] += " " + q["text"]
            p["chars"].append(None)
            p["chars"].extend(q["chars"])
        else:
            joined.append(q)
    invW, invH = 1.0 / W, 1.0 / H
    out = []
    for q in joined:
        t = q["text"]
        if len(b.CJK_CHAR.findall(t)) > .3 * max(1, len(t) - t.count(" ")):
            spans, s = [], 0
            for m in END_ZH.finditer(t):
                spans.append((s, m.end()))
                s = m.end()
            spans.append((s, len(t)))
        else:
            spans = split_latin(t)
        sents = []
        chars = q["chars"]
        for s, e in spans:
            while s < e and t[s].isspace():
                s += 1
            while e > s and t[e - 1].isspace():
                e -= 1
            sub = t[s:e]
            if not any(c.isalnum() for c in sub):
                continue
            on = {}                               # line -> [x0, y0, x1, y1] (dict preserves insertion order)
            for c in chars[s:e]:
                if c:
                    li, (cx0, cy0, cx1, cy1) = c
                    r = on.get(li)
                    if r is None:
                        on[li] = [cx0, cy0, cx1, cy1]
                    else:
                        if cx0 < r[0]:
                            r[0] = cx0
                        if cy0 < r[1]:
                            r[1] = cy0
                        if cx1 > r[2]:
                            r[2] = cx1
                        if cy1 > r[3]:
                            r[3] = cy1
            rects = [[round(r[0] * invW, 5), round(r[1] * invH, 5), round((r[2] - r[0]) * invW, 5), round((r[3] - r[1]) * invH, 5)]
                     for r in on.values()]
            if rects:
                sents.append({"text": sub, "rects": rects})
        if sents:
            out.append(sents)
    return out


def text_pages(b, pdf, n):
    """{page: (width, height, paragraphs)} of every page of a PDF, in one reading of it."""
    xml = subprocess.run(["pdftotext", "-bbox-layout", pdf, "-"], capture_output=True, text=True,
                         errors="replace", check=True, timeout=900).stdout
    found = PAGE_XML_RE.findall(xml)
    if not found:
        raise RuntimeError("读不出页面")
    out = {}
    for p in range(1, n + 1):
        W, H, inner = found[min(p, len(found)) - 1]
        W, H = float(W), float(H)
        out[p] = (W, H, paragraphs(b, inner, W, H) if p <= len(found) else [])
    return out


# ------------------------------------------------------------------ spreads
def spread(k, n, deck=False):
    """The printed pages of spread k (1...) of a book of n: left and right; the first page alone on
    the right, as a title page is. A deck: its slide k, alone."""
    if deck:
        return (k,)
    return (2 * k - 2 or None, 2 * k - 1 if 2 * k - 1 <= n else None)


SCAN_LETTERS = 20       # letters a page has, on average, below which a PDF is a scan (no text layer: Vision reads it afterwards)
CJK = re.compile(r"[㐀-䶿一-鿿豈-﫿\U00020000-\U0002ffff]")
CJK_EXTRA = 1.5         # a Chinese character says as much as 2.5 letters: this many more are counted for it


def is_scan(letters, n):
    """A PDF of n pages with this many letters in all: a scan, with next to no text of its own?"""
    return letters < SCAN_LETTERS * n


def slide_shaped(sizes):
    """Are the pages of a slide's shape: most of them (4 in 5) landscape, 6:5 or wider, and not large (a scan of a
    landscape book is made at more points a page)? sizes: (width, height) of each page in points."""
    n = len(sizes)
    return bool(n) and sum(w >= 1.2 * h for w, h in sizes) >= .8 * n and sorted(w for w, _ in sizes)[n // 2] <= 2200


def is_deck(sizes, letters, cjk=None):
    """Is this a PDF of slides: pages of a slide's shape (slide_shaped), with few letters to a page (a landscape
    report has screens of them), a Chinese character counted as 2.5 of them. letters: how many letters on each
    page; cjk: how many of those are Chinese characters. Not a scan, whose text is not there to tell it by (a
    landscape scan of a book is not slides; for a scan of slides, ocr_sample reads some pages first). Any number
    of pages, one included."""
    n = len(sizes)
    if not slide_shaped(sizes) or is_scan(sum(letters), n):
        return False
    weight = [a + CJK_EXTRA * c for a, c in zip(letters, cjk or [0] * n)]
    return sorted(weight)[n // 2] <= 1800


def ocr_sample(b, src, n):
    """(letters, cjk) of each of the n pages of a scan, read by Vision from five pages spread through it, the others
    taken to be like the one in the middle of those: what is_deck needs to tell slides from a book. None: not read."""
    if not b.vision_ocr_bin():
        return None
    got = {}
    try:
        for p in sorted({min(n, 1 + (n - 1) * i // 4) for i in range(5)}):
            for pg in b.ocr_words(src, p, p):
                texts = [s["text"] for pa in paragraphs(b, b.ocr_bbox_layout(pg), pg["W"], pg["H"]) for s in pa]
                got[pg["page"]] = (sum(map(len, texts)), sum(len(CJK.findall(t)) for t in texts))
    except Exception:
        return None
    if not got:
        return None
    mid = got[sorted(got, key=lambda p: got[p])[len(got) // 2]]
    pages = [got.get(p, mid) for p in range(1, n + 1)]
    return [x[0] for x in pages], [x[1] for x in pages]


def median_size(sizes):
    """The (width, height) of the page of middle area: the book's page, not its cover's."""
    return sorted(sizes, key=lambda s: s[0] * s[1])[len(sizes) // 2]


def print_id(book_id):
    """The id of the printed edition of a book: the translated edition's with PRINT after it."""
    return book_id if book_id.endswith(PRINT) else book_id + PRINT


def write_spreads(b, book_id, pages, n, ks, deck=False):
    out = os.path.join(b.WEB, "data", book_id)
    os.makedirs(out, exist_ok=True)
    nosync = bool(getattr(b, "_WRITE_SYNC_OPT", False))
    for k in ks:
        ps = spread(k, n, deck)
        W, H = pages[ps[-1] or ps[0]][:2]
        paras = []
        for side, p in enumerate(ps):
            if not p:
                continue
            i = 0
            for pa in pages[p][2]:
                sents = []
                for s in pa:
                    sents.append({"id": "%s%d" % ("lr"[side], i), "en": s["text"], "zh": "", "rects": s["rects"], "side": side})
                    i += 1
                paras.append(sents)
        page = {"kind": "pdf", "schema": SCHEMA, "native": True, "complete": True,
                "width": W, "height": H, "spread": list(ps), "paras": paras, "boxes": []}
        if deck:
            page.update(deck=True, aspect=round(W / H, 4))
        dest = os.path.join(out, "p%03d.json" % k)
        if nosync:
            # derived page files: atomic os.replace without per-page fsync (native.json is synced once done)
            b.write_json_atomic(dest, page, sync=False)
        else:
            b.write_json_atomic(dest, page)


# ------------------------------------------------------------------ an EPUB set as a PDF
PRINT_BASE = ('body { font-family: "Songti SC", "STSong", serif; font-size: 10.5pt; line-height: 1.75; }'
              'h1, h2, h3 { line-height: 1.4; }')
PRINT_PAGE = ('@page { size: 148mm 210mm; margin: 17mm 15mm 19mm;'
              ' @bottom-center { content: counter(page); font: 8.5pt "Songti SC", serif; color: #444; } }'
              'html, body { margin: 0 !important; padding: 0 !important; width: auto !important;'
              ' height: auto !important; background: none !important; }'
              ':root, body, section { writing-mode: horizontal-tb !important; }'
              'section.br-doc { break-before: page; } section.br-doc:first-of-type { break-before: auto; }'
              'img, svg, table { max-width: 100% !important; } img, svg { max-height: 170mm !important; }'
              'h1, h2, h3 { break-after: avoid; } p { orphans: 2; widows: 2; }')


def unzip(z, root):
    """The EPUB's files under root (none outside it)."""
    if sum(i.file_size for i in z.infolist()) > 2 << 30:
        raise RuntimeError("EPUB 解开后太大")
    for info in z.infolist():
        name = posixpath.normpath(info.filename)
        if info.is_dir() or name.startswith("/") or ".." in name.split("/"):
            continue
        dest = os.path.join(root, *name.split("/"))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, "wb") as f:
            f.write(z.read(info))


def one_book(bk):
    """A reflowable EPUB's chapters as one HTML page, at the root of its files: their bodies one
    after another, their style sheets once each, no scripts."""
    css, inline, sections = OrderedDict(), [], []
    for name in bk.spine:
        src = bk.z.read(name).decode("utf-8", "replace")
        d = posixpath.dirname(name)

        def at(url, d=d):                          # a chapter's own address, as seen from the root
            if re.match(r"(?i)^(?:[a-z][a-z0-9+.-]*:|#|/)", url):
                return url
            return posixpath.normpath(posixpath.join(d, url))
        head = re.search(r"<head\b.*?</head>", src, re.S | re.I)
        head = head.group(0) if head else ""
        for tag in re.findall(r"<link\b[^>]*>", head, re.I):
            m = re.search(r"href\s*=\s*([\"'])(.*?)\1", tag)
            if m and re.search(r"stylesheet", tag, re.I):
                css[at(m.group(2))] = 1
        for style in re.findall(r"<style\b[^>]*>(.*?)</style>", head, re.S | re.I):
            if style not in inline:
                inline.append(style)
        m = re.search(r"<body\b([^>]*)>(.*)</body>", src, re.S | re.I)
        attrs, body = (m.group(1), m.group(2)) if m else ("", "")
        body = re.sub(r"<script\b[^>]*/>|<script\b.*?</script>", "", body, flags=re.S | re.I)
        # (XHTML closes any element with "/>"; HTML only the empty ones: the others closed by name)
        body = re.sub(r"<([a-zA-Z][\w:.-]*)((?:\s+[^<>\"'=/\s]+(?:\s*=\s*(?:\"[^\"]*\"|'[^']*'))?)*)\s*/>",
                      lambda m: m.group(0) if m.group(1).lower() in VOID else "<%s%s></%s>" % (m.group(1), m.group(2), m.group(1)), body)
        body = re.sub(r"\b(src|href|xlink:href|poster)\s*=\s*([\"'])(.*?)\2",
                      lambda m: "%s=%s%s%s" % (m.group(1), m.group(2), at(m.group(3)), m.group(2)), body)
        cls = re.search(r"class\s*=\s*([\"'])(.*?)\1", attrs)
        sections.append('<section class="br-doc %s">%s</section>' % (cls.group(2) if cls else "", body))
    return ('<!doctype html><html lang="zh"><head><meta charset="utf-8"><style>%s</style>%s%s<style>%s</style>'
            "</head><body>%s</body></html>") % (
        PRINT_BASE, "".join('<link rel="stylesheet" href="%s">' % html.escape(h) for h in css),
        "".join("<style>%s</style>" % s for s in inline), PRINT_PAGE, "".join(sections))


def epub_to_pdf(b, path, out):
    from faces import Pipe, chrome_path
    exe = chrome_path()
    if not exe:
        raise RuntimeError("需要 Chrome 才能把 EPUB 排成书页")
    bk = b.EpubBook(path, "x")
    work = tempfile.mkdtemp(prefix="bilingual-reader-book-")
    pipe = None
    try:
        root = os.path.join(work, "book")
        unzip(bk.z, root)
        # (no network: what the book points to elsewhere is left out)
        pipe = Pipe(exe, 1, prefix="bilingual-reader-print-", extra=["--host-resolver-rules=MAP * ~NOTFOUND"])
        t = pipe.call("Target.createTarget", {"url": "about:blank"})["targetId"]
        session = pipe.call("Target.attachToTarget", {"targetId": t, "flatten": True})["sessionId"]

        def call(method, params=None, timeout=120):
            return pipe.call(method, params, session, timeout)

        def js(expr):
            return call("Runtime.evaluate", {"expression": expr, "awaitPromise": True, "returnByValue": True}).get("result", {}).get("value")
        call("Emulation.setScriptExecutionDisabled", {"value": True})

        def load(file):
            js("window.brOld = true")
            call("Page.navigate", {"url": "file://" + quote(file)})
            end = time.time() + 180
            while not js("!window.brOld && document.readyState === 'complete'"):
                if time.time() > end:
                    raise RuntimeError("页面载入超时")
                time.sleep(.05)
            js("document.fonts.ready.then(() => 1)")

        def printed(params):
            return base64.b64decode(call("Page.printToPDF", params, 900)["data"])
        tmp = out + ".tmp.pdf"
        os.makedirs(os.path.dirname(out), exist_ok=True)
        if not bk.fixed:
            page = os.path.join(root, "__book.html")
            with open(page, "w", encoding="utf-8") as f:
                f.write(one_book(bk))
            load(page)
            with open(tmp, "wb") as f:
                f.write(printed({"preferCSSPageSize": True, "printBackground": True, "generateDocumentOutline": True}))
        else:
            parts = []
            for i, name in enumerate(bk.spine):
                file = os.path.join(root, *name.split("/"))
                with open(file, encoding="utf-8", errors="replace") as f:
                    vp = re.search(r'content="width=([\d.]+),\s*height=([\d.]+)"', f.read())
                W, H = (float(vp.group(1)), float(vp.group(2))) if vp else (1000.0, 1400.0)
                inch = W / 96 if W / 96 <= 12 else W / 192
                load(file)
                parts.append(os.path.join(work, "%05d.pdf" % i))
                with open(parts[-1], "wb") as f:
                    f.write(printed({"paperWidth": inch, "paperHeight": inch * H / W, "scale": inch * 96 / W,
                                     "marginTop": 0, "marginBottom": 0, "marginLeft": 0, "marginRight": 0,
                                     "printBackground": True, "pageRanges": "1"}))
            if len(parts) == 1:
                shutil.copyfile(parts[0], tmp)
            else:
                subprocess.run(["pdfunite", *parts, tmp], check=True, capture_output=True, timeout=600)
        os.replace(tmp, out)
    finally:
        if pipe:
            pipe.close()
        shutil.rmtree(work, ignore_errors=True)


def title_of(b, path, meta):
    """Its title: as its file says it, unless that is junk (or says nothing in Chinese while the
    file's name does); else the file's name."""
    stem = os.path.splitext(os.path.basename(path))[0]
    stem = re.sub(r"(\s*[(（][^()（）]*\.[a-z]{2,}[^()（）]*[)）])+\s*$", "", stem).strip()    # "(site.xx)" suffixes
    meta = (meta or "").strip()
    junk = len(meta) < 2 or re.match(r"(?i)(untitled|microsoft)", meta) or re.search(r"(?i)\.(docx?|pdf|indd|qxd|html?|pptx?|key|odp|tex)$", meta) \
        or "�" in meta
    if not junk and (b.CJK_CHAR.search(meta) or not b.CJK_CHAR.search(stem)):
        return meta
    return stem


# ------------------------------------------------------------------ the shelf of them
class Shelf:
    """Which books are read as printed, and the one thread that makes them ready. Its queue (todo,
    failed, doing) is asked and changed by the server's request threads, its library thread and this
    thread: all of it is under self.lock, and so is every change of native.json (read, changed, written)."""

    def __init__(self, b, start=True):
        self.b = b                                    # build.py
        self.path = os.path.join(b.WEB, "data", "native.json")
        self.lock = threading.Lock()                  # (never held while a book is made ready, nor while another lock is taken)
        self._cache_lock = threading.Lock()           # (leaf lock for mtime-keyed JSON reads: native.json and notes/native.json)
        self._jcache = {}                             # path -> ((mtime_ns, size, ino), obj)
        self.todo = OrderedDict()                     # fingerprint -> file: to be told, made ready
        self.failed = {}                              # fingerprint -> why it could not be made ready
        self.transient = {}                           # the same for a book in the cloud (a download that did not come: asked for again, not given up)
        self.pdf_flights = Flights()                  # (one printed PDF of an EPUB made at a time, whoever asks)
        self.doing = None
        self.doing_path = None                        # (the file of the book being made ready)
        self.wake = threading.Event()
        if start:
            threading.Thread(target=self.run, daemon=True).start()

    def _read_cached(self, path, default):
        """Read-only JSON cached by (mtime_ns, size, ino); callers must not mutate the returned object."""
        try:
            st = os.stat(path)
            ver = (st.st_mtime_ns, st.st_size, st.st_ino)
        except OSError:
            with self._cache_lock:
                self._jcache.pop(path, None)
            return default
        with self._cache_lock:
            hit = self._jcache.get(path)
            if hit and hit[0] == ver:
                return hit[1]
        data = self.b.read_json(path, None)
        if data is None:
            return default
        with self._cache_lock:
            if len(self._jcache) >= 8 and path not in self._jcache:
                self._jcache.clear()
            self._jcache[path] = (ver, data)
        return data

    def _cache_set(self, path, data):
        try:
            st = os.stat(path)
            ver = (st.st_mtime_ns, st.st_size, st.st_ino)
        except OSError:
            ver = None
        with self._cache_lock:
            if ver is not None:
                self._jcache[path] = (ver, data)
            else:
                self._jcache.pop(path, None)

    def _all_ro(self):
        return self._read_cached(self.path, {})

    def all(self):
        return dict(self._all_ro())

    def put(self, fp, entry):
        with self.lock:
            d = self.all()
            if entry is None:
                d.pop(fp, None)
            else:
                d[fp] = entry
            self.b.write_json_atomic(self.path, d, indent=1)
            self._cache_set(self.path, d)

    def amend(self, fp, **fields):
        """Fields of an entry set (None: taken out) in the entry as it is now: one step, so that what
        another thread changed meanwhile (the file it was moved to) is not written over."""
        with self.lock:
            d = self.all()
            e = d.get(fp)
            if e is None:
                return None
            e = dict(e)
            for k, v in fields.items():
                if v is None:
                    e.pop(k, None)
                else:
                    e[k] = v
            d[fp] = e
            self.b.write_json_atomic(self.path, d, indent=1)
            self._cache_set(self.path, d)
            return e

    @staticmethod
    def current(e):
        """Is this entry as it is made now (its schema, and an id of its own, with PRINT after it)?"""
        return bool(e) and e.get("schema") == SCHEMA and str(e.get("id", "")).endswith(PRINT)

    def ready(self, fp, all_=None):
        e = (self._all_ro() if all_ is None else all_).get(fp)
        return e if self.current(e) and os.path.exists(e["source"]) else None

    @staticmethod
    def rebuildable(e):
        """An entry whose printed PDF (an EPUB's, kept in cache/native/) is gone (the cache was trimmed: tools/library/gc_cache.py)
        while the EPUB is there: its pages, notes and text index are all kept, the PDF is made again when it is asked for."""
        src, origin = (e or {}).get("source"), (e or {}).get("origin")
        return bool(origin and src and src != origin and not os.path.exists(src) and os.path.exists(origin))

    def rebuildable_entry(self, fp, all_=None):
        e = (self._all_ro() if all_ is None else all_).get(fp)
        return e if self.current(e) and self.rebuildable(e) else None

    def books(self, reg=None):
        """Their entries, as books.json has the translated books' (those now read as printed: the
        reader chose it, or none chose and the book was not translated before)."""
        chosen = self._read_cached(self.b.NATIVE_SET, {})
        reg = self._read_cached(self.b.BOOKS, []) if reg is None else reg
        return [e for fp, e in self._all_ro().items()
                if (os.path.exists(e["source"]) or self.rebuildable(e))
                and self.b.native_flag(e.get("origin") or e["source"], fp, chosen=chosen, reg=reg)]

    # ---- the queue
    def want(self, path, fp):
        with self.lock:
            self._want(path, fp)
        self.wake.set()

    def _want(self, path, fp):
        if fp not in self.failed and fp != self.doing and fp not in self.todo:
            self.todo[fp] = path

    def retry(self, path, fp):
        """A book that failed (or not) to be made ready, asked for again."""
        with self.lock:
            self.failed.pop(fp, None)
            self.transient.pop(fp, None)
            self._want(path, fp)
        self.wake.set()

    def want_front(self, path, fp=None):
        """A book the reader has just asked to open: first in the queue, whatever waited before it (retried if it had failed).
        fp None: a stub in the cloud whose content is not known yet; it is told by name and read when its turn comes."""
        key = fp or "?" + path
        with self.lock:
            self.failed.pop(fp, None)
            self.transient.pop(fp, None)
            if key != self.doing:
                self.todo[key] = path
                self.todo.move_to_end(key, last=False)
        self.wake.set()

    def pending(self, fp, path=None):
        """Is the book waiting in the queue, or being made ready now?"""
        with self.lock:
            keys = [k for k in (fp, "?" + path if path else None) if k]
            return any(k == self.doing or k in self.todo for k in keys)

    def why(self, fp):
        """Why it could not be made ready (None: it has not failed)."""
        with self.lock:
            return self.failed.get(fp) or self.transient.get(fp)

    def fail(self, fp, why):
        with self.lock:
            self.failed[fp] = why

    def failures(self):
        with self.lock:
            return set(self.failed)

    def take(self):
        """The next book to make ready, (fingerprint, file), now being done; None: none waits. The one
        step is why a book taken from the queue is never asked for again before it is the one doing."""
        with self.lock:
            if not self.todo:
                return None
            fp, path = self.todo.popitem(last=False)
            self.doing, self.doing_path = fp, path
            return fp, path

    def done(self, fp, why=None, soft=False, key=None):
        """The book is done with (why: it could not be made ready; soft: a cloud book, whose failure is more likely
        the download than the book: asked for again when the reader opens it, not given up for good)."""
        with self.lock:
            if why:
                (self.transient if soft else self.failed)[fp] = why
            if self.doing in (fp, key):
                self.doing = self.doing_path = None

    def busy_paths(self):
        """The files of the books waiting in the queue or being made ready (not to be given back to the cloud meanwhile)."""
        with self.lock:
            return set(self.todo.values()) | ({self.doing_path} if self.doing_path else set())

    def name_to_fp(self, key, path):
        """The content fingerprint of a book asked for by name (read now: a stub is downloaded as it is read); it is
        the one being done from here, and is not done twice if it was asked for by its content as well."""
        fp = self.b.fingerprint(path, fetch=True)
        with self.lock:
            self.todo.pop(fp, None)
            if self.doing == key:
                self.doing = fp
        return fp

    def make_pdf(self, path, fp):
        """An EPUB's printed PDF (cache/native/<fp>.pdf), made unless it is there; the one place it is made, so that two
        who ask at once (the queue, a page asked for) do not write over each other."""
        out = os.path.join(self.b.CACHE_DIR, "native", fp + ".pdf")
        if not os.path.exists(out):
            self.pdf_flights.run(fp, lambda: None if os.path.exists(out) else epub_to_pdf(self.b, path, out))
        return out

    def run(self):
        while True:
            try:
                job = self.take()
                if job:
                    key, path = job
                    fp, why = key, None
                    try:
                        if key.startswith("?"):
                            fp = self.name_to_fp(key, path)
                        e = self.all().get(fp)
                        if self.current(e) and self.rebuildable(e):
                            self.make_pdf(e["origin"], fp)        # (only the printed PDF is gone: all else is kept)
                        elif self.b.native_flag(path, fp) and not self.ready(fp):
                            self.prepare(path, fp)
                    except Exception as e:
                        why = "无法整理：%s" % str(e)[:120]
                        self.b.log("cannot make %s ready to be read as printed: %s" % (path, e))
                    finally:
                        self.done(fp, why, soft=cloud.is_cloudish(path), key=key)
                    continue
                if self.read_scan():                  # (scans' text, between the others)
                    continue
            except Exception as e:
                self.b.log("native books: %s" % e)
                time.sleep(30)
            self.wake.wait(60)
            self.wake.clear()

    def prepare(self, path, fp):
        b = self.b
        epub = path.lower().endswith(".epub")
        src = path
        if epub:
            src = self.make_pdf(path, fp)
        pdf = b.PdfBook(src, "x")
        n = pdf.npages
        if not n:
            raise RuntimeError("没有页面")
        # (its own id, the translated edition's with PRINT after it: the two keep their pages, notes
        # and place side by side, whichever the reader has chosen. An entry made before PRINT was
        # asked for, with the translated edition's own id, gets it now: its printed pages go to the
        # folder of their own, and are taken out of the old one, where they lay over the translation's)
        old = (self.all().get(fp) or {}).get("id")
        book_id = print_id(old or b.book_id_for(path)[0])
        title = title_of(b, path, b.EpubBook(path, "x").meta_title if epub else pdf.meta_title)
        pages = text_pages(b, src, n)
        sizes = [pages[p][:2] for p in range(1, n + 1)]
        texts = [[s["text"] for pa in pages[p][2] for s in pa] for p in range(1, n + 1)]
        letters = [sum(map(len, t)) for t in texts]
        deck = not epub and is_deck(sizes, letters, [sum(len(CJK.findall(x)) for x in t) for t in texts])
        if not epub and not deck and slide_shaped(sizes) and is_scan(sum(letters), n):
            seen = ocr_sample(b, src, n)                  # (landscape, and no text layer: slides or a book? some pages are read to tell)
            deck = bool(seen) and is_deck(sizes, *seen)
        total = n if deck else n // 2 + 1
        write_spreads(b, book_id, pages, n, range(1, total + 1), deck)
        W, H = median_size(sizes)
        entry = {"id": book_id, "title": title, "kind": "pdf", "source": src, "origin": path, "fingerprint": fp,
                 "total": total, "pages": list(range(1, total + 1)), "real": n, "native": True, "schema": SCHEMA,
                 "mm": [round(W / 72 * 25.4, 1), round(H / 72 * 25.4, 1)]}
        if deck:
            entry.update(deck=True, aspect=round(W / H, 4))
        if is_scan(sum(letters), n) and b.vision_ocr_bin():   # a scan: read afterwards
            entry["read"] = 0
        self.put(fp, entry)
        if old and old != book_id:
            self.clear_old(old)
        b.log("%s: ready to be read as printed (%d pages%s)" % (title, n, ", a deck of slides" if deck else ""))

    def clear_old(self, old_id):
        """The pages of an edition read as printed that was kept under the translation's id: the pages
        made here (they say native) taken away, the translation's own left."""
        folder = os.path.join(self.b.WEB, "data", old_id)
        for f in glob.glob(os.path.join(folder, "p[0-9]*.json")):
            if self.b.read_json(f, {}).get("native"):
                try:
                    os.remove(f)
                except OSError:
                    pass
        try:
            os.rmdir(folder)                          # (if nothing else is in it)
        except OSError:
            pass

    def read_scan(self):
        """A few more spreads of a scanned book's text read (Vision); False: none left to read."""
        chosen, reg = self.b.read_json(self.b.NATIVE_SET, {}), self.b.read_json(self.b.BOOKS, [])
        failed = self.failures()
        fp, e = next(((fp, e) for fp, e in self.all().items()           # (not those the reader took for translation)
                      if "read" in e and self.current(e) and fp not in failed and os.path.exists(e["source"])
                      and not cloud.is_dataless(e["source"])      # (a stub: read when it is on the desk, never downloaded for this)
                      and self.b.native_flag(e.get("origin") or e["source"], fp, chosen=chosen, reg=reg)), (None, None))
        if not e or not self.b.vision_ocr_bin():
            return False
        n, k0, deck = e["real"], e["read"] + 1, e.get("deck", False)
        ks = range(k0, min(e["total"], k0 + 3) + 1)
        want = [p for k in ks for p in spread(k, n, deck) if p]
        try:
            pages = {}
            for pg in self.b.ocr_words(e["source"], min(want), max(want)):
                W, H = pg["W"], pg["H"]
                pages[pg["page"]] = (W, H, paragraphs(self.b, self.b.ocr_bbox_layout(pg), W, H))
            write_spreads(self.b, e["id"], pages, n, ks, deck)
        except Exception as x:
            if cloud.is_dataless(e["source"]):                   # (given back to the cloud meanwhile: not the book's fault)
                with self.lock:
                    self.transient[fp] = str(x)
            else:
                self.fail(fp, str(x))
            self.b.log("cannot read the text of %s: %s" % (e["title"], x))
            return True
        self.amend(fp, read=None if ks[-1] >= e["total"] else ks[-1])
        return True
