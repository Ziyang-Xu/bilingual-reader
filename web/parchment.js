// Parchment for a page, grown from its content: a hash of the page's text seeds a small generator
// that decides how old the sheet is, its tint, toning, foxing, water stains, worn edges, creases and
// laid lines, and paints it once on a canvas (cached by seed and size). The same page always gets
// the same sheet; every page a different one. The canvas lies over the page with multiply.
'use strict';

const Parchment = (() => {
  const W = 320;                                   // drawing width; the canvas is scaled to the page
  const STRENGTH = .62;                            // how marked the ageing is overall
  const cache = new Map();

  function hash(str) {                             // FNV-1a, 32 bit
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }

  function rng(seed) {                             // mulberry32
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // value noise on a G×G lattice (wraps), smoothstep interpolation; fbm sums octaves
  function lattice(r, G) {
    const v = new Float32Array(G * G);
    for (let i = 0; i < v.length; i++) v[i] = r();
    return (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
      const x0 = ((xi % G) + G) % G, y0 = ((yi % G) + G) % G, x1 = (x0 + 1) % G, y1 = (y0 + 1) % G;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const a = v[y0 * G + x0], b = v[y0 * G + x1], c = v[y1 * G + x0], d = v[y1 * G + x1];
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    };
  }
  function fbm(n, x, y, oct) {
    let s = 0, amp = .5, f = 1, norm = 0;
    for (let o = 0; o < oct; o++) { s += amp * n(x * f, y * f); norm += amp; amp *= .5; f *= 2.03; }
    return s / norm;
  }
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  function paint(seed, aspect) {
    const H = Math.round(W * aspect), r = rng(seed);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');

    // ---- character of this sheet
    const age = r();                                         // 0 fresh … 1 very old
    const hue = 38 + r() * 12, sat = 30 + r() * 22, lig = 94.5 - age * 4 - r() * 2.5;
    const base = hsl(hue, sat, lig);
    const brown = [.50 + r() * .1, .33 + r() * .06, .16 + r() * .06];   // the colour things darken toward
    const toneAmp = .10 + .32 * age * r() + .06;
    const toneScale = 2 + r() * 4;
    const edgeW = .035 + r() * .07, edgeDark = .25 + .55 * age, edgeRough = .5 + r() * 1.2;
    const vig = .08 + .25 * r() * (.4 + age);
    const corners = [r(), r(), r(), r()].map((v) => (v > .55 ? (v - .55) * 2.2 * (.4 + age) : 0));
    const grainDir = r() < .5;                               // streaky fibres run across or down

    // ---- per-pixel pass: tint, toning, worn edges, corners, vignette
    const nTone = lattice(r, 32), nEdge = lattice(r, 64), nStreak = lattice(r, 128);
    const img = ctx.createImageData(W, H), px = img.data;
    const cr = Math.max(W, H) * .22;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const u = x / W, v = y / W;                          // square units
        let dark = 0;
        const t = fbm(nTone, u * toneScale, v * toneScale, 3);
        dark += toneAmp * smooth(.38, .9, t);
        const st = grainDir ? nStreak(u * 6, v * 70) : nStreak(u * 70, v * 6);
        dark += .018 * st;
        // distance to the nearest edge, made ragged by noise
        let d = Math.min(x, W - 1 - x, y, H - 1 - y) / W;
        if (d < edgeW * (1 + edgeRough)) {                  // only near the edges
          d += (fbm(nEdge, u * 9, v * 9, 3) - .5) * edgeW * edgeRough;
          const e = 1 - smooth(0, edgeW, d);
          dark += edgeDark * e * e + (d < edgeW * .12 ? .25 * age : 0);
        }
        // rubbed corners
        if (x < cr || x > W - cr) for (let k = 0; k < 4; k++) {
          if (!corners[k]) continue;
          const c = Math.hypot(k & 1 ? W - x : x, k & 2 ? H - y : y);
          if (c < cr) dark += corners[k] * .35 * (1 - c / cr) ** 2;
        }
        // vignette
        const dx = u - .5, dy = (y / H) - .5;
        dark += vig * Math.max(0, Math.hypot(dx * 1.1, dy) - .3) * 2.2;
        dark = Math.min(.6, dark * STRENGTH);
        const i = (y * W + x) * 4;
        px[i] = 255 * base[0] * (1 - dark * (1 - brown[0]));
        px[i + 1] = 255 * base[1] * (1 - dark * (1 - brown[1]));
        px[i + 2] = 255 * base[2] * (1 - dark * (1 - brown[2]));
        px[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = STRENGTH;
    const rgba = (a, k = 1) => `rgba(${Math.round(255 * brown[0] * k)},${Math.round(255 * brown[1] * k)},${Math.round(255 * brown[2] * k)},${a})`;

    // ---- water stains: a faint pool with a darker tide line
    const nStain = r() < .45 ? 1 + Math.floor(r() * 2.6) : 0;
    for (let s = 0; s < nStain; s++) {
      const cx = r() * W, cy = r() * H, R = W * (.08 + r() * .22), n = lattice(r, 16), ph = r() * 10;
      const pts = [];
      for (let k = 0; k <= 72; k++) {
        const a = k / 72 * Math.PI * 2;
        const rr = R * (.75 + .5 * fbm(n, Math.cos(a) * 2 + ph, Math.sin(a) * 2 + ph, 3));
        pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a) * (.7 + r() * .02)]);
      }
      ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
      ctx.filter = 'blur(6px)'; ctx.fillStyle = rgba(.05 + .05 * age, 1.25); ctx.fill();
      ctx.filter = 'blur(1.4px)'; ctx.lineWidth = 1.2 + r() * 1.2; ctx.strokeStyle = rgba(.08 + .08 * age, 1.1); ctx.stroke();
      ctx.filter = 'blur(3px)'; ctx.lineWidth = 5; ctx.strokeStyle = rgba(.04, 1.2); ctx.stroke();
      ctx.filter = 'none';
    }

    // ---- foxing: clusters of small rust spots
    const nFox = Math.floor(age * age * 90 * r() + r() * 6);
    let fx = r() * W, fy = r() * H;
    for (let s = 0; s < nFox; s++) {
      if (r() < .25) { fx = r() * W; fy = r() * H; }
      const x = fx + (r() - .5) * W * .25, y = fy + (r() - .5) * W * .25, rad = .5 + r() * r() * 3.2;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad * 1.8);
      g.addColorStop(0, rgba(.35 + r() * .3, .85)); g.addColorStop(.55, rgba(.2, .95)); g.addColorStop(1, rgba(0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad * 1.8, 0, Math.PI * 2); ctx.fill();
    }

    // ---- a fold: thin dark line with a soft shadow on one side
    if (r() < .45) {
      const vert = r() < .7, p0 = .3 + r() * .4, skew = (r() - .5) * .08;
      const [x0, y0, x1, y1] = vert ? [W * p0, 0, W * (p0 + skew), H] : [0, H * p0, W, H * (p0 + skew)];
      ctx.lineWidth = 6; ctx.strokeStyle = rgba(.05); line(ctx, x0, y0, x1, y1);
      ctx.lineWidth = 1; ctx.strokeStyle = rgba(.18 + .1 * age); line(ctx, x0, y0, x1, y1);
    }

    // ---- laid paper: fine laid lines, chain lines
    if (r() < .28) {
      ctx.fillStyle = rgba(.05);
      for (let y = 0; y < H; y += 2.2) ctx.fillRect(0, y, W, .6);
      ctx.fillStyle = rgba(.10);
      const gap = W * (.07 + r() * .03);
      for (let x = r() * gap; x < W; x += gap) ctx.fillRect(x, 0, .9, H);
    }
    return cv;
  }

  function line(ctx, x0, y0, x1, y1) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
  function hsl(h, s, l) {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return [f(0), f(8), f(4)];
  }

  // seed from the page's text; `variant` gives facing copies (original / translation) their own sheet
  function seedOf(d, page, variant = 0) {
    let s = String(page);
    for (const para of d?.paras || []) for (const x of para) { s += x.en || ''; if (s.length > 3000) break; }
    return (hash(s) ^ Math.imul(variant + 1, 0x9e3779b9)) >>> 0;
  }

  // lay the parchment over a sheet
  function apply(sheet, seed, aspect) {
    const key = `${seed}:${aspect.toFixed(3)}`;
    let src = cache.get(key);
    if (!src) {
      src = paint(seed, aspect);
      cache.set(key, src);
      if (cache.size > 40) cache.delete(cache.keys().next().value);
    }
    const cv = document.createElement('canvas');
    cv.width = src.width; cv.height = src.height; cv.className = 'parch';
    cv.getContext('2d').drawImage(src, 0, 0);
    sheet.append(cv);
  }

  return { seedOf, apply, hash };
})();
