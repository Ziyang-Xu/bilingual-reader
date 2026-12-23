"""Books that live in the cloud (Google Drive for Desktop in "Stream files" mode, or iCloud Drive: macOS
File Provider), and a local inbox for new ones. What this file is for is one rule:

    A file that is only a stub (SF_DATALESS: its bytes are in the cloud, none on the disk) is never opened,
    read, fingerprinted or handed to pdfinfo / pdftoppm / zip by a walk of the library: any of that makes the
    provider download the whole file, and a walk of a library of twenty gigabytes fills the disk.

It is told with os.lstat, which reads the file system's own attributes and downloads nothing. Everything
that walks the library asks is_dataless(path) first and goes by what it already knows (the library cache,
and the library's own index, <root>/.library-index.json) or by the file's name; a book is fetched only when
the reader asks for it (serve.py: POST /api/prepare).

    is_dataless(path)              stub? (st_flags & SF_DATALESS; st_blocks == 0 is a fallback, see there)
    is_cloud_path(path)            does it lie under a cloud mount (~/Library/CloudStorage, iCloud Drive)?
    timeout(path, base)            a longer time to wait for a file that may have to be downloaded first
    status / download / evict      the system's own word on a file (tools/library/cloudctl.swift, built once)
    load_index / save_index        <root>/.library-index.json: relative path -> size, mtime, fp, pages, meta, mm, kind
    settings(cfg)                  the config's "library", "inbox" and "cloud" keys, with their defaults
    book_facts(path, build)        fingerprint, pages, title, page size of a book that is on the disk

Tests: set_predicate(fn) stands in for the file system's flag; BR_FAKE_DATALESS=<file> does the same for a
server in another process (one path a line; a line ending in / is a folder; download() and evict() change it)."""
import contextlib
import fcntl
import hashlib
import json
import os
import re
import stat as stat_mod
import subprocess
import sys
import tempfile
import threading
import time

SF_DATALESS = 0x40000000          # macOS: the file is a stub, its data is in the cloud (st_flags)
UF_COMPRESSED = 0x00000020        # APFS: transparently compressed (small ones show st_blocks == 0, too)
CLOUD_MARKERS = ("/Library/CloudStorage/", "/Library/Mobile Documents/")
INDEX_NAME = ".library-index.json"
INDEX_SCHEMA = 1
SLOW_TIMEOUT = 90                 # s: what a call on a book that may be in the cloud is given (20 s and 60 s before)
HERE = os.path.dirname(os.path.abspath(__file__))
CTL_SRC = os.path.join(HERE, "tools", "library", "cloudctl.swift")
CTL_BIN = os.path.join(HERE, "cache", "bin", "cloudctl")

DEFAULTS = {"lazy_prepare": True, "native_pdf_budget_mb": 400, "evict_after_days": 14, "max_materialized_mb": 1500,
            "local_books": 8,          # local_books: how many cloud books the rack keeps on this machine (serve.py, /api/local)
            "background_gc": True}     # background_gc: serve.py looks after the rack each minute (books beyond its size given back; false: only as asked)


class Stub(OSError):
    """A book that is only a stub in the cloud was about to be read."""


# ------------------------------------------------------------------ is it a stub?
_predicate = None                 # tests: callable(path) -> True / False / None (None: ask the file system)
_FAKE = {"ver": None, "paths": ()}
_FAKE_LOCK = threading.Lock()
_fake_uploaded = {}               # tests: path -> bool (what the stand-in says of an upload; True when not named)


def set_predicate(fn):
    """Stand in for the file system's word on stubs (tests); None gives it back."""
    global _predicate
    _predicate = fn


def _fake_paths():
    """The paths BR_FAKE_DATALESS lists (a file of them), re-read when it changes; None: not in use."""
    f = os.environ.get("BR_FAKE_DATALESS")
    if not f:
        return None
    try:
        st = os.stat(f)
        ver = (f, st.st_mtime_ns, st.st_size)
    except OSError:
        return ()
    with _FAKE_LOCK:
        if _FAKE["ver"] != ver:
            with open(f, encoding="utf-8") as fh:
                _FAKE["paths"] = tuple(x.rstrip("\n") for x in fh if x.strip())
            _FAKE["ver"] = ver
        return _FAKE["paths"]


