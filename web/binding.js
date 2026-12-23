'use strict';
// A publisher's cloth binding after the Kronprinzenwerk's ("Die österreichisch-ungarische Monarchie in
// Wort und Bild", Vienna 1886–1902): calico in a cloth's colour, blocked in black and gold, a border of
// rosettes, acanthus up its sides and along its foot on a black ground, rays behind where the title
// goes, the title gilt in a black cartouche across it. The blocking is the real one's, from a scan of its
// board in the library (tools/study_assets/build_binding.py; web/assets/binding, this machine only):
// without it, book.js draws its own plainer binding.
const B = { frame: null, cloth: null, ok: false };
const load = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
export const bindingReady = Promise.all(['frame.png', 'cloth.png'].map((f) => load(`assets/binding/${f}`)))
  .then(([frame, cloth]) => { Object.assign(B, { frame, cloth, ok: !!(frame && cloth) }); return B.ok; });
export const hasBinding = () => B.ok;
// the bookmark's pictures (tools/study_assets/build_bookmark.py): a silk one woven in Coventry in 1870, and its tassel
const M = { ribbon: null, tassel: null };
export const markReady = Promise.all(['mark.jpg', 'tassel.png'].map((f) => load(`assets/binding/${f}`)))
  .then(([ribbon, tassel]) => { if (ribbon && tassel) Object.assign(M, { ribbon, tassel }); return !!M.ribbon; });
export const markSilk = () => (M.ribbon ? M : null);

// the places on the board, fractions of it (those of the scan's blocking)
export const PANEL = { x0: .262, x1: .74, y0: .425, y1: .815 };     // (the cloth left bare in the middle)

const tints = new Map();
// the cloth: its grain, grey, tinted to the colour (a tile per colour, kept)
let weave = null;
function clothPattern(x, rgb) {
  const k = rgb.join();
  let t = tints.get(k);
  if (!t) {
    const n = B.cloth.width; t = document.createElement('canvas'); t.width = t.height = n;
    const c = t.getContext('2d');
    // (the cloth's own picture read back once, not for each colour of it)
    if (weave?.of !== B.cloth) { c.drawImage(B.cloth, 0, 0); const px = c.getImageData(0, 0, n, n).data, g = new Uint8Array(n * n); for (let i = 0; i < g.length; i++) g[i] = px[i * 4]; weave = { of: B.cloth, g }; }
    const im = c.createImageData(n, n), d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = weave.g[i >> 2] / 128; d[i + 3] = 255;
      d[i] = Math.min(255, rgb[0] * v); d[i + 1] = Math.min(255, rgb[1] * v); d[i + 2] = Math.min(255, rgb[2] * v);
    }
    c.putImageData(im, 0, 0);
    tints.set(k, t);
    while (tints.size > 32) tints.delete(tints.keys().next().value);
  }
  return x.createPattern(t, 'repeat');
}

// the board: cloth and its blocking, w x h css px (grain at about the real one's size: the tile is
// a board's 1/4 wide)
export function drawBoard(x, w, h, rgb) {
  x.save();
  const p = clothPattern(x, rgb), k = (w / 4) / B.cloth.width;
  p.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0]));
  x.fillStyle = p; x.fillRect(0, 0, w, h);
  x.drawImage(B.frame, 0, 0, w, h);
  x.restore();
}

// a black cartouche, gold-ruled, its ends scrolled over like a ribbon's (the title's, across the
// tops of the acanthus): centre cx, cy, w x h
export function cartouche(x, cx, cy, w, h, G, reach = h * .5) {
  const l = cx - w / 2, r = cx + w / 2, t = cy - h / 2, b = cy + h / 2, e = Math.min(h * .42, reach / 1.25);
  x.save();
  // the ribbon's ends, behind: folded back, in the cloth's shade and black
  for (const d of [-1, 1]) {
    const ex = d < 0 ? l : r;
    x.beginPath();
    x.moveTo(ex, t + h * .22); x.lineTo(ex + d * e * 1.25, t + h * .16); x.lineTo(ex + d * e * .85, cy + h * .06);
    x.lineTo(ex + d * e * 1.25, b - h * .04); x.lineTo(ex, b - h * .2); x.closePath();
    x.fillStyle = 'rgba(14,9,7,.92)'; x.fill();
    x.strokeStyle = G; x.lineWidth = Math.max(.6, h * .018); x.stroke();
  }
  // the panel: black, its corners cut in, a gold rule and a finer one inside it
  const c = h * .16;
  const path = (i) => {
    x.beginPath();
    x.moveTo(l + c + i, t + i); x.lineTo(r - c - i, t + i); x.quadraticCurveTo(r - c * .3 - i, t + c * .3 + i, r - i, t + c + i);
    x.lineTo(r - i, b - c - i); x.quadraticCurveTo(r - c * .3 - i, b - c * .3 - i, r - c - i, b - i);
    x.lineTo(l + c + i, b - i); x.quadraticCurveTo(l + c * .3 + i, b - c * .3 - i, l + i, b - c - i);
    x.lineTo(l + i, t + c + i); x.quadraticCurveTo(l + c * .3 + i, t + c * .3 + i, l + c + i, t + i); x.closePath();
  };
  x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = h * .06; x.shadowOffsetY = h * .02;
  path(0); x.fillStyle = '#120c09'; x.fill();
  x.shadowColor = 'transparent';
  x.strokeStyle = G; x.lineWidth = Math.max(.8, h * .028); path(h * .02); x.stroke();
  x.lineWidth = Math.max(.5, h * .011); path(h * .075); x.stroke();
  // little gilt rosettes at its ends, as the border's
  for (const d of [-1, 1]) rosette(x, cx + d * (w / 2 - h * .2), cy, h * .07, G);
  x.restore();
}

