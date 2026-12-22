#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""A book read beside a translation that already exists (docs/bitext-workflow.md).

The translation was made from some text of the original (the *reference*), paragraph by paragraph;
the book on the shelf is a scan of another edition. So two steps, each between near neighbours:

  translation  <->  reference        sentence by sentence (lengths + Bertalign)
  reference    <->  the PDF's text   the same language: word by word

and the reader gets its own sentences of the PDF with the translation on them; no translating
engine is called. The translator's notes (⊂words⊃≼note≽) go with their sentences.

    tools/align/setup.sh                                   once
    .venv-align/bin/python tools/align/bitext.py fetch NAME
    .venv-align/bin/python tools/align/bitext.py align NAME     writes bitext/NAME/align.json
    .venv-align/bin/python tools/align/bitext.py review NAME    where the two methods differ
    .venv-align/bin/python tools/align/bitext.py publish NAME   [--web DIR]

bitext/NAME/config.json names the files; bitext/NAME/decisions.json holds the reviewer's choices
where the two methods differ (see `review`)."""
import argparse
import bisect
import collections
import difflib
import hashlib
import json
import math
import os
import re
import subprocess
import sys
import types
import unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HOME = os.path.join(ROOT, "bitext")
sys.path.insert(0, ROOT)
import build                                                   # noqa: E402  (the reader's own extraction)


def load(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        if default is None:
            raise
        return default


def save(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    build.write_json_atomic(path, data, indent=1)


def config(name):
    d = os.path.join(HOME, name)
    cfg = load(os.path.join(d, "config.json"))
    cfg["dir"] = d

    def full(p):
        p = os.path.expanduser(p)
        return p if os.path.isabs(p) else os.path.join(d, p)
    cfg["pdf"] = full(cfg["pdf"])
    for ch in cfg["chapters"]:
        ch["reference"], ch["translation"] = full(ch["reference"]), full(ch["translation"])
    cfg["glossary"] = [full(p) for p in cfg.get("glossary", [])]
    return cfg


# ================================================================ the texts
# the kinds a note is marked with (the translation project's docs/标注.md)
KINDS = {"🏛": "人物与文化", "📚": "典故", "🔤": "措辞", "🧩": "句法", "🎭": "双关", "🪶": "修辞", "🧵": "主题", "⚖": "版本"}


_KIND_PREFIX_RE = re.compile(r"^(?:人物与文化背景|典故与互文|词义与措辞|句法与行文|双关与文字游戏|修辞与文体|叙事与主题关联|版本与译法比较)[：:]")
_WORD_CHAR_RE = re.compile(r"\w")
_PARA_BREAK_RE = re.compile(r"\n\s*\n")
_REF_STRIP_RE = re.compile(r"[*_\\^]|\[\^?\d+\]")
_WS_RE = re.compile(r"\s+")
_FR_ABBR_RE = re.compile(r"\b(M|MM|St|Ste)\. ")
_FR_SENT_RE = re.compile(r".*?(?:[.!?…]+(?: ?»)?(?=\s+(?:[A-ZÀÂÉÈÊÎÔÙÛÇŒ«—]|--)|\s*$)|$)", re.S)
_ZH_SENT_RE = re.compile(r".*?(?:[。！？]+[”’」』）]*|……[”’」』）]*(?![，、；：])|$)")
_WORD_TOK_RE = re.compile(r"[^\W_]+")
_SHARE_STOP_RE = re.compile(r"[，；：。！？、]+[”’」』）]*|——")
_HEAD_LEAD_RE = re.compile(r"^[\s\-;:,.'\"()«»]+")
_FOLIO_RE = re.compile(r"[0-9IOl]+")
_FOLIO_TRANS = str.maketrans("IlO", "110")
_HEAD_COMMA_RE = re.compile(r"^[, ]+")
_HEAD_TAIL_RE = re.compile(r"[IVX0-9,\s]+")
_PAGE_BLK_RE = re.compile(r"<page\b.*?</page>", re.S)
_PAGE_DIM_RE = re.compile(r'<page width="([\d.]+)" height="([\d.]+)"')


def kinds_of(t):
    """A note's text with the kinds it is marked with taken off its head: (kinds, text)."""
    kinds = []
    while t and (t[0] in KINDS or t[0] == "\ufe0f"):
        if t[0] in KINDS and KINDS[t[0]] not in kinds:
            kinds.append(KINDS[t[0]])
        t = t[1:]
    t = _KIND_PREFIX_RE.sub("", t.strip())
    return kinds, t.strip()


