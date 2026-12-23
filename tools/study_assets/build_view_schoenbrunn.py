#!/usr/bin/env python3
"""The view out of the study's window: Schönbrunn from the Gloriette, Vienna behind it.

  python3 tools/study_assets/build_view_schoenbrunn.py [--keep]   (the composite left in cache/view/schoenbrunn.png)

Photograph: Thomas Wolf, www.foto-tw.de, CC BY-SA 3.0 de ("Schloss Schönbrunn Wien 2014", Wikimedia Commons), whole:
seen from the balcony one looks round to the woods on either side.
The ground under the balcony: the orthophoto of Austria's surveying offices, basemap.at, CC BY 4.0, recoloured.
Sky: "Kloofendal 48d Partly Cloudy (Pure Sky)", Greg Zaal, Poly Haven, CC0.
Taken out of it: the visitors, a digger, a van (the gravel and the bed's other half laid over them). The tall arched window
sees far more sky than a photograph has: a real one is laid over it, as it stands in that perspective, down to the haze over the
roofs. Written into web/assets/view: view.jpg, depth.png (R nearness, G sky, B what is lit by night: the palace's
floodlit front; A, turned about, the lamps in its windows and the town's), view.json (outdoor.js). Kept out of git.
"""
import json
import math
import os
import subprocess
import sys
import tempfile
import time

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fetch  # noqa: E402
import view_sides  # noqa: E402

PHOTO = "https://commons.wikimedia.org/wiki/Special:FilePath/Schloss%20Sch%C3%B6nbrunn%20Wien%202014.jpg"
SKY = "https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/kloofendal_48d_partly_cloudy_puresky.jpg"
MID, FULL = 5892, 10347                     # the middle of the photograph the places below are given on, and the whole (its own px)
MW = 2560                                   # the middle, here
W = round(MW * FULL / MID / 16) * 16        # the whole
LAND = 1604                                 # its height
OVER = 1540                                 # sky laid on above it
H = OVER + LAND
K = MW / 2000                                # (places below are given on the middle 2000 wide)
MIDDLE_X = 2228                             # where the middle begins in the whole (its own px)
CRANES = 232                                # the sky laid down to here over the cranes (the middle's px)
SKYLINE, EYE = 230, 400                     # the town's skyline; the row at the level of the reader's eye (a little under it:
#                                             so the gardens come into the window too)
SPAN = .64 * W / MW                                  # how wide the photograph stands (x over y, from the desk)


def got(url, name):
    p = os.path.join(fetch.CACHE, "view", name)
    if not os.path.exists(p):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        fetch.fetch(url, p)
    return p


def blur(a, r):
    """a gaussian of radius r (px) over the first two axes"""
    n = max(1, int(r * 3 + .5))
    k = np.exp(-.5 * (np.arange(-n, n + 1) / r) ** 2).astype(np.float32)
    k /= k.sum()
    for ax in (0, 1):
        q = np.pad(a, [(n, n) if i == ax else (0, 0) for i in range(3)], mode="edge")
        o = np.zeros_like(a, np.float32)
        for i, v in enumerate(k):
            o += v * (q[i:i + a.shape[0]] if ax == 0 else q[:, i:i + a.shape[1]])
        a = o
    return a


def poly(shape, *pts):
    m = Image.new("L", (shape[1], shape[0]))
    for p in pts:
        ImageDraw.Draw(m).polygon([(x * K, y * K) for x, y in p], fill=255)
    return np.asarray(m) > 0


def rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def cleaned(im):
    a = np.asarray(im, np.float32)
    # the van: the same place in the bed across the avenue, turned about
    x0, x1, y0, y1 = [int(v * K) for v in (1244, 1326, 806, 852)]
    ax = int(1000.5 * 2 * K)
    src = a[y0:y1, ax - x1:ax - x0][:, ::-1]
    m = Image.new("L", (x1 - x0, y1 - y0))
    ImageDraw.Draw(m).rectangle([5, 5, x1 - x0 - 6, y1 - y0 - 6], fill=255)
    k = np.asarray(m.filter(ImageFilter.GaussianBlur(2.5)), np.float32)[..., None] / 255
    a[y0:y1, x0:x1] = a[y0:y1, x0:x1] * (1 - k) + src * k
    # those on the gravel: whatever there is not gravel, taken for the gravel about it with its grain
    where = poly(a.shape, [(892, 688), (1106, 688), (1106, 745), (1123, 766), (1147, 842), (1160, 878), (1170, 916), (1128, 924), (1095, 946), (1056, 951),
                           (1040, 971), (990, 973), (986, 1003), (946, 1003), (930, 985), (924, 957), (838, 950), (852, 876), (866, 843), (880, 766), (880, 745), (893, 727)],
                 rect(1060, 687, 1200, 704), rect(118, 830, 141, 864), rect(1364, 687, 1382, 694), rect(1532, 699, 1546, 716), rect(1044, 944, 1090, 966), rect(1096, 932, 1116, 949), rect(1090, 944, 1113, 964),
                 [(1575, 706), (1655, 702), (1694, 742), (1696, 768), (1602, 772)],
                 [(299, 735), (340, 708), (420, 708), (386, 750), (300, 766), (242, 788), (222, 797), (216, 786), (274, 748)])
    lum, sat = a.mean(-1), a.max(-1) - a.min(-1)
    odd = where & ((lum < 183) | (sat > 34))
    odd = np.asarray(Image.fromarray((odd * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9))) > 0
    good = (~odd & (lum > 183) & (sat < 34)).astype(np.float32)[..., None]
    base = blur(a * good, 14) / np.maximum(blur(good, 14), 1e-3)
    grain = a - blur(a, 5)
    gx, gy = int(1040 * K), int(880 * K)          # (a clean stretch of the avenue, its grain laid over and over)
    tile = grain[gy:gy + 26, gx:gx + 90]
    tile = np.concatenate([tile, tile[:, ::-1]], 1)
    tile = np.concatenate([tile, tile[::-1]], 0)
    rep = np.tile(tile, (a.shape[0] // tile.shape[0] + 1, a.shape[1] // tile.shape[1] + 1, 1))[:a.shape[0], :a.shape[1]]
    m = (odd & where).astype(np.float32)[..., None]
    m = blur(m, 1.2)
    return a * (1 - m) + (base + np.clip(rep, -5, 5)) * m


def sky_of():
    """The sky over the town, W wide, down to the skyline."""
    p = np.asarray(Image.open(got(SKY, "kloofendal_48d_puresky.jpg")).convert("RGB"), np.float32)
    ph, pw = p.shape[:2]
    h = OVER + int((SKYLINE + 60) * K)
    y, x = np.mgrid[0:h, 0:W].astype(np.float32)
    s = 1.35 / MW                                 # (a wider field than the land's: smaller, finer clouds)
    a, b = (x - W / 2) * s, (OVER + SKYLINE * K - y) * s + .012
    return graded_sky(p, np.arctan(a), np.arctan2(b, np.sqrt(1 + a * a)), b)


def graded_sky(p, az, el, b):
    """that sky along azimuth and elevation, brought to Vienna's light; b: how high over the roofs"""
    ph, pw = p.shape[:2]
    u = ((.205 + az / (2 * math.pi)) % 1) * pw
    v = np.clip((.5 - el / math.pi) * ph, 0, ph / 2 - 2)
    u0, v0 = np.floor(u).astype(int), np.floor(v).astype(int)
    fu, fv = (u - u0)[..., None], (v - v0)[..., None]
    q = lambda i, j: p[np.clip(v0 + j, 0, ph - 1), (u0 + i) % pw]
    c = (q(0, 0) * (1 - fu) + q(1, 0) * fu) * (1 - fv) + (q(0, 1) * (1 - fu) + q(1, 1) * fu) * fv
    # (the South African blue made a Viennese one: lighter, less violet; the cloud left white)
    c /= 255
    blue = np.clip((c[..., 2] - c[..., 0]) / .35, 0, 1)[..., None]
    c = c * (1 - blue) + (c * [.92, 1.12, 1.0] * .72 + np.array([.20, .28, .36]) * .72) * blue
    # (toward the roofs, the haze the photograph has there)
    t = np.clip(b / .62, 0, 1)[..., None]
    haze = np.exp(-t * 7.5) * .92
    c = c * (1 - haze) + np.array([.775, .835, .905]) * haze
    return np.clip(c, 0, 1) * 255


def middle_at(full):
    """where the middle begins in the whole (px of the whole as it is here): the palace's axis in the middle of both"""
    return round(MIDDLE_X * W / FULL)


def skyline_mask(a):
    """1 where the photograph's own sky is, down each column to the first roof."""
    lum = a.mean(-1)
    sky = (a[..., 2] > a[..., 0] + 6) & (lum > 163)
    sky[int(262 * K):] = False
    # (the cranes by the great church taken out: the sky behind them down to the roofs)
    x0, x1 = int(W * .772), int(W * .884)
    sky[:int(CRANES * K), x0:x1] = True
    run = np.cumprod(sky, 0).astype(np.float32)[..., None]
    run = np.minimum(run, np.asarray(Image.fromarray((run[..., 0] * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)), np.float32)[..., None] / 255)
    return blur(run, .8)


def lit_of(land):
    """What is lit after dark: how strongly the floodlight falls on it, and how bright a lamp behind it (a window, the town's) shows; 0..255."""
    r = np.random.default_rng(1916)
    h, w = land.shape[:2]
    a = land / 255
    lum = a.mean(-1)
    y, x = np.mgrid[0:h, 0:w]
    X, Y = x / K, y / K
    # (the front, floodlit from its foot: its stone and stucco, not the dark of its windows)
    front = (X > 168) & (X < 1834) & (Y > 428) & (Y < 688) & ~((Y < 500) & ((X < 830) | (X > 1168)))
    stucco = np.clip((lum - .42) / .3, 0, 1) * (a[..., 0] >= a[..., 2])
    up = .62 + .38 * np.clip((Y - 470) / 200, 0, 1)
    b = front * stucco * up * 200
    roofrail = (X > 168) & (X < 1834) & (Y > 478) & (Y < 500) & (lum > .6)
    b = np.maximum(b, roofrail * 90)
    # (its light on the gravel before it)
    court = (Y >= 688) & (Y < 790) & (X > 320) & (X < 1680) & (lum > .66)
    b = np.maximum(b, court * 70 * np.clip(1 - (Y - 688) / 100, 0, 1))
    # (windows: the dark openings of the front, each lit or not)
    dark = front & (lum < .40) & (Y > 455)
    seen = np.zeros_like(dark)
    glow = np.zeros((h, w), np.float32)
    ys, xs = np.nonzero(dark)
    for y0, x0 in zip(ys, xs):
        if seen[y0, x0]:
            continue
        st, cells = [(y0, x0)], []
        seen[y0, x0] = True
        while st:
            q = st.pop()
            cells.append(q)
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                n = (q[0] + dy, q[1] + dx)
                if 0 <= n[0] < h and 0 <= n[1] < w and dark[n] and not seen[n]:
                    seen[n] = True
                    st.append(n)
        cy, cx = np.mean([c[0] for c in cells]) / K, np.mean([c[1] for c in cells]) / K
        if not 40 < len(cells) < 1600:
            continue
        hall = 860 < cx < 1140 and 575 < cy < 690
        if hall or r.random() < (.30 if cy < 560 else .42 if cy < 640 else .16):
            for c in cells:
                glow[c] = 1
    # (a window's light spills over its glazing bars)
    glow = np.clip(blur(glow[..., None], 1.1)[..., 0] * 1.7, 0, 1) * 255
    # (the town: a light here and there, thicker toward its middle; the great church's clock and spire dimly lit)
    ys, xs = np.nonzero((lum > .5) & built(lum) & (Y > 232) & (Y < 400) & ~((X > 1650) & (X < 1812) & (Y > 318) & (Y < 385)))
    town = np.zeros((h, w), np.float32)
    for i in chosen(r, ys, xs, (h, w), 1700):
        y0, x0 = ys[i] // 2 * 2, xs[i] // 2 * 2          # (a pixel of the depth's picture, half the size of the view's)
        town[y0:y0 + 2, x0:x0 + 2] = 110 + 145 * r.random() ** 2.5
    glow = np.maximum(glow, town)
    b = np.maximum(b, spill(town))
    museum = (X > 1650) & (X < 1812) & (Y > 322) & (Y < 385) & (lum > .6)
    b = np.maximum(b, museum * 80)
    spire = (X > 1880) & (X < 1914) & (Y > 105) & (Y < 245) & (a[..., 0] > a[..., 2])
    return np.maximum(b, spire * 95), glow


def built(lum):
    """where walls and roofs are: not the pale smooth haze between the furthest of them and the sky"""
    q = lum.astype(np.float32)[..., None]
    return np.sqrt(np.maximum(0, blur(q * q, 2.2 * K) - blur(q, 2.2 * K) ** 2))[..., 0] > .045


def chosen(r, ys, xs, shape, n):
    """n of these places, as many where few of them are as where they crowd (the pale haze under the skyline is no street)"""
    m = np.zeros(shape, np.float32)
    m[ys, xs] = 1
    p = 1 / (blur(m[..., None], 9 * K)[..., 0][ys, xs] + .06)
    return r.choice(len(ys), min(len(ys), n), replace=False, p=p / p.sum())


def spill(town):
    """what the town's lamps throw on the walls and streets about them: how strongly, 0..255"""
    return np.clip(blur(town[..., None], 7 * K)[..., 0] * 9 + blur(town[..., None], 2.2 * K)[..., 0] * 1.6, 0, 120)


def town_of(land):
    """the town's lamps over the whole width: as many to a stretch of it as in the middle"""
    r = np.random.default_rng(1741)
    lum = land.mean(-1) / 255
    glow = np.zeros(lum.shape, np.float32)
    ys, xs = np.nonzero((lum > .5) & built(lum) & (np.arange(lum.shape[0])[:, None] > 238 * K) & (np.arange(lum.shape[0])[:, None] < 400 * K))
    for i in chosen(r, ys, xs, lum.shape, int(1500 * W / MW)):
        y0, x0 = ys[i] // 2 * 2, xs[i] // 2 * 2
        glow[y0:y0 + 2, x0:x0 + 2] = 110 + 145 * r.random() ** 2.5
    return glow


def grounds(land, dst):
    """What lies nearer than the photograph's foot, seen looking down over the balcony's rail: the lawn and the gravel walk under the
    house, from Poly Haven's leafy_grass and gravel_floor_02 (CC0), brought to the photograph's own green and gravel. ground.jpg: the two side by side"""
    lawn = land[-40:, :].reshape(-1, 3).mean(0)
    walk = land[int(870 * K):int(900 * K), W // 2 - 60:W // 2 + 60].reshape(-1, 3).mean(0)
    out = []
    for name, want, k in (("leafy_grass", lawn, .75), ("gravel_floor_02", walk, .55)):
        u = json.loads(fetch_bytes(f"https://api.polyhaven.com/files/{name}"))["Diffuse"]["2k"]["jpg"]["url"]
        a = np.asarray(Image.open(got(u, name + ".jpg")).convert("RGB").resize((1024, 1024), Image.LANCZOS), np.float32)
        lum = a.mean(-1, keepdims=True)
        out.append(want * (1 + (lum / lum.mean() - 1) * k))
    Image.fromarray(np.clip(np.concatenate(out, 1), 0, 255).astype(np.uint8)).save(os.path.join(dst, "ground.jpg"), quality=88)


# ---- the ground under the balcony, as it is: the Gloriette's forecourt, its pool, the head of the great lawn, from the air
ORTHO = "https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/%d/%d/%d.jpeg"   # basemap.at, CC BY 4.0 (Austria's surveying offices)
TILES = {19: (285891, 181857, 9, 6), 20: (571787, 363718, 8, 5)}                                 # (zoom: first x, first y, how many): the park; the forecourt closer
STAND, TURN = (1173, 946), math.radians(19.2)   # where the eye stands over it (px of the first), and which way it looks (east of north: to the palace)
HIGH = 30.0                                  # metres from the eye down to it: from here the lawn begins where the photograph ends
PLAN = (-136.0, -14.0, 272.0, 150.0)         # what is kept of it, metres from under the eye: x, y, wide, deep
PX = 2560 / PLAN[2]


def tiles(z):
    x0, y0, nx, ny = TILES[z]
    im = Image.new("RGB", (nx * 256, ny * 256))
    for i in range(nx):
        for j in range(ny):
            p = os.path.join(fetch.CACHE, "view", "ortho", "%d_%d_%d.jpg" % (z, y0 + j, x0 + i))
            if not os.path.exists(p):
                os.makedirs(os.path.dirname(p), exist_ok=True)
                b = fetch_bytes(ORTHO % (z, y0 + j, x0 + i))
                with open(p, "wb") as f:
                    f.write(b)
                time.sleep(.1)
            im.paste(Image.open(p).convert("RGB"), (i * 256, j * 256))
    return im


def plan(land, dst):
    """plan.jpg: the ground from straight above, turned to look at the palace, x to the right, y away (its first row the furthest), in the
    photograph's own green and gravel; under its gravel the green goes on. form.png: B where gravel and stone lie on it, R how light they are
    (the two laid together only as they are drawn, so that the edge between is as sharp as the screen, however near), G water; its woods
    in the shade under their trees, which stand in woods.webp. woods.png: how high they are (20 m at 255), for build_view_woods.py"""
    far, near = tiles(19), tiles(20)
    im = far.resize((far.width * 2, far.height * 2), Image.BICUBIC)
    at = [(TILES[20][i] - 2 * TILES[19][i]) * 256 for i in (0, 1)]
    m = Image.new("L", near.size, 0)
    ImageDraw.Draw(m).rectangle((40, 40, near.width - 40, near.height - 40), fill=255)
    im.paste(near, tuple(at), m.filter(ImageFilter.GaussianBlur(14)))
    mpp = 156543.0339 * math.cos(math.radians(48.1786)) / 2 ** 20
    w, h = 2560, round(PLAN[3] * PX)
    c, s_, k = math.cos(TURN), math.sin(TURN), 1 / (PX * mpp)
    # (its px to theirs: right is (c, s), away is (s, -c))
    x0, y1 = PLAN[0] / mpp, (PLAN[1] + PLAN[3]) / mpp
    ox, oy = STAND[0] * 2 + x0 * c + y1 * s_, STAND[1] * 2 + x0 * s_ - y1 * c
    a = np.asarray(im.transform((w, h), Image.AFFINE, (c * k, -s_ * k, ox, s_ * k, c * k, oy), Image.BICUBIC), np.float32)
    lum = a.mean(-1)
    sat = a.max(-1) - a.min(-1)
    gravel = np.clip((blur((lum - .9 * sat)[..., None], 1.2)[..., 0] - 88) / 34, 0, 1)
    # the pool: from a place in it, as far as it is one still colour
    flat = Image.fromarray(np.clip(blur(a, 2.2), 0, 255).astype(np.uint8))
    seed = (int((2 - PLAN[0]) * PX), int((PLAN[1] + PLAN[3] - 62) * PX))
    ImageDraw.floodfill(flat, seed, (255, 0, 255), thresh=34)
    f = np.asarray(flat, np.int16)
    pool = ((f[..., 0] == 255) & (f[..., 1] == 0) & (f[..., 2] == 255)).astype(np.float32)
    pool = (blur(pool[..., None], 4)[..., 0] > .5).astype(np.float32)
    # (weed in one corner of it: the two halves are alike, what one has the other has)
    col = np.where(pool.any(0))[0]
    x0, x1 = col[0], col[-1] + 1
    pool[:, x0:x1] = np.maximum(pool[:, x0:x1], pool[:, x0:x1][:, ::-1])
    pool = blur(pool[..., None], 1.2)[..., 0] * (1 - gravel)
    # the trees: the woods on either side (their edges, on the plan 1280 wide), the lanes through them; each crown's sunlit head higher
    # than the shade between
    m = Image.new("L", (1280, h // 2), 0)
    d = ImageDraw.Draw(m)
    d.polygon([(-9, -9), (265, -9), (318, 28), (328, 90), (314, 160), (306, 300), (312, 400), (296, 470), (312, 520), (306, 600), (296, 720), (-9, 720)], fill=255)
    d.polygon([(1289, -9), (1012, -9), (964, 36), (936, 110), (950, 168), (954, 280), (950, 400), (952, 480), (930, 540), (944, 640), (950, 720), (1289, 720)], fill=255)
    d.line([(-9, 176), (240, 412), (312, 492)], fill=0, width=24)
    d.line([(944, 478), (1080, 360), (1250, 205), (1289, 180)], fill=0, width=30)
    wood = np.asarray(m.filter(ImageFilter.GaussianBlur(3.5)).resize((w, h), Image.BILINEAR), np.float32) / 255
    turf = np.clip((blur((a[..., 1] - np.maximum(a[..., 0], a[..., 2]))[..., None], 1.0)[..., 0] - .5) / 2, 0, 1)
    mean = blur(lum[..., None], 40)[..., 0]
    heads = np.clip((blur(lum[..., None], 7)[..., 0] - mean) / (.32 * mean), -1, 1)
    tall = wood * (14 + 3.5 * heads)
    # in the photograph's own colours: its lawn's green, its gravel's
    is_lawn = (wood < .02) & (gravel < .02) & (pool < .02) & (a[..., 1] > a[..., 0] + 4)
    g0, w0 = a[is_lawn].mean(0), a[gravel > .98].mean(0)
    g1, w1 = .5 * land[-40:, :].reshape(-1, 3).mean(0) + .5 * g0 * 1.35, np.float32([214, 206, 190])   # (its gravel is burnt out: a little under it)
    e = np.log(w1 / g1) / np.log(w0 / g0)
    print("ground: lawn", g0.round(), "->", g1.round(), "gravel", w0.round(), "->", w1.round(), "power", e.round(2))
    a = np.clip(g1 * (np.maximum(a, 1) / g0) ** e, 0, 255)
    light = a.mean(-1)
    # (the benches stand on the gravel: a gap in it as narrow as one is theirs, not grass)
    g8 = Image.fromarray((gravel * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(11)).filter(ImageFilter.MinFilter(11))
    gravel = np.maximum(gravel, np.asarray(g8, np.float32) / 255 * (1 - pool) * (1 - turf))
    # (what is green, carried on under the gravel)
    off = np.clip(blur(gravel[..., None], 2.0) * 3, 0, 1)
    pic, have = a * (1 - off), 1 - off
    for r in (3, 10, 40):
        b, m = blur(pic, r), blur(have, r)
        pic, have = pic + (1 - have) * b, have + (1 - have) * m
    green = pic / np.maximum(have, 1e-3)
    # (toward the photograph's foot more and more the very green of its lawn)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dist = np.hypot(xx / PX + PLAN[0], PLAN[1] + PLAN[3] - yy / PX)
    k = np.clip((dist - 45) / 65, 0, 1)[..., None] * (1 - np.clip(wood * 4, 0, 1))[..., None] * (1 - pool)[..., None]
    green = green * (1 + k * (land[-40:, :].reshape(-1, 3).mean(0) / g1 - 1))
    shade = np.clip(blur(wood[..., None], 6) * 1.6 - .3, 0, 1)
    green = green * (1 - .72 * shade)
    gravel = gravel * (1 - .8 * shade[..., 0])
    Image.fromarray(np.clip(green, 0, 255).astype(np.uint8)).filter(ImageFilter.UnsharpMask(1.6, 60, 2)).save(os.path.join(dst, "plan.jpg"), quality=90, subsampling=0)
    form = np.dstack([np.round(light / 6) * 6, pool * 255, gravel * 255])
    Image.fromarray(np.clip(form, 0, 255).astype(np.uint8)).save(os.path.join(dst, "form.png"), optimize=True)
    Image.fromarray(np.clip(tall / 20 * 255, 0, 255).astype(np.uint8)).resize((w // 2, h // 2), Image.BOX).save(os.path.join(dst, "woods.png"))


ROUND = math.radians(47)                     # how much further round than the photograph's edge one can look


def sides(land, pic, dst):
    """The woods and the town on past the photograph's two edges, for whoever looks round from the balcony: sides.jpg, the left side and
    the right, each going outward from its edge on a round horizon (outdoor.js); sides_sky.png: where its sky is, the town's lamps, what they light.
    The town from another photograph, taken from the same place (view_sides.py); the sky is the real one going on."""
    edge = math.atan(.5 * SPAN)
    n = round(ROUND / (math.cos(edge) ** 2 * SPAN) * W)           # as wide as that is, in px of the picture
    wing = int(.235 * W)
    m = skyline_mask(land)[..., 0]
    full = np.zeros((LAND, W))
    full[:m.shape[0]] = m
    left, right = (land[:, :wing], full[:, :wing]), (land[:, W - wing:], full[:, W - wing:])
    flip = lambda q: (q[0][:, ::-1], q[1][:, ::-1])
    p = np.asarray(Image.open(got(SKY, "kloofendal_48d_puresky.jpg")).convert("RGB"), np.float32)
    lap, out, sky, seen = 260, [], [], np.asarray(pic, np.float32)
    for s, order in ((-1, (right, flip(left), flip(right), left, right, flip(left))), (1, (left, flip(right), flip(left), right, left, flip(right)))):
        # (x: outward from `lap` px inside the photograph's edge)
        a = np.zeros((LAND, n + lap, 3), np.float32)
        k = np.zeros((LAND, n + lap), np.float32)
        at = 0
        for i, q in enumerate(order):
            c, g = (q[0][:, ::-1], q[1][:, ::-1]) if s < 0 else q        # (outward: leftward on the left)
            w = min(wing, n + lap - at)
            if w <= 0:
                break
            f = np.ones(w, np.float32)
            if i:
                f[:min(lap, w)] = np.linspace(0, 1, lap)[:w]
                f = f * f * (3 - 2 * f)
            a[:, at:at + w] = a[:, at:at + w] * (1 - f[None, :, None]) + c[:, :w] * f[None, :, None]
            k[:, at:at + w] = k[:, at:at + w] * (1 - f[None]) + g[:, :w] * f[None]
            at += wing - lap
        # (the town and its hills as they are; only the trees low down, which the woods of build_view_woods.py hide, of the photograph's own wings)
        c, g = view_sides.beyond(got(view_sides.TOWN, "delso_panorama.jpg"), land, s, n, blur)
        low = np.clip((np.arange(len(c)) - len(c) + 80) / 80, 0, 1)[:, None].astype(np.float32)
        a[:len(c)] = a[:len(c)] * low[..., None] + c * (1 - low[..., None])
        k[:len(c)] = k[:len(c)] * low + g * (1 - low)
        # the sky going on: from where the picture's own leaves off
        y, x = np.mgrid[0:H, 0:n + lap].astype(np.float32)
        e = (W / 2) * 1.35 / MW
        az = s * (math.atan(e) + (x - lap) * (1.35 / MW) / (1 + e * e))
        el = np.arctan2((OVER + SKYLINE * K - y) * 1.35 / MW + .012, math.sqrt(1 + e * e))
        c = graded_sky(p, az, el, (OVER + SKYLINE * K - y) * 1.35 / MW + .012)
        t = np.ones((H, n + lap), np.float32)
        t[OVER:] = np.clip(k, 0, 1)
        whole = c * t[..., None]
        whole[OVER:] += a * (1 - t[OVER:, :, None])
        # (run into the photograph itself over its last `lap` px)
        f = np.linspace(0, 1, lap, dtype=np.float32)
        f = (f * f * (3 - 2 * f))[None, :, None] * np.ones((H, 1, 1), np.float32)
        edge_ = seen[:, :lap][:, ::-1] if s < 0 else seen[:, W - lap:]
        mixed = edge_ * (1 - f) + whole[:, :lap] * f
        if s < 0:
            seen = seen.copy()
            seen[:, :lap] = mixed[:, ::-1]
        else:
            seen = seen.copy()
            seen[:, W - lap:] = mixed
        out.append(whole[:, lap:])
        sky.append(t[:, lap:])
    size = (2048, round(H * 2048 / n))
    Image.fromarray(np.concatenate([np.asarray(Image.fromarray(np.clip(o, 0, 255).astype(np.uint8)).resize(size, Image.LANCZOS)) for o in out], 1)).save(os.path.join(dst, "sides.jpg"), quality=90)
    masks = []
    for i, t in enumerate(sky):
        lamps = np.zeros((H, n), np.float32)
        r = np.random.default_rng(1850 + i)
        lum = out[i].mean(-1) / 255
        ys, xs = np.nonzero((lum[OVER:OVER + int(400 * K)] > .5) & built(lum[OVER:OVER + int(400 * K)]) & (t[OVER:OVER + int(400 * K)] < .05) & (np.arange(int(400 * K))[:, None] > 150 * K))
        for j in chosen(r, ys, xs, (int(400 * K), n), 700):
            lamps[OVER + ys[j]:OVER + ys[j] + 4, xs[j]:xs[j] + 4] = 60 + 195 * r.random() ** 2.5
        thrown = np.zeros((H, n), np.float32)
        thrown[OVER:] = spill(lamps[OVER:] / 3)
        q = lambda v: np.asarray(Image.fromarray(v.astype(np.uint8)).resize((1024, size[1] // 2), Image.BOX))
        masks.append(np.dstack([q(t * 255), np.clip(q(lamps).astype(np.float32) * 1.8, 0, 255).astype(np.uint8), q(np.clip(thrown, 0, 255))]))
    Image.fromarray(np.concatenate(masks, 1)).save(os.path.join(dst, "sides_sky.png"))
    Image.fromarray(np.clip(seen, 0, 255).astype(np.uint8)).save(os.path.join(dst, "view.jpg"), quality=92, subsampling=0)


def fetch_bytes(url):
    return subprocess.run(["curl", "-sfL", "-m", "60", "-A", "study-assets-fetch/1.0", url], capture_output=True, check=True).stdout


def main():
    whole = Image.open(got(PHOTO, "schoenbrunn_wolf_full.jpg")).convert("RGB").resize((W, LAND), Image.LANCZOS)
    x0 = middle_at(whole)
    land = np.asarray(whole, np.float32).copy()
    raw = land
    land = land.copy()
    land[:, x0:x0 + MW] = cleaned(whole.crop((x0, 0, x0 + MW, LAND)))
    sky = sky_of()
    out = np.zeros((H, W, 3), np.float32)
    out[OVER:] = land
    h = sky.shape[0]
    m = np.ones((h, W, 1), np.float32)
    m[OVER:] = skyline_mask(land)[:h - OVER]
    out[:h] = out[:h] * (1 - m) + sky * m
    pic = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))
    keep = os.path.join(fetch.CACHE, "view", "schoenbrunn.png")
    pic.save(keep)
    dst = os.environ.get("VIEW_OUT") or os.path.join(fetch.ASSETS, "view")
    os.makedirs(dst, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=fetch.CACHE) as tmp:
        subprocess.run([fetch.tool(), fetch.model(), keep, tmp, "--width", str(MW)], check=True, capture_output=True)
        d = np.asarray(Image.open(os.path.join(tmp, "depth.png")).convert("RGB").resize((W // 2, H // 2), Image.BILINEAR)).copy()   # (the network's own is no wider than 1280)
        half = lambda q: q.reshape(H // 2, 2, W // 2, 2).mean((1, 3))
        s = np.zeros((H, W), np.float32)
        s[:h] = m[..., 0]
        d[..., 1] = np.clip(half(s) * 255, 0, 255)             # (the sky as it was laid, not as the network guessed it)
        lit, glow = np.zeros((H, W), np.float32), np.zeros((H, W), np.float32)
        lit[OVER:, x0:x0 + MW], glow[OVER:, x0:x0 + MW] = (np.clip(q, 0, 255) for q in lit_of(land[:, x0:x0 + MW]))
        rest = town_of(land)                                   # (the town goes on to either side, its lights too)
        rest[:, x0:x0 + MW] = 0
        glow[OVER:] = np.maximum(glow[OVER:], rest)
        thrown = spill(rest)
        thrown[:, x0:x0 + MW] = 0
        lit[OVER:] = np.maximum(lit[OVER:], thrown)
        d[..., 2] = half(lit)
        a = 255 - half(glow) * .8                              # (never quite clear: what is clear may lose its colour on the way)
        Image.fromarray(np.dstack([d, a.astype(np.uint8)])).save(os.path.join(tmp, "d.png"))
        pic.save(os.path.join(tmp, "v.jpg"), quality=92, subsampling=0)
        os.replace(os.path.join(tmp, "v.jpg"), os.path.join(dst, "view.jpg"))
        os.replace(os.path.join(tmp, "d.png"), os.path.join(dst, "depth.png"))
    grounds(land, dst)
    plan(land, dst)
    sides(raw, pic, dst)
    meta = {"credit": "Schönbrunn from the Gloriette. Photograph by Thomas Wolf, www.foto-tw.de, CC BY-SA 3.0 de, via Wikimedia Commons, visitors taken out; "
                      "sky by Greg Zaal, Poly Haven, CC0. The ground below: orthophoto, basemap.at, CC BY 4.0." + view_sides.CREDIT,
            "horizon": (OVER + EYE * K) / H, "center": .5, "span": SPAN, "lights": [], "shore": 0, "water": 0, "moon": [.64, .395], "lit": 1,
            "foot": [.30, .971, .30, .024], "footAt": .986, "photo": "view.jpg", "ground": "ground.jpg", "plan": "plan.jpg", "form": "form.png", "planAt": PLAN, "high": HIGH, "sides": "sides.jpg", "sidesSky": "sides_sky.png", "round": ROUND, "depth": "depth.png", "aspect": W / H, "made": int(time.time())}
    # (the woods of build_view_woods.py, if they are there, stay: nothing here changes them)
    for old in (os.path.join(dst, "view.json"), os.path.join(fetch.ASSETS, "view", "view.json")):
        if os.path.exists(old) and os.path.exists(os.path.join(os.path.dirname(old), "woods.webp")):
            was = json.load(open(old, encoding="utf-8"))
            meta.update({k: was[k] for k in ("woods", "woodsAt") if k in was})
            if "woods" in was and "Trees by" in was["credit"]:
                meta["credit"] += was["credit"][was["credit"].index(" Trees by"):]
            break
    with open(os.path.join(dst, "view.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=1, ensure_ascii=False)
    if "--keep" not in sys.argv:
        os.remove(keep)
    print("the view is in web/assets/view (reload the reader)")


if __name__ == "__main__":
    main()
