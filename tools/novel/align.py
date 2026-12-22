# -*- coding: utf-8 -*-
"""Which Chinese words render which German ones, sentence by sentence, so that the reader can
light a word's counterpart (docs/novel-workflow.md).

Done after the translation is final: the model gets a sentence with its words numbered and the
Chinese, and writes the Chinese back with brackets round the stretches that render words:
"[火车|1,2][进站|3,4]。". Kept per sentence in units/align/<chapter>.json, keyed by both texts:
a sentence whose translation changes is aligned again, nothing else."""
import concurrent.futures
import hashlib
import json
import os
import re
import threading

import llm
import source

MODEL = "gemini-4-carbon-low"       # tried against Haiku (far slower, thinks at length) and others
BATCH = 40                          # sentences a call
PROMPT = """你在给德语小说的直译做逐词对齐：读者悬停一个德语词时，译文里对应的部分要亮出来。德语句子里每个词后面标了编号（如 Zug_3）。对每一句：
1. a：把中文译文原样抄一遍，在有对应德语词的片段外面加方括号并写上词号：[片段|3] 或 [片段|2,6]。去掉方括号和词号后必须与给定的中文一字不差（含标点），不得省略。标点留在方括号外。
2. 片段越细越好：以一个中文词或一个意义单位为一段，不要整个分句放一段。
3. 冠词、介词随它所属的名词（der Zug → [火车|1,2]）；可分动词、完成时等分开的部分写在同一段（stand … auf → [起床|2,6]）；一个德语词在中文里分在两处，两处都写它的编号。
4. 中文里没有德语依据的字（量词、“的”等）并入相邻片段或留在方括号外；中文里没有对应的德语词不用写。
5. l：实词（名词、动词、形容词、副词）里原形与句中形式不同的，列“编号:原形”，空格分隔（名词给单数主格；动词给不定式，可分动词的两部分都给完整不定式；形容词给词典形）。冠词、代词、介词不列。
直接作答，不要读写任何文件。"""
SCHEMA = llm.obj(items=llm.arr(llm.obj(id=llm.STR, a=llm.STR, l=llm.STR)))
SEG = re.compile(r"\[([^\[\]|]*)\|([\d,，、\s]*)\]")
_NUM_RE = re.compile(r"\d+")
_LEMMA_RE = re.compile(r"(\d+):([^\s,，;；]+)")


def _key(de, zh):
    return hashlib.sha1((de + "\0" + zh).encode()).hexdigest()[:16]


def numbered(block, s, toks=None):
    """"Er_1 lachte_2." — the sentence as the model sees it."""
    t, out, at = block["text"], [], s["a"]
    for i, (a, b) in enumerate(source.tokens(block, s) if toks is None else toks, 1):
        out.append(t[at:b] + "_%d" % i)
        at = b
    out.append(t[at:s["b"]])
    return "".join(out).replace(source.NBSP, " ")


def todo(book, chapter, zh):
    """[(sentence id, item for the model, key)] of a chapter's translated sentences."""
    out = []
    for b in chapter["blocks"]:
        for s in b["sents"]:
            z = zh.get(s["id"], "")
            if z:
                toks = source.tokens(b, s)
                if toks:
                    de = numbered(b, s, toks)
                    out.append((s["id"], {"id": s["id"], "de": de, "zh": z}, _key(de, z)))
    return out


