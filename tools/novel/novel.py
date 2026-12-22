#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Translate a whole novel sentence by sentence with the Claude Code and Antigravity
subscriptions, and put it into the reader (docs/novel-workflow.md).

    python3 tools/novel/novel.py init BOOK.epub --id NAME --first chapter1.html --last chapter52.html
    python3 tools/novel/novel.py bible NAME                     全书档案（人名、术语、称呼、风格）
    python3 tools/novel/novel.py run NAME --chapters c01-c04    初译 → 程序检查 → 对照审校 → 词对齐
    python3 tools/novel/novel.py align NAME --chapters c01      只补词对齐（悬停德语词亮出译文里对应的字）
    python3 tools/novel/novel.py publish NAME                   排版进阅读器（译完的页才出现）
    python3 tools/novel/novel.py status NAME

Everything is kept under novels/NAME/ (not in git). One file a unit of work: run again after a
stop (quota, crash, Ctrl-C) and only what is missing is done. overrides.json there
({"sentence id": "译文"}) wins over every translation.
"""
import argparse
import concurrent.futures
import fcntl
import functools
import hashlib
import json
import os
import re
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import align    # noqa: E402
import llm      # noqa: E402
import source   # noqa: E402

UNIT_WORDS = 1700
DRAFT_MODEL = "gemini-4-neon-medium"
REVIEW_MODEL, REVIEW_EFFORT = "claude-sonnet-5-5", "high"


# ---------------------------------------------------------------- files
def book_dir(name):
    return os.path.join(ROOT, "novels", name)


def read(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write(path, data, indent=1):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = "%s.%d.tmp" % (path, os.getpid())
    with open(tmp, "w", encoding="utf-8") as f:
        if isinstance(data, str):
            f.write(data)
        else:
            json.dump(data, f, ensure_ascii=False, indent=indent)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def key(*parts):
    return hashlib.sha1(json.dumps(parts, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:16]


LOG_LOCK = threading.Lock()


def say(msg):
    with LOG_LOCK:
        print(time.strftime("%H:%M:%S"), msg, flush=True)


def logged(d, stage, unit, meta):
    with LOG_LOCK:
        with open(os.path.join(d, "calls.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps(dict(meta, stage=stage, unit=unit, at=time.strftime("%F %T")), ensure_ascii=False) + "\n")


# ---------------------------------------------------------------- units
def units(chapter, words=UNIT_WORDS):
    """A chapter in pieces of about `words`, cut between paragraphs."""
    out, cur, n = [], [], 0
    for b in chapter["blocks"]:
        if not b["sents"]:
            continue
        w = len(b["text"].split())
        if cur and n + w > words * 1.15:
            out.append((cur, n))
            cur, n = [], 0
        cur.append(b)
        n += w
    if cur:
        out.append((cur, n))
    if len(out) > 1 and out[-1][1] < words * 0.3:
        tail = out.pop()
        out[-1] = (out[-1][0] + tail[0], out[-1][1] + tail[1])
    return [("%s.%d" % (chapter["id"], i + 1), blocks) for i, (blocks, _) in enumerate(out)]


def sentences(blocks):
    """[{"id", "de", "kind"?, "para"?}] as the models see them."""
    out = []
    for b in blocks:
        for i, s in enumerate(b["sents"]):
            e = {"id": s["id"], "de": source.marked(b, s)}
            if b["kind"] in ("h1", "h2"):
                e["kind"] = "heading"
            elif b["kind"] == "verse":
                e["kind"] = "verse"
            elif i == 0:
                e["new_paragraph"] = True
            out.append(e)
    return out


# ---------------------------------------------------------------- the whole book's file (bible)
PERSON = llm.obj(de=llm.STR, forms=llm.arr(llm.STR), zh=llm.STR, short=llm.arr(llm.STR), who=llm.STR, speech=llm.STR)
ENTRY = llm.obj(de=llm.STR, zh=llm.STR, note=llm.STR)
PART = llm.obj(names=llm.arr(PERSON), places=llm.arr(ENTRY), terms=llm.arr(ENTRY), address=llm.arr(llm.STR),
               notes=llm.arr(llm.STR))
MERGED = llm.obj(names=llm.arr(PERSON), places=llm.arr(ENTRY), terms=llm.arr(ENTRY), address=llm.arr(llm.STR),
                 style=llm.STR, headings=llm.arr(llm.obj(de=llm.STR, zh=llm.STR)))

PART_PROMPT = """你在为长篇小说《%s》(%s) 的中译做准备。下面是全书的一部分原文。通读后整理这一部分里翻译时必须统一的东西：
- names：人物。de 用最完整的原文名；forms 列出原文里的各种叫法（姓、名、绰号、头衔称呼）；zh 是中文定名（有通行中译名的用通行译名）；short 是中文里的简称；who 一句话身份；speech 说话特点（口头禅、口音、外语习惯；没有就留空）。
- places：地名、院内场所、机构。
- terms：反复出现或需要定译的词语（母题词、术语、行话、典故、作者生造词）。
- address：谁对谁用 du / Sie，何时改变。
- notes：叙述声音、文体上要注意的地方，最多 8 条。
只整理本部分实际出现的内容。不要读写任何文件，直接作答。
"""
MERGE_PROMPT = """下面是长篇小说《%s》各部分整理出的档案，以及全书的全部标题。合并成一份全书档案：
- 同一人物、地点、词语只留一条，中文定名前后统一（有通行译名的用通行译名）；
- address 按情节先后归并；
- style：一份 400 字以内的观察：叙述声音、反讽、各人物口吻、反复出现的主题词。不要写如何拆句、调语序或归化，译法另有规定；
- headings：每个标题的中译，按给定顺序、de 原样返回；
- 条目上限：人物 80，地点 30，词语 120，留翻译时真正会用到的。
不要读写任何文件，直接作答。
"""


def pieces(chapters, most=155_000):
    """The text of some chapters in pieces a model reads whole, cut between paragraphs."""
    paras = [b["text"].replace(source.NBSP, " ") for c in chapters for b in c["blocks"] if b["text"]]
    total = sum(len(p) + 2 for p in paras)
    n = -(-total // most)
    out, cur, size = [], [], 0
    for p in paras:
        if cur and (size + len(p) > most or (size >= total / n and len(out) < n - 1)):
            out.append("\n\n".join(cur))
            cur, size = [], 0
        cur.append(p)
        size += len(p) + 2
    out.append("\n\n".join(cur))
    return out


def gather(parts):
    """The pieces' findings put together by name, so the merging call is short enough to be read."""
    def add(table, e, keep):
        k = e["de"].strip().lower()
        have = table.setdefault(k, dict({x: e.get(x, "") for x in keep}, de=e["de"], zh=[], n=0))
        have["n"] += 1
        if e["zh"] and e["zh"] not in have["zh"]:
            have["zh"].append(e["zh"])
        for x in keep:
            have[x] = have[x] or e.get(x, "")
        return have

    names, places, terms, address, notes = {}, {}, {}, [], []
    for p in parts:
        for e in p["names"]:
            have = add(names, e, ("who", "speech"))
            for x in ("forms", "short"):
                have[x] = sorted(set(have.get(x, [])) | set(e[x]))
        for e in p["places"]:
            add(places, e, ("note",))
        for e in p["terms"]:
            add(terms, e, ("note",))
        address += [a for a in p["address"] if a not in address]
        notes += [a for a in p["notes"] if a not in notes]
    most = lambda t: sorted(t.values(), key=lambda e: -e["n"])
    return {"names": most(names), "places": most(places), "terms": most(terms), "address": address, "notes": notes}


