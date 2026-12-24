"""What a reader would see wrong in a recorded run of the book scenario (drive.mjs).

From the scene's own per-frame measurements (book.js, localStorage.bkProbe): the bookmark passing
through the book or under the table, a page folding back on itself or squeezed to nothing on the
window, the two top leaves crossing, parts jumping between frames, NaN. From the frames: one-frame
flashes and darkening, the handoff from the scene to the page (they should be the same picture),
long pauses with nothing moving while the book is in play. Writes report.md and contact sheets:
the gutter close up through every opening, each step of the scenario whole.

usage: analyze.py OUT
"""
import sys, json, os, bisect
import numpy as np
from PIL import Image, ImageDraw

OUT = sys.argv[1]
JUMPS_ONLY = os.environ.get('ONLY') == 'jumps'
times = json.load(open(f'{OUT}/times.json'))
acts = json.load(open(f'{OUT}/acts.json'))
probe = json.load(open(f'{OUT}/probe.json'))
con = open(f'{OUT}/console.txt').read().splitlines() if os.path.exists(f'{OUT}/console.txt') else []
fs = [f'{OUT}/{t[0]}' for t in times]; ts = [t[1] for t in times]
frames = [r for r in probe if 'ev' not in r]
events = [r for r in probe if 'ev' in r]
FAIL, WARN, INFO = [], [], []
def fail(s): FAIL.append(s)
def warn(s): WARN.append(s)
def info(s): INFO.append(s)

def act_at(t):
    name = '-'
    for a, ta in acts:
        if ta <= t: name = a
    return name
# (a key pressed to hurry the camera: the rest of its move skipped, a jump on purpose)
skips = [ta for a, ta in acts if a.startswith('skip:')]
def skipped(t): return any(ts_ - .15 <= t <= ts_ + .6 for ts_ in skips)
def frame_at(t):
    i = bisect.bisect_left(ts, t)
    return min(max(i, 0), len(ts) - 1)
# (a busy machine: the recorder stops for a tenth of a second and more while the page draws on and the book moves. A frame beside such a gap is unlike its
# neighbours because of what was not recorded. Only where the probe has the page drawing at its pace there, and something moving: a page that itself
# stood still, or hung, has nothing lost between, and its one odd frame is a flash as ever)
def dropped(i):
    for a, b in ((i - 1, i), (i, i + 1)):
        if a < 0 or b >= len(ts) or ts[b] - ts[a] < .12: continue
        r = [x for x in frames if ts[a] - .03 <= x['t'] <= ts[b] and 'box' in x]
        if len(r) < 5 or max(q['t'] - p['t'] for p, q in zip(r, r[1:])) > .1: continue
        far = max(abs(p - q) for x in r for p, q in zip(x['box'], r[0]['box']))
        if far > 4 or max(abs(x.get('phi', 0) - r[0].get('phi', 0)) for x in r) > .03 or max(abs(x.get('zoom', 1) - r[0].get('zoom', 1)) for x in r) > .003: return True
    return False
def when(t):
    return f'{act_at(t)} +{t - [ta for a, ta in acts if a == act_at(t)][0]:.2f}s (frame {frame_at(t)})' if act_at(t) != '-' else f'frame {frame_at(t)}'

# ------------------------------------------------------------------ errors
for l in con:
    if (' EXC ' in l or ' LOG ' in l or 'console.error' in l) and 'favicon' not in l:
        fail(f'页面错误：{l[:300]}')
for a, t in acts:
    if a.startswith('ERR') or a == 'TIMEOUT':
        fail(f'场景步骤失败：{a}（{when(t)}）')

# ------------------------------------------------------------------ the scene's own measurements
def runs(pred, rows, gap=.25):
    """consecutive rows where pred holds: [(first, last, worst row)]"""
    out, cur = [], None
    for r in rows:
        v = pred(r)
        if v is not None and v is not False:
            if cur and r['t'] - cur[1]['t'] <= gap:
                cur[1] = r
                if v > cur[3]: cur[2], cur[3] = r, v
            else:
                if cur: out.append(cur)
                cur = [r, r, r, v]
        # (a gap ends a run)
    if cur: out.append(cur)
    return out

def report_runs(label, pred, unit, rows=frames, worse=fail, extra=lambda r: ''):
    rs = runs(pred, rows)
    for a, b, w, v in rs:
        worse(f'{label}：最严重 {v:.1f}{unit}，阶段 {w.get("st")}，{when(a["t"])} 到 {b["t"] - a["t"]:.2f}s 后{extra(w)}')
    return rs

nan = [r for r in frames if r.get('nan')]
if nan: fail(f'几何出现 NaN：{len(nan)} 帧，首次 {when(nan[0]["t"])}')

report_runs('书签穿进书里', lambda r: r.get('markPen') if (r.get('markPen') or 0) > .6 else None, ' px',
            extra=lambda r: f'，屏幕位置 {r.get("markAt")}（renderOrder, x, y）')
report_runs('书签的影子和书签形状对不上（颠倒、镜像或错位）', lambda r: r['markShade'] * 100 if (r.get('markShade') or 0) > .02 else None, '% 的点不符')
# the case in one piece: the spine's leather meets each board's edge at the spine (in the book's units)
report_runs('书壳断开：书脊皮的一端没有接到书板的书脊边上', lambda r: max(r['joint']) if r.get('joint') and max(r['joint']) > .5 else None, ' px',
            extra=lambda r: f'，右/左接缝 {r["joint"][0]}/{r["joint"][1]}，phi {r.get("phi")}')
