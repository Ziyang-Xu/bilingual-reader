# Textures a shape-only reconstruction with the very photograph it was made from: decimates and unwraps it,
# bakes the photo into the UVs from the side it was taken (the far side comes out mirrored), fills what the
# camera never saw with plumage from just inside the outline, and bakes the fine mesh's relief into a normal map.
# Writes diff.png, nor.png (OpenGL), rough.png and bird.blend.
#
#   blender --background --factory-startup --python tools/study_assets/photo_bake.py -- \
#       white_mesh.glb cutout.png marks.json outdir
#
# marks.json, in the cut-out's pixels: {"eye": [x, y, radius], "bill": [[x, y], ...], "feet": [[x, y], ...]}
import bpy, bmesh, json, math, os, sys
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index('--') + 1:]
src, photo_path, marks_path, out = args[:4]
marks = json.load(open(marks_path))
eye = marks.get('eye')
TEX, TARGET = 1536, 40000
os.makedirs(out, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
objs = [o for o in bpy.data.objects if o.type == 'MESH']
for o in objs:
    o.data.transform(o.matrix_world); o.matrix_world.identity()
bpy.context.view_layer.objects.active = objs[0]
for o in objs: o.select_set(True)
if len(objs) > 1: bpy.ops.object.join()
high = bpy.context.view_layer.objects.active
bm = bmesh.new(); bm.from_mesh(high.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bmesh.ops.triangulate(bm, faces=bm.faces)
bm.to_mesh(high.data); bm.free()
hv = [v.co.copy() for v in high.data.vertices]
hf = [list(p.vertices) for p in high.data.polygons]
bvh = BVHTree.FromPolygons(hv, hf, all_triangles=True)
print('HIGH faces', len(hf))

# ---- the low mesh and its UVs
low = high.copy(); low.data = high.data.copy(); low.name = 'bird'
bpy.context.scene.collection.objects.link(low)
high.select_set(False); low.select_set(True); bpy.context.view_layer.objects.active = low
mod = low.modifiers.new('dec', 'DECIMATE'); mod.ratio = TARGET / len(hf)
bpy.ops.object.modifier_apply(modifier='dec')
low.data.shade_smooth()
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.003)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.data.objects.remove(high)

me = low.data
me.calc_loop_triangles()
V = np.array([v.co[:] for v in me.vertices], dtype=np.float64)
N = np.array([v.normal[:] for v in me.vertices], dtype=np.float64)
tris = np.array([t.vertices[:] for t in me.loop_triangles], dtype=np.int64)
loops = np.array([t.loops[:] for t in me.loop_triangles], dtype=np.int64)
uvl = me.uv_layers.active.data
UV = np.array([d.uv[:] for d in uvl], dtype=np.float64)
tuv = UV[loops]                                    # (nt, 3, 2), v up
print('LOW tris', len(tris), 'verts', len(V))

picture = bpy.data.images.load(os.path.abspath(photo_path))
PW, PH = picture.size
flat = np.empty(PW * PH * 4, np.float32)
picture.pixels.foreach_get(flat)
photo = flat.reshape(PH, PW, 4)[::-1].astype(np.float64)       # top row first
bpy.data.images.remove(picture)


def raster(corners, shape):
    """yield (tri index, rows, cols, barycentric) for every triangle given as (n,3,2) pixel coords x,y"""
    H, W = shape
    for t in range(len(corners)):
        (x0, y0), (x1, y1), (x2, y2) = corners[t]
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-12: continue
        lo_x, hi_x = max(0, int(math.floor(min(x0, x1, x2) - .5))), min(W - 1, int(math.ceil(max(x0, x1, x2) + .5)))
        lo_y, hi_y = max(0, int(math.floor(min(y0, y1, y2) - .5))), min(H - 1, int(math.ceil(max(y0, y1, y2) + .5)))
        if hi_x < lo_x or hi_y < lo_y: continue
        xs, ys = np.meshgrid(np.arange(lo_x, hi_x + 1) + .5, np.arange(lo_y, hi_y + 1) + .5)
        a = ((y1 - y2) * (xs - x2) + (x2 - x1) * (ys - y2)) / den
        b = ((y2 - y0) * (xs - x2) + (x0 - x2) * (ys - y2)) / den
        c = 1 - a - b
        inside = (a >= -1e-3) & (b >= -1e-3) & (c >= -1e-3)
        if not inside.any(): continue
        yield t, (ys[inside] - .5).astype(np.int64), (xs[inside] - .5).astype(np.int64), np.stack([a[inside], b[inside], c[inside]], 1)


# ---- fit the photo to the silhouette seen along +y (x right, z up)
xmin, xmax = V[:, 0].min(), V[:, 0].max()
zmin, zmax = V[:, 2].min(), V[:, 2].max()
G = 900 / (xmax - xmin)                              # silhouette raster, pixels per unit
sw, sh = int((xmax - xmin) * G) + 2, int((zmax - zmin) * G) + 2
corn = np.stack([(V[tris][:, :, 0] - xmin) * G, (zmax - V[tris][:, :, 2]) * G], 2)
sil = np.zeros((sh, sw), bool)
for _, r, c, _b in raster(corn, sil.shape): sil[r, c] = True
alpha = photo[:, :, 3] > .5
ay, ax = np.nonzero(alpha)
yy, xx = np.mgrid[0:PH, 0:PW]


def iou(p):
    sx, sz, tx, ty = p                               # photo px = (x - xmin) * sx + tx ; (zmax - z) * sz + ty
    gx = ((xx + .5 - tx) / sx * G).astype(np.int64); gy = ((yy + .5 - ty) / sz * G).astype(np.int64)
    ok = (gx >= 0) & (gx < sw) & (gy >= 0) & (gy < sh)
    m = np.zeros((PH, PW), bool); m[ok] = sil[gy[ok], gx[ok]]
    return (m & alpha).sum() / max(1, (m | alpha).sum())


fit = np.array([(ax.max() - ax.min() + 1) / (xmax - xmin), (ay.max() - ay.min() + 1) / (zmax - zmin), ax.min(), ay.min()], float)
best = iou(fit)
for step in (.04, .02, .01, .005, .0025, .001):
    moved = True
    while moved:
        moved = False
        for k in range(4):
            for sgn in (1, -1):
                q = fit.copy()
                q[k] += sgn * (q[k] * step if k < 2 else PW * step)
                s = iou(q)
                if s > best + 1e-5: fit, best, moved = q, s, True
print('FIT', [round(float(v), 2) for v in fit], 'IoU', round(float(best), 3))
sx, sz, tx, ty = fit

# erode the cut-out a little: its rim carries background colour
solid = photo[:, :, 3] > .97
for _ in range(2):
    s = solid.copy()
    s[1:] &= solid[:-1]; s[:-1] &= solid[1:]; s[:, 1:] &= solid[:, :-1]; s[:, :-1] &= solid[:, 1:]
    solid = s


def sample(P):
    """photo colour and validity at mesh points P (n,3), seen along y"""
    px = (P[:, 0] - xmin) * sx + tx - .5; py = (zmax - P[:, 2]) * sz + ty - .5
    x0 = np.clip(np.floor(px).astype(np.int64), 0, PW - 2); y0 = np.clip(np.floor(py).astype(np.int64), 0, PH - 2)
    fx = np.clip(px - x0, 0, 1)[:, None]; fy = np.clip(py - y0, 0, 1)[:, None]
    col = (photo[y0, x0, :3] * (1 - fx) * (1 - fy) + photo[y0, x0 + 1, :3] * fx * (1 - fy)
           + photo[y0 + 1, x0, :3] * (1 - fx) * fy + photo[y0 + 1, x0 + 1, :3] * fx * fy)
    ok = solid[np.clip(np.round(py).astype(np.int64), 0, PH - 1), np.clip(np.round(px).astype(np.int64), 0, PW - 1)]
    return col, ok, px, py


def facing_weight(n):
    f = np.abs(n[:, 1]) / np.maximum(1e-9, np.linalg.norm(n, axis=1))
    return np.clip((f - .16) / .34, 0, 1)


BARE = {k: [tuple(p) for p in marks.get(k, [])] for k in ('bill', 'feet')}


def inside(px, py, poly):
    hit = np.zeros(len(px), bool)
    if not poly: return hit
    for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1]):
        cross = ((y0 > py) != (y1 > py))
        hit ^= cross & (px < (x1 - x0) * (py - y0) / ((y1 - y0) or 1e-9) + x0)
    return hit


