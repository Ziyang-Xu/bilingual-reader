#!/usr/bin/env python3
"""places.py on a table and sentences made up for it."""
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
for d in (HERE, os.path.dirname(os.path.dirname(HERE))):        # beside places.py, or in tools/dev/
    if os.path.exists(os.path.join(d, "places.py")):
        sys.path.insert(0, d)

import places  # noqa: E402

# qid kind lat lon sitelinks zh de fr en aliases words
ROWS = """Q1 city 48.2 16.4 250 维也纳 Wien Vienne Vienna
Q2 city 52.5 13.4 280 柏林 Berlin Berlin Berlin
Q3 city 53.5 10.0 200 汉堡 Hamburg Hambourg Hamburg
Q4 city 40.7 -74.0 280 纽约 New York New York New York City
Q5 city 40.4 -80.0 90 约克 York York York
Q6 city 51.5 7.0 150 埃森 Essen Essen Essen  de:Essen
Q7 city 45.8 4.8 180 里昂 Lyon Lyon Lyons
Q8 city 48.1 11.6 220 慕尼黑 München Munich Munich
Q9 city 46.2 6.1 170 日内瓦 Genf Genève Geneva Genfer
Q10 city 39.8 -89.6 60 斯普林菲尔德 Springfield Springfield Springfield
Q11 city 37.2 -93.3 90 斯普林菲尔德 Springfield Springfield Springfield
Q12 country 46.8 8.2 300 瑞士 Schweiz Suisse Switzerland
Q13 city 54.3 18.6 140 格但斯克 Gdańsk Gdańsk Gdańsk Danzig|但泽
Q30 country 39.8 -98.6 427 美国 USA USA USA Amerika|America
Q828 continent 19.0 -96.0 267 美洲 Amerika Amérique Americas America"""


