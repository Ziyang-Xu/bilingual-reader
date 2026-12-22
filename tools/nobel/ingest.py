# -*- coding: utf-8 -*-
"""Sync Nobel catalog & local ~/Desktop/books/nobel/ files with bilingual-reader metadata.

Reads web/data/native.json & web/data/books.json (read-only),
writes web/data/nobel-catalog.json, and safely merges Chinese titles into notes/titles.json
and shelf display name into notes/shelves.json (atomic replace, preserves all user entries).
"""
import json
import os
import re
import shutil
import sys

from . import DATA_DIR, DEFAULT_NOBEL_DIR, NOTES_DIR, ROOT, cloud
from .api import ascii_slug

TITLES_PATH = os.path.join(NOTES_DIR, "titles.json")
SHELVES_PATH = os.path.join(NOTES_DIR, "shelves.json")
CATALOG_PATH = os.path.join(DATA_DIR, "nobel-catalog.json")
NOBEL_MANIFEST = os.path.join(DEFAULT_NOBEL_DIR, ".nobel_manifest.json")

SHELVES_DEFAULT = {"overrides": {}, "merges": {}, "names": {}, "colors": {}}


def _read_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def _write_json_atomic(path, obj, indent=2):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=indent)
    os.replace(tmp, path)


def _reader_nice_title(path):
    """Compute the exact title key serve.py / app.js looks up in notes/titles.json."""
    if ROOT not in sys.path:
        sys.path.insert(0, ROOT)
    try:
        import build
        if cloud.is_dataless(path):               # (only a stub in the cloud: opening it would download it: what is known of it, else its file name)
            k = cloud.known_facts(path, cloud.library_path(), build.read_json(os.path.join(ROOT, "cache", "library-cache.json"), {}))
            if k.get("meta"):
                return k["meta"]
            raise cloud.Stub(path)
        bk = build.open_book(path, "x", 130)
        return build.nice_title(path, bk.meta_title, bk.kind).rsplit(" (", 1)[0]
    except Exception:
        stem = os.path.splitext(os.path.basename(path))[0]
        return re.sub(r"[_]+", " ", stem).strip()


def load_manifest(nobel_dir=DEFAULT_NOBEL_DIR):
    p = os.path.join(nobel_dir, ".nobel_manifest.json")
    return _read_json(p, {"works": {}, "archives": {}})


def save_manifest(manifest, nobel_dir=DEFAULT_NOBEL_DIR):
    p = os.path.join(nobel_dir, ".nobel_manifest.json")
    _write_json_atomic(p, manifest)


def record_work_file(work_id, file_path, source_label, mode="native", nobel_dir=DEFAULT_NOBEL_DIR, extra_meta=None):
    m = load_manifest(nobel_dir)
    lib_root = os.path.dirname(os.path.abspath(nobel_dir))
    rel = os.path.relpath(os.path.abspath(file_path), lib_root)
    ext = os.path.splitext(file_path)[1].lower().lstrip(".")
    entry = {
        "rel_path": rel,
        "abs_path": os.path.abspath(file_path),
        "fmt": ext.upper(),
        "channel": source_label,
        "mode": mode,
        "title_key": _reader_nice_title(file_path),
    }
    if extra_meta:
        entry["extra"] = extra_meta
    m.setdefault("works", {})[work_id] = entry
    save_manifest(m, nobel_dir)
    return entry


def record_work_files_batch(entries, nobel_dir=DEFAULT_NOBEL_DIR):
    """Batch-record many work files into .nobel_manifest.json in a single atomic write."""
    m = load_manifest(nobel_dir)
    lib_root = os.path.dirname(os.path.abspath(nobel_dir))
    works_map = m.setdefault("works", {})
    for work_id, file_path, source_label, mode, extra_meta in entries:
        ap = os.path.abspath(file_path)
        rel = os.path.relpath(ap, lib_root)
        ext = os.path.splitext(ap)[1].lower().lstrip(".")
        prev = works_map.get(work_id, {})
        # Reuse cached title_key if same file path to avoid re-opening hundreds of zips unnecessarily
        tkey = prev.get("title_key") if prev.get("abs_path") == ap and prev.get("title_key") else _reader_nice_title(ap)
        entry = {
            "rel_path": rel,
            "abs_path": ap,
            "fmt": ext.upper(),
            "channel": source_label,
            "mode": mode,
            "title_key": tkey,
        }
        if extra_meta:
            entry["extra"] = extra_meta
        works_map[work_id] = entry
    save_manifest(m, nobel_dir)
    return len(entries)


