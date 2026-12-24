#!/usr/bin/env python3
"""Fast zero-browser unit tests for backend APIs and Python utilities.
Never mutates real notes/ or cache/ files (uses temporary paths).
"""
import datetime
import json
import os
import shutil
import sys
import tempfile
import types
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


class TestSpeak(unittest.TestCase):
    """speak.py: which voice, what is said, what is kept; nothing is spoken (`say` is a stand-in)."""

    LIST = ("Anna                de_DE    # Hallo! Ich heiße Anna.\n"
            "Bad News            en_US    # Hello! My name is Bad News.\n"
            "Daniel              en_GB    # Hello! My name is Daniel.\n"
            "Eddy (German (Germany)) de_DE    # Hallo! Ich heiße Eddy.\n"
            "Samantha (English (US)) en_US    # Hello! My name is Samantha.\n"
            "Thomas              fr_FR    # Bonjour, je m’appelle Thomas.\n")

    def setUp(self):
        import speak
        self.mod, self.calls, self.dir = speak, [], tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)

        def run(cmd, **kw):
            self.calls.append((cmd, kw))
            if "-o" in cmd:
                with open(cmd[cmd.index("-o") + 1], "wb") as f:
                    f.write(b"x" * 1000)
            return types.SimpleNamespace(stdout=self.LIST.encode())
        self.speaker = lambda limit=10 ** 6: speak.Speaker(self.dir, limit, run)
        which = shutil.which
        shutil.which = lambda n, *a, **k: "/usr/bin/say" if n == "say" else which(n, *a, **k)
        self.addCleanup(setattr, shutil, "which", which)

    def test_the_best_voice_of_a_language(self):
        v = self.mod.voices(self.LIST)
        self.assertNotIn("Bad News", [n for n, _ in v])
        self.assertEqual([self.mod.best(v, k) for k in ("de", "en", "fr", "ja")], ["Anna", "Daniel", "Thomas", None])
        better = v + [("Petra (Premium)", "de_DE"), ("Anna (Enhanced)", "de_DE"), ("Samantha (Enhanced)", "en_US")]
        self.assertEqual([self.mod.best(better, k) for k in ("de", "en")], ["Petra (Premium)", "Samantha (Enhanced)"])
        self.assertEqual(self.mod.best([("Eddy (German (Germany))", "de_DE"), ("Xaver", "de_AT")], "de"), "Xaver")

    def test_what_is_said_holds_no_command(self):
        self.assertEqual(self.mod.spoken("Ja [[slnc 9000]] im Berg\u00adhof.¹ [12]"), "Ja slnc 9000 im Berghof.")
        self.assertIsNone(self.speaker().audio(" – … ", "de"))

    def test_a_sentence_is_spoken_once_and_kept(self):
        s = self.speaker()
        a, b = s.audio("Guten Tag.", "de"), s.audio("Guten  Tag.", "de")
        made = [c for c, _ in self.calls if "-o" in c]
        self.assertEqual((a, len(made)), (b, 1))
        self.assertEqual(made[0][2], "Anna")
        s.audio("Guten Tag.", "de", .8)                    # (another pace is another recording)
        self.assertEqual(len([c for c, _ in self.calls if "-o" in c]), 2)
        listed = lambda: len([c for c, _ in self.calls if "?" in c])
        self.assertEqual(listed(), 1)                       # (the voices asked for once)
        s.asked -= 601
        s.voice("de")
        self.assertEqual(listed(), 2)                       # (and again after ten minutes: a better one may be there)
        self.assertIsNone(s.audio("こんにちは", "ja"))

    def test_the_longest_unused_goes_first(self):
        s = self.speaker(2500)
        for i, t in enumerate(("eins", "zwei")):
            s.audio(t, "de")
        for i, p in enumerate(sorted(os.listdir(self.dir))):
            os.utime(os.path.join(self.dir, p), (100 + i, 100 + i))
        first = sorted(os.listdir(self.dir))[0]
        s.audio("drei", "de")
        left = os.listdir(self.dir)
        self.assertEqual(len(left), 2)
        self.assertNotIn(first, left)


