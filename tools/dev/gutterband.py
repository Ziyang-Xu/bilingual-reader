#!/usr/bin/env python3
"""The gutter's band at the two ends of a turn (tools/dev/pixguard.mjs ONLY=rest,ends: NOT with hold, which turns the page on before the ends are taken): how far the
leaf, held at its start, differs from the page at rest, and the leaf held at its landing from the page come to, in a band along the spine and, for comparison, in
the strips either side of it.
Usage: python3 tools/dev/gutterband.py DIR [lamp: off|on]
Prints the mean and the 99th percentile of the grey-level difference (0-255) of each pair, in the band (x within BAND px of the spine, y over 30 - 90% of the
window's height) and in two strips of the same size a little further out. The spine is taken at the window's middle.
Exit status 1 when the band is a fault of its own: at the start, a mean over 0.5 (the leaf lies on the page: what differs is shading, not glyphs); at the landing, a
mean over 0.5 that is also over 1.5 x the strips beside it (a landing differs by glyph edges and the page's rim all over the page: only the excess by the spine counts)."""
import os
import sys

import numpy as np
from PIL import Image

d = sys.argv[1]
lamp = sys.argv[2] if len(sys.argv) > 2 else 'off'
BAND = int(os.environ.get('BAND', 60))
LIMIT = float(os.environ.get('BANDMAX', 0.5))
def grey(n):
    return np.asarray(Image.open(f'{d}/{lamp}-{n}.png').convert('L'), dtype=np.float32)
pairs = [('start vs rest', 'end-start', 'rest'), ('landed vs next', 'end-landed', 'end-next')]
bad = 0
for label, a, b in pairs:
    A, B = grey(a), grey(b)
    h, w = A.shape
    s = 2.0                                                                               # (device pixels a css px)
    mid = w // 2
    y0, y1 = int(h * 0.30), int(h * 0.90)
    out, means = [], {}
    for name, x0, x1 in (('gutter', mid - BAND * s, mid + BAND * s), ('left of it', mid - 3 * BAND * s, mid - BAND * s), ('right of it', mid + BAND * s, mid + 3 * BAND * s)):
        x0, x1 = int(x0), int(x1)
        dd = np.abs(A[y0:y1, x0:x1] - B[y0:y1, x0:x1])
        means[name] = dd.mean()
        out.append(f'{name}: mean {dd.mean():6.2f} p99 {np.percentile(dd, 99):5.1f}')
    side = max(means['left of it'], means['right of it'])
    ok = means['gutter'] <= LIMIT if label.startswith('start') else (means['gutter'] <= LIMIT or means['gutter'] <= 1.5 * side)
    bad += not ok
    print(f'{lamp:3s} {label:15s}', '   '.join(out), '  ok' if ok else '  FAIL')
sys.exit(1 if bad else 0)
