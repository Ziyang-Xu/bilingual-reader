#!/usr/bin/env python3
"""Zero-browser tests of the server's concurrency and static files (serve.py, faces.py, flights.py):
the same work asked for at once done once, a picture made kept from waiting on another being drawn,
ETag / 304 / gzip of the static files; and of what two processes and many threads write: config.json
(confio.py), the queue of the books made ready (native.py), cache/reading.json; the menu-bar app's switch
(app/reader_app.py, with AppKit stood in for); when the model's server is asked for (build.py); and which
PDFs are slides (native.is_deck). No Chrome (a stand-in one speaks the pipe), no model, no network but a
loopback port; nothing of the real notes/, cache/ or config.json is touched."""
import functools
import gzip
import http.client
import http.server
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
from collections import Counter, OrderedDict

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
import confio  # noqa: E402
import native  # noqa: E402
import serve  # noqa: E402
from flights import Flights  # noqa: E402


_TMP = tempfile.TemporaryDirectory(prefix="br-test-")     # (removed when the tests end)


def together(fns):
    """Run the callables on threads at once; their results (or exceptions) in order."""
    out = [None] * len(fns)

    def run(i):
        try:
            out[i] = fns[i]()
        except BaseException as e:      # noqa: BLE001
            out[i] = e
    ts = [threading.Thread(target=run, args=(i,)) for i in range(len(fns))]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    return out


class TestFlights(unittest.TestCase):
    def test_same_key_runs_once_and_all_get_the_result(self):
        fl, calls = Flights(), []

        def make():
            calls.append(1)
            time.sleep(0.2)
            return "x"
        self.assertEqual(together([lambda: fl.run("k", make)] * 5), ["x"] * 5)
        self.assertEqual(len(calls), 1)
        self.assertEqual(fl.run("k", make), "x")            # (the key is free again: a run of its own)
        self.assertEqual(len(calls), 2)

    def test_other_keys_run_side_by_side(self):
        fl = Flights()
        t0 = time.time()
        together([lambda k=k: fl.run(k, lambda: time.sleep(0.2)) for k in "abc"])
        self.assertLess(time.time() - t0, 0.5)

    def test_an_error_is_every_waiter_s_and_frees_the_key(self):
        fl = Flights()

        def boom():
            time.sleep(0.1)
            raise ValueError("no")
        res = together([lambda: fl.run("k", boom)] * 3)
        self.assertTrue(all(isinstance(r, ValueError) for r in res))
        self.assertEqual(fl.run("k", lambda: 7), 7)


class FakeFaces:
    """faces.Faces with the browser taken out: render() sleeps and stores what it makes as the real one does."""

    def __init__(self, delay=0.4):
        import faces
        # (Faces() clears the Chrome profiles of an earlier server from the temp dir: not the real one)
        old, tempfile.tempdir = tempfile.tempdir, _TMP.name
        try:
            self.f = faces.Faces()
        finally:
            tempfile.tempdir = old
        self.renders, self.delay, f = [], delay, self.f
        f.mtime = lambda book, page: 1.0
        f.render = self.render
        f.sharpen = self.sharpen
        f.stop = lambda: None

    def render(self, port, cfg, sig, key, book, page, fit=None):
        self.renders.append(page)
        time.sleep(self.delay)
        got = {s: ("%s-%s" % (page, s)).encode() for s in ("verso", "recto", "vbase", "rbase")}
        with self.f.mem:
            for s, d in got.items():
                self.f.cache[(key, s)] = d
            self.f.fits[(sig, book, page, 1.0)] = {"ui": page}
        return got

    def sharpen(self, port, cfg, sig, key, book, page, side, fit, hr):
        self.renders.append((page, hr))
        time.sleep(self.delay)
        with self.f.mem:
            self.f.sharp[(key, side, hr)] = b"sharp"
        return {side: b"sharp"}


class TestFaces(unittest.TestCase):
    def test_a_picture_had_is_not_kept_waiting_by_a_render(self):
        ff = FakeFaces(0.6)
        self.assertEqual(ff.f.get(1, {}, "b", 1, "verso"), b"1-verso")
        miss = threading.Thread(target=lambda: ff.f.get(1, {}, "b", 2, "verso"))
        miss.start()
        time.sleep(0.1)
        t0 = time.time()
        hits = together([lambda: ff.f.get(1, {}, "b", 1, "recto")] * 20)
        took = time.time() - t0
        miss.join()
        self.assertEqual(set(hits), {b"1-recto"})
        self.assertLess(took, 0.3)                          # (the render in hand: 0.5 s more)
        self.assertEqual(ff.renders, [1, 2])

    def test_the_same_picture_asked_at_once_is_rendered_once(self):
        ff = FakeFaces()
        res = together([lambda: ff.f.get(1, {}, "b", 5, "verso")] * 4)
        self.assertEqual(res, [b"5-verso"] * 4)
        self.assertEqual(ff.renders, [5])

    def test_each_side_gets_its_own_from_one_render(self):
        ff = FakeFaces()
        sides = ("verso", "recto", "vbase", "rbase")
        res = together([lambda s=s: ff.f.get(1, {}, "b", 6, s) for s in sides])
        self.assertEqual(res, [b"6-" + s.encode() for s in sides])
        self.assertEqual(ff.renders, [6])

    def test_a_render_in_hand_is_not_asked_twice_by_fit_and_get(self):
        ff = FakeFaces()
        res = together([lambda: ff.f.fit(1, {}, "b", 7), lambda: ff.f.get(1, {}, "b", 7, "verso"),
                        lambda: ff.f.get(1, {}, "b", 7, "recto")])
        self.assertEqual(res[0], {"ui": 7})
        self.assertEqual(res[1:], [b"7-verso", b"7-recto"])
        self.assertEqual(ff.renders, [7])
        self.assertEqual(ff.f.fit(1, {}, "b", 7), {"ui": 7})  # (and after it: had, no render)
        self.assertEqual(ff.renders, [7])

    def test_sharp_ones_are_apart_and_a_missing_page_is_none(self):
        ff = FakeFaces()
        res = together([lambda: ff.f.get(1, {}, "b", 8, "verso", None, 2)] * 3)
        self.assertEqual(res, [b"sharp"] * 3)
        self.assertEqual(ff.renders, [(8, 2)])
        ff.f.mtime = lambda book, page: None
        self.assertIsNone(ff.f.get(1, {}, "b", 9, "verso"))
        self.assertIsNone(ff.f.fit(1, {}, "b", 9))

    def test_a_failed_render_is_all_askers_and_not_remembered(self):
        ff = FakeFaces(0.1)
        ok = ff.f.render
        ff.f.render = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("chrome closed"))
        res = together([lambda: ff.f.get(1, {}, "b", 3, "verso")] * 3)
        self.assertTrue(all(isinstance(r, RuntimeError) for r in res))
        ff.f.render = ok
        self.assertEqual(ff.f.get(1, {}, "b", 3, "verso"), b"3-verso")


    # ---- review-faces-001: fit and get no longer share one flight; each asker gets its own sheet
    def test_a_get_is_not_answered_with_the_sizes_a_fit_found_had(self):
        # a render is in hand (the lock is held); the fit of page 2 and the face of page 2 are asked for; as the one
        # in hand lays out the unit, the sizes of page 2 are had: the fit's turn finds them, and renders nothing. The
        # face asked for with it must still be made (it was answered with {} and 404 when the two shared a flight)
        ff = FakeFaces(0.1)
        f = ff.f
        f.lock.acquire()
        res = {}
        t1 = threading.Thread(target=lambda: res.update(fit=f.fit(1, {}, "b", 2)))
        t1.start()
        time.sleep(0.15)
        t2 = threading.Thread(target=lambda: res.update(face=f.get(1, {}, "b", 2, "verso")))
        t2.start()
        time.sleep(0.15)
        with f.mem:
            f.fits[("{}", "b", 2, 1.0)] = {"ui": "from the unit of page 1"}
        f.lock.release()
        t1.join(5)
        t2.join(5)
        self.assertEqual(res.get("fit"), {"ui": "from the unit of page 1"})
        self.assertEqual(res.get("face"), b"2-verso")
        self.assertEqual(ff.renders, [2])

    def test_a_sheet_asked_for_with_another_is_made_if_the_one_found_had_lacks_it(self):
        # two sheets of one page asked for at once share a flight; the leader finds its own sheet made while it waited
        # and so renders nothing, and the one held is not the other's: that other asks again
        ff = FakeFaces(0.1)
        f = ff.f
        key = ("{}", "b", 3, 1.0, None)
        f.lock.acquire()
        res = {}
        t1 = threading.Thread(target=lambda: res.update(verso=f.get(1, {}, "b", 3, "verso")))
        t1.start()
        time.sleep(0.15)
        t2 = threading.Thread(target=lambda: res.update(recto=f.get(1, {}, "b", 3, "recto")))
        t2.start()
        time.sleep(0.15)
        with f.mem:
            f.cache[(key, "verso")] = b"made elsewhere"
        f.lock.release()
        t1.join(5)
        t2.join(5)
        self.assertEqual(res.get("verso"), b"made elsewhere")
        self.assertEqual(res.get("recto"), b"3-recto")
        self.assertEqual(ff.renders, [3])

    def test_a_sheet_the_page_has_not_is_none_and_not_made_twice(self):
        ff = FakeFaces(0.1)
        f = ff.f
        def render(port, cfg, sig, key, book, page, fit=None):
            ff.renders.append(page)
            time.sleep(0.2)
            return {"verso": b"v"}
        f.render = render
        res = together([lambda: f.get(1, {}, "b", 4, "verso"), lambda: f.get(1, {}, "b", 4, "recto")])
        self.assertEqual(res, [b"v", None])
        self.assertEqual(ff.renders, [4])