def bible(d, book):
    if os.path.exists(os.path.join(d, "bible.json")):
        say("全书档案已有（novels/%s/bible.json），不重做" % os.path.basename(d))
        return
    groups = []
    for c in book["chapters"]:
        k = c["kapitel"]
        if groups and (groups[-1][0] == k or len(groups[-1][1]) == 1 and groups[-1][1][0]["words"] < 1000):
            groups[-1] = (k, groups[-1][1] + [c])
        else:
            groups.append((k, [c]))
    todo = []
    for n, (name, chapters) in enumerate(groups, 1):
        cut = pieces(chapters)
        todo += [("%02d" % n if len(cut) == 1 else "%02d-%d" % (n, i), "%s %d/%d" % (name, i, len(cut)), text)
                 for i, text in enumerate(cut, 1)]

    def part(job):
        unit, label, text = job
        path = os.path.join(d, "units", "bible", unit + ".json")
        have = read(path)
        if have and have["key"] == key(text):
            return have["out"]
        out, meta = llm.gemini(PART_PROMPT % (book["title"], book["author"]) + "\n原文：\n" + text, PART)
        write(path, {"key": key(text), "out": out, "meta": meta})
        logged(d, "bible", unit, meta)
        say("档案 %s（%s，%d 字符）：人物 %d、词语 %d；输入 %d、输出 %d tokens，%ds" % (
            unit, label, len(text), len(out["names"]), len(out["terms"]), meta["in"], meta["out"], meta["secs"]))
        return out

    say("档案：全书分 %d 块来读" % len(todo))
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        parts = list(pool.map(part, todo))
    heads = [b["text"] for c in book["chapters"] for b in c["blocks"] if b["kind"] in ("h1", "h2")]
    found_all = gather(parts)
    say("档案：合并（人物 %d、地点 %d、词语 %d 条待并）" % tuple(len(found_all[k]) for k in ("names", "places", "terms")))
    body = ""
    while True:                                 # (the rarest terms are dropped if it will not fit)
        body = json.dumps(found_all, ensure_ascii=False, separators=(",", ":"))
        if len(body) < 140_000 or not found_all["terms"]:
            break
        del found_all["terms"][-20:]
    out, meta = llm.gemini(MERGE_PROMPT % book["title"] + "\n全部标题：\n" + json.dumps(heads, ensure_ascii=False)
                           + "\n各部分档案（zh 是各部分给过的译名，n 是出现在几个部分）：\n" + body, MERGED)
    logged(d, "bible", "merge", meta)
    write(os.path.join(d, "bible.json"), out)
    md = ["# %s — 全书档案" % book["title"], "", "改 bible.json 会影响此后的翻译；已译的不动。", "", "## 风格", out["style"], "", "## 人物"]
    md += ["- **%s** %s — %s%s" % (p["zh"], p["de"], p["who"], ("；" + p["speech"]) if p["speech"] else "") for p in out["names"]]
    md += ["", "## 地点"] + ["- %s %s %s" % (e["zh"], e["de"], e["note"]) for e in out["places"]]
    md += ["", "## 词语"] + ["- %s %s %s" % (e["zh"], e["de"], e["note"]) for e in out["terms"]]
    md += ["", "## 称呼"] + ["- " + a for a in out["address"]]
    md += ["", "## 标题"] + ["- %s — %s" % (h["de"], h["zh"]) for h in out["headings"]]
    write(os.path.join(d, "bible.md"), "\n".join(md) + "\n")
    say("档案写好：novels/%s/bible.md（人物 %d、词语 %d）" % (os.path.basename(d), len(out["names"]), len(out["terms"])))


