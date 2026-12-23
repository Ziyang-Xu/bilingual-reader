"""Vienna on past the two edges of the view's photograph, for whoever looks round from the balcony (build_view_schoenbrunn.py): the town and
its hills from another photograph taken from the same place, by Diego Delso (delso.photo, CC BY-SA 4.0, via Wikimedia Commons), one roof
running on into the next; that one was taken in February, so its bare trees stand behind the first photograph's own in leaf. Past what it
holds the crowns rise, and over them its far roofs and hills go on once more, without their towers."""
import os

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
TOWN = "https://upload.wikimedia.org/wikipedia/commons/f/fd/Palacio_de_Sch%C3%B6nbrunn%2C_Viena%2C_Austria%2C_2020-02-02%2C_DD_29-36_PAN.jpg"
CREDIT = " To its sides: photograph by Diego Delso, delso.photo, CC BY-SA 4.0, via Wikimedia Commons."
W, LAND = 4496, 1604                          # the photograph these places are measured on (build_view_schoenbrunn.py's own)
# where the second lies on the first, side by side: a point of the first, the same in the second, how much smaller the second is laid (reg.: by their edges)
LAID = {-1: ((20, 300), (7525, 1597), .4946), 1: ((3680, 300), (15068, 1603), .4994)}
HOLDS = {-1: 2640, 1: 2130}                   # how far past the edge it can be used: then a tree stands before it
LAP = 260


def shifted(a, dy, dx, fill):
    o = np.full_like(a, fill)
    h, w = a.shape
    o[max(0, dy):h + min(0, dy), max(0, dx):w + min(0, dx)] = a[max(0, -dy):h - max(0, dy), max(0, -dx):w - max(0, dx)]
    return o


def opened(m, n, ax):
    """what of a mask is at least n px long along an axis"""
    a = m.copy()
    for i in range(1, n):
        a &= shifted(m, -i if ax == 0 else 0, -i if ax else 0, False)
    b = a.copy()
    for i in range(1, n):
        b |= shifted(a, i if ax == 0 else 0, i if ax else 0, False)
    return b


def laid(path, s, n, y0, y1):
    """the second photograph on the first's scale: outward from LAP px inside its edge, rows y0..y1"""
    (x, y), (px, py), k = LAID[s]
    im = Image.open(path).convert("RGB")
    a = W - LAP if s > 0 else -n
    b = a + n + LAP
    box = [round(px + (a - x) / k), round(py + (y0 - y) / k), round(px + (b - x) / k), round(py + (y1 - y) / k)]
    part = Image.new("RGB", (box[2] - box[0], box[3] - box[1]))
    part.paste(im, (-box[0], -box[1]))
    o = np.asarray(part.resize((n + LAP, y1 - y0), Image.LANCZOS), np.float32)
    return o if s > 0 else o[:, ::-1]


def matched(a, part, ref):
    """a, with the tones of `part` of it brought to those of `ref` (the same walls and roofs in the first photograph)"""
    q = np.linspace(0, 100, 33)
    o = np.empty_like(a)
    for c in range(3):
        x, y = np.percentile(part[..., c], q), np.percentile(ref[..., c], q)
        x = np.maximum.accumulate(x + np.arange(33) * 1e-3)
        o[..., c] = np.interp(a[..., c], x, y)
    return o


