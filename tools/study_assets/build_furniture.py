#!/usr/bin/env python3
"""What stands and lies in the study beyond the desk (web/furnish.js; kept out of git):

  web/assets/models/<name>.glb, textures/<name>_{diff,nor,arm}.jpg   furniture from Poly Haven (CC0), metres, Y up as it comes
  web/assets/pbr/carpet/diff.jpg   the Emperor's Carpet (Safavid, 2nd half 16th c.; once the Habsburgs'), The Met 43.121.1,
                                   public domain (CC0): its worn, wavy outline drawn straight, its length across the picture

  build_furniture.py SRC_DIR     what is missing there is downloaded
"""
import json, os, struct, subprocess, sys
import numpy as np
from PIL import Image

ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../web/assets')
NAMES = ['ArmChair_01', 'vintage_grandfather_clock_01', 'marble_bust_01', 'Chandelier_03', 'side_table_tall_01', 'horse_statue_01']
CARPET = 'https://images.metmuseum.org/CRDImages/is/original/DP245045.jpg'

def get(url, to=None):
    r = subprocess.run(['curl', '-sfL', '-m', '120', '-A', 'Mozilla/5.0', *(['-o', to] if to else []), url], capture_output=True, check=True)
    return r.stdout

def glb(src, name):
    d = os.path.join(src, name); gltf = os.path.join(d, name + '.gltf')
    if not os.path.exists(gltf):
        j = json.loads(get(f'https://api.polyhaven.com/files/{name}'))['gltf']['1k']['gltf']
        os.makedirs(os.path.join(d, 'textures'), exist_ok=True)
        for k, v in j['include'].items(): get(v['url'], os.path.join(d, k))
        get(j['url'], gltf)
    g = json.load(open(gltf)); b = open(os.path.join(d, g['buffers'][0]['uri']), 'rb').read()
    mats = [m['name'] for m in g['materials']]
    for m in g['meshes']:
        for p in m['primitives']:                      # (tangents are worked out in the shader)
            p['attributes'] = {k: v for k, v in p['attributes'].items() if k in ('POSITION', 'NORMAL', 'TEXCOORD_0')}
    g = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': g['scenes'], 'nodes': g['nodes'], 'meshes': g['meshes'], 'materials': [{'name': n} for n in mats],
         'accessors': g['accessors'], 'bufferViews': g['bufferViews'], 'buffers': [{'byteLength': len(b)}]}
    js = json.dumps(g, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); b += b'\0' * (-len(b) % 4)
    out = os.path.join(ASSETS, 'models', name + '.glb')
    with open(out, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(b)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(b), 0x004E4942) + b)
    os.makedirs(os.path.join(ASSETS, 'models/textures'), exist_ok=True)
    for f in os.listdir(os.path.join(d, 'textures')):
        for k in ('diff', 'nor_gl', 'arm', 'rough'):
            if f.endswith(f'_{k}_1k.jpg'):
                im = Image.open(os.path.join(d, 'textures', f)).convert('RGB')
                if name == 'ArmChair_01' and k == 'diff': im = dyed(im)
                im.save(os.path.join(ASSETS, 'models/textures', f'{name}_{k.split("_")[0]}.jpg'), quality=88)
    print(name, os.path.getsize(out) // 1024, 'KB', mats)

def dyed(im):
    """the armchair's pale linen made a tobacco brown (its weave and wear kept), its frame left as it is"""
    a = np.asarray(im).astype(np.float32); l = a @ [.3, .59, .11]
    k = np.clip((l - 62) / 40, 0, 1)[..., None]; mean = l[l > 105].mean()
    return Image.fromarray((a * (1 - k) + np.array([112, 66, 40]) * (l / mean)[..., None] ** 1.5 * k).clip(0, 255).astype(np.uint8))

def smooth(v, r):
    p = np.pad(v, r, mode='edge'); c = np.cumsum(np.insert(p, 0, 0.)); return (c[2 * r + 1:] - c[:-2 * r - 1]) / (2 * r + 1)

def straight(a):
    """each column of the picture stretched from the carpet's upper edge to its lower: (H, W, 3)"""
    ink = (a.min(2) < 200)
    H, W = ink.shape
    cols = np.where(ink.mean(0) > .5)[0]; x0, x1 = cols[0] + 6, cols[-1] - 6
    top = np.argmax(ink[:, x0:x1], 0); bot = H - 1 - np.argmax(ink[::-1, x0:x1], 0)
    med = lambda v: smooth(np.array([np.median(v[max(0, i - 30):i + 31]) for i in range(len(v))]), 25)
    top, bot = med(top) + 9, med(bot) - 9
    n = int(np.median(bot - top)); t = (np.arange(n) + .5) / n
    y = top[None] + (bot - top)[None] * t[:, None]; yi = np.clip(y.astype(int), 0, H - 2); f = (y - yi)[..., None]
    xs = np.arange(x0, x1)[None].repeat(n, 0)
    return a[yi, xs] * (1 - f) + a[yi + 1, xs] * f

def carpet(src):
    f = os.path.join(src, 'emperors_carpet.jpg')
    if not os.path.exists(f): get(CARPET, f)
    a = np.asarray(Image.open(f).convert('RGB').rotate(90, expand=True)).astype(np.float32)
    a = straight(a); a = straight(a.transpose(1, 0, 2)).transpose(1, 0, 2)
    # (a museum's lights are strong: the wool's own depth, its white knots not chalk)
    a = 255 * (a / 255) ** 1.18 * .86
    d = os.path.join(ASSETS, 'pbr/carpet'); os.makedirs(d, exist_ok=True)
    im = Image.fromarray(a.clip(0, 255).astype(np.uint8)); print('carpet', im.size)
    im.resize((3584, 1600), Image.LANCZOS).save(os.path.join(d, 'diff.jpg'), quality=88)
    j = os.path.join(ASSETS, 'pbr/pbr.json'); m = json.load(open(j))
    m['carpet'] = {'files': {'diff.jpg': 'carpet/diff.jpg'}, 'credit': "The Emperor's Carpet, The Metropolitan Museum of Art, 43.121.1 (public domain)"}
    json.dump(m, open(j, 'w'), indent=1)

if __name__ == '__main__':
    src = sys.argv[1]; os.makedirs(src, exist_ok=True)
    for n in NAMES: glb(src, n)
    carpet(src)