@functools.lru_cache(maxsize=4096)
def _found_rx(form):
    return re.compile(r"(?<![^\W\d_])%s(?:s|’s)?(?![^\W\d_])" % re.escape(form))


def found(form, text):
    return bool(form) and form in text and _found_rx(form).search(text) is not None


_PLACE_PARENS_RE = re.compile(r"\s*\(.*?\)")
_PLACE_ZH_SPLIT_RE = re.compile(r"[（）“”/、 ]+")
_CHECK_PARENS_RE = re.compile(r"（[^）]*）")
_CHECK_LATIN_RE = re.compile(r"[A-Za-zÄÖÜäöüß]{3,}")


def bible_for(b, text):
    """The part of the file that concerns this stretch of text."""
    names = [p for p in b["names"] if any(found(f, text) for f in [p["de"]] + p["forms"])]
    ent = [e for e in b["places"] + b["terms"] if found(e["de"], text) or e["de"] in text]
    lines = ["风格：" + b["style"], "人物："]
    lines += ["- %s → %s（%s）%s" % (" / ".join([p["de"]] + [f for f in p["forms"] if f != p["de"]]), p["zh"], p["who"],
                                     (" 说话：" + p["speech"]) if p["speech"] else "") for p in names]
    lines += ["词语与地点："] + ["- %s → %s %s" % (e["de"], e["zh"], e["note"]) for e in ent]
    lines += ["称呼："] + ["- " + a for a in b["address"]]
    return "\n".join(lines)


