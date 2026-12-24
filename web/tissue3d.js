// The tissue laid over the translation, in the scene (tissue.js: when it is laid, and what is pressed down).
//
// The plates of a nineteenth-century book had a leaf of tissue bound or laid before them. Here such a leaf lies on the translation's page: one
// reads the original, says to oneself what it means, and presses the tissue down on the sentence to see. A sheet of thin paper lets through
// what lies hard against it and scatters what does not: so letters a hair's breadth under it are a soft grey line, and where a finger presses
// it to the page they stand clear.
//
// It is no picture of its own: the page's material (book.js, litMat: TISSUE) draws what it has under the sheet scattered, and the sheet's
// own white over it. The page has it wherever it is seen: read, turned (the leaf carries its own), looked at from the study. Only while it is
// laid or taken off is there a sheet in the air (makeTissue, move): down from the hand, the edge at the gutter touching first, the rest of it
// following out to the fore-edge.
//
// Lengths on the page: in its own widths across (u, from the gutter) and heights down (v); in the air the reader's px, as all of the book's scene.

// [the sheet's edge within the page's, in page heights; how far the letters are scattered under it where it lies, in page heights; ... and
// under what is still in the air]
const EDGE = .011, BLUR = .0058, BLUR_AIR = .0095;
// its colour and how much of it is seen, by the paper it lies on (the page inverted: a grey veil over black)
export const LOOK = { light: { c: [250, 246, 235], a: .36 }, dim: { c: [170, 166, 156], a: .36 }, invert: { c: [92, 89, 84], a: .34 } };

export const TISSUE_GLSL = `
#ifdef TISSUE
uniform float tisOn, tisQ, tisAl; uniform vec4 tisC; uniform vec3 tisCol; uniform sampler2D tisMask, tisFib;
// c: the page's own colour at uv (premultiplied). tisQ: how far across it the sheet lies on it, from the gutter; tisC: from and to where what is
// not down yet is over it, and how much that shades it
vec4 tissued(vec4 c, vec2 uv) {
  vec2 sz = vec2(textureSize(map, 0)), tx = dFdx(uv) * sz, ty = dFdy(uv) * sz;
  float aa = max(max(abs(dFdx(uv.y)), abs(dFdy(uv.y))), 2e-4) * 1.2, asp = sz.x / sz.y;
  if (tisOn < 0.5 || c.a < 0.004 || (tisQ <= 0.0 && tisC.y <= tisC.x)) return c;
  float d = min(min(uv.y, 1.0 - uv.y), (1.0 - uv.x) * asp) - ${EDGE.toFixed(4)};
  float sheet = smoothstep(-aa, aa, d), q = tisQ >= 1.0 ? 1.0 : 1.0 - smoothstep(tisQ - 0.004, tisQ + 0.004, uv.x);
  float lies = sheet * q;
  float over = sheet * (1.0 - q) * smoothstep(tisC.x - 0.02, tisC.x + 0.005, uv.x) * (1.0 - smoothstep(tisC.y - 0.03, tisC.y + 0.01, uv.x));
  float clear = smoothstep(0.12, 0.88, texture2D(tisMask, uv).r) * lies;
  float soft = max(lies * (1.0 - clear), over);
  if (soft > 0.0) {
    float s = mix(${BLUR.toFixed(4)}, ${BLUR_AIR.toFixed(4)}, over) * sz.y;
    float lod = max(0.5 * log2(max(1.0, max(dot(tx, tx), dot(ty, ty)))), log2(max(1.0, s * 0.62)));
    vec4 sum = textureLod(map, uv, lod); float w = 1.0;
    for (int i = 0; i < 14; i++) {
      float r = sqrt((float(i) + 0.5) / 14.0) * 2.1, a = float(i) * 2.39996, g = exp(-0.5 * r * r);
      sum += textureLod(map, clamp(uv + vec2(cos(a), sin(a)) * r * s / sz, vec2(0.004), vec2(0.996)), lod) * g; w += g;
    }
    c.rgb = mix(c.rgb, sum.rgb / max(sum.a, 0.01) * c.a, soft);
  }
  // (the paper itself: its fibres, and the cloudiness of a thin sheet; pressed to the page it is less seen)
  vec4 f = texture2D(tisFib, uv * vec2(asp, 1.0) * 1.7) - 0.5, f2 = texture2D(tisFib, uv.yx * vec2(1.0, asp) * 0.86 + 0.31) - 0.5;
  c.rgb = mix(c.rgb, tisCol * c.a, lies * tisAl * (1.0 - 0.45 * clear) * clamp(1.0 + 1.1 * f2.g + 1.1 * f.r, 0.0, 1.7));
  c.rgb *= 1.0 + lies * (f.r * 0.08 + f2.g * 0.06 + f2.b * 0.16 * (1.0 - 0.7 * clear));
  // (its edge: a thread of light on it, a thread of shade beside it)
  float e = q * (sheet * (1.0 - smoothstep(aa, aa * 3.0 + 0.0012, d)) * 0.05 - (1.0 - sheet) * smoothstep(-0.0065, 0.0, d) * 0.11);
  c.rgb = min(c.rgb * (1.0 + e), vec3(c.a));
  c.rgb *= 1.0 - tisC.z * over;
  return c;
}
#endif
`;

