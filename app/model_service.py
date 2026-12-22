"""On-demand TranslateGemma service.

Listens on 127.0.0.1:8090 (the address build.py and other local apps use) and forwards to a
real mlx_lm.server on 127.0.0.1:8091 that it starts at the first translation request and stops
after IDLE_MIN minutes without requests, which frees ~7 GB of memory. A backend that dies
(e.g. Metal out of memory) is restarted and the request retried once.

GET /v1/models answers without loading the model (clients use it as a liveness check);
GET /service/status -> {"loaded": bool, "loading": bool, "idle_s": n, "active": n}.

Run standalone:  .venv-mlx/bin/python app/model_service.py      (or embedded: start())
"""
import http.server
import json
import os
import signal
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL = "mlx-community/translategemma-12b-it-4bit"
PORT, BACKEND_PORT = 8090, 8091
IDLE_MIN = float(os.environ.get("TG_IDLE_MIN", "15"))
LOG = os.path.expanduser("~/Library/Logs/BilingualReader-model.log")
BACKEND_PROCS = "mlx_lm.server .*--port %d" % BACKEND_PORT     # pkill -f patterns
BARE_PROCS = "mlx_lm.server .*--port %d" % PORT                  # mlx_server.sh, started by build.py
_HID_IDLE_RE = re.compile(r'"HIDIdleTime" = (\d+)')
_MODELS_BODY = json.dumps({"object": "list", "data": [{"id": MODEL, "object": "model"}]}).encode()
SERVER = None


def kill_matching(pattern, wait=10):
    """SIGTERM the processes whose command line matches, then SIGKILL those still there after
    `wait` s: a server stuck after a Metal out-of-memory error ignores SIGTERM."""
    if subprocess.run(["pkill", "-f", pattern]).returncode:
        return                                                      # none running
    for _ in range(int(wait * 5)):
        if subprocess.run(["pgrep", "-f", pattern], capture_output=True).returncode:
            return
        time.sleep(0.2)
    subprocess.run(["pkill", "-9", "-f", pattern])
    time.sleep(1)


