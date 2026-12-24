#!/usr/bin/env python3
"""The gramophone in the study (web/furnish.js, web/gramophone.js; kept out of git):

  web/assets/models/gramophone.glb, textures/gramophone_{case,horn,plate}_{diff,arm}.jpg

A gramophone with a wooden horn, oak, its case and bracket carved with strapwork, the horn painted inside: the District Museum of Nowy Sącz
(then in Austrian Galicia), MNS/H/4422, scanned by Wirtualne Muzea Małopolski, CC0; the copy in Objaverse (huggingface.co/datasets/allenai/objaverse).
Its 640,000 triangles made 88,000, its texture's seams kept, normals broken at the edges; its parts by what they are made of; metres, Y up, the
middle of the case's foot at 0, the horn's mouth towards +Z (furnish.js: towards the one before it).

  uv run --no-project --with numpy,pillow,pymeshlab build_gramophone.py SRC_DIR     what is missing there is downloaded
"""
import io, json, os, struct, subprocess, sys
import numpy as np
import pymeshlab as ml
from PIL import Image

UID = '45e30e0d5d1946b5bda80e336e2435a5'
URL = f'https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/000-116/{UID}.glb'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../web/assets/models')
CASE = .268                                            # (m: the case's side; the museum gives none, a plate for records of seven inches says it)
# material of the scan -> its name here, how many triangles it is given, its pictures there (colour; roughness and metal). The felt on the
# plate is under a record here; a hoop inside the horn's mouth, the scan's own prop, is left out
PARTS = {0: ('case', 46000, 0, 1), 2: ('plate', 9000, 2, 3), 4: ('horn', 32000, 5, 6), 3: ('felt', 1600, 4, None)}
CREASE = np.cos(np.radians(48))

def read(path):
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); at = 28 + n
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; t = {5126: '<f4', 5125: '<u4', 5123: '<u2'}[a['componentType']]
        k = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
        return np.frombuffer(b, t, a['count'] * k, at + v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, k)
    M = np.array(j['nodes'][0]['matrix']).reshape(4, 4).T; got = {}
    for m in j['meshes']:
        for p in m['primitives']:
            P, U, I, base = got.setdefault(p['material'], ([], [], [], [0])); a = p['attributes']; q = acc(a['POSITION'])
            P.append(q @ M[:3, :3].T + M[:3, 3]); U.append(acc(a['TEXCOORD_0']) if 'TEXCOORD_0' in a else np.zeros((len(q), 2)))
            I.append(acc(p['indices']).reshape(-1, 3).astype(np.int64) + base[0]); base[0] += len(q)
    pic = lambda i: Image.open(io.BytesIO(b[at + j['bufferViews'][j['images'][i]['bufferView']].get('byteOffset', 0):][:j['bufferViews'][j['images'][i]['bufferView']]['byteLength']]))
    return {m: [np.concatenate(x) for x in v[:3]] for m, v in got.items()}, pic

def fewer(P, U, I, want, tmp):
    """places welded, the texture kept by corner; -> places, faces, texture by corner"""
    _, first, inv = np.unique(np.round(P / 2e-4).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    V, F = P[first], inv.reshape(-1)[I]
    ok = (F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2]); F = F[ok]; W = U[I[ok]].reshape(-1, 2)
    Image.new('RGB', (8, 8)).save(f'{tmp}/a.png'); open(f'{tmp}/a.mtl', 'w').write('newmtl m\nmap_Kd a.png\n')
    with open(f'{tmp}/a.obj', 'w') as f:               # (the filter wants a texture named in a file)
        f.write('mtllib a.mtl\nusemtl m\n'); np.savetxt(f, V, 'v %.5f %.5f %.5f'); np.savetxt(f, W, 'vt %.6f %.6f'); k = np.arange(len(F)) * 3 + 1
        np.savetxt(f, np.stack([F[:, 0] + 1, k, F[:, 1] + 1, k + 1, F[:, 2] + 1, k + 2], 1), 'f %d/%d %d/%d %d/%d')
    ms = ml.MeshSet(verbose=False); ms.load_new_mesh(f'{tmp}/a.obj')
    ms.apply_filter('meshing_decimation_quadric_edge_collapse_with_texture', targetfacenum=want, extratcoordw=1.0, preserveboundary=True, preservenormal=True, planarquadric=True)
    c = ms.current_mesh(); print('  ', len(F), '->', c.face_number())
    return c.vertex_matrix(), c.face_matrix().astype(np.int64), c.wedge_tex_coord_matrix().reshape(-1, 3, 2)

def creased(V, F):
    """a normal for each corner: of the faces about its place those that do not turn away from its own too far, by their angles there"""
    a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]; n = np.cross(b - a, c - a); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    ang = np.stack([np.arccos(np.clip((lambda u, v: (u * v).sum(1) / np.maximum(np.linalg.norm(u, axis=1) * np.linalg.norm(v, axis=1), 1e-12))(V[F[:, (i + 1) % 3]] - V[F[:, i]], V[F[:, (i + 2) % 3]] - V[F[:, i]]), -1, 1)) for i in range(3)], 1)
    at = F.reshape(-1); face = np.repeat(np.arange(len(F)), 3); w = ang.reshape(-1); o = np.argsort(at, kind='stable'); start = np.searchsorted(at[o], np.arange(len(V) + 1))
    N = np.zeros((len(at), 3))
    for v in range(len(V)):
        k = o[start[v]:start[v + 1]]; m = n[face[k]]; near = (m @ m.T) > CREASE
        N[k] = near @ (m * w[k][:, None])
    return (N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)).reshape(-1, 3, 3)

