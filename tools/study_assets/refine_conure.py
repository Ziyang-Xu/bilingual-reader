"""
Refines the mounted green-cheeked conure (ISSUE-02) from the Hunyuan3D reconstruction, adding to it
rather than remaking it (a bill and feet modelled anew were both rejected: the reconstruction's own are
good):
  - its bill, head, eyes, wings and perch kept as they came; its feet slimmed a little where they stand,
    their facets smoothed, and given claws;
  - some thousands of contour feathers growing over it, and a tail of twelve long ones, so that it is
    soft in outline and catches the light as plumage does;
  - maps painted for it: the head toned toward a khaki grey, the feet a greyer pink with scales, the
    eyes and bill glossy against the matte plumage and bark.

Two stages (the second needs numpy and Pillow):
  blender --background --python tools/study_assets/refine_conure.py -- --out DIR
  /usr/bin/python3 -E tools/study_assets/refine_conure.py --paint DIR [--head khaki|warm]
DIR gets conure.glb and its textures, conure_*.{jpg,png} (nothing else is touched: copy them into
web/assets/models{,/textures} once approved).
"""
import base64
import json
import math
import os
import struct
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

try:
    import bpy
    import bmesh
    from mathutils import Matrix, Vector, noise
    from mathutils.bvhtree import BVHTree
except ImportError:
    bpy = None

import conure_parts as parts
from conure_parts import FACE, at, head_coords, new_mesh, smooth

ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
RAW = os.path.join(ROOT, 'web', 'assets', 'models', 'raw', 'conure_hunyuan21_raw.glb')
MAP = 2048


def raw_image(index):
    """an image of the raw GLB, as PNG/JPEG bytes"""
    data = open(RAW, 'rb').read()
    jlen = struct.unpack_from('<I', data, 12)[0]
    gltf = json.loads(data[20:20 + jlen])
    im = gltf['images'][index]
    if 'uri' in im:
        return base64.b64decode(im['uri'].split(',', 1)[1])
    b = data[20 + jlen + 8:]
    bv = gltf['bufferViews'][im['bufferView']]
    return b[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]