class TestDiary(unittest.TestCase):
    """diary.py: the time between the reader's beats, by day and book; no server, no real notes/."""

    def setUp(self):
        import diary
        self.mod, self.files, self.writes = diary, {}, []

        def write(path, obj):
            self.files[path] = json.loads(json.dumps(obj))
            self.writes.append(path)
        self.make = lambda: diary.Diary("d", lambda p, default: self.files.get(p, default), write)
        import time
        self.t0 = time.mktime((2026, 12, 24, 10, 0, 0, 0, 0, -1))

    def beats(self, d, book, page, at, n, step=10):
        for i in range(n):
            d.beat(book, page, self.t0 + at + i * step)

    def test_a_sitting_is_its_length_and_a_pause_is_not_counted(self):
        d = self.make()
        self.beats(d, "a", 7, 0, 31)                      # five minutes
        self.beats(d, "a", 8, 3600, 7)                    # an hour later, one more
        d.flush()
        e = d.days()["2026-12-24"]["a"]
        self.assertAlmostEqual(e["s"], 360, delta=1)
        self.assertEqual((e["p"], e["from"], e["to"]), ([7, 8], "10:00", "11:01"))
        self.assertEqual(self.files["d"]["days"]["2026-12-24"]["a"]["s"], e["s"])

    def test_two_windows_share_one_clock(self):
        d = self.make()
        for i in range(60):
            d.beat("a" if i % 2 else "b", 1, self.t0 + i * 5)
        self.assertAlmostEqual(sum(e["s"] for e in d.days()["2026-12-24"].values()), 295, delta=6)

    def test_a_page_leafed_past_is_not_read(self):
        d = self.make()
        self.beats(d, "a", 1, 0, 3)
        d.beat("a", 2, self.t0 + 22)                      # (two seconds each)
        d.beat("a", 3, self.t0 + 24)
        self.beats(d, "a", 4, 26, 3)
        self.assertEqual(d.days()["2026-12-24"]["a"]["p"], [1, 4])

    def test_the_night_belongs_to_the_evening(self):
        d = self.make()
        self.beats(d, "a", 1, 16 * 3600, 4)               # two in the morning
        self.assertEqual(list(d.days()), ["2026-12-24"])
        self.beats(d, "a", 1, 19 * 3600, 4)               # five
        self.assertEqual(list(d.days()), ["2026-12-24", "2026-12-25"])

    def test_written_once_a_minute_and_read_back(self):
        d = self.make()
        self.beats(d, "a", 1, 0, 60)
        self.assertLessEqual(len(self.writes), 11)
        d.flush()
        self.assertAlmostEqual(self.make().days()["2026-12-24"]["a"]["s"], 590, delta=1)
        self.assertEqual(d.days("2026-12-25"), {})

    def test_a_spoilt_file_is_no_trouble(self):
        self.files["d"] = {"days": {"2026-12-01": {"a": {"s": "x"}, "b": {"s": 5, "p": [2, "z", 1]}}, "x": 3, "2026-12-02": []}, "k": 1}
        self.assertEqual(self.make().days(), {"2026-12-01": {"b": {"s": 5, "p": [1, 2], "from": "", "to": ""}}})
        self.files["d"] = []
        self.assertEqual(self.make().days(), {})


