# -*- coding: utf-8 -*-
"""Fetch official Nobel Prize archive pages and render clean A5 serif PDF booklets.

Includes: Official Citation, Award Ceremony Speech, Nobel Lecture, Banquet Speech,
and Biographical note — formatted for direct reading in bilingual-reader (native.py).
"""
import html as html_lib
import os
import re
import subprocess
import tempfile
import urllib.request
from html.parser import HTMLParser

try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

from . import CACHE_DIR, DEFAULT_NOBEL_DIR

UA = "BilingualReaderNobelSync/1.0 (local personal library)"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
PAGES_CACHE = os.path.join(CACHE_DIR, "pages")


class _ArticleExtractor(HTMLParser):
    """Extract clean semantic blocks from a nobelprize.org <article> body."""

    KEEP_TAGS = {"h1", "h2", "h3", "h4", "p", "blockquote", "li"}
    SKIP_TAGS = {"nav", "script", "style", "svg", "form", "button", "figure", "figcaption", "iframe", "aside"}
    VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.in_article = False
        self.skip_stack = []
        self.cur_tag = None
        self.cur_buf = []
        self.blocks = []

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        attrs_d = dict(attrs)
        cls = attrs_d.get("class", "")
        if tag == "article":
            self.in_article = True
            return
        if not self.in_article:
            return
        if tag in self.VOID_TAGS:
            if tag == "br" and not self.skip_stack and self.cur_tag:
                self.cur_buf.append("\n")
            return
        if self.skip_stack:
            self.skip_stack.append(tag)
            return
        if tag in self.SKIP_TAGS or any(k in cls for k in ("navigation", "share", "related", "factbox", "media-caption", "breadcrumb", "skip", "copy-link")):
            self.skip_stack.append(tag)
            return
        if tag in self.KEEP_TAGS and not self.cur_tag:
            self.cur_tag = tag
            self.cur_buf = []

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag == "article":
            self.in_article = False
            self.skip_stack.clear()
            return
        if not self.in_article or tag in self.VOID_TAGS:
            return
        if self.skip_stack:
            if tag in self.skip_stack:
                while self.skip_stack and self.skip_stack.pop() != tag:
                    pass
            return
        if tag == self.cur_tag:
            raw = "".join(self.cur_buf)
            lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in raw.splitlines()]
            txt = "\n".join(ln for ln in lines if ln).strip()
            if txt and not _is_boilerplate(txt):
                self.blocks.append((self.cur_tag, txt))
            self.cur_tag = None
            self.cur_buf = []

    def handle_data(self, data):
        if self.in_article and not self.skip_stack and self.cur_tag:
            self.cur_buf.append(data)


def _is_boilerplate(txt):
    low = txt.lower().strip()
    if low in ("english", "french", "german", "swedish", "spanish", "russian", "italian", "norwegian", "polish", "back to top", "korean", "hungarian", "chinese"):
        return True
    if "(pdf)" in low and len(low) < 120 and any(w in low for w in ("english", "swedish", "french", "german", "korean", "hungarian", "chinese")):
        return True
    if low.startswith(("navigate to:", "to cite this section", "mla style:", "share this", "copy link", "photo:", "video:")):
        return True
    if "nobelprize.org. nobel prize outreach" in low:
        return True
    return False


def _fetch_page_html(url, cache_key, refresh=False, keep_cache=False):
    if not url:
        return ""
    cpath = os.path.join(PAGES_CACHE, f"{cache_key}.html")
    if not refresh and os.path.exists(cpath):
        return open(cpath, encoding="utf-8", errors="replace").read()
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=25) as r:
        body = r.read().decode("utf-8", "replace")
    if keep_cache:
        os.makedirs(PAGES_CACHE, exist_ok=True)
        tmp = f"{cpath}.{os.getpid()}.tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(body)
        os.replace(tmp, cpath)
    return body


def extract_article_blocks(page_html):
    if not page_html:
        return []
    p = _ArticleExtractor()
    p.feed(page_html)
    # Trim leading duplicate title / nav residue and trailing citation block
    out = []
    for tag, txt in p.blocks:
        if txt.lower().startswith("from nobel lectures") and len(out) > 2:
            out.append(("p", txt))
            continue
        out.append((tag, txt))
    return out


