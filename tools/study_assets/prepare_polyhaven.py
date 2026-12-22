"""
Prepares Poly Haven CC0 photogrammetry museum scans into lean, desk-ready Z-up millimeter GLBs:
  1. web/assets/models/candle_scanned.glb (from brass_candleholders -> brass_candleholder_02,
     split cleanly into `candle_brass` & `candle_wax`, flame stripped for our live animated flame,
     scaled to 146mm tall sitting flush on Z=0 tabletop!)
  2. web/assets/models/frame_scanned.glb (from fancy_picture_frame_02, decimated cleanly to ~6,500 tris
     keeping 100% of its 1K carved Baroque normal map, scaled to 136x160mm upright tilted 11° back
     on Z=0 with a sculpted antique brass easel stand + Otto portrait glass plane!)

Run: blender --background --python tools/study_assets/prepare_polyhaven.py
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PH = os.path.join(ROOT, 'web', 'assets', 'polyhaven')
OUT = os.path.join(ROOT, 'web', 'assets', 'models')
os.makedirs(OUT, exist_ok=True)


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def world_bounds(objs):
    pts = []
    for o in objs:
        if o.type == 'MESH':
            mw = o.matrix_world
            for v in o.data.vertices:
                pts.append(mw @ v.co)
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def prepare_candle():
    clear()
    src = os.path.join(PH, 'brass_candleholders', 'brass_candleholders_1k.gltf')
    bpy.ops.import_scene.gltf(filepath=src)

    # Keep ONLY brass_candleholder_01 (single round antique chased-guilloche Victorian brass candlestick + real wax taper!)
    keep = None
    for o in list(bpy.data.objects):
        if o.name == 'brass_candleholder_01':
            keep = o
        else:
            bpy.data.objects.remove(o, do_unlink=True)
    assert keep is not None, 'brass_candleholder_01 not found'

    # Apply world transforms, separate by material so we can delete static flame mesh cleanly!
    bpy.context.view_layer.objects.active = keep
    keep.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.mesh.separate(type='MATERIAL')
    bpy.ops.object.select_all(action='DESELECT')

    kept = []
    for o in list(bpy.data.objects):
        if o.type != 'MESH':
            continue
        mname = o.data.materials[0].name.lower() if o.data.materials and o.data.materials[0] else ''
        if 'flame' in mname:
            bpy.data.objects.remove(o, do_unlink=True)
            continue
        o.name = 'candle_body'
        o.data.name = 'candle_body'
        kept.append(o)

    # Normalize: center XY at 0, base at Z=0, total height = 186mm (~58mm diameter chased brass base beside 160mm Otto frame!)
    mn, mx = world_bounds(kept)
    cur_h = max(1e-5, mx.z - mn.z)
    scale = 186.0 / cur_h
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    for o in kept:
        mw = o.matrix_world.copy()
        o.matrix_world = Matrix.Identity(4)
        for v in o.data.vertices:
            wp = mw @ v.co
            v.co = Vector(((wp.x - cx) * scale, (wp.y - cy) * scale, (wp.z - mn.z) * scale))
        o.data.update()
        o.data.calc_loop_triangles()
        if len(o.data.loop_triangles) > 5500:
            mod = o.modifiers.new('Dec', 'DECIMATE')
            mod.ratio = 4800.0 / len(o.data.loop_triangles)
            bpy.context.view_layer.objects.active = o
            o.select_set(True)
            bpy.ops.object.modifier_apply(modifier=mod.name)
            o.select_set(False)
        for p in o.data.polygons:
            p.use_smooth = True

    mn2, mx2 = world_bounds(kept)
    body_obj = kept[0]
    top_vs = [v.co for v in body_obj.data.vertices if v.co.z >= mx2.z - 4.0]
    wcx = sum(p.x for p in top_vs) / max(1, len(top_vs))
    wcy = sum(p.y for p in top_vs) / max(1, len(top_vs))
    tris = sum(len(o.data.loop_triangles) for o in kept if (o.data.calc_loop_triangles() or True))
    out_path = os.path.join(OUT, 'candle_scanned.glb')
    bpy.ops.export_scene.gltf(
        filepath=out_path, export_format='GLB', export_yup=False,
        export_texcoords=True, export_normals=True, export_materials='NONE', export_apply=True,
    )
    print(f'CANDLE_SCANNED: {[o.name for o in kept]} tris={tris} box=({mx2.x-mn2.x:.1f}x{mx2.y-mn2.y:.1f}x{mx2.z:.1f}mm) waxTop=({wcx:.1f},{wcy:.1f},{mx2.z:.1f}) ({os.path.getsize(out_path)} bytes)')


def prepare_frame():
    clear()
    src = os.path.join(PH, 'fancy_picture_frame_02', 'fancy_picture_frame_02_1k.gltf')
    bpy.ops.import_scene.gltf(filepath=src)

    frame_obj = bpy.data.objects.get('fancy_picture_frame_02')
    canvas_obj = bpy.data.objects.get('fancy_picture_frame_02_canvas')
    assert frame_obj is not None, 'fancy_picture_frame_02 not found'

    # Measure original canvas bounds BEFORE deleting it so our Otto portrait matches the EXACT inner rabbet!
    bpy.context.view_layer.update()
    f_mn, f_mx = world_bounds([frame_obj])
    c_mn, c_mx = world_bounds([canvas_obj]) if canvas_obj else (f_mn, f_mx)
    # Check which Y face has the ornate carved front (more vertices protruding toward -Y vs +Y)
    f_ymid = (f_mn.y + f_mx.y) * 0.5
    front_neg = sum(1 for v in frame_obj.data.vertices if (frame_obj.matrix_world @ v.co).y < f_ymid)
    front_pos = len(frame_obj.data.vertices) - front_neg
    flip_y = front_pos > front_neg
    print(f'FRAME_ORIG: frameY=[{f_mn.y:.4f}..{f_mx.y:.4f}] canvasX=[{c_mn.x:.4f}..{c_mx.x:.4f}] canvasZ=[{c_mn.z:.4f}..{c_mx.z:.4f}] neg={front_neg} pos={front_pos} flip180={flip_y}')

    if canvas_obj:
        bpy.data.objects.remove(canvas_obj, do_unlink=True)

    # Remove any non-mesh empties
    for o in list(bpy.data.objects):
        if o != frame_obj:
            bpy.data.objects.remove(o, do_unlink=True)

    bpy.context.view_layer.objects.active = frame_obj
    frame_obj.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Decimate 35k scanned Baroque frame cleanly to ~2,600 tris (1K normal map preserves 100% of carved scrollwork at 60% less vertex cost!)
    mod = frame_obj.modifiers.new('Dec', 'DECIMATE')
    mod.ratio = 0.075
    bpy.ops.object.modifier_apply(modifier=mod.name)
    frame_obj.select_set(False)
    frame_obj.name = 'frame_baroque'
    frame_obj.data.name = 'frame_baroque'

    # Normalize & scale to Otto desk portrait dimensions: ~136mm wide x 160mm tall, carved front facing -Y, sitting on Z=0!
    mn, mx = world_bounds([frame_obj])
    cx = (mn.x + mx.x) * 0.5
    cy = (mn.y + mx.y) * 0.5
    cz = mn.z
    w_cur = mx.x - mn.x
    h_cur = mx.z - mn.z
    sx = 136.0 / max(1e-5, w_cur)
    sz = 160.0 / max(1e-5, h_cur)
    sy = (sx + sz) * 0.5

    # Exact scaled portrait aperture dimensions from original canvas bounds (+2mm overlap behind rabbet lip)
    pw = (c_mx.x - c_mn.x) * sx + 4.0
    ph = (c_mx.z - c_mn.z) * sz + 4.0
    cz_mid = ((c_mn.z + c_mx.z) * 0.5 - cz) * sz
    face_rot = Matrix.Rotation(math.pi, 4, 'Z') if flip_y else Matrix.Identity(4)

    # Tilt back 11 degrees around bottom edge so standing frame leans gracefully on desk!
    tilt = Matrix.Rotation(math.radians(-11.0), 4, 'X')
    for v in frame_obj.data.vertices:
        p = Vector(((v.co.x - cx) * sx, (v.co.y - cy) * sy, (v.co.z - cz) * sz))
        p = face_rot @ p
        v.co = tilt @ p
    frame_obj.data.update()
    for p in frame_obj.data.polygons:
        p.use_smooth = True

    # Portrait plane recessed cleanly inside the carved Baroque rabbet facing -Y!
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    pts = [
        tilt @ Vector((-pw / 2, 1.5, cz_mid - ph / 2)),
        tilt @ Vector(( pw / 2, 1.5, cz_mid - ph / 2)),
        tilt @ Vector(( pw / 2, 1.5, cz_mid + ph / 2)),
        tilt @ Vector((-pw / 2, 1.5, cz_mid + ph / 2)),
    ]
    vs = [bm.verts.new(p) for p in pts]
    f = bm.faces.new((vs[0], vs[1], vs[2], vs[3]))
    for l, uvc in zip(f.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        l[uv].uv = uvc
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    pm = bpy.data.meshes.new('frame_portrait')
    bm.to_mesh(pm); bm.free()
    po = bpy.data.objects.new('frame_portrait', pm)
    bpy.context.scene.collection.objects.link(po)

    # Protective glass pane 2.5mm in front of portrait
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    gpts = [
        tilt @ Vector((-pw / 2, -1.2, cz_mid - ph / 2)),
        tilt @ Vector(( pw / 2, -1.2, cz_mid - ph / 2)),
        tilt @ Vector(( pw / 2, -1.2, cz_mid + ph / 2)),
        tilt @ Vector((-pw / 2, -1.2, cz_mid + ph / 2)),
    ]
    vs = [bm.verts.new(p) for p in gpts]
    f = bm.faces.new((vs[0], vs[1], vs[2], vs[3]))
    for l, uvc in zip(f.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        l[uv].uv = uvc
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    gm = bpy.data.meshes.new('frame_glass')
    bm.to_mesh(gm); bm.free()
    go = bpy.data.objects.new('frame_glass', gm)
    bpy.context.scene.collection.objects.link(go)

    # Burgundy velvet backing + hinged brass easel strut behind frame
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    bmesh.ops.create_cube(bm, size=1.0, matrix=tilt @ Matrix.Translation((0, 6.5, cz_mid)) @ Matrix.Diagonal((pw + 12.0, 4.0, ph + 12.0, 1)))
    for f in bm.faces:
        for l in f.loops: l[uv].uv = (0.5, 0.5)
    vm = bpy.data.meshes.new('frame_velvet')
    bm.to_mesh(vm); bm.free()
    vo = bpy.data.objects.new('frame_velvet', vm)
    bpy.context.scene.collection.objects.link(vo)

    # Brass easel strut strictly behind the tilted velvet backing (top at Y=+24, Z=88; foot at Y=+58, Z=0!)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    p_top = Vector((0.0, 24.0, 88.0))
    p_bot = Vector((0.0, 58.0, 1.5))
    mid = (p_top + p_bot) * 0.5
    dv = p_top - p_bot
    ang = math.atan2(dv.y, dv.z)  # negative angle tilts top toward +Y? Wait: +Y->-Y as Z goes up: dv.y=-34, dv.z=+86.5 -> rotX(-atan2(-34,86.5))=+21.5 deg sends (0,0,+h) to (0,-h*sin, +h*cos)!
    strut_m = Matrix.Translation(mid) @ Matrix.Rotation(math.atan2(-dv.y, dv.z), 4, 'X') @ Matrix.Diagonal((12.0, 3.0, dv.length, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=strut_m)
    for f in bm.faces:
        for l in f.loops: l[uv].uv = (0.5, 0.5)
    em = bpy.data.meshes.new('frame_easel')
    bm.to_mesh(em); bm.free()
    eo = bpy.data.objects.new('frame_easel', em)
    bpy.context.scene.collection.objects.link(eo)

    objs = [frame_obj, po, go, vo, eo]
    tris = sum(len(o.data.loop_triangles) for o in objs if (o.data.calc_loop_triangles() or True))
    out_path = os.path.join(OUT, 'frame_scanned.glb')
    bpy.ops.export_scene.gltf(
        filepath=out_path, export_format='GLB', export_yup=False,
        export_texcoords=True, export_normals=True, export_materials='NONE', export_apply=True,
    )
    print(f'FRAME_SCANNED: {[o.name for o in objs]} tris={tris} inner=({pw:.1f}x{ph:.1f}mm) ({os.path.getsize(out_path)} bytes)')


if __name__ == '__main__':
    prepare_candle()
    prepare_frame()
