"""
Anatomical Museum-Grade Green-Cheeked Conure (Pyrrhura molinae) 3D Specimen Builder (v2)
Generates high-poly sculpted binary glTF (web/assets/models/conure.glb) in study-desk
millimeter coordinates (+Z up, -Y facing reader, +X right, Z=0 tabletop) plus a crisp
multi-angle studio verification turnaround render.

Run: blender --background --python tools/study_assets/build_conure.py
"""
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Euler, noise

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT_GLB = os.path.join(ROOT, 'web', 'assets', 'models', 'conure.glb')
# Retired 2026-12-07 (the formula-sculpted bird, turned down by the user): running it would overwrite
# the live bird with that one. The live bird comes from prepare_conure_scan.py.
if '--overwrite-live-bird' not in sys.argv:
    sys.exit('build_conure.py is retired and would overwrite web/assets/models/conure.glb; '
             'pass -- --overwrite-live-bird to run it anyway.')
PREVIEW_PNG = os.environ.get('CONURE_PREVIEW', '')

os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, base_rgba, rough=0.65, metal=0.0):
    m = bpy.data.materials.new(name)
    bsdf = m.node_tree.nodes.get('Principled BSDF') if m.node_tree else None
    if bsdf:
        bsdf.inputs['Base Color'].default_value = base_rgba
        bsdf.inputs['Roughness'].default_value = rough
        bsdf.inputs['Metallic'].default_value = metal
    return m


def link_obj(name, mesh, mat=None):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def apply_subsurf(obj, levels=1):
    mod = obj.modifiers.new('Subsurf', 'SUBSURF')
    mod.levels = levels
    mod.render_levels = levels
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.select_set(False)
    for p in obj.data.polygons:
        p.use_smooth = True


def loft_rings(name, rings, closed_u=True, cap_start=True, cap_end=True, mat=None):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    n_rings = len(rings)
    n_seg = len(rings[0])
    v_rings = [[bm.verts.new(Vector(p)) for p in r] for r in rings]
    for i in range(n_rings - 1):
        r0, r1 = v_rings[i], v_rings[i + 1]
        v0, v1 = i / max(1, n_rings - 1), (i + 1) / max(1, n_rings - 1)
        seg_count = n_seg if closed_u else n_seg - 1
        for j in range(seg_count):
            jn = (j + 1) % n_seg
            try:
                f = bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
            except ValueError:
                continue
            u0, u1 = j / n_seg, (j + 1) / n_seg
            for loop, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                loop[uv_layer].uv = uv
    if cap_start and closed_u:
        c = sum((v.co for v in v_rings[0]), Vector()) / n_seg
        vc = bm.verts.new(c)
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            try:
                f = bm.faces.new((vc, v_rings[0][jn], v_rings[0][j]))
                for l in f.loops:
                    l[uv_layer].uv = (0.5, 0.0)
            except ValueError:
                pass
    if cap_end and closed_u:
        c = sum((v.co for v in v_rings[-1]), Vector()) / n_seg
        vc = bm.verts.new(c)
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            try:
                f = bm.faces.new((vc, v_rings[-1][j], v_rings[-1][jn]))
                for l in f.loops:
                    l[uv_layer].uv = (0.5, 1.0)
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return link_obj(name, mesh, mat)


def eval_catmull(pts, t):
    n = len(pts) - 1
    u = max(0.0, min(1.0, t)) * n
    i = min(n - 1, int(u))
    f = u - i
    p0 = pts[max(0, i - 1)]
    p1 = pts[i]
    p2 = pts[min(n, i + 1)]
    p3 = pts[min(n, i + 2)]
    f2, f3 = f * f, f * f * f
    return 0.5 * (
        (2.0 * p1)
        + (-p0 + p2) * f
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * f2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * f3
    )


def tube_along_curve(name, pts, radii, n_len=24, n_rad=14, bark_amp=0.0, mat=None, cap=True):
    vpts = [Vector(p) for p in pts]
    rings = []
    prev_n = Vector((0, 0, 1))
    for i in range(n_len + 1):
        t = i / n_len
        p = eval_catmull(vpts, t)
        pn = eval_catmull(vpts, min(1.0, t + 0.015))
        pp = eval_catmull(vpts, max(0.0, t - 0.015))
        tang = (pn - pp).normalized()
        if abs(tang.dot(prev_n)) > 0.95:
            prev_n = Vector((1, 0, 0)) if abs(tang.x) < 0.8 else Vector((0, 1, 0))
        binorm = tang.cross(prev_n).normalized()
        norm = binorm.cross(tang).normalized()
        prev_n = norm
        ru = t * (len(radii) - 1)
        ri = min(len(radii) - 2, int(ru))
        rf = ru - ri
        r_base = radii[ri] * (1 - rf) + radii[ri + 1] * rf
        ring = []
        for j in range(n_rad):
            a = 2.0 * math.pi * j / n_rad
            r = r_base
            if bark_amp > 0:
                nv = noise.noise(Vector((math.cos(a) * 1.4, math.sin(a) * 1.4, t * 5.2)))
                ridge = math.sin(a * 7.0 + t * 8.0) * 0.35 + nv
                r *= (1.0 + bark_amp * ridge)
            ring.append(p + (norm * math.cos(a) + binorm * math.sin(a)) * r)
        rings.append(ring)
    return loft_rings(name, rings, closed_u=True, cap_start=cap, cap_end=cap, mat=mat)


