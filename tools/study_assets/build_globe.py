#!/usr/bin/env python3
"""The terrestrial globe in the study (web/globe.js; kept out of git):

  web/assets/globe/earth.webp (its skin: longitude across, latitude down, Greenwich in the middle), earth_small.webp
  web/assets/models/globe.glb, textures/globe_{wood,table,foot,brass,under}_{diff,arm}.jpg

The skin is the world map of Stieler's Hand-Atlas, plate 5, "Weltkarte in Mercators Projection" (Hermann Berghaus; Justus Perthes, Gotha 1891), public
domain, the scan on Wikimedia Commons (Stielers_Handatlas_1891_05.jpg): its grid of meridians and parallels found to the pixel, and what is printed
between them laid where it belongs on a ball. The map's two boxes of legends over the Arctic sea, and what lies beyond 79 degrees north and 58 south, are its own paper with
the lines of its grid gone on in them. Nothing else is drawn.
The stand is an eighteenth-century one: a celestial globe scanned by Wirtualne Muzea Malopolski, CC0 (the copy in Objaverse): legs and horizon, its ball
of stars left out, and its meridian, which globe.js turns anew. Metres, Y up, the ball's middle at 0; `ring` (the pointer at the pole) by itself: it goes
with the meridian, turned about Z; the pole at rest is 11.8 degrees from upright, towards +X.

  uv run --no-project --with numpy,pillow,scipy,pymeshlab build_globe.py SRC_DIR [skin|stand]     what is missing there is downloaded
"""
import io, json, os, struct, subprocess, sys
import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__)); ASSETS = os.path.join(HERE, '../../web/assets')
MAP = 'https://upload.wikimedia.org/wikipedia/commons/1/1b/Stielers_Handatlas_1891_05.jpg'
UID = '341fa8a777e94883841409438756f747'
STAND = f'https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/000-066/{UID}.glb'
RADIUS = .15                                           # (m: a globe of twelve inches, near enough)

def fetch(url, path):
    if not os.path.exists(path): subprocess.run(['curl', '-sfL', '-m', '300', '-A', 'study-assets-fetch/1.0', '-o', path, url], check=True)
    return path

# ---------------------------------------------------------------- the skin
merc = lambda d: np.degrees(np.log(np.tan(np.pi / 4 + np.radians(d) / 2)))
K = 4999 / 1900                                        # (the places below were read off the map drawn 1900 wide)
MID, EQUATOR, DEG = 953 * K, 787 * K, 4.95 * K         # (Greenwich, the equator, a degree along it: about)
TERMS = lambda u, v: np.stack([np.ones_like(u), u, v, u * v, u * u, v * v, u * u * v, u * v * v, u ** 3], -1)
BOXES = [(60, 100, 327, 236), (1616, 100, 1850, 150)]  # (the legends in frames; the one printed on bare Greenland is cleaned letter by letter)
GREENLAND = [(700, 104), (850, 104), (858, 140), (838, 175), (812, 215), (812, 328), (722, 328), (716, 232), (694, 232), (694, 170)]
NORTH, SOUTH = 78.0, -57.0                             # (from here on made anew, softly)

