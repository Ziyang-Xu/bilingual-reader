#!/usr/bin/env python3
"""The study's Baroque pieces, from photographs of the real things:

  the balcony   a French balcony grille of wrought iron, about 1700 (Cooper Hewitt 18159287; public domain): off its white
                ground, its bow drawn straight
                -> web/assets/iron/balcony.png
  the lock plate  a Rococo keyhole escutcheon, gilt bronze, 18th century (Metropolitan Museum of Art 07.225.510.373a;
                public domain): off its ground, its keyhole dark, its shadow, and how it swells from the wood
                -> web/assets/iron/escutcheon.png, escutcheon_shadow.png, escutcheon.json
  the rose      a plaster ceiling rose, scrolled acanthus in a ring of sprays (40 Beacon Street, Boston; photograph by
                Frank Cousins, Digital Commonwealth, public domain): its light evened, in the ceiling's own colour
                -> web/assets/iron/rose.jpg
  the picture   Bernardo Bellotto, Vienna seen from the Belvedere, 1758-61 (Kunsthistorisches Museum, Vienna; public domain)
                -> web/assets/paintings/bellotto.jpg

  uv run --with numpy,pillow,scipy build_ironwork.py [DIR]    DIR: where the photographs are kept (cache/ironwork); fetched
"""
import json, os, sys, urllib.parse, urllib.request
import numpy as np
from PIL import Image
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, '../../web/assets')
SRC = {'rose.jpg': 'https://upload.wikimedia.org/wikipedia/commons/1/19/' + urllib.parse.quote('Boston,_40_Beacon_Street,_interior_detail,_ceiling_medallion,_front_parlor,_second_floor,_Daniel_P._Parker_house,_by_Frank_Cousins,_c._1865-1914,_from_the_Digital_Commonwealth_-_commonwealth_2b88s128j.jpg'),
       'escutcheon.jpg': 'https://images.metmuseum.org/CRDImages/es/original/DP278507.jpg',
       'balcony.jpg': 'https://commons.wikimedia.org/wiki/Special:FilePath/' + urllib.parse.quote('Balcony Grille (France), ca. 1700 (CH 18159287).jpg'),
       'bellotto.jpg': 'https://commons.wikimedia.org/wiki/Special:FilePath/' + urllib.parse.quote(
           'Bernardo Bellotto, called Canaletto - Vienna Viewed from the Belvedere Palace - Google Art Project.jpg') + '?width=1920'}
END = (206, 3870)                                         # (the outer faces of the end posts, in the photograph)

def fetch(d):
    os.makedirs(d, exist_ok=True)
    for f, u in SRC.items():
        p = os.path.join(d, f)
        if not os.path.exists(p):
            b = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'study-assets-fetch/1.0'}), timeout=90).read()
            open(p, 'wb').write(b)

