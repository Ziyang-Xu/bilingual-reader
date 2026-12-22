# -*- coding: utf-8 -*-
"""Project Gutenberg Bookshelf 705 ('Nobel Prizes in Literature') catalog parser & polite downloader.

Uses Gutenberg's official compressed catalog (pg_catalog.csv.gz) for exact language/author
metadata, filters strictly to Nobel laureates' original-language texts (excluding translations,
audio recordings, anthologies, and index-only meta pages), downloads politely from official
static cache mirrors with resumability and EPUB validation, and maps each book into
~/Desktop/books/nobel/<year>-<Author-Slug>/.
"""
import csv
import gzip
import json
import os
import re
import threading
import time
import unicodedata
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

from . import CACHE_DIR, DEFAULT_NOBEL_DIR
from .api import ascii_slug
from .data import VERIFIED_PD_RECIPES
from .pd_fetch import validate_epub

UA = "BilingualReaderNobelSync/1.0 (local personal library; polite bookshelf sync)"
PG_CATALOG_URL = "https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv.gz"
PG_CATALOG_CACHE = os.path.join(CACHE_DIR, "pg_catalog.csv.gz")

_TRANSLIT = str.maketrans({
    "ø": "o", "Ø": "O", "æ": "ae", "Æ": "AE", "œ": "oe", "Œ": "OE",
    "ł": "l", "Ł": "L", "ß": "ss", "ð": "d", "Ð": "D", "þ": "th", "Þ": "TH",
})

_NON_PRIMARY_ROLE_RE = re.compile(
    r"\[(Translator|Editor|Illustrator|Author of introduction|Commentator|Contributor|Compiler|Adaptor|Adapter|Abridger)\]",
    re.I,
)
_INDEX_STUB_RE = re.compile(r"\bindex of the project gutenberg works of\b", re.I)


def _norm(s):
    return unicodedata.normalize("NFKD", (s or "").translate(_TRANSLIT)).encode("ascii", "ignore").decode("ascii").lower()


def _norm_title(s):
    t = _norm(s)
    # Take main title before newline or subtitle colon if helpful
    t = re.sub(r"[^a-z0-9]+", " ", t).strip()
    return t


def ensure_pg_catalog(refresh=False):
    os.makedirs(CACHE_DIR, exist_ok=True)
    if not refresh and os.path.exists(PG_CATALOG_CACHE) and os.path.getsize(PG_CATALOG_CACHE) > 500_000:
        return PG_CATALOG_CACHE
    req = urllib.request.Request(PG_CATALOG_URL, headers={"User-Agent": UA})
    tmp = f"{PG_CATALOG_CACHE}.{os.getpid()}.tmp"
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, PG_CATALOG_CACHE)
    return PG_CATALOG_CACHE