def grid(L):
    """the map's grid: x of (longitude / 180, y), y of (latitude in Mercator's / 180, x)"""
    H, W = L.shape; ridge = lambda v, w=3: (np.roll(v, w) + np.roll(v, -w)) / 2 - v; xs, ys = [], []
    for lon in range(-180, 181, 15):
        for y in range(300, 3000, 60):
            i = int(MID + DEG * lon) - 22
            if i < 5 or i + 50 > W: continue
            r = ridge(np.median(L[y - 28:y + 28, i - 5:i + 50], 0))[5:-5]
            if r.max() > 14: xs.append((lon / 180, y / H, i + int(r.argmax())))
    for lat in (75, 60, 45, 30, 15, 0, -15, -30, -45):
        for x in range(200, 4850, 60):
            i = int(EQUATOR - DEG * merc(lat)) - 22; r = ridge(np.median(L[i - 5:i + 50, x - 28:x + 28], 1))[5:-5]
            if r.max() > 14: ys.append((merc(lat) / 180, x / W, i + int(r.argmax())))
    def fit(p):
        p = np.array(p, float); A, b, w = TERMS(p[:, 0], p[:, 1]), p[:, 2], np.ones(len(p), bool)
        for _ in range(8):                              # (a coast or a letter taken for a line: out)
            c, *_ = np.linalg.lstsq(A[w], b[w], rcond=None); e = np.abs(A @ c - b); w = e < max(1.6, 2.2 * np.median(e[w]))
        print('   grid:', w.sum(), 'of', len(b), 'lines met, off by', e[w].mean().round(2), 'px'); return c
    return fit(xs), fit(ys)

def skin(src):
    from PIL import ImageDraw
    from scipy import ndimage as nd
    a = np.asarray(Image.open(fetch(MAP, os.path.join(src, 'stieler5.jpg'))).convert('RGB')).astype(np.float32); H, W = a.shape[:2]; grey = np.array([.3, .59, .11], np.float32); L = a @ grey
    cx, cy = grid(L); soft = lambda v: np.clip(v, 0, 1)
    # the legend printed on Greenland's bare inland: its letters out, the paper about them in
    m = Image.new('L', (W, H)); ImageDraw.Draw(m).polygon([(x * K, y * K) for x, y in GREENLAND], fill=255); y0, y1, x0, x1 = (int(v * K) for v in (90, 345, 680, 875))
    s = (slice(y0, y1), slice(x0, x1)); mm = np.asarray(m)[s] > 0; sub = a[s]; bg = nd.percentile_filter(L[s], 80, size=41); ink = nd.binary_dilation((L[s] < bg - 9) & mm, iterations=3) & mm
    out, known, w = sub.copy(), ~ink, (~ink).astype(np.float32)
    for r in (3, 8, 20, 45):
        g = nd.gaussian_filter(w, r); ok = (g > .06) & ~known; out[ok] = np.stack([nd.gaussian_filter(sub[..., c] * w, r) / np.maximum(g, 1e-6) for c in range(3)], -1)[ok]; known |= ok
    a[s] = out
    # onto the ball
    OW, OH = 4096, 2048; lon = (np.arange(OW) + .5) / OW * 360 - 180; lat = 90 - (np.arange(OH) + .5) / OH * 180
    lo, la = np.meshgrid(lon, np.clip(lat, SOUTH - 1.2, NORTH + 1)); far = np.repeat(lat[:, None], OW, 1); q = merc(la) / 180; x = MID + DEG * lo
    for _ in range(4): y = TERMS(q, x / W) @ cy; x = TERMS(lo / 180, y / H) @ cx
    ball = np.stack([nd.map_coordinates(nd.gaussian_filter(a[..., c], .45), [y, x], order=3, mode='nearest') for c in range(3)], -1)
    # beyond the map, and under its boxes: its paper, the grid gone on
    new = np.maximum(soft(far - NORTH), soft((SOUTH - far) / 1.2)); X, Y = x / K, y / K
    for bx0, by0, bx1, by1 in BOXES: new = np.maximum(new, soft(np.minimum.reduce([X - bx0, bx1 - X, Y - by0, by1 - Y]) / 3 + .5))
    rng = np.random.default_rng(1); paper = np.median(a[int(560 * K):int(640 * K), int(780 * K):int(830 * K)].reshape(-1, 3), 0) + nd.gaussian_filter(rng.normal(0, 1, (OH, OW)), 1.2)[..., None] * 4
    d = 360 / OW; near = np.maximum(np.cos(np.radians(far)), .03)
    line = np.maximum(soft(1.35 - np.abs((lo + 7.5) % 15 - 7.5) * near / d) * (np.abs(far) < 85), soft(1.35 - np.abs((far + 7.5) % 15 - 7.5) / d) * (np.abs(far) < 82))[..., None] * .62
    ball = ball * (1 - new[..., None]) + (paper * (1 - line) + np.array([70, 62, 50]) * line) * new[..., None]
    # its years: the washes paler, the varnish yellow, here more, there less
    g = (ball @ grey)[..., None]; v = (g + (ball - g) * .74) / 255
    u = nd.gaussian_filter(rng.normal(0, 1, (128, 256)), (7, 9), mode=('nearest', 'wrap')); u = nd.zoom(u / u.std(), 16, order=1)[..., None]; age = .62 + .05 * np.clip(u, -1.6, 1.6)
    v = v * (1 - age) + v * np.array([.95, .86, .665]) * age
    os.makedirs(os.path.join(ASSETS, 'globe'), exist_ok=True); im = Image.fromarray(np.clip(v * 251, 0, 255).astype(np.uint8))
    im.save(os.path.join(ASSETS, 'globe/earth.webp'), quality=86, method=6); im.resize((2048, 1024), Image.LANCZOS).save(os.path.join(ASSETS, 'globe/earth_small.webp'), quality=86, method=6)
    print('  ', *(f'{n} {os.path.getsize(os.path.join(ASSETS, "globe", n)) // 1024} KB' for n in ('earth.webp', 'earth_small.webp')))