class TestFacesInside(unittest.TestCase):
    """faces.py without its Chrome: the layout step, the watchdog, and the pipe to a stand-in browser."""

    def faces(self):
        return FakeFaces(0).f

    def test_sizes_are_kept_under_the_time_the_page_had_before_it_was_read(self):
        f = self.faces()
        times = {5: 1.0, 6: 1.0}
        f.mtime = lambda book, page: times.get(page)
        f.pipe, f.dpr, f.loaded = types.SimpleNamespace(alive=lambda: True), 2.0, "{}"

        def js(expr, timeout=30):
            if expr.startswith("faceRender"):
                times[5] = times[6] = 2.0                  # (the pages are built anew while they are laid out)
                return {"verso": {"x": 0, "y": 0, "w": 1, "h": 1}}
            return {"pages": [5, 6], "ui": 2}
        f.js = js
        f.lay(1, {"dpr": 2}, "{}", "b", 5)
        self.assertEqual(sorted(k[3] for k in f.fits), [1.0, 1.0])       # (the sizes of the page as it was)

    def test_a_face_bases_done_that_fails_does_not_hide_the_error_before_it(self):
        import faces
        f = self.faces()
        f.render = functools.partial(faces.Faces.render, f)           # (the real one: FakeFaces has put a stand-in)
        f.lay = lambda *a, **k: {}

        def js(expr, timeout=30):
            if expr == "faceBases()":
                raise RuntimeError("bases: first")
            raise RuntimeError("faceBasesDone: no answer")
        f.js = js
        f.loaded = "{}"
        with self.assertRaisesRegex(RuntimeError, "first"):
            f.render(1, {}, "{}", ("k",), "b", 1)
        self.assertIsNone(f.loaded)                        # (and the page is set afresh next time)

    def test_each_sheet_is_its_own_picture(self):
        """A tab takes every capture in hand of the last clip it was given: asked for two at once, the left page was the right one's."""
        import base64
        import faces
        f = self.faces()

        class Pipe:
            clip = None

            def alive(self):
                return True

            def _send(self, method, params=None, session=None):
                self.clip = params["clip"]["x"]
                return 1, None

            def _wait(self, method, i, w, timeout=30):
                return {"data": base64.b64encode(b"x=%d" % self.clip).decode()}

            def call(self, method, params=None, session=None, timeout=30):
                return self._wait(method, *self._send(method, params, session), timeout)
        f.pipe, f.session = Pipe(), None
        f.call = functools.partial(faces.Faces.call, f)
        f.shoot = types.MethodType(faces.Faces.shoot, f)
        f.render = functools.partial(faces.Faces.render, f)
        rect = lambda x: {"x": x, "y": 0, "w": 1, "h": 1}
        f.lay = lambda *a, **k: {"verso": rect(1), "recto": rect(2)}
        f.js = lambda expr, timeout=30: {"vbase": rect(3), "rbase": rect(4)} if expr == "faceBases()" else 1
        got = f.render(1, {}, "{}", ("k",), "b", 1)
        self.assertEqual(got, {"verso": b"x=1", "recto": b"x=2", "vbase": b"x=3", "rbase": b"x=4"})

    def test_the_watchdog_looks_again_when_it_has_the_lock(self):
        f = self.faces()
        stopped = []
        f.stop = lambda: stopped.append(1)
        f.pipe, f.last = object(), time.time() - 1000

        class Late:
            """The lock, with a request coming in just as it is taken."""

            def __init__(self, inner):
                self.inner = inner

            def acquire(self, blocking=True):
                ok = self.inner.acquire(blocking)
                f.last = time.time()
                return ok

            def release(self):
                self.inner.release()
        f.lock = Late(f.lock)
        f.close_if_idle()
        self.assertEqual(stopped, [])
        f.last = time.time() - 1000
        f.lock = f.lock.inner
        f.close_if_idle()
        self.assertEqual(stopped, [1])

    # ---- the pipe, to a program that speaks it as Chrome does (commands on fd 3, replies on fd 4, NUL-ended JSON)
    CHROME = """#!%s
import json, os, sys, time
mode = os.environ.get("FAKE_CHROME", "echo")
buf = b""
while True:
    chunk = os.read(3, 65536)
    if not chunk:
        break
    buf += chunk
    while b"\\0" in buf:
        msg, buf = buf.split(b"\\0", 1)
        m = json.loads(msg)
        if mode == "crash":
            sys.exit(3)
        if mode == "stubborn" or m["method"] != "Browser.close":
            os.write(4, json.dumps({"id": m["id"], "result": {"echo": m["method"]}}).encode() + b"\\0")
        else:
            sys.exit(0)
"""

    def chrome(self, mode):
        d = tempfile.mkdtemp(dir=_TMP.name)
        exe = os.path.join(d, "chrome")
        with open(exe, "w") as f:
            f.write(self.CHROME % sys.executable)
        os.chmod(exe, 0o755)
        os.environ["FAKE_CHROME"] = mode
        self.addCleanup(os.environ.pop, "FAKE_CHROME", None)
        import faces
        return faces.Pipe(exe, 1, prefix="br-test-chrome-")

    def test_the_pipe_answers_and_close_reaps_the_process_and_shuts_the_pipes(self):
        pipe = self.chrome("echo")
        self.assertEqual(pipe.call("Page.x"), {"echo": "Page.x"})
        pipe.close()
        self.assertIsNotNone(pipe.proc.returncode)         # (waited for, not a zombie)
        self.assertTrue(pipe.out.closed and pipe.inp.closed)
        self.assertFalse(os.path.exists(pipe.profile))

    def test_close_kills_one_that_will_not_go_and_still_reaps_it(self):
        import faces
        pipe = self.chrome("stubborn")
        old = faces.Pipe.CLOSE_WAIT
        faces.Pipe.CLOSE_WAIT = 0.3
        self.addCleanup(setattr, faces.Pipe, "CLOSE_WAIT", old)
        pipe.close()
        self.assertIsNotNone(pipe.proc.returncode)
        self.assertTrue(pipe.out.closed and pipe.inp.closed)

    def test_a_call_to_a_browser_that_has_gone_does_not_wait_out_its_timeout(self):
        pipe = self.chrome("crash")
        with self.assertRaisesRegex(RuntimeError, "chrome closed"):
            pipe.call("First", timeout=10)
        pipe.reading.join(5)
        t0 = time.time()
        with self.assertRaisesRegex(RuntimeError, "chrome closed"):
            pipe.call("After", timeout=5)                  # (it registered after the reader had finished: waited the whole 5 s)
        self.assertLess(time.time() - t0, 1)
        pipe.close()


class TestPageImages(unittest.TestCase):
    def test_a_page_asked_for_at_once_is_rendered_once(self):
        pi, calls = serve.PageImages(), []

        def render(book, p, w, bg):
            calls.append(p)
            time.sleep(0.2)
            return b"jpeg", True
        pi.render = render
        self.assertEqual(together([lambda: pi.get("b", 1, 800, False)] * 4), [b"jpeg"] * 4)
        self.assertEqual(calls, [1])
        self.assertEqual(pi.get("b", 1, 800, False), b"jpeg")   # (kept)
        self.assertEqual(calls, [1])
        pi.get("b", 1, 1000, False)
        self.assertEqual(calls, [1, 1])                         # (another width: another picture)

    def test_a_stand_in_for_a_failed_render_is_sent_but_not_kept(self):
        # (pdftoppm fails: the page as it was stored is sent, and asked for again it is tried again)
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, "data", "b"))
            with open(os.path.join(d, "data", "b", "p001.jpg"), "wb") as f:
                f.write(b"stored")
            runs, fail = [], [True]

            def run(cmd, **kw):
                runs.append(cmd)
                if fail[0]:
                    raise subprocess.CalledProcessError(1, cmd)
                with open(cmd[-1] + ".jpg", "wb") as f:           # (pdftoppm's -singlefile output)
                    f.write(b"fresh")
            keep = (serve.DATA, serve.HERE, serve.source_of, serve.subprocess.run)
            serve.DATA, serve.HERE, serve.source_of, serve.subprocess.run = os.path.join(d, "data"), d, (lambda b: "/x/b.pdf"), run
            try:
                pi = serve.PageImages()
                self.assertEqual(pi.get("b", 1, 900, False), b"stored")
                self.assertEqual(pi.get("b", 1, 900, False), b"stored")
                self.assertEqual(len(runs), 2)                  # (not kept: pdftoppm was tried both times)
                fail[0] = False
                self.assertEqual(pi.get("b", 1, 900, False), b"fresh")      # (and when it works, it is the picture, and is kept)
                self.assertEqual(pi.get("b", 1, 900, False), b"fresh")
                self.assertEqual(len(runs), 3)
                # (a book with no PDF to hand has only what was stored: that is its picture, kept)
                serve.source_of = lambda b: None
                self.assertEqual(pi.get("b", 1, 700, False), b"stored")
                self.assertIn(("b", 1, 700, False, ""), pi.cache)
            finally:
                serve.DATA, serve.HERE, serve.source_of, serve.subprocess.run = keep


