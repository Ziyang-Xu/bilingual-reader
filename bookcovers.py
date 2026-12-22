"""The covers of the books: a small picture of each book's own cover, found in the file, kept in cache/covers/.
(Not called covers.py: tools/library/covers.py, which makes them all at once, would be taken for it by any program that has tools/library first on its path.)

The reader's study draws a book's case from it: a book that has a cover gets that cover, one that has none gets a plain cloth
binding the front end draws itself. This file is only the data: it finds a cover, keeps it, and says what it looks like. Nothing
here draws anything.

    cover_of(path)            (jpeg bytes, facts) of a book's cover, or None if the book has none; Pillow + poppler
    ensure(path, fp)          the cover of the book with fingerprint fp is in the cache (made if it is not): "have" | "made" |
                              "none" | "stub" | "error"; the cache is keyed by fingerprint, so a book that is renamed or moved
                              is not done again
    facts(fp) / published()   {kind, rgb, dom, w, h} of a cover that is kept, or None / all of them, by fingerprint
    jpeg_path(fp)             the cached picture's file, or None
    wanted(fp)                no verdict on this book yet (the background rounds look at these)

facts, as the front end gets them (/api/library entry "cover", GET /api/cover?id= | fp= for the picture itself):
    kind  "binding": what was scanned is the book's own binding (a scanned PDF whose first page is not paper, a CBZ);
          "art": a cover as a publisher made it (an EPUB's cover image, the first page of a typeset PDF)
    rgb   [r, g, b], the mean of the outer 8 % ring of the picture
    dom   [r, g, b], the main colour: the largest k-means cluster once near-white and near-black are left out
    w, h  size of the JPEG (its longer side is 900 px at most), quality 85

Where a cover is looked for:
    EPUB  the OPF's own word, in this order: meta name="cover", an item with properties="cover-image", the guide's
          type="cover"; else the first image of the manifest, only if it is shaped like a cover (height / width 1.2 to 1.8).
          kind "art".
    PDF   the first page, rendered by pdftoppm (-scale-to 900 -jpeg, quality 85). Is the PDF a scan? (poppler's pdfimages -list,
          nothing decoded: the pages inside are each one picture, and the first page's picture has about their density.) A scan
          (with an OCR layer or none; the old Internet Archive ones, the Chinese scanned histories) has the book's own binding on
          its first page unless that page is the colour of the paper (the ring of it against the ring of three pages inside, or
          it is dark or saturated): kind "binding". Any other PDF (typeset, or a scan with a cover put on it afterwards): the
          first page is the cover if it is mostly picture or colour (not a page of type: a title page, a contents page) and
          upright (not a slide): kind "art".
    CBZ   the first image (kind "binding").

A book that is only a stub in the cloud (cloud.is_dataless) is never opened here: not for its cover, not for anything; its
cover is made on the day it is on the disk. The cache: cache/covers/<fp>.jpg and cache/covers/index.json (fp -> facts, with
"v": VERSION and "why"; {"none": true, ...} for a book looked at that has no cover); BR_COVERS_DIR to put it elsewhere (tests).
Written under a lock (threads and processes: serve.py and tools/library/covers.py may run together), each file a temporary one
renamed over the old: never half a file. VERSION is raised when the rules change; older verdicts are then made again."""
import contextlib
import fcntl
import io
import json
import os
import posixpath
import re
import subprocess
import tempfile
import threading
import time
import zipfile
import xml.etree.ElementTree as ET
from urllib.parse import unquote

import cloud