report_runs('书签穿到桌面以下', lambda r: r.get('markUnder') if (r.get('markUnder') or 0) > .6 else None, ' px')
report_runs('右页纸面自己折回（纸往书脊方向倒卷）', lambda r: r.get('foldR') if (r.get('foldR') or 0) > .5 else None, ' px')
report_runs('左页纸面自己折回（纸往书脊方向倒卷）', lambda r: r.get('foldL') if (r.get('phi') or 9) < .05 and (r.get('foldL') or 0) > .5 else None, ' px')
report_runs('左右两张顶页互相穿过', lambda r: r.get('cross') if r.get('cross') else None, ' 处')
# the leaf simulated in the true book (localStorage.trueTurn; book.js trueTurn, leaf.js): the paper keeps its length (the
# simulation's, in its flat world: the picture of it on the pages' shapes is a shear, not measured here), and is nowhere under the page it lies over
# (stretch: a whole row of the leaf against the length its own segments have (0.1%), or any one segment longer than it is by a tenth of a px; the worst segment against
# its own length is noted, not failed: by the spine, in the gutter's wall, a segment is a third of a px, and the page's floor, a fifth of a px over the page, takes
# a hundredth of a px off it, 3 to 6% of it: measured 0.017 px, s8)
report_runs('模拟的翻页纸被拉长（纸不会伸长）：一整行比它自己的长度长', lambda r: r['leaf']['stRow'] * 100 if r.get('leaf') and r['leaf'].get('stRow', 0) > 1e-3 else None, '%')
report_runs('模拟的翻页纸被拉长（纸不会伸长）：某一段比它该有的长度多出 0.1 px 以上', lambda r: r['leaf']['stAbs'] if r.get('leaf') and r['leaf'].get('stAbs', 0) > .1 else None, ' px')
_st = [(r['leaf']['stretch'], r['leaf'].get('stAbs', 0)) for r in frames if r.get('leaf')]
if _st: info(f'模拟的翻页纸：最差一段比自己的长度长 {max(x[0] for x in _st) * 100:.1f}%（只是 {max(x[1] for x in _st):.3f} px；书沟的墙边一段只有三分之一 px 长，页面的“地板”抬 0.2 px），一整行最多长 {max(r["leaf"].get("stRow", 0) for r in frames if r.get("leaf")) * 100:.4f}%')
report_runs('模拟的翻页纸穿进它下面的那页', lambda r: r['leaf']['pen'] if r.get('leaf') and r['leaf']['pen'] > 1.5 else None, ' px')
# (every leaf of the turn is measured, a jump's six as the one: book.js __tbLeaf. The lift: how far a leaf was raised so as not to go under the page it is over;
# the drawn paper is never under it, but a leaf held up by a big part of its length off its own sheet is a leaf hanging in the air)
report_runs('模拟的翻页纸被抬得太高（为不穿进下面的页）', lambda r: r['leaf']['lift'] if r.get('leaf') and r['leaf']['lift'] > 20 else None, ' px')
report_runs('模拟的翻页纸被抬得较高（为不穿进下面的页）', lambda r: r['leaf']['lift'] if r.get('leaf') and 12 < r['leaf']['lift'] <= 20 else None, ' px', worse=warn)
lifts = [r['leaf']['lift'] for r in frames if r.get('leaf')]
if lifts: info(f'模拟的翻页纸为不穿进下面的页，最多被抬高 {max(lifts):.1f} px（> 12 警告，> 20 失败；画出来的纸不穿页；模拟本身在书沟的墙边有这么多不合）')
# the leaves of a jump against one another: the section of each (in x and z, three rows of it) never crossing the one behind it, never touching it
report_runs('跳页的两片叶子互相穿过（相邻两片的截面相交）', lambda r: r['leaf']['cross'] if r.get('leaf') and r['leaf'].get('cross') else None, ' 处')
report_runs('跳页相邻两片叶子靠得比 0.02 px 还近', lambda r: .02 - r['leaf']['gap'] + 1e-6 if r.get('leaf') and r['leaf'].get('gap') is not None and r['leaf']['gap'] < .02 and not r['leaf'].get('cross') else None, ' px（不足量）')
gaps_ = [r['leaf']['gap'] for r in frames if r.get('leaf') and r['leaf'].get('gap') is not None]
if gaps_: info(f'跳页相邻两片叶子的截面最近 {min(gaps_):.3f} px（{max((r["leaf"].get("nl") or 1) for r in frames if r.get("leaf"))} 片）')
# squeezed: columns of the page drawn at under 12% of the page's own width on the window (its
# text a smear), or turned over (drawn mirrored) while the page faces the camera. A sliver of it
# down in the gutter, as a leaf leaves the spine square to it, is as paper is: more than a
# thirtieth of the page's width so is a smear
def hidden(r, side):
    if r.get('st') in ('s-put', 's-take', 's-bring'): return True    # (the book shut, in the air)
    p = r.get('phi') or 0
    return (side == 'L' and p > .9) or (side == 'R' and p > 2.8)     # (edge-on; under the cover)
for side in 'RL':
    def sq(r, side=side):
        v = r.get('sq' + side)
        if v is None or hidden(r, side): return None
        w = r.get('sqw' + side)
        return (w if w is not None else 1 - v) if v < .12 and (w is None or w > .033) else None
    report_runs(f'{"右" if side == "R" else "左"}页靠书脊处文字被挤成一条（屏幕上宽度不到正常的 12%）', sq, '（占页宽比例）', worse=warn)
    thin = [r['sqw' + side] for r in frames if not hidden(r, side) and (r.get('sq' + side) or 1) < .12 and r.get('sqw' + side) is not None]
    if thin: info(f'{"右" if side == "R" else "左"}页书沟里立着的窄条：最宽占页宽 {max(thin):.1%}（纸从书脊垂直出来，从上看本来就窄）')
for side in 'RL':
    report_runs(f'{"右" if side == "R" else "左"}页靠书脊处文字被拉宽（纸不会伸长，从正上方看只能变窄）',
                lambda r, side=side: (r.get('wide' + side) - 1) * 100 if (r.get('k') or 0) > .99 and (r.get('phi') or 0) < .01 and (r.get('wide' + side) or 0) > 1.03 else None, '%')
# the book lying open: its two boards flat on the table, in one plane (each board's underside over
# the table at its middle and its outer edge, and the spine's leather's lowest point)
def boards(r):
    b = r.get('boards')
    if not b: return None
    off = max(abs(v) for v in b[:4]); tilt = max(b[:4]) - min(b[:4])
    return max(off, tilt) if max(off, tilt) > .8 else None
report_runs('翻开后书板没有平贴在桌面上（两块板不在同一平面，或悬在桌面上方）', boards, ' px',
            extra=lambda r: f'，右板中/外 {r["boards"][0]}/{r["boards"][1]}，左板中/外 {r["boards"][2]}/{r["boards"][3]}（离桌面 px）')
report_runs('书脊穿到桌面以下', lambda r: -r['boards'][4] if r.get('boards') and r['boards'][4] < -.3 else None, ' px')
gaps = [r for r in frames if r.get('gap') is not None and r['gap'] > 1.5]
if gaps: warn(f'两张顶页在书脊处没接上（缝最大 {max(r["gap"] for r in gaps):.1f} px），{len(gaps)} 帧，首次 {when(gaps[0]["t"])}')

# jumps: a part moving on the window far more in one frame than in those around it
parts = sorted({k for r in frames for k in (r.get('jump') or {})})
for k in parts:
    # (per frame time step: the animation's clock is the frame's own, and a screencast of a big window passes every other frame late, so that
    # steps of one vsync and of two alternate at an even wall-clock beat: 18 and 52 px by turns for the same motion. The step taken as it
    # would be in a 60 Hz frame, its frame's length clamped at 34 ms: that, a step of one vsync against two, is all that is taken out. A frame that
    # really took 80-100 ms, its parts a quarter of the way across the book, is not made small by dividing it by its length: it is looked at raw,
    # below. None, if the frames carry no clock)
    rows_k = [(r, r['jump'][k]) for r in frames if k in (r.get('jump') or {})]
    seq = []
    for j, (r, v) in enumerate(rows_k):
        q_ = rows_k[max(0, j - 1)][0]
        dt = r['at'] - q_['at'] if j and r.get('at') is not None and q_.get('at') is not None and r['at'] > q_['at'] else None
        seq.append((r, v * 16.7 / min(34, max(8, dt)) if dt else v, v, dt))
    for i, (r, v, raw, dt) in enumerate(seq):
        nb = [x for _, x, _, _ in seq[max(0, i - 6):i] + seq[i + 1:i + 7]]
        if not nb: continue
        med = float(np.median(nb))
        bx = r.get('box'); WW, HH = float(os.environ.get('W', 1500)), float(os.environ.get('H', 950))
        if bx and (bx[1] > HH or bx[3] < 0 or bx[0] > WW or bx[2] < 0): continue   # (off the window: unseen)
        if r.get('st') == 'door': continue              # (got ready behind the shut door: unseen)
        if v > 8 and v > 4 * max(med, 1.5) and not skipped(r['t']):
            fail(f'{k} 在一帧里跳了 {v:.1f} px（前后帧中位 {med:.1f} px），阶段 {r.get("st")}，{when(r["t"])}')
        elif raw > 60 and dt and dt > 50 and not skipped(r['t']):
            warn(f'{k} 在一个 {dt:.0f} ms 的慢帧里一步走了 {raw:.0f} px（没有折成 60 Hz：这是一次真的停顿后的瞬移），阶段 {r.get("st")}，{when(r["t"])}')