def match_laureate_from_pg_authors(authors_field, records):
    """Match a Gutenberg Authors string to a Nobel laureate record (primary author only).

    Returns (laureate_rec_or_None, has_translator_bool).
    """
    if not authors_field or not authors_field.strip():
        return None, False
    entries = [x.strip() for x in authors_field.split(";") if x.strip()]
    primary = [e for e in entries if not _NON_PRIMARY_ROLE_RE.search(e)]
    if not primary:
        return None, True
    has_translator = any("[Translator]" in e for e in entries)

    for e in primary:
        en = _norm(e).replace("'", "")
        for r in records:
            lid = r["laureate_id"]
            if lid == "569":  # Sully Prudhomme
                if "sully prudhomme" in en or "prudhomme, sully" in en:
                    return r, has_translator
                continue
            if lid == "574":  # Echegaray
                if "echegaray" in en:
                    return r, has_translator
                continue
            if lid == "609":  # Roger Martin du Gard
                if "martin du gard" in en:
                    return r, has_translator
                continue
            if lid == "596":  # George Bernard Shaw
                if en.startswith("shaw, bernard") or en.startswith("shaw, george bernard"):
                    return r, has_translator
                continue
            if lid == "593":  # W. B. Yeats
                if en.startswith("yeats, w.") or en.startswith("yeats, william"):
                    return r, has_translator
                continue
            if lid == "619":  # T. S. Eliot
                if en.startswith("eliot, t.") or en.startswith("eliot, thomas stearns"):
                    return r, has_translator
                continue
            if lid == "608":  # Eugene O'Neill
                if "oneill, eugene" in en:
                    return r, has_translator
                continue
            if lid == "610":  # Pearl S. Buck
                if en.startswith("buck, pearl"):
                    return r, has_translator
                continue
            if lid == "585":  # Verner von Heidenstam
                if "heidenstam" in en:
                    return r, has_translator
                continue
            if lid == "590":  # Anatole France
                if en.startswith("france, anatole"):
                    return r, has_translator
                continue
            if lid == "602":  # Thomas Mann
                if en.startswith("mann, thomas"):
                    return r, has_translator
                continue
            if lid == "572":  # Bjørnstjerne Bjørnson
                if en.startswith("bjornson, bjornstjerne"):
                    return r, has_translator
                continue
            rn = _norm(r["name_en"]).replace("'", "")
            parts = rn.split()
            last = parts[-1]
            by = str(r.get("birth_year") or "")
            if en.startswith(last + ",") and (parts[0] in en or (by and by in en)):
                return r, has_translator
    return None, has_translator


def is_original_language(rec, pg_lang):
    """Return True if Gutenberg's Language field matches the laureate's own writing language(s)."""
    origs = {x.strip().lower()[:2] for x in rec["lang_iso"].split(";")}
    if "nb" in origs or "nn" in origs:
        origs.add("no")
    # Frédéric Mistral wrote memoirs (Mes Origines) in French as well as Provençal/Occitan
    if rec["laureate_id"] == "573":
        origs.add("fr")
    pg_langs = {x.strip().lower()[:2] for x in (pg_lang or "").split(";") if x.strip()}
    return bool(origs & pg_langs)


def _match_core_work(rec, pg_id, pg_title):
    """If this PG book matches one of the laureate's 3 curated core works, return that work dict."""
    # 1. Exact verified recipe pg_id match
    for w in rec["works"]:
        recipe = VERIFIED_PD_RECIPES.get(w["work_id"])
        if recipe and recipe.get("source") == "gutenberg" and recipe.get("pg_id") == pg_id:
            return w
    # 2. Clean normalized title match (avoid matching partial commentary/selections)
    nt = _norm_title(pg_title.splitlines()[0])
    nt_main = _norm_title(pg_title.splitlines()[0].split(":")[0])
    for w in rec["works"]:
        wt = _norm_title(w["orig_title"])
        wt_en = _norm_title(w["title_en"])
        if not wt:
            continue
        if nt == wt or nt_main == wt or (wt_en and (nt == wt_en or nt_main == wt_en)):
            return w
        # Handle two-volume PG splits like "Markens grøde, Første del" -> leave as extra unless exact
    return None


