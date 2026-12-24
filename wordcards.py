"""The words looked up, each on a card (生词卡片匣), and when each is to be asked again.

A box of five compartments, as Sebastian Leitner described it: a card known goes one compartment back and rests longer, one forgotten comes
to the front again. A new card stands in the first and is asked the next day; one known in the fifth is learnt, and only kept.

notes/cards.json: {"cards": [{id, w (as it stands in the sentence), lemma, zh (what it is in this sentence), de, tr (the sentence and its
translation), book, page, sid, note, box 1..5 (6: learnt), due "YYYY-MM-DD", added, asked: [["YYYY-MM-DD", 0|1], ...]}]}
"""
import datetime
import threading
import uuid

REST = (1, 3, 7, 16, 35)      # days a card rests in each compartment
LEARNT = len(REST) + 1
TEXT = {"w": 120, "lemma": 120, "zh": 200, "de": 2000, "tr": 2000, "book": 200, "sid": 60, "note": 2000}      # what a card says, and how long it may be


def plus(day, n):
    return (datetime.date.fromisoformat(day) + datetime.timedelta(days=n)).isoformat()


def _day(v):
    try:
        return datetime.date.fromisoformat(v).isoformat()
    except (TypeError, ValueError):
        return None


def clean(d):
    """The cards of a file that may have been written by hand: those with a word and a place in the box."""
    out, seen = [], set()
    for c in (d.get("cards") if isinstance(d, dict) else None) or []:
        if not isinstance(c, dict) or not str(c.get("w") or "").strip() or not c.get("id") or c["id"] in seen:
            continue
        seen.add(c["id"])
        box = c.get("box") if isinstance(c.get("box"), int) else 1
        asked = [a for a in c.get("asked") or [] if isinstance(a, list) and len(a) == 2 and _day(a[0])]
        out.append(dict({k: str(c.get(k) or "") for k in TEXT}, id=str(c["id"]), page=c.get("page") if isinstance(c.get("page"), int) else None,
                        box=max(1, min(LEARNT, box)), due=_day(c.get("due")) or "1970-01-01", added=_day(c.get("added")) or "1970-01-01", asked=asked))
    return {"cards": out}


def asked(card, ok, day):
    """The card after it was asked: its new compartment, and when it comes again."""
    box = min(LEARNT, card["box"] + 1) if ok else 1
    return dict(card, box=box, due=plus(day, REST[box - 1]) if box < LEARNT else "9999-12-31", asked=card["asked"][-49:] + [[day, 1 if ok else 0]])


class Cards:
    def __init__(self, path, read, write):
        self.path, self.read, self.write = path, read, write     # (serve.py's read_json and write_json)
        self.lock = threading.Lock()

    def _get(self):
        return clean(self.read(self.path, {}))["cards"]

    def _put(self, cards):
        self.write(self.path, {"cards": cards})

    def all(self):
        with self.lock:
            return self._get()

    def add(self, d, day):
        """A card for a word, or the one there is for it already (the same word of the same language, by its lemma): (card, new?)."""
        text = {k: str(d.get(k) or "").strip()[:n] for k, n in TEXT.items()}
        if not text["w"]:
            return None, False
        text["lemma"] = text["lemma"] or text["w"]
        with self.lock:
            cards = self._get()
            for c in cards:
                if c["lemma"].casefold() == text["lemma"].casefold():
                    return c, False
            c = dict(text, id=uuid.uuid4().hex[:12], page=d.get("page") if isinstance(d.get("page"), int) else None, box=1, due=plus(day, 1), added=day, asked=[])
            self._put(cards + [c])
            return c, True

    def change(self, cid, d, day):
        """{ok: bool}: it was asked, and known or not; {note, zh}: written on it. The card, or None if there is none such."""
        with self.lock:
            cards = self._get()
            for i, c in enumerate(cards):
                if c["id"] == cid:
                    if isinstance(d.get("ok"), bool):
                        c = asked(c, d["ok"], day)
                    c = dict(c, **{k: str(d[k])[:TEXT[k]] for k in ("note", "zh") if isinstance(d.get(k), str)})
                    cards[i] = c
                    self._put(cards)
                    return c
        return None

    def drop(self, cid):
        with self.lock:
            cards = self._get()
            left = [c for c in cards if c["id"] != cid]
            if len(left) == len(cards):
                return False
            self._put(left)
            return True
