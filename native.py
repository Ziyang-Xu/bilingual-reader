"""Books read as printed (no translation): made ready for the reader, by the server (serve.py).

A Chinese book, or one set so by hand (build.native_flag), is shown as printed, two of its pages
to a spread, as an open book shows them. For the reader each spread is a page: web/data/<id>/
pNNN.json has the numbers of its two printed pages ("spread": [left, right]; null: a blank leaf,
as before a title page) and their sentences with where they stand (to point at, mark, search),
from the PDF's own text; a scan's is read by macOS Vision afterwards, a few pages at a time. An
EPUB is first set as a PDF by a headless Chrome (cache/native/): a reflowable one its chapters one
after another on pages of A5, numbered; a fixed-layout one its pages as they are.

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

SCHEMA = 1              # bump when what is made here changes: the books are made ready anew
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
# (the end of a sentence in Chinese: its stop, and what closes after it)
END_ZH = re.compile(r"(?:[。！？；!?]|……|…)+[”’」』）\)】》〉\"'\]]*")
LINE_END = re.compile(r"[。！？!?…:：][”’」』）\)】》〉\"']*$")


def wide(c):
    return unicodedata.east_asian_width(c) in "WF"


def spaced(a, b):
    """Two runs of text joined: with a space between, unless either side is Chinese."""
    return not (wide(a) or wide(b))


# ------------------------------------------------------------------ the text of a page
def paragraphs(b, page_xml, W, H):
    """[[{"text", "rects"}]]: a page's paragraphs of sentences, each with a rectangle (as shares of
    the page) round it on each line it is on; from pdftotext's layout (or Vision's, in its shape)."""
    lines = []
    for _, block, _, h, words in b.pdf_lines(page_xml):
        text, boxes = "", []                      # a character, a box (None: a space put in)
        for t, x0, y0, x1, y1 in words:
            if not t:
                continue
            if text and spaced(text[-1], t[0]):
                text += " "
                boxes.append(None)
            share = [1.0 if wide(c) else .55 for c in t]
            x, total = x0, sum(share)
            for c, k in zip(t, share):
                nx = x + (x1 - x0) * k / total
                text += c
                boxes.append((x, y0, nx, y1))
                x = nx
        if text.strip():
            lines.append((block, h, text, boxes, [f(w[i] for w in words) for f, i in ((min, 1), (min, 2), (max, 3), (max, 4))]))

    def alike(h, k):
        return abs(h - k) <= .22 * max(h, k)
    paras = []
    for i, (block, h, text, boxes, (x0, y0, x1, y1)) in enumerate(lines):
        q = paras[-1] if paras else None
        # (the edge its column's lines run to: those like it, beginning about where it does)
        edge = max(r[2] for _, k, _, _, r in lines if alike(h, k) and abs(r[0] - x0) < 3 * h)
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
            q["left"] = min(q["left"], x0)
            if q["text"].endswith("-") and q["text"][-2:-1].isalpha() and text[:1].islower():
                q["text"], q["chars"] = q["text"][:-1], q["chars"][:-1]              # a word broken over lines
            elif q["text"] and spaced(q["text"][-1], text[0]):
                q["text"] += " "
                q["chars"].append(None)
        q.update(block=block, h=h, edge=edge, last=(x0, y0, x1, y1))
        q["text"] += text
        q["chars"] += [(i, box) if box else None for box in boxes]
    out = []
    for q in paras:
        t = q["text"]
        if len(b.CJK_CHAR.findall(t)) > .3 * max(1, len(t.replace(" ", ""))):
            spans, s = [], 0
            for m in END_ZH.finditer(t):
                spans.append((s, m.end()))
                s = m.end()
            spans.append((s, len(t)))
        else:
            spans = b.split_sentences(t)
        sents = []
        for s, e in spans:
            while s < e and t[s].isspace():
                s += 1
            while e > s and t[e - 1].isspace():
                e -= 1
            if not any(c.isalnum() for c in t[s:e]):
                continue
            on = OrderedDict()                    # line -> its box round this sentence's part of it
            for c in q["chars"][s:e]:
                if c:
                    i, (x0, y0, x1, y1) = c
                    r = on.get(i)
                    on[i] = (x0, y0, x1, y1) if r is None else (min(r[0], x0), min(r[1], y0), max(r[2], x1), max(r[3], y1))
            rects = [[round(x0 / W, 5), round(y0 / H, 5), round((x1 - x0) / W, 5), round((y1 - y0) / H, 5)]
                     for x0, y0, x1, y1 in on.values()]
            if rects:
                sents.append({"text": t[s:e], "rects": rects})
        if sents:
            out.append(sents)
    return out


def text_pages(b, pdf, n):
    """{page: (width, height, paragraphs)} of every page of a PDF, in one reading of it."""
    xml = subprocess.run(["pdftotext", "-bbox-layout", pdf, "-"], capture_output=True, text=True,
                         errors="replace", check=True, timeout=900).stdout
    found = re.findall(r'<page width="([\d.]+)" height="([\d.]+)">(.*?)</page>', xml, re.S)
    if not found:
        raise RuntimeError("读不出页面")
    out = {}
    for p in range(1, n + 1):
        W, H, inner = found[min(p, len(found)) - 1]
        W, H = float(W), float(H)
        out[p] = (W, H, paragraphs(b, inner, W, H) if p <= len(found) else [])
    return out


# ------------------------------------------------------------------ spreads
def spread(k, n):
    """The printed pages of spread k (1...) of a book of n: left and right; the first page alone on
    the right, as a title page is."""
    return (2 * k - 2 or None, 2 * k - 1 if 2 * k - 1 <= n else None)


def write_spreads(b, book_id, pages, n, ks):
    out = os.path.join(b.WEB, "data", book_id)
    for k in ks:
        L, R = spread(k, n)
        W, H = pages[R or L][:2]
        paras = []
        for side, p in enumerate((L, R)):
            if not p:
                continue
            i = 0
            for pa in pages[p][2]:
                sents = []
                for s in pa:
                    sents.append({"id": "%s%d" % ("lr"[side], i), "en": s["text"], "zh": "", "rects": s["rects"], "side": side})
                    i += 1
                paras.append(sents)
        b.write_json_atomic(os.path.join(out, "p%03d.json" % k), {
            "kind": "pdf", "schema": SCHEMA, "native": True, "complete": True,
            "width": W, "height": H, "spread": [L, R], "paras": paras, "boxes": []})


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
    junk = len(meta) < 2 or re.match(r"(?i)(untitled|microsoft)", meta) or re.search(r"(?i)\.(docx?|pdf|indd|qxd)$", meta) \
        or "�" in meta
    if not junk and (b.CJK_CHAR.search(meta) or not b.CJK_CHAR.search(stem)):
        return meta
    return stem


# ------------------------------------------------------------------ the shelf of them
class Shelf:
    def __init__(self, b):
        self.b = b                                    # build.py
        self.path = os.path.join(b.WEB, "data", "native.json")
        self.lock = threading.Lock()
        self.todo = OrderedDict()                     # fingerprint -> file: to be told, made ready
        self.failed = {}                              # fingerprint -> why it could not be made ready
        self.doing = None
        self.wake = threading.Event()
        threading.Thread(target=self.run, daemon=True).start()

    def all(self):
        return self.b.read_json(self.path, {})

    def put(self, fp, entry):
        with self.lock:
            d = self.all()
            if entry is None:
                d.pop(fp, None)
            else:
                d[fp] = entry
            self.b.write_json_atomic(self.path, d, indent=1)

    def ready(self, fp):
        e = self.all().get(fp)
        return e if e and e.get("schema") == SCHEMA and os.path.exists(e["source"]) else None

    def books(self):
        """Their entries, as books.json has the translated books' (those still read as printed)."""
        chosen = self.b.read_json(self.b.NATIVE_SET, {})
        return [e for fp, e in self.all().items() if chosen.get(fp, True) and os.path.exists(e["source"])]

    def want(self, path, fp):
        if fp not in self.failed and fp != self.doing and fp not in self.todo:
            self.todo[fp] = path
            self.wake.set()

    def drop(self, fp):
        """No longer read as printed (to be translated): its entry and its pages let go."""
        e = self.all().get(fp)
        self.todo.pop(fp, None)
        self.failed.pop(fp, None)
        if not e:
            return
        self.put(fp, None)
        for f in glob.glob(os.path.join(self.b.WEB, "data", e["id"], "p[0-9]*.json")):
            if self.b.read_json(f, {}).get("native"):
                os.remove(f)

    def run(self):
        while True:
            try:
                if self.todo:
                    fp, path = self.todo.popitem(last=False)
                    self.doing = fp
                    try:
                        if self.b.native_flag(path, fp) and not self.ready(fp):
                            self.prepare(path, fp)
                    except Exception as e:
                        self.failed[fp] = "无法整理：%s" % str(e)[:120]
                        self.b.log("cannot make %s ready to be read as printed: %s" % (path, e))
                    finally:
                        self.doing = None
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
            src = os.path.join(b.CACHE_DIR, "native", fp + ".pdf")
            if not os.path.exists(src):
                epub_to_pdf(b, path, src)
        pdf = b.PdfBook(src, "x")
        n = pdf.npages
        if not n:
            raise RuntimeError("没有页面")
        book_id = (self.all().get(fp) or {}).get("id") or b.book_id_for(path)[0]
        title = title_of(b, path, b.EpubBook(path, "x").meta_title if epub else pdf.meta_title)
        pages = text_pages(b, src, n)
        total = n // 2 + 1
        write_spreads(b, book_id, pages, n, range(1, total + 1))
        W, H = pages[1][:2]
        entry = {"id": book_id, "title": title, "kind": "pdf", "source": src, "origin": path, "fingerprint": fp,
                 "total": total, "pages": list(range(1, total + 1)), "real": n, "native": True, "schema": SCHEMA,
                 "mm": [round(W / 72 * 25.4, 1), round(H / 72 * 25.4, 1)]}
        letters = sum(len(s["text"]) for _, _, ps in pages.values() for pa in ps for s in pa)
        if letters < 20 * n and b.vision_ocr_bin():   # a scan: read afterwards
            entry["read"] = 0
        self.put(fp, entry)
        b.log("%s: ready to be read as printed (%d pages)" % (title, n))

    def read_scan(self):
        """A few more spreads of a scanned book's text read (Vision); False: none left to read."""
        fp, e = next(((fp, e) for fp, e in self.all().items()
                      if "read" in e and fp not in self.failed and os.path.exists(e["source"])), (None, None))
        if not e or not self.b.vision_ocr_bin():
            return False
        n, k0 = e["real"], e["read"] + 1
        ks = range(k0, min(e["total"], k0 + 3) + 1)
        want = [p for k in ks for p in spread(k, n) if p]
        try:
            pages = {}
            for pg in self.b.ocr_words(e["source"], min(want), max(want)):
                W, H = pg["W"], pg["H"]
                pages[pg["page"]] = (W, H, paragraphs(self.b, self.b.ocr_bbox_layout(pg), W, H))
            write_spreads(self.b, e["id"], pages, n, ks)
        except Exception as x:
            self.failed[fp] = str(x)
            self.b.log("cannot read the text of %s: %s" % (e["title"], x))
            return True
        e = dict(self.all().get(fp) or e, read=ks[-1])
        if ks[-1] >= e["total"]:
            del e["read"]
        self.put(fp, e)
        return True
