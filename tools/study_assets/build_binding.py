#!/usr/bin/env python3
"""The publisher's binding of the Kronprinzenwerk ("Die österreichisch-ungarische Monarchie in Wort und
Bild", red cloth blocked in black and gold), taken from a scan of its front board in your own library, made
into the binding of every book that has no cover of its own (web/binding.js):

  web/assets/binding/frame.png   the board's black and gold (its border of rosettes, the acanthus at its
                                 sides and foot, the ribbons), the cloth left clear: the crowns, the title
                                 and the eagle taken out, the rays behind them drawn again
  web/assets/binding/cloth.png   the cloth alone, grey (its grain: tinted to any cloth's colour)
  web/assets/binding/endpaper.jpg  the endpaper (black and gold), a tile

For this machine only (web/assets is not committed). Usage:
  python3 tools/study_assets/build_binding.py [--scan DIR_OR_JPG] [--show OUT.jpg]
"""
import argparse
import glob
import math
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, "web", "assets", "binding")
sys.path.insert(0, ROOT)
import cloud  # noqa: E402
SCAN = os.path.join(cloud.library_path(), "österreich", "Kronprinzenwerk_AF", "Band_01")


def find(scan):
    if os.path.isfile(scan):
        return scan, None
    ev = sorted(glob.glob(os.path.join(scan, "0_ev*.jpg")))
    if not ev:
        sys.exit("no scan of the binding (0_ev*.jpg) in %s" % scan)
    return ev[0], ev[1] if len(ev) > 1 else None


def classes(a):
    """Per pixel, how much it is gold, black (the ink) and red (the cloth): soft weights summing to 1."""
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    lum = .3 * r + .59 * g + .11 * b
    red = np.clip((r - g * 1.15 - 12) / 70, 0, 1) * np.clip((r - 60) / 60, 0, 1)
    gold = np.clip((g - 70) / 60, 0, 1) * np.clip((g - b * .9 - 5) / 40, 0, 1) * np.clip((r - g + 70) / 40, 0, 1)
    gold *= np.clip((g / np.maximum(r, 1) - .48) / .2, 0, 1)
    black = np.clip((95 - lum) / 55, 0, 1) * (1 - red * .7)
    tot = red + gold + black + 1e-6
    k = np.maximum(tot, 1)
    return gold / k, black / k, red / k


