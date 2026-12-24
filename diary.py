"""The reading diary (阅读日记): how long was read each day, in which books, on which pages.

The reader's heartbeat (POST /api/reading, every ten seconds while the window is in front of one and something was touched in the last three
minutes) says which book lies open at which page. Between two beats close together the time that went by belongs to the later one's book.
Two windows beating by turns share one clock, so an hour with two of them open is an hour.

notes/diary.json: {"days": {"2026-12-24": {"<book id>": {"s": seconds, "p": [pages], "from": "08:12", "to": "09:40"}}}}: a day of a book is one
short entry, however long it was read. Kept in memory, written once a minute at most, and when the day or the book changes.
"""
import threading
import time

GAP = 25.0            # seconds between two beats that still are one sitting (they come every ten, or two when something is touched)
LEAST = 60.0          # written at most this often
SHORT = 5.0           # a page seen for less was leafed past, not read


def day_of(t):
    """The day a moment belongs to: a night's reading till four in the morning is still the evening before's."""
    return time.strftime("%Y-%m-%d", time.localtime(t - 4 * 3600))


def clean(d):
    """The diary as it may be trusted: only what has the right shape (the file may be written by hand)."""
    out = {}
    days = d.get("days") if isinstance(d, dict) else None
    for day, books in (days.items() if isinstance(days, dict) else ()):
        if not (isinstance(day, str) and len(day) == 10 and isinstance(books, dict)):
            continue
        good = {}
        for b, e in books.items():
            if isinstance(e, dict) and isinstance(e.get("s"), (int, float)) and e["s"] >= 0:
                good[b] = {"s": e["s"], "p": sorted({p for p in e.get("p") or [] if isinstance(p, int)}),
                           "from": str(e.get("from") or ""), "to": str(e.get("to") or "")}
        if good:
            out[day] = good
    return {"days": out}


class Diary:
    def __init__(self, path, read, write):
        self.path, self.read, self.write = path, read, write     # (read(path, default), write(path, obj): serve.py's, atomic, with a .bak)
        self.lock = threading.Lock()
        self.data = None
        self.last = None              # (time, book) of the beat before
        self.page = None              # [book, page, seconds on it] till it counts as read
        self.dirty, self.saved = False, 0.0

    def _load(self):
        if self.data is None:
            self.data = clean(self.read(self.path, {}))
        return self.data

    def beat(self, book, page, now=None):
        now = time.time() if now is None else now
        with self.lock:
            last, self.last = self.last, ((now, book) if book else None)
            if not book:
                return self._save(now)
            same = last and last[1] == book
            took = now - last[0] if last and 0 <= now - last[0] <= GAP else 0.0
            if not self.page or self.page[:2] != [book, page]:
                self.page = [book, page, 0.0]
            self.page[2] += took
            if took <= 0 and not same:
                return self._save(now, force=bool(last))
            day, at = day_of(now), time.strftime("%H:%M", time.localtime(now))
            e = self._load()["days"].setdefault(day, {}).setdefault(book, {"s": 0, "p": [], "from": at, "to": at})
            e["s"] = round(e["s"] + took, 1)
            e["to"] = at
            if isinstance(page, int) and self.page[2] >= SHORT and page not in e["p"]:
                e["p"] = sorted(e["p"] + [page])
            self.dirty = True
            self._save(now, force=not same)

    def _save(self, now, force=False):
        if self.dirty and (force or now - self.saved >= LEAST):
            self.write(self.path, self.data)
            self.dirty, self.saved = False, now

    def flush(self):
        with self.lock:
            self._save(time.time(), force=True)

    def days(self, first="", last="9999"):
        """The days between two dates, both included."""
        with self.lock:
            return {d: {b: dict(e, p=list(e["p"])) for b, e in v.items()} for d, v in self._load()["days"].items() if first <= d <= last}