# ------------------------------------------------------------------ the drawer: the book drawn smaller or larger
# (app.js, steady: window.__vtLog). The book moves as one thing only if every visible part of it is
# held apart from the window's picture (its own transition name: else it stays in the window's
# picture, which only fades, and jumps to its new size), maps from before to after by one scale and
# one shift, moves on the same clock, and looks the same at its new size.
vtlog = json.load(open(f'{OUT}/vt.json')) if os.path.exists(f'{OUT}/vt.json') else []
NAMES = {'pagebox-row': '左页', 'trans-row': '右页', 'bookShadow': '书的阴影', 'bookCase': '书壳', 'bookMark': '书签'}
for rec in vtlog:
    lab = f'{"打开" if rec["kind"] == "drawer-open" else "关闭"}书库（{when(rec["t"])}）'
    B = {p['id']: p for p in rec.get('before', [])}; A = {p['id']: p for p in rec.get('after', [])}
    ids = [i for i in B if i in A]
    if not ids: info(f'{lab}：没有书'); continue
    for i in ids:
        for stt, P in (('前', B[i]), ('后', A[i])):
            if P['name'] in ('', 'none', None):
                fail(f'{lab}：{NAMES.get(i, i)}（缩放{stt}）没有单独的过渡名字，留在整窗画面里只淡入淡出，不跟书一起缩放')
    ref = 'trans-row' if 'trans-row' in ids else ids[0]
    rb, ra = B[ref]['r'], A[ref]['r']
    s = ra[2] / rb[2] if rb[2] else 1
    for i in ids:
        b, a = B[i]['r'], A[i]['r']
        if not b[2] or not b[3]: continue
        sx, sy = a[2] / b[2], a[3] / b[3]
        px, py = ra[0] + (b[0] - rb[0]) * s, ra[1] + (b[1] - rb[1]) * s
        err = max(abs(a[0] - px), abs(a[1] - py), abs(a[2] - b[2] * s), abs(a[3] - b[3] * s))
        if err > 2.5:
            fail(f'{lab}：{NAMES.get(i, i)}和书页不按同一比例缩放（书页 ×{s:.3f}，它 ×{sx:.3f}/{sy:.3f}，位置差 {err:.1f} px）')
    an = {x['name']: x for x in rec.get('anims', [])}
    names = {B[i]['name'] for i in ids if B[i]['name'] not in ('', 'none')} | {A[i]['name'] for i in ids if A[i]['name'] not in ('', 'none')}
    clocks = {}
    for nm in names:
        x = an.get(nm)
        if not x: fail(f'{lab}：过渡 {nm} 没有动画'); continue
        clocks.setdefault((round(x['dur']), round(x['delay']), x['easing']), []).append(nm)
    if len(clocks) > 1:
        fail(f'{lab}：书的各部件缩放的时间不同：' + '；'.join(f'{v} 用 {k}' for k, v in clocks.items()))
    for i in ids:
        lb, la = B[i].get('look'), A[i].get('look')
        if lb and la:
            d = float(np.abs(np.array(lb, dtype=np.float32) - np.array(la, dtype=np.float32)).mean())
            if d > 10: fail(f'{lab}：{NAMES.get(i, i)}换了大小后样子变了（平均差 {d:.1f}）')
            else: info(f'{lab}：{NAMES.get(i, i)}缩放前后样子差 {d:.1f}')
    info(f'{lab}：{len(ids)} 个部件，书页 ×{s:.3f}，时间 {list(clocks)}')

# ------------------------------------------------------------------ page turns (app.js turnTo, pagecurl.js)
# A turn is always played, and one at a time: while one is in hand (its pictures being made, or the
# leaf in the air) another asked for is not taken; a turn in the book is the WebGL curl, played for
# its whole length; the stacks change by what was turned. Several leaves turned together (the page
# list): each leaf as long as it is (paper does not stretch), the leaves never nearer than half their
# spacing (one through another), their edges stepping back in order by π·tau a leaf as they come
# round the roll, none below where it lay.
TL = json.load(open(f'{OUT}/turns.json')) if os.path.exists(f'{OUT}/turns.json') else {}
turns, curl = TL.get('turns', []), TL.get('curl', [])
starts = [c for c in curl if c.get('ev') == 'start']; ends = [c for c in curl if c.get('ev') == 'end']
flats = [c for c in curl if c.get('ev') == 'flat']
taken = [x for x in turns if x.get('taken')]
for a, b in zip(taken, taken[1:]):
    if a.get('end') and b['t'] < a['end'] - .01:
        fail(f'翻页还没结束又开始了下一次（{when(b["t"])}）')
mash = [x for x in turns if act_at(x['t']) == 'mash']
if mash:
    nt = sum(1 for x in mash if x.get('taken'))
    (fail if nt != 1 else info)(f'连按 {len(mash)} 次右键：翻了 {nt} 次（应只翻 1 次），{when(mash[0]["t"])}')
for x in taken:
    lab = f'{"跳页" if x.get("n", 1) > 1 else "翻页"} {x["from"]}→{x["ask"]}（{x.get("n")} 张，{when(x["t"])}）'
    if x.get('to') != x['ask']: fail(f'{lab}：没有翻到目标页（停在 {x.get("to")}）'); continue
    if not x.get('book'): continue
    st = [c for c in starts if x['t'] <= c['t'] <= (x.get('end') or 1e18)]
    fl = [c for c in flats if x['t'] <= c['t'] <= (x.get('end') or 1e18)]
    if fl: fail(f'{lab}：没有播放卷页动画，改成了平翻（缺 {fl[0]["why"]} 的页面图）')
    elif not st: fail(f'{lab}：没有播放翻页动画')
    else:
        s0 = st[0]; en = next((c for c in ends if c['t'] >= s0['t']), None)
        if s0['N'] != x.get('n'): fail(f'{lab}：动画里翻的是 {s0["N"]} 张')
        if not en or not en.get('landed'): fail(f'{lab}：动画没有播完就被收起')
        elif en['ran'] < s0['dur'] * .95: fail(f'{lab}：动画只播了 {en["ran"]:.0f} ms（应 {s0["dur"]:.0f} ms）')
        wait = (x.get('ready') or x['t']) - x['t']
        info(f'{lab}：等页面图 {wait:.2f}s，动画 {en["ran"] if en else 0:.0f} ms，{s0["M"]} 层')
    e0, e1, pp = x.get('edges0'), x.get('edges1'), x.get('perPage') or 0
    if e0 and e1 and all(e0) and all(e1) and pp:
        d = x['ask'] - x['from']
        dl, dr = e1[0] - e0[0], e1[1] - e0[1]
        exp = (x.get('n') or abs(d)) * pp * (1 if d > 0 else -1)
        if abs(dl - exp) > 1.5 or abs(dr + exp) > 1.5:
            fail(f'{lab}：书口厚度没有按翻过的张数变化（左 {dl:+.1f} px、右 {dr:+.1f} px，应 {exp:+.1f} / {-exp:+.1f} px）')
