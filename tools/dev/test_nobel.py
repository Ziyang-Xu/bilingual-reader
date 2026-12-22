#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Unit tests for tools/nobel/ (Excel formula integrity, PD copyright guardrail, sync & ingest)."""
import json
import os
import re
import shutil
import sys
import tempfile
import unittest
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from tools.nobel.api import load_merged_laureates
from tools.nobel.bookshelf import list_bookshelf_705_originals
from tools.nobel.data import LAUREATES_CURATED, PUBLISHERS_EXPANDED, compute_work_pd
from tools.nobel.harvesters import (
    DiskSpaceGuardError,
    assert_disk_floor,
    list_gutenberg_untagged_originals,
)
from tools.nobel.ingest import ingest_local_file, scan_local_state, sync_reader_metadata
from tools.nobel.pd_fetch import verify_pd_allowed
from tools.nobel.workbook import build_workbook


class NobelToolkitTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.records = load_merged_laureates(refresh=False)

    def test_all_123_laureates_and_369_works_present(self):
        self.assertEqual(len(self.records), 123)
        self.assertEqual(len(LAUREATES_CURATED), 123)
        total_works = sum(len(r["works"]) for r in self.records)
        self.assertEqual(total_works, 369)
        work_ids = [w["work_id"] for r in self.records for w in r["works"]]
        self.assertEqual(len(work_ids), len(set(work_ids)), "work_id must be unique across all 369 works")
        # 2026 Anne Carson & 2025 Krasznahorkai present
        by_year = {r["year"]: r for r in self.records}
        self.assertEqual(by_year[2025]["name_en"], "László Krasznahorkai")
        self.assertEqual(by_year[2026]["name_en"], "Anne Carson")
        # All 123 have Simplified Chinese names and independent Facts URLs
        for r in self.records:
            self.assertTrue(r["name_zh"], f"Missing zh name for {r['name_en']}")
            self.assertTrue(r["facts_url"].startswith("https://www.nobelprize.org/"))
            self.assertTrue(r["motivation"], f"Missing official citation for {r['year']} {r['name_en']}")

    def test_public_domain_copyright_guardrail(self):
        by_id = {r["laureate_id"]: r for r in self.records}
        # 1929 Thomas Mann (d. 1955) -> EU/CN 70y PD allowed
        mann = by_id["602"]
        ok, reason = verify_pd_allowed(mann, mann["works"][0], allow_us_pd=False)
        self.assertTrue(ok)
        self.assertIn("1955", reason)

        # 1957 Albert Camus (d. 1960, L'Étranger 1942) -> strictly refused
        camus = by_id["628"]
        with self.assertRaises(PermissionError):
            verify_pd_allowed(camus, camus["works"][0], allow_us_pd=False)
        with self.assertRaises(PermissionError):
            verify_pd_allowed(camus, camus["works"][0], allow_us_pd=True)

        # 2026 Anne Carson (living) -> strictly refused
        carson = by_id["1067"]
        with self.assertRaises(PermissionError):
            verify_pd_allowed(carson, carson["works"][0], allow_us_pd=True)

        # 1946 Hermann Hesse (d. 1962, Siddhartha 1922) -> refused under EU/CN, allowed only with explicit US flag
        hesse = by_id["617"]
        with self.assertRaises(PermissionError):
            verify_pd_allowed(hesse, hesse["works"][0], allow_us_pd=False)
        ok_us, _ = verify_pd_allowed(hesse, hesse["works"][0], allow_us_pd=True)
        self.assertTrue(ok_us)

        label, eu_pd, us_pd = compute_work_pd(1962, 1922)
        self.assertFalse(eu_pd)
        self.assertTrue(us_pd)
        self.assertIn("美国", label)

    def test_workbook_formulas_match_target_headers_no_b8_bug(self):
        import openpyxl

        with tempfile.TemporaryDirectory() as td:
            out = os.path.join(td, "test_nobel.xlsx")
            build_workbook(self.records, local_state=None, out_path=out, orig_xlsx=None)
            wb = openpyxl.load_workbook(out, data_only=False)
            self.assertEqual(len(wb.sheetnames), 6)
            ws_dash = wb["总览 Dashboard"]
            ws_laur = wb["得主总表 Laureates"]
            ws_book = wb["作品收藏 Book Tracker"]
            ws_arch = wb["档案追踪 Archive Tracker"]
            ws_pub = wb["出版社与资源 Publishers"]

            # Inspect every Dashboard KPI formula and verify the exact column header it targets!
            expected_targets = {
                "获奖者人数": ("得主总表 Laureates", "C", "得主（通行英文名）"),
                "欧盟/中国70年公版得主数": ("得主总表 Laureates", "L", "作家公版状态(2026)"),
                "原文作品记录数": ("作品收藏 Book Tracker", "E", "作品原文标题"),
                "公版作品数（欧盟/中国70年）": ("作品收藏 Book Tracker", "M", "版权/公版状态(2026)"),
                "已接入 Bilingual Reader 作品数": ("作品收藏 Book Tracker", "N", "收藏状态"),
                "官方档案已核对数": ("档案追踪 Archive Tracker", "K", "核对状态"),
                "官方档案已制成读本数": ("档案追踪 Archive Tracker", "L", "档案读本路径（阅读器）"),
            }
            seen = {}
            for r in range(4, 14):
                lbl = ws_dash.cell(r, 1).value
                f = ws_dash.cell(r, 2).value
                if lbl in expected_targets:
                    seen[lbl] = f
                    sheet_name, col_let, hdr_text = expected_targets[lbl]
                    self.assertIn(f"'{sheet_name}'!{col_let}2:", str(f), f"KPI '{lbl}' formula mismatch: {f}")
                    target_hdr = wb[sheet_name][f"{col_let}1"].value
                    self.assertEqual(target_hdr, hdr_text, f"Column {col_let} header drifted in {sheet_name}")
            self.assertEqual(set(seen.keys()), set(expected_targets.keys()))

            # Verify row counts and hyperlinks
            self.assertEqual(ws_laur.max_row, 124)
            self.assertEqual(ws_book.max_row, 370)
            self.assertEqual(ws_arch.max_row, 124)
            self.assertEqual(ws_pub.max_row, len(PUBLISHERS_EXPANDED) + 1)
            # Shared 1904 laureates must have distinct official Facts URLs
            u1904_a = ws_laur.cell(5, 15).hyperlink.target
            u1904_b = ws_laur.cell(6, 15).hyperlink.target
            self.assertNotEqual(u1904_a, u1904_b)

    def test_ingest_local_file_and_scan_state(self):
        with tempfile.TemporaryDirectory() as td:
            nobel_dir = os.path.join(td, "books", "nobel")
            src = os.path.join(td, "sample.epub")
            with zipfile.ZipFile(src, "w") as z:
                z.writestr("META-INF/container.xml", "<container/>")
                z.writestr("content.txt", "hello" * 2000)
            camus = next(r for r in self.records if r["laureate_id"] == "628")
            work = camus["works"][0]
            info = ingest_local_file(src, camus, work, nobel_dir=nobel_dir, copy=True)
            self.assertTrue(os.path.exists(info["abs_path"]))
            self.assertTrue(info["rel_path"].startswith("nobel/1957-Albert-Camus/"))

            state = scan_local_state(self.records, nobel_dir=nobel_dir)
            self.assertIn(work["work_id"], state["works"])
            self.assertEqual(state["works"][work["work_id"]]["status"], "已入阅读器")

    def test_bookshelf_705_originals_and_extra_workbook_rows(self):
        import openpyxl

        items, skipped = list_bookshelf_705_originals(self.records, refresh_catalog=False)
        self.assertGreater(len(items), 400)
        wids = [x["work_id"] for x in items]
        self.assertEqual(len(wids), len(set(wids)), "Bookshelf 705 work_ids must be unique")
        # Ensure non-laureate Wittgenstein (#5740) and index stubs (#58647) are excluded
        pg_ids = {x["pg_id"] for x in items}
        self.assertNotIn(5740, pg_ids)
        self.assertNotIn(58647, pg_ids)
        # Ensure real originals across languages are present
        self.assertIn(236, pg_ids)    # Kipling The Jungle Book (en)
        self.assertIn(30027, pg_ids)  # Hamsun Sult (no)
        self.assertIn(2499, pg_ids)   # Hesse Siddhartha (de)
        self.assertIn(7012, pg_ids)   # Mistral Mes Origines (fr)
        self.assertGreater(skipped["translated"], 400)

        # Verify workbook cleanly renders extra works in Book Tracker
        extra_sample = next(x for x in items if not x["is_core"])
        fake_state = {
            "works": {},
            "extra_works": {
                extra_sample["work_id"]: {
                    "status": "已入阅读器",
                    "channel": f"Project Gutenberg Bookshelf 705 (#{extra_sample['pg_id']})",
                    "fmt": "EPUB",
                    "rel_path": f"nobel/{extra_sample['folder_slug']}/test.epub",
                    "mode": "native",
                    "book_id": "",
                    "extra": {
                        "laureate_id": extra_sample["laureate_id"],
                        "pg_id": extra_sample["pg_id"],
                        "title": extra_sample["title"],
                        "lang_iso": extra_sample["lang_iso"],
                        "pd_status": extra_sample["pd_status"],
                    },
                }
            },
            "archives": {},
        }
        with tempfile.TemporaryDirectory() as td:
            out = os.path.join(td, "test_extra.xlsx")
            build_workbook(self.records, local_state=fake_state, out_path=out, orig_xlsx=None)
            wb = openpyxl.load_workbook(out, data_only=False)
            ws_book = wb["作品收藏 Book Tracker"]
            self.assertEqual(ws_book.max_row, 371)  # 1 header + 369 core + 1 extra

    def test_disk_guardrail_and_untagged_gutenberg_namesake_filter(self):
        # Disk guardrail must reject absurdly high free-space requirement
        with self.assertRaises(DiskSpaceGuardError):
            assert_disk_floor("/", min_free_bytes=10**18)

        items = list_gutenberg_untagged_originals(self.records, refresh_catalog=False)
        pg_ids = {x["pg_id"] for x in items}
        # True Nobel laureates untagged in Bookshelf 705 MUST be included
        self.assertIn(1321, pg_ids)   # T. S. Eliot - The Waste Land
        self.assertIn(48765, pg_ids)  # Rudolf Eucken - Der Sinn und Wert des Lebens
        self.assertIn(46843, pg_ids)  # Giosuè Carducci - Conversazioni critiche
        self.assertIn(76631, pg_ids)  # José Echegaray - O locura o santidad
        self.assertIn(79173, pg_ids)  # Hermann Hesse - Narziß und Goldmund
        # Namesakes MUST be excluded!
        self.assertNotIn(21022, pg_ids)  # Edward J. Russell (not Bertrand Russell)
        self.assertNotIn(64394, pg_ids)  # Caroline A. White (not Patrick White)
        self.assertNotIn(79666, pg_ids)  # Alexander Morrison (not Toni Morrison)
        for it in items:
            # No American novelist Winston Churchill (1871-1947) misattributed to 1953 Churchill
            self.assertFalse(it["laureate_id"] == "624" and it["pg_id"] in (106, 5350, 5370))


if __name__ == "__main__":
    unittest.main(verbosity=2)
