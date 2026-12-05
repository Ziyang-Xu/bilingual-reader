"""Serve the reader on http://127.0.0.1:8765 plus a small JSON API.

Static files: web/ with `Cache-Control: no-cache` (pages are rebuilt in the background,
so the browser must revalidate instead of reusing stale copies).

API (all JSON):
  GET    /api/search?q=..&book=..&limit=..   full-text search over every built page (English + Chinese)
  GET    /api/toc?book=..                    table of contents (EPUB nav / PDF outline) -> [{title, page, level}]
  GET    /api/notes                          all notes
  POST   /api/notes                          create  {book, page, anchors:[{page,sid,en,zh}], text, tags}
  PUT    /api/notes/<id>                     update  {text, tags}
  DELETE /api/notes/<id>
  GET    /api/state, PUT /api/state          reading progress + bookmarks {progress:{book:page}, bookmarks:[...]}
  GET    /api/page?book=..&p=..&w=..[&bg=1]  a PDF page as JPEG, rendered from the book itself at the width
                                             the screen needs (bg=1: with its text painted over, under the
                                             translation); kept in memory for a while, never on disk
  GET    /data/<book>/book/<file>            an EPUB's files, read from the .epub itself (nothing unpacked)
  GET    /api/face?book=..&p=..&side=verso|recto&cfg=..[&fit=..][&hr=..]   a sheet as the reader draws it (PNG), for the page
                                             turn (faces.py); fit: the reader's own type sizes for the translation
  GET    /api/fit?book=..&p=..&cfg=..        the type sizes of that page's translation, set as the reader sets
                                             them (faces.py): taken instead of fitting the page as it turns
  GET    /api/library                        the library folder as a tree of books with translation progress,
                                             the running translation and the model service state
  PUT    /api/native                         {path, native}: a book of the library read as printed, or translated
Books needing no translation (Chinese ones) are made ready to be read as printed (native.py) as the library
is looked at, and every minute; data/books.json lists them with the translated ones.

Notes and state live in notes/ (plain JSON, written atomically, previous version kept as .bak)."""
import functools
import glob
import http.server
import json
import os
import posixpath
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
import zipfile
import zlib
from collections import OrderedDict
import xml.etree.ElementTree as ET
from urllib.parse import parse_qs, unquote, urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, "web")
DATA = os.path.join(WEB, "data")
NOTES_DIR = os.path.join(HERE, "notes")
NOTES = os.path.join(NOTES_DIR, "notes.json")
TITLES = os.path.join(NOTES_DIR, "titles.json")      # 书名的中文（挑书时的提示），可手改
READING = os.path.join(HERE, "cache", "reading.json")   # heartbeat of the reader in use
STATE = os.path.join(NOTES_DIR, "state.json")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
LOCK = threading.Lock()
# poppler (pdfinfo, pdftotext, pdftohtml, pdftoppm) is in Homebrew's bin, which is not on the PATH
# an app opened from Finder, the Dock or at login is given (/usr/bin:/bin:/usr/sbin:/sbin)
for _bin in ("/usr/local/bin", "/opt/homebrew/bin"):
    if os.path.isdir(_bin) and _bin not in os.environ.get("PATH", "").split(os.pathsep):
        os.environ["PATH"] = _bin + os.pathsep + os.environ.get("PATH", "")


# ---------------------------------------------------------------- storage
def read_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if os.path.exists(path):
        shutil.copyfile(path, path + ".bak")          # one step of undo for a bad write
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def translated_books():
    return read_json(os.path.join(DATA, "books.json"), [])


NATIVE = None                       # books read as printed (native.py), once the server runs


def books():
    """Every book the reader has: the translated ones (books.json) and those read as printed."""
    reg = translated_books()
    if not NATIVE:
        return reg
    built = [b for b in reg if b.get("pages")]
    ids, fps = {b.get("id") for b in built}, {b.get("fingerprint") for b in built}
    mine = [e for e in NATIVE.books() if e["id"] not in ids and e["fingerprint"] not in fps]
    ids = {e["id"] for e in mine}
    return [b for b in reg if b.get("id") not in ids] + mine


