# -*- coding: utf-8 -*-
"""100% legal Public Domain original-language ebook fetcher for Nobel laureates.

Strict copyright guardrail:
  - By default ONLY permits authors deceased <= 1955 (EU/China life+70 public domain in 2026).
  - With allow_us_pd=True, also permits works first published <= 1930 (US public domain).
  - Refuses in-copyright works and never touches unauthorized shadow libraries.

Supported legal repositories:
  1. Project Gutenberg (OPDS search + EPUB3/EPUB download with language verification)
  2. Wolne Lektury (Polish official public-domain API)
  3. Multilingual Wikisource (ws-export EPUB)
"""
import json
import os
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

from . import DEFAULT_NOBEL_DIR, EU_CN_PD_DEATH_YEAR, US_PD_PUB_YEAR, cloud

UA = "BilingualReaderNobelSync/1.0 (local personal library; public-domain-only)"


def verify_pd_allowed(laureate_rec, work_rec, allow_us_pd=False):
    """Hard legal guardrail before any download attempt."""
    death_yr = laureate_rec.get("death_year")
    pub_yr = work_rec.get("first_pub_year")
    if death_yr and int(death_yr) <= EU_CN_PD_DEATH_YEAR:
        return True, f"EU/CN 70y PD (died {death_yr})"
    if allow_us_pd and pub_yr and int(pub_yr) <= US_PD_PUB_YEAR:
        return True, f"US PD (published {pub_yr})"
    raise PermissionError(
        f"Refused download for {work_rec['work_id']} ({work_rec['orig_title']}): "
        f"not verified public domain (death_year={death_yr}, first_pub_year={pub_yr}). "
        f"Please acquire legitimately and use `cli.py ingest`."
    )


def _download_bytes(url, timeout=45):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def validate_epub(path, min_chars=8000):
    """Verify file is a valid EPUB archive with container.xml and substantial body text."""
    if not os.path.exists(path) or os.path.getsize(path) < 4096:
        return False, "file too small"
    if cloud.is_dataless(path):                   # (a stub in the cloud, put there when it was valid: not downloaded to be looked at again)
        return True, {"title": "", "lang": "", "cloud": True}
    try:
        with zipfile.ZipFile(path) as z:
            names = set(z.namelist())
            if "META-INF/container.xml" not in names:
                return False, "missing META-INF/container.xml"
            # Read OPF metadata (dc:title, dc:language)
            cxml = ET.fromstring(z.read("META-INF/container.xml"))
            rf = cxml.find(".//{*}rootfile")
            if rf is None:
                return False, "missing rootfile"
            opf_path = rf.get("full-path")
            opf = ET.fromstring(z.read(opf_path))
            lang = opf.findtext(".//{http://purl.org/dc/elements/1.1/}language") or ""
            title = opf.findtext(".//{http://purl.org/dc/elements/1.1/}title") or ""
            chars = 0
            for n in names:
                if n.endswith((".xhtml", ".html", ".htm")):
                    raw = z.read(n).decode("utf-8", "replace")
                    txt = re.sub(r"<[^>]+>", " ", raw)
                    chars += len(re.sub(r"\s+", " ", txt).strip())
            if min_chars and chars < min_chars:
                return False, f"body text too short ({chars} chars < {min_chars}; likely index/stub page)"
            return True, {"lang": lang.strip(), "title": title.strip(), "chars": chars}
    except Exception as e:
        return False, str(e)


def _lang_matches(expected_iso, epub_lang):
    if not expected_iso or not epub_lang:
        return True
    exp = expected_iso.split(";")[0].strip().lower()[:2]
    got = epub_lang.strip().lower()[:2]
    # Norwegian nb/nn/no compatibility
    if exp in ("nb", "nn", "no") and got in ("nb", "nn", "no"):
        return True
    return exp == got


def search_gutenberg_opds(query, expected_lang=None):
    """Search Project Gutenberg OPDS catalog and return candidate (pg_id, title, author) tuples."""
    url = "https://www.gutenberg.org/ebooks/search.opds/?query=" + urllib.parse.quote_plus(query)
    raw = _download_bytes(url, timeout=25)
    root = ET.fromstring(raw)
    ns = {"a": "http://www.w3.org/2005/Atom", "dc": "http://purl.org/dc/terms/"}
    hits = []
    for entry in root.findall("a:entry", ns):
        eid = entry.findtext("a:id", "", ns)
        m = re.search(r"/ebooks/(\d+)", eid)
        if not m:
            continue
        pg_id = int(m.group(1))
        title = (entry.findtext("a:title", "", ns) or "").strip()
        author = (entry.findtext("a:author/a:name", "", ns) or "").strip()
        hits.append({"pg_id": pg_id, "title": title, "author": author})
    return hits


