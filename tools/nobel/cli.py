#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Unified CLI for Nobel Literature Library Excel sync, official archive booklets, and legal PD books.

Examples:
    python3 tools/nobel/cli.py sync
    python3 tools/nobel/cli.py build-booklet --years 1929 1957 2024 2026
    python3 tools/nobel/cli.py fetch-pd --starter
    python3 tools/nobel/cli.py ingest ~/Downloads/L_Etranger.epub --year 1957 --work 1
    python3 tools/nobel/cli.py status
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from tools.nobel import DEFAULT_NOBEL_DIR, DEFAULT_ORIG_XLSX, DEFAULT_OUT_XLSX
from tools.nobel.api import load_merged_laureates
from tools.nobel.archive_booklet import build_archive_booklet
from tools.nobel.bookshelf import download_bookshelf_705
from tools.nobel.data import VERIFIED_PD_RECIPES
from tools.nobel.harvesters import (
    assert_disk_floor,
    free_disk_bytes,
    harvest_all_archive_booklets,
    harvest_gutenberg_untagged,
    harvest_standard_ebooks,
    harvest_wikisource_gaps,
    harvest_wolne_lektury,
)
from tools.nobel.ingest import (
    ingest_local_file,
    record_archive_file,
    record_work_file,
    record_work_files_batch,
    scan_local_state,
    sync_reader_metadata,
)
from tools.nobel.pd_fetch import fetch_pd_work, search_gutenberg_opds
from tools.nobel.workbook import build_workbook


def _find_laureates(records, years=None, ids=None, query=None):
    out = []
    for r in records:
        if years and r["year"] in years:
            out.append(r)
        elif ids and r["laureate_id"] in ids:
            out.append(r)
        elif query and (query.lower() in r["name_en"].lower() or query in r["name_zh"]):
            out.append(r)
    return out


def cmd_sync(args):
    records = load_merged_laureates(refresh=args.refresh, orig_xlsx=args.orig_xlsx)
    local_state = scan_local_state(records, nobel_dir=args.nobel_dir)
    out_xlsx = build_workbook(records, local_state=local_state, out_path=args.out_xlsx, orig_xlsx=args.orig_xlsx)
    # Also keep a mirror copy inside ~/Desktop/books/nobel/ if directory exists (serve.py ignores .xlsx)
    if os.path.isdir(args.nobel_dir):
        mirror = os.path.join(args.nobel_dir, "Nobel_Literature_Library_1901-2026.xlsx")
        if os.path.abspath(mirror) != os.path.abspath(out_xlsx):
            import shutil
            shutil.copy2(out_xlsx, mirror)
    res = sync_reader_metadata(records, local_state, update_notes=not args.no_notes)
    print(json.dumps({
        "xlsx": out_xlsx,
        "laureates": len(records),
        "works_cataloged": sum(len(r["works"]) for r in records),
        "eu_cn_pd_laureates": sum(1 for r in records if r["is_eu_pd"]),
        **res,
    }, ensure_ascii=False, indent=2))


def cmd_booklet(args):
    records = load_merged_laureates(refresh=False, orig_xlsx=args.orig_xlsx)
    targets = _find_laureates(records, years=args.years, ids=args.ids, query=args.query)
    if not targets:
        print("No matching laureates found.", file=sys.stderr)
        sys.exit(1)
    done = []
    for rec in targets:
        info = build_archive_booklet(rec, out_root=args.nobel_dir, refresh=args.refresh)
        record_archive_file(rec["laureate_id"], info["pdf_path"], nobel_dir=args.nobel_dir)
        done.append(info)
        print(f"OK  {rec['year']} {rec['name_en']} ({rec['name_zh']}) -> {info['pdf_path']} ({info['sections']} sections)")
    if not args.no_sync:
        local_state = scan_local_state(records, nobel_dir=args.nobel_dir)
        build_workbook(records, local_state=local_state, out_path=args.out_xlsx, orig_xlsx=args.orig_xlsx)
        sync_reader_metadata(records, local_state, update_notes=True)