def _fake_change(path, add):
    f = os.environ.get("BR_FAKE_DATALESS")
    if not f:
        return False
    path = os.path.abspath(path)
    with _FAKE_LOCK:
        try:
            with open(f, encoding="utf-8") as fh:
                lines = [x.rstrip("\n") for x in fh if x.strip()]
        except OSError:
            lines = []
        lines = [x for x in lines if x != path]
        if add:
            lines.append(path)
        tmp = f + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write("".join(x + "\n" for x in lines))
        os.replace(tmp, f)
        _FAKE["ver"] = None
    return True


def _fake_is(path, paths):
    path = os.path.abspath(path)
    return any(path == p or (p.endswith("/") and path.startswith(p)) for p in paths)


def is_dataless(path):
    """True: the file is a stub, its bytes are in the cloud; to open it is to download all of it. Asked with
    lstat (a link: stat of what it points to), which reads the file system's attributes and downloads
    nothing. st_flags & SF_DATALESS is the test; st_blocks == 0 with a size is a fallback only, where the flag
    cannot be had (no st_flags) or a stub under a cloud mount lacks it: a link, an empty file and one
    compressed on a local disk (small files are, and show no blocks either) are not stubs. A file that is not
    there is not one. Stat of a missing or unreadable path is False: callers look for the file themselves."""
    if _predicate is not None:
        r = _predicate(path)
        if r is not None:
            return bool(r)
    fake = _fake_paths()
    if fake is not None:
        return _fake_is(path, fake)
    try:
        st = os.lstat(path)
        if stat_mod.S_ISLNK(st.st_mode):
            st = os.stat(path)
    except OSError:
        return False
    flags = getattr(st, "st_flags", None)
    if flags is not None and flags & SF_DATALESS:
        return True
    if not stat_mod.S_ISREG(st.st_mode) or st.st_size <= 0 or st.st_blocks != 0:
        return False
    if flags is None:
        return True                                         # (no flags to go by: the blocks are all there is)
    return not flags & UF_COMPRESSED and is_cloud_path(path)


def is_cloud_path(path):
    """Does the path lie under a cloud mount (Google Drive, iCloud Drive; BR_CLOUD_ROOTS: more, for tests)?"""
    p = os.path.abspath(path)
    if any(m in p + "/" for m in CLOUD_MARKERS):
        return True
    extra = [os.path.abspath(os.path.expanduser(x)) for x in os.environ.get("BR_CLOUD_ROOTS", "").split(os.pathsep) if x]
    return any(p == r or p.startswith(r + os.sep) for r in extra)


_DOWN = {"at": float("-inf"), "is": False}      # (the clock may begin at 0 with the program)


def provider_down(path):
    """Is the program that would download the file not running (Google Drive for desktop quit: a stub of it cannot be read,
    whatever is asked)? Asked of the system at most every 2 s. Tests and other providers: False."""
    if _predicate is not None or _fake_paths() is not None or "/CloudStorage/GoogleDrive-" not in os.path.abspath(path):
        return False
    if time.monotonic() - _DOWN["at"] > 2:
        try:
            _DOWN["is"] = subprocess.run(["/usr/bin/pgrep", "-x", "Google Drive"], capture_output=True, timeout=5).returncode == 1
        except (OSError, subprocess.SubprocessError):
            _DOWN["is"] = False
        _DOWN["at"] = time.monotonic()
    return _DOWN["is"]


def start_provider():
    """Google Drive for desktop started, behind the other windows (the reader's button, never of itself)."""
    _DOWN["at"] = float("-inf")
    try:
        return subprocess.run(["/usr/bin/open", "-g", "-a", "Google Drive"], capture_output=True, timeout=20).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def is_cloudish(path):
    """May a call on this file have to wait for a download (under a cloud mount, or a stub anywhere)?"""
    return is_cloud_path(path) or is_dataless(path)


def timeout(path, base):
    """`base` seconds, or longer for a file the provider may have to download first (pdfinfo, pdftoppm, ...)."""
    return max(base, SLOW_TIMEOUT) if is_cloudish(path) else base


