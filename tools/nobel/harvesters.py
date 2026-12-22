# -*- coding: utf-8 -*-
"""Disk-budget-guarded multi-archive harvesters for Nobel Prize in Literature originals.

Hard guardrails:
  - Enforces minimum free disk space floor (default 5.0 GB on '/') before every download.
  - Enforces per-file size cap (default 5 MB) & prefers compact text EPUBs (no giant scans).
  - Deduplicates against already-archived works so no duplicate files waste space.
  - 100% legal public-domain & official open archives only.

Harvesters included:
  1. Gutenberg untagged originals (full 75k pg_catalog.csv.gz, strict birth-year disambiguation)
  2. Wolne Lektury Polish official API (Sienkiewicz + Reymont full EPUB collections)
  3. All 123 Nobel Official Archive A5 PDF booklets (zero residual HTML cache)
  4. Standard Ebooks English originals (verified live .epub links, deduped by normalized title)
  5. Multilingual Wikisource (images=false compact EPUBs via ws-export, validated body length)
"""
import csv
import gzip
import json
import os
import re
import shutil
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

from . import CACHE_DIR, DEFAULT_NOBEL_DIR
from .api import ascii_slug
from .archive_booklet import build_archive_booklet
from .bookshelf import (
    _INDEX_STUB_RE,
    _NON_PRIMARY_ROLE_RE,
    _match_core_work,
    _norm,
    _norm_title,
    ensure_pg_catalog,
    is_original_language,
    match_laureate_from_pg_authors,
)
from .pd_fetch import validate_epub

UA = "BilingualReaderNobelSync/1.0 (https://github.com/Ziyang-Xu/bilingual-reader; personal-offline-library)"
MIN_FREE_BYTES = int(5.0 * 1024 * 1024 * 1024)   # Hard 5.0 GiB free space floor
MAX_EPUB_BYTES = int(5.0 * 1024 * 1024)          # Hard 5.0 MiB max per text EPUB


class DiskSpaceGuardError(RuntimeError):
    """Raised when free disk space drops below the configured safety floor."""


def free_disk_bytes(path="/"):
    return shutil.disk_usage(path).free


def assert_disk_floor(path="/", min_free_bytes=MIN_FREE_BYTES):
    avail = free_disk_bytes(path)
    if avail < min_free_bytes:
        raise DiskSpaceGuardError(
            f"Aborted download: free disk space {avail / (1024**3):.2f} GiB < safety floor {min_free_bytes / (1024**3):.2f} GiB"
        )
    return avail


def _http_get_bytes(url, timeout=45, max_bytes=None):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        cl = r.headers.get("Content-Length")
        if max_bytes and cl and cl.isdigit() and int(cl) > max_bytes:
            raise ValueError(f"file too large ({int(cl) // 1024} KB > {max_bytes // 1024} KB cap)")
        data = r.read(max_bytes + 1 if max_bytes else None)
        if max_bytes and len(data) > max_bytes:
            raise ValueError(f"file exceeded size cap ({max_bytes // 1024} KB)")
        return data


def _strict_author_birth_match(rec, authors_field):
    """Extra namesake guard (e.g., reject American novelist Winston Churchill 1871-1947,
    Edward J. Russell, Caroline A. White, Alexander Morrison)."""
    entries = [x.strip() for x in (authors_field or "").split(";") if x.strip()]
    primary = [e for e in entries if not _NON_PRIMARY_ROLE_RE.search(e)]
    if not primary:
        return False
    by = str(rec.get("birth_year") or "")
    dy = str(rec.get("death_year") or "")
    rn = _norm(rec["name_en"]).replace("'", "")
    first = rn.split()[0]
    for e in primary:
        en = _norm(e).replace("'", "")
        # If Gutenberg provides a 4-digit birth year, it MUST match (±1 yr tolerance)
        years = re.findall(r"\b(1[789]\d{2}|20\d{2})\b", e)
        if years and by:
            if not any(abs(int(y) - int(by)) <= 1 for y in years[:2]):
                continue
        if dy and len(years) >= 2:
            if not any(abs(int(y) - int(dy)) <= 1 for y in years):
                continue
        # Ensure given name matches when no year present
        if not years and first not in en:
            continue
        return True
    return False


