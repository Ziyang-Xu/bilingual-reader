"""Serve the reader on http://127.0.0.1:8765 plus a small JSON API.

Static files: web/ with `Cache-Control: no-cache` (pages are rebuilt in the background,
so the browser must revalidate instead of reusing stale copies): each with an ETag (its mtime and
size) answered by 304 when the browser's copy is current, and the text ones (.js .css .json .html
.svg) gzipped for a browser that takes it (the compressed copies kept in memory, by file and
version). The server's own Python changed
on disk: it starts itself again in place (watch_sources), so a refresh of the browser is enough.

API (all JSON):
  GET    /api/search?q=..&book=..&limit=..   full-text search over every built page (English + Chinese)
         (&first=<book>: its finds first; &per=N: at most N of any one book, per_book counting them all)
  GET    /api/toc?book=..                    table of contents (EPUB nav / PDF outline) -> [{title, page, level}]
  GET    /api/notes                          all notes
  POST   /api/notes                          create  {book, page, anchors:[{page,sid,en,zh}], text, tags}
  PUT    /api/notes/<id>                     update  {text, tags}
  DELETE /api/notes/<id>
  GET    /api/diary[?from=..&to=..]          the reading diary, by day and book (diary.py) -> {today, days}
  GET    /api/finished -> {books}, PUT /api/finished {book, page, side, x, y}, DELETE /api/finished/<book>
                                             the books read to their end, and where the seal stands (finished.py)
  GET    /api/places?book=<id>               the places the book speaks of, and in which sentences (places.py) -> {places}
  GET    /api/cards, POST /api/cards {w, lemma, zh, de, tr, book, page, sid}, PUT /api/cards/<id> {ok | note | zh}, DELETE /api/cards/<id>
  POST   /api/speak {text, lang, rate}       a sentence read aloud (speak.py) -> audio/mp4; 404 {error} when the Mac has no voice for it
                                             the words looked up, on cards (wordcards.py) -> {today, cards} | {card, new} | card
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
                                             each book has "cover": {kind: binding|art, rgb, dom, w, h} or null (bookcovers.py)
  GET    /api/cover?id=..|fp=..              the book's own cover, a JPEG of at most 900 px (made in the background from the EPUB's cover
                                             image or the PDF's first page; ETag, max-age one day); 404 if it has none or is not made yet
  GET    /api/shelves, PUT /api/shelves       bookcase categories {overrides, merges, names, colors}
  GET    /api/map, PUT /api/map               world map markers & drawings {markers, drawings, prefs}
  PUT    /api/native                         {path, native}: a book of the library read as printed, or translated
  POST   /api/prepare                        {path or id[, inbox, storage]}: the book made ready to be read, first in the queue, whatever
                                             else waits (a book in the cloud is downloaded then) -> {status, id, fp}; "ready" only
                                             when the book can be opened without waiting for the cloud, "fetching": its pages are
                                             known but its file is still on its way (ask again)
                                             ("down": true with it: Google Drive is not running, nothing will come)
  POST   /api/drive                          Google Drive for desktop started (the reader's button) -> {started}
  GET    /api/prepare?path=..[&inbox=1]      the same asked again (nothing started): status ready | fetching | preparing | failed | cloud
  GET    /api/local                          the rack: the cloud books kept on this machine (notes/state.json "local", oldest first,
                                             at most config cloud.local_books, 8), each ready | preparing | cloud | failed
  POST   /api/local                          {add: path[, open, desk, keep]}: the book made ready and put on the rack; the oldest beyond
                                             its size given back (a stub in the cloud again), but the open book (open: id), those on the
                                             desk (desk: [ids]) and keep: [ids]; {clear: true[, open, keep, sweep]}: all given back but the open book;
                                             {sync: true, desk: [ids, latest first], open: id|null}: the desk's books are the rack's
                                             (notes/state.json "desk"), every other book given back but the open one and those pending
  PUT    /api/translate                      {on}: the one switch for translating at all (config.json "translate", off
                                             to start with; the menu-bar app runs or stops the job by it)
No book is translated unless asked for: every book of the library is made ready to be read as printed
(native.py) as the library is looked at, and every minute; data/books.json lists them with the translated
ones (a book is one or the other: the reader's choice, the other's pages stay on disk).

Notes and state live in notes/ (plain JSON, written atomically, previous version kept as .bak)."""
import atexit
from bisect import bisect_right
import concurrent.futures
import contextlib
import datetime
import email.utils
import functools
import glob
import gzip
import hashlib
import http.server
import io
import json
import os
import posixpath
import re
import shutil
import stat
import struct
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import zipfile
import zlib
from collections import OrderedDict
import xml.etree.ElementTree as ET
from urllib.parse import parse_qs, unquote, urlparse

import bookcovers as covers
import cloud
import confio
import diary
import finished
import places
import speak
import wordcards
from flights import Flights

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, "web")
DATA = os.path.join(WEB, "data")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 8765
# a server on another port than the reader's own is a test server: it works on a copy of the notes, thrown away with it, and
# gives no book back to the cloud (what a server notes by itself, the books read last and those kept here, was shared with the reader's own)
SCRATCH = __name__ == "__main__" and PORT != 8765
NOTES_DIR = os.path.join(HERE, "notes")
if SCRATCH:
    _own = NOTES_DIR
    NOTES_DIR = os.path.join(tempfile.gettempdir(), "bilingual-reader-notes-%d" % PORT)
    shutil.rmtree(NOTES_DIR, ignore_errors=True)
    if os.path.isdir(_own):
        shutil.copytree(_own, NOTES_DIR)
    else:
        os.makedirs(NOTES_DIR)
NOTES = os.path.join(NOTES_DIR, "notes.json")
TITLES = os.path.join(NOTES_DIR, "titles.json")      # 书名的中文（挑书时的提示），可手改
READING = os.path.join(NOTES_DIR if SCRATCH else os.path.join(HERE, "cache"), "reading.json")   # heartbeat of the reader in use
STATE = os.path.join(NOTES_DIR, "state.json")
SHELVES = os.path.join(NOTES_DIR, "shelves.json")
MAP_DATA = os.path.join(NOTES_DIR, "map.json")
SHELVES_DEFAULT = {"overrides": {}, "merges": {}, "names": {}, "colors": {}}
MAP_DEFAULT = {"markers": [], "drawings": [], "prefs": {}}
LOCK = threading.Lock()
READING_LOCK = threading.Lock()      # the reader's heartbeat (cache/reading.json): read, set, written back by one at a time
CACHE_LOCK = threading.Lock()        # TOC_CACHE and _LEAVES: requests come on threads
LIB_LOCK = threading.Lock()          # library() and _lib_cache: kept apart from notes/state/search
ZIP_LOCK = threading.Lock()          # _ZIPS: open EPUB handles
INDEX_LOCK = threading.Lock()        # Index: full-text search refresh and snapshot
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
    tmp = "%s.%d.%d.tmp" % (path, os.getpid(), threading.get_ident())     # (requests come on threads: each its own)
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


DIARY = diary.Diary(os.path.join(NOTES_DIR, "diary.json"), read_json, write_json)
atexit.register(DIARY.flush)
CARDS = wordcards.Cards(os.path.join(NOTES_DIR, "cards.json"), read_json, write_json)      # (the words looked up: a card box, five compartments)
FINISHED = finished.Finished(os.path.join(NOTES_DIR, "finished.json"), read_json, write_json)      # (the books read to their end, and where they were sealed)
SPEAKER = speak.Speaker(os.path.join(HERE, "cache", "speech"))                # (a sentence read aloud by the Mac's own voices)


class _JsonFileCache:
    """Read-only JSON files cached by (mtime_ns, size, ino). Callers must never mutate returned values."""

    def __init__(self, limit=64):
        self.limit = limit
        self.cache = {}
        self.lock = threading.Lock()

    def get(self, path, default):
        try:
            st = os.stat(path)
            ver = (st.st_mtime_ns, st.st_size, st.st_ino)
        except OSError:
            with self.lock:
                self.cache.pop(path, None)
            return default
        with self.lock:
            hit = self.cache.get(path)
            if hit and hit[0] == ver:
                return hit[1]
        data = read_json(path, None)
        if data is None:
            return default
        with self.lock:
            if len(self.cache) >= self.limit and path not in self.cache:
                self.cache.clear()
            self.cache[path] = (ver, data)
        return data


_JSON_CACHE = _JsonFileCache()


def _file_ver(path):
    try:
        st = os.stat(path)
        return (st.st_mtime_ns, st.st_size, st.st_ino)
    except OSError:
        return None


def translated_books():
    return _JSON_CACHE.get(os.path.join(DATA, "books.json"), [])


NATIVE = None                       # books read as printed (native.py), once the server runs
_BOOKS_LOCK = threading.Lock()
_BOOKS_SNAP = None                  # (ver, expires_at, listed, by_id, unlisted, http_slot)
_BOOKS_TTL = 2.0                    # s: re-check source files' existence; JSON changes invalidate at once


def _books_snapshot():
    """(listed, by_id, unlisted, http_slot) cached while books.json, native.json and notes/native.json are unchanged."""
    global _BOOKS_SNAP
    bpath = os.path.join(DATA, "books.json")
    nat = NATIVE
    ver = (DATA, id(nat), _file_ver(bpath), _file_ver(nat.path) if nat else None,
           _file_ver(nat.b.NATIVE_SET) if nat else None)
    now = time.monotonic()
    with _BOOKS_LOCK:
        snap = _BOOKS_SNAP
        if snap and snap[0] == ver and now < snap[1]:
            return snap[2], snap[3], snap[4], snap[5]
    reg = translated_books()
    if not nat:
        listed = list(reg)
        unlisted = frozenset()
    else:
        mine = nat.books(reg)
        fps, srcs = {e["fingerprint"] for e in mine}, {e.get("origin") for e in mine}
        listed = [b for b in reg if b.get("fingerprint") not in fps and b.get("source") not in srcs] + mine
        listed_ids = {b["id"] for b in listed}
        nat_all = nat._all_ro() if hasattr(nat, "_all_ro") else nat.all()
        unlisted = frozenset(({b["id"] for b in reg} | {e["id"] for e in nat_all.values()}) - listed_ids)
    by_id = {b["id"]: b for b in listed if "id" in b}
    http_slot = [None]
    with _BOOKS_LOCK:
        _BOOKS_SNAP = (ver, now + _BOOKS_TTL, listed, by_id, unlisted, http_slot)
    return listed, by_id, unlisted, http_slot


def _books_http_payload():
    """Pre-serialized (raw_bytes, etag_raw, gz_bytes_or_None, etag_gz) for /data/books.json."""
    listed, _, _, slot = _books_snapshot()
    cached = slot[0]
    if cached is not None:
        return cached
    raw = json.dumps(listed, ensure_ascii=False).encode("utf-8")
    digest = hashlib.blake2b(raw, digest_size=8).hexdigest()
    etag_raw = '"%s-%x"' % (digest, len(raw))
    gz = gzip.compress(raw, 5, mtime=0) if len(raw) >= GZIP_MIN else None
    if gz is not None and len(gz) >= len(raw):
        gz = None
    etag_gz = '"%s-%x-gz"' % (digest, len(raw)) if gz is not None else etag_raw
    payload = (raw, etag_raw, gz, etag_gz)
    slot[0] = payload
    return payload


def books():
    """Every book the reader has: the translated ones (books.json) and those read as printed. A book
    that has both is listed as the one the reader chose (build.native_flag; the printed edition has
    its own id, the other's pages stay where they are)."""
    return list(_books_snapshot()[0])


_BOOKS_FN = books


def unlisted_ids():
    """Ids of the edition of a book that is not the one listed (the reader chose the other)."""
    if not NATIVE:
        return set()
    return set(_books_snapshot()[2])


def translate_on():
    """The switch for translating at all (the app's config.json, "translate"): off until turned on."""
    return bool(_JSON_CACHE.get(CONFIG, {}).get("translate"))


def source_of(book_id):
    """The book file itself (PDF or EPUB), if it is still where books.json says."""
    if books is _BOOKS_FN:
        b = _books_snapshot()[1].get(book_id)
    else:
        b = next((b for b in books() if b.get("id") == book_id), None)
    src = b and b.get("source")
    return src if src and os.path.exists(src) else None


def rebuilt_source(book_id):
    """The printed PDF of an EPUB read as printed, made again if it is gone (cache/native/<fp>.pdf trimmed by
    tools/library/gc_cache.py) while the EPUB is there: the pages, notes and text index were all kept. None if it is not that case."""
    if not NATIVE:
        return None
    ents = NATIVE._all_ro() if hasattr(NATIVE, "_all_ro") else NATIVE.all()
    e = next((x for x in ents.values() if x.get("id") == book_id), None)
    if not NATIVE.current(e) or not NATIVE.rebuildable(e):
        return None
    try:
        with rack_reading(e["origin"]):
            return NATIVE.make_pdf(e["origin"], e["fingerprint"])
    except Exception as x:
        print("cannot make %s again: %s" % (e["origin"], x), flush=True)
        return None


def with_last_read(new, old, now=None):
    """The reading state the reader sent (progress, bookmarks), with "last_read" (book id -> seconds) kept by the server: a
    book whose place changed since the state on disk was read now; the rest as it was (the reader echoes what it was
    given, so what is newer on either side is kept). tools/library/gc_cache.py trims the cloud and print caches by it."""
    if not isinstance(new, dict):
        return new
    now = time.time() if now is None else now
    old = old if isinstance(old, dict) else {}
    new = {k: v for k, v in new.items() if k not in ("local", "desk")}   # (the rack, notes/state.json "local", and the desk's book slide, "desk", are the server's: kept as they are on disk)
    for key in ("local", "desk"):
        if isinstance(old.get(key), list):
            new[key] = old[key]
    last = {}
    for src in (old.get("last_read"), new.get("last_read")):
        if isinstance(src, dict):
            for k, v in src.items():
                if isinstance(v, (int, float)) and not isinstance(v, bool) and v > last.get(k, 0):
                    last[k] = v
    po = old.get("progress") if isinstance(old.get("progress"), dict) else {}
    pn = new.get("progress") if isinstance(new.get("progress"), dict) else {}
    paged = {k: v for k, v in (old.get("paged") or {}).items() if isinstance(v, (int, float))} if isinstance(old.get("paged"), dict) else {}
    for bid, place in pn.items():
        if po.get(bid) != place:
            last[bid] = paged[bid] = now           # (paged: only when the place changed: the book being read, for the rack, below)
    new.pop("paged", None)
    if paged:
        new["paged"] = paged
    return dict(new, last_read=last) if last else new