def bare_of(px, py):
    return inside(px, py, BARE['bill']) | inside(px, py, BARE['feet'])


# ---- fill: vertex colours, known ones fixed, the rest averaged from their neighbours
col_v, ok_v, vx, vy = sample(V)
w_v = facing_weight(N) * ok_v
known = w_v > .75
bare_v = bare_of(vx, vy)
E = np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
E = np.concatenate([E, E[:, ::-1]])
E = E[bare_v[E[:, 0]] == bare_v[E[:, 1]]]            # horn and skin do not bleed into feathers, nor back
deg = np.bincount(E[:, 0], minlength=len(V)).astype(float)
fill = np.where(known[:, None], col_v, col_v[known].mean(0))
for it in range(500):
    acc = np.zeros_like(fill)
    np.add.at(acc, E[:, 0], fill[E[:, 1]])
    avg = acc / np.maximum(1, deg)[:, None]
    fill = np.where(known[:, None], col_v, avg)
print('FILL known vertices', int(known.sum()), 'of', len(V))

# ---- bake in UV space
tex_pos = np.zeros((TEX, TEX, 3)); tex_n = np.zeros((TEX, TEX, 3)); tex_fill = np.zeros((TEX, TEX, 3))
tex_T = np.zeros((TEX, TEX, 3)); tex_B = np.zeros((TEX, TEX, 3)); cover = np.zeros((TEX, TEX), bool)
pix = np.stack([tuv[:, :, 0] * TEX, (1 - tuv[:, :, 1]) * TEX], 2)
for t, r, c, bc in raster(pix, cover.shape):
    i = tris[t]
    tex_pos[r, c] = bc @ V[i]; tex_n[r, c] = bc @ N[i]; tex_fill[r, c] = bc @ fill[i]; cover[r, c] = True
    e1, e2 = V[i[1]] - V[i[0]], V[i[2]] - V[i[0]]
    d1, d2 = tuv[t, 1] - tuv[t, 0], tuv[t, 2] - tuv[t, 0]
    det = d1[0] * d2[1] - d2[0] * d1[1]
    if abs(det) > 1e-14:
        tex_T[r, c] = (e1 * d2[1] - e2 * d1[1]) / det
        tex_B[r, c] = (e2 * d1[0] - e1 * d2[0]) / det
