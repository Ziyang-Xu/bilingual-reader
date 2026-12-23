#!/usr/bin/env python3
"""The woods either side of the Gloriette's forecourt, as they are seen from the balcony: the orthophoto (build_view_schoenbrunn.py, plan.jpg) knows
their crowns from above only, and stood up from it they had no sides. So trees are planted where it shows woods, and rendered once from
where the eye stands: they are 65 m away and more, a step on the balcony hardly moves them.

    python3 tools/study_assets/build_view_woods.py          (after build_view_schoenbrunn.py; Blender does the rendering)

Writes web/assets/view/woods.webp: the left side over the right one, each going outward from straight ahead (its azimuth and elevation evenly
spread), clear where no tree is; and adds what outdoor.js wants to know of it to view.json.
Trees: Tree Small 02 and Island Tree 01, Poly Haven, CC0.
"""
import json, math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
KEEP = os.path.join(ROOT, "cache", "view", "trees")
VIEW = os.path.join(ROOT, "web", "assets", "view")
AZ = (20.0, 95.0)                            # degrees from straight ahead, outward
EL = (-29.0, -4.0)                           # degrees from level
PX = 40                                      # pixels to the degree
TREES = {"tree_small_02": "tree_small_02_LOD0", "island_tree_01": "island_tree_01_LOD0"}


# ---- in Blender: python knows nothing here but bpy and numpy
def render(spec):
    import bpy, random
    from mathutils import Vector
    s = json.load(open(spec))
    kinds = []
    for name, ob in TREES.items():
        if ob not in bpy.data.objects:
            with bpy.data.libraries.load(os.path.join(KEEP, name, name + ".blend")) as (src, dst):
                dst.objects = [ob]
        kinds.append(bpy.data.objects[ob].data)
    sc = bpy.data.scenes.new("woods")
    bpy.context.window.scene = sc
    for x, y, k, size, wide, turn, lean, sunk in s["trees"]:
        o = bpy.data.objects.new("t", kinds[k])
        low = min(v[2] for v in bpy.data.objects[list(TREES.values())[k]].bound_box)
        o.location = (x, y, -low * size - sunk)
        o.scale = (size * wide, size * wide, size)
        o.rotation_euler = (lean, 0, turn)
        sc.collection.objects.link(o)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle, sun.data.color = 5.0, .012, (1, .93, .8)
    sun.rotation_euler = Vector(s["sun"]).to_track_quat("Z", "Y").to_euler()
    sc.collection.objects.link(sun)
    w = sc.world = bpy.data.worlds.new("sky")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (.62, .74, .95, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = .85
    cam = bpy.data.objects.new("eye", bpy.data.cameras.new("eye"))
    cam.location = (0, 0, s["high"])
    cam.rotation_euler = (math.pi / 2, 0, 0)
    c = cam.data
    c.type, c.panorama_type, c.clip_end = "PANO", "EQUIRECTANGULAR", 1000
    sc.collection.objects.link(cam)
    sc.camera = cam
    r = sc.render
    r.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"
    p.get_devices()
    for d in p.devices: d.use = True
    sc.cycles.device = "GPU"
    sc.cycles.samples, sc.cycles.use_denoising, sc.cycles.max_bounces, sc.cycles.transparent_max_bounces = s["samples"], False, 5, 24
    r.film_transparent = True
    r.image_settings.file_format, r.image_settings.color_mode, r.image_settings.color_depth = "PNG", "RGBA", "16"
    sc.view_settings.view_transform = "Standard"
    r.resolution_x, r.resolution_y, r.resolution_percentage = round((AZ[1] - AZ[0]) * PX), round((EL[1] - EL[0]) * PX), s["percent"]
    c.latitude_min, c.latitude_max = math.radians(EL[0]), math.radians(EL[1])
    for side, name in ((-1, "left"), (1, "right")):
        a = sorted((side * AZ[0], side * AZ[1]))
        c.longitude_min, c.longitude_max = math.radians(a[0]), math.radians(a[1])
        r.filepath = os.path.join(s["out"], name + ".png")
        bpy.ops.render.render(write_still=True, scene=sc.name)


# ---- outside it
def plant(meta):
    """where they stand: over the woods of the plan, and on past what it holds of them, no two too close; as high as the plan says"""
    import numpy as np
    from PIL import Image
    form = np.asarray(Image.open(os.path.join(VIEW, "woods.png")), np.float32) / 255
    x0, y0, w, d = meta["planAt"]
    h_, w_ = form.shape
    rng = np.random.default_rng(1780)

    def wood(x, y):
        if y > y0 + d - 4: return .72 if abs(x) > 72 + (y - y0 - d) * .1 else 0
        if abs(x) > 131: return .72
        i, j = int((x - x0) / w * w_), int((1 - (y - y0) / d) * h_)
        r = 3                                # (a crown reaches past its trunk: that much in from the edge)
        ok = all(form[min(max(j + b, 0), h_ - 1), min(max(i + a, 0), w_ - 1)] > .3 for a, b in ((-r * 4, 0), (r * 4, 0), (0, -r * 4), (0, r * 4)))
        return form[min(max(j, 0), h_ - 1), min(max(i, 0), w_ - 1)] if ok else 0
    at, out = [], []
    for _ in range(90000):
        x, y = rng.uniform(-230, 230), rng.uniform(-25, 215)
        if math.hypot(x, y) > 235 or abs(x) < 55: continue
        k = wood(x, y)
        if not k: continue
        tall = float(np.clip(k * 20 * rng.normal(1.14, .17), 10, 22))
        near = min(((x - a) ** 2 + (y - b) ** 2 for a, b in at), default=1e9)
        if near < (3.1 + .19 * tall) ** 2: continue
        at.append((x, y))
        kind = int(rng.random() < .35)
        out.append([x, y, kind, tall / (4.56 if kind == 0 else 5.03), float(rng.uniform(.92, 1.18)), float(rng.uniform(0, 6.283)), float(rng.normal(0, .05)), 1.2])
    # (and what grows under them, most along the edge)
    low = []
    for _ in range(60000):
        x, y = rng.uniform(-150, 150), rng.uniform(-25, 190)
        if abs(x) < 55 or not wood(x, y): continue
        if min(((x - a) ** 2 + (y - b) ** 2 for a, b in low), default=1e9) < 3.3 ** 2: continue
        low.append((x, y))
        tall, kind = float(rng.uniform(6, 10.5)), int(rng.random() < .5)
        out.append([x, y, kind, tall / (4.56 if kind == 0 else 5.03), float(rng.uniform(.95, 1.3)), float(rng.uniform(0, 6.283)), float(rng.normal(0, .08)), tall * .42])
    return out


def main():
    import subprocess, tempfile, urllib.request
    ask = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "study-assets-fetch/1.0"}), timeout=300).read()
    for t in TREES:
        if os.path.exists(os.path.join(KEEP, t, t + ".blend")): continue
        j = json.loads(ask("https://api.polyhaven.com/files/" + t))["blend"]["1k"]["blend"]
        for k, v in [(t + ".blend", j), *j.get("include", {}).items()]:
            p = os.path.realpath(os.path.join(KEEP, t, k))
            assert p.startswith(os.path.realpath(KEEP) + os.sep)
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, "wb") as f: f.write(ask(v["url"]))
    mf = os.path.join(VIEW, "view.json")
    meta = json.load(open(mf))
    out = os.environ.get("OUT") or tempfile.mkdtemp()
    trees = plant(meta)
    print(len(trees), "trees")
    spec = os.path.join(out, "spec.json")
    # (the sun as the orthophoto has it: over the right shoulder)
    json.dump({"trees": trees, "high": meta["high"], "sun": [.62, -.45, .85], "samples": int(os.environ.get("SAMPLES", 128)), "percent": int(os.environ.get("PERCENT", 100)), "out": out}, open(spec, "w"))
    first = next(iter(TREES))
    if not os.environ.get("LAY"): subprocess.run(["blender", "-b", "-Y", os.path.join(KEEP, first, first + ".blend"), "-P", os.path.abspath(__file__), "--", spec], check=True, stdout=open(os.path.join(out, "blender.log"), "w"), stderr=subprocess.STDOUT)
    lay(out, meta)