def _render_blocks_html(blocks):
    parts = []
    seen_first_h1 = False
    for tag, txt in blocks:
        if tag == "h1" and not seen_first_h1:
            seen_first_h1 = True
            continue
        esc = html_lib.escape(txt).replace("\n", "<br>")
        if tag in ("h1", "h2"):
            parts.append(f"<h3>{esc}</h3>")
        elif tag in ("h3", "h4"):
            parts.append(f"<h4>{esc}</h4>")
        elif tag == "blockquote":
            parts.append(f"<blockquote>{esc}</blockquote>")
        elif tag == "li":
            parts.append(f"<p class='li'>• {esc}</p>")
        else:
            parts.append(f"<p>{esc}</p>")
    return "\n".join(parts)


def build_archive_booklet(rec, out_root=DEFAULT_NOBEL_DIR, refresh=False):
    """Fetch official archive texts for one laureate and render an A5 serif PDF booklet."""
    sections = []
    spec = [
        ("ceremony", "Award Ceremony Speech", "颁奖辞", rec.get("ceremony_speech_url", "")),
        ("lecture", "Nobel Lecture", "诺贝尔演讲", rec.get("lecture_url", "")),
        ("speech", "Banquet Speech", "晚宴演讲", rec.get("banquet_speech_url", "")),
        ("bio", "Biographical", "官方生平", rec.get("biographical_url", "")),
    ]
    for key, title_en, title_zh, url in spec:
        if not url:
            continue
        try:
            raw = _fetch_page_html(url, f"{rec['year']}_{rec['file_name']}_{key}", refresh=refresh)
            blocks = extract_article_blocks(raw)
            if blocks:
                sections.append((title_en, title_zh, url, _render_blocks_html(blocks)))
        except Exception:
            continue

    doc_title = f"{rec['year']} {rec['name_en']} — Nobel Archive"
    doc_title_zh = f"{rec['year']} {rec['name_zh']}：诺贝尔官方档案"

    toc_html = "\n".join(
        f"<li><span class='toc-en'>{html_lib.escape(en)}</span> <span class='toc-zh'>{html_lib.escape(zh)}</span></li>"
        for en, zh, _, _ in sections
    )
    sec_html = []
    for en, zh, url, body in sections:
        sec_html.append(f"""
        <section class="chapter">
          <div class="ch-head">
            <div class="ch-kicker">{html_lib.escape(zh)}</div>
            <h2>{html_lib.escape(en)}</h2>
            <div class="ch-src">{html_lib.escape(url)}</div>
          </div>
          {body}
        </section>
        """)

    html_doc = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{html_lib.escape(doc_title)}</title>
