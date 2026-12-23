"""Page faces for the reader's page turn.

The turn is drawn with WebGL (web/pagecurl.js): the leaf is a mesh bent round a cylinder, painted
with pictures of its two faces. A page cannot take a picture of itself (an EPUB page is an iframe,
a PDF page a picture with the translation set over it in HTML), so a headless Chrome in the
background opens the reader in "face" mode (web/app.js, FACE) with the same settings, lays out the
pages at the same size, and photographs each sheet with its worn edge (transparent PNG).

One Chrome, one tab, started at the first request and closed after IDLE s without one. It is
driven over --remote-debugging-pipe (fd 3 in, fd 4 out: JSON messages ending in a NUL byte).

Many requests may come at once (the server has a thread to each). A picture already made is handed
out at once, whatever else is being rendered: the caches have a small lock of their own (`mem`), held
for a moment, never across a render. Pictures are made one at a time (`lock`, one tab), and those
asking for the same picture at once wait for one render and share its result (flights.py). What is
shared is the sheets that render made, or those the caches held when it was found made already: a
waiter that does not find its own sheet among them asks once more. fit() has a flight of its own.

    FACES.get(port, cfg, book, page, side, fit, hr) -> PNG bytes or None
      cfg: {"pw":, "ph":, "dpr":, "prefs": {...}, "font": "..."}  (from the reader)
      side: "verso" (the original) or "recto" (the translation); "vbase" / "rbase": what lies under
        either page (its stack of pages, the pages beneath it), for the book as a thing (web/book.js)
      hr: that sheet at hr times the screen's pixels, for the reading glass (web/magnifier.js)
    FACES.fit(port, cfg, book, page) -> {"ui":, "k":, "lens":, "fit": [...]} or None
      the type sizes the translation of that page's unit was set in here (fitted as the reader
      fits them: the same browser at the same pixel ratio): the reader takes them instead of
      fitting the page itself as it turns to it (a tenth of a second and more, the turn waited)
      fit: the reader's own sizes for the blocks of the translation ([style, class] each), set as
        they are instead of fitted here: fitted by another browser (another version) or at
        another moment they came out a hair different, and the type changed as a turn began
"""
import base64
import fcntl
import glob
import json
import os
import shutil
import subprocess
import tempfile
import threading
import time
from collections import OrderedDict

from flights import Flights

CHROMES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
]
IDLE = 240                      # s without a request: Chrome is closed (~250 MB)
KEEP = 64                       # faces kept in memory (16 spreads)
KEEP_SHARP = 4                  # ... and of the sharp ones (several MB each)


def chrome_path():
    return next((p for p in CHROMES if os.access(p, os.X_OK)), None)