def balcony(d):
    a = np.asarray(Image.open(os.path.join(d, 'balcony.jpg')).convert('RGB'), float)
    lum = nd.gaussian_filter(a @ [.3, .59, .11], 1)
    iron = lum < 140
    # The frame is drawn straight by its own edges: the under side of the handrail, the upper side of the foot rail (each
    # column's first gap from outside; where scrollwork touches, left aside), the outer faces of the two end posts.
    xs = np.arange(END[0] + 60, END[1] - 60)
    def gap(col):
        k = np.argmax(col)                                 # (the rail's outer edge, then where it ends)
        return k + np.argmin(col[k:])
    unders = np.array([gap(iron[:, x]) for x in xs], float)
    def rail(col):                                         # (the lowest iron as high as the rail: its shadow lies below it)
        d = np.flatnonzero(np.diff(np.r_[0, col.astype(int), 0])).reshape(-1, 2)
        d = d[(d[:, 1] - d[:, 0] > 55) & (d[:, 1] - d[:, 0] < 85) & (d[:, 0] > 1800)]
        return d[-1, 0] if len(d) else 0
    overs = np.array([rail(iron[:, x]) for x in xs], float)
    def curve(y, near):
        ok = np.abs(y - np.median(y)) < 130
        for k in range(12):
            c = np.polyfit((xs[ok] - 2048) / 2048, y[ok], 4)
            e = y - np.polyval(c, (xs - 2048) / 2048)
            ok = np.abs(e) < max(near, 60 - 6 * k)
        print('edge', ok.mean().round(2), np.polyval(c, [-.9, 0, .9]).round())
        return lambda x: np.polyval(c, (x - 2048) / 2048)
    under, over = curve(unders, 7), curve(overs, 7)
    ys = np.arange(700, 1650)
    left = np.polyfit(ys, [np.argmax(iron[y]) for y in ys], 1)
    right = np.polyfit(ys, [iron.shape[1] - 1 - np.argmax(iron[y, ::-1]) for y in ys], 1)
    clear = np.mean(over(xs) - under(xs))
    R = 56                                                 # (the rails' height, in the photograph)
    W, span = 2048, END[1] - END[0]
    H, r = round(W * (clear + 2 * R) / span), round(W * R / span)
    v = (np.arange(H) + .5) * span / W - R                 # (down from the handrail's under side)
    q = (np.arange(W) + .5) / W
    yy = xx = None
    x = np.repeat((END[0] + q * span)[None], H, 0)
    for _ in range(4):
        t, f = under(x), over(x)
        vv = v[:, None]
        yy = np.where(vv < 0, t + vv, np.where(vv > clear, f + vv - clear, t + (f - t) * vv / clear))
        x = np.polyval(left, yy) + 2 + q[None] * (np.polyval(right, yy) - np.polyval(left, yy) - 4)
    xx = x
    b = np.dstack([nd.map_coordinates(a[..., k], [yy, xx], order=1) for k in range(3)])
    l = b @ [.3, .59, .11]
    m = l < 150
    lab, n = nd.label(~m)                                  # (a glint on the iron is iron)
    size = np.r_[0, nd.sum(np.ones_like(l), lab, np.arange(1, n + 1))]
    m |= (size < 90)[lab] & (lab > 0)
    lab, n = nd.label(m)
    size = np.r_[0, nd.sum(np.ones_like(l), lab, np.arange(1, n + 1))]
    m &= (size > 3000)[lab]
    solid = m.copy()
    solid[:r] = solid[-r:] = True                          # (the rails whole, to their straight edges)
    solid[:, :14] = solid[:, -14:] = True
    alpha = np.clip((nd.gaussian_filter(solid.astype(float), 1.1) - .4) / .5, 0, 1)
    w = nd.binary_erosion(m, iterations=2).astype(float)     # (the white out of the edges)
    ww = nd.gaussian_filter(w, 3)[..., None] + 1e-5
    near = np.dstack([nd.gaussian_filter(b[..., k] * w, 3) for k in range(3)]) / ww
    col = np.where((w > 0)[..., None], b, np.where(ww > .01, near, a[iron].mean(0)))
    os.makedirs(os.path.join(ASSETS, 'iron'), exist_ok=True)
    Image.fromarray(np.dstack([np.clip(col, 0, 255), alpha * 255]).astype(np.uint8), 'RGBA').save(os.path.join(ASSETS, 'iron/balcony.png'), optimize=True)
    print('PANEL', W, H)

