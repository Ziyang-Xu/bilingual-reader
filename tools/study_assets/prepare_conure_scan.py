"""
Prepares the Hunyuan3D-2.1 reconstructed photorealistic Cinnamon Green-Cheeked Conure
(web/assets/models/raw/conure_hunyuan21_raw.glb) into a museum-mounted, desk-ready
Z-up millimeter GLB (web/assets/models/conure.glb) + extracted 2K PBR textures:
  - web/assets/models/textures/conure_real_diff.jpg (2K BaseColor albedo)
  - web/assets/models/textures/conure_real_mr.jpg   (2K Metallic-Roughness)
  - web/assets/models/textures/conure_real_nor.jpg  (2K micro-feather & bark tangent normal)

Mounts the reconstructed bird & its weathered bark perch seamlessly onto a turned
Viennese walnut museum plinth, solid brass collar, engraved Latin brass plaque, and
gnarled fruitwood support stem rising cleanly into the underside of the bark perch.

Run: blender --background --python tools/study_assets/prepare_conure_scan.py
"""
import base64
import io
import json
import math
import os
import struct
import sys
import numpy as np

try:
    import bpy
    import bmesh
    from mathutils import Vector, Matrix, noise
except ImportError:
    bpy = None

try:
    from PIL import Image
except ImportError:
    Image = None

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
RAW_GLB = os.path.join(ROOT, 'web', 'assets', 'models', 'raw', 'conure_hunyuan21_raw.glb')
OUT_GLB = os.path.join(ROOT, 'web', 'assets', 'models', 'conure.glb')
TEX_DIR = os.path.join(ROOT, 'web', 'assets', 'models', 'textures')
os.makedirs(TEX_DIR, exist_ok=True)


def make_normal_from_rgb(arr_f32, strength=2.2):
    lum = 0.299 * arr_f32[..., 0] + 0.587 * arr_f32[..., 1] + 0.114 * arr_f32[..., 2]
    gx = (
        np.roll(lum, -1, axis=1) - np.roll(lum, 1, axis=1)
        + 0.5 * (np.roll(np.roll(lum, -1, axis=1), -1, axis=0) - np.roll(np.roll(lum, 1, axis=1), -1, axis=0))
        + 0.5 * (np.roll(np.roll(lum, -1, axis=1), 1, axis=0) - np.roll(np.roll(lum, 1, axis=1), 1, axis=0))
    )
    gy = (
        np.roll(lum, -1, axis=0) - np.roll(lum, 1, axis=0)
        + 0.5 * (np.roll(np.roll(lum, -1, axis=0), -1, axis=1) - np.roll(np.roll(lum, 1, axis=0), -1, axis=1))
        + 0.5 * (np.roll(np.roll(lum, -1, axis=0), 1, axis=1) - np.roll(np.roll(lum, 1, axis=0), 1, axis=1))
    )
    nx = -gx * strength
    ny = gy * strength
    nz = np.ones_like(nx)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    out = np.stack([(nx * inv * 0.5 + 0.5), (ny * inv * 0.5 + 0.5), (nz * inv * 0.5 + 0.5)], axis=-1)
    return np.clip(out * 255.0, 0, 255).astype(np.uint8)


