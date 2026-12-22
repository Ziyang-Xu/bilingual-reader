#!/usr/bin/env python3
"""Zero-browser tests of the covers of the books (bookcovers.py, serve.py's /api/cover and the "cover" of /api/library, the background round,
tools/library/covers.py).

Every book here is made by the test itself in a temporary folder (Pillow, a hand-written PDF, a zip): none of the user's books is
used, and nothing of the real cache/, notes/ or config.json is written (BR_COVERS_DIR points the cache at a temporary folder).
The server is a thread on an ephemeral port, never 8765. A stub in the cloud is stood in for by cloud.set_predicate.

  EPUB   the cover as meta name="cover", as properties="cover-image", as the guide's type="cover" (a page that shows the picture, or
         the picture); the first image only if it is shaped like a cover; none when there is no image
  PDF    a typeset one whose first page is a picture (art) and one whose first page is a title (none); a scan whose first page is red
         cloth (binding) and one whose first page is paper (none)
  cache  keyed by fingerprint (moved or renamed: not done again), a hit never runs pdftoppm, a verdict of "none" is kept too,
         concurrent writers lose nothing, the rules' VERSION makes old verdicts be made again
  stubs  a book that is only a stub is not opened (nothing opens it, no program runs on it), not by ensure, not by the server's round
  server /api/cover: JPEG, ETag, 304, max-age one day, 404 for none / unknown / not a fingerprint; /api/library "cover"; the round's limit

  python3 tools/dev/test_cover.py"""
import http.client
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
import zipfile
import functools
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)

try:
    from PIL import Image, ImageDraw
except ImportError:                                           # pragma: no cover
    print("Pillow is not installed: the cover tests are skipped")
    sys.exit(0)

import cloud  # noqa: E402
import bookcovers as covers  # noqa: E402

TMP = tempfile.TemporaryDirectory(prefix="br-cover-test-")
os.environ["BR_COVERS_DIR"] = os.path.join(TMP.name, "covers")      # (the cache of these tests, never the real one)
HAVE_POPPLER = bool(shutil.which("pdftoppm") and shutil.which("pdfinfo") and shutil.which("pdfimages"))
RED = (150, 25, 30)
PAPER = (240, 232, 205)


def tmpdir():
    return tempfile.mkdtemp(dir=TMP.name)


def fresh_cache():
    """An empty cache folder for one test."""
    d = os.path.join(tmpdir(), "covers")
    return mock.patch.dict(os.environ, {"BR_COVERS_DIR": d})


# ------------------------------------------------------------------ the books the tests make
def picture(w, h, fill, mark=None, fmt="JPEG"):
    """Bytes of a w x h picture: `fill`, and `mark` ((x0, y0, x1, y1), colour) painted on it."""
    im = Image.new("RGB", (w, h), fill)
    if mark:
        ImageDraw.Draw(im).rectangle(mark[0], fill=mark[1])
    buf = io.BytesIO()
    im.save(buf, fmt)
    return buf.getvalue()