def lay(out, meta):
    """the two sides one over the other, in the greens of the photograph's own great trees (its sunlit planes left of the palace)"""
    import time
    import numpy as np
    from PIL import Image, ImageFilter
    im = [np.asarray(Image.open(os.path.join(out, n + ".png")).convert("RGBA"), np.float32) for n in ("left", "right")]
    a = np.concatenate([im[0][:, ::-1], im[1]])        # (both going outward)
    ph = np.asarray(Image.open(os.path.join(VIEW, meta["photo"])).convert("RGB"), np.float32)
    H, W = ph.shape[:2]
    want = ph[int(.685 * H):int(.73 * H), int(.095 * W):int(.155 * W)].reshape(-1, 3)
    al = a[..., 3:] / 255
    have = a[al[..., 0] > .9][:, :3]
    q = np.linspace(1, 99, 25)
    c = np.dstack([np.interp(a[..., i], np.percentile(have[:, i], q), np.percentile(want[:, i], q)) for i in range(3)])
    # (their colour carried out past their edges, so that none is lined with black)
    pic = np.dstack([c * al, al * 255])
    for r in (2, 6, 20):
        b = np.asarray(Image.fromarray(np.clip(pic, 0, 255).astype(np.uint8), "RGBA").filter(ImageFilter.GaussianBlur(r)), np.float32)
        pic = pic + (1 - pic[..., 3:] / 255) * b
    c = np.where(al > .98, c, pic[..., :3] / np.maximum(pic[..., 3:] / 255, 1e-2))
    Image.fromarray(np.dstack([np.clip(c, 0, 255), a[..., 3]]).astype(np.uint8), "RGBA").save(os.path.join(VIEW, "woods.webp"), quality=86, alpha_quality=90, method=6, exact=True)
    mf = os.path.join(VIEW, "view.json")
    meta.update(woods="woods.webp", woodsAt=[math.radians(v) for v in (*AZ, *EL)], made=int(time.time()))
    if "Rob Tuytel" not in meta["credit"]: meta["credit"] += " Trees by Rico Cilliers and Rob Tuytel, Poly Haven, CC0."
    json.dump(meta, open(mf, "w"), ensure_ascii=False)
    print("the woods are in web/assets/view/woods.webp,", os.path.getsize(os.path.join(VIEW, "woods.webp")) // 1024, "KB")


if __name__ == "__main__":
    if "--" in sys.argv: render(sys.argv[sys.argv.index("--") + 1])
    else: main()