def source_of(book_id):
    """The book file itself (PDF or EPUB), if it is still where books.json says."""
    b = next((b for b in books() if b.get("id") == book_id), None)
    src = b and b.get("source")
    return src if src and os.path.exists(src) else None


# ---------------------------------------------------------------- books read in place
# Nothing derived from a book is kept on disk but its text: PDF pages are rendered when they are
# shown, at the size the screen needs, and an EPUB's pages are read out of the .epub.
_ZIPS = {}


class SharedZip:
    """An .epub held open for the server's threads, read one at a time (read together, now and then
    one got another's bytes: a bad CRC); opened afresh once if a read fails."""
    def __init__(self, src):
        self.src, self.z, self.lock = src, zipfile.ZipFile(src), threading.Lock()

    def read(self, name):
        with self.lock:
            try:
                return self.z.read(name)
            except (zipfile.BadZipFile, zlib.error, OSError):
                self.z.close()
                self.z = zipfile.ZipFile(self.src)
                return self.z.read(name)


def epub_zip(book_id):
    src = source_of(book_id)
    if not src or not src.lower().endswith(".epub"):
        return None
    with LOCK:
        z = _ZIPS.get(book_id)
        if z is None or z.src != src:
            z = _ZIPS[book_id] = SharedZip(src)
        return z


class PageImages:
    """JPEGs of PDF pages, rendered with pdftoppm (about 0.1 s a page), the last few in memory."""
    MAX_BYTES = 150 << 20

    def __init__(self):
        self.cache, self.size, self.lock = OrderedDict(), 0, threading.Lock()

    def get(self, book_id, p, w, bg):
        key = (book_id, p, w, bg)
        with self.lock:
            if key in self.cache:
                self.cache.move_to_end(key)
                return self.cache[key]
        data = self.render(book_id, p, w, bg)
        if data:
            with self.lock:
                self.cache[key] = data
                self.size += len(data)
                while self.size > self.MAX_BYTES:
                    self.size -= len(self.cache.popitem(last=False)[1])
        return data

    def render(self, book_id, p, w, bg):
        src = source_of(book_id)
        stored = os.path.join(DATA, book_id, "p%03d%s.jpg" % (p, "_bg" if bg else ""))
        if not src or not src.lower().endswith(".pdf"):
            return open(stored, "rb").read() if os.path.exists(stored) else None
        tmp = os.path.join(HERE, "cache", "tmp")
        os.makedirs(tmp, exist_ok=True)
        base = os.path.join(tmp, "%s-%d-%d-%d" % (book_id, p, w, threading.get_ident()))
        try:
            subprocess.run(["pdftoppm", "-f", str(p), "-l", str(p), "-scale-to-x", str(w), "-scale-to-y", "-1",
                            "-jpeg", "-jpegopt", "quality=88", "-singlefile", src, base],
                           check=True, capture_output=True, timeout=60)
            out = base + ".jpg"
            if bg:
                # the text lines painted over with the paper around them (build.erase_text)
                d = read_json(os.path.join(DATA, book_id, "p%03d.json" % p), {})
                boxes = d.get("boxes") or [[x, y, x + w_, y + h_] for para in d.get("paras", [])
                                           for s_ in para for x, y, w_, h_ in s_.get("rects", [])]
                build_module().erase_text(out, base + "_bg.jpg", boxes, 1, 1)
                out = base + "_bg.jpg"
            return open(out, "rb").read()
        except (OSError, subprocess.SubprocessError):
            return open(stored, "rb").read() if os.path.exists(stored) else None
        finally:
            for f in (base + ".jpg", base + "_bg.jpg", base + "_bg.jpg.tmp.jpg"):
                if os.path.exists(f):
                    os.remove(f)


PAGES = PageImages()


# ---------------------------------------------------------------- the stack of pages
# Each page's parchment is grown from a hash of its text (web/parchment.js, seedOf); the reader
# shows the book's stacks of pages with each page's own edge. The hashes of a whole book, worked
# out once (and again only when a page was rebuilt), exactly as the browser does: FNV-1a over the
# UTF-16 code units of the page number and its English text (the first ~3000 units).
_LEAVES = {}