# the stacks beside the pages through a turn: each line of a stack is a page's edge, a sharp step
# across it. A stack is never less there than before the turn and after it (its leaves go from one
# side to the other, they do not vanish meanwhile): the strength of those steps in each frame,
# against the frames before and after
leaf_rows = [r for r in frames if r.get('leaf') and r['leaf'].get('box')]
leaf_t = [r['t'] for r in leaf_rows]
def covered(i, box):
    """the fraction of the window box (css px) that lies under an outline of a leaf in the air, in the frame i. A frame is shown a tick or two after the tick
    that drew it (the screencast stamps it when it is composited), and a leaf of a jump goes 150 px and more a frame: the outlines of the ticks from 60 ms
    before the frame's stamp to 20 ms after it are laid together (book.js probeLeaf), not the one nearest"""
    lo = bisect.bisect_left(leaf_t, ts[i] - .06); hi = bisect.bisect_right(leaf_t, ts[i] + .02)
    if lo >= hi: return 0.0
    x0, y0, x1, y1 = box; sc_ = 2
    m = Image.new('L', (max(1, int((x1 - x0) * sc_)), max(1, int((y1 - y0) * sc_))), 0)
    d = ImageDraw.Draw(m)
    for r in leaf_rows[lo:hi]:
        for poly in r['leaf'].get('polys') or []:
            if len(poly) >= 6: d.polygon([((poly[q] - x0) * sc_, (poly[q + 1] - y0) * sc_) for q in range(0, len(poly), 2)], fill=255)
    return float(np.asarray(m).mean() / 255)
def strip_energy(i, box):
    im = Image.open(fs[i]).convert('L'); s_ = im.width / float(os.environ.get('W', 1500))
    x0, y0, x1, y1 = [int(round(v * s_)) for v in box]
    a = np.asarray(im.crop((x0, y0, x1, y1)), dtype=np.float32)
    if a.shape[1] < 3: return None
    g = np.abs(np.diff(a, axis=1)).mean(axis=1)              # per row
    bands = np.array_split(g, 6)
    return [float(b.mean()) for b in bands]
for x in taken:
    if not x.get('book') or not x.get('pages') or not all(x['pages']) or not x.get('end'): continue
    (vl, vt, vr, vb), (rl, rt, rr, rb) = x['pages']
    e0, e1 = x.get('edges0') or [0, 0], x.get('edges1') or [0, 0]
    wl, wr = max(e0[0], e1[0]), max(e0[1], e1[1])
    if wl < 3 and wr < 3: continue
    lab = f'{"跳页" if x.get("n", 1) > 1 else "翻页"} {x["from"]}→{x["ask"]}（{x.get("n")} 张，{when(x["t"])}）'
    i0 = frame_at(x['t']) - 1; i1 = frame_at(x['end'] + .45)
    for name, box, w_ in (('左', (vl - wl, vt + (vb - vt) * .1, vl - .5, vb - (vb - vt) * .1), wl), ('右', (rr + .5, rt + (rb - rt) * .1, rr + wr, rb - (rb - rt) * .1), wr)):
        if w_ < 3 or i0 < 0 or i1 >= len(fs): continue
        B0, B1 = strip_energy(i0, box), strip_energy(i1, box)
        if not B0 or not B1: continue
        ref = [min(a, b) for a, b in zip(B0, B1)]
        worst, at, raw, rawat = 1e9, None, 1e9, None
        for i in range(i0 + 1, i1):
            E = strip_energy(i, box)
            r_ = float(np.median([e / max(rf, 1e-3) for e, rf in zip(E, ref)]))
            if r_ < raw: raw, rawat = r_, i
            # (a leaf lifted over the stack, nearer the eye and so larger, covers it with its own paper for a frame or two: the strip is then the leaf's, not
            # the stack's. A frame with a quarter of the strip or more under a leaf's outline (book.js probeLeaf) is not a measure of the stack)
            if covered(i, box) >= .25: continue
            if r_ < worst: worst, at = r_, i
        cov = f'；被叶片盖住一部分的那些帧里最低 {raw:.0%}（帧 {rawat}）' if rawat is not None and rawat != at else ''
        (fail if worst < .6 else info)(f'{lab}：{name}侧书口在翻页中最弱时只有前后的 {worst:.0%}（帧 {at}）{cov}')

# the stacks' widths beside the pages as the leaves turned together go: no sudden change (a side's
# thickness gone at once as they lift, come back at once as they land), each side changing only as
# the leaves leave it or come down on it, and ending as thick as after the turn
strips = TL.get('strips', [])
for c in starts:
    if c['N'] < 2: continue
    en = next((e['t'] for e in ends if e['t'] >= c['t']), None)
    rows = [r for r in strips if c['t'] - .05 <= r['t'] <= (en or 1e18) + .05]
    lab = f'多张一起翻（{c["N"]} 张，{when(c["t"])}）'
    if not rows: fail(f'{lab}：两侧书口宽度没有记录（没有跟着纸叠变化）'); continue
    for k, nm in (('off', '纸叠离开的一侧'), ('on', '纸叠落下的一侧')):
        v = [r[k] for r in rows]; tot = abs(v[-1] - v[0])
        step = max((abs(b - a) for a, b in zip(v, v[1:])), default=0)
        if tot > 1 and step > max(1.5, .35 * tot):
            fail(f'{lab}：{nm}书口一帧里变了 {step:.1f} px（总共变 {tot:.1f} px），厚度是突然消失或出现的')
        else: info(f'{lab}：{nm}书口 {v[0]:.1f} → {v[-1]:.1f} px，单帧最大变化 {step:.2f} px（{"按画出来的墙量" if all(r.get("drawn") for r in rows) else "按写下的宽度"}）')
    mid = [r for r in rows if .3 <= r['ct'] <= .6]
    if mid and rows and not (c.get('riffle') and not c.get('sim')):          # (the canvas's riffle: the stacks change a leaf at a time; the true book's are measured as drawn)
        if abs(mid[0]['off'] - rows[-1]['off']) > .5: fail(f'{lab}：纸叠在半空时，离开的一侧还没有变成剩下的厚度')
        if abs(mid[0]['on'] - rows[0]['on']) > .5: fail(f'{lab}：纸叠在半空时，落下的一侧已经变厚了')