def read_translation(path):
    """[{"zh", "notes": [{"a", "b", "t"}]}], one per paragraph: the translation with its inline
    notes (⊂words⊃≼note≽, or ≼note≽ alone) taken out, each note keeping where its words stand."""
    with open(path, encoding="utf-8") as f:
        text = f.read().replace("*", "")                       # (italics marks)
    paras, buf, notes, opened, last, note, depth = [], [], [], [], None, [], 0

    def flush():
        nonlocal buf, notes, opened, last
        t = "".join(buf)
        lead = len(t) - len(t.lstrip())
        t = t.strip()
        if t and not t.startswith("#") and _WORD_CHAR_RE.search(t):
            paras.append({"zh": t, "notes": [dict(n, a=max(0, n["a"] - lead), b=max(0, n["b"] - lead)) for n in notes]})
        buf, notes, opened, last = [], [], [], None

    for c in text:
        if depth:
            if c == "≼":
                depth += 1
            elif c == "≽":
                depth -= 1
            if depth:
                note.append(c)
            else:
                a, b = last or (len(buf), len(buf))
                notes.append({"a": a, "b": b, "t": "".join(note).strip()})
                note, last = [], None
        elif c == "≼":
            depth = 1
        elif c == "⊂":
            opened.append(len(buf))
        elif c == "⊃":
            last = (opened.pop() if opened else len(buf), len(buf))
        elif c == "\n":
            flush()
        else:
            buf.append(c)
            last = None                                        # (a note alone stands where it is)
    flush()
    return paras


def read_reference(path):
    with open(path, encoding="utf-8") as f:
        ps = [p.strip() for p in _PARA_BREAK_RE.split(f.read())]
    ps = [p for p in ps if p and not p.startswith("#") and _WORD_CHAR_RE.search(p)]
    return [_WS_RE.sub(" ", _REF_STRIP_RE.sub("", p)) for p in ps]


def split_fr(p):
    p = _FR_ABBR_RE.sub(lambda m: m.group(1) + "․ ", p)       # an abbreviation's dot, hidden
    out = []
    for m in _FR_SENT_RE.finditer(p):
        s = m.group().strip()
        if s:
            out.append(s.replace("․", "."))
    return out


# "“什么！”外祖父嚷了起来，“这话……": who spoke belongs with what was said before, as in the original
TAG = re.compile(r"[^。！？“”「」]{0,18}?(?:说|道|答|问|喊|嚷|叫|补|插嘴)[^。！？“”「」]{0,8}(?:。|，(?=“))")


def split_zh(p):
    out = []
    for s in (x for x in _ZH_SENT_RE.findall(p) if x.strip()):
        m = TAG.match(s)
        if m and out and out[-1].endswith(("！”", "？”", "。”", "……”")):
            out[-1] += m.group()
            s = s[m.end():]
        if s.strip():
            out.append(s)
    return out


# ================================================================ translation <-> reference
PRIOR = {(1, 1): .89, (1, 0): .005, (0, 1): .005, (2, 1): .045, (1, 2): .045, (2, 2): .011, (3, 1): .008, (1, 3): .008}
_PRIOR_ITEMS = [(a, b, -math.log(p)) for (a, b), p in PRIOR.items()]
_INV_SQRT2 = 1.0 / math.sqrt(2.0)


def names_in(cfg):
    out = []
    for path in cfg["glossary"]:
        out += [(k, v["zh"]) for k, v in load(path, {}).items()
                if k[:1].isupper() and len(k) < 30 and 1 < len(v.get("zh", "")) < 12]
    return [(re.compile(r"\b%s\b" % re.escape(k)), z) for k, z in out]


