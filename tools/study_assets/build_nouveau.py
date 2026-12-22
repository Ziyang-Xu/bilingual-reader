#!/usr/bin/env python3
"""The study's Art Nouveau, from photographs of the real things (Cooper Hewitt, Smithsonian; public domain, by way of
Wikimedia Commons):

  the balcony   Hector Guimard's cast-iron balcony grille, 1909-11 (CH 18794821), cut out of its studio photograph
                -> web/assets/nouveau/guimard.png (its own light kept; straightened, trimmed to its frame)
  the frieze    a tulip frieze by Carey Bros., 1900-15 (CH 18499763), one repeat of it, joined end to end
                -> web/assets/pbr/frieze/diff.jpg, and its entry in pbr.json
  the picture   Gustav Klimt, Schloss Kammer am Attersee III, 1910 (Belvedere, Vienna, 4318; public domain)
                -> web/assets/paintings/klimt.jpg
  the vase      a Favrile glass vase by Louis C. Tiffany, 1893-96 (Metropolitan Museum of Art 96.17.21; public domain):
                its outline measured in the photograph (printed, for chamber.js VASE), its glass laid flat
                -> web/assets/nouveau/vase.jpg
  the fern's pot  a Grueby Faience vase in leaves, about 1900-10 (Metropolitan Museum of Art 1982.49; CC0), the same way
                -> web/assets/nouveau/pot.jpg

  uv run --with numpy,pillow,scipy build_nouveau.py [DIR]    DIR: where the photographs are kept (cache/nouveau); fetched when
"""
import json, os, sys, urllib.parse, urllib.request
import numpy as np
from PIL import Image
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, '../../web/assets')
SRC = {'grille.jpg': 'Balcony Grille (France), 1909–11 (CH 18794821).jpg', 'frieze.jpg': 'Frieze (USA), 1900–15 (CH 18499763).jpg',
       'klimt.jpg': 'Gustav Klimt - Schloss Kammer am Attersee III - 4318 - Österreichische Galerie Belvedere.jpg?width=1920',
       'pot.jpg': 'Vase MET DP358620.jpg'}
VASE = 'https://images.metmuseum.org/CRDImages/ad/original/DT205638.jpg'

def fetch(d):
    os.makedirs(d, exist_ok=True)
    for f, title in [*SRC.items(), ('vase.jpg', VASE)]:
        p = os.path.join(d, f)
        if not os.path.exists(p):
            u = title if title.startswith('http') else 'https://commons.wikimedia.org/wiki/Special:FilePath/' + urllib.parse.quote(title, safe='?=')
            b = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'study-assets-fetch/1.0'}), timeout=60).read()
            open(p, 'wb').write(b)

def step(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)

