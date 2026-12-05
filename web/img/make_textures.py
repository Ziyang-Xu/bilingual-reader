# Original background textures for the reader (dense foliage damask, fans, mottling, parchment). Not game assets.
import math, random

def svg(w, h, body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{body}</svg>'

def P(pts):
    return f'M{pts[0][0]:.1f} {pts[0][1]:.1f} ' + ' '.join(f'L{a:.1f} {b:.1f}' for a, b in pts[1:]) + ' Z'

def leaf(x, y, ang, L, W, lobes=4, bend=.25):
    """Lobed acanthus-like leaf: bent spine, scalloped edges. Returns (outline, vein)."""
    ca, sa = math.cos(ang), math.sin(ang)
    left, right, n = [], [], 36
    for i in range(n + 1):
        t = i / n
        sx, sy = t * L, bend * L * math.sin(math.pi * t) * .5
        w = W * (math.sin(math.pi * min(1, t * 1.12)) ** .75) * (1 - .42 * abs(math.sin(lobes * math.pi * t)))
        for sgn, pts in ((1, left), (-1, right)):
            px, py = sx, sy + sgn * w
            pts.append((x + px * ca - py * sa, y + px * sa + py * ca))
    mx, my = .5 * L, bend * L * .5
    vein = (f'M{x:.1f} {y:.1f} Q{x + mx * ca - my * sa:.1f} {y + mx * sa + my * ca:.1f} '
            f'{x + L * ca:.1f} {y + L * sa:.1f}')
    return P(left + right[::-1]), vein

def bloom(cx, cy, r, k=6, rot=0):
    out = []
    for i in range(k):
        a = rot + i * 2 * math.pi / k
        x2, y2 = cx + r * math.cos(a), cy + r * math.sin(a)
        l1 = (cx + r * .75 * math.cos(a - .5), cy + r * .75 * math.sin(a - .5))
        l2 = (cx + r * .75 * math.cos(a + .5), cy + r * .75 * math.sin(a + .5))
        out.append(f'M{cx:.1f} {cy:.1f} Q{l1[0]:.1f} {l1[1]:.1f} {x2:.1f} {y2:.1f} '
                   f'Q{l2[0]:.1f} {l2[1]:.1f} {cx:.1f} {cy:.1f} Z')
    return ' '.join(out)

def bez(p0, p1, p2, p3, t):
    u = 1 - t
    return tuple(u**3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t**3 * d for a, b, c, d in zip(p0, p1, p2, p3))

def foliage_half():
    """Left half of a Morris-like motif centred on x=0: whiplash stems, leaves, blooms."""
    random.seed(11)
    shapes, veins, stems, dots = [], [], [], []
    stem_defs = [((0, 150), (-10, 80), (-95, 95), (-82, 10)),
                 ((-82, 10), (-72, -55), (-8, -42), (-22, -112)),
                 ((0, 150), (-44, 140), (-104, 164), (-112, 108)),
                 ((-22, -112), (-28, -146), (-66, -152), (-74, -124)),
                 ((-82, 10), (-110, 0), (-128, 40), (-112, 56))]
    for k, (p0, p1, p2, p3) in enumerate(stem_defs):
        stems.append(f'M{p0[0]} {p0[1]} C{p1[0]} {p1[1]} {p2[0]} {p2[1]} {p3[0]} {p3[1]}')
        nl = (6, 6, 4, 3, 2)[k]
        for i in range(1, nl + 1):
            t = i / (nl + 1)
            x, y = bez(p0, p1, p2, p3, t)
            x2, y2 = bez(p0, p1, p2, p3, min(1, t + .02))
            tang = math.atan2(y2 - y, x2 - x)
            side = 1 if (i + k) % 2 else -1
            L = (38 if k < 2 else 28) * (1 - .35 * t) + random.uniform(-3, 3)
            d, v = leaf(x, y, tang + side * .9, L, L * .38, lobes=random.choice([3, 4, 5]), bend=.32 * side)
            shapes.append(d); veins.append(v)
            # small berries in the axils
            bx, by = x + 6 * math.cos(tang - side * .9), y + 6 * math.sin(tang - side * .9)
            dots.append(f'M{bx - 2.2:.1f} {by:.1f} a2.2 2.2 0 1 0 4.4 0 a2.2 2.2 0 1 0 -4.4 0Z')
    blooms = [bloom(-82, 10, 16, 8, .3), bloom(-82, 10, 8, 8, .7), bloom(-112, 108, 11, 6),
              bloom(-74, -124, 10, 5, .5), bloom(-112, 56, 8, 5, .2)]
    # central palmette on the axis
    d, v = leaf(0, -14, -math.pi / 2, 78, 24, lobes=6, bend=0); shapes.append(d); veins.append(v)
    d, v = leaf(0, 14, -math.pi / 2 - .62, 58, 19, lobes=4, bend=-.28); shapes.append(d); veins.append(v)
    d, v = leaf(0, 44, -math.pi / 2 - 1.25, 48, 16, lobes=3, bend=-.3); shapes.append(d); veins.append(v)
    d, v = leaf(0, 70, math.pi / 2 + .5, 40, 14, lobes=3, bend=.3); shapes.append(d); veins.append(v)
    return shapes, veins, stems, blooms, dots

def foliage(light, light_op, dark_op, w=250, h=330, weave=False, scale=.64):
    shapes, veins, stems, blooms, dots = foliage_half()
    fill_d = ' '.join(shapes + blooms + dots)
    stem_d, vein_d = ' '.join(stems), ' '.join(veins)
    half = (f'<g id="h"><path d="{fill_d}" transform="translate(1.2 1.8)" fill="#000" fill-opacity="{dark_op}"/>'
            f'<path d="{stem_d}" transform="translate(1.2 1.8)" fill="none" stroke="#000" stroke-opacity="{dark_op}" stroke-width="4"/>'
            f'<path d="{fill_d}" fill="{light}" fill-opacity="{light_op}"/>'
            f'<path d="{stem_d}" fill="none" stroke="{light}" stroke-opacity="{light_op * 1.4:.3f}" stroke-width="3"/>'
            f'<path d="{vein_d}" fill="none" stroke="#000" stroke-opacity="{dark_op * .8:.3f}" stroke-width="1"/></g>')
    motif = half + '<g id="m"><use href="#h"/><use href="#h" transform="scale(-1 1)"/></g>'
    uses = ''.join(f'<use href="#m" transform="translate({x} {y}) scale({scale})"/>'
                   for x, y in [(w / 2, h / 2), (0, 0), (w, 0), (0, h), (w, h)])
    wv = ''
    if weave:
        wv = ('<pattern id="wv" width="3" height="3" patternUnits="userSpaceOnUse">'
              '<rect width="3" height="1" fill="#000" fill-opacity=".09"/><rect x="2" width="1" height="3" fill="#fff" fill-opacity=".025"/></pattern>')
        uses += f'<rect width="{w}" height="{h}" fill="url(#wv)"/>'
    return svg(w, h, f'<defs>{motif}{wv}</defs>{uses}')

open('foliage-red.svg', 'w').write(foliage('#ff9f86', .10, .30, weave=True, scale=.82))
open('foliage-slate.svg', 'w').write(foliage('#bfe3dc', .05, .30, scale=.82))
open('foliage-dark.svg', 'w').write(foliage('#d8c69a', .05, .38, scale=.66, w=200, h=264))

# ---- fan / scallop pattern for panel bodies (faint)
def fans(w=60, h=30):
    out = []
    for row in range(-1, 3):
        for col in range(-1, 2):
            cx = col * w + (w / 2 if row % 2 else 0) + w / 2
            cy = row * h + h
            r = w / 2
            out.append(f'M{cx - r:.1f} {cy:.1f} A{r:.1f} {r:.1f} 0 0 1 {cx + r:.1f} {cy:.1f}')
            out.append(f'M{cx - r * .62:.1f} {cy:.1f} A{r * .62:.1f} {r * .62:.1f} 0 0 1 {cx + r * .62:.1f} {cy:.1f}')
            for k in range(1, 10):
                a = math.pi + k * math.pi / 10
                out.append(f'M{cx + r * .62 * math.cos(a):.1f} {cy + r * .62 * math.sin(a):.1f} '
                           f'L{cx + r * .94 * math.cos(a):.1f} {cy + r * .94 * math.sin(a):.1f}')
    d = ' '.join(out)
    return svg(w, h, f'<path d="{d}" transform="translate(.6 1)" fill="none" stroke="#000" stroke-opacity=".22" stroke-width="1"/>'
                     f'<path d="{d}" fill="none" stroke="#d2ebe6" stroke-opacity=".045" stroke-width="1"/>')
open('fans.svg', 'w').write(fans())

# ---- large cloudy mottling: dark patches (used over the slate)
open('mottle.svg', 'w').write('''<svg xmlns="http://www.w3.org/2000/svg" width="700" height="700" viewBox="0 0 700 700" preserveAspectRatio="none">
<filter id="m" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".0042857" numOctaves="4" seed="9" stitchTiles="stitch"/>
<feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.2 1.25"/></filter>
<rect width="700" height="700" filter="url(#m)" opacity=".32"/></svg>''')

# ---- parchment layers (multiplied over the pages)
open('paper.svg', 'w').write('''<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320">
<filter id="f"><feTurbulence type="fractalNoise" baseFrequency=".9 .05" numOctaves="3" seed="7" stitchTiles="stitch"/>
<feColorMatrix values="0 0 0 0 .55  0 0 0 0 .42  0 0 0 0 .24  0 0 0 .6 -.12"/></filter>
<filter id="g"><feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="2" seed="2" stitchTiles="stitch"/>
<feColorMatrix values="0 0 0 0 .5  0 0 0 0 .38  0 0 0 0 .22  0 0 0 .5 -.1"/></filter>
<rect width="320" height="320" filter="url(#f)" opacity=".7"/><rect width="320" height="320" filter="url(#g)" opacity=".35"/></svg>''')
# (page tint, toning, foxing, stains and worn edges are painted per page by web/parchment.js)
print('ok')

# the table cloth: wine velvet damask, the foliage woven in a lighter nap, an ogee lattice and its
# rosettes laid in gold thread
def tablecloth(w=240, h=320, scale=.7):
    shapes, veins, stems, blooms, dots = foliage_half()
    fill_d, stem_d, vein_d = ' '.join(shapes + blooms + dots), ' '.join(stems), ' '.join(veins)
    half = (f'<g id="h"><path d="{fill_d}" transform="translate(1.2 1.8)" fill="#000" fill-opacity=".30"/>'
            f'<path d="{stem_d}" transform="translate(1.2 1.8)" fill="none" stroke="#000" stroke-opacity=".30" stroke-width="4"/>'
            f'<path d="{fill_d}" fill="#e8c29a" fill-opacity=".072"/>'
            f'<path d="{stem_d}" fill="none" stroke="#e8c29a" stroke-opacity=".1" stroke-width="3"/>'
            f'<path d="{vein_d}" fill="none" stroke="#000" stroke-opacity=".22" stroke-width="1"/></g>')
    motif = half + '<g id="m"><use href="#h"/><use href="#h" transform="scale(-1 1)"/></g>'
    centres = [(w / 2, h / 2), (0, 0), (w, 0), (0, h), (w, h)]
    ogee = []
    for cx, cy in centres:
        for d in (-1, 1):
            for k, inset in ((0, 0), (1, 6)):
                ogee.append((k, f'M{cx} {cy - h / 2 + inset} C{cx} {cy - h * .3 + inset} {cx + d * (w / 2 - inset)} {cy - h * .2} {cx + d * (w / 2 - inset)} {cy} '
                                f'C{cx + d * (w / 2 - inset)} {cy + h * .2} {cx} {cy + h * .3 - inset} {cx} {cy + h / 2 - inset}'))
    gold_ = '#d6a95c'
    lat = (f'<path d="{" ".join(p for k, p in ogee if k == 0)}" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="2.4" transform="translate(.8 1.2)"/>'
           f'<path d="{" ".join(p for k, p in ogee if k == 0)}" fill="none" stroke="{gold_}" stroke-opacity=".17" stroke-width="1.5"/>'
           f'<path d="{" ".join(p for k, p in ogee if k == 0)}" fill="none" stroke="#fff0c8" stroke-opacity=".07" stroke-width=".5" stroke-dasharray="1.2 2.2"/>'
           f'<path d="{" ".join(p for k, p in ogee if k == 1)}" fill="none" stroke="{gold_}" stroke-opacity=".09" stroke-width=".6"/>')
    ros = []
    for cx, cy in [(w / 2, 0), (w / 2, h), (0, h / 2), (w, h / 2)]:
        petals = ' '.join(bloom(cx, cy, r, 8, rot) for r, rot in ((13, 0), (6.5, math.pi / 8)))
        ros.append(f'<path d="{petals}" transform="translate(.8 1.2)" fill="#000" fill-opacity=".3"/><path d="{petals}" fill="{gold_}" fill-opacity=".2"/>'
                   f'<circle cx="{cx}" cy="{cy}" r="2.2" fill="#f4d894" fill-opacity=".34"/>')
        for a in (0, math.pi / 2, math.pi, 3 * math.pi / 2):
            ros.append(f'<circle cx="{cx + 18 * math.cos(a):.1f}" cy="{cy + 18 * math.sin(a):.1f}" r="1.5" fill="{gold_}" fill-opacity=".22"/>')
    uses = ''.join(f'<use href="#m" transform="translate({x} {y}) scale({scale})"/>' for x, y in centres)
    wv = ('<pattern id="wv" width="3" height="3" patternUnits="userSpaceOnUse">'
          '<rect width="3" height="1" fill="#000" fill-opacity=".10"/><rect x="2" width="1" height="3" fill="#ffdcc0" fill-opacity=".022"/></pattern>')
    return svg(w, h, f'<defs>{motif}{wv}</defs>{uses}<rect width="{w}" height="{h}" fill="url(#wv)"/>{lat}{"".join(ros)}')

open('table-damask.svg', 'w').write(tablecloth())
