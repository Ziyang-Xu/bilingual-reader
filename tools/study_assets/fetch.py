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

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ASSETS = os.path.join(ROOT, "web", "assets")
CACHE = os.path.join(ROOT, "cache")
AGENT = "StudyWindowAssets/1.0 (personal desktop app)"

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
    "horizon": 0.43, "center": 0.49, "span": 0.84,
    # (lamps lit across the water at night: u, v in the photo, size, warmth; where its houses are)
    "lights": [[0.554, 0.325, 0.8, 0.6], [0.5625, 0.359, 1.0, 0.8], [0.567, 0.364, 0.7, 0.4], [0.581, 0.353, 0.9, 0.7],
               [0.594, 0.354, 0.8, 0.9], [0.615, 0.363, 1.2, 0.6], [0.639, 0.362, 0.8, 0.8], [0.602, 0.386, 1.0, 1.0],
               [0.757, 0.344, 0.7, 0.5], [0.776, 0.351, 1.1, 0.8], [0.786, 0.350, 0.9, 0.7], [0.766, 0.363, 0.8, 0.9],
               [0.790, 0.361, 0.7, 0.6], [0.804, 0.359, 0.9, 0.8], [0.811, 0.359, 0.6, 0.4], [0.824, 0.366, 0.8, 0.7],
               [0.844, 0.370, 0.7, 0.9]],
    # (the water: from the far shore down, and the moon's place in the sky)
    "shore": 0.392, "water": 0.50, "moon": [0.70, 0.115],
    # (a patch of the hedge, u v width height: grown on below the photo's foot, seen past it up close)
    "below": [0.8, 0.72, 0.18, 0.25],
}

PAINTINGS = {
    "wivenhoe": ("John%20Constable%20-%20Wivenhoe%20Park%2C%20Essex%20-%20Google%20Art%20Project.jpg",
                 "John Constable, Wivenhoe Park, Essex (1816). National Gallery of Art, Washington. Public domain."),
    "wanderer": ("Caspar%20David%20Friedrich%20-%20Wanderer%20above%20the%20sea%20of%20fog.jpg",
                 "Caspar David Friedrich, Wanderer above the Sea of Fog (c. 1817). Hamburger Kunsthalle. Public domain."),
    "keelmen": ("Joseph%20Mallord%20William%20Turner%20-%20Keelmen%20Heaving%20in%20Coals%20by%20Moonlight%20-%20Google%20Art%20Project.jpg",
                "J. M. W. Turner, Keelmen Heaving in Coals by Moonlight (1835). National Gallery of Art, Washington. Public domain."),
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
    meta = {k: VIEW[k] for k in ("credit", "horizon", "center", "span", "lights", "shore", "water", "moon", "below")}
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
    for key, (name, credit) in PAINTINGS.items():
        src = os.path.join(CACHE, "paintings", key + ".jpg")
        if not os.path.exists(src):
            fetch(COMMONS + name + "?width=1920", src)
        if not jpeg(src):
            os.remove(src)
            sys.exit("%s fetched is not a picture; try again later" % key)
        subprocess.run(["sips", "-Z", "1400", "-s", "formatOptions", "88", src, "--out", os.path.join(out, key + ".jpg")],
                       check=True, capture_output=True)
        credits[key] = credit
    with open(os.path.join(out, "paintings.json"), "w") as f:
        json.dump(credits, f, indent=1, ensure_ascii=False)
    say("the paintings are in web/assets/paintings (reload the reader)")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", nargs="?", choices=["window", "paintings"])
    ap.add_argument("photo", nargs="?")
    ap.add_argument("--horizon", type=float)
    ap.add_argument("--center", type=float)
    ap.add_argument("--span", type=float)
    ap.add_argument("--credit")
    a = ap.parse_args()
    if sys.platform != "darwin":
        sys.exit("macOS only (the depth is worked out with CoreML)")
    os.makedirs(CACHE, exist_ok=True)
    if a.what in (None, "window"):
        window(a.photo, a)
    if a.what in (None, "paintings"):
        paintings()


if __name__ == "__main__":
    main()
