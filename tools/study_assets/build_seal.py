#!/usr/bin/env python3
"""The wax seal of a book read to its end (web/seal3d.js, web/seal.js; kept out of git):

  web/assets/seal/seal.glb, seal_diff.jpg, seal_arm.jpg    the brass seal, 12,000 triangles (mm; face at z = 0, the handle to +z, crown to +y)
  web/assets/seal/wax_atlas.webp, wax_h.png, wax.json      24 pictures and heights of the wax: dripped, spread, pressed (6 x 4 of 256)
  web/assets/seal/wax.webp                                 the impression at rest, 768
  web/assets/seal/mark.webp                                the paper seal on the spine

The seal: a real Austrian brass seal, "K.K. Bezirkshauptmannschaft ... C.K. Starosta Powiatowy ...", double eagle and crown; Wirtualne Muzea
Malopolski, CC0, Objaverse ce2c938c6fb64af582d32eddd0aa211b. The relief in the wax is this scan's face and nothing drawn.
The paper seal: the Vienna University Library's own (Wikimedia Commons, public domain).

  uv run --no-project --with numpy,pillow,pymeshlab build_seal.py SEAL.glb MARK.jpg OUTDIR
"""
import io, json, math, os, struct, sys, tempfile
import numpy as np
import pymeshlab as ml
from PIL import Image, ImageDraw, ImageFilter

SPAN, N, FRAMES, DRIP = 46.0, 256, 24, 14      # (mm the pictures cover; their size; how many; the first of them are the dripping)
HMAX = 8.0                                     # (mm: the height a 16-bit of the atlas stands for)
DIE = dict(dx=.7, dy=-.9, rot=math.radians(2.6))     # (set down a hair off the pool's middle, turned a little: a hand's)
FIELD = 1.15                                   # (mm of wax under the die's flat ground)


def read(path):
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); at = 28 + n
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; t = {5126: '<f4', 5125: '<u4', 5123: '<u2'}[a['componentType']]
        k = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
        return np.frombuffer(b, t, a['count'] * k, at + v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, k)
    P, U, I, base = [], [], [], 0
    for m in j['meshes']:
        for p in m['primitives']:
            q = acc(p['attributes']['POSITION']).astype(float); P.append(q); U.append(acc(p['attributes']['TEXCOORD_0']).astype(float))
            I.append(acc(p['indices']).reshape(-1, 3).astype(np.int64) + base); base += len(q)
    def pic(i):
        v = j['bufferViews'][j['images'][i]['bufferView']]
        return Image.open(io.BytesIO(b[at + v.get('byteOffset', 0):][:v['byteLength']]))
    return np.concatenate(P), np.concatenate(U), np.concatenate(I), pic


def tri(P, I):
    T = P[I]; n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); a = np.linalg.norm(n, axis=1)
    return T, n / np.maximum(a[:, None], 1e-12), a / 2


def face_frame(P, I):
    """the plane of the die's face: -> centre, q (out of the face), as a rotation to the stamp's own frame (x right, y to the crown, z up the handle)"""
    T, nn, A = tri(P, I); C = T.mean(1); end = C[:, 2] < 9
    ways = [np.array([math.sin(t) * math.cos(f), math.sin(t) * math.sin(f), -math.cos(t)]) for t in np.radians(range(0, 40, 2)) for f in np.radians(range(0, 360, 8))]
    q = max(ways, key=lambda w: A[end][(nn[end] @ w) > .985].sum())
    for _ in range(20):
        s = end & (nn @ q > .97); c = np.average(C[s], axis=0, weights=A[s]); h = (C[s] - c) @ q; keep = np.abs(h - np.median(h)) < .35
        S, w = C[s][keep], A[s][keep]; c = np.average(S, axis=0, weights=w); n = np.linalg.svd((S - c) * np.sqrt(w)[:, None], full_matrices=False)[2][2]
        q = n if n @ q > 0 else -n
    ex = np.cross([0, 1, 0], q); ex /= np.linalg.norm(ex); ey = np.cross(q, ex)
    # (in the die's own view the crown is to its right: turned to the head, x = what was up, y = what was right)
    return c, np.stack([ey, ex, -q])


