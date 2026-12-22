# -*- coding: utf-8 -*-
"""Set a novel in pages of its own and put it into the reader.

The pages depend on the original alone, so their numbers never change while the translation
grows (notes, bookmarks and the place stay put). A page breaks only between sentences. The
pages are written once, as a fixed-layout EPUB (novels/NAME/reader/); a page appears in the
reader (web/data/ID/pNNN.json) once all its sentences are translated.
"""
import hashlib
import html
import io
import itertools
import json
import os
import re
import subprocess
import sys
import zipfile

from PIL import ImageFont

import align
import source

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.append(ROOT)
import build   # noqa: E402  (fingerprint, atomic JSON)

W, H = 1200, 1700
LEFT, WIDTH = 140, 920
TOP, BOTTOM = 190, 1558
SIZE, LH, INDENT = 30, 46, 46
STYLES = {"p": (30, 46, False), "h1": (44, 70, False), "h2": (32, 52, True)}      # size, line, italic
FONTS = "/System/Library/Fonts/Supplemental/"
SCHEMA = build.SCHEMA

CSS = """html,body{margin:0;padding:0;width:%(w)dpx;height:%(h)dpx}
body{color:#201c17;font:%(s)dpx Georgia,serif;font-kerning:none;font-variant-ligatures:none;text-rendering:geometricPrecision}
div{position:absolute;margin:0;padding:0;white-space:pre;line-height:%(lh)dpx}
#TextContainer{position:static}
i{font-style:italic}
.h1{font-size:44px;line-height:70px}
.h2{font-size:32px;line-height:52px;font-style:italic}
.rh,.pn{font-size:21px;line-height:30px;color:#756a5c;font-style:italic}
.pn{font-style:normal}
.op{font-size:18px;line-height:%(lh)dpx;color:#a09483}
.rule{height:1px;background:#8d7f6a}""" % {"w": W, "h": H, "s": SIZE, "lh": LH}


_NONSPACE_RE = re.compile(r"[^ ]+")
_HYPHEN_DASH_RE = re.compile(r"-(?=\w{2})")
_LONG_WORD_RE = re.compile(r"[^\W\d_]{5,}")
_EM_SPACE_RE = re.compile(r"(?<=[\u3000-\u9fff\uff00-\uffef“”]) +(?=\*)|(?<=\*) +(?=[\u3000-\u9fff\uff00-\uffef“”])")


class Measure:
    """Advance widths, glyph by glyph (the pages are set without kerning or ligatures)."""

    def __init__(self):
        self.fonts = {False: ImageFont.truetype(FONTS + "Georgia.ttf", 1000),
                      True: ImageFont.truetype(FONTS + "Georgia Italic.ttf", 1000)}
        self.adv = {False: {}, True: {}}
        self.adv64 = {False: {}, True: {}}

    def __call__(self, text, size, italic=False):
        adv, adv64, font, total = self.adv[italic], self.adv64[italic], self.fonts[italic], 0.0
        for c in text:
            w = adv.get(c)
            if w is None:
                w = adv[c] = font.getlength(c)
                w64 = w * 64.0
                adv64[c] = int(w64) if w64 == int(w64) else None
            total += w
        return total * size / 1000

    def _ensure64(self, chars, italic):
        adv, adv64, font = self.adv[italic], self.adv64[italic], self.fonts[italic]
        for c in chars:
            if c not in adv64:
                w = adv.get(c)
                if w is None:
                    w = adv[c] = font.getlength(c)
                v = w * 64.0
                iv = int(v)
                if v != iv:
                    return False
                adv64[c] = iv
        return True

    def prefix64(self, block, italic=False):
        """Exact 1/64-px integer prefix sums for block text (handling italic emphasis spans), built in C via map+accumulate."""
        t = block["text"]
        n = len(t)
        em = block["em"]
        if not em:
            adv64 = self.adv64[italic]
            try:
                return list(itertools.accumulate(map(adv64.__getitem__, t), initial=0))
            except KeyError:
                if not self._ensure64(set(t), italic):
                    return None
                return list(itertools.accumulate(map(adv64.__getitem__, t), initial=0))
        adv64_n, adv64_i = self.adv64[italic], self.adv64[not italic]
        iters = []
        k = 0
        for x, y in em:
            if x < k:
                x = k
            if y > n:
                y = n
            if x < y:
                if k < x:
                    iters.append((t[k:x], False))
                iters.append((t[x:y], True))
                k = y
        if k < n:
            iters.append((t[k:n], False))
        try:
            chain = itertools.chain.from_iterable(
                map((adv64_i if flip else adv64_n).__getitem__, seg) for seg, flip in iters)
            return list(itertools.accumulate(chain, initial=0))
        except KeyError:
            for seg, flip in iters:
                if not self._ensure64(set(seg), (not italic) if flip else italic):
                    return None
            chain = itertools.chain.from_iterable(
                map((adv64_i if flip else adv64_n).__getitem__, seg) for seg, flip in iters)
            return list(itertools.accumulate(chain, initial=0))