def touch_last_read(book_id):
    """A book is being opened: read just now."""
    with LOCK:
        st = read_json(STATE, {"progress": {}, "bookmarks": []})
        if isinstance(st, dict):
            lr = st.get("last_read") if isinstance(st.get("last_read"), dict) else {}
            lr[book_id] = time.time()
            write_json(STATE, dict(st, last_read=lr))


# ---------------------------------------------------------------- books read in place
# Nothing derived from a book is kept on disk but its text: PDF pages are rendered when they are
# shown, at the size the screen needs, and an EPUB's pages are read out of the .epub.
_ZIPS = {}


_CSS_COMMENT_RE = re.compile(r"/\*.*?\*/", re.S)
_CSS_BLOCK_RE = re.compile(r"\s*([^{}]+?)\s*\{([^{}]*)\}")
_CSS_SIMPLE_CLS_RE = re.compile(r"\.([A-Za-z0-9_-]+)$")
_CSS_FF_DECL_RE = re.compile(r"font-family\s*:\s*([^;]+)", re.I)
_CSS_URL_RE = re.compile(r"url\(\s*(['\"]?)([^)'\"]+)\1\s*\)", re.I)
_CSS_UNSAFE_AT_RE = re.compile(r"@(?!font-face\b)[a-z-]+", re.I)
_LINK_TAG_RE = re.compile(r"<link\b([^>]*)/?>", re.I)
_ATTR_RE = re.compile(r"""([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')""")
_CLASS_ATTR_RE = re.compile(r"""\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')""")
_HEAD_CLOSE_RE = re.compile(r"</head\s*>", re.I)
_TC_OPEN_RE = re.compile(r"""<div\b[^>]*\bid\s*=\s*(?:"TextContainer[^"]*"|'TextContainer[^']*')[^>]*>""", re.I)
_DIV_TAG_RE = re.compile(r"<(/?)div\b[^>]*?(/?)>", re.I)
_CSS_PRUNE_MIN = 32768


def _css_extract_fams(body):
    fams = []
    for fm in _CSS_FF_DECL_RE.finditer(body):
        for part in fm.group(1).split(","):
            f = part.strip().strip("\"'").strip()
            if f:
                fams.append(f)
    return fams


def _parse_css_index(raw_bytes, css_dir):
    """Index a large flat EPUB stylesheet into always-kept rules, single-class rules, and @font-face rules.
    Returns None on any @media/@import/nested/unexpected syntax so the caller keeps the original <link>."""
    text = _CSS_COMMENT_RE.sub("", raw_bytes.decode("utf-8", "replace"))
    if _CSS_UNSAFE_AT_RE.search(text):
        return None
    always, by_class, by_font = [], {}, {}
    pos, idx = 0, 0
    for m in _CSS_BLOCK_RE.finditer(text):
        if text[pos:m.start()].strip():
            return None
        pos = m.end()
        sel = m.group(1).strip()
        body = m.group(2)
        if not sel:
            return None
        fams = _css_extract_fams(body)
        if sel.lower() == "@font-face":
            if len(fams) == 1:
                by_font.setdefault(fams[0], []).append((idx, sel, body))
            else:
                always.append((idx, sel, body, fams))
        else:
            cm = _CSS_SIMPLE_CLS_RE.fullmatch(sel)
            if cm:
                by_class.setdefault(cm.group(1), []).append((idx, sel, body, fams))
            else:
                always.append((idx, sel, body, fams))
        idx += 1
    if text[pos:].strip():
        return None
    return {"dir": css_dir, "always": always, "by_class": by_class, "by_font": by_font}


def _rewrite_css_urls(body, css_dir, page_dir):
    if css_dir == page_dir or "url(" not in body.lower():
        return body

    def repl(m):
        q, u = m.group(1), m.group(2).strip()
        low = u.lower()
        if not u or low.startswith(("data:", "http:", "https:", "/", "#")):
            return m.group(0)
        target = posixpath.normpath(posixpath.join(css_dir, u))
        rel = posixpath.relpath(target, page_dir or ".")
        return "url(%s%s%s)" % (q, rel, q)

    return _CSS_URL_RE.sub(repl, body)


def _strip_text_containers(html):
    """Empty <div id='TextContainer...'> elements when serving a hidden-text background iframe."""
    out = []
    cur = 0
    for m in _TC_OPEN_RE.finditer(html):
        if m.start() < cur:
            continue
        open_tag = m.group(0)
        if open_tag.endswith("/>"):
            continue
        depth = 1
        end_pos = None
        for dm in _DIV_TAG_RE.finditer(html, m.end()):
            closing = bool(dm.group(1))
            self_close = bool(dm.group(2))
            if closing:
                depth -= 1
                if depth == 0:
                    end_pos = dm.end()
                    break
            elif not self_close:
                depth += 1
        if end_pos is None:
            return html
        inner = html[m.end():end_pos - 6]
        if "<style" in inner.lower() or "<script" in inner.lower():
            return html
        out.append(html[cur:m.end()])
        out.append("</div>")
        cur = end_pos
    if not cur:
        return html
    out.append(html[cur:])
    return "".join(out)


class SharedZip:
    """An .epub held open for the server's threads, read one at a time (read together, now and then
    one got another's bytes: a bad CRC); opened afresh once if a read fails. Keeps a small bounded
    LRU of recently read entries (and pre-gzipped text / pruned XHTML entries) so repeated
    CSS/font/page requests avoid re-decompressing, re-compressing, and parsing unused book-wide CSS."""
    MAX_CACHE_BYTES = 16 << 20
    MAX_ENTRY_BYTES = 4 << 20
    MAX_GZ_BYTES = 4 << 20
    MAX_XHTML_BYTES = 4 << 20

    def __init__(self, src):
        self.src, self.z, self.lock = src, zipfile.ZipFile(src), threading.Lock()
        self.ver = _file_ver(src)
        self.cache = OrderedDict()
        self.cache_bytes = 0
        self.gz_cache = OrderedDict()
        self.gz_bytes = 0
        self.css_idx = {}
        self.xhtml_cache = OrderedDict()
        self.xhtml_bytes = 0

    def _clear_locked(self):
        self.cache.clear()
        self.cache_bytes = 0
        self.gz_cache.clear()
        self.gz_bytes = 0
        self.css_idx.clear()
        self.xhtml_cache.clear()
        self.xhtml_bytes = 0

    def close(self):
        """The file let go (a book of the cloud is not given back while it is held open: the provider would not): the next read opens it again."""
        with self.lock:
            self._clear_locked()
            if self.z is not None:
                try:
                    self.z.close()
                except OSError:
                    pass
                self.z = None

    def _read_with_ver(self, name):
        with self.lock:
            ver = _file_ver(self.src)
            if ver != self.ver or self.z is None:
                self._clear_locked()
                try:
                    if self.z is not None:
                        self.z.close()
                except OSError:
                    pass
                self.z = zipfile.ZipFile(self.src)
                self.ver = ver
            hit = self.cache.get(name)
            if hit is not None:
                self.cache.move_to_end(name)
                return hit, self.ver
            try:
                data = self.z.read(name)
            except (zipfile.BadZipFile, zlib.error, OSError):
                self._clear_locked()
                self.z.close()
                self.z = zipfile.ZipFile(self.src)
                self.ver = _file_ver(self.src)
                data = self.z.read(name)
            if len(data) <= self.MAX_ENTRY_BYTES:
                self.cache[name] = data
                self.cache_bytes += len(data)
                while self.cache_bytes > self.MAX_CACHE_BYTES and len(self.cache) > 1:
                    self.cache_bytes -= len(self.cache.popitem(last=False)[1])
            return data, self.ver

    def read(self, name):
        return self._read_with_ver(name)[0]

    def _get_css_index(self, css_path, ver):
        with self.lock:
            if self.ver == ver and css_path in self.css_idx:
                return self.css_idx[css_path]
        try:
            raw, cver = self._read_with_ver(css_path)
        except KeyError:
            return None
        idx = _parse_css_index(raw, posixpath.dirname(css_path)) if len(raw) >= _CSS_PRUNE_MIN else None
        with self.lock:
            if self.ver == cver:
                self.css_idx[css_path] = idx
        return idx

    def read_xhtml(self, name, notext=False, want_gz=False):
        """Read an EPUB XHTML page, pruning unused rules from large book-wide stylesheets (>=32 KB)
        and optionally stripping #TextContainer when serving a hidden-text background iframe."""
        raw, ver = self._read_with_ver(name)
        ckey = (name, bool(notext))
        with self.lock:
            if self.ver == ver and ckey in self.xhtml_cache:
                self.xhtml_cache.move_to_end(ckey)
                out_raw, out_gz = self.xhtml_cache[ckey]
                if not want_gz or out_gz is not None or len(out_raw) < GZIP_MIN:
                    return out_raw, (out_gz or None), ver
        html = raw.decode("utf-8", "replace")
        changed = False
        if notext:
            stripped = _strip_text_containers(html)
            if stripped is not html:
                html = stripped
                changed = True
            hm = _HEAD_CLOSE_RE.search(html)
            if hm:
                html = html[:hm.start()] + '<style type="text/css">[id^="TextContainer"]{display:none!important}</style>' + html[hm.start():]
                changed = True
        page_dir = posixpath.dirname(name)
        links = []
        for lm in _LINK_TAG_RE.finditer(html):
            attrs = {am.group(1).lower(): (am.group(2) if am.group(2) is not None else am.group(3))
                     for am in _ATTR_RE.finditer(lm.group(1))}
            href = attrs.get("href", "")
            rel = (attrs.get("rel") or "").lower()
            if href and href.lower().endswith(".css") and (not rel or "stylesheet" in rel) and not href.startswith(("/", "http:", "https:")):
                css_path = posixpath.normpath(posixpath.join(page_dir, unquote(href)))
                cidx = self._get_css_index(css_path, ver)
                if cidx is not None:
                    links.append((lm.start(), lm.end(), cidx))
        if links:
            used_cls = set()
            for cm in _CLASS_ATTR_RE.finditer(html):
                val = cm.group(1) if cm.group(1) is not None else cm.group(2)
                used_cls.update(val.split())
            used_fams = set(_css_extract_fams(html))
            picked = []
            for _, _, cidx in links:
                rules = []
                for idx, sel, body, fams in cidx["always"]:
                    rules.append((idx, sel, body))
                    used_fams.update(fams)
                bc = cidx["by_class"]
                for cls in used_cls:
                    hit = bc.get(cls)
                    if hit:
                        for idx, sel, body, fams in hit:
                            rules.append((idx, sel, body))
                            used_fams.update(fams)
                picked.append(rules)
            parts = []
            cur = 0
            inlined = False
            for (ls, le, cidx), rules in zip(links, picked):
                bf = cidx["by_font"]
                for fam in used_fams:
                    hit = bf.get(fam)
                    if hit:
                        rules.extend(hit)
                rules.sort(key=lambda x: x[0])
                css_dir = cidx["dir"]
                css_txt = "\n".join("%s{%s}" % (sel, _rewrite_css_urls(body, css_dir, page_dir)) for _, sel, body in rules)
                if "]]>" in css_txt:
                    continue
                parts.append(html[cur:ls])
                if css_txt:
                    parts.append('<style type="text/css">/*<![CDATA[*/\n' + css_txt + "\n/*]]>*/</style>")
                cur = le
                inlined = True
            if inlined:
                parts.append(html[cur:])
                html = "".join(parts)
                changed = True
        out_raw = html.encode("utf-8") if changed else raw
        out_gz = None
        if want_gz and len(out_raw) >= GZIP_MIN:
            gz = gzip.compress(out_raw, 5, mtime=0)
            out_gz = gz if len(gz) < len(out_raw) else b""
        if len(out_raw) <= self.MAX_ENTRY_BYTES:
            entry_sz = len(out_raw) + (len(out_gz) if out_gz else 0)
            with self.lock:
                if self.ver == ver:
                    old = self.xhtml_cache.pop(ckey, None)
                    if old:
                        self.xhtml_bytes -= len(old[0]) + (len(old[1]) if old[1] else 0)
                    self.xhtml_cache[ckey] = (out_raw, out_gz)
                    self.xhtml_bytes += entry_sz
                    while self.xhtml_bytes > self.MAX_XHTML_BYTES and len(self.xhtml_cache) > 1:
                        ev = self.xhtml_cache.popitem(last=False)[1]
                        self.xhtml_bytes -= len(ev[0]) + (len(ev[1]) if ev[1] else 0)
        return out_raw, (out_gz or None), ver

    def read_gz(self, name, want_gz=False):
        """Return (raw_bytes, gz_bytes_or_None, file_ver); caches gzipped copies of text entries."""
        data, ver = self._read_with_ver(name)
        if not want_gz or len(data) < GZIP_MIN:
            return data, None, ver
        with self.lock:
            if self.ver == ver and name in self.gz_cache:
                self.gz_cache.move_to_end(name)
                gz = self.gz_cache[name]
                return data, (gz or None), ver
        gz = gzip.compress(data, 5, mtime=0)
        if len(gz) >= len(data):
            gz = b""
        if len(gz) <= self.MAX_ENTRY_BYTES:
            with self.lock:
                if self.ver == ver:
                    old = self.gz_cache.pop(name, None)
                    if old:
                        self.gz_bytes -= len(old)
                    self.gz_cache[name] = gz
                    self.gz_bytes += len(gz)
                    while self.gz_bytes > self.MAX_GZ_BYTES and len(self.gz_cache) > 1:
                        self.gz_bytes -= len(self.gz_cache.popitem(last=False)[1])
        return data, (gz or None), ver


def out_of_reach(src):
    """A stub of the cloud while its provider is not running: opened, it fails, after most of a minute, whoever asks."""
    return bool(src) and cloud.is_dataless(src) and cloud.provider_down(src)


def epub_zip(book_id):
    src = source_of(book_id)
    if not src or not src.lower().endswith(".epub") or out_of_reach(src):
        return None
    was = cloud.is_dataless(src)                      # (a stub: to open it is to fetch all of it from the cloud)
    with ZIP_LOCK:
        z = _ZIPS.get(book_id)
        if z is None or z.src != src:
            z = _ZIPS[book_id] = SharedZip(src)
    rack_note(book_id, fetched=was)                   # (a book of the cloud library that is read is on the rack: at its size, the oldest goes)
    return z