// deps: { THREE, litMat, texOf, canvas, draw() a frame of the desk, page() the book lying there: { root, W, H, top, reach } or null }
export function makeTissue({ THREE, litMat, texOf, canvas, draw, page }) {
  const blank = texOf(canvas(2, 2, 1)[0], { mip: false });
  blank.keep = true;
  const TI = { tisQ: { value: 0 }, tisC: { value: new THREE.Vector4() }, tisCol: { value: new THREE.Vector3(1, 1, 1) }, tisAl: { value: 0 }, tisFib: { value: blank } };
  const own = () => ({ tisOn: { value: 0 }, tisMask: { value: blank } });         // (each page's own)
  let theme = '', ramp = null, on = false, mv = null, raf = 0;

  // what the sheet itself is, a tile that joins on itself: red its fibres (long thin hairs, lighter and darker), green its cloudiness, blue the fine
  // creases it has from being handled, each a ridge with its light and its dark side
  function fibres() {
    const N = 512, layer = () => { const [c, x] = canvas(N, N, 1); x.fillStyle = 'rgb(128,128,128)'; x.fillRect(0, 0, N, N); return x; };
    let s = 20261224; const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const nine = (x, f) => { for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) { x.save(); x.translate(dx, dy); f(); x.restore(); } };
    const hair = layer(), cloud = layer(), crease = layer(), grey = (v, a) => `rgba(${v},${v},${v},${a})`;
    for (let i = 0; i < 560; i++) {
      const X = rnd() * N, Y = rnd() * N, a = rnd() * 6.283, l = 16 + rnd() * 74, b = (rnd() - .5) * l * .7, style = grey(rnd() < .6 ? 245 : 30, .12 + rnd() * .34), w = .5 + rnd() * .9;
      const ex = X + Math.cos(a) * l, ey = Y + Math.sin(a) * l, mx = (X + ex) / 2 - Math.sin(a) * b, my = (Y + ey) / 2 + Math.cos(a) * b;
      nine(hair, () => { hair.strokeStyle = style; hair.lineWidth = w; hair.beginPath(); hair.moveTo(X, Y); hair.quadraticCurveTo(mx, my, ex, ey); hair.stroke(); });
    }
    for (let i = 0; i < 110; i++) {
      const X = rnd() * N, Y = rnd() * N, r = 22 + rnd() * 64, v = rnd() < .5 ? 215 : 45, a = .1 + rnd() * .16;
      nine(cloud, () => { const g = cloud.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, grey(v, a)); g.addColorStop(1, grey(v, 0)); cloud.fillStyle = g; cloud.fillRect(X - r, Y - r, 2 * r, 2 * r); });
    }
    for (let i = 0; i < 34; i++) {
      const X = rnd() * N, Y = rnd() * N, a = rnd() * 6.283, l = 60 + rnd() * 210, w = 5 + rnd() * 16, k = .16 + rnd() * .3, up = Math.sin(a) > 0 ? 1 : -1;
      nine(crease, () => { crease.translate(X, Y); crease.rotate(a);
        for (const [d, v] of [[1, up > 0 ? 250 : 15], [-1, up > 0 ? 15 : 250]]) {
          const g = crease.createLinearGradient(0, 0, 0, d * w); g.addColorStop(0, grey(v, k)); g.addColorStop(.25, grey(v, k * .42)); g.addColorStop(1, grey(v, 0));
          crease.fillStyle = g; crease.beginPath(); crease.moveTo(0, 0); crease.quadraticCurveTo(l * .5, d * w * 1.6, l, 0); crease.fill();
        } });
    }
    const out = hair.getImageData(0, 0, N, N), g = cloud.getImageData(0, 0, N, N).data, b = crease.getImageData(0, 0, N, N).data;
    for (let i = 0; i < out.data.length; i += 4) { out.data[i + 1] = g[i]; out.data[i + 2] = b[i]; }
    hair.putImageData(out, 0, 0);
    const t = texOf(hair.canvas, { repeat: true });
    t.keep = true;
    return t;
  }
  // the paper it lies on changed, or first wanted: its colour, and the picture of what is in the air (across: how high it is over the page, for
  // so much less is seen through it)
  function look(first = false) {
    if (!first && !on && !mv) return;                   // (nothing made for one who never lays it)
    const now = document.body.classList.contains('theme-invert') ? 'invert' : document.body.classList.contains('theme-dim') ? 'dim' : 'light';
    if (now === theme) return;
    theme = now;
    const L = LOOK[now];
    TI.tisCol.value.set(...L.c.map((v) => v / 255)); TI.tisAl.value = L.a;
    if (TI.tisFib.value === blank) TI.tisFib.value = fibres();
    const [c, x] = canvas(256, 2, 1), g = x.createLinearGradient(0, 0, 256, 0);
    for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(${L.c.join(',')},${(L.a + (.8 - L.a) * (i / 8) ** .8).toFixed(3)})`);
    x.fillStyle = g; x.fillRect(0, 0, 256, 2);
    if (ramp) { ramp.keep = false; ramp.dispose(); }
    ramp = texOf(c, { mip: false }); ramp.keep = true;
    ramp.premultiplyAlpha = false;                     // (the page's shader takes a picture's colour as it is, and lays its clearness on it itself)
    if (sheet) sheet.material.uniforms.map.value = ramp;
  }
  // ---- the sheet in the air: columns from its edge by the gutter to the one by the fore-edge
  const NX = 72;
  let sheet = null;
  function sheetMade() {
    if (sheet) return sheet;
    const geo = new THREE.BufferGeometry(), n = (NX + 1) * 2, I = [];
    for (const [k, w] of [['position', 3], ['normal', 3], ['rest', 3], ['uv', 2]]) geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * w), w));
    for (let i = 0; i < NX; i++) { const a = i * 2; I.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    geo.setIndex(I);
    for (let i = 0; i < n; i++) geo.attributes.rest.setXYZ(i, 0, 0, 1);
    const m = litMat(ramp, { relative: true, side: THREE.DoubleSide, trans: .7, k: .3, amb: .82 });
    m.depthWrite = false;
    sheet = new THREE.Mesh(geo, m); sheet.frustumCulled = false; sheet.renderOrder = 60;
    return sheet;
  }
  const clamp01 = (v) => Math.max(0, Math.min(1, v)), inout = (t) => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2), outC = (t) => 1 - (1 - t) ** 3;
  // where it is at t (0 out of sight in the hand, 1 lying): how much of it is down (q), and its columns
  const FLY = .5, LAY = .4;                             // (the shares of it: carried till FLY, laid from LAY)
  function pose(t, pg) {
    const e = EDGE * pg.H, L = pg.W - e, a = outC(clamp01(t / FLY)), b = inout(clamp01((t - LAY) / (1 - LAY)));
    const off = 1 - a, dx = pg.reach * off, dy = pg.H * .3 * off, dz = 210 * off * off + 46 * off;
    const s0 = L * b, lam = pg.W * .2, wave = .13 * off + .035 * (1 - b);
    const th0 = (.36 + .1 * off) * (1 - b * b * b);     // (how steeply its free end stands off the page)
    const P = sheet.geometry.attributes, y0 = -e - dy, y1 = -pg.H + e - dy;
    let x = s0 + dx, z = dz + .5, sMax = x;
    for (let i = 0; i <= NX; i++) {
      const s = s0 + (L - s0) * i / NX, th = th0 * (1 - Math.exp(-(s - s0) / lam)) + wave * Math.sin(s / pg.W * 7 - t * 9) * Math.min(1, (s - s0) / lam);
      if (i) { const ds = (L - s0) / NX; x += Math.cos(th) * ds; z = Math.max(.5, z + Math.sin(th) * ds); }
      const h = 1 - Math.exp(-(z - .5) / 16), k = i * 2;
      P.position.setXYZ(k, x, y0, z); P.position.setXYZ(k + 1, x, y1, z);
      P.normal.setXYZ(k, -Math.sin(th), 0, Math.cos(th)); P.normal.setXYZ(k + 1, -Math.sin(th), 0, Math.cos(th));
      P.uv.setXY(k, .002 + h * .996, 0); P.uv.setXY(k + 1, .002 + h * .996, 1);
      sMax = Math.max(sMax, x);
    }
    for (const k of ['position', 'normal', 'uv']) P[k].needsUpdate = true;
    TI.tisQ.value = b >= 1 ? 1.1 : s0 / pg.W;             // (up to where the rest of it begins: overlapping, a bright line ran along with it)
    // (over the page while it is carried only as far down as it is over it: the head of the page is seen till it comes)
    TI.tisC.value.set((s0 + dx) / pg.W, off > .5 ? (s0 + dx) / pg.W : sMax / pg.W, .1 * (1 - b), 0);
  }
  // (lit as the page it comes to: the same light, but none of its own shadow)
  const like = (pg) => { for (const k of Object.keys(sheet.material.uniforms)) if (!['map', 'trans', 'amb', 'k', 'bias', 'lqSelf', 'ink', 'opacity'].includes(k) && pg.top.material.uniforms[k]) sheet.material.uniforms[k] = pg.top.material.uniforms[k]; };
  function drop() { sheet?.removeFromParent(); TI.tisC.value.set(0, 0, 0, 0); }
  function settle() { cancelAnimationFrame(raf); raf = 0; mv = null; drop(); TI.tisQ.value = on ? 1.1 : 0; }
  // laid (or taken off), its sheet seen coming (going) where the page is seen; at once where it is not
  function move(lay, seen) {
    if (lay || on) look(true);
    const from = mv ? mv.t : on ? 1 : 0;
    on = lay;
    if (!seen || !page()) { settle(); return Promise.resolve(); }
    cancelAnimationFrame(raf);
    const me = mv = { t: from, last: performance.now() };
    sheetMade();
    return new Promise((res) => {
      const step = (now) => {
        if (mv !== me) { res(); return; }
        const pg = page();
        if (!pg) { settle(); res(); return; }           // (the book gone from under it: a turn, another book, the study: as it will be, at once)
        me.t = clamp01(me.t + (lay ? 1 : -1.15) * Math.min(50, now - me.last) / 980); me.last = now;
        if (me.t === (lay ? 1 : 0)) { settle(); draw(); res(); return; }
        if (sheet.parent !== pg.root) pg.root.add(sheet);
        like(pg);
        pose(me.t, pg);
        draw();
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    });
  }
  // ---- what is pressed down: for each page that lies there a small picture, white where the sheet touches it
  const SCALE = 3, pool = [];
  function takePress(W, H) {
    const w = Math.max(1, Math.round(W / SCALE)), h = Math.max(1, Math.round(H / SCALE));
    const i = pool.findIndex((e) => e.c.width === w && e.c.height === h);
    if (i >= 0) return pool.splice(i, 1)[0];
    const [c, x] = canvas(w, h, 1), tex = texOf(c, { mip: false });
    tex.keep = true;
    return { c, x, tex, levels: new Map(), bare: true };
  }
  function givePress(e) {
    e.levels.clear(); wipe(e); pool.push(e);
    while (pool.length > 4) { const d = pool.shift(); d.tex.keep = false; d.tex.dispose(); }
  }
  function wipe(e) { e.x.globalAlpha = 1; e.x.filter = 'none'; e.x.fillStyle = '#000'; e.x.fillRect(0, 0, e.c.width, e.c.height); e.tex.needsUpdate = true; e.bare = true; }
  // (levels: sentence -> [how far down 0..1, where on the page: rectangles in the reader's px])
  function drawPress(e) {
    const { x, c } = e;
    x.globalAlpha = 1; x.filter = 'none'; x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
    x.filter = `blur(${(5 / SCALE).toFixed(2)}px)`; x.fillStyle = '#fff';
    e.bare = true;
    for (const [, l] of e.levels) {
      if (l.k <= 0) continue;
      e.bare = false;
      x.globalAlpha = l.k * l.k * (3 - 2 * l.k);
      for (const [rx, ry, rw, rh] of l.rects) { const m = Math.min(9, rh * .3); x.fillRect((rx - m) / SCALE, (ry - m * .55) / SCALE, (rw + 2 * m) / SCALE, (rh + 1.1 * m) / SCALE); }
    }
    e.tex.needsUpdate = true;
  }
  let pressRaf = 0, pressAt = null;
  // (want: sentence -> its rectangles; sc.press the page's own, made the first time anything is pressed on it)
  function press(sc, want) {
    if (!sc) return;
    if (!sc.press) {
      if (!want.size) return;
      sc.press = takePress(sc.W, sc.H); wipe(sc.press);
      sc.pressed.tisMask.value = sc.press.tex;
    }
    const e = sc.press;
    for (const [f, rects] of want) { const l = e.levels.get(f); if (l) { l.rects = rects; l.to = 1; } else e.levels.set(f, { k: 0, to: 1, rects }); }
    for (const [f, l] of e.levels) if (!want.has(f)) l.to = 0;
    pressAt = sc;
    if (pressRaf) return;
    let last = performance.now();
    const step = (now) => {
      pressRaf = 0;
      const s = pressAt, p = s?.press;
      if (!p || !page()) return;
      const dt = Math.min(50, now - last); last = now;
      let more = false;
      for (const [f, l] of p.levels) {
        l.k = l.to ? Math.min(1, l.k + dt / 130) : Math.max(0, l.k - dt / 190);
        if (!l.k && !l.to) p.levels.delete(f); else if (l.k !== l.to) more = true;
      }
      drawPress(p); draw();
      if (more) pressRaf = requestAnimationFrame(step);
    };
    pressRaf = requestAnimationFrame(step);
  }
  // (at once, not eased: the page laid out anew with something picked out on it)
  function pressNow(sc, want) {
    if (!sc?.press && !want.size) return;
    if (!sc.press) { sc.press = takePress(sc.W, sc.H); sc.pressed.tisMask.value = sc.press.tex; }
    sc.press.levels.clear();
    for (const [f, rects] of want) sc.press.levels.set(f, { k: 1, to: 1, rects });
    drawPress(sc.press);
  }
  const gone = (sc) => { if (sc?.press) { givePress(sc.press); sc.press = null; } if (sc && sheet && sheet.parent === sc.root) sheet.removeFromParent(); };
  return { TI, own, look, move, settle, press, pressNow, gone, blank, show: (t) => { look(true); if (!page()) return false; cancelAnimationFrame(raf); mv = { t }; sheetMade(); const pg = page(); if (sheet.parent !== pg.root) pg.root.add(sheet); like(pg); pose(t, pg); draw(); return true; },     // (for tests: as it is at t)
    inAir: () => !!sheet?.parent, pressed: () => (pressAt?.press ? [...pressAt.press.levels.values()].filter((l) => l.to && l.k > .9).length : 0),
    on: () => on, moving: () => !!mv, at: () => (mv ? mv.t : on ? 1 : 0) };
}