def by_length(fr, zh, ratio, names):
    """Gale & Church, with punctuation and the glossary's names as anchors: [(n_fr, n_zh)]."""
    n, m = len(fr), len(zh)
    # Prefix sums for lengths and the 4 punctuation counters (O(1) range sums in inner DP)
    fr_lps, fr_m0, fr_m1, fr_m2, fr_m3 = [0] * (n + 1), [0] * (n + 1), [0] * (n + 1), [0] * (n + 1), [0] * (n + 1)
    fr_mask = [0] * n
    for i, s in enumerate(fr):
        fr_lps[i + 1] = fr_lps[i] + len(s)
        fr_m0[i + 1] = fr_m0[i] + s.count(";")
        fr_m1[i + 1] = fr_m1[i] + s.count("?")
        fr_m2[i + 1] = fr_m2[i] + s.count("!")
        fr_m3[i + 1] = fr_m3[i] + s.count("«")
        mk = 0
        for idx, (k, _) in enumerate(names):
            if k.search(s):
                mk |= 1 << idx
        fr_mask[i] = mk

    zh_lps, zh_m0, zh_m1, zh_m2, zh_m3 = [0] * (m + 1), [0] * (m + 1), [0] * (m + 1), [0] * (m + 1), [0] * (m + 1)
    zh_mask = [0] * m
    for j, s in enumerate(zh):
        zh_lps[j + 1] = zh_lps[j] + len(s)
        zh_m0[j + 1] = zh_m0[j] + s.count("；")
        zh_m1[j + 1] = zh_m1[j] + s.count("？")
        zh_m2[j + 1] = zh_m2[j] + s.count("！")
        zh_m3[j + 1] = zh_m3[j] + s.count("“")
        mk = 0
        for idx, (_, v) in enumerate(names):
            if v in s:
                mk |= 1 << idx
        zh_mask[j] = mk

    inv_ratio = 1.0 / ratio
    var_k = 6.8 * ratio * ratio
    erfc, log, sqrt, inf = math.erfc, math.log, math.sqrt, math.inf
    inv_sqrt2 = _INV_SQRT2
    priors = _PRIOR_ITEMS

    best_c = [[inf] * (m + 1) for _ in range(n + 1)]
    best_s = [[None] * (m + 1) for _ in range(n + 1)]
    best_c[0][0] = 0.0

    for i in range(n + 1):
        row_c = best_c[i]
        row_s = best_s[i]
        fl_i = fr_lps[i]
        fm0_i, fm1_i, fm2_i, fm3_i = fr_m0[i], fr_m1[i], fr_m2[i], fr_m3[i]
        # Precompute per-a (1..3) fr aggregates once for row i
        fr_a = [None, None, None, None]
        for a in (1, 2, 3):
            if i >= a:
                i0 = i - a
                if a == 1:
                    fmk = fr_mask[i0]
                elif a == 2:
                    fmk = fr_mask[i0] | fr_mask[i0 + 1]
                else:
                    fmk = fr_mask[i0] | fr_mask[i0 + 1] | fr_mask[i0 + 2]
                fr_a[a] = (fl_i - fr_lps[i0], fm0_i - fr_m0[i0], fm1_i - fr_m1[i0],
                           fm2_i - fr_m2[i0], fm3_i - fr_m3[i0], fmk, best_c[i0])
        fr_a[0] = (0, 0, 0, 0, 0, 0, row_c)

        for j in range(m + 1):
            cur_best = row_c[j]
            cur_shape = row_s[j]
            zl_j = zh_lps[j]
            zm0_j, zm1_j, zm2_j, zm3_j = zh_m0[j], zh_m1[j], zh_m2[j], zh_m3[j]
            for a, b, nlp in priors:
                if i < a or j < b:
                    continue
                lf, a0, a1, a2, a3, fmk, prev_row = fr_a[a]
                j0 = j - b
                prev = prev_row[j0]
                if prev == inf:
                    continue
                lz = zl_j - zh_lps[j0]
                mean = (lf + lz * inv_ratio) * 0.5 or 1.0
                delta = (lz - lf * ratio) / sqrt(mean * var_k)
                p = erfc(abs(delta) * inv_sqrt2)
                if p < 1e-12:
                    p = 1e-12
                if b == 0:
                    zmk = 0
                elif b == 1:
                    zmk = zh_mask[j0]
                elif b == 2:
                    zmk = zh_mask[j0] | zh_mask[j0 + 1]
                else:
                    zmk = zh_mask[j0] | zh_mask[j0 + 1] | zh_mask[j0 + 2]
                diff_mk = fmk ^ zmk
                lone = bin(diff_mk).count("1") if diff_mk else 0
                c = (prev - log(p) + nlp
                     + 0.7 * (abs(a0 - (zm0_j - zh_m0[j0])) + abs(a1 - (zm1_j - zh_m1[j0]))
                              + abs(a2 - (zm2_j - zh_m2[j0])) + abs(a3 - (zm3_j - zh_m3[j0])))
                     + 1.5 * lone)
                if c < cur_best:
                    cur_best = c
                    cur_shape = (a, b)
            row_c[j] = cur_best
            row_s[j] = cur_shape

    i, j, out = n, m, []
    while i or j:
        a, b = best_s[i][j]
        out.append((a, b))
        i, j = i - a, j - b
    return out[::-1]


def by_bertalign(fr, zh, lang):
    """Bertalign (LaBSE) over the whole chapter. Its own language detection sends the text to
    Google Translate: replaced here, nothing leaves the machine. faiss and torch each bring an
    OpenMP on a Mac and deadlock: faiss is held to one thread."""
    os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")
    os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    stub = types.ModuleType("googletrans")
    stub.Translator = None
    sys.modules["googletrans"] = stub
    sys.path.insert(0, os.path.join(HOME, "_bertalign"))
    from bertalign import aligner
    import faiss
    faiss.omp_set_num_threads(1)
    aligner.detect_lang = lambda t: "zh" if re.search(r"[一-鿿]", t[:200]) else lang
    a = aligner.Bertalign("\n".join(fr), "\n".join(zh), is_split=True)
    a.align_sents()
    return [(len(x), len(y)) for x, y in a.result]


def cuts(shapes):
    i = j = 0
    out = [(0, 0)]
    for a, b in shapes:
        i, j = i + a, j + b
        out.append((i, j))
    return out


def region_key(fr, zh):
    return hashlib.sha1(("\n".join(fr) + "\0" + "\n".join(zh)).encode()).hexdigest()[:12]