class PageImages:
    """JPEGs of PDF pages, rendered with pdftoppm (about 0.1 s a page), the last few in memory."""
    MAX_BYTES = 150 << 20

    def __init__(self):
        self.cache, self.size, self.lock = OrderedDict(), 0, threading.Lock()
        self.flights = Flights()                # (a page asked for again while pdftoppm has it: not run twice)

    def recall(self, key):
        with self.lock:
            if key in self.cache:
                self.cache.move_to_end(key)
                return self.cache[key]

    def get(self, book_id, p, w, bg, rev=""):
        key = (book_id, p, w, bg, rev)          # (rev: the page's data changed what is painted over)
        return self.recall(key) or self.flights.run(key, lambda: self.make(key, book_id, p, w, bg))

    def make(self, key, book_id, p, w, bg):
        data = self.recall(key)                 # (made by the one ahead of us, as we came in)
        if data:
            return data
        data, cacheable = self.render(book_id, p, w, bg)
        if data and cacheable:               # (a stand-in, for when pdftoppm failed, is sent but not kept: asked for again, it is tried again)
            with self.lock:
                self.cache[key] = data
                self.size += len(data)
                while self.size > self.MAX_BYTES:
                    self.size -= len(self.cache.popitem(last=False)[1])
        return data

    def render(self, book_id, p, w, bg):
        """(JPEG bytes or None, whether they are to be kept): the picture made at the width asked for, or what
        the page was stored as (a book with no PDF to hand has only that: kept; a stand-in for a failed pdftoppm: not)."""
        src = source_of(book_id) or rebuilt_source(book_id)
        stored = os.path.join(DATA, book_id, "p%03d%s.jpg" % (p, "_bg" if bg else ""))
        if not src or not src.lower().endswith(".pdf"):
            return (read_bytes(stored) if os.path.exists(stored) else None), True
        if out_of_reach(src):
            return (read_bytes(stored) if os.path.exists(stored) else None), False
        tmp = os.path.join(HERE, "cache", "tmp")
        os.makedirs(tmp, exist_ok=True)
        base = os.path.join(tmp, "%s-%d-%d-%d" % (book_id, p, w, threading.get_ident()))
        was = cloud.is_dataless(src)                    # (a stub: pdftoppm fetches all of it from the cloud)
        try:
            with rack_reading(src):                     # (not given back from the rack while it is read)
                subprocess.run(["pdftoppm", "-f", str(p), "-l", str(p), "-scale-to-x", str(w), "-scale-to-y", "-1",
                                "-jpeg", "-jpegopt", "quality=88", "-singlefile", src, base],
                               check=True, capture_output=True, timeout=cloud.timeout(src, 60))   # (a book in the cloud is downloaded as it is read)
            out = base + ".jpg"
            if bg:
                # the text lines painted over with the paper around them (build.erase_text_bytes)
                d = _JSON_CACHE.get(os.path.join(DATA, book_id, "p%03d.json" % p), {})
                boxes = d.get("boxes") or [[x, y, x + w_, y + h_] for para in d.get("paras", [])
                                           for s_ in para for x, y, w_, h_ in s_.get("rects", [])]
                return build_module().erase_text_bytes(out, boxes, 1, 1), True
            return read_bytes(out), True
        except (OSError, subprocess.SubprocessError):
            return (read_bytes(stored) if os.path.exists(stored) else None), False
        finally:
            for f in (base + ".jpg", base + "_bg.jpg", base + "_bg.jpg.tmp.jpg"):
                if os.path.exists(f):
                    os.remove(f)
            rack_note(book_id, fetched=was)             # (read, whether it worked or not: the provider goes on with the download)


def read_bytes(path):
    with open(path, "rb") as f:
        return f.read()


PAGES = PageImages()


# ---------------------------------------------------------------- the stack of pages
# Each page's parchment is grown from a hash of its text (web/parchment.js, seedOf); the reader
# shows the book's stacks of pages with each page's own edge. The hashes of a whole book, worked
# out once (and again only when a page was rebuilt), exactly as the browser does: FNV-1a over the
# UTF-16 code units of the page number and its English text (the first ~3000 units).
_LEAVES = {}
_LEAF_PAGES = {}                        # book_id -> {page_num: (mtime_ns, size, hash)}
_LEAF_FLIGHTS = Flights()
_PAGE_JSON_RE = re.compile(r"^p(\d+)\.json$")
_LITTLE_ENDIAN = sys.byteorder == "little"


def fnv1a_utf16(text):
    h = 0x811c9dc5
    data = text.encode("utf-16-le")
    if _LITTLE_ENDIAN:
        for u in memoryview(data).cast("H"):
            h = ((h ^ u) * 0x01000193) & 0xffffffff
    else:
        for i in range(0, len(data), 2):
            h ^= data[i] | (data[i + 1] << 8)
            h = (h * 0x01000193) & 0xffffffff
    return h


def page_hash(p, d):
    sp = str(p)
    parts, n = [sp], len(sp)
    for para in (d or {}).get("paras", ()):
        for x in para:
            en = x.get("en") or ""
            if en:
                parts.append(en)
                # BMP characters are 1 UTF-16 code unit each; only astral characters take 2
                n += len(en) if max(en) <= "\uffff" else len(en.encode("utf-16-le")) // 2
            if n > 3000:
                break
    return fnv1a_utf16("".join(parts))


def _compute_leaf_hashes(book_id, n, d):
    dir_mt = None
    now = time.monotonic()
    if os.path.isdir(d):
        try:
            dir_mt = os.stat(d).st_mtime_ns
        except OSError:
            dir_mt = None
    with CACHE_LOCK:
        hit = _LEAVES.get(book_id)
        # For large books (>=64 pages), skip rescanning every page file while the folder mtime is unchanged within 5 s
        if hit and len(hit) == 3 and hit[0][0] == n and hit[0][3] == dir_mt and n >= 64 and now < hit[2]:
            return hit[1]
    file_vers = {}
    if dir_mt is not None:
        try:
            for e in os.scandir(d):
                name = e.name
                if name.startswith("p") and name.endswith(".json"):
                    m = _PAGE_JSON_RE.match(name)
                    if m:
                        try:
                            st = e.stat()
                            file_vers[int(m.group(1))] = (st.st_mtime_ns, st.st_size, e.path)
                        except OSError:
                            pass
        except OSError:
            pass
    stamp = max((v[0] for v in file_vers.values()), default=0)
    with CACHE_LOCK:
        hit = _LEAVES.get(book_id)
        if hit and hit[0] == (n, stamp, len(file_vers), dir_mt):
            _LEAVES[book_id] = (hit[0], hit[1], now + 5.0)
            return hit[1]
        prev = dict(_LEAF_PAGES.get(book_id) or {})

    # Rehash only pages whose (mtime_ns, size) changed since last time
    to_hash = []
    cached_hashes = {}
    for p in range(1, n + 1):
        fv = file_vers.get(p)
        old = prev.get(p)
        if fv is None:
            if old and old[0] is None:
                cached_hashes[p] = old[2]
            else:
                to_hash.append((p, None, None, None))
        elif old and old[0] == fv[0] and old[1] == fv[1]:
            cached_hashes[p] = old[2]
        else:
            to_hash.append((p, fv[0], fv[1], fv[2]))

    def hash_one(item):
        p, mt, sz, path = item
        hv = page_hash(p, read_json(path, None) if path else None)
        return p, mt, sz, hv

    if len(to_hash) >= 64:
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            results = list(ex.map(hash_one, to_hash))
    else:
        results = [hash_one(it) for it in to_hash]

    new_pages = {p: prev[p] for p in cached_hashes if p in prev}
    for p, mt, sz, hv in results:
        cached_hashes[p] = hv
        new_pages[p] = (mt, sz, hv)
    out = [cached_hashes[p] for p in range(1, n + 1)]
    with CACHE_LOCK:
        _LEAF_PAGES[book_id] = new_pages
        _LEAVES[book_id] = ((n, stamp, len(file_vers), dir_mt), out, now + 5.0)
    return out


def _place_pages(book_id):
    """For places.py: None if there is no such book, else (stamp of its page files, a reader of their paragraphs)."""
    if not _books_snapshot()[1].get(book_id):
        return None
    files = []
    try:
        with os.scandir(os.path.join(DATA, book_id)) as entries:
            for e in entries:
                m = _PAGE_JSON_RE.match(e.name)
                if m:
                    st = e.stat()
                    files.append((int(m.group(1)), e.path, st.st_mtime_ns, st.st_size))
    except OSError:
        pass
    files.sort()
    stamp = hashlib.sha1(repr([(p, mt, size) for p, _, mt, size in files]).encode()).hexdigest()
    return stamp, lambda: ((p, read_json(path, {}).get("paras", [])) for p, path, _, _ in files)


PLACES = places.Places(os.path.join(HERE, "places.tsv"), os.path.join(HERE, "cache", "places"), _place_pages)


def leaf_hashes(book_id):
    if books is _BOOKS_FN:
        b = _books_snapshot()[1].get(book_id)
    else:
        b = next((b for b in books() if b.get("id") == book_id), None)
    if not b:
        return []
    n = b.get("total") or max(b.get("pages") or [0])
    d = os.path.join(DATA, book_id)
    return _LEAF_FLIGHTS.run((DATA, book_id, n), lambda: _compute_leaf_hashes(book_id, n, d))


# ---------------------------------------------------------------- search
_INDEX_SNAP_MAGIC = b"BRIX0003"
_INDEX_SNAP_PATH = os.path.join(HERE, "cache", "search-index.bin")
_DEFAULT_DATA = os.path.abspath(DATA)
_TRIGRAM_BITS = 131072
_TRIGRAM_BYTES = _TRIGRAM_BITS >> 3
_TRIGRAM_MULT = 2654435761
try:
    import numpy as _NP
except Exception:
    _NP = None


def _trigram_filter(bb):
    """16 KB (131,072-bit) 3-byte substring Bloom filter for a book's UTF-8 blob (zero false negatives)."""
    if _NP is None or len(bb) < 3:
        return None
    arr = _NP.frombuffer(bb, dtype=_NP.uint8)
    with _NP.errstate(over="ignore"):
        v = (arr[:-2].astype(_NP.uint32)
             | (arr[1:-1].astype(_NP.uint32) << _NP.uint32(8))
             | (arr[2:].astype(_NP.uint32) << _NP.uint32(16)))
        h = (v * _NP.uint32(_TRIGRAM_MULT)) >> _NP.uint32(15)
    bits = _NP.zeros(_TRIGRAM_BITS, dtype=_NP.uint8)
    bits[h] = 1
    return _NP.packbits(bits, bitorder="little").tobytes()


def _query_trigram_checks(ordered_terms):
    checks = []
    seen = set()
    for tb in ordered_terms:
        m = len(tb)
        if m < 3:
            continue
        for i in range(m - 2):
            v = tb[i] | (tb[i + 1] << 8) | (tb[i + 2] << 16)
            h = ((v * _TRIGRAM_MULT) & 0xffffffff) >> 15
            pair = (h >> 3, 1 << (h & 7))
            if pair not in seen:
                seen.add(pair)
                checks.append(pair)
    return checks


def _load_page_entry(path, page, mt):
    d = read_json(path, None)
    if not d:
        return None
    parts, sids, has_zh = [], [], False
    for para in d.get("paras", ()):
        for s in para:
            sid = s["id"]
            en = s["en"].lower()
            zh = (s.get("zh") or "").lower()
            if "\x1e" in en or "\x1f" in en:
                en = en.replace("\x1e", " ").replace("\x1f", " ")
            if zh:
                has_zh = True
                if "\x1e" in zh or "\x1f" in zh:
                    zh = zh.replace("\x1e", " ").replace("\x1f", " ")
                parts.append(en + "\x1f" + zh)
            else:
                parts.append(en)
            sids.append(sid)
    blob = ("\x1e" + "\x1e".join(parts) + "\x1e").encode("utf-8") if parts else b""
    sids_b = "\x1e".join(sids).encode("utf-8")
    return (page, mt, path, blob, sids_b, has_zh)


