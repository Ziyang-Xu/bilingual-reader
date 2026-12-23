#!/usr/bin/env python3
"""What the field glass on the balcony brings nearer (web/outdoor.js, fine): the photograph of the view is laid on the pane at 0.43 of its own size,
enough for the eye alone; through a glass of six powers its own grain is wanted. Kept apart from its colours, so that it holds for every hour of the
day: how much lighter or darker the photograph is, point for point, than the view.jpg drawn there (128: as it is).

The visitors are taken out here too, at the photograph's own size: those before the house and on its stairs' landing by the house itself, which repeats
from bay to bay (heal), those on the gravel as build_view_schoenbrunn.py does; and view.jpg is mended where it still had them.

  web/assets/view/fine.jpg, view.jpg mended, depth.png's lit windows made whole (panes), and "fine": [u0, v0, u1, v1] in view.json (its place in view.jpg)
  (run build_view_schoenbrunn.py first; run again it changes nothing more)
"""
import json, os, sys, time
import numpy as np
from PIL import Image, ImageFilter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_view_schoenbrunn as V  # noqa: E402
import fetch  # noqa: E402

Image.MAX_IMAGE_PIXELS = None
WIDE, X0 = 8192, (V.FULL - 8192) // 2                          # (the middle of it: as far as the glass turns; no wider than any card takes)
ROWS = (330, 2780)                                             # (of the photograph: the town's skyline to the near end of the parterre)
LUM = np.array([.299, .587, .114], np.float32)
# (who stands before the house, in the photograph's px from FRONT; and the cameras hung on it)
FRONT = (4377, 1230)
CROWD = [(522, 592, 542, 650), (566, 592, 584, 650), (606, 590, 624, 650), (659, 588, 682, 650), (713, 590, 738, 650), (864, 598, 898, 650), (922, 592, 947, 650),
         (945, 592, 968, 628), (400, 420, 416, 468), (1174, 410, 1196, 470), (645, 699, 657, 713), (684, 736, 727, 796), (604, 750, 639, 806), (844, 740, 879, 798),
         (878, 733, 951, 806), (944, 740, 969, 796), (976, 722, 992, 736), (976, 738, 1040, 812), (1008, 720, 1038, 800), (1003, 784, 1028, 838), (1064, 792, 1086, 838),
         (1184, 758, 1210, 792), (1222, 766, 1242, 800)]
# (walking about the garden, in the photograph's own px; and sitting along the hedges in the shade: those stay, their clothes of a quieter day)
WALK = [(3382, 1958, 3406, 2014), (3224, 2004, 3274, 2062), (3178, 1998, 3193, 2044), (4184, 2012, 4206, 2036), (4248, 2022, 4274, 2078), (3802, 2152, 3834, 2216), (4558, 2408, 4612, 2494),
        (6260, 1984, 6286, 2044), (6524, 1978, 6548, 2034), (6746, 2060, 6776, 2122), (3000, 2148, 3036, 2218), (3016, 2214, 3068, 2280), (2588, 2454, 2620, 2536), (2880, 2420, 2907, 2482),
        (5698, 1986, 5732, 2026), (7164, 2094, 7210, 2174), (6088, 1794, 6118, 1830)]
# (a weather station's two poles before the hedge at the photograph's foot)
POLES = [(5240, 3218, 5278, 3444), (5448, 3206, 5494, 3446)]
SIT = [(3034, 2122, 3084, 2172), (2886, 2212, 2938, 2268), (2780, 2256, 2860, 2342), (2602, 2384, 2654, 2432), (7210, 2126, 7264, 2174), (7266, 2138, 7322, 2198),
       (7460, 2226, 7518, 2282), (7512, 2258, 7560, 2312), (7572, 2298, 7612, 2348), (7664, 2342, 7718, 2406), (7704, 2376, 7766, 2440)]

def quiet(a, boxes):
    for x0, y0, x1, y1 in boxes:
        p = a[y0:y1, x0:x1]; g = p.max(-1, keepdims=True); green = (p[..., 1:2] >= g - 2)
        p[:] = np.where(green, p, (p @ LUM)[..., None] * .92 * [1.04, 1, .93] * .85 + p * .15 * .92)