HERE = os.path.dirname(os.path.abspath(__file__))
VERSION = 2
SIZE = 900                        # px: the longer side of the picture kept
QUALITY = 85
PER_ROUND = 20                    # the most books one round of the server's background loop does
IMAGE_EXT = (".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".tif", ".tiff")
MAX_IMAGE_BYTES = 48 << 20        # a cover image larger than this in a zip is not read
MIN_SIDE = 64                     # px: a "cover" smaller than this is not one
FP_RE = re.compile(r"^[0-9a-f]{8,64}$")


class CoverError(OSError):
    """The cover could not be made (a broken file, a poppler that failed): not the same as a book that has none."""


# ------------------------------------------------------------------ pictures
def _pil():
    from PIL import Image
    return Image


def _to_rgb(im):
    """An RGB image from whatever the file held (palette, alpha, CMYK, grey): alpha over white."""
    Image = _pil()
    if im.mode == "RGB":
        return im
    if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
        im = im.convert("RGBA")
        bg = Image.new("RGB", im.size, (255, 255, 255))
        bg.paste(im, mask=im.split()[3])
        return bg
    return im.convert("RGB")


def _open_image(data, want=SIZE):
    """A PIL image (RGB, at most `want` px on its longer side) from bytes, or None if they are no picture."""
    Image = _pil()
    try:
        im = Image.open(io.BytesIO(data))
        if im.width * im.height > 120_000_000:
            return None
        try:
            im.draft("RGB", (want * 2, want * 2))         # (a JPEG: decoded at a reduced size, much faster)
        except Exception:
            pass
        im = _to_rgb(im)
        im.load()
    except Exception:
        return None
    if min(im.size) < 1:
        return None
    if max(im.size) > want:
        s = want / max(im.size)
        im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
    return im


def _jpeg(im, quality=QUALITY):
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=quality, optimize=True)
    return buf.getvalue()


def _thumb(im, long=64):
    """A small RGB copy (its longer side `long`), area-averaged: what the colour tests look at."""
    Image = _pil()
    s = long / max(im.size)
    return im.convert("RGB").resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.BOX)


def _pixels(t):
    b = t.tobytes()
    return list(zip(b[0::3], b[1::3], b[2::3]))


def _mean(px):
    n = len(px) or 1
    return [round(sum(p[i] for p in px) / n) for i in range(3)]


def _lum(c):
    return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]


def _sat(c):
    m = max(c)
    return (m - min(c)) / m if m else 0.0


def _dist(a, b):
    return sum((x - y) ** 2 for x, y in zip(a, b)) ** 0.5


def ring_mean(t, frac=0.08):
    """Mean colour of the outer ring of a small image: `frac` of the width on the sides, of the height at the top and foot."""
    w, h = t.size
    bx, by = max(1, round(w * frac)), max(1, round(h * frac))
    px = _pixels(t)
    ring = [px[y * w + x] for y in range(h) for x in range(w) if x < bx or x >= w - bx or y < by or y >= h - by]
    return _mean(ring or px)


def paper_colour(t):
    """The colour most of a page is: the per-channel median (a page of type is mostly paper)."""
    px = _pixels(t)
    mid = len(px) // 2
    return [sorted(p[i] for p in px)[mid] for i in range(3)]


def _d2(a, b):
    return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2


def dominant(t, k=5, iters=10):
    """Main colour of a small image: k-means, the largest cluster's mean, near-white and near-black pixels left out.
    None if nothing is left (a page of white and black only)."""
    px = [p for p in _pixels(t) if not (min(p) > 235) and not (max(p) < 28)]
    if not px:
        return None
    # (a start that does not depend on chance: the mean's nearest, then each the farthest from those chosen)
    m = _mean(px)
    cen = [min(px, key=lambda p: _d2(p, m))]
    while len(cen) < min(k, len(set(px))):
        cen.append(max(px, key=lambda p: min(_d2(p, c) for c in cen)))
    cen = [list(c) for c in cen]
    groups = []
    for _ in range(iters):
        groups = [[] for _ in cen]
        for p in px:
            best, bd = 0, _d2(p, cen[0])
            for i in range(1, len(cen)):
                d = _d2(p, cen[i])
                if d < bd:
                    best, bd = i, d
            groups[best].append(p)
        new = [_mean(g) if g else c for g, c in zip(groups, cen)]
        if new == cen:
            break
        cen = new
    return _mean(max(groups, key=len)) if groups else m


def facts_of(im, kind):
    """The facts of a picture that is to be kept (see the top of this file)."""
    t = _thumb(im, 64)
    ring = ring_mean(t)
    dom = dominant(_thumb(im, 40)) or ring
    return {"kind": kind, "rgb": ring, "dom": dom, "w": im.width, "h": im.height}


