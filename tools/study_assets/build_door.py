# The study's door as one stands before it in the passage: web/assets/door/door.webp and door.json. The page's first picture, and then,
# thrown from the same eye onto the door in three dimensions (web/door.js), the door that is pushed open.
# (env SRC: where the paintings' photographs are kept; OUT: where to write, web/assets/door)
#   blender -b --factory-startup -P tools/study_assets/build_door.py -- [height in px, 2000] [samples, 160]
# Its wood, paper and floor are the room's own scans (web/assets/pbr), its lock plates the gilt bronze one of the cases (web/assets/iron).
# Metres: x to the right from between its leaves, y away from one into the room (0: the passage's side of the wall), z up from the floor.
import bpy, json, math, os, random, subprocess, sys, tempfile, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
A = os.path.join(ROOT, 'web', 'assets')
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
H, SAMPLES = int(args[0]) if args else 2000, int(args[1]) if len(args) > 1 else 160

LEAF, TALL = .62, 2.16                         # one leaf's width; the opening's height
SET, THICK, WALL = .105, .045, .16             # the leaves behind the passage's face of the wall; their and its thickness
EYE = (0, -2.1, 1.71)                          # where one stands
SEEN = (-.17, 2.60)                            # the wall from the window's foot to its head
ASPECT = 2.5                                   # (the picture's: wide windows are shown all of it, narrower ones its middle)
random.seed(1907)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection


# ------------------------------------------------------------------ stuffs
def principled(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    return m, m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes['Principled BSDF']


def picture(nodes, path, data=False):
    t = nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(A, path), check_existing=True)
    if data: t.image.colorspace_settings.name = 'Non-Color'
    return t


def wood(name, scan, tint, rough=(.24, .5), coat=.35):
    m, n, l, b = principled(name)
    d, r, q = picture(n, f'pbr/{scan}/diff.jpg'), picture(n, f'pbr/{scan}/rough.jpg', True), picture(n, f'pbr/{scan}/nor.jpg', True)
    mix = n.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs['Factor'].default_value = 1
    mix.inputs['B'].default_value = (*tint, 1)
    l.new(d.outputs['Color'], mix.inputs['A']); l.new(mix.outputs['Result'], b.inputs['Base Color'])
    mr = n.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value, mr.inputs['To Max'].default_value = rough
    l.new(r.outputs['Color'], mr.inputs['Value']); l.new(mr.outputs['Result'], b.inputs['Roughness'])
    nm = n.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = .5
    l.new(q.outputs['Color'], nm.inputs['Color']); l.new(nm.outputs['Normal'], b.inputs['Normal'])
    b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = .22
    return m


TINT = (.60, .575, .56)
PLAIN = [wood(f'plain{i}', 'walnut', [c * k for c in TINT]) for i, k in enumerate((1, .93, 1.07))]
MATT = [wood('matt', 'walnut', TINT, (.6, .8), 0)]
FIGURED = [wood(f'figured{i}', 'walnut_fine', [c * k * 1.12 for c in TINT]) for i, k in enumerate((1, .95, 1.05))]


