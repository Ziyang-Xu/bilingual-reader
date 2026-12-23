#!/usr/bin/env python3
"""The ornament of the study's cornice: scrolls and flowers in plaster along its cove, from the carving of the gilt frame of the
landscapes (build_frame.py: Metropolitan Museum of Art 1975.1.2247, public domain), its rail between the corner and the middle.
  web/assets/iron/frame.webp, frame_n.jpg  ->  web/assets/iron/cove.jpg   r, g: its relief as normals; b: the photograph's own lights and darks

  uv run --with numpy,pillow,scipy build_cove.py
"""
import os
import numpy as np
from PIL import Image
from scipy import ndimage as nd

A = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../web/assets/iron')
X0, Y0, Y1 = 655, 84, 340                                 # (of frame.webp: between two sprigs, where it is turned over; the carved rail)

def main():
    rgb = np.asarray(Image.open(os.path.join(A, 'frame.webp')).convert('RGB'), float)[Y0:Y1, X0:]
    t = rgb @ [.3, .6, .1]; t = np.clip((t - 30) / 185, 0, 1)
    s = lambda a, k: nd.gaussian_filter(a, k, mode='mirror')
    # plaster, many times painted: no grain of the gesso, no edge sharper than a coat of limewash leaves it
    h = s(t, 3) * 8 + s(t, 6) * 16 + s(t, 14) * 12
    v = np.arange(h.shape[0]) / (h.shape[0] - 1); fade = np.clip(np.minimum(v, 1 - v) / .09, 0, 1); fade = (fade * fade * (3 - 2 * fade))[:, None]
    n = np.stack([-nd.sobel(h, 1, mode='mirror') / 8 * 1.1, nd.sobel(h, 0, mode='mirror') / 8 * 1.1], -1) * fade[..., None]
    n /= np.sqrt(1 + (n ** 2).sum(-1, keepdims=True))
    tone = np.clip(.62 + .95 * (s(t, 1.1) - s(t, 40)), 0, 1); tone = .62 + (tone - .62) * fade      # (.62: the plain plaster about it)
    out = np.dstack([n * .5 + .5, tone]) * 255
    im = Image.fromarray(out.round().clip(0, 255).astype(np.uint8)).resize((1024, 256), Image.LANCZOS)
    im.save(os.path.join(A, 'cove.jpg'), quality=90, subsampling=0)
    print(im.size, os.path.getsize(os.path.join(A, 'cove.jpg')), 'mm of a period to one of its height', 2 * h.shape[1] / h.shape[0])

if __name__ == '__main__': main()
