#!/usr/bin/env python3
"""Fast zero-browser unit tests for backend APIs and Python utilities.
Never mutates real notes/ or cache/ files (uses temporary paths).
"""
import json
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
import serve  # noqa: E402


class TestServeHelpers(unittest.TestCase):
    def test_fnv1a_utf16_deterministic(self):
        a = serve.fnv1a_utf16("1Hello world")
        b = serve.fnv1a_utf16("1Hello world")
        c = serve.fnv1a_utf16("2Hello world")
        self.assertEqual(a, b)
        self.assertNotEqual(a, c)
        self.assertGreaterEqual(a, 0)
        self.assertLessEqual(a, 0xFFFFFFFF)

    def test_write_and_read_json_atomic_backup(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "sub", "data.json")
            serve.write_json(p, {"v": 1, "zh": "奥地利"})
            self.assertEqual(serve.read_json(p, None), {"v": 1, "zh": "奥地利"})
            serve.write_json(p, {"v": 2})
            self.assertEqual(serve.read_json(p, None), {"v": 2})
            self.assertEqual(serve.read_json(p + ".bak", None), {"v": 1, "zh": "奥地利"})

    def test_shelves_and_map_defaults(self):
        # Verify default loaders return valid structures when files don't exist
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(serve.read_json(os.path.join(d, "missing.json"), {"categories": {}}), {"categories": {}})


class TestTranslationCheck(unittest.TestCase):
    """tools/translation/check.py, on mistakes found in the built books (no model, no writes)."""

    def kinds(self, en, zh):
        sys.path.insert(0, os.path.join(ROOT, "tools", "translation"))
        import check
        return {k for k, _ in check.problems(en, zh, glossary=False)}

    def test_what_is_wrong_is_found(self):
        self.assertIn("script", self.kinds("buy bunches of spring onions", "买一捆春 வெங்க"))
        self.assertIn("note", self.kinds("truire.", "很抱歉，您提供的文本似乎不完整。请提供完整的文本。"))
        self.assertIn("repeat", self.kinds("Do this three times.", "请重复这个操作三次。请重复这个操作三次。请重复这个操作三次。"))
        self.assertIn("leftover", self.kinds("The piglets should be given a place of their own.", "应给 piglets 单独的地方。"))
        self.assertIn("number", self.kinds("29th November", "2023年11月29日"))
        self.assertIn("note", self.kinds("Pois chiche soja", "请详细说明"))
        self.assertIn("note", self.kinds("Lignin is hard to break down.", "木质素 (mùzhí sù) 难以分解。"))
        self.assertIn("year", self.kinds("Nov 27 Dec 2", "2023年11月27日2023年12月2日"))
        self.assertIn("note", self.kinds("SU OP", "请稍等"))
        self.assertIn("untrans", self.kinds("Les enjeux", "Les enjeux de la transition sont multiples et complexes."))
        self.assertIn("lost", self.kinds("Pour préparer une bouillie, vous avez besoin de trois tasses d'eau et d'une "
                                         "tasse d'aliments de complément.", "将水烧开。"))

    def test_what_is_right_is_left_alone(self):
        for en, zh in [("Milk is a source of beta carotene.", "牛奶是β-胡萝卜素的来源。"),
                       ("Gnetum gnemon", "Gnetum gnemon"),
                       ("truire.", "truire."), ("Les", "Les"), ("SU OP", "SU OP"), ("De nom-", "De nom-"),
                       ("The survey was made in 1995.", "这项调查于1995年进行。"),
                       ("P Oi Ab U 3 3 1 U 3 4 4 Ia 1 2 3 T+ II", "P Oi Ab U 3 3 1 U 3 4 4 Ia 1 2 3 T+ II"),
                       ("www.bright.net/~fwo/sub09.html.", "www.bright.net/~fwo/sub09.html."),
                       ("Brassica oleracea grows well in cool weather.", "甘蓝（Brassica oleracea）在凉爽天气里长得好。"),
                       ("I take out trenches about 15 inches (40 cm) wide.", "我挖大约40厘米宽的沟。")]:
            self.assertEqual(self.kinds(en, zh), set(), (en, zh))

    def test_stray_marks_need_no_model(self):
        sys.path.insert(0, os.path.join(ROOT, "tools", "translation"))
        import check
        self.assertEqual(check.tidy("Confined rearing needs more care.", "?圈养需要更多照料。。"), "圈养需要更多照料。")
        self.assertEqual(check.tidy("Books", "书籍："), "书籍")
        self.assertEqual(check.tidy("Autogames", "自花授粉 (Zìhuā shòufěn)"), "自花授粉")
        self.assertEqual(check.tidy("Remove outer leaves.", "请注意：以下为翻译结果，不包含任何解释或注释。请见以下翻译：去除外层叶子。"), "去除外层叶子。")
        self.assertEqual(check.problems("Born 20/7/97.", "1997年7月20日出生。", glossary=False), [])