# ------------------------------------------------------------------ settings
class Settings:
    """config.json's "library", "inbox" and "cloud" (all optional: a config with only "library" is as before)."""

    def __init__(self, library, inbox, lazy_prepare, native_pdf_budget_mb, evict_after_days, max_materialized_mb, local_books,
                 background_gc=True):
        self.library, self.inbox, self.lazy_prepare = library, inbox, lazy_prepare
        self.native_pdf_budget_mb, self.evict_after_days, self.max_materialized_mb = \
            native_pdf_budget_mb, evict_after_days, max_materialized_mb
        self.local_books = max(1, int(local_books))
        self.background_gc = bool(background_gc)

    def as_dict(self):
        return dict(self.__dict__)


def _abs(p):
    return os.path.abspath(os.path.expanduser(p)) if p else None


def settings(cfg=None, env=None):
    """The library folder (cloud or not), the inbox folder (None: none) and the budgets; BR_LIBRARY and BR_INBOX win."""
    cfg = cfg if isinstance(cfg, dict) else {}
    env = os.environ if env is None else env
    c = cfg.get("cloud") if isinstance(cfg.get("cloud"), dict) else {}
    out = {}
    for k, d in DEFAULTS.items():
        v = c.get(k, d)
        out[k] = bool(v) if isinstance(d, bool) else (v if isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0 else d)
    lib = _abs(env.get("BR_LIBRARY") or cfg.get("library"))
    inbox = _abs(env.get("BR_INBOX") or cfg.get("inbox"))
    if inbox and lib and (inbox == lib or inbox.startswith(lib + os.sep) or lib.startswith(inbox + os.sep)):
        inbox = None                    # (one folder inside the other: scanned twice otherwise)
    return Settings(lib, inbox, **out)


def library_path(default="~/Desktop/books"):
    """The library folder as config.json (or BR_LIBRARY) says, for the tools; `default` if it says none."""
    cfgf = os.environ.get("BR_CONFIG") or os.path.expanduser("~/Library/Application Support/BilingualReader/config.json")
    try:
        with open(cfgf, encoding="utf-8") as f:
            cfg = json.load(f)
    except (OSError, ValueError):
        cfg = {}
    return settings(cfg).library or _abs(default)


# ------------------------------------------------------------------ the provider's own word: cloudctl
_ctl_lock = threading.Lock()


def cloudctl_bin():
    """cache/bin/cloudctl, built from tools/library/cloudctl.swift when it is not there or is older; None if it cannot be."""
    if sys.platform != "darwin" or not os.path.exists(CTL_SRC):
        return None
    with _ctl_lock:
        if not os.path.exists(CTL_BIN) or os.path.getmtime(CTL_BIN) < os.path.getmtime(CTL_SRC):
            os.makedirs(os.path.dirname(CTL_BIN), exist_ok=True)
            tmp = CTL_BIN + ".%d.tmp" % os.getpid()
            r = subprocess.run(["swiftc", "-O", CTL_SRC, "-o", tmp], capture_output=True, text=True)
            if r.returncode:
                sys.stderr.write("cannot compile %s: %s\n" % (CTL_SRC, r.stderr.strip()[-300:]))
                return None
            os.replace(tmp, CTL_BIN)
    return CTL_BIN


def _ctl(*args, timeout_s=60):
    exe = cloudctl_bin()
    if not exe:
        return None
    try:
        return subprocess.run([exe, *args], capture_output=True, text=True, timeout=timeout_s)
    except (OSError, subprocess.SubprocessError):
        return None


def status(path):
    """What the system says of the file (a dict: dataless, uploaded, download, size, blocks, ...; see cloudctl.swift),
    asked without reading it; None if it cannot be asked."""
    fake = _fake_paths() if _predicate is None else None
    if fake is not None or _predicate is not None:
        try:
            st = os.lstat(path)
        except OSError:
            return {"path": path, "exists": False, "dataless": False, "uploaded": None}
        dl = is_dataless(path)
        return {"path": path, "exists": True, "regular": True, "size": st.st_size, "blocks": st.st_blocks, "dataless": dl,
                "ubiquitous": True, "download": "notDownloaded" if dl else "current",
                "uploaded": _fake_uploaded.get(os.path.abspath(path), True), "uploading": False, "downloading": False, "errors": []}
    r = _ctl("status", path)
    if not r or not r.stdout.strip():
        return None
    try:
        return json.loads(r.stdout)
    except ValueError:
        return None


def is_uploaded(path):
    """True: the provider says the cloud has this file whole; False: not yet (or it does not know the file); None: cannot be told."""
    s = status(path)
    if not s or not s.get("exists"):
        return None if s is None else False
    return s.get("uploaded")