def heal(a, boxes, span=620, dys=8, pad=16, also=(), soft=1.6):
    """each box filled from where the same front looks most like what is about it, as it stands or turned about: a, float, is changed in place"""
    H, W, _ = a.shape; bad = np.zeros((H, W), bool)
    for x0, y0, x1, y1 in boxes + list(also): bad[y0:y1, x0:x1] = True
    src = a.copy(); n = np.cumsum(np.cumsum(np.pad(bad.astype(np.int32), ((1, 0), (1, 0))), 0), 1)
    for x0, y0, x1, y1 in boxes:
        l, t = pad, pad; T = src[y0 - t:y1 + pad, x0 - l:x1 + pad]; ctx = ~bad[y0 - t:y1 + pad, x0 - l:x1 + pad]; best = None
        for dy in range(-dys, dys + 1):
            for x in range(max(pad, x0 - span), min(W - (x1 - x0) - pad, x0 + span)):
                u, v = x + x1 - x0, y0 + dy
                if v < pad or y1 + dy > H - pad or n[y1 + dy, u] - n[v, u] - n[y1 + dy, x] + n[v, x]: continue
                P, b = src[v - t:y1 + dy + pad, x - l:u + pad], bad[v - t:y1 + dy + pad, x - l:u + pad]
                for flip in (False, True):
                    if flip: P, b = P[:, ::-1], b[:, ::-1]
                    k = ctx & ~b
                    if k.sum() < .7 * ctx.sum(): continue
                    e = np.abs(P - T).sum(-1)[k].mean() + 2 * flip
                    if best is None or e < best[0]: best = (e, P)
        if best is None: print('nothing like it', x0, y0); continue
        P = best[1]
        m = np.zeros(ctx.shape, np.uint8); m[t:t + y1 - y0, l:l + x1 - x0] = 255
        m = np.asarray(Image.fromarray(m).filter(ImageFilter.GaussianBlur(soft)), np.float32)[..., None] / 255
        g = np.clip(T[ctx].mean(0) / np.maximum(P[ctx].mean(0), 1), .9, 1.1)
        a[y0 - t:y1 + pad, x0 - l:x1 + pad] = a[y0 - t:y1 + pad, x0 - l:x1 + pad] * (1 - m) + P * g * m

def gate(a, x, y):
    """the wide gate in the middle, a crowd before it: its foot made of two leaves of the gate beside it"""
    leaf = a[y + 731:y + 787, x + 557:x + 596].copy()
    two = np.concatenate([leaf, leaf[:, ::-1]], 1)
    two = np.asarray(Image.fromarray(np.clip(two, 0, 255).astype(np.uint8)).resize((79, 60), Image.LANCZOS), np.float32)
    m = np.zeros((60, 79), np.uint8); m[4:, 1:-1] = 255
    m = np.asarray(Image.fromarray(m).filter(ImageFilter.GaussianBlur(1.2)), np.float32)[..., None] / 255
    p = a[y + 729:y + 789, x + 757:x + 836]; p[:] = p * (1 - m) + two * m

GATE = (5080, 1950, 5290, 2030)                             # (the crowd before the wide one)
# (the glass of the five gates under the landing, the hall lit behind them, in the photograph's px)
GATES = [(4932, 1915, 4973, 1984), (5040, 1915, 5080, 1984), (5139, 1900, 5210, 1984), (5265, 1913, 5308, 1984), (5374, 1916, 5415, 1984)]

HALL = (4841, 4952, 5059, 5173, 5286, 5394, 5505)                # (the great gallery's seven windows over them: all of them)