# ---------------------------------------------------------------- draft, check, review
ITEM = llm.obj(id=llm.STR, zh=llm.STR)
DRAFT_SCHEMA = llm.obj(items=llm.arr(ITEM))
REVIEW_SCHEMA = llm.obj(revisions=llm.arr(llm.obj(id=llm.STR, zh=llm.STR, kind=llm.STR, reason=llm.STR)))

# how to translate: the reader's own choice, kept in novels/NAME/method.md (edit it there)
METHOD = """直译。读者对页看着原文，要能一句一句、一部分一部分地对上。
1. 语序跟原文走：分句、短语、插入语、同位语、状语、后置从句，尽量按原文出现的先后译，不为顺口而前移后挪。只有照原序中文完全不成话时，才做最小的调整。
2. 结构照原文：一个德语句子译成一个中文句子，不拆成几个句号；原文的逗号分句、分号、冒号、破折号、括号在译文里保留在原位置。长句就是长句。
3. 词义照原文：按词的本义译，不换说法、不引申、不解释；比喻和意象照直译出，不换成中文里相当的说法；不用成语和四字套语概括原文的描写。
4. 不增不减：原文没有的语气词、修饰语、口气不加；原文有的词不丢，重复和啰嗦照样重复和啰嗦。
5. 宁可带一点欧化、不那么“地道”；但每句仍要语法成立、意思清楚，不写成逐词对译的病句。
例：
- Er lachte aus vollem Halse, was sie, die ihn sonst nur ernst gesehen hatte, nicht wenig erstaunte.
  要：他放声大笑，这使得她，平时只见过他严肃样子的她，不小地吃了一惊。
  不要：平时只见他板着脸的她，被这阵开怀大笑吓了一跳。
- Es war – man muß es sagen – ein trauriger Tag; denn der Regen hörte nicht auf.
  要：这是——人们必须这么说——一个悲伤的日子；因为雨没有停。
  不要：说实话，那天阴雨连绵，真叫人丧气。
"""
DRAFT_PROMPT = """你是德汉直译的译者，正在翻译%s的长篇小说《%s》。本次给你小说里连续的一段，已逐句编号。

要求：
1. 一个 id 对应一条译文。不合并、不拆分、不遗漏、不增删内容；不加译注，不给备选。
2. 严格按下面的【译法】。
3. 专名、称呼、反复出现的词按「全书档案」。
4. 引号：»…« 译作 “…”，内层 ›…‹ 译作 ‘…’。引号在原文哪一句开、哪一句收，译文就在哪一句开、收；一段话跨几句时，不要给每一句各补一对。
5. 原文的 *词* 表示强调：译文里对应的词语同样用 *…* 括起来。
6. 法语、意大利语、拉丁语等外语一并译成中文（读者在对页能看到原文）。
7. kind 为 heading 的是标题，只译标题；kind 为 verse 的按诗行译。
不要读写任何文件，直接作答。
"""
REVIEW_PROMPT = """你是德汉直译的审校。下面是%s《%s》一段的原文与译稿（逐句编号）。译稿必须符合【译法】（直译）。逐句对照原文检查：
- 误译（语法关系、虚拟式、指代、词义）、漏译、添译；
- 意译：换了说法、引申、解释、换了比喻、用成语套语概括、添了原文没有的口气，一律改回直译；
- 语序：分句或成分无必要地前移后挪，按原文先后改回；
- 结构：一句拆成了几句，或原文的分号、冒号、破折号、括号丢了、挪了位置；
- 中文语法不成立、读不懂的句子；
- 与全书档案不一致；引号与强调标记错位。
只返回确实需要改的句子：id、改好的整句译文 zh、类别 kind（误译/漏译/添译/意译/语序/结构/病句/一致/标记）、一句理由 reason。没有问题的不要返回。不要以“不够地道”“有翻译腔”为理由改动，不要把直译改成意译。zh 的引号和 *强调* 规则与译稿相同。"""