for c in starts:
    if c['N'] < 2: continue
    if c.get('riffle') and c.get('sim'):             # (the true book's: every leaf measured in every frame, the probe's r.leaf: stretch, under the page, one through the next: above)
        en_ = next((e['t'] for e in ends if e['t'] >= c['t']), 1e18)
        lf_ = [r['leaf'] for r in frames if r.get('leaf') and c['t'] - .05 <= r['t'] <= en_ + .05]
        if not lf_: fail(f'多张逐张翻（{c["N"]} 张，画 {c["M"]} 张，{when(c["t"])}）：叶片没有测量记录'); continue
        g_ = [x['gap'] for x in lf_ if x.get('gap') is not None]
        info(f'多张逐张翻（{c["N"]} 张，画 {c["M"]} 张，{when(c["t"])}）：{len(lf_)} 帧，每片叶子都量过：整行拉伸 ≤{max(x.get("stRow") or 0 for x in lf_) * 100:.4f}%，单段最多多出 {max(x.get("stAbs") or 0 for x in lf_):.3f} px（相对 {max(x["stretch"] for x in lf_) * 100:.1f}%，是书沟墙边 0.35 px 长的短段），穿页 ≤{max(x["pen"] for x in lf_):.2f} px，相邻两片最近 {min(g_) if g_ else float("nan"):.3f} px，相交 {sum(x.get("cross") or 0 for x in lf_)} 处')
        continue
    if c.get('riffle'):                              # (riffled one by one on the canvas: its order is unit tested)
        info(f'多张逐张翻（{c["N"]} 张，画 {c["M"]} 张，{when(c["t"])}）'); continue
    rows = [r for r in curl if 'stretch' in r and c['t'] - .05 <= r['wall'] and r['wall'] <= next((e['t'] for e in ends if e['t'] >= c['t']), 1e18)]
    if not rows: fail(f'多张一起翻（{c["N"]} 张，{when(c["t"])}）：没有测量记录'); continue
    lab = f'多张一起翻（{c["N"]} 张，画 {c["M"]} 层，每层 {c["tau"] * c["N"] / c["M"]:.2f} px，{when(c["t"])}）'
    worst = lambda k, f=max: f([r[k] for r in rows if r.get(k) is not None], default=None)
    if (worst('stretch') or 0) > .3: fail(f'{lab}：纸被拉长或缩短 {worst("stretch"):.2f}%')
    if worst('gap', min) is not None and worst('gap', min) < .5: fail(f'{lab}：相邻两张纸靠得比厚度的一半还近（{worst("gap", min):.2f}），穿过了彼此')
    if (worst('stag') or 0) > .5: fail(f'{lab}：书口错开量和 π·τ·k 差 {worst("stag"):.2f} px')
    if sum(r.get('order', 0) for r in rows): fail(f'{lab}：书口没有按顺序错开（{sum(r.get("order", 0) for r in rows)} 处）')
    if (worst('below') or 0) > .05: fail(f'{lab}：纸落到它原来位置下面 {worst("below"):.2f} px')
    mx = max(rows, key=lambda r: r['d'])
    info(f'{lab}：最厚处层距 {mx["d"]:.2f} px、卷半径 {mx["R"]:.0f} px，书口最多错开 {3.1416 * (c["M"] - 1) * mx["d"]:.0f} px；拉伸 ≤{worst("stretch"):.3f}%，最小间距 {worst("gap", min)}')

# ------------------------------------------------------------------ the frames
G = (12, 16)
cache = {}
def went_dark(before, now, after, by, area): return min(before, after) - now >= .3 * by * area


def L(i):
    if i not in cache:
        cache[i] = np.asarray(Image.open(fs[i]).convert('L').resize((480, 304)), dtype=np.float32)
        if len(cache) > 64: cache.pop(next(iter(cache)))
    return cache[i]
def cells(x):
    h, w = x.shape; gh, gw = h // G[0], w // G[1]
    return x[:gh * G[0], :gw * G[1]].reshape(G[0], gh, G[1], gw).mean(axis=(1, 3))
# (a failed frame and its neighbours side by side, the cells that tripped it outlined, kept when the
# frames are deleted: to see whether it was a flash or only something moving fast)
def evidence(i, m):
    ims = [Image.open(fs[j]).convert('RGB') for j in (i - 1, i, i + 1)]
    w = 900; h = round(ims[0].height * w / ims[0].width)
    ims = [im.resize((w, h)) for im in ims]
    d = ImageDraw.Draw(ims[1])
    for r, q in zip(*np.nonzero(m > 6)):
        d.rectangle([q * w / G[1], r * h / G[0], (q + 1) * w / G[1] - 1, (r + 1) * h / G[0] - 1], outline=(255, 40, 40))
    sheet = Image.new('RGB', (w * 3 + 8, h), (255, 255, 255))
    for k, im in enumerate(ims): sheet.paste(im, ((w + 4) * k, 0))
    sheet.save(f'{OUT}/evidence_{i:05d}.jpg', quality=88)
# (where the leaves are on the window in a frame: the union of their boxes over the frame and its neighbours, a margin of 60 px for the shadow they throw)
def leaf_box(i, pad=60):
    bs = [leaf_rows[k]['leaf']['box'] for k in range(bisect.bisect_left(leaf_t, ts[max(0, i - 1)] - .03), bisect.bisect_right(leaf_t, ts[min(len(ts) - 1, i + 1)] + .03))]
    return [min(b[0] for b in bs) - pad, min(b[1] for b in bs) - pad, max(b[2] for b in bs) + pad, max(b[3] for b in bs) + pad] if bs else None
COMB = 30                                  # (px a frame the leaves go at least, for their comb to be sampled across its period: the leaves of a jump are 70-100 px apart)
def leaf_speed(i):
    """the furthest any point of the leaves moved between two frames drawn, px, over the frames i-1 .. i+1 (book.js probeLeaf)"""
    lo, hi = bisect.bisect_left(leaf_t, ts[max(0, i - 1)] - .03), bisect.bisect_right(leaf_t, ts[min(len(ts) - 1, i + 1)] + .03)
    return max([leaf_rows[k].get('jump', {}).get('leaf', 0) for k in range(lo, hi)], default=0)
PERIOD = 60                                # (px the leaves of a slowed jump go, from the frame before to the frame after, for the comb to come round on itself)
def leaf_went(i):
    """how far the leaves went from the frame recorded before i to the one after it, px: the steps of the frames drawn between, the furthest point of each"""
    lo, hi = bisect.bisect_right(leaf_t, ts[max(0, i - 1)]), bisect.bisect_right(leaf_t, ts[min(len(ts) - 1, i + 1)])
    return sum(leaf_rows[k].get('jump', {}).get('leaf', 0) for k in range(lo, hi))
def outside_cells(m, box):
    """how many of the cells that flashed (m > 6) lie wholly outside the box (window css px; none: all of them)"""
    WW, HH = float(os.environ.get('W', 1500)), float(os.environ.get('H', 950)); n_ = 0
    for r_, q_ in zip(*np.nonzero(m > 6)):
        x0, x1, y0, y1 = q_ * WW / G[1], (q_ + 1) * WW / G[1], r_ * HH / G[0], (r_ + 1) * HH / G[0]
        if not box or x1 < box[0] or x0 > box[2] or y1 < box[1] or y0 > box[3]: n_ += 1
    return n_
