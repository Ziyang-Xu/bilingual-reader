// The box of word cards on the study's desk (生词卡片匣), and the asking of them.
//
// A box for cards three inches by five, as the libraries' supply houses sold them from the 1870s: quarter sawn oak, dovetailed, its lid hinged at the
// back, a brass holder for its label and a small turned knob. In it six guides of buff board stand in a row, their tabs one beside the other, and behind each the
// cards of a compartment: the first are asked the next day, those of the second after three, and so on (wordcards.py); behind the last those one knows.
// Pressed, one leans over to it where it stands; its lid goes up, and the cards of the day come up out of it one after another, are read, turned
// over, ticked, and go down behind the guide where they now belong. A paper pasted in the lid says how many stand where, and how the asking went.
// In the box's own mm: x along its front, y away from the reader, z up from the desk; it stands about its middle.
import { makeSolidShadow } from './solidshadow.js?v=1798107616';
import { hold, letGoOf } from './held.js?v=1798107616';

const W = 146, D = 150, BASE = 5, HB = 58, RING = 34, TOP = 8, WALL = 7, FLOOR = 6;    // (the foot board, the box to its rim, the lid's sides, its top)
const CW = 127, CH = 76.2, LEAN = .17, GAP = 19.4, Y0 = -D / 2 + WALL + 2;             // (a card; how far the cards lean back; from guide to guide)
const N = 6, MOST = 22;                                   // (guides; cards drawn of a compartment)
const NAMES = ['一', '二', '三', '四', '五', '熟'], RESTS = ['隔一天', '隔三天', '隔一周', '隔十六天', '隔三十五天', '记熟了'];
const PX = 10, LP = 7;                                    // (a card's picture, the paper's in the lid: px to a mm)
const OPEN = 1.78;                                        // (how far the lid goes up, rad: a little past upright)
const SITTING = 30;                                       // (cards asked at most before the box says it is enough)
const LATIN = 'Baskerville, "Libre Baskerville", Georgia, serif', PRINT = 'Baskerville, "Songti SC", Georgia, serif', KAI = '"Kaiti SC", "STKaiti", serif', HAND = '"Xingkai SC", "HanziPen SC", "Kaiti SC", "STKaiti", cursive';
const INK = '#1c2740', PRINTED = '#2a2016', FAINT = '#7a6448', RED = '#a8321f';
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const smooth = (t) => t * t * t * (10 + t * (6 * t - 15));
const part = (p, a, b) => smooth(clamp01((p - a) / (b - a)));

// ---- pure (tested: test_unit.mjs)
export const nextBox = (box, ok) => (ok ? Math.min(6, box + 1) : 1);
export const dayText = (d) => (d ? `${+d.slice(5, 7)} 月 ${+d.slice(8)} 日` : '');
// the cards standing behind each guide
export function stand(cards) {
  const out = Array.from({ length: N }, () => []);
  for (const c of cards || []) out[Math.max(1, Math.min(6, c.box)) - 1].push(c);
  return out;
}
// the day the next of them is asked, after today
export const nextDay = (cards, now) => (cards || []).filter((c) => c.box < 6 && c.due > now).map((c) => c.due).sort()[0] || null;
// how it went, in a line or two
export function wentText({ asked, known, left, next, all }) {
  if (!all) return ['匣里还没有卡片', '读书时点一个词，“记成卡片”；或点住一句，按 W'];
  const n = next ? `下一次 ${dayText(next)}` : '都记熟了';
  if (!asked) return [left ? `今天该问 ${left} 张` : '今天没有要问的', left ? '' : n];
  return [`今天问了 ${asked} 张，记得 ${known} 张`, left ? `还有 ${left} 张` : n];
}
// a text broken into lines no wider than room (measure: a text's width); a word whole, unless it is Chinese; the last line cut short with …
export function breakLines(text, room, measure, most) {
  const parts = text.match(/[\u2e80-\u9fff\uff00-\uffef\u3000-\u303f]|[^\s\u2e80-\u9fff\uff00-\uffef]+\s*|\s+/gu) || [], out = [''];
  const shut = /^[，。、；：？！”’）》」…]/u;
  for (const t of parts) {
    const line = out[out.length - 1];
    if (line && !shut.test(t) && measure((line + t).trimEnd()) > room) out.push(t.trimStart()); else out[out.length - 1] = line + t;
  }
  if (out.length > most) {
    let last = out[most - 1].trimEnd();
    while (last && measure(`${last} …`) > room) last = last.replace(/\s*\S\s*$/u, '');
    out.length = most; out[most - 1] = `${last} …`;
  }
  return out.map((l) => l.trimEnd());
}

