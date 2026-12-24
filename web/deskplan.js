// Where the open book lies in the window, how large it is drawn, and which of the desk's things are
// put beside it. The desk is seen from straight above at one scale: the largest book it has to hold
// (the guide, 216 x 276 mm) about as large as the window lets it, every other as much smaller as it
// really is ('fill': each as large as the window lets it). Beside the book lies the watch, and beyond
// the watch, close by, the two crystals, the great one above, the small one below; the book is moved
// to the far side and down to make them room. Short of room, a crystal lies partly out of the window,
// part of it always in sight.
//
// A slide deck (page.deck) is not a book: one landscape sheet lies on the desk, the sheets read lying
// in a pile that peeks out beyond it on the left; it is laid in the middle of the window's height and
// as large as the window lets it, with room left beside it for the watch and the crystals where there
// is room (the sheet then smaller), else as large as it will go (z: 'fill') and they lie partly out of the window.
//
// Places are in desk mm from the middle of the open book (x right, y up): where the study has them
// too (book.js: the book is always at the desk's middle). A deck's is its top sheet's middle.
const DeskPlan = (() => {
  // mm: its column; how far it reaches from its middle, up its chain and down (watch.js,
  // EXTENT: the whole of it, so that nothing is set down on the chain); where its middle lies from the
  // book's (a little toward the reader: the chain clear of the great crystal's stand)
  const WATCH = { w: 58, up: 108, down: 26, mid: -22, off: 0 };
  // the crystals (crystal.js): how far their points reach (mm), and how high up the book's side wanted
  // (z: how high their middles are over the desk, mm: crystal.js, where() — both on their stands)
  const STARS = [{ id: 'crystal0', r: 50, y: 62, z: 68.7 }, { id: 'crystal1', r: 36, y: -66, z: 48.6 }];
  // the eye over a deck's sheet, in sheet heights (book.js, pose): far further than a book's (2 or 3), for a landscape sheet's sides lie far from
  // the middle that the eye is over, and what stands on the desk out there is seen slantwise as far as that and its height: the great crystal, 63 mm
  // over its stand, 270 mm out, leant 16 mm off it at 8 sheet heights (nearly half the stand's radius), 6 at 20, where it still sits on it
  const EYE = 20;
  // where one lies if no part of it can be in the window: at the mat's far left, found in the study
  const HOME = { crystal0: [-338, 150], crystal1: [-342, -70] };
  const GAP = 7;                                         // px left at the window's edges
  const VIS = [.32, .16];                                // as much of one in sight as can be had
  const PEEK = 36;                                       // mm left beyond the watch for them, even by the largest book

  // whether a window is wide enough for the watch to lie beside the book at all
  const wide = (W, H) => W >= 1000 && W >= H * 1.2;
  // px a mm of the desk: the largest book, open (its boards and leaves' edges with it), the watch's
  // column beside it and a little beyond, just filling the window. One scale for every book laid out in it
  const LARGEST = { w: 216, h: 276, edge: .09 };
  const open = ({ w, h, edge }) => [2 * (w * (1 + edge) + h / 96), h + 2 * h / 96];   // mm across, down
  // (a deck: how much of the pile of read sheets shows beyond the top one, a share of a sheet's width; and the thickness of the stack, mm)
  const PILE = .06, THICK = 4;   // (a strip of the pile, not a sixth of the last slide with its words: it read as a second, cut-off page)
  const deckOf = ({ w, h }) => ({ l: w / 2 + PILE * w, r: w / 2 + THICK, bh: h + 2 * THICK });   // (mm from the sheet's middle: left, right; down)
  function full(W, H, top = 0, roomy = wide(W, H)) {
    const [bw, bh] = open(LARGEST);
    return Math.min((H - top - 2 * GAP) / bh, (W - 2 * GAP) / (bw + (roomy ? WATCH.w + PEEK : 0)));
  }

  // The place nearest `want` for a thing reaching r: clear of what lies there (rects [x0, y0, x1, y1],
  // discs [x, y, r]), and at least the share vis of it (its square's) within win [x0, y0, x1, y1];
  // null if there is none. (All desk mm, y up)
  function settle(want, r, { win, rects = [], discs = [] }, vis = VIS[0]) {
    const air = r * .92;                                 // (a point's tip over an edge goes unseen)
    const across = (a, b, x) => Math.max(0, Math.min(b, x + r) - Math.max(a, x - r)) / (2 * r);
    const share = (x, y) => across(win[0], win[2], x) * across(win[1], win[3], y);
    const clear = (x, y) => rects.every(([a, b, c, d]) => Math.hypot(x - Math.max(a, Math.min(c, x)), y - Math.max(b, Math.min(d, y))) >= air)
      && discs.every(([a, b, q]) => Math.hypot(x - a, y - b) >= air + q);
    if (share(...want) >= vis && clear(...want)) return want;
    let best = null, least = Infinity;
    for (let y = win[1] - r; y <= win[3] + r; y += 3) {
      for (let x = win[0] - r; x <= win[2] + r; x += 3) {
        const far = Math.hypot(x - want[0], y - want[1]);
        if (far >= least) continue;
        const seen = share(x, y);
        // (of places about as near, the one more in sight; on the same half, above or below, if it can)
        const cost = far + (1 - seen) * r * 1.5 + (y * want[1] < 0 ? r * 2 : 0);
        if (cost < least && seen >= vis && clear(x, y)) { best = [x, y]; least = cost; }
      }
    }
    return best;
  }
  // (as much in sight as can be had)
  const settled = (want, r, around) => settle(want, r, around, VIS[0]) || settle(want, r, around, VIS[1]);

  // page: { w, h (mm), edge (the leaves' stacks showing beside a page, a share of its width) }
  // W, H: the window's part the book is laid out in (px), top: what covers its head; across: the
  // whole window's width (the drawer open, the part left is narrow, the desk no narrower: the watch
  // keeps its place)
  // watch: { side: 'left' | 'right', at: [x, y] | null (where it was set down, desk mm) }, or null
  // moved: { crystal0: [x, y], ... } those set down by hand
  // rest: what covers its head while the drawer is shut
  //
  // The drawer open takes a third of the window. The desk stays as it is, everything on it where it lay, and is only moved aside, as far as
  // the book needs to be clear of the drawer; the book is drawn smaller only if it has no room at that. (It was laid out anew in what was left,
  // the watch's column with it: the print a quarter smaller, in a small window nearly half, each time one looked something up.)
  function plan(o) {
    const { W, H, top = 0, rest = top, page, across = W } = o;
    if (W >= across || page.deck) return lay(o);
    const p = lay({ ...o, W: across, top: rest }), [bw, bh] = open(page), mark = page.h * .174, right = o.watch?.side !== 'right';
    const s = Math.min(p.s, (W - 2 * GAP) / bw, (H - top - 2 * GAP) / bh), half = bw / 2 * s;
    // (the bookmark beside it kept in sight too, where there is room for it)
    const spine = Math.round(Math.max(GAP + half, Math.min(p.spine, W - GAP - half - (right ? mark * s : 0))));
    const cy = Math.round(p.cy + (p.s - s) * bh / 2 + Math.max(0, top + GAP - (p.cy + (p.s - s) * bh / 2 - bh * s / 2)));
    // (shut: how it lies with the drawer shut, for what is aimed at a place in the window: lamp.js)
    return { ...p, s, spine, cy, pad: padOf(W, H, top, spine, cy), shut: { s: p.s, spine: p.spine, cy: p.cy } };
  }
  // the reader's own padding that has the book's middle there
  function padOf(W, H, top, spine, cy) {
    const pad = { left: Math.max(0, 2 * spine - W), right: Math.max(0, W - 2 * spine), top: Math.max(top, 2 * cy - H) };
    pad.bottom = Math.max(0, pad.top - (2 * cy - H));
    return pad;
  }
  function lay({ W, H, top = 0, page, fill = false, watch = null, moved = {}, across = W }) {
    const deck = page.deck ? deckOf(page) : null;
    const [bw, bh] = deck ? [deck.l + deck.r, deck.bh] : open(page);    // mm, the open book (a deck with its pile)
    const roomy = wide(across, H);
    const column = watch && !watch.at && roomy ? WATCH.w : 0;
    const dir = watch?.side === 'right' ? -1 : 1;         // (1: things to the left, the book to the right)
    // how far the book reaches from its middle toward the things (near) and away from them (far), mm
    const reachL = deck ? deck.l : bw / 2, reachR = deck ? deck.r : bw / 2;
    const nearMm = dir > 0 ? reachL : reachR, farMm = dir > 0 ? reachR : reachL;
    // (a deck keeps its crystals in sight, beside it: both of them one column the width of the great one, from the sheet's near edge)
    // (and seen from where the eye is, a crystal's middle is further out than the desk's mm have it, by f: its place and size)
    // (each its own: the one nearer the desk is seen drawn out less)
    const eyeD = page.h * EYE, fs = STARS.map((c) => (deck ? eyeD / (eyeD - c.z) : 1));
    const room = deck && !fill && roomy ? Math.max(0, ...STARS.map((c, i) => fs[i] * (nearMm + column + 4 + c.r * 2) + 4)) - (nearMm + column) : 0;
    const sFit = Math.max(.1, Math.min((W - 2 * GAP) / (bw + column + room), (H - top - 2 * GAP) / bh));
    const s = fill || deck ? sFit : Math.min(full(W, H, top, roomy), sFit);
    const bookW = bw * s, bookH = bh * s;
    const mark = deck ? 0 : page.h * .174;               // (the bookmark laid aside, on the far side)

    // beyond the watch's column (mm out from the book's middle), where the crystals are wanted
    const out = nearMm + column + 4;
    const wants = STARS.map((c) => moved[c.id] || [-dir * (out + c.r), c.y]);

    // the book, with the watch and the crystals before it, as one in the middle; short of room, moved
    // to the far side (the end of the bookmark then past the window's edge)
    const near = Math.max(nearMm + column, ...(roomy ? STARS.map((c, i) => fs[i] * (out + 2 * c.r)) : [])) * s;
    const far = (farMm + mark) * s;
    const spare = W - 2 * GAP - near - far;
    let spine = spare >= 0 ? GAP + near + spare * .55 : Math.max(GAP + (nearMm + column) * s, W - GAP - (farMm + mark * .6) * s);
    if (!roomy) spine = deck ? GAP + nearMm * s + (W - 2 * GAP - bookW) / 2 : W / 2;      // (a deck: its pile on the near side, the block in the middle, not the sheet)
    // (down toward the reader, the room above it for the great crystal and the lamp's light)
    let cy = roomy && !deck ? H - GAP - bookH / 2 - Math.max(0, Math.min(26, (H - top - 2 * GAP - bookH) / 2)) : (top + H) / 2;
    if (dir < 0) spine = W - spine;
    spine = Math.round(spine); cy = Math.round(cy);

    // the watch: in its column beside the book; or where it was set down. The eye over the book is 3
    // page heights up and the table page.deep under the page (book.js, pose): what lies on it is seen
    // drawn in toward the book's middle, and lies so much farther out, not under the case
    const lie = 1 + Math.max(0, (page.deep || 0) - 6) / (3 * page.h);
    const wx = (-dir * (nearMm + WATCH.w / 2) - WATCH.off) * lie, wy = WATCH.mid * lie;
    const at = watch ? watch.at || [Math.round(wx), Math.round(wy)] : null;
    // what the crystals are not to lie on: the open book, the bookmark beside it, the watch
    const winOf = (f) => [-spine / s / f, (cy - H) / s / f, (W - spine) / s / f, (cy - top) / s / f];
    const wins = fs.map(winOf), win = wins[0];
    const rects = [[-reachL, -bh / 2, reachR, bh / 2],
      [Math.min(dir * farMm, dir * (farMm + mark)), -page.h / 4, Math.max(dir * farMm, dir * (farMm + mark)), page.h / 3]];
    if (at && (watch.at || column)) rects.push([at[0] - 25, at[1] - WATCH.down, at[0] + 25, at[1] + WATCH.up]);
    // nor before the book or the watch, toward the reader: a crystal standing there, seen from the
    // study's chair, hid the page or the strap behind it (short of room it keeps its home, far out)
    const before = (x0, x1, y) => rects.push([x0, y - 400, x1, y]);
    before(-reachL, reachR, -bh / 2);
    if (at && (watch.at || column)) before(at[0] - 34, at[0] + 34, at[1] - WATCH.down);
    const stars = {}, seen = {}, discs = [];
    STARS.forEach((c, i) => {
      const w = wins[i];
      let p = (deck && !fill && settle(wants[i], c.r, { win: w, rects, discs }, 1)) || settled(wants[i], c.r, { win: w, rects, discs });
      // (a deck's, where there is nothing clear of what lies there: the nearest place the window has, partly out of it, not far out at the mat's end)
      if (!p && deck) p = [Math.max(w[0], Math.min(w[2], wants[i][0])), Math.max(w[1], Math.min(w[3], wants[i][1]))];
      stars[c.id] = p ? p.map(Math.round) : [HOME[c.id][0] * dir, HOME[c.id][1]];
      seen[c.id] = !!p;
      if (p) discs.push([p[0], p[1], c.r * .9]);
    });
    return {
      s, spine, cy, pad: padOf(W, H, top, spine, cy), column, lie,
      watchHome: [Math.round(wx), Math.round(wy)],
      watch: at, stars, seen, keep: { win, wins, rects },
    };
  }
  return { plan, full, wide, settle, settled, WATCH, STARS, HOME, PILE, THICK, EYE };
})();
if (typeof window !== 'undefined') window.DeskPlan = DeskPlan;