# ------------------------------------------------------------------ 1. Viennese Walnut Plinth + Brass Collar + Plaque
def build_plinth(mats):
    prof = [
        (45.5, 0.0), (46.2, 2.2), (45.2, 4.5), (41.5, 6.2),
        (39.8, 8.6), (37.2, 11.4), (32.4, 14.2), (28.0, 16.5),
        (25.2, 18.6), (22.5, 20.0), (12.0, 20.2),
    ]
    rings = [[(r * math.cos(2 * math.pi * j / 32), r * math.sin(2 * math.pi * j / 32), z) for j in range(32)] for r, z in prof]
    loft_rings('plinth', rings, mat=mats['walnut'])

    bprof = [
        (13.2, 19.6), (13.8, 21.0), (12.4, 22.8), (10.6, 25.0),
        (11.4, 26.8), (9.8, 28.5), (8.4, 29.0),
    ]
    brings = [[(r * math.cos(2 * math.pi * j / 24), r * math.sin(2 * math.pi * j / 24), z) for j in range(24)] for r, z in bprof]
    loft_rings('brass_collar', brings, mat=mats['brass'])

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    nx, nz = 16, 4
    verts = []
    for iz in range(nz + 1):
        vz = iz / nz
        z = 4.6 + vz * 8.4
        r = 44.8 - vz * 6.8 + 0.9
        row = []
        for ix in range(nx + 1):
            ux = ix / nx
            ang = -math.pi / 2 + (ux - 0.5) * 0.68
            row.append(bm.verts.new(Vector((r * math.cos(ang), r * math.sin(ang), z))))
        verts.append(row)
    for iz in range(nz):
        for ix in range(nx):
            f = bm.faces.new((verts[iz][ix], verts[iz][ix + 1], verts[iz + 1][ix + 1], verts[iz + 1][ix]))
            for l, uv in zip(f.loops, [(ix / nx, iz / nz), ((ix + 1) / nx, iz / nz), ((ix + 1) / nx, (iz + 1) / nz), (ix / nx, (iz + 1) / nz)]):
                l[uv_layer].uv = uv
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new('plaque')
    bm.to_mesh(mesh)
    bm.free()
    link_obj('plaque', mesh, mats['plaque'])


# ------------------------------------------------------------------ 2. Natural Gnarled Fruitwood Branch Perch
def perch_center_at(x):
    t = (x + 56.0) / 112.0
    y = 2.0 + math.sin(t * math.pi * 1.15 - 0.3) * 4.2
    z = 115.0 + t * 8.5 + math.sin(t * math.pi) * 3.8
    r = 6.9 - t * 1.9 + math.sin(t * 9.0) * 0.25
    return Vector((x, y, z)), r


def build_branch(mats):
    stem_pts = [
        (0.0, 0.0, 24.0), (-3.5, 4.0, 52.0), (-7.0, 6.5, 82.0), (-6.0, 4.5, 108.0), (-4.0, 3.8, 118.5),
    ]
    tube_along_curve('branch_stem', stem_pts, [8.2, 7.6, 7.1, 6.8, 6.4], n_len=16, n_rad=12, bark_amp=0.11, mat=mats['bark'])

    limb_pts, limb_r = [], []
    for i in range(13):
        x = -58.0 + i * (116.0 / 12.0)
        p, r = perch_center_at(x)
        limb_pts.append((p.x, p.y, p.z))
        limb_r.append(r)
    tube_along_curve('branch_perch', limb_pts, limb_r, n_len=20, n_rad=12, bark_amp=0.10, mat=mats['bark'])

    twig_pts = [(30.0, 4.6, 123.5), (41.0, 6.0, 134.0), (52.0, 4.0, 145.0), (59.0, 1.5, 151.0)]
    tube_along_curve('branch_twig', twig_pts, [4.6, 3.6, 2.7, 2.0], n_len=10, n_rad=10, bark_amp=0.09, mat=mats['bark'])


# ------------------------------------------------------------------ 3. Compact Plump Pyrrhura molinae Body + Neck + Head
HEAD_YAW = 0.26
HEAD_PITCH = -0.05


def bird_head_xform(pt):
    """Smooth inquisitive head turn above upper shoulders (z > 176)."""
    z = pt.z
    w = max(0.0, min(1.0, (z - 175.0) / 22.0))
    w = w * w * (3.0 - 2.0 * w)
    if w <= 0.0:
        return pt
    pivot = Vector((0.0, -10.5, 189.0))
    rel = pt - pivot
    rot = Euler((HEAD_PITCH * w, 0.0, HEAD_YAW * w), 'XYZ').to_matrix()
    return pivot + rot @ rel


