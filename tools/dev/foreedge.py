#!/usr/bin/env python3
"""The fore-edges through a turn, as tools/bookcheck/analyze.py measures them, on the frames of tools/dev/pixguard.mjs ONLY=edges (the leaf held at 0, .1 ... 1):
the energy (mean absolute difference along the row) of the strip beside each page's outer edge, in six bands, against the same strip at rest before and the page
come to after. Prints the ratio of each frame (median of the bands; the bookcheck fails one under 0.6).
Usage: python3 tools/dev/foreedge.py DIR [lamp: off|on]"""
import glob
import json
import os
import sys

import numpy as np
from PIL import Image

d = sys.argv[1]
lamp = sys.argv[2] if len(sys.argv) > 2 else 'on'
W = float(os.environ.get('W', 1711))
r = json.load(open(f'{d}/{lamp}-rects.json'))
(vl, vt, vr, vb), (rl, rt, rr, rb) = r['pages'][:2]
wl, wr = (r['edges'] + [0, 0])[:2]
print(f'pages {r["pages"][:2]} stack widths {wl:.1f} {wr:.1f}')
def energy(name, box):
    im = Image.open(f'{d}/{lamp}-edge-{name}.png').convert('L'); s = im.width / W
    x0, y0, x1, y1 = [int(round(v * s)) for v in box]
    a = np.asarray(im.crop((x0, y0, x1, y1)), dtype=np.float32)
    g = np.abs(np.diff(a, axis=1)).mean(axis=1)
    return [float(b.mean()) for b in np.array_split(g, 6)]
boxes = {'left': (vl - max(wl, 3), vt + (vb - vt) * .1, vl - .5, vb - (vb - vt) * .1), 'right': (rr + .5, rt + (rb - rt) * .1, rr + max(wr, 3), rb - (rb - rt) * .1)}
for side, box in boxes.items():
    B0, B1 = energy('rest', box), energy('next', box)
    ref = [min(a, b) for a, b in zip(B0, B1)]
    row = []
    for k in range(11):
        E = energy(f'{k:02d}', box)
        row.append(float(np.median([e / max(rf, 1e-3) for e, rf in zip(E, ref)])))
    print(f'{side:5s} strip {box[2] - box[0]:.1f} px wide, energy at rest {np.mean(B0):.2f} next {np.mean(B1):.2f}: ' + ' '.join(f'{v:4.0%}' for v in row))