def hyphen_points(book, folder):
    """{word: [offsets]} for every long word of the book, from macOS's German dictionary."""
    words = sorted({w for c in book["chapters"] for b in c["blocks"] for w in _LONG_WORD_RE.findall(b["text"])})
    cache = os.path.join(folder, "hyphen.json")
    have = build.read_json(cache, {})
    new = [w for w in words if w not in have]
    if new:
        r = subprocess.run(["swift", os.path.join(HERE, "hyphen.swift"), "de_DE"], input="\n".join(new) + "\n",
                           capture_output=True, text=True, encoding="utf-8", timeout=600)
        lines = r.stdout.split("\n")[:len(new)]
        if r.returncode or len(lines) < len(new):
            raise RuntimeError("hyphen.swift: " + r.stderr[:300])
        for w, line in zip(new, lines):
            have[w] = [int(x) for x in line.split(",") if x and 2 <= int(x) <= len(w) - 3]
        build.write_json_atomic(cache, have)
    return have


class Setter:
    def __init__(self, hyphens):
        self.measure, self.hyphens = Measure(), hyphens
        self._blk_key = None
        self._blk_ps = None

    def _prefix(self, block, italic):
        key = (id(block), italic)
        if self._blk_key != key:
            self._blk_key = key
            self._blk_ps = self.measure.prefix64(block, italic)
        return self._blk_ps

    def width(self, block, a, b, size, italic):
        """Width of block text [a, b), its emphasis in italics."""
        ps = self._prefix(block, italic)
        if ps is not None:
            em = block["em"]
            if not em:
                return ((ps[b] - ps[a]) / 64.0) * size / 1000
            total, k = 0.0, a
            for x, y in em:
                if x < k:
                    x = k
                if y > b:
                    y = b
                if x < y:
                    total += ((ps[x] - ps[k]) / 64.0) * size / 1000 + ((ps[y] - ps[x]) / 64.0) * size / 1000
                    k = y
            return total + ((ps[b] - ps[k]) / 64.0) * size / 1000
        t, total, k = block["text"], 0.0, a
        for x, y in block["em"]:
            x, y = max(x, k), min(y, b)
            if x < y:
                total += self.measure(t[k:x], size, italic) + self.measure(t[x:y], size, not italic)
                k = y
        return total + self.measure(t[k:b], size, italic)

    def breaks(self, token, at):
        """Where a token may be divided: (offset in the block, whether a hyphen is added)."""
        out = [(at + m.end(), False) for m in _HYPHEN_DASH_RE.finditer(token)]
        hyphens = self.hyphens
        for m in _LONG_WORD_RE.finditer(token):
            pts = hyphens.get(m.group(0))
            if pts:
                base = at + m.start()
                out.extend((base + p, True) for p in pts)
        if len(out) > 1:
            out.sort()
        return out

    def lines(self, block, start, end, size, italic, indent, rest=0, justify=True, limit=None):
        """Lines of block text [start, end): [{"a", "b", "x", "hyphen", "gap"}]. `indent` is the
        first line's, `rest` every line's."""
        t, out = block["text"], []
        ps = self._prefix(block, italic)
        fast = ps is not None and not block["em"]
        dash = self.measure("-", size, italic)
        la = lb = start
        x, avail = rest + indent, WIDTH - rest - indent
        nbsp = source.NBSP
        has_nbsp = nbsp in t
        count = t.count

        for m in _NONSPACE_RE.finditer(t, start, end):
            ta, tb = m.start(), m.end()
            while (((ps[tb] - ps[la]) / 64.0) * size / 1000 if fast else self.width(block, la, tb, size, italic)) > avail:
                cut = None
                # a word is divided only if moving it whole would open the spaces too wide
                gaps = count(" ", la, lb) + (count(nbsp, la, lb) if has_nbsp else 0)
                w_lb = ((ps[lb] - ps[la]) / 64.0) * size / 1000 if fast else self.width(block, la, lb, size, italic)
                loose = not gaps or not justify or (avail - w_lb) / gaps > 5.5
                if loose:
                    for p, add in self.breaks(t[ta:tb], ta):
                        if p > la:
                            wp = ((ps[p] - ps[la]) / 64.0) * size / 1000 if fast else self.width(block, la, p, size, italic)
                            if wp + (dash if add else 0) <= avail:
                                cut = (p, add)
                if cut:
                    out.append({"a": la, "b": cut[0], "x": x, "avail": avail, "hyphen": cut[1]})
                    la = ta = lb = cut[0]
                elif lb > la:
                    out.append({"a": la, "b": lb, "x": x, "avail": avail, "hyphen": False})
                    la = lb = ta
                else:
                    break                                   # one word wider than the line
                x, avail = rest, WIDTH - rest
                if limit is not None and len(out) > limit:
                    return out
            lb = tb
        if lb > la:
            out.append({"a": la, "b": lb, "x": x, "avail": avail, "hyphen": False})
            if limit is not None and len(out) > limit:
                return out
        last_i = len(out) - 1
        for i, ln in enumerate(out):
            ln["gap"] = 0
            a, b = ln["a"], ln["b"]
            gaps = count(" ", a, b) + (count(nbsp, a, b) if has_nbsp else 0)
            if justify and i < last_i and gaps:
                w_ln = ((ps[b] - ps[a]) / 64.0) * size / 1000 if fast else self.width(block, a, b, size, italic)
                spare = ln["avail"] - w_ln
                if ln["hyphen"]:
                    spare -= dash
                ln["gap"] = max(0, int(min(spare / gaps, 18) * 100) / 100)
        return out