def build_body_head(mats):
    """
    Authentic compact, plump, cozy Green-Cheeked Conure posture:
    - Rounded-slightly-flattened crown (z ~ 218mm, ~98mm above perch)
    - Short fluffy neck tucked seamlessly into plump rounded cheeks & full breast!
    - Smooth dorsal mantle flowing into rump & tail coverts.
    """
    # (v_uv, center_y, center_z, rx_width, ry_front, ry_back, keel_pinch, crown_flat)
    stations = [
        # Crown dome
        (0.000, -13.2, 219.6,  1.2,  1.4,  1.4, 0.0, 0.0),
        (0.020, -13.0, 218.8,  6.2,  7.4,  7.8, 0.0, 0.14),
        (0.048, -12.6, 216.9, 11.8, 13.4, 13.6, 0.0, 0.18),
        (0.082, -12.2, 213.6, 15.6, 17.4, 16.8, 0.0, 0.12),
        # Eye level / broad rounded Pyrrhura cheeks & forehead
        (0.120, -11.8, 209.2, 17.6, 19.6, 18.2, 0.0, 0.04),
        (0.160, -11.4, 204.2, 18.4, 19.8, 18.6, 0.0, 0.0),
        # Plump fluffy lower cheeks / chin tucking smoothly into throat & nape (NO long dove neck!)
        (0.205, -10.6, 198.8, 18.2, 18.2, 18.4, 0.0, 0.0),
        (0.252,  -9.2, 193.2, 18.0, 17.8, 18.6, 0.04, 0.0),
        # Upper mantle & full rounded crop / breast
        (0.305,  -7.2, 187.2, 19.2, 19.8, 19.8, 0.09, 0.0),
        (0.362,  -4.6, 180.5, 21.0, 22.8, 21.2, 0.13, 0.0),
        (0.425,  -1.4, 173.0, 22.6, 25.4, 22.4, 0.15, 0.0),
        (0.492,   2.2, 164.8, 23.4, 26.8, 23.0, 0.16, 0.0),
        # Full mid-breast / keel
        (0.560,   6.2, 156.2, 23.0, 26.2, 22.6, 0.14, 0.0),
        (0.628,  10.4, 147.6, 21.6, 24.0, 21.6, 0.11, 0.0),
        # Lower belly curving down around perch & feathered tibial thighs
        (0.695,  14.8, 139.2, 19.6, 20.6, 20.0, 0.07, 0.0),
        (0.760,  19.2, 131.4, 17.2, 17.0, 18.2, 0.04, 0.0),
        (0.822,  23.6, 124.2, 14.4, 13.6, 15.8, 0.02, 0.0),
        # Rump / undertail coverts hugging tail root seamlessly
        (0.880,  27.8, 117.6, 11.4, 10.2, 13.0, 0.0, 0.0),
        (0.935,  31.6, 111.6,  8.2,  7.2,  9.6, 0.0, 0.0),
        (0.976,  34.6, 106.8,  5.0,  4.4,  6.2, 0.0, 0.0),
        (1.000,  36.4, 103.8,  2.0,  1.8,  2.6, 0.0, 0.0),
    ]

    n_seg = 28
    # Orbital depression centers matching exact eye positions on broad cheeks
    eye_l = Vector((-16.2, -19.2, 207.8))
    eye_r = Vector(( 16.2, -19.2, 207.8))

    rings, v_coords = [], []
    for v_uv, cy, cz, rx, ryf, ryb, keel, cflat in stations:
        v_coords.append(v_uv)
        ring = []
        for j in range(n_seg):
            u = j / n_seg
            ang = u * 2.0 * math.pi
            sx, cy_dir = math.sin(ang), math.cos(ang)  # +1 back (+Y), -1 front (-Y)
            ry = ryb if cy_dir >= 0 else ryf
            front_w, back_w = max(0.0, -cy_dir), max(0.0, cy_dir)

            # Subtle fluffy cheek fullness around lower face
            cheek_loft = 1.0
            if 0.12 <= v_uv <= 0.24 and abs(sx) > 0.55 and cy_dir < 0.2:
                cheek_loft += 0.07 * math.sin((v_uv - 0.12) / 0.12 * math.pi)

            x = sx * rx * cheek_loft * (1.0 + 0.04 * front_w * (1.0 - abs(sx)))
            y = cy + cy_dir * ry * (1.0 + keel * (front_w ** 2.4) - 0.04 * (back_w ** 2))
            z = cz
            if cflat > 0 and front_w > 0.2:
                z -= cflat * 2.2 * (front_w ** 2)

            if 0.62 <= v_uv <= 0.82 and abs(sx) > 0.45 and cy_dir < 0.25:
                thigh_w = math.sin((v_uv - 0.62) / 0.20 * math.pi) * (abs(sx) - 0.45) / 0.55
                x += math.copysign(2.6 * thigh_w, sx)
                z -= 2.4 * thigh_w

            pt = Vector((x, y, z))
            # Gentle flat orbital bed so bare white eye-ring sits cleanly PROUD & flush!
            for ep in (eye_l, eye_r):
                d_eye = (pt - ep).length
                if d_eye < 6.8:
                    ind = 0.5 * (1.0 + math.cos(math.pi * d_eye / 6.8))
                    to_c = (Vector((0.0, cy, cz)) - pt).normalized()
                    pt += to_c * (1.2 * ind)

            plum = noise.noise(pt * 0.055) * 0.48
            pt.x += sx * plum
            pt.y += cy_dir * plum
            ring.append(bird_head_xform(pt))
        rings.append(ring)

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    v_rings = [[bm.verts.new(p) for p in r] for r in rings]
    for i in range(len(rings) - 1):
        r0, r1 = v_rings[i], v_rings[i + 1]
        v0, v1 = v_coords[i], v_coords[i + 1]
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            f = bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
            u0, u1 = j / n_seg, (j + 1) / n_seg
            for l, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                l[uv_layer].uv = uv
    for idx, v_val, flip in ((0, 0.0, True), (-1, 1.0, False)):
        c = sum((v.co for v in v_rings[idx]), Vector()) / n_seg
        vc = bm.verts.new(c)
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            f = bm.faces.new((vc, v_rings[idx][jn], v_rings[idx][j]) if flip else (vc, v_rings[idx][j], v_rings[idx][jn]))
            for l in f.loops:
                l[uv_layer].uv = (0.5, v_val)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new('body')
    bm.to_mesh(mesh)
    bm.free()
    obj = link_obj('body', mesh, mats['body'])
    apply_subsurf(obj, levels=1)
    return obj