class Index:
    """Sentences of every built page, reloaded per file when its mtime changes. Stored per page as
    one lower-cased UTF-8 byte buffer (compact in memory, scanned in C via bytes.find); a hit's
    original words are read from its page when found."""

    FULL_AUDIT_INTERVAL = 30.0           # s: periodic file-level recheck on large libraries
    PAGE_CACHE_MAX = 1024                # pages of {sid: (en, zh)} (~3 MB max) for fast hit readback

    def __init__(self):
        self.by_book = {}                # book -> (book_blob, page_ends, [(page, mtime_ns, path, sids_b, has_zh)], trigram_flt)
        self.dir_mtimes = {}             # book -> dir st_mtime_ns
        self._data_root = None
        self._loaded_snap = False
        self._last_full = 0.0
        self._saving = False
        self._read_pool = None
        self._page_cache = OrderedDict()
        self._pc_lock = threading.Lock()

    def _is_default_data(self):
        return os.path.abspath(DATA) == _DEFAULT_DATA

    def _load_snapshot(self):
        if not self._is_default_data() or not os.path.exists(_INDEX_SNAP_PATH):
            return False
        try:
            with open(_INDEX_SNAP_PATH, "rb") as f:
                hdr = f.read(len(_INDEX_SNAP_MAGIC) + 4)
                if len(hdr) < len(_INDEX_SNAP_MAGIC) + 4 or not hdr.startswith(_INDEX_SNAP_MAGIC):
                    return False
                n_books, = struct.unpack_from("<I", hdr, len(_INDEX_SNAP_MAGIC))
                by_book, dir_mtimes = {}, {}
                # Each book is its own compressed frame so peak memory stays bounded by one book (~3 MB)
                for _ in range(n_books):
                    fl = f.read(4)
                    if len(fl) < 4:
                        return False
                    comp_len, = struct.unpack("<I", fl)
                    comp = f.read(comp_len)
                    if len(comp) < comp_len:
                        return False
                    buf = zlib.decompress(comp)
                    blen, dmt, n_pages, flen = struct.unpack_from("<HQII", buf, 0)
                    off = 18
                    book = sys.intern(buf[off:off + blen].decode("utf-8"))
                    off += blen
                    flt = buf[off:off + flen] if flen else None
                    off += flen
                    bdir = os.path.join(DATA, book)
                    blobs, ends, meta = [], [], []
                    bpos = 0
                    for _ in range(n_pages):
                        p, mt, fnlen, lb, ls, hz = struct.unpack_from("<IQHIIB", buf, off)
                        off += 23
                        fname = buf[off:off + fnlen].decode("utf-8")
                        off += fnlen
                        blobs.append(buf[off:off + lb])
                        off += lb
                        bpos += lb
                        ends.append(bpos)
                        sids_b = buf[off:off + ls]
                        off += ls
                        meta.append((p, mt, os.path.join(bdir, fname), sids_b, bool(hz)))
                    if meta:
                        bblob = b"".join(blobs)
                        by_book[book] = (bblob, ends, meta, flt if flt is not None else _trigram_filter(bblob))
                    dir_mtimes[book] = dmt
            self.by_book = by_book
            self.dir_mtimes = dir_mtimes
            self._last_full = time.monotonic()       # (dir_mtimes check runs next in refresh() at once)
            return True
        except Exception:
            return False

    def _save_snapshot_async(self, by_book_snap, dir_mtimes_snap):
        if self._saving or not self._is_default_data() or len(by_book_snap) < 10:
            return
        self._saving = True

        def write():
            tmp = "%s.%d.%d.tmp" % (_INDEX_SNAP_PATH, os.getpid(), threading.get_ident())
            try:
                os.makedirs(os.path.dirname(_INDEX_SNAP_PATH), exist_ok=True)
                with open(tmp, "wb") as f:
                    f.write(_INDEX_SNAP_MAGIC)
                    f.write(struct.pack("<I", len(by_book_snap)))
                    for book, (bblob, ends, meta, flt) in by_book_snap.items():
                        bb = book.encode("utf-8")
                        dmt = dir_mtimes_snap.get(book, 0)
                        flt_b = flt or b""
                        chunks = [struct.pack("<HQII", len(bb), dmt, len(meta), len(flt_b)), bb, flt_b]
                        prev_end = 0
                        for (p, mt, path, sids_b, has_zh), end in zip(meta, ends):
                            blob = bblob[prev_end:end]
                            prev_end = end
                            fn = os.path.basename(path).encode("utf-8")
                            chunks.append(struct.pack("<IQHIIB", p, mt, len(fn), len(blob), len(sids_b), 1 if has_zh else 0))
                            chunks.append(fn)
                            chunks.append(blob)
                            chunks.append(sids_b)
                        comp = zlib.compress(b"".join(chunks), level=1)
                        f.write(struct.pack("<I", len(comp)))
                        f.write(comp)
                os.replace(tmp, _INDEX_SNAP_PATH)
            except OSError:
                try:
                    os.remove(tmp)
                except OSError:
                    pass
            finally:
                self._saving = False

        threading.Thread(target=write, daemon=True).start()

    @staticmethod
    def _scan_book(book_name, book_path, prev_entry):
        prev_by_page = {}
        if prev_entry:
            prev_blob, prev_ends, prev_meta, _prev_flt = prev_entry
            prev_start = 0
            for m, end in zip(prev_meta, prev_ends):
                prev_by_page[m[0]] = (m, prev_start, end)
                prev_start = end
        pages = {}
        changed = False
        try:
            entries = list(os.scandir(book_path))
        except OSError:
            return book_name, None, bool(prev_by_page)
        for e in entries:
            name = e.name
            if not (name.startswith("p") and name.endswith(".json")):
                continue
            m = _PAGE_JSON_RE.match(name)
            if not m:
                continue
            try:
                mt = e.stat().st_mtime_ns
            except OSError:
                continue
            p = int(m.group(1))
            old = prev_by_page.get(p)
            if old and old[0][1] == mt and old[0][2] == e.path:
                pages[p] = (old[0], old[1], old[2], True)
                continue
            item = _load_page_entry(e.path, p, mt)
            if item:
                pages[p] = (item, 0, 0, False)
                changed = True
        if len(pages) != len(prev_by_page):
            changed = True
        if not changed and prev_entry is not None:
            return sys.intern(book_name), prev_entry, False
        if not pages:
            return sys.intern(book_name), None, changed
        blobs, ends, meta = [], [], []
        pos = 0
        for p in sorted(pages):
            rec, st, en, reused = pages[p]
            if reused:
                blob = prev_blob[st:en]
                meta.append(rec)
            else:
                blob = rec[3]
                meta.append((rec[0], rec[1], rec[2], rec[4], rec[5]))
            blobs.append(blob)
            pos += len(blob)
            ends.append(pos)
        bblob = b"".join(blobs)
        return sys.intern(book_name), (bblob, ends, meta, _trigram_filter(bblob)), True

    def refresh(self, only_book=None):
        root = os.path.abspath(DATA)
        if self._data_root != root:
            self.by_book.clear()
            self.dir_mtimes.clear()
            with self._pc_lock:
                self._page_cache.clear()
            self._data_root = root
            self._loaded_snap = False
            self._last_full = 0.0
        if not self._loaded_snap:
            self._loaded_snap = True
            self._load_snapshot()
        if not os.path.isdir(DATA):
            self.by_book.clear()
            self.dir_mtimes.clear()
            return
        now = time.monotonic()
        total_pages = sum(len(v[2]) for v in self.by_book.values())
        # Small libraries / test dirs: always check every file; large libraries: check dir mtimes and audit periodically
        full_audit = total_pages < 2000 or (now - self._last_full) >= self.FULL_AUDIT_INTERVAL
        seen = set()
        to_scan = []
        try:
            bdirs = [b for b in os.scandir(DATA) if b.is_dir()]
        except OSError:
            return
        for b in bdirs:
            name = b.name
            seen.add(name)
            try:
                dmt = b.stat().st_mtime_ns
            except OSError:
                continue
            if full_audit or name == only_book or self.dir_mtimes.get(name) != dmt:
                to_scan.append((name, b.path, dmt, self.by_book.get(name)))
        changed = False
        for gone in set(self.by_book) - seen:
            del self.by_book[gone]
            self.dir_mtimes.pop(gone, None)
            changed = True
        for gone in set(self.dir_mtimes) - seen:
            self.dir_mtimes.pop(gone, None)
        if to_scan:
            if len(to_scan) >= 8:
                with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
                    scanned = list(ex.map(lambda a: self._scan_book(a[0], a[1], a[3]), to_scan))
            else:
                scanned = [self._scan_book(a[0], a[1], a[3]) for a in to_scan]
            for (_, _, dmt, _), (bname, bentry, ch) in zip(to_scan, scanned):
                self.dir_mtimes[bname] = dmt
                if bentry:
                    self.by_book[bname] = bentry
                else:
                    self.by_book.pop(bname, None)
                if ch:
                    changed = True
        if full_audit:
            self._last_full = now
        if changed:
            self._save_snapshot_async(dict(self.by_book), dict(self.dir_mtimes))

    def search(self, q, book=None, limit=300, first=None, per=None):
        # first: the book whose finds come before the others' (the one being read); per: at most so many of any one
        # book, so that a book with a word on every page leaves room for the rest (per_book counts them all)
        terms = [t for t in q.lower().split() if t]
        if not terms:
            return {"hits": [], "total": 0, "per_book": {}}
        hidden = unlisted_ids()                       # (a book with both editions: the one listed only)
        with INDEX_LOCK:
            self.refresh(only_book=book)
            if book:
                snap = [(book, self.by_book[book])] if book in self.by_book and book not in hidden else []
            else:
                snap = [(b, self.by_book[b]) for b in sorted(self.by_book, key=lambda b: (b != first, b)) if b not in hidden]
        ordered = sorted((t.encode("utf-8") for t in terms), key=len, reverse=True)
        if any(b"\x1e" in t or b"\x1f" in t for t in ordered):
            return {"hits": [], "total": 0, "per_book": {}}
        t0 = ordered[0]
        rest = ordered[1:]
        single = not rest
        pat_single = re.compile(re.escape(t0) + b"[^\x1e]*\x1e") if single else None
        tri_checks = _query_trigram_checks(ordered)
        found, total, per_book = [], 0, {}
        for b, (bb, ends, meta, flt) in snap:
            if flt is not None and tri_checks:
                skip_book = False
                for bi, mask in tri_checks:
                    if not (flt[bi] & mask):
                        skip_book = True
                        break
                if skip_book:
                    continue
            pos = bb.find(t0)
            if pos < 0:
                continue
            if rest and not all(t in bb for t in rest):
                continue
            bc, upto = 0, min(limit, len(found) + per) if per else limit
            if single:
                if len(found) >= limit:
                    bc = len(pat_single.findall(bb, pos))
                else:
                    p_idx = -1
                    sids = None
                    scan_from = 0
                    idx_cur = 0
                    while pos >= 0:
                        end = bb.find(b"\x1e", pos)
                        bc += 1
                        pi = bisect_right(ends, pos)
                        if pi != p_idx:
                            p_idx = pi
                            scan_from = ends[pi - 1] if pi else 0
                            sids = meta[pi][3].decode("utf-8").split("\x1e")
                            idx_cur = 0
                        start = bb.rfind(b"\x1e", scan_from, pos) + 1
                        idx_cur += bb.count(b"\x1e", scan_from, start)
                        p_num, mt, path, _, _ = meta[pi]
                        found.append((b, p_num, path, mt, sids[idx_cur - 1]))
                        scan_from = start
                        if len(found) >= upto:
                            bc += len(pat_single.findall(bb, end + 1))
                            break
                        pos = bb.find(t0, end + 1)
            else:
                p_idx = -1
                sids = None
                scan_from = 0
                idx_cur = 0
                while pos >= 0:
                    end = bb.find(b"\x1e", pos)
                    start = bb.rfind(b"\x1e", 0, pos) + 1
                    rec = bb[start:end]
                    sep = rec.find(b"\x1f")
                    if sep >= 0:
                        el, zl = rec[:sep], rec[sep + 1:]
                        ok = all(t in el or t in zl for t in rest)
                    else:
                        ok = all(t in rec for t in rest)
                    if ok:
                        bc += 1
                        if len(found) < upto:
                            pi = bisect_right(ends, pos)
                            if pi != p_idx:
                                p_idx = pi
                                scan_from = ends[pi - 1] if pi else 0
                                sids = meta[pi][3].decode("utf-8").split("\x1e")
                                idx_cur = 0
                            idx_cur += bb.count(b"\x1e", scan_from, start)
                            p_num, mt, path, _, _ = meta[pi]
                            found.append((b, p_num, path, mt, sids[idx_cur - 1]))
                            scan_from = start
                    pos = bb.find(t0, end + 1)
            if bc:
                total += bc
                per_book[b] = bc
        uniq = list(dict.fromkeys((x[2], x[3]) for x in found))
        read, miss = {}, []
        with self._pc_lock:
            pc = self._page_cache
            for key in uniq:
                hit = pc.get(key)
                if hit is not None:
                    pc.move_to_end(key)
                    read[key] = hit
                else:
                    miss.append(key)
        if miss:
            def _read_page_texts(key):
                return {s["id"]: (s["en"], s.get("zh") or "")
                        for para in read_json(key[0], {}).get("paras", ()) for s in para}

            if len(miss) >= 16:
                pool = self._read_pool
                if pool is None:
                    pool = self._read_pool = concurrent.futures.ThreadPoolExecutor(max_workers=4)
                loaded = list(pool.map(_read_page_texts, miss))
            else:
                loaded = [_read_page_texts(k) for k in miss]
            with self._pc_lock:
                pc = self._page_cache
                for key, val in zip(miss, loaded):
                    read[key] = val
                    pc[key] = val
                    pc.move_to_end(key)
                    if len(pc) > self.PAGE_CACHE_MAX:
                        pc.popitem(last=False)
        hits = []
        for b, p, path, mt, sid in found:
            s = read[(path, mt)].get(sid)
            if s:
                hits.append({"book": b, "page": p, "sid": sid, "en": s[0], "zh": s[1]})
        return {"hits": hits, "total": total, "per_book": per_book}


INDEX = Index()


# ---------------------------------------------------------------- library
CONFIG = os.environ.get("BR_CONFIG") or os.path.expanduser("~/Library/Application Support/BilingualReader/config.json")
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
    """A book's page size in mm [width, height], as the reader takes it (cloud.page_mm: the first page of a PDF, of a
    fixed-layout EPUB); [0, 0] where it cannot be told. Opens the book: never for a stub in the cloud."""
    return cloud.page_mm(path, build_module().open_book)


def inbox_root():
    """The folder of new books kept on this machine (config.json "inbox", BR_INBOX); None: none, not there, or inside the library."""
    ib = cloud.settings(_JSON_CACHE.get(CONFIG, {})).inbox
    root = library_root()
    if not ib or not os.path.isdir(ib):
        return None
    if root and (ib == root or ib.startswith(root + os.sep) or root.startswith(ib + os.sep)):
        return None
    return ib


def resolve_book(path, inbox=None, storage=None):
    """(file, folder, in the inbox?) of the book `path` of /api/library (relative to its own folder: the library's, or
    the inbox's: `inbox` says which; else the library's first, the inbox's first for storage "local"); None if there is no
    such book file there. Only names are looked at: nothing is opened."""
    tries = [(library_root(), False), (inbox_root(), True)]
    if inbox is True:
        tries = tries[1:]
    elif inbox is False:
        tries = tries[:1]
    elif storage == "local":
        tries.reverse()
    for base, is_inbox in tries:
        if not base:
            continue
        f = os.path.normpath(os.path.join(base, path or ""))
        if f.startswith(base + os.sep) and f.lower().endswith((".pdf", ".epub")) and os.path.isfile(f):
            return f, base, is_inbox
    return None


def known_fp(f, base):
    """A book's fingerprint without a download: the library cache's or its folder's index (a stub), else read from the
    file itself (on the disk: a few MiB, which is what library() does); None: a stub nothing is known of."""
    k = cloud.known_facts(f, base, _lib_cache if _lib_cache is not None else read_json(LIB_CACHE, {}))
    if k.get("fp"):
        return k["fp"]
    if cloud.is_dataless(f):
        return None
    try:
        return build_module().fingerprint(f)
    except OSError:
        return None


