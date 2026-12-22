#!/usr/bin/env python3
"""Compare two directories of pixguard frames (tools/dev/pixguard.mjs). A frame passes when all three hold:
  whole frame   the mean absolute difference (0-255 grey levels, all channels) <= 0.1 and the 99th percentile of the per-pixel difference <= 2
  tiles         no 64 x 64 css px tile has a mean difference over 1.0 (a local fault, a strip by the spine or a block of glyphs, is a small part of the
                frame: the whole-frame mean and p99 do not see anything under about 1% of it)
  gutter band   the 60 css px either side of the spine (the window's middle), over the page's height (30 - 90% of the window), a mean difference <= 0.5
                (book frames only: not the desk's or the shelf's)
Some of the scene moves by itself: the crystals turn with the clock, a flame wavers, the night window's lights twinkle, the shelf is
stocked by chance. So:
  --ignore x0,y0,x1,y1   (fractions of the window) a part left out of the frames of the book on the desk (not the study's): the crystals
                         stand at 0 - 0.27 across and 0.27 - 0.93 down, the book is clear of them
  --down N               compare after an N x N box average: the leather's grain and the paper's are drawn from dice that fall in another
                         order whenever the page's tasks run in another order (a pixel here, one there, 1 - 4 grey levels), and an average
                         of 4 pixels or 16 takes it out, where the position of a leaf, a shadow or a glyph does not go out of it.
                         It also takes 1 - 2 px lines out (a glyph's edge, a hairline by 4 - 16 times): not with --noise
  --noise DIR2           a second run of the reference: where the reference differs from itself the comparison is looser, there only, never on the
                         whole: a pixel that differs by more than 2 between the two runs is left out of the whole-frame mean and p99 (their limits stay
                         as they are); a tile's limit is at least 1.5 x what that tile differs by from itself; the band's, the same
Usage: python3 tools/dev/pixguard.py REF_DIR NEW_DIR [--ignore 0,0.27,0.27,0.93] [--down 4] [--noise REF2_DIR] [--mean 0.1] [--p99 2] [--tile 1.0] [--band 0.5] [--diff DIR]
(--diff: keep an enlarged difference picture of each failing frame. env W: the window's css width, default 1711)"""
import os
import sys

import numpy as np
from PIL import Image


DOWN = 1