def panes(dst, ky):
    """the lamps behind the palace's windows (depth.png's A, turned about): each lit window whole, as it was found by its dark with holes in it for the
    sun on its shutters; what of it glows, its bars and slats, the shader has from the photograph. The gates' glass is drawn, their iron dark before it"""
    at = os.path.join(dst, 'depth.png'); d = np.asarray(Image.open(at)).copy(); k = d.shape[1] / V.FULL
    yy = lambda y: (V.OVER + y / ky) * d.shape[0] / V.H
    x0, x1, y0, y1 = round(2700 * k), round(7650 * k), round(yy(1340)), round(yy(2030))
    a = d[y0:y1, x0:x1, 3]; on = a < 150; seen = np.zeros_like(on); lit = []
    for sy, sx in zip(*np.nonzero(on)):
        if seen[sy, sx]: continue
        st, cells = [(sy, sx)], []; seen[sy, sx] = True
        while st:
            q = st.pop(); cells.append(q)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    u = (q[0] + dy, q[1] + dx)
                    if 0 <= u[0] < on.shape[0] and 0 <= u[1] < on.shape[1] and on[u] and not seen[u]: seen[u] = True; st.append(u)
        c = np.array(cells); (t, l), (b, r) = c.min(0), c.max(0); h, w = b - t + 1, r - l + 1
        if not (6 <= w <= 18 and 6 <= h <= 34) or t + y0 > yy(1880): continue
        m = np.zeros((h, w), bool); m[c[:, 0] - t, c[:, 1] - l] = True
        if m.sum() < .4 * h * w: continue
        # (its sides where most of it ends, not where a stray dark point does; round at its head if it is narrower there)
        cols, rows = np.nonzero(m.mean(0) > .3)[0], np.nonzero(m.mean(1) > .3)[0]
        l, r, t, b = l + cols[0], l + cols[-1] + 1, t + rows[0], t + rows[-1] + 1
        lit.append((l + x0, t + y0, r + x0, b + y0, h > 1.6 * w and m[:2].any(0).sum() < .72 * (r - l)))
    for x in HALL: lit.append(((x - 30) * k, yy(1719), (x + 30) * k, yy(1870), True))
    lit += [(l * k, yy(t), r * k, yy(b), True) for l, t, r, b in GATES]
    big = np.zeros((on.shape[0] * 8, on.shape[1] * 8), np.uint8)
    gy, gx = np.mgrid[0:big.shape[0], 0:big.shape[1]]; gx = (gx + .5) / 8 + x0; gy = (gy + .5) / 8 + y0
    for l, t, r, b, round_ in lit:
        R = (r - l) / 2; m = (gx > l) & (gx < r) & (gy > t) & (gy < b)
        if round_: m &= ((gx - l - R) / R) ** 2 + np.minimum(0, (gy - t - R * .85) / (R * .85)) ** 2 < 1
        big[m] = 255
    d[y0:y1, x0:x1, 3] = 255 - np.asarray(Image.fromarray(big).resize((on.shape[1], on.shape[0]), Image.BOX))
    Image.fromarray(d).save(at + '.tmp', 'PNG', optimize=True); os.replace(at + '.tmp', at); print(len(lit), 'windows lit')