def library(probe_model=True):
    global _lib_cache
    if _lib_cache is None:
        _lib_cache = read_json(LIB_CACHE, {})
    bm = build_module()
    root = library_root()
    inbox = inbox_root()
    cset = cloud.settings(_JSON_CACHE.get(CONFIG, {}))
    lib_cloud = bool(root) and cloud.is_cloud_path(root)        # the library folder is a cloud mount (Google Drive, iCloud Drive)
    registered = translated_books()
    by_src = {b.get("source"): b for b in registered}
    by_fp = {b.get("fingerprint"): b for b in registered if b.get("fingerprint")}
    tr_fps = {b.get("fingerprint") for b in registered if b.get("pages") and b.get("fingerprint")}
    tr_srcs = {b.get("source") for b in registered if b.get("pages") and b.get("source")}
    skipped = _JSON_CACHE.get(os.path.join(HERE, "cache", "skipped.json"), {})
    st = _JSON_CACHE.get(os.path.join(HERE, "cache", "status.json"), {})
    chosen = _JSON_CACHE.get(bm.NATIVE_SET, {})     # fingerprint -> true: printed, false: to be translated
    printed = (NATIVE._all_ro() if hasattr(NATIVE, "_all_ro") else NATIVE.all()) if NATIVE else {}   # the printed editions made ready, by fingerprint
    running = lock_alive()
    files = []                                       # (file, the folder it is in, is it the inbox's?)
    for base, is_inbox in ((root, False), (inbox, True)):
        if not (base and os.path.isdir(base)):
            continue
        found = []
        for d, sub, names in os.walk(base):
            sub[:] = sorted(x for x in sub if not x.startswith(".") and os.path.join(d, x) != HERE
                            and not bm.is_project(os.path.join(d, x)))
            found += [os.path.join(d, n) for n in names if n.lower().endswith((".pdf", ".epub")) and not n.startswith(".")]
        # same order as the translator: EPUBs, then top-level books first, then by path
        found.sort(key=lambda f: (not f.lower().endswith(".epub"), f.count(os.sep), f.lower()))
        files += [(f, base, is_inbox) for f in found]
    index = {base: cloud.load_index(base) for base in {x[1] for x in files}}    # the folders' own indexes (a stub is told by them)
    cov = covers.published()                         # fingerprint -> {kind, rgb, dom, w, h}: the covers made so far (bookcovers.py)
    rack = _JSON_CACHE.get(STATE, {}).get("local") if lib_cloud else None
    rack = {e.get("path") for e in rack if isinstance(e, dict)} if isinstance(rack, list) else set()   # the cloud books kept here (/api/local)
    index_new = {}                                   # what a cloud library's index lacks of the books on the disk
    dirty = False

    def line(f, base, fs, dl):
        """The library cache's line for a file ([mtime, size, fingerprint, pages, title, version, page mm]). A file that is only
        a stub in the cloud (dl) is never opened, not even for its fingerprint: reading it makes the provider download all of
        it. What is known of it is the cache's and the folder's index; the rest stays unknown until it is on the disk."""
        nonlocal dirty
        c = _lib_cache.get(f)
        if not c or len(c) < 6 or c[0] != fs.st_mtime or c[1] != fs.st_size:
            c = [fs.st_mtime, fs.st_size, None, None, None, 2]  # mtime, size, fingerprint, pages, title, version
            ix = index.get(base, {}).get(os.path.relpath(f, base))
            if ix and ix.get("size") == fs.st_size and ix.get("fp"):
                c[2:5] = [ix["fp"], ix.get("pages"), ix.get("meta")]
                if ix.get("mm"):
                    c.append(ix["mm"])
            _lib_cache[f], dirty = c, True
        if c[2] is None and not dl:
            try:
                c[2], dirty = bm.fingerprint(f), True
            except OSError:
                pass
        return c

    # (the inbox first: a book that is in both is shown from the inbox, the copy on this machine)
    inbox_fps = set()
    for f, base, is_inbox in files:
        if is_inbox:
            try:
                fp = line(f, base, os.stat(f), cloud.is_dataless(f))[2]
            except OSError:
                continue
            if fp:
                inbox_fps.add(fp)
    out, seen_ids = [], set()
    for order, (f, base, is_inbox) in enumerate(files):
        try:
            fs = os.stat(f)
        except OSError:
            continue
        dl = cloud.is_dataless(f)
        c = line(f, base, fs, dl)
        if not is_inbox and c[2] and c[2] in inbox_fps:
            continue
        storage = "cloud" if dl or (lib_cloud and not is_inbox) else "local"
        lazy = dl or (storage == "cloud" and cset.lazy_prepare)       # not made ready until the reader asks (POST /api/prepare)
        b = by_src.get(f)
        if b is None:
            b = by_fp.get(c[2])
        total = (b or {}).get("total") or c[3]
        if (c[3] is None or c[4] is None) and not dl:
            try:
                bk = bm.open_book(f, "x", 130)
                c[3], dirty = bk.npages, True
                c[4] = bm.nice_title(f, bk.meta_title, bk.kind).rsplit(" (", 1)[0]
                total = total or bk.npages
            except Exception:
                c[4] = c[4] or ""
        if len(c) < 7 and not dl:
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
        mm = c[6] if len(c) > 6 and c[6] and c[6][0] else None
        entry = {"path": os.path.relpath(f, base), "kind": "epub" if f.lower().endswith(".epub") else "pdf",
                 "size": fs.st_size, "order": order, "id": (b or {}).get("id"),
                 "title": (b or {}).get("title"), "meta": c[4] or None, "done": done, "total": total, "state": state,
                 "mm": mm, "reason": skipped.get(f), "storage": storage, "materialized": not dl, "inbox": is_inbox, "fp": c[2],
                 "racked": not is_inbox and os.path.relpath(f, base) in rack, "cover": cov.get(c[2])}
        # read as printed, once made ready, unless the reader chose the translation (or it was translated
        # before and nobody chose); `want`: asked to be translated; `translated`: pages of it exist
        entry["want"] = c[2] is not None and chosen.get(c[2]) is False
        if done:
            entry["translated"] = {"id": b["id"], "done": done, "total": total}
        queued = bool(NATIVE) and NATIVE.pending(c[2], f)
        if NATIVE and c[2] and state != "current" and (
                bool(chosen[c[2]]) if c[2] in chosen else (c[2] not in tr_fps and os.path.abspath(f) not in tr_srcs)):
            e = NATIVE.ready(c[2], printed) or NATIVE.rebuildable_entry(c[2], printed)   # (its PDF gone, the EPUB there: made again as it is read)
            if not e:
                if not lazy:
                    NATIVE.want(f, c[2])                          # (told in the background)
            elif e.get("origin") != f:                    # moved: followed
                e = dict(e, origin=f, source=f if e["source"] == e["origin"] else e["source"])
                NATIVE.put(c[2], e)
            if e:
                entry.update(state="native", id=e["id"], title=e["title"], done=e["real"], total=e["real"],
                             mm=e["mm"], reason=None, native=True, want=False, **({"deck": True} if e.get("deck") else {}))
            elif done:                                            # (its translation stays to be read meanwhile)
                entry.update(preparing=True, reason=NATIVE.why(c[2]))
            else:
                why = NATIVE.why(c[2])
                entry.update(state="skipped" if why and not lazy else "preparing" if not lazy or queued else "cloud",
                             id=None, done=0, reason=why, native=True, want=False)
        elif lazy and state == "queued" and not entry["want"]:
            # a book in the cloud not yet made ready (nothing of it is known, or it is not wanted yet): it is fetched, and made
            # ready, when the reader opens it (POST /api/prepare), not before
            entry.update(state="preparing" if queued else "cloud", native=True, reason=NATIVE.why(c[2]) if NATIVE and c[2] else None)
        if lib_cloud and not is_inbox and not dl and c[2] and c[3] is not None and c[4] is not None and len(c) > 6:
            ix = index[base].get(entry["path"])
            if not ix or ix.get("size") != fs.st_size or ix.get("fp") != c[2]:
                index_new[entry["path"]] = {"size": fs.st_size, "mtime": fs.st_mtime, "fp": c[2], "pages": c[3],
                                            "meta": c[4] or None, "mm": c[6], "kind": entry["kind"]}
        out.append(entry)
    if dirty:
        try:
            os.makedirs(os.path.dirname(LIB_CACHE), exist_ok=True)
            tmp = "%s.%d.%d.tmp" % (LIB_CACHE, os.getpid(), threading.get_ident())
            with open(tmp, "w") as fh:
                json.dump(_lib_cache, fh)
            os.replace(tmp, LIB_CACHE)
        except OSError:
            pass
    if index_new:
        try:
            cloud.merge_index(root, index_new)             # (the cloud library's own index: what is on the disk is told in it, for the day it is a stub)
        except OSError:
            pass
    elsewhere = [{"id": b["id"], "title": b.get("title"), "done": len(b.get("pages", [])), "total": b.get("total"),
                  "source": b.get("source")} for b in registered if b["id"] not in seen_ids]
    model = None
    if probe_model:
        try:
            import urllib.request
            model = json.loads(urllib.request.urlopen("http://127.0.0.1:8090/service/status", timeout=0.5).read())
        except Exception:
            model = None
    todo = [x for x in out if x["state"] != "skipped" and not x.get("native")]
    return {
        "root": root, "inbox": inbox, "books": out, "elsewhere": elsewhere, "model": model, "translate": translate_on(),
        "job": {"running": running, "state": st.get("state") if running else (st.get("state") if st.get("state") in ("finished", "idle") else "stopped"),
                "book": st.get("book"), "book_id": st.get("book_id"), "page": st.get("page"), "pages": st.get("pages")},
        "totals": {"books": len(todo), "books_done": sum(x["state"] == "done" for x in todo),
                   "pages": sum(x["total"] or 0 for x in todo), "pages_done": sum(x["done"] for x in todo),
                   "skipped": sum(x["state"] == "skipped" for x in out), "native": sum(x["state"] == "native" for x in out)},
    }


# ---------------------------------------------------------------- table of contents
TOC_CACHE = {}
TOC_GEN = [0]                       # counts the times TOC_CACHE was cleared: a table made before that is not kept