class TestBitext(unittest.TestCase):
    """tools/align/bitext.py: a translation brought in from outside (no model, temporary files)."""

    @classmethod
    def setUpClass(cls):
        sys.path.insert(0, os.path.join(ROOT, "tools", "align"))
        import bitext
        cls.bitext = bitext

    def test_notes_taken_out_of_the_text(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "ch.md")
            with open(p, "w", encoding="utf-8") as f:
                f.write("# 第一章\n\n我在⊂贡布雷⊃≼🏛️一个小城≽住过。后来走了≼🔤单独的注≽。\n")
            (para,) = self.bitext.read_translation(p)
        self.assertEqual(para["zh"], "我在贡布雷住过。后来走了。")
        first, alone = para["notes"]
        self.assertEqual(para["zh"][first["a"]:first["b"]], "贡布雷")
        self.assertEqual(alone["a"], alone["b"])                      # (no words: only where it stands)
        self.assertEqual(self.bitext.kinds_of(first["t"]), (["人物与文化"], "一个小城"))

    def test_sentences(self):
        self.assertEqual(self.bitext.split_fr("M. Swann vint. « Tiens ! » -- Il rit."),
                         ["M. Swann vint.", "« Tiens ! »", "-- Il rit."])
        self.assertEqual(self.bitext.split_zh("“什么！”外祖父嚷了起来，“这话我听见了。”"),
                         ["“什么！”外祖父嚷了起来，", "“这话我听见了。”"])

    def test_a_sentence_over_a_page_break_parts_at_punctuation(self):
        a, b = self.bitext.share("他走了很久，终于到了那座小城。", [10, 12])
        self.assertEqual((a, b), ("他走了很久，", "终于到了那座小城。"))

    def test_apply_edits_and_fuzzy_running_head(self):
        edits = {
            "replace": [["旧词", "新词"]],
            "pages": {"200": [["测试句", "已修正句"]]},
            "add_notes": {"200": [{"match": "新词", "q": "新词", "k": ["措辞"], "t": "自定义注"}]},
        }
        s = {"id": "s0", "en": "Test", "zh": "包含旧词的测试句。"}
        out = self.bitext.apply_edits(200, s, edits)
        self.assertEqual(out["zh"], "包含新词的已修正句。")
        self.assertEqual(out["tn"], [{"q": "新词", "k": ["措辞"], "t": "自定义注"}])
        # Fuzzy running head tolerates minor OCR typos (e.g. Gomorrbe -> Gomorrhe)
        cfg = {"running": {"Sodome et Gomorrhe": "索多姆和蛾摩拉"}}
        pj = {"width": 300.0, "height": 450.0, "boxes": []}
        heads = [(0, 0, 0, 6.0, [("Sodome", 50, 20, 80, 26), ("et", 85, 20, 95, 26), ("Gomorrbe,", 100, 20, 140, 26), ("II", 145, 20, 155, 26)])]
        rh = self.bitext.running_head(cfg, pj, heads)
        self.assertEqual(rh[0]["zh"], "索多姆和蛾摩拉 II")

    def test_what_was_brought_in_is_not_checked_over(self):
        sys.path.insert(0, os.path.join(ROOT, "tools", "translation"))
        import check
        build = check.build
        with tempfile.TemporaryDirectory() as d:
            web, books = build.WEB, build.BOOKS
            build.WEB, build.BOOKS = d, os.path.join(d, "data", "books.json")
            try:
                os.makedirs(os.path.join(d, "data", "b"))
                page = {"external": "x", "paras": [[{"id": "s0", "en": "Les enjeux", "zh": "请详细说明"}]]}
                build.write_json_atomic(os.path.join(d, "data", "b", "p001.json"), page)
                self.assertEqual(check.scan()[0], {})
                del page["external"]
                build.write_json_atomic(os.path.join(d, "data", "b", "p001.json"), page)
                self.assertEqual(list(check.scan()[0]), ["Les enjeux"])
            finally:
                build.WEB, build.BOOKS = web, books

    def test_by_length_shapes_and_large_glossary_bitmask(self):
        import re
        frs = [
            "Swann arriva à Combray.", "Il faisait froid.", "Odette n'était pas là?",
            "Name70 rencontra Name75 à Paris!",
        ]
        zhs = [
            "斯万来到了贡布雷，天气很冷。", "奥黛特不在那里吗？",
            "名字70在巴黎遇见了名字75！",
        ]
        gloss = [("Swann", "斯万"), ("Combray", "贡布雷"), ("Odette", "奥黛特"), ("Paris", "巴黎")]
        gloss += [(f"Name{k}", f"名字{k}") for k in range(80)]
        names = [(re.compile(r"\b%s\b" % re.escape(k)), z) for k, z in gloss]
        ratio = sum(map(len, zhs)) / sum(map(len, frs))
        shapes = self.bitext.by_length(frs, zhs, ratio, names)
        self.assertEqual(sum(a for a, _ in shapes), len(frs))
        self.assertEqual(sum(b for _, b in shapes), len(zhs))
        self.assertEqual(shapes, [(2, 1), (1, 1), (1, 1)])

    def test_words_ascii_and_unicode_exactness(self):
        self.assertEqual(self.bitext.words("Hello, world! 1913"), ["hello", "world", "1913"])
        self.assertEqual(self.bitext.words("e\u0301cole a\u0300 Paris № ﬀ"), ["ecole", "a", "paris", "No", "ff"])
        self.assertEqual(self.bitext.words("À l'église de Saint-Hilaire"), ["a", "l", "eglise", "de", "saint", "hilaire"])

    def test_place_indexes_translator_notes(self):
        chapter = {
            "fr": ["Swann came to Combray.", "It was cold outside.", "Odette smiled gently."],
            "zh": ["斯万来到贡布雷。", "外面很冷。", "奥黛特轻轻微笑。"],
            "beads": [[0, 1, 0, 1], [1, 2, 1, 2], [2, 3, 2, 3]],
            "notes": [
                {"zh": 0, "off": 2, "q": "斯万", "t": "🏛人物"},
                {"zh": 2, "off": 3, "q": "奥黛特", "t": "🏛人物2"},
            ],
        }
        pages = [(1, {
            "width": 500, "height": 800,
            "paras": [[
                {"id": "s1", "en": "Swann came to Combray.", "zh": "", "rects": [[0.1, 0.2, 0.8, 0.02]]},
                {"id": "s2", "en": "It was cold outside.", "zh": "", "rects": [[0.1, 0.25, 0.8, 0.02]]},
                {"id": "s3", "en": "Odette smiled gently.", "zh": "", "rects": [[0.1, 0.3, 0.8, 0.02]]},
            ]],
            "boxes": [],
        }, [])]
        units = self.bitext.place({}, chapter, pages, {})
        self.assertEqual(len(units), 3)
        self.assertEqual([len(u["notes"]) for u in units], [1, 0, 1])
        self.assertEqual(units[0]["notes"][0][0], 2)
        self.assertEqual(units[2]["notes"][0][0], 3)


