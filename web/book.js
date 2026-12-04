// The book as a thing on the table, drawn with WebGL (three.js): taken up shut, laid down, opened
// at its ribbon, the ribbon taken up by its tail and laid out behind the book, and the camera comes
// down onto the open book until it is the reader's own spread, to the pixel; put away the same way
// backwards. One scene draws all of it: the table, the two blocks of pages with their thickness,
// the boards, the spine, the ribbon, their shadows.
//
// The reader's page and the scene's are the same picture. The server's Chrome lays the spread out
// as the reader does and photographs it (faces.py): each page, and what lies under each page (the
// stack of pages at its side, seen from above as a bevel of paper edges, and the pages beneath it,
// where its worn edge is chipped). A block of pages here is made of these: its top the page, its
// sloping sides cut along the bevel's outline as the reader draws it (read from its SVG), painted
// with the picture of what lies under it. At the end the camera is square over the book and its
// projection orthographic, so that every point of the block is where the reader's page puts it:
// the scene is laid over the reader's pages, or they over it, and nothing moves.
//
// The table is the window's own background, made again in a shader (its gradient and its three
// tiled pictures), so that it can be seen from further off: the camera rises to show the table
// round the book while the book comes and goes and the ribbon is laid aside.
//
// The ribbon is a chain of points (position-based dynamics: lengths, a stiffness against sharp
// folds, gravity, the blocks and the table to lie on), its head sewn in at the spine, its tail
// carried by an unseen hand along a path; drawn as a strip of silk with a thickness, its shadow
// cast along the light onto what lies beneath it.
import * as THREE from './vendor/three.module.js';

THREE.ColorManagement.enabled = false;              // colours as they are: the pictures pass through

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const B = 3.5;                                       // a board's thickness, px
const ZOOM = 1.42;                                   // the camera risen this much off the book (x its height)
const ease = (t) => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const inout = (t) => (t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const outC = (t) => 1 - (1 - t) ** 3;
const clamp01 = (t) => Math.min(1, Math.max(0, t));
const smooth = (a, b, x) => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k); };
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
function rng(seed) { let h = seed || 1; return () => { h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; h ^= h + Math.imul(h ^ (h >>> 7), 61); return ((h ^ (h >>> 14)) >>> 0) / 4294967296; }; }
const LEATHERS = [[122, 34, 30], [38, 84, 58], [36, 54, 104], [128, 74, 36], [92, 36, 64], [70, 52, 34]];

