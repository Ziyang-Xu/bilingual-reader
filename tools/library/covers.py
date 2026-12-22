#!/usr/bin/env python3
"""Make the covers of every book of the library once, into cache/covers/ (bookcovers.py has the rules and the cache). What the server's
background loop does a few books a minute (serve.py, watch_library), done at once, with some of the work in parallel.

Nothing of the library is changed (it is only read), and a book that is only a stub in the cloud is skipped and not opened. A book
already done (the cache is keyed by fingerprint: a renamed or moved one is) is not done again; --force does them all again.

  python3 tools/library/covers.py --all                 # the library (config.json "library"), and the inbox if there is one
  python3 tools/library/covers.py --all --library DIR   # another folder
  options: --jobs N (3)  --force  --limit N  --only TEXT (paths that contain it)  --no-cbz (leave the .cbz comic archives out: they are done by default)
           --report FILE (one JSON line per book: path, fp, state, kind, why)  --cache DIR (BR_COVERS_DIR)  --min-free-gb N (2)

Prints the progress, then: books, with a cover (binding / art), without, skipped (stubs), failed, already done, time, and what the
cache takes on the disk."""
import argparse
import collections
import concurrent.futures
import json
import os
import sys
import time

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import _common as C  # noqa: E402
import bookcovers  # noqa: E402

cloud = C.cloud


def collect(roots, cbz=True):
    """[(path, root)] of the books under the roots (names only, nothing opened): .pdf, .epub, and .cbz archives."""
    exts = (".pdf", ".epub") + ((".cbz",) if cbz else ())
    out, seen = [], set()
    for root in roots:
        if not root or not os.path.isdir(root):
            continue
        for rel, path, size, mtime in C.walk_files(root):
            if path.lower().endswith(exts) and path not in seen:
                seen.add(path)
                out.append((path, root))
    return out


def run(roots, jobs=3, force=False, limit=None, only=None, cbz=True, report=None, out=sys.stdout, bm=None, nice=0):
    """Make the covers. Returns the Counter of states ("made", "none", "have", "stub", "error", "dup") and the rows."""
    covers = bookcovers
    bm = bm or C.build_module()
    books = collect(roots, cbz)
    if only:
        books = [b for b in books if only in b[0]]
    lib_cache = C.read_json(C.LIB_CACHE, {})
    rows, states, kinds = [], collections.Counter(), collections.Counter()
    todo, fps = [], {}
    for path, root in books:                                   # (the fingerprints: from what is known, else the file's own ends)
        if cloud.is_dataless(path):
            rows.append({"path": path, "fp": None, "state": "stub"})
            states["stub"] += 1
            continue
        fp = cloud.known_facts(path, root, lib_cache).get("fp")
        if not fp:
            try:
                fp = bm.fingerprint(path)
            except OSError as e:
                rows.append({"path": path, "fp": None, "state": "error", "why": str(e)[:100]})
                states["error"] += 1
                continue
        if fp in fps:                                          # (the same book twice: the first is the one that is done)
            rows.append({"path": path, "fp": fp, "state": "dup", "same_as": fps[fp]})
            states["dup"] += 1
            continue
        fps[fp] = path
        todo.append((path, fp))
    if limit:
        todo = todo[:limit]
    t0, total, done = time.time(), len(todo), [0]

    def one(item):
        path, fp = item
        try:
            st = covers.ensure(path, fp, nice=nice, force=force)
        except Exception as e:                                  # (the cache itself failed: Pillow missing, no room ...)
            return {"path": path, "fp": fp, "state": "error", "why": "%s: %s" % (type(e).__name__, str(e)[:100])}
        e = covers.index().get(fp) or {}
        return {"path": path, "fp": fp, "state": st, "kind": e.get("kind"), "why": e.get("why", "")}

    with concurrent.futures.ThreadPoolExecutor(max(1, jobs)) as ex:
        for row in ex.map(one, todo):
            rows.append(row)
            states[row["state"]] += 1
            if row.get("kind"):
                kinds[row["kind"]] += 1
            done[0] += 1
            if done[0] % 25 == 0 or done[0] == total:
                print("  %d / %d  covers %d  none %d  stubs %d  failed %d   %.0f s" % (
                    done[0], total, kinds["binding"] + kinds["art"], states["none"], states["stub"], states["error"], time.time() - t0),
                    file=out, flush=True)
    if report:
        with open(report, "w", encoding="utf-8") as f:
            for r in rows:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
    return states, rows, time.time() - t0


def summary(states, rows, secs, out=sys.stdout):
    covers = bookcovers
    index = covers.index()
    kinds = collections.Counter(index[r["fp"]].get("kind") for r in rows if r.get("fp") in index and not index[r["fp"]].get("none")
                                and r["state"] in ("made", "have"))
    nothing = sum(1 for r in rows if r.get("fp") in index and index[r["fp"]].get("none") and r["state"] in ("none", "have"))
    print("books %d  (the same book twice: %d)" % (len(rows), states["dup"]), file=out)
    print("  with a cover: %d   (binding %d, art %d)" % (kinds["binding"] + kinds["art"], kinds["binding"], kinds["art"]), file=out)
    print("  without:      %d" % nothing, file=out)
    print("  skipped (stubs in the cloud): %d" % states["stub"], file=out)
    print("  failed: %d" % states["error"], file=out)
    print("  of which already in the cache: %d, made now: %d" % (states["have"], states["made"] + states["none"]), file=out)
    print("  time: %.1f s   cache: %s in %s" % (secs, C.human(covers.disk_bytes()), covers.cache_dir()), file=out)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0], formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--all", action="store_true", help="every book of the library")
    ap.add_argument("--library", help="the library folder (default: config.json)")
    ap.add_argument("--jobs", type=int, default=3)
    ap.add_argument("--force", action="store_true", help="do them again")
    ap.add_argument("--limit", type=int)
    ap.add_argument("--only", help="only paths that contain this")
    ap.add_argument("--no-cbz", action="store_true", help="leave the .cbz archives out")
    ap.add_argument("--report", help="write one JSON line per book here")
    ap.add_argument("--cache", help="the cache folder (BR_COVERS_DIR)")
    ap.add_argument("--min-free-gb", type=float, default=2.0)
    a = ap.parse_args(argv)
    if not a.all:
        ap.print_help()
        return 2
    if a.cache:
        os.environ["BR_COVERS_DIR"] = os.path.abspath(a.cache)
    covers = bookcovers
    st = C.settings()
    lib = os.path.abspath(os.path.expanduser(a.library)) if a.library else (st.library or cloud.library_path())
    roots = [lib] + ([st.inbox] if st.inbox and not a.library else [])
    free = C.free_bytes(covers.cache_dir())
    if free < a.min_free_gb * C.GB:
        print("only %s free where the cache is: not run (--min-free-gb)" % C.human(free), file=sys.stderr)
        return 1
    print("covers of %s into %s" % (", ".join(r for r in roots if r), covers.cache_dir()))
    states, rows, secs = run(roots, a.jobs, a.force, a.limit, a.only, not a.no_cbz, a.report)
    summary(states, rows, secs)
    return 1 if states["error"] else 0


if __name__ == "__main__":
    sys.exit(main())