def toc_forget():
    """The tables of contents made again from now (a book's edition chosen anew: its pages are numbered otherwise)."""
    with CACHE_LOCK:
        TOC_CACHE.clear()
        TOC_GEN[0] += 1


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
        with rack_reading(source):
            xml = subprocess.run(["pdftohtml", "-xml", "-stdout", "-i", "-q", "-f", "1", "-l", "1", source],
                                 capture_output=True, text=True, errors="replace", timeout=cloud.timeout(source, 60)).stdout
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
    with CACHE_LOCK:
        if book_id in TOC_CACHE:
            return TOC_CACHE[book_id]
        gen = TOC_GEN[0]
    if books is _BOOKS_FN:
        b = _books_snapshot()[1].get(book_id)
    else:
        b = next((x for x in books() if x["id"] == book_id), None)
    if not b:
        return []
    src = b.get("source", "")
    if b.get("kind") != "epub" and src and not os.path.exists(src):
        src = rebuilt_source(book_id) or src            # (a printed EPUB whose PDF was trimmed away: made again, not a table of nothing kept)
    if out_of_reach(src):
        return []                                       # (not kept: read when the provider is there again)
    was = bool(src) and b.get("kind") != "epub" and cloud.is_dataless(src)
    res = epub_toc(book_id) if b.get("kind") == "epub" else pdf_toc(src)
    if b.get("kind") != "epub":
        rack_note(book_id, fetched=was)                 # (the table of contents is read from the book itself: on the rack)
    if b.get("native"):                     # (its pages numbered as printed; read there in spreads, a deck's slide one to a page)
        res = [dict(e, label=e["page"], page=e["page"] if b.get("deck") else e["page"] // 2 + 1) for e in res]
    with CACHE_LOCK:
        if TOC_GEN[0] == gen:               # (not if the cache was cleared while this was being made)
            TOC_CACHE[book_id] = res
    return res


# ---------------------------------------------------------------- static files
GZIP_TYPES = (".js", ".css", ".json", ".html", ".svg")     # text, which compresses well (not pictures, models)
GZIP_MIN, GZIP_MAX = 256, 32 << 20                          # bytes: not worth it below, not read whole above


class Gzipped:
    """gzip copies of static files, in memory by path and version (mtime_ns, size); the oldest let go
    past MAX_BYTES. A file that does not shrink is remembered as that (b"")."""
    MAX_BYTES = 64 << 20

    def __init__(self):
        self.cache, self.size, self.lock = OrderedDict(), 0, threading.Lock()

    def peek(self, path, ver):
        """What is kept of this version of the file: its gzip copy; b"": it does not shrink; None: not worked out."""
        with self.lock:
            hit = self.cache.get(path)
            if hit and hit[0] == ver:
                self.cache.move_to_end(path)
                return hit[1]
        return None

    def get(self, path, ver, data):
        hit = self.peek(path, ver)
        if hit is not None:
            return hit or None
        gz = gzip.compress(data, 6, mtime=0)                # (mtime 0: the same bytes each time)
        if len(gz) >= len(data):
            gz = b""
        with self.lock:
            old = self.cache.get(path)
            if old and old[0][0] > ver[0]:                  # (a newer version was kept while this one was being worked out)
                return gz or None
            old = self.cache.pop(path, None)
            if old:
                self.size -= len(old[1])
            self.cache[path] = (ver, gz)
            self.size += len(gz)
            while self.size > self.MAX_BYTES and len(self.cache) > 1:
                self.size -= len(self.cache.popitem(last=False)[1][1])
        return gz or None


GZ = Gzipped()


def takes_gzip(header):
    """Accept-Encoding says gzip is welcome (named, and not with q=0)."""
    for part in (header or "").split(","):
        name, _, q = part.partition(";")
        if name.strip().lower() in ("gzip", "x-gzip"):
            q = q.strip()
            try:
                return not q.startswith("q=") or float(q[2:]) > 0
            except ValueError:
                return True
    return False


def etag_matches(header, etag):
    """If-None-Match names this ETag (or is *; a weak W/ tag counts, as it does for this header)."""
    tags = [t.strip() for t in header.split(",")]
    return "*" in tags or any((t[2:] if t.startswith("W/") else t) == etag for t in tags)


def not_modified_since(header, mtime):
    """If-Modified-Since is at or after the file's time (seconds, as the date has them)."""
    try:
        t = email.utils.parsedate_to_datetime(header)
    except (TypeError, IndexError, OverflowError, ValueError):
        return False
    if t.tzinfo is None:
        t = t.replace(tzinfo=datetime.timezone.utc)
    return int(mtime) <= t.timestamp()


_EPUB_PATH_RE = re.compile(r"/data/([\w.-]+)/book/(.+)")
_NOTES_PATH_RE = re.compile(r"/api/notes/(\w+)")
_CARDS_PATH_RE = re.compile(r"/api/cards/(\w+)")


# ---------------------------------------------------------------- HTTP
class Handler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True
    timeout = 30

    def log_message(self, *args):
        pass

    def send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        hdrs = getattr(self, "headers", None)
        small = None
        if len(body) >= 1024 and hdrs and takes_gzip(hdrs.get("Accept-Encoding")):
            gz = gzip.compress(body, 5, mtime=0)
            if len(gz) < len(body):
                small = gz
        out = small or body
        self.send_response(code)
        if code >= 400:
            self.close_connection = True
            self.send_header("Connection", "close")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(out)))
        if len(body) >= 1024:
            self.send_header("Vary", "Accept-Encoding")
        if small is not None:
            self.send_header("Content-Encoding", "gzip")
        self.end_headers()
        self.wfile.write(out)

    def send_cover(self, q):
        """GET /api/cover?id=<book id> | fp=<fingerprint>: the cover's JPEG (bookcovers.py), with its ETag and a day's max-age; 404 if the
        book has none, is not known, or the cover is not made yet (it is made in the background: asked for again later)."""
        fp = cover_fp(q)
        etag = covers.etag(fp) if fp else None
        path = covers.jpeg_path(fp) if etag else None
        if not path:
            return self.send_json({"error": "no cover"}, 404)
        inm = self.headers.get("If-None-Match")
        data = None
        if inm is None or not etag_matches(inm, etag):
            try:
                data = read_bytes(path)
            except OSError:
                return self.send_json({"error": "no cover"}, 404)
        self.cached = True                           # (its own Cache-Control, not "no-cache")
        self.send_response(200 if data is not None else 304)
        self.send_header("ETag", etag)
        self.send_header("Cache-Control", "max-age=86400")
        if data is None:
            return self.end_headers()
        self.send_header("Content-Type", "image/jpeg")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def send_books_json(self):
        if books is not _BOOKS_FN:
            return self.send_json(books())
        raw, etag_raw, gz, etag_gz = _books_http_payload()
        use_gz = gz is not None and takes_gzip(self.headers.get("Accept-Encoding"))
        etag = etag_gz if use_gz else etag_raw
        inm = self.headers.get("If-None-Match")
        if inm is not None and etag_matches(inm, etag):
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Vary", "Accept-Encoding")
            self.end_headers()
            return
        out = gz if use_gz else raw
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(out)))
        self.send_header("ETag", etag)
        self.send_header("Vary", "Accept-Encoding")
        if use_gz:
            self.send_header("Content-Encoding", "gzip")
        self.end_headers()
        self.wfile.write(out)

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

    def send_head(self):
        """SimpleHTTPRequestHandler's, for a plain file: an ETag (mtime_ns and size: strong, the file as
        it is) and 304 for a browser whose copy is current (If-None-Match; If-Modified-Since if it has no
        ETag yet), and the text types gzipped when the browser takes it (the ETag then tells which of the
        two it is: "-gz"). A Range, a directory, a missing file: as before."""
        if self.headers.get("Range"):
            return super().send_head()
        path = self.translate_path(self.path)
        if os.path.isdir(path):
            if not urlparse(self.path).path.endswith("/"):
                return super().send_head()            # (it redirects to the slash)
            path = next((p for p in (os.path.join(path, i) for i in ("index.html", "index.htm")) if os.path.isfile(p)), path)
        try:
            st = os.stat(path)
        except OSError:
            return super().send_head()
        if not stat.S_ISREG(st.st_mode) or path.endswith("/"):
            return super().send_head()                # (a listing, a 404)
        text = os.path.splitext(path)[1].lower() in GZIP_TYPES
        zippable = text and takes_gzip(self.headers.get("Accept-Encoding"))

        def worth(st):
            return zippable and GZIP_MIN <= st.st_size <= GZIP_MAX

        def squeezed(st, data=None):
            """The gzip copy that is sent of the file as it is (st): None if it is not sent gzipped (not for this one, or
            it does not shrink). The ETag says which it is, so it is worked out before: from `data` if read already."""
            if not worth(st):
                return None
            ver = (st.st_mtime_ns, st.st_size)
            hit = GZ.peek(path, ver)
            if hit is not None:
                return hit or None
            if data is None:
                try:
                    with open(path, "rb") as f:
                        data = f.read()
                except OSError:
                    return None
            return GZ.get(path, ver, data)

        def tag(st, small):
            return '"%x-%x%s"' % (st.st_mtime_ns, st.st_size, "-gz" if small else "")

        inm, ims = self.headers.get("If-None-Match"), self.headers.get("If-Modified-Since")
        if inm is not None or ims:
            etag = tag(st, squeezed(st))
            if etag_matches(inm, etag) if inm is not None else not_modified_since(ims, st.st_mtime):
                self.send_response(304)
                self.send_header("ETag", etag)
                if text:
                    self.send_header("Vary", "Accept-Encoding")
                self.end_headers()
                return None
        try:
            body = open(path, "rb")
        except OSError:
            return super().send_head()
        try:
            st = os.fstat(body.fileno())              # (the file opened: its size and time are of what is read)
            size, small = st.st_size, None
            if worth(st):
                data = body.read()
                body.close()
                small = squeezed(st, data)
                body = io.BytesIO(small or data)
                size = len(small or data)
            etag = tag(st, small)
            self.send_response(200)
            self.send_header("Content-type", self.guess_type(path))
            self.send_header("Content-Length", str(size))
            self.send_header("ETag", etag)
            self.send_header("Last-Modified", self.date_time_string(st.st_mtime))
            if text:
                self.send_header("Vary", "Accept-Encoding")
            if small:
                self.send_header("Content-Encoding", "gzip")
            self.end_headers()
            return body
        except BaseException:
            body.close()
            raise

    def do_GET(self):
        self.cached = False
        u = urlparse(self.path)
        if u.path == "/data/books.json":
            return self.send_books_json()
        m = _EPUB_PATH_RE.fullmatch(u.path)
        if m and not os.path.exists(os.path.join(DATA, m.group(1), "book")):
            notext = "notext=1" in u.query
            return self.epub_file(m.group(1), unquote(m.group(2)), notext=notext)
        if not u.path.startswith("/api/"):
            return super().do_GET()
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if u.path == "/api/page":
            try:
                p, w = int(q.get("p", 0)), min(4000, max(300, int(q.get("w", 1400))))
            except ValueError:
                return self.send_json({"error": "bad page"}, 400)
            data = PAGES.get(q.get("book", ""), p, w, q.get("bg") == "1", q.get("v", ""))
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
            return self.send_json(INDEX.search(q.get("q", ""), q.get("book") or None, int(q.get("limit", 300)), q.get("first") or None, int(q.get("per") or 0) or None))
        if u.path == "/api/leaves":
            return self.send_json(leaf_hashes(q.get("book", "")))
        if u.path == "/api/toc":
            return self.send_json(toc(q.get("book", "")))
        if u.path == "/api/notes":
            return self.send_json(_JSON_CACHE.get(NOTES, []))
        if u.path == "/api/titles":
            return self.send_json(_JSON_CACHE.get(TITLES, {}))
        if u.path == "/api/finished":
            return self.send_json({"books": FINISHED.all()})
        if u.path == "/api/places":
            found = PLACES.of(parse_qs(u.query).get("book", [""])[0])
            return self.send_json(found) if found is not None else self.send_json({"error": "no such book"}, 404)
        if u.path == "/api/cards":
            return self.send_json({"today": diary.day_of(time.time()), "cards": CARDS.all()})
        if u.path == "/api/diary":
            q = parse_qs(u.query)
            return self.send_json({"today": diary.day_of(time.time()), "days": DIARY.days(q.get("from", [""])[0], q.get("to", ["9999"])[0])})
        if u.path == "/api/state":
            return self.send_json(_JSON_CACHE.get(STATE, {"progress": {}, "bookmarks": []}))
        if u.path == "/api/shelves":
            d = _JSON_CACHE.get(SHELVES, {})
            out = {k: (d.get(k) if isinstance(d.get(k), dict) else {}) for k in SHELVES_DEFAULT}
            return self.send_json(out)
        if u.path == "/api/map":
            d = _JSON_CACHE.get(MAP_DATA, {})
            out = {
                "markers": d.get("markers") if isinstance(d.get("markers"), list) else [],
                "drawings": d.get("drawings") if isinstance(d.get("drawings"), list) else [],
                "prefs": d.get("prefs") if isinstance(d.get("prefs"), dict) else {},
            }
            return self.send_json(out)
        if u.path == "/api/cover":
            return self.send_cover(q)
        if u.path == "/api/library":
            with LIB_LOCK:
                return self.send_json(library())
        if u.path == "/api/local":
            return self.send_json(rack_view())
        if u.path == "/api/prepare":
            return self.send_json(*prepare_book({"path": q.get("path"), "id": q.get("id"), "storage": q.get("storage"),
                                                 "inbox": {"1": True, "true": True, "0": False, "false": False}.get(q.get("inbox"))}, start=False))
        self.send_json({"error": "not found"}, 404)

    def epub_file(self, book_id, name, notext=False):
        z = epub_zip(book_id)
        name = posixpath.normpath(name)
        if z is None or name.startswith(("/", "..")):
            return self.send_json({"error": "not found"}, 404)
        low = name.lower()
        is_xhtml = low.endswith((".xhtml", ".html"))
        is_text = is_xhtml or low.endswith((".css", ".svg", ".xml", ".js"))
        want_gz = is_text and takes_gzip(self.headers.get("Accept-Encoding"))
        try:
            if is_xhtml:
                data, gz, ver = z.read_xhtml(name, notext=notext, want_gz=want_gz)
            else:
                data, gz, ver = z.read_gz(name, want_gz=want_gz)
        except KeyError:
            return self.send_json({"error": "not found"}, 404)
        etag = '"%x-%x-%x%s%s"' % (ver[0] if ver else 0, ver[1] if ver else 0, len(data),
                                   "-nt" if (is_xhtml and notext) else "", "-gz" if gz else "")
        inm = self.headers.get("If-None-Match")
        if inm is not None and etag_matches(inm, etag):
            self.cached = True
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", "max-age=604800")
            if is_text:
                self.send_header("Vary", "Accept-Encoding")
            self.end_headers()
            return
        ctype = self.guess_type(name)
        if low.endswith((".xhtml", ".html", ".css")):
            ctype += "; charset=utf-8"
        out = gz or data
        self.cached = True
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(out)))
        self.send_header("ETag", etag)
        self.send_header("Cache-Control", "max-age=604800")
        if is_text:
            self.send_header("Vary", "Accept-Encoding")
        if gz:
            self.send_header("Content-Encoding", "gzip")
        self.end_headers()
        self.wfile.write(out)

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
            with READING_LOCK:                # (tabs beat at once: each reads what the other wrote, then adds its own)
                r = read_json(READING, {})
                r["seen"] = now
                if n.get("input"):
                    r["input"] = now
                write_json(READING, r)
            page = n.get("page")
            DIARY.beat(str(n["book"])[:200] if n.get("book") else None, page if isinstance(page, int) else None, now)
            return self.send_json({})
        if urlparse(self.path).path == "/api/prepare":
            return self.send_json(*prepare_book(self.body_json()))
        if urlparse(self.path).path == "/api/local":
            return self.send_json(*local_api(self.body_json()))
        if urlparse(self.path).path == "/api/drive":
            self.body_json()
            return self.send_json({"started": cloud.start_provider()})
        if urlparse(self.path).path == "/api/cards":
            card, new = CARDS.add(self.body_json(), diary.day_of(time.time()))
            return self.send_json({"card": card, "new": new}) if card else self.send_json({"error": "no word"}, 400)
        if urlparse(self.path).path == "/api/speak":
            n = self.body_json()
            try:
                data = SPEAKER.audio(n.get("text"), n.get("lang"), float(n.get("rate") or 1))
            except (ValueError, TypeError, AttributeError):
                return self.send_json({"error": "bad request"}, 400)
            return self.send_bytes(data, "audio/mp4") if data else self.send_json({"error": "no voice"}, 404)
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
                st = with_last_read(st, read_json(STATE, {}))
                write_json(STATE, st)
            return self.send_json(st)
        if path == "/api/shelves":
            d = self.body_json()
            if not isinstance(d, dict):
                return self.send_json({"error": "invalid shelves payload"}, 400)
            out = {k: (d.get(k) if isinstance(d.get(k), dict) else {}) for k in SHELVES_DEFAULT}
            with LOCK:
                write_json(SHELVES, out)
            return self.send_json(out)
        if path == "/api/map":
            d = self.body_json()
            if not isinstance(d, dict):
                return self.send_json({"error": "invalid map payload"}, 400)
            out = {
                "markers": d.get("markers") if isinstance(d.get("markers"), list) else [],
                "drawings": d.get("drawings") if isinstance(d.get("drawings"), list) else [],
                "prefs": d.get("prefs") if isinstance(d.get("prefs"), dict) else {},
            }
            with LOCK:
                write_json(MAP_DATA, out)
            return self.send_json(out)
        if path == "/api/native":
            return self.set_native(self.body_json())
        if path == "/api/translate":
            return self.set_translate(self.body_json())
        if path == "/api/finished":
            e = FINISHED.seal(self.body_json(), datetime.datetime.now())
            return self.send_json(e) if e else self.send_json({"error": "no book"}, 400)
        m = _CARDS_PATH_RE.fullmatch(path)
        if m:
            card = CARDS.change(m.group(1), self.body_json(), diary.day_of(time.time()))
            return self.send_json(card) if card else self.send_json({"error": "no such card"}, 404)
        m = _NOTES_PATH_RE.fullmatch(path)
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
        """A book of the library read as printed (no translation), or to be translated (when the
        switch for translating is on). A book translated before can be read as printed too: its
        printed edition is made ready (its own id), the translated pages stay where they are."""
        hit = resolve_book(n.get("path"), n.get("inbox") if isinstance(n.get("inbox"), bool) else None, n.get("storage"))
        if not NATIVE or not hit:
            return self.send_json({"error": "no such book"}, 404)
        f = hit[0]
        b = build_module()
        fp = known_fp(f, hit[1]) or b.fingerprint(f, fetch=True)      # (a stub in the cloud nothing is known of: read, as the reader asked for it)
        with LOCK:
            chosen = read_json(b.NATIVE_SET, {})
            chosen[fp] = bool(n.get("native"))
            write_json(b.NATIVE_SET, chosen)
        if n.get("native"):
            NATIVE.retry(f, fp)
        toc_forget()
        return self.send_json({"ok": True})

    def set_translate(self, n):
        """The one switch for translating at all, kept in the app's config.json ("translate"); the
        menu-bar app (app/reader_app.py) runs the job while it is on, stops it when it goes off."""
        # (the file is the menu-bar app's too: only this key is set, in what is on disk now, and written
        # whole in one step; the library folder is never lost)
        cfg = confio.update(CONFIG, {"translate": bool(n.get("on"))})
        return self.send_json({"ok": True, "translate": cfg["translate"]})

    def do_DELETE(self):
        if urlparse(self.path).path.startswith("/api/finished/"):
            return self.send_json({"ok": True}) if FINISHED.drop(unquote(urlparse(self.path).path[len("/api/finished/"):])) else self.send_json({"error": "not sealed"}, 404)
        m = _CARDS_PATH_RE.fullmatch(urlparse(self.path).path)
        if m:
            return self.send_json({"ok": True}) if CARDS.drop(m.group(1)) else self.send_json({"error": "no such card"}, 404)
        m = _NOTES_PATH_RE.fullmatch(urlparse(self.path).path)
        if not m:
            return self.send_json({"error": "not found"}, 404)
        with LOCK:
            notes = read_json(NOTES, [])
            write_json(NOTES, [x for x in notes if x["id"] != m.group(1)])
        self.send_json({"ok": True})