# =========================================================================
# 1. Gutenberg Untagged Originals (outside Bookshelf 705)
# =========================================================================
def list_gutenberg_untagged_originals(records, refresh_catalog=False):
    cat_path = ensure_pg_catalog(refresh=refresh_catalog)
    items = []
    with gzip.open(cat_path, "rt", encoding="utf-8", errors="replace") as f:
        for row in csv.DictReader(f):
            if row.get("Type") != "Text":
                continue
            if "Nobel Prizes in Literature" in row.get("Bookshelves", ""):
                continue
            title_raw = (row.get("Title") or "").strip()
            if _INDEX_STUB_RE.search(title_raw):
                continue
            rec, has_tr = match_laureate_from_pg_authors(row.get("Authors", ""), records)
            if not rec or has_tr:
                continue
            if not _strict_author_birth_match(rec, row.get("Authors", "")):
                continue
            pg_lang = (row.get("Language") or "").strip()
            if not is_original_language(rec, pg_lang):
                continue
            pg_id = int(row["Text#"])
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
                "title": short_title,
                "lang_iso": pg_lang,
                "is_eu_pd": rec["is_eu_pd"],
                "pd_status": "公版（欧盟/中国70年+美国）" if rec["is_eu_pd"] else "美国公版（Project Gutenberg）",
            })
    # Deduplicate core work_ids
    used = set()
    items.sort(key=lambda x: (x["year"], x["author_en"], x["pg_id"]))
    for it in items:
        if it["is_core"]:
            if it["work_id"] in used:
                it["is_core"] = False
                it["work_id"] = f"{it['year']}-{it['file_name']}-pg{it['pg_id']}"
            else:
                used.add(it["work_id"])
    return items


def harvest_gutenberg_untagged(records, out_root=DEFAULT_NOBEL_DIR, workers=4):
    items = list_gutenberg_untagged_originals(records)
    ok_list, fail_list = [], []

    def _one(it):
        assert_disk_floor()
        dest_dir = os.path.join(out_root, it["folder_slug"])
        os.makedirs(dest_dir, exist_ok=True)
        author_part = ascii_slug(it["author_en"]).replace("-", "_")
        title_part = ascii_slug(it["title"]).replace("-", "_")[:55].strip("_") or f"book_{it['pg_id']}"
        out_path = os.path.join(dest_dir, f"{it['year']}_{author_part}_{title_part}_pg{it['pg_id']}.epub")
        if os.path.exists(out_path):
            ok, info = validate_epub(out_path, min_chars=500)
            if ok:
                return it, {"ok": True, "cached": True, "path": out_path, "bytes": os.path.getsize(out_path)}
        pg_id = it["pg_id"]
        # Prefer compact no-images EPUB3 first if images edition exceeds 3 MB; try images-3 capped at MAX_EPUB_BYTES first
        urls = [
            f"https://gutenberg.pglaf.org/cache/epub/{pg_id}/pg{pg_id}-images-3.epub",
            f"https://gutenberg.pglaf.org/cache/epub/{pg_id}/pg{pg_id}-3.epub",
            f"https://gutenberg.pglaf.org/cache/epub/{pg_id}/pg{pg_id}.epub",
            f"https://www.gutenberg.org/cache/epub/{pg_id}/pg{pg_id}-3.epub",
        ]
        tmp = f"{out_path}.{os.getpid()}.{threading.get_ident()}.tmp"
        last_err = ""
        try:
            for u in urls:
                try:
                    data = _http_get_bytes(u, timeout=45, max_bytes=MAX_EPUB_BYTES)
                    with open(tmp, "wb") as f:
                        f.write(data)
                    ok, info = validate_epub(tmp, min_chars=500)
                    if ok:
                        os.replace(tmp, out_path)
                        time.sleep(0.15)
                        return it, {"ok": True, "cached": False, "path": out_path, "bytes": os.path.getsize(out_path)}
                    last_err = f"invalid epub: {info}"
                except Exception as e:
                    last_err = str(e)
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass
        return it, {"ok": False, "error": last_err}

    with ThreadPoolExecutor(max_workers=workers) as ex:
        for it, res in ex.map(_one, items):
            (ok_list if res.get("ok") else fail_list).append((it, res))
    return {"source": "gutenberg_untagged", "targeted": len(items), "ok": ok_list, "failed": fail_list}