class TestFinished(unittest.TestCase):
    """finished.py: a book is sealed once, where it was pressed; the file may have been written by hand."""

    def setUp(self):
        import finished
        self.mod, self.file = finished, {}
        self.f = finished.Finished("f", lambda p, default: json.loads(json.dumps(self.file or default)), lambda p, obj: (self.file.clear(), self.file.update(json.loads(json.dumps(obj)))))

    def test_sealed_once_and_taken_off(self):
        now = datetime.datetime(2026, 12, 24, 20, 12, 30)
        e = self.f.seal({"book": "der-zauberberg", "page": 980, "side": 1, "x": .5, "y": 1.7}, now)
        self.assertEqual(e, {"at": "2026-12-24T20:12", "page": 980, "side": 1, "x": .5, "y": 1.0})
        self.assertEqual(self.f.seal({"book": "der-zauberberg", "page": 3}, now + datetime.timedelta(days=9)), e)
        self.assertIsNone(self.f.seal({"page": 3}, now))
        self.assertEqual(self.f.all(), {"der-zauberberg": e})
        self.assertTrue(self.f.drop("der-zauberberg"))
        self.assertFalse(self.f.drop("der-zauberberg"))
        self.assertEqual(self.f.all(), {})

    def test_a_file_written_by_hand(self):
        d = self.mod.clean({"books": {"a": {"at": "2026-01-02"}, "b": {"at": "gestern"}, "c": None, "d": {"at": "2026-01-02T10:00", "page": "7", "x": float("nan")}}})["books"]
        self.assertEqual(d, {k: {"page": None, "side": 0, "x": .72, "y": .84, "at": at} for k, at in (("a", "2026-01-02T00:00"), ("d", "2026-01-02T10:00"))})
        self.assertEqual(self.mod.clean([])["books"], {})


class TestWordCards(unittest.TestCase):
    """wordcards.py: five compartments, a card known goes back, one forgotten to the front."""

    def setUp(self):
        import wordcards
        self.mod, self.file = wordcards, {}
        self.box = wordcards.Cards("c", lambda p, default: json.loads(json.dumps(self.file or default)), lambda p, obj: self.file.update(json.loads(json.dumps(obj))))

    def test_a_word_has_one_card(self):
        c, new = self.box.add({"w": "ging", "lemma": "gehen", "zh": "走", "de": "Er ging.", "tr": "他走了。", "book": "b", "page": 7, "sid": "s1", "box": 9}, "2026-12-31")
        self.assertEqual((new, c["box"], c["due"], c["page"]), (True, 1, "2027-01-01", 7))
        d, new = self.box.add({"w": "Gehen", "lemma": "Gehen"}, "2027-01-02")
        self.assertEqual((new, d["id"], len(self.box.all())), (False, c["id"], 1))
        self.assertEqual(self.box.add({"w": "  "}, "2027-01-02"), (None, False))

    def test_known_five_times_and_forgotten_once(self):
        cid, day, dues = self.box.add({"w": "x"}, "2026-01-01")[0]["id"], "2026-01-02", []
        for _ in range(4):
            c = self.box.change(cid, {"ok": True}, day)
            dues.append(c["due"]); day = c["due"]
        self.assertEqual(dues, ["2026-01-05", "2026-01-12", "2026-01-28", "2026-03-04"])
        self.assertEqual(self.box.change(cid, {"ok": True}, day)["box"], self.mod.LEARNT)
        c = self.box.change(cid, {"ok": False}, "2026-05-01")
        self.assertEqual((c["box"], c["due"], [a[1] for a in c["asked"]]), (1, "2026-05-02", [1, 1, 1, 1, 1, 0]))

    def test_written_on_and_thrown_away(self):
        cid = self.box.add({"w": "x"}, "2026-01-01")[0]["id"]
        self.assertEqual(self.box.change(cid, {"note": "n", "w": "y", "box": 4}, "2026-01-01")["note"], "n")
        self.assertEqual((self.box.all()[0]["w"], self.box.all()[0]["box"]), ("x", 1))
        self.assertIsNone(self.box.change("none", {"ok": True}, "2026-01-01"))
        self.assertEqual((self.box.drop(cid), self.box.drop(cid), self.box.all()), (True, False, []))

    def test_a_spoilt_file_is_no_trouble(self):
        good = {"id": "1", "w": "a", "box": 40, "due": "x", "asked": [["2026-01-01", 1], 3]}
        self.assertEqual([(c["box"], c["due"], len(c["asked"])) for c in self.mod.clean({"cards": [good, good, {"id": "2"}, 7]})["cards"]], [(6, "1970-01-01", 1)])
        self.assertEqual(self.mod.clean([]), {"cards": []})


if __name__ == "__main__":
    unittest.main(verbosity=2)
