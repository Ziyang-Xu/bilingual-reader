# -*- coding: utf-8 -*-
"""Fetch, cache, and merge official Nobel Prize API v2.1 metadata & archive subpages."""
import html
import json
import os
import re
import unicodedata
import urllib.request
from concurrent.futures import ThreadPoolExecutor

try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

from . import CACHE_DIR, DEFAULT_ORIG_XLSX
from .data import LAUREATES_CURATED, compute_author_pd, compute_work_pd

UA = "BilingualReaderNobelSync/1.0 (local personal library)"
API_PRIZES_URL = "https://api.nobelprize.org/2.1/nobelPrizes?nobelPrizeCategory=lit&limit=200"
API_LAUREATES_URL = "https://api.nobelprize.org/2.1/laureates?nobelPrizeCategory=lit&limit=200"

PRIZES_CACHE = os.path.join(CACHE_DIR, "api_prizes.json")
LAUREATES_CACHE = os.path.join(CACHE_DIR, "api_laureates.json")
SUBPAGES_CACHE = os.path.join(CACHE_DIR, "nobel_subpages.json")


def _http_get(url, timeout=25):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.geturl(), r.read().decode("utf-8", "replace")


def _write_json_atomic(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def fetch_api(refresh=False):
    os.makedirs(CACHE_DIR, exist_ok=True)
    if refresh or not os.path.exists(PRIZES_CACHE):
        _, body = _http_get(API_PRIZES_URL)
        _write_json_atomic(PRIZES_CACHE, json.loads(body))
    if refresh or not os.path.exists(LAUREATES_CACHE):
        _, body = _http_get(API_LAUREATES_URL)
        _write_json_atomic(LAUREATES_CACHE, json.loads(body))
    with open(PRIZES_CACHE, encoding="utf-8") as fp, open(LAUREATES_CACHE, encoding="utf-8") as fl:
        return json.load(fp), json.load(fl)


def _crawl_one_subpage(x):
    yr = x["nobelPrizes"][0]["awardYear"]
    fn = x.get("fileName", "")
    lid = str(x["id"])
    facts_url = f"https://www.nobelprize.org/prizes/literature/{yr}/{fn}/facts/"
    try:
        final_url, body = _http_get(facts_url, timeout=20)
    except Exception:
        try:
            final_url, body = _http_get(f"https://www.nobelprize.org/laureate/{lid}", timeout=20)
        except Exception as e2:
            return lid, {"laureate_id": lid, "year": yr, "fileName": fn, "facts_url": facts_url, "error": str(e2)}
    links = sorted(set(re.findall(
        r'https://www\.nobelprize\.org/prizes/literature/' + re.escape(yr) + r'/[^"\'<> #\?&]+/',
        body,
    )))
    bio = next((u for u in links if f"/{fn}/biographical/" in u), "") or next((u for u in links if "/bio-bibliography/" in u), "")
    bib = next((u for u in links if f"/{fn}/bibliography/" in u), "") or next((u for u in links if "/bio-bibliography/" in u), "")
    sp = next((u for u in links if f"/{fn}/speech/" in u), "") or next((u for u in links if u.endswith("/speech/")), "")
    lec = next((u for u in links if f"/{fn}/lecture/" in u), "") or next((u for u in links if "/lecture/" in u), "")
    cer = next((u for u in links if "/ceremony-speech/" in u), "")
    media = sorted(set(u for u in links if any(k in u for k in (
        "/documentary/", "/award-video/", "/photo-gallery/", "/interview/",
        "/speedread/", "/podcast/", "/prize-announcement/", "/prize-presentation/",
    ))))
    return lid, {
        "laureate_id": lid,
        "year": yr,
        "fileName": fn,
        "facts_url": final_url,
        "ceremony_speech": cer,
        "lecture": lec,
        "banquet_speech": sp,
        "biographical": bio,
        "bibliography": bib,
        "media": media,
        "prose": next((u for u in links if "/prose/" in u), ""),
        "all_links": links,
    }


def fetch_subpages(refresh=False, workers=6):
    _, ldata = fetch_api(refresh=False)
    if not refresh and os.path.exists(SUBPAGES_CACHE):
        with open(SUBPAGES_CACHE, encoding="utf-8") as f:
            return json.load(f)
    results = {}
    with ThreadPoolExecutor(max_workers=workers) as ex:
        for lid, info in ex.map(_crawl_one_subpage, ldata["laureates"]):
            results[lid] = info
    _write_json_atomic(SUBPAGES_CACHE, results)
    return results


def clean_html_text(s):
    if not s:
        return ""
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s)
    return re.sub(r"\s+", " ", s).strip()


def ascii_slug(s):
    norm = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")
    norm = re.sub(r"[^A-Za-z0-9]+", "-", norm).strip("-")
    return norm or "unknown"


def _read_orig_excel_meta(xlsx_path=DEFAULT_ORIG_XLSX):
    """Preserve user's curated country/language/decline/note columns from original Excel if present."""
    if not xlsx_path or not os.path.exists(xlsx_path):
        return {}
    try:
        import openpyxl
        wb = openpyxl.load_workbook(xlsx_path, data_only=True)
        ws = wb["得主总表 Laureates"]
        by_key = {}
        for row in ws.iter_rows(min_row=2, values_only=True):
            if not row or not row[0] or not row[1]:
                continue
            yr = int(row[0])
            en = str(row[1]).strip()
            key = (yr, ascii_slug(en).lower().split("-")[-1])
            by_key[(yr, en.lower())] = {
                "name_orig": en,
                "country": str(row[2] or "").strip(),
                "lang_desc": str(row[3] or "").strip(),
                "shared": str(row[4] or "").strip(),
                "decline": str(row[5] or "").strip(),
                "note": str(row[8] or "").strip(),
            }
            by_key[key] = by_key[(yr, en.lower())]
        return by_key
    except Exception:
        return {}


