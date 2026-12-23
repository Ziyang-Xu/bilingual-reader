#!/usr/bin/env python3
"""The moon over the balcony: its near side as the Lunar Reconnaissance Orbiter mapped it (NASA's Scientific Visualization
Studio, CGI Moon Kit, public domain), seen from here, full. Written to web/img/moon.jpg.

    python3 tools/study_assets/build_moon.py"""
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fetch  # noqa: E402

# (as fine as the field glass shows it: web/shelf.js, GLASS)
URL = "https://assets.science.nasa.gov/dynamicimage/assets/science/cds/svs/a000000/a004700/a004720/lroc_color_poles_4k.tif?w=4096"
N, OVER = 384, 4


def main():
    p = os.path.join(fetch.CACHE, "view", "moon", "lroc_color_poles_4k.jpg")
    if not os.path.exists(p):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        fetch.fetch(URL, p)
    a = np.asarray(Image.open(p).convert("RGB"), np.float32)
    h, w = a.shape[:2]
    n = N * OVER
    v, u = (np.mgrid[0:n, 0:n] + .5) / n * 2 - 1
    r = np.sqrt(u * u + v * v)
    k = np.minimum(1, .9985 / np.maximum(r, 1e-6))                 # (past its edge the edge goes on: nothing dark drawn into it)
    u, v = u * k, v * k
    z = np.sqrt(np.maximum(0, 1 - u * u - v * v))
    x, y = (np.arctan2(u, z) / np.pi / 2 + .5) * w - .5, (np.arcsin(v) / np.pi + .5) * h - .5
    x0, y0 = np.floor(x).astype(int), np.clip(np.floor(y).astype(int), 0, h - 2)
    fx, fy = (x - x0)[..., None], np.clip(y - y0, 0, 1)[..., None]
    q = lambda i, j: a[y0 + j, (x0 + i) % w]
    c = (q(0, 0) * (1 - fx) + q(1, 0) * fx) * (1 - fy) + (q(0, 1) * (1 - fx) + q(1, 1) * fx) * fy
    c = c.reshape(N, OVER, N, OVER, 3).mean((1, 3))
    c = np.clip((c / 255 / np.percentile(c / 255, 97)) ** .9, 0, 1) * 250
    out = os.environ.get("OUT") or os.path.join(HERE, "..", "..", "web", "img", "moon.jpg")
    Image.fromarray(c.astype(np.uint8)).save(out, quality=88)
    print(os.path.getsize(out), "bytes")


if __name__ == "__main__":
    main()