class Page:
    def __init__(self, chapter):
        self.chapter, self.y = chapter, TOP
        self.lines, self.deco, self.paras = [], [], []
        self.opening = False


def paginate(book, setter):
    pages = []
    for chapter in book["chapters"]:
        page = Page(chapter)

        def turn():
            nonlocal page
            if page.lines:
                pages.append(page)
                page = Page(chapter)

        def put(block, ln, size, lh, italic, cls, x=None):
            """One line on the page, with the printed edition's page numbers beside it."""
            ln = dict(ln, y=page.y, block=block, size=size, italic=italic, cls=cls)
            if x is not None:
                ln["x"] = x
            text = block["text"]
            for off, n in block["marks"]:
                if (ln["a"] <= off < ln["b"] or (off == ln["a"] - 1 and text[off] == " ")
                        or (off >= len(text) and ln["b"] == len(text))):
                    page.deco.append('<div class="op" style="left:%dpx;top:%dpx">%s</div>'
                                     % (LEFT + WIDTH + 38, page.y + (lh - LH) // 2, n))
            page.lines.append(ln)
            page.y += lh
            return len(page.lines) - 1

        before = "h1"                                   # the kind of the block above
        for block in chapter["blocks"]:
            kind, last = block["kind"], before
            before = kind
            if kind == "gap":
                if page.lines:
                    page.y += LH
                continue
            if kind == "stars":
                if page.y + 3 * LH > BOTTOM:
                    turn()
                w = setter.measure("* * *", SIZE)
                page.y += LH // 2
                page.deco.append('<div style="left:%dpx;top:%dpx">* * *</div>' % (LEFT + (WIDTH - w) / 2, page.y))
                page.y += LH * 3 // 2
                continue
            sents = block["sents"]
            if kind in ("h1", "h2", "center"):
                size, lh, italic = STYLES["p" if kind == "center" else kind]
                lines = setter.lines(block, 0, len(block["text"]), size, italic, 0, justify=False)
                if page.y + lh * len(lines) + 4 * LH > BOTTOM:
                    turn()
                if not page.lines:
                    page.opening = True
                    page.y += LH * (2 if kind == "h1" else 1)
                placed = []
                for ln in lines:
                    x = (WIDTH - setter.width(block, ln["a"], ln["b"], size, italic)) / 2
                    placed.append(put(block, ln, size, lh, italic, "" if kind == "center" else kind, x))
                if kind != "center":
                    if kind == "h1":
                        page.deco.append('<div class="rule" style="left:%dpx;top:%dpx;width:96px"></div>'
                                         % (LEFT + WIDTH // 2 - 48, page.y + 10))
                    page.y += LH
                page.paras.append({"block": block, "sents": sents, "lines": placed})
                continue
            # running text: as many whole sentences as the page has room for, line by line
            verse, item = kind == "verse", kind == "item"
            rest = 90 if verse else 52 if item else 0
            i = 0
            while i < len(sents):
                a = sents[i]["a"]
                # (a new paragraph is indented, unless it opens a section)
                indent = INDENT if kind == "p" and i == 0 and last not in ("h1", "h2", "gap", "stars") else 0
                if item and i == 0:
                    indent = -rest
                room = max(0, (BOTTOM - page.y) // LH)
                if room == 0 and page.lines:
                    turn()
                    continue
                lines = setter.lines(block, a, len(block["text"]), SIZE, False, indent, rest, justify=not verse, limit=room)
                j = len(sents) - 1
                if len(lines) > room:
                    j = i - 1
                    q = 0
                    n_lines = len(lines)
                    for k in range(i, len(sents)):
                        sb = sents[k]["b"]
                        while q < n_lines and lines[q]["b"] < sb:
                            q += 1
                        if q + 1 > room:
                            break
                        j = k
                    if j < i:
                        if page.lines:
                            turn()
                            continue
                        j = i                                   # longer than a page: let it run on
                    lines = setter.lines(block, a, sents[j]["b"], SIZE, False, indent, rest, justify=not verse)
                placed = [put(block, ln, SIZE, LH, False, "") for ln in lines]
                page.paras.append({"block": block, "sents": sents[i:j + 1], "lines": placed})
                i = j + 1
                if i < len(sents):
                    turn()
        turn()
    return pages


def xhtml(book, pages, n):
    page = pages[n - 1]
    rows = []
    for ln in page.lines:
        block, a, b = ln["block"], ln["a"], ln["b"]
        t, parts, k = block["text"], [], a
        for x, y in block["em"]:
            x, y = max(x, k), min(y, b)
            if x < y:
                parts += [html.escape(t[k:x], quote=False), "<i>", html.escape(t[x:y], quote=False), "</i>"]
                k = y
        parts.append(html.escape(t[k:b], quote=False) + ("-" if ln["hyphen"] else ""))
        style = "left:%.2fpx;top:%dpx" % (LEFT + ln["x"], ln["y"])
        if ln["gap"]:
            style += ";word-spacing:%.2fpx" % ln["gap"]
        rows.append('<div%s style="%s">%s</div>' % (' class="%s"' % ln["cls"] if ln["cls"] else "", style, "".join(parts)))
    deco = list(page.deco)
    if not page.opening:
        deco.append('<div class="rh" style="left:%dpx;top:104px">%s</div>' % (LEFT, html.escape(book["title"])))
        deco.append('<div class="rh" style="right:%dpx;top:104px">%s</div>'
                    % (W - LEFT - WIDTH, html.escape(page.chapter["title"])))
    deco.append('<div class="pn" style="left:0;width:%dpx;text-align:center;top:1608px">%d</div>' % (W, n))
    return ('<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" lang="de">'
            '<head><meta name="viewport" content="width=%d, height=%d"/><title>%d</title><style>%s</style></head>'
            '<body>%s<div id="TextContainer">%s</div></body></html>' % (W, H, n, CSS, "".join(deco), "".join(rows)))


def toc(book, pages, headings):
    """Kapitel, and the sections under them, with the pages they begin on."""
    def label(de):
        zh = headings.get(de)
        return html.escape("%s  %s" % (zh, de) if zh else de, quote=False)

    tree = []                                       # [title, page, [sections]]
    for n, page in enumerate(pages, 1):
        for para in page.paras:
            kind, text = para["block"]["kind"], para["block"]["text"]
            if kind == "h1" or (kind == "h2" and not tree):
                tree.append([label(text), n, []])
            elif kind == "h2":
                tree[-1][2].append((label(text), n))
    def li(title, n, subs=()):
        inner = "<ol>%s</ol>" % "".join(li(t, m) for t, m in subs) if subs else ""
        return '<li><a href="p%04d.xhtml">%s</a>%s</li>' % (n, title, inner)
    return ('<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" '
            'xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>%s</ol></nav></body></html>'
            % "".join(li(*e) for e in tree))


def make_epub(folder, name, book, pages, headings):
    """The pages as an EPUB; named by what is in it, so a changed setting is a new file."""
    docs = [("OEBPS/p%04d.xhtml" % n, xhtml(book, pages, n)) for n in range(1, len(pages) + 1)]
    nav = toc(book, pages, headings)
    h = hashlib.sha1(nav.encode())
    for _, x in docs:
        h.update(x.encode())
    path = os.path.join(folder, "reader", "%s-%s.epub" % (name, h.hexdigest()[:8]))
    if os.path.exists(path):
        return path
    items = "".join('<item id="p%d" href="p%04d.xhtml" media-type="application/xhtml+xml"/>' % (n, n)
                    for n in range(1, len(pages) + 1))
    refs = "".join('<itemref idref="p%d"/>' % n for n in range(1, len(pages) + 1))
    opf = ('<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="u">'
           '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="u">%s</dc:identifier>'
           '<dc:title>%s</dc:title><dc:creator>%s</dc:creator><dc:language>de</dc:language>'
           '<meta property="rendition:layout">pre-paginated</meta></metadata><manifest>'
           '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>%s</manifest>'
           '<spine>%s</spine></package>' % (name, html.escape(book["title"]), html.escape(book["author"]), items, refs))
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        def add(arc, data, how=zipfile.ZIP_DEFLATED):
            info = zipfile.ZipInfo(arc, (2020, 1, 1, 0, 0, 0))
            info.compress_type = how
            z.writestr(info, data)
        add("mimetype", "application/epub+zip", zipfile.ZIP_STORED)
        add("META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" '
            'xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" '
            'media-type="application/oebps-package+xml"/></rootfiles></container>')
        add("OEBPS/content.opf", opf)
        add("OEBPS/nav.xhtml", nav)
        for arc, x in docs:
            add(arc, x)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".tmp", "wb") as f:
        f.write(buf.getvalue())
    os.replace(path + ".tmp", path)
    return path


def emphasis(zh):
    """"他的 *故事*" -> the text without the marks, and where it was marked (in the browser's
    UTF-16 offsets)."""
    zh = _EM_SPACE_RE.sub("", zh)
    parts = zh.split("*")
    if len(parts) % 2 == 0:                          # an odd mark: not trusted
        return zh.replace("*", ""), []
    clean, spans, at = "", [], 0
    for i, p in enumerate(parts):
        n = len(p.encode("utf-16-le")) // 2
        if i % 2 and p:
            spans.append([at, at + n])
        at += n
        clean += p
    return clean, spans


def on_lines(page, para, a, b, end_of=None):
    """Block text [a, b) as [line, start, end] on the page's lines (with the hyphen where `end_of`,
    the end of the whole word or sentence, lies further on)."""
    segs = []
    for i in para["lines"]:
        ln = page.lines[i]
        x, y = max(a, ln["a"]), min(b, ln["b"])
        if x < y:
            segs.append([i, x - ln["a"], y - ln["a"] + (1 if ln["hyphen"] and (end_of or b) > ln["b"] else 0)])
    return segs


def page_json(book_id, n, page, zh, aligned=None):
    """The reader's data for one page, or None while a sentence of it has no translation.
    A sentence's words ("w": [[line pieces, lemma]]) and what lights together ("g": see
    align.groups) go with it; words are listed even where no alignment is known."""
    paras = []
    for para in page.paras:
        block, out = para["block"], []
        for s in para["sents"]:
            text = zh.get(s["id"], "").strip()
            if not text:
                return None
            segs = on_lines(page, para, s["a"], s["b"])
            clean, em = emphasis(text)
            e = {"id": s["id"], "en": block["text"][s["a"]:s["b"]].replace(source.NBSP, " "), "zh": clean, "segs": segs}
            words, known = source.tokens(block, s), (aligned or {}).get(s["id"], {})
            if words:
                base = align.lemmas(known.get("l", ""), len(words))
                e["w"] = [{"s": on_lines(page, para, a, b), **({"l": base[k]} if k in base else {}),
                           "t": block["text"][a:b]} for k, (a, b) in enumerate(words)]
                g = align.groups(known.get("a", ""), clean, len(words))
                if g:
                    e["g"] = g
            if em:
                e["em"] = em
            if block["kind"] in ("h1", "h2"):
                e["h"] = 1
            if block["kind"] == "verse":
                e["nl"] = 1
            out.append(e)
        paras.append(out)
    return {"kind": "epub", "schema": SCHEMA, "width": W, "height": H,
            "xhtml": "data/%s/book/OEBPS/p%04d.xhtml" % (book_id, n), "paras": paras, "complete": True}


def publish(folder, book, zh, bible, web, say, aligned=None):
    name, src = os.path.basename(folder), book["source"]
    fp = build.fingerprint(src, fetch=True)       # (a book being published: wanted, a stub in the cloud is fetched)
    book_id = "%s-%s" % (name, fp[:6])
    pages = paginate(book, Setter(hyphen_points(book, folder)))
    headings = {h["de"]: h["zh"] for h in bible.get("headings", [])}
    epub = make_epub(folder, name, book, pages, headings)
    data = os.path.join(web, "data", book_id)
    os.makedirs(data, exist_ok=True)
    done = []
    for n, page in enumerate(pages, 1):
        path = os.path.join(data, "p%03d.json" % n)
        obj = page_json(book_id, n, page, zh, aligned)
        if obj is None:
            if os.path.exists(path):
                os.remove(path)
            continue
        done.append(n)
        if build.read_json(path, None) != obj:
            build.write_json_atomic(path, obj)
    books_path = os.path.join(web, "data", "books.json")
    books = build.read_json(books_path, None)
    if books is None and os.path.exists(books_path):
        raise RuntimeError("books.json 读不出来，不改它")
    old = next((b for b in books or [] if b["id"] == book_id), {})
    entry = dict(old, id=book_id, title=book["title"] + " (EPUB)", kind="epub", source=epub, total=len(pages),
                 pages=done, fingerprint=fp, novel=name)
    build.write_json_atomic(books_path, [b for b in books or [] if b["id"] != book_id] + [entry], indent=1)
    home = os.path.dirname(os.path.abspath(web))
    titles_path = os.path.join(home, "notes", "titles.json")          # 书名的中文，同 build.py
    titles = build.read_json(titles_path, None if os.path.exists(titles_path) else {})
    if titles is not None and book["title"] not in titles:
        titles[book["title"]] = book["title_zh"]
        build.write_json_atomic(titles_path, titles, indent=1)
    skipped_path = os.path.join(home, "cache", "skipped.json")        # (once passed over as reflowable)
    skipped = build.read_json(skipped_path, {})
    if skipped.pop(os.path.abspath(src), None) is not None:
        build.write_json_atomic(skipped_path, skipped, indent=1)
    say("进阅读器：%s，全书 %d 页，已译 %d 页" % (book_id, len(pages), len(done)))
    return book_id, done
