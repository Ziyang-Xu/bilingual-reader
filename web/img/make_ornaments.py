# Gilt ornament for the reader, in the manner of Austrian Baroque Bandlwerk: flat straps with raised
# edges that run straight, break at angles, curl into volutes and pass over and under one another;
# shells, acanthus, bell husks and pearls — after the stucco of the Upper Belvedere and the carving of
# the Prunksaal and the abbey libraries at Melk and Admont. Nothing is traced or copied: each piece is
# drawn here from curves, built up as a height field, and lit as water-gilt relief from the top left
# (as the rest of the interface is lit).
#
#   python3 web/img/make_ornaments.py       (needs numpy and Pillow; writes the PNGs beside itself)
import math
import os
import re

import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
SS, OUT = 9, 3                                   # samples, and written pixels, to a design unit


# ------------------------------------------------------------------ lines
def path(d, step=.25):
    """absolute M, L, Q and C commands as points about `step` apart"""
    tok = re.findall(r'[MLQC]|-?\d+(?:\.\d+)?', d)
    pts, i, cmd, cur = [], 0, None, None
    while i < len(tok):
        if tok[i] in 'MLQC':
            cmd, i = tok[i], i + 1
        n = {'M': 1, 'L': 1, 'Q': 2, 'C': 3}[cmd]
        ctrl = [np.array((float(tok[i + 2 * k]), float(tok[i + 2 * k + 1]))) for k in range(n)]
        i += 2 * n
        if cmd == 'M':
            cur, cmd = ctrl[0], 'L'
            pts.append(cur)
            continue
        poly = [cur] + ctrl
        length = sum(np.linalg.norm(b - a) for a, b in zip(poly, poly[1:]))
        for t in np.linspace(0, 1, max(2, int(length / step) + 1))[1:]:
            q = poly
            while len(q) > 1:
                q = [(1 - t) * a + t * b for a, b in zip(q, q[1:])]
            pts.append(q[0])
        cur = ctrl[-1]
    return np.array(pts)


def curl(pts, r0, r1, turns, side, step=.2):
    """pts carried on into a volute, bending ever tighter from radius r0 to r1; side +1 turns clockwise
    as seen on the page, -1 the other way"""
    x, y = pts[-1]
    dx, dy = pts[-1] - pts[max(0, len(pts) - 5)]
    th = math.atan2(dy, dx)
    k0, k1 = 1 / r0, 1 / r1
    length = 2 * turns * 2 * math.pi / (k0 + k1)
    n = max(2, int(length / step))
    out = []
    for i in range(n):
        th += side * (k0 + (k1 - k0) * (i + .5) / n) * length / n
        x, y = x + math.cos(th) * length / n, y + math.sin(th) * length / n
        out.append((x, y))
    return np.vstack([pts, out])


def pt(x, y):
    return np.array((x, y), float)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------ the relief