def wait_uploaded(path, timeout_s=600, poll=2.0, sleep=time.sleep):
    """Wait until the provider says the file is uploaded; True then, False on timeout."""
    end = time.time() + timeout_s
    while True:
        if is_uploaded(path) is True:
            return True
        if time.time() >= end:
            return False
        sleep(poll)


def download(path):
    """Ask the provider to download the file now (it returns at once: look at is_dataless() to see it arrive)."""
    if _predicate is not None or _fake_paths() is not None:
        return _fake_change(path, False) or _predicate is not None
    r = _ctl("download", path)
    return bool(r and r.returncode == 0)


def evict(path):
    """Give the local copy back: the file stays in the cloud as a stub. Only a file the provider says is
    uploaded; True if it is a stub afterwards. (cloudctl itself refuses an unuploaded one, too.)"""
    if is_uploaded(path) is not True:
        return False
    if _predicate is not None or _fake_paths() is not None:
        return _fake_change(path, True) or _predicate is not None
    r = _ctl("evict", path)
    return bool(r and r.returncode == 0)


# ------------------------------------------------------------------ the library's index
_INDEX_CACHE = {}
_INDEX_LOCK = threading.Lock()


def index_path(root):
    return os.path.join(root, INDEX_NAME)


def load_index(root):
    """{relative path: {size, mtime, fp, pages, meta, mm, kind}} of <root>/.library-index.json ({} if none or unreadable).
    Kept in memory while the file is as it was (mtime, size)."""
    p = index_path(root)
    try:
        st = os.stat(p)
        ver = (st.st_mtime_ns, st.st_size, st.st_ino)
    except OSError:
        with _INDEX_LOCK:
            _INDEX_CACHE.pop(p, None)
        return {}
    with _INDEX_LOCK:
        hit = _INDEX_CACHE.get(p)
        if hit and hit[0] == ver:
            return hit[1]
    entries = _read_index(p)
    with _INDEX_LOCK:
        _INDEX_CACHE[p] = (ver, entries)
    return entries


def lock_dir():
    """Where the sidecar lock files of the indexes are kept: on this machine, not in the cloud folder (a lock file there would be
    uploaded and downloaded by the provider). BR_LOCK_DIR for tests; else <repo>/cache/locks."""
    return os.environ.get("BR_LOCK_DIR") or os.path.join(HERE, "cache", "locks")


@contextlib.contextmanager
def index_lock(root, timeout_s=60.0):
    """One writer of <root>/.library-index.json at a time, across threads and processes (serve.py, tools/library/promote.py and
    migrate_to_gdrive.py may all write it together): fcntl.flock on a sidecar file named for the index (it goes with the process if it
    dies). Waits up to timeout_s, then raises TimeoutError (the writer's change is not made: it is asked for again)."""
    d = lock_dir()
    name = hashlib.sha1(os.path.abspath(index_path(root)).encode("utf-8")).hexdigest()[:16] + ".lock"
    try:
        os.makedirs(d, exist_ok=True)
        fd = os.open(os.path.join(d, name), os.O_RDWR | os.O_CREAT, 0o600)
    except OSError:
        fd = os.open(index_path(root) + ".lock", os.O_RDWR | os.O_CREAT, 0o600)           # (no place of our own: beside the index)
    try:
        end = time.monotonic() + timeout_s
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                if time.monotonic() > end:
                    raise TimeoutError("the index of %s is being written by another process" % root)
                time.sleep(0.05)
        try:
            yield
        finally:
            fcntl.flock(fd, fcntl.LOCK_UN)
    finally:
        os.close(fd)


def _read_index(p):
    try:
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        entries = d.get("entries") if isinstance(d, dict) else None
        return entries if isinstance(entries, dict) else {}
    except (OSError, ValueError):
        return {}


def _write_index(root, entries, updated_at=None):
    """The index written in one step: a temporary file beside it, renamed over it (never half a file, whoever reads). Under index_lock."""
    p = index_path(root)
    doc = {"schema": INDEX_SCHEMA, "updated_at": updated_at or time.strftime("%Y-%m-%dT%H:%M:%S"), "entries": entries}
    fd, tmp = tempfile.mkstemp(prefix=".library-index-", suffix=".tmp", dir=root)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=0, separators=(",", ":"))
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp, 0o644)
        os.replace(tmp, p)
    except BaseException:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise
    with _INDEX_LOCK:
        _INDEX_CACHE.pop(p, None)


