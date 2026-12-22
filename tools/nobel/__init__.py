# -*- coding: utf-8 -*-
"""Nobel Prize in Literature library catalog, Excel sync, archive booklets, and PD ingestion."""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
CACHE_DIR = os.path.join(ROOT, "cache", "nobel")
DATA_DIR = os.path.join(ROOT, "web", "data")
NOTES_DIR = os.path.join(ROOT, "notes")

DEFAULT_ORIG_XLSX = os.path.expanduser(
    "~/Downloads/Nobel_Literature_Original_Language_Library_1901-2026.xlsx"
)
DEFAULT_OUT_XLSX = os.path.expanduser(
    "~/Downloads/Nobel_Literature_Original_Language_Library_1901-2026_v2.xlsx"
)
# (the library folder is the app's config.json "library", BR_LIBRARY if set: it was ~/Desktop/books, and may be Google Drive's
# My Drive/books, streamed; BR_NOBEL_DIR names the folder itself)
import sys  # noqa: E402
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
import cloud  # noqa: E402

DEFAULT_NOBEL_DIR = os.environ.get("BR_NOBEL_DIR") or os.path.join(cloud.library_path(), "nobel")

# Public domain thresholds as of 2026
EU_CN_PD_DEATH_YEAR = 1955   # Life + 70 years (died <= 1955 -> PD on Jan 1, 2026)
US_PD_PUB_YEAR = 1930        # First published <= 1930 -> PD in US on Jan 1, 2026
