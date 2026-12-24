#!/usr/bin/env python3
"""The postcard's two pictures (web/postcard.js), from one real card: the Correspondenz-Karte of 1869 as posted in 1870.

Source: https://commons.wikimedia.org/wiki/File:Correspondenz-Karte.jpg (public domain; 2840 x 1968; a CanoScan of a collector's card).
front.jpg: the scan at 12 px a millimetre of a 122 x 85 card, its two postmarks and its print as they are; the address someone wrote on
it in 1870 taken off: the card's own paper laid there, and the dots of its lines where a stroke crossed them copied from beside.
paper.jpg: the back, of the same card's own paper: blocks of the scan where nothing is printed or written, quilted (Efros & Freeman).

  python3 build_postcard.py OUTDIR [SCAN.jpg]      (without SCAN.jpg it is fetched into a new empty folder)
"""
import os, sys, tempfile, urllib.request
import numpy as np
from PIL import Image, ImageFilter

URL = 'https://upload.wikimedia.org/wikipedia/commons/d/df/Correspondenz-Karte.jpg'
W, H = 122 * 12, 85 * 12
B, O = 48, 16                                            # block and overlap, px of the card

def fetch():
    path = os.path.join(tempfile.mkdtemp(prefix='postcard-'), 'scan.jpg')
    req = urllib.request.Request(URL, headers={'User-Agent': 'study-assets-fetch/1.0'})
    with urllib.request.urlopen(req, timeout=90) as r, open(path, 'wb') as f:
        f.write(r.read())
    return path

def clean_blocks(a):
    lum = (a * [.299, .587, .114]).sum(2)
    soft = np.asarray(Image.fromarray(lum.astype(np.uint8)).filter(ImageFilter.GaussianBlur(14)), float)
    paper = np.median(a.reshape(-1, 3), axis=0)
    ink = (lum < soft - 27) | (lum < (paper * [.299, .587, .114]).sum() - 34) | (lum > soft + 30) | (np.abs((a[..., 0] - a[..., 2]) - (paper[0] - paper[2])) > 40)
    ink = np.asarray(Image.fromarray((ink * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))) > 0
    ii = np.pad(ink.astype(np.int64).cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    bad = ii[B:, B:] - ii[:-B, B:] - ii[B:, :-B] + ii[:-B, :-B]
    for limit in range(0, 200, 4):                       # (specks of the paper itself are paper)
        ys, xs = np.nonzero(bad[::2, ::2] <= limit)
        if len(ys) >= 1500: break
    print(f'clean blocks: {len(ys)} (up to {limit} marked px each)')
    out = []
    for y, x in zip(ys * 2, xs * 2):
        p = a[y:y + B, x:x + B]
        p = p - p.mean(axis=(0, 1)) + paper               # (the grain kept, the scan's uneven light left out)
        out += [p, p[:, ::-1], p[::-1], p[::-1, ::-1]]    # (turned about as well: no grain seen again the same way)
    return out, paper

def cut(err):                                            # the least path down an overlap: True where the new block is taken
    cost = err.copy()
    for i in range(1, len(cost)):
        prev = np.pad(cost[i - 1], 1, constant_values=np.inf)
        cost[i] += np.minimum(np.minimum(prev[:-2], prev[1:-1]), prev[2:])
    take = np.zeros(err.shape, bool)
    j = int(np.argmin(cost[-1]))
    for i in range(len(cost) - 1, -1, -1):
        take[i, j:] = True
        if i:
            lo = max(0, j - 1); j = lo + int(np.argmin(cost[i - 1, lo:j + 2]))
    return take

def quilt(blocks, rng):
    step = B - O
    nx, ny = (W - O) // step + 1, (H - O) // step + 1
    out = np.zeros((ny * step + O, nx * step + O, 3))
    used = np.zeros(len(blocks) // 4)
    for j in range(ny):
        for i in range(nx):
            y, x = j * step, i * step
            picks = rng.choice(len(blocks), min(160, len(blocks)), replace=False)
            def miss(k):
                e = 0.
                if i: e += ((blocks[k][:, :O] - out[y:y + B, x:x + O]) ** 2).mean()
                if j: e += ((blocks[k][:O] - out[y:y + O, x:x + B]) ** 2).mean()
                return e + used[k // 4] * 60                  # (a block seen once is not the first choice again)
            k = min(picks, key=miss); used[k // 4] += 1
            p, mask = blocks[k], np.ones((B, B), bool)
            if i: mask[:, :O] &= cut(((p[:, :O] - out[y:y + B, x:x + O]) ** 2).sum(2))
            if j: mask[:O] &= cut(((p[:O] - out[y:y + O, x:x + B]) ** 2).sum(2).T).T
            soft = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.8)), float) / 255
            if not i and not j: soft[:] = 1
            out[y:y + B, x:x + B] = out[y:y + B, x:x + B] * (1 - soft[..., None]) + p * soft[..., None]
    return out[:H, :W]

# ---- the old address taken off
LINES = [(226, 1322, 483), (160, 1322, 613), (160, 686, 827), (795, 1322, 827)]          # the printed lines: from, to, about how far down
LETTERS = [(160, 444, 221, 494), (720, 682, 766, 726)]                                 # An, in
MARKS = [(1150, 392, 1200, 438), (1240, 404, 1279, 446), (1283, 392, 1364, 458)]       # what of the postmark stands among his writing
FRAME = [(422, 452), (788, 836)]                                                         # where two strokes run into the frame's foot
AREA = (120, 392, 1364, 912)                                                             # where he wrote, inside the frame

def blur(a, r):                                          # (a mean over 2 r + 1, twice)
    for _ in range(2):
        for ax in (0, 1):
            p = np.pad(a, [(r + 1, r) if i == ax else (0, 0) for i in range(a.ndim)], mode='edge').cumsum(ax)
            n = p.shape[ax]
            a = (np.take(p, np.arange(2 * r + 1, n), ax) - np.take(p, np.arange(0, n - 2 * r - 1), ax)) / (2 * r + 1)
    return a

def grown(m, k): return np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(k))) > 0