# ------------------------------------------------------------------ 4. Authentic Stout Closed Pyrrhura Beak + Cere + Proud White Eye-Rings
def build_beak_and_eyes(mats):
    # Compact, rounded, stout Pyrrhura upper beak curving tightly over a snugly closed lower mandible!
    # Head front face at eye/beak level is around y = -31.2, z = 205..210
    spine = [
        (0.0, -26.5, 206.5, 7.2, 6.2, 0.0),   # embedded seamlessly into face/lores
        (0.0, -30.5, 207.2, 7.4, 6.6, 0.0),   # cere exit (broad bulbous conure beak base!)
        (0.0, -34.2, 206.4, 6.5, 6.2, 0.4),   # rounded upper culmen arch
        (0.0, -37.0, 204.2, 5.1, 5.1, 0.5),   # tomial curve
        (0.0, -38.4, 201.0, 3.4, 3.9, 0.1),   # compact curved hook
        (0.0, -37.8, 197.4, 1.8, 2.5, 0.0),   # tapering tip
        (0.0, -35.8, 194.6, 0.5, 0.8, 0.0),   # neat hooked tip
    ]
    n_rad = 22
    rings = []
    for i, (cx, cy, cz, rx, rz, notch) in enumerate(spine):
        p = Vector((cx, cy, cz))
        pn = Vector(spine[min(len(spine) - 1, i + 1)][:3])
        pp = Vector(spine[max(0, i - 1)][:3])
        tang = (pn - pp).normalized()
        right = Vector((1.0, 0.0, 0.0))
        up = tang.cross(right).normalized()
        ring = []
        for j in range(n_rad):
            a = 2.0 * math.pi * j / n_rad
            ca, sa = math.cos(a), math.sin(a)
            r_x = rx * sa
            if ca >= 0:
                r_z = rz * (ca ** 0.72) * 1.12
            else:
                edge = (1.0 - abs(ca)) ** 0.55
                r_z = rz * ca * 0.56 - notch * edge
            ker = 0.03 * rx * math.sin(a * 6.0)
            pt = p + right * (r_x + math.copysign(ker, sa)) + up * r_z
            ring.append(bird_head_xform(pt))
        rings.append(ring)
    ub = loft_rings('beak_upper', rings, mat=mats['beak'])

    # Lower mandible tucked TIGHTLY CLOSED right up into the upper mandible cutting rim (ZERO mouth gap!)
    lspine = [
        (0.0, -25.0, 201.2, 6.6, 5.0),
        (0.0, -29.2, 200.6, 6.2, 4.9),
        (0.0, -32.8, 200.2, 5.0, 4.2),
        (0.0, -35.2, 200.6, 3.3, 3.0),
        (0.0, -36.2, 201.4, 1.2, 1.3),
    ]
    lrings = []
    for i, (cx, cy, cz, rx, rz) in enumerate(lspine):
        p = Vector((cx, cy, cz))
        pn = Vector(lspine[min(len(lspine) - 1, i + 1)][:3])
        pp = Vector(lspine[max(0, i - 1)][:3])
        tang = (pn - pp).normalized()
        right = Vector((1.0, 0.0, 0.0))
        up = tang.cross(right).normalized()
        ring = []
        for j in range(18):
            a = 2.0 * math.pi * j / 18
            ca, sa = math.cos(a), math.sin(a)
            r_z = rz * (ca * 0.65 if ca > 0 else ca * 1.05)
            pt = p + right * (rx * sa) + up * r_z
            ring.append(bird_head_xform(pt))
        lrings.append(ring)
    lb = loft_rings('beak_lower', lrings, mat=mats['beak'])

    # Fleshy pillowy cere band arching smoothly across upper beak bridge with recessed oval nares
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=1.0)
    uv_layer = bm.loops.layers.uv.new('UVMap')
    for v in bm.verts:
        x, y, z = v.co.x * 7.6, v.co.y * 2.8, v.co.z * 2.4
        z -= 0.042 * (x * x)
        for nx in (-2.7, 2.7):
            dn = math.hypot((x - nx) * 1.15, (z - 0.2) * 1.4)
            if dn < 1.65 and y < 0.6:
                pit = 0.5 * (1.0 + math.cos(math.pi * dn / 1.65))
                y += 1.6 * pit
        v.co = bird_head_xform(Vector((x, -31.8 + y, 212.4 + z)))
    for f in bm.faces:
        for l in f.loops:
            l[uv_layer].uv = (0.5, 0.5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    cmesh = bpy.data.meshes.new('cere')
    bm.to_mesh(cmesh)
    bm.free()
    link_obj('cere', cmesh, mats['cere'])

    # Twin sleek creamy-white periophthalmic eye-rings + big wet glossy obsidian eyes (zero far-cheek poke-out!)
    for side_idx, sx in enumerate((-1.0, 1.0)):
        eye_dir_local = Vector((sx * 0.88, -0.46, 0.06)).normalized()
        eye_center_local = Vector((sx * 14.5, -19.8, 208.4)) + eye_dir_local * 1.15
        up_ref = Vector((0.0, 0.0, 1.0))
        tan_u = up_ref.cross(eye_dir_local).normalized()
        tan_v = eye_dir_local.cross(tan_u).normalized()

        # Delicate creamy-white Pyrrhura periophthalmic skin ring flush into cheek
        n_maj, n_min = 24, 10
        er_rings = []
        for i in range(n_maj):
            theta = 2.0 * math.pi * i / n_maj
            rmaj_u, rmaj_v = 3.25, 2.95
            c_dir = tan_u * math.cos(theta) * rmaj_u + tan_v * math.sin(theta) * rmaj_v
            wrinkle = 1.0 + 0.04 * math.sin(theta * 14.0)
            rad_n = c_dir.normalized()
            ring = []
            for j in range(n_min):
                phi = 2.0 * math.pi * j / n_min
                out_bias = 0.58 - 0.30 * max(0.0, math.cos(phi)) - 0.022 * (c_dir.length ** 1.5)
                local_off = c_dir + rad_n * (1.12 * math.cos(phi) * wrinkle) + eye_dir_local * (out_bias + 0.48 * math.sin(phi))
                ring.append(bird_head_xform(eye_center_local + local_off))
            er_rings.append(ring)
        er_rings.append(er_rings[0])
        loft_rings(f'eye_ring_{side_idx}', er_rings, closed_u=True, cap_start=False, cap_end=False, mat=mats['eye_ring'])

        # Big soulful glossy dark obsidian-chestnut parrot eye nestled proudly in center of ring
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=12, radius=2.85)
        uv_layer = bm.loops.layers.uv.new('UVMap')
        for v in bm.verts:
            p_local = tan_u * v.co.x + tan_v * v.co.y + eye_dir_local * (v.co.z * 0.72 + 1.05)
            v.co = bird_head_xform(eye_center_local + p_local)
        ec_world = bird_head_xform(eye_center_local)
        for f in bm.faces:
            for l in f.loops:
                rel = l.vert.co - ec_world
                ru = rel.dot(tan_u) / 5.6 + 0.5
                rv = rel.dot(tan_v) / 5.6 + 0.5
                l[uv_layer].uv = (max(0.0, min(1.0, ru)), max(0.0, min(1.0, rv)))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        emesh = bpy.data.meshes.new(f'eye_{side_idx}')
        bm.to_mesh(emesh)
        bm.free()
        link_obj(f'eye_{side_idx}', emesh, mats['eye'])