class TestStatic(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory()
        d = cls.dir.name
        cls.js = ("function f(x) { return x + 1; }\n" * 200).encode()
        for name, data in (("a.js", cls.js), ("tiny.js", b"1;"), ("p.png", os.urandom(3000)),
                           ("index.html", b"<html>" + b"<p>hi</p>" * 100 + b"</html>"), ("d.json", b'{"a": [1, 2, 3]}' * 50),
                           ("rand.js", os.urandom(3000))):
            with open(os.path.join(d, name), "wb") as f:
                f.write(data)
        os.mkdir(os.path.join(d, "sub"))
        cls.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(serve.Handler, directory=d))
        cls.port = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()
        cls.dir.cleanup()

    def get(self, path, method="GET", **headers):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request(method, path, headers=headers)
        r = c.getresponse()
        body = r.read()
        h = {k.lower(): v for k, v in r.getheaders()}
        c.close()
        return r.status, h, body

    def test_plain_file_has_etag_and_length(self):
        st, h, body = self.get("/a.js")
        self.assertEqual((st, body), (200, self.js))
        self.assertEqual(h["content-length"], str(len(self.js)))
        self.assertRegex(h["etag"], r'^"[0-9a-f]+-[0-9a-f]+"$')
        self.assertEqual(h["cache-control"], "no-cache")
        self.assertNotIn("content-encoding", h)

    def test_gzip_when_the_browser_takes_it(self):
        st, h, body = self.get("/a.js", **{"Accept-Encoding": "gzip, deflate, br"})
        self.assertEqual((st, h["content-encoding"], h["vary"]), (200, "gzip", "Accept-Encoding"))
        self.assertEqual(h["content-length"], str(len(body)))
        self.assertLess(len(body), len(self.js) // 5)
        self.assertEqual(gzip.decompress(body), self.js)
        self.assertEqual(h["cache-control"], "no-cache")
        # (not for q=0, not for a file too small, nor a picture)
        self.assertNotIn("content-encoding", self.get("/a.js", **{"Accept-Encoding": "gzip;q=0"})[1])
        self.assertNotIn("content-encoding", self.get("/tiny.js", **{"Accept-Encoding": "gzip"})[1])
        st, h, body = self.get("/p.png", **{"Accept-Encoding": "gzip"})
        self.assertNotIn("content-encoding", h)
        self.assertEqual(len(body), 3000)
        self.assertEqual(self.get("/d.json", **{"Accept-Encoding": "gzip"})[1]["content-encoding"], "gzip")

    def test_the_two_forms_have_their_own_etags_and_304_follows_the_etag(self):
        e_plain = self.get("/a.js")[1]["etag"]
        e_gz = self.get("/a.js", **{"Accept-Encoding": "gzip"})[1]["etag"]
        self.assertNotEqual(e_plain, e_gz)
        for hdr, e in (({}, e_plain), ({"Accept-Encoding": "gzip"}, e_gz)):
            st, h, body = self.get("/a.js", **{"If-None-Match": e}, **hdr)
            self.assertEqual((st, body, h["etag"]), (304, b"", e))
            self.assertEqual(h["cache-control"], "no-cache")
            self.assertEqual(self.get("/a.js", **{"If-None-Match": "W/" + e}, **hdr)[0], 304)
            self.assertEqual(self.get("/a.js", **{"If-None-Match": '"zz", ' + e}, **hdr)[0], 304)
        self.assertEqual(self.get("/a.js", **{"If-None-Match": "*"})[0], 304)
        self.assertEqual(self.get("/a.js", **{"If-None-Match": '"1-1"'})[0], 200)
        self.assertEqual(self.get("/a.js", **{"If-None-Match": e_gz})[0], 200)   # (the browser took no gzip now)
        # an ETag wins over If-Modified-Since
        lm = self.get("/a.js")[1]["last-modified"]
        self.assertEqual(self.get("/a.js", **{"If-None-Match": '"1-1"', "If-Modified-Since": lm})[0], 200)

    def test_a_text_file_that_does_not_shrink_is_sent_plain_with_a_plain_etag(self):
        # (random bytes: gzip makes them longer; the "-gz" ETag says the body is gzipped, which it is not)
        raw = serve.read_bytes(os.path.join(self.dir.name, "rand.js"))
        st, h, body = self.get("/rand.js", **{"Accept-Encoding": "gzip"})
        self.assertEqual((st, body), (200, raw))
        self.assertNotIn("content-encoding", h)
        self.assertNotIn("-gz", h["etag"])
        self.assertEqual(h["etag"], self.get("/rand.js")[1]["etag"])            # (the same file, the same form: the same tag)
        for hdr in ({"Accept-Encoding": "gzip"}, {}):
            st, h2, body = self.get("/rand.js", **{"If-None-Match": h["etag"]}, **hdr)
            self.assertEqual((st, body, h2["etag"]), (304, b"", h["etag"]))
        # (and a file that does shrink keeps its "-gz")
        self.assertIn("-gz", self.get("/a.js", **{"Accept-Encoding": "gzip"})[1]["etag"])

    def test_if_modified_since_alone_still_works(self):
        lm = self.get("/a.js")[1]["last-modified"]
        self.assertEqual(self.get("/a.js", **{"If-Modified-Since": lm})[0], 304)
        self.assertEqual(self.get("/a.js", **{"If-Modified-Since": "Mon, 01 Jan 2001 00:00:00 GMT"})[0], 200)
        self.assertEqual(self.get("/a.js", **{"If-Modified-Since": "not a date"})[0], 200)

    def test_a_changed_file_is_sent_anew(self):
        path = os.path.join(self.dir.name, "chg.js")
        with open(path, "wb") as f:
            f.write(b"var a = 1;\n" * 100)
        hdr = {"Accept-Encoding": "gzip"}
        st, h, body = self.get("/chg.js", **hdr)
        e1 = h["etag"]
        self.assertEqual(gzip.decompress(body), b"var a = 1;\n" * 100)
        with open(path, "wb") as f:
            f.write(b"var b = 22;\n" * 100)                 # (the same moment, may be: its size differs)
        st, h, body = self.get("/chg.js", **{"If-None-Match": e1}, **hdr)
        self.assertEqual(st, 200)
        self.assertNotEqual(h["etag"], e1)
        self.assertEqual(gzip.decompress(body), b"var b = 22;\n" * 100)
        with open(path, "wb") as f:
            f.write(b"var c = 33;\n" * 100)                 # (the same size: the time tells)
        st, h2, body = self.get("/chg.js", **hdr)
        self.assertNotEqual(h2["etag"], h["etag"])
        self.assertEqual(gzip.decompress(body), b"var c = 33;\n" * 100)

    def test_range_directory_missing_and_head_are_as_before(self):
        st, h, body = self.get("/a.js", **{"Range": "bytes=0-9", "Accept-Encoding": "gzip"})
        self.assertEqual((st, body), (200, self.js))        # (the standard handler takes no ranges)
        self.assertNotIn("content-encoding", h)
        self.assertEqual(self.get("/sub")[0], 301)
        self.assertEqual(self.get("/nope.js")[0], 404)
        self.assertEqual(self.get("/a.js/")[0], 404)
        st, h, body = self.get("/", **{"Accept-Encoding": "gzip"})
        self.assertEqual((st, h["content-encoding"]), (200, "gzip"))
        self.assertIn(b"<p>hi</p>", gzip.decompress(body))
        st, h, body = self.get("/a.js", "HEAD", **{"Accept-Encoding": "gzip"})
        self.assertEqual((st, body, h["content-encoding"]), (200, b"", "gzip"))
        self.assertEqual(int(h["content-length"]), len(gzip.compress(self.js, 6, mtime=0)))


# ---------------------------------------------------------------- what many threads and two processes write
class TestConfigFile(unittest.TestCase):
    """confio.py: config.json, written by the menu-bar app and by the server."""

    def setUp(self):
        self.path = os.path.join(tempfile.mkdtemp(dir=_TMP.name), "BilingualReader", "config.json")

    def test_a_cut_off_file_comes_back_as_last_written(self):
        # (the .bak is the version just written, from the first write on: not the one before it)
        confio.update(self.path, {"library": "/x"})
        confio.update(self.path, {"translate": True})
        with open(self.path, "w") as f:
            f.write('{"libr')
        m = confio.update(self.path, {"other": 1})
        self.assertEqual(m, {"library": "/x", "translate": True, "other": 1})

    def test_it_sets_its_keys_and_keeps_all_the_others(self):
        self.assertEqual(confio.update(self.path, {"library": "/L"}, {"translate": True}), {"translate": True, "library": "/L"})
        self.assertEqual(confio.update(self.path, {"translate": False}), {"translate": False, "library": "/L"})
        self.assertEqual(confio.read(self.path), {"translate": False, "library": "/L"})
        self.assertEqual(confio.update(self.path, {"other": [1]}, {"translate": True, "library": "/never"})["library"], "/L")   # (defaults: only for what is not there)
        self.assertEqual(os.listdir(os.path.dirname(self.path)).count("config.json"), 1)
        self.assertEqual([f for f in os.listdir(os.path.dirname(self.path)) if f.endswith(".tmp")], [])

    def test_a_change_that_changes_nothing_writes_nothing(self):
        confio.update(self.path, {"library": "/L", "translate": True})
        before = os.stat(self.path).st_mtime_ns
        time.sleep(0.01)
        confio.update(self.path, {"translate": True})
        self.assertEqual(os.stat(self.path).st_mtime_ns, before)

    def test_a_file_cut_off_by_an_older_writer_is_kept_aside_and_the_library_is_not_lost(self):
        confio.update(self.path, {"library": "/L", "translate": False})
        confio.update(self.path, {"translate": False, "x": 1})
        with open(self.path, "w") as f:              # (what the app did before: open(CONFIG, "w") and not yet written)
            pass
        got = confio.update(self.path, {"translate": True})
        self.assertEqual(got["library"], "/L")
        self.assertTrue(got["translate"])
        self.assertTrue(os.path.exists(self.path + ".corrupt"))
        self.assertEqual(confio.read(self.path)["library"], "/L")

    def test_many_threads_and_processes_lose_no_key_and_a_reader_never_sees_half_a_file(self):
        confio.update(self.path, {"library": "/L", "translate": False})
        stop, seen_bad = threading.Event(), []

        def reader():
            while not stop.is_set():
                d, ok = confio.load(self.path)
                if not ok or d.get("library") != "/L":
                    seen_bad.append(d)
        rt = threading.Thread(target=reader)
        rt.start()
        code = ("import sys; sys.path.insert(0, %r); import confio\n"
                "for i in range(15): confio.update(%r, {'proc%%d_%%d' %% (int(sys.argv[1]), i): i})") % (ROOT, self.path)
        procs = [subprocess.Popen([sys.executable, "-c", code, str(k)]) for k in range(3)]
        together([lambda k=k: [confio.update(self.path, {"thr%d_%d" % (k, i): i}) for i in range(15)] for k in range(5)])
        self.assertEqual([p.wait(60) for p in procs], [0, 0, 0])
        stop.set()
        rt.join()
        final = confio.read(self.path)
        self.assertEqual(seen_bad, [])
        self.assertEqual(len(final), 2 + 5 * 15 + 3 * 15)
        self.assertEqual(final["library"], "/L")

    def test_the_servers_switch_keeps_the_library_even_when_the_file_is_cut(self):
        out, kept = [], serve.CONFIG
        serve.CONFIG = self.path
        try:
            confio.update(self.path, {"library": "/L", "translate": False})
            confio.update(self.path, {"translate": False, "y": 1})         # (a last good one beside it)
            stub = types.SimpleNamespace(send_json=lambda obj, code=200: out.append(obj))
            serve.Handler.set_translate(stub, {"on": True})
            self.assertEqual(confio.read(self.path), {"library": "/L", "translate": True, "y": 1})
            open(self.path, "w").close()                                  # (the app's old write, begun)
            serve.Handler.set_translate(stub, {"on": False})
            self.assertEqual(confio.read(self.path)["library"], "/L")
            self.assertEqual(out[0], {"ok": True, "translate": True})
        finally:
            serve.CONFIG = kept


def load_reader_app():
    """app/reader_app.py with AppKit, objc and Foundation stood in for: no window, no menu bar."""
    class Anything:
        def __init__(self, *a, **k):
            pass

        def __call__(self, *a, **k):
            return Anything()

        def __getattr__(self, name):
            return Anything()

    def module(name, **attrs):
        m = types.ModuleType(name)
        m.__dict__.update(attrs)
        m.__getattr__ = lambda n: Anything()
        return m
    fakes = {"objc": module("objc", python_method=lambda f: f, super=lambda *a: Anything()),
             "AppKit": module("AppKit"), "Foundation": module("Foundation", NSObject=object)}
    had = {k: sys.modules.get(k) for k in fakes}
    sys.modules.update(fakes)
    sys.path.insert(0, os.path.join(ROOT, "app"))
    try:
        spec = importlib.util.spec_from_file_location("reader_app_t", os.path.join(ROOT, "app", "reader_app.py"))
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        return m
    finally:
        sys.path.remove(os.path.join(ROOT, "app"))
        for k, v in had.items():
            if v is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v


class TestReaderApp(unittest.TestCase):
    """The menu-bar app's switch and its config.json (app/reader_app.py, run without AppKit)."""

    @classmethod
    def setUpClass(cls):
        cls.ra = load_reader_app()

    def setUp(self):
        d = tempfile.mkdtemp(dir=_TMP.name)
        ra = self.ra
        self.keep = (ra.CONFIG, ra.NATIVE_SET, ra.STATUS)
        ra.CONFIG, ra.NATIVE_SET, ra.STATUS = os.path.join(d, "config.json"), os.path.join(d, "native.json"), os.path.join(d, "status.json")
        self.calls = []
        a = self.app = ra.App.__new__(ra.App)
        a.cfg, a.paused, a.job, a.pending_start = {"library": "/L", "translate": True}, False, None, False
        a.native_seen = None
        a.start_job = lambda: self.calls.append("start")
        a.stop_job = lambda wait=False: self.calls.append("stop")
        a.tick_ = lambda _: None
        a.job_running = lambda: self.running
        self.running = False
        confio.update(ra.CONFIG, {"library": "/L", "translate": True})

    def tearDown(self):
        self.ra.CONFIG, self.ra.NATIVE_SET, self.ra.STATUS = self.keep

    def status(self, state):
        with open(self.ra.STATUS, "w") as f:
            json.dump({"state": state}, f)

    def test_the_menu_item_turns_the_switch_off_when_it_is_on_and_there_is_nothing_to_translate(self):
        # (translate on, nothing chosen: build.py ends at once, "idle"; the item used to start it again and keep the switch on)
        self.status("idle")
        self.app.toggleJob_(None)
        self.assertTrue(self.app.paused)
        self.assertEqual(self.calls, ["stop"])
        self.assertFalse(confio.read(self.ra.CONFIG)["translate"])
        self.assertEqual(confio.read(self.ra.CONFIG)["library"], "/L")

    def test_the_menu_item_turns_it_on_again_and_looks_through_the_library_when_it_is_over(self):
        self.app.paused, self.app.cfg["translate"] = True, False
        self.app.toggleJob_(None)
        self.assertFalse(self.app.paused)
        self.assertEqual(self.calls, ["start"])
        self.assertTrue(confio.read(self.ra.CONFIG)["translate"])
        self.calls.clear()
        self.status("finished")                                   # (on, the job over: "重新检查书库")
        self.app.toggleJob_(None)
        self.assertFalse(self.app.paused)
        self.assertEqual(self.calls, ["start"])
        self.assertTrue(confio.read(self.ra.CONFIG)["translate"])

    def test_the_menu_item_pauses_a_running_job(self):
        self.running = True
        self.status("running")
        self.app.toggleJob_(None)
        self.assertTrue(self.app.paused)
        self.assertEqual(self.calls, ["stop"])

    def test_what_the_item_does(self):
        t = self.ra.toggle_action
        self.assertEqual([t(True, False, "idle"), t(True, True, None), t(False, True, "running"), t(False, False, "idle"),
                          t(False, False, "finished"), t(False, True, "finished"), t(False, False, None)],
                         ["resume", "resume", "pause", "pause", "recheck", "pause", "recheck"])   # (on, not running, no word from it: begun again, not "pause")

    def test_no_library_chosen_turns_nothing_on(self):
        self.app.paused, self.app.cfg["library"] = True, ""
        self.app.chooseLibrary_ = lambda _: None                  # (the panel is cancelled)
        self.app.toggleJob_(None)
        self.assertTrue(self.app.paused)
        self.assertEqual(self.calls, [])

    def test_a_change_of_the_books_chosen_starts_the_job_only_if_one_is_chosen(self):
        a, ra = self.app, self.ra
        a.native_stamp = lambda: os.stat(ra.NATIVE_SET).st_mtime_ns if os.path.exists(ra.NATIVE_SET) else None
        with open(ra.NATIVE_SET, "w") as f:
            json.dump({"fp1": True}, f)                           # (a book put back to be read as printed: nothing is chosen)
        self.assertFalse(a.native_changed())
        self.assertFalse(a.native_changed())                      # (and the change is not looked at again)
        time.sleep(0.01)
        with open(ra.NATIVE_SET, "w") as f:
            json.dump({"fp1": True, "fp2": False}, f)
        self.assertTrue(a.native_changed())
        self.assertFalse(a.native_changed())
        time.sleep(0.01)
        with open(ra.NATIVE_SET, "w") as f:
            f.write("{cut")
        self.assertFalse(a.native_changed())

    def test_the_library_chosen_in_the_menu_does_not_write_over_what_the_reader_set(self):
        stale = {"library": "/L", "translate": False}             # (what the app has in memory)
        confio.update(self.ra.CONFIG, {"translate": True})        # (the reader's drawer turned the switch on since)
        got = self.ra.save_config({"library": "/New"}, stale)
        self.assertEqual(got, {"library": "/New", "translate": True})
        self.assertEqual(confio.read(self.ra.CONFIG), {"library": "/New", "translate": True})

    def test_the_switch_follows_the_file_and_leaves_one_it_cannot_read_alone(self):
        a, ra = self.app, self.ra
        confio.update(ra.CONFIG, {"translate": False})
        a.sync_switch()
        self.assertEqual((a.paused, self.calls), (True, ["stop"]))
        self.calls.clear()
        with open(ra.CONFIG, "w") as f:
            f.write("{cut")
        a.sync_switch()
        self.assertEqual((a.paused, self.calls), (True, []))
        os.remove(ra.CONFIG)
        a.sync_switch()
        self.assertEqual((a.paused, self.calls), (True, []))


class TestWrites(unittest.TestCase):
    def test_write_json_to_one_file_from_many_threads(self):
        folder = tempfile.mkdtemp(dir=_TMP.name)
        path = os.path.join(folder, "cache", "reading.json")
        res = together([lambda i=i: [serve.write_json(path, {"i": i, "n": n}) for n in range(40)] for i in range(12)])
        self.assertEqual([r for r in res if isinstance(r, BaseException)], [])
        self.assertEqual(sorted(serve.read_json(path, {})), ["i", "n"])
        self.assertEqual([f for f in os.listdir(os.path.dirname(path)) if f.endswith(".tmp")], [])

    def test_the_readers_heartbeats_from_many_tabs_at_once(self):
        folder = tempfile.mkdtemp(dir=_TMP.name)
        kept = serve.READING
        serve.READING = os.path.join(folder, "cache", "reading.json")
        srv = serve.Server(("127.0.0.1", 0), functools.partial(serve.Handler, directory=folder))     # (its backlog: ten connect at once)
        threading.Thread(target=srv.serve_forever, daemon=True).start()

        def beat(i):
            codes = []
            for n in range(8):
                c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=10)
                c.request("POST", "/api/reading", body=json.dumps({"input": bool(i % 2)}), headers={"Content-Type": "application/json"})
                r = c.getresponse()
                r.read()
                codes.append(r.status)
                c.close()
            return codes
        try:
            res = together([lambda i=i: beat(i) for i in range(10)])
            self.assertEqual(res, [[200] * 8] * 10)
            d = serve.read_json(serve.READING, {})
            self.assertEqual(sorted(d), ["input", "seen"])
        finally:
            srv.shutdown()
            srv.server_close()
            serve.READING = kept

    def test_a_table_of_contents_made_while_the_cache_is_cleared_is_not_kept(self):
        started, go = threading.Event(), threading.Event()
        keep = (serve.books, serve.pdf_toc)
        serve.books = lambda: [{"id": "tocbook", "kind": "pdf", "source": "/x.pdf"}]

        def slow(source):
            started.set()
            go.wait(5)
            return [{"title": "old", "page": 1, "level": 0}]
        serve.pdf_toc = slow
        try:
            got = []
            t = threading.Thread(target=lambda: got.append(serve.toc("tocbook")))
            t.start()
            self.assertTrue(started.wait(5))
            serve.toc_forget()                                      # (the book's edition chosen anew meanwhile)
            go.set()
            t.join(5)
            self.assertEqual(got[0][0]["title"], "old")             # (the one who asked has it)
            self.assertNotIn("tocbook", serve.TOC_CACHE)            # (and it is made again for the next)
            serve.toc("tocbook")
            self.assertIn("tocbook", serve.TOC_CACHE)
        finally:
            serve.books, serve.pdf_toc = keep
            serve.toc_forget()