# =========================================================================
# 2. Wolne Lektury (Polish Official Public Domain API: Sienkiewicz + Reymont)
# =========================================================================
WOLNE_AUTHORS = [
    ("575", "henryk-sienkiewicz"),
    ("594", "wladyslaw-stanislaw-reymont"),
]


def harvest_wolne_lektury(records, out_root=DEFAULT_NOBEL_DIR, workers=4):
    rec_by_id = {r["laureate_id"]: r for r in records}
    jobs = []
    used_core = set()

    for lid, author_slug in WOLNE_AUTHORS:
        rec = rec_by_id[lid]
        raw = _http_get_bytes(f"https://wolnelektury.pl/api/authors/{author_slug}/books/", timeout=30)
        books = json.loads(raw.decode("utf-8"))
        for b in books:
            slug = b.get("slug")
            title = (b.get("title") or "").strip()
            if not slug or not title:
                continue
            core_w = _match_core_work(rec, -1, title)
            if core_w and core_w["work_id"] not in used_core:
                work_id = core_w["work_id"]
                used_core.add(work_id)
                is_core = True
            else:
                work_id = f"{rec['year']}-{rec['file_name']}-wl-{slug[:36]}"
                is_core = False
            jobs.append({
                "laureate_id": lid,
                "year": rec["year"],
                "author_en": rec["name_en"],
                "author_zh": rec["name_zh"],
                "folder_slug": rec["folder_slug"],
                "slug": slug,
                "title": title,
                "work_id": work_id,
                "is_core": is_core,
                "lang_iso": "pl",
                "pd_status": "公版（欧盟/中国70年+美国）",
            })

    ok_list, fail_list = [], []

    def _one(it):
        assert_disk_floor()
        dest_dir = os.path.join(out_root, it["folder_slug"])
        os.makedirs(dest_dir, exist_ok=True)
        # Reuse existing starter filenames for quo-vadis / chlopi-jesien if present
        if it["slug"] == "quo-vadis":
            fname = "1905_Henryk_Sienkiewicz_Quo_vadis.epub"
        elif it["slug"] == "chlopi-czesc-pierwsza-jesien":
            fname = "1924_Wladyslaw_Reymont_Chlopi_Jesien.epub"
        else:
            author_part = ascii_slug(it["author_en"]).replace("-", "_")
            slug_part = ascii_slug(it["slug"]).replace("-", "_")[:55].strip("_")
            fname = f"{it['year']}_{author_part}_{slug_part}_wl.epub"
        out_path = os.path.join(dest_dir, fname)
        if os.path.exists(out_path):
            ok, info = validate_epub(out_path, min_chars=500)
            if ok:
                return it, {"ok": True, "cached": True, "path": out_path, "bytes": os.path.getsize(out_path)}
        tmp = f"{out_path}.{os.getpid()}.{threading.get_ident()}.tmp"
        try:
            meta = json.loads(_http_get_bytes(f"https://wolnelektury.pl/api/books/{urllib.parse.quote(it['slug'])}/", timeout=25).decode("utf-8"))
            epub_url = meta.get("epub")
            if not epub_url:
                return it, {"ok": False, "error": "no epub url in API"}
            data = _http_get_bytes(epub_url, timeout=45, max_bytes=MAX_EPUB_BYTES)
            with open(tmp, "wb") as f:
                f.write(data)
            ok, info = validate_epub(tmp, min_chars=500)
            if not ok:
                return it, {"ok": False, "error": f"invalid epub: {info}"}
            os.replace(tmp, out_path)
            time.sleep(0.15)
            return it, {"ok": True, "cached": False, "path": out_path, "bytes": os.path.getsize(out_path)}
        except Exception as e:
            return it, {"ok": False, "error": str(e)}
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass

    with ThreadPoolExecutor(max_workers=workers) as ex:
        for it, res in ex.map(_one, jobs):
            (ok_list if res.get("ok") else fail_list).append((it, res))
    return {"source": "wolne_lektury", "targeted": len(jobs), "ok": ok_list, "failed": fail_list}