# ------------------------------------------------------------------ external programs
def _run(cmd, path, timeout=60, nice=0):
    """A program on a book (pdftoppm, pdfinfo ...): its output, bytes; a book that may have to be fetched gets more time."""
    if nice:
        cmd = ["nice", "-n", str(nice)] + cmd
    return subprocess.run(cmd, capture_output=True, timeout=cloud.timeout(path, timeout))


def _pdfinfo(path, nice=0):
    """(number of pages, [width, height] of the first page in points); raises CoverError."""
    try:
        r = _run(["pdfinfo", "-f", "1", "-l", "1", path], path, 30, nice)
    except (OSError, subprocess.SubprocessError) as e:
        raise CoverError("pdfinfo: %s" % e)
    out = r.stdout.decode("utf-8", "replace")
    m = re.search(r"^Pages:\s*(\d+)", out, re.M)
    if r.returncode or not m:
        raise CoverError("pdfinfo failed: %s" % r.stderr.decode("utf-8", "replace").strip()[:120])
    sz = re.search(r"Page\s+1 size:\s*([\d.]+) x ([\d.]+) pts", out) or re.search(r"Page size:\s*([\d.]+) x ([\d.]+) pts", out)
    wh = [float(sz.group(1)), float(sz.group(2))] if sz else [0.0, 0.0]
    return int(m.group(1)), wh


def _page_picture(path, page, size, nice=0):
    """(share of the page the biggest picture on it covers, its density in pixels per inch), from pdfimages -list (nothing is
    decoded); (0, 0) if the page has no picture or poppler would not say. A scan is a PDF whose pages are such pictures."""
    try:
        r = _run(["pdfimages", "-list", "-f", str(page), "-l", str(page), path], path, 30, nice)
    except (OSError, subprocess.SubprocessError):
        return 0.0, 0.0
    if r.returncode or not size[0] or not size[1]:
        return 0.0, 0.0
    pics = []
    for line in r.stdout.decode("utf-8", "replace").splitlines()[2:]:
        c = line.split()
        try:
            w, h, xp, yp = int(c[3]), int(c[4]), float(c[12]), float(c[13])
        except (IndexError, ValueError):
            continue
        if c[2] == "smask" or xp <= 0 or yp <= 0:
            continue
        pics.append(((w / xp * 72) * (h / yp * 72) / (size[0] * size[1]), (xp + yp) / 2))
    if not pics:
        return 0.0, 0.0
    big = [p for p in pics if p[0] >= 0.5]
    # (a scan by a "mixed raster" tool keeps a small background and a sharp foreground: the sharp one tells the density)
    return (max(p[0] for p in pics), max(p[1] for p in big) if big else max(pics)[1])


def _render(path, page, scale, quality=QUALITY, nice=0):
    """A page as JPEG bytes (its longer side `scale` px), or raise CoverError."""
    with tempfile.TemporaryDirectory(prefix="br-cover-") as d:
        base = os.path.join(d, "p")
        try:
            r = _run(["pdftoppm", "-f", str(page), "-l", str(page), "-scale-to", str(scale), "-jpeg",
                      "-jpegopt", "quality=%d" % quality, "-singlefile", path, base], path, 60, nice)
        except (OSError, subprocess.SubprocessError) as e:
            raise CoverError("pdftoppm: %s" % e)
        if r.returncode or not os.path.exists(base + ".jpg"):
            raise CoverError("pdftoppm failed: %s" % r.stderr.decode("utf-8", "replace").strip()[:120])
        with open(base + ".jpg", "rb") as f:
            return f.read()