rows, cols = np.nonzero(cover)
P, Nn = tex_pos[rows, cols], tex_n[rows, cols]
Nn = Nn / np.maximum(1e-9, np.linalg.norm(Nn, axis=1))[:, None]
col, ok, px, py = sample(P)
w = (facing_weight(Nn) * ok)[:, None]


def noise(Q, seed):
    """smooth value noise in 0..1 over points (n,3)"""
    i = np.floor(Q).astype(np.int64); f = Q - i; f = f * f * (3 - 2 * f)
    def h(dx, dy, dz):
        v = ((i[:, 0] + dx) * 73856093) ^ ((i[:, 1] + dy) * 19349663) ^ ((i[:, 2] + dz) * 83492791) ^ seed
        return ((v * 2654435761) % 4294967296) / 4294967296.0
    x0 = h(0, 0, 0) * (1 - f[:, 0]) + h(1, 0, 0) * f[:, 0]; x1 = h(0, 1, 0) * (1 - f[:, 0]) + h(1, 1, 0) * f[:, 0]
    x2 = h(0, 0, 1) * (1 - f[:, 0]) + h(1, 0, 1) * f[:, 0]; x3 = h(0, 1, 1) * (1 - f[:, 0]) + h(1, 1, 1) * f[:, 0]
    return (x0 * (1 - f[:, 1]) + x1 * f[:, 1]) * (1 - f[:, 2]) + (x2 * (1 - f[:, 1]) + x3 * f[:, 1]) * f[:, 2]