// ------------------------------------------------------------------ textures drawn here
function canvas(w, h, s) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
  const x = c.getContext('2d'); x.scale(s, s);
  return [c, x];
}
const leatherOf = (title) => LEATHERS[hash(title) % LEATHERS.length];
function leather(x, w, h, rgb, r) {
  x.fillStyle = `rgb(${rgb})`; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) {
    const cx = r() * w, cy = r() * h, rr = (0.05 + r() * 0.25) * Math.max(w, h), d = r() < .5;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, rr);
    g.addColorStop(0, d ? 'rgba(0,0,0,.10)' : 'rgba(255,230,200,.05)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  }
  const v = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * .3, w / 2, h / 2, Math.hypot(w, h) * .55);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(10,4,0,.35)');
  x.fillStyle = v; x.fillRect(0, 0, w, h);
}
let tile = null;
function grain(x, w, h, amt) {
  if (!tile) {
    tile = document.createElement('canvas'); tile.width = tile.height = 96;
    const t = tile.getContext('2d'), im = t.createImageData(96, 96), d = im.data;
    let q = 12345;
    for (let i = 0; i < d.length; i += 4) {
      q = Math.imul(q ^ (q >>> 13), 0x5bd1e995) >>> 0;
      const v = q & 255; d[i] = d[i + 1] = d[i + 2] = v > 127 ? 255 : 0; d[i + 3] = Math.abs(v - 127) * 2 * amt / 255;
    }
    t.putImageData(im, 0, 0);
  }
  x.fillStyle = x.createPattern(tile, 'repeat'); x.fillRect(0, 0, w, h);
}
const made = new Map();
const once = (k, f) => { if (!made.has(k)) { made.set(k, f()); while (made.size > 6) made.delete(made.keys().next().value); } return made.get(k); };
function gold(x, x0, y0, x1, y1) {
  const g = x.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, '#8a6a2a'); g.addColorStop(.3, '#e3c477'); g.addColorStop(.55, '#b08a3e');
  g.addColorStop(.8, '#efd58e'); g.addColorStop(1, '#8a6a2a');
  return g;
}
function cornerPiece(x, s) {
  x.beginPath();
  x.moveTo(0, s); x.quadraticCurveTo(0, 0, s, 0);
  x.moveTo(s * .15, s * .8); x.bezierCurveTo(s * .2, s * .35, s * .35, s * .2, s * .8, s * .15);
  x.moveTo(s * .3, s * .3); x.bezierCurveTo(s * .55, s * .35, s * .62, s * .55, s * .48, s * .62);
  x.bezierCurveTo(s * .38, s * .66, s * .32, s * .55, s * .42, s * .48);
  x.moveTo(s * .3, s * .3); x.bezierCurveTo(s * .35, s * .55, s * .55, s * .62, s * .62, s * .48);
  x.stroke();
  x.beginPath(); x.arc(s * .3, s * .3, s * .06, 0, Math.PI * 2); x.fill();
  for (const [a, b] of [[.95, .12], [.12, .95]]) { x.beginPath(); x.ellipse(s * a, s * b, s * .07, s * .035, a > b ? 0 : Math.PI / 2, 0, Math.PI * 2); x.fill(); }
}
// The cover: leather, a gold border and corner pieces, the title as a title page sets it: (PDF),
// (EPUB) left off, the author out of his brackets at the foot, a subtitle smaller under the title.
function cover(w, h, title) {
  const s = Math.min(2, devicePixelRatio || 1), [c, x] = canvas(w, h, s), r = rng(hash(title + 'cover'));
  const rgb = leatherOf(title);
  leather(x, w, h, rgb, r);
  grain(x, w, h, 26);
  boardRound(x, w, h);
  const G = gold(x, 0, 0, w, h);
  const m = Math.round(w * .055), m2 = Math.round(w * .075);
  x.strokeStyle = 'rgba(0,0,0,.45)'; x.lineWidth = 2.2;
  x.strokeRect(m + .8, m + .8, w - 2 * m, h - 2 * m);
  x.strokeStyle = G; x.lineWidth = 2.2; x.strokeRect(m, m, w - 2 * m, h - 2 * m);
  x.lineWidth = .9; x.strokeRect(m2, m2, w - 2 * m2, h - 2 * m2);
  const cs = w * .14;
  x.strokeStyle = G; x.fillStyle = G; x.lineWidth = 1.3;
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    x.save(); x.translate(sx > 0 ? m2 + 3 : w - m2 - 3, sy > 0 ? m2 + 3 : h - m2 - 3); x.scale(sx, sy);
    cornerPiece(x, cs); x.restore();
  }
  const parens = [...title.matchAll(/[(（]([^)）]*)[)）]/g)].map((mm) => mm[1].trim());
  const author = parens.find((a) => a && !/^(pdf|epub|mobi|azw3?|djvu|txt|scan(ned)?)$/i.test(a)) || '';
  let main = title.replace(/\s*[(（][^)）]*[)）]/g, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || title, subt = '';
  const cut = /\s*[:：]\s*|\s+[—–-]\s+/.exec(main) || /\s(?=The\s)/.exec(main.slice(8));
  if (cut) {
    const at = cut.index + (cut.input === main ? 0 : 8);
    [main, subt] = [main.slice(0, at).trim(), main.slice(at + cut[0].length).trim()];
  }
  const latin = !/[㐀-鿿]/.test(main);
  const face = latin ? 'Baskerville, "Libre Baskerville", Georgia, serif' : '"KingHwa_OldSong", "Songti SC", serif';
  const maxW = w - 2 * m2 - w * .2;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  function setLines(text, size, most, style = '', spacing = .05) {
    let fs = size, lines;
    for (;;) {
      x.font = `${style}${fs}px ${face}`;
      x.letterSpacing = latin ? `${(fs * spacing).toFixed(1)}px` : '0px';
      lines = []; let cur = '';
      for (const t of latin ? text.split(/\s+/) : [...text]) {
        const nxt = cur ? (latin ? cur + ' ' + t : cur + t) : t;
        if (x.measureText(nxt).width > maxW && cur) { lines.push(cur); cur = t; } else cur = nxt;
      }
      if (cur) lines.push(cur);
      if ((lines.length <= most && lines.every((l) => x.measureText(l).width <= maxW)) || fs < 9) break;
      fs *= .92;
    }
    return { lines, fs, font: x.font, ls: x.letterSpacing };
  }
  const T = setLines(latin ? main.toUpperCase() : main, w * .075, 3);
  const Sb = subt ? setLines(subt, T.fs * .62, 3, 'italic ', .01) : null;
  const lhT = T.fs * 1.3, lhS = Sb ? Sb.fs * 1.35 : 0;
  const gap = Sb ? T.fs * .9 : 0;
  const blockH = T.lines.length * lhT + gap + (Sb ? Sb.lines.length * lhS : 0);
  const top = h * .3 - blockH / 2;
  const pressed = (l, X, Y, f) => {
    x.fillStyle = 'rgba(0,0,0,.55)'; x.fillText(l, X + .7, Y + 1);
    x.fillStyle = gold(x, 0, Y - f / 2, 0, Y + f / 2); x.fillText(l, X, Y);
  };
  x.font = T.font; x.letterSpacing = T.ls;
  T.lines.forEach((l, i) => pressed(l, w / 2, top + lhT * (i + .5), T.fs));
  if (Sb) {
    const ry = top + T.lines.length * lhT + gap / 2;
    x.strokeStyle = G; x.lineWidth = .8;
    x.beginPath(); x.moveTo(w / 2 - w * .09, ry); x.lineTo(w / 2 + w * .09, ry); x.stroke();
    x.font = Sb.font; x.letterSpacing = Sb.ls;
    Sb.lines.forEach((l, i) => pressed(l, w / 2, ry + gap / 2 + lhS * (i + .5), Sb.fs));
  }
  const pw = Math.min(w - 2 * m2 - w * .08, maxW + w * .06), ph = blockH + T.fs * 1.6;
  x.strokeStyle = G; x.lineWidth = .9;
  x.strokeRect(w / 2 - pw / 2, top - T.fs * .8, pw, ph);
  x.strokeRect(w / 2 - pw / 2 + 3, top - T.fs * .8 + 3, pw - 6, ph - 6);
  if (author) {
    const fa = Math.min(w * .036, T.fs * .7);
    x.font = `${fa}px ${face}`; x.letterSpacing = latin ? `${(fa * .22).toFixed(1)}px` : '2px';
    pressed(latin ? author.toUpperCase() : author, w / 2, h - m2 - h * .07, fa);
  }
  x.letterSpacing = '0px';
  const oy = top - T.fs * .8 + ph + h * .06, os = w * .05;
  x.fillStyle = G; x.strokeStyle = G; x.lineWidth = 1.1;
  x.beginPath(); x.moveTo(w / 2, oy - os * .6); x.lineTo(w / 2 + os * .45, oy); x.lineTo(w / 2, oy + os * .6); x.lineTo(w / 2 - os * .45, oy); x.closePath(); x.fill();
  for (const d of [-1, 1]) {
    x.beginPath(); x.moveTo(w / 2 + d * os * .6, oy);
    x.bezierCurveTo(w / 2 + d * os * 1.4, oy - os * .5, w / 2 + d * os * 2.2, oy + os * .4, w / 2 + d * os * 3, oy); x.stroke();
    x.beginPath(); x.arc(w / 2 + d * os * 3.1, oy, os * .1, 0, Math.PI * 2); x.fill();
  }
  x.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 260; i++) {
    x.fillStyle = `rgba(${rgb},${.25 + r() * .5})`;
    x.beginPath(); x.arc(r() * w, r() * h, .4 + r() * 1.6, 0, Math.PI * 2); x.fill();
  }
  x.globalCompositeOperation = 'source-over';
  return c;
}
// a board's edges rounded off, and the groove of its joint along the spine: leather drawn over
// a thick board (light catching the round of the edge, dark where it turns away)
function boardRound(x, w, h) {
  const e = Math.max(3, w * .012);
  const band = (x0, y0, x1, y1, a0, a1) => {
    const g = x.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, `rgba(0,0,0,${a0})`); g.addColorStop(.35, 'rgba(255,236,210,.10)'); g.addColorStop(1, `rgba(0,0,0,${a1})`);
    return g;
  };
  x.fillStyle = band(0, 0, 0, e, .5, 0); x.fillRect(0, 0, w, e);
  x.fillStyle = band(0, h, 0, h - e, .55, 0); x.fillRect(0, h - e, w, e);
  x.fillStyle = band(w, 0, w - e, 0, .5, 0); x.fillRect(w - e, 0, e, h);
  // the joint: a groove a little in from the spine, a light ridge beside it
  const j = w * .045, gw = Math.max(2, w * .008);
  const g = x.createLinearGradient(j - gw * 2, 0, j + gw * 2, 0);
  g.addColorStop(0, 'rgba(255,236,210,0)'); g.addColorStop(.3, 'rgba(255,236,210,.10)'); g.addColorStop(.5, 'rgba(0,0,0,.42)');
  g.addColorStop(.7, 'rgba(255,236,210,.08)'); g.addColorStop(1, 'rgba(255,236,210,0)');
  x.fillStyle = g; x.fillRect(j - gw * 2, 0, gw * 4, h);
  x.fillStyle = band(0, 0, e, 0, .35, 0); x.fillRect(0, 0, e, h);
}
function plainLeather(w, h, title, k = 1) {
  const s = 1, [c, x] = canvas(w, h, s);
  leather(x, w, h, leatherOf(title).map((v) => v * k), rng(hash(title + 'back')));
  grain(x, w, h, 20);
  return c;
}
function spineTex(t, h, title) {
  const s = Math.min(2, devicePixelRatio || 1), [c, x] = canvas(t, h, s), r = rng(hash(title + 'spine'));
  leather(x, t, h, leatherOf(title).map((v) => v * .85), r);
  const g = x.createLinearGradient(0, 0, t, 0);
  g.addColorStop(0, 'rgba(0,0,0,.4)'); g.addColorStop(.5, 'rgba(255,240,220,.06)'); g.addColorStop(1, 'rgba(0,0,0,.4)');
  x.fillStyle = g; x.fillRect(0, 0, t, h);
  x.fillStyle = gold(x, 0, 0, t, 0);
  for (const f of [.08, .1, .3, .32, .68, .7, .9, .92]) x.fillRect(0, h * f, t, Math.max(.8, h * .004));
  return c;
}
// the edge of a block of pages seen square (its head): a line a leaf, each its own paper
function pageEdge(len, T, leaves) {
  const s = Math.min(2, devicePixelRatio || 1), [c, x] = canvas(len, Math.max(1, T), s);
  const rgbs = leaves.map((q) => S.leafCols?.[q - 1]?.rgb).filter(Boolean), n = Math.max(1, rgbs.length);
  x.fillStyle = 'rgb(214,196,158)'; x.fillRect(0, 0, len, T);
  const step = Math.max(1 / s, T / n);
  for (let i = 0, y = 0; y < T; i++, y += step) {
    const rgb = rgbs[Math.min(n - 1, Math.floor(i * step / T * n))] || [214, 196, 158];
    const k = .78 + .12 * Math.sin(i * 2.7);
    x.fillStyle = `rgb(${rgb.map((v) => Math.round(v * k)).join(',')})`; x.fillRect(0, y, len, step);
    x.fillStyle = 'rgba(60,40,15,.25)'; x.fillRect(0, y + step * .82, len, step * .18);
  }
  return c;
}
function paperOf() {
  const near = (S.leafCols || []).slice(0, 20).map((q) => q.rgb);
  return near.length ? [0, 1, 2].map((i) => Math.round(near.reduce((a, b) => a + b[i], 0) / near.length)) : [226, 210, 176];
}
// silk grosgrain: fine ribs across it, a thread down each edge (a tile 24 px long)
function silk(rw, title) {
  const s = 2, w = Math.max(4, Math.round(rw * s)), h = 48;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  const hue = ribbonHue(title);
  const g = x.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, `rgb(${hue.map((v) => v * .55)})`); g.addColorStop(.18, `rgb(${hue})`);
  g.addColorStop(.5, `rgb(${hue.map((v) => Math.min(255, v * 1.12))})`); g.addColorStop(.82, `rgb(${hue})`);
  g.addColorStop(1, `rgb(${hue.map((v) => v * .55)})`);
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 3) {
    x.fillStyle = 'rgba(0,0,0,.22)'; x.fillRect(0, y, w, 1);
    x.fillStyle = 'rgba(255,235,225,.10)'; x.fillRect(0, y + 1, w, 1);
  }
  x.fillStyle = 'rgba(255,230,210,.22)';
  x.fillRect(s * 1, 0, 1, h); x.fillRect(w - s * 1 - 1, 0, 1, h);
  const r = rng(hash(title + 'silk'));
  for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(${r() < .5 ? '0,0,0' : '255,240,230'},${(.04 + r() * .06).toFixed(3)})`; x.fillRect(r() * w, r() * h, 1 + r() * 2, 1); }
  return c;
}
const ribbonHue = (title) => [[150, 26, 38], [28, 70, 52], [40, 52, 110], [170, 120, 40]][hash(title + 'rib') % 4];
const ribbonW = (W) => Math.max(8, W * .032);
const ribbonX = (W, title) => W * .12 + (hash(title) % 30);
// the shadow the reader lays under the open book (#bookShadow: two box shadows, outside the box),
// drawn the same, to lie under the book on the table
function shadowTex(w, h) {
  const dpr = devicePixelRatio || 1, pad = 80;
  const c = document.createElement('canvas');
  c.width = Math.round((w + 2 * pad) * dpr); c.height = Math.round((h + 2 * pad) * dpr);
  const x = c.getContext('2d');
  const rect = (ctx) => { ctx.beginPath(); ctx.roundRect((pad - 10000) * dpr, pad * dpr, w * dpr, h * dpr, 3 * dpr); ctx.fill(); };
  for (const [oy, blur, a] of [[16, 36, .6], [4, 10, .45]]) {     // (the shape far off, its shadow brought back)
    x.save();
    x.shadowColor = `rgba(0,0,0,${a})`; x.shadowBlur = blur * dpr; x.shadowOffsetX = 10000 * dpr; x.shadowOffsetY = oy * dpr;
    x.fillStyle = '#000'; rect(x); x.restore();
  }
  // (and under the box as well, not cut out of it: hidden by the book where it lies, cut out it left
  // a hard edge round where it lay as soon as the book was lifted from it or opened over it)
  return { c, pad };
}

// ------------------------------------------------------------------ materials
// Pictures pass through as they are (premultiplied, unconverted); a face tilted from where it lies
// in the reader darkens as it turns from the light: by how much less it is lit than it was there
// (so that it is its picture exactly where it lies in the reader).
const LIT_VS = `
varying vec2 vUv; varying vec3 vN; varying vec3 vN0;
void main() {
  vUv = uv;
  vN = normalize(mat3(modelMatrix) * normal);
  vN0 = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const LIT_FS = `
uniform sampler2D map; uniform vec3 L; uniform float opacity, relative, k, lo; uniform vec3 tint;
varying vec2 vUv; varying vec3 vN; varying vec3 vN0;
float lit(vec3 n) { return 1.0 - max(0.0, 1.0 - dot(n, L) / L.z) * k; }
void main() {
  vec4 c = texture2D(map, vUv);
  if (c.a < 0.004) discard;
  vec3 n = gl_FrontFacing ? vN : -vN;
  float s = lit(n);
  if (relative > 0.5) s /= max(0.05, lit(normalize(vN0)));
  c.rgb *= clamp(s, lo, 1.15) * tint;
  gl_FragColor = c * opacity;
}`;
function litMat(tex, o = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, L: { value: new THREE.Vector3(0, 0, 1) }, opacity: { value: 1 },
      relative: { value: o.relative ? 1 : 0 }, k: { value: o.k ?? .55 }, lo: { value: o.lo ?? .3 },
      tint: { value: new THREE.Vector3(1, 1, 1) } },
    vertexShader: LIT_VS, fragmentShader: LIT_FS,
    transparent: true, depthWrite: true, depthTest: true, side: o.side ?? THREE.FrontSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    polygonOffset: !!o.behind, polygonOffsetFactor: o.behind ? 1 : 0, polygonOffsetUnits: o.behind ? 2 : 0,
  });
}
function texOf(src, o = {}) {
  const t = new THREE.Texture(src);
  t.flipY = false;
  t.premultiplyAlpha = !(src instanceof ImageBitmap);          // (the faces' bitmaps are premultiplied)
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = o.mip !== false;
  t.minFilter = o.mip === false ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  if (o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
// a board's edge across its thickness: round, lit along its middle
function edgeTex(rgb) {
  const [c, x] = canvas(4, 16, 1), g = x.createLinearGradient(0, 0, 0, 16);
  const at = (k) => `rgb(${rgb.map((v) => Math.round(v * k)).join(',')})`;
  g.addColorStop(0, at(.45)); g.addColorStop(.4, at(.85)); g.addColorStop(.6, at(.8)); g.addColorStop(1, at(.38));
  x.fillStyle = g; x.fillRect(0, 0, 4, 16);
  return texOf(c, { mip: false });
}
const solidTex = (rgb) => { const [c, x] = canvas(4, 4, 1); x.fillStyle = `rgb(${rgb.map(Math.round)})`; x.fillRect(0, 0, 4, 4); return texOf(c, { mip: false }); };

// the table: the window's background (style.css, body), made again: its gradient, worked out here,
// under its three pictures, each repeated from the window's corner as the browser repeats it
const TABLE_VS = `
varying vec2 vP;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = vec2(w.x, -w.y);                           // (the window's px: y down)
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const TABLE_FS = `
uniform sampler2D t0, t1, t2; uniform vec2 s0, s1, s2, vp; uniform float opacity;
varying vec2 vP;
vec4 over(vec4 a, vec4 b) { return a + b * (1.0 - a.a); }
void main() {
  vec2 e = (vP - vec2(vp.x * 0.5, 0.0)) / vec2(1.2 * vp.x, 0.8 * vp.y);
  float t = clamp(length(e), 0.0, 1.0);
  vec4 c = vec4(mix(vec3(35.0, 42.0, 44.0), vec3(29.0, 35.0, 36.0), t) / 255.0, 1.0);
  c = over(texture2D(t2, vP / s2), c);
  c = over(texture2D(t1, vP / s1), c);
  c = over(texture2D(t0, vP / s0), c);
  gl_FragColor = c * opacity;
}`;
let tableJob = null;
function tableTiles() {
  if (tableJob) return tableJob;
  const urls = [...getComputedStyle(document.body).backgroundImage.matchAll(/url\("((?:[^"\\]|\\.)*)"\)/g)].map((m) => m[1].replace(/\\(.)/g, '$1'));
  const dpr = devicePixelRatio || 1;
  tableJob = Promise.all(urls.slice(0, 3).map((u) => new Promise((res) => {
    const im = new Image();
    im.onload = () => {
      const w = im.naturalWidth || 160, h = im.naturalHeight || 160;
      const c = document.createElement('canvas'); c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      res({ tex: texOf(c, { repeat: true }), size: new THREE.Vector2(w, h) });
    };
    im.onerror = () => res(null);
    im.src = u;
  }))).then((ts) => (ts.length === 3 && ts.every(Boolean) ? ts : null));
  return tableJob;
}

// ------------------------------------------------------------------ the camera
// Square over the window, at the reader's own scale, everything where the reader has it: an
// orthographic projection of the window's px (k = 1). Risen off the table (zoom > 1) it sees in
// perspective from a point above the book (eye), the table and the book smaller towards it. In
// between, the two projections mixed: both put the table's plane where the reader has it.
const EYE = { x: 0, y: 0 };
function project(cam, zoom, k) {
  const Wv = innerWidth, Hv = innerHeight, D = Hv * 2.6, zr = 6000;
  const ax = 2 * EYE.x / Wv - 1, ay = 1 - 2 * EYE.y / Hv;
  const P = [
    2 / Wv, 0, -ax / D, ax * zoom - (ax + 1),
    0, 2 / Hv, -ay / D, ay * zoom + (1 - ay),
    0, 0, -1 / zr, 0,
    0, 0, -1 / D, zoom];
  const O = [2 / Wv, 0, 0, -1, 0, 2 / Hv, 0, 1, 0, 0, -1 / zr, 0, 0, 0, 0, 1];
  const M = P.map((p, i) => p * (1 - k) + O[i] * k);
  cam.projectionMatrix.set(...M);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
}

// ------------------------------------------------------------------ the renderer
let R = null;
function renderer() {
  if (R && !R.gl.getContext().isContextLost()) return R;
  const c = document.createElement('canvas');
  c.className = 'bk-scene';
  let gl;
  try {
    gl = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  } catch (e) { console.warn('book: WebGL', e); return null; }
  gl.outputColorSpace = THREE.LinearSRGBColorSpace;
  gl.setClearColor(0x000000, 0);
  gl.sortObjects = true;
  const cam = new THREE.Camera();
  cam.matrixAutoUpdate = false; cam.matrixWorldAutoUpdate = false;
  const scene = new THREE.Scene();
  R = { gl, c, cam, scene, table: null };
  return R;
}
function sizeTo() {
  R.gl.setPixelRatio(devicePixelRatio || 1);
  R.gl.setSize(innerWidth, innerHeight, true);
}

// ------------------------------------------------------------------ the scene: what the reader shows
// The spread as the reader has laid it out (its pages hidden under the scene or not yet shown):
// where the pages are, where their stacks are and their outlines.
function spread() {
  const vs = document.querySelector('#pagebox > .row:not(.turning) .sheet.verso:not(.blank)');
  const rs = document.querySelector('#trans > .row:not(.turning) .sheet.recto:not(.blank)');
  if (!vs || !rs) return null;
  const a = vs.getBoundingClientRect(), b = rs.getBoundingClientRect();
  if (b.width < 50) return null;
  const dpr = devicePixelRatio || 1, snap = (v) => Math.round(v * dpr) / dpr;
  const X = snap(b.left), Y = snap(b.top);
  const outline = (sheet) => {
    const svg = sheet.closest('.row')?.querySelector(':scope > .edges > svg');
    const pg = svg && [...svg.querySelectorAll('polygon')].find((p) => !p.classList.contains('under'));
    if (!pg) return null;
    const r = svg.getBoundingClientRect();
    const pts = pg.getAttribute('points').trim().split(/\s+/).map((s) => s.split(',').map(Number)).map(([x, y]) => [r.left + x - X, r.top + y - Y]);
    return pts.length === 7 ? pts : null;
  };
  const local = (r) => r && { x: r.x - X, y: r.y - Y, w: r.w, h: r.h };
  return { X, Y, W: b.width, H: b.height, vx: snap(a.left) - X, vl: outline(vs), rl: outline(rs),
    vb: local(window.baseRect?.('l')), rb: local(window.baseRect?.('r')) };
}

// One block of pages: its top the page's picture, its sides cut along the stack's outline as the
// reader draws it and painted with the picture of what lies under the page; under it a board.
// side 1: the recto's (to the right of the spine), -1: the verso's. Local coordinates: x from the
// spine, y down the page (the window's px), z up; built in three's y-up as (x, -y, z).
const V = (x, y, z) => new THREE.Vector3(x, -y, z);
function block(g, side, pics, o) {
  const grp = new THREE.Group();
  const W = g.W, H = g.H, dpr = devicePixelRatio || 1;
  const base = side > 0 ? g.rb : g.vb, face = side > 0 ? pics.recto : pics.verso, under = side > 0 ? pics.rbase : pics.vbase;
  // (no pages on this side, the stack not drawn: an outline of no thickness, round the page)
  const e = side > 0 ? g.W : g.vx;
  const out = (side > 0 ? g.rl : g.vl) || [[e, 0], [e, 0], [e, H], [e, H], [e / 2, H], [0, H], [e, H]];
  const x0 = side > 0 ? 0 : g.vx;                            // the page's near-spine... its left edge
  // the page: pixel for pixel from its corner (its picture is whole device pixels)
  const pw = face.width / dpr, ph = face.height / dpr;
  const left = side > 0 ? 0 : g.vx;
  const uvOf = (x, y, r) => [(x - r.x) / r.w, (y - r.y) / r.h];
  const quad = (pts, uvs, mat) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap((p) => [p.x, p.y, p.z]), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs.flat(), 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; return m;
  };
  const top = quad([V(left, 0, 0), V(left, ph, 0), V(left + pw, ph, 0), V(left + pw, 0, 0)], [[0, 0], [0, 1], [1, 1], [1, 0]],
    litMat(o.texs.face, { relative: true }));
  top.renderOrder = o.order + 3;
  // what lies under the page (the pages beneath, seen where its edge is chipped): flat, behind it
  const ux0 = base ? base.x : left, uy0 = base ? base.y : 0, uw = base ? base.w : pw, uh = base ? base.h : ph;
  const pageQ = [[left, 0], [left, H], [left + pw, H], [left + pw, 0]];
  const und = quad(pageQ.map(([x, y]) => V(x, y, 0)), pageQ.map(([x, y]) => uvOf(x, y, { x: ux0, y: uy0, w: uw, h: uh })),
    litMat(o.texs.under, { relative: true, behind: true }));
  und.renderOrder = o.order + 1;
  grp.add(und, top);
  // its stack: the bevel the reader draws, as the sloping sides of the block. The outline's points:
  // 0 the page's outer top corner, 1 the stack's outer top, 2 its outer bottom, 3 its foot's outer
  // end, 4 the foot's middle, 5 the spine's foot, 6 the page's outer bottom corner.
  let Tz = 1.5;
  const morphs = [];                                      // [geometry, as the reader draws it, square]
  if (out && base) {
    const o_ = Math.abs(out[1][0] - out[0][0]);
    // (deeper than the slope the reader draws: seen square from above when it lies open, its depth
    // shows only in the turn, and there the block looked thin, a few sheets of card)
    Tz = Math.max(2, o_ / .32);
    const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const along = (pts, t) => {                              // a point a fraction of the way along a polyline
      const ls = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
      let d = t * ls.reduce((a, b) => a + b, 0), i = 0;
      while (i < ls.length - 1 && d > ls[i]) d -= ls[i++];
      return lerp(pts[i], pts[i + 1], ls[i] ? d / ls[i] : 0);
    };
    const runs = [[[out[0], out[6]], [out[1], out[2]], 32], [[out[6], out[6]], [out[2], out[3]], 4], [[out[6], out[5]], [out[3], out[4], out[5]], 32]];
    const P = [], U = [], I = [], SQ = [];
    for (const [tp, bt, n] of runs) {
      const s0 = P.length / 3 / 2;
      for (let i = 0; i <= n; i++) {
        const t = i / n, a = along(tp, t), b = along(bt, t);
        for (const [pt, z] of [[a, 0], [b, -Tz]]) { P.push(pt[0], -pt[1], z); U.push(...uvOf(pt[0], pt[1], base)); }
        SQ.push(a[0], -a[1], 0, a[0], -a[1], -Tz);           // (shut: its sides square, under the page's edge)
        if (i) { const q = s0 + i; I.push(2 * q - 2, 2 * q - 1, 2 * q, 2 * q - 1, 2 * q + 1, 2 * q); }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    // facing out of the block, upwards: the winding as the side requires
    geo.setIndex(side < 0 ? I : I.map((v, i) => (i % 3 === 1 ? I[i + 1] : i % 3 === 2 ? I[i - 1] : v)));
    geo.computeVertexNormals();
    morphs.push([geo, Float32Array.from(P), Float32Array.from(SQ)]);
    const bev = new THREE.Mesh(geo, litMat(o.texs.under, { relative: true })); bev.frustumCulled = false;
    bev.renderOrder = o.order;
    grp.add(bev);
    // under it all, the bottom of the block and its board: the outline at the stack's foot
    const foot = [[0, 0], out[1], out[2], out[3], out[4], out[5]];
    const ex = out[0][0], footSq = [[0, 0], [ex, 0], [ex, H], [ex, H], [ex / 2, H], [0, H]];
    const shape = foot.map(([x, y]) => new THREE.Vector2(x, -y));
    const tris = THREE.ShapeUtils.triangulateShape(shape, []);
    const xs = foot.map((p) => p[0]), ys = foot.map((p) => p[1]);
    const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
    const slab = (z, tex, flip) => {
      const g2 = new THREE.BufferGeometry();
      g2.setAttribute('position', new THREE.Float32BufferAttribute(foot.flatMap(([x, y]) => [x, -y, z]), 3));
      morphs.push([g2, Float32Array.from(foot.flatMap(([x, y]) => [x, -y, z])), Float32Array.from(footSq.flatMap(([x, y]) => [x, -y, z]))]);
      // the cover is read when the book is shut (this side turned over): its picture across the board
      g2.setAttribute('uv', new THREE.Float32BufferAttribute(foot.flatMap(([x, y]) => [side > 0 ? (x - bx0) / (bx1 - bx0) : (bx1 - x) / (bx1 - bx0), (y - by0) / (by1 - by0)]), 2));
      g2.setIndex(tris.flatMap(([a, b, c]) => (flip ? [a, c, b] : [a, b, c])));
      g2.computeVertexNormals();
      const m = new THREE.Mesh(g2, litMat(tex, { k: .7, lo: .25 })); m.frustumCulled = false; return m;
    };
    const ccw = THREE.ShapeUtils.isClockWise(shape) ? 1 : 0;
    const boardBottom = slab(-Tz - B, o.texs.board, !ccw); boardBottom.renderOrder = o.order;
    grp.add(boardBottom);
    // the board's edge, round its outline
    const E = [], EU = [], EI = [];
    const ESQ = [];
    foot.forEach(([x, y], i) => { E.push(x, -y, -Tz, x, -y, -Tz - B); EU.push(i / 6, 0, i / 6, 1); const [qx, qy] = footSq[i]; ESQ.push(qx, -qy, -Tz, qx, -qy, -Tz - B); });
    for (let i = 0; i < foot.length; i++) {
      const a = 2 * i, b = 2 * ((i + 1) % foot.length);
      EI.push(...(ccw ? [a, b, a + 1, b, b + 1, a + 1] : [a, a + 1, b, b, a + 1, b + 1]));
    }
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.Float32BufferAttribute(E, 3));
    eg.setAttribute('uv', new THREE.Float32BufferAttribute(EU, 2));
    eg.setIndex(EI); eg.computeVertexNormals();
    morphs.push([eg, Float32Array.from(E), Float32Array.from(ESQ)]);
    const em = new THREE.Mesh(eg, litMat(o.texs.boardEdge, { k: .7, lo: .25, side: THREE.DoubleSide })); em.frustumCulled = false;
    em.renderOrder = o.order;
    grp.add(em);
    // its head: the pages' edges seen square (hidden in the reader: it slopes in under the block)
    const head = quad([V(0, 0, 0), V(out[0][0], 0, 0), V(out[1][0], out[1][1], -Tz), V(0, 0, -Tz)],
      [[0, 0], [1, 0], [1, 1], [0, 1]], litMat(o.texs.head, { k: .6, lo: .3, side: THREE.DoubleSide }));
    head.renderOrder = o.order;
    { const hp = head.geometry.attributes.position.array; const sq = Float32Array.from(hp); sq[6] = out[0][0]; sq[7] = 0; morphs.push([head.geometry, Float32Array.from(hp), sq]); }
    grp.add(head);
  }
  // (how far the stack's foot reaches out beyond the page, at the table: the ribbon goes over it)
  const foot = out && base ? Math.max(H, out[3][1], out[4][1], out[5][1]) : H;
  // the block's sides as the reader draws its stack (a slope of paper edges, lying open) or square
  // (u = 1: shut, a block of pages as it is, not a trapezoid widening to the table)
  let mu = 0;
  const square = (u) => {
    if (Math.abs(u - mu) < 1e-4) return; mu = u;
    for (const [geo, a, b] of morphs) {
      const p = geo.attributes.position.array;
      for (let i = 0; i < p.length; i++) p[i] = a[i] + (b[i] - a[i]) * u;
      geo.attributes.position.needsUpdate = true; geo.computeVertexNormals();
    }
  };
  // (square while it is carried and shut: a block of pages. Opened and pressed flat at its spine,
  // its pages spread out to the slope the reader draws round them: press(), at the end of the
  // opening, before the camera comes down; and gathered up again first thing when it is closed)
  square(1);
  return { grp, top, Tz, x0, foot: H, square };
}

// the scene for a spread: the two blocks, the spine, the ribbon, the shadows
function build(g, pics, book, p) {
  const s = R.scene;
  const W = g.W, H = g.H, title = book.title;
  const N = total(book);
  const texs = (face, under) => ({
    face: texOf(face), under: texOf(under),
    board: null, boardEdge: edgeTex(leatherOf(title)),
    head: texOf(pageEdge(W, 12, []), { mip: false }),
  });
  const root = new THREE.Group();                            // the book where it lies: its spine's head
  const coverTex = texOf(once(`c|${title}|${Math.round(W)}|${Math.round(H)}`, () => cover(W, H, title)));
  const backTex = texOf(plainLeather(W / 2, H / 2, title, .8));
  const rT = texs(pics.recto, pics.rbase); rT.board = backTex;
  const vT = texs(pics.verso, pics.vbase); vT.board = coverTex;
  const right = block(g, 1, pics, { texs: rT, order: 10 });
  const left = block(g, -1, pics, { texs: vT, order: 30 });
  const hinge = new THREE.Group();                           // the pages before the ribbon and the front board
  hinge.add(left.grp);
  root.add(right.grp, hinge);
  // the table under the thicker side; the book's shadow on it, as the reader draws it
  const zt = -Math.max(right.Tz, left.Tz) - B - .5;
  const rowL = (g.vl ? Math.min(...g.vl.map((q) => q[0])) : g.vx), rowR = (g.rl ? Math.max(...g.rl.map((q) => q[0])) : W);
  // (two: under the whole spread once it is open, under the right side alone while it is shut)
  const shadowOf = (l, r) => {
    const sh = shadowTex(r - l, H);
    const mat = new THREE.MeshBasicMaterial({ map: texOf(sh.c), transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    mat.map.premultiplyAlpha = true; mat.map.flipY = true;          // (a plane's v runs up)
    const w = sh.c.width / devicePixelRatio, h = sh.c.height / devicePixelRatio;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(l - sh.pad + w / 2, -(-sh.pad + h / 2), zt + .1);
    m.renderOrder = -5; m.frustumCulled = false;
    root.add(m); return m;
  };
  const shadow = shadowOf(rowL, rowR), shadowR = shadowOf(0, rowR);
  // the spine: round, from the back board's edge at the spine to the front board's, wherever that is
  const spineGeo = new THREE.BufferGeometry(), NS = 12;
  spineGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((NS + 1) * 2 * 3), 3));
  spineGeo.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: NS + 1 }, (_, i) => [i / NS, 0, i / NS, 1]).flat(), 2));
  spineGeo.setIndex(Array.from({ length: NS }, (_, i) => [2 * i, 2 * i + 2, 2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 3]).flat());
  const spineMesh = new THREE.Mesh(spineGeo, litMat(texOf(spineTex(Math.max(8, right.Tz + left.Tz + 2 * B), H, title)), { k: .7, lo: .25, side: THREE.DoubleSide }));
  spineMesh.frustumCulled = false; spineMesh.renderOrder = 5;
  root.add(spineMesh);
  // the shadow of the pages turning, on the page they uncover
  const castMat = new THREE.ShaderMaterial({
    uniforms: { a: { value: 0 }, reach: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float a, reach; varying vec2 vUv;
      void main() { float x = vUv.x / max(reach, 0.001); float s = x < 0.45 ? mix(1.0, 0.4, x / 0.45) : mix(0.4, 0.0, clamp((x - 0.45) / 0.55, 0.0, 1.0));
        float al = a * s; gl_FragColor = vec4(25.0, 14.0, 4.0, 255.0) / 255.0 * al; }`,
    transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const cast = new THREE.Mesh(new THREE.PlaneGeometry(W, H), castMat);
  cast.position.set(W / 2, -H / 2, .05); cast.renderOrder = 14; cast.frustumCulled = false;
  root.add(cast);
  const rib = ribbon(g, book, right, left, zt);
  root.add(rib.grp);
  s.add(root);
  const sc = { g, root, hinge, right, left, spineMesh, cast, rib, zt, W, H, book, p, N, shadow, shadowR,
    mats: [], phi: 0, place: { dx: 0, dy: 0, dz: 0, rz: 0 } };
  root.traverse((m) => { if (m.material?.uniforms?.L) sc.mats.push(m.material); });
  return sc;
}
function dispose(sc) {
  if (!sc) return;
  R.scene.remove(sc.root);
  sc.root.traverse((m) => {
    if (!m.isMesh) return;
    m.geometry.dispose();
    const mat = m.material;
    for (const v of Object.values(mat.uniforms || {})) if (v.value?.isTexture && !v.value.keep) v.value.dispose();
    if (mat.map && !mat.map.keep) mat.map.dispose();
    mat.dispose();
  });
}

// the light: from the lamp when it is lit, else from above, a little from the top left (world: y up)
function light(sc) {
  const l = window.Lamp?.at();
  const cx = sc.g.X, cy = sc.g.Y + sc.H / 2;
  const v = l ? new THREE.Vector3(l.x - cx, -(l.y - cy), l.h) : new THREE.Vector3(-.35, .45, 1);
  return v.normalize();
}

// ------------------------------------------------------------------ the ribbon
// Sewn in at the head of the spine, by the gutter, on the recto. Found where you stopped: lying from
// there across the page to its foot, over the edge of the pages and its tail on the table. Put
// aside: taken up by its tail, carried up over the page and the head of the book and laid down
// straight on the table behind it. (Local: x from the spine, y down the page, z up.)
function ribbon(g, book, right, left, zt) {
  const W = g.W, H = g.H, title = book.title;
  const rw = ribbonW(W), rx = ribbonX(W, title), gx = rw / 2 + 1.5;
  const head = [gx, .6, .45];
  const seg = 5;
  const Tz = right.Tz;
  // lying in the book: across the page to its foot, down its edge to the table, its tail out on it
  // (over the edge of the pages: round its top and down the slope of the stack's foot, outside it,
  // not through it: dropped more steeply than the stack slopes, it went in under its edge, cut off)
  const footY = right.foot;
  // (on across the edge as it lies across the page, aslant: turned straight down there, it folded)
  const sl = (rx - head[0]) / (H - head[1]), X = (y) => rx + sl * (y - H);
  const foot = [rx, H, .45], edge = [X(H + .9), H + .9, -.15], low = [X(footY + .9), footY + .9, -Tz - .1],
    board = [X(footY + 1.2), footY + 1.2, -Tz - B - .2], down = [X(footY + 4), footY + 4, zt + .5];
  const across = Math.hypot(foot[0] - head[0], foot[1] - head[1]);
  const tail = H * .07 + 30;
  const via = [foot, edge, low, board, down];
  const L = across + via.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - via[i][0], q[1] - via[i][1], q[2] - via[i][2]), 0) + tail;
  const n = Math.round(L / seg) + 1;
  const len = (n - 1) * seg;
  const restIn = [];
  {
    const ps = [head, foot, edge, low, board, down, [X(down[1] + tail + 40), down[1] + tail + 40, zt + .5]];
    const ls = ps.slice(1).map((q, i) => Math.hypot(q[0] - ps[i][0], q[1] - ps[i][1], q[2] - ps[i][2]));
    for (let j = 0; j < n; j++) {
      let d = j * seg, i = 0;
      while (i < ls.length - 1 && d > ls[i]) d -= ls[i++];
      const t = Math.min(1, d / ls[i]);
      restIn.push([0, 1, 2].map((k) => ps[i][k] + (ps[i + 1][k] - ps[i][k]) * t));
    }
  }
  // laid aside: from its head over the head of the book, down to the table, straight out behind
  const restOut = [];
  {
    const drop = head[2] - (zt + .5);
    for (let j = 0; j < n; j++) {
      const d = j * seg;
      if (d <= head[1]) restOut.push([gx, head[1] - d, head[2]]);
      else if (d <= head[1] + drop) restOut.push([gx, -.3, head[2] - (d - head[1])]);
      else restOut.push([gx, -.3 - (d - head[1] - drop), zt + .5]);
    }
  }
  const pos = restIn.map((q) => q.slice()), prev = restIn.map((q) => q.slice());
  // the strip: four points a joint (its two faces and edges), a hair thick
  const th = .7;
  const geo = new THREE.BufferGeometry();
  const P = new Float32Array(n * 4 * 3), Nn = new Float32Array(n * 4 * 3), U = new Float32Array(n * 4 * 2);
  for (let j = 0; j < n; j++) for (let k = 0; k < 4; k++) { U[(j * 4 + k) * 2] = [0, 1, 1, 0][k]; U[(j * 4 + k) * 2 + 1] = j * seg; }
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  const I = [];
  for (let j = 0; j < n - 1; j++) {
    const a = j * 4, b = a + 4;
    // top (0,1), bottom (3,2), edges (0,3) and (1,2)
    I.push(a, b, a + 1, a + 1, b, b + 1);
    I.push(a + 3, a + 2, b + 3, a + 2, b + 2, b + 3);
    I.push(a, a + 3, b, a + 3, b + 3, b);
    I.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
  }
  geo.setIndex(I);
  const tex = texOf(silk(rw, title), { repeat: true });
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, L: { value: new THREE.Vector3(0, 0, 1) }, len: { value: len }, notch: { value: rw * .9 }, opacity: { value: 1 } },
    vertexShader: `varying vec2 vUv; varying vec3 vN;
      void main() { vUv = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 L; uniform float len, notch, opacity; varying vec2 vUv; varying vec3 vN;
      void main() {
        float d = len - vUv.y;
        if (d < notch && abs(vUv.x - 0.5) < 0.5 * (1.0 - d / notch) - 0.02) discard;      // the tail cut in a swallowtail
        vec4 c = texture2D(map, vec2(vUv.x, vUv.y / 24.0));
        vec3 n = normalize(gl_FrontFacing ? vN : -vN);
        float lit = clamp(dot(n, L) / L.z, 0.5, 1.15);
        vec3 h = normalize(L + vec3(0.0, 0.0, 1.0));
        float sheen = pow(max(dot(n, h), 0.0), 18.0) * 0.18 * (1.0 - smoothstep(0.97, 1.0, n.z));
        gl_FragColor = vec4(c.rgb * lit + sheen * c.a, c.a) * opacity;
      }`,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 20;
  // its shadow: cast along the light onto what is beneath, softer and fainter the higher it is
  const sgeo = new THREE.BufferGeometry();
  const SP = new Float32Array(n * 2 * 3), SA = new Float32Array(n * 2 * 2);
  sgeo.setAttribute('position', new THREE.BufferAttribute(SP, 3));
  sgeo.setAttribute('sa', new THREE.BufferAttribute(SA, 2));
  sgeo.setIndex(Array.from({ length: n - 1 }, (_, j) => [2 * j, 2 * j + 2, 2 * j + 1, 2 * j + 1, 2 * j + 2, 2 * j + 3]).flat());
  const smat = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: `attribute vec2 sa; varying vec2 vA;
      void main() { vA = sa; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec2 vA;
      void main() { float e = smoothstep(0.0, 0.45, vA.x) * smoothstep(1.0, 0.55, vA.x); float a = vA.y * e; gl_FragColor = vec4(0.0, 0.0, 0.0, a); }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const smesh = new THREE.Mesh(sgeo, smat); smesh.frustumCulled = false; smesh.renderOrder = 12;
  const grp = new THREE.Group(); grp.add(smesh, mesh);

  // what it lies on: the top of either block where it is open (the left only when it lies flat),
  // the table elsewhere
  const blocks = () => {
    const bs = [{ x0: 0, x1: W, y0: 0, y1: H, top: 0, bot: -right.Tz - B }];
    if (state.leftFlat) bs.push({ x0: -W, x1: 0, y0: 0, y1: H, top: 0, bot: -left.Tz - B });
    return bs;
  };
  const r = .45;
  const surface = (x, y) => {
    for (const b of blocks()) if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return b.top;
    return zt;
  };
  function collide(q) {
    let hit = false;
    if (q[2] < zt + r) { q[2] = zt + r; hit = true; }
    for (const b of blocks()) {
      if (q[0] < b.x0 - r || q[0] > b.x1 + r || q[1] < b.y0 - r || q[1] > b.y1 + r || q[2] > b.top + r || q[2] < b.bot) continue;
      const pen = [[b.top + r - q[2], 2, b.top + r], [q[0] - (b.x0 - r), 0, b.x0 - r], [b.x1 + r - q[0], 0, b.x1 + r],
        [q[1] - (b.y0 - r), 1, b.y0 - r], [b.y1 + r - q[1], 1, b.y1 + r]];
      pen.sort((a, c) => a[0] - c[0]);
      q[pen[0][1]] = pen[0][2]; hit = true;
    }
    // the slope of the stack's foot, beyond the page: kept outside it
    if (footY > H && q[0] > -r && q[0] < W + r && q[1] > H - r && q[2] < 0 && q[2] > -Tz - B) {
      const yb = H + (footY - H) * Math.min(1, -q[2] / Tz) + r;
      if (q[1] < yb) { q[1] = yb; hit = true; }
    }
    return hit;
  }
  const state = { leftFlat: true, hand: null, mode: 'in' };
  const G = 26000, damp = .985;
  function stepSim(dt) {
    for (let j = 1; j < n; j++) {
      const q = pos[j], o = prev[j];
      const vx = (q[0] - o[0]) * damp, vy = (q[1] - o[1]) * damp, vz = (q[2] - o[2]) * damp;
      o[0] = q[0]; o[1] = q[1]; o[2] = q[2];
      q[0] += vx; q[1] += vy; q[2] += vz - G * dt * dt;
    }
    pos[0] = head.slice(); prev[0] = head.slice();
    for (let it = 0; it < 18; it++) {
      for (let j = 0; j < n - 1; j++) {
        const a = pos[j], b = pos[j + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], dl = Math.hypot(dx, dy, dz) || 1e-6;
        const k = (dl - seg) / dl, wa = j === 0 ? 0 : .5, wb = (j + 1 === n - 1 && state.hand) ? 0 : .5;
        const ws = wa + wb || 1;
        a[0] += dx * k * wa / ws; a[1] += dy * k * wa / ws; a[2] += dz * k * wa / ws;
        b[0] -= dx * k * wb / ws; b[1] -= dy * k * wb / ws; b[2] -= dz * k * wb / ws;
      }
      // a ribbon does not fold flat on itself: between every other joint it keeps 1.88 lengths
      // (at 1.7 it bent round a radius narrower than itself: the strip folded through itself, cut)
      for (let j = 0; j < n - 2; j++) {
        const a = pos[j], b = pos[j + 2];
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], dl = Math.hypot(dx, dy, dz) || 1e-6;
        if (dl >= seg * 1.88) continue;
        const k = (dl - seg * 1.88) / dl * .5, wa = j === 0 ? 0 : 1, wb = (j + 2 === n - 1 && state.hand) ? 0 : 1, ws = wa + wb || 1;
        a[0] += dx * k * wa / ws; a[1] += dy * k * wa / ws; a[2] += dz * k * wa / ws;
        b[0] -= dx * k * wb / ws; b[1] -= dy * k * wb / ws; b[2] -= dz * k * wb / ws;
      }
      // nor bends sharply: over four lengths it keeps three and a half
      for (let j = 0; j < n - 4; j++) {
        const a = pos[j], b = pos[j + 4];
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], dl = Math.hypot(dx, dy, dz) || 1e-6;
        if (dl >= seg * 3.5) continue;
        const k = (dl - seg * 3.5) / dl * .35, wa = j === 0 ? 0 : 1, wb = (j + 4 === n - 1 && state.hand) ? 0 : 1, ws = wa + wb || 1;
        a[0] += dx * k * wa / ws; a[1] += dy * k * wa / ws; a[2] += dz * k * wa / ws;
        b[0] -= dx * k * wb / ws; b[1] -= dy * k * wb / ws; b[2] -= dz * k * wb / ws;
      }
      if (state.hand) { const e = pos[n - 1]; e[0] = state.hand[0]; e[1] = state.hand[1]; e[2] = state.hand[2]; }
      for (let j = 1; j < n; j++) {
        if (collide(pos[j])) {                               // it lies where it lies: friction
          const q = pos[j], o = prev[j];
          o[0] = q[0] - (q[0] - o[0]) * .35; o[1] = q[1] - (q[1] - o[1]) * .35;
        }
      }
    }
  }
  // the strip and its shadow, from the joints
  const Lw = new THREE.Vector3(0, 0, 1);
  function draw() {
    const T = [], S_ = [];
    for (let j = 0; j < n; j++) {
      const a = pos[Math.max(0, j - 1)], b = pos[Math.min(n - 1, j + 1)];
      const t = new THREE.Vector3(b[0] - a[0], -(b[1] - a[1]), b[2] - a[2]).normalize();
      T.push(t);
    }
    let sv = new THREE.Vector3(1, 0, 0);
    for (let j = 0; j < n; j++) {                            // across it, carried along without twisting
      sv = sv.clone().sub(T[j].clone().multiplyScalar(sv.dot(T[j]))).normalize();
      S_.push(sv);
    }
    for (let j = 0; j < n; j++) {
      const c = new THREE.Vector3(pos[j][0], -pos[j][1], pos[j][2]);
      const nv = new THREE.Vector3().crossVectors(S_[j], T[j]).normalize();
      const hw = rw / 2, ht = th / 2;
      const corners = [c.clone().addScaledVector(S_[j], -hw).addScaledVector(nv, ht), c.clone().addScaledVector(S_[j], hw).addScaledVector(nv, ht),
        c.clone().addScaledVector(S_[j], hw).addScaledVector(nv, -ht), c.clone().addScaledVector(S_[j], -hw).addScaledVector(nv, -ht)];
      const norms = [nv, nv, nv.clone().negate(), nv.clone().negate()];
      corners.forEach((v, k) => { P.set([v.x, v.y, v.z], (j * 4 + k) * 3); Nn.set([norms[k].x, norms[k].y, norms[k].z], (j * 4 + k) * 3); });
      // the shadow: along the light down onto what is beneath
      const h0 = pos[j][2] - surface(pos[j][0], pos[j][1]);
      const zS = surface(pos[j][0] + Lw.x / Lw.z * h0, pos[j][1] - Lw.y / Lw.z * h0);
      const h = Math.max(0, pos[j][2] - zS);
      const sx = pos[j][0] - Lw.x / Lw.z * h, sy = pos[j][1] + Lw.y / Lw.z * h;
      const w2 = hw * (1 + h / 120) + .6;
      const a = .42 * Math.exp(-h / 260) * smooth(.15, 2.5, h);
      const ex = S_[j].x, ey = -S_[j].y, el = Math.hypot(ex, ey) || 1;
      SP.set([sx - ex / el * w2, -(sy - ey / el * w2), zS + .2, sx + ex / el * w2, -(sy + ey / el * w2), zS + .2], j * 6);
      SA.set([0, a, 1, a], j * 4);
    }
    geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true;
    sgeo.attributes.position.needsUpdate = true; sgeo.attributes.sa.needsUpdate = true;
  }
  // The unseen hand's way (u 0..1). Putting it aside: it takes the tail up off the table and,
  // holding the ribbon out nearly straight from where it is sewn in, swings it over: up off the
  // page, over the head of the book and down onto the table behind it. Laying it in, the same
  // way back, and the tail put down over the foot of the book.
  const tailIn = restIn[n - 1], tailOut = restOut[n - 1];
  const fx = rx - gx, fy = H - head[1], fl = Math.hypot(fx, fy);
  const eF = [fx / fl, fy / fl], eB = [0, 1];            // (the way it lies: towards its foot; behind: -eB)
  const R0 = len * .99;                                  // (drawn out straight first, off the foot of the book)
  const R1 = Math.hypot(tailOut[0] - head[0], tailOut[1] - head[1]) * .995;
  const a0 = Math.atan2(42, R0), a1 = Math.PI + Math.asin(Math.min(.9, (head[2] - zt - .5 + 6) / R1));
  function swing(a, R, k) {                               // (k: how far the plane has turned to eB)
    const e = [eF[0] + (eB[0] - eF[0]) * k, eF[1] + (eB[1] - eF[1]) * k], el = Math.hypot(e[0], e[1]);
    return [head[0] + R * Math.cos(a) * e[0] / el, head[1] + R * Math.cos(a) * e[1] / el, head[2] + R * Math.sin(a)];
  }
  const lerp3 = (p, q, k) => [0, 1, 2].map((i) => p[i] + (q[i] - p[i]) * k);
  function hand(dir, u) {
    const A = swing(a0, R0, 0), Bp = swing(a1, R1, 1);
    if (dir > 0) {
      if (u < .2) return lerp3(tailIn, A, inout(u / .2));
      if (u < .9) { const k = inout((u - .2) / .7); return swing(a0 + (a1 - a0) * k, R0 + (R1 - R0) * k, smooth(.25, .75, k)); }
      return lerp3(Bp, tailOut, inout((u - .9) / .1));
    }
    if (u < .1) return lerp3(tailOut, Bp, inout(u / .1));
    if (u < .8) { const k = inout((u - .1) / .7); return swing(a1 + (a0 - a1) * k, R1 + (R0 - R1) * k, 1 - smooth(.25, .75, k)); }
    return lerp3(A, tailIn, inout((u - .8) / .2));
  }
  let simT = 0, acc = 0, last = null;
  // play the hand's way to time t (0..1) of a move of `ms`: the joints follow, stepped in time
  function move(dir, t, now) {
    if (last == null) last = now;
    acc += Math.min(.05, (now - last) / 1000); last = now;
    const h = 1 / 480;
    while (acc >= h) {
      acc -= h; simT = t;
      state.hand = hand(dir, t);
      stepSim(h);
    }
    // at the end of the way: put down where it lies at rest, the last few frames blended into it
    const rest = dir > 0 ? restOut : restIn, k = smooth(.86, 1, t);
    if (k > 0) for (let j = 0; j < n; j++) for (let c = 0; c < 3; c++) pos[j][c] += (rest[j][c] - pos[j][c]) * k * .35;
    if (t >= 1) set(dir > 0 ? 'out' : 'in');
    draw();
  }
  function set(where) {
    const rest = where === 'out' ? restOut : restIn;
    for (let j = 0; j < n; j++) { pos[j] = rest[j].slice(); prev[j] = rest[j].slice(); }
    state.hand = null; acc = 0; last = null;
    draw();
  }
  function setLight(L) { Lw.copy(L); mat.uniforms.L.value.copy(L); }
  set('in');
  return { grp, move, set, setLight, state, reset: () => { last = null; acc = 0; } };
}

// ------------------------------------------------------------------ poses
// the front block turned over about the spine: 0 open (lying to the left), PI shut on the other
function setPhi(sc, phi, L) {
  sc.phi = phi;
  sc.hinge.rotation.y = phi;
  { // the shadow on the table: under the right side alone while it is shut, under both as it opens
    const k = 1 - smooth(0, Math.PI * .42, phi);                    // (phi: 0 lying open, pi shut: the left side under it once the board is nearly down)
    sc.shadow.material.opacity = k; sc.shadowR.material.opacity = 1 - k;
    sc.shadow.visible = k > 0; sc.shadowR.visible = k < 1;
  }
  sc.rib.state.leftFlat = phi < .02;
  // the spine: from the back board's edge to the front board's, bowed outwards
  const a = new THREE.Vector2(0, -sc.right.Tz - B);
  const lz = -sc.left.Tz - B, b = new THREE.Vector2(lz * Math.sin(phi), lz * Math.cos(phi));
  const mid = a.clone().add(b).multiplyScalar(.5);
  const dir = new THREE.Vector2(-1 * smooth(0, Math.PI, phi), -1 + smooth(0, Math.PI, phi)).normalize();
  const bulge = (sc.right.Tz + sc.left.Tz + 2 * B) * .22 * (.3 + .7 * smooth(0, Math.PI, phi));
  const c = mid.clone().addScaledVector(dir, bulge);
  const pa = sc.spineMesh.geometry.attributes.position, NS = pa.count / 2 - 1;
  for (let i = 0; i <= NS; i++) {
    const t = i / NS, q = a.clone().multiplyScalar((1 - t) ** 2).addScaledVector(c, 2 * t * (1 - t)).addScaledVector(b, t * t);
    pa.setXYZ(2 * i, q.x, 0, q.y); pa.setXYZ(2 * i + 1, q.x, -sc.H, q.y);
  }
  pa.needsUpdate = true; sc.spineMesh.geometry.computeVertexNormals();
  // its shadow on the page it uncovers, while it stands over it
  const s = Math.sin(phi), co = Math.cos(phi);
  const al = .42 * Math.max(0, s) ** 1.3 * (phi > Math.PI / 2 ? 1 : Math.max(0, 1 - (Math.PI / 2 - phi) / (Math.PI / 2) * 1.3));
  sc.cast.material.uniforms.a.value = al;
  sc.cast.material.uniforms.reach.value = Math.max(0, -co) * .9 + .12;
  for (const m of sc.mats) m.uniforms.L.value.copy(L);
  sc.rib.setLight(L);
}
// the open book pressed flat (u = 1) or let be (0): its stacks of pages spread out, the paper edges
// the reader draws at its sides; it gives a little under the hand
function press(sc, u) { sc.right.square(1 - u); sc.left.square(1 - u); }
async function pressTo(sc, a, b, run) {
  await tween(650, (t) => {
    const e = inout(t);
    press(sc, a + (b - a) * e);
  }, run);
}
function setPlace(sc, { dx = 0, dy = 0, dz = 0, rz = 0 } = {}) {
  sc.place = { dx, dy, dz, rz };
  sc.root.position.set(sc.g.X + dx, -(sc.g.Y + dy), dz);
  sc.root.rotation.z = rz * Math.PI / 180;
}

// ------------------------------------------------------------------ playing it
const cam = { zoom: 1, k: 1 };
const TILT = 28 * Math.PI / 180;                     // risen off the table, it looks at the book as you
                                                     // sit at it: tilted, the far side further off
const _v = new THREE.Matrix4(), _t = new THREE.Matrix4();
let cur = null, mounted = false, tableMesh = null;
function frame() {
  if (!R) return;
  project(R.cam, cam.zoom, cam.k);
  // (about the middle of the book on the table: where it is, it stays)
  const th = -TILT * clamp01((cam.zoom - 1) / (ZOOM - 1)) * (1 - cam.k * .6);
  const cx = scene ? scene.g.X : innerWidth / 2, cy = scene ? -(scene.g.Y + scene.H / 2) : -innerHeight / 2;
  _v.makeTranslation(cx, cy, 0).multiply(_t.makeRotationX(th)).multiply(_t.makeTranslation(-cx, -cy, 0));
  R.cam.matrixWorldInverse.copy(_v);
  R.gl.render(R.scene, R.cam);
}
function tween(ms, f, run) {
  return new Promise((res) => {
    const slow = window.__bkSlow || +localStorage.getItem('bkSlow') || 1;
    const t0 = performance.now();
    const tick = (now) => {
      if (cur !== run) return res();
      const t = run.skip ? 1 : Math.min(1, (now - t0) / (ms * slow));
      f(t, now); frame();
      if (t < 1) requestAnimationFrame(tick); else res();
    };
    requestAnimationFrame(tick);
  });
}
const wait = (ms, run) => tween(ms, () => {}, run);
async function makeTable() {
  if (tableMesh) return tableMesh;
  const tiles = await tableTiles();
  const mat = tiles ? new THREE.ShaderMaterial({
    uniforms: { t0: { value: tiles[0].tex }, t1: { value: tiles[1].tex }, t2: { value: tiles[2].tex },
      s0: { value: tiles[0].size }, s1: { value: tiles[1].size }, s2: { value: tiles[2].size },
      vp: { value: new THREE.Vector2(innerWidth, innerHeight) }, opacity: { value: 1 } },
    vertexShader: TABLE_VS, fragmentShader: TABLE_FS, depthWrite: false, depthTest: false,
  }) : new THREE.MeshBasicMaterial({ color: 0x1f2627, depthWrite: false, depthTest: false });
  for (const t of tiles || []) t.tex.keep = true;
  // (far wider than the window: the camera rises off it; z 0: where the reader's window is)
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  m.frustumCulled = false; m.renderOrder = -10;
  tableMesh = m;
  return m;
}
function fitTable() {
  const Wv = innerWidth, Hv = innerHeight, k = 4;
  tableMesh.scale.set(Wv * k, Hv * k, 1);
  tableMesh.position.set(Wv / 2, -Hv / 2, scene ? scene.zt : -12);
  if (tableMesh.material.uniforms) tableMesh.material.uniforms.vp.value.set(Wv, Hv);
}
// The scene in front of the reader: shown over it, the same to the pixel where it is still; at
// once, or eased in over what it covers
async function mount(run, fade = 140) {
  if (!renderer()) return false;
  const m = await makeTable();
  sizeTo();
  if (!m.parent) R.scene.add(m);
  fitTable();
  // the table, made again in a shader, is put at the plane of the window under orthography: where
  // it is drawn, it is where the window's background is
  if (!mounted) {
    cam.zoom = 1; cam.k = 1;
    frame();
    R.c.style.transition = 'none'; R.c.style.opacity = '0';
    document.body.append(R.c);
    R.c.onclick = (e) => { e.stopPropagation(); if (cur) cur.skip = true; };
    mounted = true;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    R.c.style.transition = `opacity ${fade}ms linear`; R.c.style.opacity = '1';
    await new Promise((r) => setTimeout(r, fade + 20));
  }
  return true;
}
async function unmount(fade = 220) {
  if (!mounted) return;
  R.c.style.transition = `opacity ${fade}ms linear`; R.c.style.opacity = '0';
  await new Promise((r) => setTimeout(r, fade + 30));
  if (R.c.style.opacity === '0') { R.c.remove(); mounted = false; }
}
const hide = (on) => document.body.classList.toggle('bk-hide', on);
let scene = null;

function ok() { return !FACE && !reduce() && isBook() && S.units[S.ui]?.length === 1 && !!window.WebGL2RenderingContext; }
const SIDES = ['verso', 'recto', 'vbase', 'rbase'];
const have = (f) => SIDES.every((s) => f?.[s]);
// the pictures fit the spread as laid out here
function fits(g, f) {
  const dpr = devicePixelRatio || 1, near = (a, b) => Math.abs(a - b) <= 2.5;
  return have(f) && g.vb && g.rb && near(f.recto.width, g.W * dpr) && near(f.verso.width, g.W * dpr)
    && near(f.vbase.width, g.vb.w * dpr) && near(f.rbase.width, g.rb.w * dpr);
}

// the book now open in front of you, put away: the camera up off it, the ribbon laid back in, shut,
// taken off the table
async function close() {
  if (!ok() || !S.book) return false;
  const g = spread(); if (!g) return false;
  const p = S.units[S.ui][0];
  const pics = await Faces.need(p, 1500, SIDES);
  const run = cur = { skip: false };
  if (!fits(g, pics)) {
    // without its pictures it is not made: the open book fades off the table (the table over it)
    dispose(scene); scene = null;
    const ok_ = await mount(run, 320);
    if (ok_) hide(true);
    if (cur === run) cur = null;
    return ok_;
  }
  holdModel(6);
  if (!renderer()) return false;
  dispose(scene);
  EYE.x = g.X; EYE.y = innerHeight * .6;
  const sc = scene = build(g, pics, S.book, p);
  const L = light(sc);
  setPlace(sc); setPhi(sc, 0, L); sc.rib.set('out'); press(sc, 1);      // (as the reader lays it: pressed flat)
  cam.zoom = 1; cam.k = 1;
  if (!(await mount(run))) { dispose(scene); scene = null; return false; }
  frame();
  // over the reader's pages, the same: they go from under it
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  hide(true);
  await pressTo(sc, 1, 0, run);                                      // (from straight above, let go: its pages gather up)
  await tween(900, (t) => { const e = inout(t); cam.zoom = 1 + (ZOOM - 1) * e; cam.k = 1 - smooth(0, .55, t); }, run);
  sc.rib.reset();
  await tween(2400, (t, now) => sc.rib.move(-1, t, now), run);
  await tween(850, (t) => setPhi(sc, Math.PI * ease(t), L), run);
  const dy = innerHeight * ZOOM - sc.g.Y + 80;
  await tween(560, (t) => { const e = t * t; setPlace(sc, { dx: innerWidth * .04 * e, dy: dy * e, dz: 30 * Math.sin(t * Math.PI), rz: -3 * e }); }, run);
  dispose(scene); scene = null;
  frame();
  if (cur === run) cur = null;                      // (the table stays, for the next book)
  return true;
}

// the book now set in the reader (openUnit done, hidden: bk-hide): taken up and laid on the table,
// opened at its ribbon, the ribbon laid aside, the camera down onto it until it is the reader's
async function open() {
  if (!ok()) { await done(); return; }
  const g = spread(); if (!g) { await done(); return; }
  const p = S.units[S.ui][0];
  const run = cur = { skip: false };
  holdModel(8);
  // (everything ready before the book is brought: its pictures, decoded and on the card; it does
  // not come blank and get its pages after)
  const pics = Faces.need(p, 8000, SIDES);
  if (!(await mount(run))) { await done(); return; }
  EYE.x = g.X; EYE.y = innerHeight * .6;
  // the camera off the table (when it is not already: the book put away a moment ago)
  const rise = cam.zoom < ZOOM - .01 ? tween(700, (t) => { const e = inout(t); cam.zoom = 1 + (ZOOM - 1) * e; cam.k = 1 - smooth(0, .55, t); }, run) : null;
  // the pictures of this spread: wanted now, come while it is brought (it lies shut till they do)
  let got = await pics;
  if (cur !== run) return;
  const stand = { recto: null };
  const make = (f) => build(g, f, S.book, p);
  // shut, its pages are not seen: made with what there is, made again when the pictures come
  const blank = (w, h) => { const [c, x] = canvas(w, h, 1); x.fillStyle = `rgb(${paperOf()})`; x.fillRect(0, 0, w, h); return c; };
  const filler = (f) => {
    const dpr = devicePixelRatio || 1;
    const pic = (bm, w, h) => bm || blank(Math.round(w * dpr), Math.round(h * dpr));
    return { verso: pic(f?.verso, g.W, g.H), recto: pic(f?.recto, g.W, g.H),
      vbase: pic(f?.vbase, g.vb?.w || g.W, g.vb?.h || g.H), rbase: pic(f?.rbase, g.rb?.w || g.W, g.rb?.h || g.H) };
  };
  dispose(scene);
  let sc = scene = make(fits(g, got) ? got : filler(got));
  fitTable();
  sc.root.traverse((m) => { const t = m.material?.uniforms?.map?.value || m.material?.map; if (t) R.gl.initTexture(t); });
  R.gl.compile(R.scene, R.cam);
  const L = light(sc);
  setPhi(sc, Math.PI, L); sc.rib.set('in');
  const dy = innerHeight * ZOOM - g.Y + 80;
  setPlace(sc, { dx: innerWidth * .04, dy, rz: 4 });
  await tween(800, (t) => {
    const e = outC(t);
    setPlace(sc, { dx: innerWidth * .04 * (1 - e), dy: dy * (1 - e), dz: 50 * Math.sin(Math.min(1, t * 1.1) * Math.PI) * (1 - t * .5), rz: 4 * (1 - e) });
  }, run);
  await rise;
  setPlace(sc);
  if (!fits(g, got)) {
    got = await pics;
    if (cur !== run) return;
    if (!fits(g, got)) {
      // no pictures (the server's Chrome slow, or not there): the shut book passes into the
      // reader's open one, a crossfade (the scene over it fades off it)
      hide(false);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await unmount(450);
      if (!mounted) { dispose(scene); scene = null; cam.zoom = 1; cam.k = 1; }
      if (cur === run) cur = null;
      return;
    }
    dispose(scene);
    sc = scene = make(got);
    setPhi(sc, Math.PI, L); sc.rib.set('in'); setPlace(sc);
  }
  await wait(120, run);
  await tween(1150, (t) => setPhi(sc, Math.PI * (1 - ease(t)), L), run);
  setPhi(sc, 0, L);
  await wait(100, run);
  sc.rib.reset();
  await tween(2400, (t, now) => sc.rib.move(1, t, now), run);
  sc.rib.set('out');
  await tween(1000, (t) => { const e = inout(t); cam.zoom = ZOOM + (1 - ZOOM) * e; cam.k = smooth(.45, 1, t); }, run);
  cam.zoom = 1; cam.k = 1; frame();
  await pressTo(sc, 0, 1, run);                                      // (straight above it now: pressed flat)
  if (cur !== run) return;
  await done();
}
// the reader's pages shown under the scene, drawn; then the scene gone from over them
async function done() {
  hide(false);
  const ready = [];
  for (const im of document.querySelectorAll('#pagebox img, #trans img')) ready.push(im.decode().catch(() => {}));
  for (const fr of document.querySelectorAll('#pagebox iframe, #trans iframe')) {
    const w = fr.contentWindow;
    if (w) ready.push(new Promise((res) => w.requestAnimationFrame(() => w.requestAnimationFrame(res))));
  }
  await Promise.race([Promise.all(ready), new Promise((r) => setTimeout(r, 800))]);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await unmount(220);
  if (!mounted) { dispose(scene); scene = null; }
  cur = null;
}

// ------------------------------------------------------------------ for the reader
// the ribbon as the reader shows it, laid out behind the book (app.js, #bookRibbon)
const looks = new Map();
// (the scene's silk runs from its head along it; the reader's is repeated up from its foot: the
// tile turned over, and moved on by the length that runs down off the page to the table)
function look(W, H, title) {
  const rw = ribbonW(W), k = `${rw.toFixed(2)}|${title}`;
  if (!looks.has(k)) {
    if (looks.size > 8) looks.clear();
    const t = silk(rw, title), c = document.createElement('canvas'); c.width = t.width; c.height = t.height;
    const x = c.getContext('2d'); x.translate(0, c.height); x.scale(1, -1); x.drawImage(t, 0, 0);
    looks.set(k, c.toDataURL());
  }
  const g = spread();
  const T = (o) => (o ? Math.max(1.5, Math.abs(o[1][0] - o[0][0]) / .55) : 1.5);
  const drop = g ? .45 + Math.max(T(g.rl), T(g.vl)) + B : 0;
  return { rw, url: looks.get(k), x: 1.5, y: .6, angle: 0, shift: drop - .3 };
}
const busy = () => !!cur;
function skip() { if (cur) cur.skip = true; }

window.BookAnim = { open, close, ok, look, busy, skip };
window.__bookAnimReady?.();