def heights(L, I, R=20.0, n=1024):
    """L: in the stamp's frame. -> the face's protrusion toward the wax (mm, + out) seen from above where it presses, row 0 at +y"""
    T, nn, _ = tri(L, I); sel = (-nn[:, 2] > .05) & (T[:, :, 2].max(1) < 3.5)
    Q = T[sel]; Z = np.full((n, n), -1e9); rng = np.random.default_rng(0)
    for _ in range(110):
        r = rng.random((len(Q), 2)); f = r.sum(1) > 1; r[f] = 1 - r[f]
        p = Q[:, 0] + (Q[:, 1] - Q[:, 0]) * r[:, :1] + (Q[:, 2] - Q[:, 0]) * r[:, 1:]
        x = ((p[:, 0] + R) / (2 * R) * n).astype(int); y = ((R - p[:, 1]) / (2 * R) * n).astype(int); ok = (x >= 0) & (x < n) & (y >= 0) & (y < n)
        np.maximum.at(Z, (y[ok], x[ok]), -p[ok, 2])
    return Z


def fill(Z):
    """holes of the sampling filled from their neighbours; -> the heights and where the face is"""
    have = Z > -1e8; face = Image.fromarray((have * 255).astype('u1')).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(9))
    face = np.asarray(face) > 127; Z = np.where(have, Z, np.nan)
    for _ in range(400):
        bad = np.isnan(Z)
        if not bad.any(): break
        stack = np.stack([np.roll(Z, s, a) for a in (0, 1) for s in (1, -1)]); got = ~np.isnan(stack)
        mean = np.where(got, stack, 0).sum(0) / np.maximum(got.sum(0), 1); Z = np.where(bad & got.any(0), mean, Z)
    return Z, face


def blur(a, r):
    """a box blur three times over, r in pixels"""
    r = max(0, int(round(r)))
    if not r: return a
    for ax in (0, 1):
        for _ in range(3):
            p = np.pad(a, [(r + 1, r) if k == ax else (0, 0) for k in (0, 1)], mode='edge'); c = np.cumsum(p, axis=ax)
            a = (np.take(c, range(2 * r + 1, c.shape[ax]), axis=ax) - np.take(c, range(0, c.shape[ax] - 2 * r - 1), axis=ax)) / (2 * r + 1)
    return a


def grid(n):
    t = (np.arange(n) + .5) / n * SPAN - SPAN / 2
    return np.meshgrid(t, -t)                                  # (x right, y up; row 0 at the head)


def noise(n, cells, seed):
    g = np.random.default_rng(seed).random((cells, cells)).astype('f4')
    return np.asarray(Image.fromarray(g, 'F').resize((n, n), Image.BICUBIC)) - .5


class Die:
    def __init__(self, H, face, R=20.0):
        flat = np.median(H[face]); self.H = H - flat; self.face = face; self.R = R
        self.H = blur(np.where(face, np.clip(self.H, -.65, .22), 0), 1)          # (past the face its sides fall away: not part of the cut)

    def at(self, X, Y):
        """the face over the points (X, Y) of the wax's picture: its protrusion and how far inside its edge (1 inside, 0 out, soft)"""
        c, s = math.cos(DIE['rot']), math.sin(DIE['rot']); x, y = X - DIE['dx'], Y - DIE['dy']; u, v = c * x + s * y, -s * x + c * y
        n = len(self.H); i = (u + self.R) / (2 * self.R) * n - .5; j = (self.R - v) / (2 * self.R) * n - .5
        def sample(a):
            i0 = np.clip(np.floor(i).astype(int), 0, n - 2); j0 = np.clip(np.floor(j).astype(int), 0, n - 2); fi = np.clip(i - i0, 0, 1); fj = np.clip(j - j0, 0, 1)
            return (a[j0, i0] * (1 - fi) + a[j0, i0 + 1] * fi) * (1 - fj) + (a[j0 + 1, i0] * (1 - fi) + a[j0 + 1, i0 + 1] * fi) * fj
        m = sample(self.m) * ((np.abs(u) < self.R) & (np.abs(v) < self.R))
        return sample(self.H), m

    def outline(self):
        """the ellipse the face is: half axes (mm), from its mask"""
        ys, xs = np.nonzero(self.face); n = len(self.face); k = 2 * self.R / n
        self.a, self.b = (xs.max() - xs.min()) * k / 2 - .25, (ys.max() - ys.min()) * k / 2 - .25
        self.cx, self.cy = (xs.max() + xs.min()) / 2 * k - self.R, self.R - (ys.max() + ys.min()) / 2 * k
        t = (np.arange(n) + .5) * k - self.R; U, V = np.meshgrid(t, -t)
        rho = np.hypot((U - self.cx) / self.a, (V - self.cy) / self.b)
        self.m = np.clip((1 - rho) * min(self.a, self.b) / .3 + .5, 0, 1)


