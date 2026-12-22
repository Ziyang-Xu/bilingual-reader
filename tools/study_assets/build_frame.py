#!/usr/bin/env python3
"""The gilt frame of the landscapes on the study's left wall: French, in the Regency style of Louis XV (Metropolitan Museum of
Art 1975.1.2247, Robert Lehman Collection; public domain), from its photograph. One half of one side, from a corner to the
flower at its middle, laid straight: web/frame.js makes a frame of any shape of it, turned about its corners and its flowers.
  -> web/assets/iron/frame.webp  its gilding (rgb) and outline (alpha); frame_n.jpg  its relief as normals; frame.json its measures

  uv run --with numpy,pillow,scipy build_frame.py [DIR]    DIR: where the photograph is kept (cache/ironwork); fetched
"""
import json, os, sys, urllib.request
import numpy as np
from PIL import Image
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../../web/assets/iron')
URL = 'https://images.metmuseum.org/CRDImages/rl/original/SF-1975-1-2247.jpg'
# in the photograph turned so that its left side lies along the top: the line of the rail's outer edge and the line of the sight
# edge (where the linen begins), each by two points; the corner of the sight edge; the middle of the flower
RAIL, SIGHT = ((520, 88), (1960, 98)), ((420, 378), (1960, 384))
CORNER, MID = 410, 1236
UP = 1.5                                                  # (px of the picture to one of the photograph)
RISE = 48                                                 # (what the corners stand out beyond the rail)

def main(d):
    os.makedirs(d, exist_ok=True); f = os.path.join(d, 'frame.jpg')
    if not os.path.exists(f):
        open(f, 'wb').write(urllib.request.urlopen(urllib.request.Request(URL, headers={'User-Agent': 'study-assets-fetch/1.0'}), timeout=90).read())
    a = np.asarray(Image.open(f).convert('L').rotate(-90, expand=True), float)
    line = lambda p, x: p[0][1] + (x - p[0][0]) * (p[1][1] - p[0][1]) / (p[1][0] - p[0][0])
    wide = np.mean([line(SIGHT, x) - line(RAIL, x) for x in (CORNER, MID)])
    x0 = CORNER - wide - RISE
    X = np.arange(0, MID - x0, 1 / UP) + x0; V = np.arange(-RISE, wide, 1 / UP) / wide
    top, bot = line(RAIL, X), line(SIGHT, X)
    Y = top[None] + (bot - top)[None] * V[:, None]
    g = nd.map_coordinates(a, [Y, np.broadcast_to(X, Y.shape)], order=3, mode='nearest')
    # the outline: the wall behind is smooth and pale; whatever is carved is not
    rough = nd.gaussian_filter(np.abs(g - nd.gaussian_filter(g, 3)), 3)
    wall = (nd.gaussian_filter(g, 1.5) > 168) & (rough < 7)
    lab, _ = nd.label(wall); edge = set(lab[0]) | set(lab[:, 0]); edge.discard(0)
    out = np.isin(lab, list(edge))
    out = nd.binary_opening(nd.binary_dilation(out, iterations=2), iterations=2)
    solid = nd.binary_fill_holes(~out); lab, n = nd.label(solid)
    solid = lab == 1 + np.argmax(nd.sum(solid, lab, range(1, n + 1)))
    alpha = np.clip(nd.gaussian_filter(nd.binary_erosion(solid, iterations=3, border_value=1).astype(float), 1.2) * 2 - .75, 0, 1)   # (within its pale rim)
    # its own light evened out (that of the photographer's lamp, over a span wider than a leaf), then as old water gilding:
    # bole and dirt in the hollows, gold, the burnish of what stands proud
    w = solid.astype(float); mean = lambda s: nd.gaussian_filter(g * w, s) / np.maximum(nd.gaussian_filter(w, s), 1e-3)
    dev = np.sqrt(nd.gaussian_filter((g - mean(40)) ** 2 * w, 60) / np.maximum(nd.gaussian_filter(w, 60), 1e-3))
    # (the leaves' own shapes told more than the grain of the gesso, which is all that is lost across a room)
    t = np.clip(.5 + (.12 * (g - mean(3)) + .36 * (mean(3) - mean(40))) / np.maximum(dev, 8), 0, 1)
    at = [0, .18, .42, .68, 1]
    ramp = np.array([[44, 25, 13], [98, 62, 30], [168, 120, 60], [206, 160, 88], [240, 208, 142]], float)
    rgb = np.stack([np.interp(t, at, ramp[:, k]) for k in range(3)], -1)
    # its relief: what is pale stands up, what is dark is a hollow
    h = nd.gaussian_filter(t, 2) * 7 + nd.gaussian_filter(t, 6) * 16
    n = np.stack([-nd.sobel(h, 1) / 8 * .9, nd.sobel(h, 0) / 8 * .9, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    Image.fromarray(np.dstack([rgb, alpha * 255]).round().astype(np.uint8), 'RGBA').save(os.path.join(OUT, 'frame.webp'), quality=90, method=6, exact=True)
    Image.fromarray(((n * .5 + .5) * 255).round().astype(np.uint8)).save(os.path.join(OUT, 'frame_n.jpg'), quality=92, subsampling=0)
    far = nd.uniform_filter(t, 11) + 9 * (nd.minimum_filter(alpha, 41) < 1); dark = np.unravel_index(np.argmin(far), far.shape)   # (a spot of bole, for the edge)
    json.dump({'dark': [float(dark[1] / UP), float(dark[0] / UP)], 'w': g.shape[1] / UP, 'h': g.shape[0] / UP, 'rail': wide, 'rise': RISE, 'corner': CORNER - x0, 'credit': 'The Metropolitan Museum of Art, 1975.1.2247 (public domain)'}, open(os.path.join(OUT, 'frame.json'), 'w'))
    print(g.shape, 'rail', wide)

if __name__ == '__main__': main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '../../cache/ironwork'))
