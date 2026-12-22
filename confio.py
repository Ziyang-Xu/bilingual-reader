"""The menu-bar app's config.json (~/Library/Application Support/BilingualReader/), which two
processes write: the app itself (app/reader_app.py: the library folder, the menu's switch) and the
server (serve.py: the switch of the reader's library drawer). Neither may write what it read some
time ago over what the other wrote since, nor leave half a file for the other to read:

    update(path, {"translate": True})   the keys given set, all others as they are on disk now
    read(path)                          the file's object ({} if it is not there or not readable)

The change is made under an exclusive lock on a file beside it (flock: it holds across processes
and threads alike), written whole to a temporary file in the same folder and renamed over the
original (os.replace is atomic: a reader sees the old file or the new, never a cut one). A file that
exists but cannot be read is kept as <path>.corrupt before it is replaced, and what was in the last good one (<path>.bak, the file as it was before each
change) is what is changed."""
import fcntl
import json
import os
import shutil
import tempfile


def load(path):
    """(object, ok): the file's JSON object; ok False if it is there but not an object (or cut off)."""
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
    except FileNotFoundError:
        return {}, True
    except (OSError, ValueError):
        return {}, False
    return (d, True) if isinstance(d, dict) else ({}, False)


def read(path):
    return load(path)[0]


def update(path, changes, defaults=None):
    """The file with `changes` merged into what is in it now; returns the merged object. `defaults`:
    keys put in only if the file has none of its own (what the caller knew, should the file be gone)."""
    path = os.path.abspath(path)
    folder = os.path.dirname(path)
    os.makedirs(folder, exist_ok=True)
    with open(path + ".lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)                # (let go when the file is closed)
        cur, ok = load(path)
        if not ok:
            try:
                shutil.copyfile(path, path + ".corrupt")
            except OSError:
                pass                                      # (not a file one can read: nothing to keep)
            cur = load(path + ".bak")[0]                  # (cut off by a writer that does not do this: the last good one is the base)
        merged = dict(defaults or {}, **cur)
        merged.update(changes)
        if ok and merged == cur and os.path.exists(path):
            return merged
        fd, tmp = tempfile.mkstemp(prefix=".config-", suffix=".tmp", dir=folder)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(merged, f, ensure_ascii=False, indent=1)
                f.flush()
                os.fsync(f.fileno())
            os.chmod(tmp, 0o644)
            os.replace(tmp, path)
        except BaseException:
            try:
                os.remove(tmp)
            except OSError:
                pass
            raise
        # (the last good one, the one just written: what a cut-off file is restored from. Written the same
        # way, so that it is never itself cut off)
        fd, tmp = tempfile.mkstemp(prefix=".config-", suffix=".bak.tmp", dir=folder)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(merged, f, ensure_ascii=False, indent=1)
            os.replace(tmp, path + ".bak")
        except OSError:
            try:
                os.remove(tmp)
            except OSError:
                pass
        return merged