# =========================================================================
# 3. All 123 Nobel Official Archive PDF Booklets (zero residual HTML cache)
# =========================================================================
def harvest_all_archive_booklets(records, out_root=DEFAULT_NOBEL_DIR, workers=3, progress_cb=None):
    ok_list, fail_list = [], []
    done = 0
    total = len(records)
    lock = threading.Lock()

    def _one(rec):
        assert_disk_floor()
        dest_dir = os.path.join(out_root, rec["folder_slug"])
        out_pdf = os.path.join(dest_dir, f"{rec['year']}_{rec['file_name']}_Nobel_Archive.pdf")
        if os.path.exists(out_pdf) and os.path.getsize(out_pdf) > 5000:
            return rec, {"ok": True, "cached": True, "pdf_path": out_pdf, "bytes": os.path.getsize(out_pdf)}
        try:
            info = build_archive_booklet(rec, out_root=out_root, refresh=False)
            return rec, {"ok": True, "cached": False, **info, "bytes": os.path.getsize(info["pdf_path"])}
        except Exception as e:
            return rec, {"ok": False, "error": str(e)}

    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(_one, r) for r in records]
        for fut in as_completed(futs):
            rec, res = fut.result()
            with lock:
                done += 1
                (ok_list if res.get("ok") else fail_list).append((rec, res))
                if progress_cb and (done % 20 == 0 or done == total):
                    progress_cb(done, total, len(ok_list), len(fail_list))

    # Clean up any old raw HTML cache in cache/nobel/pages to preserve SSD space
    pages_dir = os.path.join(CACHE_DIR, "pages")
    if os.path.isdir(pages_dir):
        shutil.rmtree(pages_dir, ignore_errors=True)
    return {"source": "nobel_archives", "targeted": total, "ok": ok_list, "failed": fail_list}


# =========================================================================
# 4. Standard Ebooks (English Nobel Originals not yet on disk, high-typography)
# =========================================================================
SE_ENGLISH_LAUREATES = [
    ("577", "rudyard-kipling"),
    ("596", "george-bernard-shaw"),
    ("605", "john-galsworthy"),
    ("603", "sinclair-lewis"),
    ("621", "bertrand-russell"),
    ("619", "t-s-eliot"),
    ("625", "ernest-hemingway"),
    ("620", "william-faulkner"),
    ("583", "rabindranath-tagore"),
]


