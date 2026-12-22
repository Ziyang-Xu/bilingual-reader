"""
The conure's textures (refine_conure.py --paint DIR; numpy and Pillow): the body's colours, the colour
each feather takes where it grows, the feathers' own detail, the tail, the bill and the eyes.
"""
import json
import math
import os

import numpy as np
from PIL import Image, ImageFilter



def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise2(shape, cells, seed):
    """smooth value noise (-1..1) of cells (down, across) over an image of shape"""
    rng = np.random.default_rng(seed)
    g = rng.uniform(-1, 1, (cells[0] + 2, cells[1] + 2)).astype(np.float32)
    y = np.linspace(0, cells[0], shape[0], endpoint=False)
    x = np.linspace(0, cells[1], shape[1], endpoint=False)
    yi, xi = y.astype(int), x.astype(int)
    fy, fx = y - yi, x - xi
    fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    a = g[np.ix_(yi, xi)] * (1 - fx) + g[np.ix_(yi, xi + 1)] * fx
    b = g[np.ix_(yi + 1, xi)] * (1 - fx) + g[np.ix_(yi + 1, xi + 1)] * fx
    return a * (1 - fy[:, None]) + b * fy[:, None]


def dilate(img, mask, steps):
    img = img.copy()
    m = mask.copy()
    for _ in range(steps):
        grown = np.zeros_like(img)
        count = np.zeros(m.shape, np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            sm = np.roll(np.roll(m, dy, 0), dx, 1)
            si = np.roll(np.roll(img, dy, 0), dx, 1)
            grown += si * sm[..., None]
            count += sm
        new = (~m) & (count > 0)
        img[new] = grown[new] / count[new][:, None]
        m |= new
    return img


def save(arr, path, size=None, quality=92, flip=False):
    if flip:
        arr = arr[::-1]
    im = Image.fromarray((np.clip(arr, 0, 1) * 255 + .5).astype(np.uint8))
    if size and im.size != size:
        im = im.resize(size, Image.LANCZOS)
    if path.endswith('.png'):
        im.save(path, optimize=True)
    else:
        im.save(path, quality=quality)


def normals_from(height, strength):
    """a tangent-space normal map from heights (rows run down the picture; green up, as OpenGL's)"""
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * .5
    gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * .5
    nx, ny, nz = -gx * strength, gy * strength, np.ones_like(height)
    inv = 1 / np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack([nx * inv, ny * inv, nz * inv], -1) * .5 + .5


# ------------------------------------------------------------------ the body

def scales(P, size=1.15, seed=23):
    """cells of a bare foot's skin over points P (mm): how near each is to the edge of its scale (0..1)
    and a shade of its own"""
    rng = np.random.default_rng(seed)
    jitter = rng.uniform(0, 1, (61, 61, 61, 3))
    shade = rng.uniform(-1, 1, (61, 61, 61))
    q = P / size
    base = np.floor(q).astype(int)
    f1 = np.full(len(P), 9.0)
    f2 = np.full(len(P), 9.0)
    own = np.zeros(len(P))
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = base + (dx, dy, dz)
                i = tuple((c % 61).T)
                d = np.linalg.norm(c + jitter[i] - q, axis=1)
                nearer = d < f1
                f2 = np.where(nearer, f1, np.minimum(f2, d))
                own = np.where(nearer, shade[i], own)
                f1 = np.where(nearer, d, f1)
    return 1 - smooth(.02, .22, f2 - f1), own


def body(out, head_tone):
    maps = np.load(os.path.join(out, '_maps.npz'))
    pos, nrm, mask, what = maps['pos'], maps['nrm'], maps['mask'], maps['kind']   # (rows from v = 0: the bottom)
    N = pos.shape[0]
    eyes = json.load(open(os.path.join(out, '_eyes.json')))
    diff = np.asarray(Image.open(os.path.join(out, '_raw_diff.png')).convert('RGB').resize((N, N), Image.LANCZOS), np.float32)[::-1] / 255.0
    idx = np.nonzero(mask)
    P = pos[idx].astype(np.float64)
    Nn = nrm[idx].astype(np.float64)
    Nn /= np.linalg.norm(Nn, axis=1, keepdims=True) + 1e-9
    C = diff[idx].copy().astype(np.float64)
    K = what[idx]
    lum = C @ np.array([.299, .587, .114])
    r, g, b = C[:, 0], C[:, 1], C[:, 2]
    foot, bill, perch = K == 1, K == 2, K == 3
    # how near each eye (its ball, then the bare skin about it)
    near_eye = np.full(len(P), 99.0)
    for c, n in eyes:
        near_eye = np.minimum(near_eye, np.where((Nn @ np.array(n)) > .2, np.linalg.norm(P - np.array(c), axis=1), 99.0))
    ball = 1 - smooth(2.2, 2.8, near_eye)
    ring = (1 - smooth(4.0, 5.0, near_eye)) * (1 - ball)
    tail = (r > g * 1.45) & (P[:, 2] < 130) & ~foot

    # the head toned (khaki grey: as the one remembered), not the bill nor the eyes
    if head_tone == 'khaki':
        w = np.clip((P[:, 2] - 196) / 10, 0, 1)
        w *= np.clip(1.0 - (g - b) * 2.2, .3, 1.0)           # (keeping the cheek's own colour)
        w *= (~bill) * (1 - ball) * (1 - ring)
        grey = lum[:, None] * np.array([1.015, .975, .875]) * 1.05
        C = C * (1 - .55 * w[:, None]) + grey * (.55 * w[:, None])
    C[tail] *= np.array([.92, .80, .80])
    # (the scan's own deep shadows lifted: the new light makes its own)
    lm = C @ np.array([.299, .587, .114])
    lift = np.where((near_eye > 5.0) & ~bill, smooth(0, 1, np.clip((.30 - lm) / .30, 0, 1)), 0)[:, None]
    C = C * (1 - lift * .55) + np.array([.36, .32, .20]) * (lift * .55)
    # a little livelier, as a living bird's
    grey = (C @ np.array([.299, .587, .114]))[:, None]
    C = np.clip(grey + (C - grey) * 1.10, 0, 1) * 1.02
    # the eyes deep and dark (their own glint kept), the bill a warm horn
    lm = C @ np.array([.299, .587, .114])
    C = np.where(((ball > .5) & (lm < .45))[:, None], C * .62, C)
    horn = lm[:, None] * np.array([1.10, .98, .86])
    C = np.where(bill[:, None], C * .55 + horn * .45, C)
    # the bare skin round each eye: broad and white, as this bird's is, finely granular
    white = smooth(2.3, 2.75, near_eye) * (1 - smooth(3.9, 4.8, near_eye))
    on = white > .01
    edge_, own_ = scales(P[on], size=.42, seed=31)
    skin_white = np.array([.93, .90, .85]) * (1 - .10 * edge_ + .035 * own_)[:, None]
    C[on] = C[on] * (1 - .86 * white[on][:, None]) + skin_white * (.86 * white[on][:, None])
    # the feet: a greyer pink, in scales
    edge, own = scales(P[foot])
    fl = (C[foot] @ np.array([.299, .587, .114]))[:, None]
    skin = fl * np.array([1.13, .93, .85])
    skin = C[foot] * .22 + skin * .78
    skin *= (.80 - .22 * edge + .07 * own)[:, None]
    C[foot] = np.clip(skin, 0, 1)

    img = np.zeros((N, N, 3), np.float32)
    img[idx] = np.clip(C, 0, 1)
    img = dilate(img, mask, 10)
    # the colour each feather takes where it grows (smooth, so that no two neighbours jar)
    soft = Image.fromarray((np.clip(img[::-1], 0, 1) * 255 + .5).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).filter(ImageFilter.GaussianBlur(2.2))
    soft.save(os.path.join(out, 'conure_plume_col.jpg'), quality=92)

    # the body: fine barbs and soft mottling, seen only between feathers
    def spread(values, fill):
        a = np.full((N, N), fill, np.float32)
        a[idx] = values
        return dilate(a[..., None], mask, 6)[..., 0]

    smooth_skin = np.maximum.reduce([bill.astype(float), perch.astype(float), foot.astype(float), ball, ring])
    quiet = spread(1 - smooth_skin, 1.0)
    mott = (noise2((N, N), (190, 190), 4) * .06 + noise2((N, N), (620, 620), 5) * .05) * quiet
    under = img * (1 + mott[..., None]) * (1 - .05 * quiet)[..., None]
    save(under, os.path.join(out, 'conure_real_diff.jpg'), flip=True)
    # relief: barbs on the plumage, raised scales on the feet, furrows on the bark
    height = (noise2((N, N), (300, 300), 8) * .5 + noise2((N, N), (900, 900), 9) * .3) * quiet
    bark = spread(perch.astype(float), 0.0)
    height += bark * (noise2((N, N), (70, 340), 12) * 1.4 + noise2((N, N), (420, 420), 13) * .5)
    bumps = np.zeros(len(P))
    bumps[foot] = (1 - edge) * 1.7
    height += spread(bumps, 0.0)
    save(normals_from(height[::-1], 1.2), os.path.join(out, 'conure_real_nor.jpg'), size=(1024, 1024), quality=90)
    # how each part takes the light: eyes like glass, bill like horn, feet leathery, the rest matte
    rough = np.full(len(P), .86)
    rough[perch] = .95
    rough[foot] = .55
    rough[bill] = .34
    rough = rough * (1 - ring) + .55 * ring
    rough = rough * (1 - ball) + .07 * ball
    arm = np.zeros((N, N, 3), np.float32)
    arm[..., 0] = 1
    arm[..., 1] = spread(rough, .86)
    save(arm, os.path.join(out, 'conure_real_arm.jpg'), size=(1024, 1024), flip=True, quality=90)


# ------------------------------------------------------------------ the feathers' own detail

def atlas(out):
    """four feathers side by side (root at the top): R shade (half = 1), G the pale margin,
    B the dark bar near the tip, A their outline, frayed"""
    W, H = 128, 256
    sheet = np.zeros((H, W * 4, 4), np.float32)
    x = (np.arange(W) + .5) / W
    y = (np.arange(H) + .5) / H
    X, Y = np.meshgrid(x, y)
    a = np.abs(X - .5)
    side = np.where(X < .5, 0, 1)
    for k in range(4):
        rng = np.random.default_rng(20 + k)
        if k in (0, 1):
            hw = .47 * (.55 + .45 * smooth(0, .28, Y))
            hw = np.where(Y > .64, .47 * np.sqrt(np.clip(1 - np.clip((Y - .64) / .36, 0, 1) ** (2.1 if k == 0 else 1.7), 0, 1)), hw)
            fray, nb = .088, 34
        elif k == 2:
            hw = .45 * (.38 + .62 * smooth(0, .36, Y)) * (1 - smooth(.8, 1.0, Y) * .75)
            fray, nb = .11, 26
        else:
            hw = .46 * (.70 + .30 * smooth(0, .2, Y)) * (1 - np.clip(smooth(.60, 1.0, Y), 0, 1) ** 1.3 * .94)
            fray, nb = .016, 64
        phase = (Y - a * (.95 if k != 3 else 1.5)) * nb
        bid = np.floor(phase).astype(int) % 97
        offs = rng.uniform(-1, 1, (2, 97))
        off = offs[side, bid]
        edge = hw + fray * off
        alpha = np.clip((edge - a) / (.05 if k != 3 else .02) + .5, 0, 1)
        if k in (0, 1):
            gap = (offs[side, (bid * 7 + 3) % 97] > .83) & (Y > .74) & (a > hw * .45)
            alpha = np.where(gap & (np.abs((phase % 1) - .5) < .22), alpha * .15, alpha)
        if k == 2:
            wisp = (np.abs((phase % 1) - .5) < .27)
            alpha = np.where(wisp & (a > hw * .38), alpha * .16, alpha)
        alpha *= smooth(0.0, .04, Y)
        shade = .84 + .2 * smooth(0, .75, Y)
        jit = offs[side, (bid * 3) % 97]
        shade *= 1 + (.075 if k != 3 else .055) * np.sin(phase * 2 * math.pi) + .035 * jit
        shaft = np.exp(-(a / (.016 if k != 3 else .024)) ** 2) * (1 - smooth(.72, .92, Y))
        shade *= 1 + shaft * ((-.20) if k != 3 else .09)
        if k == 3:                                           # (the vanes uneven: one edge in shadow)
            shade *= 1 - .22 * smooth(.55, 1.0, np.clip(a / (hw + 1e-5), 0, 1)) * (X < .5) - .05 * (X < .5)
        rel = np.clip(a / (hw + 1e-5), 0, 1.4)
        shade *= 1 - .04 * smooth(.7, 1.0, rel) * (1 - smooth(.5, .8, Y))
        margin = np.maximum(smooth(.55, .9, rel) * smooth(.30, .62, Y), smooth(.80, .96, Y) * .85)
        bar = np.exp(-((Y - .66 - .10 * rel ** 2) / .062) ** 2) * (1 - smooth(.7, .95, rel))
        cell = sheet[:, k * W:(k + 1) * W]
        cell[..., 0] = np.clip(shade * .5, 0, 1)
        cell[..., 1] = margin
        cell[..., 2] = bar
        cell[..., 3] = alpha
    Image.fromarray((np.clip(sheet, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA').save(os.path.join(out, 'conure_feather.png'), optimize=True)


def tail(out):
    """the tail feathers' colour (root at the top): brick red, darkening to the tips, a pale shaft"""
    W, H = 128, 1024
    x = (np.arange(W) + .5) / W
    y = (np.arange(H) + .5) / H
    X, Y = np.meshgrid(x, y)
    a = np.abs(X - .5)
    stops = [(0, (.40, .28, .18)), (.10, (.50, .21, .15)), (.45, (.54, .18, .15)), (.75, (.43, .14, .13)), (1, (.27, .11, .12))]
    col = np.stack([np.interp(Y, [s for s, _ in stops], [c[i] for _, c in stops]) for i in range(3)], -1)
    col *= (1 + noise2((H, W), (60, 14), 31) * .06 + noise2((H, W), (300, 30), 32) * .04)[..., None]
    col = col * (1 - .22 * smooth(.28, .48, a))[..., None]
    shaft = (np.exp(-(a / .018) ** 2) * (1 - smooth(.55, .95, Y)) * .6)[..., None]
    col = col * (1 - shaft) + np.array([.70, .50, .34]) * shaft
    save(col, os.path.join(out, 'conure_tail.jpg'))


# ------------------------------------------------------------------ the bill and eyes

def paint(out, head_tone):
    body(out, head_tone)
    atlas(out)
    tail(out)
    print('PAINTED')