def extract_textures():
    data = open(RAW_GLB, 'rb').read()
    jlen, _ = struct.unpack_from('<I4s', data, 12)
    gltf = json.loads(data[20:20 + jlen])
    bin_off = 20 + jlen
    bin_data = b''
    if bin_off + 8 <= len(data):
        blen, _ = struct.unpack_from('<I4s', data, bin_off)
        bin_data = data[bin_off + 8:bin_off + 8 + blen]

    def read_img(idx):
        im_def = gltf['images'][idx]
        if 'uri' in im_def and im_def['uri'].startswith('data:'):
            b64 = im_def['uri'].split(',', 1)[1]
            raw = base64.b64decode(b64)
        else:
            bv = gltf['bufferViews'][im_def['bufferView']]
            off = bv.get('byteOffset', 0)
            raw = bin_data[off:off + bv['byteLength']]
        return Image.open(io.BytesIO(raw)).convert('RGB')

    diff_im = read_img(0).resize((1024, 1024), Image.Resampling.LANCZOS)
    mr_im = read_img(1).resize((1024, 1024), Image.Resampling.LANCZOS) if len(gltf['images']) > 1 else None
    print(f'EXTRACTED_DIFF: {diff_im.size}')
    diff_path = os.path.join(TEX_DIR, 'conure_real_diff.jpg')
    diff_im.save(diff_path, quality=92)

    arr = np.asarray(diff_im, dtype=np.float32) / 255.0
    nor_u8 = make_normal_from_rgb(arr, strength=2.2)
    nor_path = os.path.join(TEX_DIR, 'conure_real_nor.jpg')
    Image.fromarray(nor_u8).save(nor_path, quality=90)

    if mr_im is not None:
        print(f'EXTRACTED_MR: {mr_im.size}')
        # Pack ARM cleanly: R=255 (full AO), G=roughness (from MR G channel), B=metallic (from MR B channel)
        mr_arr = np.asarray(mr_im, dtype=np.uint8)
        arm = mr_arr.copy()
        arm[..., 0] = 255
        # Keep feather/bark roughness natural matte (clamp floor 0.45 except tiny specular eye/beak areas!)
        arm[..., 1] = np.clip(arm[..., 1], 115, 245)
        arm[..., 2] = np.minimum(arm[..., 2], 18)  # living bird & bark are dielectric (zero metallic sheen!)
        Image.fromarray(arm).save(os.path.join(TEX_DIR, 'conure_real_arm.jpg'), quality=90)
    print('SAVED: 1024px conure_real_diff.jpg, conure_real_nor.jpg, conure_real_arm.jpg')


def link_obj(name, mesh):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def loft_rings(name, rings, closed_u=True, cap_start=True, cap_end=True):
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
    return link_obj(name, mesh)


def build_museum_stand(perch_attach):
    # 1. Turned Viennese Walnut Plinth sitting flush on Z=0
    prof = [
        (45.5, 0.0), (46.2, 2.2), (45.2, 4.5), (41.5, 6.2),
        (39.8, 8.6), (37.2, 11.4), (32.4, 14.2), (28.0, 16.5),
        (25.2, 18.6), (22.5, 20.0), (12.0, 20.2),
    ]
    rings = [[(r * math.cos(2 * math.pi * j / 32), r * math.sin(2 * math.pi * j / 32), z) for j in range(32)] for r, z in prof]
    loft_rings('plinth', rings)

    # 2. Solid Brass Turned Collar
    bprof = [
        (13.2, 19.6), (13.8, 21.0), (12.4, 22.8), (10.6, 25.0),
        (11.4, 26.8), (9.8, 28.5), (8.4, 29.0),
    ]
    brings = [[(r * math.cos(2 * math.pi * j / 24), r * math.sin(2 * math.pi * j / 24), z) for j in range(24)] for r, z in bprof]
    loft_rings('brass_collar', brings)

    # 3. Engraved Curved Brass Species Plaque facing reader (-Y)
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
    link_obj('plaque', mesh)

    # 4. Natural Gnarled Fruitwood Support Stem rising seamlessly from brass collar into underside of reconstructed bark perch!
    p0 = Vector((0.0, 0.0, 24.0))
    p3 = Vector((perch_attach.x, perch_attach.y, perch_attach.z + 5.0))
    p1 = p0.lerp(p3, 0.35) + Vector((-2.5, 2.5, 0.0))
    p2 = p0.lerp(p3, 0.72) + Vector((-1.5, 1.8, 0.0))
    n_len, n_rad = 18, 14
    srings = []
    for i in range(n_len + 1):
        t = i / n_len
        u = 1.0 - t
        p = u**3 * p0 + 3 * u**2 * t * p1 + 3 * u * t**2 * p2 + t**3 * p3
        # Slight flare at top collar & where stem joins horizontal perch!
        r_base = 8.4 - t * 1.4 + (1.4 * (t ** 3))
        ring = []
        for j in range(n_rad):
            a = 2.0 * math.pi * j / n_rad
            nv = noise.noise(Vector((math.cos(a) * 1.4, math.sin(a) * 1.4, t * 5.0)))
            r = r_base * (1.0 + 0.08 * (math.sin(a * 7.0 + t * 6.0) * 0.35 + nv))
            ring.append(Vector((p.x + math.cos(a) * r, p.y + math.sin(a) * r, p.z)))
        srings.append(ring)
    loft_rings('branch_stem', srings)