def save_index(root, entries, updated_at=None):
    """The whole index written in one step (under index_lock, and a temporary file renamed over it: never half a file)."""
    with index_lock(root):
        _write_index(root, entries, updated_at)


def merge_index(root, updates, drop=()):
    """The index with `updates` (rel -> entry) put in and `drop` (rels) taken out, as it is on disk now (read again under the
    lock: a change another process made meanwhile is kept, not written over); True if it changed."""
    with index_lock(root):
        cur = _read_index(index_path(root))
        new = dict(cur)
        for rel in drop:
            new.pop(rel, None)
        new.update(updates)
        if new == cur:
            return False
        _write_index(root, new)
        return True


def index_entry(path, facts):
    """An index entry for the file `path`, from its facts (fp, pages, meta, mm); size and mtime are the file's own."""
    st = os.stat(path)
    return {"size": st.st_size, "mtime": st.st_mtime, "fp": facts.get("fp"), "pages": facts.get("pages"),
            "meta": facts.get("meta"), "mm": facts.get("mm"), "kind": "epub" if path.lower().endswith(".epub") else "pdf"}


# ------------------------------------------------------------------ what a book on the disk says of itself
def page_mm(path, open_book=None, timeout_s=20):
    """A book's page size in mm [width, height], as the reader takes it (app.js, pageMm): a PDF's
    first page (points); a fixed-layout EPUB's first page (CSS px at 96 an inch, or 192 for pages laid
    out at twice that). [0, 0] where it cannot be told (a reflowable EPUB). Opens the file: not for a stub."""
    try:
        if path.lower().endswith(".pdf"):
            info = subprocess.run(["pdfinfo", path], capture_output=True, text=True, errors="replace",
                                  timeout=timeout(path, timeout_s)).stdout
            m = re.search(r"Page size:\s*([\d.]+) x ([\d.]+) pts", info)
            if not m:
                return [0, 0]
            w, h = float(m.group(1)), float(m.group(2))
            r = re.search(r"Page rot:\s*(\d+)", info)
            if r and int(r.group(1)) % 180 == 90:
                w, h = h, w
            return [round(w / 72 * 25.4, 1), round(h / 72 * 25.4, 1)]
        bk = open_book(path, "x", 130)
        for name in bk.spine[:6]:
            vp = re.search(r'content="width=([\d.]+),\s*height=([\d.]+)"', bk.z.read(name).decode("utf-8", "replace"))
            if vp:
                w, h = float(vp.group(1)), float(vp.group(2))
                inch = w / 96 / (2 if w / 96 > 12 else 1)
                return [round(inch * 25.4, 1), round(inch * h / w * 25.4, 1)]
    except Exception:
        pass
    return [0, 0]


def book_facts(path, bm):
    """{fp, pages, meta, mm, kind} of a book that is on the disk (bm: build.py's module), as the library cache has them.
    Raises OSError for a stub: the one thing a walk of the library must never do is to open it."""
    if is_dataless(path):
        raise Stub("%s is in the cloud only (a stub): not opened" % path)
    fp = bm.fingerprint(path)
    bk = bm.open_book(path, "x", 130)
    meta = bm.nice_title(path, bk.meta_title, bk.kind).rsplit(" (", 1)[0]
    return {"fp": fp, "pages": bk.npages, "meta": meta, "mm": page_mm(path, bm.open_book), "kind": bk.kind}


def known_facts(path, root=None, lib_cache=None):
    """What is known of a book without opening it: {fp, pages, meta, mm} from the library cache (path -> [mtime, size,
    fp, pages, title, version, mm]) if its size and mtime still fit, else from the index of its root; {} if neither."""
    try:
        st = os.stat(path)
    except OSError:
        return {}
    c = (lib_cache or {}).get(path)
    if c and len(c) >= 6 and c[0] == st.st_mtime and c[1] == st.st_size and c[2]:
        return {"fp": c[2], "pages": c[3], "meta": c[4], "mm": c[6] if len(c) > 6 else None}
    if root:
        ix = load_index(root).get(os.path.relpath(path, root))
        if ix and ix.get("size") == st.st_size and ix.get("fp"):
            return {k: ix.get(k) for k in ("fp", "pages", "meta", "mm")}
    return {}