class Backend:
    def __init__(self):
        self.proc = None
        self.lock = threading.Lock()
        self.last = time.time()
        self.active = 0
        self.loading = False
        self.hold_lock = threading.Lock()
        self.held_until = 0
        self.paused = False

    def url(self, path):
        return "http://127.0.0.1:%d%s" % (BACKEND_PORT, path)

    def ready(self):
        try:
            with urllib.request.urlopen(self.url("/v1/models"), timeout=2) as r:
                r.read()
            return True
        except Exception:
            return False

    def ensure(self):
        with self.lock:
            if self.proc and self.proc.poll() is None and self.ready():
                return
            self._stop()
            # a backend left by an app that crashed or was killed still holds :8091 and ~7 GB:
            # ours would fail to bind it, and two models do not fit in 16 GB
            kill_matching(BACKEND_PROCS)
            env = dict(os.environ)
            if os.path.isdir(os.path.expanduser("~/.cache/huggingface/hub/models--" + MODEL.replace("/", "--"))):
                env["HF_HUB_OFFLINE"] = "1"                     # cached: no network check at start
            exe = os.path.join(ROOT, ".venv-mlx", "bin", "mlx_lm.server")
            os.makedirs(os.path.dirname(LOG), exist_ok=True)
            self.loading = True
            try:
                with open(LOG, "ab") as log:
                    self.proc = subprocess.Popen(
                        [exe, "--model", MODEL, "--host", "127.0.0.1", "--port", str(BACKEND_PORT),
                         # short GPU bursts (prefill 256 tokens at a time) and small caches keep the screen
                         # responsive; Gate decides how many of the 4 slots are used (2 while you work)
                         "--decode-concurrency", "4", "--prompt-concurrency", "1", "--prefill-step-size", "256",
                         "--temp", "0", "--max-tokens", "1024", "--prompt-cache-size", "2", "--prompt-cache-bytes", "256M"],
                        stdout=log, stderr=log, stdin=subprocess.DEVNULL, env=env)
                for _ in range(1800):                               # first run downloads the model
                    if self.proc.poll() is not None:
                        raise RuntimeError("mlx_lm.server exited (see %s)" % LOG)
                    if self.ready():
                        return
                    time.sleep(1)
                raise RuntimeError("mlx_lm.server did not start")
            finally:
                self.loading = False

    # The reader turns a page: the model stops for a moment (SIGSTOP, then SIGCONT), so the turn has
    # the GPU to itself: from the click while the new page is laid out, and again from the moment
    # the leaf moves for as long as it moves (a hold of a fixed 1.4 s from the click ran out as
    # the leaf came down, and the model took the GPU back in its last frames). Nothing is lost: a stopped process just waits; a page is turned every few
    # minutes, so the translation hardly slows. Held at most HOLD_MAX s, and released on stop.
    HOLD_MAX = 3.0

    def hold(self, seconds):
        with self.hold_lock:
            if not self.loaded() or self.loading:
                return
            self.held_until = max(self.held_until, time.time() + min(seconds, self.HOLD_MAX))
            if self.paused:
                return
            try:
                os.kill(self.proc.pid, signal.SIGSTOP)
            except OSError:
                return
            self.paused = True
        threading.Thread(target=self._release_later, daemon=True).start()

    def _release_later(self):
        while time.time() < self.held_until:
            time.sleep(max(0.02, self.held_until - time.time()))
        self.release()

    def release(self):
        with self.hold_lock:
            if self.paused and self.proc:
                try:
                    os.kill(self.proc.pid, signal.SIGCONT)
                except OSError:
                    pass
            self.paused = False

    def _stop(self):
        self.release()
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(10)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.proc = None

    def stop(self):
        with self.lock:
            self._stop()

    def loaded(self):
        return bool(self.proc and self.proc.poll() is None)

    def watchdog(self):
        while True:
            time.sleep(30)
            if self.loaded() and not self.active and time.time() - self.last > IDLE_MIN * 60:
                self.stop()


BACKEND = Backend()


class Gate:
    """Admission control that keeps the Mac usable. How many requests may run at once:
      0  while you turn pages or scroll in the reader (input in the last 6 s; at most 30 s on end)
      1  while the reader is open in front of you (its heartbeat, cache/reading.json), 1 s apart
      2  while you use the Mac otherwise (input in the last 2 min), 0.3 s apart
      4  while nobody uses it (the batch build.py sends)."""
    READING = os.path.join(ROOT, "cache", "reading.json")
    def __init__(self):
        self.cv = threading.Condition()
        self.running = 0
        self.user_active = True
        self.limit, self.pause = 2, 0.3
        self.held_since = None
        self._reading_cache = (None, None)
        threading.Thread(target=self.watch_user, daemon=True).start()

    def reading(self):
        """(seconds since the reader's last heartbeat, since its last input)"""
        try:
            st = os.stat(self.READING)
            sig = (st.st_mtime_ns, st.st_size)
            cached = getattr(self, "_reading_cache", (None, None))
            if sig == cached[0]:
                r = cached[1]
            else:
                with open(self.READING, encoding="utf-8") as f:
                    r = json.load(f)
                self._reading_cache = (sig, r)
            now = time.time()
            return now - r.get("seen", 0), now - r.get("input", 0)
        except (OSError, ValueError):
            self._reading_cache = (None, None)
            return 1e9, 1e9

    def watch_user(self):
        n = 0
        while True:
            if n % 5 == 0:                                     # ioreg every 5 s
                try:
                    out = subprocess.run(["ioreg", "-c", "IOHIDSystem", "-d", "4"], capture_output=True, text=True).stdout
                    m = _HID_IDLE_RE.search(out)
                    self.user_active = not m or int(m.group(1)) / 1e9 < 120     # input in the last 2 minutes
                except Exception:
                    self.user_active = True
            n += 1
            seen, inp = self.reading()
            now = time.time()
            if inp < 6 and seen < 25:
                self.held_since = self.held_since or now
                hold = now - self.held_since < 30
            else:
                self.held_since, hold = None, False
            self.limit, self.pause = ((0, 1.0) if hold else (1, 1.0) if seen < 25
                                      else (2, 0.3) if self.user_active else (4, 0))
            with self.cv:
                self.cv.notify_all()
            time.sleep(1)

    def __enter__(self):
        with self.cv:
            self.cv.wait_for(lambda: self.running < self.limit)
            self.running += 1

    def __exit__(self, *exc):
        if self.pause:
            time.sleep(self.pause)
        with self.cv:
            self.running -= 1
            self.cv.notify_all()