def list_bookshelf_705_originals(records, refresh_catalog=False, eu_pd_only=False):
    """Parse pg_catalog.csv.gz and return structured original-language Nobel entries + skip stats."""
    cat_path = ensure_pg_catalog(refresh=refresh_catalog)
    items = []
    skipped = {
        "sound": 0,
        "index_stub": 0,
        "non_laureate_or_anthology": 0,
        "translated": 0,
        "us_only_filtered": 0,
    }
    with gzip.open(cat_path, "rt", encoding="utf-8", errors="replace") as f:
        for row in csv.DictReader(f):
            if "Nobel Prizes in Literature" not in row.get("Bookshelves", ""):
                continue
            if row.get("Type") != "Text":
                skipped["sound"] += 1
                continue
            title_raw = (row.get("Title") or "").strip()
            if _INDEX_STUB_RE.search(title_raw):
                skipped["index_stub"] += 1
                continue
            rec, has_tr = match_laureate_from_pg_authors(row.get("Authors", ""), records)
            if not rec:
                skipped["non_laureate_or_anthology"] += 1
                continue
            pg_lang = (row.get("Language") or "").strip()
            if has_tr or not is_original_language(rec, pg_lang):
                skipped["translated"] += 1
                continue
            if eu_pd_only and not rec["is_eu_pd"]:
                skipped["us_only_filtered"] += 1
                continue
            pg_id = int(row["Text#"])
            clean_title = re.sub(r"\s+", " ", title_raw).strip()
            # Short display title (first line)
            short_title = re.sub(r"\s+", " ", title_raw.splitlines()[0]).strip()
            core_w = _match_core_work(rec, pg_id, title_raw)
            work_id = core_w["work_id"] if core_w else f"{rec['year']}-{rec['file_name']}-pg{pg_id}"
            items.append({
                "pg_id": pg_id,
                "laureate_id": rec["laureate_id"],
                "year": rec["year"],
                "author_en": rec["name_en"],
                "author_zh": rec["name_zh"],
                "folder_slug": rec["folder_slug"],
                "file_name": rec["file_name"],
                "work_id": work_id,
                "is_core": bool(core_w),
                "core_title_zh": core_w["title_zh"] if core_w else "",
                "title": short_title,
                "title_full": clean_title,
                "lang_iso": pg_lang,
                "subjects": (row.get("Subjects") or "").strip(),
                "issued": (row.get("Issued") or "").strip(),
                "is_eu_pd": rec["is_eu_pd"],
                "pd_status": "公版（欧盟/中国70年+美国）" if rec["is_eu_pd"] else "美国公版（Project Gutenberg）",
            })

    items.sort(key=lambda x: (x["year"], x["author_en"], 0 if x["is_core"] else 1, x["pg_id"]))
    # Ensure each core work_id is claimed at most once (prefer verified recipe pg_id, else lowest pg_id);
    # secondary Gutenberg editions of the same title keep unique pg-based work_ids so nothing overwrites.
    verified_pg_for_wid = {
        wid: r["pg_id"] for wid, r in VERIFIED_PD_RECIPES.items() if r.get("source") == "gutenberg"
    }
    used_core = set()
    # First pass: let exact verified recipe pg_ids claim their core work_id
    for it in items:
        if it["is_core"] and verified_pg_for_wid.get(it["work_id"]) == it["pg_id"]:
            used_core.add(it["work_id"])
    # Second pass: assign remaining core matches or demote duplicates to unique pg work_id
    for it in items:
        if not it["is_core"]:
            continue
        if verified_pg_for_wid.get(it["work_id"]) == it["pg_id"]:
            continue
        if it["work_id"] in used_core:
            it["is_core"] = False
            it["core_title_zh"] = ""
            it["work_id"] = f"{it['year']}-{it['file_name']}-pg{it['pg_id']}"
        else:
            used_core.add(it["work_id"])
    return items, skipped


def _dest_filename(item):
    # If this exact pg_id matches one of our verified starter recipes, reuse that exact filename
    recipe = VERIFIED_PD_RECIPES.get(item["work_id"])
    if recipe and recipe.get("source") == "gutenberg" and recipe.get("pg_id") == item["pg_id"]:
        return recipe["filename"]
    author_part = ascii_slug(item["author_en"]).replace("-", "_")
    title_part = ascii_slug(item["title"]).replace("-", "_")[:55].strip("_") or f"book_{item['pg_id']}"
    return f"{item['year']}_{author_part}_{title_part}_pg{item['pg_id']}.epub"


