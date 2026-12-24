#!/usr/bin/env python3
"""The study's walnut from veneer scans of true size (Poly Haven, CC0, 1 m x 1 m each; ours is kept out of git).

  walnut/       european_walnut_veneer_04: plain straight grain, for stiles, rails, mouldings and the cases
  walnut_fine/  walnut_veneer_02: figured, for panels and the bands about the desk's top
  walnut_top/   smoked_walnut_veneer: the flowing figure of European walnut, one leaf of it 310 mm wide and 1 m long, for the desk's
                top: laid front to back and matched as an open book is (book.js, tableFS)
  oak/          oak_veneer_02: a piece 250 mm wide, from the scan at 4k, for the small box of cards (cardbox.js)

All run their grain across the picture. The scans are raw sheets, pale and flat; polish wets them: every channel is
stretched about its own slow mean (so a board's figure stays and its blotches do not) and set to the depth of oiled walnut.
The page gives them their tone (pbr.js, pbrCanvas).

  build_walnut.py SRC_DIR [KEY …]     SRC_DIR: <name>_{diff,rough,nor_gl}.jpg at 2k; missing ones are downloaded there
"""
import json, os, subprocess, sys
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../web/assets/pbr')
WOODS = {'walnut': ('european_walnut_veneer_04', .17, 2048), 'walnut_fine': ('walnut_veneer_02', .24, 2048), 'walnut_top': ('smoked_walnut_veneer', .2, 2048), 'oak': ('oak_veneer_02', .14, 2048)}
PIECE = {'oak': (.4, .3)}                                     # (from where, across and down, of the sheet a square 250 mm wide is cut: only its colours are kept)
BAND = {'walnut_top': (.03, .34)}                             # (of the sheet's width, the leaf cut from it: only its colours are kept)

def slow(a, r):
    """a blurred by r px, wrapping (three box passes by running sums)"""
    for ax in (0, 1):
        for _ in range(3):
            p = np.concatenate([np.take(a, range(-r, 0), ax), a, np.take(a, range(0, r + 1), ax)], ax)
            s = np.cumsum(p, ax, dtype=np.float64)
            n = a.shape[ax]
            a = (np.take(s, range(2 * r, 2 * r + n), ax) - np.take(s, range(0, n), ax) + np.take(p, range(0, n), ax)) / (2 * r + 1)
    return a

def main(src, only=None):
    os.makedirs(src, exist_ok=True)
    meta = json.load(open(os.path.join(OUT, 'pbr.json')))
    for key, (name, spread, size) in WOODS.items():
        if only and key not in only: continue
        k = '4k' if key in PIECE else '2k'
        for t in ('diff',) if key in BAND or key in PIECE else ('diff', 'rough', 'nor_gl'):
            f = os.path.join(src, f'{name}_{t}.jpg')
            if not os.path.exists(f):
                subprocess.run(['curl', '-sf', '-m', '120', '-o', f, f'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/{k}/{name}/{name}_{t}_{k}.jpg'], check=True)
        im = Image.open(os.path.join(src, f'{name}_diff.jpg')).convert('RGB')
        if key in PIECE:                                             # (half a metre about it, at its own fineness)
            x, y = (round(c * im.width) for c in PIECE[key]); im = im.crop((x, y, x + im.width // 2, y + im.width // 2))
        a = np.asarray(im.resize((size, size), Image.LANCZOS)).astype(np.float64)
        mean = a.mean((0, 1))
        k = a / (.55 * slow(a, size // 6) + .45 * mean)
        lum = k @ [.3, .59, .11]
        g = spread / max(lum.std(), 1e-6)
        k = np.clip(k, .05, 4) ** g                                  # (dark pores darker, pale streaks only a little paler)
        k /= k.mean((0, 1))
        out = np.clip(np.array([118, 80, 54]) * k, 0, 255).astype(np.uint8)
        d = os.path.join(OUT, key); os.makedirs(d, exist_ok=True)
        if key in PIECE:
            n = size // 2
            Image.fromarray(out[n // 2:n // 2 + n, n // 2:n // 2 + n]).save(os.path.join(d, 'diff.jpg'), quality=92)
            meta[key] = {'files': {'diff.jpg': f'{key}/diff.jpg'}, 'credit': f'Poly Haven: {name} (CC0)', 'mm': 250}
            print(key, name, n); continue
        if key in BAND:
            out = out[round(BAND[key][0] * size):round(BAND[key][1] * size)]
            Image.fromarray(out).save(os.path.join(d, 'diff.jpg'), quality=92)
            meta[key] = {'files': {'diff.jpg': f'{key}/diff.jpg'}, 'credit': f'Poly Haven: {name} (CC0)', 'mm': 1000}
            print(key, name, out.shape); continue
        Image.fromarray(out).save(os.path.join(d, 'diff.jpg'), quality=90)
        for t, o in (('rough', 'rough.jpg'), ('nor_gl', 'nor.jpg')):
            Image.open(os.path.join(src, f'{name}_{t}.jpg')).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(os.path.join(d, o), quality=88)
        meta[key] = {'files': {f: f'{key}/{f}' for f in ('diff.jpg', 'nor.jpg', 'rough.jpg')}, 'credit': f'Poly Haven: {name} (CC0)', 'mm': 1000}
        print(key, name, 'spread', round(lum.std(), 4), '->', spread)
    json.dump(meta, open(os.path.join(OUT, 'pbr.json'), 'w'), indent=1)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