def fnv1a_utf16(text):
    h = 0x811c9dc5
    data = text.encode("utf-16-le")
    for i in range(0, len(data), 2):
        h ^= data[i] | (data[i + 1] << 8)
        h = (h * 0x01000193) & 0xffffffff
    return h


def page_hash(p, d):
    s, n = str(p), len(str(p))
    for para in (d or {}).get("paras", []):
        for x in para:
            en = x.get("en") or ""
            s += en
            n += len(en.encode("utf-16-le")) // 2
            if n > 3000:
                break
    return fnv1a_utf16(s)


def leaf_hashes(book_id):
    b = next((b for b in books() if b.get("id") == book_id), None)
    if not b:
        return []
    n = b.get("total") or max(b.get("pages") or [0])
    d = os.path.join(DATA, book_id)
    stamp = max((os.path.getmtime(os.path.join(d, f)) for f in os.listdir(d) if f.endswith(".json")), default=0) if os.path.isdir(d) else 0
    hit = _LEAVES.get(book_id)
    if hit and hit[0] == (n, stamp):
        return hit[1]
    out = [page_hash(p, read_json(os.path.join(d, "p%03d.json" % p), None)) for p in range(1, n + 1)]
    _LEAVES[book_id] = ((n, stamp), out)
    return out


# ---------------------------------------------------------------- search
class Index:
    """Sentences of every built page, reloaded per file when its mtime changes."""
    def __init__(self):
        self.pages = {}          # path -> (mtime, book, page, [(sid, en, zh, en_lower, zh_lower)])

    def refresh(self):
        seen = set()
        for path in glob.glob(os.path.join(DATA, "*", "p[0-9]*[0-9].json")):
            seen.add(path)
            try:
                mt = os.stat(path).st_mtime
            except OSError:
                continue
            old = self.pages.get(path)
            if old and old[0] == mt:
                continue
            d = read_json(path, None)
            if not d:
                continue
            sents = [(s["id"], s["en"], s.get("zh") or "", s["en"].lower(), (s.get("zh") or "").lower())
                     for para in d.get("paras", []) for s in para]
            book = os.path.basename(os.path.dirname(path))
            page = int(os.path.basename(path)[1:-5])
            self.pages[path] = (mt, book, page, sents)
        for path in set(self.pages) - seen:
            del self.pages[path]

    def search(self, q, book=None, limit=300):
        terms = [t for t in q.lower().split() if t]
        if not terms:
            return {"hits": [], "total": 0, "per_book": {}}
        with LOCK:
            self.refresh()
            pages = sorted(self.pages.values(), key=lambda v: (v[1], v[2]))
        hits, total, per_book = [], 0, {}
        for _, b, p, sents in pages:
            if book and b != book:
                continue
            for i, (sid, en, zh, el, zl) in enumerate(sents):
                if all(t in el or t in zl for t in terms):
                    total += 1
                    per_book[b] = per_book.get(b, 0) + 1
                    if len(hits) < limit:
                        hits.append({"book": b, "page": p, "sid": sid, "en": en, "zh": zh})
        return {"hits": hits, "total": total, "per_book": per_book}


INDEX = Index()


# ---------------------------------------------------------------- library
CONFIG = os.path.expanduser("~/Library/Application Support/BilingualReader/config.json")
LIB_CACHE = os.path.join(HERE, "cache", "library-cache.json")   # path -> [mtime, size, fingerprint, pages, title, version, page mm]
_lib_cache = None
_build = None


_build_lock = threading.Lock()


def build_module():
    """build.py, for its fingerprint and page counting (same rules as the translator)."""
    global _build
    with _build_lock:                # (requests come on threads: none is given it half loaded)
        if _build is None:
            import importlib.util
            spec = importlib.util.spec_from_file_location("build", os.path.join(HERE, "build.py"))
            m = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(m)
            _build = m
    return _build


