#!/usr/bin/env python3
"""The interface's ornament, after the Kronprinzenwerk's binding (as build_binding.py takes its board): from the
scans of its boards and endpapers in your own library, into web/assets/kpw/ (this machine only):

  band.png         its border (gold rule, black, a chain of rosettes in gold, gold rule), a whole number of its
                   repeats long: laid end to end, seamless (under the toolbar, under the panels' heads)
  frieze.png       the acanthus along the foot of its board, gold alone (the heads' centre piece)
  corner-*.png     the acanthus at its lower corners, gold alone, turned for each corner of a panel
  sep.png          a rosette between two gold rules, upright (between the toolbar's groups)
  end-*.jpg        its endpapers, one repeat of each pattern (cut at the period the paper was printed at)

Usage: python3 tools/study_assets/build_kpw_ui.py [--show SHEET.jpg]
"""
import argparse
import glob
import os

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, "web", "assets", "kpw")
import sys
sys.path.insert(0, HERE)
from build_binding import classes  # noqa: E402
import cloud  # noqa: E402  (its folder is on the path through build_binding)
AF = os.path.join(cloud.library_path(), "österreich", "Kronprinzenwerk_AF")

GOLD = np.array([[58, 38, 14], [128, 92, 40], [196, 156, 78], [238, 208, 132], [255, 240, 190]], np.float32)


def gilt(lum):
    """light (0..255) onto a gold's ramp"""
    t = np.clip((lum - 40) / 170, 0, 1) * (len(GOLD) - 1)
    i0 = np.floor(t).astype(int).clip(0, len(GOLD) - 2)
    f = (t - i0)[..., None]
    return GOLD[i0] * (1 - f) + GOLD[i0 + 1] * f


def period(sig, lo, hi):
    """the strongest repeat of a 1-D signal between lo and hi samples"""
    s = sig - sig.mean()
    ac = np.correlate(s, s, "full")[len(s) - 1:]
    ac /= ac[0] + 1e-9
    return lo + int(np.argmax(ac[lo:hi]))


def gold_only(a, box, lift=1.0):
    """the gold of a piece of the board, alone (RGBA): its leaf mapped onto the gold ramp, all else clear"""
    x0, y0, x1, y1 = box
    p = a[y0:y1, x0:x1]
    g, _, _ = classes(p)
    lum = p[..., 0] * .3 + p[..., 1] * .59 + p[..., 2] * .11
    col = gilt(lum * lift)
    alpha = np.clip(g * 1.6, 0, 1)
    return Image.fromarray(np.dstack([col, alpha * 255]).astype(np.uint8))


