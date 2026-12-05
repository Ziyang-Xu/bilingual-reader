#!/usr/bin/env python3
"""Build sentence-aligned bilingual pages for the local reader (web/).

    # every EPUB, then every PDF in a folder (resumable, safe to interrupt)
    python3 -E build.py library ~/Books [--recursive]
    # one book, some pages
    python3 -E build.py pdf  BOOK.pdf  [--id ID] [--title TITLE] [--pages 18-39]
    python3 -E build.py epub BOOK.epub [--id ID] [--title TITLE] [--pages 18-41]
    (-E, not -I: Pillow lives in the user site-packages, which -I hides)

    python3 serve.py                       ->  http://127.0.0.1:8765/

Per page: text + geometry -> paragraphs (indents, run-in headings, titles broken
over lines, lists) -> sentences -> translation -> web/data/<id>/pNNN.json.

Translation engines (--engine):
  mlx (default)  TranslateGemma 12B on mlx_lm.server (mlx_server.sh, started
                 automatically). A whole paragraph per request, one sentence per
                 line, preceded by the section heading and the previous sentence
                 as context; terms from glossary.tsv are added to the prompt.
  <ollama model> the same through Ollama, e.g. translategemma:12b
  google         unofficial free endpoint (rate limited; backs off and retries)

Persistence: translations are appended to cache/translations.jsonl (fsync'd),
pages and books.json are replaced atomically, finished pages are skipped on the
next run (and rebuilt when their translations are missing, e.g. after a glossary
edit). Progress: cache/status.json and cache/build.log.

PDF:  needs a text layer (pdftotext -bbox-layout gives word boxes); the page
      is shown as an image (pdftoppm) with sentence rectangles on top.
EPUB: fixed-layout pages (one absolutely positioned element per line) are
      shown as-is in an iframe; sentences are stored as (line, start, end)
      character ranges and the browser computes their rectangles.
"""
import argparse
import datetime
import math
import glob
import hashlib
import html
import json
import os
import posixpath
import re
import shutil
import subprocess
import sys
import time
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(ROOT, "web")
CACHE_DIR = os.path.join(ROOT, "cache")
LEGACY_CACHE = os.path.join(CACHE_DIR, "translations.json")
CACHE = os.path.join(CACHE_DIR, "translations.jsonl")
STATUS = os.path.join(CACHE_DIR, "status.json")
LOG = os.path.join(CACHE_DIR, "build.log")
LOCK = os.path.join(CACHE_DIR, "run.lock")
BOOKS = os.path.join(WEB, "data", "books.json")
SCHEMA = 14         # bump when page JSON changes; older pages are rebuilt
OLLAMA = os.environ.get("OLLAMA_HOST_URL", "http://127.0.0.1:11434")   # local model server (Ollama)
MLX = os.environ.get("MLX_URL", "http://127.0.0.1:8090")                # mlx_lm.server (see mlx_server.sh)
# poppler (pdfinfo, pdftotext, pdftohtml, pdftoppm) is in Homebrew's bin, which is not on the PATH
# an app opened from Finder, the Dock or at login is given (/usr/bin:/bin:/usr/sbin:/sbin)
for _bin in ("/usr/local/bin", "/opt/homebrew/bin"):
    if os.path.isdir(_bin) and _bin not in os.environ.get("PATH", "").split(os.pathsep):
        os.environ["PATH"] = _bin + os.pathsep + os.environ.get("PATH", "")