class Pipe:
    """Chrome DevTools protocol over the pipe."""

    def __init__(self, exe, dpr, prefix="bilingual-reader-faces-", extra=()):
        cmd_r, cmd_w = os.pipe()          # we write, Chrome reads (its fd 3)
        res_r, res_w = os.pipe()          # Chrome writes (its fd 4), we read

        def fds():
            # move both out of the way first: either may itself be fd 3 or 4
            a = fcntl.fcntl(cmd_r, fcntl.F_DUPFD, 10)
            b = fcntl.fcntl(res_w, fcntl.F_DUPFD, 10)
            os.dup2(a, 3)
            os.dup2(b, 4)

        # a profile of its own (a second Chrome on one profile quits at once), gone when it is
        self.profile = tempfile.mkdtemp(prefix=prefix)
        self.proc = subprocess.Popen(
            [exe, "--headless=new", "--remote-debugging-pipe", "--user-data-dir=" + self.profile,
             "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
             "--disable-background-networking", "--disable-component-update", "--mute-audio",
             "--hide-scrollbars", "--force-color-profile=srgb",
             # (a page left is not kept: its half gigabyte of pictures with it)
             "--disable-features=BackForwardCache",
             # the reader's pixel ratio as the screen's own: emulated (Emulation.setDeviceMetricsOverride)
             # the fonts are measured otherwise, every line a fraction of a pixel off the reader's
             # (the spacing seemed to change as a turn began and ended)
             "--force-device-scale-factor=%g" % dpr,
             *extra, "about:blank"],
            preexec_fn=fds, pass_fds=(3, 4), stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        os.close(cmd_r)
        os.close(res_w)
        self.out = os.fdopen(cmd_w, "wb", buffering=0)
        self.inp = os.fdopen(res_r, "rb", buffering=0)
        self.n = 0
        self.waiting = {}                 # id -> [Event, reply]
        self.lock = threading.Lock()
        self.closed = False               # Chrome's end of the pipe is shut: nothing more will be answered
        self.reading = threading.Thread(target=self.reader, daemon=True)
        self.reading.start()

    def reader(self):
        buf = bytearray()
        scan = 0
        while True:
            try:
                chunk = self.inp.read(1 << 18)
            except OSError:
                chunk = b""
            if not chunk:
                with self.lock:            # (a call that comes after this finds it shut, one before it is answered here)
                    self.closed = True
                    waiting = list(self.waiting.values())
                for w in waiting:
                    w[1] = {"error": {"message": "chrome closed"}}
                    w[0].set()
                return
            buf.extend(chunk)
            pos = 0
            while True:
                nul = buf.find(b"\0", pos if pos > scan else scan)
                if nul < 0:
                    break
                msg = bytes(buf[pos:nul])
                pos = nul + 1
                try:
                    m = json.loads(msg)
                except ValueError:
                    continue
                w = self.waiting.get(m.get("id"))
                if w:
                    w[1] = m
                    w[0].set()
            if pos:
                del buf[:pos]
            scan = len(buf)

    def _send(self, method, params=None, session=None):
        with self.lock:
            if self.closed:
                raise RuntimeError("%s: chrome closed" % method)
            self.n += 1
            i = self.n
            w = self.waiting[i] = [threading.Event(), None]
            msg = {"id": i, "method": method, "params": params or {}}
            if session:
                msg["sessionId"] = session
            try:
                self.out.write(json.dumps(msg).encode() + b"\0")
            except (OSError, ValueError) as e:       # (Chrome is gone: not left waiting for an answer that cannot come)
                self.waiting.pop(i, None)
                raise RuntimeError("%s: chrome closed (%s)" % (method, e))
        return i, w

    def _wait(self, method, i, w, timeout=30):
        try:
            if not w[0].wait(timeout):
                raise RuntimeError("%s: no answer" % method)
        finally:
            self.waiting.pop(i, None)
        if "error" in w[1]:
            raise RuntimeError("%s: %s" % (method, w[1]["error"].get("message")))
        return w[1].get("result", {})

    def call(self, method, params=None, session=None, timeout=30):
        i, w = self._send(method, params, session)
        return self._wait(method, i, w, timeout)

    def alive(self):
        return self.proc.poll() is None

    CLOSE_CALL, CLOSE_WAIT = 3, 5           # s: for Chrome to answer "close", and then to go

    def close(self):
        try:
            self.call("Browser.close", timeout=self.CLOSE_CALL)
        except Exception:
            pass
        try:
            self.proc.wait(self.CLOSE_WAIT)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()                # (reaped: not left a zombie)
        self.reading.join(2)                # (it sees the pipe shut once Chrome is gone)
        for f in (self.out, self.inp):
            try:
                f.close()
            except OSError:
                pass
        shutil.rmtree(self.profile, ignore_errors=True)


class Faces:
    def __init__(self):
        # profiles left by an earlier server (its Chrome quit with it: the pipe closed)
        for d in glob.glob(os.path.join(tempfile.gettempdir(), "bilingual-reader-faces*")):
            shutil.rmtree(d, ignore_errors=True)
        self.lock = threading.Lock()        # one render at a time (the one tab)
        self.mem = threading.Lock()         # the three caches: held for a moment, never across a render
        self.flights = Flights()            # the renders in hand: asked for twice at once, done once
        self.cache = OrderedDict()          # key -> PNG
        self.sharp = OrderedDict()          # (key, side, hr) -> PNG, for the reading glass
        self.fits = OrderedDict()           # (cfg, book, page, mtime) -> the unit's type sizes
        self.pipe = None
        self.session = None
        self.loaded = None                  # the settings the tab was opened with
        self.dpr = None                     # the pixel ratio Chrome was started with
        self.last = time.time()
        threading.Thread(target=self.watchdog, daemon=True).start()

    def watchdog(self):
        while True:
            time.sleep(20)
            self.close_if_idle()

    def close_if_idle(self):
        """Chrome closed if no request has come for IDLE s: not one that is rendering (the lock), and the
        time looked at again once the lock is had (a request may have come in between)."""
        if self.pipe and time.time() - self.last > IDLE and self.lock.acquire(blocking=False):
            try:
                if self.pipe and time.time() - self.last > IDLE:
                    self.stop()
            finally:
                self.lock.release()

    def stop(self):
        if self.pipe:
            self.pipe.close()
        self.pipe = self.session = self.loaded = self.dpr = None

    def start(self, dpr):
        exe = chrome_path()
        if not exe:
            raise RuntimeError("no Chrome found")
        self.pipe = Pipe(exe, dpr)
        self.dpr = dpr
        t = self.pipe.call("Target.createTarget", {"url": "about:blank"})["targetId"]
        self.session = self.pipe.call("Target.attachToTarget", {"targetId": t, "flatten": True})["sessionId"]
        self.loaded = None

    def call(self, method, params=None, timeout=30):
        return self.pipe.call(method, params, self.session, timeout)

    def js(self, expr, timeout=30):
        r = self.call("Runtime.evaluate", {"expression": expr, "awaitPromise": True, "returnByValue": True},
                      timeout)
        if r.get("exceptionDetails"):
            raise RuntimeError("page: %s" % r["exceptionDetails"].get("text"))
        return r.get("result", {}).get("value")

    def open(self, port, cfg, book, page):
        """(Re)load the reader in face mode with these settings."""
        pw, ph, dpr = float(cfg["pw"]), float(cfg["ph"]), float(cfg.get("dpr", 2))
        # wide and tall enough for both pages and their stacks at this size, all in view
        self.call("Emulation.setDeviceMetricsOverride", {
            "width": int(2 * pw + 200), "height": int(max(ph, pw * 2.4) + 200),
            "deviceScaleFactor": 0, "mobile": False})       # (0: the screen's, set at start)
        self.call("Emulation.setDefaultBackgroundColorOverride", {"color": {"r": 0, "g": 0, "b": 0, "a": 0}})
        base = "http://127.0.0.1:%d/" % port
        self.call("Page.navigate", {"url": base + "data/books.json"})
        self.wait("location.href.endsWith('books.json') && document.readyState === 'complete'")
        store = {"readerPrefs": json.dumps(cfg.get("prefs") or {}), "zhFontDefault": "kinghwa"}
        if cfg.get("font"):
            store["zhFont"] = cfg["font"]
        self.js("localStorage.clear(); for (const [k, v] of Object.entries(%s)) localStorage.setItem(k, v); 1"
                % json.dumps(store))
        self.call("Page.navigate", {"url": "%s?face=%g,%g#book=%s&page=%d" % (base, pw, ph, book, page)})
        self.wait("window.faceReady === true", 60)

    def wait(self, cond, timeout=20):
        end = time.time() + timeout
        delay = 0.025
        while time.time() < end:
            try:
                if self.js("!!(%s)" % cond, 5):
                    return
            except RuntimeError:
                pass
            time.sleep(delay)
            if delay < 0.05:
                delay = min(0.05, delay * 1.4)
        raise RuntimeError("page not ready: " + cond)

    def recall(self, cache, ck):
        """A picture already made (and now the latest used), or None."""
        with self.mem:
            png = cache.get(ck)
            if png is not None:
                cache.move_to_end(ck)
            return png

    def held(self, cache, key, side, hr):
        """The sheets of this page the caches hold now: {side: PNG} (for hr > 1 that one, sharp)."""
        with self.mem:
            if hr > 1:
                png = cache.get((key, side, hr))
                return {} if png is None else {side: png}
            return {s: png for (k, s), png in cache.items() if k == key}

    def rendered(self, have, work):
        """work() -> the sheets {side: PNG}, in its turn (one render at a time: one tab), the browser
        started afresh once if it fails; not if have() says, when the turn comes, that it was made while
        this one waited."""
        with self.lock:
            self.last = time.time()
            done = have()
            if done is not None:
                return done
            for attempt in (1, 2):
                try:
                    return work()
                except Exception:
                    self.stop()              # start afresh once
                    if attempt == 2:
                        raise

    def get(self, port, cfg, book, page, side, fit=None, hr=1):
        sig = json.dumps(cfg, sort_keys=True)
        mtime = self.mtime(book, page)
        if mtime is None:
            return None
        key = (sig, book, page, mtime, json.dumps(fit) if fit else None)
        cache, ck = (self.sharp, (key, side, hr)) if hr > 1 else (self.cache, (key, side))
        self.last = time.time()
        png = self.recall(cache, ck)            # (one already made is not kept waiting for a render in hand)
        if png is not None:
            return png

        def have():
            got = self.held(cache, key, side, hr)
            return got if side in got else None

        def work():
            if hr > 1:
                return self.sharpen(port, cfg, sig, key, book, page, side, fit, hr)
            return self.render(port, cfg, sig, key, book, page, fit)

        # (one render makes every sheet of a page: those who ask for its sheets at once share it. What is shared is
        # the sheets the render made, or, if the render was had already when the turn came, the sheets held then: that
        # may lack the one this asker wants (not made, or let go of), so for it the render is asked for once more)
        flight = ("get", key, side, hr) if hr > 1 else ("get", key)
        for _ in range(3):
            got, made = self.flights.run(flight, lambda: self.rendered_by(have, work))
            if side in got or made:
                return got.get(side)
        return None

    def rendered_by(self, have, work):
        """rendered(), and whether work() was what made what it returns (not found made already, by have())."""
        made = []

        def worked():
            made.append(1)
            return work()
        return self.rendered(have, worked), bool(made)

    def fit(self, port, cfg, book, page):
        sig = json.dumps(cfg, sort_keys=True)
        mtime = self.mtime(book, page)
        if mtime is None:
            return None
        fkey = (sig, book, page, mtime)
        self.last = time.time()
        with self.mem:
            sizes = self.fits.get(fkey)
        if sizes is None:
            # (the render of the page's pictures without sizes of their own: the sheets it makes are kept, and had
            # when they are asked for next. A flight of its own, not the sheets' (get): what each of them is waiting
            # for is another thing, and one may find its own made already (the sizes had, as the unit of another
            # page was laid out) while the other has none of its pictures)
            key = (sig, book, page, mtime, None)

            def have():
                with self.mem:
                    return {} if fkey in self.fits else None

            for _ in range(3):
                _, made = self.flights.run(("fit", fkey), lambda: self.rendered_by(have, lambda: self.render(port, cfg, sig, key, book, page)))
                with self.mem:
                    sizes = self.fits.get(fkey)
                if sizes is not None or made:           # (had, or the page was laid out and has none: not again)
                    break
        return sizes

    @staticmethod
    def mtime(book, page):
        try:
            return os.path.getmtime(os.path.join(os.path.dirname(os.path.abspath(__file__)), "web", "data",
                                                 book, "p%03d.json" % page))
        except OSError:
            return None

    def lay(self, port, cfg, sig, book, page, fit=None):
        """The unit of `page` laid out in the tab; where its two sheets are."""
        # (the pages' times are had before they are read: sizes laid out from a page as it was are kept under its
        # time then; had afterwards, a page rebuilt meanwhile would give them its new time)
        near = {q: self.mtime(book, q) for q in range(page - 2, page + 3)}
        dpr = float(cfg.get("dpr", 2))
        if self.pipe and self.dpr != dpr:
            self.stop()                     # another screen (or zoom): Chrome again at its ratio
        if not (self.pipe and self.pipe.alive()):
            self.start(dpr)
        if self.loaded != sig:
            self.open(port, cfg, book, page)
            self.loaded = sig
        rects = self.js("faceRender(%s, %d, %s)" % (json.dumps(book), page, json.dumps(fit)), 60) or {}
        sizes = self.js("faceFits()") or {}
        with self.mem:
            for q in sizes.get("pages") or []:
                m = near.get(q)
                if m is not None:
                    self.fits[(sig, book, q, m)] = sizes
            while len(self.fits) > KEEP:
                self.fits.popitem(last=False)
        return rects

    def shoot(self, r, scale=1):
        png = self.call("Page.captureScreenshot", {
            "format": "png", "fromSurface": True, "captureBeyondViewport": False, "optimizeForSpeed": True,
            "clip": {"x": r["x"], "y": r["y"], "width": r["w"], "height": r["h"], "scale": scale}}, 60)["data"]
        return base64.b64decode(png)

    def render(self, port, cfg, sig, key, book, page, fit=None):
        """Every sheet of the page's unit, photographed and kept: {side: PNG}."""
        rects = self.lay(port, cfg, sig, book, page, fit)
        got = {}

        def keep(rects):
            # (one after another, each had before the next is asked for: two captures of one tab in hand together are both
            # taken of the later one's clip, and the left page came out as the right one's picture)
            for s, r in rects.items():
                if r:
                    data = self.shoot(r)
                    with self.mem:
                        self.cache[(key, s)] = got[s] = data

        keep(rects)
        # what lies under the two pages (their stacks, the pages beneath), for the book as a thing
        # (web/book.js): taken in the same pass, the page laid out once
        try:
            keep(self.js("faceBases()") or {})
        finally:
            try:
                self.js("faceBasesDone()", 5)
            except Exception:                # (not to be told in place of the error that led here: the page is then set afresh)
                self.loaded = None
        with self.mem:
            while len(self.cache) > KEEP:
                self.cache.popitem(last=False)
        self.last = time.time()
        return got

    def sharpen(self, port, cfg, sig, key, book, page, side, fit, hr):
        """One sheet at hr times the screen's pixels: its type drawn afresh at that size, a PDF's
        page picture asked for that much wider (faceSharpen). {side: PNG}, {} if the page has no such sheet."""
        r = self.lay(port, cfg, sig, book, page, fit).get(side)
        if not r:
            return {}
        self.js("faceSharpen(%g)" % hr, 60)
        data = self.shoot(r, hr)
        with self.mem:
            self.sharp[(key, side, hr)] = data
            while len(self.sharp) > KEEP_SHARP:
                self.sharp.popitem(last=False)
        self.last = time.time()
        return {side: data}


FACES = Faces()