def band(a, W, H):
    """the border's band, seamless: its rows found (where the ink is), its repeat measured along it; gold
    rules drawn crisp above and below it, its chain of rosettes gilt on its black"""
    x0, x1 = int(W * .12), int(W * .88)
    _, blk, _ = classes(a[:int(H * .1), x0:x1])
    rows = np.where(blk.mean(axis=1) > .32)[0]
    rows = rows[rows < int(H * .08)]
    y0, y1 = int(rows.min()), int(rows.max()) + 1                  # (the black of the band)
    strip = a[y0:y1, x0:x1]
    per = period(strip.mean(axis=2).mean(axis=0), 25, 120)
    n = max(1, int(round(420 / per)))
    piece = a[y0:y1, x0:x0 + per * n]
    g, b, _ = classes(piece)
    lum = piece[..., 0] * .3 + piece[..., 1] * .59 + piece[..., 2] * .11
    gold = gilt(np.clip(lum * 1.25 + 30, 0, 255))
    black = np.array([14, 10, 8], np.float32)
    wb = np.clip((b - .25) * 1.6, 0, 1)[..., None]
    col = gold * (1 - wb) + black * wb
    hb = y1 - y0
    rule, gap = max(2, hb // 9), max(2, hb // 10)
    out = np.zeros((hb + 2 * (rule + gap), col.shape[1], 4), np.float32)
    ramp = gilt(np.linspace(220, 120, rule))[:, None, :]
    out[:rule, :, :3] = ramp; out[:rule, :, 3] = 255
    out[-rule:, :, :3] = ramp[::-1]; out[-rule:, :, 3] = 255
    out[rule:rule + gap, :, :3] = black; out[rule:rule + gap, :, 3] = 255
    out[-rule - gap:-rule, :, :3] = black; out[-rule - gap:-rule, :, 3] = 255
    out[rule + gap:rule + gap + hb, :, :3] = col; out[rule + gap:rule + gap + hb, :, 3] = 255
    return Image.fromarray(out.astype(np.uint8)), per


def endpaper_tile(path):
    """one repeat of an endpaper's pattern (2-D: its periods across and down)"""
    im = Image.open(path).convert("RGB")
    w, h = im.size
    a = np.asarray(im, np.float32)
    c = a[int(h * .15):int(h * .85), int(w * .15):int(w * .85)]
    lum = c.mean(axis=2)
    px = period(lum.mean(axis=0) * 0 + lum[lum.shape[0] // 2], 40, min(400, lum.shape[1] // 2))
    py = period(lum[:, lum.shape[1] // 2], 40, min(400, lum.shape[0] // 2))
    # (a band of rows and of columns averaged: steadier than one line)
    px = period(lum[lum.shape[0] // 3:lum.shape[0] // 3 + 40].mean(axis=0), 40, min(400, lum.shape[1] // 2))
    py = period(lum[:, lum.shape[1] // 3:lum.shape[1] // 3 + 40].mean(axis=1), 40, min(400, lum.shape[0] // 2))
    t = c[:py, :px]
    # (the light of the scan evened out: its fall-off across the page taken away)
    # (and its slope within the repeat: a plane fitted to its light, divided out, so its edges meet)
    yy, xx = np.mgrid[0:py, 0:px].astype(np.float32)
    A = np.column_stack([np.ones(px * py), xx.ravel() / px, yy.ravel() / py])
    L = t.mean(axis=2).ravel()
    k, *_ = np.linalg.lstsq(A, L, rcond=None)
    plane = (A @ k).reshape(py, px)
    t = t / plane[..., None] * L.mean()
    # (what is left at the edges: the last rows and columns cross-faded with the first)
    m = max(4, min(px, py) // 14)
    for i in range(m):
        f = .5 * (1 - i / m)
        t[i] = t[i] * (1 - f) + t[-1 - i] * f
        t[-1 - i] = t[-1 - i] * (1 - f) + t[i] * f
        t[:, i] = t[:, i] * (1 - f) + t[:, -1 - i] * f
        t[:, -1 - i] = t[:, -1 - i] * (1 - f) + t[:, i] * f
    return Image.fromarray(np.clip(t, 0, 255).astype(np.uint8)), (px, py)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--show")
    o = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    cover = os.path.join(AF, "Band_01", "0_ev00001.jpg")
    im = Image.open(cover).convert("RGB")
    W, H = im.size
    a = np.asarray(im, np.float32)
    b, per = band(a, W, H)
    b.save(os.path.join(OUT, "band.png"))
    # the foot's acanthus (its middle, symmetrical) and the lower corners
    # (the scroll with its flower from the foot's left, the same turned over, the two meeting at their
    # tails; over the meeting, the small palmette from the middle of the foot)
    half = gold_only(a, (int(W * .115), int(H * .826), int(W * .335), int(H * .886)), 1.05)
    palm = gold_only(a, (int(W * .435), int(H * .76), int(W * .551), int(H * .797)), 1.05)
    hw, hh = half.size
    lap = int(hw * .02)
    fr = Image.new("RGBA", (hw * 2 - lap, hh), (0, 0, 0, 0))
    fr.alpha_composite(half, (0, 0))
    fr.alpha_composite(half.transpose(Image.FLIP_LEFT_RIGHT), (hw - lap, 0))
    fa = np.asarray(fr, np.float32).copy()
    ramp = np.clip(np.minimum(np.arange(fr.width), fr.width - 1 - np.arange(fr.width)) / (fr.width * .1), 0, 1)
    fa[..., 3] *= ramp[None, :]                                    # (the scrolls cut at its ends faded out)
    fr = Image.fromarray(fa.astype(np.uint8))
    fr.save(os.path.join(OUT, "frieze.png"))
    cs = int(W * .25)
    bl = gold_only(a, (int(W * .065), int(H * .885) - cs, int(W * .065) + cs, int(H * .885)), 1.05)
    bl.save(os.path.join(OUT, "corner-bl.png"))
    bl.transpose(Image.FLIP_LEFT_RIGHT).save(os.path.join(OUT, "corner-br.png"))
    bl.transpose(Image.FLIP_TOP_BOTTOM).save(os.path.join(OUT, "corner-tl.png"))
    bl.transpose(Image.ROTATE_180).save(os.path.join(OUT, "corner-tr.png"))
    # the separator: one of the band's rosettes, upright between two gold rules
    rh = b.height
    ros = b.crop((0, 0, per, rh)).rotate(90, expand=True)
    sep = Image.new("RGBA", (ros.width, ros.height * 2), (0, 0, 0, 0))
    sep.paste(ros, (0, ros.height // 2))
    sep.save(os.path.join(OUT, "sep.png"))
    # the endpapers: each pattern once
    seen = []
    for d in sorted(glob.glob(os.path.join(AF, "Band_*"))):
        ev = sorted(glob.glob(os.path.join(d, "0_ev*.jpg")))
        if len(ev) < 2:
            continue
        t, (px, py) = endpaper_tile(ev[1])
        sig = np.asarray(t.resize((16, 16)), np.float32).mean(axis=(0, 1))
        if any(np.abs(sig - s).sum() < 18 for s in seen):
            continue
        seen.append(sig)
        name = "end-%d.jpg" % len(seen)
        t.save(os.path.join(OUT, name), quality=90)
        print("%s from %s: %dx%d" % (name, os.path.basename(d), px, py))
    # grounds for the interface: the black-and-gold sprig endpaper darkened (bars, panels); the roundels'
    # endpaper in the wine of the heads
    e1 = np.asarray(Image.open(os.path.join(OUT, "end-1.jpg")), np.float32)
    Image.fromarray(np.clip(e1 * .27, 0, 255).astype(np.uint8)).save(os.path.join(OUT, "ground.jpg"), quality=90)
    last = "end-%d.jpg" % len(seen)
    e6 = np.asarray(Image.open(os.path.join(OUT, last)), np.float32)
    l6 = e6.mean(axis=2, keepdims=True) / 255
    wine = np.array([96, 30, 44], np.float32)
    Image.fromarray(np.clip(wine * (.55 + .7 * l6), 0, 255).astype(np.uint8)).save(os.path.join(OUT, "ground-red.jpg"), quality=90)
    # the interlaced strapwork endpaper (Band 19's) as a duotone, warm black to dark old gold: the ground of
    # the cards and pop-ups, set apart from the bars' sprigs
    strap = os.path.join(OUT, "end-5.jpg")
    if os.path.exists(strap):
        e5 = np.asarray(Image.open(strap).convert("RGB"), np.float32).mean(axis=2, keepdims=True) / 255
        e5 = (e5 - e5.min()) / max(1e-3, e5.max() - e5.min())
        lo, hi = np.array([17, 13, 11], np.float32), np.array([62, 49, 30], np.float32)
        Image.fromarray(np.clip(lo + (hi - lo) * e5 ** 1.4, 0, 255).astype(np.uint8)).save(os.path.join(OUT, "ground-strap.jpg"), quality=90)
    print("band repeat %d px, %d long; -> %s" % (per, b.width, OUT))
    if o.show:
        parts = [Image.open(os.path.join(OUT, f)).convert("RGBA") for f in
                 ["band.png", "frieze.png", "corner-tl.png", "sep.png"] + ["end-%d.jpg" % (i + 1) for i in range(len(seen))]]
        hh = 220
        parts = [p.resize((max(1, int(p.width * hh / p.height)), hh)) for p in parts]
        sh = Image.new("RGBA", (sum(p.width for p in parts) + 10 * len(parts), hh), (60, 30, 34, 255))
        x = 0
        for p in parts:
            sh.alpha_composite(p, (x, 0))
            x += p.width + 10
        sh.convert("RGB").save(o.show, quality=85)


if __name__ == "__main__":
    main()