# ------------------------------------------------------------------ 5. Smoothly Seated Layered Folded Wings (Base Shell + 33 Sculpted Feathers/side)
def add_feather_blade(bm, uv_layer, root, axis_len, axis_width, axis_out, length, width, arch=1.8, cup=0.65, thick=0.55, uv_col=(0.0, 1.0), uv_row=(0.0, 1.0), pointed=0.65, double_sided=False, nu=3, nv=4):
    top_grid, bot_grid = [], []
    for iv in range(nv + 1):
        t = iv / nv
        # Keep blade card clean & full so alpha-cutout photographic feather sprite defines the true wispy barb silhouette!
        if t < 0.12:
            w_prof = 0.72 + 0.28 * (t / 0.12)
        else:
            ft = min(1.0, max(0.0, (t - 0.12) / 0.88))
            w_prof = max(0.32, 1.0 - (ft ** 2.4) * (0.28 + pointed * 0.25))
        cur_w = width * w_prof
        camber = math.sin(t * math.pi) * arch
        trow, brow = [], []
        for iu in range(nu + 1):
            s = (iu / nu) * 2.0 - 1.0
            rachis = max(0.0, 1.0 - abs(s) * 4.0) * 0.34 * (1.0 - t * 0.55)
            cup_z = -(s * s) * cup
            th = thick * (1.0 - abs(s) * 0.72) * (1.0 - t * 0.65)
            center = root + axis_len * (t * length) + axis_width * (s * cur_w * 0.5) + axis_out * (camber + cup_z + rachis)
            trow.append(bm.verts.new(center + (axis_out * (th * 0.5) if double_sided else Vector())))
            if double_sided:
                brow.append(bm.verts.new(center - axis_out * (th * 0.5)))
        top_grid.append(trow)
        if double_sided:
            bot_grid.append(brow)

    u0_r, u1_r = uv_col
    v0_r, v1_r = uv_row
    for iv in range(nv):
        tv0 = v0_r + (v1_r - v0_r) * (iv / nv)
        tv1 = v0_r + (v1_r - v0_r) * ((iv + 1) / nv)
        for iu in range(nu):
            tu0 = u0_r + (u1_r - u0_r) * (iu / nu)
            tu1 = u0_r + (u1_r - u0_r) * ((iu + 1) / nu)
            f_top = bm.faces.new((top_grid[iv][iu], top_grid[iv][iu + 1], top_grid[iv + 1][iu + 1], top_grid[iv + 1][iu]))
            for l, uv in zip(f_top.loops, [(tu0, tv0), (tu1, tv0), (tu1, tv1), (tu0, tv1)]):
                l[uv_layer].uv = uv
            if double_sided:
                f_bot = bm.faces.new((bot_grid[iv][iu + 1], bot_grid[iv][iu], bot_grid[iv + 1][iu], bot_grid[iv + 1][iu + 1]))
                for l, uv in zip(f_bot.loops, [(tu1, tv0), (tu0, tv0), (tu0, tv1), (tu1, tv1)]):
                    l[uv_layer].uv = uv
    if double_sided:
        for iv in range(nv):
            for edge_iu, rev in ((0, False), (nu, True)):
                vs = (top_grid[iv][edge_iu], top_grid[iv + 1][edge_iu], bot_grid[iv + 1][edge_iu], bot_grid[iv][edge_iu])
                if rev:
                    vs = tuple(reversed(vs))
                try:
                    f = bm.faces.new(vs)
                    for l in f.loops:
                        l[uv_layer].uv = (u0_r if edge_iu == 0 else u1_r, v0_r + (v1_r - v0_r) * (iv / nv))
                except ValueError:
                    pass