def align_chapter(cfg, ch, decisions, names=None):
    ref, tr = read_reference(ch["reference"]), read_translation(ch["translation"])
    if ch.get("skip_ref_head"):
        ref = ref[ch["skip_ref_head"]:]
    if ch.get("skip_tr_head"):
        tr = tr[ch["skip_tr_head"]:]
    if ch.get("para_slice"):
        lo, hi = ch["para_slice"]
        ref, tr = ref[lo:hi], tr[lo:hi]
    fr_p, zh_p = [split_fr(p) for p in ref], [split_zh(p["zh"]) for p in tr]
    fr, zh = [s for p in fr_p for s in p], [s for p in zh_p for s in p]

    # where each translator's note stands: the sentence its words end in
    notes, j = [], 0
    for para, sents in zip(tr, zh_p):
        ends, at = [], 0
        for s in sents:
            at = para["zh"].find(s, at) + len(s)
            ends.append(at)
        for n in para["notes"]:
            k = min(bisect.bisect_left(ends, max(n["b"], 1)), len(sents) - 1)
            start = ends[k] - len(sents[k])
            notes.append({"zh": j + k, "off": max(0, min(n["b"] - start, len(sents[k]))),
                          "q": para["zh"][n["a"]:n["b"]], "t": n["t"]})
        j += len(sents)

    if names is None:
        names = names_in(cfg)
    ratio = sum(map(len, zh)) / max(1, sum(map(len, fr)))
    if len(fr_p) == len(zh_p):                                  # paragraph by paragraph
        length = [s for f, z in zip(fr_p, zh_p) for s in by_length(f, z, ratio, names)]
    else:
        print("paragraphs: %d in the reference, %d in the translation" % (len(fr_p), len(zh_p)))
        length = by_length(fr, zh, ratio, names)

    cache = os.path.join(cfg["dir"], "bertalign-%s.json" % region_key(fr, zh))
    bert = load(cache, [])
    if not bert:
        bert = by_bertalign(fr, zh, cfg.get("lang", "fr"))
        save(cache, bert)

    a, b = cuts(length), cuts(bert)
    common = sorted(set(a) & set(b))
    out, review = [(0, 0)], []
    for (i0, j0), (i1, j1) in zip(common, common[1:]):
        inner = [[c for c in s if i0 <= c[0] <= i1 and j0 <= c[1] <= j1] for s in (a, b)]
        if inner[0] == inner[1]:
            out += inner[1][1:]
            continue
        f, z = fr[i0:i1], zh[j0:j1]
        key = region_key(f, z)
        shapes = lambda cs: [[y[0] - x[0], y[1] - x[1]] for x, y in zip(cs, cs[1:])]
        chosen = decisions.get(key)
        if chosen and (sum(s[0] for s in chosen), sum(s[1] for s in chosen)) == (i1 - i0, j1 - j0):
            out += [(i0 + x, j0 + y) for x, y in cuts(chosen)[1:]]
        else:
            out += inner[1][1:]                                 # (Bertalign's, until reviewed)
        review.append({"key": key, "fr": f, "zh": z, "length": shapes(inner[0]), "bertalign": shapes(inner[1]),
                       "decided": chosen})
    beads = [[x[0], y[0], x[1], y[1]] for x, y in zip(out, out[1:])]
    return {"fr": fr, "zh": zh, "beads": beads, "notes": notes, "review": review}


def align(cfg):
    decisions = load(os.path.join(cfg["dir"], "decisions.json"), {})
    names = names_in(cfg)
    chapters = []
    for k, ch in enumerate(cfg["chapters"], 1):
        c = align_chapter(cfg, ch, decisions, names=names)
        chapters.append(c)
        shapes = collections.Counter("%d-%d" % (b[1] - b[0], b[3] - b[2]) for b in c["beads"])
        print("chapter %d: %d sentences <-> %d, %d groups %s; %d places differ (%d decided); %d notes" % (
            k, len(c["fr"]), len(c["zh"]), len(c["beads"]), dict(shapes.most_common()),
            len(c["review"]), sum(1 for r in c["review"] if r["decided"]), len(c["notes"])), flush=True)
    save(os.path.join(cfg["dir"], "align.json"), chapters)


def review(cfg):
    for c in load(os.path.join(cfg["dir"], "align.json")):
        for r in c["review"]:
            print("#### %s %s" % (r["key"], "(decided %s)" % r["decided"] if r["decided"] else ""))
            for i, s in enumerate(r["fr"]):
                print("  F%d %s" % (i, s if len(s) < 150 else s[:90] + " … " + s[-50:]))
            for j, s in enumerate(r["zh"]):
                print("  Z%d %s" % (j, s if len(s) < 80 else s[:48] + " … " + s[-24:]))
            print("  by length %s\n  bertalign %s" % (r["length"], r["bertalign"]))