def library_root():
    lib = os.environ.get("BR_LIBRARY") or read_json(CONFIG, {}).get("library")
    if lib:
        return os.path.abspath(os.path.expanduser(lib))
    srcs = [b.get("source") for b in translated_books() if b.get("source")]
    return os.path.commonpath(srcs) if srcs else None


def lock_alive():
    try:
        pid = int(open(os.path.join(HERE, "cache", "run.lock")).read().split()[0])
        os.kill(pid, 0)
        return True
    except (OSError, ValueError, IndexError):
        return False


def page_mm(path):
    """A book's page size in mm [width, height], as the reader takes it (app.js, pageMm): a PDF's
    first page (points); a fixed-layout EPUB's first page (CSS px at 96 an inch, or 192 for pages laid
    out at twice that). [0, 0] where it cannot be told (a reflowable EPUB)."""
    try:
        if path.lower().endswith(".pdf"):
            info = subprocess.run(["pdfinfo", path], capture_output=True, text=True, errors="replace", timeout=20).stdout
            m = re.search(r"Page size:\s*([\d.]+) x ([\d.]+) pts", info)
            if not m:
                return [0, 0]
            w, h = float(m.group(1)), float(m.group(2))
            r = re.search(r"Page rot:\s*(\d+)", info)
            if r and int(r.group(1)) % 180 == 90:
                w, h = h, w
            return [round(w / 72 * 25.4, 1), round(h / 72 * 25.4, 1)]
        bk = build_module().open_book(path, "x", 130)
        for name in bk.spine[:6]:
            vp = re.search(r'content="width=([\d.]+),\s*height=([\d.]+)"', bk.z.read(name).decode("utf-8", "replace"))
            if vp:
                w, h = float(vp.group(1)), float(vp.group(2))
                inch = w / 96 / (2 if w / 96 > 12 else 1)
                return [round(inch * 25.4, 1), round(inch * h / w * 25.4, 1)]
    except Exception:
        pass
    return [0, 0]