def prepare_book(n, start=True):
    """_prepare_book, and for a book of a cloud library asked for to be read (start): on the rack of the books kept on
    this machine, the oldest beyond its size given back (the answer says which: "evicted"). n: {path, ..., open, desk, keep}."""
    if n.get("id") and not n.get("path"):                     # (by its id, as the reader has it: a book of any other folder has nothing to wait for)
        at = cloud_origin(n["id"])
        if not at:
            return {"status": "ready", "id": n["id"], "materialized": True}, 200
        n = dict(n, path=os.path.relpath(at[0], at[1]), inbox=False)
    out, code, hit = _prepare_book(n, start)
    if hit:
        try:
            out["size"] = os.lstat(hit[0]).st_size
        except OSError:
            pass
        if code == 200 and out.get("status") != "ready" and not out.get("materialized") and cloud.provider_down(hit[0]):
            out["down"] = True                               # (nothing will come: the reader is told, and may start it)
    if start and code == 200 and hit and not hit[2] and cloud.is_cloud_path(hit[1]):
        remember_hints(n)
        out["racked"] = True
        out["evicted"] = rack_add(hit[0], hit[1], out.get("fp"), n)
    return out, code


def _prepare_book(n, start=True):
    """(answer, http code, the book's (file, folder, in the inbox?)) of POST /api/prepare {path[, inbox, storage]}: the book of /api/library made ready to be read, put first in the
    queue whatever else waits (a book that is only a stub in the cloud is downloaded then, as the one thing that is: nothing
    else is ever fetched), and {status, id, fp}: "ready" (id: its id; open it: nothing to wait for), "fetching" (its pages are known, id is
    given, but its file is not on this machine yet: ask again), "preparing" (ask again: GET /api/prepare?path=, or look at /api/library).
    With start False (the GET) nothing is started and the status may also be "failed" (reason) or "cloud" (not asked for).
    A book chosen to be translated is not made ready as printed: "ready" if its pages exist, else "translate"."""
    if not NATIVE:
        return {"error": "books read as printed are not available"}, 503, None
    hit = resolve_book(n.get("path"), n.get("inbox") if isinstance(n.get("inbox"), bool) else None, n.get("storage"))
    if not hit:
        return {"error": "no such book"}, 404, None
    f, base, _ = hit
    fp = known_fp(f, base)
    dl = cloud.is_dataless(f)
    out = {"status": "cloud", "id": None, "fp": fp, "materialized": not dl}
    bm = build_module()
    if fp and not bm.native_flag(f, fp):
        reg = next((x for x in translated_books() if x.get("fingerprint") == fp and x.get("pages")), None)
        if reg and start:
            touch_last_read(reg["id"])
            if dl:
                fetch_ask(f)                                   # (its pages' pictures and pieces are read from the book itself)
        out.update(status="translate" if not reg else "ready" if not dl else "fetching" if start or fetch_recent(f) else "cloud", id=reg["id"] if reg else None)
        return out, 200, hit
    ents = NATIVE._all_ro() if hasattr(NATIVE, "_all_ro") else NATIVE.all()
    e = NATIVE.ready(fp, ents) if fp else None
    if e:
        src = f if e.get("source") in (e.get("origin"), f) else e.get("source")     # (what its pages are read from: the book, or an EPUB's printed PDF, which is on this machine)
        if start:
            touch_last_read(e["id"])
            if src and cloud.is_dataless(src):
                fetch_ask(src)                                     # (asked for at once; it comes in its own time: "fetching" till it is here)
        wait = bool(src) and cloud.is_dataless(src)
        out.update(status=("fetching" if start or fetch_recent(src) else "cloud") if wait else "ready", id=e["id"])
        return out, 200, hit
    r = NATIVE.rebuildable_entry(fp, ents) if fp else None       # (its printed PDF is gone: made again, the rest is kept)
    if r:
        out["id"] = r["id"]
    if start:
        NATIVE.want_front(f, fp)
        if dl:
            fetch_ask(f)                                           # (the provider starts at once: the queue may be busy with another)
        out["status"] = "preparing"
    elif NATIVE.pending(fp, f):
        out["status"] = "preparing"
    elif fp and NATIVE.why(fp):
        out.update(status="failed", reason=NATIVE.why(fp))
    return out, 200, hit


# ---------------------------------------------------------------- the rack: the cloud books kept on this machine
# The books of a cloud library that are on the disk are exactly the ones on the rack (notes/state.json "local": [{path, fp, id,
# added[, stuck]}], oldest first, path relative to the library): a book asked for to be read is put at the end, and past the
# size (config cloud.local_books, 8; more if the desk's book slide holds more: see sync) the oldest is given back, first in first
# out: its file is a stub in the cloud again and the printed PDF made of an EPUB is deleted (its pages, notes and text index stay:
# the PDF is made again as it is read). A book gets on the rack when it is asked for (POST /api/local {add}, POST /api/prepare) and
# when it is read through the server (a page rendered, an EPUB opened, its table of contents made: rack_note), also if it had
# been fetched before (a migrated library's books that already have their pages). The desk's book slide is the rack's own
# list (POST /api/local {sync: true, desk: [ids], open}: notes/state.json "desk", latest first): its books and the open book
# are never given back, whatever else is. Never given back, too: books the reader names (the request's open / desk / keep: ids),
# one read in the last ten minutes (notes/state.json "paged"), one being read this moment or still being fetched, the book just put
# on it. A book that cannot be given back (not uploaded yet) stays, marked "stuck", the next oldest goes in its place, and it is
# tried again at the next change (and every minute: rack_gc); if every book beyond the size is held the rack stays over its size
# till one is not.
LOCAL_LOCK = threading.RLock()       # one change of the rack at a time (giving a book back is slow: it is not done under LOCK)
LOCAL_RECENT = 600                   # s: a book whose place changed this recently is being read
RACK_NOTE_EVERY = 60.0               # s: a book read again is looked at for the rack no sooner than this
RACK_FETCHED_EVERY = 2.0             # s: a book that was a stub (the pages of it asked for at once, all waiting for it)
RACK_STRAYS = 4                      # the most books of the disk not on the rack that one round of rack_gc takes in (to be given back as the rest)
RACK_ASYNC = True                    # a book read is put on the rack on a thread of its own (False: in line, as the tests have it)
HINTS_FOR = 3600                     # s: the open book and keep list a request named stay known to the rack's own rounds this long
DESK_MAX = 64
RACK_STATE_LOCK = threading.Lock()
RACK_READS = {}                      # path -> reads in flight (a page rendered, a table of contents made): not given back meanwhile
RACK_NOTED = {}                      # book id -> time.monotonic() of the last time it was looked at for the rack
FETCH_ASKED = {}                     # path -> time.time() its download was asked for (POST /api/prepare)
LOCAL_HINTS = {"at": 0.0}


def local_capacity():
    return cloud.settings(_JSON_CACHE.get(CONFIG, {})).local_books


def _k(path):
    return os.path.abspath(path)


def _under_here(path):
    return path == HERE or path.startswith(HERE + os.sep)


def desk_ids():
    """The ids of the books in the desk's book slide, latest first, as the reader last said (notes/state.json "desk")."""
    st = read_json(STATE, {})
    d = st.get("desk") if isinstance(st, dict) else None
    return [x for x in d if isinstance(x, str)] if isinstance(d, list) else []


def desk_save(ids):
    with LOCK:
        st = read_json(STATE, {"progress": {}, "bookmarks": []})
        st = dict(st) if isinstance(st, dict) else {"progress": {}, "bookmarks": []}
        if st.get("desk") == ids:
            return
        st["desk"] = ids
        write_json(STATE, st)


def rack_capacity():
    """How many books the rack holds: the config's size, or one more than the desk's slide has books (a desk of twelve is not cut to eight)."""
    return max(local_capacity(), len(desk_ids()) + 1)


@contextlib.contextmanager
def rack_reading(path):
    """The file is being read (pdftoppm, pdftohtml): it is not given back meanwhile."""
    k = _k(path)
    with RACK_STATE_LOCK:
        RACK_READS[k] = RACK_READS.get(k, 0) + 1
    try:
        yield
    finally:
        with RACK_STATE_LOCK:
            n = RACK_READS.get(k, 1) - 1
            if n > 0:
                RACK_READS[k] = n
            else:
                RACK_READS.pop(k, None)


def fetch_ask(path):
    """The provider asked to download the file (it returns at once: the file is a stub till it is there)."""
    ok = cloud.download(path)
    with RACK_STATE_LOCK:
        FETCH_ASKED[_k(path)] = time.time()
    return ok


def fetch_recent(path):
    return time.time() - FETCH_ASKED.get(_k(path), 0) < LOCAL_RECENT


def rack_busy(path):
    """Read at this moment, or asked for and not here yet: not to be given back."""
    return bool(RACK_READS.get(_k(path))) or (fetch_recent(path) and cloud.is_dataless(path))


def close_zips(path):
    """The EPUB's open handles let go and forgotten (a file held open is not given back by the provider)."""
    k = _k(path)
    with ZIP_LOCK:
        zs = [_ZIPS.pop(b) for b in [b for b, z in _ZIPS.items() if _k(z.src) == k]]
    for z in zs:
        z.close()
    return len(zs)


def remember_hints(h, sync=False):
    """What a request named as the open book and keep (ids) is remembered for the rack's own rounds, which have no request (a
    book read, rack_gc). A sync names the open book anew, none at all too."""
    if not isinstance(h, dict):
        return
    with RACK_STATE_LOCK:
        if sync:
            LOCAL_HINTS["open"] = h.get("open") if isinstance(h.get("open"), str) else None
        elif h.get("open") is not None:
            LOCAL_HINTS["open"] = h["open"]
        if h.get("keep") is not None:
            LOCAL_HINTS["keep"] = h["keep"]
        LOCAL_HINTS["at"] = time.time()


def rack_hints():
    with RACK_STATE_LOCK:
        if time.time() - LOCAL_HINTS["at"] > HINTS_FOR:
            return {}
        return {k: v for k, v in LOCAL_HINTS.items() if k != "at" and v is not None}


def _all_printed():
    return (NATIVE._all_ro() if hasattr(NATIVE, "_all_ro") else NATIVE.all()) if NATIVE else {}


def cloud_origin(book_id, ents=None, root=None):
    """(file, library folder) of the book of the cloud library this id is read from: the file books.json says, or for an EPUB read
    as printed (its printed PDF is made here, in cache/) the EPUB itself; None for any other book (a local library, the inbox,
    one the library does not hold)."""
    root = root or library_root()
    if not root or not cloud.is_cloud_path(root):
        return None
    cands = []
    src = source_of(book_id)
    if src:
        cands.append(src)
    for e in (_all_printed() if ents is None else ents).values():
        if e.get("id") == book_id:
            cands.append(e.get("origin") or "")
            break
    for f in cands:
        if f and f.lower().endswith((".pdf", ".epub")) and _k(f).startswith(root + os.sep):
            return _k(f), root
    return None


def rack_note(book_id, fetched=False):
    """The book is being read through the server (a page rendered, an EPUB opened, its table of contents made): a book of the
    cloud library not yet on the rack is put on it (the oldest beyond its size given back), whether it was asked for before or
    its file had been fetched by this very read. At most once a minute for a book, but at once if it was a stub (fetched)."""
    now = time.monotonic()
    with RACK_STATE_LOCK:
        if now - RACK_NOTED.get(book_id, -1e9) < (RACK_FETCHED_EVERY if fetched else RACK_NOTE_EVERY):
            return
        RACK_NOTED[book_id] = now
    if RACK_ASYNC:
        threading.Thread(target=_rack_note, args=(book_id,), daemon=True).start()
    else:
        _rack_note(book_id)


def _rack_note(book_id):
    try:
        hit = cloud_origin(book_id)
        if not hit:
            return
        f, root = hit
        rel = os.path.relpath(f, root)
        with LOCAL_LOCK:
            if any(e.get("path") == rel for e in rack_entries()):
                return
            rack_add(f, root, known_fp(f, root), {})                   # (the book put on it is not the one to go: rack_add sees to that)
    except Exception as x:
        print("rack: %s" % x, flush=True)


def rack_entries():
    st = read_json(STATE, {})
    lst = st.get("local") if isinstance(st, dict) else None
    return [dict(e) for e in lst if isinstance(e, dict) and e.get("path")] if isinstance(lst, list) else []


def rack_save(lst):
    with LOCK:
        st = read_json(STATE, {"progress": {}, "bookmarks": []})
        st = dict(st) if isinstance(st, dict) else {"progress": {}, "bookmarks": []}
        if st.get("local") == lst:
            return                                    # (each minute's look at the rack, nothing changed: written all the same, it wrote over the file's .bak)
        st["local"] = lst
        write_json(STATE, st)


def rack_file(e):
    return os.path.join(library_root() or "", e["path"])


def rack_refresh(lst):
    """([entries], {path: answer of GET /api/prepare}): the entries with what is known of each now (its fingerprint, its id once
    it is ready); one whose file is gone is dropped."""
    keep, res = [], {}
    for e in lst:
        r, code = prepare_book({"path": e["path"], "inbox": False}, start=False)
        if code != 200:
            continue
        if r.get("fp"):
            e["fp"] = r["fp"]
        if r.get("id"):
            e["id"] = r["id"]
        keep.append(e)
        res[e["path"]] = r
    return keep, res


def rack_evict(e):
    """(True, None) once the copy of the book on this machine is given back; (False, why) if it cannot be yet."""
    if SCRATCH:
        return False, "a test server gives nothing back"
    f = rack_file(e)
    if os.path.exists(f) and not cloud.is_dataless(f):
        close_zips(f)                                                 # (an EPUB held open here would not be given back)
        if not cloud.evict(f):
            return False, "not uploaded yet" if cloud.is_uploaded(f) is not True else "the system would not give it back"
    ents = _all_printed()
    ent = ents.get(e.get("fp")) if e.get("fp") else None
    if ent and ent.get("origin") == f and ent.get("source") and ent["source"] != f:       # (an EPUB's printed PDF: made again when it is read)
        try:
            os.remove(ent["source"])
        except OSError:
            pass
    return True, None


