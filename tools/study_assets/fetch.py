#!/usr/bin/env python3
"""Pictures for the study, into web/assets (kept out of the repository):

  python3 tools/study_assets/fetch.py                  the view out of the window and the paintings
  python3 tools/study_assets/fetch.py window           the view only: Coniston Water from Brantwood
  python3 tools/study_assets/fetch.py window PHOTO [--horizon .5] [--center .5] [--span .85] [--credit TEXT]
                                                       a photograph of your own in the window
  python3 tools/study_assets/fetch.py paintings        the paintings on the walls

--horizon  where the eye's level lies in the photo, from its top (0..1)
--center   the part of the photo put behind the middle of the window, from its left (0..1)
--span     how wide the photo is seen: its width at one unit's distance (.85: a lens of 46 degrees)

The photo's depth is worked out on this Mac by Apple's CoreML build of Depth Anything V2 (small,
49 MB, fetched once into cache/models); your photo goes nowhere. Without these files the study
keeps its own painted garden and pictures.
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ASSETS = os.path.join(ROOT, "web", "assets")
CACHE = os.path.join(ROOT, "cache")
AGENT = "BilingualReaderStudy/1.0 (https://github.com/Ziyang-Xu/bilingual-reader; personal study app)"

MODEL_URL = "https://huggingface.co/apple/coreml-depth-anything-v2-small/resolve/main/DepthAnythingV2SmallF16.mlpackage/"
MODEL_FILES = {                                     # (each as fetched when this was written)
    "Manifest.json": "2883ae290c48fe916dc5ececac03a7d847fa277165a49ef5652fa1d2b9cb55f7",
    "Data/com.apple.CoreML/model.mlmodel": "44ac97a3efcfd52113183fb2862ff59cd0368e9ec2e30a90a54980dd11407042",
    "Data/com.apple.CoreML/weights/weight.bin": "fa60d9b6a155734f59029ebb882fd54e549bfaee3539c1a9cbd2cbbab64a0fed",
}
COMMONS = "https://commons.wikimedia.org/wiki/Special:Redirect/file/"

# the default view: from Brantwood, John Ruskin's house, over Coniston Water to the Old Man
VIEW = {
    "file": "View%20From%20Brantwood%20-%20geograph.org.uk%20-%203478713.jpg",
    "credit": "View from Brantwood over Coniston Water. Photograph by Peter Trimming, CC BY-SA 2.0 "
              "(geograph.org.uk/photo/3478713), via Wikimedia Commons.",
    "horizon": 0.43, "center": 0.375, "span": 0.84,
    # (lamps lit across the water at night: u, v in the photo, size, warmth; where its houses are)
    "lights": [[0.554, 0.325, 0.8, 0.6], [0.5625, 0.359, 1.0, 0.8], [0.567, 0.364, 0.7, 0.4], [0.581, 0.353, 0.9, 0.7],
               [0.594, 0.354, 0.8, 0.9], [0.615, 0.363, 1.2, 0.6], [0.639, 0.362, 0.8, 0.8], [0.602, 0.386, 1.0, 1.0],
               [0.757, 0.344, 0.7, 0.5], [0.776, 0.351, 1.1, 0.8], [0.786, 0.350, 0.9, 0.7], [0.766, 0.363, 0.8, 0.9],
               [0.790, 0.361, 0.7, 0.6], [0.804, 0.359, 0.9, 0.8], [0.811, 0.359, 0.6, 0.4], [0.824, 0.366, 0.8, 0.7],
               [0.844, 0.370, 0.7, 0.9]],
    # (the water: from the far shore down, and the moon's place in the sky)
    "shore": 0.392, "water": 0.50, "moon": [0.52, 0.10],
}

PAINTINGS = {
    "wivenhoe": (
        "John%20Constable%20-%20Wivenhoe%20Park%2C%20Essex%20-%20Google%20Art%20Project.jpg",
        "John Constable, Wivenhoe Park, Essex (1816). National Gallery of Art, Washington. Public domain.",
    ),
    "karl": (
        [
            "Theodor%20Mayerhofer%20Kaiser%20Karl%20I%20von%20%C3%B6sterreich%201917.jpg",
            "John%20Quincy%20Adams%20-%20Kaiser%20Karl%20I.%20von%20%C3%96sterreich%20-%203718%20-%20Kunsthistorisches%20Museum.jpg",
            "Karl%20I.%2C%20Kaiser%20von%20%C3%96sterreich%20(1887-1922).jpg",
        ],
        "Emperor Karl I of Austria (1917 portrait, Theodor Mayerhofer). Public domain, via Wikimedia Commons.",
    ),
    "zita": (
        [
            "Kaiserin%20Zita%20von%20%C3%96sterreich%201917.jpg",
            "Kaiserin%20Zita.jpg",
            "Zita%20magyar%20kir%C3%A1lyn%C3%A9.jpg",
        ],
        "Empress Zita of Austria (1917 portrait, Theodor Mayerhofer). Public domain, via Wikimedia Commons.",
    ),
    "otto": (
        [
            "Otto%20von%20Habsburg2.jpg",
        ],
        "Otto von Habsburg. CC0 Public Domain, via Wikimedia Commons.",
    ),
}

# Historical world boundary snapshots (aourednik/historical-basemaps, GPL-3.0, personal use; kept out of git)
HISTORICAL_RAW = "https://raw.githubusercontent.com/aourednik/historical-basemaps/master/geojson/"
MAP_YEARS = [
    (1650, "world_1650.geojson"),
    (1715, "world_1715.geojson"),
    (1783, "world_1783.geojson"),
    (1800, "world_1800.geojson"),
    (1815, "world_1815.geojson"),
    (1880, "world_1880.geojson"),
    (1914, "world_1914.geojson"),
    (1920, "world_1920.geojson"),
    (1938, "world_1938.geojson"),
    (1945, "world_1945.geojson"),
    (1994, "world_1994.geojson"),
    (2010, "world_2010.geojson"),
]
# Natural Earth 110m rivers (public domain)
RIVERS_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_rivers_lake_centerlines.geojson"

# Poly Haven CC0 1k PBR textures (personal use; kept out of git in web/assets/pbr/); the walnuts are build_walnut.py's,
# the wallpaper build_wallpaper.py's: materials() keeps their entries in pbr.json
PBR_ASSETS = {
    "leather": (
        "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brown_leather/",
        {
            "diff.jpg": "brown_leather_albedo_1k.jpg",
            "nor.jpg": "brown_leather_nor_gl_1k.jpg",
            "rough.jpg": "brown_leather_rough_1k.jpg",
        },
        "Poly Haven: brown_leather (CC0)",
    ),
    # (old brass, stained and scratched: a pack, its pictures taken out of it)
    "old_brass": (
        "https://ambientcg.com/get?file=Metal007_1K-JPG.zip",
        {
            "diff.jpg": "Metal007_1K-JPG_Color.jpg",
            "nor.jpg": "Metal007_1K-JPG_NormalGL.jpg",
            "rough.jpg": "Metal007_1K-JPG_Roughness.jpg",
        },
        "ambientCG: Metal007 (CC0)",
    ),
}


def say(msg):
    print(msg, flush=True)


def fetch(url, path, sha=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    say("fetching %s" % url.split("/")[-1].split("?")[0])
    req = urllib.request.Request(url, headers={"User-Agent": AGENT})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=120) as r, open(path + ".part", "wb") as f:
                shutil.copyfileobj(r, f)
            break
        except Exception as e:                      # (Wikimedia asks to be asked slowly)
            if attempt == 2:
                sys.exit("could not fetch %s: %s" % (url, e))
            time.sleep(45)
    if sha:
        h = hashlib.sha256(open(path + ".part", "rb").read()).hexdigest()
        if h != sha:
            os.remove(path + ".part")
            sys.exit("%s is not the file expected (sha256 %s)" % (url, h))
    os.replace(path + ".part", path)
    time.sleep(3)


def jpeg(path):
    with open(path, "rb") as f:
        return f.read(3) == b"\xff\xd8\xff"


def jpeg_at(path):
    return os.path.exists(path) and jpeg(path)


def model():
    d = os.path.join(CACHE, "models", "DepthAnythingV2SmallF16.mlpackage")
    for name, sha in MODEL_FILES.items():
        p = os.path.join(d, name)
        if not os.path.exists(p):
            fetch(MODEL_URL + name, p, sha)
    return d


def tool():
    src = os.path.join(ROOT, "tools", "study_assets", "view_depth.swift")
    out = os.path.join(CACHE, "bin", "view_depth")
    if not os.path.exists(out) or os.path.getmtime(out) < os.path.getmtime(src):
        os.makedirs(os.path.dirname(out), exist_ok=True)
        say("compiling the depth tool (once)")
        subprocess.run(["swiftc", "-O", src, "-o", out + ".tmp"], check=True)
        os.replace(out + ".tmp", out)
    return out


def window(photo=None, opts=None):
    meta = {k: VIEW[k] for k in ("credit", "horizon", "center", "span", "lights", "shore", "water", "moon")}
    if photo is None:
        photo = os.path.join(CACHE, "view", "brantwood.jpg")
        if not os.path.exists(photo):
            fetch(COMMONS + VIEW["file"] + "?width=3000", photo)
        if not jpeg(photo):
            os.remove(photo)
            sys.exit("the view fetched is not a photograph; try again later")
    else:
        photo = os.path.abspath(photo)
        meta = {"credit": opts.credit or os.path.basename(photo), "horizon": 0.5, "center": 0.5, "span": 0.85,
                "lights": [], "shore": 0, "water": 0, "moon": [0.68, 0.1]}
    for k in ("horizon", "center", "span"):
        v = getattr(opts, k, None) if opts else None
        if v is not None:
            meta[k] = v
    t, m = tool(), model()
    out = os.path.join(ASSETS, "view")
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        say("working out the depth of the view")
        r = subprocess.run([t, m, photo, tmp, "--width", "2560"], check=True, capture_output=True, text=True)
        size = json.loads(r.stdout.strip().splitlines()[-1])
        os.makedirs(out, exist_ok=True)
        for name in ("view.jpg", "depth.png"):
            os.replace(os.path.join(tmp, name), os.path.join(out, name))
    meta.update(photo="view.jpg", depth="depth.png", aspect=size["width"] / size["height"], made=int(time.time()))
    with open(os.path.join(out, "view.json"), "w") as f:
        json.dump(meta, f, indent=1)
    say("the view is in web/assets/view (reload the reader)")


def paintings():
    out = os.path.join(ASSETS, "paintings")
    os.makedirs(out, exist_ok=True)
    credits = {}
    for key, (names, credit) in PAINTINGS.items():
        if isinstance(names, str):
            names = [names]
        src = os.path.join(CACHE, "paintings", key + ".jpg")
        if not os.path.exists(src) or not jpeg(src):
            ok = False
            for name in names:
                try:
                    fetch(COMMONS + name + "?width=1600", src)
                    if jpeg(src):
                        ok = True
                        break
                    os.remove(src)
                except SystemExit:
                    if os.path.exists(src):
                        os.remove(src)
            if not ok:
                say("warning: could not fetch portrait %s (keeping fallback)" % key)
                continue
        subprocess.run(["sips", "-Z", "1400", "-s", "formatOptions", "88", src, "--out", os.path.join(out, key + ".jpg")],
                       check=True, capture_output=True)
        credits[key] = credit
    with open(os.path.join(out, "paintings.json"), "w") as f:
        json.dump(credits, f, indent=1, ensure_ascii=False)
    say("the portraits are in web/assets/paintings (reload the reader)")


def materials():
    out = os.path.join(ASSETS, "pbr")
    os.makedirs(out, exist_ok=True)
    index = os.path.join(out, "pbr.json")
    try:
        with open(index) as f:
            meta = json.load(f)
    except (OSError, ValueError):
        meta = {}
    for key, (base_url, files, credit) in PBR_ASSETS.items():
        sub = os.path.join(out, key)
        os.makedirs(sub, exist_ok=True)
        got = {}
        if meta.get(key, {}).get("credit", credit) != credit:      # (another picture than the one here before)
            for local_name in files:
                if os.path.exists(os.path.join(sub, local_name)):
                    os.remove(os.path.join(sub, local_name))
        if ".zip" in base_url and not all(jpeg_at(os.path.join(sub, n)) for n in files):
            pack = os.path.join(CACHE, key + ".zip")
            try:
                fetch(base_url, pack)
                with zipfile.ZipFile(pack) as z:
                    for local_name, name in files.items():
                        with open(os.path.join(sub, local_name), "wb") as f:
                            f.write(z.read(name))
                os.remove(pack)
            except (SystemExit, KeyError, zipfile.BadZipFile) as e:
                say("no %s: %s" % (key, e))
        for local_name, remote_name in files.items():
            dst = os.path.join(sub, local_name)
            if not jpeg_at(dst) and ".zip" not in base_url:
                try:
                    fetch(base_url + remote_name, dst)
                except SystemExit:
                    if os.path.exists(dst):
                        os.remove(dst)
                    continue
            if jpeg_at(dst):
                got[local_name] = f"{key}/{local_name}"
        if got:
            meta[key] = {"files": got, "credit": credit}
    with open(index, "w") as f:
        json.dump(meta, f, indent=1, ensure_ascii=False)
    if not all(os.path.exists(os.path.join(out, wood, "diff.jpg")) for wood in ("walnut", "oak")):
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "build_walnut.py"), tmp], check=False)
    say("the PBR textures are in web/assets/pbr (reload the reader)")
    card = os.path.join(os.path.dirname(out), "postcard")
    if not all(os.path.exists(os.path.join(card, n)) for n in ("front.jpg", "paper.jpg")):
        subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "build_postcard.py"), card], check=False)


def simplify_ring(ring, tol=0.22):
    """Fast decimation + rounding to keep historical GeoJSON compact and 60fps in 2D canvas."""
    if len(ring) <= 4:
        return [[round(p[0], 2), round(p[1], 2)] for p in ring]
    out = [ring[0]]
    lx, ly = ring[0][0], ring[0][1]
    for p in ring[1:-1]:
        if abs(p[0] - lx) >= tol or abs(p[1] - ly) >= tol:
            out.append(p)
            lx, ly = p[0], p[1]
    out.append(ring[-1])
    if len(out) < 4:
        out = [ring[0], ring[len(ring) // 3], ring[(2 * len(ring)) // 3], ring[-1]]
    return [[round(p[0], 2), round(p[1], 2)] for p in out]


def compact_geojson(src_path, dst_path, tol=0.22):
    data = json.load(open(src_path, encoding="utf-8"))
    feats = []
    for f in data.get("features", []):
        geom = f.get("geometry")
        if not geom:
            continue
        t = geom.get("type")
        props = f.get("properties") or {}
        name = props.get("NAME") or props.get("SUBJECTO") or props.get("name") or ""
        if t == "Polygon":
            coords = [simplify_ring(r, tol) for r in geom["coordinates"]]
            coords = [r for r in coords if len(r) >= 4]
            if not coords:
                continue
        elif t == "MultiPolygon":
            coords = []
            for poly in geom["coordinates"]:
                pr = [simplify_ring(r, tol) for r in poly]
                pr = [r for r in pr if len(r) >= 4]
                if pr:
                    coords.append(pr)
            if not coords:
                continue
        elif t == "LineString":
            coords = simplify_ring(geom["coordinates"], tol * 0.7)
            if len(coords) < 2:
                continue
        elif t == "MultiLineString":
            coords = [simplify_ring(r, tol * 0.7) for r in geom["coordinates"]]
            coords = [r for r in coords if len(r) >= 2]
            if not coords:
                continue
        else:
            continue
        feats.append({"n": name, "t": t[0] + (t[5] if t.startswith("Multi") else ""), "c": coords})
    with open(dst_path, "w", encoding="utf-8") as fh:
        json.dump({"f": feats}, fh, separators=(",", ":"), ensure_ascii=False)


def historical_map():
    out = os.path.join(ASSETS, "map")
    cache_dir = os.path.join(CACHE, "map")
    os.makedirs(out, exist_ok=True)
    os.makedirs(cache_dir, exist_ok=True)
    manifest = {"years": {}, "credit": "Historical borders: aourednik/historical-basemaps (GPL-3.0, personal use); Rivers: Natural Earth (Public Domain)."}
    for yr, fname in MAP_YEARS:
        raw = os.path.join(cache_dir, fname)
        if not os.path.exists(raw):
            try:
                fetch(HISTORICAL_RAW + fname, raw)
            except SystemExit:
                say("warning: skipped map year %s" % yr)
                continue
        dst = os.path.join(out, f"y{yr}.json")
        compact_geojson(raw, dst, tol=0.22)
        manifest["years"][str(yr)] = f"y{yr}.json"
    rivers_raw = os.path.join(cache_dir, "rivers.geojson")
    if not os.path.exists(rivers_raw):
        try:
            fetch(RIVERS_URL, rivers_raw)
        except SystemExit:
            say("warning: skipped rivers layer")
    if os.path.exists(rivers_raw):
        compact_geojson(rivers_raw, os.path.join(out, "rivers.json"), tol=0.25)
        manifest["rivers"] = "rivers.json"
    with open(os.path.join(out, "map.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=1, ensure_ascii=False)
    say("the historical map data is in web/assets/map (reload the reader)")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", nargs="?", choices=["window", "paintings", "materials", "map", "all"])
    ap.add_argument("photo", nargs="?")
    ap.add_argument("--horizon", type=float)
    ap.add_argument("--center", type=float)
    ap.add_argument("--span", type=float)
    ap.add_argument("--credit")
    a = ap.parse_args()
    if sys.platform != "darwin" and a.what in (None, "window", "all"):
        sys.exit("macOS only for window depth (worked out with CoreML)")
    os.makedirs(CACHE, exist_ok=True)
    if a.what in (None, "window", "all"):
        window(a.photo, a)
    if a.what in (None, "paintings", "all"):
        paintings()
    if a.what in ("materials", "all"):
        materials()
    if a.what in ("map", "all"):
        historical_map()


if __name__ == "__main__":
    main()
