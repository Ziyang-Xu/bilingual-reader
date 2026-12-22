"""双语阅读器 — menu-bar app (no Dock icon) that keeps the reader running in the background.

* serves the reader (serve.py, http://127.0.0.1:8765) and restarts it if it stops
* hosts the on-demand TranslateGemma service (model_service.py, port 8090)
* runs the background translation of your library (build.py library ...), resumable, while the
  switch "translate" is on (the menu's item, or the reader's library drawer: both keep it in
  config.json); the job translates only the books chosen for it in the reader's library, and
  with none chosen it ends at once without asking for the model; progress shown in the menu
* clicking the app again (Launchpad / Finder) opens the reader

Settings: ~/Library/Application Support/BilingualReader/config.json
  {"library": "~/Books", "translate": false}
Login item: ~/Library/LaunchAgents/io.github.ziyang-xu.bilingual-reader.plist (menu toggle)
"""
import json
import os
import signal
import subprocess
import sys
import threading
import time
import urllib.request

import objc
from AppKit import (
    NSApplication,
    NSApplicationActivationPolicyAccessory,
    NSImage,
    NSMenu,
    NSMenuItem,
    NSOpenPanel,
    NSStatusBar,
    NSVariableStatusItemLength,
    NSWorkspace,
)
from Foundation import NSURL, NSObject, NSTimer, NSUserDefaults

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
path_entries = os.environ.get("PATH", "").split(os.pathsep)
for homebrew_bin in ("/opt/homebrew/bin", "/usr/local/bin"):
    if os.path.isdir(homebrew_bin) and homebrew_bin not in path_entries:
        path_entries.insert(0, homebrew_bin)
os.environ["PATH"] = os.pathsep.join(path_entries)
sys.path.insert(0, HERE)
sys.path.insert(0, ROOT)
import confio  # noqa: E402  (config.json, which serve.py writes too)
import model_service  # noqa: E402

SUPPORT = os.path.expanduser("~/Library/Application Support/BilingualReader")
CONFIG = os.path.join(SUPPORT, "config.json")
LOGDIR = os.path.expanduser("~/Library/Logs")
AGENT_ID = "io.github.ziyang-xu.bilingual-reader"
AGENT = os.path.expanduser("~/Library/LaunchAgents/%s.plist" % AGENT_ID)
URL = "http://127.0.0.1:8765/"
PY = "/usr/bin/python3"           # build.py / serve.py use the system Python (+ Pillow, poppler)
STATUS = os.path.join(ROOT, "cache", "status.json")
LOCK = os.path.join(ROOT, "cache", "run.lock")
BUILD_LOG = os.path.join(ROOT, "cache", "build.log")
NATIVE_SET = os.path.join(ROOT, "notes", "native.json")   # which books the reader chose to translate
RESCAN_MIN = 30                   # look for new / moved books this often when nothing is running


def with_defaults(cfg):
    cfg = dict(cfg)
    cfg.setdefault("library", "")
    cfg.setdefault("translate", False)          # the background translation runs only once you turn it on (menu or the reader's library)
    return cfg


def load_config():
    return with_defaults(confio.read(CONFIG))


def save_config(changes, known=None):
    """The keys given set in config.json, all others as they are on disk now (the server writes it too:
    the reader's library drawer sets "translate"); in one atomic step. Returns the file as it is now.
    `known`: what the app has, put in for a key the file has lost."""
    return with_defaults(confio.update(CONFIG, changes, known))


def chosen_to_translate():
    """Has the reader chosen any book to be translated (notes/native.json: false)? As build.chosen_to_translate."""
    try:
        with open(NATIVE_SET, encoding="utf-8") as f:
            chosen = json.load(f)
    except (OSError, ValueError):
        return False
    return isinstance(chosen, dict) and any(v is False for v in chosen.values())


def toggle_action(paused, running, state):
    """What the menu's switch does when clicked: "resume" (the switch is off), "recheck" (it is on, the job
    is not running, whatever it last said: the library looked through again), else "pause" (on: running, or
    nothing chosen to translate)."""
    if paused:
        return "resume"
    if not running and state != "idle":
        return "recheck"                   # (finished, interrupted, never begun, died: begun again)
    return "pause"


def app_bundle():
    """Path of the .app we run from (the launcher exports it), for the login item."""
    return os.environ.get("BILINGUAL_READER_APP")


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except (OSError, TypeError):
        return False


def lock_pid():
    try:
        with open(LOCK, encoding="utf-8") as f:
            return int(f.read().split()[0])
    except (OSError, ValueError, IndexError):
        return None


def symbol(name, fallback_title):
    img = NSImage.imageWithSystemSymbolName_accessibilityDescription_(name, None)
    if img is not None:
        img.setTemplate_(True)
    return img