def run(d, book, chapters, zh, workers, read, write, say, logged, stop=None):
    """Align what is translated and not yet aligned. `zh`: the final text as it is shown
    (emphasis marks taken out)."""
    stop = stop or threading.Event()
    jobs, lock = [], threading.Lock()
    have = {}
    for c in book["chapters"]:
        if c["id"] not in chapters:
            continue
        path = os.path.join(d, "units", "align", c["id"] + ".json")
        have[c["id"]] = (path, read(path) or {})
        left = [x for x in todo(book, c, zh) if have[c["id"]][1].get(x[0], {}).get("key") != x[2]]
        jobs += [(c["id"], i // BATCH + 1, left[i:i + BATCH]) for i in range(0, len(left), BATCH)]
    if not jobs:
        return
    say("词对齐：%d 句，分 %d 次" % (sum(len(j[2]) for j in jobs), len(jobs)))

    def one(job):
        cid, n, batch = job
        if stop.is_set():
            return
        wanted = {sid: (item, k) for sid, item, k in batch}
        for attempt in range(2):                      # (a second time for what was left out)
            if not wanted:
                break
            prompt = PROMPT + "\n\n【句子】\n" + json.dumps([item for item, _ in wanted.values()], ensure_ascii=False)
            try:
                out, meta = llm.gemini(prompt, SCHEMA, MODEL)
            except (llm.Failed, llm.Refused) as e:
                say("  词对齐 %s.%d：%s" % (cid, n, e))
                continue
            logged(d, "align", "%s.%d" % (cid, n), meta)
            with lock:
                path, table = have[cid]
                for x in out["items"]:
                    if x["id"] in wanted and SEG.search(x["a"]):
                        table[x["id"]] = {"key": wanted.pop(x["id"])[1], "a": x["a"], "l": x["l"]}
                write(path, table)
        say("词对齐 %s.%d：%d 句%s" % (cid, n, len(batch) - len(wanted), "，缺 %d" % len(wanted) if wanted else ""))

    with concurrent.futures.ThreadPoolExecutor(workers) as pool:
        for f in concurrent.futures.as_completed([pool.submit(one, j) for j in jobs]):
            try:
                f.result()
            except llm.OutOfQuota:
                stop.set()
                raise


def load(d, book, zh):
    """{sentence id: {"a", "l"}} of what still fits the translation."""
    out = {}
    for c in book["chapters"]:
        path = os.path.join(d, "units", "align", c["id"] + ".json")
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as f:
            table = json.load(f)
        for sid, _, k in todo(book, c, zh):
            if table.get(sid, {}).get("key") == k:
                out[sid] = table[sid]
    return out


# ---------------------------------------------------------------- for the page
def _utf16(s):
    return len(s.encode("utf-16-le")) // 2


def links(a, zh):
    """The model's bracketed copy laid on the real text: [(start, end, [word numbers])]. A stretch
    is looked for after the one before it, so a slip in the copy loses that stretch alone."""
    out, at = [], 0
    for m in SEG.finditer(a):
        text, nums = m.group(1), [int(x) for x in _NUM_RE.findall(m.group(2))]
        i = zh.find(text, at) if text else -1
        if i < 0 or i - at > 40:
            continue
        at = i + len(text)
        if nums:
            out.append((i, at, nums))
    return out


def groups(a, zh, n):
    """What lights together: [{"w": [word indices], "z": [[start, end]]}] (offsets as the browser
    counts them). Stretches rendering the same word are one group ("必须…来讲述"). A word that
    serves two others does not run them together ("ist … überzogen und … vorzutragen": 覆盖着 and
    必须…来讲述 stay two groups, "ist" in both): that is a word found in stretches neither of whose
    words are all among the other's."""
    found = [(i, j, frozenset(k - 1 for k in nums if 1 <= k <= n)) for i, j, nums in links(a, zh)]
    found = [f for f in found if f[2]]
    shared = {w for _, _, x in found for _, _, y in found if not (x <= y or y <= x) for w in x & y}
    gs = []                                           # [words that bind, all words, [spans]]
    for i, j, ws in found:
        own = (ws - shared) or ws                     # (nothing of its own: only its equals join it)
        mine = [g for g in gs if g[0] & own and (ws - shared or g[1] == ws)]
        bind, words, spans = set(own), set(ws), [[i, j]]
        for g in mine:
            bind |= g[0]
            words |= g[1]
            spans += g[2]
        gs = [g for g in gs if g not in mine] + [[bind, words, spans]]
    out = []
    for _, words, spans in sorted(gs, key=lambda g: (min(g[1]), g[2])):
        merged = []
        for i, j in sorted(spans):
            if merged and merged[-1][1] == i:
                merged[-1][1] = j
            else:
                merged.append([i, j])
        out.append({"w": sorted(words), "z": [[_utf16(zh[:i]), _utf16(zh[:j])] for i, j in merged]})
    return out


def lemmas(l, n):
    """"2:lachen 5:Hals" -> {1: "lachen", 4: "Hals"}."""
    return {int(k) - 1: v for k, v in _LEMMA_RE.findall(l) if 1 <= int(k) <= n}