step_rows = []
for k in range(len(acts) - 1):
    name, t0 = acts[k]; t1 = acts[k + 1][1]
    idx = [i for i in range(len(ts)) if t0 - .05 <= ts[i] < t1]
    if len(idx) < 3: step_rows.append((name, len(idx), 0, [], [])); continue
    flashes, dips, big = [], [], 0.0
    for i in range(max(1, idx[0]), min(len(fs) - 2, idx[-1]) + 1):
        a, b, c = L(i - 1), L(i), L(i + 1)
        x = cells(np.abs(b - a)); y = cells(np.abs(c - b)); z = cells(np.abs(c - a))
        # (a flash: much of the window, not a narrow thing moving fast between two frames, the turning
        # leaf's shadow passing a cell: those are counted, not failed)
        fm = np.minimum(x, y) - z
        s = float(fm.max()); area = float((fm > 6).mean())
        if s > 6: flashes.append((i, round(s, 1), round(area, 2)))
        dm = np.minimum(cells(a), cells(c)) - cells(b)
        dk = float(dm.max()); darea = float((dm > 6).mean())
        if dk > 6: dips.append((i, round(dk, 1), round(darea, 2)))
        big = max(big, float(x.max()))
    step_rows.append((name, len(idx), big, flashes, dips))
    # (a jump's leaves go over as a comb: six sheets a leaf's width or two apart, each frame 50-100 px on. Sampled every 17-50 ms the comb's picture
    # now and then comes round to the one of two frames before, the frame between differing from both: a flash by this test, though the leaves' own
    # positions run smoothly (the contact sheet of frames 492-503 of a jump, s8: each leaf's front edge a step further on in every frame). So a flash of a jump
    # at real speed that lies inside the leaves' own box (and a margin: their shadow), over less than 40% of the window, while the leaves go at a comb's pace
    # (COMB px a frame: its period), is noted, however strong (a comb's stripes are paper against shadow, 90-130 a cell), to be looked at slowed: run.sh plays
    # the jumps once more at TTSLOW=6, where the leaves are slow and every flash is a fail. A flash outside that box, or wide, or while the leaves are slow, is a fail all the same)
    # (slowed too: the recording drops frames there as well, and the leaves went a comb's period between two 180 ms apart. How far they went tells, below)
    slow = bool(os.environ.get('TTSLOW')); alias = name.startswith('jump')
    for i, s, ar in flashes:
        if ar >= .2 and not skipped(ts[i]):
            a, b, c = L(i - 1), L(i), L(i + 1)
            m_ = np.minimum(cells(np.abs(b - a)), cells(np.abs(c - b))) - cells(np.abs(c - a))
            evidence(i, m_)
            msg = f'闪一帧（大片画面只在这一帧不同）：{name}，帧 {i}，强度 {s}，面积 {ar:.0%}（evidence_{i:05d}.jpg）'
            # (the eye swung over the shelves: the frames before and after differ from each other nearly everywhere, and rows of books alike come
            # round on one another in some cells. A flash is a frame unlike two that are alike; one that falls within a swing is told by its light)
            moved = float((cells(np.abs(c - a)) > 6).mean()); la, lb, lc = (float(f_.mean()) for f_ in (a, b, c))
            if not alias and moved > .6 and min(la, lc) - 3 <= lb <= max(la, lc) + 3:
                info(f'镜头横移时一排排的书对上了，前后两帧有 {moved:.0%} 的画面不同，亮度没有突变：{name}，帧 {i}（evidence_{i:05d}.jpg）'); continue
            if not alias and dropped(i): warn(msg + '——录制在这里停过，画面在这期间走了一段，看不出来是不是'); continue
            if not alias: fail(msg); continue
            out_, sp_ = outside_cells(m_, leaf_box(i)), leaf_speed(i)
            if ar > .4 or out_ >= 2: fail(msg + f'——{"面积超过 40%" if ar > .4 else "在叶片的范围之外"}（{out_} 格在叶片的框外）：不是叶片梳齿的混叠')
            elif slow and leaf_went(i) >= PERIOD: info(msg + f'——慢放的录制在这里漏了帧，前后两帧之间叶片走了 {leaf_went(i):.0f} px（满一个齿距），采样混叠，且都在叶片的框内')
            elif sp_ < COMB: fail(msg + f'——叶片此刻只走了 {sp_:.0f} px/帧（梳齿的齿距 {COMB} px 以上才会混叠）：不是混叠')
            else: info(msg + f'——叠翻的叶片排成梳齿，叶片这几帧走了 {sp_:.0f} px/帧（> {COMB}，近齿距），采样混叠，且都在叶片的框内、面积不到 40%；TTSLOW=6 慢放复核')
    # (and a flash of less than a fifth of the window that lies outside the leaves' box and their shadow's margin, two cells or more: there is nothing there that
    # moves with the leaves, so it is a stripe, a frame or a light coming and going, not the leaf's shadow or its comb: a fail)
    for i, s, ar in flashes:
        if ar < .2 and not skipped(ts[i]) and leaf_box(i):
            a, b, c = L(i - 1), L(i), L(i + 1)
            m_ = np.minimum(cells(np.abs(b - a)), cells(np.abs(c - b))) - cells(np.abs(c - a))
            out_ = outside_cells(m_, leaf_box(i))
            if out_ >= 2:
                evidence(i, m_); fail(f'闪一帧（局部，不在叶片的范围里）：{name}，帧 {i}，强度 {s}，面积 {ar:.0%}，{out_} 格在叶片的框外（evidence_{i:05d}.jpg）')
    for i, s, ar in dips:
        if ar >= .2 and not skipped(ts[i]):
            # (the eye swung fast and few frames caught of it: dark things, trees and the gaps over books, pass over a cell in one frame and
            # leave it. A light that fails takes from the whole window, and it comes out darker than both its neighbours)
            if not went_dark(*(float(L(k).mean()) for k in (i - 1, i, i + 1)), s, ar):
                info(f'镜头快移时暗物扫过，整窗亮度没有变暗：{name}，帧 {i}，强度 {s}，面积 {ar:.0%}（evidence_{i:05d}.jpg）'); continue
            msg = f'暗一帧（大片画面只在这一帧变暗）：{name}，帧 {i}，强度 {s}，面积 {ar:.0%}（evidence_{i:05d}.jpg）'
            if dropped(i): warn(msg + '——录制在这里停过，画面在这期间走了一段，看不出来是不是')
            else: fail(msg)
            evidence(i, np.minimum(cells(L(i - 1)), cells(L(i + 1))) - cells(L(i)))
    loc = [f for f in flashes if f[2] < .2] + [d for d in dips if d[2] < .2]
    if loc: info(f'{name}：{len(loc)} 处局部单帧变化（快速移动的东西经过，如翻页的纸和阴影；需要时看 step 截图），最强在帧 {max(loc, key=lambda f: f[1])[0]}')

# pauses: the book in play (a step of its play under way) but nothing on the window moving
evs = sorted(events, key=lambda e: e['t'])
play = []
for j, e in enumerate(evs):
    if e['ev'] in ('pics', 'mount'): continue
    if e['ev'] in ('gone', 'c-gone', 'browse'): continue            # (the case looked at: still until asked)
    t1 = evs[j + 1]['t'] if j + 1 < len(evs) else e['t']
    play.append((e['ev'], e['t'], t1))
def drew(a, b):
    """Did what the page drew go on moving between a and b (its own record of every frame, where each part was seen), so that it was the recording that
    stood still?"""
    l = [r for r in frames if a <= r['t'] <= b]
    t = [a] + [r['t'] for r in l] + [b]
    return len(l) > 5 and max(y - x for x, y in zip(t, t[1:])) < .25 and len({json.dumps(r.get('jump')) for r in l}) > .7 * len(l)
def stood(name, a, b):
    d = drew(a, b)
    (info if d else warn)(f'动画中停住 {b - a:.2f}s 不动：阶段 {name}，{when(a)}' + ('（页面一直在画，停的是录制）' if d else ''))