<style>
@page {{
  size: 148mm 210mm;
  margin: 18mm 16mm 18mm 18mm;
}}
body {{
  font-family: Georgia, "Times New Roman", "Songti SC", "Noto Serif CJK SC", serif;
  font-size: 9.6pt;
  line-height: 1.56;
  color: #1f1b16;
  margin: 0;
  text-align: justify;
  hyphens: auto;
}}
.cover {{
  page-break-after: always;
  padding-top: 18mm;
  text-align: center;
}}
.cover .series {{
  font-size: 8.5pt;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #6b5d4d;
  margin-bottom: 10mm;
}}
.cover .year {{
  font-size: 24pt;
  font-weight: normal;
  color: #7a2e2e;
  margin-bottom: 4mm;
}}
.cover h1 {{
  font-size: 20pt;
  line-height: 1.25;
  margin: 0 0 3mm 0;
  font-weight: normal;
}}
.cover .zh {{
  font-size: 13pt;
  color: #4a4035;
  margin-bottom: 2mm;
}}
.cover .meta {{
  font-size: 9pt;
  color: #6b5d4d;
  margin-bottom: 10mm;
}}
.cover .rule {{
  width: 36mm;
  height: 0.6pt;
  background: #9a876f;
  margin: 0 auto 8mm auto;
}}
.cover .citation {{
  font-style: italic;
  font-size: 10.2pt;
  line-height: 1.55;
  max-width: 96mm;
  margin: 0 auto 12mm auto;
  color: #2c241b;
}}
.cover .toc {{
  text-align: left;
  max-width: 88mm;
  margin: 0 auto;
  border-top: 0.5pt solid #c8baa6;
  padding-top: 5mm;
}}
.cover .toc-title {{
  font-size: 8pt;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #6b5d4d;
  margin-bottom: 3mm;
}}
.cover .toc ol {{
  margin: 0;
  padding-left: 5mm;
  font-size: 9pt;
}}
.cover .toc li {{ margin-bottom: 1.8mm; }}
.cover .toc-zh {{ color: #6b5d4d; font-size: 8.4pt; margin-left: 2mm; }}
.cover .colophon {{
  margin-top: 14mm;
  font-size: 7.5pt;
  color: #7c6f60;
  line-height: 1.45;
}}
.chapter {{
  page-break-before: always;
}}
.ch-head {{
  margin-bottom: 6mm;
  border-bottom: 0.6pt solid #c8baa6;
  padding-bottom: 3mm;
}}
.ch-kicker {{
  font-size: 8.5pt;
  color: #7a2e2e;
  letter-spacing: 0.08em;
}}
.ch-head h2 {{
  font-size: 14.5pt;
  font-weight: normal;
  margin: 1mm 0 1.5mm 0;
  text-align: left;
}}
.ch-src {{
  font-size: 7.2pt;
  color: #7c6f60;
  word-break: break-all;
  text-align: left;
}}
h3 {{
  font-size: 11pt;
  margin: 5mm 0 2mm 0;
  text-align: left;
  page-break-after: avoid;
}}
h4 {{
  font-size: 10pt;
  font-style: italic;
  margin: 4mm 0 1.5mm 0;
  text-align: left;
  page-break-after: avoid;
}}
p {{
  margin: 0 0 2.6mm 0;
  text-indent: 1.4em;
}}
.ch-head + p, h3 + p, h4 + p {{ text-indent: 0; }}
p.li {{ text-indent: 0; padding-left: 1em; }}
blockquote {{
  margin: 3mm 6mm;
  font-style: italic;
  color: #362f27;
}}
</style>
</head>
<body>
  <div class="cover">
    <div class="series">The Nobel Prize in Literature · Official Archive</div>
    <div class="year">{rec['year']}</div>
    <h1>{html_lib.escape(rec['name_en'])}</h1>
    <div class="zh">{html_lib.escape(rec['name_zh'])}</div>
    <div class="meta">{html_lib.escape(rec['country'])} · {html_lib.escape(rec['lifespan'])} · {html_lib.escape(rec['lang_iso'])}</div>
    <div class="rule"></div>
    <div class="citation">“{html_lib.escape(rec['motivation'])}”</div>
    <div class="toc">
      <div class="toc-title">Contents · 档案目录</div>
      <ol>{toc_html}</ol>
    </div>
    <div class="colophon">
      Source: NobelPrize.org ({html_lib.escape(rec['facts_url'])})<br>
      Compiled for personal offline reading in Bilingual Reader. Original texts © The Nobel Foundation / respective authors.
    </div>
  </div>
  {"".join(sec_html)}
</body>
</html>"""

    dest_dir = os.path.join(out_root, rec["folder_slug"])
    os.makedirs(dest_dir, exist_ok=True)
    pdf_name = f"{rec['year']}_{rec['file_name']}_Nobel_Archive.pdf"
    out_pdf = os.path.join(dest_dir, pdf_name)
    tmp_pdf = f"{out_pdf}.{os.getpid()}.tmp.pdf"

    with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False, encoding="utf-8") as tf:
        tf.write(html_doc)
        html_path = tf.name

    try:
        cmd = [
            CHROME,
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--no-default-browser-check",
            "--print-to-pdf-no-header",
            f"--print-to-pdf={tmp_pdf}",
            f"file://{html_path}",
        ]
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if r.returncode != 0 or not os.path.exists(tmp_pdf) or os.path.getsize(tmp_pdf) < 2000:
            raise RuntimeError(f"Chrome print-to-pdf failed (rc={r.returncode}): {r.stderr[:300]}")
        os.replace(tmp_pdf, out_pdf)
    finally:
        for p in (html_path, tmp_pdf):
            if os.path.exists(p):
                try:
                    os.remove(p)
                except OSError:
                    pass

    return {
        "laureate_id": rec["laureate_id"],
        "pdf_path": out_pdf,
        "sections": len(sections),
        "title_en": doc_title,
        "title_zh": doc_title_zh,
    }
