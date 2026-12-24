#!/usr/bin/env python3
"""The library's own glossary: how its short sentences (a table's heads, a list's items) are translated wherever they stand alone.

web/tables.js finds a table's cells with it, where a dozen of them were translated as one sentence ("Asie petit arbre": 亚洲小型树木), and takes from it the
word for a cell the model left out. Nothing of the translations is changed; the file is made again whenever books are added.

  python3 tools/translation/glossary.py            -> web/data/glossary.json   { "asia": ["亚洲"], ... }  (first the one agreed on, '' if there is none)
"""
import collections
import json
import re
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / 'web/data'
HAN = re.compile(r'[\u4e00-\u9fff]')


def main():
    books = json.loads((DATA / 'books.json').read_text())
    books = books if isinstance(books, list) else books['books']
    seen = collections.defaultdict(collections.Counter)
    for b in books:
        for p in b.get('pages') or []:
            try:
                d = json.loads((DATA / b['id'] / f'p{p:03d}.json').read_text())
            except (OSError, ValueError):
                continue
            if d.get('native') or d.get('external') or d.get('novel') or 'atlas' in b['id']:
                continue
            for s in (s for para in d.get('paras', []) for s in para):
                e = re.sub(r'\s+', ' ', s.get('en') or '').strip(' .:;,*')
                z = (s.get('zh') or '').strip(' 。：；，*.:')
                if not 3 <= len(e) or len(e.split()) > 5 or re.search(r'\d', e) or e.endswith('-') or not HAN.search(z):
                    continue
                if len(z) > min(14, 0.7 * len(e) + 2) or re.search(r'[。？！，；：]', z):
                    continue
                seen[e.lower()][z] += 1
    out = {}
    for e, c in seen.items():
        top = c.most_common(4)
        sure = top[0][1] >= 2 and top[0][1] >= 0.5 * sum(c.values())
        out[e] = ([] if sure else ['']) + [z for z, _ in top]
    (DATA / 'glossary.json').write_text(json.dumps(dict(sorted(out.items())), ensure_ascii=False, separators=(',', ':')))
    print(len(out), 'words,', sum(1 for v in out.values() if v[0]), 'agreed on,', (DATA / 'glossary.json').stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    main()