# ------------------------------------------------------------------ PDF
# A scan (every page a picture of a page: the text under it, if there is any, is what OCR left) whose first page is a picture
# of the same kind: the first page is the cover if it is not the colour of the paper. How far from paper counts was calibrated
# on the real library (twenty-four histories, Kronprinzenwerk, Cambridge History of China: a cover is 140 to 380 away, a title
# page 0 to 12): the ring of the first page against the ring of pages inside the book.
SCAN_PAGE = 0.75                  # share of a page one picture covers for the page to be "a picture of a page"
SCAN_RING_DIST = 42               # RGB distance of the first page's ring from the ring of the pages inside
SCAN_DARK = 120                   # luminance of the ring below which a scanned first page is a cover (cloth, leather) ...
SCAN_SAT = 0.30                   # ... and the saturation above which it is (a red cloth, a green one)
SCAN_SAME_DENSITY = (0.8, 1.25)   # the first page's picture is the book's own scan if it is of about the pixels per inch of the pages
# Any other PDF (typeset, or a scan with a cover put on it): the first page is the cover if it is mostly picture or colour, not
# a page of type: a title page, a contents page.
ART_FILLED = 0.30                 # share of the page that is not paper-white or pale grey (type, thin as it is, stays well under)
ART_MIN_ASPECT = 1.0              # height / width: a landscape page (a slide, a sheet of a catalogue) is not a book's cover


def _page_stats(jpeg):
    im = _open_image(jpeg, SIZE)
    if im is None:
        return None
    t = _thumb(im, 64)
    return {"im": im, "ring": ring_mean(t), "paper": paper_colour(t), "px": _pixels(t)}


def _filled(px):
    """Share of the page that is ink or colour, not paper: dark (luminance < 200) or clearly coloured (saturation > 0.25)."""
    return sum(1 for p in px if _lum(p) < 200 or _sat(p) > 0.25) / max(1, len(px))


def _inner_pages(n):
    """The pages inside a book that tell what its paper is like (not the covers, endpapers or plates at the ends)."""
    if n < 4:
        return [p for p in (3, n) if 1 < p <= n][:1]
    return sorted({min(n, max(3, round(n * f))) for f in (0.2, 0.45, 0.7)})