def grille(d):
    im = Image.open(os.path.join(d, 'grille.jpg')).convert('RGB')
    # (its four corners in the photograph, to a rectangle)
    W, H = 2048, 1204
    im = im.transform((W, H), Image.QUAD, (205, 698, 179, 2256, 2838, 2269, 2822, 697), Image.BICUBIC)
    a = np.asarray(im, float)
    lum = a @ [.3, .59, .11]
    # (the wall is warm, in the deepest shadow too, and smooth; the iron is neutral or cold, and what shines in it is rough.
    # Of each what is sure, and from there out to the line between them)
    warm = nd.gaussian_filter(a[..., 0] - a[..., 2], 2.2)
    slope = nd.gaussian_gradient_magnitude(lum, 1.2)
    rough = nd.maximum_filter(nd.gaussian_filter(slope, 1.5), 3)
    wall = ((warm > 4.2) & (rough < 2.6) & (lum > 44)) | ((lum > 172) & (rough < 4) & (warm > 3))
    iron = (warm < 2.2) & (lum < 120)
    big = lambda m, n: (lambda l, k: np.r_[False, nd.sum(np.ones_like(lum), l, np.arange(1, k + 1)) > n][l])(*nd.label(m))
    # (a smooth warm patch with nothing of the lit wall about it is the iron's own: rust, a reflection)
    lab, n = nd.label(nd.binary_erosion(wall, iterations=1))
    lit = np.r_[False, nd.maximum(nd.gaussian_filter(lum, 1.5), lab, np.arange(1, n + 1)) > 118]
    wall, iron = big(lit[lab], 40), big(iron | (lum < 34), 30)
    seed = np.where(wall, 2, np.where(iron, 1, 0)).astype(np.int16)
    line = np.uint8(np.clip(nd.gaussian_gradient_magnitude(lum, .8) * 3, 0, 255))
    part = nd.watershed_ift(line, seed) == 1
    part = ~big(~big(part, 4000), 60)
    part &= ~(((lum > 168) & (warm > 4) & (rough < 7)) | ((lum > 76) & (warm > 4) & (rough < 5)))        # (what of the lit wall it took along)
    alpha = step(nd.gaussian_filter(big(part, 4000).astype(float), 1.8, mode='nearest'), .34, .9)
    # (specks of shadow on the wall: not joined to the iron)
    lab, n = nd.label(alpha > .4)
    size = nd.sum(np.ones_like(lum), lab, np.arange(1, n + 1))
    keep = np.zeros(n + 1, bool); keep[1:] = size > 4000
    alpha *= nd.binary_dilation(keep[lab], iterations=3)
    # (the wall's grey out of the edges: their colour from the iron beside them)
    w = (alpha > .97).astype(float)
    ww = nd.gaussian_filter(w, 3)[..., None] + 1e-5
    near = np.dstack([nd.gaussian_filter(a[..., k] * w, 3) for k in range(3)]) / ww
    col = np.where((w > 0)[..., None], a, near)
    out = np.dstack([np.clip(col, 0, 255), alpha * 255]).astype(np.uint8)
    os.makedirs(os.path.join(ASSETS, 'nouveau'), exist_ok=True)
    Image.fromarray(out, 'RGBA').save(os.path.join(ASSETS, 'nouveau/guimard.png'), optimize=True)