def _download_one_pg_epub(item, out_root=DEFAULT_NOBEL_DIR, force=False):
    dest_dir = os.path.join(out_root, item["folder_slug"])
    os.makedirs(dest_dir, exist_ok=True)
    fname = _dest_filename(item)
    out_path = os.path.join(dest_dir, fname)

    if not force and os.path.exists(out_path):
        ok, info = validate_epub(out_path, min_chars=500)
        if ok:
            return {
                "ok": True,
                "cached": True,
                "path": out_path,
                "bytes": os.path.getsize(out_path),
                "chars": info.get("chars", 0),
                "epub_lang": info.get("lang", ""),
                "epub_title": info.get("title", ""),
            }

    pg_id = item["pg_id"]
    # Official static cache mirror first (PGLAF), then main cache fallback
    urls = [
        f"https://gutenberg.pglaf.org/cache/epub/{pg_id}/pg{pg_id}-images-3.epub",
        f"https://gutenberg.pglaf.org/cache/epub/{pg_id}/pg{pg_id}-images.epub",
        f"https://gutenberg.pglaf.org/cache/epub/{pg_id}/pg{pg_id}.epub",
        f"https://www.gutenberg.org/cache/epub/{pg_id}/pg{pg_id}-images-3.epub",
        f"https://www.gutenberg.org/cache/epub/{pg_id}/pg{pg_id}-images.epub",
    ]
    tmp = f"{out_path}.{os.getpid()}.{threading.get_ident()}.tmp"
    last_err = "no mirror succeeded"
    try:
        for url in urls:
            for attempt in range(3):
                try:
                    req = urllib.request.Request(url, headers={"User-Agent": UA})
                    with urllib.request.urlopen(req, timeout=45) as r:
                        data = r.read()
                    with open(tmp, "wb") as f:
                        f.write(data)
                    ok, info = validate_epub(tmp, min_chars=500)
                    if ok:
                        os.replace(tmp, out_path)
                        return {
                            "ok": True,
                            "cached": False,
                            "path": out_path,
                            "bytes": os.path.getsize(out_path),
                            "chars": info.get("chars", 0),
                            "epub_lang": info.get("lang", ""),
                            "epub_title": info.get("title", ""),
                            "url": url,
                        }
                    last_err = f"invalid epub ({info}) from {url}"
                    break  # try next variant
                except urllib.error.HTTPError as e:
                    last_err = f"HTTP {e.code} on {url}"
                    if e.code == 404:
                        break  # variant not present, try next URL
                    if e.code in (429, 500, 502, 503, 504):
                        time.sleep(1.5 * (attempt + 1))
                        continue
                    break
                except Exception as e:
                    last_err = f"{type(e).__name__}: {e}"
                    time.sleep(1.0 * (attempt + 1))
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass
    return {"ok": False, "error": last_err, "pg_id": pg_id, "title": item["title"]}


def download_bookshelf_705(
    records,
    out_root=DEFAULT_NOBEL_DIR,
    eu_pd_only=False,
    workers=4,
    limit=0,
    refresh_catalog=False,
    force=False,
    progress_cb=None,
):
    """Download all matched original-language Bookshelf 705 EPUBs politely & resumable."""
    items, skipped = list_bookshelf_705_originals(records, refresh_catalog=refresh_catalog, eu_pd_only=eu_pd_only)
    if limit and limit > 0:
        items = items[:limit]

    ok_items = []
    failed_items = []
    total = len(items)
    done_count = 0
    cached_count = 0
    lock = threading.Lock()

    def _run_one(it):
        res = _download_one_pg_epub(it, out_root=out_root, force=force)
        if not res.get("cached"):
            time.sleep(0.15)  # polite pacing on network fetches
        return it, res

    with ThreadPoolExecutor(max_workers=max(1, min(workers, 6))) as ex:
        futs = [ex.submit(_run_one, it) for it in items]
        for fut in as_completed(futs):
            it, res = fut.result()
            with lock:
                done_count += 1
                if res.get("ok"):
                    if res.get("cached"):
                        cached_count += 1
                    ok_items.append((it, res))
                else:
                    failed_items.append((it, res))
                if progress_cb and (done_count % 25 == 0 or done_count == total):
                    progress_cb(done_count, total, len(ok_items), cached_count, len(failed_items))

    ok_items.sort(key=lambda pair: (pair[0]["year"], pair[0]["author_en"], pair[0]["pg_id"]))
    return {
        "total_targeted": total,
        "ok": ok_items,
        "failed": failed_items,
        "cached": cached_count,
        "skipped_catalog": skipped,
    }