def method(d):
    path = os.path.join(d, "method.md")
    if not os.path.exists(path):
        write(path, METHOD)
    with open(path, encoding="utf-8") as f:
        return "【译法】\n" + f.read().strip()


def quotes(de, z):
    """A speech split over sentences: its marks stay where the original has them. Only the sure
    case is mended: a sentence wrapped in a pair of its own that the original does not have."""
    if len(z) > 2 and z[0] == "“" and z[-1] == "”" and z.count("“") == 1 and z.count("”") == 1 and "›" not in de:
        if "»" not in de:
            z = z[1:]
        if "«" not in de:
            z = z[:-1]
    return z


def place_names(b):
    """[(German forms, accepted Chinese)] of the places in the book's file."""
    out = []
    for e in b.get("places", []):
        # (a name the original quotes, »Platz«, is looked for with its quotes: Platz is a word)
        forms = [_PLACE_PARENS_RE.sub("", f).strip() for f in e["de"].split(" / ")]
        zh = [x for x in _PLACE_ZH_SPLIT_RE.split(e["zh"]) if len(x) > 1]
        out.append(([f for f in forms if len(f) > 4 and (f[0].isupper() or f[0] == "»")], zh))
    return out


def checks(sents, zh, b):
    """What a program can see is wrong; shown to the reviewer and kept in the report."""
    flags = {}
    places = place_names(b)
    person_specs = [
        (p["de"], p["zh"], [x for x in [p["de"]] + p["forms"] if len(x) > 3], [x for x in [p["zh"]] + p["short"] if x])
        for p in b["names"]
    ]
    for s in sents:
        z = zh.get(s["id"], "").strip()
        f = []
        if not z:
            f.append("没有译文")
        else:
            s_de = s["de"]
            de = s_de.replace("*", "")
            bare_z = _CHECK_PARENS_RE.sub("", z) if "（" in z else z
            left = _CHECK_LATIN_RE.findall(bare_z)
            if left:
                f.append("夹着外文：" + " ".join(left[:5]))
            ratio = len(z.replace("*", "")) / max(1, len(de))
            if len(de) > 50 and (ratio < 0.18 or ratio > 0.95):
                f.append("长度可疑（中文/德文 %.2f）" % ratio)
            if s_de.count("*") != z.count("*"):
                f.append("强调标记数目与原文不同")
            for p_de, p_zh, forms, zh_names in person_specs:
                if any(found(x, de) for x in forms):
                    if not any(x in z for x in zh_names):
                        f.append("人名 %s 未见“%s”" % (p_de, p_zh))
            for forms, names in places:
                if names and any(x in de if x[0] == "»" else found(x, de) for x in forms) and not any(x in z for x in names):
                    f.append("地名 %s 档案定译“%s”" % (forms[0], names[0]))
            # (a word quoted anew comes as a pair; a title may take 《》: only a lopsided change counts)
            if z.count("“") + z.count("《") - s_de.count("»") != z.count("”") + z.count("》") - s_de.count("«"):
                f.append("引号的开合与原文这一句不对应")
            # (a literal translation keeps the sentence's build)
            if z.count("。") > 1:
                f.append("一句拆成了几句")
            if s_de.count(";") != z.count("；"):
                f.append("分号与原文不符")
            if s_de.count("(") != z.count("（"):
                f.append("括号与原文不符")
            if s_de.count("–") > z.count("——"):
                f.append("原文的破折号不见了")
        if f:
            flags[s["id"]] = f
    return flags


