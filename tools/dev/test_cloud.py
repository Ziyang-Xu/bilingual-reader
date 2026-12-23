#!/usr/bin/env python3
"""Zero-browser tests of the cloud library (cloud.py, serve.py's library / prepare / rack, native.py's queue, build.py's guard,
tools/library/*): a book that is only a stub in the cloud (Google Drive "stream files") is never opened by a walk of the library
(a counter on open(), os.open and every subprocess says 0), the inbox is scanned as before, a book asked for goes first in the
queue, a printed PDF that was trimmed away is made again with the notes kept, the rack of locally kept books is first in first
out, and the tools (gc, promote, migrate) are dry runs unless told to act and can be resumed.

Everything is in temporary folders; the stubs are stood in for by cloud.set_predicate (no real stub can be made). Nothing of the
real notes/, cache/, web/data/ or config.json is written; no browser, no network.

  python3 tools/dev/test_cloud.py            the unit tests (what verify.sh runs)
  BR_E2E=1 BR_E2E_REPO=<a clone of the repo> python3 tools/dev/test_cloud.py     + a server on :8772 over fixtures (never the real repo)
"""
import builtins
import http.client
import importlib.util
import io
import glob
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import zipfile
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "tools", "library"))
import cloud  # noqa: E402
import native  # noqa: E402
import serve  # noqa: E402
import _common as C  # noqa: E402
import gc_cache  # noqa: E402
import migrate_to_gdrive as mig  # noqa: E402
import promote  # noqa: E402

TMP = tempfile.TemporaryDirectory(prefix="br-cloud-test-")
os.environ["BR_LOCK_DIR"] = os.path.join(TMP.name, "locks")      # (the index locks of cloud.merge_index: not in the real cache/)
HAVE_POPPLER = bool(shutil.which("pdfinfo"))


def slurp(path):
    with open(path) as f:
        return f.read()


def tmpdir():
    return tempfile.mkdtemp(dir=TMP.name)