class TestPlaces(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir)
        self.table = os.path.join(self.dir, "places.tsv")
        with open(self.table, "w", encoding="utf-8") as f:
            f.write("qid\tkind\tlat\tlon\tsitelinks\tzh\tde\tfr\ten\taliases\twords\n" + "\n".join(self._cells(r) for r in ROWS.split("\n")) + "\n")
        self.books, self.reads = {}, 0

    @staticmethod
    def _cells(row):
        w = row.split(" ")
        head, rest = w[:6], " ".join(w[6:])
        names = {"Q4": ["New York", "New York", "New York", "New York City", ""],
                 "Q6": ["Essen", "Essen", "Essen", "", "de:Essen"],
                 "Q9": ["Genf", "Genève", "Geneva", "Genfer", ""],
                 "Q13": ["Gdańsk", "Gdańsk", "Gdańsk", "Danzig|但泽", ""]}.get(head[0])
        if names is None:
            n = rest.split(" ")
            names = [n[0], n[1], n[2], " ".join(n[3:]), ""]
        return "\t".join(head + names)

    def load(self, book):
        if book not in self.books:
            return None
        stamp, pages = self.books[book]

        def read():
            self.reads += 1
            for i, sentences in enumerate(pages):
                yield i + 1, [[{"id": "s%d" % k, "en": en, "zh": zh} for k, (en, zh) in enumerate(sentences)]]
        return stamp, read

    def make(self):
        p = places.Places(self.table, os.path.join(self.dir, "cache"), self.load)
        self.addCleanup(lambda: p._timer and p._timer.cancel())
        return p

    def found(self, *sentences, stamp="1"):
        self.books["b"] = (stamp, [[s if isinstance(s, tuple) else (s, "") for s in sentences]])
        self.last = self.make().of("b")["places"]
        return {x["name"]: x for x in self.last}

    def written(self, got, name):
        return [a[2] for a in got[name]["at"]]

    def test_no_book_and_no_text(self):
        self.assertIsNone(self.make().of("nothing"))
        self.books["empty"] = ("0", [])
        self.assertEqual(self.make().of("empty"), {"places": []})

    def test_america(self):
        # (the country, unless the translation has the continent)
        got = self.found(("Sie ist mit dem Schiff nach Amerika gefahren und nicht wieder gekommen.", "她坐船去了美国，再没有回来。"),
                         ("Er ist im Herbst auch nach Amerika gegangen und das war gut.", ""),
                         ("Die Kartoffel ist aus Amerika zu uns gekommen, sagte der Lehrer.", "老师说，土豆是从美洲传来的。"))
        self.assertEqual({v["zh"]: len(v["at"]) for v in self.last}, {"美国": 2, "美洲": 1})

    def test_what_is_only_called_after_a_place(self):
        got = self.found(("Er kam in einem braunen Hamburger und mit dem Hut auf dem Kopf, das war Wien.", "他穿着棕色的汉堡大衣，戴着帽子，这就是维也纳。"),
                         ("Lyons ist nicht das, was er in der Stadt gesucht und nicht gefunden hat.", "这不是他在城里寻找而没有找到的东西。"))
        self.assertEqual(set(got), {"Wien"})

    def test_forms_of_a_name_in_german(self):
        got = self.found("Er ist mit dem Zug nach Berlin und dann nach Wien gefahren.", "Die Dächer Wiens sind nass und grau.",
                         "Der Wiener Winter ist nicht so kalt, sagte er zu den Gästen.", "Sie war die ganze Woche in Ham\u00adburg bei der Tante.",
                         "Er kam mit einem Brief aus Mün- chen zurück und das war es.")
        self.assertEqual(self.written(got, "Wien"), ["Wien", "Wiens", "Wiener"])
        self.assertEqual(self.written(got, "Hamburg"), ["Hamburg"])
        self.assertEqual(self.written(got, "München"), ["München"])
        self.assertEqual([a[:2] for a in got["Berlin"]["at"]], [[1, "s0"]])

    def test_longest_first_and_counted(self):
        got = self.found("They sailed to New York and saw the harbour of the city.", "He went back to New York in the spring.",
                         "The train to York was late and that is all.")
        self.assertEqual((got["New York"]["n"], got["York"]["n"]), (2, 1))
        self.assertEqual(list(got), ["New York", "York"])
        self.assertEqual(self.written(got, "New York"), ["New York", "New York"])

    def test_a_word_that_is_also_a_town(self):
        got = self.found("Das Essen ist kalt und der Wein ist nicht gut.", "Wir warten mit dem Essen auf den Onkel.")
        self.assertEqual(got, {})
        got = self.found(("Das Essen ist kalt und der Wein ist nicht gut.", "饭菜凉了，酒也不好。"), ("Er fährt nach Essen und kommt am Abend.", "他去埃森，晚上回来。"), stamp="2")
        self.assertEqual([a[1] for a in got["Essen"]["at"]], ["s1"])

    def test_another_language_and_an_old_name(self):
        got = self.found("Il est parti de Lyon pour la Suisse avec une valise.", "Il est resté à Genève dans une petite maison.")
        self.assertEqual(sorted(got), ["Genève", "Lyon", "Suisse"])
        got = self.found("Der alte Kapitän wohnte in Danzig und war nicht mehr jung.", stamp="2")
        self.assertEqual(self.written(got, "Danzig"), ["Danzig"])

    def test_namesakes(self):
        got = self.found("He was born in Springfield and that was the end of it.")
        self.assertEqual(got["Springfield"]["id"], "Q11")

    def test_a_chinese_book(self):
        got = self.found("他从维也纳去纽约，又去了格但斯克。", "约克的火车晚点了。")
        self.assertEqual(sorted(got), ["格但斯克", "约克", "纽约", "维也纳"])
        self.assertEqual(self.written(got, "格但斯克"), ["格但斯克"])

    def test_all_capitals_and_line_end(self):
        got = self.found("We took the night train to BERLIN and then to Ham-\nburg by road.")
        self.assertIn("Hamburg", got)

    def test_kept_until_the_book_or_the_table_changes(self):
        self.books["b"] = ("1", [[("Er fährt nach Berlin und bleibt dort.", "")]])
        p = self.make()
        first = p.of("b")
        self.assertEqual((p.of("b"), self.make().of("b"), self.reads), (first, first, 1))
        self.books["b"] = ("2", [[("Er fährt nach Hamburg und bleibt dort.", "")]])
        self.assertEqual([x["name"] for x in p.of("b")["places"]], ["Hamburg"])
        with open(self.table, "a", encoding="utf-8") as f:
            f.write("\n")
        p.of("b")
        self.assertEqual(self.reads, 3)
        p.release()
        self.assertIsNone(p._table)
        self.books["b"] = ("3", [[("Er fährt nach Wien und bleibt dort.", "")]])
        self.assertEqual([x["name"] for x in p.of("b")["places"]], ["Wien"])

    def test_asked_by_many_made_once(self):
        self.books["b"] = ("1", [[("Er fährt nach Berlin und bleibt dort.", "")]])
        inner = self.load

        def slow(book):
            stamp, read = inner(book)

            def later():
                time.sleep(.2)
                return read()
            return stamp, later
        p = places.Places(self.table, os.path.join(self.dir, "cache"), slow)
        self.addCleanup(lambda: p._timer and p._timer.cancel())
        out = []
        threads = [threading.Thread(target=lambda: out.append(p.of("b"))) for _ in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual((len(out), self.reads), (8, 1))
        self.assertTrue(all(x == out[0] and x["places"] for x in out))


if __name__ == "__main__":
    unittest.main()