class FakeBuild:
    """What native.Shelf asks of build.py, for the queue's tests."""

    def __init__(self, web):
        self.WEB = web
        self.BOOKS = os.path.join(web, "data", "books.json")
        self.NATIVE_SET = os.path.join(web, "..", "notes", "native.json")
        self.read_json = serve.read_json
        self.logs = []

    def write_json_atomic(self, path, obj, indent=None):
        serve.write_json(path, obj)

    def log(self, msg):
        self.logs.append(msg)


class TestShelfQueue(unittest.TestCase):
    def shelf(self):
        return native.Shelf(FakeBuild(tempfile.mkdtemp(dir=_TMP.name)), start=False)

    def test_a_book_taken_from_the_queue_is_the_one_doing_in_the_same_step(self):
        # (the library thread asked for it again between its leaving the queue and its being marked: it was queued twice)
        sh = self.shelf()

        class Slow(OrderedDict):
            def popitem(self, last=True):
                got = super().popitem(last)
                time.sleep(0.3)
                return got
        sh.todo = Slow()
        sh.want("/p/a.pdf", "fp")
        job = []
        t = threading.Thread(target=lambda: job.append(sh.take()))
        t.start()
        time.sleep(0.1)
        sh.want("/p/a.pdf", "fp")
        t.join()
        self.assertEqual(job, [("fp", "/p/a.pdf")])
        self.assertEqual((list(sh.todo), sh.doing), ([], "fp"))
        sh.done("fp", "无法整理")
        self.assertEqual((sh.doing, sh.why("fp")), (None, "无法整理"))
        sh.want("/p/a.pdf", "fp")                                    # (failed: not queued again, till asked for anew)
        self.assertEqual(list(sh.todo), [])
        sh.retry("/p/a.pdf", "fp")
        self.assertEqual((list(sh.todo), sh.why("fp")), (["fp"], None))

    def test_asked_for_by_many_threads_while_one_works_through_them(self):
        sh = self.shelf()
        fps = ["f%02d" % i for i in range(30)]
        stop, bad, count = threading.Event(), [], Counter()

        def consumer():
            while not stop.is_set():
                job = sh.take()
                if not job:
                    time.sleep(0.0005)
                    continue
                time.sleep(0.001)                                    # (the others ask for it meanwhile)
                if job[0] in sh.todo or sh.doing != job[0]:
                    bad.append(job[0])
                count[job[0]] += 1
                sh.done(job[0], "x" if count[job[0]] % 3 == 0 else None)

        def asker(k):
            n = 0
            while not stop.is_set():
                n += 1
                for fp in fps[k::3]:
                    sh.want("/p/" + fp, fp) if n % 5 else sh.retry("/p/" + fp, fp)
                    sh.why(fp), sh.failures()
                time.sleep(0.0002)
        c = threading.Thread(target=consumer)
        c.start()
        askers = [threading.Thread(target=asker, args=(k,)) for k in range(3)]
        for t in askers:
            t.start()
        end = time.time() + 10
        while sum(count.values()) < 300 and time.time() < end:
            time.sleep(0.01)
        stop.set()
        for t in askers + [c]:
            t.join()
        res = []
        self.assertEqual([r for r in res if isinstance(r, BaseException)], [])
        self.assertEqual(bad, [])
        self.assertGreaterEqual(sum(count.values()), 300)

    def test_changes_of_an_entry_are_made_on_the_entry_as_it_is_now(self):
        sh = self.shelf()
        sh.put("fp", {"id": "a-print", "origin": "/1", "read": 0, "schema": native.SCHEMA})

        def reads():
            for k in range(1, 30):
                sh.amend("fp", read=k)
        res = together([reads, lambda: [sh.amend("fp", origin="/%d" % i) for i in range(2, 30)]])
        self.assertEqual([r for r in res if isinstance(r, BaseException)], [])
        e = sh.all()["fp"]
        self.assertEqual((e["read"], e["origin"], e["id"]), (29, "/29", "a-print"))
        sh.amend("fp", read=None)
        self.assertNotIn("read", sh.all()["fp"])
        self.assertIsNone(sh.amend("gone", read=1))


