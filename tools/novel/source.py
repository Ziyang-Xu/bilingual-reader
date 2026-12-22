# -*- coding: utf-8 -*-
"""Read a novel out of its EPUB: one chapter per file, blocks (headings, paragraphs, verse
lines ...), and sentences with ids that stay the same however often it is run.

    block = {"kind": h1|h2|p|verse|item|center|stars|gap, "text", "em": [[a, b]],
             "marks": [[offset, "11"]]  (page numbers of the printed edition),
             "sents": [{"id": "c02.p004.s01", "a", "b"}]}
"""
import posixpath
import re
import zipfile
import xml.etree.ElementTree as ET
from html.parser import HTMLParser

NBSP = " "
SUBSCRIPT = str.maketrans("0123456789", "₀₁₂₃₄₅₆₇₈₉")


def spine(z):
    """The EPUB's files in reading order."""
    opf_path = ET.fromstring(z.read("META-INF/container.xml")).find(".//{*}rootfile").get("full-path")
    opf = ET.fromstring(z.read(opf_path))
    items = {i.get("id"): i.get("href") for i in opf.find("{*}manifest")}
    return [posixpath.join(posixpath.dirname(opf_path), items[r.get("idref")]) for r in opf.find("{*}spine")]


class Blocks(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks, self.cur, self.skip = [], None, 0
        self.stack = []                     # (tag, what it opened)
        self.pending = []                   # page marks met between blocks
        self.marker = ""                    # a list item's number, for its first paragraph
        self.page = None                    # text of the origpage span being read
        self.em_from = []

    # ---- building the current block's text: spaces collapsed, no-break spaces kept
    def put(self, s):
        buf = self.cur["buf"]
        for ch in s:
            if ch in " \t\r\n\f":
                if buf and buf[-1] != " ":
                    buf.append(" ")
            else:
                buf.append(ch)

    def open(self, kind):
        self.close_block()
        self.cur = {"kind": kind, "buf": [], "em": [], "marks": [(0, n) for n in self.pending]}
        self.pending = []
        if self.marker and kind == "item":
            self.put(self.marker + " ")
            self.marker = ""

    def close_block(self):
        b, self.cur = self.cur, None
        if not b:
            return
        text = "".join(b.pop("buf")).rstrip(" " + NBSP)
        b["text"] = text
        n = len(text)
        b["em"] = [[a, min(e, n)] for a, e in b["em"] if a < min(e, n)]
        b["marks"] = [[min(o, n), p] for o, p in b["marks"]]
        if text:
            self.blocks.append(b)
        else:
            self.pending += [p for _, p in b["marks"]]

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        cls = (a.get("class") or "").split()
        if tag in ("br", "img", "hr", "meta", "link"):
            if tag == "br" and self.cur:
                self.put(" ")
            return
        did = None
        if tag in ("head", "style", "script"):
            self.skip += 1
            did = "skip"
        elif tag in ("h1", "h2", "h3"):
            self.open("h1" if tag == "h1" else "h2")
            did = "block"
        elif tag == "p":
            kind = ("verse" if "vers" in cls else "gap" if "leerzeile" in cls else
                    "center" if "aligncenter" in cls else
                    "item" if any(t == "li" for t, _ in self.stack) else "p")
            if kind == "gap":
                self.close_block()
                self.blocks.append({"kind": "gap", "text": "", "em": [], "marks": []})
                did = "gap"
            else:
                self.open(kind)
                did = "block"
        elif tag == "div" and "u-zwischen" in cls:
            self.open("stars")
            did = "block"
        elif tag == "span" and "origpage" in cls:
            self.page, did = "", "page"
        elif tag == "span" and "le-zaehler" in cls:
            self.close_block()
            did = "marker"
        elif tag in ("em", "i"):
            if self.cur:
                self.em_from.append(len(self.cur["buf"]))
                did = "em"
        elif tag == "sub":
            did = "sub"
        self.stack.append((tag, did))

    def handle_endtag(self, tag):
        if not any(t == tag for t, _ in self.stack):
            return
        while self.stack:
            t, did = self.stack.pop()
            if did == "skip":
                self.skip -= 1
            elif did == "block":
                self.close_block()
            elif did == "page":
                n = re.sub(r"\D", "", self.page or "")
                self.page = None
                if n:
                    if self.cur:
                        self.cur["marks"].append((len(self.cur["buf"]), n))
                    else:
                        self.pending.append(n)
            elif did == "em" and self.cur and self.em_from:
                self.cur["em"].append([self.em_from.pop(), len(self.cur["buf"])])
            if t == tag:
                break

    def handle_data(self, d):
        if self.skip:
            return
        if self.page is not None:
            self.page += d
            return
        if any(did == "marker" for _, did in self.stack):
            self.marker += d.strip()
            return
        if any(did == "sub" for _, did in self.stack):
            d = d.translate(SUBSCRIPT)
        if self.cur:
            self.put(d)


# ---------------------------------------------------------------- German sentences
# words whose full stop does not end a sentence (z. B., d. h., u. a., Dr., Nr. ...)
ABBR = set("""z b d h u a s o v i dr prof hr hrn fr frl st nr bzw usw etc vgl ca geb gest sen jun
mr mrs mme mlle ph sog evtl ggf bes allg hl kgl kaiserl königl med phil jur chem phys math var spp
mm cm km kg gr pfd std min sek jh ev kath dipl ing lt gen""".split())
MONTHS = ("Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September",
          "Oktober", "November", "Dezember", "Jänner")
# "am 3. Tage", "im 2. Stock": a number after one of these is an ordinal
BEFORE_ORDINAL = set("""am an der den dem des die das ein eine einem einen einer eines im vom zum zur
beim ab bis seit sein seine seinem seinen seiner ihr ihre ihrem ihren ihrer jeden jedem jede jedes
jeder in""".split())
END = re.compile(r"(?:\.\.\.|[.!?…])[.!?…]*[«‹”\"'’)\]]*")
OPENERS = "»›„“\"'(["


def split_de(text):
    """(start, end) of the sentences of a German paragraph."""
    spans, start = [], 0
    for m in END.finditer(text):
        end = m.end()
        j = end
        while j < len(text) and text[j] in " " + NBSP:
            j += 1
        if j >= len(text):
            break
        if j == end:
            continue
        k = j
        if text[k] in "–—":                     # "Wiedersehen. – Er ging."
            k += 1
            while k < len(text) and text[k] in " " + NBSP:
                k += 1
            if k >= len(text):
                break
        c = text[k]
        if not (c.isupper() or c.isdigit() or c in OPENERS):
            continue
        if m.group(0) == ".":
            before = re.search(r"([^\W_]+)$", text[:m.start()])
            word = before.group(1) if before else ""
            if word.lower() in ABBR or (len(word) == 1 and word.isupper()):   # (A. K. Ferge)
                continue
            if word.isdigit() and len(word) <= 3:
                prev = re.search(r"([^\W\d_]+)\W+\d+$", text[:m.start()])
                nxt = re.match(r"[^\W\d_]+", text[k:])
                if (prev and prev.group(1).lower() in BEFORE_ORDINAL) or (nxt and nxt.group(0) in MONTHS):
                    continue
        spans.append((start, end))
        start = j
    if start < len(text):
        spans.append((start, len(text)))
    out = []                                    # nothing but punctuation: part of its neighbour
    for a, b in spans:
        if out and not re.search(r"[^\W_]", text[a:b]):
            out[-1] = (out[-1][0], b)
        else:
            out.append((a, b))
    return out


def read(path, first, last):
    """The novel: the spine's files from `first` to `last` (file names), a chapter each."""
    with zipfile.ZipFile(path) as z:
        files = spine(z)
        names = [posixpath.basename(f) for f in files]
        files = files[names.index(first):names.index(last) + 1]
        chapters, kapitel = [], ""
        for n, f in enumerate(files, 1):
            p = Blocks()
            p.feed(z.read(f).decode("utf-8", "replace"))
            p.close()
            p.close_block()
            cid = "c%02d" % n
            blocks = p.blocks
            heads = [b["text"] for b in blocks if b["kind"] in ("h1", "h2")]
            h1 = next((b["text"] for b in blocks if b["kind"] == "h1"), None)
            if h1:
                kapitel = h1
            k = 0
            for b in blocks:
                b["sents"] = []
                if b["kind"] in ("gap", "stars"):
                    continue
                k += 1
                spans = [(0, len(b["text"]))] if b["kind"] in ("h1", "h2", "verse", "center") else split_de(b["text"])
                b["sents"] = [{"id": "%s.p%03d.s%02d" % (cid, k, i + 1), "a": a, "b": e}
                              for i, (a, e) in enumerate(spans)]
            words = sum(len(b["text"].split()) for b in blocks if b["sents"])
            chapters.append({"id": cid, "file": posixpath.basename(f), "kapitel": kapitel,
                             "title": heads[-1] if heads else kapitel, "words": words, "blocks": blocks})
        return chapters


# a word, as the reader points at it and the alignment numbers it ("Davos-Platz", "ist’s" are one)
TOKEN = re.compile(r"[^\W_]+(?:[’'\-][^\W_]+)*")


def tokens(block, s):
    """Where the words of a sentence lie in its block's text: [(a, b)]."""
    return [m.span() for m in TOKEN.finditer(block["text"], s["a"], s["b"])]


def marked(block, s):
    """A sentence's text for the translator: plain spaces, *emphasis* marked."""
    a, b, t = s["a"], s["b"], block["text"]
    cuts = []
    for x, y in block["em"]:
        x, y = max(x, a), min(y, b)
        if x < y:
            while x < y and t[x] in " " + NBSP:
                x += 1
            while y > x and t[y - 1] in " " + NBSP:
                y -= 1
            if x < y:
                cuts.append((x, y))
    out, k = [], a
    for x, y in sorted(cuts):
        out += [t[k:x], "*", t[x:y], "*"]
        k = y
    out.append(t[k:b])
    return "".join(out).replace(NBSP, " ")