for name, t0, t1 in play:
    if name == 'door': continue                          # (the door shut while all is got ready: still on purpose)
    idx = [i for i in range(len(ts)) if t0 <= ts[i] < t1]
    still = 0; s0 = None
    for i in idx[1:]:
        # (a frame is sent only when the window changes: a long gap between two is stillness too)
        d = float(np.abs(L(i) - L(i - 1)).mean())
        if d < .05 or ts[i] - ts[i - 1] > .6:
            if s0 is None: s0 = ts[i - 1]
            still = ts[i] - s0
        if d >= .05:
            if s0 is not None and still > .6: stood(name, s0, s0 + still)
            s0 = None; still = 0
    if idx and t1 - ts[idx[-1]] > .8 and name not in ('handoff',): stood(name, ts[idx[-1]], t1)

# the handoff: the scene's last picture against the page's first
def crop_box(r, pad=20, scale=None):
    x0, y0, x1, y1 = r['box']
    return [x0 - pad, y0 - pad, x1 + pad, y1 + pad]
def blurred(d, sg):
    k = np.exp(-.5 * (np.arange(-int(3 * sg + 1), int(3 * sg + 1) + 1) / sg) ** 2); k /= k.sum()
    for ax in (0, 1): d = np.apply_along_axis(lambda v: np.convolve(v, k, 'same'), ax, d)
    return d
hand = []
for e in evs:
    if e['ev'] != 'unmount': continue
    g = next((x for x in evs if x['ev'] == 'gone' and x['t'] > e['t']), None)
    if not g: continue
    # (the page's first picture: what the window shows just after the scene is gone, the last frame
    # by then: a frame is sent only when the window changes, the next one may be a turn's)
    i0 = frame_at(e['t']) - 1; i1 = max(0, bisect.bisect_right(ts, g['t'] + .05) - 1)
    last = [r for r in frames if r['t'] <= e['t'] and 'box' in r]
    if not last or i0 < 0 or i1 >= len(fs): continue
    A = np.asarray(Image.open(fs[i0]).convert('RGB'), dtype=np.float32)
    Bm = np.asarray(Image.open(fs[i1]).convert('RGB'), dtype=np.float32)
    sx = A.shape[1] / 1500 if 'W' not in os.environ else A.shape[1] / float(os.environ['W'])
    x0, y0, x1, y1 = [int(round(v * sx)) for v in crop_box(last[-1])]
    x0, y0 = max(0, x0), max(0, y0)
    D = np.abs(A[y0:y1, x0:x1] - Bm[y0:y1, x0:x1]).mean(axis=2)
    mean, p99 = float(D.mean()), float(np.percentile(D, 99.5))
    hand.append((when(e['t']), mean, p99, i0, i1))
    # (what is seen as a jump: the page a pixel off, or its light another; type only gone from soft to sharp as the page takes over is neither, and on a page
    # full of ruled lines came to a mean of 4. Both pictures softened alike, a shift of one pixel is 19-20 and 1.8-2.7, sharpening alone under 9 and 1.0)
    sg = 1.5 * (x1 - x0) / 1200
    S_ = np.abs(blurred(A[y0:y1, x0:x1].mean(axis=2) - Bm[y0:y1, x0:x1].mean(axis=2), sg))
    smean, s99 = float(S_.mean()), float(np.percentile(S_, 99.5))
    trip = Image.new('RGB', ((x1 - x0) * 3, y1 - y0))
    trip.paste(Image.fromarray(A[y0:y1, x0:x1].astype(np.uint8)), (0, 0))
    trip.paste(Image.fromarray(Bm[y0:y1, x0:x1].astype(np.uint8)), (x1 - x0, 0))
    trip.paste(Image.fromarray(np.clip(D * 6, 0, 255).astype(np.uint8)).convert('RGB'), (2 * (x1 - x0), 0))
    trip.thumbnail((3600, 1400)); trip.save(f'{OUT}/handoff_{len(hand)}.jpg', quality=88)
    # (on a busy machine the recorder drops the scene's last frames: what is left to compare is of the camera a hair short of its place, which the page
    # is then said to have jumped to. The probe tells: a gap in the recording, the camera not there yet at the last frame recorded, and there in two or more drawn after it)
    here = lambda r: abs(r.get('zoom', 1) - last[-1].get('zoom', 1)) < 2e-4 and max(abs(a - b) for a, b in zip(r['box'], last[-1]['box'])) < .5
    shown = [r for r in last if r['t'] <= ts[i0] - .03]
    lost = bool(shown) and not here(shown[-1]) and ts[i1] - ts[i0] > .08 and sum(here(r) for r in last if r['t'] > ts[i0] - .03) >= 2
    # (ONLY=jumps, run.sh's slowed second run: the book opened cold, without the pinch tab's run before it that had its pictures made: the scene's last picture
    # is of the low-resolution stand-ins, the page's the finished ones. The opening is checked in the first run, which is warm: noted here, not failed)
    (info if JUMPS_ONLY else warn if lost and (smean > 1.7 or s99 > 14) else fail if smean > 1.7 or s99 > 14 else warn if smean > 1.2 or mean > 5 else info)(
        f'交接（三维画面 → 页面）{when(e["t"])}：平均差 {mean:.2f}，99.5% 分位 {p99:.0f}；柔化后 {smean:.2f} / {s99:.0f}（帧 {i0} → {i1}，handoff_{len(hand)}.jpg）' + ('——镜头的最后几帧没有录到，没法比' if lost else '') + ('——只跑跳页的冷启动，不判定' if JUMPS_ONLY and (smean > 1.2 or s99 > 14) else ''))

# and the other way: the page's last picture against the scene's first laid over it (a book put
# away from reading, or the bookcase gone to), before the camera moves
n_ = 0
for e in evs:
    if e['ev'] not in ('c-rise', 's-up'): continue
    r = next((r for r in frames if r['t'] >= e['t'] - .02 and 'box' in r), None)
    i1 = frame_at(e['t'] + .02) - 1; i0 = frame_at(e['t'] - .42) - 1
    if not r or i0 < 0 or i1 <= i0: continue
    A = np.asarray(Image.open(fs[i0]).convert('RGB'), dtype=np.float32)
    Bm = np.asarray(Image.open(fs[i1]).convert('RGB'), dtype=np.float32)
    sx = A.shape[1] / float(os.environ.get('W', 1500))
    x0, y0, x1, y1 = [int(round(v * sx)) for v in crop_box(r)]
    x0, y0 = max(0, x0), max(0, y0)
    D = np.abs(A[y0:y1, x0:x1] - Bm[y0:y1, x0:x1]).mean(axis=2)
    mean, p99 = float(D.mean()), float(np.percentile(D, 99.5))
    n_ += 1
    trip = Image.new('RGB', ((x1 - x0) * 3, y1 - y0))
    trip.paste(Image.fromarray(A[y0:y1, x0:x1].astype(np.uint8)), (0, 0))
    trip.paste(Image.fromarray(Bm[y0:y1, x0:x1].astype(np.uint8)), (x1 - x0, 0))
    trip.paste(Image.fromarray(np.clip(D * 6, 0, 255).astype(np.uint8)).convert('RGB'), (2 * (x1 - x0), 0))
    trip.thumbnail((3600, 1400)); trip.save(f'{OUT}/takeover_{n_}.jpg', quality=88)
    (fail if mean > 3 or p99 > 60 else warn if mean > 1.2 else info)(
        f'接手（页面 → 三维画面）{when(e["t"])}：平均差 {mean:.2f}，99.5% 分位 {p99:.0f}（帧 {i0} → {i1}，takeover_{n_}.jpg）')