def pool(n, t):
    """the wax dripped by the time t (0..1 of the dripping): thick, its edge round and never a circle; -> heights (mm)"""
    X, Y = grid(n); cell = (SPAN / n) ** 2
    # (drops: when they land, where, how much; the spreading of each a gravity current's, fast and then slower)
    drops = [(.02, -1.0, .8, 480), (.14, 1.6, -.6, 400), (.27, -.4, -1.7, 390), (.40, .9, 1.5, 340), (.53, -1.5, -.2, 300), (.66, .3, .1, 260)]
    V, cx, cy, fresh = 0.0, 0.0, 0.0, []
    for when, dx, dy, vol in drops:
        age = t - when
        if age <= 0: continue
        k = min(1, age / .09) ** .5; V += vol * k; cx += dx * vol * k; cy += dy * vol * k; fresh.append((age, dx, dy, vol))
    if V <= 0: return np.zeros((n, n))
    cx /= V; cy /= V; cx *= .5; cy *= .5
    grow = sum(v * (1 - math.exp(-max(0, t - w) / .16)) ** .5 for w, _, _, v in drops if t > w) / sum(d[3] for d in drops)
    R = 5.5 + 14.3 * grow ** .5
    th = np.arctan2(Y - cy, X - cx); r = np.hypot(X - cx, Y - cy)
    wob = 1 + .045 * np.cos(2 * th + .7) + .034 * np.cos(3 * th - 1.9) + .022 * np.cos(5 * th + .3) + .012 * np.cos(9 * th + 2.2)
    rho = r / (R * wob)
    shape = np.where(rho < 1, np.sqrt(np.clip(1 - np.clip(rho, 0, 1) ** 5, 0, 1)), 0) * (1 + .09 * (1 - rho) + .05 * noise(n, 9, 3))
    for age, dx, dy, vol in fresh:                      # (the drop just fallen still stands on it)
        bump = math.exp(-age / .11)
        if bump > .03: shape = shape + bump * .55 * np.exp(-((X - cx - dx * .6) ** 2 + (Y - cy - dy * .6) ** 2) / (2 * (2.2 + 10 * age) ** 2)) * (rho < 1)
    h = shape * V / max(1e-6, shape.sum() * cell)
    return blur(h, n / 256 * 1.2) * (blur(h, 1) > 1e-3)


def pressed(n, die, s, base):
    """the pool (base) with the die s of the way down: the wax under it takes its shape, what it drives out stands as a lip about it"""
    if s <= 0: return base
    X, Y = grid(n); H, m = die.at(X, Y); cell = (SPAN / n) ** 2; V = base.sum() * cell
    top = base.max() + .6; level = top + (FIELD - top) * min(1, s)      # (where its flat ground is now)
    under = np.clip(level - H, .18, None)                               # (the face: wax high where it is cut deep)
    flow = min(1, max(0, (s - .55) / .45)) ** 1.5                       # (at the last the wax is driven into every cut)
    inside = np.minimum(base, under) * (1 - flow) + under * flow
    h = base * (1 - m) + inside * m
    # (the lip: beside the die's edge, out to a rim as uneven as the pool's was, rounded and thick like it, a little higher against the die)
    c, sn = math.cos(DIE['rot']), math.sin(DIE['rot']); x, y = X - DIE['dx'], Y - DIE['dy']; u, v = c * x + sn * y - die.cx, -sn * x + c * y - die.cy
    th = np.arctan2(v, u); rho = np.hypot(u / die.a, v / die.b); d = (rho - 1) * (die.a + die.b) / 2
    wide = 3.0 * np.clip(1 + .36 * np.cos(th - 2.3) + .2 * np.cos(2 * th + .9) + .16 * np.cos(3 * th - .4) + .09 * np.cos(5 * th + 2) + .06 * np.cos(9 * th + 1.3), .5, 1.75)
    ring = np.sqrt(np.clip(1 - np.clip(d / wide, 0, 1) ** 4, 0, 1)) * (d > -.5) * (1 + .3 * np.exp(-np.clip(d, 0, None) / .8) + .22 * noise(n, 13, 11) + .08 * noise(n, 31, 12))
    spare = V - (h * m).sum() * cell
    lip = ring * spare / max(1e-6, (ring * (1 - m)).sum() * cell)
    go = min(1, s) ** 1.6
    out = base * (1 - go) + lip * go
    h = h * m + out * (1 - m)
    out_v = (h * (1 - m)).sum() * cell
    if out_v > 1: h = h * m + h * (1 - m) * max(.3, min(1.6, (V - (h * m).sum() * cell) / out_v))     # (no wax made or lost)
    h = np.where(h < .07, 0, h)
    soft = blur(h, n / 256 * 1.0)
    return soft * (1 - m) + h * m                        # (the lip round, the impression sharp)