def frieze(d):
    a = np.asarray(Image.open(os.path.join(d, 'frieze.jpg')).convert('RGB'), float)
    P, Y0, Y1, F = 1918, 108, 1931, 40                      # (one repeat; from the olive line to the wine-red one; the join)
    X0 = 120
    t = a[Y0:Y1, X0:X0 + P + F]
    k = np.linspace(0, 1, F)[None, :, None]
    tile = t[:, :P].copy()
    tile[:, :F] = t[:, P:P + F] * (1 - k) + t[:, :F] * k
    # (the low tulip in the middle: the repeat's axis of symmetry nearest)
    g = nd.gaussian_filter(tile.mean(2), 4)[300:]
    err = [np.abs(np.roll(g, -c + P // 2, 1) - np.roll(g, -c + P // 2, 1)[:, ::-1]).mean() for c in range(0, P, 4)]
    first = int(np.argmin(err)) * 4
    low = lambda c: nd.gaussian_filter(tile[:, :, 1], 6)[260:700, (c - 60) % P if (c - 60) % P < P - 120 else P - 121:][:, :120].mean()
    c = max((first, (first + P // 2) % P), key=low)         # (the pale ground stands over the low one)
    tile = np.roll(tile, P // 2 - c, 1)
    # (printed for a pale room by gaslight: brought down to the olive paper under it)
    m = tile / 255
    grey = (m @ [.3, .59, .11])[..., None]
    m = (grey + (m - grey) * .86) * [.63, .615, .56]
    out = Image.fromarray(np.uint8(np.clip(m * 255, 0, 255))).resize((1536, 1460), Image.LANCZOS)
    p = os.path.join(ASSETS, 'pbr/frieze'); os.makedirs(p, exist_ok=True)
    out.save(os.path.join(p, 'diff.jpg'), quality=92)
    j = os.path.join(ASSETS, 'pbr/pbr.json')
    meta = json.load(open(j))
    meta['frieze'] = {'files': {'diff.jpg': 'frieze/diff.jpg'}, 'credit': 'Carey Bros., tulip frieze, 1900-15: Cooper Hewitt, CH 18499763 (public domain)', 'mm': 610}
    json.dump(meta, open(j, 'w'), indent=1, ensure_ascii=False)

def picture(d):
    im = Image.open(os.path.join(d, 'klimt.jpg')).convert('RGB')
    w, h = im.size
    im = im.crop((8, 8, w - 8, h - 8)).resize((1200, 1200 * (h - 16) // (w - 16)), Image.LANCZOS)
    im.save(os.path.join(ASSETS, 'paintings/klimt.jpg'), quality=90)
    j = os.path.join(ASSETS, 'paintings/paintings.json')
    meta = json.load(open(j))
    meta['klimt'] = 'Gustav Klimt, Schloss Kammer am Attersee III (1910). Belvedere, Vienna. Public domain, via Wikimedia Commons.'
    json.dump(meta, open(j, 'w'), indent=1, ensure_ascii=False)

def turned(d, name, foot=None, lip=18, tail=None, green=False):
    """a vessel's outline and glaze from its photograph: foot, the row (at 1440 wide) its foot stands at; lip, from the far
    edge of its mouth to the near one; tail, its last radii (of its height) where its shadow hides them;
    green: told from the wall and its shadow by its colour alone"""
    im = Image.open(os.path.join(d, name + '.jpg')).convert('RGB')
    im = im.resize((1440, 1440 * im.height // im.width), Image.LANCZOS)
    a = np.asarray(im, float)
    wall = np.linspace(a[:, 60:110].mean(1), a[:, -110:-60].mean(1), a.shape[1], axis=1)
    m = (a.max(2) - a.min(2) > 17) | (np.abs(a - wall).mean(2) > 34)
    if green:
        m = nd.gaussian_filter(a[..., 1] - (a[..., 0] + a[..., 2]) / 2, 2) > 6
    lab, n = nd.label(nd.binary_opening(m, iterations=3))
    m = nd.binary_fill_holes(lab == 1 + np.argmax(nd.sum(m, lab, np.arange(1, n + 1))))
    ys = np.where(m.any(1))[0]
    top, foot = ys[0] + lip, foot or ys[-1] - 22
    L = np.array([np.where(m[y])[0][0] for y in range(top, foot)], float)
    R = np.array([np.where(m[y])[0][-1] for y in range(top, foot)], float)
    mid, r = nd.gaussian_filter1d((L + R) / 2, 25), nd.gaussian_filter1d((R - L) / 2, 3)
    # (its shadow blurs the last of it: the curve carried on to the foot)
    t, n = np.linspace(0, 1, len(r)), len(r)
    if tail:
        r = np.where(t < .86, r, np.interp(t, [.86, .9, .94, .97, 1], [r[int(.86 * n)], *(k * n for k in tail)]))
    r = nd.gaussian_filter1d(r, 5, mode='nearest')
    H, W = 1024, 1024
    out = np.zeros((H, W, 3))
    yy = np.linspace(0, foot - top - 1, H)
    u = np.linspace(-1, 1, W)
    for k in range(3):
        out[..., k] = nd.map_coordinates(a[..., k], [np.repeat((yy + top)[:, None], W, 1), np.interp(yy, np.arange(len(r)), mid)[:, None] + u[None] * .965 * np.interp(yy, np.arange(len(r)), r)[:, None]], order=1)
    os.makedirs(os.path.join(ASSETS, 'nouveau'), exist_ok=True)
    Image.fromarray(np.uint8(np.clip(out, 0, 255))).save(os.path.join(ASSETS, 'nouveau/%s.jpg' % name), quality=92)
    n = len(r)
    pts = [(round(float(r[min(n - 1, int(t * n))]) / n, 4), round(1 - t, 4)) for t in np.r_[np.linspace(0, .9, 28), np.linspace(.92, 1, 9)]]
    print(name.upper(), '(radius, height; of its height):', json.dumps(pts))

if __name__ == '__main__':
    d = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '../../cache/nouveau')
    fetch(d); grille(d); frieze(d); picture(d)
    turned(d, 'vase', foot=1567, tail=(.266, .229, .193, .148))
    turned(d, 'pot', lip=34, green=True)