def load_merged_laureates(refresh=False, orig_xlsx=DEFAULT_ORIG_XLSX):
    """Return canonical list of 123 merged laureate dicts sorted by (year, sortOrder, name)."""
    _, ldata = fetch_api(refresh=refresh)
    subpages = fetch_subpages(refresh=refresh)
    orig_meta = _read_orig_excel_meta(orig_xlsx)

    # Count laureates per award year to detect shared prizes
    year_counts = {}
    for x in ldata["laureates"]:
        yr = int(x["nobelPrizes"][0]["awardYear"])
        year_counts[yr] = year_counts.get(yr, 0) + 1

    records = []
    for x in ldata["laureates"]:
        lid = str(x["id"])
        prize = x["nobelPrizes"][0]
        yr = int(prize["awardYear"])
        en_api = x["knownName"]["en"]
        fn = x.get("fileName") or ascii_slug(en_api).lower()
        cur = LAUREATES_CURATED.get(lid)
        if not cur:
            raise KeyError(f"Missing curated data for laureate_id={lid} ({yr} {en_api})")
        sub = subpages.get(lid, {})

        om = (
            orig_meta.get((yr, en_api.lower()))
            or orig_meta.get((yr, ascii_slug(en_api).lower().split("-")[-1]))
            or {}
        )
        birth_date = (x.get("birth") or {}).get("date", "")
        death_date = (x.get("death") or {}).get("date", "")
        birth_yr = int(birth_date[:4]) if birth_date[:4].isdigit() else None
        death_yr = int(death_date[:4]) if death_date[:4].isdigit() else None
        lifespan = f"{birth_yr or '?'}–{death_yr}" if death_yr else f"{birth_yr or '?'}–"

        birth_country = ((x.get("birth") or {}).get("place") or {}).get("countryNow", {}).get("en", "")
        country = om.get("country") or birth_country

        decline = om.get("decline", "")
        if not decline:
            if prize.get("prizeStatus") == "declined":
                decline = "拒绝/未接受"
        notes = []
        if om.get("note"):
            notes.append(om["note"])
        if cur.get("note_extra") and cur["note_extra"] not in " ".join(notes):
            notes.append(cur["note_extra"])

        folder_slug = f"{yr}-{ascii_slug(en_api)}"
        works = []
        for idx, w in enumerate(cur["works"], 1):
            orig_t, t_zh, t_en, w_lang, genre, pub_yr, pub_rec = w
            pd_label, is_eu_pd, is_us_pd = compute_work_pd(death_yr, pub_yr)
            work_id = f"{yr}-{fn}-{idx:02d}"
            works.append({
                "work_id": work_id,
                "slot": idx,
                "laureate_id": lid,
                "year": yr,
                "author_en": en_api,
                "author_zh": cur["zh"],
                "orig_title": orig_t,
                "title_zh": t_zh,
                "title_en": t_en,
                "ref_title": f"《{t_zh}》 / {t_en}" if t_en and t_en != t_zh else f"《{t_zh}》",
                "lang_iso": w_lang,
                "genre": genre,
                "first_pub_year": pub_yr,
                "publisher_rec": pub_rec,
                "pd_status": pd_label,
                "is_eu_pd": is_eu_pd,
                "is_us_pd": is_us_pd,
                "folder_slug": folder_slug,
            })

        records.append({
            "laureate_id": lid,
            "year": yr,
            "sort_order": int(prize.get("sortOrder", 1)),
            "name_en": en_api,
            "name_zh": cur["zh"],
            "name_native": cur["native"],
            "file_name": fn,
            "folder_slug": folder_slug,
            "country": country,
            "lang_desc": om.get("lang_desc") or cur["lang_iso"],
            "lang_iso": cur["lang_iso"],
            "script": cur["script"],
            "birth_year": birth_yr,
            "death_year": death_yr,
            "lifespan": lifespan,
            "author_pd_status": compute_author_pd(death_yr),
            "is_eu_pd": bool(death_yr and death_yr <= 1955),
            "shared": "是" if year_counts[yr] > 1 else "否",
            "decline": decline,
            "motivation": clean_html_text((prize.get("motivation") or {}).get("en", "")),
            "wikidata_id": (x.get("wikidata") or {}).get("id", ""),
            "facts_url": sub.get("facts_url") or f"https://www.nobelprize.org/prizes/literature/{yr}/{fn}/facts/",
            "year_url": f"https://www.nobelprize.org/prizes/literature/{yr}/",
            "ceremony_speech_url": sub.get("ceremony_speech", ""),
            "lecture_url": sub.get("lecture", ""),
            "banquet_speech_url": sub.get("banquet_speech", ""),
            "biographical_url": sub.get("biographical", ""),
            "bibliography_url": sub.get("bibliography", ""),
            "media_urls": sub.get("media", []),
            "note": "；".join(notes),
            "works": works,
        })

    records.sort(key=lambda r: (r["year"], r["sort_order"], r["name_en"]))
    return records