def build_wings(mats):
    bm_base = bmesh.new()
    uv_base = bm_base.loops.layers.uv.new('UVMap')
    bm_cov = bmesh.new()
    uv_cov = bm_cov.loops.layers.uv.new('UVMap')
    bm_flt = bmesh.new()
    uv_flt = bm_flt.loops.layers.uv.new('UVMap')
    bm_plume = bmesh.new()
    uv_plume = bm_plume.loops.layers.uv.new('UVMap')

    # Exact UV bounds on conure_feathers_rgba.png (Blender v = 1 - v_glTF so quill top -> tip bottom!)
    COL_OLIVE = (0.04, 0.26)
    ROW_OLIVE = (0.76, 0.18)
    COL_BREAST = (0.31, 0.51)
    ROW_BREAST = (0.76, 0.15)
    COL_FLIGHT = (0.58, 0.76)
    ROW_FLIGHT = (0.83, 0.05)

    for sx in (-1.0, 1.0):
        # Smooth teardrop-rounded folded-wing cushion shell seamlessly tucked into shoulder & flank
        # (kept as solid `wing_base` using opaque velvety olive plumage so alpha-cutout feathers overlap lushly!)
        shell_st = [
            # (z, y_mid, x_in, x_out, half_y_span)
            (184.5,  3.0, 13.5, 16.2,  4.2),
            (180.5,  2.0, 15.2, 20.2, 10.2),
            (173.0,  3.2, 16.4, 22.8, 14.4),
            (163.0,  7.2, 16.8, 23.8, 16.2),
            (151.0, 13.0, 15.6, 22.2, 15.2),
            (139.0, 19.6, 13.4, 19.4, 12.8),
            (127.0, 26.2, 10.2, 15.2,  9.2),
            (116.0, 32.4,  6.2,  9.8,  5.2),
        ]
        n_sh = 20
        sh_rings = []
        for idx, (zs, ym, xin, xout, hys) in enumerate(shell_st):
            ring = []
            for j in range(n_sh):
                a = 2.0 * math.pi * j / n_sh
                ca, sa = math.cos(a), math.sin(a)
                xv = sx * (xin + (xout - xin) * (0.5 + 0.5 * ca))
                yv = ym + sa * hys
                zv = zs - sa * 3.0
                ring.append(bm_base.verts.new(Vector((xv, yv, zv))))
            sh_rings.append(ring)
        for i in range(len(sh_rings) - 1):
            r0, r1 = sh_rings[i], sh_rings[i + 1]
            # Map strictly onto olive-green back/flank zone of conure_body_diff.jpg (u=0.02..0.24, vb=0.35..0.85)
            v0 = 0.35 + 0.50 * (i / (len(sh_rings) - 1))
            v1 = 0.35 + 0.50 * ((i + 1) / (len(sh_rings) - 1))
            for j in range(n_sh):
                jn = (j + 1) % n_sh
                verts_f = (r0[j], r0[jn], r1[jn], r1[j]) if sx > 0 else (r0[jn], r0[j], r1[j], r1[jn])
                u0 = 0.02 + 0.20 * (j / n_sh)
                u1 = 0.02 + 0.20 * ((j + 1) / n_sh)
                try:
                    f = bm_base.faces.new(verts_f)
                    for l, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                        l[uv_base].uv = uv
                except ValueError:
                    pass
        for idx in (0, -1):
            c = sum((v.co for v in sh_rings[idx]), Vector()) / n_sh
            vc = bm_base.verts.new(c)
            for j in range(n_sh):
                jn = (j + 1) % n_sh
                try:
                    f = bm_base.faces.new((vc, sh_rings[idx][j], sh_rings[idx][jn]))
                    for l in f.loops:
                        l[uv_base].uv = (0.12, 0.38 if idx == 0 else 0.82)
                except ValueError:
                    pass

        # Tier 1: Smoothly seated Shoulder / Lesser Coverts (9 overlapping rounded photographic olive feathers)
        for k in range(9):
            f = k / 8.0
            y0 = -6.5 + f * 19.5
            z0 = 179.0 - abs(f - 0.38) * 5.8
            x0 = sx * (19.6 + math.sin(f * math.pi) * 2.4 - f * 1.0)
            root = Vector((x0, y0, z0))
            alen = Vector((sx * 0.04, 0.54, -0.84)).normalized()
            aout = Vector((sx * 0.92, (f - 0.35) * 0.36, 0.12)).normalized()
            awid = aout.cross(alen).normalized() * sx
            add_feather_blade(
                bm_cov, uv_cov, root, alen, awid, aout,
                length=18.5 + math.sin(f * math.pi) * 4.0, width=12.4, arch=1.1, cup=0.70,
                uv_col=COL_OLIVE, uv_row=ROW_OLIVE, pointed=0.18, double_sided=False,
            )

        # Tier 2: Median Coverts (9 overlapping scalloped mid-wing photographic olive feathers)
        for k in range(9):
            f = k / 8.0
            y0 = -4.5 + f * 22.5
            z0 = 168.5 - f * 5.2
            x0 = sx * (22.2 + math.sin(f * math.pi) * 1.6 - f * 2.0)
            root = Vector((x0, y0, z0))
            alen = Vector((-sx * 0.09, 0.59, -0.80)).normalized()
            aout = Vector((sx * 0.90, (f - 0.25) * 0.40, 0.06)).normalized()
            awid = aout.cross(alen).normalized() * sx
            add_feather_blade(
                bm_cov, uv_cov, root, alen, awid, aout,
                length=25.0 + f * 3.8, width=13.0, arch=1.2, cup=0.72,
                uv_col=COL_OLIVE, uv_row=ROW_OLIVE, pointed=0.30, double_sided=False,
            )

        # Tier 3: Greater Coverts (8 sleek back-hugging photographic olive feathers tapering into flight primaries)
        for k in range(8):
            f = k / 7.0
            y0 = 1.0 + f * 23.0
            z0 = 156.0 - f * 7.5
            x0 = sx * (21.4 - f * 4.4 + math.sin(f * math.pi) * 1.2)
            tip = Vector((sx * (12.2 - f * 6.0), 27.5 + f * 12.0, 126.0 - f * 6.5))
            root = Vector((x0, y0, z0))
            span = tip - root
            alen = span.normalized()
            aout = Vector((sx * 0.85, 0.40 + f * 0.15, 0.08)).normalized()
            aout = (aout - alen * aout.dot(alen)).normalized()
            awid = aout.cross(alen).normalized() * sx
            add_feather_blade(
                bm_cov, uv_cov, root, alen, awid, aout,
                length=span.length * 1.06, width=12.2, arch=1.1, cup=0.68,
                uv_col=COL_OLIVE, uv_row=ROW_OLIVE, pointed=0.45, double_sided=False,
            )

        # Tier 4: Primary & Secondary Flight Remiges (9 stepped photographic turquoise-blue flight blades!)
        for k in range(9):
            f = k / 8.0
            y0 = 5.5 + f * 21.5
            z0 = 146.5 - f * 8.5
            x0 = sx * (19.6 - f * 6.5) + sx * (1.2 - f * 0.6)
            tip_x = sx * (1.6 + (1.0 - f) * 2.4) - sx * (0.8 if sx > 0 and k < 3 else 0.0)
            tip_y = 44.5 - f * 12.0 + (1.0 - f) * 9.5
            tip_z = 90.0 + f * 23.0
            root = Vector((x0, y0, z0))
            span = Vector((tip_x, tip_y, tip_z)) - root
            length = span.length
            alen = span.normalized()
            aout = Vector((sx * (0.82 - f * 0.22), 0.42 + f * 0.22, 0.20)).normalized()
            aout = (aout - alen * aout.dot(alen)).normalized()
            awid = aout.cross(alen).normalized() * sx
            add_feather_blade(
                bm_flt, uv_flt, root, alen, awid, aout,
                length=length * 1.04, width=11.6 - f * 0.6, arch=2.1 - f * 0.5, cup=0.72,
                uv_col=COL_FLIGHT, uv_row=ROW_FLIGHT, pointed=0.78, double_sided=False,
            )

        # Sleek rump / uppertail covert plumes flowing seamlessly over tail base (zero spiky flaring!)
        for k in range(4):
            f = k / 3.0
            root = Vector((sx * (2.0 + f * 5.8), 26.2 + f * 2.5, 126.5 - f * 5.5))
            alen = Vector((-sx * 0.06, 0.44, -0.89)).normalized()
            aout = Vector((sx * 0.30, 0.92, 0.24)).normalized()
            aout = (aout - alen * aout.dot(alen)).normalized()
            awid = aout.cross(alen).normalized() * sx
            add_feather_blade(
                bm_plume, uv_plume, root, alen, awid, aout,
                length=22.0 - f * 2.5, width=9.6, arch=0.9, cup=0.40,
                uv_col=COL_OLIVE, uv_row=ROW_OLIVE, pointed=0.45, double_sided=False, nu=2, nv=3,
            )

    for nm, bm, mat in (
        ('wing_base', bm_base, mats['body']),
        ('wing_coverts', bm_cov, mats['wing_coverts']),
        ('wing_flights', bm_flt, mats['wing_flights']),
        ('body_plumes', bm_plume, mats['wing_coverts']),
    ):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(nm)
        bm.to_mesh(mesh)
        bm.free()
        link_obj(nm, mesh, mat)