def shade(h, die_mask=None):
    """the wax as it lies, lit from the upper left as the page is: RGBA"""
    n = len(h); px = SPAN / n
    gy, gx = np.gradient(blur(h, n / 768 * 1.0), px); gy = -gy
    nrm = np.stack([-gx * 1.9, -gy * 1.9, np.ones_like(h)], -1); nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
    L = np.array([-.52, .58, .63]); L /= np.linalg.norm(L); Hh = L + [0, 0, 1]; Hh /= np.linalg.norm(Hh)
    dif = np.clip(nrm @ L, 0, 1); spec = np.clip(nrm @ Hh, 0, 1)
    ao = np.clip(1 + (h - blur(h, n / SPAN * .55)) * 1.15 + (h - blur(h, n / SPAN * 2.2)) * .12, .5, 1.16)
    # (old sealing wax: a dark vermilion gone brownish, darker where it lies deep, mottled a little, a soft oily light on it)
    deep, high = np.array([118, 29, 22.]), np.array([146, 39, 28.])
    t = np.clip((h - .9) / 2.4, 0, 1)[..., None]
    col = deep + (high - deep) * t
    col *= (1 + .11 * noise(n, 11, 5) + .07 * noise(n, 37, 6))[..., None]
    col *= ((.40 + .82 * dif) * ao)[..., None]
    col += (np.array([255, 196, 168.]) - col) * (.30 * spec ** 28 + .055 * spec ** 5)[..., None] * np.clip(ao, 0, 1)[..., None]
    a = np.clip((h - .05) / .22, 0, 1)
    # (its shadow on the paper, down and to the right of it)
    k = int(round(n / SPAN * .7)); sh = np.pad(blur(np.clip(h / 1.6, 0, 1), n / SPAN * .55), ((k, 0), (k, 0)))[:n, :n] * .42 * (1 - a)
    out_a = a + sh
    rgb = (col * a[..., None] + np.array([38, 22, 12.]) * sh[..., None]) / np.maximum(out_a, 1e-6)[..., None]
    return np.clip(np.dstack([rgb, out_a * 255]), 0, 255).round().astype('u1')


def small(rgba, n):
    """scaled down with its clearness weighed"""
    a = rgba.astype(float); al = a[..., 3:] / 255; p = np.dstack([a[..., :3] * al, al * 255])
    q = np.asarray(Image.fromarray(np.clip(p, 0, 255).astype('u1'), 'RGBA').resize((n, n), Image.BOX)).astype(float)
    return np.clip(np.dstack([q[..., :3] / np.maximum(q[..., 3:] / 255, 1e-6), q[..., 3]]), 0, 255).astype('u1')