# the horn's inside in its picture (of its width and height), and
INSIDE = [(.33, .82), (.37, .68), (.415, .605), (.47, .54), (.52, .495), (.6, .435), (.66, .402), (.74, .355), (1, .325), (1, .99), (.67, .99), (.64, .925), (.35, .80)]
def lit_inside(im):
    """The horn's inside, varnished dark red, of which the scan's lamps reached the rim alone: exposed longer, its blackest parts of the colour of the rest"""
    from PIL import ImageDraw, ImageFilter
    w, h = im.size; m = Image.new('L', im.size); ImageDraw.Draw(m).polygon([(x * w, y * h) for x, y in INSIDE], fill=255)
    a = np.asarray(im).astype(float); there = np.asarray(m) > 0; lum = a @ [.3, .59, .11]; on = there & (lum > 14); hue = a[on].sum(0) / lum[on].sum()
    hue = np.array([hue[0], hue[1] * .94, hue[2] * .9]); hue /= hue @ [.3, .59, .11]
    soft = np.asarray(Image.fromarray(np.clip(lum, 0, 255).astype('uint8')).filter(ImageFilter.GaussianBlur(1.2))).astype(float); up = 255 * (1 - np.exp(-(soft * 1.55 + 14) / 255))
    own = a / np.maximum(lum, 6)[..., None]; k = np.clip((lum - 8) / 26, 0, .6)[..., None]
    a[there] = (up[..., None] * (hue * (1 - k) + own * k))[there]
    return Image.fromarray(np.clip(a, 0, 255).astype('uint8'))

def main(src):
    os.makedirs(src, exist_ok=True); path = os.path.join(src, UID + '.glb')
    if not os.path.exists(path): subprocess.run(['curl', '-sfL', '-m', '300', '-A', 'study-assets-fetch/1.0', '-o', path, URL], check=True)
    got, pic = read(path)
    low = got[0][0]; foot = low[low[:, 1] < low[:, 1].min() + 1]; lo, hi = foot.min(0), foot.max(0)
    mid = np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]); k = CASE / (hi[0] - lo[0])
    blob, views, accs, meshes, nodes, mats = b'', [], [], [], [], []
    def put(a, kind, target):
        nonlocal blob
        blob += b'\0' * (-len(blob) % 4); views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': a.nbytes, 'target': target})
        accs.append({'bufferView': len(views) - 1, 'componentType': {'f': 5126, 'H': 5123, 'I': 5125}[a.dtype.char], 'count': len(a) if a.ndim > 1 else a.size, 'type': kind,
                     **({'min': a.min(0).tolist(), 'max': a.max(0).tolist()} if kind == 'VEC3' else {})})
        blob += a.tobytes(); return len(accs) - 1
    os.makedirs(os.path.join(OUT, 'textures'), exist_ok=True)
    for m, (name, want, colour, rm) in PARTS.items():
        print(name)
        V, F, W = fewer(*got[m], want, src); N = creased(V, F)
        V = (V - mid) * k * [-1, 1, -1]; N = N * [-1, 1, -1]                          # (half round: its mouth to the front)
        rows = np.concatenate([np.round(V[F.reshape(-1)], 6), np.round(N.reshape(-1, 3), 2), np.round(W.reshape(-1, 2), 5)], 1).astype('<f4')
        q, idx = np.unique(rows, axis=0, return_inverse=True); idx = idx.reshape(-1)
        nn = q[:, 3:6] / np.linalg.norm(q[:, 3:6], axis=1, keepdims=True)
        meshes.append({'name': name, 'primitives': [{'attributes': {'POSITION': put(q[:, :3].copy(), 'VEC3', 34962), 'NORMAL': put(nn.astype('<f4'), 'VEC3', 34962), 'TEXCOORD_0': put(np.stack([q[:, 6], q[:, 7]], 1).astype('<f4'), 'VEC2', 34962)},
                       'indices': put(idx.astype('<u4' if len(q) > 65535 else '<u2'), 'SCALAR', 34963), 'material': len(mats)}]})
        nodes.append({'name': name, 'mesh': len(meshes) - 1}); mats.append({'name': name})
        print('  ', len(q), 'vertices', q[:, :3].min(0).round(3), q[:, :3].max(0).round(3))
        if name == 'felt': continue
        im = pic(colour).convert('RGB'); (lit_inside(im) if name == 'horn' else im).save(os.path.join(OUT, f'textures/gramophone_{name}_diff.jpg'), quality=90)
        a = np.asarray(pic(rm).convert('RGB')).copy(); a[..., 0] = 255; Image.fromarray(a).save(os.path.join(OUT, f'textures/gramophone_{name}_arm.jpg'), quality=88)
    g = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes, 'materials': mats, 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}]}
    js = json.dumps(g, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); blob += b'\0' * (-len(blob) % 4); out = os.path.join(OUT, 'gramophone.glb')
    with open(out, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + blob)
    print(os.path.getsize(out) // 1024, 'KB')

if __name__ == '__main__': main(sys.argv[1])