def cmd_fetch_pd(args):
    records = load_merged_laureates(refresh=False, orig_xlsx=args.orig_xlsx)
    rec_by_id = {r["laureate_id"]: r for r in records}
    work_by_id = {w["work_id"]: w for r in records for w in r["works"]}

    if args.search:
        hits = search_gutenberg_opds(args.search)
        print(json.dumps(hits[:15], ensure_ascii=False, indent=2))
        return

    work_ids = args.work_ids if args.work_ids else list(VERIFIED_PD_RECIPES.keys())
    if args.limit:
        work_ids = work_ids[:args.limit]
    ok_list, err_list = [], []
    for wid in work_ids:
        recipe = VERIFIED_PD_RECIPES.get(wid)
        if not recipe:
            err_list.append((wid, "no verified recipe"))
            continue
        w = work_by_id[wid]
        r = rec_by_id[w["laureate_id"]]
        try:
            res = fetch_pd_work(r, w, recipe, out_root=args.nobel_dir, allow_us_pd=args.allow_us_pd, force=args.force)
            record_work_file(wid, res["path"], source_label=res["source"], mode="native", nobel_dir=args.nobel_dir)
            ok_list.append((wid, res))
            print(f"OK  {wid:22s} | {w['lang_iso']:3s} | {res['bytes']//1024:4d} KB | {res['source']} -> {os.path.basename(res['path'])}")
        except Exception as e:
            err_list.append((wid, str(e)))
            print(f"ERR {wid:22s} | {e}", file=sys.stderr)

    if ok_list and not args.no_sync:
        local_state = scan_local_state(records, nobel_dir=args.nobel_dir)
        build_workbook(records, local_state=local_state, out_path=args.out_xlsx, orig_xlsx=args.orig_xlsx)
        sync_reader_metadata(records, local_state, update_notes=True)
    print(f"Summary: ok={len(ok_list)}, err={len(err_list)}")


def cmd_ingest(args):
    records = load_merged_laureates(refresh=False, orig_xlsx=args.orig_xlsx)
    matches = _find_laureates(records, years=[args.year] if args.year else None, ids=[args.laureate_id] if args.laureate_id else None)
    if len(matches) != 1:
        print(f"Expected 1 laureate match, got {len(matches)}: {[m['name_en'] for m in matches]} (pass --laureate-id for shared years)", file=sys.stderr)
        sys.exit(1)
    rec = matches[0]
    work_rec = rec["works"][args.work - 1]
    info = ingest_local_file(
        args.file, rec, work_rec,
        nobel_dir=args.nobel_dir,
        copy=not args.move,
        source_label=args.channel,
    )
    local_state = scan_local_state(records, nobel_dir=args.nobel_dir)
    build_workbook(records, local_state=local_state, out_path=args.out_xlsx, orig_xlsx=args.orig_xlsx)
    sync_reader_metadata(records, local_state, update_notes=True)
    print(json.dumps({"ingested": work_rec["work_id"], **info}, ensure_ascii=False, indent=2))