def harvest_standard_ebooks(records, existing_titles_by_lid=None, out_root=DEFAULT_NOBEL_DIR, workers=3):
    """Fetch English original Standard Ebooks for Nobel laureates (skip titles already downloaded from PG
    to avoid disk duplication, while keeping unique Standard Ebooks editions like As I Lay Dying, Dodsworth,
    The Forsyte Saga, Eliot's Poetry/Essays, etc.)."""
    rec_by_id = {r["laureate_id"]: r for r in records}
    existing = existing_titles_by_lid or {}
    candidates = []

    for lid, author_slug in SE_ENGLISH_LAUREATES:
        rec = rec_by_id[lid]
        try:
            body = _http_get_bytes(f"https://standardebooks.org/ebooks/{author_slug}", timeout=20).decode("utf-8", "replace")
        except Exception:
            continue
        hrefs = sorted(set(re.findall(rf'href="(/ebooks/{re.escape(author_slug)}/[^"/#?]+)"', body)))
        for h in hrefs:
            book_slug = h.rsplit("/", 1)[-1]
            if book_slug in ("downloads", "feeds", "text"):
                continue
            pretty = book_slug.replace("-", " ").title()
            nt = _norm_title(pretty)
            # Deduplicate against already-downloaded works for this laureate (save SSD space!)
            if nt in existing.get(lid, set()):
                continue
            core_w = _match_core_work(rec, -1, pretty)
            work_id = core_w["work_id"] if core_w else f"{rec['year']}-{rec['file_name']}-se-{book_slug[:36]}"
            candidates.append({
                "laureate_id": lid,
                "year": rec["year"],
                "author_en": rec["name_en"],
                "author_zh": rec["name_zh"],
                "folder_slug": rec["folder_slug"],
                "author_slug": author_slug,
                "book_slug": book_slug,
                "page_url": f"https://standardebooks.org{h}",
                "title": pretty,
                "work_id": work_id,
                "is_core": bool(core_w),
                "lang_iso": "en",
                "pd_status": "公版（欧盟/中国70年+美国）" if rec["is_eu_pd"] else "美国公版（Standard Ebooks）",
            })

    ok_list, fail_list, skipped_in_copyright = [], [], 0

    def _one(it):
        assert_disk_floor()
        dest_dir = os.path.join(out_root, it["folder_slug"])
        os.makedirs(dest_dir, exist_ok=True)
        author_part = ascii_slug(it["author_en"]).replace("-", "_")
        slug_part = ascii_slug(it["book_slug"]).replace("-", "_")[:55].strip("_")
        out_path = os.path.join(dest_dir, f"{it['year']}_{author_part}_{slug_part}_se.epub")
        if os.path.exists(out_path):
            ok, _ = validate_epub(out_path, min_chars=500)
            if ok:
                return it, {"ok": True, "cached": True, "path": out_path, "bytes": os.path.getsize(out_path)}
        tmp = f"{out_path}.{os.getpid()}.{threading.get_ident()}.tmp"
        try:
            page = _http_get_bytes(it["page_url"], timeout=20).decode("utf-8", "replace")
            # Find standard compatible .epub (not .kepub.epub, not _advanced.epub)
            m = re.search(r'href="(/ebooks/[^"]+/downloads/[^"]+[^d]\.epub)"', page)
            epubs = re.findall(r'href="(/ebooks/[^"]+/downloads/[^"]+\.epub)"', page)
            compat = [u for u in epubs if not u.endswith((".kepub.epub", "_advanced.epub"))]
            if not compat:
                return it, {"ok": False, "skipped_copyright": True, "error": "no public EPUB download on page"}
            dl_url = "https://standardebooks.org" + compat[0]
            data = _http_get_bytes(dl_url, timeout=45, max_bytes=MAX_EPUB_BYTES)
            with open(tmp, "wb") as f:
                f.write(data)
            ok, info = validate_epub(tmp, min_chars=500)
            if not ok:
                return it, {"ok": False, "error": f"invalid epub: {info}"}
            os.replace(tmp, out_path)
            time.sleep(0.25)
            return it, {"ok": True, "cached": False, "path": out_path, "bytes": os.path.getsize(out_path)}
        except Exception as e:
            return it, {"ok": False, "error": str(e)}
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass

    with ThreadPoolExecutor(max_workers=workers) as ex:
        for it, res in ex.map(_one, candidates):
            if res.get("ok"):
                ok_list.append((it, res))
            elif res.get("skipped_copyright"):
                skipped_in_copyright += 1
            else:
                fail_list.append((it, res))
    return {
        "source": "standard_ebooks",
        "targeted": len(candidates),
        "skipped_no_epub": skipped_in_copyright,
        "ok": ok_list,
        "failed": fail_list,
    }


