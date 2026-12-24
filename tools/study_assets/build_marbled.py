"""The marbled paper of the commonplace book's boards (web/assets/marbled/): a real sheet, scanned, never drawn.

Rijksmuseum, Amsterdam, RP-D-00-84, "Ringkiezelmarmer in blauw en bruin", anonymous, 205 x 256 mm
(https://id.rijksmuseum.nl/200139671). The museum's data: CC0 1.0; the image: Public Domain Mark.
The half of the sheet clear of its middle fold is cut out (some 123 x 204 mm: what a board of 150 x 205 shows
beside its leather back). No curve, no retouching: its colours as scanned.

    python3 build_marbled.py <an empty directory for the download> <web/assets/marbled>
"""
import os, sys, urllib.request
from PIL import Image

SRC = 'https://iiif.micr.io/OUJvK/full/max/0/default.jpg'
CUT = (.515, .058, .945, .928)                      # of the picture's width and height: left, top, right, bottom
SIZE = (738, 1224)                                  # 6 px a mm


def main(down, out):
    os.makedirs(down, exist_ok=True); os.makedirs(out, exist_ok=True)
    path = os.path.join(down, 'RP-D-00-84.jpg')
    if not os.path.exists(path):
        req = urllib.request.Request(SRC, headers={'User-Agent': 'study-assets-fetch/1.0'})
        with urllib.request.urlopen(req, timeout=90) as r, open(path, 'wb') as f:
            f.write(r.read())
    im = Image.open(path).convert('RGB')
    w, h = im.size
    im.crop((round(CUT[0] * w), round(CUT[1] * h), round(CUT[2] * w), round(CUT[3] * h))).resize(SIZE, Image.LANCZOS) \
      .save(os.path.join(out, 'board.jpg'), quality=90)


if __name__ == '__main__':
    main(*sys.argv[1:3])