export function makeCardBox(kit) {
  const { THREE, mat, T: tex, canvas, once, pbrCanvas, host } = kit;
  // (a paper's grain, or a board's, at the picture's own fineness)
  const grain = (x, w, h, amt) => { const k = x.getTransform().a; x.save(); x.setTransform(1, 0, 0, 1, 0, 0); kit.grain(x, w * k, h * k, amt); x.restore(); };
  const g = new THREE.Group(), lid = new THREE.Group();
  g.userData.ownShadow = true;
  lid.position.set(0, D / 2, HB);
  const mesh = (parent, geo, m, order = 4) => { const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = order; parent.add(o); return o; };

  // ---------------------------------------------------------------- the oak, on one sheet: every board's face as it is cut and joined
  const K = 5, SHEET = 256;
  const AT = { top: [0, 0, W + 6, D + 6], front: [0, 157, W, HB], lidFront: [0, 216, W, RING], side: [154, 0, HB, D], lidSide: [213, 0, RING, D], in: [154, 152, 100, 100] };
  const oakSheet = () => once('cardboxOak', () => {
    const [c, x] = canvas(SHEET, SHEET, K);
    const plank = (tone, contrast) => pbrCanvas('oak', { w: 1024, h: 1024, tone, contrast }) || (() => { const [cc, y] = canvas(256, 256, 1); y.fillStyle = `rgb(${tone})`; y.fillRect(0, 0, 256, 256); grain(y, 256, 256, 18); return cc; })();
    const oak = plank([128, 86, 50], 1.05), endGrain = plank([98, 64, 36], 1.5);
    const mmOf = (cc) => cc.width / 250;
    // (a board's face: a piece of the plank from sx, sy mm, its grain along x, or along y)
    const face = ([X, Y, w, h], sx, sy, up = false, from = oak) => {
      x.save(); x.beginPath(); x.rect(X, Y, w, h); x.clip();
      const q = mmOf(from);
      if (up) { x.translate(X + w, Y); x.rotate(Math.PI / 2); x.drawImage(from, sx * q, sy * q, h * q, w * q, 0, 0, h, w); }
      else x.drawImage(from, sx * q, sy * q, w * q, h * q, X, Y, w, h);
      x.restore();
    };
    face(AT.top, 60, 10); face(AT.front, 4, 176); face(AT.lidFront, 30, 120); face(AT.side, 40, 60, true); face(AT.lidSide, 70, 130, true);
    face(AT.in, 0, 0, false, plank([104, 72, 44], .8));
    // the dovetails. On the front the ends of the sides' tails show, end grain; on the sides the tails themselves, and between them the pins' ends
    const across = (X, Y, w, h) => { x.save(); x.beginPath(); x.rect(X, Y, w, h); x.clip(); const q = mmOf(endGrain); x.drawImage(endGrain, 20 * q, 20 * q, w * q * 1.4, h * q * .5, X, Y, w, h); x.restore(); };
    const joint = (dx) => { x.strokeStyle = 'rgba(38,22,10,.62)'; x.lineWidth = .28; dx(); x.stroke(); };
    const ends = ([X, Y, w, h], n) => {
      const pitch = h / n;
      for (const s of [0, 1]) for (let i = 0; i < n; i++) {
        const y = Y + pitch * (i + .2), th = pitch * .6, xx = s ? X + w - WALL : X;
        across(xx, y, WALL, th); joint(() => { x.beginPath(); x.rect(xx, y, WALL, th); });
      }
    };
    const tails = ([X, Y, w, h], n) => {                  // (turned: the board's height along x, its length along y)
      const pitch = w / n;
      for (const s of [0, 1]) for (let i = 0; i <= n; i++) {
        const at = X + pitch * i, half = pitch * .2, slant = pitch * .1, y0 = s ? Y + h : Y, y1 = s ? Y + h - WALL : Y + WALL;
        const a = Math.max(X, at - half + slant), b = Math.min(X + w, at + half - slant), c1 = Math.min(X + w, at + half + slant), d = Math.max(X, at - half - slant);
        x.save(); x.beginPath(); x.moveTo(a, y0); x.lineTo(b, y0); x.lineTo(c1, y1); x.lineTo(d, y1); x.closePath(); x.clip(); across(d, Math.min(y0, y1), c1 - d, WALL); x.restore();
        joint(() => { x.beginPath(); x.moveTo(a, y0); x.lineTo(d, y1); x.lineTo(c1, y1); x.lineTo(b, y0); });
      }
    };
    ends(AT.front, 4); tails(AT.side, 4); ends(AT.lidFront, 3); tails(AT.lidSide, 3);
    return tex(c);
  });
  const oakM = once('cardboxOakM', () => { const m = mat(oakSheet(), { k: .4, lo: .5, gloss: .3, rough: .5, f0: .04, bump: .3, solid: true }); m.uniforms.tint?.value.setScalar(.7); return m; });
  const oakIn = once('cardboxOakInM', () => { const m = mat(oakSheet(), { k: .4, lo: .3, solid: true }); m.uniforms.tint?.value.setScalar(.62); return m; });
  const brass = once('cardboxBrass', () => {
    let c = pbrCanvas('brass', { w: 128, h: 128, tint: [226, 184, 110], tintAlpha: .42, contrast: 1.04 });
    if (!c) { const [cc, x] = canvas(32, 32, 1); x.fillStyle = 'rgb(176,136,70)'; x.fillRect(0, 0, 32, 32); c = cc; }
    const m = mat(tex(c, { repeat: true }), { k: .3, lo: .7, gloss: .9, rough: .3, metal: .4, lift: .06, solid: true }); m.uniforms.tint.value.setScalar(1.35); return m;
  });
  const uvAt = ([X, Y], u, v) => [(X + u) / SHEET, (Y + v) / SHEET];

  const rounded = (w, h, r, hole) => {
    const path = (s, a, b, q) => { s.moveTo(-a + q, -b); s.lineTo(a - q, -b); s.quadraticCurveTo(a, -b, a, -b + q); s.lineTo(a, b - q); s.quadraticCurveTo(a, b, a - q, b); s.lineTo(-a + q, b); s.quadraticCurveTo(-a, b, -a, b - q); s.lineTo(-a, -b + q); s.quadraticCurveTo(-a, -b, -a + q, -b); return s; };
    const s = path(new THREE.Shape(), w / 2, h / 2, r);
    if (hole) s.holes.push(path(new THREE.Path(), w / 2 - hole, h / 2 - hole, .3));
    return s;
  };
  // (a board or a ring of four, h high from z0, its edges eased; which face each triangle is on, by the way it looks)
  function boards(shape, h, z0, at, ease = .7) {
    const geo = new THREE.ExtrudeGeometry(shape, { depth: h - 2 * ease, bevelEnabled: true, bevelThickness: ease, bevelSize: ease, bevelOffset: -ease, bevelSegments: 2, curveSegments: 3 });
    geo.translate(0, 0, z0 + ease);
    const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i += 3) {
      const nx = (n.getX(i) + n.getX(i + 1) + n.getX(i + 2)) / 3, ny = (n.getY(i) + n.getY(i + 1) + n.getY(i + 2)) / 3, nz = (n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2)) / 3;
      for (let j = i; j < i + 3; j++) uv.setXY(j, ...at(p.getX(j), p.getY(j), p.getZ(j), nx, ny, nz));
    }
    return geo;
  }
  const inside = (x, y) => Math.abs(x) < W / 2 - WALL + 1.2 && Math.abs(y) < D / 2 - WALL + 1.2;
  // (the box's ring or the lid's: front and back, sides, rims, and the dark inside)
  const ringAt = (front, side, z0, h) => (x, y, z, nx, ny, nz) => {
    const up = Math.max(0, Math.min(h, h - (z - z0)));
    if (inside(x, y) && (x * nx < 0 || y * ny < 0 || Math.abs(nz) > .7) && Math.abs(nz) < .9) return uvAt(AT.in, Math.abs(nx) > Math.abs(ny) ? (y + D / 2) * .6 : (x + W / 2) * .6, up);
    if (Math.abs(nz) > .7) return Math.abs(y) > D / 2 - WALL - .5 ? uvAt(AT.top, x + W / 2, 8 + (D / 2 - Math.abs(y))) : uvAt(AT.side, 8 + W / 2 - Math.abs(x), y + D / 2);
    return Math.abs(ny) >= Math.abs(nx) ? uvAt(front, x + W / 2, up) : uvAt(side, up, y + D / 2);
  };
  const plateAt = (y0) => (x, y, z, nx, ny, nz) => (Math.abs(nz) > .5 ? uvAt(AT.top, x + W / 2 + 3, y + D / 2 + 3) : uvAt(AT.top, (Math.abs(nx) > Math.abs(ny) ? y + D / 2 : x + W / 2) + 3, y0 + z));

  // ---------------------------------------------------------------- the cards standing in it
  // One sheet for them all: a card's front, darker down among the others; the buff of the guides; the tabs' numbers; an edge
  const paperSheet = () => once('cardboxPaper', () => {
    const w = 260, h = 128, [c, x] = canvas(w, h, 4);
    x.fillStyle = '#efe5cd'; x.fillRect(0, 0, CW, CH);
    x.fillStyle = 'rgba(176,52,38,.5)'; x.fillRect(0, 13.6, CW, .4);
    x.fillStyle = 'rgba(84,112,138,.3)'; for (let y = 21; y < CH; y += 7.1) x.fillRect(0, y, CW, .3);
    x.fillStyle = '#cfae78'; x.fillRect(130, 0, CW, CH);
    grain(x, w, h, 14);
    for (const X of [0, 130]) { const s = x.createLinearGradient(0, 0, 0, CH); s.addColorStop(0, 'rgba(40,24,10,0)'); s.addColorStop(.16, 'rgba(40,24,10,.16)'); s.addColorStop(.34, 'rgba(30,18,8,.6)'); s.addColorStop(1, 'rgba(20,12,6,.86)'); x.fillStyle = s; x.fillRect(X, 0, CW, CH); }
    NAMES.forEach((t, i) => {
      const X = i * 24, Y = 80;
      x.fillStyle = '#cfae78'; x.fillRect(X, Y, 22, 14);
      x.fillStyle = 'rgba(255,240,210,.35)'; x.fillRect(X, Y, 22, .4);
      x.fillStyle = PRINTED; x.font = `600 8px ${PRINT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, X + 11, Y + 6.2);
    });
    for (let i = 0; i < 40; i++) { const v = 218 + ((i * 37) % 23); x.fillStyle = `rgb(${v},${v - 11},${v - 38})`; x.fillRect(150 + i * 2, 80, 2, 14); }
    grain(x, w, h, 6);
    return tex(c);
  });
  const paperM = (t, o = {}, light = 1.1) => { const m = mat(t, { k: .4, lo: .54, sheet: .6, gloss: .08, rough: .7, solid: true, side: THREE.DoubleSide, ...o }); m.uniforms.tint.value.setScalar(light); return m; };
  const sin = Math.sin(LEAN), cos = Math.cos(LEAN);
  // (a card's plane: d mm behind its guide's, u across it, t up it)
  const on = (i, d, u, t, dz = 0) => [u, Y0 + i * GAP + d / cos + t * sin, FLOOR + t * cos + dz];
  // how far behind its guide the k-th of n cards stands
  const depthOf = (k, n) => 1.4 + k * Math.min(1.15, 15.2 / Math.max(1, Math.min(n, MOST)));
  function packGeo(i, n) {
    const m = Math.min(n, MOST), pos = [], uv = [], idx = [];
    const quad = (pts, [u0, v0, u1, v1]) => { const b = pos.length / 3; pts.forEach((p) => pos.push(...p)); uv.push(u0 / 260, v0 / 128, u1 / 260, v0 / 128, u1 / 260, v1 / 128, u0 / 260, v1 / 128); idx.push(b, b + 3, b + 2, b, b + 2, b + 1); };
    const sheet = (d, thick, jig, dz, front, edge, tab) => {
      const a = -CW / 2 + jig, b = CW / 2 + jig;
      quad([on(i, d, a, CH, dz), on(i, d, b, CH, dz), on(i, d, b, 0, dz), on(i, d, a, 0, dz)], front);
      quad([on(i, d + thick, a, CH, dz), on(i, d + thick, b, CH, dz), on(i, d, b, CH, dz), on(i, d, a, CH, dz)], edge);
      if (tab) {
        const [t0, t1, cell] = tab, H = CH + 11;
        quad([on(i, d, t0, H), on(i, d, t1, H), on(i, d, t1, CH), on(i, d, t0, CH)], cell);
        quad([on(i, d + thick, t0, H), on(i, d + thick, t1, H), on(i, d, t1, H), on(i, d, t0, H)], [2, 2, 20, 3].map((v, j) => v + (j % 2 ? 80 : i * 24)));
      }
    };
    const tx = -CW / 2 + 1 + i * (CW - 24) / (N - 1);
    sheet(0, .8, 0, 0, [130, 0, 130 + CW, CH], [132, 3, 250, 4], [tx, tx + 22, [i * 24, 80, i * 24 + 22, 91]]);
    for (let k = 0; k < m; k++) {
      const r = ((k * 7919 + i * 104729) % 997) / 997, q = ((k * 31337 + i * 977) % 991) / 991, e = 150 + 2 * Math.floor(r * 39);
      sheet(depthOf(k, m), .5, (r - .5) * 1.6, -.9 * q, [0, 0, CW, CH], [e, 81, e + 1.4, 93]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }
  let packs = null, counts = [], pasted = null, made = false;
  // (how many stand behind each guide, those in the air or held not among them)
  function pack() {
    if (!packs) return;
    const n = stand(cards()).map((l) => l.filter((c) => !flights.some((f) => f.card?.id === c.id && !f.home)).length);
    n.forEach((k, i) => { if (Math.min(k, MOST) !== counts[i]) { counts[i] = Math.min(k, MOST); packs[i].geometry.dispose(); packs[i].geometry = packGeo(i, k); } });
  }

  // ---------------------------------------------------------------- the box
  function build() {
    if (made) return false;
    made = true;
    g.add(lid);
    mesh(g, boards(rounded(W + 5, D + 5, 1.4), BASE, 0, plateAt(20), 1.2), oakM);
    mesh(g, boards(rounded(W, D, 1, WALL), HB - BASE, BASE, ringAt(AT.front, AT.side, BASE, HB - BASE)), oakM);
    const floor = new THREE.PlaneGeometry(W - 2 * WALL, D - 2 * WALL).translate(0, 0, FLOOR); floor.attributes.uv.array.fill(.97); mesh(g, floor, oakIn);
    // (the lid, in its own place: its hinge at the origin)
    mesh(lid, boards(rounded(W, D, 1, WALL), RING, 0, ringAt(AT.lidFront, AT.lidSide, 0, RING)).translate(0, -D / 2, 0), oakM);
    mesh(lid, boards(rounded(W + 5, D + 5, 2.2), TOP, RING, plateAt(40), 2).translate(0, -D / 2, 0), oakM);
    pasted = mesh(lid, (() => {
      const w = W - 2 * WALL - 8, h = D - 2 * WALL - 8, geo = new THREE.PlaneGeometry(w, h).rotateX(Math.PI).translate(0, -D / 2, RING - .25);
      const uv = geo.attributes.uv, p = geo.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + w / 2) / w, (p.getY(i) + D / 2 + h / 2) / h);
      return geo;
    })(), paperM(tex(paste.c), { side: THREE.FrontSide }));
    // the brass: the label's holder on the front, the knob on the lid's, two hinges at the back
    const holder = new THREE.ExtrudeGeometry((() => { const s = rounded(60, 21, 2.4); s.holes.push(rounded(52, 14, 1)); return s; })(), { depth: .9, bevelEnabled: true, bevelThickness: .5, bevelSize: .5, bevelOffset: -.5, bevelSegments: 2, curveSegments: 5 });
    mesh(g, holder.rotateX(Math.PI / 2).translate(0, -D / 2 - .2, 31), brass);
    for (const s of [-1, 1]) mesh(g, new THREE.SphereGeometry(1.15, 12, 8).scale(1, .6, 1).translate(s * 28, -D / 2 - 1.5, 31), brass);
    const label = new THREE.PlaneGeometry(53, 15).rotateX(Math.PI / 2).translate(0, -D / 2 - .5, 31); { const uv = label.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); }
    mesh(g, label, paperM(once('cardboxLabel', () => {
      const [c, x] = canvas(53, 15, 16);
      x.fillStyle = '#f1e7cf'; x.fillRect(0, 0, 53, 15); grain(x, 53, 15, 10);
      x.strokeStyle = 'rgba(168,50,31,.75)'; x.lineWidth = .3; x.strokeRect(1.6, 1.6, 49.8, 11.8);
      x.fillStyle = PRINTED; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `600 6.6px ${PRINT}`; x.fillText('生词 · Wörter', 26.5, 7.9);
      return tex(c);
    }), { side: THREE.FrontSide }));
    const knob = new THREE.LatheGeometry([[0, 9.5], [2.6, 9.3], [4.3, 8.2], [4.8, 6.6], [4, 5.1], [2.2, 4], [1.8, 2.2], [3.4, 1.2], [3.6, 0]].reverse().map(([r, h]) => new THREE.Vector2(r, h)), 28).rotateX(Math.PI);
    mesh(lid, knob.translate(0, -D + .3, RING * .52), brass);
    for (const s of [-1, 1]) mesh(g, new THREE.CylinderGeometry(1.7, 1.7, 22, 14).rotateZ(Math.PI / 2).translate(s * 44, D / 2 + .9, HB), brass);
    const m = paperM(paperSheet(), {}, 1.3);
    packs = Array.from({ length: N }, (_, i) => mesh(g, new THREE.BufferGeometry(), m));
    counts = Array(N).fill(-1);
    pack(); paintLid(); setPose();
    return true;
  }

  // ---------------------------------------------------------------- the paper in the lid
  const paste = (() => { const w = W - 2 * WALL - 8, h = D - 2 * WALL - 8, [c, x] = canvas(w, h, LP); return { c, x, w, h, said: '' }; })();
  let went = { asked: 0, known: 0 };
  function paintLid(say) {
    if (!pasted) return;
    const all = cards(), n = stand(all).map((l) => l.length), lines = say || wentText({ ...went, left: due().length, next: nextDay(all, today()), all: all.length });
    const stamp = JSON.stringify([n, lines]);
    if (stamp === paste.said) return;
    paste.said = stamp;
    const { x, w, h } = paste;
    x.fillStyle = '#eee2c6'; x.fillRect(0, 0, w, h); grain(x, w, h, 9);
    x.strokeStyle = 'rgba(42,32,22,.8)'; x.lineWidth = .35; x.strokeRect(3.5, 3.5, w - 7, h - 7); x.lineWidth = .14; x.strokeRect(4.6, 4.6, w - 9.2, h - 9.2);
    x.fillStyle = PRINTED; x.textBaseline = 'alphabetic'; x.textAlign = 'center';
    x.font = `600 8.4px ${PRINT}`; x.fillText('生词卡片', w / 2, 17);
    x.font = `italic 4.4px ${LATIN}`; x.fillStyle = FAINT; x.fillText('Wörterkasten · 五格轮问', w / 2, 24);
    x.fillStyle = 'rgba(42,32,22,.7)'; x.fillRect(14, 28, w - 28, .2);
    NAMES.forEach((t, i) => {
      const y = 37.5 + i * 9;
      x.textAlign = 'left'; x.fillStyle = PRINTED; x.font = `600 5.6px ${PRINT}`; x.fillText(i < 5 ? `第${t}格` : '最后', 15, y);
      x.font = `5px ${KAI}`; x.fillStyle = FAINT; x.fillText(RESTS[i], 42, y);
      x.textAlign = 'right'; x.fillStyle = INK; x.font = `6.6px ${HAND}`; x.fillText(n[i] ? `${n[i]} 张` : '—', w - 16, y);
      x.fillStyle = 'rgba(84,112,138,.4)'; x.fillRect(14, y + 2.4, w - 28, .14);
    });
    x.textAlign = 'center'; x.fillStyle = INK; x.font = `7.6px ${HAND}`; x.fillText(lines[0], w / 2, 99.5);
    if (lines[1]) { let s = 6.2; x.font = `${s}px ${HAND}`; while (x.measureText(lines[1]).width > w - 18 && s > 3.4) { s -= .2; x.font = `${s}px ${HAND}`; } x.fillText(lines[1], w / 2, 109.5); }
    refresh(pasted);
  }
  // (a thing painted anew: the study's eye mixes a still view's frames, and knows of it only when it has moved, a thousandth of a mm: diary.js)
  let told = 0;
  function refresh(o) { const t = o.material.uniforms.map.value; t.needsUpdate = true; host.upload?.(t); told = (told + 1) % 7; o.position.z = told * .001; host.wake?.(); }

  // ---------------------------------------------------------------- a card in the hand: its two sides, painted
  const paper = (x) => {
    const s = x.createLinearGradient(0, 0, CW, CH); s.addColorStop(0, '#f8f1df'); s.addColorStop(1, '#eee3ca'); x.fillStyle = s; x.fillRect(0, 0, CW, CH);
    x.fillStyle = 'rgba(176,52,38,.55)'; x.fillRect(0, 14, CW, .32);
    x.fillStyle = 'rgba(84,112,138,.26)'; for (let y = 22.6; y < 68; y += 7.1) x.fillRect(0, y, CW, .26);
  };
  const worn = (x) => { grain(x, CW, CH, 5); const h = x.createRadialGradient(CW / 2, 71.3, 0, CW / 2, 71.6, 2.7); h.addColorStop(0, '#120b06'); h.addColorStop(.86, '#2a1a10'); h.addColorStop(1, 'rgba(90,64,36,.0)'); x.fillStyle = h; x.beginPath(); x.arc(CW / 2, 71.4, 2.7, 0, 7); x.fill(); };
  const fitted = (x, t, room, size, least, face, weight = '') => { let s = size; do { x.font = `${weight} ${s}px ${face}`; s -= .3; } while (x.measureText(t).width > room && s > least); };
  function paintFront(f) {
    const { x } = f.front, c = f.card, C = window.Cards;
    paper(x); x.textBaseline = 'alphabetic'; x.textAlign = 'left';
    const as = c.w && c.lemma && c.w.toLowerCase() !== c.lemma.toLowerCase() ? `原文作 ${c.w}` : '';
    x.fillStyle = PRINTED; fitted(x, c.lemma || c.w, as ? 74 : 110, 8.6, 4, LATIN, '600'); x.fillText(c.lemma || c.w, 8, 11.4);
    if (as) { x.textAlign = 'right'; x.fillStyle = FAINT; fitted(x, as, 36, 4.4, 3, `${LATIN.replace(', Georgia', ', "Kaiti SC", Georgia')}`, 'italic'); x.fillText(as, CW - 7, 11.2); x.textAlign = 'left'; }
    // the sentence, the word in it underlined
    x.font = `5.1px ${LATIN}`;
    const say = c.de ? C.excerpt(c.de, c.w) : '', lines = breakLines(say, CW - 15, (t) => x.measureText(t).width, 6);
    let found = false;
    lines.forEach((l, i) => {
      const y = 21.2 + i * 7.1; x.fillStyle = PRINTED; x.fillText(l, 8, y);
      const at = found || !c.w ? -1 : l.indexOf(c.w);
      if (at >= 0) { found = true; const a = x.measureText(l.slice(0, at)).width, b = x.measureText(l.slice(0, at + c.w.length)).width; x.fillStyle = RED; x.fillRect(8 + a, y + 1.1, b - a, .42); }
    });
    foot(f, x, '翻面 · P. T. O.');
    worn(x);
  }
  function foot(f, x, right) {
    const c = f.card, name = window.Cards.nameOf(c.book), src = [name, c.page && `第 ${c.page} 页`].filter(Boolean).join(' · ');
    x.textAlign = 'left'; x.fillStyle = FAINT; x.font = `italic 3.7px Baskerville, "Kaiti SC", serif`;
    let t = src; while (t.length > 4 && x.measureText(t).width > 46) t = `${t.replace(/…$/, '').slice(0, -1)}…`;
    x.fillText(t, 8, 72.8); f.srcWide = x.measureText(t).width;
    if (right) { x.textAlign = 'right'; x.fillText(right, CW - 7, 72.8); }
  }
  // (where one ticks, on the back: mm from the card's upper left corner)
  const TICK = { no: [8, 59.4, 46, 8], yes: [73, 59.4, 46, 8], drop: [74, 59.4, 45, 8] };
  function paintBack(f, ticked = null) {
    const { x } = f.back, c = f.card;
    paper(x); x.textBaseline = 'alphabetic'; x.textAlign = 'left';
    x.fillStyle = PRINTED; x.font = `600 5.6px ${LATIN}`; const head = c.lemma || c.w; x.fillText(head, 8, 10.8);
    const hw = x.measureText(head).width; x.textAlign = 'right'; x.fillStyle = INK; fitted(x, c.zh || '没有写意思', CW - 24 - hw, 7.4, 3.4, HAND); if (!c.zh) x.fillStyle = 'rgba(90,72,46,.5)'; x.fillText(c.zh || '没有写意思', CW - 8, 11);
    x.textAlign = 'left'; x.fillStyle = '#4c3d2a'; x.font = `4.9px ${KAI}`;
    breakLines(c.tr || '', CW - 16, (t) => x.measureText(t).width, 4).forEach((l, i) => x.fillText(l, 8, 21.2 + i * 7.1));
    // (when it was asked before, and how it went)
    const past = (c.asked || []).slice(-7);
    if (past.length) {
      x.font = `4px ${LATIN}`; let X = 8; const y = 21.2 + 4 * 7.1;
      x.fillStyle = FAINT; x.font = `4px ${KAI}`; x.fillText('问过', X, y); X += 11;
      for (const [day, ok] of past) { const t = `${+day.slice(5, 7)}.${+day.slice(8)}`; x.fillStyle = FAINT; x.font = `4px ${LATIN}`; x.fillText(t, X, y); X += x.measureText(t).width + 1; mark(x, X, y - 2.8, 2.8, ok, .34); X += 6.4; }
    }
    const box = ([X, Y, w], t, k) => {
      x.strokeStyle = PRINTED; x.lineWidth = .28; x.strokeRect(X, Y + 1.4, 4.6, 4.6);
      x.fillStyle = PRINTED; x.font = `4.7px ${PRINT}`; x.textAlign = 'left'; x.fillText(t, X + 7, Y + 5.4);
      if (ticked === k) mark(x, X + .4, Y + .6, 4.6, k !== 'no', .62);
    };
    if (f.asking) { box(TICK.no, '忘了 · 回第一格', 'no'); box(TICK.yes, nextBox(c.box, true) > 5 ? '记得 · 记熟了' : `记得 · 进第${NAMES[nextBox(c.box, true) - 1]}格`, 'yes'); }
    else {
      x.fillStyle = PRINTED; x.font = `4.7px ${PRINT}`; x.fillText(c.box > 5 ? '记熟了' : c.due <= today() ? '今天该问' : `${dayText(c.due)}再问`, 8, TICK.drop[1] + 5.4);
      box(TICK.drop, f.sure ? '再点一下就抽掉' : '抽掉这张', 'drop');
    }
    foot(f, x, '');
    worn(x);
  }
  // a tick or a cross in ink, as a pen makes it
  function mark(x, X, Y, s, ok, wide) {
    x.strokeStyle = ok ? INK : RED; x.lineWidth = wide; x.lineCap = 'round'; x.lineJoin = 'round'; x.beginPath();
    if (ok) { x.moveTo(X, Y + s * .55); x.quadraticCurveTo(X + s * .22, Y + s * .7, X + s * .34, Y + s); x.quadraticCurveTo(X + s * .55, Y + s * .4, X + s * 1.12, Y - s * .12); }
    else { x.moveTo(X + s * .05, Y + s * .08); x.quadraticCurveTo(X + s * .5, Y + s * .55, X + s * .95, Y + s * .98); x.moveTo(X + s * .92, Y + s * .02); x.quadraticCurveTo(X + s * .5, Y + s * .45, X + s * .08, Y + s); }
    x.stroke(); x.lineCap = 'butt';
  }

  // ---------------------------------------------------------------- cards on their way. u 0: in its place behind a guide; 1: held up to be read. side 0 front, 1 back
  const flights = [];
  function newFlight() {
    const side = () => { const [c, x] = canvas(CW, CH, PX); const t = tex(c); t.anisotropy = 8; return { c, x, t }; };
    const f = { o: new THREE.Group(), front: side(), back: side(), card: null, u: 0, v: 0, want: 0, side: 0, turn: 0, slot: [0, 0], home: true };
    const plane = (s, back) => { const geo = new THREE.PlaneGeometry(CW, CH, 8, 1).rotateX(Math.PI / 2); const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); if (back) geo.rotateZ(Math.PI); return mesh(f.o, geo.translate(0, back ? .2 : -.2, 0), paperM(s.t, { side: THREE.FrontSide, lo: .62 }), 5); };
    f.sides = [plane(f.front), plane(f.back, true)];
    const edge = paperM(paperSheet()), rim = new THREE.BoxGeometry(CW, .38, CH); rim.attributes.uv.array.forEach((_, i, a) => { a[i] = i % 2 ? 84 / 128 : 160 / 260; });
    mesh(f.o, rim, edge, 4);
    f.o.visible = false; f.o.matrixAutoUpdate = false; g.add(f.o);
    flights.push(f);
    return f;
  }
  // (shut: the held cards' pictures let go of; made again as it is next opened)
  function rest() { letGoOf(api); ready = null; for (const f of flights.splice(0)) { g.remove(f.o); for (const s of [f.front, f.back]) { s.t.dispose(); s.c.width = 0; } f.o.traverse((o) => { o.geometry?.dispose(); }); } }
  const free = () => flights.find((f) => f.home) || (flights.length < 3 ? newFlight() : null);
  // where it is read: square to the eye, q px to a mm, its middle at cy
  function readAt() {
    const e = eye; if (!e) return { y: -400, z: 300, q: 4 };
    const q = Math.min(6.4, innerWidth * .8 / CW, innerHeight * .46 / CH), dist = e.f / q, cy = innerHeight * .335;
    return { y: e.y + dist, z: e.z - (cy - e.c[1]) * dist / e.f, x: (innerWidth / 2 - e.c[0]) * dist / e.f, q, cy };
  }
  const _a = new THREE.Matrix4(), _b = new THREE.Matrix4();
  function placeFlight(f) {
    f.o.visible = !f.home;
    if (f.home) return;
    // (straight up out of the others first, then over to be read)
    const [i, d] = f.slot, up = part(f.u, 0, .42), e = part(f.u, .3, 1), r = readAt(), H = CH + 22;
    const x0 = 0, y0 = Y0 + i * GAP + d + (CH / 2) * sin + H * sin * up, z0 = FLOOR + (CH / 2) * cos + H * cos * up;
    const x = x0 + ((r.x || 0) - x0) * e, y = y0 + (r.y - y0) * e, z = z0 + (r.z - z0) * e + 26 * Math.sin(Math.PI * e);
    const spin = Math.PI * smooth(f.turn);
    // (turned over about its upright middle, a little nearer as it goes round)
    _a.makeTranslation(x, y - 14 * Math.sin(spin), z).multiply(_b.makeRotationX(-LEAN * (1 - e))).multiply(_b.makeRotationZ(spin));
    f.o.matrix.copy(_a); f.o.matrixWorldNeedsUpdate = true;
    // (held up to the light to be read)
    for (const s of f.sides) s.material.uniforms.tint.value.setScalar(1.1 + (.95 - .65 * host.day()) * e);
  }

  // ---------------------------------------------------------------- the asking
  const cards = () => window.Cards?.list?.() || [], due = () => window.Cards?.due?.() || [], today = () => window.Cards?.today?.() || '';
  let p = 0, v = 0, want = 0, then = null, eye = null, disposed = false, queue = [], reading = null, at = -1, ready = null, leaf = null;
  function light(room, lamp) { L.room.copy(room); L.lamp = lamp ? lamp.clone() : null; if (made) shade(); }
  const L = { room: new THREE.Vector3(-.4, -.5, .75), lamp: null };
  g.userData.setLight = light;
  const shadow = makeSolidShadow(kit, 2);
  g.add(shadow.mesh);
  const corners = (w, d, z0, z1) => [z0, z1].flatMap((z) => [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, y]) => new THREE.Vector3(x, y, z)));
  const SOLID = corners(W / 2, D / 2, 0, HB), LID = corners(W / 2 + 2.5, D / 2 + 2.5, 0, RING + TOP).map((q) => q.setY(q.y - D / 2)), FOOT = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [a * (W / 2 + 2.5), b * (D / 2 + 2.5)]);
  function shade() { lid.updateMatrix(); shadow.set([{ pts: SOLID }, { pts: LID.map((q) => q.clone().applyMatrix4(lid.matrix)) }], FOOT, L.room, L.lamp); }
  function setPose() {
    lid.rotation.x = -OPEN * part(p, .24, .92);
    if (made) shade();
  }
  function tell() { const r = kit.rec(); if (!r) return; const n = due().length, all = cards().length; r.tip = `生词卡片匣 · ${!all ? '还没有卡片' : n ? `今天该问 ${n} 张` : '今天没有要问的'}（点一下打开 · 按住拖动）`; }
  async function load() { try { await window.Cards?.load?.(); } catch { /* the server away: what was had */ } if (disposed) return; onchange(); }
  function onchange() { if (disposed) return; tell(); if (made && !flights.some((f) => !f.home)) pack(); if (made && p < 1) paintLid(); host.wake?.(); }
  document.addEventListener('cardschange', onchange);

  // (a card painted while there is time: the next one while this is read)
  function prepare(card, asking, i, d) {
    const f = free();
    if (!f) return null;
    Object.assign(f, { card, asking, sure: false, side: 0, turn: 0, u: 0, v: 0, want: 0, slot: [i, d], down: false });
    paintFront(f); refresh(f.sides[0]); paintBack(f); refresh(f.sides[1]);
    return f;
  }
  const slotOf = (c) => { const i = Math.min(6, c.box) - 1, l = stand(cards())[i], k = l.findIndex((o) => o.id === c.id); return [i, depthOf(Math.max(0, Math.min(k, MOST - 1)), l.length)]; };
  function raise(f) { f.home = false; f.want = 1; reading = f; pack(); placeFlight(f); host.wake?.(); }
  function lower(f, slot) { if (slot) f.slot = slot; f.want = 0; f.down = true; if (reading === f) reading = null; host.wake?.(); }
  function ask() {                                        // (the next of the day's cards up)
    if (want !== 1 || leaf) return;
    const c = queue[0];
    if (!c) { ready = null; paintLid(); return; }
    const f = ready?.card?.id === c.id ? ready : prepare(c, true, ...slotOf(c));
    ready = null;
    if (f) { queue.shift(); raise(f); }
  }
  function flip() { const f = reading; if (!f || f.u < .6) return; f.side = 1 - f.side; host.wake?.(); }
  function answer(ok) {
    const f = reading;
    if (!f || !f.asking || f.u < 1 || f.turn < 1) return;
    const c = f.card, box = nextBox(c.box, ok);
    paintBack(f, ok ? 'yes' : 'no'); refresh(f.sides[1]);
    f.asking = false; reading = null;
    went.asked++; if (ok) went.known++;
    const sent = window.Cards.answer(c.id, ok).catch(() => { went.asked--; if (ok) went.known--; paste.said = ''; paintLid(['没有记下', '服务器没有应；这张还算没问']); return null; });
    // (the tick seen, then down behind the guide it now belongs to; the next comes up as it goes)
    hush = { t: .34, f, go: () => { const l = stand(cards())[box - 1]; lower(f, [box - 1, depthOf(Math.min(MOST - 1, l.length), l.length + 1)]); }, sent };
    host.wake?.();
  }
  let hush = null;
  // looking through a compartment: its k-th card up
  function look(i, k) {
    const l = stand(cards())[i], c = l[k];
    if (!c) return;
    queue = []; ready = null;
    const old = reading, from = leaf;
    leaf = { i, k };
    if (old) lower(old, from ? slotOf(old.card) : slotOf(old.card));
    const f = prepare(c, false, ...slotOf(c));
    if (f) raise(f);
  }
  async function dropIt(f) {
    if (!f.sure) { f.sure = true; paintBack(f); refresh(f.sides[1]); return; }
    paintBack(f, 'drop'); refresh(f.sides[1]);
    const id = f.card.id;
    if (await window.Cards.drop(id)) { f.gone = true; reading = null; leaf = null; f.away = 0; host.wake?.(); }
  }

  // ---------------------------------------------------------------- opening, shutting
  function frame(instant) {                                      // (the eye before it: level, some way over it; all of it on the window, the lid up)
    const s = Math.min((innerHeight - 96) / 322, innerWidth * .9 / (W + 24)), up = .6;
    eye = kit.look({ up, s, cy: (30 + (innerHeight - 66)) / 2 / innerHeight + 112 * s / innerHeight }, instant);
  }
  function open() {
    if (want === 1) return;
    build();
    want = 1; then = null; leaf = null; hold(api);
    if (p === 0) went = { asked: 0, known: 0 };
    frame();
    load().then(() => { if (want === 1 && !reading && !leaf && p < 1) deal(); });
    if (window.Cards?.list?.()) deal();
    host.wake?.();
  }
  function deal() {
    queue = due().slice().sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id)).slice(0, SITTING);
    paste.said = ''; paintLid();
    if (queue[0] && !ready && !reading) ready = prepare(queue[0], true, ...slotOf(queue[0]));
  }
  function close(after) {
    if (p === 0 && !want) { after?.(); return; }
    want = 0; then = after || null; queue = []; leaf = null; ready = null;
    if (hush) { hush.go(); hush = null; }
    if (reading) lower(reading, slotOf(reading.card));
    if (kit.view() === 'held') kit.go('desk');
    if (host.el()) host.el().title = '';
    host.wake?.();
  }

  function step(dt) {
    if (disposed || !made) return false;
    let busy = false;
    if (want === 1 && kit.view() !== 'held') close();
    const inAir = flights.some((f) => !f.home);
    // (the lid waits for a card still out)
    const goal = want === 1 || inAir ? 1 : 0;
    if (p !== goal || v) {
      const dir = goal > p ? 1 : goal < p ? -1 : 0, top = 1 / 1.35;
      v += Math.max(-dt * top / .14, Math.min(dt * top / .14, dir * top - v)); p += v * dt;
      if ((p >= 1 && goal === 1) || (p <= 0 && goal === 0)) { p = goal; v = 0; }
      p = clamp01(p); setPose(); busy = true;
    }
    if (hush) { hush.t -= dt; busy = true; if (hush.t <= 0) { const h = hush; hush = null; h.go(); } }
    for (const f of flights) {
      if (f.gone) {                                       // (taken out for good: down past the window's edge, into the reader's hand)
        f.away += dt / .5; placeFlight(f); _b.makeTranslation(0, -40 * f.away, -420 * f.away * f.away); f.o.matrix.premultiply(_b);
        if (f.away >= 1) { f.gone = false; f.home = true; placeFlight(f); pack(); paintLid(); }
        busy = true; continue;
      }
      if (f.home) continue;
      const top = 1 / (f.down ? .78 : .92), dir = f.want > f.u ? 1 : f.want < f.u ? -1 : 0;
      if (f.u !== f.want || f.v) {
        f.v += Math.max(-dt * top / .12, Math.min(dt * top / .12, dir * top - f.v)); f.u += f.v * dt;
        if ((f.u >= 1 && f.want === 1) || (f.u <= 0 && f.want === 0)) { f.u = f.want; f.v = 0; }
        f.u = clamp01(f.u); busy = true;
      }
      if (f.turn !== f.side) { f.turn += Math.sign(f.side - f.turn) * Math.min(Math.abs(f.side - f.turn), dt / .46); busy = true; }
      if (f.u === 0 && f.want === 0) { f.home = true; f.turn = 0; f.side = 0; pack(); paintLid(); }
      placeFlight(f);
    }
    if (want === 1 && p > .86 && !reading && !leaf && !hush && queue.length && !flights.some((f) => !f.home && f.u > .3)) { ask(); busy = true; }
    // (the one after it got ready while this one is read)
    if (want === 1 && reading && reading.u === 1 && !leaf && queue.length && !ready && flights.filter((f) => !f.home).length === 1) { ready = prepare(queue[0], true, ...slotOf(queue[0])); }
    if (p === 0 && want === 0 && then) { const f = then; then = null; setTimeout(f, 0); }
    if (p === 0 && want === 0 && flights.length) rest();
    return busy || p !== goal;
  }

  // ---------------------------------------------------------------- the pointer
  // (on the card held up: mm from its upper left corner; on the guides' cards: which)
  function onCard(cx, cy) {
    const f = reading; if (!f || f.u < 1) return null;
    const r = readAt(), X = (cx - innerWidth / 2) / r.q + CW / 2, Y = (cy - r.cy) / r.q + CH / 2;
    return X >= 0 && X <= CW && Y >= 0 && Y <= CH ? { X, Y } : null;
  }
  function onBox(cx, cy) {                                // (-> guide 0..5, 'box' or null)
    if (!eye) return null;
    const ray = (y) => { const d = y - eye.y; return [(cx - eye.c[0]) * d / eye.f, eye.z - (cy - eye.c[1]) * d / eye.f]; };
    for (let i = 0; i < N; i++) { const y = Y0 + i * GAP + CH * sin * .8, [x, z] = ray(y); if (Math.abs(x) <= CW / 2 && z >= HB - 4 && z <= FLOOR + (CH + 11) * cos) return i; }
    const [x, z] = ray(-D / 2), [xb, zb] = ray(D / 2);
    return (Math.abs(x) <= W / 2 && z >= 0 && z <= HB) || (Math.abs(xb) <= W / 2 && zb >= 0 && zb <= HB + D) ? 'box' : null;
  }
  const within = ([X, Y, w, h], q) => q.X >= X - 1 && q.X <= X + w && q.Y >= Y && q.Y <= Y + h;
  function what(cx, cy) {
    const q = onCard(cx, cy);
    if (q) {
      const f = reading, c = f.card;
      if (c.book && q.Y > 67 && q.X < 9 + (f.srcWide || 0) && q.X > 6 && c.page) return { does: 'book', tip: `翻开《${window.Cards.nameOf(c.book)}》第 ${c.page} 页`, over: true };
      if (f.turn === 1) {
        if (f.asking) { for (const k of ['no', 'yes']) if (within(TICK[k], q)) return { does: k, tip: k === 'yes' ? '记得（→）' : '忘了（←）', over: true }; }
        else if (within(TICK.drop, q)) return { does: 'drop', tip: f.sure ? '再点一下，这张就不要了' : '这张不要了', over: true };
      }
      return { does: 'flip', tip: f.side ? '翻回正面（空格）' : '翻面（空格）', over: true };
    }
    const i = onBox(cx, cy);
    if (i === null) return { does: 'out' };
    if (i === 'box') return {};
    const n = stand(cards())[i].length;
    return n ? { does: 'look', i, tip: `${i < 5 ? `第${NAMES[i]}格` : '记熟的'} · ${n} 张，翻看`, over: true } : { tip: `${i < 5 ? `第${NAMES[i]}格` : '记熟的'} · 空着` };
  }
  function click(cx, cy) {
    if (p < .5) { close(); return; }
    const w = what(cx, cy);
    if (w.does === 'out') close();
    else if (w.does === 'book') { const { book, page } = reading.card; close(() => host.openAt(book, page)); }
    else if (w.does === 'yes' || w.does === 'no') answer(w.does === 'yes');
    else if (w.does === 'drop') dropIt(reading);
    else if (w.does === 'flip') flip();
    else if (w.does === 'look') look(w.i, leaf?.i === w.i ? (leaf.k + 1) % stand(cards())[w.i].length : 0);
  }
  function key(e) {
    const k = e.key, f = reading;
    if (k === 'Escape') close();
    else if (k === 's' || k === 'S') close(() => host.leave());
    else if (leaf && (k === 'ArrowLeft' || k === 'ArrowRight')) { const n = stand(cards())[leaf.i].length; if (n) look(leaf.i, (leaf.k + (k === 'ArrowRight' ? 1 : n - 1)) % n); }
    else if (k === ' ' || k === 'Enter' || k === 'ArrowUp' || k === 'ArrowDown') flip();
    else if (k === 'ArrowLeft' || k === 'ArrowRight') { if (f && f.side === 1) answer(k === 'ArrowRight'); else flip(); }
    return true;
  }

  const api = {
    g, need: build, step, open, close, click, key, load,
    hover: (cx, cy) => (p < 1 ? {} : what(cx, cy)),
    wanted: () => want === 1,
    active: () => (want === 1 || p > 0) && !disposed,
    settle: setPose,
    state: () => (want === 1 ? { went, leaf, side: reading?.side, up: reading?.card, asking: reading?.asking } : null),
    restore(st) {
      build(); went = st.went; leaf = st.leaf; want = 1; p = 1; v = 0; hold(api); frame(true); setPose();
      const f = st.up && prepare(st.up, st.asking, ...slotOf(st.up));
      if (f) { raise(f); f.u = 1; f.side = f.turn = st.side; placeFlight(f); }
      deal();
      queue = leaf ? [] : queue.filter((c) => c.id !== st.up?.id);
    },
    probe: () => ({ p, want, queue: queue.length, reading: reading && { id: reading.card.id, u: reading.u, side: reading.side, turn: reading.turn, asking: reading.asking }, air: flights.filter((f) => !f.home).length, counts: [...counts], went: { ...went }, leaf, said: paste.said }),
    answer, flip, look, dropped: () => { if (reading) { reading.sure = true; dropIt(reading); } },
    dispose() { disposed = true; rest(); document.removeEventListener('cardschange', onchange); },
  };
  return api;
}