def sky_of(a, blur, keep):
    """1 where the sky is, from the top down to the first roof or hill; what is as thin as a crane left out, but for what stands at `keep` (x0, x1)"""
    lum = a.mean(-1)
    q = lum[..., None]
    rough = np.sqrt(np.maximum(0, blur(q * q, 1.6) - blur(q, 1.6) ** 2))[..., 0]
    there = (rough > 5.5) | (lum < 128)
    solid = opened(opened(there, 19, 0), 17, 1)
    for x0, x1 in keep:
        solid[:, x0:x1] |= opened(there, 7, 0)[:, x0:x1]
    run = np.cumprod(~solid, 0).astype(bool)
    # (what was called rough reaches a few px into the sky about it: back to where its colour is no more the sky's)
    n = run.sum(0)
    x = np.arange(a.shape[1])
    ref = np.stack([a[np.clip(n - k, 0, None), x] for k in range(9, 21)]).mean(0)
    ref = blur(np.repeat(ref[None], 3, 0), 12)[1]
    for k in range(14):
        y = np.minimum(n, a.shape[0] - 1)
        like = np.abs(a[y, x] - ref).mean(-1) < 13
        run[y[like], x[like]] = True
        n = n + like
    return blur(run.astype(np.float32)[..., None], .7)[..., 0]


def tidied(wolf):
    """the wood without what is no tree in it: lamp posts, a corner of the sports hall"""
    a = wolf.copy()
    q = a[430:640, 3460:4410]
    lum, dull = q.mean(-1), q[..., 1] - q[..., 2] < .14 * q.mean(-1)
    odd = (dull & (lum > 88)) | (lum > 150)
    for i in range(1, 4):                     # (and a little about it)
        odd = odd | shifted(odd, i, 0, False) | shifted(odd, -i, 0, False) | shifted(odd, 0, i, False) | shifted(odd, 0, -i, False)
    odd[:60] = False                          # (but not over the tops: there it is the town, and stays clear)
    q[odd] = np.roll(q, (0, 71), (0, 1))[odd] * .9
    return a


def crowns(wolf, x0, x1, y0, y1, blur, bare=False):
    """a stand of trees cut out of the first photograph: its picture and how much of each pixel is tree, clear over its tops"""
    a = wolf[y0:y1, x0:x1]
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    lum = a.mean(-1)
    leaf = ((g - b > np.maximum(9, .17 * lum)) & (g > r - 2)) | (lum < 52)
    m = blur(leaf.astype(np.float32)[..., None], 3.5)[..., 0]
    # (from the foot up, as far as it is trees all the way)
    run = np.cumprod((m > .42)[::-1], 0)[::-1].astype(np.float32)
    if bare:                                  # (nothing pale among the tops: a corner of the sports hall)
        odd = (g - b < .16 * lum) & (lum > 80)
        for i in range(1, 4):
            odd = odd | shifted(odd, i, 0, False) | shifted(odd, -i, 0, False) | shifted(odd, 0, i, False) | shifted(odd, 0, -i, False)
        run = run * ~odd
    top = blur(run[..., None], 1.0)[..., 0]
    return a, np.clip(top * 1.25 - .1, 0, 1) * np.clip(blur(leaf.astype(np.float32)[..., None], .7)[..., 0] * 1.8 + np.clip((np.arange(y1 - y0)[:, None] - run.argmax(0)[None]) / 14, 0, 1), 0, 1)


def planted(out, cover, stand, at, top, scale, flip, light, side=60):
    """a stand laid into out: its left edge at `at`, its highest crown at row `top`"""
    a, m = stand
    if flip:
        a, m = a[:, ::-1], m[:, ::-1]
    size = (round(a.shape[1] * scale), round(a.shape[0] * scale))
    if scale != 1:
        a = np.asarray(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).resize(size, Image.LANCZOS), np.float32)
        m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).resize(size, Image.BILINEAR), np.float32) / 255
    first = int(np.nonzero(m.max(1) > .5)[0][0])
    y = top - first
    # (run into its neighbours at the sides)
    w = a.shape[1]
    f = np.clip(np.minimum(np.arange(w), w - 1 - np.arange(w)) / side, 0, 1)
    m = m * (f * f * (3 - 2 * f))[None]
    H, n = out.shape[:2]
    ys, xs = max(0, y), max(0, at)
    ye, xe = min(H, y + a.shape[0]), min(n, at + w)
    if xs >= xe or ys >= ye:
        return
    k = m[ys - y:ye - y, xs - at:xe - at][..., None]
    out[ys:ye, xs:xe] = out[ys:ye, xs:xe] * (1 - k) + a[ys - y:ye - y, xs - at:xe - at] * light * k
    cover[ys:ye, xs:xe] = np.maximum(cover[ys:ye, xs:xe], k[..., 0])


