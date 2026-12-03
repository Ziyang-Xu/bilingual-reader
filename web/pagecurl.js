// Page turns.
//   turn(): a single page or a spread (not the book): curled off the way turn.js / StPageFlip draw
//     it, the corner pulled along an arc, the fold the perpendicular bisector of corner→pull point,
//     the part past it clipped away and mirrored as the back, gradients along the fold for shading.
//   book(): the open book. The leaf bends round a cylinder in WebGL, painted with pictures of its
//     faces (faces.py); without them yet, it turns whole about the spine (bookFrames).
'use strict';

const PageCurl = (() => {
  const DUR = 620, BOOK_DUR = 760;

  // clip the convex polygon `poly` to the half-plane dot(X - M, n) <= 0 (keep = -1) or >= 0 (keep = 1)
  function clip(poly, M, n, keep) {
    const out = [], side = (p) => keep * ((p[0] - M[0]) * n[0] + (p[1] - M[1]) * n[1]);
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], sa = side(a), sb = side(b);
      if (sa >= 0) out.push(a);
      if ((sa >= 0) !== (sb >= 0)) { const t = sa / (sa - sb); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
    }
    return out;
  }
  const poly = (pts) => (pts.length < 3 ? 'polygon(0 0, 0 0, 0 0)' : `polygon(${pts.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`);

  // linear-gradient along n whose stops are distances (px) from the fold line, on an element w×h
  function grad(w, h, M, n, stops) {
    const a = Math.atan2(n[0], -n[1]) * 180 / Math.PI;
    const L = Math.abs(w * n[0]) + Math.abs(h * n[1]);
    const s0 = (M[0] - w / 2) * n[0] + (M[1] - h / 2) * n[1] + L / 2;
    return `linear-gradient(${a.toFixed(2)}deg, ${stops.map(([c, d]) => `${c} ${(s0 + d).toFixed(1)}px`).join(', ')})`;
  }

  const ease = (t) => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

  // turn `leaf` (an element inside the absolutely placed `row`); dir > 0 forwards (right→left)
  // Every frame changes transforms only (and the leaf's clip, a mask over parts on layers of their
  // own): the GPU composites the curl and nothing is painted again while it runs. The flap is
  // cut by a wrapper turned along the fold (overflow: hidden) whose content is turned back,
  // then mirrored across the fold; its shading and the shadow beneath are gradients drawn once
  // that move with the fold.
  // reverse: the same turn played backwards: `leaf` (the page coming back) is laid down again from
  // over the spine, covering what lies beneath it. Returns finish(): ends it at once.
  // opts.host / opts.pos: draw the curl in another element, at the leaf's place in it (an open book:
  // the leaf turns over onto the facing page, out of its own pane). opts.back: an element that is the
  // back of the leaf (the facing page to come), moved onto the back, mirrored as paper's back is.
  function turn(row, leaf, dir, done, reverse = false, opts = {}) {
    const w = leaf.offsetWidth, h = leaf.offsetHeight, rect = [[0, 0], [w, 0], [w, h], [0, h]];
    const fwd = dir > 0;
    const C = fwd ? [w, h] : [0, h];            // the corner that is pulled
    const S = fwd ? [0, h] : [w, h];            // the spine at the bottom: the corner stays within w of it
    const lift = h * .12, D = 3 * Math.hypot(w, h);
    const el = (cls, parent) => { const d = document.createElement('div'); d.className = cls; parent.append(d); return d; };

    const box = el('curl', opts.host || row);
    const [bx, by] = opts.pos || [leaf.offsetLeft, leaf.offsetTop];
    Object.assign(box.style, { left: `${bx}px`, top: `${by}px`, width: `${w}px`, height: `${h}px` });
    const clipBox = el('curl-clip', box);                        // the page's own rectangle
    const under = el('curl-under', clipBox);                     // shadow on the page beneath
    Object.assign(under.style, { width: `${D}px`, height: '150px' });
    const refl = el('curl-refl', box);                           // mirror across the fold
    const wrap = el('curl-wrap', refl);                          // the half-plane past the fold
    Object.assign(wrap.style, { width: `${D}px`, height: `${D}px` });
    const back = el('curl-back', wrap);                          // the leaf's back, held in place
    Object.assign(back.style, { width: `${w}px`, height: `${h}px` });
    const sheen = el('curl-sheen', wrap);                        // shading across the fold
    Object.assign(sheen.style, { width: `${D}px`, height: `${Math.max(w, h)}px` });
    // the back of the leaf is the same sheet seen from behind: its parchment, mirrored by the fold
    const parch = leaf.querySelector('.parch');
    if (opts.back) {
      // a point x of the leaf turns over the spine to w - x of the facing page: its back shows that page flipped
      try { back.moveBefore(opts.back, null); } catch { back.append(opts.back); }
      Object.assign(opts.back.style, { position: 'absolute', left: '0', top: '0', margin: '0', transformOrigin: '0 0',
        transform: `matrix(-1,0,0,1,${w},0)` });
    } else if (parch) back.style.setProperty('--leaf-back', `url(${parch.toDataURL()}) 0 0 / 100% 100%, #e9d8b0`);

    const m = (a, b, c, d, e, f) => `matrix(${a.toFixed(5)},${b.toFixed(5)},${c.toFixed(5)},${d.toFixed(5)},${e.toFixed(2)},${f.toFixed(2)})`;
    const t0 = performance.now();
    function frame(now) {
      const t = Math.min(1, (now - t0) / DUR), e = ease(reverse ? 1 - t : t);
      // pull point: across to the other side of the spine, lifted along an arc
      let P = [C[0] + (fwd ? -1 : 1) * 2 * w * e, h - lift * Math.sin(Math.PI * e) - 1e-3];
      const dx = P[0] - S[0], dy = P[1] - S[1], dl = Math.hypot(dx, dy);
      if (dl > w) P = [S[0] + dx * w / dl, S[1] + dy * w / dl];        // the leaf can't tear from the spine
      const T = [S[0], 0], diag = Math.hypot(w, h), tx = P[0] - T[0], ty = P[1] - T[1], tl = Math.hypot(tx, ty);
      if (tl > diag) P = [T[0] + tx * diag / tl, T[1] + ty * diag / tl];  // nor at its top (the leaf stays in the book)
      const M = [(C[0] + P[0]) / 2, (C[1] + P[1]) / 2];
      let n = [C[0] - P[0], C[1] - P[1]]; const nl = Math.hypot(n[0], n[1]) || 1; n = [n[0] / nl, n[1] / nl];
      const tg = [-n[1], n[0]];                                         // along the fold
      const k = Math.min(1, nl / (w * .5));                             // how far the fold has opened
      const o = [M[0] - tg[0] * D / 2, M[1] - tg[1] * D / 2];           // fold frame: x along it, y toward C

      leaf.style.clipPath = poly(clip(rect, M, n, -1));
      under.style.transform = m(tg[0], tg[1], n[0] * (.4 + .6 * k), n[1] * (.4 + .6 * k), o[0], o[1]);
      wrap.style.transform = m(tg[0], tg[1], n[0], n[1], o[0], o[1]);
      back.style.transform = m(tg[0], n[0], tg[1], n[1], -(tg[0] * o[0] + tg[1] * o[1]), -(n[0] * o[0] + n[1] * o[1]));
      sheen.style.transform = `scaleY(${(.5 + .5 * k).toFixed(3)})`;
      const a = 1 - 2 * n[0] * n[0], b = -2 * n[0] * n[1], d = 1 - 2 * n[1] * n[1], r = 2 * (M[0] * n[0] + M[1] * n[1]);
      refl.style.transform = m(a, b, b, d, r * n[0], r * n[1]);
      if (over) return;
      if (t < 1) requestAnimationFrame(frame);
      else if (reverse || opts.host) finish();
      else { box.classList.add('end'); setTimeout(done, 160); }
    }
    let over = false;
    function finish() {
      if (over) return;
      over = true;
      if (opts.host) { done(); box.remove(); return; }      // (done first: it takes the back page home)
      if (reverse) { box.remove(); leaf.style.clipPath = ''; }
      done();
    }
    // the first frame's geometry now, before anything of the curl is drawn: left untransformed for
    // a frame, the leaf's back lay square over the page and hid it (a blank sheet flashed)
    frame(t0);
    return finish;
  }

  // The open book: a leaf is bound at the spine, so it turns about it, as a door on its hinge: it
  // rises off its page towards you, stands on edge over the spine, and comes down on the other side.
  // dir > 0: `leaf` is the right page, `back` (the leaf's other side, the next original) the left
  // one; dir < 0 mirrored. Each is drawn where it lies, turned in 3D about its spine edge, in
  // perspective seen from in front of the spine: the leaf grows a little as it rises towards you.
  // Up to 90° the leaf shows; past it, its back. Each darkens as it tilts from the light (Lambert).
  // The whole turn is worked out beforehand (bookFrames: it depends only on the page's size and the
  // direction, so it is reckoned once, when a page is opened) and handed to the browser as keyframes
  // (Web Animations): it plays them on its own, no script runs while the page turns.
  const FRAMES = new Map(), STEPS = 48, SHADE = .2;
  // a page is lifted slowly, swings over quickly, and settles slowly
  const swing = (t) => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2) * .85 + t * .15;
  // flat: no perspective (an EPUB page is a frame, which Chrome draws again every frame in perspective)
  function bookFrames(w, h, dir, flat = false) {
    const key = `${Math.round(w)}x${Math.round(h)}:${dir > 0 ? 1 : -1}${flat ? 'f' : ''}`;
    if (FRAMES.has(key)) return FRAMES.get(key);
    const P = Math.round(h * 4), s = dir > 0 ? -1 : 1;              // the eye: four page heights away
    const persp = flat ? '' : `perspective(${P}px) `;
    const leafK = [], backK = [], leafS = [], backS = [];
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS, th = 180 * swing(t);                       // the leaf's angle off its page
      const a = Math.min(th, 90), b = Math.min(180 - th, 90);         // each side's tilt, held on edge past 90
      leafK.push({ offset: t, transform: `${persp}rotateY(${(s * a).toFixed(3)}deg)` });
      backK.push({ offset: t, transform: `${persp}rotateY(${(-s * b).toFixed(3)}deg)` });
      leafS.push({ offset: t, opacity: (SHADE * (1 - Math.cos(a * Math.PI / 180))).toFixed(4) });
      backS.push({ offset: t, opacity: (SHADE * (1 - Math.cos(b * Math.PI / 180))).toFixed(4) });
    }
    const out = { leafK, backK, leafS, backS };
    FRAMES.set(key, out);
    return out;
  }

  // ---------------------------------------------------------------- the leaf in WebGL
  // A sheet of paper turned by its corner: the part past a line bends round a cylinder lying on
  // the page and comes back flat on top of it, face down (iBooks' curl). The line starts at the
  // bottom outer corner, slanted so that the corner lifts first, and sweeps to the spine while it
  // straightens; the cylinder shrinks to nothing as the leaf lies down, so it comes down exactly
  // on the page opposite. The leaf is a fine mesh bent in the vertex shader, painted with pictures
  // of its two faces (faces.py), lit by its bend (a sheen where it rises, shade where it turns
  // away), the print of its other side showing faintly through where it is in the air, and a soft
  // shadow on the page it uncovers.
  const GLDUR = 950, NX = 72, NY = 96, FADE = 180;
  const VS = `
attribute vec2 a;
uniform vec2 size, origin, view, eye;
uniform vec3 fold;
uniform float side, dist, zmax, lampOn;
uniform vec3 lamp;
varying vec2 vF, vB;
varying float vSF, vSB, vT;
const float PI = 3.14159265;
const vec3 L0 = vec3(-0.30, -0.40, 0.866);
void main() {
  vec2 p = a * size;
  vec2 n = vec2(cos(fold.y), sin(fold.y));
  float R = fold.z, u = dot(p - vec2(fold.x, size.y), n), th = 0.0;
  vec3 q = vec3(p, 0.0);
  if (u > 0.0) {
    if (R < 0.05) { th = PI; q = vec3(p - 2.0 * u * n, 0.05); }
    else if (u < PI * R) { th = u / R; q = vec3(p - u * n + R * sin(th) * n, R * (1.0 - cos(th))); }
    else { th = PI; q = vec3(p - u * n - (u - PI * R) * n, 2.0 * R); }
  }
  vec3 N = vec3(-sin(th) * n, cos(th));
  // the light: the lamp where it stands (lamp.js), seen from this point of the leaf, in the leaf's
  // own frame (mirrored with it); without a lamp, a light from above left as before
  vec2 W = origin + vec2(side * q.x, q.y);
  vec3 Lw = normalize(vec3(lamp.xy - W, lamp.z - q.z));
  vec3 L = lampOn > 0.5 ? vec3(side * Lw.x, Lw.y, Lw.z) : L0;
  // a point lying flat is lit as flat from either side: a triangle across a roll thinner than the
  // mesh (the last frames) joins a flat point to a turned-over one, and lit from -1 to 1 it drew a
  // dark line by the spine that moved from frame to frame
  // and a roll thinner than the mesh is not lit at all: a point of the mesh that fell in it took
  // the shade of its dark side and smeared it over the cells round it, there one frame, gone the next
  float lit = smoothstep(0.6, 2.0, R / (size.x / ${NX}.0));
  vSF = th > PI - 0.001 ? 1.0 : mix(1.0, dot(N, L) / L.z, lit);
  vSB = th < 0.001 ? 1.0 : mix(1.0, dot(-N, L) / L.z, lit);
  vT = th;
  vF = vec2(side > 0.0 ? a.x : 1.0 - a.x, a.y);
  vB = vec2(side > 0.0 ? 1.0 - a.x : a.x, a.y);
  vec2 X = origin + vec2(side * q.x, q.y);
  float w = (dist - q.z) / dist;
  vec2 s = eye + (X - eye) / w;
  gl_Position = vec4((s.x / view.x * 2.0 - 1.0) * w, (1.0 - s.y / view.y * 2.0) * w, -q.z / zmax * w, w);
}`;
  const FS = `
precision highp float;
uniform sampler2D tF, tB;
varying vec2 vF, vB;
varying float vSF, vSB, vT;
void main() {
  vec4 c;
  if (gl_FrontFacing) {
    c = texture2D(tF, vF);
    c.rgb *= clamp(vSF, 0.3, 1.12);
  } else {
    c = texture2D(tB, vB);
    vec4 f = texture2D(tF, vF);
    c.rgb = mix(c.rgb, c.rgb * f.rgb, 0.18 * sin(vT));
    c.rgb *= clamp(vSB, 0.3, 1.12);
  }
  gl_FragColor = vec4(min(c.rgb, vec3(c.a)), c.a);
}`;
  // the shadow the lifted leaf casts: the leaf again, a margin wider, laid flat on the page, a
  // little away from the light, dark only where the leaf is off the page and soft round its edges
  // (wider the higher it is); drawn once a pixel (stencil), on what lies at the bottom
  const CVS = `
attribute vec2 a;
uniform vec2 size, origin, view;
uniform vec3 fold;
uniform float side, zmax, margin, lampOn;
uniform vec3 lamp;
varying float vA;
const float PI = 3.14159265;
void main() {
  vec2 p = mix(vec2(-margin), size + margin, a);
  vec2 n = vec2(cos(fold.y), sin(fold.y));
  float R = fold.z, u = dot(p - vec2(fold.x, size.y), n);
  vec3 q = vec3(p, 0.0);
  if (u > 0.0) {
    if (R < 0.05) q = vec3(p - 2.0 * u * n, 0.0);
    else if (u < PI * R) q = vec3(p - u * n + R * sin(u / R) * n, R * (1.0 - cos(u / R)));
    else q = vec3(p - u * n - (u - PI * R) * n, 2.0 * R);
  }
  float out_ = max(max(-p.x, p.x - size.x), max(-p.y, p.y - size.y));
  float soft = 2.0 + q.z * 0.55;
  vA = smoothstep(0.0, max(R * 0.7, 6.0), q.z) * (1.0 - smoothstep(-soft * 0.6, soft, out_));
  // cast away from the light: from the lamp, the further the higher the leaf (its height over
  // the lamp's, along the line from the lamp's foot); without one, down right as before
  vec2 W = origin + vec2(side * q.x, q.y);
  vec2 away = (W - lamp.xy) / max(lamp.z - q.z, 1.0);
  vec2 s = q.xy + q.z * (lampOn > 0.5 ? vec2(side * away.x, away.y) : vec2(0.32, 0.42));
  vec2 X = origin + vec2(side * s.x, s.y);
  gl_Position = vec4(X.x / view.x * 2.0 - 1.0, 1.0 - X.y / view.y * 2.0, -0.4 / zmax, 1.0);
}`;
  const CFS = `
precision highp float;
uniform float dark;
varying float vA;
void main() { if (vA < 0.004) discard; gl_FragColor = vec4(0.0, 0.0, 0.0, dark * vA); }`;
  // the shade on the page uncovered, close along the roll
  const SVS = `
attribute vec2 a;
uniform vec2 size, origin, view;
uniform float side;
varying vec2 vP;
void main() {
  vP = a * size;
  vec2 X = origin + vec2(side * vP.x, vP.y);
  gl_Position = vec4(X.x / view.x * 2.0 - 1.0, 1.0 - X.y / view.y * 2.0, 0.0, 1.0);
}`;
  const SFS = `
precision highp float;
uniform vec2 size;
uniform vec3 fold;
uniform float dark;
varying vec2 vP;
void main() {
  vec2 n = vec2(cos(fold.y), sin(fold.y));
  float u = dot(vP - vec2(fold.x, size.y), n) - fold.z;
  float a = dark * exp(-max(u, 0.0) / (fold.z * 0.9 + 6.0));
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}`;

  let G = null;
  function glSetup() {
    if (G) return G.gl.isContextLost() ? (G = null) : G;
    const c = document.createElement('canvas');
    c.className = 'leaf-gl';
    const gl = c.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: true, stencil: true, preserveDrawingBuffer: false });
    if (!gl) return null;
    const prog = (vs, fs) => {
      const p = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const sh = gl.createShader(t); gl.shaderSource(sh, src); gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
        gl.attachShader(p, sh);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
      return { p, u, a: gl.getAttribLocation(p, 'a') };
    };
    try {
      const leaf = prog(VS, FS), shadow = prog(SVS, SFS), cast = prog(CVS, CFS);
      // the mesh: (NX+1)×(NY+1) points over the unit square, two triangles a cell
      const v = new Float32Array((NX + 1) * (NY + 1) * 2);
      for (let j = 0, k = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) { v[k++] = i / NX; v[k++] = j / NY; }
      const ix = new Uint16Array(NX * NY * 6);
      for (let j = 0, k = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
        const o = j * (NX + 1) + i;
        ix.set([o, o + 1, o + NX + 1, o + 1, o + NX + 2, o + NX + 1], k); k += 6;
      }
      const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
      const qb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      const tex = () => {
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
          gl.texParameteri(gl.TEXTURE_2D, k, val);
        return t;
      };
      G = { c, gl, leaf, shadow, cast, vb, ib, qb, tex, n: ix.length, tx: new Map() };
      c.addEventListener('webglcontextlost', (e) => { e.preventDefault(); G = null; });
      return G;
    } catch (e) {
      console.warn('page turn: WebGL', e);
      return null;
    }
  }

  // a face as a texture, uploaded once (warm: while the browser is idle, before the turn)
  function texOf(g, bm) {
    let t = g.tx.get(bm);
    if (t) return t;
    const { gl } = g;
    t = g.tex();
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bm);
    g.tx.set(bm, t);
    while (g.tx.size > 6) { const [k, old] = g.tx.entries().next().value; gl.deleteTexture(old); g.tx.delete(k); }
    return t;
  }
  // ready before the first turn: the context, the face on the GPU, the canvas at its size (from a
  // sheet of the page now open) and one picture drawn off screen (the GPU readies its pipelines)
  function warm(bm, sheet) {
    const g = glSetup();
    if (!g || !bm) return;
    const t = texOf(g, bm);
    if (g.primed || !sheet || g.c.isConnected) return;
    const sc = place(g, sheet.getBoundingClientRect(), 1);
    if (sc) { render(g, sc, 1, t, t, .4); g.primed = true; }
  }

  // where the bend is at time t: [x of its start on the bottom edge, its slant, the radius]
  function foldAt(t, w, h) {
    // taken up promptly, over, and settling as it lands: half an ease-out, half a sine. (An ease-out
    // alone crept the last fifth of the time over 3% of the way, it looked stuck; landing at speed
    // it stopped dead. This one goes 7% of the way in the last fifth, and comes to rest.)
    const ee = .5 * (1 - (1 - t) ** 2) + .5 * (.5 - .5 * Math.cos(Math.PI * t));
    const x = w * (1 - ee);
    const slant = .5 * (1 - ee) ** .9 * Math.min(1, 1.4 * w / h);
    // (shrinking all the way down: gone to a crease at 3/4 of the turn, the leaf came down creased)
    // (and the roll flattens out over the last 15% of the way, not all at once as it lands)
    const R = w * .09 * Math.sin(Math.PI * ee) ** .45 * Math.min(1, (1 - ee) / .15);
    return [x, slant, R];
  }

  // the canvas: both pages and a margin round them, within the window, on whole device pixels
  // (its size kept from turn to turn: a new size is a new drawing buffer, slow to make)
  function place(g, lr, m) {
    const { gl, c } = g, w = lr.width, h = lr.height, dpr = devicePixelRatio;
    const spine = m > 0 ? lr.left : lr.right, mx = w * .06, my = h * .12;
    // (whole CSS pixels: a canvas set at 5.5 px was drawn a device pixel off, at 6)
    const x0 = Math.floor(Math.max(0, spine - w - mx)), x1 = Math.ceil(Math.min(innerWidth, spine + w + mx));
    const y0 = Math.floor(Math.max(0, lr.top - my)), y1 = Math.ceil(Math.min(innerHeight, lr.bottom + my));
    const cw = x1 - x0, ch = y1 - y0;
    if (cw <= 0 || ch <= 0) return null;
    const W = Math.round(cw * dpr), H = Math.round(ch * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    Object.assign(c.style, { left: `${x0}px`, top: `${y0}px`, width: `${cw}px`, height: `${ch}px` });
    gl.viewport(0, 0, W, H);
    return { w, h, cw, ch, x0, y0, origin: [spine - x0, lr.top - y0], eye: [spine - x0, lr.top - y0 + h / 2] };
  }

  // the lamp (lamp.js) in the canvas's coordinates, or null when it is off
  function lampAt(x0, y0) {
    const l = window.Lamp?.at();
    return l ? [l.x - x0, l.y - y0, l.h] : null;
  }

  function render(g, { w, h, cw, ch, origin, eye, x0 = 0, y0 = 0 }, m, tF, tB, t) {
    const { gl } = g;
    const f = foldAt(t, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // the shadow on the page uncovered
    const S = g.shadow;
    gl.useProgram(S.p); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.qb); gl.enableVertexAttribArray(S.a); gl.vertexAttribPointer(S.a, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(S.u.size, w, h); gl.uniform2f(S.u.origin, ...origin); gl.uniform2f(S.u.view, cw, ch);
    gl.uniform1f(S.u.side, m); gl.uniform3f(S.u.fold, ...f);
    gl.uniform1f(S.u.dark, .22 * Math.min(1, f[2] / (w * .04)));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // the leaf
    const P = g.leaf;
    gl.useProgram(P.p); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.frontFace(m > 0 ? gl.CW : gl.CCW);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.vb); gl.enableVertexAttribArray(P.a); gl.vertexAttribPointer(P.a, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ib);
    gl.uniform2f(P.u.size, w, h); gl.uniform2f(P.u.origin, ...origin); gl.uniform2f(P.u.view, cw, ch);
    gl.uniform2f(P.u.eye, ...eye); gl.uniform3f(P.u.fold, ...f); gl.uniform1f(P.u.side, m);
    const lp = lampAt(x0, y0);
    gl.uniform1f(P.u.lampOn, lp ? 1 : 0); gl.uniform3f(P.u.lamp, ...(lp || [0, 0, 1]));
    gl.uniform1f(P.u.dist, h * 3); gl.uniform1f(P.u.zmax, w * 2);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tF); gl.uniform1i(P.u.tF, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tB); gl.uniform1i(P.u.tB, 1);
    gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0);
    // its shadow, on the page under it and on itself where it lies flat
    const C = g.cast;
    gl.useProgram(C.p); gl.depthMask(false);
    gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
    gl.vertexAttribPointer(C.a, 2, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(C.a);
    gl.uniform2f(C.u.size, w, h); gl.uniform2f(C.u.origin, ...origin); gl.uniform2f(C.u.view, cw, ch);
    gl.uniform3f(C.u.fold, ...f); gl.uniform1f(C.u.side, m); gl.uniform1f(C.u.zmax, w * 2);
    gl.uniform1f(C.u.lampOn, lp ? 1 : 0); gl.uniform3f(C.u.lamp, ...(lp || [0, 0, 1]));
    // (as the leaf comes down its shadow goes: a leaf a pixel off the page cast a full shadow a
    // pixel off its edge, which shimmered by the spine in the last frames)
    const up = Math.min(1, Math.max(0, (f[2] - 1) / (w * .035)));
    gl.uniform1f(C.u.margin, w * .08); gl.uniform1f(C.u.dark, .3 * up * up * (3 - 2 * up));
    gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.STENCIL_TEST); gl.depthMask(true);
  }

  function glTurn(leaf, back, dir, done, faces) {
    const g = glSetup();
    if (!g) return null;
    const m = dir > 0 ? 1 : -1, lr = leaf.getBoundingClientRect(), dpr = devicePixelRatio;
    if (Math.abs(faces.front.width - lr.width * dpr) > 2 || Math.abs(faces.back.width - lr.width * dpr) > 2) return null;  // not this size
    const sc = place(g, lr, m);
    if (!sc) return null;
    // the pictures are whole device pixels (a sheet 835.66 px tall is 1671.3 pixels, its picture
    // 1671): drawn pixel for pixel from the sheet's corner, on a whole pixel as the browser draws
    // the sheet. (Stretched to the sheet's height, the text slid by up to a third of a pixel down
    // the page, blurred, and twitched as the picture took the page's place and gave it back.)
    const snap = (v) => Math.round(v * dpr) / dpr;
    sc.w = faces.front.width / dpr; sc.h = faces.front.height / dpr;
    sc.origin = [snap(sc.origin[0]), snap(sc.origin[1])];
    sc.eye = [sc.origin[0], sc.origin[1] + sc.h / 2];
    const c = g.c;
    clearTimeout(g.fading);                        // the last turn's picture still fading: gone now
    c.style.transition = c.style.opacity = '';
    (leaf.closest('main') || document.body).append(c);
    const tF = texOf(g, faces.front), tB = texOf(g, faces.back);
    const draw = (t) => render(g, sc, m, tF, tB, t);
    draw(0);
    // the picture lies where the leaf is, the same to the pixel: the leaf and its back go now
    leaf.style.visibility = 'hidden';
    back.style.visibility = 'hidden';
    let over = false, t0 = 0, raf = 0, held = 0, last = 0;
    // landed, the picture fades off the page beneath it, the same to the pixel where the browser
    // draws text as the one that took the picture; in another browser (another version, colour
    // space, GPU) the text is a hair off, and swapped at once it twitched as the leaf lay down
    function finish(landed) {
      if (over) return;
      over = true;
      cancelAnimationFrame(raf);
      back.style.visibility = leaf.style.visibility = '';
      done();
      if (landed !== true) { c.remove(); return; }
      c.style.transition = `opacity ${FADE}ms ease-out`;
      c.style.opacity = '0';
      g.fading = setTimeout(() => { c.remove(); c.style.transition = c.style.opacity = ''; }, FADE + 40);
    }
    const tick = (now) => {
      if (over) return;
      // the clock starts once frames come on time again (at least two on, at most six): the first
      // frames with the canvas up are slow, the pages uncovered drawn for the first time, and the
      // leaf, not moving yet, does not jump for them
      const late = last && now - last > 22;
      last = now;
      if (!t0 && held < 6 && (held < 2 || late)) { held++; raf = requestAnimationFrame(tick); return; }
      if (!t0) t0 = now;
      const t = window.__curlT ?? Math.min(1, (now - t0) / GLDUR);       // (__curlT: held at a moment, for tests)
      draw(t);
      if (t < 1) raf = requestAnimationFrame(tick);
      else raf = requestAnimationFrame(() => finish(true));    // the last picture is the back, where it lies: swapped a frame on
    };
    raf = requestAnimationFrame(tick);
    return finish;
  }

  function book(leaf, back, dir, done, faces) {
    if (faces?.front && faces?.back) { const f = glTurn(leaf, back, dir, done, faces); if (f) return f; }
    // no pictures of the faces yet (the first turn of a book, or turning faster than they come):
    // the leaf turns whole about the spine (an EPUB page without perspective: under it, its frame
    // was drawn afresh at every frame)
    const flat = !!(leaf.querySelector('iframe') || back.querySelector('iframe'));
    const { leafK, backK, leafS, backS } = bookFrames(leaf.offsetWidth, leaf.offsetHeight, dir, flat);
    const css = [leaf.style.cssText, back.style.cssText];
    // hinged at the spine: the leaf's inner edge, and the back's
    leaf.style.transformOrigin = dir > 0 ? '0 50%' : '100% 50%';
    back.style.transformOrigin = dir > 0 ? '100% 50%' : '0 50%';
    const shades = [leaf, back].map((el) => { const d = document.createElement('div'); d.className = 'leaf-shade'; el.append(d); return d; });
    const opt = { duration: BOOK_DUR, easing: 'linear', fill: 'forwards' };
    const anims = [leaf.animate(leafK, opt), back.animate(backK, opt), shades[0].animate(leafS, opt), shades[1].animate(backS, opt)];
    let over = false;
    function finish() {
      if (over) return;
      over = true;
      for (const an of anims) an.cancel();
      for (const d of shades) d.remove();
      leaf.style.cssText = css[0]; back.style.cssText = css[1];
      done();
    }
    anims[1].finished.then(finish, () => {});
    return finish;
  }

  return { turn, book, bookFrames, foldAt, warm };
})();