# ---------------------------------------------------------------- the stand
# mesh of the scan -> the part it goes to, its material there, how many triangles
MESHES = {1: ('stand', 'table', 2200), 2: ('stand', 'foot', 1500), 3: ('stand', 'wood', 2600), 4: ('stand', 'wood', 2600), 5: ('stand', 'wood', 2600), 6: ('stand', 'wood', 2600),
          7: ('both', 'brass', 0), 9: ('stand', 'under', 1100)}      # (8, the meridian: too coarse in the scan, globe.js turns one)
PICTURES = {'wood': (0, 1, 512), 'brass': (2, 3, 512), 'under': (6, 7, 512), 'table': (8, 9, 1024), 'foot': (10, 11, 512)}

def stand(src):
    sys.path.insert(0, HERE); from build_gramophone import fewer, creased
    b = open(fetch(STAND, os.path.join(src, UID + '.glb')), 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); at = 28 + n
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; t = {5126: '<f4', 5125: '<u4', 5123: '<u2'}[a['componentType']]; k = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
        off, st = at + v.get('byteOffset', 0) + a.get('byteOffset', 0), v.get('byteStride') or 4 * k
        return np.frombuffer(b, t, a['count'] * k, off).reshape(-1, k) if t != '<f4' or st == 4 * k else np.stack([np.frombuffer(b, t, k, off + q * st) for q in range(a['count'])])
    def mesh(i):
        p = j['meshes'][i]['primitives'][0]; return acc(p['attributes']['POSITION']).astype(float), acc(p['attributes']['TEXCOORD_0']).astype(float), acc(p['indices']).reshape(-1, 3).astype(np.int64)
    # the ball of stars: its middle and its size, by which all the rest is measured
    S = mesh(0)[0]; c, *_ = np.linalg.lstsq(np.c_[2 * S, np.ones(len(S))], (S ** 2).sum(1), rcond=None); mid = c[:3]; k = RADIUS / np.sqrt(c[3] + mid @ mid)
    parts = {}
    def give(part, mat, P, U, I, want):
        V, F, W = fewer((P - mid) * k, U, I, want, src) if want and want < len(I) else ((P - mid) * k, I, U[I]); parts.setdefault((part, mat), []).append((V, F, W))
    for i, (part, mat, want) in MESHES.items():
        P, U, I = mesh(i)
        if part != 'both': give(part, mat, P, U, I, want); continue
        # (the pointer at the pole goes with the meridian; the ring let into the foot and the post stand)
        up = (P[I].mean(1) - mid)[:, 2] * k > .1
        p = P[np.unique(I[up])].mean(0) - mid; print('   the pole', np.degrees(np.arctan2(p[0], p[2])).round(1), 'degrees from upright')
        give('ring', mat, P, U, I[up], 0); give('stand', mat, P, U, I[~up], 2400)
    blob, views, accs, meshes, nodes, mats = b'', [], [], [], [], []
    def put(a, kind, target):
        nonlocal blob
        blob += b'\0' * (-len(blob) % 4); views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': a.nbytes, 'target': target})
        accs.append({'bufferView': len(views) - 1, 'componentType': {'f': 5126, 'H': 5123}[a.dtype.char], 'count': len(a) if a.ndim > 1 else a.size, 'type': kind, **({'min': a.min(0).tolist(), 'max': a.max(0).tolist()} if kind == 'VEC3' else {})})
        blob += a.tobytes(); return len(accs) - 1
    for (part, mat), got in parts.items():
        rows, base = [], 0
        for V, F, W in got:
            N = creased(V, F); q = V[F.reshape(-1)][:, [0, 2, 1]] * [1, 1, -1]; m = N.reshape(-1, 3)[:, [0, 2, 1]] * [1, 1, -1]      # (Z up -> Y up)
            rows.append(np.concatenate([np.round(q, 6), np.round(m, 2), np.round(W.reshape(-1, 2), 5)], 1))
        q, idx = np.unique(np.concatenate(rows).astype('<f4'), axis=0, return_inverse=True); nn = q[:, 3:6] / np.linalg.norm(q[:, 3:6], axis=1, keepdims=True); assert len(q) < 65536
        meshes.append({'name': f'{part}_{mat}', 'primitives': [{'attributes': {'POSITION': put(q[:, :3].copy(), 'VEC3', 34962), 'NORMAL': put(nn.astype('<f4'), 'VEC3', 34962), 'TEXCOORD_0': put(q[:, 6:8].copy(), 'VEC2', 34962)},
                       'indices': put(idx.reshape(-1).astype('<u2'), 'SCALAR', 34963), 'material': len(mats)}]})
        nodes.append({'name': f'{part}_{mat}', 'mesh': len(meshes) - 1}); mats.append({'name': mat}); print('  ', part, mat, len(idx.reshape(-1)) // 3, 'triangles', q[:, :3].min(0).round(3), q[:, :3].max(0).round(3))
    pic = lambda i: Image.open(io.BytesIO(b[at + j['bufferViews'][j['images'][i]['bufferView']].get('byteOffset', 0):][:j['bufferViews'][j['images'][i]['bufferView']]['byteLength']])).convert('RGB')
    os.makedirs(os.path.join(ASSETS, 'models/textures'), exist_ok=True)
    for mat, (colour, rm, size) in PICTURES.items():
        im = pic(colour).resize((size, size), Image.LANCZOS); im.save(os.path.join(ASSETS, f'models/textures/globe_{mat}_diff.jpg'), quality=90)
        r = np.asarray(pic(rm).resize((size, size), Image.LANCZOS)).copy(); r[..., 0] = 255; Image.fromarray(r).save(os.path.join(ASSETS, f'models/textures/globe_{mat}_arm.jpg'), quality=88)
    g = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes, 'materials': mats, 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(blob) + (-len(blob) % 4)}]}
    js = json.dumps(g, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); blob += b'\0' * (-len(blob) % 4); out = os.path.join(ASSETS, 'models/globe.glb')
    with open(out, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + blob)
    print('  ', os.path.getsize(out) // 1024, 'KB')

if __name__ == '__main__':
    os.makedirs(sys.argv[1], exist_ok=True)
    for f in (skin, stand):
        if len(sys.argv) < 3 or sys.argv[2] == f.__name__: print(f.__name__); f(sys.argv[1])