def escutcheon(d):
    a = np.asarray(Image.open(os.path.join(d, 'escutcheon.jpg')).convert('RGB'), float)[280:1200, 330:1690]
    lum, warm = a @ [.3, .59, .11], a[..., 0] - a[..., 2]
    m = nd.gaussian_filter(warm, 1) > 30                   # (gold is warm, the ground and the shadow on it grey)
    m |= nd.binary_closing(m, iterations=3) & (lum < 60)
    lab, n = nd.label(m)
    size = nd.sum(np.ones_like(lum), lab, np.arange(1, n + 1))
    m = lab == 1 + np.argmax(size)
    lab, n = nd.label(~m)                                  # what is open in it: the keyhole, the pins' holes, between the leaves
    size = np.r_[0, nd.sum(np.ones_like(lum), lab, np.arange(1, n + 1))]
    m |= (size < 40)[lab] & (lab > 0)
    ys, xs = np.nonzero(m); y0, y1, x0, x1 = ys.min() - 8, ys.max() + 9, xs.min() - 8, xs.max() + 9
    a, m, lab = a[y0:y1, x0:x1], m[y0:y1, x0:x1], lab[y0:y1, x0:x1]
    H, W = m.shape
    key = lab == lab[int(H * .50), int(W * .492)]          # (the keyhole)
    print('ESCUTCHEON', W, H, 'keyhole', key.mean().round(4))
    assert .01 < key.mean() < .05
    w = nd.binary_erosion(m, iterations=2).astype(float)
    ww = nd.gaussian_filter(w, 3)[..., None] + 1e-5
    near = np.dstack([nd.gaussian_filter(a[..., k] * w, 3) for k in range(3)]) / ww
    col = np.where((w > 0)[..., None], a, np.where(ww > .01, near, a[m].mean(0)))
    hole = nd.gaussian_filter(key.astype(float), 1.2)[..., None]
    col = col * (1 - hole) + np.array([13, 8, 5]) * hole
    alpha = np.clip((nd.gaussian_filter((m | nd.binary_dilation(key, iterations=3)).astype(float), 1.1) - .4) / .5, 0, 1)
    out = os.path.join(ASSETS, 'iron')
    size = (W * 2 // 3, H * 2 // 3)
    Image.fromarray(np.dstack([np.clip(col, 0, 255), alpha * 255]).astype(np.uint8), 'RGBA').resize(size, Image.LANCZOS).save(os.path.join(out, 'escutcheon.png'), optimize=True)
    pad = 60                                               # (its shadow: a margin about it, for the blur)
    sh = nd.gaussian_filter(np.pad((m | key).astype(float), pad), 14)
    Image.fromarray(np.dstack([np.zeros(sh.shape + (3,)), np.clip(sh, 0, 1) * 200]).astype(np.uint8), 'RGBA').resize((sh.shape[1] // 4, sh.shape[0] // 4), Image.LANCZOS).save(os.path.join(out, 'escutcheon_shadow.png'), optimize=True)
    # how it swells: from its edge as a cushion does, and a little as its light and shade have it
    e = nd.distance_transform_edt(np.pad(m | key, 1))[1:-1, 1:-1]
    z = np.sqrt(np.clip(e / 60, 0, 1)) * 34
    l = nd.gaussian_filter(np.where(m, a @ [.3, .59, .11], 120), 5)
    z = nd.gaussian_filter(z + np.clip((l - nd.gaussian_filter(l, 40)) * .12, -8, 8) * m, 4)
    NX, NY = 72, round(72 * H / W)
    g = nd.map_coordinates(z, np.meshgrid(np.linspace(0, H - 1, NY + 1), np.linspace(0, W - 1, NX + 1), indexing='ij'), order=1)
    json.dump({'nx': NX, 'ny': NY, 'ratio': round(W / H, 4), 'pad': round(pad / W, 4), 'z': [round(float(v) / W, 4) for v in g.ravel()]}, open(os.path.join(out, 'escutcheon.json'), 'w'))

def rose(d):
    k = 5050 / 1600
    cx, cy, rx, ry = 665 * k, 834 * k, 528 * k, 533 * k      # (its outer ring, in the photograph)
    a = np.asarray(Image.open(os.path.join(d, 'rose.jpg')).convert('L'), float)
    N, M = 1280, 1.1                                       # (to a tenth beyond its ring)
    q = (np.arange(N) + .5) / N * 2 - 1
    X, Y = np.meshgrid(q * M, q * M)
    a = nd.map_coordinates(nd.gaussian_filter(a, 1.0), [cy + Y * ry, cx + X * rx], order=1, mode='nearest')
    a = (a / 255) ** 1.25                                  # (the plate's tones, toward light)
    # the bare plaster's brightness over it, a smooth field: fitted again and again to what is neither lit relief nor shade
    T = np.stack([X ** i * Y ** j for i in range(6) for j in range(6 - i)], -1)[::4, ::4].reshape(-1, 21)
    b = nd.gaussian_filter(a, 3)[::4, ::4].ravel(); flat = nd.generic_gradient_magnitude(nd.gaussian_filter(a, 3), nd.sobel)[::4, ::4].ravel()
    ok = flat < np.percentile(flat, 45)
    for _ in range(10):
        c = np.linalg.lstsq(T[ok], b[ok], rcond=None)[0]; e = b / (T @ c) - 1
        ok = (np.abs(e) < .06) & (flat < np.percentile(flat, 60))
    field = np.stack([X ** i * Y ** j for i in range(6) for j in range(6 - i)], -1) @ c
    r = np.clip(a / field, .12, 1.32)
    r = np.where(r < 1, 1 - (1 - r) * .72, r)                # (its shade filled, as in a lighter room)
    R = np.hypot(X, Y)
    r = 1 + (r - 1) * np.clip((1.085 - R) / .05, 0, 1)       # (gone into the ceiling at its edge)
    r = 1 + (r - 1) * np.clip((R - .085) / .03, 0, 1)        # (and the gas fitting of its middle out: the chandelier hangs there)
    print('ROSE field', field.min().round(2), field.max().round(2), 'bare', ok.mean().round(2))
    im = np.array([172, 160, 136]) * r[..., None]
    Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).save(os.path.join(ASSETS, 'iron/rose.jpg'), quality=90)   # (lit from its left)

def picture(d):
    im = Image.open(os.path.join(d, 'bellotto.jpg')).convert('RGB')
    w, h = im.size
    im.crop((6, 6, w - 6, h - 6)).save(os.path.join(ASSETS, 'paintings/bellotto.jpg'), quality=90)
    j = os.path.join(ASSETS, 'paintings/paintings.json')
    meta = json.load(open(j))
    meta['bellotto'] = 'Bernardo Bellotto, Vienna Viewed from the Belvedere Palace (1758-61). Kunsthistorisches Museum, Vienna. Public domain, via Wikimedia Commons.'
    json.dump(meta, open(j, 'w'), indent=1, ensure_ascii=False)

if __name__ == '__main__':
    d = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '../../cache/ironwork')
    fetch(d); balcony(d); escutcheon(d); rose(d); picture(d)
