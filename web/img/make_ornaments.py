# Original Art Nouveau ornaments for the reader (whiplash lines, damask, paper). Not game assets.
import math

GOLD_DEFS = '''<defs>
<linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
 <stop offset="0" stop-color="#d6bd86"/><stop offset=".3" stop-color="#b6944f"/>
 <stop offset=".58" stop-color="#8a6a31"/><stop offset=".82" stop-color="#5a4019"/><stop offset="1" stop-color="#a3834a"/>
</linearGradient>
<filter id="s" x="-20%" y="-40%" width="140%" height="190%">
 <feDropShadow dx="0" dy="1.3" stdDeviation=".9" flood-color="#000" flood-opacity=".8"/>
</filter>
</defs>'''

def gold(d, w=2.0, fill=None):
    """A gold line with volume: dark under-stroke, gradient body, light highlight above."""
    f = 'url(#g)' if fill else 'none'
    return (f'<g filter="url(#s)"><path d="{d}" fill="{"#5a3f17" if fill else "none"}" stroke="#4a3312" stroke-width="{w + 1.2}" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<path d="{d}" fill="{f}" stroke="url(#g)" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/></g>'
            f'<path d="{d}" fill="none" stroke="#f0dca4" stroke-opacity=".16" stroke-width="{max(.5, w * .32)}" stroke-linecap="round" transform="translate(-.35 -.55)"/>')

def svg(w, h, body, defs=GOLD_DEFS, extra=''):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" {extra}>{defs}{body}</svg>'

def mirror_x(d, cx):
    """Mirror path d (absolute M/C/L/Q/Z commands with x y pairs) around x = cx."""
    import re
    out, isx = [], True
    for t in re.findall(r'[A-Za-z]|-?\d*\.?\d+', d):
        if t.isalpha():
            out.append(t); isx = True; continue
        out.append(f'{(2 * cx - float(t)):.1f}' if isx else t); isx = not isx
    return ' '.join(out)

# ---- big header flourish: whiplash scrolls from a lily bud
half = ('M118 18 C104 18 98 6 84 7 C68 8 66 24 50 24 C36 24 30 13 20 13 C11 13 9 22 15 23.5 C19.5 24.5 21 19 18 17.5 '
        'M92 7.5 C88 2 80 1 76 4.5 C81 6.5 86 7.5 92 7.5 Z '
        'M60 22.5 C57 28 50 30 45 28 C49 25 54 23.5 60 22.5 Z')
bud = 'M130 4 C137.5 10 137.5 20 130 28 C122.5 20 122.5 10 130 4 Z'
budin = 'M130 9 C133 13 133 19 130 23 C127 19 127 13 130 9 Z'
fl = gold(half, 1.9) + gold(mirror_x(half, 130), 1.9) + gold(bud, 1.4, fill=True) + \
     '<path d="%s" fill="#6a2234"/>' % budin + \
     gold('M14 18 H2 M246 18 H258', 1.2) + gold('M118 18 H125 M135 18 H142', 1.6)
open('flourish.svg', 'w').write(svg(260, 34, fl))

# ---- corner ornament (top-left; the other three are mirrored)
corner = ('M54 4 C36 4 22 5 14 11 C6 17 4.5 30 4.5 54 '
          'M40 5 C28 10 20 17 18 26 C16.5 33 21.5 38 27 35.5 C31 33.5 29.5 27.5 25 29 '
          'M5 40 C10 28 17 20 26 18 '
          'M34 5.5 C33 9 30 11 27 11 C28.5 8 31 6 34 5.5 Z')
c = gold(corner, 1.7) + '<circle cx="11" cy="11" r="2.3" fill="url(#g)" filter="url(#s)"/>'
for name, tr in [('tl', ''), ('tr', 'translate(60 0) scale(-1 1)'), ('bl', 'translate(0 60) scale(1 -1)'),
                 ('br', 'translate(60 60) scale(-1 -1)')]:
    open(f'corner-{name}.svg', 'w').write(svg(60, 60, f'<g transform="{tr}">{c}</g>'))

# ---- vine band (repeats horizontally): a waving whiplash with tendrils
vine = ('M0 9 C15 9 20 3 32 3 C44 3 46 13 60 13 C74 13 76 5 88 5 C100 5 105 9 120 9 '
        'M32 3 C30 -1 24 -1 23 2 C22.5 4.5 26 5 26.5 3 '
        'M88 5 C91 9 97 9.5 98 6.5 C98.5 4 95 3.5 94.5 5.5 '
        'M60 13 C58 16.5 53 17 52 14.5')
open('vine.svg', 'w').write(svg(120, 18, gold(vine, 1.3)))

# ---- vertical separator between toolbar groups: an S whiplash with curls
sep = 'M7 2 C1 5 1 10 6 13 C11 16 11 22 5 26 C2 28 1.5 31.5 4 32 C6.5 32.5 7 29.5 5 29 M7 2 C9 1 11 2.5 10 4.5 C9.2 6 7.5 5 8 4'
open('sep.svg', 'w').write(svg(13, 34, gold(sep, 1.3)))

print('ok')
