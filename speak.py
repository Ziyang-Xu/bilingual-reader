"""Reading aloud (朗读): a sentence spoken by the Mac's own voices, as a sound file.

    Speaker(dir).audio(text, lang, rate) -> bytes of an .m4a, or None when there is no voice for it

Nothing leaves the computer: `say` (macOS) speaks into a file. Of the voices installed for a language the best is taken: those the system
offers for download as (Premium) or (Enhanced) before the plain ones it comes with; the joke voices never. What was spoken is kept in
cache/speech, the longest unused thrown out above a limit, so a page read again starts at once.
"""
import hashlib
import os
import re
import shutil
import subprocess
import tempfile
import time

from flights import Flights

LONGEST = 2400                        # characters of one asking: a sentence, not a chapter
LIMIT = 200 * 1024 * 1024             # bytes kept
WPM = {"de": 158, "fr": 172, "en": 168, "zh": 190, "it": 168, "es": 172, "la": 150}      # an unhurried reader's pace
# the region preferred, and the voices, best first (a name not listed comes after them; those of LAST after all others)
WANT = {
    "de": ("de_DE", ("Anna", "Petra", "Markus", "Viktor", "Yannick")),
    "fr": ("fr_FR", ("Thomas", "Audrey", "Aurélie", "Jacques", "Amélie")),
    "en": ("en_GB", ("Daniel", "Serena", "Kate", "Stephanie", "Jamie", "Oliver", "Samantha", "Alex", "Ava", "Allison", "Tom")),
    "zh": ("zh_CN", ("Tingting", "Ting-Ting", "Lili", "Yue", "Shasha")),
    "it": ("it_IT", ("Alice", "Federica", "Luca")),
    "es": ("es_ES", ("Mónica", "Marisol", "Jorge")),
}
LAST = {"Eddy", "Flo", "Grandma", "Grandpa", "Reed", "Rocko", "Sandy", "Shelley"}
JOKES = {"Albert", "Bad News", "Bahh", "Bells", "Boing", "Bubbles", "Cellos", "Good News", "Jester", "Junior", "Organ", "Superstar", "Ralph",
         "Trinoids", "Whisper", "Wobble", "Zarvox", "Fred", "Kathy", "Deranged", "Hysterical", "Pipe Organ", "Princess", "Bruce", "Agnes"}
_LINE = re.compile(r"^(.+?)\s+([a-z]{2,3}[_-][A-Za-z0-9]+)\s+#")


def voices(listing):
    """What `say -v '?'` prints -> [(name, language and region)], the jokes left out."""
    out = []
    for line in listing.splitlines():
        m = _LINE.match(line)
        if m and m[1] not in JOKES and (m[1], m[2]) not in out:
            out.append((m[1], m[2].replace("-", "_")))
    return out


def best(found, lang):
    """The voice for a language, or None. A better recording counts for more than the region, the region more than the name."""
    region, names = WANT.get(lang, ("", ()))

    def rank(v):
        first = re.split(r"\s*[(（]", v[0])[0]
        low = v[0].lower()
        fine = 2 if re.search(r"premium|高级|高音质", low) else 1 if re.search(r"enhanced|增强|优化", low) else 0
        return (first in LAST, -fine, v[1] != region, names.index(first) if first in names else len(names), v[0])
    mine = [v for v in found if v[1].split("_")[0] == lang]
    return min(mine, key=rank)[0] if mine else None


def spoken(text):
    """The text as it is to be said: what `say` would take for a command, soft hyphens and note marks out of it."""
    t = re.sub(r"\[\[|\]\]", " ", str(text or ""))
    t = re.sub(r"[\u00ad\u200b\u2060\ufeff]", "", t)
    t = re.sub(r"[\u00b9\u00b2\u00b3\u2070-\u2079*†‡]+|\[\d+\]", "", t)
    return re.sub(r"\s+", " ", t).strip()[:LONGEST]


class Speaker:
    def __init__(self, folder, limit=LIMIT, run=subprocess.run):
        self.folder, self.limit, self.run = folder, limit, run
        self.flights = Flights()
        self.found, self.asked = None, 0

    def voice(self, lang):
        """(Asked of the system again when there is none, and every ten minutes: a better one may have been installed.)"""
        if not self.found or not best(self.found, lang) or time.monotonic() - self.asked > 600:
            if not shutil.which("say"):
                return None
            self.found = voices(self.run(["say", "-v", "?"], capture_output=True, timeout=20).stdout.decode("utf-8", "replace"))
            self.asked = time.monotonic()
        return best(self.found, lang)

    def audio(self, text, lang, rate=1.0):
        text, lang = spoken(text), str(lang or "")[:2].lower()
        if not re.search(r"\w", text):
            return None
        voice = self.voice(lang)
        if not voice:
            return None
        wpm = round(WPM.get(lang, 168) * min(1.8, max(.5, float(rate))))
        key = hashlib.sha1("\0".join((voice, str(wpm), text)).encode("utf-8")).hexdigest()
        return self.flights.run(key, lambda: self._make(os.path.join(self.folder, key + ".m4a"), voice, wpm, text))

    def _make(self, path, voice, wpm, text):
        try:
            os.utime(path)                      # (used just now: the last to be thrown out)
            with open(path, "rb") as f:
                return f.read()
        except OSError:
            pass
        os.makedirs(self.folder, exist_ok=True)
        fd, tmp = tempfile.mkstemp(suffix=".m4a", dir=self.folder)
        os.close(fd)
        try:
            self.run(["say", "-v", voice, "-r", str(wpm), "-o", tmp, "--file-format=m4af", "--data-format=aac", "-f", "-"],
                     input=text.encode("utf-8"), stderr=subprocess.DEVNULL, timeout=90, check=True)
            with open(tmp, "rb") as f:
                data = f.read()
            if not data:
                return None
            os.replace(tmp, path)
        except (OSError, subprocess.SubprocessError):
            return None
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)
        self._trim()
        return data

    def _trim(self):
        kept = []
        for e in os.scandir(self.folder):
            if e.name.endswith(".m4a"):
                try:
                    s = e.stat()
                    kept.append((s.st_mtime, s.st_size, e.path))
                except OSError:
                    pass
        total = sum(k[1] for k in kept)
        for _, size, path in sorted(kept):
            if total <= self.limit:
                break
            try:
                os.unlink(path)
                total -= size
            except OSError:
                pass