def build_mounted_glb():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=RAW_GLB)

    bird = next((o for o in bpy.data.objects if o.type == 'MESH'), None)
    assert bird is not None, 'No mesh in raw GLB'
    for o in list(bpy.data.objects):
        if o != bird:
            bpy.data.objects.remove(o, do_unlink=True)

    bpy.context.view_layer.objects.active = bird
    bird.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Clean decimation from 40k -> ~9,600 tris preserving UV seams & every beak/eye/toe silhouette + smooth normals!
    bird.data.calc_loop_triangles()
    cur_tris = len(bird.data.loop_triangles)
    if cur_tris > 10000:
        mod = bird.modifiers.new('Dec', 'DECIMATE')
        mod.ratio = 9600.0 / cur_tris
        bpy.ops.object.modifier_apply(modifier=mod.name)
    bird.select_set(False)
    bird.name = 'conure_real'
    bird.data.name = 'conure_real'
    bird.data.validate(verbose=False)
    for p in bird.data.polygons:
        p.use_smooth = True

    # Measure raw bounds: Z is vertical (~2.0 units total from tail tip to crown!)
    pts = [v.co.copy() for v in bird.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    raw_h = mx.z - mn.z

    # Scale so total bird+tail height is ~208mm (crown at z ~ 232mm, tail tip hovering cleanly at z ~ 24mm above tabletop!)
    # Mirror X cleanly (with flipped winding & recalculated normals) so the iconic 3/4 beak/eye/wing/tail
    # profile faces INWARD RIGHT toward the reader & open book on the left side of the desk!
    scale = 208.0 / raw_h
    rot_z = Matrix.Rotation(math.radians(88.0), 4, 'Z')

    # Find center of the horizontal perch stub (in raw coords, perch sits at ~28%..45% height from bottom!)
    z_perch_lo = mn.z + raw_h * 0.28
    z_perch_hi = mn.z + raw_h * 0.45
    perch_pts = [p for p in pts if z_perch_lo <= p.z <= z_perch_hi and p.y < 0.05]
    pcx = sum(p.x for p in perch_pts) / max(1, len(perch_pts))
    pcy = sum(p.y for p in perch_pts) / max(1, len(perch_pts))
    pcz_min = min(p.z for p in perch_pts) if perch_pts else (mn.z + raw_h * 0.34)

    # Center perch horizontally over (0, 0) plinth center, mirror X, lift so tail tip clears desk at Z >= 26mm!
    z_lift = 26.0 - mn.z * scale
    for v in bird.data.vertices:
        p = Vector((-(v.co.x - pcx) * scale, (v.co.y - pcy) * scale, v.co.z * scale + z_lift))
        p = rot_z @ Vector((p.x, p.y, 0.0)) + Vector((0.0, 0.0, p.z))
        v.co = p
    bird.data.flip_normals()
    bird.data.update()

    # Exact underside of the bark perch right over (0, 0) where the fruitwood support stem joins cleanly
    perch_z = pcz_min * scale + z_lift
    perch_attach = Vector((0.0, 0.0, perch_z))
    print(f'CONURE_MOUNTED: scale={scale:.2f} perchZ={perch_z:.1f}mm crownZ={mx.z*scale+z_lift:.1f}mm tailMinZ={mn.z*scale+z_lift:.1f}mm')

    build_museum_stand(perch_attach)

    total_tris = 0
    for o in bpy.data.objects:
        if o.type == 'MESH':
            o.data.calc_loop_triangles()
            total_tris += len(o.data.loop_triangles)
            print(f'  part {o.name}: {len(o.data.loop_triangles)} tris')

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format='GLB',
        export_yup=False,
        export_texcoords=True,
        export_normals=True,
        export_materials='NONE',
        export_apply=True,
    )
    print(f'EXPORTED: {OUT_GLB} total_tris={total_tris} ({os.path.getsize(OUT_GLB)} bytes)')


if __name__ == '__main__':
    if Image is not None and ('--textures' in sys.argv or bpy is None):
        extract_textures()
    if bpy is not None:
        build_mounted_glb()