def floods(dst, own, ky):
    """the floodlight on the front and the gravel (depth.png's B) where someone stood in it: what falls there now that no one does"""
    at = os.path.join(dst, 'depth.png'); d = np.asarray(Image.open(at)).copy(); k = d.shape[1] / V.FULL
    x0 = round(V.MIDDLE_X * V.W / V.FULL); lit = np.zeros((V.H, V.W), np.float32)
    lit[V.OVER:, x0:x0 + V.MW] = np.clip(V.lit_of(own[:, x0:x0 + V.MW])[0], 0, 255)
    lit = lit.reshape(V.H // 2, 2, V.W // 2, 2).mean((1, 3)); fx, fy = FRONT
    for l, t, r, b in [(q[0] + fx, q[1] + fy, q[2] + fx, q[3] + fy) for q in CROWD] + WALK + [GATE]:
        y0, y1 = [round((V.OVER + y / ky) * d.shape[0] / V.H) for y in (t - 14, b + 14)]; l, r = round((l - 14) * k), round((r + 14) * k)
        d[y0:y1, l:r, 2] = lit[y0:y1, l:r]
    Image.fromarray(d).save(at + '.tmp', 'PNG', optimize=True); os.replace(at + '.tmp', at)

def main():
    dst = os.environ.get('VIEW_OUT') or os.path.join(fetch.ASSETS, 'view')
    whole = Image.open(V.got(V.PHOTO, 'schoenbrunn_wolf_full.jpg')).convert('RGB')
    ky = whole.height / V.LAND
    a = np.asarray(whole, np.float32).copy()
    fx, fy = FRONT; part = a[fy + 380:fy + 880, fx:fx + 1500]
    heal(part, [(x0, y0 - 380, x1, y1 - 380) for x0, y0, x1, y1 in CROWD]); gate(a, fx, fy)
    gx, gy = 2200, 1880; part = a[gy:2700, gx:8100]; rel = lambda bs: [(x0 - gx, y0 - gy, x1 - gx, y1 - gy) for x0, y0, x1, y1 in bs]
    heal(part, rel(WALK), 300, 10, also=rel(SIT), soft=3.5); quiet(part, rel(SIT))
    part = a[3140:3560, 4400:6400]; heal(part, [(x0 - 4400, y0 - 3140, x1 - 4400, y1 - 3140) for x0, y0, x1, y1 in POLES], 700, 6, soft=2.5)
    left = a[2060:2360, 2850:3480].copy()
    # (those on the gravel, as they are taken out of the view, at this size)
    k, x0, blur = V.K, V.MIDDLE_X, V.blur; V.K = V.MID / 2000
    V.blur = lambda q, r: blur(q, r * V.K / k if r > 10 else r)      # (a crowd is as much wider here)
    a[:, x0:x0 + V.MID] = V.cleaned(Image.fromarray(np.clip(a[:, x0:x0 + V.MID], 0, 255).astype(np.uint8))); V.K, V.blur = k, blur
    a[2060:2360, 2850:3480] = left                             # (a fir's top taken for one of them)
    whole = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)); del a
    panes(dst, ky)

    at = os.path.join(dst, 'view.jpg'); view = Image.open(at).convert('RGB')
    assert view.size == (V.W, V.H), view.size
    own = np.asarray(whole.resize((V.W, V.LAND), Image.LANCZOS), np.float32)
    floods(dst, own, ky)
    v = np.asarray(view, np.float32).copy(); was = v[V.OVER:]
    odd = np.abs(own - was).max(-1)
    q = V.W / V.FULL; keep = [(slice(int(y0 / ky) - 2, int(y1 / ky) + 3), slice(int(x0 * q) - 2, int(x1 * q) + 3)) for x0, y0, x1, y1 in POLES]; poles = [odd[k].copy() for k in keep]
    odd[:round(1000 / ky)] = 0; odd[round(2970 / ky):] = 0      # (the sky laid over the cranes stays)
    e = round(X0 * V.W / V.FULL); odd[:, :e] = 0; odd[:, -e:] = 0   # (and its sides, taken over there into what goes on past them)
    for k, w in zip(keep, poles): odd[k] = w
    m = Image.fromarray(np.where(odd > 34, 255, 0).astype(np.uint8)).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(1))
    m = np.asarray(m, np.float32)[..., None] / 255
    if (m > .5).mean() > 2e-5:
        was[:] = was * (1 - m) + own * m
        view = Image.fromarray(np.clip(v, 0, 255).astype(np.uint8)); view.save(at + '.tmp', 'JPEG', quality=94, subsampling=0); os.replace(at + '.tmp', at)
        view = Image.open(at).convert('RGB')
    print('mended', round(float((m > .5).mean()) * 100, 3), '%')

    box = (X0 * V.W / V.FULL, V.OVER + ROWS[0] / ky, (X0 + WIDE) * V.W / V.FULL, V.OVER + ROWS[1] / ky)   # (in view.jpg)
    n = ROWS[1] - ROWS[0]
    # (as the card draws it, between its pixels in a straight line)
    lo = np.asarray(view.resize((WIDE, n), Image.BILINEAR, box=box), np.float32) @ LUM
    hi = np.asarray(whole.crop((X0, ROWS[0], X0 + WIDE, ROWS[1])), np.float32) @ LUM
    now = np.asarray(view.crop((0, V.OVER, V.W, V.H)), np.float32)
    off = Image.fromarray(np.clip(np.abs(own - now).max(-1) * 4, 0, 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(3)).point(lambda q: 255 if q > 88 else 0)
    off = off.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(2))
    gone = np.asarray(off.resize((WIDE, n), Image.BILINEAR, box=(box[0], box[1] - V.OVER, box[2], box[3] - V.OVER)), np.float32) / 255
    r = (hi + 6) / (lo + 6) * (1 - gone) + gone
    im = Image.fromarray(np.clip(r * 128, 0, 255).astype(np.uint8))
    im.save(os.path.join(dst, 'fine.jpg'), quality=84, optimize=True)
    j = os.path.join(dst, 'view.json'); meta = json.load(open(j, encoding='utf-8'))
    meta['fine'] = [round(box[0] / V.W, 6), round(box[1] / V.H, 6), round(box[2] / V.W, 6), round(box[3] / V.H, 6)]
    meta['made'] = int(time.time())                            # (asked for anew: the pages keep them by this)
    json.dump(meta, open(j, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    print(im.size, os.path.getsize(os.path.join(dst, 'fine.jpg')) // 1024, 'KB', meta['fine'], 'left as it is', round(float((gone > .5).mean()), 4))
    if os.environ.get('SHOW'):                                 # (as it will be seen, a piece of it at its own size)
        x, y, w, h = [int(q) for q in os.environ['SHOW'].split(',')]
        c = np.asarray(view.resize((WIDE, n), Image.BILINEAR, box=box), np.float32)[y:y + h, x:x + w] * (np.asarray(im, np.float32)[y:y + h, x:x + w, None] / 128)
        Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)).save(os.environ.get('TO', 'fine-show.jpg'), quality=90)

if __name__ == '__main__':
    main()
