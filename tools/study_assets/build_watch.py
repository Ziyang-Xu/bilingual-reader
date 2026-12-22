"""
Haute Horlogerie A. Lange & Söhne 1815 (Calibre L051.1) 3D Wristwatch Builder
Generates high-poly sculpted binary glTF (web/assets/models/lange1815.glb) in millimeter
study-desk coordinates (+Z dial up, -Z sapphire exhibition caseback, +Y 12 o'clock buckle
strap, -Y 6 o'clock tapered tongue strap, centered around Z=0 for smooth in-place 3D desk flip).

Distinct named submeshes for true horological PBR & live 3D mechanical animation:
  - case_polished: mirror-beveled concave stepped bezel, caseback lip, 4 chamfered horn lugs
  - case_brushed: satin-brushed cylindrical mid-caseband
  - crown: 24-flute gear-toothed winding crown + stem tube
  - strap_leather: padded arched alligator leather straps (12h & 6h) with embossed scale cushions,
    punched adjustment holes, and twin curved leather keepers
  - strap_stitch: individually sculpted raised linen saddle-stitch beads along both strap margins
  - buckle: rounded beveled 18k rose-gold pin buckle + spring bar + hinged tang prong
  - dial_plate: stepped solid argenté dial with physically recessed 6-o'clock small-seconds subdial
  - hand_hour, hand_min, hand_sec, pinion: real 3D faceted thermally-blued steel hands rotating LIVE!
  - mov_mainplate: deep perlage-spotted baseplate inside exhibition caseback
  - mov_34plate: raised beveled Glashütte-ribbed German silver 3/4 plate with escapement cutaway
  - mov_chatons: 4 physical raised 18k gold jewel chatons + golden gear train wheels
  - mov_rubies: 5 gleaming recessed pigeon-blood ruby bearings
  - mov_screws: 14 thermally-blued 3D slotted movement screws
  - mov_balance_cock: sculpted raised golden hand-engraved balance cock bridge spanning escapement
  - mov_balance_wheel: real 3D screw-poised golden balance wheel oscillating LIVE at 3 Hz!
  - crystal_front, crystal_back: curved anti-reflective sapphire crystals

Run: blender --background --python tools/study_assets/build_watch.py
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT_GLB = os.path.join(ROOT, 'web', 'assets', 'models', 'lange1815.glb')
PREVIEW_PNG = os.environ.get('WATCH_PREVIEW', '')

os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, rgba, rough=0.3, metal=0.0):
    m = bpy.data.materials.new(name)
    bsdf = m.node_tree.nodes.get('Principled BSDF') if m.node_tree else None
    if bsdf:
        bsdf.inputs['Base Color'].default_value = rgba
        bsdf.inputs['Roughness'].default_value = rough
        bsdf.inputs['Metallic'].default_value = metal
    return m


def link_obj(name, mesh, mat=None, smooth=True):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = smooth
    return obj


def lathe_profile(bm, uv_layer, profile_rz, n_seg=72, v_offset=0.0, v_scale=1.0):
    """Revolve list of (r, z) around Z axis into bm with clean cylindrical UVs."""
    rings = []
    for r, z in profile_rz:
        ring = []
        for j in range(n_seg):
            a = 2.0 * math.pi * j / n_seg
            ring.append(bm.verts.new(Vector((r * math.cos(a), r * math.sin(a), z))))
        rings.append(ring)
    n_p = len(profile_rz)
    for i in range(n_p - 1):
        v0 = v_offset + v_scale * (i / max(1, n_p - 1))
        v1 = v_offset + v_scale * ((i + 1) / max(1, n_p - 1))
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            try:
                f = bm.faces.new((rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j]))
                for l, uv in zip(f.loops, [(j / n_seg, v0), ((j + 1) / n_seg, v0), ((j + 1) / n_seg, v1), (j / n_seg, v1)]):
                    l[uv_layer].uv = uv
            except ValueError:
                pass


def add_cylinder(bm, uv_layer, center, radius, height, n_seg=24, axis='Z'):
    m = Matrix.Translation(Vector(center))
    if axis == 'X':
        m = m @ Matrix.Rotation(math.pi / 2, 4, 'Y')
    elif axis == 'Y':
        m = m @ Matrix.Rotation(math.pi / 2, 4, 'X')
    res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=n_seg, radius1=radius, radius2=radius, depth=height, matrix=m)
    verts_set = set(res['verts'])
    for f in bm.faces:
        if all(v in verts_set for v in f.verts):
            for l in f.loops:
                l[uv_layer].uv = (0.5, 0.5)


def add_tube(bm, uv_layer, pts, radii, n_rad=12, cap=True):
    rings = []
    prev_n = Vector((0, 0, 1))
    for i, p in enumerate(pts):
        p = Vector(p)
        pn = Vector(pts[min(len(pts) - 1, i + 1)])
        pp = Vector(pts[max(0, i - 1)])
        tang = (pn - pp).normalized()
        if abs(tang.dot(prev_n)) > 0.94:
            prev_n = Vector((1, 0, 0)) if abs(tang.x) < 0.8 else Vector((0, 1, 0))
        bi = tang.cross(prev_n).normalized()
        no = bi.cross(tang).normalized()
        prev_n = no
        r = radii[i] if isinstance(radii, (list, tuple)) else radii
        rings.append([bm.verts.new(p + (no * math.cos(2 * math.pi * j / n_rad) + bi * math.sin(2 * math.pi * j / n_rad)) * r) for j in range(n_rad)])
    for i in range(len(rings) - 1):
        for j in range(n_rad):
            jn = (j + 1) % n_rad
            f = bm.faces.new((rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j]))
            for l in f.loops:
                l[uv_layer].uv = (j / n_rad, i / max(1, len(rings) - 1))
    if cap:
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


def finish_bm(name, bm, mat, smooth=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return link_obj(name, mesh, mat, smooth=smooth)


# ------------------------------------------------------------------ 1. Stepped 18k Rose-Gold Case, Chamfered Lugs & Fluted Crown
# The case is drawn at R_CASE and brought to its true size, 38.5 mm across, by K at the end (main);
# the straps and buckle are drawn in true mm.
R_CASE = 31.5
R_DIAL = 26.8
K = 19.25 / R_CASE


def build_case_and_crown(mats):
    # Mirror-polished stepped upper bezel + chamfered caseback bezel + 4 Lange curved chamfered horn lugs
    bm_pol = bmesh.new()
    uv_pol = bm_pol.loops.layers.uv.new('UVMap')

    # Upper stepped Lange bezel (concave chamfered step up to sapphire seating + inner rehaut wall)
    bezel_top = [
        (R_DIAL - 0.5,  3.2),
        (R_DIAL,        5.4),
        (R_DIAL + 0.6,  6.2),
        (R_DIAL + 2.2,  6.3),
        (R_DIAL + 3.6,  5.3),
        (R_CASE - 0.4,  3.8),
        (R_CASE,        2.8),
    ]
    lathe_profile(bm_pol, uv_pol, bezel_top, n_seg=52)

    # Lower mirror-polished exhibition caseback bezel (frames sapphire movement window cleanly!)
    bezel_bot = [
        (R_CASE,       -2.8),
        (R_CASE - 0.4, -3.8),
        (R_DIAL + 3.2, -5.4),
        (R_DIAL + 1.6, -6.2),
        (R_DIAL - 0.2, -6.1),
        (R_DIAL - 0.5, -4.4),
    ]
    lathe_profile(bm_pol, uv_pol, bezel_bot, n_seg=52)

    # 4 iconic Lange 1815 faceted curved horn lugs smoothly emerging from the midcase!
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            # Sculpted lofted lug with crisp top bevel chamfer & graceful downward wrist-hugging curve
            lug_st = [
                # (y_abs, x_center, half_w, z_top, z_bot)
                (23.5, 19.6, 3.6,  3.8, -3.2),
                (27.5, 18.8, 3.4,  3.4, -3.4),
                (32.0, 17.8, 3.0,  2.0, -3.9),
                (36.2, 16.9, 2.5,  0.0, -4.5),
                (39.4, 16.3, 1.9, -2.0, -5.0),
                (40.8, 16.0, 1.2, -3.4, -5.1),
            ]
            lrings = []
            for ya, xc, hw, zt, zb in lug_st:
                zm = (zt + zb) * 0.5
                hz = (zt - zb) * 0.5
                # Octagonal chamfered jewel-like lug cross-section
                pts2d = [
                    (-hw * 0.65,  hz), ( hw * 0.65,  hz),
                    ( hw,         hz * 0.48), ( hw,        -hz * 0.48),
                    ( hw * 0.65, -hz), (-hw * 0.65, -hz),
                    (-hw,        -hz * 0.48), (-hw,         hz * 0.48),
                ]
                ring = [bm_pol.verts.new(Vector((sx * xc + dx, sy * ya, zm + dz))) for dx, dz in pts2d]
                lrings.append(ring)
            for i in range(len(lrings) - 1):
                for j in range(8):
                    jn = (j + 1) % 8
                    vs = (lrings[i][j], lrings[i][jn], lrings[i + 1][jn], lrings[i + 1][j]) if sy > 0 else (lrings[i][jn], lrings[i][j], lrings[i + 1][j], lrings[i + 1][jn])
                    f = bm_pol.faces.new(vs)
                    for l in f.loops:
                        l[uv_pol].uv = (j / 8.0, i / (len(lrings) - 1))
            # Cap tip & root
            for idx, flip in ((0, sy > 0), (-1, sy < 0)):
                c = sum((v.co for v in lrings[idx]), Vector()) / 8
                vc = bm_pol.verts.new(c)
                for j in range(8):
                    jn = (j + 1) % 8
                    f = bm_pol.faces.new((vc, lrings[idx][jn], lrings[idx][j]) if flip else (vc, lrings[idx][j], lrings[idx][jn]))
                    for l in f.loops:
                        l[uv_pol].uv = (0.5, 0.5)

    # Polished gold spring bars spanning cleanly between the lugs
    for sy in (-1.0, 1.0):
        add_cylinder(bm_pol, uv_pol, (0.0, sy * 35.2, -2.5), 1.15, 32.0, n_seg=12, axis='X')

    finish_bm('case_polished', bm_pol, mats['gold_polished'])

    # Horizontally satin-brushed cylindrical mid-caseband (authentic Lange dual-finish contrast!)
    bm_br = bmesh.new()
    uv_br = bm_br.loops.layers.uv.new('UVMap')
    mid_prof = [
        (R_CASE, -2.9), (R_CASE + 0.15, -1.6), (R_CASE + 0.2, 0.0), (R_CASE + 0.15, 1.6), (R_CASE, 2.9),
    ]
    lathe_profile(bm_br, uv_br, mid_prof, n_seg=52)
    finish_bm('case_brushed', bm_br, mats['gold_brushed'])

    # Sculpted 24-flute gear-toothed winding crown at 3 o'clock (+X)
    bm_cr = bmesh.new()
    uv_cr = bm_cr.loops.layers.uv.new('UVMap')
    add_cylinder(bm_cr, uv_cr, (R_CASE + 0.8, 0.0, 0.0), 2.4, 2.6, n_seg=16, axis='X')
    n_flutes = 24
    n_seg = n_flutes * 2
    x_slices = [R_CASE + 1.6, R_CASE + 2.2, R_CASE + 5.8, R_CASE + 6.5, R_CASE + 7.1]
    r_mult = [0.78, 1.0, 1.0, 0.84, 0.08]
    cr_rings = []
    for xs, rm in zip(x_slices, r_mult):
        ring = []
        for j in range(n_seg):
            a = 2.0 * math.pi * j / n_seg
            r = (4.6 + (0.42 if (j % 2 == 0 and rm > 0.9) else -0.22 if rm > 0.9 else 0.0)) * rm
            ring.append(bm_cr.verts.new(Vector((xs, r * math.cos(a), r * math.sin(a)))))
        cr_rings.append(ring)
    for i in range(len(cr_rings) - 1):
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            f = bm_cr.faces.new((cr_rings[i][j], cr_rings[i][jn], cr_rings[i + 1][jn], cr_rings[i + 1][j]))
            for l in f.loops:
                l[uv_cr].uv = (j / n_seg, i / (len(cr_rings) - 1))
    finish_bm('crown', bm_cr, mats['gold_polished'])


# ------------------------------------------------------------------ 2. Straps, stitching, holes, keepers and pin buckle (true mm)
# Measures of a dress watch's two-piece strap: 18 mm at the lugs, 16 mm at the buckle; the buckle
# side 75 mm from its spring bar, the holed side 112 mm. Both leave the bar and drape down onto the
# desk (TABLE: the caseback's lowest point).
SPRING_Y = 35.2 * K                     # the spring bars between the lugs
TABLE = -6.7 * K                        # where the caseback rests
HW0, HW1 = 8.75, 8.0                    # half widths at the lugs and at the buckle end
T0, T1 = 3.7, 2.0                       # thickness at the lugs (padded) and along
LEN12, LEN6 = 74.0, 112.0
TIP = 16.0                              # the holed side's pointed end


def strap_profile(d, length, pointed):
    """half width, thickness and centre height of the strap d mm out from its spring bar"""
    f = d / length
    hw = HW0 + (HW1 - HW0) * min(1.0, d / (length - (TIP if pointed else 0)))
    if pointed and d > length - TIP:
        t = (d - (length - TIP)) / TIP
        hw = HW1 * max(0.10, math.cos(t * math.pi * 0.5) ** 0.72)
    th = T1 + (T0 - T1) * max(0.0, 1.0 - d / 26.0) ** 1.6
    if pointed and d > length - TIP:
        th *= 1.0 - 0.28 * ((d - (length - TIP)) / TIP)
    # off the bar (a little above the middle of the case's side) down onto the desk
    z_bar, z_flat = -1.0, TABLE + th * 0.46
    g = min(1.0, d / 17.0)
    g = g * g * (3 - 2 * g)
    z = z_bar + (z_flat - z_bar) * g
    return hw, th, z


def strap_section(hw, th, n):
    """around the strap: a padded top, a flat lining underneath, rounded edges"""
    pts = []
    for i in range(n):
        a = 2.0 * math.pi * i / n
        c, sn = math.cos(a), math.sin(a)
        x = hw * math.copysign(abs(c) ** 0.55, c)
        if sn >= 0:
            z = th * 0.56 * abs(sn) ** 0.62 * (1.0 + 0.10 * max(0.0, 1.0 - (x / (hw * 0.7)) ** 2))
        else:
            z = -th * 0.44 * abs(sn) ** 0.45
        pts.append((x, z))
    return pts


def build_straps_and_buckle(mats):
    bm_st = bmesh.new()
    uv_st = bm_st.loops.layers.uv.new('UVMap')
    bm_th = bmesh.new()
    uv_th = bm_th.loops.layers.uv.new('UVMap')
    bm_ho = bmesh.new()
    uv_ho = bm_ho.loops.layers.uv.new('UVMap')
    NR = 20

    def add_strap(dir_y, length, pointed):
        ny = 56
        rings, ds = [], []
        for iy in range(ny + 1):
            f = iy / ny
            d = length * (f ** 1.0)
            hw, th, z = strap_profile(d, length, pointed)
            y = dir_y * (SPRING_Y + d)
            rings.append([bm_st.verts.new(Vector((x, y, z + dz))) for x, dz in strap_section(hw, th, NR)])
            ds.append(d)
        for iy in range(ny):
            for ix in range(NR):
                jx = (ix + 1) % NR
                vs = [rings[iy][ix], rings[iy][jx], rings[iy + 1][jx], rings[iy + 1][ix]]
                uvs = [(ix / NR, ds[iy] / 120.0), ((ix + 1) / NR, ds[iy] / 120.0),
                       ((ix + 1) / NR, ds[iy + 1] / 120.0), (ix / NR, ds[iy + 1] / 120.0)]
                if dir_y < 0:
                    vs = [vs[1], vs[0], vs[3], vs[2]]
                    uvs = [uvs[1], uvs[0], uvs[3], uvs[2]]
                fc = bm_st.faces.new(vs)
                for l, uv in zip(fc.loops, uvs):
                    l[uv_st].uv = uv
        for idx, flip in ((0, dir_y > 0), (-1, dir_y < 0)):
            c = sum((v.co for v in rings[idx]), Vector()) / NR
            vc = bm_st.verts.new(c)
            for ix in range(NR):
                jx = (ix + 1) % NR
                fc = bm_st.faces.new((vc, rings[idx][jx], rings[idx][ix]) if flip else (vc, rings[idx][ix], rings[idx][jx]))
                for l in fc.loops:
                    l[uv_st].uv = (0.5, ds[idx] / 120.0)

        # saddle stitching, 1.7 mm dashes with 0.9 mm between, 1.35 mm in from the edges, top and lining
        end = length - (2.6 if not pointed else 5.0)
        d = 3.2
        while d + 1.7 < end:
            for side in (-1.0, 1.0):
                for top in (1.0, -1.0):
                    pts = []
                    for k in range(3):
                        dd = d + 0.85 * k
                        hw, th, z = strap_profile(dd, length, pointed)
                        x = side * max(0.6, hw - 1.35)
                        face = z + (th * 0.55 if top > 0 else -th * 0.44)
                        pts.append((x, dir_y * (SPRING_Y + dd), face + top * (0.06 if k == 1 else -0.12)))
                    add_tube(bm_th, uv_th, pts, [0.16, 0.24, 0.16], n_rad=5, cap=False)
            d += 2.6

    add_strap(1.0, LEN12, False)
    add_strap(-1.0, LEN6, True)

    # the holes the tongue goes through, in the holed side
    for i in range(7):
        d = 58.0 + 6.2 * i
        hw, th, z = strap_profile(d, LEN6, True)
        y = -(SPRING_Y + d)
        for top in (1.0, -1.0):
            zz = z + (th * 0.615 if top > 0 else -th * 0.455)
            add_cylinder(bm_ho, uv_ho, (0.0, y, zz), 0.95, 0.10, n_seg=14, axis='Z')

    # two keepers round the buckle side
    for d in (52.0, 61.0):
        hw, th, z = strap_profile(d, LEN12, False)
        y0 = SPRING_Y + d
        outer = strap_section(hw + 0.75, th + 1.9, NR)
        rows = []
        for k, (dy, grow) in enumerate(((0.0, -0.35), (0.5, 0.0), (3.7, 0.0), (4.2, -0.35))):
            rows.append([bm_st.verts.new(Vector((x * (1 + grow / hw), y0 + dy, z + dz * (1 + grow / th)))) for x, dz in outer])
        for k in range(len(rows) - 1):
            for ix in range(NR):
                jx = (ix + 1) % NR
                fc = bm_st.faces.new((rows[k][ix], rows[k][jx], rows[k + 1][jx], rows[k + 1][ix]))
                for l, uv in zip(fc.loops, [(ix / NR, k / 3), ((ix + 1) / NR, k / 3), ((ix + 1) / NR, (k + 1) / 3), (ix / NR, (k + 1) / 3)]):
                    l[uv_st].uv = uv

    finish_bm('strap_leather', bm_st, mats['leather'])
    finish_bm('strap_stitch', bm_th, mats['stitch'])
    finish_bm('strap_holes', bm_ho, mats['leather'])

    # the pin buckle: a rounded frame on its hinge bar, the tongue across it
    bm_bk = bmesh.new()
    uv_bk = bm_bk.loops.layers.uv.new('UVMap')
    ya = SPRING_Y + LEN12 - 0.6
    _, th, z = strap_profile(LEN12, LEN12, False)
    zb = TABLE + 1.15
    w, lg = HW1 + 1.7, 10.5
    frame = [(-w, ya, zb), (-w - 0.25, ya + lg * 0.55, zb), (-w * 0.93, ya + lg * 0.88, zb), (-w * 0.62, ya + lg, zb),
             (0.0, ya + lg * 1.06, zb), (w * 0.62, ya + lg, zb), (w * 0.93, ya + lg * 0.88, zb), (w + 0.25, ya + lg * 0.55, zb), (w, ya, zb)]
    add_tube(bm_bk, uv_bk, frame, 1.05, n_rad=12, cap=True)
    add_cylinder(bm_bk, uv_bk, (0.0, ya, z), 0.75, 2 * w, n_seg=14, axis='X')
    add_tube(bm_bk, uv_bk, [(0.0, ya, z + 0.7), (0.0, ya + lg * 0.55, z + 1.25), (0.0, ya + lg * 1.1, zb + 1.0)],
             [0.72, 0.62, 0.42], n_rad=10, cap=True)
    finish_bm('buckle', bm_bk, mats['gold_polished'])


# ------------------------------------------------------------------ 3. Physical Stepped Argenté Dial + REAL 3D Thermally Blued Hands!
def build_dial_and_hands(mats):
    # Stepped solid-silver dial plate with subtle central chapter recess & recessed 6-o'clock small-seconds dish!
    bm_d = bmesh.new()
    uv_d = bm_d.loops.layers.uv.new('UVMap')
    n_ang, n_rad = 40, 7
    sub_cy, sub_r = -R_DIAL * 0.445, R_DIAL * 0.275
    rings = []
    vc = bm_d.verts.new(Vector((0.0, 0.0, 3.85)))
    for ir in range(1, n_rad + 1):
        rr = R_DIAL * (ir / n_rad)
        ring = []
        for ia in range(n_ang):
            a = 2.0 * math.pi * ia / n_ang
            x, y = rr * math.cos(a), rr * math.sin(a)
            # Subtle central recessed tier + real recessed small-seconds subdial at 6 o'clock (-Y)!
            z = 4.15 if rr > R_DIAL * 0.56 else 3.85
            d_sub = math.hypot(x, y - sub_cy)
            if d_sub < sub_r:
                z -= 0.48 * min(1.0, (sub_r - d_sub) / 1.2)
            ring.append(bm_d.verts.new(Vector((x, y, z))))
        rings.append(ring)

    def dial_uv(co):
        # Standard planar top-down UV: +Y (12 o'clock) -> v_blender = 1.0 -> glTF v = 0.0 (canvas top!)
        return (co.x / (R_DIAL * 2.0) + 0.5, co.y / (R_DIAL * 2.0) + 0.5)

    for ia in range(n_ang):
        ian = (ia + 1) % n_ang
        f = bm_d.faces.new((vc, rings[0][ia], rings[0][ian]))
        for l in f.loops:
            l[uv_d].uv = dial_uv(l.vert.co)
    for ir in range(n_rad - 1):
        for ia in range(n_ang):
            ian = (ia + 1) % n_ang
            f = bm_d.faces.new((rings[ir][ia], rings[ir + 1][ia], rings[ir + 1][ian], rings[ir][ian]))
            for l in f.loops:
                l[uv_d].uv = dial_uv(l.vert.co)
    finish_bm('dial_plate', bm_d, mats['dial'])

    # Helper: faceted 3D lancette / alpha thermally-blued steel watch hand (origin at pivot, pointing +Y = 12 o'clock!)
    def make_hand(name, length, tail, half_w, z_height, counter_r=0.0):
        bm = bmesh.new()
        uv = bm.loops.layers.uv.new('UVMap')
        # Diamond ridge cross-section catches razor-sharp dual-facet cornflower-blue specular glint!
        pts_top = [
            Vector((0.0, -tail, z_height + 0.16)),
            Vector((-half_w * 0.55, -tail * 0.6, z_height + 0.02)),
            Vector((-half_w, length * 0.14, z_height + 0.02)),
            Vector((0.0, length, z_height + 0.04)),
            Vector(( half_w, length * 0.14, z_height + 0.02)),
            Vector(( half_w * 0.55, -tail * 0.6, z_height + 0.02)),
        ]
        # Central raised ridge spine
        v_spine_0 = bm.verts.new(Vector((0.0, -tail * 0.85, z_height + 0.34)))
        v_spine_1 = bm.verts.new(Vector((0.0, length * 0.16, z_height + 0.42)))
        v_spine_2 = bm.verts.new(Vector((0.0, length, z_height + 0.08)))
        v_bot_0 = bm.verts.new(Vector((0.0, -tail * 0.85, z_height - 0.08)))
        v_bot_1 = bm.verts.new(Vector((0.0, length * 0.16, z_height - 0.08)))
        v_l0 = bm.verts.new(Vector((-half_w * 0.52, -tail, z_height)))
        v_l1 = bm.verts.new(Vector((-half_w, length * 0.15, z_height)))
        v_r0 = bm.verts.new(Vector(( half_w * 0.52, -tail, z_height)))
        v_r1 = bm.verts.new(Vector(( half_w, length * 0.15, z_height)))
        # Two crisp longitudinal beveled facets on top!
        for tri in (
            (v_spine_0, v_l0, v_l1, v_spine_1),
            (v_spine_0, v_spine_1, v_r1, v_r0),
            (v_spine_1, v_l1, v_spine_2),
            (v_spine_1, v_spine_2, v_r1),
            # Underside closing faces
            (v_bot_0, v_l1, v_l0), (v_bot_0, v_r0, v_r1),
            (v_bot_0, v_bot_1, v_l1), (v_bot_0, v_r1, v_bot_1),
            (v_bot_1, v_spine_2, v_l1), (v_bot_1, v_r1, v_spine_2),
        ):
            try:
                f = bm.faces.new(tri)
                for l in f.loops:
                    l[uv].uv = (0.5, 0.5)
            except ValueError:
                pass
        if counter_r > 0:
            add_cylinder(bm, uv, (0.0, -tail * 0.72, z_height + 0.08), counter_r, 0.34, n_seg=14)
        add_cylinder(bm, uv, (0.0, 0.0, z_height + 0.06), max(0.85, half_w * 1.15), 0.42, n_seg=16)
        finish_bm(name, bm, mats['blued_steel'], smooth=False)

    # All 3 hands built around (0,0) so Three.js rotates them smoothly in real time!
    make_hand('hand_hour', R_DIAL * 0.56, R_DIAL * 0.14, 1.45, 4.75)
    make_hand('hand_min',  R_DIAL * 0.84, R_DIAL * 0.17, 1.12, 5.25)
    make_hand('hand_sec',  sub_r * 0.84,  sub_r * 0.28,  0.48, 4.18, counter_r=0.95)

    # Center gold pinion cap + sub-seconds pivot cap
    bm_p = bmesh.new()
    uv_p = bm_p.loops.layers.uv.new('UVMap')
    add_cylinder(bm_p, uv_p, (0.0, 0.0, 5.55), 1.05, 0.65, n_seg=18)
    add_cylinder(bm_p, uv_p, (0.0, sub_cy, 4.45), 0.58, 0.45, n_seg=14)
    finish_bm('pinion', bm_p, mats['gold_polished'])


# ------------------------------------------------------------------ 4. The movement under the glass back (after calibre L051.1), seen at -Z
# Turned over (about its length, x -> -x), the back is seen from above: its pictures are laid on with u
# running toward -x, so that the engraving reads.
PLATE_Z = (-2.35, -4.10)


def back_uv(co, cx=0.0, cy=0.0, r=R_DIAL):
    return (0.5 - (co.x - cx) / (2.0 * r), (co.y - cy) / (2.0 * r) + 0.5)


def lathe_at(bm, uv_layer, center, profile_rz, n_seg=24):
    """revolve (r, z) about the vertical through center (x, y)"""
    rings = []
    for r, z in profile_rz:
        rings.append([bm.verts.new(Vector((center[0] + r * math.cos(2 * math.pi * j / n_seg), center[1] + r * math.sin(2 * math.pi * j / n_seg), z))) for j in range(n_seg)])
    for i in range(len(rings) - 1):
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            f = bm.faces.new((rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j]))
            for l in f.loops:
                l[uv_layer].uv = back_uv(l.vert.co, center[0], center[1], max(r for r, _ in profile_rz) or 1.0)


def slab(bm, uv_layer, pts, z_top, z_bot, bevel=0.35, uv=back_uv):
    """a plate of outline pts from z_top (toward the dial) to z_bot (seen from the back), its seen edge bevelled"""
    n = len(pts)
    cx = sum(p[0] for p in pts) / n
    cy = sum(p[1] for p in pts) / n
    area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    turn = 1.0 if area > 0 else -1.0
    inner = []
    for i in range(n):
        ax, ay = pts[i - 1]
        bx_, by_ = pts[i]
        cx_, cy_ = pts[(i + 1) % n]
        n1 = Vector((-(by_ - ay), bx_ - ax)).normalized() * turn
        n2 = Vector((-(cy_ - by_), cx_ - bx_)).normalized() * turn
        m = (n1 + n2)
        m = m.normalized() * (bevel / max(0.5, m.normalized().dot(n1))) if m.length > 1e-6 else n1 * bevel
        inner.append((bx_ + m.x, by_ + m.y))
    v0 = [bm.verts.new(Vector((x, y, z_top))) for x, y in pts]
    v1 = [bm.verts.new(Vector((x, y, z_bot + bevel * 0.8))) for x, y in pts]
    v2 = [bm.verts.new(Vector((x, y, z_bot))) for x, y in inner]
    face = bm.faces.new(list(reversed(v2)))
    for l in face.loops:
        l[uv_layer].uv = uv(l.vert.co)
    for i in range(n):
        j = (i + 1) % n
        for ra, rb in ((v0, v1), (v1, v2)):
            f = bm.faces.new((ra[i], ra[j], rb[j], rb[i]))
            for l in f.loops:
                l[uv_layer].uv = uv(l.vert.co)
    bmesh.ops.triangulate(bm, faces=[face])


def gear(bm, uv_layer, cx, cy, r, teeth, z_top, z_bot):
    pts = []
    for i in range(teeth * 4):
        a = 2.0 * math.pi * i / (teeth * 4)
        rr = r if i % 4 in (1, 2) else r - max(0.35, r * 0.07)
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    slab(bm, uv_layer, pts, z_top, z_bot, bevel=0.12, uv=lambda co: back_uv(co, cx, cy, r))


def spoked_wheel(bm, uv_layer, cx, cy, r, z, spokes=5):
    ring = [(cx + r * math.cos(2 * math.pi * i / 32), cy + r * math.sin(2 * math.pi * i / 32), z) for i in range(33)]
    add_tube(bm, uv_layer, ring, 0.42, n_rad=5, cap=False)
    for k in range(spokes):
        a = 2.0 * math.pi * k / spokes + 0.3
        add_tube(bm, uv_layer, [(cx, cy, z), (cx + r * math.cos(a), cy + r * math.sin(a), z)], 0.28, n_rad=5, cap=False)
    add_cylinder(bm, uv_layer, (cx, cy, z), 0.9, 0.8, n_seg=12)


def build_movement_3d(mats):
    def new():
        bm = bmesh.new()
        return bm, bm.loops.layers.uv.new('UVMap')

    # the mainplate under all, spotted (perlage), seen where the three-quarter plate leaves it open
    bm_mp, uv_mp = new()
    add_cylinder(bm_mp, uv_mp, (0.0, 0.0, -1.7), R_DIAL - 0.4, 0.8, n_seg=56)
    for f in bm_mp.faces:
        for l in f.loops:
            l[uv_mp].uv = back_uv(l.vert.co)
    finish_bm('mov_mainplate', bm_mp, mats['perlage'])

    # the three-quarter plate: untreated German silver in broad stripes, open over the balance
    bm_34, uv_34 = new()
    R_p = R_DIAL - 0.8
    a0, a1 = math.radians(102.0), math.radians(370.0)
    pts = [(R_p * math.cos(a0 + (a1 - a0) * i / 52), R_p * math.sin(a0 + (a1 - a0) * i / 52)) for i in range(53)]
    pts += [(R_p * 0.62, -0.6), (12.5, -2.9), (6.5, -3.6), (1.8, -1.6), (-1.4, 2.6), (-3.0, 7.6), (-3.8, 12.2), (-4.4, 18.0), (-5.2, R_p * 0.9)]
    slab(bm_34, uv_34, pts, PLATE_Z[0], PLATE_Z[1], bevel=0.5)
    finish_bm('mov_34plate', bm_34, mats['german_silver'], smooth=False)

    bm_ch, uv_ch = new()
    bm_rb, uv_rb = new()
    bm_sc, uv_sc = new()
    bm_st, uv_st = new()                                  # (steel: the hairspring, the swan neck)

    def screw(x, y, r, z):
        lathe_at(bm_sc, uv_sc, (x, y), [(0.0, z - 0.34), (r * 0.62, z - 0.30), (r * 0.94, z - 0.12), (r, z + 0.12)], n_seg=14)
        add_cylinder(bm_st, uv_st, (x, y, z - 0.36), r * 0.12, 0.06, n_seg=6)

    def jewel(x, y, cr, z, screws=True):
        # a gold setting held by three screws, its ruby sunk in it with its oil cup
        lathe_at(bm_ch, uv_ch, (x, y), [(cr * 0.62, z - 0.02), (cr * 0.70, z - 0.34), (cr * 0.92, z - 0.40), (cr, z - 0.18), (cr, z + 0.14)], n_seg=22)
        lathe_at(bm_rb, uv_rb, (x, y), [(0.0, z - 0.04), (cr * 0.16, z - 0.16), (cr * 0.36, z - 0.30), (cr * 0.55, z - 0.22), (cr * 0.64, z - 0.02)], n_seg=18)
        if screws:
            for k in range(3):
                a = k * (2.0 * math.pi / 3.0) + 0.45
                screw(x + math.cos(a) * (cr + 0.9), y + math.sin(a) * (cr + 0.9), 0.78, z - 0.02)

    for cx, cy, cr in ((-13.8, -4.2, 2.5), (-6.4, -9.8, 2.85), (2.4, -11.8, 2.4), (10.4, -8.2, 2.2)):
        jewel(cx, cy, cr, PLATE_Z[1])
    for sx, sy in ((-17.6, 14.0), (-21.4, -7.0), (-13.0, -18.8), (8.0, -21.4), (20.8, -9.0), (-1.8, -3.9)):
        screw(sx, sy, 1.25, PLATE_Z[1] - 0.02)

    # ratchet wheel and crown wheel, ground in sunrays, each on its screw
    bm_wh, uv_wh = new()
    gear(bm_wh, uv_wh, -11.6, 6.8, 6.8, 44, PLATE_Z[1] + 0.05, PLATE_Z[1] - 0.45)
    gear(bm_wh, uv_wh, -9.6, 17.6, 4.2, 28, PLATE_Z[1] + 0.05, PLATE_Z[1] - 0.36)
    finish_bm('mov_wheels', bm_wh, mats['german_silver'], smooth=False)
    screw(-11.6, 6.8, 1.7, PLATE_Z[1] - 0.50)
    screw(-9.6, 17.6, 1.15, PLATE_Z[1] - 0.42)

    # the going train, seen in the opening under the balance
    bm_tr, uv_tr = new()
    spoked_wheel(bm_tr, uv_tr, 2.6, 18.6, 4.9, -2.6, 4)
    spoked_wheel(bm_tr, uv_tr, 16.8, 3.4, 4.4, -2.5, 5)
    spoked_wheel(bm_tr, uv_tr, 2.2, 8.0, 2.8, -2.7, 6)
    finish_bm('mov_train', bm_tr, mats['gold_polished'])

    # the balance bridge (cock), engraved, from its foot at the rim over the balance's middle
    bx, by = 8.6, 8.6
    bm_bc, uv_bc = new()
    cock = [(23.0, 9.6), (21.6, 13.4), (19.4, 16.2), (16.6, 15.4), (13.6, 12.6), (11.2, 12.2), (8.0, 12.5), (5.6, 10.8),
            (4.9, 8.3), (6.0, 5.8), (8.6, 4.8), (11.4, 5.6), (13.8, 7.4), (17.0, 7.8), (20.4, 7.4), (23.2, 6.6)]
    slab(bm_bc, uv_bc, cock, -4.45, -5.15, bevel=0.42)
    add_cylinder(bm_bc, uv_bc, (20.2, 11.6, -3.4), 2.4, 2.2, n_seg=16)      # (its foot down to the plate)
    finish_bm('mov_balance_cock', bm_bc, mats['gold_polished'], smooth=False)
    jewel(bx, by, 2.1, -5.15, screws=False)
    screw(19.8, 11.4, 1.35, -5.17)
    for a in (2.2, 5.3):
        screw(bx + 2.9 * math.cos(a), by + 2.9 * math.sin(a), 0.62, -5.15)
    # the swan-neck spring over the cock, its screw bearing on the index
    neck = [(14.6 + 2.9 * math.cos(math.radians(t)), 10.0 + 2.5 * math.sin(math.radians(t)), -5.42) for t in range(35, 316, 20)]
    add_tube(bm_st, uv_st, neck, 0.24, n_rad=6, cap=True)
    add_tube(bm_st, uv_st, [(bx + 1.6, by, -5.36), (14.8, 7.6, -5.36)], [0.46, 0.2], n_rad=6, cap=True)
    screw(17.7, 11.7, 0.7, -5.36)
    # the hairspring, its coils over the wheel
    coil = [(bx + (1.3 + 3.9 * i / 224) * math.cos(2 * math.pi * i / 28), by + (1.3 + 3.9 * i / 224) * math.sin(2 * math.pi * i / 28), -4.0) for i in range(225)]
    add_tube(bm_st, uv_st, coil, 0.10, n_rad=4, cap=False)

    finish_bm('mov_chatons', bm_ch, mats['gold_polished'])
    finish_bm('mov_rubies', bm_rb, mats['ruby'])
    finish_bm('mov_screws', bm_sc, mats['blued_steel'])
    finish_bm('mov_steel', bm_st, mats['gold_polished'])

    # the balance wheel (its middle at the origin: watch.js sets it at the bridge and swings it)
    bm_bw, uv_bw = new()
    bR = 8.2
    add_tube(bm_bw, uv_bw, [(bR * math.cos(2 * math.pi * i / 40), bR * math.sin(2 * math.pi * i / 40), 0.0) for i in range(41)], 0.62, n_rad=6, cap=False)
    for k in range(2):
        a = k * math.pi + 0.5
        add_tube(bm_bw, uv_bw, [(0, 0, 0), (bR * math.cos(a), bR * math.sin(a), 0)], 0.46, n_rad=6, cap=False)
    for k in range(10):
        a = k * (2.0 * math.pi / 10.0) + 0.18
        add_cylinder(bm_bw, uv_bw, ((bR - 0.75) * math.cos(a), (bR - 0.75) * math.sin(a), -0.25), 0.44, 0.7, n_seg=8)
    add_cylinder(bm_bw, uv_bw, (0.0, 0.0, 0.0), 1.1, 0.9, n_seg=14)
    finish_bm('mov_balance_wheel', bm_bw, mats['gold_polished'])


# ------------------------------------------------------------------ 5. Curved Anti-Reflective Sapphire Crystals
def build_crystals(mats):
    def make_dome(name, r_rim, z_edge, bulge, flip_z=False):
        bm = bmesh.new()
        uv = bm.loops.layers.uv.new('UVMap')
        n_ang, n_r = 36, 3
        s = -1.0 if flip_z else 1.0
        vc = bm.verts.new(Vector((0.0, 0.0, z_edge + s * bulge)))
        rings = []
        for ir in range(1, n_r + 1):
            f = ir / n_r
            rr = r_rim * f
            zz = z_edge + s * bulge * (1.0 - f * f)
            rings.append([bm.verts.new(Vector((rr * math.cos(2 * math.pi * ia / n_ang), rr * math.sin(2 * math.pi * ia / n_ang), zz))) for ia in range(n_ang)])
        for ia in range(n_ang):
            ian = (ia + 1) % n_ang
            f = bm.faces.new((vc, rings[0][ian], rings[0][ia]) if flip_z else (vc, rings[0][ia], rings[0][ian]))
            for l in f.loops:
                l[uv].uv = (0.5, 0.5)
        for ir in range(n_r - 1):
            for ia in range(n_ang):
                ian = (ia + 1) % n_ang
                vs = (rings[ir][ia], rings[ir][ian], rings[ir + 1][ian], rings[ir + 1][ia]) if flip_z else (rings[ir][ia], rings[ir + 1][ia], rings[ir + 1][ian], rings[ir][ian])
                f = bm.faces.new(vs)
                for l in f.loops:
                    l[uv].uv = (0.5, 0.5)
        finish_bm(name, bm, mats['crystal'])

    make_dome('crystal_front', R_DIAL + 0.3, 5.9, 1.35, flip_z=False)
    make_dome('crystal_back',  R_DIAL + 0.1, -5.8, 0.85, flip_z=True)


def render_preview(out_path):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 960
    scene.render.resolution_y = 720
    world = bpy.data.worlds.new('WStudio')
    scene.world = world
    bg = world.node_tree.nodes.get('Background') if world.node_tree else None
    if bg:
        bg.inputs['Color'].default_value = (0.12, 0.08, 0.06, 1.0)
        bg.inputs['Strength'].default_value = 0.7

    for nm, loc, en, col in (
        ('Key', (-160, -140, 220), 4.5, (1.0, 0.96, 0.90)),
        ('Fill', (180, 120, 140), 2.0, (0.88, 0.92, 1.0)),
        ('BackKey', (140, -120, -220), 4.5, (1.0, 0.95, 0.88)),
    ):
        ld = bpy.data.lights.new(nm, type='SUN')
        ld.energy = en; ld.color = col
        lo = bpy.data.objects.new(nm, ld)
        lo.location = loc
        lo.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(lo)

    cam_d = bpy.data.cameras.new('Cam')
    cam_d.clip_start = 1.0; cam_d.clip_end = 5000.0; cam_d.lens = 68
    cam = bpy.data.objects.new('Cam', cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam

    # Temporarily move live-pivot parts (hand_sec, mov_balance_wheel) to visual preview slots
    sec_o = bpy.data.objects.get('hand_sec')
    bw_o = bpy.data.objects.get('mov_balance_wheel')
    if sec_o: sec_o.location = (0.0, -R_DIAL * 0.445 * K, 0.0)
    if bw_o: bw_o.location = (8.6 * K, 8.6 * K, -3.35 * K)
    # Hide crystals slightly in clay preview so 3D hands & movement gears shine clearly
    for cn in ('crystal_front', 'crystal_back'):
        co = bpy.data.objects.get(cn)
        if co: co.hide_render = True

    for path_i, loc, target, ortho in (
        (out_path, (0, -16, 400), (0, -16, 0), 270.0),                      # the whole watch from above
        (out_path.replace('.png', '_head.png'), (22, -85, 72), (0, 0, 0), 0.0),
        (out_path.replace('.png', '_back.png'), (-19, -60, -60), (0, 0, -1), 0.0),
    ):
        cam_d.type = 'ORTHO' if ortho else 'PERSP'
        if ortho:
            cam_d.ortho_scale = ortho
        scene.render.resolution_x = 600 if ortho else 960
        scene.render.resolution_y = 1200 if ortho else 720
        cam.location = Vector(loc)
        cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = path_i
        bpy.ops.render.render(write_still=True)


def main():
    clear_scene()
    mats = {
        'gold_polished': make_mat('gold_polished', (0.84, 0.58, 0.36, 1.0), rough=0.14, metal=0.98),
        'gold_brushed': make_mat('gold_brushed', (0.78, 0.54, 0.33, 1.0), rough=0.32, metal=0.96),
        'leather': make_mat('leather', (0.16, 0.08, 0.04, 1.0), rough=0.52),
        'stitch': make_mat('stitch', (0.86, 0.74, 0.55, 1.0), rough=0.72),
        'dial': make_mat('dial', (0.90, 0.87, 0.81, 1.0), rough=0.35),
        'blued_steel': make_mat('blued_steel', (0.06, 0.22, 0.58, 1.0), rough=0.16, metal=0.95),
        'perlage': make_mat('perlage', (0.22, 0.20, 0.17, 1.0), rough=0.45, metal=0.75),
        'german_silver': make_mat('german_silver', (0.82, 0.79, 0.72, 1.0), rough=0.28, metal=0.92),
        'ruby': make_mat('ruby', (0.76, 0.06, 0.18, 1.0), rough=0.10, metal=0.1),
        'crystal': make_mat('crystal', (0.92, 0.96, 1.0, 0.08), rough=0.04),
    }

    build_case_and_crown(mats)
    build_dial_and_hands(mats)
    build_movement_3d(mats)
    build_crystals(mats)
    for obj in bpy.data.objects:                       # the head of the watch to its true size
        if obj.type == 'MESH':
            obj.data.transform(Matrix.Scale(K, 4))
    build_straps_and_buckle(mats)

    total_tris = 0
    for obj in bpy.data.objects:
        if obj.type == 'MESH':
            obj.data.calc_loop_triangles()
            total_tris += len(obj.data.loop_triangles)
    print(f'WATCH_MESHES: {len(bpy.data.objects)} objects, {total_tris} triangles')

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