def paper():
    m, n, l, b = principled('paper')
    d = picture(n, 'pbr/wallpaper/diff.jpg'); l.new(d.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = .82
    return m


def bronze():
    m, n, l, b = principled('bronze')
    b.inputs['Base Color'].default_value = (.56, .33, .10, 1); b.inputs['Metallic'].default_value = 1; b.inputs['Roughness'].default_value = .27
    return m


# ------------------------------------------------------------------ joinery
def mesh(name, verts, faces, uvs, mat, smooth=False):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.materials.append(mat)
    u = me.uv_layers.new()
    for p, q in zip(me.polygons, uvs):
        for li, uv in zip(p.loop_indices, q): u.data[li].uv = uv
        p.use_smooth = smooth
    me.validate(); o = bpy.data.objects.new(name, me); col.objects.link(o)
    return o


def off(): return random.random(), random.random()


def board(x0, x1, z0, z1, y0, y1, mats, upright, arris=.0012):
    """a board, its face at y0 toward the passage, its grain up or across"""
    m, (a, b) = random.choice(mats), off()
    def uv(x, z): return (z + a, x + b) if upright else (x + a, z + b)
    e = arris
    v = [(x0 + e, y0, z0 + e), (x1 - e, y0, z0 + e), (x1 - e, y0, z1 - e), (x0 + e, y0, z1 - e),
         (x0, y0 + e, z0), (x1, y0 + e, z0), (x1, y0 + e, z1), (x0, y0 + e, z1), (x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)]
    f = [(0, 1, 2, 3)] + [(4 + i, 4 + (i + 1) % 4, (i + 1) % 4, i) for i in range(4)] + [(8 + i, 8 + (i + 1) % 4, 4 + (i + 1) % 4, 4 + i) for i in range(4)]
    return mesh('board', v, f, [[uv(v[i][0], v[i][2]) for i in q] for q in f], m)


def ring(x0, x1, z0, z1, y, prof, mats, open_foot=False):
    """a moulding mitred round an opening: prof, points (in from its edge, out toward the passage)"""
    P = [0]
    for (a, b), (c, d) in zip(prof, prof[1:]): P.append(P[-1] + math.hypot(c - a, d - b))
    corner = [(x0, z0, 1, 0 if open_foot else 1), (x1, z0, -1, 0 if open_foot else 1), (x1, z1, -1, -1), (x0, z1, 1, -1)]
    m = random.choice(mats)
    for s in range(4):
        if open_foot and s == 0: continue
        A_, B_ = corner[s], corner[(s + 1) % 4]
        a, b = off(); v, f, uv = [], [], []
        along = 0 if s % 2 == 0 else 1
        for (o, h), t in zip(prof, P):
            for c in (A_, B_):
                p = (c[0] + c[2] * o, y - h, c[1] + c[3] * o); v.append(p); uv.append((p[0 if along == 0 else 2] + a, t + b))
        for i in range(len(prof) - 1): f.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
        o = mesh('moulding', v, f, [[uv[i] for i in q] for q in f], m, True)
        o.modifiers.new('e', 'EDGE_SPLIT').split_angle = math.radians(38)


def run(x0, x1, z, y, prof, mats, ends=True):
    """a moulding along the wall: prof, points (up from z, out); returned against the wall at its ends"""
    m, (a, b) = random.choice(mats), off(); v, f, uv = [], [], []
    for h, o in prof:
        for x, s in ((x0, -1), (x1, 1)):
            v.append((x + (s * o if ends else 0), y - o, z + h)); uv.append((x + a, h + o + b))
    for i in range(len(prof) - 1): f.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    if ends:
        n = len(v)
        for e in (0, 1):
            k = len(v)
            for h, o in prof: v.append(((x1 + o) if e else (x0 - o), y, z + h)); uv.append((o + a, h + b))
            for i in range(len(prof) - 1): f.append((2 * i + e, 2 * i + 2 + e, k + i + 1, k + i))
    o = mesh('run', v, f, [[uv[i] for i in q] for q in f], m, True)
    o.modifiers.new('e', 'EDGE_SPLIT').split_angle = math.radians(38)


def arc(c, r, a0, a1, n=10): return [(c[0] + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), c[1] + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
# round a panel: a quarter round standing proud of the frame, a fillet, a hollow down to the field
BOLECTION = [(-.012, 0), (-.012, .005)] + arc((-.001, .005), .011, 180, 40, 12) + [(.012, .009), (.014, .009)] + arc((.030, .009), .016, 180, 270, 10) + [(.034, -.007), (.034, -.012)]
FIELD = [(.034, -.012), (.036, -.0115), (.066, -.004), (.068, -.0035), (.0685, -.001), (.071, 0)]


def panel(x0, x1, z0, z1, y, mats=FIGURED, big=True):
    """raised and fielded, in a frame whose face is at y"""
    k = 1 if big else .8
    ring(x0, x1, z0, z1, y, [(a * k, b * k) for a, b in BOLECTION], PLAIN)
    ring(x0, x1, z0, z1, y, [(a * k, b * k) for a, b in FIELD], mats)
    i = .071 * k
    board(x0 + i, x1 - i, z0 + i, z1 - i, y, y + .01, mats, z1 - z0 > (x1 - x0) * .7, arris=0)


def leaf(x0, x1, y, meet):
    """three panels one over another between its stiles and rails; meet: which side the leaves meet on"""
    S, rails = .098, [(0, .205), (.655, .755), (1.02, 1.12), (TALL - .118, TALL)]
    board(x0, x0 + S, 0, TALL, y, y + THICK, PLAIN, True); board(x1 - S, x1, 0, TALL, y, y + THICK, PLAIN, True)
    for z0, z1 in rails: board(x0 + S, x1 - S, z0, z1, y, y + THICK, PLAIN, False)
    for (_, z0), (z1, _) in zip(rails, rails[1:]): panel(x0 + S, x1 - S, z0, z1, y)


def architrave(y):
    """about the opening: a bead, two flats stepped, a moulded back band; plinth blocks at its feet"""
    p = [(0, .002), (0, .012)] + arc((-.005, .013), .005, 0, 180, 8) + [(-.011, .012), (-.055, .014), (-.056, .019)] + arc((-.060, .020), .004, 0, 180, 6) + \
        [(-.065, .020), (-.108, .022)] + arc((-.114, .034), .012, 270, 180, 6)[:0] + [(-.110, .030)] + arc((-.121, .032), .011, 0, 180, 10) + [(-.133, .026), (-.135, 0)]
    ring(-LEAF, LEAF, 0, TALL, y, p, PLAIN, open_foot=True)
    for s in (-1, 1):
        a, b = sorted((s * (LEAF - .002), s * (LEAF + .142)))
        board(a, b, 0, .235, y - .046, y, MATT, True, arris=.002)


def overdoor(y):
    """the frieze and cornice over it"""
    w, z = LEAF + .135, TALL + .135
    board(-w, w, z, z + .135, y - .018, y, PLAIN, False)
    ring(-w + .05, w - .05, z + .022, z + .113, y - .018, [(a * .6, b * .6) for a, b in BOLECTION[:-2]] + [(.034 * .6, -.002)], PLAIN)
    board(-w + .07, w - .07, z + .042, z + .093, y - .0175, y, FIGURED, False, arris=0)
    c = [(0, .018), (0, .030)] + arc((.008, .030), .008, -90, 90, 8) + [(.018, .024), (.020, .024)] + [(.020 + .034 * math.sin(t * math.pi / 16), .058 - .034 * math.cos(t * math.pi / 16)) for t in range(9)] + \
        [(.054, .066), (.074, .068), (.076, .074)] + arc((.084, .074), .008, -90, 60, 8) + [(.094, .070), (.096, 0)]
    run(-w, w, z + .135, y, c, PLAIN)


def wainscot(x0, x1, y, pap):
    """the study's own, on this side of the wall too: skirting, panels, chair rail, paper over them"""
    RAIL, SK = .85, .138
    n = max(1, round((x1 - x0) / .53)); st = .092; pw = (x1 - x0 - st * (n + 1)) / n
    board(x0, x1, SK, SK + .082, y - .014, y, PLAIN, False, arris=0); board(x0, x1, RAIL - .062, RAIL, y - .014, y, PLAIN, False)
    for i in range(n + 1): board(x0 + i * (pw + st), x0 + i * (pw + st) + st, SK + .082, RAIL - .062, y - .014, y, PLAIN, True)
    for i in range(n):
        a = x0 + st + i * (pw + st); panel(a, a + pw, SK + .082, RAIL - .062, y - .014, big=False)
    run(x0, x1, 0, y, [(0, .024), (.082, .024)] + arc((.090, .021), .008, -60, 90, 6)[::1] + [(.1, .018), (.112, .015), (.122, .011), (.124, .014), (.134, .014), (.138, 0)], PLAIN, False)
    run(x0, x1, RAIL - .03, y, [(0, .014), (.004, .024)] + arc((.013, .026), .008, -90, 90, 8) + [(.024, .020), (.030, .017), (.032, 0)], PLAIN, False)
    v = [(x0, y, RAIL), (x1, y, RAIL), (x1, y, 3), (x0, y, 3)]
    mesh('paper', v, [(0, 1, 2, 3)], [[(p[0] / .33, p[2] / .33) for p in v]], pap)


def lathe(prof, at, mat, n=64):
    """turned about an axis out of the door: prof, (out, radius)"""
    v = [(at[0] + r * math.cos(2 * math.pi * i / n), at[1] - o, at[2] + r * math.sin(2 * math.pi * i / n)) for o, r in prof for i in range(n)]
    f = [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for k in range(len(prof) - 1) for i in range(n)]
    ob = mesh('turned', v, f, [[(0, 0)] * 4 for _ in f], mat, True); ob.modifiers.new('e', 'EDGE_SPLIT').split_angle = math.radians(40)


def plate(x, z, y, w):
    """the rococo lock plate, its relief from its photograph"""
    j = json.load(open(os.path.join(A, 'iron', 'escutcheon.json'))); nx, ny = j['nx'], j['ny']; h = w / j['ratio']
    v = [(x + w * (i / nx - .5), y - .0004 - j['z'][k * (nx + 1) + i] * w, z + h * (.5 - k / ny)) for k in range(ny + 1) for i in range(nx + 1)]
    f = [(k * (nx + 1) + i, (k + 1) * (nx + 1) + i, (k + 1) * (nx + 1) + i + 1, k * (nx + 1) + i + 1) for k in range(ny) for i in range(nx)]
    m, n, l, b = principled('gilt'); t = picture(n, 'iron/escutcheon.png'); t.interpolation = 'Cubic'
    l.new(t.outputs['Color'], b.inputs['Base Color']); l.new(t.outputs['Alpha'], b.inputs['Alpha'])
    b.inputs['Metallic'].default_value = .55; b.inputs['Roughness'].default_value = .36
    mesh('plate', v, f, [[((q % (nx + 1)) / nx, 1 - (q // (nx + 1)) / ny) for q in p] for p in f], m, True)


# a pair by Bernardo Bellotto, Schönbrunn from its court and from its garden (1759-61, Kunsthistorisches Museum, GG 1666 and 1667;
# public domain, via Wikimedia Commons), in the study's own carved frames (web/frame.js draws their shape)
SRC = os.environ.get('SRC') or os.path.join(tempfile.gettempdir(), 'study-door')
CANVAS = (.92, .52)


def hung(file, x, z):
    path = os.path.join(SRC, file.replace(' ', '_'))
    if not os.path.exists(path):
        os.makedirs(SRC, exist_ok=True)
        q = urllib.request.Request('https://commons.wikimedia.org/wiki/Special:FilePath/' + urllib.parse.quote(file) + '?width=1920', headers={'User-Agent': 'study-assets-fetch/1.0'})
        open(path, 'wb').write(urllib.request.urlopen(q, timeout=60).read())
    js = """import fs from 'node:fs'; const [root, w, h] = process.argv.slice(1);
globalThis.fetch = async (p) => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(root + '/web/' + p)) });
const F = await import('file://' + root + '/web/frame.js'); await F.frameReady; const g = F.frameGeo(+w, +h);
console.log(JSON.stringify({ p: [...g.attributes.position.array], t: [...g.attributes.uv.array], i: [...g.index.array] }));"""
    w, h = CANVAS
    g = json.loads(subprocess.run(['node', '--input-type=module', '-e', js, ROOT, str(w * 1000), str(h * 1000)], capture_output=True, text=True, check=True).stdout)
    v = [(x + g['p'][k] / 1000, g['p'][k + 1] / 1000 - .004, z + g['p'][k + 2] / 1000) for k in range(0, len(g['p']), 3)]
    f = [tuple(g['i'][k:k + 3]) for k in range(0, len(g['i']), 3)]
    m, n, l, b = principled('frame'); t = picture(n, 'iron/frame.webp')
    x_ = n.new('ShaderNodeMix'); x_.data_type = 'RGBA'; x_.blend_type = 'MULTIPLY'; x_.inputs['Factor'].default_value = 1; x_.inputs['B'].default_value = (.66, .60, .52, 1)
    l.new(t.outputs['Color'], x_.inputs['A']); l.new(x_.outputs['Result'], b.inputs['Base Color'])
    q = picture(n, 'iron/frame_n.jpg', True); nm = n.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = .8
    l.new(q.outputs['Color'], nm.inputs['Color']); l.new(nm.outputs['Normal'], b.inputs['Normal'])
    b.inputs['Metallic'].default_value = .45; b.inputs['Roughness'].default_value = .42
    mesh('frame', v, f, [[(g['t'][2 * k], 1 - g['t'][2 * k + 1]) for k in p] for p in f], m, True)
    m, n, l, b = principled('canvas'); t = n.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(path); l.new(t.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = .5; b.inputs['Specular IOR Level'].default_value = .25
    W_, H_ = t.image.size; k = (W_ / H_) / (w / h); u, c = (.988 / k, .988) if k > 1 else (.988, .988 * k)   # (its middle, clear of the photograph's rim)
    mesh('canvas', [(x + a * w / 2, -.012, z + e * h / 2) for a, e in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0, 1, 2, 3)],
         [[(.5 + a * u / 2, .5 + e * c / 2) for a, e in ((-1, -1), (1, -1), (1, 1), (-1, 1))]], m)


hung('Canaletto (I) 059.jpg', -1.53, 1.65); hung('Canaletto (I) 059b.jpg', 1.53, 1.65)
pap, gilt = paper(), bronze()
leaf(-LEAF + .002, -.0012, SET, 1); leaf(.0012, LEAF - .002, SET, -1)
# the bead over their joint
v0 = arc((0, 0), .0085, 180, 360, 10)
bx = [(-.011, 0), (-.011, -.004)] + [(a, b - .004) for a, b in v0] + [(.011, -.004), (.011, 0)]
mesh('astragal', [(a, SET + b, z) for z in (.004, TALL - .004) for a, b in bx], [(i, i + 1, i + 1 + len(bx), i + len(bx)) for i in range(len(bx) - 1)],
     [[(0, i / 90), (0, (i + 1) / 90), (2.1, (i + 1) / 90), (2.1, i / 90)] for i in range(len(bx) - 1)], PLAIN[0], True)
# the reveal
for s in (-1, 1):
    a, b = off(); X = s * LEAF; v = [(X, 0, 0), (X, WALL, 0), (X, WALL, TALL), (X, 0, TALL)]
    mesh('jamb', v, [(0, 1, 2, 3)], [[(p[2] + a, p[1] + b) for p in v]], PLAIN[1])
v = [(-LEAF, 0, TALL), (LEAF, 0, TALL), (LEAF, WALL, TALL), (-LEAF, WALL, TALL)]; mesh('head', v, [(0, 1, 2, 3)], [[(p[0], p[1]) for p in v]], PLAIN[1])
architrave(0); overdoor(0)
out = LEAF + .135
for s in (-1, 1):
    a, b = sorted((s * out, s * 4.6)); wainscot(a, b, 0, pap)
v = [(-out, 0, TALL + .1), (out, 0, TALL + .1), (out, 0, 3), (-out, 0, 3)]; mesh('paper', v, [(0, 1, 2, 3)], [[(p[0] / .33, p[2] / .33) for p in v]], pap)
for s in (-1, 1):
    plate(s * .053, 1.205, SET, .092)
    lathe([(0, .0235), (.003, .0235), (.0045, .021), (.006, .015), (.008, .0125), (.020, .0095), (.030, .0098), (.034, .0135), (.0355, .0165)] +
          [(.0355 + .0215 * (1 - math.cos(t)), .0165 + .0112 * math.sin(t)) for t in [math.pi * i / 16 for i in range(1, 9)]] +
          [(.057 + .0125 * math.sin(t), .0277 * math.cos(t) ** .8) for t in [math.pi / 2 * i / 12 for i in range(1, 12)]] + [(.0695, .0001)], (s * .053, SET, 1.068), gilt)
# hinges: three pairs of turned knuckles a side
for s in (-1, 1):
    for z in (.30, 1.07, 1.86):
        for r, h, dz in ((.0065, .10, 0), (.0085, .006, .053), (.0085, .006, -.053), (.0085, .005, 0)):
            bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, location=(s * (LEAF - .004), SET - .003, z + dz), vertices=32)
            bpy.context.object.data.materials.append(gilt); bpy.ops.object.shade_smooth_by_angle()
# the floor: strips of oak across one's way
m, n, l, b = principled('floor'); d = picture(n, 'pbr/walnut/diff.jpg'); mix = n.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
mix.inputs['Factor'].default_value = 1; mix.inputs['B'].default_value = (.62, .57, .53, 1); l.new(d.outputs['Color'], mix.inputs['A']); l.new(mix.outputs['Result'], b.inputs['Base Color'])
b.inputs['Roughness'].default_value = .33; b.inputs['Coat Weight'].default_value = .3
for k in range(12):
    x = -5
    while x < 5:
        w = random.uniform(.7, 1.3); a, c = off(); y = WALL - k * .09
        v = [(x + .0008, y - .0892, 0), (x + w - .0008, y - .0892, 0), (x + w - .0008, y, 0), (x + .0008, y, 0)]
        mesh('strip', v, [(0, 1, 2, 3)], [[(p[0] + a, p[1] + c) for p in v]], m); x += w

# ------------------------------------------------------------------ light: lamps on the passage's walls, out of sight, and what they leave about it
def lamp(at, to, size, watts, colour):
    d = bpy.data.lights.new('lamp', 'AREA'); d.shape = 'DISK'; d.size = size; d.energy = watts; d.color = colour
    o = bpy.data.objects.new('lamp', d); o.location = at; col.objects.link(o)
    import mathutils
    o.rotation_euler = (mathutils.Vector(to) - mathutils.Vector(at)).to_track_quat('-Z', 'Y').to_euler()


WARM = (1, .80, .60)
lamp((-1.5, -1.9, 2.75), (0, .1, 1.05), .22, 84, WARM)
lamp((2.3, -2.2, 2.7), (.4, .1, 1.0), .3, 40, WARM)
lamp((0, -3.4, 2.9), (0, 0, 1.0), 2.2, 24, (1, .84, .68))
w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.05, .042, .034, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .9

cam = bpy.data.cameras.new('eye'); co = bpy.data.objects.new('eye', cam); col.objects.link(co); scene.camera = co
co.location = EYE; co.rotation_euler = (math.pi / 2, 0, 0)
tall = SEEN[1] - SEEN[0]; W = round(H * ASPECT / 2) * 2
cam.sensor_fit = 'HORIZONTAL'; cam.sensor_width = 36; cam.lens = 36 * -EYE[1] / (tall * ASPECT)
cam.shift_y = ((SEEN[0] + SEEN[1]) / 2 - EYE[2]) / (tall * ASPECT)
r = scene.render; r.resolution_x, r.resolution_y, r.resolution_percentage = W, H, 100
r.engine = 'CYCLES'; scene.cycles.samples = SAMPLES; scene.cycles.use_denoising = True; scene.cycles.sample_clamp_indirect = 4
try:
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices()
    for d in p.devices: d.use = d.type == 'METAL'
    scene.cycles.device = 'GPU'
except Exception as e: print('gpu', e)
scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Medium High Contrast'; scene.view_settings.exposure = -.22
out_dir = os.environ.get('OUT') or os.path.join(A, 'door'); os.makedirs(out_dir, exist_ok=True)
r.image_settings.file_format = 'WEBP'; r.image_settings.quality = 86; r.filepath = os.path.join(out_dir, 'door.webp')
bpy.ops.render.render(write_still=True)
# (its two ends gone into the dark the page has beyond them, index.html: a window wider than the picture shows no edge)
import numpy as np
im = bpy.data.images.load(r.filepath); px = np.empty(W * H * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(H, W, 4)
t = np.clip(np.minimum(np.arange(W), np.arange(W)[::-1]) / (.09 * W), 0, 1); t = (t * t * (3 - 2 * t))[None, :, None]
px[..., :3] = np.array([0x1d, 0x14, 0x0c], np.float32) / 255 * (1 - t) + px[..., :3] * t
im.pixels.foreach_set(px.ravel()); im.save(filepath=r.filepath, quality=86)
json.dump({'leaf': LEAF * 1000, 'tall': TALL * 1000, 'set': SET * 1000, 'thick': THICK * 1000, 'wall': WALL * 1000,
           'eye': [EYE[1] * 1000, EYE[2] * 1000], 'seen': [SEEN[0] * 1000, SEEN[1] * 1000], 'aspect': ASPECT}, open(os.path.join(out_dir, 'door.json'), 'w'))