def cmd_bookshelf(args):
    records = load_merged_laureates(refresh=False, orig_xlsx=args.orig_xlsx)

    def _prog(done, total, ok_n, cached_n, fail_n):
        print(f"  progress {done}/{total} (ok={ok_n}, cached={cached_n}, fail={fail_n})", flush=True)

    res = download_bookshelf_705(
        records,
        out_root=args.nobel_dir,
        eu_pd_only=args.eu_pd_only,
        workers=args.workers,
        limit=args.limit,
        refresh_catalog=args.refresh,
        force=args.force,
        progress_cb=_prog,
    )
    batch = []
    for it, dl in res["ok"]:
        extra_meta = None if it["is_core"] else {
            "laureate_id": it["laureate_id"],
            "pg_id": it["pg_id"],
            "title": it["title"],
            "lang_iso": it["lang_iso"],
            "pd_status": it["pd_status"],
            "source": "gutenberg_bookshelf_705",
        }
        batch.append((it["work_id"], dl["path"], f"Project Gutenberg Bookshelf 705 (#{it['pg_id']})", "native", extra_meta))
    if batch:
        record_work_files_batch(batch, nobel_dir=args.nobel_dir)

    if not args.no_sync:
        local_state = scan_local_state(records, nobel_dir=args.nobel_dir)
        out_xlsx = build_workbook(records, local_state=local_state, out_path=args.out_xlsx, orig_xlsx=args.orig_xlsx)
        if os.path.isdir(args.nobel_dir):
            mirror = os.path.join(args.nobel_dir, "Nobel_Literature_Library_1901-2026.xlsx")
            if os.path.abspath(mirror) != os.path.abspath(out_xlsx):
                import shutil
                shutil.copy2(out_xlsx, mirror)
        sync_reader_metadata(records, local_state, update_notes=True)

    print(json.dumps({
        "targeted": res["total_targeted"],
        "ok": len(res["ok"]),
        "cached": res["cached"],
        "failed": len(res["failed"]),
        "core_matched": sum(1 for it, _ in res["ok"] if it["is_core"]),
        "extra_archived": sum(1 for it, _ in res["ok"] if not it["is_core"]),
        "skipped_catalog": res["skipped_catalog"],
        "failed_samples": [{"pg_id": it["pg_id"], "title": it["title"], "err": r.get("error")} for it, r in res["failed"][:10]],
    }, ensure_ascii=False, indent=2))


def _record_harvester_results(res, label_prefix, nobel_dir):
    batch = []
    for it, dl in res["ok"]:
        extra_meta = None if it.get("is_core") else {
            "laureate_id": it["laureate_id"],
            "pg_id": it.get("pg_id", ""),
            "title": it["title"],
            "lang_iso": it["lang_iso"],
            "pd_status": it.get("pd_status", "公版"),
            "source": res["source"],
        }
        src_detail = (
            f"{label_prefix} (#{it['pg_id']})" if it.get("pg_id")
            else f"{label_prefix} ({it['slug']})" if it.get("slug")
            else f"{label_prefix} ({it['ws_lang']}:{it['ws_page']})" if it.get("ws_lang")
            else f"{label_prefix} ({it['book_slug']})" if it.get("book_slug")
            else label_prefix
        )
        batch.append((it["work_id"], dl["path"], src_detail, "native", extra_meta))
    if batch:
        record_work_files_batch(batch, nobel_dir=nobel_dir)
    return len(batch)


