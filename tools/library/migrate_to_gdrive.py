#!/usr/bin/env python3
"""Move the local library (~/Desktop/books) into Google Drive's My Drive/books, which Drive for Desktop streams (a book is on
this disk only while it is being read). One step per run; every step is a dry run unless given --apply; nothing is ever
deleted but by --remove-source, which refuses until a --verify of the same journal passed. The record of what was done is the
journal, cache/migration-journal.json: a run stopped (disk full, no network, Ctrl-C) is run again and goes on where it was.

  --status          what the journal says
  --build-index     the library's index (.library-index.json) and a list of every file with its size, made from the library cache
                    and the files (their fingerprint, pages, title, page size); written to cache/migration-index.json and
                    cache/migration-checksums.json, and, with --publish-index, into the destination's .library-index.json
  --copy-batches    copy into the destination in batches (--batch-mb, default 1500, never more than a quarter of the free disk);
                    each file waited for until the provider says it is uploaded, then given back (a stub); stops when the free
                    disk is under --min-free-gb (default 4). Resumable; the source is never touched.
                    (If the folder was moved by hand in drive.google.com instead, from "Computers" into "My Drive", skip this.)
  --verify          the destination against the checksums by size, with lstat only (nothing is downloaded); with --apply the
                    result is written in the journal
  --apply-paths     config.json (library, inbox, cloud) and every record that holds the old path: web/data/native.json and
                    books.json, cache/library-cache.json, bitext/*/config.json, novels/*/config.json, the destination's
                    nobel/.nobel_manifest.json; each changed file saved first in cache/migration-backups/
  --undo-paths      the files --apply-paths changed put back from those
  --remove-source   delete the source files that the journal says are copied, uploaded and verified (--trash: to the Trash);
                    refuses unless the last --verify --apply of this journal passed

Common: --source DIR (default: config.json's library), --dest DIR (default: My Drive/books), --apply, --journal FILE."""
import argparse
import hashlib
import os
import shutil
import socket
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _common as C  # noqa: E402

cloud = C.cloud
INDEX_STAGE = os.path.join(C.CACHE, "migration-index.json")
CHECKSUMS = os.path.join(C.CACHE, "migration-checksums.json")
BACKUPS = os.path.join(C.CACHE, "migration-backups")
MAX_STAGE = 2 * C.GB          # nothing here ever needs more local space than this at once


# ------------------------------------------------------------------ the journal
def journal_for(source, dest, path=None):
    j = C.load_journal(path)
    j.setdefault("files", {})
    if j.get("source") not in (None, source) or j.get("dest") not in (None, dest):
        raise SystemExit("the journal %s is of another move (%s -> %s); give --journal, or move it away" % (path or C.JOURNAL, j.get("source"), j.get("dest")))
    j["source"], j["dest"] = source, dest
    return j


def digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def done(j, rel, size):
    e = j["files"].get(rel)
    return bool(e and e.get("state") == "done" and e.get("size") == size)