# ------------------------------------------------------------------ 6. Graduated Wedge-Shaped Conure Tail (Deeply Seated in Rump)
def build_tail(mats):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    specs = [
        (-3.6, -0.095,  70.0,  9.6, -0.60),
        ( 3.6,  0.095,  70.0,  9.6, -0.60),
        (-2.7, -0.070,  84.0, 10.0, -0.35),
        ( 2.7,  0.070,  84.0, 10.0, -0.35),
        (-1.8, -0.048,  96.0, 10.4, -0.10),
        ( 1.8,  0.048,  96.0, 10.4, -0.10),
        (-1.0, -0.026, 108.0, 10.8,  0.15),
        ( 1.0,  0.026, 108.0, 10.8,  0.15),
        (-0.32, -0.009, 118.0, 11.2, 0.42),
        ( 0.32,  0.009, 118.0, 11.2, 0.42),
    ]
    for idx, (ox, ang, length, width, zoff) in enumerate(specs):
        # Tightly imbricated graduated Pyrrhura wedge tail (sleek, cohesive in side profile!)
        root = Vector((ox, 29.5 + zoff * 0.55, 115.5 + zoff * 0.4))
        alen = Vector((math.sin(ang), 0.34, -0.94)).normalized()
        aout = Vector((0.0, 0.94, 0.34)).normalized()
        aout = (aout - alen * aout.dot(alen)).normalized()
        awid = aout.cross(alen).normalized()
        add_feather_blade(
            bm, uv_layer, root, alen, awid, aout,
            length=length, width=width * 1.24, arch=2.2 + (length / 118.0) * 1.4, cup=0.45,
            uv_col=(0.81, 0.95), uv_row=(0.83, 0.05), pointed=0.82, double_sided=False,
        )
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new('tail')
    bm.to_mesh(mesh)
    bm.free()
    link_obj('tail', mesh, mats['tail'])


# ------------------------------------------------------------------ 7. Anatomical Zygodactyl Feet & Curved Claws Gripping the Branch
def build_feet_and_claws(mats):
    bm_feet = bmesh.new()
    uv_feet = bm_feet.loops.layers.uv.new('UVMap')
    bm_claws = bmesh.new()
    uv_claws = bm_claws.loops.layers.uv.new('UVMap')

    def add_seg_tube(bm, uv_layer, pts, rads, n_len=12, n_rad=10):
        vpts = [Vector(p) for p in pts]
        rings = []
        prev_n = Vector((1, 0, 0))
        for i in range(n_len + 1):
            t = i / n_len
            p = eval_catmull(vpts, t)
            pn = eval_catmull(vpts, min(1.0, t + 0.03))
            pp = eval_catmull(vpts, max(0.0, t - 0.03))
            tang = (pn - pp).normalized()
            if abs(tang.dot(prev_n)) > 0.92:
                prev_n = Vector((0, 0, 1))
            bi = tang.cross(prev_n).normalized()
            no = bi.cross(tang).normalized()
            prev_n = no
            ru = t * (len(rads) - 1)
            ri = min(len(rads) - 2, int(ru))
            rf = ru - ri
            r = rads[ri] * (1 - rf) + rads[ri + 1] * rf
            rings.append([bm.verts.new(p + (no * math.cos(2 * math.pi * j / n_rad) + bi * math.sin(2 * math.pi * j / n_rad)) * r) for j in range(n_rad)])
        for i in range(n_len):
            for j in range(n_rad):
                jn = (j + 1) % n_rad
                f = bm.faces.new((rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j]))
                for l in f.loops:
                    l[uv_layer].uv = (j / n_rad, i / n_len)
        for idx, flip in ((0, True), (-1, False)):
            c = sum((v.co for v in rings[idx]), Vector()) / n_rad
            vc = bm.verts.new(c)
            for j in range(n_rad):
                jn = (j + 1) % n_rad
                try:
                    f = bm.faces.new((vc, rings[idx][jn], rings[idx][j]) if flip else (vc, rings[idx][j], rings[idx][jn]))
                    for l in f.loops:
                        l[uv_layer].uv = (0.5, 0.5)
                except ValueError:
                    pass

    for sx in (-1.0, 1.0):
        foot_x = sx * 12.2
        bc, br = perch_center_at(foot_x)
        hip = Vector((sx * 13.8, bc.y + 5.0, bc.z + br + 16.5))
        ankle = Vector((foot_x, bc.y + 1.5, bc.z + br + 3.0))
        foot_pad = Vector((foot_x, bc.y - 0.5, bc.z + br + 1.1))
        add_seg_tube(bm_feet, uv_feet, [hip, (hip + ankle) * 0.5 + Vector((0, 1.8, 0)), ankle, foot_pad], [3.6, 3.0, 2.7, 2.9], n_len=10, n_rad=10)

        toe_defs = [
            (sx *  3.2, -1.0, 128.0, 1.85, 5.4),
            (sx * -2.0, -1.0, 112.0, 1.70, 4.6),
            (sx *  2.8,  1.0, 118.0, 1.75, 4.8),
            (sx * -1.8,  1.0,  96.0, 1.55, 4.0),
        ]
        for dx, dy, arc_deg, r_toe, claw_len in toe_defs:
            tpts, trads = [], []
            for k in range(6):
                f = k / 5.0
                ang = math.radians(arc_deg * f)
                tx = foot_x + dx * (0.25 + 0.75 * f)
                tc, tr = perch_center_at(tx)
                R = tr + r_toe * 0.78
                tpts.append((tx, tc.y + dy * math.sin(ang) * R, tc.z + math.cos(ang) * R))
                trads.append(r_toe * (1.0 - f * 0.26) * (1.0 + 0.14 * math.sin(f * math.pi * 2.5)))
            add_seg_tube(bm_feet, uv_feet, tpts, trads, n_len=8, n_rad=6)

            tip, prev = Vector(tpts[-1]), Vector(tpts[-2])
            tdir = (tip - prev).normalized()
            inward = (Vector((tip.x, bc.y, bc.z)) - tip).normalized()
            cpts = [
                tip - tdir * 0.6,
                tip + tdir * (claw_len * 0.45) + inward * (claw_len * 0.14),
                tip + tdir * (claw_len * 0.80) + inward * (claw_len * 0.48),
                tip + tdir * (claw_len * 0.92) + inward * (claw_len * 0.86),
            ]
            add_seg_tube(bm_claws, uv_claws, cpts, [r_toe * 0.72, r_toe * 0.56, r_toe * 0.32, 0.14], n_len=6, n_rad=6)

    for nm, bm, mat in (('feet', bm_feet, mats['feet']), ('claws', bm_claws, mats['claws'])):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(nm)
        bm.to_mesh(mesh)
        bm.free()
        link_obj(nm, mesh, mat)