def draft_unit(d, book, b, unit, blocks, context):
    sents = sentences(blocks)
    ids = [s["id"] for s in sents]
    path = os.path.join(d, "units", "draft", unit + ".json")
    k = key([(s["id"], s["de"]) for s in sents])
    have = read(path)
    if have and have["key"] == k:
        return sents, have["zh"]
    text = " ".join(s["de"] for s in sents) + " " + " ".join(c["de"] for c in context)
    zh, metas = {}, []
    for attempt in range(3):
        todo = [s for s in sents if not zh.get(s["id"], "").strip()]
        if not todo:
            break
        prompt = (DRAFT_PROMPT % (book["author_zh"], book["title_zh"]) + "\n" + method(d) + "\n\n【全书档案】\n" + bible_for(b, text)
                  + ("\n\n【前文，只供衔接，不要重译】\n" + json.dumps(context, ensure_ascii=False) if context else "")
                  + "\n\n【待译】\n" + json.dumps(todo, ensure_ascii=False))
        try:
            out, meta = llm.gemini(prompt, DRAFT_SCHEMA, DRAFT_MODEL)
        except llm.Refused:
            say("  %s：Gemini 拒答，改用 Claude 初译" % unit)
            out, meta = llm.claude("只做翻译。", prompt, DRAFT_SCHEMA, REVIEW_MODEL, "medium")
        except llm.Failed as e:
            say("  %s：%s，再试" % (unit, e))
            time.sleep(20)
            continue
        logged(d, "draft", unit, meta)
        metas.append(meta)
        want = {s["id"] for s in todo}
        zh.update({x["id"]: x["zh"] for x in out["items"] if x["id"] in want and x["zh"].strip()})
    missing = [i for i in ids if not zh.get(i, "").strip()]
    if missing:
        raise llm.Failed("%s 初译缺 %d 句（%s …），重跑即补" % (unit, len(missing), missing[0]))
    write(path, {"key": k, "zh": {i: zh[i] for i in ids}, "meta": metas})
    say("初译 %s：%d 句，%d tokens 出，%ds" % (unit, len(ids), sum(m["out"] for m in metas), sum(m["secs"] for m in metas)))
    return sents, zh