def mark(path, out):
    im = np.asarray(Image.open(path).convert('RGB').resize((810, 801), Image.LANCZOS)).astype(float)
    lum = im @ [.3, .59, .11]; yellow = ((lum > 62) & (im[..., 0] > im[..., 2] + 25))
    # (the disc: all that cannot be reached from the corners without crossing its gilt rim)
    m = Image.fromarray((yellow * 255).astype('u1')).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5)).convert('L')
    pad = Image.new('L', (m.width + 2, m.height + 2), 0); pad.paste(m, (1, 1))
    ImageDraw.floodfill(pad, (0, 0), 128, thresh=10)
    disc = Image.fromarray(((np.asarray(pad)[1:-1, 1:-1] != 128) * 255).astype('u1'))
    disc = disc.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.6))
    ys, xs = np.nonzero(np.asarray(disc) > 127); box = (xs.min() - 2, ys.min() - 2, xs.max() + 3, ys.max() + 3)
    # (its gold pressed down to the spine's: darker, greyer; its ground the black it is, a little warm)
    t = np.clip((lum - 30) / 165, 0, 1)[..., None]
    col = np.array([22, 17, 13.]) + (np.array([168, 138, 82.]) - [22, 17, 13]) * t ** 1.15
    col += (t ** 4) * np.array([26, 22, 12.])
    rgba = Image.fromarray(np.dstack([np.clip(col, 0, 255), np.asarray(disc)]).astype('u1'), 'RGBA').crop(box)
    side = max(rgba.size); sq = Image.new('RGBA', (side, side), (0, 0, 0, 0)); sq.paste(rgba, ((side - rgba.width) // 2, (side - rgba.height) // 2))
    sq.resize((270, 270), Image.LANCZOS).save(out, quality=92, method=6)


def fewer(V, F, W, want, tmp):
    Image.new('RGB', (8, 8)).save(f'{tmp}/a.png'); open(f'{tmp}/a.mtl', 'w').write('newmtl m\nmap_Kd a.png\n')
    with open(f'{tmp}/a.obj', 'w') as f:
        f.write('mtllib a.mtl\nusemtl m\n'); np.savetxt(f, V, 'v %.5f %.5f %.5f'); np.savetxt(f, W, 'vt %.6f %.6f'); k = np.arange(len(F)) * 3 + 1
        np.savetxt(f, np.stack([F[:, 0] + 1, k, F[:, 1] + 1, k + 1, F[:, 2] + 1, k + 2], 1), 'f %d/%d %d/%d %d/%d')
    ms = ml.MeshSet(verbose=False); ms.load_new_mesh(f'{tmp}/a.obj')
    ms.apply_filter('meshing_decimation_quadric_edge_collapse_with_texture', targetfacenum=want, extratcoordw=1.0, preserveboundary=True, preservenormal=True, planarquadric=True)
    c = ms.current_mesh(); print('  ', len(F), '->', c.face_number())
    return c.vertex_matrix(), c.face_matrix().astype(np.int64), c.wedge_tex_coord_matrix().reshape(-1, 3, 2)


def creased(V, F, crease=math.cos(math.radians(50))):
    a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]; n = np.cross(b - a, c - a); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    at = F.reshape(-1); face = np.repeat(np.arange(len(F)), 3); o = np.argsort(at, kind='stable'); start = np.searchsorted(at[o], np.arange(len(V) + 1))
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1); N_ = np.zeros((len(at), 3))
    for v in range(len(V)):
        k = o[start[v]:start[v + 1]]; m = n[face[k]]; near = (m @ m.T) > crease
        N_[k] = near @ (m * area[face[k]][:, None] ** .5)
    return N_ / np.maximum(np.linalg.norm(N_, axis=1, keepdims=True), 1e-12)