def make_epub(path, items, opf_extra="", manifest_extra="", guide="", files=None):
    """An EPUB: `items` [(id, href, media-type, properties or None, bytes)] in the manifest; `files` more members as {name: bytes}."""
    man = "".join('<item id="%s" href="%s" media-type="%s"%s/>' % (i, h, mt, (' properties="%s"' % pr) if pr else "")
                  for i, h, mt, pr, _ in items)
    opf = ('<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
           '<dc:title>T</dc:title>%s</metadata><manifest>%s%s</manifest><spine><itemref idref="ch1"/></spine>%s</package>'
           % (opf_extra, man, manifest_extra, guide))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("mimetype", "application/epub+zip")
        z.writestr("META-INF/container.xml", '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0">'
                   '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        z.writestr("OEBPS/content.opf", opf)
        z.writestr("OEBPS/ch1.xhtml", "<html><body><p>Hello</p></body></html>")
        for _, h, _, _, data in items:
            if data is not None:
                z.writestr("OEBPS/" + h.replace("%20", " "), data)
        for n, d in (files or {}).items():
            z.writestr(n, d)
    return path


CH1 = ("ch1", "ch1.xhtml", "application/xhtml+xml", None, None)


def build_pdf(path, pages, size=(420, 595)):
    """A PDF of hand-written objects: pages = [{"text": "..." or None, "image": (jpeg bytes, w, h) or None}]; real fonts (Helvetica)."""
    objs = [None, None, b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    kids = []

    def add(b):
        objs.append(b)
        return len(objs)
    for pg in pages:
        res = "/Font << /F1 3 0 R >>"
        content = ""
        if pg.get("image"):
            data, w, h = pg["image"]
            iid = add(b"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length %d >>\nstream\n"
                      % (w, h, len(data)) + data + b"\nendstream")
            res += " /XObject << /Im0 %d 0 R >>" % iid
            content += "q %d 0 0 %d 0 0 cm /Im0 Do Q\n" % size
        for i, line in enumerate(pg.get("text") or []):
            content += "BT /F1 %d Tf 50 %d Td (%s) Tj ET\n" % (pg.get("pt", 12), 520 - i * 16, line)
        cb = content.encode()
        cid = add(b"<< /Length %d >>\nstream\n" % len(cb) + cb + b"\nendstream")
        kids.append(add(("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %d %d] /Contents %d 0 R /Resources << %s >> >>"
                         % (size[0], size[1], cid, res)).encode()))
    objs[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objs[1] = ("<< /Type /Pages /Kids [%s] /Count %d >>" % (" ".join("%d 0 R" % k for k in kids), len(kids))).encode()
    out, offs = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    x = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1) + b"".join(b"%010d 00000 n \n" % o for o in offs)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, x)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(out)
    return path


def lines(n=30, word="Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor"):
    return [word] * n


def typeset_with_picture(path, tag="a"):
    """A modern book: a picture on its first page (a red cover with a gold block), pages of type inside."""
    w, h = 420, 595
    cover = picture(630, 890, RED, ((100, 200, 530, 400), (220, 180, 40)))
    return build_pdf(path, [{"image": (cover, 630, 890), "text": ["COVER " + tag]}] + [{"text": lines()} for _ in range(8)])


def typeset_title_page(path, tag="a"):
    """A modern book whose first page is a title page: a few lines of type on white."""
    return build_pdf(path, [{"text": ["The Title of the Book " + tag, "by A. Writer"], "pt": 28}] + [{"text": lines()} for _ in range(8)])


def scan_pdf(path, first, tag=0):
    """A scan: every page a picture (100 pixels an inch, as a scanner gives them), the first of them `first` ("cloth" or "paper"),
    the rest paper with lines of print on it; `tag` makes each book's content, so its fingerprint, its own."""
    w, h = 420, 595

    def page(kind, i):
        im = Image.new("RGB", (w, h), RED if kind == "cloth" else PAPER)
        d = ImageDraw.Draw(im)
        if kind == "cloth":
            d.rectangle((120, 200, 300, 260), fill=(220, 180, 40))           # (the gold of the title)
        else:
            for y in range(60, h - 60, 14):
                d.rectangle((50, y, w - 50 - (y * 7 + i * 13 + tag) % 60, y + 4), fill=(30, 30, 30))
        return im
    pages = [page(first, 0)] + [page("paper", i) for i in range(1, 9)]
    pages[0].save(path, "PDF", save_all=True, append_images=pages[1:], resolution=100.0)
    return path


class Counting:
    """Records the programs bookcovers.py runs (pdftoppm, pdfinfo, pdfimages ...) and runs them."""

    def __init__(self):
        self.cmds = []

    def __enter__(self):
        real = covers._run

        def run(cmd, path, *a, **k):
            self.cmds.append(list(cmd))
            return real(cmd, path, *a, **k)
        self.p = mock.patch.object(covers, "_run", run)
        self.p.start()
        return self

    def __exit__(self, *e):
        self.p.stop()

    def count(self, prog):
        return sum(1 for c in self.cmds if prog in c)


class Opens:
    """What opens the files named (builtins.open, io.open, os.open, zipfile, a subprocess with one on its command line)."""

    def __init__(self, watched):
        self.watched = {os.path.abspath(p) for p in watched}
        self.hits = []

    def look(self, what, *args):
        for a in args:
            try:
                p = os.path.abspath(os.fspath(a))
            except (TypeError, ValueError):
                continue
            if p in self.watched:
                self.hits.append((what, p))

    def __enter__(self):
        import builtins
        me = self
        self.o_open, self.o_io, self.o_os, self.o_popen = builtins.open, io.open, os.open, subprocess.Popen.__init__

        def w_open(file, *a, **k):
            me.look("open", file)
            return me.o_open(file, *a, **k)

        def w_io(file, *a, **k):
            me.look("io.open", file)
            return me.o_io(file, *a, **k)

        def w_os(path, *a, **k):
            me.look("os.open", path)
            return me.o_os(path, *a, **k)

        def w_popen(self_, args, *a, **k):
            me.look("subprocess", *(args if isinstance(args, (list, tuple)) else [args]))
            return me.o_popen(self_, args, *a, **k)
        builtins.open, io.open, os.open, subprocess.Popen.__init__ = w_open, w_io, w_os, w_popen
        return self

    def __exit__(self, *exc):
        import builtins
        builtins.open, io.open, os.open, subprocess.Popen.__init__ = self.o_open, self.o_io, self.o_os, self.o_popen


def read_index():
    with open(os.path.join(covers.cache_dir(), "index.json")) as f:
        return json.load(f)


def decode(jpeg):
    im = Image.open(io.BytesIO(jpeg))
    im.load()
    return im


def near(a, b, tol=30):
    return all(abs(x - y) <= tol for x, y in zip(a, b))


# ------------------------------------------------------------------ the tests
class TestEpub(unittest.TestCase):
    def setUp(self):
        self.dir = tmpdir()
        self.cover = picture(600, 900, RED, ((100, 300, 500, 500), (220, 180, 40)))
        self.decoy = picture(600, 900, (20, 20, 160))                       # (another picture, first in the manifest: not the cover)

    def check(self, path, how):
        r = covers.cover_of(path)
        self.assertIsNotNone(r, how)
        data, f = r
        self.assertEqual(f["kind"], "art")
        self.assertEqual((f["w"], f["h"]), (600, 900))
        self.assertTrue(near(f["rgb"], RED, 12), f["rgb"])
        self.assertTrue(near(f["dom"], RED, 40), f["dom"])
        self.assertEqual(decode(data).size, (600, 900))
        return f

    def test_meta_name_cover(self):
        p = make_epub(os.path.join(self.dir, "meta.epub"),
                      [CH1, ("img0", "images/decoy.jpg", "image/jpeg", None, self.decoy),
                       ("cov", "images/front.jpg", "image/jpeg", None, self.cover)],
                      opf_extra='<meta name="cover" content="cov"/>')
        self.check(p, "meta name=cover")

    def test_properties_cover_image(self):
        p = make_epub(os.path.join(self.dir, "prop.epub"),
                      [CH1, ("img0", "images/decoy.jpg", "image/jpeg", None, self.decoy),
                       ("c", "images/my%20cover.jpg", "image/jpeg", "cover-image", self.cover)])
        self.check(p, "properties=cover-image (a name with a space)")

    def test_guide_cover_page_that_shows_the_picture(self):
        page = '<html><body><div><img src="../pics/c.jpg" alt="cover"/></div></body></html>'
        p = make_epub(os.path.join(self.dir, "guide.epub"),
                      [CH1, ("img0", "images/decoy.jpg", "image/jpeg", None, self.decoy)],
                      guide='<guide><reference type="cover" title="Cover" href="text/cover.xhtml"/></guide>',
                      files={"OEBPS/text/cover.xhtml": page, "OEBPS/pics/c.jpg": self.cover})
        self.check(p, "guide type=cover -> an xhtml with the picture")

    def test_guide_cover_that_is_the_picture(self):
        p = make_epub(os.path.join(self.dir, "guide2.epub"),
                      [CH1, ("img0", "images/decoy.jpg", "image/jpeg", None, self.decoy)],
                      guide='<guide><reference type="cover" href="images/c.jpg"/></guide>', files={"OEBPS/images/c.jpg": self.cover})
        self.check(p, "guide type=cover -> the picture")

    def test_order_meta_before_property_before_guide(self):
        other = picture(600, 900, (10, 120, 10))
        p = make_epub(os.path.join(self.dir, "order.epub"),
                      [CH1, ("a", "a.jpg", "image/jpeg", "cover-image", other), ("m", "m.jpg", "image/jpeg", None, self.cover)],
                      opf_extra='<meta name="cover" content="m"/>',
                      guide='<guide><reference type="cover" href="a.jpg"/></guide>')
        self.check(p, "meta name=cover wins")

    def test_meta_cover_that_is_an_xhtml(self):
        page = '<html><body><svg><image xlink:href="im.jpg" xmlns:xlink="http://www.w3.org/1999/xlink"/></svg></body></html>'
        p = make_epub(os.path.join(self.dir, "svgpage.epub"),
                      [CH1, ("cp", "cover.xhtml", "application/xhtml+xml", None, page), ("im", "im.jpg", "image/jpeg", None, self.cover)],
                      opf_extra='<meta name="cover" content="cp"/>')
        self.check(p, "a cover page with an svg image")

    def test_no_image_no_cover(self):
        p = make_epub(os.path.join(self.dir, "none.epub"), [CH1])
        self.assertIsNone(covers.cover_of(p))

    def test_first_image_only_if_shaped_like_a_cover(self):
        tall = make_epub(os.path.join(self.dir, "tall.epub"), [CH1, ("i", "i.jpg", "image/jpeg", None, self.cover)])
        self.check(tall, "the first image, height / width 1.5")
        wide = make_epub(os.path.join(self.dir, "wide.epub"), [CH1, ("i", "i.jpg", "image/jpeg", None, picture(900, 500, RED))])
        self.assertIsNone(covers.cover_of(wide), "an image wider than tall is not taken for a cover")
        squat = make_epub(os.path.join(self.dir, "square.epub"), [CH1, ("i", "i.jpg", "image/jpeg", None, picture(800, 900, RED))])
        self.assertIsNone(covers.cover_of(squat), "height / width 1.125 is below 1.2")
        too = make_epub(os.path.join(self.dir, "thin.epub"), [CH1, ("i", "i.jpg", "image/jpeg", None, picture(400, 900, RED))])
        self.assertIsNone(covers.cover_of(too), "height / width 2.25 is above 1.8")

    def test_a_declared_cover_is_taken_whatever_its_shape(self):
        p = make_epub(os.path.join(self.dir, "wide-declared.epub"),
                      [CH1, ("c", "c.jpg", "image/jpeg", "cover-image", picture(900, 600, RED))])
        r = covers.cover_of(p)
        self.assertIsNotNone(r)
        self.assertEqual((r[1]["w"], r[1]["h"]), (900, 600))

    def test_the_picture_is_at_most_900_px_and_a_jpeg(self):
        big = picture(2000, 3000, RED, fmt="PNG")
        p = make_epub(os.path.join(self.dir, "big.epub"), [CH1, ("c", "c.png", "image/png", "cover-image", big)])
        data, f = covers.cover_of(p)
        im = decode(data)
        self.assertEqual(im.format, "JPEG")
        self.assertEqual(max(im.size), 900)
        self.assertEqual((f["w"], f["h"]), im.size)

    def test_a_broken_epub_is_an_error_not_a_verdict(self):
        p = os.path.join(self.dir, "broken.epub")
        with open(p, "wb") as f:
            f.write(b"not a zip")
        with self.assertRaises(covers.CoverError):
            covers.cover_of(p)


class TestFacts(unittest.TestCase):
    def test_ring_and_dominant_colour(self):
        im = Image.new("RGB", (400, 600), (250, 250, 250))
        ImageDraw.Draw(im).rectangle((100, 150, 300, 450), fill=(30, 90, 160))
        t = covers._thumb(im, 64)
        self.assertTrue(near(covers.ring_mean(t), (250, 250, 250), 3))
        self.assertTrue(near(covers.dominant(t), (30, 90, 160), 6), "the white page is left out: the blue is the main colour")

    def test_near_black_is_left_out_too(self):
        im = Image.new("RGB", (400, 600), (5, 5, 5))
        ImageDraw.Draw(im).rectangle((0, 0, 400, 150), fill=(140, 40, 40))
        self.assertTrue(near(covers.dominant(covers._thumb(im, 64)), (140, 40, 40), 8))

    def test_nothing_but_white_and_black_has_no_dominant_colour(self):
        im = Image.new("RGB", (128, 128), (255, 255, 255))
        ImageDraw.Draw(im).rectangle((0, 0, 127, 63), fill=(0, 0, 0))
        self.assertIsNone(covers.dominant(covers._thumb(im, 64)))
        f = covers.facts_of(im, "art")                       # (the facts then say the ring's colour)
        self.assertEqual(f["dom"], f["rgb"])

    def test_the_facts_are_what_the_front_end_is_told(self):
        f = covers.facts_of(Image.new("RGB", (300, 450), RED), "binding")
        self.assertEqual(sorted(f), ["dom", "h", "kind", "rgb", "w"])
        self.assertEqual((f["kind"], f["w"], f["h"]), ("binding", 300, 450))
        self.assertTrue(all(isinstance(x, int) for x in f["rgb"] + f["dom"]) and len(f["rgb"]) == len(f["dom"]) == 3)


@unittest.skipUnless(HAVE_POPPLER, "poppler (pdftoppm, pdfinfo, pdfimages) is needed")
class TestPdf(unittest.TestCase):
    def setUp(self):
        self.dir = tmpdir()

    def test_typeset_book_with_a_picture_first_is_art(self):
        r = covers.cover_of(typeset_with_picture(os.path.join(self.dir, "modern.pdf")))
        self.assertIsNotNone(r)
        data, f = r
        self.assertEqual(f["kind"], "art")
        self.assertTrue(near(f["dom"], RED, 40), f["dom"])
        im = decode(data)
        self.assertEqual((im.format, max(im.size)), ("JPEG", 900))
        self.assertEqual((f["w"], f["h"]), im.size)

    def test_typeset_book_with_a_title_page_has_no_cover(self):
        self.assertIsNone(covers.cover_of(typeset_title_page(os.path.join(self.dir, "title.pdf"))))

    def test_a_landscape_first_page_is_not_a_cover(self):
        cover = picture(900, 630, RED, ((100, 200, 530, 400), (220, 180, 40)))
        p = build_pdf(os.path.join(self.dir, "slides.pdf"), [{"image": (cover, 900, 630), "text": ["SLIDE 1"]}] + [{"text": lines()} for _ in range(8)],
                      size=(595, 420))
        self.assertIsNone(covers.cover_of(p), "a slide, not a cover: however much of it is colour")

    def test_a_scan_with_red_cloth_first_is_a_binding(self):
        r = covers.cover_of(scan_pdf(os.path.join(self.dir, "scan.pdf"), "cloth"))
        self.assertIsNotNone(r)
        data, f = r
        self.assertEqual(f["kind"], "binding")
        self.assertTrue(near(f["rgb"], RED, 40), f["rgb"])
        self.assertEqual(max(decode(data).size), 900)

    def test_a_scan_with_a_page_of_paper_first_has_no_cover(self):
        self.assertIsNone(covers.cover_of(scan_pdf(os.path.join(self.dir, "paper.pdf"), "paper")))

    def test_a_scan_is_taken_for_one_by_its_pages_not_by_its_text(self):
        p = scan_pdf(os.path.join(self.dir, "scan2.pdf"), "cloth")
        n, size = covers._pdfinfo(p)
        self.assertEqual(n, 9)
        self.assertTrue(covers._is_scan(p, n, size, covers._inner_pages(n)))
        t = typeset_with_picture(os.path.join(self.dir, "modern2.pdf"))
        n, size = covers._pdfinfo(t)
        self.assertFalse(covers._is_scan(t, n, size, covers._inner_pages(n)))

    def test_a_broken_pdf_is_an_error_not_a_verdict(self):
        p = os.path.join(self.dir, "broken.pdf")
        with open(p, "wb") as f:
            f.write(b"%PDF-1.4 nothing")
        with self.assertRaises(covers.CoverError):
            covers.cover_of(p)

    def test_cbz_first_image_is_a_binding(self):
        p = os.path.join(self.dir, "c.cbz")
        with zipfile.ZipFile(p, "w") as z:
            z.writestr("page_10.jpg", picture(400, 600, (0, 0, 0)))
            z.writestr("page_2.jpg", picture(400, 600, RED))                    # (natural order: 2 before 10)
            z.writestr("__MACOSX/page_1.jpg", picture(400, 600, (0, 255, 0)))
        r = covers.cover_of(p)
        self.assertEqual(r[1]["kind"], "binding")
        self.assertTrue(near(r[1]["rgb"], RED, 12))


class TestCache(unittest.TestCase):
    def setUp(self):
        self.dir = tmpdir()
        self.env = fresh_cache()
        self.env.start()
        self.addCleanup(self.env.stop)
        self.cover = picture(600, 900, RED)

    def epub(self, name="a.epub", cover=True, tag=""):
        items = [CH1, ("c", "c.jpg", "image/jpeg", "cover-image", self.cover)] if cover else [CH1]
        return make_epub(os.path.join(self.dir, name), items, files={"OEBPS/tag.txt": tag + name})

    def test_a_cover_is_made_and_kept_once(self):
        p = self.epub()
        self.assertTrue(covers.wanted("0123456789abcdef"))
        self.assertEqual(covers.ensure(p, "0123456789abcdef"), "made")
        self.assertFalse(covers.wanted("0123456789abcdef"))
        self.assertEqual(covers.ensure(p, "0123456789abcdef"), "have")
        self.assertTrue(os.path.isfile(os.path.join(covers.cache_dir(), "0123456789abcdef.jpg")))
        idx = read_index()
        e = idx["0123456789abcdef"]
        self.assertEqual((e["kind"], e["w"], e["h"], e["v"]), ("art", 600, 900, covers.VERSION))
        self.assertEqual(covers.facts("0123456789abcdef"), {k: e[k] for k in ("kind", "rgb", "dom", "w", "h")})
        self.assertEqual(os.path.basename(covers.jpeg_path("0123456789abcdef")), "0123456789abcdef.jpg")

    @unittest.skipUnless(HAVE_POPPLER, "poppler is needed")
    def test_a_hit_does_not_run_pdftoppm_again(self):
        p = typeset_with_picture(os.path.join(self.dir, "m.pdf"))
        with Counting() as c:
            self.assertEqual(covers.ensure(p, "aaaaaaaaaaaaaaaa"), "made")
            self.assertGreaterEqual(c.count("pdftoppm"), 1)
        with Counting() as c:
            self.assertEqual(covers.ensure(p, "aaaaaaaaaaaaaaaa"), "have")
            self.assertEqual(c.cmds, [], "a book with a verdict is not looked at again: no pdftoppm, no pdfinfo")

    @unittest.skipUnless(HAVE_POPPLER, "poppler is needed")
    def test_a_verdict_of_none_is_kept_too(self):
        p = typeset_title_page(os.path.join(self.dir, "t.pdf"))
        self.assertEqual(covers.ensure(p, "bbbbbbbbbbbbbbbb"), "none")
        self.assertIsNone(covers.facts("bbbbbbbbbbbbbbbb"))
        self.assertIsNone(covers.jpeg_path("bbbbbbbbbbbbbbbb"))
        self.assertTrue(covers.index()["bbbbbbbbbbbbbbbb"]["none"])
        with Counting() as c:
            self.assertEqual(covers.ensure(p, "bbbbbbbbbbbbbbbb"), "have")
            self.assertEqual(c.cmds, [])

    def test_keyed_by_fingerprint_a_move_or_rename_is_not_done_again(self):
        p = self.epub("old.epub")
        self.assertEqual(covers.ensure(p, "cccccccccccccccc"), "made")
        q = os.path.join(self.dir, "sub", "new name.epub")
        os.makedirs(os.path.dirname(q))
        shutil.move(p, q)
        with mock.patch.object(covers, "cover_and_why", side_effect=AssertionError("looked at again")):
            self.assertEqual(covers.ensure(q, "cccccccccccccccc"), "have")

    def test_new_rules_make_old_verdicts_again(self):
        p = self.epub()
        covers.ensure(p, "dddddddddddddddd")
        with mock.patch.object(covers, "VERSION", covers.VERSION + 1):
            self.assertTrue(covers.wanted("dddddddddddddddd"))
            self.assertEqual(covers.ensure(p, "dddddddddddddddd"), "made")
            self.assertFalse(covers.wanted("dddddddddddddddd"))

    def test_a_book_that_gains_a_cover_loses_no_picture_when_it_has_none(self):
        p = self.epub(cover=False)
        self.assertEqual(covers.ensure(p, "eeeeeeeeeeeeeeee"), "none")
        self.assertEqual(covers.ensure(self.epub("b.epub"), "eeeeeeeeeeeeeeee", force=True), "made")
        self.assertIsNotNone(covers.jpeg_path("eeeeeeeeeeeeeeee"))
        self.assertEqual(covers.ensure(self.epub("c.epub", cover=False), "eeeeeeeeeeeeeeee", force=True), "none")
        self.assertIsNone(covers.jpeg_path("eeeeeeeeeeeeeeee"))
        self.assertFalse(os.path.exists(os.path.join(covers.cache_dir(), "eeeeeeeeeeeeeeee.jpg")))

    def test_a_failure_is_tried_again_and_the_third_is_kept_as_none(self):
        p = os.path.join(self.dir, "broken.epub")
        with open(p, "wb") as f:
            f.write(b"nope")
        self.assertEqual(covers.ensure(p, "ffffffffffffffff"), "error")
        self.assertTrue(covers.wanted("ffffffffffffffff"))
        self.assertEqual(covers.ensure(p, "ffffffffffffffff"), "error")
        self.assertEqual(covers.ensure(p, "ffffffffffffffff"), "none")
        self.assertFalse(covers.wanted("ffffffffffffffff"))
        self.assertIn("failed 3 times", covers.index()["ffffffffffffffff"]["why"])

    def test_no_pillow_is_not_a_verdict(self):
        p = self.epub()
        with mock.patch.object(covers, "_pil", side_effect=ImportError("no PIL")):
            with self.assertRaises(ImportError):
                covers.ensure(p, "1111111111111111")
            self.assertFalse(covers.available())
        self.assertTrue(covers.wanted("1111111111111111"))

    def test_writers_at_once_lose_nothing_and_leave_no_temporary_file(self):
        fps = ["%016x" % (0x2000 + i) for i in range(24)]
        ps = [self.epub("w%d.epub" % i, tag=str(i)) for i in range(24)]
        errs = []

        def work(i):
            try:
                covers.ensure(ps[i], fps[i])
            except Exception as e:                       # pragma: no cover
                errs.append(e)
        ts = [threading.Thread(target=work, args=(i,)) for i in range(24)]
        for t in ts:
            t.start()
        for t in ts:
            t.join()
        self.assertEqual(errs, [])
        idx = read_index()
        self.assertTrue(all(fp in idx for fp in fps), "every writer's verdict is in the index")
        self.assertTrue(all(os.path.isfile(os.path.join(covers.cache_dir(), fp + ".jpg")) for fp in fps))
        self.assertEqual([n for n in os.listdir(covers.cache_dir()) if n.endswith(".tmp")], [])

    def test_the_index_is_never_half_written_for_a_reader(self):
        p = self.epub()
        stop = threading.Event()
        bad = []

        def read():
            while not stop.is_set():
                try:
                    with open(os.path.join(covers.cache_dir(), "index.json")) as f:
                        json.load(f)
                except FileNotFoundError:
                    pass
                except ValueError as e:                    # pragma: no cover
                    bad.append(e)
        covers.ensure(p, "3333333333333333")
        t = threading.Thread(target=read)
        t.start()
        for i in range(40):
            covers.store("%016x" % (0x4000 + i), None, why="x")
        stop.set()
        t.join()
        self.assertEqual(bad, [])

    def test_only_a_fingerprint_is_a_key(self):
        for bad in ("../x", "", "ABC", "zz", "a" * 80, None):
            with self.assertRaises(ValueError):
                covers.store(bad, None)
            self.assertIsNone(covers.jpeg_path(bad))

    def test_a_stub_is_not_opened_and_nothing_is_kept_of_it(self):
        p = self.epub("stub.epub")
        cloud.set_predicate(lambda path: True if path == p else None)
        try:
            with Opens([p]) as o, Counting() as c:
                self.assertEqual(covers.ensure(p, "5555555555555555"), "stub")
                with self.assertRaises(cloud.Stub):
                    covers.cover_of(p)
            self.assertEqual(o.hits, [], "nothing opened the stub")
            self.assertEqual(c.cmds, [], "no program was run on it")
            self.assertTrue(covers.wanted("5555555555555555"), "no verdict: it is for the day the book is on the disk")
            self.assertNotIn("5555555555555555", covers.index())
        finally:
            cloud.set_predicate(None)
        self.assertEqual(covers.ensure(p, "5555555555555555"), "made")

    @unittest.skipUnless(HAVE_POPPLER, "poppler is needed")
    def test_a_stub_pdf_runs_no_poppler(self):
        p = typeset_with_picture(os.path.join(self.dir, "stub.pdf"))
        cloud.set_predicate(lambda path: True if path == p else None)
        try:
            with Opens([p]) as o, Counting() as c:
                self.assertEqual(covers.ensure(p, "6666666666666666"), "stub")
            self.assertEqual((o.hits, c.cmds), ([], []))
        finally:
            cloud.set_predicate(None)

    def test_published_is_what_the_server_hands_out(self):
        covers.ensure(self.epub(), "7777777777777777")
        covers.ensure(self.epub("n.epub", cover=False), "8888888888888888")
        pub = covers.published()
        self.assertEqual(list(pub), ["7777777777777777"])
        self.assertEqual(sorted(pub["7777777777777777"]), ["dom", "h", "kind", "rgb", "w", "h"][:0] + ["dom", "h", "kind", "rgb", "w"])


def load_tool():
    """tools/library/covers.py, loaded by its file."""
    import importlib.util
    spec = importlib.util.spec_from_file_location("covers_tool", os.path.join(ROOT, "tools", "library", "covers.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


class TestTool(unittest.TestCase):
    """tools/library/covers.py --all over a library made here: it only reads the library, skips stubs, does not do a book twice."""

    def setUp(self):
        self.lib = os.path.join(tmpdir(), "lib")
        self.env = fresh_cache()
        self.env.start()
        self.addCleanup(self.env.stop)
        cover = picture(600, 900, RED)
        self.paths = {}
        for i in range(4):
            self.paths[i] = make_epub(os.path.join(self.lib, "cat", "b%d.epub" % i), [CH1, ("c", "c.jpg", "image/jpeg", "cover-image", cover)],
                                      files={"OEBPS/id.txt": "book %d" % i})
        self.paths["none"] = make_epub(os.path.join(self.lib, "cat", "none.epub"), [CH1], files={"OEBPS/id.txt": "none"})
        self.paths["dup"] = os.path.join(self.lib, "copy.epub")
        shutil.copy(self.paths[0], self.paths["dup"])
        self.paths["stub"] = make_epub(os.path.join(self.lib, "stub.epub"), [CH1, ("c", "c.jpg", "image/jpeg", "cover-image", cover)],
                                       files={"OEBPS/id.txt": "stub"})

    def snapshot(self):
        out = {}
        for d, _, names in os.walk(self.lib):
            for n in names:
                p = os.path.join(d, n)
                st = os.stat(p)
                out[p] = (st.st_size, st.st_mtime_ns)
        return out

    def test_all(self):
        _c = covers
        covers_tool = load_tool()
        before = self.snapshot()
        cloud.set_predicate(lambda path: True if path == self.paths["stub"] else None)
        try:
            out = io.StringIO()
            states, rows, secs = covers_tool.run([self.lib], jobs=2, out=out, bm=FakeBuild())
            covers_tool.summary(states, rows, secs, out=out)
        finally:
            cloud.set_predicate(None)
        self.assertEqual(self.snapshot(), before, "the library is only read")
        self.assertEqual((states["made"], states["none"], states["stub"], states["dup"], states["error"]), (4, 1, 1, 1, 0), dict(states))
        self.assertEqual(len(_c.published()), 4)
        text = out.getvalue()
        self.assertIn("with a cover: 4", text)
        self.assertIn("without:      1", text)
        self.assertIn("skipped (stubs in the cloud): 1", text)
        again = io.StringIO()
        cloud.set_predicate(lambda path: True if path == self.paths["stub"] else None)
        try:
            states, rows, secs = covers_tool.run([self.lib], jobs=2, out=again, bm=FakeBuild())
        finally:
            cloud.set_predicate(None)
        self.assertEqual((states["have"], states["made"], states["stub"]), (5, 0, 1), "a second run does nothing new")
        states, rows, secs = covers_tool.run([self.lib], jobs=2, out=again, bm=FakeBuild())          # (the stub has come to the disk meanwhile)
        self.assertEqual((states["stub"], states["made"], states["have"]), (0, 1, 5))


class FakeBuild:
    """What the tool asks of build.py: a fingerprint of the file's own bytes (the real one reads the ends of it, as this does for small files)."""

    def fingerprint(self, path, fetch=False):
        import hashlib
        with open(path, "rb") as f:
            return hashlib.sha1(f.read()).hexdigest()[:16]


# ------------------------------------------------------------------ the server
class ServerWorld:
    """serve.py pointed at a temporary library, with a server on an ephemeral port."""

    def __init__(self):
        import serve
        self.serve = serve
        self.dir = tmpdir()
        self.lib = os.path.join(self.dir, "lib")
        os.makedirs(self.lib)
        os.makedirs(os.path.join(self.dir, "data"))
        os.makedirs(os.path.join(self.dir, "cache"))
        os.makedirs(os.path.join(self.dir, "notes"))
        self.cfg = os.path.join(self.dir, "config.json")
        with open(self.cfg, "w") as f:
            json.dump({"library": self.lib, "translate": False}, f)
        self.fake = os.path.join(self.dir, "stubs.txt")
        open(self.fake, "w").close()
        self.patches = []
        self.cover = picture(600, 900, RED)

    def __enter__(self):
        s = self.serve
        self.env = mock.patch.dict(os.environ, {"BR_CONFIG": self.cfg, "BR_FAKE_DATALESS": self.fake, "BR_COVERS_DIR": os.path.join(self.dir, "covers"),
                                                "BR_CLOUD_ROOTS": ""})
        self.env.start()
        for k in ("BR_LIBRARY", "BR_INBOX", "BR_COVERS_PER_ROUND"):
            os.environ.pop(k, None)
        for name, val in (("CONFIG", self.cfg), ("LIB_CACHE", os.path.join(self.dir, "cache", "library-cache.json")), ("_lib_cache", None),
                          ("DATA", os.path.join(self.dir, "data")), ("NATIVE", None), ("STATE", os.path.join(self.dir, "notes", "state.json")),
                          ("_BOOKS_SNAP", None)):
            p = mock.patch.object(s, name, val)
            p.start()
            self.patches.append(p)
        self.srv = s.Server(("127.0.0.1", 0), functools.partial(s.Handler, directory=s.WEB))
        self.port = self.srv.server_address[1]
        assert self.port not in (8765, 8766, 8767)
        self.thread = threading.Thread(target=self.srv.serve_forever, daemon=True)
        self.thread.start()
        return self

    def __exit__(self, *e):
        self.srv.shutdown()
        self.srv.server_close()
        for p in self.patches:
            p.stop()
        self.env.stop()

    def book(self, name, cover=True, stub=False):
        items = [CH1, ("c", "c.jpg", "image/jpeg", "cover-image", self.cover)] if cover else [CH1]
        p = make_epub(os.path.join(self.lib, name), items, files={"OEBPS/id.txt": name})
        if stub:
            with open(self.fake, "a") as f:
                f.write(os.path.abspath(p) + "\n")
            cloud._FAKE["ver"] = None
        return p

    def get(self, path, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        try:
            c.request("GET", path, headers=headers or {})
            r = c.getresponse()
            return r.status, {k.lower(): v for k, v in r.getheaders()}, r.read()
        finally:
            c.close()

    def library(self):
        with self.serve.LIB_LOCK:
            return self.serve.library(probe_model=False)

    def entries(self):
        return {b["path"]: b for b in self.library()["books"]}


class TestServer(unittest.TestCase):
    def test_a_round_makes_covers_and_the_library_tells_them(self):
        with ServerWorld() as w:
            w.book("a.epub")
            w.book("b.epub", cover=False)
            lib = w.library()
            self.assertTrue(all(b["cover"] is None for b in lib["books"]), "no cover yet: null")
            self.assertTrue(all("cover" in b for b in lib["books"]))
            self.assertEqual(w.serve.covers_round(lib), 2)
            es = w.entries()
            self.assertEqual(sorted(es["a.epub"]["cover"]), ["dom", "h", "kind", "rgb", "w"])
            self.assertEqual((es["a.epub"]["cover"]["kind"], es["a.epub"]["cover"]["w"], es["a.epub"]["cover"]["h"]), ("art", 600, 900))
            self.assertIsNone(es["b.epub"]["cover"], "a book that has none: null")
            self.assertEqual(w.serve.covers_round(w.library()), 0, "nothing left to do")

    def test_a_round_does_at_most_n_books(self):
        with ServerWorld() as w:
            for i in range(5):
                w.book("b%d.epub" % i)
            os.environ["BR_COVERS_PER_ROUND"] = "2"
            self.assertEqual(w.serve.covers_round(w.library()), 2)
            self.assertEqual(w.serve.covers_round(w.library()), 2)
            self.assertEqual(w.serve.covers_round(w.library()), 1)
            self.assertEqual(w.serve.covers_round(w.library()), 0)
            self.assertEqual(sum(b["cover"] is not None for b in w.library()["books"]), 5)
            os.environ.pop("BR_COVERS_PER_ROUND")
            self.assertEqual(covers.per_round({"covers": {"per_round": 7}}), 7)
            self.assertEqual(covers.per_round({}), 20)

    def test_a_round_never_opens_a_stub(self):
        with ServerWorld() as w:
            stub = w.book("stub.epub", stub=True)
            w.book("here.epub")
            lib = w.library()
            with Opens([stub]) as o, Counting() as c:
                self.assertEqual(w.serve.covers_round(lib), 1)
            self.assertEqual(o.hits, [], "the stub was not opened by the round")
            self.assertFalse([cmd for cmd in c.cmds if stub in cmd])
            es = w.entries()
            self.assertIsNone(es["stub.epub"]["cover"])
            self.assertIsNotNone(es["here.epub"]["cover"])
            self.assertFalse(es["stub.epub"]["materialized"])
            with open(w.fake, "w"):                      # the book comes to the disk
                pass
            cloud._FAKE["ver"] = None
            self.assertEqual(w.serve.covers_round(w.library()), 1)
            self.assertIsNotNone(w.entries()["stub.epub"]["cover"])

    def test_api_cover(self):
        with ServerWorld() as w:
            w.book("a.epub")
            w.book("b.epub", cover=False)
            w.serve.covers_round(w.library())
            es = w.entries()
            fp = es["a.epub"]["fp"]
            st, h, body = w.get("/api/cover?fp=" + fp)
            self.assertEqual(st, 200)
            self.assertEqual(h["content-type"], "image/jpeg")
            self.assertEqual(h["cache-control"], "max-age=86400")
            self.assertTrue(h["etag"].startswith('"'))
            self.assertEqual(int(h["content-length"]), len(body))
            self.assertEqual(decode(body).size, (600, 900))
            st, h2, body2 = w.get("/api/cover?fp=" + fp, {"If-None-Match": h["etag"]})
            self.assertEqual((st, body2), (304, b""))
            self.assertEqual(h2["etag"], h["etag"])
            self.assertEqual(h2["cache-control"], "max-age=86400")
            st, _, _ = w.get("/api/cover?fp=" + fp, {"If-None-Match": '"other"'})
            self.assertEqual(st, 200)
            self.assertEqual(w.get("/api/cover?fp=" + es["b.epub"]["fp"])[0], 404, "a book with no cover")
            self.assertEqual(w.get("/api/cover?fp=0000000000000000")[0], 404, "unknown")
            self.assertEqual(w.get("/api/cover?fp=../../etc/passwd")[0], 404, "not a fingerprint")
            self.assertEqual(w.get("/api/cover?fp=" + "a" * 100)[0], 404)
            self.assertEqual(w.get("/api/cover")[0], 404)
            self.assertEqual(w.get("/api/cover?id=nothing")[0], 404)

    def test_api_cover_before_it_is_made_is_404_then_200(self):
        with ServerWorld() as w:
            w.book("a.epub")
            fp = w.entries()["a.epub"]["fp"]
            self.assertEqual(w.get("/api/cover?fp=" + fp)[0], 404)
            w.serve.covers_round(w.library())
            self.assertEqual(w.get("/api/cover?fp=" + fp)[0], 200)

    def test_api_cover_by_book_id(self):
        with ServerWorld() as w:
            w.book("a.epub")
            fp = w.entries()["a.epub"]["fp"]
            w.serve.covers_round(w.library())
            with open(os.path.join(w.dir, "data", "books.json"), "w") as f:
                json.dump([{"id": "book-a", "title": "A", "fingerprint": fp, "pages": [], "total": 3}], f)
            w.serve._BOOKS_SNAP = None
            st, h, body = w.get("/api/cover?id=book-a")
            self.assertEqual(st, 200)
            self.assertEqual(decode(body).size, (600, 900))
            self.assertEqual(w.get("/api/cover?id=book-b")[0], 404)
            self.assertEqual(w.entries()["a.epub"]["id"], "book-a")
            self.assertIsNotNone(w.entries()["a.epub"]["cover"])

    def test_api_library_over_http_has_the_field(self):
        with ServerWorld() as w:
            w.book("a.epub")
            w.serve.covers_round(w.library())
            st, _, body = w.get("/api/library")
            self.assertEqual(st, 200)
            b = json.loads(body)["books"][0]
            self.assertEqual(sorted(b["cover"]), ["dom", "h", "kind", "rgb", "w"])


if __name__ == "__main__":
    unittest.main(verbosity=1)