// a rosette of the border's kind: four petals and a boss
export function rosette(x, cx, cy, s, G) {
  x.save(); x.translate(cx, cy); x.fillStyle = G;
  for (let i = 0; i < 4; i++) {
    x.rotate(Math.PI / 2);
    x.beginPath(); x.ellipse(0, -s * .55, s * .28, s * .5, 0, 0, Math.PI * 2); x.fill();
  }
  x.fillStyle = '#120c09'; x.beginPath(); x.arc(0, 0, s * .22, 0, Math.PI * 2); x.fill();
  x.fillStyle = G; x.beginPath(); x.arc(0, 0, s * .13, 0, Math.PI * 2); x.fill();
  x.restore();
}

// a gilt medallion: a laurel wreath round the title's initial (where the scan has its eagle)
export function medallion(x, cx, cy, s, letter, face, G) {
  x.save(); x.translate(cx, cy);
  x.strokeStyle = G; x.fillStyle = G; x.lineWidth = Math.max(.6, s * .035);
  x.beginPath(); x.arc(0, 0, s * .62, 0, Math.PI * 2); x.stroke();
  for (const d of [-1, 1]) {                                      // (two laurel branches, up its sides)
    for (let i = 0; i < 9; i++) {
      const a = Math.PI / 2 + d * (Math.PI * .18 + i * Math.PI * .085), rr = s * .86;
      const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
      x.save(); x.translate(px, py); x.rotate(a + d * .9);
      x.beginPath(); x.ellipse(0, 0, s * .055, s * .15, 0, 0, Math.PI * 2); x.fill();
      x.restore();
    }
  }
  x.beginPath(); x.moveTo(-s * .2, s * .98); x.quadraticCurveTo(0, s * .86, s * .2, s * .98); x.stroke();   // (their tie)
  x.font = `${s * .78}px ${face}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = 'rgba(0,0,0,.55)'; x.fillText(letter, s * .03, s * .07);
  x.fillStyle = G; x.fillText(letter, 0, s * .03);
  x.restore();
}

// a piece of the border's band (gold rule, black, its chain of rosettes, gold rule), across x0..x0+w at
// y0, h high: the scan's own, as long a run of it as keeps its proportions
export function band(x, x0, y0, w, h) {
  const sy = 44, sh = 51, sw = Math.min(800, sh * w / h);
  x.drawImage(B.frame, 100, sy, sw, sh, x0, y0, w, h);
}
// the cloth alone (a spine's, a back board's), w x h
export function drawCloth(x, w, h, rgb) {
  x.save();
  const p = clothPattern(x, rgb), k = Math.max(w, h * .7) / 4 / B.cloth.width;
  p.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0]));
  x.fillStyle = p; x.fillRect(0, 0, w, h);
  x.restore();
}

// the interface's ornament after the same binding (tools/study_assets/build_kpw_ui.py, web/assets/kpw): its
// rules in style.css under html.kpw, taken up once the pictures are there (else the interface keeps its own)
load('assets/kpw/band.png').then((i) => { if (i) document.documentElement.classList.add('kpw'); });
// the scan's blocking itself (for what is made from it elsewhere: chamber.js, the frames' acanthus)
export const bindingFrame = () => B.frame;

// ---------------------------------------------------------------- the books' own covers (serve.py /api/cover,
// bookcovers.py): what each book's is (by its title as the shelf names it, and by its id), and their pictures,
// fetched when a cover is first drawn; those who drew it told when it has come (to draw it again)
const COVERS = new Map(), BYID = new Map(), PICS = new Map(), SETS = new Map();
// (the set a book belongs to, when its folder holds three or more: a set is bound alike)
export const setOf = (title) => SETS.get(title) || null;
export function noteCovers(list) {
  const n = new Map();
  for (const e of list) if (e.group?.includes(' · ')) n.set(e.group, (n.get(e.group) || 0) + 1);
  for (const e of list) if (e.group && n.get(e.group) >= 3) SETS.set(e.title, e.group);
  for (const e of list) {
    if (!e.cover || !e.fp) continue;
    const info = { fp: e.fp, ...e.cover };
    COVERS.set(e.title, info);
    if (e.id) BYID.set(e.id, info);
  }
}
export const coverAlias = (title, id) => { const i = id && BYID.get(id); if (i && !COVERS.has(title)) COVERS.set(title, i); };
export const coverFor = (title) => COVERS.get(title) || null;
// its picture if it is here; else null, and then() once it has come
export function coverPicture(info, then) {
  let p = PICS.get(info.fp);
  if (!p) {
    p = { img: new Image(), ok: false, bad: false, wait: [] };
    p.img.onload = () => { p.ok = true; const w = p.wait; p.wait = []; w.forEach((f) => f()); };
    p.img.onerror = () => { p.bad = true; p.wait = []; };
    p.img.src = `api/cover?fp=${encodeURIComponent(info.fp)}`;
    PICS.set(info.fp, p);
    while (PICS.size > 64) PICS.delete(PICS.keys().next().value);
  }
  if (p.ok) return p.img;
  if (!p.bad && then) p.wait.push(then);
  return null;
}
// a cloth for a book whose cover has its colour: the colour taken toward a Victorian cloth's (less bright,
// less loud, darker), as a binder would have matched it
export function clothOf(rgb) {
  const [r, g, b] = rgb.map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6;
  }
  s = Math.min(.5, s * .8); const L = Math.min(.3, Math.max(.14, l * .55));
  const f = (t) => { t = (t + 1) % 1; const q = L < .5 ? L * (1 + s) : L + s - L * s, p = 2 * L - q;
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < .5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => Math.round(v * 255));
}