def library():
    global _lib_cache
    if _lib_cache is None:
        _lib_cache = read_json(LIB_CACHE, {})
    root = library_root()
    registered = translated_books()
    by_src = {b.get("source"): b for b in registered}
    by_fp = {b.get("fingerprint"): b for b in registered if b.get("fingerprint")}
    skipped = read_json(os.path.join(HERE, "cache", "skipped.json"), {})
    st = read_json(os.path.join(HERE, "cache", "status.json"), {})
    running = lock_alive()
    files = []
    if root and os.path.isdir(root):
        for d, sub, names in os.walk(root):
            sub[:] = sorted(x for x in sub if not x.startswith(".") and os.path.join(d, x) != HERE
                            and not build_module().is_project(os.path.join(d, x)))
            files += [os.path.join(d, n) for n in names if n.lower().endswith((".pdf", ".epub")) and not n.startswith(".")]
    # same order as the translator: EPUBs, then top-level books first, then by path
    files.sort(key=lambda f: (not f.lower().endswith(".epub"), f.count(os.sep), f.lower()))
    out, dirty, seen_ids = [], False, set()
    for order, f in enumerate(files):
        try:
            fs = os.stat(f)
        except OSError:
            continue
        c = _lib_cache.get(f)
        if not c or len(c) < 6 or c[0] != fs.st_mtime or c[1] != fs.st_size:
            c = [fs.st_mtime, fs.st_size, None, None, None, 2]  # mtime, size, fingerprint, pages, title, version
            _lib_cache[f], dirty = c, True
        b = by_src.get(f)
        if b is None:
            if c[2] is None:
                try:
                    c[2], dirty = build_module().fingerprint(f), True
                except OSError:
                    pass
            b = by_fp.get(c[2])
        total = (b or {}).get("total") or c[3]
        if c[3] is None or c[4] is None:
            try:
                bk = build_module().open_book(f, "x", 130)
                c[3], dirty = bk.npages, True
                c[4] = build_module().nice_title(f, bk.meta_title, bk.kind).rsplit(" (", 1)[0]
                total = total or bk.npages
            except Exception:
                c[4] = c[4] or ""
        if len(c) < 7:
            c.append(page_mm(f)); dirty = True
        done = len((b or {}).get("pages", []))
        if b is not None:
            seen_ids.add(b["id"])
        if b is not None and running and st.get("book_id") == b["id"]:
            state = "current"
        elif f in skipped:
            state = "skipped"
        elif b is not None and total and done >= total:
            state = "done"
        elif done:
            state = "partial"
        else:
            state = "queued"
        entry = {"path": os.path.relpath(f, root), "kind": "epub" if f.lower().endswith(".epub") else "pdf",
                 "size": fs.st_size, "order": order, "id": (b or {}).get("id"),
                 "title": (b or {}).get("title"), "meta": c[4] or None, "done": done, "total": total, "state": state,
                 "mm": c[6] if c[6][0] else None, "reason": skipped.get(f)}
        # needing no translation (not one translated before): read as printed, once made ready
        if NATIVE and not done and state != "current":
            if c[2] is None:
                try:
                    c[2], dirty = build_module().fingerprint(f), True
                except OSError:
                    pass
            flag = c[2] and build_module().native_flag(f, c[2], detect=False)
            if c[2] and flag is None:
                NATIVE.want(f, c[2])                          # (told in the background)
            elif flag:
                e = NATIVE.ready(c[2])
                if not e:
                    NATIVE.want(f, c[2])
                elif e.get("origin") != f:                    # moved: followed
                    e = dict(e, origin=f, source=f if e["source"] == e["origin"] else e["source"])
                    NATIVE.put(c[2], e)
                if e:
                    entry.update(state="native", id=e["id"], title=e["title"], done=e["real"], total=e["real"],
                                 mm=e["mm"], reason=None, native=True)
                else:
                    why = NATIVE.failed.get(c[2])
                    entry.update(state="skipped" if why else "preparing", id=None, done=0, reason=why, native=True)
        out.append(entry)
    if dirty:
        try:
            os.makedirs(os.path.dirname(LIB_CACHE), exist_ok=True)
            tmp = LIB_CACHE + ".tmp"
            with open(tmp, "w") as fh:
                json.dump(_lib_cache, fh)
            os.replace(tmp, LIB_CACHE)
        except OSError:
            pass
    elsewhere = [{"id": b["id"], "title": b.get("title"), "done": len(b.get("pages", [])), "total": b.get("total"),
                  "source": b.get("source")} for b in registered if b["id"] not in seen_ids]
    try:
        import urllib.request
        model = json.loads(urllib.request.urlopen("http://127.0.0.1:8090/service/status", timeout=0.5).read())
    except Exception:
        model = None
    todo = [x for x in out if x["state"] != "skipped" and not x.get("native")]
    return {
        "root": root, "books": out, "elsewhere": elsewhere, "model": model,
        "job": {"running": running, "state": st.get("state") if running else ("finished" if st.get("state") == "finished" else "stopped"),
                "book": st.get("book"), "book_id": st.get("book_id"), "page": st.get("page"), "pages": st.get("pages")},
        "totals": {"books": len(todo), "books_done": sum(x["state"] == "done" for x in todo),
                   "pages": sum(x["total"] or 0 for x in todo), "pages_done": sum(x["done"] for x in todo),
                   "skipped": sum(x["state"] == "skipped" for x in out), "native": sum(x["state"] == "native" for x in out)},
    }


# ---------------------------------------------------------------- table of contents
TOC_CACHE = {}


def epub_toc(book_id):
    z = epub_zip(book_id)
    if z is None:
        return epub_toc_unpacked(book_id)
    try:
        opf_path = ET.fromstring(z.read("META-INF/container.xml")).find(".//{*}rootfile").get("full-path")
        tree = ET.ElementTree(ET.fromstring(z.read(opf_path)))
    except (KeyError, ET.ParseError, AttributeError):
        return []
    read = lambda n: z.read(n).decode("utf-8", "replace")
    return toc_from_opf(tree, posixpath.dirname(opf_path), read, posixpath)


