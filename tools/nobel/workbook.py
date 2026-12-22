# -*- coding: utf-8 -*-
"""Build and update the upgraded Nobel Literature Library Excel workbook (.xlsx).

Fixes the original Dashboard B8 column bug (was I2:I124 instead of Archive status column),
adds stable IDs, Simplified Chinese/native names, death years, public-domain flags,
standardized ISO language codes, verified official archive links, and bilingual-reader
digital library tracking columns.
"""
import datetime
import os
import shutil

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

from . import CACHE_DIR, DEFAULT_ORIG_XLSX, DEFAULT_OUT_XLSX
from .data import PUBLISHERS_EXPANDED

# Cohesive palette matching the original workbook
NAVY = "17365D"
BLUE = "1F4E78"
ICE = "D9EAF7"
PALE = "F3F6FA"
ZEBRA = "F8FAFC"
PD_GREEN = "E8F5E9"
OWNED_BLUE = "E3F2FD"
BORDER_COLOR = "D0D7DE"

THIN_SIDE = Side(style="thin", color=BORDER_COLOR)
BORDER = Border(left=THIN_SIDE, right=THIN_SIDE, top=THIN_SIDE, bottom=THIN_SIDE)

FONT_TITLE = Font(name="Aptos Display", size=18, bold=True, color="FFFFFF")
FONT_SUBTITLE = Font(name="Calibri", size=10, italic=True, color="334155")
FONT_HDR = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
FONT_SEC = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
FONT_BODY = Font(name="Calibri", size=10.5, color="111827")
FONT_BOLD = Font(name="Calibri", size=10.5, bold=True, color="111827")
FONT_LINK = Font(name="Calibri", size=10.5, color="1155CC", underline="single")
FONT_MUTED = Font(name="Calibri", size=10, color="6B7280")

FILL_NAVY = PatternFill("solid", fgColor=NAVY)
FILL_BLUE = PatternFill("solid", fgColor=BLUE)
FILL_ICE = PatternFill("solid", fgColor=ICE)
FILL_PALE = PatternFill("solid", fgColor=PALE)
FILL_ZEBRA = PatternFill("solid", fgColor=ZEBRA)
FILL_PD = PatternFill("solid", fgColor=PD_GREEN)
FILL_OWNED = PatternFill("solid", fgColor=OWNED_BLUE)

ALIGN_HDR = Alignment(horizontal="center", vertical="center", wrap_text=True)
ALIGN_TOP = Alignment(horizontal="left", vertical="top", wrap_text=True)
ALIGN_CENTER = Alignment(horizontal="center", vertical="top", wrap_text=True)
ALIGN_NUM = Alignment(horizontal="right", vertical="top")


def _style_header(ws, headers, widths, row=1):
    ws.row_dimensions[row].height = 28
    for idx, (title, width) in enumerate(zip(headers, widths), 1):
        c = ws.cell(row=row, column=idx, value=title)
        c.font = FONT_HDR
        c.fill = FILL_NAVY
        c.alignment = ALIGN_HDR
        c.border = BORDER
        ws.column_dimensions[get_column_letter(idx)].width = width


def _set_link(cell, text, url, align=ALIGN_TOP):
    cell.value = text
    if url:
        cell.hyperlink = url
        cell.font = FONT_LINK
    else:
        cell.font = FONT_MUTED
    cell.alignment = align
    cell.border = BORDER


def backup_original(orig_path=DEFAULT_ORIG_XLSX):
    if orig_path and os.path.exists(orig_path):
        os.makedirs(CACHE_DIR, exist_ok=True)
        bak = os.path.join(CACHE_DIR, os.path.basename(orig_path).replace(".xlsx", ".orig.xlsx"))
        if not os.path.exists(bak):
            shutil.copy2(orig_path, bak)
        return bak
    return None


