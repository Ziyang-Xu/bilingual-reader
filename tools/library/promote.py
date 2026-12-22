#!/usr/bin/env python3
"""Move the new books of the inbox (the folder of books kept on this machine, config "inbox") into the cloud library.
A dry run, saying what it would do, unless given --apply.

For each book (a .pdf / .epub in the inbox, not a stub, not younger than --min-age-days):
  1. its fingerprint; if the library's index (.library-index.json) has a book of the same content it is a duplicate: nothing is
     uploaded (--drop-duplicates also puts the inbox copy away);
  2. its place: <folder>/<name> if it lies in a folder of the inbox, else <category>/<name> (--category, default "unsorted");
     a name already taken by another book gets " (2)";
  3. copied there (modification time kept), and checked to be the same size; then waited for until the provider says the cloud
     has it whole (--upload-timeout): a book that does not get there is left in the inbox, its copy is left to finish uploading;
  4. its line put in the library's index; the reader's own records of it follow (library cache, web/data/native.json and
     books.json, a category set in notes/shelves.json), so that its pages, notes, marks and place are kept;
  5. its local copy in the library given back (a stub again), and only then the inbox copy removed (--trash: put in the Trash
     instead; --keep-local: left where it is).
The inbox copy is never removed before the cloud has the book whole and the records are changed.

  python3 tools/library/promote.py                       # what would be done
  python3 tools/library/promote.py --apply [--category literature] [--trash]"""
import argparse
import os
import shutil
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _common as C  # noqa: E402

cloud = C.cloud


def free_name(library, rel, fp, index):
    """rel, or rel with " (2)", " (3)" ... before the extension if another book is already there."""
    stem, ext = os.path.splitext(rel)
    n = 1
    cand = rel
    while os.path.exists(os.path.join(library, cand)) or (cand in index and index[cand].get("fp") != fp):
        n += 1
        cand = "%s (%d)%s" % (stem, n, ext)
    return cand


def plan(inbox, library, category="unsorted", min_age_days=0, bm=None, lib_cache=None, now=None):
    """[{src, rel_in, fp, size, status, rel, dup_of, facts, note}]: what each book of the inbox would become. status: "new",
    "duplicate", "skip". Reads the inbox's books (local files) for their fingerprints; never a stub; the library only by its index."""
    now = time.time() if now is None else now
    bm = bm or C.build_module()
    lib_cache = C.read_json(C.LIB_CACHE, {}) if lib_cache is None else lib_cache
    index = cloud.load_index(library)
    by_fp = {v.get("fp"): rel for rel, v in index.items() if v.get("fp")}
    for path, c in lib_cache.items():                         # (a book of the library the index has not heard of, if the cache has)
        if path.startswith(library + os.sep) and isinstance(c, list) and len(c) > 2 and c[2]:
            by_fp.setdefault(c[2], os.path.relpath(path, library))
    out = []
    for rel_in, f, size, mtime in C.walk_files(inbox, books_only=True):
        row = {"src": f, "rel_in": rel_in, "size": size, "fp": None, "status": "new", "rel": None, "dup_of": None, "facts": None, "note": ""}
        out.append(row)
        if cloud.is_dataless(f):
            row.update(status="skip", note="a stub in the cloud, not a book kept here")
            continue
        if min_age_days and mtime > now - min_age_days * 86400:
            row.update(status="skip", note="younger than %s days" % min_age_days)
            continue
        facts = cloud.known_facts(f, inbox, lib_cache)
        if not facts.get("fp") or facts.get("pages") is None:
            try:
                facts = cloud.book_facts(f, bm)
            except Exception as e:                                 # (a file that cannot be read: left alone)
                row.update(status="skip", note="cannot be read: %s" % e)
                continue
        row.update(fp=facts["fp"], facts=facts)
        if facts["fp"] in by_fp:
            row.update(status="duplicate", dup_of=by_fp[facts["fp"]])
            continue
        rel = rel_in if os.sep in rel_in else os.path.join(category, rel_in)
        row["rel"] = free_name(library, rel, facts["fp"], index)
    # (two new books of the inbox that are the same content: the second is a duplicate of the first)
    seen = {}
    for row in out:
        if row["status"] == "new":
            if row["fp"] in seen:
                row.update(status="duplicate", dup_of=seen[row["fp"]], rel=None)
            else:
                seen[row["fp"]] = row["rel"]
    return out


def safe_to_drop(row, library):
    """None: the library holds the duplicate's book whole (same size; in the cloud, uploaded), so the inbox copy
    may go; else why it stays."""
    if not row.get("dup_of"):
        return "no library copy is named"
    held = os.path.join(library, row["dup_of"])
    if not os.path.isfile(held):
        return "the library copy %s is not there" % row["dup_of"]
    if os.path.getsize(held) != row["size"]:
        return "the library copy is %d bytes, this one %d" % (os.path.getsize(held), row["size"])
    if cloud.is_cloud_path(library) and cloud.is_uploaded(held) is not True:
        return "the library copy is not yet uploaded"
    return None