def _is_scan(path, n, size, inner, nice=0):
    """True if the book is a scan whose first page is of the same making as the pages: the pages inside are each one picture, and
    the first page's picture has about their density. Their text, if any, is an OCR layer under the picture, not type."""
    pics = [_page_picture(path, p, size, nice) for p in inner]
    if not pics or sum(c >= SCAN_PAGE for c, _ in pics) * 2 < len(pics):
        return False
    cov1, ppi1 = _page_picture(path, 1, size, nice)
    dens = sorted(p for c, p in pics if c >= 0.5)
    med = dens[len(dens) // 2] if dens else 0
    return bool(cov1 >= 0.6 and med and ppi1 and SCAN_SAME_DENSITY[0] <= ppi1 / med <= SCAN_SAME_DENSITY[1])


def pdf_cover(path, nice=0):
    """(jpeg, facts, why) of a PDF's cover, or (None, None, why) if its first page is not one. Raises CoverError."""
    n, size = _pdfinfo(path, nice)
    first = _render(path, 1, SIZE, QUALITY, nice)
    s1 = _page_stats(first)
    if s1 is None:
        raise CoverError("first page is not a picture")
    inner = _inner_pages(n)
    if _is_scan(path, n, size, inner, nice):          # a scan: is the first page the colour of the paper?
        refs = [st for st in (_page_stats(_render(path, p, 160, 70, nice)) for p in inner) if st]
        ring1 = s1["ring"]
        if not refs:
            raise CoverError("no page inside could be rendered")
        ref_ring = [sorted(r["ring"][i] for r in refs)[len(refs) // 2] for i in range(3)]
        d = _dist(ring1, ref_ring)
        dark = _lum(ring1) < SCAN_DARK and _lum(ref_ring) - _lum(ring1) > 40
        sat = _sat(ring1) > SCAN_SAT and _sat(ring1) - _sat(ref_ring) > 0.15
        why = "scan, ring %s against the pages inside %s: distance %.0f" % (ring1, ref_ring, d)
        if d >= SCAN_RING_DIST or dark or sat:
            return first, facts_of(s1["im"], "binding"), "binding: " + why
        return None, None, "paper: " + why
    f = _filled(s1["px"])                             # not a scan: is the first page a picture, or a page of type?
    if s1["im"].height / s1["im"].width < ART_MIN_ASPECT:
        return None, None, "landscape page (height / width %.2f)" % (s1["im"].height / s1["im"].width)
    if f >= ART_FILLED:
        return first, facts_of(s1["im"], "art"), "art: %.0f%% of the first page is picture or colour" % (f * 100)
    return None, None, "type: %.0f%% of the first page is not paper" % (f * 100)


# ------------------------------------------------------------------ EPUB
def _tags(root, name):
    """Every element of the tree whose tag (without its namespace) is `name`."""
    return [e for e in root.iter() if isinstance(e.tag, str) and e.tag.rsplit("}", 1)[-1] == name]


def _zip_names(z):
    return {n.lower(): n for n in z.namelist()}


def _zip_read(z, names, name):
    """The member `name` (exact, else without regard to case), or None; not one that is very large."""
    n = name if name in z.NameToInfo else names.get(name.lower())
    if not n:
        return None
    try:
        if z.getinfo(n).file_size > MAX_IMAGE_BYTES:
            return None
        return z.read(n)
    except (KeyError, OSError, zipfile.BadZipFile, RuntimeError, NotImplementedError):
        return None


_IMG_SRC_RE = re.compile(r"""<(?:img|image)\b[^>]*?(?:src|href)\s*=\s*["']([^"']+)["']""", re.I | re.S)


def _first_image_in(z, names, page, base):
    """The first picture a page (a cover.xhtml) shows, as bytes."""
    data = _zip_read(z, names, page)
    if not data:
        return None
    m = _IMG_SRC_RE.search(data.decode("utf-8", "replace"))
    if not m or m.group(1).startswith(("data:", "http:", "https:")):
        return None
    name = posixpath.normpath(posixpath.join(posixpath.dirname(page), unquote(m.group(1).split("#")[0])))
    return _zip_read(z, names, name)


def epub_cover(path):
    """(jpeg bytes, facts, why) of an EPUB's cover as its OPF names it, else its first image if it is shaped like one; None."""
    try:
        z = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile) as e:
        raise CoverError("not an EPUB: %s" % e)
    with z:
        names = _zip_names(z)
        try:
            opf = ET.fromstring(z.read("META-INF/container.xml")).find(".//{*}rootfile").get("full-path")
            root = ET.fromstring(z.read(opf))
        except (KeyError, ET.ParseError, AttributeError, zipfile.BadZipFile) as e:
            return None, None, "no OPF (%s)" % e
        base = posixpath.dirname(opf)
        items, order = {}, []
        for it in _tags(root, "item"):
            href = it.get("href")
            if not href:
                continue
            rec = (posixpath.normpath(posixpath.join(base, unquote(href.split("#")[0]))), (it.get("media-type") or "").lower(),
                   (it.get("properties") or "").split())
            items[it.get("id")] = rec
            order.append(rec)

        def image_of(rec):
            """The picture an item stands for: itself if it is one, else the first one its page shows."""
            name, mt, _ = rec
            data = _zip_read(z, names, name)
            if mt.startswith("image/") or name.lower().endswith(IMAGE_EXT):
                return data
            return _first_image_in(z, names, name, base) if data else None

        tries = []                                              # (how it was named, an item)
        for m in _tags(root, "meta"):
            if (m.get("name") or "").lower() == "cover" and m.get("content") in items:
                tries.append(("meta cover", items[m.get("content")]))
        tries += [("cover-image", rec) for rec in order if "cover-image" in rec[2]]
        for r in _tags(root, "reference"):
            if (r.get("type") or "").lower() == "cover" and r.get("href"):
                name = posixpath.normpath(posixpath.join(base, unquote(r.get("href").split("#")[0])))
                tries.append(("guide cover", (name, "", [])))
        for how, rec in tries:
            data = image_of(rec)
            im = _open_image(data, SIZE) if data else None
            if im is not None and min(im.size) >= MIN_SIDE:
                return _jpeg(im), facts_of(im, "art"), how
        first = next((rec for rec in order if rec[1].startswith("image/")), None)
        if first:
            data = _zip_read(z, names, first[0])
            im = _open_image(data, SIZE) if data else None
            if im is not None and min(im.size) >= MIN_SIDE:
                ratio = im.height / im.width
                if 1.2 <= ratio <= 1.8:
                    return _jpeg(im), facts_of(im, "art"), "first image (height/width %.2f)" % ratio
                return None, None, "first image is not shaped like a cover (height/width %.2f)" % ratio
    return None, None, "no cover named, no image"


# ------------------------------------------------------------------ CBZ
def _natural(s):
    return [int(x) if x.isdigit() else x.lower() for x in re.split(r"(\d+)", s)]


def cbz_cover(path):
    """(jpeg, facts, why): a comic archive's first image: what was scanned of a book, its binding."""
    try:
        z = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile) as e:
        raise CoverError("not a CBZ: %s" % e)
    with z:
        imgs = sorted((n for n in z.namelist() if n.lower().endswith(IMAGE_EXT) and not n.startswith("__MACOSX")
                       and not posixpath.basename(n).startswith(".")), key=_natural)
        if not imgs:
            return None, None, "no image in the archive"
        data = _zip_read(z, _zip_names(z), imgs[0])
    im = _open_image(data, SIZE) if data else None
    if im is None or min(im.size) < MIN_SIDE:
        return None, None, "first image unreadable"
    return _jpeg(im), facts_of(im, "binding"), "first image of the archive"


# ------------------------------------------------------------------ one book
def cover_of(path, nice=0):
    """(jpeg bytes, facts) of the book's cover, or None if it has none (see the top of this file for how it is looked for).
    Raises cloud.Stub for a book that is only a stub in the cloud (nothing is opened), CoverError if the file is broken or
    poppler failed: neither is a verdict on the book."""
    data, fx, _ = cover_and_why(path, nice)
    return (data, fx) if data else None


def cover_and_why(path, nice=0):
    """(jpeg, facts, why): as cover_of, with the reason in words (None, None, why when there is no cover). Same raises."""
    if cloud.is_dataless(path):
        raise cloud.Stub("%s is in the cloud only (a stub): not opened for its cover" % path)
    low = path.lower()
    if low.endswith(".epub"):
        return epub_cover(path)
    if low.endswith(".pdf"):
        return pdf_cover(path, nice)
    if low.endswith(".cbz"):
        return cbz_cover(path)
    raise CoverError("no cover for this kind of file: %s" % path)


# ------------------------------------------------------------------ the cache
_TLOCK = threading.RLock()
_MEM = {}                          # index path -> (version, entries, published)


def cache_dir():
    return os.environ.get("BR_COVERS_DIR") or os.path.join(HERE, "cache", "covers")


def _index_file():
    return os.path.join(cache_dir(), "index.json")


def jpeg_file(fp):
    return os.path.join(cache_dir(), "%s.jpg" % fp)


@contextlib.contextmanager
def _locked():
    """One writer at a time, across threads and processes (flock on a file in the cache folder)."""
    with _TLOCK:
        os.makedirs(cache_dir(), exist_ok=True)
        fd = os.open(os.path.join(cache_dir(), ".lock"), os.O_RDWR | os.O_CREAT, 0o600)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX)
            yield
        finally:
            try:
                fcntl.flock(fd, fcntl.LOCK_UN)
            finally:
                os.close(fd)