# ------------------------------------------------------------------ Studio Verification Render (Bright Crisp 3-Point SUN Lighting)
def render_preview(out_path):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 960
    scene.render.resolution_y = 720

    world = bpy.data.worlds.new('Studio')
    scene.world = world
    bg = world.node_tree.nodes.get('Background') if world.node_tree else None
    if bg:
        bg.inputs['Color'].default_value = (0.16, 0.15, 0.14, 1.0)
        bg.inputs['Strength'].default_value = 0.65

    def add_sun(name, loc, energy, color=(1, 1, 1)):
        ld = bpy.data.lights.new(name, type='SUN')
        ld.energy = energy
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        lo.rotation_euler = (Vector((0, 0, 140)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(lo)

    add_sun('KeySun', (-220, -320, 340), 4.2, (1.0, 0.96, 0.88))
    add_sun('FillSun', (260, -180, 160), 1.6, (0.86, 0.92, 1.0))
    add_sun('RimSun', (80, 280, 260), 2.4, (1.0, 0.92, 0.80))

    cam_d = bpy.data.cameras.new('Cam')
    cam_d.clip_start = 1.0
    cam_d.clip_end = 5000.0
    cam = bpy.data.objects.new('Cam', cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam

    shots = [
        (out_path, (230, -390, 165), (0, 2, 118), 52),
        (out_path.replace('.png', '_profile.png'), (380, -15, 145), (0, 6, 122), 54),
        (out_path.replace('.png', '_head.png'), (105, -175, 214), (-2, -16, 202), 88),
    ]
    for path_i, loc, target, lens in shots:
        cam_d.lens = lens
        cam.location = Vector(loc)
        cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = path_i
        bpy.ops.render.render(write_still=True)


def main():
    clear_scene()
    mats = {
        'walnut': make_mat('walnut', (0.16, 0.08, 0.04, 1.0), rough=0.38),
        'brass': make_mat('brass', (0.76, 0.56, 0.24, 1.0), rough=0.24, metal=0.95),
        'plaque': make_mat('plaque', (0.78, 0.62, 0.30, 1.0), rough=0.28, metal=0.9),
        'bark': make_mat('bark', (0.20, 0.13, 0.08, 1.0), rough=0.78),
        'body': make_mat('body', (0.50, 0.45, 0.36, 1.0), rough=0.72),
        'wing_coverts': make_mat('wing_coverts', (0.28, 0.44, 0.18, 1.0), rough=0.68),
        'wing_flights': make_mat('wing_flights', (0.15, 0.38, 0.48, 1.0), rough=0.58),
        'tail': make_mat('tail', (0.44, 0.16, 0.15, 1.0), rough=0.62),
        'beak': make_mat('beak', (0.68, 0.60, 0.48, 1.0), rough=0.34),
        'cere': make_mat('cere', (0.74, 0.64, 0.56, 1.0), rough=0.72),
        'eye_ring': make_mat('eye_ring', (0.94, 0.91, 0.85, 1.0), rough=0.60),
        'eye': make_mat('eye', (0.03, 0.02, 0.015, 1.0), rough=0.03),
        'feet': make_mat('feet', (0.48, 0.41, 0.37, 1.0), rough=0.74),
        'claws': make_mat('claws', (0.12, 0.10, 0.09, 1.0), rough=0.28),
    }

    build_plinth(mats)
    build_branch(mats)
    build_body_head(mats)
    build_beak_and_eyes(mats)
    build_wings(mats)
    build_tail(mats)
    build_feet_and_claws(mats)

    total_tris = 0
    for obj in bpy.data.objects:
        if obj.type == 'MESH':
            obj.data.calc_loop_triangles()
            total_tris += len(obj.data.loop_triangles)
    print(f'CONURE_MESHES: {len(bpy.data.objects)} objects, {total_tris} triangles')

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format='GLB',
        export_yup=False,
        export_texcoords=True,
        export_normals=True,
        export_materials='NONE',
        export_apply=True,
    )
    print(f'EXPORTED: {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)')

    if PREVIEW_PNG:
        render_preview(PREVIEW_PNG)
        print(f'RENDERED_PREVIEW: {PREVIEW_PNG}')


if __name__ == '__main__':
    main()