def review_unit(d, book, b, unit, sents, zh):
    path = os.path.join(d, "units", "review", unit + ".json")
    k = key([(s["id"], s["de"], zh[s["id"]]) for s in sents])
    have = read(path)
    if have and have["key"] == k:
        return {r["id"]: r["zh"] for r in have["revisions"]}
    flags = checks(sents, zh, b)

    def ask(part):
        pairs = [dict(s, zh=zh[s["id"]]) for s in part]
        hint = {s["id"]: flags[s["id"]] for s in part if s["id"] in flags}
        prompt = (method(d) + "\n\n【全书档案】\n" + bible_for(b, " ".join(s["de"] for s in part))
                  + ("\n\n【程序检查提示（供参考，不一定是错）】\n" + json.dumps(hint, ensure_ascii=False) if hint else "")
                  + "\n\n【原文与译稿】\n" + json.dumps(pairs, ensure_ascii=False))
        out, meta = llm.claude(REVIEW_PROMPT % (book["author_zh"], book["title_zh"]), prompt, REVIEW_SCHEMA,
                               REVIEW_MODEL, REVIEW_EFFORT)
        logged(d, "review", unit, meta)
        ids = {s["id"] for s in part}
        return [r for r in out["revisions"] if r["id"] in ids and r["zh"].strip() and r["zh"] != zh[r["id"]]], [meta]

    refused = []
    try:
        revisions, metas = ask(sents)
    except llm.Refused:
        say("  %s：审校被安全策略拒绝，分两半再试" % unit)
        revisions, metas = [], []
        for part in (sents[:len(sents) // 2], sents[len(sents) // 2:]):
            try:
                r, m = ask(part)
                revisions += r
                metas += m
            except llm.Refused:
                refused += [s["id"] for s in part]
                say("  %s：有 %d 句未经审校（记在报告里）" % (unit, len(part)))
    write(path, {"key": k, "revisions": revisions, "refused": refused, "flags": flags, "meta": metas})
    say("审校 %s：改 %d / %d 句，$%.2f，Claude 窗口 %s" % (
        unit, len(revisions), len(sents), sum(m["usd"] for m in metas), metas[-1]["windows"] if metas else "-"))
    return {r["id"]: r["zh"] for r in revisions}


def translations(d):
    """Every sentence translated so far: draft, then review, then the user's overrides."""
    zh, reviewed = {}, {}
    for stage in ("draft", "review"):
        folder = os.path.join(d, "units", stage)
        for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
            u = read(os.path.join(folder, name)) if name.endswith(".json") else None
            if not u:
                continue
            if stage == "draft":
                zh.update(u["zh"])
            else:
                reviewed.update({r["id"]: r["zh"] for r in u["revisions"]})
    zh.update(reviewed)
    # a heading reads as the book's file has it, so the page and the contents agree
    heads = {h["de"]: h["zh"] for h in read(os.path.join(d, "bible.json"), {}).get("headings", [])}
    book = read(os.path.join(d, "book.json"), {})
    for c in book.get("chapters", []):
        for b in c["blocks"]:
            if b["kind"] in ("h1", "h2") and b["text"] in heads:
                zh.update({s["id"]: heads[b["text"]] for s in b["sents"] if s["id"] in zh})
    for c in book.get("chapters", []):
        for s in sentences(c["blocks"]):
            if s["id"] in zh:
                zh[s["id"]] = quotes(s["de"], zh[s["id"]])
    zh.update(read(os.path.join(d, "overrides.json"), {}))
    return zh


def chapter_ids(book, spec):
    have = [c["id"] for c in book["chapters"]]
    if not spec or spec == "all":
        return have
    out = []
    for part in spec.split(","):
        a, _, z = part.partition("-")
        out += have[have.index(a):have.index(z or a) + 1]
    return out


def translate_chapter(d, book, b, chapter, review, stop):
    context = []
    for unit, blocks in units(chapter):
        if stop.is_set():
            return
        sents, zh = draft_unit(d, book, b, unit, blocks, context)
        fixed = review_unit(d, book, b, unit, sents, zh) if review else {}
        context = [{"de": s["de"], "zh": fixed.get(s["id"], zh[s["id"]])} for s in sents[-8:]]


def set_aside(d, chapters):
    """Move these chapters' translations out of the way (kept), so they are done again."""
    old = os.path.join(d, "units", "old-" + time.strftime("%m%d-%H%M%S"))
    for stage in ("draft", "review"):
        folder = os.path.join(d, "units", stage)
        for name in os.listdir(folder) if os.path.isdir(folder) else []:
            if name.split(".")[0] in chapters:
                os.makedirs(os.path.join(old, stage), exist_ok=True)
                os.rename(os.path.join(folder, name), os.path.join(old, stage, name))
    if os.path.isdir(old):
        say("原来的译稿移到 %s" % os.path.relpath(old, ROOT))


def shown(d):
    """The translation as the page shows it (emphasis marks taken out): what words are aligned to."""
    import typeset
    return {i: typeset.emphasis(z.strip())[0] for i, z in translations(d).items()}


def align_words(d, book, chapters, workers):
    align.run(d, book, chapters, shown(d), workers, read, write, say, logged)


def run(d, book, chapters, review, workers, words=True):
    b = read(os.path.join(d, "bible.json"))
    if not b:
        sys.exit("还没有全书档案：先运行 bible")
    stop, failed = threading.Event(), []
    todo = [c for c in book["chapters"] if c["id"] in chapters]
    with concurrent.futures.ThreadPoolExecutor(workers) as pool:
        jobs = {pool.submit(translate_chapter, d, book, b, c, review, stop): c for c in todo}
        for j in concurrent.futures.as_completed(jobs):
            try:
                j.result()
            except llm.OutOfQuota as e:
                stop.set()
                failed.append("额度：%s" % e)
            except Exception as e:                       # one chapter's failure leaves the others
                failed.append("%s：%s" % (jobs[j]["id"], e))
    if words and not failed:
        try:
            align_words(d, book, chapters, workers)
        except llm.OutOfQuota as e:
            failed.append("额度：%s" % e)
    report(d, book, chapters)
    if failed:
        for f in failed:
            say(f)
        sys.exit(3)


def report(d, book, chapters):
    zh, b = translations(d), read(os.path.join(d, "bible.json"))
    rows, total, done, flagged = [], 0, 0, {}
    for c in book["chapters"]:
        sents = sentences(c["blocks"])
        n = sum(1 for s in sents if zh.get(s["id"], "").strip())
        total += len(sents)
        done += n
        if n:
            f = checks(sents, zh, b)
            flagged.update(f)
            rows.append({"chapter": c["id"], "title": c["title"], "sentences": len(sents), "translated": n, "flagged": len(f)})
    write(os.path.join(d, "report.json"), {"sentences": total, "translated": done, "chapters": rows, "flags": flagged})
    say("已译 %d / %d 句；程序检查仍有提示的 %d 句（novels/%s/report.json）" % (done, total, len(flagged), os.path.basename(d)))


# ---------------------------------------------------------------- command line
def main():
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description="整本小说逐句翻译")
    sub = ap.add_subparsers(dest="cmd")
    p = sub.add_parser("init")
    p.add_argument("epub")
    for a in ("--id", "--first", "--last", "--title", "--title-zh", "--author", "--author-zh"):
        p.add_argument(a, required=True)
    for c in ("parse", "bible", "status", "publish", "run", "align"):
        p = sub.add_parser(c)
        p.add_argument("name")
        if c in ("run", "align"):
            p.add_argument("--chapters", help="如 c01-c04 或 c05,c07；不给则全书")
            p.add_argument("--workers", type=int, default=3)
        if c == "run":
            p.add_argument("--no-review", action="store_true")
            p.add_argument("--no-align", action="store_true")
            p.add_argument("--redo", action="store_true", help="重译这些章（原译稿留着）")
            p.add_argument("--claude-5h", type=float, default=0.90, help="Claude 5 小时额度用到这个比例就停（默认 0.90）")
            p.add_argument("--claude-week", type=float, default=0.90, help="Claude 周额度用到这个比例就停（默认 0.90）")
        if c == "publish":
            p.add_argument("--web", default=os.path.join(ROOT, "web"), help="阅读器的 web 目录")
    args = ap.parse_args()
    if not args.cmd:
        ap.print_help()
        return
    name = args.id if args.cmd == "init" else args.name
    d = book_dir(name)
    os.makedirs(d, exist_ok=True)
    cfg_path = os.path.join(d, "config.json")
    if args.cmd == "init":
        write(cfg_path, {"id": name, "source": os.path.abspath(args.epub), "first": args.first, "last": args.last,
                         "title": args.title, "title_zh": args.title_zh, "author": args.author, "author_zh": args.author_zh})
    cfg = read(cfg_path)
    if not cfg:
        sys.exit("没有 novels/%s：先运行 init" % name)
    if args.cmd in ("init", "parse"):
        book = dict(cfg, chapters=source.read(cfg["source"], cfg["first"], cfg["last"]))
        write(os.path.join(d, "book.json"), book, indent=None)
        say("%d 章，%d 词，%d 句" % (len(book["chapters"]), sum(c["words"] for c in book["chapters"]),
                                  sum(len(b["sents"]) for c in book["chapters"] for b in c["blocks"])))
        return
    book = read(os.path.join(d, "book.json"))
    lock = open(os.path.join(d, "run.lock"), "w")
    if args.cmd != "status":
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            sys.exit("这本书已有一个任务在跑")
    if args.cmd == "bible":
        try:
            bible(d, book)
        except llm.OutOfQuota as e:
            sys.exit("额度：%s" % e)
    elif args.cmd == "run":
        llm.CLAUDE_MAX.update(five_hour=args.claude_5h, seven_day=args.claude_week)
        if args.redo:
            set_aside(d, chapter_ids(book, args.chapters))
        run(d, book, chapter_ids(book, args.chapters), not args.no_review, args.workers, not args.no_align)
    elif args.cmd == "align":
        try:
            align_words(d, book, chapter_ids(book, args.chapters), args.workers)
        except llm.OutOfQuota as e:
            sys.exit("额度：%s" % e)
    elif args.cmd == "publish":
        import typeset
        typeset.publish(d, book, translations(d), read(os.path.join(d, "bible.json"), {}), args.web, say,
                        align.load(d, book, shown(d)))
    elif args.cmd == "status":
        report(d, book, chapter_ids(book, None))
        say("Gemini 剩余 %s" % llm.gemini_quota())


if __name__ == "__main__":
    main()