# how high the crowns stand past the edge (px outward, the row of their tops): over the second photograph's bare ones, and where it ends over the town
TOPS = {-1: ((-LAP, 560), (300, 572), (900, 572), (1080, 552), (1520, 556), (1900, 572), (2230, 520), (2420, 385), (2700, 372), (3300, 352), (4400, 338)),
        1: ((-LAP, 712), (900, 722), (1330, 716), (1620, 650), (1980, 560), (2160, 470), (2600, 425), (3300, 402), (4400, 392))}
# what is laid over again past what it holds (px outward), and the bare trees that stand among its houses (from, to, rows)
# (each comes in over the 130 px before its start: no tower may stand there, half there and half not)
AGAIN = {-1: ((900, 2560), (900, 2560)), 1: ((130, 960), (1360, 2090), (130, 960))}
BARE = {-1: ((280, 480, 470, 680), (90, 280, 505, 640), (960, 1560, 520, 680)), 1: ((1660, 2130, 560, 700),)}
# its spires and its television tower (px from LAP inside the edge); how far down its hills come
SPIRES = {-1: (), 1: ((548, 592), (745, 785), (1530, 1558), (1742, 1776), (1990, 2045))}
HILLS = ((-LAP, 300), (0, 292), (560, 284), (1000, 280), (1700, 256), (2100, 246), (2700, 236))
# the long orangery at the right: its ridge (the wood behind it stands over that only), and the cedar before it
RIDGE = ((-LAP, 636), (0, 632), (860, 624), (1310, 612), (1405, 668))
CEDAR = (838, 992, 590, 660)


