"""The books read to their end (读毕): when, and where on which page the wax seal was pressed.

notes/finished.json: {"books": {book id: {"at": "YYYY-MM-DDTHH:MM", "page": the page's number, "side": 0 the page itself | 1 its translation,
"x", "y": the middle of the seal on it, of its width and height}}}
"""
import datetime
import threading


def clean(d):
    """The books of a file that may have been written by hand: those with a time that is one."""
    out = {}
    for book, e in ((d.get("books") if isinstance(d, dict) else None) or {}).items():
        try:
            at = datetime.datetime.fromisoformat(e["at"]).isoformat(timespec="minutes")
        except (TypeError, KeyError, ValueError):
            continue
        out[str(book)] = dict(place(e), at=at)
    return {"books": out}


def place(e):
    """Where a seal stands: at the foot of the page, when nothing else is said."""
    part = lambda v, other: min(1.0, max(0.0, round(float(v), 4))) if isinstance(v, (int, float)) and not isinstance(v, bool) and v == v else other
    page = e.get("page")
    return {"page": page if isinstance(page, int) and not isinstance(page, bool) else None, "side": 1 if e.get("side") == 1 else 0,
            "x": part(e.get("x"), .72), "y": part(e.get("y"), .84)}


class Finished:
    def __init__(self, path, read, write):
        self.path, self.read, self.write = path, read, write     # (serve.py's read_json and write_json)
        self.lock = threading.Lock()

    def all(self):
        with self.lock:
            return clean(self.read(self.path, {}))["books"]

    def seal(self, d, now):
        """The book sealed (now: a datetime), or sealed already: as it stands in the file. None without a book's name."""
        book = str(d.get("book") or "").strip()[:200]
        if not book:
            return None
        with self.lock:
            books = clean(self.read(self.path, {}))["books"]
            if book not in books:
                books[book] = dict(place(d), at=now.isoformat(timespec="minutes"))
                self.write(self.path, {"books": books})
            return books[book]

    def drop(self, book):
        with self.lock:
            books = clean(self.read(self.path, {}))["books"]
            if books.pop(book, None) is None:
                return False
            self.write(self.path, {"books": books})
            return True