class Relief:
    def __init__(self, w, h, wrap=False):
        self.w, self.h, self.wrap = w, h, wrap
        shape = (h * SS, w * SS)
        self.H = np.zeros(shape, np.float32)             # height, design units
        self.A = np.zeros(shape, bool)                   # covered
        self.R = np.full(shape, .3, np.float32)          # how matte
        self.T = np.zeros(shape, np.uint8)               # 0 gold, 1 garnet

    def offsets(self):
        return (-self.w, 0, self.w) if self.wrap else (0,)

    def window(self, lo, hi, reach):
        x0 = max(0, int((lo[0] - reach) * SS))
        x1 = min(self.w * SS, int((hi[0] + reach) * SS) + 2)
        y0 = max(0, int((lo[1] - reach) * SS))
        y1 = min(self.h * SS, int((hi[1] + reach) * SS) + 2)
        if x1 <= x0 or y1 <= y0:
            return None
        return slice(y0, y1), slice(x0, x1)

    def grid(self, win):
        ys = (np.arange(win[0].start, win[0].stop) + .5) / SS
        xs = (np.arange(win[1].start, win[1].stop) + .5) / SS
        return np.meshgrid(xs, ys)

    def field(self, pts, reach):
        """near a line: the distance to it and how far along it (0..1) the nearest point lies"""
        win = self.window(pts.min(0), pts.max(0), reach)
        if win is None:
            return None
        D = np.full((win[0].stop - win[0].start, win[1].stop - win[1].start), 1e9, np.float32)
        T = np.zeros_like(D)
        seg = np.diff(pts, axis=0)
        lens = np.hypot(seg[:, 0], seg[:, 1])
        cum = np.concatenate([[0], np.cumsum(lens)])
        total = max(cum[-1], 1e-6)
        for k in range(len(seg)):
            a, v = pts[k], seg[k]
            l2 = max(float(v @ v), 1e-12)
            sub = self.window(np.minimum(a, a + v), np.maximum(a, a + v), reach)
            if sub is None:
                continue
            X, Y = self.grid(sub)
            t = np.clip(((X - a[0]) * v[0] + (Y - a[1]) * v[1]) / l2, 0, 1)
            d = np.hypot(X - a[0] - t * v[0], Y - a[1] - t * v[1]).astype(np.float32)
            loc = (slice(sub[0].start - win[0].start, sub[0].stop - win[0].start),
                   slice(sub[1].start - win[1].start, sub[1].stop - win[1].start))
            near = d < D[loc]
            D[loc] = np.where(near, d, D[loc])
            T[loc] = np.where(near, (cum[k] + t * lens[k]) / total, T[loc])
        return win, D, T, total

    def put(self, win, mask, height, rough, tint=0):
        top = mask & (height >= self.H[win])
        self.H[win] = np.where(top, height, self.H[win])
        self.R[win] = np.where(top, rough, self.R[win])
        self.T[win] = np.where(top, tint, self.T[win])
        self.A[win] |= mask

    # -------------------------------------------------------------- the pieces
    def strap(self, pts, width, z=0.0, rise=1.0, rough=.22, taper=(1, 1, 1), lifts=()):
        """a flat band, a fillet raised along each edge (a thin one a round rod); taper: its width at the
        start, middle and end, times `width`; lifts: (x, y, r) where it rides over another"""
        for off in self.offsets():
            P = pts + (off, 0)
            got = self.field(P, width / 2 * max(taper) + .2)
            if not got:
                continue
            win, D, T, _ = got
            hw = width / 2 * np.interp(T, (0, .5, 1), taper)
            m = D <= hw
            u = np.clip(D / np.maximum(hw, 1e-3), 0, 1)
            if width >= 2.4:
                fil = np.exp(-((u - .66) / .17) ** 2)
                h = rise * np.sqrt(np.clip(1 - u ** 6, 0, 1)) * (.5 + .66 * fil)
                r = rough + .38 * (1 - fil)
            else:
                h = rise * np.sqrt(np.clip(1 - u * u, 0, 1))
                r = np.full_like(h, rough)
            X, Y = self.grid(win)
            for (x, y, rad) in lifts:
                h = h + 1.35 * smooth(rad, rad * .4, np.hypot(X - x - off, Y - y))
            self.put(win, m, z + h, r)

    def leaf(self, pts, width, z=.25, rise=1.25, lobes=0, rough=.34, veins=True, tint=0):
        """a leaf along `pts` from stalk to point: widest before the middle, scalloped into `lobes`, a
        furrowed midrib and veins running up to the edge"""
        for off in self.offsets():
            got = self.field(pts + (off, 0), width / 2 + .2)
            if not got:
                continue
            win, D, T, total = got
            env = np.clip(np.sin(math.pi * (.07 + .93 * T)), 0, 1) ** .72
            lobe = .66 + .34 * np.abs(np.sin(math.pi * lobes * T + .35)) ** .42 if lobes else 1
            hw = width / 2 * env * lobe
            m = (D <= hw) & (hw > .08)
            u = np.clip(D / np.maximum(hw, 1e-3), 0, 1)
            h = rise * (.3 + .7 * np.sqrt(np.clip(1 - u * u, 0, 1))) * (.45 + .55 * env) * np.sqrt(np.clip(1 - u ** 8, 0, 1))
            h = h - rise * .42 * np.exp(-(D / (width * .05 + .12)) ** 2) * smooth(.95, .7, T)
            if veins and width > 4:
                phase = np.mod((T * total - D * 1.15) / max(1.8, width * .3), 1)
                h = h - rise * .2 * np.exp(-((phase - .5) / .13) ** 2) * smooth(.1, .3, u) * smooth(1, .75, u)
            self.put(win, m, z + h, rough, tint)

    def acanthus(self, spine, size, sides=(1,), n=3, z=.2, roll=True):
        """a carved acanthus along `spine`: deep-cut lobes lapping one over the next toward the tip, on
        one side of the stalk or both (sides: +1 / -1, as in curl), the tip rolled over"""
        seg = np.diff(spine, axis=0)
        cum = np.concatenate([[0], np.cumsum(np.hypot(seg[:, 0], seg[:, 1]))])

        def at(s):
            i = min(len(seg) - 1, max(0, int(np.searchsorted(cum, s)) - 1))
            t = seg[i] / max(np.hypot(*seg[i]), 1e-9)
            return spine[i] + t * (s - cum[i]), t

        # the web of the leaf under the lobes, to the lobed side or sides of the stalk
        for side in sides:
            pts = [p + side * np.array((-t[1], t[0])) * size * .24 * math.sin(math.pi * (.12 + .8 * s / cum[-1]))
                   for s in np.linspace(0, cum[-1] * .92, 24) for p, t in [at(s)]]
            self.leaf(np.array(pts), size * .7, z=z - .2, rise=.7, lobes=n, veins=False)
        for i in reversed(range(n)):                       # (the nearer the stalk, the further forward)
            f = (i + .1) / (n + .1)
            P, t = at(f * cum[-1])
            for side in sides:
                nrm = side * np.array((-t[1], t[0]))
                L = size * (1.0 - .42 * f)
                end = P + L * (t * .82 + nrm * .6)
                mid = P + L * (t * .12 + nrm * .62)
                lobe = path('M %.3f %.3f Q %.3f %.3f %.3f %.3f' % (*P, *mid, *end))
                self.leaf(lobe, L * .74, z=z + .2 * (n - 1 - i), rise=1.05, lobes=2, veins=False)
        self.leaf(spine[:max(2, int(len(spine) * .9))], size * .34, z=z + .2 * n, rise=1.1, veins=False)
        if roll:
            tip = curl(spine, size * .27, size * .11, .72, sides[0])[len(spine) - 4:]
            self.strap(tip, min(2.3, size * .27), z=z + .22 * n + .1, taper=(1.15, 1, .7))
            self.pearl(tip[-1], size * .1, z=z + .22 * n + .35)

    def rib(self, a, b, wide, z, rise, rough=.28, groove=True):
        """one rib of a shell or petal: narrow at `a`, swelling to a round end at `b`"""
        for off in self.offsets():
            P = np.array([a + (off, 0), b + (off, 0)])
            got = self.field(P, wide / 2 + .2)
            if not got:
                continue
            win, D, T, _ = got
            hw = wide / 2 * (.16 + .84 * T ** .9)
            m = D <= hw
            u = np.clip(D / np.maximum(hw, 1e-3), 0, 1)
            h = rise * np.sqrt(np.clip(1 - u * u, 0, 1)) * (.55 + .45 * T)
            if groove:
                h = h - rise * .2 * np.exp(-(D / (wide * .08)) ** 2) * smooth(.3, .55, T)
            self.put(win, m, z + h, rough)

    def shell(self, c, R, toward, spread, n, z=.2, rise=1.35, wide=None):
        """ribs fanning from c toward `toward` (radians on the page) over `spread`, the middle ones
        longest and highest"""
        mid = (n - 1) / 2
        for k in sorted(range(n), key=lambda k: -abs(k - mid)):
            f = (k - mid) / mid
            a = toward + f * spread / 2
            L = R * (1 - .15 * f * f)
            tip = c + L * pt(math.cos(a), math.sin(a))
            self.rib(c, tip, wide or R * spread / n * 1.18, z + .45 * (1 - abs(f)), rise)

    def pearl(self, c, r, z=.4, rough=.1, tint=0, flat=1.0):
        for off in self.offsets():
            q = c + (off, 0)
            win = self.window(q, q, r + .2)
            if win is None:
                continue
            X, Y = self.grid(win)
            d = np.hypot(X - q[0], Y - q[1])
            self.put(win, d <= r, z + flat * np.sqrt(np.clip(r * r - d * d, 0, None)), rough, tint)

    def husk(self, base, tip, z=.35):
        """a bell flower hanging from `base` to `tip`: three pointed petals out of a bead"""
        v = tip - base
        L = float(np.hypot(*v))
        ang = math.atan2(v[1], v[0])
        for da, k, lift in ((-.56, .78, 0), (.56, .78, 0), (0, 1.0, .3)):
            end = base + L * k * pt(math.cos(ang + da), math.sin(ang + da))
            mid = base + L * k * .5 * pt(math.cos(ang + da * .55), math.sin(ang + da * .55))
            self.leaf(path('M %.3f %.3f Q %.3f %.3f %.3f %.3f' % (*base, *mid, *end)), L * .46,
                      z=z + lift, rise=1.0, veins=False)
        self.pearl(base, max(.7, L * .17), z=z + .45)

    def rosette(self, c, r, n=8, z=.35, turn=0.0):
        for k in range(n):
            a = turn + 2 * math.pi * k / n
            self.rib(c + r * .16 * pt(math.cos(a), math.sin(a)), c + r * .7 * pt(math.cos(a), math.sin(a)),
                     r * 4.6 / n, z, 1.1, groove=True)
        self.pearl(c, r * .3, z=z + .7)

    # -------------------------------------------------------------- the gilding
    def blur(self, a, sigma):
        r = max(1, int(round(sigma)))
        for _ in range(3):
            for axis in (0, 1):
                pad = [(0, 0), (0, 0)]
                pad[axis] = (r + 1, r)
                c = np.cumsum(np.pad(a, pad, mode='wrap' if self.wrap and axis == 1 else 'edge'), axis=axis, dtype=np.float64)
                n = a.shape[axis]
                a = ((np.take(c, range(2 * r + 1, 2 * r + 1 + n), axis=axis) - np.take(c, range(n), axis=axis))
                     / (2 * r + 1)).astype(np.float32)
        return a

    def shift(self, a, dx, dy):
        out = np.zeros_like(a)
        h, w = a.shape
        if self.wrap:
            a = np.roll(a, dx, axis=1)
            out[max(0, dy):h + min(0, dy)] = a[max(0, -dy):h - max(0, dy)]
        else:
            out[max(0, dy):h + min(0, dy), max(0, dx):w + min(0, dx)] = a[max(0, -dy):h - max(0, dy), max(0, -dx):w - max(0, dx)]
        return out

    def image(self):
        H = self.blur(self.H, .1 * SS)
        gy, gx = np.gradient(H, 1 / SS)
        nz = 1 / np.sqrt(1 + gx * gx + gy * gy)
        nx, ny = -gx * nz, -gy * nz
        light = np.array((-.5, -.7, .6))
        lx, ly, lz = light / np.linalg.norm(light)
        ndl = np.clip(nx * lx + ny * ly + nz * lz, 0, 1)
        # what the gold mirrors back to an eye straight above: a light wall high up, a window at the top
        # left, a dim line about the horizon, a warm floor below
        rx, ry = 2 * nz * nx, 2 * nz * ny
        env = (.25 + .36 * smooth(-.1, .9, -ry) + .42 * np.exp(-((rx + .5) ** 2 + (ry + .62) ** 2) / .1)
               + .2 * smooth(.15, .95, ry) - .1 * np.exp(-((ry - .12) / .14) ** 2))
        R = self.R
        lum = .05 + env * (1 - .35 * R) + ndl * (.14 + .3 * R)
        hx, hy, hz = np.array((lx, ly, lz + 1)) / np.linalg.norm((lx, ly, lz + 1))
        spec = np.clip(nx * hx + ny * hy + nz * hz, 0, 1) ** (70 * (1 - R) + 12) * (1 - .7 * R)
        # (the crevices hold the shade, and a little of the old brown size)
        ao = np.clip((self.blur(self.H, 1.1 * SS) - self.H) * .55, 0, .6)
        rng = np.random.default_rng(7)
        grain = self.blur(rng.random(H.shape).astype(np.float32), .16 * SS)
        grain = (grain - grain.mean()) / (grain.std() + 1e-6)
        lum = lum * (1 - ao) + spec * .5 + grain * .025 * R
        gold = ((0, (26, 15, 3)), (.2, (66, 43, 12)), (.4, (112, 82, 30)), (.6, (160, 126, 60)),
                (.76, (194, 163, 94)), (.9, (224, 200, 136)), (1.04, (247, 231, 180)), (1.25, (255, 251, 232)))
        red = ((0, (18, 2, 7)), (.35, (62, 10, 28)), (.65, (112, 26, 48)), (.95, (160, 62, 78)), (1.25, (255, 222, 222)))
        col = np.zeros(H.shape + (3,), np.float32)
        for ramp, which in ((gold, self.T == 0), (red, self.T == 1)):
            xs = [s[0] for s in ramp]
            for k in range(3):
                col[..., k][which] = np.interp(lum[which], xs, [s[1][k] for s in ramp])
        # an outline of shade round it all, so it stands off a dark ground
        inner = self.A.copy()
        e = max(1, int(.3 * SS))
        for dx, dy in ((e, 0), (-e, 0), (0, e), (0, -e), (e, e), (-e, -e), (e, -e), (-e, e)):
            inner &= self.shift(self.A, dx, dy)
        col[self.A & ~inner] *= .58
        a = self.A.astype(np.float32)
        cast = self.blur(self.shift(a, int(.7 * SS), int(1.2 * SS)), .8 * SS) * .62
        close = self.blur(a, .5 * SS) * .4
        under = 1 - (1 - cast) * (1 - close)
        alpha = a + under * (1 - a)
        rgb = col * a[..., None]                           # (premultiplied: the shade is black)
        k = SS // OUT
        def down(x):
            h, w = x.shape[:2]
            return x[:h // k * k, :w // k * k].reshape((h // k, k, w // k, k) + x.shape[2:]).mean(axis=(1, 3))
        alpha, rgb = down(alpha), down(rgb)
        rgb = np.clip(rgb / np.maximum(alpha, 1e-4)[..., None], 0, 255)
        out = np.dstack([rgb, np.clip(alpha, 0, 1) * 255])
        return Image.fromarray(np.round(out).astype(np.uint8))

    def save(self, name):
        self.image().save(os.path.join(HERE, name), optimize=True)


# ------------------------------------------------------------------ the pieces of the interface
def flourish():
    """under a card's heading: a shell over a small garnet, a strap to each side that breaks upward and
    curls, a second woven under and over it, acanthus, and husks trailing off"""
    r = Relief(320, 44)
    mirrored = lambda p: p * (-1, 1) + (320, 0)
    for m in (lambda p: p, mirrored):
        a = curl(path('M 163 31 L 177 31 Q 182 31 182 26.5 L 182 21 Q 182 16 187 16 L 195 16 C 203 16 208 8 218 7.6'), 7.4, 2.0, .95, 1)
        b = curl(path('M 169 22 C 177 24 176 35.5 190 36 L 212 36 C 225 36 232 32 235.5 25'), 6.4, 1.7, .92, -1)
        tail = curl(path('M 232 29 C 240 22 252 21.5 262 22 L 293 22'), 3.2, 1.1, .8, -1)
        r.strap(m(tail), 1.7, taper=(1.2, 1, .7))
        cross = m(pt(178.5, 30.6))
        r.strap(m(a), 3.9, taper=(1.05, 1, .5))
        r.strap(m(b), 3.2, taper=(1, 1, .55), lifts=[(cross[0], cross[1], 4.4)])
        flip = 1 if m(pt(0, 0))[0] == 0 else -1            # (a mirrored line turns the other way)
        r.acanthus(m(path('M 220 7.8 C 227 6.2 235 7 243 10.5')), 8.4, sides=(-flip,), n=4)
        r.acanthus(m(path('M 206 36 C 216 37 228 38 240 35.5')), 6.8, sides=(flip,), n=4)
        r.acanthus(m(path('M 184 16 C 185 11.5 189 8 195 6.8')), 5.6, sides=(-flip,), n=3, roll=False)
        for x0, x1 in ((252, 263.5), (265, 275), (277, 285.5)):
            r.husk(m(pt(x0, 22)), m(pt(x1, 22)))
        r.pearl(m(pt(303.5, 22)), 1.7)
        r.pearl(m(pt(309.5, 22)), 1.15)
        r.pearl(m(pt(218.6, 14.6)), 1.9, z=.7)
        r.pearl(m(pt(231, 21.5)), 1.5, z=.7)
        r.strap(m(curl(path('M 160 31 L 167 31'), 3.6, 1.2, .9, 1)), 3.0, taper=(1, 1, .6), z=.3)
    r.acanthus(path('M 160 30.5 L 160 41.5'), 5.4, sides=(1, -1), n=2, z=.4, roll=False)
    r.shell(pt(160, 28), 17.6, -math.pi / 2, math.radians(156), 7, z=.5)
    r.pearl(pt(160, 29.2), 4.8, z=1.2, flat=.65)
    r.pearl(pt(160, 29), 3.1, z=3.4, rough=.04, tint=1, flat=.7)
    r.save('flourish.png')


def corner():
    """a panel's corner: the frame's band turned in round a rosette, two straps woven on the diagonal and
    curled apart, an acanthus leaf pointing in, husks running out along each side"""
    mirrors = {'tl': lambda p: p, 'tr': lambda p: p * (-1, 1) + (76, 0),
               'bl': lambda p: p * (1, -1) + (0, 76), 'br': lambda p: p * (-1, -1) + (76, 76)}
    for name, m in mirrors.items():
        r = Relief(76, 76)
        flip = lambda p: m(p[..., ::-1])                  # (across the diagonal)
        r.strap(m(path('M 76 5 L 25 5 C 25 16 16 25 5 25 L 5 76')), 3.2, taper=(.45, 1, .45))
        a = curl(path('M 57 13.5 L 45 13.5 Q 40.5 13.5 37 16.5 C 31 22 28 24.5 24 24.3 C 20 24.2 18 27.5 18.8 31.5'), 4.4, 1.4, .86, -1)
        cross = m(pt(24, 24))
        r.strap(m(a), 3.7, taper=(.7, 1, .6), lifts=[(cross[0], cross[1], 5)])
        r.strap(flip(a), 3.7, taper=(.7, 1, .6))
        hand = 1 if name in ('tl', 'br') else -1           # (which way a line turns, mirrored)
        for side, h in ((m, hand), (flip, -hand)):
            r.acanthus(side(path('M 41 16 C 45 20 50 22.5 56 22')), 5.2, sides=(h,), n=3)
            r.husk(side(pt(57.5, 13.5)), side(pt(66, 13.5)))
            r.husk(side(pt(66.5, 13.5)), side(pt(72.5, 13.5)))
        r.acanthus(m(path('M 29 29 L 47.5 47.5')), 10.4, sides=(hand, -hand), n=4, z=.55, roll=False)
        r.pearl(m(pt(28.6, 28.6)), 2.4, z=1.7)
        r.pearl(m(pt(52, 52)), 1.5)
        r.pearl(m(pt(56.4, 56.4)), 1.0)
        r.rosette(m(pt(12.4, 12.4)), 8.2, 8, turn=math.pi / 8)
        r.save(f'corner-{name}.png')


def frieze():
    """under the toolbar, repeating every 160: two straps woven into long and short links, a rosette and a
    hanging shell by turns, pearls between"""
    r = Relief(160, 22, wrap=True)
    a = path('M -2 7 L 14 7 Q 18 7 21 9 L 31 14.5 Q 34 16.2 38 16.2 L 42 16.2 Q 46 16.2 49 14.5 L 59 9 Q 62 7 66 7 '
             'L 94 7 Q 98 7 101 9 L 111 14.5 Q 114 16.2 118 16.2 L 122 16.2 Q 126 16.2 129 14.5 L 139 9 Q 142 7 146 7 L 162 7')
    b = a * (1, -1) + (0, 23.2)
    r.strap(a, 2.9, lifts=[(26.5, 11.6, 4.2), (106.5, 11.6, 4.2)])
    r.strap(b, 2.9, lifts=[(53.5, 11.6, 4.2), (133.5, 11.6, 4.2)])
    r.rosette(pt(80, 11.6), 6.2, 8)
    for x in (66.5, 93.5):
        r.husk(pt(80 + (x - 80) * .55, 11.6), pt(x, 11.6))
    r.shell(pt(0, 7.6), 10.2, math.pi / 2, math.radians(132), 5, z=.4)
    r.pearl(pt(0, 7.4), 2.7, z=1.4)
    for x in (40, 120):
        r.pearl(pt(x, 11.6), 2.5)
        r.husk(pt(x, 17.4), pt(x, 21.2))
    for x in (13, 147):
        r.pearl(pt(x, 11.6), 1.4)
    r.save('vine.png')


def separator():
    """between the toolbar's groups: a small shell, a strap lozenge about a garnet, a husk hanging"""
    r = Relief(18, 36)
    r.shell(pt(9, 11.8), 8.2, -math.pi / 2, math.radians(128), 5)
    loz = path('M 9 12.8 L 13.8 18 Q 15.4 20 13.8 22 L 9 27 L 4.2 22 Q 2.6 20 4.2 18 L 9 12.8')
    r.strap(loz, 2.5, z=.15)
    r.pearl(pt(9, 20), 2.6, z=.3, flat=.7)
    r.pearl(pt(9, 20), 1.7, z=1.9, rough=.05, tint=1, flat=.8)
    r.pearl(pt(9, 12.4), 2.3, z=1.0)
    r.husk(pt(9, 27.2), pt(9, 33.6))
    r.pearl(pt(9, 34.8), .9)
    r.save('sep.png')


# ------------------------------------------------------------------ the shapes of the controls
# No rounded boxes, pills or discs: each control is a plate with its corners cut in (a quarter round
# turned inward, as on Josephinian and Biedermeier plaques), rimmed with a gilt bead. Each picture is
# a nine-slice for border-image (corners kept, sides stretched), so the face is shaded only from top
# to bottom; `m` units about the plate are for its shadow (border-image-outset).
def notched(W, H, m, c, n=24):
    """the plate's outline, round from the top edge: its corners quarter rounds of radius c, turned in"""
    t = np.linspace(0, math.pi / 2, n)
    cos, sin = np.cos(t), np.sin(t)
    arc = lambda x, y, dx, dy: np.column_stack([x + c * dx, y + c * dy])
    return np.vstack([arc(W - m, m, -cos, sin), arc(W - m, H - m, -sin, -cos), arc(m, H - m, cos, -sin),
                      arc(m, m, sin, cos), arc(W - m, m, -cos, sin)[:1]])


def plate(name, W, H, m, c, face, rim=2.2, shadow=.62, ring=True, line=None, arrow=None):
    """face: (stop, (r, g, b, a)) from the top of the plate to its foot; rim: the width of the gilt bead
    (0: none); line: (inset, colour) an engraved line within; arrow: (x, y) a small gilt drop arrow"""
    big = (W * SS, H * SS)
    outline = notched(W, H, m, c)
    mask = Image.new('L', big, 0)
    ImageDraw.Draw(mask).polygon([(x * SS, y * SS) for x, y in outline], fill=255)
    inside = np.asarray(mask, np.float32) / 255
    k = SS // OUT
    down = lambda a: a.reshape((H * OUT, k, W * OUT, k) + a.shape[2:]).mean(axis=(1, 3))
    layer = lambda rgb, a: Image.fromarray(np.round(np.dstack(
        [np.broadcast_to(rgb, (H * OUT, W * OUT, 3)), np.clip(a, 0, 1) * 255])).astype(np.uint8))
    r = Relief(W, H)
    a = down(inside)
    # what it casts on the ground, and the dark line about it
    cast = down(r.blur(r.shift(inside.astype(np.float32), 0, int(1.3 * SS)), .75 * SS)) * shadow
    dark = Image.new('L', big, 0)
    d = ImageDraw.Draw(dark)
    if ring:
        d.line([(x * SS, y * SS) for x, y in outline], fill=235, width=int((rim + 1.8) * SS), joint='curve')
    edge = down(np.asarray(dark, np.float32) / 255)
    out = layer((0, 0, 0), np.maximum(cast, edge))
    ys = np.clip(((np.arange(H * OUT) + .5) / OUT - m) / (H - 2 * m), 0, 1)
    col = np.stack([np.interp(ys, [s for s, _ in face], [v[i] for _, v in face]) for i in range(4)], axis=1)
    out = Image.alpha_composite(out, layer(col[:, None, :3], a * col[:, None, 3] / 255))
    draw = ImageDraw.Draw(out)
    if line:
        inset, colour = line
        pts = notched(W, H, m + inset, c)
        over = Image.new('RGBA', big, (0, 0, 0, 0))
        ImageDraw.Draw(over).line([(x * SS, y * SS) for x, y in pts], fill=colour, width=int(.8 * SS), joint='curve')
        out = Image.alpha_composite(out, over.resize((W * OUT, H * OUT), Image.LANCZOS))
    if rim:
        r.strap(outline, rim, rise=1.1, rough=.2)
        out = Image.alpha_composite(out, r.image())
    if arrow:
        g = Relief(W, H)
        x, y = arrow
        g.strap(path('M %f %f L %f %f L %f %f' % (x - 3.6, y - 1.8, x, y + 2, x + 3.6, y - 1.8)), 1.8, rise=1.0)
        out = Image.alpha_composite(out, g.image())
    out.save(os.path.join(HERE, name), optimize=True)


def controls():
    opaque = lambda *stops: [(s, c + (255,)) for s, c in stops]
    enamel = lambda top, mid, foot: opaque((0, top), (.14, tuple(int(v * 1.12) for v in top)), (.5, mid), (1, foot))
    #     name            W   H  m  c
    # (the colours of the Kronprinzenwerk's binding, Vienna 1886: its black blocking, its red cloth)
    plate('ui-btn.png', 36, 32, 3, 5, enamel((44, 34, 28), (26, 19, 15), (10, 7, 6)))
    plate('ui-btn-on.png', 36, 32, 3, 5, enamel((168, 48, 38), (128, 30, 25), (70, 14, 12)))
    plate('ui-btn-go.png', 36, 32, 3, 5, enamel((150, 42, 34), (112, 26, 22), (58, 12, 10)))
    sunk = opaque((0, (8, 6, 5)), (.22, (16, 12, 10)), (1, (34, 27, 22)))
    plate('ui-tray.png', 40, 32, 3, 6, sunk, rim=1.7)
    plate('ui-select.png', 56, 38, 3, 5, sunk, rim=1.7, arrow=(41.5, 19))
    brass = opaque((0, (232, 214, 164)), (.55, (190, 160, 96)), (1, (148, 120, 68)))
    plate('ui-chosen.png', 28, 24, 1, 4, brass, rim=1.2, shadow=.4, ring=False)
    plate('ui-frame.png', 28, 24, 1, 4, [(0, (240, 212, 142, 78)), (1, (150, 118, 60, 70))], rim=1.7, shadow=0, ring=False)
    plate('ui-plate.png', 60, 46, 3, 7, opaque((0, (238, 219, 163)), (.32, (203, 167, 97)), (.55, (167, 130, 61)),
                                               (.74, (189, 152, 81)), (1, (221, 194, 126))),
          rim=2.4, line=(3.4, (86, 62, 20, 170)))
    plate('ui-slip.png', 28, 24, 1, 4, [(0, (186, 146, 78, 52)), (1, (186, 146, 78, 70))], rim=0, shadow=0,
          ring=False, line=(.6, (110, 80, 36, 205)))


if __name__ == '__main__':
    flourish()
    corner()
    frieze()
    separator()
    controls()
    print('ok')