# ------------------------------------------------------------------ --build-index
def build_index(source, apply, publish_to=None, compute=True, bm=None):
    """({rel: index entry}, {rel: size}, how many books lack facts)."""
    lc = C.read_json(C.LIB_CACHE, {})
    files = C.walk_files(source)
    entries, sizes, missing = {}, {}, 0
    bm = bm or (C.build_module() if compute else None)
    for rel, f, size, mtime in files:
        sizes[rel] = size
        if not rel.lower().endswith(C.BOOK_EXT):
            continue
        facts = cloud.known_facts(f, None, lc)
        if not facts.get("fp") or facts.get("pages") is None:
            facts = {}
            if compute and not cloud.is_dataless(f):
                try:
                    facts = cloud.book_facts(f, bm)
                except Exception:
                    facts = {}
        if not facts.get("fp"):
            missing += 1
            continue
        entries[rel] = {"size": size, "mtime": mtime, "fp": facts["fp"], "pages": facts.get("pages"), "meta": facts.get("meta"),
                        "mm": facts.get("mm"), "kind": "epub" if rel.lower().endswith(".epub") else "pdf"}
    if apply:
        C.write_json(INDEX_STAGE, {"schema": cloud.INDEX_SCHEMA, "updated_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "entries": entries}, indent=0)
        C.write_json(CHECKSUMS, {"source": source, "made": time.strftime("%Y-%m-%dT%H:%M:%S"), "files": sizes}, indent=0)
        if publish_to:
            cloud.save_index(publish_to, entries)
    return entries, sizes, missing


# ------------------------------------------------------------------ --copy-batches
def plan_batches(files, j, batch_bytes, free, min_free):
    """(batches: [[(rel, abs, size)]], too_big: [rel], todo count): what is not yet done, in the order of the walk, cut into
    batches of at most batch_bytes (and of at most a quarter of what is free now, and not eating the last min_free bytes)."""
    cap = max(0, min(batch_bytes, free // 4, MAX_STAGE))
    todo = [(rel, f, size) for rel, f, size, _ in files if not done(j, rel, size)]
    batches, cur, used, too_big = [], [], 0, []
    for rel, f, size in todo:
        if size > cap:
            too_big.append(rel)
            continue
        if used + size > cap and cur:
            batches.append(cur)
            cur, used = [], 0
        cur.append((rel, f, size))
        used += size
    if cur:
        batches.append(cur)
    return batches, too_big, len(todo)


def copy_batches(source, dest, a, j, deps):
    files = C.walk_files(source)
    files.sort(key=lambda x: (x[0].lower().endswith((".jpg", ".jpeg", ".png")), x[0]))   # (books first, thousands of loose scans last)
    free = deps["free"](dest)
    batches, too_big, ntodo = plan_batches(files, j, a.batch_mb * C.MB, free, a.min_free_gb * C.GB)
    print("source %s: %d files, %s; %d left to do; free disk %s" % (source, len(files), C.human(sum(x[2] for x in files)), ntodo, C.human(free)))
    print("%d batch(es) of at most %s (a quarter of the free disk: %s)" % (len(batches), C.human(a.batch_mb * C.MB), C.human(free // 4)))
    for i, b in enumerate(batches[:6]):
        print("  batch %d: %d files, %s" % (i + 1, len(b), C.human(sum(x[2] for x in b))))
    if len(batches) > 6:
        print("  ... %d more" % (len(batches) - 6))
    for rel in too_big:
        print("  TOO BIG for one batch (move it by hand, or raise --batch-mb): %s" % rel)
    if not a.apply:
        print("DRY RUN: nothing was copied (--apply to do it)")
        return 0
    if not deps["ctl_ok"]():
        print("cloudctl cannot be built (swiftc): without it no upload can be confirmed; nothing is done")
        return 2
    os.makedirs(dest, exist_ok=True)
    n_done = 0
    stop = None
    try:
        for bi, batch in enumerate(batches[:a.max_batches or None]):
            copied = []
            for rel, f, size in batch:
                d = os.path.join(dest, rel)
                if os.path.exists(d) and os.path.getsize(d) == size:           # (there already: a move by hand, or an earlier run)
                    e = j["files"].get(rel) or {}
                    sha = e.get("sha256") if e.get("size") == size else None
                    if not sha:                                                 # (not of our making, or not known whole: read and compared, a stub fetched for it)
                        sha = digest(f)
                        if digest(d) != sha:
                            stop = "a different file of the same size is already there: %s" % rel
                            break
                    j["files"][rel] = {"size": size, "sha256": sha, "state": "uploaded" if deps["is_uploaded"](d) else "copied", "t": time.time()}
                    copied.append((rel, f, size))
                    continue
                if deps["free"](dest) - size < a.min_free_gb * C.GB:
                    stop = "the free disk is under %s GB: stopped before %s" % (a.min_free_gb, rel)
                    break
                os.makedirs(os.path.dirname(d), exist_ok=True)
                shutil.copy2(f, d)
                sha = digest(f)
                if os.path.getsize(d) != size or digest(d) != sha:
                    os.remove(d)
                    raise OSError("the copy of %s is not the same" % rel)
                j["files"][rel] = {"size": size, "sha256": sha, "state": "copied", "t": time.time()}
                copied.append((rel, f, size))
            C.save_journal(j, a.journal)
            for rel, f, size in copied:                                         # (all of the batch copied: now each one uploaded, given back)
                d = os.path.join(dest, rel)
                if cloud.is_dataless(d) and j["files"][rel]["state"] != "copied":
                    j["files"][rel].update(state="done", t=time.time())
                    n_done += 1
                    continue
                if not deps["wait_uploaded"](d, a.upload_timeout):
                    stop = "not uploaded after %ds: %s (run again later)" % (a.upload_timeout, rel)
                    break
                j["files"][rel].update(state="uploaded", t=time.time())
                if not deps["evict"](d):
                    stop = "could not give back %s" % rel
                    break
                j["files"][rel].update(state="done", t=time.time())
                n_done += 1
            C.save_journal(j, a.journal)
            print("batch %d/%d: %d files done so far" % (bi + 1, len(batches), n_done))
            if stop:
                break
    finally:
        C.save_journal(j, a.journal)
    if stop:
        print("STOPPED: " + stop)
        return 3
    print("copied, uploaded and given back: %d files. Next: --verify --apply" % n_done)
    return 0


# ------------------------------------------------------------------ --verify
def verify(source, dest, a, j):
    sums = C.read_json(CHECKSUMS, None)
    if sums and sums.get("source") == source:
        want = sums["files"]
        origin = "cache/migration-checksums.json"
    else:
        want = {rel: size for rel, f, size, _ in C.walk_files(source)}
        origin = "the source as it is now (no checksums built)"
    missing, wrong, stubs, local_bytes = [], [], 0, 0
    for rel, size in want.items():
        d = os.path.join(dest, rel)
        try:
            st = os.lstat(d)
        except OSError:
            missing.append(rel)
            continue
        if st.st_size != size:
            wrong.append("%s (%d, wanted %d)" % (rel, st.st_size, size))
            continue
        if cloud.is_dataless(d):
            stubs += 1
        else:
            local_bytes += st.st_blocks * 512
    ok = not missing and not wrong and bool(want)
    print("verify against %s: %d files wanted; %d missing, %d of the wrong size; %d are stubs, %d on the disk now (%s)"
          % (origin, len(want), len(missing), len(wrong), stubs, len(want) - len(missing) - len(wrong) - stubs, C.human(local_bytes)))
    for x in (missing[:10] + wrong[:10]):
        print("  " + x)
    print("RESULT: %s" % ("every file is there with the right size" if ok else "NOT complete"))
    if a.apply:
        j["verify"] = {"ok": ok, "t": time.time(), "files": len(want), "bytes": sum(want.values()), "source": source, "dest": dest,
                       "missing": missing[:50], "wrong": wrong[:50]}
        C.save_journal(j, a.journal)
        print("written in the journal")
    return 0 if ok else 4


# ------------------------------------------------------------------ --apply-paths / --undo-paths
def path_targets(dest):
    t = [os.path.join(C.DATA, n) for n in ("native.json", "books.json", "nobel-catalog.json")] + [C.LIB_CACHE]
    for pat in ("bitext/*/config.json", "novels/*/config.json", "novels/*/book.json"):
        import glob
        t += sorted(glob.glob(os.path.join(C.ROOT, pat)))
    t.append(os.path.join(dest, "nobel", ".nobel_manifest.json"))
    return [p for p in t if os.path.isfile(p)]


def apply_paths(source, dest, a, j, deps):
    inbox = os.path.abspath(os.path.expanduser(a.inbox))
    print("config.json %s: library -> %s, inbox -> %s, cloud: defaults" % (C.CONFIG, dest, inbox))
    todo = []
    for p in path_targets(dest):
        d = C.read_json(p, None)
        if d is None:
            continue
        new, n = C.rewrite_paths(d, source, dest)
        if n:
            print("  %s: %d path(s) %s -> %s" % (os.path.relpath(p, C.ROOT) if p.startswith(C.ROOT) else p, n, source, dest))
            todo.append((p, new))
    if not a.apply:
        print("DRY RUN: nothing was changed (--apply to do it; stop the reader first, it writes some of these files)")
        return 0
    if deps["server_up"]() and not a.even_if_running:
        print("the reader's server answers on :8765: stop the reader (the menu-bar app) first, or give --even-if-running")
        return 5
    ts = time.strftime("%Y%m%d-%H%M%S")
    os.makedirs(BACKUPS, exist_ok=True)
    made = []
    for p, new in todo + [(C.CONFIG, None)]:
        if not os.path.exists(p):
            continue
        bk = os.path.join(BACKUPS, "%s.%s" % (p.replace(os.sep, "_").lstrip("_"), ts))
        shutil.copy2(p, bk)
        made.append({"file": p, "backup": bk})
    for p, new in todo:
        C.write_json(p, new, indent=0 if p == C.LIB_CACHE else 1)
    os.makedirs(inbox, exist_ok=True)
    import confio
    cfg = confio.update(C.CONFIG, {"library": dest, "inbox": inbox, "cloud": dict(cloud.DEFAULTS)})
    j["paths"] = {"t": time.time(), "files": made, "config": cfg}
    C.save_journal(j, a.journal)
    print("done: %d file(s) rewritten, config.json set; saved in %s. Undo: --undo-paths --apply" % (len(todo), BACKUPS))
    return 0


def undo_paths(a, j):
    made = (j.get("paths") or {}).get("files") or []
    if not made:
        print("the journal has no --apply-paths to undo")
        return 0
    for m in made:
        print("%s %s <- %s" % ("restore" if a.apply else "would restore", m["file"], m["backup"]))
        if a.apply:
            shutil.copy2(m["backup"], m["file"])
    if a.apply:
        j.pop("paths", None)
        C.save_journal(j, a.journal)
    else:
        print("DRY RUN: nothing was changed (--apply to do it)")
    return 0


# ------------------------------------------------------------------ --remove-source
def wanted(rel, a):
    """Whether --remove-source may take this file: with --books-only just books and the scanned pages under --scans."""
    import unicodedata
    r = unicodedata.normalize("NFC", rel)
    under = lambda ds: any(r.startswith(unicodedata.normalize("NFC", x).rstrip("/") + "/") for x in ds or [])
    if under(a.keep):
        return False
    if not a.books_only:
        return True
    return r.lower().endswith(C.BOOK_EXT + (".djvu", ".cbz", ".mobi")) or (under(a.scans) and r.lower().endswith((".jpg", ".jpeg", ".png")))


def remove_source(source, dest, a, j, deps):
    v = j.get("verify") or {}
    if not (v.get("ok") and v.get("source") == source and v.get("dest") == dest):
        print("REFUSED: no passing --verify --apply in this journal for %s -> %s" % (source, dest))
        return 6
    files = C.walk_files(source)
    if v.get("files") != len(files):
        print("REFUSED: the source has %d files now, the verify counted %d: run --verify --apply again" % (len(files), v.get("files")))
        return 6
    victims, spared = [], [0, 0]
    for rel, f, size, mtime in files:
        if not wanted(rel, a):                                                   # (not a book, or in a folder to be kept)
            spared[0] += 1
            spared[1] += size
            continue
        d = os.path.join(dest, rel)
        e = j["files"].get(rel)
        try:
            there = os.lstat(d).st_size == size                                  # (the copy is still there, the same size)
        except OSError:
            there = False
        # (deleted only what was compared byte for byte when it was copied, has gone up, and has not changed here since)
        if there and e and e.get("state") == "done" and e.get("size") == size and e.get("sha256") and deps["is_uploaded"](d) and digest(f) == e["sha256"]:
            victims.append((rel, f, size))
        else:
            print("kept (not copied, compared and uploaded, or changed since): %s" % rel)
    if spared[0]:
        print("left alone by --books-only / --keep: %d file(s), %s" % (spared[0], C.human(spared[1])))
    print("%s %d of %d files, %s" % ("removing" if a.apply else "would remove", len(victims), len(files), C.human(sum(x[2] for x in victims))))
    if not a.apply:
        print("DRY RUN: nothing was removed (--apply to do it%s)" % ("; they go to the Trash" if a.trash else ""))
        return 0
    n = 0
    for rel, f, size in victims:
        ok = C.trash(f) if a.trash else (os.remove(f) or True)
        n += bool(ok)
    for d, sub, names in sorted(os.walk(source, topdown=False)):             # (folders left empty)
        try:
            if not os.listdir(d) and d != source:
                os.rmdir(d)
        except OSError:
            pass
    print("removed %d file(s). The source folder %s is kept (it may hold files the journal does not know)" % (n, source))
    return 0


def server_up():
    try:
        with socket.create_connection(("127.0.0.1", 8765), timeout=0.5):
            return True
    except OSError:
        return False


def main(argv=None, deps=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    g = ap.add_mutually_exclusive_group(required=True)
    for flag in ("status", "build-index", "copy-batches", "verify", "apply-paths", "undo-paths", "remove-source"):
        g.add_argument("--" + flag, action="store_true")
    ap.add_argument("--apply", action="store_true", help="do it (every step is a dry run without this)")
    ap.add_argument("--source")
    ap.add_argument("--dest")
    ap.add_argument("--journal", help="default cache/migration-journal.json")
    ap.add_argument("--batch-mb", type=int, default=1500)
    ap.add_argument("--min-free-gb", type=float, default=4)
    ap.add_argument("--max-batches", type=int, default=0, help="--copy-batches: stop after so many (0: all)")
    ap.add_argument("--upload-timeout", type=int, default=1800, help="seconds to wait for one file to be uploaded")
    ap.add_argument("--publish-index", action="store_true", help="--build-index: also write .library-index.json into the destination")
    ap.add_argument("--no-compute", action="store_true", help="--build-index: only what the library cache knows")
    ap.add_argument("--inbox", default="~/Books-Inbox", help="--apply-paths: the folder of new books kept on this machine")
    ap.add_argument("--even-if-running", action="store_true")
    ap.add_argument("--trash", action="store_true", help="--remove-source: to the Trash, not deleted")
    ap.add_argument("--books-only", action="store_true", help="with --remove-source: only books, never scripts, notes or tables")
    ap.add_argument("--scans", action="append", metavar="FOLDER", help="with --books-only: page images in this folder of the library count as books")
    ap.add_argument("--keep", action="append", metavar="FOLDER", help="with --remove-source: leave this folder of the library alone")
    a = ap.parse_args(argv)
    source = os.path.abspath(os.path.expanduser(a.source)) if a.source else C.settings().library
    dest = os.path.abspath(os.path.expanduser(a.dest)) if a.dest else C.default_gdrive_books()
    if not source or not os.path.isdir(source):
        print("no source library (config.json \"library\", or --source)")
        return 2
    if not dest:
        print("no Google Drive folder found (~/Library/CloudStorage/GoogleDrive-*/My Drive/books): give --dest")
        return 2
    if os.path.abspath(dest) == source or dest.startswith(source + os.sep) or source.startswith(dest + os.sep):
        print("the source and the destination are the same folder or one is in the other")
        return 2
    deps = deps or {"free": C.free_bytes, "ctl_ok": lambda: bool(cloud.cloudctl_bin()), "wait_uploaded": cloud.wait_uploaded,
                    "evict": cloud.evict, "is_uploaded": lambda p: cloud.is_uploaded(p) is True, "server_up": server_up}
    j = journal_for(source, dest, a.journal)
    if a.status:
        c = {}
        for e in j["files"].values():
            c[e.get("state")] = c.get(e.get("state"), 0) + 1
        print("journal %s: %s -> %s; files by state: %s; verify: %s; paths applied: %s" % (
            a.journal or C.JOURNAL, source, dest, c or "none", (j.get("verify") or {}).get("ok"), bool(j.get("paths"))))
        return 0
    if a.build_index:
        entries, sizes, missing = build_index(source, a.apply, dest if a.publish_index and a.apply else None, compute=not a.no_compute)
        print("%s: %d files (%s), %d books with their facts, %d books without" % (source, len(sizes), C.human(sum(sizes.values())), len(entries), missing))
        print("written: %s, %s%s" % (INDEX_STAGE, CHECKSUMS, "; and the destination's .library-index.json" if a.publish_index else "") if a.apply
              else "DRY RUN: nothing was written (--apply to write them into cache/)")
        return 0
    if a.copy_batches:
        return copy_batches(source, dest, a, j, deps)
    if a.verify:
        return verify(source, dest, a, j)
    if a.apply_paths:
        return apply_paths(source, dest, a, j, deps)
    if a.undo_paths:
        return undo_paths(a, j)
    return remove_source(source, dest, a, j, deps)


if __name__ == "__main__":
    sys.exit(main())
