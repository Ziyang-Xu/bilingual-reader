// Parchment for a page, grown from its content: a hash of the page's text seeds a small generator
// that decides how old the sheet is, its tint, toning, foxing, water stains, worn edges, creases and
// laid lines, and paints it once on a canvas (cached by seed and size). The same page always gets
// the same sheet; every page a different one. The canvas lies over the page with multiply.
// In a bound book the stains are the book's, not the sheet's: a spill, a damp patch, a cluster of
// foxing or a crease goes through a run of leaves, strongest on one and fading out over its
// neighbours, so that the leaves next to each other carry nearly the same marks (each its own
// paper, tint and grain) and leaves far apart quite different ones (bookStains).
'use strict';

const Parchment = (() => {
  const W = 320;                                   // drawing width; the canvas is scaled to the page
  const STRENGTH = .62;                            // how marked the ageing is overall
  const cache = new Map();
  const leaves = new Map();                        // seed -> [book hash, leaf number] (app.js, leafSeed)
  function leaf(seed, book, k) {
    const b = hash(book), at = leaves.get(seed);
    if (at && at[0] === b && at[1] === k) return;
    leaves.set(seed, [b, k]);
    if (leaves.size > 4000) leaves.delete(leaves.keys().next().value);
  }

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

  // value noise on a G×G lattice (wraps; G is a power of 2), smoothstep interpolation; fbm sums octaves
  function lattice(r, G) {
    const v = new Float32Array(G * G), mask = G - 1;
    for (let i = 0; i < v.length; i++) v[i] = r();
    const fn = (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
      const x0 = xi & mask, y0 = yi & mask, x1 = (x0 + 1) & mask, y1 = (y0 + 1) & mask;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const r0 = y0 * G, r1 = y1 * G;
      const a = v[r0 + x0], b = v[r0 + x1], c = v[r1 + x0], d = v[r1 + x1];
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    };
    fn.v = v; fn.G = G;
    return fn;
  }
  function fbm(n, x, y, oct) {
    let s = 0, amp = .5, f = 1, norm = 0;
    for (let o = 0; o < oct; o++) { s += amp * n(x * f, y * f); norm += amp; amp *= .5; f *= 2.03; }
    return s / norm;
  }
  // Precompute x-axis lattice lookup tables for W columns across `oct` octaves of a power-of-2 lattice
  function makeXGrid(W, G, scale, oct) {
    const mask = G - 1, out = [];
    let f = 1;
    for (let o = 0; o < oct; o++) {
      const x0 = new Int32Array(W), x1 = new Int32Array(W), sx = new Float64Array(W);
      for (let x = 0; x < W; x++) {
        const px = (x / W) * scale * f, xi = Math.floor(px), fx = px - xi;
        const i0 = xi & mask;
        x0[x] = i0; x1[x] = (i0 + 1) & mask;
        sx[x] = fx * fx * (3 - 2 * fx);
      }
      out.push({ x0, x1, sx, f });
      f *= 2.03;
    }
    return out;
  }
  // Fill row buffer `dst` (length W) with 3-octave fbm values at row `v = y / W` using precomputed x tables
  function fbm3Row(lat, xg, scale, v, W, dst) {
    const arr = lat.v, G = lat.G, mask = G - 1;
    const g0 = xg[0], g1 = xg[1], g2 = xg[2];
    const py0 = v * scale, yi0 = Math.floor(py0), fy0 = py0 - yi0, sy0 = fy0 * fy0 * (3 - 2 * fy0);
    const r0a = (yi0 & mask) * G, r0b = ((yi0 + 1) & mask) * G;
    const py1 = v * scale * g1.f, yi1 = Math.floor(py1), fy1 = py1 - yi1, sy1 = fy1 * fy1 * (3 - 2 * fy1);
    const r1a = (yi1 & mask) * G, r1b = ((yi1 + 1) & mask) * G;
    const py2 = v * scale * g2.f, yi2 = Math.floor(py2), fy2 = py2 - yi2, sy2 = fy2 * fy2 * (3 - 2 * fy2);
    const r2a = (yi2 & mask) * G, r2b = ((yi2 + 1) & mask) * G;
    const x0_0 = g0.x0, x1_0 = g0.x1, sx_0 = g0.sx;
    const x0_1 = g1.x0, x1_1 = g1.x1, sx_1 = g1.sx;
    const x0_2 = g2.x0, x1_2 = g2.x1, sx_2 = g2.sx;
    for (let x = 0; x < W; x++) {
      const a0 = arr[r0a + x0_0[x]], b0 = arr[r0a + x1_0[x]], c0 = arr[r0b + x0_0[x]], d0 = arr[r0b + x1_0[x]], s0 = sx_0[x];
      const n0 = a0 + (b0 - a0) * s0 + (c0 - a0) * sy0 + (a0 - b0 - c0 + d0) * s0 * sy0;
      const a1 = arr[r1a + x0_1[x]], b1 = arr[r1a + x1_1[x]], c1 = arr[r1b + x0_1[x]], d1 = arr[r1b + x1_1[x]], s1 = sx_1[x];
      const n1 = a1 + (b1 - a1) * s1 + (c1 - a1) * sy1 + (a1 - b1 - c1 + d1) * s1 * sy1;
      const a2 = arr[r2a + x0_2[x]], b2 = arr[r2a + x1_2[x]], c2 = arr[r2b + x0_2[x]], d2 = arr[r2b + x1_2[x]], s2 = sx_2[x];
      const n2 = a2 + (b2 - a2) * s2 + (c2 - a2) * sy2 + (a2 - b2 - c2 + d2) * s2 * sy2;
      dst[x] = (.5 * n0 + .25 * n1 + .125 * n2) / .875;
    }
  }
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // spine: 'l' or 'r', the side bound in the book (null: a loose sheet). A bound edge is kept
  // clean: hands and damp get at a book from outside, so stains, spots and worn, darkened edges
  // are on the outer sides and thin out towards the spine.
  // A leaf of a bound book is one sheet: what is on its front is on its back, mirrored (a stain
  // soaks through, a chip is out of both faces). Bound on the right = the sheet bound on the left,
  // seen from behind.
  function flipped(src) {
    const cv = document.createElement('canvas'); cv.width = src.width; cv.height = src.height;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.translate(src.width, 0); ctx.scale(-1, 1); ctx.drawImage(src, 0, 0);
    return cv;
  }
  function paint(seed, aspect, spine = null) {
    if (spine === 'r') return flipped(paint(seed, aspect, 'l'));
    const H = Math.round(W * aspect), r = rng(seed);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const main = cv.getContext('2d');
    // the dirt (stains, foxing, fold) on a sheet of its own, white where clean, multiplied on at
    // the end, washed out near the spine
    const dirt = document.createElement('canvas'); dirt.width = W; dirt.height = H;
    const ctx = dirt.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);

    // ---- character of this sheet
    const { age, base, brown, toneAmp, toneScale, edgeW, edgeDark, edgeRough } = character(r, seed);
    const vig = .08 + .25 * r() * (.4 + age);
    const corners = [r(), r(), r(), r()].map((v) => (v > .55 ? (v - .55) * 2.2 * (.4 + age) : 0));
    const grainDir = r() < .5;                               // streaky fibres run across or down

    // ---- per-pixel pass: tint, toning, worn edges, corners, vignette
    const nTone = lattice(r, 32), nEdge = lattice(r, 64), nStreak = lattice(r, 128);
    const inBook = leaves.get(seed);
    const img = ctx.createImageData(W, H), px = img.data;
    const cr = Math.max(W, H) * .22, invCr = 1 / cr;
    const edgeLim = edgeW * (1 + edgeRough), edgeRim = edgeW * .12, edgeSpan = edgeW * edgeRough;
    const b0 = 255 * base[0], b1 = 255 * base[1], b2 = 255 * base[2];
    const kb0 = 1 - brown[0], kb1 = 1 - brown[1], kb2 = 1 - brown[2];
    const spineL = spine === 'l', spineR = spine === 'r';
    const c0 = !spineL ? corners[0] : 0, c1 = !spineR ? corners[1] : 0;
    const c2 = !spineL ? corners[2] : 0, c3 = !spineR ? corners[3] : 0;

    // Precompute x lookup tables for tone, streak and edge noise (exact match to per-pixel fbm/lattice)
    const rowToneA = new Float64Array(W), rowToneB = inBook ? new Float64Array(W) : null;
    let toneA, toneB, xgA, xgB, toneS = 0, toneNorm = 1, tAmp = toneAmp;
    if (inBook) {
      const f = inBook[1] / TONE, t0 = Math.floor(f), s0 = f - t0;
      toneS = s0 * s0 * (3 - 2 * s0);
      toneA = toneField(inBook[0], t0); toneB = toneField(inBook[0], t0 + 1);
      tAmp = toneA.amp + (toneB.amp - toneA.amp) * toneS;
      toneNorm = 1 / Math.sqrt((1 - toneS) ** 2 + toneS * toneS);
      xgA = makeXGrid(W, 32, toneA.scale, 3);
      xgB = makeXGrid(W, 32, toneB.scale, 3);
    } else {
      xgA = makeXGrid(W, 32, toneScale, 3);
    }
    const streakSx = grainDir ? 6 : 70, streakSy = grainDir ? 70 : 6;
    const stX = makeXGrid(W, 128, streakSx, 1)[0], stV = nStreak.v;
    const xgEdge = makeXGrid(W, 64, 9, 3), eArr = nEdge.v;
    const e0 = xgEdge[0], e1 = xgEdge[1], e2 = xgEdge[2];
    const vigDx2 = new Float64Array(W);
    for (let x = 0; x < W; x++) { const dx = (x / W - .5) * 1.1; vigDx2[x] = dx * dx; }
    const edgePxLim = Math.ceil(edgeLim * W);
    const invW = 1 / W;

    for (let y = 0; y < H; y++) {
      const v = y * invW;
      if (inBook) {
        fbm3Row(toneA.n, xgA, toneA.scale, v, W, rowToneA);
        fbm3Row(toneB.n, xgB, toneB.scale, v, W, rowToneB);
      } else {
        fbm3Row(nTone, xgA, toneScale, v, W, rowToneA);
      }
      const py = v * streakSy, yi = Math.floor(py), fy = py - yi, sy = fy * fy * (3 - 2 * fy);
      const sr0 = (yi & 127) * 128, sr1 = ((yi + 1) & 127) * 128;
      // Precompute y-axis indices for 3-octave nEdge (G=64, scale=9) once per row
      const ep0 = v * 9, ey0 = Math.floor(ep0), ef0 = ep0 - ey0, esy0 = ef0 * ef0 * (3 - 2 * ef0);
      const er0a = (ey0 & 63) * 64, er0b = ((ey0 + 1) & 63) * 64;
      const ep1 = ep0 * e1.f, ey1 = Math.floor(ep1), ef1 = ep1 - ey1, esy1 = ef1 * ef1 * (3 - 2 * ef1);
      const er1a = (ey1 & 63) * 64, er1b = ((ey1 + 1) & 63) * 64;
      const ep2 = ep0 * e2.f, ey2 = Math.floor(ep2), ef2 = ep2 - ey2, esy2 = ef2 * ef2 * (3 - 2 * ef2);
      const er2a = (ey2 & 63) * 64, er2b = ((ey2 + 1) & 63) * 64;
      const dy = y / H - .5, dy2 = dy * dy;
      const dY = y < H - 1 - y ? y : H - 1 - y;
      const nearYEdge = dY < edgePxLim;
      const inTopC = y < cr, inBotC = y > H - cr;
      const yBot = H - y;
      let i = y * W * 4;
      for (let x = 0; x < W; x++, i += 4) {
        let dark;
        if (inBook) {
          const a = rowToneA[x], b = rowToneB[x];
          const t = .5 + ((a + (b - a) * toneS) - .5) * toneNorm;
          dark = tAmp * smooth(.38, .9, t);
        } else {
          dark = tAmp * smooth(.38, .9, rowToneA[x]);
        }
        const sx0 = stX.x0[x], sx1 = stX.x1[x], ssx = stX.sx[x];
        const sa = stV[sr0 + sx0], sb = stV[sr0 + sx1], sc = stV[sr1 + sx0], sd = stV[sr1 + sx1];
        dark += .018 * (sa + (sb - sa) * ssx + (sc - sa) * sy + (sa - sb - sc + sd) * ssx * sy);
        // distance to the nearest edge, made ragged by noise
        if (nearYEdge || (!spineL && x < edgePxLim) || (!spineR && W - 1 - x < edgePxLim)) {
          let d = Math.min(spineL ? 1e9 : x, spineR ? 1e9 : W - 1 - x, dY) * invW;
          if (d < edgeLim) {
            const ea0 = eArr[er0a + e0.x0[x]], eb0 = eArr[er0a + e0.x1[x]], ec0 = eArr[er0b + e0.x0[x]], ed0 = eArr[er0b + e0.x1[x]], es0 = e0.sx[x];
            const en0 = ea0 + (eb0 - ea0) * es0 + (ec0 - ea0) * esy0 + (ea0 - eb0 - ec0 + ed0) * es0 * esy0;
            const ea1 = eArr[er1a + e1.x0[x]], eb1 = eArr[er1a + e1.x1[x]], ec1 = eArr[er1b + e1.x0[x]], ed1 = eArr[er1b + e1.x1[x]], es1 = e1.sx[x];
            const en1 = ea1 + (eb1 - ea1) * es1 + (ec1 - ea1) * esy1 + (ea1 - eb1 - ec1 + ed1) * es1 * esy1;
            const ea2 = eArr[er2a + e2.x0[x]], eb2 = eArr[er2a + e2.x1[x]], ec2 = eArr[er2b + e2.x0[x]], ed2 = eArr[er2b + e2.x1[x]], es2 = e2.sx[x];
            const en2 = ea2 + (eb2 - ea2) * es2 + (ec2 - ea2) * esy2 + (ea2 - eb2 - ec2 + ed2) * es2 * esy2;
            d += ((.5 * en0 + .25 * en1 + .125 * en2) / .875 - .5) * edgeSpan;
            const e = 1 - smooth(0, edgeW, d);
            dark += edgeDark * e * e + (d < edgeRim ? .25 * age : 0);
          }
        }
        // rubbed corners
        if (x < cr) {
          if (c0 && inTopC) { const c = Math.sqrt(x * x + y * y); if (c < cr) { const q = 1 - c * invCr; dark += c0 * .35 * q * q; } }
          if (c2 && inBotC) { const c = Math.sqrt(x * x + yBot * yBot); if (c < cr) { const q = 1 - c * invCr; dark += c2 * .35 * q * q; } }
        } else if (x > W - cr) {
          const xR = W - x;
          if (c1 && inTopC) { const c = Math.sqrt(xR * xR + y * y); if (c < cr) { const q = 1 - c * invCr; dark += c1 * .35 * q * q; } }
          if (c3 && inBotC) { const c = Math.sqrt(xR * xR + yBot * yBot); if (c < cr) { const q = 1 - c * invCr; dark += c3 * .35 * q * q; } }
        }
        // vignette
        const vr = Math.sqrt(vigDx2[x] + dy2) - .3;
        if (vr > 0) dark += vig * vr * 2.2;
        dark *= STRENGTH;
        if (dark > .6) dark = .6;
        px[i] = b0 * (1 - dark * kb0);
        px[i + 1] = b1 * (1 - dark * kb1);
        px[i + 2] = b2 * (1 - dark * kb2);
        px[i + 3] = 255;
      }
    }
    main.putImageData(img, 0, 0);
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = STRENGTH;
    const rgba = (a, k = 1) => `rgba(${Math.round(255 * brown[0] * k)},${Math.round(255 * brown[1] * k)},${Math.round(255 * brown[2] * k)},${a})`;

    if (inBook) bookStains(ctx, inBook, W, H, rgba);
    // ---- water stains: a faint pool with a darker tide line
    const nStain = !inBook && r() < .45 ? 1 + Math.floor(r() * 2.6) : 0;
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
    const nFox = inBook ? 0 : Math.floor(age * age * 90 * r() + r() * 6);
    let fx = r() * W, fy = r() * H;
    for (let s = 0; s < nFox; s++) {
      if (r() < .25) { fx = r() * W; fy = r() * H; }
      const x = fx + (r() - .5) * W * .25, y = fy + (r() - .5) * W * .25, rad = .5 + r() * r() * 3.2;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad * 1.8);
      g.addColorStop(0, rgba(.35 + r() * .3, .85)); g.addColorStop(.55, rgba(.2, .95)); g.addColorStop(1, rgba(0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad * 1.8, 0, Math.PI * 2); ctx.fill();
    }

    // ---- a fold: thin dark line with a soft shadow on one side
    if (!inBook && r() < .45) {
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
    if (spine) {                                             // clean towards the spine
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      const sx = spine === 'l' ? 0 : W, g = ctx.createLinearGradient(sx, 0, spine === 'l' ? W * .42 : W * .58, 0);
      g.addColorStop(0, 'rgba(255,255,255,.96)'); g.addColorStop(.35, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    main.globalCompositeOperation = 'multiply';
    main.drawImage(dirt, 0, 0);
    return cv;
  }

  // The book's marks on leaf k. Leaves are taken in blocks of BLOCK; each block draws its own
  // events (from the book and the block's number): where one falls (its leaf), how far it goes
  // through the book (its reach, in leaves, either way) and where it is on the sheet. On a leaf
  // `dk` from an event's own, the event shows with weight w = (1 - |dk| / reach)^1.4: the same
  // place, a little smaller and fainter, its outline drifting slowly from leaf to leaf.
  const BLOCK = 10, REACH = 24, eventCache = new Map();        // (no event reaches further than REACH leaves)
  function events(book, j) {
    const key = `${book}:${j}`;
    let out = eventCache.get(key);
    if (out) return out;
    const r = rng((book ^ Math.imul(j + 7919, 0x9e3779b1)) >>> 0); out = [];
    const span = () => 1 + Math.floor(r() * r() * (REACH - 1));      // mostly short, now and then long
    const at = () => j * BLOCK + r() * BLOCK;
    const nWater = r() < .5 ? 1 + (r() < .25) : 0;
    for (let i = 0; i < nWater; i++) out.push({ kind: 'water', k0: at(), reach: span(), x: r(), y: r(),
      R: .08 + r() * .22, seed: (r() * 4294967296) >>> 0, ph: r() * 10, sq: .7 + r() * .02, lw: 1.2 + r() * 1.2, deep: .6 + r() * .8 });
    const nFox = Math.floor(r() * 2.4);
    for (let i = 0; i < nFox; i++) out.push({ kind: 'fox', k0: at(), reach: 2 + Math.floor(r() * 10), x: r(), y: r(),
      n: 6 + Math.floor(r() * r() * 70), seed: (r() * 4294967296) >>> 0 });
    if (r() < .18) out.push({ kind: 'fold', k0: at(), reach: 1 + Math.floor(r() * 6), vert: r() < .7, p0: .3 + r() * .4,
      skew: (r() - .5) * .08, deep: .7 + r() * .6 });
    eventCache.set(key, out);
    if (eventCache.size > 256) eventCache.delete(eventCache.keys().next().value);
    return out;
  }
  // The book's toning (the clouded, uneven browning of the paper): a field every TONE leaves, its
  // own pattern and depth; a leaf between two takes them mixed, so that the clouds come and go
  // slowly through the book. (Mixed, two patterns have less contrast than either: made up for.)
  const TONE = 6, tones = new Map();
  function toneField(book, t) {
    const key = `${book}:${t}`;
    if (!tones.has(key)) {
      const r = rng((book ^ Math.imul(t + 104729, 0x85ebca6b)) >>> 0);
      tones.set(key, { n: lattice(r, 32), amp: .08 + .3 * r() * r() + .04, scale: 2.4 + r() * 3 });
      if (tones.size > 200) tones.delete(tones.keys().next().value);
    }
    return tones.get(key);
  }
  function bookStains(ctx, [book, k], W, H, rgba) {
    for (let j = Math.floor((k - REACH) / BLOCK); j <= Math.floor((k + REACH) / BLOCK); j++) {
      for (const e of events(book, j)) {
        const dk = k - e.k0, w = Math.max(0, 1 - Math.abs(dk) / e.reach) ** 1.4;
        if (w < .02) continue;
        if (e.kind === 'water') {
          const cx = e.x * W, cy = e.y * H, R = W * e.R * (.7 + .3 * w), n = (e._n ||= lattice(rng(e.seed), 16));
          const ph = e.ph + dk * .12;                            // the outline drifts leaf by leaf
          ctx.beginPath();
          for (let i = 0; i <= 72; i++) {
            const a = i / 72 * Math.PI * 2;
            const rr = R * (.75 + .5 * fbm(n, Math.cos(a) * 2 + ph, Math.sin(a) * 2 + ph, 3));
            const x = cx + rr * Math.cos(a), y = cy + rr * Math.sin(a) * e.sq;
            if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
          }
          ctx.closePath();
          const d = e.deep * w;
          ctx.filter = 'blur(6px)'; ctx.fillStyle = rgba(.08 * d, 1.25); ctx.fill();
          ctx.filter = 'blur(1.4px)'; ctx.lineWidth = e.lw; ctx.strokeStyle = rgba(.13 * d, 1.1); ctx.stroke();
          ctx.filter = 'blur(3px)'; ctx.lineWidth = 5; ctx.strokeStyle = rgba(.04 * d, 1.2); ctx.stroke();
          ctx.filter = 'none';
        } else if (e.kind === 'fox') {
          // each spot goes so deep (a share of the reach): further out the spots go one by one
          let spots = e._spots;
          if (!spots || e._sW !== W || e._sH !== H) {
            const r = rng(e.seed);
            spots = [];
            let fx = e.x * W, fy = e.y * H;
            for (let s = 0; s < e.n; s++) {
              if (r() < .2) { fx = e.x * W + (r() - .5) * W * .3; fy = e.y * H + (r() - .5) * W * .3; }
              const x = fx + (r() - .5) * W * .22, y = fy + (r() - .5) * W * .22, rad0 = .5 + r() * r() * 3.2;
              const depth = .25 + .75 * r(), a0 = .35 + r() * .3;
              spots.push([x, y, rad0, depth, a0]);
            }
            e._spots = spots; e._sW = W; e._sH = H;
          }
          const adk = Math.abs(dk);
          for (let s = 0; s < spots.length; s++) {
            const [x, y, rad0, depth, a0] = spots[s];
            const v = 1 - adk / (e.reach * depth);
            if (v <= 0) continue;
            const rad = rad0 * (.55 + .45 * v), a = a0 * Math.min(1, v * 1.6);
            const g = ctx.createRadialGradient(x, y, 0, x, y, rad * 1.8);
            g.addColorStop(0, rgba(a, .85)); g.addColorStop(.55, rgba(.2 * a / .5, .95)); g.addColorStop(1, rgba(0));
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad * 1.8, 0, Math.PI * 2); ctx.fill();
          }
        } else if (e.kind === 'fold') {
          const [x0, y0, x1, y1] = e.vert ? [W * e.p0, 0, W * (e.p0 + e.skew), H] : [0, H * e.p0, W, H * (e.p0 + e.skew)];
          ctx.lineWidth = 6; ctx.strokeStyle = rgba(.05 * w * e.deep); line(ctx, x0, y0, x1, y1);
          ctx.lineWidth = 1; ctx.strokeStyle = rgba(.25 * w * e.deep); line(ctx, x0, y0, x1, y1);
        }
      }
    }
  }

  // the first draws of a sheet's generator: how old it is, its tint, and its edges (shared by
  // paint, the worn outline (mask) and the colour of its edge in the stack of pages (edgeColor))
  // A bound book is printed on one stock: its leaves share its tint, each a little off it (grown one by
  // one from their texts, a grey page faced a yellow one). How worn each is stays its own.
  const STOCK = .25, stocks = new Map();
  function stock(book) {
    if (!stocks.has(book)) { const r = rng((book ^ 0x51ed270b) >>> 0); stocks.set(book, [41 + r() * 6, 36 + r() * 10, 1.25]); }
    return stocks.get(book);
  }
  function character(r, seed) {
    const age = r();                                         // 0 fresh … 1 very old
    let hue = 38 + r() * 12, sat = 30 + r() * 22, pale = r() * 2.5;
    const at = leaves.get(seed);
    if (at) [hue, sat, pale] = stock(at[0]).map((v, i) => v + ([hue, sat, pale][i] - v) * STOCK);
    const lig = 94.5 - (at ? 2 + (age - .5) * 2 : age * 4) - pale;
    const base = hsl(hue, sat, lig);
    const brown = [.50 + r() * .1, .33 + r() * .06, .16 + r() * .06];   // the colour things darken toward
    const toneAmp = .10 + .32 * age * r() + .06;
    const toneScale = 2 + r() * 4;
    const edgeW = .035 + r() * .07, edgeDark = .25 + .55 * age, edgeRough = .5 + r() * 1.2;
    return { age, base, brown, toneAmp, toneScale, edgeW, edgeDark, edgeRough };
  }

  // the colour of the sheet's edge, as it shows in the stack of pages: its tint darkened as its
  // worn edge is, [r, g, b] 0..255, and how worn it is (0..1)
  function edgeColor(seed) {
    const c = character(rng(seed), seed), dark = Math.min(.8, (c.edgeDark * 1.15 + .3 * c.age + .12) * STRENGTH * 1.15);   // (as dark as its outermost rim)
    return { rgb: c.base.map((v, i) => Math.round(255 * v * (1 - dark * (1 - c.brown[i])))), wear: c.age * (.5 + .5 * Math.min(1, c.edgeRough / 1.7)) };
  }

  // Fast bit-exact 8-bit indexed PNG (PLTE=all white, tRNS=0..255 alpha) using uncompressed stored
  // DEFLATE blocks: avoids GPU canvas readback and slow zlib encoding in cv.toBlob('image/png') while
  // decoding to identical RGBA (255, 255, 255, alpha) pixels.
  const PNG_CRC = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    PNG_CRC[n] = c >>> 0;
  }
  function pngCrc32(buf, off, len) {
    let c = 0xffffffff;
    const end = off + len;
    for (let i = off; i < end; i++) c = PNG_CRC[(c ^ buf[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function pngU32(buf, off, v) {
    buf[off] = (v >>> 24) & 255; buf[off + 1] = (v >>> 16) & 255;
    buf[off + 2] = (v >>> 8) & 255; buf[off + 3] = v & 255;
  }
  function pngMakeChunk(type, data) {
    const out = new Uint8Array(12 + data.length);
    pngU32(out, 0, data.length);
    out[4] = type.charCodeAt(0); out[5] = type.charCodeAt(1);
    out[6] = type.charCodeAt(2); out[7] = type.charCodeAt(3);
    out.set(data, 8);
    pngU32(out, 8 + data.length, pngCrc32(out, 4, 4 + data.length));
    return out;
  }
  const PNG_SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const PNG_PLTE_TRNS = (() => {
    const plte = new Uint8Array(768); plte.fill(255);
    const trns = new Uint8Array(256); for (let i = 0; i < 256; i++) trns[i] = i;
    const c1 = pngMakeChunk('PLTE', plte), c2 = pngMakeChunk('tRNS', trns);
    const both = new Uint8Array(c1.length + c2.length);
    both.set(c1, 0); both.set(c2, c1.length);
    return both;
  })();
  const PNG_IEND = pngMakeChunk('IEND', new Uint8Array(0));

  function alphaToPngBlob(alpha, W, H, flipX) {
    const stride = W + 1;
    const rowsPerBlk = Math.max(1, Math.floor(65535 / stride));
    const nBlks = Math.ceil(H / rowsPerBlk);
    const idatLen = 2 + H * stride + nBlks * 5 + 4;
    const totalLen = 8 + 25 + PNG_PLTE_TRNS.length + 12 + idatLen + 12;
    const out = new Uint8Array(totalLen);
    let p = 0;
    out.set(PNG_SIG, p); p += 8;
    // IHDR (colorType=3 indexed, bitDepth=8)
    pngU32(out, p, 13);
    out[p + 4] = 73; out[p + 5] = 72; out[p + 6] = 68; out[p + 7] = 82;
    pngU32(out, p + 8, W); pngU32(out, p + 12, H);
    out[p + 16] = 8; out[p + 17] = 3; out[p + 18] = 0; out[p + 19] = 0; out[p + 20] = 0;
    pngU32(out, p + 21, pngCrc32(out, p + 4, 17));
    p += 25;
    out.set(PNG_PLTE_TRNS, p); p += PNG_PLTE_TRNS.length;
    // IDAT
    const idatOff = p;
    pngU32(out, p, idatLen);
    out[p + 4] = 73; out[p + 5] = 68; out[p + 6] = 65; out[p + 7] = 84;
    p += 8;
    out[p++] = 0x78; out[p++] = 0x01;                        // zlib header (deflate, fastest)
    let s1 = 1, s2 = 0;
    for (let y = 0; y < H; ) {
      const rb = Math.min(rowsPerBlk, H - y);
      const blen = rb * stride;
      out[p++] = (y + rb >= H) ? 1 : 0;                      // BFINAL, BTYPE=00 (stored)
      out[p++] = blen & 255; out[p++] = (blen >>> 8) & 255;
      const nlen = (~blen) & 0xffff;
      out[p++] = nlen & 255; out[p++] = (nlen >>> 8) & 255;
      for (let r = 0; r < rb; r++, y++) {
        out[p++] = 0;                                        // filter = None
        s2 += s1;
        const rowOff = y * W;
        if (!flipX) {
          for (let x = 0; x < W; x++) {
            const v = alpha[rowOff + x];
            out[p++] = v;
            s1 += v; s2 += s1;
          }
        } else {
          for (let x = W - 1; x >= 0; x--) {
            const v = alpha[rowOff + x];
            out[p++] = v;
            s1 += v; s2 += s1;
          }
        }
        s1 %= 65521; s2 %= 65521;
      }
    }
    pngU32(out, p, ((s2 << 16) | s1) >>> 0); p += 4;
    pngU32(out, p, pngCrc32(out, idatOff + 4, 4 + idatLen)); p += 4;
    out.set(PNG_IEND, p);
    return new Blob([out], { type: 'image/png' });
  }

  // The sheet's worn outline, as an alpha mask: its outer edges frayed a little and uneven, its
  // corners rounded or chipped, the older the sheet the more. The edge at the spine (`spine`:
  // 'l' or 'r') is bound and stays straight. A promise of a URL of it, decoded, cached.
  const masks = new Map();
  function mask(seed, aspect, spine) {
    const key = `${seed}:${aspect.toFixed(3)}:${spine}`;
    let m = masks.get(key);
    if (m) { masks.delete(key); masks.set(key, m); return m.ready; }
    // reuse maskPic so the worn-edge canvas is never computed twice for the same sheet
    const cv = maskPic(seed, aspect, spine);
    m = {};
    const b = cv._alpha ? alphaToPngBlob(cv._alpha, cv.width, cv.height, !!cv._flipX) : null;
    const blobReady = b ? Promise.resolve(b) : new Promise((res) => cv.toBlob(res, 'image/png'));
    m.ready = blobReady.then(async (blob) => {
      m.url = URL.createObjectURL(blob);
      m.img = new Image(); m.img.src = m.url;                // (held, so it is there when laid on)
      await m.img.decode().catch(() => {});
      return m.url;
    });
    masks.set(key, m);
    if (masks.size > 80) {                                   // (the oldest let go, unless on a sheet)
      const [k, old] = masks.entries().next().value;
      masks.delete(k);
      if (old.url && !document.querySelector(`[style*="${old.url}"]`)) URL.revokeObjectURL(old.url);
    }
    return m.ready;
  }
  // the same, as a canvas (cached; bound on the right mirrors the cached left-bound sheet)
  const maskPics = new Map();
  function maskPic(seed, aspect, spine) {
    const key = `${seed}:${aspect.toFixed(3)}:${spine}`;
    const hit = maskPics.get(key);
    if (hit) { maskPics.delete(key); maskPics.set(key, hit); return hit; }
    let cv;
    if (spine === 'r') {
      const left = maskPic(seed, aspect, 'l');
      cv = flipped(left);
      if (left._alpha) { cv._alpha = left._alpha; cv._flipX = true; }
    } else {
      cv = maskCanvas(seed, aspect, spine, false);
    }
    maskPics.set(key, cv);
    if (maskPics.size > 32) maskPics.delete(maskPics.keys().next().value);
    return cv;
  }
  function maskCanvas(seed, aspect, spine, mirror = false) {
    const MW = 480, MH = Math.round(MW * aspect), r = rng(seed ^ 0x5bd1e995);
    const c = character(rng(seed), seed), wear = .6 + c.age * 1.5;            // in px of the mask (~1.5 px on screen)
    const cv = document.createElement('canvas'); cv.width = MW; cv.height = MH;
    const ctx = cv.getContext('2d', { willReadFrequently: true }), img = ctx.createImageData(MW, MH), px = img.data;   // (read back to be encoded)
    const nEdge = lattice(r, 64), nFine = lattice(r, 256);
    // corners: a radius each, and now and then a chip out of one (outer corners only)
    const outer = spine === 'l' ? [1, 2] : [0, 3];                     // 0 tl, 1 tr, 2 br, 3 bl
    const rad = [0, 0, 0, 0], chip = [0, 0, 0, 0];
    for (const k of outer) { rad[k] = 4 + r() * (6 + 14 * c.age); chip[k] = r() < .25 + .3 * c.age ? 3 + r() * 9 * (.5 + c.age) : 0; }
    const band = 10 + wear * 4, lim = band + 30;
    // Fill entire canvas with opaque white in one typed-array memset, then compute alpha only along the outer border bands
    new Uint32Array(px.buffer).fill(0xffffffff);
    const alpha = new Uint8Array(MW * MH);
    alpha.fill(255);
    // Precompute the 1D edge noise along top (y-nearest), bottom (MH-1-y nearest) and side edges
    const topOff = new Float64Array(MW), botOff = new Float64Array(MW), sideOff = new Float64Array(MH);
    const w06 = wear * .6;
    for (let x = 0; x < MW; x++) {
      const f = .8 * nFine(x / 2.2, 3);
      topOff[x] = wear * (1.4 * fbm(nEdge, x / 40, 1, 3) + f) - w06;
      botOff[x] = wear * (1.4 * fbm(nEdge, x / 40, 5, 3) + f) - w06;
    }
    for (let y = 0; y < MH; y++) {
      sideOff[y] = wear * (1.4 * fbm(nEdge, y / 40, 9, 3) + .8 * nFine(y / 2.2, 3)) - w06;
    }
    const spineL = spine === 'l', spineR = spine === 'r';
    const limI = Math.floor(lim);
    const yTopEnd = Math.min(MH - 1, limI), yBotStart = Math.max(yTopEnd + 1, MH - 1 - limI);
    const xLeftEnd = spineL ? -1 : Math.min(MW - 1, limI);
    const xRightStart = spineR ? MW : Math.max(xLeftEnd + 1, MW - 1 - limI);
    const k0 = outer[0], k1 = outer[1];
    const cx0 = k0 === 1 || k0 === 2 ? MW - 1 : 0, cy0 = k0 >= 2 ? MH - 1 : 0, R0 = rad[k0], ch0 = chip[k0];
    const cx1 = k1 === 1 || k1 === 2 ? MW - 1 : 0, cy1 = k1 >= 2 ? MH - 1 : 0, R1 = rad[k1], ch1 = chip[k1];
    const doPixel = (x, y) => {
      const dl = spineL ? 1e9 : x, dr = spineR ? 1e9 : MW - 1 - x, db = MH - 1 - y;
      let d = Math.min(dl, dr, y, db);
      if (d > lim) return;
      d -= (d === y ? topOff[x] : d === db ? botOff[x] : sideOff[y]);
      // corners (outer always has 2 corners)
      let ax = x > cx0 ? x - cx0 : cx0 - x, ay = y > cy0 ? y - cy0 : cy0 - y;
      if (ax < R0 && ay < R0) { const dx = R0 - ax, dy = R0 - ay; d = Math.min(d, R0 - Math.sqrt(dx * dx + dy * dy)); }
      if (ch0 && ax + ay < ch0 * 1.3 && ax + ay < ch0 * (1 + .3 * nFine(x / 3, y / 3))) d = Math.min(d, (ax + ay - ch0) * .7);
      ax = x > cx1 ? x - cx1 : cx1 - x; ay = y > cy1 ? y - cy1 : cy1 - y;
      if (ax < R1 && ay < R1) { const dx = R1 - ax, dy = R1 - ay; d = Math.min(d, R1 - Math.sqrt(dx * dx + dy * dy)); }
      if (ch1 && ax + ay < ch1 * 1.3 && ax + ay < ch1 * (1 + .3 * nFine(x / 3, y / 3))) d = Math.min(d, (ax + ay - ch1) * .7);
      const a = Math.round(255 * smooth(-.5, 1.2, d));
      const idx = y * MW + x;
      alpha[idx] = a;
      px[idx * 4 + 3] = a;
    };
    for (let y = 0; y <= yTopEnd; y++) for (let x = 0; x < MW; x++) doPixel(x, y);
    for (let y = yTopEnd + 1; y < yBotStart; y++) {
      for (let x = 0; x <= xLeftEnd; x++) doPixel(x, y);
      for (let x = xRightStart; x < MW; x++) doPixel(x, y);
    }
    for (let y = yBotStart; y < MH; y++) for (let x = 0; x < MW; x++) doPixel(x, y);
    ctx.putImageData(img, 0, 0);
    if (mirror) {
      const fl = flipped(cv);
      fl._alpha = alpha; fl._flipX = true;
      return fl;
    }
    cv._alpha = alpha;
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

  // the painted sheet for a seed and shape (cached; bound on the right flips the cached left-bound sheet)
  function prepare(seed, aspect, spine = null) {
    // (by its place in the book too: the marks are the book's, and two books may begin alike, the
    // same pages the same seeds)
    const key = `${seed}:${aspect.toFixed(3)}:${spine}:${leaves.get(seed)?.join('.') ?? ''}`;
    let src = cache.get(key);
    if (src) {
      cache.delete(key); cache.set(key, src);
      return src;
    }
    src = spine === 'r' ? flipped(prepare(seed, aspect, 'l')) : paint(seed, aspect, spine);
    cache.set(key, src);
    if (cache.size > 40) cache.delete(cache.keys().next().value);
    return src;
  }

  // lay the parchment over a sheet
  function apply(sheet, seed, aspect, spine = null) {
    const src = prepare(seed, aspect, spine);
    const cv = document.createElement('canvas');
    cv.width = src.width; cv.height = src.height; cv.className = 'parch';
    cv.getContext('2d').drawImage(src, 0, 0);
    sheet.append(cv);
  }

  // the paper of the sheet itself, its tint (an RGB triple 0..255)
  const paper = (seed) => character(rng(seed), seed).base.map((v) => Math.round(255 * v));
  return { seedOf, apply, prepare, hash, edgeColor, paper, mask, maskPic, leaf };
})();