def epub_toc_unpacked(book_id):
    root = os.path.join(DATA, book_id, "book")
    opf = glob.glob(os.path.join(root, "**", "*.opf"), recursive=True)
    if not opf:
        return []
    read = lambda n: open(n, encoding="utf-8", errors="replace").read()
    return toc_from_opf(ET.parse(opf[0]), os.path.dirname(opf[0]), read, os.path)


def toc_from_opf(tree, base, read, path_mod):
    man = {i.get("id"): i for i in tree.find("{*}manifest")}
    # page numbers = 1-based spine positions, exactly as build.py counts them
    spine = [path_mod.normpath(path_mod.join(base, man[r.get("idref")].get("href"))) for r in tree.find("{*}spine")]
    page_of = {p: i + 1 for i, p in enumerate(spine)}
    nav = next((i for i in man.values() if "nav" in (i.get("properties") or "")), None)
    if nav is None:
        return []
    nav_path = path_mod.normpath(path_mod.join(base, nav.get("href")))
    html = read(nav_path)
    body = html[html.find("<nav"):html.find("</nav>")] if "<nav" in html else html
    out, level = [], 0
    for m in re.finditer(r"<(/?)ol\b|<a\b[^>]*href=\"([^\"#]*)[^\"]*\"[^>]*>(.*?)</a>", body, re.S):
        if m.group(1) is not None and m.group(0).startswith("<"):
            if m.group(0).startswith("</ol"):
                level -= 1
                continue
            if m.group(0).startswith("<ol"):
                level += 1
                continue
        href, label = m.group(2), m.group(3)
        if href is None:
            continue
        path = path_mod.normpath(path_mod.join(path_mod.dirname(nav_path), unquote(href)))
        title = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", label)).strip()
        if title and path in page_of:
            out.append({"title": title, "page": page_of[path], "level": max(0, level - 1)})
    return out


def pdf_toc(source):
    try:
        xml = subprocess.run(["pdftohtml", "-xml", "-stdout", "-i", "-q", "-f", "1", "-l", "1", source],
                             capture_output=True, text=True, errors="replace", timeout=60).stdout
    except (OSError, subprocess.TimeoutExpired):
        return []
    start = xml.find("<outline>")
    if start < 0:
        return []
    out, level = [], 0
    for m in re.finditer(r"<(/?)outline>|<item page=\"(\d+)\">(.*?)</item>", xml[start:], re.S):
        if m.group(1) == "":
            level += 1
        elif m.group(1) == "/":
            level -= 1
        else:
            title = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", m.group(3)))
            title = title.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"').strip()
            if title:
                out.append({"title": title, "page": int(m.group(2)), "level": max(0, level - 1)})
    return out


