#!/usr/bin/env python3
"""The stars over the balcony: those the bare eye sees from Vienna, out of the Yale Bright Star Catalogue
(5th ed., Hoffleit & Warren, public domain), packed into web/stars.js.

    python3 tools/study_assets/build_stars.py

Six bytes a star, the brightest first: right ascension and declination (J2000, 16 bits each), magnitude, colour index."""
import base64
import gzip
import os
import re
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fetch  # noqa: E402

URL = "http://tdc-www.harvard.edu/catalogs/bsc5.dat.gz"
FAINT, LOW = 5.8, -41.0                       # (no fainter; none that never rises at Vienna)


def main():
    p = os.path.join(fetch.CACHE, "view", "stars", "bsc5.gz")
    if not os.path.exists(p):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        fetch.fetch(URL, p)
    stars = []
    for line in gzip.open(p, "rt", encoding="latin-1"):
        try:
            ra = int(line[75:77]) + int(line[77:79]) / 60 + float(line[79:83]) / 3600
            dec = (int(line[84:86]) + int(line[86:88]) / 60 + int(line[88:90]) / 3600) * (-1 if line[83] == "-" else 1)
            mag = float(line[102:107])
        except ValueError:                    # (a nova, a cluster: numbered, with no place given)
            continue
        bv = float(line[109:114]) if line[109:114].strip() else .4
        if mag <= FAINT and dec > LOW:
            stars.append((mag, ra, dec, bv))
    stars.sort()
    raw = b"".join(struct.pack("<HHBB", round(ra / 24 * 65535), round((d + 90) / 180 * 65535), max(0, min(255, round((m + 2) * 32))), max(0, min(255, round((bv + .4) * 100))))
                   for m, ra, d, bv in stars)
    out = os.path.join(HERE, "..", "..", "web", "stars.js")
    text = open(out, encoding="utf-8").read()
    text, n = re.subn(r"const PACKED = '[^']*'", "const PACKED = '" + base64.b64encode(raw).decode() + "'", text)
    assert n == 1
    open(out, "w", encoding="utf-8").write(text)
    print(len(stars), "stars,", len(raw), "bytes")


if __name__ == "__main__":
    main()