def beyond(path, wolf, s, n, blur):
    """the picture past an edge, outward from LAP px inside it (rows of the photograph), and how much of it is sky"""
    H = 1010
    r = np.random.default_rng(1869 + s)
    tones = []
    for t in (-1,):                           # (their tones by the left overlap, walls and roofs alone: at the right the first has trees there)
        (x, y), (px, py), k = LAID[t]
        im = Image.open(path).convert("RGB").crop((round(px - x / k), round(py), round(px + (1000 - x) / k), round(py + 130 / k)))
        tones = np.asarray(im.resize((1000, 130), Image.LANCZOS), np.float32), wolf[300:430, :1000]
    raw = laid(path, s, n, 0, H)
    a = matched(raw, *tones)
    sky = sky_of(raw, blur, SPIRES[s])
    if s < 0:                                 # (the hills in their summer blue, as the first photograph has them; not the houses on them)
        w = wolf[250:285, 60:900].reshape(-1, 3).mean(0)
        lum = a.mean(-1, keepdims=True)
        foot = np.interp(np.arange(n + LAP) - LAP, *zip(*HILLS))
        k = np.clip((foot[None] - np.arange(H)[:, None]) / 14, 0, 1)[..., None] * np.clip((150 - lum) / 30, 0, 1)
        own = np.median(lum[200:250, LAP:LAP + 900])
        a = a * (1 - .85 * k) + w * (.35 + .65 * lum / own) * .85 * k
    for x0, x1, y0, y1 in BARE[s]:            # (a bare tree among the houses: in leaf)
        q = a[y0:y1, LAP + x0:LAP + x1]
        lum = q.mean(-1, keepdims=True)
        k = np.clip((92 - lum) / 20, 0, 1) * np.clip((26 - np.abs(q[..., :1] - q[..., 1:2])) / 10, 0, 1)
        q += k * (lum * (.86, 1.12, .55) - q)
    # (past what it holds, other stretches of its far roofs and hills over again; no tower twice)
    top = (sky > .5).sum(0)
    flat = np.array([np.median(top[max(0, i - 110):i + 111]) for i in range(len(top))])
    rows = np.arange(H)[:, None]
    fade, x = 130, LAP + HOLDS[s]
    for u0, u1 in AGAIN[s]:
        if x >= n + LAP:
            break
        w = min(u1 - u0 + fade, n + LAP - x + fade)
        src = np.arange(LAP + u0 - fade, LAP + u0 - fade + w)
        lift = int(round(flat[min(x - fade // 2, len(flat) - 1)] - flat[src[fade // 2]]))      # (their skyline brought to the same height)
        dst = slice(x - fade, x - fade + w)
        k = np.clip(np.arange(w) / fade, 0, 1)
        k = (k * k * (3 - 2 * k))[None]
        q, t = np.roll(a[:, src], lift, 0), np.roll(np.maximum(sky[:, src], np.clip(flat[src][None] + 3 - rows, 0, 1)), lift, 0)
        if lift > 0:                          # (what the roll brought round from the foot)
            t[:lift] = 1
        a[:, dst] = a[:, dst] * (1 - k[..., None]) + q * k[..., None]
        sky[:, dst] = sky[:, dst] * (1 - k) + t * k
        flat[dst] = flat[src] + lift
        x += w - fade
    town = a.copy()
    sun = crowns(wolf, 0, 662, 520, 1010, blur)
    stands = [sun, tuple(q[:, :300] for q in sun), tuple(q[:, 300:] for q in sun)]
    wood = crowns(tidied(wolf), 3466, 4400, 436, 628, blur, True)
    dark = [tuple(q[:, :480] for q in wood), tuple(q[:, 240:720] for q in wood), tuple(q[:, 440:] for q in wood)]
    cover = np.zeros(sky.shape, np.float32)
    line = lambda pts, x: np.interp(x, *zip(*pts))
    if s > 0:                                 # (the wood between the town and the orangery)
        for x in (*range(-60, LAP + 700, 330), LAP + 770):
            planted(a, cover, dark[r.integers(3)], x, int(508 + 26 * min(1, x / 1500) + r.integers(-10, 12)), 1.0, bool(r.integers(2)), .95)
        ridge = line(RIDGE, np.arange(n + LAP) - LAP)
        k = np.clip(rows - ridge[None] + .5, 0, 1) * (np.arange(n + LAP) < LAP + 1405)[None]
        x0, x1, y0, y1 = CEDAR
        tree = np.zeros_like(k)
        tree[y0:y1, LAP + x0:LAP + x1] = (town[y0:y1, LAP + x0:LAP + x1].mean(-1) < 62) & (town[y0:y1, LAP + x0:LAP + x1, 1] >= town[y0:y1, LAP + x0:LAP + x1, 0] - 6)
        k = np.maximum(k, blur(tree[..., None], .8)[..., 0])
        a = a * (1 - k[..., None]) + town * k[..., None]
        cover *= 1 - k
    # (the crowns, row before row, the furthest in the haze: each a row of the dark wood, great planes standing in it here and there)
    for row, (scale, light, planes) in enumerate(((.95, .92, 0), (1.1, .97, .15), (1.2, .97, .4), (1.3, .97, .6), (1.4, .97, .7))):
        for some, stock in ((1, dark), (planes, stands[1:])):
            x = -int(r.integers(40, 200))
            while x < n + LAP:
                q = stock[r.integers(len(stock))]
                k = (scale if some == 1 else .55 + .12 * row) * (.9 + .2 * r.random())
                w = q[0].shape[1] * k
                if r.random() < some:
                    planted(a, cover, q, x, int(line(TOPS[s], x + w / 2 - LAP) + row * 78 + (r.integers(-12, 13) if some == 1 else r.integers(-26, 6))), k, bool(r.integers(2)), light * ((.9 if some == 1 else .72) + .16 * r.random()), 60 if some == 1 else 110)
                x += int(w * (.56 + .1 * r.random()))
    return a, sky * (1 - cover)