# what the photo never saw squarely: take real plumage from a little way in from the outline,
# at a depth that wanders from tuft to tuft so that it does not streak
nxz = Nn[:, [0, 2]] / np.maximum(1e-9, np.linalg.norm(Nn[:, [0, 2]], axis=1))[:, None]
unit = (xmax - xmin) / 2.0
freq = 1.0 / (.045 * unit)
reach = (ax.max() - ax.min()) / 707.0                  # the offsets below are for a bird 707 px long
off = reach * (7 + 26 * noise(P * freq, 11))
tang = reach * 16 * (noise(P * freq * 1.3, 97) - .5)
Q = P.copy()
Q[:, 0] += (-nxz[:, 0] * off - nxz[:, 1] * tang) / sx
Q[:, 2] -= (nxz[:, 1] * off - nxz[:, 0] * tang) / sz
pulled, ok2, qx, qy = sample(Q)
if eye: ok2 &= (np.hypot(qx - eye[0], qy - eye[1]) > eye[2] * 2.6) | (np.hypot(px - eye[0], py - eye[1]) < eye[2] * 2.6)
ok2 &= ~bare_of(qx, qy)
bare = bare_of(px, py)
other = np.where((ok2 & ~bare)[:, None], pulled * .8 + tex_fill[rows, cols] * .2, tex_fill[rows, cols])
diff = col * w + other * (1 - w)

# the relief of the high mesh, as an OpenGL normal map
hn = np.empty_like(P)
for k in range(len(P)):
    loc, nor, idx, dist = bvh.find_nearest(Vector(P[k]))
    hn[k] = nor if nor is not None else Nn[k]
flip = (hn * Nn).sum(1) < 0.15                       # the nearest face is the far side of a thin part
hn[flip] = Nn[flip]
T = tex_T[rows, cols]; B = tex_B[rows, cols]
T = T - Nn * (T * Nn).sum(1)[:, None]; T /= np.maximum(1e-12, np.linalg.norm(T, axis=1))[:, None]
B2 = np.cross(Nn, T); B2 *= np.sign((B2 * B).sum(1) + 1e-12)[:, None]
tn = np.stack([(hn * T).sum(1), (hn * B2).sum(1), (hn * Nn).sum(1)], 1)
tn /= np.maximum(1e-9, np.linalg.norm(tn, axis=1))[:, None]

# roughness: feathers matt, the eye wet
rough = np.full(len(P), .82)
rough[inside(px, py, BARE['bill'])] = .36
rough[inside(px, py, BARE['feet'])] = .55
if eye:
    d = np.hypot(px - eye[0], py - eye[1])
    rough[(d < eye[2] * 1.05) & (np.abs(Nn[:, 1]) > .3)] = .06


def spread(img, mask, n=10):
    img, mask = img.copy(), mask.copy()
    for _ in range(n):
        acc = np.zeros_like(img); cnt = np.zeros(mask.shape)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            m = np.roll(mask, (dy, dx), (0, 1)); acc += np.roll(img, (dy, dx), (0, 1)) * m[..., None]; cnt += m
        new = (~mask) & (cnt > 0)
        img[new] = acc[new] / cnt[new][..., None]; mask |= new
    return img


def save(name, values, base):
    img = np.empty((TEX, TEX, 3)); img[:] = base
    img[rows, cols] = values
    img = spread(img, cover)
    bim = bpy.data.images.new(name, TEX, TEX, alpha=True)
    rgba = np.ones((TEX, TEX, 4), np.float32); rgba[:, :, :3] = np.clip(img[::-1], 0, 1)
    bim.pixels.foreach_set(rgba.ravel())
    bim.filepath_raw = os.path.join(out, name + '.png'); bim.file_format = 'PNG'; bim.save()
    return bim


d_im = save('diff', diff, diff.mean(0))
n_im = save('nor', tn * .5 + .5, (.5, .5, 1))
r_im = save('rough', np.repeat(rough[:, None], 3, 1), (.82, .82, .82))
mat = bpy.data.materials.new('bird'); mat.use_nodes = True
nt = mat.node_tree; bsdf = nt.nodes['Principled BSDF']
def tex(image, color=True):
    node = nt.nodes.new('ShaderNodeTexImage'); node.image = image
    if not color: image.colorspace_settings.name = 'Non-Color'
    return node
nt.links.new(tex(d_im).outputs['Color'], bsdf.inputs['Base Color'])
nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(tex(n_im, False).outputs['Color'], nm.inputs['Color'])
nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
nt.links.new(tex(r_im, False).outputs['Color'], bsdf.inputs['Roughness'])
me.materials.clear(); me.materials.append(mat)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'bird.blend'))
print('BAKED', TEX, 'texels', len(P))