GATE = Gate()


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def reply(self, code, body, ctype="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.startswith("/service/status"):
            st = {"loaded": BACKEND.loaded(), "loading": BACKEND.loading, "active": BACKEND.active,
                  "idle_s": int(time.time() - BACKEND.last), "idle_unload_min": IDLE_MIN,
                  "user_active": GATE.user_active, "limit": GATE.limit}
            return self.reply(200, json.dumps(st).encode())
        if self.path.startswith("/v1/models"):
            return self.reply(200, _MODELS_BODY)
        self.forward("GET", None)

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(n)
        if self.path.startswith("/service/hold"):
            try:
                secs = float(json.loads(body or b"{}").get("s", 1.4))
            except (ValueError, AttributeError):
                secs = 1.4
            BACKEND.hold(secs)
            return self.reply(200, b"{}")
        with GATE:
            self.forward("POST", body)

    def forward(self, method, body):
        BACKEND.active += 1
        BACKEND.last = time.time()
        try:
            for attempt in (1, 2):
                try:
                    BACKEND.ensure()
                    req = urllib.request.Request(BACKEND.url(self.path), data=body, method=method,
                                                 headers={"Content-Type": self.headers.get("Content-Type", "application/json")})
                    with urllib.request.urlopen(req, timeout=1800) as r:
                        return self.reply(r.status, r.read(), r.headers.get("Content-Type", "application/json"))
                except urllib.error.HTTPError as e:
                    data = e.read()
                    # 404/5xx from a server whose generation thread died: restart it, retry once
                    if attempt == 1 and e.code in (404, 500, 502, 503):
                        BACKEND.stop()
                        continue
                    return self.reply(e.code, data)
                except Exception as e:
                    if attempt == 1:
                        BACKEND.stop()
                        continue
                    return self.reply(503, json.dumps({"error": str(e)}).encode())
        finally:
            BACKEND.active -= 1
            BACKEND.last = time.time()


def port_free(port):
    import socket
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) != 0


def is_service(port=PORT):
    """True if this service (in another process) already answers on the port."""
    try:
        with urllib.request.urlopen("http://127.0.0.1:%d/service/status" % port, timeout=2) as r:
            r.read()
        return True
    except Exception:
        return False


def start():
    """Start in background threads. Returns the server, or None if another instance of this
    service holds the port. Safe to call again (the app retries until it holds the port)."""
    global SERVER
    if SERVER:
        return SERVER
    if not port_free(PORT):
        if is_service():
            return None
        # a bare mlx_lm.server that build.py started while the app was not serving: it would load a
        # second copy of the model next to ours (out of memory, every request -> 404). Replace it.
        kill_matching(BARE_PROCS)
        if not port_free(PORT):
            return None                                     # something else entirely: leave it
    kill_matching(BACKEND_PROCS)                            # orphans of an earlier run
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    threading.Thread(target=BACKEND.watchdog, daemon=True).start()
    SERVER = srv
    return srv


if __name__ == "__main__":
    if not start():
        sys.exit("port %d is in use" % PORT)
    print("TranslateGemma on demand: http://127.0.0.1:%d (idle unload after %g min)" % (PORT, IDLE_MIN))
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        BACKEND.stop()
