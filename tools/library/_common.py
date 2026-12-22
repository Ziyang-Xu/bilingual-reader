"""What the tools of tools/library share: the repository's modules, the config, the walk of a library (names only,
nothing opened), atomic JSON, free disk space, and the move of the reader's own records when a book changes place.

Every tool here is a dry run unless it is given --apply."""
import glob
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
import cloud  # noqa: E402

CACHE = os.path.join(ROOT, "cache")
DATA = os.path.join(ROOT, "web", "data")
NOTES = os.path.join(ROOT, "notes")
LIB_CACHE = os.path.join(CACHE, "library-cache.json")
JOURNAL = os.path.join(CACHE, "migration-journal.json")
CONFIG = os.environ.get("BR_CONFIG") or os.path.expanduser("~/Library/Application Support/BilingualReader/config.json")
BOOK_EXT = (".pdf", ".epub")
MB = 1 << 20
GB = 1 << 30


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {} if default is None else default


def write_json(path, obj, indent=1):
    """Written whole to a file beside it and renamed over it: never half a file."""
    folder = os.path.dirname(os.path.abspath(path))
    os.makedirs(folder, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".tool-", suffix=".tmp", dir=folder)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, indent=indent)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise


def build_module():
    import importlib.util
    spec = importlib.util.spec_from_file_location("build_tool", os.path.join(ROOT, "build.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def settings():
    return cloud.settings(read_json(CONFIG, {}))


def default_gdrive_books():
    """~/Library/CloudStorage/GoogleDrive-*/My Drive/books (the first one found), or None."""
    hits = sorted(glob.glob(os.path.expanduser("~/Library/CloudStorage/GoogleDrive-*/My Drive/books")))
    return hits[0] if hits else None


def free_bytes(path):
    p = path
    while p and not os.path.exists(p):
        p = os.path.dirname(p)
    return shutil.disk_usage(p or "/").free


def human(n):
    n = float(n)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if n < 1024 or unit == "TB":
            return ("%d %s" % (n, unit)) if unit == "B" else ("%.1f %s" % (n, unit))
        n /= 1024


def is_project(d):
    return any(os.path.exists(os.path.join(d, x)) for x in (".git", ".venv", ".venv-mlx", "pyvenv.cfg", "node_modules"))


SKIP_NAMES = {".DS_Store", "Icon\r", ".localized"}


def walk_files(root, books_only=False):
    """[(relative path, absolute path, size, mtime)] of every regular file the library holds, sorted: what is copied when a
    library moves. Names and lstat only; nothing is opened. Not looked into: folders starting with a dot and code projects
    (.git, a virtual environment, node_modules): they are not books. Not listed: .DS_Store and half-made files."""
    out = []
    for d, sub, names in os.walk(root):
        sub[:] = sorted(x for x in sub if not x.startswith(".") and not is_project(os.path.join(d, x)))
        for n in sorted(names):
            if n in SKIP_NAMES or n.endswith((".tmp", ".partial", ".crdownload")):
                continue
            if books_only and not n.lower().endswith(BOOK_EXT):
                continue
            p = os.path.join(d, n)
            try:
                st = os.lstat(p)
            except OSError:
                continue
            import stat as _s
            if not _s.S_ISREG(st.st_mode):
                continue
            out.append((os.path.relpath(p, root), p, st.st_size, st.st_mtime))
    out.sort(key=lambda t: t[0])
    return out


def now():
    return time.time()


def load_journal(path=None):
    return read_json(path or JOURNAL, {"schema": 1, "files": {}})


def save_journal(j, path=None):
    j["updated"] = time.strftime("%Y-%m-%dT%H:%M:%S")
    write_json(path or JOURNAL, j, indent=0)


# ------------------------------------------------------------------ the reader's own records follow a book that moves
def replace_prefix(value, old, new):
    if isinstance(value, str):
        home = os.path.expanduser("~")                 # (a path written by hand with ~ is the same folder)
        for o in (old, "~" + old[len(home):] if old.startswith(home + os.sep) else old):
            if value == o or value.startswith(o + os.sep):
                return new + value[len(o):]
    return value


def rewrite_paths(obj, old, new):
    """(a copy of the JSON with every string that is the folder `old` or lies under it put under `new`, how many); dict keys too."""
    n = [0]

    def go(v):
        if isinstance(v, dict):
            out = {}
            for k, x in v.items():
                k2 = replace_prefix(k, old, new)
                n[0] += k2 != k
                out[k2] = go(x)
            return out
        if isinstance(v, list):
            return [go(x) for x in v]
        v2 = replace_prefix(v, old, new)
        n[0] += v2 != v
        return v2
    return go(obj), n[0]


def move_book_records(old_abs, new_abs, fp, old_rel=None, new_rel=None, apply=True):
    """The reader's records of one book that has moved from old_abs to new_abs (the same content, fingerprint fp): the library
    cache's line, web/data/native.json's and books.json's source/origin, notes/shelves.json's category override (library paths
    old_rel -> new_rel). Returns what it did (or would do) as a list of strings. These files are the server's too: each is read
    and written back at once, whole, in one step; the server follows a moved file by its fingerprint on its own, so a record
    it writes meanwhile is made right again by the next look at the library."""
    done = []
    lc = read_json(LIB_CACHE, {})
    if old_abs in lc:
        done.append("library cache: %s -> %s" % (old_abs, new_abs))
        if apply:
            lc[new_abs] = lc.pop(old_abs)
            write_json(LIB_CACHE, lc, indent=None)
    for path in (os.path.join(DATA, "native.json"), os.path.join(DATA, "books.json")):
        d = read_json(path, None)
        if d is None or d == {}:
            continue
        entries = d.values() if isinstance(d, dict) else d
        hit = 0
        for e in entries:
            if not isinstance(e, dict):
                continue
            if e.get("fingerprint") == fp or e.get("source") == old_abs or e.get("origin") == old_abs:
                for k in ("origin", "source"):
                    if e.get(k) == old_abs:
                        e[k] = new_abs
                        hit += 1
        if hit:
            done.append("%s: %d path(s)" % (os.path.relpath(path, ROOT), hit))
            if apply:
                write_json(path, d)
    if old_rel and new_rel and old_rel != new_rel:
        sh = read_json(os.path.join(NOTES, "shelves.json"), None)
        if sh and old_rel in (sh.get("overrides") or {}):
            done.append("notes/shelves.json: category override of %s -> %s" % (old_rel, new_rel))
            if apply:
                sh["overrides"][new_rel] = sh["overrides"].pop(old_rel)
                write_json(os.path.join(NOTES, "shelves.json"), sh)
    return done


def trash(path):
    """Move to the Trash (macOS: Finder's own, through osascript; a plain move to ~/.Trash if that fails)."""
    try:
        r = subprocess.run(["osascript", "-e", 'tell application "Finder" to delete POSIX file "%s"' % path.replace('"', '\\"')],
                           capture_output=True, text=True, timeout=60)
        if r.returncode == 0:
            return True
    except (OSError, subprocess.SubprocessError):
        pass
    t = os.path.expanduser("~/.Trash")
    try:
        os.makedirs(t, exist_ok=True)
        dest = os.path.join(t, os.path.basename(path))
        if os.path.exists(dest):
            dest += ".%d" % int(time.time())
        shutil.move(path, dest)
        return True
    except OSError:
        return False