def model(L, U, I, out, tmp):
    _, first, inv = np.unique(np.round(L / 2e-2).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    V, F = L[first], inv.reshape(-1)[I]; ok = (F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2]); F, W = F[ok], U[I[ok]]
    face = V[F][:, :, 2].max(1) < 2.0
    parts = [fewer(V, F[sel], W[sel].reshape(-1, 2), want, tmp) for sel, want in ((face, 1600), (~face, 10400))]
    Vs = np.concatenate([p[0] for p in parts]); Fs = np.concatenate([parts[0][1], parts[1][1] + len(parts[0][0])]); Ws = np.concatenate([p[2] for p in parts])
    used, Fs2 = np.unique(Fs, return_inverse=True); Vs, Fs = Vs[used], Fs2.reshape(-1, 3)
    _, f2, i2 = np.unique(np.round(Vs / 2e-2).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    Vs, Fs = Vs[f2], i2.reshape(-1)[Fs]
    Nn = creased(Vs, Fs)
    rows = np.concatenate([np.round(Vs[Fs.reshape(-1)], 3), np.round(Nn, 2), np.round(Ws.reshape(-1, 2), 5)], 1).astype('<f4')
    q, idx = np.unique(rows, axis=0, return_inverse=True); idx = idx.reshape(-1)
    nn = (q[:, 3:6] / np.maximum(np.linalg.norm(q[:, 3:6], axis=1, keepdims=True), 1e-9)).astype('<f4')
    blob, views, accs = b'', [], []
    def put(a, kind, target):
        nonlocal blob
        blob += b'\0' * (-len(blob) % 4); views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': a.nbytes, 'target': target})
        accs.append({'bufferView': len(views) - 1, 'componentType': {'f': 5126, 'H': 5123, 'I': 5125}[a.dtype.char], 'count': len(a) if a.ndim > 1 else a.size, 'type': kind,
                     **({'min': a.min(0).tolist(), 'max': a.max(0).tolist()} if kind == 'VEC3' else {})})
        blob += a.tobytes(); return len(accs) - 1
    prim = {'attributes': {'POSITION': put(q[:, :3].copy(), 'VEC3', 34962), 'NORMAL': put(nn, 'VEC3', 34962), 'TEXCOORD_0': put(q[:, 6:8].copy(), 'VEC2', 34962)},
            'indices': put(idx.astype('<u4' if len(q) > 65535 else '<u2'), 'SCALAR', 34963)}
    g = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'name': 'seal', 'mesh': 0}], 'meshes': [{'name': 'seal', 'primitives': [prim]}],
         'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}]}
    js = json.dumps(g, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); blob += b'\0' * (-len(blob) % 4)
    with open(out, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + blob)
    print('seal.glb', len(idx) // 3, 'triangles', len(q), 'vertices', q[:, :3].min(0).round(1), q[:, :3].max(0).round(1))


def main(src, marksrc, out):
    os.makedirs(out, exist_ok=True); tmp = tempfile.mkdtemp()
    P, U, I, pic = read(src)
    c, Rm = face_frame(P, I); L = (P - c) @ Rm.T
    Z, face = fill(heights(L, I))
    die = Die(Z, face); die.outline()
    DIE['dx'] = .3 - die.cx; DIE['dy'] = -.35 - die.cy         # (the die's own middle over the pool's, a hair off it)
    print('die face', round(2 * die.a, 1), 'x', round(2 * die.b, 1), 'mm; relief', np.percentile(die.H[die.m > .9], [.5, 2, 50, 98, 99.5]).round(2))
    # (the handle measured from the face's flat ground)
    L[:, 2] += np.median(Z[face])
    model(L, U, I, os.path.join(out, 'seal.glb'), tmp)
    pic(0).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(os.path.join(out, 'seal_diff.jpg'), quality=90)
    pic(1).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(os.path.join(out, 'seal_arm.jpg'), quality=88)

    full = pool(N, 1.0); frames = []
    for i in range(DRIP): frames.append(pool(N, (i + .6) / (DRIP - .4)))
    for i in range(FRAMES - DRIP): frames.append(pressed(N, die, (i + 1) / (FRAMES - DRIP), full))
    cell = (SPAN / N) ** 2
    print('volume mm3: pool', round(full.sum() * cell), 'pressed', round(frames[-1].sum() * cell), 'tallest', round(max(f.max() for f in frames), 2))
    atlas = np.zeros((4 * N, 6 * N, 4), 'u1'); hs = np.zeros((4 * N, 6 * N, 3), 'u1')
    big = pressed(768, die, 1.0, pool(768, 1.0)); rest = shade(big)
    for i, h in enumerate(frames):
        y, x = divmod(i, 6)
        col = small(rest, N) if i == FRAMES - 1 else shade(h)
        atlas[y * N:(y + 1) * N, x * N:(x + 1) * N] = col
        v = np.clip(h / HMAX * 65535, 0, 65535).astype(np.uint32)
        hs[y * N:(y + 1) * N, x * N:(x + 1) * N, 0] = v >> 8; hs[y * N:(y + 1) * N, x * N:(x + 1) * N, 1] = v & 255
    Image.fromarray(atlas, 'RGBA').save(os.path.join(out, 'wax_atlas.webp'), quality=90, method=6)
    Image.fromarray(hs, 'RGB').save(os.path.join(out, 'wax_h.png'), optimize=True)
    Image.fromarray(rest, 'RGBA').save(os.path.join(out, 'wax.webp'), quality=92, method=6)
    json.dump({'span': SPAN, 'n': N, 'frames': FRAMES, 'drip': DRIP, 'cols': 6, 'hmax': HMAX,
               'die': {'dx': round(DIE['dx'] + die.cx, 3), 'dy': round(DIE['dy'] + die.cy, 3), 'ox': round(DIE['dx'], 3), 'oy': round(DIE['dy'], 3), 'rot': DIE['rot'], 'field': FIELD, 'a': round(die.a, 2), 'b': round(die.b, 2)}},
              open(os.path.join(out, 'wax.json'), 'w'), separators=(',', ':'))
    mark(marksrc, os.path.join(out, 'mark.webp'))
    for f in sorted(os.listdir(out)): print(f, os.path.getsize(os.path.join(out, f)) // 1024, 'KB')


if __name__ == '__main__': main(*sys.argv[1:4])