class TestGlossaryAndParallelScan(unittest.TestCase):
    def test_glossary_matches_longest_first_plurals_and_path_switch(self):
        import build
        g = build.Glossary()
        with tempfile.TemporaryDirectory() as d:
            p1 = os.path.join(d, "g1.tsv")
            p2 = os.path.join(d, "g2.tsv")
            with open(p1, "w", encoding="utf-8") as f:
                f.write("# comment\ncell\t细胞\nstem cell\t干细胞\nmatrix\t基质\n")
            with open(p2, "w", encoding="utf-8") as f:
                f.write("kernel\t内核\n")
            orig = build.GLOSSARY
            try:
                build.GLOSSARY = p1
                hits = g.matches("Stem cells divide inside a matrix of cells.")
                self.assertIn(("stem cell", "干细胞"), hits)
                self.assertIn(("cell", "细胞"), hits)
                self.assertIn(("matrix", "基质"), hits)
                # Switching build.GLOSSARY path invalidates immediately despite stat throttle
                build.GLOSSARY = p2
                self.assertEqual(g.matches("The kernel boots."), [("kernel", "内核")])
            finally:
                build.GLOSSARY = orig

    def test_parallel_scan_deterministic_over_64_pages(self):
        sys.path.insert(0, os.path.join(ROOT, "tools", "translation"))
        import check
        build = check.build
        with tempfile.TemporaryDirectory() as d:
            web, books = build.WEB, build.BOOKS
            build.WEB, build.BOOKS = d, os.path.join(d, "data", "books.json")
            try:
                os.makedirs(os.path.join(d, "data", "bk"))
                for p in range(1, 70):
                    s_zh = "请详细说明" if p % 10 == 0 else f"这是第{p}页上的一句正常中文翻译。"
                    page = {"paras": [[{"id": f"s{p}", "en": f"Sentence number {p} on page.", "zh": s_zh}]]}
                    build.write_json_atomic(os.path.join(d, "data", "bk", f"p{p:03d}.json"), page)
                bad, totals = check.scan()
                self.assertEqual(totals, {"sentences": 69, "pages": 69})
                self.assertEqual(len(bad), 6)
                pages_found = sorted(at[1] for r in bad.values() for at in r["at"])
                self.assertEqual(pages_found, [10, 20, 30, 40, 50, 60])
            finally:
                build.WEB, build.BOOKS = web, books