def build_workbook(records, local_state=None, out_path=DEFAULT_OUT_XLSX, orig_xlsx=DEFAULT_ORIG_XLSX):
    """Create upgraded Excel workbook with all 6 sheets populated and reader sync applied.

    local_state (optional dict from ingest.scan_local_state):
        {
            "works": {work_id: {status, channel, fmt, rel_path, mode, book_id, reader_state}},
            "archives": {laureate_id: {rel_path, book_id, reader_state}},
        }
    """
    backup_original(orig_xlsx)
    local_works = (local_state or {}).get("works", {})
    local_extra = (local_state or {}).get("extra_works", {})
    local_archives = (local_state or {}).get("archives", {})

    wb = openpyxl.Workbook()
    ws_dash = wb.active
    ws_dash.title = "总览 Dashboard"
    ws_laur = wb.create_sheet("得主总表 Laureates")
    ws_book = wb.create_sheet("作品收藏 Book Tracker")
    ws_arch = wb.create_sheet("档案追踪 Archive Tracker")
    ws_pub = wb.create_sheet("出版社与资源 Publishers")
    ws_src = wb.create_sheet("来源与口径 Sources")

    today = datetime.date.today().isoformat()

    # =====================================================================
    # Sheet 1: 总览 Dashboard
    # =====================================================================
    ws_dash.freeze_panes = "A4"
    ws_dash.column_dimensions["A"].width = 36
    ws_dash.column_dimensions["B"].width = 24
    ws_dash.column_dimensions["C"].width = 56
    ws_dash.merge_cells("A1:C1")
    ws_dash.merge_cells("A2:C2")
    ws_dash.row_dimensions[1].height = 36
    ws_dash.row_dimensions[2].height = 22

    c1 = ws_dash["A1"]
    c1.value = "诺贝尔文学奖原文典藏 | Nobel Literature Library (v2)"
    c1.font = FONT_TITLE
    c1.fill = FILL_NAVY
    c1.alignment = Alignment(horizontal="left", vertical="center", indent=1)

    c2 = ws_dash["A2"]
    c2.value = f"收藏范围：1901–2026 | 原文作品 + 诺贝尔官方档案 + Bilingual Reader 同步 | 更新日期：{today}"
    c2.font = FONT_SUBTITLE
    c2.fill = FILL_PALE
    c2.alignment = Alignment(horizontal="left", vertical="center", indent=1)

    # KPI rows (formulas intentionally use generous ranges 2:500 / 2:5000 so added rows are always counted)
    kpis = [
        ("获奖者人数", "=COUNTA('得主总表 Laureates'!C2:C500)", "官方总名单 1901–2026（含共同获奖者）"),
        ("颁奖年份（有获奖者）", "=SUMPRODUCT(('得主总表 Laureates'!A2:A500<>\"\")/COUNTIF('得主总表 Laureates'!A2:A500,'得主总表 Laureates'!A2:A500&\"\"))", "剔除 7 个空缺年份（1914/1918/1935/1940–1943）"),
        ("欧盟/中国70年公版得主数", "=COUNTIF('得主总表 Laureates'!L2:L500,\"公版*\")", "1955年及以前逝世，可合法从公版库获取原文电子书"),
        ("原文作品记录数", "=COUNTA('作品收藏 Book Tracker'!E2:E5000)", "369 部核心代表作 + 扩展归档原文作品（如 Gutenberg 书架 705）"),
        ("公版作品数（欧盟/中国70年）", "=COUNTIF('作品收藏 Book Tracker'!M2:M5000,\"公版*\")", "支持 tools/nobel 合法自动拉取公版 EPUB"),
        ("已拥有/电子版/已入阅读器数", "=COUNTIF('作品收藏 Book Tracker'!N2:N5000,\"已拥有\")+COUNTIF('作品收藏 Book Tracker'!N2:N5000,\"电子版\")+COUNTIF('作品收藏 Book Tracker'!N2:N5000,\"已入阅读器\")", "实体与数字典藏总进度"),
        ("已接入 Bilingual Reader 作品数", "=COUNTIF('作品收藏 Book Tracker'!N2:N5000,\"已入阅读器\")", "已落盘 ~/Desktop/books/nobel/ 并接入阅读器书架"),
        ("官方档案已核对数", "=COUNTIF('档案追踪 Archive Tracker'!K2:K500,\"已核对\")+COUNTIF('档案追踪 Archive Tracker'!K2:K500,\"已保存\")", "已修复原表 B8 错指 I 列 Bug；现准确统计 K 列「核对状态」"),
        ("官方档案已制成读本数", "=COUNTA('档案追踪 Archive Tracker'!L2:L500)", "已排成 A5 PDF 读本并接入阅读器书架"),
    ]
    for idx, (label, formula, desc) in enumerate(kpis, start=4):
        ws_dash.row_dimensions[idx].height = 24
        ca = ws_dash.cell(row=idx, column=1, value=label)
        cb = ws_dash.cell(row=idx, column=2, value=formula)
        cc = ws_dash.cell(row=idx, column=3, value=desc)
        ca.font = FONT_BOLD
        ca.fill = FILL_ICE
        ca.alignment = Alignment(horizontal="left", vertical="center", indent=1)
        ca.border = BORDER
        cb.font = Font(name="Calibri", size=12, bold=True, color=NAVY)
        cb.fill = FILL_PALE
        cb.alignment = Alignment(horizontal="center", vertical="center")
        cb.number_format = "#,##0"
        cb.border = BORDER
        cc.font = FONT_MUTED
        cc.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
        cc.border = BORDER

    sec_row = 14
    ws_dash.merge_cells(f"A{sec_row}:C{sec_row}")
    ws_dash.row_dimensions[sec_row].height = 24
    cs = ws_dash.cell(row=sec_row, column=1, value="使用说明与 Bilingual Reader 同步指南")
    cs.font = FONT_SEC
    cs.fill = FILL_BLUE
    cs.alignment = Alignment(horizontal="left", vertical="center", indent=1)

    instructions = [
        "1.「得主总表」以 Nobel Prize API v2.1 官方 ID 为主键，补齐了 123 位得主的简体中文名、母语原名、生卒年、ISO 639 语言代码、书写方向、2026 年欧盟/中国 70 年公版标记及独立官方页面链接。",
        "2.「作品收藏」已预填全部 123 位得主 × 3 部核心原文代表作（369 部）的原文书名、中文/英文译名、作品级语言代码、体裁、首版年份、推荐权威出版社及公版状态，并新增数字阅读器对接列（N–U 列）。",
        "3.「档案追踪」已通过诺贝尔官方 API 与官网实查，自动填入 123 位得主的官方授奖理由原文，以及颁奖辞、Nobel Lecture、晚宴演讲、生平、官方书目与影音资料的精确可点链接。",
        "4. 公版原文书可通过 `python3 tools/nobel/cli.py fetch-pd` 合法从 Project Gutenberg / Wolne Lektury / Wikisource 下载；官方演讲与颁奖辞可通过 `build-booklet` 排成 A5 PDF 读本。",
        "5. 版权期内作品请自行合法购置无 DRM 的 EPUB/PDF 后，运行 `python3 tools/nobel/cli.py ingest <文件> --year <年> --work <1|2|3>`，自动归档至 ~/Desktop/books/nobel/ 并回填本表及阅读器书名牌。",
        "6. 任何本地增删或打开阅读后，运行 `python3 tools/nobel/cli.py sync` 即可双向刷新本表、notes/titles.json、notes/shelves.json 与 web/data/nobel-catalog.json（当前默认原版阅读，不做翻译）。",
    ]
    for offset, text in enumerate(instructions, start=1):
        r = sec_row + offset
        ws_dash.merge_cells(f"A{r}:C{r}")
        ws_dash.row_dimensions[r].height = 30
        c = ws_dash.cell(row=r, column=1, value=text)
        c.font = FONT_BODY
        c.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

    # =====================================================================
    # Sheet 2: 得主总表 Laureates (17 cols: A-Q)
    # =====================================================================
    ws_laur.freeze_panes = "D2"
    laur_headers = [
        "获奖年份", "得主ID", "得主（通行英文名）", "通行中文名", "母语原名",
        "获奖时/常用国家或地区", "主要创作语言", "语言代码(ISO)", "书写系统与方向",
        "生卒年份", "逝世年份", "作家公版状态(2026)", "共同获奖", "拒绝/特殊情况",
        "诺贝尔官方得主页", "目录核实状态", "备注",
    ]
    laur_widths = [10, 10, 28, 22, 26, 24, 22, 13, 18, 13, 10, 26, 10, 24, 44, 15, 36]
    _style_header(ws_laur, laur_headers, laur_widths)

    for idx, rec in enumerate(records, start=2):
        ws_laur.row_dimensions[idx].height = 24
        vals = [
            rec["year"], rec["laureate_id"], rec["name_en"], rec["name_zh"], rec["name_native"],
            rec["country"], rec["lang_desc"], rec["lang_iso"], rec["script"],
            rec["lifespan"], rec["death_year"], rec["author_pd_status"], rec["shared"], rec["decline"],
            rec["facts_url"], "API已核实", rec["note"],
        ]
        zebra = idx % 2 == 1
        for col, v in enumerate(vals, 1):
            c = ws_laur.cell(row=idx, column=col)
            if col == 15:
                _set_link(c, v, v)
            else:
                c.value = v
                c.font = FONT_BOLD if col in (3, 4) else FONT_BODY
                c.alignment = ALIGN_CENTER if col in (1, 2, 8, 10, 11, 13, 16) else ALIGN_TOP
                c.border = BORDER
            if col in (1, 11) and v is not None:
                c.number_format = "0"
            if col == 12 and rec["is_eu_pd"]:
                c.fill = FILL_PD
            elif zebra:
                c.fill = FILL_ZEBRA

    ws_laur.auto_filter.ref = f"A1:Q{len(records) + 1}"
    dv_laur = DataValidation(type="list", formula1='"待逐项核实,API已核实,人工终核"', allow_blank=True)
    ws_laur.add_data_validation(dv_laur)
    dv_laur.add("P2:P500")

    # =====================================================================
    # Sheet 3: 作品收藏 Book Tracker (21 cols: A-U)
    # =====================================================================
    ws_book.freeze_panes = "F2"
    book_headers = [
        "作品ID", "获奖年份", "得主（英文）", "得主（中文）", "作品原文标题",
        "中文参考译名", "英文参考译名", "原始语言(ISO)", "体裁", "首次出版年份",
        "推荐权威出版社/丛书", "ISBN", "版权/公版状态(2026)", "收藏状态", "获取/购买渠道",
        "价格", "数字格式", "书库相对路径", "接入模式", "阅读器book_id", "备注",
    ]
    book_widths = [18, 10, 24, 18, 34, 24, 28, 13, 14, 13, 28, 18, 22, 14, 26, 12, 13, 42, 12, 28, 28]
    _style_header(ws_book, book_headers, book_widths)

    # Group any extra archived original works (e.g. from Gutenberg Bookshelf 705) by laureate_id
    extra_by_lid = {}
    for wid, est in local_extra.items():
        ex = est.get("extra") or {}
        lid = str(ex.get("laureate_id") or "")
        if lid:
            extra_by_lid.setdefault(lid, []).append((wid, est, ex))
    for lst in extra_by_lid.values():
        lst.sort(key=lambda t: (t[2].get("pg_id", 0), t[0]))

    row_i = 2
    for rec in records:
        for w in rec["works"]:
            ws_book.row_dimensions[row_i].height = 24
            ls = local_works.get(w["work_id"], {})
            status = ls.get("status") or "待寻找"
            channel = ls.get("channel") or ("公版可自动获取" if w["is_eu_pd"] else "")
            fmt = ls.get("fmt", "")
            rel_path = ls.get("rel_path", "")
            mode = ls.get("mode") or "native"
            book_id = ls.get("book_id", "")
            note = ls.get("note") or f"核心作品槽位{w['slot']}"

            vals = [
                w["work_id"], w["year"], w["author_en"], w["author_zh"], w["orig_title"],
                w["title_zh"], w["title_en"], w["lang_iso"], w["genre"], w["first_pub_year"],
                w["publisher_rec"], "", w["pd_status"], status, channel,
                "", fmt, rel_path, mode, book_id, note,
            ]
            zebra = row_i % 2 == 1
            for col, v in enumerate(vals, 1):
                c = ws_book.cell(row=row_i, column=col, value=v)
                c.font = FONT_BOLD if col == 5 else FONT_BODY
                c.alignment = ALIGN_CENTER if col in (1, 2, 8, 9, 10, 14, 17, 19) else ALIGN_TOP
                c.border = BORDER
                if col in (2, 10) and v:
                    c.number_format = "0"
                if col == 13 and w["is_eu_pd"]:
                    c.fill = FILL_PD
                elif col == 14 and status in ("已拥有", "电子版", "已入阅读器"):
                    c.fill = FILL_OWNED
                elif zebra:
                    c.fill = FILL_ZEBRA
            row_i += 1

        # Append extra downloaded original-language works for this laureate
        for wid, est, ex in extra_by_lid.get(rec["laureate_id"], []):
            ws_book.row_dimensions[row_i].height = 24
            pg_id = ex.get("pg_id", "")
            src_tag = ex.get("source", "gutenberg_bookshelf_705")
            src_pub = {
                "wolne_lektury": "Wolne Lektury",
                "standard_ebooks": "Standard Ebooks",
                "wikisource_gaps": "Wikisource",
                "gutenberg_untagged": "Project Gutenberg",
                "gutenberg_bookshelf_705": "Project Gutenberg",
            }.get(src_tag, "Open Public Domain Archive")
            src_note = {
                "wolne_lektury": "Wolne Lektury 波兰语原版全集归档",
                "standard_ebooks": "Standard Ebooks 英语精排原版归档",
                "wikisource_gaps": "多语种 Wikisource 原版补缺归档",
                "gutenberg_untagged": "Project Gutenberg 全库漏标原文补全",
                "gutenberg_bookshelf_705": "Gutenberg Bookshelf 705 扩展原版归档",
            }.get(src_tag, "扩展公版原版归档")
            pd_status = ex.get("pd_status") or ("公版（欧盟/中国70年+美国）" if rec["is_eu_pd"] else "美国公版（Project Gutenberg）")
            vals = [
                wid, rec["year"], rec["name_en"], rec["name_zh"], ex.get("title") or wid,
                "", "", ex.get("lang_iso") or rec["lang_iso"], f"{src_pub}原文", "",
                src_pub, f"PG-{pg_id}" if pg_id else "", pd_status, est.get("status", "已入阅读器"),
                est.get("channel", src_pub),
                "免费(公版)", est.get("fmt", "EPUB"), est.get("rel_path", ""), est.get("mode", "native"),
                est.get("book_id", ""), src_note,
            ]
            zebra = row_i % 2 == 1
            for col, v in enumerate(vals, 1):
                c = ws_book.cell(row=row_i, column=col, value=v)
                c.font = FONT_BODY
                c.alignment = ALIGN_CENTER if col in (1, 2, 8, 9, 10, 12, 14, 17, 19) else ALIGN_TOP
                c.border = BORDER
                if col == 2 and v:
                    c.number_format = "0"
                if col == 13 and pd_status.startswith("公版"):
                    c.fill = FILL_PD
                elif col == 14:
                    c.fill = FILL_OWNED
                elif zebra:
                    c.fill = FILL_ZEBRA
            row_i += 1

    ws_book.auto_filter.ref = f"A1:U{row_i - 1}"
    dv_status = DataValidation(type="list", formula1='"待寻找,计划购买,已拥有,图书馆借阅,电子版,已入阅读器,暂不收藏"', allow_blank=True)
    ws_book.add_data_validation(dv_status)
    dv_status.add("N2:N5000")
    dv_mode = DataValidation(type="list", formula1='"native,build-mlx,novel,bitext"', allow_blank=True)
    ws_book.add_data_validation(dv_mode)
    dv_mode.add("S2:S5000")

    # =====================================================================
    # Sheet 4: 档案追踪 Archive Tracker (13 cols: A-M)
    # =====================================================================
    ws_arch.freeze_panes = "D2"
    arch_headers = [
        "获奖年份", "得主（英文）", "得主（中文）", "官方得主页", "授奖理由（原文）",
        "颁奖辞", "Nobel Lecture", "晚宴演讲", "自传/生平", "影音/官方书目",
        "核对状态", "档案读本路径（阅读器）", "备注",
    ]
    arch_widths = [10, 26, 20, 44, 52, 15, 16, 15, 15, 22, 13, 42, 26]
    _style_header(ws_arch, arch_headers, arch_widths)

    for idx, rec in enumerate(records, start=2):
        ws_arch.row_dimensions[idx].height = 36
        la = local_archives.get(rec["laureate_id"], {})
        arch_path = la.get("rel_path", "")
        arch_status = "已保存" if arch_path else "已核对"
        media_url = rec["media_urls"][0] if rec["media_urls"] else rec["bibliography_url"]
        media_text = f"影音×{len(rec['media_urls'])}" if rec["media_urls"] else ("官方书目" if rec["bibliography_url"] else "官网无")
        arch_note = la.get("book_id", "") or (f"book_id: {la['book_id']}" if la.get("book_id") else rec["note"])

        zebra = idx % 2 == 1
        row_cells = [
            (1, rec["year"], None, ALIGN_CENTER),
            (2, rec["name_en"], None, ALIGN_TOP),
            (3, rec["name_zh"], None, ALIGN_TOP),
            (4, rec["facts_url"], rec["facts_url"], ALIGN_TOP),
            (5, rec["motivation"], None, ALIGN_TOP),
            (6, "官网有" if rec["ceremony_speech_url"] else "官网无", rec["ceremony_speech_url"], ALIGN_CENTER),
            (7, "官网有" if rec["lecture_url"] else "官网无", rec["lecture_url"], ALIGN_CENTER),
            (8, "官网有" if rec["banquet_speech_url"] else "官网无", rec["banquet_speech_url"], ALIGN_CENTER),
            (9, "官网有" if rec["biographical_url"] else "官网无", rec["biographical_url"], ALIGN_CENTER),
            (10, media_text, media_url, ALIGN_CENTER),
            (11, arch_status, None, ALIGN_CENTER),
            (12, arch_path, None, ALIGN_TOP),
            (13, arch_note, None, ALIGN_TOP),
        ]
        for col, text, url, align in row_cells:
            c = ws_arch.cell(row=idx, column=col)
            if url is not None:
                _set_link(c, text, url, align=align)
            else:
                c.value = text
                c.font = FONT_BOLD if col in (2, 3) else FONT_BODY
                c.alignment = align
                c.border = BORDER
            if col == 1:
                c.number_format = "0"
            if col == 11 and arch_status == "已保存":
                c.fill = FILL_OWNED
            elif col == 11 and arch_status == "已核对":
                c.fill = FILL_PD
            elif zebra:
                c.fill = FILL_ZEBRA

    ws_arch.auto_filter.ref = f"A1:M{len(records) + 1}"
    dv_arch = DataValidation(type="list", formula1='"待开始,进行中,已核对,已保存"', allow_blank=True)
    ws_arch.add_data_validation(dv_arch)
    dv_arch.add("K2:K500")

    # =====================================================================
    # Sheet 5: 出版社与资源 Publishers
    # =====================================================================
    ws_pub.freeze_panes = "A2"
    _style_header(ws_pub, ["类型", "语言/范围", "出版社/资源", "用途与说明", "网址"], [18, 16, 36, 62, 52])
    for idx, (kind, lang, name, desc, url) in enumerate(PUBLISHERS_EXPANDED, start=2):
        ws_pub.row_dimensions[idx].height = 24
        zebra = idx % 2 == 1
        for col, v in enumerate((kind, lang, name, desc), 1):
            c = ws_pub.cell(row=idx, column=col, value=v)
            c.font = FONT_BOLD if col == 3 else FONT_BODY
            c.alignment = ALIGN_TOP
            c.border = BORDER
            if kind == "公共领域电子书":
                c.fill = FILL_PD
            elif zebra:
                c.fill = FILL_ZEBRA
        cl = ws_pub.cell(row=idx, column=5)
        _set_link(cl, url, url)
        if kind == "公共领域电子书":
            cl.fill = FILL_PD
        elif zebra:
            cl.fill = FILL_ZEBRA
    ws_pub.auto_filter.ref = f"A1:E{len(PUBLISHERS_EXPANDED) + 1}"

    # =====================================================================
    # Sheet 6: 来源与口径 Sources
    # =====================================================================
    ws_src.freeze_panes = "A2"
    _style_header(ws_src, ["项目", "说明", "来源"], [24, 86, 68])
    sources = [
        ("官方获奖者总数", "诺贝尔官方总名单截至2026年列出119次文学奖、123位得主；本表已通过 Nobel Prize API v2.1 实时校验同步。", "https://api.nobelprize.org/2.1/laureates?nobelPrizeCategory=lit&limit=200"),
        ("2026年得主", "Anne Carson（安妮·卡森）；以诺贝尔官方总名单与官网为准。", "https://www.nobelprize.org/prizes/literature/2026/carson/facts/"),
        ("公版版权口径（2026）", "欧盟/中国等实行“作者逝世后70年”的法域，1955年及以前逝世的37位得主已进入公共领域；美国实行1930年及以前首版公版（标注为“仅美国公版”，非美法域请谨慎核实）。", "https://www.gutenberg.org/"),
        ("语言字段与 ISO 代码", "拆分为人类可读语言描述 + 机读 ISO 639-1/3 代码 + 书写方向（LTR/RTL），多语作家按具体作品逐项标注，直接供 Bilingual Reader 消费。", "https://iso639-3.sil.org/"),
        ("奖项年份与延后颁发", "2018年 Olga Tokarczuk 及历史上延后一年颁发的奖项（1915/1916/1919/1926/1927/1949）均按官方奖项年份归档。", "https://www.nobelprize.org/prizes/literature/2018/"),
        ("空缺年份", "1914、1918、1935、1940、1941、1942、1943年共7年未颁发文学奖。", "https://www.nobelprize.org/prizes/facts/facts-on-the-nobel-prize-in-literature"),
        ("Bilingual Reader 集成", "书库根目录 ~/Desktop/books/nobel/；默认原版对开阅读（native.py），不触发翻译；同步工具位于 tools/nobel/。", "file://tools/nobel/cli.py"),
    ]
    for idx, (item, desc, url) in enumerate(sources, start=2):
        ws_src.row_dimensions[idx].height = 32
        c1 = ws_src.cell(row=idx, column=1, value=item)
        c2 = ws_src.cell(row=idx, column=2, value=desc)
        c3 = ws_src.cell(row=idx, column=3)
        c1.font, c2.font = FONT_BOLD, FONT_BODY
        c1.alignment, c2.alignment = ALIGN_TOP, ALIGN_TOP
        c1.border, c2.border = BORDER, BORDER
        _set_link(c3, url, url if url.startswith("http") else "")

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    tmp = f"{out_path}.{os.getpid()}.tmp.xlsx"
    wb.save(tmp)
    os.replace(tmp, out_path)
    return out_path
