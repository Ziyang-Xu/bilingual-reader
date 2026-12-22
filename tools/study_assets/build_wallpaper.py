#!/usr/bin/env python3
"""The study's wallpaper: the strapwork endpaper of the Kronprinzenwerk (Band 19; web/assets/kpw/end-5.jpg, cut by
build_kpw_ui.py) printed again as a paper of the 1880s would be: three flat inks, close in tone, so that the pictures
hung on it stand out. The scan is small; it is parted into its inks, each enlarged and given a clean edge again.

  build_wallpaper.py        web/assets/pbr/wallpaper/diff.jpg, and its entry in pbr.json (this machine only)
"""
import json, os
import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, '../../web/assets')
K = 6                                                    # (a scan's pixel to so many)
GROUND, STRAP, INK, GLEAM = [np.array(c, float) for c in ((76, 80, 60), (103, 106, 80), (55, 57, 42), (122, 119, 84))]

def step(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)

def big(m, blur):
    """a mask enlarged K times, wrapping, and its edge drawn sharp again"""
    p = 12
    im = Image.fromarray(np.uint8(np.clip(np.pad(m, p, mode='wrap'), 0, 1) * 255))
    im = im.resize((im.width * K, im.height * K), Image.BICUBIC).filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(im, float)[p * K:-p * K, p * K:-p * K] / 255

def main():
    a = np.asarray(Image.open(os.path.join(ASSETS, 'kpw/end-5.jpg')).convert('RGB'), float)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    lum = .3 * r + .59 * g + .11 * b
    ink = step(-lum, -112, -78)                          # (the dark outlines and dots)
    warm = step(r - g, 18, 44)                           # (the salmon ground against the green straps)
    I, G = step(big(ink, 2.2), .36, .6), step(big(warm, 3.2), .4, .6)
    h, w = I.shape
    out = STRAP[None, None] * (1 - G[..., None]) + GROUND[None, None] * G[..., None]
    # (each strap a little paler up its middle, as a block printed over another leaves it)
    mid = step(big(1 - warm, 13), .62, .95)[..., None] * (1 - G[..., None])
    out = out * (1 - .35 * mid) + GLEAM * .35 * mid
    out = out * (1 - .8 * I[..., None]) + INK * .8 * I[..., None]
    # (the paper: its tooth, and the ink taken a little unevenly)
    rng = np.random.default_rng(19)
    n = rng.normal(0, 1, (h, w))
    f = np.fft.rfft2(rng.normal(0, 1, (h, w)))
    fy, fx = np.fft.fftfreq(h)[:, None] * h, np.fft.rfftfreq(w)[None] * w
    slow = np.fft.irfft2(f * np.exp(-(fx ** 2 + fy ** 2) / (2 * 9 ** 2)), (h, w)); slow /= slow.std()
    out *= (1 + .022 * n + .02 * slow)[..., None]
    d = os.path.join(ASSETS, 'pbr/wallpaper'); os.makedirs(d, exist_ok=True)
    im = Image.fromarray(np.uint8(np.clip(out, 0, 255))).resize((1536, 1536), Image.LANCZOS)
    im.save(os.path.join(d, 'diff.jpg'), quality=88)
    f = os.path.join(ASSETS, 'pbr/pbr.json'); meta = json.load(open(f))
    meta['wallpaper'] = {'files': {'diff.jpg': 'wallpaper/diff.jpg'}, 'credit': 'Kronprinzenwerk, Band 19: endpaper (own library)', 'mm': 330}
    json.dump(meta, open(f, 'w'), indent=1)
    print(im.size, 'mean', out.mean((0, 1)).round(1))

if __name__ == '__main__':
    main()
