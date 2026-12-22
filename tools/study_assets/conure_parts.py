"""
Geometry for the mounted green-cheeked conure (refine_conure.py): claws, contour feathers and tail
feathers (its bill, eyes and feet are the reconstruction's own). Millimetres; the bird faces +X, up +Z.
"""
import math
import random

import numpy as np

try:
    import bpy
    import bmesh
    from mathutils import Matrix, Vector, noise
    from mathutils.bvhtree import BVHTree
except ImportError:
    bpy = None

HEAD_YAW = math.radians(32.0)                            # the head turned this far (from +X toward +Y)
EYES = ((13.3, 7.4, 222.0), (1.1, 26.9, 222.0))          # (found on the scan)
FWD = (math.cos(HEAD_YAW), math.sin(HEAD_YAW), 0.0)
TAIL_TIP = (-141.0, 5.0, 28.0)
MIDDLE_Y = 5.6

# the head's own frame: its origin between the eyes; f forward, u up, l to its left
HEAD_O = tuple((a + b) / 2 for a, b in zip(*EYES))
HEAD_L = (-FWD[1], FWD[0], 0.0)

# (u, f) where the face ends and the bill begins, in the middle line
FACE = [(9, 6.6), (6, 10.6), (3, 13.0), (0, 13.4), (-2, 12.2), (-5, 9.8), (-8, 7.8), (-11, 6.8), (-14, 5.8), (-18, 3.8), (-22, 2.2), (-26, 1.2)]


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def at(table, x):
    """a table of (x, y) read at x, linearly"""
    t = sorted(table)
    if x <= t[0][0]:
        return t[0][1]
    for (x0, y0), (x1, y1) in zip(t, t[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return t[-1][1]


def head_frame():
    return Vector(HEAD_O), Vector(FWD), Vector((0, 0, 1)), Vector(HEAD_L)


def head_coords(p):
    O, F, U, L = head_frame()
    q = Vector(p) - O
    return q.dot(F), q.dot(U), q.dot(L)


def new_mesh(name, verts, faces, uvs, uv2=None, cols=None, dirs=None, normals=None):
    """a mesh object; uvs (and uv2) per face corner, cols / dirs / normals per vertex"""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    for lname, data in (('UVMap', uvs), ('UV2', uv2)):
        if data is None:
            continue
        layer = mesh.uv_layers.new(name=lname)
        flat = np.array(data, np.float32).reshape(-1)
        layer.data.foreach_set('uv', flat)
    for f in mesh.polygons:
        f.use_smooth = True
    if cols is not None:
        attr = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        flat = np.ones((len(verts), 4), np.float32)
        flat[:, :3] = np.array(cols, np.float32)
        attr.data.foreach_set('color', flat.reshape(-1))
        mesh.color_attributes.active_color = attr
    if dirs is not None:
        attr = mesh.attributes.new('_dir', 'FLOAT_VECTOR', 'POINT')
        attr.data.foreach_set('vector', np.array(dirs, np.float32).reshape(-1))
    mesh.update()
    if normals is not None:
        mesh.normals_split_custom_set_from_vertices([tuple(n) for n in normals])
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def outward(obj):
    """faces turned to point out"""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def spline(pts, n):
    """Catmull-Rom through pts, n samples"""
    P = [pts[0] * 2 - pts[1]] + list(pts) + [pts[-1] * 2 - pts[-2]]
    out = []
    segs = len(pts) - 1
    for k in range(n):
        x = k / (n - 1) * segs
        i = min(segs - 1, int(x))
        t = x - i
        p0, p1, p2, p3 = P[i], P[i + 1], P[i + 2], P[i + 3]
        out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    return out


# ------------------------------------------------------------------ the bill


# ------------------------------------------------------------------ the eyes


def eye_centres(surf, cols):
    """each eye's place on the surface and its facing: the dark spot by its seed"""
    found = []
    for seed in EYES:
        s = Vector(seed)
        near = [i for i in range(len(surf.V)) if (Vector(surf.V[i]) - s).length < 2.8]
        dark = [Vector(surf.V[i]) for i in near if cols[i].sum() < 190]
        c = sum(dark, Vector()) / len(dark) if len(dark) > 6 else s
        around = [i for i in range(len(surf.V)) if (Vector(surf.V[i]) - c).length < 3.2]
        n = sum((Vector(surf.N[i]) for i in around), Vector()).normalized()
        hit = surf.bvh.ray_cast(c + n * 8, -n, 16)[0]
        if hit:
            c = hit
        found.append((c, n))
    return found


# ------------------------------------------------------------------ the feet

def loft(name, path, radii, seg=16, flat=None, squeeze=1.0, cols=None, uvs_len=10.0):
    """a closed tube along path; flat(i) = a direction against which its side is flattened"""
    n = len(path)
    verts, faces, uvs, vc = [], [], [], []
    side = None
    for i in range(n):
        t = (path[min(n - 1, i + 1)] - path[max(0, i - 1)]).normalized()
        ref = Vector((0, 1, 0)) if abs(t.y) < .9 else Vector((1, 0, 0))
        a = side - t * side.dot(t) if side else t.cross(ref)
        a.normalize()
        b = t.cross(a).normalized()
        side = a
        for j in range(seg):
            th = 2 * math.pi * j / seg
            o = (a * math.cos(th) * squeeze + b * math.sin(th)) * radii[i]
            if flat is not None:
                k = o.dot(flat(i))
                if k > 0:
                    o -= flat(i) * k * .3
            verts.append(path[i] + o)
            if cols is not None:
                vc.append(cols(i, j))
    for i in range(n - 1):
        for j in range(seg):
            k = (j + 1) % seg
            faces.append((i * seg + j, i * seg + k, (i + 1) * seg + k, (i + 1) * seg + j))
            uvs += [(j / seg, i / n), ((j + 1) / seg, i / n), ((j + 1) / seg, (i + 1) / n), (j / seg, (i + 1) / n)]
    for i, rev in ((0, True), (n - 1, False)):
        c = len(verts)
        t = (path[min(n - 1, i + 1)] - path[max(0, i - 1)]).normalized()
        verts.append(path[i] + t * (radii[i] * (-.8 if rev else .8)))
        if cols is not None:
            vc.append(cols(i, 0))
        for j in range(seg):
            k = (j + 1) % seg
            faces.append((c, i * seg + k, i * seg + j) if rev else (c, i * seg + j, i * seg + k))
            uvs += [(.5, 0), (.5, .1), (.5, .1)]
    return outward(new_mesh(name, verts, faces, uvs, cols=vc if cols is not None else None))


def claw(name, path, radials, r, length):
    """a curved sharp claw on from the toe's end, bending in toward the bark"""
    end = path[-1]
    t = (path[-1] - path[-3]).normalized()
    down = -radials[-1]
    down = (down - t * down.dot(t)).normalized()
    n = 18
    pts, radii = [], []
    p = end - t * .9
    for i in range(n):
        k = i / (n - 1)
        ang = math.radians(92) * k ** 1.15
        d = t * math.cos(ang) + down * math.sin(ang)
        if i:
            p = p + d * (length / (n - 1))
        pts.append(p.copy())
        radii.append(max(.05, min(r * .86, .95) * (1 - k) ** .75 + .03))

    def col(i, j):
        k = i / (n - 1)
        return np.array([.20, .155, .135]) * (1 - k) + np.array([.36, .30, .25]) * k

    return loft(name, pts, radii, seg=12, squeeze=.74, cols=col)


# ------------------------------------------------------------------ the surface (for what grows on it)

class Surface:
    def __init__(self, obj):
        me = obj.data
        me.calc_loop_triangles()
        uv = me.uv_layers.active.data
        self.V = np.array([v.co[:] for v in me.vertices])
        self.N = np.array([v.normal[:] for v in me.vertices])
        self.T = np.array([t.vertices[:] for t in me.loop_triangles])
        self.UV = np.array([[uv[l].uv[:] for l in t.loops] for t in me.loop_triangles])
        self.bvh = BVHTree.FromPolygons([Vector(v) for v in self.V], self.T.tolist())

    def bary(self, i, p):
        a, b, c = (Vector(self.V[k]) for k in self.T[i])
        v0, v1, v2 = b - a, c - a, p - a
        d00, d01, d11, d20, d21 = v0.dot(v0), v0.dot(v1), v1.dot(v1), v2.dot(v0), v2.dot(v1)
        den = d00 * d11 - d01 * d01 or 1e-12
        v = (d11 * d20 - d01 * d21) / den
        w = (d00 * d21 - d01 * d20) / den
        return np.array([1 - v - w, v, w])

    def normal(self, i, w):
        return Vector(w @ self.N[self.T[i]]).normalized()

    def nearest(self, p):
        co, _, i, _ = self.bvh.find_nearest(p)
        w = self.bary(i, co)
        return co, self.normal(i, w), i

    def sample(self, count, seed=5):
        rng = np.random.default_rng(seed)
        a, b, c = self.V[self.T[:, 0]], self.V[self.T[:, 1]], self.V[self.T[:, 2]]
        area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
        tri = rng.choice(len(self.T), count, p=area / area.sum())
        r1, r2 = np.sqrt(rng.random(count)), rng.random(count)
        w = np.stack([1 - r1, r1 * (1 - r2), r1 * r2], 1)
        P = np.einsum('ij,ijk->ik', w, self.V[self.T[tri]])
        N = np.einsum('ij,ijk->ik', w, self.N[self.T[tri]])
        N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
        UV = np.einsum('ij,ijk->ik', w, self.UV[tri])
        return P, N, UV


# ------------------------------------------------------------------ the plumage

# what grows where: length, width, spacing, how far its tip stands off, atlas columns
KINDS = {
    'face':   (2.7, 1.1, .82, .16, (2, 2, 0)),
    'head':   (4.8, 1.8, 1.18, .30, (2, 0, 2)),
    'nape':   (6.6, 2.8, 1.9, .52, (2, 0, 2)),
    'breast': (9.0, 4.4, 2.5, 1.10, (0, 2, 2)),
    'belly':  (10.4, 5.0, 3.0, 1.15, (2, 0, 2)),
    'back':   (9.8, 5.0, 3.2, .68, (0, 1)),
    'wing':   (7.6, 4.2, 2.7, .48, (1, 0)),
    'down':   (8.0, 4.6, 2.3, 1.0, (2, 0)),
}
GROUPS = {'face': 'head', 'head': 'head', 'nape': 'head', 'breast': 'breast', 'belly': 'body', 'back': 'body',
          'wing': 'wing', 'down': 'down'}
# the folded wing: from its shoulder (x, z) down and back to the tip, and across it (toward its lower edge)
WING_A = (-10.0, 186.0)
WING_D = (-.74, -.67)
WING_V = (.67, -.74)


def on_wing(x, z):
    """(along the wing from the shoulder, across it) of a point seen from the side"""
    dx, dz = x - WING_A[0], z - WING_A[1]
    return dx * WING_D[0] + dz * WING_D[1], dx * WING_V[0] + dz * WING_V[1]


def kind_at(p, n, col, eyes_, legs):
    """which feathers grow at p (None: bare, or something else's)"""
    x, y, z = p
    r, g, b = col
    if z < 106 or (x < -56 and z < 130 and r > g * 1.25) or (x < -64 and z < 136):
        return None                                          # (the tail's own, and under the wing's point)
    for c, _ in eyes_:
        if (Vector(p) - c).length < 4.75:
            return None
    if z > 185:
        f, u, l = head_coords(p)
        if abs(l) < 5.8 and -24 < u < 1.5 and f > at(FACE, u) - (1.3 if u > -15 else .1):
            return None                                      # (the bill's)
        if z > 192 and abs(l) < 9.5 and -15 < u < 4.5 and f > at(FACE, u) - 4.5:
            return 'face'
        if z > 202 or (z > 194 and f > -2):
            return 'head'
        if z > 190 or abs(y - MIDDLE_Y) < 12:
            return 'nape'
    for ly, lz in legs:
        d = math.hypot(x + 5.0, y - ly)
        if d < 2.6 and z < lz + 3:
            return None
        if d < 10 and lz - 2 < z < lz + 14 and abs(y - MIDDLE_Y) < 24 and not (g >= r * .9 and g > b * 1.6) and b < r * 1.1:
            return 'down'
    s, v = on_wing(x, z)
    side = abs(y - MIDDLE_Y)
    if x < -20 and r > g * 1.25 and side > 8:
        return 'down' if z < 140 else None                   # (the rump's chestnut down over the tail's root)
    wingish = (g >= r * .86 and g > b * 1.3) or (b > r * 1.15 and b > 70)
    if wingish and side > 11 and x < 4 and z < 192:
        if r > g * 1.2:
            return None
        return 'wing' if s < 36 else None                    # (the long ones laid in rows below)
    if z > 186:
        return 'nape'
    if x > -30 and n[0] > .15:
        return 'breast' if z > 156 else 'belly'
    if n[2] < -.25:
        return 'belly'
    return 'back'


def flow_at(kind, p):
    """which way the feathers lie"""
    O, F, U, L = head_frame()
    P = Vector(p)
    tail = (Vector(TAIL_TIP) - P).normalized()
    if kind in ('face', 'head'):
        return (P - (O + F * 11 + U * -4)).normalized() + Vector((0, 0, -.12))
    if kind == 'nape':
        return Vector((-.45, 0, -.9)) * .7 + tail * .3
    if kind == 'breast':
        return Vector((-.22, 0, -.98))
    if kind in ('belly', 'down'):
        return Vector((-.45, 0, -.89))
    if kind == 'wing':
        return Vector((WING_D[0], 0, WING_D[1]))
    return tail


class Quills:
    """feathers gathered into meshes, one per group (so that each group has its own look)"""

    def __init__(self, surf):
        self.surf = surf
        self.groups = {}
        self.count = 0

    def add(self, group, base, d, s, n, L, W, H, col, tint, uv0, rows, prof, follow=True, rest=None):
        g = self.groups.setdefault(group, {'v': [], 'f': [], 'uv': [], 'uv2': [], 'c': [], 'd': [], 'n': []})
        start = len(g['v'])
        last = None
        for a, wp in zip(rows, prof):
            for c in (-1, 0, 1):
                q = base + d * (a * L) + s * (c * W / 2 * wp)
                if follow:
                    hit, hn, _ = self.surf.nearest(q)
                    if (hit - q).length > L * .45 or hn.dot(n) < .3:      # (not round an edge, into a fold)
                        hit, hn = q, n
                elif rest is None:                           # (a short one standing free)
                    hit, hn = q, n
                else:                                        # (a long one: rests on the surface, its end free)
                    hit, hn, _ = self.surf.nearest(q)
                    gap = (hit - q).length
                    k = smooth(2.0, 7.0, gap)
                    hit = hit.lerp(q + rest * a, k)
                    hn = hn.lerp(n, k).normalized()
                h = .06 + H * a ** 1.5 - .16 * H * abs(c) * a + (.10 * H if c == 0 else 0)
                g['v'].append(hit + hn * h)
                g['n'].append((hn - d * (.10 * a) + s * (.13 * c)).normalized())
                dd = d - hn * d.dot(hn)
                g['d'].append(dd.normalized() if dd.length > 1e-4 else d)
                g['c'].append(tint)
        for r_ in range(len(rows) - 1):
            for c in range(2):
                quad = (start + r_ * 3 + c, start + (r_ + 1) * 3 + c, start + (r_ + 1) * 3 + c + 1, start + r_ * 3 + c + 1)
                g['f'].append(quad)
                for vi in quad:
                    rr, cc = divmod(vi - start, 3)
                    g['uv'].append(uv0)
                    g['uv2'].append(((col + .5 + .5 * (cc - 1) * prof[rr]) / 4, 1 - rows[rr]))
        self.count += 1

    def build(self):
        for group, g in self.groups.items():
            new_mesh(f'plume_{group}', g['v'], g['f'], g['uv'], uv2=g['uv2'], cols=g['c'], dirs=g['d'], normals=g['n'])
        print(f'PLUMAGE {self.count} feathers', {k: len(v['f']) for k, v in self.groups.items()}, '(faces)')


def plumage(surf, cols_of_uv, eyes_, legs, leg_paths, seed=11, bare=None):
    """contour feathers over the bird, each a small leaf following the surface, shingled toward the tail"""
    rng = random.Random(seed)
    quills = Quills(surf)
    P, N, UV = surf.sample(220000)
    colours = cols_of_uv(UV)
    order = list(range(len(P)))
    rng.shuffle(order)
    taken = {}
    chosen = []
    for i in order:
        if bare and bare(P[i], colours[i]):
            continue
        kind = kind_at(P[i], N[i], colours[i], eyes_, legs)
        if kind is None:
            continue
        spacing = KINDS[kind][2]
        key = tuple(int(v // 6) for v in P[i])
        clash = any((q[0] - P[i][0]) ** 2 + (q[1] - P[i][1]) ** 2 + (q[2] - P[i][2]) ** 2 < spacing ** 2 and float(nq @ N[i]) > .2
                    for dx in (-1, 0, 1) for dy in (-1, 0, 1) for dz in (-1, 0, 1)
                    for q, nq in taken.get((key[0] + dx, key[1] + dy, key[2] + dz), ()))
        if clash:
            continue
        taken.setdefault(key, []).append((P[i], N[i]))
        chosen.append((i, kind))
    full = ((0.0, .3, .68, 1.0), (.74, 1.0, .94, .50))
    small = ((0.0, .55, 1.0), (.80, 1.0, .46))
    for i, kind in chosen:
        L, W, _, H, atlas = KINDS[kind]
        L *= rng.uniform(.86, 1.14)
        W *= rng.uniform(.88, 1.12)
        H *= rng.uniform(.75, 1.25)
        root = Vector(P[i])
        n = Vector(N[i])
        d = flow_at(kind, P[i])
        d = d - n * d.dot(n)
        if d.length < .15:
            continue
        d.normalize()
        s = n.cross(d).normalized()
        turn = rng.gauss(0, .13)
        d, s = d * math.cos(turn) + s * math.sin(turn), s * math.cos(turn) - d * math.sin(turn)
        base = root - d * (L * .30)                          # (the root a little before the point sampled)
        soft = kind in ('face', 'head')
        shade = 1 + rng.gauss(0, .028 if soft else .045)
        tint = (shade * (1 + rng.gauss(0, .014)), shade, shade * (1 + rng.gauss(0, .014)))
        rows, prof = small if kind in ('face', 'head', 'nape') else full
        # (no longer than the body under it, so that none stands out alone past its edge)
        while L > 2.6 and (surf.nearest(base + d * L)[0] - (base + d * L)).length > L * .26:
            L *= .74
        quills.add(GROUPS[kind], base, d, s, n, L, W, H, rng.choice(atlas), tint, (float(UV[i][0]), float(UV[i][1])), rows, prof)
        # (here and there a loose wisp standing off the rest: the soft outline of a bird at ease)
        if kind in ('breast', 'belly', 'nape', 'head') and rng.random() < (.20 if kind in ('breast', 'belly') else .10):
            turn = rng.gauss(0, .35)
            d2 = d * math.cos(turn) + s * math.sin(turn)
            s2 = n.cross(d2).normalized()
            lw = (1 + rng.gauss(0, .05),) * 3
            quills.add(GROUPS[kind], base + d * (L * .18), d2, s2, n, L * rng.uniform(1.02, 1.25), W * rng.uniform(.45, .62),
                       H * rng.uniform(1.8, 2.6), 2, lw, (float(UV[i][0]), float(UV[i][1])), rows, prof, follow=False)
    wing_rows(quills, rng)
    thighs(quills, rng, leg_paths)
    quills.build()


def wing_rows(quills, rng):
    """the long feathers of the folded wing: greater coverts, secondaries, primaries, in rows across it"""
    surf = quills.surf
    D = Vector((WING_D[0], 0, WING_D[1]))
    V = Vector((WING_V[0], 0, WING_V[1]))
    A = Vector((WING_A[0], MIDDLE_Y, WING_A[1]))
    rows = [  # (along, across from, to, step, length, width, stand-off, atlas, group)
        (21, -17, 11, 2.2, 12.0, 4.6, .72, 0, 'wing'),
        (30, -16, 11, 2.2, 16.0, 5.0, .60, 1, 'wing'),
        (41, -18, 10, 2.7, 24.0, 6.4, .42, 1, 'flight'),       # (secondaries: broad, round-tipped)
        (52, -22, 0, 2.8, 26.0, 6.6, .32, 1, 'flight'),
        (53, -3, 13, 2.2, 36.0, 5.2, .24, 3, 'flight'),        # (primaries: pointed, drawn to the wing's point)
        (62, -18, 0, 2.9, 28.0, 6.2, .18, 1, 'flight'),
        (64, 3, 13, 2.4, 42.0, 4.8, .12, 3, 'flight'),
        (74, -11, 5, 2.6, 28.0, 5.4, .08, 3, 'flight'),
    ]
    prof = (.74, .98, 1.0, .88, .62, .30)
    steps = (0.0, .18, .40, .62, .82, 1.0)
    for sgn in (-1, 1):
        for along, v0, v1, step, L, W, H, atlas, group in rows:
            v = v0 + rng.uniform(0, 1)
            while v <= v1:
                q = A + D * (along + rng.uniform(-.5, .5) + .018 * (v - 2) ** 2) + V * v
                hit = surf.bvh.ray_cast(Vector((q.x, MIDDLE_Y + sgn * 70, q.z)), Vector((0, -sgn, 0)), 100)[0]
                v += step * rng.uniform(.9, 1.1)
                if hit is None or abs(hit.y - MIDDLE_Y) < (9 if along < 50 else 3.5):
                    continue
                _, n, _ = surf.nearest(hit)
                aim = Vector((-86.0, MIDDLE_Y + sgn * 12.0, 106.0))
                way = (aim - hit).normalized() if along > 50 else D
                d = way - n * way.dot(n)
                d.normalize()
                s = n.cross(d).normalized()
                turn = rng.gauss(0, .008 if along > 40 else .025)
                d, s = d * math.cos(turn) + s * math.sin(turn), s * math.cos(turn) - d * math.sin(turn)
                mid, _, tri = surf.nearest(hit + d * (L * .34))
                w = surf.bary(tri, mid)
                uv = w @ surf.UV[tri]
                shade = 1 + rng.gauss(0, .025) - (.04 if group == 'flight' else 0)
                free = way * (L * .06) + Vector((0, -sgn * L * .05, 0))
                quills.add(group, hit, d, s, n, L * rng.uniform(.93, 1.07), W, H, atlas, (shade, shade, shade),
                           (float(uv[0]), float(uv[1])), steps, prof, follow=False, rest=free)


def thighs(quills, rng, leg_paths):
    """the leg's feathering, down to where the bare skin begins"""
    surf = quills.surf
    for path in leg_paths:
        for k in range(120):
            s_ = rng.uniform(0.0, .50) ** 1.1
            i = min(len(path) - 2, int(s_ * (len(path) - 1)))
            p = path[i].lerp(path[i + 1], s_ * (len(path) - 1) - i)
            down = (path[i + 1] - path[i]).normalized()
            a = down.orthogonal().normalized()
            b = down.cross(a)
            ang = rng.uniform(0, 2 * math.pi)
            n = a * math.cos(ang) + b * math.sin(ang)
            root = p + n * 2.1
            d = (down + n * rng.uniform(.05, .45)).normalized()
            side = n.cross(d).normalized()
            _, _, tri = surf.nearest(root)
            mid = surf.nearest(root)[0]
            uv = surf.bary(tri, mid) @ surf.UV[tri]
            t = .96 + rng.gauss(0, .05)
            quills.add('down', root - d * 1.6, d, side, n, rng.uniform(4.5, 6.8), rng.uniform(2.2, 3.0), .5, rng.choice((0, 2)),
                       (t, t, t), (float(uv[0]), float(uv[1])), (0.0, .3, .66, 1.0), (.8, 1.0, .9, .45), follow=False, rest=None)


def tail():
    """twelve long feathers, graduated, the middle pair the longest and uppermost"""
    root = Vector((-55.0, MIDDLE_Y, 131.0))
    tip = Vector(TAIL_TIP)
    D = (tip - root)
    full = D.length
    D.normalize()
    side = Vector((0, 1, 0))
    back = D.cross(side).normalized()
    if back.z < 0:
        back = -back
    lengths = (1.0, .93, .85, .76, .67, .58)
    v, f, uv, uv2, c, dirs, nors = [], [], [], [], [], [], []
    rng = random.Random(3)
    rows, cols_ = 22, 5
    for i, frac in enumerate(lengths):
        for sgn in (-1, 1):
            L = full * frac * rng.uniform(.98, 1.02)
            y_root = sgn * (1.1 + i * 1.8)
            y_tip = sgn * (.8 + i * 2.2)
            layer = (5 - i) * .48 + (.2 if sgn > 0 else 0)
            start = len(v)
            for r_ in range(rows):
                t = r_ / (rows - 1)
                w = 6.4 * (.62 + .38 * smooth(0, .16, t)) * (1 - .93 * smooth(.72, 1.0, t) ** 1.2)
                centre = root + D * (L * t) + side * (y_root + (y_tip - y_root) * t) + back * (layer + 2.2 * math.sin(math.pi * t) * (1 - t) - 1.2)
                for k in range(cols_):
                    a = k / (cols_ - 1) * 2 - 1
                    keel = .55 if k == 2 else (.25 if abs(a) < .6 else -.1)
                    v.append(centre + side * (a * w) + back * keel)
                    nors.append((back + side * (a * .35)).normalized())
                    dirs.append(D)
                    tone = 1 - .015 * (i % 3) - (.02 if abs(a) > .8 else 0)
                    c.append((tone, tone, tone))
            for r_ in range(rows - 1):
                for k in range(cols_ - 1):
                    quad = (start + r_ * cols_ + k, start + r_ * cols_ + k + 1, start + (r_ + 1) * cols_ + k + 1, start + (r_ + 1) * cols_ + k)
                    f.append(quad)
                    for vi in quad:
                        rr, cc = divmod(vi - start, cols_)
                        t = rr / (rows - 1)
                        uv.append((cc / (cols_ - 1), 1 - t))
                        uv2.append(((3 + .02 + .96 * cc / (cols_ - 1)) / 4, 1 - (.12 + .88 * t)))
    new_mesh('rectrix', v, f, uv, uv2=uv2, cols=c, dirs=dirs, normals=nors)