def cmd_harvest(args):
    from tools.nobel.bookshelf import _norm_title
    records = load_merged_laureates(refresh=False, orig_xlsx=args.orig_xlsx)
    avail_start = assert_disk_floor()
    summary = {"free_gb_start": round(avail_start / (1024**3), 2), "batches": {}}

    targets = args.sources if args.sources else ["gutenberg-untagged", "wolne-lektury", "booklets", "wikisource"]

    if "gutenberg-untagged" in targets:
        print("==> [1] Harvesting Gutenberg untagged Nobel originals...", flush=True)
        r = harvest_gutenberg_untagged(records, out_root=args.nobel_dir, workers=args.workers)
        _record_harvester_results(r, "Project Gutenberg (untagged)", args.nobel_dir)
        summary["batches"]["gutenberg_untagged"] = {
            "targeted": r["targeted"], "ok": len(r["ok"]), "failed": len(r["failed"]),
            "mb": round(sum(d["bytes"] for _, d in r["ok"]) / (1024 * 1024), 2),
        }
        print("    done:", summary["batches"]["gutenberg_untagged"], flush=True)

    if "wolne-lektury" in targets:
        print("==> [2] Harvesting Wolne Lektury Polish collections...", flush=True)
        r = harvest_wolne_lektury(records, out_root=args.nobel_dir, workers=args.workers)
        _record_harvester_results(r, "Wolne Lektury", args.nobel_dir)
        summary["batches"]["wolne_lektury"] = {
            "targeted": r["targeted"], "ok": len(r["ok"]), "failed": len(r["failed"]),
            "mb": round(sum(d["bytes"] for _, d in r["ok"]) / (1024 * 1024), 2),
        }
        print("    done:", summary["batches"]["wolne_lektury"], flush=True)

    if "booklets" in targets:
        print("==> [3] Generating all 123 Nobel Official Archive A5 PDF booklets...", flush=True)
        def _bprog(done, total, ok_n, fail_n):
            print(f"    booklets {done}/{total} (ok={ok_n}, fail={fail_n})", flush=True)
        r = harvest_all_archive_booklets(records, out_root=args.nobel_dir, workers=3, progress_cb=_bprog)
        for rec, dl in r["ok"]:
            record_archive_file(rec["laureate_id"], dl["pdf_path"], nobel_dir=args.nobel_dir)
        summary["batches"]["booklets"] = {
            "targeted": r["targeted"], "ok": len(r["ok"]), "failed": len(r["failed"]),
            "mb": round(sum(d["bytes"] for _, d in r["ok"]) / (1024 * 1024), 2),
        }
        print("    done:", summary["batches"]["booklets"], flush=True)

    if "standard-ebooks" in targets:
        print("==> [4] Harvesting Standard Ebooks English originals (deduped)...", flush=True)
        local_now = scan_local_state(records, nobel_dir=args.nobel_dir)
        w_by_id = {w["work_id"]: w for r in records for w in r["works"]}
        existing_titles = {}
        for wid in local_now["works"]:
            w = w_by_id[wid]
            existing_titles.setdefault(w["laureate_id"], set()).update({_norm_title(w["orig_title"]), _norm_title(w["title_en"])})
        for wid, st in local_now.get("extra_works", {}).items():
            ex = st.get("extra") or {}
            if ex.get("laureate_id") and ex.get("title"):
                existing_titles.setdefault(str(ex["laureate_id"]), set()).add(_norm_title(ex["title"]))
        r = harvest_standard_ebooks(records, existing_titles_by_lid=existing_titles, out_root=args.nobel_dir, workers=3)
        _record_harvester_results(r, "Standard Ebooks", args.nobel_dir)
        summary["batches"]["standard_ebooks"] = {
            "targeted": r["targeted"], "ok": len(r["ok"]), "failed": len(r["failed"]),
            "skipped_no_epub": r.get("skipped_no_epub", 0),
            "mb": round(sum(d["bytes"] for _, d in r["ok"]) / (1024 * 1024), 2),
        }
        print("    done:", summary["batches"]["standard_ebooks"], flush=True)

    if "wikisource" in targets:
        print("==> [5] Harvesting Multilingual Wikisource PD gaps (images=false)...", flush=True)
        r = harvest_wikisource_gaps(records, out_root=args.nobel_dir, workers=2)
        _record_harvester_results(r, "Wikisource", args.nobel_dir)
        summary["batches"]["wikisource"] = {
            "targeted": r["targeted"], "ok": len(r["ok"]), "failed": len(r["failed"]),
            "mb": round(sum(d["bytes"] for _, d in r["ok"]) / (1024 * 1024), 2),
            "failed_samples": [{"wid": it["work_id"], "err": d.get("error")} for it, d in r["failed"][:12]],
        }
        print("    done:", summary["batches"]["wikisource"], flush=True)

    if not args.no_sync:
        local_state = scan_local_state(records, nobel_dir=args.nobel_dir)
        out_xlsx = build_workbook(records, local_state=local_state, out_path=args.out_xlsx, orig_xlsx=args.orig_xlsx)
        if os.path.isdir(args.nobel_dir):
            mirror = os.path.join(args.nobel_dir, "Nobel_Literature_Library_1901-2026.xlsx")
            if os.path.abspath(mirror) != os.path.abspath(out_xlsx):
                import shutil
                shutil.copy2(out_xlsx, mirror)
        sync_res = sync_reader_metadata(records, local_state, update_notes=True)
        summary["sync"] = sync_res

    summary["free_gb_end"] = round(free_disk_bytes("/") / (1024**3), 2)
    print(json.dumps(summary, ensure_ascii=False, indent=2))