def toc(book_id):
    if book_id in TOC_CACHE:
        return TOC_CACHE[book_id]
    b = next((x for x in books() if x["id"] == book_id), None)
    if not b:
        return []
    res = epub_toc(book_id) if b.get("kind") == "epub" else pdf_toc(b.get("source", ""))
    if b.get("native"):                     # (its pages numbered as printed; read there in spreads)
        res = [dict(e, label=e["page"], page=e["page"] // 2 + 1) for e in res]
    TOC_CACHE[book_id] = res
    return res


# ---------------------------------------------------------------- HTTP
class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def body_json(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")

    def end_headers(self):
        if not getattr(self, "cached", False):
            self.send_header("Cache-Control", "no-cache")
        http.server.BaseHTTPRequestHandler.end_headers(self)

    def send_bytes(self, data, ctype, cache=False):
        self.cached = cache
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        if cache:
            self.send_header("Cache-Control", "max-age=604800")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.cached = False
        u = urlparse(self.path)
        if u.path == "/data/books.json":
            return self.send_json(books())
        m = re.fullmatch(r"/data/([\w.-]+)/book/(.+)", u.path)
        if m and not os.path.exists(os.path.join(DATA, m.group(1), "book")):
            return self.epub_file(m.group(1), unquote(m.group(2)))
        if not u.path.startswith("/api/"):
            return super().do_GET()
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if u.path == "/api/page":
            try:
                p, w = int(q.get("p", 0)), min(4000, max(300, int(q.get("w", 1400))))
            except ValueError:
                return self.send_json({"error": "bad page"}, 400)
            data = PAGES.get(q.get("book", ""), p, w, q.get("bg") == "1")
            if not data:
                return self.send_json({"error": "no such page"}, 404)
            return self.send_bytes(data, "image/jpeg", cache=True)
        if u.path == "/api/face":
            # a picture of one sheet, for the page turn (faces.py)
            try:
                from faces import FACES
                cfg = json.loads(q.get("cfg", "{}"))
                fit = json.loads(q["fit"]) if q.get("fit") else None
                side = q.get("side", "verso")
                # (hr: a sheet at that many times the screen's pixels, for the reading glass)
                hr = min(3.0, max(1.0, float(q.get("hr", 1)))) if side in ("verso", "recto") else 1.0
                data = FACES.get(PORT, cfg, q.get("book", ""), int(q.get("p", 0)), side, fit, round(hr, 2))
            except Exception as e:
                return self.send_json({"error": str(e)}, 503)
            if not data:
                return self.send_json({"error": "no such page"}, 404)
            return self.send_bytes(data, "image/png")
        if u.path == "/api/fit":
            # the type sizes of a page's translation as set for its picture (faces.py)
            try:
                from faces import FACES
                data = FACES.fit(PORT, json.loads(q.get("cfg", "{}")), q.get("book", ""), int(q.get("p", 0)))
            except Exception as e:
                return self.send_json({"error": str(e)}, 503)
            return self.send_json(data) if data else self.send_json({"error": "no such page"}, 404)
        if u.path == "/api/search":
            return self.send_json(INDEX.search(q.get("q", ""), q.get("book") or None, int(q.get("limit", 300))))
        if u.path == "/api/leaves":
            return self.send_json(leaf_hashes(q.get("book", "")))
        if u.path == "/api/toc":
            return self.send_json(toc(q.get("book", "")))
        if u.path == "/api/notes":
            return self.send_json(read_json(NOTES, []))
        if u.path == "/api/titles":
            return self.send_json(read_json(TITLES, {}))
        if u.path == "/api/state":
            return self.send_json(read_json(STATE, {"progress": {}, "bookmarks": []}))
        if u.path == "/api/library":
            with LOCK:
                return self.send_json(library())
        self.send_json({"error": "not found"}, 404)

    def epub_file(self, book_id, name):
        z = epub_zip(book_id)
        name = posixpath.normpath(name)
        if z is None or name.startswith(("/", "..")):
            return self.send_json({"error": "not found"}, 404)
        try:
            data = z.read(name)
        except KeyError:
            return self.send_json({"error": "not found"}, 404)
        ctype = self.guess_type(name)
        if name.endswith((".xhtml", ".html", ".css")):
            ctype += "; charset=utf-8"
        self.send_bytes(data, ctype, cache=True)

    def do_POST(self):
        if urlparse(self.path).path == "/api/hold":
            # a page is being turned: the translator pauses a moment (app/model_service.py, hold)
            # {"s": seconds}: from now, as long as the turn needs
            try:
                secs = float(self.body_json().get("s", 1.4))
            except (ValueError, AttributeError):
                secs = 1.4
            def hold():
                try:
                    import urllib.request
                    urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8090/service/hold", data=json.dumps({"s": secs}).encode(),
                                                                  method="POST"), timeout=1).read()
                except Exception:
                    pass
            threading.Thread(target=hold, daemon=True).start()
            return self.send_json({})
        if urlparse(self.path).path == "/api/reading":
            # the reader is in use: the model service yields the GPU (app/model_service.py, Gate)
            n = self.body_json()
            now = time.time()
            r = read_json(READING, {})
            r["seen"] = now
            if n.get("input"):
                r["input"] = now
            write_json(READING, r)
            return self.send_json({})
        if urlparse(self.path).path != "/api/notes":
            return self.send_json({"error": "not found"}, 404)
        n = self.body_json()
        now = time.strftime("%Y-%m-%dT%H:%M:%S")
        note = {"id": uuid.uuid4().hex[:12], "book": n.get("book"), "page": n.get("page"),
                "anchors": n.get("anchors", []), "text": n.get("text", ""), "tags": n.get("tags", []),
                "created": now, "updated": now}
        with LOCK:
            notes = read_json(NOTES, [])
            notes.append(note)
            write_json(NOTES, notes)
        self.send_json(note)

    def do_PUT(self):
        path = urlparse(self.path).path
        if path == "/api/state":
            st = self.body_json()
            with LOCK:
                write_json(STATE, st)
            return self.send_json(st)
        if path == "/api/native":
            return self.set_native(self.body_json())
        m = re.fullmatch(r"/api/notes/(\w+)", path)
        if not m:
            return self.send_json({"error": "not found"}, 404)
        n = self.body_json()
        with LOCK:
            notes = read_json(NOTES, [])
            note = next((x for x in notes if x["id"] == m.group(1)), None)
            if not note:
                return self.send_json({"error": "no such note"}, 404)
            for k in ("text", "tags", "anchors", "page"):
                if k in n:
                    note[k] = n[k]
            note["updated"] = time.strftime("%Y-%m-%dT%H:%M:%S")
            write_json(NOTES, notes)
        self.send_json(note)

    def set_native(self, n):
        """A book of the library read as printed (no translation) from now on, or translated."""
        root = library_root()
        f = os.path.normpath(os.path.join(root or "/", n.get("path") or ""))
        if not NATIVE or not root or not f.startswith(root + os.sep) or not os.path.isfile(f):
            return self.send_json({"error": "no such book"}, 404)
        b = build_module()
        fp = b.fingerprint(f)
        if any(x.get("pages") and (x.get("fingerprint") == fp or x.get("source") == f) for x in translated_books()):
            return self.send_json({"error": "已经翻译过的书"}, 409)
        with LOCK:
            chosen = read_json(b.NATIVE_SET, {})
            chosen[fp] = bool(n.get("native"))
            write_json(b.NATIVE_SET, chosen)
        if n.get("native"):
            NATIVE.failed.pop(fp, None)
            NATIVE.want(f, fp)
        else:
            NATIVE.drop(fp)
        TOC_CACHE.clear()
        return self.send_json({"ok": True})

    def do_DELETE(self):
        m = re.fullmatch(r"/api/notes/(\w+)", urlparse(self.path).path)
        if not m:
            return self.send_json({"error": "not found"}, 404)
        with LOCK:
            notes = read_json(NOTES, [])
            write_json(NOTES, [x for x in notes if x["id"] != m.group(1)])
        self.send_json({"ok": True})


def watch_library():
    """The library looked through now and then, so that books needing no translation are made
    ready as soon as they are put there."""
    time.sleep(3)
    while True:
        try:
            with LOCK:
                library()
        except Exception as e:
            print("library: %s" % e)
        time.sleep(60)


class Server(http.server.ThreadingHTTPServer):
    # (a page asks for its scripts, pictures and data at once, each on a connection of its own: the
    # queue of them longer than Python's five, else one was refused now and then, and the page half
    # started: the page-turn pictures waited a minute for it)
    request_queue_size = 128


def lean_malloc():
    """macOS keeps the big blocks a process frees: the page-turn pictures (several MB each, through
    several copies) left well over a gigabyte held after a reading session. Asked not to, which it
    only heeds from the start: the process started again in place, once (the same process id)."""
    if sys.platform != "darwin":
        return
    if "MallocLargeCache" not in os.environ:
        os.environ["MallocLargeCache"] = "0"
        flags = ["-E"] if sys.flags.ignore_environment else []
        os.execv(sys.executable, [sys.executable, *flags, *sys.argv])
    del os.environ["MallocLargeCache"]        # (not handed on to Chrome and the rest)


if __name__ == "__main__":
    lean_malloc()
    srv = Server(("127.0.0.1", PORT), functools.partial(Handler, directory=WEB))
    try:
        import native
        NATIVE = native.Shelf(build_module())
        threading.Thread(target=watch_library, daemon=True).start()
    except Exception as e:
        print("books read as printed not available: %s" % e)
    print("serving %s on http://127.0.0.1:%d" % (WEB, PORT))
    srv.serve_forever()