def rays(w, h, box, at, n=210, seed=7):
    """Gold rays from a point, fine lines on the cloth (as blocked behind the crowns), within box."""
    from PIL import ImageDraw
    big = Image.new("L", (w * 2, h * 2), 0)
    d = ImageDraw.Draw(big)
    cx, cy = at[0] * 2, at[1] * 2
    rng = np.random.default_rng(seed)
    for i in range(n):
        t = math.pi * (i + .5) / n + math.pi              # (upward half)
        L = 2 * max(w, h)
        d.line([(cx, cy), (cx + L * math.cos(t), cy + L * math.sin(t))], fill=int(170 + 60 * rng.random()), width=2)
    for i in range(n // 3):                                # (and some below the point, toward the title)
        t = math.pi * (i + .5) / (n // 3)
        L = 2 * max(w, h)
        d.line([(cx, cy), (cx + L * math.cos(t), cy + L * math.sin(t))], fill=150, width=2)
    m = np.asarray(big.resize((w, h), Image.LANCZOS), dtype=np.float32) / 255
    yy, xx = np.mgrid[0:h, 0:w]
    dist = np.hypot(xx - at[0], yy - at[1])
    fade = np.clip((dist - 8) / 50, .25, 1) * np.clip(1 - (dist - box[3] * .3) / (h * .35), 0, 1)
    x0, y0, x1, y1 = box
    inside = (xx >= x0) & (xx < x1) & (yy >= y0) & (yy < y1)
    return m * fade * inside


def cloth_tile(sd, n=256, seed=3):
    """Book cloth (calico, pebble-grained, as the boards were): a fine weave, warp and weft, and the pebbling
    pressed into it; grey around 128, wrapping at its edges (a tile)."""
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    k = 2 * math.pi / n
    weave = np.sin(xx * k * 128) * np.sin(yy * k * 128) * .5 + np.sin((xx - yy) * k * 64) * .25
    def blobs(scale, amt):
        f = np.fft.fft2(rng.normal(size=(n, n)))
        fy, fx = np.meshgrid(np.fft.fftfreq(n), np.fft.fftfreq(n), indexing="ij")
        r = np.hypot(fx, fy)
        g = np.exp(-(r * scale) ** 2)
        m = np.real(np.fft.ifft2(f * g))
        return m / (m.std() + 1e-6) * amt
    pebble = blobs(2.2, 1.0) + blobs(7, .3)
    v = 128 + np.clip(sd, 6, 16) * (weave * .55 + pebble * .9)
    return np.clip(v, 0, 255).astype(np.uint8)


def build(src, endp, show=None):
    im = Image.open(src).convert("RGB")
    W, H = im.size
    a = np.asarray(im, dtype=np.float32)
    gold, black, red = classes(a)
    # what is taken out (fractions of the board): the crowns and their palms; the title and the eagle
    def box(f):
        return [int(f[0] * W), int(f[1] * H), int(f[2] * W), int(f[3] * H)]
    crowns = box((.085, .085, .915, .425))
    centre = box((.262, .425, .74, .815))
    lap = box((.205, .335, .262, .52))                 # (the crown's ribbon over the title's banner, left)
    lap2 = box((.74, .335, .80, .52))
    keep = np.ones((H, W), np.float32)
    for x0, y0, x1, y1 in (crowns, centre):
        keep[y0:y1, x0:x1] = 0
    keep = np.asarray(Image.fromarray((keep * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2)), np.float32) / 255
    # the ink layer: its own colours where it is ink, clear where cloth
    ink = np.clip(gold + black, 0, 1) * keep
    rgb = a.copy()
    # (the black is ink over red cloth: reddish; made neutral, so that on any cloth it is black)
    lum3 = (rgb[..., 0] * .3 + rgb[..., 1] * .59 + rgb[..., 2] * .11)[..., None]
    neutral = np.concatenate([lum3 * 1.02, lum3 * .97, lum3 * .9], axis=2)
    wb = (black / np.maximum(gold + black, 1e-4))[..., None]
    rgb = rgb * (1 - wb) + neutral * wb
    # (the gold the same: leaf over red is reddish; mapped by its light onto a gold's ramp, bronze to bright)
    ramp = np.array([[58, 38, 14], [128, 92, 40], [196, 156, 78], [238, 208, 132], [255, 240, 190]], np.float32)
    t = np.clip((lum3[..., 0] - 40) / 170, 0, 1) * (len(ramp) - 1)
    i0 = np.floor(t).astype(int).clip(0, len(ramp) - 2)
    f = (t - i0)[..., None]
    goldc = ramp[i0] * (1 - f) + ramp[i0 + 1] * f
    wg = (gold / np.maximum(gold + black, 1e-4))[..., None]
    rgb = rgb * (1 - wg) + goldc * wg
    # (gold kept as it is; black kept; the ink's alpha is how much of it is not the red)
    frame = np.dstack([rgb, ink * 255]).astype(np.uint8)
    # the rays drawn again where the crowns were (inner panel's top): gold lines on the cloth
    inner = box((.10, .093, .90, .43))
    ry = rays(W, H, inner, (W * .5, H * .36))
    ry *= (1 - keep)                                    # (only where taken out)
    gl = np.array([214, 172, 92], np.float32)
    fa = frame[..., 3].astype(np.float32) / 255
    na = np.clip(fa + ry * .85 * (1 - fa), 0, 1)
    col = (frame[..., :3].astype(np.float32) * fa[..., None] + gl * (ry * .85 * (1 - fa))[..., None]) / np.maximum(na, 1e-4)[..., None]
    frame = np.dstack([col, na * 255]).astype(np.uint8)
    # the cloth: the red's own light (its grain), as grey around a middle of 128
    lum = a[..., 0] * .6 + a[..., 1] * .3 + a[..., 2] * .1
    sel = red > .8
    base = float(np.median(lum[sel])) if sel.any() else 128
    tile = cloth_tile(np.std(lum[sel]) if sel.any() else 10)
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray(frame).save(os.path.join(OUT, "frame.png"), optimize=True)
    Image.fromarray(tile).save(os.path.join(OUT, "cloth.png"))
    if endp:
        e = Image.open(endp).convert("RGB")
        ew, eh = e.size
        e.crop((int(ew * .1), int(eh * .1), int(ew * .1) + 384, int(eh * .1) + 384)).save(os.path.join(OUT, "endpaper.jpg"), quality=88)
    print("frame %dx%d, cloth tile 256, cloth median %.0f -> %s" % (W, H, base, OUT))
    if show:
        # the frame on three cloths, to be looked at
        tiles = []
        for c in ((140, 28, 24), (30, 62, 44), (28, 40, 72), (96, 26, 40)):
            cl = np.tile(tile, (H // 256 + 1, W // 256 + 1))[:H, :W].astype(np.float32)
            cloth = np.clip(np.array(c, np.float32)[None, None] * (cl[..., None] / 128), 0, 255)
            fa = frame[..., 3:4].astype(np.float32) / 255
            o = cloth * (1 - fa) + frame[..., :3] * fa
            tiles.append(Image.fromarray(o.astype(np.uint8)).resize((W // 2, H // 2)))
        sheet = Image.new("RGB", (W // 2 * len(tiles), H // 2))
        for i, t in enumerate(tiles):
            sheet.paste(t, (i * W // 2, 0))
        sheet.save(show, quality=85)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--scan", default=SCAN)
    ap.add_argument("--show")
    a = ap.parse_args()
    src, endp = find(a.scan)
    build(src, endp, a.show)