def _read_index():
    try:
        with open(_index_file(), encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _atomic_write(path, data):
    """`data` (bytes) written to a temporary file beside `path` and renamed over it."""
    fd, tmp = tempfile.mkstemp(prefix=".cover-", suffix=".tmp", dir=os.path.dirname(path))
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.chmod(tmp, 0o644)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise


def index():
    """fp -> entry ({kind, rgb, dom, w, h, v, why} or {none: true, v, why}), as it is on disk now (the caller does not change it)."""
    p = _index_file()
    try:
        st = os.stat(p)
        ver = (st.st_mtime_ns, st.st_size, st.st_ino)
    except OSError:
        ver = None
    with _TLOCK:
        hit = _MEM.get(p)
        if hit and hit[0] == ver:
            return hit[1]
    entries = _read_index() if ver else {}
    pub = {fp: {k: e[k] for k in ("kind", "rgb", "dom", "w", "h")} for fp, e in entries.items()
           if isinstance(e, dict) and not e.get("none") and all(k in e for k in ("kind", "rgb", "dom", "w", "h"))}
    with _TLOCK:
        _MEM[p] = (ver, entries, pub)
    return entries


def published():
    """fp -> {kind, rgb, dom, w, h} of the covers that are kept."""
    index()
    with _TLOCK:
        return _MEM.get(_index_file(), (None, {}, {}))[2]


def facts(fp):
    return published().get(fp) if fp else None


def jpeg_path(fp):
    """The cached picture's file, or None (no cover, not made yet)."""
    if not fp or not FP_RE.match(fp) or fp not in published():
        return None
    p = jpeg_file(fp)
    return p if os.path.isfile(p) else None


def wanted(fp):
    """True if there is no verdict (cover or none) of the present rules on the book yet."""
    e = index().get(fp)
    return not (isinstance(e, dict) and e.get("v") == VERSION and (e.get("none") or os.path.isfile(jpeg_file(fp))))


def store(fp, result, name=None, why=None):
    """Keep a verdict on a book: result = (jpeg, facts) or None for no cover. The picture first, then the index."""
    if not FP_RE.match(fp or ""):
        raise ValueError("not a fingerprint: %r" % (fp,))
    with _locked():
        cur = _read_index()
        if result:
            data, fx = result
            _atomic_write(jpeg_file(fp), data)
            entry = dict(fx)
        else:
            entry = {"none": True}
            try:
                os.remove(jpeg_file(fp))
            except OSError:
                pass
        entry.update(v=VERSION, why=why or "", name=name or "")
        cur[fp] = entry
        _atomic_write(_index_file(), json.dumps(cur, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


_FAILS = {}                        # fp -> failures so far (a book that fails three times is given the verdict "none")
FAIL_LIMIT = 3


def ensure(path, fp, nice=0, force=False):
    """Make sure the book's cover is in the cache. Returns "have" (a verdict of the present rules was kept already: pdftoppm is
    not run), "made" (a cover was made and kept), "none" (looked at, no cover: kept as such), "stub" (a stub in the cloud:
    not opened, nothing kept; later), "error" (a failure: tried again next time, and the third time kept as "none")."""
    if not force and not wanted(fp):
        return "have"
    if cloud.is_dataless(path):
        return "stub"
    try:
        data, fx, why = cover_and_why(path, nice)
    except cloud.Stub:
        return "stub"
    except ImportError:
        raise                                    # (no Pillow: not the book's fault, nothing is kept of it)
    except Exception as e:                       # (CoverError, a timeout, a picture Pillow chokes on ...)
        n = _FAILS[fp] = _FAILS.get(fp, 0) + 1
        if n >= FAIL_LIMIT:
            store(fp, None, os.path.basename(path), "failed %d times: %s" % (n, str(e)[:160]))
            _FAILS.pop(fp, None)
            return "none"
        return "error"
    _FAILS.pop(fp, None)
    store(fp, (data, fx) if data else None, os.path.basename(path), why)
    return "made" if data else "none"


def available():
    """Can covers be made here (Pillow, which the reader's Python has with poppler)?"""
    try:
        _pil()
        return True
    except ImportError:
        return False


def per_round(cfg=None):
    """How many books the server's background loop does in one round: BR_COVERS_PER_ROUND, else config.json "covers": {"per_round"}, else 20."""
    try:
        return max(1, int(os.environ.get("BR_COVERS_PER_ROUND") or ((cfg or {}).get("covers") or {}).get("per_round") or PER_ROUND))
    except (TypeError, ValueError):
        return PER_ROUND


def etag(fp):
    """A strong ETag of the cached picture (its time and size), or None."""
    p = jpeg_path(fp)
    if not p:
        return None
    try:
        st = os.stat(p)
    except OSError:
        return None
    return '"%x-%x"' % (st.st_mtime_ns, st.st_size)


def disk_bytes():
    """What the cache takes on the disk."""
    total = 0
    try:
        for n in os.listdir(cache_dir()):
            try:
                total += os.path.getsize(os.path.join(cache_dir(), n))
            except OSError:
                pass
    except OSError:
        pass
    return total