def load(p):
    a = np.asarray(Image.open(p).convert("RGB"), dtype=np.float32)
    if DOWN > 1:
        h, w, _ = a.shape
        a = a[:h // DOWN * DOWN, :w // DOWN * DOWN].reshape(h // DOWN, DOWN, w // DOWN, DOWN, 3).mean(axis=(1, 3))
    return a


def tiles(g, keep, t):
    """the mean of g (H x W) over each t x t tile, over the pixels kept; tiles under half kept are None. -> (means array, tile size)"""
    H, W = g.shape
    ny, nx = H // t, W // t
    gg = (g * keep)[:ny * t, :nx * t].reshape(ny, t, nx, t).sum(axis=(1, 3))
    kk = keep[:ny * t, :nx * t].reshape(ny, t, nx, t).sum(axis=(1, 3))
    m = np.where(kk >= t * t / 2, gg / np.maximum(kk, 1), np.nan)
    return m


def main():
    a, opt, k = [], {}, 1
    while k < len(sys.argv):                                # (an option takes the next word; the rest are directories)
        if sys.argv[k].startswith("--") and k + 1 < len(sys.argv):
            opt[sys.argv[k]] = sys.argv[k + 1]
            k += 2
        else:
            a.append(sys.argv[k])
            k += 1
    if len(a) < 2:
        print(__doc__)
        return 2
    global DOWN
    DOWN = int(opt.get("--down", 1))
    if DOWN > 1 and "--noise" in opt:
        print("--down and --noise together: no (the average takes out what the noise is there to find, and the tiles' and the band's limits lose their meaning)")
        return 2
    ref, new = a[0], a[1]
    mmax, pmax = float(opt.get("--mean", 0.1)), float(opt.get("--p99", 2))
    tmax, bmax = float(opt.get("--tile", 1.0)), float(opt.get("--band", 0.5))
    CW = float(os.environ.get("W", 1711))
    ign = [float(v) for v in opt["--ignore"].split(",")] if "--ignore" in opt else None
    bad = 0
    names = sorted(f for f in os.listdir(new) if f.endswith(".png"))
    for f in names:
        if not os.path.exists(os.path.join(ref, f)):
            print(f"{f:28s} (no reference)")
            continue
        x, y = load(os.path.join(ref, f)), load(os.path.join(new, f))
        if x.shape != y.shape:
            print(f"{f:28s} SIZE {x.shape} vs {y.shape}")
            bad += 1
            continue
        H, W, _ = x.shape
        s = W * DOWN / CW                                   # (pixels of this array to a css px)
        keep = np.ones((H, W), bool)
        if ign and "desk" not in f and "shelf" not in f:
            keep[int(ign[1] * H):int(ign[3] * H), int(ign[0] * W):int(ign[2] * W)] = False
        d = np.abs(x - y)
        px = d.max(axis=2)
        dm = d.mean(axis=2)
        t = max(4, int(round(64 * s)))
        # (the reference against itself: the pixels that move by themselves, and what each tile and the band differ by on their own)
        nz, ntile, nband, extra = np.zeros((H, W), bool), None, 0.0, ""
        book = "desk" not in f and "shelf" not in f
        band = np.zeros((H, W), bool)
        if book:
            half = 60 * s
            band[int(H * .30):int(H * .90), int(W / 2 - half):int(W / 2 + half)] = True
        band &= keep
        if "--noise" in opt and os.path.exists(os.path.join(opt["--noise"], f)):
            nd = np.abs(x - load(os.path.join(opt["--noise"], f)))
            nz = nd.max(axis=2) > 2
            ntile = tiles(nd.mean(axis=2), keep, t)
            nband = float(nd.mean(axis=2)[band].mean()) if band.any() else 0.0
            extra = f"  | the reference differs from itself: {nz[keep].mean() * 100:.2f}% of pixels moving, tiles up to {np.nanmax(ntile):.2f}, band {nband:.2f}"
        k2 = keep & ~nz
        mean, p99, mx = dm[k2].mean(), np.percentile(px[k2], 99), px[keep].max()
        frac = (px[keep] > 8).mean() * 100
        tm = tiles(dm, keep, t)
        lim = np.full(tm.shape, tmax)
        if ntile is not None:
            lim = np.maximum(lim, 1.5 * ntile)
        over = np.nan_to_num(tm - lim, nan=-1e9)
        wi = np.unravel_index(np.nanargmax(np.where(np.isnan(tm), -1, tm)), tm.shape)
        tw, tl = tm[wi], lim[wi]
        tile_ok = not (over > 0).any()
        if not tile_ok:
            wi = np.unravel_index(np.argmax(over), over.shape)
            tw, tl = tm[wi], lim[wi]
        bm = float(dm[band].mean()) if band.any() else 0.0
        bl = max(bmax, 1.5 * nband)
        ok = mean <= mmax and p99 <= pmax and tile_ok and bm <= bl
        bad += not ok
        why = ("" if mean <= mmax and p99 <= pmax else " whole") + ("" if tile_ok else " tile") + ("" if bm <= bl else " band")
        print(f"{f:28s} mean {mean:6.3f}  p99 {p99:5.1f}  max {mx:3.0f}  >8: {frac:5.2f}%  tile {tw:5.2f}/{tl:.2f} at css ({wi[1] * t / s:.0f},{wi[0] * t / s:.0f})  band {bm:5.2f}/{bl:.2f}  {'ok' if ok else 'FAIL' + why}{extra}")
        if not ok and "--diff" in opt:
            os.makedirs(opt["--diff"], exist_ok=True)
            Image.fromarray(np.clip(px * 8, 0, 255).astype(np.uint8)).resize((W // 3, H // 3)).save(os.path.join(opt["--diff"], f.replace(".png", "-diff.jpg")))
    print(f"{len(names)} frames, {bad} over the limit (mean <= {mmax}, p99 <= {pmax}, a 64 px tile <= {tmax}, the gutter's band <= {bmax}; widened only where the reference's own motion needs it)")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
