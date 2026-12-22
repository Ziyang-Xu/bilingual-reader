#!/usr/bin/env python3
"""Contact sheets of tour.mjs's recording, one per scenario, and the frames that flash (a picture
unlike both those beside it, which are alike). Usage: tour.py OUT"""
import json
import sys

import numpy as np
from PIL import Image, ImageDraw

OUT = sys.argv[1]
times = json.load(open(f'{OUT}/times.json'))
acts = json.load(open(f'{OUT}/acts.json'))
ts = [t for _, t in times]
small = {}


def thumb(i):
    if i not in small:
        small[i] = np.asarray(Image.open(f'{OUT}/{times[i][0]}').convert('L').resize((126, 76)), dtype=np.float32)
    return small[i]


def diff(i, j):
    return float(np.abs(thumb(i) - thumb(j)).mean())


lines = ['# 动画巡检', '', f'帧数 {len(times)}', '']
for k, (name, t0, t1) in enumerate(acts):
    idx = [i for i, t in enumerate(ts) if t0 <= t <= t1]
    before = [i for i, t in enumerate(ts) if t < t0]
    if before:
        idx = [before[-1]] + idx
    if not idx:
        lines.append(f'- {name}：没有任何画面变化')
        continue
    # the frames to show: where the picture changes most, evenly by the change gone by
    moved = [0.0]
    for a, b in zip(idx, idx[1:]):
        moved.append(moved[-1] + diff(a, b) + 0.02)
    pick = sorted({idx[int(np.searchsorted(moved, v))] for v in np.linspace(0, moved[-1], 24)} | {idx[0], idx[-1]})[:24]
    w, h = Image.open(f'{OUT}/{times[idx[0]][0]}').size
    cw, ch = 504, round(504 * h / w)
    sheet = Image.new('RGB', (cw * 4 + 12, (ch + 4) * ((len(pick) + 3) // 4)), (255, 0, 255))
    for n, i in enumerate(pick):
        cell = Image.open(f'{OUT}/{times[i][0]}').convert('RGB').resize((cw, ch))
        d = ImageDraw.Draw(cell)
        d.rectangle([0, 0, 62, 14], fill=(0, 0, 0))
        d.text((3, 2), f'{ts[i] - t0:+.2f}s', fill=(255, 230, 0))
        sheet.paste(cell, ((n % 4) * (cw + 4), (n // 4) * (ch + 4)))
    sheet.save(f'{OUT}/sheet_{k:02d}_{name}.jpg', quality=84)
    flashes = []
    for a, b, c in zip(idx, idx[1:], idx[2:]):
        ab, bc, ac = diff(a, b), diff(b, c), diff(a, c)
        if min(ab, bc) > 6 and ac < 0.35 * min(ab, bc) and ts[c] - ts[a] < 0.4:
            flashes.append((ts[b] - t0, min(ab, bc)))
    note = '；'.join(f'{t:+.2f}s 强度 {v:.0f}' for t, v in flashes[:6])
    lines.append(f'- {name}：{len(idx)} 帧，{t1 - t0:.1f}s' + (f'，**闪帧** {note}' if flashes else ''))

con = open(f'{OUT}/console.txt').read().strip()
lines += ['', '## 控制台', '', '```', con[:6000] or '（无）', '```', '']
open(f'{OUT}/report.md', 'w').write('\n'.join(lines))
print('\n'.join(lines[:60]))