# ================================================================ reference <-> the PDF
def words(t):
    if t.isascii():
        return _WORD_TOK_RE.findall(t.lower())
    w = unicodedata.normalize("NFKD", t.lower())
    comb = unicodedata.combining
    return _WORD_TOK_RE.findall("".join(c for c in w if not comb(c)))


class _Nothing:
    def get(self, t):
        return None


def column(lines, W):
    """Where the page's column of print begins and ends: by its full lines. What lies wholly outside
    it is a mark on the scan, whatever letters the text layer took it for."""
    full = [(min(w[1] for w in l[4]), max(w[3] for w in l[4])) for l in lines]
    full = [(a, b) for a, b in full if b - a > .5 * W]
    if len(full) < 6:
        return 0, W
    return tuple(sorted(x)[len(full) // 2] for x in zip(*full))


def _batch_bbox_xml(pdf_path, page_nums):
    """Fetch pdftotext -bbox-layout once per contiguous page range (~30x faster on full volumes)."""
    out = {}
    if not page_nums:
        return out
    runs = []
    lo = hi = page_nums[0]
    for p in page_nums[1:]:
        if p == hi + 1:
            hi = p
        else:
            runs.append((lo, hi))
            lo = hi = p
    runs.append((lo, hi))
    for a, b in runs:
        raw = subprocess.run(["pdftotext", "-f", str(a), "-l", str(b), "-bbox-layout", pdf_path, "-"],
                             capture_output=True, text=True, errors="replace", check=True).stdout
        blocks = _PAGE_BLK_RE.findall(raw)
        if len(blocks) == b - a + 1:
            for p, blk in zip(range(a, b + 1), blocks):
                out[p] = blk
    return out


def extract_pages(cfg, book, fp=""):
    """Each page as the reader builds it, the running head set apart from the text and the scan's
    specks (marks in the margins read as punctuation) dropped."""
    head_y = cfg.get("head_y", .07)                             # lines starting above this: head, folio
    pnums = build.page_list(cfg["pages"])
    ocr_pdf = bool(cfg.get("ocr_pdf"))
    cache_path = None
    if fp and cfg.get("dir"):
        ckey = hashlib.sha1(f"{cfg['pages']}|{head_y}|{ocr_pdf}".encode()).hexdigest()[:8]
        cache_path = os.path.join(cfg["dir"], f"pages-{fp[:8]}-{ckey}.json")
        cached = load(cache_path, False)
        if cached:
            return cached

    xml_map = _batch_bbox_xml(book.path, pnums)
    real_lines = build.pdf_lines
    real_runs = build.pdf_runs
    real_sub = build.subprocess.run
    pages = []
    try:
        if ocr_pdf:
            build.pdf_runs = lambda *_: []

        def fast_sub(cmd, *a, **kw):
            if isinstance(cmd, (list, tuple)) and len(cmd) >= 6 and cmd[0] == "pdftotext" and "-bbox-layout" in cmd:
                pno = int(cmd[cmd.index("-f") + 1])
                if pno in xml_map:
                    return types.SimpleNamespace(stdout=xml_map[pno], returncode=0)
            return real_sub(cmd, *a, **kw)

        build.subprocess.run = fast_sub
        for p in pnums:
            heads = []

            def lines(bbox, heads=heads):
                W, H = map(float, _PAGE_DIM_RE.search(bbox).groups())
                found = real_lines(bbox)
                left, right = column(found, W)
                body = []
                for f, b, key, h, ws in found:
                    if min(w[2] for w in ws) / H < head_y:
                        if _WORD_CHAR_RE.search(" ".join(w[0] for w in ws)):
                            heads.append((f, b, key, h, ws))
                        continue
                    # (a mark beside the column is dropped; one taken into a word's box is cut off it)
                    ws = [(w[0], max(w[1], left - .005 * W), w[2], min(w[3], right + .005 * W), w[4])
                          for w in ws if left - .02 * W < w[3] and w[1] < right + .02 * W]
                    if ws:
                        body.append((f, b, key, h, ws))
                return body

            build.pdf_lines = lines
            ex = book.extract(p)
            pj = book.page_json(p, ex, _Nothing())
            pages.append([p, pj, heads])
    finally:
        build.pdf_lines = real_lines
        build.pdf_runs = real_runs
        build.subprocess.run = real_sub

    if cache_path:
        save(cache_path, pages)
    return pages


def running_head(cfg, pj, heads):
    """The running head and the folio: their own paragraph, translated from a fixed list."""
    W, H = pj["width"], pj["height"]
    running = cfg.get("running", {})
    norm_running = [(" ".join(words(f)), f, z) for f, z in running.items()]
    sents = []
    for n, l in enumerate(sorted(heads, key=lambda l: min(w[1] for w in l[4]))):
        ws = l[4]
        x0, y0 = min(w[1] for w in ws), min(w[2] for w in ws)
        x1, y1 = max(w[3] for w in ws), max(w[4] for w in ws)
        text = " ".join(w[0] for w in ws)
        clean_head = _HEAD_LEAD_RE.sub("", text)
        folio = _FOLIO_RE.fullmatch(clean_head) and clean_head.translate(_FOLIO_TRANS)
        zh = folio or next((z + " " + _HEAD_COMMA_RE.sub("", clean_head[len(f):]) for f, z in running.items()
                   if clean_head.startswith(f)), None)
        if zh is None:
            # 轻度容错匹配页眉 OCR 重音/单字偏差（如 Le Coté / Sodome et Gomorrbe / La Prisonmière）
            tw = " ".join(words(clean_head))
            best = max(((difflib.SequenceMatcher(None, tw[:len(nf) + 4], nf).ratio(), nf, f, z)
                        for nf, f, z in norm_running), default=(0, "", "", ""))
            if best[0] >= 0.84:
                tail = _HEAD_COMMA_RE.sub("", clean_head[len(best[2]):]) if len(clean_head) > len(best[2]) else ""
                tail = tail if _HEAD_TAIL_RE.fullmatch(tail) else ""
                zh = (best[3] + (" " + tail if tail else "")).strip()
            else:
                zh = text
        sents.append({"id": "h%d" % n, "en": text, "zh": zh.strip(),
                      "rects": [[round(x0 / W, 5), round(y0 / H, 5), round((x1 - x0) / W, 5), round((y1 - y0) / H, 5)]]})
        pj["boxes"].append([round(x0 / W, 5), round(y0 / H, 5), round(x1 / W, 5), round(y1 / H, 5)])
    return sents


def with_descenders(pj, grow):
    """Some scans' text layers box a line down to its baseline only, and the reader's underline,
    drawn at a box's foot, strikes the words through: each box lengthened by `grow` of its height."""
    for para in pj["paras"]:
        for s in para:
            s["rects"] = [[x, y, w, round(h * (1 + grow), 5)] for x, y, w, h in s["rects"]]
    pj["boxes"] = [[x0, y0, x1, round(y1 + (y1 - y0) * grow, 5)] for x0, y0, x1, y1 in pj["boxes"]]


def keep_print(pj, printed, ours):
    """Lines with nothing translated on them are not painted over: they stay as printed."""
    def on(box, rects):
        x0, y0, x1, y1 = box
        return any(x < x1 and x + w > x0 and min(y1, y + h) - max(y0, y) > .5 * min(y1 - y0, h) for x, y, w, h in rects)
    pj["boxes"] = [b for b in pj["boxes"] if on(b, ours) or not on(b, printed)]


def one_per_line(rects):
    out = []
    for r in sorted(rects, key=lambda r: (r[1], r[0])):
        q = next((q for q in out if min(q[1] + q[3], r[1] + r[3]) - max(q[1], r[1]) > .5 * min(q[3], r[3])), None)
        if q is None:
            out.append(list(r))
            continue
        x1, y1 = max(q[0] + q[2], r[0] + r[2]), max(q[1] + q[3], r[1] + r[3])
        q[0], q[1] = min(q[0], r[0]), min(q[1], r[1])
        q[2], q[3] = round(x1 - q[0], 5), round(y1 - q[1], 5)
    return out


def share(zh, weights):
    """The translation of a sentence that runs over a page break, shared between the pages as the
    original's length is, parting at a punctuation mark."""
    out, at, total, done = [], 0, sum(weights) or 1, 0
    stops = [m.end() for m in _SHARE_STOP_RE.finditer(zh)]
    for w in weights[:-1]:
        done += w
        aim = round(len(zh) * done / total)
        near = [s for s in stops if at < s < len(zh)]
        cut = min(near, key=lambda s: abs(s - aim)) if near else max(at, min(aim, len(zh)))
        if abs(cut - aim) > 24:
            cut = max(at, aim)
        out.append(zh[at:cut])
        at = cut
    out.append(zh[at:])
    return out


def place(cfg, chapter, pages, fixed):
    """Lay one chapter's translation on the PDF's sentences. Returns the units made."""
    body = []                                                   # (page, para, sentence)
    for p, pj, _ in pages:
        for k, para in enumerate(pj["paras"]):
            for s in para:
                y, h = s["rects"][0][1], s["rects"][0][3] * pj["height"]
                if s["en"] in fixed or (y > .75 and h < cfg.get("footnote_h", 7.0)):
                    continue                                    # (a title, a footnote)
                if words(s["en"]):
                    body.append((p, k, s))
    ref_words, ref_end = [], []                                 # and where each reference sentence ends
    for s in chapter["fr"]:
        ref_words += words(s)
        ref_end.append(len(ref_words))
    pdf_words, spans = [], []
    for p, k, s in body:
        a = len(pdf_words)
        pdf_words += words(s["en"])
        spans.append((a, len(pdf_words)))

    sm = difflib.SequenceMatcher(None, pdf_words, ref_words, autojunk=False)
    to_ref, same = [0] * (len(pdf_words) + 1), [False] * len(pdf_words)
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        for i in range(i1, i2):
            to_ref[i] = min(j1 + (i - i1), max(j2 - 1, j1))
            same[i] = tag == "equal"
    # sentences of the PDF that are this chapter's: mostly the same words (not the next chapter)
    inside = [k for k, (a, b) in enumerate(spans) if sum(same[a:b]) >= .5 * (b - a)]
    if not inside:
        raise SystemExit("the reference text is nowhere in these pages")
    first, last = inside[0], inside[-1]

    pdf_cut = [(to_ref[spans[first][0]], first)] + [(to_ref[spans[k][1] - 1] + 1, k + 1) for k in range(first, last + 1)]
    bead_cut = [(0, 0)] + [(ref_end[b[1] - 1] if b[1] else 0, n + 1) for n, b in enumerate(chapter["beads"])]
    start_ref, end_ref = pdf_cut[0][0], pdf_cut[-1][0]
    b_start = min(bead_cut, key=lambda x: abs(x[0] - start_ref))[1]
    b_end = min(bead_cut, key=lambda x: abs(x[0] - end_ref))[1]
    if b_end <= b_start:
        b_start, b_end = 0, len(chapter["beads"])
    matched = [(first, b_start)]                                # (pdf sentences, beads) cut at the same word
    at = 1
    for ref_at, beads in bead_cut[b_start + 1:b_end]:
        near = [(abs(r - ref_at), i) for i, (r, k) in enumerate(pdf_cut[at:], at) if abs(r - ref_at) <= 2]
        if not near:
            continue
        i = min(near)[1]
        if pdf_cut[i][1] > matched[-1][0] and pdf_cut[i][1] <= last:
            matched.append((pdf_cut[i][1], beads))
            at = i + 1
    matched.append((last + 1, b_end))

    notes_by_zh = collections.defaultdict(list)
    for n in chapter["notes"]:
        notes_by_zh[n["zh"]].append(n)
    units = []
    for (s0, b0), (s1, b1) in zip(matched, matched[1:]):
        zh_parts, zh_len, notes = [], 0, []
        for bead in chapter["beads"][b0:b1]:
            for j in range(bead[2], bead[3]):
                if j in notes_by_zh:
                    notes.extend((zh_len + n["off"], n) for n in notes_by_zh[j])
                s_zh = chapter["zh"][j]
                zh_parts.append(s_zh)
                zh_len += len(s_zh)
        units.append({"sents": body[s0:s1], "zh": "".join(zh_parts), "notes": notes})
    return units


def apply_edits(p, s, edits):
    """Apply user-maintained overrides from bitext/NAME/edits.json (never overwritten by fetch)."""
    if not edits:
        return s
    zh = s.get("zh", "")
    for old, new in edits.get("replace", []):
        if old in zh:
            zh = zh.replace(old, new)
    for old, new in edits.get("pages", {}).get(str(p), []):
        if old in zh:
            zh = zh.replace(old, new)
    if zh != s.get("zh", ""):
        s = dict(s, zh=zh)
    extra = edits.get("add_notes", {}).get(str(p), [])
    if extra:
        tn = list(s.get("tn", []))
        for item in extra:
            needle = item.get("match") or item.get("q", "")
            if needle and (needle in s.get("zh", "") or needle in s.get("en", "")):
                tn.append({"q": item.get("q", needle), "k": item.get("k", ["补充"]), "t": item.get("t", "")})
        if tn != s.get("tn", []):
            s = dict(s, tn=tn)
    return s


def publish(cfg, web):
    build.WEB = web
    build.BOOKS = os.path.join(web, "data", "books.json")
    src = cfg["pdf"]
    fp = build.fingerprint(src, fetch=True)       # (a book being published: wanted, a stub in the cloud is fetched)
    books = build.read_json(build.BOOKS, [])
    book_id = next((b["id"] for b in books if b.get("fingerprint") == fp or b.get("source") == src),
                   "%s-%s" % (cfg["id"], fp[:6]))
    book = build.PdfBook(src, book_id)
    chapters = load(os.path.join(cfg["dir"], "align.json"))
    edits = load(os.path.join(cfg["dir"], "edits.json"), {})
    pages = extract_pages(cfg, book, fp=fp)
    fixed = cfg.get("fixed", {})

    changed, hidden = {}, set()                                 # keyed (page, para, sentence id)
    for ch_cfg, chapter in zip(cfg["chapters"], chapters):
        if ch_cfg.get("pages"):
            pset = set(build.page_list(ch_cfg["pages"]))
            ch_pages = [x for x in pages if x[0] in pset]
        else:
            ch_pages = pages
        units = place(cfg, chapter, ch_pages, fixed)
        sizes = collections.Counter(len(u["sents"]) for u in units)
        print("placed %d units on the PDF's sentences (sentences per unit: %s)" % (len(units), dict(sorted(sizes.items()))), flush=True)
        for u in units:
            groups = []                                         # sentences in one paragraph of one page
            for p, k, s in u["sents"]:
                if not groups or groups[-1][0] != (p, k):
                    groups.append(((p, k), []))
                groups[-1][1].append(s)
            if not groups:
                continue
            parts = share(u["zh"], [sum(len(s["en"]) for s in ss) for _, ss in groups])
            at = 0
            for ((p, k), ss), part in zip(groups, parts):
                lead = ss[0]
                entry = dict(lead, en=" ".join(s["en"] for s in ss), zh=part.strip(),
                             rects=one_per_line([r for s in ss for r in s["rects"]]))
                tn = [dict(zip(("k", "t"), kinds_of(n["t"])), q=n["q"]) for off, n in u["notes"]
                      if at < off <= at + len(part) or (off == 0 and at == 0)]
                if tn:
                    entry["tn"] = tn
                if not entry["zh"]:
                    entry["zh"] = "〃"                           # (nothing left for this piece)
                changed[(p, k, lead["id"])] = entry
                hidden.update((p, k, s["id"]) for s in ss[1:])
                at += len(part)

    outdir = os.path.join(web, "data", book_id)
    os.makedirs(outdir, exist_ok=True)
    done, total, left_over = [], 0, 0
    for p, pj, heads in pages:
        paras, printed, ours = [], [], []
        for k, para in enumerate(pj["paras"]):
            out = []
            for s in para:
                if (p, k, s["id"]) in hidden:
                    continue
                s = changed.get((p, k, s["id"]), s)
                if s["en"] in fixed:
                    s["zh"] = fixed[s["en"]]
                s = apply_edits(p, s, edits)
                if not s["zh"]:
                    printed += s["rects"]
                    left_over += 1
                    continue
                ours += s["rects"]
                out.append(s)
                total += 1
            if out:
                paras.append(out)
        keep_print(pj, printed, ours)
        pj["paras"] = [[h] for h in running_head(cfg, pj, heads)] + paras
        with_descenders(pj, cfg.get("descender", 0))
        pj["complete"] = True
        pj["external"] = cfg["name"]                            # build.py and check.py leave it alone
        pj["rev"] = hashlib.sha1(json.dumps(pj["boxes"]).encode()).hexdigest()[:8]   # (pictures cached anew)
        build.write_json_atomic(os.path.join(outdir, "p%03d.json" % p), pj)
        done.append(p)

    books = build.read_json(build.BOOKS, [])
    old = next((b for b in books if b["id"] == book_id), {})
    entry = dict(old, id=book_id, title=cfg["title"] + " (PDF)", kind="pdf", source=src, total=book.npages,
                 pages=sorted(set(old.get("pages", [])) | set(done)), fingerprint=fp,
                 credit=cfg.get("credit", ""))                  # who translated: shown with their notes
    build.write_json_atomic(build.BOOKS, [b for b in books if b["id"] != book_id] + [entry], indent=1)
    if os.path.abspath(web) == os.path.join(ROOT, "web"):
        titles = os.path.join(ROOT, "notes", "titles.json")     # 书名的中文，同 build.py
        have = build.read_json(titles, None if os.path.exists(titles) else {})
        if have is not None and cfg["title"] not in have:       # (keyed without the " (PDF)")
            have[cfg["title"]] = cfg["title_zh"]
            build.write_json_atomic(titles, have, indent=1)
    print("published %s: pages %d-%d, %d sentences (%d with no translation left as printed)" % (
        book_id, done[0], done[-1], total, left_over), flush=True)


def fetch(cfg):
    repo = cfg.get("repository")
    if not repo:
        return
    d = os.path.join(cfg["dir"], "source")
    if os.path.isdir(os.path.join(d, ".git")):
        subprocess.run(["git", "-C", d, "pull", "-q", "--depth", "1", "--rebase"], check=True)
    else:
        subprocess.run(["git", "clone", "-q", "--depth", "1", repo, d], check=True)
    print(subprocess.run(["git", "-C", d, "log", "-1", "--format=%h %cd", "--date=short"],
                         capture_output=True, text=True).stdout.strip())


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=["fetch", "align", "review", "publish", "rebind"])
    ap.add_argument("names", nargs="+", help="one or more book names under bitext/ (e.g. proust1 proust2)")
    ap.add_argument("--web", default=os.path.join(ROOT, "web"), help="publish into this web folder")
    args = ap.parse_args()
    for name in args.names:
        cfg = config(name)
        cfg["name"] = name
        print("=== %s: %s ===" % (args.step, name), flush=True)
        if args.step == "publish":
            publish(cfg, os.path.abspath(args.web))
        elif args.step == "rebind":
            align(cfg)
            publish(cfg, os.path.abspath(args.web))
        else:
            {"fetch": fetch, "align": align, "review": review}[args.step](cfg)


if __name__ == "__main__":
    main()
