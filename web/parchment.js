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
    const { age, base, brown, toneAmp, toneScale, edgeW, edgeDark, edgeRough } = character(r);
    const vig = .08 + .25 * r() * (.4 + age);
    const corners = [r(), r(), r(), r()].map((v) => (v > .55 ? (v - .55) * 2.2 * (.4 + age) : 0));
    const grainDir = r() < .5;                               // streaky fibres run across or down

    // ---- per-pixel pass: tint, toning, worn edges, corners, vignette
    const nTone = lattice(r, 32), nEdge = lattice(r, 64), nStreak = lattice(r, 128);
    const inBook = leaves.get(seed);
    const tone = inBook ? bookTone(inBook) : (u, v) => toneAmp * smooth(.38, .9, fbm(nTone, u * toneScale, v * toneScale, 3));
    const img = ctx.createImageData(W, H), px = img.data;
    const cr = Math.max(W, H) * .22;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const u = x / W, v = y / W;                          // square units
        let dark = 0;
        dark += tone(u, v);
        const st = grainDir ? nStreak(u * 6, v * 70) : nStreak(u * 70, v * 6);
        dark += .018 * st;
        // distance to the nearest edge, made ragged by noise
        let d = Math.min(spine === 'l' ? 1e9 : x, spine === 'r' ? 1e9 : W - 1 - x, y, H - 1 - y) / W;
        if (d < edgeW * (1 + edgeRough)) {                  // only near the edges
          d += (fbm(nEdge, u * 9, v * 9, 3) - .5) * edgeW * edgeRough;
          const e = 1 - smooth(0, edgeW, d);
          dark += edgeDark * e * e + (d < edgeW * .12 ? .25 * age : 0);
        }
        // rubbed corners
        if (x < cr || x > W - cr) for (let k = 0; k < 4; k++) {
          if (!corners[k] || (k & 1 ? spine === 'r' : spine === 'l')) continue;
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
  const BLOCK = 10, REACH = 24;                    // (no event reaches further than REACH leaves)
  function events(book, j) {
    const r = rng((book ^ Math.imul(j + 7919, 0x9e3779b1)) >>> 0), out = [];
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
  function bookTone([book, k]) {
    const f = k / TONE, t0 = Math.floor(f), s0 = f - t0, s = s0 * s0 * (3 - 2 * s0);
    const A = toneField(book, t0), B = toneField(book, t0 + 1);
    const amp = A.amp + (B.amp - A.amp) * s, norm = 1 / Math.sqrt((1 - s) ** 2 + s * s);
    return (u, v) => {
      const a = fbm(A.n, u * A.scale, v * A.scale, 3), b = fbm(B.n, u * B.scale, v * B.scale, 3);
      const t = .5 + ((a + (b - a) * s) - .5) * norm;
      return amp * smooth(.38, .9, t);
    };
  }

  function bookStains(ctx, [book, k], W, H, rgba) {
    for (let j = Math.floor((k - REACH) / BLOCK); j <= Math.floor((k + REACH) / BLOCK); j++) {
      for (const e of events(book, j)) {
        const dk = k - e.k0, w = Math.max(0, 1 - Math.abs(dk) / e.reach) ** 1.4;
        if (w < .02) continue;
        if (e.kind === 'water') {
          const cx = e.x * W, cy = e.y * H, R = W * e.R * (.7 + .3 * w), n = lattice(rng(e.seed), 16);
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
          const r = rng(e.seed);
          let fx = e.x * W, fy = e.y * H;
          for (let s = 0; s < e.n; s++) {
            if (r() < .2) { fx = e.x * W + (r() - .5) * W * .3; fy = e.y * H + (r() - .5) * W * .3; }
            const x = fx + (r() - .5) * W * .22, y = fy + (r() - .5) * W * .22, rad0 = .5 + r() * r() * 3.2;
            const depth = .25 + .75 * r(), a0 = .35 + r() * .3;
            const v = 1 - Math.abs(dk) / (e.reach * depth);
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
  function character(r) {
    const age = r();                                         // 0 fresh … 1 very old
    const hue = 38 + r() * 12, sat = 30 + r() * 22, lig = 94.5 - age * 4 - r() * 2.5;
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
    const c = character(rng(seed)), dark = Math.min(.8, (c.edgeDark * 1.15 + .3 * c.age + .12) * STRENGTH * 1.15);   // (as dark as its outermost rim)
    return { rgb: c.base.map((v, i) => Math.round(255 * v * (1 - dark * (1 - c.brown[i])))), wear: c.age * (.5 + .5 * Math.min(1, c.edgeRough / 1.7)) };
  }

  // The sheet's worn outline, as an alpha mask: its outer edges frayed a little and uneven, its
  // corners rounded or chipped, the older the sheet the more. The edge at the spine (`spine`:
  // 'l' or 'r') is bound and stays straight. A promise of a URL of it, decoded, cached (encoded off
  // the page's thread: done on it, a new book's sheets held up its animation a tenth of a second)
  const masks = new Map();
  function mask(seed, aspect, spine) {
    const key = `${seed}:${aspect.toFixed(3)}:${spine}`;
    let m = masks.get(key);
    if (m) { masks.delete(key); masks.set(key, m); return m.ready; }
    // bound on the right: the back of the sheet bound on the left (paint, flipped)
    const cv = maskCanvas(seed, aspect, spine === 'r' ? 'l' : spine, spine === 'r');
    m = {};
    m.ready = new Promise((res) => cv.toBlob(res, 'image/png')).then(async (b) => {
      m.url = URL.createObjectURL(b);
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
  // the same, as a canvas (cached)
  const maskPics = new Map();
  function maskPic(seed, aspect, spine) {
    const key = `${seed}:${aspect.toFixed(3)}:${spine}`;
    if (maskPics.has(key)) return maskPics.get(key);
    const cv = maskCanvas(seed, aspect, spine === 'r' ? 'l' : spine, spine === 'r');
    maskPics.set(key, cv);
    if (maskPics.size > 24) maskPics.delete(maskPics.keys().next().value);
    return cv;
  }
  function maskCanvas(seed, aspect, spine, mirror = false) {
    const MW = 480, MH = Math.round(MW * aspect), r = rng(seed ^ 0x5bd1e995);
    const c = character(rng(seed)), wear = .6 + c.age * 1.5;            // in px of the mask (~1.5 px on screen)
    const cv = document.createElement('canvas'); cv.width = MW; cv.height = MH;
    const ctx = cv.getContext('2d', { willReadFrequently: true }), img = ctx.createImageData(MW, MH), px = img.data;   // (read back to be encoded)
    const nEdge = lattice(r, 64), nFine = lattice(r, 256);
    // corners: a radius each, and now and then a chip out of one (outer corners only)
    const outer = spine === 'l' ? [1, 2] : [0, 3];                     // 0 tl, 1 tr, 2 br, 3 bl
    const rad = [0, 0, 0, 0], chip = [0, 0, 0, 0];
    for (const k of outer) { rad[k] = 4 + r() * (6 + 14 * c.age); chip[k] = r() < .25 + .3 * c.age ? 3 + r() * 9 * (.5 + c.age) : 0; }
    const band = 10 + wear * 4;
    for (let y = 0; y < MH; y++) {
      for (let x = 0; x < MW; x++) {
        const dl = spine === 'l' ? 1e9 : x, dr = spine === 'r' ? 1e9 : MW - 1 - x;
        let d = Math.min(dl, dr, y, MH - 1 - y);
        const i = (y * MW + x) * 4;
        px[i] = px[i + 1] = px[i + 2] = 255;
        if (d > band + 30) { px[i + 3] = 255; continue; }
        // frayed: the edge wanders a little along its length, and fibres stand out finely
        const along = (d === y || d === MH - 1 - y) ? x : y;
        d -= wear * (1.4 * fbm(nEdge, along / 40, d === y ? 1 : d === MH - 1 - y ? 5 : 9, 3) + .8 * nFine(along / 2.2, 3)) - wear * .6;
        // corners
        for (const k of outer) {
          const cx = k === 1 || k === 2 ? MW - 1 : 0, cy = k >= 2 ? MH - 1 : 0;
          const ax = Math.abs(x - cx), ay = Math.abs(y - cy), R = rad[k];
          if (ax < R && ay < R) d = Math.min(d, R - Math.hypot(R - ax, R - ay));
          if (chip[k] && ax + ay < chip[k] * (1 + .3 * nFine(x / 3, y / 3))) d = Math.min(d, (ax + ay - chip[k]) * .7);
        }
        px[i + 3] = Math.round(255 * smooth(-.5, 1.2, d));
      }
    }
    ctx.putImageData(img, 0, 0);
    return mirror ? flipped(cv) : cv;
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

  // the painted sheet for a seed and shape (cached)
  function prepare(seed, aspect, spine = null) {
    // (by its place in the book too: the marks are the book's, and two books may begin alike, the
    // same pages the same seeds)
    const key = `${seed}:${aspect.toFixed(3)}:${spine}:${leaves.get(seed)?.join('.') ?? ''}`;
    let src = cache.get(key);
    if (!src) {
      src = paint(seed, aspect, spine);
      cache.set(key, src);
      if (cache.size > 40) cache.delete(cache.keys().next().value);
    }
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
  const paper = (seed) => character(rng(seed)).base.map((v) => Math.round(255 * v));
  return { seedOf, apply, prepare, hash, edgeColor, paper, mask, maskPic, leaf };
})();