# =========================================================================
# 5. Multilingual Wikisource (images=false compact EPUBs for missing PD gaps!)
# =========================================================================
# Curated verified-gap original works across FR / RU / BN / IT / ES / DE / SV / NO / DA
WIKISOURCE_RECIPES = [
    # 1901 Sully Prudhomme (fr)
    ("569", "1901-prudhomme-01", "fr", "Œuvres de Sully Prudhomme/Poésies 1865-1866", "Stances et poèmes", "fr"),
    ("569", "1901-prudhomme-02", "fr", "Les Solitudes", "Les Solitudes", "fr"),
    # 1903 Bjørnstjerne Bjørnson (no)
    ("572", "1903-bjornson-01", "no", "Synnøve Solbakken", "Synnøve Solbakken", "nb"),
    ("572", "1903-bjornson-02", "no", "Arne", "Arne", "nb"),
    # 1904 Frédéric Mistral (fr/oc)
    ("573", "1904-mistral-01", "fr", "Mireille", "Mirèio (Mireille)", "oc"),
    # 1906 Giosuè Carducci (it)
    ("576", "1906-carducci-01", "it", "Odi barbare", "Odi barbare", "it"),
    ("576", "1906-carducci-02", "it", "Rime nuove", "Rime nuove", "it"),
    ("576", "1906-carducci-03", "it", "Giambi ed epodi", "Giambi ed epodi", "it"),
    # 1909 Selma Lagerlöf (sv) - compact images=false
    ("579", "1909-lagerlof-01", "sv", "Gösta Berlings saga", "Gösta Berlings saga", "sv"),
    ("579", "1909-lagerlof-02", "sv", "Nils Holgerssons underbara resa genom Sverige", "Nils Holgerssons underbara resa genom Sverige", "sv"),
    ("579", "1909-lagerlof-03", "sv", "Jerusalem", "Jerusalem", "sv"),
    # 1913 Rabindranath Tagore (bn - Bengali originals!)
    ("583", "1913-tagore-bn-gitanjali", "bn", "গীতাঞ্জলি", "গীতাঞ্জলি (Gitanjali)", "bn"),
    ("583", "1913-tagore-03", "bn", "গোরা", "গোরা (Gora)", "bn"),
    # 1916 Verner von Heidenstam (sv)
    ("585", "1916-heidenstam-02", "sv", "Vallfart och vandringsår", "Vallfart och vandringsår", "sv"),
    # 1917 Henrik Pontoppidan (da)
    ("587", "1917-pontoppidan-01", "da", "Lykke-Per", "Lykke-Per", "da"),
    # 1926 Grazia Deledda (it)
    ("597", "1926-deledda-01", "it", "Canne al vento", "Canne al vento", "it"),
    ("597", "1926-deledda-02", "it", "Elias Portolu", "Elias Portolu", "it"),
    ("597", "1926-deledda-03", "it", "La madre (Deledda)", "La madre", "it"),
    # 1927 Henri Bergson (fr)
    ("600", "1927-bergson-01", "fr", "L’Évolution créatrice", "L'Évolution créatrice", "fr"),
    ("600", "1927-bergson-02", "fr", "Essai sur les données immédiates de la conscience", "Essai sur les données immédiates de la conscience", "fr"),
    ("600", "1927-bergson-03", "fr", "Matière et mémoire", "Matière et mémoire", "fr"),
    ("600", "1927-bergson-ws-rire", "fr", "Le Rire", "Le Rire", "fr"),
    # 1931 Erik Axel Karlfeldt (sv)
    ("604", "1931-karlfeldt-02", "sv", "Erik Axel Karlfeldts dikter/Flora och Pomona", "Flora och Pomona", "sv"),
    # 1933 Ivan Bunin (ru)
    ("606", "1933-bunin-03", "ru", "Деревня (Бунин)", "Деревня", "ru"),
    ("606", "1933-bunin-ws-sanfrancisco", "ru", "Господин из Сан-Франциско (Бунин)", "Господин из Сан-Франциско", "ru"),
    ("606", "1933-bunin-ws-antonovskie", "ru", "Антоновские яблоки (Бунин)", "Антоновские яблоки", "ru"),
    ("606", "1933-bunin-ws-sukh", "ru", "Суходол (Бунин)", "Суходол", "ru"),
    # 1934 Luigi Pirandello (it)
    ("607", "1934-pirandello-03", "it", "Uno, nessuno e centomila", "Uno, nessuno e centomila", "it"),
]


def _resolve_wikisource_batch(lang_sub, title_hints):
    """Batch-verify exact existing page titles on <lang_sub>.wikisource.org in ONE polite API call."""
    if not title_hints:
        return {}
    u = f"https://{lang_sub}.wikisource.org/w/api.php?" + urllib.parse.urlencode({
        "action": "query", "titles": "|".join(title_hints), "redirects": 1, "format": "json"
    })
    for attempt in range(3):
        try:
            d = json.loads(_http_get_bytes(u, timeout=20).decode("utf-8"))
            break
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 2:
                time.sleep(3.0 * (attempt + 1))
                continue
            return {}
        except Exception:
            return {}
    q = d.get("query", {})
    norm_map = {n["from"]: n["to"] for n in q.get("normalized", [])}
    redir_map = {r["from"]: r["to"] for r in q.get("redirects", [])}
    existing = {p["title"] for pid, p in q.get("pages", {}).items() if int(pid) > 0 and p.get("title")}
    resolved = {}
    for h in title_hints:
        cur = norm_map.get(h, h)
        cur = redir_map.get(cur, cur)
        if cur in existing:
            resolved[h] = cur
    return resolved