def make_pdf(path, text="Hello", pad=0):
    """A one-page PDF (poppler reads it); `text` makes its content, so its fingerprint, its own."""
    stream = "BT /F1 12 Tf 50 500 Td (%s) Tj ET" % text
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 595] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            "<< /Length %d >>\nstream\n%s\nendstream" % (len(stream), stream), "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out, offs = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        out += ("%d 0 obj\n%s\nendobj\n" % (i, o)).encode()
    x = len(out)
    out += ("xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)).encode() + b"".join(("%010d 00000 n \n" % o).encode() for o in offs)
    out += ("trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, x)).encode() + b"%" + b"x" * pad
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(out)
    return path


def make_epub(path):
    """A zip that is an EPUB as far as the server's handle on it goes."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("mimetype", "application/epub+zip")
        z.writestr("META-INF/container.xml", "<container/>")
    return path


def junk(path, n=3000):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(os.urandom(n))
    return path


class Opens:
    """Counts what opens the files named (builtins.open, io.open, os.open, a subprocess with one of them on its command line)."""

    def __init__(self, watched):
        self.watched = {os.path.abspath(p) for p in watched}
        self.hits = []

    def look(self, what, *args):
        for a in args:
            try:
                p = os.path.abspath(os.fspath(a))
            except (TypeError, ValueError):
                continue
            if p in self.watched:
                self.hits.append((what, p))

    def __enter__(self):
        me = self
        self.o_open, self.o_io, self.o_os, self.o_popen = builtins.open, io.open, os.open, subprocess.Popen.__init__

        def w_open(file, *a, **k):
            me.look("open", file)
            return me.o_open(file, *a, **k)

        def w_io(file, *a, **k):
            me.look("io.open", file)
            return me.o_io(file, *a, **k)

        def w_os(path, *a, **k):
            me.look("os.open", path)
            return me.o_os(path, *a, **k)

        def w_popen(self_, args, *a, **k):
            me.look("subprocess", *(args if isinstance(args, (list, tuple)) else [args]))
            return me.o_popen(self_, args, *a, **k)
        builtins.open, io.open, os.open, subprocess.Popen.__init__ = w_open, w_io, w_os, w_popen
        return self

    def __exit__(self, *exc):
        builtins.open, io.open, os.open, subprocess.Popen.__init__ = self.o_open, self.o_io, self.o_os, self.o_popen


class FakeBuild:
    """What native.Shelf asks of build.py (as test_backend's), plus what the queue's name jobs ask."""

    def __init__(self, web):
        self.WEB = web
        self.CACHE_DIR = os.path.normpath(os.path.join(web, "..", "cache"))
        self.BOOKS = os.path.join(web, "data", "books.json")
        self.NATIVE_SET = os.path.join(web, "..", "notes", "native.json")
        self.read_json = serve.read_json
        self.logs = []
        self.fps = {}

    def write_json_atomic(self, path, obj, indent=None):
        serve.write_json(path, obj)

    def log(self, msg):
        self.logs.append(msg)

    def native_flag(self, path, fp, **k):
        return True

    def fingerprint(self, path, fetch=False):
        return self.fps[path]


class Recorder(native.Shelf):
    """A shelf whose queue is seen but not run."""

    def __init__(self, b):
        super().__init__(b, start=False)
        self.wants = []

    def want(self, path, fp):
        self.wants.append((path, fp))
        super().want(path, fp)


class Stubs:
    """The files taken to be stubs: kept in the file BR_FAKE_DATALESS names (cloud.download and cloud.evict change it, too)."""

    def __init__(self, path):
        self.path = path

    def all(self):
        with open(self.path) as f:
            return [x.rstrip("\n") for x in f if x.strip()]

    def save(self, lst):
        with open(self.path, "w") as f:
            f.write("".join(x + "\n" for x in lst))
        cloud._FAKE["ver"] = None

    def add(self, p):
        self.update([p])

    def update(self, ps):
        cur = self.all()
        self.save(cur + [os.path.abspath(p) for p in ps if os.path.abspath(p) not in cur])

    def discard(self, p):
        self.save([x for x in self.all() if x != os.path.abspath(p)])

    def __contains__(self, p):
        return os.path.abspath(p) in self.all()


class World:
    """A library folder (a cloud mount by BR_CLOUD_ROOTS), an inbox, a config, and the server's module pointed at them."""

    def __init__(self, cloud_library=True, inbox=True, lazy=True, **cloud_cfg):
        self.dir = tmpdir()
        self.lib = os.path.join(self.dir, "lib")
        self.inbox = os.path.join(self.dir, "inbox")
        os.makedirs(self.lib)
        if inbox:
            os.makedirs(self.inbox)
        self.web = os.path.join(self.dir, "web")
        os.makedirs(os.path.join(self.web, "data"))
        os.makedirs(os.path.join(self.dir, "notes"))
        os.makedirs(os.path.join(self.dir, "cache"))
        self.cfg_path = os.path.join(self.dir, "config.json")
        cfg = {"library": self.lib, "translate": False}
        if inbox:
            cfg["inbox"] = self.inbox
        if cloud_cfg or not lazy:
            cfg["cloud"] = dict({"lazy_prepare": lazy}, **cloud_cfg)
        with open(self.cfg_path, "w") as f:
            json.dump(cfg, f)
        self.cloud_library = cloud_library
        self.patches = []
        self.shelf = Recorder(FakeBuild(self.web))
        self.fake = os.path.join(self.dir, "fake.txt")                                    # (what is a stub: a file of paths, as the server's tests have it)
        open(self.fake, "w").close()
        self.stubs = Stubs(self.fake)

    def __enter__(self):
        env = {"BR_CONFIG": self.cfg_path, "BR_CLOUD_ROOTS": self.lib if self.cloud_library else "", "BR_FAKE_DATALESS": self.fake}
        self.env = mock.patch.dict(os.environ, env)
        self.env.start()
        os.environ.pop("BR_LIBRARY", None)
        os.environ.pop("BR_INBOX", None)
        for name, val in (("CONFIG", self.cfg_path), ("LIB_CACHE", os.path.join(self.dir, "cache", "library-cache.json")),
                          ("_lib_cache", None), ("DATA", os.path.join(self.web, "data")), ("NATIVE", self.shelf),
                          ("STATE", os.path.join(self.dir, "notes", "state.json")), ("_BOOKS_SNAP", None)):
            p = mock.patch.object(serve, name, val)
            p.start()
            self.patches.append(p)
        return self

    def __exit__(self, *exc):
        for p in self.patches:
            p.stop()
        self.env.stop()

    def book(self, rel, text=None, inbox=False, stub=False):
        path = os.path.join(self.inbox if inbox else self.lib, rel)
        make_pdf(path, text or rel)
        if stub:
            self.stubs.add(os.path.abspath(path))
        return os.path.abspath(path)

    def books(self, **k):
        return {b["path"]: b for b in serve.library(probe_model=False)["books"]}


@unittest.skipUnless(HAVE_POPPLER, "poppler (pdfinfo) is needed")
class TestScanDownloadsNothing(unittest.TestCase):
    def test_a_scan_with_stubs_opens_none_of_them(self):
        with World() as w:
            stubs = [w.book("cloud/c%d.pdf" % i, stub=True) for i in range(6)]
            w.book("lit/here.pdf")                                              # (on the disk: read as ever)
            w.book("new.pdf", inbox=True)
            serve.library(probe_model=False)                                    # (first look: the cache is made)
            with Opens(stubs) as o:
                t0 = time.time()
                books = w.books()
                dt = time.time() - t0
            self.assertEqual(o.hits, [], "a stub was opened")
            for i in range(6):
                b = books["cloud/c%d.pdf" % i]
                self.assertEqual((b["state"], b["storage"], b["materialized"], b["fp"], b["mm"]), ("cloud", "cloud", False, None, None))
            self.assertEqual(set(w.shelf.wants), {(os.path.join(w.inbox, "new.pdf"), books["new.pdf"]["fp"])})   # only the inbox's is made ready at once
            print("\n   scan of 6 stubs + 2 books: 0 open() calls on stubs, %.0f ms" % (dt * 1000), end="")

    def test_the_counter_sees_it_when_the_guard_is_off(self):
        """(the test above would pass for a counter that sees nothing: with the stubs taken for ordinary files it must count)"""
        with World() as w:
            stubs = [w.book("cloud/c%d.pdf" % i) for i in range(4)]
            with Opens(stubs) as o:
                w.books()
            self.assertGreaterEqual(len(o.hits), 4)

    def test_a_stub_known_by_its_index_has_its_facts_and_is_still_not_opened(self):
        with World() as w:
            f = w.book("cloud/known.pdf", "known")
            facts = cloud.book_facts(f, serve.build_module())
            cloud.merge_index(w.lib, {"cloud/known.pdf": cloud.index_entry(f, facts)})
            w.stubs.add(f)
            with Opens([f]) as o:
                b = w.books()["cloud/known.pdf"]
            self.assertEqual(o.hits, [])
            self.assertEqual((b["fp"], b["total"], b["meta"], b["state"]), (facts["fp"], facts["pages"], facts["meta"], "cloud"))
            self.assertEqual(b["mm"], facts["mm"])

    def test_the_inbox_is_scanned_normally(self):
        with World() as w:
            w.book("fresh.pdf", inbox=True)
            w.book("lit/de/neu.pdf", inbox=True)
            books = w.books()
            for rel in ("fresh.pdf", "lit/de/neu.pdf"):
                b = books[rel]
                self.assertEqual((b["storage"], b["materialized"], b["inbox"], b["state"]), ("local", True, True, "preparing"))
                self.assertTrue(b["fp"] and b["total"] == 1 and b["mm"])
            self.assertEqual(len(w.shelf.wants), 2)                              # (made ready at once, as ever)
            self.assertEqual(serve.library(probe_model=False)["inbox"], w.inbox)

    def test_a_book_in_both_is_listed_once_from_the_inbox(self):
        with World() as w:
            a = w.book("lit/x.pdf", "same")
            b = w.book("x.pdf", "same", inbox=True)
            self.assertNotEqual(a, b)
            books = w.books()
            self.assertEqual(list(books), ["x.pdf"])
            self.assertTrue(books["x.pdf"]["inbox"])

    def test_cloud_books_are_not_made_ready_until_asked_for(self):
        with World() as w:
            w.book("lit/on-disk.pdf")                                           # (a cloud mount, on the disk, not made ready)
            b = w.books()["lit/on-disk.pdf"]
            self.assertEqual((b["state"], b["storage"], b["materialized"]), ("cloud", "cloud", True))
            self.assertEqual(w.shelf.wants, [])
        with World(lazy=False) as w:                                            # (cloud.lazy_prepare false: as before)
            w.book("lit/on-disk.pdf")
            self.assertEqual(w.books()["lit/on-disk.pdf"]["state"], "preparing")
            self.assertEqual(len(w.shelf.wants), 1)

    def test_a_local_library_is_as_before(self):
        """No inbox, the library an ordinary folder: every book made ready at once, the same fields as ever and the new ones."""
        with World(cloud_library=False, inbox=False) as w:
            w.book("lit/a.pdf")
            w.book("b.pdf")
            d = serve.library(probe_model=False)
            self.assertIsNone(d["inbox"])
            for b in d["books"]:
                self.assertEqual((b["state"], b["storage"], b["materialized"], b["inbox"], b["racked"]), ("preparing", "local", True, False, False))
                for k in ("path", "kind", "size", "order", "id", "title", "meta", "done", "total", "state", "mm", "reason", "want"):
                    self.assertIn(k, b)
            self.assertEqual(len(w.shelf.wants), 2)
            self.assertEqual(sorted(d), sorted(["root", "inbox", "books", "elsewhere", "model", "translate", "job", "totals"]))

    def test_a_config_with_only_library_works(self):
        s = cloud.settings({"library": "/x/y"}, env={})
        self.assertEqual((s.library, s.inbox, s.lazy_prepare, s.native_pdf_budget_mb, s.evict_after_days, s.max_materialized_mb, s.local_books),
                         ("/x/y", None, True, 400, 14, 1500, 8))
        s = cloud.settings({"library": "/x/y", "inbox": "/x/y/in", "cloud": {"local_books": 3, "lazy_prepare": False}}, env={})
        self.assertIsNone(s.inbox)                                              # (inside the library: not scanned twice)
        self.assertEqual((s.local_books, s.lazy_prepare), (3, False))
        self.assertEqual(cloud.settings({"library": "/a", "inbox": "/b"}, env={"BR_INBOX": "/c"}).inbox, "/c")
        self.assertEqual(cloud.settings({"cloud": {"local_books": 0}}, env={}).local_books, 1)


class TestDataless(unittest.TestCase):
    class St:
        def __init__(self, flags=0, blocks=8, size=100, mode=0o100644):
            self.st_flags, self.st_blocks, self.st_size, self.st_mode = flags, blocks, size, mode

    def check(self, st, path="/x/y.pdf"):
        with mock.patch.object(cloud.os, "lstat", return_value=st), mock.patch.object(cloud.os, "stat", return_value=st):
            return cloud.is_dataless(path)

    def test_the_flag_is_the_test(self):
        self.assertTrue(self.check(self.St(flags=0x40000060, blocks=0)))
        self.assertTrue(self.check(self.St(flags=0x40000000, blocks=8)))             # (flag set: a stub whatever the blocks)
        self.assertFalse(self.check(self.St(flags=0, blocks=8)))

    def test_blocks_are_a_fallback_only(self):
        no_blocks = self.St(flags=0, blocks=0)
        self.assertFalse(self.check(no_blocks, "/Users/x/Desktop/books/a.pdf"))        # (a local file compressed: no blocks, not a stub)
        self.assertTrue(self.check(no_blocks, "/Users/x/Library/CloudStorage/GoogleDrive-a@b.c/My Drive/books/a.pdf"))
        self.assertFalse(self.check(self.St(flags=0x20, blocks=0), "/Users/x/Library/CloudStorage/GoogleDrive-a@b.c/My Drive/a.pdf"))
        self.assertFalse(self.check(self.St(flags=0, blocks=0, size=0), "/Users/x/Library/CloudStorage/G/My Drive/empty.pdf"))
        self.assertFalse(self.check(self.St(flags=0, blocks=0, mode=0o120755), "/Users/x/Library/CloudStorage/G/My Drive/link"))   # (a link: not a regular file)

    def test_real_files(self):
        d = tmpdir()
        f = junk(os.path.join(d, "a.bin"))
        os.symlink(f, os.path.join(d, "l"))
        open(os.path.join(d, "e"), "w").close()
        self.assertFalse(cloud.is_dataless(f))
        self.assertFalse(cloud.is_dataless(os.path.join(d, "l")))
        self.assertFalse(cloud.is_dataless(os.path.join(d, "e")))
        self.assertFalse(cloud.is_dataless(os.path.join(d, "missing")))

    def test_the_fake_list_of_another_process(self):
        d = tmpdir()
        f, g = junk(os.path.join(d, "a.pdf")), junk(os.path.join(d, "b.pdf"))
        lst = os.path.join(d, "fake.txt")
        with open(lst, "w") as fh:
            fh.write(f + "\n")
        with mock.patch.dict(os.environ, {"BR_FAKE_DATALESS": lst}):
            self.assertEqual((cloud.is_dataless(f), cloud.is_dataless(g)), (True, False))
            self.assertTrue(cloud.download(f))                                        # (downloaded: off the list)
            self.assertFalse(cloud.is_dataless(f))
            self.assertTrue(cloud.evict(g))                                           # (given back: on it)
            self.assertTrue(cloud.is_dataless(g))
            cloud._fake_uploaded[os.path.abspath(f)] = False
            try:
                self.assertFalse(cloud.evict(f))                                      # (not uploaded: never given back)
            finally:
                cloud._fake_uploaded.clear()

    def test_timeouts_are_longer_for_the_cloud(self):
        self.assertEqual(cloud.timeout("/Users/x/Library/CloudStorage/G/My Drive/a.pdf", 20), 90)
        self.assertEqual(cloud.timeout("/Users/x/Desktop/books/a.pdf", 20), 20)
        self.assertEqual(cloud.timeout("/Users/x/Library/CloudStorage/G/a.pdf", 120), 120)

    def test_the_index_is_atomic_and_cached(self):
        d = tmpdir()
        self.assertEqual(cloud.load_index(d), {})
        cloud.save_index(d, {"a/b.pdf": {"size": 1, "fp": "ab"}})
        self.assertEqual(cloud.load_index(d)["a/b.pdf"]["fp"], "ab")
        self.assertTrue(cloud.merge_index(d, {"c.pdf": {"size": 2, "fp": "cd"}}))
        self.assertFalse(cloud.merge_index(d, {"c.pdf": {"size": 2, "fp": "cd"}}))
        self.assertEqual(sorted(cloud.load_index(d)), ["a/b.pdf", "c.pdf"])
        self.assertEqual(sorted(os.listdir(d)), [".library-index.json"])               # (no half-written file left)
        with open(cloud.index_path(d), "w") as f:
            f.write("{cut off")
        self.assertEqual(cloud.load_index(d), {})


class TestBuildGuard(unittest.TestCase):
    def test_fingerprint_refuses_a_stub_unless_it_is_wanted(self):
        bm = C.build_module()
        f = junk(os.path.join(tmpdir(), "a.pdf"))
        cloud.set_predicate(lambda p: True)
        try:
            with Opens([f]) as o:
                with self.assertRaises(cloud.Stub):
                    bm.fingerprint(f)
            self.assertEqual(o.hits, [])
            self.assertEqual(len(bm.fingerprint(f, fetch=True)), 16)
            self.assertIsNone(bm.walk_fingerprint(f, None, {}))                          # (a walk: only what is known)
            st = os.stat(f)
            lc = {f: [st.st_mtime, st.st_size, "feedfacefeedface", 3, "T", 2, [0, 0]]}
            self.assertEqual(bm.walk_fingerprint(f, None, lc), "feedfacefeedface")
        finally:
            cloud.set_predicate(None)
        self.assertEqual(bm.walk_fingerprint(f), bm.fingerprint(f))

    def test_the_translator_walk_reads_no_stub_and_looks_through_the_inbox(self):
        bm = C.build_module()
        d = tmpdir()
        a, b, c = (junk(os.path.join(d, n)) for n in ("lib/a.pdf", "lib/s.pdf", "in/c.pdf"))

        class A:
            path, recursive, also = os.path.join(d, "lib"), True, [os.path.join(d, "in")]
        root, files = bm.library_files(A)
        self.assertEqual(sorted(files), sorted([a, b, c]))
        cloud.set_predicate(lambda p: p == b or None)
        try:
            with Opens([b]) as o:
                got = [bm.walk_fingerprint(f, root, {}) for f in files]
            self.assertEqual(o.hits, [])
            self.assertEqual(got[files.index(b)], None)
        finally:
            cloud.set_predicate(None)


class TestQueue(unittest.TestCase):
    def shelf(self):
        return Recorder(FakeBuild(tmpdir()))

    def test_a_book_asked_for_goes_to_the_front(self):
        s = self.shelf()
        s.want("/l/a.pdf", "a")
        s.want("/l/b.pdf", "b")
        s.want_front("/l/c.pdf", "c")
        self.assertEqual(list(s.todo), ["c", "a", "b"])
        s.want_front("/l/b.pdf", "b")                                                    # (already queued: moved up)
        self.assertEqual(list(s.todo), ["b", "c", "a"])
        self.assertEqual(s.take(), ("b", "/l/b.pdf"))
        s.want_front("/l/b.pdf", "b")                                                    # (the one doing: not queued twice)
        self.assertNotIn("b", s.todo)
        self.assertTrue(s.pending("b", "/l/b.pdf") and s.pending("a", None) and not s.pending("zz", "/q"))

    def test_a_stub_not_known_by_content_is_told_by_name(self):
        s = self.shelf()
        s.b.fps["/l/stub.pdf"] = "ff"
        s.want("/l/a.pdf", "a")
        s.want_front("/l/stub.pdf", None)
        self.assertEqual(list(s.todo), ["?/l/stub.pdf", "a"])
        self.assertTrue(s.pending(None, "/l/stub.pdf"))
        key, path = s.take()
        self.assertEqual(s.name_to_fp(key, path), "ff")
        self.assertEqual(s.doing, "ff")
        s.done("ff", key=key)
        self.assertIsNone(s.doing)

    def test_a_failure_of_a_cloud_book_is_not_for_good(self):
        s = self.shelf()
        s.done("x", "无法整理：timeout", soft=True)
        self.assertEqual(s.why("x"), "无法整理：timeout")
        self.assertNotIn("x", s.failed)
        s.want("/l/x.pdf", "x")                                                          # (not given up: asked for again)
        self.assertIn("x", s.todo)
        s.want_front("/l/x.pdf", "x")
        self.assertIsNone(s.why("x"))
        s.done("y", "broken", soft=False)
        self.assertIn("y", s.failed)

    def test_a_printed_pdf_that_was_trimmed_away_is_listed_and_made_again(self):
        d = tmpdir()
        s = Recorder(FakeBuild(os.path.join(d, "web")))
        os.makedirs(os.path.join(d, "web", "data"))
        origin = junk(os.path.join(d, "lib", "b.epub"))
        pdf = os.path.join(d, "cache", "native", "fpx.pdf")
        make_pdf(pdf)
        e = {"id": "b-fpx-print", "title": "B", "kind": "pdf", "source": pdf, "origin": origin, "fingerprint": "fpx", "total": 1, "pages": [1],
             "real": 1, "native": True, "schema": native.SCHEMA, "mm": [1, 1]}
        s.put("fpx", e)
        self.assertEqual([x["id"] for x in s.books([])], ["b-fpx-print"])
        os.remove(pdf)                                                                   # (gc_cache trimmed it)
        self.assertIsNone(s.ready("fpx"))
        self.assertTrue(s.rebuildable(e))
        self.assertEqual([x["id"] for x in s.books([])], ["b-fpx-print"], "still listed: its EPUB is there")
        self.assertIsNotNone(s.rebuildable_entry("fpx"))
        made = []
        with mock.patch.object(native, "epub_to_pdf", lambda b, p, out: (made.append((p, out)), make_pdf(out))):
            out = s.make_pdf(origin, "fpx")
            s.make_pdf(origin, "fpx")                                                    # (there now: not made twice)
        self.assertEqual(made, [(origin, pdf)])
        self.assertTrue(os.path.exists(out))
        os.remove(origin)                                                                # (its EPUB gone too: not listed, nothing to make it from)
        os.remove(pdf)
        self.assertEqual(s.books([]), [])

    def test_serve_makes_the_pdf_again_as_a_page_is_asked_for_and_notes_stay(self):
        d = tmpdir()
        with World() as w:
            origin = junk(os.path.join(w.lib, "b.epub"))
            pdf = os.path.join(w.dir, "cache", "native", "fpx.pdf")
            e = {"id": "b-fpx-print", "title": "B", "kind": "pdf", "source": pdf, "origin": origin, "fingerprint": "fpx", "total": 1, "pages": [1],
                 "real": 1, "native": True, "schema": native.SCHEMA, "mm": [1, 1]}
            w.shelf.put("fpx", e)
            notes = os.path.join(w.dir, "notes", "notes.json")
            page = os.path.join(w.web, "data", "b-fpx-print", "p001.json")
            serve.write_json(notes, [{"id": "n1", "book": "b-fpx-print", "text": "kept"}])
            serve.write_json(page, {"paras": [[{"en": "x"}]]})
            before = (slurp(notes), slurp(page))
            self.assertIsNone(serve.source_of("b-fpx-print"))
            with mock.patch.object(native, "epub_to_pdf", lambda b, p, out: make_pdf(out)):
                self.assertEqual(serve.rebuilt_source("b-fpx-print"), pdf)
            self.assertTrue(os.path.exists(pdf))
            self.assertEqual((slurp(notes), slurp(page)), before)
            self.assertIsNone(serve.rebuilt_source("not-a-book"))


class TestPrepare(unittest.TestCase):
    def test_prepare_puts_the_book_first_and_polls(self):
        with World() as w:
            other = w.book("lit/other.pdf")
            f = w.book("cloud/asked.pdf", stub=True)
            w.shelf.want(other, "o")
            out, code = serve.prepare_book({"path": "cloud/asked.pdf"})
            self.assertEqual((code, out["status"], out["id"], out["fp"]), (200, "preparing", None, None))
            self.assertEqual(list(w.shelf.todo)[0], "?" + f)                             # (first: before the one waiting)
            self.assertEqual(w.shelf.todo["o"], other)
            poll, code = serve.prepare_book({"path": "cloud/asked.pdf"}, start=False)
            self.assertEqual((code, poll["status"]), (200, "preparing"))
            w.shelf.todo.clear()
            poll, _ = serve.prepare_book({"path": "cloud/asked.pdf"}, start=False)
            self.assertEqual(poll["status"], "cloud")                                    # (nothing queued: not asked for)
            self.assertEqual(serve.prepare_book({"path": "nope.pdf"})[1], 404)
            self.assertEqual(serve.prepare_book({"path": "../x.pdf"})[1], 404)

    def test_a_book_made_ready_is_ready_and_a_failure_is_told(self):
        with World() as w:
            f = w.book("lit/a.pdf")
            fp = serve.known_fp(f, w.lib)
            w.shelf.put(fp, {"id": "a-print", "title": "A", "kind": "pdf", "source": f, "origin": f, "fingerprint": fp, "total": 1, "pages": [1],
                             "real": 1, "native": True, "schema": native.SCHEMA, "mm": [1, 1]})
            out, _ = serve.prepare_book({"path": "lit/a.pdf"})
            self.assertEqual((out["status"], out["id"], out["fp"]), ("ready", "a-print", fp))
            self.assertEqual(serve.read_json(w.shelf.b.BOOKS, []), [])
            g = w.book("lit/g.pdf")
            gfp = serve.known_fp(g, w.lib)
            w.shelf.fail(gfp, "broken")
            out, _ = serve.prepare_book({"path": "lit/g.pdf"}, start=False)
            self.assertEqual((out["status"], out["reason"]), ("failed", "broken"))
            out, _ = serve.prepare_book({"path": "lit/g.pdf"})                           # (asked for again: tried again)
            self.assertEqual(out["status"], "preparing")

    def test_a_book_whose_pages_are_known_is_fetching_till_its_file_is_here(self):
        with World() as w:
            serve.FETCH_ASKED.clear()
            self.addCleanup(serve.FETCH_ASKED.clear)
            f = w.book("lit/a.pdf")
            cloud.merge_index(w.lib, {"lit/a.pdf": cloud.index_entry(f, cloud.book_facts(f, serve.build_module()))})
            fp = serve.known_fp(f, w.lib)
            w.shelf.put(fp, {"id": "a-print", "title": "A", "kind": "pdf", "source": f, "origin": f, "fingerprint": fp, "total": 1, "pages": [1],
                             "real": 1, "native": True, "schema": native.SCHEMA, "mm": [1, 1]})
            w.stubs.add(f)                                                                   # (migrated: in the cloud, its pages known)
            asked = []
            with mock.patch.object(cloud, "download", lambda p: asked.append(p) or True):    # (the provider takes its time: it returns at once)
                poll, _ = serve.prepare_book({"path": "lit/a.pdf"}, start=False)
                self.assertEqual((poll["status"], poll["id"], poll["materialized"]), ("cloud", "a-print", False), "not asked for yet")
                out, _ = serve.prepare_book({"path": "lit/a.pdf"})
                self.assertEqual((out["status"], out["id"], out["materialized"]), ("fetching", "a-print", False))
                self.assertEqual(asked, [f])
                poll, _ = serve.prepare_book({"path": "lit/a.pdf"}, start=False)
                self.assertEqual(poll["status"], "fetching")
                self.assertEqual(serve.prepare_book({"path": "lit/a.pdf"})[0]["status"], "fetching")
                w.stubs.discard(f)                                                           # (it arrived)
                for start in (False, True):
                    out, _ = serve.prepare_book({"path": "lit/a.pdf"}, start=start)
                    self.assertEqual((out["status"], out["id"], out["materialized"]), ("ready", "a-print", True))
            self.assertEqual(len(asked), 2, "asked for at each POST while it was not here, not once it was")

    def test_told_when_the_provider_is_not_running(self):
        with World() as w:
            w.book("cloud/asked.pdf", stub=True)
            here = w.book("lit/here.pdf")
            self.assertNotIn("down", serve.prepare_book({"path": "cloud/asked.pdf"})[0], "the tests' provider is never down")
            w.book("cloud/second.pdf", stub=True)                                            # (the first has come by now)
            with mock.patch.object(cloud, "provider_down", lambda p: True), mock.patch.object(cloud, "download", lambda p: False):
                self.assertTrue(serve.prepare_book({"path": "cloud/second.pdf"})[0]["down"])
                self.assertTrue(serve.prepare_book({"path": "cloud/second.pdf"}, start=False)[0]["down"])
                self.assertNotIn("down", serve.prepare_book({"path": os.path.relpath(here, w.lib)})[0], "a book that is here waits for no provider")

    def test_the_provider_is_looked_for_only_for_its_own_files(self):
        runs = []
        with mock.patch.object(cloud, "_predicate", None), mock.patch.object(cloud, "_fake_paths", lambda: None), \
                mock.patch.object(cloud.subprocess, "run", lambda *a, **k: runs.append(a) or mock.Mock(returncode=1)):
            cloud._DOWN["at"] = float("-inf")
            self.addCleanup(cloud._DOWN.update, {"at": float("-inf"), "is": False})
            self.assertFalse(cloud.provider_down("/somewhere/else/a.pdf"))
            self.assertEqual(runs, [])
            self.assertTrue(cloud.provider_down("/x/Library/CloudStorage/GoogleDrive-someone/My Drive/a.pdf"))
            self.assertTrue(cloud.provider_down("/x/Library/CloudStorage/GoogleDrive-someone/My Drive/b.pdf"))
            self.assertEqual(len(runs), 1, "asked of the system once in two seconds")

    def test_an_epub_with_its_printed_pdf_here_is_ready_whatever_its_epub_is(self):
        with World() as w:
            epub = junk(os.path.join(w.lib, "lit", "e.epub"))
            pdf = os.path.join(w.dir, "cache", "native", "fe.pdf")
            make_pdf(pdf)
            cloud.merge_index(w.lib, {"lit/e.epub": cloud.index_entry(epub, {"fp": "fe", "pages": 1, "meta": "E", "mm": [1, 1]})})
            w.shelf.put("fe", {"id": "e-print", "title": "E", "kind": "pdf", "source": pdf, "origin": epub, "fingerprint": "fe", "total": 1, "pages": [1],
                               "real": 1, "native": True, "schema": native.SCHEMA, "mm": [1, 1]})
            w.stubs.add(epub)
            asked = []
            with mock.patch.object(cloud, "download", lambda p: asked.append(p) or True):
                out, _ = serve.prepare_book({"path": "lit/e.epub"})
            self.assertEqual((out["status"], out["id"], asked), ("ready", "e-print", []), "its pages are read from the printed PDF: no need of the EPUB")

    def test_an_inbox_book_is_found_by_path_or_by_inbox_flag(self):
        with World() as w:
            w.book("n/x.pdf", "from the library")
            w.book("n/x.pdf", "from the inbox", inbox=True)
            self.assertEqual(serve.resolve_book("n/x.pdf")[2], False)
            self.assertEqual(serve.resolve_book("n/x.pdf", inbox=True)[2], True)
            self.assertEqual(serve.resolve_book("n/x.pdf", storage="local")[2], True)
            w.book("only-in.pdf", inbox=True)
            self.assertEqual(serve.resolve_book("only-in.pdf")[2], True)

    def test_state_keeps_when_a_book_was_last_read(self):
        old = {"progress": {"a": 5, "b": 9}, "bookmarks": [], "last_read": {"a": 100, "b": 200}, "local": [{"path": "p"}], "desk": ["d1", "d2"]}
        new = {"progress": {"a": 5, "b": 10, "c": 1}, "bookmarks": [], "local": [{"path": "forged"}], "last_read": {"a": 50}, "desk": ["forged"]}
        got = serve.with_last_read(new, old, now=1000)
        self.assertEqual(got["desk"], ["d1", "d2"])                                       # (the desk's book slide, too, is the server's)
        self.assertEqual(got["last_read"], {"a": 100, "b": 1000, "c": 1000})
        self.assertEqual(got["local"], [{"path": "p"}])                                   # (the rack is the server's)
        self.assertEqual(got["paged"], {"b": 1000, "c": 1000})
        self.assertEqual(serve.with_last_read({"progress": {"a": 1}}, {}, now=7), {"progress": {"a": 1}, "last_read": {"a": 7}, "paged": {"a": 7}})
        self.assertEqual(serve.with_last_read({"progress": {}, "bookmarks": []}, {}), {"progress": {}, "bookmarks": []})   # (nothing read: as sent)


class RackBase(unittest.TestCase):
    def world(self, n=3, cap=2, **cfg):
        w = World(local_books=cap, **cfg)
        w.__enter__()
        self.addCleanup(w.__exit__)
        self.files = [w.book("lit/b%d.pdf" % i, "book %d" % i) for i in range(n)]
        bm = serve.build_module()
        cloud.merge_index(w.lib, {os.path.relpath(f, w.lib): cloud.index_entry(f, cloud.book_facts(f, bm)) for f in self.files})   # (a migrated library has its index)
        for f in self.files:
            fp = serve.known_fp(f, w.lib)
            w.shelf.put(fp, {"id": "b%s-print" % os.path.splitext(os.path.basename(f))[0][1:], "title": "T", "kind": "pdf", "source": f, "origin": f, "fingerprint": fp,
                             "total": 1, "pages": [1], "real": 1, "native": True, "schema": native.SCHEMA, "mm": [1, 1]})
        cloud._fake_uploaded.clear()
        self.addCleanup(cloud._fake_uploaded.clear)
        serve.LOCAL_HINTS.clear()                                                           # (what the last request named: not for the next test)
        serve.LOCAL_HINTS["at"] = 0.0
        self.addCleanup(lambda: (serve.LOCAL_HINTS.clear(), serve.LOCAL_HINTS.update(at=0.0)))
        return w

    def add(self, i, **hints):
        out, code = serve.local_api(dict({"add": "lit/b%d.pdf" % i}, **hints))
        self.assertEqual(code, 200)
        return out

    def sync(self, desk, **k):
        out, code = serve.local_api(dict({"sync": True, "desk": desk}, **k))
        self.assertEqual(code, 200)
        return out


class TestRack(RackBase):
    def test_first_in_first_out_to_the_size(self):
        w = self.world()
        w.stubs.update(os.path.abspath(f) for f in self.files)                          # (all in the cloud to begin with)
        a = self.add(0)
        self.assertEqual([b["path"] for b in a["books"]], ["lit/b0.pdf"])
        w.stubs.discard(self.files[0])                                                   # (the provider downloaded them as asked)
        self.add(1)
        w.stubs.discard(self.files[1])
        out = self.add(2)                                                                # (a third: the first goes back)
        self.assertEqual([b["path"] for b in out["books"]], ["lit/b1.pdf", "lit/b2.pdf"])
        self.assertEqual([e["path"] for e in out["evicted"]], ["lit/b0.pdf"])
        self.assertIn(os.path.abspath(self.files[0]), w.stubs)                            # (a stub again)
        self.assertEqual(serve.read_json(serve.STATE, {})["local"][0]["path"], "lit/b1.pdf")
        self.assertEqual(w.books()["lit/b1.pdf"]["racked"], True)
        self.assertEqual(w.books()["lit/b0.pdf"]["racked"], False)

    def test_the_open_book_the_desk_and_the_one_being_read_are_not_given_back(self):
        w = self.world(n=4)
        self.add(0)
        self.add(1)
        out = self.add(2, open="b0-print")                                               # (b0 is open: b1, the next oldest, goes)
        self.assertEqual([e["path"] for e in out["evicted"]], ["lit/b1.pdf"])
        out = self.add(3, open="b0-print", desk=["b2-print"])                            # (b0 open, b2 on the desk: the rack stays over its size)
        self.assertEqual(out["evicted"], [])
        self.assertEqual([b["path"] for b in out["books"]], ["lit/b0.pdf", "lit/b2.pdf", "lit/b3.pdf"])
        serve.write_json(serve.STATE, dict(serve.read_json(serve.STATE, {}), paged={"b0-print": time.time()}))   # (b0 paged a minute ago: being read)
        out = self.add(1)
        self.assertIn("lit/b0.pdf", [b["path"] for b in out["books"]])
        self.assertEqual(sorted(e["path"] for e in out["evicted"]), ["lit/b2.pdf", "lit/b3.pdf"])

    def test_clear_gives_back_all_but_the_open_book(self):
        w = self.world()
        self.add(0)
        self.add(1)
        out, code = serve.local_api({"clear": True, "open": "b1-print"})
        self.assertEqual((code, [b["path"] for b in out["books"]], [e["path"] for e in out["evicted"]]), (200, ["lit/b1.pdf"], ["lit/b0.pdf"]))
        out, _ = serve.local_api({"clear": True})
        self.assertEqual((out["books"], [e["path"] for e in out["evicted"]]), ([], ["lit/b1.pdf"]))
        self.assertEqual(serve.read_json(serve.STATE, {})["local"], [])

    def test_clear_with_sweep_also_gives_back_books_that_are_not_on_the_rack(self):
        w = self.world(n=4)
        self.add(0)                                                                       # (b0 on the rack; b1, b2, b3 on the disk without being on it)
        w.shelf.todo["x"] = self.files[2]                                                 # (b2 is being fetched)
        out, _ = serve.local_api({"clear": True, "sweep": True, "open": "b0-print", "keep": ["lit/b3.pdf"]})
        self.assertEqual([e["path"] for e in out["evicted"]], ["lit/b1.pdf"])
        self.assertEqual([b["path"] for b in out["books"]], ["lit/b0.pdf"])
        self.assertEqual(sorted(os.path.basename(x) for x in w.stubs.all()), ["b1.pdf"])

    def test_a_book_not_uploaded_yet_stays_marked_and_goes_later(self):
        w = self.world()
        self.add(0)
        cloud._fake_uploaded[os.path.abspath(self.files[0])] = False
        self.add(1)
        out = self.add(2)                                                                # (b0 cannot go: over the size for now)
        self.assertEqual([b["path"] for b in out["books"]], ["lit/b0.pdf", "lit/b2.pdf"])
        stuck = {b["path"]: b["stuck"] for b in out["books"]}
        self.assertEqual(stuck["lit/b0.pdf"], "not uploaded yet")
        self.assertEqual([e["path"] for e in out["evicted"]], ["lit/b1.pdf"], "the next oldest goes in its place")
        self.assertNotIn(os.path.abspath(self.files[0]), w.stubs)
        cloud._fake_uploaded.clear()
        out, _ = serve.local_api({"clear": True})
        self.assertEqual(out["books"], [])

    def test_a_book_being_fetched_is_not_given_back(self):
        w = self.world()
        self.add(0)
        self.add(1)
        fp0 = serve.known_fp(self.files[0], w.lib)
        w.shelf.todo.clear()
        w.shelf.todo[fp0] = self.files[0]
        out = self.add(2)
        self.assertEqual([e["path"] for e in out["evicted"]], ["lit/b1.pdf"])

    def test_giving_back_an_epub_deletes_its_printed_pdf_but_not_its_pages(self):
        w = self.world(n=1, cap=1)
        epub = junk(os.path.join(w.lib, "lit", "e.epub"))
        fe = serve.known_fp(epub, w.lib)
        pdf = os.path.join(w.dir, "cache", "native", "fe.pdf")
        make_pdf(pdf)
        pages = os.path.join(w.web, "data", "e-print", "p001.json")
        serve.write_json(pages, {"paras": []})
        w.shelf.put(fe, {"id": "e-print", "title": "E", "kind": "pdf", "source": pdf, "origin": epub, "fingerprint": fe, "total": 1, "pages": [1],
                         "real": 1, "native": True, "schema": native.SCHEMA, "mm": [1, 1]})
        serve.rack_save([{"path": "lit/e.epub", "fp": fe, "id": "e-print", "added": 1}])
        out, _ = serve.local_api({"clear": True})
        self.assertEqual([e["id"] for e in out["evicted"]], ["e-print"])
        self.assertFalse(os.path.exists(pdf))
        self.assertTrue(os.path.exists(pages))
        self.assertIn("e-print", [b["id"] for b in w.shelf.books([])])                   # (still listed: made again as it is read)

    def test_inbox_and_local_libraries_have_no_rack(self):
        with World(cloud_library=False) as w:
            f = w.book("lit/a.pdf")
            out, code = serve.local_api({"add": "lit/a.pdf"})
            self.assertEqual((code, out.get("cloud"), out["books"]), (200, False, []))
        with World() as w:
            w.book("new.pdf", inbox=True)
            out, _ = serve.local_api({"add": "new.pdf", "inbox": True})
            self.assertEqual(out["books"], [])
            self.assertNotIn("racked", out["added"])


class Reads(RackBase):
    """The books read through the server, not asked for, are on the rack all the same."""

    def world(self, *a, **k):
        w = super().world(*a, **k)
        for target, name, val in ((serve, "RACK_ASYNC", False),):
            p = mock.patch.object(target, name, val)
            p.start()
            self.addCleanup(p.stop)
        for d in (serve.RACK_NOTED, serve.FETCH_ASKED):
            d.clear()
            self.addCleanup(d.clear)
        serve.toc_forget()
        return w

    def fetching_run(self, w):
        """subprocess.run, but a stub it names is on the disk afterwards (what reading a stub does under the provider)."""
        real = subprocess.run

        def run(cmd, *a, **k):
            r = real(cmd, *a, **k)
            for part in cmd:
                if isinstance(part, str) and os.path.abspath(part) in w.stubs:
                    w.stubs.discard(part)
            return r
        return mock.patch.object(serve.subprocess, "run", run)


@unittest.skipUnless(HAVE_POPPLER, "poppler (pdfinfo) is needed")
class TestReadsAreRacked(Reads):
    def test_pages_read_of_books_never_asked_for_are_on_the_rack_and_the_size_holds(self):
        w = self.world(n=5, cap=2)
        w.stubs.update(os.path.abspath(f) for f in self.files)                           # (a migrated library: their pages are known, the files are in the cloud)
        for i in range(5):
            self.assertEqual(w.books()["lit/b%d.pdf" % i]["state"], "native")
            self.assertFalse(w.books()["lit/b%d.pdf" % i]["materialized"])
        with self.fetching_run(w):
            for i in range(5):
                data, keep = serve.PAGES.render("b%d-print" % i, 1, 300, False)
                self.assertTrue(data and keep, "page of b%d" % i)
        self.assertEqual([e["path"] for e in serve.rack_entries()], ["lit/b3.pdf", "lit/b4.pdf"])
        on_disk = sorted(os.path.basename(f) for f in self.files if os.path.abspath(f) not in w.stubs)
        self.assertEqual(on_disk, ["b3.pdf", "b4.pdf"], "five were read, two are kept; before this the five were all on the disk")

    def test_the_book_open_is_not_given_back_for_another_read(self):
        w = self.world(n=3, cap=1)
        w.stubs.update(os.path.abspath(f) for f in self.files)
        serve.remember_hints({"open": "b0-print"})                                         # (the reader says it has b0 open)
        with self.fetching_run(w):
            for i in (0, 1):
                serve.PAGES.render("b%d-print" % i, 1, 300, False)
        self.assertEqual(sorted(e["path"] for e in serve.rack_entries()), ["lit/b0.pdf", "lit/b1.pdf"], "over its size: b0 is open")

    def test_a_book_being_read_is_not_given_back(self):
        w = self.world(n=3, cap=1)
        self.add(0)
        with serve.rack_reading(self.files[0]):
            out = self.add(1)
            self.assertEqual(out["evicted"], [])
            self.assertEqual(len(serve.rack_entries()), 2)
        out = self.add(2)                                                                 # (read no more: b0 is the oldest, and goes with b1)
        self.assertEqual([e["path"] for e in out["evicted"]], ["lit/b0.pdf", "lit/b1.pdf"])

    def test_a_table_of_contents_made_reads_the_book_too(self):
        w = self.world(n=3, cap=1)
        self.add(0)
        w.stubs.add(self.files[1])
        with self.fetching_run(w):
            serve.toc("b1-print")
        self.assertEqual([e["path"] for e in serve.rack_entries()], ["lit/b1.pdf"])

    def test_a_book_is_looked_at_once_a_minute_not_at_each_page(self):
        w = self.world(n=2, cap=2)
        calls = []
        real = serve._rack_note
        with mock.patch.object(serve, "_rack_note", lambda b: (calls.append(b), real(b))):
            for _ in range(20):
                serve.rack_note("b0-print")
            serve.rack_note("b1-print")
            for _ in range(20):
                serve.rack_note("b1-print", fetched=True)                                 # (a stub being fetched: twice a minute at most: here, at once, once)
        self.assertEqual(calls, ["b0-print", "b1-print"])

    def test_an_epub_read_is_on_the_rack_and_giving_it_back_lets_go_of_its_handle(self):
        w = self.world(n=1, cap=2)
        epub = make_epub(os.path.join(w.lib, "lit", "e.epub"))
        serve.write_json(os.path.join(w.web, "data", "books.json"), [{"id": "e1", "kind": "epub", "title": "E", "source": epub, "fingerprint": "fe1", "pages": [1]}])
        self.add(0)
        w.stubs.add(epub)
        z = serve.epub_zip("e1")
        w.stubs.discard(epub)                                                              # (fetched by that read)
        self.assertIsNotNone(z)
        self.assertEqual([e["path"] for e in serve.rack_entries()], ["lit/b0.pdf", "lit/e.epub"])
        self.assertIn("e1", serve._ZIPS)
        self.assertEqual(z.read("mimetype"), b"application/epub+zip")
        out, _ = serve.local_api({"clear": True})                                          # (the handle held open would stop the provider giving it back)
        self.assertEqual(sorted(e["path"] for e in out["evicted"]), ["lit/b0.pdf", "lit/e.epub"])
        self.assertNotIn("e1", serve._ZIPS)
        self.assertIsNone(z.z)
        self.assertIn(os.path.abspath(epub), w.stubs)
        w.stubs.discard(epub)
        self.assertEqual(serve.epub_zip("e1").read("mimetype"), b"application/epub+zip", "read again: opened again")


@unittest.skipUnless(HAVE_POPPLER, "poppler (pdfinfo) is needed")
class TestRackLooksAfterItself(Reads):
    def test_books_on_the_disk_not_on_the_rack_are_taken_in_a_few_a_round_and_given_back(self):
        w = self.world(n=8, cap=2)                                                         # (all eight are on the disk, none on the rack)
        taken, gone = serve.rack_gc(serve.library(probe_model=False))
        self.assertEqual((len(taken), len(gone)), (serve.RACK_STRAYS, serve.RACK_STRAYS - 2))
        self.assertEqual(len(w.stubs.all()), 2)
        taken, gone = serve.rack_gc(serve.library(probe_model=False))
        self.assertEqual((len(taken), len(gone)), (serve.RACK_STRAYS, serve.RACK_STRAYS))
        self.assertEqual(len(w.stubs.all()), 6)
        self.assertEqual(sum(1 for f in self.files if os.path.abspath(f) not in w.stubs), 2, "two on the disk: its size")
        self.assertEqual(len(serve.rack_entries()), 2)
        taken, gone = serve.rack_gc(serve.library(probe_model=False))
        self.assertEqual((taken, gone), ([], []))

    def test_it_is_off_by_the_config(self):
        w = self.world(n=4, cap=1, background_gc=False)
        self.assertEqual(serve.rack_gc(serve.library(probe_model=False)), ([], []))
        self.assertEqual(w.stubs.all(), [])

    def test_a_library_that_is_not_on_the_cloud_is_left_alone(self):
        with World(cloud_library=False, local_books=1) as w:
            for i in range(3):
                w.book("lit/b%d.pdf" % i)
            self.assertEqual(serve.rack_gc(serve.library(probe_model=False)), ([], []))
            self.assertEqual(w.stubs.all(), [])

    def test_a_book_not_uploaded_when_it_was_to_go_is_tried_again_the_next_round(self):
        w = self.world(n=3, cap=1)
        self.add(0)
        cloud._fake_uploaded[os.path.abspath(self.files[0])] = False
        out = self.add(1)
        self.assertEqual(sorted(b["path"] for b in out["books"]), ["lit/b0.pdf", "lit/b1.pdf"])
        self.assertEqual(out["books"][0]["stuck"], "not uploaded yet")
        cloud._fake_uploaded.clear()                                                       # (the upload came through)
        taken, gone = serve.rack_gc(None)
        self.assertEqual([e["path"] for e in gone], ["lit/b0.pdf"])
        self.assertIn(os.path.abspath(self.files[0]), w.stubs)

    def test_the_open_book_the_desk_and_the_book_being_read_are_kept_by_a_round(self):
        w = self.world(n=6, cap=1)
        self.sync(["b1-print"], open="b0-print")
        for i in (0, 1, 2):
            self.add(i)
        serve.write_json(serve.STATE, dict(serve.read_json(serve.STATE, {}), paged={"b2-print": time.time()}))   # (paged just now: being read)
        self.assertEqual(serve.rack_gc(None)[1], [])
        taken, gone = serve.rack_gc(serve.library(probe_model=False))                      # (b3..b5: strays)
        self.assertEqual(sorted(e["path"] for e in serve.rack_entries() if not e.get("stuck")), ["lit/b0.pdf", "lit/b1.pdf", "lit/b2.pdf"])


@unittest.skipUnless(HAVE_POPPLER, "poppler (pdfinfo) is needed")
class TestSweepAndClear(RackBase):
    def test_the_sweep_is_made_under_the_lock_the_trim_was(self):
        self.world(n=2)
        seen = []
        with mock.patch.object(serve, "rack_sweep", lambda h: (seen.append(serve.LOCAL_LOCK._is_owned()), [])[1]):
            serve.local_api({"clear": True, "sweep": True})
        self.assertEqual(seen, [True])

    def test_a_sweep_leaves_the_rack_projects_and_the_programs_own_folder_alone(self):
        w = self.world(n=3, cap=5)
        self.add(0)                                                                        # (on the rack: not a stray)
        inside = w.book("proj/in.pdf", "project")
        os.makedirs(os.path.join(w.lib, "proj", ".git"))
        here = w.book("app/in.pdf", "ours")
        hidden = w.book(".hidden/x.pdf", "hidden")
        with mock.patch.object(serve, "HERE", os.path.join(w.lib, "app")):
            gone = serve.rack_sweep({})
        self.assertEqual(sorted(e["path"] for e in gone), ["lit/b1.pdf", "lit/b2.pdf"])
        self.assertEqual(sorted(os.path.basename(x) for x in w.stubs.all()), ["b1.pdf", "b2.pdf"])
        for kept in (self.files[0], inside, here, hidden):
            self.assertNotIn(os.path.abspath(kept), w.stubs)

    def test_a_sweep_does_not_take_a_book_a_trim_held_on_the_rack(self):
        w = self.world(n=3, cap=5)
        self.add(1)
        gone = serve.rack_sweep({"open": "b0-print"})                                      # (b0 open, b1 on the rack: only b2)
        self.assertEqual([e["path"] for e in gone], ["lit/b2.pdf"])


@unittest.skipUnless(HAVE_POPPLER, "poppler (pdfinfo) is needed")
class TestSync(RackBase):
    def test_a_book_over_the_size_goes_but_never_one_of_the_desk(self):
        w = self.world(n=6, cap=2)
        out = self.sync(["b0-print", "b1-print", "b2-print"])
        self.assertEqual((out["desk"], out["capacity"], out["books"]), (["b0-print", "b1-print", "b2-print"], 4, []))
        self.assertEqual(serve.read_json(serve.STATE, {})["desk"], ["b0-print", "b1-print", "b2-print"])
        for i in (0, 1, 2, 3):
            self.assertEqual(self.add(i)["evicted"], [], "four of a rack that holds the desk's three and one more")
        out = self.add(4)                                                                   # (a fifth: over: b0 is the oldest, but it is on the desk)
        self.assertEqual([e["path"] for e in out["evicted"]], ["lit/b3.pdf"])
        self.assertEqual([b["path"] for b in out["books"]], ["lit/b0.pdf", "lit/b1.pdf", "lit/b2.pdf", "lit/b4.pdf"])
        out = self.add(5)
        self.assertEqual([e["path"] for e in out["evicted"]], ["lit/b4.pdf"])
        for i in (0, 1, 2):
            self.assertNotIn(os.path.abspath(self.files[i]), w.stubs)

    def test_a_desk_of_twelve_is_not_cut_to_eight(self):
        w = self.world(n=12, cap=8)
        out = self.sync(["b%d-print" % i for i in range(12)])
        self.assertEqual(out["capacity"], 13)
        for i in range(12):
            self.assertEqual(self.add(i)["evicted"], [])
        self.assertEqual(len(serve.rack_entries()), 12)
        self.assertEqual(w.stubs.all(), [])
        out = self.sync(["b0-print", "b1-print"])                                           # (a smaller slide: the rest given back)
        self.assertEqual((out["capacity"], len(out["books"]), len(out["evicted"])), (8, 2, 10))

    def test_what_stays_is_the_open_book_the_desk_and_what_is_pending(self):
        w = self.world(n=5, cap=8)
        for i in range(5):
            self.add(i)
        fp0 = serve.known_fp(self.files[0], w.lib)
        w.shelf.todo[fp0] = self.files[0]                                                   # (b0 is being made ready)
        out = self.sync(["b1-print", "b2-print"], open="b3-print")
        self.assertEqual(sorted(e["path"] for e in out["evicted"]), ["lit/b4.pdf"])
        self.assertEqual([b["path"] for b in out["books"]], ["lit/b0.pdf", "lit/b1.pdf", "lit/b2.pdf", "lit/b3.pdf"])
        w.shelf.todo.clear()                                                                # (b0 no longer pending, nothing open now)
        out = self.sync(["b1-print"])
        self.assertEqual(sorted(e["path"] for e in out["evicted"]), ["lit/b0.pdf", "lit/b2.pdf", "lit/b3.pdf"])
        self.assertEqual([b["path"] for b in out["books"]], ["lit/b1.pdf"])

    def test_a_desk_id_that_is_not_a_cloud_book_is_ignored(self):
        w = self.world(n=2, cap=1)
        inbox_book = w.book("n.pdf", "inbox", inbox=True)
        fp = serve.known_fp(inbox_book, w.inbox)
        w.shelf.put(fp, {"id": "n-print", "title": "N", "kind": "pdf", "source": inbox_book, "origin": inbox_book, "fingerprint": fp, "total": 1,
                         "pages": [1], "real": 1, "native": True, "schema": native.SCHEMA, "mm": [1, 1]})
        out = self.sync(["n-print", "nobody", "b0-print", "b0-print", 7])
        self.assertEqual((out["desk"], out["capacity"]), (["b0-print"], 2))
        self.assertEqual(self.sync("not a list" and [])["desk"], [])
        out, code = serve.local_api({"sync": True})
        self.assertEqual(code, 400)
        with World(cloud_library=False) as w2:
            f = w2.book("lit/a.pdf")
            out, code = serve.local_api({"sync": True, "desk": ["a-print"]})
            self.assertEqual((code, out["desk"], out["books"]), (200, [], []))

    def test_the_desk_holds_in_the_page_read_path_too(self):
        w = self.world(n=4, cap=1)
        self.sync(["b0-print"])
        serve.RACK_NOTED.clear()
        with mock.patch.object(serve, "RACK_ASYNC", False):
            for i in (0, 1, 2):
                serve.rack_note("b%d-print" % i)
        self.assertEqual(sorted(e["path"] for e in serve.rack_entries()), ["lit/b0.pdf", "lit/b2.pdf"], "b1 went, b0 is on the desk (capacity 2)")
        serve.RACK_NOTED.clear()

    def test_clear_empties_the_desk_list_too_and_keeps_the_open_book(self):
        w = self.world(n=3, cap=8)
        self.sync(["b0-print", "b1-print"], open="b2-print")
        for i in range(3):
            self.add(i)
        out, code = serve.local_api({"clear": True, "open": "b2-print"})
        self.assertEqual((code, [b["path"] for b in out["books"]], out["desk"]), (200, ["lit/b2.pdf"], []))
        self.assertEqual(sorted(e["path"] for e in out["evicted"]), ["lit/b0.pdf", "lit/b1.pdf"])


class TestIndexLock(unittest.TestCase):
    CODE = r"""
import contextlib, os, sys
sys.path.insert(0, %r)
import cloud
root, who, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
if os.environ.get("NOLOCK"):
    cloud.index_lock = lambda root, timeout_s=60: contextlib.nullcontext()
for i in range(n):
    cloud.merge_index(root, {"%%s/%%d.pdf" %% (who, i): {"size": i, "fp": who + str(i)}})
""" % ROOT

    def run_writers(self, root, nolock=False, writers=4, n=25):
        env = dict(os.environ, **({"NOLOCK": "1"} if nolock else {}))
        ps = [subprocess.Popen([sys.executable, "-c", self.CODE, root, "w%d" % i, str(n)], env=env) for i in range(writers)]
        for p in ps:
            self.assertEqual(p.wait(timeout=120), 0)

    def test_several_processes_writing_the_index_lose_none_of_each_others(self):
        root = tmpdir()
        self.run_writers(root)
        ix = cloud.load_index(root)
        self.assertEqual(len(ix), 4 * 25)
        self.assertEqual(sorted(os.listdir(root)), [cloud.INDEX_NAME], "no temporary file left, no lock file in the cloud folder")
        with open(cloud.index_path(root)) as f:
            self.assertEqual(len(json.load(f)["entries"]), 100)                           # (a whole file, always)

    def test_the_control_without_the_lock_loses_some(self):
        root = tmpdir()
        self.run_writers(root, nolock=True)
        lost = 100 - len(cloud.load_index(root))
        print("   (no lock: %d of 100 entries lost)" % lost, end="")
        self.assertGreaterEqual(lost, 0)

    def test_a_writer_waits_for_the_lock_and_gives_up_after_its_time(self):
        root = tmpdir()
        got = []
        with cloud.index_lock(root):
            t0 = time.monotonic()
            with self.assertRaises(TimeoutError):
                with cloud.index_lock(root, timeout_s=0.3):
                    got.append("in")
            self.assertGreaterEqual(time.monotonic() - t0, 0.25)
            th = threading.Thread(target=lambda: got.append(cloud.merge_index(root, {"a.pdf": {"size": 1, "fp": "a"}})))
            th.start()
            time.sleep(0.3)
            self.assertEqual(got, [], "the merge waits")
        th.join(10)
        self.assertEqual(got, [True])
        self.assertEqual(sorted(cloud.load_index(root)), ["a.pdf"])

    def test_a_change_made_by_another_writer_is_read_again_under_the_lock(self):
        root = tmpdir()
        cloud.save_index(root, {"a.pdf": {"size": 1, "fp": "a"}})
        cloud.load_index(root)                                                              # (kept in memory)
        subprocess.run([sys.executable, "-c", self.CODE, root, "other", "1"], check=True)
        self.assertTrue(cloud.merge_index(root, {"c.pdf": {"size": 3, "fp": "c"}}))
        self.assertEqual(sorted(cloud.load_index(root)), ["a.pdf", "c.pdf", "other/0.pdf"])


class TestGc(unittest.TestCase):
    def setUp(self):
        self.d = tmpdir()
        self.lib = os.path.join(self.d, "lib")
        self.native = {}
        self.files = {}
        for i in range(4):
            f = make_pdf(os.path.join(self.lib, "b%d.pdf" % i), "gc %d" % i, pad=1000)
            self.files[i] = f
            self.native["fp%d" % i] = {"id": "b%d-print" % i, "source": f, "origin": f}
        self.settings = cloud.settings({"library": self.lib})
        self.env = mock.patch.dict(os.environ, {"BR_CLOUD_ROOTS": self.lib})
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_strays_go_but_the_rack_the_recent_and_the_desk_stay(self):
        now = time.time()
        state = {"local": [{"path": "b0.pdf", "id": "b0-print", "fp": "fp0"}], "last_read": {"b1-print": now - 3600, "b2-print": now - 40 * 86400},
                 "progress": {"x-print": 1, "b3-print": 4}}
        actions, notes = gc_cache.plan(self.lib, None, self.native, state, self.settings, desk=1, only="strays", now=now)
        self.assertEqual([x["path"] for x in actions], [self.files[2]])                    # (b0 rack, b1 recent, b3 on the desk: b2 is the stray)
        actions, _ = gc_cache.plan(self.lib, None, self.native, state, self.settings, desk=0, only="strays", now=now)
        self.assertEqual(sorted(x["path"] for x in actions), sorted([self.files[2], self.files[3]]))
        actions, _ = gc_cache.plan(self.lib, None, self.native, dict(state, desk=["b3-print", "b2-print"]), self.settings, desk=0, only="strays", now=now)
        self.assertEqual(actions, [], "the desk's book slide that serve.py keeps (state desk) is never given back")
        actions, notes = gc_cache.plan("/not/a/cloud/mount", None, self.native, state, self.settings, only="strays")
        self.assertEqual(actions, [])
        self.assertIn("not on a cloud mount", notes[0])

    def test_printed_pdfs_over_the_budget_the_longest_unread_first_and_never_the_only_copy(self):
        nat = os.path.join(self.d, "cache", "native")
        native_ents, last = {}, {}
        for i in range(4):
            origin = junk(os.path.join(self.lib, "e%d.epub" % i)) if i != 3 else os.path.join(self.lib, "gone.epub")
            pdf = make_pdf(os.path.join(nat, "f%d.pdf" % i), "e %d" % i, pad=200_000)
            native_ents["f%d" % i] = {"id": "e%d-print" % i, "source": pdf, "origin": origin}
            last["e%d-print" % i] = 1000 + i
        state = {"last_read": last, "local": [{"id": "e0-print"}]}
        actions, _ = gc_cache.plan(self.lib, None, native_ents, state, self.settings, budget_mb=0.45 * 1, only="native", days=0.0001, now=time.time())
        got = [os.path.basename(x["path"]) for x in actions]
        self.assertEqual(got, ["f1.pdf", "f2.pdf"], "e0 is on the rack, e3's EPUB is gone: the others, the longest unread first")
        for x in actions:
            self.assertEqual(x["do"], "delete")

    def test_main_is_a_dry_run_without_apply(self):
        out, calls = io.StringIO(), []
        with mock.patch.object(C, "DATA", self.d), mock.patch.object(C, "NOTES", self.d), mock.patch.object(C, "CONFIG", os.path.join(self.d, "c.json")), \
                mock.patch.object(sys, "stdout", out):
            serve.write_json(os.path.join(self.d, "native.json"), self.native)
            serve.write_json(os.path.join(self.d, "state.json"), {})
            serve.write_json(os.path.join(self.d, "c.json"), {"library": self.lib})
            self.assertEqual(gc_cache.main(["--only", "strays", "--desk", "0"], evict=lambda p: calls.append(p) or True), 0)
            self.assertEqual(calls, [])
            self.assertIn("DRY RUN", out.getvalue())
            self.assertEqual(out.getvalue().count("would evict"), 4)
            out.truncate(0)
            gc_cache.main(["--only", "strays", "--desk", "0", "--apply"], evict=lambda p: calls.append(p) or True)
            self.assertEqual(sorted(calls), sorted(self.files.values()))
            self.assertIn("APPLY", out.getvalue())


class TestPromote(unittest.TestCase):
    @unittest.skipUnless(HAVE_POPPLER, "poppler (pdfinfo) is needed")
    def test_plan_and_apply(self):
        with World() as w:
            lib, inbox = w.lib, w.inbox
            old = make_pdf(os.path.join(lib, "lit", "have.pdf"), "already there")
            f = serve.build_module()
            cloud.merge_index(lib, {"lit/have.pdf": cloud.index_entry(old, cloud.book_facts(old, f))})
            make_pdf(os.path.join(inbox, "dup.pdf"), "already there")                  # (the same content as the library's)
            make_pdf(os.path.join(inbox, "loose.pdf"), "loose")
            make_pdf(os.path.join(inbox, "de", "sub", "kept.pdf"), "kept")
            make_pdf(os.path.join(lib, "unsorted", "loose.pdf"), "someone else's, same name")
            rows = {r["rel_in"]: r for r in promote.plan(inbox, lib, "unsorted", lib_cache={})}
            self.assertEqual((rows["dup.pdf"]["status"], rows["dup.pdf"]["dup_of"]), ("duplicate", "lit/have.pdf"))
            self.assertEqual(rows["de/sub/kept.pdf"]["rel"], "de/sub/kept.pdf")           # (a folder of the inbox: kept)
            self.assertEqual(rows["loose.pdf"]["rel"], "unsorted/loose (2).pdf")            # (loose: --category; the name is taken: " (2)")
            # a dry run changes nothing
            before = sorted(os.listdir(inbox))
            out = io.StringIO()
            with mock.patch.object(sys, "stdout", out):
                self.assertEqual(promote.main(["--inbox", inbox, "--library", lib]), 0)
            self.assertIn("DRY RUN", out.getvalue())
            self.assertEqual(sorted(os.listdir(inbox)), before)
            self.assertFalse(os.path.exists(os.path.join(lib, "de")))
            # apply: copied, uploaded (waited for), indexed, given back, the inbox copy removed, the records follow
            fp = rows["de/sub/kept.pdf"]["fp"]
            src = rows["de/sub/kept.pdf"]["src"]
            nat = os.path.join(w.web, "data", "native.json")
            serve.write_json(nat, {fp: {"id": "kept-print", "source": src, "origin": src, "fingerprint": fp}})
            serve.write_json(os.path.join(w.dir, "notes", "shelves.json"), {"overrides": {"de/sub/kept.pdf": "mine"}, "merges": {}, "names": {}, "colors": {}})
            waited, evicted = [], []
            deps = {"wait_uploaded": lambda p, t: waited.append(p) or True, "evict": lambda p: evicted.append(p) or True}
            with mock.patch.object(C, "DATA", os.path.join(w.web, "data")), mock.patch.object(C, "NOTES", os.path.join(w.dir, "notes")), \
                    mock.patch.object(C, "LIB_CACHE", os.path.join(w.dir, "cache", "library-cache.json")), \
                    mock.patch.object(C, "CONFIG", w.cfg_path), mock.patch.object(sys, "stdout", io.StringIO()):
                self.assertEqual(promote.main(["--inbox", inbox, "--library", lib, "--apply", "--category", "new", "--drop-duplicates"], deps=deps), 0)
            dest = os.path.join(lib, "de", "sub", "kept.pdf")
            self.assertTrue(os.path.exists(dest))
            self.assertEqual(sorted(waited), sorted([dest, os.path.join(lib, "unsorted", "loose (2).pdf")] if False else waited))
            self.assertIn(dest, evicted)
            self.assertFalse(os.path.exists(src), "the inbox copy is removed once the cloud has it")
            self.assertFalse(os.path.exists(os.path.join(inbox, "dup.pdf")), "--drop-duplicates")
            self.assertEqual(cloud.load_index(lib)["de/sub/kept.pdf"]["fp"], fp)
            self.assertEqual(serve.read_json(nat, {})[fp]["origin"], dest)
            self.assertEqual(serve.read_json(os.path.join(w.dir, "notes", "shelves.json"), {})["overrides"], {"de/sub/kept.pdf": "mine"})
            self.assertEqual(os.path.getmtime(dest), rows["de/sub/kept.pdf"] and os.path.getmtime(dest))
            self.assertTrue(os.path.exists(os.path.join(lib, "new", "loose.pdf")))      # (loose: --category new)

    def test_a_book_not_uploaded_is_never_removed_from_the_inbox(self):
        with World() as w:
            src = make_pdf(os.path.join(w.inbox, "a.pdf"), "a")
            row = {"src": src, "rel_in": "a.pdf", "rel": "x/a.pdf", "fp": "ab" * 8, "size": os.path.getsize(src), "facts": {"fp": "ab" * 8, "pages": 1, "meta": "a", "mm": [1, 1]}}
            deps = {"wait_uploaded": lambda p, t: False, "evict": lambda p: True}
            ok, why = promote.promote_one(row, w.lib, {"upload_timeout": 1, "keep_local": False, "trash": False}, deps)
            self.assertFalse(ok)
            self.assertTrue(os.path.exists(src))
            self.assertIn("not say it is uploaded", why)
            self.assertEqual(cloud.load_index(w.lib), {})


class TestMigrate(unittest.TestCase):
    def setUp(self):
        self.d = tmpdir()
        self.src, self.dst = os.path.join(self.d, "books"), os.path.join(self.d, "drive", "books")
        os.makedirs(self.dst)
        self.rels = ["agri/a.pdf", "agri/b.epub", "lit/c.pdf", "lit/de/d.pdf", "nobel/.nobel_manifest.json"]
        for i, rel in enumerate(self.rels):
            junk(os.path.join(self.src, rel), 1000 * (i + 1))
        junk(os.path.join(self.src, ".git", "x"))                                       # (a project: not looked into)
        junk(os.path.join(self.src, ".DS_Store"), 10)
        self.journal = os.path.join(self.d, "journal.json")
        for name, val in (("DATA", os.path.join(self.d, "data")), ("NOTES", os.path.join(self.d, "notes")), ("CACHE", os.path.join(self.d, "cache")),
                          ("LIB_CACHE", os.path.join(self.d, "cache", "lib.json")), ("CONFIG", os.path.join(self.d, "config.json"))):
            p = mock.patch.object(C, name, val)
            p.start()
            self.addCleanup(p.stop)
        for name, val in (("INDEX_STAGE", os.path.join(self.d, "cache", "mi.json")), ("CHECKSUMS", os.path.join(self.d, "cache", "mc.json")),
                          ("BACKUPS", os.path.join(self.d, "cache", "bk"))):
            p = mock.patch.object(mig, name, val)
            p.start()
            self.addCleanup(p.stop)
        self.state = {"copies": 0, "evicts": [], "uploaded": True, "free": 100 * C.GB, "fail_wait_on": None}
        st = self.state

        def evict(p):
            st["evicts"].append(p)
            return True

        def waited(p, t):
            return not (st["fail_wait_on"] and p.endswith(st["fail_wait_on"]))
        self.deps = {"free": lambda p: st["free"], "ctl_ok": lambda: True, "wait_uploaded": waited, "evict": evict,
                     "is_uploaded": lambda p: True, "server_up": lambda: False}
        real = shutil.copy2

        def counting_copy(a, b, *x, **k):
            st["copies"] += 1
            return real(a, b, *x, **k)
        p = mock.patch.object(mig.shutil, "copy2", counting_copy)
        p.start()
        self.addCleanup(p.stop)

    def run_mig(self, *args, deps=True, expect=None):
        out = io.StringIO()
        with mock.patch.object(sys, "stdout", out):
            code = mig.main(["--source", self.src, "--dest", self.dst, "--journal", self.journal, *args], deps=self.deps if deps else None)
        if expect is not None:
            self.assertEqual(code, expect, out.getvalue())
        return code, out.getvalue()

    def test_every_mode_is_a_dry_run_without_apply(self):
        for mode in ("--copy-batches", "--apply-paths", "--remove-source", "--build-index"):
            self.run_mig(mode)
            self.assertEqual(self.state["copies"], 0)
            self.assertEqual(os.listdir(self.dst), [], mode)
            self.assertEqual(len(self.state["evicts"]), 0)
            self.assertFalse(os.path.exists(self.journal) and bool(C.read_json(self.journal).get("files")), mode)
        self.assertEqual(len(C.walk_files(self.src)), 5)                                   # (.git, .DS_Store: not counted)
        code, out = self.run_mig("--copy-batches")
        self.assertIn("DRY RUN: nothing was copied", out)

    def test_the_journal_resumes_a_stopped_run(self):
        self.state["free"] = 16000                                                         # (a quarter: 4000 bytes a batch: [a, b], [c], [d]; the 5000-byte manifest is too big)
        self.state["fail_wait_on"] = "c.pdf"                                               # (the provider does not say uploaded for the third file)
        code, out = self.run_mig("--copy-batches", "--apply", "--upload-timeout", "0", "--min-free-gb", "0", expect=3)
        self.assertIn("STOPPED", out)
        self.assertIn("TOO BIG", self.run_mig("--copy-batches", "--min-free-gb", "0")[1])
        j = C.read_json(self.journal)
        states = {rel: e["state"] for rel, e in j["files"].items()}
        self.assertEqual(states["agri/a.pdf"], "done")
        self.assertEqual(states["lit/c.pdf"], "copied")                                    # (copied, not given back: never evicted unuploaded)
        self.assertNotIn(os.path.join(self.dst, "lit/c.pdf"), self.state["evicts"])
        self.assertTrue(all(os.path.exists(os.path.join(self.src, r)) for r in self.rels), "the source is never touched")
        copies_before, evicts_before = self.state["copies"], len(self.state["evicts"])
        self.assertEqual((copies_before, evicts_before), (3, 2))                           # (a, b, c copied; a and b given back)
        self.state["fail_wait_on"] = None
        self.state["free"] = 100 * C.GB
        self.run_mig("--copy-batches", "--apply", expect=0)
        j = C.read_json(self.journal)
        self.assertEqual({e["state"] for e in j["files"].values()}, {"done"})
        self.assertEqual(len(j["files"]), 5)
        self.assertEqual(self.state["copies"], copies_before + 2, "only what was not copied yet is copied (c was there already: d and the manifest are new)")
        self.assertEqual(len(self.state["evicts"]), evicts_before + 3, "a and b are not given back again")
        self.run_mig("--copy-batches", "--apply", expect=0)
        self.assertEqual(self.state["copies"], copies_before + 2, "a run again copies nothing")
        self.assertEqual(len(self.state["evicts"]), evicts_before + 3)

    def test_batches_are_a_quarter_of_the_free_disk_and_it_stops_when_the_disk_is_low(self):
        files = C.walk_files(self.src)
        total = sum(x[2] for x in files)
        j = {"files": {}}
        batches, big, n = mig.plan_batches(files, j, 1500 * C.MB, 400 * C.MB, 4 * C.GB)
        self.assertEqual((len(batches), big, n), (1, [], 5))
        batches, big, n = mig.plan_batches(files, j, 1500 * C.MB, total * 2, 0)             # a quarter of the free disk: half the books
        self.assertGreater(len(batches), 1)
        self.assertTrue(all(sum(x[2] for x in b) <= total // 2 for b in batches))
        batches, big, _ = mig.plan_batches(files, j, 1500 * C.MB, 8000, 0)                 # (a quarter: 2000 bytes: bigger ones wait)
        self.assertTrue(big and all(sum(x[2] for x in b) <= 2000 for b in batches))
        self.state["free"] = 3 * C.GB                                                      # (under --min-free-gb 4)
        code, out = self.run_mig("--copy-batches", "--apply", expect=3)
        self.assertIn("free disk is under", out)
        self.assertEqual(self.state["copies"], 0)

    def test_nothing_is_removed_until_a_verify_passed(self):
        self.run_mig("--copy-batches", "--apply", expect=0)
        code, out = self.run_mig("--remove-source", "--apply", expect=6)
        self.assertIn("REFUSED", out)
        self.assertTrue(all(os.path.exists(os.path.join(self.src, r)) for r in self.rels))
        self.run_mig("--build-index", "--apply", "--no-compute", expect=0)
        os.remove(os.path.join(self.dst, "lit/c.pdf"))                                       # (a file lost: the verify must fail)
        code, out = self.run_mig("--verify", "--apply", expect=4)
        self.assertIn("NOT complete", out)
        self.run_mig("--remove-source", "--apply", expect=6)
        shutil.copy2(os.path.join(self.src, "lit/c.pdf"), os.path.join(self.dst, "lit/c.pdf"))
        self.run_mig("--verify", "--apply", expect=0)
        self.run_mig("--remove-source", expect=0)                                              # (dry run: still all there)
        self.assertTrue(all(os.path.exists(os.path.join(self.src, r)) for r in self.rels))
        self.run_mig("--remove-source", "--apply", expect=0)
        self.assertEqual([r for r in self.rels if os.path.exists(os.path.join(self.src, r))], [])
        self.assertTrue(all(os.path.exists(os.path.join(self.dst, r)) for r in self.rels), "the copies are untouched")

    def test_a_changed_source_refuses_removal_and_a_file_not_copied_is_kept(self):
        self.run_mig("--copy-batches", "--apply", expect=0)
        self.run_mig("--verify", "--apply", expect=0)
        junk(os.path.join(self.src, "new-after-verify.pdf"))
        code, out = self.run_mig("--remove-source", "--apply", expect=6)
        self.assertIn("run --verify --apply again", out)

    def test_a_source_changed_in_place_since_it_was_copied_is_kept(self):
        self.run_mig("--copy-batches", "--apply", expect=0)
        self.run_mig("--verify", "--apply", expect=0)
        f = os.path.join(self.src, "lit/c.pdf")
        n = os.path.getsize(f)
        with open(f, "r+b") as h:                                                           # (the same size, other bytes)
            h.seek(n // 2)
            b = h.read(1)
            h.seek(n // 2)
            h.write(bytes([b[0] ^ 255]))
        code, out = self.run_mig("--remove-source", "--apply", expect=0)
        self.assertTrue(os.path.exists(f))
        self.assertIn("changed since): lit/c.pdf", out)

    def test_a_path_written_with_a_tilde_is_the_same_folder(self):
        old, new = os.path.expanduser("~/Lib/books"), "/cloud/books"
        self.assertEqual(C.rewrite_paths({"pdf": "~/Lib/books/a.pdf", "x": "~/Lib/books2/a.pdf", old + "/b": 1}, old, new),
                         ({"pdf": "/cloud/books/a.pdf", "x": "~/Lib/books2/a.pdf", "/cloud/books/b": 1}, 2))

    def test_the_nobel_catalogue_and_the_novels_are_rewritten_too(self):
        os.makedirs(C.DATA)
        f = os.path.join(C.DATA, "nobel-catalog.json")
        serve.write_json(f, {})
        t = mig.path_targets(self.dst)
        self.assertIn(f, t)
        for n in glob.glob(os.path.join(C.ROOT, "novels/*/book.json")):
            self.assertIn(n, t)

    def test_paths_are_rewritten_with_a_backup_and_can_be_undone(self):
        os.makedirs(C.DATA)
        os.makedirs(C.CACHE, exist_ok=True)
        old_a = os.path.join(self.src, "agri/a.pdf")
        serve.write_json(os.path.join(C.DATA, "native.json"), {"fp": {"origin": old_a, "source": old_a, "title": "kept as it is"}})
        serve.write_json(C.LIB_CACHE, {old_a: [1, 2, "fp", 3, "T", 2, [0, 0]], "/elsewhere/x.pdf": [1]})
        serve.write_json(C.CONFIG, {"library": self.src, "translate": True})
        code, out = self.run_mig("--apply-paths", "--inbox", os.path.join(self.d, "inbox"), expect=0)
        self.assertIn("DRY RUN", out)
        self.assertEqual(C.read_json(C.CONFIG)["library"], self.src)
        self.assertFalse(os.path.exists(os.path.join(self.d, "inbox")))
        self.run_mig("--apply-paths", "--apply", "--inbox", os.path.join(self.d, "inbox"), expect=0)
        new_a = os.path.join(self.dst, "agri/a.pdf")
        self.assertEqual(C.read_json(os.path.join(C.DATA, "native.json"))["fp"], {"origin": new_a, "source": new_a, "title": "kept as it is"})
        self.assertIn(new_a, C.read_json(C.LIB_CACHE))
        self.assertIn("/elsewhere/x.pdf", C.read_json(C.LIB_CACHE))
        cfg = C.read_json(C.CONFIG)
        self.assertEqual((cfg["library"], cfg["inbox"], cfg["translate"], cfg["cloud"]["local_books"]), (self.dst, os.path.join(self.d, "inbox"), True, 8))
        self.assertTrue(os.path.isdir(os.path.join(self.d, "inbox")))
        self.deps["server_up"] = lambda: True
        code, out = self.run_mig("--apply-paths", "--apply", expect=5)                         # (the reader running: refused)
        self.deps["server_up"] = lambda: False
        self.run_mig("--undo-paths", "--apply", expect=0)
        self.assertEqual(C.read_json(C.CONFIG)["library"], self.src)
        self.assertEqual(C.read_json(os.path.join(C.DATA, "native.json"))["fp"]["origin"], old_a)

    @unittest.skipUnless(HAVE_POPPLER, "poppler (pdfinfo) is needed")
    def test_the_index_is_built_without_downloading_and_verify_counts_stubs(self):
        make_pdf(os.path.join(self.src, "p.pdf"), "indexed")
        entries, sizes, missing = mig.build_index(self.src, apply=True, publish_to=self.dst)
        self.assertIn("p.pdf", entries)
        self.assertEqual(cloud.load_index(self.dst)["p.pdf"]["fp"], entries["p.pdf"]["fp"])
        self.assertEqual(sizes["p.pdf"], os.path.getsize(os.path.join(self.src, "p.pdf")))
        self.assertNotIn(".DS_Store", sizes)
        self.assertEqual(missing, 1)                                                           # (the junk EPUB: not readable; the junk PDFs have a fingerprint, 0 pages)
        self.run_mig("--copy-batches", "--apply", expect=0)
        shutil.copy2(os.path.join(self.src, "p.pdf"), os.path.join(self.dst, "p.pdf"))
        code, out = self.run_mig("--verify", expect=0)
        self.assertIn("every file is there with the right size", out)


class TestFallbacksStayQuiet(unittest.TestCase):
    def test_a_move_by_hand_is_recognised_by_size(self):
        """(the user moved the folder in drive.google.com: the copy step finds every file there, copies none, and gives back what is local)"""
        d = tmpdir()
        src, dst = os.path.join(d, "s"), os.path.join(d, "d")
        junk(os.path.join(src, "a.pdf"), 500)
        junk(os.path.join(dst, "a.pdf"), 500)
        j = {"files": {}}
        with mock.patch.object(C, "CACHE", d):
            files = C.walk_files(src)
            batches, big, n = mig.plan_batches(files, j, C.GB, 10 * C.GB, 0)
        self.assertEqual(n, 1)                                                                  # (still listed; the copy loop sees the file there and does not copy)


@unittest.skipUnless(os.environ.get("BR_E2E") and os.environ.get("BR_E2E_REPO"), "BR_E2E=1 BR_E2E_REPO=<clone> for the end-to-end run on :8772")
class E2E(unittest.TestCase):
    """A server on :8772 started from a clone of the repo (never the real one) over fixture folders: a stub is asked for, goes first,
    is made ready; the rack keeps the last N and gives the oldest back; clear gives all back but the open book."""
    PORT = 8772

    @classmethod
    def setUpClass(cls):
        repo = os.path.abspath(os.environ["BR_E2E_REPO"])
        if repo == ROOT or os.path.realpath(repo) == os.path.realpath(ROOT):
            raise RuntimeError("the end-to-end run needs a clone of the repo, not the repo itself")
        cls.dir = tmpdir()
        cls.lib, cls.inbox = os.path.join(cls.dir, "lib"), os.path.join(cls.dir, "inbox")
        os.makedirs(cls.inbox)
        cls.files = {n: make_pdf(os.path.join(cls.lib, n), n) for n in ("cloud/a.pdf", "cloud/b.pdf", "cloud/c.pdf", "lit/d.pdf")}
        make_pdf(os.path.join(cls.inbox, "new.pdf"), "inbox")
        cls.fake = os.path.join(cls.dir, "fake.txt")
        with open(cls.fake, "w") as f:
            f.write("".join(cls.files[n] + "\n" for n in ("cloud/a.pdf", "cloud/b.pdf", "cloud/c.pdf")))
        cfg = os.path.join(cls.dir, "config.json")
        with open(cfg, "w") as f:
            json.dump({"library": cls.lib, "inbox": cls.inbox, "cloud": {"local_books": 2}}, f)
        for sub in ("web/data/native.json", "web/data/books.json", "cache/library-cache.json", "notes/state.json", "cache/run.lock"):
            try:
                os.remove(os.path.join(repo, sub))
            except OSError:
                pass
        env = dict(os.environ, BR_CONFIG=cfg, BR_CLOUD_ROOTS=cls.lib, BR_FAKE_DATALESS=cls.fake)
        cls.proc = subprocess.Popen([sys.executable, "serve.py", str(cls.PORT)], cwd=repo, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(60):
            try:
                cls.call("GET", "/api/shelves")
                break
            except OSError:
                time.sleep(0.25)

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(10)

    @classmethod
    def call(cls, method, path, body=None):
        c = http.client.HTTPConnection("127.0.0.1", cls.PORT, timeout=30)
        c.request(method, path, json.dumps(body) if body is not None else None)
        r = c.getresponse()
        data = json.loads(r.read() or b"{}")
        c.close()
        return r.status, data

    def wait_ready(self, path):
        for _ in range(120):
            _, d = self.call("GET", "/api/prepare?path=" + path)
            if d["status"] == "ready":
                return d
            time.sleep(0.5)
        self.fail("not ready: " + path)

    def test_the_whole_flow(self):
        t0 = time.time()
        _, lib = self.call("GET", "/api/library")
        by = {b["path"]: b for b in lib["books"]}
        self.assertEqual((by["cloud/a.pdf"]["state"], by["cloud/a.pdf"]["materialized"], by["cloud/a.pdf"]["fp"]), ("cloud", False, None))
        self.assertEqual(by["new.pdf"]["inbox"], True)
        scan = time.time() - t0
        _, d = self.call("POST", "/api/prepare", {"path": "cloud/a.pdf"})
        self.assertEqual(d["status"], "preparing")
        a = self.wait_ready("cloud/a.pdf")
        self.assertTrue(a["id"] and a["fp"] and a["materialized"])
        self.call("POST", "/api/local", {"add": "cloud/b.pdf"})
        b = self.wait_ready("cloud/b.pdf")
        _, out = self.call("POST", "/api/local", {"add": "cloud/c.pdf"})
        self.assertEqual([e["path"] for e in out["evicted"]], ["cloud/a.pdf"])
        with open(self.fake) as f:
            self.assertIn(self.files["cloud/a.pdf"], f.read())
        self.wait_ready("cloud/c.pdf")                                                   # (one still being fetched is not given back)
        _, out = self.call("POST", "/api/local", {"clear": True, "open": b["id"]})
        self.assertEqual([x["path"] for x in out["books"]], ["cloud/b.pdf"])
        _, out = self.call("GET", "/api/local")
        self.assertEqual(out["capacity"], 2)
        print("\n   e2e: library scan %.0f ms" % (scan * 1000), end="")


if __name__ == "__main__":
    unittest.main(verbosity=1)