class App(NSObject):
    def init(self):
        self = objc.super(App, self).init()
        self.cfg = load_config()
        self.serve = None
        self.job = None
        # (the switch is the reader's to turn on, the menu's or the library drawer's, and is kept; the job
        # asks for the 12B model, ~7 GB, only if some book is chosen to be translated, else it ends at once)
        self.paused = not self.cfg["translate"]
        self.native_seen = self.native_stamp()
        self.last_scan = time.time()
        self.model_status = None                   # filled by the background thread (watch_model)
        self.pending_start = False
        self._status_cache = (None, {})
        return self

    # Everything that can wait on another process (stopping build.py, claiming :8090, asking the
    # model service) runs off the main thread: a menu-bar app whose main thread is busy for even
    # a fraction of a second stops answering Accessibility, and tools that list menu-bar items
    # through it (NotchMenu, Bartender, Ice) drop its icon.
    @objc.python_method
    def watch_model(self):
        while True:
            try:
                model_service.start()              # claim :8090 once it is free (no-op while we hold it)
                with urllib.request.urlopen("http://127.0.0.1:8090/service/status", timeout=2) as r:
                    self.model_status = json.loads(r.read())
            except Exception:
                self.model_status = None
            time.sleep(3)

    @objc.python_method
    def native_stamp(self):
        try:
            return os.stat(NATIVE_SET).st_mtime
        except OSError:
            return None

    @objc.python_method
    def native_changed(self):
        """Did the books chosen to be translated change since the job began, and are some chosen now? (A
        book put back to be read as printed, or nothing chosen at all, is no reason for a run.)"""
        stamp = self.native_stamp()
        if stamp == self.native_seen:
            return False
        self.native_seen = stamp
        return chosen_to_translate()

    @objc.python_method
    def sync_switch(self):
        """The reader's library drawer turns translating on and off in config.json (serve.py): the
        job follows it, as it follows the menu."""
        cfg, ok = confio.load(CONFIG)
        if not ok or not os.path.exists(CONFIG):
            return
        want = bool(cfg.get("translate"))
        if want == (not self.paused):
            return
        self.cfg["translate"] = want
        self.paused = not want
        if want:
            self.start_job()
        else:
            self.stop_job()

    # ------------------------------------------------------------ lifecycle
    def applicationDidFinishLaunching_(self, _):
        os.makedirs(LOGDIR, exist_ok=True)
        threading.Thread(target=self.watch_model, daemon=True).start()
        self.ensure_serve()
        self.build_menu()
        if not self.paused and self.cfg["library"]:
            self.start_job()
        NSTimer.scheduledTimerWithTimeInterval_target_selector_userInfo_repeats_(3.0, self, "tick:", None, True)
        self.tick_(None)

    def applicationShouldHandleReopen_hasVisibleWindows_(self, _app, _flag):
        self.openReader_(None)                     # app opened again from Finder / Launchpad
        return False

    def applicationWillTerminate_(self, _):
        self.stop_job(wait=True)
        if self.serve and self.serve.poll() is None:
            self.serve.terminate()
        model_service.BACKEND.stop()

    # ------------------------------------------------------------ child processes
    @objc.python_method
    def ensure_serve(self):
        if self.serve and self.serve.poll() is None:
            return
        if not model_service.port_free(8765):      # someone (an old serve.py) already serves the reader
            return
        with open(os.path.join(LOGDIR, "BilingualReader-serve.log"), "ab") as log:
            self.serve = subprocess.Popen([PY, "-E", os.path.join(ROOT, "serve.py")], cwd=ROOT,
                                          stdout=log, stderr=log, stdin=subprocess.DEVNULL)

    @objc.python_method
    def job_running(self):
        if self.job and self.job.poll() is None:
            return True
        return alive(lock_pid())                    # started elsewhere (terminal)

    @objc.python_method
    def start_job(self):
        if not self.cfg["library"]:
            return
        if self.job_running():
            # the previous run may still be shutting down (stop_job waits off the main thread):
            # start once it is gone (tick)
            self.pending_start = True
            return
        self.pending_start = False
        self.native_seen = self.native_stamp()
        env = dict(os.environ, BR_MODEL_SERVICE="1")   # build.py waits for our :8090, never starts its own
        cmd = [PY, "-E", os.path.join(ROOT, "build.py"), "library", os.path.expanduser(self.cfg["library"]), "--recursive"]
        inbox = os.path.expanduser(self.cfg.get("inbox") or "")      # (the folder of new books on this machine, if there is one: looked through too)
        if inbox and os.path.isdir(inbox):
            cmd += ["--also", inbox]
        with open(os.path.join(LOGDIR, "BilingualReader-translate.log"), "ab") as log:
            self.job = subprocess.Popen(cmd, cwd=ROOT, stdout=log, stderr=log, stdin=subprocess.DEVNULL, env=env)

    @objc.python_method
    def stop_job(self, wait=False):
        self.pending_start = False
        """SIGINT build.py (it saves and releases its lock on Ctrl-C), SIGTERM if it is still there
        after 10 s. The waiting happens in a thread unless wait=True (quitting the app)."""
        job = self.job
        pid = job.pid if job and job.poll() is None else lock_pid()
        if not alive(pid):
            return
        os.kill(pid, signal.SIGINT)
        def reap():
            for _ in range(50):
                if (job.poll() is not None) if job and job.pid == pid else not alive(pid):
                    return
                time.sleep(0.2)
            try:
                os.kill(pid, signal.SIGTERM)
            except OSError:
                pass
        if wait:
            reap()
        else:
            threading.Thread(target=reap, daemon=True).start()

    # ------------------------------------------------------------ menu
    @objc.python_method
    def item(self, title, action=None, key=""):
        it = NSMenuItem.alloc().initWithTitle_action_keyEquivalent_(title, action, key)
        if action:
            it.setTarget_(self)
        else:
            it.setEnabled_(False)
        self.menu.addItem_(it)
        return it

    @objc.python_method
    def build_menu(self):
        # MacBook menu bars are short (the notch): new icons go to the far left and are the first
        # to be hidden. Start next to the system icons unless the user has ⌘-dragged it already.
        defaults = NSUserDefaults.standardUserDefaults()
        key = "NSStatusItem Preferred Position BilingualReader"
        if defaults.objectForKey_(key) is None:
            defaults.setDouble_forKey_(390.0, key)
        self.status = NSStatusBar.systemStatusBar().statusItemWithLength_(NSVariableStatusItemLength)
        self.status.setAutosaveName_("BilingualReader")
        self.status.button().setAccessibilityLabel_("双语阅读器")      # name for VoiceOver / menu-bar managers
        btn = self.status.button()
        img = symbol("book.pages", "译")
        if img is not None:
            btn.setImage_(img)
        else:
            btn.setTitle_("译")
        self.menu = NSMenu.alloc().init()
        self.menu.setAutoenablesItems_(False)
        self.item("打开阅读器", "openReader:", "o")
        self.menu.addItem_(NSMenuItem.separatorItem())
        self.i_state = self.item("…")
        self.i_book = self.item("")
        self.i_toggle = self.item("暂停翻译", "toggleJob:", "")
        self.i_lib = self.item("书库：未选择", "chooseLibrary:", "")
        self.item("打开翻译日志", "openLog:", "")
        self.menu.addItem_(NSMenuItem.separatorItem())
        self.i_model = self.item("本机模型：未加载")
        self.i_unload = self.item("释放模型内存", "unloadModel:", "")
        self.menu.addItem_(NSMenuItem.separatorItem())
        self.i_login = self.item("开机启动", "toggleLogin:", "")
        self.item("退出双语阅读器", "quit:", "q")
        self.status.setMenu_(self.menu)

    def tick_(self, _):
        self.ensure_serve()
        self.sync_switch()
        running = self.job_running()
        if self.pending_start and not running and not self.paused:
            self.start_job()
            running = self.job_running()
        elif not running and not self.paused and self.native_changed():
            self.start_job()                       # a book was chosen for translation since the job began
            running = self.job_running()
        if running:
            self.last_scan = time.time()
        elif (not self.paused and self.cfg["library"] and os.path.isdir(os.path.expanduser(self.cfg["library"]))
              and time.time() - self.last_scan > RESCAN_MIN * 60):
            self.start_job()                       # new / moved books: pick them up (finished pages are skipped)
            self.last_scan = time.time()
        st = {}
        try:
            stat = os.stat(STATUS)
            sig = (stat.st_mtime_ns, stat.st_size)
            cached = getattr(self, "_status_cache", (None, {}))
            if sig == cached[0]:
                st = cached[1]
            else:
                with open(STATUS, encoding="utf-8") as f:
                    st = json.load(f)
                self._status_cache = (sig, st)
        except (OSError, ValueError):
            self._status_cache = (None, {})
        if running:
            state = {"blocked": "等待翻译服务…", "waiting": "等待重试…"}.get(st.get("state"), "翻译中")
            pages = "第 %s/%s 页" % (st.get("page", "?"), st.get("pages", "?")) if st.get("page") else ""
            pct = 100 * (st.get("page") or 0) / max(1, st.get("pages") or 1)
            self.i_state.setTitle_("%s %s（%d%%）" % (state, pages, pct))   # no text on the icon: menu bars are short
            self.i_book.setTitle_("  " + (st.get("book") or "")[:46])
            # (the same rule as the click: paused while the job is still on its way out says "continue")
            self.i_toggle.setTitle_({"resume": "继续翻译", "recheck": "重新检查书库", "pause": "暂停翻译"}[
                toggle_action(self.paused, True, st.get("state"))])
        else:
            done = st.get("state") == "finished"
            idle = st.get("state") == "idle" and not self.paused
            self.i_state.setTitle_("书库已全部翻译完" if done else ("没有选定要翻译的书" if idle else ("翻译已暂停" if self.paused else "翻译未运行")))
            self.i_book.setTitle_("")
            self.i_toggle.setTitle_({"resume": "继续翻译", "recheck": "重新检查书库", "pause": "暂停翻译"}[
                toggle_action(self.paused, False, st.get("state"))])
        self.i_book.setHidden_(not running)
        lib = self.cfg["library"]
        if not lib:
            self.i_lib.setTitle_("书库：未选择（点这里选择）")
        elif not os.path.isdir(os.path.expanduser(lib)):
            self.i_lib.setTitle_("书库文件夹不见了（点这里重新选择）")
        else:
            self.i_lib.setTitle_("书库：" + lib)
        try:
            ms = self.model_status
            m = "加载中…" if ms["loading"] else ("已加载，%d 分钟后空闲释放" % max(0, ms["idle_unload_min"] - ms["idle_s"] // 60)
                                                 if ms["loaded"] and not ms["active"] else ("工作中" if ms["loaded"] else "未加载（需要时自动加载）"))
        except Exception:
            m = "由其他程序提供"
        self.i_model.setTitle_("本机模型：" + m)
        self.i_login.setState_(1 if os.path.exists(AGENT) else 0)

    # ------------------------------------------------------------ actions
    def openReader_(self, _):
        NSWorkspace.sharedWorkspace().openURL_(NSURL.URLWithString_(URL))

    def toggleJob_(self, _):
        # (by the switch, not by whether the job is running: with nothing chosen to translate it ends at
        # once, and the switch is on all the same, to be turned off)
        try:
            with open(STATUS) as f:
                state = json.load(f).get("state")
        except (OSError, ValueError):
            state = None
        action = toggle_action(self.paused, self.job_running(), state)
        if action == "pause":
            self.paused = True
            self.stop_job()
        else:
            if not self.cfg["library"]:
                self.chooseLibrary_(None)
            if not self.cfg["library"]:
                return                             # (none chosen: nothing to run)
            self.paused = False
            self.start_job()
        self.cfg = save_config({"translate": not self.paused}, self.cfg)
        self.tick_(None)

    def chooseLibrary_(self, _):
        NSApplication.sharedApplication().activateIgnoringOtherApps_(True)
        panel = NSOpenPanel.openPanel()
        panel.setCanChooseDirectories_(True)
        panel.setCanChooseFiles_(False)
        panel.setMessage_("选择放 PDF / EPUB 的文件夹（包括子文件夹）")
        if panel.runModal() == 1:
            self.cfg = save_config({"library": panel.URL().path()}, self.cfg)
            if not self.paused:
                self.stop_job()
                self.start_job()
        self.tick_(None)

    def openLog_(self, _):
        subprocess.Popen(["open", "-a", "Console", BUILD_LOG])

    def unloadModel_(self, _):
        model_service.BACKEND.stop()
        self.tick_(None)

    def toggleLogin_(self, _):
        if os.path.exists(AGENT):
            subprocess.run(["launchctl", "bootout", "gui/%d" % os.getuid(), AGENT], capture_output=True)
            os.remove(AGENT)
        else:
            set_login_item(app_bundle())
        self.tick_(None)

    def quit_(self, _):
        NSApplication.sharedApplication().terminate_(None)


def set_login_item(bundle):
    """LaunchAgent that opens the app at login (through LaunchServices, so macOS treats it as the app)."""
    if not bundle:
        return
    os.makedirs(os.path.dirname(AGENT), exist_ok=True)
    plist = """<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>%s</string>
  <key>ProgramArguments</key><array><string>/usr/bin/open</string><string>-g</string><string>%s</string></array>
  <key>RunAtLoad</key><true/>
</dict></plist>
""" % (AGENT_ID, bundle)
    with open(AGENT, "w", encoding="utf-8") as f:
        f.write(plist)


def main():
    app = NSApplication.sharedApplication()
    app.setActivationPolicy_(NSApplicationActivationPolicyAccessory)    # menu bar only, no Dock icon
    delegate = App.alloc().init()
    app.setDelegate_(delegate)
    signal.signal(signal.SIGTERM, lambda *_: app.terminate_(None))
    app.run()


if __name__ == "__main__":
    main()