# ---------------------------------------------------------------- small helpers
def log(msg):
    line = "%s %s" % (datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"), msg)
    print(line, flush=True)
    os.makedirs(CACHE_DIR, exist_ok=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(line + "\n")


def write_json_atomic(path, obj, indent=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = "%s.%d.tmp" % (path, os.getpid())         # (the server writes some of these too)
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=indent)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def read_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


STATUS_NOW = {}


def status(**kw):
    STATUS_NOW.update(kw, updated=datetime.datetime.now().isoformat(timespec="seconds"))
    write_json_atomic(STATUS, STATUS_NOW, indent=1)


# ---------------------------------------------------------------- sentences
ABBR = {
    "e.g", "i.e", "etc", "p", "pp", "dr", "mr", "mrs", "ms", "st", "fig", "figs",
    "cf", "vs", "approx", "ca", "jr", "sr", "prof", "mt", "vol", "ed", "eds", "al",
    "inc", "ltd", "oz", "lb", "lbs", "ft", "yd", "yds", "cm", "mm", "km", "sq",
    "hr", "hrs", "no", "nos", "var", "spp", "sp",
}
TERM = re.compile(r"[.!?…]+[\"”’»)\]]*")
OPENERS = "“\"‘'([«"


def split_sentences(text):
    """Return (start, end) spans of sentences in text."""
    spans, start = [], 0
    for m in TERM.finditer(text):
        end = m.end()
        nxt = end
        while nxt < len(text) and text[nxt] == " ":
            nxt += 1
        if nxt >= len(text):
            break
        c = text[nxt]
        if nxt == end:              # "e.g.x", "3.5", "p.121": no space -> no break ...
            # ... except "sell.Of": some fixed-layout EPUBs drop the space glyph
            if not (c.isupper() and re.search(r"[a-z]{2}[.!?]+$", text[:end])):
                continue
        if not (c.isupper() or c.isdigit() or c in OPENERS):
            continue
        if text[m.start()] == "." and m.end() - m.start() == 1:
            wm = re.search(r"(\S+)$", text[start:m.start()])
            w = (wm.group(1) if wm else "").lower().lstrip(OPENERS)
            if w in ABBR or re.fullmatch(r"[a-z]", w) or re.fullmatch(r"(?:[a-z]\.)+[a-z]", w):
                continue
        spans.append((start, end))
        start = nxt
    if text[start:].strip():
        spans.append((start, len(text)))
    out = []
    for s, e in spans:
        while s < e and text[s].isspace():
            s += 1
        while e > s and text[e - 1].isspace():
            e -= 1
        if e > s:
            out.append((s, e))
    return out


def ends_sentence(t):
    return bool(re.search(r"[.!?…:][\"”’)\]]*\s*$", t))


GLOSSARY = os.path.join(ROOT, "glossary.tsv")


class Glossary:
    """glossary.tsv: term <TAB> Chinese [<TAB> note]. Reloaded when the file changes."""
    def __init__(self):
        self.mtime, self.entries, self.rx = None, [], None

    def load(self):
        try:
            mt = os.stat(GLOSSARY).st_mtime
        except OSError:
            self.entries, self.rx = [], None
            return
        if mt == self.mtime:
            return
        self.mtime, self.entries = mt, []
        for line in open(GLOSSARY, encoding="utf-8"):
            if line.strip() and not line.startswith("#"):
                f = line.rstrip("\n").split("\t")
                if len(f) >= 2 and f[0].strip() and f[1].strip():
                    self.entries.append((f[0].strip(), f[1].strip()))
        self.entries.sort(key=lambda e: -len(e[0]))              # longest first: "muck-heap" before "muck"
        self.rx = re.compile(r"(?<![\w-])(%s)(?:e?s)?(?![\w-])" % "|".join(re.escape(e) for e, _ in self.entries),
                             re.I) if self.entries else None
        self.by = {e.lower(): (e, z) for e, z in self.entries}

    def matches(self, text):
        self.load()
        if not self.rx:
            return []
        seen = []
        for m in self.rx.finditer(text):
            e = self.by[m.group(1).lower()]
            if e not in seen:
                seen.append(e)
        return seen

    def instruction(self, text):
        es = self.matches(text)
        return ("Use these term translations: %s. " % "; ".join('"%s" = %s' % e for e in es)) if es else ""

    def signature(self, text):
        es = self.matches(text)
        return hashlib.sha1(";".join("%s=%s" % e for e in es).encode()).hexdigest()[:6] if es else ""


GLOSS = Glossary()


DANGLING = re.compile(r"(?:^|\s)(?:of|the|a|an|and|or|nor|but|to|for|in|on|at|by|from|with|into|onto|as|than|that|"
                      r"via|&|de|du|des|la|le|les|et|ou|à|au|aux|en|pour|par|sur|dans|avec|un|une|d'|l')$", re.I)


def dangling(t):
    """Text that cannot end here: 'The Complete Book of', 'THE MEANING OF', 'soil,'."""
    t = t.rstrip()
    return bool(DANGLING.search(t) or re.search(r"[,\-–—(/&]$", t) or re.search(r"\b(?:d|l)['’]$", t, re.I))


def continues(text, nxt):
    """Layout broke a sentence: the previous block stops on a word that needs a
    continuation, or the next one starts in lower case."""
    if not text or ends_sentence(text):
        return False
    return dangling(text) or nxt[:1].islower()


_SHORT_WORDS = None
_WORDS = None


def english_words():
    """Lower-case English words of 4+ letters (macOS /usr/share/dict/words)."""
    global _WORDS
    if _WORDS is None:
        try:
            with open("/usr/share/dict/words", encoding="utf-8", errors="replace") as f:
                _WORDS = {w.strip() for w in f if len(w.strip()) >= 4 and w.strip().islower()}
        except OSError:
            _WORDS = set()
    return _WORDS


def short_words():
    """Three-letter English words (macOS /usr/share/dict/words): tells "Hay" from "Oce"."""
    global _SHORT_WORDS
    if _SHORT_WORDS is None:
        try:
            with open("/usr/share/dict/words", encoding="utf-8", errors="replace") as f:
                _SHORT_WORDS = {w.strip().lower() for w in f if len(w.strip()) == 3}
        except OSError:
            _SHORT_WORDS = set()
    return _SHORT_WORDS


QTY_LINE = re.compile(          # "8 lb (3.5 kg) salt", "1⁄2 cwt ...", "3 or 4 carrots", "2 parts barley"
    r"\s*(\d{1,4}(\.\d+)?|[¼½¾⅓⅔⅛])(\s*\d?\s*⁄\s*\d{1,2})?\s*(or\s+\d+\s*)?"
    r"(lb|lbs|oz|ounces?|pounds?|cwt|g|kg|grams?|pints?|quarts?|gallons?|litres?|liters?|ml|"
    r"teaspoons?|tablespoons?|tsp|tbsp|cups?|parts?|measures?|handfuls?|pinch(es)?|bushels?|tons?|"
    r"dozen|eggs?|cloves?|heads?|large|small|medium|big|sprigs?|slices?)\b", re.I)


REPAIR_VERSION = 2      # bump when _repair learns a new trick: bad entries repaired before are redone

UNITS_ZH = {"lb": "磅", "lbs": "磅", "pound": "磅", "pounds": "磅", "oz": "盎司", "ounce": "盎司", "ounces": "盎司",
            "cwt": "英担", "kg": "公斤", "g": "克", "gram": "克", "grams": "克", "pint": "品脱", "pints": "品脱",
            "quart": "夸脱", "quarts": "夸脱", "gallon": "加仑", "gallons": "加仑", "litre": "升", "litres": "升",
            "liter": "升", "liters": "升", "ml": "毫升", "teaspoon": "茶匙", "teaspoons": "茶匙", "tsp": "茶匙",
            "tablespoon": "汤匙", "tablespoons": "汤匙", "tbsp": "汤匙", "cup": "杯", "cups": "杯",
            "part": "份", "parts": "份", "measure": "量", "measures": "量", "bushel": "蒲式耳", "bushels": "蒲式耳"}
_NUM = r"(?:\d+\s+\d+\s*/\s*\d+|\d+\s*/\s*\d+|\d+(?:\.\d+)?)"
_UNIT = r"(?:%s)" % "|".join(sorted(UNITS_ZH, key=len, reverse=True))
QTY_PREFIX = re.compile(r"(%s)(?:\s+(or|to)\s+(%s))?\s+(%s)\b\.?(?:\s*\((%s)\s+(%s)\))?\s+(?=\S)"
                        % (_NUM, _NUM, _UNIT, _NUM, _UNIT), re.I)


def qty_zh(m):
    """"8 lb (3.5 kg) " -> "8 磅（3.5 公斤）": quantities are written out, never left to the model
    (it turned "3 cwt (150 kg)" into "3000 公斤" and "30 lb (13 kg)" into "净重 13 公斤（约 30 磅）")."""
    n = lambda x: re.sub(r"\s*/\s*", "/", x.strip())
    out = n(m.group(1)) + (" %s %s" % ({"or": "或", "to": "至"}[m.group(2).lower()], n(m.group(3))) if m.group(2) else "")
    out += " " + UNITS_ZH[m.group(4).lower()]
    if m.group(5):
        out += "（%s %s）" % (n(m.group(5)), UNITS_ZH[m.group(6).lower()])
    return out


def is_caps(t):
    letters = re.sub(r"[^A-Za-z]", "", t)
    return len(letters) > 3 and letters.isupper()


def badness(src, out, tl):
    """0 = fine. Counts characters of other scripts (Cyrillic, Greek, Arabic...) in a Chinese
    translation, or flags an untranslated echo of an English sentence."""
    if not tl.startswith("zh"):
        return 0
    foreign = len(re.findall(r"[\u0370-\u03ff\u0400-\u04ff\u0590-\u05ff\u0600-\u06ff\u0e00-\u0e7f]", out))
    untranslated = len(re.findall(r"[A-Za-z]", src)) > 3 and not re.search(r"[\u4e00-\u9fff]", out)
    # English words left in a Chinese sentence ("烤至一面变 brown", "火 blight"); a term given in
    # brackets after its translation ("紫草（comfrey）") is fine
    left = 0
    if not untranslated:
        bare = re.sub(r"[（(][^）)]*[）)]", "", out)
        left = sum(w in english_words() for w in re.findall(r"(?<![A-Za-z])[a-z]{4,}(?![A-Za-z])", bare))
    return foreign + left + (100 if untranslated else 0)


def bad_output(src, out, tl):
    return badness(src, out, tl) > 0


LIST_NUM = re.compile(r"^(\d{1,2})\s+([A-Za-zÀ-ÿ(].*)$")   # "4 roots", "12 Garden line, ..."


def heading_like(t):
    """A short line without final punctuation: section heading, label, run-in title."""
    return len(t.split()) <= 10 and bool(re.search(r"[A-Za-z]", t)) \
        and not re.search(r"[.!?…:;,]['\"”’)\]]*$", t)


def new_para_in_column(text, indent, size, face_changed, prev_len, para_max):
    """Paragraphs without blank lines between them (book typography): after a finished
    sentence, a new paragraph starts with a first-line indent, with a run-in heading in
    another face ("Cows  First, the cow ..."), or after a clearly short last line.
    prev_len / para_max: length of the previous line / longest line so far (chars or width)."""
    if not ends_sentence(text):
        return False
    if 0.5 * size < indent < 4 * size:
        return True
    if face_changed:
        return True
    return para_max > 0 and prev_len < 0.6 * para_max


def clean_heading_zh(z):
    """A heading has no final punctuation in the original: drop the '..', '：' or '。' the
    model sometimes adds ('使用土豆种植机时..', '生长过程中的注意事项：')."""
    return re.sub(r"[.。:：…,，;；]+$", "", z.strip()) or z


def is_heading(t):
    """Short all-caps line without final punctuation: 'THE FOOD CHAIN'."""
    letters = re.sub(r"[^A-Za-z]", "", t)
    return 0 < len(t) <= 60 and len(letters) >= 3 and letters.isupper() and not ends_sentence(t)


def keep_para(pa):
    return bool(re.search(r"[^\W\d_]", pa.text))      # drop bare page numbers


def norm(s):
    s = unicodedata.normalize("NFKC", s).replace("­", "")
    s = re.sub(r"([a-z][,;:])(?=[A-Za-z])", r"\1 ", s)        # "land,you" -> "land, you"
    s = re.sub(r"([a-z]{2}[.!?])(?=[A-Z])", r"\1 ", s)        # "sell.Of"  -> "sell. Of"
    s = re.sub(r"(\d)\s*⁄\s*(\d)", r"\1/\2", s)              # 1⁄4 -> 1/4 (NFKC keeps the fraction slash)
    s = re.sub(r"\s+", " ", s).strip()
    toks = s.split(" ")
    if len(toks) >= 3 and all(len(t) == 1 for t in toks):    # letter-spaced "O c e a n s"
        s = "".join(toks)
    return s


# ---------------------------------------------------------------- translation
class Blocked(Exception):
    """Google answered with its rate-limit / captcha page."""


NOTE = re.compile(r"[（(][^（）()]*(根据|语境|可选|翻译|译为|注[:：]|直译|意译|备选)[^（）()]*[)）]")


def clean_local(src, out):
    """LLM habits on isolated short lines: alternatives + a note in brackets
    ("盛夏时节。晚夏。（根据具体语境…）"). Keep the first rendering only."""
    noted = bool(NOTE.search(out)) or bool(re.search(r"\s/\s|或者", out))
    out = NOTE.sub("", out).strip()
    if not re.search(r"[.!?:;]\W*$", src):          # heading / label: no full stop of its own
        parts = [p for p in re.split(r"[。；;]|\s/\s|或者", out) if p.strip()]
        if noted and len(src.split()) <= 6 and len(parts) > 1:
            out = parts[0].strip()
        out = re.sub(r"[。.]$", "", out)
    return out


class Translator:
    """Google machine translation with an append-only, fsync'd cache and
    unlimited retries with exponential back-off."""

    def __init__(self, tl="zh-CN", pace=1.5, wait0=15, wait_max=3600, engine="google", workers=1):
        self.tl, self.pace, self.wait0, self.wait_max = tl, pace, wait0, wait_max
        self.engine, self.workers = engine, workers      # engine: "google" or an Ollama model name
        self.ctx_head = self.ctx_prev = None             # running context for paragraph translation
        self.label = "translategemma-12b" if engine in ("mlx", "translategemma:12b") else engine
        if engine != "google":
            self.pace = self.pace0 = 0
        self.pace0, self.ok = pace, 0
        self.cache = dict(read_json(LEGACY_CACHE, {}))
        self.origin = {k: "google" for k in self.cache}         # key -> engine that produced it
        if os.path.exists(CACHE):
            with open(CACHE, encoding="utf-8") as f:
                for line in f:
                    try:
                        r = json.loads(line)
                        # a bad translation stored before _repair existed: drop it, it is redone
                        # (entries that went through _repair carry "fixed" and stay as they are)
                        if "#" in r["k"] and r.get("fixed", 0) < REPAIR_VERSION and bad_output(r["k"].split("|", 1)[1], r["v"], tl):
                            self.cache.pop(r["k"], None)
                            continue
                        self.cache[r["k"]] = r["v"]
                        self.origin[r["k"]] = r.get("e", "google")
                    except (ValueError, KeyError):
                        pass                    # half-written last line after a crash
        self.new = 0
        self.repaired = set()                            # texts whose translation went through _repair

    def key(self, t):
        # local model translations are made with paragraph context: own namespace, so the
        # sentence-by-sentence results of earlier runs are not reused
        if self.engine == "google":
            return self.tl + "|" + t
        g = GLOSS.signature(t)                     # glossary edits -> new key -> translated again
        q = "#q" if QTY_PREFIX.match(t) else ""    # quantity written out by qty_zh
        return self.tl + "#ctx" + q + ("~" + g if g else "") + "|" + t

    def get(self, t):
        return self.cache.get(self.key(t))

    @staticmethod
    def wanted(t):
        # fragments of <= 3 letters ("W", "e a", "Oce": letters of curved text) stay as they are,
        # but a real three-letter word is a label to translate ("Hay", "Sow", "nil")
        if len(re.findall(r"[^\W\d_]", t)) > 3:
            return True
        w = re.fullmatch(r"\s*([A-Za-z]{3})\W*", t)
        return bool(w) and w.group(1).lower() in short_words()

    def _store(self, pairs):
        os.makedirs(CACHE_DIR, exist_ok=True)
        with open(CACHE, "a", encoding="utf-8") as f:
            for t, z in pairs:
                self.cache[self.key(t)] = z
                self.origin[self.key(t)] = self.label
                r = {"k": self.key(t), "v": z, "e": self.label}
                if t in self.repaired:
                    r["fixed"] = REPAIR_VERSION
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
            f.flush()
            os.fsync(f.fileno())

    def _request(self, lines):
        # curl, not urllib: Google answers 429 to the system Python's TLS client.
        url = ("https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=%s&dt=t"
               % self.tl)
        cmd = ["curl", "-sS", "-m", "60", "-X", "POST", "--data-urlencode", "q@-",
               "-w", "\n@@HTTP %{http_code}", url]
        r = subprocess.run(cmd, input="\n".join(lines).encode("utf-8"), capture_output=True)
        if r.returncode != 0:
            raise RuntimeError("network: " + (r.stderr.decode("utf-8", "replace").strip() or "curl exit %d" % r.returncode))
        body, _, code = r.stdout.decode("utf-8", "replace").rpartition("\n@@HTTP ")
        if code in ("302", "429") or "google.com/sorry" in body:
            raise Blocked("HTTP %s: Google flagged unusual traffic (rate limit / captcha page)" % code)
        if code != "200":
            raise RuntimeError("HTTP %s" % code)
        data = json.loads(body)
        return "".join(seg[0] for seg in data[0] if seg and seg[0]).split("\n")

    # ------------------------------------------------ local model (Ollama, e.g. TranslateGemma)
    LANGS = {"en": "English", "fr": "French", "zh-CN": "Chinese", "zh-Hans": "Chinese",
             "ru": "Russian", "el": "Greek", "ar": "Arabic", "he": "Hebrew", "th": "Thai"}
    SCRIPTS = [("ru", "\u0400-\u04ff"), ("el", "\u0370-\u03ff"), ("ar", "\u0600-\u06ff"),
               ("he", "\u0590-\u05ff"), ("th", "\u0e00-\u0e7f")]
    FR = set("le la les des du une est et pour dans sur qui que au aux avec sont pas plus ou par ce cette il elle on être".split())
    EN = set("the and of to is in for with that are be on as it this by or from can at an not".split())

    def _src_lang(self, t):
        w = re.findall(r"[a-zàâçéèêëîïôûùüÿœ']+", t.lower())
        fr = sum(x in self.FR for x in w) + 2 * len(re.findall(r"[àâçéèêëîïôûùœ]", t.lower()))
        en = sum(x in self.EN for x in w)
        return "fr" if fr > en else "en"

    def _request_local(self, text, temperature=0):
        out = self._complete(text, temperature=temperature)
        if self.tl.startswith("zh"):                    # one sentence in, one line out
            out = re.sub(r"\s*\n\s*", "", out)
        if not out:
            raise RuntimeError("empty translation")
        return [clean_local(text, out)]

    def _request_para(self, ctx, sents):
        """Translate context lines + the paragraph's sentences in one request, one per line.
        Returns the sentences' translations, or None when the model merged/split lines."""
        lines = ctx + sents
        out = [l.strip() for l in self._complete("\n".join(lines), max_tokens=2048).split("\n") if l.strip()]
        if len(out) != len(lines):
            return None
        return [clean_local(t, z) for t, z in zip(sents, out[len(ctx):])]

    def _complete(self, text, max_tokens=512, temperature=0, sl=None):
        sl = sl or self._src_lang(text)
        src, dst = self.LANGS[sl], self.LANGS.get(self.tl, "Chinese")
        tcode = "zh-Hans" if self.tl.startswith("zh") else self.tl
        # prompt recommended on the TranslateGemma model card
        prompt = ("You are a professional %s (%s) to %s (%s) translator. Your goal is to accurately convey "
                  "the meaning and nuances of the original %s text while adhering to %s grammar, vocabulary, "
                  "and cultural sensitivities.\nProduce only the %s translation, without any additional "
                  "explanations or commentary. %sPlease translate the following %s text into %s:\n\n\n%s"
                  % (src, sl, dst, tcode, src, dst, dst, GLOSS.instruction(text), src, dst, text))
        if self.engine == "mlx":
            # mlx_lm.server batches concurrent requests (--decode-concurrency); raw Gemma turn
            # format = what the model's chat template renders (the tokenizer adds <bos>)
            body = json.dumps({"prompt": "<start_of_turn>user\n" + prompt + "<end_of_turn>\n<start_of_turn>model\n",
                               "max_tokens": max_tokens, "temperature": temperature, "stop": ["<end_of_turn>"]}).encode()
            req = urllib.request.Request(MLX + "/v1/completions", body, {"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=600) as r:
                out = json.loads(r.read())["choices"][0]["text"]
        else:
            body = json.dumps({"model": self.engine, "stream": False, "keep_alive": "30m",
                               "messages": [{"role": "user", "content": prompt}],
                               "options": {"temperature": temperature, "num_predict": max_tokens, "num_ctx": 4096}}).encode()
            req = urllib.request.Request(OLLAMA + "/api/chat", body, {"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=600) as r:
                out = json.loads(r.read())["message"]["content"]
        return re.sub(r"<[^>\s]*(turn|eos|bos)[^>]*>", "", out).strip()

    def translate_paras(self, paras):
        """Paragraph-aware translation (local models). Each paragraph is translated in one
        request, its sentences one per line, preceded by context lines: the current section
        heading and the sentence before. Context carries over from page to page
        (self.ctx_head / self.ctx_prev, reset per book)."""
        if self.engine == "google":
            return self.translate([t for p in paras for t in p])
        jobs, todo = [], 0
        # a run of short single-line labels (diagram labels such as "Trench One" ... "Trench Six")
        # goes to the model as one list, so the series is translated the same way
        merged, run = [], []
        for para in paras:
            if len(para) == 1 and len(para[0].split()) <= 4 and heading_like(para[0]):
                run.append(para[0])
                continue
            if len(run) >= 3:
                merged.append(run)
            else:
                merged += [[t] for t in run]
            run = []
            merged.append(para)
        merged += [run] if len(run) >= 3 else [[t] for t in run]
        paras = merged
        for para in paras:
            sents = [t for t in para if self.wanted(t)]
            heading = len(para) == 1 and heading_like(para[0])
            # numbered list = the paragraph's items start 1 2 3 / 4 5 6 ... (quantities like
            # "2 oz ... 1 lb" are not consecutive and keep their numbers in the text)
            nums = [LIST_NUM.match(t) for t in sents]
            seq = len(sents) >= 2 and all(nums) and all(int(b.group(1)) == int(a.group(1)) + 1
                                                       for a, b in zip(nums, nums[1:]))
            for i in range(0, len(sents), 12):                     # long paragraphs: chunks
                chunk = sents[i:i + 12]
                prev = sents[i - 1] if i else self.ctx_prev
                ctx = [c for c in ((self.ctx_head if not heading else None), prev) if c]
                if any(self.get(t) is None for t in chunk):
                    jobs.append((ctx, chunk, seq))
                    todo += sum(self.get(t) is None for t in chunk)
            if heading:
                self.ctx_head = para[0]
            if sents:
                self.ctx_prev = sents[-1]
        from concurrent.futures import ThreadPoolExecutor
        def run(job):
            ctx, chunk, seq = job
            # list numbers ("4 roots") are kept out of the model's hands: it reads them as counts
            # ("根类植物（4种）") or drops them. Translate the text, put the number back.
            nums, plain = [], []
            for t in chunk:
                m = LIST_NUM.match(t) if seq else None
                nums.append(m.group(1) if m else None)
                plain.append(m.group(2) if m else t)
            # "8 lb (3.5 kg) salt": the model gets "salt", the quantity is written out (qty_zh)
            qtys = []
            for k, t in enumerate(plain):
                q = QTY_PREFIX.match(t) if not nums[k] else None
                qtys.append(qty_zh(q) if q else None)
                if q:
                    plain[k] = t[q.end():]
            # ALL-CAPS headings come back untranslated ("THE HOME ACRE"): send them in sentence case
            plain = [t[:1] + t[1:].lower() if is_caps(t) else t for t in plain]
            res = self._request_patiently(("para", ctx, plain))
            if res is None:                                        # line count mismatch
                res = [self._request_patiently([t])[0] for t in plain]
            for k, (t, z) in enumerate(zip(plain, res)):          # wrong script / not translated
                if bad_output(t, z, self.tl):
                    res[k] = self._repair(t, z)
                    self.repaired.add(chunk[k])
            res = [("%s. %s" % (n, re.sub(r"^\s*\d{1,2}\s*[.、:：)]?\s*", "", z)) if n else z) for n, z in zip(nums, res)]
            res = [(q + re.sub(r"^[\s*•·]+", "", z)) if q else z for q, z in zip(qtys, res)]
            return chunk, res
        with ThreadPoolExecutor(max(1, self.workers)) as ex:
            for chunk, res in ex.map(run, jobs):
                fresh = [(t, z) for t, z in zip(chunk, res) if self.get(t) is None]
                self._store(fresh)
                self.new += len(fresh)
        return todo

    def _repair(self, t, z):
        """A translation in another script ("ирландец называют свинью ...") or left in English.
        At temperature 0 the model gives the same answer every time, so: once alone, then a few
        samples at a low temperature, then the sentence in clauses (split at : ; —), each
        translated on its own. Stops at the first clean result, else keeps the least bad one."""
        best = z
        def tries():
            yield lambda: self._request_patiently([t])[0]
            for _ in range(3):
                yield lambda: self._request_patiently(("temp", t, 0.4))[0]
            parts = [x for x in re.split(r"(?<=[:;])\s+|\s+[—–]\s+", t) if x.strip()]
            if len(parts) > 1:
                yield lambda: "".join(self._request_patiently([x])[0] for x in parts)
            yield lambda: self._patch_foreign(best)
        for attempt in tries():
            z2 = attempt()
            if badness(t, z2, self.tl) < badness(t, best, self.tl):
                best = z2
            if not bad_output(t, best, self.tl):
                break
        return best

    def _patch_foreign(self, z):
        """The model keeps writing the same Russian word into the Chinese ("它无法 удерживать 发酵
        ..."), whatever the temperature: translate each such word from its own language and put
        the Chinese in its place."""
        for lang, rng in self.SCRIPTS:
            for run in sorted(set(re.findall(r"[%s]+(?:[\s-]+[%s]+)*" % (rng, rng), z)), key=len, reverse=True):
                zh = self._request_patiently(("from", lang, run))[0].strip().rstrip("。.")
                if zh and not re.search("[%s]" % rng, zh):
                    z = re.sub(r"\s*" + re.escape(run) + r"\s*", zh, z)
        return z

    def _translate_local(self, todo):
        from concurrent.futures import ThreadPoolExecutor
        def one(t):
            return t, self._request_patiently([t])[0]
        with ThreadPoolExecutor(max(1, self.workers)) as ex:
            for t, z in ex.map(one, todo):
                self._store([(t, z)])
                self.new += 1
        return len(todo)

    def _request_patiently(self, lines):
        wait = None
        while True:
            try:
                if self.engine == "google":
                    res = self._request(lines)
                elif isinstance(lines, tuple) and lines[0] == "temp":   # ("temp", t, temperature)
                    res = self._request_local(lines[1], lines[2])
                elif isinstance(lines, tuple) and lines[0] == "from":   # ("from", lang, text)
                    res = [re.sub(r"\s*\n\s*", "", self._complete(lines[2], max_tokens=64, sl=lines[1]))]
                elif isinstance(lines, tuple):                 # ("para", ctx, sentences)
                    res = self._request_para(lines[1], lines[2])
                else:
                    res = self._request_local(lines[0])
                self.ok += 1
                if self.ok % 50 == 0 and self.pace > self.pace0:     # recover speed slowly
                    self.pace = max(self.pace0, self.pace * 0.8)
                    log("  pace -> %.1fs between requests" % self.pace)
                time.sleep(self.pace)
                return res
            except Exception as e:
                blocked = isinstance(e, Blocked)
                if self.engine == "mlx":
                    restart_mlx_server_if_dead()
                if wait is None:
                    wait = 120 if blocked else self.wait0
                    if blocked:                                      # slow down for good
                        self.pace = min(self.pace * 2, 20)
                        self.ok = 0
                until = datetime.datetime.now() + datetime.timedelta(seconds=wait)
                log("  %s: %s; waiting %ds until %s (pace now %.1fs)"
                    % ("BLOCKED by Google" if blocked else self.engine + " failed", str(e)[:120], wait,
                       until.strftime("%H:%M:%S"), self.pace))
                status(state="blocked" if blocked else "waiting", error=str(e)[:200],
                       retry_at=until.isoformat(timespec="seconds"), pace=self.pace)
                time.sleep(wait)
                wait = min(wait * 2, self.wait_max)
                status(state="running", error=None, retry_at=None)

    def translate(self, texts):
        todo, seen = [], set()
        for t in texts:
            if t not in seen and self.wanted(t) and self.get(t) is None:
                seen.add(t); todo.append(t)
        if self.engine != "google":
            return self._translate_local(todo)
        batch, size = [], 0
        for t in todo + [None]:
            if batch and (t is None or size + len(t) > 3000 or len(batch) >= 60):
                res = self._request_patiently(batch)
                if len(res) != len(batch):          # Google merged/split lines: go one by one
                    res = [self._request_patiently([x])[0] for x in batch]
                self._store([(a, z.strip()) for a, z in zip(batch, res)])
                self.new += len(batch)
                batch, size = [], 0
            if t is not None:
                batch.append(t); size += len(t) + 1
        return len(todo)


# ---------------------------------------------------------------- paragraphs
class Para:
    """Paragraph text plus a map from text ranges back to source units."""
    def __init__(self):
        self.text = ""
        self.units = []     # (para_start, para_end, unit)  unit = whatever the source needs
        self.breaks = set() # forced sentence boundaries around run-in headings
        self.nwords = 0
        self.cur_style = None
        self.run = None     # word index where a candidate run-in heading started
        self.lines = []     # text offsets where a printed line starts
        self.hard = set()   # offsets of hard line breaks (list items): own sentence + line break
        self.cell_starts = set()   # table cells: offsets where a cell starts (a cell may wrap)
        self.item_starts = set()   # ingredient-style lists: offsets where an item starts

    def style(self, st, line_start):
        """A short differently styled run that starts a paragraph, or starts a line
        after a finished sentence ("... like this: / 1 One-Year Ley A ley was ..."),
        becomes its own sentence. Styled words inside a sentence are left alone."""
        if st == self.cur_style or getattr(self, "table", False):   # a bold "1" in a table is no heading
            self.cur_style = st
            return
        run_words = self.text.split()[self.run:] if self.run is not None else []
        number = bool(run_words) and all(re.fullmatch(r"\d{1,2}\.?", w) for w in run_words)
        if self.run is not None and self.nwords - self.run <= 8 and not ends_sentence(self.text) \
                and not dangling(self.text) and not number:   # a bold "1" of "1 Dutch hoe ..." is no heading
            self.breaks.add(len(self.text))              # end of the run-in heading
        self.run = None
        if self.nwords == 0 or (line_start and ends_sentence(self.text)):
            self.breaks.add(len(self.text))
            self.run = self.nwords
        self.cur_style = st

    def add(self, piece, unit, first_in_line, glue=None):
        if self.text and glue is not None:
            self.text += glue
        elif self.text:
            if first_in_line and re.search(r"[A-Za-z][-­]$", self.text) and piece[:1].islower():
                # soft line-break hyphen: "conser-" + "vation"
                ps, pe, pu = self.units[-1]
                self.text = self.text[:-1]
                self.units[-1] = (ps, pe - 1, pu)
            elif first_in_line and re.search(r"[‐‑]$", self.text):
                pass                         # hard hyphen at line end: keep, no space
            else:
                self.text += " "
        s = len(self.text)
        if first_in_line:
            self.lines.append(s)
        self.text += piece
        self.units.append((s, len(self.text), unit))
        self.nwords += len(piece.split())

    def find_list(self):
        """Lines that are separate items (table of contents, ingredient lists, labels):
        3+ lines, and at every line break the line before ends without punctuation and
        without a dangling word while the next starts with a capital or a digit.
        Wrapped prose always has some break that fails this test."""
        starts = [p for p in self.lines if 0 < p < len(self.text)]
        items = {p for p in self.item_starts if 0 < p < len(self.text)}
        if items:                                          # "8 lb (3.5 kg) salt / 2 lb (1 kg) sugar"
            self.hard = items
            self.breaks |= items
            return
        if getattr(self, "table", False):                 # a table column: one item per cell
            self.hard = {p for p in (self.cell_starts or starts) if 0 < p < len(self.text)}
            self.breaks |= self.hard
            return
        bounds = [0] + starts + [len(self.text)]
        items = [self.text[a:z].strip() for a, z in zip(bounds, bounds[1:])]
        if len(items) >= 2 and all(re.match(r"\d{1,2}\s+\S", it) and len(it) <= 45 and not ends_sentence(it)
                                   for it in items):
            self.hard = set(starts)                       # numbered list: "1 grass (for four years) / 2 potatoes"
            self.breaks |= self.hard
            return
        if len(starts) < 2:
            return
        bounds = [0] + starts + [len(self.text)]
        longest = max(b - a for a, b in zip(bounds, bounds[1:]))
        if longest > (60 if len(bounds) >= 6 else 45):
            return                                       # items are short; prose lines are not
        many = len(starts) >= 4                           # 5+ lines that all start a new item
        for p in starts:
            before, after = self.text[:p].rstrip(), self.text[p:p + 1]
            if (ends_sentence(before) and not many) or dangling(before) or not (after.isupper() or after.isdigit()) \
                    or not re.search(r"[\w)\]]$" if not many else r"[\w)\]!?.]$", before):
                return
        self.hard = set(starts)
        self.breaks |= self.hard


def sentences_of(para):
    para.find_list()
    spans = split_sentences(para.text)
    if para.breaks:
        cut = []
        for s, e in spans:
            pts = [s] + sorted(b for b in para.breaks if s < b < e) + [e]
            for a, b in zip(pts, pts[1:]):
                while a < b and para.text[a].isspace():
                    a += 1
                while b > a and para.text[b - 1].isspace():
                    b -= 1
                if b > a:
                    cut.append((a, b))
        spans = cut
    for s, e in spans:
        yield s, e, [(max(s, us), min(e, ue), u) for us, ue, u in para.units if us < e and ue > s]


def styled_share(parts, key):
    """Fraction of a sentence's characters whose unit has unit[key] set."""
    tot = sum(b - a for a, b, _ in parts) or 1
    return sum(b - a for a, b, u in parts if u.get(key)) / tot


# ---------------------------------------------------------------- PDF
WORD = re.compile(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>')
TEXT_RUN = re.compile(r'<text top="(-?[\d.]+)" left="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)"[^>]*>(.*?)</text>', re.S)


def pdf_lines(bbox):
    """[(flow, block, line_key, height, [(text, x0, y0, x1, y1)])] in reading order."""
    out = []
    for fi, flow in enumerate(re.findall(r"<flow>(.*?)</flow>", bbox, re.S)):
        for bi, block in enumerate(re.findall(r"<block[^>]*>(.*?)</block>", flow, re.S)):
            for li, line in enumerate(re.findall(r"<line[^>]*>(.*?)</line>", block, re.S)):
                words = [(html.unescape(t), float(a), float(b), float(c), float(d))
                         for a, b, c, d, t in WORD.findall(line)]
                if not words:
                    continue
                hs = sorted(w[4] - w[2] for w in words)
                out.append((fi, (fi, bi), (fi, bi, li), hs[len(hs) // 2], words))
    return out


def pdf_runs(pdf, p):
    """Text runs with bold / italic flags (pdftohtml marks them from the font)."""
    xml = subprocess.run(["pdftohtml", "-xml", "-i", "-zoom", "1", "-f", str(p), "-l", str(p), "-stdout", pdf],
                         capture_output=True, text=True, errors="replace").stdout
    return [(float(l), float(t), float(l) + float(w), float(t) + float(h), "<b>" in s, "<i>" in s)
            for t, l, w, h, s in TEXT_RUN.findall(xml)]


def style_at(runs, x, y):
    for x0, y0, x1, y1, b, i in runs:
        if x0 - 0.5 <= x <= x1 + 0.5 and y0 - 0.5 <= y <= y1 + 0.5:
            return b, i
    return False, False


def erase_text(src, dst, boxes, W, H):
    """Copy of the page image with every text line painted over by the paper beside it: row by row,
    a gradient between the paper found left and right of the box. The paper is looked for past any
    other line of text on that row (two sentences share a line: the pixels just outside one box are
    the letters of the next), and only taken if it is near the box's own paper (its commonest
    colour: letters are the lesser part of it) -- else that colour: sampled from ink or a drawing
    beside it, a row came out a dark bar across the whole line. Rules through a box are kept."""
    from PIL import Image, ImageChops, ImageDraw
    orig = Image.open(src).convert("RGB")
    im = orig.copy()
    sx, sy = im.width / W, im.height / H
    rects = []
    for x0, y0, x1, y1 in boxes:
        h = (y1 - y0) * sy
        X0, X1 = int(x0 * sx - 0.12 * h) - 1, int(x1 * sx + 0.12 * h) + 2
        Y0, Y1 = int(y0 * sy - 0.12 * h) - 1, int(y1 * sy + 0.18 * h) + 2
        X0, Y0 = max(X0, 0), max(Y0, 0)
        X1, Y1 = min(X1, im.width), min(Y1, im.height)
        if X1 > X0 and Y1 > Y0:
            rects.append((X0, Y0, X1, Y1))
    mask = Image.new("L", im.size, 0)                  # where there is text (any box)
    draw = ImageDraw.Draw(mask)
    for X0, Y0, X1, Y1 in rects:
        draw.rectangle((X0, Y0, X1 - 1, Y1 - 1), fill=255)
    src_px, text = orig.load(), mask.load()
    for X0, Y0, X1, Y1 in rects:
        paper = dominant(orig.crop((X0, Y0, X1, Y1)))
        def beside(x, step, y):
            """the paper next to the box on this side, looking past other lines of text and marks"""
            got = []
            for _ in range(48):
                if not 0 <= x < im.width:
                    break
                if not text[x, y]:
                    c = src_px[x, y]
                    if sum(abs(c[i] - paper[i]) for i in range(3)) < 48:
                        got.append(c)
                        if len(got) == 4:
                            break
                x += step
            if len(got) < 2:
                return paper
            return tuple(sum(c[i] for c in got) // len(got) for i in range(3))
        for y in range(Y0, Y1):
            row = Image.new("RGB", (2, 1))
            row.putpixel((0, 0), beside(X0 - 1, -1, y)); row.putpixel((1, 0), beside(X1, 1, y))
            im.paste(row.resize((X1 - X0, 1), Image.BILINEAR), (X0, y))
        # rules through the box stay: a table's line right across it and on past it (an underline
        # ends with its words, and goes with them), or one down it going on above and below
        # (letters never fill a whole row or column)
        e = 3
        xa, xb, ya, yb = max(X0 - e, 0), min(X1 + e, im.width), max(Y0 - e, 0), min(Y1 + e, im.height)
        around = orig.crop((xa, ya, xb, yb))
        marked = ImageChops.difference(around, Image.new("RGB", around.size, paper)).convert("L").point(
            lambda v: 255 if v >= 40 else 0)
        across = marked.crop((X0 - xa, Y0 - ya, X1 - xa, Y1 - ya)).resize((1, Y1 - Y0), Image.BOX).getdata()
        sides = [marked.crop((0, Y0 - ya, X0 - xa, Y1 - ya)), marked.crop((X1 - xa, Y0 - ya, xb - xa, Y1 - ya))]
        past = [s.resize((1, Y1 - Y0), Image.BOX).getdata() if s.width else [0] * (Y1 - Y0) for s in sides]
        for k, v in enumerate(across):
            if v >= 247 and max(past[0][k], past[1][k]) >= 247:
                im.paste(orig.crop((X0, Y0 + k, X1, Y0 + k + 1)), (X0, Y0 + k))
        down = marked.crop((X0 - xa, 0, X1 - xa, yb - ya))
        for k, v in enumerate(down.resize((X1 - X0, 1), Image.BOX).getdata()):
            if v >= 247:
                im.paste(orig.crop((X0 + k, Y0, X0 + k + 1, Y1)), (X0 + k, Y0))
    tmp = dst + ".tmp.jpg"
    im.save(tmp, quality=82)
    os.replace(tmp, dst)


def dominant(crop):
    """The commonest colour of a piece of a page (its paper: letters cover the lesser part)."""
    from PIL import Image
    small = crop.resize((max(1, min(160, crop.width // 2)), max(1, min(40, crop.height // 2))), Image.NEAREST)
    q = small.quantize(colors=6)
    n, i = max(q.getcolors())
    return tuple(q.getpalette()[3 * i:3 * i + 3])


# ---------------------------------------------------------------- OCR (scanned PDFs, macOS Vision)
OCR_SRC = os.path.join(ROOT, "app", "vision_ocr.swift")
OCR_BIN = os.path.join(CACHE_DIR, "bin", "vision-ocr")
OCR_CHUNK = 8           # pages per call (Vision loads its model once per call)


def vision_ocr_bin():
    """Path of the Vision OCR tool, compiled from app/vision_ocr.swift when needed; None if unavailable."""
    if sys.platform != "darwin" or not os.path.exists(OCR_SRC):
        return None
    if not os.path.exists(OCR_BIN) or os.path.getmtime(OCR_BIN) < os.path.getmtime(OCR_SRC):
        os.makedirs(os.path.dirname(OCR_BIN), exist_ok=True)
        log("compiling the Vision OCR tool (once)")
        r = subprocess.run(["swiftc", "-O", OCR_SRC, "-o", OCR_BIN + ".tmp"], capture_output=True, text=True)
        if r.returncode:
            log("cannot compile %s: %s" % (OCR_SRC, r.stderr.strip()[-300:]))
            return None
        os.replace(OCR_BIN + ".tmp", OCR_BIN)
    return OCR_BIN


def ocr_blocks(lines):
    """Lines of an OCR'd page -> blocks: lines stacked closely, overlapping, of about the same height."""
    blocks = []
    for ln in sorted(lines, key=lambda l: (l["box"][1], l["box"][0])):
        x0, y0, x1, y1 = ln["box"]
        h = y1 - y0
        best = None
        for b in blocks:
            lx0, ly0, lx1, ly1 = b[-1]["box"]
            lh = ly1 - ly0
            gap = y0 - ly1
            over = min(x1, lx1) - max(x0, lx0)
            if -0.4 * h < gap < 0.9 * max(h, lh) and over > 0.4 * min(x1 - x0, lx1 - lx0) \
                    and max(h, lh) < 1.4 * min(h, lh) and (best is None or gap < best[0]):
                best = (gap, b)
        if best:
            best[1].append(ln)
        else:
            blocks.append([ln])
    return blocks


def ocr_order(blocks):
    """Reading order by recursive XY cuts: columns (a vertical gap no block crosses) left to right,
    else bands (a horizontal gap) top to bottom. Returns groups of blocks; a group is one flow."""
    def bb(b):
        return (min(l["box"][0] for l in b), min(l["box"][1] for l in b),
                max(l["box"][2] for l in b), max(l["box"][3] for l in b))
    def cuts(items, lo, hi, gap):
        """Split items (sorted by lo) wherever the covered interval has a gap of at least `gap`."""
        items = sorted(items, key=lo)
        out, end = [[items[0]]], hi(items[0])
        for it in items[1:]:
            if lo(it) - end >= gap:
                out.append([it])
            else:
                out[-1].append(it)
            end = max(end, hi(it))
        return out
    def rec(bs):
        if len(bs) == 1:
            return [bs]
        boxes = [(b, bb(b)) for b in bs]
        cols = cuts(boxes, lambda t: t[1][0], lambda t: t[1][2], 8)
        if len(cols) > 1:
            return [g for c in cols for g in rec([t[0] for t in c])]
        rows = cuts(boxes, lambda t: t[1][1], lambda t: t[1][3], 2)
        if len(rows) > 1:
            return [g for r in rows for g in rec([t[0] for t in r])]
        return [sorted(bs, key=lambda b: bb(b)[1])]
    if not blocks:
        return []
    # running heads and feet (one line at the very top or bottom of the page) are read apart:
    # heads first, feet last, never inside a column
    ys = [l["box"][1] for b in blocks for l in b] + [l["box"][3] for b in blocks for l in b]
    top, bot = min(ys), max(ys)
    band = 0.06 * (bot - top)
    head = [b for b in blocks if len(b) == 1 and bb(b)[3] < top + band]
    foot = [b for b in blocks if len(b) == 1 and bb(b)[1] > bot - band and b not in head]
    body = [b for b in blocks if b not in head and b not in foot]
    return ([[b] for b in sorted(head, key=lambda b: bb(b)[0])] + (rec(body) if body else [])
            + [[b] for b in sorted(foot, key=lambda b: bb(b)[0])])


def ocr_runs(page):
    """Bold words of an OCR'd page, as pdf_runs gives them: words with clearly more ink than the
    page's text (thicker strokes); a short word goes with the word before it."""
    words = [w for l in page["lines"] for w in l["words"] if len(w) > 5]
    inks = sorted(w[5] for w in words if len(w[0]) >= 3)
    if not inks:
        return []
    med = inks[len(inks) // 2] or 1
    out, prev = [], False
    for l in page["lines"]:
        prev = False
        for w in l["words"]:
            if len(w) <= 5:
                continue
            bold = w[5] > 1.9 * med if len(w[0]) >= 3 else prev
            if bold:
                out.append((w[1], w[2], w[3], w[4], True, False))
            prev = bold
    return out


def ocr_bbox_layout(page):
    """An OCR'd page in the shape `pdftotext -bbox-layout` gives (so extract() reads both alike)."""
    out = ['<page width="%.1f" height="%.1f">' % (page["W"], page["H"])]
    lines = [l for l in page["lines"] if l["words"] and l["conf"] >= 0.3]
    for flow in ocr_order(ocr_blocks(lines)):
        out.append("<flow>")
        for block in flow:
            out.append("<block>")
            for ln in block:
                out.append("<line>" + "".join(
                    '<word xMin="%.1f" yMin="%.1f" xMax="%.1f" yMax="%.1f">%s</word>'
                    % (max(0, x0), max(0, y0), x1, y1, html.escape(t, quote=False)) for t, x0, y0, x1, y1, *_ in ln["words"])
                           + "</line>")
            out.append("</block>")
        out.append("</flow>")
    out.append("</page>")
    return "\n".join(out)


class PdfBook:
    kind = "pdf"

    def __init__(self, path, book_id, dpi=130):
        self.path, self.id, self.dpi = path, book_id, dpi
        self.outdir = os.path.join(WEB, "data", book_id)
        info = subprocess.run(["pdfinfo", path], capture_output=True, text=True, errors="replace").stdout
        m = re.search(r"Pages:\s+(\d+)", info)
        self.npages = int(m.group(1)) if m else 0
        t = re.search(r"^Title:[ \t]*(.*)$", info, re.M)        # may be empty: don't run into "Subject:"
        self.meta_title = t.group(1).strip() if t else ""
        self.ocr = False                                         # scanned: text from Vision (use_ocr)

    def use_ocr(self):
        """Read this book's text with macOS Vision (it has no text layer). False if unavailable."""
        self.ocr = bool(vision_ocr_bin())
        return self.ocr

    def ocr_page(self, p):
        """Vision's lines for page p, cached in cache/ocr/<id>/ (OCR_CHUNK pages per call)."""
        d = os.path.join(CACHE_DIR, "ocr", self.id)
        f = os.path.join(d, "p%03d.json" % p)
        if not os.path.exists(f):
            os.makedirs(d, exist_ok=True)
            last = min(self.npages, p + OCR_CHUNK - 1)
            r = subprocess.run([vision_ocr_bin(), self.path, str(p), str(last)], capture_output=True, text=True, check=True)
            for line in r.stdout.splitlines():
                page = json.loads(line)
                write_json_atomic(os.path.join(d, "p%03d.json" % page["page"]), page)
        return read_json(f, {"W": 0, "H": 0, "lines": []})

    def has_text(self):
        """False for scanned books without a text layer (they need OCR first)."""
        last = min(self.npages, 40)
        txt = subprocess.run(["pdftotext", "-f", "1", "-l", str(last), self.path, "-"],
                             capture_output=True, text=True, errors="replace").stdout
        return len(re.findall(r"[^\W\d_]", txt)) > 50 * last

    def extract(self, p):
        if self.ocr:
            bbox = ocr_bbox_layout(self.ocr_page(p))
        else:
            bbox = subprocess.run(["pdftotext", "-f", str(p), "-l", str(p), "-bbox-layout", self.path, "-"],
                                  capture_output=True, text=True, errors="replace", check=True).stdout
        m = re.search(r'<page width="([\d.]+)" height="([\d.]+)"', bbox)
        W, H = float(m.group(1)), float(m.group(2))
        runs = ocr_runs(self.ocr_page(p)) if self.ocr else pdf_runs(self.path, p)   # (OCR: bold from ink, no italic)
        paras, cur, prev, boxes, cur_w = [], None, None, [], 0
        for flow, block, lkey, h, words in pdf_lines(bbox):
            boxes.append((min(w[1] for w in words), min(w[2] for w in words),
                          max(w[3] for w in words), max(w[4] for w in words)))
            first = words[0][0]
            heading = is_heading(" ".join(w[0] for w in words))
            new = cur is None or heading or prev[3]
            if not new and abs(h - prev[1]) > 0.22 * max(h, prev[1]):
                new = True                      # font size change: heading / caption
            elif not new and flow != prev[0]:
                new = ends_sentence(cur.text) or not first[:1].islower()
            elif not new and block != prev[2] and ends_sentence(cur.text):
                new = True
            elif not new and self.ocr and prev[8] and not style_at(runs, (words[0][1] + words[0][3]) / 2,
                                                                     (words[0][2] + words[0][4]) / 2)[0]:
                new = True                         # OCR: a line all in bold (a heading), then the text
            elif not new:
                bold = style_at(runs, (words[0][1] + words[0][3]) / 2, (words[0][2] + words[0][4]) / 2)[0]
                new = new_para_in_column(cur.text, words[0][1] - prev[4], h, bold != prev[6],
                                         prev[5] - prev[4], cur_w)
            line_text = " ".join(w[0] for w in words)
            if new and cur is not None and continues(cur.text, line_text) \
                    and -0.3 * h < min(w[2] for w in words) - prev[7] < 1.6 * max(h, prev[1]):
                new = False                        # heading / title broken over lines
            if new:
                cur = Para(); paras.append(cur); cur_w = 0
            elif prev is not None:
                cur_w = max(cur_w, prev[5] - prev[4])
            for i, (t, x0, y0, x1, y1) in enumerate(words):
                b, it = style_at(runs, (x0 + x1) / 2, (y0 + y1) / 2)
                cur.style((b, it), i == 0)
                cur.add(t, {"line": lkey, "box": (x0, y0, x1, y1), "b": b, "i": it}, i == 0)
            prev = (flow, h, block, heading, words[0][1], max(w[3] for w in words),
                    style_at(runs, (words[0][1] + words[0][3]) / 2, (words[0][2] + words[0][4]) / 2)[0],
                    max(w[4] for w in words),
                    all(style_at(runs, (w[1] + w[3]) / 2, (w[2] + w[4]) / 2)[0] for w in words))
        return {"W": W, "H": H, "paras": [pa for pa in paras if keep_para(pa)], "boxes": boxes}

    def assets(self, p, ex):
        # nothing: the reader's server renders a page from the PDF when it is shown (serve.py, /api/page)
        os.makedirs(self.outdir, exist_ok=True)

    def page_json(self, p, ex, tr):
        W, H = ex["W"], ex["H"]
        out, n = [], 0
        for pa in ex["paras"]:
            sents = []
            spans = list(sentences_of(pa))
            single = len(spans) == 1
            for s, e, parts in spans:
                lines = {}
                for _, _, u in parts:
                    x0, y0, x1, y1 = u["box"]
                    b = lines.setdefault(u["line"], [x0, y0, x1, y1])
                    b[:] = [min(b[0], x0), min(b[1], y0), max(b[2], x1), max(b[3], y1)]
                rects = [[round(x0 / W, 5), round(y0 / H, 5), round((x1 - x0) / W, 5), round((y1 - y0) / H, 5)]
                         for x0, y0, x1, y1 in lines.values()]
                en = norm(pa.text[s:e])
                st = {"id": "s%d" % n, "en": en, "zh": tr.get(en) or "", "rects": rects}
                if s in pa.hard:
                    st["nl"] = 1                   # list item: starts on a new line
                if single and heading_like(en):
                    st["h"] = 1                    # heading: own box, bold, at least body size
                if styled_share(parts, "b") > 0.5:
                    st["b"] = 1
                if styled_share(parts, "i") > 0.5:
                    st["i"] = 1
                sents.append(st)
                n += 1
            if sents:
                out.append(sents)
        return {"kind": "pdf", "schema": SCHEMA, "width": W, "height": H,
                "image": "api/page?book=%s&p=%d" % (self.id, p),
                "background": "api/page?book=%s&p=%d&bg=1" % (self.id, p),
                # every text line, painted over on the background under the translation
                "boxes": [[round(x0 / W, 5), round(y0 / H, 5), round(x1 / W, 5), round(y1 / H, 5)]
                          for x0, y0, x1, y1 in ex["boxes"]], "paras": out}


# ---------------------------------------------------------------- EPUB (fixed layout)
class LineParser(HTMLParser):
    """Element children of #TextContainer* = lines; text = their textContent."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.depth, self.cur, self.lines = 0, None, []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if self.depth == 0:
            if (a.get("id") or "").startswith("TextContainer"):
                self.depth = 1
            return
        if self.depth == 1:
            self.cur = {"cls": a.get("class") or "", "style": a.get("style") or "", "text": ""}
            self.lines.append(self.cur)
        if self.depth >= 2 and self.cur is not None:
            m = re.search(r"margin-left:\s*(-?[\d.]+)px", a.get("style") or "")
            if m and float(m.group(1)) > 0:
                # justified lines: word spaces are drawn as margins, not space characters
                self.cur.setdefault("gaps", []).append((len(self.cur["text"]), float(m.group(1))))
        if self.depth == 1:
            pass
        elif self.depth == 2 and self.cur is not None and not re.search(r"\bfs\d+\b", self.cur["cls"]):
            # transformed lines (<div class="t2"><span class="f3 fs3">): face/size sit one level down
            self.cur["cls"] += " " + " ".join(c for c in (a.get("class") or "").split()
                                              if re.fullmatch(r"f\d+|fs\d+", c))
        self.depth += 1

    def handle_startendtag(self, tag, attrs):
        if self.depth == 1:
            self.lines.append({"cls": "", "style": "", "text": ""})

    def handle_endtag(self, tag):
        if self.depth > 0:
            self.depth -= 1
            if self.depth == 1:
                self.cur = None

    def handle_data(self, d):
        if self.depth > 1 and self.cur is not None:
            self.cur["text"] += d


def grid_cells(pieces, lines):
    """Cells of tables stored column by column (header, then the column's values, then the next
    column): 3+ rows of short texts that share a baseline across 2+ aligned columns. Rows are
    found over the whole page, not in storage order. Prose never qualifies (its lines are long)."""
    face = lambda pc: (re.search(r"\bf\d+\b", lines[pc[0]]["cls"]) or [None])[0]
    short = [pc for pc in pieces if len(pc[4].strip()) <= 32 and re.search(r"\w", pc[4])]   # no marks like "∆"
    rows = []
    for pc in sorted(short, key=lambda pc: -pc[1]):
        if rows and abs(rows[-1][0][1] - pc[1]) < 0.3 * pc[3]:
            rows[-1].append(pc)
        else:
            rows.append([pc])
    cand = []                                            # rows with 2+ clearly separated short pieces
    for r in rows:
        r.sort(key=lambda pc: pc[2])
        if len(r) >= 2 and all(b[2] - a[2] > 3 * a[3] for a, b in zip(r, r[1:])) \
                and len({face(pc) for pc in r}) <= 2:
            cand.append(r)
    cells, run = set(), []
    def flush():
        if len(run) < 3:
            return
        texts = [pc[4].strip() for r in run for pc in r]
        words = sorted(len(t.split()) for t in texts)
        lower = sum(bool(re.match(r"[a-z]", t)) for t in texts) / len(texts)
        # table cells are short and self-contained; narrow prose columns continue sentences
        # across lines (lowercase starts, more words per line)
        if words[len(words) // 2] <= 4 and lower <= 0.2:
            for r in run:
                cells.update(pc[0] for pc in r)
    for r in cand:
        if run:
            prev = run[-1]
            size = r[0][3]
            xs_prev = [pc[2] for pc in prev]
            shared = sum(any(abs(pc[2] - x) < 0.6 * size for x in xs_prev) for pc in r)
            if shared >= 2 and prev[0][1] - r[0][1] < 3 * size:
                run.append(r)
                continue
            flush()
        run = [r]
    flush()
    return cells


def epub_reading_order(lines, css_sizes):
    """Line indices in reading order. Tables are stored row by row ("1 grass … | 4 roots", then
    "2 potatoes | 5 pea-and-bean family"), which would glue the columns together. A table here =
    2+ consecutive rows that each split at the same x (±0.5 em, more than 4 em right of the row
    start) into cells with words. Its cells are returned column by column, and the set of line
    indices that start a cell (each becomes its own list item)."""
    pieces = []
    for idx, ln in enumerate(lines):
        if not ln["text"].strip():
            continue
        bm, lm = re.search(r"bottom:([-\d.]+)px", ln["style"]), re.search(r"left:([-\d.]+)px", ln["style"])
        size = max([css_sizes.get(c, 0) for c in ln["cls"].split()] + [1])
        pieces.append((idx, float(bm.group(1)) if bm else 0.0, float(lm.group(1)) if lm else 0.0, size, ln["text"]))
    rows = []                                             # consecutive pieces on one baseline
    def frac_part(i):
        """A piece of a fraction set as "1" (raised, smaller) + "⁄" + "4"."""
        t = lambda j: pieces[j][4].strip() if 0 <= j < len(pieces) else ""
        return t(i) == "⁄" or (re.fullmatch(r"\d{1,2}", t(i)) is not None and "⁄" in (t(i - 1), t(i + 1)))
    first_frac = False                                    # the current row starts with a fraction
    for i, pc in enumerate(pieces):
        # (the size of the row's first piece too: a raised numerator "1" of "1⁄4" is set smaller)
        tol = 0.6 if frac_part(i) else 0.3                 # a raised numerator sits higher
        # a row that starts with a raised numerator: its baseline is that of its later pieces
        ref = rows[-1][-1] if rows and first_frac and len(rows[-1]) > 1 else (rows[-1][0] if rows else None)
        if rows and abs(ref[1] - pc[1]) < tol * max(pc[3], rows[-1][0][3]) and pc[2] > rows[-1][-1][2]:
            rows[-1].append(pc)
        else:
            rows.append([pc])
            first_frac = frac_part(i)

    face = lambda pc: (re.search(r"\bf\d+\b", lines[pc[0]]["cls"]) or [None])[0]

    def splits(row):
        """x of pieces that start a new cell: far right of the row start, with words, in the same
        face as the row start (inline italics like 'Fabaceae' are another face), and not right
        after a hyphen piece (a word broken across spans)."""
        start, size = row[0][2], row[0][3]
        num = lambda pc: re.fullmatch(r"\s*\d{1,2}\.?\s*", pc[4]) is not None
        texty = [pc for pc in row if not num(pc) and pc[4].strip() != "⁄"]   # not the pieces of "1⁄2"
        f0 = face(texty[0]) if texty else face(row[0])           # the text face (numbers may be bold)
        out = []
        if len(row[0][4].strip()) > 40:                  # cells are short; this is a prose line
            return []
        first = row[0][4].strip()
        if re.match(r"[a-z]", first) and len(first.split()) >= 3:
            # "iron for winding up line.  12 Garden line ...": the end of a wrapped sentence, then
            # the next numbered item in the same paragraph, not two table cells
            return []
        for k in range(1, len(row)):
            pc, before = row[k], row[k - 1]
            if pc[2] - start <= 4 * size or len(pc[4].strip()) > 60 or re.match(r"\s*[-‐‑–—]", pc[4]):
                continue
            if num(pc) and face(before) == f0:                   # "5" of "5 peas and beans", any face
                out.append(pc[2])
            elif (len(re.findall(r"\w", pc[4])) >= 2 and face(pc) == f0 and not num(before)
                  and face(before) == f0                         # not text resuming after an italic word
                  and not re.fullmatch(r"\s*[-‐‑–—⁄]\s*", before[4])):
                out.append(pc[2])
        return out

    order, cells, i = [], set(grid_cells(pieces, lines)), 0
    while i < len(rows):
        xs = splits(rows[i])
        j = i + 1
        while xs and j < len(rows):                       # extend while rows share a split x
            size = rows[j][0][3]
            near = 0 < rows[j - 1][0][1] - rows[j][0][1] < 3 * size
            common = [x for x in xs if any(abs(x - y) < 0.5 * size for y in splits(rows[j]))]
            if not (near and common):
                break
            xs, j = common, j + 1
        if xs and j - i >= 2:
            # rows right after it that fit its columns (a lone first column "4 potatoes", or a
            # wrapped cell under the second column) belong to the table too
            col0 = rows[i][0][2]
            while j < len(rows):
                row, size = rows[j], rows[j][0][3]
                near = 0 < rows[j - 1][0][1] - row[0][1] < 3 * size
                short = all(len(pc[4].strip()) <= 40 for pc in row)
                starts_in_column = abs(row[0][2] - col0) < size or any(
                    -0.5 * size <= row[0][2] - x < 3 * size for x in xs)
                if not (near and short and starts_in_column):
                    break
                j += 1
        if xs and j - i >= 2:                             # a table: rows i..j-1, columns split at xs
            bounds = [float("-inf")] + sorted(xs) + [float("inf")]
            grid = [[[pc for pc in row if a - 0.5 * pc[3] <= pc[2] < z - 0.5 * pc[3]] for a, z in zip(bounds, bounds[1:])]
                    for row in rows[i:j]]
            for r in grid:
                # "2 1⁄2 pints": the whole number may be set apart, at the end of the cell before
                for c in range(1, len(r)):
                    if r[c] and r[c - 1] and len(r[c]) > 1 and re.fullmatch(r"\s*\d{1,2}\s*", r[c][0][4]) \
                            and r[c][1][4].strip() == "⁄" and re.fullmatch(r"\s*\d{1,2}\s*", r[c - 1][-1][4]):
                        r[c].insert(0, r[c - 1].pop())
            for col in range(len(bounds) - 1):
                for r in grid:
                    cell = r[col]
                    if cell:
                        if not re.match(r"\s*[a-z]", cell[0][4]):  # lowercase = a wrapped cell going on
                            cells.add(cell[0][0])
                        order += [pc[0] for pc in cell]
            i = j
        else:
            order += [pc[0] for pc in rows[i]]
            i += 1
    return order, cells


def with_gap_spaces(raw, lead, t, gaps, size):
    """Insert a space where a margin wider than ~0.18 em separates two words ("intensive"
    + margin + "vegetable"). Small margins are kerning. Returns the text and the offsets
    (in the new text) of the inserted spaces."""
    ins, out, pos = [], [], lead
    for off, px in sorted(gaps):
        if px < 0.18 * size or not (lead < off < lead + len(t)) or raw[off - 1].isspace() or raw[off].isspace():
            continue
        out.append(raw[pos:off])
        ins.append(sum(map(len, out)) + len(ins))
        pos = off
    if not ins:
        return t, []
    out.append(raw[pos:lead + len(t)])
    text = ""
    for i, piece in enumerate(out):
        text += piece + (" " if i < len(ins) else "")
    return text, ins


def dom_offset(u, k):
    """Offset k in the extracted piece -> character offset in the page's DOM text."""
    return u["start"] + k - sum(1 for p in u.get("ins", ()) if p < k)


class EpubBook:
    kind = "epub"

    def __init__(self, path, book_id):
        self.path, self.id = path, book_id
        self.outdir = os.path.join(WEB, "data", book_id)
        self.z = zipfile.ZipFile(path)
        c = ET.fromstring(self.z.read("META-INF/container.xml"))
        opf_path = c.find(".//{*}rootfile").get("full-path")
        opf = ET.fromstring(self.z.read(opf_path))
        man = {i.get("id"): i.get("href") for i in opf.find("{*}manifest")}
        base = posixpath.dirname(opf_path)
        self.spine = [posixpath.normpath(posixpath.join(base, man[r.get("idref")])) for r in opf.find("{*}spine")]
        self.npages = len(self.spine)
        t = opf.find(".//{http://purl.org/dc/elements/1.1/}title")
        self.meta_title = (t.text or "").strip() if t is not None else ""
        t = opf.find(".//{http://purl.org/dc/elements/1.1/}language")
        self.language = (t.text or "").strip() if t is not None else ""
        self.fixed = b"pre-paginated" in self.z.read(opf_path)
        self.css_sizes, self.css_rotated = {}, set()
        for n in self.z.namelist():
            if n.endswith(".css"):
                css = self.z.read(n).decode("utf-8", "replace")
                # classes that draw a line at an angle (diagram labels): never glued to other text
                for cls, a, b in re.findall(r"\.(t\d+)\s*\{[^}]*?[^-]transform:\s*matrix\(\s*([-\d.e]+)\s*,\s*([-\d.e]+)", css):
                    if abs(math.degrees(math.atan2(float(b), float(a)))) > 2:
                        self.css_rotated.add(cls)
                for cls, px in re.findall(r"\.(fs\d+)\s*\{\s*font-size:\s*([\d.]+)px",
                                          self.z.read(n).decode("utf-8", "replace")):
                    self.css_sizes[cls] = float(px)

    def has_text(self):
        return True

    def extract(self, p):
        name = self.spine[p - 1]
        xhtml = self.z.read(name).decode("utf-8", "replace")
        vp = re.search(r'content="width=([\d.]+),\s*height=([\d.]+)"', xhtml)
        W, H = (float(vp.group(1)), float(vp.group(2))) if vp else (1000.0, 1300.0)
        lp = LineParser(); lp.feed(xhtml)
        order, cells = epub_reading_order(lp.lines, self.css_sizes)
        paras, cur, prev, cur_max = [], None, None, 0
        pos = {idx: k for k, idx in enumerate(order)}

        def geo(i):
            ln = lp.lines[i]
            bm = re.search(r"bottom:([-\d.]+)px", ln["style"])
            fm = re.search(r"\bf\d+\b", ln["cls"])
            size = max([self.css_sizes.get(c, 0) for c in ln["cls"].split()] + [1])
            return (float(bm.group(1)) if bm else 0.0), (fm.group(0) if fm else ""), size

        def numerator(k):
            """A raised "1" of "1⁄2" (set smaller): the next piece is the fraction slash."""
            return re.fullmatch(r"\s*\d{1,2}\s*", lp.lines[order[k]]["text"]) is not None and \
                k + 1 < len(order) and lp.lines[order[k + 1]]["text"].strip().startswith("⁄")

        def line_info(k):
            """(face of the first piece with letters, text) of the printed line that starts at
            order[k] (a list line may start with a fraction in another face)."""
            b0, f0, s0 = geo(order[k])
            face, text = None, ""
            for j in range(k, min(k + 8, len(order))):
                b, f, sz = geo(order[j])
                if j > k and abs(b - b0) > 0.8 * max(sz, s0):
                    break
                piece = lp.lines[order[j]]["text"]
                text += piece
                if face is None and re.search(r"[^\W\d_]", piece):
                    face = f
            return face or f0, text

        for idx in order:
            ln = lp.lines[idx]
            raw = ln["text"]
            t = raw.strip()
            if not t:
                continue
            lead = len(raw) - len(raw.lstrip())
            font = " ".join(c for c in ln["cls"].split() if re.fullmatch(r"fs\d+", c))   # size only
            size = max([self.css_sizes.get(c, 0) for c in ln["cls"].split()] + [1])
            t, ins = with_gap_spaces(raw, lead, t, ln.get("gaps", ()), size)
            bm, lm = re.search(r"bottom:([-\d.]+)px", ln["style"]), re.search(r"left:([-\d.]+)px", ln["style"])
            bottom, left = (float(bm.group(1)) if bm else 0), (float(lm.group(1)) if lm else 0)
            fm = re.search(r"\bf\d+\b", ln["cls"])
            fam = fm.group(0) if fm else ""                       # font face class
            rotated = any(c in self.css_rotated for c in ln["cls"].split())
            # fraction pieces ("1" raised, "⁄", "4" small) belong to the line they sit in
            frac = prev is not None and cur is not None and re.fullmatch(r"\s*[\d⁄]{1,3}\s*", raw) \
                and abs(prev["bottom"] - bottom) < 0.8 * prev["size"] and left > prev["left"] and idx not in cells
            if rotated and (prev or {}).get("rotated") and cur is not None and (
                    t[:1].islower() or (len(cur.text.split()) == 1 and len(t.split()) == 1)):
                # a slanted label stored in pieces: "T" + "rench Thr" + "ee", "Trench" + "Four"
                cur.add(t, {"line": idx, "start": lead, "ins": ins}, False, glue="" if t[:1].islower() else " ")
                prev["len"] += len(t)
                continue
            after_num = prev is not None and re.fullmatch(r"\d{1,2}\.?", prev.get("text", ""))
            same_line = not rotated and not (prev or {}).get("rotated") and (
                frac or (prev is not None and abs(prev["bottom"] - bottom) < (0.6 if after_num else 0.3) * size
                         and left > prev["left"] and idx not in cells))
            if same_line and cur is not None:
                # another piece of the same printed line (hyphen, italic word ...)
                hy = re.fullmatch(r"[-‐‑]", t) or re.search(r"[-‐‑]$", cur.text)
                if frac:                           # "1" + "1⁄2" -> "1 1⁄2", "add" + "1⁄4" -> "add 1⁄4"
                    glue = "" if (t.startswith("⁄") or cur.text.endswith("⁄")) else " "
                elif not hy:
                    cur.style(fam, False)
                    glue = " "
                else:
                    glue = ""
                cur.add(t, {"line": idx, "start": lead, "ins": ins}, False, glue=glue)
                prev["len"] += len(t)
                continue
            k = pos[idx]
            if prev is not None and numerator(k):
                font, size = prev["font"], prev["size"]   # "1⁄2 cwt ...": the small numerator is no new block
            lface, ltext = line_info(k)
            # ingredient-style list: lines that start with a quantity ("8 lb (3.5 kg) salt", "1⁄2 cwt
            # ...") set in another face than the text before them; one item per line, and the
            # paragraph after it (back in the text face) is a paragraph of its own
            qty = QTY_LINE.match(ltext) is not None
            item = qty and prev is not None and not rotated and (
                lface != prev.get("lface") or prev.get("item")) and lface == (prev.get("lface") if prev.get("item") else lface)
            heading = is_heading(t)
            new = cur is None or heading or prev["heading"]
            if new and heading and prev is not None and prev["heading"] and font == prev["font"] \
                    and fam == prev["fam"] and abs(left - prev["left"]) < 3 * size \
                    and 0 < prev["bottom"] - bottom < 1.5 * size and not rotated and idx not in cells:
                new = False                        # a heading set on two lines: "COVERING EARLY / POTATOES"
            elif not new and font != prev["font"]:
                new = True
            elif not new:
                gap = prev["bottom"] - bottom      # > 0: this line is below the previous one
                same_col = abs(left - prev["left"]) < 3 * size
                if same_col and 0.4 * size < gap < 2.2 * size:
                    new = new_para_in_column(cur.text, left - prev["left"], size, fam != prev["fam"],
                                             prev["len"], cur_max)
                elif gap < 0 and left > prev["left"] + 8 * size and prev["len"] >= 35 \
                        and not ends_sentence(cur.text):
                    new = False                    # full line -> top of next column
                else:
                    new = True                     # blank line, labels, captions ...
            if new and cur is not None and continues(cur.text, t) \
                    and 0 < prev["bottom"] - bottom < 2.6 * max(size, prev["size"]) \
                    and abs(left - prev["left"]) < 25 * size:
                new = False                        # "The Complete Book of / SELF-SUFFICIENCY"
            if cur is not None and not new and prev.get("item") and not item and not (
                    lface == prev.get("lface") and t[:1].islower()):
                new = True                         # end of the list ("Prepare this mixture ...")
            if item and not prev.get("item"):
                new = True                         # start of the list
            elif item and prev.get("item"):
                new = False                        # next item of the list
            in_table = cur is not None and getattr(cur, "table", False)
            if idx in cells:
                # cells of one column stay together (one item each); anything else starts a new block
                same_column = in_table and abs(left - cur.col_left) < size and 0 < prev["bottom"] - bottom < 3 * size
                new = not same_column
            elif in_table:
                # a wrapped cell ("Average farmyard / manure") continues its cell; prose does not
                new = not (abs(left - cur.col_left) < size and t[:1].islower() and 0 < prev["bottom"] - bottom < 2 * size)
            if rotated or (prev or {}).get("rotated"):
                new = True                         # a slanted label is a paragraph of its own
            if new:
                cur = Para(); paras.append(cur); cur_max = 0
                cur.size = size
                cur.table = idx in cells
                cur.col_left = left
            elif prev is not None:
                cur_max = max(cur_max, prev["len"])
            cur.style(fam, True)
            cur.add(t, {"line": idx, "start": lead, "ins": ins}, True)
            if idx in cells:
                cur.cell_starts.add(cur.units[-1][0])
            if item and idx not in cells:
                cur.item_starts.add(cur.units[-1][0])
            prev = {"font": font, "bottom": bottom, "left": left, "heading": heading, "len": len(t), "fam": fam,
                    "size": size, "lface": lface, "item": item and idx not in cells}
            if prev["size"] <= 1:
                prev["size"] = size
            prev["rotated"] = rotated
            prev["text"] = t
        # a bare number is a page number and dropped, unless it is set much larger than the text:
        # the big step numbers of an instruction sequence ("1 First mark out ...")
        sizes = sorted(getattr(pa, "size", 0) for pa in paras if re.search(r"[^\W\d_]", pa.text))
        body = sizes[len(sizes) // 2] if sizes else 0
        big_num = lambda pa: body and re.fullmatch(r"\d{1,2}", pa.text.strip()) and getattr(pa, "size", 0) >= 1.8 * body
        return {"W": W, "H": H, "name": name, "paras": [pa for pa in paras if keep_para(pa) or big_num(pa)]}

    def assets(self, p, ex):
        pass                                          # pages are read out of the .epub (serve.py)

    def page_json(self, p, ex, tr):
        out, n = [], 0
        for pa in ex["paras"]:
            sents = []
            spans = list(sentences_of(pa))
            single = len(spans) == 1
            # a heading on its own line in another face ("Propagation" / "I know of nobody ..."):
            # its own paragraph, not a run-in title of the paragraph below
            own_line = False
            if len(spans) > 1 and not pa.hard and not getattr(pa, "table", False) \
                    and heading_like(norm(pa.text[spans[0][0]:spans[0][1]])) and spans[0][1] in pa.breaks and spans[1][0] in pa.lines:
                own_line = True
            for k, (s, e, parts) in enumerate(spans):
                if own_line and k == 1:
                    out.append(sents); sents = []; single = len(spans) == 2
                segs = []
                for a, b, u in parts:
                    us = next(us for us, ue, uu in pa.units if uu is u)
                    segs.append([u["line"], dom_offset(u, a - us), dom_offset(u, b - us)])
                en = norm(pa.text[s:e])
                sents.append({"id": "s%d" % n, "en": en, "zh": tr.get(en) or "", "segs": segs})
                if s in pa.hard:
                    sents[-1]["nl"] = 1
                if (single or (own_line and k == 0)) and heading_like(en):
                    sents[-1]["h"] = 1
                    sents[-1]["zh"] = clean_heading_zh(sents[-1]["zh"])
                if getattr(pa, "table", False):
                    sents[-1]["cell"] = 1          # table cell: own box at its own place
                n += 1
            if sents:
                out.append(sents)
        return {"kind": "epub", "schema": SCHEMA, "width": ex["W"], "height": ex["H"],
                "xhtml": "data/%s/book/%s" % (self.id, ex["name"]), "paras": out}


# ---------------------------------------------------------------- books.json
FINGERPRINTS = {}       # absolute path -> content fingerprint (filled by book_id_for)


def fingerprint(path):
    """Identity of a book file independent of its name and folder: size + first and last MiB."""
    size = os.path.getsize(path)
    h = hashlib.sha1(str(size).encode())
    with open(path, "rb") as f:
        h.update(f.read(1 << 20))
        if size > 2 << 20:
            f.seek(-(1 << 20), 2)
            h.update(f.read(1 << 20))
    return h.hexdigest()[:16]


def register(book_id, title, kind, source, pages, total):
    books = read_json(BOOKS, [])
    old = next((b for b in books if b["id"] == book_id), {})
    entry = dict(old, id=book_id, title=title, kind=kind, source=source, total=total,
                 pages=sorted(set(pages) | set(old.get("pages", []))))
    if FINGERPRINTS.get(source):
        entry["fingerprint"] = FINGERPRINTS[source]
    books = [b for b in books if b["id"] != book_id] + [entry]
    write_json_atomic(BOOKS, books, indent=1)


def backfill_fingerprints():
    """Give every registered book whose file is where we last saw it a content fingerprint,
    so it is still recognised after you move or rename it."""
    books, changed = read_json(BOOKS, []), False
    for b in books:
        if not b.get("fingerprint") and b.get("source") and os.path.exists(b["source"]):
            b["fingerprint"] = fingerprint(b["source"])
            changed = True
    if changed:
        write_json_atomic(BOOKS, books, indent=1)


def is_project(d):
    """A code project (git repo / Python environment) inside the library: not books, don't scan it."""
    return any(os.path.exists(os.path.join(d, x)) for x in (".git", ".venv", ".venv-mlx", "pyvenv.cfg", "node_modules"))


def book_id_for(path):
    """A book is recognised by its content, not its path: moving or renaming a file (or
    reorganising the library's folders) keeps its id, and with it the built pages, notes,
    bookmarks and reading progress. The registered source path follows the file."""
    src = os.path.abspath(path)
    fp = FINGERPRINTS.get(src) or fingerprint(src)
    FINGERPRINTS[src] = fp
    books = read_json(BOOKS, [])
    for b in books:                                   # same content (maybe moved / renamed)
        if b.get("fingerprint") == fp:
            if b.get("source") != src and not os.path.exists(b.get("source") or ""):
                b["source"] = src                     # moved: follow it
                write_json_atomic(BOOKS, books, indent=1)
            return b["id"], b.get("title")
    for b in books:                                   # registered before fingerprints existed
        if b.get("source") == src:
            return b["id"], b.get("title")
    stem = os.path.splitext(os.path.basename(path))[0]
    slug = re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFKD", stem).encode("ascii", "ignore").decode().lower())
    slug = slug.strip("-")[:40].strip("-") or "book"
    return "%s-%s" % (slug, fp[:6]), None


def cover_title(path):
    """For PDFs: the largest text on the first two pages (the cover title), e.g. Agrodok PDFs whose
    metadata says "Microsoft Word - 01-e-2004.doc". None if nothing useful."""
    if not path.lower().endswith(".pdf"):
        return None
    try:
        x = subprocess.run(["pdftotext", "-f", "1", "-l", "2", "-bbox-layout", path, "-"],
                           capture_output=True, text=True, errors="replace", timeout=30).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None
    lines = []
    for m in re.finditer(r'<line xMin="[\d.]+" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">(.*?)</line>', x, re.S):
        text = html.unescape(" ".join(re.findall(r">([^<]+)</word>", m.group(3)))).strip()
        if len(re.findall(r"[A-Za-zÀ-ÿ]", text)) >= 4 and not re.match(r"(?i)^(s[ée]rie )?agrodok", text):
            lines.append((float(m.group(2)) - float(m.group(1)), text))
    if not lines:
        return None
    top = max(h for h, _ in lines)
    return " ".join(t for h, t in lines if h >= top * 0.85)[:90] or None


def nice_title(path, meta, kind):
    stem = os.path.splitext(os.path.basename(path))[0]
    stem = re.sub(r"(\s*\([^()]*\.[a-z]{2,}[^()]*\))+\s*$", "", stem)   # "(site.xx, other.yy)" suffixes
    good_meta = meta if meta and len(meta) > 3 and not meta.lower().startswith(("untitled", "microsoft")) else None
    t = (cover_title(path) if not good_meta or re.search(r"(?i)agrodok|\.(docx?|pdf)$", good_meta) else None) \
        or good_meta or stem
    return "%s (%s)" % (t.strip(), kind.upper())


PAGE_BATCH = 4


def missing_translations(path, tr):
    """A finished page whose sentences lack a translation under the current cache keys
    (e.g. a glossary entry changed): build it again."""
    d = read_json(path, {})
    return any(tr.wanted(s["en"]) and tr.get(s["en"]) is None for para in d.get("paras", []) for s in para)


def page_done(path):
    return read_json(path, {}).get("schema") == SCHEMA and read_json(path, {}).get("complete")


# ---------------------------------------------------------------- titles
TITLES = os.path.join(ROOT, "notes", "titles.json")    # 书名的中文：阅读器挑书时的提示，可手改


def title_zh(title, tr):
    """A book's title in the target language too, for the reader's lists, if not there yet."""
    t = re.sub(r"\s*\((PDF|EPUB)\)$", "", title or "").strip()
    if not t or t in read_json(TITLES, {}):
        return
    try:
        tr.translate([t])
        zh = (tr.get(t) or "").strip().strip("《》")
    except Exception as e:
        log("title not translated (%s): %s" % (t, e))
        return
    if zh and zh != t:
        d = read_json(TITLES, {})
        d.setdefault(t, zh)
        os.makedirs(os.path.dirname(TITLES), exist_ok=True)
        write_json_atomic(TITLES, d, indent=1)


# ---------------------------------------------------------------- books read as printed
# A Chinese book needs no translation: the reader shows it as printed, two of its pages to a spread
# (its server makes it ready, native.py), and the translator passes it by. Which books: told from
# their own text (read once, kept in cache/lang.json), or as set by hand in the reader's library
# (notes/native.json: fingerprint -> true: read as printed, false: translate)
NATIVE_SET = os.path.join(ROOT, "notes", "native.json")
LANG_CACHE = os.path.join(CACHE_DIR, "lang.json")
CJK_CHAR = re.compile(r"[㐀-䶿一-鿿豈-﫿\U00020000-\U0002ffff]")
KANA = re.compile(r"[぀-ヿ]")
OCR_ZH = ("zh-Hans", "zh-Hant", "en-US")


def chinese_text(text):
    """Is this text in Chinese: mostly Chinese characters against words of other languages (a word
    counted as a character and a half), and not Japanese? None: too little of it to tell."""
    c, k = len(CJK_CHAR.findall(text)), len(KANA.findall(text))
    w = len(re.findall(r"[A-Za-zÀ-ÿА-я]+", text))
    if c + k + w < 120:
        return None
    return k < .08 * c and c > .55 * (c + 1.5 * w)


def ocr_words(path, first, last, langs=OCR_ZH):
    """Vision's reading of pages first..last of a scanned PDF, one dict a page (see ocr_page)."""
    r = subprocess.run([vision_ocr_bin(), path, str(first), str(last), *langs],
                       capture_output=True, text=True, errors="replace", check=True, timeout=600)
    return [json.loads(line) for line in r.stdout.splitlines() if line.strip()]


def detect_native(path):
    """True: a book that needs no translation (it is in Chinese). Reads some of its text: a PDF's
    first pages and some further in (a scan: three pages read by Vision), an EPUB's chapters; with
    nothing to read, its name."""
    named = bool(CJK_CHAR.search(os.path.basename(path)))
    if path.lower().endswith(".epub"):
        bk = EpubBook(path, "x")
        names = bk.spine[::max(1, len(bk.spine) // 10)][:12]
        text = " ".join(re.sub(r"<(script|style|head)\b.*?</\1>|<[^>]+>", " ",
                               bk.z.read(n).decode("utf-8", "replace"), flags=re.S | re.I) for n in names)
        said = chinese_text(html.unescape(text))
        return said if said is not None else bk.language.lower().startswith("zh") or named
    book = PdfBook(path, "x")
    n = book.npages
    if not n:
        return False
    text = ""
    for a, b in ((1, 12), (n // 3, n // 3 + 3), (2 * n // 3, 2 * n // 3 + 3)):
        if 1 <= a <= n:
            text += subprocess.run(["pdftotext", "-f", str(a), "-l", str(min(b, n)), path, "-"],
                                   capture_output=True, text=True, errors="replace", timeout=60).stdout
    said = chinese_text(text)
    if said is None and vision_ocr_bin():                 # a scan
        pages = sorted({max(1, min(n, p)) for p in (3, n // 3, n // 2)})
        said = chinese_text("".join(l["text"] for p in pages for pg in ocr_words(path, p, p) for l in pg["lines"]))
    return said if said is not None else named


def native_flag(path, fp, detect=True):
    """True: read as printed; False: to be translated; as set by hand, else as told from its text
    (detect: read now if not told before). None: not told yet."""
    chosen = read_json(NATIVE_SET, {})
    if fp in chosen:
        return bool(chosen[fp])
    told = read_json(LANG_CACHE, {})
    if fp in told:
        return told[fp] == "zh"
    if not detect:
        return None
    try:
        res = detect_native(path)
    except Exception as e:
        log("could not tell the language of %s: %s" % (path, e))
        return None
    told = read_json(LANG_CACHE, {})
    told[fp] = "zh" if res else ""
    write_json_atomic(LANG_CACHE, told)
    return res


# ---------------------------------------------------------------- one book
SKIPPED = os.path.join(CACHE_DIR, "skipped.json")


def note_skipped(path, reason):
    """Books the library run cannot translate, with the reason (shown in the reader's library)."""
    d = read_json(SKIPPED, {})
    d[os.path.abspath(path)] = reason
    write_json_atomic(SKIPPED, d, indent=1)


def unnote_skipped(path):
    d = read_json(SKIPPED, {})
    if d.pop(os.path.abspath(path), None) is not None:
        write_json_atomic(SKIPPED, d, indent=1)


def process_book(book, tr, pages, title, label=""):
    if book.kind == "epub" and not book.fixed:
        log("%s skipped %s: reflowable EPUB (only fixed-layout EPUBs are supported so far)" % (label, title))
        note_skipped(book.path, "可重排 EPUB，暂不支持")
        return False
    if not book.has_text():
        if not book.use_ocr():
            log("%s skipped %s: no text layer (scanned PDF) and no Vision OCR here" % (label, title))
            note_skipped(book.path, "扫描版 PDF，没有文字层（需要先 OCR）")
            return False
        log("%s %s: scanned, text from Vision OCR" % (label, title))
        unnote_skipped(book.path)
    pages = [p for p in pages if 1 <= p <= book.npages]
    done = []
    src = os.path.abspath(book.path)
    register(book.id, title, book.kind, src, [], book.npages)
    log("%s %s: %d pages -> web/data/%s" % (label, title, len(pages), book.id))
    tr.ctx_head = tr.ctx_prev = None
    batch = []

    def flush():
        # several pages per round: their paragraphs share the worker pool (context still in order)
        if not batch:
            return
        items = []
        for p, pj in batch:
            ex = book.extract(p)
            book.assets(p, ex)
            items.append((p, pj, ex, [[norm(pa.text[s:e]) for s, e, _ in sentences_of(pa)] for pa in ex["paras"]]))
        new = tr.translate_paras([para for it in items for para in it[3]])
        for p, pj, ex, paras in items:
            obj = book.page_json(p, ex, tr)
            obj["complete"] = True
            write_json_atomic(pj, obj)
            done.append(p)
            log("%s page %d/%d: %d sentences" % (label, p, book.npages, sum(map(len, paras))))
        register(book.id, title, book.kind, src, sorted(done), book.npages)
        log("%s pages %d-%d: %d newly translated (session total %d)" % (label, batch[0][0], batch[-1][0], new, tr.new))
        batch.clear()

    for i, p in enumerate(pages, 1):
        pj = os.path.join(book.outdir, "p%03d.json" % p)
        if page_done(pj) and not missing_translations(pj, tr):
            done.append(p)
            continue
        status(state="running", book=title, book_id=book.id, page=p, pages=len(pages), done_in_book=i - 1)
        batch.append((p, pj))
        if len(batch) >= PAGE_BATCH:
            flush()
    flush()
    register(book.id, title, book.kind, src, done, book.npages)
    log("%s done: %s" % (label, title))
    return True


def open_book(path, book_id, dpi):
    return EpubBook(path, book_id) if path.lower().endswith(".epub") else PdfBook(path, book_id, dpi)


# ---------------------------------------------------------------- lock
def take_lock():
    os.makedirs(CACHE_DIR, exist_ok=True)
    if os.path.exists(LOCK):
        try:
            pid = int(open(LOCK).read().strip() or 0)
            os.kill(pid, 0)                      # still running?
            sys.exit("another build is running (pid %d); stop it first or delete %s" % (pid, LOCK))
        except (ValueError, ProcessLookupError, PermissionError):
            pass                                 # stale lock from a crashed run
    with open(LOCK, "w") as f:
        f.write(str(os.getpid()))
    # keep the Mac awake while we run (the display may still sleep): caffeinate -i ends with us
    if sys.platform == "darwin":
        try:
            subprocess.Popen(["caffeinate", "-i", "-w", str(os.getpid())],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError:
            pass


def release_lock():
    try:
        if open(LOCK).read().strip() == str(os.getpid()):
            os.remove(LOCK)
    except OSError:
        pass


def page_list(s):
    out = []
    for part in s.split(","):
        a, _, b = part.partition("-")
        out += list(range(int(a), int(b or a) + 1))
    return out


MLX_LOCK = __import__("threading").Lock()


def mlx_alive():
    """A tiny generation, not just /v1/models: after a Metal out-of-memory error the HTTP
    server keeps answering but its generation thread is dead (every request -> 404)."""
    try:
        body = json.dumps({"prompt": "Hi", "max_tokens": 1}).encode()
        req = urllib.request.Request(MLX + "/v1/completions", body, {"Content-Type": "application/json"})
        urllib.request.urlopen(req, timeout=120).read()
        return True
    except Exception:
        return False


def mlx_is_service():
    """True if :8090 is the menu-bar app's on-demand service (app/model_service.py), which
    restarts its own backend on errors: then never kill or start servers from here."""
    try:
        urllib.request.urlopen(MLX + "/service/status", timeout=3).read()
        return True
    except Exception:
        return False


def kill_mlx_server(pattern="mlx_lm.server .*--port 8090"):
    """SIGTERM, then SIGKILL after 10 s: a server stuck after a Metal error ignores SIGTERM."""
    if subprocess.run(["pkill", "-f", pattern]).returncode:
        return
    for _ in range(50):
        if subprocess.run(["pgrep", "-f", pattern], capture_output=True).returncode:
            return
        time.sleep(0.2)
    subprocess.run(["pkill", "-9", "-f", pattern])
    time.sleep(1)


def restart_mlx_server_if_dead():
    with MLX_LOCK:
        if mlx_alive():
            return
        if mlx_is_service():
            log("model service not generating; it restarts its backend itself")
            return
        log("MLX server not generating (out of memory?): restarting it")
        kill_mlx_server()
        ensure_mlx_server()


def ensure_mlx_server():
    """Start mlx_server.sh in the background unless the server already answers."""
    def up():
        try:
            urllib.request.urlopen(MLX + "/v1/models", timeout=3).read()
            return True
        except Exception:
            return False
    if up():
        return
    if os.environ.get("BR_MODEL_SERVICE"):
        # run by the menu-bar app: its model service takes :8090 within seconds. Starting a bare
        # server here would take the port from it and load a second model (out of memory).
        log("waiting for the app's model service on %s" % MLX)
        status(state="waiting", error="model service not up", retry_at=None)
        while not up():
            time.sleep(3)
        return
    log("starting MLX server (mlx_server.sh)")
    with open(os.path.join(CACHE_DIR, "mlx-server.log"), "ab") as out:
        subprocess.Popen(["/bin/bash", os.path.join(ROOT, "mlx_server.sh")], stdout=out, stderr=out,
                         stdin=subprocess.DEVNULL, start_new_session=True)
    for _ in range(1800):                          # up to an hour: the first start downloads the model
        if up():
            return
        time.sleep(2)
    sys.exit("MLX server did not come up; see cache/mlx-server.log")


def retranslate(tr, engine="google"):
    """Translate again every sentence used on a built page whose cached translation came
    from `engine`, then patch the page JSONs in place (no re-extraction needed)."""
    pages = sorted(glob.glob(os.path.join(WEB, "data", "*", "p[0-9][0-9][0-9].json")))
    todo, seen = [], set()
    for f in pages:
        for para in read_json(f, {}).get("paras", []):
            for st in para:
                en = st["en"]
                if en not in seen and tr.origin.get(tr.key(en)) == engine and tr.wanted(en):
                    seen.add(en); todo.append(en)
    log("retranslate: %d sentences on %d pages came from %s" % (len(todo), len(pages), engine))
    status(state="running", book="(retranslating %s sentences)" % engine, done=0, todo=len(todo))
    def patch():
        n = 0
        for f in pages:
            d = read_json(f, {})
            changed = False
            for para in d.get("paras", []):
                for st in para:
                    z = tr.get(st["en"])
                    if z and z != st.get("zh"):
                        st["zh"] = z; changed = True
            if changed:
                write_json_atomic(f, d); n += 1
        return n
    for i in range(0, len(todo), 200):                     # chunks: progress + pages patched as we go
        tr._translate_local(todo[i:i + 200])
        log("retranslate: %d/%d, %d pages updated" % (min(i + 200, len(todo)), len(todo), patch()))
        status(done=min(i + 200, len(todo)))
    log("retranslate: done")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("kind", choices=["library", "pdf", "epub", "retranslate"],
                    help="retranslate: redo every sentence on built pages that Google translated")
    ap.add_argument("path", nargs="?", help="folder (library) or book file")
    ap.add_argument("--recursive", action="store_true", help="library: include sub-folders")
    ap.add_argument("--id")
    ap.add_argument("--title")
    ap.add_argument("--pages", type=page_list, help="e.g. 18-39 or 5,7,9-12 (default: all)")
    ap.add_argument("--lang", default="zh-CN")
    ap.add_argument("--dpi", type=int, default=130)
    ap.add_argument("--pace", type=float, default=1.5, help="seconds between requests (google)")
    ap.add_argument("--engine", default="mlx",
                    help='"mlx" (TranslateGemma 12B on mlx_lm.server, default), "google", '
                         'or an Ollama model name such as translategemma:12b')
    ap.add_argument("--workers", type=int, help="parallel requests to the local model "
                    "(default 4 for mlx = its batch size, 1 for Ollama)")
    args = ap.parse_args()
    if args.workers is None:
        args.workers = 4 if args.engine == "mlx" else 1
    if args.engine == "mlx":
        ensure_mlx_server()

    take_lock()
    try:
        tr = Translator(args.lang, pace=args.pace, engine=args.engine, workers=args.workers)
        if args.kind == "retranslate":
            retranslate(tr)
        elif args.kind == "library":
            root = os.path.abspath(os.path.expanduser(args.path))
            files = []
            for d, sub, names in os.walk(root):
                sub[:] = [s for s in sub if args.recursive and not s.startswith(".")
                          and os.path.join(d, s) != ROOT and not is_project(os.path.join(d, s))]
                files += [os.path.join(d, n) for n in names if n.lower().endswith((".epub", ".pdf"))]
            files.sort(key=lambda f: (not f.lower().endswith(".epub"), f.count(os.sep), f.lower()))   # EPUBs, then top-level books first
            backfill_fingerprints()
            gone = [t for t in ("pdfinfo", "pdftotext", "pdftohtml") if not shutil.which(t)]
            if gone and any(f.lower().endswith(".pdf") for f in files):
                log("PDFs skipped: %s not found (PATH %s); install poppler: brew install poppler"
                    % (", ".join(gone), os.environ.get("PATH", "")))
                files = [f for f in files if not f.lower().endswith(".pdf")]
            log("library %s: %d books (%d epub, %d pdf)" % (root, len(files),
                sum(f.lower().endswith(".epub") for f in files), sum(f.lower().endswith(".pdf") for f in files)))
            for i, f in enumerate(files, 1):
                bid, title = book_id_for(f)
                # (a book needing no translation: read as printed, nothing to do here. One translated
                # before, or being translated, stays a translated one)
                if not any(b["id"] == bid and b.get("pages") for b in read_json(BOOKS, [])) \
                        and native_flag(f, FINGERPRINTS.get(os.path.abspath(f)) or fingerprint(f)):
                    log("[%d/%d] %s: needs no translation, read as printed" % (i, len(files), os.path.basename(f)))
                    unnote_skipped(f)
                    continue
                try:
                    book = open_book(f, bid, args.dpi)
                except Exception as e:
                    log("[%d/%d] cannot open %s: %s" % (i, len(files), f, e))
                    continue
                title = title or nice_title(f, book.meta_title, book.kind)
                title_zh(title, tr)
                process_book(book, tr, list(range(1, book.npages + 1)), title, "[%d/%d]" % (i, len(files)))
        else:
            bid, title = (args.id, args.title or next((b.get("title") for b in read_json(BOOKS, [])
                                                      if b["id"] == args.id), None)) \
                if args.id else book_id_for(args.path)
            book = open_book(args.path, bid, args.dpi)
            title = args.title or title or nice_title(args.path, book.meta_title, book.kind)
            title_zh(title, tr)
            process_book(book, tr, args.pages or list(range(1, book.npages + 1)), title)
        status(state="finished", retry_at=None, error=None)
        log("all done; %d sentences translated in this run" % tr.new)
    except KeyboardInterrupt:
        status(state="interrupted")
        log("interrupted; everything finished so far is saved — run the same command to resume")
    finally:
        release_lock()


if __name__ == "__main__":
    main()