def harvest_wikisource_gaps(records, out_root=DEFAULT_NOBEL_DIR, workers=1):
    """Export compact (images=false) EPUBs from multilingual Wikisource for verified PD gaps."""
    rec_by_id = {r["laureate_id"]: r for r in records}
    core_wids = {w["work_id"] for r in records for w in r["works"]}
    ok_list, fail_list = [], []

    # 1. Batch-resolve titles once per language subdomain (avoids Wikimedia 429 rate-limit!)
    by_lang = {}
    for spec in WIKISOURCE_RECIPES:
        by_lang.setdefault(spec[2], []).append(spec[3])
    resolved_all = {}
    for ws_lang, hints in by_lang.items():
        resolved_all[ws_lang] = _resolve_wikisource_batch(ws_lang, hints)
        time.sleep(0.8)

    # 2. Polite sequential export via ws-export (images=false keeps files < 500 KB!)
    for spec in WIKISOURCE_RECIPES:
        lid, work_id, ws_lang, ws_hint, display_title, lang_iso = spec
        rec = rec_by_id[lid]
        assert_disk_floor()
        dest_dir = os.path.join(out_root, rec["folder_slug"])
        os.makedirs(dest_dir, exist_ok=True)
        author_part = ascii_slug(rec["name_en"]).replace("-", "_")
        slug_try = ascii_slug(display_title).replace("-", "_")[:50].strip("_")
        title_part = work_id.replace("-", "_") if (not slug_try or slug_try == "unknown") else slug_try
        out_path = os.path.join(dest_dir, f"{rec['year']}_{author_part}_{title_part}_ws.epub")
        it = {
            "laureate_id": lid,
            "year": rec["year"],
            "author_en": rec["name_en"],
            "author_zh": rec["name_zh"],
            "folder_slug": rec["folder_slug"],
            "work_id": work_id,
            "is_core": work_id in core_wids,
            "title": display_title,
            "lang_iso": lang_iso,
            "ws_lang": ws_lang,
            "ws_page": ws_hint,
            "pd_status": "公版（欧盟/中国70年+美国）",
        }
        if os.path.exists(out_path):
            ok, info = validate_epub(out_path, min_chars=4000)
            if ok:
                ok_list.append((it, {"ok": True, "cached": True, "path": out_path, "bytes": os.path.getsize(out_path), "chars": info.get("chars", 0)}))
                continue
        exact = resolved_all.get(ws_lang, {}).get(ws_hint)
        if not exact:
            fail_list.append((it, {"ok": False, "error": f"page not found on {ws_lang}.wikisource: {ws_hint}"}))
            continue
        it["ws_page"] = exact
        tmp = f"{out_path}.{os.getpid()}.tmp"
        qs = urllib.parse.urlencode({"lang": ws_lang, "format": "epub", "page": exact, "images": "false"})
        url = f"https://ws-export.wmcloud.org/?{qs}"
        last_err = ""
        success = False
        try:
            for attempt in range(3):
                try:
                    data = _http_get_bytes(url, timeout=90, max_bytes=MAX_EPUB_BYTES)
                    with open(tmp, "wb") as f:
                        f.write(data)
                    ok, info = validate_epub(tmp, min_chars=4000)
                    if ok:
                        os.replace(tmp, out_path)
                        ok_list.append((it, {"ok": True, "cached": False, "path": out_path, "bytes": os.path.getsize(out_path), "chars": info.get("chars", 0)}))
                        success = True
                        break
                    last_err = f"rejected ({info}) for {ws_lang}:{exact}"
                    break
                except urllib.error.HTTPError as e:
                    last_err = f"HTTP {e.code} on {ws_lang}:{exact}"
                    if e.code in (429, 502, 503, 504) and attempt < 2:
                        time.sleep(3.0 * (attempt + 1))
                        continue
                    break
                except Exception as e:
                    last_err = str(e)
                    if attempt < 2:
                        time.sleep(2.0)
                        continue
                    break
            if not success:
                fail_list.append((it, {"ok": False, "error": last_err}))
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass
        time.sleep(1.2)
    return {"source": "wikisource_gaps", "targeted": len(WIKISOURCE_RECIPES), "ok": ok_list, "failed": fail_list}