def vertex_colours(obj, img):
    W, H = img.size
    px = np.empty(W * H * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(H, W, 4)
    me = obj.data
    uv = me.uv_layers.active.data
    col = np.zeros((len(me.vertices), 3))
    seen = np.zeros(len(me.vertices), bool)
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.loops[li].vertex_index
            if not seen[v]:
                u, w = uv[li].uv
                col[v] = px[int(min(.999, max(0, w)) * H), int(min(.999, max(0, u)) * W), :3] * 255
                seen[v] = True
    return col


def is_bark(c):
    r, g, b = c
    return 45 < r < 200 and -4 < r - g < 48 and -4 < g - b < 44 and not (g > r * .97 and g > b * 1.35)


def fit_circle(x, z):
    A = np.stack([2 * x, 2 * z, np.ones_like(x)], 1)
    c = np.linalg.lstsq(A, x * x + z * z, rcond=None)[0]
    cx, cz = c[0], c[1]
    return cx, cz, math.sqrt(c[2] + cx * cx + cz * cz)


def is_pink(c):
    r, g, b = c
    return r > 105 and r - g > 18 and -36 < g - b < 6 and g < 190          # (the bark's browns have less blue)


def on_bill(p):
    """the reconstruction's own bill (and the skin at its root)"""
    f, u, l = head_coords(p)
    return abs(l) < 8.0 and -25 < u < 1.0 and f - at(FACE, u) > .3


def foot_region(bm, col, cx, cz, r, y0):
    """a foot of the scan: the pink of it standing on the perch"""
    bm.verts.ensure_lookup_table()
    def fits(v):
        x, y, z = v.co
        rad = math.hypot(x - cx, z - cz)
        return (is_pink(col[v.index]) and abs(y - y0) < 13 and r - 1.6 < rad < r + 12.5 and z > cz - r * .7
                and abs(math.atan2(x - cx, z - cz)) < 2.45)
    left = {v for v in bm.verts if fits(v)}
    best, rest = [], []
    while left:
        start = left.pop()
        comp, stack = [start], [start]
        while stack:
            u = stack.pop()
            for e in u.link_edges:
                w = e.other_vert(u)
                if w in left:
                    left.discard(w)
                    comp.append(w)
                    stack.append(w)
        rest.append(comp)
    best = [v for c in rest if len(c) >= 14 for v in c]       # (the hind toes may be pieces of their own)
    # (and its shaded sides and undersides, paler or redder than the rest, a few points out)
    got, ring = set(best), list(best)
    for k in range(5):
        nxt = []
        for u in ring:
            for e in u.link_edges:
                w = e.other_vert(u)
                if w in got:
                    continue
                x, y, z = w.co
                rr, g, b = col[w.index]
                rad = math.hypot(x - cx, z - cz)
                if r - 1.0 < rad < r + 12.5 and abs(y - y0) < 14 and rr > 80 and rr - g > 9 and g - b < 15:
                    got.add(w)
                    nxt.append(w)
        ring = nxt
    return list(got)


def slim_foot(bm, foot, cx, cz, r, along=.84, wrap=.94, thick=.76):
    """the foot slimmer where it stands: narrower, flatter to the bark, its toes hardly shorter. What
    is about it is drawn along, less the farther off, so that nothing tears"""
    cyl = lambda p: (math.atan2(p.x - cx, p.z - cz), math.hypot(p.x - cx, p.z - cz))
    top = sorted(foot, key=lambda v: -cyl(v.co)[1])[:max(8, len(foot) // 6)]
    th0 = sum(cyl(v.co)[0] for v in top) / len(top)
    y0 = sum(v.co.y for v in foot) / len(foot)
    sole = r - .4
    move = {}
    for v in foot:
        th, rad = cyl(v.co)
        w = 1 - smooth(r + 6.0, r + 11.0, rad)                 # (the ankle held: it joins the belly)
        th2 = th0 + (th - th0) * wrap
        rad2 = sole + (rad - sole) * thick
        y2 = y0 + (v.co.y - y0) * along
        q = Vector((cx + math.sin(th2) * rad2, y2, cz + math.cos(th2) * rad2))
        move[v] = (q - v.co) * w
    ring, done = list(foot), set(foot)
    for k, share in enumerate((.6, .36, .2, .1)):
        nxt = {}
        for v in ring:
            for e in v.link_edges:
                w = e.other_vert(v)
                if w not in done:
                    nxt.setdefault(w, []).append(move[v])
        for w, ms in nxt.items():
            move[w] = sum(ms, Vector()) / len(ms) * (share / (1, .6, .36, .2)[k])
        ring, done = list(nxt), done | set(nxt)
    for v, d in move.items():
        v.co = v.co + d
    for it in range(2):                                        # (its facets smoothed)
        new = {v: v.co.lerp(sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(v.link_edges), .35) for v in foot}
        for v, p in new.items():
            v.co = p
    return y0


def claws(foot_pts, cx, cz, r, name):
    """a dark curved claw at the end of each toe (the toes wrap the perch forward and back)"""
    pts = [Vector(p) for p in foot_pts]
    th = [math.atan2(p.x - cx, p.z - cz) for p in pts]
    n = 0
    for sign in (1, -1):
        reach = max(t * sign for t in th)
        ends = [p for p, t in zip(pts, th) if t * sign > reach - .34]
        ends.sort(key=lambda p: p.y)
        groups = [[ends[0]]]
        for p in ends[1:]:
            (groups.append([p]) if p.y - groups[-1][-1].y > 1.3 else groups[-1].append(p))
        groups = sorted((g for g in groups if len(g) > 2), key=len, reverse=True)[:2]
        for g in groups:
            tip = max(g, key=lambda p: math.atan2(p.x - cx, p.z - cz) * sign)
            t_tip = math.atan2(tip.x - cx, tip.z - cz)
            rad = math.hypot(tip.x - cx, tip.z - cz)
            y = sum(p.y for p in g) / len(g)
            at_ = lambda t: Vector((cx + math.sin(t) * rad, y, cz + math.cos(t) * rad))
            rad += .55                                         # (set on the toe's back, so that it shows)
            path = [at_(t_tip - sign * a) for a in (.20, .10, 0.0)]
            radials = [Vector((q.x - cx, 0, q.z - cz)).normalized() for q in path]
            parts.claw(f'claw_{name}_{n}', path, radials, .95, 4.6)
            n += 1
    return n


def rasterise(obj, path, kind):
    """the bird's surface as maps in its texture's space: each texel's place, normal (mm) and kind"""
    me = obj.data
    me.calc_loop_triangles()
    uv = me.uv_layers.active.data
    N = MAP
    pos = np.zeros((N, N, 3), np.float32)
    nrm = np.zeros((N, N, 3), np.float32)
    mask = np.zeros((N, N), bool)
    what = np.zeros((N, N), np.uint8)
    normals = [v.normal.copy() for v in me.vertices]
    for tri in me.loop_triangles:
        U = np.array([uv[li].uv[:] for li in tri.loops]) * N
        V = np.array([me.vertices[me.loops[li].vertex_index].co[:] for li in tri.loops])
        NN = np.array([normals[me.loops[li].vertex_index][:] for li in tri.loops])
        K = np.array([kind[me.loops[li].vertex_index] for li in tri.loops])
        mn = np.floor(U.min(0) - 1).astype(int)
        mx = np.ceil(U.max(0) + 1).astype(int)
        x0, y0 = max(0, mn[0]), max(0, mn[1])
        x1, y1 = min(N - 1, mx[0]), min(N - 1, mx[1])
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + .5, np.arange(y0, y1 + 1) + .5)
        d = (U[1, 1] - U[2, 1]) * (U[0, 0] - U[2, 0]) + (U[2, 0] - U[1, 0]) * (U[0, 1] - U[2, 1])
        if abs(d) < 1e-9:
            continue
        a = ((U[1, 1] - U[2, 1]) * (xs - U[2, 0]) + (U[2, 0] - U[1, 0]) * (ys - U[2, 1])) / d
        b = ((U[2, 1] - U[0, 1]) * (xs - U[2, 0]) + (U[0, 0] - U[2, 0]) * (ys - U[2, 1])) / d
        c = 1 - a - b
        inside = (a >= -.02) & (b >= -.02) & (c >= -.02)
        if not inside.any():
            continue
        yy = (ys[inside] - .5).astype(int)
        xx = (xs[inside] - .5).astype(int)
        w = np.stack([a[inside], b[inside], c[inside]], 1)
        pos[yy, xx] = w @ V
        nrm[yy, xx] = w @ NN
        what[yy, xx] = K[np.argmax(w, 1)]
        mask[yy, xx] = True
    np.savez_compressed(path, pos=pos, nrm=nrm, mask=mask, kind=what)
    print(f'MAPS covered {mask.mean() * 100:.1f}%')


def build(out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=RAW)
    bird = next(o for o in bpy.data.objects if o.type == 'MESH')
    for o in list(bpy.data.objects):
        if o != bird:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.objects.active = bird
    bird.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    mod = bird.modifiers.new('Dec', 'DECIMATE')
    mod.ratio = 30000.0 / 40000.0
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bird.name = bird.data.name = 'conure_real'

    # mounted: scaled to 208 mm tail to crown, mirrored, turned (as prepare_conure_scan.py does)
    pts = [v.co.copy() for v in bird.data.vertices]
    mnz = min(p.z for p in pts)
    mxz = max(p.z for p in pts)
    raw_h = mxz - mnz
    perch = [p for p in pts if mnz + raw_h * .28 <= p.z <= mnz + raw_h * .45 and p.y < .05]
    pcx = sum(p.x for p in perch) / len(perch)
    pcy = sum(p.y for p in perch) / len(perch)
    scale = 208.0 / raw_h
    turn = Matrix.Rotation(math.radians(88.0), 4, 'Z')
    lift = 26.0 - mnz * scale
    for v in bird.data.vertices:
        p = Vector((-(v.co.x - pcx) * scale, (v.co.y - pcy) * scale, 0.0))
        p = turn @ p
        p.z = v.co.z * scale + lift
        v.co = p
    bird.data.flip_normals()
    bird.data.update()
    # (the scan's vertices split along its texture's seams: welded, so that it is one surface; the
    # seams stay, as they are the corners' own)
    bm = bmesh.new()
    bm.from_mesh(bird.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.06)
    bm.to_mesh(bird.data)
    bm.free()
    bird.data.update()

    img = bpy.data.images.load(os.path.join(out, '_raw_diff.png'))
    img_px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(img_px)
    img_px = img_px.reshape(img.size[1], img.size[0], 4)
    col = vertex_colours(bird, img)
    P = np.array([v.co[:] for v in bird.data.vertices])

    # the perch: the log's circle, from its bark well clear of the feet
    far = np.array([is_bark(c) for c in col]) & (np.abs(P[:, 1]) > 30) & (P[:, 2] < 150) & (P[:, 2] > 95)
    for _ in range(4):
        cx, cz, r = fit_circle(P[far, 0], P[far, 2])
        d = np.abs(np.hypot(P[:, 0] - cx, P[:, 2] - cz) - r)
        far = far & (d < max(1.5, np.percentile(d[far], 80)))
    print(f'PERCH centre x={cx:.2f} z={cz:.2f} radius={r:.2f} ({int(far.sum())} pts)')

    bm = bmesh.new()
    bm.from_mesh(bird.data)
    col = vertex_colours_of(bm, img_px)
    # the feet slimmed
    feet, leg_y = [], []
    for y0 in (-13.5, 17.0):
        foot = foot_region(bm, col, cx, cz, r, y0)
        leg_y.append(slim_foot(bm, foot, cx, cz, r))
        feet.append(foot)
        print(f'FOOT {len(foot)} verts about y={leg_y[-1]:.1f}')
    feet_pts = [[tuple(v.co) for v in f] for f in feet]

    # the scan's tail (one flat blade): cut away, its feathers to be grown anew
    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    col = vertex_colours_of(bm, img_px)
    red = (col[:, 0] > col[:, 1] * 1.25) & (col[:, 0] > 60)
    P = np.array([v.co[:] for v in bm.verts])
    rad = np.hypot(P[:, 0] - cx, P[:, 2] - cz)
    wood = (rad < r + 9) & (P[:, 2] > 92) & np.array([is_bark(c) for c in col])
    gone = (((P[:, 2] < 104) & (rad > r + 5)) | ((P[:, 0] < -57) & (P[:, 2] < 127) & red)) & ~wood
    doomed = [f for f in bm.faces if sum(gone[v.index] for v in f.verts) >= 2]
    bmesh.ops.delete(bm, geom=doomed, context='FACES')
    keep_largest(bm)
    print(f'TAIL faces cut={len(doomed)}')

    # fuller: the breast and belly most, the back and head a little, as a bird at ease holds its feathers
    bm.normal_update()
    for v in bm.verts:
        x, y, z = v.co
        f, u, l = head_coords(v.co)
        if z > 196:
            k = .45 * (1 - smooth(3.0, 9.0, f))
        elif x > -30 and z > 130:
            k = 1.25 * smooth(130, 150, z) * (1 - smooth(176, 196, z) * .6)
        else:
            k = .55 * smooth(112, 135, z)
        k *= smooth(r + 4.0, r + 12.0, math.hypot(x - cx, z - cz))      # (not the perch, nor the feet)
        v.co = v.co + v.normal * k

    # small holes (the weld's, the cut's) closed, each patch of one neighbour's colour (a point of the
    # texture, so that nothing of it is stretched across)
    bm.edges.ensure_lookup_table()
    made = bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)['faces']
    uvl = bm.loops.layers.uv.active
    fresh = set(made)
    for f in made:
        at_ = next((l[uvl].uv.copy() for v in f.verts for l in v.link_loops if l.face not in fresh), None)
        for loop in f.loops:
            loop[uvl].uv = at_ if at_ is not None else (0, 0)
        f.smooth = True
    print(f'FILLED {len(made)} holes')
    bm.normal_update()
    bm.to_mesh(bird.data)
    bm.free()
    for f in bird.data.polygons:
        f.use_smooth = True
    bird.data.update()

    surf = parts.Surface(bird)
    cols = vertex_colours(bird, img)
    found = parts.eye_centres(surf, cols)
    json.dump([[list(c), list(n)] for c, n in found], open(os.path.join(out, '_eyes.json'), 'w'))
    print('EYES', [tuple(round(a, 1) for a in c) for c, n in found])

    H, W = img_px.shape[:2]

    def cols_of_uv(uv):
        xi = np.clip((uv[:, 0] * W).astype(int), 0, W - 1)
        yi = np.clip((uv[:, 1] * H).astype(int), 0, H - 1)
        return img_px[yi, xi, :3] * 255

    top = cz + r

    def bare(p, c):
        """where no feather grows: the perch, the feet, the bill"""
        x, y, z = p
        d = math.hypot(x - cx, z - cz)
        if d < r + 3.5 or (d < r + 8 and (is_pink(c) or is_bark(c))) or (d < r + 14 and z < cz + 3):
            return True
        return z > 185 and on_bill(Vector(p))

    leg_paths = []
    for f, y in zip(feet_pts, leg_y):
        high = sorted((Vector(p) for p in f), key=lambda p: -math.hypot(p.x - cx, p.z - cz))[:max(8, len(f) // 10)]
        ankle = sum(high, Vector()) / len(high)
        knee = ankle + Vector((-.5, 0, 9.0))
        leg_paths.append([knee, knee.lerp(ankle, .5), ankle])
    parts.plumage(surf, cols_of_uv, found, [(y, top) for y in leg_y], leg_paths, bare=bare)
    parts.tail()
    for f, name in zip(feet_pts, ('r', 'l')):
        print(f'CLAWS {name}: {claws(f, cx, cz, r, name)}')

    # the plinth, collar, plaque and stem (as before)
    import prepare_conure_scan as mount
    mount.build_museum_stand(Vector((cx, 0.0, cz - r * .75)))
    for v in bpy.data.objects['branch_stem'].data.vertices:          # (its top slimmer, wholly within the perch)
        k = 1 - .30 * smooth(cz - r - 22, cz - r, v.co.z)
        v.co.x, v.co.y = cx + (v.co.x - cx) * k, v.co.y * k

    total = 0
    for o in bpy.data.objects:
        if o.type == 'MESH':
            o.data.calc_loop_triangles()
            total += len(o.data.loop_triangles)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'conure.glb'), export_format='GLB', export_yup=False,
                              export_texcoords=True, export_normals=True, export_materials='NONE', export_apply=True,
                              export_attributes=True, export_vertex_color='ACTIVE',
                              export_active_vertex_color_when_no_material=True)
    print(f'EXPORTED tris={total}')

    # what each point of the body is, for the painting: 1 a foot, 2 the bill, 3 the perch
    me = bird.data
    cols = vertex_colours(bird, img)
    own = {tuple(int(round(a * 10)) for a in p) for f in feet_pts for p in f}
    kind = np.zeros(len(me.vertices), np.float32)
    for i, v in enumerate(me.vertices):
        x, y, z = v.co
        d = math.hypot(x - cx, z - cz)
        if tuple(int(round(a * 10)) for a in v.co) in own:
            kind[i] = 1
        elif z > 185 and on_bill(v.co):
            kind[i] = 2
        elif d < r + 1.5 or (d < r + 7 and is_bark(cols[i])):
            kind[i] = 3
    rasterise(bird, os.path.join(out, '_maps.npz'), kind)


def vertex_colours_of(bm, px):
    """the raw texture's colour at each of a bmesh's vertices (0..255)"""
    H, W = px.shape[:2]
    uvl = bm.loops.layers.uv.active
    bm.verts.index_update()
    col = np.zeros((len(bm.verts), 3))
    for v in bm.verts:
        if v.link_loops:
            u, w = v.link_loops[0][uvl].uv
            col[v.index] = px[int(min(.999, max(0, w)) * H), int(min(.999, max(0, u)) * W), :3] * 255
    return col


def keep_largest(bm):
    """scraps cut loose are let go"""
    bm.verts.ensure_lookup_table()
    seen, found = set(), []
    for v in bm.verts:
        if v in seen or not v.link_faces:
            continue
        stack, comp = [v], []
        seen.add(v)
        while stack:
            u = stack.pop()
            comp.append(u)
            for e in u.link_edges:
                w = e.other_vert(u)
                if w not in seen:
                    seen.add(w)
                    stack.append(w)
        found.append(comp)
    big = max(len(c) for c in found)
    bmesh.ops.delete(bm, geom=[v for c in found if len(c) < big * .05 for v in c], context='VERTS')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')



if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    if '--paint' in argv:
        import conure_paint
        out = argv[argv.index('--paint') + 1]
        head_tone = argv[argv.index('--head') + 1] if '--head' in argv else 'khaki'
        conure_paint.paint(out, head_tone)
    else:
        out = argv[argv.index('--out') + 1]
        os.makedirs(out, exist_ok=True)
        open(os.path.join(out, '_raw_diff.png'), 'wb').write(raw_image(0))
        build(out)
