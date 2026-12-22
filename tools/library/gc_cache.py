#!/usr/bin/env python3
"""Trim what the cloud library leaves on this machine. A dry run, saying what it would do, unless given --apply.

  1. "strays": books of the cloud library that are on the disk although they are not on the rack (notes/state.json "local",
     the books the reader keeps here: serve.py, /api/local) and not protected, given back to the cloud (a stub again; only a
     file the provider says is uploaded: tools/library/cloudctl.swift).
  2. The printed PDFs of EPUBs (cache/native/<fp>.pdf) over the budget (config cloud.native_pdf_budget_mb, 400), the longest
     unread first. Their pages, notes and text index (web/data/<id>/) stay; the reader makes the PDF again when the book is
     opened. Only a PDF whose EPUB is there (else it would be the only copy) and that is not protected is deleted.

Never touched: a book on the rack, one read in the last cloud.evict_after_days (14) days, the --desk (12) latest in the
reading state, the inbox, a file the provider does not say is uploaded. The rack itself is kept to its size by the server;
if the books on it alone are over cloud.max_materialized_mb, this says so (lower cloud.local_books).

  python3 tools/library/gc_cache.py                 # what would be done
  python3 tools/library/gc_cache.py --apply         # do it
  options: --library DIR  --budget-mb N  --days N  --desk N  --keep ID ...  --only strays|native"""
import argparse
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _common as C  # noqa: E402

cloud = C.cloud


def protected_ids(state, days, desk, keep=(), now=None):
    """Ids of the books never given back: the rack's, the desk's book slide (state "desk"), those read in the last `days`, the `desk` latest in the reading state, `keep`."""
    now = time.time() if now is None else now
    ids = set(keep)
    for e in state.get("local") or []:
        if isinstance(e, dict):
            ids.update(x for x in (e.get("id"), e.get("fp"), e.get("path")) if x)
    ids.update(x for x in (state.get("desk") or []) if isinstance(x, str))      # (the desk's book slide, as the reader last said: serve.py's /api/local sync)
    for bid, t in (state.get("last_read") or {}).items():
        if isinstance(t, (int, float)) and t > now - days * 86400:
            ids.add(bid)
    prog = state.get("progress")
    if isinstance(prog, dict):
        ids.update(list(prog)[-desk:] if desk else [])               # (the reader keeps the latest last: the desk)
    return ids


def plan(library, inbox, native, state, settings, days=None, desk=12, keep=(), budget_mb=None, only=None, now=None):
    """The actions: [{"do": "evict" | "delete", "path", "bytes", "id", "why"}] and notes (what is over budget but protected)."""
    days = settings.evict_after_days if days is None else days
    budget = (settings.native_pdf_budget_mb if budget_mb is None else budget_mb) * C.MB
    prot = protected_ids(state, days, desk, keep, now)
    last = state.get("last_read") or {}
    by_path = {}                                       # file -> (fingerprint, entry): what the reader made of it
    for fp, e in native.items():
        for k in ("origin", "source"):
            if e.get(k):
                by_path[e[k]] = (fp, e)
    rack = {x for r in (state.get("local") or []) if isinstance(r, dict) for x in (r.get("id"), r.get("fp"), r.get("path")) if x}
    actions, notes = [], []

    def held(fp, e, f=None):
        return bool({fp, (e or {}).get("id"), f} & prot)

    if only in (None, "strays"):
        if not library or not cloud.is_cloud_path(library):
            notes.append("the library is not on a cloud mount: nothing is given back")
        else:
            rack_bytes = 0
            for rel, f, size, mtime in C.walk_files(library, books_only=True):
                if cloud.is_dataless(f):
                    continue
                fp, e = by_path.get(f, (None, None))
                if {fp, (e or {}).get("id"), rel} & rack:
                    rack_bytes += size
                    continue
                if held(fp, e, rel):
                    continue
                actions.append({"do": "evict", "path": f, "bytes": size, "id": (e or {}).get("id"),
                                "why": "on the disk, not on the rack, not read in %d days" % days, "last_read": last.get((e or {}).get("id"))})
            if rack_bytes > settings.max_materialized_mb * C.MB:
                notes.append("the books on the rack alone are %s, over cloud.max_materialized_mb (%d MB): lower cloud.local_books"
                             % (C.human(rack_bytes), settings.max_materialized_mb))
    if only in (None, "native"):
        derived = []
        for fp, e in native.items():
            src = e.get("source")
            if not src or src == e.get("origin") or not os.path.isfile(src):
                continue
            try:
                size = os.path.getsize(src)
            except OSError:
                continue
            # (when it was last read: the reader's record; a book never recorded as read, when its PDF was made)
            derived.append((last.get(e.get("id")) or os.path.getmtime(src), fp, e, src, size))
        total = sum(x[4] for x in derived)
        if total > budget:
            for t, fp, e, src, size in sorted(derived, key=lambda x: x[0]):          # (the longest unread first)
                if total <= budget:
                    break
                if held(fp, e) or t > (now if now is not None else time.time()) - days * 86400:
                    continue
                if not e.get("origin") or not os.path.exists(e["origin"]):
                    continue                              # (its EPUB is gone: this PDF is all there is)
                actions.append({"do": "delete", "path": src, "bytes": size, "id": e.get("id"),
                                "why": "printed PDFs are %s, over the budget (%d MB)" % (C.human(total), budget // C.MB)})
                total -= size
            if total > budget:
                notes.append("the printed PDFs left are %s, over the budget (%d MB), all protected or without their EPUB" % (C.human(total), budget // C.MB))
    return actions, notes


def main(argv=None, evict=None, remove=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apply", action="store_true", help="do it (the default is to say what would be done)")
    ap.add_argument("--library")
    ap.add_argument("--budget-mb", type=int)
    ap.add_argument("--days", type=float)
    ap.add_argument("--desk", type=int, default=12)
    ap.add_argument("--keep", action="append", default=[], help="a book id never given back (again and again)")
    ap.add_argument("--only", choices=["strays", "native"])
    a = ap.parse_args(argv)
    st = C.settings()
    library = os.path.abspath(os.path.expanduser(a.library)) if a.library else st.library
    native = C.read_json(os.path.join(C.DATA, "native.json"), {})
    state = C.read_json(os.path.join(C.NOTES, "state.json"), {})
    actions, notes = plan(library, st.inbox, native, state, st, days=a.days, desk=a.desk, keep=a.keep, budget_mb=a.budget_mb, only=a.only)
    evict = evict or cloud.evict
    remove = remove or os.remove
    print("%s: %s" % ("APPLY" if a.apply else "DRY RUN (nothing is changed; --apply to do it)", library))
    freed = 0
    for x in actions:
        line = "%-6s %9s  %s  (%s)" % (x["do"], C.human(x["bytes"]), x["path"], x["why"])
        if not a.apply:
            print("would " + line)
            continue
        try:
            ok = evict(x["path"]) if x["do"] == "evict" else (remove(x["path"]) or True)
        except OSError as e:
            ok = False
            line += "  FAILED: %s" % e
        print(("done  " if ok else "SKIP  ") + line + ("" if ok else "  (not uploaded yet, or the system refused)"))
        freed += x["bytes"] if ok else 0
    for n in notes:
        print("note: " + n)
    print("%s %s in %d action(s)" % ("freed" if a.apply else "would free", C.human(freed if a.apply else sum(x["bytes"] for x in actions)), len(actions)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
