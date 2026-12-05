"""Page faces for the reader's page turn.

The turn is drawn with WebGL (web/pagecurl.js): the leaf is a mesh bent round a cylinder, painted
with pictures of its two faces. A page cannot take a picture of itself (an EPUB page is an iframe,
a PDF page a picture with the translation set over it in HTML), so a headless Chrome in the
background opens the reader in "face" mode (web/app.js, FACE) with the same settings, lays out the
pages at the same size, and photographs each sheet with its worn edge (transparent PNG).

One Chrome, one tab, started at the first request and closed after IDLE s without one. It is
driven over --remote-debugging-pipe (fd 3 in, fd 4 out: JSON messages ending in a NUL byte).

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

CHROMES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
]
IDLE = 240                      # s without a request: Chrome is closed (~250 MB)
KEEP = 32                       # faces kept in memory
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
        threading.Thread(target=self.reader, daemon=True).start()

    def reader(self):
        buf = b""
        while True:
            try:
                chunk = self.inp.read(1 << 16)
            except OSError:
                chunk = b""
            if not chunk:
                for w in list(self.waiting.values()):
                    w[1] = {"error": {"message": "chrome closed"}}
                    w[0].set()
                return
            buf += chunk
            while b"\0" in buf:
                msg, buf = buf.split(b"\0", 1)
                try:
                    m = json.loads(msg)
                except ValueError:
                    continue
                w = self.waiting.get(m.get("id"))
                if w:
                    w[1] = m
                    w[0].set()

    def call(self, method, params=None, session=None, timeout=30):
        with self.lock:
            self.n += 1
            i = self.n
            w = self.waiting[i] = [threading.Event(), None]
            msg = {"id": i, "method": method, "params": params or {}}
            if session:
                msg["sessionId"] = session
            self.out.write(json.dumps(msg).encode() + b"\0")
        try:
            if not w[0].wait(timeout):
                raise RuntimeError("%s: no answer" % method)
        finally:
            self.waiting.pop(i, None)
        if "error" in w[1]:
            raise RuntimeError("%s: %s" % (method, w[1]["error"].get("message")))
        return w[1].get("result", {})

    def alive(self):
        return self.proc.poll() is None

    def close(self):
        try:
            self.call("Browser.close", timeout=3)
        except Exception:
            pass
        try:
            self.proc.wait(5)
        except subprocess.TimeoutExpired:
            self.proc.kill()
        shutil.rmtree(self.profile, ignore_errors=True)


class Faces:
    def __init__(self):
        # profiles left by an earlier server (its Chrome quit with it: the pipe closed)
        for d in glob.glob(os.path.join(tempfile.gettempdir(), "bilingual-reader-faces*")):
            shutil.rmtree(d, ignore_errors=True)
        self.lock = threading.Lock()        # one render at a time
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
            if self.pipe and time.time() - self.last > IDLE and self.lock.acquire(blocking=False):
                try:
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
        while time.time() < end:
            try:
                if self.js("!!(%s)" % cond, 5):
                    return
            except RuntimeError:
                pass
            time.sleep(0.05)
        raise RuntimeError("page not ready: " + cond)

    def get(self, port, cfg, book, page, side, fit=None, hr=1):
        sig = json.dumps(cfg, sort_keys=True)
        mtime = self.mtime(book, page)
        if mtime is None:
            return None
        key = (sig, book, page, mtime, json.dumps(fit) if fit else None)
        cache, ck = (self.sharp, (key, side, hr)) if hr > 1 else (self.cache, (key, side))
        with self.lock:
            self.last = time.time()
            if ck in cache:
                cache.move_to_end(ck)
                return cache[ck]
            for attempt in (1, 2):
                try:
                    if hr > 1:
                        return self.sharpen(port, cfg, sig, key, book, page, side, fit, hr)
                    return self.render(port, cfg, sig, key, book, page, side, fit)
                except Exception:
                    self.stop()              # start afresh once
                    if attempt == 2:
                        raise

    def fit(self, port, cfg, book, page):
        sig = json.dumps(cfg, sort_keys=True)
        mtime = self.mtime(book, page)
        if mtime is None:
            return None
        fkey = (sig, book, page, mtime)
        with self.lock:
            self.last = time.time()
            if fkey not in self.fits:
                for attempt in (1, 2):
                    try:
                        self.render(port, cfg, sig, (sig, book, page, mtime, None), book, page, "verso")
                        break
                    except Exception:
                        self.stop()
                        if attempt == 2:
                            raise
            return self.fits.get(fkey)

    @staticmethod
    def mtime(book, page):
        try:
            return os.path.getmtime(os.path.join(os.path.dirname(os.path.abspath(__file__)), "web", "data",
                                                 book, "p%03d.json" % page))
        except OSError:
            return None

    def lay(self, port, cfg, sig, book, page, fit=None):
        """The unit of `page` laid out in the tab; where its two sheets are."""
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
        for q in sizes.get("pages") or []:
            m = self.mtime(book, q)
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

    def render(self, port, cfg, sig, key, book, page, side, fit=None):
        rects = self.lay(port, cfg, sig, book, page, fit)
        out = None

        def keep(rects):
            nonlocal out
            for s, r in rects.items():
                if not r:
                    continue
                data = self.cache[(key, s)] = self.shoot(r)
                if s == side:
                    out = data

        keep(rects)
        # what lies under the two pages (their stacks, the pages beneath), for the book as a thing
        # (web/book.js): taken in the same pass, the page laid out once
        try:
            keep(self.js("faceBases()") or {})
        finally:
            self.js("faceBasesDone()")
        while len(self.cache) > KEEP:
            self.cache.popitem(last=False)
        self.last = time.time()
        return out

    def sharpen(self, port, cfg, sig, key, book, page, side, fit, hr):
        """One sheet at hr times the screen's pixels: its type drawn afresh at that size, a PDF's
        page picture asked for that much wider (faceSharpen)."""
        r = self.lay(port, cfg, sig, book, page, fit).get(side)
        if not r:
            return None
        self.js("faceSharpen(%g)" % hr, 60)
        data = self.sharp[(key, side, hr)] = self.shoot(r, hr)
        while len(self.sharp) > KEEP_SHARP:
            self.sharp.popitem(last=False)
        self.last = time.time()
        return data


FACES = Faces()