def cmd_status(args):
    records = load_merged_laureates(refresh=False, orig_xlsx=args.orig_xlsx)
    local_state = scan_local_state(records, nobel_dir=args.nobel_dir)
    print(json.dumps({
        "laureates": len(records),
        "eu_cn_pd_laureates": sum(1 for r in records if r["is_eu_pd"]),
        "total_works": sum(len(r["works"]) for r in records),
        "eu_cn_pd_works": sum(1 for r in records for w in r["works"] if w["is_eu_pd"]),
        "local_core_works": len(local_state["works"]),
        "local_extra_works": len(local_state.get("extra_works", {})),
        "local_archives": len(local_state["archives"]),
        "nobel_dir": args.nobel_dir,
        "out_xlsx": args.out_xlsx,
    }, ensure_ascii=False, indent=2))


def main():
    p = argparse.ArgumentParser(description="Nobel Literature Library sync & public-domain ingestion for bilingual-reader")
    p.add_argument("--orig-xlsx", default=DEFAULT_ORIG_XLSX)
    p.add_argument("--out-xlsx", default=DEFAULT_OUT_XLSX)
    p.add_argument("--nobel-dir", default=DEFAULT_NOBEL_DIR)
    sub = p.add_subparsers(dest="cmd", required=True)

    sp = sub.add_parser("sync", help="Refresh/sync Nobel API, rebuild upgraded Excel, update reader titles/shelves")
    sp.add_argument("--refresh", action="store_true", help="Re-fetch Nobel API and official subpages")
    sp.add_argument("--no-notes", action="store_true", help="Skip updating notes/titles.json and notes/shelves.json")
    sp.set_defaults(func=cmd_sync)

    bp = sub.add_parser("build-booklet", help="Render official Nobel archive PDF booklets for selected laureates")
    bp.add_argument("--years", type=int, nargs="+")
    bp.add_argument("--ids", nargs="+")
    bp.add_argument("--query")
    bp.add_argument("--refresh", action="store_true")
    bp.add_argument("--no-sync", action="store_true")
    bp.set_defaults(func=cmd_booklet)

    fp = sub.add_parser("fetch-pd", help="Legally fetch verified Public Domain original-language EPUBs")
    fp.add_argument("--work-ids", nargs="+", help="Specific work_ids (default: verified starter set)")
    fp.add_argument("--limit", type=int, default=0)
    fp.add_argument("--search", help="Search Project Gutenberg OPDS catalog")
    fp.add_argument("--allow-us-pd", action="store_true")
    fp.add_argument("--force", action="store_true")
    fp.add_argument("--no-sync", action="store_true")
    fp.set_defaults(func=cmd_fetch_pd)

    ip = sub.add_parser("ingest", help="Import a user's legitimately owned EPUB/PDF into ~/Desktop/books/nobel/")
    ip.add_argument("file", help="Path to local .epub or .pdf")
    ip.add_argument("--year", type=int)
    ip.add_argument("--laureate-id")
    ip.add_argument("--work", type=int, choices=[1, 2, 3], required=True)
    ip.add_argument("--channel", default="本地自有正版导入")
    ip.add_argument("--move", action="store_true")
    ip.set_defaults(func=cmd_ingest)

    bs = sub.add_parser("fetch-bookshelf", help="Download & archive original-language works from Gutenberg Bookshelf 705")
    bs.add_argument("--eu-pd-only", action="store_true", help="Restrict strictly to EU/CN 70y PD (died <= 1955)")
    bs.add_argument("--workers", type=int, default=4)
    bs.add_argument("--limit", type=int, default=0)
    bs.add_argument("--refresh", action="store_true", help="Re-download pg_catalog.csv.gz")
    bs.add_argument("--force", action="store_true")
    bs.add_argument("--no-sync", action="store_true")
    bs.set_defaults(func=cmd_bookshelf)

    hv = sub.add_parser("harvest", help="Disk-guarded multi-archive harvest (gutenberg-untagged, wolne-lektury, booklets, standard-ebooks, wikisource)")
    hv.add_argument("--sources", nargs="+", choices=["gutenberg-untagged", "wolne-lektury", "booklets", "standard-ebooks", "wikisource"])
    hv.add_argument("--workers", type=int, default=4)
    hv.add_argument("--no-sync", action="store_true")
    hv.set_defaults(func=cmd_harvest)

    st = sub.add_parser("status", help="Show library sync summary")
    st.set_defaults(func=cmd_status)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