def rack_trim(hints=None, clear=False, sync=False):
    """The oldest books beyond the rack's size given back (clear: every one but the open book and those named in `keep`; sync:
    every one but the open book, the desk's and those named in `keep`); the list of what was: [{path, id}]. hints: {open: id,
    desk: [ids], keep: [ids]} (an id may be a path or fingerprint, too). The desk's own books (notes/state.json "desk") are held,
    but by a clear. Held, too: a book read in the last ten minutes (not by a clear or a sync), one being read, one being fetched."""
    hints = hints or {}
    if not clear:                                      # (what no request names: the open book the reader last said, and its keep list)
        hints = dict(rack_hints(), **{k: v for k, v in hints.items() if v is not None})
    names = set()
    for k in ("open", "keep") if clear else ("open", "desk", "keep"):
        v = hints.get(k)
        names.update([v] if isinstance(v, str) else [x for x in v if isinstance(x, str)] if isinstance(v, list) else [])
    everything = clear or sync
    with LOCAL_LOCK:
        desk = [] if clear else desk_ids()
        names.update(desk)
        lst, _ = rack_refresh(rack_entries())
        ents, root = _all_printed(), library_root()
        desk_paths = set()                                              # (the desk's books by their files: a book is on the rack before it has an id)
        for d in desk:
            o = cloud_origin(d, ents, root)
            if o:
                desk_paths.add(os.path.relpath(o[0], root))
        last = read_json(STATE, {}).get("paged")           # (the place in a book changed: it is being read)
        last = last if isinstance(last, dict) else {}
        cut = time.time() - LOCAL_RECENT
        over, gone, keep = len(lst) - (0 if clear else rack_capacity()), [], []
        for e in lst:                                                   # (oldest first)
            f = rack_file(e)
            held = bool({e.get("id"), e.get("fp"), e["path"]} & names) or e["path"] in desk_paths or rack_busy(f)
            if not everything:
                held = held or (e.get("id") and (last.get(e["id"]) or 0) > cut)
            victim = (everything or over > 0) and not held and not (NATIVE and NATIVE.pending(e.get("fp"), f))
            if victim:
                ok, why = rack_evict(e)
                if ok:
                    gone.append({"path": e["path"], "id": e.get("id")})
                    over -= 1
                    continue
                e["stuck"] = why
            keep.append(e)
        rack_save(keep)
    return gone


def rack_add(f, base, fp, hints):
    """The book on the rack (at the end, unless it is there); the oldest beyond the size given back: what was."""
    rel = os.path.relpath(f, base)
    hints = dict(hints or {}, keep=[rel] + [x for x in (hints or {}).get("keep") or [] if isinstance(x, str)])     # (the book just put on it is not the one to go)
    with LOCAL_LOCK:
        lst = rack_entries()
        if not any(e["path"] == rel or (fp and e.get("fp") == fp) for e in lst):
            lst.append({"path": rel, "fp": fp, "id": None, "added": time.time()})
            rack_save(lst)
        return rack_trim(hints)


def rack_sweep(hints):
    """Every book of the cloud library that is on the disk, not on the rack and not the open one (or named in keep) given back (a
    file another program fetched): the list of what was. Only a file the provider says is uploaded; never the rack's own books
    (rack_trim has those), a file being read or fetched, a code project, or anything in this program's own folder."""
    root = library_root()
    if SCRATCH or not root or not cloud.is_cloud_path(root):
        return []
    names = set()
    for k in ("open", "keep"):
        v = hints.get(k)
        names.update([v] if isinstance(v, str) else [x for x in v if isinstance(x, str)] if isinstance(v, list) else [])
    bm = build_module()
    gone = []
    with LOCAL_LOCK:                                  # (the rack as it is now, not as it was when a trim before this one began)
        on = {_k(rack_file(e)) for e in rack_entries()}
        held = set()
        for fp, ent in _all_printed().items():
            if ent.get("id") in names or fp in names:
                held.update(_k(x) for x in (ent.get("origin"), ent.get("source")) if x)
        held |= {_k(x) for x in (NATIVE.busy_paths() if NATIVE and hasattr(NATIVE, "busy_paths") else ())}   # (a book being fetched is not given back)
        for d, sub, fnames in os.walk(root):
            sub[:] = sorted(x for x in sub if not x.startswith(".") and not _under_here(_k(os.path.join(d, x)))
                            and not bm.is_project(os.path.join(d, x)))
            for n in fnames:
                f = _k(os.path.join(d, n))
                if not n.lower().endswith((".pdf", ".epub")) or n.startswith(".") or _under_here(f) or f in held or f in on \
                        or os.path.relpath(f, root) in names or rack_busy(f) or cloud.is_dataless(f):
                    continue
                close_zips(f)
                if cloud.evict(f):
                    gone.append({"path": os.path.relpath(f, root), "id": None})
    return gone


def rack_gc(lib=None):
    """The rack looked after now and then (watch_library, each minute): ([taken in], [given back]). Books of the disk that are
    not on the rack (fetched by another program, or before the library was on the cloud) are taken in, the oldest first, a few
    a round, at the front (the first to go), then the oldest beyond the rack's size are given back and a book that was not
    uploaded yet is tried again. Only for a library on a cloud mount; config cloud.background_gc false: not at all."""
    root = library_root()
    if not root or not cloud.is_cloud_path(root) or not cloud.settings(_JSON_CACHE.get(CONFIG, {})).background_gc:
        return [], []
    with LOCAL_LOCK:
        lst = rack_entries()
        on = {e["path"] for e in lst}
        taken = []
        if lib:
            cand = []
            for b in lib.get("books", []):
                if b.get("storage") == "cloud" and b.get("materialized") and not b.get("inbox") and b.get("path") and b["path"] not in on \
                        and not rack_busy(os.path.join(root, b["path"])):
                    try:
                        cand.append((os.stat(os.path.join(root, b["path"])).st_mtime, b))
                    except OSError:
                        continue
            cand.sort(key=lambda x: x[0])
            taken = [{"path": b["path"], "fp": b.get("fp"), "id": b.get("id"), "added": mt} for mt, b in cand[:RACK_STRAYS]]
        if taken:
            rack_save(taken + lst)
        gone = rack_trim(rack_hints())
    return taken, gone


def rack_view():
    """{capacity, cloud, desk, books: [{path, id, fp, title, status, materialized, size, added, stuck}], used_bytes}: the rack as it is."""
    root = library_root()
    out = {"capacity": rack_capacity(), "cloud": bool(root) and cloud.is_cloud_path(root), "desk": desk_ids(), "books": [], "used_bytes": 0}
    if not out["cloud"]:
        return out
    with LOCAL_LOCK:
        before = rack_entries()
        lst, res = rack_refresh(before)
        if lst != before:
            rack_save(lst)
    ents = _all_printed()
    for e in lst:
        r = res[e["path"]]
        f = rack_file(e)
        try:
            size = os.stat(f).st_size
        except OSError:
            size = None
        title = (ents.get(e.get("fp")) or {}).get("title") or os.path.splitext(os.path.basename(e["path"]))[0]
        out["books"].append({"path": e["path"], "id": r.get("id") or e.get("id"), "fp": e.get("fp"), "title": title,
                             "status": r["status"], "materialized": r.get("materialized"), "size": size,
                             "added": e.get("added"), "stuck": e.get("stuck"), **({"reason": r["reason"]} if r.get("reason") else {})})
        if size and r.get("materialized"):
            out["used_bytes"] += size
    return out


def rack_sync(n):
    """(answer, code) of POST /api/local {sync: true, desk: [ids, latest first], open: id or null[, keep]}: the desk's book slide
    is the rack's own list (notes/state.json "desk"; an id that is not of a book of the cloud library is of no concern to it and
    is left out), and what stays on this machine is the open book, the desk's books, those named in keep and any being read,
    fetched or made ready: every other book is given back (a stub in the cloud again)."""
    if not isinstance(n.get("desk"), list):
        return {"error": "sync needs the desk's books (desk: [ids], latest first)"}, 400
    ids = []
    for x in n["desk"]:
        if isinstance(x, str) and x and x not in ids:
            ids.append(x)
    open_id = n.get("open") if isinstance(n.get("open"), str) else None
    hints = {"open": open_id, "keep": n.get("keep")}
    with LOCAL_LOCK:
        ents, root = _all_printed(), library_root()
        ids = [x for x in ids[:DESK_MAX] if cloud_origin(x, ents, root)]
        desk_save(ids)
        remember_hints(hints, sync=True)
        gone = rack_trim(hints, sync=True) if root and cloud.is_cloud_path(root) else []
    return dict(rack_view(), evicted=gone), 200


def local_api(n):
    """(answer, code) of POST /api/local: {add: path[, inbox, storage, open, desk, keep]}, {clear: true[, open, keep, sweep]} or
    {sync: true, desk: [ids], open: id or null[, keep]}."""
    if not isinstance(n, dict):
        return {"error": "bad request"}, 400
    if n.get("sync"):
        return rack_sync(n)
    hints = {k: n.get(k) for k in ("open", "desk", "keep")}
    if n.get("clear"):
        with LOCAL_LOCK:                                              # (the trim and the sweep as one: the rack is not changed between them)
            desk_save([])                                             # (given back: the desk's list of what is kept here is empty, too)
            gone = rack_trim(hints, clear=True) + (rack_sweep(hints) if n.get("sweep") else [])
        return dict(rack_view(), evicted=gone), 200
    if isinstance(n.get("add"), str):
        res, code = prepare_book(dict(hints, path=n["add"], inbox=n.get("inbox"), storage=n.get("storage")))
        if code != 200:
            return res, code
        gone = res.pop("evicted", [])
        return dict(rack_view(), added=res, evicted=gone), 200
    return {"error": "add a book (add: path), clear (clear: true) or sync (sync: true, desk: [ids])"}, 400


def cover_fp(q):
    """The fingerprint a request for a cover names: fp= (as it is), or id= (a book of books.json, translated or read as printed; its
    fingerprint, else its file's as the library knows it); None if there is no such book."""
    fp = q.get("fp")
    if fp:
        return fp if covers.FP_RE.match(fp) else None
    bid = q.get("id")
    if not bid:
        return None
    b = _books_snapshot()[1].get(bid) or next((x for x in translated_books() if x.get("id") == bid), None)
    if b is None and NATIVE:
        ents = NATIVE._all_ro() if hasattr(NATIVE, "_all_ro") else NATIVE.all()
        b = next((x for x in ents.values() if x.get("id") == bid), None)
    if not b:
        return None
    if b.get("fingerprint"):
        return b["fingerprint"]
    src = b.get("source") or b.get("origin")
    return known_fp(src, library_root()) if src and os.path.isfile(src) else None


COVERS_ROUND_SECONDS = 40            # s: one round of covers takes no longer than this (the rest is for the next)
COVERS_NICE = 10                     # the programs it runs (pdftoppm, pdfimages) are given less of the processor


def covers_round(lib):
    """One round of the covers of the library's books (bookcovers.py): books that are on the disk and have no verdict yet, at most
    covers.per_round() (20; BR_COVERS_PER_ROUND, config.json covers.per_round), books made ready first, with the least priority. A book
    that is only a stub in the cloud is never opened for it (it waits for the day it is on the disk); a book of the rack is held on it
    while its cover is made."""
    if not covers.available():
        return 0
    left = covers.per_round(_JSON_CACHE.get(CONFIG, {}))
    end = time.monotonic() + COVERS_ROUND_SECONDS
    todo = [e for e in lib.get("books", []) if e.get("fp") and e.get("materialized") and covers.wanted(e["fp"])]
    todo.sort(key=lambda e: e.get("id") is None)
    done = 0
    for e in todo:
        if done >= left or time.monotonic() > end:
            break
        hit = resolve_book(e["path"], inbox=e.get("inbox"))
        if not hit or cloud.is_dataless(hit[0]):
            continue
        with rack_reading(hit[0]):
            r = covers.ensure(hit[0], e["fp"], nice=COVERS_NICE)
        done += r in ("made", "none", "error")
    return done


def watch_library():
    """The library looked through now and then, so that books needing no translation are made
    ready as soon as they are put there."""
    time.sleep(3)
    while True:
        lib = None
        try:
            with LIB_LOCK:
                lib = library(probe_model=False)
            rack_gc(lib)                    # (the books kept on this machine: those beyond the rack's size given back, a stuck one tried again)
        except Exception as e:
            print("library: %s" % e)
        try:
            if lib:
                covers_round(lib)           # (a few covers of the books on the disk, as they come: bookcovers.py)
        except Exception as e:
            print("covers: %s" % e)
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


def watch_sources(srv):
    """The server's own Python, changed on disk (serve.py, faces.py, native.py, ... — the
    project's modules it has loaded): the process started again in place with it (the same
    process id, so the menu-bar app still holds it), a refresh of the browser then enough. A file
    that does not compile is not taken: the server keeps running as it is until it is fixed."""
    import py_compile

    def ours():
        out = {}
        for m in list(sys.modules.values()):
            f = getattr(m, "__file__", None) or ""
            if f.endswith(".py") and os.path.abspath(f).startswith(HERE + os.sep) and "/.venv" not in f:
                out[os.path.abspath(f)] = None
        out[os.path.abspath(__file__)] = None
        return list(out)

    def stamp(files):
        s = {}
        for f in files:
            try:
                s[f] = os.stat(f).st_mtime
            except OSError:
                s[f] = None
        return s

    seen = stamp(ours())
    while True:
        time.sleep(1.5)
        files = ours()
        now = stamp(files)
        changed = [f for f in files if f in seen and now.get(f) != seen.get(f)]
        seen.update({f: t for f, t in now.items() if f not in seen})
        if not changed:
            continue
        time.sleep(0.5)                       # (an editor's write in parts: the file whole first)
        try:
            for f in changed:
                py_compile.compile(f, doraise=True)
        except (py_compile.PyCompileError, OSError) as e:     # (OSError: the file moved or gone meanwhile)
            print("not restarted, %s" % str(getattr(e, "msg", e)).strip().splitlines()[-1], flush=True)
            seen.update(stamp(changed))
            continue
        print("restarting for %s" % ", ".join(os.path.basename(f) for f in changed), flush=True)
        try:
            from faces import FACES                 # (its Chrome closed, not left behind)
            FACES.stop()
        except Exception:
            pass
        srv.server_close()
        flags = ["-E"] if sys.flags.ignore_environment else []
        os.execv(sys.executable, [sys.executable, *flags, *sys.argv])


if __name__ == "__main__":
    lean_malloc()
    srv = Server(("127.0.0.1", PORT), functools.partial(Handler, directory=WEB))
    try:
        import native
        NATIVE = native.Shelf(build_module())
        threading.Thread(target=watch_library, daemon=True).start()
    except Exception as e:
        print("books read as printed not available: %s" % e)
    threading.Thread(target=watch_sources, args=(srv,), daemon=True).start()
    print("serving %s on http://127.0.0.1:%d" % (WEB, PORT))
    srv.serve_forever()