class TestNovelTools(unittest.TestCase):
    def test_typeset_prefix64_matches_fallback_with_emphasis(self):
        sys.path.insert(0, os.path.join(ROOT, "tools", "novel"))
        import typeset
        block = {
            "kind": "p",
            "text": "Er sah ihn sich verfärben und nicht aufblicken, dann aber dennoch langsam weitergehen durch den langen Gang.",
            "em": [[30, 35], [66, 73]],
            "marks": [],
            "sents": [{"id": "c01.p001.s01", "a": 0, "b": 108}],
        }
        setter = typeset.Setter({"weitergehen": [6]})
        lines_fast = setter.lines(block, 0, len(block["text"]), typeset.SIZE, False, typeset.INDENT, 0, justify=True)

        class FallbackSetter(typeset.Setter):
            def _prefix(self, b, italic):
                return None

        lines_ref = FallbackSetter({"weitergehen": [6]}).lines(block, 0, len(block["text"]), typeset.SIZE, False, typeset.INDENT, 0, justify=True)
        self.assertEqual(lines_fast, lines_ref)
        # limit=1 stops early after exceeding 1 line
        lines_lim = setter.lines(block, 0, len(block["text"]), typeset.SIZE, False, typeset.INDENT, 0, justify=True, limit=1)
        self.assertGreater(len(lines_lim), 1)
        self.assertEqual(lines_lim[0]["b"], lines_ref[0]["b"])

    def test_novel_checks_hoisted_names_and_places(self):
        sys.path.insert(0, os.path.join(ROOT, "tools", "novel"))
        import novel
        bible = {
            "names": [{"de": "Hans Castorp", "forms": ["Castorp"], "zh": "汉斯·卡斯托普", "short": ["卡斯托普"]}],
            "places": [{"de": "Davos-Platz", "zh": "达沃斯广场"}],
        }
        sents = [
            {"id": "s1", "de": "Hans Castorp fuhr nach Davos-Platz."},
            {"id": "s2", "de": "Castorp lächelte."},
        ]
        zh = {"s1": "他乘车前往山谷。", "s2": "卡斯托普微笑了。"}
        flags = novel.checks(sents, zh, bible)
        self.assertIn("s1", flags)
        self.assertNotIn("s2", flags)
        self.assertTrue(any("Hans Castorp" in m for m in flags["s1"]))
        self.assertTrue(any("Davos-Platz" in m for m in flags["s1"]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