def cleared(card, paper):
    a, lum, warm = card.copy(), (card * [.299, .587, .114]).sum(2), card[..., 0] - card[..., 2]
    base = np.median(lum); dark = lum < base - 22
    brown = dark & (warm > 26)
    x0, y0, x1, y1 = AREA
    keep = np.zeros(lum.shape, bool)                      # the print and the postmarks
    for l, t, r, b in MARKS: keep[t:b, l:r] |= grown(dark & (warm < 24), 5)[t:b, l:r]
    keep[:404, 1080:] = True                              # (the stamp's own foot)
    for l, t, r, b in LETTERS: keep[t:b, l:r] |= grown(dark, 5)[t:b, l:r]
    bands = []
    for l, r, y in LINES:
        xs = np.arange(l, r); mid = np.zeros(len(xs))
        for i, x in enumerate(xs):                        # (where the line runs there: the darkest row of the 60 px about)
            w = (base - lum[y - 9:y + 10, max(l, x - 30):min(r, x + 30)]).clip(0).mean(1)
            mid[i] = y - 9 + np.convolve(w, np.ones(5), 'same').argmax()
        k = np.polyfit(xs, mid, 2); mid = np.polyval(k, xs)
        bands.append((l, r, mid))
        for x, m in zip(xs, mid): keep[int(round(m)) - 4:int(round(m)) + 5, x] = True
    # the dots where a stroke crossed: from the same line, further along
    for l, r, mid in bands:
        n = r - l; strip = np.stack([a[int(round(m)) - 9:int(round(m)) + 10, l + i] for i, m in enumerate(mid)], 1)
        sl = (strip * [.299, .587, .114]).sum(2)
        hit = (sl[1:4] < base - 42).any(0) | (sl[-4:-1] < base - 42).any(0)
        hit = np.convolve(hit, np.ones(7), 'same') > 0
        i = 0
        while i < n:
            if not hit[i]: i += 1; continue
            j = i
            while j < n and hit[j]: j += 1
            p, q, best = max(0, i - 14), min(n, j + 14), None
            for d in range(-n, n):
                if not d or p + d < 0 or q + d > n or hit[i + d:j + d].any() or hit[p + d:q + d].any(): continue
                e = np.abs(strip[:, p:i] - strip[:, p + d:i + d]).sum() + np.abs(strip[:, j:q] - strip[:, j + d:q + d]).sum()
                if best is None or e < best[0]: best = (e, d)
            if best:
                d = best[1]
                for x in range(i, j): m = int(round(mid[x])); a[m - 9:m + 10, l + x] = strip[:, x + d]
            else: print('no clean dots for', l + i, l + j)
            i = j
    # the paper: its grain from the quilted sheet, the scan's own light under it
    free = ~grown(dark, 9)
    light = blur(np.where(free[..., None], card, 0.), 22) / np.maximum(blur(free.astype(float), 22), 1e-3)[..., None]
    have = blur(free.astype(float), 22) > .02
    light = np.where(have[..., None], light, np.median(card[free], axis=0))
    fresh = paper - blur(paper, 22) + blur(light, 8)
    m = np.zeros(lum.shape); m[y0:y1, x0:x1] = 1
    m[keep] = 0
    # (the frame's foot, where two strokes run into it: its own pattern from further along)
    for l, r in FRAME:
        s, at = slice(y1 - 6, 942), {}
        for d in range(-150, 151):
            if any(l + d - 12 < r2 and r + d + 12 > l2 for l2, r2 in FRAME): continue
            at[d] = np.abs(card[s, l - 12:l] - card[s, l + d - 12:l + d]).sum() + np.abs(card[s, r:r + 12] - card[s, r + d:r + d + 12]).sum()
        d = min(at, key=at.get); a[s, l:r] = card[s, l + d:r + d]; m[s, l:r] = 0
    soft = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.6)), float)[..., None] / 255
    soft[keep] *= .35
    return a * (1 - soft) + fresh * soft

def main():
    out = sys.argv[1]
    scan = Image.open(sys.argv[2] if len(sys.argv) > 2 else fetch()).convert('RGB')
    os.makedirs(out, exist_ok=True)
    card = scan.resize((W, H), Image.LANCZOS)
    blocks, _ = clean_blocks(np.asarray(card, float))
    paper = quilt(blocks, np.random.default_rng(1869))
    Image.fromarray(np.clip(paper, 0, 255).astype(np.uint8)).save(os.path.join(out, 'paper.jpg'), quality=91)
    face = cleared(np.asarray(card, float), quilt(blocks, np.random.default_rng(1870)))
    Image.fromarray(np.clip(face, 0, 255).astype(np.uint8)).save(os.path.join(out, 'front.jpg'), quality=91)
    for n in ('front.jpg', 'paper.jpg'):
        print(n, os.path.getsize(os.path.join(out, n)), 'bytes')

main()