# ------------------------------------------------------------------ sheets
def sheet(idx, boxes, name, cols=6, tw=520):
    if not idx: return
    ims = []
    for i, b in zip(idx, boxes):
        im = Image.open(fs[i]); s = im.width / float(os.environ.get('W', 1500))
        c = im.crop(tuple(int(v * s) for v in b)) if b else im
        c = c.resize((tw, int(c.height * tw / c.width)))
        ImageDraw.Draw(c).text((4, 4), str(i), fill=(255, 0, 0))
        ims.append(c)
    th = max(c.height for c in ims); rows = (len(ims) + cols - 1) // cols
    S = Image.new('RGB', (tw * cols, th * rows), (40, 40, 40))
    for k, c in enumerate(ims): S.paste(c, ((k % cols) * tw, (k // cols) * th))
    S.save(f'{OUT}/{name}', quality=86)
# the gutter through each opening and closing: close up round the spine, from the cover rising to the handoff
opens, k = [], 0
for j, e in enumerate(evs):
    if e['ev'] in ('carry', 'c-rise'):
        end = next((x['t'] for x in evs[j + 1:] if x['ev'] in ('unmount', 'c-gone', 'browse', 's-take', 'p-put', 's-put')), None)
        if end: opens.append((e['ev'], e['t'], end))
for n_, (kind, t0, t1) in enumerate(opens):
    # (the spine upright on the window: lying across it, a crop round it is no picture of the gutter)
    rows = [r for r in frames if t0 <= r['t'] <= t1 and 'spine' in r and abs(r['spine'][1][1] - r['spine'][0][1]) > 80]
    if not rows: continue
    pick = [rows[int(i * (len(rows) - 1) / 35)] for i in range(36)]
    idx, boxes = [], []
    for r in pick:
        (sx0, sy0), (sx1, sy1) = r['spine']
        cx = (sx0 + sx1) / 2; hh = abs(sy1 - sy0)
        idx.append(frame_at(r['t'] + .02)); boxes.append([cx - hh * .32, min(sy0, sy1) - 30, cx + hh * .32, max(sy0, sy1) + 30])
    sheet(idx, boxes, f'gutter_{n_ + 1}_{"open" if kind == "carry" else "close"}.jpg', cols=9, tw=300)
    # the same, the head of the gutter closer still (text by the spine)
    boxes2 = [[b[0] + (b[2] - b[0]) * .2, b[1], b[2] - (b[2] - b[0]) * .2, b[1] + (b[3] - b[1]) * .35] for b in boxes]
    sheet(idx[::2], boxes2[::2], f'gutterhead_{n_ + 1}_{"open" if kind == "carry" else "close"}.jpg', cols=6, tw=420)
for k in range(len(acts) - 1):
    name, t0 = acts[k]; t1 = acts[k + 1][1]
    idx = [i for i in range(len(ts)) if t0 <= ts[i] < t1]
    if not idx: continue
    pick = [idx[int(i * (len(idx) - 1) / 23)] for i in range(min(24, len(idx)))]
    sheet(sorted(set(pick)), [None] * len(pick), f'step_{k + 1:02d}_{name.split(":")[0]}.jpg', cols=6, tw=420)

# pinched in, in a tab of its own (drive.mjs): the window against the same part of it before,
# enlarged; in blocks of 1/16 of the window, the mean difference (both softened alike: the one
# enlarged is soft): a block undrawn, or drawn from elsewhere, differs by tens
if os.path.exists(f'{OUT}/zoom.png') and os.path.exists(f'{OUT}/unzoomed.png'):
    from PIL import ImageFilter
    vv = json.load(open(f'{OUT}/pinch.json'))
    za = Image.open(f'{OUT}/zoom.png').convert('L'); u_ = Image.open(f'{OUT}/unzoomed.png').convert('L')
    k_ = u_.width / float(os.environ.get('W', 1500))
    zb = u_.crop(tuple(round(v * k_) for v in (vv['x'], vv['y'], vv['x'] + vv['w'], vv['y'] + vv['h']))).resize(za.size, Image.BICUBIC)
    soft = lambda im: np.asarray(im.resize((480, 304), Image.BOX).filter(ImageFilter.GaussianBlur(2)), dtype=np.float32)
    d_ = cells(np.abs(soft(za) - soft(zb))); bad = float((d_ > 12).mean())
    Image.fromarray(np.hstack([np.asarray(za.convert('RGB').resize((900, 570))), np.asarray(zb.convert('RGB').resize((900, 570)))])).save(f'{OUT}/pinch.jpg', quality=85)
    msg = f'双指放大 {vv["s"]:.2f} 倍后画面残缺：{bad:.0%} 的格子和放大前该处不同（最大 {d_.max():.0f}），pinch.jpg 左为屏幕、右为放大前'
    if bad > .02: fail(msg)
    else: info(f'双指放大 {vv["s"]:.2f} 倍：画面完整（差异最大的格子 {d_.max():.1f}）')

# ------------------------------------------------------------------ report
md = ['# 书本动画检查报告', '', f'帧数 {len(fs)}，探针记录 {len(frames)} 帧。', '']
md += ['## 失败', ''] + ([f'- {s}' for s in FAIL] or ['- 无']) + ['']
md += ['## 警告', ''] + ([f'- {s}' for s in WARN] or ['- 无']) + ['']
md += ['## 信息', ''] + [f'- {s}' for s in INFO] + ['']
md += ['## 步骤', '', '| 步骤 | 帧数 | 最大单格变化 | 闪（成片/全部） | 暗（成片/全部） |', '|---|---|---|---|---|']
md += [f'| {n} | {c} | {b:.0f} | {sum(1 for x in f if x[2] >= .2)}/{len(f)} | {sum(1 for x in d if x[2] >= .2)}/{len(d)} |' for n, c, b, f, d in step_rows]
md += ['', '## 动画阶段（book.js）', '']
for e in evs: md.append(f'- {e["ev"]}：{when(e["t"])}')
# per stage extremes from the probe
md += ['', '## 各阶段极值', '', '| 阶段 | 帧 | 书签穿入 px | 右页最窄比例 | 左页最窄比例 | 右页最宽比例 | 左页最宽比例 | 右折回 | 交叉 |', '|---|---|---|---|---|---|---|---|---|']
from collections import OrderedDict
st = OrderedDict()
for r in frames:
    if r.get('st'): st.setdefault(r['st'], []).append(r)
for s_, rs in st.items():
    g = lambda k, f=max: f([r[k] for r in rs if r.get(k) is not None], default=None)
    fmt = lambda v: '-' if v is None else f'{v:.2f}'
    md.append(f'| {s_} | {len(rs)} | {fmt(g("markPen"))} | {fmt(g("sqR", min))} | {fmt(g("sqL", min))} | {fmt(g("wideR"))} | {fmt(g("wideL"))} | {fmt(g("foldR"))} | {fmt(g("cross"))} |')
open(f'{OUT}/report.md', 'w').write('\n'.join(md) + '\n')
print('\n'.join(md))
print(f'\nFAIL {len(FAIL)}  WARN {len(WARN)}')
sys.exit(1 if FAIL else 0)