def fetch_gutenberg_epub(pg_id, out_path, expected_lang=None):
    """Download a verified EPUB from Project Gutenberg by numeric ebook ID."""
    urls = [
        f"https://www.gutenberg.org/ebooks/{pg_id}.epub3.images",
        f"https://www.gutenberg.org/ebooks/{pg_id}.epub.noimages",
        f"https://www.gutenberg.org/cache/epub/{pg_id}/pg{pg_id}-images.epub",
    ]
    last_err = None
    tmp = f"{out_path}.{os.getpid()}.tmp"
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    for url in urls:
        try:
            data = _download_bytes(url, timeout=45)
            with open(tmp, "wb") as f:
                f.write(data)
            ok, info = validate_epub(tmp)
            if not ok:
                last_err = f"invalid epub from {url}: {info}"
                continue
            if expected_lang and not _lang_matches(expected_lang, info.get("lang", "")):
                last_err = f"language mismatch for pg#{pg_id}: expected {expected_lang}, got {info.get('lang')}"
                os.remove(tmp)
                raise ValueError(last_err)
            os.replace(tmp, out_path)
            return {
                "path": out_path,
                "source": f"Project Gutenberg (#{pg_id})",
                "source_url": f"https://www.gutenberg.org/ebooks/{pg_id}",
                "epub_title": info.get("title", ""),
                "epub_lang": info.get("lang", ""),
                "bytes": os.path.getsize(out_path),
            }
        except ValueError:
            raise
        except Exception as e:
            last_err = str(e)
            if os.path.exists(tmp):
                os.remove(tmp)
    raise RuntimeError(f"Failed to fetch Gutenberg #{pg_id}: {last_err}")


def fetch_wolnelektury_epub(slug, out_path, expected_lang="pl"):
    """Download an official Polish public-domain EPUB via Wolne Lektury API."""
    api_url = f"https://wolnelektury.pl/api/books/{urllib.parse.quote(slug)}/"
    meta = json.loads(_download_bytes(api_url, timeout=25).decode("utf-8"))
    epub_url = meta.get("epub")
    if not epub_url:
        raise RuntimeError(f"Wolne Lektury slug '{slug}' has no EPUB url")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    tmp = f"{out_path}.{os.getpid()}.tmp"
    try:
        data = _download_bytes(epub_url, timeout=45)
        with open(tmp, "wb") as f:
            f.write(data)
        ok, info = validate_epub(tmp)
        if not ok:
            raise RuntimeError(f"invalid epub from Wolne Lektury '{slug}': {info}")
        if expected_lang and not _lang_matches(expected_lang, info.get("lang", "")):
            raise ValueError(f"language mismatch for Wolne Lektury '{slug}': expected {expected_lang}, got {info.get('lang')}")
        os.replace(tmp, out_path)
        return {
            "path": out_path,
            "source": f"Wolne Lektury ({slug})",
            "source_url": meta.get("url") or f"https://wolnelektury.pl/katalog/lektura/{slug}/",
            "epub_title": info.get("title", ""),
            "epub_lang": info.get("lang", ""),
            "bytes": os.path.getsize(out_path),
        }
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


def fetch_wikisource_epub(lang_sub, page_title, out_path, expected_lang=None):
    """Export a public-domain text directly from multilingual Wikisource as EPUB via ws-export."""
    qs = urllib.parse.urlencode({"lang": lang_sub, "format": "epub", "page": page_title})
    url = f"https://ws-export.wmcloud.org/?{qs}"
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    tmp = f"{out_path}.{os.getpid()}.tmp"
    try:
        data = _download_bytes(url, timeout=60)
        with open(tmp, "wb") as f:
            f.write(data)
        ok, info = validate_epub(tmp)
        if not ok:
            raise RuntimeError(f"invalid epub from Wikisource {lang_sub}:{page_title}: {info}")
        if expected_lang and not _lang_matches(expected_lang, info.get("lang", "")):
            raise ValueError(f"language mismatch for Wikisource {lang_sub}:{page_title}: expected {expected_lang}, got {info.get('lang')}")
        os.replace(tmp, out_path)
        return {
            "path": out_path,
            "source": f"Wikisource ({lang_sub})",
            "source_url": f"https://{lang_sub}.wikisource.org/wiki/{urllib.parse.quote(page_title)}",
            "epub_title": info.get("title", ""),
            "epub_lang": info.get("lang", ""),
            "bytes": os.path.getsize(out_path),
        }
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


def _recipe_source_label(recipe):
    src = recipe["source"]
    if src == "gutenberg":
        return f"Project Gutenberg (#{recipe['pg_id']})"
    if src == "wolnelektury":
        return f"Wolne Lektury ({recipe['slug']})"
    if src == "wikisource":
        return f"Wikisource ({recipe['ws_lang']})"
    return src


def fetch_pd_work(laureate_rec, work_rec, recipe, out_root=DEFAULT_NOBEL_DIR, allow_us_pd=False, force=False):
    """Guardrail-checked download of one public-domain original-language work."""
    verify_pd_allowed(laureate_rec, work_rec, allow_us_pd=allow_us_pd)
    dest_dir = os.path.join(out_root, laureate_rec["folder_slug"])
    out_path = os.path.join(dest_dir, recipe["filename"])
    if not force and os.path.exists(out_path):
        ok, info = validate_epub(out_path)
        if ok:
            return {
                "path": out_path,
                "source": _recipe_source_label(recipe),
                "epub_title": info.get("title", ""),
                "epub_lang": info.get("lang", ""),
                "bytes": os.path.getsize(out_path),
                "cached": True,
            }
    src = recipe["source"]
    exp_lang = work_rec.get("lang_iso")
    if src == "gutenberg":
        return fetch_gutenberg_epub(recipe["pg_id"], out_path, expected_lang=exp_lang)
    if src == "wolnelektury":
        return fetch_wolnelektury_epub(recipe["slug"], out_path, expected_lang=exp_lang)
    if src == "wikisource":
        return fetch_wikisource_epub(recipe["ws_lang"], recipe["ws_page"], out_path, expected_lang=exp_lang)
    raise ValueError(f"Unsupported PD source: {src}")
