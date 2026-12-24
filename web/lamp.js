// The lamp: a brass desk lamp standing on the table, back and to the left of the book (desklamp.js
// draws it in the scene), its bulb under an oval shade turned to where it is aimed. One light for all of it:
// the reader's pages and table, the 3D scene and the leaf as it turns are lit by the same sums (here
// in JS, and again in GLSL): a bulb in a reflector that sends it out in a cone, falling off with the
// square of the distance and with the slant it strikes at, and the room's own dim light; the book
// casts its shadow on the table away from it. In the reader it is a picture of that light, computed
// when something changes and laid over the window to multiply what lies beneath (#lamp, and the
// book's shadow in #bookShadow); the scene and the turning leaf work it out where each point is.
// It is aimed by dragging its spot (the knob): the shade turns after it; the lamp itself stands where
// it stands, never moved by the camera.
//
// Coordinates: the window's px, x right, y down, z up off the reader's pages (towards you).
//
// Kept apart from the reading settings (PREFS): those go with every picture the server takes,
// and moving the lamp would have had every picture taken again. The pictures of the pages for the
// 3D scene and the page turn are taken without it (face mode): they are lit where they are used.
const Lamp = (() => {
  const DEF = { on: false, x: 0.45, y: 0.38, size: 0.9, oval: 1.5, dark: 0.55, warm: 0.6, high: 0.9 };
  let L = { ...DEF, ...JSON.parse(localStorage.getItem('lamp') || '{}') };
  const save = () => localStorage.setItem('lamp', JSON.stringify(L));
  const face = /[?&]face=/.test(location.search);
  let el = null, box = null, knob = null;

  const LIT = ['book', 'deck', 'spread', 'mode-list'];    // (what lies on the desk under it: an open book, a sheet of a deck, two spreads side by side, a page and its translation as a list)
  const has = (k) => document.body.classList.contains(k);
  const on = () => !face && L.on && LIT.some(has);
  // (pages with no desk behind them, from edge to edge of the window)
  const flat = () => has('mode-list') || (has('spread') && !has('deck'));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

  // ------------------------------------------------------------------ the light
  // (a reflector's beam: full out to a third of its cone, fading out a little past it, and a little
  // light out every way, spilt about the shade; the brightest of it, where a lamp that near would burn
  // the page out, drawn back to full)
  const SPILL = 0.1;
  const BUILD = 1.85;                                   // the lamp's metalwork, against its first drawing
  const beam = (rho) => { const k = clamp((rho - 0.35) / 1.0, 0, 1); return 1 - k * k * (3 - 2 * k); };
  const knee = (e) => (e < 0.9 ? e : e > 1.1 ? 1 : e - (e - 0.9) * (e - 0.9) / 0.4);
  // the bulb's light on a point p of normal n, as a part of what it is at its aim on the page:
  // before the knee. R: { S, D, U, tu, tv, k }
  function rawAt(R, p, n) {
    const l = sub(R.S, p), r2 = dot(l, l), w = unit(l).map((v) => -v), c = dot(w, R.D);
    let b = 0;
    if (c > 0.05) { const V = cross(R.D, R.U); b = beam(Math.hypot(dot(w, R.U) / c / R.tu, dot(w, V) / c / R.tv)); }
    return (SPILL + (1 - SPILL) * b) * Math.max(0, -dot(n, w)) / r2 * (R.k ?? 1);
  }
  // (the same on the GPU, for the scene, desklamp.js and pagecurl.js. lampS: the bulb, w 1 when lit;
  // lampD the shade's axis, lampU across it; lampK: the cone's half-angles' tangents across and
  // along, what makes the light 1 at its aim, the room's light; lampR: the bulb's radius.
  // lampQuad: how much of the bulb a point cannot see past a rectangle, its corner o and sides a,
  // b: soft at its edges by as much as the bulb is wide, seen from there)
  const GLSL = `
uniform vec4 lampS;
uniform vec3 lampD, lampU;
uniform vec4 lampK;
uniform vec3 lampTint, roomTint;
uniform float lampR;
float lampAt(vec3 p, vec3 n) {
  vec3 l = lampS.xyz - p;
  float r2 = dot(l, l);
  vec3 w = -l * inversesqrt(r2);
  float c = dot(w, lampD), b = 0.0;
  if (c > 0.05) {
    vec3 v = cross(lampD, lampU);
    float k = clamp((length(vec2(dot(w, lampU) / lampK.x, dot(w, v) / lampK.y)) / c - 0.35) / 1.0, 0.0, 1.0);
    b = 1.0 - k * k * (3.0 - 2.0 * k);
  }
  float e = (0.1 + 0.9 * b) * max(0.0, -dot(n, w)) / r2 * lampK.z;
  return e < 0.9 ? e : e > 1.1 ? 1.0 : e - (e - 0.9) * (e - 0.9) / 0.4;
}
vec3 lampRoom() { return lampK.w * roomTint; }
vec3 lampLight(vec3 p, vec3 n, float seen) { return lampK.w * roomTint + (1.0 - lampK.w) * lampTint * lampAt(p, n) * seen; }
float lampQuad(vec3 p, vec3 o, vec3 a, vec3 b) {
  vec3 n = cross(a, b), d = lampS.xyz - p;
  float den = dot(n, d);
  if (abs(den) < 1e-4) return 0.0;
  float t = dot(n, o - p) / den;
  if (t <= 0.002 || t >= 0.98) return 0.0;
  vec3 h = p + d * t - o;
  float la = length(a), lb = length(b);
  float u = dot(h, a) / la, v = dot(h, b) / lb, s = max(lampR * t, 0.75);
  return smoothstep(-s, s, u) * smoothstep(-s, s, la - u) * smoothstep(-s, s, v) * smoothstep(-s, s, lb - v);
}
// the table where the book may stand between it and the bulb: as much darker as the bulb is hidden
// (seen: 0..1), by the same part of its brightness as in the reader (#bookShadow's picture of it)
vec3 lampTable(vec3 p, float seen) {
  vec3 m = lampLight(p, vec3(0.0, 0.0, 1.0), 1.0);
  float al = (1.0 - seen) * (1.0 - dot(lampRoom(), vec3(0.299, 0.587, 0.114)) / max(dot(m, vec3(0.299, 0.587, 0.114)), 1e-3));
  return m * (1.0 - al);
}`;

  // ------------------------------------------------------------------ where it stands
  let memo = null;
  // where in the window it is aimed at [x, y, k]: a place on the desk, set with the drawer shut. The desk moved aside for the drawer (deskplan.js, shut),
  // the light goes with it, and as much smaller (k) as it is
  function aimed() {
    const d = typeof S !== 'undefined' && S.desk, q = d?.shut, x = L.x * innerWidth, y = L.y * innerHeight;
    if (!q) return [x, y, 1];
    const k = d.s / q.s;
    return [d.spine + (x - q.spine) * k, d.cy + (y - q.cy) * k, k];
  }
  // the same the other way: the window's px as L has it
  function aimFrom(x, y) {
    const d = typeof S !== 'undefined' && S.desk, q = d?.shut, k = q ? d.s / q.s : 1;
    return q ? [q.spine + (x - d.spine) / k, q.cy + (y - d.cy) / k] : [x, y];
  }
  // the lamp as it stands now: its bulb S, its shade's axis D (and across it U), its cone, its aim
  // A on the page, its shade (for desklamp.js)
  // (as the reader sees it: its px. The bulb is a thing of the desk, where the study has it; the aim
  // and the pool are on the reader's pages. book.js, readerView: how the reader looks at the desk)
  function rig() {
    const view = window.BookAnim?.readerView?.() || null;
    const W = innerWidth, H = innerHeight, aim = aimed();
    const key = [W, H, ...aim, L.size, L.oval, L.high, view ? [view.m.toFixed(4), view.x.toFixed(1), view.y.toFixed(1)] : ''].join();
    if (memo?.key === key) return memo;
    const u = H / 950 * aim[2], A = [aim[0], aim[1], 0];
    // one place on the desk, behind and to the left of where one reads, its shade clear of the
    // window as the reader shows it, its foot in sight from the study: whatever the camera does, it
    // stays there; aiming it (the knob) only turns its shade. (A library lamp, its bulb about a foot
    // over the desk)
    const onDesk = [-0.6 * H, -0.08 * H, (L.high + 0.32) * H];
    const S = view ? [view.x + view.m * (onDesk[0] - W / 2), view.y + view.m * (onDesk[1] - H / 2), view.zt + view.m * (onDesk[2] - (view.base ?? view.zt))] : onDesk;
    const R = turned(S, A, W * aim[2], H * aim[2]);
    memo = { ...R, A, key, u, size: 110 * u, high: L.high, view };
    return memo;
  }
  // the same as it stands on the desk (the scene's px): where the bulb is whatever the book, its light
  // on the pages as the reader has it
  function worldRig() {
    const R = rig(), v = R.view;
    if (!v) return R;
    const to = (p) => [innerWidth / 2 + (p[0] - v.x) / v.m, innerHeight / 2 + (p[1] - v.y) / v.m, (v.base ?? v.zt) + (p[2] - v.zt) / v.m];
    return { ...R, S: to(R.S), A: to(R.A), k: R.k / (v.m * v.m), size: R.size / v.m };
  }
  // the shade turned so that its light lies about its aim: a little past it, as the light falls off
  // with distance and slant, it would otherwise lie brightest well on the lamp's side
  function turned(S, A, W, H) {
    const dA = Math.hypot(...sub(A, S)), cosA = S[2] / dA, r = L.size * 0.5 * Math.hypot(W, H);
    // (the pool on the page `oval` times as wide as tall: the cone itself about round, as it falls aslant)
    const tu = clamp(r / Math.sqrt(L.oval) / dA, 0.12, 2), tv = clamp(r * Math.sqrt(L.oval) * cosA / dA, 0.12, 2);
    const fx = A[0] - S[0], fy = A[1] - S[1], fl = Math.hypot(fx, fy) || 1, out = [fx / fl, fy / fl];
    const frame = (s) => {
      const D = unit(sub([A[0] + s * out[0], A[1] + s * out[1], 0], S));
      return { S, D, U: unit([-D[1], D[0], 0]), tu, tv, size: 0 };
    };
    const rhoA = (R) => { const w = unit(sub(A, S)), c = dot(w, R.D), V = cross(R.D, R.U); return c <= 0.05 ? 9 : Math.hypot(dot(w, R.U) / c / tu, dot(w, V) / c / tv); };
    let lo = 0, hi = 1200 * (H / 950);
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (rhoA(frame(m)) < 0.55) lo = m; else hi = m; }
    // (as bright half a pool nearer the lamp than the aim as half a pool beyond it)
    const max = lo, d = 0.45 * r;
    const g = (s) => { const R = frame(s); return rawAt(R, [A[0] + d * out[0], A[1] + d * out[1], 0], [0, 0, 1]) - rawAt(R, [A[0] - d * out[0], A[1] - d * out[1], 0], [0, 0, 1]); };
    lo = 0; hi = max;
    if (g(0) < 0 && g(max) > 0) for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (g(m) < 0) lo = m; else hi = m; }
    else if (g(max) <= 0) lo = max;
    const R = frame(lo);
    R.k = 1 / Math.max(1e-12, rawAt(R, A, [0, 0, 1]));
    return R;
  }
  // the shade, about the bulb: its opening ahead of it along the axis, its back behind; across and
  // along, as the cone is shaped (a little: a shade is not drawn to a ribbon)
  function shadeOf(R, u) {
    const asp = clamp(Math.sqrt(R.tu / R.tv), 0.84, 1.2), big = clamp(Math.sqrt(Math.sqrt(R.tu * R.tv) / 0.6), 0.9, 1.12), k = BUILD * u;
    return { open: 62 * k, back: 78 * k, ru: 128 * k * asp * big, rv: 128 * k / asp * big };
  }
  // the numbers of the light now (GLSL's uniforms, by name): over the reader, and on the desk
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const vals = () => valsOf(rig()), worldVals = () => valsOf(worldRig());
  function valsOf(R) {
    return {
      lampS: [...R.S, on() ? 1 : 0], lampD: R.D, lampU: R.U, lampK: [R.tu, R.tv, R.k, 1 - L.dark],
      lampTint: mix([1, 1, 1], [1, 0.86, 0.66], L.warm), roomTint: mix([1, 1, 1], [0.88, 0.94, 1], L.warm),
      lampR: R.size,
    };
  }
  // the light on a point (JS: the book's shadow below; and tests)
  function light(p, n = [0, 0, 1], seen = 1, v = vals()) {
    const R = { S: v.lampS.slice(0, 3), D: v.lampD, U: v.lampU, tu: v.lampK[0], tv: v.lampK[1], k: v.lampK[2] };
    const e = knee(rawAt(R, p, n)) * seen, a = v.lampK[3];
    return v.roomTint.map((t, i) => a * t + (1 - a) * v.lampTint[i] * e);
  }

  // ------------------------------------------------------------------ on the reader
  // #lamp: the light on the window (taken as the reader's picture lies, flat at its pages), laid
  // over it to multiply (its box #lampBox). Drawn at a pixel a CSS px: it is smooth, its dithering
  // fine enough
  const FS = {
    light: `precision highp float;
uniform vec2 view;
uniform vec4 uBook, uMark;
uniform float uMarkA;
${GLSL}
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec3 p = vec3(gl_FragCoord.x, view.y - gl_FragCoord.y, 0.0);
  // (the desk behind the reader is lit in its own scene: this on the book and its bookmark only)
  float on = 1.0;
  if (uBook.z > uBook.x) {
    vec2 d = max(uBook.xy - p.xy, p.xy - uBook.zw), q = p.xy - uMark.xy;
    float c = cos(uMarkA), s = sin(uMarkA);
    vec2 e = abs(vec2(c * q.x + s * q.y, c * q.y - s * q.x)) - uMark.zw;
    on = clamp(0.5 - min(max(d.x, d.y), max(e.x, e.y)), 0.0, 1.0);
    if (on <= 0.0) { gl_FragColor = vec4(1.0); return; }
  }
  vec3 m = mix(vec3(1.0), lampLight(p, vec3(0.0, 0.0, 1.0), 1.0), on);
  gl_FragColor = vec4(m + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);   // (dithered: 8 bits band in the dark)
}`,
    // (the book's shadow, a piece of the table: black as much as lampTable darkens it there. area:
    // the window's corner of the piece, and its px per pixel drawn; high: the piece's pixels up)
    cast: `precision highp float;
uniform vec4 area;
uniform float high, zt;
uniform vec3 q0o, q0a, q0b, q1o, q1a, q1b;
${GLSL}
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 w = area.xy + vec2(gl_FragCoord.x, high - gl_FragCoord.y) * area.zw;
  vec3 pt = vec3(w, zt);
  float hid = max(lampQuad(pt, q0o, q0a, q0b), lampQuad(pt, q1o, q1a, q1b));
  vec3 m = lampLight(vec3(w, 0.0), vec3(0.0, 0.0, 1.0), 1.0), luma = vec3(0.299, 0.587, 0.114);
  float al = hid * (1.0 - dot(lampRoom(), luma) / max(dot(m, luma), 1e-3));
  al = clamp(al + (hash(gl_FragCoord.xy) - 0.5) / 255.0 * step(0.002, al), 0.0, 1.0);
  gl_FragColor = vec4(0.0, 0.0, 0.0, al);
}`,
  };
  let gl = null, progs = null, painted = '';
  function glInit() {
    gl = el.getContext('webgl', { antialias: false, depth: false, powerPreference: 'low-power' });
    if (!gl) return false;
    const vs = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }';
    progs = {};
    for (const [name, fs] of Object.entries(FS)) {
      const p = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const sh = gl.createShader(t); gl.shaderSource(sh, src); gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { console.warn('lamp:', gl.getShaderInfoLog(sh)); gl = null; return false; }
        gl.attachShader(p, sh);
      }
      gl.bindAttribLocation(p, 0, 'a');
      gl.linkProgram(p);
      const loc = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(p, i); loc[u.name] = gl.getUniformLocation(p, u.name); }
      progs[name] = { p, loc };
    }
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    return true;
  }
  // over pages from edge to edge of the window: hung higher and further back, its pool half as wide again, so that the outer ones are not left in the dark.
  // By day the room is light of itself: it takes little away (there is no desk drawn there to have the hour's own light)
  function flatVals() {
    const W = innerWidth, H = innerHeight, R = turned([0.18 * W, -0.45 * H, (L.high + 0.95) * H], [0.5 * W, L.y * H + 0.06 * H, 0], W * 1.55, H * 1.55);
    const v = valsOf({ ...R, size: 110 * H / 950 }), t = clamp((0.85 - (window.BookAnim?.hour?.() ?? 0)) / 0.6, 0, 1);   // (hour: 1 day, .5 dusk, 0 night)
    v.lampK[3] = 1 - L.dark * (0.3 + 0.6 * t * t * (3 - 2 * t));
    return v;
  }
  const seen = () => (!on() ? null : flat() ? flatVals() : vals());
  function setUniforms(g, l, v) {
    for (const [k, x] of Object.entries(v)) {
      if (!l[k]) continue;
      if (typeof x === 'number') g.uniform1f(l[k], x);
      else g[`uniform${x.length}f`](l[k], ...x);
    }
  }
  function draw(name, w, h, u) {
    const P = progs[name];
    gl.useProgram(P.p); gl.viewport(0, 0, w, h);
    setUniforms(gl, P.loc, u);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function ready() {
    if (!gl && !glInit()) return false;
    if (el.width !== innerWidth || el.height !== innerHeight) { el.width = innerWidth; el.height = innerHeight; painted = ''; }
    return true;
  }
  // where its light is laid, with the desk drawn behind the reader: the book and the bookmark
  function onBook() {
    const none = { uBook: [0, 0, 0, 0], uMark: [0, 0, -1, -1], uMarkA: 0 };
    if (!document.documentElement.dataset.desk) return none;
    const c = document.getElementById('bookCase'), sh = document.getElementById('bookShadow');
    const book = c && !c.hidden ? c : sh;
    if (!book || book.hidden) return none;
    const r = Zoom.rect(book), m = document.getElementById('bookMark');
    const out = { ...none, uBook: [r.left, r.top, r.right, r.bottom] };
    if (m && !m.hidden) {
      const q = Zoom.rect(m);
      out.uMark = [(q.left + q.right) / 2, (q.top + q.bottom) / 2, m.offsetWidth / 2, m.offsetHeight / 2];
      out.uMarkA = +(/rotate\(([-\d.]+)rad\)/.exec(m.style.transform)?.[1] || 0);
    }
    return out;
  }
  function paintLight(v, force) {
    if (!ready()) { el.hidden = box.hidden = true; return; }
    const on_ = onBook(), key = JSON.stringify([v, on_]);
    if (key === painted && !force) return;
    draw('light', el.width, el.height, { ...v, ...on_, view: [el.width, el.height] });
    painted = key;
  }
  // the book's own shadow on the table, away from the bulb (book.js: lampLook, the book's two sides
  // as rectangles): a canvas in #bookShadow, under the book, so that it goes with it (the drawer).
  // Drawn on #lamp's canvas and taken off it, which is then drawn again, all before a frame shows
  function paintCast(v) {
    const sh = document.getElementById('bookShadow');
    let c = sh?.querySelector(':scope > canvas.lampcast');
    const g = v && sh && !sh.hidden && window.BookAnim?.lampLook?.();
    if (!g || !ready()) { c?.remove(); return; }
    const S = v.lampS, box = [g.rect[0], g.rect[1], g.rect[2], g.rect[3]];
    for (const q of g.quads) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const p = add(add(q.o, q.a, i), q.b, j), k = (S[2] - g.zt) / Math.max(1, S[2] - p[2]);
      const x = S[0] + (p[0] - S[0]) * k, y = S[1] + (p[1] - S[1]) * k;
      box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
    }
    // (kept inside the window's main part: sticking out of it, the page would scroll to it)
    const m = Zoom.rect(document.getElementById('main')), pad = 24;
    const x0 = Math.floor(Math.max(m.left, 0, box[0] - pad)), y0 = Math.floor(Math.max(m.top, 0, box[1] - pad));
    const x1 = Math.ceil(Math.min(m.right, innerWidth, box[2] + pad)), y1 = Math.ceil(Math.min(m.bottom, innerHeight, box[3] + pad));
    if (x1 - x0 < 2 || y1 - y0 < 2) { c?.remove(); return; }
    const r = Zoom.rect(sh);
    const key = JSON.stringify([x0, y0, x1, y1, v, g.quads, g.zt]);
    if (!c) { c = document.createElement('canvas'); c.className = 'lampcast'; sh.append(c); }
    Object.assign(c.style, { left: `${x0 - r.left}px`, top: `${y0 - r.top}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` });
    if (c.dataset.key === key) return;
    c.dataset.key = key;
    const step = 2, cw = Math.ceil((x1 - x0) / step), ch = Math.ceil((y1 - y0) / step);
    c.width = cw; c.height = ch;
    const Q = (i) => { const q = g.quads[i] || { o: [0, 0, 0], a: [0, 0, 0], b: [0, 0, 0] }; return { [`q${i}o`]: q.o, [`q${i}a`]: q.a, [`q${i}b`]: q.b }; };
    draw('cast', cw, ch, { ...v, ...Q(0), ...Q(1), zt: g.zt, high: ch, area: [x0, y0, (x1 - x0) / cw, (y1 - y0) / ch] });
    c.getContext('2d').drawImage(el, 0, el.height - ch, cw, ch, 0, 0, cw, ch);
    paintLight(v, true);
  }

  function paint() {
    if (!el) return;
    const lit = on();
    el.hidden = box.hidden = !lit;
    document.getElementById('lampBtn')?.classList.toggle('on', L.on);
    const [ax, ay] = aimed();
    knob.style.left = `${ax / innerWidth * 100}%`; knob.style.top = `${ay / innerHeight * 100}%`;
    const v = seen();
    if (v) paintLight(v);
    paintCast(v);
  }
  // (the reader has laid its pages out anew: app.js, bookShadow)
  const placed = () => { if (!el) return; const v = seen(); if (v) paintLight(v); paintCast(v); };
  // (changed: what shows it made anew, the scene's lamp too)
  const changed = () => { save(); paint(); document.dispatchEvent(new Event('lampchange')); };

  function ui() {
    const $ = (id) => document.getElementById(id);
    const pop = $('lampPop'), btn = $('lampBtn');
    if (!pop || !btn) return;
    const pct = (v) => `${Math.round(v * 100)}%`;
    const fmt = { lampDark: pct, lampSize: (v) => `${v.toFixed(2)}×`, lampOval: (v) => v.toFixed(2), lampWarm: pct, lampHigh: (v) => `${v.toFixed(2)}×` };
    const keys = { lampDark: 'dark', lampSize: 'size', lampOval: 'oval', lampWarm: 'warm', lampHigh: 'high' };
    const show = () => {
      $('lampOn').checked = L.on;
      for (const [id, k] of Object.entries(keys)) if ($(id)) { $(id).value = L[k]; $(id + 'V').textContent = fmt[id](L[k]); }
    };
    const adjusting = (a) => document.body.classList.toggle('lamp-adjust', a);
    btn.onclick = (e) => {
      e.stopPropagation();
      pop.hidden = !pop.hidden;
      if (!pop.hidden && !L.on) { L.on = true; changed(); }   // opening it is wanting the lamp
      show(); adjusting(!pop.hidden);
    };
    pop.onclick = (e) => e.stopPropagation();
    document.addEventListener('click', () => { pop.hidden = true; adjusting(false); });
    $('lampOn').onchange = (e) => { L.on = e.target.checked; changed(); };
    for (const [id, k] of Object.entries(keys)) if ($(id)) $(id).oninput = (e) => { L[k] = +e.target.value; show(); changed(); };
    $('lampReset').onclick = () => { L = { ...DEF, on: L.on }; show(); changed(); };
    show();
  }

  // the lamp's aim: drag it to turn the shade; a double click puts it back
  function drag() {
    knob.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      knob.setPointerCapture(e.pointerId);
      let next = null, raf = 0;
      const move = (ev) => {
        const [x, y] = aimFrom(ev.clientX, ev.clientY);
        next = [clamp(x / innerWidth, -0.2, 1.2), clamp(y / innerHeight, -0.2, 1.2)];
        // (at most once a frame, however fast the pointer reports)
        raf ||= requestAnimationFrame(() => { raf = 0; [L.x, L.y] = next; paint(); });
      };
      const up = () => { knob.removeEventListener('pointermove', move); changed(); };
      knob.addEventListener('pointermove', move);
      knob.addEventListener('pointerup', up, { once: true });
    });
    knob.addEventListener('click', (e) => e.stopPropagation());
    knob.addEventListener('dblclick', (e) => { e.stopPropagation(); L.x = DEF.x; L.y = DEF.y; changed(); });
  }

  function init() {
    if (face) return;
    el = document.createElement('canvas'); el.id = 'lamp'; el.hidden = true;
    // (in a box that does the multiplying: style.css, view transitions. Unlit, not there at all:
    // a blending box with nothing in it still had the page under it drawn through a layer of its
    // own, its type a hair off the 3D scene's)
    box = document.createElement('div'); box.id = 'lampBox'; box.hidden = true; box.append(el);
    el.addEventListener('webglcontextlost', (e) => e.preventDefault());
    el.addEventListener('webglcontextrestored', () => { gl = null; painted = ''; paint(); });
    knob = document.createElement('div'); knob.id = 'lampKnob'; knob.title = '拖动调整灯光方向 · 双击复位';
    document.body.append(box, knob);
    ui(); drag(); paint();
    addEventListener('resize', () => { paint(); document.dispatchEvent(new Event('lampchange')); });
    // book mode comes and goes with the layout: the lamp with it
    let was = on();
    new MutationObserver(() => { if (on() !== was) { was = on(); paint(); document.dispatchEvent(new Event('lampchange')); } })
      .observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  const set = (patch = {}) => { Object.assign(L, patch); memo = null; changed(); const cb = document.getElementById('lampOn'); if (cb) cb.checked = !!L.on; };
  const get = () => ({ ...L });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  return { on, rig, worldRig, vals, worldVals, light, shade: () => shadeOf(rig(), rig().u), placed, GLSL, setUniforms, BUILD, set, get };
})();
window.Lamp = Lamp;