# ---------------------------------------------------------------- when the model's server is asked for
def make_pdf(path, pages):
    """A PDF with a text layer: pages = [(width, height, [lines])] (Helvetica; an empty list: a page with no text)."""
    objs = ["<< /Type /Catalog /Pages 2 0 R >>",
            "<< /Type /Pages /Kids [%s] /Count %d >>" % (" ".join("%d 0 R" % (4 + 2 * i) for i in range(len(pages))), len(pages)),
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    for i, (w, h, lines) in enumerate(pages):
        objs.append("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %g %g] /Contents %d 0 R /Resources << /Font << /F1 3 0 R >> >> >>"
                    % (w, h, 5 + 2 * i))
        ops = "BT /F1 12 Tf 14 TL 40 %g Td %s ET" % (h - 60, " ".join("(%s) Tj T*" % x for x in lines))
        objs.append("<< /Length %d >>\nstream\n%s\nendstream" % (len(ops), ops))
    out, offs = b"%PDF-1.4\n", []
    for n, o in enumerate(objs, 1):
        offs.append(len(out))
        out += ("%d 0 obj\n%s\nendobj\n" % (n, o)).encode("latin-1")
    xref = len(out)
    out += ("xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)).encode()
    out += "".join("%010d 00000 n \n" % o for o in offs).encode()
    out += ("trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)).encode()
    with open(path, "wb") as f:
        f.write(out)


def load_build(folder):
    """A copy of build.py loaded afresh, its folders in `folder`, the model's address nowhere, no lock, no OCR."""
    os.environ["MLX_URL"] = "http://127.0.0.1:9"
    try:
        spec = importlib.util.spec_from_file_location("build_t%d" % time.time_ns(), os.path.join(ROOT, "build.py"))
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
    finally:
        os.environ.pop("MLX_URL", None)
    m.CACHE_DIR = os.path.join(folder, "cache")
    m.WEB = os.path.join(folder, "web")
    m.LEGACY_CACHE, m.CACHE = os.path.join(m.CACHE_DIR, "translations.json"), os.path.join(m.CACHE_DIR, "translations.jsonl")
    m.STATUS, m.LOG, m.LOCK = (os.path.join(m.CACHE_DIR, n) for n in ("status.json", "build.log", "run.lock"))
    m.SKIPPED = os.path.join(m.CACHE_DIR, "skipped.json")
    m.BOOKS = os.path.join(m.WEB, "data", "books.json")
    m.NATIVE_SET = os.path.join(folder, "notes", "native.json")
    m.TITLES = os.path.join(folder, "notes", "titles.json")
    m.log = lambda msg: None
    m.take_lock = m.release_lock = lambda: None
    m.vision_ocr_bin = lambda: None
    m.STATUS_NOW.clear()
    return m


class TestModelOnlyWhenNeeded(unittest.TestCase):
    """build.py asks for the model's server (ensure_mlx_server) only when a sentence is about to go to it."""

    def setUp(self):
        self.dir = tempfile.mkdtemp(dir=_TMP.name)
        self.b = load_build(self.dir)
        self.asked = []
        self.b.ensure_mlx_server = lambda: self.asked.append(1)
        # (nothing reaches a model: what would is put in its place)
        self.b.Translator._request_local = lambda tr, text, temperature=0: ["译文：" + text[:6]]
        self.b.Translator._request_para = lambda tr, ctx, sents: ["译文：" + t[:6] for t in sents]

    def run_main(self, *argv):
        keep = sys.argv
        sys.argv = ["build.py", *argv]
        try:
            self.b.main()
        finally:
            sys.argv = keep

    def tr(self, **k):
        return self.b.Translator(engine="mlx", pace=0, workers=3, **k)

    def test_nothing_to_translate_asks_for_nothing(self):
        tr = self.tr()
        self.assertEqual(tr.translate([]), 0)
        self.assertEqual(tr.translate_paras([[], []]), 0)
        self.assertEqual(tr._translate_local([]), 0)
        tr.translate(["a"])                                          # (fewer letters than a sentence needs: left as it is)
        self.assertEqual(self.asked, [])

    def test_a_sentence_new_to_the_cache_asks_once_however_many_threads_go(self):
        tr = self.tr()
        tr.translate_paras([["The hens lay eggs in spring.", "The geese do not."], ["Plough the field in autumn."]])
        self.assertEqual(self.asked, [1])
        before = len(self.asked)
        tr.translate_paras([["The hens lay eggs in spring."]])      # (all in the cache now)
        tr.translate(["Plough the field in autumn."])
        self.assertEqual(len(self.asked), before)
        tr2 = self.tr()                                              # (a run of its own, the cache read from disk: all had)
        tr2.translate_paras([["The hens lay eggs in spring."]])
        self.assertEqual(len(self.asked), before)

    def test_the_other_engines_never_ask(self):
        tr = self.b.Translator(engine="google", pace=0)
        tr.cache[tr.key("Fine text here.")] = "好"
        tr.translate(["Fine text here."])
        self.assertEqual(self.asked, [])

    def page(self, name, n, en, native_page=False, extra=None):
        d = os.path.join(self.b.WEB, "data", name)
        os.makedirs(d, exist_ok=True)
        page = {"kind": "pdf", "paras": [[{"id": "s0", "en": en, "zh": "旧译文"}]], "complete": True}
        if native_page:
            page.update(native=True, zh="")
        page.update(extra or {})
        with open(os.path.join(d, "p%03d.json" % n), "w") as f:
            json.dump(page, f)
        return os.path.join(d, "p%03d.json" % n)

    def google(self, tr, en):
        k = tr.key(en)
        tr.origin[k], tr.cache[k] = "google", "旧译文"

    def test_retranslate_with_nothing_to_redo_does_not_ask(self):
        self.page("b", 1, "A sentence nobody translated by machine.")
        self.run_main("retranslate")
        self.assertEqual(self.asked, [])
        self.assertEqual(self.b.read_json(self.b.STATUS, {}).get("state"), "finished")

    def test_retranslate_redoes_the_translations_and_leaves_the_books_read_as_printed_alone(self):
        en = "The goose sleeps in the barn tonight."
        mine = self.page("tr", 1, en)
        printed = self.page("tr-print", 1, en, native_page=True)
        os.makedirs(self.b.CACHE_DIR, exist_ok=True)
        with open(os.path.join(self.b.CACHE_DIR, "translations.jsonl"), "w") as f:      # (google's, in the cache)
            tr0 = self.tr()
            f.write(json.dumps({"k": tr0.key(en), "v": "谷歌的译文", "e": "google"}, ensure_ascii=False) + "\n")
        self.run_main("retranslate")
        self.assertEqual(self.asked, [1])
        got = {}
        for n, f in (("tr", mine), ("print", printed)):
            with open(f) as fh:
                got[n] = json.load(fh)["paras"][0][0]["zh"]
        self.assertEqual(got["tr"], "译文：The go")
        self.assertEqual(got["print"], "旧译文")                     # (its page was not touched)

    def test_a_library_with_no_book_chosen_asks_for_nothing(self):
        lib = os.path.join(self.dir, "lib")
        os.makedirs(lib)
        make_pdf(os.path.join(lib, "one.pdf"), [(400, 600, ["Plough the field in autumn and sow the wheat."])] * 2)
        self.run_main("library", lib)
        self.assertEqual(self.asked, [])
        self.assertEqual(self.b.read_json(self.b.STATUS, {}).get("state"), "idle")

    def test_a_book_asks_when_it_has_sentences_to_translate_and_not_again_once_all_are_built(self):
        pdf = os.path.join(self.dir, "lib", "one.pdf")
        os.makedirs(os.path.dirname(pdf))
        make_pdf(pdf, [(400, 600, ["Plough the field in autumn and sow the wheat.", "Keep the hens warm in winter."])] * 2)
        fp = self.b.fingerprint(pdf)
        os.makedirs(os.path.dirname(self.b.NATIVE_SET))
        with open(self.b.NATIVE_SET, "w") as f:
            json.dump({fp: False}, f)                                # (the reader chose it for translation)
        for argv in (("pdf", pdf), ("library", os.path.dirname(pdf))):
            with self.subTest(argv[0]):
                self.asked.clear()
                for name in ("translations.jsonl", "translations.json"):
                    if os.path.exists(os.path.join(self.b.CACHE_DIR, name)):
                        os.remove(os.path.join(self.b.CACHE_DIR, name))
                shutil_rmtree(os.path.join(self.b.WEB, "data"))
                if os.path.exists(self.b.TITLES):
                    os.remove(self.b.TITLES)
                self.run_main(*argv)
                self.assertEqual(self.asked, [1])                    # (the title, the sentences: one asking)
                self.asked.clear()
                self.run_main(*argv)                                 # (all built, all in the cache: the model is not wanted)
                self.assertEqual(self.asked, [])
                self.assertEqual(self.b.read_json(self.b.STATUS, {}).get("state"), "finished")


def shutil_rmtree(path):
    import shutil
    shutil.rmtree(path, ignore_errors=True)


# ---------------------------------------------------------------- which PDFs are slides, and the ids of printed editions
class TestDeckAndIds(unittest.TestCase):
    SLIDE = (960, 540)

    def test_slides(self):
        self.assertTrue(native.is_deck([self.SLIDE] * 30, [150] * 30))
        self.assertTrue(native.is_deck([self.SLIDE] * 30, [150] * 25 + [3000] * 5))          # (a few dense ones among them)

    def test_a_deck_of_one_page_or_of_hundreds_is_a_deck(self):
        self.assertTrue(native.is_deck([self.SLIDE], [150]))
        self.assertTrue(native.is_deck([self.SLIDE] * 1000, [150] * 1000))

    def test_a_scan_is_not_taken_for_slides(self):
        # (no text layer: every page "few letters"; a landscape scan of a book was a deck, and stayed one after Vision read it)
        self.assertFalse(native.is_deck([(1400, 1000)] * 60, [0] * 60))
        self.assertFalse(native.is_deck([self.SLIDE] * 40, [3] * 40))
        self.assertTrue(native.is_scan(0, 10) and not native.is_scan(500, 10))

    def test_a_chinese_character_counts_for_more_than_a_letter(self):
        sizes = [(1000, 700)] * 20
        self.assertTrue(native.is_deck(sizes, [900] * 20))                      # (900 letters: a slide of English)
        self.assertFalse(native.is_deck(sizes, [900] * 20, [900] * 20))        # (900 characters: a page of a Chinese report)
        self.assertTrue(native.is_deck(sizes, [300] * 20, [300] * 20))         # (a slide with 300)

    def test_what_is_not_landscape_or_is_large_or_full_of_text_is_not_a_deck(self):
        self.assertFalse(native.is_deck([(595, 842)] * 30, [100] * 30))
        self.assertFalse(native.is_deck([(1000, 700)] * 5 + [(595, 842)] * 25, [100] * 30))     # (80 % at least landscape)
        self.assertTrue(native.is_deck([(1000, 700)] * 24 + [(595, 842)] * 6, [100] * 30))
        self.assertFalse(native.is_deck([(2400, 1350)] * 30, [100] * 30))
        self.assertFalse(native.is_deck([(1000, 700)] * 30, [2500] * 30))
        self.assertFalse(native.is_deck([], []))

    def test_the_books_page_is_the_middle_one_not_the_cover(self):
        sizes = [(420, 595)] + [self.SLIDE] * 9
        self.assertEqual(native.median_size(sizes), self.SLIDE)
        self.assertEqual(native.median_size([(600, 800)]), (600, 800))
        self.assertTrue(native.is_deck(sizes, [100] * 10))

    def test_the_printed_edition_has_PRINT_after_the_id_once(self):
        self.assertEqual(native.print_id("foo-1a2b3c"), "foo-1a2b3c-print")
        self.assertEqual(native.print_id("foo-1a2b3c-print"), "foo-1a2b3c-print")

    # ---- through Shelf.prepare, with PDFs made here
    def shelf(self, build=None):
        d = tempfile.mkdtemp(dir=_TMP.name)
        b = build or load_build(d)
        return d, b, native.Shelf(b, start=False)

    def test_prepare_takes_a_deck_by_its_middle_page_and_a_scan_for_a_book(self):
        d, b, sh = self.shelf()
        deck, scan = os.path.join(d, "deck.pdf"), os.path.join(d, "scan.pdf")
        make_pdf(deck, [(420, 595, ["Cover of the course"])] + [(960, 540, ["Slide %d of the lesson on patents" % i]) for i in range(1, 6)])
        make_pdf(scan, [(1100, 800, [])] * 6)
        sh.prepare(deck, "fpdeck")
        sh.prepare(scan, "fpscan")
        e, s = sh.all()["fpdeck"], sh.all()["fpscan"]
        self.assertTrue(e["id"].endswith("-print") and e["deck"] and e["total"] == 6 == e["real"])
        self.assertEqual(e["aspect"], round(960 / 540, 4))
        self.assertEqual(e["mm"], [round(960 / 72 * 25.4, 1), round(540 / 72 * 25.4, 1)])     # (not the cover's)
        self.assertNotIn("deck", s)
        self.assertEqual(s["total"], 6 // 2 + 1)
        with open(os.path.join(b.WEB, "data", e["id"], "p002.json")) as f:
            self.assertEqual(json.load(f)["spread"], [2])            # (a slide to a page)

    def test_a_scan_of_slides_is_told_from_a_scan_of_a_book_by_reading_a_few_of_its_pages(self):
        d, b, sh = self.shelf()
        b.vision_ocr_bin = lambda: "/x/vision-ocr"
        read = []
        words = [60]                                             # (letters on a page, as Vision reads them)

        def ocr_words(path, first, last, langs=None):
            read.append((first, last))
            return [{"page": first, "W": 960, "H": 540}]
        b.ocr_words, b.ocr_bbox_layout = ocr_words, lambda pg: ""
        keep = native.paragraphs
        native.paragraphs = lambda b_, xml, W, H: [[{"text": "w" * words[0], "rects": []}]] if xml == "" else keep(b_, xml, W, H)    # (Vision's layout is "" here)
        try:
            slides, book = os.path.join(d, "slides.pdf"), os.path.join(d, "book.pdf")
            make_pdf(slides, [(960, 540, [])] * 12)
            make_pdf(book, [(1100, 800, [])] * 12)
            sh.prepare(slides, "fps")
            self.assertTrue(sh.all()["fps"]["deck"])
            self.assertTrue(0 < len(read) <= 5 and all(a == z for a, z in read))     # (a few pages, one at a time)
            self.assertEqual(sh.all()["fps"]["read"], 0)                              # (and the rest of its text is read as before)
            words[0] = 3000
            sh.prepare(book, "fpb")
            self.assertNotIn("deck", sh.all()["fpb"])
            words[0] = 0
            sh.prepare(os.path.join(d, "slides.pdf"), "fpe")                          # (nothing to read on them: a book)
            self.assertNotIn("deck", sh.all()["fpe"])
            b.vision_ocr_bin = lambda: None
            sh.prepare(slides, "fpn")                                                  # (no Vision: not told, a book)
            self.assertNotIn("deck", sh.all()["fpn"])
        finally:
            native.paragraphs = keep

    def test_prepare_gives_an_old_edition_the_id_with_PRINT_and_clears_what_it_left_over_the_translation(self):
        d, b, sh = self.shelf()
        pdf = os.path.join(d, "book.pdf")
        make_pdf(pdf, [(400, 600, ["Plough the field in autumn and sow the wheat."])] * 4)
        old = "book-abc123"
        sh.put("fpb", {"id": old, "title": "Book", "source": pdf, "origin": pdf, "fingerprint": "fpb", "schema": 1, "native": True})
        self.assertIsNone(sh.ready("fpb"))                           # (an entry of the old id is not ready: it is made again)
        folder = os.path.join(b.WEB, "data", old)
        os.makedirs(folder)
        for name, body in (("p001.json", {"native": True}), ("p002.json", {"kind": "pdf", "complete": True, "paras": []}),
                           ("p003.json", {"native": True})):
            with open(os.path.join(folder, name), "w") as f:
                json.dump(body, f)
        sh.prepare(pdf, "fpb")
        e = sh.all()["fpb"]
        self.assertEqual(e["id"], old + "-print")
        self.assertIsNotNone(sh.ready("fpb"))
        self.assertEqual(sorted(os.listdir(folder)), ["p002.json"])  # (the printed ones taken away, the translation's left)
        self.assertTrue(os.path.exists(os.path.join(b.WEB, "data", old + "-print", "p001.json")))
        # (a book with no entry: the id the translator would give it, with PRINT)
        sh.prepare(pdf, "fpother")
        self.assertTrue(sh.all()["fpother"]["id"].endswith("-print"))
        self.assertTrue(all(x["id"].endswith("-print") for x in sh.all().values()))


class TestPerfContracts(unittest.TestCase):
    """Regression tests for optimized backend paths: Index, leaf_hashes, books.json ETag/gzip,
    SharedZip LRU, erase_text_bytes, Pipe multi-chunk framing, and build.py parsers."""

    def test_index_exact_search_and_incremental_updates(self):
        d = tempfile.mkdtemp(dir=_TMP.name)
        b1, b2 = os.path.join(d, "b1"), os.path.join(d, "b2")
        os.makedirs(b1); os.makedirs(b2)
        p1 = os.path.join(b1, "p001.json")
        p2 = os.path.join(b2, "p001.json")
        serve.write_json(p1, {"paras": [[
            {"id": "s0", "en": "Patent law protects inventions.", "zh": "专利法保护发明。"},
            {"id": "s1", "en": "Time flies fast.", "zh": "光阴似箭。"},
        ]]})
        serve.write_json(p2, {"paras": [[
            {"id": "s0", "en": "A second time around.", "zh": "第二次。"},
        ]]})
        keep = (serve.DATA, serve.NATIVE)
        serve.DATA, serve.NATIVE = d, None
        idx = serve.Index()
        try:
            r = idx.search("time", limit=1)
            self.assertEqual(r["total"], 2)
            self.assertEqual(len(r["hits"]), 1)
            self.assertEqual(r["per_book"], {"b1": 1, "b2": 1})
            # Cross-language terms within the same sentence match
            r2 = idx.search("patent 保护")
            self.assertEqual(r2["total"], 1)
            self.assertEqual(r2["hits"][0]["sid"], "s0")
            # Single-book search
            r3 = idx.search("time", book="b2")
            self.assertEqual((r3["total"], r3["hits"][0]["book"]), (1, "b2"))
            # The book being read first, and at most so many of any one book; all of them counted
            self.assertEqual([h["book"] for h in idx.search("time", first="b2")["hits"]], ["b2", "b1"])
            self.assertEqual([h["book"] for h in idx.search("time", first="b1")["hits"]], ["b1", "b2"])
            r5 = idx.search("e", per=1)
            self.assertEqual(sorted(h["book"] for h in r5["hits"]), ["b1", "b2"])
            self.assertEqual(r5["total"], sum(r5["per_book"].values()))
            self.assertEqual(r5["total"], idx.search("e")["total"])
            self.assertEqual(r5["total"], 3)
            # Control characters never crash
            self.assertEqual(idx.search("a\x1eb")["total"], 0)
            # Incremental update: edit p1, add b1/p002, remove b2/p001
            time.sleep(0.01)
            serve.write_json(p1, {"paras": [[{"id": "s0", "en": "Fresh token xylophone.", "zh": "木琴。"}]]})
            serve.write_json(os.path.join(b1, "p002.json"), {"paras": [[{"id": "s0", "en": "Another xylophone.", "zh": ""}]]})
            os.remove(p2)
            r4 = idx.search("xylophone")
            self.assertEqual(r4["total"], 2)
            self.assertEqual(idx.search("time")["total"], 0)
        finally:
            serve.DATA, serve.NATIVE = keep

    def test_leaf_hashes_incremental_and_astral_utf16(self):
        d = tempfile.mkdtemp(dir=_TMP.name)
        bd = os.path.join(d, "b1")
        os.makedirs(bd)
        p1 = os.path.join(bd, "p001.json")
        p2 = os.path.join(bd, "p002.json")
        serve.write_json(p1, {"paras": [[{"id": "s0", "en": "Hello 🌍 world"}]]})
        serve.write_json(p2, {"paras": [[{"id": "s0", "en": "Second page"}]]})
        # Pure reference UTF-16LE FNV-1a
        def ref_fnv(s):
            h = 0x811c9dc5
            raw = s.encode("utf-16-le")
            for i in range(0, len(raw), 2):
                h = ((h ^ (raw[i] | (raw[i + 1] << 8))) * 0x01000193) & 0xffffffff
            return h
        self.assertEqual(serve.fnv1a_utf16("1Hello 🌍 world"), ref_fnv("1Hello 🌍 world"))
        keep = (serve.DATA, serve.NATIVE, serve.books)
        serve.DATA, serve.NATIVE = d, None
        serve.books = lambda: [{"id": "b1", "pages": [1, 2], "total": 2}]
        serve._LEAVES.pop("b1", None)
        serve._LEAF_PAGES.pop("b1", None)
        try:
            h1 = serve.leaf_hashes("b1")
            self.assertEqual(h1, [ref_fnv("1Hello 🌍 world"), ref_fnv("2Second page")])
            time.sleep(0.01)
            serve.write_json(p2, {"paras": [[{"id": "s0", "en": "Updated page"}]]})
            h2 = serve.leaf_hashes("b1")
            self.assertEqual(h2[0], h1[0])
            self.assertEqual(h2[1], ref_fnv("2Updated page"))
        finally:
            serve.DATA, serve.NATIVE, serve.books = keep
            serve._LEAVES.pop("b1", None)
            serve._LEAF_PAGES.pop("b1", None)

    def test_books_json_etag_304_gzip_and_send_json_gzip(self):
        d = tempfile.mkdtemp(dir=_TMP.name)
        data_dir = os.path.join(d, "data")
        os.makedirs(data_dir)
        notes_path = os.path.join(d, "notes.json")
        books_list = [{"id": "b%03d" % i, "title": "Book %d" % i, "pages": list(range(1, 20))} for i in range(30)]
        serve.write_json(os.path.join(data_dir, "books.json"), books_list)
        serve.write_json(notes_path, [{"id": "n%d" % i, "text": "note content " * 10} for i in range(20)])
        keep = (serve.DATA, serve.NATIVE, serve.NOTES, serve._BOOKS_SNAP)
        serve.DATA, serve.NATIVE, serve.NOTES, serve._BOOKS_SNAP = data_dir, None, notes_path, None
        srv = serve.Server(("127.0.0.1", 0), functools.partial(serve.Handler, directory=d))
        port = srv.server_address[1]
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            def get(path, **hdrs):
                c = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
                c.request("GET", path, headers=hdrs)
                r = c.getresponse()
                body = r.read()
                h = {k.lower(): v for k, v in r.getheaders()}
                c.close()
                return r.status, h, body

            st, h_raw, b_raw = get("/data/books.json")
            self.assertEqual(st, 200)
            self.assertNotIn("content-encoding", h_raw)
            self.assertNotIn("-gz", h_raw["etag"])

            st, h_gz, b_gz = get("/data/books.json", **{"Accept-Encoding": "gzip"})
            self.assertEqual((st, h_gz["content-encoding"], h_gz["vary"]), (200, "gzip", "Accept-Encoding"))
            self.assertIn("-gz", h_gz["etag"])
            self.assertEqual(gzip.decompress(b_gz), b_raw)
            self.assertLess(len(b_gz), len(b_raw) // 2)

            st304, h304, b304 = get("/data/books.json", **{"Accept-Encoding": "gzip", "If-None-Match": h_gz["etag"]})
            self.assertEqual((st304, b304, h304["etag"]), (304, b"", h_gz["etag"]))

            # Modifying books.json invalidates snapshot immediately
            time.sleep(0.01)
            books_list.append({"id": "b999", "title": "New Book", "pages": [1]})
            serve.write_json(os.path.join(data_dir, "books.json"), books_list)
            st_new, h_new, b_new = get("/data/books.json", **{"Accept-Encoding": "gzip", "If-None-Match": h_gz["etag"]})
            self.assertEqual(st_new, 200)
            self.assertNotEqual(h_new["etag"], h_gz["etag"])
            self.assertEqual(len(json.loads(gzip.decompress(b_new))), 31)

            # Large /api/notes response uses conditional gzip
            st_n, h_n, b_n = get("/api/notes", **{"Accept-Encoding": "gzip"})
            self.assertEqual((st_n, h_n["content-encoding"]), (200, "gzip"))
            self.assertEqual(len(json.loads(gzip.decompress(b_n))), 20)
        finally:
            srv.shutdown()
            srv.server_close()
            serve.DATA, serve.NATIVE, serve.NOTES, serve._BOOKS_SNAP = keep

    def test_shared_zip_lru_and_file_replacement(self):
        import zipfile
        d = tempfile.mkdtemp(dir=_TMP.name)
        zp = os.path.join(d, "book.epub")
        with zipfile.ZipFile(zp, "w") as z:
            z.writestr("a.txt", b"hello v1")
        sz = serve.SharedZip(zp)
        self.assertEqual(sz.read("a.txt"), b"hello v1")
        self.assertIn("a.txt", sz.cache)
        time.sleep(0.01)
        tmp = zp + ".new"
        with zipfile.ZipFile(tmp, "w") as z:
            z.writestr("a.txt", b"hello v2 updated")
        os.replace(tmp, zp)
        self.assertEqual(sz.read("a.txt"), b"hello v2 updated")
        sz.z.close()

    def test_erase_text_bytes_erases_text_and_keeps_rule(self):
        import io
        from PIL import Image, ImageDraw
        d = tempfile.mkdtemp(dir=_TMP.name)
        src = os.path.join(d, "page.jpg")
        im = Image.new("RGB", (300, 120), (242, 236, 224))
        dr = ImageDraw.Draw(im)
        # Sparse dark vertical glyph strokes (<30% of box area, so paper remains dominant)
        for x in range(70, 195, 10):
            dr.rectangle((x, 38, x + 2, 52), fill=(20, 20, 20))
        dr.line((20, 45, 280, 45), fill=(15, 15, 15), width=2)       # horizontal rule extending outside box
        dr.line((105, 10, 105, 100), fill=(15, 15, 15), width=2)     # vertical rule extending outside box
        im.save(src, quality=95)
        b = load_build(d)
        out_bytes = b.erase_text_bytes(src, [(60, 35, 200, 55)], 300, 120)
        out_im = Image.open(io.BytesIO(out_bytes))
        self.assertEqual(out_im.size, (300, 120))
        # Dark glyph stroke (not on either rule) is restored to paper brightness (> 200)
        r, g, bl = out_im.getpixel((130, 40))
        self.assertGreater(min(r, g, bl), 200)
        # Horizontal and vertical rule pixels across the box are preserved dark (< 80)
        self.assertLess(max(out_im.getpixel((130, 45))), 80)
        self.assertLess(max(out_im.getpixel((105, 40))), 80)

    def test_pipe_bytearray_reader_handles_large_and_coalesced_messages(self):
        import faces
        d = tempfile.mkdtemp(dir=_TMP.name)
        exe = os.path.join(d, "bigchrome")
        with open(exe, "w") as f:
            f.write("""#!%s
import json, os, sys
buf = b""
while True:
    chunk = os.read(3, 65536)
    if not chunk:
        break
    buf += chunk
    while b"\\0" in buf:
        msg, buf = buf.split(b"\\0", 1)
        m = json.loads(msg)
        if m["method"] == "Browser.close":
            sys.exit(0)
        if m["method"] == "Big":
            payload = "A" * 400000
            os.write(4, json.dumps({"id": m["id"], "result": {"data": payload}}).encode() + b"\\0")
        else:
            os.write(4, json.dumps({"id": m["id"], "result": {"ok": m["method"]}}).encode() + b"\\0")
""" % sys.executable)
        os.chmod(exe, 0o755)
        pipe = faces.Pipe(exe, 1, prefix="br-test-big-")
        try:
            res = pipe.call("Big")
            self.assertEqual(len(res["data"]), 400000)
            i1, w1 = pipe._send("M1")
            i2, w2 = pipe._send("M2")
            self.assertEqual(pipe._wait("M1", i1, w1)["ok"], "M1")
            self.assertEqual(pipe._wait("M2", i2, w2)["ok"], "M2")
        finally:
            pipe.close()

    def test_epub_parse_lines_et_matches_line_parser_and_sentences_of_two_pointer(self):
        b = load_build(tempfile.mkdtemp(dir=_TMP.name))
        xhtml = ('<?xml version="1.0" encoding="utf-8"?>'
                 '<html xmlns="http://www.w3.org/1999/xhtml"><body>'
                 '<div id="TextContainer0">'
                 '<div class="f1 fs1" style="bottom:100px;left:20px">Hello <span style="margin-left:12px">world</span>!</div>'
                 '<div class="t2" style="bottom:80px;left:20px"><span class="f2 fs3">Second line.</span></div>'
                 '</div></body></html>')
        lp = b.LineParser(); lp.feed(xhtml)
        self.assertEqual(b.parse_epub_lines(xhtml), lp.lines)
        # Fallback on malformed XML still works
        bad_html = '<div id="TextContainer1"><div class="f1">A & B</div></div>'
        lp2 = b.LineParser(); lp2.feed(bad_html)
        self.assertEqual(b.parse_epub_lines(bad_html), lp2.lines)
        # Two-pointer sentences_of matches brute-force overlap
        pa = b.Para()
        for w, first in [("First", True), ("sentence.", False), ("Second", False), ("one!", False), ("Third.", True)]:
            pa.add(w, {"w": w}, first)
        got = list(b.sentences_of(pa))
        self.assertEqual(len(got), 3)
        for s, e, parts in got:
            ref = [(max(s, us), min(e, ue), u) for us, ue, u in pa.units if us < e and ue > s]
            self.assertEqual(parts, ref)

    def test_http11_keepalive_and_epub_css_pruning_notext(self):
        import functools, http.client, zipfile, xml.etree.ElementTree as ET
        d = tempfile.mkdtemp(dir=_TMP.name)
        web_dir = os.path.join(d, "web")
        data_dir = os.path.join(web_dir, "data")
        os.makedirs(data_dir, exist_ok=True)
        # Build a synthetic EPUB with >32 KB FontSrc.css and Styles.css (500 unused rules + 1 used rule)
        ep = os.path.join(d, "test.epub")
        font_rules = "\n".join(
            '@font-face { font-family: f%dgen; src: url(../fonts/f%d.otf) format("opentype"); }' % (i, i)
            for i in range(600)
        )
        style_rules = ".PageContainer { overflow: hidden; }\n" + "\n".join(
            ".f%d { font-family: f%dgen; font-size: %dpx; }" % (i, i, 10 + (i % 20))
            for i in range(800)
        )
        self.assertGreaterEqual(len(font_rules), serve._CSS_PRUNE_MIN)
        self.assertGreaterEqual(len(style_rules), serve._CSS_PRUNE_MIN)
        xhtml = (
            '<?xml version="1.0" encoding="utf-8"?>'
            '<html xmlns="http://www.w3.org/1999/xhtml"><head>'
            '<link href="css/FontSrc.css" rel="stylesheet" type="text/css"/>'
            '<link href="css/Styles.css" rel="stylesheet" type="text/css"/>'
            '</head><body><div class="PageContainer">'
            '<div class="rh">Header</div>'
            '<div id="TextContainer1"><span class="f7">Hello world</span></div>'
            '</div></body></html>'
        )
        # Also a stylesheet with @media (must NOT be pruned; <link> stays verbatim)
        unsafe_css = "@media print { .f7 { color: red; } }\n" + ("/* pad */\n" * 4000)
        xhtml_unsafe = (
            '<?xml version="1.0" encoding="utf-8"?>'
            '<html xmlns="http://www.w3.org/1999/xhtml"><head>'
            '<link href="css/Unsafe.css" rel="stylesheet" type="text/css"/>'
            '</head><body><div id="TextContainer1"><span class="f7">Keep</span></div></body></html>'
        )
        with zipfile.ZipFile(ep, "w") as z:
            z.writestr("OEBPS/css/FontSrc.css", font_rules)
            z.writestr("OEBPS/css/Styles.css", style_rules)
            z.writestr("OEBPS/css/Unsafe.css", unsafe_css)
            z.writestr("OEBPS/p1.xhtml", xhtml)
            z.writestr("OEBPS/p2.xhtml", xhtml_unsafe)

        serve.write_json(os.path.join(data_dir, "books.json"), [
            {"id": "ep1", "title": "EP", "kind": "epub", "source": ep, "pages": [1]}
        ])
        keep = (serve.DATA, serve.NATIVE, serve._BOOKS_SNAP, dict(serve._ZIPS))
        serve.DATA, serve.NATIVE, serve._BOOKS_SNAP = data_dir, None, None
        serve._ZIPS.clear()
        srv = serve.Server(("127.0.0.1", 0), functools.partial(serve.Handler, directory=web_dir))
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            conn = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
            # 1) Multiple sequential requests reuse the SAME HTTP/1.1 TCP socket
            conn.request("GET", "/data/books.json", headers={"Accept-Encoding": "gzip"})
            r1 = conn.getresponse(); b1 = r1.read()
            self.assertEqual((r1.status, r1.version), (200, 11))
            sock1 = conn.sock
            etag_books = r1.getheader("ETag")

            conn.request("GET", "/data/books.json", headers={"Accept-Encoding": "gzip", "If-None-Match": etag_books})
            r2 = conn.getresponse(); b2 = r2.read()
            self.assertEqual((r2.status, b2), (304, b""))
            self.assertIs(conn.sock, sock1)  # kept alive on same socket

            # 2) Pruned EPUB XHTML: only f7 + PageContainer + f7gen @font-face with rewritten URL, strict XML valid
            conn.request("GET", "/data/ep1/book/OEBPS/p1.xhtml", headers={"Accept-Encoding": "gzip"})
            r3 = conn.getresponse(); raw3 = r3.read()
            self.assertEqual((r3.status, r3.getheader("Content-Encoding")), (200, "gzip"))
            self.assertIs(conn.sock, sock1)
            xml3 = gzip.decompress(raw3).decode("utf-8")
            ET.fromstring(xml3)
            self.assertIn("fonts/f7.otf", xml3)
            self.assertNotIn("fonts/f8.otf", xml3)
            self.assertIn(".PageContainer", xml3)
            self.assertIn(".f7{", xml3)
            self.assertNotIn(".f8{", xml3)
            etag_p1 = r3.getheader("ETag")

            # 3) Conditional 304 on pruned EPUB XHTML on the same keep-alive connection
            conn.request("GET", "/data/ep1/book/OEBPS/p1.xhtml", headers={"Accept-Encoding": "gzip", "If-None-Match": etag_p1})
            r4 = conn.getresponse(); b4 = r4.read()
            self.assertEqual((r4.status, b4), (304, b""))
            self.assertIs(conn.sock, sock1)

            # 4) ?notext=1 strips #TextContainer inner text & unused fonts, keeps outside text ("Header"), distinct ETag
            conn.request("GET", "/data/ep1/book/OEBPS/p1.xhtml?notext=1", headers={"Accept-Encoding": "gzip"})
            r5 = conn.getresponse(); raw5 = r5.read()
            self.assertEqual(r5.status, 200)
            self.assertNotEqual(r5.getheader("ETag"), etag_p1)
            xml5 = (gzip.decompress(raw5) if r5.getheader("Content-Encoding") == "gzip" else raw5).decode("utf-8")
            ET.fromstring(xml5)
            self.assertIn("Header", xml5)
            self.assertNotIn("Hello world", xml5)
            self.assertNotIn("fonts/f7.otf", xml5)
            self.assertIn('[id^="TextContainer"]{display:none!important}', xml5)

            # 5) Stylesheet with @media leaves <link> untouched
            conn.request("GET", "/data/ep1/book/OEBPS/p2.xhtml")
            r6 = conn.getresponse(); xml6 = r6.read().decode("utf-8")
            self.assertEqual(r6.status, 200)
            self.assertIn('href="css/Unsafe.css"', xml6)

            # 6) 404 closes connection cleanly (Connection: close)
            conn.request("GET", "/api/does-not-exist")
            r7 = conn.getresponse(); r7.read()
            self.assertEqual(r7.status, 404)
            self.assertEqual((r7.getheader("Connection") or "").lower(), "close")
            conn.close()
        finally:
            srv.shutdown()
            srv.server_close()
            for sz in serve._ZIPS.values():
                try:
                    sz.z.close()
                except Exception:
                    pass
            serve._ZIPS.clear()
            serve._ZIPS.update(keep[3])
            serve.DATA, serve.NATIVE, serve._BOOKS_SNAP = keep[0], keep[1], keep[2]

    def test_gate_reading_mtime_cache(self):
        """model_service.Gate.reading() caches reading.json by (mtime_ns, size) and invalidates on write/delete."""
        ra = load_reader_app()
        ms = ra.model_service
        g = object.__new__(ms.Gate)
        d = tempfile.mkdtemp(dir=_TMP.name)
        p = os.path.join(d, "reading.json")
        g.READING = p
        now = time.time()
        with open(p, "w", encoding="utf-8") as f:
            json.dump({"seen": now - 10, "input": now - 5}, f)
        s1, i1 = g.reading()
        self.assertTrue(8 <= s1 <= 15 and 3 <= i1 <= 10)
        sig1 = g._reading_cache[0]
        # Second call hits cache without changing signature
        g.reading()
        self.assertEqual(g._reading_cache[0], sig1)
        # Updating file invalidates cache (different size/mtime)
        with open(p, "w", encoding="utf-8") as f:
            json.dump({"seen": now - 100.5, "input": now - 200.5}, f)
        s2, i2 = g.reading()
        self.assertTrue(s2 >= 95 and i2 >= 195)
        self.assertNotEqual(g._reading_cache[0], sig1)
        # Deleting file resets cache cleanly
        os.unlink(p)
        self.assertEqual(g.reading(), (1e9, 1e9))
        self.assertEqual(g._reading_cache, (None, None))


if __name__ == "__main__":
    unittest.main(verbosity=1)
