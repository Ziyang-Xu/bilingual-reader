#!/usr/bin/env python3
"""The bookmark: a woven silk one from Coventry, "Happy May Thy Future Be", 1870 (Cooper Hewitt, Smithsonian Design Museum,
18562425; public domain), from the museum's photograph on Wikimedia Commons. Its ribbon laid straight (its edges are bowed a
little in the photograph), its tassel cut out of the grey felt it lies on.
  -> web/assets/binding/mark.jpg  the ribbon, head to point; tassel.png  the tassel, as wide as the ribbon, from the point down

  uv run --with numpy,pillow,scipy build_bookmark.py [PHOTO]    PHOTO: where it is kept (cache/bookmark/photo.jpg); fetched
"""
import os, sys, urllib.request
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from scipy.interpolate import PchipInterpolator as Curve

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../../web/assets/binding')
URL = 'https://commons.wikimedia.org/wiki/Special:FilePath/Bookmark%2C%20Happy%20May%20Thy%20Future%20Be%2C%201870%20%28CH%2018562425%29.jpg'
# in the photograph: the ribbon's edges (y, x), its head's dip, its shoulders and its point
LEFT = ((78, 107), (230, 104), (700, 82), (1200, 63), (1900, 61), (3115, 88), (3500, 95))
RIGHT = ((78, 899), (230, 896), (700, 886), (1200, 876), (1900, 876), (3115, 889), (3500, 896))
HEAD, DIP, POINT = 78, 24, (490, 3478)
W = 560                                                   # (the ribbon's width, px of the picture)

def main(f):
    if not os.path.exists(f):
        os.makedirs(os.path.dirname(f), exist_ok=True)
        open(f, 'wb').write(urllib.request.urlopen(urllib.request.Request(URL, headers={'User-Agent': 'study-assets-fetch/1.0'}), timeout=90).read())
    a = np.asarray(Image.open(f).convert('RGB'), float)
    l, r = Curve(*zip(*LEFT)), Curve(*zip(*RIGHT)); wide = 806; k = W / wide
    H = round((POINT[1] - HEAD) * k)
    yy, xx = np.mgrid[0:H, 0:W].astype(float); y = HEAD + yy / k; u = (xx + .5) / W
    y = y + (DIP * np.sin(np.pi * u) + 3) * np.clip(1 - yy / k / 420, 0, 1)
    x = l(y) + 3 + (r(y) - l(y) - 6) * u
    s = np.stack([nd.map_coordinates(a[..., c], [y, x], order=3, mode='nearest') for c in range(3)], -1)
    s = s + .45 * (s - np.stack([nd.gaussian_filter(s[..., c], 1.2) for c in range(3)], -1))   # (the weave, softened by the lens)
    # the light of the photograph's room out of it: the ground of the silk one ivory all down (slow changes only)
    s *= np.array([1.05, 1.02, .93])
    s = 255 * (np.clip(s, 0, 255) / 255) ** 1.28; g = s.mean(-1, keepdims=True); s = g + 1.18 * (s - g)      # (small, its letters were pale)
    Image.fromarray(np.clip(s, 0, 255).astype('uint8')).save(os.path.join(OUT, 'mark.jpg'), quality=93, subsampling=0)
    # the tassel: gold on grey, by its colour
    x0, y0, n, h = POINT[0] - wide / 2, POINT[1] - 14, W, round(620 * k)
    yy, xx = np.mgrid[0:h, 0:n].astype(float); at = [y0 + yy / k, x0 + xx / k]
    t = np.stack([nd.map_coordinates(a[..., c], at, order=3, mode='nearest') for c in range(3)], -1)
    sat = (t[..., 0] - t[..., 2]) / np.maximum(t[..., 0], 1)
    al = np.clip((sat - .31) / .15, 0, 1)
    al[:round(15 * k)] *= (np.abs(xx[:round(15 * k)] - n / 2) < 22 * k)                 # (not the ribbon's own point)
    lab, m = nd.label(al > .3); size = nd.sum(al > .3, lab, range(m + 1)); keep = np.isin(lab, np.flatnonzero(size > 260))
    al *= nd.binary_dilation(keep, iterations=2)
    core = al > .8; i = nd.distance_transform_edt(~core, return_distances=False, return_indices=True); t = np.where(core[..., None], t, t[i[0], i[1]])
    Image.fromarray(np.dstack([np.clip(t * [1.04, 1, .95], 0, 255), al * 255]).astype('uint8')).save(os.path.join(OUT, 'tassel.png'), optimize=True)
    print('mark', W, H, H / W, 'tassel', n, h, h / n, 14 * k / W)

main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '../../cache/bookmark/photo.jpg'))