def promote_one(row, library, apply_cfg, deps):
    """Move one book; (ok, what happened). deps: functions the tests stand in for."""
    src, rel, fp = row["src"], row["rel"], row["fp"]
    dest = os.path.join(library, rel)
    is_cloud = cloud.is_cloud_path(library)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    made = not os.path.exists(dest)
    try:
        shutil.copy2(src, dest)
        if os.path.getsize(dest) != row["size"]:
            raise OSError("the copy is %d bytes, the book %d" % (os.path.getsize(dest), row["size"]))
    except OSError as e:
        if made and os.path.exists(dest):
            os.remove(dest)                                                # (half a copy of ours: taken away)
        return False, "copy failed: %s" % e
    if is_cloud and not deps["wait_uploaded"](dest, apply_cfg["upload_timeout"]):
        return False, "copied, but the provider does not say it is uploaded after %ds: the inbox copy is kept, run again later" % apply_cfg["upload_timeout"]
    cloud.merge_index(library, {rel: cloud.index_entry(dest, row["facts"])})
    notes = C.move_book_records(src, dest, fp, old_rel=row["rel_in"], new_rel=rel)
    if is_cloud:
        if not deps["evict"](dest):
            return False, "copied and uploaded, records changed, but its local copy could not be given back: the inbox copy is kept"
    if apply_cfg["keep_local"]:
        return True, "copied%s (inbox copy kept)" % (", given back" if is_cloud else "")
    ok = C.trash(src) if apply_cfg["trash"] else (os.remove(src) or True)
    return bool(ok), "moved%s; records: %s" % (", given back" if is_cloud else "", "; ".join(notes) or "none to change")


def main(argv=None, deps=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apply", action="store_true", help="do it (the default is to say what would be done)")
    ap.add_argument("--inbox")
    ap.add_argument("--library")
    ap.add_argument("--category", default="unsorted", help="the folder of the library a book lying loose in the inbox goes to (unsorted)")
    ap.add_argument("--min-age-days", type=float, default=0, help="leave books newer than this in the inbox")
    ap.add_argument("--upload-timeout", type=int, default=600, help="seconds to wait for each book to be uploaded")
    ap.add_argument("--trash", action="store_true", help="put the inbox copy in the Trash, not remove it")
    ap.add_argument("--keep-local", action="store_true", help="leave the inbox copy where it is")
    ap.add_argument("--drop-duplicates", action="store_true", help="also remove (or --trash) the inbox copy of a book the library has")
    ap.add_argument("--limit", type=int, help="at most this many books")
    a = ap.parse_args(argv)
    st = C.settings()
    inbox = os.path.abspath(os.path.expanduser(a.inbox)) if a.inbox else (st.inbox or os.path.expanduser("~/Books-Inbox"))
    library = os.path.abspath(os.path.expanduser(a.library)) if a.library else st.library
    if not library or not os.path.isdir(library):
        print("no library folder (config.json \"library\", or --library)")
        return 2
    if not os.path.isdir(inbox):
        print("no inbox folder %s" % inbox)
        return 2
    rows = plan(inbox, library, a.category, a.min_age_days)
    todo = [r for r in rows if r["status"] == "new"][:a.limit]
    print("%s: %s -> %s" % ("APPLY" if a.apply else "DRY RUN (nothing is changed; --apply to do it)", inbox, library))
    for r in rows:
        if r["status"] == "new":
            print("%-9s %9s  %s -> %s" % ("promote" if r in todo else "later", C.human(r["size"]), r["rel_in"], r["rel"]))
        elif r["status"] == "duplicate":
            print("%-9s %9s  %s  (the same book as %s)" % ("duplicate", C.human(r["size"]), r["rel_in"], r["dup_of"]))
        else:
            print("%-9s %9s  %s  (%s)" % ("skip", C.human(r["size"]), r["rel_in"], r["note"]))
    if not a.apply:
        print("%d to move (%s), %d duplicate(s), %d skipped" % (len(todo), C.human(sum(r["size"] for r in todo)),
              sum(r["status"] == "duplicate" for r in rows), sum(r["status"] == "skip" for r in rows)))
        return 0
    deps = deps or {"wait_uploaded": cloud.wait_uploaded, "evict": cloud.evict}
    if cloud.is_cloud_path(library) and not cloud.cloudctl_bin() and deps["wait_uploaded"] is cloud.wait_uploaded:
        print("cloudctl cannot be built (swiftc): without it no upload can be confirmed; nothing is done")
        return 2
    cfg = {"upload_timeout": a.upload_timeout, "keep_local": a.keep_local, "trash": a.trash}
    bad = 0
    for r in todo:
        ok, what = promote_one(r, library, cfg, deps)
        bad += not ok
        print("%s %s: %s" % ("moved " if ok else "FAILED", r["rel_in"], what))
    if a.drop_duplicates and not a.keep_local:
        for r in rows:
            if r["status"] != "duplicate":
                continue
            why = safe_to_drop(r, library)
            if why:
                print("kept %s: %s" % (r["rel_in"], why))
                continue
            (C.trash(r["src"]) if a.trash else os.remove(r["src"]))
            print("dropped %s (the library has it as %s)" % (r["rel_in"], r["dup_of"]))
    print("%d moved, %d failed" % (len(todo) - bad, bad))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