def record_archive_file(laureate_id, pdf_path, nobel_dir=DEFAULT_NOBEL_DIR):
    m = load_manifest(nobel_dir)
    lib_root = os.path.dirname(os.path.abspath(nobel_dir))
    rel = os.path.relpath(os.path.abspath(pdf_path), lib_root)
    m.setdefault("archives", {})[str(laureate_id)] = {
        "rel_path": rel,
        "abs_path": os.path.abspath(pdf_path),
        "title_key": _reader_nice_title(pdf_path),
    }
    save_manifest(m, nobel_dir)
    return m["archives"][str(laureate_id)]


def _reader_books_by_path():
    """Index bilingual-reader's books.json & native.json by absolute file path."""
    by_path = {}
    native = _read_json(os.path.join(DATA_DIR, "native.json"), {})
    if isinstance(native, dict):
        for entry in native.values():
            if not isinstance(entry, dict):
                continue
            for k in ("origin", "source"):
                p = entry.get(k)
                if p:
                    by_path[os.path.abspath(p)] = {
                        "book_id": entry.get("id", ""),
                        "mode": "native",
                        "title": entry.get("title", ""),
                        "pages": entry.get("real") or entry.get("total") or 0,
                    }
    translated = _read_json(os.path.join(DATA_DIR, "books.json"), [])
    if isinstance(translated, list):
        for entry in translated:
            p = entry.get("source")
            if p:
                by_path[os.path.abspath(p)] = {
                    "book_id": entry.get("id", ""),
                    "mode": "novel" if entry.get("novel") else "build-mlx",
                    "title": entry.get("title", ""),
                    "pages": len(entry.get("pages", [])),
                    "total": entry.get("total", 0),
                }
    return by_path


def scan_local_state(records, nobel_dir=DEFAULT_NOBEL_DIR):
    """Reconcile manifest + files on disk + bilingual-reader's native/books registries."""
    manifest = load_manifest(nobel_dir)
    reader_idx = _reader_books_by_path()
    lib_root = os.path.dirname(os.path.abspath(nobel_dir))

    work_by_id = {w["work_id"]: w for r in records for w in r["works"]}
    rec_by_id = {r["laureate_id"]: r for r in records}

    out_works = {}
    out_extra_works = {}
    for wid, info in manifest.get("works", {}).items():
        ap = info.get("abs_path") or os.path.join(lib_root, info.get("rel_path", ""))
        if not os.path.exists(ap):
            continue
        rb = reader_idx.get(os.path.abspath(ap), {})
        rec_state = {
            "status": "已入阅读器",
            "channel": info.get("channel", "本地导入"),
            "fmt": info.get("fmt", os.path.splitext(ap)[1].lstrip(".").upper()),
            "rel_path": os.path.relpath(ap, lib_root),
            "abs_path": os.path.abspath(ap),
            "mode": rb.get("mode") or info.get("mode", "native"),
            "book_id": rb.get("book_id", ""),
            "title_key": info.get("title_key") or _reader_nice_title(ap),
        }
        if wid in work_by_id:
            out_works[wid] = rec_state
        elif info.get("extra"):
            rec_state["extra"] = info["extra"]
            out_extra_works[wid] = rec_state

    out_archives = {}
    for lid, info in manifest.get("archives", {}).items():
        if lid not in rec_by_id:
            continue
        ap = info.get("abs_path") or os.path.join(lib_root, info.get("rel_path", ""))
        if not os.path.exists(ap):
            continue
        rb = reader_idx.get(os.path.abspath(ap), {})
        out_archives[lid] = {
            "rel_path": os.path.relpath(ap, lib_root),
            "abs_path": os.path.abspath(ap),
            "book_id": rb.get("book_id", ""),
            "title_key": info.get("title_key") or _reader_nice_title(ap),
        }

    return {"works": out_works, "extra_works": out_extra_works, "archives": out_archives}


def sync_reader_metadata(records, local_state, update_notes=True):
    """Export web/data/nobel-catalog.json and safely merge notes/titles.json & notes/shelves.json."""
    work_by_id = {w["work_id"]: w for r in records for w in r["works"]}
    rec_by_id = {r["laureate_id"]: r for r in records}

    # 1. Export structured catalog JSON (non-destructive, purely additive under web/data/)
    catalog = {
        "schema": 1,
        "count_laureates": len(records),
        "count_works": len(work_by_id),
        "laureates": records,
        "local": local_state,
    }
    _write_json_atomic(CATALOG_PATH, catalog, indent=1)

    added_titles = {}
    if update_notes:
        # 2. Safely merge notes/titles.json (never overwrites existing user entries!)
        titles = _read_json(TITLES_PATH, {})
        for wid, st in local_state.get("works", {}).items():
            w = work_by_id[wid]
            zh_label = f"{w['title_zh']}（{w['author_zh']}）"
            for key in (st.get("title_key"), w["orig_title"]):
                if key and key not in titles:
                    titles[key] = zh_label
                    added_titles[key] = zh_label
        for lid, st in local_state.get("archives", {}).items():
            rec = rec_by_id[lid]
            zh_label = f"{rec['year']} {rec['name_zh']}：诺贝尔官方档案"
            key = st.get("title_key")
            if key and key not in titles:
                titles[key] = zh_label
                added_titles[key] = zh_label
        _write_json_atomic(TITLES_PATH, titles, indent=1)

        # 3. Safely merge notes/shelves.json
        shelves = _read_json(SHELVES_PATH, {})
        merged = {k: dict(shelves.get(k, {})) if isinstance(shelves.get(k), dict) else {} for k in SHELVES_DEFAULT}
        merged["names"].setdefault("nobel", "诺贝尔文学奖典藏")
        _write_json_atomic(SHELVES_PATH, merged, indent=2)

    return {
        "catalog_path": CATALOG_PATH,
        "titles_added": len(added_titles),
        "works_local": len(local_state.get("works", {})),
        "extra_works_local": len(local_state.get("extra_works", {})),
        "archives_local": len(local_state.get("archives", {})),
    }


def ingest_local_file(src_file, rec, work_rec, nobel_dir=DEFAULT_NOBEL_DIR, copy=True, source_label="本地自有文件导入"):
    """Place a user's legitimately owned EPUB/PDF into ~/Desktop/books/nobel/<year>-<slug>/ and register it."""
    src_file = os.path.abspath(os.path.expanduser(src_file))
    if not os.path.exists(src_file):
        raise FileNotFoundError(src_file)
    ext = os.path.splitext(src_file)[1].lower()
    if ext not in (".epub", ".pdf"):
        raise ValueError(f"Unsupported format '{ext}': only .epub and .pdf are supported by bilingual-reader")
    dest_dir = os.path.join(nobel_dir, rec["folder_slug"])
    os.makedirs(dest_dir, exist_ok=True)
    safe_title = ascii_slug(work_rec["orig_title"]).replace("-", "_")[:60] or f"work_{work_rec['slot']}"
    dest_name = f"{rec['year']}_{ascii_slug(rec['name_en']).replace('-', '_')}_{safe_title}{ext}"
    dest_path = os.path.join(dest_dir, dest_name)
    if os.path.abspath(src_file) != os.path.abspath(dest_path):
        if copy:
            shutil.copy2(src_file, dest_path)
        else:
            shutil.move(src_file, dest_path)
    return record_work_file(work_rec["work_id"], dest_path, source_label=source_label, mode="native", nobel_dir=nobel_dir)
